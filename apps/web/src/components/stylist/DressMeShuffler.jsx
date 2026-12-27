import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Sparkles,
  Save,
  ImageOff,
  ChevronLeft,
  ChevronRight,
  X,
  CalendarDays,
  Loader2,
  Shirt,
  Layers,
  Footprints,
  ShoppingBag,
  Watch,
  Lock,
  Sparkle
} from 'lucide-react';
import { useStoreState } from '@/lib/createSimpleStore';
import { shufflerUIStore, clearShufflerSlotReplacement } from '@/lib/shufflerUIStore';
import { buildDailyProposalUpdatePayload, buildOutfitSavePayload } from '@/lib/outfitComposition';
import { useClosetItems } from '@/lib/useClosetStore';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import { bestImageUrl } from '@/lib/itemImage';
import { generateDescriptiveOutfitTitle, generateDescriptiveOutfitDescription } from '@/lib/outfitLocalization';
import { labelForRole, labelForDressCode, isMidLayerGarment, isOuterShellGarment, resolveEffectiveCategoryKey } from '@/lib/taxonomy';
import {
  Carousel,
  CarouselContent,
  CarouselItem,
} from '@/components/ui/carousel';
import { ItemFloater } from '@/components/stylist/ItemFloater';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { useDailySuggestionsStore } from '@/lib/dailySuggestionsStore';
import { useAuth } from '@/lib/auth';
import { useLocation as useAppLocation } from '@/lib/location';
import { useOutfitEvaluation } from '@/lib/outfitAesthetics';
import OutfitAestheticNotice from '@/components/stylist/OutfitAestheticNotice';

const DRESS_CODE_OPTIONS = ['all', 'casual', 'smart-casual', 'business', 'formal', 'athletic', 'traditional'];

export function detectAccessoryRole(item) {
  if (!item) return 'accessory';
  const text = `${item.name || ''} ${item.title || ''} ${item.sub_category || ''} ${item.item_type || ''} ${item.category || ''}`.toLowerCase();
  
  if (/\b(watch|watches|smartwatch|wristwatch|timepiece|bracelet|bangle)\b/i.test(text) || /(?:שעון|שעון יד|צמיד|סמארטוואטש|ساعة|سوار)/i.test(text)) {
    return 'watch';
  }
  if (/\b(hat|hats|cap|caps|beanie|beret|fedora|visor|turban|kippah|headband|bandana|mitpachat)\b/i.test(text) || /(?:כובע|קסקט|ברט|כיפה|מצחייה|סרט ראש|קשת|טורבן|מטפחת|קובע|قبعة|طاقية)/i.test(text)) {
    return 'headwear';
  }
  if (/\b(glasses|sunglasses|spectacles|eyewear|shades)\b/i.test(text) || /(?:משקפיים|משקפי שמש|משקפי_שמש|משקפי ראייה|نظارات|نظارة)/i.test(text)) {
    return 'glasses';
  }
  if (/\b(earring|earrings|ear stud|ear cuff|hoops)\b/i.test(text) || /(?:עגילים|עגיל|עגילי|أقراط|حلق)/i.test(text)) {
    return 'earrings';
  }
  if (/\b(scarf|scarves|shawl|pashmina|wrap|necktie|tie|necklace|choker|pendant)\b/i.test(text) || /(?:צעיף|צעיפים|עניבה|עניבות|שרשרת|שרשראות|קולר|תליון|وشاح|ربطة)/i.test(text)) {
    return 'scarf';
  }
  if (/\b(belt|belts|waistband|sash)\b/i.test(text) || /(?:חגורה|אבזם|חגור|חגורות|حزام)/i.test(text)) {
    return 'belt';
  }
  if (/\b(glove|gloves|mitten|mittens)\b/i.test(text) || /(?:כפפות|כפפה|כפפות עור|قفازات)/i.test(text)) {
    return 'gloves';
  }
  if (/\b(bag|bags|tote|purse|backpack|clutch|satchel|crossbody)\b/i.test(text) || /(?:תיק|תיקים|ארנק|ארנקים|תרמיל|ילקוט|حقيبة|شنطة)/i.test(text)) {
    return 'bag';
  }
  return 'accessory';
}

export const isMidLayerOrHoodie = isMidLayerGarment;
export { isOuterShellGarment };

