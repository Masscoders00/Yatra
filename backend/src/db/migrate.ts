import path from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadEnv } from '../config/env.js';
import { createDb, createPool } from './client.js';

// Things drizzle-kit does not model: extensions and the connect-pg-simple session table.
const BOOTSTRAP_SQL = `
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE TABLE IF NOT EXISTS "session" (
  "sid" varchar NOT NULL PRIMARY KEY,
  "sess" json NOT NULL,
  "expire" timestamp(6) NOT NULL
);
CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");
`;

const env = loadEnv();
const pool = createPool(env.DATABASE_URL);
try {
  await pool.query(BOOTSTRAP_SQL);
  await migrate(createDb(pool), { migrationsFolder: path.resolve('drizzle') });
  console.log('Migrations applied.');
} finally {
  await pool.end();
}
