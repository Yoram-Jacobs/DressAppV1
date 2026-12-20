/**
 * apps/mobile/src/components/suitcase/SuitcaseModals.tsx
 *
 * Modals for DressApp Mobile Suitcase:
 * 1. AddFromClosetModal — Searchable & category-filtered closet item picker (marks packed items).
 * 2. FullScreenOutfitModal — Full-screen outfit try-on preview with split outerwear/inner canvas
 *    when applicable, clickable closet thumbnails, In Closet / Missing badges, and stylist notes.
 * 3. SimulateLocationModal — GPS simulator dialog calling /suitcase/location-entry.
 * 4. ArchiveDetailModal — Saved trip details, Saved Outfits, Trip Missing Items, Archived Checklist.
 */

import React, { useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  I18nManager,
  Dimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { isRtl as isRtlLang } from '@mobile/lib/i18n';
import { fonts } from '@mobile/theme/tokens';
import { labelForCategory, labelForRole } from '@mobile/lib/taxonomy';
import {
  SuitcaseArchive,
  SuitcaseOutfit,
} from '@mobile/lib/stores/suitcaseStore';
import {
  CATEGORY_ORDER,
  buildOutfitDisplayTitle,
  extractMissingItems,
  findClosetMatch,
  formatMissingItemDescription,
  formatReasonNeeded,
  formatTimeToWear,
  getGroupedCategory,
  normalizeDateString,
  resolveSuitcaseItemImage,
} from '@mobile/lib/suitcaseHelpers';
import {
  SuitcaseOutfitCanvas,
  resolveOutfitPieceSlot,
} from './SuitcaseOutfitCanvas';

const SCREEN_WIDTH = Dimensions.get('window').width;

// ─────────────────────────────────────────────────────────────────────────────
// 1. AddFromClosetModal
// ─────────────────────────────────────────────────────────────────────────────
interface AddFromClosetModalProps {
  visible: boolean;
  onClose: () => void;
  closetItems: any[];
  alreadyPackedIds: Set<string>;
  initialCategory?: string;
  onSelectClosetItem: (item: any) => void;
  swapTarget?: {
    label: string;
    currentItemId?: string;
    allowAlreadyPacked?: boolean;
  } | null;
}

export function AddFromClosetModal({
  visible,
  onClose,
  closetItems,
  alreadyPackedIds,
  initialCategory = 'all',
  onSelectClosetItem,
  swapTarget = null,
}: AddFromClosetModalProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());

  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState(initialCategory || 'all');

  React.useEffect(() => {
    if (visible) {
      setFilterCategory(initialCategory || 'all');
      setSearchQuery('');
    }
  }, [visible, initialCategory]);

  const filteredItems = useMemo(() => {
    return (closetItems || []).filter((c) => {
      if (!c) return false;
      const catMatch =
        filterCategory === 'all' || getGroupedCategory(c.category) === filterCategory;
      const q = searchQuery.toLowerCase().trim();
      const titleMatch =
        !q ||
        (c.title || '').toLowerCase().includes(q) ||
        (c.name || '').toLowerCase().includes(q) ||
        (c.color || '').toLowerCase().includes(q) ||
        (c.brand || '').toLowerCase().includes(q);
      return catMatch && titleMatch;
    });
  }, [closetItems, filterCategory, searchQuery]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.modalHeaderRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>
                {swapTarget
                  ? t('suitcase.swapItemHeader', { defaultValue: 'Swap Garment' })
                  : t('suitcase.addFromClosetHeader', { defaultValue: 'Add Garment from Closet' })}
              </Text>
              <Text style={[styles.modalSub, { color: colors.mutedFg }]}>
                {swapTarget
                  ? t('suitcase.swapItemDesc', {
                      item: swapTarget.label,
                      defaultValue: `Choose a replacement from your closet for ${swapTarget.label}.`,
                    })
                  : t('suitcase.addFromClosetDesc', {
                      defaultValue: 'Choose a garment from your closet to pack in your suitcase.',
                    })}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close" >
              <Lucide.X size={20} color={colors.foreground} />
            </TouchableOpacity>
          </View>

          {/* Search input */}
          <View
            style={[
              styles.searchWrap,
              {
                backgroundColor: colors.secondary,
                borderColor: colors.border,
                flexDirection: isRtl ? 'row-reverse' : 'row',
              },
            ]}
          >
            <Lucide.Search size={16} color={colors.mutedFg} />
            <TextInput
              style={[
                styles.searchInput,
                { color: colors.foreground, textAlign: isRtl ? 'right' : 'left' },
              ]}
              placeholder={t('suitcase.searchClosetPlaceholder', {
                defaultValue: 'Search by title, color, brand...',
              })}
              placeholderTextColor={colors.mutedFg}
              value={searchQuery}
              onChangeText={setSearchQuery}
            accessibilityLabel={t('suitcase.searchClosetPlaceholder', {
                defaultValue: 'Search by title, color, brand...',
              })} />
          </View>

          {/* Category filter pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterPillsRow}
            style={{ maxHeight: 44, marginBottom: 8 }}
          >
            <TouchableOpacity
              onPress={() => setFilterCategory('all')}
              style={[
                styles.filterPill,
                {
                  backgroundColor: filterCategory === 'all' ? colors.primary : colors.secondary,
                  borderColor: filterCategory === 'all' ? colors.primary : colors.border,
                },
              ]}
            accessibilityRole="button" >
              <Text
                style={[
                  styles.filterPillText,
                  { color: filterCategory === 'all' ? '#FFF' : colors.foreground },
                ]}
              >
                {t('suitcase.allCategories', { defaultValue: 'All' })}
              </Text>
            </TouchableOpacity>
            {CATEGORY_ORDER.filter((c) => c !== 'other').map((cat) => {
              const active = filterCategory === cat;
              return (
                <TouchableOpacity
                  key={cat}
                  onPress={() => setFilterCategory(cat)}
                  style={[
                    styles.filterPill,
                    {
                      backgroundColor: active ? colors.primary : colors.secondary,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                accessibilityRole="button" >
                  <Text
                    style={[
                      styles.filterPillText,
                      { color: active ? '#FFF' : colors.foreground },
                    ]}
                  >
                    {labelForCategory(cat, t)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {filteredItems.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={[styles.emptyText, { color: colors.mutedFg }]}>
                {t('suitcase.noClosetItemsFound', {
                  defaultValue: 'No items match your filters.',
                })}
              </Text>
            </View>
          ) : (
            <FlatList
              data={filteredItems}
              keyExtractor={(item) => String(item.id || item._id)}
              contentContainerStyle={{ paddingBottom: 20, gap: 8 }}
              renderItem={({ item }) => {
                const itemIdStr = String(item.id || item._id);
                const isCurrent = Boolean(
                  swapTarget?.currentItemId && itemIdStr === String(swapTarget.currentItemId)
                );
                const isAlreadyPacked = alreadyPackedIds.has(itemIdStr);
                const isDisabled = isCurrent || (!swapTarget?.allowAlreadyPacked && isAlreadyPacked);
                const thumb = resolveSuitcaseItemImage(item);
                return (
                  <TouchableOpacity
                    disabled={isDisabled}
                    onPress={() => onSelectClosetItem(item)}
                    activeOpacity={0.75}
                    style={[
                      styles.closetPickRow,
                      {
                        backgroundColor: colors.cardOffWhite,
                        borderColor: colors.border,
                        opacity: isDisabled ? 0.55 : 1,
                        flexDirection: isRtl ? 'row-reverse' : 'row',
                      },
                    ]}
                  accessibilityRole="button" >
                    <View
                      style={[
                        styles.closetPickThumb,
                        { backgroundColor: '#FFF', borderColor: colors.border },
                      ]}
                    >
                      {thumb ? (
                        <Image source={{ uri: thumb }} style={styles.fullImg} contentFit="contain" />
                      ) : (
                        <Lucide.Shirt size={18} color={colors.mutedFg} />
                      )}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={[
                          styles.closetPickTitle,
                          { color: colors.foreground, textAlign: isRtl ? 'right' : 'left' },
                        ]}
                        numberOfLines={1}
                      >
                        {item.title || item.name || labelForCategory(item.category, t)}
                      </Text>
                      <Text
                        style={[
                          styles.closetPickMeta,
                          { color: colors.mutedFg, textAlign: isRtl ? 'right' : 'left' },
                        ]}
                        numberOfLines={1}
                      >
                        {labelForCategory(item.category, t)}
                        {item.color ? ` · ${item.color}` : ''}
                      </Text>
                    </View>
                    {isCurrent ? (
                      <View style={[styles.badgeChip, { backgroundColor: colors.foreground }]}>
                        <Text style={[styles.badgeChipText, { color: colors.background }]}>
                          {t('suitcase.currentBadge', { defaultValue: 'Current' })}
                        </Text>
                      </View>
                    ) : isAlreadyPacked ? (
                      <View style={[styles.badgeChip, { backgroundColor: `${colors.primary}20` }]}>
                        <Text style={[styles.badgeChipText, { color: colors.primary }]}>
                          {t('suitcase.packedBadge', { defaultValue: 'Packed' })}
                        </Text>
                      </View>
                    ) : swapTarget ? (
                      <Lucide.ArrowLeftRight size={18} color={colors.primary} />
                    ) : (
                      <Lucide.PlusCircle size={20} color={colors.primary} />
                    )}
                  </TouchableOpacity>
                );
              }}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. FullScreenOutfitModal
// ─────────────────────────────────────────────────────────────────────────────
interface FullScreenOutfitModalProps {
  visible?: boolean;
  outfit: SuitcaseOutfit | null;
  onClose: () => void;
  closetItems: any[];
  onNavigateToItem: (itemId: string) => void;
  onOpen3D?: (outfit: SuitcaseOutfit) => void;
  onSwapPiece?: (outfit: SuitcaseOutfit, pieceIndex: number, piece: any) => void;
}

export function FullScreenOutfitModal({
  visible,
  outfit,
  onClose,
  closetItems,
  onNavigateToItem,
  onOpen3D,
  onSwapPiece,
}: FullScreenOutfitModalProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());

  const isModalVisible = visible ?? !!outfit;
  if (!outfit || !isModalVisible) return null;

  const pieces = outfit.items || outfit.garments || [];
  const hasVisualItems = pieces.some((p) => {
    const m = findClosetMatch(p, closetItems);
    return Boolean(resolveSuitcaseItemImage(m) || resolveSuitcaseItemImage(p));
  });
  const hasOuterwear = pieces.some((p) => {
    const m = findClosetMatch(p, closetItems);
    return resolveOutfitPieceSlot(p, m) === 'outerwear';
  });
  const hasBaseLayer = pieces.some((p) => {
    const m = findClosetMatch(p, closetItems);
    const slot = resolveOutfitPieceSlot(p, m);
    return slot === 'top' || slot === 'dress';
  });

  const singleCanvasWidth = Math.min(200, Math.round(SCREEN_WIDTH * 0.5));
  const splitCanvasWidth = Math.min(148, Math.round((SCREEN_WIDTH - 96) / 2));

  return (
    <Modal visible={isModalVisible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.modalHeaderRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>
                {buildOutfitDisplayTitle(outfit, 0, t)}
              </Text>
              <Text style={[styles.modalSub, { color: colors.mutedFg }]}>
                {[
                  outfit.date ? normalizeDateString(outfit.date) : null,
                  outfit.location || null,
                  formatTimeToWear(outfit.time_to_wear, t) || null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            {onOpen3D && hasVisualItems && (
              <TouchableOpacity
                onPress={() => onOpen3D(outfit)}
                activeOpacity={0.85}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  backgroundColor: '#111315',
                  paddingHorizontal: 11,
                  paddingVertical: 7,
                  borderRadius: 999,
                }}
              accessibilityRole="button" >
                <Lucide.Sparkles size={13} color="#38BDF8" />
                <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                  {t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close" >
              <Lucide.X size={20} color={colors.foreground} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24, gap: 16 }}>
            {/* Dual Split View when outfit mixes Outerwear + Base Top/Dress (matches Web OutfitCanvas) */}
            {hasOuterwear && hasBaseLayer ? (
              <View style={styles.splitCanvasRow}>
                <SuitcaseOutfitCanvas
                  items={pieces}
                  closetItems={closetItems}
                  width={splitCanvasWidth}
                  hideInner
                />
                <SuitcaseOutfitCanvas
                  items={pieces}
                  closetItems={closetItems}
                  width={splitCanvasWidth}
                  hideOuterwear
                />
              </View>
            ) : (
              <View style={{ alignItems: 'center' }}>
                <SuitcaseOutfitCanvas
                  items={pieces}
                  closetItems={closetItems}
                  width={singleCanvasWidth}
                />
              </View>
            )}

            {/* Outfit Pieces Breakdown */}
            <View>
              <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
                {t('suitcase.outfitPieces', { defaultValue: 'Outfit Pieces' })}
              </Text>
              <View style={{ gap: 8, marginTop: 8 }}>
                {pieces.map((p, idx) => {
                  const closetMatch = findClosetMatch(p, closetItems);
                  const thumb = resolveSuitcaseItemImage(closetMatch);
                  const isMissing = p.status === 'missing';
                  const pieceTitle = isMissing
                    ? `${t('suitcase.missingItemPrefix', { defaultValue: 'Missing item:' })} ${
                        p.name || p.title || labelForRole(p.role || 'other', t)
                      }`
                    : p.name || p.title || closetMatch?.title || labelForRole(p.role || 'other', t);

                  return (
                    <TouchableOpacity
                      key={idx}
                      disabled={!closetMatch?.id}
                      onPress={() => {
                        if (closetMatch?.id) {
                          onClose();
                          onNavigateToItem(String(closetMatch.id));
                        }
                      }}
                      activeOpacity={0.75}
                      style={[
                        styles.pieceCard,
                        {
                          backgroundColor: colors.cardOffWhite,
                          borderColor: colors.border,
                          flexDirection: isRtl ? 'row-reverse' : 'row',
                        },
                      ]}
                    accessibilityRole="button" >
                      <View
                        style={[
                          styles.pieceThumb,
                          { backgroundColor: '#FFF', borderColor: colors.border },
                        ]}
                      >
                        {thumb ? (
                          <Image source={{ uri: thumb }} style={styles.fullImg} contentFit="contain" />
                        ) : (
                          <Lucide.ShoppingBag size={18} color={colors.mutedFg} />
                        )}
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={[styles.rowGap, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                          <Text style={[styles.roleLabel, { color: colors.mutedFg }]}>
                            {labelForRole(p.role, t).toUpperCase()}
                          </Text>
                          {p.status && (
                            <View
                              style={[
                                styles.badgeChip,
                                {
                                  backgroundColor:
                                    p.status === 'closet' ? '#DCFCE7' : '#FEE2E2',
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.badgeChipText,
                                  { color: p.status === 'closet' ? '#166534' : '#991B1B' },
                                ]}
                              >
                                {p.status === 'closet'
                                  ? t('suitcase.inClosetBadge', { defaultValue: 'In Closet' })
                                  : t('suitcase.missingBadge', { defaultValue: 'Missing' })}
                              </Text>
                            </View>
                          )}
                        </View>
                        <Text
                          style={[
                            styles.pieceTitle,
                            {
                              color: closetMatch ? colors.primary : colors.foreground,
                              textAlign: isRtl ? 'right' : 'left',
                            },
                          ]}
                        >
                          {pieceTitle}
                        </Text>
                      </View>
                      {onSwapPiece && (
                        <TouchableOpacity
                          onPress={(e) => {
                            e.stopPropagation?.();
                            onSwapPiece(outfit, idx, p);
                          }}
                          activeOpacity={0.75}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            paddingHorizontal: 9,
                            paddingVertical: 5,
                            borderRadius: 999,
                            borderWidth: 1,
                            borderColor: `${colors.primary}40`,
                            backgroundColor: `${colors.primary}10`,
                          }}
                        accessibilityRole="button" >
                          <Lucide.ArrowLeftRight size={12} color={colors.primary} />
                          <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>
                            {t('suitcase.swapItem', { defaultValue: 'Swap' })}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {closetMatch?.id && <Lucide.ChevronRight size={16} color={colors.mutedFg} />}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Stylist Notes */}
            {outfit.reasoning ? (
              <View
                style={[
                  styles.notesBox,
                  { backgroundColor: colors.secondary, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.notesHeading, { color: colors.foreground }]}>
                  {t('suitcase.stylistNotes', { defaultValue: 'Stylist Notes' })}
                </Text>
                <Text style={[styles.notesBody, { color: colors.mutedFg }]}>
                  {outfit.reasoning}
                </Text>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. SimulateLocationModal
// ─────────────────────────────────────────────────────────────────────────────
interface SimulateLocationModalProps {
  visible: boolean;
  onClose: () => void;
  simLocation: string;
  setSimLocation: (val: string) => void;
  simulating: boolean;
  onSimulate: () => void;
}

export function SimulateLocationModal({
  visible,
  onClose,
  simLocation,
  setSimLocation,
  simulating,
  onSimulate,
}: SimulateLocationModalProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.centerBackdrop}>
        <View style={[styles.dialogBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.modalHeaderRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground, flex: 1 }]}>
              {t('suitcase.gpsSimulatorHeader', {
                defaultValue: 'Simulate entering danger zone or holy place',
              })}
            </Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close" >
              <Lucide.X size={18} color={colors.foreground} />
            </TouchableOpacity>
          </View>
          <Text style={[styles.modalSub, { color: colors.mutedFg, marginBottom: 12 }]}>
            {t('suitcase.gpsSimulatorDesc', {
              defaultValue:
                'Simulate your GPS coordinates entering a specific location to test instant safety push alerts (e.g. "Islamic Republic of Iran" or "Vatican City").',
            })}
          </Text>
          <TextInput
            style={[
              styles.dialogInput,
              {
                backgroundColor: colors.secondary,
                borderColor: colors.border,
                color: colors.foreground,
                textAlign: isRtl ? 'right' : 'left',
              },
            ]}
            placeholder={t('suitcase.gpsPlaceholder', {
              defaultValue: "e.g. Islamic Republic of Iran, St. Peter's Basilica",
            })}
            placeholderTextColor={colors.mutedFg}
            value={simLocation}
            onChangeText={setSimLocation}
          accessibilityLabel={t('suitcase.gpsPlaceholder', {
              defaultValue: "e.g. Islamic Republic of Iran, St. Peter's Basilica",
            })} />
          <View style={[styles.dialogFooter, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.dialogGhostBtn, { borderColor: colors.border }]}
            accessibilityRole="button" >
              <Text style={[styles.dialogGhostBtnText, { color: colors.foreground }]}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={onSimulate}
              disabled={simulating || !simLocation.trim()}
              style={[
                styles.dialogPrimaryBtn,
                {
                  backgroundColor: colors.primary,
                  opacity: simulating || !simLocation.trim() ? 0.5 : 1,
                },
              ]}
            accessibilityRole="button" >
              {simulating ? (
                <ActivityIndicator size="small" color="#FFF" />
              ) : (
                <Text style={styles.dialogPrimaryBtnText}>
                  {t('suitcase.simulateLocation', { defaultValue: 'Simulate Location Entry' })}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. ArchiveDetailModal
// ─────────────────────────────────────────────────────────────────────────────
interface ArchiveDetailModalProps {
  visible?: boolean;
  archive: SuitcaseArchive | null;
  onClose: () => void;
  closetItems: any[];
  onOpen3D?: (outfit: SuitcaseOutfit) => void;
}

export function ArchiveDetailModal({
  visible,
  archive,
  onClose,
  closetItems,
  onOpen3D,
}: ArchiveDetailModalProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());

  const archiveMissingItems = useMemo(
    () => (archive ? extractMissingItems(archive) : []),
    [archive]
  );

  const isModalVisible = visible ?? !!archive;
  if (!archive || !isModalVisible) return null;

  const dep = normalizeDateString(archive.departure_time);
  const ret = normalizeDateString(archive.return_time);

  return (
    <Modal visible={isModalVisible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.modalHeaderRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>
                {t('suitcase.archiveDetailsHeader', {
                  destination: archive.destination || archive.destinations || '',
                  defaultValue: 'Archive details: {{destination}}',
                })}
              </Text>
              <Text style={[styles.modalSub, { color: colors.mutedFg }]}>
                {t('suitcase.tripDates', {
                  dep,
                  ret,
                  defaultValue: 'Trip dates: {{dep}} to {{ret}}',
                })}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close" >
              <Lucide.X size={20} color={colors.foreground} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24, gap: 14 }}>
            {/* Trip Details */}
            <View
              style={[
                styles.archiveBox,
                { backgroundColor: colors.secondary, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
                {t('suitcase.tripDetailsHeader', { defaultValue: 'Trip Details' })}
              </Text>
              <Text style={[styles.notesBody, { color: colors.mutedFg, marginTop: 4 }]}>
                {t('suitcase.purposeDisplay', { defaultValue: 'Purpose' })}:{' '}
                {t(`suitcase.purpose_${archive.purpose}`, {
                  defaultValue: archive.purpose || '',
                })}
                {archive.preferred_style
                  ? ` · ${t('suitcase.preferredStyleLabel', { defaultValue: 'Preferred Style' })}: ${archive.preferred_style}`
                  : ''}
              </Text>
              {archive.notes ? (
                <Text style={[styles.notesBody, { color: colors.mutedFg, marginTop: 4 }]}>
                  {t('suitcase.archiveNotesLabel', {
                    notes: archive.notes,
                    defaultValue: 'Notes: {{notes}}',
                  })}
                </Text>
              ) : null}
            </View>

            {/* Saved Outfits */}
            {Array.isArray(archive.outfits) && archive.outfits.length > 0 && (
              <View>
                <Text style={[styles.sectionHeading, { color: colors.foreground, marginBottom: 8 }]}>
                  {t('suitcase.savedOutfitsHeader', { defaultValue: 'Saved Outfits' })} (
                  {archive.outfits.length})
                </Text>
                <View style={{ gap: 10 }}>
                  {archive.outfits.map((outfit, idx) => {
                    const pieces = outfit.items || outfit.garments || [];
                    return (
                      <View
                        key={idx}
                        style={[
                          styles.archiveOutfitCard,
                          { backgroundColor: colors.cardOffWhite, borderColor: colors.border },
                        ]}
                      >
                        <View style={{ flexDirection: isRtl ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <Text style={[styles.pieceTitle, { color: colors.primary, flex: 1 }]} numberOfLines={1}>
                            {buildOutfitDisplayTitle(outfit, idx, t)}
                          </Text>
                          {onOpen3D &&
                            pieces.some((p) => {
                              const m = findClosetMatch(p, closetItems);
                              return Boolean(resolveSuitcaseItemImage(m) || resolveSuitcaseItemImage(p));
                            }) && (
                              <TouchableOpacity
                                onPress={() => onOpen3D(outfit)}
                                activeOpacity={0.8}
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 4,
                                  backgroundColor: '#111315',
                                  paddingHorizontal: 9,
                                  paddingVertical: 4,
                                  borderRadius: 999,
                                }}
                              accessibilityRole="button" >
                                <Lucide.Sparkles size={11} color="#38BDF8" />
                                <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '700' }}>
                                  {t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
                                </Text>
                              </TouchableOpacity>
                            )}
                        </View>
                        <Text style={[styles.closetPickMeta, { color: colors.mutedFg, marginBottom: 8 }]}>
                          {outfit.date ? `${normalizeDateString(outfit.date)} · ` : ''}
                          {outfit.location ? `${outfit.location} · ` : ''}
                          {formatTimeToWear(outfit.time_to_wear, t)}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                          <SuitcaseOutfitCanvas
                            items={pieces}
                            closetItems={closetItems}
                            width={96}
                          />
                          <View style={{ flex: 1, gap: 4 }}>
                            {pieces.map((p, pidx) => (
                              <View key={pidx} style={styles.archivePieceLine}>
                                <View
                                  style={[
                                    styles.miniBadge,
                                    {
                                      backgroundColor:
                                        p.status === 'missing' ? '#FEE2E2' : '#DCFCE7',
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.miniBadgeText,
                                      { color: p.status === 'missing' ? '#991B1B' : '#166534' },
                                    ]}
                                  >
                                    {p.status === 'missing'
                                      ? t('suitcase.missingBadge', { defaultValue: 'Missing' })
                                      : t('suitcase.inClosetBadge', { defaultValue: 'In Closet' })}
                                  </Text>
                                </View>
                                <Text style={[styles.notesBody, { color: colors.foreground, flex: 1 }]} numberOfLines={2}>
                                  {p.name || p.title || labelForRole(p.role || 'other', t)}
                                </Text>
                              </View>
                            ))}
                          </View>
                        </View>
                        {outfit.reasoning ? (
                          <Text style={[styles.closetPickMeta, { color: colors.mutedFg, marginTop: 8 }]}>
                            {outfit.reasoning}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Missing Items (Gaps) */}
            {archiveMissingItems.length > 0 && (
              <View>
                <Text style={[styles.sectionHeading, { color: '#DC2626', marginBottom: 8 }]}>
                  {t('suitcase.archiveMissingItemsHeader', { defaultValue: 'Trip Missing Items' })} (
                  {archiveMissingItems.length})
                </Text>
                <View style={{ gap: 8 }}>
                  {archiveMissingItems.map((m, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.missingRowCard,
                        { backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
                      ]}
                    >
                      <View style={[styles.miniBadge, { backgroundColor: '#DC2626' }]}>
                        <Text style={[styles.miniBadgeText, { color: '#FFF' }]}>
                          {labelForRole(m.role, t)}
                        </Text>
                      </View>
                      <Text style={[styles.pieceTitle, { color: '#991B1B', marginTop: 4 }]}>
                        {formatMissingItemDescription(m.description, t, m.role)}
                      </Text>
                      {m.reason_needed ? (
                        <Text style={[styles.closetPickMeta, { color: '#B91C1C' }]}>
                          {formatReasonNeeded(m.reason_needed, t)}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* Archived Checklist */}
            {Array.isArray(archive.packing_list) && archive.packing_list.length > 0 && (
              <View>
                <Text style={[styles.sectionHeading, { color: colors.foreground, marginBottom: 8 }]}>
                  {t('suitcase.archivedChecklistHeader', { defaultValue: 'Archived Packing Checklist' })} (
                  {archive.packing_list.length})
                </Text>
                <View style={styles.archiveChecklistWrap}>
                  {archive.packing_list.map((p, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.archiveChip,
                        {
                          backgroundColor: colors.secondary,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Text style={[styles.archiveChipText, { color: colors.foreground }]} numberOfLines={1}>
                        {p.title || p.name || labelForCategory(p.category || 'other', t)}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            <TouchableOpacity
              onPress={onClose}
              style={[styles.dialogPrimaryBtn, { backgroundColor: colors.primary, marginTop: 6 }]}
            accessibilityRole="button" >
              <Text style={styles.dialogPrimaryBtnText}>
                {t('suitcase.close', { defaultValue: 'Close' })}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  centerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalSheet: {
    maxHeight: '90%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    padding: 18,
  },
  dialogBox: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
  },
  modalHeaderRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 17,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  modalSub: {
    fontSize: 12,
    fontFamily: fonts.body,
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 999,
  },
  searchWrap: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 42,
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.body,
  },
  filterPillsRow: {
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 4,
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    height: 32,
    justifyContent: 'center',
  },
  filterPillText: {
    fontSize: 12,
    fontFamily: fonts.bodyMedium,
    fontWeight: '600',
  },
  emptyBox: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
    fontFamily: fonts.body,
  },
  closetPickRow: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    alignItems: 'center',
    gap: 10,
  },
  closetPickThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fullImg: {
    width: '100%',
    height: '100%',
  },
  closetPickTitle: {
    fontSize: 13,
    fontFamily: fonts.bodyMedium,
    fontWeight: '600',
  },
  closetPickMeta: {
    fontSize: 11,
    fontFamily: fonts.body,
    marginTop: 2,
  },
  badgeChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  badgeChipText: {
    fontSize: 10,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  splitCanvasRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
  },
  sectionHeading: {
    fontSize: 14,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  pieceCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    alignItems: 'center',
    gap: 10,
  },
  pieceThumb: {
    width: 46,
    height: 46,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  rowGap: {
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  roleLabel: {
    fontSize: 10,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  pieceTitle: {
    fontSize: 13,
    fontFamily: fonts.bodyMedium,
    fontWeight: '600',
  },
  notesBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
  },
  notesHeading: {
    fontSize: 12,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
    marginBottom: 4,
  },
  notesBody: {
    fontSize: 12,
    fontFamily: fonts.body,
    lineHeight: 18,
  },
  dialogInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: fonts.body,
    marginBottom: 14,
  },
  dialogFooter: {
    gap: 10,
    justifyContent: 'flex-end',
  },
  dialogGhostBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogGhostBtnText: {
    fontSize: 13,
    fontFamily: fonts.bodyMedium,
    fontWeight: '600',
  },
  dialogPrimaryBtn: {
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogPrimaryBtnText: {
    fontSize: 13,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
    color: '#FFF',
  },
  archiveBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
  },
  archiveOutfitCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
  },
  archivePieceLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  miniBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  miniBadgeText: {
    fontSize: 9,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  missingRowCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
  },
  archiveChecklistWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  archiveChip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: '48%',
  },
  archiveChipText: {
    fontSize: 11,
    fontFamily: fonts.bodyMedium,
    fontWeight: '600',
  },
});
