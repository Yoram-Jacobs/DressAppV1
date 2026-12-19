/**
 * apps/mobile/src/components/market/StyleSandboxModal.tsx
 *
 * Interactive "Style with my Wardrobe" sandbox modal for Marketplace listings.
 * Mirrors apps/web/src/components/market/StyleSandbox.jsx with native UI and FittedAvatarStage.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  I18nManager,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  ImageOff,
  Layers,
  Palette,
  Sparkles,
  X,
} from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii, shadows } from '@mobile/theme/tokens';
import { api } from '@mobile/lib/api';
import { useClosetStore, closetStore, useUserStore, userStore, outfitStore } from '@mobile/lib/stores';
import { useTierLimits } from '@mobile/hooks/useTierLimits';
import { getItemImageUrl, resolveImageUrl } from '@mobile/lib/imageUtils';
import { checkListingFit } from '@mobile/lib/fitCompatibility';
import {
  getListingSlotFlags,
  getDefaultSandboxTab,
  categorizeClosetForSandbox,
  buildManualPiecesMap,
  buildManualSelectedPieces,
  extractSandboxColors,
  resolveCompletedLookPieces,
  buildCompletedLookPiecesMap,
  extractCompletedLookColors,
  buildCompleteOutfitRequest,
  buildManualLookSavePayload,
  buildCompletedLookSavePayload,
  buildSandbox3DOutfit,
} from '@dressapp/api-client';
import { labelForRole } from '@mobile/lib/taxonomy';
import { FittedAvatarStage } from '@mobile/components/stylist/FittedAvatarStage';
import { DressingRoom3DModal } from '@mobile/components/stylist/DressingRoom3DModal';
import { HarmonyBadge } from '@mobile/components/stylist/HarmonyBadge';
import { OutfitAestheticNotice } from '@mobile/components/stylist/OutfitAestheticNotice';

export interface StyleSandboxModalProps {
  open: boolean;
  onClose: () => void;
  listingItem: any;
  user?: any;
}

type SlotTab = 'top' | 'outerwear' | 'bottom' | 'shoes';

function bestImageUrl(item: any): string | null {
  if (!item) return null;
  return (
    getItemImageUrl(item) ||
    resolveImageUrl(
      item?.clean_image_url ||
        item?.cutout_url ||
        (Array.isArray(item?.images) && item.images[0]) ||
        item?.image_url ||
        item?.thumbnail_data_url
    ) ||
    null
  );
}

interface ResolvedLookPiece {
  id: string | null | undefined;
  title: string;
  role: string;
  category?: string;
  image_url: string | null;
  is_listing: boolean;
  price?: number;
}

export function StyleSandboxModal({
  open,
  onClose,
  listingItem,
  user,
}: StyleSandboxModalProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const isRTL = I18nManager.isRTL || i18n.dir() === 'rtl';

  const { items } = useClosetStore();
  const { user: storeUser } = useUserStore();
  const { isFree } = useTierLimits();
  const effectiveUser = user || storeUser;

  const fitCheck = useMemo(
    () => checkListingFit(listingItem, effectiveUser, t),
    [listingItem, effectiveUser, t]
  );

  // Listing slot detection (4 distinct slots so Outerwear blazers allow pairing a Base Layer Top)
  const {
    isListingBaseTop,
    isListingOuterwear,
    isListingBottom,
    isListingShoe,
  } = getListingSlotFlags(listingItem);

  const defaultTab: SlotTab = useMemo(
    () => getDefaultSandboxTab(listingItem, { pluralKeys: false }) as SlotTab,
    [listingItem]
  );

  // Categorized wardrobe items
  const {
    tops: localTops,
    outerwear: localOuterwear,
    bottoms: localBottoms,
    shoes: localShoes,
  } = useMemo(() => categorizeClosetForSandbox(items), [items]);

  const [selectedTop, setSelectedTop] = useState<any>(null);
  const [selectedOuterwear, setSelectedOuterwear] = useState<any>(null);
  const [selectedBottom, setSelectedBottom] = useState<any>(null);
  const [selectedShoe, setSelectedShoe] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<SlotTab>(defaultTab);

  const [viewMode, setViewMode] = useState<'sandbox' | 'results'>('sandbox');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [outfits, setOutfits] = useState<any[]>([]);
  const [activeLookIndex, setActiveLookIndex] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [savedLooks, setSavedLooks] = useState<Set<string | number>>(() => new Set());
  const [tryOn3DSource, setTryOn3DSource] = useState<'sandbox' | 'results' | null>(null);

  // Reset state whenever opened or listing changes
  useEffect(() => {
    if (open) {
      setViewMode('sandbox');
      setLoading(false);
      setResult(null);
      setOutfits([]);
      setActiveLookIndex(0);
      setSelectedTop(null);
      setSelectedOuterwear(null);
      setSelectedBottom(null);
      setSelectedShoe(null);
      setSavedLooks(new Set());
      setTryOn3DSource(null);
      setActiveTab(defaultTab);
      if (!items || items.length === 0) {
        closetStore.prewarm().catch(() => {});
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, listingItem?.id]);

  const currentLook = outfits[activeLookIndex] || null;

  const resolvedItemsList: ResolvedLookPiece[] = useMemo(
    () =>
      resolveCompletedLookPieces(currentLook, items, listingItem, {
        getImageUrl: bestImageUrl,
        resolveUrl: resolveImageUrl,
      }) as ResolvedLookPiece[],
    [currentLook, items, listingItem]
  );

  const currentLookPiecesMap = useMemo(
    () =>
      buildCompletedLookPiecesMap(currentLook, items, listingItem, {
        getImageUrl: bestImageUrl,
        resolveUrl: resolveImageUrl,
        includeFullItem: true,
      }) as Record<string, any>,
    [currentLook, items, listingItem]
  );

  const handleReplaceResultPiece = (
    targetRole: string,
    replacementItem: any,
    issue?: any
  ) => {
    if (!replacementItem || !currentLook) return;
    const repId = String(replacementItem?.closet_item_id || replacementItem?.id || '');
    const newDoc =
      (repId && items.find((c: any) => String(c.id) === repId)) ||
      replacementItem?.rawItem ||
      replacementItem;
    if (!newDoc) return;
    const roleLow = String(targetRole || newDoc.category || 'top').toLowerCase();
    const isAddAction =
      replacementItem?.action_type === 'add' ||
      issue?.code === 'missing_base_layer' ||
      issue?.code === 'wool_without_base_layer';
    const replacesId = replacementItem?.replaces_item_id
      ? String(replacementItem.replaces_item_id)
      : '';
    const affectedSet = new Set((issue?.affected_item_ids || []).map(String));
    const listingId = listingItem?.id != null ? String(listingItem.id) : '';

    const buildEntry = (roleVal: string) => ({
      closet_item_id: newDoc.id,
      id: newDoc.id,
      role: roleVal,
      category: newDoc.category || roleVal,
      title: newDoc.title || newDoc.name || 'Garment',
      name: newDoc.name || newDoc.title || 'Garment',
      image_url: bestImageUrl(newDoc) || newDoc.image_url || null,
      is_listing: false,
    });

    setOutfits((prev) =>
      prev.map((look, idx) => {
        if (idx !== activeLookIndex || !look) return look;
        const lookItems = Array.isArray(look.items) ? [...look.items] : [];
        let targetIdx = -1;
        if (!isAddAction) {
          if (replacesId) {
            targetIdx = lookItems.findIndex(
              (p: any) =>
                !p?.is_listing &&
                String(p?.closet_item_id || p?.id || '') === replacesId &&
                String(p?.closet_item_id || p?.id || '') !== listingId
            );
          }
          if (targetIdx === -1 && affectedSet.size > 0) {
            targetIdx = lookItems.findIndex(
              (p: any) =>
                !p?.is_listing &&
                affectedSet.has(String(p?.closet_item_id || p?.id || '')) &&
                String(p?.closet_item_id || p?.id || '') !== listingId
            );
          }
          if (targetIdx === -1) {
            targetIdx = lookItems.findIndex(
              (p: any) =>
                !p?.is_listing &&
                String(p?.role || p?.category || '').toLowerCase() === roleLow &&
                String(p?.closet_item_id || p?.id || '') !== listingId
            );
          }
        }

        if (targetIdx >= 0) {
          const prevPiece = lookItems[targetIdx];
          lookItems[targetIdx] = buildEntry(prevPiece?.role || roleLow);
        } else {
          lookItems.push(buildEntry(roleLow));
        }

        const nextLook = { ...look, items: lookItems };
        delete nextLook.aesthetic_evaluation;
        return nextLook;
      })
    );
  };

  const lookColors = useMemo(
    () =>
      extractCompletedLookColors(currentLook, resolvedItemsList, items, listingItem) as Array<{
        name: string;
      }>,
    [currentLook, resolvedItemsList, items, listingItem]
  );

  const manualPiecesMap = useMemo(
    () =>
      buildManualPiecesMap({
        listingItem,
        selectedTop,
        selectedOuterwear,
        selectedBottom,
        selectedShoe,
        getImageUrl: bestImageUrl,
        includeFullItem: true,
      }) as Record<string, any>,
    [listingItem, selectedTop, selectedOuterwear, selectedBottom, selectedShoe]
  );

  const manualSelectedPieces = useMemo(
    () =>
      buildManualSelectedPieces({
        listingItem,
        selectedTop,
        selectedOuterwear,
        selectedBottom,
        selectedShoe,
        onClearTop: () => setSelectedTop(null),
        onClearOuterwear: () => setSelectedOuterwear(null),
        onClearBottom: () => setSelectedBottom(null),
        onClearShoe: () => setSelectedShoe(null),
      }) as Array<{ item: any; isListing: boolean; label: string; onRemove: (() => void) | null }>,
    [listingItem, selectedTop, selectedOuterwear, selectedBottom, selectedShoe]
  );

  const manualColors = useMemo(
    () => extractSandboxColors(manualSelectedPieces) as Array<{ name: string }>,
    [manualSelectedPieces]
  );

  const hasManualClosetPicks = Boolean(selectedTop || selectedOuterwear || selectedBottom || selectedShoe);

  const handleSaveManualLook = async () => {
    if (!hasManualClosetPicks) return;
    setIsSaving(true);
    try {
      await api.saveOutfit(
        buildManualLookSavePayload({
          listingItem,
          manualSelectedPieces,
          description: t('sandbox.manualPreviewFree', {
            defaultValue: '2D Outfit Canvas · 0 AI credits',
          }),
          getImageUrl: bestImageUrl,
        })
      );
      outfitStore.prewarm({ force: true }).catch(() => {});
      Alert.alert(
        t('sandbox.outfitSaved', { defaultValue: 'Saved!' }),
        t('sandbox.outfitSavedSuccess', { defaultValue: 'Outfit saved to your closet!' })
      );
    } catch (err: any) {
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        err?.response?.data?.detail ||
          err?.message ||
          t('common.error', { defaultValue: 'Failed to save outfit.' })
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleCompleteTheLook = async () => {
    setLoading(true);
    try {
      const data: any = await (api as any).completeOutfit(
        buildCompleteOutfitRequest({
          listingItem,
          selectedTop,
          selectedOuterwear,
          selectedBottom,
          selectedShoe,
          limit: 3,
        })
      );

      setResult(data);
      const recs = data?.outfit_recommendations || data?.recommendations || [];
      if (Array.isArray(recs) && recs.length > 0) {
        setOutfits(recs.slice(0, 3));
        setActiveLookIndex(0);
        setViewMode('results');
        userStore.prewarm({ force: true }).catch(() => {});
      } else {
        Alert.alert(
          t('sandbox.title', { defaultValue: 'Style Sandbox' }),
          t('sandbox.noOutfitsFound', {
            defaultValue: 'Could not generate complete looks. Try selecting other items.',
          })
        );
      }
    } catch (err: any) {
      const status = err?.response?.status ?? err?.status;
      const detail = err?.response?.data?.detail;
      const isInsufficient =
        status === 402 ||
        Boolean(err?.isInsufficientCredits) ||
        (detail && typeof detail === 'object' && detail.code === 'insufficient_credits');
      if (isInsufficient) {
        Alert.alert(
          t('credits.insufficientTitle', { defaultValue: 'Out of AI Credits' }),
          t('sandbox.insufficientCreditsComplete', {
            defaultValue:
              'You need 3 AI credits (1 per suggestion) to run Complete The Look. Manual 2D Outfit Canvas preview is always free.',
          })
        );
      } else {
        Alert.alert(
          t('common.error', { defaultValue: 'Error' }),
          (typeof detail === 'string' ? detail : detail?.message) ||
            err?.message ||
            t('common.error', { defaultValue: 'Failed to style outfit.' })
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSaveOutfit = async (look: any) => {
    if (!look) return;
    setIsSaving(true);
    try {
      const payload = buildCompletedLookSavePayload({
        look,
        listingItem,
        resolvedItemsList,
        fallbackDescription:
          result?.rationale ||
          t('sandbox.matchingOutfitsDesc', {
            defaultValue: 'AI-curated look incorporating marketplace listing with wardrobe.',
          }),
      });

      await api.saveOutfit(payload);
      setSavedLooks((prev) => {
        const next = new Set(prev);
        next.add(look.name || activeLookIndex);
        return next;
      });
      outfitStore.prewarm({ force: true }).catch(() => {});
      Alert.alert(
        t('sandbox.outfitSaved', { defaultValue: 'Saved!' }),
        t('sandbox.outfitSavedSuccess', {
          defaultValue: 'Outfit saved to your closet!',
        })
      );
    } catch (err: any) {
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        err?.response?.data?.detail ||
          err?.message ||
          t('common.error', { defaultValue: 'Failed to save outfit.' })
      );
    } finally {
      setIsSaving(false);
    }
  };

  const isCurrentLookSaved = Boolean(
    currentLook && (savedLooks.has(currentLook.name) || savedLooks.has(activeLookIndex))
  );

  const amberBg = isDark ? 'rgba(120, 53, 15, 0.3)' : '#fffbeb';
  const amberBorder = isDark ? 'rgba(217, 119, 6, 0.5)' : '#fcd34d';
  const amberText = isDark ? '#fde68a' : '#78350f';
  const amberSub = isDark ? '#fcd34d' : '#92400e';
  const amberIcon = isDark ? '#fbbf24' : '#d97706';

  const listingImg = bestImageUrl(listingItem);

  const renderCanvasSlot = (
    label: string,
    emptyLabel: string,
    isListingSlot: boolean,
    selectedItem: any,
    onClear: () => void
  ) => {
    const imgUrl = isListingSlot ? listingImg : bestImageUrl(selectedItem);
    const hasContent = isListingSlot || Boolean(selectedItem);

    return (
      <TouchableOpacity
        disabled={!selectedItem || isListingSlot}
        onPress={onClear}
        activeOpacity={0.8}
        style={[
          s.canvasSlot,
          {
            backgroundColor: isListingSlot
              ? isDark
                ? 'rgba(20, 83, 45, 0.22)'
                : 'rgba(20, 83, 45, 0.06)'
              : isDark
              ? 'rgba(255,255,255,0.04)'
              : colors.cardOffWhite,
            borderColor: isListingSlot
              ? colors.primary
              : selectedItem
              ? colors.primary
              : colors.border,
            borderStyle: hasContent ? 'solid' : 'dashed',
          },
        ]}
      >
        {isListingSlot ? (
          <View style={[s.buyBadge, { backgroundColor: colors.primary }]}>
            <Text style={s.buyBadgeText}>
              {t('sandbox.listing', { defaultValue: 'Buy' })}
            </Text>
          </View>
        ) : null}

        {selectedItem && !isListingSlot ? (
          <View style={[s.clearBadge, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <X size={10} color={colors.foreground} />
          </View>
        ) : null}

        {hasContent ? (
          <View style={s.canvasImgWrap}>
            {imgUrl ? (
              <Image source={{ uri: imgUrl }} style={s.canvasImg} contentFit="contain" />
            ) : (
              <ImageOff size={20} color={colors.mutedFg} />
            )}
          </View>
        ) : (
          <Text style={[s.canvasEmptyText, { color: colors.mutedFg }]} numberOfLines={2}>
            {emptyLabel}
          </Text>
        )}
        <Text style={[s.canvasSlotLabel, { color: colors.mutedFg }]} numberOfLines={1}>
          {label}
        </Text>
      </TouchableOpacity>
    );
  };

  const tabConfig: Array<{
    key: SlotTab;
    label: string;
    disabled: boolean;
    list: any[];
    selected: any;
    onSelect: (it: any) => void;
  }> = [
    {
      key: 'top',
      label: t('taxonomy.role.top', { defaultValue: 'Base Layer' }),
      disabled: isListingBaseTop,
      list: localTops,
      selected: selectedTop,
      onSelect: setSelectedTop,
    },
    {
      key: 'outerwear',
      label: t('sandbox.outerwearTab', { defaultValue: 'Outerwear' }),
      disabled: isListingOuterwear,
      list: localOuterwear,
      selected: selectedOuterwear,
      onSelect: setSelectedOuterwear,
    },
    {
      key: 'bottom',
      label: t('taxonomy.categories.bottom', { defaultValue: 'Bottoms' }),
      disabled: isListingBottom,
      list: localBottoms,
      selected: selectedBottom,
      onSelect: setSelectedBottom,
    },
    {
      key: 'shoes',
      label: t('taxonomy.categories.footwear', { defaultValue: 'Shoes' }),
      disabled: isListingShoe,
      list: localShoes,
      selected: selectedShoe,
      onSelect: setSelectedShoe,
    },
  ];

  const activeTabInfo = tabConfig.find((tb) => tb.key === activeTab) || tabConfig[0];
  const BackIcon = isRTL ? ArrowRight : ArrowLeft;

  const renderFitWarningBanner = () => {
    if (!fitCheck.hasMismatch) return null;
    return (
      <View
        style={[
          s.fitWarnBanner,
          { backgroundColor: amberBg, borderColor: amberBorder },
        ]}
      >
        <View style={[s.fitWarnRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
          <AlertTriangle size={16} color={amberIcon} />
          <View style={s.fitWarnTextWrap}>
            <Text style={[s.fitWarnTitle, { color: amberText, textAlign: isRTL ? 'right' : 'left' }]}>
              {t('market.fitCheck.bannerTitle', { defaultValue: 'Fit & Proportions Notice' })}:{' '}
              {fitCheck.title}
            </Text>
            <Text style={[s.fitWarnBody, { color: amberSub, textAlign: isRTL ? 'right' : 'left' }]}>
              {fitCheck.reasoning}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  return (
    <Modal
      visible={open}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => {
        if (tryOn3DSource) {
          setTryOn3DSource(null);
        } else {
          onClose();
        }
      }}
    >
      {tryOn3DSource ? (
        <DressingRoom3DModal
          visible={true}
          inline={true}
          onClose={() => setTryOn3DSource(null)}
          onFallback2D={() => setTryOn3DSource(null)}
          outfit={buildSandbox3DOutfit({
            source: tryOn3DSource,
            listingItem,
            manualSelectedPieces,
            currentLook,
            resolvedItemsList,
            resultRationale: result?.rationale,
            fallbackSandboxTitle: t('sandbox.title', { defaultValue: 'Style Sandbox' }),
            fallbackResultsTitle: t('sandbox.matchingOutfitsTitle', {
              defaultValue: 'Complete The Look',
            }),
            getImageUrl: bestImageUrl,
          })}
          outfitItems={
            tryOn3DSource === 'sandbox' ? manualPiecesMap : currentLookPiecesMap
          }
          closetItems={items}
          measurements={effectiveUser?.body_measurements || effectiveUser?.measurements}
          sex={effectiveUser?.sex || effectiveUser?.gender || 'female'}
          skinColor={effectiveUser?.skin_tone || '#E0AC69'}
          hair={effectiveUser?.hair}
          shapeParams={effectiveUser?.avatar_shape_params || {}}
          initialShowAvatar={true}
          standaloneMode={
            tryOn3DSource === 'sandbox' && manualSelectedPieces.length <= 1
          }
        />
      ) : (
      <SafeAreaView style={[s.root, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        {viewMode === 'sandbox' ? (
          <>
            {/* Sandbox Header */}
            <View
              style={[
                s.header,
                {
                  backgroundColor: colors.card,
                  borderBottomColor: colors.border,
                  flexDirection: isRTL ? 'row-reverse' : 'row',
                },
              ]}
            >
              <View style={[s.headerTitleBlock, { alignItems: isRTL ? 'flex-end' : 'flex-start' }]}>
                <View style={[s.headerTitleRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  <Sparkles size={18} color={colors.primary} />
                  <Text style={[s.headerTitle, { color: colors.foreground }]}>
                    {t('sandbox.title', { defaultValue: 'Style Sandbox' })}
                  </Text>
                </View>
                <Text
                  style={[
                    s.headerSub,
                    { color: colors.mutedFg, textAlign: isRTL ? 'right' : 'left' },
                  ]}
                  numberOfLines={2}
                >
                  {t('sandbox.description', {
                    defaultValue: 'Mix and match this listing with pieces from your closet.',
                  })}
                </Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={[s.closeBtn, { backgroundColor: colors.secondary }]}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel={t('common.close', { defaultValue: 'Close' })}
              >
                <X size={18} color={colors.foreground} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={s.flex1}
              contentContainerStyle={s.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {renderFitWarningBanner()}

              {/* Live 2D Outfit Canvas Preview (0 AI credits) */}
              <View
                style={[
                  s.avatarBox,
                  {
                    backgroundColor: isDark ? '#18181b' : '#eae6df',
                    borderColor: colors.border,
                  },
                ]}
              >
                <FittedAvatarStage
                  height={320}
                  avatarMode="mannequin"
                  bgColor={isDark ? '#18181b' : '#eae6df'}
                  outfitItems={manualPiecesMap}
                  closetItems={items}
                  measurements={effectiveUser?.body_measurements || effectiveUser?.measurements}
                  sex={effectiveUser?.sex || effectiveUser?.gender || 'female'}
                  skinColor={effectiveUser?.skin_tone || '#E0AC69'}
                  hair={effectiveUser?.hair}
                  shapeParams={effectiveUser?.avatar_shape_params || {}}
                />
                {isFree ? (
                  <View
                    style={[
                      s.lookOverlayBadge,
                      {
                        backgroundColor: isDark ? 'rgba(6,78,59,0.92)' : 'rgba(255,255,255,0.95)',
                        borderColor: isDark ? '#10b981' : '#6ee7b7',
                        [isRTL ? 'right' : 'left']: 10,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        s.lookOverlayText,
                        { color: isDark ? '#a7f3d0' : '#047857' },
                      ]}
                      numberOfLines={1}
                    >
                      {t('sandbox.manualPreviewFree', {
                        defaultValue: '2D Outfit Canvas · 0 AI credits',
                      })}
                    </Text>
                  </View>
                ) : null}
                <TouchableOpacity
                  onPress={() => setTryOn3DSource('sandbox')}
                  activeOpacity={0.85}
                  style={[s.tryOn3DPill, { [isRTL ? 'left' : 'right']: 10 }]}
                  accessibilityRole="button"
                  accessibilityLabel={t('dressing_room_3d.open_button', {
                    defaultValue: '3D Try-On',
                  })}
                >
                  <Box size={13} color="#38BDF8" />
                  <Text style={s.tryOn3DPillText}>
                    {t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Selected Pieces Chips */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[
                  s.chipsRow,
                  { flexDirection: isRTL ? 'row-reverse' : 'row' },
                ]}
              >
                {manualSelectedPieces.map((entry, idx) => (
                  <TouchableOpacity
                    key={`${entry.item?.id || idx}-${entry.isListing ? 'l' : 'c'}`}
                    disabled={!entry.onRemove}
                    onPress={entry.onRemove || undefined}
                    activeOpacity={0.75}
                    style={[
                      s.pieceChip,
                      {
                        backgroundColor: entry.isListing
                          ? isDark
                            ? 'rgba(20, 83, 45, 0.35)'
                            : 'rgba(20, 83, 45, 0.08)'
                          : colors.card,
                        borderColor: entry.isListing ? colors.primary : colors.border,
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                      },
                    ]}
                  >
                    {entry.isListing ? (
                      <Text style={[s.pieceChipBuy, { color: colors.primary }]}>
                        {t('sandbox.listing', { defaultValue: 'Buy' })} ·
                      </Text>
                    ) : null}
                    <Text
                      style={[s.pieceChipText, { color: colors.foreground }]}
                      numberOfLines={1}
                    >
                      {entry.label}
                    </Text>
                    {entry.onRemove ? <X size={12} color={colors.mutedFg} /> : null}
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {manualColors.length > 0 ? <HarmonyBadge colors={manualColors} /> : null}

              {/* Closet Picker Tabs */}
              <View style={[s.tabBar, { backgroundColor: isDark ? '#27272a' : colors.secondary, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                {tabConfig.map((tb) => {
                  const isActive = activeTab === tb.key && !tb.disabled;
                  return (
                    <TouchableOpacity
                      key={tb.key}
                      disabled={tb.disabled}
                      onPress={() => setActiveTab(tb.key)}
                      style={[
                        s.tabBtn,
                        isActive ? { backgroundColor: colors.primary } : null,
                        tb.disabled ? { opacity: 0.45 } : null,
                      ]}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          s.tabBtnText,
                          { color: isActive ? '#FFF' : colors.foreground },
                        ]}
                        numberOfLines={1}
                      >
                        {tb.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Closet Item Grid */}
              {activeTabInfo.list.length === 0 ? (
                <View
                  style={[
                    s.emptyGrid,
                    { borderColor: colors.border, backgroundColor: colors.card },
                  ]}
                >
                  <ImageOff size={24} color={colors.mutedFg} />
                  <Text style={[s.emptyGridText, { color: colors.mutedFg }]}>
                    {t('sandbox.noItemsInCategory', {
                      defaultValue: 'No items in this category.',
                    })}
                  </Text>
                </View>
              ) : (
                <View style={[s.grid, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  {activeTabInfo.list.map((it: any) => {
                    const isSelected = activeTabInfo.selected?.id === it.id;
                    const imgUrl = bestImageUrl(it);
                    return (
                      <TouchableOpacity
                        key={it.id}
                        onPress={() => activeTabInfo.onSelect(isSelected ? null : it)}
                        activeOpacity={0.8}
                        style={[
                          s.gridItem,
                          {
                            backgroundColor: isSelected
                              ? isDark
                                ? 'rgba(20, 83, 45, 0.25)'
                                : 'rgba(20, 83, 45, 0.08)'
                              : colors.card,
                            borderColor: isSelected ? colors.primary : colors.border,
                            flexDirection: isRTL ? 'row-reverse' : 'row',
                          },
                        ]}
                      >
                        <View
                          style={[
                            s.gridThumb,
                            {
                              backgroundColor: isDark ? '#27272a' : colors.cardOffWhite,
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          {imgUrl ? (
                            <Image source={{ uri: imgUrl }} style={s.gridThumbImg} contentFit="contain" />
                          ) : (
                            <ImageOff size={16} color={colors.mutedFg} />
                          )}
                        </View>
                        <Text
                          style={[
                            s.gridItemTitle,
                            {
                              color: colors.foreground,
                              textAlign: isRTL ? 'right' : 'left',
                            },
                          ]}
                          numberOfLines={2}
                        >
                          {it.name || it.title || 'Garment'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </ScrollView>

            {/* Sandbox Footer */}
            <View
              style={[
                s.footer,
                {
                  backgroundColor: colors.card,
                  borderTopColor: colors.border,
                  flexDirection: isRTL ? 'row-reverse' : 'row',
                },
              ]}
            >
              <TouchableOpacity
                style={[s.footerSecondaryBtn, { borderColor: colors.border }]}
                onPress={hasManualClosetPicks ? handleSaveManualLook : onClose}
                disabled={loading || isSaving}
                activeOpacity={0.8}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={colors.foreground} />
                ) : (
                  <Text style={[s.footerSecondaryText, { color: colors.foreground }]} numberOfLines={1}>
                    {hasManualClosetPicks
                      ? t('sandbox.saveManualLook', { defaultValue: 'Save Look' })
                      : t('common.cancel', { defaultValue: 'Cancel' })}
                  </Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  s.footerPrimaryBtn,
                  { backgroundColor: colors.primary, opacity: loading || isSaving ? 0.8 : 1 },
                ]}
                onPress={handleCompleteTheLook}
                disabled={loading || isSaving}
                activeOpacity={0.85}
              >
                {loading ? (
                  <>
                    <ActivityIndicator size="small" color="#FFF" />
                    <Text style={s.footerPrimaryText} numberOfLines={1}>
                      {t('sandbox.generatingLooks', { defaultValue: 'Styling...' })}
                    </Text>
                  </>
                ) : (
                  <>
                    <Sparkles size={15} color="#FFF" />
                    <Text style={s.footerPrimaryText} numberOfLines={1}>
                      {isFree
                        ? t('sandbox.completeTheLookCredits', {
                            defaultValue: 'Complete The Look (3 AI credits)',
                          })
                        : t('sandbox.completeTheLook', { defaultValue: 'Complete The Look' })}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <>
            {/* Results Header */}
            <View
              style={[
                s.header,
                {
                  backgroundColor: colors.card,
                  borderBottomColor: colors.border,
                  flexDirection: isRTL ? 'row-reverse' : 'row',
                },
              ]}
            >
              <TouchableOpacity
                onPress={() => setViewMode('sandbox')}
                style={[s.adjustBtn, { backgroundColor: colors.secondary, flexDirection: isRTL ? 'row-reverse' : 'row' }]}
                activeOpacity={0.8}
              >
                <BackIcon size={15} color={colors.foreground} />
                <Text style={[s.adjustBtnText, { color: colors.foreground }]} numberOfLines={1}>
                  {t('sandbox.adjustPieces', { defaultValue: 'Adjust Selection' })}
                </Text>
              </TouchableOpacity>

              <Text style={[s.resultsHeaderTitle, { color: colors.foreground }]} numberOfLines={1}>
                {t('sandbox.matchingOutfitsTitle', { defaultValue: 'Complete The Look' })}
              </Text>

              <TouchableOpacity
                onPress={onClose}
                style={[s.closeBtn, { backgroundColor: colors.secondary }]}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel={t('common.close', { defaultValue: 'Close' })}
              >
                <X size={18} color={colors.foreground} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={s.flex1}
              contentContainerStyle={s.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {renderFitWarningBanner()}

              {/* Look Selector Pills */}
              {outfits.length > 1 ? (
                <View style={[s.lookTabs, { backgroundColor: isDark ? '#27272a' : colors.secondary, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  {outfits.map((_look, idx) => {
                    const active = activeLookIndex === idx;
                    return (
                      <TouchableOpacity
                        key={idx}
                        onPress={() => setActiveLookIndex(idx)}
                        style={[s.lookTabBtn, active ? { backgroundColor: colors.primary } : null]}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            s.lookTabText,
                            { color: active ? '#FFF' : colors.foreground },
                          ]}
                        >
                          {t('sandbox.lookN', { n: idx + 1, defaultValue: `Look ${idx + 1}` })}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}

              {currentLook ? (
                <>
                  {/* Avatar Preview (inline FittedAvatarStage — no nested Modal) */}
                  <View
                    style={[
                      s.avatarBox,
                      {
                        backgroundColor: isDark ? '#18181b' : '#eae6df',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <FittedAvatarStage
                      height={360}
                      avatarMode="mannequin"
                      bgColor={isDark ? '#18181b' : '#eae6df'}
                      outfitItems={currentLookPiecesMap}
                      closetItems={items}
                      measurements={effectiveUser?.body_measurements || effectiveUser?.measurements}
                      sex={effectiveUser?.sex || effectiveUser?.gender || 'female'}
                      skinColor={effectiveUser?.skin_tone || '#E0AC69'}
                      hair={effectiveUser?.hair}
                      shapeParams={effectiveUser?.avatar_shape_params || {}}
                    />
                    <View
                      style={[
                        s.lookOverlayBadge,
                        {
                          backgroundColor: isDark ? 'rgba(24,24,27,0.9)' : 'rgba(255,255,255,0.94)',
                          borderColor: colors.border,
                          [isRTL ? 'right' : 'left']: 10,
                        },
                      ]}
                    >
                      <Text style={[s.lookOverlayText, { color: colors.foreground }]} numberOfLines={1}>
                        {currentLook.name ||
                          t('sandbox.lookN', {
                            n: activeLookIndex + 1,
                            defaultValue: `Look ${activeLookIndex + 1}`,
                          })}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => setTryOn3DSource('results')}
                      activeOpacity={0.85}
                      style={[s.tryOn3DPill, { [isRTL ? 'left' : 'right']: 10 }]}
                      accessibilityRole="button"
                      accessibilityLabel={t('dressing_room_3d.open_button', {
                        defaultValue: '3D Try-On',
                      })}
                    >
                      <Box size={13} color="#38BDF8" />
                      <Text style={s.tryOn3DPillText}>
                        {t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* Title & Vibe */}
                  <View style={[s.titleBlock, { alignItems: isRTL ? 'flex-end' : 'flex-start' }]}>
                    <Text style={[s.lookTitle, { color: colors.foreground, textAlign: isRTL ? 'right' : 'left' }]}>
                      {currentLook.name}
                    </Text>
                    {currentLook.metrics?.aesthetic_vibe ? (
                      <View
                        style={[
                          s.vibePill,
                          {
                            backgroundColor: isDark
                              ? 'rgba(20, 83, 45, 0.35)'
                              : 'rgba(20, 83, 45, 0.1)',
                          },
                        ]}
                      >
                        <Text style={[s.vibePillText, { color: colors.primary }]}>
                          {currentLook.metrics.aesthetic_vibe}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Stylist Rationale */}
                  {currentLook.why || currentLook.rationale || result?.rationale ? (
                    <View
                      style={[
                        s.sectionCard,
                        {
                          backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : colors.cardOffWhite,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View style={[s.sectionHeadingRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                        <Sparkles size={14} color={colors.primary} />
                        <Text style={[s.sectionLabel, { color: colors.mutedFg }]}>
                          {t('sandbox.stylistRationale', { defaultValue: 'Stylist Rationale' })}
                        </Text>
                      </View>
                      <Text
                        style={[
                          s.rationaleText,
                          { color: colors.foreground, textAlign: isRTL ? 'right' : 'left' },
                        ]}
                      >
                        "{currentLook.why || currentLook.rationale || result?.rationale}"
                      </Text>
                    </View>
                  ) : null}

                  {currentLook.aesthetic_evaluation &&
                  !currentLook.aesthetic_evaluation.is_aesthetic_pass &&
                  Array.isArray(currentLook.aesthetic_evaluation.issues) &&
                  currentLook.aesthetic_evaluation.issues.length > 0 ? (
                    <OutfitAestheticNotice
                      evaluation={currentLook.aesthetic_evaluation}
                      compact
                      outfitItems={currentLookPiecesMap}
                      closetItems={items}
                      onReplaceItem={handleReplaceResultPiece}
                    />
                  ) : null}

                  {/* Style Metrics */}
                  <View style={s.metricsWrap}>
                    <Text
                      style={[
                        s.sectionLabel,
                        { color: colors.mutedFg, textAlign: isRTL ? 'right' : 'left' },
                      ]}
                    >
                      {t('sandbox.styleMetrics', { defaultValue: 'Style Metrics' })}
                    </Text>
                    <View style={[s.metricsRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                      <View
                        style={[
                          s.metricCard,
                          {
                            backgroundColor: isDark ? 'rgba(6, 78, 59, 0.3)' : '#ecfdf5',
                            borderColor: isDark ? 'rgba(16, 185, 129, 0.35)' : '#a7f3d0',
                          },
                        ]}
                      >
                        <Text style={[s.metricLabel, { color: isDark ? '#6ee7b7' : '#065f46' }]}>
                          {t('sandbox.harmonyScore', { defaultValue: 'Harmony' })}
                        </Text>
                        <Text style={[s.metricValue, { color: isDark ? '#34d399' : '#059669' }]}>
                          {currentLook.metrics?.harmony_score ?? 95}%
                        </Text>
                      </View>
                      <View
                        style={[
                          s.metricCard,
                          {
                            backgroundColor: isDark ? 'rgba(30, 58, 138, 0.3)' : '#eff6ff',
                            borderColor: isDark ? 'rgba(59, 130, 246, 0.35)' : '#bfdbfe',
                          },
                        ]}
                      >
                        <Text style={[s.metricLabel, { color: isDark ? '#93c5fd' : '#1e40af' }]}>
                          {t('sandbox.wardrobeMatch', { defaultValue: 'Style Match' })}
                        </Text>
                        <Text style={[s.metricValue, { color: isDark ? '#60a5fa' : '#2563eb' }]}>
                          {currentLook.metrics?.style_match ?? 94}%
                        </Text>
                      </View>
                      <View
                        style={[
                          s.metricCard,
                          {
                            backgroundColor: isDark ? 'rgba(88, 28, 135, 0.3)' : '#faf5ff',
                            borderColor: isDark ? 'rgba(168, 85, 247, 0.35)' : '#e9d5ff',
                          },
                        ]}
                      >
                        <Text style={[s.metricLabel, { color: isDark ? '#d8b4fe' : '#6b21a8' }]}>
                          {t('sandbox.versatility', { defaultValue: 'Versatility' })}
                        </Text>
                        <Text style={[s.metricValue, { color: isDark ? '#c084fc' : '#9333ea' }]}>
                          {currentLook.metrics?.versatility_score ?? 88}%
                        </Text>
                      </View>
                    </View>
                  </View>

                  {/* Color Palette & HarmonyBadge */}
                  <View style={s.paletteWrap}>
                    <View style={[s.sectionHeadingRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                      <Palette size={14} color={colors.primary} />
                      <Text style={[s.sectionLabel, { color: colors.mutedFg }]}>
                        {t('sandbox.colorPalette', { defaultValue: 'Color Palette' })}
                      </Text>
                    </View>
                    {Array.isArray(currentLook.color_palette) && currentLook.color_palette.length > 0 ? (
                      <View style={[s.paletteChips, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                        {currentLook.color_palette.map((c: string, idx: number) => (
                          <View
                            key={idx}
                            style={[
                              s.paletteChip,
                              { backgroundColor: colors.card, borderColor: colors.border },
                            ]}
                          >
                            {typeof c === 'string' && (c.startsWith('#') || c.startsWith('rgb')) ? (
                              <View style={[s.colorDot, { backgroundColor: c }]} />
                            ) : null}
                            <Text style={[s.paletteChipText, { color: colors.foreground }]}>
                              {c}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                    <HarmonyBadge colors={lookColors} />
                  </View>

                  {/* Outfit Pieces */}
                  <View style={s.piecesWrap}>
                    <View style={[s.sectionHeadingRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                      <Layers size={14} color={colors.primary} />
                      <Text style={[s.sectionLabel, { color: colors.mutedFg }]}>
                        {t('sandbox.outfitPieces', { defaultValue: 'Outfit Pieces' })}
                      </Text>
                    </View>
                    <View style={s.piecesList}>
                      {resolvedItemsList.map((it, idx) => (
                        <View
                          key={`${it.id || 'piece'}-${idx}`}
                          style={[
                            s.pieceRow,
                            {
                              backgroundColor: colors.card,
                              borderColor: colors.border,
                              flexDirection: isRTL ? 'row-reverse' : 'row',
                            },
                          ]}
                        >
                          <View
                            style={[
                              s.pieceThumb,
                              {
                                backgroundColor: isDark ? '#27272a' : colors.cardOffWhite,
                                borderColor: colors.border,
                              },
                            ]}
                          >
                            {it.image_url ? (
                              <Image source={{ uri: it.image_url }} style={s.pieceThumbImg} contentFit="contain" />
                            ) : (
                              <ImageOff size={14} color={colors.mutedFg} />
                            )}
                          </View>
                          <View style={[s.pieceInfo, { alignItems: isRTL ? 'flex-end' : 'flex-start' }]}>
                            <Text
                              style={[s.pieceTitle, { color: colors.foreground, textAlign: isRTL ? 'right' : 'left' }]}
                              numberOfLines={1}
                            >
                              {it.title}
                            </Text>
                            <Text style={[s.pieceRole, { color: colors.mutedFg }]}>
                              {labelForRole(it.role, t)}
                            </Text>
                          </View>
                          <View
                            style={[
                              s.pieceBadge,
                              {
                                backgroundColor: it.is_listing
                                  ? colors.primary
                                  : isDark
                                  ? '#27272a'
                                  : colors.secondary,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                s.pieceBadgeText,
                                { color: it.is_listing ? '#FFF' : colors.mutedFg },
                              ]}
                            >
                              {it.is_listing
                                ? t('sandbox.listing', { defaultValue: 'Buy' })
                                : t('sandbox.fromYourCloset', { defaultValue: 'In closet' })}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  </View>
                </>
              ) : null}
            </ScrollView>

            {/* Results Footer */}
            <View
              style={[
                s.footer,
                {
                  backgroundColor: colors.card,
                  borderTopColor: colors.border,
                  flexDirection: isRTL ? 'row-reverse' : 'row',
                },
              ]}
            >
              <TouchableOpacity
                style={[s.footerSecondaryBtn, { borderColor: colors.border }]}
                onPress={() => setViewMode('sandbox')}
                activeOpacity={0.8}
              >
                <Text style={[s.footerSecondaryText, { color: colors.foreground }]} numberOfLines={1}>
                  {t('sandbox.adjustPieces', { defaultValue: 'Adjust Selection' })}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  s.footerPrimaryBtn,
                  {
                    backgroundColor: isCurrentLookSaved ? '#059669' : colors.primary,
                    opacity: isSaving ? 0.8 : 1,
                  },
                ]}
                onPress={() => handleSaveOutfit(currentLook)}
                disabled={isSaving || isCurrentLookSaved || !currentLook}
                activeOpacity={0.85}
              >
                {isSaving ? (
                  <>
                    <ActivityIndicator size="small" color="#FFF" />
                    <Text style={s.footerPrimaryText} numberOfLines={1}>
                      {t('sandbox.savingOutfit', { defaultValue: 'Saving...' })}
                    </Text>
                  </>
                ) : isCurrentLookSaved ? (
                  <>
                    <Check size={16} color="#FFF" />
                    <Text style={s.footerPrimaryText} numberOfLines={1}>
                      {t('sandbox.outfitSaved', { defaultValue: 'Saved!' })}
                    </Text>
                  </>
                ) : (
                  <>
                    <Sparkles size={16} color="#FFF" />
                    <Text style={s.footerPrimaryText} numberOfLines={1}>
                      {t('sandbox.saveOutfit', { defaultValue: 'Save to My Outfits' })}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </>
        )}
      </SafeAreaView>
      )}
    </Modal>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
  },
  flex1: {
    flex: 1,
  },
  header: {
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderBottomWidth: 1,
    gap: spacing[2],
  },
  headerTitleBlock: {
    flex: 1,
    gap: 2,
  },
  headerTitleRow: {
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.lg,
  },
  headerSub: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
  },
  resultsHeaderTitle: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.base,
  },
  adjustBtn: {
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing[2.5],
    paddingVertical: spacing[1.5],
    borderRadius: radii.full,
  },
  adjustBtnText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: spacing[4],
    paddingBottom: spacing[8],
    gap: spacing[4],
  },
  fitWarnBanner: {
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing[3],
  },
  fitWarnRow: {
    alignItems: 'flex-start',
    gap: spacing[2],
  },
  fitWarnTextWrap: {
    flex: 1,
    gap: 2,
  },
  fitWarnTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  fitWarnBody: {
    fontFamily: fonts.body,
    fontSize: 11,
    lineHeight: 16,
  },
  sectionCard: {
    borderRadius: radii['2xl'],
    borderWidth: 1,
    padding: spacing[3.5],
    gap: spacing[2.5],
    ...shadows.sm,
  },
  sectionHeadingRow: {
    alignItems: 'center',
    gap: 6,
  },
  sectionLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  canvasRow: {
    gap: spacing[2.5],
  },
  canvasSlot: {
    flex: 1,
    aspectRatio: 0.85,
    borderRadius: radii.xl,
    borderWidth: 1.5,
    padding: spacing[1.5],
    alignItems: 'center',
    justifyContent: 'space-between',
    position: 'relative',
  },
  canvasImgWrap: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  canvasImg: {
    width: '90%',
    height: '90%',
  },
  canvasEmptyText: {
    flex: 1,
    textAlign: 'center',
    textAlignVertical: 'center',
    fontFamily: fonts.body,
    fontSize: 11,
    paddingTop: spacing[5],
  },
  canvasSlotLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  buyBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.full,
    zIndex: 2,
  },
  buyBadgeText: {
    color: '#FFF',
    fontFamily: fonts.bodyBold,
    fontSize: 9,
    textTransform: 'uppercase',
  },
  clearBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  tabBar: {
    borderRadius: radii.xl,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[2],
    borderRadius: radii.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
  },
  chipsRow: {
    gap: spacing[1.5],
    paddingVertical: 2,
  },
  pieceChip: {
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing[2.5],
    paddingVertical: 5,
    borderRadius: radii.full,
    borderWidth: 1,
    maxWidth: 170,
  },
  pieceChipBuy: {
    fontFamily: fonts.bodyBold,
    fontSize: 9,
    textTransform: 'uppercase',
  },
  pieceChipText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 11,
    flexShrink: 1,
  },
  emptyGrid: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderStyle: 'dashed',
    paddingVertical: spacing[8],
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
  },
  emptyGridText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
  },
  grid: {
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing[2],
  },
  gridItem: {
    width: '48.5%',
    borderRadius: radii.xl,
    borderWidth: 1.5,
    padding: spacing[2],
    alignItems: 'center',
    gap: spacing[2],
  },
  gridThumb: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridThumbImg: {
    width: '88%',
    height: '88%',
  },
  gridItemTitle: {
    flex: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
    lineHeight: 16,
  },
  lookTabs: {
    borderRadius: radii.xl,
    padding: 4,
    gap: 4,
  },
  lookTabBtn: {
    flex: 1,
    paddingVertical: spacing[2],
    borderRadius: radii.lg,
    alignItems: 'center',
  },
  lookTabText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  avatarBox: {
    borderRadius: radii['2xl'],
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  lookOverlayBadge: {
    position: 'absolute',
    top: 10,
    maxWidth: '75%',
    paddingHorizontal: spacing[2.5],
    paddingVertical: 4,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  lookOverlayText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
  },
  tryOn3DPill: {
    position: 'absolute',
    top: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(17, 19, 21, 0.9)',
    paddingHorizontal: spacing[2.5],
    paddingVertical: 5,
    borderRadius: radii.full,
    ...shadows.sm,
  },
  tryOn3DPillText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 10,
  },
  titleBlock: {
    gap: 6,
  },
  lookTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.lg,
  },
  vibePill: {
    paddingHorizontal: spacing[2.5],
    paddingVertical: 3,
    borderRadius: radii.full,
  },
  vibePillText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 11,
  },
  rationaleText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    lineHeight: 19,
    fontStyle: 'italic',
  },
  metricsWrap: {
    gap: spacing[2],
  },
  metricsRow: {
    gap: spacing[2],
  },
  metricCard: {
    flex: 1,
    borderRadius: radii.xl,
    borderWidth: 1,
    paddingVertical: spacing[2.5],
    paddingHorizontal: spacing[2],
    alignItems: 'center',
    gap: 2,
  },
  metricLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 9,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    textAlign: 'center',
  },
  metricValue: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.base,
  },
  paletteWrap: {
    gap: spacing[2],
  },
  paletteChips: {
    flexWrap: 'wrap',
    gap: spacing[1.5],
  },
  paletteChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing[2.5],
    paddingVertical: 4,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  colorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.2)',
  },
  paletteChipText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    textTransform: 'capitalize',
  },
  piecesWrap: {
    gap: spacing[2],
  },
  piecesList: {
    gap: spacing[2],
  },
  pieceRow: {
    alignItems: 'center',
    gap: spacing[2.5],
    padding: spacing[2],
    borderRadius: radii.xl,
    borderWidth: 1,
  },
  pieceThumb: {
    width: 42,
    height: 42,
    borderRadius: radii.lg,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pieceThumbImg: {
    width: '90%',
    height: '90%',
  },
  pieceInfo: {
    flex: 1,
    gap: 1,
  },
  pieceTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  pieceRole: {
    fontFamily: fonts.body,
    fontSize: 10,
    textTransform: 'uppercase',
  },
  pieceBadge: {
    paddingHorizontal: spacing[2],
    paddingVertical: 4,
    borderRadius: radii.full,
  },
  pieceBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
  },
  footer: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderTopWidth: 1,
    gap: spacing[2.5],
  },
  footerSecondaryBtn: {
    flex: 1,
    height: 46,
    borderRadius: radii.xl,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing[2],
  },
  footerSecondaryText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.sm,
  },
  footerPrimaryBtn: {
    flex: 1.5,
    height: 46,
    borderRadius: radii.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing[3],
  },
  footerPrimaryText: {
    color: '#FFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
});
