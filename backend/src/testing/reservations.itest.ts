import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema as s } from '../db/client.js';
import { expireHolds } from '../modules/jobs/jobs.js';
import { env, testApp } from './harness.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(() => t.close());

it('never oversells the final seat when two applicants are selected at once', async () => {
  const org = await t.user('org1', ['organizer']);
  const [a, b] = await Promise.all([t.user('a1'), t.user('b1')]);
  const trip = await t.trip(org.id, { maxGroupSize: 1 });
  const ids = await Promise.all([t.apply(a, trip.id), t.apply(b, trip.id)]);
  const r = await Promise.all(ids.map((id) => org.call('POST', `/applications/${id}/select`, {})));
  expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
  expect(await t.db.select().from(s.reservations).where(eq(s.reservations.tripId, trip.id))).toHaveLength(1);
});

it('lets confirmation and hold expiry race without double use, then promotes the waitlist', async () => {
  const org = await t.user('org2', ['organizer']);
  const [a, b] = await Promise.all([t.user('a2'), t.user('b2')]);
  const trip = await t.trip(org.id, { maxGroupSize: 1 });
  const [ia, ib] = await Promise.all([t.apply(a, trip.id), t.apply(b, trip.id)]);
  await org.call('POST', `/applications/${ia}/select`, {});
  await org.call('POST', `/applications/${ib}/decision`, { decision: 'waitlist' });
  await t.db.update(s.reservations).set({ holdExpiresAt: new Date(Date.now() - 1000) }).where(eq(s.reservations.applicationId, ia));
  const [confirm] = await Promise.all([a.call('POST', `/applications/${ia}/confirm`, {}), expireHolds(t.db, env)]);
  expect(confirm.status).toBe(409);
  const live = (await t.db.select().from(s.reservations).where(eq(s.reservations.tripId, trip.id))).filter((x) => x.status !== 'expired');
  expect(live.map((x) => [x.applicationId, x.status])).toEqual([[ib, 'held']]);
  expect((await b.call('POST', `/applications/${ib}/confirm`, {})).status).toBe(200);
});
