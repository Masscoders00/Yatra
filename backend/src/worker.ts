import { env as getEnv } from './config/env.js';
import { createDb, createPool } from './db/client.js';
import { createEmailService } from './modules/email/email.service.js';
import { startWorker } from './modules/jobs/worker.js';

// Standalone worker process (e.g. a Render background worker).
const env = getEnv();
const pool = createPool(env.DATABASE_URL);
const worker = startWorker({ db: createDb(pool), env, email: createEmailService(env, console) });
console.log('YATRA worker started');
const shutdown = () => { worker.stop(); void pool.end().then(() => process.exit(0)); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
