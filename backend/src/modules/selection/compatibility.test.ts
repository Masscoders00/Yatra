import { describe, expect, it } from 'vitest';
import { evaluateCompatibility, summarize } from './compatibility.js';

const trip = { priceMinor: 1500000, interests: ['trekking', 'photography'], pace: 'moderate', accommodation: 'homestay', departureCity: 'Delhi' };
const get = (f: ReturnType<typeof evaluateCompatibility>, n: string) => f.find((x) => x.factor === n)!.result;

describe('evaluateCompatibility', () => {
  it('matches a well-aligned traveller', () => {
    const f = evaluateCompatibility(trip, { budgetMinInr: 10000, budgetMaxInr: 20000, interests: ['Trekking'], pace: 'moderate', accommodation: 'homestay', homeCity: 'delhi' });
    expect(['budget', 'interests', 'pace', 'accommodation', 'departure'].map((n) => get(f, n))).toEqual(Array(5).fill('match'));
  });
  it('flags mismatches with reasons', () => {
    const f = evaluateCompatibility(trip, { budgetMaxInr: 8000, interests: ['food'], pace: 'relaxed', accommodation: 'hostel', homeCity: 'Pune' });
    expect(get(f, 'budget')).toBe('mismatch');
    expect(get(f, 'interests')).toBe('mismatch');
    expect(get(f, 'pace')).toBe('partial');
    expect(get(f, 'accommodation')).toBe('mismatch');
    expect(get(f, 'departure')).toBe('partial');
  });
  it('treats missing data as unknown, not a mismatch', () => {
    const f = evaluateCompatibility(trip, {});
    expect(summarize(f).mismatch).toBe(0);
    expect(get(f, 'budget')).toBe('unknown');
  });
  it('never includes an accessibility factor', () => {
    expect(evaluateCompatibility(trip, {}).some((x) => /access/i.test(x.factor))).toBe(false);
  });
  it('a slightly-over budget is partial', () => {
    expect(get(evaluateCompatibility(trip, { budgetMaxInr: 14000 }), 'budget')).toBe('partial');
  });
});
