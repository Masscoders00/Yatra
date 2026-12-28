import { sql } from 'drizzle-orm';
import {
  pgTable, uuid, text, timestamp, integer, date, pgEnum, index, uniqueIndex, check, geometry, jsonb,
} from 'drizzle-orm/pg-core';
import { users } from './identity.js';

export const travelPace = pgEnum('travel_pace', ['relaxed', 'moderate', 'fast']);
export const accommodationType = pgEnum('accommodation_type', [
  'hostel', 'budget_hotel', 'comfort_hotel', 'homestay', 'camping',
]);
export const experienceLevel = pgEnum('experience_level', ['beginner', 'intermediate', 'experienced']);
/** Lowest to highest; the order matters. */
export const membershipTier = pgEnum('membership_tier', ['free', 'explorer', 'voyager']);
export const tripStatus = pgEnum('trip_status', [
  'draft', 'pending_approval', 'published', 'applications_closed',
  'selection', 'confirmed', 'in_progress', 'completed', 'cancelled',
]);
export interface TripQuestion {
  id: string;
  label: string;
  type: "text" | "choice" | "boolean";
  required: boolean;
  options?: string[];
}
export interface AnswerSnapshot { questionId: string; label: string; answer: string | boolean | null }

export const applicationStatus = pgEnum("application_status", [
  "submitted", "shortlisted", "waitlisted", "selected", "declined", "withdrawn",
]);
export const organizerApplicationStatus = pgEnum('organizer_application_status', [
  'pending', 'approved', 'rejected',
]);

/**
 * Reusable traveller preferences (kept separate from trip-specific application answers).
 * Accessibility needs are intentionally NOT here: they are voluntary, restricted data
 * and get their own access-controlled table later.
 */
export const travellerPreferences = pgTable('traveller_preferences', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  homeCity: text('home_city'),
  homeState: text('home_state'),
  budgetMinInr: integer('budget_min_inr'),
  budgetMaxInr: integer('budget_max_inr'),
  pace: travelPace('pace'),
  accommodation: accommodationType('accommodation'),
  experience: experienceLevel('experience'),
  interests: text('interests').array().notNull().default(sql`'{}'::text[]`),
  languages: text('languages').array().notNull().default(sql`'{}'::text[]`),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check('prefs_budget_chk', sql`${t.budgetMaxInr} is null or ${t.budgetMinInr} is null or ${t.budgetMaxInr} >= ${t.budgetMinInr}`)]);

export const organizerApplications = pgTable(
  'organizer_applications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    businessName: text('business_name').notNull(),
    description: text('description').notNull(),
    contactPhone: text('contact_phone').notNull(),
    websiteUrl: text('website_url'),
    status: organizerApplicationStatus('status').notNull().default('pending'),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // At most one pending application per user.
    uniqueIndex('org_app_one_pending_uidx').on(t.userId).where(sql`${t.status} = 'pending'`),
    index('org_app_status_idx').on(t.status, t.createdAt),
  ],
);

export const organizerProfiles = pgTable('organizer_profiles', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  displayName: text('display_name').notNull(),
  description: text('description').notNull(),
  websiteUrl: text('website_url'),
  // Phone is private to YATRA/admins; shown to confirmed travellers only in a later stage.
  contactPhone: text('contact_phone').notNull(),
  approvedAt: timestamp('approved_at', { withTimezone: true }).notNull().defaultNow(),
});

