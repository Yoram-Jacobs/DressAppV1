/**
 * apps/mobile/src/components/suitcase/SuitcaseOutfitCanvas.tsx
 *
 * Layered outfit preview over the canonical 3D avatar (mirrors Web OutfitCanvas in Suitcase.jsx).
 * Supports regular cards, full-screen try-on modal, and side-by-side split views
 * (hideOuterwear / hideInner) when outfits pair outerwear with a base top/dress.
 */

import React, { useMemo } from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { DynamicAvatarSvg } from '@mobile/components/DynamicAvatarSvg';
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

const SLOT_ORDER = [
  'shoes',
  'bottom',
  'dress',
  'top',
  'belt',
  'outerwear',
  'headwear',
  'glasses',
  'accessory',
] as const;

type GarmentSlot = (typeof SLOT_ORDER)[number];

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

const SLOT_PERCENT_STYLES: Record<GarmentSlot, any> = {
  headwear: { top: '1.1%', left: '33.3%', width: '33.3%', height: '17.8%', zIndex: 30 },
  glasses: { top: '10.6%', left: '40%', width: '20%', height: '4.9%', zIndex: 28 },
  dress: { top: '15.1%', left: '8.3%', width: '83.3%', height: '57.8%', zIndex: 20 },
  top: { top: '14.6%', left: '10.4%', width: '79.2%', height: '35.6%', zIndex: 20 },
  bottom: { top: '37.8%', left: '18.8%', width: '62.5%', height: '40%', zIndex: 10 },
  belt: { top: '37.3%', left: '25%', width: '50%', height: '5.3%', zIndex: 21 },
  outerwear: { top: '14.2%', left: '6.3%', width: '87.5%', height: '40%', zIndex: 22 },
  shoes: { bottom: '0.5%', left: '14.6%', width: '70.8%', height: '16.7%', zIndex: 15 },
  accessory: { top: '15.1%', left: '35.4%', width: '29.2%', height: '15.6%', zIndex: 26 },
};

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

  const resolvedSlots = useMemo(() => {
    const map: Partial<Record<GarmentSlot, string>> = {};
    for (const item of items || []) {
      const closetMatch = findClosetMatch(item, closetItems);
      const slot = resolveOutfitPieceSlot(item, closetMatch);
      if (hideOuterwear && slot === 'outerwear') continue;
      if (hideInner && (slot === 'top' || slot === 'dress')) continue;
      const uri = resolveSuitcaseItemImage(closetMatch) || resolveSuitcaseItemImage(item);
      if (uri && !map[slot]) {
        map[slot] = uri;
      }
    }
    return map;
  }, [items, closetItems, hideOuterwear, hideInner]);

  const height = Math.round(width * 2.25);
  const avatarW = Math.round(width * 0.9167);
  const hasAnyImage = Object.keys(resolvedSlots).length > 0;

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
      <DynamicAvatarSvg
        height={avatarParams?.height || 170}
        shoulders={avatarParams?.shoulders || 40}
        chest={avatarParams?.chest || 90}
        waist={avatarParams?.waist || 72}
        hip={avatarParams?.hip || 96}
        armLength={avatarParams?.armLength || 60}
        inseam={avatarParams?.inseam || 78}
        skinColor={
          avatarParams?.skinTone || avatarParams?.skinColor || user?.skin_tone || '#C68642'
        }
        gender={avatarParams?.gender || user?.sex || 'female'}
        width={avatarW}
        showGuideLines={false}
      />

      {SLOT_ORDER.map((slot) => {
        const uri = resolvedSlots[slot];
        if (!uri) return null;
        return (
          <View
            key={slot}
            style={[styles.overlayLayer, SLOT_PERCENT_STYLES[slot]]}
            pointerEvents="none"
          >
            <Image
              source={{ uri }}
              style={styles.overlayImg}
              contentFit="contain"
            />
          </View>
        );
      })}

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
  overlayLayer: {
    position: 'absolute',
    direction: 'ltr',
  },
  overlayImg: {
    width: '100%',
    height: '100%',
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
