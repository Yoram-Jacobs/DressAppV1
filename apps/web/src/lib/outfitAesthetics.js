/**
 * Thin HTTP adapter + bounded cache + React hook delegating outfit aesthetic
 * evaluation to the canonical backend engine (`POST /api/v1/outfits/evaluate`).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';

const MAX_CACHE_ENTRIES = 48;
const evaluationCache = new Map();
const inflightRequests = new Map();
const initialEvalSignatures = new WeakMap();

const VALID_ROLES = new Set([
  'top',
  'bottom',
  'dress',
  'outerwear',
  'shoes',
  'footwear',
  'belt',
  'headwear',
  'glasses',
  'bag',
  'accessory',
]);

function normalizeWeather(weather) {
  if (!weather) return null;
  if (typeof weather === 'string') {
    const trimmed = weather.trim();
    return trimmed ? { summary: trimmed } : null;
  }
  if (typeof weather === 'object') return weather;
  return null;
}

function resolveClosetLookup(closetItems) {
  const byId = new Map();
  if (!Array.isArray(closetItems)) return byId;
  closetItems.forEach((it) => {
    if (!it || typeof it !== 'object') return;
    const id = it.id || it._id;
    if (id) byId.set(String(id), it);
  });
  return byId;
}

function normalizeRole(rawRole) {
  const low = String(rawRole || '').trim().toLowerCase();
  if (!low) return undefined;
  const clean = low.replace(/_\d+$/, '');
  if (clean === 'footwear') return 'shoes';
  if (VALID_ROLES.has(clean)) return clean;
  return clean;
}

/**
 * Normalize an array or slot-map of garment items into `EvaluateOutfitItemIn` objects,
 * enriching missing garment metadata from `closetItems`.
 */
export function normalizeEvaluationPayloadItems(items, closetItems = []) {
  if (!items) return [];
  const rawEntries = Array.isArray(items)
    ? items.map((it) => ({ item: it, slotRole: null }))
    : typeof items === 'object'
      ? Object.entries(items).map(([slotKey, it]) => ({ item: it, slotRole: slotKey }))
      : [];

  if (rawEntries.length === 0) return [];
  const byId = resolveClosetLookup(closetItems);

  const normalized = [];
  for (const { item, slotRole } of rawEntries) {
    if (!item || typeof item !== 'object') continue;
    const cid = item.closet_item_id || item.id || item._id || null;
    const closetMatch = cid ? byId.get(String(cid)) : null;
    const merged = closetMatch ? { ...closetMatch, ...item } : item;

    const hasIdentity = Boolean(
      merged.id ||
        merged.closet_item_id ||
        merged.title ||
        merged.name ||
        merged.category ||
        merged.sub_category ||
        merged.url
    );
    if (!hasIdentity) continue;

    const payloadItem = {};
    const resolvedId = merged.id || merged._id || merged.closet_item_id;
    const resolvedClosetId = merged.closet_item_id || merged.id || merged._id;
    if (resolvedId != null) payloadItem.id = String(resolvedId);
    if (resolvedClosetId != null) payloadItem.closet_item_id = String(resolvedClosetId);

    const role = normalizeRole(merged.role || merged.slot || slotRole);
    if (role) payloadItem.role = role;
    if (merged.category) payloadItem.category = String(merged.category);
    if (merged.sub_category) payloadItem.sub_category = String(merged.sub_category);
    if (merged.title) payloadItem.title = String(merged.title);
    if (merged.name) payloadItem.name = String(merged.name);
    if (merged.color) payloadItem.color = String(merged.color);
    if (Array.isArray(merged.colors)) payloadItem.colors = merged.colors;
    if (merged.pattern) payloadItem.pattern = String(merged.pattern);
    if (merged.material) payloadItem.material = String(merged.material);
    if (merged.fit || merged.avatar_fit?.fit_level) {
      payloadItem.fit = String(merged.fit || merged.avatar_fit.fit_level);
    }
    if (merged.cut) payloadItem.cut = String(merged.cut);
    if (merged.silhouette) payloadItem.silhouette = String(merged.silhouette);
    if (merged.sleeve_length) payloadItem.sleeve_length = String(merged.sleeve_length);
    if (merged.dress_code) payloadItem.dress_code = String(merged.dress_code);
    if (Array.isArray(merged.tags)) payloadItem.tags = merged.tags.map(String);

    normalized.push(payloadItem);
  }
  return normalized;
}

/**
 * Extract the 2D/3D tight-over-loose bunching metadata structure from a backend
 * evaluation payload (`visual_conflicts` or `issues[].visual_effect`).
 */
