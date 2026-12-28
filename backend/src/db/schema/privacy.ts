import { sql } from 'drizzle-orm';
import { pgTable, pgEnum, uuid, text, boolean, timestamp, jsonb, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { users } from './identity.js';

const ts = (name: string) => timestamp(name, { withTimezone: true });

export const consentKind = pgEnum('consent_kind', ['terms', 'privacy', 'reminder_emails']);

/** Append-only consent history. The latest row per kind is the current choice. */
export const consents = pgTable('consents', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind: consentKind('kind').notNull(),
  version: text('version').notNull(),
  granted: boolean('granted').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
}, (t) => [index('consents_user_idx').on(t.userId, t.kind, t.createdAt)]);

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
}, (t) => [uniqueIndex('prt_token_hash_uidx').on(t.tokenHash), index('prt_user_idx').on(t.userId)]);

export const exportStatus = pgEnum('export_status', ['pending', 'ready', 'expired']);

/** The export itself is stored here (not in public storage) and erased when it expires. */
export const dataExports = pgTable('data_exports', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  status: exportStatus('status').notNull().default('pending'),
  payload: jsonb('payload').$type<Record<string, unknown>>(),
  expiresAt: ts('expires_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
}, (t) => [uniqueIndex('exports_one_pending_uidx').on(t.userId).where(sql`${t.status} = 'pending'`), index('exports_user_idx').on(t.userId, t.createdAt)]);

export const deletionStatus = pgEnum('deletion_status', ['scheduled', 'cancelled', 'completed']);

/** Minimal record kept after deletion so it can be reapplied if an old backup is restored. */
export const deletionRequests = pgTable('deletion_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  status: deletionStatus('status').notNull().default('scheduled'),
  cancelTokenHash: text('cancel_token_hash'),
  scheduledFor: ts('scheduled_for').notNull(),
  completedAt: ts('completed_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
}, (t) => [uniqueIndex('deletion_one_open_uidx').on(t.userId).where(sql`${t.status} = 'scheduled'`)]);
