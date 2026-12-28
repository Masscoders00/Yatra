import { Router } from 'express';
import { and, count, desc, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import type { Env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError, notFound } from '../../shared/errors.js';
import { audit } from '../audit/audit.service.js';
import { enqueueEmail } from '../email/outbox.js';
import { noticeEmail } from '../email/templates.js';
import { confirmedTravellers, firstName, listMembers, requireMember, requireOrganizer } from './access.js';
import type { ChatService } from './chat.service.js';
import { chatWritable, reviewsOpen } from './rules.js';

const {
  itineraryVersions, tripEmergencyInfo, chatMessages, chatMutes, incidents, incidentEvents, reviews, contentReports,
  trips, users, userRoles, userProfiles,
} = schema;
const uuid = z.uuid();

const itinerarySchema = z.object({
  // The version the editor started from (0 = none yet); a mismatch means someone else saved first.
  baseVersion: z.number().int().min(0),
  days: z.array(z.object({ title: z.string().trim().min(1).max(150), details: z.string().trim().max(3000).default('') })).min(1).max(60),
  changeNote: z.string().trim().max(500).default(''),
  important: z.boolean().default(false),
});
const emergencySchema = z.object({
  contactName: z.string().trim().min(2).max(120),
  contactPhone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number'),
  localNumbers: z.string().trim().max(1000).default(''),
  instructions: z.string().trim().max(3000).default(''),
});
const incidentSchema = z.object({
  category: z.enum(schema.incidentCategory.enumValues),
  severity: z.enum(schema.incidentSeverity.enumValues),
  description: z.string().trim().min(20).max(5000),
});
const reviewSchema = z.object({
  revieweeId: uuid, rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1500).default(''),
});
const reportSchema = z.object({
  targetType: z.enum(schema.reportTarget.enumValues), targetId: uuid, reason: z.string().trim().min(3).max(1000),
});

