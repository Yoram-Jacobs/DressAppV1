/**
 * apps/mobile/src/lib/api.ts
 *
 * Mobile adapter for @dressapp/api-client.
 *
 * Injects expo-secure-store (token) and AsyncStorage (user prefs)
 * into the platform-agnostic createApiClient() factory.
 * Replaces window.location redirect with React Navigation reset.
 */

import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createApiClient, buildApi } from '@dressapp/api-client';
import type { NavigationContainerRef } from '@react-navigation/native';
import { CommonActions } from '@react-navigation/native';
import type { RootStackParamList } from '@mobile/navigation/types';
import { emitAuthChange, markSignedOut } from './authEvents';
import { createMobileSyncManager } from './syncClient';

export const TOKEN_KEY = 'dressapp.token';
export const USER_KEY  = 'dressapp.user';

// Weak ref to the navigation container — set by RootNavigator on mount.
let _navigationRef: NavigationContainerRef<RootStackParamList> | null = null;

export function setNavigationRef(ref: NavigationContainerRef<RootStackParamList>): void {
  _navigationRef = ref;
}

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL ?? 'https://dressapp.co';

let _cachedToken: string | null = null;
let _tokenGeneration = 0;

// Eagerly pre-hydrate token on startup (guarded against concurrent setToken/clearToken)
const _bootGen = _tokenGeneration;
SecureStore.getItemAsync(TOKEN_KEY).then((t) => {
  if (_tokenGeneration !== _bootGen) return;
  _cachedToken = t;
  if (t) emitAuthChange(true);
}).catch(() => {});

const { client, API_BASE, tokenStore, userStore } = createApiClient({
  // ── Token storage (SecureStore + In-Memory Cache) ─────────────────────
  getToken: () => {
    if (_cachedToken) return _cachedToken;
    const reqGen = _tokenGeneration;
    return SecureStore.getItemAsync(TOKEN_KEY)
      .then((t) => {
        if (_tokenGeneration !== reqGen) return _cachedToken;
        _cachedToken = t;
        return t;
      })
      .catch(() => null);
  },
  setToken: async (t: string) => {
    _tokenGeneration++;
    _cachedToken = t;
    await SecureStore.setItemAsync(TOKEN_KEY, t);
    emitAuthChange(true);
  },
  clearToken: async () => {
    _tokenGeneration++;
    _cachedToken = null;
    markSignedOut();
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await AsyncStorage.removeItem(USER_KEY).catch(() => {});
    emitAuthChange(false);
  },

  // ── User preferences (AsyncStorage — not encrypted, user metadata) ─────
  getUser: () => {
    // Synchronous-style read isn't available from AsyncStorage.
    // Return null here; screens that need user data use useUser() hook instead.
    return null;
  },
  setUser: (u: object) => {
    AsyncStorage.setItem(USER_KEY, JSON.stringify(u)).catch(console.warn);
  },
  clearUser: () => {
    AsyncStorage.removeItem(USER_KEY).catch(console.warn);
  },

  // ── 401 unauthorised → navigate to Auth stack ─────────────────────────
  onUnauthorized: () => {
    emitAuthChange(false);
    if (_navigationRef?.isReady()) {
      _navigationRef.dispatch(
        CommonActions.reset({ index: 0, routes: [{ name: 'Auth' }] })
      );
    }
  },

  backendUrl: BACKEND_URL,
});

const builtApi = buildApi();

export const syncManager = createMobileSyncManager(client, API_BASE);

export const api = {
  ...builtApi,
  deleteSavedOutfit: (outfitId: string) =>
    client
      .delete(`/outfits/${encodeURIComponent(outfitId)}`)
      .then((r: any) => r.data),
  trackAdImpression: (id: string, token?: string) =>
    client
      .post(`/promotions/impression/${encodeURIComponent(id)}`, token ? { token } : {})
      .then((r: any) => r.data)
      .catch(() => null),
  trackAdClick: (id: string, token?: string) =>
    client
      .post(`/promotions/click/${encodeURIComponent(id)}`, token ? { token } : {})
      .then((r: any) => r.data)
      .catch(() => null),
  getWiki: async (lang: string, topic: string): Promise<string> => {
    const res: any = await (client as any).get(`/wiki/${encodeURIComponent(lang)}/${encodeURIComponent(topic)}`, {
      responseType: 'text',
    });
    return typeof res?.data === 'string' ? res.data : JSON.stringify(res?.data || '');
  },
};
export { client, API_BASE, tokenStore, userStore };
export { emitAuthChange } from './authEvents';

// Re-export individual adapters for focused screen imports
export {
  auth, users, closet, listings, transactions, stylist, outfits,
  suitcase, trends, professionals, promotions, pricing, share, avatar,
  calendar, misc, campaignApi, sync,
} from '@dressapp/api-client';
