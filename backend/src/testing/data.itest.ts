import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema as s } from '../db/client.js';
import { createBackup, restoreBackup } from '../ops/backup.js';
import { days } from '../modules/privacy/policy.js';
import { applyRetention, processExports } from '../modules/privacy/privacy.service.js';
import { env, tempDatabase, testApp } from './harness.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(() => t.close());

it('exports the user\'s data without other people\'s, to its owner only', async () => {
  const org = await t.user('exporg', ['organizer']);
  const [a, b] = await Promise.all([t.user('expa'), t.user('expb')]);
  const trip = await t.trip(org.id, { status: 'completed', endDate: '2025-01-01', startDate: '2025-01-01' });
  await t.db.insert(s.chatMessages).values([[a.id, 'MINE'], [b.id, 'THEIRS']].map(([senderId, body]) => ({ tripId: trip.id, senderId: senderId!, body: body!, clientId: crypto.randomUUID() })));
  await t.db.insert(s.reviews).values({ tripId: trip.id, reviewerId: b.id, revieweeId: a.id, rating: 4, comment: 'KIND' });
  const [inc] = await t.db.insert(s.incidents).values({ tripId: trip.id, reporterId: a.id, category: 'other', severity: 'low', description: 'REPORT', status: 'closed' }).returning();
  await t.db.insert(s.incidentEvents).values({ incidentId: inc!.id, actorId: org.id, note: 'STAFFONLY', internal: true });
  const id = (await a.call('POST', '/privacy/exports', {})).body.id;
  expect((await a.call('POST', '/privacy/exports', {})).status).toBe(429);
  expect((await a.call('GET', `/privacy/exports/${id}`)).status).toBe(404); // not ready yet
  expect(await processExports(t.db, env)).toBe(1);
  expect((await b.call('GET', `/privacy/exports/${id}`)).status).toBe(404);
  const text = JSON.stringify((await a.call('GET', `/privacy/exports/${id}`)).body);
  for (const x of ['MINE', 'KIND', 'REPORT', a.email]) expect(text).toContain(x);
  for (const x of ['THEIRS', 'STAFFONLY', b.email, b.id, 'expb', 'passwordHash', '$argon2']) expect(text).not.toContain(x);
  await applyRetention(t.db, env, new Date(Date.now() + days(8)));
  expect((await a.call('GET', `/privacy/exports/${id}`)).status).toBe(404);
  expect((await t.db.select().from(s.dataExports).where(eq(s.dataExports.id, id)))[0]!.payload).toBeNull();
});

it('restores a backup exactly, and only into an empty database with the right key', async () => {
  const org = await t.user('bak', ['organizer']);
  await t.trip(org.id, { title: 'Quote " comma , (paren) \\ हिन्दी\nnew line' });
  const key = randomBytes(32);
  const { data, counts } = await createBackup(t.pool, key);
  const target = await tempDatabase();
  try {
    await expect(restoreBackup(target.pool, data, randomBytes(32))).rejects.toThrow();
    expect(await restoreBackup(target.pool, data, key)).toEqual(counts);
    for (const table of Object.keys(counts)) {
      const sum = `select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) h from "${table}" x`;
      expect((await target.pool.query(sum)).rows, table).toEqual((await t.pool.query(sum)).rows);
    }
    await expect(restoreBackup(target.pool, data, key)).rejects.toThrow(/not empty/);
  } finally { await target.drop(); }
});
