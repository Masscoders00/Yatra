import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { Db } from '../../db/client.js';
import { requireAuth } from '../../middleware/auth.js';
import { audit } from '../audit/audit.service.js';
import { AppError, unauthorized } from '../../shared/errors.js';
import { forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema, verifyEmailSchema } from './auth.schemas.js';
import type { AuthService } from './auth.service.js';
import { generateToken } from './tokens.js';

export const limiter = (max: number) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError(429, 'rate_limited', 'Too many attempts. Try again later.')),
  });

export function authRouter(deps: { auth: AuthService; db: Db; rateLimits?: boolean }): Router {
  const { auth, db } = deps;
  const r = Router();
  const strict = deps.rateLimits === false ? (_q: unknown, _s: unknown, n: () => void) => n() : limiter(20);

  // Gives the SPA a CSRF token bound to its session (creates the session cookie if needed).
  r.get('/csrf', (req, res) => {
    req.session.csrfToken ??= generateToken();
    res.json({ csrfToken: req.session.csrfToken });
  });

  r.post('/register', strict, async (req, res) => {
    const input = registerSchema.parse(req.body);
    const userId = await auth.register(input);
    if (userId) await audit(db, req, { actorUserId: userId, action: 'auth.register', resourceType: 'user', resourceId: userId });
    // Identical response whether or not the email already existed.
    res.status(202).json({ message: 'If this email can be registered, a verification email has been sent.' });
  });

  r.post('/login', strict, async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const userId = await auth.authenticate(email, password);
    if (!userId) {
      await audit(db, req, { action: 'auth.login', outcome: 'failure' });
      throw unauthorized('Invalid email or password');
    }
    // Rotate the session ID on login to prevent session fixation.
    await new Promise<void>((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
    req.session.userId = userId;
    req.session.csrfToken = generateToken();
    await audit(db, req, { actorUserId: userId, action: 'auth.login', resourceType: 'user', resourceId: userId });
    res.json({ user: await auth.getMe(userId), csrfToken: req.session.csrfToken });
  });

  r.post('/logout', requireAuth, async (req, res) => {
    await audit(db, req, { action: 'auth.logout', resourceType: 'user', resourceId: req.user!.id });
    await new Promise<void>((resolve) => req.session.destroy(() => resolve()));
    res.clearCookie('yatra.sid');
    res.status(204).end();
  });

  r.post('/verify-email', strict, async (req, res) => {
    const { token } = verifyEmailSchema.parse(req.body);
    await auth.verifyEmail(token);
    res.json({ message: 'Email verified' });
  });

  r.post('/forgot-password', strict, (req, res) => {
    const { email } = forgotPasswordSchema.parse(req.body);
    // Answer before doing the work, so timing doesn't reveal whether the account exists.
    res.status(202).json({ message: 'If this email has an account, a reset link has been sent.' });
    auth.requestPasswordReset(email).catch((err: unknown) => req.log.error({ err }, 'password reset request failed'));
  });

  r.post('/reset-password', strict, async (req, res) => {
    const { token, password } = resetPasswordSchema.parse(req.body);
    const userId = await auth.resetPassword(token, password);
    await audit(db, req, { actorUserId: userId, action: 'auth.password_reset', resourceType: 'user', resourceId: userId });
    res.json({ message: 'Password changed' });
  });

  r.post('/resend-verification', requireAuth, strict, async (req, res) => {
    await auth.resendVerification(req.user!.id);
    res.status(202).json({ message: 'If your email is not yet verified, a new link has been sent.' });
  });

  r.get('/me', requireAuth, async (req, res) => {
    const me = await auth.getMe(req.user!.id);
    res.json({ user: me && { ...me, roles: req.user!.roles } });
  });

  return r;
}
