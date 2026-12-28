import { and, desc, eq, gt, inArray, isNull, lte, notInArray, or, sql } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.js';
import { schema as s } from '../../db/client.js';
import type { Env } from '../../config/env.js';
import { enqueueEmail } from '../email/outbox.js';
import { accountEmail } from '../email/templates.js';
import { generateToken, hashToken } from '../auth/tokens.js';
import { DELETION_GRACE_DAYS, EXPORT_TTL_DAYS, days } from './policy.js';

/** Signs the user out everywhere. */
export const revokeSessions = (db: Db | Tx, userId: string) => db.execute(sql`delete from "session" where sess->>'userId' = ${userId}`);

export async function contact(db: Db | Tx, userId: string) {
  const [u] = await db.select({ email: s.users.email, name: s.userProfiles.fullName, lang: s.userProfiles.preferredLanguage })
    .from(s.users).innerJoin(s.userProfiles, eq(s.userProfiles.userId, s.users.id)).where(eq(s.users.id, userId));
  return u;
}

/**
 * Everything the user gave us or that describes them. Other people's data, reviewer identities,
 * organizers' internal decision reasons and staff-only incident notes are deliberately left out.
 */
export async function buildExport(db: Db | Tx, userId: string): Promise<Record<string, unknown>> {
  const [account] = await db.select({ email: s.users.email, emailVerifiedAt: s.users.emailVerifiedAt, createdAt: s.users.createdAt }).from(s.users).where(eq(s.users.id, userId));
  const [profile] = await db.select({ fullName: s.userProfiles.fullName, preferredLanguage: s.userProfiles.preferredLanguage }).from(s.userProfiles).where(eq(s.userProfiles.userId, userId));
  const [preferences] = await db.select().from(s.travellerPreferences).where(eq(s.travellerPreferences.userId, userId));
  const incidents = await db.select({ id: s.incidents.id, category: s.incidents.category, severity: s.incidents.severity, description: s.incidents.description, status: s.incidents.status, createdAt: s.incidents.createdAt })
    .from(s.incidents).where(eq(s.incidents.reporterId, userId));
  const updates = incidents.length
    ? await db.select({ incidentId: s.incidentEvents.incidentId, status: s.incidentEvents.toStatus, note: s.incidentEvents.note, createdAt: s.incidentEvents.createdAt })
        .from(s.incidentEvents).where(and(inArray(s.incidentEvents.incidentId, incidents.map((i) => i.id)), eq(s.incidentEvents.internal, false)))
    : [];
  return {
    generatedAt: new Date().toISOString(),
    account, profile, preferences: preferences ?? null,
    roles: (await db.select({ role: s.userRoles.role }).from(s.userRoles).where(eq(s.userRoles.userId, userId))).map((r) => r.role),
    consents: await db.select({ kind: s.consents.kind, version: s.consents.version, granted: s.consents.granted, at: s.consents.createdAt }).from(s.consents).where(eq(s.consents.userId, userId)).orderBy(s.consents.createdAt),
    organizerApplications: await db.select({ businessName: s.organizerApplications.businessName, description: s.organizerApplications.description, contactPhone: s.organizerApplications.contactPhone, websiteUrl: s.organizerApplications.websiteUrl, status: s.organizerApplications.status, createdAt: s.organizerApplications.createdAt })
      .from(s.organizerApplications).where(eq(s.organizerApplications.userId, userId)),
    organizedTrips: await db.select({ title: s.trips.title, summary: s.trips.summary, description: s.trips.description, destination: s.trips.destinationName, startDate: s.trips.startDate, endDate: s.trips.endDate, status: s.trips.status })
      .from(s.trips).where(eq(s.trips.organizerId, userId)),
    savedTrips: await db.select({ trip: s.trips.title, savedAt: s.savedTrips.createdAt }).from(s.savedTrips).innerJoin(s.trips, eq(s.trips.id, s.savedTrips.tripId)).where(eq(s.savedTrips.userId, userId)),
    applications: await db.select({ trip: s.trips.title, startDate: s.trips.startDate, status: s.applications.status, answers: s.applications.answers, expectations: s.applications.expectations, profileSnapshot: s.applications.profileSnapshot, createdAt: s.applications.createdAt })
      .from(s.applications).innerJoin(s.trips, eq(s.trips.id, s.applications.tripId)).where(eq(s.applications.applicantId, userId)),
    memberships: await db.select({ plan: s.memberships.tier, startsAt: s.memberships.startsAt, expiresAt: s.memberships.expiresAt }).from(s.memberships).where(eq(s.memberships.userId, userId)),
    membershipRequests: await db.select({ plan: s.membershipRequests.tier, priceMinor: s.membershipRequests.priceMinor, status: s.membershipRequests.status, createdAt: s.membershipRequests.createdAt }).from(s.membershipRequests).where(eq(s.membershipRequests.userId, userId)),
    seats: await db.select({ trip: s.trips.title, status: s.reservations.status, confirmedAt: s.reservations.confirmedAt })
      .from(s.reservations).innerJoin(s.trips, eq(s.trips.id, s.reservations.tripId)).where(eq(s.reservations.applicantId, userId)),
    chatMessages: await db.select({ trip: s.trips.title, body: s.chatMessages.body, createdAt: s.chatMessages.createdAt })
      .from(s.chatMessages).innerJoin(s.trips, eq(s.trips.id, s.chatMessages.tripId)).where(eq(s.chatMessages.senderId, userId)).orderBy(s.chatMessages.createdAt),
    reviewsWritten: await db.select({ trip: s.trips.title, rating: s.reviews.rating, comment: s.reviews.comment, createdAt: s.reviews.createdAt })
      .from(s.reviews).innerJoin(s.trips, eq(s.trips.id, s.reviews.tripId)).where(eq(s.reviews.reviewerId, userId)),
    reviewsReceived: await db.select({ trip: s.trips.title, rating: s.reviews.rating, comment: s.reviews.comment, createdAt: s.reviews.createdAt })
      .from(s.reviews).innerJoin(s.trips, eq(s.trips.id, s.reviews.tripId)).where(and(eq(s.reviews.revieweeId, userId), isNull(s.reviews.hiddenAt))),
    incidentReports: incidents.map((i) => ({ ...i, updates: updates.filter((u) => u.incidentId === i.id) })),
  };
}

