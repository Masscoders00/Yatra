import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const generateToken = (): string => randomBytes(32).toString('base64url');

export const hashToken = (raw: string): string => createHash('sha256').update(raw).digest('hex');

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
