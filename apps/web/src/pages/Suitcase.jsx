import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  Briefcase,
  Luggage,
  MapPin,
  Calendar,
  ShoppingBag,
  Store,
  Send,
  Trash2,
  ArrowLeft,
  ArrowLeftRight,
  RefreshCw,
  Archive,
  Sparkles,
  Wand2,
  X,
  Plus,
  AlertTriangle,
  Loader2,
  CheckSquare,
  Square,
  CheckCircle2,
} from 'lucide-react';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { useClosetStore } from "@/lib/useClosetStore";
import { useSuitcaseStore } from "@/lib/useSuitcaseStore";
import { KNOWN_WELCOME_MESSAGES, separateModestyAndSafety } from "@/lib/suitcaseStore";
import { bestImageUrl } from "@/lib/itemImage";
import { toast } from "sonner";
import { labelForCategory, labelForRole } from "@/lib/taxonomy";
import { useAuth } from "@/lib/auth";
import { useModalBack } from "@/lib/useModalBack";
import AvatarViewer from "@/components/AvatarViewer2D";
import DressingRoom3D from "@/components/DressingRoom3D";
import OutfitAestheticNotice from "@/components/stylist/OutfitAestheticNotice";
import {
  CATEGORY_ORDER,
  getGroupedCategory,
  buildSuitcaseOutfitItemsMap,
  buildSuitcase3DOutfit,
  applySuitcaseChecklistSwap,
  applySuitcaseOutfitPieceSwap,
  normalizeOutfitSlotRole,
  resolveOutfitPieceIndex,
} from "@dressapp/api-client";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SuitcaseErrorBoundary } from "@/components/SuitcaseErrorBoundary";
import ClosetBanner from "../assets/img/inner6.webp";
import { PageHeroBanner } from '@/components/ui/PageHeroBanner';

// Helper to find a closet item matching an outfit item (by ID or fallback title match)
function findClosetMatch(item, closetItems) {
  if (!item) return null;

  if (closetItems && closetItems.length > 0) {
    // 1. Try matching by ID first
    if (item.closet_item_id) {
      const match = closetItems.find((i) => i.id === item.closet_item_id);
      if (match) return match;
    }
    if (item.id) {
      const match = closetItems.find((i) => i.id === item.id);
      if (match) return match;
    }

    // 2. Fallback: Try matching by description/title
    const desc = (item.description || item.title || "").toLowerCase().trim();
    if (desc) {
      const match = closetItems.find((i) => {
        const title = (i.title || "").toLowerCase().trim();
        const name = (i.name || "").toLowerCase().trim();
        return (
          (title && (desc.includes(title) || title.includes(desc))) ||
          (name && (desc.includes(name) || name.includes(desc)))
        );
      });
      if (match) return match;
    }
  }

  // 3. Fallback: If the item itself carries image properties, return it as the match
  if (
    item.thumbnail_data_url ||
    item.reconstructed_image_url ||
    item.clean_image_url ||
    item.segmented_image_url ||
    item.original_image_url
  ) {
    return item;
  }

  return null;
}

export function formatTimeToWear(time, t) {
  if (!time) return "";
  const key = String(time).toLowerCase().trim().replace(/[\s-]+/g, "_");
  return t(`suitcase.time_${key}`, { defaultValue: time.replace(/_/g, " ") });
}

export function formatRecommendationSource(source, t) {
  if (!source) return "";
  const trimmed = String(source).trim();
  if (/^marketplace\s*suggestion$/i.test(trimmed)) {
    return t("suitcase.marketplaceSuggestion", { defaultValue: "Marketplace Suggestion" });
  }
  if (/^local\s*shopping\s*advice$/i.test(trimmed)) {
    return t("suitcase.localShoppingAdvice", { defaultValue: "Local Shopping Advice" });
  }
  const localStoreMatch = trimmed.match(/^local\s*store(?:\s*:\s*(.*))?$/i);
  if (localStoreMatch) {
    const storeName = localStoreMatch[1]?.trim();
    const prefix = t("suitcase.localStore", { defaultValue: "Local Store" });
    return storeName ? `${prefix}: ${storeName}` : prefix;
  }
  return trimmed;
}

export function formatReasonNeeded(reason, t) {
  if (!reason) return "";
  const trimmed = String(reason).trim();
  const recFormatted = formatRecommendationSource(trimmed, t);
  if (recFormatted !== trimmed) {
    return recFormatted;
  }
  const outfitMatch = trimmed.match(/^outfit(\s*\(.*\))?$/i);
  if (outfitMatch) {
    const defaultOutfit = t("suitcase.defaultOutfitName", { defaultValue: "Outfit" });
    return `${defaultOutfit}${outfitMatch[1] || ""}`;
  }
  return trimmed;
}

export function formatChecklistItemTitle(title, isMissing, t, category = "") {
  if (!title) return "";
  const clean = String(title).replace(/^(?:missing\s*item\s*:\s*|פריט\s*חסר\s*:\s*)/i, "").trim();
  let localized = clean;
  if (/^missing\s*garment$/i.test(clean) || /^פריט\s*לבוש\s*חסר$/i.test(clean)) {
    if (category) {
      const catLabel = labelForRole(category, t);
      localized = catLabel || t("suitcase.missingGarment", { defaultValue: "Missing garment" });
    } else {
      localized = t("suitcase.missingGarment", { defaultValue: "Missing garment" });
    }
  } else if (/^(?:top|bottom|shoes?|outerwear|dress|accessory|accessories)$/i.test(clean)) {
    localized = labelForRole(clean, t) || clean;
  }
  if (isMissing || /^(?:missing\s*item\s*:|פריט\s*חסר\s*:)/i.test(String(title))) {
    const prefix = t("suitcase.missingItemPrefix", { defaultValue: "Missing item:" });
    return `${prefix} ${localized}`;
  }
  return localized;
}

export function formatMissingItemDescription(description, t, role = "") {
  const clean = String(description || "").replace(/^(?:missing\s*item\s*:\s*|פריט\s*חסר\s*:\s*)/i, "").trim();
  const isGeneric = !clean || /^missing\s*garment$/i.test(clean) || /^פריט\s*לבוש\s*חסר$/i.test(clean) || /^missing$/i.test(clean);
  if (isGeneric) {
    if (role) {
      const roleLabel = labelForRole(role, t);
      if (roleLabel) return roleLabel;
    }
    return t("suitcase.missingGarment", { defaultValue: "Missing garment" });
  }
  if (/^(?:top|bottom|shoes?|outerwear|dress|accessory|accessories|base[\s_-]*layer|mid[\s_-]*layer|outer[\s_-]*layer(?:\s*\/\s*shell)?|shell)$/i.test(clean)) {
    return labelForRole(clean, t) || clean;
  }
  return clean;
}

export function extractMissingItems(data) {
  if (!data) return [];
  const cleanDesc = (desc) =>
    String(desc || "").replace(/^(?:missing\s*item\s*:\s*|פריט\s*חסר\s*:\s*)/i, "").trim();

  const explicit = Array.isArray(data.missing_items) ? data.missing_items.filter(Boolean) : [];
  if (explicit.length > 0) {
    return explicit.map((it) => ({
      ...it,
      description: cleanDesc(it.description),
    }));
  }

  const derived = [];
  const seen = new Set();

  if (Array.isArray(data.outfits)) {
    data.outfits.filter(Boolean).forEach((outfit) => {
      if (Array.isArray(outfit.items)) {
        outfit.items.filter(Boolean).forEach((item) => {
          if (item.status === "missing") {
            const desc = cleanDesc(item.description);
            const key = desc.toLowerCase() || (item.role || "item").toLowerCase();
            if (key && !seen.has(key)) {
              seen.add(key);
              const outfitTitle = outfit.outfit_name || "Outfit";
              const dateInfo = outfit.date ? ` (${outfit.date})` : "";
              derived.push({
                role: item.role || "accessory",
                description: desc || item.role || "Missing garment",
                reason_needed: `${outfitTitle}${dateInfo}`,
              });
            }
          }
        });
      }
    });
  }

  if (Array.isArray(data.packing_list)) {
    data.packing_list.filter(Boolean).forEach((item) => {
      if (item.is_missing) {
        const title = (item.title || "").trim();
        const desc = cleanDesc(title);
        const key = desc.toLowerCase();
        if (key && !seen.has(key)) {
          seen.add(key);
          derived.push({
            role: item.category || "accessory",
            description: desc || item.category || "Missing garment",
            reason_needed: item.recommendation_source || "",
          });
        }
      }
    });
  }

  return derived;
}

// Outfit Canvas try-on Try-on Canvas builder
function OutfitCanvas({
  outfit,
  className = "",
  onClick,
  onOpen3D = null,
  t,
  excludeRoles = [],
  weather = null,
  location = null,
  occasion = "travel",
  showAestheticNotice = true,
  onReplaceItem = null,
  onEvaluationChange = null,
}) {
  const closet = useClosetStore({ prewarm: true });
  const { user } = useAuth();

  const outfitItemsMap = useMemo(
    () =>
      buildSuitcaseOutfitItemsMap(outfit, closet.items, {
        findMatch: findClosetMatch,
        excludeRoles,
      }),
    [outfit, closet.items, excludeRoles],
  );

  const hasImages = useMemo(() => {
    return Object.values(outfitItemsMap).some((item) => bestImageUrl(item));
  }, [outfitItemsMap]);

  if (!hasImages) {
    return (
      <div
        className={`relative aspect-[4/3] bg-muted/45 flex flex-col items-center justify-center border-b border-border text-text-brand ${className}`}
        onClick={onClick} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
      >
        <ShoppingBag className="h-8 w-8 mb-2 opacity-40" />
        <span className="text-xs">
          {t("suitcase.noImages", { defaultValue: "No images available" })}
        </span>
      </div>
    );
  }

  const handleClick = (e) => {
    if (onClick) {
      e.stopPropagation();
      onClick();
    }
  };

  return (
    <div
      className={`relative aspect-[4/3] w-full bg-muted/20 border-b border-border overflow-hidden cursor-pointer hover:opacity-95 transition-opacity ${className}`}
      onClick={handleClick} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
    >
      <div className="absolute inset-0 pointer-events-none">
        <AvatarViewer
          shapeParams={user?.avatar_shape_params || {}}
          measurements={user?.body_measurements || user?.measurements}
          hair={user?.hair}
          sex={user?.sex || "female"}
          skinColor={user?.skin_tone}
          outfitItems={outfitItemsMap}
          weather={weather}
          location={location || outfit?.location || null}
          occasion={outfit?.occasion || occasion || "travel"}
          closetItems={closet.items}
          initialEvaluation={excludeRoles.length === 0 ? (outfit?.aesthetic_evaluation || null) : null}
          showAestheticNotice={showAestheticNotice && excludeRoles.length === 0}
          enable3DTryOn={false}
          onReplaceItem={onReplaceItem}
          onEvaluationChange={onEvaluationChange}
        />
      </div>
      {typeof onClick === "function" && (
        <div className="absolute inset-0 bg-black/0 hover:bg-black/10 transition-all flex items-center justify-center opacity-0 hover:opacity-100 pointer-events-none z-20">
          <div className="bg-white text-[12px] text-dark-brand font-bold px-2 py-1 rounded-full shadow-md flex items-center gap-1.5">
            <Sparkles className="h-3 w-3 text-primary-brand" />
            {t("suitcase.viewFullScreen", { defaultValue: "View Try-On" })}
          </div>
        </div>
      )}
      {typeof onOpen3D === "function" && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onOpen3D();
          }}
          className="absolute top-2.5 end-2.5 z-[70] inline-flex items-center gap-1.5 rounded-full bg-[#111315]/90 hover:bg-[#111315] text-white px-2.5 py-1 text-[10px] font-bold shadow-md transition-colors cursor-pointer"
          data-testid="suitcase-card-3d-tryon-btn"
        >
          <Sparkles className="h-3.5 w-3.5 text-sky-400" />
          <span>{t("dressing_room_3d.open_button", { defaultValue: "3D Try-On" })}</span>
        </button>
      )}
    </div>
  );
}

