import type { AnswerSnapshot, TripQuestion } from '../../db/schema/marketplace.js';

export type AppStatus = 'submitted' | 'shortlisted' | 'waitlisted' | 'selected' | 'declined' | 'withdrawn';
export type Decision = 'shortlist' | 'waitlist' | 'decline';

export const APPLICATION_POLICY_VERSION = 'v1';

const DECISION_TARGET: Record<Decision, AppStatus> = {
  shortlist: 'shortlisted',
  waitlist: 'waitlisted',
  decline: 'declined',
};

// Organizer decisions available in Stage 2. "selected" is created by the seat-hold flow (Stage 3).
const ALLOWED: Record<Decision, AppStatus[]> = {
  shortlist: ['submitted', 'waitlisted'],
  waitlist: ['submitted', 'shortlisted'],
  decline: ['submitted', 'shortlisted', 'waitlisted'],
};

export const decisionTarget = (d: Decision): AppStatus => DECISION_TARGET[d];
export const canDecide = (from: AppStatus, d: Decision): boolean => ALLOWED[d].includes(from);

/** Applicants can withdraw until they hold or confirm a seat (handled with cancellations in Stage 3). */
export const canWithdraw = (from: AppStatus): boolean =>
  from === 'submitted' || from === 'shortlisted' || from === 'waitlisted';

/** Trips whose applications an organizer may still review. */
export const REVIEWABLE_TRIP_STATUSES = ['published', 'applications_closed', 'selection'];

export type RawAnswers = Record<string, unknown>;

/**
 * Validates submitted answers against the trip's questions and returns the snapshot to store.
 * Unknown question ids are rejected; labels are copied so later trip edits can't rewrite history.
 */
export function validateAnswers(
  questions: TripQuestion[],
  raw: RawAnswers,
): { snapshot: AnswerSnapshot[]; errors: Record<string, string[]> } {
  const errors: Record<string, string[]> = {};
  const fail = (id: string, m: string) => (errors[`answers.${id}`] ??= []).push(m);
  const known = new Set(questions.map((q) => q.id));
  for (const id of Object.keys(raw)) if (!known.has(id)) fail(id, 'Unknown question');

  const snapshot: AnswerSnapshot[] = [];
  for (const q of questions) {
    const v = raw[q.id];
    const blank = v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
    if (blank) {
      if (q.required) fail(q.id, 'This question is required');
      snapshot.push({ questionId: q.id, label: q.label, answer: null });
      continue;
    }
    if (q.type === 'boolean') {
      if (typeof v !== 'boolean') fail(q.id, 'Must be true or false');
      else snapshot.push({ questionId: q.id, label: q.label, answer: v });
      continue;
    }
    if (typeof v !== 'string') { fail(q.id, 'Must be text'); continue; }
    const text = v.trim();
    if (text.length > 1000) fail(q.id, 'Must be 1000 characters or fewer');
    else if (q.type === 'choice' && !q.options?.includes(text)) fail(q.id, 'Choose one of the listed options');
    else snapshot.push({ questionId: q.id, label: q.label, answer: text });
  }
  return { snapshot, errors };
}
