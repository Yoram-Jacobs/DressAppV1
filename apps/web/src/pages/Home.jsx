import { useEffect, useMemo, useState, useRef, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import {
  Sparkles,
  ArrowRight,
  RefreshCw,
  Loader2,
  ExternalLink,
  Crown,
  Footprints,
  Leaf,
  Users,
  Recycle,
  Newspaper,
  Plus,
  Zap,
} from "lucide-react";
import {
  Ruler, Link2, MousePointerClick, Store, Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/auth";
import { useTierLimits } from "@/hooks/useTierLimits";
import { useClosetStore } from "@/lib/useClosetStore";
import { useDailySuggestionsStore, prewarmDailySuggestions } from "@/lib/dailySuggestionsStore";
import { useLocation as useAppLocation } from "@/lib/location";
import { useTrendScoutStore, prewarmTrendScout } from "@/lib/trendScoutStore";
import { api } from "@/lib/api";
import { bestImageUrl, resolveMediaUrl } from "@/lib/itemImage";
import { AdTicker } from "@/components/AdTicker";
import MigrationStepShowcase from "@/components//MigrationStepShowcase";
import OnboardingMigrationModal from "@/components/OnboardingMigrationModal";
import { toast } from "sonner";
import { Swiper, SwiperSlide } from "swiper/react";
import { Navigation, Autoplay, EffectFade } from "swiper/modules";
import "swiper/css";
import "swiper/css/navigation";
import "swiper/css/effect-fade";
import { labelForCategory, labelForColor, labelForSeason, labelForSubCategory } from "@/lib/taxonomy";
import slide1 from "../assets/img/slide1.webp";
import slide2 from "../assets/img/slide2.webp";
import slide3 from "../assets/img/slide3.webp";
import cloudyImg from "../assets/img/cloudy.png";
import Calender from "../assets/img/calendar.png";
import Capture from "../assets/img/capture.png";
import Analysis from "../assets/img/analytics.png";
import Closet from "../assets/img/closet.png";
import Effect from "../assets/img/effect.png";
import closet1 from "../assets/img/closet1.jpg";
import closet2 from "../assets/img/closet2.jpg";
import closet3 from "../assets/img/closet3.jpg";
import stylistNavyBlazer from "../assets/img/stylist-navy-blazer.jpg";
import stylistWhiteShirt from "../assets/img/stylist-white-shirt.jpg";
import stylistCharcoalTrousers from "../assets/img/stylist-charcoal-trousers.jpg";
import stylistOxfordShoes from "../assets/img/stylist-oxford-shoes.jpg";
import stepOpenImg from "../assets/img/connect.png";
import stepConnectImg from "../assets/img/guide.png";
import stepMatchBaseImg from "../assets/img/given.png";
import stepInstallImg from "../assets/img/start.png";
import AvatarViewer from "@/components/AvatarViewer2D";
import added1 from "../assets/img/added1.jpg";
import added2 from "../assets/img/added2.jpg";
import added3 from "../assets/img/added3.jpg";
import added4 from "../assets/img/added4.jpg";
import market1 from "../assets/img/market1.jpg";
import market2 from "../assets/img/market2.jpg";
import market3 from "../assets/img/market3.jpg";
import market4 from "../assets/img/market4.jpg";
// Fallback cards used only if the Trend-Scout endpoint fails or returns empty.
// Shape mirrors the real API (``label``, ``headline``, ``summary``) so the
// renderer below can read ONE consistent set of fields. The actual strings
// live in ``home.fallbackTrends.fbN`` in every locale JSON — see
// ``buildFallbackTrends(t)`` in the component below.
const FALLBACK_TREND_KEYS = ["fb1", "fb2", "fb3"];

const FALLBACK_TREND_BUCKETS = {
  fb1: "ss26-runway",
  fb2: "street",
  fb3: "sustainability",
};

const normalizeClosetCategory = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");

const hasAvatarCutout = (item) =>
  !!(
    item &&
    (item.reconstructed_image_url ||
      item.reconstruct_image_url ||
      item.clean_image_url ||
      item.cutout_url ||
      item.segmented_image_url)
  );

const pickClosetItemForRole = (items, categories) => {
  const wanted = new Set(categories.map(normalizeClosetCategory));
  const matches = (items || []).filter((item) =>
    wanted.has(normalizeClosetCategory(item?.category))
  );
  if (!matches.length) return null;
  return matches.find(hasAvatarCutout) || matches[0];
};

const toAvatarOutfitPiece = (item) => {
  if (!item) return null;
  return {
    id: item.id,
    closet_item_id: item.id,
    category: item.category,
    name: item.title || item.name,
    title: item.title || item.name,
    image_url: bestImageUrl(item) || item.image_url,
    clean_image_url: item.clean_image_url,
    cutout_url: item.cutout_url,
    segmented_image_url: item.segmented_image_url,
    reconstructed_image_url: item.reconstructed_image_url || item.reconstruct_image_url,
    original_image_url: item.original_image_url,
    thumbnail_data_url: item.thumbnail_data_url,
    image_variants: item.image_variants,
  };
};

const translateSeasonList = (value, t) => {
  if (!value) return "";
  return String(value)
    .split(/[,/|]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((code) => labelForSeason(code, t))
    .filter(Boolean)
    .join(", ");
};

const STYLIST_PREVIEW_RECOMMENDATIONS = [
  {
    id: "blazer",
    image: stylistNavyBlazer,
    categoryKey: "home.stylistPreview.recs.blazer.category",
    categoryDefault: "Outerwear",
    titleKey: "home.stylistPreview.recs.blazer.title",
    titleDefault: "Navy Tech Blazer (Waterproof)",
    descriptionKey: "home.stylistPreview.recs.blazer.description",
    descriptionDefault: "Matches formal meetings, repels light drizzle.",
  },
  {
    id: "shirt",
    image: stylistWhiteShirt,
    categoryKey: "home.stylistPreview.recs.shirt.category",
    categoryDefault: "Top Layer",
    titleKey: "home.stylistPreview.recs.shirt.title",
    titleDefault: "Organic Cotton White Dress Shirt",
    descriptionKey: "home.stylistPreview.recs.shirt.description",
    descriptionDefault: "Crisp, clean, professional base styling.",
  },
  {
    id: "trousers",
    image: stylistCharcoalTrousers,
    categoryKey: "home.stylistPreview.recs.trousers.category",
    categoryDefault: "Bottom Layer",
    titleKey: "home.stylistPreview.recs.trousers.title",
    titleDefault: "Charcoal Tailored Trousers",
    descriptionKey: "home.stylistPreview.recs.trousers.description",
    descriptionDefault: "Sharp tapered fit, pairs cleanly with the blazer.",
  },
  {
    id: "shoes",
    image: stylistOxfordShoes,
    categoryKey: "home.stylistPreview.recs.shoes.category",
    categoryDefault: "Shoes",
    titleKey: "home.stylistPreview.recs.shoes.title",
    titleDefault: "Black Leather Oxford Shoes",
    descriptionKey: "home.stylistPreview.recs.shoes.description",
    descriptionDefault: "Polished finish, business-meeting appropriate.",
  },
];

const CLOSET_GARMENTS = [
  {
    id: "blazer",
    image: closet1,
    altKey: "home.closet.garments.blazer.alt",
    altDefault: "Navy blazer",
    categoryKey: "home.closet.garments.blazer.category",
    categoryDefault: "Outerwear",
    nameKey: "home.closet.garments.blazer.name",
    nameDefault: "Navy Tech Blazer",
    metaKey: "home.closet.garments.blazer.meta",
    metaDefault: "No. 014 — Waterproof",
  },
  {
    id: "sweater",
    image: closet2,
    altKey: "home.closet.garments.sweater.alt",
    altDefault: "Grey knit sweater",
    categoryKey: "home.closet.garments.sweater.category",
    categoryDefault: "Knitwear",
    nameKey: "home.closet.garments.sweater.name",
    nameDefault: "Merino Crewneck",
    metaKey: "home.closet.garments.sweater.meta",
    metaDefault: "No. 027 — Ash Grey",
  },
  {
    id: "shirt",
    image: closet3,
    altKey: "home.closet.garments.shirt.alt",
    altDefault: "White dress shirt",
    categoryKey: "home.closet.garments.shirt.category",
    categoryDefault: "Top Layer",
    nameKey: "home.closet.garments.shirt.name",
    nameDefault: "Cotton Dress Shirt",
    metaKey: "home.closet.garments.shirt.meta",
    metaDefault: "No. 041 — Chalk White",
  },
];

const RECENTLY_ADDED_THUMBS = [
  { id: "sneakers", image: added1, altKey: "home.closet.recent.sneakers", altDefault: "Sneakers" },
  { id: "jeans", image: added2, altKey: "home.closet.recent.jeans", altDefault: "Denim jeans" },
  { id: "bag", image: added3, altKey: "home.closet.recent.bag", altDefault: "Leather bag" },
  { id: "scarf", image: added4, altKey: "home.closet.recent.scarf", altDefault: "Scarf" },
];

export default function Home() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { canAccessScheduler, canAccessTrendScout } = useTierLimits();
  const closet = useClosetStore({ prewarm: true });
  const loc = useAppLocation();
  const isAdmin = (user?.roles || []).includes("admin");
  const trendStore = useTrendScoutStore();
  const [counts, setCounts] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  // Wardrobe migration modal state
  const [isMigrationModalOpen, setIsMigrationModalOpen] = useState(false);
  const store = closet;
  // Localised fallback cards — rebuilt whenever the active language
  // changes so a mid-session language switch immediately re-renders
  // the cards in the new locale. Bucket slugs match the BUCKETS list
  // in ``backend/app/services/trend_scout.py`` so the chip pill
  // also picks up the correct localised label.
  const FALLBACK_TRENDS = useMemo(
    () =>
      FALLBACK_TREND_KEYS.map((key, idx) => ({
        id: `fb-${idx + 1}`,
        bucket: FALLBACK_TREND_BUCKETS[key],
        label: t(`home.fallbackTrends.${key}.label`, {
          defaultValue: "",
        }),
        headline: t(`home.fallbackTrends.${key}.headline`, {
          defaultValue: "",
        }),
        summary: t(`home.fallbackTrends.${key}.summary`, {
          defaultValue: "",
        }),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, i18n.language],
  );

  // Resolve language + country for the personalized fashion-scout
  // call. Same pattern the Stylist FashionScoutPanel uses so both
  // surfaces hit the same cache key. The endpoint also picks up the
  // logged-in user automatically (auth header) and re-ranks the
  // candidate pool by the viewer's gender/profession/occupation.
  const language = (user?.preferred_language || i18n.language || "en")
    .split("-")[0]
    .toLowerCase();
  const country =
    (user?.address?.country_code || user?.home_location?.country_code || "")
      .toString()
      .toUpperCase() || null;

  // Resolve trends and date from the global store
  const trends =
    trendStore.loading && !trendStore.cards.length
      ? null
      : (trendStore.cards || []).slice(0, 4);
  const trendDate = trendStore.cards?.[0]?.date || null;

  const fetchTrends = useCallback(async (force = false) => {
    if (!canAccessTrendScout) return;
    try {
      await prewarmTrendScout({ language, country, force });
    } catch {
      // Handled in store, keep safe fallback
    }
  }, [canAccessTrendScout, language, country]);

  // Admin-only handler. We fire ``trendsRefreshAdmin({ force: true })``
  // so today's cards are regenerated even if they already exist
  // (otherwise the dedupe in ``run_trend_scout`` would skip the call
  // and the user would see no change). The endpoint is ~5–10 seconds
  // because it makes one Gemini call per bucket; we surface a toast
  // both on success and on failure so the user knows where they stand.
  const refreshTrends = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await api.trendsRefreshAdmin(true, country);
      await fetchTrends(true);
      toast.success(
        t("home.trendsRefreshed", { defaultValue: "Trends refreshed" }),
      );
    } catch (err) {
      toast.error(
        err?.response?.data?.detail ||
        t("home.trendsRefreshFailed", {
          defaultValue: "Could not refresh trends",
        }),
      );
    } finally {
      setRefreshing(false);
    }
  };

  const [liveListings, setLiveListings] = useState([]);
  const [liveExperts, setLiveExperts] = useState([]);

  useEffect(() => {
    (async () => {
      try {
        const market = await api.listListings({ limit: 10, status: "active" });
        const list = market?.items || market?.listings || (Array.isArray(market) ? market : []);
        setLiveListings(list);
        setCounts((prev) => ({
          closet: prev?.closet ?? 0,
          market: market.total || list.length || 0,
        }));
      } catch {
        setCounts((prev) => ({ closet: prev?.closet ?? 0, market: 0 }));
      }
    })();
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await api.listProfessionals?.({ limit: 4 });
        const list = Array.isArray(data?.items)
          ? data.items
          : Array.isArray(data)
            ? data
            : [];
        if (active) setLiveExperts(list.slice(0, 4));
      } catch {
        if (active) setLiveExperts([]);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const userId = user?.id;

  useEffect(() => {
    if (userId && canAccessTrendScout) {
      fetchTrends();
    }
  }, [userId, canAccessTrendScout, fetchTrends]);

  useEffect(() => {
    setCounts((prev) => {
      const closetCount = closet.total || (closet.items?.length ?? 0);
      if (prev && prev.closet === closetCount) return prev;
      return { closet: closetCount, market: prev?.market ?? 0 };
    });
  }, [closet.total, closet.items?.length]);

  const dailyStore = useDailySuggestionsStore();
  const [weatherData, setWeatherData] = useState(null);
  const [, setWeatherLoading] = useState(false);

  useEffect(() => {
    if (userId) {
      prewarmDailySuggestions().catch(() => { });
    }
  }, [userId]);

  const userLat = loc?.coords?.lat ?? loc?.coords?.latitude ?? (user?.home_location?.lat || user?.home_location?.latitude || user?.address?.lat || null);
  const userLng = loc?.coords?.lng ?? loc?.coords?.longitude ?? (user?.home_location?.lng || user?.home_location?.lon || user?.home_location?.longitude || user?.address?.lng || user?.address?.lon || null);

  useEffect(() => {
    let cancelled = false;
    async function fetchHeroWeather() {
      setWeatherLoading(true);
      try {
        const params = { lang: language };
        if (userLat != null && userLng != null) {
          params.lat = userLat;
          params.lng = userLng;
        }
        const data = await api.getWeather(params);
        if (!cancelled && data) {
          setWeatherData(data);
        }
      } catch (err) {
        console.warn("Could not fetch tomorrow weather:", err);
      } finally {
        if (!cancelled) setWeatherLoading(false);
      }
    }
    fetchHeroWeather();
    return () => {
      cancelled = true;
    };
  }, [userLat, userLng, language]);

  const tomorrowWeather = weatherData?.tomorrow;
  const weatherCity = weatherData?.city || loc?.city || "";
  const weatherTemp = tomorrowWeather?.temp_c != null ? `${tomorrowWeather.temp_c}°C` : (weatherData?.temp_c != null ? `${weatherData.temp_c}°C` : "18°C");
  const weatherCond = tomorrowWeather?.description || tomorrowWeather?.condition || weatherData?.description || t("home.weatherSummary", { defaultValue: "18°C · Light Rain" });
  const weatherIcon = tomorrowWeather?.icon ? `https://openweathermap.org/img/wn/${tomorrowWeather.icon}@2x.png` : cloudyImg;

  const totalGarments = closet.total || (closet.items?.length ?? 0);
  const isClosetEmpty = closet.isLoaded && !closet.loading && totalGarments === 0;

  const dailyProposal = dailyStore?.dailyProposal || (dailyStore?.proposals && dailyStore.proposals[0]) || null;
  const garmentsSummary = dailyProposal?.items?.length
    ? dailyProposal.items.map((i) => i.name || i.title || labelForCategory(i.category, t)).filter(Boolean).slice(0, 2).join(" + ")
    : null;

  let suggestionTitle = "";
  let suggestionSub = "";
  let suggestionBadge = "";
  let suggestionLink = "/stylist";
  let suggestionImg = Calender;

  if (!user) {
    suggestionBadge = t("home.getStarted", { defaultValue: "Get Started" });
    suggestionTitle = t("home.addItemsToClosetTitle", { defaultValue: "Build your Digital Closet" });
    suggestionSub = t("home.addItemsToClosetSub", { defaultValue: "Start onboarding to get daily AI outfits" });
    suggestionLink = "/onboarding";
    suggestionImg = Closet;
  } else if (isClosetEmpty) {
    suggestionBadge = t("home.getStarted", { defaultValue: "Get Started" });
    suggestionTitle = t("home.addItemsToClosetTitle", { defaultValue: "Add Items to your Closet" });
    suggestionSub = t("home.addItemsToClosetSub", { defaultValue: "Upload clothes to get daily AI outfits" });
    suggestionLink = "/closet/add";
    suggestionImg = Closet;
  } else if (!canAccessScheduler) {
    suggestionBadge = t("home.upgrade", { defaultValue: "Upgrade" });
    suggestionTitle = t("home.upgradePlanTitle", { defaultValue: "Upgrade your Plan" });
    suggestionSub = t("home.upgradePlanSub", { defaultValue: "Unlock daily personalized AI outfits" });
    suggestionLink = "/pricing";
    suggestionImg = Effect;
  } else {
    const score = dailyProposal?.harmony_score || dailyProposal?.style_score || 98;
    suggestionBadge = `${score}% ${t("home.match", { defaultValue: "Match" })}`;
    suggestionTitle = dailyProposal?.title || t("home.nordicAutumnLayer", { defaultValue: "Nordic Autumn Layer" });
    suggestionSub = garmentsSummary || dailyProposal?.description || t("home.navyBlazerKnit", { defaultValue: "Navy Blazer + Knit Sweater" });
    suggestionLink = "/stylist?tab=match";
    const firstItem = dailyProposal?.items?.[0];
    const firstItemImg = firstItem ? (bestImageUrl(firstItem) || resolveMediaUrl(firstItem)) : null;
    suggestionImg = firstItemImg || Calender;
  }

  const firstName = (user?.display_name || user?.email || "").split(/\s|@/)[0];
  // hero-banner-slider
  const [activeSlide, setActiveSlide] = useState(0);
  const slides = [slide1, slide2, slide3];
  const bannerSwiperRef = useRef(null);
  //
  const closetPrevRef = useRef(null);
  const closetNextRef = useRef(null);
  const marketPrevRef = useRef(null);
  const marketNextRef = useRef(null);
  const trendPrevRef = useRef(null);
  const trendNextRef = useRef(null);

  const DEFAULT_MARKETPLACE_ITEMS = useMemo(() => [
    {
      id: "demo-1",
      badge: t("market.sellOnly", { defaultValue: "Sell Only" }),
      title: "Vintage Denim Jacket",
      price: "$140",
      condition: "Pristine (9.5/10)",
      location: "Copenhagen, DK",
      image: market1,
      link: "/market",
    },
    {
      id: "demo-2",
      badge: t("market.swap", { defaultValue: "Swap / Donate" }),
      title: "Silk Pattern Scarf",
      price: "$45",
      condition: "Excellent (9/10)",
      location: "Paris, FR",
      image: market2,
      link: "/market",
    },
    {
      id: "demo-3",
      badge: t("market.sellSwap", { defaultValue: "Sell & Swap" }),
      title: "Minimalist Sneakers",
      price: "$95",
      condition: "Very Good (8.5/10)",
      location: "Milan, IT",
      image: market3,
      link: "/market",
    },
    {
      id: "demo-4",
      badge: t("market.sellOnly", { defaultValue: "Sell Only" }),
      title: "Over-Sized Wool Coat",
      price: "$320",
      condition: "Perfect (10/10)",
      location: "Stockholm, SE",
      image: market4,
      link: "/market",
    },
    {
      id: "demo-5",
      badge: t("market.sellSwap", { defaultValue: "Sell & Swap" }),
      title: "Navy Tech Blazer",
      price: "$180",
      condition: "Excellent (9/10)",
      location: "Berlin, DE",
      image: closet1,
      link: "/market",
    },
  ], [t]);

  const displayMarketplaceItems = useMemo(() => {
    if (!liveListings || liveListings.length === 0) return DEFAULT_MARKETPLACE_ITEMS;
    return liveListings.map((item, idx) => {
      const mode = item.mode || item.intent;
      let badge = t("market.active", { defaultValue: "Active" });
      if (item.source === "Retail") badge = t("market.retail", { defaultValue: "Retail" });
      else if (mode === "sell" || mode === "for_sale") badge = t("market.sellOnly", { defaultValue: "Sell Only" });
      else if (mode === "swap") badge = t("market.swap", { defaultValue: "Swap" });
      else if (mode === "donate") badge = t("market.donate", { defaultValue: "Donate" });

      const priceStr = item.price != null && item.price !== ""
        ? `${item.currency === "ILS" ? "₪" : item.currency === "EUR" ? "€" : "$"}${item.price}`
        : (mode === "donate" ? t("market.free", { defaultValue: "Free" }) : "");

      const rawImg = item.clean_image_url || item.image_url || (Array.isArray(item.images) && item.images[0]);
      const defaultImg = DEFAULT_MARKETPLACE_ITEMS[idx % DEFAULT_MARKETPLACE_ITEMS.length]?.image || market1;
      const img = resolveMediaUrl(rawImg) || defaultImg;

      const rawLoc = item.location || item.seller_public?.location;
      let locationText = "Global";
      if (typeof rawLoc === "string" && rawLoc.trim()) {
        locationText = rawLoc.trim();
      } else if (rawLoc && typeof rawLoc === "object") {
        const { city, region, country } = rawLoc;
        const parts = [city];
        if (region && region !== city) parts.push(region);
        if (country) parts.push(country);
        locationText = parts.filter(Boolean).join(", ") || item.city || "Global";
      } else if (typeof item.city === "string" && item.city.trim()) {
        locationText = item.city.trim();
      }

      return {
        id: item.id || `live-${idx}`,
        badge,
        title: item.title || item.name || t("market.item", { defaultValue: "Wardrobe Item" }),
        price: priceStr,
        condition: item.condition || "Good",
        location: locationText,
        image: img,
        fallbackImage: defaultImg,
        link: `/market`,
      };
    });
  }, [liveListings, t, DEFAULT_MARKETPLACE_ITEMS]);
  const STYLIST_PREVIEW_TABS = [
    { id: "chat", labelKey: "home.stylistPreview.tabs.chat", labelDefault: "Chat" },
    { id: "planner", labelKey: "home.stylistPreview.tabs.outfitPlanner", labelDefault: "Outfit Planner" },
    { id: "daily", labelKey: "home.stylistPreview.tabs.dailySuggestion", labelDefault: "Daily Suggestion" },
  ];

  const STYLIST_PREVIEW_CHIPS = [
    { id: "daily", icon: "bi-stars", labelKey: "home.stylistPreview.chips.dailySuggestion", labelDefault: "Daily Suggestion" },
    { id: "event", icon: "bi-calendar-event", labelKey: "home.stylistPreview.chips.planEventOutfit", labelDefault: "Plan Event Outfit" },
    { id: "trend", icon: "bi-graph-up", labelKey: "home.stylistPreview.chips.trendScout", labelDefault: "Trend-Scout" },
  ];

  // Prefer live closet cutouts (same pipeline as /stylist). Opaque marketing
  // JPGs are list-only fallbacks — never layered on the avatar.
  const stylistPreviewSlots = useMemo(() => {
    const items = closet.items || [];
    const slots = [
      {
        role: "outerwear",
        categories: ["outerwear"],
        fallback: STYLIST_PREVIEW_RECOMMENDATIONS[0],
      },
      {
        role: "top",
        categories: ["top", "tops"],
        fallback: STYLIST_PREVIEW_RECOMMENDATIONS[1],
      },
      {
        role: "bottom",
        categories: ["bottom", "bottoms"],
        fallback: STYLIST_PREVIEW_RECOMMENDATIONS[2],
      },
      {
        role: "shoes",
        categories: ["shoes", "footwear"],
        fallback: STYLIST_PREVIEW_RECOMMENDATIONS[3],
      },
    ];

    return slots.map(({ role, categories, fallback }) => {
      const item = pickClosetItemForRole(items, categories);
      if (item) {
        const img = bestImageUrl(item) || item.clean_image_url || item.image_url;
        return {
          id: item.id || role,
          role,
          isDynamic: true,
          image: img,
          categoryText: labelForCategory(item.category, t) || fallback.categoryDefault,
          titleText: item.title || item.name || item.brand || fallback.titleDefault,
          descriptionText:
            item.brand ||
            t(fallback.descriptionKey, { defaultValue: fallback.descriptionDefault }),
          avatarPiece: hasAvatarCutout(item) ? toAvatarOutfitPiece(item) : null,
        };
      }
      return {
        id: fallback.id,
        role,
        isDynamic: false,
        image: fallback.image,
        categoryKey: fallback.categoryKey,
        categoryDefault: fallback.categoryDefault,
        titleKey: fallback.titleKey,
        titleDefault: fallback.titleDefault,
        descriptionKey: fallback.descriptionKey,
        descriptionDefault: fallback.descriptionDefault,
        avatarPiece: null,
      };
    });
  }, [closet.items, t]);

  const stylistPreviewOutfitItems = useMemo(() => {
    const map = {};
    stylistPreviewSlots.forEach((slot) => {
      if (slot.avatarPiece) map[slot.role] = slot.avatarPiece;
    });
    return map;
  }, [stylistPreviewSlots]);

  const HOW_IT_WORKS_STEPS = [
    {
      id: "capture",
      number: "01",
      icon: Capture,
      altKey: "home.howItWorks.steps.capture.alt",
      altDefault: "capture cloth",
      titleKey: "home.howItWorks.steps.capture.title",
      titleDefault: "Capture Clothes",
      descriptionKey: "home.howItWorks.steps.capture.description",
      descriptionDefault:
        "Snap a quick photo of your actual garments. Works best with good lighting and contrasted backgrounds",
    },
    {
      id: "analysis",
      number: "02",
      icon: Analysis,
      altKey: "home.howItWorks.steps.analysis.alt",
      altDefault: "attribute analysis",
      titleKey: "home.howItWorks.steps.analysis.title",
      titleDefault: "AI Attribute Analysis",
      descriptionKey: "home.howItWorks.steps.analysis.description",
      descriptionDefault:
        "Our vision models detect colors, pattern, fabrics, cuts, and categories instantly and automatically.",
    },
    {
      id: "closet",
      number: "03",
      icon: Closet,
      altKey: "home.howItWorks.steps.closet.alt",
      altDefault: "smart closet",
      titleKey: "home.howItWorks.steps.closet.title",
      titleDefault: "Build Smart Closet",
      descriptionKey: "home.howItWorks.steps.closet.description",
      descriptionDefault:
        "Your clothing catalogs itself elegantly into categorization systems like Zara/COS online designs.",
    },
    {
      id: "styled",
      number: "04",
      icon: Effect,
      altKey: "home.howItWorks.steps.styled.alt",
      altDefault: "daily style",
      titleKey: "home.howItWorks.steps.styled.title",
      titleDefault: "Get Styled Daily",
      descriptionKey: "home.howItWorks.steps.styled.description",
      descriptionDefault:
        "Receive daily styled outfits contextualized to your precise geolocation weather and calendar meetings.",
    },
  ];
  const STORE_REQUEST_EMAIL = "dev@dressapp.co";
  const [addStoreOpen, setAddStoreOpen] = useState(false);
  const [assistantStep, setAssistantStep] = useState(0);
  const [storeName, setStoreName] = useState("");
  const [storeUrl, setStoreUrl] = useState("");

  const submitStoreRequest = (e) => {
    e.preventDefault();
    const name = storeName.trim();
    const url = storeUrl.trim();
    if (!name || !url) {
      toast.error(
        t("home.shoppingAssistant.addStore.needFields", {
          defaultValue: "Please enter the store name and web address.",
        })
      );
      return;
    }
    const subject = t("home.shoppingAssistant.addStore.emailSubject", {
      defaultValue: "Store request for DressApp Shopping Assistant",
    });
    const body = t("home.shoppingAssistant.addStore.emailBody", {
      name,
      url,
      defaultValue: `Store name: ${name}\nWeb address: ${url}`,
    });
    window.location.href = `mailto:${STORE_REQUEST_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    setAddStoreOpen(false);
    setStoreName("");
    setStoreUrl("");
    toast.success(
      t("home.shoppingAssistant.addStore.sent", {
        defaultValue: "Your email app will open so you can send this request to DressApp.",
      })
    );
  };

  const displayClosetGarments = useMemo(() => {
    if (!closet.items || closet.items.length === 0) return CLOSET_GARMENTS;
    return closet.items.map((item, idx) => {
      const fallback = CLOSET_GARMENTS[idx % CLOSET_GARMENTS.length];
      const resolvedImg =
        bestImageUrl(item) || item.clean_image_url || item.image_url || fallback.image;

      const categoryText =
        labelForCategory(item.category, t) ||
        t(fallback.categoryKey, { defaultValue: fallback.categoryDefault });

      const subLabel = item.sub_category ? labelForSubCategory(item.sub_category, t) : "";
      const nameText =
        (subLabel && subLabel !== String(item.sub_category).trim() ? subLabel : "") ||
        item.title ||
        item.name ||
        item.brand ||
        t(fallback.nameKey, { defaultValue: fallback.nameDefault });

      const metaParts = [
        item.color ? labelForColor(item.color, t) : null,
        translateSeasonList(item.season, t) || null,
      ].filter(Boolean);
      const metaText =
        metaParts.length > 0
          ? metaParts.join(" · ")
          : t(fallback.metaKey, { defaultValue: fallback.metaDefault });

      return {
        id: item.id || `closet-${idx}`,
        image: resolvedImg,
        fallbackImage: fallback.image,
        isDynamic: true,
        altText: item.title || item.name || nameText,
        categoryText,
        nameText,
        metaText,
      };
    });
  }, [closet.items, t]);

  const displayRecentlyAdded = useMemo(() => {
    if (!closet.items || closet.items.length === 0) return RECENTLY_ADDED_THUMBS;
    return closet.items.slice(0, 4).map((item, idx) => {
      const fallbackImg = RECENTLY_ADDED_THUMBS[idx % RECENTLY_ADDED_THUMBS.length].image;
      const resolvedImg = bestImageUrl(item) || item.clean_image_url || item.image_url || fallbackImg;
      return {
        id: item.id || `thumb-${idx}`,
        image: resolvedImg,
        fallbackImage: fallbackImg,
        isDynamic: true,
        altText: item.title || item.name || item.brand || t("home.closet.recentlyAdded"),
      };
    });
  }, [closet.items, t]);

  const recentlyAddedMoreCount = Math.max(0, (closet.total || closet.items?.length || 0) - displayRecentlyAdded.length);
  const BUCKET_VISUALS = {
    "ss26-runway": { Icon: Crown, tone: "bg-amber-500/10 text-amber-600" },
    street: { Icon: Footprints, tone: "bg-slate-500/10 text-slate-700" },
    sustainability: { Icon: Leaf, tone: "bg-emerald-500/10 text-emerald-600" },
    influencers: { Icon: Users, tone: "bg-rose-500/10 text-rose-600" },
    second_hand: { Icon: Recycle, tone: "bg-amber-700/10 text-amber-700" },
    recycling: { Icon: Recycle, tone: "bg-teal-500/10 text-teal-600" },
    news_flash: { Icon: Newspaper, tone: "bg-indigo-500/10 text-indigo-600" },
  };
  const DEFAULT_BUCKET_VISUAL = { Icon: Sparkles, tone: "bg-secondary/60 text-foreground" };
  const SHOPPING_ASSISTANT_STEPS = [
    {
      id: "install",
      icon: Download,
      titleKey: "home.shoppingAssistant.steps.install.title",
      titleDefault: "Install the extension",
      descKey: "home.shoppingAssistant.steps.install.description",
      descDefault: "Search \"DressApp Shopping Assistant\" on the Chrome Web Store and add it — takes 10 seconds.",
      url: "chromewebstore.google.com/detail/dressapp-shopping-assistant",
      image: stepInstallImg,
      // no popup here
    },
    {
      id: "connect",
      icon: Link2,
      titleKey: "home.shoppingAssistant.steps.connect.title",
      titleDefault: "Connect to DressApp",
      descKey: "home.shoppingAssistant.steps.connect.description",
      descDefault: "Click the DressApp icon and sign in once — it stays connected after that.",
      url: "chromewebstore.google.com/detail/dressapp-shopping-assistant",
      image: stepConnectImg,
      // no popup here — the "connect" screenshot already has its own card baked in
    },
    {
      id: "open",
      icon: MousePointerClick,
      titleKey: "home.shoppingAssistant.steps.open.title",
      titleDefault: "Open the item's Size Guide",
      descKey: "home.shoppingAssistant.steps.open.description",
      descDefault: "Browse any store as usual and open the product's size chart popup.",
      url: "amazon.com/haloumoning-girls-athletic-tee",
      image: stepOpenImg,
      // no popup here
    },

    {
      id: "match",
      icon: Ruler,
      titleKey: "home.shoppingAssistant.steps.match.title",
      titleDefault: "Get your instant size match",
      descKey: "home.shoppingAssistant.steps.match.description",
      descDefault: "DressApp compares the chart to your body measurements and recommends the right size for you.",
      url: "amazon.com/haloumoning-girls-athletic-tee",
      image: stepMatchBaseImg,
    },
  ];
  const MIGRATION_STEPS_COUNT = 3;
  const STEP_DURATION_MS = 4800;
  const [migrationStep, setMigrationStep] = useState(0);
  const [, setMigrationProgress] = useState(0);
  const [, setScanCount] = useState(5);

  useEffect(() => {
    setMigrationProgress(0);
    const startedAt = Date.now();
    const tick = setInterval(() => {
      const pct = Math.min(100, ((Date.now() - startedAt) / STEP_DURATION_MS) * 100);
      setMigrationProgress(pct);
      if (pct >= 100) setMigrationStep((s) => (s + 1) % MIGRATION_STEPS_COUNT);
    }, 40);
    return () => clearInterval(tick);
  }, [migrationStep]);

  useEffect(() => {
    if (migrationStep !== 1) { setScanCount(5); return; }
    const id = setInterval(() => {
      setScanCount((c) => (c >= 96 ? 12 : c + Math.ceil(Math.random() * 9)));
    }, 260);
    return () => clearInterval(id);
  }, [migrationStep]);
  return (
    <>
      <Helmet>
        <title>DressApp — Digital Closet, Marketplace &amp; AI Stylist</title>
        <meta
          name="description"
          content="DressApp — your digital closet, community marketplace, 3D try-on dressing room, and AI stylist grounded in your real schedule and weather."
        />
        <link rel="canonical" href="https://dressapp.co/" />
        <meta property="og:url" content="https://dressapp.co/" />
      </Helmet>
      <h1 className="sr-only">DressApp</h1>
      {/* Home-banner-start */}
      <section
        id="home"
        className="relative overflow-hidden bg-accent-beige"
      >
        <div className="grid w-full grid-cols-1 lg:grid-cols-12 min-h-[calc(100vh-4.5rem)]">
          {/* ================= LEFT CONTENT ================= */}
          <div
            className="
                  flex
                  items-center
                  px-5
                  py-10
                  sm:px-8
                  sm:py-14
                  lg:col-span-5
                  lg:min-h-[calc(100vh-4.5rem)]
                  lg:px-10
                  xl:px-14"
          >
            <motion.div
              initial={{ opacity: 1 }}
              animate={{ opacity: 1 }}
              className="w-full"
            >
              {/* Eyebrow */}
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: false, amount: 0.3 }}
                transition={{
                  duration: 0.65,
                  delay: 0,
                  ease: "easeOut",
                }}
                className="
                mb-5
                inline-flex
                items-center
                gap-2
                font-sans
                text-[11px]
                font-bold
                uppercase
                tracking-[1.5px]
                text-[var(--primary-color)]
                sm:text-xs
              "
              >
                <Sparkles className="h-4 w-4 shrink-0" />

                <span>
                  {t("home.eyebrow", {
                    defaultValue: "AI wardrobe assistant for everyday styling",
                  })}
                </span>
              </motion.div>

              {/* Heading */}
              <motion.h1
                initial={{ opacity: 0, x: -12 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: false, amount: 0.3 }}
                transition={{
                  duration: 0.7,
                  delay: 0.08,
                  ease: "easeOut",
                }}
                className="
      mb-5
      font-sans
      text-[42px]
      leading-[1.05]
      tracking-[0.8px]
      text-black
      sm:text-5xl
      md:text-6xl
      lg:text-[60px]
      xl:text-[80px]
      xl:leading-[90px]
      font-extrabold
    "
                data-testid="home-greeting"
              >
                {t("home.greeting")}{" "}
                <span className="text-[var(--primary-color)]">
                  {firstName || t("home.greetingFallback")}
                </span>
              </motion.h1>

              {/* Description */}
              <motion.p
                initial={{ opacity: 0, x: -10 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: false, amount: 0.3 }}
                transition={{
                  duration: 0.65,
                  delay: 0.16,
                  ease: "easeOut",
                }}
                className="
      mb-7
      max-w-[570px]
      font-sans
      text-[15px]
      leading-7
      tracking-[0.2px]
      text-[#666]
      sm:text-base
    "
              >
                {t("home.stylistWarmed")}
              </motion.p>

              {/* CTA */}
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: false, amount: 0.3 }}
                transition={{
                  duration: 0.65,
                  delay: 0.24,
                  ease: "easeOut",
                }}
                className="
    flex
    flex-col
    gap-3
    sm:flex-row
    sm:items-center
    sm:gap-4
  "
              >
                <Button
                  asChild
                  data-testid="home-ask-stylist-cta"
                  className="
          h-auto
          rounded-full
          border-0
          bg-[var(--primary-color)]
          px-7
          py-3.5
          font-sans
          text-sm
          font-medium
          text-white
          shadow-none
          transition-all
          duration-300
          hover:-translate-y-0.5
          hover:bg-[var(--primary-hover)]
          hover:text-white
          hover:shadow-[0_10px_30px_rgba(31,92,69,0.22)]
        "
                >
                  <Link
                    to={user ? "/stylist" : "/onboarding"}
                    className="inline-flex items-center justify-center gap-2"
                  >
                    <Sparkles className="h-4 w-4" />
                    {t("home.askStylist")}
                  </Link>
                </Button>

                <Button
                  asChild
                  variant="secondary"
                  data-testid="home-closet-cta"
                  className="
        h-auto
        rounded-full
        border
        border-black/10
        bg-white
        px-7
        py-3.5
        font-sans
        text-sm
        font-semibold
        text-[var(--dark-color)]
        shadow-none
        transition-all
        duration-300
        hover:-translate-y-0.5
        hover:bg-white
        hover:text-[var(--primary-color)]
        hover:shadow-[var(--shadow-medium)]
      "
                >
                  <Link
                    to={user ? "/closet" : "/onboarding"}
                    className="inline-flex items-center justify-center gap-2"
                  >
                    {t("home.openCloset")}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </motion.div>
            </motion.div>
          </div>
          {/* ================= RIGHT IMAGE SLIDER ================= */}
          <div className="relative lg:col-span-7 h-[420px] sm:h-[520px] lg:h-auto min-h-[420px] lg:min-h-full overflow-hidden">
            <Swiper
              modules={[EffectFade, Autoplay, Navigation]}
              effect="fade"
              fadeEffect={{ crossFade: true }}
              loop={true}
              speed={1200}
              autoplay={{ delay: 4200, disableOnInteraction: false }}
              onSwiper={(swiper) => (bannerSwiperRef.current = swiper)}
              onSlideChange={(swiper) => setActiveSlide(swiper.realIndex)}
              className="banner-swiper absolute inset-0 h-full w-full"
            >
              {slides.map((image, index) => (
                <SwiperSlide key={image}>
                  <div
                    className="absolute inset-0 transition-all duration-[1200ms] ease-out"
                  >
                    <img
                      src={image}
                      alt={t("home.fashionSlideAlt", {
                        number: index + 1,
                        defaultValue: `Fashion slide ${index + 1}`,
                      })}
                      className="h-full w-full object-cover object-center"
                    />
                  </div>
                </SwiperSlide>
              ))}
            </Swiper>

            {/* Image overlay */}
            <div
              className="
      pointer-events-none
      absolute
      inset-0
       z-10
      bg-[linear-gradient(180deg,rgba(0,0,0,0.10)_0%,rgba(0,0,0,0)_40%,rgba(0,0,0,0.50)_100%),linear-gradient(90deg,rgba(0,0,0,0.18),transparent_50%)]
    "
            />
            {/* ================= WEATHER CARD ================= */}
            <Link
              to={user ? "/stylist" : "/onboarding"}
              className="
            absolute
            start-3
            top-3
            z-10
            flex
            max-w-[calc(100%-24px)]
            items-center
            gap-2
            rounded-sm
            border
            border-white/15
            bg-black/20
            p-3
            text-white
            shadow-lg
            backdrop-blur-xl
            transition-all
            duration-200
            hover:bg-black/35
            sm:start-5
            sm:top-5
            sm:p-4
          "
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 p-1">
                <img
                  src={weatherIcon}
                  alt={weatherCond}
                  className="h-9 w-auto object-contain"
                  onError={(e) => {
                    e.currentTarget.src = cloudyImg;
                  }}
                />
              </div>

              <div className="min-w-0">
                <div className="mb-0.5 font-sans text-[10px] font-bold uppercase tracking-[0.12em] text-white/65 sm:text-[11px]">
                  {t("home.tomorrow", {
                    defaultValue: "Tomorrow",
                  })}
                  {weatherCity ? ` · ${weatherCity}` : ""}
                </div>

                <div className="font-sans text-[11px] font-semibold text-white/90 sm:text-xs">
                  {tomorrowWeather?.temp_c != null ? `${weatherTemp} · ${weatherCond}` : weatherCond}
                </div>

                <div className="font-sans text-[10px] text-white/65 sm:text-[11px]">
                  {t("home.aiReadyOutfit", {
                    defaultValue: "AI Ready Outfit",
                  })}
                </div>
              </div>
            </Link>

            {/* ================= AI LOOK LABEL ================= */}
            <div
              className="
            absolute
            end-3
            top-3
            z-10
            rounded-full
            border
            border-white/20
            bg-white/90
            px-3
            py-1.5
            font-sans
            text-[9px]
            font-bold
            uppercase
            tracking-[0.1em]
            text-[var(--primary-color)]
            shadow-sm
            sm:end-5
            sm:top-5
            sm:px-3.5
            sm:py-2
            sm:text-[10px]
          "
            >
              {t("home.aiStyledLook", {
                defaultValue: "AI Styled Look",
              })}
            </div>
            {/* ================= SLIDER DOTS ================= */}
            <div
              className="
            absolute
            bottom-[105px]
            start-1/2
            z-10
            flex
            -translate-x-1/2
            items-center
            gap-1.5
            sm:bottom-[105px]
            sm:end-7
            sm:start-auto
            sm:translate-x-0
            max-[480px]:hidden
          "
              aria-label={t("home.fashionBannerSlider", {
                defaultValue: "Fashion banner slider",
              })}
            >
              {slides.map((_, index) => (
                <button
                  key={index}
                  type="button"
                  aria-label={t("home.showSlide", {
                    number: index + 1,
                    defaultValue: `Show slide ${index + 1}`,
                  })}
                  aria-current={activeSlide === index}
                  onClick={() => bannerSwiperRef.current?.slideToLoop(index)}
                  className={`
      h-1.5
      rounded-full
      border-0
      p-0
      transition-all
      duration-300
      ${activeSlide === index ? "w-7 bg-white" : "w-1.5 bg-white/50"}
    `}
                />
              ))}
            </div>
            {/* ================= EDITORIAL META ================= */}
            <div
              className="
            absolute
            bottom-5
            end-4
            z-10
            max-w-[190px]
            text-start
            sm:text-end
            text-white
            sm:end-5
            max-[480px]:hidden
          "
            >
              <span className="mb-1 block font-sans text-[9px] font-semibold uppercase tracking-[0.08em] text-white/65 sm:text-[10px]">
                {t("home.fashionEditorPreview", {
                  defaultValue: "Fashion Editor Preview",
                })}
              </span>

              <strong className="block font-sans text-xs font-semibold leading-5 text-white sm:text-sm">
                {t("home.capsuleLooks", {
                  defaultValue: "Capsule looks curated for your day",
                })}
              </strong>
            </div>
            {/* ================= TODAY'S OUTFIT / SUGGESTION ================= */}
            <Link
              to={suggestionLink}
              className="
            absolute
            bottom-3
            start-3
            z-10
            max-w-[calc(100%-24px)]
            rounded-sm
            border
            border-white/15
            bg-black/20
            p-3
            text-white
            shadow-lg
            backdrop-blur-xl
            transition-all
            duration-200
            hover:bg-black/35
            sm:bottom-5
            sm:start-5
            sm:p-4
          "
            >
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="font-sans text-[10px] font-semibold text-white/75 sm:text-[11px]">
                  {t("home.todaySuggestion", {
                    defaultValue: "Today's Suggestion",
                  })}
                </span>

                <span className="rounded-full bg-white/20 px-2 py-1 font-sans text-[9px] font-bold text-white">
                  {suggestionBadge}
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/10 p-1 sm:h-11 sm:w-11">
                  <img
                    src={suggestionImg}
                    alt={suggestionTitle}
                    className="h-8 w-auto object-contain sm:h-9"
                    onError={(e) => {
                      e.currentTarget.src = Calender;
                    }}
                  />
                </div>

                <div className="min-w-0">
                  <h2 className="m-0 truncate font-sans text-[10px] font-bold text-white/90 sm:text-[11px]">
                    {suggestionTitle}
                  </h2>

                  <p className="m-0 truncate font-sans text-[9px] leading-4 text-white/65 sm:text-[10px]">
                    {suggestionSub}
                  </p>
                </div>
              </div>
            </Link>
          </div>
        </div>
      </section>
      {/* how-it-works-section-start */}
      <section
        id="how-it-works"
        className="w-full px-[40px] py-[80px] bg-white max-[991px]:px-[15px] max-[991px]:py-[30px] max-[767px]:px-[15px] max-[767px]:py-[30px] 
        max-[480px]:px-[15px] max-[480px]:py-[30px]"
      >
        <div className="w-full">
          {/* Section Heading */}
          <div className="mx-auto mb-[42px] max-w-[700px] text-center">
            <motion.span
              initial={{ opacity: 0, y: -10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: false, amount: 0.3 }}
              transition={{ duration: 0.6, ease: "easeOut" }}
              className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#d7e1de] bg-primary-shadow px-[15px] py-[5px] text-[12px] font-bold uppercase tracking-[1.5px] text-primary-brand"
            >
              <span className="h-[7px] w-[7px] rounded-full bg-primary-brand" />
              {t("home.howItWorks.tag", { defaultValue: "Seamless Process" })}
            </motion.span>
            <motion.h2
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: false, amount: 0.3 }}
              transition={{ duration: 0.65, delay: 0.15, ease: "easeOut" }}
              className="mb-3 text-[30px] font-extrabold leading-[40px] tracking-[0.5px] text-black max-[480px]:text-[20px] max-[480px]:leading-[30px]"
            >
              {t("home.howItWorks.heading", {
                defaultValue: "Revolutionizing Wardrobe Management",
              })}
            </motion.h2>
            <motion.p
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: false, amount: 0.3 }}
              transition={{ duration: 0.65, delay: 0.3, ease: "easeOut" }}
              className="mx-auto max-w-[620px] text-[16px] leading-[26px] font-semibold text-text-brand max-[480px]:text-[14px] max-[480px]:leading-[24px]"
            >
              {t("home.howItWorks.description", {
                defaultValue:
                  "Getting beautifully dressed is now a four-step modern workflow managed by advanced Artificial Intelligence.",
              })}
            </motion.p>
          </div>
          {/* How Works Row */}
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4 lg:gap-6">
            {HOW_IT_WORKS_STEPS.map((step, i) => (
              <motion.div
                key={step.id}
                initial={{ opacity: 0, y: 40 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: false, amount: 0.3 }}
                transition={{ duration: 0.6, delay: i * 0.15, ease: "easeOut" }}
                className="relative"
              >
                <div className="group relative h-full min-h-[209px] overflow-hidden rounded-[12px] bg-primary-shadow px-[30px] py-[30px] transition-smooth hover:-translate-y-[3px] hover:shadow-[var(--primary-shadow)]">
                  {/* Ghost Number */}
                  <span className="pointer-events-none absolute end-[18px] top-[8px] select-none text-[72px] font-extrabold leading-none text-[#66666617]">
                    {step.number}
                  </span>

                  {/* Icon */}
                  <div className="relative z-[1] mb-[22px] flex h-[48px] w-[48px] items-center justify-center">
                    <img
                      src={step.icon}
                      alt={t(step.altKey, { defaultValue: step.altDefault })}
                      className="h-[48px] w-[48px] object-contain transition-smooth group-hover:animate-reveal-png-icon"
                    />
                  </div>

                  <h3 className="relative z-[1] mb-[12px] text-[16px] font-bold leading-[1.3] text-black">
                    {t(step.titleKey, { defaultValue: step.titleDefault })}
                  </h3>

                  <p className="relative z-[1] m-0 text-[14px] leading-[1.7] text-[#68706e]">
                    {t(step.descriptionKey, {
                      defaultValue: step.descriptionDefault,
                    })}
                  </p>
                </div>

                {/* Arrow (hidden after the last card) */}
                {i < HOW_IT_WORKS_STEPS.length - 1 && (
                  <span className="absolute -end-[20px] top-1/2 z-[5] hidden h-[40px] w-[40px] -translate-y-1/2 items-center justify-center rounded-full bg-primary-brand text-white shadow-[var(--primary-shadow)] lg:flex">
                    <ArrowRight size={16} className="rtl:rotate-180" />
                  </span>
                )}
              </motion.div>
            ))}
          </div>
        </div>
      </section>
      {/* how-it-works-section-end */}
      {/* closet-section-start */}
      <section
        id="closet"
        className="w-full overflow-hidden bg-[var(--accent-beige)] px-[40px] py-[80px] max-[991px]:px-[15px] max-[991px]:py-[30px] max-[767px]:px-[15px] max-[767px]:py-[30px] 
        max-[480px]:px-[15px] max-[480px]:py-[30px]"
      >
        <div className="w-full">
          <div className="grid grid-cols-1 items-center gap-x-3 md:grid-cols-12">
            {/* Left Content */}
            <div className="md:col-span-4">
              <div className="mx-auto mb-[42px] max-w-[700px]">
                {/* Section Tag */}
                <motion.span
                  initial={{ opacity: 0, x: -40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.6, delay: 0, ease: "easeOut" }}
                  className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#d7e1de] bg-primary-shadow px-[15px] py-[5px] text-[12px] font-bold uppercase tracking-[1.5px] text-primary-brand"
                >
                  <span className="h-[7px] w-[7px] rounded-full bg-primary-brand" />
                  {t("home.closet.tag", { defaultValue: "Your Digital Wardrobe" })}
                </motion.span>

                <motion.h2
                  initial={{ opacity: 0, x: -40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.15, ease: "easeOut" }}
                  className="mb-3 text-[30px] font-extrabold leading-[40px] tracking-[0.5px] text-black max-[480px]:text-[20px] max-[480px]:leading-[30px]"
                >
                  {t("home.closet.heading", {
                    defaultValue: "Every Piece Finds Its Place",
                  })}
                </motion.h2>

                <motion.p
                  initial={{ opacity: 0, x: -40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.3, ease: "easeOut" }}
                  className="mx-auto max-w-[620px] text-[16px] leading-[26px] font-semibold text-text-brand  mb-5 max-[480px]:text-[14px] max-[480px]:leading-[24px]"
                >
                  {t("home.closet.description1", {
                    defaultValue:
                      "Photograph anything you own — DressApp reads the fabric, the cut, the colour, and files it away like a stylist would: tagged, catalogued, ready to be pulled the moment you need it.",
                  })}
                </motion.p>

                <motion.p
                  initial={{ opacity: 0, x: -40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.4, ease: "easeOut" }}
                  className="mx-auto max-w-[620px] text-[16px] leading-[26px] font-semibold text-text-brand mb-5 max-[480px]:text-[14px] max-[480px]:leading-[24px]"
                >
                  {t("home.closet.description2", {
                    defaultValue:
                      "No more forgotten drawers. Search by keyword, or just describe a feeling — \"something warm for a rainy Monday\" — and the right piece finds its way back to you.",
                  })}
                </motion.p>

                {/* Button */}
                <motion.div
                  initial={{ opacity: 0, x: -40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.5, ease: "easeOut" }}
                  className="flex flex-wrap items-center gap-3 mt-4"
                >
                  <Button
                    asChild
                    data-testid="home-ask-stylist-cta"
                    className="
                      h-auto
                      rounded-full
                      border-0
                      bg-[var(--primary-color)]
                      px-7
                      py-3.5
                      font-sans
                      text-sm
                      font-medium
                      text-white
                      shadow-none
                      transition-all
                      duration-300
                      hover:-translate-y-0.5
                      hover:bg-[var(--primary-hover)]
                      hover:text-white
                      hover:shadow-[0_10px_30px_rgba(31,92,69,0.22)]
                    "
                  >
                    <Link
                      to={user ? "/closet/add" : "/onboarding"}
                      className="inline-flex items-center justify-center gap-2"
                    >
                      <Plus className="h-4 w-4" />
                      {t('closet.addItem', { defaultValue: 'Add item' })}
                    </Link>
                  </Button>
                </motion.div>
              </div>
            </div>
            {/* Right Visual */}
            <div className="md:col-span-8">
              <div className="relative w-full pt-[30px]">
                {/* Rail */}
                <div className="relative flex items-center">
                  <div className="h-[3px] w-full rounded-[3px] bg-[var(--dark-color)]" />
                  {/* Closet Count Badge */}
                  <span className="absolute end-0 top-[-46px] inline-flex items-center gap-[6px] rounded-full border border-[#e5e5e5] bg-white px-4 py-2 text-[0.72rem] font-semibold text-[var(--dark-color)] shadow-[0_10px_25px_-12px_rgba(23,20,15,0.25)]">
                    <i className="bi bi-stars text-[var(--primary-color)]" />
                    {!closet.lastFullSync &&
                      (closet.loading || counts === null) ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <>
                        {counts?.closet ?? 0} : {t("home.piecesInCloset")}
                      </>
                    )}
                  </span>
                </div>
                {/* Garments Smooth Continuous Carousel */}
                <div className="closet-swiper smooth-carousel-swiper relative">
                  <Swiper
                    modules={[Navigation, Autoplay]}
                    slidesPerView={2}
                    slidesPerGroup={1}
                    spaceBetween={14}
                    loop={displayClosetGarments.length > 3}
                    speed={3000}
                    allowTouchMove={true}
                    observer={false}
                    observeParents={false}
                    autoplay={{
                      delay: 0,
                      disableOnInteraction: false,
                      pauseOnMouseEnter: true,
                    }}
                    breakpoints={{
                      640: { slidesPerView: 3, spaceBetween: 20 },
                      992: { slidesPerView: 3, spaceBetween: 24 },
                    }}
                    onBeforeInit={(swiper) => {
                      swiper.params.navigation.prevEl = closetPrevRef.current;
                      swiper.params.navigation.nextEl = closetNextRef.current;
                    }}
                    navigation={{ prevEl: null, nextEl: null }}
                  >
                    {displayClosetGarments.map((garment, idx) => (
                      <SwiperSlide key={`${garment.id}-${idx}`} className="!h-auto">
                        <div
                          className="group relative flex flex-col items-center pb-2"
                          style={{ backfaceVisibility: "hidden", transform: "translateZ(0)" }}
                        >
                          <div className="h-[26px] w-[2px] bg-[var(--dark-color)]" />
                          <div className="aspect-[4/5] w-full max-w-[190px] overflow-hidden rounded-[14px] border-[6px] border-white bg-white shadow-[0_22px_40px_-18px_rgba(23,20,15,0.35)] max-[991px]:max-w-[140px]">
                            <img
                              src={garment.image}
                              loading={idx < 12 ? "eager" : "auto"}
                              decoding="async"
                              onError={(e) => {
                                if (garment.fallbackImage && e.target.src !== garment.fallbackImage) {
                                  e.target.src = garment.fallbackImage;
                                }
                              }}
                              alt={
                                garment.isDynamic
                                  ? garment.altText
                                  : t(garment.altKey, { defaultValue: garment.altDefault })
                              }
                              className="block h-full w-full object-cover"
                            />
                          </div>
                          <div className="relative mt-[22px] w-[88%] rounded-[8px] border border-[#e5e5e5] bg-white px-[14px] pb-3 pt-[10px] text-left shadow-[0_12px_22px_-14px_rgba(23,20,15,0.25)] max-[991px]:px-[10px] max-[991px]:pb-[10px] max-[991px]:pt-2">
                            <span className="absolute left-1/2 top-[-22px] h-[22px] w-px -translate-x-1/2 bg-[repeating-linear-gradient(to_bottom,var(--dark-color)_0,var(--dark-color)_3px,transparent_3px,transparent_6px)]" />
                            <span className="absolute left-1/2 top-[-3px] h-[6px] w-[6px] -translate-x-1/2 rounded-full bg-[var(--primary-color)]" />
                            <span className="mb-[3px] block truncate text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--primary-color)]">
                              {garment.isDynamic
                                ? garment.categoryText
                                : t(garment.categoryKey, { defaultValue: garment.categoryDefault })}
                            </span>
                            <span className="block truncate text-[14px] font-bold leading-[1.3] text-[var(--dark-color)] max-[991px]:text-[0.8rem]">
                              {garment.isDynamic
                                ? garment.nameText
                                : t(garment.nameKey, { defaultValue: garment.nameDefault })}
                            </span>
                            <span className="mt-1 block truncate text-[12px] font-semibold text-[var(--text-color)]">
                              {garment.isDynamic
                                ? garment.metaText
                                : t(garment.metaKey, { defaultValue: garment.metaDefault })}
                            </span>
                          </div>
                        </div>
                      </SwiperSlide>
                    ))}
                  </Swiper>

                  {displayClosetGarments.length > 3 && (
                    <>
                      <button
                        ref={closetPrevRef}
                        type="button"
                        className="closet-swiper-prev !absolute !start-0 !top-[38%] !z-20 !m-0 !flex !h-10 !w-10 !-translate-y-1/2 !items-center !justify-center !rounded-full !border !border-black/10 !bg-primary-brand !text-white !shadow-[0_8px_20px_rgba(23,20,15,0.15)] transition-smooth hover:!bg-dark-brand"
                        aria-label={t("home.marketplace.prevAria", {
                          defaultValue: "Previous slide",
                        })}
                      >
                        <i className="bi bi-chevron-left rtl:rotate-180 text-[14px]" />
                      </button>
                      <button
                        ref={closetNextRef}
                        type="button"
                        className="closet-swiper-next !absolute !end-0 !top-[38%] !z-20 !m-0 !flex !h-10 !w-10 !-translate-y-1/2 !items-center !justify-center !rounded-full !border !border-black/10 !bg-primary-brand !text-white !shadow-[0_8px_20px_rgba(23,20,15,0.15)] transition-smooth hover:!bg-dark-brand"
                        aria-label={t("home.marketplace.nextAria", {
                          defaultValue: "Next slide",
                        })}
                      >
                        <i className="bi bi-chevron-right rtl:rotate-180 text-[14px]" />
                      </button>
                    </>
                  )}
                </div>
                {/* Recently Added */}
                <div className="mt-[56px] flex flex-wrap items-center gap-[18px] border-t border-dashed border-[#e5e5e5] pt-[26px] max-[575px]:mt-0 max-[575px]:flex-col max-[575px]:items-start max-[575px]:border-0">
                  <span className="whitespace-nowrap text-[0.68rem] font-bold uppercase tracking-[0.08em] text-[var(--text-color)]">
                    {t("home.closet.recentlyAdded", {
                      defaultValue: "Recently added",
                    })}
                  </span>
                  <div className="flex items-center">
                    {displayRecentlyAdded.map((thumb, i) => (
                      <div
                        key={thumb.id}
                        className={
                          i === 0
                            ? "h-[52px] w-[52px] overflow-hidden rounded-[12px] border-[3px] border-[var(--accent-beige)] bg-white shadow-[0_6px_14px_-6px_rgba(23,20,15,0.3)]"
                            : "-ms-[14px] h-[52px] w-[52px] overflow-hidden rounded-[12px] border-[3px] border-[var(--accent-beige)] bg-white shadow-[0_6px_14px_-6px_rgba(23,20,15,0.3)]"
                        }
                      >
                        <img
                          src={thumb.image}
                          onError={(e) => {
                            if (thumb.fallbackImage && e.target.src !== thumb.fallbackImage) {
                              e.target.src = thumb.fallbackImage;
                            }
                          }}
                          alt={
                            thumb.isDynamic
                              ? thumb.altText
                              : t(thumb.altKey, { defaultValue: thumb.altDefault })
                          }
                          className="block h-full w-full object-cover"
                        />
                      </div>
                    ))}
                    {recentlyAddedMoreCount > 0 && (
                      <div className="-ms-[14px] flex h-[52px] w-[52px] items-center justify-center overflow-hidden rounded-[12px] border-[3px] border-[var(--accent-beige)] bg-[var(--dark-color)] text-[0.68rem] font-bold text-[var(--accent-beige)] shadow-[0_6px_14px_-6px_rgba(23,20,15,0.3)]">
                        +{recentlyAddedMoreCount}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        {/* Wardrobe Migration Modal */}
        <OnboardingMigrationModal
          isOpen={isMigrationModalOpen}
          onClose={() => {
            setIsMigrationModalOpen(false);
            store.prewarm({ force: true }).catch(() => { });
          }}
          onFlagUpdated={() => {
            store.prewarm({ force: true }).catch(() => { });
          }}
        />
      </section>
      {/* closet-section-end */}
      {/* migration-section-start */}
      <MigrationStepShowcase t={t} setIsMigrationModalOpen={setIsMigrationModalOpen} />
      {/* migration-section-end */}
      {/* shopping-assistant-extension-section-start */}
      <section
        id="shopping-assistant"
        className="w-full overflow-hidden bg-accent-beige px-[40px] py-[80px] max-[991px]:px-[15px] max-[991px]:py-[30px] max-[767px]:px-[15px] max-[767px]:py-[30px] 
        max-[480px]:px-[15px] max-[480px]:py-[30px]"
      >
        <div className="w-full">
          <div className="grid grid-cols-1 items-center gap-x-8 gap-y-8 md:grid-cols-12">
            {/* Real extension preview — product page + DressApp FAB / size card */}
            <div className="md:col-span-7 md:order-2">
              <motion.div
                initial={{ opacity: 0, x: 40 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: false, amount: 0.3 }}
                transition={{ duration: 0.65, delay: 0.15, ease: "easeOut" }}
                className="relative"
                data-testid="shopping-assistant-preview"
              >
                <div className="pointer-events-none absolute -inset-6 -z-10 rounded-[32px] bg-[radial-gradient(60%_60%_at_70%_20%,rgba(31,92,69,0.14),transparent_70%)]" />

                <div className="overflow-hidden rounded-[12px] border border-border bg-white shadow-lg">
                  {/* Browser chrome */}
                  <div className="flex items-center gap-2 border-b border-border bg-[#f4f0ea] px-4 py-3">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#e6675c]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#e8b84b]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#5fb97b]" />
                    <div className="ms-3 flex h-6 flex-1 items-center overflow-hidden rounded-full bg-white px-3 text-[10px] font-medium text-[#8a8a8a]">
                      <AnimatePresence mode="wait">
                        <motion.span
                          key={SHOPPING_ASSISTANT_STEPS[assistantStep].url}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="truncate"
                        >
                          {SHOPPING_ASSISTANT_STEPS[assistantStep].url}
                        </motion.span>
                      </AnimatePresence>
                    </div>
                  </div>

                  {/* Real screenshot, crossfades per step */}
                  <div className="relative h-[530px] w-full overflow-hidden bg-[#f7f4ee]">
                    <AnimatePresence mode="wait">
                      <motion.img
                        key={SHOPPING_ASSISTANT_STEPS[assistantStep].id}
                        src={SHOPPING_ASSISTANT_STEPS[assistantStep].image}
                        alt={t(SHOPPING_ASSISTANT_STEPS[assistantStep].titleKey, {
                          defaultValue: SHOPPING_ASSISTANT_STEPS[assistantStep].titleDefault,
                        })}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.35, ease: "easeOut" }}
                        className="absolute inset-0 h-full w-full object-cover object-top"
                      />
                    </AnimatePresence>

                    {/* Real match-result card, reveals only on step 3 */}
                    {/* <AnimatePresence>
                      {SHOPPING_ASSISTANT_STEPS[assistantStep].popup && (
                        <motion.img
                          key="popup"
                          src={SHOPPING_ASSISTANT_STEPS[assistantStep].popup}
                          alt="DressApp size match result"
                          initial={{ opacity: 0, y: 12, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 12, scale: 0.97 }}
                          transition={{ duration: 0.4, ease: "easeOut", delay: 0.15 }}
                          className="absolute bottom-3 right-3 w-[62%] max-w-[320px] rounded-[10px] shadow-[0_18px_35px_-14px_rgba(23,20,15,0.4)] sm:bottom-4 sm:right-4"
                        />
                      )}
                    </AnimatePresence> */}
                  </div>
                </div>
              </motion.div>
            </div>
            {/* Left Side Content */}
            <div className="md:col-span-5 md:order-1">
              <div className="">
                <motion.span
                  initial={{ opacity: 0, x: -40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.6, delay: 0, ease: "easeOut" }}
                  className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#d7e1de] bg-primary-shadow px-[15px] py-[5px] text-[12px] font-bold uppercase tracking-[1.5px] text-primary-brand"
                >
                  <span className="h-[7px] w-[7px] rounded-full bg-primary-brand" />
                  {t("home.shoppingAssistant.tag", {
                    defaultValue: "Chrome Extension",
                  })}
                </motion.span>

                <motion.h2
                  initial={{ opacity: 0, x: -40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.15, ease: "easeOut" }}
                  className="mb-3 text-[30px] font-extrabold leading-[40px] tracking-[0.5px] text-black max-[480px]:text-[20px] max-[480px]:leading-[30px]"
                >
                  {t("home.shoppingAssistant.heading", {
                    defaultValue: "Never Guess Your Size Again",
                  })}
                </motion.h2>

                <motion.p
                  initial={{ opacity: 0, x: -40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.3, ease: "easeOut" }}
                  className="text-[16px] leading-[26px] font-semibold text-text-brand mb-6 max-[480px]:text-[14px] max-[480px]:leading-[24px]"
                >
                  {t("home.shoppingAssistant.description1", {
                    defaultValue:
                      "The DressApp Shopping Assistant reads the size chart on supported partner stores and matches it against your saved body measurements — right there on the page.",
                  })}
                </motion.p>

                {/* How it works steps — clickable, syncs with the screenshot on the right */}
                <motion.div
                  initial={{ opacity: 0, x: -40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.4, ease: "easeOut" }}
                  className="mb-7 flex flex-col gap-0"
                >
                  {SHOPPING_ASSISTANT_STEPS.map((step, i, arr) => {
                    const isActive = i === assistantStep;
                    return (
                      <button
                        key={step.id}
                        type="button"
                        onClick={() => setAssistantStep(i)}
                        className="relative flex w-full gap-4 pb-6 text-left last:pb-0 group"
                      >
                        {i < arr.length - 1 && (
                          <span className="absolute start-[19px] top-[40px] h-[calc(100%-32px)] w-px bg-[var(--primary-color)]/15" />
                        )}
                        <span
                          className={`relative z-[1] flex h-10 w-10 shrink-0 items-center justify-center rounded-full border group-hover:bg-primary-brand group-hover:text-white transition-smooth 
                            ${isActive
                              ? "border-primary-brand bg-[var(--primary-color)] text-white"
                              : "border-border bg-primary-shadow text-primary-brand"
                            }`}
                        >
                          <step.icon className="h-4 w-4" />
                        </span>
                        <div>
                          <h4
                            className={`m-0 mb-0.5 text-[14px] font-bold group-hover:text-primary-brand  ${isActive ? "text-[var(--primary-color)]" : "text-[var(--dark-color)]"
                              }`}
                          >
                            {t(step.titleKey, { defaultValue: step.titleDefault })}
                          </h4>
                          <p className="m-0 text-[12.5px] leading-[1.5] text-[var(--text-color)]">
                            {t(step.descKey, { defaultValue: step.descDefault })}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </motion.div>

                {/* CTA */}
                <motion.div
                  initial={{ opacity: 0, x: -40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.5, ease: "easeOut" }}
                  className="flex flex-wrap items-center gap-3"
                >
                  <a
                    href="https://chromewebstore.google.com/detail/dressapp-shopping-assista/jdhaijhhipacplnjlhmnjaljhfmeoidp"
                    className="inline-flex min-h-11 items-center justify-center rounded-[50px] bg-[var(--primary-color)] px-[30px] py-[18px] text-[14px] font-bold leading-none text-white no-underline shadow-[var(--primary-shadow)] transition-smooth hover:-translate-y-[2px] hover:bg-[var(--primary-hover)] hover:text-white hover:shadow-[0_8px_24px_rgba(31,92,69,0.25)]"
                  >
                    <i className="bi bi-google me-2" />
                    {t("home.shoppingAssistant.cta", {
                      defaultValue: "Add to Chrome",
                    })}
                  </a>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setAddStoreOpen(true)}
                    className="
                          h-auto
                          rounded-full
                          border
                          border-black/10
                          bg-white
                          px-7
                          py-3.5
                          font-sans
                          text-sm
                          font-semibold
                          text-[var(--dark-color)]
                          shadow-none
                          transition-all
                          duration-300
                          hover:-translate-y-0.5
                          hover:bg-white
                          hover:text-[var(--primary-color)]
                          hover:shadow-[var(--shadow-medium)]
                    "
                    data-testid="shopping-assistant-add-store"
                  >
                    <Store className="h-4 w-4" />
                    {t("home.shoppingAssistant.addStore.button", {
                      defaultValue: "Add my Store",
                    })}
                  </Button>
                </motion.div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <Dialog open={addStoreOpen} onOpenChange={setAddStoreOpen}>
        <DialogContent className="max-w-md" data-testid="shopping-assistant-add-store-dialog">
          <DialogHeader>
            <DialogTitle>
              {t("home.shoppingAssistant.addStore.title", {
                defaultValue: "Request a store",
              })}
            </DialogTitle>
            <DialogDescription>
              {t("home.shoppingAssistant.addStore.description", {
                defaultValue:
                  "Tell us a store you would like added to the DressApp Shopping Assistant. We will review it and add it if Google allows.",
              })}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitStoreRequest} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="store-request-name">
                {t("home.shoppingAssistant.addStore.storeName", {
                  defaultValue: "Online store name",
                })}
              </Label>
              <Input
                id="store-request-name"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder={t("home.shoppingAssistant.addStore.storeNamePlaceholder", {
                  defaultValue: "e.g. Zara",
                })}
                autoComplete="organization"
                required
                data-testid="shopping-assistant-store-name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="store-request-url">
                {t("home.shoppingAssistant.addStore.storeUrl", {
                  defaultValue: "Web address",
                })}
              </Label>
              <Input
                id="store-request-url"
                type="url"
                inputMode="url"
                value={storeUrl}
                onChange={(e) => setStoreUrl(e.target.value)}
                placeholder={t("home.shoppingAssistant.addStore.storeUrlPlaceholder", {
                  defaultValue: "https://www.example.com",
                })}
                autoComplete="url"
                required
                data-testid="shopping-assistant-store-url"
              />
            </div>
            <DialogFooter className="pt-2">
              <Button
                type="submit"
                className="min-h-11 rounded-xl"
                data-testid="shopping-assistant-store-send"
              >
                {t("home.shoppingAssistant.addStore.send", { defaultValue: "Send" })}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {/* shopping-assistant-extension-section-end */}
      {/* stylist-section-start */}
      <section
        id="stylist"
        className="w-full overflow-hidden bg-white px-[40px] py-[80px] max-[991px]:px-[15px] max-[991px]:py-[30px] max-[767px]:px-[15px] max-[767px]:py-[30px] 
        max-[480px]:px-[15px] max-[480px]:py-[30px]"
      >
        <div className="w-full">
          <div className="grid grid-cols-1 items-center gap-x-8 gap-y-8 md:grid-cols-2">
            {/* Chat */}
            <div>
              <motion.div
                initial={{ opacity: 0, x: -40 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: false, amount: 0.3 }}
                transition={{ duration: 0.65, delay: 0.15, ease: "easeOut" }}
                className="relative overflow-hidden rounded-[18px] border border-border bg-white p-5 shadow-[var(--primary-shadow)] transition-smooth shadow-[0_20px_45px_rgba(23,20,15,0.12)]"
              >
                {/* Chat Topbar */}
                <div className="mb-5">
                  <div className="flex items-center justify-between gap-4 max-[575px]:flex-col max-[575px]:items-start">
                    {/* Brand */}
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--primary-color)] text-white">
                        <i className="bi bi-stars text-[18px]" />
                      </div>

                      <div>
                        <h5 className="m-0 text-[14px] font-bold leading-[1.3] text-[var(--dark-color)]">
                          {t("home.stylistPreview.brandName", {
                            defaultValue: "DressApp AI Personal Stylist",
                          })}
                        </h5>

                        <span className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--text-color)]">
                          <span className="h-[7px] w-[7px] rounded-full bg-[#3ca76b]" />
                          {t("home.stylistPreview.activeStatus", {
                            defaultValue: "Active & Ready to Consult",
                          })}
                        </span>
                      </div>
                    </div>

                    {/* Tabs */}
                    <div className="flex items-center gap-1 rounded-full bg-accent-beige p-1 max-[575px]:w-full">
                      {STYLIST_PREVIEW_TABS.map((tab) => (
                        <span
                          key={tab.id}
                          className={
                            tab.id === "chat"
                              ? "rounded-full bg-white px-3 py-1.5 text-[12px] font-bold text-[var(--primary-color)] shadow-sm"
                              : "px-3 py-1.5 text-[12px] font-bold text-[var(--text-color)]"
                          }
                        >
                          {t(tab.labelKey, { defaultValue: tab.labelDefault })}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                {/* User Message */}
                <div className="mb-3 ms-auto w-fit max-w-[75%] rounded-[12px] rounded-br-[0px] bg-[var(--primary-color)] px-4 py-3 text-[12px] leading-[1.5] text-white rtl:rounded-br-[12px] rtl:rounded-bl-[0px]">
                  {t("home.stylistPreview.userMessage", {
                    defaultValue: "“What should I wear tomorrow?”",
                  })}
                </div>
                {/* AI Message */}
                <div className="mb-4 max-w-[90%] rounded-[12px] rounded-bl-[0px] font-semibold bg-accent-beige px-4 py-3 text-[12px] leading-[1.6] text-[var(--text-color)]">
                  {t("home.stylistPreview.aiMessagePrefix", {
                    defaultValue: "“Tomorrow is forecast for",
                  })}{" "}
                  <strong className="font-bold text-[var(--dark-color)]">
                    {t("home.stylistPreview.aiMessageWeather", {
                      defaultValue: "18°C with light morning rain",
                    })}
                  </strong>{" "}
                  {t("home.stylistPreview.aiMessageCalendarLead", {
                    defaultValue: "and your calendar notes a",
                  })}{" "}
                  <strong className="font-bold text-[var(--dark-color)]">
                    {t("home.stylistPreview.aiMessageMeeting", {
                      defaultValue: "10 AM Business Meeting",
                    })}
                  </strong>
                  {t("home.stylistPreview.aiMessageSuffix", {
                    defaultValue:
                      ". I recommend structuring a clean professional look built with technical weather protection.”",
                  })}
                </div>
                {/* Recommendations + dynamic avatar (closet cutouts, same as /stylist) */}
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(150px,42%)] sm:items-stretch">
                  <div className="flex flex-col gap-3 min-w-0">
                    {stylistPreviewSlots.map((rec) => (
                      <div
                        key={rec.id}
                        className="flex items-center gap-3 rounded-[12px] border border-border bg-white p-3 transition-smooth shadow-sm"
                      >
                        <div className="h-[62px] w-[62px] shrink-0 overflow-hidden rounded-[9px] bg-[#f1f5f4]">
                          <img
                            src={rec.image}
                            alt={
                              rec.isDynamic
                                ? rec.titleText
                                : t(rec.titleKey, { defaultValue: rec.titleDefault })
                            }
                            className="h-full w-full object-contain p-1"
                          />
                        </div>
                        <div className="min-w-0">
                          <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--primary-color)]">
                            {rec.isDynamic
                              ? rec.categoryText
                              : t(rec.categoryKey, { defaultValue: rec.categoryDefault })}
                          </span>
                          <h6 className="m-0 truncate text-[13px] font-bold leading-[1.35] text-[var(--dark-color)]">
                            {rec.isDynamic
                              ? rec.titleText
                              : t(rec.titleKey, { defaultValue: rec.titleDefault })}
                          </h6>
                          <p className="mt-1 mb-0 truncate text-[11px] leading-[1.4] text-[var(--text-color)]">
                            {rec.isDynamic
                              ? rec.descriptionText
                              : t(rec.descriptionKey, { defaultValue: rec.descriptionDefault })}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div
                    className="relative w-full overflow-hidden rounded-[14px] border border-border bg-[#ddd] shadow-sm aspect-[4/5] min-h-[260px]"
                    data-testid="home-stylist-avatar-outfit"
                  >
                    <div className="absolute inset-0">
                      <AvatarViewer
                        shapeParams={user?.avatar_shape_params || {}}
                        measurements={user?.body_measurements || user?.measurements}
                        hair={user?.hair}
                        sex={user?.sex || "female"}
                        skinColor={user?.skin_tone}
                        outfitItems={stylistPreviewOutfitItems}
                        interactive={true}
                      />
                    </div>
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] bg-gradient-to-t from-black/45 via-black/10 to-transparent px-3 pb-3 pt-10">
                      <span className="inline-flex rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--primary-color)]">
                        {t("home.stylistPreview.avatarOutfitLabel", {
                          defaultValue: "Look on avatar",
                        })}
                      </span>
                    </div>
                  </div>
                </div>
                {/* Chat Chips */}
                <div className="mt-5 flex flex-wrap gap-2">
                  {STYLIST_PREVIEW_CHIPS.map((chip) => (
                    <span
                      key={chip.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.07] bg-primary-shadow px-3 py-1.5 text-[10px] font-semibold text-[var(--text-color)] transition-smooth hover:border-[var(--primary-color)] hover:text-[var(--primary-color)]"
                    >
                      <i
                        className={`bi ${chip.icon} text-[var(--primary-color)]`}
                      />
                      {t(chip.labelKey, { defaultValue: chip.labelDefault })}
                    </span>
                  ))}
                </div>
                {/* Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    navigate(user ? "/stylist" : "/onboarding");
                  }}
                  className="mt-5 flex items-center gap-2 rounded-full border border-black/[0.08] bg-accent-beige p-1.5"
                >
                  <button
                    type="button"
                    onClick={() => navigate(user ? "/stylist" : "/onboarding")}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text-color)] transition-smooth hover:bg-white hover:text-[var(--primary-color)]"
                    aria-label={t("home.stylistPreview.addImageAria", {
                      defaultValue: "Add image",
                    })}
                  >
                    <i className="bi bi-image" />
                  </button>

                  <input
                    type="text"
                    aria-label={t("home.stylistPreview.inputPlaceholder", {
                      defaultValue: "Tell your stylist what you need…",
                    })}
                    placeholder={t("home.stylistPreview.inputPlaceholder", {
                      defaultValue: "Tell your stylist what you need…",
                    })}
                    className="min-w-0 flex-1 border-0 bg-transparent px-1 text-[12px] text-[var(--dark-color)] placeholder:text-black/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-brand focus-visible:ring-offset-1 rounded-md"
                  />

                  <button
                    type="button"
                    onClick={() => navigate(user ? "/stylist" : "/onboarding")}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text-color)] transition-smooth hover:bg-white hover:text-[var(--primary-color)]"
                    aria-label={t("home.stylistPreview.micAria", {
                      defaultValue: "Use microphone",
                    })}
                  >
                    <i className="bi bi-mic" />
                  </button>

                  <button
                    type="submit"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--primary-color)] text-white shadow-[var(--primary-shadow)] transition-smooth hover:-translate-y-[2px] hover:bg-[var(--primary-hover)]"
                    aria-label={t("home.stylistPreview.sendAria", {
                      defaultValue: "Send message",
                    })}
                  >
                    <i className="bi bi-send-fill text-[11px]" />
                  </button>
                </form>
              </motion.div>
            </div>
            {/* Right Content */}
            <div>
              <div className="max-w-[560px]">
                {/* Section Tag */}
                <motion.span
                  initial={{ opacity: 0, x: 40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.6, delay: 0, ease: "easeOut" }}
                  className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#d7e1de] bg-primary-shadow px-[15px] py-[5px] text-[12px] font-bold uppercase tracking-[1.5px] text-primary-brand"
                >
                  <span className="h-[7px] w-[7px] rounded-full bg-primary-brand" />
                  {t("home.stylist.tag", {
                    defaultValue: "Empathetic Design Intelligence",
                  })}
                </motion.span>

                <motion.h2
                  initial={{ opacity: 0, x: 40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.15, ease: "easeOut" }}
                  className="mb-3 text-[30px] font-extrabold leading-[40px] tracking-[0.5px] text-black max-[480px]:text-[20px] max-[480px]:leading-[30px]"
                >
                  {t("home.stylist.heading", {
                    defaultValue: "The AI Stylist That Understands Life",
                  })}
                </motion.h2>

                <motion.p
                  initial={{ opacity: 0, x: 40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.3, ease: "easeOut" }}
                  className="mx-auto max-w-[620px] text-[16px] leading-[26px] font-semibold text-text-brand mb-5 max-[480px]:text-[14px] max-[480px]:leading-[24px]"
                >
                  {t("home.stylist.description1", {
                    defaultValue:
                      "Your fashion choices shouldn't exist in a vacuum. DressApp connects directly to your calendar feeds and precise localized weather forecasts to design optimal outfits every day.",
                  })}
                </motion.p>

                <motion.p
                  initial={{ opacity: 0, x: 40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.4, ease: "easeOut" }}
                  className="mx-auto max-w-[620px] text-[16px] leading-[26px] font-semibold text-text-brand mb-5 max-[480px]:text-[14px] max-[480px]:leading-[24px]"
                >
                  {t("home.stylist.description2", {
                    defaultValue:
                      "Never step out under-dressed for high stakes business sessions or unprepared for sudden rainfall. It feels like having a world-class sartorial advisor living in your phone, with complete access to what you own.",
                  })}
                </motion.p>

                {/* Real-Time Speed Highlight Callout */}
                <motion.div
                  initial={{ opacity: 0, x: 40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.45, ease: "easeOut" }}
                  className="mb-6 flex items-start gap-3 rounded-[16px] border border-emerald-200/90 bg-emerald-50/80 p-3.5"
                  data-testid="home-stylist-speed-callout"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm">
                    <Zap className="h-5 w-5" />
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-[13px] font-bold text-emerald-950 flex items-center gap-1.5 flex-wrap">
                      <span>
                        {t("home.stylist.speedHighlightTitle", {
                          defaultValue: "Instant outfit ideas",
                        })}
                      </span>
                      <span className="rounded-full bg-emerald-200/80 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-emerald-900">
                        {t("home.stylist.speedHighlightBadge", {
                          defaultValue: "Ready fast",
                        })}
                      </span>
                    </div>
                    <p className="text-[12px] leading-[18px] text-emerald-800 font-medium">
                      {t("home.stylist.speedHighlightDesc", {
                        defaultValue:
                          "Put together a complete outfit from your closet in seconds, matched to today's weather and schedule.",
                      })}
                    </p>
                  </div>
                </motion.div>
                {/* CTAs */}
                <motion.div
                  initial={{ opacity: 0, x: 40 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: false, amount: 0.3 }}
                  transition={{ duration: 0.65, delay: 0.5, ease: "easeOut" }}
                  className="flex flex-wrap items-center gap-3"
                >
                  <Link
                    to={user ? "/stylist" : "/onboarding"}
                    className="inline-flex min-h-11 items-center justify-center rounded-[50px] bg-[var(--primary-color)] px-[30px] py-[18px] text-[14px] font-bold leading-none text-white no-underline shadow-[var(--primary-shadow)] transition-smooth hover:-translate-y-[2px] hover:bg-[var(--primary-hover)] hover:text-white hover:shadow-[0_8px_24px_rgba(31,92,69,0.25)]"
                  >
                    <i className="bi bi-stars me-2" />
                    {t("home.stylist.cta", { defaultValue: "Ask the stylist" })}
                  </Link>
                  <Link
                    to={user ? "/stylist?tab=match" : "/onboarding"}
                    className="inline-flex min-h-11 items-center justify-center rounded-[50px] border border-[var(--primary-color)] bg-white px-[24px] py-[18px] text-[14px] font-bold leading-none text-[var(--primary-color)] no-underline transition-smooth hover:-translate-y-[2px] hover:bg-[var(--primary-color)] hover:text-white"
                    data-testid="home-stylist-scheduled-outfits"
                  >
                    <i className="bi bi-calendar-check me-2" />
                    {t("home.stylist.scheduledOutfitsCta", {
                      defaultValue: "Scheduled Outfits",
                    })}
                  </Link>
                </motion.div>
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* stylist-section-end */}
      {/* marketplace-section-start */}
      <section
        id="marketplace"
        className="w-full overflow-hidden bg-[var(--accent-beige)] px-[40px] py-[80px] max-[991px]:px-[15px] max-[991px]:py-[30px] max-[767px]:px-[15px] max-[767px]:py-[30px] 
        max-[480px]:px-[15px] max-[480px]:py-[30px]"
      >
        <div className="w-full">
          {/* Section Heading */}
          <div className="mb-8 max-[480px]:mb-5">
            <motion.span
              initial={{ opacity: 0, y: -10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: false, amount: 0.3 }}
              transition={{ duration: 0.6, delay: 0, ease: "easeOut" }}
              className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#d7e1de] bg-primary-shadow px-[15px] py-[5px] text-[12px] font-bold uppercase tracking-[1.5px] text-primary-brand"
            >
              <span className="h-[7px] w-[7px] rounded-full bg-primary-brand" />
              {t("home.marketplace.tag", {
                defaultValue: "Zero Waste Initiative",
              })}
            </motion.span>

            <motion.h2
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: false, amount: 0.3 }}
              transition={{ duration: 0.65, delay: 0.15, ease: "easeOut" }}
              className="mb-0 text-[30px] font-extrabold leading-[40px] tracking-[0.5px] text-black max-[480px]:text-[20px] max-[480px]:leading-[30px]"
            >
              {t("home.marketplace.heading", {
                defaultValue: "Circular Wardrobe Marketplace",
              })}
            </motion.h2>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: false, amount: 0.3 }}
              transition={{ duration: 0.65, delay: 0.3, ease: "easeOut" }}
              className="flex items-center justify-between gap-8 max-[991px]:flex-col max-[991px]:items-start max-[480px]:gap-5"
            >
              <p className="max-w-[620px] text-[16px] leading-[26px] font-semibold text-text-brand mb-0 max-[480px]:text-[14px] max-[480px]:leading-[24px]">
                {t("home.marketplace.description", {
                  defaultValue:
                    "Buy, sell, or donate. Our integrated marketplace allows you to monetize under-utilized garments natively from your digital closet.",
                })}
              </p>

              {/* Inline Stats */}
              <div className="flex shrink-0 items-center gap-5 max-[767px]:w-full max-[767px]:flex-wrap bg-white p-4 rounded-[12px]">
                {/* Active Listings */}
                <div className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--primary-shadow)] text-[var(--primary-color)]">
                    <i className="bi bi-shop-window text-[17px]" />
                  </span>

                  <span className="flex flex-col text-[12px] font-semibold leading-[1.3] text-[var(--text-color)]">
                    <strong className="text-[15px] font-black text-[var(--dark-color)]">
                      {counts?.market ?? 0}
                    </strong>
                    {t("home.marketplace.activeListings", {
                      defaultValue: "Active listings",
                    })}
                  </span>
                </div>

                {/* Divider */}
                <span className="h-10 w-px bg-black/10 max-[767px]:hidden" />

                {/* Buy / Swap / Donate */}
                <div className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--primary-shadow)] text-[var(--primary-color)]">
                    <i className="bi bi-arrow-repeat text-[17px]" />
                  </span>

                  <span className="flex flex-col text-[12px] font-semibold leading-[1.3] text-[var(--text-color)]">
                    {t("home.marketplace.buySwap", {
                      defaultValue: "Buy, swap",
                    })}
                    <small className="text-[11px] text-[var(--text-color)]">
                      {t("home.marketplace.orDonate", {
                        defaultValue: "or donate",
                      })}
                    </small>
                  </span>
                </div>

                {/* Explore */}
                <Link
                  to={user ? "/market" : "/onboarding"}
                  className="inline-flex items-center justify-center rounded-[50px] bg-[var(--primary-color)] px-[30px] py-[18px] text-[14px] font-bold leading-none text-white no-underline shadow-[var(--primary-shadow)] transition-smooth hover:-translate-y-[2px] hover:bg-[var(--primary-hover)] hover:text-white hover:shadow-[0_8px_24px_rgba(31,92,69,0.25)]"
                >
                  {t("home.marketplace.explore", {
                    defaultValue: "Explore Marketplace",
                  })}
                  <i className="bi bi-arrow-right ms-2 rtl:rotate-180" />
                </Link>
              </div>
            </motion.div>
          </div>

          {/* Marketplace Swiper */}
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.7, delay: 0.2, ease: "easeOut" }}
            className="market-swiper smooth-carousel-swiper relative"
          >
            <Swiper
              modules={[Navigation, Autoplay]}
              slidesPerView={1}
              slidesPerGroup={1}
              spaceBetween={15}
              loop={displayMarketplaceItems.length > 4}
              speed={3000}
              allowTouchMove={true}
              observer={false}
              observeParents={false}
              autoplay={{
                delay: 0,
                disableOnInteraction: false,
                pauseOnMouseEnter: true,
              }}
              breakpoints={{
                576: { slidesPerView: 1, spaceBetween: 15 },
                992: { slidesPerView: 3, spaceBetween: 15 },
                1200: { slidesPerView: 4, spaceBetween: 15 },
              }}
              onBeforeInit={(swiper) => {
                swiper.params.navigation.prevEl = marketPrevRef.current;
                swiper.params.navigation.nextEl = marketNextRef.current;
              }}
              navigation={{ prevEl: null, nextEl: null }}
            >
              {displayMarketplaceItems.map((item, idx) => (
                <SwiperSlide key={`${item.id}-${idx}`} className="h-full">
                  <div
                    className="group overflow-hidden rounded-[12px] border border-border my-[20px] bg-white hover:shadow-md"
                    style={{ backfaceVisibility: "hidden", transform: "translateZ(0)" }}
                  >
                    {/* Image */}
                    <Link to={user ? (item.link || "/market") : "/onboarding"} className="relative block aspect-[4/3] w-full overflow-hidden bg-white">
                      <img
                        src={item.image}
                        loading={idx < 8 ? "eager" : "auto"}
                        decoding="async"
                        onError={(e) => {
                          if (item.fallbackImage && e.target.src !== item.fallbackImage) {
                            e.target.src = item.fallbackImage;
                          }
                        }}
                        alt={item.title}
                        className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                      />
                      <span className="absolute start-3 top-3 rounded-full bg-[var(--primary-color)] px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.08em] text-white shadow-[var(--primary-shadow)]">
                        {item.badge}
                      </span>
                    </Link>
                    {/* Details */}
                    <div className="p-4">
                      <div className="flex items-center justify-between gap-3">
                        <Link to={user ? (item.link || "/market") : "/onboarding"} className="m-0 min-w-0 truncate text-[15px] font-black leading-[1.3] text-[var(--dark-color)] no-underline hover:text-[var(--primary-color)]">
                          {item.title}
                        </Link>
                        <span className="shrink-0 text-[15px] font-black text-[var(--dark-color)]">
                          {item.price}
                        </span>
                      </div>
                      <p className="mt-2 mb-4 text-[12px] font-semibold leading-[1.6] text-[var(--text-color)]">
                        {t("home.marketplace.conditionLine", {
                          condition: item.condition,
                          defaultValue: "Condition: {{condition}}",
                        })}
                        <br />
                        {t("home.marketplace.locationLine", {
                          location: item.location,
                          defaultValue: "Located in {{location}}",
                        })}
                      </p>
                      <div className="flex items-center gap-2">
                        <Link
                          to={user ? "/market" : "/onboarding"}
                          className="flex-1 rounded-[50px] border border-[var(--primary-color)] bg-[var(--primary-color)] px-3 py-2.5 text-center text-[12px] font-bold text-white no-underline transition-smooth hover:-translate-y-[1px] hover:bg-[var(--primary-hover)]"
                        >
                          {t("home.marketplace.buy", { defaultValue: "Buy" })}
                        </Link>
                        <Link
                          to={user ? "/market" : "/onboarding"}
                          className="flex-1 rounded-[50px] border border-black/10 bg-white px-3 py-2.5 text-center text-[12px] font-bold text-[var(--dark-color)] no-underline transition-smooth hover:-translate-y-[1px] hover:border-[var(--primary-color)] hover:text-[var(--primary-color)]"
                        >
                          {t("home.marketplace.swap", { defaultValue: "Swap" })}
                        </Link>
                        <Link
                          to={user ? "/market" : "/onboarding"}
                          className="flex-1 rounded-[50px] border border-black/10 bg-white px-3 py-2.5 text-center text-[12px] font-bold text-[var(--dark-color)] no-underline transition-smooth hover:-translate-y-[1px] hover:border-[var(--primary-color)] hover:text-[var(--primary-color)]"
                        >
                          {t("home.marketplace.donate", {
                            defaultValue: "Donate",
                          })}
                        </Link>
                      </div>
                    </div>
                  </div>
                </SwiperSlide>
              ))}
            </Swiper>

            {/* Previous Button */}
            <button
              ref={marketPrevRef}
              type="button"
              className="market-swiper-prev !absolute !start-2 !top-1/2 !z-20 !m-0 !flex !h-10 !w-10 !-translate-y-1/2 !items-center !justify-center !rounded-full !border !border-black/10 !bg-primary-brand !text-white !shadow-[0_8px_20px_rgba(23,20,15,0.15)] transition-smooth hover:!bg-dark-brand"
              aria-label={t("home.marketplace.prevAria", {
                defaultValue: "Previous marketplace slide",
              })}
            >
              <i className="bi bi-chevron-left rtl:rotate-180 text-[14px]" />
            </button>

            {/* Next Button */}
            <button
              ref={marketNextRef}
              type="button"
              className="market-swiper-next !absolute !end-2 !top-1/2 !z-20 !m-0 !flex !h-10 !w-10 !-translate-y-1/2 !items-center !justify-center !rounded-full !border !border-black/10 !bg-primary-brand !text-white !shadow-[0_8px_20px_rgba(23,20,15,0.15)] transition-smooth hover:!bg-dark-brand"
              aria-label={t("home.marketplace.nextAria", {
                defaultValue: "Next marketplace slide",
              })}
            >
              <i className="bi bi-chevron-right rtl:rotate-180 text-[14px]" />
            </button>
          </motion.div>

          {/* Fee Information */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: false, amount: 0.3 }}
            transition={{ duration: 0.6, delay: 0.1, ease: "easeOut" }}
            className="mt-12 flex justify-center max-[480px]:mt-5"
          >
            <p className="m-0 inline-flex items-center gap-2 rounded-full bg-[var(--dark-color)] px-4 py-2 text-[12px] font-medium text-white">
              <i className="bi bi-info-circle text-[var(--primary-color)]" />
              {t("home.marketplace.feeNotice", {
                defaultValue:
                  "Transparent 7% platform fee after payment processing. Zero hidden charges.",
              })}
            </p>
          </motion.div>
        </div>
      </section>
      {/* marketplace-section-end */}
      {/* trend-scout-section-start */}
      <section
        className="relative overflow-hidden bg-white px-[40px] py-[80px] max-[991px]:px-[15px] max-[991px]:py-[30px] max-[767px]:px-[15px] max-[767px]:py-[30px] 
        max-[480px]:px-[15px] max-[480px]:py-[30px]"
        id="trend-scout"
      >
        <div className="w-full">
          {/* Section Heading */}
          <div className="mb-12 max-[480px]:mb-5">
            {/* Tag */}
            <motion.span
              initial={{ opacity: 0, y: -10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: false, amount: 0.3 }}
              transition={{ duration: 0.6, delay: 0, ease: "easeOut" }}
              className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#d7e1de] bg-primary-shadow px-[15px] py-[5px] text-[12px] font-bold uppercase tracking-[1.5px] text-primary-brand"
            >
              <span className="h-[7px] w-[7px] rounded-full bg-primary-brand" />
              {t("home.trendScoutSection.tag", {
                defaultValue: "Fashion Intelligence",
              })}
            </motion.span>

            {/* Heading + View More */}
            <Link to={user ? "/trends" : "/onboarding"} className="">
              <motion.h2
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: false, amount: 0.3 }}
                transition={{ duration: 0.65, delay: 0.15, ease: "easeOut" }}
                className="mb-3 text-[30px] font-extrabold leading-[40px] tracking-[0.5px] hover:underline hover:text-primary-brand text-black max-[480px]:text-[20px] max-[480px]:leading-[30px]"
              >
                {t("home.trendScout", { defaultValue: "Trend-Scout" })}
              </motion.h2>
            </Link>

            <div className="flex items-end justify-between gap-8 max-[480px]:flex-col max-[480px]:items-start max-[480px]:gap-3">
              <motion.p
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: false, amount: 0.3 }}
                transition={{ duration: 0.65, delay: 0.3, ease: "easeOut" }}
                className="max-w-[620px] text-[16px] leading-[26px] font-semibold text-text-brand max-[480px]:text-[14px] max-[480px]:leading-[24px]"
              >
                {t("home.trendScoutSection.description", {
                  defaultValue:
                    "Get styled ahead of the global curve. Discover real-time stylistic shifts curated by computational trend models.",
                })}
              </motion.p>

              {/* View More */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: false, amount: 0.3 }}
                transition={{ duration: 0.65, delay: 0.45, ease: "easeOut" }}
                className="flex items-center gap-2"
              >
                <div className="text-[12px] font-semibold text-text-brand">
                  {trendDate
                    ? t("home.dailyEditOn", { date: trendDate })
                    : t("home.dailyEdit")}
                </div>
                {/* Admin-only force-refresh button. Hidden for regular users
                — the daily 07:00 UTC cron + the auto-refresh on read in
                ``latest_trend_cards`` keep the feed fresh without manual
                intervention; this is just a triage / "I want it now"
                lever for the team. */}
                {isAdmin ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={refreshTrends}
                    disabled={refreshing}
                    aria-label={t("home.refreshTrends", {
                      defaultValue: "Refresh trends",
                    })}
                    title={t("home.refreshTrends", {
                      defaultValue: "Refresh trends",
                    })}
                    className="h-8 w-8 rounded-full text-primary-brand hover:text-dark-brand"
                    data-testid="home-trends-refresh-btn"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                    />
                  </Button>
                ) : null}
              </motion.div>
            </div>
          </div>
          {/* Swiper */}
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: false, amount: 0.2 }}
            transition={{ duration: 0.7, delay: 0.2, ease: "easeOut" }}
            className="trend-swiper relative !overflow-visible"
          >
            <Swiper
              className="mb-[10px]"
              modules={[Navigation, Autoplay]}
              slidesPerView={1}
              spaceBetween={15}
              loop={false}
              speed={800}
              autoplay={{
                delay: 2500,
                disableOnInteraction: false,
                pauseOnMouseEnter: true,
              }}
              breakpoints={{
                576: { slidesPerView: 1, spaceBetween: 15 },
                992: { slidesPerView: 3, spaceBetween: 15 },
                1200: { slidesPerView: 4, spaceBetween: 15 },
              }}
              onBeforeInit={(swiper) => {
                swiper.params.navigation.prevEl = trendPrevRef.current;
                swiper.params.navigation.nextEl = trendNextRef.current;
              }}
              navigation={{ prevEl: null, nextEl: null }}
            >
              {trends === null
                ? Array.from({ length: 4 }).map((_, i) => (
                  <SwiperSlide key={i} className="!h-auto">
                    <Skeleton className="h-full min-h-[300px] w-full rounded-xl" />
                  </SwiperSlide>
                ))
                : (trends.length > 0 ? trends : FALLBACK_TRENDS).map((card, i) => {
                  const prettyBucket = (bucket) =>
                    (bucket || "")
                      .replace(/[-_]+/g, " ")
                      .replace(/\b\w/g, (char) => char.toUpperCase());

                  const localisedBucket = card.bucket
                    ? t(`trends.bucket.${card.bucket}`, { defaultValue: "" })
                    : "";

                  const chip =
                    localisedBucket || card.label || prettyBucket(card.bucket) || card.tag;

                  const headline = card.headline || card.title;
                  const body = card.summary || card.body || card.blurb;
                  const sourceUrl = card.source_url;
                  const image =
                    card.image_url ||
                    "https://i.pinimg.com/736x/17/50/e9/1750e9027cf70bc488293df0f91daa1d.jpg";

                  const visual = BUCKET_VISUALS[card.bucket] || DEFAULT_BUCKET_VISUAL;
                  const VisualIcon = visual.Icon;

                  return (
                    <SwiperSlide key={card.id || i} className="!h-auto">
                      <motion.div
                        initial={{ opacity: 0, y: 30 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: false, amount: 0.3 }}
                        transition={{ duration: 0.5, delay: i * 0.1, ease: "easeOut" }}
                        className="group h-full overflow-hidden rounded-[12px] border border-border bg-accent-beige shadow-sm transition-all duration-300 ease-out hover:-translate-y-2 hover:shadow-lg"
                      >
                        {/* Image */}
                        <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#ddd]">
                          <img
                            src={image}
                            alt={headline}
                            loading="lazy"
                            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                          />
                        </div>

                        {/* Meta row */}
                        <div className="flex items-center justify-between p-3 border-b border-border bg-white">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${visual.tone}`}>
                              <VisualIcon className="h-3.5 w-3.5" aria-hidden="true" />
                            </span>
                            {chip ? (
                              <span className="truncate text-[11px] font-bold uppercase tracking-wider text-text-brand">
                                {chip}
                              </span>
                            ) : null}
                          </div>
                          {card.gender && (
                            <span className="shrink-0 rounded-full bg-primary-brand px-2 py-0.5 text-[9px] font-semibold uppercase text-white">
                              {card.gender === "male"
                                ? t("trends.men", { defaultValue: "Men" })
                                : t("trends.women", { defaultValue: "Women" })}
                            </span>
                          )}
                        </div>

                        {/* Content */}
                        <div className="p-3">
                          <h3 className="mb-0 text-[14px] font-bold leading-snug text-dark-brand">
                            {headline}
                          </h3>
                          {body && (
                            <p className="mb-0 mt-2 line-clamp-4 text-[12px] font-semibold leading-relaxed text-text-brand">
                              {body}
                            </p>
                          )}
                          {sourceUrl && (

                            <a href={sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary-brand hover:underline"
                            >
                              <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span className="truncate">
                                {t("home.trendReadSource", { defaultValue: "Read source" })}
                              </span>
                            </a>
                          )}
                        </div>
                      </motion.div>
                    </SwiperSlide>
                  );
                })}
            </Swiper>

            {/* Navigation ONLY when MORE THAN 4 cards */}
            {trends &&
              (trends.length > 0 ? trends.length : FALLBACK_TRENDS.length) >
              4 && (
                <>
                  <button
                    ref={trendPrevRef}
                    type="button"
                    className="trend-swiper-prev !absolute !start-0 !top-1/2 !z-20 !m-0 !flex !h-11 !w-11 !-translate-y-1/2 !items-center !justify-center !rounded-full !border-0 !bg-[#1F6F6B] !text-white !shadow-md md:!-start-4"
                    aria-label={t("home.trendScoutSection.prevAria", {
                      defaultValue: "Previous trend",
                    })}
                  >
                    <i className="bi bi-chevron-left rtl:rotate-180 text-sm" />
                  </button>
                  <button
                    ref={trendNextRef}
                    type="button"
                    className="trend-swiper-next !absolute !end-0 !top-1/2 !z-20 !m-0 !flex !h-11 !w-11 !-translate-y-1/2 !items-center !justify-center !rounded-full !border-0 !bg-[#1F6F6B] !text-white !shadow-md md:!-end-4"
                    aria-label={t("home.trendScoutSection.nextAria", {
                      defaultValue: "Next trend",
                    })}
                  >
                    <i className="bi bi-chevron-right rtl:rotate-180 text-sm" />
                  </button>
                </>
              )}
          </motion.div>
        </div>
      </section>
      {/* trend-scout-section-end */}
      {/* experts-section-start */}
      <section
        id="experts"
        className="w-full overflow-hidden bg-[var(--accent-beige)] px-[40px] py-[80px] max-[991px]:px-[15px] max-[991px]:py-[30px] max-[767px]:px-[15px] max-[767px]:py-[30px] 
        max-[480px]:px-[15px] max-[480px]:py-[30px]"
      >
        <div className="w-full">
          {/* Section Heading */}
          <div className="mb-12 max-[480px]:mb-5">
            {/* Tag */}
            <motion.span
              initial={{ opacity: 0, y: -10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: false, amount: 0.3 }}
              transition={{ duration: 0.6, delay: 0, ease: "easeOut" }}
              className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#d7e1de] bg-primary-shadow px-[15px] py-[5px] text-[12px] font-bold uppercase tracking-[1.5px] text-primary-brand"
            >
              <span className="h-[7px] w-[7px] rounded-full bg-primary-brand" />
              {t("home.experts.tag", { defaultValue: "Meet The Specialists" })}
            </motion.span>

            <Link to={user ? "/experts" : "/onboarding"} className="block no-underline">
              <motion.h2
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: false, amount: 0.3 }}
                transition={{ duration: 0.65, delay: 0.15, ease: "easeOut" }}
                className="mb-3 text-[30px] font-extrabold leading-[40px] tracking-[0.5px] text-black max-[480px]:text-[20px] max-[480px]:leading-[30px]"
              >
                {t("home.experts.title", {
                  defaultValue: "Talk To A Real Style Expert",
                })}
              </motion.h2>
            </Link>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: false, amount: 0.3 }}
              transition={{ duration: 0.65, delay: 0.3, ease: "easeOut" }}
              className="flex items-center justify-between gap-8 max-[767px]:flex-col max-[767px]:items-start max-[480px]:gap-4"
            >
              <p className="max-w-[620px] text-[16px] leading-[26px] font-semibold text-text-brand max-[480px]:text-[14px] max-[480px]:leading-[24px]">
                {t("home.experts.description", {
                  defaultValue:
                    "Book a 1:1 session with a certified DressApp stylist whenever the AI needs a human, editorial finishing touch.",
                })}
              </p>

              <Link
                to={user ? "/experts" : "/onboarding"}
                className="inline-flex shrink-0 items-center justify-center rounded-[50px] bg-[var(--primary-color)] px-[30px] py-[15px] text-[14px] font-bold leading-[24px] text-white no-underline shadow-[var(--primary-shadow)] transition-smooth hover:-translate-y-[2px] hover:bg-[var(--primary-hover)] hover:text-white hover:shadow-[0_8px_24px_rgba(31,92,69,0.25)]"
              >
                {t("home.experts.viewAll", {
                  defaultValue: "View All Experts",
                })}
                <i className="fa-solid fa-arrow-right ms-2 rtl:rotate-180" />
              </Link>
            </motion.div>
          </div>

          {/* Real Approved Experts Grid (no mock professionals) */}
          {liveExperts.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: false, amount: 0.2 }}
              transition={{ duration: 0.7, delay: 0.2, ease: "easeOut" }}
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              {liveExperts.map((expert, i) => {
                const avatarSrc = resolveMediaUrl(
                  expert.face_photo_url || expert.avatar_url
                );
                const rawRole =
                  expert.professional?.profession ||
                  expert.specialty ||
                  "";
                const roleKey = rawRole.toLowerCase().trim().replace(/[\s-]+/g, "_");
                const role = rawRole
                  ? t(`experts.professions.${roleKey}`, { defaultValue: rawRole })
                  : t("home.experts.roles.seniorFashionStylist", {
                      defaultValue: "Fashion Stylist",
                    });
                const rawBio =
                  expert.professional?.business?.description ||
                  expert.bio ||
                  "";
                const bio =
                  rawBio.trim().toLowerCase().replace(/\.+$/, "") ===
                  "help users take their first steps into dressapp world and help solve issues"
                    ? t("experts.descriptions.dressapp_advisor", { defaultValue: rawBio })
                    : rawBio;
                const city =
                  expert.location_summary?.city ||
                  expert.address?.city ||
                  expert.city ||
                  "";
                const country =
                  expert.location_summary?.country ||
                  expert.address?.country ||
                  expert.country ||
                  "";
                const locationText = [city, country].filter(Boolean).join(", ");

                return (
                  <motion.div
                    key={expert.id || i}
                    initial={{ opacity: 0, y: 30 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: false, amount: 0.3 }}
                    transition={{ duration: 0.5, delay: i * 0.1, ease: "easeOut" }}
                  >
                    <div className="group h-full rounded-[18px] border border-border bg-white p-6 text-center shadow-[0_15px_35px_-18px_rgba(23,20,15,0.3)] transition-smooth hover:-translate-y-[5px] hover:shadow-[0_20px_45px_rgba(23,20,15,0.12)]">
                      {/* Avatar */}
                      <div className="relative mx-auto mb-5 h-[105px] w-[105px]">
                        {avatarSrc ? (
                          <img
                            src={avatarSrc}
                            alt={expert.display_name || ""}
                            className="h-full w-full rounded-full object-cover ring-4 ring-[var(--primary-shadow)]"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center rounded-full bg-[var(--primary-shadow)] text-2xl font-bold text-[var(--primary-color)] ring-4 ring-[var(--primary-shadow)]">
                            {(expert.display_name || "?").charAt(0).toUpperCase()}
                          </div>
                        )}

                        <span className="absolute bottom-0 end-0 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-[var(--primary-color)] text-white shadow-[0_4px_10px_rgba(0,0,0,0.15)]">
                          <i className="bi bi-patch-check-fill text-[13px]" />
                        </span>
                      </div>

                      <h4 className="m-0 mb-2 text-[17px] font-black text-[var(--dark-color)]">
                        {expert.display_name}
                      </h4>

                      <span className="inline-flex rounded-full bg-[var(--primary-shadow)] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.05em] text-[var(--primary-color)]">
                        {role}
                      </span>

                      {locationText && (
                        <div className="mt-3 text-[12px] font-medium text-[var(--text-color)]">
                          {locationText}
                        </div>
                      )}

                      {bio && (
                        <p className="my-4 text-[13px] font-medium leading-[22px] text-[var(--text-color)]">
                          {bio}
                        </p>
                      )}

                      <Link
                        to={user ? "/experts" : "/onboarding"}
                        className="mt-2 inline-flex items-center justify-center gap-2 rounded-[50px] border border-[var(--primary-color)] bg-white px-5 py-2.5 text-[12px] font-bold text-[var(--primary-color)] no-underline transition-smooth hover:-translate-y-[2px] hover:bg-[var(--primary-color)] hover:text-white"
                      >
                        {t("home.experts.bookSession", {
                          defaultValue: "Book Session",
                        })}
                        <i className="bi bi-arrow-right rtl:rotate-180" />
                      </Link>
                    </div>
                  </motion.div>
                );
              })}
            </motion.div>
          )}
        </div>
      </section>
      {/* experts-section-end */}
      <div className="">
        <AdTicker placement="home-footer" className="-mx-4 sm:-mx-6 lg:-mx-8" />
      </div>
    </>
  );
}
