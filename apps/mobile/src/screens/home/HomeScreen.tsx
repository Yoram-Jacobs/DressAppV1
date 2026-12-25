/**
 * apps/mobile/src/screens/home/HomeScreen.tsx
 *
 * Mobile Homepage — full visual, structural, and interactive parity with apps/web/src/pages/Home.jsx.
 *
 * Sections (matching web section order & alternating card/sand editorial bands):
 *   1. Safe-area top bar (back button, DressApp wordmark, LanguagePicker, HelpFloater)
 *   2. Hero banner (sand): eyebrow, greeting, CTAs, weather/calendar chips,
 *      auto-spinning 3-slide fashion hero carousel (4200ms), live Today's Look preview
 *   3. KPI strip (Pieces in Closet, Active Listings, Platform Fee)
 *   4. How It Works (white): 4-step 2×2 grid
 *   5. Digital Closet (sand): live 3-card cutout showcase + Recently Added 4-thumb strip
 *   6. Wardrobe Migration Agent (white): interactive 3-step MigrationStepShowcase
 *      wired to native ImportWardrobeSection modal (Screenshots/Video + WebView Scanner)
 *   7. Shopping Assistant (sand): interactive 3-step showcase -> ShoppingHub
 *   8. AI Stylist Showcase (white): live chat mockup card + speed badge + CTAs
 *   9. Circular Marketplace (sand): inline stat bar + AUTO-SPINNING carousel (2500ms)
 *      with prev/next arrows, Buy/Swap/Donate buttons, object-safe location formatting,
 *      and dark pill feeNotice bar
 *  10. Trend-Scout (white): AUTO-SPINNING editorial carousel (2500ms) + prev/next arrows
 *  11. Experts & Stylists (sand): live approved experts horizontal strip
 *  12. AdTicker + MobileFooter + ScrollToTopFloater
 *
 * Zero hardcoded user-facing strings — reuses existing 13-language keys from packages/i18n.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  I18nManager,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, radii, shadows, spacing } from '@mobile/theme/tokens';
import { api } from '@mobile/lib/api';
import { toCountryCode } from '@mobile/lib/country';
import { getItemImageUrl, resolveImageUrl } from '@mobile/lib/imageUtils';
import { labelForCategory, labelForColor, labelForProfession, labelForSubCategory } from '@mobile/lib/taxonomy';
import {
  useClosetStore,
  useDailySuggestionsStore,
  useExpertsStore,
  useMarketplaceStore,
  useTrendScoutStore,
  useUserStore,
} from '@mobile/lib/stores';
import { LanguagePicker } from '@mobile/components/LanguagePicker';
import { HelpFloater } from '@mobile/components/help';
import { AdTicker } from '@mobile/components/AdTicker';
import { MobileFooter, ScrollToTopFloater } from '@mobile/components/common';
import { MigrationStepShowcase } from '@mobile/components/home/MigrationStepShowcase';
import { ImportWardrobeSection } from '@mobile/components/profile/ImportWardrobeSection';
import { useScreenScrollRestoration } from '@mobile/hooks/useScreenScrollRestoration';
import type { MainTabsParamList, MeStackParamList } from '@mobile/navigation/types';
import type { ListingItem } from '@mobile/lib/stores/marketplaceStore';
import type { ExpertItem } from '@mobile/lib/stores/expertsStore';

type HomeNavProp = CompositeNavigationProp<
  NativeStackNavigationProp<MeStackParamList, 'Home'>,
  BottomTabNavigationProp<MainTabsParamList>
>;

interface TrendCard {
  id?: string;
  bucket?: string;
  category?: string;
  label?: string;
  headline?: string;
  title?: string;
  summary?: string;
  image_url?: string;
  source_url?: string;
  source_name?: string;
  date?: string;
  gender?: string;
  is_local?: boolean;
}

interface MarketDisplayItem {
  id: string;
  badge: string;
  title: string;
  price: string;
  condition: string;
  location: string;
  imageUri?: string;
  fallbackImage: number;
  isLive: boolean;
}

// Local web-parity assets (resized/optimized in assets/home/)
const HERO_SLIDES: number[] = [
  require('../../../assets/home/slide1.webp'),
  require('../../../assets/home/slide2.webp'),
  require('../../../assets/home/slide3.webp'),
];

const MARKET_FALLBACK_IMAGES: number[] = [
  require('../../../assets/home/market1.jpg'),
  require('../../../assets/home/market2.jpg'),
  require('../../../assets/home/market3.jpg'),
  require('../../../assets/home/market4.jpg'),
];

const BUCKET_ICONS: Record<string, any> = {
  'ss26-runway': Lucide.Crown,
  street: Lucide.Footprints,
  sustainability: Lucide.Leaf,
  influencers: Lucide.Users,
  second_hand: Lucide.Recycle,
  recycling: Lucide.Recycle,
  news_flash: Lucide.Newspaper,
};
const DEFAULT_BUCKET_ICON = Lucide.Sparkles;

const HOW_IT_WORKS_STEPS = [
  { key: 'capture', num: '01', icon: Lucide.Camera },
  { key: 'analysis', num: '02', icon: Lucide.ScanSearch },
  { key: 'closet', num: '03', icon: Lucide.Layers },
  { key: 'styled', num: '04', icon: Lucide.Sparkles },
] as const;

const SHOPPING_STEPS = [
  { key: 'open', num: '01', icon: Lucide.Ruler },
  { key: 'connect', num: '02', icon: Lucide.Link2 },
  { key: 'match', num: '03', icon: Lucide.CheckCircle2 },
] as const;

const STYLIST_PREVIEW_TABS = [
  { id: 'chat', labelKey: 'home.stylistPreview.tabs.chat', labelDefault: 'Chat' },
  {
    id: 'outfitPlanner',
    labelKey: 'home.stylistPreview.tabs.outfitPlanner',
    labelDefault: 'Outfit Planner',
  },
  {
    id: 'dailySuggestion',
    labelKey: 'home.stylistPreview.tabs.dailySuggestion',
    labelDefault: 'Daily Suggestion',
  },
] as const;

const STYLIST_PREVIEW_CHIPS = [
  {
    id: 'dailySuggestion',
    labelKey: 'home.stylistPreview.chips.dailySuggestion',
    labelDefault: 'Daily Suggestion',
    icon: Lucide.Sparkles,
  },
  {
    id: 'planEventOutfit',
    labelKey: 'home.stylistPreview.chips.planEventOutfit',
    labelDefault: 'Plan Event Outfit',
    icon: Lucide.Calendar,
  },
  {
    id: 'trendScout',
    labelKey: 'home.stylistPreview.chips.trendScout',
    labelDefault: 'Trend-Scout',
    icon: Lucide.TrendingUp,
  },
] as const;

const FALLBACK_TREND_KEYS = ['fb1', 'fb2', 'fb3'] as const;
const FALLBACK_TREND_BUCKETS: Record<(typeof FALLBACK_TREND_KEYS)[number], string> = {
  fb1: 'ss26-runway',
  fb2: 'street',
  fb3: 'sustainability',
};

const HERO_AUTOPLAY_MS = 4200;
const CAROUSEL_AUTOPLAY_MS = 3000;
const CAROUSEL_RESUME_DELAY_MS = 4500;
const CARD_GAP = 12;
const CLOSET_TILE_WIDTH = 132;
const CLOSET_SNAP_INTERVAL = CLOSET_TILE_WIDTH + CARD_GAP;

function CardSeparator() {
  return <View style={{ width: CARD_GAP }} />;
}

/**
 * Converts a logical item index (0 = first card) to a native horizontal ScrollView x offset.
 * On Android/iOS with I18nManager.isRTL === true, x = 0 is the leftmost (end) edge and
 * x = maxScroll is the rightmost (start / item 0) edge.
 */
function logicalToScrollX(
  idx: number,
  span: number,
  maxScroll: number,
  isRTL: boolean
): number {
  const raw = Math.max(0, idx * span);
  if (!isRTL) {
    return maxScroll > 0 ? Math.min(maxScroll, raw) : raw;
  }
  if (maxScroll <= 0) return 0;
  return Math.max(0, maxScroll - raw);
}

/** Converts a native horizontal ScrollView x offset back to a logical item index. */
function scrollXToLogical(
  x: number,
  span: number,
  maxScroll: number,
  isRTL: boolean
): number {
  if (span <= 0) return 0;
  if (!isRTL) return Math.max(0, Math.round(x / span));
  if (maxScroll <= 0) return 0;
  return Math.max(0, Math.round((maxScroll - x) / span));
}

function formatPrice(item: ListingItem): string | null {
  if (item.listing_type === 'swap' || item.listing_type === 'donate') return null;
  if (typeof item.price_cents !== 'number' || item.price_cents <= 0) return null;
  const amount = item.price_cents / 100;
  const currency = (item.currency || 'USD').toUpperCase();
  const symbol =
    currency === 'ILS'
      ? '₪'
      : currency === 'EUR'
        ? '€'
        : currency === 'GBP'
          ? '£'
          : currency === 'USD'
            ? '$'
            : `${currency} `;
  return `${symbol}${amount % 1 === 0 ? amount.toFixed(0) : amount.toFixed(2)}`;
}

/** Formats string or { city, region, country } location objects safely (mirrors web 008fe054). */
function formatListingLocation(item: any): string {
  const rawLoc = item?.location || item?.seller_public?.location;
  if (typeof rawLoc === 'string' && rawLoc.trim()) {
    return rawLoc.trim();
  }
  if (rawLoc && typeof rawLoc === 'object') {
    const { city, region, country } = rawLoc as {
      city?: string;
      region?: string;
      country?: string;
    };
    const parts: string[] = [];
    if (city) parts.push(city);
    if (region && region !== city) parts.push(region);
    if (country) parts.push(country);
    const joined = parts.filter(Boolean).join(', ');
    if (joined) return joined;
  }
  if (typeof item?.city === 'string' && item.city.trim()) {
    return item.city.trim();
  }
  return 'Global';
}

