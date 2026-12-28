import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { requireAuth, requireRole, requireVerifiedEmail } from '../../middleware/auth.js';
import { notFound } from '../../shared/errors.js';
import { createDiscoveryService } from '../discovery/discovery.service.js';
import { PUBLIC_STATUSES } from './lifecycle.js';
import { serializeTrip, type TripsService } from './trips.service.js';
import { photoUrl } from './extras.routes.js';
import { createTripSchema, discoverySchema, updateTripSchema } from './trips.schemas.js';

const uuid = z.string().uuid();
const noteSchema = z.object({ note: z.string().trim().max(1000).optional() }).default({});
const requiredNote = z.object({ note: z.string().trim().min(3).max(1000) });

export function tripsRouter({ db, trips }: { db: Db; trips: TripsService }): Router {
  const r = Router();
  const discovery = createDiscoveryService(db);
  const organizerOnly = [requireAuth, requireRole('organizer')];

  // Public discovery.
  r.get('/', async (req, res) => {
    res.json(await discovery.search(discoverySchema.parse(req.query), req.user?.id));
  });

  r.get('/mine', ...organizerOnly, async (req, res) => {
    const rows = await db
      .select()
      .from(schema.trips)
      .where(eq(schema.trips.organizerId, req.user!.id))
      .orderBy(desc(schema.trips.createdAt));
    const name = await trips.organizerName(req.user!.id);
    const photos = await db.select({ tripId: schema.tripPhotos.tripId, updatedAt: schema.tripPhotos.updatedAt }).from(schema.tripPhotos)
      .innerJoin(schema.trips, eq(schema.trips.id, schema.tripPhotos.tripId)).where(eq(schema.trips.organizerId, req.user!.id));
    res.json({ trips: rows.map((t) => serializeTrip(t, name, { photoUrl: photoUrl(t.id, photos.find((p) => p.tripId === t.id)?.updatedAt) })) });
  });

  // Published trips are public; any other status is visible to the owner, admins and people who applied.
  r.get('/:id', async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    if (!id.success) throw notFound('Trip not found');
    const [trip] = await db.select().from(schema.trips).where(eq(schema.trips.id, id.data));
    const privileged = !!req.user && (trip?.organizerId === req.user.id || req.user.roles.includes('admin'));
    const [applied] = trip && req.user && !privileged
      ? await db.select({ id: schema.applications.id }).from(schema.applications)
          .where(and(eq(schema.applications.tripId, trip.id), eq(schema.applications.applicantId, req.user.id))).limit(1)
      : [];
    if (!trip || !(PUBLIC_STATUSES.includes(trip.status) || privileged || applied)) throw notFound('Trip not found');
    const history = privileged
      ? await db.select().from(schema.tripLifecycleHistory).where(eq(schema.tripLifecycleHistory.tripId, trip.id)).orderBy(schema.tripLifecycleHistory.createdAt)
      : undefined;
    const [photo] = await db.select({ updatedAt: schema.tripPhotos.updatedAt }).from(schema.tripPhotos).where(eq(schema.tripPhotos.tripId, trip.id));
    res.json({ trip: serializeTrip(trip, await trips.organizerName(trip.organizerId), { history, isOwner: trip.organizerId === req.user?.id, photoUrl: photoUrl(trip.id, photo?.updatedAt) }) });
  });

  r.post('/', ...organizerOnly, requireVerifiedEmail, async (req, res) => {
    res.status(201).json({ trip: await trips.create(req, createTripSchema.parse(req.body)) });
  });

  r.patch('/:id', ...organizerOnly, async (req, res) => {
    res.json({ trip: await trips.update(req, uuid.parse(req.params.id), updateTripSchema.parse(req.body)) });
  });

  r.post('/:id/submit', ...organizerOnly, async (req, res) => {
    res.json({ trip: await trips.submit(req, uuid.parse(req.params.id)) });
  });

  r.post('/:id/withdraw', ...organizerOnly, async (req, res) => {
    res.json({ trip: await trips.changeStatus(req, uuid.parse(req.params.id), 'draft', 'owner') });
  });

  r.post('/:id/close-applications', ...organizerOnly, async (req, res) => {
    res.json({ trip: await trips.changeStatus(req, uuid.parse(req.params.id), 'applications_closed', 'owner') });
  });

  r.post('/:id/confirm-trip', ...organizerOnly, async (req, res) => {
    res.json({ trip: await trips.confirmTrip(req, uuid.parse(req.params.id)) });
  });

  r.post('/:id/cancel', ...organizerOnly, async (req, res) => {
    const { note } = requiredNote.parse(req.body);
    res.json({ trip: await trips.changeStatus(req, uuid.parse(req.params.id), 'cancelled', 'owner', note) });
  });

  return r;
}

/** Mounted under /admin (alongside organizer review routes). */
export function tripsAdminRouter({ db, trips }: { db: Db; trips: TripsService }): Router {
  const r = Router();
  r.use(requireAuth, requireRole('admin'));

  r.get('/trips', async (req, res) => {
    const status = z.enum(schema.tripStatus.enumValues).default('pending_approval').parse(req.query.status ?? undefined);
    const rows = await db.select().from(schema.trips).where(eq(schema.trips.status, status)).orderBy(schema.trips.createdAt);
    res.json({ trips: rows.map((t) => serializeTrip(t, null)) });
  });

  r.post('/trips/:id/approve', async (req, res) => {
    const { note } = noteSchema.parse(req.body);
    res.json({ trip: await trips.changeStatus(req, uuid.parse(req.params.id), 'published', 'admin', note) });
  });

  // Rejection sends the trip back to draft with a reason for the organizer.
  r.post('/trips/:id/reject', async (req, res) => {
    const { note } = requiredNote.parse(req.body);
    res.json({ trip: await trips.changeStatus(req, uuid.parse(req.params.id), 'draft', 'admin', note) });
  });

  r.post('/trips/:id/cancel', async (req, res) => {
    const { note } = requiredNote.parse(req.body);
    res.json({ trip: await trips.changeStatus(req, uuid.parse(req.params.id), 'cancelled', 'admin', note) });
  });

  return r;
}
