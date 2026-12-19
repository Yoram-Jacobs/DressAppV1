/**
 * Shared pure Outfit Store Core for DressApp Web and Mobile (ADR-0030).
 * Zero DOM, React, or React Native dependencies.
 */

export const OUTFIT_FRESH_MS = 5 * 60 * 1000;
export const OUTFIT_MIN_INC_SYNC_MS = 30 * 1000;

/**
 * Return true if the cached outfit store snapshot is still fresh.
 * @param {number} lastSync
 * @param {number} [now]
 * @param {number} [freshMs]
 * @returns {boolean}
 */
export function isOutfitStoreFresh(lastSync, now = Date.now(), freshMs = OUTFIT_FRESH_MS) {
  if (!lastSync || lastSync <= 0) return false;
  return now - lastSync < freshMs;
}

/**
 * Sort outfits descending by `created_at` (falling back to `date`).
 * @param {Array<Record<string, any>>} items
 * @returns {Array<Record<string, any>>}
 */
export function sortOutfitsDesc(items) {
  return [...(Array.isArray(items) ? items : [])].sort((a, b) => {
    const ax = String(a?.created_at || a?.date || '');
    const bx = String(b?.created_at || b?.date || '');
    return ax < bx ? 1 : ax > bx ? -1 : 0;
  });
}

/**
 * Optimistically insert or replace an outfit by `id`.
 * @param {Array<Record<string, any>>} items
 * @param {Record<string, any>} outfit
 * @returns {Array<Record<string, any>>}
 */
export function upsertOutfitItem(items, outfit) {
  const list = Array.isArray(items) ? items : [];
  if (!outfit || !outfit.id) return list;
  const idx = list.findIndex((x) => x?.id === outfit.id);
  if (idx === -1) return sortOutfitsDesc([outfit, ...list]);
  const next = list.slice();
  next[idx] = { ...next[idx], ...outfit };
  return next;
}

/**
 * Optimistically remove an outfit by `id`.
 * @param {Array<Record<string, any>>} items
 * @param {string} outfitId
 * @returns {Array<Record<string, any>>}
 */
export function removeOutfitItem(items, outfitId) {
  if (!Array.isArray(items) || !outfitId) return Array.isArray(items) ? items : [];
  return items.filter((x) => x?.id !== outfitId);
}

/**
 * Merge incremental outfit updates and deletions into an existing snapshot.
 * @param {Array<Record<string, any>>} existing
 * @param {Array<Record<string, any>>} [incoming]
 * @param {Array<string>} [deletedIds]
 * @returns {Array<Record<string, any>>}
 */
export function mergeIncrementalOutfits(existing, incoming = [], deletedIds = []) {
  const byId = new Map();
  for (const it of Array.isArray(existing) ? existing : []) {
    if (it && it.id) byId.set(it.id, it);
  }
  for (const id of Array.isArray(deletedIds) ? deletedIds : []) {
    byId.delete(id);
  }
  for (const it of Array.isArray(incoming) ? incoming : []) {
    if (it && it.id) {
      byId.set(it.id, { ...(byId.get(it.id) || {}), ...it });
    }
  }
  return sortOutfitsDesc(Array.from(byId.values()));
}
