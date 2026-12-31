import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useStoreState } from '@/lib/createSimpleStore';
import { stylistUIStore } from '@/lib/stylistUIStore';
import { shufflerUIStore, requestShufflerSlotReplacement } from '@/lib/shufflerUIStore';
import {
  buildOutfitItemsMap,
  buildOutfitSavePayload,
  buildDailyProposalUpdatePayload,
  extractOutfitDetailColors,
  proposalToOutfit as buildProposalOutfit,
  replaceOutfitPiece,
  addGarmentToDraft,
  removeGarmentsFromDraft,
} from '@/lib/outfitComposition';
import { PieceThumbnail, OutfitMetricsPanel } from '@/components/stylist/OutfitDetailShared';
import { useTranslation } from 'react-i18next';
import {
  Mic,
  Image as ImgIcon,
  Send,
  CloudSun,
  Calendar as CalIcon,
  Square,
  Sparkles,
  X,
  Volume2,
  VolumeX,
  MessageSquare,
  PanelLeft,
  Plus,
  UserRound,
  TrendingUp,
  ShoppingBag,
  RefreshCw,
  Repeat2,
  Trash2,
  MapPin,
  Bell,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  Share2,
  ShirtIcon, 
  Key, Shirt, CalendarCheck2, CalendarPlus,
  Search, Info
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { Pencil, Check } from 'lucide-react';
import { useClosetStore } from '@/lib/useClosetStore';
import { bestImageUrl, resolveMediaUrl } from '@/lib/itemImage';
import { useLocalStorageSync } from '@/lib/useLocalStorageSync';
import { usePinchGridDensity, PinchDensityControl, PinchFeedbackBadge } from "@/hooks/usePinchGridDensity";
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useTierLimits } from '@/hooks/useTierLimits';
import { WaveformAudioPlayer } from '@/components/WaveformAudioPlayer';
import { ConversationSidebar } from '@/components/stylist/ConversationSidebar';
import { OutfitCanvasMessage } from '@/components/OutfitCanvas';
import AvatarViewer from '@/components/AvatarViewer2D';
import OutfitPiecePreview from '@/components/OutfitPiecePreview';
import OutfitAestheticNotice from '@/components/stylist/OutfitAestheticNotice';
import DressingRoom3D from '@/components/DressingRoom3D';
import { labelForRole, labelForDressCode, isMidLayerGarment } from '@/lib/taxonomy';
import { formatOutfitTitle, formatOutfitDescription } from '@/lib/outfitLocalization';
import { OutfitRecommendationCard } from '@/components/stylist/OutfitRecommendationCard';
import { ItemFloater } from '@/components/stylist/ItemFloater';
import HarmonyBadge from '@/components/stylist/HarmonyBadge';
import ShareOutfitModal from '@/components/stylist/ShareOutfitModal';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import DressMeShuffler, { detectAccessoryRole, isOuterShellGarment } from '@/components/stylist/DressMeShuffler';
import OutfitPlannerPane from '@/components/stylist/OutfitPlannerPane';
import OutfitAddItemModal from '@/components/stylist/OutfitAddItemModal';
import StylistGuidedTour from '@/components/stylist/StylistGuidedTour';
import { useOutfitEvaluation } from '@/lib/outfitAesthetics';
import {
  extractEvaluationMetrics,
  calculateOverallMatchingGrade,
} from '@/lib/outfitMetrics';
import { AttachmentPicker } from '@/components/stylist/AttachmentPicker';
import { api, client } from '@/lib/api';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth';
import { useOutfitStore, prewarmOutfits } from '@/lib/useOutfitStore';
import { localizeStarterItem } from '@/lib/onboardingStore';
import { useLocation as useAppLocation } from '@/lib/location';
import { useDailySuggestionsStore } from '@/lib/dailySuggestionsStore';
import {
  prewarmStylist,
  loadStylistMessages,
  setStylistActiveSession,
  setStylistMessages,
  setStylistSessions,
  addStylistMessage,
} from '@/lib/stylistStore';
import {
  isSTTSupported,
  isTTSSupported,
  startDictationSession,
  speak,
  cancelSpeak,
} from '@/lib/speech';
import ClosetBanner from "../assets/img/inner6.webp";
import { PageHeroBanner } from '@/components/ui/PageHeroBanner';
const base64ToUrl = (b64, mime = 'audio/mpeg') => {
  if (!b64) return null;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: mime });
  return URL.createObjectURL(blob);
};

const formatWeekday = (date, t) => {
  const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const key = `calendar.days.${days[date.getDay()]}`;
  const defaults = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return t(key, { defaultValue: defaults[date.getDay()] }).toUpperCase();
};

const formatMonthDay = (date, t) => {
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const monthKey = `calendar.months.${months[date.getMonth()]}`;
  const monthDefaults = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthStr = t(monthKey, { defaultValue: monthDefaults[date.getMonth()] });
  return `${monthStr} ${date.getDate()}`;
};

const getOutfitPiecesMap = (o, closetItems = []) =>
  buildOutfitItemsMap(o, closetItems, {
    indexedKeys: true,
    bestImage: bestImageUrl,
    localizeItem: localizeStarterItem,
  });

const getRecommendationPiecesMap = (rec, closetItems = []) =>
  buildOutfitItemsMap(rec?.items || [], closetItems, {
    indexedKeys: true,
    bestImage: bestImageUrl,
    localizeItem: localizeStarterItem,
  });

const getWeekdayName = (day, locale) => {
  const days = {
    monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, sunday: 0
  };
  const date = new Date(2026, 4, 24 + days[day.toLowerCase()]); // May 24, 2026 is a Sunday (0).
  return new Intl.DateTimeFormat(locale || 'en', { weekday: 'long' }).format(date);
};

