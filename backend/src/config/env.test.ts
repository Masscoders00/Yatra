import { expect, it } from 'vitest';
import { loadEnv } from './env.js';

const dev = { NODE_ENV: 'development', DATABASE_URL: 'x', SESSION_SECRET: 's'.repeat(32), APP_URL: 'http://localhost:5173', WEB_ORIGIN: 'http://localhost:5173' };
const render = { RENDER: 'true', RENDER_EXTERNAL_URL: 'https://yatra.onrender.com' };

it('ignores development values when running on Render', () => {
  const e = loadEnv({ ...dev, ...render });
  expect(e).toMatchObject({ NODE_ENV: 'production', APP_URL: 'https://yatra.onrender.com', GMAIL_SEND_VIA: 'https', RUN_WORKER: 'true' });
  expect(JSON.stringify(e.WEB_ORIGIN)).not.toContain('localhost');
});

it('keeps a custom domain on Render, and changes nothing elsewhere', () => {
  expect(loadEnv({ ...dev, ...render, APP_URL: 'https://yatra.example' }).APP_URL).toBe('https://yatra.example');
  expect(loadEnv(dev)).toMatchObject({ NODE_ENV: 'development', APP_URL: 'http://localhost:5173' });
});
