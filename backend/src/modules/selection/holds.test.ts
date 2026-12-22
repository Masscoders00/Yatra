import { describe, expect, it } from 'vitest';
import { HOLD_MINUTES, assertConfirmable, holdExpiry, seatsAvailable } from './holds.js';

describe('holds', () => {
  it('computes free seats and never goes negative', () => {
    expect(seatsAvailable(10, 6, 3)).toBe(1);
    expect(seatsAvailable(10, 8, 5)).toBe(0);
  });
  it('holds last 30 minutes', () => {
    const now = new Date('2026-01-01T10:00:00Z');
    expect(holdExpiry(now).getTime() - now.getTime()).toBe(HOLD_MINUTES * 60_000);
    expect(HOLD_MINUTES).toBe(30);
  });
  it('rejects confirming an expired hold even if the status is still "held"', () => {
    const now = new Date('2026-01-01T10:00:00Z');
    expect(() => assertConfirmable({ status: 'held', holdExpiresAt: new Date('2026-01-01T09:59:59Z') }, now)).toThrow(/expired/);
    expect(() => assertConfirmable({ status: 'held', holdExpiresAt: new Date('2026-01-01T10:10:00Z') }, now)).not.toThrow();
    expect(() => assertConfirmable({ status: 'confirmed', holdExpiresAt: now }, now)).toThrow(/already/);
  });
});
