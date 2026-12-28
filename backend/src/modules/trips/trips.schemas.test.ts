import { describe, expect, it } from 'vitest';
import { createTripSchema, discoverySchema, submitIssues, updateTripSchema } from './trips.schemas.js';

const valid = {
  title: 'Weekend in Rishikesh', summary: 'Rafting and yoga by the Ganges',
  description: 'Two days of rafting, yoga and campfires together.', category: 'Adventure',
  interests: ['Rafting', 'rafting'], pace: 'moderate', accommodation: 'camping',
  destinationName: 'Rishikesh', destinationState: 'Uttarakhand', lat: 30.0869, lng: 78.2676,
  departureCity: 'Delhi', startDate: '2030-03-01', endDate: '2030-03-03',
  applicationDeadline: '2030-02-20T12:00:00+05:30', priceMinor: 650000,
  inclusions: 'Stay, meals', exclusions: 'Travel to Delhi', minGroupSize: 6, maxGroupSize: 12,
};

describe('createTripSchema', () => {
  it('accepts a valid trip and normalizes tags', () => {
    const r = createTripSchema.parse(valid);
    expect(r.category).toBe('adventure');
    expect(r.interests).toEqual(['rafting']);
  });
  it('rejects inconsistent dates and group sizes', () => {
    const r = createTripSchema.safeParse({ ...valid, endDate: '2030-02-28', maxGroupSize: 3 });
    expect(r.success).toBe(false);
  });
  it('rejects a deadline after the start date', () => {
    expect(createTripSchema.safeParse({ ...valid, applicationDeadline: '2030-03-02T00:00:00Z' }).success).toBe(false);
  });
});

describe('submitIssues', () => {
  it('flags past dates', () => {
    expect(submitIssues({ startDate: '2020-01-01', applicationDeadline: new Date('2019-12-01') })).toHaveLength(2);
    expect(submitIssues({ startDate: '2999-01-01', applicationDeadline: new Date('2998-12-01') })).toHaveLength(0);
  });
});

describe('discoverySchema', () => {
  it('applies defaults and parses csv interests', () => {
    const q = discoverySchema.parse({ interests: 'Trek, Yoga' });
    expect(q.interests).toEqual(['trek', 'yoga']);
    expect(q.page).toBe(1);
    expect(q.pageSize).toBe(12);
  });
  it('requires geo params together', () => {
    expect(discoverySchema.safeParse({ lat: '28.6' }).success).toBe(false);
    expect(discoverySchema.safeParse({ lat: '28.6', lng: '77.2', radiusKm: '200', sort: 'distance' }).success).toBe(true);
  });
});

describe('updateTripSchema', () => {
  it('leaves out fields that were not sent, so an edit cannot erase them', () => {
    expect(updateTripSchema.parse({ title: 'New title' })).toEqual({ title: 'New title' });
  });
});
