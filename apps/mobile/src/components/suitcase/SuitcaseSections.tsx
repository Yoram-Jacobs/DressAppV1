/**
 * apps/mobile/src/components/suitcase/SuitcaseSections.tsx
 *
 * Shared collapsible Suitcase sections for both 'reviewing' and 'active' states:
 * - ModestySafetyBanner
 * - OutfitsAccordionSection
 * - ChecklistAccordionSection
 * - LocalAdvisorAccordionSection
 * - MissingItemsAccordionSection
 */

import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Linking,
  I18nManager,
} from 'react-native';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { isRtl as isRtlLang } from '@mobile/lib/i18n';
import { fonts } from '@mobile/theme/tokens';
import { labelForCategory, labelForRole } from '@mobile/lib/taxonomy';
import {
  SuitcaseItem,
  SuitcaseOutfit,
  SuitcaseStoreLocation,
  separateModestyAndSafety,
} from '@mobile/lib/stores/suitcaseStore';
import {
  CATEGORY_ORDER,
  buildOutfitDisplayTitle,
  extractMissingItems,
  findClosetMatch,
  formatChecklistItemTitle,
  formatMissingItemDescription,
  formatReasonNeeded,
  formatRecommendationSource,
  formatTimeToWear,
  getGroupedCategory,
  normalizeDateString,
  resolveSuitcaseItemImage,
} from '@mobile/lib/suitcaseHelpers';
import { SuitcaseOutfitCanvas } from './SuitcaseOutfitCanvas';

