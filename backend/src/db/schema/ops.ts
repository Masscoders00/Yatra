import { pgTable, pgEnum, uuid, text, integer, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core';

export const emailStatus = pgEnum('email_status', ['queued', 'processing', 'retry', 'sent', 'dead']);

/**
 * Transactional email outbox. Rows are written in the same transaction as the business change;
 * the worker delivers them (at-least-once). `dedupeKey` makes enqueueing idempotent.
 * Bodies are erased after a successful send because they can contain single-use links.
 */
export const emailOutbox = pgTable(
  'email_outbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    dedupeKey: text('dedupe_key').notNull(),
    category: text('category').notNull(),
    toEmail: text('to_email').notNull(),
    subject: text('subject').notNull(),
    textBody: text('text_body').notNull(),
    htmlBody: text('html_body').notNull(),
    status: emailStatus('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('email_outbox_dedupe_uidx').on(t.dedupeKey),
    index('email_outbox_due_idx').on(t.status, t.nextAttemptAt),
  ],
);

export const jobRuns = pgTable('job_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  job: text('job').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  affected: integer('affected').notNull().default(0),
  error: text('error'),
}, (t) => [index('job_runs_job_idx').on(t.job, t.startedAt.desc())]);
