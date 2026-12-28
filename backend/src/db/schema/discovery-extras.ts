import { customType, pgTable, primaryKey, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './identity.js';
import { trips } from './marketplace.js';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
const at = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

/** One cover photo per trip, already resized by the browser. Kept apart so trip queries never load it. */
export const tripPhotos = pgTable('trip_photos', {
  tripId: uuid('trip_id').primaryKey().references(() => trips.id, { onDelete: 'cascade' }),
  data: bytea('data').notNull(),
  updatedAt: at('updated_at'),
});

/** Trips a user marked with the heart. */
export const savedTrips = pgTable('saved_trips', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tripId: uuid('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }),
  createdAt: at('created_at'),
}, (t) => [primaryKey({ columns: [t.userId, t.tripId] })]);
