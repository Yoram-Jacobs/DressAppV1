/**
 * apps/mobile/src/components/stylist/OutfitPlannerView.tsx
 *
 * Interactive Outfit Canvas, Live Outfit Planner Pane & Saved Outfits Grid.
 * Parity with apps/web/src/pages/Stylist.jsx (DressMeShuffler / OutfitPlannerPane):
 *   - 5-slot layering canvas: Outerwear, Top, Bottom, Footwear, Accessories
 *   - Slot locking: lock chosen items while rolling the others
 *   - Smart wardrobe auto-shuffler from actual closet inventory
 *   - Item swap picker modal: tap any slot to choose an alternative from your closet
 *   - Save Look action syncing immediately into outfitStore
 *   - Live Outfit Planner Pane with Share + 3D Try-On (DressingRoom3DModal), 2D View Canvas,
 *     HarmonyBadge, and Pieces / Metrics segmented tabs
 *   - Saved Outfits 2-column canvas directly beneath the Outfit Planner Pane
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
  Modal,
  FlatList,
  Share,
  I18nManager,
} from 'react-native';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii, shadows } from '@mobile/theme/tokens';
import { api, share as shareApi } from '@mobile/lib/api';
import { useClosetStore, useOutfitStore, outfitStore, useUserStore, userStore } from '@mobile/lib/stores';
import { getItemImageUrl, resolveImageUrl } from '@mobile/lib/imageUtils';
import { labelForRole, labelForColor, labelForDressCode } from '@mobile/lib/taxonomy';
import { DynamicAvatarSvg } from '@mobile/components/DynamicAvatarSvg';
import { HarmonyBadge, computeHarmony } from '@mobile/components/stylist/HarmonyBadge';
import { DressingRoom3DModal } from '@mobile/components/stylist/DressingRoom3DModal';
import type { StylistStackParamList } from '@mobile/navigation/types';

export interface PlannerSlotItem {
  id: string;
  name: string;
  category: string;
  brand?: string;
  image_url?: string;
  color?: string;
}

interface SlotConfig {
  key: string;
  role: string;
  icon: any;
  item: PlannerSlotItem | null;
  locked: boolean;
}

interface OutfitPlannerViewProps {
  onTryOn?: (slots: PlannerSlotItem[]) => void;
  onSelectSavedOutfit?: (outfit: any) => void;
}

const INITIAL_SLOT_DEFS = [
  { key: 'outerwear', role: 'Outerwear', icon: Lucide.Layers },
  { key: 'top', role: 'Top', icon: Lucide.Shirt },
  { key: 'bottom', role: 'Bottom', icon: Lucide.Sparkles },
  { key: 'footwear', role: 'Footwear', icon: Lucide.Footprints },
  { key: 'accessories', role: 'Accessories', icon: Lucide.Watch },
];

function extractItemColor(item: any): string | undefined {
  if (!item) return undefined;
  if (typeof item.color === 'string' && item.color.trim()) return item.color.trim();
  if (Array.isArray(item.colors) && item.colors.length > 0) {
    const first = item.colors[0];
    const name = typeof first === 'string' ? first : first?.name;
    if (typeof name === 'string' && name.trim()) return name.trim();
  }
  return undefined;
}

function matchesSlotCategory(item: any, slotKey: string): boolean {
  if (!item) return false;
  const c = String(item.category || '').toLowerCase().trim();
  const target = slotKey.toLowerCase();
  if (target === 'top') {
    return c === 'top' || c === 'tops' || c === 'base layer' || c === 'mid layer' || c === 'full body' || c === 'dress';
  }
  if (target === 'outerwear') {
    return c === 'outerwear' || c === 'outer layer / shell' || c === 'outer layer' || c === 'jacket' || c === 'coat';
  }
  if (target === 'bottom') {
    return c === 'bottom' || c === 'bottoms';
  }
  if (target === 'footwear') {
    return c === 'footwear' || c === 'shoes' || c === 'shoe';
  }
  if (target === 'accessories') {
    return c === 'accessories' || c === 'accessory' || c === 'headwear' || c === 'bag' || c === 'belt';
  }
  return c === target;
}

function resolveSlotItemImage(item: any): string | undefined {
  if (!item) return undefined;
  return (
    getItemImageUrl(item) ||
    resolveImageUrl(
      item.clean_image_url ||
        item.cutout_url ||
        item.reconstructed_image_url ||
        item.thumbnail_data_url ||
        item.image_url ||
        item.segmented_image_url
    )
  );
}

function isDressGarment(slotItem: PlannerSlotItem | null, closetItem?: any): boolean {
  if (!slotItem) return false;
  const blob = `${slotItem.category || ''} ${slotItem.name || ''} ${closetItem?.category || ''} ${closetItem?.sub_category || ''} ${closetItem?.item_type || ''}`.toLowerCase();
  return /\b(dress|gown|jumpsuit|romper|full body|one piece|kaftan|abaya|sari|saree)\b/i.test(blob);
}

function resolveAccessoryLayer(
  slotItem: PlannerSlotItem,
  closetItem?: any
): 'headwear' | 'glasses' | 'belt' | 'bag' | 'accessory' {
  const blob = `${slotItem.category || ''} ${slotItem.name || ''} ${closetItem?.category || ''} ${closetItem?.sub_category || ''} ${closetItem?.item_type || ''}`.toLowerCase();
  if (/(hat|cap|beanie|headwear|beret|bandana|turban|kippah|כובע|قبعة)/i.test(blob)) return 'headwear';
  if (/(glass|sunglass|eyewear|משקפ|نظار)/i.test(blob)) return 'glasses';
  if (/(belt|חגור|حزام)/i.test(blob)) return 'belt';
  if (/(bag|tote|purse|backpack|clutch|תיק|حقيب)/i.test(blob)) return 'bag';
  return 'accessory';
}

function buildPlannerOutfitTitle(
  entries: Array<{ slot: SlotConfig; closetItem?: any }>,
  t: any
): string {
  if (entries.length === 0) {
    return t('stylist.plannedCanvasLook', { defaultValue: 'Planned Canvas Look' });
  }
  const colorNames = entries
    .map(({ slot, closetItem }) => extractItemColor(closetItem) || slot.item?.color)
    .filter((c): c is string => Boolean(c));
  const uniqueColors = Array.from(new Set(colorNames.map((c) => c.toLowerCase()))).slice(0, 2);
  const localizedColors = uniqueColors.map((c) => {
    const label = labelForColor(c, t);
    return label.charAt(0).toUpperCase() + label.slice(1);
  });

  const connector = t('stylist.colorConnector', { defaultValue: ' & ' });
  const colorStr = localizedColors.join(connector);

  const blob = entries
    .map(({ slot, closetItem }) => `${slot.item?.name || ''} ${closetItem?.sub_category || ''} ${closetItem?.dress_code || ''}`.toLowerCase())
    .join(' ');

  let vibeKey = 'casual';
  if (/(hoodie|sweat|sneaker|athletic|sport|jogger)/i.test(blob)) vibeKey = 'sporty';
  else if (/(suit|blazer|formal|oxford|dress shirt|heel)/i.test(blob)) vibeKey = 'formal';
  else if (/(denim|jean|jacket|trench|classic)/i.test(blob)) vibeKey = 'classic';

  let seasonKey = 'daily';
  if (/(shorts|sandal|tank|swim|linen)/i.test(blob)) seasonKey = 'summer';
  else if (/(coat|wool|puffer|parka|boot|sweater)/i.test(blob)) seasonKey = 'winter';

  const suffixKey = vibeKey === 'sporty' ? 'workout' : vibeKey === 'formal' ? 'attire' : 'hangout';
  const vibe = t(`stylist.vibe.${vibeKey}`, { defaultValue: vibeKey.charAt(0).toUpperCase() + vibeKey.slice(1) });
  const season = t(`stylist.season.${seasonKey}`, { defaultValue: seasonKey.charAt(0).toUpperCase() + seasonKey.slice(1) });
  const suffix = t(`stylist.suffix.${suffixKey}`, { defaultValue: suffixKey.charAt(0).toUpperCase() + suffixKey.slice(1) });

  if (colorStr) {
    return t('stylist.outfitTitleWithColorsPattern', {
      vibe,
      colors: colorStr,
      season,
      suffix,
      defaultValue: `${vibe} ${colorStr} ${season} ${suffix}`,
    });
  }
  return t('stylist.outfitTitlePattern', {
    vibe,
    season,
    suffix,
    defaultValue: `${vibe} ${season} ${suffix}`,
  });
}

function computePlannerMetrics(
  entries: Array<{ slot: SlotConfig; closetItem?: any }>,
  paletteColors: string[],
  aestheticEval: any
) {
  if (entries.length === 0) {
    return {
      dominantStyle: 'casual',
      totalValue: 0,
      colorScore: 0,
      patternScore: 0,
      fitScore: 0,
      weatherScore: 0,
      occasionScore: 0,
      overallGrade: 0,
    };
  }

  // Dominant style / dress code
  const styleCounts: Record<string, number> = {};
  let totalValue = 0;
  const patterns: string[] = [];
  const sizes: string[] = [];
  const seasons: string[] = [];
  const dressCodes: string[] = [];

  entries.forEach(({ closetItem }) => {
    if (!closetItem) return;
    const price =
      Number(closetItem.price) ||
      Number(closetItem.original_price) ||
      (closetItem.price_cents ? Number(closetItem.price_cents) / 100 : 0) ||
      0;
    if (Number.isFinite(price) && price > 0) totalValue += price;

    const dc = String(closetItem.dress_code || closetItem.formality || '').trim().toLowerCase();
    if (dc) {
      styleCounts[dc] = (styleCounts[dc] || 0) + 1;
      dressCodes.push(dc);
    }
    if (closetItem.pattern) patterns.push(String(closetItem.pattern).toLowerCase().trim());
    if (closetItem.size) sizes.push(String(closetItem.size).toUpperCase().trim());

    const rawSeason = closetItem.season;
    if (Array.isArray(rawSeason)) {
      rawSeason.forEach((s) => s && seasons.push(String(s).toLowerCase().trim()));
    } else if (typeof rawSeason === 'string' && rawSeason.trim()) {
      rawSeason.split(',').forEach((s) => s.trim() && seasons.push(s.trim().toLowerCase()));
    }
  });

  const dominantStyle =
    Object.keys(styleCounts).sort((a, b) => styleCounts[b] - styleCounts[a])[0] || 'casual';

  // Color Matching
  const harmony = computeHarmony(paletteColors);
  let colorScore = 85;
  if (harmony?.verdict === 'harmonious') {
    colorScore = harmony.reason?.includes('allNeutral') || harmony.reason?.includes('monochromatic') ? 98 : 94;
  } else if (harmony?.verdict === 'neutral') {
    colorScore = 82;
  } else if (harmony?.verdict === 'clashing') {
    colorScore = 52;
  }

  // Pattern Matching
  const nonSolidPatterns = patterns.filter((p) => p && p !== 'solid' && p !== 'plain');
  const patternScore = nonSolidPatterns.length > 1 ? 65 : nonSolidPatterns.length === 1 ? 88 : 96;

  // Body Fitting
  let fitScore = 90;
  if (sizes.length > 1) {
    fitScore = new Set(sizes).size === 1 ? 96 : 84;
  }
  if (aestheticEval?.issues?.length > 0) {
    fitScore = Math.max(45, fitScore - 22);
  }

  // Weather Suitability
  let weatherScore = 86;
  if (seasons.length > 0) {
    const hasWinter = seasons.some((s) => s.includes('winter'));
    const hasSummer = seasons.some((s) => s.includes('summer'));
    weatherScore = hasWinter && hasSummer ? 60 : 92;
  }

  // Occasion Alignment
  let occasionScore = 85;
  if (dressCodes.length > 1) {
    const uniqueDC = Array.from(new Set(dressCodes));
    const hasFormal = uniqueDC.some((d) => d === 'formal' || d === 'business');
    const hasSporty = uniqueDC.some((d) => d === 'athletic' || d === 'loungewear');
    if (hasFormal && hasSporty) {
      occasionScore = 58;
    } else if (uniqueDC.length === 1) {
      occasionScore = 95;
    } else {
      occasionScore = 82;
    }
  }

  const overallGrade = Math.round(
    (colorScore + patternScore + fitScore + weatherScore + occasionScore) / 5
  );

  return {
    dominantStyle,
    totalValue,
    colorScore,
    patternScore,
    fitScore,
    weatherScore,
    occasionScore,
    overallGrade,
  };
}

export function OutfitPlannerView({ onTryOn, onSelectSavedOutfit }: OutfitPlannerViewProps) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<StylistStackParamList>>();
  const isRtl = I18nManager.isRTL;

  const { items: closetItems } = useClosetStore({ prewarm: true });
  const { items: savedOutfits, loading: outfitsLoading } = useOutfitStore({ prewarm: true });
  const { user, avatarParams } = useUserStore();

  const [shuffling, setShuffling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [hasInitialized, setHasInitialized] = useState(false);
  const [paneSubTab, setPaneSubTab] = useState<'pieces' | 'metrics'>('pieces');
  const [show3DModal, setShow3DModal] = useState(false);

  const resolvedBodyPhoto = resolveImageUrl(user?.body_photo_url || avatarParams?.body_photo_url);
  const [avatarMode, setAvatarMode] = useState<'photo' | 'mannequin'>(
    resolvedBodyPhoto ? 'photo' : 'mannequin'
  );

  useEffect(() => {
    if (!user) {
      userStore.prewarm().catch(() => {});
    }
  }, [user]);

  useEffect(() => {
    if (resolvedBodyPhoto) {
      setAvatarMode('photo');
    }
  }, [resolvedBodyPhoto]);

  // Slots state
  const [slots, setSlots] = useState<SlotConfig[]>(() =>
    INITIAL_SLOT_DEFS.map((def) => ({
      key: def.key,
      role: def.role,
      icon: def.icon,
      item: null,
      locked: false,
    }))
  );

  // Swap Item Modal
  const [pickerSlotKey, setPickerSlotKey] = useState<string | null>(null);
  const [aestheticEval, setAestheticEval] = useState<any | null>(null);

  useEffect(() => {
    const activeItems = slots
      .filter((s) => s.item)
      .map((s) => ({
        id: s.item!.id,
        closet_item_id: s.item!.id,
        role: s.key === 'accessories' ? 'accessory' : s.key,
        title: s.item!.name,
        category: s.item!.category,
      }));
    if (activeItems.length < 2) {
      setAestheticEval(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .evaluateOutfit({ items: activeItems, occasion: 'daily' })
        .then((res: any) => {
          if (!cancelled) setAestheticEval(res);
        })
        .catch(() => {
          if (!cancelled) setAestheticEval(null);
        });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slots]);

  const toSlotItem = (item: any, fallbackRole: string): PlannerSlotItem => ({
    id: item.id,
    name: item.name || item.title || fallbackRole,
    category: item.category || fallbackRole,
    brand: item.brand,
    color: extractItemColor(item),
    image_url: resolveSlotItemImage(item),
  });

  const handleApplyReplacement = (targetRole: string, rep: any) => {
    const cid = rep?.closet_item_id || rep?.id;
    if (!cid) return;
    const matchedCloset = closetItems.find((i: any) => i && (i.id === cid || i._id === cid));
    const slotKey =
      targetRole === 'outerwear' || targetRole === 'top' || targetRole === 'bottom'
        ? targetRole
        : targetRole === 'shoes'
        ? 'footwear'
        : targetRole === 'dress'
        ? 'top'
        : 'accessories';
    setSlots((prev) =>
      prev.map((slot) =>
        slot.key === slotKey
          ? {
              ...slot,
              item: {
                id: cid,
                name: rep.name || matchedCloset?.name || matchedCloset?.title || slot.role,
                category: matchedCloset?.category || slot.role,
                brand: matchedCloset?.brand,
                color: extractItemColor(matchedCloset) || extractItemColor(rep),
                image_url:
                  (matchedCloset && resolveSlotItemImage(matchedCloset)) ||
                  resolveImageUrl(rep.image_url || matchedCloset?.clean_image_url || matchedCloset?.image_url),
              },
            }
          : slot
      )
    );
  };

  // Initialize slots from cached closet items once available
  useEffect(() => {
    if (hasInitialized || !closetItems || closetItems.length === 0) return;

    const top = closetItems.find((i) => matchesSlotCategory(i, 'top')) || closetItems[0];
    const bottom = closetItems.find((i) => matchesSlotCategory(i, 'bottom')) || closetItems[1] || closetItems[0];
    const shoes = closetItems.find((i) => matchesSlotCategory(i, 'footwear')) || closetItems[2] || closetItems[0];
    const outer = closetItems.find((i) => matchesSlotCategory(i, 'outerwear')) || null;
    const acc = closetItems.find((i) => matchesSlotCategory(i, 'accessories')) || null;

    setSlots([
      { key: 'outerwear', role: 'Outerwear', icon: Lucide.Layers, item: outer ? toSlotItem(outer, 'Outerwear') : null, locked: false },
      { key: 'top', role: 'Top', icon: Lucide.Shirt, item: top ? toSlotItem(top, 'Top') : null, locked: false },
      { key: 'bottom', role: 'Bottom', icon: Lucide.Sparkles, item: bottom ? toSlotItem(bottom, 'Bottom') : null, locked: false },
      { key: 'footwear', role: 'Footwear', icon: Lucide.Footprints, item: shoes ? toSlotItem(shoes, 'Footwear') : null, locked: false },
      { key: 'accessories', role: 'Accessories', icon: Lucide.Watch, item: acc ? toSlotItem(acc, 'Accessories') : null, locked: false },
    ]);
    setHasInitialized(true);
  }, [closetItems, hasInitialized]);

  const toggleLock = (key: string) => {
    setSlots((prev) => prev.map((s) => (s.key === key ? { ...s, locked: !s.locked } : s)));
  };

  const handleShuffle = () => {
    if (closetItems.length === 0) return;
    setShuffling(true);

    setTimeout(() => {
      setSlots((prev) =>
        prev.map((slot) => {
          if (slot.locked) return slot;

          const matching = closetItems.filter((it) => matchesSlotCategory(it, slot.key));

          // Outerwear and Accessories are optional during random rolls
          if ((slot.key === 'outerwear' || slot.key === 'accessories') && Math.random() < 0.35) {
            return { ...slot, item: null };
          }

          const pool = matching.length ? matching : closetItems;
          const randomItem = pool[Math.floor(Math.random() * pool.length)];

          if (!randomItem) return { ...slot, item: null };
          return { ...slot, item: toSlotItem(randomItem, slot.role) };
        })
      );
      setShuffling(false);
    }, 350);
  };

  const handleSelectPickerItem = (item: any | null) => {
    if (!pickerSlotKey) return;
    setSlots((prev) =>
      prev.map((slot) => {
        if (slot.key === pickerSlotKey) {
          return {
            ...slot,
            item: item ? toSlotItem(item, slot.role) : null,
          };
        }
        return slot;
      })
    );
    setPickerSlotKey(null);
  };

  // Live derived planner data
  const activeSlotEntries = useMemo(() => {
    return slots
      .filter((s) => Boolean(s.item))
      .map((s) => {
        const item = s.item!;
        const closetItem = closetItems.find(
          (ci: any) => ci && (ci.id === item.id || ci._id === item.id)
        );
        return { slot: s, closetItem };
      });
  }, [slots, closetItems]);

  const activeSlots = useMemo(
    () => activeSlotEntries.map((e) => e.slot.item!),
    [activeSlotEntries]
  );

  const liveOutfitTitle = useMemo(
    () => buildPlannerOutfitTitle(activeSlotEntries, t),
    [activeSlotEntries, t]
  );

  const paletteColors = useMemo(() => {
    return activeSlotEntries
      .map(({ slot, closetItem }) => extractItemColor(closetItem) || slot.item?.color)
      .filter((c): c is string => Boolean(c));
  }, [activeSlotEntries]);

  const metrics = useMemo(
    () => computePlannerMetrics(activeSlotEntries, paletteColors, aestheticEval),
    [activeSlotEntries, paletteColors, aestheticEval]
  );

  const slotMap = useMemo(() => {
    const map: Record<string, { item: PlannerSlotItem; closetItem?: any }> = {};
    activeSlotEntries.forEach(({ slot, closetItem }) => {
      map[slot.key] = { item: slot.item!, closetItem };
    });
    return map;
  }, [activeSlotEntries]);

  const topIsDress = useMemo(() => {
    const topEntry = slotMap.top;
    return topEntry ? isDressGarment(topEntry.item, topEntry.closetItem) : false;
  }, [slotMap]);

  const accessoryLayer = useMemo(() => {
    const accEntry = slotMap.accessories;
    if (!accEntry) return null;
    return {
      layer: resolveAccessoryLayer(accEntry.item, accEntry.closetItem),
      url: resolveImageUrl(accEntry.item.image_url),
    };
  }, [slotMap]);

  // 3D Dressing Room Modal payloads (all URLs resolved to absolute URLs)
  const liveOutfitObj = useMemo(() => {
    if (activeSlots.length === 0) return null;
    return {
      name: liveOutfitTitle,
      description: t('stylist.assembledViaCanvas', {
        defaultValue: 'Assembled via Outfit Planner Canvas',
      }),
      garments: activeSlotEntries.map(({ slot, closetItem }) => {
        const it = slot.item!;
        const resolvedUrl = resolveImageUrl(it.image_url) || resolveSlotItemImage(closetItem);
        return {
          ...(closetItem || {}),
          id: it.id,
          closet_item_id: it.id,
          role: slot.key === 'footwear' ? 'shoes' : slot.key === 'accessories' ? 'accessory' : slot.key,
          category: it.category,
          name: it.name,
          title: it.name,
          color: extractItemColor(closetItem) || it.color,
          image_url: resolvedUrl,
          clean_image_url: resolveImageUrl(closetItem?.clean_image_url) || resolvedUrl,
        };
      }),
    };
  }, [activeSlots.length, activeSlotEntries, liveOutfitTitle, t]);

  const liveOutfitItemsMap = useMemo(() => {
    const map: Record<string, any> = {};
    activeSlotEntries.forEach(({ slot, closetItem }) => {
      const it = slot.item!;
      const resolvedUrl = resolveImageUrl(it.image_url) || resolveSlotItemImage(closetItem);
      const resolvedClean = resolveImageUrl(closetItem?.clean_image_url) || resolvedUrl;
      let targetKey = slot.key;
      if (slot.key === 'footwear') targetKey = 'shoes';
      else if (slot.key === 'accessories') targetKey = resolveAccessoryLayer(it, closetItem);
      else if (slot.key === 'top' && isDressGarment(it, closetItem)) targetKey = 'dress';

      map[targetKey] = {
        ...(closetItem || {}),
        id: it.id,
        closet_item_id: it.id,
        name: it.name,
        title: it.name,
        category: it.category,
        brand: it.brand || closetItem?.brand,
        color: extractItemColor(closetItem) || it.color,
        url: resolvedUrl,
        image_url: resolvedUrl,
        clean_image_url: resolvedClean,
        cutout_url: resolveImageUrl(closetItem?.cutout_url),
        reconstructed_image_url: resolveImageUrl(closetItem?.reconstructed_image_url),
        thumbnail_data_url: resolveImageUrl(closetItem?.thumbnail_data_url),
        view_urls: Array.isArray((closetItem as any)?.view_urls)
          ? (closetItem as any).view_urls.map((u: any) => (typeof u === 'string' ? resolveImageUrl(u) : u))
          : undefined,
      };
    });
    return map;
  }, [activeSlotEntries]);

  const handleSaveOutfit = async () => {
    if (activeSlots.length === 0) {
      Alert.alert(
        t('common.error', { defaultValue: 'Empty Look' }),
        t('stylist.addGarmentsFirst', { defaultValue: 'Add garments to your planner canvas first.' })
      );
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      const saved = await api.saveOutfit({
        name: liveOutfitTitle,
        description: t('stylist.assembledViaCanvas', { defaultValue: 'Assembled via Outfit Planner Canvas' }),
        source_workflow: 'scheduled',
        prompt: 'Planner Canvas Look',
        garments: activeSlots.map((it) => ({
          closet_item_id: it.id,
          role: it.category || 'item',
          title: it.name,
          image_url: resolveImageUrl(it.image_url) || it.image_url,
        })),
        usage: {
          date: new Date().toISOString().split('T')[0],
          time: new Date().toTimeString().split(' ')[0].substring(0, 5),
        },
      });
      const savedId = saved?.id || saved?._id;
      if (saved && savedId) {
        outfitStore.upsert({
          ...saved,
          id: String(savedId),
        });
      } else {
        await outfitStore.prewarm({ force: true }).catch(() => {});
      }
      Alert.alert(
        t('common.success', { defaultValue: 'Saved' }),
        t('stylist.outfitSaved', { defaultValue: 'Outfit saved to your lookbook!' })
      );
    } catch (err: any) {
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        err?.response?.data?.detail || err?.message || t('stylist.saveFailed', { defaultValue: 'Could not save outfit.' })
      );
    } finally {
      setSaving(false);
    }
  };

  const handleShareLiveLook = async () => {
    if (activeSlots.length === 0) {
      Alert.alert(
        t('common.error', { defaultValue: 'Empty Look' }),
        t('stylist.addGarmentsFirst', { defaultValue: 'Add garments to your planner canvas first.' })
      );
      return;
    }
    if (sharing) return;
    setSharing(true);
    const piecesList = activeSlots.map((it) => `• ${it.name}`).join('\n');
    try {
      const snap = await shareApi.createSharedOutfit({
        outfit: liveOutfitObj || {
          name: liveOutfitTitle,
          garments: activeSlots,
        },
      });
      const shareId = snap?.id;
      if (shareId) {
        const shareUrl = `https://dressapp.co/shared/${encodeURIComponent(shareId)}`;
        await Share.share({
          title: liveOutfitTitle,
          message: t('outfits.shareMessage', {
            defaultValue: 'Check out my outfit on DressApp: {{name}}! {{url}}',
            name: liveOutfitTitle,
            url: shareUrl,
          }),
          url: shareUrl,
        });
        return;
      }
      throw new Error('Missing share snapshot id');
    } catch {
      try {
        await Share.share({
          title: liveOutfitTitle,
          message: `${liveOutfitTitle}\n\n${t('stylist.outfitPieces', { defaultValue: 'Outfit Pieces' })}:\n${piecesList}\n\nDressApp`,
        });
      } catch {
        // User cancelled or share unavailable
      }
    } finally {
      setSharing(false);
    }
  };

  const activeSlotConfig = slots.find((s) => s.key === pickerSlotKey);
  const candidateItems = useMemo(() => {
    if (!activeSlotConfig) return closetItems;
    const filtered = closetItems.filter((i) => matchesSlotCategory(i, activeSlotConfig.key));
    return filtered.length > 0 ? filtered : closetItems;
  }, [activeSlotConfig, closetItems]);

  const pickerList = useMemo(() => {
    return [{ id: '__none__', isNone: true }, ...candidateItems];
  }, [candidateItems]);

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      {/* Canvas Top Bar */}
      <View style={[styles.canvasHeader, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.canvasTitle, { color: colors.foreground }]}>
            {t('stylist.outfitCanvas', { defaultValue: 'Outfit Canvas' })}
          </Text>
          <Text style={[styles.canvasSubtitle, { color: colors.mutedFg }]}>
            {t('stylist.outfitCanvasSub', { defaultValue: 'Lock items you love & shuffle the rest' })}
          </Text>
        </View>

        <TouchableOpacity
          style={[styles.shuffleAllBtn, { backgroundColor: colors.primary }]}
          onPress={handleShuffle}
          disabled={shuffling}
        >
          {shuffling ? (
            <ActivityIndicator size="small" color="#FFF" />
          ) : (
            <>
              <Lucide.Sparkles size={16} color="#FFF" />
              <Text style={styles.shuffleAllText}>
                {t('stylist.autoOutfit', { defaultValue: 'Auto' })}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* Layering Slots List */}
      <View style={styles.slotsContainer}>
        {slots.map((slot) => {
          const SlotIcon = slot.icon;
          const isNone = slot.item === null;

          return (
            <View
              key={slot.key}
              style={[
                styles.slotCard,
                {
                  backgroundColor: colors.card,
                  borderColor: slot.locked ? colors.accent : colors.border,
                  borderStyle: isNone ? 'dashed' : 'solid',
                },
              ]}
            >
              <TouchableOpacity
                style={[styles.slotMainTouch, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
                onPress={() => setPickerSlotKey(slot.key)}
                activeOpacity={0.75}
              >
                <View
                  style={[
                    styles.slotImageWrap,
                    {
                      backgroundColor: isNone ? 'rgba(0,0,0,0.03)' : colors.cardOffWhite,
                      borderColor: colors.border,
                      borderWidth: isNone ? 1 : 0,
                      borderStyle: isNone ? 'dashed' : 'solid',
                    },
                  ]}
                >
                  {slot.item?.image_url ? (
                    <Image source={{ uri: resolveImageUrl(slot.item.image_url) }} style={styles.slotImg} resizeMode="contain" />
                  ) : (
                    <SlotIcon size={24} color={colors.mutedFg} style={{ opacity: 0.5 }} />
                  )}
                </View>

                <View style={[styles.slotInfoCol, { alignItems: isRtl ? 'flex-end' : 'flex-start' }]}>
                  <Text style={[styles.slotRoleText, { color: isNone ? colors.mutedFg : colors.accent }]}>
                    {labelForRole(slot.key, t, slot.item).toUpperCase()}
                  </Text>
                  <Text
                    style={[
                      styles.slotItemName,
                      { color: isNone ? colors.mutedFg : colors.foreground, fontStyle: isNone ? 'italic' : 'normal' },
                    ]}
                    numberOfLines={1}
                  >
                    {isNone ? t('common.none', { defaultValue: 'None' }) : slot.item?.name}
                  </Text>
                  <Text style={[styles.slotBrandText, { color: colors.mutedFg }]} numberOfLines={1}>
                    {isNone
                      ? t('stylist.tapToChooseSlot', {
                          defaultValue: 'Tap to choose {{role}}',
                          role: labelForRole(slot.key, t),
                        })
                      : slot.item?.brand || labelForRole(slot.key, t, slot.item)}
                  </Text>
                </View>
              </TouchableOpacity>

              {/* Slot Actions */}
              <View style={[styles.slotActionsCol, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <TouchableOpacity
                  style={[
                    styles.lockBtn,
                    slot.locked && { backgroundColor: 'rgba(31, 111, 107, 0.15)', borderColor: colors.accent },
                    { borderColor: colors.border },
                  ]}
                  onPress={() => toggleLock(slot.key)}
                >
                  {slot.locked ? (
                    <Lucide.Lock size={15} color={colors.accent} />
                  ) : (
                    <Lucide.Unlock size={15} color={colors.mutedFg} />
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.swapBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                  onPress={() => setPickerSlotKey(slot.key)}
                >
                  <Lucide.ArrowRightLeft size={13} color={colors.foreground} />
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
      </View>

      {/* Aesthetic & Layering Conflict Soft Warning Banner */}
      {aestheticEval && Array.isArray(aestheticEval.issues) && aestheticEval.issues.length > 0 && (
        <View style={styles.aestheticBanner}>
          <View style={[styles.aestheticHeaderRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <Lucide.AlertTriangle size={16} color="#B45309" />
            <Text style={styles.aestheticHeading}>
              {t('aesthetics.needsAttentionHeading', { defaultValue: 'Outfit Needs Attention' })}
            </Text>
          </View>
          <Text style={styles.aestheticBody}>
            {aestheticEval.issues[0].code === 'tight_over_loose_layering'
              ? t('aesthetics.tightOverLooseSummary', {
                  defaultValue:
                    'This outfit does not look balanced: wearing a tight outer layer over a loose inner garment causes bunching. Replace the loose garment with a tighter one that will not interfere with the garment above it.',
                })
              : aestheticEval.issues[0].message}
          </Text>
          {aestheticEval.issues[0].action && aestheticEval.issues[0].code !== 'tight_over_loose_layering' && (
            <Text style={styles.aestheticAction}>{aestheticEval.issues[0].action}</Text>
          )}
          {(() => {
            const firstIssue = aestheticEval.issues[0];
            const reps = aestheticEval.suggested_replacements?.[firstIssue.code] || [];
            const role = firstIssue.suggested_replacement_criteria?.role || firstIssue.affected_roles?.[0];
            if (!reps.length || !role) return null;
            return (
              <View style={[styles.swapChipsRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <Text style={styles.swapChipsLabel}>
                  {t('aesthetics.quickSwap', { defaultValue: 'Try instead:' })}
                </Text>
                {reps.slice(0, 3).map((rep: any) => (
                  <TouchableOpacity
                    key={rep.id || rep.closet_item_id}
                    style={styles.swapChipBtn}
                    onPress={() => handleApplyReplacement(role, rep)}
                  >
                    <Text style={styles.swapChipText} numberOfLines={1}>
                      {rep.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            );
          })()}
        </View>
      )}

      {/* Save Look Button (above Outfit Planner Pane) */}
      <View style={styles.bottomActionsRow}>
        <TouchableOpacity
          style={[
            styles.saveLookBtn,
            {
              backgroundColor: aestheticEval?.issues?.length > 0 ? '#D97706' : colors.primary,
              opacity: saving ? 0.75 : 1,
            },
          ]}
          onPress={handleSaveOutfit}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator size="small" color="#FFF" />
          ) : (
            <>
              <Lucide.BookmarkCheck size={16} color="#FFF" />
              <Text style={styles.saveLookBtnText}>
                {aestheticEval?.issues?.length > 0
                  ? t('aesthetics.saveAnyway', { defaultValue: 'Save Anyway' })
                  : t('stylist.saveLook', { defaultValue: 'Save Look' })}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* ── Live Outfit Planner Pane ─────────────────────────────────────── */}
      <View style={[styles.plannerPaneCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {/* Top Action Bar: ONLY Share & 3D Try-On */}
        <View style={[styles.paneTopBar, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <TouchableOpacity
            style={[styles.paneShareBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
            onPress={handleShareLiveLook}
            disabled={sharing}
            activeOpacity={0.8}
          >
            {sharing ? (
              <ActivityIndicator size="small" color={colors.foreground} />
            ) : (
              <>
                <Lucide.Share2 size={15} color={colors.foreground} />
                <Text style={[styles.paneShareText, { color: colors.foreground }]}>
                  {t('common.share', { defaultValue: 'Share' })}
                </Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.pane3DPill}
            onPress={() => {
              if (activeSlots.length === 0) {
                Alert.alert(
                  t('common.error', { defaultValue: 'Empty Look' }),
                  t('stylist.addGarmentsFirst', { defaultValue: 'Add garments to your planner canvas first.' })
                );
                return;
              }
              setShow3DModal(true);
            }}
            activeOpacity={0.85}
          >
            <Lucide.Sparkles size={14} color="#38BDF8" />
            <Text style={styles.pane3DPillText}>
              {t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Live 2D View Canvas */}
        <View style={[styles.stageBox, { backgroundColor: isDark ? '#18181b' : '#f4f4f5' }]}>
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
              >
                <Lucide.Camera size={12} color={avatarMode === 'photo' ? '#fff' : colors.mutedFg} />
                <Text style={[styles.avatarModeBtnText, { color: avatarMode === 'photo' ? '#fff' : colors.mutedFg }]}>
                  {t('pages.avatarPage.real_photo', { defaultValue: 'Real Photo' })}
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
              >
                <Lucide.User size={12} color={avatarMode === 'mannequin' ? '#fff' : colors.mutedFg} />
                <Text style={[styles.avatarModeBtnText, { color: avatarMode === 'mannequin' ? '#fff' : colors.mutedFg }]}>
                  {t('pages.avatarPage.vector_mannequin', { defaultValue: 'Mannequin' })}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.avatarViewport}>
            {avatarMode === 'photo' && resolvedBodyPhoto ? (
              <Image source={{ uri: resolvedBodyPhoto }} style={styles.realBodyPhoto} resizeMode="contain" />
            ) : (
              <DynamicAvatarSvg
                height={avatarParams?.height || 170}
                shoulders={avatarParams?.shoulders || 40}
                chest={avatarParams?.chest || 90}
                waist={avatarParams?.waist || 72}
                hip={avatarParams?.hip || 96}
                armLength={avatarParams?.armLength || 60}
                inseam={avatarParams?.inseam || 78}
                skinColor={avatarParams?.skinTone || avatarParams?.skinColor || user?.skin_tone || '#C68642'}
                gender={avatarParams?.gender || user?.sex || user?.gender || 'female'}
                width={200}
                showGuideLines={false}
              />
            )}

            {/* Live Layered Garments driven directly by slots */}
            {accessoryLayer?.layer === 'headwear' && accessoryLayer.url && (
              <View style={styles.garmentHeadwear} pointerEvents="none">
                <Image source={{ uri: accessoryLayer.url }} style={styles.garmentImg} resizeMode="contain" />
              </View>
            )}

            {accessoryLayer?.layer === 'glasses' && accessoryLayer.url && (
              <View style={styles.garmentGlasses} pointerEvents="none">
                <Image source={{ uri: accessoryLayer.url }} style={styles.garmentImg} resizeMode="contain" />
              </View>
            )}

            {topIsDress && slotMap.top?.item.image_url ? (
              <View style={styles.garmentDress} pointerEvents="none">
                <Image
                  source={{ uri: resolveImageUrl(slotMap.top.item.image_url) }}
                  style={styles.garmentImg}
                  resizeMode="contain"
                />
              </View>
            ) : (
              <>
                {slotMap.top?.item.image_url && (
                  <View style={styles.garmentTop} pointerEvents="none">
                    <Image
                      source={{ uri: resolveImageUrl(slotMap.top.item.image_url) }}
                      style={styles.garmentImg}
                      resizeMode="contain"
                    />
                  </View>
                )}

                {slotMap.bottom?.item.image_url && (
                  <View style={styles.garmentBottom} pointerEvents="none">
                    <Image
                      source={{ uri: resolveImageUrl(slotMap.bottom.item.image_url) }}
                      style={styles.garmentImg}
                      resizeMode="contain"
                    />
                  </View>
                )}
              </>
            )}

            {accessoryLayer?.layer === 'belt' && accessoryLayer.url && (
              <View style={styles.garmentBelt} pointerEvents="none">
                <Image source={{ uri: accessoryLayer.url }} style={styles.garmentImg} resizeMode="contain" />
              </View>
            )}

            {slotMap.outerwear?.item.image_url && (
              <View style={styles.garmentOuterwear} pointerEvents="none">
                <Image
                  source={{ uri: resolveImageUrl(slotMap.outerwear.item.image_url) }}
                  style={styles.garmentImg}
                  resizeMode="contain"
                />
              </View>
            )}

            {slotMap.footwear?.item.image_url && (
              <View style={styles.garmentShoes} pointerEvents="none">
                <Image
                  source={{ uri: resolveImageUrl(slotMap.footwear.item.image_url) }}
                  style={styles.garmentImg}
                  resizeMode="contain"
                />
              </View>
            )}

            {accessoryLayer?.layer === 'accessory' && accessoryLayer.url && (
              <View style={styles.garmentAccessory} pointerEvents="none">
                <Image source={{ uri: accessoryLayer.url }} style={styles.garmentImg} resizeMode="contain" />
              </View>
            )}

            {accessoryLayer?.layer === 'bag' && accessoryLayer.url && (
              <View style={styles.garmentBag} pointerEvents="none">
                <Image source={{ uri: accessoryLayer.url }} style={styles.garmentImg} resizeMode="contain" />
              </View>
            )}
          </View>
        </View>

        {/* Live Outfit Title + HarmonyBadge */}
        <Text style={[styles.paneOutfitTitle, { color: colors.foreground }]}>
          {liveOutfitTitle}
        </Text>
        <HarmonyBadge colors={paletteColors} />

        {/* Segmented Control: Pieces / Metrics */}
        <View style={[styles.segmentedWrap, { backgroundColor: colors.secondary }]}>
          <TouchableOpacity
            style={[styles.segmentBtn, paneSubTab === 'pieces' && [styles.segmentBtnActive, { backgroundColor: colors.card }]]}
            onPress={() => setPaneSubTab('pieces')}
            activeOpacity={0.8}
          >
            <Text style={[styles.segmentText, { color: paneSubTab === 'pieces' ? colors.foreground : colors.mutedFg }]}>
              {t('outfits.piecesTab', { defaultValue: 'Pieces' })}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.segmentBtn, paneSubTab === 'metrics' && [styles.segmentBtnActive, { backgroundColor: colors.card }]]}
            onPress={() => setPaneSubTab('metrics')}
            activeOpacity={0.8}
          >
            <Text style={[styles.segmentText, { color: paneSubTab === 'metrics' ? colors.foreground : colors.mutedFg }]}>
              {`${t('stylist.metricsTabLabel', { defaultValue: 'Metrics' })} · ${metrics.overallGrade}%`}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Pieces Subtab */}
        {paneSubTab === 'pieces' && (
          <View style={styles.panePiecesList}>
            {activeSlotEntries.length === 0 ? (
              <Text style={[styles.emptyHintText, { color: colors.mutedFg }]}>
                {t('stylist.addGarmentsFirst', { defaultValue: 'Add garments to your planner canvas first.' })}
              </Text>
            ) : (
              activeSlotEntries.map(({ slot }) => {
                const it = slot.item!;
                return (
                  <TouchableOpacity
                    key={slot.key}
                    style={[
                      styles.panePieceRow,
                      {
                        backgroundColor: colors.secondary,
                        borderColor: colors.border,
                        flexDirection: isRtl ? 'row-reverse' : 'row',
                      },
                    ]}
                    onPress={() => navigation.navigate('ItemDetail', { itemId: it.id })}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.panePieceThumbWrap, { backgroundColor: colors.card }]}>
                      {it.image_url ? (
                        <Image source={{ uri: resolveImageUrl(it.image_url) }} style={styles.panePieceThumb} resizeMode="contain" />
                      ) : (
                        <Lucide.Shirt size={18} color={colors.mutedFg} />
                      )}
                    </View>
                    <View style={[styles.panePieceInfo, { alignItems: isRtl ? 'flex-end' : 'flex-start' }]}>
                      <Text style={[styles.panePieceRole, { color: colors.accent }]}>
                        {labelForRole(slot.key, t, it).toUpperCase()}
                      </Text>
                      <Text style={[styles.panePieceName, { color: colors.foreground }]} numberOfLines={1}>
                        {it.name}
                      </Text>
                    </View>
                    <Lucide.ChevronRight
                      size={16}
                      color={colors.mutedFg}
                      style={{ transform: [{ scaleX: isRtl ? -1 : 1 }] }}
                    />
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        )}

        {/* Metrics Subtab */}
        {paneSubTab === 'metrics' && (
          <View style={styles.metricsContainer}>
            <View
              style={[
                styles.statsBox,
                {
                  backgroundColor: colors.secondary,
                  borderColor: colors.border,
                  flexDirection: isRtl ? 'row-reverse' : 'row',
                },
              ]}
            >
              <View style={styles.statCol}>
                <Text style={[styles.statLabel, { color: colors.mutedFg }]}>
                  {t('outfits.style', { defaultValue: 'Style' }).toUpperCase()}
                </Text>
                <Text style={[styles.statVal, { color: colors.foreground }]} numberOfLines={1}>
                  {labelForDressCode(metrics.dominantStyle, t)}
                </Text>
              </View>
              <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
              <View style={styles.statCol}>
                <Text style={[styles.statLabel, { color: colors.mutedFg }]}>
                  {t('outfits.totalValue', { defaultValue: 'Total Value' }).toUpperCase()}
                </Text>
                <Text style={[styles.statVal, { color: colors.foreground }]}>
                  ${metrics.totalValue.toFixed(2)}
                </Text>
              </View>
            </View>

            <View style={styles.metricBarsWrap}>
              {[
                { label: t('stylist.colorMatching', { defaultValue: 'Color Matching' }), val: metrics.colorScore },
                { label: t('stylist.patternMatching', { defaultValue: 'Pattern Matching' }), val: metrics.patternScore },
                { label: t('stylist.bodyFitting', { defaultValue: 'Body Fitting' }), val: metrics.fitScore },
                { label: t('stylist.weatherSuitability', { defaultValue: 'Weather Suitability' }), val: metrics.weatherScore },
                { label: t('stylist.occasionAlignment', { defaultValue: 'Occasion Alignment' }), val: metrics.occasionScore },
              ].map((m, idx) => {
                const barColor = m.val >= 80 ? '#10b981' : m.val >= 60 ? '#4e9382' : '#f59e0b';
                return (
                  <View key={idx} style={styles.metricItem}>
                    <View style={[styles.metricRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                      <Text style={[styles.metricName, { color: colors.foreground }]}>{m.label}</Text>
                      <Text style={[styles.metricPct, { color: barColor }]}>{m.val}%</Text>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: isDark ? '#27272a' : '#e4e4e7' }]}>
                      <View style={[styles.barFill, { width: `${m.val}%`, backgroundColor: barColor }]} />
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        )}
      </View>

      {/* ── Saved Outfits Canvas ─────────────────────────────────────────── */}
      <View style={styles.savedSection}>
        <View style={[styles.savedHeaderRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <Text style={[styles.savedHeaderTitle, { color: colors.foreground }]}>
            {t('stylist.savedOutfits', { defaultValue: 'Saved Outfits' })}
          </Text>
          <View style={[styles.savedCountBadge, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
            <Text style={[styles.savedCountText, { color: colors.foreground }]}>
              {savedOutfits.length}
            </Text>
          </View>
        </View>

        {outfitsLoading && savedOutfits.length === 0 ? (
          <View style={[styles.savedEmptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        ) : savedOutfits.length === 0 ? (
          <View style={[styles.savedEmptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Lucide.Sparkles size={22} color={colors.mutedFg} />
            <Text style={[styles.emptyHintText, { color: colors.mutedFg }]}>
              {t('outfits.noOutfits', { defaultValue: 'No Saved Outfits Yet' })}
            </Text>
          </View>
        ) : (
          <View style={styles.savedGrid}>
            {savedOutfits.map((outfit) => {
              const rawGarments = outfit.garments ?? outfit.items ?? [];
              const collageGarments = rawGarments.slice(0, 4).map((g: any) => {
                const cid = g?.closet_item_id || g?.id;
                const matched = closetItems.find((ci: any) => ci && (ci.id === cid || ci._id === cid));
                return resolveImageUrl(
                  g?.clean_image_url ||
                    g?.image_url ||
                    g?.thumbnail_data_url ||
                    g?.cutout_url ||
                    g?.segmented_image_url ||
                    (matched && resolveSlotItemImage(matched))
                );
              });
              const displayName =
                outfit.name ||
                (outfit.usage as any)?.event_name ||
                t('outfits.defaultLookName', { defaultValue: 'Saved Look' });
              const piecesCount = rawGarments.length;

              return (
                <TouchableOpacity
                  key={outfit.id}
                  style={[styles.savedCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={() => onSelectSavedOutfit?.(outfit)}
                  activeOpacity={0.8}
                >
                  <View style={[styles.savedCollageWrap, { backgroundColor: colors.cardOffWhite }]}>
                    {collageGarments.length > 0 ? (
                      <View style={styles.savedCollageGrid}>
                        {collageGarments.map((imgUri, idx) => (
                          <View key={idx} style={styles.savedCollageCell}>
                            {imgUri ? (
                              <Image source={{ uri: imgUri }} style={styles.savedCollageImg} resizeMode="contain" />
                            ) : (
                              <Lucide.Shirt size={16} color={colors.mutedFg} />
                            )}
                          </View>
                        ))}
                      </View>
                    ) : (
                      <Lucide.Sparkles size={24} color={colors.accent} />
                    )}
                  </View>

                  <View style={styles.savedCardMeta}>
                    <Text style={[styles.savedCardName, { color: colors.foreground }]} numberOfLines={1}>
                      {displayName}
                    </Text>
                    <Text style={[styles.savedCardPieces, { color: colors.mutedFg }]}>
                      {`${piecesCount} ${t('outfits.pieces', { defaultValue: 'pieces' })}`}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>

      {/* 3D Try-On Modal */}
      <DressingRoom3DModal
        visible={show3DModal}
        onClose={() => setShow3DModal(false)}
        onFallback2D={() => {
          setShow3DModal(false);
          if (onTryOn && activeSlots.length > 0) {
            onTryOn(activeSlots);
          }
        }}
        outfit={liveOutfitObj}
        outfitItems={liveOutfitItemsMap}
        measurements={user?.body_measurements || user?.measurements || avatarParams}
        sex={user?.gender || user?.sex || avatarParams?.gender || 'female'}
        skinColor={user?.skin_tone || avatarParams?.skinTone || avatarParams?.skinColor || '#E0AC69'}
        hair={user?.hair || avatarParams?.hair}
        shapeParams={user?.avatar_shape_params || avatarParams?.shape_params || avatarParams || {}}
        occasion="daily"
      />

      {/* Item Picker Bottom Modal */}
      <Modal visible={!!pickerSlotKey} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.modalHeader, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>
                {t('stylist.selectGarmentSlot', {
                  defaultValue: 'Select {{role}}',
                  role: activeSlotConfig
                    ? labelForRole(activeSlotConfig.key, t, activeSlotConfig.item)
                    : t('closet.unnamedItem', { defaultValue: 'Garment' }),
                })}
              </Text>
              <TouchableOpacity onPress={() => setPickerSlotKey(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Lucide.X size={20} color={colors.foreground} />
              </TouchableOpacity>
            </View>

            <FlatList
              data={pickerList}
              keyExtractor={(it) => it.id}
              numColumns={2}
              columnWrapperStyle={{ gap: spacing.sm }}
              contentContainerStyle={styles.pickerList}
              renderItem={({ item }: { item: any }) => {
                if (item.isNone) {
                  return (
                    <TouchableOpacity
                      style={[
                        styles.pickerItemCard,
                        {
                          backgroundColor: colors.secondary,
                          borderColor: colors.border,
                          borderStyle: 'dashed',
                        },
                      ]}
                      onPress={() => handleSelectPickerItem(null)}
                    >
                      <View style={[styles.pickerImgWrap, { backgroundColor: 'rgba(239, 68, 68, 0.08)', borderRadius: radii.full }]}>
                        <Lucide.Ban size={28} color="#ef4444" />
                      </View>
                      <Text style={[styles.pickerItemName, { color: '#ef4444', fontFamily: fonts.bodyBold }]}>
                        {t('common.none', { defaultValue: 'None' })}
                      </Text>
                      <Text style={[styles.pickerBrand, { color: colors.mutedFg }]} numberOfLines={1}>
                        {t('stylist.omitCategory', { defaultValue: 'Remove from outfit' })}
                      </Text>
                    </TouchableOpacity>
                  );
                }

                const img = resolveSlotItemImage(item);
                return (
                  <TouchableOpacity
                    style={[styles.pickerItemCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                    onPress={() => handleSelectPickerItem(item)}
                  >
                    <View style={[styles.pickerImgWrap, { backgroundColor: colors.cardOffWhite }]}>
                      {img ? (
                        <Image source={{ uri: img }} style={styles.pickerImg} resizeMode="contain" />
                      ) : (
                        <Lucide.Shirt size={28} color={colors.mutedFg} />
                      )}
                    </View>
                    <Text style={[styles.pickerItemName, { color: colors.foreground }]} numberOfLines={1}>
                      {item.name || item.title || 'Item'}
                    </Text>
                    <Text style={[styles.pickerBrand, { color: colors.mutedFg }]} numberOfLines={1}>
                      {item.brand || item.category || ''}
                    </Text>
                  </TouchableOpacity>
                );
              }}
            />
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
  canvasHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
  },
  canvasTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.md + 1,
  },
  canvasSubtitle: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs - 1,
    marginTop: 2,
  },
  shuffleAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.full,
  },
  shuffleAllText: {
    color: '#FFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  slotsContainer: {
    gap: spacing.sm,
  },
  slotCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm + 2,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    gap: spacing.sm,
  },
  slotMainTouch: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  slotImageWrap: {
    width: 60,
    height: 60,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotImg: {
    width: '85%',
    height: '85%',
  },
  slotInfoCol: {
    flex: 1,
    gap: 2,
  },
  slotRoleText: {
    fontFamily: fonts.bodyBold,
    fontSize: 9,
    letterSpacing: 0.8,
  },
  slotItemName: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
  },
  slotBrandText: {
    fontFamily: fonts.body,
    fontSize: 10,
  },
  slotActionsCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  lockBtn: {
    padding: 7,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  swapBtn: {
    padding: 7,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  bottomActionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  saveLookBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: radii.full,
  },
  saveLookBtnText: {
    color: '#FFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
  },
  plannerPaneCard: {
    borderRadius: radii['2xl'],
    padding: spacing.md,
    borderWidth: 1,
    gap: spacing.md,
    ...shadows.sm,
  },
  paneTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  paneShareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  paneShareText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  pane3DPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.full,
    backgroundColor: '#111315',
  },
  pane3DPillText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  stageBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderRadius: radii.xl,
    direction: 'ltr',
  },
  avatarModeSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
    zIndex: 40,
  },
  avatarModeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  avatarModeBtnText: {
    fontSize: 11,
    fontFamily: fonts.bodyMedium,
  },
  avatarViewport: {
    width: 240,
    height: 410,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    direction: 'ltr',
  },
  realBodyPhoto: {
    width: 210,
    height: 400,
    position: 'absolute',
    top: 5,
    zIndex: 1,
  },
  garmentImg: {
    width: '100%',
    height: '100%',
  },
  garmentHeadwear: {
    position: 'absolute',
    top: 4,
    left: 82,
    width: 76,
    height: 76,
    zIndex: 30,
    direction: 'ltr',
  },
  garmentGlasses: {
    position: 'absolute',
    top: 44,
    left: 96,
    width: 48,
    height: 22,
    zIndex: 28,
    direction: 'ltr',
  },
  garmentDress: {
    position: 'absolute',
    top: 62,
    left: 24,
    width: 192,
    height: 240,
    zIndex: 20,
    direction: 'ltr',
  },
  garmentTop: {
    position: 'absolute',
    top: 60,
    left: 28,
    width: 184,
    height: 150,
    zIndex: 20,
    direction: 'ltr',
  },
  garmentBottom: {
    position: 'absolute',
    top: 158,
    left: 48,
    width: 144,
    height: 165,
    zIndex: 10,
    direction: 'ltr',
  },
  garmentBelt: {
    position: 'absolute',
    top: 156,
    left: 62,
    width: 116,
    height: 22,
    zIndex: 21,
    direction: 'ltr',
  },
  garmentOuterwear: {
    position: 'absolute',
    top: 58,
    left: 18,
    width: 204,
    height: 168,
    zIndex: 22,
    direction: 'ltr',
  },
  garmentShoes: {
    position: 'absolute',
    bottom: 2,
    left: 40,
    width: 160,
    height: 68,
    zIndex: 15,
    direction: 'ltr',
  },
  garmentAccessory: {
    position: 'absolute',
    top: 64,
    left: 86,
    width: 68,
    height: 68,
    zIndex: 25,
    direction: 'ltr',
  },
  garmentBag: {
    position: 'absolute',
    top: 165,
    left: 145,
    width: 80,
    height: 88,
    zIndex: 25,
    direction: 'ltr',
  },
  paneOutfitTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.lg,
    letterSpacing: -0.3,
  },
  segmentedWrap: {
    flexDirection: 'row',
    borderRadius: radii.full,
    padding: 3,
    maxWidth: 280,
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
  panePiecesList: {
    gap: spacing.xs + 2,
  },
  panePieceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing.sm,
  },
  panePieceThumbWrap: {
    width: 42,
    height: 42,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  panePieceThumb: {
    width: '90%',
    height: '90%',
  },
  panePieceInfo: {
    flex: 1,
    gap: 2,
  },
  panePieceRole: {
    fontFamily: fonts.bodyBold,
    fontSize: 9.5,
    letterSpacing: 0.5,
  },
  panePieceName: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.sm,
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
  },
  barTrack: {
    height: 8,
    borderRadius: radii.full,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: radii.full,
  },
  savedSection: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  savedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  savedHeaderTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.md + 1,
  },
  savedCountBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  savedCountText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  savedEmptyCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  emptyHintText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    textAlign: 'center',
  },
  savedGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  savedCard: {
    width: '48.5%',
    borderRadius: radii.xl,
    borderWidth: 1,
    overflow: 'hidden',
    padding: spacing.sm,
    gap: spacing.xs,
  },
  savedCollageWrap: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: radii.lg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  savedCollageGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: '100%',
    height: '100%',
    padding: 4,
  },
  savedCollageCell: {
    width: '50%',
    height: '50%',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 2,
  },
  savedCollageImg: {
    width: '100%',
    height: '100%',
  },
  savedCardMeta: {
    gap: 2,
    paddingHorizontal: 2,
  },
  savedCardName: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
  },
  savedCardPieces: {
    fontFamily: fonts.body,
    fontSize: 11,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderTopWidth: 1,
    maxHeight: '75%',
    padding: spacing.md,
    gap: spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: spacing.xs,
  },
  modalTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.md,
  },
  pickerList: {
    gap: spacing.sm,
    paddingBottom: spacing.xl,
  },
  pickerItemCard: {
    flex: 1,
    borderRadius: radii.md,
    padding: spacing.sm,
    borderWidth: 1,
    alignItems: 'center',
    gap: 2,
  },
  pickerImgWrap: {
    width: 65,
    height: 65,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerImg: {
    width: '90%',
    height: '90%',
  },
  pickerItemName: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
    marginTop: 2,
  },
  pickerBrand: {
    fontFamily: fonts.body,
    fontSize: 9.5,
  },
  aestheticBanner: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: '#FCD34D',
    backgroundColor: '#FFFBEB',
    padding: spacing.md,
    gap: spacing.xs,
  },
  aestheticHeaderRow: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  aestheticHeading: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
    color: '#92400E',
  },
  aestheticBody: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    color: '#78350F',
    lineHeight: 18,
  },
  aestheticAction: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
    color: '#92400E',
  },
  swapChipsRow: {
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: 4,
  },
  swapChipsLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    color: '#92400E',
  },
  swapChipBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: radii.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  swapChipText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    color: '#92400E',
    maxWidth: 140,
  },
});
