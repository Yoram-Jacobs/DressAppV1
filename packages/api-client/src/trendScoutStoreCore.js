/**
 * Pure, zero-DOM/RN helpers for Trend Scout store caching and deduplication (ADR-0038).
 */
import { toCountryCode } from './countries.js';

export const TREND_SCOUT_FRESH_MS = 15 * 60 * 1000;
export const TREND_SCOUT_ERROR_COOLDOWN_MS = 15 * 1000;

/**
 * Normalize a language tag to its base lowercase code (e.g. 'en-US' -> 'en').
 * @param {string | null | undefined} language
 * @returns {string}
 */
function normalizeLang(language) {
  return (language || 'en').toString().split('-')[0].toLowerCase();
}

/**
 * Normalize a country value to an uppercase ISO-2 code when non-empty.
 * @param {string | null | undefined} country
 * @returns {string}
 */
function normalizeCountry(country) {
  if (!country) return '';
  return toCountryCode(country) || country.toString().toUpperCase();
}

/**
 * Build canonical Trend Scout cache key: `<lang>:<ISO2>:<gender>`.
 * @param {string | null | undefined} language
 * @param {string | null | undefined} country
 * @param {string | null | undefined} gender
 * @returns {string}
 */
export function buildTrendCacheKey(language, country, gender) {
  const lang = normalizeLang(language);
  const ctry = normalizeCountry(country);
  const gen = (gender || 'all').toString().toLowerCase();
  return `${lang}:${ctry}:${gen}`;
}

/**
 * Return true if a cached Trend Scout entry is still fresh for `todayIso`.
 * @param {{ lastSync?: number, lastFetch?: number, lastDate?: string, cachedDate?: string } | null | undefined} entry
 * @param {string} todayIso
 * @param {number} [now]
 * @param {number} [freshMs]
 * @returns {boolean}
 */
export function isTrendCacheFresh(entry, todayIso, now = Date.now(), freshMs = TREND_SCOUT_FRESH_MS) {
  if (!entry) return false;
  const entryDate = entry.lastDate ?? entry.cachedDate;
  const entryTs = entry.lastSync ?? entry.lastFetch ?? 0;
  if (!entryDate || entryDate !== todayIso) return false;
  return entryTs > 0 && now - entryTs < freshMs;
}

/**
 * Merge and deduplicate cached Trend Scout cards matching `language` and `country`,
 * backfilling missing `card.gender` from the cache entry when non-'all'.
 * @param {Iterable<[string, { cards?: any[], gender?: string }]>} cacheEntries
 * @param {string | null | undefined} language
 * @param {string | null | undefined} country
 * @returns {any[]}
 */
export function collectTrendCardsForContext(cacheEntries, language, country) {
  const targetPrefix = `${normalizeLang(language)}:${normalizeCountry(country)}:`;
  const merged = [];
  const seen = new Set();
  for (const [k, entry] of cacheEntries) {
    if (!k.startsWith(targetPrefix)) continue;
    const entryGender = entry?.gender && entry.gender !== 'all' ? entry.gender : undefined;
    for (const card of entry?.cards || []) {
      const normalized = entryGender && !card?.gender ? { ...card, gender: entryGender } : card;
      const dedupId =
        normalized?.id || `${normalized?.gender || ''}:${normalized?.source_url || normalized?.headline || ''}`;
      if (dedupId && seen.has(dedupId)) continue;
      if (dedupId) seen.add(dedupId);
      merged.push(normalized);
    }
  }
  return merged;
}
