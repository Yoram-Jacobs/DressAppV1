/**
 * trendScoutStore — thread-safe external store for Trend Scout cards.
 *
 * Prevents continuous GET re-fetching on navigation returns.
 */
import { useSyncExternalStore, useMemo } from 'react';
import { api } from '@/lib/api';
import {
  TREND_SCOUT_FRESH_MS,
  TREND_SCOUT_ERROR_COOLDOWN_MS,
  buildTrendCacheKey,
  isTrendCacheFresh,
  collectTrendCardsForContext,
} from '@dressapp/api-client';

const FRESH_MS = TREND_SCOUT_FRESH_MS; // 15 minutes cache window
const ERROR_COOLDOWN_MS = TREND_SCOUT_ERROR_COOLDOWN_MS; // 15 seconds cooldown on errors to prevent retry flooding

let _state = {
  cards: [],
  lastSync: 0,
  lastLanguage: null,
  lastCountry: null,
  lastGender: null,
  lastDate: null,
  loading: false,
  loadingKeys: {},
  error: null,
};

const _cacheByKey = new Map();
const _inFlightByKey = new Map();
const _lastErrorByKey = new Map();
const _forbiddenKeys = new Set();
const _listeners = new Set();

function _buildCacheKey(language, country, gender) {
  return buildTrendCacheKey(language, country, gender);
}

function _collectCardsForContext(language, country) {
  return collectTrendCardsForContext(_cacheByKey.entries(), language, country);
}

function _notify() {
  _listeners.forEach((fn) => {
    try { fn(); } catch { /* ignore */ }
  });
}

function _set(patch) {
  _state = { ..._state, ...patch };
  _notify();
}

export const trendScoutStore = {
  getSnapshot() {
    return _state;
  },

  subscribe(fn) {
    _listeners.add(fn);
    return () => _listeners.delete(fn);
  },

  isKeyLoading({ language, country, gender } = {}) {
    const key = _buildCacheKey(language, country, gender);
    return Boolean(_state.loadingKeys?.[key]);
  },

  async prewarm({ language, country, gender, force = false } = {}) {
    const key = _buildCacheKey(language, country, gender);
    const existingFlight = _inFlightByKey.get(key);
    if (existingFlight) return existingFlight;

    if (!force && _forbiddenKeys.has(key)) {
      return _state;
    }

    const lastErrAt = _lastErrorByKey.get(key) || 0;
    if (!force && Date.now() - lastErrAt < ERROR_COOLDOWN_MS) {
      return _state;
    }

    const today = new Date().toISOString().slice(0, 10);
    const cached = _cacheByKey.get(key);
    if (!force && isTrendCacheFresh(cached, today, Date.now(), FRESH_MS)) {
      _set({
        cards: _collectCardsForContext(language, country),
        lastLanguage: language,
        lastCountry: country,
        lastGender: gender,
        lastDate: today,
        lastSync: cached.lastSync,
        loading: _inFlightByKey.size > 0,
        error: null,
      });
      return _state;
    }

    _set({
      loading: true,
      loadingKeys: { ..._state.loadingKeys, [key]: true },
      error: null,
    });

    const flightPromise = (async () => {
      try {
        const feedParams = { language, country, gender };
        if (force) {
          feedParams._t = Date.now();
        }
        const res = await api.fashionScoutFeed(30, feedParams);
        const rawCards = Array.isArray(res?.cards) ? res.cards : [];
        const cleanCards = rawCards
          .filter((c) => {
            const u = c?.source_url || '';
            return u.startsWith('http') && !u.includes('example.com') && !u.includes('shopisrael.com');
          })
          .map((c) => (gender && !c?.gender ? { ...c, gender } : c));
        const now = Date.now();
        _cacheByKey.set(key, {
          cards: cleanCards,
          lastSync: now,
          lastDate: today,
          language,
          country,
          gender,
        });
        _set({
          cards: _collectCardsForContext(language, country),
          lastLanguage: language,
          lastCountry: country,
          lastGender: gender,
          lastDate: today,
          lastSync: now,
        });
        return _state;
      } catch (err) {
        const status = err?.response?.status ?? err?.status;
        if (status === 403 || status === 401) {
          _forbiddenKeys.add(key);
        }
        _lastErrorByKey.set(key, Date.now());
        if (status !== 403) {
          console.warn('trendScoutStore.prewarm failed:', err);
        }
        _set({ error: err });
        return _state;
      } finally {
        _inFlightByKey.delete(key);
        const nextLoadingKeys = { ..._state.loadingKeys };
        delete nextLoadingKeys[key];
        _set({
          loading: _inFlightByKey.size > 0,
          loadingKeys: nextLoadingKeys,
        });
      }
    })();

    _inFlightByKey.set(key, flightPromise);
    return flightPromise;
  },

  reset() {
    _cacheByKey.clear();
    _inFlightByKey.clear();
    _lastErrorByKey.clear();
    _forbiddenKeys.clear();
    _state = {
      cards: [],
      lastSync: 0,
      lastLanguage: null,
      lastCountry: null,
      lastGender: null,
      lastDate: null,
      loading: false,
      loadingKeys: {},
      error: null,
    };
    _notify();
  },
};

const _subscribe = trendScoutStore.subscribe.bind(trendScoutStore);
const _getSnapshot = trendScoutStore.getSnapshot.bind(trendScoutStore);

export const prewarmTrendScout = trendScoutStore.prewarm.bind(trendScoutStore);

export function useTrendScoutStore() {
  const snap = useSyncExternalStore(_subscribe, _getSnapshot, _getSnapshot);

  return useMemo(
    () => ({
      ...snap,
      prewarm: prewarmTrendScout,
    }),
    [snap],
  );
}

export default trendScoutStore;
