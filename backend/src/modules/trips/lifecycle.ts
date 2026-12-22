export const TRIP_STATUSES = [
  'draft', 'pending_approval', 'published', 'applications_closed',
  'selection', 'confirmed', 'in_progress', 'completed', 'cancelled',
] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];
export type Actor = 'owner' | 'admin' | 'system';

interface Transition { from: TripStatus; to: TripStatus; actors: Actor[] }

const CANCELLABLE: TripStatus[] = [
  'published', 'applications_closed', 'selection', 'confirmed', 'in_progress',
];

// Single source of truth for the state machine described in the Architecture doc (3.2).
export const TRANSITIONS: Transition[] = [
  { from: 'draft', to: 'pending_approval', actors: ['owner'] },
  { from: 'pending_approval', to: 'published', actors: ['admin'] },
  { from: 'pending_approval', to: 'draft', actors: ['admin', 'owner'] }, // rejected / withdrawn
  { from: 'published', to: 'applications_closed', actors: ['owner', 'admin', 'system'] },
  { from: 'applications_closed', to: 'selection', actors: ['owner', 'system'] },
  { from: 'selection', to: 'confirmed', actors: ['owner', 'system'] },
  { from: 'confirmed', to: 'in_progress', actors: ['system'] },
  { from: 'in_progress', to: 'completed', actors: ['system', 'admin'] },
  ...CANCELLABLE.map((from): Transition => ({ from, to: 'cancelled', actors: ['owner', 'admin'] })),
  { from: 'draft', to: 'cancelled', actors: ['owner', 'admin'] },
];

export function canTransition(from: TripStatus, to: TripStatus, actor: Actor): boolean {
  return TRANSITIONS.some((t) => t.from === from && t.to === to && t.actors.includes(actor));
}

/** Statuses visible in public discovery / detail pages. */
export const PUBLIC_STATUSES: TripStatus[] = ['published'];
/** Trips an organizer may edit freely. */
export const EDITABLE_STATUSES: TripStatus[] = ['draft'];
