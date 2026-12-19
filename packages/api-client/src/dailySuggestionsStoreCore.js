/**
 * Pure, zero-DOM/RN helpers for Daily Suggestions store caching and access (ADR-0038).
 */

export const DAILY_SUGGESTIONS_FRESH_MS = 15 * 60 * 1000;

/**
 * Matches backend check_scheduler_access logic: all authenticated users
 * (including free tier) are permitted to access daily outfit suggestions.
 * @param {Record<string, any> | null | undefined} user
 * @returns {boolean}
 */
export function hasDailyProposalAccess(user) {
  return Boolean(user && typeof user === 'object' && Object.keys(user).length > 0);
}

/**
 * Return true if the cached daily suggestions snapshot is still within `freshMs`.
 * @param {number | null | undefined} lastSync
 * @param {number} [now]
 * @param {number} [freshMs]
 * @returns {boolean}
 */
export function isDailySuggestionsFresh(lastSync, now = Date.now(), freshMs = DAILY_SUGGESTIONS_FRESH_MS) {
  return Boolean(lastSync && now - lastSync < freshMs);
}

/**
 * Normalize a daily proposal API payload into an array of proposals.
 * @param {Record<string, any> | null | undefined} dailyProposal
 * @returns {any[]}
 */
export function extractProposalList(dailyProposal) {
  if (!dailyProposal) return [];
  if (Array.isArray(dailyProposal.all_proposals) && dailyProposal.all_proposals.length > 0) {
    return dailyProposal.all_proposals;
  }
  return [dailyProposal];
}
