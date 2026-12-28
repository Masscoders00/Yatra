import { expect, it } from 'vitest';
import type { Env } from '../../config/env.js';
import { gmailApiService } from './email.service.js';

const env = { EMAIL_FROM: 'YATRA <from@example.com>', GMAIL_CLIENT_ID: 'id', GMAIL_CLIENT_SECRET: 's', GMAIL_REFRESH_TOKEN: 'r' } as Env;
const message = { to: 'to@example.com', subject: 'नमस्ते', text: 'Hello', html: '<p>Hello</p>' };

it('sends a complete message and reuses the access token', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Response.json(url.includes('token') ? { access_token: 'abc', expires_in: 3600 } : { id: '1' });
  }) as unknown as typeof fetch;
  const mail = gmailApiService(env, fake);
  await mail.send(message);
  await mail.send(message);
  expect(calls.map((c) => new URL(c.url).pathname)).toEqual(['/token', '/gmail/v1/users/me/messages/send', '/gmail/v1/users/me/messages/send']);
  const mime = Buffer.from(JSON.parse(String(calls[1]!.init.body)).raw, 'base64url').toString();
  expect(mime).toMatch(/^To: to@example\.com\r?$/m);
  expect(mime).toMatch(/^From: YATRA <from@example\.com>\r?$/m);
  expect(mime).toContain('=?UTF-8?');
});

it('reports a refusal so the outbox retries', async () => {
  const fake = (async () => Response.json({ error: 'invalid_grant' }, { status: 400 })) as unknown as typeof fetch;
  await expect(gmailApiService(env, fake).send(message)).rejects.toThrow('Gmail API 400: invalid_grant');
});
