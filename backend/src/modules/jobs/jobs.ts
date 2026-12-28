import { and, eq, inArray, lte, sql, type SQL } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.js';
import { schema } from '../../db/client.js';
import type { Env } from '../../config/env.js';
import { enqueueEmail } from '../email/outbox.js';
import { reminderEmail, seatHoldEmail, type Lang } from '../email/templates.js';
import { lockTrip, promoteWaitlist, releaseExpiredHolds, type PromotedHold } from '../selection/holds.js';

const { trips, reservations, users, userProfiles, tripLifecycleHistory } = schema;

/** Queues the "you've been selected / promoted" email inside the caller's transaction. */
export async function enqueueHoldEmail(tx: Db | Tx, env: Env, h: PromotedHold): Promise<void> {
  const [row] = await tx
    .select({ email: users.email, name: userProfiles.fullName, lang: userProfiles.preferredLanguage, title: trips.title })
    .from(users)
    .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
    .innerJoin(trips, eq(trips.id, h.tripId))
    .where(eq(users.id, h.applicantId));
  if (!row) return;
  await enqueueEmail(tx, seatHoldEmail(row.email, row.name, row.title, `${env.APP_URL}/applications`, h.expiresAt, row.lang as Lang), {
    category: 'seat_hold', dedupeKey: `hold:${h.applicationId}:${h.expiresAt.toISOString()}`,
  });
}

/** Releases holds past their deadline and offers the freed seats to the waitlist. */
export async function expireHolds(db: Db, env: Env, now = new Date()): Promise<number> {
  const due = await db
    .selectDistinct({ tripId: reservations.tripId })
    .from(reservations)
    .where(and(eq(reservations.status, 'held'), lte(reservations.holdExpiresAt, now)));
  let released = 0;
  for (const { tripId } of due) {
    await db.transaction(async (tx) => {
      await lockTrip(tx, tripId);
      const freed = await releaseExpiredHolds(tx, tripId, now);
      released += freed;
      for (const h of await promoteWaitlist(tx, tripId, freed, now)) await enqueueHoldEmail(tx, env, h);
    });
  }
  return released;
}

/** published → applications_closed once the deadline has passed (system actor). */
export async function closeExpiredApplications(db: Db, now = new Date()): Promise<number> {
  return db.transaction(async (tx) => {
    const closed = await tx
      .update(trips)
      .set({ status: 'applications_closed', updatedAt: now })
      .where(and(eq(trips.status, 'published'), lte(trips.applicationDeadline, now)))
      .returning({ id: trips.id });
    if (closed.length) {
      await tx.insert(tripLifecycleHistory).values(
        closed.map((t) => ({ tripId: t.id, fromStatus: 'published' as const, toStatus: 'applications_closed' as const, note: 'Application deadline passed' })),
      );
    }
    return closed.length;
  });
}

/** Local departure instant (09:00 in the trip's timezone on its start date), computed in SQL. */
const departureAt = sql<Date>`((${trips.startDate}::timestamp + interval '9 hours') at time zone ${trips.timezone})`;

/**
 * 7-day and 24-hour reminders for confirmed travellers. A reminder is only sent within 24h of its
 * due time (no stale reminders after downtime or late bookings) and only for trips still going ahead.
 * The dedupe key (kind + trip + traveller) makes re-running this job safe.
 */
export async function queueReminders(db: Db, env: Env, now = new Date()): Promise<number> {
  let queued = 0;
  for (const [kind, lead] of [['7d', '7 days'], ['1d', '1 day']] as const) {
    const rows = await db
      .select({
        tripId: trips.id, title: trips.title, startDate: trips.startDate, userId: reservations.applicantId,
        email: users.email, name: userProfiles.fullName, lang: userProfiles.preferredLanguage,
      })
      .from(reservations)
      .innerJoin(trips, eq(trips.id, reservations.tripId))
      .innerJoin(users, eq(users.id, reservations.applicantId))
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(and(
        eq(reservations.status, 'confirmed'),
        inArray(trips.status, ['published', 'applications_closed', 'selection', 'confirmed']),
        sql`${departureAt} - interval '${sql.raw(lead)}' <= ${now}`,
        sql`${departureAt} - interval '${sql.raw(lead)}' > ${new Date(now.getTime() - 24 * 3600_000)}`,
        sql`${departureAt} > ${now}`,
        // Optional emails: respect the traveller's latest choice (default on).
        sql`coalesce((select c.granted from consents c where c.user_id = ${reservations.applicantId} and c.kind = 'reminder_emails' order by c.created_at desc limit 1), true)`,
      ));
    for (const r of rows) {
      await enqueueEmail(
        db,
        reminderEmail(r.email, r.name, r.title, r.startDate, kind, `${env.APP_URL}/applications`, r.lang as Lang),
        { category: 'reminder', dedupeKey: `reminder:${kind}:${r.tripId}:${r.userId}` },
      );
      queued++;
    }
  }
  return queued;
}


/**
 * confirmed -> in_progress on the start date, in_progress -> completed after the end date,
 * both at local midnight in the trip's timezone (system actor).
 */
export async function progressTrips(db: Db, now = new Date()): Promise<number> {
  const move = (from: 'confirmed' | 'in_progress', to: 'in_progress' | 'completed', due: SQL) =>
    db.transaction(async (tx) => {
      const moved = await tx.update(trips).set({ status: to, updatedAt: now }).where(and(eq(trips.status, from), due)).returning({ id: trips.id });
      if (moved.length) {
        await tx.insert(tripLifecycleHistory).values(moved.map((t) => ({ tripId: t.id, fromStatus: from, toStatus: to, note: 'Scheduled' })));
      }
      return moved.length;
    });
  const started = await move('confirmed', 'in_progress', sql`(${trips.startDate}::timestamp at time zone ${trips.timezone}) <= ${now}`);
  const ended = await move('in_progress', 'completed', sql`((${trips.endDate}::timestamp + interval '1 day') at time zone ${trips.timezone}) <= ${now}`);
  return started + ended;
}
