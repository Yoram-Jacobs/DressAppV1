/**
 * Pure, zero-DOM/RN helpers for Admin console store state and freshness (ADR-0042).
 */

export const ADMIN_CACHE_LIFETIME_MS = 5 * 60 * 1000;

/**
 * Create a fresh initial state object shared by Web and Mobile adminStore adapters.
 */
export function createInitialAdminState() {
  return {
    overview: null,
    providersSummary: null,
    llmUsage: null,
    trends: null,
    users: null,
    usersQuery: '',
    usersTotal: 0,
    listings: null,
    listingsStatus: '',
    transactions: null,
    transactionsStatus: '',
    system: null,
    campaigns: null,
    campaignsStatus: 'pending_approval',

    // timestamps
    lastOverviewSync: 0,
    lastProvidersSync: 0,
    lastTrendsSync: 0,
    lastUsersSync: 0,
    lastListingsSync: 0,
    lastTransactionsSync: 0,
    lastSystemSync: 0,
    lastCampaignsSync: 0,

    // loading states
    loadingOverview: false,
    loadingProviders: false,
    loadingTrends: false,
    loadingUsers: false,
    loadingListings: false,
    loadingTransactions: false,
    loadingSystem: false,
    loadingCampaigns: false,
  };
}

/**
 * Return true if an admin slice already has data and is still within `cacheLifetimeMs`.
 * @param {unknown} hasData
 * @param {number | null | undefined} lastSync
 * @param {number} [now]
 * @param {number} [cacheLifetimeMs]
 * @returns {boolean}
 */
export function isAdminSliceFresh(
  hasData,
  lastSync,
  now = Date.now(),
  cacheLifetimeMs = ADMIN_CACHE_LIFETIME_MS
) {
  return Boolean(hasData && lastSync && now - lastSync < cacheLifetimeMs);
}
