/**
 * Thin React hook adapter over `@dressapp/api-client`'s LRU-cached,
 * in-flight-deduplicated `createOutfitEvaluationClient` (ADR-0015).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildEvaluationCacheKey,
  buildEvaluationItemSignature,
  createOutfitEvaluationClient,
  enrichOutfitEvaluation,
  extractTightOverLooseConflict,
  hasReplacementSuggestions,
  normalizeEvaluationPayloadItems,
} from '@dressapp/api-client';
import { api } from '@/lib/api';

const initialEvalSignatures = new WeakMap();

const sharedClient = createOutfitEvaluationClient({
  evaluateFn: (payload) => {
    const fn = api?.evaluateOutfit || api?.outfits?.evaluateOutfit;
    return typeof fn === 'function' ? fn(payload) : Promise.resolve(null);
  },
  maxEntries: 48,
});

export {
  normalizeEvaluationPayloadItems,
  extractTightOverLooseConflict,
  buildEvaluationCacheKey,
};

export function clearOutfitEvaluationCache() {
  sharedClient.clear();
}

export async function evaluateOutfitRemote(items, opts = {}) {
  return sharedClient.evaluate(items, opts);
}

export function useOutfitEvaluation(items, opts = {}) {
  const {
    weather = null,
    occasion = 'daily',
    location = null,
    eventName = null,
    targetDate = null,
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
    () => buildEvaluationItemSignature(normalizedItems),
    [normalizedItems]
  );

  const cacheKey = useMemo(
    () =>
      buildEvaluationCacheKey(normalizedItems, {
        weather,
        occasion,
        location,
        eventName,
        targetDate,
        includeReplacements,
        _preNormalized: true,
      }),
    [normalizedItems, weather, occasion, location, eventName, targetDate, includeReplacements]
  );

  const enrichedInitial = useMemo(() => {
    if (!initialEvaluation || typeof initialEvaluation !== 'object') return null;
    if (!itemSignature) return null;
    if (!initialEvalSignatures.has(initialEvaluation)) {
      initialEvalSignatures.set(initialEvaluation, initialSignature || itemSignature);
    }
    const boundSignature = initialSignature || initialEvalSignatures.get(initialEvaluation);
    if (boundSignature !== itemSignature) return null;
    return enrichOutfitEvaluation(initialEvaluation);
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
    return sharedClient.getCached(cacheKey);
  }, [normalizedItems.length, cacheKey]);

  const [remoteState, setRemoteState] = useState(() => ({
    key: cacheKey,
    data: cachedSync,
  }));

  const latestKeyRef = useRef(cacheKey);
  latestKeyRef.current = cacheKey;

  useEffect(() => {
    if (
      !enabled ||
      normalizedItems.length === 0 ||
      (enrichedInitial && !initialNeedsReplacements) ||
      cachedSync
    ) {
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
          targetDate,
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
    targetDate,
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
