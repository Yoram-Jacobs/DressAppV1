/**
 * apps/mobile/src/lib/stores/suitcaseStore.ts
 *
 * Singleton store for DressApp's Suitcase planner (active trip, AI packing list,
 * proposed outfits, modesty/safety notes, assistant chat, and travel archives).
 * Mirrors apps/web/src/lib/suitcaseStore.js for full cross-platform parity.
 */

import { useSyncExternalStore } from 'react';
import { api } from '@mobile/lib/api';
import {
  KNOWN_WELCOME_MESSAGES,
  cleanPrefix,
  deduplicateSentences,
  separateModestyAndSafety,
} from '@mobile/lib/suitcasePure';

export {
  KNOWN_WELCOME_MESSAGES,
  cleanPrefix,
  deduplicateSentences,
  separateModestyAndSafety,
};

export interface SuitcaseItem {
  id: string;
  title?: string;
  name?: string;
  category?: string;
  sub_category?: string;
  role?: string;
  status?: 'closet' | 'missing' | string;
  closet_item_id?: string;
  color?: string;
  brand?: string;
  size?: string;
  price?: number;
  count?: number;
  checked?: boolean;
  packed?: boolean;
  is_packed?: boolean;
  is_missing?: boolean;
  description?: string;
  recommendation_source?: string | null;
  recommendation_url?: string | null;
  thumbnail_data_url?: string | null;
  reconstructed_image_url?: string | null;
  clean_image_url?: string | null;
  segmented_image_url?: string | null;
  original_image_url?: string | null;
  image_url?: string | null;
  [key: string]: any;
}

export interface SuitcaseOutfit {
  outfit_name?: string;
  time_to_wear?: string;
  location?: string;
  date?: string;
  occasion?: string;
  day?: number;
  reasoning?: string;
  harmony_score?: number;
  items?: SuitcaseItem[];
  garments?: SuitcaseItem[];
  [key: string]: any;
}

export interface SuitcaseStoreLocation {
  name: string;
  address_or_area?: string;
  why?: string;
}

export interface MissingSuitcaseItem {
  role?: string;
  description: string;
  reason_needed?: string;
}

export interface PackingData {
  destinations?: string;
  purpose?: string;
  departure_time?: string;
  return_time?: string;
  preferred_style?: string;
  notes?: string;
  packing_list?: SuitcaseItem[];
  outfits?: SuitcaseOutfit[];
  danger_zones_info?: string;
  cultural_guidelines?: string;
  missing_notes?: string;
  local_fashion_stores?: SuitcaseStoreLocation[];
  missing_items?: MissingSuitcaseItem[];
  [key: string]: any;
}

export interface ActiveSuitcase extends PackingData {
  id?: string;
  status?: string;
  is_active?: boolean;
}

export interface SuitcaseArchive {
  id: string;
  destination?: string;
  destinations?: string;
  departure_time?: string;
  return_time?: string;
  purpose?: string;
  preferred_style?: string;
  notes?: string;
  outfits?: SuitcaseOutfit[];
  missing_items?: MissingSuitcaseItem[];
  packing_list?: SuitcaseItem[];
  created_at?: string;
  [key: string]: any;
}

export interface ChatMessage {
  id?: string;
  role: 'user' | 'assistant';
  text: string;
  content?: string;
  isWelcome?: boolean;
}

export type SuitcaseViewState = 'gathering' | 'reviewing' | 'active';

export interface SuitcaseFormDraft {
  destinations?: string;
  purpose?: string;
  departure_time?: string;
  return_time?: string;
  preferred_style?: string;
  notes?: string;
  days?: string | number;
  [key: string]: any;
}

interface SuitcaseState {
  activeSuitcase: ActiveSuitcase | null;
  packingData: PackingData | null;
  viewState: SuitcaseViewState;
  messages: ChatMessage[];
  archives: SuitcaseArchive[];
  formDraft: SuitcaseFormDraft;
  loading: boolean;
  archiveLoading: boolean;
  initialized: boolean;
  error: string | null;
  prewarm: (t?: any, language?: string) => Promise<void>;
  refreshArchives: () => Promise<void>;
  syncWelcomeMessage: (welcomeText: string) => void;
  setViewState: (v: SuitcaseViewState) => void;
  setActiveSuitcase: (val: ActiveSuitcase | null) => void;
  setPackingData: (val: PackingData | null) => void;
  setFormDraft: (draft: Partial<SuitcaseFormDraft>) => void;
  setMessages: (msgs: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) => void;
  setArchives: (archs: SuitcaseArchive[]) => void;
  setArchiveLoading: (val: boolean) => void;
  updateActiveSuitcase: (val: ActiveSuitcase | null) => void;
  reset: () => void;
}

