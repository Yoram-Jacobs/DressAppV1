/**
 * Shared pure Marketplace Store Core for DressApp Web and Mobile (ADR-0030).
 * Zero DOM, React, or React Native dependencies.
 */

export const MARKETPLACE_BROWSE_STALE_MS = 90 * 1000;
export const MARKETPLACE_MINE_STALE_MS = 60 * 1000;
export const MARKETPLACE_TX_STALE_MS = 60 * 1000;

export const DEFAULT_BROWSE_FILTERS = Object.freeze({});

/**
 * Produce a stable canonical cache key from a browse filter object.
 * @param {Record<string, any> | null | undefined} filters
 * @returns {string}
 */
export function normalizeBrowseFilterKey(filters) {
  if (!filters || typeof filters !== 'object') return '{}';
  const sorted = Object.keys(filters)
    .filter((k) => filters[k] !== undefined && filters[k] !== null && filters[k] !== '')
    .sort()
    .reduce((acc, k) => {
      acc[k] = filters[k];
      return acc;
    }, {});
  return JSON.stringify(sorted);
}

/**
 * Return true if a marketplace cache slot is still fresh.
 * @param {number} lastSync
 * @param {number} [staleAfterMs]
 * @param {number} [now]
 * @returns {boolean}
 */
export function isMarketplaceSlotFresh(lastSync, staleAfterMs = MARKETPLACE_BROWSE_STALE_MS, now = Date.now()) {
  if (!lastSync || lastSync <= 0) return false;
  return now - lastSync < staleAfterMs;
}

/**
 * Optimistically insert or replace a listing item by `id`.
 * @param {Array<Record<string, any>>} items
 * @param {Record<string, any>} item
 * @returns {Array<Record<string, any>>}
 */
export function upsertListingItem(items, item) {
  const list = Array.isArray(items) ? items : [];
  if (!item || !item.id) return list;
  const idx = list.findIndex((x) => x?.id === item.id);
  if (idx === -1) return [item, ...list];
  const next = list.slice();
  next[idx] = { ...next[idx], ...item };
  return next;
}

/**
 * Optimistically remove a listing item by `id`.
 * @param {Array<Record<string, any>>} items
 * @param {string} id
 * @returns {Array<Record<string, any>>}
 */
export function removeListingItem(items, id) {
  if (!Array.isArray(items) || !id) return Array.isArray(items) ? items : [];
  return items.filter((x) => x?.id !== id);
}

/**
 * Return only active listings for public browse grids.
 * @param {Array<Record<string, any>>} items
 * @returns {Array<Record<string, any>>}
 */
export function filterActiveListings(items) {
  return (Array.isArray(items) ? items : []).filter((x) => x && (!x.status || x.status === 'active'));
}