export function extractTightOverLooseConflict(evaluation) {
  if (!evaluation || typeof evaluation !== 'object') return null;
  if (evaluation.tightOverLooseConflict && typeof evaluation.tightOverLooseConflict === 'object') {
    return evaluation.tightOverLooseConflict;
  }
  const visuals = Array.isArray(evaluation.visual_conflicts) ? evaluation.visual_conflicts : [];
  const bunching = visuals.find((v) => v && v.type === 'layering_bunching');
  if (bunching) return bunching;

  const issues = Array.isArray(evaluation.issues) ? evaluation.issues : [];
  const issue = issues.find((iss) => iss && iss.code === 'tight_over_loose_layering' && iss.visual_effect);
  return issue?.visual_effect || null;
}

function enrichEvaluation(evaluation) {
  if (!evaluation || typeof evaluation !== 'object') return null;
  const conflict = extractTightOverLooseConflict(evaluation);
  if (evaluation.tightOverLooseConflict === conflict) return evaluation;
  return {
    ...evaluation,
    tightOverLooseConflict: conflict,
  };
}

function buildItemSignature(normalizedItems) {
  return normalizedItems
    .map((it) => `${it.role || ''}:${it.closet_item_id || it.id || it.title || it.name || ''}`)
    .join('|');
}

export function buildEvaluationCacheKey(items, opts = {}) {
  const normalizedItems = Array.isArray(items) && opts._preNormalized
    ? items
    : normalizeEvaluationPayloadItems(items, opts.closetItems);
  const weather = normalizeWeather(opts.weather);
  const weatherKey = weather
    ? `${weather.temp_c ?? ''}:${weather.feels_like_c ?? ''}:${weather.condition ?? ''}:${weather.summary ?? ''}`
    : '';
  const itemKey = normalizedItems
    .map((it) =>
      [
        it.closet_item_id || it.id || '',
        it.role || '',
        it.category || '',
        it.sub_category || '',
        it.title || it.name || '',
        it.color || '',
        it.fit || '',
        it.cut || '',
        it.pattern || '',
        it.material || '',
        it.sleeve_length || '',
        it.dress_code || '',
      ].join(':')
    )
    .join(';');

  return JSON.stringify({
    items: itemKey,
    weather: weatherKey,
    occasion: opts.occasion || 'daily',
    location: opts.location || '',
    eventName: opts.eventName || '',
    includeReplacements: opts.includeReplacements !== false,
  });
}

function writeCache(key, value) {
  if (evaluationCache.has(key)) {
    evaluationCache.delete(key);
  } else if (evaluationCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = evaluationCache.keys().next().value;
    if (oldestKey !== undefined) evaluationCache.delete(oldestKey);
  }
  evaluationCache.set(key, value);
}

export function clearOutfitEvaluationCache() {
  evaluationCache.clear();
  inflightRequests.clear();
}

/**
 * Evaluate an outfit against the canonical backend `POST /api/v1/outfits/evaluate` endpoint
 * with bounded LRU caching and in-flight request deduplication.
 */
export async function evaluateOutfitRemote(items, opts = {}) {
  const normalizedItems = normalizeEvaluationPayloadItems(items, opts.closetItems);
  if (normalizedItems.length === 0) return null;

  const cacheKey = buildEvaluationCacheKey(normalizedItems, { ...opts, _preNormalized: true });
  if (evaluationCache.has(cacheKey)) {
    const hit = evaluationCache.get(cacheKey);
    evaluationCache.delete(cacheKey);
    evaluationCache.set(cacheKey, hit);
    return hit;
  }

  if (inflightRequests.has(cacheKey)) {
    return inflightRequests.get(cacheKey);
  }

  const evalFn = api?.evaluateOutfit || api?.outfits?.evaluateOutfit;
  if (typeof evalFn !== 'function') {
    return null;
  }

  const payload = {
    items: normalizedItems,
    weather: normalizeWeather(opts.weather),
    location: opts.location || null,
    occasion: opts.occasion || 'daily',
    event_name: opts.eventName || null,
    include_replacements: opts.includeReplacements !== false,
  };

  const promise = Promise.resolve()
    .then(() => evalFn(payload))
    .then((res) => {
      if (!res || typeof res !== 'object') return null;
      const enriched = enrichEvaluation(res);
      writeCache(cacheKey, enriched);
      return enriched;
    })
    .catch(() => null)
    .finally(() => {
      inflightRequests.delete(cacheKey);
    });

  inflightRequests.set(cacheKey, promise);
  return promise;
}

