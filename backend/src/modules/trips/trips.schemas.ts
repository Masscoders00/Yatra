import { z } from 'zod';

export const MAX_GROUP_SIZE_LIMIT = 50; // platform limit

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date');
const text = (min: number, max: number) => z.string().trim().min(min).max(max);

const question = z
  .object({
    id: z.string().regex(/^[a-z0-9_-]{1,30}$/, "Use lowercase letters, digits, - or _"),
    label: text(3, 200),
    type: z.enum(["text", "choice", "boolean"]),
    required: z.boolean().default(false),
    options: z.array(text(1, 100)).min(2).max(10).optional(),
  })
  .refine((q) => (q.type === "choice") === (q.options !== undefined), {
    message: "options are required for (and only for) choice questions",
    path: ["options"],
  });
const questions = z
  .array(question)
  .max(10)
  .refine((qs) => new Set(qs.map((q) => q.id)).size === qs.length, "Question ids must be unique");

const interests = z.array(text(1, 40)).max(10).transform((a) => [...new Set(a.map((s) => s.toLowerCase()))]);
const timezone = z.string().min(3).max(50);

const minTier = z.enum(['free', 'explorer', 'voyager']);

export const tripFields = z.object({
  minTier: minTier.default('free'),
  questions: questions.default([]),
  title: text(3, 120),
  summary: text(10, 280),
  description: text(20, 5000),
  category: text(2, 50).transform((s) => s.toLowerCase()),
  interests: interests.default([]),
  pace: z.enum(['relaxed', 'moderate', 'fast']),
  accommodation: z.enum(['hostel', 'budget_hotel', 'comfort_hotel', 'homestay', 'camping']),
  destinationName: text(2, 100),
  destinationState: text(2, 60),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  departureCity: text(2, 80),
  startDate: isoDate,
  endDate: isoDate,
  timezone: timezone.default('Asia/Kolkata'),
  applicationDeadline: z.string().datetime({ offset: true }),
  priceMinor: z.number().int().min(0).max(100_000_000),
  inclusions: text(1, 2000),
  exclusions: text(1, 2000),
  minGroupSize: z.number().int().min(1).max(MAX_GROUP_SIZE_LIMIT),
  maxGroupSize: z.number().int().min(1).max(MAX_GROUP_SIZE_LIMIT),
});

export type TripFields = z.infer<typeof tripFields>;

/** Cross-field rules, shared by create and by update (after merging with the stored trip). */
export function consistencyIssues(v: Pick<TripFields, 'startDate' | 'endDate' | 'minGroupSize' | 'maxGroupSize' | 'applicationDeadline'>) {
  const issues: { path: string; message: string }[] = [];
  if (v.endDate < v.startDate) issues.push({ path: 'endDate', message: 'endDate must be on or after startDate' });
  if (v.maxGroupSize < v.minGroupSize) issues.push({ path: 'maxGroupSize', message: 'maxGroupSize must be >= minGroupSize' });
  if (v.applicationDeadline.slice(0, 10) > v.startDate) {
    issues.push({ path: 'applicationDeadline', message: 'Application deadline must be on or before the start date' });
  }
  return issues;
}

export const createTripSchema = tripFields.superRefine((v, ctx) => {
  for (const i of consistencyIssues(v)) ctx.addIssue({ code: 'custom', path: [i.path], message: i.message });
});

// No defaults here: a field that is not sent must keep its stored value.
export const updateTripSchema = tripFields.extend({ minTier, questions, interests, timezone }).partial().strict();

/** Extra rules that only apply when a trip is submitted for approval. */
export function submitIssues(t: { startDate: string; applicationDeadline: Date }, now = new Date()) {
  const issues: string[] = [];
  if (t.applicationDeadline <= now) issues.push('Application deadline must be in the future');
  if (t.startDate <= now.toISOString().slice(0, 10)) issues.push('Start date must be in the future');
  return issues;
}

// ---- discovery ----
const csv = z.string().transform((s) => s.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)).pipe(z.array(z.string()).max(10));

export const discoverySchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    state: z.string().trim().max(60).optional(),
    departureCity: z.string().trim().max(80).optional(),
    category: z.string().trim().toLowerCase().max(50).optional(),
    saved: z.literal('1').optional(),
  tier: minTier.optional(),
    pace: z.enum(['relaxed', 'moderate', 'fast']).optional(),
    accommodation: z.enum(['hostel', 'budget_hotel', 'comfort_hotel', 'homestay', 'camping']).optional(),
    interests: csv.optional(),
    dateFrom: isoDate.optional(),
    dateTo: isoDate.optional(),
    budgetMin: z.coerce.number().int().min(0).optional(),
    budgetMax: z.coerce.number().int().min(0).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    radiusKm: z.coerce.number().min(1).max(5000).optional(),
    sort: z.enum(['start_date', 'price_asc', 'price_desc', 'newest', 'distance']).default('start_date'),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(12),
  })
  .superRefine((v, ctx) => {
    const geo = [v.lat, v.lng, v.radiusKm].filter((x) => x !== undefined).length;
    if (geo !== 0 && geo !== 3) ctx.addIssue({ code: 'custom', path: ['radiusKm'], message: 'lat, lng and radiusKm must be provided together' });
    if (v.sort === 'distance' && geo !== 3) ctx.addIssue({ code: 'custom', path: ['sort'], message: 'distance sort needs lat, lng and radiusKm' });
    if (v.dateFrom && v.dateTo && v.dateTo < v.dateFrom) ctx.addIssue({ code: 'custom', path: ['dateTo'], message: 'dateTo must be >= dateFrom' });
    if (v.budgetMin !== undefined && v.budgetMax !== undefined && v.budgetMax < v.budgetMin) ctx.addIssue({ code: 'custom', path: ['budgetMax'], message: 'budgetMax must be >= budgetMin' });
  });

export type DiscoveryQuery = z.infer<typeof discoverySchema>;