function Suitcase() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const closet = useClosetStore({ prewarm: true });

  const suitcaseStoreState = useSuitcaseStore({ prewarm: true });
  const {
    viewState,
    activeSuitcase,
    packingData,
    messages,
    archives,
    archiveLoading,
    updateViewState: setViewState,
    updateActiveSuitcase: setActiveSuitcase,
    updatePackingData: setPackingData,
    updateMessages: setMessages,
    updateArchives: setArchives,
    setArchiveLoading,
    prewarm,
  } = suitcaseStoreState;

  // Full screen view state
  const [fullscreenOutfit, setFullscreenOutfit] = useState(null);
  const [fullscreenEval, setFullscreenEval] = useState(null);
  const [tryOn3DOutfit, setTryOn3DOutfit] = useState(null);
  useEffect(() => {
    setFullscreenEval(null);
  }, [fullscreenOutfit]);
  const tryOn3DData = useMemo(
    () =>
      tryOn3DOutfit
        ? buildSuitcase3DOutfit(tryOn3DOutfit, closet.items, {
            findMatch: findClosetMatch,
            bestImage: bestImageUrl,
            fallbackTitle: t("suitcase.defaultOutfitName", { defaultValue: "Outfit" }),
          })
        : null,
    [tryOn3DOutfit, closet.items, t],
  );
  const fullscreen3DHasVisuals = useMemo(
    () =>
      Boolean(
        fullscreenOutfit &&
          buildSuitcase3DOutfit(fullscreenOutfit, closet.items, {
            findMatch: findClosetMatch,
            bestImage: bestImageUrl,
          }).hasVisualItems,
      ),
    [fullscreenOutfit, closet.items],
  );
  const [, setRefining] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(
    !suitcaseStoreState.lastFullSync,
  );
  const isInitialLoad = useRef(true);
  const ignoreAutoSaveRef = useRef(false);
  const chatInputRef = useRef(null);

  // Archive selection state
  const [activeTab, setActiveTab] = useState("suitcase");
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedArchives, setSelectedArchives] = useState([]);
  const nav = useNavigate();
  const handleDeleteArchives = async () => {
    if (selectedArchives.length === 0) return;
    try {
      setArchiveLoading(true);
      await api.deleteSuitcaseArchives(selectedArchives);
      const res = await api.getSuitcaseArchive();
      setArchives(res || []);
      setSelectedArchives([]);
      setIsSelectionMode(false);
      toast.success(
        t("suitcase.archivesDeleted", {
          defaultValue: "Archives deleted successfully.",
        }),
      );
    } catch {
      toast.error(
        t("suitcase.archiveDeleteError", {
          defaultValue: "Failed to delete archives.",
        }),
      );
    } finally {
      setArchiveLoading(false);
    }
  };

  // Gathering form state
  const [destinations, setDestinations] = useState("");
  const [purpose, setPurpose] = useState("pleasure");
  const [preferredStyle, setPreferredStyle] = useState("");
  const [departureTime, setDepartureTime] = useState("");
  const [returnTime, setReturnTime] = useState("");
  const [notes, setNotes] = useState("");

  // Pre-fill form from activeSuitcase once loaded
  useEffect(() => {
    if (activeSuitcase) {
      setDestinations(activeSuitcase.destinations || "");
      setPurpose(activeSuitcase.purpose || "pleasure");
      setPreferredStyle(activeSuitcase.preferred_style || "");
      setDepartureTime(activeSuitcase.departure_time || "");
      setReturnTime(activeSuitcase.return_time || "");
      setNotes(activeSuitcase.notes || "");
    }
  }, [activeSuitcase]);

  // Automatically sync single welcome message when locale changes
  useEffect(() => {
    if (Array.isArray(messages) && messages.length === 1) {
      const first = messages[0];
      if (
        first.role === "assistant" &&
        (first.isWelcome || KNOWN_WELCOME_MESSAGES.has((first.text || "").trim()))
      ) {
        const localizedWelcome = t("suitcase.welcomeChat", {
          defaultValue:
            "Hello! I am your Suitcase Assistant. Where are we traveling, and what is the plan? You can use the inputs above or simply chat with me.",
        });
        if (first.text !== localizedWelcome) {
          setMessages([{ ...first, isWelcome: true, text: localizedWelcome }]);
        }
      }
    }
  }, [i18n.language, t, messages, setMessages]);

  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);

  // Reviewing/Packing generation state
  const [packingLoading, setPackingLoading] = useState(false);

  // Closet item selectors for adding/replacing garments
  const [closetDialogOpen, setClosetDialogOpen] = useState(false);
  const [dialogFilterCategory, setDialogFilterCategory] = useState(null);
  const [swapTarget, setSwapTarget] = useState(null);
  const [deletedCategories, setDeletedCategories] = useState(new Set());

  const alreadyPackedIds = useMemo(() => {
    const list =
      viewState === "active"
        ? activeSuitcase?.packing_list
        : packingData?.packing_list;
    if (!Array.isArray(list)) return new Set();
    return new Set(list.filter(Boolean).map((item) => item.id));
  }, [viewState, activeSuitcase?.packing_list, packingData?.packing_list]);

  // Location simulator
  const [simLocation, setSimLocation] = useState("");
  const [simulating, setSimulating] = useState(false);
  const [showSimModal, setShowSimModal] = useState(false);

  // Archives
  const [selectedArchive, setSelectedArchive] = useState(null);

  // DressingRoom3D manages its own useModalBack hook when open.
  useModalBack(!!fullscreenOutfit, () => {
    if (!tryOn3DOutfit && !closetDialogOpen) setFullscreenOutfit(null);
  });
  useModalBack(showSimModal, () => setShowSimModal(false));
  useModalBack(!!selectedArchive, () => setSelectedArchive(null));
  useModalBack(closetDialogOpen, () => setClosetDialogOpen(false));

  const groupedReviewingList = useMemo(() => {
    if (!packingData || !Array.isArray(packingData.packing_list)) return {};
    const groups = {};
    packingData.packing_list.filter(Boolean).forEach((item) => {
      if (item.category) {
        const cat = getGroupedCategory(item.category);
        if (!groups[cat]) groups[cat] = [];
        groups[cat].push(item);
      }
    });
    return groups;
  }, [packingData]);

  const groupedActiveList = useMemo(() => {
    if (!activeSuitcase || !Array.isArray(activeSuitcase.packing_list))
      return {};
    const groups = {};
    activeSuitcase.packing_list.filter(Boolean).forEach((item) => {
      if (item.category) {
        const cat = getGroupedCategory(item.category);
        if (!groups[cat]) groups[cat] = [];
        groups[cat].push(item);
      }
    });
    return groups;
  }, [activeSuitcase]);

  const reviewingMissingItems = useMemo(
    () => extractMissingItems(packingData),
    [packingData]
  );

  const activeMissingItems = useMemo(
    () => extractMissingItems(activeSuitcase),
    [activeSuitcase]
  );

  const archiveMissingItems = useMemo(
    () => extractMissingItems(selectedArchive),
    [selectedArchive]
  );

  const fetchActiveSuitcase = useCallback(async () => {
    try {
      await prewarm({ force: true });
    } catch (e) {
      console.error("Failed to load active suitcase", e);
    } finally {
      setLoadingInitial(false);
    }
  }, [prewarm]);

  const fetchArchives = useCallback(async () => {
    setArchiveLoading(true);
    try {
      const res = await api.getSuitcaseArchive();
      setArchives(res || []);
    } catch (e) {
      console.error("Failed to load archive", e);
    } finally {
      setArchiveLoading(false);
    }
  }, [setArchiveLoading, setArchives]);

  // Load active suitcase
  useEffect(() => {
    fetchActiveSuitcase();
    fetchArchives();
  }, [fetchActiveSuitcase, fetchArchives]);

  // Debounced auto-save planning state handler
  const saveStateRef = useRef({
    viewState,
    destinations,
    purpose,
    preferredStyle,
    departureTime,
    returnTime,
    notes,
    messages,
    packingData,
    activeSuitcase,
  });

  useEffect(() => {
    saveStateRef.current = {
      viewState,
      destinations,
      purpose,
      preferredStyle,
      departureTime,
      returnTime,
      notes,
      messages,
      packingData,
      activeSuitcase,
    };
  }, [
    viewState,
    destinations,
    purpose,
    preferredStyle,
    departureTime,
    returnTime,
    notes,
    messages,
    packingData,
    activeSuitcase,
  ]);

  const autoSavePlanningState = useCallback(async () => {
    if (ignoreAutoSaveRef.current) return;
    const state = saveStateRef.current;
    if (state.viewState === "active") return;
    if (!state.destinations.trim() && !state.departureTime && !state.returnTime)
      return;

    const formattedDeparture = state.departureTime
      ? state.departureTime.includes("T")
        ? state.departureTime
        : `${state.departureTime}T00:00:00`
      : "";
    const formattedReturn = state.returnTime
      ? state.returnTime.includes("T")
        ? state.returnTime
        : `${state.returnTime}T23:59:59`
      : "";

    try {
      const res = await api.saveSuitcaseActive({
        id: state.activeSuitcase?.id || null,
        destinations: state.destinations,
        purpose: state.purpose,
        preferred_style: state.preferredStyle,
        departure_time: formattedDeparture,
        return_time: formattedReturn,
        notes: state.notes,
        status: state.viewState,
        messages: state.messages,
        packing_list:
          state.viewState === "reviewing"
            ? state.packingData?.packing_list || []
            : [],
        outfits:
          state.viewState === "reviewing"
            ? state.packingData?.outfits || []
            : [],
        cultural_guidelines:
          state.viewState === "reviewing"
            ? (state.packingData?.cultural_guidelines || "")
            : (state.activeSuitcase?.cultural_guidelines || ""),
        danger_zones_info:
          state.viewState === "reviewing"
            ? (state.packingData?.danger_zones_info || "")
            : (state.activeSuitcase?.danger_zones_info || ""),
        missing_notes:
          state.viewState === "reviewing"
            ? [
                state.packingData?.cultural_guidelines,
                state.packingData?.danger_zones_info,
              ]
                .filter(Boolean)
                .join("\n\n")
            : (state.activeSuitcase?.missing_notes || ""),
        local_fashion_stores:
          state.viewState === "reviewing"
            ? state.packingData?.local_fashion_stores || []
            : [],
      });
      if (res && res.status === "success" && res.suitcase) {
        if (!state.activeSuitcase || !state.activeSuitcase.id) {
          setActiveSuitcase(res.suitcase);
        }
      }
    } catch (e) {
      console.error("Planning state auto-save failed", e);
    }
  }, [setActiveSuitcase]);

  // Debounced effect trigger
  useEffect(() => {
    if (loadingInitial) return;
    if (isInitialLoad.current) {
      isInitialLoad.current = false;
      return;
    }

    const timer = setTimeout(() => {
      autoSavePlanningState();
    }, 1500);

    return () => clearTimeout(timer);
  }, [
    viewState,
    destinations,
    purpose,
    preferredStyle,
    departureTime,
    returnTime,
    notes,
    messages,
    packingData,
    loadingInitial,
    autoSavePlanningState,
  ]);

  // Page hide / unmount / visibilitychange auto-save
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        autoSavePlanningState();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", autoSavePlanningState);

    return () => {
      autoSavePlanningState(); // save on unmount
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", autoSavePlanningState);
    };
  }, [autoSavePlanningState]);

  // Submit chat message to assistant
  const handleSendMessage = async (e) => {
    if (e) e.preventDefault();
    if (!chatInput.trim()) return;

    const userMsg = chatInput;
    setMessages((prev) => [...prev, { role: "user", text: userMsg }]);
    setChatInput("");
    setChatLoading(true);

    try {
      const res = await api.suitcaseChat({
        destinations,
        purpose,
        preferred_style: preferredStyle,
        departure_time: departureTime,
        return_time: returnTime,
        notes,
        message: userMsg,
        language: (i18n.language || "en").split("-")[0],
      });

      // Update fields if returned
      let updatedDest = destinations;
      let updatedPurpose = purpose;
      let updatedPref = preferredStyle;
      let updatedDep = departureTime;
      let updatedRet = returnTime;
      let updatedNotes = notes;

      if (res.destinations) {
        setDestinations(res.destinations);
        updatedDest = res.destinations;
      }
      if (res.purpose) {
        setPurpose(res.purpose);
        updatedPurpose = res.purpose;
      }
      if (res.preferred_style) {
        setPreferredStyle(res.preferred_style);
        updatedPref = res.preferred_style;
      }
      if (res.departure_time) {
        setDepartureTime(res.departure_time);
        updatedDep = res.departure_time;
      }
      if (res.return_time) {
        setReturnTime(res.return_time);
        updatedRet = res.return_time;
      }
      if (res.notes) {
        setNotes(res.notes);
        updatedNotes = res.notes;
      }

      setMessages((prev) => [...prev, { role: "assistant", text: res.reply }]);

      if (res.should_regenerate) {
        const overrides = {
          destinations: updatedDest,
          purpose: updatedPurpose,
          preferred_style: updatedPref,
          departure_time: updatedDep,
          return_time: updatedRet,
          notes: updatedNotes,
        };

        if (viewState === "gathering") {
          await handlePack(overrides);
        } else if (viewState === "reviewing") {
          await handleRefine(userMsg, overrides);
        } else if (viewState === "active") {
          // Regenerate the active suitcase
          setChatLoading(true);
          try {
            const formattedDeparture = overrides.departure_time
              ? overrides.departure_time.includes("T")
                ? overrides.departure_time
                : `${overrides.departure_time}T00:00:00`
              : "";
            const formattedReturn = overrides.return_time
              ? overrides.return_time.includes("T")
                ? overrides.return_time
                : `${overrides.return_time}T23:59:59`
              : "";

            const packed = await api.packSuitcase({
              destinations: overrides.destinations,
              purpose: overrides.purpose,
              preferred_style: overrides.preferred_style,
              departure_time: formattedDeparture,
              return_time: formattedReturn,
              notes: `${overrides.notes || ""}\nFeedback modification: ${userMsg}`,
              current_outfits: activeSuitcase?.outfits || [],
              current_packing_list: activeSuitcase?.packing_list || [],
              language: (i18n.language || "en").split("-")[0],
            });

            const saveRes = await api.approveSuitcase({
              destinations: overrides.destinations,
              purpose: overrides.purpose,
              preferred_style: overrides.preferred_style,
              departure_time: formattedDeparture,
              return_time: formattedReturn,
              notes: overrides.notes,
              outfits: packed.outfits || [],
              packing_list: packed.packing_list || [],
              cultural_guidelines: packed.cultural_guidelines || "",
              danger_zones_info: packed.danger_zones_info || "",
              missing_notes: [
                packed.cultural_guidelines,
                packed.danger_zones_info,
              ]
                .filter(Boolean)
                .join("\n\n"),
              local_fashion_stores: packed.local_fashion_stores || [],
              missing_items: packed.missing_items || [],
              weather_context: packed.weather_context || null,
            });

            if (saveRes.status === "success") {
              saveStateRef.current.viewState = "active";
              saveStateRef.current.activeSuitcase = saveRes.suitcase;
              setActiveSuitcase(saveRes.suitcase);
              setPackingData(packed);
              toast.success(
                t("suitcase.activeRefined", {
                  defaultValue: "Suitcase outfits & packing list updated!",
                }),
              );
            }
          } catch {
            toast.error(
              t("suitcase.activeRefineError", {
                defaultValue: "Failed to update outfits.",
              }),
            );
          } finally {
            setChatLoading(false);
          }
        }
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: t("suitcase.chatError", {
            defaultValue:
              "Sorry, I had trouble parsing that. Please try typing again!",
          }),
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  // Generate packing list
  const handlePack = async (overrides = {}) => {
    const dest =
      overrides.destinations !== undefined
        ? overrides.destinations
        : destinations;
    const purp = overrides.purpose !== undefined ? overrides.purpose : purpose;
    const pref =
      overrides.preferred_style !== undefined
        ? overrides.preferred_style
        : preferredStyle;
    const dep =
      overrides.departure_time !== undefined
        ? overrides.departure_time
        : departureTime;
    const ret =
      overrides.return_time !== undefined ? overrides.return_time : returnTime;
    const n = overrides.notes !== undefined ? overrides.notes : notes;

    if (!dest || !dest.trim()) {
      toast.error(
        t("suitcase.fillDestination", {
          defaultValue: "Please fill in Destinations.",
        }),
      );
      return;
    }
    if (!dep && !ret) {
      toast.error(
        t("suitcase.fillDates", {
          defaultValue: "Please select both Departure and Return dates.",
        }),
      );
      return;
    }
    if (!dep) {
      toast.error(
        t("suitcase.fillDeparture", {
          defaultValue: "Please select a Departure date.",
        }),
      );
      return;
    }
    if (!ret) {
      toast.error(
        t("suitcase.fillReturn", {
          defaultValue: "Please select a Return date.",
        }),
      );
      return;
    }

    const formattedDeparture = dep
      ? dep.includes("T")
        ? dep
        : `${dep}T00:00:00`
      : "";
    const formattedReturn = ret
      ? ret.includes("T")
        ? ret
        : `${ret}T23:59:59`
      : "";

    setPackingLoading(true);
    try {
      const res = await api.packSuitcase({
        destinations: dest,
        purpose: purp,
        preferred_style: pref,
        departure_time: formattedDeparture,
        return_time: formattedReturn,
        notes: n,
        language: (i18n.language || "en").split("-")[0],
      });
      setPackingData(res);
      setViewState("reviewing");
    } catch {
      toast.error(
        t("suitcase.packError", {
          defaultValue:
            "Stylist packing generator failed. Check your API configuration.",
        }),
      );
    } finally {
      setPackingLoading(false);
    }
  };

  // Approve packing checklist
  const handleApprove = async () => {
    const isEditingActive = viewState === "active";
    const currentOutfits = isEditingActive
      ? activeSuitcase?.outfits
      : packingData?.outfits;
    const currentPackingList = isEditingActive
      ? activeSuitcase?.packing_list
      : packingData?.packing_list;
    const currentCultural = isEditingActive
      ? (activeSuitcase?.cultural_guidelines || "")
      : (packingData?.cultural_guidelines || "");
    const currentDanger = isEditingActive
      ? (activeSuitcase?.danger_zones_info || "")
      : (packingData?.danger_zones_info || "");
    const currentMissingNotes = isEditingActive
      ? activeSuitcase?.missing_notes
      : [
          currentCultural,
          currentDanger,
        ]
          .filter(Boolean)
          .join("\n\n");
    const currentLocalStores = isEditingActive
      ? activeSuitcase?.local_fashion_stores
      : packingData?.local_fashion_stores;
    const currentMissingItems = isEditingActive
      ? activeSuitcase?.missing_items
      : packingData?.missing_items;

    if (!isEditingActive && !packingData) return;
    if (isEditingActive && !activeSuitcase) return;

    const formattedDeparture = departureTime
      ? departureTime.includes("T")
        ? departureTime
        : `${departureTime}T00:00:00`
      : "";
    const formattedReturn = returnTime
      ? returnTime.includes("T")
        ? returnTime
        : `${returnTime}T23:59:59`
      : "";

    ignoreAutoSaveRef.current = true;
    try {
      const res = await api.approveSuitcase({
        destinations,
        purpose,
        preferred_style: preferredStyle,
        departure_time: formattedDeparture,
        return_time: formattedReturn,
        notes,
        outfits: currentOutfits || [],
        packing_list: currentPackingList || [],
        cultural_guidelines: currentCultural || "",
        danger_zones_info: currentDanger || "",
        missing_notes: currentMissingNotes || "",
        local_fashion_stores: currentLocalStores || [],
        missing_items: currentMissingItems || [],
        weather_context:
          packingData?.weather_context ||
          activeSuitcase?.weather_context ||
          null,
      });

      if (res.status === "success") {
        toast.success(
          t("suitcase.approved", {
            defaultValue: "Suitcase approved and packed!",
          }),
        );

        // Update the ref synchronously to prevent any concurrent/cleanup autosave from overwriting the active suitcase
        saveStateRef.current.viewState = "active";
        saveStateRef.current.activeSuitcase = res.suitcase;

        setActiveSuitcase(res.suitcase);
        setViewState("active");
        fetchArchives();
        closet.incrementalSync(); // sync changes in main closet
      }
    } catch {
      ignoreAutoSaveRef.current = false;
      toast.error(
        t("suitcase.approveError", { defaultValue: "Approve failed" }),
      );
    }
  };

  // Refine packing checklist
  const handleRefine = async (feedbackOverride = null, overrides = {}) => {
    const guidance =
      typeof feedbackOverride === "string" ? feedbackOverride : "";
    if (!guidance || !guidance.trim()) return;

    const dest =
      overrides.destinations !== undefined
        ? overrides.destinations
        : destinations;
    const purp = overrides.purpose !== undefined ? overrides.purpose : purpose;
    const pref =
      overrides.preferred_style !== undefined
        ? overrides.preferred_style
        : preferredStyle;
    const dep =
      overrides.departure_time !== undefined
        ? overrides.departure_time
        : departureTime;
    const ret =
      overrides.return_time !== undefined ? overrides.return_time : returnTime;
    const n = overrides.notes !== undefined ? overrides.notes : notes;

    setRefining(true);
    const formattedDeparture = dep
      ? dep.includes("T")
        ? dep
        : `${dep}T00:00:00`
      : "";
    const formattedReturn = ret
      ? ret.includes("T")
        ? ret
        : `${ret}T23:59:59`
      : "";
    const newNotes = `${n || ""}\nFeedback modification: ${guidance}`;
    try {
      // Re-run packing logic with additional user feedback
      const res = await api.packSuitcase({
        destinations: dest,
        purpose: purp,
        preferred_style: pref,
        departure_time: formattedDeparture,
        return_time: formattedReturn,
        notes: newNotes,
        current_outfits: packingData?.outfits || [],
        current_packing_list: packingData?.packing_list || [],
        language: (i18n.language || "en").split("-")[0],
      });
      setNotes(newNotes);
      setPackingData(res);
      setViewState("reviewing");
      toast.success(
        t("suitcase.refined", {
          defaultValue: "Packing list refined with your updates!",
        }),
      );
    } catch {
      toast.error(
        t("suitcase.refineError", { defaultValue: "Refinement failed." }),
      );
    } finally {
      setRefining(false);
    }
  };

  const handleRefineClick = () => {
    setMessages((prev) => [
      ...prev,
      {
        role: "assistant",
        text: t("suitcase.askRefineGuidance", {
          defaultValue: "What would you like to refine in your packing list?",
        }),
      },
    ]);
    setTimeout(() => {
      if (chatInputRef.current) {
        chatInputRef.current.focus();
      }
    }, 100);
  };

  // Edit / delete item from reviewed checklist
  const handleDeleteReviewedItem = (id) => {
    if (!packingData || !Array.isArray(packingData.packing_list)) return;
    const itemToDelete = packingData.packing_list.find(
      (item) => item.id === id,
    );
    if (itemToDelete) {
      const catGroup = getGroupedCategory(itemToDelete.category);
      setDeletedCategories((prev) => {
        const next = new Set(prev);
        next.add(catGroup);
        return next;
      });
    }
    const filteredList = packingData.packing_list
      .filter(Boolean)
      .filter((item) => item.id !== id);
    setPackingData({
      ...packingData,
      packing_list: filteredList,
    });
  };

  // Toggle item packed status in reviewed checklist
  const handleToggleReviewedItem = (itemId, currentChecked) => {
    if (!packingData || !Array.isArray(packingData.packing_list)) return;
    const updatedPackingList = packingData.packing_list
      .filter(Boolean)
      .map((p) => {
        if (p.id === itemId) return { ...p, checked: !currentChecked };
        return p;
      });
    setPackingData({
      ...packingData,
      packing_list: updatedPackingList,
    });
  };

  const handleAddFromCloset = (item) => {
    const isEditingActive = viewState === "active";
    if (isEditingActive) {
      handleAddClosetItemToActiveSuitcase(item);
      return;
    }

    if (!packingData || !Array.isArray(packingData.packing_list)) return;
    if (packingData.packing_list.some((p) => p.id === item.id)) return;

    const newChecklistItem = {
      id: item.id,
      title: item.title || item.name || "Closet item",
      category: item.category,
      checked: false,
      is_missing: false,
      recommendation_source: null,
      recommendation_url: null,
      thumbnail_data_url: item.thumbnail_data_url || null,
      reconstructed_image_url: item.reconstructed_image_url || null,
      clean_image_url: item.clean_image_url || null,
      segmented_image_url: item.segmented_image_url || null,
      original_image_url: item.original_image_url || null,
    };

    setPackingData({
      ...packingData,
      packing_list: [...packingData.packing_list, newChecklistItem],
    });

    setClosetDialogOpen(false);
    toast.success(
      t("suitcase.itemAddedFromCloset", {
        defaultValue: "Item added from Closet!",
      }),
    );
  };

  const handleAddClosetItemToActiveSuitcase = async (item) => {
    if (!activeSuitcase) return;
    if ((activeSuitcase.packing_list || []).some((p) => p.id === item.id))
      return;

    const newChecklistItem = {
      id: item.id,
      title: item.title || item.name || "Closet item",
      category: item.category,
      checked: true, // immediately packed
      is_missing: false,
      recommendation_source: null,
      recommendation_url: null,
      thumbnail_data_url: item.thumbnail_data_url || null,
      reconstructed_image_url: item.reconstructed_image_url || null,
      clean_image_url: item.clean_image_url || null,
      segmented_image_url: item.segmented_image_url || null,
      original_image_url: item.original_image_url || null,
    };

    const updatedPackingList = [
      ...(activeSuitcase.packing_list || []),
      newChecklistItem,
    ];
    setActiveSuitcase({ ...activeSuitcase, packing_list: updatedPackingList });

    // Sync in closetStore instantly
    const cItem = closet.items.find((it) => it.id === item.id);
    if (cItem) closet.upsert({ ...cItem, in_suitcase: true });

    try {
      await api.updateSuitcaseItemPackStatus({
        packed_ids: [item.id],
        unpacked_ids: [],
      });
      toast.success(
        t("suitcase.itemAddedFromCloset", {
          defaultValue: "Item added from Closet!",
        }),
      );
    } catch (e) {
      console.error("Failed to sync added closet item to active suitcase", e);
    }
    setClosetDialogOpen(false);
  };

  const openSwapForChecklistItem = (item) => {
    const label = formatChecklistItemTitle(item.title, item.is_missing, t, item.category);
    setSwapTarget({
      mode: "checklist",
      item,
      label,
      currentItemId: item?.id ? String(item.id) : "",
      allowAlreadyPacked: false,
    });
    setDialogFilterCategory(getGroupedCategory(item.category) || "all");
    setClosetDialogOpen(true);
  };

  const openSwapForOutfitPiece = (outfit, pieceIndex, piece) => {
    const isActiveView = viewState === "active";
    const list = isActiveView ? activeSuitcase?.outfits || [] : packingData?.outfits || [];
    const outfitIndex = list.findIndex(
      (o) => o === outfit || (o?.outfit_name === outfit?.outfit_name && o?.date === outfit?.date),
    );
    if (outfitIndex === -1) return;
    const match = findClosetMatch(piece, closet.items);
    const label = piece?.description || piece?.title || piece?.name || match?.title || labelForRole(piece?.role || "other", t);
    setSwapTarget({
      mode: "outfit",
      outfitIndex,
      pieceIndex,
      piece,
      outfit,
      label,
      currentItemId: String(match?.id || piece?.closet_item_id || piece?.id || ""),
      allowAlreadyPacked: true,
    });
    setDialogFilterCategory(getGroupedCategory(piece?.role || match?.category || piece?.category) || "all");
    setClosetDialogOpen(true);
  };

  const executeSuitcaseSwap = async (target, newItem) => {
    if (!target || !newItem) return;
    const isActiveView = viewState === "active";
    const source = isActiveView ? activeSuitcase : packingData;
    if (!source) return;

    const result =
      target.mode === "outfit"
        ? applySuitcaseOutfitPieceSwap(
            { packingList: source.packing_list || [], outfits: source.outfits || [] },
            { outfitIndex: target.outfitIndex, pieceIndex: target.pieceIndex, oldPiece: target.piece },
            newItem,
            { defaultChecked: isActiveView },
          )
        : applySuitcaseChecklistSwap(
            { packingList: source.packing_list || [], outfits: source.outfits || [] },
            target.item,
            newItem,
            { preserveChecked: true },
          );

    const refreshOpenOutfit = (nextOutfits) => {
      if (target.mode === "outfit" && nextOutfits[target.outfitIndex]) {
        const updated = nextOutfits[target.outfitIndex];
        if (fullscreenOutfit) setFullscreenOutfit(updated);
        if (tryOn3DOutfit) setTryOn3DOutfit(updated);
      } else if (fullscreenOutfit || tryOn3DOutfit) {
        const matchFn = (ref) =>
          ref && nextOutfits.find((o) => o?.outfit_name === ref.outfit_name && o?.date === ref.date);
        if (fullscreenOutfit) {
          const nextFull = matchFn(fullscreenOutfit);
          if (nextFull) setFullscreenOutfit(nextFull);
        }
        if (tryOn3DOutfit) {
          const next3D = matchFn(tryOn3DOutfit);
          if (next3D) setTryOn3DOutfit(next3D);
        }
      }
    };

    setClosetDialogOpen(false);
    setSwapTarget(null);

    if (!isActiveView) {
      setPackingData({
        ...packingData,
        packing_list: result.packing_list,
        outfits: result.outfits,
      });
      refreshOpenOutfit(result.outfits);
      toast.success(
        t("suitcase.itemSwappedSuccess", {
          item: newItem.title || newItem.name || "Garment",
          defaultValue: "Swapped in {{item}}!",
        }),
      );
      return;
    }

    const prevSuitcase = activeSuitcase;
    setActiveSuitcase({
      ...activeSuitcase,
      packing_list: result.packing_list,
      outfits: result.outfits,
    });
    refreshOpenOutfit(result.outfits);

    const newClosetDoc = closet.items.find((it) => String(it.id) === String(result.newItemId));
    const newEntry = result.packing_list.find((p) => String(p.id) === String(result.newItemId));
    if (newClosetDoc && newEntry?.checked) {
      closet.upsert({ ...newClosetDoc, in_suitcase: true });
    }
    if (result.replacedItemId && result.replacedItemId !== result.newItemId && result.removedOldFromSuitcase) {
      const oldStillPacked = result.packing_list.some((p) => String(p.id) === String(result.replacedItemId));
      if (!oldStillPacked) {
        const oldDoc = closet.items.find((it) => String(it.id) === String(result.replacedItemId));
        if (oldDoc) closet.upsert({ ...oldDoc, in_suitcase: false });
      }
    }

    try {
      const res = await api.swapSuitcaseItem({
        old_item_id: target.mode === "outfit"
          ? (target.piece?.closet_item_id || target.piece?.id || null)
          : (target.item?.id || target.item?.closet_item_id || null),
        old_item_title: target.mode === "outfit"
          ? (target.piece?.title || target.piece?.name || target.piece?.description || null)
          : (target.item?.title || target.item?.name || null),
        new_item_id: String(newItem.id),
        scope: target.mode === "outfit" ? "outfit" : "suitcase",
        outfit_index: target.mode === "outfit" ? target.outfitIndex : null,
        piece_index: target.mode === "outfit" ? target.pieceIndex : null,
      });
      if (res?.suitcase) {
        setActiveSuitcase(res.suitcase);
        refreshOpenOutfit(res.suitcase.outfits || result.outfits);
      }
      toast.success(
        t("suitcase.itemSwappedSuccess", {
          item: newItem.title || newItem.name || "Garment",
          defaultValue: "Swapped in {{item}}!",
        }),
      );
    } catch (e) {
      console.error("Failed to swap suitcase item", e);
      setActiveSuitcase(prevSuitcase);
      refreshOpenOutfit(prevSuitcase?.outfits || []);
      toast.error(
        t("suitcase.swapItemError", {
          defaultValue: "Failed to swap item.",
        }),
      );
    }
  };

  const handleSwapClosetItem = async (newItem) => {
    await executeSuitcaseSwap(swapTarget, newItem);
  };

  const handleOutfitAestheticReplace = async (targetOutfit, targetRole, replacementItem, issue = null) => {
    if (!targetOutfit || !replacementItem) return;
    const repId = String(replacementItem?.closet_item_id || replacementItem?.id || "").trim();
    if (!repId) return;
    const newClosetDoc = closet.items.find((c) => String(c.id) === repId);
    if (!newClosetDoc) return;
    const isActiveView = viewState === "active";
    const list = isActiveView ? activeSuitcase?.outfits || [] : packingData?.outfits || [];
    const outfitIndex = list.findIndex(
      (o) =>
        o === targetOutfit ||
        (o?.outfit_name === targetOutfit?.outfit_name && o?.date === targetOutfit?.date),
    );
    if (outfitIndex === -1) return;
    const pieces = Array.isArray(list[outfitIndex]?.items) ? list[outfitIndex].items : [];
    const pieceIndex = resolveOutfitPieceIndex(
      pieces,
      normalizeOutfitSlotRole(targetRole),
      replacementItem,
      issue,
      { closetItems: closet.items },
    );
    if (pieceIndex === -1) return;
    await executeSuitcaseSwap(
      {
        mode: "outfit",
        outfitIndex,
        pieceIndex,
        piece: pieces[pieceIndex],
        outfit: list[outfitIndex],
      },
      newClosetDoc,
    );
  };

  const handleDressingRoom3DReplace = async (targetRole, replacementItem, issue = null) => {
    await handleOutfitAestheticReplace(tryOn3DOutfit, targetRole, replacementItem, issue);
  };

  // Toggle item packed status in active suitcase
  const handleTogglePackItem = async (itemId, currentChecked) => {
    if (!activeSuitcase || !Array.isArray(activeSuitcase.packing_list)) return;

    // Optimistically update frontend UI
    const updatedPackingList = activeSuitcase.packing_list
      .filter(Boolean)
      .map((p) => {
        if (p.id === itemId) return { ...p, checked: !currentChecked };
        return p;
      });
    setActiveSuitcase({ ...activeSuitcase, packing_list: updatedPackingList });

    // Sync in closetStore instantly
    if (!currentChecked) {
      // Checked = moved to suitcase, so hide from closet
      const cItem = closet.items.find((it) => it.id === itemId);
      if (cItem) closet.upsert({ ...cItem, in_suitcase: true });
    } else {
      // Unchecked = moved back to closet
      const cItem = closet.items.find((it) => it.id === itemId);
      if (cItem) closet.upsert({ ...cItem, in_suitcase: false });
    }

    try {
      await api.updateSuitcaseItemPackStatus({
        packed_ids: !currentChecked ? [itemId] : [],
        unpacked_ids: currentChecked ? [itemId] : [],
      });
    } catch (e) {
      console.error("Pack status sync failed", e);
    }
  };

  // Delete item from active suitcase
  const handleDeleteActiveItem = async (itemId) => {
    try {
      await api.deleteSuitcaseItem(itemId);
      toast.success(
        t("suitcase.itemDeleted", {
          defaultValue: "Item removed from suitcase.",
        }),
      );
      fetchActiveSuitcase();
      closet.incrementalSync();
    } catch {
      toast.error(
        t("suitcase.deleteItemError", { defaultValue: "Delete item failed." }),
      );
    }
  };

  // Unpack suitcase
  const handleUnpack = async () => {
    try {
      const res = await api.deleteSuitcaseActive({
        is_unpack: viewState === "active",
      });
      if (res.status === "success") {
        toast.success(
          t("suitcase.unpackedSuccess", {
            defaultValue: "Welcome back! Suitcase contents moved to Closet.",
          }),
        );

        // Synchronously update the ref to allow auto-saving a new planning state
        ignoreAutoSaveRef.current = false;
        saveStateRef.current.viewState = "gathering";
        saveStateRef.current.activeSuitcase = null;

        setActiveSuitcase(null);
        setViewState("gathering");

        // Reset inputs
        setDestinations("");
        setPurpose("pleasure");
        setPreferredStyle("");
        setDepartureTime("");
        setReturnTime("");
        setNotes("");
        setMessages([
          {
            role: "assistant",
            isWelcome: true,
            text: t("suitcase.welcomeChat", {
              defaultValue:
                "Hello! I am your Suitcase Assistant. Where are we traveling, and what is the plan? You can use the inputs above or simply chat with me.",
            }),
          },
        ]);
        setPackingData(null);

        closet.incrementalSync();
      }
    } catch {
      toast.error(
        t("suitcase.unpackError", { defaultValue: "Unpack failed." }),
      );
    }
  };

  // Simulate location entry
  const handleSimulateLocation = async () => {
    if (!simLocation) return;
    setSimulating(true);
    try {
      const res = await api.enterSuitcaseLocation({
        location: simLocation,
        language: (i18n.language || "en").split("-")[0],
      });
      if (res.status === "success") {
        toast.info(
          t("suitcase.locationEnteredMsg", {
            location: simLocation,
            isDanger: res.analysis.is_danger_zone
              ? t("common.yes", { defaultValue: "Yes" })
              : t("common.no", { defaultValue: "No" }),
            isHoly: res.analysis.is_holy_place
              ? t("common.yes", { defaultValue: "Yes" })
              : t("common.no", { defaultValue: "No" }),
            defaultValue:
              "Location entered: {{location}}. Danger Zone: {{isDanger}}, Holy Place: {{isHoly}}",
          }),
        );
        setShowSimModal(false);
        setSimLocation("");
      }
    } catch {
      toast.error(
        t("suitcase.simulationError", { defaultValue: "Simulation failed." }),
      );
    } finally {
      setSimulating(false);
    }
  };

  // Calculate TTL/Countdown
  const countdownText = useMemo(() => {
    if (!activeSuitcase) return "";
    try {
      const dep = new Date(activeSuitcase.departure_time);
      const ret = new Date(activeSuitcase.return_time);
      const now = new Date();

      if (now < dep) {
        const diff = Math.ceil((dep - now) / (1000 * 3600 * 24));
        return t("suitcase.departsIn", {
          count: diff,
          defaultValue: "Departs in {{count}} days",
        });
      } else if (now >= dep && now <= ret) {
        const diff = Math.ceil((ret - now) / (1000 * 3600 * 24));
        return t("suitcase.travelingDays", {
          count: diff,
          defaultValue: "Traveling: {{count}} days remaining",
        });
      } else {
        return t("suitcase.tripCompleted", {
          defaultValue: "Trip completed. Unpacking ready.",
        });
      }
    } catch {
      return "";
    }
  }, [activeSuitcase, t]);

  if (loadingInitial) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-primary-brand" />
        <p className="text-sm text-text-brand font-medium">
          {t("suitcase.loadingSuitcase", {
            defaultValue: "Loading your suitcase...",
          })}
        </p>
      </div>
    );
  }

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
                {t("suitcase.headerTitle", {
                  defaultValue: "DressApp's Suitcase",
                })}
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
                {t("suitcase.subtitleText", {
                  defaultValue:
                    "Traveling AI modular planner and safety advisor.",
                })}
              </p>
            </div>
          </div>
        </div>
      </PageHeroBanner>
      <section className="px-[40px] py-[40px] bg-[var(--accent-beige)]  max-[991px]:px-[15px] max-[991px]:py-[30px]
            max-[767px]:px-[15px] max-[767px]:py-[30px]
            max-[480px]:px-[15px] max-[480px]:py-[30px]">
        <button
          onClick={() => nav(-1)}
          className="inline-flex items-center text-[14px] font-bold text-dark-brand mb-5 hover:text-primary-brand">
          <ArrowLeft className="h-4 w-4 me-1 rtl:rotate-180" />{" "}
          {t("common.back")}
        </button>
        <Tabs
          value={activeTab}
          onValueChange={(val) => {
            setActiveTab(val);
            if (val !== "archive") {
              setIsSelectionMode(false);
              setSelectedArchives([]);
            }
          }}
          className="w-full"
        >
          <div className="flex items-center justify-between mb-5 flex-wrap gap-2">
            <TabsList className="inline-flex items-center gap-1 p-[5px] bg-white rounded-full">
              <TabsTrigger
                value="suitcase"
                className="group inline-flex items-center gap-[7px] px-5 py-[10px] rounded-full text-[12px] font-semibold text-[var(--text-color)] bg-transparent border-none transition-all duration-300 cursor-pointer whitespace-nowrap hover:text-[var(--primary-color)] hover:bg-[var(--primary-shadow)] data-[state=active]:!bg-[var(--primary-color)] data-[state=active]:!text-white"
              >
                {t("suitcase.tabTrip", { defaultValue: "Active Trip" })}
              </TabsTrigger>
              <TabsTrigger
                value="archive"
                className="group inline-flex items-center gap-[7px] px-5 py-[10px] rounded-full text-[12px] font-semibold text-[var(--text-color)] bg-transparent border-none transition-all duration-300 cursor-pointer whitespace-nowrap hover:text-[var(--primary-color)] hover:bg-[var(--primary-shadow)] data-[state=active]:!bg-[var(--primary-color)] data-[state=active]:!text-white"
              >
                {t("suitcase.tabArchive", { defaultValue: "Traveling Archive" })}
              </TabsTrigger>
            </TabsList>
            <div className="">
              {activeTab === "suitcase" && viewState !== "gathering" && (
                <Button
                  variant="destructive"
                  className="rounded-xl flex items-center gap-1"
                  onClick={handleUnpack}
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>
                    {t("suitcase.resetTrip", { defaultValue: "Reset" })}
                  </span>
                </Button>
              )}
              {activeTab === "archive" &&
                archives &&
                archives.length > 0 &&
                (isSelectionMode ? (
                  <div className="flex gap-3">
                    <Button
                      variant="outline"
                      className="rounded-xl flex items-center gap-1"
                      onClick={() => {
                        setIsSelectionMode(false);
                        setSelectedArchives([]);
                      }}
                    >
                      <X className="h-4 w-4" />
                      <span>
                        {t("common.cancel", { defaultValue: "Cancel" })}
                      </span>
                    </Button>
                    <Button
                      variant="destructive"
                      className="rounded-xl flex items-center gap-1"
                      onClick={handleDeleteArchives}
                      disabled={selectedArchives.length === 0 || archiveLoading}
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>
                        {t("common.delete", { defaultValue: "Delete" })}{" "}
                        {selectedArchives.length > 0 &&
                          `(${selectedArchives.length})`}
                      </span>
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="outline"
                    className="rounded-xl flex items-center gap-1"
                    onClick={() => setIsSelectionMode(true)}
                  >
                    <CheckSquare className="h-4 w-4" />
                    <span>{t("common.select", { defaultValue: "Select" })}</span>
                  </Button>
                ))}
            </div>
          </div>
          <TabsContent value="suitcase">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              {/* Left Column: View State conditionally */}
              <div className="lg:col-span-7 space-y-6">
                {/* GATHERING INFORMATION VIEW */}
                {viewState === "gathering" && (
                  <div className="space-y-6 animate-in fade-in-50 duration-300">
                    <Card className="rounded-[12px] border border-border bg-white overflow-hidden shadow-sm">
                      <CardContent className="p-5">
                        <div className="">
                          <h2 className="text-[16px] font-bold text-dark-brand mb-1">
                            <i className="fa-solid fa-suitcase-rolling text-primary-brand mr-2"></i>
                            {t("suitcase.planNewTrip", {
                              defaultValue: "Plan a New Trip",
                            })}
                          </h2>
                          <p className="text-[14px] font-semibold text-text-brand mb-4">
                            {t("suitcase.planNewTripDesc", {
                              defaultValue:
                                "Enter details to curate your custom travel outfit checklist.",
                            })}
                          </p>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="">
                            <label className="text-[14px] font-semibold mb-[8px] text-text-brand block">
                              {t("suitcase.destinationsLabel", {
                                defaultValue: "Destinations",
                              })}
                            </label>
                            <Input
                              placeholder={t(
                                "suitcase.destinationsPlaceholder",
                                {
                                  defaultValue:
                                    "e.g. Rome, Vatican City, Tehran",
                                },
                              )}
                              value={destinations}
                              onChange={(e) => setDestinations(e.target.value)}
                            />
                          </div>
                          <div className="">
                            <label className="text-[14px] font-semibold mb-[8px] text-text-brand block">
                              {t("suitcase.purposeLabel", {
                                defaultValue: "Purpose",
                              })}
                            </label>
                            <Select value={purpose} onValueChange={setPurpose}>
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="business">
                                  {t("suitcase.purpose_business", {
                                    defaultValue: "Business trip",
                                  })}
                                </SelectItem>
                                <SelectItem value="pleasure">
                                  {t("suitcase.purpose_pleasure", {
                                    defaultValue: "Hotel vacation / Pleasure",
                                  })}
                                </SelectItem>
                                <SelectItem value="safari">
                                  {t("suitcase.purpose_safari", {
                                    defaultValue: "Safari trip",
                                  })}
                                </SelectItem>
                                <SelectItem value="camping">
                                  {t("suitcase.purpose_camping", {
                                    defaultValue: "Outdoor camping",
                                  })}
                                </SelectItem>
                                <SelectItem value="tracking">
                                  {t("suitcase.purpose_tracking", {
                                    defaultValue: "Tracking / Outdoors",
                                  })}
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="">
                            <label className="text-[14px] font-semibold mb-[8px] text-text-brand block">
                              {t("suitcase.departureTimeLabel", {
                                defaultValue: "Departure Date",
                              })}
                            </label>
                            <Input
                              type="date"
                              value={
                                departureTime &&
                                  typeof departureTime === "string"
                                  ? departureTime.split("T")[0]
                                  : ""
                              }
                              onChange={(e) => setDepartureTime(e.target.value)}
                            />
                          </div>
                          <div className="">
                            <label className="text-[14px] font-semibold mb-[8px] text-text-brand block">
                              {t("suitcase.returnTimeLabel", {
                                defaultValue: "Return Date",
                              })}
                            </label>
                            <Input
                              type="date"
                              value={
                                returnTime && typeof returnTime === "string"
                                  ? returnTime.split("T")[0]
                                  : ""
                              }
                              onChange={(e) => setReturnTime(e.target.value)}
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="">
                            <label className="text-[14px] font-semibold mb-[8px] text-text-brand block">
                              {t("suitcase.preferredStyleLabel", {
                                defaultValue: "Preferred Style",
                              })}
                            </label>
                            <Input
                              placeholder={t("suitcase.stylePlaceholder", {
                                defaultValue:
                                  "e.g. casual modesty, smart-casual, chic",
                              })}
                              value={preferredStyle}
                              onChange={(e) =>
                                setPreferredStyle(e.target.value)
                              }
                            />
                          </div>
                        </div>
                        <div className="">
                          <label className="text-[14px] font-semibold mb-[8px] text-text-brand block">
                            {t("suitcase.tripNotesLabel", {
                              defaultValue: "Trip Notes & Activity Guidelines",
                            })}
                          </label>
                          <Textarea
                            placeholder={t("suitcase.notesPlaceholder", {
                              defaultValue:
                                "e.g. attending gala on day 2, beach activities, mosque visit planned",
                            })}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            className="min-h-[80px]"
                          />
                        </div>
                        <Button
                          onClick={handlePack}
                          disabled={packingLoading}
                          className=" w-full 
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
                                      hover:shadow-[0_10px_30px_rgba(31,92,69,0.22)]"
                        >
                          {packingLoading ? (
                            <>
                              <Loader2 className="h-5 w-5 animate-spin" />
                              {t("suitcase.packButtonLoading", {
                                defaultValue:
                                  "Generative packing model curating wardrobe...",
                              })}
                            </>
                          ) : (
                            <>
                              <Sparkles className="h-5 w-5 text-yellow-300" />
                              {t("suitcase.packButton", {
                                defaultValue: "Pack Suitcase",
                              })}
                            </>
                          )}
                        </Button>
                      </CardContent>
                    </Card>
                  </div>
                )}
                {/* PACKING REVIEW AND REFINEMENT VIEW */}
                {viewState === "reviewing" && packingData && (
                  <div className="space-y-6 animate-in fade-in-50 duration-300">
                    <Card className="rounded-[12px] border border-border bg-white shadow-sm overflow-hidden">
                      <CardContent className="p-5">
                        {/* Modesty or Danger alerts */}
                        {(packingData.danger_zones_info ||
                          packingData.cultural_guidelines) && (() => {
                            const { cultural, danger } = separateModestyAndSafety(
                              packingData.cultural_guidelines,
                              packingData.danger_zones_info
                            );
                            if (!cultural && !danger) return null;
                            return (
                              <div className="rounded-[12px] mb-[15px] border border-red-200 dark:border-red-950/50 bg-red-50/55 dark:bg-red-950/10 p-3 flex flex-col md:flex-row gap-3 items-start">
                                <AlertTriangle className="h-6 w-6 text-red-500 shrink-0" />
                                <div className="space-y-1.5 w-full">
                                  <h3 className="text-[12px] font-semibold text-red-500 dark:text-red-300 text-base">
                                    {t("suitcase.alertTitle", {
                                      defaultValue:
                                        "Modesty & Safety Constraints Detected",
                                    })}
                                  </h3>
                                  {cultural && (
                                    <p className="text-[12px] text-red-500 dark:text-red-400 leading-relaxed font-semibold">
                                      <span className="font-bold underline decoration-red-300/60 mr-1 ml-1">
                                        {t("suitcase.modestyAlertLabel", {
                                          defaultValue: "Modesty & Dress Code:",
                                        })}
                                      </span>
                                      {cultural}
                                    </p>
                                  )}
                                  {danger && (
                                    <p className="text-[12px] text-red-500 dark:text-red-400 leading-relaxed font-semibold">
                                      <span className="font-bold underline decoration-red-300/60 mr-1 ml-1">
                                        {t("suitcase.safetyAlertLabel", {
                                          defaultValue: "Safety & Security:",
                                        })}
                                      </span>
                                      {danger}
                                    </p>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        <Accordion type="multiple" className="w-full space-y-4">
                          {/* Proposed Daily Outfits */}
                          <AccordionItem
                            value="outfits"
                            className="border border-border rounded-[12px] bg-primary-shadow px-[12px]"
                          >
                            <AccordionTrigger className="hover:no-underline">
                              <div className="flex items-center gap-2">
                                <Wand2 className="h-4 w-4 text-primary-brand" />
                                <span className="text-[14px] font-bold text-primary-brand">
                                  {t("suitcase.proposedOutfits", {
                                    defaultValue: "Proposed Daily Outfits",
                                  })}
                                </span>
                              </div>
                            </AccordionTrigger>
                            <AccordionContent>
                              <div className="grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
                                {(Array.isArray(packingData?.outfits)
                                  ? packingData.outfits
                                  : []
                                )
                                  .filter(Boolean)
                                  .map((outfit, idx) => (
                                    <Card
                                      key={idx}
                                      className="rounded-[12px] border border-border overflow-hidden flex flex-col bg-white"
                                    >
                                      <CardHeader className="p-3 border-b border-border">
                                        <div className="flex justify-between items-center">
                                          <h4 className="text-[14px] font-bold text-dark-brand">
                                            {outfit.outfit_name}
                                          </h4>
                                          <Badge className="bg-primary-brand text-white rounded-lg">
                                            {formatTimeToWear(outfit.time_to_wear, t)}
                                          </Badge>
                                        </div>
                                        <div className="flex gap-3 items-center">
                                          <p className="flex text-[12px] font-semibold text-text-brand items-center">
                                            <MapPin className="h-4 w-4 text-text-brand mr-1" />
                                            {outfit.location}
                                          </p>
                                          <span className="text-[12px] font-semibold text-text-brand block">
                                            {outfit.date}
                                          </span>
                                        </div>
                                      </CardHeader>
                                      <OutfitCanvas
                                        outfit={outfit}
                                        onClick={() =>
                                          setFullscreenOutfit(outfit)
                                        }
                                        onOpen3D={() => setTryOn3DOutfit(outfit)}
                                        t={t}
                                        weather={packingData?.weather_context || activeSuitcase?.weather_context || null}
                                        location={outfit.location || activeSuitcase?.destinations || destinations}
                                        occasion={outfit.occasion || activeSuitcase?.preferred_style || preferredStyle || activeSuitcase?.purpose || purpose || "travel"}
                                        onReplaceItem={(role, rep, iss) =>
                                          handleOutfitAestheticReplace(outfit, role, rep, iss)
                                        }
                                      />
                                      <CardContent>
                                        <div className="">
                                          {(Array.isArray(outfit?.items)
                                            ? outfit.items
                                            : []
                                          )
                                            .filter(Boolean)
                                            .map((item, itemIdx) => {
                                              const closetMatch =
                                                findClosetMatch(
                                                  item,
                                                  closet.items,
                                                );
                                              return (
                                                <div
                                                  key={itemIdx}
                                                  className="flex items-center justify-between border-b border-border p-3 gap-1"
                                                >
                                                  <div className="flex items-center gap-2">
                                                    {bestImageUrl(
                                                      closetMatch,
                                                    ) ? (
                                                      <img
                                                        src={bestImageUrl(
                                                          closetMatch,
                                                        )}
                                                        alt={closetMatch.title}
                                                        className="h-9 w-9 rounded-lg object-cover shrink-0"
                                                      />
                                                    ) : (
                                                      <div className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
                                                        <ShoppingBag className="h-4 w-4 text-text-brand" />
                                                      </div>
                                                    )}
                                                    <div className="">
                                                      <h5 className="text-[12px] text-dark-brand font-bold">
                                                        {labelForRole(
                                                          item.role,
                                                          t,
                                                          item,
                                                        )}
                                                      </h5>
                                                      <p className="text-[12px] text-text-brand font-medium">
                                                        {item.description}
                                                      </p>
                                                    </div>
                                                  </div>
                                                  <Badge
                                                    className={
                                                      "hidden md:inline-flex " +
                                                      (item.status === "closet"
                                                        ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                                                        : "bg-amber-100 text-amber-800 hover:bg-amber-200")
                                                    }
                                                  >
                                                    {item.status === "closet"
                                                      ? t(
                                                        "suitcase.inClosetBadge",
                                                        {
                                                          defaultValue:
                                                            "In Closet",
                                                        },
                                                      )
                                                      : t(
                                                        "suitcase.missingBadge",
                                                        {
                                                          defaultValue:
                                                            "Missing",
                                                        },
                                                      )}
                                                  </Badge>
                                                </div>
                                              );
                                            })}
                                        </div>
                                        <p className="text-[12px] font-semibold italic text-text-brand p-3">
                                          {outfit.reasoning}
                                        </p>
                                      </CardContent>
                                    </Card>
                                  ))}
                              </div>
                            </AccordionContent>
                          </AccordionItem>
                          {/* Packing List Checklist */}
                          <AccordionItem
                            value="checklist"
                            className="border border-border rounded-[12px] bg-primary-shadow px-[12px]"
                          >
                            <AccordionTrigger className="hover:no-underline">
                              <div className="flex items-center justify-between w-full pe-4 flex-wrap gap-2">
                                <div className="flex items-center gap-2">
                                  <Luggage className="h-4 w-4 text-primary-brand" />
                                  <span className="text-[14px] font-bold text-primary-brand">
                                    {t("suitcase.packingListChecklist", {
                                      defaultValue: "Packing List Checklist",
                                    })}
                                  </span>
                                </div>
                                <Badge
                                  variant="outline"
                                  className="text-xs bg-muted/50 border-muted-foreground/30"
                                >
                                  {t("suitcase.itemsCount", {
                                    count:
                                      packingData?.packing_list?.length || 0,
                                    defaultValue: "{{count}} Items",
                                  })}
                                </Badge>
                              </div>
                            </AccordionTrigger>
                            <AccordionContent>
                              <Card>
                                <CardContent>
                                  {CATEGORY_ORDER.map((catCode) => {
                                    const items = groupedReviewingList[catCode];
                                    if (!items || items.length === 0)
                                      return null;
                                    const showSuggestions =
                                      deletedCategories.has(catCode);
                                    const suggestions = showSuggestions
                                      ? (closet.items || [])
                                        .filter(
                                          (item) =>
                                            getGroupedCategory(
                                              item.category,
                                            ) === catCode &&
                                            !alreadyPackedIds.has(item.id),
                                        )
                                        .slice(0, 3)
                                      : [];
                                    return (
                                      <div key={catCode} className="space-y-2">
                                        <div className="flex justify-between items-center pb-1 border-b border-border mb-2">
                                          <h3 className="text-[14px] font-bold text-dark-brand">
                                            {labelForCategory(catCode, t)}
                                          </h3>
                                          <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => {
                                              setDialogFilterCategory(catCode);
                                              setClosetDialogOpen(true);
                                            }}
                                            className="text-[12px] px-0 text-primary-brand flex items-center gap-1 font-semibold"
                                          >
                                            <Plus className="h-3 w-3" />
                                            {t("suitcase.addFromClosetBtn", {
                                              defaultValue: "Add from Closet",
                                            })}
                                          </Button>
                                        </div>
                                        <div className="">
                                          {items.map((item) => {
                                            const closetMatch = findClosetMatch(
                                              item,
                                              closet.items,
                                            );
                                            return (
                                              <div
                                                key={item.id}
                                                className="flex items-center justify-between py-3 border-b border-border last:border-b-0"
                                              >
                                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      handleToggleReviewedItem(
                                                        item.id,
                                                        item.checked,
                                                      )
                                                    }
                                                    className="focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-brand focus-visible:ring-offset-1 shrink-0"
                                                    aria-label={t('common.toggleItem', { defaultValue: 'Toggle item' })}
                                                  >
                                                    {item.checked ? (
                                                      <CheckSquare className="h-5 w-5 text-primary-brand" />
                                                    ) : (
                                                      <Square className="h-5 w-5 text-text-brand" />
                                                    )}
                                                  </button>
                                                  {bestImageUrl(closetMatch) ? (
                                                    <img
                                                      src={bestImageUrl(
                                                        closetMatch,
                                                      )}
                                                      alt={closetMatch.title}
                                                      className="h-9 w-9 rounded-full border border-border bg-white object-cover shrink-0 cursor-pointer hover:opacity-80 transition-opacity"
                                                      onClick={() =>
                                                        navigate(
                                                          `/closet/${closetMatch.id}`,
                                                        )
                                                      } role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                                                    />
                                                  ) : (
                                                    <div className="h-9 w-9 rounded-full border border-border bg-muted flex items-center justify-center shrink-0">
                                                      <ShoppingBag className="h-4 w-4 text-text-brand" />
                                                    </div>
                                                  )}
                                                  <div className="flex flex-col min-w-0 flex-1">
                                                    <div className="flex items-center gap-1">
                                                      <h4 className="text-[12px] font-bold text-text-brand">
                                                        {labelForCategory(
                                                          item.category,
                                                          t,
                                                        )}
                                                      </h4>
                                                      {closetMatch && (
                                                        <Badge className="bg-yellow-brand text-[10px] text-primary-brand py-[0px]">
                                                          {t(
                                                            "suitcase.inClosetBadge",
                                                            {
                                                              defaultValue:
                                                                "In Closet",
                                                            },
                                                          )}
                                                        </Badge>
                                                      )}
                                                    </div>
                                                    <div
                                                      className={`${closetMatch ? "cursor-pointer hover:underline text-primary" : ""}`}
                                                      onClick={() =>
                                                        closetMatch &&
                                                        navigate(
                                                          `/closet/${closetMatch.id}`,
                                                        )
                                                      } role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                                                    >
                                                      <p
                                                        className={`text-[12px] font-semibold text-text-brand truncate ${item.checked ? "line-through text-text-brand" : ""}`}
                                                      >
                                                        {formatChecklistItemTitle(item.title, item.is_missing, t, item.category)}
                                                      </p>
                                                    </div>
                                                    {item.recommendation_source && (
                                                      <p className="text-[12px] font-semibold text-primary-brand truncate">
                                                        {t(
                                                          "suitcase.recommendedLabel",
                                                          {
                                                            source:
                                                              formatRecommendationSource(item.recommendation_source, t),
                                                            defaultValue:
                                                              "Recommended: {{source}}",
                                                          },
                                                        )}
                                                      </p>
                                                    )}
                                                  </div>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                  {item.checked ? (
                                                    <Badge className="hidden md:inline-flex bg-primary-brand text-white text-[10px] py-[0px] shrink-0">
                                                      {t("suitcase.packedBadge", {
                                                        defaultValue: "Packed",
                                                      })}
                                                    </Badge>
                                                  ) : null}
                                                  <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => openSwapForChecklistItem(item)}
                                                    title={t("suitcase.swapItem", { defaultValue: "Swap" })}
                                                    aria-label={t("suitcase.swapItem", { defaultValue: "Swap" })}
                                                    data-testid="suitcase-swap-item-btn"
                                                    className="text-primary-brand hover:bg-primary-brand/10 rounded-lg shrink-0"
                                                  >
                                                    <ArrowLeftRight className="h-4 w-4" />
                                                  </Button>
                                                  <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    aria-label={t('common.delete', { defaultValue: 'Delete' })}
                                                    onClick={() =>
                                                      handleDeleteReviewedItem(
                                                        item.id,
                                                      )
                                                    }
                                                    className="text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-lg shrink-0"
                                                  >
                                                    <Trash2 className="h-4 w-4" />
                                                  </Button>
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                        {suggestions.length > 0 && (
                                          <div className="mt-4 p-3 bg-white border border-border rounded-[12px]">
                                            <p className="text-xs font-semibold text-text-brand mb-2 flex items-center gap-1.5">
                                              <Sparkles className="h-3 w-3 text-primary-brand" />
                                              {t(
                                                "suitcase.suggestedReplacements",
                                                {
                                                  defaultValue:
                                                    "Suggested replacements from your closet:",
                                                },
                                              )}
                                            </p>
                                            <div className="flex gap-3 overflow-x-auto pb-1">
                                              {suggestions.map((sugItem) => (
                                                <div
                                                  key={sugItem.id}
                                                  className="flex items-center gap-2 p-2 bg-accent-beige border border-border rounded-[12px] shrink-0 max-w-[200px]"
                                                >
                                                  {bestImageUrl(sugItem) ? (
                                                    <img
                                                      src={bestImageUrl(
                                                        sugItem,
                                                      )}
                                                      alt={sugItem.title}
                                                      className="h-8 w-8 rounded-full bg-white border border-border object-cover shrink-0"
                                                    />
                                                  ) : (
                                                    <div className="h-8 w-8 rounded-full bg-white border border-border flex items-center justify-center shrink-0">
                                                      <ShoppingBag className="h-3.5 w-3.5 text-text-brand" />
                                                    </div>
                                                  )}
                                                  <div className="min-w-0 flex-1">
                                                    <p className="text-xs font-medium truncate text-dark-brand leading-tight">
                                                      {sugItem.title}
                                                    </p>
                                                  </div>
                                                  <Button
                                                    size="icon"
                                                    variant="ghost"
                                                    aria-label={t('common.add', { defaultValue: 'Add' })}
                                                    className="h-7 w-7 rounded-full bg-primary-shadow text-primary-brand shrink-0"
                                                    onClick={() =>
                                                      handleAddFromCloset(
                                                        sugItem,
                                                      )
                                                    }
                                                  >
                                                    <Plus className="h-4 w-4" />
                                                  </Button>
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </CardContent>
                              </Card>
                            </AccordionContent>
                          </AccordionItem>
                          {/* Local Shopping Advisor */}
                          {Array.isArray(packingData?.local_fashion_stores) &&
                            packingData.local_fashion_stores.length > 0 && (
                              <AccordionItem
                                value="advisor"
                                className="border border-yellow-border rounded-[12px] bg-yellow-shadow px-[12px]"
                              >
                                <AccordionTrigger className="hover:no-underline">
                                  <div className="flex items-center gap-2">
                                    <Store className="h-4 w-4 text-primary-brand" />
                                    <span className="text-[14px] font-bold text-primary-brand">
                                      {t("suitcase.localAdvisorHeader", {
                                        defaultValue:
                                          "Local Shopping Advisor (Top 3)",
                                      })}
                                    </span>
                                  </div>
                                </AccordionTrigger>
                                <AccordionContent>
                                  <div className="text-[12px] font-bold text-text-brand mb-4">
                                    {t("suitcase.localAdvisorDesc", {
                                      defaultValue:
                                        "Missing items? Buy them locally in the destination area.",
                                    })}
                                  </div>
                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                    {(Array.isArray(
                                      packingData?.local_fashion_stores,
                                    )
                                      ? packingData.local_fashion_stores
                                      : []
                                    )
                                      .slice(0, 3)
                                      .map((store, idx) => (
                                        <a
                                          key={idx}
                                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(store.name + " " + store.address_or_area)}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="block bg-white p-5 rounded-[12px] space-y-1"
                                        >
                                          <h4 className="text-[14px] font-semibold text-text-brand hover:underline flex items-center gap-1">
                                            <MapPin className="h-3 w-3 text-primary-brand" />
                                            {store.name}
                                          </h4>
                                          <p className="text-[12px] text-primary-brand font-semibold">
                                            {store.address_or_area}
                                          </p>
                                          <p className="text-[12px] text-text-brand font-semibold italic">
                                            {store.why}
                                          </p>
                                        </a>
                                      ))}
                                  </div>
                                </AccordionContent>
                              </AccordionItem>
                            )}
                          {/* Gaps: Missing Clothing Items */}
                          <AccordionItem
                            value="gaps"
                            className="border border-border rounded-[12px] bg-white px-[12px]"
                          >
                            <AccordionTrigger className="hover:no-underline">
                              <div className="flex items-center gap-2">
                                <ShoppingBag className={`h-4 w-4 ${reviewingMissingItems.length > 0 ? "text-red-500" : "text-emerald-500"}`} />
                                <span className="text-[14px] font-bold text-dark-brand">
                                  {t("suitcase.gapsHeader", {
                                    defaultValue:
                                      "Gaps: Missing Clothing Items",
                                  })}
                                </span>
                                {reviewingMissingItems.length > 0 ? (
                                  <Badge variant="destructive" className="text-[10px] py-0 px-2">
                                    {t("suitcase.missingItemsCount", {
                                      count: reviewingMissingItems.length,
                                      defaultValue: `${reviewingMissingItems.length} missing`,
                                    })}
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="text-[10px] py-0 px-2 text-emerald-600 border-emerald-300 bg-emerald-50">
                                    0
                                  </Badge>
                                )}
                              </div>
                            </AccordionTrigger>
                            <AccordionContent>
                              {reviewingMissingItems.length > 0 ? (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                  {reviewingMissingItems.map((m, idx) => (
                                    <div
                                      key={idx}
                                      className="flex flex-col p-3 items-start gap-1 rounded-[12px] bg-white border border-border"
                                    >
                                      <Badge
                                        variant="destructive"
                                        className="uppercase text-[9px]"
                                      >
                                        {labelForRole(m.role, t)}
                                      </Badge>
                                      <h4 className="text-[14px] font-semibold text-dark-brand">
                                        {formatMissingItemDescription(m.description, t, m.role)}
                                      </h4>
                                      {m.reason_needed && (
                                        <p className="text-[12px] text-text-brand font-semibold">
                                          {formatReasonNeeded(m.reason_needed, t)}
                                        </p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div className="flex flex-col items-center justify-center p-4 text-center rounded-[12px] bg-emerald-50/50 border border-emerald-100">
                                  <CheckCircle2 className="h-6 w-6 text-emerald-500 mb-1" />
                                  <p className="text-[13px] font-bold text-emerald-900">
                                    {t("suitcase.noMissingItemsTitle", { defaultValue: "Wardrobe Complete" })}
                                  </p>
                                  <p className="text-[12px] text-emerald-700 max-w-sm mt-0.5">
                                    {t("suitcase.noMissingItems", { defaultValue: "You have all clothing items in your closet for this trip! No gaps were identified." })}
                                  </p>
                                </div>
                              )}
                            </AccordionContent>
                          </AccordionItem>
                        </Accordion>
                        {/* Action buttons */}
                        <div className="flex gap-4 mt-5">
                          <Button
                            onClick={handleApprove}
                            className="w-full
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
                                    hover:shadow-[0_10px_30px_rgba(31,92,69,0.22)]"
                          >
                            {t("suitcase.approveButton", {
                              defaultValue: "Approve",
                            })}
                          </Button>
                          <Button
                            variant="outline"
                            onClick={handleRefineClick}
                            className="w-full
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
                                      hover:shadow-[var(--shadow-medium)]"
                          >
                            <Sparkles className="h-5 w-5 text-primary-brand" />
                            {t("suitcase.refineButton", {
                              defaultValue: "Refine",
                            })}
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                )}
                {/* ACTIVE TRIP WORKSPACE */}
                {viewState === "active" && activeSuitcase && (
                  <div className="space-y-4 animate-in fade-in-50 duration-300">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <Card className="rounded-[12px] border border-border bg-white shadow-sm overflow-hidden">
                        <CardContent className="p-4 flex items-center gap-4">
                          <div className="h-12 w-12 bg-[hsl(var(--accent))]/10 rounded-full flex items-center justify-center shrink-0">
                            <MapPin className="h-6 w-6 text-[hsl(var(--accent))]" />
                          </div>
                          <div>
                            <p className="text-xs font-semibold text-text-brand uppercase">
                              {t("suitcase.destinationsCard", {
                                defaultValue: "Destinations",
                              })}
                            </p>
                            <p className="text-base font-semibold truncate max-w-[220px]">
                              {activeSuitcase.destinations}
                            </p>
                          </div>
                        </CardContent>
                      </Card>
                      <Card className="rounded-[12px] border border-border bg-white shadow-sm overflow-hidden">
                        <CardContent className="p-4 flex items-center gap-4">
                          <div className="h-12 w-12 bg-amber-500/10 rounded-full flex items-center justify-center shrink-0">
                            <Calendar className="h-6 w-6 text-amber-500" />
                          </div>
                          <div>
                            <p className="text-xs font-semibold text-text-brand uppercase">
                              {t("suitcase.statusCard", {
                                defaultValue: "Status",
                              })}
                            </p>
                            <p className="text-base font-semibold">
                              {countdownText}
                            </p>
                          </div>
                        </CardContent>
                      </Card>
                      <Card className="rounded-[12px] border border-border bg-white shadow-sm overflow-hidden">
                        <CardContent className="p-4 flex items-center gap-4">
                          <div className="h-12 w-12 bg-emerald-500/10 rounded-full flex items-center justify-center shrink-0">
                            <Briefcase className="h-6 w-6 text-emerald-500" />
                          </div>
                          <div>
                            <p className="text-xs font-semibold text-text-brand uppercase">
                              {t("suitcase.stylePurposeCard", {
                                defaultValue: "Style & Purpose",
                              })}
                            </p>
                            <p className="text-base font-semibold capitalize">
                              {t(`suitcase.purpose_${activeSuitcase.purpose}`, {
                                defaultValue: activeSuitcase.purpose,
                              })}{" "}
                              · {activeSuitcase.preferred_style}
                            </p>
                          </div>
                        </CardContent>
                      </Card>
                    </div>
                    <Card className="rounded-[12px] border border-border bg-white shadow-sm overflow-hidden">
                      <CardContent className="p-5">
                        {/* Danger / Modesty alert if any */}
                        {(activeSuitcase.cultural_guidelines ||
                          activeSuitcase.danger_zones_info ||
                          activeSuitcase.missing_notes) && (() => {
                            const { cultural, danger } = separateModestyAndSafety(
                              activeSuitcase.cultural_guidelines,
                              activeSuitcase.danger_zones_info,
                              activeSuitcase.missing_notes
                            );
                            if (!cultural && !danger) return null;
                            return (
                              <div className="rounded-[12px] mb-[15px] border border-red-200 dark:border-red-950/50 bg-red-50/55 dark:bg-red-950/10 p-3 flex flex-col md:flex-row gap-3 items-start">
                                <AlertTriangle className="h-6 w-6 text-red-500 shrink-0" />
                                <div className="space-y-1.5 w-full">
                                  <h3 className="text-[12px] font-semibold text-red-500 dark:text-red-300 text-base">
                                    {t("suitcase.alertTitle", {
                                      defaultValue:
                                        "Modesty & Safety Constraints Detected",
                                    })}
                                  </h3>
                                  {cultural && (
                                    <p className="text-[12px] text-red-500 dark:text-red-400 leading-relaxed font-semibold">
                                      <span className="font-bold underline decoration-red-300/60 mr-1 ml-1">
                                        {t("suitcase.modestyAlertLabel", {
                                          defaultValue: "Modesty & Dress Code:",
                                        })}
                                      </span>
                                      {cultural}
                                    </p>
                                  )}
                                  {danger && (
                                    <p className="text-[12px] text-red-500 dark:text-red-400 leading-relaxed font-semibold">
                                      <span className="font-bold underline decoration-red-300/60 mr-1 ml-1">
                                        {t("suitcase.safetyAlertLabel", {
                                          defaultValue: "Safety & Security:",
                                        })}
                                      </span>
                                      {danger}
                                    </p>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        <Accordion type="multiple" className="w-full space-y-4">
                          {/* Proposed Daily Outfits / My Travel Outfits */}
                          <AccordionItem
                            value="outfits"
                            className="border border-border rounded-[12px] bg-primary-shadow px-[12px]"
                          >
                            <AccordionTrigger className="hover:no-underline">
                              <div className="flex items-center gap-2">
                                <Calendar className="h-4 w-4 text-primary-brand" />
                                <span className="text-[14px] font-bold text-primary-brand">
                                  {t("suitcase.myTravelOutfits", {
                                    defaultValue: "My Travel Outfits",
                                  })}
                                </span>
                              </div>
                            </AccordionTrigger>
                            <AccordionContent>
                              <div className="grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
                                {(Array.isArray(activeSuitcase?.outfits)
                                  ? activeSuitcase.outfits
                                  : []
                                )
                                  .filter(Boolean)
                                  .map((outfit, idx) => (
                                    <Card
                                      key={idx}
                                      className="rounded-[12px] border border-border overflow-hidden flex flex-col bg-white"
                                    >
                                      <CardHeader className="p-3 border-b border-border">
                                        <div className="flex justify-between items-center">
                                          <h4 className="text-[14px] font-bold text-dark-brand">
                                            {outfit.outfit_name}
                                          </h4>
                                          <Badge className="bg-primary-brand text-white rounded-lg">
                                            {formatTimeToWear(outfit.time_to_wear, t)}
                                          </Badge>
                                        </div>
                                        <div className="flex gap-3 items-center">
                                          <p className="flex text-[12px] font-semibold text-text-brand items-center">
                                            <MapPin className="h-4 w-4 text-text-brand mr-1" />
                                            {outfit.location}
                                          </p>
                                          <span className="text-[12px] font-semibold text-text-brand block">
                                            {outfit.date}
                                          </span>
                                        </div>
                                      </CardHeader>
                                      <OutfitCanvas
                                        outfit={outfit}
                                        onClick={() => setFullscreenOutfit(outfit)}
                                        onOpen3D={() => setTryOn3DOutfit(outfit)}
                                        t={t}
                                        weather={activeSuitcase?.weather_context || packingData?.weather_context || null}
                                        location={outfit.location || activeSuitcase?.destinations || destinations}
                                        occasion={outfit.occasion || activeSuitcase?.preferred_style || preferredStyle || activeSuitcase?.purpose || purpose || "travel"}
                                        onReplaceItem={(role, rep, iss) =>
                                          handleOutfitAestheticReplace(outfit, role, rep, iss)
                                        }
                                      />
                                      <CardContent>
                                        <div className="">
                                          {(Array.isArray(outfit?.items)
                                            ? outfit.items
                                            : []
                                          )
                                            .filter(Boolean)
                                            .map((item, itemIdx) => {
                                              const matchItem = findClosetMatch(
                                                item,
                                                closet.items,
                                              );
                                              return (
                                                <div
                                                  key={itemIdx}
                                                  className="flex items-center justify-between border-b border-border p-3 gap-1"
                                                >
                                                  <div className="flex items-center gap-2">
                                                    {bestImageUrl(matchItem) ? (
                                                      <img
                                                        src={bestImageUrl(matchItem)}
                                                        alt={matchItem.title}
                                                        className="h-9 w-9 rounded-lg object-cover shrink-0"
                                                      />
                                                    ) : (
                                                      <div className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
                                                        <ShoppingBag className="h-4 w-4 text-text-brand" />
                                                      </div>
                                                    )}
                                                    <div className="">
                                                      <h5 className="text-[12px] text-dark-brand font-bold">
                                                        {labelForRole(item.role, t, item)}
                                                      </h5>
                                                      <p className="text-[12px] text-text-brand font-medium">
                                                        {item.description}
                                                      </p>
                                                    </div>
                                                  </div>
                                                </div>
                                              );
                                            })}
                                        </div>
                                      </CardContent>
                                    </Card>
                                  ))}
                              </div>
                            </AccordionContent>
                          </AccordionItem>
                          {/* Packing List Checklist */}
                          <AccordionItem
                            value="checklist"
                            className="border border-border rounded-[12px] bg-primary-shadow px-[12px]"
                          >
                            <AccordionTrigger className="hover:no-underline">
                              <div className="flex items-center justify-between w-full pe-4 flex-wrap gap-2">
                                <div className="flex items-center gap-2">
                                  <Luggage className="h-4 w-4 text-primary-brand" />
                                  <span className="text-[14px] font-bold text-primary-brand">
                                    {t("suitcase.packingListChecklist", {
                                      defaultValue: "Packing List Checklist",
                                    })}
                                  </span>
                                </div>
                                <Badge
                                  variant="outline"
                                  className="text-xs bg-muted/50 border-muted-foreground/30"
                                >
                                  {t("suitcase.itemsCount", {
                                    count:
                                      activeSuitcase?.packing_list?.length || 0,
                                    defaultValue: "{{count}} Items",
                                  })}
                                </Badge>
                              </div>
                            </AccordionTrigger>
                            <AccordionContent>
                              <div className="my-3">
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    navigate("/closet/add?from=suitcase")
                                  }
                                  className="!gap-1"
                                >
                                  <Plus className="h-3 w-3" />
                                  {t("suitcase.addPurchase", {
                                    defaultValue: "Add Purchase",
                                  })}
                                </Button>
                              </div>
                              {CATEGORY_ORDER.map((catCode) => {
                                const items = groupedActiveList[catCode];
                                if (!items || items.length === 0) return null;
                                return (
                                  <div key={catCode} className="space-y-2">
                                    <div className="flex justify-between items-center pb-1 border-b border-border mb-2">
                                      <h3 className="text-[14px] font-bold text-dark-brand">
                                        {labelForCategory(catCode, t)}
                                      </h3>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => {
                                          setDialogFilterCategory(catCode);
                                          setClosetDialogOpen(true);
                                        }}
                                        className="text-[12px] px-0 text-primary-brand flex items-center gap-1 font-semibold"
                                      >
                                        <Plus className="h-3 w-3" />
                                        {t("suitcase.addFromClosetBtn", {
                                          defaultValue: "Add from Closet",
                                        })}
                                      </Button>
                                    </div>
                                    <div className="divide-y divide-border/60">
                                      {items.map((item) => {
                                        const closetMatch = findClosetMatch(
                                          item,
                                          closet.items,
                                        );
                                        return (
                                          <div
                                            key={item.id}
                                            className="flex items-center justify-between py-2.5"
                                          >
                                            <div className="flex items-center gap-3 min-w-0 flex-1">
                                              <button
                                                type="button"
                                                aria-label={t('common.toggleItem', { defaultValue: 'Toggle item' })}
                                                aria-pressed={Boolean(item.checked)}
                                                onClick={() =>
                                                  handleTogglePackItem(
                                                    item.id,
                                                    item.checked,
                                                  )
                                                }
                                                className="focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-brand focus-visible:ring-offset-1 shrink-0"
                                              >
                                                {item.checked ? (
                                                  <CheckSquare className="h-5 w-5 text-primary-brand" />
                                                ) : (
                                                  <Square className="h-5 w-5 text-text-brand" />
                                                )}
                                              </button>

                                              {bestImageUrl(closetMatch) ? (
                                                <img
                                                  src={bestImageUrl(
                                                    closetMatch,
                                                  )}
                                                  alt={closetMatch.title}
                                                  className="h-9 w-9 rounded-full border border-border bg-white object-cover shrink-0 cursor-pointer hover:opacity-80 transition-opacity"
                                                  onClick={() =>
                                                    navigate(
                                                      `/closet/${closetMatch.id}`,
                                                    )
                                                  } role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                                                />
                                              ) : (
                                                <div className="h-9 w-9 rounded-full border border-border  bg-muted flex items-center justify-center shrink-0">
                                                  <ShoppingBag className="h-4 w-4 text-text-brand" />
                                                </div>
                                              )}

                                              <div className="min-w-0 flex-1">
                                                <div
                                                  className={`min-w-0 ${closetMatch ? "cursor-pointer hover:underline text-primary" : ""}`}
                                                  onClick={() =>
                                                    closetMatch &&
                                                    navigate(
                                                      `/closet/${closetMatch.id}`,
                                                    )
                                                  } role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                                                >
                                                  <p
                                                    className={`text-[12px] font-semibold text-text-brand truncate ${item.checked ? "line-through text-text-brand" : ""}`}
                                                  >
                                                    {formatChecklistItemTitle(item.title, item.is_missing, t, item.category)}
                                                  </p>
                                                </div>
                                                {item.recommendation_source && (
                                                  <p className="text-[12px] font-semibold text-primary-brand truncate">
                                                    {t(
                                                      "suitcase.recommendedLabel",
                                                      {
                                                        source:
                                                          formatRecommendationSource(item.recommendation_source, t),
                                                        defaultValue:
                                                          "Recommended: {{source}}",
                                                      },
                                                    )}
                                                  </p>
                                                )}
                                              </div>
                                            </div>
                                            <div className="flex items-center gap-2">
                                              {item.checked ? (
                                                <Badge className="hidden md:inline-flex bg-primary-brand text-white text-[10px] py-[0px] shrink-0">
                                                  {t("suitcase.packedBadge", {
                                                    defaultValue: "Packed",
                                                  })}
                                                </Badge>
                                              ) : (
                                                <Badge
                                                  variant="outline"
                                                  className="hidden md:inline-flex bg-yellow-brand text-[10px] text-primary-brand py-[0px]"
                                                >
                                                  {t("suitcase.inClosetBadge", {
                                                    defaultValue: "In Closet",
                                                  })}
                                                </Badge>
                                              )}
                                              <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => openSwapForChecklistItem(item)}
                                                title={t("suitcase.swapItem", { defaultValue: "Swap" })}
                                                aria-label={t("suitcase.swapItem", { defaultValue: "Swap" })}
                                                data-testid="suitcase-swap-item-btn"
                                                className="text-primary-brand hover:bg-primary-brand/10 rounded-lg"
                                              >
                                                <ArrowLeftRight className="h-4 w-4" />
                                              </Button>
                                              <Button
                                                variant="ghost"
                                                size="icon"
                                                aria-label={t('common.delete', { defaultValue: 'Delete' })}
                                                onClick={() =>
                                                  handleDeleteActiveItem(
                                                    item.id,
                                                  )
                                                }
                                                className="text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-lg"
                                              >
                                                <Trash2 className="h-4 w-4" />
                                              </Button>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              })}
                            </AccordionContent>
                          </AccordionItem>
                          {/* Local Shopping Advisor */}
                          {Array.isArray(activeSuitcase?.local_fashion_stores) &&
                            activeSuitcase.local_fashion_stores.length > 0 && (
                              <AccordionItem
                                value="advisor"
                                className="border border-yellow-border rounded-[12px] bg-yellow-shadow px-[12px]"
                              >
                                <AccordionTrigger className="hover:no-underline">
                                  <div className="flex items-center gap-2">
                                    <Store className="h-4 w-4 text-primary-brand" />
                                    <span className="text-[14px] font-bold text-primary-brand">
                                      {t("suitcase.localAdvisorHeader", {
                                        defaultValue:
                                          "Local Shopping Advisor (Top 3)",
                                      })}
                                    </span>
                                  </div>
                                </AccordionTrigger>
                                <AccordionContent>
                                  <div className="text-[12px] font-bold text-text-brand mb-4">
                                    {t("suitcase.localAdvisorDesc", {
                                      defaultValue:
                                        "Missing items? Buy them locally in the destination area.",
                                    })}
                                  </div>
                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                    {(Array.isArray(
                                      activeSuitcase?.local_fashion_stores,
                                    )
                                      ? activeSuitcase.local_fashion_stores
                                      : []
                                    )
                                      .slice(0, 3)
                                      .map((store, idx) => (
                                        <a
                                          key={idx}
                                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(store.name + " " + store.address_or_area)}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="block bg-white p-5 rounded-[12px] space-y-1"
                                        >
                                          <h4 className="text-[14px] font-semibold text-text-brand hover:underline flex items-center gap-1">
                                            <MapPin className="h-3 w-3 text-primary-brand" />
                                            {store.name}
                                          </h4>
                                          <p className="text-[12px] text-primary-brand font-semibold">
                                            {store.address_or_area}
                                          </p>
                                          <p className="text-[12px] text-text-brand font-semibold italic">
                                            {store.why}
                                          </p>
                                        </a>
                                      ))}
                                  </div>
                                </AccordionContent>
                              </AccordionItem>
                            )}
                          {/* Gaps: Missing Clothing Items */}
                          <AccordionItem
                            value="gaps"
                            className="border border-border rounded-[12px] bg-white px-[12px]"
                          >
                            <AccordionTrigger className="hover:no-underline">
                              <div className="flex items-center gap-2">
                                <ShoppingBag className={`h-4 w-4 ${activeMissingItems.length > 0 ? "text-red-500" : "text-emerald-500"}`} />
                                <span className="text-[14px] font-bold text-dark-brand">
                                  {t("suitcase.gapsHeader", {
                                    defaultValue:
                                      "Gaps: Missing Clothing Items",
                                  })}
                                </span>
                                {activeMissingItems.length > 0 ? (
                                  <Badge variant="destructive" className="text-[10px] py-0 px-2">
                                    {t("suitcase.missingItemsCount", {
                                      count: activeMissingItems.length,
                                      defaultValue: `${activeMissingItems.length} missing`,
                                    })}
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="text-[10px] py-0 px-2 text-emerald-600 border-emerald-300 bg-emerald-50">
                                    0
                                  </Badge>
                                )}
                              </div>
                            </AccordionTrigger>
                            <AccordionContent>
                              {activeMissingItems.length > 0 ? (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                  {activeMissingItems.map((m, idx) => (
                                    <div
                                      key={idx}
                                      className="flex flex-col p-3 items-start gap-1 rounded-[12px] bg-white border border-border"
                                    >
                                      <Badge
                                        variant="destructive"
                                        className="uppercase text-[9px]"
                                      >
                                        {labelForRole(m.role, t)}
                                      </Badge>
                                      <h4 className="text-[14px] font-semibold text-dark-brand">
                                        {formatMissingItemDescription(m.description, t, m.role)}
                                      </h4>
                                      {m.reason_needed && (
                                        <p className="text-[12px] text-text-brand font-semibold">
                                          {formatReasonNeeded(m.reason_needed, t)}
                                        </p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div className="flex flex-col items-center justify-center p-4 text-center rounded-[12px] bg-emerald-50/50 border border-emerald-100">
                                  <CheckCircle2 className="h-6 w-6 text-emerald-500 mb-1" />
                                  <p className="text-[13px] font-bold text-emerald-900">
                                    {t("suitcase.noMissingItemsTitle", { defaultValue: "Wardrobe Complete" })}
                                  </p>
                                  <p className="text-[12px] text-emerald-700 max-w-sm mt-0.5">
                                    {t("suitcase.noMissingItems", { defaultValue: "You have all clothing items in your closet for this trip! No gaps were identified." })}
                                  </p>
                                </div>
                              )}
                            </AccordionContent>
                          </AccordionItem>
                        </Accordion>
                      </CardContent>
                    </Card>
                  </div>
                )}
              </div>
              {/* Right Column: Chat modal interface */}
              <div className="lg:col-span-5">
                <Card className="h-full flex flex-col rounded-[12px] border border-border bg-white overflow-hidden">
                  {/* Header */}
                  <div className="shrink-0 p-6 border-b border-border">
                    <h5 className="text-[16px] font-bold text-dark-brand">
                      <i className="fa-solid fa-wand-sparkles text-primary-brand mr-2"></i>
                      {t("suitcase.chatHeader", {
                        defaultValue: "Suitcase Assistant Chat",
                      })}
                    </h5>

                    <p className="text-[14px] font-semibold text-text-brand">
                      {t("suitcase.chatDesc", {
                        defaultValue:
                          "Tell me updates about your trip and I'll adjust the fields.",
                      })}
                    </p>
                  </div>
                  {/* Messages */}
                  <CardContent className="flex-1 min-h-0 overflow-y-auto p-6">
                    {(Array.isArray(messages) ? messages : []).map(
                      (msg, index) => (
                        <div
                          key={index}
                          className={`flex ${msg.role === "user"
                            ? "justify-end"
                            : "justify-start"
                            }`}
                        >
                          <div
                            className={`max-w-[85%] px-[15px] py-[5px] text-[12px] leading-relaxed font-bold mb-[15px] ${msg.role === "user"
                              ? "bg-primary-brand text-white rounded-tl-[30px] rounded-tr-[30px] rounded-br-[0px] rounded-bl-[30px]"
                              : "bg-accent-beige text-text-brand rounded-tl-[30px] rounded-tr-[30px] rounded-br-[30px] rounded-bl-[0px]"
                              }`}
                          >
                            {(() => {
                              if (
                                msg.role === "assistant" &&
                                (msg.isWelcome ||
                                  (index === 0 && (!messages || messages.length === 1)) ||
                                  KNOWN_WELCOME_MESSAGES.has((msg.text || "").trim()))
                              ) {
                                return t("suitcase.welcomeChat", {
                                  defaultValue:
                                    "Hello! I am your Suitcase Assistant. Where are we traveling, and what is the plan? You can use the inputs above or simply chat with me.",
                                });
                              }
                              return typeof msg.text === "string"
                                ? msg.text
                                : msg.text
                                  ? JSON.stringify(msg.text)
                                  : "";
                            })()}
                          </div>
                        </div>
                      ),
                    )}

                    {chatLoading && (
                      <div className="flex justify-start">
                        <div className="bg-secondary text-secondary-foreground rounded-2xl rounded-tl-none p-3 text-sm flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-[hsl(var(--accent))]" />

                          {t("suitcase.chatLoading", {
                            defaultValue: "Parsing travel requirements...",
                          })}
                        </div>
                      </div>
                    )}
                  </CardContent>
                  {/* Input Form - Always at bottom */}
                  <div className="p-5">
                    <form
                      onSubmit={handleSendMessage}
                      className="shrink-0 px-[10px] py-[2px] flex items-center gap-2 rounded-full border border-border bg-accent-beige"
                    >
                      {/* Input */}
                      <Input
                        ref={chatInputRef}
                        placeholder={t("suitcase.chatInputPlaceholder", {
                          defaultValue: "Tell your stylist what you need…",
                        })}
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        disabled={chatLoading}
                        className="mb-0 !border-none !bg-transparent !shadow-none !outline-none !ring-0 focus:!border-none focus:!outline-none focus:!ring-0 focus-visible:!outline-none focus-visible:!ring-0"
                      />
                      {/* Send */}
                      <Button
                        type="submit"
                        size="icon"
                        aria-label={t('common.send', { defaultValue: 'Send' })}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--primary-color)] p-0 text-white shadow-[var(--primary-shadow)] transition-all duration-300 hover:-translate-y-[2px] hover:bg-[var(--primary-hover)]"
                        disabled={chatLoading}
                      >
                        <Send className="h-4 w-4 rtl:-scale-x-100" />
                      </Button>
                    </form>
                  </div>
                </Card>
              </div>
            </div>
          </TabsContent>
          <TabsContent value="archive" className="space-y-6">
            <h2 className="text-[16px] text-dark-brand font-bold flex items-center gap-2">
              <Archive className="!h-5 !w-5 text-primary-brand" />
              {t("suitcase.tripPackingArchives", {
                defaultValue: "Trip Packing Archives",
              })}
            </h2>
            {archiveLoading ? (
              <div className="flex justify-center py-10">
                <Loader2 className="h-8 w-8 animate-spin text-[hsl(var(--accent))]" />
              </div>
            ) : !archives || archives.length === 0 ? (
              <div className="text-center py-10 text-text-brand text-sm">
                {t("suitcase.noArchives", {
                  defaultValue:
                    "No archived travel packing lists found. Start a trip to archive it!",
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {(Array.isArray(archives) ? archives : []).map((arch, idx) => {
                  const isSelected = selectedArchives.includes(arch.id);
                  return (
                    <Card
                      key={idx}
                      role="button"
                      tabIndex={0}
                      aria-label={arch.name || arch.destination || t('suitcase.archivedTrip', { defaultValue: 'Archived trip' })}
                      onClick={() => {
                        if (isSelectionMode) {
                          setSelectedArchives((prev) =>
                            prev.includes(arch.id)
                              ? prev.filter((id) => id !== arch.id)
                              : [...prev, arch.id],
                          );
                        } else {
                          setSelectedArchive(arch);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.currentTarget.click();
                        }
                      }}
                      className={`relative rounded-[12px] border bg-white shadow-sm transition-all cursor-pointer overflow-hidden ${isSelected
                        ? "border-primary-brand"
                        : "border-border hover:scale-[1.01] hover:border-primary-brand"
                        }`}
                    >
                      {isSelectionMode && (
                        <div className="absolute top-3 end-3 z-10 text-primary-brand">
                          {isSelected ? (
                            <CheckSquare className="h-5 w-5" />
                          ) : (
                            <Square className="h-5 w-5 text-text-brand" />
                          )}
                        </div>
                      )}
                      <CardHeader className="p-5 pb-0">
                        <CardTitle className="text-[14px] font-bold text-dark-brand flex items-center gap-2 mb-1">
                          <MapPin className="h-4 w-4 text-primary-brand" />
                          {arch.destination}
                        </CardTitle>
                        <CardDescription className="text-[12px] font-semibold text-text-brand">
                          {t("suitcase.tripDates", {
                            dep:
                              arch?.departure_time &&
                                typeof arch.departure_time === "string"
                                ? arch.departure_time.split("T")[0]
                                : "",
                            ret:
                              arch?.return_time &&
                                typeof arch.return_time === "string"
                                ? arch.return_time.split("T")[0]
                                : "",
                            defaultValue: "Trip dates: {{dep}} to {{ret}}",
                          })}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="p-5">
                        <p className="text-[12px] text-text-brand font-semibold capitalize">
                          {t("suitcase.purposeDisplay", {
                            defaultValue: "Purpose",
                          })}
                          :{" "}
                          {t(`suitcase.purpose_${arch.purpose}`, {
                            defaultValue: arch.purpose,
                          })}{" "}
                          ·{" "}
                          {t("suitcase.preferredStyleLabel", {
                            defaultValue: "Style",
                          })}
                          : {arch.preferred_style}
                        </p>
                        <p className="text-[12px] text-text-brand font-semibold mt-2 truncate">
                          {arch.notes ||
                            t("suitcase.archiveNoNotes", {
                              defaultValue: "No notes.",
                            })}
                        </p>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>
        </Tabs>
        {/* GPS SIMULATOR DIALOG */}
        <Dialog open={showSimModal} onOpenChange={setShowSimModal}>
          <DialogContent className="rounded-2xl max-w-md">
            <DialogHeader>
              <DialogTitle>
                {t("suitcase.gpsSimulatorHeader", {
                  defaultValue: "Simulate entering danger zone or holy place",
                })}
              </DialogTitle>
              <DialogDescription>
                {t("suitcase.gpsSimulatorDesc", {
                  defaultValue:
                    'Simulate your GPS coordinates entering a specific location to test instant safety push alerts (e.g. "Islamic Republic of Iran" or "Vatican City").',
                })}
              </DialogDescription>
            </DialogHeader>
            <div className="py-2">
              <Input
                placeholder={t("suitcase.gpsPlaceholder", {
                  defaultValue:
                    "e.g. Islamic Republic of Iran, St. Peter's Basilica",
                })}
                value={simLocation}
                onChange={(e) => setSimLocation(e.target.value)}
                className="rounded-xl"
              />
            </div>
            <DialogFooter className="flex gap-2">
              <Button variant="ghost" onClick={() => setShowSimModal(false)}>
                {t("common.cancel", { defaultValue: "Cancel" })}
              </Button>
              <Button
                onClick={handleSimulateLocation}
                disabled={simulating}
                className="bg-primary-brand text-white rounded-xl"
              >
                {simulating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin me-1" />
                    {t("suitcase.simulating", {
                      defaultValue: "Simulating...",
                    })}
                  </>
                ) : (
                  t("suitcase.simulateLocation", {
                    defaultValue: "Simulate Location Entry",
                  })
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {/* ARCHIVE DETAIL MODAL */}
        <Dialog
          open={!!selectedArchive && !tryOn3DOutfit}
          onOpenChange={(open) => {
            if (!open && !tryOn3DOutfit) setSelectedArchive(null);
          }}
        >
          {selectedArchive && (
            <DialogContent className="rounded-[12px] !max-w-5xl max-h-[85vh] overflow-y-auto">
              <DialogTitle>
                {t("suitcase.archiveDetailsHeader", {
                  destination: selectedArchive.destination,
                  defaultValue: "Archive details: {{destination}}",
                })}
              </DialogTitle>
              <DialogDescription>
                {t("suitcase.tripDates", {
                  dep:
                    selectedArchive?.departure_time &&
                      typeof selectedArchive.departure_time === "string"
                      ? selectedArchive.departure_time.split("T")[0]
                      : "",
                  ret:
                    selectedArchive?.return_time &&
                      typeof selectedArchive.return_time === "string"
                      ? selectedArchive.return_time.split("T")[0]
                      : "",
                  defaultValue: "Trip dates: {{dep}} to {{ret}}",
                })}
              </DialogDescription>
              <div className="space-y-3">
                <div>
                  <h3 className="text-[14px] font-bold text-dark-brand">
                    {t("suitcase.tripDetailsHeader", {
                      defaultValue: "Trip Details",
                    })}
                  </h3>
                  <p className="text-[12px] font-semibold text-text-brand">
                    {t("suitcase.purposeDisplay", { defaultValue: "Purpose" })}:{" "}
                    <span className="font-semibold capitalize">
                      {t(`suitcase.purpose_${selectedArchive.purpose}`, {
                        defaultValue: selectedArchive.purpose,
                      })}
                    </span>{" "}
                    ·{" "}
                    {t("suitcase.preferredStyleLabel", {
                      defaultValue: "Preferred Style",
                    })}
                    :{" "}
                    <span className="font-semibold capitalize">
                      {selectedArchive.preferred_style}
                    </span>
                  </p>
                  {selectedArchive.notes && (
                    <p className="text-[12px] font-semibold text-text-brand italic">
                      {t("suitcase.archiveNotesLabel", {
                        notes: selectedArchive.notes,
                        defaultValue: "Notes: {{notes}}",
                      })}
                    </p>
                  )}
                </div>

                <div>
                  <h4 className="text-[14px] font-bold text-dark-brand mb-2">
                    {t("suitcase.savedOutfitsHeader", {
                      defaultValue: "Saved Outfits",
                    })}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {(Array.isArray(selectedArchive?.outfits)
                      ? selectedArchive.outfits
                      : []
                    )
                      .filter(Boolean)
                      .map((outfit, idx) => (
                        <div
                          key={idx}
                          className="p-3 bg-accent-beige rounded-[12px] border border-border space-y-1"
                        >
                          <div className="flex justify-between items-center text-[10px] text-text-brand">
                            <span className="font-semibold">{outfit.date}</span>
                            <span className="font-semibold">{formatTimeToWear(outfit.time_to_wear, t)}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <h5 className="text-[12px] font-bold text-dark-bold">
                              {outfit.outfit_name}
                            </h5>
                            {buildSuitcase3DOutfit(outfit, closet.items, {
                              findMatch: findClosetMatch,
                              bestImage: bestImageUrl,
                            }).hasVisualItems && (
                              <button
                                type="button"
                                onClick={() => setTryOn3DOutfit(outfit)}
                                className="inline-flex items-center gap-1 rounded-full bg-[#111315] hover:bg-[var(--primary-color)] text-white px-2.5 py-0.5 text-[10px] font-bold transition-colors shrink-0 cursor-pointer"
                                data-testid="suitcase-archive-3d-tryon-btn"
                              >
                                <Sparkles className="h-3 w-3 text-sky-400" />
                                <span>{t("dressing_room_3d.open_button", { defaultValue: "3D Try-On" })}</span>
                              </button>
                            )}
                          </div>
                          <ul className="text-[12px] space-y-0.5 text-text-brand font-semibold mt-1.5 list-disc list-inside">
                            {(Array.isArray(outfit?.items) ? outfit.items : [])
                              .filter(Boolean)
                              .map((it, itIdx) => (
                                <li key={itIdx}>
                                  {labelForRole(it.role, t, it)}: {it.description}
                                </li>
                              ))}
                          </ul>
                        </div>
                      ))}
                  </div>
                </div>

                {archiveMissingItems.length > 0 && (
                  <div>
                    <h4 className="text-[14px] font-bold text-dark-brand mb-2 flex items-center gap-1.5">
                      <ShoppingBag className="h-4 w-4 text-red-500" />
                      <span>
                        {t("suitcase.archiveMissingItemsHeader", {
                          defaultValue: "Missing Clothing Items (Gaps)",
                        })}
                      </span>
                      <Badge variant="destructive" className="text-[10px] py-0 px-2">
                        {archiveMissingItems.length}
                      </Badge>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {archiveMissingItems.map((m, idx) => (
                        <div
                          key={idx}
                          className="flex flex-col p-3 items-start gap-1 rounded-[12px] bg-white border border-border"
                        >
                          <Badge variant="destructive" className="uppercase text-[9px]">
                            {labelForRole(m.role, t)}
                          </Badge>
                          <h5 className="text-[12px] font-semibold text-dark-brand">
                            {formatMissingItemDescription(m.description, t, m.role)}
                          </h5>
                          {m.reason_needed && (
                            <p className="text-[11px] text-text-brand font-semibold">
                              {formatReasonNeeded(m.reason_needed, t)}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <h4 className="text-[14px] font-bold text-dark-brand mb-2">
                    {t("suitcase.archivedChecklistHeader", {
                      defaultValue: "Archived Packing Checklist",
                    })}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(Array.isArray(selectedArchive?.packing_list)
                      ? selectedArchive.packing_list
                      : []
                    ).map((it, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-2 text-xs p-1.5 bg-white border border-border rounded-full"
                      >
                        <div className="h-2 w-2 rounded-full bg-primary-brand shrink-0" />
                        <span className="text-[10px] font-semibold text-text-brand truncate">
                          {formatChecklistItemTitle(it.title, it.is_missing, t, it.category)}
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[8px] font-bold text-dark-brand uppercase ms-auto shrink-0"
                        >
                          {labelForCategory(it.category, t)}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button
                  onClick={() => setSelectedArchive(null)}
                  className="rounded-xl"
                >
                  {t("common.close", { defaultValue: "Close" })}
                </Button>
              </DialogFooter>
            </DialogContent>
          )}
        </Dialog>
        {/* Full screen outfit view */}
        <Dialog
          open={!!fullscreenOutfit && !tryOn3DOutfit && !closetDialogOpen}
          onOpenChange={(open) => {
            if (!open && !tryOn3DOutfit && !closetDialogOpen) setFullscreenOutfit(null);
          }}
        >
          <DialogContent className="sm:max-w-4xl max-h-[85vh] overflow-y-auto">
            {fullscreenOutfit && (
              <>
                <DialogHeader>
                  <div className="flex gap-2 items-start">
                    <DialogTitle>{fullscreenOutfit.outfit_name}</DialogTitle>
                    <Badge>{formatTimeToWear(fullscreenOutfit.time_to_wear, t)}</Badge>
                  </div>
                  <DialogDescription className="flex items-center gap-1">
                    <MapPin className="h-4 w-4 text-primary-brand" />
                    {fullscreenOutfit.location} - {fullscreenOutfit.date}
                  </DialogDescription>
                </DialogHeader>
                {/* Outfit Canvas(es) */}
                <div className="flex gap-3">
                  {(() => {
                    const items = Array.isArray(fullscreenOutfit?.items)
                      ? fullscreenOutfit.items
                      : [];

                    const outerwearItem = items.find(
                      (i) => i?.role === "outerwear" || i?.role === "outer_layer" || i?.role === "mid_layer",
                    );
                    const hasTopOrDress = items.some(
                      (i) => i?.role === "top" || i?.role === "base_layer" || i?.role === "dress",
                    );

                    let hasValidOuterwearImage = false;
                    if (outerwearItem) {
                      const match = findClosetMatch(
                        outerwearItem,
                        closet.items,
                      );
                      hasValidOuterwearImage = !!(match && bestImageUrl(match));
                    }

                    if (hasValidOuterwearImage && hasTopOrDress) {
                      return (
                        <>
                          <div className="rounded-2xl border border-border overflow-hidden bg-muted/10 relative flex items-center justify-center shadow-sm w-full">
                            <OutfitCanvas
                              outfit={fullscreenOutfit}
                              excludeRoles={["top", "dress"]}
                              className="border-none hover:opacity-100 cursor-default"
                              t={t}
                              weather={packingData?.weather_context || activeSuitcase?.weather_context || null}
                              location={fullscreenOutfit.location || activeSuitcase?.destinations || destinations}
                              occasion={fullscreenOutfit.occasion || activeSuitcase?.preferred_style || preferredStyle || activeSuitcase?.purpose || purpose || "travel"}
                              showAestheticNotice={false}
                            />
                          </div>
                          <div className="rounded-2xl border border-border overflow-hidden bg-muted/10 relative flex items-center justify-center shadow-sm w-full">
                            <OutfitCanvas
                              outfit={fullscreenOutfit}
                              excludeRoles={["outerwear"]}
                              className="border-none hover:opacity-100 cursor-default"
                              t={t}
                              weather={packingData?.weather_context || activeSuitcase?.weather_context || null}
                              location={fullscreenOutfit.location || activeSuitcase?.destinations || destinations}
                              occasion={fullscreenOutfit.occasion || activeSuitcase?.preferred_style || preferredStyle || activeSuitcase?.purpose || purpose || "travel"}
                              showAestheticNotice={false}
                            />
                          </div>
                        </>
                      );
                    }

                    return (
                      <div className="rounded-2xl border border-border overflow-hidden bg-muted/10 relative flex items-center justify-center shadow-sm w-full">
                        <OutfitCanvas
                          outfit={fullscreenOutfit}
                          className="border-none hover:opacity-100 cursor-default"
                          t={t}
                          weather={packingData?.weather_context || activeSuitcase?.weather_context || null}
                          location={fullscreenOutfit.location || activeSuitcase?.destinations || destinations}
                          occasion={fullscreenOutfit.occasion || activeSuitcase?.preferred_style || preferredStyle || activeSuitcase?.purpose || purpose || "travel"}
                          showAestheticNotice={false}
                          onEvaluationChange={setFullscreenEval}
                          onReplaceItem={(role, rep, iss) =>
                            handleOutfitAestheticReplace(fullscreenOutfit, role, rep, iss)
                          }
                        />
                      </div>
                    );
                  })()}
                </div>
                {(() => {
                  const effectiveFullscreenEval =
                    fullscreenEval || fullscreenOutfit?.aesthetic_evaluation || null;
                  const hasNotice =
                    effectiveFullscreenEval &&
                    ((Array.isArray(effectiveFullscreenEval.issues) &&
                      effectiveFullscreenEval.issues.length > 0) ||
                      Boolean(effectiveFullscreenEval.wardrobe_gap_note));
                  if (!hasNotice) return null;
                  return (
                    <OutfitAestheticNotice
                      evaluation={effectiveFullscreenEval}
                      defaultExpanded={true}
                      outfitItems={fullscreenOutfit.items}
                      closetItems={closet.items}
                      onReplaceItem={(role, rep, iss) =>
                        handleOutfitAestheticReplace(fullscreenOutfit, role, rep, iss)
                      }
                    />
                  );
                })()}
                {/* Item List & Reasoning */}
                <div className="space-y-4 flex-1">
                  <h4 className="text-[14px] font-bold text-dark-brand">
                    {t("suitcase.outfitPieces", {
                      defaultValue: "Outfit Pieces",
                    })}
                  </h4>
                  <div className="space-y-2.5">
                    {(Array.isArray(fullscreenOutfit?.items)
                      ? fullscreenOutfit.items
                      : []
                    ).map((item, idx) => {
                      const closetMatch = findClosetMatch(item, closet.items);
                      return (
                        <div
                          key={idx}
                          className="flex items-center justify-between border border-border p-3 gap-1 bg-primary-shadow rounded-[12px]"
                        >
                          <div className="flex items-center gap-3">
                            {bestImageUrl(closetMatch) ? (
                              <img
                                src={bestImageUrl(closetMatch)}
                                alt={closetMatch.title}
                                className="h-10 w-10 rounded-lg object-cover shrink-0 cursor-pointer hover:opacity-85"
                                onClick={() => {
                                  setFullscreenOutfit(null);
                                  navigate(`/closet/${closetMatch.id}`);
                                }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                              />
                            ) : (
                              <div className="h-10 w-10 rounded-lg bg-muted flex items-center justify-center shrink-0">
                                <ShoppingBag className="h-4.5 w-4.5 text-text-brand" />
                              </div>
                            )}

                            <div className="">
                              <h5 className="text-[12px] text-dark-brand font-bold">
                                {labelForRole(item.role, t, item)}
                              </h5>
                              <p className="text-[12px] text-text-brand font-medium">
                                {item.description}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Badge
                              className={
                                "hidden md:inline-flex " +
                                (item.status === "closet"
                                  ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                                  : "bg-amber-100 text-amber-800 hover:bg-amber-200")
                              }
                            >
                              {item.status === "closet"
                                ? t("suitcase.inClosetBadge", {
                                  defaultValue: "In Closet",
                                })
                                : t("suitcase.missingBadge", {
                                  defaultValue: "Missing",
                                })}
                            </Badge>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openSwapForOutfitPiece(fullscreenOutfit, idx, item)}
                              data-testid="suitcase-outfit-swap-piece-btn"
                              className="h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 border-primary-brand/30 text-primary-brand hover:bg-primary-brand/10"
                            >
                              <ArrowLeftRight className="h-3 w-3" />
                              <span>{t("suitcase.swapItem", { defaultValue: "Swap" })}</span>
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {fullscreenOutfit.reasoning && (
                    <div className="">
                      <h4 className="text-[14px] font-bold text-dark-brand">
                        {t("suitcase.stylistNotes", {
                          defaultValue: "Stylist Notes",
                        })}
                      </h4>
                      <p className="text-[12px] font-semibold italic text-text-brand pt-2">
                        {fullscreenOutfit.reasoning}
                      </p>
                    </div>
                  )}
                </div>
                <DialogFooter className="gap-2 sm:gap-2">
                  <Button
                    type="button"
                    disabled={!fullscreen3DHasVisuals}
                    onClick={() => setTryOn3DOutfit(fullscreenOutfit)}
                    className="group rounded-full h-auto text-xs font-semibold inline-flex items-center gap-2 px-5 py-2 shadow-xs !bg-[#111315] !text-white border border-[#111315] hover:!bg-[var(--primary-color)] hover:!border-[var(--primary-color)] transition-all disabled:opacity-50"
                    data-testid="suitcase-modal-3d-tryon-btn"
                  >
                    <Sparkles className="!h-3.5 !w-3.5 text-sky-400 group-hover:text-sky-300 transition-colors" />
                    <span>{t("dressing_room_3d.open_button", { defaultValue: "3D Try-On" })}</span>
                  </Button>
                  <Button onClick={() => setFullscreenOutfit(null)}>
                    {t("suitcase.close", { defaultValue: "Close" })}
                  </Button>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>
        {/* ADD FROM CLOSET DIALOG */}
        <AddFromClosetDialog
          open={closetDialogOpen}
          onOpenChange={(nextOpen) => {
            setClosetDialogOpen(nextOpen);
            if (!nextOpen) setSwapTarget(null);
          }}
          initialCategory={dialogFilterCategory}
          onSelect={swapTarget ? handleSwapClosetItem : handleAddFromCloset}
          alreadyPackedIds={alreadyPackedIds}
          swapTarget={swapTarget}
        />
        {tryOn3DOutfit && tryOn3DData && (
          <DressingRoom3D
            open={Boolean(tryOn3DOutfit)}
            onOpenChange={(open) => {
              if (!open) setTryOn3DOutfit(null);
            }}
            outfit={tryOn3DData.outfit}
            outfitItems={tryOn3DData.outfitItems}
            measurements={user?.body_measurements || user?.measurements}
            sex={user?.gender || user?.sex || "female"}
            skinColor={user?.skin_tone}
            hair={user?.hair}
            shapeParams={user?.avatar_shape_params || {}}
            weather={activeSuitcase?.weather_context || packingData?.weather_context || null}
            location={tryOn3DOutfit?.location || activeSuitcase?.destinations || destinations || null}
            occasion={tryOn3DOutfit?.occasion || activeSuitcase?.preferred_style || preferredStyle || "travel"}
            closetItems={closet.items}
            onReplaceItem={handleDressingRoom3DReplace}
            initialShowAvatar={true}
          />
        )}
      </section>
    </>
  );
}

function AddFromClosetDialog({
  open,
  onOpenChange,
  initialCategory,
  onSelect,
  alreadyPackedIds,
  swapTarget = null,
}) {
  const { t } = useTranslation();
  const closet = useClosetStore({ prewarm: true });
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState(
    initialCategory || "all",
  );

  // Synchronize category selection if initialCategory changes when opening
  useEffect(() => {
    if (open) {
      setSelectedCategory(initialCategory || "all");
      setSearchQuery("");
    }
  }, [open, initialCategory]);

  const filteredItems = useMemo(() => {
    if (!closet.items) return [];
    return closet.items.filter((item) => {
      // 1. Category filter
      if (selectedCategory !== "all") {
        const itemCat = getGroupedCategory(item.category);
        if (itemCat !== selectedCategory) return false;
      }
      // 2. Search query filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        const title = (item.title || item.name || "").toLowerCase();
        const color = (item.color || "").toLowerCase();
        const brand = (item.brand || "").toLowerCase();
        if (
          !title.includes(query) &&
          !color.includes(query) &&
          !brand.includes(query)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [closet.items, selectedCategory, searchQuery]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-[20px] max-w-xl max-h-[80vh] flex flex-col p-5">
        <DialogTitle className="flex items-center gap-2">
          {swapTarget ? (
            <ArrowLeftRight className="h-5 w-5 text-primary-brand" />
          ) : (
            <Luggage className="h-5 w-5 text-primary-brand" />
          )}
          {swapTarget
            ? t("suitcase.swapItemHeader", { defaultValue: "Swap Garment" })
            : t("suitcase.addFromClosetHeader", {
                defaultValue: "Add Garment from Closet",
              })}
        </DialogTitle>
        <DialogDescription>
          {swapTarget
            ? t("suitcase.swapItemDesc", {
                item: swapTarget.label,
                defaultValue: "Choose a replacement from your closet for {{item}}.",
              })
            : t("suitcase.addFromClosetDesc", {
                defaultValue:
                  "Choose a garment from your closet to pack in your suitcase.",
              })}
        </DialogDescription>
        {/* Filters and search bar */}
        <div className="space-y-3 my-2">
          <Input
            placeholder={t("suitcase.searchClosetPlaceholder", {
              defaultValue: "Search by title, color, brand...",
            })}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className=""
          />
          <div className="flex flex-wrap gap-1.5 pb-2">
            <Button
              variant={selectedCategory === "all" ? "default" : "outline"}
              onClick={() => setSelectedCategory("all")}
              className="h-8 rounded-lg text-xs"
            >
              {t("suitcase.allCategories", { defaultValue: "All" })}
            </Button>
            {CATEGORY_ORDER.filter((cat) => cat !== "other").map((cat) => (
              <Button
                key={cat}
                variant={selectedCategory === cat ? "default" : "outline"}
                onClick={() => setSelectedCategory(cat)}
                className="h-8 rounded-lg text-xs"
              >
                {labelForCategory(cat, t)}
              </Button>
            ))}
          </div>
        </div>
        {/* Closet items grid */}
        <div className="flex-1 overflow-y-auto min-h-[300px] pe-1">
          {filteredItems.length === 0 ? (
            <div className="text-center py-10 text-text-brand text-sm">
              {t("suitcase.noClosetItemsFound", {
                defaultValue: "No items match your filters.",
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filteredItems.map((item) => {
                const isCurrent = Boolean(
                  swapTarget?.currentItemId && String(item.id) === String(swapTarget.currentItemId),
                );
                const isDisabled =
                  isCurrent || (!swapTarget?.allowAlreadyPacked && alreadyPackedIds.has(item.id));
                return (
                <div
                  key={item.id}
                  onClick={() => !isDisabled && onSelect(item)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                  className={`group relative cursor-pointer border border-border bg-card rounded-[12px] overflow-hidden shadow-sm transition-all ${isDisabled
                    ? "opacity-55 pointer-events-none"
                    : "hover:border-primary-brand"
                    }`}
                >
                  <div className="aspect-square bg-accent-beige relative flex items-center justify-center overflow-hidden">
                    {bestImageUrl(item) ? (
                      <img
                        src={bestImageUrl(item)}
                        alt={item.title}
                        className="object-cover w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    ) : (
                      <ShoppingBag className="h-8 w-8 text-text-brand" />
                    )}
                    {isCurrent ? (
                      <Badge className="absolute top-2 end-2 bg-dark-brand/90 text-white">
                        {t("suitcase.currentBadge", { defaultValue: "Current" })}
                      </Badge>
                    ) : alreadyPackedIds.has(item.id) ? (
                      <Badge className="absolute top-2 end-2 bg-primary/95 text-white">
                        {t("suitcase.packedBadge", { defaultValue: "Packed" })}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="p-2 border-t border-border bg-card/60 backdrop-blur-sm">
                    <p className="text-[12px] font-bold truncate text-dark-brand">
                      {item.title || item.name || t('common.untitled', { defaultValue: 'Untitled' })}
                    </p>
                    <p className="text-[10px] text-text-brand truncate font-semibold">
                      {labelForCategory(item.category, t)}
                    </p>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
        <DialogFooter className="pt-4">
          <Button
            onClick={() => onOpenChange(false)}
          >
            {t("common.close", { defaultValue: "Close" })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function SuitcaseWithBoundary() {
  return (
    <SuitcaseErrorBoundary>
      <Suitcase />
    </SuitcaseErrorBoundary>
  );
}