export const trips = pgTable(
  'trips',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizerId: uuid('organizer_id').notNull().references(() => users.id),
    status: tripStatus('status').notNull().default('draft'),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    description: text('description').notNull(),
    category: text('category').notNull(),
    interests: text('interests').array().notNull().default(sql`'{}'::text[]`),
    pace: travelPace('pace').notNull(),
    accommodation: accommodationType('accommodation').notNull(),
    // Location is structured, never a free-form string only.
    destinationName: text('destination_name').notNull(),
    destinationState: text('destination_state').notNull(),
    country: text('country').notNull().default('IN'),
    // Drizzle writes WKT without an SRID, so the column is unconstrained; queries cast to
    // geography (PostGIS treats an unknown SRID as 4326) and always supply lng, lat order.
    location: geometry('location', { type: 'point', mode: 'xy', srid: 4326 }).notNull(),
    departureCity: text('departure_city').notNull(),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    timezone: text('timezone').notNull().default('Asia/Kolkata'),
    applicationDeadline: timestamp('application_deadline', { withTimezone: true }).notNull(),
    currency: text('currency').notNull().default('INR'),
    priceMinor: integer('price_minor').notNull(),
    // Travellers need at least this plan to apply.
    minTier: membershipTier('min_tier').notNull().default('free'),
    questions: jsonb('questions').$type<TripQuestion[]>().notNull().default(sql`'[]'::jsonb`),
    inclusions: text('inclusions').notNull(),
    exclusions: text('exclusions').notNull(),
    minGroupSize: integer('min_group_size').notNull(),
    maxGroupSize: integer('max_group_size').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  (t) => [
    check('trips_dates_chk', sql`${t.endDate} >= ${t.startDate}`),
    check('trips_group_chk', sql`${t.minGroupSize} >= 1 and ${t.maxGroupSize} >= ${t.minGroupSize}`),
    check('trips_price_chk', sql`${t.priceMinor} >= 0`),
    index('trips_discovery_idx').on(t.status, t.startDate),
    index('trips_organizer_idx').on(t.organizerId),
    index('trips_location_gix').using('gist', t.location),
  ],
);

export const tripLifecycleHistory = pgTable(
  'trip_lifecycle_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tripId: uuid('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }),
    fromStatus: tripStatus('from_status'),
    toStatus: tripStatus('to_status').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('trip_history_trip_idx').on(t.tripId, t.createdAt)],
);

/** A traveller's application to a trip. Answers and profile are snapshots: later profile edits never change them. */
export const applications = pgTable(
  'applications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tripId: uuid('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }),
    applicantId: uuid('applicant_id').notNull().references(() => users.id),
    status: applicationStatus('status').notNull().default('submitted'),
    answers: jsonb('answers').$type<AnswerSnapshot[]>().notNull(),
    expectations: text('expectations').notNull().default(''),
    profileSnapshot: jsonb('profile_snapshot').$type<Record<string, unknown>>().notNull(),
    policyVersion: text('policy_version').notNull(),
    termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One live application per traveller per trip; a withdrawn one can be replaced.
    uniqueIndex('applications_one_active_uidx').on(t.tripId, t.applicantId).where(sql`${t.status} <> 'withdrawn'`),
    index('applications_trip_idx').on(t.tripId, t.status),
    index('applications_applicant_idx').on(t.applicantId),
  ],
);

/** Who decided what, when and why (selection audit). */
export const applicationDecisions = pgTable(
  'application_decisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
    fromStatus: applicationStatus('from_status').notNull(),
    toStatus: applicationStatus('to_status').notNull(),
    decidedBy: uuid('decided_by').notNull().references(() => users.id),
    // Internal: never shown to other applicants.
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('app_decisions_app_idx').on(t.applicationId, t.createdAt)],
);

export const reservationStatus = pgEnum('reservation_status', ['held', 'confirmed', 'expired', 'cancelled']);

/**
 * A seat for an applicant. PostgreSQL is the authority for capacity: seats in use =
 * confirmed + held rows whose hold has not expired. All changes lock the trip row first.
 */
export const reservations = pgTable(
  'reservations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tripId: uuid('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }),
    applicationId: uuid('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
    applicantId: uuid('applicant_id').notNull().references(() => users.id),
    status: reservationStatus('status').notNull().default('held'),
    holdExpiresAt: timestamp('hold_expires_at', { withTimezone: true }).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    releasedAt: timestamp('released_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // At most one live (held/confirmed) seat per application.
    uniqueIndex('reservations_one_live_uidx').on(t.applicationId).where(sql`${t.status} in ('held','confirmed')`),
    index('reservations_trip_idx').on(t.tripId, t.status),
  ],
);
