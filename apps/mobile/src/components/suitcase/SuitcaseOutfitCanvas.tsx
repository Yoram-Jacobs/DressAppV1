/**
 * apps/mobile/src/components/suitcase/SuitcaseOutfitCanvas.tsx
 *
 * Layered outfit preview over the canonical `FittedAvatarStage` (`AvatarViewer` / `AvatarViewer2D`
 * via `/embed/avatar-stage`, matching the rest of mobile and Web Suitcase).
 * Supports regular cards, full-screen try-on modal, and side-by-side split views
 * (hideOuterwear / hideInner) when outfits pair outerwear with a base top/dress.
 */

import React, { useMemo } from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import { FittedAvatarStage } from '@mobile/components/stylist/FittedAvatarStage';
import { useUserStore } from '@mobile/lib/stores';
import {
  findClosetMatch,
  resolveSuitcaseItemImage,
} from '@mobile/lib/suitcaseHelpers';
import { useTheme } from '@mobile/theme';

interface SuitcaseOutfitCanvasProps {
  items: any[];
  closetItems: any[];
  width?: number;
  hideOuterwear?: boolean;
  hideInner?: boolean;
}

type GarmentSlot =
  | 'shoes'
  | 'bottom'
  | 'dress'
  | 'top'
  | 'belt'
  | 'outerwear'
  | 'headwear'
  | 'glasses'
  | 'accessory';

export function resolveOutfitPieceSlot(piece: any, closetMatch?: any): GarmentSlot {
  const cCat = (closetMatch?.category || '').toLowerCase().trim();
  const cSub = (
    closetMatch?.sub_category ||
    closetMatch?.subcategory ||
    closetMatch?.item_type ||
    ''
  )
    .toLowerCase()
    .trim();
  const r = (piece?.role || piece?.category || '')
    .toLowerCase()
    .trim()
    .replace(/[\s_-]+/g, '_');
  const n = `${piece?.name || piece?.title || ''} ${closetMatch?.title || closetMatch?.name || ''}`
    .toLowerCase()
    .trim();

  if (
    cCat.includes('footwear') ||
    cCat.includes('shoe') ||
    cSub.includes('shoe') ||
    cSub.includes('sneaker') ||
    r.includes('shoe') ||
    r.includes('footwear') ||
    r.includes('sneaker') ||
    r.includes('boot') ||
    r.includes('sandal') ||
    n.includes('shoes') ||
    n.includes('sneakers') ||
    n.includes('boots') ||
    n.includes('sandals') ||
    n.includes('נעליים') ||
    n.includes('סניקרס') ||
    n.includes('מגפיים') ||
    n.includes('حذاء')
  ) {
    return 'shoes';
  }

  if (
    cCat.includes('headwear') ||
    cCat.includes('hat') ||
    cSub.includes('hat') ||
    cSub.includes('cap') ||
    r.includes('headwear') ||
    r.includes('hat') ||
    r.includes('cap') ||
    n.includes('hat') ||
    n.includes('cap') ||
    n.includes('beanie') ||
    n.includes('כובע') ||
    n.includes('قبعة')
  ) {
    return 'headwear';
  }

  if (
    cCat.includes('glasses') ||
    cCat.includes('eyewear') ||
    r.includes('glass') ||
    r.includes('sunglass') ||
    n.includes('sunglasses') ||
    n.includes('משקפ')
  ) {
    return 'glasses';
  }

  if (
    cCat.includes('full body') ||
    cCat.includes('full_body') ||
    cCat.includes('dress') ||
    cSub.includes('dress') ||
    r.includes('dress') ||
    r.includes('full_body') ||
    r.includes('jumpsuit') ||
    n.includes('dress') ||
    n.includes('jumpsuit') ||
    n.includes('שמלה') ||
    n.includes('فستان')
  ) {
    return 'dress';
  }

  if (
    cCat.includes('outer layer') ||
    cCat.includes('outerwear') ||
    cCat === 'outer_layer' ||
    r.includes('outerwear') ||
    r.includes('outer_layer') ||
    r.includes('coat') ||
    r.includes('jacket') ||
    r.includes('blazer') ||
    n.includes('coat') ||
    n.includes('jacket') ||
    n.includes('blazer') ||
    n.includes('מעיל') ||
    n.includes('ג\'קט') ||
    n.includes('בלייזר')
  ) {
    return 'outerwear';
  }

  if (
    cCat.includes('bottom') ||
    cSub.includes('jeans') ||
    cSub.includes('pants') ||
    cSub.includes('trousers') ||
    cSub.includes('skirt') ||
    cSub.includes('shorts') ||
    r.includes('bottom') ||
    r.includes('pants') ||
    r.includes('jeans') ||
    r.includes('skirt') ||
    r.includes('shorts') ||
    n.includes('jeans') ||
    n.includes('pants') ||
    n.includes('trousers') ||
    n.includes('skirt') ||
    n.includes('מכנסיים') ||
    n.includes('ג\'ינס') ||
    n.includes('חצאית')
  ) {
    return 'bottom';
  }

  if (r.includes('belt') || cSub.includes('belt') || n.includes('belt') || n.includes('חגורה')) {
    return 'belt';
  }

  if (
    cCat.includes('base layer') ||
    cCat.includes('mid layer') ||
    cCat === 'base_layer' ||
    cCat === 'mid_layer' ||
    cCat === 'top' ||
    r.includes('top') ||
    r.includes('base_layer') ||
    r.includes('mid_layer') ||
    r.includes('shirt') ||
    r.includes('sweater') ||
    r.includes('hoodie') ||
    n.includes('shirt') ||
    n.includes('tee') ||
    n.includes('sweater') ||
    n.includes('hoodie') ||
    n.includes('חולצה') ||
    n.includes('סוודר')
  ) {
    return 'top';
  }

  if (cCat.includes('accessor') || r.includes('accessor') || r.includes('bag')) {
    return 'accessory';
  }

  return 'top';
}

