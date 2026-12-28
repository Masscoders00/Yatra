import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { serializeTrip } from '../trips/trips.service.js';
import { photoUrl } from '../trips/extras.routes.js';
import { PUBLIC_STATUSES } from '../trips/lifecycle.js';
import type { DiscoveryQuery } from '../trips/trips.schemas.js';

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const { trips } = schema;

export function createDiscoveryService(db: Db) {
  return {
    /** Public search. Only published trips; organizer-private data is never selected. */
    async search(q: DiscoveryQuery, userId?: string) {
      const where: SQL[] = [inArray(trips.status, PUBLIC_STATUSES)];
      if (q.q) {
        const p = `%${escapeLike(q.q)}%`;
        where.push(or(ilike(trips.title, p), ilike(trips.destinationName, p), ilike(trips.summary, p))!);
      }
      if (q.state) where.push(ilike(trips.destinationState, escapeLike(q.state)));
      if (q.departureCity) where.push(ilike(trips.departureCity, escapeLike(q.departureCity)));
      if (q.category) where.push(eq(trips.category, q.category));
      if (q.saved) {
        where.push(userId ? sql`exists (select 1 from ${schema.savedTrips} s where s.trip_id = ${trips.id} and s.user_id = ${userId})` : sql`false`);
      }
      if (q.tier) where.push(eq(trips.minTier, q.tier));
      if (q.pace) where.push(eq(trips.pace, q.pace));
      if (q.accommodation) where.push(eq(trips.accommodation, q.accommodation));
      if (q.interests?.length) where.push(sql`${trips.interests} && ${sql.param(q.interests)}::text[]`);
      if (q.dateFrom) where.push(gte(trips.startDate, q.dateFrom));
      if (q.dateTo) where.push(lte(trips.startDate, q.dateTo));
      if (q.budgetMin !== undefined) where.push(gte(trips.priceMinor, q.budgetMin));
      if (q.budgetMax !== undefined) where.push(lte(trips.priceMinor, q.budgetMax));

      const geo = q.lat !== undefined && q.lng !== undefined && q.radiusKm !== undefined;
      const point = geo ? sql`ST_SetSRID(ST_MakePoint(${q.lng}, ${q.lat}), 4326)::geography` : null;
      const distanceM = point ? sql<number>`ST_Distance(${trips.location}::geography, ${point})` : null;
      if (point) where.push(sql`ST_DWithin(${trips.location}::geography, ${point}, ${q.radiusKm! * 1000})`);

      const order = {
        start_date: [asc(trips.startDate), asc(trips.id)],
        price_asc: [asc(trips.priceMinor), asc(trips.id)],
        price_desc: [desc(trips.priceMinor), asc(trips.id)],
        newest: [desc(trips.publishedAt), asc(trips.id)],
        distance: [distanceM ? asc(distanceM) : asc(trips.id), asc(trips.id)],
      }[q.sort];

      const cond = and(...where);
      const [rows, [count]] = await Promise.all([
        db
          .select({
            trip: trips,
            organizerName: schema.organizerProfiles.displayName,
            taken: sql<number>`(select count(*)::int from ${schema.reservations} r where r.trip_id = ${trips.id} and (r.status = 'confirmed' or (r.status = 'held' and r.hold_expires_at > now())))`,
            photoAt: sql<string | null>`(select p.updated_at from ${schema.tripPhotos} p where p.trip_id = ${trips.id})`,
            // The organizer's rating across all their trips.
            rating: sql<number | null>`(select round(avg(v.rating), 1)::float from ${schema.reviews} v join ${schema.trips} rt on rt.id = v.trip_id where v.reviewee_id = ${trips.organizerId} and rt.organizer_id = v.reviewee_id and v.hidden_at is null)`,
            ratings: sql<number>`(select count(*)::int from ${schema.reviews} v join ${schema.trips} rt on rt.id = v.trip_id where v.reviewee_id = ${trips.organizerId} and rt.organizer_id = v.reviewee_id and v.hidden_at is null)`,
            distanceM: distanceM ?? sql<null>`null`,
          })
          .from(trips)
          .leftJoin(schema.organizerProfiles, eq(schema.organizerProfiles.userId, trips.organizerId))
          .where(cond)
          .orderBy(...order)
          .limit(q.pageSize)
          .offset((q.page - 1) * q.pageSize),
        db.select({ n: sql<number>`count(*)::int` }).from(trips).where(cond),
      ]);

      return {
        items: rows.map((r) =>
          serializeTrip(r.trip, r.organizerName, {
            // Detail-only fields are trimmed from list results.
            description: undefined,
            questions: undefined,
            inclusions: undefined,
            exclusions: undefined,
            spotsLeft: Math.max(0, r.trip.maxGroupSize - r.taken),
            photoUrl: photoUrl(r.trip.id, r.photoAt),
            rating: r.rating,
            ratingCount: r.ratings,
            distanceKm: r.distanceM == null ? undefined : Math.round(Number(r.distanceM) / 100) / 10,
          }),
        ),
        page: q.page,
        pageSize: q.pageSize,
        total: count?.n ?? 0,
      };
    },
  };
}
