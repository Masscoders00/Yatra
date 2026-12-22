import { Router } from 'express';
import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { notFound } from '../../shared/errors.js';
import { audit } from '../audit/audit.service.js';
import { requeueDead } from './outbox.js';

const { emailOutbox, jobRuns } = schema;

/** Delivery visibility and audited manual resend for admins. Bodies are never returned. */
export function emailAdminRouter({ db }: { db: Db }): Router {
  const r = Router();
  r.use(requireAuth, requireRole('admin'));

  r.get('/email-outbox', async (req, res) => {
    const status = z.enum(schema.emailStatus.enumValues).optional().parse(req.query.status ?? undefined);
    const counts = await db.select({ status: emailOutbox.status, n: sql<number>`count(*)::int` }).from(emailOutbox).groupBy(emailOutbox.status);
    const rows = await db
      .select({
        id: emailOutbox.id, category: emailOutbox.category, to: emailOutbox.toEmail, subject: emailOutbox.subject,
        status: emailOutbox.status, attempts: emailOutbox.attempts, lastError: emailOutbox.lastError,
        createdAt: emailOutbox.createdAt, sentAt: emailOutbox.sentAt, nextAttemptAt: emailOutbox.nextAttemptAt,
      })
      .from(emailOutbox)
      .where(status ? eq(emailOutbox.status, status) : undefined)
      .orderBy(desc(emailOutbox.createdAt))
      .limit(100);
    const jobs = await db.select().from(jobRuns).orderBy(desc(jobRuns.startedAt)).limit(10);
    res.json({ counts, emails: rows, recentJobs: jobs });
  });

  r.post('/email-outbox/:id/resend', async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    if (!(await requeueDead(db, id))) throw notFound('No dead-lettered email with that id');
    await audit(db, req, { action: 'email.resend', resourceType: 'email_outbox', resourceId: id });
    res.json({ message: 'Re-queued for delivery' });
  });

  return r;
}
