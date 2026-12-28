import { Router } from 'express';
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { notFound } from '../../shared/errors.js';
import { audit } from '../audit/audit.service.js';
import { normalizeEmail } from '../auth/auth.schemas.js';

const { emailOutbox, jobRuns, reservations, users, userProfiles, userRoles } = schema;
const WORKER_STALE_MS = 5 * 60_000;

/** The worker records jobs every minute, so silence for five minutes means it has stopped. */
export async function workerHealth(db: Db, now = new Date()) {
  const [last] = await db.select({ at: jobRuns.startedAt }).from(jobRuns).orderBy(desc(jobRuns.startedAt)).limit(1);
  return { lastRun: last?.at ?? null, ok: !!last && now.getTime() - last.at.getTime() < WORKER_STALE_MS };
}

/** Mounted under /admin, after a router that already requires the admin role. */
export function systemRouter({ db }: { db: Db }): Router {
  const r = Router();

  r.get('/system', async (_req, res) => {
    const [mail] = await db.select({
      waiting: sql<number>`count(*) filter (where ${emailOutbox.status} in ('queued','retry','processing'))::int`,
      failed: sql<number>`count(*) filter (where ${emailOutbox.status} = 'dead')::int`,
      oldestDue: sql<string | null>`min(${emailOutbox.nextAttemptAt}) filter (where ${emailOutbox.status} in ('queued','retry'))`,
    }).from(emailOutbox);
    const [holds] = await db.select({ n: sql<number>`count(*)::int` }).from(reservations)
      .where(and(eq(reservations.status, 'held'), sql`${reservations.holdExpiresAt} < now() - interval '5 minutes'`));
    const errors = await db.select({ job: jobRuns.job, error: jobRuns.error, at: jobRuns.startedAt }).from(jobRuns)
      .where(isNotNull(jobRuns.error)).orderBy(desc(jobRuns.startedAt)).limit(5);
    res.json({ worker: await workerHealth(db), email: mail, overdueHolds: holds?.n ?? 0, jobErrors: errors });
  });

  r.get('/moderators', async (_req, res) => {
    const rows = await db.select({ id: users.id, email: users.email, name: userProfiles.fullName }).from(userRoles)
      .innerJoin(users, eq(users.id, userRoles.userId)).innerJoin(userProfiles, eq(userProfiles.userId, users.id)).where(eq(userRoles.role, 'moderator'));
    res.json({ moderators: rows });
  });

  r.post('/moderators', async (req, res) => {
    const email = normalizeEmail(z.object({ email: z.email().max(254) }).parse(req.body).email);
    const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.email, email), inArray(users.status, ['active']), isNotNull(users.emailVerifiedAt)));
    if (!u) throw notFound('No verified account uses that email');
    await db.insert(userRoles).values({ userId: u.id, role: 'moderator', grantedBy: req.user!.id }).onConflictDoNothing();
    await audit(db, req, { action: 'role.grant_moderator', resourceType: 'user', resourceId: u.id });
    res.status(201).json({ message: 'Moderator added' });
  });

  r.delete('/moderators/:id', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await db.transaction(async (tx) => {
      await tx.delete(userRoles).where(and(eq(userRoles.userId, id), eq(userRoles.role, 'moderator')));
      await audit(tx, req, { action: 'role.revoke_moderator', resourceType: 'user', resourceId: id });
    });
    res.json({ message: 'Moderator removed' });
  });

  return r;
}
