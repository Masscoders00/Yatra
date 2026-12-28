import { describe, expect, it } from 'vitest';
import { generateToken, hashToken, safeEqual } from './tokens.js';
import { hashPassword, verifyPassword } from './password.js';
import { registerSchema } from './auth.schemas.js';

describe('tokens', () => {
  it('generates unique url-safe tokens and hashes deterministically', () => {
    const a = generateToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateToken()).not.toBe(a);
    expect(hashToken(a)).toBe(hashToken(a));
    expect(hashToken(a)).not.toBe(a);
  });
  it('safeEqual handles length mismatch', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('password', () => {
  it('verifies correct and rejects wrong passwords', async () => {
    const h = await hashPassword('correct horse battery');
    expect(h.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(h, 'correct horse battery')).toBe(true);
    expect(await verifyPassword(h, 'nope')).toBe(false);
  });
});

describe('registerSchema', () => {
  it('normalizes email and rejects short passwords', () => {
    const ok = registerSchema.parse({ email: '  Foo@Bar.COM ', password: 'longenoughpw', fullName: 'A', acceptTerms: true });
    expect(ok.email).toBe('foo@bar.com');
    expect(registerSchema.safeParse({ email: 'a@b.co', password: 'short', fullName: 'A', acceptTerms: true }).success).toBe(false);
  });
});