/** Everything a confirmed group uses during a trip. Access is checked per request. */
export function executionRouter({ db, env, chat }: { db: Db; env: Env; chat: ChatService }): Router {
  const r = Router();
  const tripIdOf = (v: unknown) => {
    const p = uuid.safeParse(v);
    if (!p.success) throw notFound('Trip not found');
    return p.data;
  };

  r.get('/trips/:tripId/hub', requireAuth, async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    const { trip, role } = await requireMember(db, id, req.user!.id);
    const members = await listMembers(db, id);
    const mutes = await db.select({ userId: chatMutes.userId }).from(chatMutes).where(eq(chatMutes.tripId, id));
    const muted = new Set(mutes.map((m) => m.userId));
    res.json({
      trip: { id, title: trip.title, status: trip.status, startDate: trip.startDate, endDate: trip.endDate, destination: trip.destinationName },
      role,
      me: req.user!.id,
      members: members.map((m) => (role === 'organizer' ? { ...m, muted: muted.has(m.userId) } : m)),
      chatOpen: chatWritable(trip.status),
      reviewsOpen: reviewsOpen(trip),
    });
  });

  // --- Itinerary ---
  r.get('/trips/:tripId/itinerary', requireAuth, async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    await requireMember(db, id, req.user!.id);
    const versions = await db.select({
      version: itineraryVersions.version, days: itineraryVersions.days, changeNote: itineraryVersions.changeNote,
      important: itineraryVersions.important, createdAt: itineraryVersions.createdAt,
    }).from(itineraryVersions).where(eq(itineraryVersions.tripId, id)).orderBy(desc(itineraryVersions.version)).limit(50);
    res.json({ current: versions[0] ?? null, history: versions });
  });

  r.put('/trips/:tripId/itinerary', requireAuth, async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    const input = itinerarySchema.parse(req.body);
    const version = await db.transaction(async (tx) => {
      await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, id)).for('update');
      const trip = await requireOrganizer(tx, id, req.user!.id);
      if (['cancelled', 'completed'].includes(trip.status)) throw new AppError(409, 'trip_finished', 'This trip can no longer be changed');
      const [last] = await tx.select({ v: itineraryVersions.version }).from(itineraryVersions)
        .where(eq(itineraryVersions.tripId, id)).orderBy(desc(itineraryVersions.version)).limit(1);
      if ((last?.v ?? 0) !== input.baseVersion) throw new AppError(409, 'version_conflict', 'The itinerary changed since you opened it. Reload and try again.');
      const next = input.baseVersion + 1;
      await tx.insert(itineraryVersions).values({
        tripId: id, version: next, days: input.days, changeNote: input.changeNote, important: input.important, createdBy: req.user!.id,
      });
      if (input.important) {
        for (const m of await confirmedTravellers(tx, id)) {
          await enqueueEmail(tx, noticeEmail('itinerary', m.email, m.name, trip.title, `${env.APP_URL}/trips/${id}/hub`, m.lang), {
            category: 'itinerary', dedupeKey: `itinerary:${id}:${next}:${m.userId}`,
          });
        }
      }
      await audit(tx, req, { action: 'itinerary.update', resourceType: 'trip', resourceId: id });
      return next;
    });
    res.json({ version });
  });

  // --- Emergency information ---
  r.get('/trips/:tripId/emergency', requireAuth, async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    await requireMember(db, id, req.user!.id);
    const [info] = await db.select().from(tripEmergencyInfo).where(eq(tripEmergencyInfo.tripId, id));
    res.json({ emergency: info ?? null });
  });

  r.put('/trips/:tripId/emergency', requireAuth, async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    const input = emergencySchema.parse(req.body);
    await requireOrganizer(db, id, req.user!.id);
    await db.insert(tripEmergencyInfo).values({ tripId: id, ...input })
      .onConflictDoUpdate({ target: tripEmergencyInfo.tripId, set: { ...input, updatedAt: new Date() } });
    await audit(db, req, { action: 'emergency.update', resourceType: 'trip', resourceId: id });
    res.json({ message: 'Saved' });
  });

  // --- Chat (live messages go over the WebSocket) ---
  r.get('/trips/:tripId/messages', requireAuth, async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    const before = z.iso.datetime().optional().parse(req.query.before);
    res.json({ messages: await chat.history(id, req.user!.id, before ? new Date(before) : undefined) });
  });

  r.delete('/trips/:tripId/messages/:messageId', requireAuth, async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    const messageId = uuid.parse(req.params.messageId);
    await chat.remove(id, req.user!.id, messageId);
    await audit(db, req, { action: 'chat.remove', resourceType: 'chat_message', resourceId: messageId });
    res.json({ message: 'Message removed' });
  });

  r.put('/trips/:tripId/mutes/:userId', requireAuth, async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    const userId = uuid.parse(req.params.userId);
    const { muted } = z.object({ muted: z.boolean() }).parse(req.body);
    await requireOrganizer(db, id, req.user!.id);
    if (userId === req.user!.id) throw new AppError(400, 'bad_request', 'You cannot mute yourself');
    await requireMember(db, id, userId);
    if (muted) await db.insert(chatMutes).values({ tripId: id, userId, mutedBy: req.user!.id }).onConflictDoNothing();
    else await db.delete(chatMutes).where(and(eq(chatMutes.tripId, id), eq(chatMutes.userId, userId)));
    await audit(db, req, { action: muted ? 'chat.mute' : 'chat.unmute', resourceType: 'user', resourceId: userId });
    res.json({ message: 'Saved' });
  });

  // --- Incidents (confidential: the organizer is not told) ---
  r.post('/trips/:tripId/incidents', requireAuth, async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    const input = incidentSchema.parse(req.body);
    const userId = req.user!.id;
    await requireMember(db, id, userId);
    const [recent] = await db.select({ n: count() }).from(incidents)
      .where(and(eq(incidents.reporterId, userId), gt(incidents.createdAt, new Date(Date.now() - 3600_000))));
    if ((recent?.n ?? 0) >= 10) throw new AppError(429, 'rate_limited', 'Too many reports in the last hour');
    const incident = await db.transaction(async (tx) => {
      const [row] = await tx.insert(incidents).values({ ...input, tripId: id, reporterId: userId }).returning();
      await tx.insert(incidentEvents).values({ incidentId: row!.id, actorId: userId, toStatus: 'open', internal: false });
      if (input.severity === 'high' || input.severity === 'critical') {
        const admins = await tx.select({ id: users.id, email: users.email, name: userProfiles.fullName, lang: userProfiles.preferredLanguage })
          .from(userRoles).innerJoin(users, eq(users.id, userRoles.userId)).innerJoin(userProfiles, eq(userProfiles.userId, users.id))
          .where(and(eq(userRoles.role, 'admin'), eq(users.status, 'active')));
        for (const a of admins) {
          await enqueueEmail(tx, noticeEmail('incidentAlert', a.email, a.name, '', `${env.APP_URL}/moderation`, a.lang), {
            category: 'incident_alert', dedupeKey: `incident-alert:${row!.id}:${a.id}`,
          });
        }
      }
      await audit(tx, req, { action: 'incident.create', resourceType: 'incident', resourceId: row!.id });
      return row!;
    });
    res.status(201).json({ incident: { id: incident.id, status: incident.status } });
  });

  /** The reporter's own cases on this trip, with public updates only. */
  r.get('/trips/:tripId/incidents/mine', requireAuth, async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    const rows = await db.select().from(incidents)
      .where(and(eq(incidents.tripId, id), eq(incidents.reporterId, req.user!.id))).orderBy(desc(incidents.createdAt));
    const out = [];
    for (const { assignedTo: _a, reporterId: _r, ...i } of rows) {
      const updates = await db.select({ id: incidentEvents.id, toStatus: incidentEvents.toStatus, note: incidentEvents.note, createdAt: incidentEvents.createdAt })
        .from(incidentEvents).where(and(eq(incidentEvents.incidentId, i.id), eq(incidentEvents.internal, false))).orderBy(incidentEvents.createdAt);
      out.push({ ...i, updates });
    }
    res.json({ incidents: out });
  });

  // --- Reviews ---
  r.get('/trips/:tripId/reviews', requireAuth, async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    await requireMember(db, id, req.user!.id);
    const me = req.user!.id;
    const cols = { id: reviews.id, revieweeId: reviews.revieweeId, rating: reviews.rating, comment: reviews.comment, createdAt: reviews.createdAt };
    const given = await db.select(cols).from(reviews).where(and(eq(reviews.tripId, id), eq(reviews.reviewerId, me)));
    const received = await db.select({ ...cols, reviewer: userProfiles.fullName }).from(reviews)
      .innerJoin(userProfiles, eq(userProfiles.userId, reviews.reviewerId))
      .where(and(eq(reviews.tripId, id), eq(reviews.revieweeId, me), isNull(reviews.hiddenAt)));
    res.json({ given, received: received.map((x) => ({ ...x, reviewer: firstName(x.reviewer) })) });
  });

  r.post('/trips/:tripId/reviews', requireAuth, async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    const input = reviewSchema.parse(req.body);
    const me = req.user!.id;
    const { trip } = await requireMember(db, id, me);
    if (!reviewsOpen(trip)) throw new AppError(409, 'reviews_closed', 'Reviews are open for 30 days after a trip is completed');
    if (input.revieweeId === me) throw new AppError(400, 'bad_request', 'You cannot review yourself');
    await requireMember(db, id, input.revieweeId);
    const [row] = await db.insert(reviews).values({ ...input, tripId: id, reviewerId: me }).onConflictDoNothing().returning({ id: reviews.id });
    if (!row) throw new AppError(409, 'already_reviewed', 'You have already reviewed this person for this trip');
    await audit(db, req, { action: 'review.create', resourceType: 'review', resourceId: row.id });
    res.status(201).json({ id: row.id });
  });

  /** Public: what past travellers said about the organizer of a published trip. */
  r.get('/trips/:tripId/organizer-reviews', async (req, res) => {
    const id = tripIdOf(req.params.tripId);
    const [trip] = await db.select({ organizerId: trips.organizerId, status: trips.status }).from(trips).where(eq(trips.id, id));
    if (!trip || trip.status !== 'published') throw notFound('Trip not found');
    const rows = await db.select({ id: reviews.id, rating: reviews.rating, comment: reviews.comment, createdAt: reviews.createdAt, reviewer: userProfiles.fullName, tripTitle: trips.title })
      .from(reviews).innerJoin(trips, eq(trips.id, reviews.tripId)).innerJoin(userProfiles, eq(userProfiles.userId, reviews.reviewerId))
      .where(and(eq(reviews.revieweeId, trip.organizerId), eq(trips.organizerId, trip.organizerId), isNull(reviews.hiddenAt)))
      .orderBy(desc(reviews.createdAt)).limit(20);
    res.json({ reviews: rows.map((x) => ({ ...x, reviewer: firstName(x.reviewer) })) });
  });

  // --- Reporting a chat message or review ---
  r.post('/reports', requireAuth, async (req, res) => {
    const input = reportSchema.parse(req.body);
    const me = req.user!.id;
    const [target] = input.targetType === 'message'
      ? await db.select({ tripId: chatMessages.tripId }).from(chatMessages).where(eq(chatMessages.id, input.targetId))
      : await db.select({ tripId: reviews.tripId }).from(reviews).where(eq(reviews.id, input.targetId));
    if (!target) throw notFound('Content not found');
    await requireMember(db, target.tripId, me);
    const [row] = await db.insert(contentReports).values({ ...input, reporterId: me }).onConflictDoNothing().returning({ id: contentReports.id });
    if (!row) throw new AppError(409, 'already_reported', 'You have already reported this');
    await audit(db, req, { action: 'content.report', resourceType: input.targetType, resourceId: input.targetId });
    res.status(201).json({ message: 'Report received' });
  });

  return r;
}
