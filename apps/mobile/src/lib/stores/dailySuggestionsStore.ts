/**
 * apps/mobile/src/lib/stores/dailySuggestionsStore.ts
 *
 * Singleton store for daily outfit recommendations and morning alert suggestions.
 * Provides instant zero-latency rendering, AsyncStorage persistence, and useSyncExternalStore subscription.
 */

import { api } from '@mobile/lib/api';
import { userStore } from '@mobile/lib/stores/userStore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { isDailySuggestionsFresh } from '@dressapp/api-client';

export interface AestheticEvaluation {
  harmony_score?: number;
  is_aesthetic_pass?: boolean;
  issues?: any[];
  visual_conflicts?: any[];
  active_rule_ids?: string[];
  suggested_replacements?: Record<string, any>;
  wardrobe_gap_note?: string | null;
}

export interface DailyOutfitSuggestion {
  id: string;
  date: string;
  title?: string;
  name?: string;
  description?: string;
  weather_summary?: string;
  temperature?: number;
  items: any[];
  garments?: any[];
  harmony_score?: number;
  matching_grade?: number;
  reasoning?: string;
  aesthetic_evaluation?: AestheticEvaluation | null;
  worn?: boolean;
  liked?: boolean;
  dismissed?: boolean;
}

interface DailySuggestionsState {
  suggestion: DailyOutfitSuggestion | null;
  loading: boolean;
  error: string | null;
  lastFetch: number;
}

const STORAGE_KEY = 'dressapp_mobile_daily_suggestions_cache';
const FRESH_MS = 60 * 60 * 1000; // 1 hour

let _state: DailySuggestionsState = {
  suggestion: null,
  loading: false,
  error: null,
  lastFetch: 0,
};

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {}
  });
}

function setState(updater: (prev: DailySuggestionsState) => DailySuggestionsState) {
  _state = updater(_state);
  notify();
  // Persist to AsyncStorage asynchronously
  AsyncStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      suggestion: _state.suggestion,
      lastFetch: _state.lastFetch,
    })
  ).catch(() => {});
}

// Hydrate from AsyncStorage on startup
(async () => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && data.suggestion) {
        _state = {
          ..._state,
          suggestion: data.suggestion,
          lastFetch: data.lastFetch || 0,
        };
        notify();
      }
    }
  } catch {}
})();

export const dailySuggestionsStore = {
  getSnapshot(): DailySuggestionsState {
    return _state;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  isFresh(): boolean {
    return isDailySuggestionsFresh(_state.lastFetch, Date.now(), FRESH_MS) && _state.suggestion !== null;
  },

  async prewarm(options: { force?: boolean } = {}): Promise<void> {
    if (!options.force && this.isFresh()) {
      return;
    }

    setState((prev) => ({ ...prev, loading: !prev.suggestion, error: null }));
    try {
      let data: any = null;
      let proposalErr: any = null;
      if ((api as any).getDailyProposal) {
        data = await (api as any).getDailyProposal().catch((e: any) => {
          proposalErr = e;
          return null;
        });
      }
      const pStatus = proposalErr?.response?.status ?? proposalErr?.status;
      const pDetail = proposalErr?.response?.data?.detail;
      if (
        pStatus === 402 ||
        (pDetail && typeof pDetail === 'object' && pDetail.code === 'insufficient_credits')
      ) {
        setState((prev) => ({
          ...prev,
          loading: false,
          error:
            (typeof pDetail === 'string' ? pDetail : pDetail?.message) ||
            proposalErr?.message ||
            'Insufficient AI credits',
        }));
        return;
      }
      // Only load cached/generated proposals during background prewarm.
      // Never auto-call paid `plannerScout` on boot/sync — users trigger generation explicitly.
      setState((prev) => ({
        ...prev,
        suggestion: data && Array.isArray(data.items) && data.items.length > 0 ? data : prev.suggestion,
        loading: false,
        lastFetch: Date.now(),
        error: null,
      }));
    } catch (err: any) {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: err?.message || 'Failed to load daily suggestion',
      }));
    }
  },

  async generate(force = true, occasion = 'daily', date?: string): Promise<DailyOutfitSuggestion | null> {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const targetDate = date || _state.suggestion?.date;
      let data: any = null;
      if ((api as any).generateDailyProposal) {
        data = await (api as any).generateDailyProposal(force, occasion, targetDate);
      } else {
        data = await api.plannerScout({ occasion: 'daily' });
      }
      if (data) {
        setState((prev) => ({
          ...prev,
          suggestion: data,
          loading: false,
          lastFetch: Date.now(),
          error: null,
        }));
        userStore.prewarm({ force: true }).catch(() => {});
      }
      return data;
    } catch (err: any) {
      const status = err?.response?.status ?? err?.status;
      const detail = err?.response?.data?.detail;
      const isInsufficient =
        status === 402 ||
        Boolean(err?.isInsufficientCredits) ||
        (detail && typeof detail === 'object' && detail.code === 'insufficient_credits');

      setState((prev) => ({
        ...prev,
        loading: false,
        error:
          (typeof detail === 'string' ? detail : detail?.message) ||
          err?.message ||
          'Failed to generate new look',
      }));
      if (isInsufficient) {
        throw err;
      }
      return null;
    }
  },

  async update(proposalId: string, body: any): Promise<DailyOutfitSuggestion | null> {
    if (!proposalId) return null;
    if ((api as any).updateDailyProposal) {
      const updated = await (api as any).updateDailyProposal(proposalId, body);
      if (updated) {
        setState((prev) => ({
          ...prev,
          suggestion: updated,
          lastFetch: Date.now(),
        }));
      }
      return updated;
    }
    return null;
  },

  async act(action: string, proposalId?: string, date?: string): Promise<any> {
    if ((api as any).actOnDailyProposal) {
      try {
        const res = await (api as any).actOnDailyProposal(action, proposalId, date);
        if (res) {
          setState((prev) => ({
            ...prev,
            suggestion: res,
          }));
        }
        return res;
      } catch {}
    }
  },

  reset(): void {
    _state = {
      suggestion: null,
      loading: false,
      error: null,
      lastFetch: 0,
    };
    AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
    notify();
  },
};

export function useDailySuggestionsStore() {
  const state = useSyncExternalStore(
    dailySuggestionsStore.subscribe,
    dailySuggestionsStore.getSnapshot,
    dailySuggestionsStore.getSnapshot
  );

  return {
    ...state,
    prewarm: dailySuggestionsStore.prewarm.bind(dailySuggestionsStore),
    generate: dailySuggestionsStore.generate.bind(dailySuggestionsStore),
    act: dailySuggestionsStore.act.bind(dailySuggestionsStore),
    update: dailySuggestionsStore.update.bind(dailySuggestionsStore),
    reset: dailySuggestionsStore.reset.bind(dailySuggestionsStore),
  };
}
