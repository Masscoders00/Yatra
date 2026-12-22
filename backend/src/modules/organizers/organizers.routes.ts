import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { requireAuth, requireRole, requireVerifiedEmail } from '../../middleware/auth.js';
import { AppError, badRequest, notFound } from '../../shared/errors.js';
import { audit } from '../audit/audit.service.js';

const applySchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  description: z.string().trim().min(20).max(2000),
  contactPhone: z.string().trim().regex(/^\+?[0-9 ()-]{8,18}$/, 'Invalid phone number'),
  websiteUrl: z.string().trim().url().max(300).optional(),
});

const decisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(1000).optional(),
});

const uuid = z.string().uuid();

export function organizersRouter({ db }: { db: Db }): Router {
  const r = Router();

  r.post('/applications', requireAuth, requireVerifiedEmail, async (req, res) => {
    const input = applySchema.parse(req.body);
    if (req.user!.roles.includes('organizer')) throw new AppError(409, 'already_organizer', 'You are already an approved organizer');
    // The partial unique index also guards this against concurrent submissions.
    const [row] = await db
      .insert(schema.organizerApplications)
      .values({ ...input, userId: req.user!.id })
      .onConflictDoNothing()
      .returning();
    if (!row) throw new AppError(409, 'application_pending', 'You already have a pending application');
    await audit(db, req, { action: 'organizer.apply', resourceType: 'organizer_application', resourceId: row.id });
    res.status(201).json({ application: row });
  });

  r.get('/applications/me', requireAuth, async (req, res) => {
    const rows = await db
      .select({
        id: schema.organizerApplications.id,
        businessName: schema.organizerApplications.businessName,
        status: schema.organizerApplications.status,
        reviewNote: schema.organizerApplications.reviewNote,
        createdAt: schema.organizerApplications.createdAt,
        reviewedAt: schema.organizerApplications.reviewedAt,
      })
      .from(schema.organizerApplications)
      .where(eq(schema.organizerApplications.userId, req.user!.id))
      .orderBy(desc(schema.organizerApplications.createdAt));
    res.json({ applications: rows });
  });

  return r;
}

/** Mounted under /admin. */
export function organizerAdminRouter({ db }: { db: Db }): Router {
  const r = Router();
  r.use(requireAuth, requireRole('admin'));

  r.get('/organizer-applications', async (req, res) => {
    const status = z.enum(['pending', 'approved', 'rejected']).default('pending').parse(req.query.status ?? undefined);
    const rows = await db
      .select({
        application: schema.organizerApplications,
        applicantName: schema.userProfiles.fullName,
        applicantEmail: schema.users.email,
      })
      .from(schema.organizerApplications)
      .innerJoin(schema.users, eq(schema.users.id, schema.organizerApplications.userId))
      .innerJoin(schema.userProfiles, eq(schema.userProfiles.userId, schema.organizerApplications.userId))
      .where(eq(schema.organizerApplications.status, status))
      .orderBy(schema.organizerApplications.createdAt);
    res.json({ applications: rows });
  });

  r.post('/organizer-applications/:id/decision', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const { decision, note } = decisionSchema.parse(req.body);
    if (decision === 'reject' && !note) throw badRequest('A note is required when rejecting', 'note_required');
    const adminId = req.user!.id;

    await db.transaction(async (tx) => {
      // Conditional update: only a pending application can be decided, exactly once.
      const [app] = await tx
        .update(schema.organizerApplications)
        .set({
          status: decision === 'approve' ? 'approved' : 'rejected',
          reviewedBy: adminId,
          reviewedAt: new Date(),
          reviewNote: note ?? null,
        })
        .where(and(eq(schema.organizerApplications.id, id), eq(schema.organizerApplications.status, 'pending')))
        .returning();
      if (!app) {
        const [exists] = await tx
          .select({ id: schema.organizerApplications.id })
          .from(schema.organizerApplications)
          .where(eq(schema.organizerApplications.id, id));
        throw exists ? new AppError(409, 'already_decided', 'This application was already decided') : notFound('Application not found');
      }

      if (decision === 'approve') {
        await tx
          .insert(schema.organizerProfiles)
          .values({
            userId: app.userId,
            displayName: app.businessName,
            description: app.description,
            websiteUrl: app.websiteUrl,
            contactPhone: app.contactPhone,
          })
          .onConflictDoNothing();
        await tx
          .insert(schema.userRoles)
          .values({ userId: app.userId, role: 'organizer', grantedBy: adminId })
          .onConflictDoNothing();
      }
      await audit(tx, req, {
        action: `organizer.application.${decision}`,
        resourceType: 'organizer_application',
        resourceId: id,
      });
    });
    res.json({ message: decision === 'approve' ? 'Application approved' : 'Application rejected' });
  });

  return r;
}
