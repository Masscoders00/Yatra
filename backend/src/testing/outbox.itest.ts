import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema as s } from '../db/client.js';
import { dispatchOutbox, enqueueEmail } from '../modules/email/outbox.js';
import { progressTrips, queueReminders } from '../modules/jobs/jobs.js';
import { env, testApp } from './harness.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(() => t.close());

it('sends each email once with two workers, and recovers one left behind by a crash', async () => {
  await t.db.delete(s.emailOutbox);
  await Promise.all(Array.from({ length: 6 }, (_, i) => enqueueEmail(t.db, { to: `x${i}@itest.invalid`, subject: 's', text: 't', html: 'h' }, { category: 'test', dedupeKey: `d${i}` })));
  const sent: string[] = [];
  const svc = { send: async (m: { to: string }) => { sent.push(m.to); } };
  await Promise.all([dispatchOutbox(t.db, svc, 6), dispatchOutbox(t.db, svc, 6)]);
  await dispatchOutbox(t.db, svc, 6);
  expect(sent).toHaveLength(6);
  expect(new Set(sent).size).toBe(6);
  await t.db.update(s.emailOutbox).set({ status: 'processing', lockedUntil: new Date(Date.now() - 1) }).where(eq(s.emailOutbox.dedupeKey, 'd0'));
  expect((await dispatchOutbox(t.db, svc)).sent).toBe(1);
});

it('reminds once, only travellers who still want reminders, and follows the trip calendar', async () => {
  const org = await t.user('org3', ['organizer']);
  const [a, b] = await Promise.all([t.user('a3'), t.user('b3')]);
  const trip = await t.trip(org.id, { startDate: '2098-06-10', endDate: '2098-06-12' });
  for (const u of [a, b]) {
    const id = await t.apply(u, trip.id);
    await org.call('POST', `/applications/${id}/select`, {});
    expect((await u.call('POST', `/applications/${id}/confirm`, {})).status).toBe(200);
  }
  expect((await b.call('PUT', '/privacy/reminder-emails', { granted: false })).status).toBe(200);
  const at = new Date('2098-06-03T04:00:00Z');
  await queueReminders(t.db, env, at);
  await queueReminders(t.db, env, at);
  expect((await t.mail('reminder')).map((m) => m.toEmail)).toEqual([a.email]);

  expect((await org.call('POST', `/trips/${trip.id}/confirm-trip`, {})).status).toBe(409);
  await org.call('POST', `/trips/${trip.id}/close-applications`, {});
  expect((await org.call('POST', `/trips/${trip.id}/confirm-trip`, {})).status).toBe(200);
  const status = async () => (await t.db.select().from(s.trips).where(eq(s.trips.id, trip.id)))[0]!.status;
  await progressTrips(t.db, new Date('2098-06-09T18:29:00Z'));
  expect(await status()).toBe('confirmed');
  await progressTrips(t.db, new Date('2098-06-09T18:31:00Z')); // midnight in India
  expect(await status()).toBe('in_progress');
  await progressTrips(t.db, new Date('2098-06-12T18:31:00Z'));
  expect(await status()).toBe('completed');
});
