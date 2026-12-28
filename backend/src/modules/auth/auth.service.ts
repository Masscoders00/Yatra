import { randomInt, randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.js';
import { schema } from '../../db/client.js';
import type { Env } from '../../config/env.js';
import { enqueueEmail } from '../email/outbox.js';
import { accountEmail, signInCodeEmail, verificationEmail, type Lang } from '../email/templates.js';
import { badRequest } from '../../shared/errors.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from './password.js';
import { generateToken, hashToken } from './tokens.js';
import { POLICY_VERSION, RESET_TTL_MINUTES } from '../privacy/policy.js';
import { membershipOf } from '../memberships/memberships.js';
import { contact, currentConsents, revokeSessions } from '../privacy/privacy.service.js';

const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;

export interface RegisterInput {
  email: string;
  password: string;
  fullName: string;
  preferredLanguage: Lang;
}

export function createAuthService(deps: { db: Db; env: Env }) {
  const { db, env } = deps;

  /** Creates a verification token (invalidating older ones) and returns the raw token. */
  async function issueVerificationToken(tx: Pick<Db, 'insert' | 'update'>, userId: string): Promise<string> {
    await tx
      .update(schema.emailVerificationTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(schema.emailVerificationTokens.userId, userId), isNull(schema.emailVerificationTokens.usedAt)));
    const raw = generateToken();
    await tx.insert(schema.emailVerificationTokens).values({
      userId,
      tokenHash: hashToken(raw),
      expiresAt: new Date(Date.now() + VERIFY_TTL_MS),
    });
    return raw;
  }

  /** Queued in the caller's transaction; the worker delivers it with retries. */
  const queueVerification = (tx: Db | Tx, userId: string, to: string, fullName: string, rawToken: string, lang: Lang) =>
    enqueueEmail(tx, verificationEmail(to, fullName, `${env.APP_URL}/verify-email?token=${rawToken}`, lang), {
      category: 'verification', dedupeKey: `verify:${userId}:${rawToken.slice(0, 12)}`,
    });

  return {
    /**
     * Always resolves the same way whether or not the email is already registered
     * (no account enumeration). Returns the new user id, or null if the email existed.
     */
    async register(input: RegisterInput): Promise<string | null> {
      const passwordHash = await hashPassword(input.password);
      const created = await db.transaction(async (tx) => {
        const [user] = await tx
          .insert(schema.users)
          .values({ email: input.email, passwordHash })
          .onConflictDoNothing()
          .returning({ id: schema.users.id });
        if (!user) return null;
        await tx.insert(schema.userProfiles).values({
          userId: user.id,
          fullName: input.fullName,
          preferredLanguage: input.preferredLanguage,
        });
        await tx.insert(schema.userRoles).values({ userId: user.id, role: 'traveller' });
        await tx.insert(schema.consents).values((['terms', 'privacy'] as const).map((kind) => ({ userId: user.id, kind, version: POLICY_VERSION, granted: true })));
        const rawToken = await issueVerificationToken(tx, user.id);
        await queueVerification(tx, user.id, input.email, input.fullName, rawToken, input.preferredLanguage);
        return { userId: user.id };
      });
      return created?.userId ?? null;
    },

    /** Returns the user id on success, null on any failure (same response for all failures). */
    async authenticate(emailAddr: string, password: string): Promise<{ id: string; twoStep: boolean } | null> {
      const [user] = await db
        .select({ id: schema.users.id, hash: schema.users.passwordHash, twoStep: schema.users.twoStep, status: schema.users.status })
        .from(schema.users)
        .where(eq(schema.users.email, emailAddr));
      if (!user) {
        await burnPasswordCheck(password);
        return null;
      }
      const ok = await verifyPassword(user.hash, password);
      return ok && user.status === 'active' ? { id: user.id, twoStep: user.twoStep } : null;
    },

    /** Emails a new 6-digit code. Only its hash is kept, in the caller's session. */
    async sendCode(userId: string) {
      const code = String(randomInt(1_000_000)).padStart(6, '0');
      const u = await contact(db, userId);
      if (!u) throw badRequest('This account cannot receive a code');
      const hash = hashToken(`${userId}:${code}`);
      await enqueueEmail(db, signInCodeEmail(u.email, u.name, code, u.lang), { category: 'account', dedupeKey: `code:${userId}:${randomUUID()}` });
      return { userId, hash, expires: Date.now() + 10 * 60_000, tries: 0 };
    },

    async setTwoStep(userId: string, twoStep: boolean) {
      await db.update(schema.users).set({ twoStep, updatedAt: new Date() }).where(eq(schema.users.id, userId));
    },

    async checkPassword(userId: string, password: string): Promise<boolean> {
      const [u] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, userId));
      return !!u && verifyPassword(u.hash, password);
    },

    async verifyEmail(rawToken: string): Promise<void> {
      const tokenHash = hashToken(rawToken);
      await db.transaction(async (tx) => {
        // Conditional update makes the token single-use even under concurrent requests.
        const [used] = await tx
          .update(schema.emailVerificationTokens)
          .set({ usedAt: new Date() })
          .where(
            and(
              eq(schema.emailVerificationTokens.tokenHash, tokenHash),
              isNull(schema.emailVerificationTokens.usedAt),
              gt(schema.emailVerificationTokens.expiresAt, new Date()),
            ),
          )
          .returning({ userId: schema.emailVerificationTokens.userId });
        if (!used) throw badRequest('This verification link is invalid or has expired', 'invalid_token');
        await tx
          .update(schema.users)
          .set({ emailVerifiedAt: new Date(), updatedAt: new Date() })
          .where(eq(schema.users.id, used.userId));
      });
    },

    /** Silent when the email is unknown, so the caller must not reveal the outcome. */
    async requestPasswordReset(emailAddr: string): Promise<void> {
      const [user] = await db.select({ id: schema.users.id }).from(schema.users)
        .where(and(eq(schema.users.email, emailAddr), eq(schema.users.status, 'active')));
      if (!user) return;
      await db.transaction(async (tx) => {
        const t = schema.passwordResetTokens;
        await tx.update(t).set({ usedAt: new Date() }).where(and(eq(t.userId, user.id), isNull(t.usedAt)));
        const raw = generateToken();
        await tx.insert(t).values({ userId: user.id, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60_000) });
        const u = await contact(tx, user.id);
        if (u) await enqueueEmail(tx, accountEmail('passwordReset', u.email, u.name, `${env.APP_URL}/reset-password?token=${raw}`, u.lang), { category: 'account', dedupeKey: `reset:${hashToken(raw)}` });
      });
    },

    /** Single use. Signs the user out everywhere and tells them the password changed. */
    async resetPassword(rawToken: string, password: string): Promise<string> {
      const passwordHash = await hashPassword(password);
      return db.transaction(async (tx) => {
        const t = schema.passwordResetTokens;
        const [used] = await tx.update(t).set({ usedAt: new Date() })
          .where(and(eq(t.tokenHash, hashToken(rawToken)), isNull(t.usedAt), gt(t.expiresAt, new Date()))).returning({ id: t.id, userId: t.userId });
        const [user] = used ? await tx.update(schema.users)
          // Receiving the link also proves the user owns this email address.
          .set({ passwordHash, emailVerifiedAt: sql`coalesce(${schema.users.emailVerifiedAt}, now())`, updatedAt: new Date() })
          .where(and(eq(schema.users.id, used.userId), eq(schema.users.status, 'active'))).returning({ id: schema.users.id }) : [];
        if (!used || !user) throw badRequest('This reset link is invalid or has expired', 'invalid_token');
        await revokeSessions(tx, user.id);
        const u = await contact(tx, user.id);
        if (u) await enqueueEmail(tx, accountEmail('passwordChanged', u.email, u.name, `${env.APP_URL}/forgot-password`, u.lang), { category: 'account', dedupeKey: `password-changed:${used.id}` });
        return user.id;
      });
    },

    async resendVerification(userId: string): Promise<void> {
      const [row] = await db
        .select({
          email: schema.users.email,
          verified: schema.users.emailVerifiedAt,
          name: schema.userProfiles.fullName,
          lang: schema.userProfiles.preferredLanguage,
        })
        .from(schema.users)
        .innerJoin(schema.userProfiles, eq(schema.userProfiles.userId, schema.users.id))
        .where(eq(schema.users.id, userId));
      if (!row || row.verified) return;
      await db.transaction(async (tx) => {
        const raw = await issueVerificationToken(tx, userId);
        await queueVerification(tx, userId, row.email, row.name, raw, row.lang);
      });
    },

    async getMe(userId: string) {
      const [row] = await db
        .select({
          id: schema.users.id,
          email: schema.users.email,
          emailVerified: schema.users.emailVerifiedAt,
          twoStep: schema.users.twoStep,
          fullName: schema.userProfiles.fullName,
          preferredLanguage: schema.userProfiles.preferredLanguage,
        })
        .from(schema.users)
        .innerJoin(schema.userProfiles, eq(schema.userProfiles.userId, schema.users.id))
        .where(eq(schema.users.id, userId));
      const c = row && (await currentConsents(db, userId));
      return row && c
        ? { ...row, membership: await membershipOf(db, userId), emailVerified: row.emailVerified !== null, needsPolicy: c.terms?.version !== POLICY_VERSION || c.privacy?.version !== POLICY_VERSION }
        : null;
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
