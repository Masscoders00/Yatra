import express from 'express';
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
import { createEmailService, type EmailService } from './modules/email/email.service.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { profilesRouter } from './modules/profiles/profiles.routes.js';
import { organizerAdminRouter, organizersRouter } from './modules/organizers/organizers.routes.js';
import { createTripsService } from './modules/trips/trips.service.js';
import { tripsAdminRouter, tripsRouter } from './modules/trips/trips.routes.js';
import { applicationsRouter } from './modules/applications/applications.routes.js';
import { selectionRouter } from './modules/selection/selection.routes.js';
import { errorHandler, notFound } from './shared/errors.js';

export interface AppDeps {
  env: Env;
  pool: pg.Pool;
  email?: EmailService;
  rateLimits?: boolean;
}

export function createApp({ env, pool, email, rateLimits }: AppDeps) {
  const logger = pino({
    level: env.NODE_ENV === 'test' ? 'silent' : 'info',
    redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-csrf-token"]'],
  });
  const db = createDb(pool);
  const emailService = email ?? createEmailService(env, logger);
  const auth = createAuthService({ db, email: emailService, env });
  const trips = createTripsService(db);
  const prod = env.NODE_ENV === 'production';

  const app = express();
  // Render terminates TLS in front of the app.
  if (prod) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(pinoHttp({ logger }));
  app.use(helmet());
  const corsOptions = buildCorsOptions(env.WEB_ORIGIN);
  app.use(cors(corsOptions));
  app.options('/{*splat}', cors(corsOptions)); // answer preflights before any other middleware
  app.use(express.json({ limit: '100kb' }));

  const PgStore = connectPgSimple(session);
  app.use(
    session({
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
    }),
  );
  app.use(loadUser(db));

  const v1 = express.Router();
  v1.get('/health', async (_req, res) => {
    await pool.query('select 1');
    res.json({ status: 'ok' });
  });
  v1.use(csrfProtection);
  v1.use('/auth', authRouter({ auth, db, rateLimits }));
  v1.use('/profiles', profilesRouter({ db }));
  v1.use('/organizers', organizersRouter({ db }));
  v1.use(applicationsRouter({ db }));
  v1.use(selectionRouter({ db, email: emailService, env }));
  v1.use('/trips', tripsRouter({ db, trips }));
  v1.use('/admin', organizerAdminRouter({ db }), tripsAdminRouter({ db, trips }));
  app.use('/api/v1', v1);

  app.use((_req, _res, next) => next(notFound('Route not found')));
  app.use(errorHandler);
  return app;
}
