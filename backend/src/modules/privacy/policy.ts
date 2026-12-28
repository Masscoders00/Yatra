/**
 * Version of the published Terms and Privacy pages. Change it whenever the text changes in a way
 * users must agree to again; everyone is then asked to accept the new version.
 */
export const POLICY_VERSION = '2026-12-28';
export const EXPORT_TTL_DAYS = 7;
export const DELETION_GRACE_DAYS = 7;
export const RESET_TTL_MINUTES = 30;
export const days = (n: number): number => n * 86_400_000;
