import { Router, type RequestHandler } from 'express';
import { and, desc, eq, gt, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import type { Env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError, badRequest, notFound } from '../../shared/errors.js';
import { audit } from '../audit/audit.service.js';
import { verifyPassword } from '../auth/password.js';
import { POLICY_VERSION, days } from './policy.js';
import { cancelDeletion, currentConsents, deletionBlockers, requestDeletion } from './privacy.service.js';

const { consents, dataExports, users } = schema;

export function privacyRouter({ db, env, strict }: { db: Db; env: Env; strict: RequestHandler }): Router {
  const r = Router();

  r.get('/', requireAuth, async (req, res) => {
    const c = await currentConsents(db, req.user!.id);
    const exports = await db.select({ id: dataExports.id, status: dataExports.status, createdAt: dataExports.createdAt, expiresAt: dataExports.expiresAt })
      .from(dataExports).where(eq(dataExports.userId, req.user!.id)).orderBy(desc(dataExports.createdAt)).limit(5);
    res.json({
      policyVersion: POLICY_VERSION,
      accepted: c.terms?.version === POLICY_VERSION && c.privacy?.version === POLICY_VERSION,
      reminderEmails: c.reminderEmails,
      history: c.rows.map(({ kind, version, granted, createdAt }) => ({ kind, version, granted, createdAt })),
      exports,
      deletionBlockers: await deletionBlockers(db, req.user!.id),
    });
  });

  r.post('/accept', requireAuth, async (req, res) => {
    const { version } = z.object({ version: z.string() }).parse(req.body);
    // The user must be accepting the text they were shown, not a newer one.
    if (version !== POLICY_VERSION) throw new AppError(409, 'policy_changed', 'The terms were updated. Please reload and read them again.');
    await db.insert(consents).values((['terms', 'privacy'] as const).map((kind) => ({ userId: req.user!.id, kind, version, granted: true })));
    res.json({ message: 'Saved' });
  });

  r.put('/reminder-emails', requireAuth, async (req, res) => {
    const { granted } = z.object({ granted: z.boolean() }).parse(req.body);
    await db.insert(consents).values({ userId: req.user!.id, kind: 'reminder_emails', version: POLICY_VERSION, granted });
    res.json({ message: 'Saved' });
  });

  r.post('/exports', requireAuth, async (req, res) => {
    const userId = req.user!.id;
    const [recent] = await db.select({ id: dataExports.id }).from(dataExports)
      .where(and(eq(dataExports.userId, userId), inArray(dataExports.status, ['pending', 'ready']), gt(dataExports.createdAt, new Date(Date.now() - days(1))))).limit(1);
    if (recent) throw new AppError(429, 'export_exists', 'You can request one export per day');
    const [row] = await db.insert(dataExports).values({ userId }).onConflictDoNothing().returning({ id: dataExports.id });
    if (!row) throw new AppError(429, 'export_exists', 'An export is already being prepared');
    await audit(db, req, { action: 'export.request', resourceType: 'data_export', resourceId: row.id });
    res.status(202).json({ id: row.id });
  });

  r.get('/exports/:id', requireAuth, async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const [row] = await db.select().from(dataExports).where(and(
      eq(dataExports.id, id), eq(dataExports.userId, req.user!.id), eq(dataExports.status, 'ready'), gt(dataExports.expiresAt, new Date()),
    ));
    if (!row) throw notFound('This export is not available');
    await audit(db, req, { action: 'export.download', resourceType: 'data_export', resourceId: id });
    res.set('cache-control', 'no-store').json(row.payload);
  });

  r.post('/deletion', strict, requireAuth, async (req, res) => {
    const { password } = z.object({ password: z.string().min(1).max(128) }).parse(req.body);
    const userId = req.user!.id;
    const [u] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, userId));
    if (!u || !(await verifyPassword(u.hash, password))) throw new AppError(403, 'wrong_password', 'That password is not correct');
    const scheduledFor = await db.transaction(async (tx) => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
      const blockers = await deletionBlockers(tx, userId);
      if (blockers.length) throw new AppError(409, 'deletion_blocked', 'Finish or cancel your active trips and seats first');
      await audit(tx, req, { action: 'account.deletion_request', resourceType: 'user', resourceId: userId });
      return requestDeletion(tx, env, userId);
    });
    await new Promise<void>((resolve) => req.session.destroy(() => resolve()));
    res.clearCookie('yatra.sid');
    res.json({ scheduledFor });
  });

  // Works signed out: the account is locked, so the emailed link is the only way back.
  r.post('/deletion/cancel', strict, async (req, res) => {
    const { token } = z.object({ token: z.string().min(20).max(200) }).parse(req.body);
    const userId = await cancelDeletion(db, token);
    if (!userId) throw badRequest('This link is invalid or has already been used', 'invalid_token');
    await audit(db, req, { actorUserId: userId, action: 'account.deletion_cancel', resourceType: 'user', resourceId: userId });
    res.json({ message: 'Your account has been kept' });
  });

  return r;
}
