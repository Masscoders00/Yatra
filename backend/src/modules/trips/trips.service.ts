import type { Request } from 'express';
import { and, count, eq, inArray } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { AppError, badRequest, notFound } from '../../shared/errors.js';
import type { Env } from '../../config/env.js';
import { enqueueEmail } from '../email/outbox.js';
import { noticeEmail } from '../email/templates.js';
import { audit } from '../audit/audit.service.js';
import { canTransition, EDITABLE_STATUSES, type Actor, type TripStatus } from './lifecycle.js';
import {
  consistencyIssues, submitIssues, type TripFields,
} from './trips.schemas.js';

type TripRow = typeof schema.trips.$inferSelect;

/** Shape returned to clients; organizer's private data (phone, user id) is never included. */
export function serializeTrip(t: TripRow, organizerName: string | null, extra: Record<string, unknown> = {}) {
  return {
    id: t.id,
    status: t.status,
    title: t.title,
    summary: t.summary,
    description: t.description,
    category: t.category,
    interests: t.interests,
    pace: t.pace,
    accommodation: t.accommodation,
    destination: { name: t.destinationName, state: t.destinationState, country: t.country, lat: t.location.y, lng: t.location.x },
    departureCity: t.departureCity,
    startDate: t.startDate,
    endDate: t.endDate,
    timezone: t.timezone,
    applicationDeadline: t.applicationDeadline,
    applicationsOpen: t.status === 'published' && t.applicationDeadline > new Date(),
    price: { amountMinor: t.priceMinor, currency: t.currency },
    minTier: t.minTier,
    questions: t.questions,
    inclusions: t.inclusions,
    exclusions: t.exclusions,
    groupSize: { min: t.minGroupSize, max: t.maxGroupSize },
    organizer: { displayName: organizerName },
    publishedAt: t.publishedAt,
    ...extra,
  };
}

const toColumns = (f: Partial<TripFields>) => {
  const { lat, lng, applicationDeadline, ...rest } = f;
  return {
    ...rest,
    ...(applicationDeadline ? { applicationDeadline: new Date(applicationDeadline) } : {}),
    ...(lat !== undefined && lng !== undefined ? { location: { x: lng, y: lat } } : {}),
  };
};

