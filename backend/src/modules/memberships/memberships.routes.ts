import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { schema as s } from '../../db/client.js';
import type { Env } from '../../config/env.js';
import { requireAuth, requireVerifiedEmail } from '../../middleware/auth.js';
import { AppError, notFound } from '../../shared/errors.js';
import { audit } from '../audit/audit.service.js';
import { enqueueEmail } from '../email/outbox.js';
import { noticeEmail } from '../email/templates.js';
import { contact } from '../privacy/privacy.service.js';
import { FEES, activeTiers, membershipOf, newExpiry, rank } from './memberships.js';

const requests = s.membershipRequests;

export function membershipsRouter({ db }: { db: Db }): Router {
  const r = Router();

  // Also used to renew the current plan. Moving to a lower plan waits until the current one ends.
  r.post('/requests', requireAuth, requireVerifiedEmail, async (req, res) => {
    const { tier } = z.object({ tier: z.enum(['explorer', 'voyager']) }).parse(req.body);
    const userId = req.user!.id;
    if (rank(tier) < rank((await membershipOf(db, userId)).tier)) throw new AppError(409, 'lower_plan', 'Your current plan already includes this one');
    const [row] = await db.insert(requests).values({ userId, tier, priceMinor: FEES[tier] }).onConflictDoNothing().returning({ id: requests.id });
    if (!row) throw new AppError(409, 'already_requested', 'You already have an upgrade request waiting');
    await audit(db, req, { action: 'membership.request', resourceType: 'membership_request', resourceId: row.id });
    res.status(201).json({ membership: await membershipOf(db, userId) });
  });

  r.post('/requests/cancel', requireAuth, async (req, res) => {
    await db.update(requests).set({ status: 'cancelled', decidedAt: new Date() }).where(and(eq(requests.userId, req.user!.id), eq(requests.status, 'pending')));
    res.json({ membership: await membershipOf(db, req.user!.id) });
  });
  return r;
}

/** Mounted under /admin, after a router that already requires the admin role. */
export function membershipsAdminRouter({ db, env }: { db: Db; env: Env }): Router {
  const r = Router();

  r.get('/membership-requests', async (_req, res) => {
    const rows = await db.select({
      id: requests.id, tier: requests.tier, priceMinor: requests.priceMinor, createdAt: requests.createdAt, name: s.userProfiles.fullName, email: s.users.email,
    }).from(requests).innerJoin(s.users, eq(s.users.id, requests.userId)).innerJoin(s.userProfiles, eq(s.userProfiles.userId, requests.userId))
      .where(eq(requests.status, 'pending')).orderBy(requests.createdAt);
    res.json({ requests: rows });
  });

  r.post('/membership-requests/:id/decision', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { decision } = z.object({ decision: z.enum(['approve', 'reject']) }).parse(req.body);
    await db.transaction(async (tx) => {
      const [row] = await tx.update(requests).set({ status: decision === 'approve' ? 'approved' : 'rejected', decidedBy: req.user!.id, decidedAt: new Date() })
        .where(and(eq(requests.id, id), eq(requests.status, 'pending'))).returning();
      if (!row) throw notFound('Request not found');
      if (decision === 'approve') {
        const expiresAt = newExpiry((await activeTiers(tx, [row.userId])).get(row.userId), row.tier);
        const plan = { tier: row.tier, startsAt: new Date(), expiresAt };
        await tx.insert(s.memberships).values({ userId: row.userId, ...plan }).onConflictDoUpdate({ target: s.memberships.userId, set: plan });
        const u = await contact(tx, row.userId);
        if (u) {
          await enqueueEmail(tx, noticeEmail('membershipActive', u.email, u.name, row.tier === 'voyager' ? 'Voyager Pro' : 'Explorer', `${env.APP_URL}/trips`, u.lang), {
            category: 'membership', dedupeKey: `membership:${row.id}`,
          });
        }
      }
      await audit(tx, req, { action: `membership.${decision}`, resourceType: 'membership_request', resourceId: id });
    });
    res.json({ message: 'Decision recorded' });
  });
  return r;
}
