import path from 'node:path';
import express from 'express';
import { membershipsAdminRouter, membershipsRouter } from './modules/memberships/memberships.routes.js';
import { savedTripsRouter, tripPhotoRouter } from './modules/trips/extras.routes.js';
import helmet from 'helmet';
import cors from 'cors';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import { pinoHttp } from 'pino-http';
import { pino } from 'pino';
import type pg from 'pg';
import type { Env } from './config/env.js';
import { buildCorsOptions } from './config/cors.js';
import { createDb } from './db/client.js';
import { csrfProtection, loadUser } from './middleware/auth.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { privacyRouter } from './modules/privacy/privacy.routes.js';
import { systemRouter, workerHealth } from './modules/admin/system.routes.js';
import { authRouter, limiter } from './modules/auth/auth.routes.js';
import { profilesRouter } from './modules/profiles/profiles.routes.js';
import { organizerAdminRouter, organizersRouter } from './modules/organizers/organizers.routes.js';
import { createTripsService } from './modules/trips/trips.service.js';
import { tripsAdminRouter, tripsRouter } from './modules/trips/trips.routes.js';
import { applicationsRouter } from './modules/applications/applications.routes.js';
import { emailAdminRouter } from './modules/email/email.admin.routes.js';
import { createChatService } from './modules/execution/chat.service.js';
import { executionRouter } from './modules/execution/execution.routes.js';
import { moderationRouter } from './modules/execution/moderation.routes.js';
import { selectionRouter } from './modules/selection/selection.routes.js';
import { errorHandler, notFound } from './shared/errors.js';

export interface AppDeps {
  env: Env;
  pool: pg.Pool;
  rateLimits?: boolean;
}

/** The built single-page website: hashed files are cached for good, every other address gets the page itself. */
function website(dir: string) {
  const root = path.resolve(dir);
  const r = express.Router();
  r.use('/assets', express.static(path.join(root, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  r.use(express.static(root, { index: false }));
  r.get('/{*splat}', (req, res, next) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) return next();
    res.set('Cache-Control', 'no-cache').sendFile(path.join(root, 'index.html'));
  });
  return r;
}

export function createApp({ env, pool, rateLimits }: AppDeps) {
  const logger = pino({
    level: env.NODE_ENV === 'test' ? 'silent' : 'info',
    redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-csrf-token"]'],
  });
  const db = createDb(pool);
  const auth = createAuthService({ db, env });
  const trips = createTripsService(db, env);
  const prod = env.NODE_ENV === 'production';

  const app = express();
  // Render terminates TLS in front of the app.
  if (prod) app.set('trust proxy', 1);
  // Render adds internal proxies, so the last forwarded address is not the visitor. Rate limits need the real one.
  const ipHeader = env.CLIENT_IP_HEADER;
  if (ipHeader) {
    app.use((req, _res, next) => {
      const ip = req.get(ipHeader);
      if (ip) req.headers['x-forwarded-for'] = ip;
      next();
    });
  }
  app.disable('x-powered-by');

  app.use(pinoHttp({ logger }));
  app.use(helmet({
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: prod ? [] : null } }, // tests run over plain http
  }));
  if (env.WEB_DIR) app.use(website(env.WEB_DIR)); // before sessions: pages and scripts need no database
  const corsOptions = buildCorsOptions(env.WEB_ORIGIN);
  app.use(cors(corsOptions));
  app.options('/{*splat}', cors(corsOptions)); // answer preflights before any other middleware
  app.use(express.json({ limit: '100kb' }));

  const chat = createChatService(db);
  const PgStore = connectPgSimple(session);
  const sessionMiddleware = session({
    name: 'yatra.sid',
    store: new PgStore({ pool, tableName: 'session' }),
    secret: env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      // SameSite=None requires Secure; only enabled when frontend and backend are on different sites.
      secure: prod || env.CROSS_SITE_COOKIES,
      sameSite: env.CROSS_SITE_COOKIES ? 'none' : 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  });
  app.use(sessionMiddleware);
  app.use(loadUser(db));

  const v1 = express.Router();
  v1.get('/health', async (_req, res) => {
    await pool.query('select 1');
    res.json({ status: 'ok' });
  });
  // For an uptime monitor: 503 when background jobs have stopped.
  v1.get('/health/worker', async (_req, res) => {
    const { ok } = await workerHealth(db);
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'stale' });
  });
  v1.use(csrfProtection);
  v1.use('/privacy', privacyRouter({ db, env, strict: rateLimits === false ? (_q, _s, n) => n() : limiter(20) }));
  v1.use('/auth', authRouter({ auth, db, rateLimits }));
  v1.use('/profiles', profilesRouter({ db }));
  v1.use('/memberships', membershipsRouter({ db }));
  v1.use('/organizers', organizersRouter({ db }));
  v1.use(applicationsRouter({ db }));
  v1.use(selectionRouter({ db, env }));
  v1.use(executionRouter({ db, env, chat }));
  v1.use('/moderation', moderationRouter({ db, env, chat }));
  v1.use('/trips', tripPhotoRouter({ db }));
  v1.use('/saved-trips', savedTripsRouter({ db }));
  v1.use('/trips', tripsRouter({ db, trips }));
  v1.use('/admin', organizerAdminRouter({ db }), tripsAdminRouter({ db, trips }), emailAdminRouter({ db }), systemRouter({ db }), membershipsAdminRouter({ db, env }));
  app.use('/api/v1', v1);

  app.use((_req, _res, next) => next(notFound('Route not found')));
  app.use(errorHandler);
  return { app, chat, sessionMiddleware };
}
