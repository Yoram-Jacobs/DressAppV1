import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { SourceTagBadge } from '@/components/SourceTagBadge';
import { MapPin, CheckCircle2, Clock, XCircle, Package, Receipt, Search, X, Ruler } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { StreamingProgressChip } from '@/components/StreamingProgressChip';
import { api } from '@/lib/api';
import { bestImageUrl } from '@/lib/itemImage';
import { labelForCategory, labelForSource, labelForIntent, labelForCondition } from '@/lib/taxonomy';
import { getSearchNeedles } from '@/lib/fashionSynonyms';

import { useLocation as useAppLocation } from '@/lib/location';
import { useAuth } from '@/lib/auth';
import {
  browseStore,
  myListingsStore,
  transactionsStore,
} from "@/lib/marketplaceStore";
import { useMarketplaceProgress } from "@/lib/useMarketplaceProgress";
import { useLocalStorageSync } from "@/lib/useLocalStorageSync";
import { usePinchGridDensity, PinchDensityControl, PinchFeedbackBadge } from "@/hooks/usePinchGridDensity";
import { useCachedList } from "@/lib/createCachedStore";
import { toast } from "sonner";
import market5 from "@/assets/img/market5.webp";
import ClosetBanner from "../assets/img/inner6.webp";
import { PageHeroBanner } from '@/components/ui/PageHeroBanner';
import { formatCurrency } from '@/lib/currency';
import { getCardFitBadge } from '@/lib/fitCompatibility';
const fmt = (cents, cur = "USD") => formatCurrency(cents, cur);

// Status → color/icon mapping shared by the inline transactions table
// (mirrors the standalone Transactions page styling so both surfaces
// read as one consistent design).
const STATUS_TONE = {
  pending: 'bg-amber-100 text-amber-900 border-amber-200',
  completed: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  accepted: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  shipped: 'bg-sky-100 text-sky-900 border-sky-200',
  paid: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  denied: 'bg-rose-100 text-rose-900 border-rose-200',
  cancelled: 'bg-rose-100 text-rose-900 border-rose-200',
  refunded: 'bg-slate-100 text-slate-800 border-slate-200',
  failed: 'bg-rose-100 text-rose-900 border-rose-200',
};

const STATUS_ICON = {
  pending: Clock,
  completed: CheckCircle2,
  accepted: CheckCircle2,
  shipped: Package,
  paid: CheckCircle2,
  denied: XCircle,
  cancelled: XCircle,
  refunded: Receipt,
  failed: XCircle,
};

// Marketplace filter dropdown.
//
// Replaced the catch-all "Shared" with the three concrete marketplace
// modes so users can drill straight to "Just show me items For sale"
// or "Just show me Donations".
//
// Values in {Retail} key on listing.source; values in
// {for_sale, swap, donate} key on listing.mode (where ``for_sale`` →
// ``mode=sell`` on the wire).
const SOURCES = ["all", "for_sale", "swap", "donate", "rent", "Retail"];
const _INTENT_VALUES = new Set(["for_sale", "swap", "donate", "rent"]);
const _INTENT_TO_MODE = {
  for_sale: "sell",
  swap: "swap",
  donate: "donate",
  rent: "rent",
};
const CATEGORIES = [
  "all",
  "base_layer",
  "mid_layer",
  "outer_layer",
  "bottom",
  "shoes",
  "accessory",
  "dress",
];
const RADIUS_OPTIONS = ["any", "5", "25", "50", "200"];

const INITIAL_FILTERS = { source: "all", category: "all", radius: "any", search: "", fitsMe: false };

function MarketplaceItemImage({ item, t }) {
  const [hasError, setHasError] = useState(false);
  const src = !hasError ? bestImageUrl(item) : null;

  if (src) {
    return (
      <img
        src={src}
        alt={item.title}
        onError={() => setHasError(true)}
        className="w-full h-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.08]"
      />
    );
  }

  return (
    <div className="w-full h-full flex flex-col gap-1.5 justify-center items-center text-text-brand">
      <i className="fa-solid fa-image text-[22px]"></i>
      <span className="text-[12px] font-semibold">
        {t("market.noImage", { defaultValue: "No image" })}
      </span>
    </div>
  );
}

