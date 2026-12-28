export type IncidentStatus = 'open' | 'in_review' | 'escalated' | 'resolved' | 'closed';

const NEXT: Record<IncidentStatus, IncidentStatus[]> = {
  open: ['in_review', 'escalated', 'resolved', 'closed'],
  in_review: ['escalated', 'resolved', 'closed'],
  escalated: ['in_review', 'resolved', 'closed'],
  resolved: ['in_review', 'closed'], // a resolved case can be reopened
  closed: [],
};
export const canMoveIncident = (from: IncidentStatus, to: IncidentStatus): boolean => NEXT[from].includes(to);

export const REVIEW_WINDOW_DAYS = 30;

/** Reviews open when the trip is completed and close 30 days after its end date. */
export function reviewsOpen(trip: { status: string; endDate: string }, now = new Date()): boolean {
  const closes = new Date(`${trip.endDate}T23:59:59Z`).getTime() + REVIEW_WINDOW_DAYS * 86_400_000;
  return trip.status === 'completed' && now.getTime() <= closes;
}

export const chatWritable = (tripStatus: string): boolean => tripStatus !== 'cancelled' && tripStatus !== 'completed';

/** Sliding-window limiter, in memory: per process, which is enough to stop chat flooding. */
export function createLimiter(max: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    const t = now();
    const recent = (hits.get(key) ?? []).filter((h) => h > t - windowMs);
    if (recent.length >= max) { hits.set(key, recent); return false; }
    recent.push(t);
    hits.set(key, recent);
    if (hits.size > 5000) for (const [k, v] of hits) if (v.every((h) => h <= t - windowMs)) hits.delete(k);
    return true;
  };
}
