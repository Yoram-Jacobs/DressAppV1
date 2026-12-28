import { Outlet, Navigate, useLocation } from 'react-router-dom';
import { useEffect, useState, useRef, lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { TopNav } from '@/components/TopNav';
import { BottomTabs } from '@/components/BottomTabs';
import { LanguageSync } from '@/components/LanguageSync';
import { LocationBanner } from '@/components/LocationBanner';
import { useAuth } from '@/lib/auth';
import { closetStore } from '@/lib/closetStore';
import { prewarmMarketplace, resetMarketplace } from '@/lib/marketplaceStore';
import { prewarmExperts, resetExperts } from '@/lib/expertsStore';
import { prewarmSuitcase, resetSuitcase } from '@/lib/suitcaseStore';
import { outfitStore } from '@/lib/outfitStore';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import LoginClosetReminderModal from '@/components/LoginClosetReminderModal';
import { useClosetStore } from '@/lib/useClosetStore';
import { Footer } from '@/components/Footer';
import { ScrollToTop } from '@/components/ScrollToTop';
import { hasCompletedOnboarding } from '@/lib/onboardingConstants';
import { useTierLimits } from '@/hooks/useTierLimits';

const OnboardingMigrationModal = lazy(() => import('@/components/OnboardingMigrationModal'));

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export const AppLayout = () => {
  const location = useLocation();
  const { t } = useTranslation();
  const [routeAnnouncement, setRouteAnnouncement] = useState('');

  useEffect(() => {
    const p = location.pathname;
    let pageLabel = t('brand', { defaultValue: 'DressApp' });
    if (p.startsWith('/closet')) pageLabel = t('nav.closet', { defaultValue: 'Closet' });
    else if (p.startsWith('/stylist')) pageLabel = t('nav.stylist', { defaultValue: 'Stylist' });
    else if (p.startsWith('/market') || p.startsWith('/listings')) pageLabel = t('nav.market', { defaultValue: 'Market' });
    else if (p.startsWith('/experts')) pageLabel = t('nav.experts', { defaultValue: 'Experts' });
    else if (p.startsWith('/pricing')) pageLabel = t('nav.pricing', { defaultValue: 'Pricing' });
    else if (p.startsWith('/profile')) pageLabel = t('nav.profile', { defaultValue: 'Profile' });
    else if (p.startsWith('/suitcase')) pageLabel = t('nav.suitcase', { defaultValue: 'Suitcase' });
    else if (p.startsWith('/stats')) pageLabel = t('nav.stats', { defaultValue: 'Wardrobe Insights' });
    else if (p.startsWith('/trends')) pageLabel = t('nav.trends', { defaultValue: 'Trend Scout' });
    else if (p.startsWith('/admin')) pageLabel = t('nav.admin', { defaultValue: 'Admin' });
    else if (p.startsWith('/home') || p === '/') pageLabel = t('nav.home', { defaultValue: 'Home' });
    const brandName = t('brand', { defaultValue: 'DressApp' });
    const nextTitle = pageLabel === brandName ? brandName : `${pageLabel} — ${brandName}`;
    document.title = nextTitle;
    setRouteAnnouncement(pageLabel);
  }, [location.pathname, t]);
  const { user, loading, refresh } = useAuth();
  const { canAccessMigration } = useTierLimits();
  const lastPushSyncKeyRef = useRef(null);
  const { items, total, isLoaded, error: closetError } = useClosetStore();
  const [dismissedLoginReminder, setDismissedLoginReminder] = useState(() => {
    return sessionStorage.getItem('dressapp_dismissed_login_reminder') === 'true';
  });
  const [dismissedMigration, setDismissedMigration] = useState(() => {
    return sessionStorage.getItem('dressapp_dismissed_migration') === 'true';
  });

  const handleDismissMigration = (flag = 'New') => {
    setDismissedMigration(true);
    try {
      sessionStorage.setItem('dressapp_dismissed_migration', 'true');
    } catch { /* noop */ }
    api.updateMigrationFlag({ migration_flag: flag }).catch(() => {});
    refresh().catch(() => {});
  };

  // Eager warm-up for closet, marketplace browse + my-listings,
  // experts directory, and traveling suitcase.
  useEffect(() => {
    if (loading) return;
    if (user) {
      closetStore.prewarm().catch(() => { });
      prewarmMarketplace(user.id).catch(() => { });
      prewarmExperts().catch(() => { });
      prewarmSuitcase().catch(() => { });
      outfitStore.prewarm().catch(() => { });
    } else {
      closetStore.reset();
      resetMarketplace();
      resetExperts();
      resetSuitcase();
      outfitStore.reset();
    }
  }, [user, loading]);

  // Tab visibility revalidation to keep devices in sync (Closet, Suitcase, and User Listings)
  useEffect(() => {
    if (loading || !user) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        closetStore.incrementalSync().catch(() => { });
        prewarmSuitcase().catch(() => { });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [user, loading]);

  // Web Push device synchronization logic
  useEffect(() => {
    if (loading || !user) return;

    if ('serviceWorker' in navigator && 'PushManager' in window) {
      navigator.serviceWorker.ready.then(async (reg) => {
        try {
          let sub = await reg.pushManager.getSubscription();
          const endpoint = sub?.endpoint || 'no-sub';
          const permission = typeof Notification !== 'undefined' ? Notification.permission : 'default';
          const syncKey = `${user.id}:${endpoint}:${permission}`;
          if (lastPushSyncKeyRef.current === syncKey) {
            return;
          }

          const res = await api.getVapidKey();
          const pubKey = urlBase64ToUint8Array(res.public_key);

          const registerSub = async (subscription) => {
            try {
              await api.subscribeWebPush(subscription.toJSON());
              lastPushSyncKeyRef.current = syncKey;
            } catch (err) {
              console.warn('Failed to register web push on server', err);
            }
          };

          // If there is an existing subscription, verify if its key matches the current VAPID public key
          if (sub && sub.options && sub.options.applicationServerKey) {
            try {
              const currentSubKey = new Uint8Array(sub.options.applicationServerKey);
              let match = currentSubKey.length === pubKey.length;
              if (match) {
                for (let i = 0; i < pubKey.length; i++) {
                  if (currentSubKey[i] !== pubKey[i]) {
                    match = false;
                    break;
                  }
                }
              }
              if (!match) {
                console.log("VAPID public key changed. Unsubscribing old subscription...");
                await sub.unsubscribe();
                sub = null;
              }
            } catch (e) {
              console.warn("Error checking VAPID key mismatch:", e);
            }
          }

          if (sub) {
            await registerSub(sub);
          } else if (
            Notification.permission === 'granted' ||
            (user?.scheduler_settings?.enabled && Notification.permission === 'default')
          ) {
            if (Notification.permission === 'default') {
              const permission = await Notification.requestPermission();
              if (permission !== 'granted') return;
            }
            sub = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: pubKey,
            });
            await registerSub(sub);
          } else {
            lastPushSyncKeyRef.current = syncKey;
          }
        } catch (err) {
          console.warn('Auto Web Push subscription failed', err);
        }
      });
    }
  }, [user, loading]);

  const hasClosetItems = (items && items.length > 0) || (total > 0);

  if (loading) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-text-brand" />
      </div>
    );
  }

  const isPricingPage = location.pathname === '/pricing';
  const isClosetPage = location.pathname === '/closet';
  const isPublicBrowsePage =
    location.pathname === '/' ||
    location.pathname === '/home' ||
    location.pathname === '/about' ||
    location.pathname === '/pricing';
  const needsOnboardingSetup =
    !isPublicBrowsePage &&
    isLoaded &&
    !closetError &&
    user &&
    !hasClosetItems &&
    !hasCompletedOnboarding(user, hasClosetItems);

  if (needsOnboardingSetup) {
    return <Navigate to="/onboarding" state={{ from: location }} replace />;
  }

  // Only show migration auto-prompt for paid users (Manager/Professional) outside /closet
  // (on /closet, the interactive ClosetGuidedTour handles onboarding and discovery)
  const showOnboardingMigration =
    canAccessMigration &&
    !isClosetPage &&
    !dismissedMigration &&
    !isPricingPage &&
    isLoaded &&
    !closetError &&
    user &&
    !user.migration_flag &&
    !hasClosetItems;

  const showLoginReminder =
    !isClosetPage &&
    isLoaded &&
    !closetError &&
    user &&
    user.migration_flag &&
    !hasClosetItems &&
    !dismissedLoginReminder &&
    !showOnboardingMigration;

  return (
    <div className="page-shell">
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {routeAnnouncement}
      </div>
      <LanguageSync />
      <TopNav />
      <LocationBanner />
      <main id="main-content" tabIndex={-1} className="flex-1 min-w-0">
        <Outlet />
      </main>
      <BottomTabs />
      <Footer />
      {/* Onboarding Migration Question Modal — Paid Tiers only */}
      {showOnboardingMigration && (
        <Suspense fallback={null}>
          <OnboardingMigrationModal
            isOpen={true}
            onClose={() => handleDismissMigration('New')}
            onFlagUpdated={(flag) => handleDismissMigration(flag || 'New')}
          />
        </Suspense>
      )}

      {/* Login 0-Item Closet Reminder Modal */}
      {showLoginReminder && (
        <LoginClosetReminderModal
          isOpen={true}
          user={user}
          onClose={() => {
            setDismissedLoginReminder(true);
            sessionStorage.setItem('dressapp_dismissed_login_reminder', 'true');
          }}
        />
      )}
      {/* <!-- back-to-top-button --> */}
      <ScrollToTop hasBottomTabs={true} resetKey={location.pathname + location.search} />
    </div>
  );
};
