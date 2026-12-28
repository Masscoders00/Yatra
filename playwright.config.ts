import { defineConfig } from '@playwright/test';

// Browser tests. They build the website and serve it from the API, as in production,
// on a temporary database schema with captured email.
const web = 'http://localhost:4100';
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 3,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  outputDir: 'test-results',
  globalTeardown: './e2e/teardown.ts',
  use: { baseURL: web, actionTimeout: 15_000, channel: 'chrome', locale: 'en-IN', timezoneId: 'Asia/Kolkata', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run build -w @yatra/frontend && npm run e2e-server -w @yatra/backend',
    url: 'http://127.0.0.1:4101/', timeout: 90_000,
    env: { WEB_ORIGIN: web, APP_URL: web, NODE_ENV: 'test', WEB_DIR: '../frontend/dist' },
  },
});
