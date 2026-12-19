/**
 * Thin Web adapter over @dressapp/api-client's headless StylistSession store (ADR-0022).
 */
import { useSyncExternalStore } from 'react';
import { createStylistSessionStore } from '@dressapp/api-client';
import { api } from '@/lib/api';

export const stylistStore = createStylistSessionStore({ api });

export const prewarmStylist = stylistStore.prewarm.bind(stylistStore);
export const loadStylistMessages = stylistStore.loadMessages.bind(stylistStore);
export const setStylistActiveSession = stylistStore.setActiveSession.bind(stylistStore);
export const addStylistMessage = stylistStore.addMessage.bind(stylistStore);
export const replaceStylistMessage = stylistStore.replaceMessage.bind(stylistStore);
export const rollbackStylistMessage = stylistStore.rollbackMessage.bind(stylistStore);
export const setStylistMessages = stylistStore.setMessages.bind(stylistStore);
export const setStylistSessions = stylistStore.setSessions.bind(stylistStore);

export function useStylistStore() {
  return useSyncExternalStore(
    stylistStore.subscribe,
    stylistStore.getSnapshot,
    stylistStore.getSnapshot,
  );
}
