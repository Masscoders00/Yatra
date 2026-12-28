import http from 'node:http';
import { hashPassword } from '../modules/auth/password.js';
import { createApp } from '../app.js';
import { schema as s } from '../db/client.js';
import type { EmailMessage } from '../modules/email/email.service.js';
import { attachChatSocket } from '../modules/execution/chat.socket.js';
import { progressTrips } from '../modules/jobs/jobs.js';
import { startWorker } from '../modules/jobs/worker.js';
import { env, tempDatabase } from './harness.js';

// Real API + worker on a throwaway schema for the browser tests. Emails are captured, never sent.
const PORT = 4100;
const t = await tempDatabase(4);
const [admin] = await t.db.insert(s.users).values({ email: 'admin@e2e.invalid', passwordHash: await hashPassword('e2e-admin-password'), emailVerifiedAt: new Date() }).returning();
await t.db.insert(s.userProfiles).values({ userId: admin!.id, fullName: 'Admin Person' });
await t.db.insert(s.userRoles).values([{ userId: admin!.id, role: 'admin' }]);

const { app, chat, sessionMiddleware } = createApp({ env, pool: t.pool, rateLimits: false });
const server = http.createServer(app).listen(PORT);
const sock = attachChatSocket({ server, db: t.db, chat, session: sessionMiddleware, origins: env.WEB_ORIGIN });
const mails: EmailMessage[] = [];
const worker = startWorker({ db: t.db, env, email: { send: async (m) => { mails.push(m); } }, tickMs: 500, slowTickMs: 5_000, log: { info: () => undefined, error: console.error } });

// Test controls, on this computer only.
http.createServer(async (req, res) => {
  const u = new URL(req.url ?? '/', 'http://x');
  if (u.pathname === '/mail') { res.end(JSON.stringify(mails.filter((m) => m.to === u.searchParams.get('to')))); return; }
  if (u.pathname === '/progress') { await progressTrips(t.db, new Date(u.searchParams.get('now')!)); res.end('ok'); return; }
  if (u.pathname === '/shutdown') {
    await worker.stop(); sock.close(); server.closeAllConnections(); server.close();
    await t.drop(); res.end('ok'); setTimeout(() => process.exit(0), 100); return;
  }
  res.end('ready');
}).listen(4101, '127.0.0.1');
