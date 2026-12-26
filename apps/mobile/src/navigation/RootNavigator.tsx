/**
 * apps/mobile/src/navigation/RootNavigator.tsx
 *
 * Root navigation tree. Chooses between AuthStack and MainTabs
 * based on authentication state. Wires the navigation ref for the
 * API adapter's onUnauthorized callback.
 *
 * NOTE: Deep link handling (`linking` prop) was REMOVED because it caused
 * a blank screen after OAuth. The OAuth redirect URL (dressapp://auth/callback)
 * maps to Auth.AuthCallback in the linking config, but after login
 * isAuthenticated=true removes the Auth stack from the tree. NavigationContainer
 * can't resolve the pending deep link to any screen → empty state → black screen.
 * OAuth deep links are handled directly by openAuthSessionAsync in LoginScreen.
 */

import React, { useEffect } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { useShareIntentContext } from 'expo-share-intent';
import { extractUrlFromText } from '@dressapp/api-client';
import { setNavigationRef } from '@mobile/lib/api';
import type { RootStackParamList } from './types';

import { AuthStack } from './stacks/AuthStack';
import { MainTabs } from './MainTabs';
import { useAuthState } from '@mobile/hooks/useAuthState';
import { WorkProgressFloater } from '@mobile/components/WorkProgressFloater';
import { WorkBatchDoneToast } from '@mobile/components/WorkBatchDoneToast';
import { HelpModal } from '@mobile/components/help';
import { prewarmAllStores, resetAllStores, closetStore, userStore } from '@mobile/lib/stores';
import { useUniversalSync } from '@mobile/hooks/useUniversalSync';
import { api } from '@mobile/lib/api';
import {
  getOnboardingDraft,
  flushOnboardingDraftToBackend,
} from '@mobile/lib/onboarding/onboardingStore';

const Root = createNativeStackNavigator<RootStackParamList>();

export function RootNavigator() {
  const { t } = useTranslation();
  const navRef = useNavigationContainerRef<RootStackParamList>();
  const { isAuthenticated, isLoading } = useAuthState();
  const prevAuthRef = React.useRef<boolean | null>(null);
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const lastHandledShareRef = React.useRef<string | null>(null);

  // Global cross-device real-time sync
  useUniversalSync(isAuthenticated);

  // Eager prewarm all database loading screens when authenticated
  useEffect(() => {
    if (isLoading) return;
    if (isAuthenticated) {
      prewarmAllStores({ force: true }).catch(() => {});
    } else {
      resetAllStores();
    }
  }, [isAuthenticated, isLoading]);

  // Wire the API adapter so onUnauthorized can navigate to Auth
  useEffect(() => {
    setNavigationRef(navRef);
  }, [navRef]);

  // Atomically reset navigation stack ONLY when auth state actually transitions
  useEffect(() => {
    if (!isLoading && navRef.isReady()) {
      if (prevAuthRef.current !== null && prevAuthRef.current !== isAuthenticated) {
        const targetRoute = isAuthenticated ? 'Main' : 'Auth';
        // Only auto-flush a guest onboarding draft when transitioning guest -> signed in
        if (prevAuthRef.current === false && isAuthenticated) {
          getOnboardingDraft()
            .then(async (draft) => {
              if (!draft || draft.step < 4) return;
              const { updatedUser } = await flushOnboardingDraftToBackend({
                api,
                closetStore,
                currentUser: userStore.getSnapshot?.()?.user || null,
                draft,
                t,
              });
              if (updatedUser) userStore.setUser(updatedUser);
              prewarmAllStores({ force: true }).catch(() => {});
            })
            .catch(() => {});
        }
        navRef.reset({
          index: 0,
          routes: [{ name: targetRoute }],
        });
      }
      prevAuthRef.current = isAuthenticated;
    }
  }, [isAuthenticated, isLoading, navRef]);

  // Handle incoming Android/iOS Share Sheet intents imperatively via navRef
  // (never via React Navigation `linking`, which caused post-OAuth black screen).
  useEffect(() => {
    if (isLoading || !isAuthenticated || !hasShareIntent || !navRef.isReady()) {
      return;
    }

    const imageFile = shareIntent.files?.find(
      (f) =>
        (f.mimeType && f.mimeType.startsWith('image/')) ||
        /\.(png|jpe?g|webp|heic|heif)$/i.test(f.fileName || f.path || ''),
    );
    const rawLink = shareIntent.webUrl || extractUrlFromText(shareIntent.webUrl || '', shareIntent.text || '');
    const cleanUrl = rawLink && /^https?:\/\//i.test(rawLink) ? rawLink : '';
    const title = shareIntent.meta?.title || undefined;

    // Ignore DressApp OAuth callbacks if ever routed here
    if ((shareIntent.webUrl || shareIntent.text || '').includes('dressapp://auth/callback')) {
      resetShareIntent();
      return;
    }

    if (!imageFile?.path && !cleanUrl) {
      resetShareIntent();
      return;
    }

    const shareKey = `${imageFile?.path || ''}|${cleanUrl}|${title || ''}`;
    if (lastHandledShareRef.current === shareKey) {
      return;
    }
    lastHandledShareRef.current = shareKey;

    const timer = setTimeout(() => {
      if (navRef.isReady()) {
        navRef.navigate('Main', {
          screen: 'MeTab',
          params: {
            screen: 'ShoppingAssistant',
            params: {
              initialUrl: cleanUrl || undefined,
              initialTitle: title,
              initialImageUri: imageFile?.path || undefined,
            },
          },
        });
      }
      resetShareIntent();
      lastHandledShareRef.current = null;
    }, 120);

    return () => clearTimeout(timer);
  }, [isLoading, isAuthenticated, hasShareIntent, shareIntent, navRef, resetShareIntent]);

  if (isLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color="#1F5C45" />
        <Text style={styles.loadingText}>
          {t('common.loadingDressApp', { defaultValue: 'Loading DressApp…' })}
        </Text>
      </View>
    );
  }

  return (
    <NavigationContainer ref={navRef}>
      <Root.Navigator screenOptions={{ headerShown: false, animation: 'fade' }}>
        {isAuthenticated ? (
          <Root.Screen name="Main" component={MainTabs} />
        ) : (
          <Root.Screen name="Auth" component={AuthStack} />
        )}
      </Root.Navigator>
      <WorkProgressFloater />
      <WorkBatchDoneToast />
      <HelpModal />
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    backgroundColor: '#FAF8F5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontSize: 16,
    color: '#666',
  },
});
