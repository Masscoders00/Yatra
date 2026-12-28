import { Router, type Request } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import type { Db } from '../../db/client.js';
import { requireAuth, requireVerifiedEmail } from '../../middleware/auth.js';
import { audit } from '../audit/audit.service.js';
import { AppError, badRequest, unauthorized } from '../../shared/errors.js';
import { codeSchema, forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema, verifyEmailSchema } from './auth.schemas.js';
import type { AuthService } from './auth.service.js';
import { generateToken, hashToken, safeEqual } from './tokens.js';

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

  /** A new session ID on every change of identity prevents session fixation. */
  const newSession = async (req: Request) => {
    await new Promise<void>((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
    req.session.csrfToken = generateToken();
  };
  const signIn = async (req: Request, userId: string) => {
    await newSession(req);
    req.session.userId = userId;
    await audit(db, req, { actorUserId: userId, action: 'auth.login', resourceType: 'user', resourceId: userId });
    return { user: await auth.getMe(userId), csrfToken: req.session.csrfToken };
  };
  /** Checks the emailed code: single use, 10 minutes, 5 attempts. Returns whose code it was. */
  const redeemCode = async (req: Request, purpose: 'login' | 'enable'): Promise<string> => {
    const { code } = codeSchema.parse(req.body);
    const p = req.session.pendingCode;
    if (!p || p.purpose !== purpose || p.expires < Date.now() || p.tries >= 5) {
      delete req.session.pendingCode;
      throw badRequest('This code has expired. Start again to get a new one.', 'code_expired');
    }
    if (!safeEqual(p.hash, hashToken(`${p.userId}:${code}`))) {
      p.tries += 1;
      await audit(db, req, { action: 'auth.code', outcome: 'failure', resourceType: 'user', resourceId: p.userId });
      throw badRequest('That code is not correct', 'wrong_code');
    }
    delete req.session.pendingCode;
    return p.userId;
  };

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
    const user = await auth.authenticate(email, password);
    if (!user) {
      await audit(db, req, { action: 'auth.login', outcome: 'failure' });
      throw unauthorized('Invalid email or password');
    }
    if (!user.twoStep) return void res.json(await signIn(req, user.id));
    const pending = await auth.sendCode(user.id);
    await newSession(req);
    req.session.pendingCode = { ...pending, purpose: 'login' };
    res.json({ codeRequired: true, csrfToken: req.session.csrfToken });
  });

  r.post('/login/code', strict, async (req, res) => {
    const userId = await redeemCode(req, 'login');
    res.json(await signIn(req, userId));
  });

  // Turning it on needs a code, which proves that emails reach the user before sign-in depends on them.
  r.post('/two-step/code', requireAuth, requireVerifiedEmail, strict, async (req, res) => {
    req.session.pendingCode = { ...(await auth.sendCode(req.user!.id)), purpose: 'enable' };
    res.status(202).json({ message: 'Code sent' });
  });
  r.post('/two-step/enable', requireAuth, strict, async (req, res) => {
    const userId = await redeemCode(req, 'enable');
    if (userId !== req.user!.id) throw badRequest('Ask for a new code', 'code_expired');
    await auth.setTwoStep(userId, true);
    await audit(db, req, { action: 'auth.two_step_on', resourceType: 'user', resourceId: userId });
    res.json({ twoStep: true });
  });
  r.post('/two-step/disable', requireAuth, strict, async (req, res) => {
    const { password } = z.object({ password: z.string().min(1).max(200) }).parse(req.body);
    if (!(await auth.checkPassword(req.user!.id, password))) throw badRequest('That password is not correct', 'wrong_password');
    await auth.setTwoStep(req.user!.id, false);
    await audit(db, req, { action: 'auth.two_step_off', resourceType: 'user', resourceId: req.user!.id });
    res.json({ twoStep: false });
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
