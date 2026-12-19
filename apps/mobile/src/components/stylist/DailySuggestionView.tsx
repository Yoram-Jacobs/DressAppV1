/**
 * apps/mobile/src/components/stylist/DailySuggestionView.tsx
 *
 * Daily Suggestion & Scheduled Outfits Monthly Calendar View.
 * Complete parity with apps/web/src/pages/Stylist.jsx Daily Suggestion tab:
 *   - Scheduler & Push Reminders status summary card with Edit button
 *   - Interactive Monthly Calendar Grid (Today button, Month switcher, 7-day grid)
 *   - Mini avatar thumbnails on calendar day cards displaying the complete layered outfit (Top, Bottom, Shoes, etc.)
 *   - Real user location & real closet items (zero hallucinated data)
 *   - Touching an outfit card directly launches the Virtual Try On screen
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  I18nManager,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import { useClosetStore, useUserStore, useOutfitStore, useDailySuggestionsStore, outfitStore } from '@mobile/lib/stores';
import { labelForDressCode } from '@mobile/lib/taxonomy';
import { getItemImageUrl, resolveImageUrl } from '@mobile/lib/imageUtils';
import { api } from '@mobile/lib/api';
import { useTierLimits } from '@mobile/hooks/useTierLimits';
import { DressingRoom3DModal } from '@mobile/components/stylist/DressingRoom3DModal';
import { OutfitAestheticNotice } from '@mobile/components/stylist/OutfitAestheticNotice';

interface DailySuggestionViewProps {
  onTryOn?: (outfit: any) => void;
  onEditInPlanner?: (
    proposal: any,
    dateStr: string,
    swapTargets?: Array<{ slotType: string; closetItemId?: string; index: number }>
  ) => void;
}

// ─── Slot Resolution Helper (Multilingual + Category Priority) ─────────────

const resolveSlot = (role?: string, category?: string, name?: string, closetItem?: any): string => {
  const cCat = (closetItem?.category || '').toLowerCase().trim();
  const cSub = (closetItem?.sub_category || closetItem?.subcategory || closetItem?.item_type || '').toLowerCase().trim();
  const r = (role || category || '').toLowerCase().trim().replace(/[\s_-]+/g, '_');
  const n = `${name || ''} ${closetItem?.name || ''} ${closetItem?.title || ''}`.toLowerCase().trim();

  // 1. Footwear / Shoes (Checked first so shoes/sneakers are never mistaken for tops or accessories)
  if (
    cCat.includes('footwear') || cCat.includes('shoe') || cSub.includes('shoe') || cSub.includes('sneaker') ||
    r.includes('shoe') || r.includes('footwear') || r.includes('sneaker') || r.includes('boot') || r.includes('sandal') || r.includes('heel') ||
    n.includes('shoes') || n.includes('sneakers') || n.includes('boots') || n.includes('sandals') || n.includes('heels') ||
    n.includes('נעליים') || n.includes('סניקרס') || n.includes('סנדלים') || n.includes('מגפיים') || n.includes('עקבים') || n.includes('כפכפים') ||
    n.includes('حذاء') || n.includes('أحذية') || n.includes('صندل') || n.includes('بوت')
  ) {
    return 'shoes';
  }

  // 2. Headwear
  if (
    cCat.includes('headwear') || cCat.includes('hat') || cSub.includes('hat') || cSub.includes('cap') ||
    r.includes('headwear') || r.includes('hat') || r.includes('cap') || r.includes('beanie') ||
    n.includes('hat') || n.includes('cap') || n.includes('beanie') || n.includes('bandana') || n.includes('beret') ||
    n.includes('כובע') || n.includes('בנדנה') || n.includes('קסקט') || n.includes('קובע') || n.includes('ברט') || n.includes('قبعة')
  ) {
    return 'headwear';
  }

  // 3. Glasses / Eyewear
  if (
    cCat.includes('glasses') || cCat.includes('eyewear') || cSub.includes('glasses') ||
    r.includes('glass') || r.includes('sunglass') || r.includes('eyewear') ||
    n.includes('glasses') || n.includes('sunglasses') || n.includes('משקפיים') || n.includes('משקפי שמש') || n.includes('نظارات')
  ) {
    return 'glasses';
  }

  // 4. Dress / One-piece
  if (
    cCat.includes('dress') || cCat.includes('gown') || cCat.includes('jumpsuit') || cSub.includes('dress') ||
    r.includes('dress') || r.includes('gown') || r.includes('jumpsuit') ||
    n.includes('dress') || n.includes('gown') || n.includes('jumpsuit') || n.includes('שמלה') || n.includes('אוברול') || n.includes('סרבל') || n.includes('فستان')
  ) {
    return 'dress';
  }

  // 5. Outerwear / Jackets / Hoodies
  if (
    cCat.includes('outerwear') || cCat.includes('jacket') || cCat.includes('coat') || cSub.includes('jacket') || cSub.includes('coat') ||
    r.includes('outerwear') || r.includes('jacket') || r.includes('coat') || r.includes('blazer') || r.includes('hoodie') || r.includes('cardigan') ||
    n.includes('jacket') || n.includes('coat') || n.includes('blazer') || n.includes('hoodie') || n.includes('cardigan') ||
    n.includes('מעיל') || n.includes('ז\'קט') || n.includes('ג\'קט') || n.includes('בלייזר') || n.includes('קרדיגן') || n.includes('סווטשירט') ||
    n.includes('سترة') || n.includes('معطف') || n.includes('جاكيت')
  ) {
    return 'outerwear';
  }

  // 6. Bottoms / Pants / Shorts / Skirts
  if (
    cCat.includes('bottom') || cCat.includes('pant') || cCat.includes('short') || cSub.includes('pant') || cSub.includes('short') || cSub.includes('skirt') || cSub.includes('jean') ||
    r.includes('bottom') || r.includes('pant') || r.includes('short') || r.includes('jean') || r.includes('skirt') || r.includes('trouser') ||
    n.includes('pants') || n.includes('shorts') || n.includes('jeans') || n.includes('skirt') || n.includes('trousers') || n.includes('cargo') ||
    n.includes('מכנסיים') || n.includes('שורטס') || n.includes('חצאית') || n.includes('ברמודה') || n.includes('ג\'ינס') || n.includes('טייץ') ||
    n.includes('بنطال') || n.includes('سروال') || n.includes('تنورة') || n.includes('شورت')
  ) {
    return 'bottom';
  }

  // 7. Belt
  if (cCat.includes('belt') || cSub.includes('belt') || r.includes('belt') || n.includes('belt') || n.includes('חגורה') || n.includes('חגורת') || n.includes('حزام')) {
    return 'belt';
  }

  // 8. Bag
  if (
    cCat.includes('bag') || cSub.includes('bag') || cSub.includes('tote') || cSub.includes('purse') ||
    r.includes('bag') || r.includes('purse') || r.includes('backpack') ||
    n.includes('bag') || n.includes('purse') || n.includes('backpack') || n.includes('tote') || n.includes('clutch') ||
    n.includes('תיק') || n.includes('תרמיל') || n.includes('ארנק') || n.includes('حقيبة')
  ) {
    return 'bag';
  }

  // 9. Tops
  if (
    cCat.includes('top') || cCat.includes('shirt') || cSub.includes('shirt') || cSub.includes('tee') || cSub.includes('top') ||
    r.includes('top') || r.includes('upper') || r.includes('shirt') || r.includes('tee') || r.includes('blouse') || r.includes('polo') ||
    n.includes('shirt') || n.includes('tee') || n.includes('t-shirt') || n.includes('top') || n.includes('polo') || n.includes('blouse') || n.includes('tank') ||
    n.includes('חולצה') || n.includes('טי שירט') || n.includes('גופייה') || n.includes('פולו') || n.includes('סוודר') || n.includes('قميص') || n.includes('تي شيرت')
  ) {
    return 'top';
  }

  return 'accessory';
};

// ─── Mini Avatar Outfit Component (Layered Outfit on Silhouette or Photo) ────

function MiniAvatarOutfit({
  outfit,
  closetItems,
  skinColor = '#C68642',
  bodyPhotoUrl,
}: {
  outfit: any;
  closetItems: any[];
  skinColor?: string;
  bodyPhotoUrl?: string | null;
}) {
  const garments = outfit?.garments || outfit?.items || [];
  const resolvedBodyPhoto = resolveImageUrl(bodyPhotoUrl);

  const pieceMap = useMemo(() => {
    const map: Record<string, string | null> = {
      headwear: null,
      top: null,
      bottom: null,
      shoes: null,
      outerwear: null,
      dress: null,
    };
    for (const g of garments) {
      const targetId = g?.id || g?._id || g?.closet_item_id || g?.clothing_id;
      let closetItem: any = closetItems.find(
        (it: any) => it && (it.id === targetId || it._id === targetId || String(it.id) === String(targetId))
      );
      if (!closetItem && (g.title || g.description)) {
        const titleStr = (g.title || g.description || '').toLowerCase();
        closetItem = closetItems.find(
          (it: any) => it && (it.title || it.name || '').toLowerCase() === titleStr
        );
      }
      const slot = resolveSlot(g.role, g.category, g.name, closetItem);
      const rawUrl =
        (closetItem && getItemImageUrl(closetItem)) ||
        closetItem?.reconstructed_image_url ||
        closetItem?.reconstruct_image_url ||
        g.reconstructed_image_url ||
        closetItem?.clean_image_url ||
        g.clean_image_url ||
        closetItem?.cutout_url ||
        closetItem?.thumbnail_data_url ||
        g.thumbnail_data_url ||
        closetItem?.image_url ||
        g.image_url;
      const url = resolveImageUrl(rawUrl);
      if (url && slot in map && !map[slot]) {
        map[slot] = url;
      }
    }
    return map;
  }, [garments, closetItems]);

  return (
    <View style={miniStyles.avatarWrap}>
      {resolvedBodyPhoto ? (
        <Image
          source={{ uri: resolvedBodyPhoto }}
          style={miniStyles.photoAvatar}
          resizeMode="contain"
        />
      ) : (
        <>
          {/* Silhouette Head */}
          <View style={[miniStyles.head, { backgroundColor: skinColor }]} />
          {/* Silhouette Torso */}
          <View style={[miniStyles.torso, { backgroundColor: skinColor }]} />
          {/* Silhouette Legs */}
          <View style={miniStyles.legsRow}>
            <View style={[miniStyles.leg, { backgroundColor: skinColor }]} />
            <View style={[miniStyles.leg, { backgroundColor: skinColor }]} />
          </View>
        </>
      )}

      {/* Layered Cutouts */}
      {pieceMap.dress ? (
        <Image source={{ uri: pieceMap.dress }} style={miniStyles.dressImg} resizeMode="contain" />
      ) : (
        <>
          {pieceMap.top && (
            <Image source={{ uri: pieceMap.top }} style={miniStyles.topImg} resizeMode="contain" />
          )}
          {pieceMap.bottom && (
            <Image source={{ uri: pieceMap.bottom }} style={miniStyles.bottomImg} resizeMode="contain" />
          )}
        </>
      )}

      {pieceMap.outerwear && (
        <Image source={{ uri: pieceMap.outerwear }} style={miniStyles.outerwearImg} resizeMode="contain" />
      )}

      {pieceMap.shoes && (
        <Image source={{ uri: pieceMap.shoes }} style={miniStyles.shoesImg} resizeMode="contain" />
      )}

      {pieceMap.headwear && (
        <Image source={{ uri: pieceMap.headwear }} style={miniStyles.headwearImg} resizeMode="contain" />
      )}
    </View>
  );
}

