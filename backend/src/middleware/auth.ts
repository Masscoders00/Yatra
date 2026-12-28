import type { RequestHandler } from 'express';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { schema } from '../db/client.js';
import { AppError, forbidden, unauthorized } from '../shared/errors.js';
import { safeEqual } from '../modules/auth/tokens.js';

/** Loads the session user and current roles from the DB on every request (role changes apply immediately). */
export const loadUser = (db: Db): RequestHandler => async (req, _res, next) => {
  const userId = req.session.userId;
  if (!userId) return next();
  const [user] = await db
    .select({ id: schema.users.id, status: schema.users.status, verifiedAt: schema.users.emailVerifiedAt })
    .from(schema.users)
    .where(eq(schema.users.id, userId));
  if (!user || user.status !== 'active') {
    await new Promise<void>((resolve) => req.session.destroy(() => resolve()));
    return next();
  }
  const roles = await db
    .select({ role: schema.userRoles.role })
    .from(schema.userRoles)
    .where(eq(schema.userRoles.userId, userId));
  req.user = { id: user.id, roles: roles.map((r) => r.role), emailVerified: user.verifiedAt !== null };
  next();
};

export const requireAuth: RequestHandler = (req, _res, next) =>
  next(req.user ? undefined : unauthorized());

export const requireVerifiedEmail: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  next(req.user.emailVerified ? undefined : new AppError(403, 'email_not_verified', 'Please verify your email first'));
};

export const requireRole =(...allowed: string[]): RequestHandler => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  next(req.user.roles.some((r) => allowed.includes(r)) ? undefined : forbidden());
};

/** Session-bound CSRF token, sent by the SPA in the x-csrf-token header on state-changing requests. */
export const csrfProtection: RequestHandler = (req, _res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const expected = req.session.csrfToken;
  const received = req.get('x-csrf-token');
  if (!expected || !received || !safeEqual(expected, received)) {
    return next(new AppError(403, 'csrf_invalid', 'Invalid or missing CSRF token'));
  }
  next();
};
