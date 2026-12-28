import { describe, expect, it } from 'vitest';
import { canMoveIncident, chatWritable, createLimiter, reviewsOpen } from './rules.js';
import { firstName } from './access.js';

describe('trip execution rules', () => {
  it('never reopens a closed incident but can reopen a resolved one', () => {
    expect(canMoveIncident('closed', 'in_review')).toBe(false);
    expect(canMoveIncident('resolved', 'in_review')).toBe(true);
    expect(canMoveIncident('open', 'escalated')).toBe(true);
  });
  it('opens reviews only for completed trips, for 30 days', () => {
    const trip = { status: 'completed', endDate: '2026-01-10' };
    expect(reviewsOpen(trip, new Date('2026-01-12T00:00:00Z'))).toBe(true);
    expect(reviewsOpen(trip, new Date('2026-03-01T00:00:00Z'))).toBe(false);
    expect(reviewsOpen({ ...trip, status: 'in_progress' }, new Date('2026-01-12T00:00:00Z'))).toBe(false);
  });
  it('closes chat for cancelled and completed trips', () => {
    expect(['confirmed', 'in_progress', 'cancelled', 'completed'].map(chatWritable)).toEqual([true, true, false, false]);
  });
  it('limits per key and recovers after the window', () => {
    let t = 0;
    const allow = createLimiter(2, 1000, () => t);
    expect([allow('a'), allow('a'), allow('a'), allow('b')]).toEqual([true, true, false, true]);
    t = 1001;
    expect(allow('a')).toBe(true);
  });
  it('shares only first names', () => expect(firstName('  Asha Rao ')).toBe('Asha'));
});