const miniStyles = StyleSheet.create({
  avatarWrap: {
    width: 34,
    height: 48,
    alignItems: 'center',
    position: 'relative',
    justifyContent: 'flex-start',
    direction: 'ltr',
  },
  photoAvatar: {
    width: 34,
    height: 48,
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 1,
  },
  head: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    position: 'absolute',
    top: 2,
    left: 12.5,
    zIndex: 1,
    direction: 'ltr',
  },
  torso: {
    width: 14,
    height: 16,
    borderRadius: 2,
    position: 'absolute',
    top: 11,
    left: 10,
    zIndex: 1,
    direction: 'ltr',
  },
  legsRow: {
    width: 11,
    height: 18,
    position: 'absolute',
    top: 27,
    left: 11.5,
    flexDirection: 'row',
    justifyContent: 'space-between',
    zIndex: 1,
    direction: 'ltr',
  },
  leg: {
    width: 4,
    height: 18,
    borderRadius: 2,
  },
  headwearImg: {
    width: 16,
    height: 10,
    position: 'absolute',
    top: 0,
    left: 9,
    zIndex: 10,
    direction: 'ltr',
  },
  topImg: {
    width: 24,
    height: 18,
    position: 'absolute',
    top: 9,
    left: 5,
    zIndex: 5,
    direction: 'ltr',
  },
  outerwearImg: {
    width: 26,
    height: 20,
    position: 'absolute',
    top: 8,
    left: 4,
    zIndex: 6,
    direction: 'ltr',
  },
  bottomImg: {
    width: 18,
    height: 22,
    position: 'absolute',
    top: 21,
    left: 8,
    zIndex: 4,
    direction: 'ltr',
  },
  dressImg: {
    width: 22,
    height: 30,
    position: 'absolute',
    top: 9,
    left: 6,
    zIndex: 5,
    direction: 'ltr',
  },
  shoesImg: {
    width: 18,
    height: 10,
    position: 'absolute',
    bottom: 0,
    left: 8,
    zIndex: 7,
    direction: 'ltr',
  },
});

// ─── Calendar helper functions (identical to web) ───────────────────────────

