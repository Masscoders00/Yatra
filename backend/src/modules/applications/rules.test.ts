import { describe, expect, it } from 'vitest';
import { canDecide, canWithdraw, validateAnswers } from './rules.js';
import type { TripQuestion } from '../../db/schema/marketplace.js';

const qs: TripQuestion[] = [
  { id: 'why', label: 'Why this trip?', type: 'text', required: true },
  { id: 'diet', label: 'Diet', type: 'choice', required: false, options: ['veg', 'non-veg'] },
  { id: 'fit', label: 'Comfortable with 6h treks?', type: 'boolean', required: true },
];

describe('validateAnswers', () => {
  it('accepts valid answers and snapshots labels', () => {
    const r = validateAnswers(qs, { why: ' love hills ', diet: 'veg', fit: true });
    expect(r.errors).toEqual({});
    expect(r.snapshot).toEqual([
      { questionId: 'why', label: 'Why this trip?', answer: 'love hills' },
      { questionId: 'diet', label: 'Diet', answer: 'veg' },
      { questionId: 'fit', label: 'Comfortable with 6h treks?', answer: true },
    ]);
  });
  it('flags missing required, bad choice, wrong type and unknown ids', () => {
    const r = validateAnswers(qs, { diet: 'vegan', fit: 'yes', extra: 'x' });
    expect(Object.keys(r.errors).sort()).toEqual(['answers.diet', 'answers.extra', 'answers.fit', 'answers.why']);
  });
  it('allows blank optional questions', () => {
    const r = validateAnswers(qs, { why: 'ok', fit: false });
    expect(r.errors).toEqual({});
    expect(r.snapshot[1]?.answer).toBeNull();
  });
});

describe('decisions', () => {
  it('allows sensible moves only', () => {
    expect(canDecide('submitted', 'shortlist')).toBe(true);
    expect(canDecide('declined', 'shortlist')).toBe(false);
    expect(canDecide('shortlisted', 'shortlist')).toBe(false);
    expect(canDecide('selected', 'decline')).toBe(false);
    expect(canDecide('withdrawn', 'decline')).toBe(false);
  });
  it('allows withdrawing only before selection', () => {
    expect(canWithdraw('waitlisted')).toBe(true);
    expect(canWithdraw('selected')).toBe(false);
    expect(canWithdraw('declined')).toBe(false);
  });
});
