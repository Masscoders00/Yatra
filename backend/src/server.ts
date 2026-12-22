import { env as getEnv } from './config/env.js';
import { createDb, createPool } from './db/client.js';
import { createApp } from './app.js';
import { createEmailService } from './modules/email/email.service.js';
import { startWorker } from './modules/jobs/worker.js';

const env = getEnv();
const pool = createPool(env.DATABASE_URL);
const app = createApp({ env, pool });

const server = app.listen(env.PORT, () => {
  console.log(`YATRA API listening on http://localhost:${env.PORT}`);
});

// In development the worker runs inside the API so one command is enough.
const inline = (env.RUN_WORKER ?? (env.NODE_ENV === 'production' ? 'false' : 'true')) === 'true';
const worker = inline ? startWorker({ db: createDb(pool), env, email: createEmailService(env, console) }) : undefined;
if (inline) console.log('Background worker running in-process');

function shutdown() {
  worker?.stop();
  server.close(() => void pool.end().then(() => process.exit(0)));
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
