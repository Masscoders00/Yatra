import { expect, it } from 'vitest';
import type { Db } from '../../db/client.js';
import type { Env } from '../../config/env.js';
import { startWorker } from './worker.js';

it('keeps running when the database is unavailable', async () => {
  let calls = 0;
  const down = () => { calls++; throw new Error('database unavailable'); };
  const db = { transaction: down, select: down, insert: down, update: down, delete: down, execute: down } as unknown as Db;
  const errors: string[] = [];
  const w = startWorker({ db, env: {} as Env, email: { send: async () => undefined }, tickMs: 1, log: { info: () => undefined, error: (m) => errors.push(String(m)) } });
  await new Promise((r) => setTimeout(r, 60));
  await w.stop();
  expect(calls).toBeGreaterThan(3);
  expect(errors.some((e) => e.includes('tick failed'))).toBe(true);
});
