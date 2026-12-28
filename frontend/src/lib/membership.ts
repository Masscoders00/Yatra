export const TIERS = ['free', 'explorer', 'voyager'] as const;
export type Tier = (typeof TIERS)[number];
/** Yearly fee in rupees. Keep in step with FEES in backend/src/modules/memberships/memberships.ts. */
export const YEARLY_FEE: Record<Tier, number> = { free: 0, explorer: 1000, voyager: 2000 };
export const covers = (plan: Tier, needed: Tier) => TIERS.indexOf(plan) >= TIERS.indexOf(needed);
export const rupees = (n: number, hindi: boolean) => new Intl.NumberFormat(hindi ? 'hi-IN' : 'en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
