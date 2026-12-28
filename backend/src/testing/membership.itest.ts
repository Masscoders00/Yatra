import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema as s } from '../db/client.js';
import { testApp } from './harness.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(() => t.close());

it('limits trips by plan, upgrades after admin approval, and falls back when the plan ends', async () => {
  const org = await t.user('org', ['organizer']);
  const admin = await t.user('boss', ['admin']);
  const [early, member] = [await t.user('early'), await t.user('member')];
  const trip = await t.trip(org.id, { minTier: 'explorer' });
  const pro = await t.trip(org.id, { minTier: 'voyager' });
  const apply = (u: typeof member, id: string) => u.call('POST', `/trips/${id}/applications`, { answers: {}, acceptTerms: true });
  expect((await apply(member, trip.id)).body.error.code).toBe('membership_required');

  expect((await member.call('POST', '/memberships/requests', { tier: 'explorer' })).status).toBe(201);
  expect((await member.call('POST', '/memberships/requests', { tier: 'voyager' })).status).toBe(409);
  // Asking is not enough, and members cannot approve themselves.
  expect((await apply(member, trip.id)).status).toBe(403);
  expect((await member.call('GET', '/admin/membership-requests')).status).toBe(403);
  const [request] = (await admin.call('GET', '/admin/membership-requests')).body.requests;
  expect((await member.call('POST', `/admin/membership-requests/${request.id}/decision`, { decision: 'approve' })).status).toBe(403);
  expect((await admin.call('POST', `/admin/membership-requests/${request.id}/decision`, { decision: 'approve' })).status).toBe(200);
  expect((await admin.call('POST', `/admin/membership-requests/${request.id}/decision`, { decision: 'approve' })).status).toBe(404);
  expect((await member.call('GET', '/auth/me')).body.user.membership).toMatchObject({ tier: 'explorer', requested: null });
  expect(await t.mail('membership')).toHaveLength(1);

  // A paying member is listed ahead of someone who applied earlier.
  const open = await t.trip(org.id);
  await apply(early, open.id);
  expect((await apply(member, open.id)).status).toBe(201);
  const list = (await org.call('GET', `/trips/${open.id}/applications`)).body.applications;
  expect(list.map((a: { tier: string }) => a.tier)).toEqual(['explorer', 'free']);
  expect((await apply(member, trip.id)).status).toBe(201);
  expect((await apply(member, pro.id)).status).toBe(403);

  await t.db.update(s.memberships).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(s.memberships.userId, member.id));
  expect((await member.call('GET', '/auth/me')).body.user.membership.tier).toBe('free');
});

it('shows plans and remaining seats in search', async () => {
  const c = t.client();
  await c.start();
  const all = (await c.call('GET', '/trips?tier=voyager')).body;
  expect(all.total).toBe(1);
  expect(all.items[0]).toMatchObject({ minTier: 'voyager', spotsLeft: 3 });
});