/** Worker: builds pending exports and tells the user. */
export async function processExports(db: Db, env: Env, now = new Date()): Promise<number> {
  const pending = await db.select({ id: s.dataExports.id }).from(s.dataExports).where(eq(s.dataExports.status, 'pending')).limit(20);
  let done = 0;
  for (const { id } of pending) {
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(s.dataExports).where(and(eq(s.dataExports.id, id), eq(s.dataExports.status, 'pending'))).for('update', { skipLocked: true });
      if (!row) return;
      const payload = await buildExport(tx, row.userId);
      await tx.update(s.dataExports).set({ status: 'ready', payload, expiresAt: new Date(now.getTime() + days(EXPORT_TTL_DAYS)) }).where(eq(s.dataExports.id, id));
      const u = await contact(tx, row.userId);
      if (u) await enqueueEmail(tx, accountEmail('exportReady', u.email, u.name, `${env.APP_URL}/privacy-centre`, u.lang), { category: 'export_ready', dedupeKey: `export:${id}` });
      done++;
    });
  }
  return done;
}

export type Blocker = 'organizer_trip' | 'confirmed_seat' | 'only_admin';

/** Commitments to other people that must be settled before an account can be closed. */
export async function deletionBlockers(db: Db | Tx, userId: string): Promise<{ code: Blocker; trip?: string }[]> {
  const organizing = await db.select({ trip: s.trips.title }).from(s.trips)
    .where(and(eq(s.trips.organizerId, userId), notInArray(s.trips.status, ['draft', 'completed', 'cancelled'])));
  const seats = await db.select({ trip: s.trips.title }).from(s.reservations).innerJoin(s.trips, eq(s.trips.id, s.reservations.tripId))
    .where(and(eq(s.reservations.applicantId, userId), notInArray(s.trips.status, ['completed', 'cancelled']),
      or(eq(s.reservations.status, 'confirmed'), and(eq(s.reservations.status, 'held'), gt(s.reservations.holdExpiresAt, new Date())))));
  const admins = await db.select({ id: s.users.id }).from(s.userRoles).innerJoin(s.users, eq(s.users.id, s.userRoles.userId))
    .where(and(eq(s.userRoles.role, 'admin'), eq(s.users.status, 'active')));
  return [
    ...organizing.map((x) => ({ code: 'organizer_trip' as const, trip: x.trip })),
    ...seats.map((x) => ({ code: 'confirmed_seat' as const, trip: x.trip })),
    ...(admins.length === 1 && admins[0]!.id === userId ? [{ code: 'only_admin' as const }] : []),
  ];
}

