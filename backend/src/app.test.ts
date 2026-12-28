import http from 'node:http';
import pg from 'pg';
import { expect, it } from 'vitest';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';

it('limits sign-in attempts per visitor behind Render, whatever forwarded address they claim', async () => {
  const env = loadEnv({
    RENDER: 'true', RENDER_EXTERNAL_URL: 'https://yatra.onrender.com', SESSION_SECRET: 's'.repeat(32), DATABASE_URL: 'postgres://127.0.0.1:1/none',
  });
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL });
  const { app } = createApp({ env, pool });
  const server = http.createServer((req, res) => { app(req, res); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as { port: number };
  const ip = await new Promise<string | undefined>((resolve) => {
    server.once('request', (req) => setImmediate(() => resolve((req as unknown as { ip?: string }).ip)));
    void fetch(`http://127.0.0.1:${port}/x`, { headers: { 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '9.9.9.9, 10.0.0.1' } }).catch(() => undefined);
  });
  expect(ip).toBe('203.0.113.7');
  server.closeAllConnections(); server.close(); await pool.end();
});
