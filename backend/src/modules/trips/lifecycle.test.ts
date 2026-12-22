import { describe, expect, it } from 'vitest';
import { canTransition } from './lifecycle.js';

describe('trip lifecycle', () => {
  it('lets only the owner submit a draft', () => {
    expect(canTransition('draft', 'pending_approval', 'owner')).toBe(true);
    expect(canTransition('draft', 'pending_approval', 'admin')).toBe(false);
  });
  it('lets only admins publish', () => {
    expect(canTransition('pending_approval', 'published', 'admin')).toBe(true);
    expect(canTransition('pending_approval', 'published', 'owner')).toBe(false);
  });
  it('blocks skipping states', () => {
    expect(canTransition('draft', 'published', 'admin')).toBe(false);
    expect(canTransition('published', 'completed', 'system')).toBe(false);
  });
  it('allows cancelling active trips but never completed ones', () => {
    expect(canTransition('confirmed', 'cancelled', 'owner')).toBe(true);
    expect(canTransition('completed', 'cancelled', 'admin')).toBe(false);
    expect(canTransition('cancelled', 'published', 'admin')).toBe(false);
  });
});
