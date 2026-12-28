import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { schema as s } from '../db/client.js';
import { attachChatSocket } from '../modules/execution/chat.socket.js';
import { env, testApp } from './harness.js';

type App = Awaited<ReturnType<typeof testApp>>;
type User = Awaited<ReturnType<App['user']>>;
let t: App, sock: { close(): void }, org: User, a: User, b: User, out: User, admin: User, mod: User, T: string, seatB: string;

beforeAll(async () => {
  t = await testApp();
  sock = attachChatSocket({ server: t.server, db: t.db, chat: t.chat, session: t.sessionMiddleware, origins: env.WEB_ORIGIN });
  [org, a, b, out, admin, mod] = await Promise.all([t.user('org', ['organizer']), t.user('asha'), t.user('bina'), t.user('outsider'), t.user('admin', ['admin']), t.user('mod')]);
  const trip = await t.trip(org.id);
  T = `/trips/${trip.id}`;
  for (const u of [a, b]) {
    const id = await t.apply(u, trip.id);
    await org.call('POST', `/applications/${id}/select`, {});
    expect((await u.call('POST', `/applications/${id}/confirm`, {})).status).toBe(200);
    if (u === b) seatB = id;
  }
});
afterAll(async () => { sock?.close(); await t?.close(); });

const open = (cookie: string, origin = env.WEB_ORIGIN[0]!) => new Promise<{ ws?: WebSocket; status?: number; got: any[]; code?: number }>((res) => {
  const st: { ws?: WebSocket; status?: number; got: any[]; code?: number } = { got: [] };
  const ws = new WebSocket(`ws://127.0.0.1:${t.port}/api/v1/ws${T}/chat`, { headers: { cookie, origin } });
  ws.on('message', (m) => { const d = JSON.parse(String(m)); st.got.push(d); if (d.type === 'ready') { st.ws = ws; res(st); } });
  ws.on('close', (c) => { st.code = c; });
  ws.on('error', () => undefined);
  ws.on('unexpected-response', (_q, r) => { st.status = r.statusCode; res(st); });
});
const say = (w: { ws?: WebSocket }, body: string, clientId = randomUUID()) => w.ws!.send(JSON.stringify({ type: 'send', clientId, body }));
const until = (f: () => boolean) => expect.poll(f, { timeout: 8000 }).toBe(true);

it('keeps the trip space private and hides surnames', async () => {
  for (const p of ['hub', 'itinerary', 'emergency', 'messages', 'reviews']) expect((await out.call('GET', `${T}/${p}`)).status, p).toBe(404);
  const hub = await a.call('GET', `${T}/hub`);
  expect(hub.body.members).toHaveLength(3);
  expect(JSON.stringify(hub.body)).not.toContain('Surname');
});

it('versions the itinerary and rejects stale or unauthorized edits', async () => {
  const save = (u: User, baseVersion: number) => u.call('PUT', `${T}/itinerary`, { baseVersion, days: [{ title: 'Day' }], important: true });
  expect((await save(a, 0)).status).toBe(404);
  expect((await save(org, 0)).body.version).toBe(1);
  expect((await save(org, 0)).status).toBe(409);
  expect(await t.mail('itinerary')).toHaveLength(2);
});

it('authenticates chat, delivers once, and cuts off someone who leaves', async () => {
  expect((await open('')).status).toBe(401);
  expect((await open(out.cookie())).status).toBe(404);
  expect((await open(a.cookie(), 'https://evil.example')).status).toBe(403);
  const [wa, wb] = [await open(a.cookie()), await open(b.cookie())];
  const cid = randomUUID();
  say(wa, 'hello', cid); say(wa, 'hello', cid);
  await until(() => wb.got.some((m) => m.message?.body === 'hello') && wa.got.filter((m) => m.type === 'ack').length === 2);
  const { messages } = (await b.call('GET', `${T}/messages`)).body;
  expect(messages).toHaveLength(1);
  expect((await b.call('DELETE', `${T}/messages/${messages[0].id}`)).status).toBe(404);
  await b.call('POST', '/reports', { targetType: 'message', targetId: messages[0].id, reason: 'spam' });
  const [rep] = (await admin.call('GET', '/moderation/reports')).body.reports;
  await admin.call('POST', `/moderation/reports/${rep.id}/resolve`, { decision: 'upheld' });
  await until(() => wb.got.some((m) => m.type === 'removed'));
  expect((await b.call('POST', `/applications/${seatB}/cancel-seat`, {})).status).toBe(200);
  say(wa, 'after');
  await until(() => wb.code === 4403);
  expect(wb.got.some((m) => m.message?.body === 'after')).toBe(false);
});

it('keeps incident reports confidential', async () => {
  const r = await a.call('POST', `${T}/incidents`, { category: 'safety', severity: 'critical', description: 'A description that is long enough.' });
  const url = `/moderation/incidents/${r.body.incident.id}`;
  expect(await t.mail('incident_alert')).toHaveLength(1);
  expect((await org.call('GET', url)).status).toBe(403);
  expect((await org.call('GET', `${T}/incidents/mine`)).body.incidents).toEqual([]);
  expect((await mod.call('GET', url)).status).toBe(403);
  expect((await out.call('POST', '/admin/moderators', { email: mod.email })).status).toBe(403);
  expect((await admin.call('POST', '/admin/moderators', { email: mod.email })).status).toBe(201);
  expect((await mod.call('GET', url)).status).toBe(404); // a moderator, but not assigned
  expect((await mod.call('GET', '/admin/system')).status).toBe(403);
  await admin.call('PATCH', url, { assignedTo: mod.id, note: 'INTERNAL' });
  await mod.call('PATCH', url, { status: 'in_review', note: 'On it', shareWithReporter: true });
  const mine = JSON.stringify((await a.call('GET', `${T}/incidents/mine`)).body);
  expect(mine).toContain('On it');
  expect(mine).not.toContain('INTERNAL');
});

it('rejects requests without a CSRF token and reports system health to admins', async () => {
  const r = await fetch(`http://127.0.0.1:${t.port}/api/v1/auth/logout`, { method: 'POST', headers: { cookie: a.cookie() } });
  expect(r.status).toBe(403);
  const sys = await admin.call('GET', '/admin/system');
  expect(sys.status).toBe(200);
  expect(sys.body.worker.ok).toBe(false);
  await t.db.insert(s.jobRuns).values({ job: 'x' });
  expect((await out.call('GET', '/health/worker')).status).toBe(200);
});
