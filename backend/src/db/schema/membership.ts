import { sql } from 'drizzle-orm';
import { pgTable, pgEnum, uuid, integer, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { users } from './identity.js';
import { membershipTier } from './marketplace.js';

const ts = (name: string) => timestamp(name, { withTimezone: true });
export const membershipRequestStatus = pgEnum('membership_request_status', ['pending', 'approved', 'rejected', 'cancelled']);

/** The user's paid plan. No row, or an expired one, means the free plan. */
export const memberships = pgTable('memberships', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  tier: membershipTier('tier').notNull(),
  startsAt: ts('starts_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
});

/** Upgrades are approved by an admin once the fee has been received. */
export const membershipRequests = pgTable('membership_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tier: membershipTier('tier').notNull(),
  priceMinor: integer('price_minor').notNull(),
  status: membershipRequestStatus('status').notNull().default('pending'),
  decidedBy: uuid('decided_by').references(() => users.id),
  decidedAt: ts('decided_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
}, (t) => [uniqueIndex('membership_one_pending_uidx').on(t.userId).where(sql`${t.status} = 'pending'`), index('membership_requests_status_idx').on(t.status, t.createdAt)]);
