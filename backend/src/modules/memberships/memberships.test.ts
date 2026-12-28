import { expect, it } from 'vitest';
import { newExpiry, rank } from './memberships.js';

it('orders plans and extends an early renewal from its end date', () => {
  expect(rank('free')).toBeLessThan(rank('explorer'));
  expect(rank('explorer')).toBeLessThan(rank('voyager'));
  const now = new Date('2027-01-01T00:00:00Z');
  const current = { tier: 'explorer' as const, expiresAt: new Date('2027-02-01T00:00:00Z') };
  expect(newExpiry(undefined, 'explorer', now).toISOString()).toBe('2028-01-01T00:00:00.000Z');
  expect(newExpiry(current, 'explorer', now).toISOString()).toBe('2028-02-01T00:00:00.000Z');
  expect(newExpiry(current, 'voyager', now).toISOString()).toBe('2028-01-01T00:00:00.000Z');
});