function hasReplacementSuggestions(ev) {
  if (!ev || typeof ev !== 'object') return false;
  if (ev.suggested_replacements && typeof ev.suggested_replacements === 'object') {
    if (Object.values(ev.suggested_replacements).some((arr) => Array.isArray(arr) && arr.length > 0)) {
      return true;
    }
  }
  if (Array.isArray(ev.issues)) {
    return ev.issues.some((iss) => Array.isArray(iss?.suggested_replacements) && iss.suggested_replacements.length > 0);
  }
  return false;
}

/**
 * React hook subscribing to backend aesthetic evaluation for an outfit.
 * Immediately uses `initialEvaluation` when its outfit signature matches or returns cached
 * results synchronously, then debounces remote evaluation on changes (or when saved
 * `initialEvaluation` has issues but lacks hydrated `suggested_replacements`).
 */
export function useOutfitEvaluation(items, opts = {}) {
  const {
    weather = null,
    occasion = 'daily',
    location = null,
    eventName = null,
    closetItems = null,
    includeReplacements = true,
    initialEvaluation = null,
    initialSignature = null,
    enabled = true,
    debounceMs = 200,
  } = opts;

  const normalizedItems = useMemo(
    () => normalizeEvaluationPayloadItems(items, closetItems),
    [items, closetItems]
  );

  const itemSignature = useMemo(
    () => buildItemSignature(normalizedItems),
    [normalizedItems]
  );

  const cacheKey = useMemo(
    () =>
      buildEvaluationCacheKey(normalizedItems, {
        weather,
        occasion,
        location,
        eventName,
        includeReplacements,
        _preNormalized: true,
      }),
    [normalizedItems, weather, occasion, location, eventName, includeReplacements]
  );

  const enrichedInitial = useMemo(() => {
    if (!initialEvaluation || typeof initialEvaluation !== 'object') return null;
    if (!itemSignature) return null;
    if (!initialEvalSignatures.has(initialEvaluation)) {
      initialEvalSignatures.set(initialEvaluation, initialSignature || itemSignature);
    }
    const boundSignature = initialSignature || initialEvalSignatures.get(initialEvaluation);
    if (boundSignature !== itemSignature) return null;
    return enrichEvaluation(initialEvaluation);
  }, [initialEvaluation, initialSignature, itemSignature]);

  const initialNeedsReplacements = Boolean(
    enrichedInitial &&
      includeReplacements !== false &&
      Array.isArray(enrichedInitial.issues) &&
      enrichedInitial.issues.length > 0 &&
      !hasReplacementSuggestions(enrichedInitial)
  );

  const cachedSync = useMemo(() => {
    if (!normalizedItems.length) return null;
    return evaluationCache.get(cacheKey) || null;
  }, [normalizedItems.length, cacheKey]);

  const [remoteState, setRemoteState] = useState(() => ({
    key: cacheKey,
    data: cachedSync,
  }));

  const latestKeyRef = useRef(cacheKey);
  latestKeyRef.current = cacheKey;

  useEffect(() => {
    if (!enabled || normalizedItems.length === 0 || (enrichedInitial && !initialNeedsReplacements) || cachedSync) {
      return undefined;
    }

    let cancelled = false;
    const reqKey = cacheKey;
    const timerId = setTimeout(
      () => {
        evaluateOutfitRemote(normalizedItems, {
          weather,
          occasion,
          location,
          eventName,
          includeReplacements,
        }).then((res) => {
          if (cancelled || latestKeyRef.current !== reqKey) return;
          if (res) {
            setRemoteState({ key: reqKey, data: res });
          }
        });
      },
      Math.max(0, debounceMs)
    );

    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [
    enabled,
    cacheKey,
    normalizedItems,
    enrichedInitial,
    initialNeedsReplacements,
    cachedSync,
    weather,
    occasion,
    location,
    eventName,
    includeReplacements,
    debounceMs,
  ]);

  if (!enabled || normalizedItems.length === 0) return null;
  if (enrichedInitial && !initialNeedsReplacements) return enrichedInitial;
  if (cachedSync) return cachedSync;
  if (remoteState.key === cacheKey && remoteState.data) return remoteState.data;
  return enrichedInitial || null;
}

export default {
  normalizeEvaluationPayloadItems,
  extractTightOverLooseConflict,
  buildEvaluationCacheKey,
  clearOutfitEvaluationCache,
  evaluateOutfitRemote,
  useOutfitEvaluation,
};