const getFrequencyLabel = (freq, weekday, lang, t) => {
  if (!freq) return '';
  switch (freq) {
    case 'everyday':
      return t('pages.admin.daily_utc', { defaultValue: 'Everyday' }).split(' ')[0].replace(':', '');
    case 'every_other_day':
      return t('profile.everyOtherDay', { defaultValue: 'Every Other Day' });
    case 'three_times_a_week':
      return t('profile.threeTimesAWeek', { defaultValue: 'Three Times a Week' });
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

const getStyleLabel = (styleOpt, customStyle, t) => {
  if (!styleOpt) return '';
  if (styleOpt === 'tags') {
    return customStyle || labelForDressCode('tags', t);
  }
  if (styleOpt === 'custom') {
    return customStyle || t('credits.custom', { defaultValue: 'Custom' });
  }
  return labelForDressCode(styleOpt, t);
};

const formatLocalDate = (date) => {
  if (!date) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getWeekdayShortName = (dayIndex, locale) => {
  const date = new Date(2026, 4, 24 + dayIndex); // May 24, 2026 is Sunday
  return new Intl.DateTimeFormat(locale || 'en', { weekday: 'short' }).format(date);
};

const QUICK_VIBE_ITEMS = [
  { id: 'black_t_shirt', query: 'Black T-shirt' },
  { id: 'business_meeting', query: 'Business meeting' },
  { id: 'summer_barbecue', query: 'Summer barbecue' },
  { id: 'mall_shopping', query: 'Mall shopping' },
  { id: 'rainy_day', query: 'Rainy day' },
  { id: 'stone_washed_jeans', query: 'Stone-washed jeans' },
  { id: 'colorful_summer', query: 'Colorful summer' },
  { id: 'casual_chic', query: 'Casual chic' },
];

const getDaysInMonth = (date) => {
  const year = date.getFullYear();
  const month = date.getMonth();
  // First day of the month
  const firstDay = new Date(year, month, 1);
  // Last day of the month
  const lastDay = new Date(year, month + 1, 0);
  const days = [];

  // Day of week of the first day (0 = Sunday, 1 = Monday, etc.)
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

  // Padding days from the next month to make a complete 42-day grid
  const remaining = 42 - days.length;
  for (let i = 1; i <= remaining; i++) {
    const d = new Date(year, month + 1, i);
    days.push({ date: d, isCurrentMonth: false });
  }
  return days;
};

export default function Stylist() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const loc = useAppLocation();
  const navigate = useNavigate();
  const location = useLocation();
  const [activeTab, setActiveTab] = useLocalStorageSync('dressapp.stylist.activeTab', 'chat');
  const [keyErrorOpen, setKeyErrorOpen] = useState(false);
  const shuffleScrollRef = useRef(null);
  const todayRef = useRef(null);
  const isAiConfigValid = () => {
    // DressApp Stylist runs on managed Google Gemini across all tiers.
    return true;
  };
  const setActiveTabRef = useRef(setActiveTab);
  setActiveTabRef.current = setActiveTab;
  useEffect(() => {
    if (location.state?.tab) {
      setActiveTabRef.current(location.state.tab);
    } else {
      const params = new URLSearchParams(location.search);
      const tabParam = params.get('tab');
      if (tabParam) {
        setActiveTabRef.current(tabParam);
      } else if (params.get('onboarded') === '1' || params.get('tour') === '1') {
        setActiveTabRef.current('shuffle');
      }
    }
  }, [location]);

  // Conversation state
  const [sessions, setSessions] = useStoreState(stylistUIStore, 'sessions');
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [activeSessionId, setActiveSessionId] = useStoreState(stylistUIStore, 'activeSessionId');
  const getOutfitName = (name) => formatOutfitTitle(name, t);

  const getOutfitDescription = (desc) => formatOutfitDescription(desc, t, labelForDressCode);
  const [messages, setMessages] = useStoreState(stylistUIStore, 'messages');
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const messagesEndRef = useRef(null);
  const lastAssistantRef = useRef(null);
  // Outfits, Notifications, and Calendar states
  const { items: outfits, loading: outfitsLoading, incrementalSync, upsert, remove } = useOutfitStore({ prewarm: true });
  const hasOutfitsRef = useRef(Boolean(outfits?.length));
  hasOutfitsRef.current = Boolean(outfits?.length);
  useEffect(() => {
    if (user && !hasOutfitsRef.current) {
      prewarmOutfits({ force: true }).catch(() => {});
    }
  }, [user]);

  const [notifications, setNotifications] = useStoreState(stylistUIStore, 'notifications');
  const [calendarStartDate, setCalendarStartDate] = useStoreState(stylistUIStore, 'calendarStartDate');
  const [selectedOutfitForDetail, setSelectedOutfitForDetail] = useStoreState(stylistUIStore, 'selectedOutfitForDetail');
  const [plannerOutfit, setPlannerOutfit] = useState(null);
  const [editingProposal] = useStoreState(shufflerUIStore, 'editingProposal');
  const hasPlannerGarments = Boolean((plannerOutfit?.garments?.length > 0) || (plannerOutfit?.items?.length > 0));
  const isActivelyEditingSavedOutfit = Boolean(editingProposal?.id && editingProposal?.sourceType === 'saved_outfit' && hasPlannerGarments);
  const [selectedSavedOutfit, setSelectedSavedOutfit] = useState(null);
  const [shareDetailModalOpen, setShareDetailModalOpen] = useStoreState(stylistUIStore, 'shareDetailModalOpen');
  const [detailDressingRoomOpen, setDetailDressingRoomOpen] = useState(false);
  const [calendarModalOpen, setCalendarModalOpen] = useStoreState(stylistUIStore, 'calendarModalOpen');
  const [schedulingDate, setSchedulingDate] = useStoreState(stylistUIStore, 'schedulingDate');
  const [currentCalendarMonth, setCurrentCalendarMonth] = useStoreState(stylistUIStore, 'currentCalendarMonth');
  const { items: closetItems } = useClosetStore({ prewarm: true });
  const activeDetailOutfit = activeTab === 'shuffle'
    ? (selectedSavedOutfit || selectedOutfitForDetail)
    : (selectedOutfitForDetail || selectedSavedOutfit);
  const activeDetailGarments = useMemo(
    () =>
      Array.isArray(activeDetailOutfit?.garments) && activeDetailOutfit.garments.length > 0
        ? activeDetailOutfit.garments
        : (Array.isArray(activeDetailOutfit?.items) ? activeDetailOutfit.items : []),
    [activeDetailOutfit]
  );
  const activeDetailEvaluation = useOutfitEvaluation(activeDetailGarments, {
    weather: activeDetailOutfit?.weather || null,
    occasion: activeDetailOutfit?.occasion || activeDetailOutfit?.prompt || 'daily',
    location: activeDetailOutfit?.usage?.location || null,
    eventName: activeDetailOutfit?.usage?.event_name || null,
    targetDate: activeDetailOutfit?.usage?.date || null,
    closetItems,
    initialEvaluation: activeDetailOutfit?.aesthetic_evaluation || null,
    enabled: Boolean(activeDetailOutfit && activeDetailGarments.length > 0),
  });
  const [isEditingOutfit, setIsEditingOutfit] = useStoreState(stylistUIStore, 'isEditingOutfit');
  const [editOutfitName, setEditOutfitName] = useStoreState(stylistUIStore, 'editOutfitName');
  const [editOutfitDescription, setEditOutfitDescription] = useStoreState(stylistUIStore, 'editOutfitDescription');
  const [canvasSearchQuery, setCanvasSearchQuery] = useState('');
  const [visibleCanvasCount, setVisibleCanvasCount] = useState(12);
  const canvasSentinelRef = useRef(null);

  const CANVAS_GRID_CLASSES = {
    1: "grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 w-full",
    2: "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 w-full",
    3: "grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4 w-full",
    4: "grid-cols-4 sm:grid-cols-5 md:grid-cols-6 xl:grid-cols-7 gap-3 w-full",
  };

  const {
    density: canvasDensity,
    setDensity: setCanvasDensity,
    currentGridClass: canvasGridClass,
    activeFeedback: canvasFeedback,
    pinchProps: canvasPinchProps,
  } = usePinchGridDensity({
    key: "dressapp.outfits.gridDensity",
    defaultDensity: 3,
    minDensity: 1,
    maxDensity: 4,
    gridClasses: CANVAS_GRID_CLASSES,
  });

  // Vibe & keyword search filter for Outfit Canvas
  const filteredCanvasOutfits = useMemo(() => {
    if (!canvasSearchQuery || !canvasSearchQuery.trim()) return outfits || [];

    const rawQ = canvasSearchQuery.trim().toLowerCase();
    const q = rawQ.replace(/[-_]/g, ' ');
    const searchTokens = q.split(/[\s,]+/).filter((t) => t.length > 0);

    const COLOR_MAP = {
      black: ['black', 'nero', 'onyx', 'charcoal', 'שחור', 'שחורה', 'שחורים', 'שחורות'],
      white: ['white', 'ivory', 'cream', 'לבן', 'לבנה', 'לבנים', 'לבנות'],
      blue: ['blue', 'navy', 'indigo', 'כחול', 'כחולה', 'כחולים', 'כחולות', 'תכלת'],
      red: ['red', 'crimson', 'burgundy', 'maroon', 'אדום', 'אדומה', 'בורדו'],
      green: ['green', 'olive', 'emerald', 'sage', 'ירוק', 'ירוקה', 'זית'],
      brown: ['brown', 'camel', 'tan', 'khaki', 'חום', 'חומה', 'בז\'', 'בז'],
      grey: ['grey', 'gray', 'slate', 'ash', 'אפור', 'אפורה', 'אפורים'],
      yellow: ['yellow', 'mustard', 'צהוב', 'צהובה'],
      pink: ['pink', 'rose', 'ורוד', 'ורודה'],
    };

    const GARMENT_TYPES = {
      tshirt: ['t shirt', 'tshirt', 'tee', 'טי שירט', 'טי-שירט', 'חולצת טי', 'טישירט', 'חולצה קצרה'],
      shirt: ['shirt', 'button down', 'buttondown', 'collared', 'blouse', 'חולצה מכופתרת', 'מכופתרת', 'חולצה'],
      jeans: ['jeans', 'denim', "ג'ינס", "ג'ינסים", 'ג’ינס', 'גנס'],
      pants: ['pants', 'trousers', 'slacks', 'chinos', 'מכנסיים', 'מכנס'],
      shorts: ['shorts', 'ברמודה', 'מכנסיים קצרים', 'מכנס קצר'],
      sneakers: ['sneakers', 'sneaker', 'סניקרס', 'נעלי ספורט'],
      boots: ['boots', 'boot', 'מגפיים', 'מגפונים', 'מגף'],
      shoes: ['shoes', 'shoe', 'loafers', 'oxfords', 'נעליים', 'נעלי', 'מוקסינים'],
      jacket: ['jacket', 'coat', 'blazer', 'trench', 'מעיל', "ג'קט", 'ז\'קט', 'בלייזר'],
      dress: ['dress', 'שמלה', 'שמלת'],
      skirt: ['skirt', 'חצאית'],
    };

    let targetColor = null;
    for (const [colName, colWords] of Object.entries(COLOR_MAP)) {
      if (colWords.some((w) => q.includes(w))) {
        targetColor = colName;
        break;
      }
    }

    let targetGarmentType = null;
    for (const [garmentKey, garmentWords] of Object.entries(GARMENT_TYPES)) {
      if (garmentWords.some((w) => q.includes(w))) {
        targetGarmentType = garmentKey;
        break;
      }
    }

    const isStonewashed = ['stone wash', 'stonewash', 'washed', 'משופשף', 'שטיפת אבן'].some((w) => q.includes(w));
    const isBusinessMeetingQuery = [
      'business', 'meeting', 'office', 'corporate', 'formal meeting',
      'עסקים', 'פגישת עסקים', 'פגישה עסקית', 'משרד', 'פורמלי'
    ].some((w) => q.includes(w));

    const isSummerBbqQuery = [
      'barbecue', 'bbq', 'grill', 'picnic', 'ברביקיו', 'על האש', 'פיקניק'
    ].some((w) => q.includes(w));

    const isMallShoppingQuery = [
      'mall', 'shopping', 'קניון', 'קניות'
    ].some((w) => q.includes(w));

    const isRainyDayQuery = [
      'rain', 'rainy', 'wet', 'גשם', 'גשום', 'יום גשום'
    ].some((w) => q.includes(w));

    const isColorfulSummerQuery = [
      'colorful summer', 'colorful', 'bright summer', 'קיץ צבעוני', 'צבעוני'
    ].some((w) => q.includes(w));

    return (outfits || []).filter((o) => {
      const name = (o.name || '').toLowerCase();
      const desc = (o.description || o.prompt || '').toLowerCase();
      const event = (o.usage?.event_name || '').toLowerCase();
      const location = (o.usage?.location || '').toLowerCase();
      const combinedMeta = `${name} ${desc} ${event} ${location}`;

      const garments = Array.isArray(o.garments) && o.garments.length > 0
        ? o.garments
        : (Array.isArray(o.items) ? o.items : []);

      const richGarments = garments.map((g) => {
        const cid = g.closet_item_id || g.id;
        const ci = (closetItems || []).find((c) => c && (c.id === cid || c._id === cid)) || {};
        const title = (g.title || g.name || ci.title || ci.name || '').toLowerCase();
        const role = (g.role || ci.category || '').toLowerCase();
        const category = (ci.category || '').toLowerCase();
        const subCategory = (ci.sub_category || '').toLowerCase();
        const color = (ci.color || '').toLowerCase();
        const colors = Array.isArray(ci.colors) ? ci.colors.map((c) => String(c?.name || c).toLowerCase()) : [];
        const material = (ci.material || '').toLowerCase();
        const fabrics = Array.isArray(ci.fabric_materials) ? ci.fabric_materials.map((m) => String(m?.name || m).toLowerCase()) : [];
        const tags = Array.isArray(ci.tags) ? ci.tags.map((t) => String(t).toLowerCase()) : [];

        const allItemText = [title, role, category, subCategory, color, ...colors, material, ...fabrics, ...tags].join(' ');

        return {
          title,
          role,
          category,
          subCategory,
          color,
          colors,
          material,
          fabrics,
          tags,
          allItemText,
        };
      });

      // 1. Specific Color + Garment check (e.g. "Black T-shirt")
      if (targetColor && targetGarmentType) {
        const colorWords = COLOR_MAP[targetColor] || [targetColor];
        const garmentWords = GARMENT_TYPES[targetGarmentType] || [targetGarmentType];

        const hasMatchingPiece = richGarments.some((rg) => {
          const matchesColor = colorWords.some((cw) => rg.allItemText.includes(cw));
          const matchesGarment = garmentWords.some((gw) => rg.allItemText.includes(gw));
          return matchesColor && matchesGarment;
        });

        if (!hasMatchingPiece) return false;

        if (isStonewashed) {
          const hasStonewashed = richGarments.some((rg) =>
            ['stone', 'wash', 'washed', 'משופשף'].some((w) => rg.allItemText.includes(w))
          );
          if (!hasStonewashed) return false;
        }

        return true;
      }

      // 2. Stone-washed jeans query
      if (isStonewashed && (q.includes('jean') || q.includes('ג\'ינס') || q.includes('denim'))) {
        return richGarments.some((rg) => {
          const isJeans = ['jeans', 'denim', "ג'ינס"].some((w) => rg.allItemText.includes(w));
          const isWashed = ['stone', 'wash', 'washed', 'משופשף'].some((w) => rg.allItemText.includes(w));
          return isJeans && isWashed;
        });
      }

      // 3. Business Meeting: dress code and restrictions
      if (isBusinessMeetingQuery) {
        // Disqualifiers (Casual items forbidden in business meetings)
        const hasDisqualifier = richGarments.some((rg) => {
          const t = rg.allItemText;
          return (
            t.includes('shorts') || t.includes('מכנסיים קצרים') || t.includes('ברמודה') ||
            t.includes('sweatpants') || t.includes('joggers') || t.includes('טרנינג') ||
            t.includes('hoodie') || t.includes('קפוצ\'ון') ||
            t.includes('flip flop') || t.includes('flip-flop') || t.includes('slides') || t.includes('כפכפים') ||
            t.includes('ripped') || t.includes('distressed') || t.includes('קרוע') ||
            t.includes('tank top') || t.includes('גופייה')
          );
        });
        if (hasDisqualifier) return false;

        const isExplicitBusiness = ['business', 'meeting', 'office', 'corporate', 'formal', 'עסקים', 'פגישה', 'משרד'].some((w) => combinedMeta.includes(w));
        const hasBusinessPieces = richGarments.some((rg) => {
          const t = rg.allItemText;
          return (
            t.includes('blazer') || t.includes('suit') || t.includes('בלייזר') || t.includes('מקטורן') || t.includes('חליפה') ||
            t.includes('button down') || t.includes('button-down') || t.includes('collared') || t.includes('dress shirt') || t.includes('מכופתרת') ||
            t.includes('trousers') || t.includes('slacks') || t.includes('tailored') || t.includes('מחויט') || t.includes('pencil skirt') ||
            t.includes('loafers') || t.includes('oxford') || t.includes('heels') || t.includes('מוקסינים') || t.includes('עקבים')
          );
        });

        const isOnlyCasualTeeAndJeans = richGarments.every((rg) => {
          const t = rg.allItemText;
          return t.includes('t-shirt') || t.includes('tee') || t.includes('jeans') || t.includes('sneakers');
        });
        if (isOnlyCasualTeeAndJeans && !isExplicitBusiness) return false;

        return isExplicitBusiness || hasBusinessPieces;
      }

      // 4. Summer Barbecue query
      if (isSummerBbqQuery) {
        const hasWinterOrSuit = richGarments.some((rg) => {
          const t = rg.allItemText;
          return t.includes('puffer') || t.includes('heavy coat') || t.includes('wool') || t.includes('suit') || t.includes('tuxedo');
        });
        if (hasWinterOrSuit) return false;

        const isExplicitBbq = ['barbecue', 'bbq', 'grill', 'picnic', 'ברביקיו', 'על האש'].some((w) => combinedMeta.includes(w));
        const isCasualSummer = combinedMeta.includes('summer') || richGarments.some((rg) => {
          const t = rg.allItemText;
          return t.includes('shorts') || t.includes('tee') || t.includes('t-shirt') || t.includes('linen') || t.includes('sandals');
        });
        return isExplicitBbq || isCasualSummer;
      }

      // 5. Mall Shopping query
      if (isMallShoppingQuery) {
        const isExplicitMall = ['mall', 'shopping', 'קניון', 'קניות'].some((w) => combinedMeta.includes(w));
        const hasCasualComfort = richGarments.some((rg) => {
          const t = rg.allItemText;
          return t.includes('sneakers') || t.includes('casual') || t.includes('jeans') || t.includes('tote') || t.includes('walk');
        });
        return isExplicitMall || hasCasualComfort;
      }

      // 6. Rainy Day query
      if (isRainyDayQuery) {
        const isExplicitRain = ['rain', 'rainy', 'wet', 'גשם', 'גשום'].some((w) => combinedMeta.includes(w));
        const hasRainLayers = richGarments.some((rg) => {
          const t = rg.allItemText;
          return t.includes('coat') || t.includes('trench') || t.includes('jacket') || t.includes('boots') || t.includes('waterproof') || t.includes('מעיל');
        });
        return isExplicitRain || hasRainLayers;
      }

      // 7. Colorful Summer query
      if (isColorfulSummerQuery) {
        const hasVibrantColor = richGarments.some((rg) => {
          const t = rg.allItemText;
          return ['red', 'blue', 'green', 'yellow', 'pink', 'orange', 'purple', 'colorful', 'floral', 'print', 'צבעוני', 'אדום', 'ירוק', 'צהוב', 'ורוד'].some((c) => t.includes(c));
        });
        const hasSummerPiece = combinedMeta.includes('summer') || richGarments.some((rg) => {
          const t = rg.allItemText;
          return t.includes('short') || t.includes('tee') || t.includes('t-shirt') || t.includes('linen') || t.includes('dress') || t.includes('sandals');
        });
        return hasVibrantColor && hasSummerPiece;
      }

      // 8. General search: ALL search terms must match across the outfit (strict AND logic)
      const allText = `${combinedMeta} ${richGarments.map((rg) => rg.allItemText).join(' ')}`;
      return searchTokens.every((token) => allText.includes(token));
    });
  }, [outfits, canvasSearchQuery, closetItems]);

  useEffect(() => {
    setVisibleCanvasCount(12);
  }, [canvasSearchQuery]);

  useEffect(() => {
    const node = canvasSentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return undefined;
    if (visibleCanvasCount >= filteredCanvasOutfits.length) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCanvasCount((prev) => Math.min(filteredCanvasOutfits.length, prev + 12));
        }
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visibleCanvasCount, filteredCanvasOutfits.length]);
  const { canAccessScheduler } = useTierLimits();
  const { notifications: cachedNotifications, dailyProposal, proposals, generate: generateDailyProposalAction, prewarm: prewarmDaily, act: actDailyProposal, update: updateDailyProposalAction } = useDailySuggestionsStore();
  const [generatingDaily, setGeneratingDaily] = useState(false);
  const [matchSelectedDay, setMatchSelectedDay] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const d = params.get('date');
      const todayStr = formatLocalDate(new Date());
      if (d === todayStr) return 'today';
    } catch { /* ignore */ }
    return 'tomorrow';
  });

  const proposalToOutfit = useCallback((prop, dateStr) =>
    buildProposalOutfit(prop, closetItems, {
      dateStr,
      formatDate: formatLocalDate,
      resolveUrl: resolveMediaUrl,
      bestImage: bestImageUrl,
    }),
  [closetItems]);

  const handleWearDailyProposal = useCallback(async (prop) => {
    const todayDateStr = formatLocalDate(new Date());
    const targetDateStr = prop?.date || prop?.usage?.date || prop?.proposal_raw?.date || todayDateStr;
    const isTomorrow = targetDateStr > todayDateStr;
    const rawItems = prop.items || prop.garments || [];
    const body = buildOutfitSavePayload({
      name: prop.outfit_name || prop.title || prop.name || (isTomorrow ? "Tomorrow's Look" : 'Look of the Day'),
      description: prop.description || (isTomorrow ? 'Tomorrow style suggestion' : 'Daily style suggestion'),
      sourceWorkflow: 'scheduled',
      prompt: prop.prompt || user?.scheduler_settings?.style_dress_for || 'casual',
      items: rawItems,
      closetItems,
      date: targetDateStr,
      time: '08:00',
      isFallback: false,
      resolveUrl: resolveMediaUrl,
      bestImage: bestImageUrl,
    });

    try {
      const saved = await api.saveOutfit(body);
      const savedOutfit = saved?.outfit || saved;
      const createdList = Array.isArray(saved?.created_outfits) && saved.created_outfits.length > 0
        ? saved.created_outfits
        : [savedOutfit];
      createdList.forEach((o) => { if (o) upsert(o); });
      
      const propId = prop.id || prop.proposal_raw?.id;
      if (propId && actDailyProposal) {
        await actDailyProposal('wear', propId, targetDateStr);
      }
      
      setSelectedOutfitForDetail(savedOutfit);
      toast.success(
        isTomorrow
          ? t('calendar.scheduledTomorrowSuccess', { defaultValue: 'Saved as tomorrow’s scheduled outfit!' })
          : t('stylist.outfitSaved', { defaultValue: 'Saved as today’s scheduled outfit!' })
      );
    } catch (err) {
      console.error("Wear daily proposal error:", err);
      toast.error(err?.response?.data?.detail || t('stylist.saveFailed', { defaultValue: 'Failed to schedule outfit.' }));
    }
  }, [closetItems, user, upsert, actDailyProposal, setSelectedOutfitForDetail, t]);

  const handleSaveOutfitSuccess = useCallback(async () => {
    prewarmOutfits({ force: true }).catch(() => { });
    try {
      const res = await api.listSimulatedNotifications();
      setNotifications(res.notifications || []);
    } catch (err) {
      console.error("Failed to refresh notifications:", err);
    }
  }, [setNotifications]);

  const handleEditProposalInPlanner = useCallback((target, targetDateStr, swapTargets = null, overrides = null) => {
    if (!target) return;
    const isDailySource = Boolean(target.isDailyProposal || target.proposal_raw);
    const sourceObj = isDailySource ? (target.proposal_raw || target) : target;
    const normalizedItems = (Array.isArray(target.garments) && target.garments.length > 0
      ? target.garments
      : (Array.isArray(sourceObj.items) ? sourceObj.items : (Array.isArray(sourceObj.garments) ? sourceObj.garments : []))
    );
    const resolvedTitle = overrides?.name ?? sourceObj.title ?? sourceObj.name ?? target.name ?? '';
    const resolvedDesc = overrides?.description ?? sourceObj.description ?? target.description ?? '';
    shufflerUIStore.set({
      editingProposal: {
        ...sourceObj,
        id: sourceObj.id || target.id,
        sourceType: isDailySource ? 'daily_proposal' : 'saved_outfit',
        title: resolvedTitle,
        name: resolvedTitle,
        description: resolvedDesc,
        items: normalizedItems,
        garments: normalizedItems,
        date: targetDateStr || sourceObj.date || target?.usage?.date || formatLocalDate(new Date()),
        swapTargets: Array.isArray(swapTargets) && swapTargets.length > 0 ? swapTargets : null,
        loadToken: Date.now(),
      },
    });
    setActiveTab('shuffle');
    setTimeout(() => {
      shuffleScrollRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }, 60);
  }, [setActiveTab]);

  const [selectedSwapKeys, setSelectedSwapKeys] = useState([]);
  const [editDraftGarments, setEditDraftGarments] = useState(null);
  const [addItemModalOpen, setAddItemModalOpen] = useState(false);
  const [detailSubTab, setDetailSubTab] = useState('pieces');

  useEffect(() => {
    setSelectedSwapKeys([]);
    setEditDraftGarments(null);
    setAddItemModalOpen(false);
  }, [selectedOutfitForDetail?.id, selectedSavedOutfit?.id]);

  useEffect(() => {
    if (cachedNotifications && cachedNotifications.length > 0) {
      setNotifications(cachedNotifications);
    } else {
      prewarmDaily().then(snap => {
        setNotifications(snap.notifications || []);
      }).catch(() => { });
    }
  }, [cachedNotifications, setNotifications, prewarmDaily]);

  const [userDismissedDetail, setUserDismissedDetail] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const queryDate = params.get('date');
    const queryView = params.get('view');
    const queryProposalId = params.get('proposal_id');

    const todayDate = new Date();
    const todayStr = formatLocalDate(todayDate);
    const tomorrow = new Date(todayDate);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomStr = formatLocalDate(tomorrow);

    if (queryDate === todayStr && matchSelectedDay !== 'today') {
      setMatchSelectedDay('today');
    } else if (queryDate === tomStr && matchSelectedDay !== 'tomorrow') {
      setMatchSelectedDay('tomorrow');
    } else if (!queryDate && matchSelectedDay === 'tomorrow') {
      const hasTom = (proposals || []).some(p => p.date === tomStr) || dailyProposal?.date === tomStr || (outfits || []).some(o => o.usage?.date === tomStr);
      const hasToday = (proposals || []).some(p => p.date === todayStr) || dailyProposal?.date === todayStr || (outfits || []).some(o => o.usage?.date === todayStr);
      if (!hasTom && hasToday) {
        setMatchSelectedDay('today');
      }
    }

    if (activeTab === 'match') {


      const activeDateStr = queryDate || (matchSelectedDay === 'today' ? todayStr : tomStr);
      const scheduledOutfit = (outfits || []).find(o => o.usage?.date === activeDateStr);
      const matchingProp = (proposals || []).find(p => (queryProposalId && p.id === queryProposalId) || p.date === activeDateStr)
        || (dailyProposal?.date === activeDateStr ? dailyProposal : null)
        || (proposals && proposals[0]?.date === activeDateStr ? proposals[0] : null);

      const currentSelectedPropId = selectedOutfitForDetail?.proposal_raw?.id || selectedOutfitForDetail?.id;
      const isAlreadyShowingThisProp = Boolean(
        selectedOutfitForDetail && (
          (matchingProp && (currentSelectedPropId === matchingProp.id || currentSelectedPropId === matchingProp._id)) ||
          (!matchingProp && selectedOutfitForDetail.isDailyProposal && selectedOutfitForDetail.usage?.date === activeDateStr)
        )
      );

      if (queryView === 'proposal') {
        if (matchingProp && (matchingProp.items || []).length > 0) {
          if (!isAlreadyShowingThisProp && !userDismissedDetail) {
            setSelectedOutfitForDetail(proposalToOutfit(matchingProp, activeDateStr));
          }
        } else if (!selectedOutfitForDetail && !userDismissedDetail && canAccessScheduler) {
          generateDailyProposalAction(false, 'daily', activeDateStr).then(prop => {
            if (prop && (prop.items || []).length > 0) {
              setSelectedOutfitForDetail(proposalToOutfit(prop, prop?.date || activeDateStr));
            }
          }).catch(() => { });
        }

        // Clean queryView from URL so subsequent navigation / dismiss doesn't re-trigger
        try {
          const currentUrl = new URL(window.location.href);
          if (currentUrl.searchParams.has('view')) {
            currentUrl.searchParams.delete('view');
            window.history.replaceState(null, '', currentUrl.pathname + currentUrl.search + currentUrl.hash);
          }
        } catch { /* ignore */ }
      } else if (!selectedOutfitForDetail && !userDismissedDetail) {
        if (scheduledOutfit) {
          setSelectedOutfitForDetail(scheduledOutfit);
        } else if (matchingProp && (matchingProp.items || []).length > 0) {
          setSelectedOutfitForDetail(proposalToOutfit(matchingProp, activeDateStr));
        } else if (dailyProposal && (dailyProposal.items || []).length > 0) {
          setSelectedOutfitForDetail(proposalToOutfit(dailyProposal, dailyProposal.date || activeDateStr));
        } else if (canAccessScheduler) {
          generateDailyProposalAction(false, 'daily', activeDateStr).then(prop => {
            if (prop && (prop.items || []).length > 0) {
              setSelectedOutfitForDetail(proposalToOutfit(prop, prop?.date || activeDateStr));
            }
          }).catch(() => { });
        }
      }
    } else {
      setUserDismissedDetail(false);
    }
  }, [
    location.search,
    activeTab,
    canAccessScheduler,
    matchSelectedDay,
    selectedOutfitForDetail,
    userDismissedDetail,
    outfits,
    dailyProposal,
    proposals,
    proposalToOutfit,
    generateDailyProposalAction,
    setSelectedOutfitForDetail
  ]);

  useEffect(() => {
    if (location.state?.selectedOutfitId && outfits.length > 0) {
      const found = outfits.find(o => o.id === location.state.selectedOutfitId);
      if (found) {
        if (activeTab === 'shuffle' || location.state?.tab === 'shuffle') {
          setSelectedSavedOutfit(found);
        } else {
          setSelectedOutfitForDetail(found);
        }
      }
    }
  }, [location.state, outfits, activeTab, setSelectedOutfitForDetail]);

  // Hydrate the user's first starter outfit assembled during /onboarding
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('dressapp.onboarding_first_outfit');
      if (!raw) return;
      sessionStorage.removeItem('dressapp.onboarding_first_outfit');
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.garments) || parsed.garments.length === 0) return;

      const todayStr = formatLocalDate(new Date());
      const body = {
        name: parsed.name || t('onboarding.firstOutfitTitle', { defaultValue: 'My First AI Look' }),
        description: t('onboarding.firstOutfitDesc', {
          defaultValue: 'Assembled during your style & fit calibration.',
        }),
        source_workflow: 'manual',
        prompt: 'onboarding_starter_capsule',
        garments: parsed.garments,
        ...(parsed.weather ? { weather: parsed.weather } : {}),
        occasion: parsed.occasion || 'daily',
        ...(parsed.aesthetic_evaluation ? { aesthetic_evaluation: parsed.aesthetic_evaluation } : {}),
        usage: {
          date: todayStr,
          time: '08:00',
        },
      };
      api
        .saveOutfit(body)
        .then((saved) => {
          const finalOutfit = saved?.outfit || saved;
          if (finalOutfit) {
            upsert(finalOutfit);
            setActiveTab('shuffle');
          }
        })
        .catch(() => {
          const localFallback = {
            id: `onboarding-${Date.now()}`,
            ...body,
            created_at: new Date().toISOString(),
          };
          upsert(localFallback);
          setActiveTab('shuffle');
        });
    } catch {
      /* ignore */
    }
  }, [upsert, setActiveTab, t]);

  const deleteOutfit = async (id) => {
    try {
      remove(id);
      await api.deleteSavedOutfit(id);
      toast.success(t('outfits.removedSuccess', { defaultValue: 'Outfit removed from your diary.' }));
    } catch {
      incrementalSync();
      toast.error(t('outfits.failedDelete', { defaultValue: 'Failed to delete outfit.' }));
    }
  };



  const handleSaveOutfit = async (rec, messageOrNotif) => {
    const isEvent =
      (messageOrNotif?.title || '').toLowerCase().includes('get ready') ||
      messageOrNotif?.payload?.source_workflow === 'event';

    const eventDetails = messageOrNotif?.payload?.event_details || {};
    const targetDate = isEvent ? (eventDetails.date || formatLocalDate(new Date())) : formatLocalDate(new Date(Date.now() + 86400000));

    const isFallback = messageOrNotif?.payload?.is_fallback || false;
    let displayName = rec.name;
    if (!isEvent) {
      try {
        const [y, m, d] = targetDate.split('-');
        const dateObj = new Date(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10));
        displayName = dateObj.toLocaleDateString(i18n.language || 'en', { month: 'numeric', day: 'numeric', year: 'numeric' });
      } catch {
        displayName = rec.name;
      }
    }
    if (isFallback && !displayName.includes('Fallback')) {
      displayName = `${displayName} (Fallback)`;
    }

    const body = buildOutfitSavePayload({
      name: displayName,
      description: rec.why || '',
      sourceWorkflow: isEvent ? 'event' : 'scheduled',
      prompt: isEvent ? (eventDetails.prompt || 'Event') : (user?.scheduler_settings?.style_dress_for || 'casual'),
      items: rec.items || [],
      closetItems,
      date: targetDate,
      time: isEvent ? (eventDetails.time || '12:00') : (user?.scheduler_settings?.time || '08:00'),
      location: isEvent ? eventDetails.location : null,
      eventName: isEvent ? eventDetails.event_name : null,
      isFallback: messageOrNotif?.payload?.is_fallback || false,
      bestImage: bestImageUrl,
    });

    try {
      const saved = await api.saveOutfit(body);
      upsert(saved?.outfit || saved);
      toast.success(t('stylist.outfitSaved', { defaultValue: 'Outfit saved to your diary!' }));
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('stylist.saveFailed', { defaultValue: 'Failed to save outfit.' }));
    }
  };

  const handleSaveOutfitEdits = async () => {
    const target = activeTab === 'shuffle'
      ? (selectedSavedOutfit || selectedOutfitForDetail)
      : (selectedOutfitForDetail || selectedSavedOutfit);
    if (!target) return;
    try {
      if (target.isDailyProposal && updateDailyProposalAction) {
        const proposalId = target.proposal_raw?.id || target.id;
        const currentGarments = (Array.isArray(editDraftGarments) && editDraftGarments.length > 0)
          ? editDraftGarments
          : ((Array.isArray(target.garments) && target.garments.length > 0)
            ? target.garments
            : (target.items || []));
        const updatedProp = await updateDailyProposalAction(
          proposalId,
          buildDailyProposalUpdatePayload(currentGarments, {
            title: editOutfitName,
            description: editOutfitDescription,
          })
        );
        if (updatedProp) {
          setSelectedOutfitForDetail(proposalToOutfit(updatedProp, target?.usage?.date || updatedProp.date));
        }
        setIsEditingOutfit(false);
        setSelectedSwapKeys([]);
        setEditDraftGarments(null);
        setAddItemModalOpen(false);
        toast.success(t('stylist.dailyProposalUpdated', { defaultValue: 'Daily suggestion updated!' }));
        return;
      }

      const nextGarmentsPayload = (Array.isArray(editDraftGarments) && editDraftGarments.length > 0)
        ? editDraftGarments.map((g) => ({
            closet_item_id: g.closet_item_id || g.id,
            id: g.closet_item_id || g.id,
            role: g.role,
            title: g.title || g.name || 'Garment',
            image_url: g.image_url,
          }))
        : undefined;
      const optimisticPatch = {
        ...target,
        name: editOutfitName,
        description: editOutfitDescription,
        ...(nextGarmentsPayload ? { garments: nextGarmentsPayload, items: nextGarmentsPayload } : {}),
      };
      upsert(optimisticPatch);
      const updated = await api.updateSavedOutfit(target.id, {
        name: editOutfitName,
        description: editOutfitDescription,
        ...(nextGarmentsPayload ? { garments: nextGarmentsPayload } : {}),
      });
      const finalOutfit = updated?.outfit || updated;
      upsert(finalOutfit);
      if (selectedSavedOutfit && selectedSavedOutfit.id === target.id) {
        setSelectedSavedOutfit(finalOutfit);
      }
      if (selectedOutfitForDetail && selectedOutfitForDetail.id === target.id) {
        setSelectedOutfitForDetail(finalOutfit);
      }
      setIsEditingOutfit(false);
      setSelectedSwapKeys([]);
      setEditDraftGarments(null);
      setAddItemModalOpen(false);
      setSelectedSwapKeys([]);
      toast.success(t('outfits.editSuccess', { defaultValue: 'Outfit updated successfully!' }));
    } catch {
      incrementalSync();
      toast.error(t('outfits.editFailed', { defaultValue: 'Failed to update outfit.' }));
    }
  };

  const dailyRecommendations = useMemo(() => {
    if (!schedulingDate) return [];
    const targetDateStr = schedulingDate;
    const matches = (notifications || []).filter(n => {
      try {
        const payload = n.payload || {};
        if (payload.target_date) {
          return payload.target_date === targetDateStr;
        }
        const notifDate = new Date(n.created_at);
        const y = notifDate.getFullYear();
        const m = String(notifDate.getMonth() + 1).padStart(2, '0');
        const d = String(notifDate.getDate()).padStart(2, '0');
        const localNotifDateStr = `${y}-${m}-${d}`;
        return localNotifDateStr === targetDateStr && n.payload;
      } catch {
        return n.created_at?.slice(0, 10) === targetDateStr && n.payload;
      }
    });

    const recs = [];
    if (matches.length > 0) {
      matches.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      const latestNotif = matches[0];
      const payload = latestNotif.payload || {};
      const list = payload.outfit_recommendations || payload.proposals || [];
      list.forEach((rec, idx) => {
        recs.push({
          ...rec,
          notifId: latestNotif.id,
          recIndex: idx,
        });
      });
    }

    // Also include dailyProposal if available for target date
    if (dailyProposal && dailyProposal.date === targetDateStr && Array.isArray(dailyProposal.items) && dailyProposal.items.length > 0) {
      const alreadyHas = recs.some(r => r.name === dailyProposal.title);
      if (!alreadyHas) {
        recs.unshift({
          name: dailyProposal.title || 'Look of the Day',
          items: dailyProposal.items,
          proposalId: dailyProposal.id,
          isDailyProposal: true,
        });
      }
    }

    return recs;
  }, [schedulingDate, notifications, dailyProposal]);

  const handleSaveOutfitToDate = async (notifId, recIndex, targetDate, directRec = null) => {
    const rec = directRec || (() => {
      const notif = (notifications || []).find(n => n.id === notifId);
      return notif?.payload?.outfit_recommendations?.[recIndex] || notif?.payload?.proposals?.[recIndex];
    })();
    if (!rec) return;

    const notif = notifId ? (notifications || []).find(n => n.id === notifId) : null;
    const isEvent = (notif?.title || '').toLowerCase().includes('get ready');
    const isFallback = notif?.payload?.is_fallback || false;

    let displayName = rec.name || rec.title;
    if (!displayName) {
      try {
        const [y, m, d] = targetDate.split('-');
        const dateObj = new Date(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10));
        displayName = dateObj.toLocaleDateString(i18n.language || 'en', { month: 'numeric', day: 'numeric', year: 'numeric' });
      } catch {
        displayName = 'Daily Look';
      }
    }
    if (isFallback && !displayName.includes('Fallback')) {
      displayName = `${displayName} (Fallback)`;
    }

    const body = buildOutfitSavePayload({
      name: displayName,
      description: null,
      sourceWorkflow: isEvent ? 'event' : 'scheduled',
      prompt: isEvent ? 'Event' : (user?.scheduler_settings?.style_dress_for || 'casual'),
      items: rec.items || [],
      closetItems,
      date: targetDate,
      time: user?.scheduler_settings?.time || '08:00',
      location: null,
      eventName: null,
      isFallback,
      bestImage: bestImageUrl,
    });

    try {
      const saved = await api.saveOutfit(body);
      const savedOutfit = saved?.outfit || saved;
      const createdList = Array.isArray(saved?.created_outfits) && saved.created_outfits.length > 0
        ? saved.created_outfits
        : [savedOutfit];
      createdList.forEach((o) => { if (o) upsert(o); });
      toast.success(t('stylist.outfitSaved', { defaultValue: 'Outfit saved and scheduled!' }));
      return savedOutfit;
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('stylist.saveFailed', { defaultValue: 'Failed to save outfit.' }));
      return null;
    }
  };

  const handleUnscheduleOutfit = async (id) => {
    try {
      const existing = outfits.find(o => o.id === id);
      if (existing) upsert({ ...existing, usage: { ...existing.usage, date: '' } });
      const updated = await api.updateSavedOutfit(id, { usage: { date: '' } });
      upsert(updated?.outfit || updated);
      toast.success(t('outfits.unscheduledSuccess', { defaultValue: 'Outfit removed from calendar.' }));
      setSchedulingDate(null);
    } catch {
      incrementalSync();
      toast.error(t('outfits.failedUnschedule', { defaultValue: 'Failed to unschedule outfit.' }));
    }
  };

  const handleAssignOutfitToDate = async (outfitId, targetDate) => {
    try {
      const existingOnDate = outfits.find(o => o.usage?.date === targetDate);
      if (existingOnDate && existingOnDate.id !== outfitId) {
        upsert({ ...existingOnDate, usage: { ...existingOnDate.usage, date: '' } });
        api.updateSavedOutfit(existingOnDate.id, { usage: { date: '' } }).then(res => upsert(res?.outfit || res));
      }
      const existingOutfit = outfits.find(o => o.id === outfitId);
      if (existingOutfit) upsert({ ...existingOutfit, usage: { ...existingOutfit.usage, date: targetDate } });
      const updated = await api.updateSavedOutfit(outfitId, { usage: { date: targetDate } });
      upsert(updated?.outfit || updated);
      toast.success(t('outfits.rescheduledSuccess', { defaultValue: 'Outfit scheduled!' }));
      setSchedulingDate(null);
    } catch {
      incrementalSync();
      toast.error(t('outfits.failedReschedule', { defaultValue: 'Failed to reschedule outfit.' }));
    }
  };

  const handlePrevDay = () => {
    setCalendarStartDate((prev) => {
      const next = new Date(prev);
      next.setDate(next.getDate() - 1);
      return next;
    });
  };

  const handleNextDay = () => {
    setCalendarStartDate((prev) => {
      const next = new Date(prev);
      next.setDate(next.getDate() + 1);
      return next;
    });
  };

  const handleJumpToToday = () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    setCalendarStartDate(today);
    setTimeout(() => {
      todayRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }, 100);
  };
  // Event Proposal Dialog state
  const [eventModalOpen, setEventModalOpen] = useStoreState(stylistUIStore, 'eventModalOpen');
  const todayStr = formatLocalDate(new Date());
  const [eventForm, setEventForm] = useState({
    event_name: '',
    location: '',
    prompt: '',
    date: todayStr,
    time: '19:00',
  });
  // Composer state
  const [text, setText] = useStoreState(stylistUIStore, 'text');
  const [imageFile, setImageFile] = useStoreState(stylistUIStore, 'imageFile');
  // Phase R: extra attachments (>1 image triggers the multi-image
  // outfit composer instead of the single-image stylist endpoint).
  const [extraImages, setExtraImages] = useStoreState(stylistUIStore, 'extraImages');
  const [includeCalendar] = useStoreState(stylistUIStore, 'includeCalendar');
  const [occasion] = useStoreState(stylistUIStore, 'occasion');
  const [calendarConnected, setCalendarConnected] = useStoreState(stylistUIStore, 'calendarConnected');
  const [busy, setBusy] = useStoreState(stylistUIStore, 'busy');
  const [recording, setRecording] = useStoreState(stylistUIStore, 'recording');
  const [interim, setInterim] = useStoreState(stylistUIStore, 'interim');
  const [speakingId, setSpeakingId] = useStoreState(stylistUIStore, 'speakingId');

  // Mobile drawers
  const [sidebarOpen, setSidebarOpen] = useStoreState(stylistUIStore, 'sidebarOpen');

  // Phase S3: ItemFloater (side-sheet preview for closet items in
  // outfit recommendations). Single instance per page — any thumbnail
  // click sets this to the closet item id and the floater slides in.
  const [floaterItemId, setFloaterItemId] = useStoreState(stylistUIStore, 'floaterItemId');

  // Browser capabilities
  const sttSupportedRef = useRef(isSTTSupported());
  const ttsSupportedRef = useRef(isTTSSupported());

  // Voice dictation session
  const dictationSessionRef = useRef(null);
  const threadRef = useRef(null);
  const localAudioRef = useRef(null);

  useEffect(() => () => {
    try { dictationSessionRef.current?.abort?.(); } catch { /* ignore */ }
    try {
      if (localAudioRef.current) {
        localAudioRef.current.pause();
        localAudioRef.current = null;
      }
    } catch { /* ignore */ }
  }, []);

  const userLang = (user?.preferred_language || i18n.language || 'en').split('-')[0].toLowerCase();

  const scrollToBottom = useCallback(() => {
    const lastMsg = messages[messages.length - 1];
    if (lastMsg && lastMsg.role === 'assistant') {
      lastAssistantRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  useEffect(() => {
    scrollToBottom();
  }, [scrollToBottom, busy, interim]);

  /* ---------- Load sessions + pick active safely ---------- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setSessionsLoading(true);
      try {
        const snap = await prewarmStylist({ force: true });
        if (cancelled) return;
        const rows = snap?.sessions || [];
        setSessions(rows);
        setStylistSessions(rows);
        if (rows.length > 0) {
          const activeId = snap.activeSessionId || rows[0].id;
          setActiveSessionId(activeId);
          setStylistActiveSession(activeId);
          const msgs = await loadStylistMessages(activeId, { force: true });
          if (!cancelled) setMessages(msgs || []);
        }
      } catch (err) {
        console.debug('[Stylist] prewarm failed:', err);
      } finally {
        if (!cancelled) {
          setSessionsLoading(false);
          setMessagesLoading(false);
        }
      }

      try {
        const s = await api.calendarStatus();
        if (!cancelled) setCalendarConnected(!!s?.connected);
      } catch (err) {
        console.debug('[Stylist] calendarStatus failed:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setActiveSessionId, setCalendarConnected, setMessages, setSessions]);

  const loadMessagesFor = useCallback(async (sessionId) => {
    if (!sessionId) return;
    setMessagesLoading(true);
    try {
      const msgs = await loadStylistMessages(sessionId, { force: true });
      setMessages(msgs || []);
    } finally {
      setMessagesLoading(false);
    }
  }, [setMessages]);

  useEffect(() => {
    if (threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
  }, [messages, busy]);

  /* ---------- Session actions ---------- */
  const handleSelectSession = async (id) => {
    if (id === activeSessionId) {
      setSidebarOpen(false);
      return;
    }
    setActiveSessionId(id);
    setStylistActiveSession(id);
    setSidebarOpen(false);
    await loadMessagesFor(id);
  };

  const handleNewConversation = async () => {
    try {
      const fresh = await api.stylistCreateSession();
      setActiveSessionId(fresh.id);
      setStylistActiveSession(fresh.id);
      setMessages([]);
      setStylistMessages(fresh.id, []);
      setText('');
      setImageFile(null);
      setSidebarOpen(false);
      const updated = [fresh, ...(sessions || []).filter(s => s.id !== fresh.id)];
      setSessions(updated);
      setStylistSessions(updated);
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('stylist.errorAdvice'));
    }
  };

  const handleDeleteSession = async (id) => {
    try {
      await api.stylistDeleteSession(id);
      const remaining = (sessions || []).filter((s) => s.id !== id);
      setSessions(remaining);
      setStylistSessions(remaining);
      if (id === activeSessionId) {
        if (remaining.length > 0) {
          setActiveSessionId(remaining[0].id);
          setStylistActiveSession(remaining[0].id);
          await loadMessagesFor(remaining[0].id);
        } else {
          // Auto-create a fresh empty session so the composer stays usable.
          const fresh = await api.stylistCreateSession();
          setSessions([fresh]);
          setStylistSessions([fresh]);
          setActiveSessionId(fresh.id);
          setStylistActiveSession(fresh.id);
          setMessages([]);
          setStylistMessages(fresh.id, []);
        }
      }
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('common.error'));
    }
  };

  /* ---------- AI Stylist Scheduler Triggers & Handlers ---------- */
  const handleTriggerScheduled = async () => {
    if (busy) return;
    setBusy(true);

    const optimisticId = `tmp-sched-${Date.now()}`;
    const userMsg = {
      id: optimisticId,
      role: 'user',
      transcript: t('stylist.triggerScheduledRequest', { defaultValue: 'Get tomorrow\'s scheduled outfit proposals' }),
    };

    const targetSessionId = messages.length === 0 ? (activeSessionId || null) : null;
    if (targetSessionId) {
      setMessages((prev) => [...prev, userMsg]);
    } else {
      setMessages([userMsg]);
    }

    try {
      const res = await api.triggerScheduledProposal({
        session_id: targetSessionId,
      });
      const newId = `sched-${Date.now()}`;
      const assistantMsg = {
        id: res.assistant_message_id || newId,
        role: 'assistant',
        transcript: res.advice.reasoning_summary,
        payload: {
          ...res.advice,
          source_workflow: 'scheduled',
        },
      };

      const resolvedUserMsg = {
        ...userMsg,
        id: res.user_message_id || optimisticId,
      };

      if (res.session) {
        const sId = res.session.id;
        setActiveSessionId(sId);
        setStylistActiveSession(sId);
        const updatedSessions = [res.session, ...(sessions || []).filter((s) => s.id !== sId)];
        setSessions(updatedSessions);
        setStylistSessions(updatedSessions);
        setMessages([resolvedUserMsg, assistantMsg]);
        setStylistMessages(sId, [resolvedUserMsg, assistantMsg]);
      } else {
        setMessages((prev) => [
          ...prev.filter((x) => x.id !== optimisticId),
          resolvedUserMsg,
          assistantMsg,
        ]);
      }
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('stylist.proposalFailed', { defaultValue: 'Failed to generate daily proposals.' }));
      setMessages((prev) => prev.filter((x) => x.id !== optimisticId));
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerEvent = async (e) => {
    if (e) e.preventDefault();
    if (!eventForm.prompt.trim()) {
      toast.error(t('common.error'));
      return;
    }

    setEventModalOpen(false);
    setBusy(true);

    const eventName = eventForm.event_name || t('stylist.occasion');
    const locText = eventForm.location ? ` at ${eventForm.location}` : '';
    const dateText = eventForm.date ? ` on ${eventForm.date}` : '';
    const timeText = eventForm.time ? ` at ${eventForm.time}` : '';
    const userText = `Suggest event outfits for "${eventName}"${locText}${dateText}${timeText}. Details: "${eventForm.prompt}".`;

    const optimisticId = `tmp-event-${Date.now()}`;
    const userMsg = {
      id: optimisticId,
      role: 'user',
      transcript: userText,
    };

    const targetSessionId = messages.length === 0 ? (activeSessionId || null) : null;
    if (targetSessionId) {
      setMessages((prev) => [...prev, userMsg]);
    } else {
      setMessages([userMsg]);
    }

    try {
      const res = await api.triggerEventProposal({
        prompt: eventForm.prompt,
        date: eventForm.date || null,
        time: eventForm.time || null,
        location: eventForm.location || null,
        event_name: eventForm.event_name || null,
        session_id: targetSessionId,
      });

      const newId = `event-${Date.now()}`;
      const assistantMsg = {
        id: res.assistant_message_id || newId,
        role: 'assistant',
        transcript: res.advice.reasoning_summary,
        payload: {
          ...res.advice,
          source_workflow: 'event',
          event_details: { ...eventForm },
        },
      };

      const resolvedUserMsg = {
        ...userMsg,
        id: res.user_message_id || optimisticId,
      };

      if (res.session) {
        const sId = res.session.id;
        setActiveSessionId(sId);
        setStylistActiveSession(sId);
        const updatedSessions = [res.session, ...(sessions || []).filter((s) => s.id !== sId)];
        setSessions(updatedSessions);
        setStylistSessions(updatedSessions);
        setMessages([resolvedUserMsg, assistantMsg]);
        setStylistMessages(sId, [resolvedUserMsg, assistantMsg]);
      } else {
        setMessages((prev) => [
          ...prev.filter((x) => x.id !== optimisticId),
          resolvedUserMsg,
          assistantMsg,
        ]);
      }
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('stylist.proposalFailed', { defaultValue: 'Failed to generate event proposals.' }));
      setMessages((prev) => prev.filter((x) => x.id !== optimisticId));
    } finally {
      setBusy(false);
    }
  };



  const handleRetry = async (message) => {
    if (busy) return;

    const recs = message.payload?.outfit_recommendations || [];
    const itemIds = [];
    recs.forEach((rec) => {
      (rec.items || []).forEach((it) => {
        if (it.closet_item_id) {
          itemIds.push(it.closet_item_id);
        }
      });
    });

    const uniqueIds = [...new Set(itemIds)];

    setBusy(true);
    try {
      // Reject items
      for (const itemId of uniqueIds) {
        try {
          const res = await api.rejectItemSuggestion(itemId);
          if (res.offer_marketplace) {
            toast.warning(
              t('stylist.rejectionMarketplaceOffer', {
                defaultValue: 'You have rejected "{{title}}" 3 times. Share it in the Marketplace to free up space?',
                title: res.title
              }),
              {
                action: {
                  label: t('common.share', { defaultValue: 'Share' }),
                  onClick: () => navigate(`/market/create?item_id=${itemId}`),
                },
                duration: 8000,
              }
            );
          }
        } catch (rejErr) {
          console.debug('Failed to reject item:', itemId, rejErr);
        }
      }

      // Add user turn
      const isEvent = message.payload.source_workflow === 'event';
      const optimisticId = `tmp-retry-${Date.now()}`;
      const retryUserMsg = {
        id: optimisticId,
        role: 'user',
        transcript: t('stylist.retryRequest', { defaultValue: 'Suggest 3 other options' }),
      };
      setMessages((prev) => [...prev, retryUserMsg]);

      if (isEvent) {
        const eventDetails = message.payload.event_details || {};
        const res = await api.triggerEventProposal({
          prompt: eventDetails.prompt,
          date: eventDetails.date || null,
          time: eventDetails.time || null,
          location: eventDetails.location || null,
          event_name: eventDetails.event_name || null,
          session_id: activeSessionId || null,
        });

        const newId = `event-${Date.now()}`;
        const assistantMsg = {
          id: res.assistant_message_id || newId,
          role: 'assistant',
          transcript: res.advice.reasoning_summary,
          payload: {
            ...res.advice,
            source_workflow: 'event',
            event_details: eventDetails,
          },
        };

        const resolvedUserMsg = {
          ...retryUserMsg,
          id: res.user_message_id || optimisticId,
        };

        setMessages((prev) => [
          ...prev.filter((x) => x.id !== optimisticId),
          resolvedUserMsg,
          assistantMsg,
        ]);

        if (activeSessionId) {
          addStylistMessage(activeSessionId, resolvedUserMsg);
          addStylistMessage(activeSessionId, assistantMsg);
        }
        if (res.session) {
          const sId = res.session.id;
          const updatedSessions = [res.session, ...(sessions || []).filter((s) => s.id !== sId)];
          setSessions(updatedSessions);
          setStylistSessions(updatedSessions);
        }
      } else {
        const res = await api.triggerScheduledProposal({
          session_id: activeSessionId || null,
        });
        const newId = `sched-${Date.now()}`;
        const assistantMsg = {
          id: res.assistant_message_id || newId,
          role: 'assistant',
          transcript: res.advice.reasoning_summary,
          payload: {
            ...res.advice,
            source_workflow: 'scheduled',
          },
        };

        const resolvedUserMsg = {
          ...retryUserMsg,
          id: res.user_message_id || optimisticId,
        };

        setMessages((prev) => [
          ...prev.filter((x) => x.id !== optimisticId),
          resolvedUserMsg,
          assistantMsg,
        ]);

        if (activeSessionId) {
          addStylistMessage(activeSessionId, resolvedUserMsg);
          addStylistMessage(activeSessionId, assistantMsg);
        }
        if (res.session) {
          const sId = res.session.id;
          const updatedSessions = [res.session, ...(sessions || []).filter((s) => s.id !== sId)];
          setSessions(updatedSessions);
          setStylistSessions(updatedSessions);
        }
      }
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('stylist.proposalFailed', { defaultValue: 'Failed to generate new proposals.' }));
    } finally {
      setBusy(false);
    }
  };

  /* ---------- Voice Dictation (Native SpeechRecognition + Server STT) ---------- */
  const deduplicateRepeatedPhrases = (str) => {
    if (!str || typeof str !== 'string') return str || '';
    const trimmed = str.trim();
    if (!trimmed) return '';

    // 1. Multiline / double-newline repeated identical chunks
    const lines = trimmed.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
    if (lines.length > 1 && lines.every((l) => l === lines[0])) {
      return lines[0];
    }

    // 2. Token-level cycle detection (e.g. "X X X X" or repeated phrases separated by spaces)
    const words = trimmed.split(/\s+/);
    if (words.length >= 2) {
      for (let len = 1; len <= Math.floor(words.length / 2); len++) {
        if (words.length % len === 0) {
          const pattern = words.slice(0, len).join(' ');
          let allMatch = true;
          for (let i = len; i < words.length; i += len) {
            if (words.slice(i, i + len).join(' ') !== pattern) {
              allMatch = false;
              break;
            }
          }
          if (allMatch) return pattern;
        }
      }
    }

    return trimmed;
  };

  const startRecording = async () => {
    try {
      setInterim('');
      const session = await startDictationSession({
        lang: userLang,
        transcribeFn: async (blob) => {
          const fd = new FormData();
          fd.append('file', blob, 'stylist_dictation.webm');
          fd.append('language', userLang || 'auto');
          const res = await api.stylist.transcribeAudio(fd);
          return res?.text || '';
        },
        onInterim: (txt) => {
          if (txt) {
            setInterim(txt);
          }
        },
        onFinal: (finalText) => {
          if (finalText && finalText.trim()) {
            const cleaned = deduplicateRepeatedPhrases(finalText);
            setText(cleaned);
          }
          setInterim('');
          setRecording(false);
        },
        onRecordingChange: (isRec) => setRecording(isRec),
        onError: () => toast.error(t('stylist.micDenied', { defaultValue: 'Microphone access denied' })),
      });
      dictationSessionRef.current = session;
    } catch (err) {
      console.debug('[Stylist] startRecording failed:', err);
      setRecording(false);
      dictationSessionRef.current = null;
    }
  };

  const stopRecording = () => {
    try {
      dictationSessionRef.current?.stop?.();
    } catch (err) {
      console.debug('[Stylist] stopRecording error:', err);
    }
    dictationSessionRef.current = null;
    setRecording(false);
    setInterim('');
  };

  /* ---------- Local / Server TTS ---------- */
  const playLocalSpeech = async (id, txt) => {
    if (!txt) return;
    const isStr = typeof txt === 'string';
    const spokenTxt = isStr && txt.includes("trouble putting that recommendation together")
      ? t('stylist.fallbackError', { defaultValue: txt })
      : txt;
    try {
      setSpeakingId(id);

      // Stop any existing playing speech or audio first
      if (localAudioRef.current) {
        try {
          localAudioRef.current.pause();
          localAudioRef.current.currentTime = 0;
        } catch { /* ignore */ }
        localAudioRef.current = null;
      }
      cancelSpeak();

      let playedServerAudio = false;
      try {
        const res = await client.post('/stylist/speak', {
          text: spokenTxt,
          voice_id: user?.preferred_voice_id || 'Puck',
          language: userLang || 'auto',
        });
        if (res.data?.audio_base64) {
          const mimeType = res.data.mime_type || 'audio/wav';
          const audio = new Audio(`data:${mimeType};base64,${res.data.audio_base64}`);
          localAudioRef.current = audio;
          await new Promise((resolve, reject) => {
            audio.onended = resolve;
            audio.onerror = reject;
            audio.play().catch(reject);
          });
          playedServerAudio = true;
        }
      } catch (serverTtsErr) {
        console.debug('[Stylist] Server TTS endpoint failed, falling back to Web Speech API:', serverTtsErr?.message || serverTtsErr);
      }

      if (!playedServerAudio) {
        await speak(spokenTxt, userLang);
      }
    } catch (err) {
      console.debug('[Stylist] playLocalSpeech failed:', err?.message || err);
    } finally {
      localAudioRef.current = null;
      setSpeakingId(null);
    }
  };

  const stopLocalSpeech = () => {
    if (localAudioRef.current) {
      try {
        localAudioRef.current.pause();
        localAudioRef.current.currentTime = 0;
      } catch (e) {
        console.debug('[Stylist] error stopping audio:', e);
      }
      localAudioRef.current = null;
    }
    cancelSpeak();
    setSpeakingId(null);
  };

  /* ---------- Compose + send turn ---------- */
  const sendTurn = async ({ voiceBlob = null, overrideText = null } = {}) => {
    if (!isAiConfigValid()) {
      setKeyErrorOpen(true);
      return;
    }
    if (busy) return;
    const outgoingText = deduplicateRepeatedPhrases((overrideText ?? text).trim());
    // Route: 2+ images → multi-image outfit composer (Phase R).
    // The composer endpoint also auto-persists an assistant message, so
    // we don't need a parallel call to /stylist.
    const allImages = [imageFile, ...extraImages].filter(Boolean);
    const useComposer = allImages.length >= 2;
    if (useComposer) {
      const body = new FormData();
      if (outgoingText) body.append('text', outgoingText);
      body.append('language', userLang);
      if (activeSessionId) body.append('session_id', activeSessionId);
      if (loc?.coords?.lat != null && loc?.coords?.lng != null) {
        body.append('lat', String(loc.coords.lat));
        body.append('lng', String(loc.coords.lng));
      }
      if (includeCalendar || calendarConnected) {
        body.append('include_calendar', 'true');
        if (occasion) body.append('occasion', occasion);
      }
      allImages.forEach((f) => body.append('images', f, f.name || 'upload.jpg'));

      const previews = allImages.map((f) => URL.createObjectURL(f));
      const optimistic = {
        id: `tmp-${Date.now()}`,
        role: 'user',
        transcript: outgoingText || t('stylist.composeOutfitOptimistic'),
        imagePreviews: previews,
      };
      setMessages((m) => [...m, optimistic]);
      setText('');
      setImageFile(null);
      setExtraImages([]);
      setBusy(true);
      try {
        const res = await api.composeOutfit(body);
        const canvas = res?.canvas;
        const newId = `a-${Date.now()}`;
        const assistantMsg = {
          id: newId,
          role: 'assistant',
          transcript: canvas?.summary || t('stylist.composeOutfitDone'),
          outfit_canvas: canvas,
        };
        setMessages((m) => [...m, assistantMsg]);
        if (res?.session_id) {
          const sId = res.session_id;
          setActiveSessionId(sId);
          setStylistActiveSession(sId);
          addStylistMessage(sId, optimistic);
          addStylistMessage(sId, assistantMsg);
        }
      } catch (err) {
        toast.error(err?.response?.data?.detail || t('stylist.composeOutfitFailed'));
      } finally {
        setBusy(false);
      }
      return;
    }

    const body = new FormData();
    if (outgoingText) body.append('text', outgoingText);
    if (voiceBlob) body.append('voice_audio', voiceBlob, 'voice.webm');
    if (imageFile) body.append('image', imageFile);
    body.append('language', userLang);
    body.append('voice_id', user?.preferred_voice_id || 'en_US-ryan-medium');
    if (activeSessionId) body.append('session_id', activeSessionId);
    if (ttsSupportedRef.current) body.append('skip_tts', 'true');
    // Augment the turn with the device coordinates so the stylist can
    // ground weather + regional context without waiting for a background
    // call. Falls back to the user's saved home_location server-side.
    if (loc?.coords?.lat != null && loc?.coords?.lng != null) {
      body.append('lat', String(loc.coords.lat));
      body.append('lng', String(loc.coords.lng));
    }
    if (includeCalendar || calendarConnected) {
      body.append('include_calendar', 'true');
      if (occasion) body.append('occasion', occasion);
    }

    const optimistic = {
      id: `tmp-${Date.now()}`,
      role: 'user',
      transcript: voiceBlob ? t('stylist.voiceNote') : outgoingText,
      imagePreview: imageFile ? URL.createObjectURL(imageFile) : null,
    };
    setMessages((m) => [...m, optimistic]);
    setText('');
    setImageFile(null);
    setBusy(true);
    try {
      const res = await api.stylist(body);
      const advice = res.advice;
      const audioUrl = base64ToUrl(advice.tts_audio_base64);
      const newId = `a-${Date.now()}`;
      const assistantMsg = {
        id: newId,
        role: 'assistant',
        transcript: advice.reasoning_summary,
        payload: advice,
        audioUrl,
        spokenText: advice.spoken_reply || advice.reasoning_summary || '',
      };
      setMessages((m) => [...m, assistantMsg]);
      if (res?.advice?.transcript && voiceBlob) {
        setMessages((m) =>
          m.map((msg) =>
            msg.id === optimistic.id ? { ...msg, transcript: res.advice.transcript } : msg
          )
        );
      }
      // Update the active session meta (title + snippet + id) in the sidebar and store.
      if (res.session) {
        const sId = res.session.id;
        setActiveSessionId(sId);
        setStylistActiveSession(sId);
        const updatedSessions = [res.session, ...(sessions || []).filter((s) => s.id !== sId)];
        setSessions(updatedSessions);
        setStylistSessions(updatedSessions);
        const resolvedOptimistic = res?.advice?.transcript && voiceBlob
          ? { ...optimistic, transcript: res.advice.transcript }
          : optimistic;
        addStylistMessage(sId, resolvedOptimistic);
        addStylistMessage(sId, assistantMsg);
      }
      if (ttsSupportedRef.current && !audioUrl) {
        const spoken = advice.spoken_reply || advice.reasoning_summary || '';
        if (spoken) playLocalSpeech(newId, spoken);
      }
    } catch (err) {
      console.error('[Stylist] sendTurn failed:', err);
      const detail = err?.response?.data?.detail;
      const detailStr = typeof detail === 'string' ? detail : JSON.stringify(detail || '');
      const isQuota = err?.response?.status === 402 || 
        detailStr.toLowerCase().includes('quota') || 
        detailStr.toLowerCase().includes('limit') || 
        detailStr.toLowerCase().includes('credit') ||
        detailStr.toLowerCase().includes('daily');

      if (isQuota) {
        toast.error(t('common.upgradeToUse', {
          feature: t('common.features.moreAiActions', { defaultValue: 'more AI actions' }),
          defaultValue: 'Upgrade your plan to use more AI actions'
        }), {
          duration: 6000,
          action: {
            label: t('common.upgrade', { defaultValue: 'Upgrade' }),
            onClick: () => navigate('/pricing')
          }
        });
      } else {
        toast.error(err?.response?.data?.detail || err?.message || t('stylist.errorAdvice'));
      }
      // Roll back optimistic user bubble on failure so the user can retry.
      setMessages((m) => m.filter((x) => x.id !== optimistic.id));
      if (outgoingText && !text) {
        setText(outgoingText);
      }
    } finally {
      setBusy(false);
    }
  };

  /* ---------- Render helpers ---------- */

  const chatColumn = (
    <div className="bg-white rounded-[20px] shadow-[0_12px_36px_rgba(20,30,25,0.06)] flex flex-col overflow-hidden h-[calc(100dvh-112px)]">
      <div className="flex items-center justify-between gap-2 border-b border-[#ededed] p-[15px] bg-white shrink-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => {
              if (window.innerWidth < 1024) {
                setSidebarOpen(true);
              } else {
                setSidebarCollapsed(!sidebarCollapsed);
              }
            }}
            className="inline-flex items-center justify-center h-9 w-9 rounded-full hover:bg-black/5 transition-colors shrink-0"
            aria-label={t('stylist.openConversations')}
            data-testid="stylist-open-sidebar-btn"
          >
            <PanelLeft className="h-5 w-5 text-[var(--primary-color)]" />
          </button>
          <div className="min-w-0 flex-1 flex flex-col justify-center">
            {/* <div className="text-[11px] font-bold tracking-wide uppercase text-[var(--text-color)] whitespace-nowrap overflow-hidden text-ellipsis">{t('stylist.label')} </div> */}
            <h1 className="text-base font-extrabold text-[var(--dark-color)] whitespace-nowrap overflow-hidden text-ellipsis m-0">
              {(() => {
                const raw = sessions.find((s) => s.id === activeSessionId)?.title;
                if (!raw) return t('stylist.hero');
                let s = String(raw).trim();
                if (s.includes('"text"') || s.includes('"action"') || s.startsWith('{') || s.includes('action":')) {
                  const match = s.match(/"(?:text|title)"\s*:\s*"([^"]+)"/);
                  if (match) s = match[1];
                  s = s.replace(/^(?:action\s*:\s*"?[^"]*"?\s*,\s*)/i, '');
                  s = s.replace(/^(?:title|topic|subject|text|ללבוש)\s*:\s*/i, '');
                  s = s.replace(/["'{}[\]]/g, '').trim();
                }
                return s || t('stylist.hero');
              })()}
            </h1>
          </div>
          <button
            type="button"
            onClick={handleNewConversation}
            className="group inline-flex items-center gap-[5px] px-3 py-1 rounded-full border border-[#dddddd] bg-white text-xs font-semibold text-[var(--text-color)] transition-all shrink-0 hover:bg-[var(--primary-color)] hover:text-white"
            data-testid="stylist-header-new-chat-btn"
          >
            <Plus className="h-3.5 w-3.5 text-[var(--primary-color)] group-hover:text-white transition-colors" />
            <span className="hidden sm:inline">{t('stylist.newConversation', { defaultValue: 'New Chat' })}</span>
          </button>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Badge
            variant="outline"
            className="hidden md:inline-flex items-center rounded-full text-xs font-semibold px-3 py-1 bg-white border border-[#dddddd] text-[#666]"
          >
            <CloudSun className="h-3.5 w-3.5 mr-[5px] text-[var(--primary-color)]" /> {t('stylist.weatherAware')}
          </Badge>
          {(sttSupportedRef.current || ttsSupportedRef.current) && (
            <Badge
              variant="outline"
              className="hidden md:inline-flex items-center rounded-full text-xs font-semibold px-3 py-1 bg-white border border-[#dddddd] text-[#666]"
              data-testid="stylist-native-speech-badge"
            >
              <Mic className="h-3.5 w-3.5 mr-[5px] text-[var(--primary-color)]" /> {t('stylist.nativeSpeech')}
            </Badge>
          )}
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        <div
          ref={threadRef}
          data-scroll-to-top-target="true"
          data-scroll-to-top-lift="chat"
          className="flex-1 min-h-0 w-full p-5 overflow-y-auto flex flex-col gap-5"
          data-testid="stylist-chat-thread"
        >
          {messages.length === 0 && !busy && !messagesLoading && (
            <div className="flex-1 min-h-0 flex items-center justify-center flex-col text-center">
              <div className="">
                <Sparkles className="h-10 w-10 mx-auto mb-3 text-[var(--primary-color)]" />
                <p className="text-xl font-extrabold text-[var(--dark-color)] m-0">{t('stylist.askAnything')}</p>
                <p className="text-sm text-[var(--text-color)] mt-2 mx-auto max-w-[340px] leading-6 font-semibold">
                  {t('stylist.askAnythingSub')}
                </p>
              </div>
            </div>
          )}
          <AnimatePresence initial={false}>
            {messages.map((m, idx) => {
              const isLastAssistant = m.role === 'assistant' && idx === messages.length - 1;
              return (
                <motion.div
                  ref={isLastAssistant ? lastAssistantRef : null}
                  key={m.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={cn(
                    'flex min-w-0 w-full',
                    m.role === 'user' ? 'justify-end' : 'justify-start',
                  )}
                  data-testid={`chat-message-${m.role}`}
                >
                  <div
                    className={cn(
                      'max-w-[85%] min-w-0 rounded-xl border border-transparent px-5 py-[15px] break-words',
                      m.role === 'user'
                        ? 'bg-[var(--primary-color)] border-[var(--primary-color)]'
                        : 'bg-[#edf2f0] border-[#ededed]',
                    )}
                  >
                    {m.imagePreview && (
                      <img
                        src={m.imagePreview}
                        alt="attachment"
                        className="rounded-[10px] mb-2 max-h-[190px] object-cover"
                      />
                    )}
                    {m.imagePreviews && m.imagePreviews.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-2" data-testid="stylist-msg-image-grid">
                        {m.imagePreviews.map((src, i) => (
                          <img
                            key={i}
                            src={src}
                            alt=""
                            className="h-20 w-20 rounded-[10px] object-cover border border-border"
                          />
                        ))}
                      </div>
                    )}
                    {m.role === 'assistant' && (m.payload?.fallback_from_quota || m.payload?.provider_fallback?.quota_exhausted) && (
                      <div className="mb-2.5 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-900 text-xs flex items-center gap-2 font-medium" data-testid="stylist-fallback-quota-banner">
                        <Info className="h-4 w-4 shrink-0 text-amber-600" />
                        <span>
                          {t('stylist.fallbackQuotaBanner', {
                            defaultValue: 'Using backup styling mode while your quota resets.'
                          })}
                        </span>
                      </div>
                    )}
                    {m.transcript && (
                      <p className={cn(
                        "text-sm whitespace-pre-wrap m-0",
                        m.role === 'user' ? "leading-none text-white" : "leading-6 text-[var(--dark-color)]"
                      )}>
                        {typeof m.transcript === 'string'
                          ? (m.transcript.includes("trouble putting that recommendation together")
                            ? t('stylist.fallbackError', { defaultValue: m.transcript })
                            : m.transcript)
                          : JSON.stringify(m.transcript)}
                      </p>
                    )}
                    {m.role === 'assistant' && m.outfit_canvas && (
                      <div className="mt-3">
                        <OutfitCanvasMessage canvas={m.outfit_canvas} sessionId={activeSessionId} />
                      </div>
                    )}
                    {m.role === 'assistant' && m.payload && (
                      <div className="mt-3 flex flex-col gap-3">
                        {Array.isArray(m.payload.outfit_recommendations) && (m.payload.outfit_recommendations || []).filter(Boolean).map((rec, i) => (
                          <OutfitRecommendationCard
                            key={rec.id || `${m.id || 'msg'}-rec-${i}`}
                            rec={rec}
                            index={i}
                            sessionId={activeSessionId}
                            onItemClick={setFloaterItemId}
                            onSave={(r) => handleSaveOutfit(r, m)}
                          />
                        ))}
                        {Array.isArray(m.payload.shopping_suggestions) && m.payload.shopping_suggestions.filter(Boolean).length > 0 && (
                          <div className="bg-yellow-shadow border border-yellow-border rounded-[12px] p-3 text-xs text-[#7a5b12]">
                            <div className="font-bold flex items-center gap-1.5 mb-1.5">
                              <Sparkles className="h-3.5 w-3.5 text-primary-brand" />
                              {t('stylist.shoppingSuggestions', { defaultValue: 'Stylist Shopping Ideas' })}
                            </div>
                            <ul className="list-disc pl-4 m-0 flex flex-col gap-1">
                              {m.payload.shopping_suggestions.filter(Boolean).map((s, k) => (
                                <li key={`shop-sug-${k}`}>{s}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {(m.payload.source_workflow === 'scheduled' || m.payload.source_workflow === 'event') && (
                          <div className="flex items-center gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleRetry(m)}
                              disabled={busy}
                              className="rounded-full text-xs gap-1.5 shadow-none bg-[var(--primary-color)] text-white px-2.5 py-[5px] hover:bg-[var(--dark-color)]"
                              data-testid={`retry-proposals-${m.id}`}
                            >
                              <RefreshCw className={cn("h-3 w-3", busy && "animate-spin")} />
                              {t('stylist.suggestOthers', { defaultValue: 'Suggest 3 Others' })}
                            </Button>
                          </div>
                        )}
                        {Array.isArray(m.payload.do_dont) && m.payload.do_dont.filter(Boolean).length > 0 && (
                          <div className="text-xs text-[var(--text-color)]">
                            <div className="text-[11px] font-bold tracking-wide uppercase mb-1">
                              {t('stylist.doDont', { defaultValue: 'Do & Don\'t' })}
                            </div>
                            <ul className="list-disc ps-5 m-0 flex flex-col gap-0.5">
                              {m.payload.do_dont.filter(Boolean).map((d, k) => (
                                <li key={`${m.id || 'msg'}-dd-${k}-${String(d).slice(0, 24)}`}>{d}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {m.payload.weather_summary && (
                          <div className="text-[11px] font-bold tracking-wide uppercase text-[var(--text-color)]">
                            {t('stylist.contextLabel', { defaultValue: 'Context' })}: {m.payload.weather_summary}
                            {m.payload.calendar_summary
                              ? ` · ${m.payload.calendar_summary}`
                              : ''}
                          </div>
                        )}
                        {Array.isArray(m.payload.generated_examples) && m.payload.generated_examples.filter(Boolean).length > 0 && (
                          <div className="" data-testid="stylist-generated-examples">
                            <div className="text-[11px] font-bold tracking-wide uppercase text-[var(--text-color)] mb-1">
                              {t('stylist.examplesLabel', { defaultValue: 'Examples' })}
                            </div>
                            <div className="flex gap-2 flex-wrap">
                              {m.payload.generated_examples.filter(Boolean).map((ex, k) => (
                                <figure key={`gen-${m.id}-${k}`} className="w-32 m-0">
                                  <img
                                    src={ex.image_data_url}
                                    alt={ex.caption || ex.category}
                                    loading="lazy"
                                    className="w-full aspect-square rounded-[10px] border border-black/[0.08] object-cover"
                                  />
                                  <figcaption className="text-[11px] text-[var(--text-color)] mt-1 line-clamp-2">
                                    {(() => {
                                      const rawCaption = ex.caption || ex.category || '';
                                      if (!rawCaption) return '';
                                      const lower = rawCaption.toLowerCase().trim();
                                      if (lower === 'suggested accessory' || lower === 'suggested accessories') {
                                        return t('stylist.suggestedAccessory', { defaultValue: 'אקססורי מוצע' });
                                      }
                                      if (lower.startsWith('suggested ')) {
                                        const rest = rawCaption.slice(10).trim();
                                        return `${t('stylist.suggestedPrefix', { defaultValue: 'מוצע:' })} ${rest}`;
                                      }
                                      return rawCaption;
                                    })()}
                                  </figcaption>
                                </figure>
                              ))}
                            </div>
                          </div>
                        )}
                        {(() => {
                          const mktList = m.payload.marketplace_suggestions || m.payload.marketplace_matches;
                          if (!Array.isArray(mktList) || mktList.filter(Boolean).length === 0) return null;
                          return (
                            <div className="" data-testid="stylist-marketplace-strip">
                              <div className="text-[11px] font-bold tracking-wide uppercase text-[var(--text-color)] flex items-center gap-1 mb-1">
                                <ShoppingBag className="h-3 w-3" />
                                {t('stylist.marketplaceLabel', { defaultValue: 'Marketplace' })}
                              </div>
                              <div className="flex gap-2 overflow-x-auto pb-1">
                                {mktList.filter(Boolean).map((s) => (
                                  <Link
                                    key={`mkt-${m.id}-${s.listing_id}`}
                                    to={`/marketplace/${s.listing_id}`}
                                    className="block min-w-[120px] max-w-[200px] w-max shrink-0 rounded-[10px] border border-black/[0.08] bg-white no-underline transition-all hover:border-[var(--primary-color)]"
                                  >
                                    {s.image_url && (
                                      <img src={s.image_url} alt="" className="w-full aspect-square rounded-t-[10px] object-cover" />
                                    )}
                                    <div className="p-1.5">
                                      <div className="text-[11px] leading-[1.3] text-[var(--dark-color)] line-clamp-2">{s.title}</div>
                                      {s.price_cents != null && (
                                        <div className="text-[10px] text-[var(--text-color)] mt-0.5">
                                          {s.currency === 'USD' ? '$' : s.currency === 'ILS' ? '₪' : ''}{(s.price_cents / 100).toFixed(0)}
                                        </div>
                                      )}
                                    </div>
                                  </Link>
                                ))}
                              </div>
                            </div>
                          );
                        })()}

                        {Array.isArray(m.payload.applied_preferences) && m.payload.applied_preferences.filter(Boolean).length > 0 && (
                          <details className="text-[11px] text-[var(--text-color)]">
                            <summary className="cursor-pointer hover:text-[var(--dark-color)]">
                              {t('stylist.preferencesApplied', { count: m.payload.applied_preferences.filter(Boolean).length })}
                            </summary>
                            <div className="ps-2 pt-1 leading-relaxed">
                              {m.payload.applied_preferences.filter(Boolean).join(' · ')}
                            </div>
                          </details>
                        )}
                        {m.audioUrl ? (
                          <WaveformAudioPlayer src={m.audioUrl} />
                        ) : ttsSupportedRef.current && m.spokenText ? (
                          <div className="flex items-center gap-2">
                            {speakingId === m.id ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={stopLocalSpeech}
                                className="rounded-full h-8"
                                data-testid={`stylist-stop-speak-${m.id}`}
                              >
                                <VolumeX className="h-3.5 w-3.5 me-1" />
                                {t('stylist.stopSpeaking', { defaultValue: 'Stop Speaking' })}
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => playLocalSpeech(m.id, m.spokenText)}
                                className="rounded-full h-8"
                                data-testid={`stylist-play-speak-${m.id}`}
                              >
                                <Volume2 className="h-3.5 w-3.5 me-1" />
                                {t('stylist.playReply', { defaultValue: 'Play Reply' })}
                              </Button>
                            )}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
          {busy && (
            <div className="flex min-w-0 justify-start" data-testid="stylist-thinking">
              <div className="max-w-[85%] min-w-[280px] rounded-[18px] border border-black/[0.08] bg-white p-4 flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-5 w-5 rounded-full" />
                  <span className="text-[11px] font-bold tracking-wide uppercase text-[var(--text-color)]">{t('stylist.thinking', { defaultValue: 'Thinking...' })}</span>
                </div>
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-3.5 rounded-md w-3/4" />
                  <Skeleton className="h-3.5 rounded-md w-1/2" />
                  <Skeleton className="h-3.5 rounded-md w-[85%]" />
                </div>
                <p className="text-xs text-[var(--text-color)] pt-1 m-0">
                  {t('stylist.thinkingSub', { defaultValue: 'Your stylist is coming up with something...' })}
                </p>
              </div>
            </div>
          )}
          {recording && interim && (
            <div
              className="flex min-w-0 justify-end"
              data-testid="stylist-interim-transcript"
            >
              <div className="max-w-[85%] min-w-0 rounded-[18px] border border-dashed border-[var(--primary-color)]/40 bg-[var(--primary-color)]/5 px-4 py-3 break-words">
                <div className="text-[11px] font-bold tracking-wide uppercase text-[var(--primary-color)] mb-1">
                  {t('stylist.listening', { defaultValue: 'Listening...' })}
                </div>
                <p className="text-[13.5px] italic whitespace-pre-wrap m-0 text-[var(--dark-color)]">{interim}</p>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>
      <div className="border-t border-black/[0.08] p-3 flex flex-col gap-3 bg-white shrink-0">
        {/* Quick Actions Row */}
        <div className="flex items-center gap-2 flex-wrap text-[var(--text-color)]" data-testid="stylist-scheduler-actions">
          <Button
            size="xs"
            variant="outline"
            onClick={handleTriggerScheduled}
            disabled={busy}
            className="rounded-full bg-white text-[12px] gap-1 border border-[var(--primary-color)] px-2 py-0.5 shadow-none text-[var(--primary-color)] hover:!bg-[var(--primary-color)] hover:text-white"
            data-testid="stylist-daily-suggestion-btn"
          >
            <Sparkles className="h-3 w-3" />
            {t('stylist.dailySuggestion', { defaultValue: 'Daily Suggestion' })}
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={() => setEventModalOpen(true)}
            disabled={busy}
            className="rounded-full bg-white text-[12px] gap-1 border border-[var(--primary-color)] px-2 py-0.5 shadow-none text-[var(--primary-color)] hover:!bg-[var(--primary-color)] hover:text-white"
            data-testid="stylist-plan-event-btn"
          >
            <CalIcon className="h-3 w-3" />
            {t('stylist.planEventOutfit', { defaultValue: 'Plan Event Outfit' })}
          </Button>
          <Button
            variant="outline"
            size="xs"
            onClick={() => navigate('/trends')}
            className="rounded-full bg-white text-[12px] gap-1 border border-[var(--primary-color)] px-2 py-0.5 shadow-none text-[var(--primary-color)] hover:!bg-[var(--primary-color)] hover:text-white"
            data-testid="stylist-trends-btn"
          >
            <TrendingUp className="h-3 w-3" />
            {t('home.trendScout', { defaultValue: 'Trends' })}
          </Button>
          {imageFile && (
            <div
              className="flex items-center gap-1.5 rounded-full border border-black/10 bg-white px-2 py-0.5 text-[11px]"
              data-testid="stylist-attached-image"
            >
              <img
                src={URL.createObjectURL(imageFile)}
                alt=""
                className="h-5 w-5 rounded object-cover"
              />
              <span className="max-w-[120px] whitespace-nowrap overflow-hidden text-ellipsis">{imageFile.name}</span>
              <button
                onClick={() => setImageFile(null)}
                aria-label={t('stylist.removeImage', { defaultValue: 'Remove Image' })}
                data-testid="stylist-remove-image"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
          {extraImages.map((f, idx) => (
            <div
              key={`extra-${idx}-${f.name}`}
              className="flex items-center gap-1.5 rounded-full border border-[var(--primary-color)]/40 bg-[var(--primary-color)]/5 px-2 py-0.5 text-[11px]"
              data-testid={`stylist-extra-image-${idx}`}
            >
              <img
                src={URL.createObjectURL(f)}
                alt=""
                className="h-5 w-5 rounded object-cover"
              />
              <span className="max-w-[120px] whitespace-nowrap overflow-hidden text-ellipsis">{f.name}</span>
              <button
                onClick={() =>
                  setExtraImages((prev) => prev.filter((_, i) => i !== idx))
                }
                aria-label={t('stylist.removeImage', { defaultValue: 'Remove Image' })}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          {(imageFile || extraImages.length > 0) && (imageFile ? 1 : 0) + extraImages.length >= 2 && (
            <Badge
              variant="outline"
              className="border-[var(--primary-color)]/60 text-[var(--primary-color)] text-[10px] h-5 px-2"
              data-testid="stylist-compose-mode-badge"
            >
              <Sparkles className="h-2.5 w-2.5 mr-1" />
              {t('stylist.composeOutfitMode', { defaultValue: 'Compose Outfit Mode' })}
            </Badge>
          )}
          <div className="">
            <button
              type="button"
              onClick={() => {
                const q = new URLSearchParams();
                const cc = loc?.country_code;
                const city = loc?.city;
                if (cc) q.set('country', cc);
                if (city) q.set('region', city);
                const qs = q.toString();
                navigate(qs ? `/experts?${qs}` : '/experts');
              }}
              title={
                loc?.coords
                  ? t('stylist.askProfessionalLocal', { defaultValue: 'Ask a local professional' })
                  : t('stylist.askProfessionalSoon', { defaultValue: 'Ask a professional (coming soon)' })
              }
              className="rounded-full bg-white text-[12px] gap-1 border border-[var(--primary-color)] px-2 py-0.5 shadow-none text-[var(--primary-color)] inline-flex items-center hover:bg-[var(--primary-color)] hover:text-white"
              data-testid="stylist-ask-professional-btn"
            >
              <UserRound className="h-3 w-3" />
              {t('stylist.askProfessional', { defaultValue: 'Ask a Professional' })}
            </button>
          </div>
        </div>
        <div className="relative flex items-center gap-2 border border-[#ccc] bg-white rounded-full p-2 transition-all focus-within:border-[var(--primary-color)] focus-within:shadow-[0_0_0_3px_rgba(31,92,69,0.15)]">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder={t('stylist.composerPlaceholder', { defaultValue: 'Type your message...' })}
            className="flex-1 min-h-9 max-h-40 border-0 mb-0 bg-transparent resize-none p-1.5 text-sm shadow-none focus-visible:outline-none focus-visible:shadow-none" data-testid="stylist-composer-textarea" />
          <div className="flex items-center gap-1 shrink-0">
            {recording ? (
              <Button
                size="icon"
                variant="destructive"
                onClick={stopRecording}
                className="h-3.5 w-3.5 rounded-xl bg-[#d13c3c] text-white"
                aria-label={t('stylist.tapToStop', { defaultValue: 'Tap to Stop' })}
                data-testid="stylist-composer-mic-button"
              >
                <Square className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                size="icon"
                variant="ghost"
                onClick={startRecording}
                className="h-3.5 w-3.5 rounded-xl text-[var(--text-color)] hover:text-[var(--dark-color)]"
                data-testid="stylist-composer-mic-button"
                aria-label={t('stylist.recordVoice', { defaultValue: 'Record Voice' })}
              >
                <Mic className="h-4 w-4" />
              </Button>
            )}
            <AttachmentPicker maxItems={7} currentCount={(imageFile ? 1 : 0) + extraImages.length}
              onConfirm={(files) => {
                if (!files?.length) return;
                if (!imageFile) {
                  setImageFile(files[0]);
                  if (files.length > 1) {
                    setExtraImages((prev) =>
                      [...prev, ...files.slice(1)].slice(0, 7),
                    );
                  }
                } else {
                  setExtraImages((prev) =>
                    [...prev, ...files].slice(0, 7),
                  );
                }
              }}
              trigger={
                <div
                  className="inline-flex items-center justify-center h-9 w-9 cursor-pointer shrink-0"
                  aria-label={t('stylist.attachPhoto', { defaultValue: 'Attach Photo' })}
                  data-testid="stylist-composer-attach-button"
                >
                  <ImgIcon className="h-4 w-4 text-[var(--text-color)]" />
                </div>
              }
            />
            <Button
              size="icon"
              variant="default"
              aria-label={t('common.send', { defaultValue: 'Send' })}
              onClick={() => sendTurn({})}
              disabled={busy || (!text.trim() && !imageFile && extraImages.length === 0)}
              className="h-9 w-9 rounded-full bg-[var(--primary-color)] text-white hover:bg-[var(--primary-hover)]"
              data-testid="stylist-composer-send-button"
            >
              <Send className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
  const renderOutfitDetailPane = (targetOutfit = selectedOutfitForDetail, onCloseDetail = null) => {
    if (!targetOutfit) return null;
    const resolvedDetailEval =
      (targetOutfit === activeDetailOutfit ? activeDetailEvaluation : null) ||
      targetOutfit?.aesthetic_evaluation ||
      null;
    const detailMetrics = extractEvaluationMetrics(resolvedDetailEval);
    const overallMatchingGrade = calculateOverallMatchingGrade(detailMetrics);

    const baseGarments = Array.isArray(targetOutfit?.garments) && targetOutfit.garments.length > 0
      ? targetOutfit.garments
      : (Array.isArray(targetOutfit?.items) ? targetOutfit.items : []);
    const rawGarments = (isEditingOutfit && Array.isArray(editDraftGarments))
      ? editDraftGarments
      : baseGarments;
    const displayOutfit = (isEditingOutfit && Array.isArray(editDraftGarments))
      ? { ...targetOutfit, garments: editDraftGarments, items: editDraftGarments }
      : targetOutfit;

    const detailColors = extractOutfitDetailColors(rawGarments, closetItems);

    const handleRemoveSingleDraftPiece = (idx) => {
      const { nextGarments, blockedLastItem } = removeGarmentsFromDraft(rawGarments, [idx]);
      if (blockedLastItem) {
        toast.info(t('stylist.cannotRemoveLastPiece', { defaultValue: 'An outfit must include at least one item.' }));
        return;
      }
      setEditDraftGarments(nextGarments);
      setSelectedSwapKeys([]);
    };

    const handleRemoveSelectedDraftPieces = () => {
      const { nextGarments, blockedLastItem } = removeGarmentsFromDraft(rawGarments, selectedSwapKeys);
      if (blockedLastItem) {
        toast.info(t('stylist.cannotRemoveLastPiece', { defaultValue: 'An outfit must include at least one item.' }));
        return;
      }
      setEditDraftGarments(nextGarments);
      setSelectedSwapKeys([]);
    };

    const handleAddDraftPiece = (closetItem) => {
      const { nextGarments, added, entry } = addGarmentToDraft(rawGarments, closetItem, {
        bestImage: bestImageUrl,
        resolveUrl: resolveMediaUrl,
        detectAccessoryRoleFn: detectAccessoryRole,
      });
      if (added) {
        setEditDraftGarments(nextGarments);
        toast.success(
          t('aesthetics.itemAddedSuccess', {
            name: entry?.title || entry?.name || '',
            defaultValue: 'Added {{name}} to this outfit!',
          })
        );
      }
    };

    const isDaily = Boolean(targetOutfit.isDailyProposal);
    const todayDateStr = formatLocalDate(new Date());
    const outfitDateStr = targetOutfit?.usage?.date || targetOutfit?.date || targetOutfit?.proposal_raw?.date || todayDateStr;
    const isTomorrow = outfitDateStr > todayDateStr || Boolean(targetOutfit?.proposal_raw?.is_tomorrow || targetOutfit?.is_tomorrow);

    const handleReplaceDetailOutfitItem = async (targetRole, replacementItem, issue = null) => {
      const { nextGarments, newEntry, isBaseLayerAddition } = replaceOutfitPiece(
        rawGarments,
        targetRole,
        replacementItem,
        {
          issue,
          closetItems,
          detectAccessoryRoleFn: detectAccessoryRole,
          resolveUrl: resolveMediaUrl,
          bestImage: bestImageUrl,
        }
      );
      if (!newEntry) return;

      try {
        if (isDaily && (targetOutfit.proposal_raw?.id || targetOutfit.id) && typeof api.updateDailyProposal === 'function') {
          const propId = targetOutfit.proposal_raw?.id || targetOutfit.id;
          const updatedProp = await api.updateDailyProposal(
            propId,
            buildDailyProposalUpdatePayload(nextGarments, {
              title: targetOutfit.proposal_raw?.title || targetOutfit.name,
            })
          );
          if (updatedProp) {
            setSelectedOutfitForDetail(proposalToOutfit(updatedProp, outfitDateStr));
            prewarmDaily().catch(() => {});
          }
          toast.success(
            isBaseLayerAddition
              ? t('aesthetics.itemAddedSuccess', { name: newEntry.title, defaultValue: 'Added {{name}} to this outfit!' })
              : t('aesthetics.itemReplacedSuccess', { name: newEntry.title, defaultValue: 'Swapped in {{name}}!' })
          );
          return;
        }

        const optimisticOutfit = {
          ...targetOutfit,
          garments: nextGarments,
          items: nextGarments,
          aesthetic_evaluation: null,
        };
        upsert(optimisticOutfit);
        if (selectedSavedOutfit && selectedSavedOutfit.id === targetOutfit.id) {
          setSelectedSavedOutfit(optimisticOutfit);
        }
        if (selectedOutfitForDetail && selectedOutfitForDetail.id === targetOutfit.id) {
          setSelectedOutfitForDetail(optimisticOutfit);
        }

        const updated = await api.updateSavedOutfit(targetOutfit.id, {
          garments: nextGarments.map((g) => ({
            closet_item_id: g.closet_item_id,
            role: g.role,
            title: g.title,
            image_url: g.image_url,
          })),
        });
        const finalOutfit = updated?.outfit || updated;
        if (finalOutfit) {
          upsert(finalOutfit);
          if (selectedSavedOutfit && selectedSavedOutfit.id === targetOutfit.id) {
            setSelectedSavedOutfit(finalOutfit);
          }
          if (selectedOutfitForDetail && selectedOutfitForDetail.id === targetOutfit.id) {
            setSelectedOutfitForDetail(finalOutfit);
          }
        }
        toast.success(
          isBaseLayerAddition
            ? t('aesthetics.itemAddedSuccess', { name: newEntry.title, defaultValue: 'Added {{name}} to this outfit!' })
            : t('aesthetics.itemReplacedSuccess', { name: newEntry.title, defaultValue: 'Swapped in {{name}}!' })
        );
      } catch (err) {
        incrementalSync();
        toast.error(err?.response?.data?.detail || t('aesthetics.itemReplaceFailed', { defaultValue: 'Failed to update outfit piece.' }));
      }
    };

    return (
      <div className='bg-white rounded-[12px] shadow-[0_12px_36px_rgba(20,30,25,0.06)] p-5'>
        <div className="flex items-center justify-between pb-5 flex-wrap gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (typeof onCloseDetail === 'function') {
                onCloseDetail();
              } else {
                setUserDismissedDetail(true);
                setSelectedOutfitForDetail(null);
              }
              setIsEditingOutfit(false);
              setSelectedSwapKeys([]);
              setEditDraftGarments(null);
              setAddItemModalOpen(false);
            }}
            className="rounded-full h-auto text-xs font-semibold inline-flex items-center gap-1 px-5 py-[5px] leading-[22px] !shadow-none p-0 !text-[var(--dark-color)] hover:!text-[var(--primary-color)]"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" /> {t('common.back', { defaultValue: 'Back' })}
          </Button>
          <div className="flex items-center gap-2 flex-wrap">
            {isDaily ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={generatingDaily}
                  onClick={async () => {
                    setGeneratingDaily(true);
                    try {
                      const newProp = await generateDailyProposalAction(true, 'daily', outfitDateStr);
                      if (newProp) {
                        setSelectedOutfitForDetail(proposalToOutfit(newProp, outfitDateStr));
                        toast.success(
                          isTomorrow
                            ? t('stylist.tomorrowSuggestionRefreshed', { defaultValue: 'Refreshed tomorrow’s suggestion!' })
                            : t('stylist.suggestionRefreshed', { defaultValue: 'Refreshed today’s suggestion!' })
                        );
                      }
                    } catch (err) {
                      const errMsg = err?.response?.data?.detail || err?.message || t('common.error', { defaultValue: 'Failed to refresh' });
                      toast.error(errMsg);
                    } finally {
                      setGeneratingDaily(false);
                    }
                  }}
                  className="rounded-full h-auto text-xs font-semibold inline-flex items-center gap-1.5 px-4 py-[5px] leading-[22px] !shadow-none border border-[#666] hover:!border-[var(--primary-color)] hover:!text-[var(--primary-color)]"
                >
                  <RefreshCw className={cn("!h-3.5 !w-3.5", generatingDaily && "animate-spin")} />
                  <span>{t('stylist.refreshSuggestion', { defaultValue: 'New Look' })}</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (isEditingOutfit) {
                      setIsEditingOutfit(false);
                      setSelectedSwapKeys([]);
                      setEditDraftGarments(null);
                      setAddItemModalOpen(false);
                    } else {
                      setEditOutfitName(targetOutfit.name || targetOutfit.title || '');
                      setEditOutfitDescription(targetOutfit.description || targetOutfit.prompt || '');
                      setDetailSubTab('pieces');
                      setSelectedSwapKeys([]);
                      setEditDraftGarments(baseGarments);
                      setIsEditingOutfit(true);
                    }
                  }}
                  className={cn(
                    "rounded-full h-auto text-xs font-semibold inline-flex items-center gap-1.5 px-4 py-[5px] leading-[22px] !shadow-none border hover:!border-[var(--primary-color)] hover:!text-[var(--primary-color)]",
                    isEditingOutfit
                      ? "border-[var(--primary-color)] bg-[var(--primary-color)]/10 text-[var(--primary-color)]"
                      : "border-[#666]"
                  )}
                  data-testid="detail-edit-outfit-btn"
                  title={t('common.edit', { defaultValue: 'Edit' })}
                >
                  <Pencil className="!h-3.5 !w-3.5" />
                  <span>{t('common.edit', { defaultValue: 'Edit' })}</span>
                </Button>
                <Button
                  size="sm"
                  onClick={async () => {
                    await handleWearDailyProposal(targetOutfit.proposal_raw || targetOutfit);
                  }}
                  className="rounded-full h-auto text-xs font-semibold inline-flex items-center gap-1.5 px-5 py-[5px] leading-[22px] text-white !bg-[var(--primary-color)] hover:!bg-[var(--dark-color)] !shadow-none"
                >
                  <CalendarPlus className="!h-3.5 !w-3.5" />
                  <span>
                    {isTomorrow
                      ? t('stylist.wearTomorrow', { defaultValue: 'Wear Tomorrow' })
                      : t('stylist.wearToday', { defaultValue: 'Wear Today' })}
                  </span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShareDetailModalOpen(true)}
                  className="rounded-full h-auto text-xs font-semibold inline-flex items-center gap-2 px-4 py-[5px] leading-[22px] !shadow-none border border-[#666] hover:!border-[var(--primary-color)] hover:!text-[var(--primary-color)]"
                >
                  <Share2 className="!h-3.5 !w-3.5" /> {t('common.share', { defaultValue: 'Share' })}
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => setDetailDressingRoomOpen(true)}
                  className="group rounded-full h-auto text-xs font-semibold inline-flex items-center gap-2 px-4 py-[5px] leading-[22px] shadow-xs !bg-[#111315] !text-white border border-[#111315] dark:border-white/20 hover:!bg-[var(--primary-color)] hover:!border-[var(--primary-color)] hover:!text-white transition-all"
                  data-testid="detail-open-dressing-room-3d-btn"
                >
                  <Sparkles className="!h-3.5 !w-3.5 text-sky-400 group-hover:text-sky-300 transition-colors" /> {t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    if (isEditingOutfit) {
                      setIsEditingOutfit(false);
                      setSelectedSwapKeys([]);
                      setEditDraftGarments(null);
                      setAddItemModalOpen(false);
                    } else {
                      setEditOutfitName(targetOutfit.name || targetOutfit.title || '');
                      setEditOutfitDescription(targetOutfit.description || targetOutfit.prompt || '');
                      setDetailSubTab('pieces');
                      setSelectedSwapKeys([]);
                      setEditDraftGarments(baseGarments);
                      setIsEditingOutfit(true);
                    }
                  }}
                  className="!bg-[var(--primary-color)] px-5 py-[5px] rounded-full text-xs leading-[22px] !text-white h-auto w-auto inline-flex !gap-2 hover:!bg-[var(--dark-color)]"
                  data-testid="detail-edit-outfit-btn"
                  title={t('common.edit', { defaultValue: 'Edit' })}
                >
                  <Pencil className="!h-3 !w-3" />{t('common.edit', { defaultValue: 'Edit' })}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={async () => {
                    await deleteOutfit(targetOutfit.id);
                    if (typeof onCloseDetail === 'function') {
                      onCloseDetail();
                    } else {
                      setSelectedOutfitForDetail(null);
                    }
                    setIsEditingOutfit(false);
                  }}
                  className="rounded-full h-auto text-xs font-semibold inline-flex items-center gap-2 px-5 py-[5px] leading-[22px] !shadow-none"
                >
                  <Trash2 className="!h-3.5 !w-3.5" /> {t('common.delete', { defaultValue: 'Delete' })}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShareDetailModalOpen(true)}
                  className="rounded-full h-auto text-xs font-semibold inline-flex items-center gap-2 px-5 py-[5px] leading-[22px] !shadow-none border border-[#666] hover:!border-[var(--primary-color)] hover:!text-[var(--primary-color)]"
                >
                  <Share2 className="!h-3.5 !w-3.5" /> {t('common.share', { defaultValue: 'Share' })}
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => setDetailDressingRoomOpen(true)}
                  className="group rounded-full h-auto text-xs font-semibold inline-flex items-center gap-2 px-5 py-[5px] leading-[22px] shadow-xs !bg-[#111315] !text-white border border-[#111315] dark:border-white/20 hover:!bg-[var(--primary-color)] hover:!border-[var(--primary-color)] hover:!text-white transition-all"
                  data-testid="saved-open-dressing-room-3d-btn"
                >
                  <Sparkles className="!h-3.5 !w-3.5 text-sky-400 group-hover:text-sky-300 transition-colors" /> {t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
                </Button>
              </>
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-1">
            {/* Large Avatar Viewer */}
            <div className="relative w-full bg-gradient-to-b from-stone-50/70 via-stone-100/60 to-stone-200/50 dark:from-slate-900/80 dark:via-slate-900/60 dark:to-slate-800/80 rounded-[12px] overflow-hidden border border-border aspect-[4/5]">
              <AvatarViewer
                shapeParams={user?.avatar_shape_params || {}}
                measurements={user?.body_measurements || user?.measurements}
                skinColor={user?.skin_tone}
                hair={user?.hair}
                sex={user?.gender || user?.sex || 'female'}
                outfitItems={getOutfitPiecesMap(displayOutfit, closetItems)}
                weather={targetOutfit?.weather || null}
                occasion={targetOutfit?.occasion || targetOutfit?.prompt || 'daily'}
                location={targetOutfit?.usage?.location || null}
                eventName={targetOutfit?.usage?.event_name || null}
                targetDate={targetOutfit?.usage?.date || null}
                closetItems={closetItems}
                initialEvaluation={isEditingOutfit && Array.isArray(editDraftGarments) ? null : (targetOutfit?.aesthetic_evaluation || null)}
                onReplaceItem={handleReplaceDetailOutfitItem}
                interactive={true}
                enable3DTryOn={false}
                showAestheticNotice={!targetOutfit?.aesthetic_evaluation?.wardrobe_gap_note}
              />
            </div>
          </div>
          <div className="md:col-span-3">
            {/* Details and Items */}
            <div className="flex flex-col justify-between gap-6">
              <div className="flex flex-col gap-4">

                {isEditingOutfit ? (
                  <div className="flex flex-col gap-3 pt-2">
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                      <div className="md:col-span-12">
                        <div className="field-set">
                          <Label htmlFor="edit-outfit-name">{t('outfits.editName', { defaultValue: 'Outfit Name' })}</Label>
                          <Input
                            id="edit-outfit-name"
                            value={editOutfitName}
                            onChange={(e) => setEditOutfitName(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="md:col-span-12">
                        <div className="field-set">
                          <Label htmlFor="edit-outfit-desc">{t('outfits.editDescription', { defaultValue: 'Description' })}</Label>
                          <Textarea
                            id="edit-outfit-desc"
                            value={editOutfitDescription}
                            onChange={(e) => setEditOutfitDescription(e.target.value)}
                            rows={3}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="flex gap-2 justify-end pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setIsEditingOutfit(false);
                          setSelectedSwapKeys([]);
                          setEditDraftGarments(null);
                          setAddItemModalOpen(false);
                        }}
                        className="rounded-full h-auto text-xs font-semibold inline-flex items-center gap-2 px-5 py-[5px] leading-[22px] !shadow-none border border-[#666] hover:!border-[var(--primary-color)] hover:!text-[var(--primary-color)]"
                      >
                        {t('common.cancel', { defaultValue: 'Cancel' })}
                      </Button>
                      <Button
                        size="sm"
                        onClick={handleSaveOutfitEdits}
                        className="!bg-[var(--primary-color)] px-5 py-[5px] rounded-full text-xs leading-[22px] text-white h-auto w-auto inline-flex !gap-2 hover:!bg-[var(--dark-color)]"
                      >
                        {t('common.save', { defaultValue: 'Save' })}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="">
                      <h2 className="text-xl font-extrabold text-[var(--dark-color)] leading-[30px]">
                        {getOutfitName(targetOutfit.name)}
                      </h2>
                      <div className="mt-1">
                        <HarmonyBadge
                          colors={detailColors.length > 0 ? detailColors : [{ name: 'Neutral' }, { name: 'Earthy' }]}
                          evaluation={resolvedDetailEval}
                        />
                      </div>
                    </div>
                    {(targetOutfit.description || targetOutfit.prompt) && (
                      <p className="text-sm text-[var(--text-color)] leading-6 font-semibold">
                        {getOutfitDescription(targetOutfit.description) || labelForDressCode((targetOutfit.prompt || '').toLowerCase(), t)}
                      </p>
                    )}
                    {targetOutfit.aesthetic_evaluation?.wardrobe_gap_note && (
                      <OutfitAestheticNotice
                        evaluation={resolvedDetailEval || targetOutfit.aesthetic_evaluation}
                        defaultExpanded={true}
                        outfitItems={getOutfitPiecesMap(targetOutfit, closetItems)}
                        closetItems={closetItems}
                        onReplaceItem={handleReplaceDetailOutfitItem}
                      />
                    )}
                  </>
                )}
                <Separator />
                <div className="flex flex-col gap-2 text-xs text-[var(--muted-foreground)]">
                  <div className="flex items-center gap-2">
                    <CalIcon className="h-4 w-4 text-[var(--primary-color)]" />
                    <span className="font-bold text-[var(--text-color)]">
                      {targetOutfit?.usage?.date || t('calendar.unscheduled', { defaultValue: 'Not scheduled' })} {targetOutfit?.usage?.date && targetOutfit?.usage?.time ? `· ${targetOutfit.usage.time}` : ''}
                    </span>
                  </div>
                  {targetOutfit?.usage?.location && (
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-[var(--primary-color)]" />
                      <span className="overflow-hidden text-ellipsis whitespace-nowrap font-bold text-[var(--text-color)]">{targetOutfit.usage.location}</span>
                    </div>
                  )}
                </div>
                <Separator />
                <Tabs value={detailSubTab} onValueChange={setDetailSubTab} className="w-full">
                  <TabsList className="inline-flex items-center gap-0 bg-[var(--accent-beige)] border border-[#ebebeb] rounded-full p-1 mb-5 w-fit">
                    <TabsTrigger
                      value="pieces"
                      className="flex items-center gap-1.5 text-xs font-semibold text-[#6b655c] bg-transparent border-none rounded-full px-4 py-1.5 transition-colors duration-180 hover:text-[#24211d] data-[state=active]:bg-white data-[state=active]:text-[#24211d] data-[state=active]:shadow-sm"
                    >
                      {t('outfits.piecesTab', { defaultValue: 'Pieces' })}
                    </TabsTrigger>
                    <TabsTrigger
                      value="metrics"
                      className="flex items-center gap-1.5 text-xs font-semibold text-[#6b655c] bg-transparent border-none rounded-full px-4 py-1.5 transition-colors duration-180 hover:text-[#24211d] data-[state=active]:bg-white data-[state=active]:text-[#24211d] data-[state=active]:shadow-sm"
                    >
                      <span>{t('outfits.metricsTabLabel', { defaultValue: 'Metrics' })}</span>
                      <span className="tabular-nums text-[#6b655c] [[data-state=active]_&]:text-[#2f4a3d] [[data-state=active]_&]:font-bold">={overallMatchingGrade || 85}%</span>
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="pieces" className="w-full">
                    <div className="flex items-center justify-between gap-2 flex-wrap mb-3.5">
                      <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-color)]">
                        {t('outfits.outfitPieces', { defaultValue: 'Outfit Pieces' })}
                      </div>
                      {isEditingOutfit && (
                        <div className="flex items-center gap-2 flex-wrap" data-testid="piece-selection-action-bar">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-testid="edit-add-item-btn"
                            onClick={() => setAddItemModalOpen(true)}
                            className="h-7 px-3 rounded-full text-xs font-semibold border-[var(--primary-color)] text-[var(--primary-color)] hover:bg-[var(--primary-shadow)] inline-flex items-center gap-1"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>{t('stylist.addItemToOutfit', { defaultValue: 'Add Item' })}</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={selectedSwapKeys.length === 0 || selectedSwapKeys.length >= rawGarments.length}
                            data-testid="confirm-remove-pieces-btn"
                            onClick={handleRemoveSelectedDraftPieces}
                            className="h-7 px-3 rounded-full text-xs font-semibold border-destructive/50 text-destructive hover:bg-destructive/10 inline-flex items-center gap-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>{t('stylist.removeSelectedPieces', { count: selectedSwapKeys.length, defaultValue: `Remove Selected (${selectedSwapKeys.length})` })}</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={selectedSwapKeys.length === 0}
                            data-testid="confirm-swap-pieces-btn"
                            onClick={() => {
                              const owCount = rawGarments.filter((item) => String(item?.role || '').toLowerCase() === 'outerwear').length;
                              const owDocs = rawGarments
                                .filter((item) => String(item?.role || '').toLowerCase() === 'outerwear')
                                .map((item) => {
                                  const itemCid = item?.closet_item_id || item?.id;
                                  return closetItems.find((c) => c && (c.id === itemCid || c._id === itemCid)) || item;
                                });
                              const hasMixedOwLayers = owCount >= 2 && owDocs.some((d) => !isOuterShellGarment(d)) && owDocs.some((d) => isOuterShellGarment(d));
                              const swapTargets = rawGarments
                                .map((item, idx) => {
                                  const itemCid = item?.closet_item_id || item?.id;
                                  const pKey = `${idx}:${itemCid || item?.role || idx}`;
                                  if (!selectedSwapKeys.includes(pKey)) return null;
                                  const cDoc = closetItems.find((c) => c && (c.id === itemCid || c._id === itemCid)) || item;
                                  const rawRole = String(item?.role || '').toLowerCase();
                                  let slotType = rawRole;
                                  if (['footwear', 'shoes'].includes(rawRole)) slotType = 'shoes';
                                  else if (['accessory', 'headwear', 'hat', 'watch', 'glasses', 'bag', 'belt', 'scarf'].includes(rawRole)) slotType = 'accessory';
                                  else if (['outerwear', 'mid_layer', 'outer_layer', 'outer_shell'].includes(rawRole)) {
                                    if (owCount >= 2) {
                                      if (hasMixedOwLayers) {
                                        slotType = (rawRole === 'mid_layer' || isMidLayerGarment(cDoc)) ? 'mid_layer' : 'outerwear_shell';
                                      } else {
                                        const owIdx = rawGarments.filter((x, xi) => xi <= idx && ['outerwear', 'mid_layer', 'outer_layer', 'outer_shell'].includes(String(x?.role || '').toLowerCase())).length - 1;
                                        slotType = owIdx >= 1 ? 'outerwear_shell' : 'mid_layer';
                                      }
                                    } else {
                                      slotType = (rawRole === 'mid_layer' || isMidLayerGarment(cDoc)) ? 'mid_layer' : 'outerwear_shell';
                                    }
                                  }
                                  return {
                                    closet_item_id: itemCid,
                                    role: (slotType === 'outerwear_shell' || slotType === 'mid_layer') ? 'outerwear' : slotType,
                                    slotType,
                                    subRole: slotType === 'accessory' ? detectAccessoryRole(cDoc) : null,
                                  };
                                })
                                .filter(Boolean);
                              setIsEditingOutfit(false);
                              setSelectedSwapKeys([]);
                              setEditDraftGarments(null);
                              setAddItemModalOpen(false);
                              handleEditProposalInPlanner(
                                displayOutfit,
                                outfitDateStr,
                                swapTargets,
                                { name: editOutfitName, description: editOutfitDescription }
                              );
                            }}
                            className="h-7 px-3 rounded-full text-xs font-semibold text-white bg-[var(--primary-color)] hover:bg-[var(--dark-color)]"
                          >
                            {t('stylist.swapSelectedPieces', { count: selectedSwapKeys.length, defaultValue: `Swap Selected (${selectedSwapKeys.length})` })}
                          </Button>
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 max-[420px]:grid-cols-1 gap-3">
                      {rawGarments.map((g, idx) => {
                        const cid = g?.closet_item_id || g?.id;
                        const closetItem = closetItems.find(it => it && (it.id === cid || it._id === cid));
                        const imgUrl = resolveMediaUrl(bestImageUrl(closetItem) || g?.image_url || g?.clean_image_url || closetItem?.image_url);
                        const pieceKey = `${idx}:${cid || g?.role || idx}`;
                        const isSelectedForSwap = isEditingOutfit && selectedSwapKeys.includes(pieceKey);
                        return (
                          <div
                            key={idx}
                            onClick={() => {
                              if (isEditingOutfit) {
                                setSelectedSwapKeys((prev) => (
                                  prev.includes(pieceKey) ? prev.filter((k) => k !== pieceKey) : [...prev, pieceKey]
                                ));
                                return;
                              }
                              navigate(`/closet/${cid}`, {
                                state: {
                                  fromOutfits: true,
                                  returnToOutfitId: targetOutfit.id
                                }
                              });
                            }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                            className={cn(
                              "bg-white rounded-[12px] p-3.5 flex items-center gap-3 cursor-pointer transition-all duration-180 group border",
                              isEditingOutfit
                                ? isSelectedForSwap
                                  ? "border-[var(--primary-color)] bg-[var(--primary-shadow)] shadow-[0_4px_14px_rgba(31,107,92,0.12)]"
                                  : "border-[#ccc] hover:border-[var(--primary-color)]"
                                : "border-[#ccc] hover:border-[var(--primary-color)] hover:shadow-[0_4px_14px_rgba(31,107,92,0.1)] hover:-translate-y-0.5"
                            )}
                          >
                            <div className="w-12 h-12 rounded-xl bg-[var(--primary-shadow)] text-[var(--primary-color)] flex items-center justify-center flex-shrink-0 overflow-hidden">
                              <PieceThumbnail
                                imgUrl={imgUrl}
                                alt={g.title || ''}
                                role={g.role}
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--primary-color)] mb-0.5">{labelForRole(g.role, t, closetItem || g)}</div>
                              <div className="text-[13px] font-semibold text-[var(--text-color)] overflow-hidden text-ellipsis whitespace-nowrap">
                                {g.title || g.description || closetItem?.title || closetItem?.name || t('addItem.preflight.untitled', { defaultValue: 'Garment' })}
                              </div>
                            </div>
                            {isEditingOutfit ? (
                              <div className="flex items-center gap-1.5 flex-shrink-0">
                                <button
                                  type="button"
                                  data-testid={`piece-remove-btn-${idx}`}
                                  disabled={rawGarments.length <= 1}
                                  aria-label={t('stylist.removePieceAria', {
                                    name: g.title || g.description || closetItem?.title || closetItem?.name || t('addItem.preflight.untitled', { defaultValue: 'Garment' }),
                                    defaultValue: 'Remove item from outfit',
                                  })}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRemoveSingleDraftPiece(idx);
                                  }}
                                  className="min-w-[24px] min-h-[24px] w-6 h-6 rounded-full border border-destructive/40 bg-white text-destructive hover:bg-destructive hover:text-white flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                                <span
                                  data-testid={`piece-select-circle-${idx}`}
                                  aria-checked={isSelectedForSwap}
                                  role="checkbox"
                                  className={cn(
                                    "w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-colors",
                                    isSelectedForSwap
                                      ? "bg-[var(--primary-color)] border-[var(--primary-color)] text-white"
                                      : "bg-white border-[#6b655c]"
                                  )}
                                >
                                  {isSelectedForSwap && <Check className="w-3 h-3 stroke-[3]" />}
                                </span>
                              </div>
                            ) : (
                              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] flex-shrink-0 transition-all duration-180 group-hover:text-[var(--primary-color)] group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
                            )}
                          </div>
                        );
                      })}
                      {isEditingOutfit && (
                        <button
                          type="button"
                          data-testid="edit-add-item-card"
                          onClick={() => setAddItemModalOpen(true)}
                          className="bg-stone-50/70 rounded-[12px] p-3.5 flex items-center justify-center gap-2 cursor-pointer transition-all duration-180 border-2 border-dashed border-[var(--primary-color)]/40 text-[var(--primary-color)] hover:bg-[var(--primary-shadow)] hover:border-[var(--primary-color)] min-h-[78px]"
                        >
                          <Plus className="w-4 h-4" />
                          <span className="text-xs font-bold">
                            {t('stylist.addItemToOutfit', { defaultValue: 'Add Item' })}
                          </span>
                        </button>
                      )}
                    </div>
                  </TabsContent>
                  <TabsContent value="metrics" className="w-full">
                    <OutfitMetricsPanel
                      outfit={targetOutfit}
                      closetItems={closetItems}
                      detailMetrics={detailMetrics}
                      t={t}
                    />
                  </TabsContent>
                </Tabs>
              </div>
            </div>
          </div>
        </div>
        <ShareOutfitModal open={shareDetailModalOpen} onOpenChange={setShareDetailModalOpen} outfit={displayOutfit} />
        <OutfitAddItemModal
          open={addItemModalOpen}
          onOpenChange={setAddItemModalOpen}
          closetItems={closetItems}
          currentGarments={rawGarments}
          onAddItem={handleAddDraftPiece}
        />
        {detailDressingRoomOpen && targetOutfit && (
          <DressingRoom3D
            open={detailDressingRoomOpen}
            onOpenChange={setDetailDressingRoomOpen}
            outfit={targetOutfit}
            outfitItems={getOutfitPiecesMap(targetOutfit, closetItems)}
            measurements={user?.body_measurements || user?.measurements}
            sex={user?.gender || user?.sex || 'female'}
            skinColor={user?.skin_tone}
            hair={user?.hair}
            shapeParams={user?.avatar_shape_params || {}}
            weather={targetOutfit?.weather || null}
            occasion={targetOutfit?.occasion || targetOutfit?.prompt || 'daily'}
            location={targetOutfit?.usage?.location || null}
            closetItems={closetItems}
            onReplaceItem={handleReplaceDetailOutfitItem}
          />
        )}
      </div>
    );
  };

  return (
    <>
      {/* banner-start */}
      <PageHeroBanner image={ClosetBanner}>
        <div className="relative z-10 w-full">
          <div
            className="
              px-10 py-20
               max-[991px]:px-[15px] max-[991px]:py-[30px]
            max-[767px]:px-[15px] max-[767px]:py-[30px]
            max-[480px]:px-[15px] max-[480px]:py-[30px]
            "
          >
            <div className="max-w-[520px]">
              {/* Title */}
              <h1
                className="
                  m-0 mb-0
                  text-[40px] leading-[40px]
                  font-bold
                  tracking-normal
                  text-white
                  max-[767px]:text-[30px]
                max-[480px]:text-[20px]
                max-[480px]:leading-[30px]
                max-[480px]:mb-3
                "
              >
                {t('stylist.heroTitle', { defaultValue: 'Your Personal Stylist' })}
              </h1>
              {/* Description */}
              <p
                className="
                  my-5
                  max-w-[450px]
                  text-[14px]
                  leading-6
                  tracking-[0.5px]
                  text-white/60
                  max-[767px]:max-w-full
                  max-[767px]:mt-[15px]
                "
              >
                {t('stylist.heroDescription', { defaultValue: 'Get outfit recommendations, style advice, and ideas matched to your closet, occasion, and local weather.' })}
              </p>
            </div>
          </div>
        </div>
      </PageHeroBanner>
      <section className='px-[40px] py-[40px] bg-[var(--accent-beige)] max-[991px]:px-[15px] max-[991px]:py-[30px]
            max-[767px]:px-[15px] max-[767px]:py-[30px]
            max-[480px]:px-[15px] max-[480px]:py-[30px]'>
        {/* Interactive Guided Tour on the AI Outfit Builder */}
        <StylistGuidedTour />
        <div className='w-full'>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className={cn("h-full hidden lg:block lg:col-span-3", (sidebarCollapsed || activeTab !== 'chat') && "!hidden")}>
              <aside className={cn("hidden lg:flex h-full w-full bg-white rounded-[12px] border border-border shadow-sm hover:shadow-md overflow-hidden transition-all duration-300", (sidebarCollapsed || activeTab !== 'chat') && "!hidden")}
                data-testid="stylist-conversation-sidebar">
                <ConversationSidebar
                  sessions={sessions}
                  activeId={activeSessionId}
                  onSelect={handleSelectSession}
                  onNew={handleNewConversation}
                  onDelete={handleDeleteSession}
                  loading={sessionsLoading}
                />
              </aside>
            </div>
            <div className={cn("h-full min-w-0", (sidebarCollapsed || activeTab !== 'chat') ? "lg:col-span-12" : "lg:col-span-9")}>
              <main className="min-w-0 h-full flex flex-col overflow-hidden">
                <Tabs value={activeTab} onValueChange={setActiveTab} dir={i18n.dir()} className="w-full min-w-0 h-full flex flex-col overflow-hidden">
                  <div className="inline-flex items-center gap-1 p-[5px] bg-white rounded-full shadow-[0_8px_24px_rgba(20,30,25,0.06)] mb-4 w-fit max-[480px]:rounded-[12px]">
                    <TabsList className="flex items-center gap-1 bg-transparent p-0 h-auto flex-wrap max-[480px]:items-start">
                      <TabsTrigger value="chat" className="group inline-flex items-center gap-[7px] px-5 py-[11px] rounded-full text-[13px] font-bold text-[var(--text-color)] bg-transparent border-none shadow-none transition-all whitespace-nowrap hover:text-[var(--primary-color)] hover:bg-[var(--primary-shadow)] data-[state=active]:bg-[var(--primary-color)] data-[state=active]:text-white max-sm:flex-1 max-sm:justify-center max-sm:px-2.5 max-sm:py-2.5 max-sm:text-[11.5px]">
                        <MessageSquare className="h-[15px] w-[15px] text-[var(--primary-color)] shrink-0 transition-all group-data-[state=active]:text-white" />
                        {t('stylist.chatPanel')}
                      </TabsTrigger>
                      <TabsTrigger value="shuffle" className="group inline-flex items-center gap-[7px] px-5 py-[11px] rounded-full text-[13px] font-bold text-[var(--text-color)] bg-transparent border-none shadow-none transition-all whitespace-nowrap hover:text-[var(--primary-color)] hover:bg-[var(--primary-shadow)] data-[state=active]:bg-[var(--primary-color)] data-[state=active]:text-white max-sm:flex-1 max-sm:justify-center max-sm:px-2.5 max-sm:py-2.5 max-sm:text-[11.5px]">
                        <Shirt className="h-[15px] w-[15px] text-[var(--primary-color)] shrink-0 transition-all group-data-[state=active]:text-white" />
                        {t('stylist.outfitPlanner', { defaultValue: 'Outfit Planner' })}
                      </TabsTrigger>
                      <TabsTrigger value="match" className="group inline-flex items-center gap-[7px] px-5 py-[11px] rounded-full text-[13px] font-bold text-[var(--text-color)] bg-transparent border-none shadow-none transition-all whitespace-nowrap hover:text-[var(--primary-color)] hover:bg-[var(--primary-shadow)] data-[state=active]:bg-[var(--primary-color)] data-[state=active]:text-white max-sm:flex-1 max-sm:justify-center max-sm:px-2.5 max-sm:py-2.5 max-sm:text-[11.5px]">
                        <CalendarCheck2 className="h-[15px] w-[15px] text-[var(--primary-color)] shrink-0 transition-all group-data-[state=active]:text-white" />
                        {t('stylist.dailySuggestion')}
                      </TabsTrigger>
                    </TabsList>
                  </div>
                  <TabsContent value="chat">{chatColumn}</TabsContent>
                  <TabsContent ref={shuffleScrollRef} value="shuffle">
                    <DressMeShuffler
                      onSaveSuccess={handleSaveOutfitSuccess}
                      onDailyUpdateSuccess={(updatedProp, targetDateStr) => {
                        if (updatedProp) {
                          setUserDismissedDetail(false);
                          setSelectedOutfitForDetail(proposalToOutfit(updatedProp, targetDateStr || updatedProp.date));
                        }
                        setActiveTab('match');
                      }}
                      onSavedOutfitUpdateSuccess={(updatedOutfit) => {
                        if (updatedOutfit) {
                          upsert(updatedOutfit);
                          if (selectedSavedOutfit && selectedSavedOutfit.id === updatedOutfit.id) {
                            setSelectedSavedOutfit(updatedOutfit);
                          }
                          if (selectedOutfitForDetail && selectedOutfitForDetail.id === updatedOutfit.id) {
                            setSelectedOutfitForDetail(updatedOutfit);
                          }
                        }
                        handleSaveOutfitSuccess();
                      }}
                      onOpenCalendar={() => setCalendarModalOpen(true)}
                      onOutfitChange={setPlannerOutfit}
                    />
                    {hasPlannerGarments && (
                      <OutfitPlannerPane
                        plannerOutfit={plannerOutfit}
                        closetItems={closetItems}
                        user={user}
                        onReplaceItem={requestShufflerSlotReplacement}
                      />
                    )}
                    {!isActivelyEditingSavedOutfit && (
                    <section className='bg-white p-5 mt-5 shadow-sm border border-border rounded-[12px]'>
                      <div className="w-full">
                        {selectedSavedOutfit ? (
                          renderOutfitDetailPane(selectedSavedOutfit, () => setSelectedSavedOutfit(null))
                        ) : (
                          /* Outfit Thumbnail Grid View */
                          <>
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                              <div className="flex items-center gap-2">
                                <h2 className="text-[20px] font-bold text-[var(--dark-color)]">
                                  {t('stylist.savedOutfits', { defaultValue: 'Saved Outfits' })}
                                </h2>
                                {outfits.length > 0 && (
                                  <Badge variant="secondary" role="status" aria-live="polite" className="w-fit text-xs font-semibold px-2.5 py-0.5 rounded-full" dir="auto">
                                    {canvasSearchQuery
                                      ? t('stylist.calendar.resultsCount', {
                                          count: filteredCanvasOutfits.length,
                                          total: outfits.length,
                                          defaultValue: `Found ${filteredCanvasOutfits.length} of ${outfits.length} outfits`
                                        })
                                      : t('stylist.outfitsCount', {
                                          count: outfits.length,
                                          defaultValue: `${outfits.length} outfits`
                                        })}
                                  </Badge>
                                )}
                              </div>
                              {outfits.length > 0 && (
                                <PinchDensityControl
                                  density={canvasDensity}
                                  setDensity={setCanvasDensity}
                                  min={1}
                                  max={4}
                                  labels={{ 1: "1x", 2: "2x", 3: "3x", 4: "4x" }}
                                />
                              )}
                            </div>

                            {/* Vibe Search Bar (if outfits exist) */}
                            {outfits.length > 0 && (
                              <div className="mb-5 space-y-2.5">
                                <div className="relative flex items-center">
                                  <Search className="absolute start-3.5 h-4 w-4 text-muted-foreground pointer-events-none" />
                                  <Input
                                    type="text"
                                    value={canvasSearchQuery}
                                    onChange={(e) => setCanvasSearchQuery(e.target.value)}
                                    placeholder={t('stylist.calendar.searchPlaceholder', {
                                      defaultValue: 'Vibe search: "Summer barbecue", "Mall shopping", "Business meeting", "Black T-shirt", "Stone-washed jeans"...'
                                    })}
                                    className="ps-10 pe-10 h-10 rounded-xl bg-secondary/30 border-border text-xs sm:text-sm placeholder:text-muted-foreground/70 focus-visible:ring-1 focus-visible:ring-primary-brand"
                                    data-testid="outfit-canvas-search-input"
                                  />
                                  {canvasSearchQuery && (
                                    <button
                                      type="button"
                                      onClick={() => setCanvasSearchQuery('')}
                                      className="absolute end-3 p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                                      aria-label={t('stylist.calendar.clearSearch', { defaultValue: 'Clear search' })}
                                    >
                                      <X className="h-4 w-4" />
                                    </button>
                                  )}
                                </div>

                                {/* Quick Vibe Chips */}
                                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
                                  <span className="text-muted-foreground font-semibold shrink-0 flex items-center gap-1 me-1">
                                    <Sparkles className="h-3 w-3 text-primary-brand" />
                                    {t('stylist.calendar.quickVibes', { defaultValue: 'Vibes:' })}
                                  </span>
                                  {QUICK_VIBE_ITEMS.map((vibe) => {
                                    const localizedLabel = t(`stylist.calendar.vibes.${vibe.id}`, { defaultValue: vibe.query });
                                    const isSelected =
                                      canvasSearchQuery.toLowerCase() === vibe.query.toLowerCase() ||
                                      canvasSearchQuery.toLowerCase() === localizedLabel.toLowerCase();
                                    return (
                                      <button
                                        key={vibe.id}
                                        type="button"
                                        onClick={() => setCanvasSearchQuery((_prev) => isSelected ? '' : localizedLabel)}
                                        className={cn(
                                          "shrink-0 px-2.5 py-1 rounded-full border text-xs font-medium transition-colors cursor-pointer",
                                          isSelected
                                            ? "bg-primary-brand text-white border-primary-brand shadow-xs"
                                            : "bg-background border-border text-text-brand hover:border-primary-brand/50 hover:bg-secondary/50"
                                        )}
                                      >
                                        {localizedLabel}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {outfitsLoading ? (
                              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-4 w-full">
                                {[1, 2, 3, 4, 5].map((i) => (
                                  <div key={i} className="aspect-[4/5] rounded-xl border border-border animate-pulse bg-muted/40" />
                                ))}
                              </div>
                            ) : outfits.length === 0 ? (
                              <Card className="w-full rounded-[12px] border border-dashed border-border py-16 text-center">
                                <CardContent className="flex flex-col gap-4">
                                  <Sparkles className="h-12 w-12 text-primary-brand mx-auto" />
                                  <h2 className="text-xl font-extrabold text-[var(--dark-color)] mb-2">
                                    {t('common.noResults', { defaultValue: 'No outfits saved yet' })}
                                  </h2>
                                  <p className="text-sm text-[var(--muted-foreground)] max-w-sm mx-auto">
                                    {t('outfits.noSavedOutfitsDesc', {
                                      defaultValue: 'Get outfit ideas in the Stylist tab, pick your favorite, and save it to start logging what you wear.',
                                    })}
                                  </p>
                                </CardContent>
                              </Card>
                            ) : filteredCanvasOutfits.length === 0 ? (
                              <Card className="w-full rounded-[12px] border border-dashed border-border py-12 text-center">
                                <CardContent className="flex flex-col items-center gap-3">
                                  <Search className="h-10 w-10 text-muted-foreground/60" />
                                  <h3 className="text-base font-bold text-dark-brand">
                                    {t('stylist.calendar.noSearchMatches', { defaultValue: 'No outfits match this vibe' })}
                                  </h3>
                                  <p className="text-xs text-muted-foreground max-w-sm">
                                    {t('stylist.calendar.noSearchMatchesDesc', {
                                      query: canvasSearchQuery,
                                      defaultValue: `We couldn't find any saved outfits matching "${canvasSearchQuery}". Try another vibe, garment, or clear the search.`
                                    })}
                                  </p>
                                  <Button variant="outline" size="sm" onClick={() => setCanvasSearchQuery('')} className="rounded-xl mt-1">
                                    {t('stylist.calendar.clearSearch', { defaultValue: 'Clear search' })}
                                  </Button>
                                </CardContent>
                              </Card>
                            ) : (
                              <>
                              <div className={`grid transition-all duration-200 ${canvasGridClass}`} {...canvasPinchProps}>
                                <PinchFeedbackBadge
                                  activeDensity={canvasFeedback}
                                  labels={{
                                    1: t("closet.view1Col", { defaultValue: "1 Column (Large)" }),
                                    2: t("closet.view2Cols", { defaultValue: "2 Columns (Standard)" }),
                                    3: t("closet.view3Cols", { defaultValue: "3 Columns (Compact)" }),
                                    4: t("closet.view4Cols", { defaultValue: "4 Columns (Dense)" }),
                                  }}
                                />
                                {filteredCanvasOutfits.slice(0, visibleCanvasCount).map((o) => (
                                  <Card
                                    key={o.id}
                                    role="button"
                                    tabIndex={0}
                                    aria-label={o.name || t('stylist.savedOutfit', { defaultValue: 'Saved outfit' })}
                                    draggable="true"
                                    onDragStart={(e) => {
                                      e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'saved', id: o.id }));
                                    }}
                                    onClick={() => {
                                      setSelectedSavedOutfit(o);
                                      setIsEditingOutfit(false);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.target !== e.currentTarget) return;
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        e.currentTarget.click();
                                      }
                                    }}
                                    className="relative overflow-hidden rounded-[12px] bg-white border border-border shadow-sm hover:shadow-md transition-smooth cursor-pointer"
                                  >
                                    <div className="relative w-full aspect-[4/5] bg-stone-100 overflow-hidden shrink-0">
                                      <OutfitPiecePreview
                                        outfit={o}
                                        outfitItems={getOutfitPiecesMap(o, closetItems)}
                                        sex={user?.gender || user?.sex}
                                        skinColor={user?.skin_tone}
                                        measurements={user?.body_measurements || user?.measurements}
                                        hair={user?.hair}
                                        thumbnailMode={true}
                                        showAestheticNotice={false}
                                      />
                                    </div>
                                    <div className="p-2">
                                      <p className="text-xs text-center font-bold text-[#666] leading-[22px]">{getOutfitName(o.name)}</p>
                                    </div>
                                  </Card>
                                ))}
                              </div>
                              {visibleCanvasCount < filteredCanvasOutfits.length && (
                                <div ref={canvasSentinelRef} className="mt-4 flex justify-center">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setVisibleCanvasCount((prev) => Math.min(filteredCanvasOutfits.length, prev + 12))}
                                    className="rounded-full px-6"
                                  >
                                    {t('stylist.loadMoreOutfits', {
                                      count: filteredCanvasOutfits.length - visibleCanvasCount,
                                      defaultValue: `Load more outfits (${filteredCanvasOutfits.length - visibleCanvasCount} remaining)`,
                                    })}
                                  </Button>
                                </div>
                              )}
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </section>
                    )}
                  </TabsContent>
                  <TabsContent value="match">
                    {selectedOutfitForDetail ? (
                      renderOutfitDetailPane()
                    ) : (
                      <>
                        {/* 1. Schedule & Push Notifications Settings Summary */}
                        <Card className="border border-border rounded-[12px] shadow-editorial overflow-hidden bg-white w-full shrink-0 mb-6">
                          <CardContent className="p-4 md:p-5 flex items-center justify-between gap-4 flex-wrap">
                            <div className="flex items-center gap-3">
                              <div className="p-2.5 bg-primary-shadow text-primary-brand rounded-xl shrink-0">
                                <Bell className="h-5 w-5" />
                              </div>
                              <div className="text-start space-y-1">
                                <h3 className="text-[14px] font-semibold text-dark-brand">
                                  {t('profile.schedulerPushReminders', { defaultValue: 'Schedule & Push Reminders' })}
                                </h3>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-text-brand font-semibold">
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-secondary/10 border border-border">
                                    <span className={cn(
                                      "h-2 w-2 rounded-full",
                                      user?.scheduler_settings?.enabled ? "bg-primary-brand animate-pulse" : "bg-primary-shadow"
                                    )} />
                                    <span>
                                      {user?.scheduler_settings?.enabled
                                        ? t('common.enabled', { defaultValue: 'Enabled' })
                                        : t('common.unenabled', { defaultValue: 'Unenabled' })}
                                    </span>
                                  </span>
                                  {user?.scheduler_settings?.enabled && (
                                    <>
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-secondary/5 border border-border text-[11px]" dir="auto">
                                        {getFrequencyLabel(user?.scheduler_settings?.frequency, user?.scheduler_settings?.weekday, i18n.language, t)}
                                      </span>
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-secondary/5 border border-border text-[11px]" dir="ltr">
                                        {(() => {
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
                                        })()}
                                      </span>
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-secondary/5 border border-border text-[11px] capitalize" dir="auto">
                                        {getStyleLabel(user?.scheduler_settings?.style_option, user?.scheduler_settings?.custom_style, t)}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => navigate('/me?open=scheduler')}
                              className="rounded-xl flex items-center gap-1 shadow-sm"
                              data-testid="edit-scheduler-btn"
                            >
                              <Pencil className="!h-3 !w-3" />
                              <span>{t('common.edit', { defaultValue: 'Edit' })}</span>
                            </Button>
                          </CardContent>
                        </Card>
                        {/* 1.5 Today's / Tomorrow's Style Suggestion / Outfit Card */}
                        {(() => {
                          const todayDate = new Date();
                          const todayDateStr = formatLocalDate(todayDate);
                          const tomorrowDate = new Date(todayDate);
                          tomorrowDate.setDate(tomorrowDate.getDate() + 1);
                          const tomorrowDateStr = formatLocalDate(tomorrowDate);

                          const todayOutfit = (outfits || []).find(o => o.usage?.date === todayDateStr);
                          const tomorrowOutfit = (outfits || []).find(o => o.usage?.date === tomorrowDateStr);

                          const todayProposal = (proposals || []).find(p => p.date === todayDateStr) || (dailyProposal?.date === todayDateStr ? dailyProposal : null);
                          const tomorrowProposal = (proposals || []).find(p => p.date === tomorrowDateStr) || (dailyProposal?.date === tomorrowDateStr ? dailyProposal : null);

                          const isTomorrow = matchSelectedDay === 'tomorrow';
                          const targetDateStr = isTomorrow ? tomorrowDateStr : todayDateStr;
                          const targetDateObj = isTomorrow ? tomorrowDate : todayDate;
                          const currentOutfit = isTomorrow ? tomorrowOutfit : todayOutfit;
                          const currentProposal = isTomorrow ? tomorrowProposal : todayProposal;

                          const todayNotifRecs = (notifications || []).filter(n => {
                            try {
                              const p = n.payload || {};
                              if (p.target_date) return p.target_date === targetDateStr;
                              const nd = new Date(n.created_at);
                              const ndStr = `${nd.getFullYear()}-${String(nd.getMonth() + 1).padStart(2, '0')}-${String(nd.getDate()).padStart(2, '0')}`;
                              return ndStr === targetDateStr;
                            } catch {
                              return false;
                            }
                          }).flatMap(n => (n.payload?.proposals || n.payload?.outfit_recommendations || []));

                          const notifRec = todayNotifRecs[0];
                          const notifProposal = notifRec && Array.isArray(notifRec.items) && notifRec.items.length > 0
                            ? { ...notifRec, date: notifRec.date || targetDateStr }
                            : null;
                          const effectiveProposal = currentProposal || notifProposal;

                          const hasContent = currentOutfit || currentProposal || todayOutfit || tomorrowOutfit || todayProposal || tomorrowProposal || todayNotifRecs.length > 0;
                          if (!hasContent) return null;

                          return (
                            <Card className="border border-border rounded-[12px] shadow-editorial overflow-hidden bg-white w-full shrink-0 mb-6">
                              <CardContent className="p-4 md:p-5">
                                {/* Day Selection Tabs: Today vs Tomorrow */}
                                <div className="flex items-center gap-2 mb-3.5 border-b border-border pb-2.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setMatchSelectedDay('today');
                                      setUserDismissedDetail(false);
                                      if (todayOutfit) {
                                        setSelectedOutfitForDetail(todayOutfit);
                                      } else if (todayProposal && (todayProposal.items || []).length > 0) {
                                        setSelectedOutfitForDetail(proposalToOutfit(todayProposal, todayDateStr));
                                      } else {
                                        generateDailyProposalAction(false, 'daily', todayDateStr).then(p => {
                                          if (p && (p.items || []).length > 0) setSelectedOutfitForDetail(proposalToOutfit(p, todayDateStr));
                                        }).catch(() => { });
                                      }
                                    }}
                                    className={cn(
                                      "px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5",
                                      matchSelectedDay === 'today'
                                        ? "!bg-primary-brand text-white shadow-sm"
                                        : "bg-neutral-100 hover:bg-neutral-200 text-text-brand"
                                    )}
                                  >
                                    <span>{t('calendar.today', { defaultValue: t('common.today', { defaultValue: 'Today' }) })} ({todayDate.toLocaleDateString(i18n.language || 'en', { month: 'numeric', day: 'numeric' })})</span>
                                    {todayOutfit && <Badge className="h-4 px-1 text-[9px] bg-emerald-500 text-white border-none">✓</Badge>}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setMatchSelectedDay('tomorrow');
                                      setUserDismissedDetail(false);
                                      if (tomorrowOutfit) {
                                        setSelectedOutfitForDetail(tomorrowOutfit);
                                      } else if (tomorrowProposal && (tomorrowProposal.items || []).length > 0) {
                                        setSelectedOutfitForDetail(proposalToOutfit(tomorrowProposal, tomorrowDateStr));
                                      } else {
                                        generateDailyProposalAction(false, 'daily', tomorrowDateStr).then(p => {
                                          if (p && (p.items || []).length > 0) setSelectedOutfitForDetail(proposalToOutfit(p, tomorrowDateStr));
                                        }).catch(() => { });
                                      }
                                    }}
                                    className={cn(
                                      "px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5",
                                      matchSelectedDay === 'tomorrow'
                                        ? "!bg-primary-brand text-white shadow-sm"
                                        : "bg-neutral-100 hover:bg-neutral-200 text-text-brand"
                                    )}
                                  >
                                    <Sparkles className="h-3 w-3" />
                                    <span>{t('calendar.tomorrow', { defaultValue: t('home.tomorrow', { defaultValue: 'Tomorrow' }) })} ({tomorrowDate.toLocaleDateString(i18n.language || 'en', { month: 'numeric', day: 'numeric' })})</span>
                                    {tomorrowOutfit && <Badge className="h-4 px-1 text-[9px] bg-emerald-500 text-white border-none">✓</Badge>}
                                  </button>
                                </div>

                                <div className="flex items-center justify-between gap-4 flex-wrap pb-3">
                                  <div className="flex items-center gap-3 flex-wrap">
                                    <div className="p-2.5 bg-primary-shadow text-primary-brand rounded-full shrink-0">
                                      <Sparkles className="h-5 w-5" />
                                    </div>
                                    <div className="text-start">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <h3 className="text-[14px] font-bold text-dark-brand">
                                          {currentOutfit
                                            ? (isTomorrow
                                                ? t('calendar.tomorrowOutfit', { defaultValue: "Tomorrow's Scheduled Outfit" })
                                                : t('calendar.todayOutfit', { defaultValue: "Today's Scheduled Outfit" }))
                                            : (isTomorrow
                                                ? t('stylist.tomorrowSuggestionTitle', { defaultValue: "Tomorrow's Style Suggestion" })
                                                : t('stylist.todaySuggestionTitle', { defaultValue: "Today's Style Suggestion" }))}
                                        </h3>
                                        <Badge variant="outline" className="text-[10px] font-semibold text-primary-brand border-primary-brand bg-white">
                                          {targetDateObj.toLocaleDateString(i18n.language || 'en', { month: 'short', day: 'numeric', year: 'numeric' })}
                                        </Badge>
                                        {currentOutfit && (
                                          <Badge className="text-[10px] font-semibold bg-emerald-600 text-white border-none">
                                            {t('calendar.scheduled', { defaultValue: 'Scheduled' })}
                                          </Badge>
                                        )}
                                      </div>
                                        <p className="text-xs text-text-brand mt-0.5">
                                        {currentOutfit
                                          ? (currentOutfit.description || getOutfitName(currentOutfit.name))
                                          : (effectiveProposal?.outfit_name || effectiveProposal?.title
                                              ? `${effectiveProposal.outfit_name || effectiveProposal.title}${effectiveProposal.description && !effectiveProposal.description.includes('Curated based on your style profile') ? ` — ${effectiveProposal.description}` : ''}`
                                              : (isTomorrow
                                                  ? t('stylist.tomorrowSuggestionSubtitle', { defaultValue: 'Curated for tomorrow based on your style profile, forecasted weather, and calendar events.' })
                                                  : t('stylist.todaySuggestionSubtitle', { defaultValue: 'Curated based on your style profile, weather conditions, and closet harmony.' })))}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 flex-wrap">
                                    {currentOutfit ? (
                                      <Button
                                        size="sm"
                                        onClick={() => {
                                          setUserDismissedDetail(false);
                                          setSelectedOutfitForDetail(currentOutfit);
                                        }}
                                        className="rounded-xl flex items-center gap-1.5 shadow-sm text-xs !bg-primary-brand text-white"
                                      >
                                        <Shirt className="!h-3.5 !w-3.5" />
                                        <span>{t('stylist.viewOutfitDetails', { defaultValue: 'View Details' })}</span>
                                      </Button>
                                    ) : (
                                      <>
                                        {effectiveProposal && (
                                          <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => {
                                              setUserDismissedDetail(false);
                                              setSelectedOutfitForDetail(proposalToOutfit(effectiveProposal, targetDateStr));
                                            }}
                                            className="rounded-xl flex items-center gap-1.5 shadow-sm text-xs border-primary-brand text-primary-brand hover:bg-primary-shadow"
                                          >
                                            <Shirt className="!h-3.5 !w-3.5" />
                                            <span>{t('stylist.tryOnAvatar', { defaultValue: 'View Look' })}</span>
                                          </Button>
                                        )}
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          disabled={generatingDaily}
                                          onClick={async () => {
                                            setGeneratingDaily(true);
                                            try {
                                              const newProp = await generateDailyProposalAction(true, 'daily', targetDateStr);
                                              if (newProp) {
                                                setSelectedOutfitForDetail(proposalToOutfit(newProp, targetDateStr));
                                                toast.success(
                                                  isTomorrow
                                                    ? t('stylist.tomorrowSuggestionRefreshed', { defaultValue: 'Refreshed tomorrow’s suggestion!' })
                                                    : t('stylist.suggestionRefreshed', { defaultValue: 'Refreshed today’s suggestion!' })
                                                );
                                              }
                                            } catch (err) {
                                              const errMsg = err?.response?.data?.detail || err?.message || t('common.error', { defaultValue: 'Failed to refresh' });
                                              toast.error(errMsg);
                                            } finally {
                                              setGeneratingDaily(false);
                                            }
                                          }}
                                          className="rounded-xl flex items-center gap-1.5 shadow-sm text-xs"
                                        >
                                          <RefreshCw className={cn("!h-3.5 !w-3.5", generatingDaily && "animate-spin")} />
                                          <span>{t('stylist.refreshSuggestion', { defaultValue: 'New Look' })}</span>
                                        </Button>
                                        {effectiveProposal && (
                                          <Button
                                            size="sm"
                                            onClick={async () => {
                                              await handleWearDailyProposal(effectiveProposal);
                                            }}
                                            className="rounded-xl flex items-center gap-1.5 shadow-sm text-xs !bg-primary-brand text-white"
                                          >
                                            <CalendarPlus className="!h-3.5 !w-3.5" />
                                            <span>
                                              {isTomorrow
                                                ? t('stylist.wearTomorrow', { defaultValue: 'Wear Tomorrow' })
                                                : t('stylist.wearToday', { defaultValue: 'Wear Today' })}
                                            </span>
                                          </Button>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </div>
                                {/* Garments Preview row */}
                                {(() => {
                                  const itemsToRender = currentOutfit?.garments || effectiveProposal?.items || [];
                                  if (itemsToRender.length === 0) return null;
                                  return (
                                    <div className="flex gap-2 overflow-x-auto flex-nowrap pb-3">
                                      {itemsToRender.map((g, idx) => {
                                        const cid = g.closet_item_id || g.id;
                                        const cItem = (closetItems || []).find(it => it && (it.id === cid || it._id === cid));
                                        const img = resolveMediaUrl(bestImageUrl(cItem) || g.image_url || g.clean_image_url || cItem?.image_url);
                                        return (
                                          <div
                                            key={idx}
                                            onClick={() => {
                                              setUserDismissedDetail(false);
                                              if (currentOutfit) {
                                                setSelectedOutfitForDetail(currentOutfit);
                                              } else if (effectiveProposal) {
                                                setSelectedOutfitForDetail(proposalToOutfit(effectiveProposal, targetDateStr));
                                              }
                                            }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                                            className="flex items-center gap-2 p-2 rounded-[12px] border border-border hover:border-primary-brand hover:bg-primary-shadow cursor-pointer transition-colors"
                                          >
                                            <div className="w-10 h-10 rounded-full bg-accent-beige overflow-hidden shrink-0 border border-border flex items-center justify-center">
                                              {img ? (
                                                <img src={img} alt={g.name || g.title || ''} className="w-full h-full object-contain p-0.5" />
                                              ) : (
                                                <Shirt className="h-4 w-4 text-text-brand opacity-40" />
                                              )}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                              <h4 className="text-[12px] font-bold text-dark-brand truncate">{labelForRole(g.role, t, cItem || g)}</h4>
                                              <p className="text-[10px] text-text-brand font-semibold truncate">
                                                {g.name || g.title || cItem?.title || cItem?.name || t('common.garment', { defaultValue: 'Garment' })}
                                              </p>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  );
                                })()}
                              </CardContent>
                            </Card>
                          );
                        })()}
                        {/* 2. Scheduled Outfits Monthly Calendar Grid */}
                        <Card className="border border-border rounded-[12px] shadow-editorial overflow-hidden bg-white w-full flex flex-col min-h-[480px] h-auto shrink-0">
                          <CardContent className="p-4 md:p-5 flex flex-col">
                            {/* Calendar Month Header */}
                            <div className="flex items-center justify-center mb-4">
                              <div className="flex items-center gap-2">
                                <Button
                                  size="xs"
                                  variant="outline"
                                  className="rounded-lg h-7 text-xs font-semibold px-2.5"
                                  onClick={() => setCurrentCalendarMonth(new Date())}
                                >
                                  {t('calendar.todayBtn', { defaultValue: 'Today' })}
                                </Button>
                                <div className="flex items-center border border-border rounded-lg overflow-hidden h-7">
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 rounded-none border-r border-border"
                                    onClick={() => setCurrentCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))}
                                    aria-label={t('calendar.prevMonthAria', { defaultValue: 'Previous month' })}
                                  >
                                    <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                                  </Button>
                                  <span className="px-3 text-xs font-semibold font-display min-w-[110px] text-center select-none">
                                    {currentCalendarMonth.toLocaleString(i18n.language || 'en', { month: 'long', year: 'numeric' })}
                                  </span>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 rounded-none border-l border-border"
                                    onClick={() => setCurrentCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))}
                                    aria-label={t('calendar.nextMonthAria', { defaultValue: 'Next month' })}
                                  >
                                    <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
                                  </Button>
                                </div>
                              </div>
                            </div>

                            {/* Calendar Weekday Headers */}
                            <div className="grid grid-cols-7 gap-1.5 text-center mb-1">
                              {Array.from({ length: 7 }).map((_, idx) => (
                                <div key={idx} className="text-[10px] font-bold uppercase text-text-brand py-1">
                                  {getWeekdayShortName(idx, i18n.language)}
                                </div>
                              ))}
                            </div>

                            {/* Calendar Grid Cells */}
                            <div className="grid grid-cols-7 gap-1.5 flex-1 min-h-0">
                              {getDaysInMonth(currentCalendarMonth).map(({ date, isCurrentMonth }, idx) => {
                                const dayStr = formatLocalDate(date);
                                const todayStr = formatLocalDate(new Date());
                                const isToday = dayStr === todayStr;
                                const dayOutfit = outfits.find(o => o.usage?.date === dayStr);

                                return (
                                  <div
                                    key={idx}
                                    aria-label={dayStr}
                                    onClick={() => {
                                      if (dayOutfit) {
                                        setSelectedOutfitForDetail(dayOutfit);
                                        setIsEditingOutfit(false);
                                      } else {
                                        setSchedulingDate(dayStr);
                                      }
                                    }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                                    className={cn(
                                      "relative rounded-[12px] border p-1 flex flex-col justify-between transition-all duration-200 select-none cursor-pointer group bg-card min-h-[60px] sm:min-h-[90px] hover:border-border-accent-beige hover:shadow-sm",
                                      isCurrentMonth ? "border-accent-beige" : "border-border opacity-40 bg-muted/5",
                                      isToday && "border-primary-brand ring-1 ring-primary-brand bg-primary-shadow"
                                    )}
                                  >
                                    {/* Day Number & Multi-day Repeat Indicator */}
                                    <div className="flex items-center justify-between w-full">
                                      <span className={cn(
                                        "text-[10px] sm:text-xs font-bold self-start px-0.5 rounded-full min-w-[18px] h-[18px] flex items-center justify-center",
                                        isToday ? "bg-primary-brand text-white" : "text-dark-brand"
                                      )}>
                                        {date.getDate()}
                                      </span>
                                      {dayOutfit?.is_carryover && (
                                        <span
                                          className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-primary-shadow text-primary-brand"
                                          title={t('calendar.multiDayCarryover', { defaultValue: 'Repeated from scheduled outfit' })}
                                          aria-label={t('calendar.multiDayCarryover', { defaultValue: 'Repeated from scheduled outfit' })}
                                          data-testid={`calendar-carryover-badge-${dayStr}`}
                                        >
                                          <Repeat2 className="h-2.5 w-2.5" />
                                        </span>
                                      )}
                                    </div>

                                    {/* Outfit Thumbnail */}
                                    <div className="w-full flex-grow aspect-[4/5] rounded-[12px] overflow-hidden relative flex items-center justify-center bg-accent-beige">
                                      {dayOutfit ? (
                                        <div className="absolute inset-0 scale-[0.95]">
                                          <OutfitPiecePreview
                                            outfit={dayOutfit}
                                            outfitItems={getOutfitPiecesMap(dayOutfit, closetItems)}
                                            sex={user?.gender || user?.sex || 'female'}
                                            skinColor={user?.skin_tone}
                                            measurements={user?.body_measurements || user?.measurements}
                                            hair={user?.hair}
                                          />
                                        </div>
                                      ) : (
                                        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                          <Plus className="h-3.5 w-3.5 text-primary-brand" />
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </CardContent>
                        </Card>
                      </>
                    )}
                  </TabsContent>
                </Tabs>
              </main>
            </div>
          </div>
          {/* Mobile drawer — conversations */}
          <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
            <SheetContent side="left" className="p-0 w-[320px] sm:w-[360px]">
              <SheetHeader className="sr-only">
                <SheetTitle>{t('stylist.conversations')}</SheetTitle>
              </SheetHeader>
              <ConversationSidebar
                sessions={sessions}
                activeId={activeSessionId}
                onSelect={handleSelectSession}
                onNew={handleNewConversation}
                onDelete={handleDeleteSession}
                loading={sessionsLoading}
              />
            </SheetContent>
          </Sheet>
          {/* Phase S3: item preview floater — opens on thumbnail click in
                  any outfit recommendation. Renders via portal so it overlays
                  the chat without dimming it. */}
          <ItemFloater
            itemId={floaterItemId}
            onClose={() => setFloaterItemId(null)}
          />
          {/* Plan Event Outfit Modal */}
          <Dialog open={eventModalOpen} onOpenChange={setEventModalOpen}>
            <DialogContent data-testid="stylist-event-dialog">
              <DialogTitle>{t('stylist.planEventOutfitTitle', { defaultValue: 'Plan Event Outfit' })}</DialogTitle>
              <form onSubmit={handleTriggerEvent} data-testid="stylist-event-form">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                  <div className="md:col-span-12">
                    <div>
                      <Label htmlFor="event-name">{t('stylist.eventName', { defaultValue: 'Event Name' })}</Label>
                      <Input
                        id="event-name"
                        value={eventForm.event_name}
                        onChange={(e) => setEventForm(prev => ({ ...prev, event_name: e.target.value }))}
                        placeholder={t('stylist.eventNamePlaceholder', { defaultValue: 'e.g. Birthday Party, Dinner' })}
                        data-testid="event-name-input"
                      />
                    </div>
                  </div>
                  <div className="md:col-span-12">
                    <div>
                      <Label htmlFor="location">{t('stylist.location', { defaultValue: 'Location' })}</Label>
                      <Input
                        id="location"
                        value={eventForm.location}
                        onChange={(e) => setEventForm(prev => ({ ...prev, location: e.target.value }))}
                        placeholder={t('stylist.locationPlaceholder', { defaultValue: 'e.g. Rooftop Restaurant' })}
                        data-testid="event-location-input"
                      />
                    </div>
                  </div>
                  <div className="md:col-span-6">
                    <div>
                      <Label htmlFor="date">{t('common.date', { defaultValue: 'Date' })}</Label>
                      <Input
                        id="date"
                        type="date"
                        value={eventForm.date}
                        onChange={(e) => setEventForm(prev => ({ ...prev, date: e.target.value }))}
                        data-testid="event-date-input" />
                    </div>
                  </div>
                  <div className="md:col-span-6">
                    <div>
                      <Label htmlFor="time">{t('common.time', { defaultValue: 'Time' })}</Label>
                      <Input
                        id="time"
                        type="time"
                        value={eventForm.time}
                        onChange={(e) => setEventForm(prev => ({ ...prev, time: e.target.value }))}
                        data-testid="event-time-input" />
                    </div>
                  </div>
                  <div className="md:col-span-12">
                    <div>
                      <Label htmlFor="prompt">{t('stylist.dressCodeDemands', { defaultValue: 'Dress Code / Demands' })}</Label>
                      <Textarea
                        id="prompt"
                        value={eventForm.prompt}
                        onChange={(e) => setEventForm(prev => ({ ...prev, prompt: e.target.value }))}
                        placeholder={t('stylist.promptPlaceholder', { defaultValue: 'Describe what you need e.g. informal outdoor setting, casual chic' })}
                        rows={3}
                        required
                        data-testid="event-prompt-input" />
                    </div>
                  </div>
                  <div className="md:col-span-12 text-end">
                    {/* <Button type="button" variant="outline" onClick={() => setEventModalOpen(false)} className="">
                      {t('common.cancel', { defaultValue: 'Cancel' })}
                    </Button> */}
                    <Button type="submit" disabled={busy} data-testid="event-submit-btn">
                      {t('stylist.getSuggestions', { defaultValue: 'Get Suggestions' })}
                    </Button>
                  </div>
                </div>
              </form>
            </DialogContent>
          </Dialog>
          {/* Google Calendar Modal */}
          <Dialog open={calendarModalOpen} onOpenChange={setCalendarModalOpen}>
            <DialogContent className="!max-w-4xl rounded-[12px]" data-testid="stylist-calendar-dialog">
              <div className="flex items-center gap-2">
                <CalIcon className="h-5 w-5 text-primary-brand" />
                <DialogTitle>{t('calendar.title', { defaultValue: 'Google Calendar' })}</DialogTitle>
              </div>
              <div className="flex items-center gap-2 pe-6">
                <Button size="xs" variant="outline" className="rounded-lg h-8 text-xs font-semibold px-3" onClick={handleJumpToToday}>
                  {t('calendar.todayBtn', { defaultValue: 'Today' })}
                </Button>
                <div className="flex items-center border border-border rounded-lg overflow-hidden h-10">
                  <Button size="icon" variant="ghost" className="h-full w-11 min-w-[44px] rounded-none border-r border-border" onClick={handlePrevDay} aria-label={t('calendar.prevDayAria', { defaultValue: 'Previous day' })}>
                    <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
                  </Button>
                  <Button size="icon" variant="ghost" className="h-full w-11 min-w-[44px] rounded-none" onClick={handleNextDay} aria-label={t('calendar.nextDayAria', { defaultValue: 'Next day' })}>
                    <ChevronRight className="h-4 w-4 rtl:rotate-180" />
                  </Button>
                </div>
              </div>
              {/* Main 7-day row */}
              <div className="flex sm:grid sm:grid-cols-7 gap-3 overflow-x-auto pb-4 pt-2 scrollbar-thin">
                {Array.from({ length: 7 }).map((_, idx) => {
                  const day = new Date(calendarStartDate);
                  day.setDate(day.getDate() + idx);
                  const dayStr = formatLocalDate(day);

                  const today = new Date();
                  const isToday = formatLocalDate(today) === dayStr;
                  const dayOutfit = outfits.find(o => o.usage?.date === dayStr);

                  return (
                    <div
                      key={dayStr}
                      ref={isToday ? todayRef : null}
                      onClick={() => setSchedulingDate(dayStr)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                      className={cn(
                        "flex-1 min-w-[130px] sm:min-w-0 rounded-[12px] border p-3 flex flex-col items-center justify-between text-center transition-all duration-300 bg-white select-none cursor-pointer hover:border-primary-brand hover:shadow-sm",
                        isToday ? "border-primary-brand shadow-sm" : "border-border"
                      )}
                    >
                      <div className="space-y-0.5">
                        <div className={cn("text-[10px] uppercase", isToday ? "text-primary-brand font-bold" : "text-text-brand")}>
                          {isToday ? t('calendar.todayLabel', { defaultValue: 'TODAY' }) : formatWeekday(day, t)}
                        </div>
                        <div className="text-xs font-semibold font-display">
                          {formatMonthDay(day, t)}
                        </div>
                      </div>

                      <div className="w-full aspect-[4/5] mt-3 rounded-[12px] overflow-hidden relative group/slot flex items-center justify-center bg-accent-beige border border-dashed border-border">
                        {dayOutfit ? (
                          <>
                            <div className="absolute inset-0 scale-[0.9]">
                              <OutfitPiecePreview
                                outfit={dayOutfit}
                                outfitItems={getOutfitPiecesMap(dayOutfit, closetItems)}
                                sex={user?.gender || user?.sex || 'female'}
                                skinColor={user?.skin_tone}
                                measurements={user?.body_measurements || user?.measurements}
                                hair={user?.hair}
                              />
                            </div>
                            <div className="absolute inset-0 bg-background/90 opacity-0 hover:opacity-100 transition-opacity flex flex-col items-center justify-center p-2 text-center">
                              <div className="text-[10px] font-semibold truncate w-full px-1 mb-1">{dayOutfit.name}</div>
                              <div className="text-[9px] text-primary-brand font-medium">{t('calendar.manage', { defaultValue: 'Manage' })}</div>
                            </div>
                          </>
                        ) : (
                          <div className="text-[9px] text-primary-brand p-2 flex flex-col items-center justify-center gap-1.5">
                            <Plus className="h-4 w-4 opacity-50" />
                            <span>{t('calendar.schedule', { defaultValue: 'Schedule' })}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </DialogContent>
          </Dialog>
          {/* Outfit Selector Dialog */}
          <Dialog open={schedulingDate !== null} onOpenChange={(open) => { if (!open) setSchedulingDate(null); }}>
            <DialogContent className="!max-w-3xl max-h-[90vh] overflow-y-auto" data-testid="stylist-schedule-dialog">
              <DialogTitle>
                {t('calendar.scheduleTitle', { defaultValue: 'Schedule Outfit' })}
              </DialogTitle>
              <div className="text-[14px] font-semibold text-text-brand">
                {schedulingDate && formatMonthDay(new Date(schedulingDate), t)}
              </div>
              {/* If there's an outfit scheduled for the active date, show a quick removal card */}
              {schedulingDate && (() => {
                const dayOutfit = outfits.find(o => o.usage?.date === schedulingDate);
                if (!dayOutfit) return null;
                return (
                  <div className="flex flex-col gap-3 p-3 bg-rose-500/5 border border-rose-500/10 rounded-xl mb-4">
                    {dayOutfit.is_fallback && (
                      <div className="text-[11px] font-semibold text-rose-700 leading-normal text-start pb-2 border-b border-rose-500/10">
                        {t('outfits.notification.quotaBody', { defaultValue: 'AI service quota limit reached. A fallback suggestion from your closet rotation has been scheduled for tomorrow:' })}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-12 h-12 bg-secondary/10 rounded-full overflow-hidden border border-border shrink-0">
                          <OutfitPiecePreview
                            outfit={dayOutfit}
                            outfitItems={getOutfitPiecesMap(dayOutfit, closetItems)}
                            sex={user?.gender || user?.sex || 'female'}
                            skinColor={user?.skin_tone}
                            measurements={user?.body_measurements || user?.measurements}
                            hair={user?.hair}
                          />
                        </div>
                        <div className="min-w-0 text-start">
                          <div className="text-[10px] uppercase tracking-wide text-rose-600 font-semibold">{t('calendar.scheduled', { defaultValue: 'Scheduled' })}</div>
                          <div className="font-semibold text-xs text-text-brand truncate">{dayOutfit.name}</div>
                        </div>
                      </div>
                      <Button
                        size="xs"
                        variant="destructive"
                        onClick={() => handleUnscheduleOutfit(dayOutfit.id)}
                        className="rounded-lg text-[10px] font-semibold h-7 px-2.5 flex items-center gap-1 shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                        {t('calendar.unschedule', { defaultValue: 'Remove' })}
                      </Button>
                    </div>
                  </div>
                );
              })()}

              {/* AI Daily Suggestions */}
              {dailyRecommendations.length > 0 && (
                <div className="space-y-3 mb-3">
                  <h4 className="text-xs font-semibold text-primary-brand flex items-center gap-1.5 uppercase">
                    <Sparkles className="h-3.5 w-3.5 text-primary-brand" />
                    {t('calendar.dailyAISuggestions', { defaultValue: 'AI Daily Suggestions' })}
                  </h4>
                  <div className="grid grid-cols-3 gap-3">
                    {dailyRecommendations.map((rec, idx) => (
                      <div
                        key={`daily-rec-${idx}`}
                        onClick={async () => {
                          const saved = await handleSaveOutfitToDate(rec.notifId, rec.recIndex, schedulingDate, rec);
                          if (saved) {
                            setSelectedOutfitForDetail(saved);
                            setIsEditingOutfit(false);
                          }
                          setSchedulingDate(null);
                        }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                        className="flex flex-col items-center rounded-[12px] border border-border hover:border-primary-brand cursor-pointer text-center group transition-all relative overflow-hidden"
                      >
                        <div className="w-full aspect-[4/5] bg-accent-beige overflow-hidden relative shrink-0">
                          <OutfitPiecePreview
                            outfitItems={getRecommendationPiecesMap(rec, closetItems)}
                            sex={user?.gender || user?.sex || 'female'}
                            skinColor={user?.skin_tone}
                            measurements={user?.body_measurements || user?.measurements}
                            hair={user?.hair}
                          />
                        </div>
                        <div className="p-2 text-[12px] font-semibold truncate text-text-brand w-full">
                          {rec.name}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {/* List of saved outfits */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold text-text-brand">
                  {t('calendar.selectSavedOutfit', { defaultValue: 'Select Saved Outfit' })}
                </h4>
                {outfitsLoading ? (
                  <div className="grid grid-cols-3 gap-3">
                    {[1, 2, 3, 4].map(i => (
                      <div key={i} className="aspect-[4/5] animate-pulse bg-muted/40 border border-border" />
                    ))}
                  </div>
                ) : outfits.length === 0 ? (
                  <div className="text-center py-6 text-xs text-text-brand border border-dashed border-border rounded-xl">
                    {t('outfits.noSavedOutfitsDesc', { defaultValue: 'No outfits saved yet' })}
                  </div>
                ) : (
                  <div className="h-[50vh] overflow-y-auto pe-1 mb-[40px] scrollbar-thin">
                    <div className="grid grid-cols-3 gap-3">
                      {outfits.map((o) => {
                        const isAlreadyScheduled = o.usage?.date === schedulingDate;
                        return (
                          <div
                            key={o.id}
                            onClick={() => {
                              if (!isAlreadyScheduled) {
                                handleAssignOutfitToDate(o.id, schedulingDate);
                              }
                            }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                            className={cn(
                              "flex flex-col items-center rounded-[12px] border border-border hover:border-primary-brand cursor-pointer text-center group transition-all relative overflow-hidden",
                              isAlreadyScheduled ? "border-primary-brand bg-primary-shadow cursor-default hover:border-primary-brand hover:bg-primary-shadow" : "border-border"
                            )}
                          >
                            <div className="w-full aspect-[4/5] bg-accent-beige overflow-hidden relative shrink-0">
                              <OutfitPiecePreview
                                outfit={o}
                                outfitItems={getOutfitPiecesMap(o, closetItems)}
                                sex={user?.gender || user?.sex || 'female'}
                                skinColor={user?.skin_tone}
                                measurements={user?.body_measurements || user?.measurements}
                                hair={user?.hair}
                              />
                              {isAlreadyScheduled && (
                                <div className="absolute inset-0 bg-background/60 flex items-center justify-center">
                                  <Badge className="rounded-full bg-primary-brand text-white border-0 scale-90">
                                    {t('calendar.scheduled', { defaultValue: 'Selected' })}
                                  </Badge>
                                </div>
                              )}
                            </div>
                            <div className="p-2 text-[12px] font-semibold truncate text-text-brand w-full">
                              {getOutfitName(o.name)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>
          <Dialog open={keyErrorOpen} onOpenChange={setKeyErrorOpen}>
            <DialogContent>
              <div className="mx-auto w-12 h-12 rounded-full bg-rose-500/10 text-rose-500 flex items-center justify-center mb-2">
                <Key className="h-6 w-6" />
              </div>
              <DialogTitle>{t('stylist.keyRequiredTitle', { defaultValue: 'Stylist Unavailable' })}</DialogTitle>
              <DialogDescription>{t('stylist.keyRequiredDesc', { defaultValue: 'Please check your plan or credit balance in Profile settings to continue using Stylist.' })}</DialogDescription>
              <div className="flex flex-col gap-2 pt-2">
                <Button
                  className="rounded-xl text-xs h-9 font-semibold w-full"
                  onClick={() => {
                    setKeyErrorOpen(false);
                    navigate('/profile?open=ai-config', { state: { scrollTo: 'ai-configuration-section' } });
                  }}
                >
                  {t('stylist.goToSettings', { defaultValue: 'Configure in Settings' })}
                </Button>
                <Button
                  variant="outline"
                  className="rounded-xl text-xs h-9 font-semibold w-full text-text-brand"
                  onClick={() => setKeyErrorOpen(false)}
                >
                  {t('common.cancel', { defaultValue: 'Cancel' })}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </section>
    </>
  );
}