export default function HomeScreen() {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const navigation = useNavigation<HomeNavProp>();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const { width: screenWidth } = useWindowDimensions();

  const isRTL = I18nManager.isRTL;
  const rowDir = isRTL ? 'row-reverse' : 'row';
  const textAlign = isRTL ? 'right' : 'left';
  const writingDirection = isRTL ? 'rtl' : 'ltr';
  const BackIcon = isRTL ? Lucide.ChevronRight : Lucide.ChevronLeft;
  const ForwardIcon = isRTL ? Lucide.ArrowLeft : Lucide.ArrowRight;
  const PrevChevron = isRTL ? Lucide.ChevronRight : Lucide.ChevronLeft;
  const NextChevron = isRTL ? Lucide.ChevronLeft : Lucide.ChevronRight;
  const language = i18n.language || 'en';

  const { user } = useUserStore();
  const closet = useClosetStore({ prewarm: true });
  const trendStore = useTrendScoutStore({ prewarm: true });
  const marketplace = useMarketplaceStore({ prewarm: true });
  const expertsStore = useExpertsStore({ prewarm: true });
  const dailyStore = useDailySuggestionsStore();

  const [refreshing, setRefreshing] = useState(false);
  const [activeShopStep, setActiveShopStep] = useState<number>(0);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [appActive, setAppActive] = useState(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
  );

  // Migration Agent modal bridge -> reuses ImportWardrobeSection directly
  const [migrationAppName, setMigrationAppName] = useState<string | null>(null);
  const [migrationOpenToken, setMigrationOpenToken] = useState<number>(0);
  const handleLaunchMigration = useCallback((appName: string) => {
    setMigrationAppName(appName);
    setMigrationOpenToken((tok) => tok + 1);
  }, []);

  // Carousel sizing (responsive for phones & tablets)
  const heroSlideWidth = Math.max(240, screenWidth - spacing[4] * 2);
  const marketCardWidth = Math.min(310, Math.round(screenWidth * 0.78));
  const marketSnapInterval = marketCardWidth + CARD_GAP;
  const trendCardWidth = Math.min(320, Math.round(screenWidth * 0.82));
  const trendSnapInterval = trendCardWidth + CARD_GAP;

  // Track foreground state so auto-carousels pause in background
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      setAppActive(state !== 'background' && state !== 'inactive');
    });
    return () => sub.remove();
  }, []);

  const canAutoPlay = isFocused && appActive;

  // ── Digital Closet Carousel state ───────────────────────────────────
  const closetListRef = useRef<FlatList<any>>(null);
  const closetIndexRef = useRef(0);
  const closetPausedRef = useRef(false);
  const closetResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closetWrapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closetContentWRef = useRef(0);
  const closetViewWRef = useRef(0);

  // ── Hero Banner Carousel state ──────────────────────────────────────
  const heroListRef = useRef<FlatList<number>>(null);
  const heroIndexRef = useRef(0);
  const [heroIndex, setHeroIndex] = useState(0);
  const heroPausedRef = useRef(false);
  const heroResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heroContentWRef = useRef(0);
  const heroViewWRef = useRef(0);

  // ── Marketplace Carousel state ──────────────────────────────────────
  const marketListRef = useRef<FlatList<MarketDisplayItem>>(null);
  const marketIndexRef = useRef(0);
  const [marketIndex, setMarketIndex] = useState(0);
  const marketPausedRef = useRef(false);
  const marketResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const marketWrapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const marketContentWRef = useRef(0);
  const marketViewWRef = useRef(0);

  // ── Trend-Scout Carousel state ──────────────────────────────────────
  const trendListRef = useRef<FlatList<TrendCard>>(null);
  const trendIndexRef = useRef(0);
  const [trendIndex, setTrendIndex] = useState(0);
  const trendPausedRef = useRef(false);
  const trendResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trendContentWRef = useRef(0);
  const trendViewWRef = useRef(0);

  useEffect(() => {
    return () => {
      if (closetResumeTimerRef.current) clearTimeout(closetResumeTimerRef.current);
      if (closetWrapTimerRef.current) clearTimeout(closetWrapTimerRef.current);
      if (heroResumeTimerRef.current) clearTimeout(heroResumeTimerRef.current);
      if (marketResumeTimerRef.current) clearTimeout(marketResumeTimerRef.current);
      if (marketWrapTimerRef.current) clearTimeout(marketWrapTimerRef.current);
      if (trendResumeTimerRef.current) clearTimeout(trendResumeTimerRef.current);
    };
  }, []);

  const firstName =
    user?.first_name || (user?.display_name ? user.display_name.split(' ')[0] : '');
  const isAdmin =
    (user?.roles || []).includes('admin') || (user as any)?.role === 'admin';
  const userSex = (user?.sex || user?.gender || 'female').toLowerCase();
  const gender = userSex === 'male' ? 'male' : 'female';
  const country = toCountryCode(
    user?.address?.country_code ||
      (user as any)?.country_code ||
      (user as any)?.country
  );

  // Prewarm daily suggestion quietly once on mount
  useEffect(() => {
    if (!dailyStore.suggestion && !dailyStore.loading) {
      dailyStore.prewarm?.().catch?.(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.allSettled([
      closet.prewarm({ force: true }),
      trendStore.prewarm({ language, country, gender, force: true }),
      marketplace.fetchBrowse({}, { force: true }),
      expertsStore.prewarm(),
      dailyStore.prewarm?.(),
    ]);
    setRefreshing(false);
  };

  const handleAdminForceRefreshTrends = async () => {
    setRefreshing(true);
    try {
      await (api as any).trendsRefreshAdmin?.(true);
      await trendStore.prewarm({ language, country, gender, force: true });
    } catch {
      // ignore
    } finally {
      setRefreshing(false);
    }
  };

  const handleBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('ClosetTab', { screen: 'Closet' });
    }
  };

  const closetCount = closet.total || closet.items.length;

  const recentClosetItems = useMemo(() => {
    return (closet.items || []).filter((item: any) => Boolean(getItemImageUrl(item)));
  }, [closet.items]);

  const recentlyAddedThumbs = useMemo(() => recentClosetItems.slice(0, 4), [recentClosetItems]);
  const recentlyAddedMoreCount = Math.max(0, closetCount - recentlyAddedThumbs.length);

  // Marketplace items — live listings first, graceful fallback cards if empty
  const marketListings = useMemo<MarketDisplayItem[]>(() => {
    const live = (marketplace.browseItems || []).slice(0, 10);
    if (live.length > 0) {
      return live.map((item, idx) => {
        const priceStr = formatPrice(item);
        const typeBadge =
          item.listing_type === 'swap'
            ? t('home.marketplace.swap', { defaultValue: 'Swap' })
            : item.listing_type === 'donate'
              ? t('home.marketplace.donate', { defaultValue: 'Donate' })
              : t('home.marketplace.buy', { defaultValue: 'Buy' });
        const imgUri =
          resolveImageUrl(item.image_url) ||
          (item.thumbnail_data_url ? resolveImageUrl(item.thumbnail_data_url) : undefined);

        return {
          id: String(item.id || `live-${idx}`),
          badge: typeBadge,
          title: item.title || t('market.item', { defaultValue: 'Wardrobe Item' }),
          price:
            item.listing_type === 'swap' || item.listing_type === 'donate'
              ? typeBadge
              : priceStr || typeBadge,
          condition: item.condition || 'Good',
          location: formatListingLocation(item),
          imageUri: imgUri || undefined,
          fallbackImage: MARKET_FALLBACK_IMAGES[idx % MARKET_FALLBACK_IMAGES.length],
          isLive: true,
        };
      });
    }

    // Visual fallback matching web DEFAULT_MARKETPLACE_ITEMS when no live listings exist yet
    return [
      {
        id: 'fb-m1',
        badge: t('home.marketplace.buy', { defaultValue: 'Buy' }),
        title: t('market.item', { defaultValue: 'Tailored Wool Coat' }),
        price: '$85',
        condition: 'Like New',
        location: 'Global',
        fallbackImage: MARKET_FALLBACK_IMAGES[0],
        isLive: false,
      },
      {
        id: 'fb-m2',
        badge: t('home.marketplace.swap', { defaultValue: 'Swap' }),
        title: t('market.item', { defaultValue: 'Cashmere Knit Sweater' }),
        price: t('home.marketplace.swap', { defaultValue: 'Swap' }),
        condition: 'Good',
        location: 'Global',
        fallbackImage: MARKET_FALLBACK_IMAGES[1],
        isLive: false,
      },
      {
        id: 'fb-m3',
        badge: t('home.marketplace.buy', { defaultValue: 'Buy' }),
        title: t('market.item', { defaultValue: 'Classic Leather Boots' }),
        price: '$120',
        condition: 'Excellent',
        location: 'Global',
        fallbackImage: MARKET_FALLBACK_IMAGES[2],
        isLive: false,
      },
      {
        id: 'fb-m4',
        badge: t('home.marketplace.donate', { defaultValue: 'Donate' }),
        title: t('market.item', { defaultValue: 'Linen Summer Shirt' }),
        price: t('home.marketplace.donate', { defaultValue: 'Donate' }),
        condition: 'Good',
        location: 'Global',
        fallbackImage: MARKET_FALLBACK_IMAGES[3],
        isLive: false,
      },
    ];
  }, [marketplace.browseItems, t]);

  const marketCount =
    typeof marketplace.totalBrowse === 'number' && marketplace.totalBrowse > 0
      ? marketplace.totalBrowse
      : marketplace.browseItems.length;

  const featuredExperts = useMemo(() => {
    return (expertsStore.experts || []).slice(0, 8);
  }, [expertsStore.experts]);

  const fallbackTrends = useMemo<TrendCard[]>(
    () =>
      FALLBACK_TREND_KEYS.map((k) => ({
        id: k,
        bucket: FALLBACK_TREND_BUCKETS[k],
        label: t(`home.fallbackTrends.${k}.label`, { defaultValue: '' }),
        headline: t(`home.fallbackTrends.${k}.headline`, { defaultValue: '' }),
        summary: t(`home.fallbackTrends.${k}.summary`, { defaultValue: '' }),
      })),
    [t]
  );

  const trends: TrendCard[] =
    trendStore.cards && trendStore.cards.length > 0
      ? trendStore.cards.slice(0, 6)
      : fallbackTrends;

  // RTL-safe logical scrolling helper (handles Android/iOS inverted x in RTL)
  const scrollListToLogical = useCallback(
    (
      ref: React.RefObject<FlatList<any> | null>,
      idx: number,
      itemSpan: number,
      contentWRef: React.MutableRefObject<number>,
      viewWRef: React.MutableRefObject<number>,
      animated = true
    ) => {
      const maxScroll = Math.max(0, contentWRef.current - viewWRef.current);
      if (isRTL && maxScroll <= 0) return;
      const offset = logicalToScrollX(idx, itemSpan, maxScroll, isRTL);
      try {
        ref.current?.scrollToOffset({ offset, animated });
      } catch {
        // Ignore transient layout races
      }
    },
    [isRTL]
  );

  // Head-clone buffers so wrapping forward never whips backwards across all cards
  const closetCarouselData = useMemo(() => {
    if (recentClosetItems.length <= 3) return recentClosetItems;
    return [...recentClosetItems, ...recentClosetItems.slice(0, 4)];
  }, [recentClosetItems]);

  const marketCarouselData = useMemo(() => {
    if (marketListings.length <= 1) return marketListings;
    return [...marketListings, ...marketListings.slice(0, 2)];
  }, [marketListings]);

  // Auto-spin Digital Closet Carousel seamlessly across ALL closet items (RTL+LTR safe)
  useEffect(() => {
    const baseLen = recentClosetItems.length;
    if (!canAutoPlay || baseLen <= 1) return;
    const id = setInterval(() => {
      if (closetPausedRef.current) return;
      const maxScroll = Math.max(0, closetContentWRef.current - closetViewWRef.current);
      if (isRTL && maxScroll <= 0) return;
      const next = closetIndexRef.current + 1;
      closetIndexRef.current = next;
      scrollListToLogical(
        closetListRef,
        next,
        CLOSET_SNAP_INTERVAL,
        closetContentWRef,
        closetViewWRef,
        true
      );
      if (baseLen > 3 && next >= baseLen) {
        if (closetWrapTimerRef.current) clearTimeout(closetWrapTimerRef.current);
        closetWrapTimerRef.current = setTimeout(() => {
          const wrapped = next % baseLen;
          closetIndexRef.current = wrapped;
          scrollListToLogical(
            closetListRef,
            wrapped,
            CLOSET_SNAP_INTERVAL,
            closetContentWRef,
            closetViewWRef,
            false
          );
        }, 520);
      } else if (next >= baseLen) {
        closetIndexRef.current = 0;
      }
    }, CAROUSEL_AUTOPLAY_MS);
    return () => clearInterval(id);
  }, [canAutoPlay, isRTL, recentClosetItems.length, scrollListToLogical]);

  // Auto-spin Hero Banner (4200ms, matching web Home.jsx, RTL+LTR safe)
  useEffect(() => {
    if (!canAutoPlay || HERO_SLIDES.length <= 1) return;
    const id = setInterval(() => {
      if (heroPausedRef.current) return;
      const maxScroll = Math.max(0, heroContentWRef.current - heroViewWRef.current);
      if (isRTL && maxScroll <= 0) return;
      const next = (heroIndexRef.current + 1) % HERO_SLIDES.length;
      heroIndexRef.current = next;
      setHeroIndex(next);
      scrollListToLogical(heroListRef, next, heroSlideWidth, heroContentWRef, heroViewWRef, true);
    }, HERO_AUTOPLAY_MS);
    return () => clearInterval(id);
  }, [canAutoPlay, isRTL, heroSlideWidth, scrollListToLogical]);

  // Auto-spin Marketplace Carousel seamlessly (RTL+LTR safe, no whip-back jump)
  useEffect(() => {
    const baseLen = marketListings.length;
    if (!canAutoPlay || baseLen <= 1) return;
    const id = setInterval(() => {
      if (marketPausedRef.current) return;
      const maxScroll = Math.max(0, marketContentWRef.current - marketViewWRef.current);
      if (isRTL && maxScroll <= 0) return;
      const next = marketIndexRef.current + 1;
      marketIndexRef.current = next;
      setMarketIndex(next % baseLen);
      scrollListToLogical(
        marketListRef,
        next,
        marketSnapInterval,
        marketContentWRef,
        marketViewWRef,
        true
      );
      if (next >= baseLen) {
        if (marketWrapTimerRef.current) clearTimeout(marketWrapTimerRef.current);
        marketWrapTimerRef.current = setTimeout(() => {
          const wrapped = next % baseLen;
          marketIndexRef.current = wrapped;
          scrollListToLogical(
            marketListRef,
            wrapped,
            marketSnapInterval,
            marketContentWRef,
            marketViewWRef,
            false
          );
        }, 520);
      }
    }, CAROUSEL_AUTOPLAY_MS);
    return () => clearInterval(id);
  }, [canAutoPlay, isRTL, marketListings.length, marketSnapInterval, scrollListToLogical]);

  // Auto-spin Trend-Scout Carousel (RTL+LTR safe)
  useEffect(() => {
    if (!canAutoPlay || trends.length <= 1) return;
    const id = setInterval(() => {
      if (trendPausedRef.current) return;
      const maxScroll = Math.max(0, trendContentWRef.current - trendViewWRef.current);
      if (isRTL && maxScroll <= 0) return;
      const next = (trendIndexRef.current + 1) % trends.length;
      trendIndexRef.current = next;
      setTrendIndex(next);
      scrollListToLogical(trendListRef, next, trendSnapInterval, trendContentWRef, trendViewWRef, true);
    }, CAROUSEL_AUTOPLAY_MS);
    return () => clearInterval(id);
  }, [canAutoPlay, isRTL, trends.length, trendSnapInterval, scrollListToLogical]);

  const scheduleResume = (
    pausedRef: React.MutableRefObject<boolean>,
    timerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>
  ) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      pausedRef.current = false;
    }, CAROUSEL_RESUME_DELAY_MS);
  };

  const handleClosetStep = (delta: number) => {
    const baseLen = recentClosetItems.length;
    if (baseLen <= 1) return;
    closetPausedRef.current = true;
    const next = (closetIndexRef.current % baseLen + delta + baseLen) % baseLen;
    closetIndexRef.current = next;
    scrollListToLogical(closetListRef, next, CLOSET_SNAP_INTERVAL, closetContentWRef, closetViewWRef, true);
    scheduleResume(closetPausedRef, closetResumeTimerRef);
  };

  const onClosetScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const baseLen = recentClosetItems.length;
    if (baseLen <= 0) return;
    const maxScroll = Math.max(0, closetContentWRef.current - closetViewWRef.current);
    if (isRTL && maxScroll <= 0) {
      scheduleResume(closetPausedRef, closetResumeTimerRef);
      return;
    }
    const idx = scrollXToLogical(
      e.nativeEvent.contentOffset.x,
      CLOSET_SNAP_INTERVAL,
      maxScroll,
      isRTL
    );
    if (idx >= baseLen) {
      const wrapped = idx % baseLen;
      closetIndexRef.current = wrapped;
      scrollListToLogical(closetListRef, wrapped, CLOSET_SNAP_INTERVAL, closetContentWRef, closetViewWRef, false);
    } else if (idx >= 0) {
      closetIndexRef.current = idx;
    }
    scheduleResume(closetPausedRef, closetResumeTimerRef);
  };

  const handleMarketStep = (delta: number) => {
    const baseLen = marketListings.length;
    if (baseLen <= 1) return;
    marketPausedRef.current = true;
    const next = (marketIndexRef.current % baseLen + delta + baseLen) % baseLen;
    marketIndexRef.current = next;
    setMarketIndex(next);
    scrollListToLogical(marketListRef, next, marketSnapInterval, marketContentWRef, marketViewWRef, true);
    scheduleResume(marketPausedRef, marketResumeTimerRef);
  };

  const handleTrendStep = (delta: number) => {
    if (trends.length <= 1) return;
    trendPausedRef.current = true;
    const next = (trendIndexRef.current + delta + trends.length) % trends.length;
    trendIndexRef.current = next;
    setTrendIndex(next);
    scrollListToLogical(trendListRef, next, trendSnapInterval, trendContentWRef, trendViewWRef, true);
    scheduleResume(trendPausedRef, trendResumeTimerRef);
  };

  const onHeroScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const maxScroll = Math.max(0, heroContentWRef.current - heroViewWRef.current);
    if (!isRTL || maxScroll > 0) {
      const idx = scrollXToLogical(e.nativeEvent.contentOffset.x, heroSlideWidth, maxScroll, isRTL);
      if (idx >= 0 && idx < HERO_SLIDES.length) {
        heroIndexRef.current = idx;
        setHeroIndex(idx);
      }
    }
    scheduleResume(heroPausedRef, heroResumeTimerRef);
  };

  const onMarketScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const baseLen = marketListings.length;
    if (baseLen <= 0) return;
    const maxScroll = Math.max(0, marketContentWRef.current - marketViewWRef.current);
    if (isRTL && maxScroll <= 0) {
      scheduleResume(marketPausedRef, marketResumeTimerRef);
      return;
    }
    const idx = scrollXToLogical(
      e.nativeEvent.contentOffset.x,
      marketSnapInterval,
      maxScroll,
      isRTL
    );
    if (idx >= baseLen) {
      const wrapped = idx % baseLen;
      marketIndexRef.current = wrapped;
      setMarketIndex(wrapped);
      scrollListToLogical(marketListRef, wrapped, marketSnapInterval, marketContentWRef, marketViewWRef, false);
    } else if (idx >= 0) {
      marketIndexRef.current = idx;
      setMarketIndex(idx);
    }
    scheduleResume(marketPausedRef, marketResumeTimerRef);
  };

  const onTrendScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const maxScroll = Math.max(0, trendContentWRef.current - trendViewWRef.current);
    if (!isRTL || maxScroll > 0) {
      const idx = scrollXToLogical(e.nativeEvent.contentOffset.x, trendSnapInterval, maxScroll, isRTL);
      if (idx >= 0 && idx < trends.length) {
        trendIndexRef.current = idx;
        setTrendIndex(idx);
      }
    }
    scheduleResume(trendPausedRef, trendResumeTimerRef);
  };

  const suggestion = dailyStore.suggestion;
  const suggestionItems: any[] = useMemo(() => {
    if (!suggestion) return [];
    const list =
      Array.isArray(suggestion.items) && suggestion.items.length > 0
        ? suggestion.items
        : Array.isArray(suggestion.garments)
          ? suggestion.garments
          : [];
    return list.slice(0, 4);
  }, [suggestion]);

  const displayName =
    firstName || t('home.greetingFallback', { defaultValue: 'there' });

  const s = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  const topInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0
  );

  // Fast Scroll-to-Top & restoration
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const { onScroll: onRestorationScroll, scrollToTop: restorationScrollToTop } =
    useScreenScrollRestoration('Home', scrollViewRef);

  const handleScroll = (e: any) => {
    onRestorationScroll(e);
    const y = e?.nativeEvent?.contentOffset?.y ?? 0;
    if (y > 280 && !showScrollTop) {
      setShowScrollTop(true);
    } else if (y <= 280 && showScrollTop) {
      setShowScrollTop(false);
    }
  };

  const activeShopKey = SHOPPING_STEPS[activeShopStep]?.key ?? 'open';

  const openMarketListing = useCallback(
    (item: MarketDisplayItem) => {
      if (item.isLive) {
        navigation.navigate('MarketTab', {
          screen: 'ListingDetail',
          params: { listingId: item.id },
        });
      } else {
        navigation.navigate('MarketTab', { screen: 'Marketplace' });
      }
    },
    [navigation]
  );

  const renderClosetItem = useCallback(
    ({ item, index }: { item: any; index: number }) => {
      const uri = getItemImageUrl(item);
      const categoryText = labelForCategory(item.category, t) || '';
      const subLabel = item.sub_category
        ? labelForSubCategory(item.sub_category, t)
        : '';
      const label =
        (subLabel && subLabel !== String(item.sub_category).trim()
          ? subLabel
          : '') ||
        item.title ||
        item.name ||
        item.brand ||
        '';
      const colorText = item.color ? labelForColor(item.color, t) : '';
      const itemKey = String(item.id || `closet-${index}`);
      return (
        <TouchableOpacity
          style={s.closetTile}
          activeOpacity={0.82}
          onPress={() =>
            item.id
              ? navigation.navigate('ItemDetail', { itemId: String(item.id) })
              : navigation.navigate('ClosetTab', { screen: 'Closet' })
          }
          accessibilityRole="button"
        >
          <View style={s.closetTileImgWrap}>
            {uri ? (
              <Image
                source={{ uri }}
                recyclingKey={itemKey}
                transition={0}
                style={s.closetTileImg}
                contentFit="contain"
                cachePolicy="memory-disk"
              />
            ) : (
              <Lucide.Shirt size={28} color={colors.mutedFg} />
            )}
          </View>
          <Text
            style={[s.closetTileCat, { textAlign, writingDirection }]}
            numberOfLines={1}
          >
            {categoryText}
          </Text>
          <Text
            style={[s.closetTileLabel, { textAlign, writingDirection }]}
            numberOfLines={1}
          >
            {label}
          </Text>
          <Text
            style={[s.closetTileMeta, { textAlign, writingDirection }]}
            numberOfLines={1}
          >
            {colorText}
          </Text>
        </TouchableOpacity>
      );
    },
    [colors.mutedFg, navigation, s, t, textAlign, writingDirection]
  );

  return (
    <SafeAreaView style={[s.safe, { paddingTop: topInset }]} edges={['bottom']}>
      {/* ── Fixed Top Bar ─────────────────────────────────────────────── */}
      <View style={[s.topBar, { flexDirection: rowDir }]}>
        <View style={[s.topBarLeft, { flexDirection: rowDir }]}>
          <TouchableOpacity
            style={s.iconBtn}
            onPress={handleBack}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel={t('common.back', { defaultValue: 'Back' })}
          >
            <BackIcon size={22} color={colors.foreground} />
          </TouchableOpacity>
          <Text style={[s.brandWordmark, { color: colors.foreground }]}>
            Dress<Text style={{ color: colors.primary }}>App</Text>
          </Text>
        </View>

        <View style={[s.topBarRight, { flexDirection: rowDir }]}>
          <LanguagePicker testIdSuffix="home" />
          <HelpFloater screenTopic="overview" />
        </View>
      </View>

      <ScrollView
        ref={scrollViewRef}
        contentContainerStyle={s.scroll}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {/* ── 1. Hero Banner (sand — mirrors web #home) ─────────────── */}
        <View style={s.heroBand}>
          <View style={[s.eyebrowRow, { flexDirection: rowDir }]}>
            <Lucide.Sparkles size={13} color={colors.primary} />
            <Text
              style={[s.eyebrowText, { color: colors.primary, writingDirection }]}
              numberOfLines={1}
            >
              {t('home.eyebrow', {
                defaultValue: 'Personal wardrobe assistant for everyday outfits',
              })}
            </Text>
          </View>

          <Text
            style={[s.greeting, { textAlign, writingDirection }]}
            testID="home-greeting"
          >
            {t('home.greeting', { defaultValue: 'Good to see you,' })}{' '}
            <Text style={{ color: colors.primary }}>{displayName}</Text>
          </Text>

          <Text style={[s.stylistWarm, { textAlign, writingDirection }]}>
            {t('home.stylistWarmed', {
              defaultValue:
                'Your stylist is warmed up and your closet is one tap away.',
            })}
          </Text>

          {/* Primary CTAs */}
          <View style={[s.ctaRow, { flexDirection: rowDir }]}>
            <TouchableOpacity
              testID="home-ask-stylist-cta"
              style={[
                s.ctaBtn,
                s.ctaPrimary,
                { backgroundColor: colors.primary, flexDirection: rowDir },
              ]}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('StylistTab', { screen: 'Stylist' })}
              accessibilityRole="button"
            >
              <Lucide.Sparkles size={15} color="#FFFFFF" />
              <Text style={s.ctaPrimaryLabel} numberOfLines={1}>
                {t('home.askStylist', { defaultValue: 'Ask the stylist' })}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="home-closet-cta"
              style={[
                s.ctaBtn,
                s.ctaSecondary,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  flexDirection: rowDir,
                },
              ]}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('ClosetTab', { screen: 'Closet' })}
              accessibilityRole="button"
            >
              <Lucide.Shirt size={15} color={colors.primary} />
              <Text
                style={[s.ctaSecondaryLabel, { color: colors.foreground }]}
                numberOfLines={1}
              >
                {t('home.openCloset', { defaultValue: 'Open closet' })}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Auto-Spinning Hero Slide Carousel (matches web Swiper 4200ms) */}
          <View style={s.heroCarouselWrap}>
            <FlatList
              ref={heroListRef}
              data={HERO_SLIDES}
              keyExtractor={(_, idx) => `hero-slide-${idx}`}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              getItemLayout={(_, index) => ({
                length: heroSlideWidth,
                offset: heroSlideWidth * index,
                index,
              })}
              onContentSizeChange={(w) => {
                heroContentWRef.current = w;
              }}
              onLayout={(e) => {
                heroViewWRef.current = e.nativeEvent.layout.width;
              }}
              onScrollBeginDrag={() => {
                heroPausedRef.current = true;
                scheduleResume(heroPausedRef, heroResumeTimerRef);
              }}
              onScrollEndDrag={onHeroScrollEnd}
              onMomentumScrollEnd={onHeroScrollEnd}
              onScrollToIndexFailed={() => {}}
              renderItem={({ item }) => (
                <View style={{ width: heroSlideWidth, height: 220 }}>
                  <Image
                    source={item}
                    style={s.heroSlideImg}
                    contentFit="cover"
                    contentPosition="top"
                  />
                </View>
              )}
            />

            {/* Floating Weather / Calendar Pills */}
            <View style={[s.heroOverlayChips, { flexDirection: rowDir }]}>
              <View style={[s.heroFloatChip, { flexDirection: rowDir }]}>
                <Lucide.CloudSun size={12} color={colors.primary} />
                <Text style={s.heroFloatChipText}>
                  {typeof suggestion?.temperature === 'number'
                    ? `${Math.round(suggestion.temperature)}°C`
                    : t('home.weatherAware', { defaultValue: 'Weather-aware' })}
                </Text>
              </View>
              <View style={[s.heroFloatChip, { flexDirection: rowDir }]}>
                <Lucide.Calendar size={12} color={colors.primary} />
                <Text style={s.heroFloatChipText}>
                  {t('home.calendarSmart', { defaultValue: 'Calendar-smart' })}
                </Text>
              </View>
            </View>

            {/* Pagination Dots */}
            <View style={[s.heroDots, { flexDirection: rowDir }]}>
              {HERO_SLIDES.map((_, idx) => (
                <TouchableOpacity
                  key={`dot-${idx}`}
                  onPress={() => {
                    heroPausedRef.current = true;
                    heroIndexRef.current = idx;
                    setHeroIndex(idx);
                    scrollListToLogical(heroListRef, idx, heroSlideWidth, heroContentWRef, heroViewWRef, true);
                    scheduleResume(heroPausedRef, heroResumeTimerRef);
                  }}
                  style={[s.heroDot, idx === heroIndex && s.heroDotActive]}
                  accessibilityRole="button"
                  accessibilityLabel={t('home.showSlide', {
                    number: idx + 1,
                    defaultValue: `Show slide ${idx + 1}`,
                  })}
                />
              ))}
            </View>
          </View>

          {/* Today's Outfit Live Preview (when available) */}
          {suggestion ? (
            <TouchableOpacity
              style={[
                s.todayCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  flexDirection: rowDir,
                },
              ]}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('Outfits')}
              accessibilityRole="button"
            >
              <View style={s.todayInfo}>
                <Text
                  style={[s.todayLabel, { color: colors.primary, textAlign, writingDirection }]}
                  numberOfLines={1}
                >
                  {t('home.todaySuggestion', { defaultValue: "Today's suggestion" })}
                </Text>
                <Text
                  style={[s.todayTitle, { color: colors.foreground, textAlign, writingDirection }]}
                  numberOfLines={1}
                >
                  {suggestion.title ||
                    suggestion.name ||
                    t('home.aiStyledLook', { defaultValue: 'AI-styled look' })}
                </Text>
                {suggestion.weather_summary ? (
                  <Text
                    style={[s.todayMeta, { color: colors.mutedFg, textAlign, writingDirection }]}
                    numberOfLines={1}
                  >
                    {suggestion.weather_summary}
                  </Text>
                ) : null}
              </View>

              {suggestionItems.length > 0 ? (
                <View style={[s.todayThumbs, { flexDirection: rowDir }]}>
                  {suggestionItems.map((it: any, idx: number) => {
                    const uri = getItemImageUrl(it);
                    if (!uri) return null;
                    return (
                      <Image
                        key={it.id || idx}
                        source={{ uri }}
                        style={s.todayThumb}
                        contentFit="contain"
                        cachePolicy="memory-disk"
                      />
                    );
                  })}
                </View>
              ) : (
                <ForwardIcon size={18} color={colors.primary} />
              )}
            </TouchableOpacity>
          ) : null}

          {/* KPI Strip */}
          <View style={[s.kpiSection, { flexDirection: rowDir }]} testID="home-kpis">
            <TouchableOpacity
              style={s.kpiCard}
              activeOpacity={0.82}
              onPress={() => navigation.navigate('ClosetTab', { screen: 'Closet' })}
              testID="home-kpi-closet"
              accessibilityRole="button"
            >
              <Text style={[s.kpiLabel, { textAlign, writingDirection }]} numberOfLines={2}>
                {t('home.piecesInCloset', { defaultValue: 'PIECES IN CLOSET' })}
              </Text>
              <Text style={[s.kpiValue, { textAlign }]}>
                {closet.loading && !closetCount ? '…' : closetCount}
              </Text>
              <View style={[s.kpiLinkRow, { flexDirection: rowDir }]}>
                <Text style={s.kpiLink} numberOfLines={1}>
                  {t('home.openCloset', { defaultValue: 'Open closet' })}
                </Text>
                <ForwardIcon size={12} color={colors.primary} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={s.kpiCard}
              activeOpacity={0.82}
              onPress={() => navigation.navigate('MarketTab', { screen: 'Marketplace' })}
              testID="home-kpi-market"
              accessibilityRole="button"
            >
              <Text style={[s.kpiLabel, { textAlign, writingDirection }]} numberOfLines={2}>
                {t('home.activeListings', { defaultValue: 'ACTIVE LISTINGS' })}
              </Text>
              <Text style={[s.kpiValue, { textAlign }]}>
                {marketplace.loading && !marketCount ? '…' : marketCount}
              </Text>
              <View style={[s.kpiLinkRow, { flexDirection: rowDir }]}>
                <Text style={s.kpiLink} numberOfLines={1}>
                  {t('home.browseMarket', { defaultValue: 'Browse' })}
                </Text>
                <ForwardIcon size={12} color={colors.primary} />
              </View>
            </TouchableOpacity>

            <View style={s.kpiCard}>
              <Text style={[s.kpiLabel, { textAlign, writingDirection }]} numberOfLines={2}>
                {t('home.platformFee', { defaultValue: 'PLATFORM FEE' })}
              </Text>
              <Text style={[s.kpiValue, { textAlign }]}>7%</Text>
              <Text style={[s.kpiSub, { textAlign }]} numberOfLines={2}>
                {t('home.afterProcessing', { defaultValue: 'After processing' })}
              </Text>
            </View>
          </View>
        </View>

        {/* ── 2. How It Works (white — mirrors web #how-it-works) ───── */}
        <View style={[s.band, { backgroundColor: colors.card }]}>
          <View style={s.sectionCenterHeader}>
            <View style={[s.pillTag, { flexDirection: rowDir }]}>
              <View style={s.pillDot} />
              <Text style={s.pillTagText}>
                {t('home.howItWorks.tag', { defaultValue: 'How it works' })}
              </Text>
            </View>
            <Text style={[s.sectionTitleCenter]}>
              {t('home.howItWorks.heading', {
                defaultValue: 'Revolutionizing Wardrobe Management',
              })}
            </Text>
            <Text style={s.sectionDescCenter}>
              {t('home.howItWorks.description', {
                defaultValue: 'Four quick steps from closet photo to finished outfit.',
              })}
            </Text>
          </View>

          <View style={[s.stepsGrid, { flexDirection: rowDir }]}>
            {HOW_IT_WORKS_STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <View key={step.key} style={s.stepCard}>
                  <View style={[s.stepCardHeader, { flexDirection: rowDir }]}>
                    <View style={s.stepIconBox}>
                      <Icon size={18} color={colors.primary} />
                    </View>
                    <Text style={s.stepNum}>{step.num}</Text>
                  </View>
                  <Text style={[s.stepTitle, { textAlign, writingDirection }]}>
                    {t(`home.howItWorks.steps.${step.key}.title`)}
                  </Text>
                  <Text
                    style={[s.stepDesc, { textAlign, writingDirection }]}
                    numberOfLines={4}
                  >
                    {t(`home.howItWorks.steps.${step.key}.description`)}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* ── 3. Digital Closet Live Showcase (sand — mirrors web #closet) */}
        <View style={[s.band, { backgroundColor: colors.sand }]}>
          <View style={[s.sectionHeaderRow, { flexDirection: rowDir }]}>
            <View style={{ flex: 1 }}>
              <View style={[s.pillTag, { flexDirection: rowDir, alignSelf: isRTL ? 'flex-end' : 'flex-start' }]}>
                <View style={s.pillDot} />
                <Text style={s.pillTagText}>
                  {t('home.closet.tag', { defaultValue: 'Your Digital Wardrobe' })}
                </Text>
              </View>
              <Text style={[s.sectionTitle, { textAlign, writingDirection }]}>
                {t('home.closet.heading', { defaultValue: 'Every Piece Finds Its Place' })}
              </Text>
            </View>
          </View>

          <Text style={[s.sectionDesc, { textAlign, writingDirection }]}>
            {t('home.closet.description1', {
              defaultValue:
                'Photograph anything you own. DressApp reads the fabric, cut, and color, and files it away so you can find it when you need it.',
            })}
          </Text>

          {recentClosetItems.length > 0 ? (
            <>
              <View style={s.carouselContainer}>
                <FlatList
                  ref={closetListRef}
                  data={closetCarouselData}
                  keyExtractor={(item: any, idx: number) => `${String(item.id || 'closet')}-${idx}`}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  decelerationRate="normal"
                  initialNumToRender={7}
                  maxToRenderPerBatch={6}
                  windowSize={7}
                  removeClippedSubviews={false}
                  contentContainerStyle={s.carouselContent}
                  ItemSeparatorComponent={CardSeparator}
                  getItemLayout={(_, index) => ({
                    length: CLOSET_SNAP_INTERVAL,
                    offset: CLOSET_SNAP_INTERVAL * index,
                    index,
                  })}
                  onContentSizeChange={(w) => {
                    closetContentWRef.current = w;
                  }}
                  onLayout={(e) => {
                    closetViewWRef.current = e.nativeEvent.layout.width;
                  }}
                  onScrollBeginDrag={() => {
                    closetPausedRef.current = true;
                    if (closetWrapTimerRef.current) clearTimeout(closetWrapTimerRef.current);
                    scheduleResume(closetPausedRef, closetResumeTimerRef);
                  }}
                  onScrollEndDrag={onClosetScrollEnd}
                  onMomentumScrollEnd={onClosetScrollEnd}
                  onScrollToIndexFailed={() => {}}
                  renderItem={renderClosetItem}
                />

                {recentClosetItems.length > 1 ? (
                  <>
                    <TouchableOpacity
                      style={[s.carouselArrow, s.carouselArrowStart]}
                      onPress={() => handleClosetStep(-1)}
                      accessibilityRole="button"
                      accessibilityLabel={t('home.marketplace.prevAria', {
                        defaultValue: 'Previous slide',
                      })}
                    >
                      <PrevChevron size={18} color="#FFFFFF" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[s.carouselArrow, s.carouselArrowEnd]}
                      onPress={() => handleClosetStep(1)}
                      accessibilityRole="button"
                      accessibilityLabel={t('home.marketplace.nextAria', {
                        defaultValue: 'Next slide',
                      })}
                    >
                      <NextChevron size={18} color="#FFFFFF" />
                    </TouchableOpacity>
                  </>
                ) : null}
              </View>

              {/* Recently added mini-row matching web home.closet.recentlyAdded */}
              <View style={[s.recentBar, { flexDirection: rowDir }]}>
                <Text style={s.recentBarLabel}>
                  {t('home.closet.recentlyAdded', { defaultValue: 'Recently added' })}
                </Text>
                <View style={[s.recentThumbsRow, { flexDirection: rowDir }]}>
                  {recentlyAddedThumbs.map((it: any, i: number) => {
                    const uri = getItemImageUrl(it);
                    return (
                      <View key={it.id || i} style={s.recentThumbWrap}>
                        {uri ? (
                          <Image
                            source={{ uri }}
                            style={s.recentThumbImg}
                            contentFit="contain"
                            cachePolicy="memory-disk"
                          />
                        ) : null}
                      </View>
                    );
                  })}
                  {recentlyAddedMoreCount > 0 ? (
                    <View style={s.recentMoreBadge}>
                      <Text style={s.recentMoreText}>+{recentlyAddedMoreCount}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </>
          ) : (
            <TouchableOpacity
              style={[s.emptyStripCard, { flexDirection: rowDir }]}
              onPress={() => navigation.navigate('ClosetTab', { screen: 'ClosetAdd' })}
              accessibilityRole="button"
            >
              <Lucide.PlusCircle size={22} color={colors.primary} />
              <Text style={[s.emptyStripText, { textAlign, writingDirection }]}>
                {t('home.addItemsToClosetTitle', {
                  defaultValue: 'Add items to your closet',
                })}
              </Text>
            </TouchableOpacity>
          )}

          <View style={[s.ctaRow, { flexDirection: rowDir, marginTop: spacing[4], marginBottom: 0 }]}>
            <TouchableOpacity
              style={[
                s.ctaBtn,
                s.ctaPrimary,
                { backgroundColor: colors.primary, flexDirection: rowDir },
              ]}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('ClosetTab', { screen: 'Closet' })}
              accessibilityRole="button"
            >
              <Lucide.Shirt size={15} color="#FFFFFF" />
              <Text style={s.ctaPrimaryLabel} numberOfLines={1}>
                {t('home.openCloset', { defaultValue: 'Open closet' })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                s.ctaBtn,
                s.ctaSecondary,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  flexDirection: rowDir,
                },
              ]}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('ClosetTab', { screen: 'ClosetAdd' })}
              accessibilityRole="button"
              testID="home-add-item-button"
            >
              <Lucide.Plus size={15} color={colors.primary} />
              <Text
                style={[s.ctaSecondaryLabel, { color: colors.foreground }]}
                numberOfLines={1}
              >
                {t('closet.addItem', { defaultValue: 'Add Item' })}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ── 4. Wardrobe Migration Agent (white — mirrors web #migration) */}
        <MigrationStepShowcase onLaunchMigration={handleLaunchMigration} />

        {/* Hidden modal host reusing native ImportWardrobeSection (zero duplication) */}
        <ImportWardrobeSection
          hideInlineSection
          externalAppName={migrationAppName}
          externalOpenToken={migrationOpenToken}
        />

        {/* ── 5. Shopping Assistant Showcase (sand — mirrors web) ───── */}
        <View style={[s.band, { backgroundColor: colors.sand }]}>
          <View style={s.featureHighlightCard}>
            <View style={[s.pillTag, { flexDirection: rowDir, alignSelf: isRTL ? 'flex-end' : 'flex-start' }]}>
              <Lucide.Ruler size={12} color={colors.primary} />
              <Text style={s.pillTagText}>
                {t('home.shoppingAssistant.tag', {
                  defaultValue: 'Shopping Assistant',
                })}
              </Text>
            </View>
            <Text style={[s.sectionTitle, { textAlign, writingDirection }]}>
              {t('home.shoppingAssistant.heading', {
                defaultValue: 'Never Guess Your Size Again',
              })}
            </Text>
            <Text style={[s.sectionDesc, { textAlign, writingDirection }]}>
              {t('home.shoppingAssistant.description1', {
                defaultValue:
                  'Compare store size charts against your saved measurements right inside the app.',
              })}
            </Text>

            <View style={[s.shopStepPills, { flexDirection: rowDir }]}>
              {SHOPPING_STEPS.map((step, idx) => {
                const active = idx === activeShopStep;
                const Icon = step.icon;
                return (
                  <TouchableOpacity
                    key={step.key}
                    style={[
                      s.shopStepPill,
                      active && {
                        backgroundColor: colors.primary,
                        borderColor: colors.primary,
                      },
                    ]}
                    onPress={() => setActiveShopStep(idx)}
                    accessibilityRole="button"
                  >
                    <Icon size={14} color={active ? '#FFFFFF' : colors.primary} />
                    <Text
                      style={[
                        s.shopStepNum,
                        { color: active ? '#FFFFFF' : colors.foreground },
                      ]}
                    >
                      {step.num}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={s.shopStepDetail}>
              <Text style={[s.shopStepTitle, { textAlign, writingDirection }]}>
                {t(`home.shoppingAssistant.steps.${activeShopKey}.title`)}
              </Text>
              <Text style={[s.shopStepDesc, { textAlign, writingDirection }]}>
                {t(`home.shoppingAssistant.steps.${activeShopKey}.description`)}
              </Text>
            </View>

            <TouchableOpacity
              style={[s.cardCtaBtn, { backgroundColor: colors.primary, flexDirection: rowDir }]}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('ShoppingHub')}
              accessibilityRole="button"
            >
              <Lucide.ShoppingBag size={16} color="#FFFFFF" />
              <Text style={s.cardCtaText}>
                {t('home.shoppingAssistant.title', {
                  defaultValue: 'Shopping Assistant',
                })}
              </Text>
              <ForwardIcon size={15} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>

        {/* ── 6. AI Stylist Interactive Preview (white — mirrors web #stylist) */}
        <View style={[s.band, { backgroundColor: colors.card }]}>
          <View style={[s.speedBadgeRow, { flexDirection: rowDir }]}>
            <View style={[s.pillTag, { flexDirection: rowDir }]}>
              <View style={s.pillDot} />
              <Text style={s.pillTagText}>
                {t('home.stylist.tag', {
                  defaultValue: 'Empathetic Design Intelligence',
                })}
              </Text>
            </View>
            <View style={[s.speedBadge, { flexDirection: rowDir }]}>
              <Lucide.Zap size={12} color={colors.primary} />
              <Text style={s.speedBadgeText}>
                {t('home.stylist.speedHighlightBadge', { defaultValue: 'Ready fast' })}
              </Text>
            </View>
          </View>

          <Text style={[s.sectionTitle, { textAlign, writingDirection }]}>
            {t('home.stylist.heading', {
              defaultValue: 'A Stylist That Fits Real Life',
            })}
          </Text>
          <Text style={[s.sectionDesc, { textAlign, writingDirection }]}>
            {t('home.stylist.conciergeDescription', {
              defaultValue:
                'Get daily outfit ideas matched to local weather, your calendar events, and clothes you have not worn lately.',
            })}
          </Text>

          {/* Interactive Chat Mockup Card matching web Home.jsx */}
          <View style={s.stylistMockCard}>
            <View style={[s.stylistMockHeader, { flexDirection: rowDir }]}>
              <View style={[s.stylistAvatarRow, { flexDirection: rowDir }]}>
                <View style={s.stylistAvatarCircle}>
                  <Lucide.Sparkles size={16} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.stylistMockTitle, { textAlign }]} numberOfLines={1}>
                    {t('home.stylistPreview.brandName', {
                      defaultValue: 'DressApp AI Personal Stylist',
                    })}
                  </Text>
                  <View style={[s.stylistStatusRow, { flexDirection: rowDir }]}>
                    <View style={s.statusGreenDot} />
                    <Text style={s.stylistStatusText} numberOfLines={1}>
                      {t('home.stylistPreview.activeStatus', {
                        defaultValue: 'Active & Ready to Consult',
                      })}
                    </Text>
                  </View>
                </View>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[s.mockTabsRow, { flexDirection: rowDir }]}
              >
                {STYLIST_PREVIEW_TABS.map((tab, i) => (
                  <View
                    key={tab.id}
                    style={[s.mockTabPill, i === 0 && s.mockTabPillActive]}
                  >
                    <Text
                      style={[
                        s.mockTabText,
                        i === 0 && s.mockTabTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {t(tab.labelKey, { defaultValue: tab.labelDefault })}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            </View>

            {/* User Bubble */}
            <View style={s.userBubble}>
              <Text style={[s.userBubbleText, { writingDirection }]}>
                {t('home.stylistPreview.userMessage', {
                  defaultValue: '“What should I wear tomorrow?”',
                })}
              </Text>
            </View>

            {/* AI Bubble */}
            <View style={s.aiBubble}>
              <Text style={[s.aiBubbleText, { textAlign, writingDirection }]}>
                {t('home.stylistPreview.aiMessagePrefix', {
                  defaultValue: '“Tomorrow is forecast for',
                })}{' '}
                <Text style={s.aiBubbleBold}>
                  {t('home.stylistPreview.aiMessageWeather', {
                    defaultValue: '18°C with light morning rain',
                  })}
                </Text>{' '}
                {t('home.stylistPreview.aiMessageCalendarLead', {
                  defaultValue: 'and your calendar notes a',
                })}{' '}
                <Text style={s.aiBubbleBold}>
                  {t('home.stylistPreview.aiMessageMeeting', {
                    defaultValue: '10 AM Business Meeting',
                  })}
                </Text>
                {t('home.stylistPreview.aiMessageSuffix', {
                  defaultValue:
                    '. I recommend structuring a clean professional look built with technical weather protection.”',
                })}
              </Text>
            </View>

            {/* Quick Prompt Chips */}
            <View style={[s.previewChipsRow, { flexDirection: rowDir }]}>
              {STYLIST_PREVIEW_CHIPS.map((chip) => {
                const ChipIcon = chip.icon;
                return (
                  <TouchableOpacity
                    key={chip.id}
                    style={[s.previewChip, { flexDirection: rowDir }]}
                    onPress={() => navigation.navigate('StylistTab', { screen: 'Stylist' })}
                    accessibilityRole="button"
                  >
                    <ChipIcon size={12} color={colors.primary} />
                    <Text style={s.previewChipText}>
                      {t(chip.labelKey, { defaultValue: chip.labelDefault })}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Tappable Input Bar */}
            <TouchableOpacity
              style={[s.mockInputBar, { flexDirection: rowDir }]}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('StylistTab', { screen: 'Stylist' })}
              accessibilityRole="button"
            >
              <Lucide.ImagePlus size={17} color={colors.mutedFg} />
              <Text
                style={[s.mockInputPlaceholder, { textAlign, writingDirection }]}
                numberOfLines={1}
              >
                {t('home.stylistPreview.inputPlaceholder', {
                  defaultValue: 'Tell your stylist what you need…',
                })}
              </Text>
              <View style={s.mockSendBtn}>
                <Lucide.Send size={13} color="#FFFFFF" />
              </View>
            </TouchableOpacity>
          </View>

          <View style={[s.ctaRow, { flexDirection: rowDir, marginTop: spacing[4], marginBottom: 0 }]}>
            <TouchableOpacity
              style={[
                s.ctaBtn,
                s.ctaPrimary,
                { backgroundColor: colors.primary, flexDirection: rowDir },
              ]}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('StylistTab', { screen: 'Stylist' })}
              accessibilityRole="button"
            >
              <Lucide.Sparkles size={15} color="#FFFFFF" />
              <Text style={s.ctaPrimaryLabel} numberOfLines={1}>
                {t('home.stylist.cta', { defaultValue: 'Ask the stylist' })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                s.ctaBtn,
                s.ctaSecondary,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.primary,
                  flexDirection: rowDir,
                },
              ]}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('Outfits')}
              accessibilityRole="button"
            >
              <Lucide.CalendarCheck size={15} color={colors.primary} />
              <Text
                style={[s.ctaSecondaryLabel, { color: colors.primary }]}
                numberOfLines={1}
              >
                {t('home.stylist.scheduledOutfitsCta', {
                  defaultValue: 'Scheduled Outfits',
                })}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ── 7. Circular Marketplace — AUTO-SPINNING Carousel (sand) ── */}
        <View style={[s.band, { backgroundColor: colors.sand }]}>
          <View style={[s.pillTag, { flexDirection: rowDir, alignSelf: isRTL ? 'flex-end' : 'flex-start' }]}>
            <View style={s.pillDot} />
            <Text style={s.pillTagText}>
              {t('home.marketplace.tag', { defaultValue: 'Zero Waste Initiative' })}
            </Text>
          </View>

          <Text style={[s.sectionTitle, { textAlign, writingDirection }]}>
            {t('home.marketplace.heading', {
              defaultValue: 'Circular Wardrobe Marketplace',
            })}
          </Text>
          <Text style={[s.sectionDesc, { textAlign, writingDirection }]}>
            {t('home.marketplace.description', {
              defaultValue:
                'Buy, sell, or donate. Our integrated marketplace allows you to monetize under-utilized garments natively from your digital closet.',
            })}
          </Text>

          {/* Inline Stats Bar matching web home.marketplace */}
          <View style={[s.marketStatsBar, { flexDirection: rowDir }]}>
            <View style={[s.marketStatItem, { flexDirection: rowDir }]}>
              <View style={s.marketStatIcon}>
                <Lucide.Store size={16} color={colors.primary} />
              </View>
              <View>
                <Text style={[s.marketStatVal, { textAlign }]}>
                  {marketCount || marketListings.length}
                </Text>
                <Text style={[s.marketStatLbl, { textAlign }]}>
                  {t('home.marketplace.activeListings', { defaultValue: 'Active listings' })}
                </Text>
              </View>
            </View>

            <View style={s.marketStatDivider} />

            <View style={[s.marketStatItem, { flexDirection: rowDir }]}>
              <View style={s.marketStatIcon}>
                <Lucide.Repeat size={16} color={colors.primary} />
              </View>
              <View>
                <Text style={[s.marketStatBold, { textAlign }]}>
                  {t('home.marketplace.buySwap', { defaultValue: 'Buy, swap' })}
                </Text>
                <Text style={[s.marketStatLbl, { textAlign }]}>
                  {t('home.marketplace.orDonate', { defaultValue: 'or donate' })}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={[s.marketExploreBtn, { flexDirection: rowDir }]}
              onPress={() => navigation.navigate('MarketTab', { screen: 'Marketplace' })}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={s.marketExploreText} numberOfLines={1}>
                {t('home.marketplace.explore', { defaultValue: 'Explore Marketplace' })}
              </Text>
              <ForwardIcon size={13} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          {/* Auto-Spinning Carousel with Prev/Next Arrows */}
          <View style={s.carouselContainer}>
            <FlatList
              ref={marketListRef}
              data={marketCarouselData}
              keyExtractor={(item, idx) => `${item.id}-${idx}`}
              horizontal
              showsHorizontalScrollIndicator={false}
              decelerationRate="normal"
              initialNumToRender={5}
              maxToRenderPerBatch={4}
              windowSize={5}
              removeClippedSubviews={false}
              contentContainerStyle={s.carouselContent}
              ItemSeparatorComponent={CardSeparator}
              getItemLayout={(_, index) => ({
                length: marketSnapInterval,
                offset: marketSnapInterval * index,
                index,
              })}
              onContentSizeChange={(w) => {
                marketContentWRef.current = w;
              }}
              onLayout={(e) => {
                marketViewWRef.current = e.nativeEvent.layout.width;
              }}
              onScrollBeginDrag={() => {
                marketPausedRef.current = true;
                if (marketWrapTimerRef.current) clearTimeout(marketWrapTimerRef.current);
                scheduleResume(marketPausedRef, marketResumeTimerRef);
              }}
              onScrollEndDrag={onMarketScrollEnd}
              onMomentumScrollEnd={onMarketScrollEnd}
              onScrollToIndexFailed={() => {}}
              renderItem={({ item }) => (
                <View style={[s.marketCard, { width: marketCardWidth }]}>
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={() => openMarketListing(item)}
                    accessibilityRole="button"
                    style={s.marketImgWrap}
                  >
                    <Image
                      source={item.imageUri ? { uri: item.imageUri } : item.fallbackImage}
                      placeholder={item.fallbackImage}
                      recyclingKey={item.id}
                      transition={0}
                      style={s.marketImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                    <View
                      style={[
                        s.marketBadge,
                        isRTL ? { right: 10 } : { left: 10 },
                      ]}
                    >
                      <Text style={s.marketBadgeText} numberOfLines={1}>
                        {item.badge}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <View style={s.marketBody}>
                    <View style={[s.marketTitleRow, { flexDirection: rowDir }]}>
                      <Text
                        style={[s.marketTitle, { textAlign, writingDirection }]}
                        numberOfLines={1}
                      >
                        {item.title}
                      </Text>
                      <Text style={s.marketPrice} numberOfLines={1}>
                        {item.price}
                      </Text>
                    </View>

                    <Text
                      style={[s.marketMeta, { textAlign, writingDirection }]}
                      numberOfLines={1}
                    >
                      {t('home.marketplace.conditionLine', {
                        condition: item.condition,
                        defaultValue: `Condition: ${item.condition}`,
                      })}
                    </Text>
                    <Text
                      style={[s.marketMeta, { textAlign, writingDirection, marginBottom: spacing[2.5] }]}
                      numberOfLines={1}
                    >
                      {t('home.marketplace.locationLine', {
                        location: item.location,
                        defaultValue: `Located in ${item.location}`,
                      })}
                    </Text>

                    <View style={[s.marketActionRow, { flexDirection: rowDir }]}>
                      <TouchableOpacity
                        style={s.marketActionPrimary}
                        onPress={() => openMarketListing(item)}
                        accessibilityRole="button"
                      >
                        <Text style={s.marketActionPrimaryText} numberOfLines={1}>
                          {t('home.marketplace.buy', { defaultValue: 'Buy' })}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={s.marketActionOutline}
                        onPress={() => openMarketListing(item)}
                        accessibilityRole="button"
                      >
                        <Text style={s.marketActionOutlineText} numberOfLines={1}>
                          {t('home.marketplace.swap', { defaultValue: 'Swap' })}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={s.marketActionOutline}
                        onPress={() => openMarketListing(item)}
                        accessibilityRole="button"
                      >
                        <Text style={s.marketActionOutlineText} numberOfLines={1}>
                          {t('home.marketplace.donate', { defaultValue: 'Donate' })}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              )}
            />

            {marketListings.length > 1 ? (
              <>
                <TouchableOpacity
                  style={[s.carouselArrow, s.carouselArrowStart]}
                  onPress={() => handleMarketStep(-1)}
                  accessibilityRole="button"
                  accessibilityLabel={t('home.marketplace.prevAria', {
                    defaultValue: 'Previous marketplace slide',
                  })}
                >
                  <PrevChevron size={18} color="#FFFFFF" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.carouselArrow, s.carouselArrowEnd]}
                  onPress={() => handleMarketStep(1)}
                  accessibilityRole="button"
                  accessibilityLabel={t('home.marketplace.nextAria', {
                    defaultValue: 'Next marketplace slide',
                  })}
                >
                  <NextChevron size={18} color="#FFFFFF" />
                </TouchableOpacity>
              </>
            ) : null}
          </View>

          {/* Carousel dots */}
          {marketListings.length > 1 ? (
            <View style={[s.carouselDots, { flexDirection: rowDir }]}>
              {marketListings.map((it, idx) => (
                <View
                  key={`mdot-${it.id}`}
                  style={[s.carouselDot, idx === marketIndex && s.carouselDotActive]}
                />
              ))}
            </View>
          ) : null}

          {/* Dark Fee Notice Pill matching web */}
          <View style={[s.feeNoticePill, { flexDirection: rowDir }]}>
            <Lucide.Info size={14} color={colors.primary} />
            <Text style={[s.feeNoticeText, { textAlign, writingDirection }]}>
              {t('home.marketplace.feeNotice', {
                defaultValue:
                  'Transparent 7% platform fee after payment processing. Zero hidden charges.',
              })}
            </Text>
          </View>
        </View>

        {/* ── 8. Trend-Scout — AUTO-SPINNING Carousel (white) ───────── */}
        <View style={[s.band, { backgroundColor: colors.card }]}>
          <View style={[s.sectionHeaderRow, { flexDirection: rowDir }]}>
            <View style={{ flex: 1 }}>
              <View style={[s.pillTag, { flexDirection: rowDir, alignSelf: isRTL ? 'flex-end' : 'flex-start' }]}>
                <View style={s.pillDot} />
                <Text style={s.pillTagText}>
                  {t('home.trendScoutSection.tag', {
                    defaultValue: 'Fashion Intelligence',
                  })}
                </Text>
              </View>
              <Text style={[s.sectionTitle, { textAlign, writingDirection }]}>
                {t('home.trendScout', { defaultValue: 'Trend-Scout' })}
              </Text>
            </View>

            <View style={[s.trendHeaderActions, { flexDirection: rowDir }]}>
              {isAdmin ? (
                <TouchableOpacity
                  onPress={handleAdminForceRefreshTrends}
                  style={s.adminRefreshBtn}
                  accessibilityRole="button"
                  accessibilityLabel={t('home.refreshTrends', {
                    defaultValue: 'Refresh trends',
                  })}
                >
                  <Lucide.RefreshCw size={14} color={colors.foreground} />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={[s.viewAllBtn, { flexDirection: rowDir }]}
                onPress={() => navigation.navigate('TrendScout')}
                accessibilityRole="button"
              >
                <Text style={s.viewAllText}>
                  {t('common.viewAll', { defaultValue: 'View all' })}
                </Text>
                <ForwardIcon size={14} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </View>

          <Text style={[s.sectionDesc, { textAlign, writingDirection }]}>
            {t('home.trendScoutSection.description', {
              defaultValue:
                'Follow fashion shifts and match new trends directly to pieces already hanging in your closet.',
            })}
          </Text>

          {trendStore.loading && trendStore.cards.length === 0 ? (
            <View style={s.loadingBox}>
              <ActivityIndicator size="small" color={colors.primary} />
            </View>
          ) : (
            <View style={s.carouselContainer}>
              <FlatList
                ref={trendListRef}
                data={trends}
                keyExtractor={(card, idx) => String(card.id || idx)}
                horizontal
                showsHorizontalScrollIndicator={false}
                snapToInterval={trendSnapInterval}
                decelerationRate="fast"
                contentContainerStyle={s.carouselContent}
                ItemSeparatorComponent={CardSeparator}
                getItemLayout={(_, index) => ({
                  length: trendSnapInterval,
                  offset: trendSnapInterval * index,
                  index,
                })}
                onContentSizeChange={(w) => {
                  trendContentWRef.current = w;
                }}
                onLayout={(e) => {
                  trendViewWRef.current = e.nativeEvent.layout.width;
                }}
                onScrollBeginDrag={() => {
                  trendPausedRef.current = true;
                  scheduleResume(trendPausedRef, trendResumeTimerRef);
                }}
                onScrollEndDrag={onTrendScrollEnd}
                onMomentumScrollEnd={onTrendScrollEnd}
                onScrollToIndexFailed={() => {}}
                renderItem={({ item: card }) => {
                  const BucketIcon =
                    (card.bucket && BUCKET_ICONS[card.bucket]) || DEFAULT_BUCKET_ICON;
                  const localizedBucket = card.bucket
                    ? t(`trends.bucket.${card.bucket}`, { defaultValue: '' })
                    : '';
                  const chip =
                    localizedBucket ||
                    card.label ||
                    (card.bucket || '')
                      .replace(/[-_]+/g, ' ')
                      .replace(/\b\w/g, (ch) => ch.toUpperCase());
                  const headline = card.headline || card.title || '';
                  const summary = card.summary || '';
                  const imageUri = resolveImageUrl(card.image_url);

                  return (
                    <View style={[s.trendCard, { width: trendCardWidth }]}>
                      {imageUri ? (
                        <Image
                          source={{ uri: imageUri }}
                          recyclingKey={String(card.id || headline)}
                          transition={0}
                          style={s.trendImage}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                        />
                      ) : (
                        <View style={[s.trendImage, s.trendImageFallback]}>
                          <BucketIcon size={32} color={colors.primary} />
                        </View>
                      )}
                      <View style={[s.trendHeaderBand, { flexDirection: rowDir }]}>
                        <View style={[s.trendChipWrap, { flexDirection: rowDir }]}>
                          <BucketIcon size={14} color={colors.primary} />
                          <Text style={s.trendChip} numberOfLines={1}>
                            {chip}
                          </Text>
                        </View>
                        {card.gender ? (
                          <View style={s.trendGenderPill}>
                            <Text style={s.trendGenderText}>
                              {card.gender === 'male'
                                ? t('trends.men', { defaultValue: 'Men' })
                                : t('trends.women', { defaultValue: 'Women' })}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <View style={s.trendBody}>
                        {headline ? (
                          <Text
                            style={[s.trendHeadline, { textAlign, writingDirection }]}
                            numberOfLines={2}
                          >
                            {headline}
                          </Text>
                        ) : null}
                        {summary ? (
                          <Text
                            style={[s.trendSummary, { textAlign, writingDirection }]}
                            numberOfLines={3}
                          >
                            {summary}
                          </Text>
                        ) : null}
                        {card.source_url ? (
                          <TouchableOpacity
                            style={[s.sourceLink, { flexDirection: rowDir }]}
                            onPress={() => Linking.openURL(card.source_url!)}
                            accessibilityRole="link"
                          >
                            <Lucide.ExternalLink size={12} color={colors.primary} />
                            <Text style={s.sourceText} numberOfLines={1}>
                              {card.source_name
                                ? t('home.trendReadAt', {
                                    source: card.source_name,
                                    defaultValue: `Read at ${card.source_name}`,
                                  })
                                : t('home.trendReadSource', {
                                    defaultValue: 'Read source',
                                  })}
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>
                  );
                }}
              />

              {trends.length > 1 ? (
                <>
                  <TouchableOpacity
                    style={[s.carouselArrow, s.carouselArrowStart, { backgroundColor: '#1F6F6B' }]}
                    onPress={() => handleTrendStep(-1)}
                    accessibilityRole="button"
                    accessibilityLabel={t('home.trendScoutSection.prevAria', {
                      defaultValue: 'Previous trend',
                    })}
                  >
                    <PrevChevron size={18} color="#FFFFFF" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[s.carouselArrow, s.carouselArrowEnd, { backgroundColor: '#1F6F6B' }]}
                    onPress={() => handleTrendStep(1)}
                    accessibilityRole="button"
                    accessibilityLabel={t('home.trendScoutSection.nextAria', {
                      defaultValue: 'Next trend',
                    })}
                  >
                    <NextChevron size={18} color="#FFFFFF" />
                  </TouchableOpacity>
                </>
              ) : null}
            </View>
          )}
        </View>

        {/* ── 9. Experts & Stylists Showcase (sand — mirrors web #experts) */}
        <View style={[s.band, { backgroundColor: colors.sand }]}>
          <View style={[s.sectionHeaderRow, { flexDirection: rowDir }]}>
            <View style={{ flex: 1 }}>
              <View style={[s.pillTag, { flexDirection: rowDir, alignSelf: isRTL ? 'flex-end' : 'flex-start' }]}>
                <View style={s.pillDot} />
                <Text style={s.pillTagText}>
                  {t('home.experts.tag', { defaultValue: 'Meet The Specialists' })}
                </Text>
              </View>
              <Text style={[s.sectionTitle, { textAlign, writingDirection }]}>
                {t('home.experts.title', {
                  defaultValue: 'Talk To A Real Style Expert',
                })}
              </Text>
            </View>
            <TouchableOpacity
              style={[s.viewAllBtn, { flexDirection: rowDir }]}
              onPress={() => navigation.navigate('ExpertsDirectory')}
              accessibilityRole="button"
            >
              <Text style={s.viewAllText}>
                {t('home.experts.viewAll', { defaultValue: 'View All Experts' })}
              </Text>
              <ForwardIcon size={14} color={colors.primary} />
            </TouchableOpacity>
          </View>

          <Text style={[s.sectionDesc, { textAlign, writingDirection }]}>
            {t('home.experts.description', {
              defaultValue:
                'Book a 1:1 session with a vetted DressApp stylist whenever you want a human eye on your wardrobe.',
            })}
          </Text>

          {featuredExperts.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[s.hStrip, { flexDirection: rowDir }]}
            >
              {featuredExperts.map((expert: ExpertItem) => {
                const avatarUri = resolveImageUrl(
                  expert.face_photo_url || expert.avatar_url
                );
                const rawRole =
                  expert.specialty || expert.professional?.profession || '';
                const roleLabel = rawRole
                  ? labelForProfession(rawRole, t)
                  : t('home.experts.roles.seniorFashionStylist', {
                      defaultValue: 'Fashion Stylist',
                    });
                const location =
                  expert.location_summary?.city ||
                  expert.city ||
                  expert.address?.city ||
                  expert.home_location?.city ||
                  expert.location_summary?.country ||
                  expert.country ||
                  '';

                return (
                  <TouchableOpacity
                    key={expert.id}
                    style={s.expertCard}
                    activeOpacity={0.85}
                    onPress={() => navigation.navigate('ExpertsDirectory')}
                    accessibilityRole="button"
                  >
                    <View style={s.expertAvatarWrap}>
                      {avatarUri ? (
                        <Image
                          source={{ uri: avatarUri }}
                          style={s.expertAvatar}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                        />
                      ) : (
                        <Lucide.User size={24} color={colors.primary} />
                      )}
                    </View>
                    <Text
                      style={[s.expertName, { textAlign: 'center' }]}
                      numberOfLines={1}
                    >
                      {expert.display_name || expert.name}
                    </Text>
                    <Text
                      style={[s.expertRole, { textAlign: 'center' }]}
                      numberOfLines={1}
                    >
                      {roleLabel}
                    </Text>
                    {typeof expert.rating === 'number' && expert.rating > 0 ? (
                      <View style={[s.ratingRow, { flexDirection: rowDir }]}>
                        <Lucide.Star size={11} color="#EAB308" fill="#EAB308" />
                        <Text style={s.ratingText}>
                          {expert.rating.toFixed(1)}
                        </Text>
                      </View>
                    ) : location ? (
                      <Text style={s.expertMeta} numberOfLines={1}>
                        {location}
                      </Text>
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}
        </View>

        {/* ── 10. AdTicker & Footer ──────────────────────────────────── */}
        <View style={s.adTickerWrap}>
          <AdTicker placement="home-footer" />
        </View>

        <View style={s.footerWrap}>
          <MobileFooter />
        </View>
      </ScrollView>

      <ScrollToTopFloater
        visible={showScrollTop}
        onPress={() => restorationScrollToTop()}
      />
    </SafeAreaView>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  isDark: boolean
) =>
  StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: colors.background,
    },
    topBar: {
      height: 54,
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing[4],
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      backgroundColor: colors.background,
    },
    topBarLeft: {
      alignItems: 'center',
      gap: spacing[2],
    },
    topBarRight: {
      alignItems: 'center',
      gap: spacing[2],
    },
    iconBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    brandWordmark: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.xl,
      letterSpacing: -0.4,
    },
    scroll: {
      flexGrow: 1,
      paddingBottom: spacing[8],
    },

    // Full-width alternating editorial bands matching web Home.jsx
    band: {
      paddingHorizontal: spacing[4],
      paddingVertical: spacing[7],
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    heroBand: {
      backgroundColor: colors.sand,
      paddingHorizontal: spacing[4],
      paddingTop: spacing[5],
      paddingBottom: spacing[6],
    },

    // Shared web pill tag
    pillTag: {
      alignItems: 'center',
      gap: 6,
      borderRadius: radii.full,
      borderWidth: 1,
      borderColor: isDark ? colors.border : '#D7E1DE',
      backgroundColor: colors.primaryShadow,
      paddingHorizontal: spacing[3],
      paddingVertical: 5,
      marginBottom: spacing[2.5],
    },
    pillDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: colors.primary,
    },
    pillTagText: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      letterSpacing: 1.2,
      textTransform: 'uppercase',
      color: colors.primary,
    },

    // Hero
    eyebrowRow: {
      alignItems: 'center',
      gap: 6,
      marginBottom: spacing[2.5],
    },
    eyebrowText: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      letterSpacing: 1.2,
      textTransform: 'uppercase',
      flexShrink: 1,
    },
    greeting: {
      fontFamily: fonts.displayBold,
      fontSize: 32,
      lineHeight: 38,
      color: colors.foreground,
      marginBottom: spacing[2],
    },
    stylistWarm: {
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      lineHeight: fontSizes.sm * 1.55,
      color: colors.mutedFg,
      marginBottom: spacing[4],
    },
    ctaRow: {
      gap: spacing[2.5],
      marginBottom: spacing[4],
    },
    ctaBtn: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: spacing[3],
      paddingVertical: spacing[3],
      borderRadius: radii.full,
    },
    ctaPrimary: {
      ...shadows.sm,
    },
    ctaPrimaryLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs + 1,
      color: '#FFFFFF',
    },
    ctaSecondary: {
      borderWidth: 1,
    },
    ctaSecondaryLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs + 1,
    },

    heroCarouselWrap: {
      borderRadius: radii['2xl'],
      overflow: 'hidden',
      position: 'relative',
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      ...shadows.md,
    },
    heroSlideImg: {
      width: '100%',
      height: '100%',
    },
    heroOverlayChips: {
      position: 'absolute',
      top: spacing[3],
      left: spacing[3],
      right: spacing[3],
      gap: spacing[2],
      flexWrap: 'wrap',
    },
    heroFloatChip: {
      alignItems: 'center',
      gap: 5,
      borderRadius: radii.full,
      backgroundColor: isDark ? 'rgba(24, 34, 28, 0.9)' : 'rgba(255, 255, 255, 0.92)',
      paddingHorizontal: spacing[2.5],
      paddingVertical: 5,
      ...shadows.sm,
    },
    heroFloatChipText: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      color: colors.foreground,
    },
    heroDots: {
      position: 'absolute',
      bottom: spacing[3],
      alignSelf: 'center',
      gap: 6,
      alignItems: 'center',
      backgroundColor: 'rgba(0,0,0,0.28)',
      borderRadius: radii.full,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    heroDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: 'rgba(255,255,255,0.55)',
    },
    heroDotActive: {
      width: 20,
      backgroundColor: '#FFFFFF',
    },

    todayCard: {
      marginTop: spacing[4],
      borderRadius: radii.xl,
      borderWidth: 1,
      padding: spacing[3],
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing[3],
      ...shadows.sm,
    },
    todayInfo: {
      flex: 1,
      gap: 2,
    },
    todayLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
    },
    todayTitle: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.sm + 1,
    },
    todayMeta: {
      fontFamily: fonts.body,
      fontSize: 11,
    },
    todayThumbs: {
      alignItems: 'center',
      gap: 4,
    },
    todayThumb: {
      width: 34,
      height: 34,
      borderRadius: radii.md,
      backgroundColor: isDark ? '#27272A' : '#F4F4F5',
    },

    // KPIs
    kpiSection: {
      gap: spacing[2.5],
      marginTop: spacing[4],
    },
    kpiCard: {
      flex: 1,
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderRadius: radii.xl,
      borderWidth: 1,
      padding: spacing[3],
      justifyContent: 'space-between',
      minHeight: 98,
      ...shadows.sm,
    },
    kpiLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: 9,
      letterSpacing: 0.5,
      textTransform: 'uppercase',
      color: colors.mutedFg,
    },
    kpiValue: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes['2xl'],
      color: colors.foreground,
      marginVertical: 4,
    },
    kpiLinkRow: {
      alignItems: 'center',
      gap: 3,
    },
    kpiLink: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs,
      color: colors.primary,
    },
    kpiSub: {
      fontFamily: fonts.body,
      fontSize: 10,
      color: colors.mutedFg,
    },

    // Shared section typography
    sectionCenterHeader: {
      alignItems: 'center',
      marginBottom: spacing[4],
    },
    sectionHeaderRow: {
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      gap: spacing[2],
      marginBottom: 4,
    },
    sectionTitle: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes['2xl'] - 2,
      color: colors.foreground,
      marginBottom: 6,
    },
    sectionTitleCenter: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes['2xl'] - 2,
      color: colors.foreground,
      textAlign: 'center',
      marginBottom: 6,
    },
    sectionDesc: {
      fontFamily: fonts.bodySemiBold,
      fontSize: fontSizes.xs + 1,
      color: colors.mutedFg,
      lineHeight: (fontSizes.xs + 1) * 1.5,
      marginBottom: spacing[4],
    },
    sectionDescCenter: {
      fontFamily: fonts.bodySemiBold,
      fontSize: fontSizes.xs + 1,
      color: colors.mutedFg,
      lineHeight: (fontSizes.xs + 1) * 1.5,
      textAlign: 'center',
      maxWidth: 420,
    },
    viewAllBtn: {
      alignItems: 'center',
      gap: 3,
      paddingBottom: 6,
    },
    viewAllText: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs,
      color: colors.primary,
    },

    // How it works 2x2
    stepsGrid: {
      flexWrap: 'wrap',
      gap: spacing[2.5],
      justifyContent: 'space-between',
    },
    stepCard: {
      width: '48%',
      backgroundColor: colors.sand,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.xl,
      padding: spacing[3.5],
      ...shadows.sm,
    },
    stepCardHeader: {
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing[2],
    },
    stepIconBox: {
      width: 36,
      height: 36,
      borderRadius: radii.md,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepNum: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.lg,
      color: colors.primary,
      opacity: 0.35,
    },
    stepTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs + 1,
      color: colors.foreground,
      marginBottom: 4,
    },
    stepDesc: {
      fontFamily: fonts.body,
      fontSize: 11,
      color: colors.mutedFg,
      lineHeight: 16,
    },

    // Horizontal strip & Digital Closet
    hStrip: {
      gap: spacing[2.5],
      paddingVertical: 2,
    },
    closetTile: {
      width: CLOSET_TILE_WIDTH,
      height: 192,
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.xl,
      padding: spacing[2.5],
      ...shadows.sm,
    },
    closetTileImgWrap: {
      width: '100%',
      height: 112,
      borderRadius: radii.lg,
      backgroundColor: isDark ? '#1F2937' : '#F8F6F2',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 8,
      overflow: 'hidden',
    },
    closetTileImg: {
      width: '92%',
      height: '92%',
    },
    closetTileCat: {
      fontFamily: fonts.bodyBold,
      fontSize: 9,
      letterSpacing: 0.7,
      textTransform: 'uppercase',
      color: colors.primary,
      marginBottom: 2,
    },
    closetTileLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs,
      color: colors.foreground,
    },
    closetTileMeta: {
      fontFamily: fonts.body,
      fontSize: 10,
      color: colors.mutedFg,
      marginTop: 1,
    },
    recentBar: {
      marginTop: spacing[3],
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.xl,
      paddingHorizontal: spacing[3],
      paddingVertical: spacing[2.5],
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing[2],
    },
    recentBarLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs,
      color: colors.foreground,
    },
    recentThumbsRow: {
      alignItems: 'center',
      gap: 6,
    },
    recentThumbWrap: {
      width: 34,
      height: 34,
      borderRadius: radii.md,
      backgroundColor: isDark ? '#1F2937' : '#F4F4F5',
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    recentThumbImg: {
      width: '90%',
      height: '90%',
    },
    recentMoreBadge: {
      height: 34,
      minWidth: 34,
      paddingHorizontal: 8,
      borderRadius: radii.md,
      backgroundColor: colors.primaryShadow,
      borderWidth: 1,
      borderColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    recentMoreText: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      color: colors.primary,
    },
    emptyStripCard: {
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderRadius: radii.xl,
      padding: spacing[4],
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing[2],
    },
    emptyStripText: {
      fontFamily: fonts.bodySemiBold,
      fontSize: fontSizes.sm,
      color: colors.foreground,
    },

    // Shopping Assistant
    featureHighlightCard: {
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii['2xl'],
      padding: spacing[4],
      ...shadows.md,
    },
    shopStepPills: {
      gap: spacing[2],
      marginBottom: spacing[3],
    },
    shopStepPill: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: spacing[2],
      borderRadius: radii.full,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.secondary,
    },
    shopStepNum: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs,
    },
    shopStepDetail: {
      backgroundColor: colors.secondary,
      borderRadius: radii.lg,
      padding: spacing[3],
      marginBottom: spacing[3.5],
    },
    shopStepTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.sm,
      color: colors.foreground,
      marginBottom: 2,
    },
    shopStepDesc: {
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      color: colors.mutedFg,
      lineHeight: 18,
    },
    cardCtaBtn: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: spacing[3],
      paddingHorizontal: spacing[4],
      borderRadius: radii.full,
    },
    cardCtaText: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs + 1,
      color: '#FFFFFF',
    },

    // AI Stylist Mockup Card
    speedBadgeRow: {
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing[2],
      marginBottom: 2,
    },
    speedBadge: {
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.sand,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.full,
      paddingHorizontal: spacing[2.5],
      paddingVertical: 5,
      marginBottom: spacing[2.5],
    },
    speedBadgeText: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      color: colors.primary,
    },
    stylistMockCard: {
      backgroundColor: colors.background,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii['2xl'],
      padding: spacing[4],
      gap: spacing[3],
      ...shadows.md,
    },
    stylistMockHeader: {
      gap: spacing[2.5],
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: spacing[2.5],
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    stylistAvatarRow: {
      alignItems: 'center',
      gap: spacing[2.5],
      flex: 1,
      minWidth: 180,
    },
    stylistAvatarCircle: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stylistMockTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs + 1,
      color: colors.foreground,
    },
    stylistStatusRow: {
      alignItems: 'center',
      gap: 5,
      marginTop: 2,
    },
    statusGreenDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: '#3CA76B',
    },
    stylistStatusText: {
      fontFamily: fonts.body,
      fontSize: 10,
      color: colors.mutedFg,
    },
    mockTabsRow: {
      gap: 4,
      backgroundColor: colors.sand,
      borderRadius: radii.full,
      padding: 3,
    },
    mockTabPill: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: radii.full,
    },
    mockTabPillActive: {
      backgroundColor: colors.card,
      ...shadows.sm,
    },
    mockTabText: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      color: colors.mutedFg,
    },
    mockTabTextActive: {
      color: colors.primary,
    },
    userBubble: {
      alignSelf: 'flex-end',
      maxWidth: '80%',
      backgroundColor: colors.primary,
      borderRadius: radii.lg,
      borderBottomRightRadius: 2,
      paddingHorizontal: spacing[3.5],
      paddingVertical: spacing[2.5],
    },
    userBubbleText: {
      fontFamily: fonts.bodyMedium,
      fontSize: fontSizes.xs,
      color: '#FFFFFF',
      lineHeight: 18,
    },
    aiBubble: {
      alignSelf: 'flex-start',
      maxWidth: '94%',
      backgroundColor: colors.sand,
      borderRadius: radii.lg,
      borderBottomLeftRadius: 2,
      paddingHorizontal: spacing[3.5],
      paddingVertical: spacing[2.5],
    },
    aiBubbleText: {
      fontFamily: fonts.bodyMedium,
      fontSize: fontSizes.xs,
      color: colors.mutedFg,
      lineHeight: 18,
    },
    aiBubbleBold: {
      fontFamily: fonts.bodyBold,
      color: colors.foreground,
    },
    previewChipsRow: {
      flexWrap: 'wrap',
      gap: spacing[2],
    },
    previewChip: {
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.full,
      paddingHorizontal: spacing[3],
      paddingVertical: 6,
    },
    previewChipText: {
      fontFamily: fonts.bodySemiBold,
      fontSize: 10,
      color: colors.foreground,
    },
    mockInputBar: {
      alignItems: 'center',
      gap: spacing[2],
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.full,
      paddingStart: spacing[3.5],
      paddingEnd: 6,
      paddingVertical: 6,
    },
    mockInputPlaceholder: {
      flex: 1,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      color: colors.mutedFg,
    },
    mockSendBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },

    // Marketplace Inline Stats Bar
    marketStatsBar: {
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.xl,
      padding: spacing[3],
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: spacing[2.5],
      marginBottom: spacing[4],
      ...shadows.sm,
    },
    marketStatItem: {
      alignItems: 'center',
      gap: spacing[2],
    },
    marketStatIcon: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.primaryShadow,
      alignItems: 'center',
      justifyContent: 'center',
    },
    marketStatVal: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.sm + 1,
      color: colors.foreground,
    },
    marketStatBold: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: colors.foreground,
    },
    marketStatLbl: {
      fontFamily: fonts.body,
      fontSize: 10,
      color: colors.mutedFg,
    },
    marketStatDivider: {
      width: 1,
      height: 28,
      backgroundColor: colors.border,
    },
    marketExploreBtn: {
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.primary,
      borderRadius: radii.full,
      paddingHorizontal: spacing[3.5],
      paddingVertical: spacing[2],
    },
    marketExploreText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: '#FFFFFF',
    },

    // Shared Carousel Container & Arrows
    carouselContainer: {
      position: 'relative',
    },
    carouselContent: {
      paddingVertical: 4,
    },
    carouselArrow: {
      position: 'absolute',
      top: '38%',
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.3)',
      ...shadows.md,
      zIndex: 10,
    },
    carouselArrowStart: {
      left: -6,
    },
    carouselArrowEnd: {
      right: -6,
    },
    carouselDots: {
      justifyContent: 'center',
      alignItems: 'center',
      gap: 6,
      marginTop: spacing[3],
    },
    carouselDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: isDark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.18)',
    },
    carouselDotActive: {
      width: 18,
      backgroundColor: colors.primary,
    },

    // Marketplace Cards (web parity)
    marketCard: {
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.xl,
      overflow: 'hidden',
      ...shadows.sm,
    },
    marketImgWrap: {
      width: '100%',
      aspectRatio: 4 / 3,
      backgroundColor: colors.secondary,
      position: 'relative',
    },
    marketImg: {
      width: '100%',
      height: '100%',
    },
    marketBadge: {
      position: 'absolute',
      top: 10,
      backgroundColor: colors.primary,
      borderRadius: radii.full,
      paddingHorizontal: 10,
      paddingVertical: 4,
      ...shadows.sm,
    },
    marketBadgeText: {
      fontFamily: fonts.bodyExtraBold,
      fontSize: 9,
      letterSpacing: 0.7,
      textTransform: 'uppercase',
      color: '#FFFFFF',
    },
    marketBody: {
      padding: spacing[3.5],
      height: 130,
      justifyContent: 'space-between',
    },
    marketTitleRow: {
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing[2],
      marginBottom: 4,
    },
    marketTitle: {
      flex: 1,
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.sm,
      color: colors.foreground,
    },
    marketPrice: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.sm,
      color: colors.foreground,
    },
    marketMeta: {
      fontFamily: fonts.bodySemiBold,
      fontSize: 11,
      color: colors.mutedFg,
      lineHeight: 16,
    },
    marketActionRow: {
      gap: 6,
    },
    marketActionPrimary: {
      flex: 1,
      backgroundColor: colors.primary,
      borderRadius: radii.full,
      paddingVertical: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    marketActionPrimaryText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: '#FFFFFF',
    },
    marketActionOutline: {
      flex: 1,
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.full,
      paddingVertical: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    marketActionOutlineText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: colors.foreground,
    },

    feeNoticePill: {
      marginTop: spacing[4],
      backgroundColor: isDark ? '#0B0F0D' : '#111827',
      borderRadius: radii.full,
      paddingHorizontal: spacing[3.5],
      paddingVertical: spacing[2.5],
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing[2],
      alignSelf: 'center',
    },
    feeNoticeText: {
      flexShrink: 1,
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: '#FFFFFF',
    },

    // Trend-Scout
    trendHeaderActions: {
      alignItems: 'center',
      gap: spacing[2],
    },
    adminRefreshBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    loadingBox: {
      paddingVertical: spacing[6],
      alignItems: 'center',
    },
    trendCard: {
      backgroundColor: colors.sand,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.xl,
      overflow: 'hidden',
      ...shadows.sm,
    },
    trendImage: {
      width: '100%',
      aspectRatio: 16 / 10,
      backgroundColor: colors.secondary,
    },
    trendImageFallback: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    trendHeaderBand: {
      backgroundColor: colors.card,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 6,
      paddingHorizontal: spacing[3],
      paddingVertical: spacing[2],
      height: 38,
    },
    trendChipWrap: {
      alignItems: 'center',
      gap: 6,
      flex: 1,
    },
    trendChip: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      letterSpacing: 0.7,
      textTransform: 'uppercase',
      color: colors.foreground,
      flexShrink: 1,
    },
    trendGenderPill: {
      backgroundColor: colors.primary,
      borderRadius: radii.full,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    trendGenderText: {
      fontFamily: fonts.bodyBold,
      fontSize: 9,
      textTransform: 'uppercase',
      color: '#FFFFFF',
    },
    trendBody: {
      padding: spacing[3],
      gap: 4,
      height: 146,
      justifyContent: 'space-between',
    },
    trendHeadline: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.sm,
      color: colors.foreground,
    },
    trendSummary: {
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      color: colors.mutedFg,
      lineHeight: 17,
    },
    sourceLink: {
      alignItems: 'center',
      gap: 5,
      marginTop: 6,
    },
    sourceText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: colors.primary,
    },

    // Experts
    expertCard: {
      width: 148,
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.xl,
      padding: spacing[3],
      alignItems: 'center',
      ...shadows.sm,
    },
    expertAvatarWrap: {
      width: 62,
      height: 62,
      borderRadius: 31,
      backgroundColor: colors.secondary,
      borderWidth: 2,
      borderColor: colors.primary,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing[2],
    },
    expertAvatar: {
      width: '100%',
      height: '100%',
    },
    expertName: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs + 1,
      color: colors.foreground,
      marginBottom: 2,
    },
    expertRole: {
      fontFamily: fonts.body,
      fontSize: 10,
      color: colors.mutedFg,
      marginBottom: 4,
    },
    ratingRow: {
      alignItems: 'center',
      gap: 4,
    },
    ratingText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: colors.foreground,
    },
    expertMeta: {
      fontFamily: fonts.body,
      fontSize: 10,
      color: colors.mutedFg,
    },

    // Ad & Footer
    adTickerWrap: {
      paddingHorizontal: spacing[4],
      paddingTop: spacing[4],
      marginBottom: spacing[4],
    },
    footerWrap: {
      marginTop: spacing[2],
    },
  });