// ─────────────────────────────────────────────────────────────────────────────
// 1. ModestySafetyBanner
// ─────────────────────────────────────────────────────────────────────────────
export function ModestySafetyBanner({
  culturalGuidelines,
  dangerZonesInfo,
  missingNotes,
}: {
  culturalGuidelines?: string;
  dangerZonesInfo?: string;
  missingNotes?: string;
}) {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());

  const { cultural, danger } = useMemo(
    () => separateModestyAndSafety(culturalGuidelines, dangerZonesInfo, missingNotes),
    [culturalGuidelines, dangerZonesInfo, missingNotes]
  );

  if (!cultural && !danger) return null;

  return (
    <View
      style={[
        styles.alertBanner,
        { flexDirection: isRtl ? 'row-reverse' : 'row' },
      ]}
    >
      <Lucide.AlertTriangle size={20} color="#EF4444" style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={[styles.alertTitle, { textAlign: isRtl ? 'right' : 'left' }]}>
          {t('suitcase.alertTitle', { defaultValue: 'Modesty & Safety Constraints Detected' })}
        </Text>
        {cultural ? (
          <Text style={[styles.alertBody, { textAlign: isRtl ? 'right' : 'left' }]}>
            <Text style={styles.alertLabelUnderline}>
              {t('suitcase.modestyAlertLabel', { defaultValue: 'Modesty & Dress Code:' })}
            </Text>{' '}
            {cultural}
          </Text>
        ) : null}
        {danger ? (
          <Text style={[styles.alertBody, { textAlign: isRtl ? 'right' : 'left' }]}>
            <Text style={styles.alertLabelUnderline}>
              {t('suitcase.safetyAlertLabel', { defaultValue: 'Safety & Security:' })}
            </Text>{' '}
            {danger}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Accordion wrapper helper
// ─────────────────────────────────────────────────────────────────────────────
function AccordionCard({
  title,
  icon,
  badge,
  rightAction,
  defaultExpanded = true,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  badge?: React.ReactNode;
  rightAction?: React.ReactNode;
  defaultExpanded?: boolean;
  children: React.ReactNode;
}) {
  const { i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <View
      style={[
        styles.accordionCard,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      <TouchableOpacity
        onPress={() => setExpanded((prev) => !prev)}
        activeOpacity={0.75}
        style={[styles.accordionHeader, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
      accessibilityRole="button" >
        <View style={[styles.accordionTitleRow, { flexDirection: isRtl ? 'row-reverse' : 'row', flex: 1 }]}>
          {icon}
          <Text style={[styles.accordionTitle, { color: colors.foreground }]} numberOfLines={1}>
            {title}
          </Text>
          {badge}
        </View>
        <View style={[styles.accordionRightRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          {rightAction}
          {expanded ? (
            <Lucide.ChevronUp size={18} color={colors.mutedFg} />
          ) : (
            <Lucide.ChevronDown size={18} color={colors.mutedFg} />
          )}
        </View>
      </TouchableOpacity>
      {expanded && <View style={styles.accordionBody}>{children}</View>}
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. OutfitsAccordionSection
// ─────────────────────────────────────────────────────────────────────────────
export function OutfitsAccordionSection({
  outfits,
  closetItems,
  isReviewing,
  onSelectOutfit,
  onOpen3D,
}: {
  outfits: SuitcaseOutfit[];
  closetItems: any[];
  isReviewing: boolean;
  onSelectOutfit: (outfit: SuitcaseOutfit) => void;
  onOpen3D?: (outfit: SuitcaseOutfit) => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());

  if (!Array.isArray(outfits) || outfits.length === 0) return null;

  return (
    <AccordionCard
      title={
        isReviewing
          ? t('suitcase.proposedOutfits', { defaultValue: 'Proposed Daily Outfits' })
          : t('suitcase.myTravelOutfits', { defaultValue: 'My Travel Outfits' })
      }
      icon={<Lucide.Calendar size={17} color={colors.primary} />}
      badge={
        <View style={[styles.countPill, { backgroundColor: `${colors.primary}15` }]}>
          <Text style={[styles.countPillText, { color: colors.primary }]}>{outfits.length}</Text>
        </View>
      }
    >
      <View style={{ gap: 12 }}>
        {outfits.map((outfit, idx) => {
          const pieces = outfit.items || outfit.garments || [];
          return (
            <TouchableOpacity
              key={idx}
              onPress={() => onSelectOutfit(outfit)}
              activeOpacity={0.82}
              style={[
                styles.outfitCard,
                {
                  backgroundColor: colors.cardOffWhite,
                  borderColor: colors.border,
                },
              ]}
            accessibilityRole="button" >
              <View style={[styles.outfitCardTop, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <SuitcaseOutfitCanvas items={pieces} closetItems={closetItems} width={96} />

                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <Text
                      style={[
                        styles.outfitTitle,
                        { color: colors.primary, textAlign: isRtl ? 'right' : 'left', flex: 1 },
                      ]}
                      numberOfLines={1}
                    >
                      {buildOutfitDisplayTitle(outfit, idx, t)}
                    </Text>
                    <View style={{ flexDirection: isRtl ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                      {onOpen3D &&
                        pieces.some((p) => {
                          const m = findClosetMatch(p, closetItems);
                          return Boolean(resolveSuitcaseItemImage(m) || resolveSuitcaseItemImage(p));
                        }) && (
                          <TouchableOpacity
                            onPress={(e) => {
                              e.stopPropagation?.();
                              onOpen3D(outfit);
                            }}
                            activeOpacity={0.8}
                            style={[styles.viewBadge, { backgroundColor: '#111315' }]}
                          accessibilityRole="button" >
                            <Lucide.Sparkles size={11} color="#38BDF8" />
                            <Text style={[styles.viewBadgeText, { color: '#FFFFFF' }]}>
                              {t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
                            </Text>
                          </TouchableOpacity>
                        )}
                      <View style={[styles.viewBadge, { backgroundColor: `${colors.primary}15` }]}>
                        <Lucide.Maximize2 size={11} color={colors.primary} />
                        <Text style={[styles.viewBadgeText, { color: colors.primary }]}>
                          {t('suitcase.viewFullScreen', { defaultValue: 'View Try-On' })}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <Text
                    style={[
                      styles.outfitMeta,
                      { color: colors.mutedFg, textAlign: isRtl ? 'right' : 'left' },
                    ]}
                  >
                    {[
                      outfit.date ? normalizeDateString(outfit.date) : null,
                      outfit.location || null,
                      formatTimeToWear(outfit.time_to_wear, t) || null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>

                  <View style={{ gap: 4, marginTop: 2 }}>
                    {pieces.slice(0, 4).map((piece, pIdx) => {
                      const closetMatch = findClosetMatch(piece, closetItems);
                      const thumb = resolveSuitcaseItemImage(closetMatch);
                      const isMissing = piece.status === 'missing';
                      const label = isMissing
                        ? `${t('suitcase.missingItemPrefix', { defaultValue: 'Missing item:' })} ${
                            piece.name || piece.title || labelForRole(piece.role || 'other', t)
                          }`
                        : piece.name || piece.title || closetMatch?.title || labelForRole(piece.role || 'other', t);

                      return (
                        <View
                          key={pIdx}
                          style={[
                            styles.miniPieceRow,
                            { flexDirection: isRtl ? 'row-reverse' : 'row' },
                          ]}
                        >
                          {thumb ? (
                            <Image source={{ uri: thumb }} style={styles.miniThumb} contentFit="contain" />
                          ) : (
                            <View
                              style={[
                                styles.miniThumbPlaceholder,
                                { backgroundColor: colors.card, borderColor: colors.border },
                              ]}
                            >
                              <Lucide.ShoppingBag size={10} color={colors.mutedFg} />
                            </View>
                          )}
                          <Text
                            style={[
                              styles.miniPieceText,
                              { color: colors.foreground, flex: 1, textAlign: isRtl ? 'right' : 'left' },
                            ]}
                            numberOfLines={1}
                          >
                            {label}
                          </Text>
                          {piece.status ? (
                            <View
                              style={[
                                styles.tinyBadge,
                                { backgroundColor: isMissing ? '#FEE2E2' : '#DCFCE7' },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.tinyBadgeText,
                                  { color: isMissing ? '#991B1B' : '#166534' },
                                ]}
                              >
                                {isMissing
                                  ? t('suitcase.missingBadge', { defaultValue: 'Missing' })
                                  : t('suitcase.inClosetBadge', { defaultValue: 'In Closet' })}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                    {pieces.length > 4 && (
                      <Text style={[styles.outfitMeta, { color: colors.primary }]}>
                        +{pieces.length - 4}{' '}
                        {t('suitcase.outfitPieces', { defaultValue: 'Outfit Pieces' })}
                      </Text>
                    )}
                  </View>
                </View>
              </View>

              {outfit.reasoning ? (
                <Text
                  style={[
                    styles.reasoningText,
                    { color: colors.mutedFg, textAlign: isRtl ? 'right' : 'left' },
                  ]}
                >
                  {outfit.reasoning}
                </Text>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>
    </AccordionCard>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. ChecklistAccordionSection
// ─────────────────────────────────────────────────────────────────────────────
export function ChecklistAccordionSection({
  packingList,
  closetItems,
  isReviewing,
  alreadyPackedIds,
  deletedCategories,
  onToggleItem,
  onDeleteItem,
  onSwapItem,
  onOpenAddFromCloset,
  onQuickAddClosetItem,
  onAddPurchase,
  onNavigateToItem,
}: {
  packingList: SuitcaseItem[];
  closetItems: any[];
  isReviewing: boolean;
  alreadyPackedIds: Set<string>;
  deletedCategories: Set<string>;
  onToggleItem: (itemId: string, currentChecked: boolean) => void;
  onDeleteItem: (itemId: string) => void;
  onSwapItem?: (item: SuitcaseItem) => void;
  onOpenAddFromCloset: (category: string) => void;
  onQuickAddClosetItem: (closetItem: any) => void;
  onAddPurchase?: () => void;
  onNavigateToItem: (itemId: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());

  const grouped = useMemo(() => {
    const map: Record<string, SuitcaseItem[]> = {};
    for (const c of CATEGORY_ORDER) map[c] = [];
    for (const item of packingList || []) {
      if (!item) continue;
      const g = getGroupedCategory(item.category);
      if (!map[g]) map[g] = [];
      map[g].push(item);
    }
    return map;
  }, [packingList]);

  const packedCount = useMemo(
    () => (packingList || []).filter((i) => i && (i.checked || i.is_packed || i.packed)).length,
    [packingList]
  );

  return (
    <AccordionCard
      title={t('suitcase.packingListChecklist', { defaultValue: 'Packing List Checklist' })}
      icon={<Lucide.Luggage size={17} color={colors.primary} />}
      badge={
        <View style={[styles.countPill, { backgroundColor: colors.secondary }]}>
          <Text style={[styles.countPillText, { color: colors.foreground }]}>
            {isReviewing
              ? t('suitcase.itemsCount', {
                  count: packingList.length,
                  defaultValue: `${packingList.length} Items`,
                })
              : `${packedCount}/${packingList.length}`}
          </Text>
        </View>
      }
      rightAction={
        !isReviewing && onAddPurchase ? (
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation?.();
              onAddPurchase();
            }}
            style={[styles.addPurchaseBtn, { borderColor: colors.primary }]}
          accessibilityRole="button" >
            <Lucide.PlusCircle size={13} color={colors.primary} />
            <Text style={[styles.addPurchaseBtnText, { color: colors.primary }]}>
              {t('suitcase.addPurchase', { defaultValue: 'Add Purchase' })}
            </Text>
          </TouchableOpacity>
        ) : undefined
      }
    >
      {packingList.length === 0 ? (
        <View style={styles.emptyChecklist}>
          <Text style={[styles.outfitMeta, { color: colors.mutedFg }]}>
            {t('suitcase.noClosetItemsFound', { defaultValue: 'No items match your filters.' })}
          </Text>
          <TouchableOpacity
            onPress={() => onOpenAddFromCloset('all')}
            style={[styles.addFromClosetCatBtn, { marginTop: 8 }]}
          accessibilityRole="button" >
            <Lucide.Plus size={14} color={colors.primary} />
            <Text style={[styles.addFromClosetCatText, { color: colors.primary }]}>
              {t('suitcase.addFromClosetBtn', { defaultValue: 'Add from Closet' })}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={{ gap: 14 }}>
          {CATEGORY_ORDER.map((catCode) => {
            const items = grouped[catCode] || [];
            const showSuggestions = isReviewing && deletedCategories.has(catCode);
            if (items.length === 0 && !showSuggestions) return null;

            const suggestions = showSuggestions
              ? (closetItems || [])
                  .filter(
                    (c) =>
                      c &&
                      getGroupedCategory(c.category) === catCode &&
                      !alreadyPackedIds.has(String(c.id || c._id))
                  )
                  .slice(0, 3)
              : [];

            return (
              <View key={catCode} style={{ gap: 6 }}>
                <View
                  style={[
                    styles.catHeader,
                    {
                      borderBottomColor: colors.border,
                      flexDirection: isRtl ? 'row-reverse' : 'row',
                    },
                  ]}
                >
                  <Text style={[styles.catTitle, { color: colors.foreground }]}>
                    {labelForCategory(catCode, t)} ({items.length})
                  </Text>
                  <TouchableOpacity
                    onPress={() => onOpenAddFromCloset(catCode)}
                    style={[styles.addFromClosetCatBtn, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
                  accessibilityRole="button" >
                    <Lucide.Plus size={14} color={colors.primary} />
                    <Text style={[styles.addFromClosetCatText, { color: colors.primary }]}>
                      {t('suitcase.addFromClosetBtn', { defaultValue: 'Add from Closet' })}
                    </Text>
                  </TouchableOpacity>
                </View>

                {items.map((item) => {
                  const closetMatch = findClosetMatch(item, closetItems);
                  const thumb = resolveSuitcaseItemImage(closetMatch) || resolveSuitcaseItemImage(item);
                  const checked = Boolean(item.checked ?? item.is_packed ?? item.packed);
                  const isMissing = Boolean(item.is_missing || item.status === 'missing');

                  return (
                    <View
                      key={String(item.id)}
                      style={[
                        styles.checkItemRow,
                        {
                          borderBottomColor: colors.border,
                          backgroundColor: isMissing
                            ? 'rgba(245, 158, 11, 0.08)'
                            : 'transparent',
                          flexDirection: isRtl ? 'row-reverse' : 'row',
                        },
                      ]}
                    >
                      <TouchableOpacity
                        onPress={() => onToggleItem(String(item.id), checked)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button" accessibilityLabel="Stop" >
                        {checked ? (
                          <Lucide.CheckSquare size={22} color={colors.primary} />
                        ) : (
                          <Lucide.Square size={22} color={colors.mutedFg} />
                        )}
                      </TouchableOpacity>

                      <TouchableOpacity
                        disabled={!closetMatch?.id}
                        onPress={() => closetMatch?.id && onNavigateToItem(String(closetMatch.id))}
                        style={[
                          styles.itemAvatar,
                          { backgroundColor: '#FFF', borderColor: colors.border },
                        ]}
                      accessibilityRole="button" accessibilityLabel="Choose image" >
                        {thumb ? (
                          <Image source={{ uri: thumb }} style={styles.fullImg} contentFit="contain" />
                        ) : (
                          <Lucide.ShoppingBag
                            size={16}
                            color={isMissing ? '#D97706' : colors.mutedFg}
                          />
                        )}
                      </TouchableOpacity>

                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View
                          style={[
                            styles.badgeInlineRow,
                            { flexDirection: isRtl ? 'row-reverse' : 'row' },
                          ]}
                        >
                          <Text style={[styles.itemCatTag, { color: colors.mutedFg }]}>
                            {labelForCategory(item.category || catCode, t)}
                          </Text>
                          {closetMatch && (
                            <View style={[styles.tinyBadge, { backgroundColor: '#FEF3C7' }]}>
                              <Text style={[styles.tinyBadgeText, { color: '#92400E' }]}>
                                {t('suitcase.inClosetBadge', { defaultValue: 'In Closet' })}
                              </Text>
                            </View>
                          )}
                          {!isReviewing && checked && (
                            <View style={[styles.tinyBadge, { backgroundColor: '#DCFCE7' }]}>
                              <Text style={[styles.tinyBadgeText, { color: '#166534' }]}>
                                {t('suitcase.packedBadge', { defaultValue: 'Packed' })}
                              </Text>
                            </View>
                          )}
                          {isMissing && (
                            <View style={[styles.tinyBadge, { backgroundColor: '#FEE2E2' }]}>
                              <Text style={[styles.tinyBadgeText, { color: '#991B1B' }]}>
                                {t('suitcase.missingBadge', { defaultValue: 'Missing' })}
                              </Text>
                            </View>
                          )}
                        </View>

                        <Text
                          style={[
                            styles.itemTitle,
                            {
                              color: isMissing ? '#B45309' : colors.foreground,
                              textDecorationLine: checked ? 'line-through' : 'none',
                              opacity: checked ? 0.65 : 1,
                              textAlign: isRtl ? 'right' : 'left',
                            },
                          ]}
                          numberOfLines={2}
                        >
                          {formatChecklistItemTitle(item.title, isMissing, t, item.category)}
                        </Text>

                        {item.recommendation_source ? (
                          <Text
                            style={[
                              styles.recSource,
                              { color: colors.primary, textAlign: isRtl ? 'right' : 'left' },
                            ]}
                            numberOfLines={1}
                          >
                            {t('suitcase.recommendedLabel', {
                              source: formatRecommendationSource(item.recommendation_source, t),
                              defaultValue: `Recommended: ${formatRecommendationSource(item.recommendation_source, t)}`,
                            })}
                          </Text>
                        ) : null}
                      </View>

                      {onSwapItem ? (
                        <TouchableOpacity
                          onPress={() => onSwapItem(item)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          style={{ padding: 4 }}
                          accessibilityLabel={t('suitcase.swapItem', { defaultValue: 'Swap' })}
                        >
                          <Lucide.ArrowLeftRight size={16} color={colors.primary} />
                        </TouchableOpacity>
                      ) : null}

                      <TouchableOpacity
                        onPress={() => onDeleteItem(String(item.id))}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        style={{ padding: 4 }}
                      accessibilityRole="button" accessibilityLabel="Delete" >
                        <Lucide.Trash2 size={16} color={colors.mutedFg} />
                      </TouchableOpacity>
                    </View>
                  );
                })}

                {/* Suggested Closet Replacements after category deletion in reviewing */}
                {showSuggestions && suggestions.length > 0 && (
                  <View
                    style={[
                      styles.suggestionsStrip,
                      { backgroundColor: colors.secondary, borderColor: colors.border },
                    ]}
                  >
                    <Text
                      style={[
                        styles.suggestionsTitle,
                        { color: colors.foreground, textAlign: isRtl ? 'right' : 'left' },
                      ]}
                    >
                      {t('suitcase.suggestedReplacements', {
                        defaultValue: 'Suggested replacements from your closet:',
                      })}
                    </Text>
                    <View style={styles.suggestionsRow}>
                      {suggestions.map((sug) => {
                        const sugThumb = resolveSuitcaseItemImage(sug);
                        return (
                          <TouchableOpacity
                            key={String(sug.id || sug._id)}
                            onPress={() => onQuickAddClosetItem(sug)}
                            style={[
                              styles.sugChip,
                              { backgroundColor: colors.card, borderColor: colors.border },
                            ]}
                          accessibilityRole="button" >
                            {sugThumb ? (
                              <Image source={{ uri: sugThumb }} style={styles.sugThumb} contentFit="contain" />
                            ) : (
                              <Lucide.Plus size={12} color={colors.primary} />
                            )}
                            <Text style={[styles.sugName, { color: colors.foreground }]} numberOfLines={1}>
                              {sug.title || sug.name || labelForCategory(sug.category, t)}
                            </Text>
                            <Lucide.PlusCircle size={13} color={colors.primary} />
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </AccordionCard>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. LocalAdvisorAccordionSection
// ─────────────────────────────────────────────────────────────────────────────
export function LocalAdvisorAccordionSection({
  stores,
}: {
  stores?: SuitcaseStoreLocation[];
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());

  if (!Array.isArray(stores) || stores.length === 0) return null;

  const openMaps = (store: SuitcaseStoreLocation) => {
    const query = encodeURIComponent(
      `${store.name} ${store.address_or_area || ''}`.trim()
    );
    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${query}`).catch(() => {});
  };

  return (
    <AccordionCard
      title={t('suitcase.localAdvisorHeader', { defaultValue: 'Local Shopping Advisor (Top 3)' })}
      icon={<Lucide.Store size={17} color={colors.primary} />}
      defaultExpanded={false}
    >
      <Text style={[styles.advisorDesc, { color: colors.mutedFg, textAlign: isRtl ? 'right' : 'left' }]}>
        {t('suitcase.localAdvisorDesc', {
          defaultValue: 'Missing items? Buy them locally in the destination area.',
        })}
      </Text>
      <View style={{ gap: 8, marginTop: 8 }}>
        {stores.slice(0, 3).map((store, idx) => (
          <TouchableOpacity
            key={idx}
            onPress={() => openMaps(store)}
            activeOpacity={0.75}
            style={[
              styles.storeCard,
              {
                backgroundColor: colors.cardOffWhite,
                borderColor: colors.border,
              },
            ]}
          accessibilityRole="button" >
            <View style={[styles.rowBetween, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <Text style={[styles.storeName, { color: colors.primary, flex: 1 }]}>
                {store.name}
              </Text>
              <Lucide.ExternalLink size={14} color={colors.mutedFg} />
            </View>
            {store.address_or_area ? (
              <Text style={[styles.storeArea, { color: colors.foreground }]}>
                {store.address_or_area}
              </Text>
            ) : null}
            {store.why ? (
              <Text style={[styles.storeWhy, { color: colors.mutedFg }]}>{store.why}</Text>
            ) : null}
          </TouchableOpacity>
        ))}
      </View>
    </AccordionCard>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. MissingItemsAccordionSection
// ─────────────────────────────────────────────────────────────────────────────
export function MissingItemsAccordionSection({ data }: { data: any }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());

  const missingItems = useMemo(() => extractMissingItems(data), [data]);

  return (
    <AccordionCard
      title={t('suitcase.gapsHeader', { defaultValue: 'Gaps: Missing Clothing Items' })}
      icon={
        <Lucide.ShoppingBag
          size={17}
          color={missingItems.length > 0 ? '#EF4444' : '#10B981'}
        />
      }
      badge={
        missingItems.length > 0 ? (
          <View style={[styles.countPill, { backgroundColor: '#FEE2E2' }]}>
            <Text style={[styles.countPillText, { color: '#991B1B' }]}>
              {t('suitcase.missingItemsCount', {
                count: missingItems.length,
                defaultValue: `${missingItems.length} Missing Item(s)`,
              })}
            </Text>
          </View>
        ) : (
          <View style={[styles.countPill, { backgroundColor: '#DCFCE7' }]}>
            <Text style={[styles.countPillText, { color: '#166534' }]}>0</Text>
          </View>
        )
      }
      defaultExpanded={missingItems.length > 0}
    >
      {missingItems.length > 0 ? (
        <View style={{ gap: 8 }}>
          {missingItems.map((m, idx) => (
            <View
              key={idx}
              style={[
                styles.gapCard,
                {
                  backgroundColor: colors.cardOffWhite,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={[styles.tinyBadge, { backgroundColor: '#DC2626', alignSelf: isRtl ? 'flex-end' : 'flex-start' }]}>
                <Text style={[styles.tinyBadgeText, { color: '#FFF' }]}>
                  {labelForRole(m.role, t)}
                </Text>
              </View>
              <Text style={[styles.gapTitle, { color: colors.foreground, textAlign: isRtl ? 'right' : 'left' }]}>
                {formatMissingItemDescription(m.description, t, m.role)}
              </Text>
              {m.reason_needed ? (
                <Text style={[styles.gapReason, { color: colors.mutedFg, textAlign: isRtl ? 'right' : 'left' }]}>
                  {formatReasonNeeded(m.reason_needed, t)}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.completeBox}>
          <Lucide.CheckCircle2 size={24} color="#10B981" />
          <Text style={styles.completeTitle}>
            {t('suitcase.noMissingItemsTitle', { defaultValue: 'Wardrobe Complete' })}
          </Text>
          <Text style={styles.completeSub}>
            {t('suitcase.noMissingItems', {
              defaultValue: 'All set! You have all necessary items in your closet for this trip.',
            })}
          </Text>
        </View>
      )}
    </AccordionCard>
  );
}

const styles = StyleSheet.create({
  alertBanner: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: 'rgba(254, 242, 242, 0.92)',
    padding: 12,
    gap: 10,
    alignItems: 'flex-start',
  },
  alertTitle: {
    fontSize: 13,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
    color: '#B91C1C',
  },
  alertBody: {
    fontSize: 12,
    fontFamily: fonts.body,
    color: '#DC2626',
    lineHeight: 18,
  },
  alertLabelUnderline: {
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  accordionCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  accordionHeader: {
    paddingHorizontal: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  accordionTitleRow: {
    alignItems: 'center',
    gap: 8,
  },
  accordionRightRow: {
    alignItems: 'center',
    gap: 8,
  },
  accordionTitle: {
    fontSize: 14,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
    flexShrink: 1,
  },
  accordionBody: {
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  countPillText: {
    fontSize: 11,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  outfitCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  outfitCardTop: {
    gap: 12,
    alignItems: 'flex-start',
  },
  rowBetween: {
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  outfitTitle: {
    fontSize: 14,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  viewBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
  },
  viewBadgeText: {
    fontSize: 10,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  outfitMeta: {
    fontSize: 11,
    fontFamily: fonts.body,
  },
  miniPieceRow: {
    alignItems: 'center',
    gap: 6,
  },
  miniThumb: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: '#FFF',
  },
  miniThumbPlaceholder: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniPieceText: {
    fontSize: 11,
    fontFamily: fonts.body,
  },
  tinyBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  tinyBadgeText: {
    fontSize: 9,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  reasoningText: {
    fontSize: 12,
    fontFamily: fonts.body,
    lineHeight: 17,
  },
  addPurchaseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  addPurchaseBtnText: {
    fontSize: 11,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  emptyChecklist: {
    paddingVertical: 18,
    alignItems: 'center',
  },
  catHeader: {
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 6,
    borderBottomWidth: 1,
    marginTop: 4,
  },
  catTitle: {
    fontSize: 13,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  addFromClosetCatBtn: {
    alignItems: 'center',
    gap: 4,
  },
  addFromClosetCatText: {
    fontSize: 12,
    fontFamily: fonts.bodyMedium,
    fontWeight: '600',
  },
  checkItemRow: {
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    gap: 10,
    borderRadius: 8,
  },
  itemAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fullImg: {
    width: '100%',
    height: '100%',
  },
  badgeInlineRow: {
    alignItems: 'center',
    gap: 5,
    flexWrap: 'wrap',
    marginBottom: 2,
  },
  itemCatTag: {
    fontSize: 10,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  itemTitle: {
    fontSize: 13,
    fontFamily: fonts.bodyMedium,
    fontWeight: '600',
  },
  recSource: {
    fontSize: 11,
    fontFamily: fonts.bodyMedium,
    marginTop: 2,
  },
  suggestionsStrip: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 8,
    marginTop: 4,
  },
  suggestionsTitle: {
    fontSize: 11,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  suggestionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  sugChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
    maxWidth: '48%',
  },
  sugThumb: {
    width: 20,
    height: 20,
    borderRadius: 4,
  },
  sugName: {
    fontSize: 11,
    fontFamily: fonts.body,
    maxWidth: 95,
  },
  advisorDesc: {
    fontSize: 12,
    fontFamily: fonts.body,
  },
  storeCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 11,
    gap: 3,
  },
  storeName: {
    fontSize: 13,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  storeArea: {
    fontSize: 11,
    fontFamily: fonts.bodyMedium,
    fontWeight: '600',
  },
  storeWhy: {
    fontSize: 12,
    fontFamily: fonts.body,
    marginTop: 2,
  },
  gapCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 11,
    gap: 4,
  },
  gapTitle: {
    fontSize: 13,
    fontFamily: fonts.bodyMedium,
    fontWeight: '600',
  },
  gapReason: {
    fontSize: 11,
    fontFamily: fonts.body,
  },
  completeBox: {
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.25)',
    padding: 14,
    alignItems: 'center',
    gap: 4,
  },
  completeTitle: {
    fontSize: 13,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
    color: '#065F46',
  },
  completeSub: {
    fontSize: 12,
    fontFamily: fonts.body,
    color: '#047857',
    textAlign: 'center',
  },
});
