import { afterAll, beforeAll, expect, it } from 'vitest';
import { schema as s } from '../db/client.js';
import { testApp } from './harness.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(() => t.close());

it('stores a trip photo for its organizer only, and shows it as widely as the trip', async () => {
  const org = await t.user('org', ['organizer']);
  const other = await t.user('other', ['organizer']);
  const admin = await t.user('boss', ['admin']);
  const trip = await t.trip(org.id);
  const draft = await t.trip(org.id, { status: 'draft' });
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const base = `http://127.0.0.1:${t.port}/api/v1`;
  const send = async (u: typeof org, method: string, id: string, body?: Buffer) => {
    const csrf = (await u.call('GET', '/auth/csrf')).body.csrfToken as string;
    return fetch(`${base}/trips/${id}/photo`, { method, headers: { cookie: u.cookie(), 'x-csrf-token': csrf, ...(body ? { 'content-type': 'image/jpeg' } : {}) }, body: body ? new Uint8Array(body) : undefined });
  };
  expect((await send(other, 'PUT', trip.id, jpeg)).status).toBe(404);
  expect((await send(org, 'PUT', trip.id, Buffer.from('<svg/>'))).status).toBe(400);
  expect((await send(org, 'PUT', trip.id, Buffer.alloc(700_000, 0xff))).status).toBe(413);
  expect((await send(org, 'PUT', trip.id, jpeg)).status).toBe(200);
  expect((await send(org, 'PUT', draft.id, jpeg)).status).toBe(200);

  const open = await fetch(`${base}/trips/${trip.id}/photo`);
  expect(open.headers.get('content-type')).toContain('image/jpeg');
  expect(Buffer.from(await open.arrayBuffer())).toEqual(jpeg);
  expect((await fetch(`${base}/trips/${draft.id}/photo`)).status).toBe(404);
  expect((await fetch(`${base}/trips/${draft.id}/photo`, { headers: { cookie: org.cookie() } })).status).toBe(200);
  expect((await org.call('GET', `/trips/${trip.id}`)).body.trip.photoUrl).toContain(`/trips/${trip.id}/photo?v=`);
  expect((await send(other, 'DELETE', trip.id)).status).toBe(404);
  expect((await send(admin, 'DELETE', trip.id)).status).toBe(204);
  expect((await org.call('GET', `/trips/${trip.id}`)).body.trip.photoUrl).toBeNull();
});

it('keeps saved trips private and rates organizers from real reviews only', async () => {
  const org = await t.user('rated', ['organizer']);
  const [a, b] = [await t.user('a'), await t.user('b')];
  const trip = await t.trip(org.id, { title: 'Rated trip' });
  const draft = await t.trip(org.id, { status: 'draft' });
  const find = async (u: typeof a, query = '') => (await u.call('GET', `/trips?q=Rated${query}`)).body.items;
  expect((await find(a))[0]).toMatchObject({ rating: null, ratingCount: 0, photoUrl: null });
  await t.db.insert(s.reviews).values([
    { tripId: trip.id, reviewerId: a.id, revieweeId: org.id, rating: 5 },
    { tripId: trip.id, reviewerId: b.id, revieweeId: org.id, rating: 4 },
    { tripId: trip.id, reviewerId: org.id, revieweeId: a.id, rating: 1 },
  ]);
  expect((await find(a))[0]).toMatchObject({ rating: 4.5, ratingCount: 2 });

  expect((await a.call('PUT', `/saved-trips/${draft.id}`)).status).toBe(404);
  expect((await a.call('PUT', `/saved-trips/${trip.id}`)).status).toBe(204);
  expect((await a.call('PUT', `/saved-trips/${trip.id}`)).status).toBe(204);
  expect((await a.call('GET', '/saved-trips')).body.tripIds).toEqual([trip.id]);
  expect((await b.call('GET', '/saved-trips')).body.tripIds).toEqual([]);
  expect(await find(a, '&saved=1')).toHaveLength(1);
  expect(await find(b, '&saved=1')).toHaveLength(0);
  const guest = t.client();
  await guest.start();
  expect((await guest.call('GET', '/trips?saved=1')).body.total).toBe(0);
  expect((await guest.call('GET', '/saved-trips')).status).toBe(401);
  expect((await a.call('DELETE', `/saved-trips/${trip.id}`)).status).toBe(204);
  expect(await find(a, '&saved=1')).toHaveLength(0);
});
