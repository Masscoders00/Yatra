import { describe, expect, it } from 'vitest';
import { backoffMs, sanitizeError } from './outbox.js';

describe('outbox helpers', () => {
  it('backs off exponentially with bounded jitter', () => {
    expect(backoffMs(1, () => 0)).toBe(60_000);
    expect(backoffMs(3, () => 0)).toBe(240_000);
    expect(backoffMs(2, () => 1)).toBe(144_000);
  });
  it('strips email addresses and newlines from provider errors', () => {
    expect(sanitizeError(new Error('550 rejected\nuser@example.com unknown'))).toBe('550 rejected <email> unknown');
    expect(sanitizeError('x'.repeat(1000)).length).toBe(300);
  });
});
