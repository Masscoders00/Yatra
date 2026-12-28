import { Router, type Request } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db, Tx } from '../../db/client.js';
import { schema } from '../../db/client.js';
import type { Env } from '../../config/env.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { AppError, forbidden, notFound } from '../../shared/errors.js';
import { audit } from '../audit/audit.service.js';
import { enqueueEmail } from '../email/outbox.js';
import { noticeEmail } from '../email/templates.js';
import type { ChatService } from './chat.service.js';
import { canMoveIncident } from './rules.js';

const { incidents, incidentEvents, contentReports, chatMessages, reviews, trips, users, userProfiles, userRoles } = schema;
const uuid = z.uuid();

const updateSchema = z.object({
  status: z.enum(schema.incidentStatus.enumValues).optional(),
  assignedTo: uuid.nullable().optional(),
  note: z.string().trim().max(3000).default(''),
  // Notes are staff-only unless explicitly shared with the reporter.
  shareWithReporter: z.boolean().default(false),
}).refine((v) => v.status || v.assignedTo !== undefined || v.note, 'Nothing to update');

/** Admins see every case; moderators only the cases assigned to them. */
export function moderationRouter({ db, env, chat }: { db: Db; env: Env; chat: ChatService }): Router {
  const r = Router();
  r.use(requireAuth, requireRole('admin', 'moderator'));
  const isAdmin = (req: Request) => req.user!.roles.includes('admin');

  async function loadCase(tx: Db | Tx, req: Request, id: string, lock = false) {
    const q = tx.select().from(incidents).where(eq(incidents.id, id));
    const [row] = lock ? await q.for('update') : await q;
    if (!row || !(isAdmin(req) || row.assignedTo === req.user!.id)) throw notFound('Case not found');
    return row;
  }

  r.get('/staff', async (_req, res) => {
    const rows = await db.selectDistinct({ id: users.id, name: userProfiles.fullName }).from(userRoles)
      .innerJoin(users, eq(users.id, userRoles.userId)).innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(and(inArray(userRoles.role, ['admin', 'moderator']), eq(users.status, 'active')));
    res.json({ staff: rows });
  });

  r.get('/incidents', async (req, res) => {
    const rows = await db.select({
      id: incidents.id, category: incidents.category, severity: incidents.severity, status: incidents.status,
      assignedTo: incidents.assignedTo, createdAt: incidents.createdAt, tripTitle: trips.title,
    }).from(incidents).innerJoin(trips, eq(trips.id, incidents.tripId))
      .where(isAdmin(req) ? undefined : eq(incidents.assignedTo, req.user!.id))
      .orderBy(desc(incidents.severity), desc(incidents.createdAt)).limit(200);
    res.json({ incidents: rows });
  });

  r.get('/incidents/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const incident = await loadCase(db, req, id);
    const [reporter] = await db.select({ name: userProfiles.fullName, email: users.email }).from(users)
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id)).where(eq(users.id, incident.reporterId));
    const events = await db.select({
      id: incidentEvents.id, fromStatus: incidentEvents.fromStatus, toStatus: incidentEvents.toStatus, note: incidentEvents.note,
      internal: incidentEvents.internal, createdAt: incidentEvents.createdAt, actor: userProfiles.fullName,
    }).from(incidentEvents).innerJoin(userProfiles, eq(userProfiles.userId, incidentEvents.actorId))
      .where(eq(incidentEvents.incidentId, id)).orderBy(incidentEvents.createdAt);
    // Reading a confidential case is itself recorded.
    await audit(db, req, { action: 'incident.view', resourceType: 'incident', resourceId: id });
    res.json({ incident, reporter, events });
  });

  r.patch('/incidents/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const input = updateSchema.parse(req.body);
    await db.transaction(async (tx) => {
      const current = await loadCase(tx, req, id, true);
      const moving = input.status !== undefined && input.status !== current.status;
      if (moving && !canMoveIncident(current.status, input.status!)) {
        throw new AppError(409, 'invalid_transition', `Cannot move a case from ${current.status} to ${input.status}`);
      }
      if (input.assignedTo !== undefined) {
        if (!isAdmin(req)) throw forbidden('Only admins can assign cases');
        if (input.assignedTo) {
          const [staff] = await tx.select({ id: userRoles.userId }).from(userRoles)
            .where(and(eq(userRoles.userId, input.assignedTo), inArray(userRoles.role, ['admin', 'moderator'])));
          if (!staff) throw new AppError(400, 'not_staff', 'Cases can only be assigned to admins or moderators');
        }
      }
      await tx.update(incidents).set({
        ...(moving ? { status: input.status! } : {}),
        ...(input.assignedTo !== undefined ? { assignedTo: input.assignedTo } : {}),
        updatedAt: new Date(),
      }).where(eq(incidents.id, id));
      const [event] = await tx.insert(incidentEvents).values({
        incidentId: id, actorId: req.user!.id, note: input.note, internal: !input.shareWithReporter,
        ...(moving ? { fromStatus: current.status, toStatus: input.status! } : {}),
      }).returning({ id: incidentEvents.id });
      if (input.shareWithReporter) {
        const [who] = await tx.select({ email: users.email, name: userProfiles.fullName, lang: userProfiles.preferredLanguage })
          .from(users).innerJoin(userProfiles, eq(userProfiles.userId, users.id)).where(eq(users.id, current.reporterId));
        if (who) {
          await enqueueEmail(tx, noticeEmail('incidentUpdate', who.email, who.name, '', `${env.APP_URL}/trips/${current.tripId}/hub`, who.lang), {
            category: 'incident_update', dedupeKey: `incident-update:${event!.id}`,
          });
        }
      }
      await audit(tx, req, { action: 'incident.update', resourceType: 'incident', resourceId: id });
    });
    res.json({ message: 'Case updated' });
  });

  r.get('/reports', async (_req, res) => {
    const rows = await db.select().from(contentReports).where(eq(contentReports.status, 'open')).orderBy(contentReports.createdAt).limit(100);
    const ids = (t: 'message' | 'review') => rows.filter((x) => x.targetType === t).map((x) => x.targetId);
    const msgs = ids('message').length ? await db.select({ id: chatMessages.id, text: chatMessages.body, author: userProfiles.fullName }).from(chatMessages)
      .innerJoin(userProfiles, eq(userProfiles.userId, chatMessages.senderId)).where(inArray(chatMessages.id, ids('message'))) : [];
    const revs = ids('review').length ? await db.select({ id: reviews.id, text: reviews.comment, author: userProfiles.fullName }).from(reviews)
      .innerJoin(userProfiles, eq(userProfiles.userId, reviews.reviewerId)).where(inArray(reviews.id, ids('review'))) : [];
    const content = new Map([...msgs, ...revs].map((c) => [c.id, c]));
    res.json({ reports: rows.map((x) => ({
      id: x.id, targetType: x.targetType, reason: x.reason, createdAt: x.createdAt,
      text: content.get(x.targetId)?.text ?? '', author: content.get(x.targetId)?.author ?? '—',
    })) });
  });

  /** Upholding a report hides the content and settles every open report about it. */
  r.post('/reports/:id/resolve', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const { decision } = z.object({ decision: z.enum(['upheld', 'dismissed']) }).parse(req.body);
    const report = await db.transaction(async (tx) => {
      const [row] = await tx.select().from(contentReports).where(and(eq(contentReports.id, id), eq(contentReports.status, 'open'))).for('update');
      if (!row) throw notFound('Open report not found');
      const same = decision === 'upheld'
        ? and(eq(contentReports.targetType, row.targetType), eq(contentReports.targetId, row.targetId), eq(contentReports.status, 'open'))
        : eq(contentReports.id, id);
      await tx.update(contentReports).set({ status: decision, resolvedBy: req.user!.id, resolvedAt: new Date() }).where(same);
      if (decision === 'upheld' && row.targetType === 'review') await tx.update(reviews).set({ hiddenAt: new Date() }).where(eq(reviews.id, row.targetId));
      await audit(tx, req, { action: `report.${decision}`, resourceType: row.targetType, resourceId: row.targetId });
      return row;
    });
    if (decision === 'upheld' && report.targetType === 'message') await chat.markRemoved(report.targetId, req.user!.id);
    res.json({ message: 'Report resolved' });
  });

  return r;
}
