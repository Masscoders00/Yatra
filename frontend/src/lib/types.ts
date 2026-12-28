export const PACES = ['relaxed', 'moderate', 'fast'] as const;
export const ACCOMMODATIONS = ['hostel', 'budget_hotel', 'comfort_hotel', 'homestay', 'camping'] as const;
export const EXPERIENCES = ['beginner', 'intermediate', 'experienced'] as const;

import type { Tier } from './membership';

export interface Trip {
  id: string;
  status: string;
  title: string;
  summary: string;
  description?: string;
  category: string;
  interests: string[];
  pace: (typeof PACES)[number];
  accommodation: (typeof ACCOMMODATIONS)[number];
  destination: { name: string; state: string; country: string; lat: number; lng: number };
  departureCity: string;
  startDate: string;
  endDate: string;
  timezone: string;
  applicationDeadline: string;
  applicationsOpen: boolean;
  price: { amountMinor: number; currency: string };
  minTier: Tier;
  spotsLeft?: number;
  photoUrl?: string | null;
  rating?: number | null;
  ratingCount?: number;
  questions?: Question[];
  inclusions?: string;
  exclusions?: string;
  groupSize: { min: number; max: number };
  organizer: { displayName: string | null };
  distanceKm?: number;
  isOwner?: boolean;
  history?: { id: string; fromStatus: string | null; toStatus: string; note: string | null; createdAt: string }[];
}

export interface Preferences {
  homeCity: string | null;
  homeState: string | null;
  budgetMinInr: number | null;
  budgetMaxInr: number | null;
  pace: Trip['pace'] | null;
  accommodation: Trip['accommodation'] | null;
  experience: (typeof EXPERIENCES)[number] | null;
  interests: string[];
  languages: string[];
}

export const formatMoney = (amountMinor: number, currency: string, locale = 'en-IN') =>
  new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(amountMinor / 100);

export interface Question { id: string; label: string; type: 'text' | 'choice' | 'boolean'; required: boolean; options?: string[] }
export type AnswerValue = string | boolean | null;
