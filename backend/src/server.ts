import { env as getEnv } from './config/env.js';
import { createDb, createPool } from './db/client.js';
import { createApp } from './app.js';
import { createEmailService } from './modules/email/email.service.js';
import { attachChatSocket } from './modules/execution/chat.socket.js';
import { startWorker } from './modules/jobs/worker.js';

const env = getEnv();
const pool = createPool(env.DATABASE_URL);
const { app, chat, sessionMiddleware } = createApp({ env, pool });

const server = app.listen(env.PORT, () => {
  console.log(`YATRA API listening on http://localhost:${env.PORT}`);
});

const chatSocket = attachChatSocket({ server, db: createDb(pool), chat, session: sessionMiddleware, origins: env.WEB_ORIGIN });

// In development the worker runs inside the API so one command is enough.
const inline = (env.RUN_WORKER ?? (env.NODE_ENV === 'production' ? 'false' : 'true')) === 'true';
const worker = inline ? startWorker({ db: createDb(pool), env, email: createEmailService(env, console) }) : undefined;
if (inline) console.log('Background worker running in-process');

async function shutdown() {
  chatSocket.close();
  await worker?.stop();
  server.close(() => void pool.end().then(() => process.exit(0)));
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