/** Schedules deletion, restricts the account and signs it out everywhere. Caller has verified the password. */
export async function requestDeletion(tx: Tx, env: Env, userId: string, now = new Date()): Promise<Date> {
  const token = generateToken();
  const scheduledFor = new Date(now.getTime() + days(DELETION_GRACE_DAYS));
  await tx.insert(s.deletionRequests).values({ userId, cancelTokenHash: hashToken(token), scheduledFor });
  await tx.update(s.applications).set({ status: 'withdrawn', updatedAt: now })
    .where(and(eq(s.applications.applicantId, userId), inArray(s.applications.status, ['submitted', 'shortlisted', 'waitlisted'])));
  await tx.update(s.users).set({ status: 'deletion_pending', updatedAt: now }).where(eq(s.users.id, userId));
  await revokeSessions(tx, userId);
  const u = await contact(tx, userId);
  if (u) {
    await enqueueEmail(tx, accountEmail('deletionScheduled', u.email, u.name, `${env.APP_URL}/cancel-deletion?token=${token}`, u.lang), {
      category: 'account', dedupeKey: `deletion:${hashToken(token)}`,
    });
  }
  return scheduledFor;
}

export async function cancelDeletion(db: Db, token: string): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [r] = await tx.update(s.deletionRequests).set({ status: 'cancelled', cancelTokenHash: null })
      .where(and(eq(s.deletionRequests.cancelTokenHash, hashToken(token)), eq(s.deletionRequests.status, 'scheduled'))).returning();
    if (!r) return null;
    await tx.update(s.users).set({ status: 'active', updatedAt: new Date() }).where(and(eq(s.users.id, r.userId), eq(s.users.status, 'deletion_pending')));
    return r.userId;
  });
}

/**
 * Removes personal data. The user row stays as an anonymous placeholder because other people's
 * trip history points at it. Kept: ratings and review text (shown as "Deleted user"), closed
 * incident cases, consent history and audit entries (without IP address).
 */
export async function anonymizeUser(tx: Tx, userId: string, now: Date): Promise<void> {
  const [u] = await tx.select({ email: s.users.email }).from(s.users).where(eq(s.users.id, userId)).for('update');
  if (!u) return;
  await tx.delete(s.emailOutbox).where(eq(s.emailOutbox.toEmail, u.email));
  await tx.update(s.users).set({ email: `deleted-${userId}@deleted.invalid`, passwordHash: '!', emailVerifiedAt: null, status: 'deactivated', updatedAt: now }).where(eq(s.users.id, userId));
  await tx.update(s.userProfiles).set({ fullName: 'Deleted user', updatedAt: now }).where(eq(s.userProfiles.userId, userId));
  for (const t of [s.travellerPreferences, s.organizerApplications, s.emailVerificationTokens, s.passwordResetTokens, s.dataExports, s.userRoles, s.chatMutes, s.memberships, s.savedTrips]) {
    await tx.delete(t).where(eq(t.userId, userId));
  }
  // Decided requests stay as a payment record; they hold no personal details.
  await tx.delete(s.membershipRequests).where(and(eq(s.membershipRequests.userId, userId), eq(s.membershipRequests.status, 'pending')));
  await tx.update(s.organizerProfiles).set({ displayName: 'Former organizer', description: '', contactPhone: '', websiteUrl: null }).where(eq(s.organizerProfiles.userId, userId));
  const own = tx.select({ id: s.trips.id }).from(s.trips).where(eq(s.trips.organizerId, userId));
  await tx.delete(s.tripEmergencyInfo).where(inArray(s.tripEmergencyInfo.tripId, own));
  await tx.delete(s.trips).where(and(eq(s.trips.organizerId, userId), eq(s.trips.status, 'draft')));
  await tx.update(s.applications).set({ answers: [], expectations: '', profileSnapshot: {}, updatedAt: now }).where(eq(s.applications.applicantId, userId));
  await tx.update(s.chatMessages).set({ body: '', removedAt: sql`coalesce(${s.chatMessages.removedAt}, now())` }).where(eq(s.chatMessages.senderId, userId));
  await tx.update(s.auditLogs).set({ ip: null }).where(eq(s.auditLogs.actorUserId, userId));
  await revokeSessions(tx, userId);
}

