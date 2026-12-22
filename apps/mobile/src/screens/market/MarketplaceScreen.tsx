/**
 * apps/mobile/src/screens/market/MarketplaceScreen.tsx
 *
 * Full-featured Marketplace Screen with 1:1 parity to apps/web/src/pages/Marketplace.jsx:
 *   - 3 Primary Tabs: Browse / My Listings / Orders & Transactions
 *   - Intent Modes: All, For Sale, Swap, Donate, Rent, Retail
 *   - Category Filters: All, Top, Bottom, Full Body, Outerwear, Footwear, Accessories
 *   - Search & Radius filters
 *   - Instant in-memory caching via useMarketplaceStore
 *   - Action to create listing from closet items
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
  I18nManager,
  TextInput,
  ScrollView,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import { useMarketplaceStore, ListingItem, TransactionItem } from '@mobile/lib/stores/marketplaceStore';
import { labelForCategory, labelForIntent, labelForCondition } from '@mobile/lib/taxonomy';
import { getItemImageUrl, resolveImageUrl } from '@mobile/lib/imageUtils';
import { getSearchNeedles } from '@mobile/lib/fashionSynonyms';
import { getCardFitBadge } from '@mobile/lib/fitCompatibility';
import { HelpFloater } from '@mobile/components/help';
import { ScrollToTopFloater } from '@mobile/components/common/ScrollToTopFloater';
import { useScreenScrollRestoration } from '@mobile/hooks/useScreenScrollRestoration';
import { PageHeroBanner } from '@mobile/components/common';
import { LanguagePicker } from '@mobile/components/LanguagePicker';
import type { MarketStackParamList } from '@mobile/navigation/types';

type MarketNavProp = NativeStackNavigationProp<MarketStackParamList, 'Marketplace'>;

const INTENT_MODES = [
  { id: 'all', labelKey: 'closet.filterAll', fallback: 'All' },
  { id: 'for_sale', labelKey: 'taxonomy.intent.for_sale', fallback: 'For Sale' },
  { id: 'swap', labelKey: 'taxonomy.intent.swap', fallback: 'Swap' },
  { id: 'donate', labelKey: 'taxonomy.intent.donate', fallback: 'Donate' },
  { id: 'rent', labelKey: 'taxonomy.intent.rent', fallback: 'Rent' },
  { id: 'Retail', labelKey: 'taxonomy.source.Retail', fallback: 'Retail' },
] as const;

const CATEGORY_TABS = [
  'all',
  'Top',
  'Bottom',
  'Full Body',
  'Outerwear',
  'Footwear',
  'Accessories',
] as const;

function matchesCategory(itemCat?: string, filterCat?: string): boolean {
  if (!filterCat || filterCat === 'all') return true;
  if (!itemCat) return false;
  const ic = itemCat.toLowerCase().trim();
  const fc = filterCat.toLowerCase().trim();
  if (ic === fc) return true;
  if (fc === 'accessories' && (ic.includes('accessor') || ic.includes('bag') || ic.includes('hat') || ic.includes('belt') || ic.includes('jewel') || ic.includes('scarf'))) return true;
  if (fc === 'full body' && (ic.includes('dress') || ic.includes('jumpsuit') || ic.includes('suit') || ic.includes('body') || ic.includes('romper') || ic.includes('full'))) return true;
  if (fc === 'top' && (ic.includes('top') || ic.includes('shirt') || ic.includes('tee') || ic.includes('sweater') || ic.includes('blouse') || ic.includes('hoodie') || ic.includes('tank'))) return true;
  if (fc === 'bottom' && (ic.includes('bottom') || ic.includes('pant') || ic.includes('jean') || ic.includes('short') || ic.includes('skirt') || ic.includes('trouser') || ic.includes('legging'))) return true;
  if (fc === 'outerwear' && (ic.includes('outer') || ic.includes('jacket') || ic.includes('coat') || ic.includes('blazer') || ic.includes('parka') || ic.includes('cardigan'))) return true;
  if (fc === 'footwear' && (ic.includes('foot') || ic.includes('shoe') || ic.includes('sneaker') || ic.includes('boot') || ic.includes('sandal') || ic.includes('heel') || ic.includes('flat'))) return true;
  return ic.includes(fc) || fc.includes(ic);
}

export function MarketplaceScreen() {
  const { t } = useTranslation();
  const navigation = useNavigation<MarketNavProp>();
  const { colors, isDark } = useTheme();
  const isRtl = I18nManager.isRTL;

  const [activeMainTab, setActiveMainTab] = useState<'browse' | 'my_listings' | 'transactions'>('browse');
  const [activeIntent, setActiveIntent] = useState<string>('all');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [fitsMeOnly, setFitsMeOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  // Fast Scroll to Top floater state & scroll restoration
  const flatListRef = useRef<FlatList>(null);
  const { onScroll: onRestorationScroll, scrollToTop: restorationScrollToTop } =
    useScreenScrollRestoration('Marketplace', flatListRef);
  const [showScrollTop, setShowScrollTop] = useState(false);

  // Horizontal chips refs for RTL auto-alignment
  const intentScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const catScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const hasScrolledIntentRef = useRef(false);
  const hasScrolledCatRef = useRef(false);

  const handleScroll = (e: any) => {
    onRestorationScroll(e);
    const y = e?.nativeEvent?.contentOffset?.y ?? 0;
    if (y > 250 && !showScrollTop) {
      setShowScrollTop(true);
    } else if (y <= 250 && showScrollTop) {
      setShowScrollTop(false);
    }
  };

  const {
    browseItems,
    myListings,
    transactions,
    loading,
    fetchBrowse,
    fetchMyListings,
    fetchTransactions,
  } = useMarketplaceStore();

  const loadData = useCallback(async (force = false) => {
    if (activeMainTab === 'browse') {
      if (force || browseItems.length === 0) {
        await fetchBrowse(fitsMeOnly ? { fits_me: true } : {}, { force });
      }
    } else if (activeMainTab === 'my_listings') {
      if (force || myListings.length === 0) {
        await fetchMyListings(force);
      }
    } else if (activeMainTab === 'transactions') {
      if (force || transactions.length === 0) {
        await fetchTransactions({ force });
      }
    }
  }, [activeMainTab, browseItems.length, myListings.length, transactions.length, fitsMeOnly, fetchBrowse, fetchMyListings, fetchTransactions]);

  const handleToggleFitsMe = useCallback(() => {
    setFitsMeOnly((prev) => {
      const next = !prev;
      fetchBrowse(next ? { fits_me: true } : {}, { force: true });
      return next;
    });
  }, [fetchBrowse]);

  useEffect(() => {
    loadData();
  }, [activeMainTab]);

  // When screen regains focus, quietly refresh active tab if needed
  useFocusEffect(
    useCallback(() => {
      loadData(false);
    }, [loadData])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadData(true);
    setRefreshing(false);
  }, [loadData]);

  // Filtered browse list with instant 0ms client-side filtering
  const filteredBrowse = useMemo(() => {
    let list = browseItems;

    // Filter by Intent / Mode
    if (activeIntent !== 'all') {
      if (activeIntent === 'Retail') {
        list = list.filter((it: any) => it.source === 'Retail' || it.is_retail);
      } else if (activeIntent === 'for_sale') {
        list = list.filter((it: any) => (it.listing_type === 'sale' || it.listing_type === 'sell' || it.mode === 'sell' || it.mode === 'sale') && (it.price_cents > 0 || it.financial_metadata?.list_price_cents > 0));
      } else if (activeIntent === 'swap') {
        list = list.filter((it: any) => it.listing_type === 'swap' || it.mode === 'swap');
      } else if (activeIntent === 'donate') {
        list = list.filter((it: any) => it.listing_type === 'donate' || it.mode === 'donate' || it.price_cents === 0 || it.financial_metadata?.list_price_cents === 0);
      } else if (activeIntent === 'rent') {
        list = list.filter((it: any) => it.listing_type === 'rent' || it.mode === 'rent');
      }
    }

    // Filter by Category
    if (activeCategory !== 'all') {
      list = list.filter((it) => matchesCategory(it.category, activeCategory));
    }

    // Filter by Fits Me when active (defense-in-depth with server fits_me=true)
    if (fitsMeOnly) {
      list = list.filter(
        (it: any) => !it.fit_match || it.fit_match.fits_me_eligible === true
      );
    }

    // Filter by Search text
    if (searchQuery.trim()) {
      const needles = getSearchNeedles(searchQuery);
      if (needles.length > 0) {
        list = list.filter((it: any) => {
          const tagsStr = Array.isArray(it.tags) ? it.tags.join(' ') : (it.tags || '');
          const culturalTagsStr = Array.isArray(it.cultural_tags) ? it.cultural_tags.join(' ') : (it.cultural_tags || '');
          const haystack = [
            it.title,
            it.brand,
            it.category,
            it.description,
            tagsStr,
            culturalTagsStr,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return needles.some((n) => haystack.includes(n));
        });
      }
    }
    return list;
  }, [browseItems, activeIntent, activeCategory, fitsMeOnly, searchQuery]);

  const s = makeStyles(colors);

  const renderListingCard = ({ item }: { item: any }) => {
    const thumb = getItemImageUrl(item) || resolveImageUrl(
      item.reconstruct_image_url ||
      item.reconstructed_image_url ||
      item.clean_image_url ||
      (Array.isArray(item.images) && item.images[0]) ||
      item.thumbnail_data_url ||
      item.image_url
    ) || undefined;

    const isFree = item.listing_type === 'donate' || item.price_cents === 0;
    const isSwap = item.listing_type === 'swap';
    const fitBadge = getCardFitBadge(item, t);

    let priceTag = '—';
    if (isFree) {
      priceTag = t('market.free', { defaultValue: 'Free' });
    } else if (isSwap) {
      priceTag = t('market.swap', { defaultValue: 'Swap' });
    } else if (typeof item.price_cents === 'number' && !isNaN(item.price_cents)) {
      priceTag = `${(item.price_cents / 100).toFixed(2)} ${item.currency || '€'}`;
    }

    return (
      <TouchableOpacity
        style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}
        onPress={() => navigation.navigate('ListingDetail', { listingId: item.id })}
        activeOpacity={0.8}
      accessibilityRole="button" >
        <View style={[s.cardImageWrap, { backgroundColor: colors.cardOffWhite }]}>
          {thumb ? (
            <Image
              source={{ uri: thumb }}
              style={s.cardImage}
              resizeMode="contain"
            />
          ) : (
            <Lucide.ShoppingBag size={32} color={colors.mutedFg} />
          )}

          {/* Type Badge */}
          <View
            style={[
              s.typeBadge,
              {
                backgroundColor: isFree
                  ? 'rgba(16, 185, 129, 0.9)'
                  : isSwap
                  ? 'rgba(139, 92, 246, 0.9)'
                  : 'rgba(35, 139, 130, 0.9)',
              },
            ]}
          >
            <Text style={s.typeBadgeText}>
              {labelForIntent(item.listing_type, t) || item.listing_type || 'Sale'}
            </Text>
          </View>
          {fitBadge ? (
            <View
              style={[
                s.typeBadge,
                {
                  right: undefined,
                  left: 8,
                  backgroundColor:
                    fitBadge.tone === 'match'
                      ? 'rgba(5, 150, 105, 0.92)'
                      : fitBadge.tone === 'close'
                      ? 'rgba(217, 119, 6, 0.92)'
                      : 'rgba(225, 29, 72, 0.9)',
                },
              ]}
            >
              <Text style={s.typeBadgeText}>{fitBadge.label}</Text>
            </View>
          ) : null}
        </View>

        <View style={s.cardInfo}>
          <Text style={[s.cardTitle, { color: colors.foreground }]} numberOfLines={1}>
            {item.title || t('market.garment', { defaultValue: 'Garment' })}
          </Text>

          <View style={s.cardMetaRow}>
            {item.brand ? (
              <Text style={[s.cardBrand, { color: colors.mutedFg }]} numberOfLines={1}>
                {item.brand}
              </Text>
            ) : null}
            {item.size ? (
              <Text style={[s.cardSize, { color: colors.mutedFg }]}>• {item.size}</Text>
            ) : null}
          </View>

          <Text style={[s.priceText, { color: colors.primary }]}>{priceTag}</Text>
          {Array.isArray(item.tags) && item.tags.length > 0 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 3, marginTop: 4 }}>
              {item.tags.slice(0, 2).map((tg: string, idx: number) => (
                <View key={idx} style={{ backgroundColor: colors.secondary, paddingHorizontal: 4, paddingVertical: 1, borderRadius: 4 }}>
                  <Text style={{ fontSize: 8, color: colors.mutedFg, fontFamily: fonts.body }}>#{tg}</Text>
                </View>
              ))}
              {item.tags.length > 2 ? (
                <Text style={{ fontSize: 8, color: colors.mutedFg, alignSelf: 'center' }}>+{item.tags.length - 2}</Text>
              ) : null}
            </View>
          ) : null}
        </View>
      </TouchableOpacity>
    );
  };

  const renderTransactionCard = ({ item }: { item: TransactionItem }) => (
    <View style={[s.txCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={s.txHeader}>
        <Text style={[s.txTitle, { color: colors.foreground }]}>{item.title}</Text>
        <View style={[s.statusPill, { backgroundColor: colors.secondary }]}>
          <Text style={[s.statusText, { color: colors.primary }]}>{item.status}</Text>
        </View>
      </View>
      <View style={s.txFooter}>
        <Text style={[s.txRole, { color: colors.mutedFg }]}>
          {item.role === 'buyer'
            ? t('market.buying', { defaultValue: 'Purchase' })
            : t('market.selling', { defaultValue: 'Sale' })}
        </Text>
        <Text style={[s.txAmount, { color: colors.foreground }]}>
          {item.amount_cents != null ? (item.amount_cents / 100).toFixed(2) : '0.00'} {item.currency || 'USD'}
        </Text>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={[s.root, { backgroundColor: colors.background }]} edges={['top']}>
      {/* ── Editorial Hero Banner ───────────────────────────────────── */}
      <PageHeroBanner
        image={require('@mobile/assets/img/inner6.webp')}
        minHeight={165}
      >
        <View style={s.bannerHeader}>
          <View style={s.bannerTopRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.bannerTitle} numberOfLines={1}>
                {t('market.title', { defaultValue: 'Marketplace' })} - {t('market.hero', { defaultValue: 'Swap & Shop' })}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <LanguagePicker variant="hero" testIdSuffix="market" />
              <HelpFloater screenTopic="marketplace" />
              <TouchableOpacity
                style={s.bannerCreateBtn}
                onPress={() => navigation.navigate('CreateListing')}
                activeOpacity={0.85}
              accessibilityRole="button" >
                <Lucide.Plus size={15} color="#FFF" />
                <Text style={s.bannerCreateBtnText}>{t('market.sell', { defaultValue: 'List Item' })}</Text>
              </TouchableOpacity>
            </View>
          </View>

          <Text style={s.bannerSubtitle} numberOfLines={2}>
            {t('market.heroSubtitle', {
              defaultValue: 'Discover pre-loved fashion, list your wardrobe, or connect with nearby buyers and sellers.',
            })}
          </Text>

          <View style={{ flexDirection: isRtl ? 'row-reverse' : 'row', gap: spacing.xs, marginTop: 4 }}>
            <TouchableOpacity
              style={[s.bannerCreateBtn, { backgroundColor: 'rgba(15, 23, 42, 0.65)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' }]}
              onPress={() => navigation.navigate('ShoppingHub')}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={t('shoppingHub.openHub', { defaultValue: 'Shopping Hub' })}
            >
              <Lucide.Globe size={14} color="#FFF" />
              <Text style={s.bannerCreateBtnText}>{t('shoppingHub.openHub', { defaultValue: 'Shopping Hub' })}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </PageHeroBanner>

      {/* Main Tabs (Browse / My Listings / Transactions) */}
      <View style={[s.mainTabs, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          style={[s.mainTabPill, activeMainTab === 'browse' && s.mainTabPillActive]}
          onPress={() => setActiveMainTab('browse')}
        accessibilityRole="button" >
          <Lucide.Store size={15} color={activeMainTab === 'browse' ? '#FFFFFF' : colors.mutedFg} />
          <Text style={[s.mainTabLabel, { color: activeMainTab === 'browse' ? '#FFFFFF' : colors.mutedFg }]}>
            {t('market.browse', { defaultValue: 'Browse' })}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[s.mainTabPill, activeMainTab === 'my_listings' && s.mainTabPillActive]}
          onPress={() => setActiveMainTab('my_listings')}
        accessibilityRole="button" >
          <Lucide.Tag size={15} color={activeMainTab === 'my_listings' ? '#FFFFFF' : colors.mutedFg} />
          <Text style={[s.mainTabLabel, { color: activeMainTab === 'my_listings' ? '#FFFFFF' : colors.mutedFg }]}>
            {t('market.myListings', { defaultValue: 'My Listings' })}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[s.mainTabPill, activeMainTab === 'transactions' && s.mainTabPillActive]}
          onPress={() => setActiveMainTab('transactions')}
        accessibilityRole="button" >
          <Lucide.Receipt size={15} color={activeMainTab === 'transactions' ? '#FFFFFF' : colors.mutedFg} />
          <Text style={[s.mainTabLabel, { color: activeMainTab === 'transactions' ? '#FFFFFF' : colors.mutedFg }]}>
            {t('market.orders', { defaultValue: 'Orders' })}
          </Text>
        </TouchableOpacity>
      </View>

      {activeMainTab === 'browse' ? (
        <>
          {/* Search Bar */}
          <View style={[s.searchRow, { borderBottomColor: colors.border }]}>
            <View style={[s.searchBox, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              <Lucide.Search size={16} color={colors.mutedFg} />
              <TextInput
                style={[s.searchInput, { color: colors.foreground }]}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder={t('market.searchPlaceholder', { defaultValue: 'Search listings, brands, styles…' })}
                placeholderTextColor={colors.mutedFg}
              accessibilityLabel={t('market.searchPlaceholder', { defaultValue: 'Search listings, brands, styles…' })} />
              {searchQuery ? (
                <TouchableOpacity onPress={() => setSearchQuery('')} accessibilityRole="button" accessibilityLabel="Close" >
                  <Lucide.X size={16} color={colors.mutedFg} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          {/* Mode / Intent Filter Chips */}
          <ScrollView
            ref={intentScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={s.filterScrollView}
            contentContainerStyle={s.filterRow}
            onContentSizeChange={() => {
              if (isRtl && !hasScrolledIntentRef.current) {
                intentScrollRef.current?.scrollToEnd({ animated: false });
                hasScrolledIntentRef.current = true;
              }
            }}
          >
            <TouchableOpacity
              style={[
                s.filterChip,
                {
                  flexDirection: 'row',
                  gap: 5,
                  backgroundColor: fitsMeOnly ? '#059669' : colors.card,
                  borderColor: fitsMeOnly ? '#059669' : colors.border,
                },
              ]}
              onPress={handleToggleFitsMe}
              activeOpacity={0.8}
            accessibilityRole="button" >
              <Lucide.Ruler size={13} color={fitsMeOnly ? '#FFF' : colors.primary} />
              <Text
                style={[
                  s.filterChipText,
                  { color: fitsMeOnly ? '#FFF' : colors.primary },
                ]}
              >
                {t('market.fitsMeFilter', { defaultValue: 'Fits Me' })}
              </Text>
            </TouchableOpacity>
            {INTENT_MODES.map((mode) => {
              const isSelected = activeIntent === mode.id;
              return (
                <TouchableOpacity
                  key={mode.id}
                  style={[
                    s.filterChip,
                    { backgroundColor: isSelected ? colors.primary : colors.card, borderColor: isSelected ? colors.primary : colors.border },
                  ]}
                  onPress={() => setActiveIntent(mode.id)}
                  activeOpacity={0.8}
                accessibilityRole="button" >
                  <Text
                    style={[
                      s.filterChipText,
                      { color: isSelected ? '#FFF' : colors.mutedFg },
                    ]}
                  >
                    {t(mode.labelKey, { defaultValue: mode.fallback })}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Category Chips */}
          <ScrollView
            ref={catScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={s.categoryScrollView}
            contentContainerStyle={s.categoryRow}
            onContentSizeChange={() => {
              if (isRtl && !hasScrolledCatRef.current) {
                catScrollRef.current?.scrollToEnd({ animated: false });
                hasScrolledCatRef.current = true;
              }
            }}
          >
            {CATEGORY_TABS.map((cat) => {
              const isSelected = activeCategory === cat;
              return (
                <TouchableOpacity
                  key={cat}
                  style={[
                    s.catChip,
                    { backgroundColor: isSelected ? 'rgba(35, 139, 130, 0.15)' : colors.secondary, borderColor: isSelected ? colors.primary : 'transparent' },
                  ]}
                  onPress={() => setActiveCategory(cat)}
                  activeOpacity={0.8}
                accessibilityRole="button" >
                  <Text
                    style={[
                      s.catChipText,
                      { color: isSelected ? colors.primary : colors.mutedFg },
                    ]}
                  >
                    {cat === 'all' ? t('closet.filterAll', { defaultValue: 'All Categories' }) : labelForCategory(cat, t) || cat}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Listings Grid */}
          {loading && browseItems.length === 0 ? (
            <View style={s.center}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : (
            <FlatList
              ref={flatListRef}
              key="market_browse_grid_2col"
              data={filteredBrowse}
              renderItem={renderListingCard}
              keyExtractor={(item, index) => item.id || `browse_${index}`}
              numColumns={2}
              columnWrapperStyle={s.gridRow}
              contentContainerStyle={s.listContent}
              initialNumToRender={8}
              maxToRenderPerBatch={8}
              windowSize={5}
              removeClippedSubviews={true}
              onScroll={handleScroll}
              scrollEventThrottle={16}
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
              }
              ListEmptyComponent={
                <View style={s.emptyState}>
                  <Lucide.Store size={48} color={colors.mutedFg} />
                  <Text style={[s.emptyTitle, { color: colors.foreground }]}>
                    {t('market.noListings', { defaultValue: 'No listings found' })}
                  </Text>
                  <Text style={[s.emptyDesc, { color: colors.mutedFg }]}>
                    {t('market.noListingsDesc', { defaultValue: 'Try changing your search or category filters.' })}
                  </Text>
                </View>
              }
            />
          )}
        </>
      ) : activeMainTab === 'my_listings' ? (
        <FlatList
          ref={flatListRef}
          key="market_my_grid_2col"
          data={myListings}
          renderItem={renderListingCard}
          keyExtractor={(item, index) => item.id || `my_${index}`}
          numColumns={2}
          columnWrapperStyle={s.gridRow}
          contentContainerStyle={s.listContent}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
          removeClippedSubviews={true}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
          }
          ListEmptyComponent={
            <View style={s.emptyState}>
              <Lucide.Tag size={48} color={colors.mutedFg} />
              <Text style={[s.emptyTitle, { color: colors.foreground }]}>
                {t('market.noMyListings', { defaultValue: 'You have no active listings' })}
              </Text>
              <TouchableOpacity
                style={[s.createBtn, { backgroundColor: colors.primary, marginTop: 12 }]}
                onPress={() => navigation.navigate('CreateListing')}
              accessibilityRole="button" >
                <Text style={s.createBtnText}>{t('market.createFirst', { defaultValue: 'Create a Listing' })}</Text>
              </TouchableOpacity>
            </View>
          }
        />
      ) : (
        <FlatList
          ref={flatListRef}
          data={transactions}
          renderItem={renderTransactionCard}
          keyExtractor={(item) => item.id}
          contentContainerStyle={s.listContent}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
          }
          ListEmptyComponent={
            <View style={s.emptyState}>
              <Lucide.Receipt size={48} color={colors.mutedFg} />
              <Text style={[s.emptyTitle, { color: colors.foreground }]}>
                {t('market.noTransactions', { defaultValue: 'No orders yet' })}
              </Text>
            </View>
          }
        />
      )}

      {/* ── Fast Scroll To Top Floater ─────────────────────────────── */}
      <ScrollToTopFloater
        visible={showScrollTop}
        onPress={() => restorationScrollToTop()}
      />
    </SafeAreaView>
  );
}

function makeStyles(c: any) {
  return StyleSheet.create({
    root: { flex: 1 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    bannerHeader: {
      paddingHorizontal: spacing[4],
      paddingTop: spacing[1],
      paddingBottom: spacing[3],
    },
    bannerTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing[2],
    },
    bannerTitle: {
      fontFamily: fonts.displayBold,
      fontSize: 20,
      color: '#FFFFFF',
      fontWeight: '700',
    },
    bannerSubtitle: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: 'rgba(255, 255, 255, 0.7)',
      marginTop: 4,
    },
    bannerCreateBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: '#1F5C45',
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: radii.full,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.25)',
      shadowColor: '#1F5C45',
      shadowOpacity: 0.3,
      shadowOffset: { width: 0, height: 2 },
      shadowRadius: 4,
      elevation: 3,
    },
    bannerCreateBtnText: {
      color: '#FFFFFF',
      fontFamily: fonts.bodyBold,
      fontSize: 12,
      fontWeight: '600',
    },
    createBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing[4],
      paddingVertical: spacing[2.5],
      borderRadius: radii.full,
    },
    createBtnText: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.sm,
      color: '#FFF',
    },
    mainTabs: {
      flexDirection: 'row',
      paddingHorizontal: spacing[4],
      paddingVertical: spacing[2],
      gap: spacing[2],
      borderBottomWidth: 1,
    },
    mainTabPill: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: spacing[2],
      borderRadius: radii.full,
      borderWidth: 1,
      borderColor: 'transparent',
    },
    mainTabPillActive: {
      backgroundColor: '#1F5C45',
      borderColor: '#1F5C45',
    },
    mainTabLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs,
    },
    searchRow: {
      paddingHorizontal: spacing[4],
      paddingVertical: spacing[2],
    },
    searchBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: spacing[3],
      paddingVertical: spacing[2],
      borderRadius: radii.xl,
      borderWidth: 1,
    },
    searchInput: {
      flex: 1,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      padding: 0,
    },
    filterScrollView: {
      flexGrow: 0,
      height: 48,
      marginVertical: 2,
    },
    filterRow: {
      alignItems: 'center',
      paddingHorizontal: spacing[4],
      gap: 8,
    },
    filterChip: {
      height: 36,
      paddingHorizontal: 14,
      borderRadius: radii.full,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    filterChipText: {
      fontFamily: fonts.bodySemiBold,
      fontSize: fontSizes.sm,
      includeFontPadding: false,
      textAlignVertical: 'center',
    },
    categoryScrollView: {
      flexGrow: 0,
      height: 44,
      marginBottom: 4,
    },
    categoryRow: {
      alignItems: 'center',
      paddingHorizontal: spacing[4],
      gap: 8,
    },
    catChip: {
      height: 32,
      paddingHorizontal: 12,
      borderRadius: radii.md,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    catChipText: {
      fontFamily: fonts.bodyMedium,
      fontSize: fontSizes.xs,
      includeFontPadding: false,
      textAlignVertical: 'center',
    },
    listContent: {
      padding: spacing[4],
      paddingBottom: spacing[24],
      gap: spacing[3],
    },
    gridRow: {
      gap: spacing[3],
    },
    card: {
      flex: 1,
      borderRadius: radii.xl,
      overflow: 'hidden',
      borderWidth: 1,
    },
    cardImageWrap: {
      width: '100%',
      aspectRatio: 3 / 4,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    cardImage: {
      width: '90%',
      height: '90%',
    },
    typeBadge: {
      position: 'absolute',
      top: 8,
      right: 8,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: radii.sm,
    },
    typeBadgeText: {
      color: '#FFF',
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      textTransform: 'uppercase',
    },
    cardInfo: {
      padding: spacing[3],
      gap: 3,
    },
    cardTitle: {
      fontFamily: fonts.bodySemiBold,
      fontSize: fontSizes.sm,
    },
    cardMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    cardBrand: {
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
    },
    cardSize: {
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
    },
    priceText: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.base,
      marginTop: 2,
    },
    txCard: {
      padding: spacing[4],
      borderRadius: radii.xl,
      borderWidth: 1,
      gap: spacing[2],
    },
    txHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    txTitle: {
      fontFamily: fonts.bodySemiBold,
      fontSize: fontSizes.base,
    },
    statusPill: {
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: radii.full,
    },
    statusText: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs,
      textTransform: 'uppercase',
    },
    txFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    txRole: {
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
    },
    txAmount: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.base,
    },
    emptyState: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing[12],
      gap: spacing[2],
    },
    emptyTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.lg,
    },
    emptyDesc: {
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      textAlign: 'center',
      maxWidth: 260,
    },
  });
}
