import { afterAll, beforeAll, expect, it } from 'vitest';
import { testApp } from './harness.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(() => t.close());
const codes = async (to: string) => (await t.mail('account')).filter((m) => JSON.stringify(m).includes(to))
  .sort((a, b) => +a.createdAt - +b.createdAt).flatMap((m) => /Your code is (\d{6})/.exec(JSON.stringify(m))?.[1] ?? []);
const wrong = (code: string) => (code === '000000' ? '111111' : '000000');

it('needs the emailed code, allows five tries, and turns off only with the password', async () => {
  const u = await t.user('staff', ['admin']);
  await u.call('POST', '/auth/two-step/code', {});
  const [first] = await codes(u.email);
  expect((await u.call('POST', '/auth/two-step/enable', { code: wrong(first!) })).body.error.code).toBe('wrong_code');
  expect((await u.call('GET', '/auth/me')).body.user.twoStep).toBe(false);
  expect((await u.call('POST', '/auth/two-step/enable', { code: first })).status).toBe(200);
  expect((await u.call('POST', '/auth/two-step/enable', { code: first })).body.error.code).toBe('code_expired');

  const other = t.client();
  const r = await other.login(u.email);
  expect(r.body).toEqual({ codeRequired: true, csrfToken: expect.any(String) });
  // The password alone gives no access, and a login code cannot be used for anything else.
  expect((await other.call('GET', '/auth/me')).status).toBe(401);
  expect((await other.call('GET', '/admin/trips')).status).toBe(401);
  const second = (await codes(u.email))[1]!;
  for (let i = 0; i < 5; i++) expect((await other.call('POST', '/auth/login/code', { code: wrong(second) })).body.error.code).toBe('wrong_code');
  expect((await other.call('POST', '/auth/login/code', { code: second })).body.error.code).toBe('code_expired');

  await other.login(u.email);
  expect((await other.call('POST', '/auth/login/code', { code: (await codes(u.email))[2] })).status).toBe(200);
  expect((await other.call('GET', '/auth/me')).body.user.twoStep).toBe(true);

  expect((await u.call('POST', '/auth/two-step/disable', { password: 'not-it' })).status).toBe(400);
  expect((await u.call('POST', '/auth/two-step/disable', { password: t.password })).status).toBe(200);
  expect((await other.login(u.email)).body.user.email).toBe(u.email);
});
