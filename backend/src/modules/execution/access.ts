import { and, eq } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { notFound } from '../../shared/errors.js';

const { trips, reservations, users, userProfiles, organizerProfiles } = schema;

export type MemberRole = 'organizer' | 'traveller';
export interface Member { userId: string; name: string; role: MemberRole }

export const firstName = (full: string): string => full.trim().split(/\s+/)[0] || '—';

/**
 * Trip members are the organizer and travellers with a confirmed seat.
 * Everyone else gets a 404, so private trip spaces are not revealed.
 */
export async function requireMember(db: Db | Tx, tripId: string, userId: string) {
  const [trip] = await db.select().from(trips).where(eq(trips.id, tripId));
  if (!trip) throw notFound('Trip not found');
  if (trip.organizerId === userId) return { trip, role: 'organizer' as const };
  const [seat] = await db.select({ id: reservations.id }).from(reservations)
    .where(and(eq(reservations.tripId, tripId), eq(reservations.applicantId, userId), eq(reservations.status, 'confirmed')));
  if (!seat) throw notFound('Trip not found');
  return { trip, role: 'traveller' as const };
}

export async function requireOrganizer(db: Db | Tx, tripId: string, userId: string) {
  const m = await requireMember(db, tripId, userId);
  if (m.role !== 'organizer') throw notFound('Trip not found');
  return m.trip;
}

/** Travellers appear by first name only; the organizer by their public display name. */
export async function listMembers(db: Db | Tx, tripId: string): Promise<Member[]> {
  const org = await db.select({ userId: trips.organizerId, display: organizerProfiles.displayName, full: userProfiles.fullName })
    .from(trips)
    .leftJoin(organizerProfiles, eq(organizerProfiles.userId, trips.organizerId))
    .leftJoin(userProfiles, eq(userProfiles.userId, trips.organizerId))
    .where(eq(trips.id, tripId));
  const travellers = await db.select({ userId: reservations.applicantId, full: userProfiles.fullName })
    .from(reservations).innerJoin(userProfiles, eq(userProfiles.userId, reservations.applicantId))
    .where(and(eq(reservations.tripId, tripId), eq(reservations.status, 'confirmed')))
    .orderBy(reservations.confirmedAt);
  return [
    ...org.map((o) => ({ userId: o.userId, name: o.display ?? firstName(o.full ?? ''), role: 'organizer' as const })),
    ...travellers.map((x) => ({ userId: x.userId, name: firstName(x.full), role: 'traveller' as const })),
  ];
}

export const confirmedTravellers = (db: Db | Tx, tripId: string) =>
  db.select({ userId: users.id, email: users.email, name: userProfiles.fullName, lang: userProfiles.preferredLanguage })
    .from(reservations)
    .innerJoin(users, eq(users.id, reservations.applicantId))
    .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(and(eq(reservations.tripId, tripId), eq(reservations.status, 'confirmed')));