export default function Marketplace() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const loc = useAppLocation();
  const [rawFilters, setFilters] = useLocalStorageSync(
    "dressapp.marketplace.filters",
    INITIAL_FILTERS,
  );
  const filters =
    rawFilters && typeof rawFilters === "object" && !Array.isArray(rawFilters)
      ? { ...INITIAL_FILTERS, ...rawFilters }
      : INITIAL_FILTERS;

  const [activeTab, setActiveTab] = useLocalStorageSync(
    "dressapp.marketplace.activeTab",
    "browse",
  );

  const MARKET_GRID_CLASSES = {
    1: "grid-cols-1 gap-4 max-w-xl mx-auto",
    2: "grid-cols-1 sm:grid-cols-2 gap-4",
    3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-4",
    4: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3",
  };

  const {
    density: marketDensity,
    setDensity: setMarketDensity,
    currentGridClass: marketGridClass,
    activeFeedback: marketFeedback,
    pinchProps: marketPinchProps,
  } = usePinchGridDensity({
    key: "dressapp.marketplace.gridDensity",
    defaultDensity: 3,
    minDensity: 1,
    maxDensity: 4,
    gridClasses: MARKET_GRID_CLASSES,
  });

  // Stable params object — keyed inputs to the cached browse store.
  // Mirrors the original wire-shape decisions: classic source values
  // (Retail) hit ``?source=…`` while the new intent values
  // (for_sale/swap/donate) hit ``?mode=…``. Geo coords are attached
  // when available so the server can rank by proximity; the radius
  // filter is honoured only when explicitly chosen.
  const browseParams = useMemo(() => {
    const params = {};
    if (filters.source === "Retail") {
      params.source = "Retail";
    } else if (_INTENT_VALUES.has(filters.source)) {
      params.mode = _INTENT_TO_MODE[filters.source];
    }
    if (filters.category !== "all") params.category = filters.category;
    if (filters.fitsMe && user?.id) params.fits_me = true;
    if (filters.search && filters.search.trim()) {
      let s = filters.search.trim();
      if (s.startsWith("#")) s = s.slice(1).trim();
      if (s) params.search = s;
    }
    if (loc?.coords?.lat != null && loc?.coords?.lng != null) {
      params.lat = loc.coords.lat;
      params.lng = loc.coords.lng;
      if (filters.radius !== "any") params.radius_km = Number(filters.radius);
    }
    return params;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    filters.source,
    filters.category,
    filters.fitsMe,
    filters.radius,
    filters.search,
    user?.id,
    loc?.coords?.lat,
    loc?.coords?.lng,
  ]);

  const { items, loading, refreshing } = useCachedList(
    browseStore,
    browseParams,
    {
      // Phase Z2.4 — opt out of the cached store's JSON revalidation
      // because the streaming useEffect below populates the same slot
      // via ``upsertItem`` as items arrive. If we let ``useCachedList``
      // fire its own ``ensure(filters)``, we'd race the JSON fetcher
      // against the NDJSON stream into the same slot.
      revalidateOnMount: false,
    },
  );
  // ``refreshing`` lets us hint that a stale-while-revalidate refresh
  // is in flight without blanking the grid; we don't render a spinner
  // for it today but the value is exposed for future polish.
  void refreshing;

  // Filter items by search keyword and tags client-side for zero-latency response
  const displayItems = useMemo(() => {
    if (!filters.search || !filters.search.trim()) return items || [];
    const needles = getSearchNeedles(filters.search);
    if (needles.length === 0) return items || [];
    return (items || []).filter((it) => {
      const tagsStr = Array.isArray(it?.tags) ? it.tags.join(" ") : (it?.tags || "");
      const culturalTagsStr = Array.isArray(it?.cultural_tags) ? it.cultural_tags.join(" ") : (it?.cultural_tags || "");
      const haystack = [
        it?.title,
        it?.brand,
        it?.category,
        it?.description,
        tagsStr,
        culturalTagsStr,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return needles.some((n) => haystack.includes(n));
    });
  }, [items, filters.search]);

  // Phase Z2.4 — progressive browse via NDJSON stream. Items appear
  // as the server emits them, instead of all-at-once at the end of
  // a JSON round-trip. The store handles abort-on-filter-change for
  // us; we just kick a new stream every time ``browseParams`` flips.
  // The grid stays subscribed via ``useCachedList`` above, so each
  // ``upsertItem`` call inside the stream triggers a paint of one
  // more card.
  const { browse: browseProgress, streamBrowse } = useMarketplaceProgress();
  useEffect(() => {
    // Keep existing listings on frontend if browseStore already holds fresh items
    const existing = browseStore.get(browseParams);
    if (
      existing &&
      browseStore.isFresh(existing) &&
      existing.items &&
      existing.items.length > 0
    ) {
      return;
    }

    let cancelled = false;
    const ac = new AbortController();
    (async () => {
      try {
        await streamBrowse(browseParams, { signal: ac.signal });
      } catch (err) {
        if (!cancelled) {
          // Surface only non-abort errors. Aborts are expected when
          // the user changes filters quickly.
          if (err?.name !== "AbortError") {
            // eslint-disable-next-line no-console
            console.warn("Marketplace browse stream failed", err);
          }
        }
      }
    })();
    return () => {
      cancelled = true;
      ac.abort();
    };
    // ``streamBrowse`` is stable across renders (bound singleton).
    // Re-run when the stable filter key changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(browseParams)]);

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
            max-[480px]:px-[15px] max-[480px]:py-[30px]"
          >
            <div className="max-w-[520px]">
              {/* Title */}
              <h1
                className="
                    m-0 mb-5
                    text-[40px] leading-[50px]
                    font-bold
                    tracking-normal
                    text-white
                     max-[767px]:text-[30px]
                max-[480px]:text-[20px]
                max-[480px]:leading-[30px]
                max-[480px]:mb-3
                  "
              >
                {t("market.title")}-{t("market.hero")}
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
                {t("market.heroSubtitle", {
                  defaultValue:
                    "Discover pre-loved fashion, list your wardrobe, or connect with nearby buyers and sellers. Shop smarter, earn from your closet, and embrace sustainable style—all in one marketplace.",
                })}
              </p>
              <div className="">
                <Link
                  to="/market/create"
                  data-testid="marketplace-create-listing"
                  className="inline-flex items-center justify-center bg-[var(--primary-color)] text-white border-none rounded-full px-[22px] py-[15px] text-[13px] font-bold leading-none transition-all duration-300 hover:bg-[var(--primary-hover)] hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(31,92,69,0.25)]"
                >
                  <i className="fa-solid fa-plus me-2"></i>
                  {t("market.createListing")}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </PageHeroBanner>
      <section className="px-[40px] py-[40px] bg-[var(--accent-beige)] max-[991px]:px-[15px] max-[991px]:py-[30px]
            max-[767px]:px-[15px] max-[767px]:py-[30px]
            max-[480px]:px-[15px] max-[480px]:py-[30px]">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList
            data-testid="marketplace-tabs"
            className="inline-flex items-center gap-1 p-[5px] bg-white rounded-full my-5 flex-wrap max-[480px]:rounded-[12px] max-[480px]:mt-0"
          >
            <TabsTrigger
              value="browse"
              data-testid="marketplace-tab-browse"
              className="group inline-flex items-center gap-[7px] px-5 py-[10px] rounded-full text-[12px] font-bold text-[var(--text-color)] bg-transparent border-none transition-all duration-300 cursor-pointer whitespace-nowrap hover:text-[var(--primary-color)] hover:bg-[var(--primary-shadow)] data-[state=active]:!bg-[var(--primary-color)] data-[state=active]:!text-white"
            >
              <i className="fa-solid fa-store text-xs opacity-70 transition-all duration-300 group-data-[state=active]:opacity-100 group-data-[state=active]:text-white"></i>{" "}
              {t("market.browse")}
            </TabsTrigger>
            <TabsTrigger
              value="mine"
              data-testid="marketplace-tab-mine"
              className="group inline-flex items-center gap-[7px] px-5 py-[10px] rounded-full text-[12px] font-bold text-[var(--text-color)] bg-transparent border-none transition-all duration-300 cursor-pointer whitespace-nowrap hover:text-[var(--primary-color)] hover:bg-[var(--primary-shadow)] data-[state=active]:!bg-[var(--primary-color)] data-[state=active]:!text-white"
            >
              <i className="fa-solid fa-shirt text-xs opacity-70 transition-all duration-300 group-data-[state=active]:opacity-100 group-data-[state=active]:text-white"></i>{" "}
              {t("market.myListings")}
            </TabsTrigger>
            <TabsTrigger
              value="tx"
              data-testid="marketplace-tab-transactions"
              className="group inline-flex items-center gap-[7px] px-5 py-[10px] rounded-full text-[12px] font-bold text-[var(--text-color)] bg-transparent border-none transition-all duration-300 cursor-pointer whitespace-nowrap hover:text-[var(--primary-color)] hover:bg-[var(--primary-shadow)] data-[state=active]:!bg-[var(--primary-color)] data-[state=active]:!text-white"
            >
              <i className="fa-solid fa-receipt text-xs opacity-70 transition-all duration-300 group-data-[state=active]:opacity-100 group-data-[state=active]:text-white"></i>{" "}
              {t("market.transactionsTab")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="browse">
            <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4 items-start">
              <div className="min-w-0">
                <div className="bg-white border border-border rounded-[12px] p-4 shadow-[0_8px_24px_rgba(20,30,25,0.05)]">
                  <div className="flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-[0.06em] text-[var(--dark-color)] pb-[14px] mb-4 border-b border-[#eee]">
                    <i className="fa-solid fa-sliders text-[var(--primary-color)] text-[13px]"></i>{" "}
                    {t("market.filters", { defaultValue: "Filters" })}
                  </div>

                  <div className="mb-4">
                    <label className="text-[14px] font-semibold mb-[8px] text-text-brand block">
                      {t("market.search", { defaultValue: "Search & Tags" })}
                    </label>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted h-4 w-4" />
                      <Input
                        value={filters.search}
                        onChange={(e) =>
                          setFilters((f) => ({ ...f, search: e.target.value }))
                        }
                        placeholder={t("market.searchPlaceholder", {
                          defaultValue: "Search title, brand, #tags...",
                        })}
                        className="pl-9 pr-8 h-9 text-xs"
                      />
                      {filters.search ? (
                        <button
                          type="button"
                          aria-label={t('common.clear', { defaultValue: 'Clear' })}
                          onClick={() => setFilters((f) => ({ ...f, search: "" }))}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 min-w-[24px] min-h-[24px] inline-flex items-center justify-center text-text-muted hover:text-text-primary p-0.5"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="mb-4">
                    <label className="text-[14px] font-semibold mb-[8px] text-text-brand block">
                      {t("market.sourceFilter", { defaultValue: t("market.source", { defaultValue: "Source" }) })}
                    </label>
                    <Select
                      value={SOURCES.includes(filters.source) ? filters.source : "all"}
                      onValueChange={(v) =>
                        setFilters((f) => ({ ...f, source: v }))
                      }
                    >
                      <SelectTrigger
                        className=""
                        data-testid="market-source-select"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SOURCES.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s === "all"
                              ? t("taxonomy.source.all", {
                                defaultValue: "All sources",
                              })
                              : _INTENT_VALUES.has(s)
                                ? labelForIntent(s, t)
                                : labelForSource(s, t)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="mb-4">
                    <label className="text-[14px] font-semibold mb-[8px] text-text-brand block">
                      {t("market.categoryFilter", { defaultValue: t("market.category", { defaultValue: "Category" }) })}
                    </label>
                    <Select
                      value={CATEGORIES.includes(filters.category) ? filters.category : "all"}
                      onValueChange={(v) =>
                        setFilters((f) => ({ ...f, category: v }))
                      }
                    >
                      <SelectTrigger
                        className=""
                        data-testid="market-category-select"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CATEGORIES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {labelForCategory(c, t)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="mb-4">
                    <button
                      type="button"
                      data-testid="market-fits-me-toggle"
                      onClick={() => {
                        if (!user) {
                          toast.info(
                            t("market.fitsMeSignIn", {
                              defaultValue: "Sign in and add your body measurements in Profile to filter by fit.",
                            })
                          );
                          return;
                        }
                        setFilters((f) => ({ ...f, fitsMe: !f.fitsMe }));
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                        filters.fitsMe && user
                          ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                          : "bg-white text-[var(--primary-color)] border-[rgba(31,92,69,0.25)] hover:bg-[var(--primary-shadow)]"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Ruler className="h-3.5 w-3.5" />
                        <span>{t("market.fitsMeFilter", { defaultValue: "Fits Me" })}</span>
                      </span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-extrabold ${
                          filters.fitsMe && user
                            ? "bg-white/20 text-white"
                            : "bg-[var(--primary-shadow)] text-[var(--primary-color)]"
                        }`}
                      >
                        {filters.fitsMe && user
                          ? t("common.on", { defaultValue: "ON" })
                          : t("common.off", { defaultValue: "OFF" })}
                      </span>
                    </button>
                  </div>

                  <div className="mb-0">
                    <label className="text-[14px] font-semibold mb-[8px] text-text-brand block">
                      {t("market.distance", { defaultValue: "Distance" })}
                    </label>
                    {loc?.coords ? (
                      <Select
                        value={filters.radius}
                        onValueChange={(v) =>
                          setFilters((f) => ({ ...f, radius: v }))
                        }
                      >
                        <SelectTrigger
                          className=""
                          data-testid="market-radius-select"
                        >
                          <MapPin className="h-3.5 w-3.5 me-1 text-[hsl(var(--accent))]" />
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {RADIUS_OPTIONS.map((r) => (
                            <SelectItem key={r} value={r}>
                              {r === "any"
                                ? t("market.anyDistance")
                                : t("market.radiusKm", { km: r })}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Badge
                        variant="outline"
                        className="inline-flex items-center text-[11px] px-3 py-2 rounded-full bg-[var(--primary-shadow)] border border-[rgba(31,92,69,0.15)] text-[var(--primary-color)] w-full"
                        data-testid="market-location-hint"
                      >
                        <MapPin className="h-3 w-3 me-1" />
                        {t("market.needLocationForNearby")}
                      </Badge>
                    )}
                  </div>

                  {(filters.source !== "all" ||
                    filters.category !== "all" ||
                    filters.radius !== "any" ||
                    Boolean(filters.fitsMe) ||
                    Boolean(filters.search)) && (
                      <button
                        type="button"
                        className="w-full mt-[18px] p-[10px] border border-dashed border-[rgba(31,92,69,0.35)] bg-transparent rounded-xl text-[var(--primary-color)] text-xs font-extrabold cursor-pointer transition-all duration-300 hover:bg-[var(--primary-shadow)]"
                        onClick={() => setFilters(INITIAL_FILTERS)}
                      >
                        {t("market.clearFilters", {
                          defaultValue: "Clear all filters",
                        })}
                      </button>
                    )}
                </div>
              </div>
              <div className="min-w-0">
                {!loading && displayItems.length > 0 && (
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-xs font-semibold text-muted-foreground">
                      {displayItems.length} {t("market.items", { defaultValue: "items" })}
                    </span>
                    <PinchDensityControl
                      density={marketDensity}
                      setDensity={setMarketDensity}
                      min={1}
                      max={4}
                      labels={{ 1: "1x", 2: "2x", 3: "3x", 4: "4x" }}
                    />
                  </div>
                )}
                {!loading && displayItems.length > 0 && (
                  <div
                    className={`grid transition-all duration-200 ${marketGridClass}`}
                    data-testid="marketplace-grid"
                    {...marketPinchProps}
                  >
                    <PinchFeedbackBadge
                      activeDensity={marketFeedback}
                      labels={{
                        1: "1 Column (Large)",
                        2: "2 Columns (Standard)",
                        3: "3 Columns (Compact)",
                        4: "4 Columns (Dense)",
                      }}
                    />
                    {displayItems.map((l) => {
                      const fitBadge =
                        user && l.seller_id !== user.id ? getCardFitBadge(l, t) : null;
                      return (
                      <div key={l.id}>
                        <Link
                          to={`/market/${l.id}`}
                          className="block no-underline text-inherit h-full"
                          data-testid="marketplace-item-card"
                        >
                          <div className="group rounded-[12px] overflow-hidden border border-border shadow-sm bg-white h-full transition-smooth hover:-translate-y-1 hover:shadow-md hover:border-primary-brand">
                            <div className="relative aspect-square overflow-hidden bg-[#ddd]">
                              <MarketplaceItemImage item={l} t={t} />
                              <div className="absolute top-2.5 left-2.5 z-[2] [&>*]:!bg-[var(--primary-color)] [&>*]:!text-white [&>*]:!font-extrabold [&>*]:!text-[9px] [&>*]:!px-2.5 [&>*]:!py-1.5 [&>*]:!rounded-full [&>*]:!border-none">
                                <SourceTagBadge
                                  source={l.source}
                                  mode={l.mode}
                                />
                              </div>
                              {fitBadge && (
                                <span
                                  data-testid="marketplace-card-fit-badge"
                                  className={`absolute top-2.5 right-2.5 z-[2] text-[9px] font-extrabold px-2 py-1 rounded-full shadow-sm ${
                                    fitBadge.tone === "match"
                                      ? "bg-emerald-600 text-white"
                                      : fitBadge.tone === "close"
                                      ? "bg-amber-500 text-white"
                                      : "bg-rose-600/90 text-white"
                                  }`}
                                >
                                  {fitBadge.label}
                                </span>
                              )}
                              {l.condition && (
                                <span className="absolute bottom-2.5 right-2.5 z-[2] bg-white text-[var(--primary-color)] text-[10px] font-extrabold px-2.5 py-1.5 rounded-full">
                                  {labelForCondition(l.condition, t)}
                                </span>
                              )}
                            </div>
                            <div className="p-[15px]">
                              <div className="flex items-center justify-between mb-[5px]">
                                {l.brand && (
                                  <span className="text-[10px] font-extrabold text-[var(--primary-color)] uppercase tracking-[0.08em]">
                                    {l.brand}
                                  </span>
                                )}
                                {l.size && (
                                  <span className="text-[10px] font-extrabold text-[#666] uppercase tracking-[0.5px]">
                                    {t("addItem.size")} {l.size}
                                  </span>
                                )}
                              </div>
                              <h2 className="text-sm font-bold leading-5 mb-[5px] text-black line-clamp-1">
                                {l.title}
                              </h2>
                              {((Array.isArray(l.tags) && l.tags.length > 0) || (Array.isArray(l.cultural_tags) && l.cultural_tags.length > 0)) && (
                                <div className="flex flex-wrap gap-1 mt-1 mb-2">
                                  {(Array.isArray(l.tags) ? l.tags : []).slice(0, 3).map((tag, idx) => (
                                    <span
                                      key={`tag-${idx}`}
                                      className="inline-flex items-center text-[9px] px-1.5 py-0.5 rounded-full bg-stone-100 text-stone-600 font-medium"
                                    >
                                      #{tag}
                                    </span>
                                  ))}
                                  {(Array.isArray(l.cultural_tags) ? l.cultural_tags : []).slice(0, 2).map((ctag, idx) => (
                                    <span
                                      key={`ctag-${idx}`}
                                      className="inline-flex items-center text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium"
                                    >
                                      #{ctag}
                                    </span>
                                  ))}
                                  {((Array.isArray(l.tags) ? l.tags.length : 0) + (Array.isArray(l.cultural_tags) ? l.cultural_tags.length : 0) > 5) && (
                                    <span className="text-[9px] text-stone-600 self-center">
                                      +{((Array.isArray(l.tags) ? l.tags.length : 0) + (Array.isArray(l.cultural_tags) ? l.cultural_tags.length : 0)) - 5}
                                    </span>
                                  )}
                                </div>
                              )}
                              <div className="flex items-center justify-between mb-0">
                                <span className="text-[18px] font-black text-[var(--primary-color)] tracking-[-0.3px]">
                                  {fmt(
                                    l.financial_metadata?.list_price_cents,
                                    l.financial_metadata?.currency ||
                                    l.currency,
                                  )}
                                  {l.mode === "rent" && (
                                    <span className="text-[11px] font-semibold text-[var(--text-color)] ml-0.5">
                                      /{t("common.day")}
                                    </span>
                                  )}
                                </span>
                                <span className="text-[8px] font-extrabold text-[var(--primary-color)] bg-[var(--primary-shadow)] px-[9px] py-1 rounded-full whitespace-nowrap">
                                  {t("market.netShort", {
                                    amount: fmt(
                                      l.financial_metadata
                                        ?.estimated_seller_net_cents,
                                      l.financial_metadata?.currency ||
                                      l.currency,
                                    ),
                                  })}
                                </span>
                              </div>
                              {typeof l.distance_km === "number" && (
                                <div className="flex items-center gap-1 text-[11px] font-semibold text-[#9a9a94] pb-1">
                                  <MapPin size={12} />
                                  {t("market.distanceKmAway", {
                                    km: l.distance_km,
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        </Link>
                      </div>
                      );
                    })}
                  </div>
                )}
                {(loading ||
                  (browseProgress.running && displayItems.length === 0)) && (
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                      {Array.from({ length: 8 }).map((_, i) => (
                        <div key={i}>
                          <Skeleton className="aspect-[4/3] w-full rounded-[12px]" />
                        </div>
                      ))}
                    </div>
                  )}
                {!loading && !browseProgress.running && displayItems.length === 0 && (
                  <div
                    className="border-0 rounded-xl bg-white shadow-[0_12px_35px_rgba(27,45,35,0.06)]"
                    data-testid="marketplace-empty-state"
                  >
                    <div className="p-20">
                      <div className="relative flex items-center justify-center mb-5">
                        <img src={market5} alt="" aria-hidden="true" className="h-[250px] object-cover" />
                      </div>
                      <div className="flex justify-center items-center">
                        <div className="text-center">
                          <h2 className="mb-[5px] text-black text-[30px] font-bold leading-10">
                            {t("market.noMatching")}
                          </h2>
                          <p className="max-w-[560px] mx-auto mt-[14px] mb-6 text-[#686f6b] text-[14px] leading-[1.65]">
                            {t("market.noMatchingSub")}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </TabsContent>
          <TabsContent value="mine">
            <MyListings />
          </TabsContent>
          <TabsContent value="tx">
            <InlineTransactions />
          </TabsContent>
        </Tabs>
      </section>
    </>
  );
}
// my-listings tab content
function MyListings() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [removingId, setRemovingId] = useState(null);
  // Phase Z2.4 — backfill now streams. ``syncing`` derives from the
  // shared progress snapshot so multi-tab / repeated clicks behave
  // consistently.
  const { backfill: backfillProgress, streamBackfill } =
    useMarketplaceProgress();
  const syncing = !!backfillProgress.running;
  // Filter object that drives the cached store. The same shape was
  // used in the prewarm at AppLayout boot — passing the exact same
  // ``{seller_id}`` here means the page paints from cache instantly.
  const sellerFilters = useMemo(
    () => (user?.id ? { seller_id: user.id } : null),
    [user?.id],
  );
  // useCachedList tolerates a missing user (filters=null short-circuits
  // to an empty cache slot) so we don't have to gate the hook call.
  const { items, loading } = useCachedList(
    myListingsStore,
    sellerFilters || {},
    {
      revalidateOnMount: !!sellerFilters,
    },
  );
  // Hard-delete the listing AND reset the linked closet item back to
  // private/own (handled atomically on the backend). The closet card
  // flips to "Private" on next render so the user gets immediate
  // feedback that the item is no longer on the marketplace.
  const removeListing = async (l) => {
    if (
      !window.confirm(
        t("market.confirmRemoveListing", {
          defaultValue: `Remove "${l.title}" from the marketplace?`,
        }),
      )
    )
      return;
    setRemovingId(l.id);
    try {
      await api.deleteListing(l.id);
      toast.success(
        t("market.listingRemoved", {
          defaultValue: "Removed from marketplace",
        }),
      );
      // Optimistic local removal in the cache so the UI flips
      // immediately. Browse cache may also show this listing, so we
      // invalidate it for a quiet refetch on next visit.
      if (sellerFilters) myListingsStore.removeItem(sellerFilters, l.id);
      browseStore.invalidate();
    } catch (err) {
      toast.error(
        err?.response?.data?.detail ||
        t("market.removeFailed", {
          defaultValue: "Could not remove listing",
        }),
      );
    } finally {
      setRemovingId(null);
    }
  };
  // One-shot rescue for users whose closet items have a
  // marketplace_intent set (swap/donate/for_sale) but never made it
  // to the marketplace — typically because they pre-date the
  // auto-list pipeline.
  //
  // Phase Z2.4 — streams per-candidate progress so the chip ticks
  // "Listed 12/47 · Skipped 2" live instead of showing a blank
  // "Syncing…" spinner for a multi-second batch. Idempotent on the
  // server, so re-running is safe; the new streaming endpoint
  // invalidates both caches itself on completion (see
  // ``marketplaceStore.streamBackfill``), so the page sees fresh
  // data on the next render without an explicit refetch here.
  const syncMarketplace = async () => {
    // Track failures so we can surface a per-item toast at the end
    // without making the chip itself responsible for error noise.
    const failureMessages = [];
    try {
      const done = await streamBackfill({
        onItem: (ev) => {
          if (ev?.status === "failed" && ev?.title) {
            failureMessages.push(`${ev.title}: ${ev.error || "failed"}`);
          }
        },
      });
      if (!done) return; // already running — no-op
      const candidates = done.candidates || 0;
      const created = done.created || 0;
      const skipped = done.skipped || 0;
      const synced = done.source_synced || 0;
      if (candidates === 0) {
        toast.info(
          t("market.syncNoCandidates", {
            defaultValue:
              "Nothing to sync — no closet items have a marketplace intent set.",
          }),
        );
      } else if (created === 0 && synced === 0 && skipped === candidates) {
        // Pure no-op rerun — keep the UX quiet.
        toast.info(
          t("market.syncAlreadyDone", {
            defaultValue:
              "Already synced — every candidate is on the marketplace.",
          }),
        );
      } else {
        toast.success(
          t("market.syncDone", {
            defaultValue: `Synced ${candidates} item(s): ${created} listed, ${skipped} already on marketplace${synced ? `, ${synced} re-flagged Shared` : ""}.`,
          }),
        );
      }
      if (failureMessages.length) {
        toast.error(
          t("market.syncSomeFailed", {
            defaultValue: `${failureMessages.length} item(s) couldn't be listed: ${failureMessages[0]}`,
            count: failureMessages.length,
          }),
        );
      }
      // The store's streamBackfill already invalidated both caches,
      // but we force a refetch on the seller view so the new
      // listings appear immediately rather than on the next visit.
      if (sellerFilters) {
        await myListingsStore.ensure(sellerFilters, { force: true });
      }
    } catch (err) {
      toast.error(
        err?.message ||
        t("market.syncFailed", {
          defaultValue: "Could not sync marketplace",
        }),
      );
    }
  };

  if (loading)
    return (
      <div className="py-10 text-[14px] text-text-brand font-semibold">
        {t("market.loading")}
      </div>
    );
  return (
    <div className="space-y-6">
      {/* Heading row: count on the left, contextual sync action on the right */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-[16px] font-bold text-dark-brand">
            {t("market.myListingsCount", {
              count: items.length,
              defaultValue: `${items.length} listing${items.length === 1 ? "" : "s"}`,
            })}
          </span>
          <StreamingProgressChip
            progress={backfillProgress}
            runningLabel={t("market.backfill.running", {
              defaultValue: "Listing closet items… {{n}}/{{total}}",
              n: backfillProgress.scanned || 0,
              total: backfillProgress.total || "?",
            })}
            successLabel={(() => {
              const parts = [];
              if (backfillProgress.created > 0) {
                parts.push(
                  t("market.backfill.created", {
                    defaultValue: "{{n}} listed",
                    n: backfillProgress.created,
                  }),
                );
              }
              if (backfillProgress.skipped > 0) {
                parts.push(
                  t("market.backfill.skipped", {
                    defaultValue: "{{n}} already up",
                    n: backfillProgress.skipped,
                  }),
                );
              }
              if (backfillProgress.source_synced > 0) {
                parts.push(
                  t("market.backfill.synced", {
                    defaultValue: "{{n}} reflagged",
                    n: backfillProgress.source_synced,
                  }),
                );
              }
              return parts.join(" · ");
            })()}
            failureLabel={t("market.backfill.failed", {
              defaultValue: "Couldn’t sync marketplace",
            })}
            hasSuccessChanges={(p) =>
              (p?.created || 0) + (p?.source_synced || 0) > 0 ||
              ((p?.scanned || 0) > 0 && (p?.skipped || 0) > 0)
            }
            testId="market-backfill-chip"
          />
        </div>
        <button
          type="button"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-border bg-white text-[12px] font-semibold text-dark-brand transition-colors cursor-pointer disabled:opacity-50 hover:text-primary-brand transition-smooth"
          onClick={syncMarketplace}
          disabled={syncing}
          data-testid="sync-marketplace-btn"
        >
          <i className={`fa-solid fa-rotate ${syncing ? "fa-spin" : ""}`}></i>
          {syncing
            ? t("market.syncing", { defaultValue: "Syncing…" })
            : t("market.syncMarketplace", { defaultValue: "Sync from closet" })}
        </button>
      </div>
      {items.length === 0 ? (
        <div className="p-16 text-center bg-white rounded-[12px] shadow-sm border border-border">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-primary-shadow flex items-center justify-center text-2xl">
            <i className="fa-solid fa-shirt text-primary-brand"></i>
          </div>
          <h2 className="text-[16px] font-bold text-dark-brand">{t("market.noMyListings")}</h2>
        </div>
      ) : (
        <div
          className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4"
          data-testid="market-my-listings-grid"
        >
          {items.map((l) => (
            <div
              key={l.id}
              className="group rounded-[12px] overflow-hidden border border-border bg-white shadow-sm h-full transition-smooth hover:-translate-y-1 hover:shadow-md hover:border-primary-brand flex flex-col justify-between"
              data-testid={`my-listing-card-${l.id}`}
            >
              <Link to={`/market/${l.id}`} className="block no-underline text-inherit flex-1">
                <div className="relative aspect-square overflow-hidden bg-[#ddd]">
                  <MarketplaceItemImage item={l} t={t} />
                  <div className="absolute top-2.5 left-2.5 z-[2] [&>*]:!bg-[var(--primary-color)] [&>*]:!text-white [&>*]:!font-extrabold [&>*]:!text-[9px] [&>*]:!px-2.5 [&>*]:!py-1.5 [&>*]:!rounded-full [&>*]:!border-none">
                    <SourceTagBadge source={l.source} mode={l.mode} />
                  </div>
                  <span
                    className="absolute bottom-2.5 right-2.5 z-[2] bg-white text-[var(--primary-color)] text-[10px] font-extrabold px-2.5 py-1.5 rounded-full shadow-sm"
                  >
                    {t(`market.status${(l.status || '').charAt(0).toUpperCase()}${(l.status || '').slice(1)}`, {
                      defaultValue: l.status,
                    })}
                  </span>
                </div>
                <div className="p-3 text-center">
                  <h3 className="text-[14px] font-bold text-dark-brand truncate">{l.title}</h3>
                </div>
              </Link>
              <div className="p-3 pt-0 flex justify-center">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs h-8 text-white bg-destructive hover:bg-dark-brand hover:!text-white"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    removeListing(l);
                  }}
                  disabled={removingId === l.id}
                  data-testid={`my-listing-remove-${l.id}`}
                >
                  {removingId === l.id
                    ? t("market.removing", { defaultValue: "Removing…" })
                    : t("market.removeListing", {
                      defaultValue: "Remove listing",
                    })}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
// transactions tab content
function InlineTransactions() {
  const { t } = useTranslation();
  const [tab, setTab] = useLocalStorageSync(
    "dressapp.marketplace.inlineTab",
    "buyer",
  );
  const { items, loading } = useCachedList(
    transactionsStore,
    { role: tab },
    {
      autoRefresh: true,
    },
  );
  return (
    <div className="bg-white border border-border shadow-sm p-5 rounded-[12px]">
      <div className="flex justify-end mb-4">
        <Select value={tab} onValueChange={setTab}>
          <SelectTrigger className="w-48" data-testid="tx-role-select">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="buyer" data-testid="tx-tab-buyer">
              {t("transactions.buyer")}
            </SelectItem>
            <SelectItem value="seller" data-testid="tx-tab-seller">
              {t("transactions.seller")}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      {loading ? (
        <div className="caps-label text-muted-foreground">
          {t("market.loading")}
        </div>
      ) : items.length === 0 ? (
        <div className="text-center p-16">
          <svg
            viewBox="0 0 200 160"
            className="w-[150px] h-auto mx-auto mb-[14px] block"
            xmlns="http://www.w3.org/2000/svg"
          >
            <ellipse
              cx="100"
              cy="140"
              rx="70"
              ry="10"
              fill="var(--accent-beige)"
            />
            <rect
              x="55"
              y="35"
              width="90"
              height="95"
              rx="10"
              fill="#ffffff"
              stroke="rgba(31,92,69,0.18)"
              strokeWidth="2"
            />
            <line
              x1="70"
              y1="58"
              x2="130"
              y2="58"
              stroke="rgba(31,92,69,0.22)"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <line
              x1="70"
              y1="74"
              x2="120"
              y2="74"
              stroke="rgba(31,92,69,0.16)"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <line
              x1="70"
              y1="90"
              x2="125"
              y2="90"
              stroke="rgba(31,92,69,0.16)"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <line
              x1="70"
              y1="106"
              x2="105"
              y2="106"
              stroke="rgba(31,92,69,0.16)"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <circle cx="140" cy="112" r="26" fill="var(--primary-color)" />
            <path
              d="M129 112 L137 120 L152 103"
              stroke="#ffffff"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            <path
              d="M55 45 Q60 20 85 22"
              stroke="rgba(31,92,69,0.12)"
              strokeWidth="3"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M145 40 Q152 18 130 15"
              stroke="rgba(31,92,69,0.12)"
              strokeWidth="3"
              strokeLinecap="round"
              fill="none"
            />
          </svg>
          <h2 className='text-[16px] font-bold text-[var(--dark-color)] mb-[6px]'>{t("market.noTx")}</h2>
          <p className='text-[14px] font-semibold text-[var(--text-color)] max-w-[320px] mx-auto'>
            {tab === "buyer"
              ? t("transactions.emptyBuyerSub", {
                defaultValue: "Items you purchase will show up here.",
              })
              : t("transactions.emptySellerSub", {
                defaultValue: "Items you sell will show up here.",
              })}
          </p>
        </div>
      ) : (
        <div className="rounded-[12px] border border-border overflow-hidden overflow-x-auto" data-testid="tx-list">
          <table className="w-full border-collapse min-w-[720px]">
            <caption className="sr-only">
              {t('transactions.title', { defaultValue: 'Transactions' })}
            </caption>
            <thead>
              <tr className="border-b border-border bg-primary-shadow">
                <th scope="col" className="text-left text-[12px] font-bold uppercase tracking-wide text-text-brand px-4 py-3">
                  {t("transactions.listingCol", { defaultValue: "Listing" })}
                </th>
                <th scope="col" className="text-left text-[12px] font-bold uppercase tracking-wide text-text-brand px-4 py-3">
                  {t("transactions.statusCol", { defaultValue: "Status" })}
                </th>
                <th scope="col" className="text-left text-[12px] font-bold uppercase tracking-wide text-text-brand px-4 py-3">
                  {t("transactions.dateCol", { defaultValue: "Date" })}
                </th>
                <th scope="col" className="text-right text-[12px] font-bold uppercase tracking-wide text-text-brand px-4 py-3">
                  {t("transactions.amountCol", { defaultValue: "Amount" })}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((tx) => {
                const StatusIcon = STATUS_ICON[(tx.status || "").toLowerCase()];
                return (
                  <tr
                    key={tx.id}
                    className="border-b border-border last:border-0 hover:bg-black/[0.015] transition-colors align-middle"
                    data-testid={`tx-row-${tx.id}`}
                  >
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-2.5">
                        <span className="h-8 w-8 rounded-full bg-primary-shadow flex items-center justify-center shrink-0">
                          <Receipt className="h-4 w-4 text-primary-brand" />
                        </span>
                        <span className="font-bold text-sm">
                          #{String(tx.listing_id || tx.id || '').slice(0, 8)}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <Badge
                        variant="outline"
                        className={`text-[11px] gap-1 w-fit ${STATUS_TONE[(tx.status || "").toLowerCase()] || ''}`}
                        data-testid="tx-status-badge"
                      >
                        {StatusIcon && <StatusIcon className="h-3 w-3" />}
                        {tx.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <span className="text-xs font-bold text-text-brand">
                        {tx.created_at
                          ? new Date(tx.created_at).toLocaleDateString(undefined, {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })
                          : "—"}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="font-semibold text-sm">
                        {fmt(tx.financial?.gross_cents, tx.currency)}
                      </div>
                      <div className="text-[10px] font-bold text-text-brand">
                        {t("market.sellerNet")}{" "}
                        {fmt(tx.financial?.seller_net_cents, tx.currency)}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