export function buildSuitcase3DData(
  outfit: any,
  closetItems: any[] = [],
  fallbackTitle = 'Outfit'
): {
  outfitPayload: {
    id: string;
    name: string;
    description: string;
    garments: any[];
  };
  outfitItems: Record<string, any>;
  hasVisualItems: boolean;
} {
  const pieces = Array.isArray(outfit?.items)
    ? outfit.items
    : Array.isArray(outfit?.garments)
      ? outfit.garments
      : [];
  const outfitItems: Record<string, any> = {};
  const garments: any[] = [];

  pieces.filter(Boolean).forEach((piece: any, idx: number) => {
    const match = findClosetMatch(piece, closetItems);
    const slot = resolveOutfitPieceSlot(piece, match);
    const img = resolveSuitcaseItemImage(match) || resolveSuitcaseItemImage(piece);
    if (!match || !img) return;
    const key = `${slot}_${idx}`;
    const resolvedId = match.id || piece.closet_item_id || piece.id;
    const title = match.title || match.name || piece.title || piece.name || piece.description || 'Garment';
    outfitItems[key] = {
      ...match,
      id: resolvedId,
      closet_item_id: resolvedId,
      role: slot,
      category: match.category || piece.category || slot,
      name: title,
      title,
      url: img,
      image_url: img,
      clean_image_url: match.clean_image_url || img,
      reconstructed_image_url: match.reconstructed_image_url || null,
    };
    garments.push({
      id: resolvedId,
      closet_item_id: resolvedId,
      role: slot,
      category: match.category || piece.category || slot,
      title,
      image_url: img,
      clean_image_url: match.clean_image_url || img,
      reconstructed_image_url: match.reconstructed_image_url || null,
    });
  });

  return {
    outfitPayload: {
      id: String(outfit?.id || `suitcase-${outfit?.date || 'look'}-${outfit?.outfit_name || 'outfit'}`),
      name: outfit?.outfit_name || outfit?.name || fallbackTitle,
      description: outfit?.reasoning || outfit?.description || '',
      garments,
    },
    outfitItems,
    hasVisualItems: garments.length > 0,
  };
}