export default function DressMeShuffler({ onSaveSuccess, onDailyUpdateSuccess, onSavedOutfitUpdateSuccess, onOpenCalendar, onOutfitChange }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const appLocation = useAppLocation();
  const rawItems = useClosetItems({ prewarm: true });
  const items = (rawItems || []).filter(Boolean);
  const { calendarEvents: cachedCalendarEvents, prewarm: prewarmDaily, update: updateDailyProposalAction } = useDailySuggestionsStore();

  const [selectedStyle, setSelectedStyle] = useStoreState(shufflerUIStore, 'selectedStyle');
  const [tagInput, setTagInput] = useStoreState(shufflerUIStore, 'tagInput');
  const [selectedTag, setSelectedTag] = useStoreState(shufflerUIStore, 'selectedTag');
  const [showSuggestions, setShowSuggestions] = useStoreState(shufflerUIStore, 'showSuggestions');

  // Weather, Location, Calendar, Rationale
  const [coords] = useStoreState(shufflerUIStore, 'coords');
  const [weather, setWeather] = useStoreState(shufflerUIStore, 'weather');
  const [weatherData, setWeatherData] = useStoreState(shufflerUIStore, 'weatherData');
  const [includeCalendar, setIncludeCalendar] = useStoreState(shufflerUIStore, 'includeCalendar');
  const [calendarEvents, setCalendarEvents] = useStoreState(shufflerUIStore, 'calendarEvents');
  const [calendarLoading, setCalendarLoading] = useStoreState(shufflerUIStore, 'calendarLoading');
  const [aiRationale, setAiRationale] = useStoreState(shufflerUIStore, 'aiRationale');
  const [aiRationaleOutfitKey, setAiRationaleOutfitKey] = useStoreState(shufflerUIStore, 'aiRationaleOutfitKey');

  // Multi-Carousel Focus & Selection States
  const [outerwearFocusIdx, setOuterwearFocusIdx] = useStoreState(shufflerUIStore, 'outerwearFocusIdx');
  const [outerwearShellFocusIdx, setOuterwearShellFocusIdx] = useStoreState(shufflerUIStore, 'outerwearShellFocusIdx');
  const [topFocusIdx, setTopFocusIdx] = useStoreState(shufflerUIStore, 'topFocusIdx');
  const [fullBodyFocusIdx, setFullBodyFocusIdx] = useStoreState(shufflerUIStore, 'fullBodyFocusIdx');
  const [bottomFocusIdx, setBottomFocusIdx] = useStoreState(shufflerUIStore, 'bottomFocusIdx');
  const [shoeFocusIdx, setShoeFocusIdx] = useStoreState(shufflerUIStore, 'shoeFocusIdx');
  const [accessoryFocusIdx, setAccessoryFocusIdx] = useStoreState(shufflerUIStore, 'accessoryFocusIdx');

  const [outerwearSelectedIdx, setOuterwearSelectedIdx] = useStoreState(shufflerUIStore, 'outerwearSelectedIdx');
  const [outerwearShellSelectedIdx, setOuterwearShellSelectedIdx] = useStoreState(shufflerUIStore, 'outerwearShellSelectedIdx');
  const [topSelectedIdx, setTopSelectedIdx] = useStoreState(shufflerUIStore, 'topSelectedIdx');
  const [fullBodySelectedIdx, setFullBodySelectedIdx] = useStoreState(shufflerUIStore, 'fullBodySelectedIdx');
  const [bottomSelectedIdx, setBottomSelectedIdx] = useStoreState(shufflerUIStore, 'bottomSelectedIdx');
  const [shoeSelectedIdx, setShoeSelectedIdx] = useStoreState(shufflerUIStore, 'shoeSelectedIdx');
  const [accessorySelectedIdx, setAccessorySelectedIdx] = useStoreState(shufflerUIStore, 'accessorySelectedIdx');

  // Outfit Composition Modes
  const [isFullBodyMode, setIsFullBodyMode] = useStoreState(shufflerUIStore, 'isFullBodyMode');
  const [includeOuterwear, setIncludeOuterwear] = useStoreState(shufflerUIStore, 'includeOuterwear');
  const [includeOuterwearShell, setIncludeOuterwearShell] = useStoreState(shufflerUIStore, 'includeOuterwearShell');
  const [includeAccessory, setIncludeAccessory] = useStoreState(shufflerUIStore, 'includeAccessory');
  const [accessorySubFilter, setAccessorySubFilter] = useStoreState(shufflerUIStore, 'accessorySubFilter');
  const [editingProposal, setEditingProposal] = useStoreState(shufflerUIStore, 'editingProposal');
  const [pendingSlotReplacement] = useStoreState(shufflerUIStore, 'pendingSlotReplacement');
  const [showAllSwapLayers, setShowAllSwapLayers] = useState(false);

  const swapTargetSlots = useMemo(() => {
    const targets = editingProposal?.id ? editingProposal?.swapTargets : null;
    if (!Array.isArray(targets) || targets.length === 0) return null;
    return new Set(targets.map((t) => String(t?.slotType || t?.role || '').toLowerCase()).filter(Boolean));
  }, [editingProposal]);

  const showSwapSlot = (slotKey) => {
    if (!swapTargetSlots || showAllSwapLayers) return true;
    if (swapTargetSlots.has(slotKey)) return true;
    if (slotKey === 'mid_layer' && swapTargetSlots.has('outerwear')) return true;
    if (slotKey === 'outerwear_shell' && swapTargetSlots.has('outer_layer')) return true;
    return false;
  };

  // Active item detail floater
  const [activeFloaterItemId, setActiveFloaterItemId] = useStoreState(shufflerUIStore, 'activeFloaterItemId');

  // Carousel APIs
  const [outerwearApi, setOuterwearApi] = useState(null);
  const [outerwearShellApi, setOuterwearShellApi] = useState(null);
  const [topApi, setTopApi] = useState(null);
  const [fullBodyApi, setFullBodyApi] = useState(null);
  const [bottomApi, setBottomApi] = useState(null);
  const [shoeApi, setShoeApi] = useState(null);
  const [accessoryApi, setAccessoryApi] = useState(null);

  const [isSpinning, setIsSpinning] = useStoreState(shufflerUIStore, 'isSpinning');
  const [saving, setSaving] = useStoreState(shufflerUIStore, 'saving');

  // Hydrate live weather on mount so manual outfits are always evaluated against real local weather
  useEffect(() => {
    if (weatherData && typeof weatherData === 'object' && weatherData.temp_c != null) return;
    const lat = appLocation?.coords?.lat ?? coords?.lat ?? user?.home_location?.lat ?? null;
    const lng = appLocation?.coords?.lng ?? coords?.lng ?? user?.home_location?.lng ?? null;
    if (lat == null || lng == null) return;
    let cancelled = false;
    api.getWeather({ lat, lng, lang: i18n.language || 'en' })
      .then((res) => {
        if (cancelled || !res || typeof res !== 'object') return;
        const summaryParts = [
          res.temp_c != null ? `${Math.round(Number(res.temp_c))}°C` : null,
          res.description || res.condition || null,
          res.city || null,
        ].filter(Boolean);
        const summary = summaryParts.join(' · ');
        setWeatherData({ ...res, summary });
        if (summary) setWeather(summary);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [appLocation?.coords?.lat, appLocation?.coords?.lng, coords?.lat, coords?.lng, user?.home_location?.lat, user?.home_location?.lng, weatherData, i18n.language, setWeatherData, setWeather]);

  // Switchable Calendar Events Sync
  useEffect(() => {
    if (includeCalendar) {
      if (cachedCalendarEvents && cachedCalendarEvents.length > 0) {
        const todayStr = new Date().toISOString().split('T')[0];
        const todayEvents = cachedCalendarEvents.filter(e => {
          const start = e.start?.dateTime || e.start?.date || '';
          return start.startsWith(todayStr);
        });
        setCalendarEvents(todayEvents);
      } else {
        setCalendarLoading(true);
        prewarmDaily().then(snap => {
          const todayStr = new Date().toISOString().split('T')[0];
          const todayEvents = (snap.calendarEvents || []).filter(e => {
            const start = e.start?.dateTime || e.start?.date || '';
            return start.startsWith(todayStr);
          });
          setCalendarEvents(todayEvents);
        }).finally(() => {
          setCalendarLoading(false);
        });
      }
    } else {
      setCalendarEvents(prev => (Array.isArray(prev) && prev.length === 0 ? prev : []));
    }
  }, [includeCalendar, cachedCalendarEvents, prewarmDaily, setCalendarEvents, setCalendarLoading]);

  // Extract all unique tags
  const allUniqueTags = Array.from(
    new Set(items.flatMap(it => Array.isArray(it.tags) ? it.tags : []))
  ).filter(Boolean);

  const tagSuggestions = tagInput
    ? allUniqueTags.filter(t => t.toLowerCase().includes(tagInput.toLowerCase()) && t !== selectedTag)
    : allUniqueTags;

  // 1. Outwear, full-body, and accessories need their own carousels
  const isMatchCategory = (it, catList) => {
    if (!it || !it.category) return false;
    const c = String(it.category).toLowerCase().trim().replace(/[-_]/g, ' ');
    return catList.some(target => c === target.toLowerCase());
  };

  const fullBodyCats = ['full body', 'dress', 'dresses', 'one piece', 'sari', 'saree', 'jumpsuit', 'kaftan', 'abaya'];
  const outerwearShells = items.filter(it => resolveEffectiveCategoryKey(it) === 'outer_layer');
  const midLayers = items.filter(it => resolveEffectiveCategoryKey(it) === 'mid_layer');
  const fullBodies = items.filter(it => isMatchCategory(it, fullBodyCats));
  const tops = items.filter(it => resolveEffectiveCategoryKey(it) === 'base_layer' && !isMatchCategory(it, fullBodyCats));
  const bottoms = items.filter(it => isMatchCategory(it, ['bottom', 'bottoms']));
  const shoes = items.filter(it => isMatchCategory(it, ['footwear', 'shoes', 'shoe']));
  const accessories = items.filter(it => isMatchCategory(it, ['accessories', 'accessory', 'headwear', 'jewelry', 'belt', 'watch', 'hat', 'glasses']));

  const filterByPrefs = (list) => list.filter(it => {
    if (selectedStyle && selectedStyle !== 'all' && it.dress_code !== selectedStyle) return false;
    if (selectedTag && (!Array.isArray(it.tags) || !it.tags.includes(selectedTag))) return false;
    return true;
  });

  const filteredMidLayers = filterByPrefs(midLayers);
  const filteredOuterwearShells = filterByPrefs(outerwearShells);
  const filteredFullBodies = filterByPrefs(fullBodies);
  const filteredTops = filterByPrefs(tops);
  const filteredBottoms = filterByPrefs(bottoms);
  const filteredShoes = filterByPrefs(shoes);
  const baseFilteredAccessories = filterByPrefs(accessories);
  const availableAccessoryTypes = useMemo(() => {
    const order = ['headwear', 'glasses', 'watch', 'scarf', 'belt', 'gloves', 'bag', 'earrings', 'accessory'];
    const present = new Set(baseFilteredAccessories.map((it) => detectAccessoryRole(it)));
    return ['all', ...order.filter((r) => present.has(r))];
  }, [baseFilteredAccessories]);
  const filteredAccessories = useMemo(() => {
    if (!accessorySubFilter || accessorySubFilter === 'all') return baseFilteredAccessories;
    const sub = baseFilteredAccessories.filter((it) => detectAccessoryRole(it) === accessorySubFilter);
    return sub.length > 0 ? sub : baseFilteredAccessories;
  }, [baseFilteredAccessories, accessorySubFilter]);

  // Duplication helper for Embla infinite loops
  const getDuplicatedList = (list) => {
    if (!list || list.length === 0) return [];
    if (list.length >= 12) return list;
    const repeatCount = Math.ceil(12 / list.length);
    const duplicated = [];
    for (let i = 0; i < repeatCount; i++) {
      duplicated.push(...list);
    }
    return duplicated;
  };

  const duplicatedMidLayers = getDuplicatedList(filteredMidLayers);
  const duplicatedOuterwearShells = getDuplicatedList(filteredOuterwearShells);
  const duplicatedFullBodies = getDuplicatedList(filteredFullBodies);
  const duplicatedTops = getDuplicatedList(filteredTops);
  const duplicatedBottoms = getDuplicatedList(filteredBottoms);
  const duplicatedShoes = getDuplicatedList(filteredShoes);
  const duplicatedAccessories = getDuplicatedList(filteredAccessories);

  const lastFilterRef = useRef({ style: selectedStyle, tag: selectedTag });

  // Reset focus index and scrolls on style/tag filter change
  useEffect(() => {
    const styleChanged = lastFilterRef.current.style !== selectedStyle;
    const tagChanged = lastFilterRef.current.tag !== selectedTag;

    if (styleChanged || tagChanged) {
      setOuterwearFocusIdx(0);
      setOuterwearShellFocusIdx(0);
      setTopFocusIdx(0);
      setFullBodyFocusIdx(0);
      setBottomFocusIdx(0);
      setShoeFocusIdx(0);
      setAccessoryFocusIdx(0);

      setOuterwearSelectedIdx(null);
      setOuterwearShellSelectedIdx(null);
      setTopSelectedIdx(null);
      setFullBodySelectedIdx(null);
      setBottomSelectedIdx(null);
      setShoeSelectedIdx(null);
      setAccessorySelectedIdx(null);
      setActiveFloaterItemId(null);

      if (outerwearApi && filteredMidLayers.length > 0) outerwearApi.scrollTo(0, false);
      if (outerwearShellApi && filteredOuterwearShells.length > 0) outerwearShellApi.scrollTo(0, false);
      if (topApi && filteredTops.length > 0) topApi.scrollTo(0, false);
      if (fullBodyApi && filteredFullBodies.length > 0) fullBodyApi.scrollTo(0, false);
      if (bottomApi && filteredBottoms.length > 0) bottomApi.scrollTo(0, false);
      if (shoeApi && filteredShoes.length > 0) shoeApi.scrollTo(0, false);
      if (accessoryApi && filteredAccessories.length > 0) accessoryApi.scrollTo(0, false);

      lastFilterRef.current = { style: selectedStyle, tag: selectedTag };
    }
  }, [
    selectedStyle, selectedTag,
    outerwearApi, outerwearShellApi, topApi, fullBodyApi, bottomApi, shoeApi, accessoryApi,
    filteredMidLayers.length, filteredOuterwearShells.length, filteredTops.length, filteredFullBodies.length,
    filteredBottoms.length, filteredShoes.length, filteredAccessories.length,
    setOuterwearFocusIdx, setOuterwearShellFocusIdx, setTopFocusIdx, setFullBodyFocusIdx,
    setBottomFocusIdx, setShoeFocusIdx, setAccessoryFocusIdx,
    setOuterwearSelectedIdx, setOuterwearShellSelectedIdx, setTopSelectedIdx, setFullBodySelectedIdx,
    setBottomSelectedIdx, setShoeSelectedIdx, setAccessorySelectedIdx, setActiveFloaterItemId
  ]);

  // Clear only the floater popover while scrolling carousels; keep selected outfit pieces intact
  // so programmatic scrollTo or browsing other carousels never wipes selections or disables Save/Update.
  const handleStartScroll = useCallback(() => {
    setActiveFloaterItemId(null);
  }, [setActiveFloaterItemId]);

  // Explicitly clear all selected garments across every carousel (used on Cancel / after completing an edit session).
  const clearAllSelections = () => {
    setOuterwearSelectedIdx(null);
    setOuterwearShellSelectedIdx(null);
    setTopSelectedIdx(null);
    setFullBodySelectedIdx(null);
    setBottomSelectedIdx(null);
    setShoeSelectedIdx(null);
    setAccessorySelectedIdx(null);
    setActiveFloaterItemId(null);
  };

  // Bind Carousel API listeners
  const setupCarouselListeners = useCallback((api, setFocusIdx, onSelectExtra) => {
    if (!api) return;
    const onSelect = () => {
      setFocusIdx(api.selectedScrollSnap());
      if (onSelectExtra) onSelectExtra();
    };
    const onPointerUp = () => {
      const engine = api.internalEngine?.();
      if (engine?.scrollBody) {
        engine.scrollBody.useFriction(0.65).useDuration(20);
      }
    };
    api.on('select', onSelect);
    api.on('scroll', handleStartScroll);
    api.on('pointerUp', onPointerUp);
    return () => {
      api.off('select', onSelect);
      api.off('scroll', handleStartScroll);
      api.off('pointerUp', onPointerUp);
    };
  }, [handleStartScroll]);

  // Outerwear & Outer Shell listeners
  useEffect(() => setupCarouselListeners(outerwearApi, setOuterwearFocusIdx, () => setIncludeOuterwear(true)), [outerwearApi, setOuterwearFocusIdx, setIncludeOuterwear, setupCarouselListeners]);
  useEffect(() => setupCarouselListeners(outerwearShellApi, setOuterwearShellFocusIdx, () => setIncludeOuterwearShell(true)), [outerwearShellApi, setOuterwearShellFocusIdx, setIncludeOuterwearShell, setupCarouselListeners]);

  // Keep newly mounted / sub-filtered carousels scrolled to focused indices
  useEffect(() => {
    if (outerwearApi && duplicatedMidLayers.length > 0 && outerwearFocusIdx != null) {
      if (outerwearApi.selectedScrollSnap() !== outerwearFocusIdx) {
        outerwearApi.scrollTo(outerwearFocusIdx, true);
      }
    }
  }, [outerwearApi, outerwearFocusIdx, duplicatedMidLayers.length]);

  useEffect(() => {
    if (outerwearShellApi && duplicatedOuterwearShells.length > 0 && outerwearShellFocusIdx != null) {
      if (outerwearShellApi.selectedScrollSnap() !== outerwearShellFocusIdx) {
        outerwearShellApi.scrollTo(outerwearShellFocusIdx, true);
      }
    }
  }, [outerwearShellApi, outerwearShellFocusIdx, duplicatedOuterwearShells.length]);

  useEffect(() => {
    if (topApi && duplicatedTops.length > 0 && topFocusIdx != null) {
      if (topApi.selectedScrollSnap() !== topFocusIdx) {
        topApi.scrollTo(topFocusIdx, true);
      }
    }
  }, [topApi, topFocusIdx, duplicatedTops.length]);

  useEffect(() => {
    if (fullBodyApi && duplicatedFullBodies.length > 0 && fullBodyFocusIdx != null) {
      if (fullBodyApi.selectedScrollSnap() !== fullBodyFocusIdx) {
        fullBodyApi.scrollTo(fullBodyFocusIdx, true);
      }
    }
  }, [fullBodyApi, fullBodyFocusIdx, duplicatedFullBodies.length]);

  useEffect(() => {
    if (bottomApi && duplicatedBottoms.length > 0 && bottomFocusIdx != null) {
      if (bottomApi.selectedScrollSnap() !== bottomFocusIdx) {
        bottomApi.scrollTo(bottomFocusIdx, true);
      }
    }
  }, [bottomApi, bottomFocusIdx, duplicatedBottoms.length]);

  useEffect(() => {
    if (shoeApi && duplicatedShoes.length > 0 && shoeFocusIdx != null) {
      if (shoeApi.selectedScrollSnap() !== shoeFocusIdx) {
        shoeApi.scrollTo(shoeFocusIdx, true);
      }
    }
  }, [shoeApi, shoeFocusIdx, duplicatedShoes.length]);

  useEffect(() => {
    if (accessoryApi && duplicatedAccessories.length > 0 && accessoryFocusIdx != null) {
      if (accessoryApi.selectedScrollSnap() !== accessoryFocusIdx) {
        accessoryApi.scrollTo(accessoryFocusIdx, true);
      }
    }
  }, [accessoryApi, accessoryFocusIdx, duplicatedAccessories.length]);

  // Hydrate Daily Suggestion into Planner carousels when user clicks "Edit Pieces"
  const lastLoadedTokenRef = useRef(null);
  useEffect(() => {
    const token = editingProposal?.loadToken;
    if (!editingProposal || !token || lastLoadedTokenRef.current === token || items.length === 0) return;
    lastLoadedTokenRef.current = token;
    setShowAllSwapLayers(false);

    // Clear stale style/tag filters without wiping upcoming index assignments
    lastFilterRef.current = { style: 'all', tag: '' };
    setSelectedStyle('all');
    setSelectedTag('');
    setTagInput('');
    setActiveFloaterItemId(null);

    // Sync target proposal weather for accurate live aesthetic/thermal evaluation
    if (editingProposal.weather_summary || editingProposal.temperature != null) {
      const sum = [
        editingProposal.temperature != null ? `${Math.round(Number(editingProposal.temperature))}°C` : null,
        editingProposal.weather_summary || null,
      ].filter(Boolean).join(' · ');
      setWeatherData({
        temp_c: editingProposal.temperature ?? null,
        condition: editingProposal.weather_summary || '',
        description: editingProposal.weather_summary || '',
        summary: sum,
      });
      if (sum) setWeather(sum);
    }

    const propItems = Array.isArray(editingProposal.items) ? editingProposal.items : [];
    const resolveDoc = (pItem) => {
      const cid = pItem?.closet_item_id || pItem?.id;
      return items.find((c) => c && (c.id === cid || c._id === cid)) || null;
    };

    const rawFullBodyCats = ['full body', 'dress', 'dresses', 'one piece', 'sari', 'saree', 'jumpsuit', 'kaftan', 'abaya'];
    const rawOuterShells = items.filter(it => resolveEffectiveCategoryKey(it) === 'outer_layer');
    const rawMidLayers = items.filter(it => resolveEffectiveCategoryKey(it) === 'mid_layer');
    const rawFullBodies = items.filter(it => isMatchCategory(it, rawFullBodyCats));
    const rawTops = items.filter(it => resolveEffectiveCategoryKey(it) === 'base_layer' && !isMatchCategory(it, rawFullBodyCats));
    const rawBottoms = items.filter(it => isMatchCategory(it, ['bottom', 'bottoms']));
    const rawShoes = items.filter(it => isMatchCategory(it, ['footwear', 'shoes', 'shoe']));
    const rawAccessories = items.filter(it => isMatchCategory(it, ['accessories', 'accessory', 'headwear', 'jewelry', 'belt', 'watch', 'hat', 'glasses']));

    const propOw = propItems.filter((it) => {
      const roleLow = String(it?.role || '').toLowerCase();
      if (['outerwear', 'mid_layer', 'outer_layer', 'outer_shell', 'shell', 'coat', 'jacket'].includes(roleLow)) return true;
      const doc = resolveDoc(it);
      const eff = doc ? resolveEffectiveCategoryKey(doc) : '';
      return eff === 'mid_layer' || eff === 'outer_layer';
    });
    const propTop = propItems.find((it) => {
      if (!['top', 'base_layer', 'shirt', 'tops'].includes(String(it?.role || '').toLowerCase())) return false;
      const doc = resolveDoc(it);
      const eff = doc ? resolveEffectiveCategoryKey(doc) : 'base_layer';
      return eff !== 'mid_layer' && eff !== 'outer_layer';
    });
    const propDress = propItems.find((it) => ['dress', 'full_body', 'one_piece'].includes(String(it?.role || '').toLowerCase()));
    const propBot = propItems.find((it) => ['bottom', 'bottoms'].includes(String(it?.role || '').toLowerCase()));
    const propShoes = propItems.find((it) => ['shoes', 'footwear'].includes(String(it?.role || '').toLowerCase()));
    const propAcc = propItems.find((it) => ['accessory', 'accessories', 'headwear', 'hat', 'watch', 'glasses', 'bag', 'belt', 'scarf', 'gloves', 'earrings'].includes(String(it?.role || '').toLowerCase()));

    if (propDress && !propTop) {
      setIsFullBodyMode(true);
      const dDoc = resolveDoc(propDress);
      const idx = dDoc ? rawFullBodies.findIndex((c) => c.id === dDoc.id) : -1;
      if (idx !== -1) {
        setFullBodyFocusIdx(idx);
        setFullBodySelectedIdx(idx);
        fullBodyApi?.scrollTo(idx, false);
      }
    } else {
      setIsFullBodyMode(false);
      if (propTop) {
        const tDoc = resolveDoc(propTop);
        const idx = tDoc ? rawTops.findIndex((c) => c.id === tDoc.id) : -1;
        if (idx !== -1) {
          setTopFocusIdx(idx);
          setTopSelectedIdx(idx);
          topApi?.scrollTo(idx, false);
        }
      }
      if (propBot) {
        const bDoc = resolveDoc(propBot);
        const idx = bDoc ? rawBottoms.findIndex((c) => c.id === bDoc.id) : -1;
        if (idx !== -1) {
          setBottomFocusIdx(idx);
          setBottomSelectedIdx(idx);
          bottomApi?.scrollTo(idx, false);
        }
      }
    }

    if (propShoes) {
      const sDoc = resolveDoc(propShoes);
      const idx = sDoc ? rawShoes.findIndex((c) => c.id === sDoc.id) : -1;
      if (idx !== -1) {
        setShoeFocusIdx(idx);
        setShoeSelectedIdx(idx);
        shoeApi?.scrollTo(idx, false);
      }
    }

    // Load 0, 1, or 2 outerwear layers (Mid Layer + Outer Layer / Shell) cleanly
    let midDoc = null;
    let shellDoc = null;
    propOw.forEach((pItem) => {
      const doc = resolveDoc(pItem);
      const eff = doc ? resolveEffectiveCategoryKey(doc) : String(pItem?.role || '').toLowerCase();
      if (eff === 'mid_layer' && !midDoc) {
        midDoc = doc;
      } else if (!shellDoc) {
        shellDoc = doc;
      } else if (!midDoc) {
        midDoc = doc;
      }
    });

    if (midDoc) {
      setIncludeOuterwear(true);
      const midIdx = rawMidLayers.findIndex((c) => c.id === midDoc.id);
      if (midIdx !== -1) {
        setOuterwearFocusIdx(midIdx);
        setOuterwearSelectedIdx(midIdx);
        outerwearApi?.scrollTo(midIdx, false);
      }
    } else {
      setIncludeOuterwear(false);
      setOuterwearSelectedIdx(null);
    }

    if (shellDoc) {
      setIncludeOuterwearShell(true);
      const shIdx = rawOuterShells.findIndex((c) => c.id === shellDoc.id);
      if (shIdx !== -1) {
        setOuterwearShellFocusIdx(shIdx);
        setOuterwearShellSelectedIdx(shIdx);
        outerwearShellApi?.scrollTo(shIdx, false);
      }
    } else {
      setIncludeOuterwearShell(false);
      setOuterwearShellSelectedIdx(null);
    }

    if (propAcc) {
      const aDoc = resolveDoc(propAcc);
      setIncludeAccessory(true);
      if (aDoc) {
        const subRole = detectAccessoryRole(aDoc);
        setAccessorySubFilter(subRole || 'all');
        const subList = subRole ? rawAccessories.filter((c) => detectAccessoryRole(c) === subRole) : rawAccessories;
        const targetList = subList.length > 0 ? subList : rawAccessories;
        const aIdx = targetList.findIndex((c) => c.id === aDoc.id);
        if (aIdx !== -1) {
          setAccessoryFocusIdx(aIdx);
          setAccessorySelectedIdx(aIdx);
          accessoryApi?.scrollTo(aIdx, false);
        }
      }
    } else {
      setIncludeAccessory(false);
      setAccessorySubFilter('all');
    }

    if (editingProposal.why || editingProposal.description) {
      setAiRationale(editingProposal.why || editingProposal.description);
    }
  }, [
    editingProposal, items,
    accessoryApi, bottomApi, fullBodyApi, outerwearApi, outerwearShellApi, shoeApi, topApi,
    setAccessoryFocusIdx, setAccessorySelectedIdx, setAccessorySubFilter, setActiveFloaterItemId,
    setAiRationale, setBottomFocusIdx, setBottomSelectedIdx, setFullBodyFocusIdx, setFullBodySelectedIdx,
    setIncludeAccessory, setIncludeOuterwear, setIncludeOuterwearShell, setIsFullBodyMode,
    setOuterwearFocusIdx, setOuterwearSelectedIdx, setOuterwearShellFocusIdx, setOuterwearShellSelectedIdx,
    setSelectedStyle, setSelectedTag, setShoeFocusIdx, setShoeSelectedIdx, setTagInput,
    setTopFocusIdx, setTopSelectedIdx, setWeather, setWeatherData,
  ]);

  // Full Body listeners (activates full body mode, restricts bottoms)
  useEffect(() => setupCarouselListeners(fullBodyApi, setFullBodyFocusIdx, () => setIsFullBodyMode(true)), [fullBodyApi, setFullBodyFocusIdx, setIsFullBodyMode, setupCarouselListeners]);

  // Top listeners (activates separates mode, restricts full body)
  useEffect(() => setupCarouselListeners(topApi, setTopFocusIdx, () => setIsFullBodyMode(false)), [topApi, setTopFocusIdx, setIsFullBodyMode, setupCarouselListeners]);

  // Bottom listeners (activates separates mode, restricts full body)
  useEffect(() => setupCarouselListeners(bottomApi, setBottomFocusIdx, () => setIsFullBodyMode(false)), [bottomApi, setBottomFocusIdx, setIsFullBodyMode, setupCarouselListeners]);

  // Shoes listeners
  useEffect(() => setupCarouselListeners(shoeApi, setShoeFocusIdx), [shoeApi, setShoeFocusIdx, setupCarouselListeners]);

  // Accessories listeners
  useEffect(() => setupCarouselListeners(accessoryApi, setAccessoryFocusIdx, () => setIncludeAccessory(true)), [accessoryApi, setAccessoryFocusIdx, setIncludeAccessory, setupCarouselListeners]);

  // Sync State -> Carousel API scrollTo
  useEffect(() => {
    if (outerwearApi && duplicatedMidLayers.length > 0 && outerwearSelectedIdx !== null) {
      if (outerwearApi.selectedScrollSnap() !== outerwearSelectedIdx) outerwearApi.scrollTo(outerwearSelectedIdx, isSpinning);
    }
  }, [outerwearSelectedIdx, outerwearApi, duplicatedMidLayers.length, isSpinning]);

  useEffect(() => {
    if (outerwearShellApi && duplicatedOuterwearShells.length > 0 && outerwearShellSelectedIdx !== null) {
      if (outerwearShellApi.selectedScrollSnap() !== outerwearShellSelectedIdx) outerwearShellApi.scrollTo(outerwearShellSelectedIdx, isSpinning);
    }
  }, [outerwearShellSelectedIdx, outerwearShellApi, duplicatedOuterwearShells.length, isSpinning]);

  useEffect(() => {
    if (topApi && duplicatedTops.length > 0 && topSelectedIdx !== null) {
      if (topApi.selectedScrollSnap() !== topSelectedIdx) topApi.scrollTo(topSelectedIdx, isSpinning);
    }
  }, [topSelectedIdx, topApi, duplicatedTops.length, isSpinning]);

  useEffect(() => {
    if (fullBodyApi && duplicatedFullBodies.length > 0 && fullBodySelectedIdx !== null) {
      if (fullBodyApi.selectedScrollSnap() !== fullBodySelectedIdx) fullBodyApi.scrollTo(fullBodySelectedIdx, isSpinning);
    }
  }, [fullBodySelectedIdx, fullBodyApi, duplicatedFullBodies.length, isSpinning]);

  useEffect(() => {
    if (bottomApi && duplicatedBottoms.length > 0 && bottomSelectedIdx !== null) {
      if (bottomApi.selectedScrollSnap() !== bottomSelectedIdx) bottomApi.scrollTo(bottomSelectedIdx, isSpinning);
    }
  }, [bottomSelectedIdx, bottomApi, duplicatedBottoms.length, isSpinning]);

  useEffect(() => {
    if (shoeApi && duplicatedShoes.length > 0 && shoeSelectedIdx !== null) {
      if (shoeApi.selectedScrollSnap() !== shoeSelectedIdx) shoeApi.scrollTo(shoeSelectedIdx, isSpinning);
    }
  }, [shoeSelectedIdx, shoeApi, duplicatedShoes.length, isSpinning]);

  useEffect(() => {
    if (accessoryApi && duplicatedAccessories.length > 0 && accessorySelectedIdx !== null) {
      if (accessoryApi.selectedScrollSnap() !== accessorySelectedIdx) accessoryApi.scrollTo(accessorySelectedIdx, isSpinning);
    }
  }, [accessorySelectedIdx, accessoryApi, duplicatedAccessories.length, isSpinning]);

  // AI Planner Scout
  const handleShuffle = async () => {
    if (isSpinning) return;

    handleStartScroll();
    setIsSpinning(true);
    setAiRationale('');
    setAiRationaleOutfitKey('');

    const spinTimer = setInterval(() => {
      if (duplicatedOuterwearShells.length > 1) outerwearShellApi?.scrollTo(Math.floor(Math.random() * duplicatedOuterwearShells.length), true);
      if (duplicatedMidLayers.length > 1) outerwearApi?.scrollTo(Math.floor(Math.random() * duplicatedMidLayers.length), true);
      if (duplicatedTops.length > 1) topApi?.scrollTo(Math.floor(Math.random() * duplicatedTops.length), true);
      if (duplicatedFullBodies.length > 1) fullBodyApi?.scrollTo(Math.floor(Math.random() * duplicatedFullBodies.length), true);
      if (duplicatedBottoms.length > 1) bottomApi?.scrollTo(Math.floor(Math.random() * duplicatedBottoms.length), true);
      if (duplicatedShoes.length > 1) shoeApi?.scrollTo(Math.floor(Math.random() * duplicatedShoes.length), true);
      if (duplicatedAccessories.length > 1) accessoryApi?.scrollTo(Math.floor(Math.random() * duplicatedAccessories.length), true);
    }, 120);

    try {
      const payload = {
        lat: appLocation?.coords?.lat ?? coords?.lat ?? user?.home_location?.lat ?? null,
        lng: appLocation?.coords?.lng ?? coords?.lng ?? user?.home_location?.lng ?? null,
        dress_code: selectedStyle,
        tag: selectedTag || null,
        include_calendar: includeCalendar,
      };

      const res = await api.plannerScout(payload);
      clearInterval(spinTimer);

      if (res.weather_summary) setWeather(res.weather_summary);
      if (res.weather && typeof res.weather === 'object') {
        setWeatherData({ ...res.weather, summary: res.weather_summary || res.weather.summary || '' });
      }
      if (res.why) {
        const keyParts = [];
        if (res.outerwear_id) keyParts.push(`outerwear:${res.outerwear_id}`);
        if (res.full_body_id) {
          keyParts.push(`dress:${res.full_body_id}`);
        } else {
          if (res.top_id) keyParts.push(`top:${res.top_id}`);
          if (res.bottom_id) keyParts.push(`bottom:${res.bottom_id}`);
        }
        if (res.shoes_id) keyParts.push(`shoes:${res.shoes_id}`);
        if (res.accessory_id) keyParts.push(`accessory:${res.accessory_id}`);
        setAiRationale(res.why);
        setAiRationaleOutfitKey(keyParts.join('|'));
      }

      // Handle Full Body vs Separates
      if (res.full_body_id) {
        setIsFullBodyMode(true);
        setTopSelectedIdx(null);
        setBottomSelectedIdx(null);
        let fbIdx = filteredFullBodies.findIndex(it => it.id === res.full_body_id);
        if (fbIdx === -1) fbIdx = fullBodies.findIndex(it => it.id === res.full_body_id);
        if (fbIdx !== -1) {
          setFullBodyFocusIdx(fbIdx);
          setFullBodySelectedIdx(fbIdx);
          fullBodyApi?.scrollTo(fbIdx, true);
        }
      } else {
        setIsFullBodyMode(false);
        setFullBodySelectedIdx(null);
        if (res.top_id) {
          let tIdx = filteredTops.findIndex(it => it.id === res.top_id);
          if (tIdx === -1) tIdx = tops.findIndex(it => it.id === res.top_id);
          if (tIdx !== -1) {
            setTopFocusIdx(tIdx);
            setTopSelectedIdx(tIdx);
            topApi?.scrollTo(tIdx, true);
          }
        }
        if (res.bottom_id) {
          let bIdx = filteredBottoms.findIndex(it => it.id === res.bottom_id);
          if (bIdx === -1) bIdx = bottoms.findIndex(it => it.id === res.bottom_id);
          if (bIdx !== -1) {
            setBottomFocusIdx(bIdx);
            setBottomSelectedIdx(bIdx);
            bottomApi?.scrollTo(bIdx, true);
          }
        }
      }

      setOuterwearSelectedIdx(null);
      setOuterwearShellSelectedIdx(null);
      setIncludeOuterwear(false);
      setIncludeOuterwearShell(false);

      const applyMidLayerId = (targetId) => {
        if (!targetId) return false;
        let mIdx = filteredMidLayers.findIndex(it => it.id === targetId);
        if (mIdx === -1) mIdx = midLayers.findIndex(it => it.id === targetId);
        if (mIdx !== -1) {
          setIncludeOuterwear(true);
          setOuterwearFocusIdx(mIdx);
          setOuterwearSelectedIdx(mIdx);
          outerwearApi?.scrollTo(mIdx, true);
          return true;
        }
        return false;
      };

      const applyOuterShellId = (targetId) => {
        if (!targetId) return false;
        let shIdx = filteredOuterwearShells.findIndex(it => it.id === targetId);
        if (shIdx === -1) shIdx = outerwearShells.findIndex(it => it.id === targetId);
        if (shIdx !== -1) {
          setIncludeOuterwearShell(true);
          setOuterwearShellFocusIdx(shIdx);
          setOuterwearShellSelectedIdx(shIdx);
          outerwearShellApi?.scrollTo(shIdx, true);
          return true;
        }
        return false;
      };

      if (res.mid_layer_id) applyMidLayerId(res.mid_layer_id);
      if (res.outer_layer_id) applyOuterShellId(res.outer_layer_id);
      if (res.outerwear_id && res.outerwear_id !== res.mid_layer_id && res.outerwear_id !== res.outer_layer_id) {
        if (!applyMidLayerId(res.outerwear_id)) {
          applyOuterShellId(res.outerwear_id);
        }
      }

      if (res.shoes_id) {
        let sIdx = filteredShoes.findIndex(it => it.id === res.shoes_id);
        if (sIdx === -1) sIdx = shoes.findIndex(it => it.id === res.shoes_id);
        if (sIdx !== -1) {
          setShoeFocusIdx(sIdx);
          setShoeSelectedIdx(sIdx);
          shoeApi?.scrollTo(sIdx, true);
        }
      }

      if (res.accessory_id) {
        setIncludeAccessory(true);
        let aIdx = filteredAccessories.findIndex(it => it.id === res.accessory_id);
        if (aIdx === -1) aIdx = accessories.findIndex(it => it.id === res.accessory_id);
        if (aIdx !== -1) {
          setAccessoryFocusIdx(aIdx);
          setAccessorySelectedIdx(aIdx);
          accessoryApi?.scrollTo(aIdx, true);
        }
      }

      toast.success(t('stylist.aiPlannerSuccess', { defaultValue: 'AI Scouting Complete! 1 Credit charged.' }), { duration: 3000 });
    } catch (err) {
      clearInterval(spinTimer);
      console.error('AI Planner Scout failed:', err);
      const detail = err.response?.data?.detail;
      const detailStr = typeof detail === 'string' ? detail : JSON.stringify(detail || '');
      if (detailStr.toLowerCase().includes('quota') || detailStr.toLowerCase().includes('exhausted') || detailStr.toLowerCase().includes('limit') || err.response?.status === 402) {
        toast.error(t('common.upgradeToUse', {
          feature: t('common.features.moreAiActions', { defaultValue: 'more AI actions' }),
          defaultValue: 'Upgrade your plan to use more AI actions'
        }), { duration: 5000 });
      } else {
        toast.error(err.response?.data?.detail || t('stylist.failedScout', { defaultValue: 'Failed to Scout: ensure you have enough items in closet.' }));
      }
    } finally {
      setIsSpinning(false);
    }
  };

  // Compile active outfit pieces for save & preview.
  // Intentionally reads `*SelectedIdx` (not `*FocusIdx`) so spinning/browsing
  // carousels never re-renders the avatar or re-runs aesthetic evaluation until
  // the user explicitly clicks and selects a garment (or runs Auto / loads a proposal).
  const currentOutfitPieces = useMemo(() => {
    const list = [];

    // Mid Layer (1st outerwear layer)
    if (includeOuterwear && outerwearSelectedIdx != null && filteredMidLayers.length > 0) {
      const it = filteredMidLayers[outerwearSelectedIdx % filteredMidLayers.length];
      if (it) list.push({ item: it, role: 'outerwear', roleKey: 'outerwear' });
    }

    // Outer Layer / Shell (2nd outerwear layer, e.g. raincoat/coat over mid layer)
    if (includeOuterwearShell && outerwearShellSelectedIdx != null && filteredOuterwearShells.length > 0) {
      const shellIt = filteredOuterwearShells[outerwearShellSelectedIdx % filteredOuterwearShells.length];
      const alreadySame = list.some((p) => p.role === 'outerwear' && p.item?.id === shellIt?.id);
      if (shellIt && !alreadySame) {
        list.push({ item: shellIt, role: 'outerwear', roleKey: 'outerwear_shell' });
      }
    }

    // 2. Full Body vs Separates
    if (isFullBodyMode) {
      if (fullBodySelectedIdx != null && filteredFullBodies.length > 0) {
        const it = filteredFullBodies[fullBodySelectedIdx % filteredFullBodies.length];
        if (it) list.push({ item: it, role: 'dress', roleKey: 'dress' });
      }
    } else {
      if (topSelectedIdx != null && filteredTops.length > 0) {
        const it = filteredTops[topSelectedIdx % filteredTops.length];
        if (it) list.push({ item: it, role: 'top', roleKey: 'top' });
      }
      if (bottomSelectedIdx != null && filteredBottoms.length > 0) {
        const it = filteredBottoms[bottomSelectedIdx % filteredBottoms.length];
        if (it) list.push({ item: it, role: 'bottom', roleKey: 'bottom' });
      }
    }

    // Shoes
    if (shoeSelectedIdx != null && filteredShoes.length > 0) {
      const it = filteredShoes[shoeSelectedIdx % filteredShoes.length];
      if (it) list.push({ item: it, role: 'shoes', roleKey: 'shoes' });
    }

    // 4. Accessories (specific anatomical role: watch, headwear, glasses, belt, etc.)
    if (includeAccessory && accessorySelectedIdx != null && filteredAccessories.length > 0) {
      const it = filteredAccessories[accessorySelectedIdx % filteredAccessories.length];
      if (it) {
        const role = detectAccessoryRole(it);
        list.push({ item: it, role, roleKey: role });
      }
    }

    return list;
  }, [
    includeOuterwear, filteredMidLayers, outerwearSelectedIdx,
    includeOuterwearShell, filteredOuterwearShells, outerwearShellSelectedIdx,
    isFullBodyMode, filteredFullBodies, fullBodySelectedIdx,
    filteredTops, topSelectedIdx,
    filteredBottoms, bottomSelectedIdx,
    filteredShoes, shoeSelectedIdx,
    includeAccessory, filteredAccessories, accessorySelectedIdx
  ]);

  // Construct AvatarViewer map
  const avatarPiecesMap = useMemo(() => {
    const map = {};
    currentOutfitPieces.forEach(({ item, roleKey }) => {
      map[roleKey] = {
        ...item,
        role: roleKey,
        image_url: bestImageUrl(item),
        clean_image_url: item.clean_image_url || bestImageUrl(item),
      };
    });
    return map;
  }, [currentOutfitPieces]);

  const effectiveWeather = useMemo(() => {
    if (weatherData && typeof weatherData === 'object') return weatherData;
    if (weather && typeof weather === 'object') return weather;
    if (typeof weather === 'string' && weather.trim()) return { summary: weather.trim() };
    return null;
  }, [weatherData, weather]);

  const currentOutfitKey = useMemo(() => {
    return currentOutfitPieces
      .map(({ item, roleKey }) => {
        const normSlot = ['outerwear', 'dress', 'top', 'bottom', 'shoes'].includes(roleKey) ? roleKey : 'accessory';
        return `${normSlot}:${item?.id || ''}`;
      })
      .join('|');
  }, [currentOutfitPieces]);

  // Real-time Aesthetic, Fit-Layering & Context Evaluation
  const shufflerPieceList = useMemo(
    () => currentOutfitPieces.map(({ item, role }) => ({ ...item, role })),
    [currentOutfitPieces]
  );
  const aestheticEval = useOutfitEvaluation(shufflerPieceList, {
    weather: effectiveWeather,
    occasion: selectedStyle === 'all' ? 'daily' : selectedStyle,
    closetItems: items,
  });

  const isAiRationaleFresh = Boolean(aiRationale && aiRationaleOutfitKey && aiRationaleOutfitKey === currentOutfitKey);

  // Live Stylist's Advice: advises against weather/layering/comfort conflicts for the CURRENT outfit;
  // only shows Auto's aiRationale when it matches the currently selected pieces.
  const stylistAdvice = useMemo(() => {
    const evalIssues = Array.isArray(aestheticEval?.issues) ? aestheticEval.issues : [];
    const weatherIssues = evalIssues.filter((i) => i.code === 'weather_thermal_mismatch');
    if (weatherIssues.length > 0) {
      const summary = weatherIssues.map((i) => i.message).filter(Boolean).join(' ');
      const actions = [...new Set(weatherIssues.map((i) => i.action).filter(Boolean))].join(' ');
      return {
        isWarning: true,
        text: [summary, actions].filter(Boolean).join(' '),
      };
    }
    if (evalIssues.length > 0) {
      const top = evalIssues[0];
      return {
        isWarning: true,
        text: [top.message, top.action].filter(Boolean).join(' '),
      };
    }
    if (isAiRationaleFresh) {
      return { isWarning: false, text: aiRationale };
    }
    return null;
  }, [aestheticEval, isAiRationaleFresh, aiRationale]);

  const handleReplaceSlotItem = (targetRole, replacementItem) => {
    const targetId = replacementItem?.id || replacementItem?.closet_item_id;
    if (!targetId) return;

    const selectFromList = (filteredList, setFocusIdx, setSelectedIdx, apiInst) => {
      const idx = filteredList.findIndex((it) => (it.id || it.closet_item_id) === targetId);
      if (idx !== -1) {
        setFocusIdx(idx);
        setSelectedIdx(idx);
        apiInst?.scrollTo(idx, true);
        return true;
      }
      return false;
    };

    if (targetRole === 'mid_layer' || targetRole === 'outerwear' || targetRole === 'outerwear_shell' || targetRole === 'outer_layer') {
      const preferMid = targetRole === 'mid_layer' || (targetRole === 'outerwear' && isMidLayerGarment(replacementItem));
      if (preferMid) {
        if (selectFromList(filteredMidLayers, setOuterwearFocusIdx, setOuterwearSelectedIdx, outerwearApi)) {
          setIncludeOuterwear(true);
        } else if (selectFromList(filteredOuterwearShells, setOuterwearShellFocusIdx, setOuterwearShellSelectedIdx, outerwearShellApi)) {
          setIncludeOuterwearShell(true);
        }
      } else {
        if (selectFromList(filteredOuterwearShells, setOuterwearShellFocusIdx, setOuterwearShellSelectedIdx, outerwearShellApi)) {
          setIncludeOuterwearShell(true);
        } else if (selectFromList(filteredMidLayers, setOuterwearFocusIdx, setOuterwearSelectedIdx, outerwearApi)) {
          setIncludeOuterwear(true);
        }
      }
    } else if (targetRole === 'top') {
      setIsFullBodyMode(false);
      selectFromList(filteredTops, setTopFocusIdx, setTopSelectedIdx, topApi);
    } else if (targetRole === 'dress') {
      setIsFullBodyMode(true);
      selectFromList(filteredFullBodies, setFullBodyFocusIdx, setFullBodySelectedIdx, fullBodyApi);
    } else if (targetRole === 'bottom') {
      setIsFullBodyMode(false);
      selectFromList(filteredBottoms, setBottomFocusIdx, setBottomSelectedIdx, bottomApi);
    } else if (targetRole === 'shoes') {
      selectFromList(filteredShoes, setShoeFocusIdx, setShoeSelectedIdx, shoeApi);
    } else {
      setIncludeAccessory(true);
      setAccessorySubFilter('all');
      selectFromList(baseFilteredAccessories, setAccessoryFocusIdx, setAccessorySelectedIdx, accessoryApi);
    }
  };

  useEffect(() => {
    if (pendingSlotReplacement?.item) {
      handleReplaceSlotItem(pendingSlotReplacement.role, pendingSlotReplacement.item);
      clearShufflerSlotReplacement();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSlotReplacement?.token]);

  const plannerSnapshot = useMemo(() => {
    const rawItemsList = currentOutfitPieces.map((g) => g.item);
    const name = currentOutfitPieces.length > 0
      ? generateDescriptiveOutfitTitle(rawItemsList, t)
      : '';
    const description = currentOutfitPieces.length > 0
      ? generateDescriptiveOutfitDescription(rawItemsList, t)
      : '';
    const garments = currentOutfitPieces.map(({ item, role, roleKey }) => ({
      closet_item_id: item.id,
      id: item.id,
      role: role || roleKey,
      title: item.name || item.title || '',
      image_url: bestImageUrl(item),
      clean_image_url: item.clean_image_url || bestImageUrl(item),
      color: item.color || (Array.isArray(item.colors) && item.colors[0]?.name) || null,
      pattern: item.pattern || null,
      size: item.size || null,
      dress_code: item.dress_code || null,
    }));

    return {
      name,
      description,
      garments,
      items: garments,
      outfitItems: avatarPiecesMap,
      weather: effectiveWeather || null,
      occasion: selectedStyle === 'all' ? 'daily' : selectedStyle,
      prompt: selectedStyle === 'all' ? 'daily' : selectedStyle,
      aesthetic_evaluation: aestheticEval || null,
      usage: {
        date: new Date().toISOString().split('T')[0],
      },
    };
  }, [currentOutfitPieces, avatarPiecesMap, effectiveWeather, selectedStyle, aestheticEval, t]);

  useEffect(() => {
    if (typeof onOutfitChange === 'function') {
      onOutfitChange(plannerSnapshot);
    }
  }, [onOutfitChange, plannerSnapshot]);

  const isEditingSavedOutfit = Boolean(editingProposal?.id && editingProposal?.sourceType === 'saved_outfit');
  const isEditingDailyProposal = Boolean(editingProposal?.id && !isEditingSavedOutfit);

  // Save Outfit (update Daily Suggestion or Saved Outfit in place, or save as a new outfit)
  const handleSave = async (saveMode = 'update') => {
    if (currentOutfitPieces.length === 0) {
      toast.error(t('common.error'));
      return;
    }

    setSaving(true);
    try {
      if (isEditingDailyProposal && saveMode !== 'as_new' && updateDailyProposalAction) {
        const updatedProp = await updateDailyProposalAction(
          editingProposal.id,
          buildDailyProposalUpdatePayload(currentOutfitPieces, {
            title: editingProposal.title,
            description: editingProposal.description,
          })
        );
        toast.success(t('stylist.dailyProposalUpdated', { defaultValue: 'Daily suggestion updated!' }));
        const targetDate = updatedProp?.date || editingProposal.date;
        setEditingProposal(null);
        clearAllSelections();
        if (typeof onDailyUpdateSuccess === 'function' && updatedProp) {
          onDailyUpdateSuccess(updatedProp, targetDate);
        }
        return;
      }

      if (isEditingSavedOutfit && saveMode !== 'as_new') {
        const garmentsPayload = currentOutfitPieces.map(({ item, role, roleKey }) => ({
          closet_item_id: item.id,
          id: item.id,
          role: role || roleKey,
          title: item.name || item.title || '',
        }));
        const updated = await api.updateSavedOutfit(editingProposal.id, {
          name: editingProposal.name || editingProposal.title || undefined,
          description: editingProposal.description !== undefined ? editingProposal.description : undefined,
          garments: garmentsPayload,
          aesthetic_evaluation: aestheticEval || undefined,
        });
        const finalOutfit = updated?.outfit || updated;
        toast.success(t('outfits.editSuccess', { defaultValue: 'Outfit updated successfully!' }));
        setEditingProposal(null);
        clearAllSelections();
        if (typeof onSavedOutfitUpdateSuccess === 'function' && finalOutfit) {
          onSavedOutfitUpdateSuccess(finalOutfit);
        }
        return;
      }

      const rawItemsList = currentOutfitPieces.map(g => g.item);
      const descriptiveTitle = generateDescriptiveOutfitTitle(rawItemsList, t);
      const descriptiveDesc = generateDescriptiveOutfitDescription(rawItemsList, t);
      const body = buildOutfitSavePayload({
        name: descriptiveTitle,
        description: descriptiveDesc,
        sourceWorkflow: 'scheduled',
        prompt: editingProposal?.prompt || 'shuffled',
        items: currentOutfitPieces,
        date: new Date().toISOString().split('T')[0],
        time: '12:00',
        location: null,
        eventName: t('stylist.shuffledLook', { defaultValue: 'Shuffled Look' }),
        includeImageUrl: false,
      });

      await api.saveOutfit(body);
      if (editingProposal?.id) {
        setEditingProposal(null);
        clearAllSelections();
      }
      toast.success(t('stylist.outfitSaved', { defaultValue: 'Outfit saved to your diary!' }));
      if (typeof onSaveSuccess === 'function') {
        onSaveSuccess();
      }
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('stylist.saveFailed', { defaultValue: 'Failed to save outfit.' }));
    } finally {
      setSaving(false);
    }
  };

  const handleCloseFloater = () => {
    setActiveFloaterItemId(null);
  };

  const rowIcons = {
    outerwear: <Layers className="shuffler-icon-sm shuffler-icon-accent" />,
    outerwear_shell: <Layers className="shuffler-icon-sm shuffler-icon-accent" />,
    mid_layer: <Layers className="shuffler-icon-sm shuffler-icon-accent" />,
    top: <Shirt className="shuffler-icon-sm shuffler-icon-accent" />,
    full_body: <Sparkle className="shuffler-icon-sm shuffler-icon-accent" />,
    bottom: <Layers className="shuffler-icon-sm shuffler-icon-accent" />,
    shoes: <Footprints className="shuffler-icon-sm shuffler-icon-accent" />,
    accessories: <Watch className="shuffler-icon-sm shuffler-icon-accent" />,
  };

  const renderRow = (roleKey, label, list, focusIdx, selectedIdx, setIdx, setApi, api, options = {}) => {
    const hasItems = list.length > 0;
    const duplicatedList = getDuplicatedList(list);
    const {
      isRestricted = false,
      restrictionLabel = '',
      onUnlock = null,
      isOptional = false,
      isIncluded = true,
      onToggleInclude = null,
      headerExtra = null,
    } = options;

    const handleItemClick = (itemIdx, item) => {
      if (isRestricted && onUnlock) {
        onUnlock();
      }
      if (isOptional && !isIncluded && onToggleInclude) {
        onToggleInclude(true);
      }
      setIdx(itemIdx);
      setActiveFloaterItemId(item.id);
      if (itemIdx !== focusIdx) {
        api?.scrollTo(itemIdx);
      }
    };

    return (
      <div className={`flex flex-col items-start p-[18px] rounded-[14px] border transition-all duration-200 w-full ${
        isRestricted
          ? 'bg-amber-50/40 border-amber-200/60'
          : isOptional && !isIncluded
            ? 'bg-muted/30 border-dashed border-border opacity-75'
            : 'bg-primary-shadow border-border'
      }`}>
        <div className="flex items-center justify-between w-full mb-3.5 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            {rowIcons[roleKey]}
            <span className="text-[13px] text-dark-brand font-extrabold">{label}</span>
            {hasItems && (
              <span className="text-[11px] text-muted-foreground font-semibold px-2 py-0.5 rounded-full bg-black/5">
                {list.length}
              </span>
            )}
          </div>

          {headerExtra}

          {/* Restriction banner or Optional switch */}
          {isRestricted ? (
            <div className="flex items-center gap-2 ms-auto">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                <Lock className="h-3 w-3 shrink-0" />
                {restrictionLabel}
              </span>
              {onUnlock && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onUnlock}
                  className="h-7 text-xs px-2.5 rounded-full border-amber-400 bg-white hover:bg-amber-50 text-amber-900"
                >
                  {t('stylist.activateSection', { defaultValue: 'Switch to this' })}
                </Button>
              )}
            </div>
          ) : isOptional ? (
            <div className="flex items-center gap-2 ms-auto">
              <button
                type="button"
                className="text-xs font-medium text-text-brand select-none cursor-pointer bg-transparent border-0 p-0"
                onClick={() => onToggleInclude?.(!isIncluded)}
              >
                {isIncluded ? t('common.enabled', { defaultValue: 'Included' }) : t('common.optional', { defaultValue: 'Optional' })}
              </button>
              <Switch
                checked={isIncluded}
                onCheckedChange={onToggleInclude}
                disabled={isSpinning || !hasItems}
              />
            </div>
          ) : null}
        </div>

        <div className={`w-full relative px-10 max-[480px]:px-0 transition-opacity duration-200 ${
          isRestricted ? 'opacity-35 pointer-events-none' : isOptional && !isIncluded ? 'opacity-40' : 'opacity-100'
        }`}>
          <Carousel
            setApi={setApi}
            opts={{ align: 'center', loop: true, watchDrag: !isSpinning && !isRestricted, dragFree: true, direction: i18n.dir() }}
            className="w-full"
          >
            <CarouselContent className="-ms-2.5">
              {hasItems ? (
                duplicatedList.map((item, itemIdx) => {
                  const imageUrl = bestImageUrl(item);
                  const isFocused = itemIdx === focusIdx && !isRestricted && (!isOptional || isIncluded);
                  const isSelected = selectedIdx !== null && list.length > 0 && (itemIdx % list.length) === (selectedIdx % list.length);
                  return (
                    <CarouselItem
                      key={`${item.id}-${itemIdx}`}
                      className="ps-2.5 basis-1/5 max-[700px]:basis-1/3 flex items-center justify-center cursor-pointer"
                      onClick={() => !isSpinning && handleItemClick(itemIdx, item)}
                    >
                      <div
                        className={`relative h-[92px] w-[92px] rounded-[12px] overflow-hidden flex items-center justify-center border-[1.5px] transition-all duration-250 ease-in-out select-none bg-white
                    ${isFocused
                            ? 'scale-108 opacity-100 border-[#2f6e51] shadow-[0_4px_12px_rgba(0,0,0,0.06)] z-10'
                            : 'scale-92 opacity-55 z-0 hover:opacity-85'}
                    ${isSelected ? '!border-[#2f6e51] !shadow-[0_4px_14px_rgba(47,110,81,0.16)]' : ''}`}
                      >
                        <button
                          type="button"
                          data-testid={`carousel-select-circle-${roleKey}-${item.id}`}
                          aria-pressed={isSelected}
                          aria-label={t('common.toggleItem', { defaultValue: 'Toggle item' })}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isSpinning) return;
                            if (isSelected) {
                              setIdx(null);
                              setActiveFloaterItemId(null);
                            } else {
                              handleItemClick(itemIdx, item);
                            }
                          }}
                          className={`absolute top-[5px] end-[5px] w-6 h-6 rounded-full border-2 flex items-center justify-center z-[5] transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-[#2f6e51] border-[#2f6e51] shadow-[0_2px_4px_rgba(0,0,0,0.15)]'
                              : 'bg-white/95 border-[#6b655c] hover:border-[#2f6e51] shadow-[0_1px_3px_rgba(0,0,0,0.1)]'
                          }`}
                        >
                          {isSelected && (
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                              <path d="M20 6L9 17L4 12" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          )}
                        </button>
                        {imageUrl ? (
                          <img
                            src={imageUrl}
                            alt={item.name || label}
                            className="max-h-full max-w-full object-contain pointer-events-none p-2.5"
                            draggable={false}
                          />
                        ) : (
                          <div className="text-center text-[#6b655c] p-1">
                            <ImageOff className="!h-3.5 !w-3.5 mx-auto" />
                            <span className="text-[8px] block whitespace-nowrap overflow-hidden text-ellipsis px-0.5 max-w-[60px] mx-auto">
                              {item.name || item.title || t('common.garment', { defaultValue: 'Garment' })}
                            </span>
                          </div>
                        )}
                      </div>
                    </CarouselItem>
                  );
                })
              ) : (
                <CarouselItem className="ps-2.5 basis-full flex items-center justify-center cursor-pointer">
                  <div className="relative h-[92px] w-[92px] bg-accent-beige rounded-[12px] overflow-hidden flex items-center justify-center border-[1.5px] border-dashed border-[#d8d4cb] select-none">
                    <div className="text-center p-2 text-[#6b655c]">
                      <ImageOff className="!h-3.5 !w-3.5 mx-auto" />
                      <span className="text-[9px] block font-semibold">{t('common.noResults')}</span>
                    </div>
                  </div>
                </CarouselItem>
              )}
            </CarouselContent>

            {hasItems && list.length > 1 && !isRestricted && (
              <>
                <Button
                  variant="outline"
                  size="icon"
                  className="absolute top-8 start-0 rounded-full h-[34px] w-[34px] z-10 bg-white border border-[#ece7de] shadow-[0_2px_6px_rgba(0,0,0,0.06)] text-[#1a1a1a] flex items-center justify-center hover:bg-[#f6f4ef]"
                  disabled={isSpinning}
                  onClick={() => api?.scrollPrev()}
                > 
                  <ChevronLeft className="!h-4 !w-4" />
                  <span className="sr-only">{t('components.dressMeShuffler.previous_slide', { defaultValue: 'Previous slide' })}</span>
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="absolute top-8 end-0 rounded-full h-[34px] w-[34px] z-10 bg-white border border-[#ece7de] shadow-[0_2px_6px_rgba(0,0,0,0.06)] text-[#1a1a1a] flex items-center justify-center hover:bg-[#f6f4ef]"
                  disabled={isSpinning}
                  onClick={() => api?.scrollNext()}
                >
                  <ChevronRight className="!h-4 !w-4" />
                  <span className="sr-only">{t('components.dressMeShuffler.next_slide', { defaultValue: 'Next slide' })}</span>
                </Button>
              </>
            )}
          </Carousel>
        </div>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
      {/* ============ LEFT PANEL: Planner ============ */}
      <div className="md:col-span-1">
        <div
          className="bg-white rounded-[20px] shadow-[0_12px_36px_rgba(20,30,25,0.06)] p-5"
          data-testid="shuffler-planner-sidebar"
        >
          <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--primary-color)]">
            <Sparkles className="!h-3.5 !w-3.5 text-[var(--primary-color)]" />
            <span>{t('stylist.personalStylist', { defaultValue: 'Personal Stylist' })}</span>
          </div>
          <h2 className="text-xl font-extrabold text-[var(--dark-color)] mt-2.5 mb-1 max-[480px]:text-[16px]">
            {t('stylist.planYourOutfit', { defaultValue: 'Plan Your Outfit' })}
          </h2>
          <p className="mb-5 text-sm text-[var(--text-color)] leading-[22px] font-semibold">
            {t('stylist.planYourOutfitDesc', { defaultValue: 'Choose your schedule, style and preferred tag.' })}
          </p>

          <Button
            variant="outline"
            onClick={onOpenCalendar}
            className="relative rounded-[12px] flex items-center justify-center !gap-2.5 w-full h-[52px] !border !border-[var(--primary-color)] font-semibold text-[14px] text-[var(--primary-color)] bg-white !transition-none !duration-0 mb-5 !shadow-none hover:text-[var(--dark-color)] hover:!border-[var(--dark-color)] [&:hover_.chevron-accent]:text-[var(--dark-color)] [&:hover_.icon-accent]:text-[var(--dark-color)]"
            data-testid="stylist-open-calendar-btn"
            disabled={isSpinning}
          >
            <CalendarDays className="icon-accent !h-4 !w-4 text-[var(--primary-color)]" />
            <span>{t('calendar.viewCalendar', { defaultValue: 'View 7-Day Planner' })}</span>
            <ChevronRight className="chevron-accent absolute end-4 !h-4 !w-4 text-[var(--primary-color)]" />
          </Button>

          <div className="flex items-center justify-between p-[15px_20px] rounded-[12px] bg-primary-shadow border border-border w-full mb-5">
            <div className="flex items-center gap-2.5">
              <CalendarDays className="!h-[25px] !w-[25px] text-[var(--primary-color)]" />
              <div className="text-start">
                <Label htmlFor="include-calendar" className="text-[13px] mb-0 font-bold block cursor-pointer select-none text-[var(--dark-color)]">
                  {t('stylist.todayEvents', { defaultValue: "Today's Agenda" })}
                </Label>
                <span className="text-[10px] text-[var(--text-color)] block">
                  {includeCalendar
                    ? t('stylist.calendarSyncOn', { defaultValue: 'Syncing calendar items' })
                    : t('stylist.calendarSyncOff', { defaultValue: 'Toggle to check events' })}
                </span>
              </div>
            </div>
            <Switch id="include-calendar" checked={includeCalendar} onCheckedChange={setIncludeCalendar} disabled={isSpinning} />
          </div>

          {includeCalendar && (
            <div className="w-full rounded-[14px] border border-[#ccc] bg-white p-[15px_20px] flex flex-col gap-2.5 text-start mb-[15px] animate-[shufflerFadeIn_0.2s_ease-out]">
              <div className="text-[10px] font-extrabold text-[#666] uppercase tracking-[0.08em]">
                {t('stylist.todaysAgenda', { defaultValue: "Today's Schedule" })}
              </div>
              {calendarLoading ? (
                <div className="text-[12.5px] text-[#9a9a92] py-1 flex items-center gap-2">
                  <Loader2 className="!h-3.5 !w-3.5 text-[var(--primary-color)] animate-spin" />
                  {t('common.loading')}
                </div>
              ) : calendarEvents.length === 0 ? (
                <div className="text-sm text-[#666] italic">
                  {t('stylist.noEventsToday', { defaultValue: 'No events scheduled for today.' })}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {calendarEvents.slice(0, 4).map((evt, idx) => (
                    <div key={idx} className="text-[13px] flex items-center gap-2.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#2f6e51] flex-shrink-0" />
                      <span className="font-semibold text-[#1a1a1a] whitespace-nowrap overflow-hidden text-ellipsis">{evt.summary}</span>
                      {evt.start?.dateTime && (
                        <span className="text-[11.5px] text-[#9a9a92] ms-auto font-medium">
                          {new Date(evt.start.dateTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                  ))}
                  {calendarEvents.length > 4 && (
                    <div className="text-xs text-[#9a9a92] ps-4">
                      {t('stylist.moreEvents', { defaultValue: `+${calendarEvents.length - 4} more events`, count: calendarEvents.length - 4 })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col gap-3.5">
            <div className="text-base font-extrabold text-[var(--dark-color)]">
              {t('stylist.outfitPreferences', { defaultValue: 'Outfit Preferences' })}
            </div>
            <div className="relative">
              <label className="text-[14px] font-semibold text-text-brand mb-[15px] block leading-none">
                {t('stylist.tagFilterLabel', { defaultValue: 'Tag' })}
              </label>
              <div className="relative flex items-center">
                <ShoppingBag className="absolute start-[14px] top-[16px] !h-3.5 !w-3.5 text-[var(--primary-color)] pointer-events-none" />
                <Input
                  value={tagInput}
                  onChange={(e) => {
                    setTagInput(e.target.value);
                    setShowSuggestions(true);
                    if (!e.target.value) setSelectedTag('');
                  }}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                  placeholder={t('stylist.tagFilterPlaceholder', { defaultValue: 'e.g. Work, Gym, Casual' })}
                  className="!ps-[35px]"
                  disabled={isSpinning}
                />
                {tagInput && (
                  <button
                    type="button"
                    aria-label={t('common.clear', { defaultValue: 'Clear' })}
                    onClick={() => {
                      setTagInput('');
                      setSelectedTag('');
                    }}
                    className="absolute end-3 min-w-[24px] min-h-[24px] items-center justify-center text-primary-brand bg-transparent border-none cursor-pointer flex hover:text-[#1a1a1a]"
                  >
                    <X className="!h-3.5 !w-3.5" />
                  </button>
                )}
              </div>

              {showSuggestions && tagSuggestions.length > 0 && (
                <div className="absolute z-20 inset-x-0 max-h-[170px] overflow-y-auto bg-white border border-[#ece7de] rounded-[12px] shadow-[0_10px_24px_rgba(0,0,0,0.08)] p-1.5">
                  {tagSuggestions.map((tag) => (
                    <button
                      key={tag}
                      onClick={() => {
                        setTagInput(tag);
                        setSelectedTag(tag);
                        setShowSuggestions(false);
                      }}
                      className="w-full text-start px-3 py-[9px] text-[12.5px] text-[#1a1a1a] bg-transparent border-none rounded-lg cursor-pointer transition-colors duration-150 hover:bg-[#f0f7f3] hover:text-[#2f6e51]"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative">
              <label className="text-[14px] font-semibold text-text-brand mb-[15px] block leading-none">
                {t('stylist.styleFilterLabel', { defaultValue: 'Style' })}
              </label>
              <Select
                value={selectedStyle}
                onValueChange={setSelectedStyle}
                disabled={isSpinning}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t("stylist.selectStyle", { defaultValue: "Select Style" })} />
                </SelectTrigger>
                <SelectContent>
                  {DRESS_CODE_OPTIONS.map((style) => (
                    <SelectItem
                      key={style}
                      value={style}
                      className="text-[12px] rounded-[12px] font-semibold px-2.5 py-[9px] text-text-brand hover:bg-primary-brand hover:text-white"
                    >
                      {style === "all" ? t("taxonomy.dress_code.all", { defaultValue: "All Styles" }) : labelForDressCode(style, t)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </div>

      {/* ============ RIGHT PANEL: 6 Dedicated Carousels ============ */}
      <div className="md:col-span-3">
        <div className="bg-white rounded-[20px] shadow-[0_12px_36px_rgba(20,30,25,0.06)] p-5 flex flex-col">
          <div className="flex items-start justify-between gap-4 flex-wrap max-[480px]:gap-2 mb-4">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--primary-color)]">
                <Sparkles className="!h-3.5 !w-3.5 text-[var(--primary-color)]" />
                <span>{t('stylist.aiOutfitBuilder', { defaultValue: 'AI Outfit Builder' })}</span>
              </div>
              <h2 className="text-xl font-extrabold text-[var(--dark-color)] mt-2.5 mb-1 max-[480px]:text-[16px]">
                {t('stylist.createTodaysLook', { defaultValue: "Create today's look" })}
              </h2>
              <p className="text-sm text-[var(--text-color)] leading-[22px] font-semibold max-[480px]:mb-2">
                {t('stylist.swipeOrLetAi', { defaultValue: 'Swipe through your wardrobe or let AI select an outfit.' })}
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="flex items-center gap-1.5 border border-[#ece7de] rounded-full px-3.5 py-1.5 text-[12px] font-bold text-[#1a1a1a] bg-white whitespace-nowrap">
                <ShoppingBag className="!h-3.5 !w-3.5" />
                <span>{t('stylist.itemsCount', { defaultValue: `${items.length} items`, count: items.length })}</span>
              </div>
            </div>
          </div>

          {editingProposal?.id && (
            <div
              className="mb-4 flex items-center justify-between gap-3 flex-wrap rounded-[12px] border border-[var(--primary-color)]/30 bg-[#f0f7f3] px-4 py-2.5"
              data-testid="planner-editing-proposal-banner"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CalendarDays className="h-4 w-4 text-[var(--primary-color)] shrink-0" />
                <div className="text-xs font-semibold text-[var(--dark-color)] truncate">
                  {isEditingSavedOutfit
                    ? t('stylist.editingSavedOutfitBanner', {
                        defaultValue: 'Editing Saved Outfit ({{name}}) — swipe to swap pieces',
                        name: editingProposal.name || editingProposal.title || '',
                      })
                    : t('stylist.editingDailyBanner', {
                        defaultValue: 'Editing Daily Suggestion ({{date}}) — swipe any carousel to swap pieces',
                        date: editingProposal.date || '',
                      })}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {swapTargetSlots && swapTargetSlots.size > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowAllSwapLayers((prev) => !prev)}
                    className="h-7 px-2.5 text-xs rounded-full bg-white text-[var(--primary-color)] border-[var(--primary-color)]/40 hover:bg-white/90"
                    data-testid="planner-toggle-all-layers-btn"
                  >
                    {showAllSwapLayers
                      ? t('stylist.focusSelectedLayers', { defaultValue: 'Focus selected' })
                      : t('stylist.showAllLayers', { defaultValue: 'Show all layers' })}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditingProposal(null);
                    clearAllSelections();
                  }}
                  className="h-7 px-2.5 text-xs rounded-full text-[var(--dark-color)] hover:bg-white/80"
                  data-testid="planner-cancel-edit-proposal-btn"
                >
                  <X className="h-3.5 w-3.5 me-1" />
                  {t('common.cancel', { defaultValue: 'Cancel' })}
                </Button>
              </div>
            </div>
          )}

          {/* Mode Switch Pills */}
          {(!swapTargetSlots || showAllSwapLayers) && (
          <div className="flex items-center gap-2 mb-4 p-1 bg-muted/30 rounded-xl w-fit border border-border">
            <button
              type="button"
              onClick={() => setIsFullBodyMode(false)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                !isFullBodyMode
                  ? 'bg-white text-dark-brand shadow-xs border border-border/80'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Shirt className="h-3.5 w-3.5" />
              <span>{t('stylist.modeSeparates', { defaultValue: 'Separates (Top & Bottom)' })}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFullBodyMode(true)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                isFullBodyMode
                  ? 'bg-white text-dark-brand shadow-xs border border-border/80'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Sparkle className="h-3.5 w-3.5" />
              <span>{t('stylist.modeFullBody', { defaultValue: 'Full Body (Dress / Jumpsuit / Sari)' })}</span>
            </button>
          </div>
          )}

          {/* 7 Dedicated Carousels */}
          <div className="flex flex-col gap-3.5 w-full" data-testid="shuffler-carousels-container">
            {/* 1a. Outer Layer / Shell Carousel */}
            {showSwapSlot('outerwear_shell') && renderRow(
              'outerwear_shell',
              t('taxonomy.categories.outer_layer', { defaultValue: 'Outer Layer / Shell' }),
              filteredOuterwearShells,
              outerwearShellFocusIdx,
              outerwearShellSelectedIdx,
              setOuterwearShellSelectedIdx,
              setOuterwearShellApi,
              outerwearShellApi,
              {
                isOptional: true,
                isIncluded: includeOuterwearShell,
                onToggleInclude: setIncludeOuterwearShell,
              }
            )}

            {/* 1b. Mid Layer Carousel */}
            {showSwapSlot('mid_layer') && renderRow(
              'mid_layer',
              t('taxonomy.categories.mid_layer', { defaultValue: 'Mid Layer' }),
              filteredMidLayers,
              outerwearFocusIdx,
              outerwearSelectedIdx,
              setOuterwearSelectedIdx,
              setOuterwearApi,
              outerwearApi,
              {
                isOptional: true,
                isIncluded: includeOuterwear,
                onToggleInclude: setIncludeOuterwear,
              }
            )}

            {/* 2. Full Body Carousel */}
            {showSwapSlot('dress') && renderRow(
              'full_body',
              t('taxonomy.categories.full_body', { defaultValue: 'Full Body' }),
              filteredFullBodies,
              fullBodyFocusIdx,
              fullBodySelectedIdx,
              setFullBodySelectedIdx,
              setFullBodyApi,
              fullBodyApi,
              {
                isRestricted: !isFullBodyMode,
                restrictionLabel: t('stylist.restrictedBySeparates', { defaultValue: 'Disabled for Top & Bottom separates' }),
                onUnlock: () => setIsFullBodyMode(true),
              }
            )}

            {/* 3. Top Carousel */}
            {showSwapSlot('top') && renderRow(
              'top',
              labelForRole('top', t),
              filteredTops,
              topFocusIdx,
              topSelectedIdx,
              setTopSelectedIdx,
              setTopApi,
              topApi,
              {
                isRestricted: isFullBodyMode,
                restrictionLabel: t('stylist.restrictedByFullBody', { defaultValue: 'Disabled for Full-Body looks' }),
                onUnlock: () => setIsFullBodyMode(false),
              }
            )}

            {/* 4. Bottom Carousel */}
            {showSwapSlot('bottom') && renderRow(
              'bottom',
              labelForRole('bottom', t),
              filteredBottoms,
              bottomFocusIdx,
              bottomSelectedIdx,
              setBottomSelectedIdx,
              setBottomApi,
              bottomApi,
              {
                isRestricted: isFullBodyMode,
                restrictionLabel: t('stylist.restrictedByFullBody', { defaultValue: 'Disabled for Full-Body looks' }),
                onUnlock: () => setIsFullBodyMode(false),
              }
            )}

            {/* 5. Shoes Carousel */}
            {showSwapSlot('shoes') && renderRow(
              'shoes',
              labelForRole('shoes', t),
              filteredShoes,
              shoeFocusIdx,
              shoeSelectedIdx,
              setShoeSelectedIdx,
              setShoeApi,
              shoeApi
            )}

            {/* 6. Accessories Carousel */}
            {showSwapSlot('accessory') && renderRow(
              'accessories',
              labelForRole('accessory', t),
              filteredAccessories,
              accessoryFocusIdx,
              accessorySelectedIdx,
              setAccessorySelectedIdx,
              setAccessoryApi,
              accessoryApi,
              {
                isOptional: true,
                isIncluded: includeAccessory,
                onToggleInclude: setIncludeAccessory,
                headerExtra: availableAccessoryTypes.length > 2 ? (
                  <div className="flex items-center gap-1 flex-wrap" data-testid="accessory-subfilter-pills">
                    {availableAccessoryTypes.map((subType) => (
                      <button
                        key={subType}
                        type="button"
                        onClick={() => {
                          const currentlySelectedItem = accessorySelectedIdx != null && filteredAccessories.length > 0
                            ? filteredAccessories[accessorySelectedIdx % filteredAccessories.length]
                            : null;
                          const nextList = subType === 'all'
                            ? baseFilteredAccessories
                            : baseFilteredAccessories.filter((it) => detectAccessoryRole(it) === subType);
                          const preservedIdx = currentlySelectedItem
                            ? nextList.findIndex((it) => it?.id === currentlySelectedItem.id)
                            : -1;
                          setAccessorySubFilter(subType);
                          if (preservedIdx !== -1) {
                            setAccessoryFocusIdx(preservedIdx);
                            setAccessorySelectedIdx(preservedIdx);
                            accessoryApi?.scrollTo(preservedIdx, false);
                          } else {
                            setAccessoryFocusIdx(0);
                            setAccessorySelectedIdx(null);
                            accessoryApi?.scrollTo(0, false);
                          }
                        }}
                        className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-full border transition-colors cursor-pointer ${
                          (accessorySubFilter || 'all') === subType
                            ? 'bg-[var(--primary-color)] text-white border-[var(--primary-color)]'
                            : 'bg-white text-[var(--text-color)] border-[#d8d4cb] hover:border-[var(--primary-color)]'
                        }`}
                      >
                        {subType === 'all'
                          ? t('common.all', { defaultValue: 'All' })
                          : labelForRole(subType, t)}
                      </button>
                    ))}
                  </div>
                ) : null,
              }
            )}
          </div>

          {stylistAdvice?.text && (
            <div
              className={`p-[16px_18px] rounded-2xl border text-start mt-4 ${
                stylistAdvice.isWarning
                  ? 'border-amber-300 bg-amber-50/80 dark:border-amber-700 dark:bg-amber-950/50'
                  : 'border-accent/20 bg-accent/5'
              }`}
              data-testid="shuffler-stylist-advice"
            >
              <span
                className={`text-[13px] font-bold flex items-center gap-1.5 mb-1.5 ${
                  stylistAdvice.isWarning ? 'text-amber-800 dark:text-amber-200' : 'text-accent'
                }`}
              >
                <Sparkles className={`h-3.5 w-3.5 shrink-0 ${stylistAdvice.isWarning ? 'text-amber-600 dark:text-amber-300' : 'text-accent'}`} />
                {t('stylist.aiRationale', { defaultValue: "Stylist's Advice" })}
              </span>
              <p className="text-[13.5px] text-foreground font-medium leading-[1.65]">
                {stylistAdvice.text}
              </p>
            </div>
          )}

          {aestheticEval && (aestheticEval.issues.length > 0 || aestheticEval.wardrobe_gap_note) && (
            <OutfitAestheticNotice
              evaluation={aestheticEval}
              defaultExpanded={true}
              outfitItems={shufflerPieceList}
              closetItems={items}
              onReplaceItem={handleReplaceSlotItem}
              className="mt-4"
            />
          )}

          {/* Action Buttons */}
          <div className="flex items-center gap-3 mt-5 flex-wrap sm:flex-nowrap">
            <Button
              onClick={handleShuffle}
              disabled={isSpinning}
              data-testid="shuffler-generate-btn"
              className="h-auto w-full rounded-full border-0 bg-[var(--primary-color)] px-7 py-3 font-sans text-sm font-medium text-white shadow-none transition-all duration-300 hover:-translate-y-0.5 hover:bg-[var(--primary-hover)] hover:text-white hover:shadow-[0_10px_30px_rgba(31,92,69,0.22)]"
            >
              <Sparkles className={`!h-3.5 !w-3.5 ${isSpinning ? 'animate-spin' : ''}`} />
              {t('stylist.autoOutfit', { defaultValue: 'Auto' })}
            </Button>

            <Button
              onClick={() => handleSave('update')}
              disabled={saving || isSpinning || currentOutfitPieces.length === 0}
              variant="outline"
              data-testid="shuffler-save-btn"
              className={`w-full h-auto rounded-full px-7 py-3 font-sans text-sm font-semibold shadow-none transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[var(--shadow-medium)] ${
                aestheticEval?.issues?.length > 0
                  ? 'border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
                  : editingProposal?.id
                    ? 'border border-[var(--primary-color)] bg-[var(--primary-color)]/10 text-[var(--dark-color)] hover:bg-[var(--primary-color)]/15'
                    : 'border border-black/10 bg-white text-[var(--dark-color)] hover:bg-white hover:text-[var(--primary-color)]'
              }`}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin me-2" /> : <Save className="h-4 w-4 me-2" />}
              {isEditingSavedOutfit
                ? (aestheticEval?.issues?.length > 0
                  ? t('stylist.updateSavedOutfitAnyway', { defaultValue: 'Update Outfit Anyway' })
                  : t('stylist.updateSavedOutfit', { defaultValue: 'Update Outfit' }))
                : isEditingDailyProposal
                  ? (aestheticEval?.issues?.length > 0
                    ? t('stylist.updateDailyAnyway', { defaultValue: 'Update Daily Look Anyway' })
                    : t('stylist.updateDailyLook', { defaultValue: 'Update Daily Look' }))
                  : (aestheticEval?.issues?.length > 0
                    ? t('aesthetics.saveAnyway', { defaultValue: 'Save Anyway' })
                    : t('common.save', { defaultValue: 'Save Outfit' }))}
            </Button>

            {editingProposal?.id && (
              <Button
                onClick={() => handleSave('as_new')}
                disabled={saving || isSpinning || currentOutfitPieces.length === 0}
                variant="outline"
                data-testid="shuffler-save-as-new-btn"
                className="w-full h-auto rounded-full px-6 py-3 font-sans text-sm font-semibold shadow-none transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[var(--shadow-medium)] border border-black/10 bg-white text-[var(--dark-color)] hover:bg-white hover:text-[var(--primary-color)]"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin me-2" /> : <Save className="h-4 w-4 me-2" />}
                {t('stylist.saveAsNewOutfit', { defaultValue: 'Save as New' })}
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Item Detail Floater */}
      <ItemFloater itemId={activeFloaterItemId} onClose={handleCloseFloater} fromOutfits={true} />
    </div>
  );
}