export function createTripsService(db: Db, env: Env) {
  async function organizerName(userId: string): Promise<string | null> {
    const [o] = await db
      .select({ n: schema.organizerProfiles.displayName })
      .from(schema.organizerProfiles)
      .where(eq(schema.organizerProfiles.userId, userId));
    return o?.n ?? null;
  }

  /** Locks the trip row, validates the transition and records history. Call inside a transaction. */
  async function transition(
    tx: Tx, req: Request, tripId: string, to: TripStatus, actor: Actor, opts: { note?: string; ownerId?: string } = {},
  ): Promise<TripRow> {
    const [trip] = await tx.select().from(schema.trips).where(eq(schema.trips.id, tripId)).for('update');
    // Owners get a 404 for trips they don't own, so existence isn't leaked.
    if (!trip || (opts.ownerId && trip.organizerId !== opts.ownerId)) throw notFound('Trip not found');
    if (!canTransition(trip.status, to, actor)) {
      throw new AppError(409, 'invalid_transition', `Cannot move a trip from ${trip.status} to ${to}`);
    }
    const [updated] = await tx
      .update(schema.trips)
      .set({
        status: to,
        updatedAt: new Date(),
        ...(to === 'published' ? { publishedAt: new Date() } : {}),
      })
      .where(eq(schema.trips.id, tripId))
      .returning();
    await tx.insert(schema.tripLifecycleHistory).values({
      tripId, fromStatus: trip.status, toStatus: to, actorUserId: req.user!.id, note: opts.note ?? null,
    });
    await audit(tx, req, { action: `trip.${trip.status}->${to}`, resourceType: 'trip', resourceId: tripId });
    return updated!;
  }

  /** Tells everyone with a live application, in the same transaction as the cancellation. */
  async function notifyCancelled(tx: Tx, trip: TripRow) {
    const people = await tx
      .select({ id: schema.users.id, email: schema.users.email, name: schema.userProfiles.fullName, lang: schema.userProfiles.preferredLanguage })
      .from(schema.applications)
      .innerJoin(schema.users, eq(schema.users.id, schema.applications.applicantId))
      .innerJoin(schema.userProfiles, eq(schema.userProfiles.userId, schema.users.id))
      .where(and(eq(schema.applications.tripId, trip.id), inArray(schema.applications.status, ['submitted', 'shortlisted', 'waitlisted', 'selected'])));
    for (const p of people) {
      await enqueueEmail(tx, noticeEmail('tripCancelled', p.email, p.name, trip.title, `${env.APP_URL}/applications`, p.lang), {
        category: 'trip_cancelled', dedupeKey: `trip-cancelled:${trip.id}:${p.id}`,
      });
    }
  }

  return {
    /** The organizer commits to running the trip. Needs at least one confirmed traveller. */
    async confirmTrip(req: Request, tripId: string) {
      const row = await db.transaction(async (tx) => {
        const ownerId = req.user!.id;
        const [trip] = await tx.select().from(schema.trips).where(and(eq(schema.trips.id, tripId), eq(schema.trips.organizerId, ownerId))).for('update');
        if (!trip) throw notFound('Trip not found');
        const [seats] = await tx.select({ n: count() }).from(schema.reservations)
          .where(and(eq(schema.reservations.tripId, tripId), eq(schema.reservations.status, 'confirmed')));
        if (!seats?.n) throw new AppError(409, 'no_travellers', 'At least one traveller must confirm a seat first');
        if (trip.status === 'applications_closed') await transition(tx, req, tripId, 'selection', 'owner', { ownerId });
        return transition(tx, req, tripId, 'confirmed', 'owner', { ownerId });
      });
      return serializeTrip(row, await organizerName(row.organizerId));
    },
    organizerName,
    transition,

    async create(req: Request, input: TripFields) {
      const organizerId = req.user!.id;
      const [row] = await db.transaction(async (tx) => {
        const inserted = await tx
          .insert(schema.trips)
          .values({ ...(toColumns(input) as typeof schema.trips.$inferInsert), organizerId })
          .returning();
        await tx.insert(schema.tripLifecycleHistory).values({
          tripId: inserted[0]!.id, fromStatus: null, toStatus: 'draft', actorUserId: organizerId,
        });
        await audit(tx, req, { action: 'trip.create', resourceType: 'trip', resourceId: inserted[0]!.id });
        return inserted;
      });
      return serializeTrip(row!, await organizerName(organizerId));
    },

    async update(req: Request, tripId: string, patch: Partial<TripFields>) {
      const userId = req.user!.id;
      return db.transaction(async (tx) => {
        const [trip] = await tx.select().from(schema.trips).where(eq(schema.trips.id, tripId)).for('update');
        if (!trip || trip.organizerId !== userId) throw notFound('Trip not found');
        if (!EDITABLE_STATUSES.includes(trip.status)) {
          throw new AppError(409, 'not_editable', 'Only draft trips can be edited');
        }
        // Validate cross-field rules against the merged result, not just the patch.
        const merged = {
          startDate: patch.startDate ?? trip.startDate,
          endDate: patch.endDate ?? trip.endDate,
          minGroupSize: patch.minGroupSize ?? trip.minGroupSize,
          maxGroupSize: patch.maxGroupSize ?? trip.maxGroupSize,
          applicationDeadline: patch.applicationDeadline ?? trip.applicationDeadline.toISOString(),
        };
        const issues = consistencyIssues(merged);
        if (issues.length) throw new AppError(400, 'validation_error', 'Invalid request', Object.fromEntries(issues.map((i) => [i.path, [i.message]])));
        const [row] = await tx
          .update(schema.trips)
          .set({ ...toColumns(patch), updatedAt: new Date() })
          .where(eq(schema.trips.id, tripId))
          .returning();
        await audit(tx, req, { action: 'trip.update', resourceType: 'trip', resourceId: tripId });
        return serializeTrip(row!, await organizerName(userId));
      });
    },

    async submit(req: Request, tripId: string) {
      return db.transaction(async (tx) => {
        const [trip] = await tx.select().from(schema.trips).where(and(eq(schema.trips.id, tripId), eq(schema.trips.organizerId, req.user!.id)));
        if (!trip) throw notFound('Trip not found');
        const issues = submitIssues(trip);
        if (issues.length) throw badRequest(issues.join('. '), 'not_submittable');
        const row = await transition(tx, req, tripId, 'pending_approval', 'owner', { ownerId: req.user!.id });
        return serializeTrip(row, await organizerName(row.organizerId));
      });
    },

    async changeStatus(req: Request, tripId: string, to: TripStatus, actor: Actor, note?: string) {
      const row = await db.transaction(async (tx) => {
        const updated = await transition(tx, req, tripId, to, actor, { note, ownerId: actor === 'owner' ? req.user!.id : undefined });
        if (to === 'cancelled') await notifyCancelled(tx, updated);
        return updated;
      });
      return serializeTrip(row, await organizerName(row.organizerId));
    },
  };
}

export type TripsService = ReturnType<typeof createTripsService>;
