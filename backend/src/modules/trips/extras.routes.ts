import express, { Router, type Request } from 'express';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { requireAuth } from '../../middleware/auth.js';
import { badRequest, notFound } from '../../shared/errors.js';
import { audit } from '../audit/audit.service.js';
import { PUBLIC_STATUSES } from './lifecycle.js';

const uuid = z.string().uuid();
const tripId = (req: Request) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) throw notFound('Trip not found');
  return id.data;
};
export const photoUrl = (id: string, updatedAt: Date | string | null | undefined) =>
  (updatedAt ? `/api/v1/trips/${id}/photo?v=${new Date(updatedAt).getTime()}` : null);

/** Mounted under /trips. */
export function tripPhotoRouter({ db }: { db: Db }): Router {
  const r = Router();

  const tripFor = async (id: string) => (await db.select({ organizerId: schema.trips.organizerId, status: schema.trips.status }).from(schema.trips).where(eq(schema.trips.id, id)))[0];
  const manages = (req: Request, organizerId: string) => !!req.user && (req.user.id === organizerId || req.user.roles.includes('admin'));

  // Same visibility as the trip itself.
  r.get('/:id/photo', async (req, res) => {
    const id = tripId(req);
    const trip = await tripFor(id);
    if (!trip) throw notFound('Photo not found');
    const open = PUBLIC_STATUSES.includes(trip.status);
    if (!open && !manages(req, trip.organizerId)) {
      const [applied] = req.user
        ? await db.select({ id: schema.applications.id }).from(schema.applications).where(and(eq(schema.applications.tripId, id), eq(schema.applications.applicantId, req.user.id))).limit(1)
        : [];
      if (!applied) throw notFound('Photo not found');
    }
    const [photo] = await db.select().from(schema.tripPhotos).where(eq(schema.tripPhotos.tripId, id));
    if (!photo) throw notFound('Photo not found');
    res.set('Cache-Control', open ? 'public, max-age=86400' : 'private, no-store').type('image/jpeg').send(photo.data);
  });

  r.put('/:id/photo', requireAuth, express.raw({ type: 'image/jpeg', limit: '600kb' }), async (req, res) => {
    const id = tripId(req);
    const trip = await tripFor(id);
    if (!trip || trip.organizerId !== req.user!.id) throw notFound('Trip not found');
    const data = req.body as Buffer;
    if (!Buffer.isBuffer(data) || data.length < 4 || data.readUIntBE(0, 3) !== 0xffd8ff) throw badRequest('Send a JPEG photo', 'invalid_photo');
    const updatedAt = new Date();
    await db.insert(schema.tripPhotos).values({ tripId: id, data, updatedAt })
      .onConflictDoUpdate({ target: schema.tripPhotos.tripId, set: { data, updatedAt } });
    await audit(db, req, { action: 'trip.photo_set', resourceType: 'trip', resourceId: id });
    res.json({ photoUrl: photoUrl(id, updatedAt) });
  });

  // The organizer, or an admin moderating it.
  r.delete('/:id/photo', requireAuth, async (req, res) => {
    const id = tripId(req);
    const trip = await tripFor(id);
    if (!trip || !manages(req, trip.organizerId)) throw notFound('Trip not found');
    await db.delete(schema.tripPhotos).where(eq(schema.tripPhotos.tripId, id));
    await audit(db, req, { action: 'trip.photo_remove', resourceType: 'trip', resourceId: id });
    res.status(204).end();
  });

  return r;
}

export function savedTripsRouter({ db }: { db: Db }): Router {
  const r = Router();
  r.use(requireAuth);

  r.get('/', async (req, res) => {
    const rows = await db.select({ id: schema.savedTrips.tripId }).from(schema.savedTrips).where(eq(schema.savedTrips.userId, req.user!.id));
    res.json({ tripIds: rows.map((x) => x.id) });
  });

  r.put('/:id', async (req, res) => {
    const id = tripId(req);
    const [trip] = await db.select({ id: schema.trips.id }).from(schema.trips).where(and(eq(schema.trips.id, id), inArray(schema.trips.status, PUBLIC_STATUSES)));
    if (!trip) throw notFound('Trip not found');
    await db.insert(schema.savedTrips).values({ userId: req.user!.id, tripId: id }).onConflictDoNothing();
    res.status(204).end();
  });

  r.delete('/:id', async (req, res) => {
    await db.delete(schema.savedTrips).where(and(eq(schema.savedTrips.userId, req.user!.id), eq(schema.savedTrips.tripId, tripId(req))));
    res.status(204).end();
  });

  return r;
}
