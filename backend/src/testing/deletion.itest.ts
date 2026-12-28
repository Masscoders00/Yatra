import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema as s } from '../db/client.js';
import { days } from '../modules/privacy/policy.js';
import { executeDeletions } from '../modules/privacy/privacy.service.js';
import { testApp } from './harness.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(() => t.close());
const linkToken = (text: string) => /token=([\w-]+)/.exec(text)![1]!;

it('blocks deletion with an active seat, then locks, can be undone, waits for open incidents, and anonymizes', async () => {
  const org = await t.user('delorg', ['organizer']);
  const a = await t.user('dela');
  const trip = await t.trip(org.id);
  const app = await t.apply(a, trip.id);
  await org.call('POST', `/applications/${app}/select`, {});
  await a.call('POST', `/applications/${app}/confirm`, {});
  const ask = (u: typeof a, password = t.password) => u.call('POST', '/privacy/deletion', { password });
  expect((await ask(a, 'wrong')).status).toBe(403);
  expect((await ask(a)).status).toBe(409);
  expect((await ask(org)).status).toBe(409);
  await t.db.update(s.trips).set({ status: 'completed' }).where(eq(s.trips.id, trip.id));
  await t.db.insert(s.chatMessages).values({ tripId: trip.id, senderId: a.id, body: 'PRIVATE', clientId: crypto.randomUUID() });

  expect((await ask(a)).status).toBe(200);
  expect((await a.call('GET', '/auth/me')).status).toBe(401);
  expect((await a.login(a.email)).status).toBe(401);
  const mails = async () => (await t.mail('account')).filter((m) => m.toEmail === a.email);
  const c = t.client();
  await c.start();
  expect((await c.call('POST', '/privacy/deletion/cancel', { token: linkToken((await mails())[0]!.textBody) })).status).toBe(200);
  expect((await a.login(a.email)).status).toBe(200);

  expect((await ask(a)).status).toBe(200);
  const [inc] = await t.db.insert(s.incidents).values({ tripId: trip.id, reporterId: a.id, category: 'other', severity: 'low', description: 'x' }).returning();
  expect(await executeDeletions(t.db)).toBe(0); // grace period
  const later = new Date(Date.now() + days(8));
  expect(await executeDeletions(t.db, later)).toBe(0); // open incident
  await t.db.update(s.incidents).set({ status: 'closed' }).where(eq(s.incidents.id, inc!.id));
  expect(await executeDeletions(t.db, later)).toBe(1);

  const [u] = await t.db.select().from(s.users).where(eq(s.users.id, a.id));
  expect(u).toMatchObject({ status: 'deactivated', passwordHash: '!', email: `deleted-${a.id}@deleted.invalid` });
  const [ap] = await t.db.select().from(s.applications).where(eq(s.applications.id, app));
  expect(ap).toMatchObject({ profileSnapshot: {}, answers: [] });
  const everything = JSON.stringify([await t.db.select().from(s.chatMessages), await t.db.select().from(s.emailOutbox), await t.db.select().from(s.userProfiles), await t.db.select().from(s.users)]);
  for (const x of ['PRIVATE', a.email, 'dela Surname']) expect(everything).not.toContain(x);
});
