import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import type { Env } from '../../config/env.js';
import { dispatchOutbox, sanitizeError } from '../email/outbox.js';
import type { EmailService } from '../email/email.service.js';
import { applyRetention, executeDeletions, processExports } from '../privacy/privacy.service.js';
import { closeExpiredApplications, expireHolds, progressTrips, queueReminders } from './jobs.js';

export interface Logger { info: (...a: unknown[]) => void; error: (...a: unknown[]) => void }

/**
 * Polling worker. All state lives in PostgreSQL (outbox rows, hold deadlines, trip dates), so a
 * restart loses nothing: the next tick finds whatever is due. Each job is isolated, so one failing
 * job never stops the others. Safe to run alongside the API or as a separate process/instance.
 */
export function startWorker(deps: { db: Db; env: Env; email: EmailService; log?: Logger; tickMs?: number; slowTickMs?: number }) {
  const { db, env, email, log = console, tickMs = 5_000, slowTickMs = 60_000 } = deps;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let lastSlow = 0;
  let lastRetention = 0;

  async function run(job: string, fn: () => Promise<number>) {
    const [row] = await db.insert(schema.jobRuns).values({ job }).returning({ id: schema.jobRuns.id });
    try {
      const affected = await fn();
      await db.update(schema.jobRuns).set({ finishedAt: new Date(), affected }).where(eqId(row!.id));
      if (affected) log.info(`[worker] ${job}: ${affected}`);
    } catch (e) {
      log.error(`[worker] ${job} failed: ${sanitizeError(e)}`);
      await db.update(schema.jobRuns).set({ finishedAt: new Date(), error: sanitizeError(e) }).where(eqId(row!.id));
    }
  }
  const eqId = (id: string) => sql`${schema.jobRuns.id} = ${id}`;

  async function tick() {
    // Fast path every tick: no job_runs row (too noisy); errors are logged.
    try {
      const r = await dispatchOutbox(db, email);
      if (r.sent || r.failed) log.info(`[worker] outbox: sent=${r.sent} failed=${r.failed}`);
      await expireHolds(db, env);
    } catch (e) {
      log.error(`[worker] tick failed: ${sanitizeError(e)}`);
    }
    // Slow path once a minute by default, recorded in job_runs.
    if (Date.now() - lastSlow >= slowTickMs) {
      lastSlow = Date.now();
      await run('close_applications', () => closeExpiredApplications(db));
      await run('progress_trips', () => progressTrips(db));
      await run('queue_reminders', () => queueReminders(db, env));
      await run('data_exports', () => processExports(db, env));
      await run('account_deletions', () => executeDeletions(db));
      if (Date.now() - lastRetention >= 6 * 3600_000) {
        lastRetention = Date.now();
        await run('retention', () => applyRetention(db, env));
      }
    }
  }

  async function loop() {
    if (stopped) return;
    // A database outage must not take the process down; the next tick tries again.
    try { await tick(); } catch (e) { log.error(`[worker] tick failed: ${sanitizeError(e)}`); }
    if (!stopped) timer = setTimeout(() => { running = loop(); }, tickMs);
  }
  let running = loop();

  /** Resolves once the tick in progress has finished, so the pool can be closed safely. */
  return { stop: async () => { stopped = true; if (timer) clearTimeout(timer); await running; } };
}
import { sql } from 'drizzle-orm';
