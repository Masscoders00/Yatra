import { Router, type Request } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { requireAuth, requireVerifiedEmail } from '../../middleware/auth.js';
import { AppError, notFound } from '../../shared/errors.js';
import { audit } from '../audit/audit.service.js';
import { activeTiers, membershipOf, rank } from '../memberships/memberships.js';
import { evaluateCompatibility, summarize, type TravellerFacts } from '../selection/compatibility.js';
import {
  APPLICATION_POLICY_VERSION, REVIEWABLE_TRIP_STATUSES, canDecide, canWithdraw, decisionTarget, validateAnswers,
  type AppStatus,
} from './rules.js';

const uuid = z.string().uuid();
const { applications, trips, applicationDecisions } = schema;

const submitSchema = z.object({
  answers: z.record(z.string(), z.unknown()).default({}),
  expectations: z.string().trim().max(1000).default(''),
  // Explicit acknowledgement of the trip terms and payment/cancellation responsibilities.
  acceptTerms: z.literal(true, { error: 'You must accept the trip terms to apply' }),
});

const decisionSchema = z.object({
  decision: z.enum(['shortlist', 'waitlist', 'decline']),
  reason: z.string().trim().max(1000).optional(),
});

export function applicationsRouter({ db }: { db: Db }): Router {
  const r = Router();

  /** An organizer may only touch applications to their own trips; others get 404. */
  async function loadForOrganizer(req: Request, applicationId: string) {
    const [row] = await db
      .select({ app: applications, trip: trips })
      .from(applications)
      .innerJoin(trips, eq(trips.id, applications.tripId))
      .where(and(eq(applications.id, applicationId), eq(trips.organizerId, req.user!.id)));
    if (!row) throw notFound('Application not found');
    return row;
  }

  // Apply to a trip.
  r.post('/trips/:tripId/applications', requireAuth, requireVerifiedEmail, async (req, res) => {
    const tripId = uuid.parse(req.params.tripId);
    const input = submitSchema.parse(req.body);
    const userId = req.user!.id;

    const created = await db.transaction(async (tx) => {
      const [trip] = await tx.select().from(trips).where(eq(trips.id, tripId));
      if (!trip || trip.status !== 'published') throw notFound('Trip not found');
      if (trip.organizerId === userId) throw new AppError(403, 'own_trip', 'You cannot apply to your own trip');
      if (trip.applicationDeadline <= new Date()) throw new AppError(409, 'applications_closed', 'Applications for this trip are closed');

      if (rank((await membershipOf(tx, userId)).tier) < rank(trip.minTier)) {
        throw new AppError(403, 'membership_required', 'Your membership does not include this trip. Upgrade to apply.');
      }

      const { snapshot, errors } = validateAnswers(trip.questions, input.answers);
      if (Object.keys(errors).length) throw new AppError(400, 'validation_error', 'Invalid request', errors);

      const [profile] = await tx.select().from(schema.userProfiles).where(eq(schema.userProfiles.userId, userId));
      const [prefs] = await tx.select().from(schema.travellerPreferences).where(eq(schema.travellerPreferences.userId, userId));
      const { userId: _u, updatedAt: _t, ...prefsRest } = prefs ?? ({} as Record<string, unknown>);

      const [row] = await tx
        .insert(applications)
        .values({
          tripId,
          applicantId: userId,
          answers: snapshot,
          expectations: input.expectations,
          // Accessibility information is deliberately never part of the snapshot.
          profileSnapshot: { fullName: profile?.fullName, preferredLanguage: profile?.preferredLanguage, preferences: prefsRest },
          policyVersion: APPLICATION_POLICY_VERSION,
          termsAcceptedAt: new Date(),
        })
        .onConflictDoNothing()
        .returning();
      if (!row) throw new AppError(409, 'already_applied', 'You have already applied to this trip');
      await audit(tx, req, { action: 'application.submit', resourceType: 'application', resourceId: row.id });
      return row;
    });
    res.status(201).json({ application: created });
  });

  // The traveller's own applications.
  r.get('/applications/me', requireAuth, async (req, res) => {
    const rows = await db
      .select({
        id: applications.id,
        status: applications.status,
        createdAt: applications.createdAt,
        tripId: trips.id,
        tripTitle: trips.title,
        destination: trips.destinationName,
        startDate: trips.startDate,
        tripStatus: trips.status,
        seatStatus: schema.reservations.status,
        holdExpiresAt: schema.reservations.holdExpiresAt,
      })
      .from(applications)
      .innerJoin(trips, eq(trips.id, applications.tripId))
      .leftJoin(schema.reservations, and(eq(schema.reservations.applicationId, applications.id), inArray(schema.reservations.status, ['held', 'confirmed'])))
      .where(eq(applications.applicantId, req.user!.id))
      .orderBy(desc(applications.createdAt));
    res.json({ applications: rows });
  });

  r.get('/applications/:id', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const [row] = await db
      .select({ app: applications, organizerId: trips.organizerId })
      .from(applications)
      .innerJoin(trips, eq(trips.id, applications.tripId))
      .where(eq(applications.id, id));
    const isApplicant = row?.app.applicantId === req.user!.id;
    const isOrganizer = row?.organizerId === req.user!.id;
    if (!row || !(isApplicant || isOrganizer)) throw notFound('Application not found');
    // Decision reasons are internal to the organizer.
    const decisions = isOrganizer
      ? await db.select().from(applicationDecisions).where(eq(applicationDecisions.applicationId, id)).orderBy(applicationDecisions.createdAt)
      : undefined;
    res.json({ application: row.app, decisions });
  });

  r.post('/applications/:id/withdraw', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    await db.transaction(async (tx) => {
      const [app] = await tx.select().from(applications).where(and(eq(applications.id, id), eq(applications.applicantId, req.user!.id))).for('update');
      if (!app) throw notFound('Application not found');
      if (!canWithdraw(app.status)) throw new AppError(409, 'cannot_withdraw', `An application that is ${app.status} cannot be withdrawn here`);
      await tx.update(applications).set({ status: 'withdrawn', updatedAt: new Date() }).where(eq(applications.id, id));
      await tx.insert(applicationDecisions).values({ applicationId: id, fromStatus: app.status, toStatus: 'withdrawn', decidedBy: req.user!.id, reason: 'Withdrawn by applicant' });
      await audit(tx, req, { action: 'application.withdraw', resourceType: 'application', resourceId: id });
    });
    res.json({ message: 'Application withdrawn' });
  });

  // Organizer: applicants for one of their own trips.
  r.get('/trips/:tripId/applications', requireAuth, async (req, res) => {
    const tripId = uuid.parse(req.params.tripId);
    const status = z.enum(schema.applicationStatus.enumValues).optional().parse(req.query.status ?? undefined);
    const [trip] = await db.select().from(trips).where(and(eq(trips.id, tripId), eq(trips.organizerId, req.user!.id)));
    if (!trip) throw notFound('Trip not found');
    // Applicant email/phone are never returned; organizers see only the application snapshot.
    const rows = await db
      .select({ id: applications.id, applicantId: applications.applicantId, status: applications.status, createdAt: applications.createdAt, answers: applications.answers, expectations: applications.expectations, profile: applications.profileSnapshot })
      .from(applications)
      .where(and(eq(applications.tripId, tripId), status ? eq(applications.status, status) : inArray(applications.status, ['submitted', 'shortlisted', 'waitlisted', 'selected', 'declined'])))
      .orderBy(applications.createdAt);
    const tiers = await activeTiers(db, rows.map((a) => a.applicantId));
    const withCompat = rows.map(({ applicantId, ...a }) => {
      const prefs = ((a.profile as { preferences?: TravellerFacts }).preferences ?? {}) as TravellerFacts;
      const factors = evaluateCompatibility(trip, prefs);
      return { ...a, tier: tiers.get(applicantId)?.tier ?? 'free' as const, compatibility: { factors, summary: summarize(factors) } };
    });
    // Paid plans include being listed first; the sort keeps the application order within a plan.
    withCompat.sort((a, b) => rank(b.tier) - rank(a.tier));
    const [seatRow] = await db.select({
      confirmed: sql<number>`count(*) filter (where ${schema.reservations.status} = 'confirmed')::int`,
      held: sql<number>`count(*) filter (where ${schema.reservations.status} = 'held' and ${schema.reservations.holdExpiresAt} > now())::int`,
    }).from(schema.reservations).where(eq(schema.reservations.tripId, tripId));
    res.json({ applications: withCompat, seats: { max: trip.maxGroupSize, confirmed: seatRow?.confirmed ?? 0, held: seatRow?.held ?? 0 } });
  });

  // Organizer decision: shortlist / waitlist / decline (selecting a seat arrives with seat holds).
  r.post('/applications/:id/decision', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const { decision, reason } = decisionSchema.parse(req.body);
    if (decision === 'decline' && !reason) throw new AppError(400, 'reason_required', 'A reason is required to decline');

    await db.transaction(async (tx) => {
      const found = await loadForOrganizer(req, id);
      if (!REVIEWABLE_TRIP_STATUSES.includes(found.trip.status)) throw new AppError(409, 'trip_not_reviewable', 'This trip is no longer accepting decisions');
      const [app] = await tx.select().from(applications).where(eq(applications.id, id)).for('update');
      const from = app!.status as AppStatus;
      if (!canDecide(from, decision)) throw new AppError(409, 'invalid_decision', `Cannot ${decision} an application that is ${from}`);
      const to = decisionTarget(decision);
      await tx.update(applications).set({ status: to, updatedAt: new Date() }).where(eq(applications.id, id));
      await tx.insert(applicationDecisions).values({ applicationId: id, fromStatus: from, toStatus: to, decidedBy: req.user!.id, reason: reason ?? null });
      await audit(tx, req, { action: `application.${decision}`, resourceType: 'application', resourceId: id });
    });
    res.json({ message: 'Decision recorded' });
  });

  return r;
}
