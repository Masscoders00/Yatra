import { and, eq, lte, sql, asc } from 'drizzle-orm';
import type { Tx } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { AppError, notFound } from '../../shared/errors.js';

const { trips, applications, reservations, applicationDecisions } = schema;

export const HOLD_MINUTES = 30;
/** Trip statuses in which seats can still be confirmed, given up or offered to the waitlist. */
export const SEAT_TRIP_STATUSES: string[] = ['published', 'applications_closed', 'selection', 'confirmed'];
export const holdExpiry = (now = new Date()) => new Date(now.getTime() + HOLD_MINUTES * 60_000);

/** Seats still free given confirmed seats and unexpired holds. Pure, for testing. */
export function seatsAvailable(max: number, confirmed: number, activeHolds: number): number {
  return Math.max(0, max - confirmed - activeHolds);
}

export interface PromotedHold { applicationId: string; applicantId: string; tripId: string; expiresAt: Date }

/** Locks the trip row so concurrent select/confirm calls on one trip are serialized. */
export async function lockTrip(tx: Tx, tripId: string) {
  const [trip] = await tx.select().from(trips).where(eq(trips.id, tripId)).for('update');
  if (!trip) throw notFound('Trip not found');
  return trip;
}

export async function countSeats(tx: Tx, tripId: string, now: Date) {
  const [row] = await tx
    .select({
      confirmed: sql<number>`count(*) filter (where ${reservations.status} = 'confirmed')::int`,
      held: sql<number>`count(*) filter (where ${reservations.status} = 'held' and ${reservations.holdExpiresAt} > ${now})::int`,
    })
    .from(reservations)
    .where(eq(reservations.tripId, tripId));
  return { confirmed: row?.confirmed ?? 0, held: row?.held ?? 0 };
}

/**
 * Lazy expiry (a background worker arrives in Stage 4): turns expired holds into 'expired'
 * and returns the applicants to the organizer's shortlist. Returns how many seats were freed.
 */
export async function releaseExpiredHolds(tx: Tx, tripId: string, now: Date): Promise<number> {
  const expired = await tx
    .update(reservations)
    .set({ status: 'expired', releasedAt: now })
    .where(and(eq(reservations.tripId, tripId), eq(reservations.status, 'held'), lte(reservations.holdExpiresAt, now)))
    .returning({ applicationId: reservations.applicationId, applicantId: reservations.applicantId });
  for (const e of expired) {
    await tx.update(applications).set({ status: 'shortlisted', updatedAt: now }).where(eq(applications.id, e.applicationId));
    await tx.insert(applicationDecisions).values({
      applicationId: e.applicationId, fromStatus: 'selected', toStatus: 'shortlisted', decidedBy: e.applicantId, reason: 'Seat hold expired',
    });
  }
  return expired.length;
}

/** Creates a hold for an application. Caller must have locked the trip and checked capacity. */
export async function createHold(tx: Tx, tripId: string, app: { id: string; applicantId: string; status: string }, decidedBy: string, reason: string, now: Date) {
  const expiresAt = holdExpiry(now);
  await tx.insert(reservations).values({ tripId, applicationId: app.id, applicantId: app.applicantId, holdExpiresAt: expiresAt });
  await tx.update(applications).set({ status: 'selected', updatedAt: now }).where(eq(applications.id, app.id));
  await tx.insert(applicationDecisions).values({
    applicationId: app.id, fromStatus: app.status as never, toStatus: 'selected', decidedBy, reason,
  });
  return expiresAt;
}

/** Offers up to `seats` freed seats to waitlisted applicants, oldest application first. */
export async function promoteWaitlist(tx: Tx, tripId: string, seats: number, now: Date): Promise<PromotedHold[]> {
  if (seats <= 0) return [];
  const [trip] = await tx.select({ status: trips.status }).from(trips).where(eq(trips.id, tripId));
  if (!trip || !SEAT_TRIP_STATUSES.includes(trip.status)) return [];
  const next = await tx
    .select()
    .from(applications)
    .where(and(eq(applications.tripId, tripId), eq(applications.status, 'waitlisted')))
    .orderBy(asc(applications.createdAt))
    .limit(seats)
    .for('update');
  const out: PromotedHold[] = [];
  for (const a of next) {
    const expiresAt = await createHold(tx, tripId, a, a.applicantId, 'Promoted from waitlist', now);
    out.push({ applicationId: a.id, applicantId: a.applicantId, tripId, expiresAt });
  }
  return out;
}

export function assertConfirmable(res: { status: string; holdExpiresAt: Date }, now: Date) {
  if (res.status === 'confirmed') throw new AppError(409, 'already_confirmed', 'Your seat is already confirmed');
  if (res.status !== 'held' || res.holdExpiresAt <= now) throw new AppError(409, 'hold_expired', 'Your seat hold has expired');
}
