import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.js';
import { schema } from '../../db/client.js';
import type { EmailMessage, EmailService } from './email.service.js';

const { emailOutbox } = schema;

export const MAX_ATTEMPTS = 6;
const LEASE_MS = 2 * 60_000;

/** Exponential backoff with jitter: ~1m, 2m, 4m, 8m, 16m (+0-20%). Pure for testing. */
export function backoffMs(attempt: number, rand = Math.random): number {
  const base = 60_000 * 2 ** Math.max(0, attempt - 1);
  return Math.round(base * (1 + rand() * 0.2));
}

/** Provider errors can echo addresses or credentials; keep a short, single-line summary only. */
export function sanitizeError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.replace(/\s+/g, ' ').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>').slice(0, 300);
}

/**
 * Queue an email inside the caller's transaction. Idempotent per dedupeKey: enqueueing
 * the same logical email twice is a no-op, so retries of a business operation can't double-send.
 */
export async function enqueueEmail(tx: Db | Tx, msg: EmailMessage, opts: { category: string; dedupeKey: string; sendAt?: Date }): Promise<void> {
  await tx
    .insert(emailOutbox)
    .values({
      dedupeKey: opts.dedupeKey, category: opts.category, toEmail: msg.to,
      subject: msg.subject, textBody: msg.text, htmlBody: msg.html, nextAttemptAt: opts.sendAt ?? new Date(),
    })
    .onConflictDoNothing();
}

/**
 * Claims due rows (or rows whose lease expired after a worker crash) with SKIP LOCKED so several
 * workers never send the same row, then sends OUTSIDE any transaction (slow network call).
 */
export async function dispatchOutbox(db: Db, email: EmailService, batch = 10, now = new Date()): Promise<{ sent: number; failed: number }> {
  const claimed = await db.execute<{ id: string }>(sql`
    update ${emailOutbox} set status = 'processing', attempts = attempts + 1, locked_until = ${new Date(now.getTime() + LEASE_MS)}
    where id in (
      select id from ${emailOutbox}
      where (status in ('queued','retry') and next_attempt_at <= ${now})
         or (status = 'processing' and locked_until < ${now})
      order by next_attempt_at
      limit ${batch}
      for update skip locked
    )
    returning id`);
  const ids = claimed.rows.map((r) => r.id);
  if (!ids.length) return { sent: 0, failed: 0 };
  const rows = await db.select().from(emailOutbox).where(inArray(emailOutbox.id, ids));

  let sent = 0, failed = 0;
  for (const row of rows) {
    try {
      await email.send({ to: row.toEmail, subject: row.subject, text: row.textBody, html: row.htmlBody });
      await db.update(emailOutbox)
        .set({ status: 'sent', sentAt: new Date(), lockedUntil: null, lastError: null, textBody: '', htmlBody: '' })
        .where(eq(emailOutbox.id, row.id));
      sent++;
    } catch (e) {
      const dead = row.attempts >= MAX_ATTEMPTS;
      await db.update(emailOutbox)
        .set({
          status: dead ? 'dead' : 'retry', lockedUntil: null, lastError: sanitizeError(e),
          nextAttemptAt: new Date(Date.now() + backoffMs(row.attempts)),
        })
        .where(eq(emailOutbox.id, row.id));
      failed++;
    }
  }
  return { sent, failed };
}

/** Admin resend of a dead-lettered email. Only re-queues delivery; never repeats the business action. */
export async function requeueDead(db: Db, id: string): Promise<boolean> {
  const rows = await db.update(emailOutbox)
    .set({ status: 'queued', attempts: 0, nextAttemptAt: new Date(), lastError: null })
    .where(and(eq(emailOutbox.id, id), eq(emailOutbox.status, 'dead')))
    .returning({ id: emailOutbox.id });
  return rows.length > 0;
}
