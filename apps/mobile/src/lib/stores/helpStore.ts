/**
 * apps/mobile/src/lib/stores/helpStore.ts
 *
 * Global lightweight reactive store for the Help System modal & Wiki loader.
 */

import { useSyncExternalStore } from 'react';
import { api } from '@mobile/lib/api';
import { createWikiLoader } from '@dressapp/api-client';
import { HELP_TOPICS, mapRouteToTopic } from '@mobile/lib/helpTopics';

const wikiLoader = createWikiLoader({
  fetchDoc: (lang: string, slug: string) => api.getWiki(lang, slug),
  fallbackLang: 'en',
});

export interface HelpState {
  isOpen: boolean;
  activeTopic: string;
  viewingGuide: boolean;
  guideContent: string;
  loadingGuide: boolean;
}

let state: HelpState = {
  isOpen: false,
  activeTopic: 'overview',
  viewingGuide: false,
  guideContent: '',
  loadingGuide: false,
};

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export const helpStore = {
  getSnapshot(): HelpState {
    return state;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  openHelp(screenTopicOrRoute?: string) {
    let topicId = 'overview';
    if (screenTopicOrRoute) {
      if (HELP_TOPICS.some((t) => t.id === screenTopicOrRoute)) {
        topicId = screenTopicOrRoute;
      } else {
        topicId = mapRouteToTopic(screenTopicOrRoute);
      }
    }
    state = {
      ...state,
      isOpen: true,
      activeTopic: topicId,
      viewingGuide: false,
      guideContent: '',
      loadingGuide: false,
    };
    emit();
  },

  closeHelp() {
    state = {
      ...state,
      isOpen: false,
      viewingGuide: false,
      guideContent: '',
      loadingGuide: false,
    };
    emit();
  },

  setTopic(topicId: string) {
    state = {
      ...state,
      activeTopic: topicId,
      viewingGuide: false,
      guideContent: '',
      loadingGuide: false,
    };
    emit();
  },

  setViewingGuide(viewing: boolean) {
    state = {
      ...state,
      viewingGuide: viewing,
    };
    emit();
  },

  async loadGuide(topicId: string, language: string = 'en') {
    const topic = HELP_TOPICS.find((t) => t.id === topicId);
    if (!topic) return;

    state = {
      ...state,
      loadingGuide: true,
      guideContent: '',
    };
    emit();

    try {
      const wikiDoc = await wikiLoader.load(language, topic.wiki);
      state = {
        ...state,
        loadingGuide: false,
        guideContent:
          wikiDoc
          || `# ${topic.defaultLabel}\n\nPlease visit the DressApp Wiki for full documentation on this feature.`,
        viewingGuide: true,
      };
      emit();
    } catch (err) {
      console.warn('Failed to load wiki guide:', err);
      state = {
        ...state,
        loadingGuide: false,
        guideContent: `# ${topic.defaultLabel}\n\nCould not load detailed guide at this moment.`,
        viewingGuide: true,
      };
      emit();
    }
  },
};

export function useHelpStore(): HelpState & {
  openHelp: (screenTopicOrRoute?: string) => void;
  closeHelp: () => void;
  setTopic: (topicId: string) => void;
  setViewingGuide: (viewing: boolean) => void;
  loadGuide: (topicId: string, language?: string) => Promise<void>;
} {
  const current = useSyncExternalStore(helpStore.subscribe, helpStore.getSnapshot);
  return {
    ...current,
    openHelp: helpStore.openHelp,
    closeHelp: helpStore.closeHelp,
    setTopic: helpStore.setTopic,
    setViewingGuide: helpStore.setViewingGuide,
    loadGuide: helpStore.loadGuide,
  };
}
