/**
 * apps/mobile/src/screens/home/HomeScreen.tsx
 *
 * Refactored Mobile Homepage — native editorial parity with apps/web/src/pages/Home.jsx.
 *
 * Sections:
 *   1. Safe-area top bar (back button, DressApp wordmark, LanguagePicker, HelpFloater)
 *   2. Hero banner (greeting, CTAs, weather/calendar chips, live Today's Look preview)
 *   3. KPI strip (Pieces in Closet, Active Listings, Platform Fee)
 *   4. How It Works (4-step 2×2 grid)
 *   5. Digital Closet live strip (recent real cutouts + Open Closet / Add Item CTAs)
 *   6. Shopping Assistant interactive 3-step showcase -> ShoppingHub
 *   7. AI Stylist showcase -> Stylist / Scheduled Outfits
 *   8. Circular Marketplace live carousel -> ListingDetail / Marketplace
 *   9. Trend-Scout editorial cards (real images + localized fallback cards) -> TrendScout
 *  10. Experts & Stylists live showcase -> ExpertsDirectory
 *  11. AdTicker + MobileFooter + ScrollToTopFloater
 *
 * Zero hardcoded user-facing strings — reuses existing 13-language keys from packages/i18n.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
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
import { labelForProfession } from '@mobile/lib/taxonomy';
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
  is_local?: boolean;
}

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

const FALLBACK_TREND_KEYS = ['fb1', 'fb2', 'fb3'] as const;
const FALLBACK_TREND_BUCKETS: Record<(typeof FALLBACK_TREND_KEYS)[number], string> = {
  fb1: 'ss26-runway',
  fb2: 'street',
  fb3: 'sustainability',
};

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
          : currency === 'JPY'
            ? '¥'
            : '$';
  const formatted = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return `${symbol}${formatted}`;
}

export default function HomeScreen() {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const navigation = useNavigation<HomeNavProp>();
  const insets = useSafeAreaInsets();

  const language = (i18n.language || 'en').split('-')[0].toLowerCase();
  const isRtl = I18nManager.isRTL || language === 'he' || language === 'ar';
  const rowDir = isRtl ? 'row-reverse' : 'row';
  const textAlign = isRtl ? 'right' : 'left';
  const writingDirection = isRtl ? 'rtl' : 'ltr';
  const ForwardIcon = isRtl ? Lucide.ArrowLeft : Lucide.ArrowRight;
  const BackIcon = isRtl ? Lucide.ArrowRight : Lucide.ArrowLeft;

  const { user } = useUserStore();
  const closet = useClosetStore({ prewarm: true });
  const trendStore = useTrendScoutStore({ prewarm: true });
  const marketplace = useMarketplaceStore({ prewarm: true });
  const expertsStore = useExpertsStore({ prewarm: true });
  const dailyStore = useDailySuggestionsStore();

  const [refreshing, setRefreshing] = useState(false);
  const [activeShopStep, setActiveShopStep] = useState<number>(0);
  const [showScrollTop, setShowScrollTop] = useState(false);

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
    return (closet.items || [])
      .filter((item: any) => Boolean(getItemImageUrl(item)))
      .slice(0, 8);
  }, [closet.items]);

  const marketListings = useMemo(() => {
    return (marketplace.browseItems || []).slice(0, 8);
  }, [marketplace.browseItems]);

  const marketCount =
    typeof marketplace.totalBrowse === 'number' && marketplace.totalBrowse > 0
      ? marketplace.totalBrowse
      : marketplace.browseItems.length;

  const featuredExperts = useMemo(() => {
    return (expertsStore.experts || []).slice(0, 6);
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
      ? trendStore.cards.slice(0, 4)
      : fallbackTrends;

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
        {/* ── 1. Hero Banner ─────────────────────────────────────────── */}
        <View style={s.hero}>
          <View style={[s.eyebrowPill, { flexDirection: rowDir }]}>
            <Lucide.Sparkles size={13} color={colors.primary} />
            <Text
              style={[s.eyebrowText, { color: colors.primary, writingDirection }]}
              numberOfLines={1}
            >
              {t('home.eyebrow', {
                defaultValue: 'AI wardrobe assistant for everyday styling',
              })}
            </Text>
          </View>

          <Text
            style={[s.greeting, { textAlign, writingDirection }]}
            testID="home-greeting"
          >
            {t('home.greeting', { defaultValue: 'Good morning,' })}{' '}
            <Text style={{ color: colors.primary }}>{displayName}</Text>
          </Text>

          <Text style={[s.stylistWarm, { textAlign, writingDirection }]}>
            {t('home.stylistWarmed', {
              defaultValue:
                'Your AI Stylist is ready — what are you dressing for today?',
            })}
          </Text>

          {/* Primary CTAs — clean equal row with zero overlap */}
          <View style={[s.ctaRow, { flexDirection: rowDir }]}>
            <TouchableOpacity
              testID="home-ask-stylist-cta"
              style={[s.ctaBtn, s.ctaPrimary, { backgroundColor: colors.primary, flexDirection: rowDir }]}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('StylistTab', { screen: 'Stylist' })}
              accessibilityRole="button"
            >
              <Lucide.Sparkles size={16} color="#FFFFFF" />
              <Text style={s.ctaPrimaryLabel} numberOfLines={1}>
                {t('home.askStylist', { defaultValue: 'Ask Stylist' })}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="home-add-item-button"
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
            >
              <Lucide.Plus size={16} color={colors.primary} />
              <Text
                style={[s.ctaSecondaryLabel, { color: colors.foreground }]}
                numberOfLines={1}
              >
                {t('closet.addItem', { defaultValue: 'Add Item' })}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Capability chips */}
          <View style={[s.chipRow, { flexDirection: rowDir }]}>
            <View style={[s.chip, { flexDirection: rowDir }]}>
              <Lucide.CloudSun size={13} color={colors.mutedFg} />
              <Text style={[s.chipText, { color: colors.mutedFg }]}>
                {typeof suggestion?.temperature === 'number'
                  ? `${Math.round(suggestion.temperature)}°C`
                  : t('home.weatherAware', { defaultValue: 'Weather-aware' })}
              </Text>
            </View>
            <View style={[s.chip, { flexDirection: rowDir }]}>
              <Lucide.Calendar size={13} color={colors.mutedFg} />
              <Text style={[s.chipText, { color: colors.mutedFg }]}>
                {t('home.calendarSmart', { defaultValue: 'Calendar-smart' })}
              </Text>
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
                  {suggestionItems.slice(0, 3).map((item, idx) => {
                    const uri = getItemImageUrl(item);
                    return uri ? (
                      <Image
                        key={item.id || idx}
                        source={{ uri }}
                        style={s.todayThumb}
                        contentFit="contain"
                        cachePolicy="memory-disk"
                      />
                    ) : null;
                  })}
                </View>
              ) : (
                <ForwardIcon size={18} color={colors.primary} />
              )}
            </TouchableOpacity>
          ) : null}
        </View>

        {/* ── 2. KPI Strip ───────────────────────────────────────────── */}
        <View style={[s.kpiSection, { flexDirection: rowDir }]} testID="home-kpis">
          <TouchableOpacity
            style={s.kpiCard}
            onPress={() => navigation.navigate('ClosetTab', { screen: 'Closet' })}
            activeOpacity={0.8}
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
              <Text style={s.kpiLink}>{t('common.open', { defaultValue: 'Open' })}</Text>
              <ForwardIcon size={12} color={colors.primary} />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={s.kpiCard}
            onPress={() => navigation.navigate('MarketTab', { screen: 'Marketplace' })}
            activeOpacity={0.8}
            testID="home-kpi-market"
            accessibilityRole="button"
          >
            <Text style={[s.kpiLabel, { textAlign, writingDirection }]} numberOfLines={2}>
              {t('home.activeListings', { defaultValue: 'ACTIVE LISTINGS' })}
            </Text>
            <Text style={[s.kpiValue, { textAlign }]}>{marketCount}</Text>
            <View style={[s.kpiLinkRow, { flexDirection: rowDir }]}>
              <Text style={s.kpiLink}>{t('common.open', { defaultValue: 'Open' })}</Text>
              <ForwardIcon size={12} color={colors.primary} />
            </View>
          </TouchableOpacity>

          <View style={s.kpiCard} testID="home-kpi-fee">
            <Text style={[s.kpiLabel, { textAlign, writingDirection }]} numberOfLines={2}>
              {t('home.platformFee', { defaultValue: 'PLATFORM FEE' })}
            </Text>
            <Text style={[s.kpiValue, { textAlign }]}>7%</Text>
            <Text style={[s.kpiSub, { textAlign, writingDirection }]} numberOfLines={2}>
              {t('home.platformFeeSub', { defaultValue: 'on sales only' })}
            </Text>
          </View>
        </View>

        {/* ── 3. How It Works (4-Step Grid) ──────────────────────────── */}
        <View style={s.section}>
          <Text style={[s.sectionTag, { textAlign, writingDirection }]}>
            {t('home.howItWorks.tag', { defaultValue: 'How it works' })}
          </Text>
          <Text style={[s.sectionTitle, { textAlign, writingDirection }]}>
            {t('home.howItWorks.heading', {
              defaultValue: 'Revolutionizing Wardrobe Management',
            })}
          </Text>
          <Text style={[s.sectionDesc, { textAlign, writingDirection }]}>
            {t('home.howItWorks.description', {
              defaultValue: 'Four quick steps from closet photo to finished outfit.',
            })}
          </Text>

          <View style={[s.stepsGrid, { flexDirection: rowDir }]}>
            {HOW_IT_WORKS_STEPS.map((step) => {
              const StepIcon = step.icon;
              return (
                <View key={step.key} style={s.stepCard}>
                  <View style={[s.stepCardHeader, { flexDirection: rowDir }]}>
                    <View style={s.stepIconBox}>
                      <StepIcon size={18} color={colors.primary} />
                    </View>
                    <Text style={s.stepNum}>{step.num}</Text>
                  </View>
                  <Text
                    style={[s.stepTitle, { textAlign, writingDirection }]}
                    numberOfLines={2}
                  >
                    {t(`home.howItWorks.steps.${step.key}.title`)}
                  </Text>
                  <Text
                    style={[s.stepDesc, { textAlign, writingDirection }]}
                    numberOfLines={3}
                  >
                    {t(`home.howItWorks.steps.${step.key}.description`)}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* ── 4. Digital Closet Live Strip ───────────────────────────── */}
        <View style={s.section}>
          <View style={[s.sectionHeaderRow, { flexDirection: rowDir }]}>
            <View style={{ flex: 1 }}>
              <Text style={[s.sectionTag, { textAlign, writingDirection }]}>
                {t('home.closet.tag', { defaultValue: 'Your Digital Wardrobe' })}
              </Text>
              <Text style={[s.sectionTitle, { textAlign, writingDirection }]}>
                {t('home.closet.heading', { defaultValue: 'Every Piece Finds Its Place' })}
              </Text>
            </View>
            <TouchableOpacity
              style={[s.viewAllBtn, { flexDirection: rowDir }]}
              onPress={() => navigation.navigate('ClosetTab', { screen: 'Closet' })}
              accessibilityRole="button"
            >
              <Text style={s.viewAllText}>
                {t('home.openCloset', { defaultValue: 'Open Closet' })}
              </Text>
              <ForwardIcon size={14} color={colors.primary} />
            </TouchableOpacity>
          </View>

          <Text style={[s.sectionDesc, { textAlign, writingDirection }]}>
            {t('home.closet.description1', {
              defaultValue:
                'Photograph anything you own. DressApp reads the fabric, cut, and color, and files it away so you can find it when you need it.',
            })}
          </Text>

          {recentClosetItems.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[s.hStrip, { flexDirection: rowDir }]}
            >
              {recentClosetItems.map((item: any, idx: number) => {
                const uri = getItemImageUrl(item);
                const label =
                  item.title || item.name || item.subcategory || item.category || '';
                return (
                  <TouchableOpacity
                    key={item.id || idx}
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
                          style={s.closetTileImg}
                          contentFit="contain"
                          cachePolicy="memory-disk"
                        />
                      ) : (
                        <Lucide.Shirt size={28} color={colors.mutedFg} />
                      )}
                    </View>
                    <Text
                      style={[s.closetTileLabel, { textAlign, writingDirection }]}
                      numberOfLines={1}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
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
        </View>

        {/* ── 5. Shopping Assistant Showcase ─────────────────────────── */}
        <View style={s.section}>
          <View style={s.featureHighlightCard}>
            <View style={[s.featureTagRow, { flexDirection: rowDir }]}>
              <Lucide.Ruler size={14} color={colors.primary} />
              <Text style={s.sectionTagInline}>
                {t('home.shoppingAssistant.title', {
                  defaultValue: 'DressApp Shopping Assistant',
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

        {/* ── 6. AI Stylist Showcase ─────────────────────────────────── */}
        <View style={s.section}>
          <View style={s.stylistShowcaseCard}>
            <View style={[s.speedBadgeRow, { flexDirection: rowDir }]}>
              <View style={[s.speedBadge, { flexDirection: rowDir }]}>
                <Lucide.Zap size={13} color={colors.primary} />
                <Text style={s.speedBadgeText}>
                  {t('home.stylist.speedHighlightBadge', { defaultValue: 'Ready fast' })}
                </Text>
              </View>
              <Text style={s.sectionTagInline}>
                {t('home.stylist.tag', {
                  defaultValue: 'Empathetic Design Intelligence',
                })}
              </Text>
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

            <View style={[s.ctaRow, { flexDirection: rowDir, marginBottom: 0 }]}>
              <TouchableOpacity
                style={[s.ctaBtn, s.ctaPrimary, { backgroundColor: colors.primary, flexDirection: rowDir }]}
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
                    borderColor: colors.border,
                    flexDirection: rowDir,
                  },
                ]}
                activeOpacity={0.85}
                onPress={() => navigation.navigate('Outfits')}
                accessibilityRole="button"
              >
                <Lucide.CalendarDays size={15} color={colors.primary} />
                <Text
                  style={[s.ctaSecondaryLabel, { color: colors.foreground }]}
                  numberOfLines={1}
                >
                  {t('home.stylist.scheduledOutfitsCta', {
                    defaultValue: 'Scheduled Outfits',
                  })}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* ── 7. Circular Marketplace Carousel ───────────────────────── */}
        <View style={s.section}>
          <View style={[s.sectionHeaderRow, { flexDirection: rowDir }]}>
            <View style={{ flex: 1 }}>
              <Text style={[s.sectionTag, { textAlign, writingDirection }]}>
                {t('home.marketplace.tag', { defaultValue: 'Zero Waste Initiative' })}
              </Text>
              <Text style={[s.sectionTitle, { textAlign, writingDirection }]}>
                {t('home.marketplace.heading', {
                  defaultValue: 'Circular Wardrobe Marketplace',
                })}
              </Text>
            </View>
            <TouchableOpacity
              style={[s.viewAllBtn, { flexDirection: rowDir }]}
              onPress={() => navigation.navigate('MarketTab', { screen: 'Marketplace' })}
              accessibilityRole="button"
            >
              <Text style={s.viewAllText}>
                {t('home.marketplace.explore', { defaultValue: 'Explore' })}
              </Text>
              <ForwardIcon size={14} color={colors.primary} />
            </TouchableOpacity>
          </View>

          <Text style={[s.sectionDesc, { textAlign, writingDirection }]}>
            {t('home.marketplace.description', {
              defaultValue:
                'Buy, sell, or donate directly from your digital closet.',
            })}
          </Text>

          {marketListings.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[s.hStrip, { flexDirection: rowDir }]}
            >
              {marketListings.map((listing) => {
                const imgUri =
                  resolveImageUrl(listing.image_url) ||
                  (listing.thumbnail_data_url
                    ? resolveImageUrl(listing.thumbnail_data_url)
                    : undefined);
                const price = formatPrice(listing);
                const typeLabel =
                  listing.listing_type === 'swap'
                    ? t('home.marketplace.swap', { defaultValue: 'Swap' })
                    : listing.listing_type === 'donate'
                      ? t('home.marketplace.donate', { defaultValue: 'Donate' })
                      : price || t('home.marketplace.buy', { defaultValue: 'Buy' });

                return (
                  <TouchableOpacity
                    key={listing.id}
                    style={s.marketCard}
                    activeOpacity={0.85}
                    onPress={() =>
                      navigation.navigate('MarketTab', {
                        screen: 'ListingDetail',
                        params: { listingId: listing.id },
                      })
                    }
                    accessibilityRole="button"
                  >
                    <View style={s.marketImgWrap}>
                      {imgUri ? (
                        <Image
                          source={{ uri: imgUri }}
                          style={s.marketImg}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                        />
                      ) : (
                        <Lucide.ShoppingBag size={28} color={colors.mutedFg} />
                      )}
                      <View style={s.marketBadge}>
                        <Text style={s.marketBadgeText} numberOfLines={1}>
                          {typeLabel}
                        </Text>
                      </View>
                    </View>
                    <View style={s.marketBody}>
                      <Text
                        style={[s.marketTitle, { textAlign, writingDirection }]}
                        numberOfLines={1}
                      >
                        {listing.title}
                      </Text>
                      {listing.condition ? (
                        <Text
                          style={[s.marketMeta, { textAlign, writingDirection }]}
                          numberOfLines={1}
                        >
                          {t('home.marketplace.conditionLine', {
                            condition: listing.condition,
                            defaultValue: `Condition: ${listing.condition}`,
                          })}
                        </Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}

          <View style={[s.feeNoticeBar, { flexDirection: rowDir }]}>
            <Lucide.ShieldCheck size={14} color={colors.primary} />
            <Text style={[s.feeNoticeText, { textAlign, writingDirection }]}>
              {t('home.marketplace.feeNotice', {
                defaultValue:
                  'Transparent 7% platform fee after payment processing. Zero hidden charges.',
              })}
            </Text>
          </View>
        </View>

        {/* ── 8. Trend-Scout Editorial Feed ──────────────────────────── */}
        <View style={s.section}>
          <View style={[s.sectionHeaderRow, { flexDirection: rowDir }]}>
            <View style={{ flex: 1 }}>
              <Text style={[s.sectionTag, { textAlign, writingDirection }]}>
                {t('home.trendScoutSection.tag', {
                  defaultValue: 'Fashion Intelligence',
                })}
              </Text>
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
                  {t('common.viewAll', { defaultValue: 'View All' })}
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
            <View style={s.trendList}>
              {trends.map((card, i) => {
                const BucketIcon =
                  BUCKET_ICONS[card.bucket || ''] || DEFAULT_BUCKET_ICON;
                const chip = card.bucket
                  ? t(`trends.bucket.${card.bucket}`, {
                      defaultValue: card.label || card.bucket,
                    })
                  : card.label || '';
                const imgUri = resolveImageUrl(card.image_url);

                return (
                  <View key={card.id || i} style={s.trendCard}>
                    {imgUri ? (
                      <Image
                        source={{ uri: imgUri }}
                        style={s.trendImage}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : null}

                    <View style={[s.trendHeaderBand, { flexDirection: rowDir }]}>
                      <BucketIcon size={14} color={colors.primary} />
                      <Text style={s.trendChip} numberOfLines={1}>
                        {chip}
                      </Text>
                    </View>

                    <View style={s.trendBody}>
                      {card.headline ? (
                        <Text
                          style={[s.trendHeadline, { textAlign, writingDirection }]}
                          numberOfLines={2}
                        >
                          {card.headline}
                        </Text>
                      ) : null}
                      {card.summary ? (
                        <Text
                          style={[s.trendSummary, { textAlign, writingDirection }]}
                          numberOfLines={3}
                        >
                          {card.summary}
                        </Text>
                      ) : null}
                      {card.source_url ? (
                        <TouchableOpacity
                          onPress={() =>
                            Linking.openURL(card.source_url!).catch(() => {})
                          }
                          style={[s.sourceLink, { flexDirection: rowDir }]}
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
              })}
            </View>
          )}
        </View>

        {/* ── 9. Experts & Stylists Showcase ─────────────────────────── */}
        <View style={s.section}>
          <View style={[s.sectionHeaderRow, { flexDirection: rowDir }]}>
            <View style={{ flex: 1 }}>
              <Text style={[s.sectionTag, { textAlign, writingDirection }]}>
                {t('home.experts.tag', { defaultValue: 'Meet The Specialists' })}
              </Text>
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
                  expert.specialty ||
                  expert.professional?.profession ||
                  '';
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
      paddingTop: spacing[3],
      paddingBottom: spacing[8],
    },

    // Hero
    hero: {
      backgroundColor: colors.sand,
      borderRadius: radii['2xl'],
      marginHorizontal: spacing[4],
      marginBottom: spacing[4],
      padding: spacing[5],
      borderWidth: 1,
      borderColor: colors.border,
      ...shadows.sm,
    },
    eyebrowPill: {
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 6,
      paddingHorizontal: spacing[3],
      paddingVertical: 5,
      borderRadius: radii.full,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: spacing[3],
    },
    eyebrowText: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      flexShrink: 1,
    },
    greeting: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes['3xl'],
      color: colors.foreground,
      lineHeight: fontSizes['3xl'] * 1.15,
      marginBottom: spacing[2],
    },
    stylistWarm: {
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      color: colors.mutedFg,
      lineHeight: fontSizes.sm * 1.5,
      marginBottom: spacing[4],
    },
    ctaRow: {
      gap: spacing[2.5],
      marginBottom: spacing[3.5],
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
    chipRow: {
      gap: spacing[2],
      flexWrap: 'wrap',
    },
    chip: {
      alignItems: 'center',
      gap: 5,
      borderRadius: radii.full,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      paddingHorizontal: spacing[2.5],
      paddingVertical: 4,
    },
    chipText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
    },
    todayCard: {
      marginTop: spacing[4],
      borderRadius: radii.xl,
      borderWidth: 1,
      padding: spacing[3],
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing[3],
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
      paddingHorizontal: spacing[4],
      marginBottom: spacing[5],
    },
    kpiCard: {
      flex: 1,
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderRadius: radii.xl,
      borderWidth: 1,
      padding: spacing[3],
      justifyContent: 'space-between',
      minHeight: 102,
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

    // Shared Section Typography
    section: {
      paddingHorizontal: spacing[4],
      marginBottom: spacing[6],
    },
    sectionHeaderRow: {
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      gap: spacing[2],
      marginBottom: 4,
    },
    sectionTag: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      letterSpacing: 1.1,
      textTransform: 'uppercase',
      color: colors.primary,
      marginBottom: 4,
    },
    sectionTagInline: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      letterSpacing: 0.9,
      textTransform: 'uppercase',
      color: colors.primary,
    },
    sectionTitle: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.xl,
      color: colors.foreground,
      marginBottom: 4,
    },
    sectionDesc: {
      fontFamily: fonts.body,
      fontSize: fontSizes.xs + 1,
      color: colors.mutedFg,
      lineHeight: (fontSizes.xs + 1) * 1.48,
      marginBottom: spacing[3],
    },
    viewAllBtn: {
      alignItems: 'center',
      gap: 3,
      paddingBottom: 4,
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
      backgroundColor: colors.card,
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
      width: 34,
      height: 34,
      borderRadius: radii.md,
      backgroundColor: colors.secondary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepNum: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.lg,
      color: colors.border,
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

    // Horizontal strip
    hStrip: {
      gap: spacing[2.5],
      paddingVertical: 2,
    },
    closetTile: {
      width: 112,
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.lg,
      padding: spacing[2],
      ...shadows.sm,
    },
    closetTileImgWrap: {
      width: '100%',
      height: 98,
      borderRadius: radii.md,
      backgroundColor: isDark ? '#1F2937' : '#F8F6F2',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 6,
      overflow: 'hidden',
    },
    closetTileImg: {
      width: '92%',
      height: '92%',
    },
    closetTileLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.foreground,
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

    // Feature Highlight Cards (Shopping Assistant & Stylist)
    featureHighlightCard: {
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii['2xl'],
      padding: spacing[4],
      ...shadows.sm,
    },
    featureTagRow: {
      alignItems: 'center',
      gap: 6,
      marginBottom: 6,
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

    stylistShowcaseCard: {
      backgroundColor: colors.sand,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii['2xl'],
      padding: spacing[4],
      ...shadows.sm,
    },
    speedBadgeRow: {
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing[2],
      marginBottom: 8,
    },
    speedBadge: {
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.full,
      paddingHorizontal: spacing[2.5],
      paddingVertical: 3,
    },
    speedBadgeText: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      color: colors.primary,
    },

    // Marketplace
    marketCard: {
      width: 156,
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.xl,
      overflow: 'hidden',
      ...shadows.sm,
    },
    marketImgWrap: {
      width: '100%',
      height: 140,
      backgroundColor: colors.secondary,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    marketImg: {
      width: '100%',
      height: '100%',
    },
    marketBadge: {
      position: 'absolute',
      top: 8,
      left: 8,
      backgroundColor: colors.primary,
      borderRadius: radii.full,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    marketBadgeText: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      color: '#FFFFFF',
    },
    marketBody: {
      padding: spacing[2.5],
    },
    marketTitle: {
      fontFamily: fonts.bodySemiBold,
      fontSize: fontSizes.xs + 1,
      color: colors.foreground,
      marginBottom: 2,
    },
    marketMeta: {
      fontFamily: fonts.body,
      fontSize: 10,
      color: colors.mutedFg,
    },
    feeNoticeBar: {
      marginTop: spacing[3],
      backgroundColor: colors.secondary,
      borderRadius: radii.lg,
      paddingHorizontal: spacing[3],
      paddingVertical: spacing[2],
      alignItems: 'center',
      gap: spacing[2],
    },
    feeNoticeText: {
      flex: 1,
      fontFamily: fonts.body,
      fontSize: 11,
      color: colors.mutedFg,
      lineHeight: 16,
    },

    // Trend-Scout
    trendHeaderActions: {
      alignItems: 'center',
      gap: spacing[2],
    },
    adminRefreshBtn: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.secondary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    loadingBox: {
      paddingVertical: spacing[5],
      alignItems: 'center',
    },
    trendList: {
      gap: spacing[3],
    },
    trendCard: {
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.xl,
      overflow: 'hidden',
      ...shadows.sm,
    },
    trendImage: {
      width: '100%',
      height: 150,
    },
    trendHeaderBand: {
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing[3],
      paddingVertical: spacing[1.5],
      backgroundColor: colors.secondary,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    trendChip: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      color: colors.foreground,
    },
    trendBody: {
      padding: spacing[3],
    },
    trendHeadline: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.base,
      color: colors.foreground,
      marginBottom: 4,
    },
    trendSummary: {
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      color: colors.mutedFg,
      lineHeight: fontSizes.xs * 1.45,
      marginBottom: spacing[2],
    },
    sourceLink: {
      alignItems: 'center',
      gap: 4,
      marginTop: 2,
    },
    sourceText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: colors.primary,
    },

    // Experts
    expertCard: {
      width: 132,
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.xl,
      padding: spacing[3],
      alignItems: 'center',
      gap: 4,
      ...shadows.sm,
    },
    expertAvatarWrap: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.secondary,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      marginBottom: 4,
    },
    expertAvatar: {
      width: '100%',
      height: '100%',
    },
    expertName: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs + 1,
      color: colors.foreground,
    },
    expertRole: {
      fontFamily: fonts.body,
      fontSize: 10,
      color: colors.mutedFg,
    },
    expertMeta: {
      fontFamily: fonts.bodyMedium,
      fontSize: 10,
      color: colors.primary,
    },
    ratingRow: {
      alignItems: 'center',
      gap: 3,
      marginTop: 2,
    },
    ratingText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: colors.foreground,
    },

    // Footer
    adTickerWrap: {
      marginBottom: spacing[2],
    },
    footerWrap: {
      paddingHorizontal: spacing[4],
    },
  });
