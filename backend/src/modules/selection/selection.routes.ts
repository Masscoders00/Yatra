import { Router } from 'express';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import type { Env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError, notFound } from '../../shared/errors.js';
import { audit } from '../audit/audit.service.js';
import type { EmailService } from '../email/email.service.js';
import { seatHoldEmail, type Lang } from '../email/templates.js';
import { REVIEWABLE_TRIP_STATUSES } from '../applications/rules.js';
import {
  assertConfirmable, countSeats, createHold, lockTrip, promoteWaitlist, releaseExpiredHolds, seatsAvailable,
  type PromotedHold,
} from './holds.js';

const uuid = z.string().uuid();
const { applications, trips, reservations, users, userProfiles, applicationDecisions } = schema;

export function selectionRouter({ db, email, env }: { db: Db; email: EmailService; env: Env }): Router {
  const r = Router();

  async function notifyHold(h: PromotedHold) {
    const [row] = await db
      .select({ email: users.email, name: userProfiles.fullName, lang: userProfiles.preferredLanguage, title: trips.title })
      .from(users)
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .innerJoin(trips, eq(trips.id, h.tripId))
      .where(eq(users.id, h.applicantId));
    if (!row) return;
    const link = `${env.APP_URL}/my-applications`;
    await email.send(seatHoldEmail(row.email, row.name, row.title, link, h.expiresAt, row.lang as Lang));
  }
  const notifyAll = (hs: PromotedHold[]) => Promise.allSettled(hs.map(notifyHold));

  // Organizer: select an applicant → 30-minute seat hold.
  r.post('/applications/:id/select', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const now = new Date();
    const hold = await db.transaction(async (tx) => {
      const [found] = await tx
        .select({ tripId: applications.tripId })
        .from(applications)
        .innerJoin(trips, eq(trips.id, applications.tripId))
        .where(and(eq(applications.id, id), eq(trips.organizerId, req.user!.id)));
      if (!found) throw notFound('Application not found');

      // Lock order is always trip → application, so concurrent calls can't deadlock.
      const trip = await lockTrip(tx, found.tripId);
      if (!REVIEWABLE_TRIP_STATUSES.includes(trip.status)) throw new AppError(409, 'trip_not_reviewable', 'This trip is no longer accepting decisions');
      const freed = await releaseExpiredHolds(tx, trip.id, now);
      const [app] = await tx.select().from(applications).where(eq(applications.id, id)).for('update');
      if (!app || !['submitted', 'shortlisted', 'waitlisted'].includes(app.status)) {
        throw new AppError(409, 'invalid_decision', `Cannot select an application that is ${app?.status}`);
      }
      const seats = await countSeats(tx, trip.id, now);
      if (seatsAvailable(trip.maxGroupSize, seats.confirmed, seats.held) < 1) {
        throw new AppError(409, 'trip_full', 'No seats are available. Waitlist this applicant instead.');
      }
      const expiresAt = await createHold(tx, trip.id, app, req.user!.id, 'Selected by organizer', now);
      await audit(tx, req, { action: 'application.select', resourceType: 'application', resourceId: id });
      return { applicationId: id, applicantId: app.applicantId, tripId: trip.id, expiresAt, freed };
    });
    await notifyHold(hold);
    res.status(201).json({ hold: { applicationId: id, expiresAt: hold.expiresAt } });
  });

  // Traveller: confirm the held seat. The deadline is validated inside the transaction.
  r.post('/applications/:id/confirm', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const now = new Date();
    try {
      await db.transaction(async (tx) => {
        const [own] = await tx.select({ tripId: applications.tripId }).from(applications)
          .where(and(eq(applications.id, id), eq(applications.applicantId, req.user!.id)));
        if (!own) throw notFound('Application not found');
        await lockTrip(tx, own.tripId);
        const [live] = await tx.select().from(reservations)
          .where(and(eq(reservations.applicationId, id), inArray(reservations.status, ['held', 'confirmed'])));
        if (!live) throw new AppError(409, 'no_seat', 'You do not hold a seat on this trip');
        assertConfirmable(live, now);
        await tx.update(reservations).set({ status: 'confirmed', confirmedAt: now }).where(eq(reservations.id, live.id));
        await tx.insert(applicationDecisions).values({ applicationId: id, fromStatus: 'selected', toStatus: 'selected', decidedBy: req.user!.id, reason: 'Seat confirmed by traveller' });
        await audit(tx, req, { action: 'reservation.confirm', resourceType: 'application', resourceId: id });
      });
    } catch (e) {
      // The failed transaction rolled back; release the expired hold in its own one and offer the seat on.
      if (e instanceof AppError && e.code === 'hold_expired') {
        const next = await db.transaction(async (tx) => {
          const [own] = await tx.select({ tripId: applications.tripId }).from(applications).where(eq(applications.id, id));
          await lockTrip(tx, own!.tripId);
          const freed = await releaseExpiredHolds(tx, own!.tripId, now);
          return promoteWaitlist(tx, own!.tripId, freed, now);
        });
        await notifyAll(next);
      }
      throw e;
    }
    res.json({ message: 'Seat confirmed' });
  });

  // Traveller: give up a held or confirmed seat. The freed seat goes to the waitlist.
  r.post('/applications/:id/cancel-seat', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const now = new Date();
    const next = await db.transaction(async (tx) => {
      const [own] = await tx.select({ tripId: applications.tripId }).from(applications)
        .where(and(eq(applications.id, id), eq(applications.applicantId, req.user!.id)));
      if (!own) throw notFound('Application not found');
      await lockTrip(tx, own.tripId);
      const [live] = await tx.select().from(reservations)
        .where(and(eq(reservations.applicationId, id), inArray(reservations.status, ['held', 'confirmed'])));
      if (!live) throw new AppError(409, 'no_seat', 'You do not hold a seat on this trip');
      await tx.update(reservations).set({ status: 'cancelled', releasedAt: now }).where(eq(reservations.id, live.id));
      await tx.update(applications).set({ status: 'withdrawn', updatedAt: now }).where(eq(applications.id, id));
      await tx.insert(applicationDecisions).values({ applicationId: id, fromStatus: 'selected', toStatus: 'withdrawn', decidedBy: req.user!.id, reason: 'Seat cancelled by traveller' });
      await audit(tx, req, { action: 'reservation.cancel', resourceType: 'application', resourceId: id });
      const freed = (await releaseExpiredHolds(tx, own.tripId, now)) + 1;
      return promoteWaitlist(tx, own.tripId, freed, now);
    });
    await notifyAll(next);
    res.json({ message: 'Seat released' });
  });

  return r;
}
