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

// Supabase exposes the public schema through its Data API. YATRA never uses that API, so row-level
// security is enabled with no policies: API roles see nothing, while this app (the table owner) is unaffected.
const LOCKDOWN_SQL = `
DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT c.oid::regclass AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity AND pg_get_userbyid(c.relowner) = current_user
  LOOP EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t.name); END LOOP;
END $$;`;

const env = loadEnv();
const pool = createPool(env.DATABASE_URL);
try {
  await pool.query(BOOTSTRAP_SQL);
  await migrate(createDb(pool), { migrationsFolder: path.resolve('drizzle') });
  await pool.query(LOCKDOWN_SQL);
  console.log('Migrations applied.');
} finally {
  await pool.end();
}
