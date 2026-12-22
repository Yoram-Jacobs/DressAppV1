/**
 * Shared React hook for Mobile outfit aesthetic evaluation backed by `@dressapp/api-client`'s
 * LRU-cached, in-flight-deduplicated `createOutfitEvaluationClient` (ADR-0015).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildEvaluationCacheKey,
  buildEvaluationItemSignature,
  createOutfitEvaluationClient,
  enrichOutfitEvaluation,
  hasReplacementSuggestions,
  normalizeEvaluationPayloadItems,
} from '@dressapp/api-client';
import { api } from '@mobile/lib/api';

const mobileEvaluationClient = createOutfitEvaluationClient({
  evaluateFn: (payload) => {
    const fn = (api as any)?.evaluateOutfit;
    return typeof fn === 'function' ? fn(payload) : Promise.resolve(null);
  },
  maxEntries: 48,
});

export function clearMobileOutfitEvaluationCache() {
  mobileEvaluationClient.clear();
}

export function evaluateMobileOutfit(items: any, opts: Record<string, any> = {}) {
  return mobileEvaluationClient.evaluate(items, opts);
}

export function useOutfitEvaluation(
  items: any,
  opts: {
    weather?: any;
    occasion?: string;
    location?: string | null;
    eventName?: string | null;
    targetDate?: string | null;
    closetItems?: any[] | null;
    includeReplacements?: boolean;
    initialEvaluation?: any;
    enabled?: boolean;
    debounceMs?: number;
  } = {}
) {
  const {
    weather = null,
    occasion = 'daily',
    location = null,
    eventName = null,
    targetDate = null,
    closetItems = null,
    includeReplacements = true,
    initialEvaluation = null,
    enabled = true,
    debounceMs = 200,
  } = opts;

  const normalizedItems = useMemo(
    () => normalizeEvaluationPayloadItems(items, closetItems || undefined),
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
    if (!initialEvaluation || typeof initialEvaluation !== 'object' || !itemSignature) return null;
    return enrichOutfitEvaluation(initialEvaluation);
  }, [initialEvaluation, itemSignature]);

  const initialNeedsReplacements = Boolean(
    enrichedInitial &&
      includeReplacements !== false &&
      Array.isArray(enrichedInitial.issues) &&
      enrichedInitial.issues.length > 0 &&
      !hasReplacementSuggestions(enrichedInitial)
  );

  const cachedSync = useMemo(() => {
    if (!normalizedItems.length) return null;
    return mobileEvaluationClient.getCached(cacheKey);
  }, [normalizedItems.length, cacheKey]);

  const [remoteState, setRemoteState] = useState<{ key: string; data: any }>(() => ({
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
    const timer = setTimeout(() => {
      evaluateMobileOutfit(normalizedItems, {
        weather,
        occasion,
        location,
        eventName,
        targetDate,
        includeReplacements,
      }).then((res) => {
        if (cancelled || latestKeyRef.current !== reqKey) return;
        if (res) setRemoteState({ key: reqKey, data: res });
      });
    }, Math.max(0, debounceMs));

    return () => {
      cancelled = true;
      clearTimeout(timer);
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
