export type FactorResult = 'match' | 'partial' | 'mismatch' | 'unknown';
export interface Factor { factor: string; result: FactorResult; reason: string }

export interface TripFacts {
  priceMinor: number; // paise
  interests: string[];
  pace: string;
  accommodation: string;
  departureCity: string;
}
/** Subset of the traveller's saved preferences, as copied into the application snapshot. */
export interface TravellerFacts {
  budgetMinInr?: number | null;
  budgetMaxInr?: number | null;
  interests?: string[] | null;
  pace?: string | null;
  accommodation?: string | null;
  homeCity?: string | null;
  languages?: string[] | null;
  experience?: string | null;
}

const PACES = ['relaxed', 'moderate', 'fast'];
const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/**
 * Explainable, advisory compatibility. It never decides selection and never looks at
 * accessibility information (voluntary and restricted: not a scoring factor).
 * Factors the trip or traveller has no data for are 'unknown', never a mismatch.
 */
export function evaluateCompatibility(trip: TripFacts, t: TravellerFacts): Factor[] {
  const out: Factor[] = [];
  const price = Math.round(trip.priceMinor / 100);

  // 1. Budget
  if (t.budgetMinInr == null && t.budgetMaxInr == null) {
    out.push({ factor: 'budget', result: 'unknown', reason: 'Traveller has not set a budget' });
  } else {
    const max = t.budgetMaxInr ?? Infinity;
    const min = t.budgetMinInr ?? 0;
    if (price <= max && price >= min) out.push({ factor: 'budget', result: 'match', reason: `Price ₹${price} is within the traveller's budget` });
    else if (price < min) out.push({ factor: 'budget', result: 'match', reason: `Price ₹${price} is below the traveller's usual range` });
    else if (price <= max * 1.15) out.push({ factor: 'budget', result: 'partial', reason: `Price ₹${price} is slightly above the traveller's budget` });
    else out.push({ factor: 'budget', result: 'mismatch', reason: `Price ₹${price} is well above the traveller's budget` });
  }

  // 2. Interests
  const ti = new Set((t.interests ?? []).map(norm));
  if (!ti.size || !trip.interests.length) {
    out.push({ factor: 'interests', result: 'unknown', reason: 'Interests not provided on one side' });
  } else {
    const shared = trip.interests.filter((i) => ti.has(norm(i)));
    const ratio = shared.length / trip.interests.length;
    out.push({
      factor: 'interests',
      result: ratio >= 0.5 ? 'match' : shared.length ? 'partial' : 'mismatch',
      reason: shared.length ? `Shares ${shared.join(', ')}` : 'No shared interests',
    });
  }

  // 3. Pace (adjacent paces are a partial match)
  if (!t.pace) out.push({ factor: 'pace', result: 'unknown', reason: 'Traveller has no preferred pace' });
  else {
    const d = Math.abs(PACES.indexOf(t.pace) - PACES.indexOf(trip.pace));
    out.push({
      factor: 'pace',
      result: d === 0 ? 'match' : d === 1 ? 'partial' : 'mismatch',
      reason: d === 0 ? `Both prefer a ${trip.pace} pace` : `Traveller prefers ${t.pace}; trip is ${trip.pace}`,
    });
  }

  // 4. Accommodation
  if (!t.accommodation) out.push({ factor: 'accommodation', result: 'unknown', reason: 'No accommodation preference' });
  else out.push({
    factor: 'accommodation',
    result: t.accommodation === trip.accommodation ? 'match' : 'mismatch',
    reason: t.accommodation === trip.accommodation ? 'Preferred accommodation type' : `Prefers ${t.accommodation}; trip uses ${trip.accommodation}`,
  });

  // 5. Language: trips do not record a language yet.
  out.push({ factor: 'language', result: 'unknown', reason: 'Trip language is not specified yet' });

  // 6. Departure city
  if (!t.homeCity) out.push({ factor: 'departure', result: 'unknown', reason: 'Traveller home city not set' });
  else {
    const same = norm(t.homeCity) === norm(trip.departureCity);
    out.push({
      factor: 'departure',
      result: same ? 'match' : 'partial',
      reason: same ? `Departs from ${trip.departureCity}` : `Lives in ${t.homeCity}; trip departs from ${trip.departureCity}`,
    });
  }

  // 7. Experience: trips do not record difficulty yet.
  out.push({ factor: 'experience', result: 'unknown', reason: 'Trip difficulty is not specified yet' });

  // 8. Accessibility is intentionally never scored; it is handled by organizer/traveller conversation.
  return out;
}

export function summarize(factors: Factor[]): { match: number; partial: number; mismatch: number; unknown: number } {
  const s = { match: 0, partial: 0, mismatch: 0, unknown: 0 };
  for (const f of factors) s[f.result]++;
  return s;
}