export function buildSuitcaseStageOutfitItems(
  items: any[] = [],
  closetItems: any[] = [],
  options: { hideOuterwear?: boolean; hideInner?: boolean } = {}
): {
  outfitItems: Record<string, any>;
  matchedClosetItems: any[];
  hasAnyImage: boolean;
} {
  const { hideOuterwear = false, hideInner = false } = options;
  const outfitItems: Record<string, any> = {};
  const matchedById = new Map<string, any>();
  const referencedGroupIds = new Set<string>();

  (items || []).filter(Boolean).forEach((item: any, idx: number) => {
    const closetMatch = findClosetMatch(item, closetItems);
    const slot = resolveOutfitPieceSlot(item, closetMatch);
    if (hideOuterwear && slot === 'outerwear') return;
    if (hideInner && (slot === 'top' || slot === 'dress')) return;

    const uri = resolveSuitcaseItemImage(closetMatch) || resolveSuitcaseItemImage(item);
    if (!uri) return;

    const resolvedId =
      closetMatch?.id ||
      closetMatch?._id ||
      item.closet_item_id ||
      item.id ||
      item._id ||
      `piece-${idx}`;
    const title =
      closetMatch?.title ||
      closetMatch?.name ||
      item.title ||
      item.name ||
      item.description ||
      slot;
    const groupId = closetMatch?.group_id || item.group_id || null;

    const entry = {
      ...(closetMatch || {}),
      ...item,
      id: resolvedId,
      closet_item_id: resolvedId,
      role: slot,
      category: closetMatch?.category || item.category || slot,
      sub_category:
        closetMatch?.sub_category ||
        closetMatch?.subcategory ||
        item.sub_category ||
        item.subcategory ||
        '',
      item_type: closetMatch?.item_type || item.item_type || '',
      title,
      name: title,
      url: uri,
      image_url: uri,
      clean_image_url: closetMatch?.clean_image_url || item.clean_image_url || uri,
      reconstructed_image_url:
        closetMatch?.reconstructed_image_url || item.reconstructed_image_url || null,
      segmented_image_url:
        closetMatch?.segmented_image_url || item.segmented_image_url || null,
      original_image_url:
        closetMatch?.original_image_url || item.original_image_url || null,
      color: closetMatch?.color || item.color || '',
      hex_color: closetMatch?.hex_color || item.hex_color || '',
      colors: closetMatch?.colors || item.colors || null,
      pattern: closetMatch?.pattern || item.pattern || '',
      material: closetMatch?.material || item.material || '',
      avatar_fit: closetMatch?.avatar_fit || item.avatar_fit || null,
      ...(groupId ? { group_id: groupId } : {}),
    };

    const key = !outfitItems[slot] ? slot : `${slot}_${idx}`;
    outfitItems[key] = entry;

    if (closetMatch) {
      matchedById.set(String(closetMatch.id || closetMatch._id || resolvedId), closetMatch);
    }
    if (groupId) {
      referencedGroupIds.add(String(groupId));
    }
  });

  if (referencedGroupIds.size > 0 && Array.isArray(closetItems)) {
    for (const c of closetItems) {
      if (!c || typeof c !== 'object') continue;
      if (c.group_id && referencedGroupIds.has(String(c.group_id))) {
        const cid = String(c.id || c._id || '');
        if (cid && !matchedById.has(cid)) {
          matchedById.set(cid, c);
        }
      }
    }
  }

  return {
    outfitItems,
    matchedClosetItems: Array.from(matchedById.values()),
    hasAnyImage: Object.keys(outfitItems).length > 0,
  };
}

export function SuitcaseOutfitCanvas({
  items = [],
  closetItems = [],
  width = 128,
  hideOuterwear = false,
  hideInner = false,
}: SuitcaseOutfitCanvasProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { user, avatarParams } = useUserStore();

  const { outfitItems: stageOutfitItems, matchedClosetItems, hasAnyImage } = useMemo(
    () =>
      buildSuitcaseStageOutfitItems(items, closetItems, {
        hideOuterwear,
        hideInner,
      }),
    [items, closetItems, hideOuterwear, hideInner]
  );

  const height = Math.round(width * 2.25);
  const rawUser = user as Record<string, any> | null;
  const rawAvatar = avatarParams as Record<string, any> | null;

  return (
    <View
      style={[
        styles.stage,
        {
          width,
          height,
          backgroundColor: colors.cardOffWhite,
          borderColor: colors.border,
        },
      ]}
    >
      <FittedAvatarStage
        height={height}
        avatarMode="mannequin"
        bgColor={colors.cardOffWhite}
        outfitItems={stageOutfitItems}
        closetItems={matchedClosetItems}
        measurements={rawUser?.body_measurements || rawUser?.measurements || avatarParams}
        sex={rawUser?.gender || rawUser?.sex || rawAvatar?.gender || 'female'}
        skinColor={
          rawUser?.skin_tone ?? rawAvatar?.skinTone ?? rawAvatar?.skinColor ?? '#E0AC69'
        }
        hair={rawUser?.hair || rawAvatar?.hair}
        shapeParams={
          rawUser?.avatar_shape_params || rawAvatar?.shape_params || rawAvatar || {}
        }
      />

      {!hasAnyImage && (
        <View style={styles.emptyPill}>
          <Text style={[styles.emptyPillText, { color: colors.mutedFg }]} numberOfLines={1}>
            {t('suitcase.noImages', { defaultValue: 'No images available' })}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    direction: 'ltr',
  },
  emptyPill: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    right: 6,
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    alignItems: 'center',
  },
  emptyPillText: {
    fontSize: 9,
    fontWeight: '600',
  },
});
