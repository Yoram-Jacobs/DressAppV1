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
import OnboardingScreen from '@mobile/screens/auth/OnboardingScreen';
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
  hasCompletedOnboarding,
  addOnboardingCompleteListener,
} from '@mobile/lib/onboarding/onboardingStore';

const Root = createNativeStackNavigator<RootStackParamList>();

type OnboardingGateState = 'idle' | 'checking' | 'needed' | 'done';

export function RootNavigator() {
  const { t } = useTranslation();
  const navRef = useNavigationContainerRef<RootStackParamList>();
  const { isAuthenticated, isLoading } = useAuthState();
  const [onboardingState, setOnboardingState] = React.useState<OnboardingGateState>('idle');
  const prevAuthRef = React.useRef<boolean | null>(null);
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const lastHandledShareRef = React.useRef<string | null>(null);

  // Global cross-device real-time sync
  useUniversalSync(isAuthenticated);

  // Exit OnboardingGate immediately once a new user completes Step 4.
  useEffect(() => {
    return addOnboardingCompleteListener(() => {
      setOnboardingState('done');
    });
  }, []);

  // Gate every sign-in / app boot:
  //   1) If a guest completed Step 4 before OAuth, flush that draft first → Home.
  //   2) Check backend user profile + closet count:
  //        - New account (not completed onboarding) → OnboardingGate walkthrough.
  //        - Existing completed account → Main (initial screen: Home).
  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      setOnboardingState('idle');
      resetAllStores();
      return;
    }

    let cancelled = false;
    setOnboardingState('checking');

    (async () => {
      try {
        // 1. Flush pending Step 4 guest draft immediately after OAuth sign-in
        const draft = await getOnboardingDraft();
        if (draft && draft.step >= 4) {
          const { updatedUser } = await flushOnboardingDraftToBackend({
            api,
            closetStore,
            currentUser: userStore.getSnapshot?.()?.user || null,
            draft,
            t,
          });
          if (updatedUser) userStore.setUser(updatedUser);
          if (!cancelled) {
            prewarmAllStores({ force: true }).catch(() => {});
            setOnboardingState('done');
          }
          return;
        }

        // 2. Fetch fresh user + closet presence to detect new vs returning accounts
        const [meRes, closetRes] = await Promise.allSettled([
          api.getMe(),
          api.listCloset({ limit: 1 }),
        ]);

        const me = meRes.status === 'fulfilled' ? meRes.value : null;
        if (me) userStore.setUser(me);

        // Fail open on transient network error so offline returning users aren't blocked
        if (!me) {
          if (!cancelled) {
            prewarmAllStores({ force: true }).catch(() => {});
            setOnboardingState('done');
          }
          return;
        }

        const closetTotal =
          closetRes.status === 'fulfilled'
            ? Number(closetRes.value?.total ?? closetRes.value?.items?.length ?? 0)
            : 0;
        const completed = await hasCompletedOnboarding(me, closetTotal > 0);

        if (!cancelled) {
          prewarmAllStores({ force: true }).catch(() => {});
          setOnboardingState(completed ? 'done' : 'needed');
        }
      } catch {
        if (!cancelled) {
          prewarmAllStores({ force: true }).catch(() => {});
          setOnboardingState('done');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, isLoading]);

  // Wire the API adapter so onUnauthorized can navigate to Auth
  useEffect(() => {
    setNavigationRef(navRef);
  }, [navRef]);

  // Keep prevAuthRef synced cleanly; root screen switching is driven declaratively by
  // isAuthenticated + onboardingState below so new accounts never flash Home/Closet.
  useEffect(() => {
    if (!isLoading) {
      prevAuthRef.current = isAuthenticated;
    }
  }, [isAuthenticated, isLoading]);

  // Handle incoming Android/iOS Share Sheet intents imperatively via navRef
  // (never via React Navigation `linking`, which caused post-OAuth black screen).
  useEffect(() => {
    if (isLoading || !isAuthenticated || onboardingState !== 'done' || !hasShareIntent || !navRef.isReady()) {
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
  }, [isLoading, isAuthenticated, onboardingState, hasShareIntent, shareIntent, navRef, resetShareIntent]);

  if (isLoading || (isAuthenticated && (onboardingState === 'idle' || onboardingState === 'checking'))) {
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
        {!isAuthenticated ? (
          <Root.Screen name="Auth" component={AuthStack} />
        ) : onboardingState === 'needed' ? (
          <Root.Screen name="OnboardingGate" component={OnboardingScreen} />
        ) : (
          <Root.Screen name="Main" component={MainTabs} />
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
