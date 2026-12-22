import { describe, expect, it } from 'vitest';
import { buildCorsOptions, parseOrigins } from './cors.js';

const check = (origin: string | undefined, allowed: string[]) =>
  new Promise<boolean>((resolve, reject) => {
    const opts = buildCorsOptions(allowed);
    (opts.origin as (o: string | undefined, cb: (e: Error | null, ok?: boolean) => void) => void)(origin, (e, ok) =>
      e ? reject(e) : resolve(ok === true),
    );
  });

describe('parseOrigins', () => {
  it('splits, trims and normalizes', () => {
    expect(parseOrigins('http://localhost:5173/, https://yatra.vercel.app')).toEqual([
      'http://localhost:5173',
      'https://yatra.vercel.app',
    ]);
  });
  it('rejects origins with a path', () => {
    expect(() => parseOrigins('https://yatra.app/app')).toThrow();
  });
});

describe('buildCorsOptions', () => {
  const allowed = ['https://yatra.vercel.app'];
  it('allows listed origins and requests without an Origin header', async () => {
    expect(await check('https://yatra.vercel.app', allowed)).toBe(true);
    expect(await check(undefined, allowed)).toBe(true);
  });
  it('blocks unlisted origins, including lookalikes', async () => {
    expect(await check('https://evil.example', allowed)).toBe(false);
    expect(await check('https://yatra.vercel.app.evil.example', allowed)).toBe(false);
    expect(await check('http://yatra.vercel.app', allowed)).toBe(false);
  });
  it('enables credentials and the CSRF header', () => {
    const o = buildCorsOptions(allowed);
    expect(o.credentials).toBe(true);
    expect(o.allowedHeaders).toContain('X-CSRF-Token');
  });
});
