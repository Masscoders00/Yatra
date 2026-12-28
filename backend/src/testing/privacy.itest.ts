import { afterAll, beforeAll, expect, it } from 'vitest';
import { POLICY_VERSION } from '../modules/privacy/policy.js';
import { testApp } from './harness.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(() => t.close());
const linkToken = (text: string) => /token=([\w-]+)/.exec(text)![1]!;

it('records consent at registration and requires it', async () => {
  const c = t.client();
  await c.start();
  const body = { email: 'new@itest.invalid', password: 'a-long-password', fullName: 'New Person' };
  expect((await c.call('POST', '/auth/register', body)).status).toBe(400);
  expect((await c.call('POST', '/auth/register', { ...body, acceptTerms: true })).status).toBe(202);
  expect((await c.login(body.email, body.password)).body.user.needsPolicy).toBe(false);
  const old = await t.user('old');
  expect((await old.call('GET', '/auth/me')).body.user.needsPolicy).toBe(true);
  expect((await old.call('POST', '/privacy/accept', { version: 'other' })).status).toBe(409);
  await old.call('POST', '/privacy/accept', { version: POLICY_VERSION });
  expect((await old.call('GET', '/auth/me')).body.user.needsPolicy).toBe(false);
});

it('resets a password once, signs out other devices, and does not reveal unknown emails', async () => {
  const u = await t.user('forgetful');
  const c = t.client();
  await c.start();
  const known = await c.call('POST', '/auth/forgot-password', { email: u.email });
  const unknown = await c.call('POST', '/auth/forgot-password', { email: 'nobody@itest.invalid' });
  expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);
  await expect.poll(async () => (await t.mail('account')).filter((m) => m.toEmail === u.email).length, { timeout: 8000 }).toBe(1);
  const token = linkToken((await t.mail('account')).find((m) => m.toEmail === u.email)!.textBody);
  expect((await c.call('POST', '/auth/reset-password', { token, password: 'brand-new-password' })).status).toBe(200);
  expect((await c.call('POST', '/auth/reset-password', { token, password: 'another-password' })).status).toBe(400);
  expect((await u.call('GET', '/auth/me')).status).toBe(401);
  expect((await c.login(u.email)).status).toBe(401);
  expect((await c.login(u.email, 'brand-new-password')).status).toBe(200);
});
