/**
 * Shared pure Closet Store Core for DressApp Web and Mobile (ADR-0027).
 *
 * Preserves ADR-0004 (`closetRepository` on Mobile) while centralizing SWR
 * freshness constants, descending sort, optimistic CRUD reducers, incremental
 * sync merging, and wardrobe slot-summary calculation with zero DOM/RN deps.
 */

export const CLOSET_FRESH_MS = 5 * 60 * 1000;
export const CLOSET_MIN_INC_SYNC_MS = 30 * 1000;

/**
 * Return true when cached closet state is still within the freshness window.
 * @param {number} lastSync
 * @param {number} [now]
 * @param {number} [freshMs]
 * @returns {boolean}
 */
export function isClosetStoreFresh(lastSync, now = Date.now(), freshMs = CLOSET_FRESH_MS) {
  if (!lastSync || lastSync <= 0) return false;
  return now - lastSync < freshMs;
}

/**
 * Sort closet items by `created_at` descending without mutating input.
 * @param {Array<Record<string, any>>} items
 * @returns {Array<Record<string, any>>}
 */
export function sortClosetItemsDesc(items) {
  return [...(Array.isArray(items) ? items : [])].sort((a, b) => {
    const ta = String(a?.created_at || '');
    const tb = String(b?.created_at || '');
    if (ta === tb) return 0;
    return ta < tb ? 1 : -1;
  });
}

/**
 * Optimistically insert or replace a closet item by `id`.
 * @param {Array<Record<string, any>>} items
 * @param {Record<string, any>} item
 * @returns {Array<Record<string, any>>}
 */
export function upsertClosetItem(items, item) {
  const list = Array.isArray(items) ? items : [];
  if (!item || !item.id) return list;
  const idx = list.findIndex((x) => x?.id === item.id);
  if (idx === -1) {
    return sortClosetItemsDesc([item, ...list]);
  }
  const next = list.slice();
  next[idx] = { ...next[idx], ...item };
  return next;
}

/**
 * Optimistically remove a single closet item by `id`.
 * @param {Array<Record<string, any>>} items
 * @param {string} itemId
 * @returns {Array<Record<string, any>>}
 */
export function removeClosetItem(items, itemId) {
  if (!Array.isArray(items) || !itemId) return Array.isArray(items) ? items : [];
  return items.filter((x) => x?.id !== itemId);
}

/**
 * Optimistically remove multiple closet items by `id`.
 * @param {Array<Record<string, any>>} items
 * @param {Array<string>} itemIds
 * @returns {Array<Record<string, any>>}
 */
export function removeClosetItems(items, itemIds) {
  if (!Array.isArray(items) || !Array.isArray(itemIds) || itemIds.length === 0) {
    return Array.isArray(items) ? items : [];
  }
  const drop = new Set(itemIds.filter(Boolean));
  return items.filter((x) => !drop.has(x?.id));
}

/**
 * Merge incremental sync additions/updates and deletions into an existing snapshot.
 * @param {Array<Record<string, any>>} existing
 * @param {Array<Record<string, any>>} [incoming]
 * @param {Array<string>} [deletedIds]
 * @returns {Array<Record<string, any>>}
 */
export function mergeIncrementalClosetItems(existing, incoming = [], deletedIds = []) {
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
  return sortClosetItemsDesc(Array.from(byId.values()));
}

/**
 * Compute lightweight category slot counts for Wardrobe summary widgets.
 * @param {Array<Record<string, any>>} items
 * @returns {{ total: number, byCategory: Record<string, number> }}
 */
export function computeClosetSlotSummary(items) {
  const list = Array.isArray(items) ? items : [];
  const byCategory = {};
  for (const it of list) {
    const cat = String(it?.category || 'Other').trim() || 'Other';
    byCategory[cat] = (byCategory[cat] || 0) + 1;
  }
  return { total: list.length, byCategory };
}