class SuitcaseStore {
  private _state: Omit<
    SuitcaseState,
    | 'prewarm'
    | 'refreshArchives'
    | 'syncWelcomeMessage'
    | 'setViewState'
    | 'setActiveSuitcase'
    | 'setPackingData'
    | 'setFormDraft'
    | 'setMessages'
    | 'setArchives'
    | 'setArchiveLoading'
    | 'updateActiveSuitcase'
    | 'reset'
  > = {
    activeSuitcase: null,
    packingData: null,
    viewState: 'gathering',
    messages: [],
    archives: [],
    formDraft: {
      destinations: '',
      purpose: 'pleasure',
      departure_time: '',
      return_time: '',
      preferred_style: '',
      notes: '',
    },
    loading: false,
    archiveLoading: false,
    initialized: false,
    error: null,
  };

  private _listeners = new Set<() => void>();
  private _prewarmPromise: Promise<void> | null = null;
  private _cachedSnapshot: SuitcaseState | null = null;

  private _emit() {
    this._cachedSnapshot = null;
    this._listeners.forEach((l) => l());
  }

  subscribe = (listener: () => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  getSnapshot = (): SuitcaseState => {
    if (!this._cachedSnapshot) {
      this._cachedSnapshot = {
        ...this._state,
        prewarm: this.prewarm,
        refreshArchives: this.refreshArchives,
        syncWelcomeMessage: this.syncWelcomeMessage,
        setViewState: this.setViewState,
        setActiveSuitcase: this.setActiveSuitcase,
        setPackingData: this.setPackingData,
        setFormDraft: this.setFormDraft,
        setMessages: this.setMessages,
        setArchives: this.setArchives,
        setArchiveLoading: this.setArchiveLoading,
        updateActiveSuitcase: this.updateActiveSuitcase,
        reset: this.reset,
      };
    }
    return this._cachedSnapshot;
  };

  private _defaultWelcome = (t?: any) =>
    t
      ? t('suitcase.welcomeChat', {
          defaultValue:
            'Hello! I am your Suitcase Assistant. Where are we traveling, and what is the plan? You can use the inputs above or simply chat with me.',
        })
      : 'Hello! I am your Suitcase Assistant. Where are we traveling, and what is the plan? You can use the inputs above or simply chat with me.';

  prewarm = async (t?: any, language?: string) => {
    if (this._prewarmPromise) return this._prewarmPromise;

    this._prewarmPromise = (async () => {
      this._state = { ...this._state, loading: !this._state.initialized, error: null };
      this._emit();

      try {
        const res = await api.getSuitcaseActive();

        let nextView: SuitcaseViewState = this._state.viewState;
        let nextActive: ActiveSuitcase | null = null;
        const nextForm: SuitcaseFormDraft = { ...this._state.formDraft };

        if (res && res.active && res.suitcase) {
          const s = { ...res.suitcase };
          const isPlanningOnly =
            s.status === 'planning' ||
            (Array.isArray(s.packing_list) && s.packing_list.length === 0 && !s.is_active);

          if (isPlanningOnly) {
            nextActive = null;
            nextView = 'gathering';
            if (s.destinations) nextForm.destinations = s.destinations;
            if (s.purpose) nextForm.purpose = s.purpose;
            if (s.departure_time) nextForm.departure_time = s.departure_time;
            if (s.return_time) nextForm.return_time = s.return_time;
            if (s.preferred_style) nextForm.preferred_style = s.preferred_style;
            if (s.notes) nextForm.notes = s.notes;
          } else {
            const { cultural, danger } = separateModestyAndSafety(
              s.cultural_guidelines,
              s.danger_zones_info,
              s.missing_notes
            );
            s.cultural_guidelines = cultural;
            s.danger_zones_info = danger;
            nextActive = s;
            nextView = 'active';
            if (s.destinations) nextForm.destinations = s.destinations;
            if (s.purpose) nextForm.purpose = s.purpose;
            if (s.departure_time) nextForm.departure_time = s.departure_time;
            if (s.return_time) nextForm.return_time = s.return_time;
            if (s.preferred_style) nextForm.preferred_style = s.preferred_style;
            if (s.notes) nextForm.notes = s.notes;
          }
        } else {
          nextActive = null;
          if (this._state.viewState !== 'reviewing') {
            nextView = 'gathering';
          }
        }

        const welcomeText = this._defaultWelcome(t);
        const existingMsgs = this._state.messages;
        const nextMsgs: ChatMessage[] =
          existingMsgs.length === 0
            ? [{ role: 'assistant', text: welcomeText, isWelcome: true }]
            : [...existingMsgs];

        if (language) {
          this.syncWelcomeMessageInternal(nextMsgs, welcomeText);
        }

        this._state = {
          ...this._state,
          activeSuitcase: nextActive,
          viewState: nextView,
          formDraft: nextForm,
          messages: nextMsgs,
          loading: false,
          initialized: true,
        };
        this._emit();

        this.refreshArchives().catch(() => {});
      } catch (err: any) {
        const welcomeText = this._defaultWelcome(t);
        const existingMsgs = this._state.messages;
        const nextMsgs: ChatMessage[] =
          existingMsgs.length === 0
            ? [{ role: 'assistant', text: welcomeText, isWelcome: true }]
            : existingMsgs;

        this._state = {
          ...this._state,
          messages: nextMsgs,
          loading: false,
          initialized: true,
          error: err?.message || 'Failed to prewarm suitcase',
        };
        this._emit();
      } finally {
        this._prewarmPromise = null;
      }
    })();

    return this._prewarmPromise;
  };

  private syncWelcomeMessageInternal(msgs: ChatMessage[], welcomeText: string) {
    if (
      msgs.length === 1 &&
      msgs[0]?.role === 'assistant' &&
      (msgs[0].isWelcome || KNOWN_WELCOME_MESSAGES.has(msgs[0].text)) &&
      msgs[0].text !== welcomeText
    ) {
      msgs[0] = { ...msgs[0], text: welcomeText, isWelcome: true };
    }
  }

  syncWelcomeMessage = (welcomeText: string) => {
    const msgs = [...this._state.messages];
    if (
      msgs.length === 1 &&
      msgs[0]?.role === 'assistant' &&
      (msgs[0].isWelcome || KNOWN_WELCOME_MESSAGES.has(msgs[0].text)) &&
      msgs[0].text !== welcomeText
    ) {
      msgs[0] = { ...msgs[0], text: welcomeText, isWelcome: true };
      this._state = { ...this._state, messages: msgs };
      this._emit();
    } else if (msgs.length === 0 && welcomeText) {
      this._state = {
        ...this._state,
        messages: [{ role: 'assistant', text: welcomeText, isWelcome: true }],
      };
      this._emit();
    }
  };

  refreshArchives = async () => {
    this._state = { ...this._state, archiveLoading: true };
    this._emit();
    try {
      const arch = await api.getSuitcaseArchive();
      this._state = {
        ...this._state,
        archives: Array.isArray(arch) ? arch : [],
        archiveLoading: false,
      };
    } catch {
      this._state = { ...this._state, archiveLoading: false };
    }
    this._emit();
  };

  setViewState = (viewState: SuitcaseViewState) => {
    this._state = { ...this._state, viewState };
    this._emit();
  };

  setActiveSuitcase = (val: ActiveSuitcase | null) => {
    this.updateActiveSuitcase(val);
  };

  setPackingData = (val: PackingData | null) => {
    this._state = { ...this._state, packingData: val };
    this._emit();
  };

  setFormDraft = (draft: Partial<SuitcaseFormDraft>) => {
    this._state = { ...this._state, formDraft: { ...this._state.formDraft, ...draft } };
    this._emit();
  };

  setMessages = (msgs: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) => {
    const next = typeof msgs === 'function' ? msgs(this._state.messages) : msgs;
    this._state = { ...this._state, messages: next };
    this._emit();
  };

  setArchives = (archives: SuitcaseArchive[]) => {
    this._state = { ...this._state, archives };
    this._emit();
  };

  setArchiveLoading = (archiveLoading: boolean) => {
    this._state = { ...this._state, archiveLoading };
    this._emit();
  };

  updateActiveSuitcase = (val: ActiveSuitcase | null) => {
    if (!val) {
      this._state = { ...this._state, activeSuitcase: null };
      this._emit();
      return;
    }
    const { cultural, danger } = separateModestyAndSafety(
      val.cultural_guidelines,
      val.danger_zones_info,
      val.missing_notes
    );
    this._state = {
      ...this._state,
      activeSuitcase: {
        ...val,
        cultural_guidelines: cultural,
        danger_zones_info: danger,
      },
    };
    this._emit();
  };

  reset = () => {
    this._state = {
      activeSuitcase: null,
      packingData: null,
      viewState: 'gathering',
      messages: [],
      archives: [],
      formDraft: {
        destinations: '',
        purpose: 'pleasure',
        departure_time: '',
        return_time: '',
        preferred_style: '',
        notes: '',
      },
      loading: false,
      archiveLoading: false,
      initialized: false,
      error: null,
    };
    this._emit();
  };
}

export const suitcaseStore = new SuitcaseStore();

export function useSuitcaseStore(): SuitcaseState {
  return useSyncExternalStore(suitcaseStore.subscribe, suitcaseStore.getSnapshot);
}
