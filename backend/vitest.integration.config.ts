import { defineConfig } from 'vitest/config';

// Needs a PostgreSQL database with PostGIS (DATABASE_URL). Each file uses its own temporary schema.
export default defineConfig({
  test: { include: ['src/**/*.itest.ts'], testTimeout: 60_000, hookTimeout: 60_000, maxWorkers: 6 },
});
