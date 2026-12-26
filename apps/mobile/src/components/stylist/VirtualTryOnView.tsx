/**
 * apps/mobile/src/components/stylist/VirtualTryOnView.tsx
 *
 * Full-featured Virtual Fitting Room with live garment layering on SVG Avatar,
 * Outfit Header (Back, Share, Delete), Editable Name, Harmonious Palette card,
 * and Pieces / Metrics segmented tabs.
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Share,
  TextInput,
  Modal,
  FlatList,
  I18nManager,
} from 'react-native';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import {
  addGarmentToDraft,
  buildDailyProposalUpdatePayload,
  expandGroupSetPieces,
  isMidLayerGarment,
  removeGarmentsFromDraft,
  replaceOutfitPiece,
  resolveEffectiveCategoryKey,
  resolveGarmentSlot,
} from '@dressapp/api-client';
import { evaluateMobileOutfit } from '@mobile/hooks/useOutfitEvaluation';
import { fonts, fontSizes, spacing, radii, shadows } from '@mobile/theme/tokens';
import { FittedAvatarStage } from '@mobile/components/stylist/FittedAvatarStage';
import { HarmonyBadge } from '@mobile/components/stylist/HarmonyBadge';
import { DressingRoom3DModal } from '@mobile/components/stylist/DressingRoom3DModal';
import { OutfitAestheticNotice } from '@mobile/components/stylist/OutfitAestheticNotice';
import { api } from '@mobile/lib/api';
import { useClosetStore, closetStore } from '@mobile/lib/stores/closetStore';
import { useUserStore, outfitStore, dailySuggestionsStore } from '@mobile/lib/stores';
import { resolveImageUrl, getItemImageUrl } from '@mobile/lib/imageUtils';
import { labelForRole } from '@mobile/lib/taxonomy';

export interface TryOnItem {
  id: string;
  closet_item_id?: string;
  name?: string;
  role?: string;
  category?: string;
  sub_category?: string;
  color?: string;
  image_url?: string;
  thumbnail_data_url?: string;
  group_id?: string | null;
  group_name?: string | null;
  is_group_set?: boolean;
  group_piece_count?: number;
  _expandedFromGroup?: boolean;
}

interface VirtualTryOnViewProps {
  activeOutfit?: TryOnItem[];
  outfitData?: any;
  onBack?: () => void;
  onOpenAvatarSettings?: () => void;
  onDeleteSuccess?: () => void;
  onEditInPlanner?: (
    outfit: any,
    targetDateStr: string,
    swapTargets?: Array<{ slotType: string; closetItemId?: string; index: number }>,
    overrides?: { name?: string; description?: string }
  ) => void;
}

const resolveSlot = resolveGarmentSlot;

function extractColorFromGarment(g: any, closetItem?: any): string {
  // 1. Direct color on closetItem
  if (typeof closetItem?.color === 'string' && closetItem.color.trim()) return closetItem.color.trim();

  // 2. Colors array on closetItem
  if (Array.isArray(closetItem?.colors) && closetItem.colors.length > 0) {
    const first = closetItem.colors[0];
    const cName = typeof first === 'string' ? first : first?.name;
    if (cName && cName.trim()) return cName.trim();
  }

  // 3. Direct color on garment
  if (typeof g?.color === 'string' && g.color.trim() && g.color.toLowerCase() !== 'black') return g.color.trim();

  // 4. Colors array on garment
  if (Array.isArray(g?.colors) && g.colors.length > 0) {
    const first = g.colors[0];
    const cName = typeof first === 'string' ? first : first?.name;
    if (cName && cName.trim()) return cName.trim();
  }

  // 5. Inferred from title/name/caption
  const text = `${g?.name || ''} ${g?.title || ''} ${closetItem?.name || ''} ${closetItem?.title || ''} ${closetItem?.caption || ''} ${closetItem?.description || ''}`.toLowerCase();
  if (text.includes('khaki') || text.includes('chaki')) return 'Khaki';
  if (text.includes('navy blue') || text.includes('navy')) return 'Navy';
  if (text.includes('olive green') || text.includes('olive')) return 'Olive';
  if (text.includes('dark green') || text.includes('forest green')) return 'Dark Green';
  if (text.includes('light blue') || text.includes('sky blue')) return 'Light Blue';
  if (text.includes('denim')) return 'Denim';
  if (text.includes('blue')) return 'Blue';
  if (text.includes('green')) return 'Green';
  if (text.includes('red') || text.includes('crimson') || text.includes('maroon')) return 'Red';
  if (text.includes('white') || text.includes('off-white') || text.includes('cream')) return 'White';
  if (text.includes('charcoal')) return 'Charcoal';
  if (text.includes('grey') || text.includes('gray')) return 'Grey';
  if (text.includes('brown') || text.includes('tan')) return 'Brown';
  if (text.includes('beige')) return 'Beige';
  if (text.includes('yellow') || text.includes('mustard')) return 'Yellow';
  if (text.includes('orange') || text.includes('rust')) return 'Orange';
  if (text.includes('pink') || text.includes('rose')) return 'Pink';
  if (text.includes('purple') || text.includes('violet')) return 'Purple';
  if (text.includes('black')) return 'Black';

  if (typeof g?.color === 'string' && g.color.trim()) return g.color.trim();

  return 'Neutral';
}

function extractSubcategoryName(g: any, closetItem?: any, t?: any): string {
  const sub = closetItem?.sub_category || closetItem?.subcategory || g?.sub_category || g?.subcategory || closetItem?.item_type;
  if (sub && typeof sub === 'string' && sub.trim()) {
    return sub.trim();
  }

  const name = closetItem?.name || closetItem?.title || g?.name || g?.title;
  if (name && typeof name === 'string' && name.trim() && !name.toLowerCase().includes('garment')) {
    return name.trim();
  }

  const role = closetItem?.category || g?.role || g?.category || 'Garment';
  return role;
}

export function VirtualTryOnView({
  activeOutfit = [],
  outfitData,
  onBack,
  onOpenAvatarSettings,
  onDeleteSuccess,
  onEditInPlanner,
}: VirtualTryOnViewProps) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const navigation = useNavigation<any>();
  const isRtl = I18nManager.isRTL;

  const isDailyProposal = Boolean(outfitData?.isDailyProposal || outfitData?.proposal_raw);
  const [currentName, setCurrentName] = useState<string>(
    outfitData?.name || outfitData?.title || (outfitData?.created_at ? new Date(outfitData.created_at).toLocaleDateString() : 'Look')
  );
  const [currentDescription, setCurrentDescription] = useState<string>(
    outfitData?.description || outfitData?.why || ''
  );
  const [isEditingOutfit, setIsEditingOutfit] = useState(false);
  const [editNameInput, setEditNameInput] = useState('');
  const [editDescInput, setEditDescInput] = useState('');
  const [selectedSwapKeys, setSelectedSwapKeys] = useState<string[]>([]);
  const [savingEdits, setSavingEdits] = useState(false);

  const [subTab, setSubTab] = useState<'pieces' | 'metrics'>('pieces');
  const [show3DModal, setShow3DModal] = useState(false);
  const [stageRedrawTick, setStageRedrawTick] = useState(0);

  useEffect(() => {
    setCurrentName(
      outfitData?.name || outfitData?.title || (outfitData?.created_at ? new Date(outfitData.created_at).toLocaleDateString() : 'Look')
    );
    setCurrentDescription(outfitData?.description || outfitData?.why || '');
    setIsEditingOutfit(false);
    setSelectedSwapKeys([]);
  }, [outfitData?.id, outfitData?.name, outfitData?.title, outfitData?.description]);

  const [avatarParams, setAvatarParams] = useState<any>({
    skinTone: '#E0AC69',
    height: 170,
    chest: 90,
    waist: 72,
    hip: 96,
    shoulders: 40,
    armLength: 60,
    inseam: 78,
  });

  const [visibleLayers, setVisibleLayers] = useState<Record<string, boolean>>({
    headwear: true,
    glasses: true,
    top: true,
    mid_layer: true,
    bottom: true,
    shoes: true,
    outerwear: true,
    dress: true,
    belt: true,
    accessory: true,
    bag: true,
  });

  useEffect(() => {
    (async () => {
      try {
        const res = await api.getAvatarParams().catch(() => null);
        if (res) {
          setAvatarParams((prev: any) => ({ ...prev, ...res }));
        }
      } catch {
        // Keep defaults
      }
    })();
  }, []);

  const { items: closetItems } = useClosetStore();
  const { user } = useUserStore();

  const bodyPhotoUrl = user?.body_photo_url || avatarParams?.body_photo_url || null;
  const resolvedBodyPhoto = resolveImageUrl(bodyPhotoUrl);

  const [avatarMode, setAvatarMode] = useState<'photo' | 'mannequin'>(
    user?.body_photo_url || avatarParams?.body_photo_url ? 'photo' : 'mannequin'
  );

  useEffect(() => {
    if (user?.body_photo_url || avatarParams?.body_photo_url) {
      setAvatarMode('photo');
    }
  }, [user?.body_photo_url, avatarParams?.body_photo_url]);

  const garmentList = useMemo<TryOnItem[]>(() => {
    const raw = activeOutfit.length > 0
      ? activeOutfit
      : (outfitData?.garments || outfitData?.items || []);

    const allStoreItems = closetItems && closetItems.length > 0 ? closetItems : (closetStore.getSnapshot().items || []);

    if (raw.length === 0) {
      return [
        { id: '1', role: 'Top', name: 'Graphic T-Shirt', category: 'Top', sub_category: 'T-Shirt', color: 'Dark Green' },
        { id: '2', role: 'Bottom', name: 'Cargo Shorts', category: 'Bottom', sub_category: 'Cargo Shorts', color: 'Khaki' },
        { id: '3', role: 'Footwear', name: 'Classic Sneakers', category: 'Footwear', sub_category: 'Sneakers', color: 'White' },
      ];
    }

    const expandedRaw = expandGroupSetPieces(raw, allStoreItems);

    return expandedRaw.map((g: any, idx: number) => {
      const targetId = g.closet_item_id || g.id;
      const closetItem = allStoreItems.find(
        (it: any) => it && (
          it.id === targetId ||
          it._id === targetId ||
          (g.closet_item_id && (it.id === g.closet_item_id || it._id === g.closet_item_id)) ||
          (g.id && (it.id === g.id || it._id === g.id))
        )
      );

      const color = extractColorFromGarment(g, closetItem);
      const subCategory = extractSubcategoryName(g, closetItem, t);
      const cAny = closetItem as any;
      const rawImageUrl =
        (closetItem && getItemImageUrl(closetItem)) ||
        cAny?.reconstructed_image_url ||
        cAny?.reconstruct_image_url ||
        closetItem?.clean_image_url ||
        g.clean_image_url ||
        cAny?.cutout_url ||
        closetItem?.thumbnail_data_url ||
        g.thumbnail_data_url ||
        cAny?.image_data_url ||
        g.image_data_url ||
        cAny?.segmented_image_url ||
        g.segmented_image_url ||
        closetItem?.image_url ||
        g.image_url ||
        cAny?.original_image_url;

      const imageUrl = resolveImageUrl(rawImageUrl);
      const resolvedRole = g.role === 'mid_layer' ? 'mid_layer' : (g.role || closetItem?.category || g.category || 'Top');

      return {
        id: targetId || `item_${idx}`,
        closet_item_id: closetItem?.id || targetId,
        name: subCategory,
        sub_category: subCategory,
        role: resolvedRole,
        category: closetItem?.category || g.category || g.role || 'Top',
        color,
        image_url: imageUrl,
        group_id: g.group_id || closetItem?.group_id || null,
        group_name: g.group_name || closetItem?.group_name || null,
        is_group_set: Boolean(g.is_group_set || closetItem?.is_group_set),
        group_piece_count: g.group_piece_count,
        _expandedFromGroup: Boolean(g._expandedFromGroup),
        _isDeletedGhost: Boolean(allStoreItems.length > 0 && targetId && !closetItem && !imageUrl),
      };
    }).filter((it: any) => !it._isDeletedGhost) as TryOnItem[];
  }, [activeOutfit, outfitData, closetItems, t]);

  const [localGarments, setLocalGarments] = useState<TryOnItem[] | null>(null);
  const [editDraftGarments, setEditDraftGarments] = useState<TryOnItem[] | null>(null);
  const [addItemModalOpen, setAddItemModalOpen] = useState(false);
  const [addItemLayerFilter, setAddItemLayerFilter] = useState<string>('all');
  const [addItemSearchQuery, setAddItemSearchQuery] = useState('');
  const [evaluatedAesthetics, setEvaluatedAesthetics] = useState<any>(null);

  useEffect(() => {
    setLocalGarments(null);
    setEditDraftGarments(null);
    setAddItemModalOpen(false);
    setEvaluatedAesthetics(outfitData?.aesthetic_evaluation || null);
  }, [outfitData?.id]);

  const effectiveGarmentList = (isEditingOutfit && editDraftGarments)
    ? editDraftGarments
    : (localGarments || garmentList);

  useEffect(() => {
    if (!effectiveGarmentList || effectiveGarmentList.length < 2) return;
    const baseEval = outfitData?.aesthetic_evaluation;
    const hasExistingReps =
      baseEval?.suggested_replacements &&
      Object.values(baseEval.suggested_replacements).some((arr: any) => Array.isArray(arr) && arr.length > 0);
    if (!localGarments && baseEval && (!Array.isArray(baseEval.issues) || baseEval.issues.length === 0 || hasExistingReps)) {
      return;
    }
    let cancelled = false;
    evaluateMobileOutfit(effectiveGarmentList, {
      closetItems,
      occasion: outfitData?.occasion || outfitData?.prompt || 'daily',
      weather: outfitData?.weather || null,
      location: outfitData?.location || outfitData?.usage?.location || null,
      eventName: outfitData?.event_name || outfitData?.usage?.event_name || null,
      includeReplacements: true,
    })
      .then((res: any) => {
        if (!cancelled && res) setEvaluatedAesthetics(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [effectiveGarmentList, localGarments, closetItems, outfitData]);

  const handleTryOnReplaceItem = async (targetRole: string, rep: any, issue?: any) => {
    const repId = String(rep?.closet_item_id || rep?.id || '').trim();
    if (!repId) return;
    const fullItem: any = closetItems.find((c: any) => c && (String(c.id) === repId || String(c._id) === repId));
    const { nextGarments } = replaceOutfitPiece(effectiveGarmentList, targetRole, rep, {
      issue,
      closetItems,
      bestImage: (it: any) => (it ? getItemImageUrl(it) : '') || '',
      resolveUrl: resolveImageUrl,
    });
    const nextList: TryOnItem[] = nextGarments.map((g: any) => {
      if (String(g.closet_item_id || g.id) !== repId) return g;
      return {
        ...g,
        name: g.title || fullItem?.title || fullItem?.name || rep?.name || targetRole,
        sub_category: fullItem?.sub_category || fullItem?.title || rep?.name,
        category: fullItem?.category || g.role,
        color: extractColorFromGarment(rep, fullItem),
        image_url: resolveImageUrl((fullItem && getItemImageUrl(fullItem)) || rep?.image_url),
      };
    });
    setLocalGarments(nextList);
    if (outfitData?.id) {
      try {
        const updated = await api.updateSavedOutfit(outfitData.id, {
          garments: nextList.map((g) => ({
            closet_item_id: g.closet_item_id || g.id,
            role: g.role,
            title: g.name,
            image_url: g.image_url,
          })),
        });
        if (updated) {
          outfitStore.upsert(updated);
          if (updated.aesthetic_evaluation) setEvaluatedAesthetics(updated.aesthetic_evaluation);
        }
      } catch {
        // Optimistic preview remains visible
      }
    }
  };

  const garmentsMap = useMemo(() => {
    const map: Record<string, TryOnItem> = {};
    effectiveGarmentList.forEach((g: TryOnItem) => {
      const targetId = g.closet_item_id || g.id;
      const closetItem: any = closetItems.find(
        (it: any) => it && (it.id === targetId || it._id === targetId || String(it.id) === String(targetId))
      );
      const slot = g.role === 'mid_layer' ? 'mid_layer' : resolveSlot(g.role, g.category, g.name, closetItem);
      // Avoid overwriting outerwear when a second mid-layer piece (e.g. vest inside a 3-piece suit) shares the slot
      if (slot === 'outerwear' && map.outerwear) {
        map.mid_layer = isMidLayerGarment(closetItem || g) ? g : map.outerwear;
        if (isMidLayerGarment(closetItem || g)) return;
      }
      map[slot] = g;
    });
    return map;
  }, [effectiveGarmentList, closetItems]);

  const paletteColors = useMemo(() => {
    return effectiveGarmentList.map((g: TryOnItem) => ({
      name: g.color || 'Neutral',
    }));
  }, [effectiveGarmentList]);

  const modalOutfitItems = useMemo(() => {
    const map: Record<string, any> = {};
    Object.entries(garmentsMap).forEach(([slot, g]) => {
      const targetId = g.closet_item_id || g.id;
      const closetItem: any = closetItems.find(
        (it: any) => it && (it.id === targetId || it._id === targetId || String(it.id) === String(targetId))
      );
      const resolvedUrl = resolveImageUrl(g.image_url) || (closetItem && getItemImageUrl(closetItem));
      map[slot] = {
        ...(closetItem || {}),
        ...(g || {}),
        id: targetId,
        closet_item_id: targetId,
        url: resolvedUrl,
        image_url: resolvedUrl,
        clean_image_url: resolveImageUrl(closetItem?.clean_image_url) || resolvedUrl,
        reconstructed_image_url: resolveImageUrl(closetItem?.reconstructed_image_url),
      };
    });
    return map;
  }, [garmentsMap, closetItems]);

  const effectiveGender = user?.sex || user?.gender || avatarParams?.gender || 'female';

  const visibleModalOutfitItems = useMemo(() => {
    const filtered: Record<string, any> = {};
    Object.entries(modalOutfitItems).forEach(([slot, item]) => {
      if (visibleLayers[slot] !== false) {
        filtered[slot] = item;
      }
    });
    return filtered;
  }, [modalOutfitItems, visibleLayers]);

  const toggleLayer = (slot: string) => {
    setVisibleLayers((prev) => ({ ...prev, [slot]: !prev[slot] }));
  };

  const handleOpenItemDetail = (item: TryOnItem) => {
    const targetId = item.closet_item_id || item.id;
    if (targetId) {
      navigation.navigate('ItemDetail', { itemId: targetId });
    }
  };

  const handleShare = async () => {
    try {
      const piecesNames = effectiveGarmentList.map((g: TryOnItem) => `• ${g.name}`).join('\n');
      await Share.share({
        message: `${currentName}\n\n${t('stylist.outfitPieces', { defaultValue: 'Outfit Pieces' })}:\n${piecesNames}\n\nCurated with DressApp`,
      });
    } catch (err) {
      console.warn('Share error:', err);
    }
  };

  const handleDelete = () => {
    Alert.alert(
      t('common.delete', { defaultValue: 'Delete Outfit' }),
      t('outfits.confirmDelete', { defaultValue: 'Are you sure you want to delete this outfit look?' }),
      [
        { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' },
        {
          text: t('common.delete', { defaultValue: 'Delete' }),
          style: 'destructive',
          onPress: async () => {
            try {
              if (outfitData?.id) {
                await api.deleteSavedOutfit(outfitData.id).catch(() => null);
              }
              if (onDeleteSuccess) {
                onDeleteSuccess();
              } else if (onBack) {
                onBack();
              }
            } catch (err) {
              console.error('Failed to delete outfit:', err);
            }
          },
        },
      ]
    );
  };

  const normalizeAddLayerKey = (item: any): string => {
    const eff = resolveEffectiveCategoryKey(item);
    if (eff === 'outer_layer' || eff === 'mid_layer' || eff === 'base_layer') return eff;
    if (eff === 'full_body' || eff === 'dress') return 'full_body';
    if (eff === 'bottom') return 'bottom';
    if (eff === 'footwear' || eff === 'shoes') return 'shoes';
    return 'accessory';
  };

  const handleAddDraftItem = (closetItem: any) => {
    const { nextGarments, added } = addGarmentToDraft(effectiveGarmentList, closetItem, {
      bestImage: (it: any) => (it ? getItemImageUrl(it) : '') || '',
      resolveUrl: resolveImageUrl,
    });
    if (added) {
      setEditDraftGarments(nextGarments as TryOnItem[]);
    }
  };

  const handleRemoveSingleDraftItem = (idx: number) => {
    const { nextGarments, blockedLastItem } = removeGarmentsFromDraft(effectiveGarmentList, [idx]);
    if (blockedLastItem) {
      Alert.alert(
        t('common.notice', { defaultValue: 'Notice' }),
        t('stylist.cannotRemoveLastPiece', { defaultValue: 'An outfit must include at least one item.' })
      );
      return;
    }
    setEditDraftGarments(nextGarments as TryOnItem[]);
    setSelectedSwapKeys([]);
  };

  const handleRemoveSelectedDraftItems = () => {
    const { nextGarments, blockedLastItem } = removeGarmentsFromDraft(effectiveGarmentList, selectedSwapKeys);
    if (blockedLastItem) {
      Alert.alert(
        t('common.notice', { defaultValue: 'Notice' }),
        t('stylist.cannotRemoveLastPiece', { defaultValue: 'An outfit must include at least one item.' })
      );
      return;
    }
    setEditDraftGarments(nextGarments as TryOnItem[]);
    setSelectedSwapKeys([]);
  };

  const addItemPresentIds = useMemo(() => {
    const s = new Set<string>();
    effectiveGarmentList.forEach((g: any) => {
      const cid = String(g.closet_item_id || g.id || '').trim();
      if (cid) s.add(cid);
    });
    return s;
  }, [effectiveGarmentList]);

  const filteredAddClosetItems = useMemo(() => {
    const needle = addItemSearchQuery.trim().toLowerCase();
    return (closetItems || []).filter((item: any) => {
      if (!item) return false;
      if (addItemLayerFilter !== 'all' && normalizeAddLayerKey(item) !== addItemLayerFilter) return false;
      if (!needle) return true;
      const tagsStr = Array.isArray(item.tags) ? item.tags.join(' ') : '';
      const hay = `${item.title || ''} ${item.name || ''} ${item.brand || ''} ${item.color || ''} ${item.sub_category || ''} ${tagsStr}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [closetItems, addItemLayerFilter, addItemSearchQuery]);

  const handleSaveOutfitEdits = async () => {
    const newName = editNameInput.trim() || currentName;
    const newDesc = editDescInput.trim();
    const garmentsToSave = editDraftGarments || effectiveGarmentList;
    setSavingEdits(true);
    try {
      if (isDailyProposal) {
        const proposalId = outfitData?.proposal_raw?.id || outfitData?.id;
        if (proposalId) {
          const payload = buildDailyProposalUpdatePayload(garmentsToSave, {
            title: newName,
            description: newDesc,
          });
          await dailySuggestionsStore.update(proposalId, payload);
        }
      } else if (outfitData?.id) {
        const garmentsPayload = editDraftGarments
          ? editDraftGarments.map((g) => ({
              closet_item_id: g.closet_item_id || g.id,
              role: g.role,
              title: g.name || 'Garment',
              image_url: g.image_url,
            }))
          : undefined;
        const updated = await api.updateSavedOutfit(outfitData.id, {
          name: newName,
          description: newDesc,
          ...(garmentsPayload ? { garments: garmentsPayload } : {}),
        });
        if (updated) {
          outfitStore.upsert(updated);
          if (updated.aesthetic_evaluation) setEvaluatedAesthetics(updated.aesthetic_evaluation);
        }
      }
      if (editDraftGarments) {
        setLocalGarments(editDraftGarments);
      }
      setCurrentName(newName);
      setCurrentDescription(newDesc);
      setIsEditingOutfit(false);
      setSelectedSwapKeys([]);
      setEditDraftGarments(null);
      setAddItemModalOpen(false);
    } catch (err: any) {
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        err?.message || t('outfits.editFailed', { defaultValue: 'Failed to update outfit.' })
      );
    } finally {
      setSavingEdits(false);
    }
  };

  const toPlannerSlotType = (resolvedSlot: string, garment?: any, closetItem?: any): string => {
    if (resolvedSlot === 'shoes') return 'footwear';
    if (resolvedSlot === 'dress' || resolvedSlot === 'top') return 'top';
    if (resolvedSlot === 'outerwear') {
      const targetDoc = closetItem || garment;
      const roleLow = String(garment?.role || '').toLowerCase();
      if (roleLow === 'mid_layer' || (targetDoc && isMidLayerGarment(targetDoc, closetItems))) {
        return 'mid_layer';
      }
      return 'outerwear';
    }
    if (resolvedSlot === 'bottom') return 'bottom';
    return 'accessories';
  };

  const handleConfirmSwapSelected = () => {
    if (!onEditInPlanner || selectedSwapKeys.length === 0) return;
    const swapTargets = selectedSwapKeys
      .map((pieceKey) => {
        const idx = parseInt(pieceKey.split(':')[0], 10);
        const g = effectiveGarmentList[idx];
        if (!g) return null;
        const cid = g.closet_item_id || g.id;
        const cItem: any = closetItems.find(
          (it: any) => it && (it.id === cid || it._id === cid || String(it.id) === String(cid))
        );
        const slotType = toPlannerSlotType(resolveSlot(g.role, g.category, g.name, cItem), g, cItem);
        return {
          slotType,
          closetItemId: cid ? String(cid) : undefined,
          index: idx,
        };
      })
      .filter(Boolean) as Array<{ slotType: string; closetItemId?: string; index: number }>;

    const targetDateStr =
      outfitData?.date ||
      outfitData?.usage?.date ||
      outfitData?.proposal_raw?.date ||
      new Date().toISOString().split('T')[0];

    const payloadOutfit = {
      ...(outfitData || {}),
      name: editNameInput.trim() || currentName,
      title: editNameInput.trim() || currentName,
      description: editDescInput,
      garments: effectiveGarmentList,
      items: effectiveGarmentList,
      isDailyProposal,
    };

    setIsEditingOutfit(false);
    setSelectedSwapKeys([]);
    setEditDraftGarments(null);
    setAddItemModalOpen(false);
    onEditInPlanner(payloadOutfit, targetDateStr, swapTargets, {
      name: editNameInput.trim() || currentName,
      description: editDescInput,
    });
  };

  const formattedDate = useMemo(() => {
    const rawDate = outfitData?.created_at || outfitData?.date || outfitData?.usage?.date;
    if (!rawDate) {
      const now = new Date();
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} · ${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`;
    }
    try {
      const d = new Date(rawDate);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} · ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch {
      return String(rawDate);
    }
  }, [outfitData]);

  const styleOccasion = outfitData?.occasion || outfitData?.style || 'Casual';
  const timesWorn = outfitData?.times_worn ?? 1;
  const totalValue = (outfitData?.total_value || 0).toFixed(2);
  const overallGrade = outfitData?.matching_grade || 88;

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      {/* ── Main Fitting Card ──────────────────────────────────────────────── */}
      <View style={[styles.mainCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        
        {/* Top Actions: Back / 3D Try-On / Share / Delete */}
        <View style={[styles.topActionsRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
            onPress={onBack}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('common.back', { defaultValue: 'Back' })}
          >
            {isRtl ? (
              <Lucide.ArrowRight size={15} color={colors.foreground} />
            ) : (
              <Lucide.ArrowLeft size={15} color={colors.foreground} />
            )}
            <Text style={[styles.actionBtnText, { color: colors.foreground }]} numberOfLines={1}>
              {t('common.back', { defaultValue: 'Back' })}
            </Text>
          </TouchableOpacity>

          <View style={[styles.rightActions, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity
              style={styles.pill3DBtn}
              onPress={() => setShow3DModal(true)}
              activeOpacity={0.85}
              testID="virtual-tryon-3d-btn"
              accessibilityRole="button"
              accessibilityLabel={t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
            >
              <Lucide.Box size={14} color="#38BDF8" />
              <Text style={styles.pill3DBtnText} numberOfLines={1}>
                {t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.iconCircleBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
              onPress={handleShare}
              activeOpacity={0.8}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={t('common.share', { defaultValue: 'Share' })}
            >
              <Lucide.Share2 size={16} color={colors.foreground} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.iconCircleBtn,
                {
                  backgroundColor: isDark ? 'rgba(239,68,68,0.18)' : '#FEE2E2',
                  borderColor: isDark ? 'rgba(239,68,68,0.4)' : '#FCA5A5',
                },
              ]}
              onPress={handleDelete}
              activeOpacity={0.8}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={t('common.delete', { defaultValue: 'Delete' })}
            >
              <Lucide.Trash2 size={16} color={isDark ? '#F87171' : '#DC2626'} />
            </TouchableOpacity>
          </View>
        </View>

        {/* ── Visual Fitting Stage (Avatar + Garments Overlays) ─────────────── */}
        <View style={[styles.stageBox, { backgroundColor: isDark ? '#18181b' : '#f4f4f5' }]}>
          {/* Avatar Mode Switcher (Real Photo / Mannequin) if user has uploaded body photo */}
          {Boolean(resolvedBodyPhoto) && (
            <View style={styles.avatarModeSwitchRow}>
              <TouchableOpacity
                style={[
                  styles.avatarModeBtn,
                  avatarMode === 'photo'
                    ? { backgroundColor: colors.accent, borderColor: colors.accent }
                    : { backgroundColor: colors.secondary, borderColor: colors.border },
                ]}
                onPress={() => setAvatarMode('photo')}
                activeOpacity={0.8}
              accessibilityRole="button" >
                <Lucide.Camera size={13} color={avatarMode === 'photo' ? '#fff' : colors.mutedFg} />
                <Text
                  style={[
                    styles.avatarModeBtnText,
                    { color: avatarMode === 'photo' ? '#fff' : colors.mutedFg },
                  ]}
                >
                  {t('stylist.realPhoto', { defaultValue: t('pages.avatarPage.real_photo', { defaultValue: 'Real Photo' }) })}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.avatarModeBtn,
                  avatarMode === 'mannequin'
                    ? { backgroundColor: colors.accent, borderColor: colors.accent }
                    : { backgroundColor: colors.secondary, borderColor: colors.border },
                ]}
                onPress={() => setAvatarMode('mannequin')}
                activeOpacity={0.8}
              accessibilityRole="button" >
                <Lucide.User size={13} color={avatarMode === 'mannequin' ? '#fff' : colors.mutedFg} />
                <Text
                  style={[
                    styles.avatarModeBtnText,
                    { color: avatarMode === 'mannequin' ? '#fff' : colors.mutedFg },
                  ]}
                >
                  {t('stylist.mannequin', { defaultValue: t('pages.avatarPage.vector_mannequin', { defaultValue: 'Mannequin' }) })}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <FittedAvatarStage
            height={450}
            avatarMode={avatarMode}
            bodyPhotoUrl={resolvedBodyPhoto}
            bgColor={isDark ? '#18181b' : '#f4f4f5'}
            outfitItems={visibleModalOutfitItems}
            closetItems={closetItems}
            measurements={user?.body_measurements || user?.measurements || avatarParams}
            sex={effectiveGender}
            skinColor={avatarParams?.skinTone || avatarParams?.skinColor || user?.skin_tone || '#E0AC69'}
            hair={user?.hair || avatarParams?.hair}
            shapeParams={user?.avatar_shape_params || avatarParams?.shape_params || avatarParams || {}}
            redrawTick={stageRedrawTick}
          />
        </View>

        {/* ── Outfit Title & Unified Edit Toggle ───────────────────────────── */}
        {isEditingOutfit ? (
          <View style={[styles.inlineEditCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
            <Text style={[styles.inlineEditLabel, { color: colors.mutedFg }]}>
              {t('outfits.editName', { defaultValue: 'Outfit Name' })}
            </Text>
            <TextInput
              style={[styles.modalInput, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.card }]}
              value={editNameInput}
              onChangeText={setEditNameInput}
              placeholder={t('outfits.namePlaceholder', { defaultValue: 'Outfit name' })}
              placeholderTextColor={colors.mutedFg}
            accessibilityLabel={t('outfits.namePlaceholder', { defaultValue: 'Outfit name' })} />
            <Text style={[styles.inlineEditLabel, { color: colors.mutedFg }]}>
              {t('outfits.editDescription', { defaultValue: 'Description' })}
            </Text>
            <TextInput
              style={[styles.modalInput, styles.descInput, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.card }]}
              value={editDescInput}
              onChangeText={setEditDescInput}
              placeholder={t('outfits.editDescription', { defaultValue: 'Description' })}
              placeholderTextColor={colors.mutedFg}
              multiline
              numberOfLines={3}
            accessibilityLabel={t('outfits.editDescription', { defaultValue: 'Description' })} />
            <View style={[styles.modalBtnRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }]}
                onPress={() => {
                  setIsEditingOutfit(false);
                  setSelectedSwapKeys([]);
                  setEditDraftGarments(null);
                  setAddItemModalOpen(false);
                }}
              accessibilityRole="button" >
                <Text style={[styles.modalBtnText, { color: colors.foreground }]}>
                  {t('common.cancel', { defaultValue: 'Cancel' })}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.primary, opacity: savingEdits ? 0.7 : 1 }]}
                onPress={handleSaveOutfitEdits}
                disabled={savingEdits}
              accessibilityRole="button" >
                {savingEdits ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Text style={[styles.modalBtnText, { color: '#FFF' }]}>
                    {t('common.save', { defaultValue: 'Save' })}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <>
            <View style={[styles.titleRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <Text style={[styles.outfitNameText, { color: colors.foreground }]}>
                {currentName}
              </Text>
              <TouchableOpacity
                style={[styles.editPillBtn, { backgroundColor: colors.primary }]}
                onPress={() => {
                  setEditNameInput(currentName);
                  setEditDescInput(currentDescription);
                  setSubTab('pieces');
                  setSelectedSwapKeys([]);
                  setEditDraftGarments([...effectiveGarmentList]);
                  setIsEditingOutfit(true);
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={t('common.edit', { defaultValue: 'Edit' })}
                testID="detail-edit-outfit-btn"
              >
                <Lucide.Pencil size={13} color="#FFFFFF" />
                <Text style={styles.editPillBtnText}>
                  {t('common.edit', { defaultValue: 'Edit' })}
                </Text>
              </TouchableOpacity>
            </View>
            {Boolean(currentDescription) && (
              <Text style={[styles.descriptionText, { color: colors.mutedFg }]}>
                {currentDescription}
              </Text>
            )}
          </>
        )}

        {/* ── Harmonious Palette Banner ────────────────────────────────────── */}
        <HarmonyBadge colors={paletteColors} evaluation={evaluatedAesthetics || outfitData?.aesthetic_evaluation} />

        {/* ── Aesthetic & Layering Warning Notice ─────────────────────────── */}
        <OutfitAestheticNotice
          evaluation={evaluatedAesthetics || outfitData?.aesthetic_evaluation}
          compact={true}
          outfitItems={effectiveGarmentList}
          closetItems={closetItems}
          onReplaceItem={handleTryOnReplaceItem}
        />

        {/* ── Occasion & Date Metadata ─────────────────────────────────────── */}
        <View style={styles.metaCol}>
          <Text style={[styles.occasionLabel, { color: colors.mutedFg }]}>
            {styleOccasion}
          </Text>
          <View style={styles.dateRow}>
            <Lucide.Calendar size={14} color={colors.mutedFg} />
            <Text style={[styles.dateText, { color: colors.mutedFg }]}>
              {formattedDate}
            </Text>
          </View>
        </View>

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        {/* ── Segmented Control: Pieces vs Metrics ─────────────────────────── */}
        <View style={[styles.segmentedWrap, { backgroundColor: colors.secondary }]}>
          <TouchableOpacity
            accessibilityRole="tab"
            accessibilityState={{ selected: subTab === 'pieces' }}
            style={[styles.segmentBtn, subTab === 'pieces' && [styles.segmentBtnActive, { backgroundColor: colors.card }]]}
            onPress={() => setSubTab('pieces')}
            activeOpacity={0.8}
          >
            <Text style={[styles.segmentText, { color: subTab === 'pieces' ? colors.foreground : colors.mutedFg }]}>
              {t('outfits.piecesTab', { defaultValue: 'Pieces' })}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="tab"
            accessibilityState={{ selected: subTab === 'metrics' }}
            style={[styles.segmentBtn, subTab === 'metrics' && [styles.segmentBtnActive, { backgroundColor: colors.card }]]}
            onPress={() => setSubTab('metrics')}
            activeOpacity={0.8}
          >
            <Text style={[styles.segmentText, { color: subTab === 'metrics' ? colors.foreground : colors.mutedFg }]}>
              {t('outfits.metricsTab', { defaultValue: `Metrics=${overallGrade}%` })}
            </Text>
          </TouchableOpacity>
        </View>

        {/* ── SUBTAB 1: PIECES LIST ────────────────────────────────────────── */}
        {subTab === 'pieces' && (
          <View style={styles.piecesContainer}>
            <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
              {t('stylist.fittingLayers', { defaultValue: 'Outfit Fitting Layers' })}
            </Text>

            {isEditingOutfit && effectiveGarmentList.length > 0 && (
              <View
                style={[
                  styles.swapSelectionBar,
                  { backgroundColor: colors.secondary, borderColor: colors.border, flexDirection: isRtl ? 'row-reverse' : 'row' },
                ]}
                testID="piece-selection-action-bar"
              >
                <TouchableOpacity
                  style={[styles.addItemActionBtn, { borderColor: colors.primary, backgroundColor: colors.card }]}
                  accessibilityRole="button"
                  accessibilityLabel={t('stylist.addItemToOutfit', { defaultValue: 'Add Item' })}
                  onPress={() => {
                    setAddItemLayerFilter('all');
                    setAddItemSearchQuery('');
                    setAddItemModalOpen(true);
                  }}
                  testID="edit-add-item-btn"
                >
                  <Lucide.Plus size={14} color={colors.primary} />
                  <Text style={[styles.addItemActionBtnText, { color: colors.primary }]}>
                    {t('stylist.addItemToOutfit', { defaultValue: 'Add Item' })}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.removeConfirmBtn,
                    {
                      borderColor: selectedSwapKeys.length > 0 && selectedSwapKeys.length < effectiveGarmentList.length ? '#DC2626' : colors.border,
                      opacity: selectedSwapKeys.length > 0 && selectedSwapKeys.length < effectiveGarmentList.length ? 1 : 0.45,
                    },
                  ]}
                  disabled={selectedSwapKeys.length === 0 || selectedSwapKeys.length >= effectiveGarmentList.length}
                  accessibilityRole="button"
                  accessibilityLabel={t('stylist.removeSelectedPieces', { count: selectedSwapKeys.length, defaultValue: `Remove Selected (${selectedSwapKeys.length})` })}
                  onPress={handleRemoveSelectedDraftItems}
                  testID="confirm-remove-pieces-btn"
                >
                  <Text style={[styles.removeConfirmBtnText, { color: '#DC2626' }]}>
                    {t('stylist.removeSelectedPieces', {
                      count: selectedSwapKeys.length,
                      defaultValue: `Remove Selected (${selectedSwapKeys.length})`,
                    })}
                  </Text>
                </TouchableOpacity>
                {Boolean(onEditInPlanner) && (
                  <TouchableOpacity
                    style={[
                      styles.swapConfirmBtn,
                      {
                        backgroundColor: selectedSwapKeys.length > 0 ? colors.primary : colors.muted,
                        opacity: selectedSwapKeys.length > 0 ? 1 : 0.55,
                      },
                    ]}
                    disabled={selectedSwapKeys.length === 0}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: selectedSwapKeys.length === 0 }}
                    onPress={handleConfirmSwapSelected}
                    testID="confirm-swap-pieces-btn"
                  >
                    <Text style={styles.swapConfirmBtnText}>
                      {t('stylist.swapSelectedPieces', {
                        count: selectedSwapKeys.length,
                        defaultValue: `Swap Selected (${selectedSwapKeys.length})`,
                      })}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            <View style={styles.layersList}>
              {effectiveGarmentList.map((g: TryOnItem, idx: number) => {
                const targetId = g.closet_item_id || g.id;
                const closetItem: any = closetItems.find(
                  (it: any) => it && (it.id === targetId || it._id === targetId || String(it.id) === String(targetId))
                );
                const slot = g.role === 'mid_layer' ? 'mid_layer' : resolveSlot(g.role, g.category, g.name, closetItem);
                const isVisible = visibleLayers[slot] !== false;
                const pieceKey = `${idx}:${targetId || g.role || idx}`;
                const isSelectedForSwap = isEditingOutfit && selectedSwapKeys.includes(pieceKey);

                return (
                  <TouchableOpacity
                    key={idx}
                    activeOpacity={isEditingOutfit ? 0.75 : 1}
                    onPress={() => {
                      if (!isEditingOutfit) return;
                      setSelectedSwapKeys((prev) =>
                        prev.includes(pieceKey) ? prev.filter((k) => k !== pieceKey) : [...prev, pieceKey]
                      );
                    }}
                    style={[
                      styles.layerRow,
                      {
                        backgroundColor: isSelectedForSwap ? `${colors.primary}12` : colors.secondary,
                        borderColor: isEditingOutfit
                          ? (isSelectedForSwap ? colors.primary : colors.border)
                          : (isVisible ? colors.primary : colors.border),
                      },
                    ]}
                  accessibilityRole="button" >
                    {/* Left: Thumbnail opens ItemDetail */}
                    <TouchableOpacity
                      style={[styles.layerIconBox, { backgroundColor: colors.card }]}
                      onPress={() => {
                        if (isEditingOutfit) {
                          setSelectedSwapKeys((prev) =>
                            prev.includes(pieceKey) ? prev.filter((k) => k !== pieceKey) : [...prev, pieceKey]
                          );
                          return;
                        }
                        handleOpenItemDetail(g);
                      }}
                      activeOpacity={0.7}
                    accessibilityRole="button" accessibilityLabel="Edit layer" >
                      {g.image_url ? (
                        <Image source={{ uri: resolveImageUrl(g.image_url) }} style={styles.layerThumb} resizeMode="contain" />
                      ) : (
                        <Lucide.Shirt size={20} color={colors.mutedFg} />
                      )}
                    </TouchableOpacity>

                    {/* Middle: Title & Subcategory opens ItemDetail */}
                    <TouchableOpacity
                      style={styles.layerInfoCol}
                      onPress={() => {
                        if (isEditingOutfit) {
                          setSelectedSwapKeys((prev) =>
                            prev.includes(pieceKey) ? prev.filter((k) => k !== pieceKey) : [...prev, pieceKey]
                          );
                          return;
                        }
                        handleOpenItemDetail(g);
                      }}
                      activeOpacity={0.7}
                    accessibilityRole="button" >
                      <Text style={[styles.layerRole, { color: colors.accent }]}>
                        {labelForRole(slot, t, g).toUpperCase()}
                      </Text>
                      <Text style={[styles.layerName, { color: colors.foreground }]} numberOfLines={1}>
                        {g.name}
                      </Text>
                      {Boolean(g.is_group_set && g.group_name) && (
                        <Text style={[styles.layerRole, { color: colors.mutedFg, fontSize: 10, marginTop: 1 }]} numberOfLines={1}>
                          {g.group_name}
                        </Text>
                      )}
                    </TouchableOpacity>

                    {/* Right: Remove + Selection circle in Edit Mode OR Toggle visibility */}
                    {isEditingOutfit ? (
                      <View style={[styles.editRowActions, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                        <TouchableOpacity
                          style={[
                            styles.pieceRemoveBtn,
                            {
                              borderColor: effectiveGarmentList.length > 1 ? '#DC2626' : colors.border,
                              backgroundColor: colors.card,
                              opacity: effectiveGarmentList.length > 1 ? 1 : 0.35,
                            },
                          ]}
                          disabled={effectiveGarmentList.length <= 1}
                          onPress={() => handleRemoveSingleDraftItem(idx)}
                          accessibilityRole="button"
                          accessibilityLabel={t('stylist.removePieceAria', {
                            name: g.name || 'Garment',
                            defaultValue: `Remove ${g.name || 'item'} from outfit`,
                          })}
                          testID={`piece-remove-btn-${idx}`}
                        >
                          <Lucide.X size={13} color="#DC2626" />
                        </TouchableOpacity>
                        <View
                          style={[
                            styles.pieceSelectCircle,
                            {
                              backgroundColor: isSelectedForSwap ? colors.primary : colors.card,
                              borderColor: isSelectedForSwap ? colors.primary : colors.mutedFg,
                            },
                          ]}
                          testID={`piece-select-circle-${idx}`}
                        >
                          {isSelectedForSwap && <Lucide.Check size={12} color="#FFFFFF" strokeWidth={3} />}
                        </View>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={[styles.layerTogglePill, { backgroundColor: isVisible ? colors.primary : colors.card }]}
                        onPress={() => toggleLayer(slot)}
                        activeOpacity={0.8}
                      accessibilityRole="button" >
                        <Lucide.Eye size={13} color={isVisible ? '#FFF' : colors.mutedFg} />
                        <Text style={[styles.layerToggleText, { color: isVisible ? '#FFF' : colors.mutedFg }]}>
                          {isVisible ? t('stylist.fitted', { defaultValue: 'Fitted' }) : t('stylist.hidden', { defaultValue: 'Hidden' })}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </TouchableOpacity>
                );
              })}
              {isEditingOutfit && (
                <TouchableOpacity
                  style={[styles.addItemRowCard, { borderColor: colors.primary, backgroundColor: colors.secondary }]}
                  onPress={() => {
                    setAddItemLayerFilter('all');
                    setAddItemSearchQuery('');
                    setAddItemModalOpen(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('stylist.addItemToOutfit', { defaultValue: 'Add Item' })}
                  testID="edit-add-item-card"
                >
                  <Lucide.Plus size={16} color={colors.primary} />
                  <Text style={[styles.addItemRowText, { color: colors.primary }]}>
                    {t('stylist.addItemToOutfit', { defaultValue: 'Add Item' })}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {/* ── SUBTAB 2: METRICS BREAKDOWN ──────────────────────────────────── */}
        {subTab === 'metrics' && (
          <View style={styles.metricsContainer}>
            {/* 3-Column Summary Stats Box */}
            <View style={[styles.statsBox, { backgroundColor: colors.secondary, borderColor: colors.border, flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <View style={styles.statCol}>
                <Text style={[styles.statLabel, { color: colors.mutedFg }]}>
                  {t('outfits.style', { defaultValue: 'Style' }).toUpperCase()}
                </Text>
                <Text style={[styles.statVal, { color: colors.foreground }]}>{styleOccasion}</Text>
              </View>
              <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
              <View style={styles.statCol}>
                <Text style={[styles.statLabel, { color: colors.mutedFg }]}>
                  {t('outfits.timesWorn', { defaultValue: 'Times Worn' }).toUpperCase()}
                </Text>
                <Text style={[styles.statVal, { color: colors.foreground }]}>{timesWorn}</Text>
              </View>
              <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
              <View style={styles.statCol}>
                <Text style={[styles.statLabel, { color: colors.mutedFg }]}>
                  {t('outfits.totalValue', { defaultValue: 'Total Value' }).toUpperCase()}
                </Text>
                <Text style={[styles.statVal, { color: colors.foreground }]}>${totalValue}</Text>
              </View>
            </View>

            {/* Metric Progress Bars */}
            <View style={styles.metricBarsWrap}>
              <View style={styles.metricItem}>
                <View style={[styles.metricRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Text style={[styles.metricName, { color: colors.foreground }]}>
                    {t('stylist.colorMatching', { defaultValue: 'Color Matching' })}
                  </Text>
                  <Text style={styles.metricPct}>98%</Text>
                </View>
                <View style={[styles.barTrack, { backgroundColor: isDark ? '#27272a' : '#e4e4e7' }]}>
                  <View style={[styles.barFill, { width: '98%' }]} />
                </View>
              </View>

              <View style={styles.metricItem}>
                <View style={[styles.metricRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Text style={[styles.metricName, { color: colors.foreground }]}>
                    {t('stylist.patternMatching', { defaultValue: 'Pattern Matching' })}
                  </Text>
                  <Text style={styles.metricPct}>95%</Text>
                </View>
                <View style={[styles.barTrack, { backgroundColor: isDark ? '#27272a' : '#e4e4e7' }]}>
                  <View style={[styles.barFill, { width: '95%' }]} />
                </View>
              </View>

              <View style={styles.metricItem}>
                <View style={[styles.metricRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Text style={[styles.metricName, { color: colors.foreground }]}>
                    {t('stylist.bodyFitting', { defaultValue: 'Body Fitting' })}
                  </Text>
                  <Text style={styles.metricPct}>85%</Text>
                </View>
                <View style={[styles.barTrack, { backgroundColor: isDark ? '#27272a' : '#e4e4e7' }]}>
                  <View style={[styles.barFill, { width: '85%' }]} />
                </View>
              </View>

              <View style={styles.metricItem}>
                <View style={[styles.metricRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Text style={[styles.metricName, { color: colors.foreground }]}>
                    {t('stylist.weatherSuitability', { defaultValue: 'Weather Suitability' })}
                  </Text>
                  <Text style={styles.metricPct}>90%</Text>
                </View>
                <View style={[styles.barTrack, { backgroundColor: isDark ? '#27272a' : '#e4e4e7' }]}>
                  <View style={[styles.barFill, { width: '90%' }]} />
                </View>
              </View>

              <View style={styles.metricItem}>
                <View style={[styles.metricRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Text style={[styles.metricName, { color: colors.foreground }]}>
                    {t('stylist.occasionAlignment', { defaultValue: 'Occasion Alignment' })}
                  </Text>
                  <Text style={styles.metricPct}>92%</Text>
                </View>
                <View style={[styles.barTrack, { backgroundColor: isDark ? '#27272a' : '#e4e4e7' }]}>
                  <View style={[styles.barFill, { width: '92%' }]} />
                </View>
              </View>
            </View>
          </View>
        )}

      </View>

      <DressingRoom3DModal
        visible={show3DModal}
        onClose={() => {
          setShow3DModal(false);
          setStageRedrawTick((n) => n + 1);
        }}
        outfit={{
          ...(outfitData || {}),
          name: currentName,
          garments: effectiveGarmentList,
        }}
        outfitItems={modalOutfitItems}
        closetItems={closetItems}
        measurements={user?.body_measurements || user?.measurements || avatarParams}
        sex={effectiveGender}
        skinColor={avatarParams?.skinTone || avatarParams?.skinColor || user?.skin_tone || '#E0AC69'}
        hair={user?.hair || avatarParams?.hair}
        shapeParams={user?.avatar_shape_params || avatarParams?.shape_params || avatarParams || {}}
        occasion={outfitData?.occasion || 'daily'}
        weather={outfitData?.weather || undefined}
      />

      <Modal
        visible={addItemModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAddItemModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.addModalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.addModalHeader, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: colors.foreground }]}>
                  {t('stylist.addItemModalTitle', { defaultValue: 'Add Item to Outfit' })}
                </Text>
                <Text style={{ fontSize: fontSizes.xs, color: colors.mutedFg, fontFamily: fonts.body }}>
                  {t('stylist.addItemModalDesc', { defaultValue: 'Choose garments from your closet to add to this look.' })}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setAddItemModalOpen(false)}
                accessibilityRole="button"
                accessibilityLabel={t('common.close', { defaultValue: 'Close' })}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Lucide.X size={20} color={colors.foreground} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={[styles.modalInput, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.background }]}
              value={addItemSearchQuery}
              onChangeText={setAddItemSearchQuery}
              placeholder={t('stylist.searchClosetPlaceholder', { defaultValue: 'Search your closet...' })}
              placeholderTextColor={colors.mutedFg}
              accessibilityLabel={t('stylist.searchClosetPlaceholder', { defaultValue: 'Search your closet...' })}
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.addFilterRow}
            >
              {[
                { key: 'all', label: t('common.all', { defaultValue: 'All' }) },
                { key: 'outer_layer', label: t('taxonomy.categories.outer_layer', { defaultValue: 'Outer Layer / Shell' }) },
                { key: 'mid_layer', label: t('taxonomy.categories.mid_layer', { defaultValue: 'Mid Layer' }) },
                { key: 'base_layer', label: t('taxonomy.categories.base_layer', { defaultValue: 'Base Layer' }) },
                { key: 'full_body', label: t('taxonomy.categories.full_body', { defaultValue: 'Full Body' }) },
                { key: 'bottom', label: t('taxonomy.categories.bottom', { defaultValue: 'Bottom' }) },
                { key: 'shoes', label: t('taxonomy.categories.shoes', { defaultValue: 'Shoes' }) },
                { key: 'accessory', label: t('taxonomy.categories.accessory', { defaultValue: 'Accessories' }) },
              ].map((tab) => {
                const active = addItemLayerFilter === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => setAddItemLayerFilter(tab.key)}
                    style={[
                      styles.addFilterPill,
                      {
                        backgroundColor: active ? colors.primary : colors.secondary,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: fontSizes.xs, fontFamily: fonts.bodySemiBold, color: active ? '#FFF' : colors.foreground }}>
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <FlatList
              data={filteredAddClosetItems}
              keyExtractor={(it: any, i: number) => String(it.id || it._id || i)}
              style={{ maxHeight: 320 }}
              renderItem={({ item }: { item: any }) => {
                const cid = String(item.id || item._id || '');
                const already = addItemPresentIds.has(cid);
                const img = resolveImageUrl(getItemImageUrl(item) || item.image_url);
                const layerKey = normalizeAddLayerKey(item);
                const itemName = item.title || item.name || t('common.garment', { defaultValue: 'Garment' });
                return (
                  <TouchableOpacity
                    disabled={already}
                    accessibilityRole="button"
                    accessibilityLabel={already ? `${itemName} (${t('stylist.alreadyInOutfit', { defaultValue: 'In outfit' })})` : `${t('stylist.addItemToOutfit', { defaultValue: 'Add Item' })} ${itemName}`}
                    onPress={() => handleAddDraftItem(item)}
                    style={[
                      styles.addListRow,
                      {
                        backgroundColor: already ? colors.secondary : colors.card,
                        borderColor: already ? colors.primary : colors.border,
                        opacity: already ? 0.72 : 1,
                        flexDirection: isRtl ? 'row-reverse' : 'row',
                      },
                    ]}
                  >
                    <View style={[styles.layerIconBox, { backgroundColor: colors.secondary }]}>
                      {img ? (
                        <Image source={{ uri: img }} style={styles.layerThumb} resizeMode="contain" />
                      ) : (
                        <Lucide.Shirt size={20} color={colors.mutedFg} />
                      )}
                    </View>
                    <View style={styles.layerInfoCol}>
                      <Text style={[styles.layerRole, { color: colors.accent }]}>
                        {labelForRole(layerKey, t, item).toUpperCase()}
                      </Text>
                      <Text style={[styles.layerName, { color: colors.foreground }]} numberOfLines={1}>
                        {itemName}
                      </Text>
                    </View>
                    {already ? (
                      <View style={[styles.addRowBadge, { backgroundColor: colors.primary }]}>
                        <Lucide.Check size={12} color="#FFF" />
                        <Text style={{ fontSize: 10, color: '#FFF', fontFamily: fonts.bodyBold }}>
                          {t('stylist.alreadyInOutfit', { defaultValue: 'In outfit' })}
                        </Text>
                      </View>
                    ) : (
                      <Lucide.Plus size={18} color={colors.primary} />
                    )}
                  </TouchableOpacity>
                );
              }}
            />

            <TouchableOpacity
              style={[styles.modalBtn, { backgroundColor: colors.primary, marginTop: spacing.xs }]}
              onPress={() => setAddItemModalOpen(false)}
              accessibilityRole="button"
              accessibilityLabel={t('common.done', { defaultValue: 'Done' })}
            >
              <Text style={[styles.modalBtnText, { color: '#FFF' }]}>
                {t('common.done', { defaultValue: 'Done' })}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    padding: spacing.md,
    paddingBottom: spacing['2xl'] + 20,
    gap: spacing.md,
  },
  mainCard: {
    borderRadius: radii['2xl'],
    padding: spacing.lg,
    borderWidth: 1,
    gap: spacing.md,
    ...shadows.sm,
  },
  topActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    gap: 5,
    paddingHorizontal: spacing.sm + 4,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  actionBtnText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: spacing.xs,
  },
  pill3DBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    gap: 5,
    paddingHorizontal: spacing.sm + 4,
    borderRadius: radii.full,
    backgroundColor: '#111315',
  },
  pill3DBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  iconCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  stageBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.lg,
    borderRadius: radii['2xl'],
    marginVertical: spacing.sm,
    direction: 'ltr',
  },
  avatarModeSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
    zIndex: 40,
  },
  avatarModeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  avatarModeBtnText: {
    fontSize: 11,
    fontFamily: fonts.bodyMedium,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  outfitNameText: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes['2xl'],
    letterSpacing: -0.5,
  },
  pencilBtn: {
    padding: spacing.xs,
  },
  metaCol: {
    gap: 4,
  },
  occasionLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.sm,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
  },
  divider: {
    height: 1,
    width: '100%',
    marginVertical: spacing.xs,
  },
  segmentedWrap: {
    flexDirection: 'row',
    borderRadius: radii.full,
    padding: 3,
    maxWidth: 260,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: spacing.xs + 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.full,
  },
  segmentBtnActive: {
    ...shadows.sm,
  },
  segmentText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  piecesContainer: {
    gap: spacing.sm,
  },
  sectionHeading: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  layersList: {
    gap: spacing.sm,
  },
  layerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing.sm,
  },
  layerIconBox: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  layerThumb: {
    width: '100%',
    height: '100%',
  },
  layerInfoCol: {
    flex: 1,
    gap: 2,
  },
  layerRole: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  layerName: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.sm,
  },
  layerTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radii.full,
  },
  layerToggleText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  metricsContainer: {
    gap: spacing.md,
  },
  statsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
  },
  statCol: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  statLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  statVal: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.sm,
  },
  statDivider: {
    width: 1,
    height: 28,
  },
  metricBarsWrap: {
    gap: spacing.sm,
  },
  metricItem: {
    gap: 4,
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  metricName: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
  },
  metricPct: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
    color: '#10b981',
  },
  barTrack: {
    height: 8,
    borderRadius: radii.full,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    backgroundColor: '#10b981',
    borderRadius: radii.full,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    borderRadius: radii.xl,
    padding: spacing.lg,
    borderWidth: 1,
    gap: spacing.md,
    ...shadows.lg,
  },
  modalTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.base,
  },
  modalInput: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
  },
  modalBtnRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  modalBtn: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
  },
  modalBtnText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.sm,
  },
  editPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.full,
  },
  editPillBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  descriptionText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
    lineHeight: 20,
  },
  inlineEditCard: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.xs,
  },
  inlineEditLabel: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
    marginTop: 2,
  },
  descInput: {
    minHeight: 72,
    textAlignVertical: 'top',
  },
  swapSelectionBar: {
    borderWidth: 1,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  swapSelectionHint: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
    flexShrink: 1,
  },
  swapConfirmBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.full,
  },
  swapConfirmBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  pieceSelectCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pieceRemoveBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addItemActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  addItemActionBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  removeConfirmBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  removeConfirmBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  addItemRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  addItemRowText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  addModalCard: {
    width: '100%',
    maxHeight: '82%',
    borderRadius: radii.xl,
    padding: spacing.md,
    borderWidth: 1,
    gap: spacing.sm,
    ...shadows.lg,
  },
  addModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  addFilterRow: {
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 4,
  },
  addFilterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  addListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    marginBottom: 8,
  },
  addRowBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.full,
  },
});
