import { and, eq, gt, inArray } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.js';
import { schema as s } from '../../db/client.js';

export const TIERS = s.membershipTier.enumValues;
export type Tier = (typeof TIERS)[number];
/** Yearly fee in paise. Keep in step with frontend/src/lib/membership.ts. */
export const FEES: Record<Exclude<Tier, 'free'>, number> = { explorer: 100_000, voyager: 200_000 };

export const rank = (t: Tier) => TIERS.indexOf(t);

/** Current plan of each user; people without a live paid plan are left out (free). */
export async function activeTiers(db: Db | Tx, userIds: string[], now = new Date()): Promise<Map<string, { tier: Tier; expiresAt: Date }>> {
  if (!userIds.length) return new Map();
  const rows = await db.select().from(s.memberships).where(and(inArray(s.memberships.userId, userIds), gt(s.memberships.expiresAt, now)));
  return new Map(rows.map((r) => [r.userId, { tier: r.tier, expiresAt: r.expiresAt }]));
}

export async function membershipOf(db: Db | Tx, userId: string) {
  const live = (await activeTiers(db, [userId])).get(userId);
  const [pending] = await db.select({ tier: s.membershipRequests.tier }).from(s.membershipRequests)
    .where(and(eq(s.membershipRequests.userId, userId), eq(s.membershipRequests.status, 'pending')));
  return { tier: live?.tier ?? ('free' as Tier), expiresAt: live?.expiresAt ?? null, requested: pending?.tier ?? null };
}

/** A year from now, or from the current end date when renewing the same plan early. */
export function newExpiry(current: { tier: Tier; expiresAt: Date } | undefined, tier: Tier, now = new Date()): Date {
  const d = new Date(current?.tier === tier && current.expiresAt > now ? current.expiresAt : now);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d;
}
