import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import pg from 'pg';
import { loadEnv } from '../config/env.js';
import { createApp } from '../app.js';
import { createDb, schema as s } from '../db/client.js';
import { hashPassword } from '../modules/auth/password.js';

export const env = loadEnv();
const ssl = /localhost|127\.0\.0\.1/.test(env.DATABASE_URL) ? false : { rejectUnauthorized: false };

/** Every test file gets its own throwaway schema, so real data is never read or changed. */
export async function tempDatabase(max = 2) {
  const name = `itest_${randomUUID().slice(0, 8)}`;
  // Connects only while needed: hosted databases allow few connections and test files run in parallel.
  const admin = async (sql: string) => {
    const c = new pg.Client({ connectionString: env.DATABASE_URL, ssl });
    await c.connect();
    try { await c.query(sql); } finally { await c.end(); }
  };
  await admin(`create schema ${name}`);
  const pool = new pg.Pool({
    connectionString: env.DATABASE_URL, ssl, max,
    onConnect: async (c: pg.ClientBase) => { await c.query(`set search_path to ${name}, public, extensions`); },
  } as pg.PoolConfig);
  const drop = async () => { await pool.end(); await admin(`drop schema ${name} cascade`); };
  try {
    const ddl = readdirSync('drizzle').filter((f) => f.endsWith('.sql')).sort()
      .map((f) => readFileSync(`drizzle/${f}`, 'utf8').replaceAll('"public".', `"${name}".`)).join(';\n');
    await pool.query(`${ddl};\ncreate table "${name}".session (sid varchar primary key, sess json not null, expire timestamp(6) not null)`);
    const { rows } = await pool.query<{ s: string; n: number }>(`select current_schema() s, (select count(*)::int from users) n`);
    if (rows[0]!.s !== name || rows[0]!.n !== 0) throw new Error('Test database is not isolated');
  } catch (e) { await drop(); throw e; }
  return { pool, db: createDb(pool), drop };
}

type Role = 'traveller' | 'organizer' | 'admin' | 'moderator';
export interface Res { status: number; body: any; headers: Headers }

export async function testApp() {
  const t = await tempDatabase();
  const built = createApp({ env, pool: t.pool, rateLimits: false });
  const server = http.createServer(built.app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  const password: string = randomUUID();
  const passwordHash = await hashPassword(password);

  const client = () => {
    let cookie = '';
    let csrf = '';
    const call = async (method: string, path: string, body?: unknown): Promise<Res> => {
      const r = await fetch(`http://127.0.0.1:${port}/api/v1${path}`, {
        method, headers: { cookie, 'x-csrf-token': csrf, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
      });
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0]!;
      const text = await r.text();
      return { status: r.status, body: text ? JSON.parse(text) : undefined, headers: r.headers };
    };
    const start = async () => { cookie = ''; csrf = (await call('GET', '/auth/csrf')).body.csrfToken as string; };
    const login = async (email: string, pw = password) => {
      await start();
      const r = await call('POST', '/auth/login', { email, password: pw });
      if (r.status === 200) csrf = r.body.csrfToken as string;
      return r;
    };
    return { call, start, login, cookie: () => cookie };
  };
  const user = async (name: string, roles: Role[] = ['traveller']) => {
    const email = `${name}@itest.invalid`;
    const [u] = await t.db.insert(s.users).values({ email, passwordHash, emailVerifiedAt: new Date() }).returning();
    await t.db.insert(s.userProfiles).values({ userId: u!.id, fullName: `${name} Surname` });
    await t.db.insert(s.userRoles).values(roles.map((role) => ({ userId: u!.id, role })));
    const c = client();
    await c.login(email);
    return { id: u!.id, email, ...c };
  };
  const trip = async (organizerId: string, over: Partial<typeof s.trips.$inferInsert> = {}) => {
    const [row] = await t.db.insert(s.trips).values({
      organizerId, status: 'published', title: 'Test trip', summary: 's', description: 'd', category: 'c', pace: 'moderate', accommodation: 'homestay',
      destinationName: 'X', destinationState: 'Y', location: { x: 77.123456789, y: 28 }, departureCity: 'Delhi', startDate: '2099-01-10', endDate: '2099-01-12',
      applicationDeadline: new Date('2099-01-05'), priceMinor: 100000, inclusions: 'i', exclusions: 'e', minGroupSize: 1, maxGroupSize: 3, ...over,
    }).returning();
    return row!;
  };
  const apply = async (u: { call: (m: string, p: string, b?: unknown) => Promise<Res> }, tripId: string) =>
    (await u.call('POST', `/trips/${tripId}/applications`, { answers: {}, acceptTerms: true })).body.application.id as string;
  const mail = async (category: string) => (await t.db.select().from(s.emailOutbox)).filter((m) => m.category === category);
  const close = async () => { server.closeAllConnections(); server.close(); await t.drop(); };
  return { ...t, ...built, server, port, password, client, user, trip, apply, mail, close };
}
