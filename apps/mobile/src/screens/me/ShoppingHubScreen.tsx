/**
 * apps/mobile/src/screens/me/ShoppingHubScreen.tsx
 *
 * Mobile Shopping Hub — curated fashion store directory, saved/pinned
 * platforms, URL launcher into StoreWebViewBrowser (with floating
 * tape-measure Size Assistant), Request-a-Store modal, and quick link
 * to the URL & Screenshot Size Checker (ShoppingAssistantScreen).
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  I18nManager,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import * as Lucide from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import {
  buildCustomStoreFromUrl,
  CURATED_PLATFORMS,
  DEFAULT_SAVED_STORE_IDS,
  isUrlString,
  matchCuratedPlatform,
  normalizeShoppingUrl,
  SAVED_SHOPPING_STORES_KEY,
  STORE_CATEGORIES,
} from '@dressapp/api-client';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, radii, spacing } from '@mobile/theme/tokens';
import { useUserStore } from '@mobile/lib/stores';
import { PageHeroBanner } from '@mobile/components/common';
import { HelpFloater } from '@mobile/components/help';
import {
  RequestStoreModal,
  ShoppingFloater,
  StoreWebViewBrowser,
  type ShoppingStoreInfo,
} from '@mobile/components/shopping';

type ShoppingHubParams = {
  initialStoreId?: string;
  initialUrl?: string;
};

export function ShoppingHubScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<{ ShoppingHub: ShoppingHubParams }, 'ShoppingHub'>>();
  const { user } = useUserStore();
  const isRtl = I18nManager.isRTL;

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [savedStoreIds, setSavedStoreIds] = useState<string[]>(DEFAULT_SAVED_STORE_IDS);
  const [activeStore, setActiveStore] = useState<ShoppingStoreInfo | null>(null);
  const [activeInitialUrl, setActiveInitialUrl] = useState<string | undefined>(undefined);
  const [requestModalOpen, setRequestModalOpen] = useState(false);

  // Hydrate pinned stores from AsyncStorage
  useEffect(() => {
    AsyncStorage.getItem(SAVED_SHOPPING_STORES_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setSavedStoreIds(parsed.filter((x) => typeof x === 'string'));
        }
      })
      .catch(() => {});
  }, []);

  // Support optional route params to auto-open a store or URL
  useEffect(() => {
    const storeId = route.params?.initialStoreId;
    const initUrl = route.params?.initialUrl;
    if (storeId) {
      const target = CURATED_PLATFORMS.find(
        (p) => p.id === storeId.toLowerCase() || p.name.toLowerCase() === storeId.toLowerCase(),
      );
      if (target) {
        launchStore(target, initUrl);
      }
    } else if (initUrl) {
      const matched = matchCuratedPlatform(initUrl);
      launchStore(matched || buildCustomStoreFromUrl(initUrl), normalizeShoppingUrl(initUrl));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params?.initialStoreId, route.params?.initialUrl]);

  const toggleSaveStore = (storeId: string) => {
    setSavedStoreIds((prev) => {
      const next = prev.includes(storeId) ? prev.filter((id) => id !== storeId) : [...prev, storeId];
      AsyncStorage.setItem(SAVED_SHOPPING_STORES_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const launchStore = (store: ShoppingStoreInfo, overrideUrl?: string) => {
    setActiveStore(store);
    setActiveInitialUrl(overrideUrl || store.url);
  };

  const handleSearchOrUrlSubmit = () => {
    const q = query.trim();
    if (!q) return;

    if (isUrlString(q)) {
      const fullUrl = normalizeShoppingUrl(q);
      const matched = matchCuratedPlatform(fullUrl);
      if (matched) {
        launchStore(matched, fullUrl);
      } else {
        launchStore(buildCustomStoreFromUrl(fullUrl), fullUrl);
      }
      return;
    }

    const exact = CURATED_PLATFORMS.find((p) => p.name.toLowerCase() === q.toLowerCase());
    if (exact) {
      launchStore(exact);
    }
  };

  const savedStores = useMemo(
    () => savedStoreIds.map((id) => CURATED_PLATFORMS.find((p) => p.id === id)).filter(Boolean) as ShoppingStoreInfo[],
    [savedStoreIds],
  );

  const filteredPlatforms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CURATED_PLATFORMS.filter((p) => {
      const matchesCat = selectedCategory === 'all' || p.category === selectedCategory;
      const matchesQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.domain.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return matchesCat && matchesQ;
    });
  }, [query, selectedCategory]);

  const measurements = user?.body_measurements || user?.measurements || {};
  const hasMeasurements = Boolean(
    measurements.chest ||
      measurements.waist ||
      measurements.hip ||
      measurements.foot_length ||
      measurements.shirt_size ||
      measurements.pants_size ||
      measurements.shoe_size,
  );

  const navigateToProfile = () => {
    navigation.navigate('MeTab', { screen: 'Profile' });
  };

  const navigateToPricing = () => {
    navigation.navigate('MeTab', { screen: 'Pricing' });
  };

  const navigateToItem = (itemId: string) => {
    navigation.navigate('ClosetTab', { screen: 'ItemDetail', params: { itemId } });
  };

  const openSizeScanner = (url?: string, storeName?: string) => {
    navigation.navigate('ShoppingAssistant', {
      initialUrl: url || undefined,
      initialStore: storeName || undefined,
    });
  };

  const BackIcon = isRtl ? Lucide.ArrowRight : Lucide.ArrowLeft;
  const categoryLabel = (catId: string) => {
    const found = STORE_CATEGORIES.find((c) => c.id === catId);
    if (!found) return catId.replace('_', ' ');
    return t(found.labelKey, { defaultValue: found.defaultLabel });
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Editorial Hero Banner */}
      <PageHeroBanner image={require('@mobile/assets/img/inner6.webp')} minHeight={156}>
        <View style={styles.bannerInner}>
          <View style={[styles.bannerTopRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity
              onPress={() => navigation.goBack()}
              style={styles.backBtn}
              accessibilityRole="button"
              accessibilityLabel={t('common.back', { defaultValue: 'Back' })}
            >
              <BackIcon size={20} color="#FFFFFF" />
            </TouchableOpacity>
            <Text style={styles.bannerTitle} numberOfLines={1}>
              {t('shoppingHub.title', { defaultValue: 'DressApp Shopping Hub' })}
            </Text>
            <HelpFloater screenTopic="shopping-assistant" />
          </View>
          <Text style={[styles.bannerSubtitle, isRtl && { textAlign: 'right' }]} numberOfLines={2}>
            {t('shoppingHub.subtitle', {
              defaultValue:
                'Shop your favorite fashion platforms with real-time size recommendations matching your body measurements.',
            })}
          </Text>
          <View style={[styles.bannerPillsRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity
              style={styles.bannerPill}
              onPress={navigateToProfile}
              accessibilityRole="button"
            >
              <Lucide.Ruler size={13} color={hasMeasurements ? '#6EE7B7' : '#FCD34D'} />
              <Text style={styles.bannerPillText}>
                {hasMeasurements
                  ? t('shoppingHub.measurementsReady', { defaultValue: 'Measurements Active' })
                  : t('shoppingHub.addMeasurements', { defaultValue: 'Add Measurements' })}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.bannerPill, { backgroundColor: 'rgba(15, 118, 110, 0.9)' }]}
              onPress={() => openSizeScanner()}
              accessibilityRole="button"
            >
              <Lucide.Camera size={13} color="#FFFFFF" />
              <Text style={styles.bannerPillText}>
                {t('profile.openMobileAssistant', { defaultValue: 'Launch Size Checker' })}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </PageHeroBanner>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Unified Search & URL Launcher Bar */}
        <View style={[styles.searchCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.searchRow}>
            <View style={[styles.searchInputWrap, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              <Lucide.Search size={16} color={colors.mutedFg} />
              <TextInput
                style={[styles.searchInput, { color: colors.foreground }]}
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={handleSearchOrUrlSubmit}
                returnKeyType={isUrlString(query) ? 'go' : 'search'}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder={t('shoppingHub.searchPlaceholder', {
                  defaultValue: 'Search Zara, ASOS, H&M, or paste any store URL...',
                })}
                placeholderTextColor={colors.mutedFg}
              />
              {query ? (
                <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Lucide.X size={16} color={colors.mutedFg} />
                </TouchableOpacity>
              ) : null}
            </View>
            <TouchableOpacity
              style={[styles.goBtn, { backgroundColor: colors.primary }]}
              onPress={handleSearchOrUrlSubmit}
              accessibilityRole="button"
            >
              <Text style={styles.goBtnText}>
                {isUrlString(query)
                  ? t('shoppingHub.open', { defaultValue: 'Open' })
                  : t('common.search', { defaultValue: 'Search' })}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Saved / Pinned Platforms */}
        {savedStores.length > 0 ? (
          <View style={styles.section}>
            <View style={[styles.sectionHeader, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <View style={[styles.sectionTitleRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <Lucide.Star size={15} color="#F59E0B" fill="#F59E0B" />
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                  {t('shoppingHub.savedPlatforms', { defaultValue: 'Saved Platforms' })}
                </Text>
              </View>
              <Text style={[styles.sectionCount, { color: colors.mutedFg }]}>
                {savedStores.length} {t('shoppingHub.pinned', { defaultValue: 'pinned' })}
              </Text>
            </View>

            <View style={styles.savedGrid}>
              {savedStores.map((store) => (
                <View
                  key={store.id}
                  style={[styles.savedCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <View style={[styles.savedTopRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <View style={[styles.brandLogoSm, { backgroundColor: store.color || '#0EA5E9' }]}>
                      <Text style={styles.brandLogoTextSm}>{store.logoText || store.name.slice(0, 2)}</Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => toggleSaveStore(store.id)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityLabel={t('shoppingHub.unpin', { defaultValue: 'Unpin' })}
                    >
                      <Lucide.Star size={15} color="#F59E0B" fill="#F59E0B" />
                    </TouchableOpacity>
                  </View>

                  <Text style={[styles.savedName, { color: colors.foreground }]} numberOfLines={1}>
                    {store.name}
                  </Text>
                  <Text style={[styles.savedDomain, { color: colors.mutedFg }]} numberOfLines={1}>
                    {store.domain}
                  </Text>

                  <View style={styles.savedActions}>
                    <TouchableOpacity
                      style={[styles.shopBtn, { backgroundColor: colors.primary }]}
                      onPress={() => launchStore(store)}
                      accessibilityRole="button"
                    >
                      <Lucide.Sparkles size={12} color="#FFFFFF" />
                      <Text style={styles.shopBtnText}>
                        {t('shoppingHub.shop', { defaultValue: 'Shop' })}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.extIconBtn, { borderColor: colors.border }]}
                      onPress={() => Linking.openURL(store.url).catch(() => {})}
                      accessibilityLabel={t('shoppingHub.openExternal', { defaultValue: 'Open externally' })}
                    >
                      <Lucide.ExternalLink size={13} color={colors.mutedFg} />
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {/* Category Filter Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryRow}
        >
          {STORE_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <TouchableOpacity
                key={cat.id}
                style={[
                  styles.catPill,
                  {
                    backgroundColor: active ? colors.primary : colors.card,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => setSelectedCategory(cat.id)}
                accessibilityRole="button"
              >
                <Text style={[styles.catPillText, { color: active ? '#FFFFFF' : colors.foreground }]}>
                  {t(cat.labelKey, { defaultValue: cat.defaultLabel })}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Directory List */}
        <View style={styles.directoryList}>
          {filteredPlatforms.map((store) => {
            const isSaved = savedStoreIds.includes(store.id);
            return (
              <View
                key={store.id}
                style={[
                  styles.dirCard,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    flexDirection: isRtl ? 'row-reverse' : 'row',
                  },
                ]}
              >
                <View style={[styles.dirLeft, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <View style={[styles.brandLogo, { backgroundColor: store.color || '#0EA5E9' }]}>
                    <Text style={styles.brandLogoText}>{store.logoText || store.name.slice(0, 2)}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.dirName, { color: colors.foreground }]} numberOfLines={1}>
                      {store.name}
                    </Text>
                    <Text style={[styles.dirDomain, { color: colors.mutedFg }]} numberOfLines={1}>
                      {store.domain}
                    </Text>
                    <Text style={[styles.dirCategory, { color: colors.mutedFg }]} numberOfLines={1}>
                      {categoryLabel(store.category)}
                    </Text>
                  </View>
                </View>

                <View style={[styles.dirActions, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <TouchableOpacity
                    onPress={() => toggleSaveStore(store.id)}
                    style={styles.pinBtn}
                    accessibilityLabel={
                      isSaved
                        ? t('shoppingHub.unpin', { defaultValue: 'Unpin' })
                        : t('shoppingHub.pin', { defaultValue: 'Save platform' })
                    }
                  >
                    <Lucide.Star
                      size={17}
                      color={isSaved ? '#F59E0B' : colors.mutedFg}
                      fill={isSaved ? '#F59E0B' : 'transparent'}
                    />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.launchBtn, { backgroundColor: colors.primary }]}
                    onPress={() => launchStore(store)}
                    accessibilityRole="button"
                  >
                    <Lucide.Sparkles size={13} color="#FFFFFF" />
                    <Text style={styles.launchBtnText}>
                      {t('shoppingHub.launch', { defaultValue: 'Launch' })}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}

          {/* Custom Store Card when no matches */}
          {query.trim().length > 0 && filteredPlatforms.length === 0 ? (
            <View style={[styles.customCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Lucide.Globe size={30} color={colors.primary} />
              <Text style={[styles.customTitle, { color: colors.foreground }]}>
                {t('shoppingHub.customStoreTitle', { defaultValue: 'Shop on Custom Platform' })}
              </Text>
              <Text style={[styles.customDesc, { color: colors.mutedFg }]}>
                {t('shoppingHub.customStoreDesc', {
                  defaultValue: 'Open any website with the DressApp Sizing Assistant active.',
                })}
              </Text>
              <TouchableOpacity
                style={[styles.customBtn, { backgroundColor: colors.primary }]}
                onPress={() => {
                  const full = normalizeShoppingUrl(query);
                  launchStore(buildCustomStoreFromUrl(full), full);
                }}
              >
                <Lucide.Sparkles size={14} color="#FFFFFF" />
                <Text style={styles.customBtnText}>
                  {t('shoppingHub.launchCustom', { defaultValue: 'Launch Assistant on This Store' })}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {/* Request a Store Footer Card */}
        <TouchableOpacity
          style={[styles.requestCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={() => setRequestModalOpen(true)}
          accessibilityRole="button"
        >
          <Lucide.PlusCircle size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.requestTitle, { color: colors.foreground }]}>
              {t('shoppingHub.requestStoreTitle', { defaultValue: 'Request a Store' })}
            </Text>
            <Text style={[styles.requestDesc, { color: colors.mutedFg }]}>
              {t('shoppingHub.requestStoreDesc', {
                defaultValue: "Can't find your favorite store? Send us the link and we'll add it.",
              })}
            </Text>
          </View>
          <Lucide.ChevronRight size={16} color={colors.mutedFg} />
        </TouchableOpacity>
      </ScrollView>

      {/* Draggable Floating Tape Measure → Opens Link & Screenshot Size Checker */}
      <ShoppingFloater
        onPress={() => openSizeScanner()}
        bottomOffset={150}
        storageKey="dressapp.shopping_fab_pos.hub"
      />

      {/* Full-Screen In-App WebView Retailer Browser */}
      <StoreWebViewBrowser
        visible={Boolean(activeStore)}
        store={activeStore}
        initialUrl={activeInitialUrl}
        user={user}
        onClose={() => {
          setActiveStore(null);
          setActiveInitialUrl(undefined);
        }}
        onOpenScanner={(url, storeName) => openSizeScanner(url, storeName)}
        onOpenMeasurements={navigateToProfile}
        onOpenPricing={navigateToPricing}
        onViewInCloset={navigateToItem}
      />

      {/* Request a Missing Store Modal */}
      <RequestStoreModal
        visible={requestModalOpen}
        user={user}
        onClose={() => setRequestModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  bannerInner: {
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.xs,
  },
  bannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.lg,
  },
  bannerSubtitle: {
    color: 'rgba(255,255,255,0.88)',
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    lineHeight: 17,
  },
  bannerPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs + 2,
    marginTop: 2,
  },
  bannerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.full,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
  },
  bannerPillText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodySemiBold,
    fontSize: 11,
  },
  scrollContent: {
    padding: spacing.md,
    paddingBottom: 140,
    gap: spacing.md,
  },
  searchCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.sm,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  searchInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    borderRadius: radii.lg,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: fontSizes.xs + 1,
    paddingVertical: 0,
  },
  goBtn: {
    height: 42,
    paddingHorizontal: spacing.md,
    borderRadius: radii.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
  },
  section: {
    gap: spacing.xs + 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  sectionCount: {
    fontFamily: fonts.body,
    fontSize: 11,
  },
  savedGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  savedCard: {
    width: '48.2%',
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.sm + 2,
    gap: 4,
  },
  savedTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  brandLogoSm: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandLogoTextSm: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 9,
  },
  savedName: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
  },
  savedDomain: {
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  savedActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  shopBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 32,
    borderRadius: radii.md,
  },
  shopBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 11,
  },
  extIconBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryRow: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
    paddingVertical: 2,
  },
  catPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  catPillText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  directoryList: {
    gap: spacing.xs + 2,
  },
  dirCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.sm + 2,
  },
  dirLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
    minWidth: 0,
  },
  brandLogo: {
    width: 42,
    height: 42,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandLogoText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 10,
  },
  dirName: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  dirDomain: {
    fontFamily: fonts.body,
    fontSize: 11,
  },
  dirCategory: {
    fontFamily: fonts.bodyMedium,
    fontSize: 10,
    marginTop: 1,
  },
  dirActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  pinBtn: {
    padding: 6,
  },
  launchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: radii.md,
  },
  launchBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  customCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  customTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.md,
    textAlign: 'center',
  },
  customDesc: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    textAlign: 'center',
    lineHeight: 17,
  },
  customBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: spacing.md,
    borderRadius: radii.lg,
    marginTop: 4,
  },
  customBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  requestCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.md,
  },
  requestTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
  },
  requestDesc: {
    fontFamily: fonts.body,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 2,
  },
});