const getWeekdayName = (day: string, locale: string): string => {
  const days: Record<string, number> = {
    monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, sunday: 0,
  };
  const date = new Date(2026, 4, 24 + (days[day.toLowerCase()] ?? 0));
  try {
    return new Intl.DateTimeFormat(locale || 'en', { weekday: 'long' }).format(date);
  } catch {
    return day;
  }
};

const getWeekdayShortName = (dayIndex: number, locale: string): string => {
  const date = new Date(2026, 4, 24 + dayIndex); // May 24, 2026 is Sunday
  try {
    return new Intl.DateTimeFormat(locale || 'en', { weekday: 'short' }).format(date);
  } catch {
    const fallback = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    return fallback[dayIndex] || '';
  }
};

const formatLocalDate = (date: Date): string => {
  if (!date) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getDaysInMonth = (date: Date) => {
  const year = date.getFullYear();
  const month = date.getMonth();

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const days: Array<{ date: Date; isCurrentMonth: boolean }> = [];
  const startDayOfWeek = firstDay.getDay();

  // Padding days from the previous month
  for (let i = startDayOfWeek - 1; i >= 0; i--) {
    const d = new Date(year, month, -i);
    days.push({ date: d, isCurrentMonth: false });
  }

  // Days of the current month
  for (let i = 1; i <= lastDay.getDate(); i++) {
    const d = new Date(year, month, i);
    days.push({ date: d, isCurrentMonth: true });
  }

  // Padding days from next month to make a complete 42-day (6-row) grid
  const remaining = 42 - days.length;
  for (let i = 1; i <= remaining; i++) {
    const d = new Date(year, month + 1, i);
    days.push({ date: d, isCurrentMonth: false });
  }

  return days;
};

const getFrequencyLabel = (freq: string | undefined, weekday: string | undefined, lang: string, t: any): string => {
  if (!freq) return '';
  switch (freq) {
    case 'everyday':
      return t('pages.admin.daily_utc', { defaultValue: 'Everyday' }).split(' ')[0].replace(':', '');
    case 'every_other_day':
      return t('profile.everyOtherDay', { defaultValue: 'Every Other Day' });
    case 'twice_a_week':
      return t('profile.twiceAWeek', { defaultValue: 'Twice a Week' });
    case 'on_weekday': {
      const dayName = getWeekdayName(weekday || 'monday', lang);
      return `${t('profile.onWeekday', { defaultValue: 'On' })} ${dayName}`;
    }
    default:
      return freq;
  }
};

const getStyleLabel = (styleOpt: string | undefined, customStyle: string | undefined, t: any): string => {
  if (!styleOpt) return '';
  if (styleOpt === 'tags') {
    return customStyle || labelForDressCode('tags', t);
  }
  if (styleOpt === 'custom') {
    return customStyle || t('credits.custom', { defaultValue: 'Custom' });
  }
  return labelForDressCode(styleOpt, t);
};

export function DailySuggestionView({ onTryOn, onEditInPlanner }: DailySuggestionViewProps) {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const navigation = useNavigation<any>();
  const isRtl = I18nManager.isRTL;

  const { items: closetItems } = useClosetStore({ prewarm: true });
  const { user, avatarParams } = useUserStore();
  const { items: outfits } = useOutfitStore({ prewarm: true });
  const {
    suggestion: dailyProposal,
    loading: dailyLoading,
    generate: generateDaily,
    act: actDaily,
    prewarm: prewarmDaily,
  } = useDailySuggestionsStore();

  const { isFree } = useTierLimits();
  const [generatingDaily, setGeneratingDaily] = useState(false);
  const [currentCalendarMonth, setCurrentCalendarMonth] = useState<Date>(new Date());
  const [isSelectingSwapPieces, setIsSelectingSwapPieces] = useState(false);
  const [selectedSwapKeys, setSelectedSwapKeys] = useState<string[]>([]);
  const [show3DModal, setShow3DModal] = useState(false);

  useEffect(() => {
    prewarmDaily().catch(() => {});
  }, [prewarmDaily]);

  // Format month name header
  const monthHeader = useMemo(() => {
    try {
      return currentCalendarMonth.toLocaleString(i18n.language || 'en', {
        month: 'long',
        year: 'numeric',
      });
    } catch {
      return currentCalendarMonth.toDateString();
    }
  }, [currentCalendarMonth, i18n.language]);

  // Calendar cells
  const calendarDays = useMemo(() => {
    return getDaysInMonth(currentCalendarMonth);
  }, [currentCalendarMonth]);

  const todayStr = useMemo(() => formatLocalDate(new Date()), []);

  // Helper to find outfit for a specific date
  const getOutfitForDate = useCallback(
    (dateStr: string) => {
      return outfits.find((o) => {
        const uDate = o.usage?.date || (o.created_at ? o.created_at.split('T')[0] : '');
        return uDate === dateStr;
      });
    },
    [outfits]
  );

  const activeProposal = useMemo(() => {
    if (
      dailyProposal &&
      ((dailyProposal.items && dailyProposal.items.length > 0) ||
        (dailyProposal.garments && dailyProposal.garments.length > 0))
    ) {
      return dailyProposal;
    }
    return null;
  }, [dailyProposal]);

  const proposalDate = activeProposal?.date || todayStr;
  const isTomorrow = proposalDate > todayStr;
  const targetOutfit = useMemo(() => getOutfitForDate(proposalDate), [getOutfitForDate, proposalDate]);

  useEffect(() => {
    setIsSelectingSwapPieces(false);
    setSelectedSwapKeys([]);
  }, [activeProposal?.id, targetOutfit?.id]);

  const activeDailyGarments = useMemo(
    () => targetOutfit?.garments || targetOutfit?.items || activeProposal?.items || activeProposal?.garments || [],
    [targetOutfit, activeProposal]
  );

  const [evaluatedAesthetics, setEvaluatedAesthetics] = useState<any>(null);

  useEffect(() => {
    if (!activeDailyGarments || activeDailyGarments.length < 2) {
      setEvaluatedAesthetics(null);
      return;
    }
    const baseEval = targetOutfit?.aesthetic_evaluation || activeProposal?.aesthetic_evaluation;
    const hasExistingReps =
      baseEval?.suggested_replacements &&
      Object.values(baseEval.suggested_replacements).some((arr: any) => Array.isArray(arr) && arr.length > 0);
    if (baseEval && (!Array.isArray(baseEval.issues) || baseEval.issues.length === 0 || hasExistingReps)) {
      setEvaluatedAesthetics(baseEval);
      return;
    }
    let cancelled = false;
    const itemsPayload = activeDailyGarments.map((g: any) => {
      const cid = g?.closet_item_id || g?.id;
      const ci = closetItems.find((c: any) => c && (c.id === cid || c._id === cid));
      return {
        id: cid ? String(cid) : undefined,
        closet_item_id: cid ? String(cid) : undefined,
        role: g?.role || ci?.category,
        category: ci?.category || g?.category,
        sub_category: ci?.sub_category || g?.sub_category,
        title: ci?.title || ci?.name || g?.title || g?.name,
        color: ci?.color || g?.color,
        pattern: ci?.pattern || g?.pattern,
        material: ci?.material || g?.material,
        fit: (ci as any)?.fit,
        dress_code: ci?.dress_code || g?.dress_code,
        tags: Array.isArray(ci?.tags) ? ci.tags : undefined,
      };
    });
    api
      .evaluateOutfit({
        items: itemsPayload,
        occasion: targetOutfit?.occasion || targetOutfit?.prompt || 'daily',
        weather: targetOutfit?.weather || undefined,
        include_replacements: true,
      })
      .then((res: any) => {
        if (!cancelled && res) setEvaluatedAesthetics(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeDailyGarments, closetItems, targetOutfit, activeProposal]);

  const handleDailyReplaceItem = useCallback(
    async (targetRole: string, rep: any, issue?: any) => {
      const repId = String(rep?.closet_item_id || rep?.id || '').trim();
      if (!repId) return;
      const fullItem = closetItems.find((c: any) => c && (String(c.id) === repId || String(c._id) === repId));
      const isBaseAdd =
        targetRole === 'top' &&
        (rep?.action_type === 'add' || issue?.code === 'missing_base_layer' || issue?.code === 'wool_without_base_layer');
      const working = activeDailyGarments.map((g: any) => {
        const cid = String(g?.closet_item_id || g?.id || '');
        return { ...g, id: cid || g?.id, closet_item_id: cid || g?.closet_item_id, role: g?.role || 'item' };
      });
      const newEntry = {
        id: repId,
        closet_item_id: repId,
        role: targetRole,
        title: fullItem?.title || fullItem?.name || rep?.name || 'Garment',
        image_url: (fullItem && getItemImageUrl(fullItem)) || rep?.image_url || '',
      };
      let nextGarments: any[];
      if (isBaseAdd) {
        nextGarments = working
          .filter((g: any) => String(g.closet_item_id || g.id || '') !== repId)
          .map((g: any) => {
            const gRole = String(g.role || '').toLowerCase();
            const cDoc = closetItems.find((c: any) => c && String(c.id) === String(g.closet_item_id || g.id)) || g;
            const txt = `${cDoc?.category || ''} ${cDoc?.sub_category || ''} ${cDoc?.title || ''} ${cDoc?.name || ''}`.toLowerCase();
            if (gRole === 'top' && /(hoodie|sweatshirt|sweater|cardigan|pullover|fleece|vest|jacket|coat|blazer|קפוצ'ון|סווטשירט|סוודר|קרדיגן|מעיל|בלייזר)/.test(txt)) {
              return { ...g, role: 'outerwear' };
            }
            return g;
          });
        nextGarments.push({ ...newEntry, role: 'top' });
      } else {
        const replacesId = rep?.replaces_item_id ? String(rep.replaces_item_id) : '';
        const affectedSet = new Set((issue?.affected_item_ids || []).map(String));
        let idx = replacesId ? working.findIndex((g: any) => String(g.closet_item_id || g.id || '') === replacesId) : -1;
        if (idx === -1 && affectedSet.size > 0) {
          idx = working.findIndex((g: any) => affectedSet.has(String(g.closet_item_id || g.id || '')));
        }
        if (idx === -1) {
          idx = working.findIndex((g: any) => String(g.role || '').toLowerCase() === String(targetRole).toLowerCase());
        }
        if (idx !== -1 && rep?.action_type !== 'add') {
          nextGarments = working.map((g: any, i: number) => (i === idx ? newEntry : g));
        } else {
          nextGarments = [...working.filter((g: any) => String(g.closet_item_id || g.id || '') !== repId), newEntry];
        }
      }
      try {
        if (targetOutfit?.id) {
          const updated = await api.updateSavedOutfit(targetOutfit.id, {
            garments: nextGarments.map((g: any) => ({
              closet_item_id: g.closet_item_id,
              role: g.role,
              title: g.title,
              image_url: g.image_url,
            })),
          });
          if (updated) {
            outfitStore.upsert(updated);
            if (updated.aesthetic_evaluation) setEvaluatedAesthetics(updated.aesthetic_evaluation);
          }
        } else if (activeProposal?.id && typeof api.updateDailyProposal === 'function') {
          const updatedProp = await api.updateDailyProposal(activeProposal.id, {
            items: nextGarments.map((g: any) => ({
              id: g.closet_item_id,
              closet_item_id: g.closet_item_id,
              role: ['outerwear', 'dress', 'top', 'bottom', 'shoes'].includes(g.role) ? g.role : 'accessory',
            })),
          });
          if (updatedProp?.aesthetic_evaluation) setEvaluatedAesthetics(updatedProp.aesthetic_evaluation);
        }
      } catch (err: any) {
        Alert.alert(t('common.error', { defaultValue: 'Error' }), err?.message || t('aesthetics.itemReplaceFailed', { defaultValue: 'Failed to update outfit piece.' }));
      }
    },
    [activeDailyGarments, closetItems, targetOutfit, activeProposal, t]
  );

  const dailyOutfitItemsMap = useMemo(() => {
    const map: Record<string, any> = {};
    activeDailyGarments.forEach((g: any) => {
      const cid = g?.closet_item_id || g?.id;
      const cItem = closetItems.find((it: any) => it && (it.id === cid || it._id === cid));
      const slot = resolveSlot(g.role, g.category, g.name, cItem);
      const rawUrl =
        (cItem && getItemImageUrl(cItem)) ||
        cItem?.reconstructed_image_url ||
        cItem?.clean_image_url ||
        g.image_url ||
        g.clean_image_url ||
        cItem?.image_url;
      const resolvedUrl = resolveImageUrl(rawUrl);
      map[slot] = {
        ...(cItem || {}),
        ...(g || {}),
        id: cid || g?.id,
        closet_item_id: cid,
        name: g?.name || g?.title || cItem?.name || cItem?.title || slot,
        title: g?.title || g?.name || cItem?.title || cItem?.name || slot,
        url: resolvedUrl,
        image_url: resolvedUrl,
        clean_image_url: resolveImageUrl(cItem?.clean_image_url || g?.clean_image_url) || resolvedUrl,
        reconstructed_image_url: resolveImageUrl(cItem?.reconstructed_image_url || g?.reconstructed_image_url),
      };
    });
    return map;
  }, [activeDailyGarments, closetItems]);

  const toPlannerSlotType = useCallback((resolvedSlot: string): string => {
    if (resolvedSlot === 'shoes') return 'footwear';
    if (resolvedSlot === 'dress' || resolvedSlot === 'top') return 'top';
    if (resolvedSlot === 'outerwear') return 'outerwear';
    if (resolvedSlot === 'bottom') return 'bottom';
    return 'accessories';
  }, []);

  const handleConfirmSwapSelected = useCallback(() => {
    const sourceProp = activeProposal || targetOutfit;
    if (!sourceProp || selectedSwapKeys.length === 0) return;
    const swapTargets = selectedSwapKeys
      .map((pieceKey) => {
        const idx = parseInt(pieceKey.split(':')[0], 10);
        const g = activeDailyGarments[idx];
        if (!g) return null;
        const cid = g?.closet_item_id || g?.id;
        const cItem = closetItems.find((it: any) => it && (it.id === cid || it._id === cid));
        const slotType = toPlannerSlotType(resolveSlot(g.role, g.category, g.name, cItem));
        return {
          slotType,
          closetItemId: cid ? String(cid) : undefined,
          index: idx,
        };
      })
      .filter(Boolean) as Array<{ slotType: string; closetItemId?: string; index: number }>;

    setIsSelectingSwapPieces(false);
    setSelectedSwapKeys([]);
    onEditInPlanner?.(sourceProp, proposalDate, swapTargets);
  }, [activeProposal, targetOutfit, selectedSwapKeys, activeDailyGarments, closetItems, toPlannerSlotType, onEditInPlanner, proposalDate]);

  const formattedProposalDate = useMemo(() => {
    try {
      if (proposalDate) {
        const [y, m, d] = proposalDate.split('-');
        const dateObj = new Date(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10));
        return dateObj.toLocaleDateString(i18n.language || 'en', { month: 'short', day: 'numeric' });
      }
    } catch {}
    return new Date().toLocaleDateString(i18n.language || 'en', { month: 'short', day: 'numeric' });
  }, [proposalDate, i18n.language]);

  const handleNewLook = async () => {
    if (generatingDaily) return;
    setGeneratingDaily(true);
    try {
      const newProp = await generateDaily(true, 'daily', proposalDate);
      if (newProp) {
        Alert.alert(
          t('stylist.title', { defaultValue: 'Your Stylist' }),
          isTomorrow
            ? t('stylist.tomorrowSuggestionRefreshed', { defaultValue: 'Refreshed tomorrow’s suggestion!' })
            : t('stylist.suggestionRefreshed', { defaultValue: 'Refreshed today’s suggestion!' })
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
          isFree
            ? t('credits.insufficientDailyFree', {
                defaultValue:
                  'Each new daily suggestion uses 1 AI credit. Upgrade your plan or wait for your daily credits to replenish.',
              })
            : t('credits.insufficientDailyPaid', {
                defaultValue: 'Insufficient AI credits to generate a new daily suggestion.',
              }),
          [
            { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' },
            {
              text: t('common.upgrade', { defaultValue: 'Upgrade' }),
              onPress: () => navigation.navigate('Pricing'),
            },
          ]
        );
      } else {
        Alert.alert(
          t('common.error', { defaultValue: 'Error' }),
          (typeof detail === 'string' ? detail : detail?.message) ||
            t('common.failedToLoad', { defaultValue: 'Failed to refresh look.' })
        );
      }
    } finally {
      setGeneratingDaily(false);
    }
  };

  const handleWearProposal = async () => {
    if (!activeProposal) return;
    try {
      const targetDate = activeProposal.date || todayStr;
      const rawItems = activeProposal.items || activeProposal.garments || [];
      const savedOutfitBody = {
        name: activeProposal.name || activeProposal.title || (isTomorrow ? "Tomorrow's Look" : "Look of the Day"),
        description: activeProposal.description || (isTomorrow ? "Tomorrow's style suggestion" : "Daily style suggestion"),
        source_workflow: 'scheduled',
        prompt: (user?.scheduler_settings as any)?.style_dress_for || user?.scheduler_settings?.style_option || 'casual',
        garments: rawItems.map((it: any) => {
          const cid = it.closet_item_id || it.id;
          const ci = closetItems.find((c: any) => c && (c.id === cid || c._id === cid));
          return {
            closet_item_id: cid,
            role: it.role || it.category || 'item',
            title: it.name || it.title || it.description || ci?.title || ci?.name || 'Garment',
            image_url: getItemImageUrl(ci) || it.image_url || it.clean_image_url || '',
          };
        }),
        usage: {
          date: targetDate,
          time: '08:00',
        },
        is_fallback: false,
      };

      const saved = await api.saveOutfit(savedOutfitBody);
      if (saved) {
        outfitStore.upsert(saved);
      }
      await actDaily('wear', activeProposal.id, targetDate);
      Alert.alert(
        t('stylist.title', { defaultValue: 'Your Stylist' }),
        isTomorrow
          ? t('stylist.wearTomorrowSuccess', { defaultValue: 'Scheduled look for tomorrow!' })
          : t('stylist.wearTodaySuccess', { defaultValue: 'Scheduled look for today!' })
      );
    } catch (err: any) {
      console.warn('Failed to wear daily proposal:', err);
    }
  };

  // ── Render Monthly Calendar View ──────────────────────────────────────────
  const schedulerEnabled = user?.scheduler_settings?.enabled ?? true;
  const schedulerFreq = getFrequencyLabel(
    user?.scheduler_settings?.frequency || 'everyday',
    user?.scheduler_settings?.weekday,
    i18n.language,
    t
  );
  const schedulerTime = (() => {
    try {
      const tVal = (typeof user?.scheduler_settings?.time === 'string') ? user.scheduler_settings.time : '07:00';
      const [h, m] = tVal.split(':');
      const hInt = parseInt(h, 10) || 7;
      const mStr = m || '00';
      const ampm = hInt >= 12 ? 'PM' : 'AM';
      const h12 = hInt % 12 || 12;
      return `${h12.toString().padStart(2, '0')}:${mStr} ${ampm}`;
    } catch {
      return '07:00 AM';
    }
  })();
  const schedulerStyle = getStyleLabel(
    user?.scheduler_settings?.style_option || 'casual',
    user?.scheduler_settings?.custom_style,
    t
  );

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      {/* 1. Scheduler & Push Reminders Summary Card */}
      <View style={[styles.schedulerCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.schedulerLeft}>
          <View style={[styles.bellCircle, { backgroundColor: 'rgba(31, 111, 107, 0.12)' }]}>
            <Lucide.Bell size={20} color={colors.accent} />
          </View>
          <View style={styles.schedulerTextCol}>
            <Text style={[styles.schedulerTitle, { color: colors.foreground }]}>
              {t('profile.schedulerPushReminders', { defaultValue: 'Scheduler & Push Reminders' })}
            </Text>
            <View style={styles.schedulerStatusRow}>
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: schedulerEnabled ? '#10b981' : colors.mutedFg },
                ]}
              />
              <Text style={[styles.schedulerSubtitle, { color: colors.mutedFg }]}>
                {schedulerEnabled
                  ? `${t('common.enabled', { defaultValue: 'Enabled' })}, ${schedulerFreq}, ${schedulerTime}, ${schedulerStyle}`
                  : t('common.unenabled', { defaultValue: 'Unenabled' })}
              </Text>
            </View>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.editSchedulerBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
          onPress={() => navigation.navigate('MeTab', { screen: 'Profile' })}
          activeOpacity={0.8}
        >
          <Lucide.Pencil size={14} color={colors.foreground} />
          <Text style={[styles.editSchedulerBtnText, { color: colors.foreground }]}>
            {t('common.edit', { defaultValue: 'Edit' })}
          </Text>
        </TouchableOpacity>
      </View>

      {/* 1.5 Today's / Tomorrow's Style Suggestion / Scheduled Outfit Card */}
      {(targetOutfit || activeProposal || dailyLoading) && (
        <View style={[styles.todayCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {/* Header Row */}
          <View style={styles.todayCardHeader}>
            <View style={styles.todayHeaderLeft}>
              <View style={[styles.sparkleCircle, { backgroundColor: 'rgba(31, 111, 107, 0.12)' }]}>
                <Lucide.Sparkles size={18} color={colors.accent} />
              </View>
              <View style={styles.todayTitleCol}>
                <View style={styles.todayTitleBadgeRow}>
                  <Text style={[styles.todayTitleText, { color: colors.foreground }]}>
                    {targetOutfit
                      ? (isTomorrow
                          ? t('calendar.tomorrowOutfit', { defaultValue: "Tomorrow's Scheduled Outfit" })
                          : t('calendar.todayOutfit', { defaultValue: "Today's Scheduled Outfit" }))
                      : (isTomorrow
                          ? t('stylist.tomorrowSuggestionTitle', { defaultValue: "Tomorrow's Style Suggestion" })
                          : t('stylist.todaySuggestionTitle', { defaultValue: "Today's Style Suggestion" }))}
                  </Text>
                  <View style={[styles.dateBadge, { borderColor: colors.border, backgroundColor: colors.background }]}>
                    <Text style={[styles.dateBadgeText, { color: colors.mutedFg }]}>
                      {formattedProposalDate}
                    </Text>
                  </View>
                  {(targetOutfit || activeProposal?.worn) && (
                    <View style={styles.scheduledBadge}>
                      <Text style={styles.scheduledBadgeText}>
                        {t('calendar.scheduled', { defaultValue: 'Scheduled' })}
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={[styles.todaySubtitleText, { color: colors.mutedFg }]} numberOfLines={2}>
                  {targetOutfit
                    ? (targetOutfit.description || targetOutfit.name)
                    : (activeProposal?.description || (isTomorrow
                        ? t('stylist.tomorrowSuggestionSubtitle', { defaultValue: "Curated based on your style profile, tomorrow's weather conditions, and closet harmony." })
                        : t('stylist.todaySuggestionSubtitle', { defaultValue: 'Curated based on your style profile, weather conditions, and closet harmony.' })))}
                </Text>
              </View>
            </View>
          </View>

          {/* Loading state when fetching initially */}
          {dailyLoading && !activeProposal && !targetOutfit ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={[styles.loadingText, { color: colors.mutedFg }]}>
                {isTomorrow
                  ? t('stylist.curatingTomorrowLook', { defaultValue: 'Curating your look for tomorrow...' })
                  : t('stylist.curatingDailyLook', { defaultValue: 'Curating your look for today...' })}
              </Text>
            </View>
          ) : (
            <>
              {/* Piece selection action bar */}
              {isSelectingSwapPieces && activeDailyGarments.length > 0 && (
                <View
                  style={[
                    styles.swapSelectionBar,
                    { backgroundColor: colors.secondary, borderColor: colors.border, flexDirection: isRtl ? 'row-reverse' : 'row' },
                  ]}
                  testID="piece-selection-action-bar"
                >
                  <Text style={[styles.swapSelectionHint, { color: colors.accent }]}>
                    {t('stylist.selectPiecesToSwapHint', { defaultValue: 'Tap one or more pieces to swap:' })}
                  </Text>
                  <View style={[styles.swapSelectionActions, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <TouchableOpacity
                      style={[
                        styles.swapConfirmBtn,
                        {
                          backgroundColor: selectedSwapKeys.length > 0 ? colors.primary : colors.muted,
                          opacity: selectedSwapKeys.length > 0 ? 1 : 0.55,
                        },
                      ]}
                      disabled={selectedSwapKeys.length === 0}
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
                    <TouchableOpacity
                      style={[styles.swapCancelBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
                      onPress={() => {
                        setIsSelectingSwapPieces(false);
                        setSelectedSwapKeys([]);
                      }}
                    >
                      <Text style={[styles.swapCancelBtnText, { color: colors.foreground }]}>
                        {t('common.cancel', { defaultValue: 'Cancel' })}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* Garments Thumbnail Strip */}
              {(() => {
                const itemsToRender = activeDailyGarments;
                if (itemsToRender.length === 0) return null;
                return (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.garmentsRow}
                  >
                    {itemsToRender.map((g: any, idx: number) => {
                      const cid = g.closet_item_id || g.id;
                      const cItem = closetItems.find((it: any) => it && (it.id === cid || it._id === cid));
                      const rawUrl =
                        (cItem && getItemImageUrl(cItem)) ||
                        cItem?.reconstructed_image_url ||
                        cItem?.clean_image_url ||
                        g.image_url ||
                        g.clean_image_url ||
                        cItem?.image_url;
                      const img = resolveImageUrl(rawUrl);
                      const pieceKey = `${idx}:${cid || g?.role || idx}`;
                      const isSelectedForSwap = isSelectingSwapPieces && selectedSwapKeys.includes(pieceKey);

                      return (
                        <TouchableOpacity
                          key={idx}
                          style={[
                            styles.garmentThumbCard,
                            {
                              borderColor: isSelectedForSwap ? colors.primary : colors.border,
                              backgroundColor: isSelectedForSwap ? `${colors.primary}12` : colors.background,
                              borderWidth: isSelectedForSwap ? 1.5 : 1,
                            },
                          ]}
                          onPress={() => {
                            if (isSelectingSwapPieces) {
                              setSelectedSwapKeys((prev) =>
                                prev.includes(pieceKey) ? prev.filter((k) => k !== pieceKey) : [...prev, pieceKey]
                              );
                              return;
                            }
                            if (onTryOn) {
                              onTryOn(targetOutfit || activeProposal);
                            }
                          }}
                          activeOpacity={0.8}
                        >
                          {isSelectingSwapPieces && (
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
                              {isSelectedForSwap && <Lucide.Check size={11} color="#FFFFFF" strokeWidth={3} />}
                            </View>
                          )}
                          <View style={styles.garmentThumbWrap}>
                            {img ? (
                              <Image source={{ uri: img }} style={styles.garmentImg} contentFit="contain" />
                            ) : (
                              <Lucide.Shirt size={20} color={colors.mutedFg} />
                            )}
                          </View>
                          <Text style={[styles.garmentTitle, { color: colors.foreground }]} numberOfLines={1}>
                            {g.name || g.title || cItem?.name || cItem?.title || g.role || 'Item'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                );
              })()}

              {/* Aesthetic Warnings & Wardrobe Gap Notice */}
              <OutfitAestheticNotice
                evaluation={evaluatedAesthetics || targetOutfit?.aesthetic_evaluation || activeProposal?.aesthetic_evaluation}
                compact={true}
                outfitItems={activeDailyGarments}
                closetItems={closetItems}
                onReplaceItem={handleDailyReplaceItem}
              />

              {/* Action Buttons Row */}
              <View style={styles.todayActionsRow}>
                {/* Try On / View on Avatar */}
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                  onPress={() => {
                    if (onTryOn) {
                      onTryOn(targetOutfit || activeProposal);
                    }
                  }}
                  activeOpacity={0.8}
                >
                  <Lucide.Shirt size={14} color={colors.foreground} />
                  <Text style={[styles.actionBtnText, { color: colors.foreground }]}>
                    {t('stylist.tryOnAvatar', { defaultValue: 'Try On' })}
                  </Text>
                </TouchableOpacity>

                {/* Branded 3D Try-On Pill */}
                {activeDailyGarments.length > 0 && (
                  <TouchableOpacity
                    style={styles.pill3DBtn}
                    onPress={() => setShow3DModal(true)}
                    activeOpacity={0.85}
                    testID="daily-3d-tryon-btn"
                  >
                    <Lucide.Box size={14} color="#38BDF8" />
                    <Text style={styles.pill3DBtnText}>
                      {t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
                    </Text>
                  </TouchableOpacity>
                )}

                {/* Edit Pieces (Circle Select -> Planner Swap) */}
                {onEditInPlanner && activeDailyGarments.length > 0 && (
                  <TouchableOpacity
                    style={[
                      styles.actionBtn,
                      isSelectingSwapPieces
                        ? { backgroundColor: `${colors.primary}1A`, borderColor: colors.primary }
                        : { backgroundColor: colors.secondary, borderColor: colors.border },
                    ]}
                    onPress={() => {
                      setSelectedSwapKeys([]);
                      setIsSelectingSwapPieces((prev) => !prev);
                    }}
                    activeOpacity={0.8}
                    testID="daily-edit-pieces-btn"
                  >
                    <Lucide.Pencil size={14} color={isSelectingSwapPieces ? colors.primary : colors.foreground} />
                    <Text
                      style={[
                        styles.actionBtnText,
                        { color: isSelectingSwapPieces ? colors.primary : colors.foreground },
                      ]}
                    >
                      {t('stylist.editPiecesInPlanner', { defaultValue: 'Edit Pieces' })}
                    </Text>
                  </TouchableOpacity>
                )}

                {/* New Look Button */}
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                  onPress={handleNewLook}
                  disabled={generatingDaily}
                  activeOpacity={0.8}
                >
                  {generatingDaily ? (
                    <ActivityIndicator size="small" color={colors.foreground} />
                  ) : (
                    <Lucide.RefreshCw size={14} color={colors.foreground} />
                  )}
                  <Text style={[styles.actionBtnText, { color: colors.foreground }]}>
                    {generatingDaily
                      ? t('common.loading', { defaultValue: 'Loading...' })
                      : t('stylist.refreshSuggestion', { defaultValue: 'New Look' })}
                  </Text>
                </TouchableOpacity>

                {/* Wear Today / Tomorrow Button (if not already scheduled) */}
                {!targetOutfit && activeProposal && (
                  <TouchableOpacity
                    style={[styles.actionBtnPrimary, { backgroundColor: colors.accent }]}
                    onPress={handleWearProposal}
                    activeOpacity={0.8}
                  >
                    <Lucide.CalendarCheck size={14} color="#FFF" />
                    <Text style={styles.actionBtnPrimaryText}>
                      {isTomorrow
                        ? t('stylist.wearTomorrow', { defaultValue: 'Wear Tomorrow' })
                        : t('stylist.wearToday', { defaultValue: 'Wear Today' })}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}
        </View>
      )}

      {/* Fallback empty curate button if no outfit and not loading */}
      {!targetOutfit && !activeProposal && !dailyLoading && (
        <View style={[styles.todayCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.todayCardHeader}>
            <View style={styles.todayHeaderLeft}>
              <View style={[styles.sparkleCircle, { backgroundColor: 'rgba(31, 111, 107, 0.12)' }]}>
                <Lucide.Sparkles size={18} color={colors.accent} />
              </View>
              <View style={styles.todayTitleCol}>
                <Text style={[styles.todayTitleText, { color: colors.foreground }]}>
                  {isTomorrow
                    ? t('stylist.tomorrowSuggestionTitle', { defaultValue: "Tomorrow's Style Suggestion" })
                    : t('stylist.todaySuggestionTitle', { defaultValue: "Today's Style Suggestion" })}
                </Text>
                <Text style={[styles.todaySubtitleText, { color: colors.mutedFg }]}>
                  {isTomorrow
                    ? t('stylist.tomorrowSuggestionSubtitle', { defaultValue: 'Curated for tomorrow based on your style profile, forecasted weather, and calendar events.' })
                    : t('stylist.todaySuggestionSubtitle', { defaultValue: 'Curated based on your style profile, weather conditions, and closet harmony.' })}
                </Text>
              </View>
            </View>
          </View>
          <View style={styles.todayActionsRow}>
            <TouchableOpacity
              style={[styles.actionBtnPrimary, { backgroundColor: colors.accent }]}
              onPress={handleNewLook}
              disabled={generatingDaily}
              activeOpacity={0.8}
            >
              {generatingDaily ? (
                <ActivityIndicator size="small" color="#FFF" />
              ) : (
                <Lucide.Sparkles size={14} color="#FFF" />
              )}
              <Text style={styles.actionBtnPrimaryText}>
                {generatingDaily
                  ? t('common.loading', { defaultValue: 'Loading...' })
                  : isTomorrow
                  ? t('stylist.curateTomorrowLook', { defaultValue: 'Curate Tomorrow’s Look' })
                  : t('stylist.curateTodayLook', { defaultValue: 'Curate Today’s Look' })}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 2. Monthly Scheduled Outfits Calendar Card */}
      <View style={[styles.calendarCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {/* Calendar Navigation Header */}
        <View style={styles.calendarHeaderRow}>
          <TouchableOpacity
            style={[styles.todayBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
            onPress={() => setCurrentCalendarMonth(new Date())}
            activeOpacity={0.8}
          >
            <Text style={[styles.todayBtnText, { color: colors.foreground }]}>
              {t('calendar.todayBtn', { defaultValue: 'Today' })}
            </Text>
          </TouchableOpacity>

          <View style={[styles.monthNavGroup, { borderColor: colors.border }]}>
            <TouchableOpacity
              style={styles.monthNavArrow}
              onPress={() =>
                setCurrentCalendarMonth(
                  (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1)
                )
              }
            >
              <Lucide.ChevronLeft size={16} color={colors.foreground} style={isRtl ? { transform: [{ rotate: '180deg' }] } : undefined} />
            </TouchableOpacity>

            <Text style={[styles.monthNavTitle, { color: colors.foreground }]}>{monthHeader}</Text>

            <TouchableOpacity
              style={styles.monthNavArrow}
              onPress={() =>
                setCurrentCalendarMonth(
                  (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1)
                )
              }
            >
              <Lucide.ChevronRight size={16} color={colors.foreground} style={isRtl ? { transform: [{ rotate: '180deg' }] } : undefined} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Weekday Column Headers */}
        <View style={styles.weekdaysRow}>
          {Array.from({ length: 7 }).map((_, idx) => (
            <Text key={idx} style={[styles.weekdayLabel, { color: colors.mutedFg }]}>
              {getWeekdayShortName(idx, i18n.language)}
            </Text>
          ))}
        </View>

        {/* 42-Cell Monthly Grid (with layered avatar thumbnails) */}
        <View style={styles.calendarGrid}>
          {calendarDays.map(({ date, isCurrentMonth }, idx) => {
            const dayStr = formatLocalDate(date);
            const isToday = dayStr === todayStr;
            const dayOutfit = getOutfitForDate(dayStr);

            return (
              <TouchableOpacity
                key={idx}
                style={[
                  styles.dayCell,
                  {
                    backgroundColor: isToday
                      ? 'rgba(31, 111, 107, 0.08)'
                      : isCurrentMonth
                      ? colors.card
                      : colors.background,
                    borderColor: isToday ? colors.accent : colors.border,
                    borderWidth: isToday ? 1.5 : 1,
                    borderStyle: dayOutfit ? 'solid' : 'dashed',
                    opacity: isCurrentMonth ? 1 : 0.35,
                  },
                ]}
                onPress={() => {
                  if (dayOutfit && onTryOn) {
                    // Touching an outfit directly launches Try-On screen
                    onTryOn(dayOutfit);
                  }
                }}
                activeOpacity={dayOutfit ? 0.7 : 1}
              >
                {/* Day Number */}
                <View style={[styles.dayNumWrap, isToday && { backgroundColor: colors.accent }]}>
                  <Text
                    style={[
                      styles.dayNumText,
                      { color: isToday ? '#FFF' : colors.foreground },
                    ]}
                  >
                    {date.getDate()}
                  </Text>
                </View>

                {/* Day Outfit Avatar Thumbnail / Empty State */}
                <View style={styles.dayThumbArea}>
                  {dayOutfit ? (
                    <MiniAvatarOutfit
                      outfit={dayOutfit}
                      closetItems={closetItems}
                      skinColor={user?.avatar_shape_params?.skinTone || user?.skin_tone || '#C68642'}
                      bodyPhotoUrl={user?.body_photo_url}
                    />
                  ) : null}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <DressingRoom3DModal
        visible={show3DModal}
        onClose={() => setShow3DModal(false)}
        onFallback2D={() => {
          setShow3DModal(false);
          if (onTryOn && (targetOutfit || activeProposal)) {
            onTryOn(targetOutfit || activeProposal);
          }
        }}
        outfit={targetOutfit || activeProposal || null}
        outfitItems={dailyOutfitItemsMap}
        closetItems={closetItems}
        measurements={user?.body_measurements || user?.measurements || avatarParams}
        sex={user?.gender || user?.sex || avatarParams?.gender || 'female'}
        skinColor={user?.skin_tone || avatarParams?.skinTone || avatarParams?.skinColor || '#E0AC69'}
        hair={user?.hair || avatarParams?.hair}
        shapeParams={user?.avatar_shape_params || avatarParams?.shape_params || avatarParams || {}}
        occasion="daily"
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: spacing['2xl'],
  },
  // ── Scheduler Card ────────────────────────────────────────────────────────
  schedulerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
    gap: spacing.sm,
  },
  schedulerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  bellCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  schedulerTextCol: {
    flex: 1,
  },
  schedulerTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.sm,
  },
  schedulerStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  schedulerSubtitle: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
  },
  editSchedulerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  editSchedulerBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  // ── Today's Suggestion Card ───────────────────────────────────────────────
  todayCard: {
    padding: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
    gap: spacing.sm,
  },
  todayCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  todayHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    flex: 1,
  },
  sparkleCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayTitleCol: {
    flex: 1,
  },
  todayTitleBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  todayTitleText: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.sm,
  },
  dateBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  dateBadgeText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 10,
  },
  scheduledBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.full,
    backgroundColor: '#059669',
  },
  scheduledBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    color: '#FFFFFF',
  },
  todaySubtitleText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    marginTop: 3,
    lineHeight: 16,
  },
  loadingBox: {
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
    marginTop: 6,
  },
  garmentsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  garmentThumbCard: {
    alignItems: 'center',
    width: 72,
    padding: 6,
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  garmentThumbWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.03)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginBottom: 4,
  },
  garmentImg: {
    width: 44,
    height: 44,
  },
  garmentTitle: {
    fontFamily: fonts.bodyMedium,
    fontSize: 9,
    textAlign: 'center',
  },
  todayActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
    marginTop: 2,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  actionBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  actionBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.lg,
  },
  actionBtnPrimaryText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
    color: '#FFFFFF',
  },
  // ── Monthly Calendar ──────────────────────────────────────────────────────
  calendarCard: {
    padding: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
  },
  calendarHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  todayBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  todayBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  monthNavGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  monthNavArrow: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
  },
  monthNavTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.xs,
    minWidth: 120,
    textAlign: 'center',
  },
  weekdaysRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  weekdayLabel: {
    width: '14.28%',
    textAlign: 'center',
    fontFamily: fonts.bodyBold,
    fontSize: 9,
    textTransform: 'uppercase',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.28%',
    height: 70,
    padding: 2,
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: radii.xl,
    marginVertical: 2,
  },
  dayNumWrap: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  dayNumText: {
    fontFamily: fonts.bodyBold,
    fontSize: 9,
  },
  dayThumbArea: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gapNoticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: spacing.sm,
  },
  gapNoticeText: {
    flex: 1,
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
    color: '#92400E',
    lineHeight: 17,
  },
  swapSelectionBar: {
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  swapSelectionHint: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 11.5,
  },
  swapSelectionActions: {
    alignItems: 'center',
    gap: 6,
  },
  swapConfirmBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.full,
  },
  swapConfirmBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 11,
  },
  swapCancelBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  swapCancelBtnText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
  },
  pieceSelectCircle: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  pill3DBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.full,
    backgroundColor: '#111315',
  },
  pill3DBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
    color: '#FFFFFF',
  },
});

export default DailySuggestionView;