/** Worker: carries out due deletions. An unresolved incident involving the user is a hold; it is retried later. */
export async function executeDeletions(db: Db, now = new Date()): Promise<number> {
  const due = await db.select().from(s.deletionRequests).where(and(eq(s.deletionRequests.status, 'scheduled'), lte(s.deletionRequests.scheduledFor, now)));
  let done = 0;
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      const [r] = await tx.select().from(s.deletionRequests).where(and(eq(s.deletionRequests.id, id), eq(s.deletionRequests.status, 'scheduled'))).for('update', { skipLocked: true });
      if (!r) return;
      const [hold] = await tx.select({ id: s.incidents.id }).from(s.incidents).innerJoin(s.trips, eq(s.trips.id, s.incidents.tripId))
        .where(and(notInArray(s.incidents.status, ['resolved', 'closed']), or(
          eq(s.incidents.reporterId, r.userId), eq(s.trips.organizerId, r.userId),
          sql`exists (select 1 from ${s.reservations} r where r.trip_id = ${s.trips.id} and r.applicant_id = ${r.userId} and r.confirmed_at is not null)`,
        ))).limit(1);
      if (hold) return;
      await anonymizeUser(tx, r.userId, now);
      await tx.update(s.deletionRequests).set({ status: 'completed', completedAt: now, cancelTokenHash: null }).where(eq(s.deletionRequests.id, id));
      await tx.insert(s.auditLogs).values({ action: 'account.deleted', resourceType: 'user', resourceId: r.userId });
      done++;
    });
  }
  return done;
}

/**
 * Clears technical data that has no further use. Chat and audit history are kept until the owner
 * sets a period (RETENTION_CHAT_DAYS / RETENTION_AUDIT_DAYS): those are legal decisions, not defaults.
 */
export async function applyRetention(db: Db, env: Env, now = new Date()): Promise<number> {
  const before = (n: number) => new Date(now.getTime() - days(n));
  let n = 0;
  const add = (r: { rowCount: number | null }) => { n += r.rowCount ?? 0; };
  add(await db.update(s.dataExports).set({ status: 'expired', payload: null }).where(and(eq(s.dataExports.status, 'ready'), lte(s.dataExports.expiresAt, now))));
  // Dedupe keys must outlive any job that could queue the same email again (reminders: 1 day).
  add(await db.delete(s.emailOutbox).where(and(eq(s.emailOutbox.status, 'sent'), lte(s.emailOutbox.sentAt, before(60)))));
  add(await db.delete(s.emailVerificationTokens).where(lte(s.emailVerificationTokens.expiresAt, before(7))));
  add(await db.delete(s.passwordResetTokens).where(lte(s.passwordResetTokens.expiresAt, before(7))));
  add(await db.delete(s.jobRuns).where(lte(s.jobRuns.startedAt, before(14))));
  if (env.RETENTION_CHAT_DAYS) {
    const old = db.select({ id: s.trips.id }).from(s.trips)
      .where(and(inArray(s.trips.status, ['completed', 'cancelled']), sql`${s.trips.endDate}::timestamp < ${before(env.RETENTION_CHAT_DAYS)}`));
    add(await db.delete(s.chatMessages).where(inArray(s.chatMessages.tripId, old)));
  }
  if (env.RETENTION_AUDIT_DAYS) add(await db.delete(s.auditLogs).where(lte(s.auditLogs.createdAt, before(env.RETENTION_AUDIT_DAYS))));
  return n;
}

/** Current choice per consent kind (latest row wins). */
export async function currentConsents(db: Db | Tx, userId: string) {
  const rows = await db.select().from(s.consents).where(eq(s.consents.userId, userId)).orderBy(desc(s.consents.createdAt));
  const latest = (k: 'terms' | 'privacy' | 'reminder_emails') => rows.find((r) => r.kind === k);
  return { rows, terms: latest('terms'), privacy: latest('privacy'), reminderEmails: latest('reminder_emails')?.granted ?? true };
}
