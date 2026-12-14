import { useEffect, useRef, useState, useMemo, lazy, Suspense } from "react";
import {
  Link,
  useNavigate,
  useSearchParams,
  useLocation,
} from "react-router-dom";
import { useTranslation } from "react-i18next";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  Upload,
  Plus,
  Loader2,
  Eye,
  Wand2,
  Shirt,
  Store,
  HandCoins,
  Gift,
  Repeat,
  Trash2,
  Save,
  Tag,
  AlertTriangle,
  AlertCircle,
  X,
  Sparkles,
  Camera,
  RefreshCw,
  QrCode,
  ChevronDown,
  ChevronUp,
  Link2,
  FileText,
  Folder,
  Check,
  Image as ImageIcon,
  Calendar,
  Clock,
  Zap,
  Layers,
  Lock,
  Box,
} from "lucide-react";

const DressingRoom3D = lazy(() => import("@/components/DressingRoom3D"));
import { resolveGarmentSlot } from "@/components/GarmentMesh3D";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { cn, sha256File, aHashFile, colorSignatureFile } from "@/lib/utils";
import { findDuplicatesInCloset } from "@/lib/duplicateDetection";
import { closetStore } from "@/lib/closetStore";
import { bestImageUrl, resolveMediaUrl } from "@/lib/itemImage";
import { useClosetStore, useClosetItems } from "@/lib/useClosetStore";
import { workStore } from "@/lib/workStore";
import DuplicatePreflightDialog from "@/components/DuplicatePreflightDialog";
import { DppScanner } from "@/components/DppScanner";
import { WeightedList, normalizeWeightedTags } from "@/components/WeightedList";
import { ScanningPipeline } from "@/components/ScanningPipeline";
import { useAuth } from "@/lib/auth";
import { deriveSizeFromPreferences } from "@/lib/size_preferences";
import {
  labelForCategory,
  resolveCanonicalCategoryValue,
  FIT_OPTIONS,
  labelForFit,
  labelForDressCode,
  labelForGender,
  labelForPattern,
  labelForSeason,
  labelForState,
  labelForCondition,
  labelForQuality,
  labelForIntent,
  labelForItemType,
  labelForColor,
  labelForSubCategory,
  canonicalSubCategoryKey,
  canonicalCategoryForSubCategory,
  labelForTag,
  labelForMaterial,
  slug,
} from "@/lib/taxonomy";
import {
  isDrapedClothCandidate,
  detectDrapedClothType,
  buildDrapedClothPatch,
  DRAPED_CLOTH_TYPES,
} from "@/lib/drapedClothSwitcher";
import { toast } from "sonner";
import { useRememberedDirectory } from "@/hooks/useRememberedDirectory";
import { useTierLimits } from "@/hooks/useTierLimits";
import ClosetBanner from "../assets/img/inner6.webp";
import { PageHeroBanner } from '@/components/ui/PageHeroBanner';
/* -------------------- constants -------------------- */
const CATEGORY_OPTIONS = [
  "Base Layer",
  "Mid Layer",
  "Outer Layer / Shell",
  "Bottom",
  "Full Body",
  "Footwear",
  "Accessories",
  "Underwear",
];
const DRESS_CODE_OPTIONS = [
  "casual",
  "smart-casual",
  "business",
  "formal",
  "athletic",
  "traditional",
];
const GENDER_OPTIONS = ["men", "women", "unisex", "kids"];
const SEASON_OPTIONS = ["spring", "summer", "fall", "winter", "all"];
const STATE_OPTIONS = ["new", "used"];
const CONDITION_OPTIONS = ["bad", "fair", "good", "excellent"];
const QUALITY_OPTIONS = ["budget", "mid", "premium", "luxury"];
const PATTERN_OPTIONS = [
  "solid",
  "printed",
  "embroidered",
  "striped",
  "plaid",
  "floral",
  "herringbone",
  "polka",
  "paisley",
  "geometric",
  "abstract",
  "camouflage",
];
const INTENT_OPTIONS = [
  {
    value: "own",
    icon: Shirt,
    tone: "!bg-slate-900 text-white border-slate-900",
  },
  {
    value: "for_sale",
    icon: HandCoins,
    tone: "bg-amber-900 text-white border-amber-900",
  },
  {
    value: "donate",
    icon: Gift,
    tone: "bg-emerald-900 text-white border-emerald-900",
  },
  {
    value: "swap",
    icon: Repeat,
    tone: "bg-sky-900 text-white border-sky-900",
  },
  {
    value: "rent",
    icon: Calendar,
    tone: "bg-indigo-900 text-white border-indigo-900",
  },
];

const getDefaultCurrency = () => {
  try {
    const locale = (navigator.language || "en-US").toUpperCase();
    const country = locale.split("-")[1];

    const countryToCurrency = {
      US: "USD",
      IL: "ILS",
      GB: "GBP",
      JP: "JPY",
      IN: "INR",
      RU: "RUB",
      CN: "CNY",
      TW: "TWD",
      HK: "HKD",
      CA: "CAD",
      AU: "AUD",
      NZ: "NZD",
      CH: "CHF",
      BR: "BRL",
      MX: "MXN",
      AR: "ARS",
      CL: "CLP",
      CO: "COP",
      PE: "PEN",
      UY: "UYU",
      ZA: "ZAR",
      SG: "SGD",
      MY: "MYR",
      TH: "THB",
      ID: "IDR",
      PH: "PHP",
      KR: "KRW",
      AE: "AED",
      SA: "SAR",
      EG: "EGP",
      TR: "TRY",
      SE: "SEK",
      NO: "NOK",
      DK: "DKK",
      PL: "PLN",
    };

    if (country && countryToCurrency[country]) {
      return countryToCurrency[country];
    }

    const lang = locale.split("-")[0].toLowerCase();
    const langToCurrency = {
      he: "ILS",
      ja: "JPY",
      hi: "INR",
      ru: "RUB",
      zh: "CNY",
      de: "EUR",
      fr: "EUR",
      it: "EUR",
      es: "EUR",
      pt: "EUR",
      ar: "AED",
    };

    return langToCurrency[lang] || "USD";
  } catch (e) {
    return "USD";
  }
};

const fileToBase64 = async (file, maxSide = 1280, quality = 0.8) => {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      if (typeof dataUrl !== "string") {
        return reject(new Error("Failed to read image as data URL"));
      }
      const img = new Image();
      img.onload = () => {
        let width = img.naturalWidth || img.width || 0;
        let height = img.naturalHeight || img.height || 0;
        if (!width || !height) {
          const comma = dataUrl.indexOf(",");
          return resolve(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
        }
        if (width > maxSide || height > maxSide) {
          if (width > height) {
            height = Math.round((height * maxSide) / width);
            width = maxSide;
          } else {
            width = Math.round((width * maxSide) / height);
            height = maxSide;
          }
        }
        try {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            const comma = dataUrl.indexOf(",");
            return resolve(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
          }
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const outDataUrl = canvas.toDataURL("image/jpeg", quality);
          canvas.width = 0;
          canvas.height = 0;
          const comma = outDataUrl.indexOf(",");
          resolve(comma >= 0 ? outDataUrl.slice(comma + 1) : outDataUrl);
        } catch (_) {
          const comma = dataUrl.indexOf(",");
          resolve(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
        }
      };
      img.onerror = () => {
        const comma = dataUrl.indexOf(",");
        resolve(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
      };
      img.src = dataUrl;
    };
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
};

import { formatCurrency } from "@/lib/currency";

const fmtCents = (cents, cur = "USD") => formatCurrency(cents, cur);

const blankFields = () => ({
  name: "",
  title: "",
  caption: "",
  category: "",
  sub_category: "",
  item_type: "",
  brand: "",
  gender: "",
  dress_code: "",
  fit: "",
  season: [],
  tradition: "",
  colors: [],
  fabric_materials: [],
  pattern: "",
  state: "",
  condition: "",
  quality: "",
  // Price defaults to 0 (whole-unit display) — was empty before
  // which surfaced as "—" everywhere downstream and forced users
  // through an awkward "first time you set a price" path. ``currency``
  // defaults to USD but ItemDetail lets the user change it later;
  // the marketplace card now honours whatever's on the item.
  size: "",
  price_cents: 0,
  currency: getDefaultCurrency(),
  marketplace_intent: "own",
  repair_advice: "",
  tags: [],
  image_quality_status: "",
  image_quality_reason: "",
  reconstruction_prompt: "",
  footwear_anatomy: null,
  garment_anatomy: null,
});
const sanitizeArabicBleedInHebrew = (text) => {
  if (!text || typeof text !== "string") return text;
  let s = text;
  s = s.replace(/\bدرابيه(?:ات)?\b/gi, "כיווצים");
  s = s.replace(/\bدرابية\b/gi, "כיווצים");
  s = s.replace(/\bكشكש(?:ة|ات)?\b|\bكشكش(?:ة|ات)?\b/gi, "כיווצים");
  s = s.replace(/\bمكشكש\b|\bمكشكش\b/gi, "מכווץ");
  s = s.replace(/\bكورسيه\b/gi, "מחוך");
  s = s.replace(/\bشيفון\b|\bشيفون\b/gi, "שיפון");
  s = s.replace(/\bساتان\b/gi, "סאטן");
  s = s.replace(/\bدانتيل\b/gi, "תחרה");
  s = s.replace(/\bبليسيه\b/gi, "פליסה");
  s = s.replace(/\bبليزر\b|\bبليزار\b/gi, "בלייזר");
  s = s.replace(/\bسحاب\b/gi, "רוכסן");
  s = s.replace(/\bأزرار\b/gi, "כפתורים");
  s = s.replace(/\bتطريز\b|\bتطريז\b/gi, "רקמה");
  s = s.replace(/\bمطرز(?:ة)?\b/gi, "רקום");
  s = s.replace(/\bياقة\b/gi, "צווארון");
  s = s.replace(/(^|[^\u0590-\u05ea])מנוספת(?=$|[^\u0590-\u05ea])/gu, '$1מכווצת');
  s = s.replace(/(^|[^\u0590-\u05ea])מנוסף(?=$|[^\u0590-\u05ea])/gu, '$1מכווץ');
  s = s.replace(/(^|[^\u0590-\u05ea])מנוספות(?=$|[^\u0590-\u05ea])/gu, '$1מכווצות');
  s = s.replace(/(^|[^\u0590-\u05ea])מנוספים(?=$|[^\u0590-\u05ea])/gu, '$1מכווצים');
  // Clean up any remaining rogue Arabic letters
  s = s.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]+/g, " ").replace(/\s{2,}/g, " ").trim();
  return s;
};

const formatDetectedGarmentLabel = (raw, t) => {
  if (!raw) return "";
  const str = String(raw).trim();
  const slug = str.toLowerCase().replace(/[\s\-]+/g, "_");

  // 1. Direct item_type / sub_category check via labelForItemType
  const direct = labelForItemType(str, t);
  if (direct && direct.toLowerCase() !== str.toLowerCase() && direct.toLowerCase() !== slug) {
    return direct;
  }

  // 2. Direct sub_category / subcategories lookup
  const sub = t(`taxonomy.sub_category.${slug}`, { defaultValue: "" });
  if (sub && sub !== `taxonomy.sub_category.${slug}`) return sub;
  const subcats = t(`taxonomy.subcategories.${slug}`, { defaultValue: "" });
  if (subcats && subcats !== `taxonomy.subcategories.${slug}`) return subcats;

  // 3. Plural-to-singular fallback (e.g. 'dresses' -> 'dress', 'heels' -> 'heel')
  if (slug.endsWith("es")) {
    const sing = slug.slice(0, -2);
    const s1 = t(`taxonomy.sub_category.${sing}`, { defaultValue: "" });
    if (s1 && s1 !== `taxonomy.sub_category.${sing}`) return s1;
    const s2 = t(`taxonomy.subcategories.${sing}`, { defaultValue: "" });
    if (s2 && s2 !== `taxonomy.subcategories.${sing}`) return s2;
    const s3 = t(`taxonomy.categories.${sing}`, { defaultValue: "" });
    if (s3 && s3 !== `taxonomy.categories.${sing}`) return s3;
  }
  if (slug.endsWith("s")) {
    const sing = slug.slice(0, -1);
    const s1 = t(`taxonomy.sub_category.${sing}`, { defaultValue: "" });
    if (s1 && s1 !== `taxonomy.sub_category.${sing}`) return s1;
    const s2 = t(`taxonomy.subcategories.${sing}`, { defaultValue: "" });
    if (s2 && s2 !== `taxonomy.subcategories.${sing}`) return s2;
    const s3 = t(`taxonomy.categories.${sing}`, { defaultValue: "" });
    if (s3 && s3 !== `taxonomy.categories.${sing}`) return s3;
  }

  // 4. Category lookup
  const cat = labelForCategory(slug, t);
  if (cat && cat.toLowerCase() !== str.toLowerCase() && cat.toLowerCase() !== slug) {
    return cat;
  }

  return direct || str;
};


/** Coerce analyze payload into a plain, editable form dict.
 *
 * When ``user`` is provided and the analyser didn't return a usable
 * ``size`` (couldn't read a tag, blank crop, …), we fall back to
 * the user's stored body-measurement preference for the relevant
 * garment category — Top→shirt_size, Bottom→pants_size,
 * Footwear→shoe_size, etc. The user can still type any size they
 * want; this only fills the field instead of leaving it empty.
 */
const hydrate = (a, user, t, i18n) => {
  const lang = (i18n?.language || (typeof window !== 'undefined' ? (window.__currentLang || localStorage.getItem('i18nextLng')) : 'en') || 'en').split('-')[0].toLowerCase();
  const out = {
    ...blankFields(),
    ...Object.fromEntries(
      Object.entries(a || {}).filter(([k]) => k in blankFields()),
    ),
  };
  if (user && (!out.size || String(out.size).trim() === "")) {
    const pref = deriveSizeFromPreferences(user, out);
    if (pref) out.size = pref;
  }

  // Deduplicate initial tags
  if (Array.isArray(out.tags)) {
    const seenTags = new Set();
    out.tags = out.tags.filter((tag) => {
      if (!tag || typeof tag !== 'string') return false;
      const clean = tag.trim();
      if (!clean) return false;
      const norm = clean.toLowerCase().replace(/[\s\-_]+/g, ' ').replace(/s$/, '');
      if (seenTags.has(clean.toLowerCase()) || seenTags.has(norm)) return false;
      seenTags.add(clean.toLowerCase());
      seenTags.add(norm);
      return true;
    });
  }

  // 1. Sanity check: Subcategory and Item Type cannot be identical to Category or generic "Top"/"Tops"/"Garment"
  const catLower = String(out.category || '').trim().toLowerCase();
  let subRaw = String(out.sub_category || '').trim();
  let itemRaw = String(out.item_type || '').trim();

  const isGenericSub = !subRaw ||
    subRaw.toLowerCase() === 'top' ||
    subRaw.toLowerCase() === 'tops' ||
    subRaw.toLowerCase() === 'garment' ||
    subRaw.toLowerCase() === 'item' ||
    subRaw.toLowerCase() === 'clothing' ||
    subRaw.toLowerCase() === catLower;

  if (isGenericSub) {
    const itemBlob = `${itemRaw} ${out.name || ''} ${out.title || ''}`.toLowerCase();
    if (catLower === 'accessories' || catLower === 'accessory') {
      if (/hat|cap|beanie|trapper|beret|fedora|headwear|כובע/.test(itemBlob)) {
        subRaw = 'headwear';
      } else if (/bag|backpack|tote|purse|clutch|תיק/.test(itemBlob)) {
        subRaw = 'bags';
      } else if (/belt|חגורה/.test(itemBlob)) {
        subRaw = 'belts';
      } else if (/scarf|shawl|wrap|צעיף/.test(itemBlob)) {
        subRaw = 'scarves_and_wraps';
      } else if (/glove|mitten|כפפ/.test(itemBlob)) {
        subRaw = 'gloves';
      } else {
        subRaw = 'headwear';
      }
    } else if (catLower === 'bottom' || catLower === 'bottoms') {
      if (/jean|denim|ג׳ינס|גינס/.test(itemBlob)) {
        subRaw = 'jeans';
      } else if (/short|שורט/.test(itemBlob)) {
        subRaw = 'shorts';
      } else if (/skirt|חצאית/.test(itemBlob)) {
        subRaw = 'skirt';
      } else {
        subRaw = 'trousers';
      }
    } else if (catLower === 'outerwear') {
      if (/coat|מעיל|parka|trench/.test(itemBlob)) {
        subRaw = 'coats';
      } else {
        subRaw = 'jackets';
      }
    } else if (catLower === 'footwear' || catLower === 'shoes') {
      if (/sneaker|running|סניקרס|ספורט/.test(itemBlob)) {
        subRaw = 'sneakers';
      } else if (/boot|מגפ/.test(itemBlob)) {
        subRaw = 'boots';
      } else if (/sandal|slide|סנדל|כפכפ/.test(itemBlob)) {
        subRaw = 'sandals';
      } else {
        subRaw = 'shoes';
      }
    } else if (catLower === 'full body' || catLower === 'dress' || catLower === 'one_piece') {
      subRaw = 'dress';
    } else {
      if (/hoodie|hooded|sweatshirt|קפוצ|סווטשירט|толстовк|худи/.test(itemBlob)) {
        subRaw = 'sweatshirts';
      } else if (/t[-_ ]?shirt|tee|טי/.test(itemBlob)) {
        subRaw = 't_shirts';
      } else if (/sweater|סוודר|cardigan|pullover/.test(itemBlob)) {
        subRaw = 'knitwear';
      } else if (/blouse|בלוזה/.test(itemBlob)) {
        subRaw = 'blouses';
      } else if (/polo|פולו/.test(itemBlob)) {
        subRaw = 'polo_shirts';
      } else if (/tank|גופיי/.test(itemBlob)) {
        subRaw = 'tank_tops';
      } else if (/button[-_ ]?down|מכופתר|oxford|dress shirt/.test(itemBlob)) {
        subRaw = 'tailored_shirts';
      } else {
        subRaw = 't_shirts';
      }
    }
  }

  // Category Integrity Guard: Bags / Backpacks / Totes / Clutches must ALWAYS be Accessories!
  const fullBagBlob = `${subRaw} ${itemRaw} ${out.name || ''} ${out.title || ''} ${out.caption || ''}`.toLowerCase();
  const isBag = /bag|backpack|tote|purse|handbag|clutch|crossbody|satchel|תיק|תרמיל|ארנק/i.test(fullBagBlob) &&
    !/sleeping bag|tea bag|garbage bag|punching bag/i.test(fullBagBlob);
  if (isBag) {
    out.category = 'Accessories';
    subRaw = 'bags';
    if (/skirt|pant|trouser|jean|shirt|dress|חצאית|מכנס|חולצה|שמלה/i.test(itemRaw)) {
      itemRaw = /tote/i.test(fullBagBlob) ? 'tote_bag' : (/backpack|תרמיל/i.test(fullBagBlob) ? 'backpack' : (/clutch/i.test(fullBagBlob) ? 'clutch' : 'handbag'));
    }
  }

  // Category Integrity Guard: Apparel (Polo, Shirt, Knitwear, Sweater, Coat, Jacket, Poncho, Cape, Pants, Skirt, Dress) must NEVER be Accessories!
  const isApparelInAccessories = !isBag && (catLower === 'accessories' || catLower === 'accessory' || catLower === 'אקססוריז') &&
    (/polo|פולו|shirt|חולצ|tee|t-shirt|sweater|סוודר|סריג|cardigan|hoodie|קפוצ|jacket|זקט|מעיל|coat|poncho|פונצ|cape|שכמי|pant|מכנס|skirt|חצאית|dress|שמל/i.test(`${subRaw} ${itemRaw} ${out.name || ''} ${out.title || ''}`));
  if (isApparelInAccessories) {
    if (/coat|jacket|מעיל|זקט|poncho|פונצ|cape|שכמי/i.test(`${subRaw} ${itemRaw} ${out.name || ''} ${out.title || ''}`)) {
      out.category = 'Outer Layer / Shell';
    } else if (/pant|trousers|מכנס|jean|ג׳ינס|גינס|skirt|חצאית/i.test(`${subRaw} ${itemRaw} ${out.name || ''} ${out.title || ''}`)) {
      out.category = 'Bottom';
    } else if (/dress|שמל|abaya|עבאיה|jumpsuit/i.test(`${subRaw} ${itemRaw} ${out.name || ''} ${out.title || ''}`)) {
      out.category = 'Full Body';
    } else {
      out.category = 'Base Layer';
    }
  }

  if (/polo|פולו/i.test(`${subRaw} ${itemRaw}`)) {
    subRaw = 'polo_shirts';
    if (!out.category || out.category.toLowerCase() === 'accessories') {
      out.category = 'Base Layer';
    }
  }

  if (/poncho|cape|פונצ|שכמי/i.test(`${subRaw} ${itemRaw}`)) {
    subRaw = 'capes_and_ponchos';
    if (!out.category || out.category.toLowerCase() === 'accessories') {
      out.category = 'Outer Layer / Shell';
    }
  }

  // Cross-consistency: If itemRaw/title is a hoodie/sweatshirt, t-shirt, boots, or bag, align subRaw
  const fullHoodieBlob = `${subRaw} ${itemRaw} ${out.name || ''} ${out.title || ''} ${out.caption || ''}`.toLowerCase();
  if (/hoodie|hooded|sweatshirt|קפוצ|סווטשירט|толстовк|худи/i.test(fullHoodieBlob) && !/bottom|pant|skirt|shoe|footwear/i.test(String(out.category || ''))) {
    subRaw = 'sweatshirts';
    out.category = 'Mid Layer';
    itemRaw = /zip|רוכסן/i.test(fullHoodieBlob) ? 'zip_hoodie' : 'hoodie';
  } else if (/t[-_ ]?shirt|tee|חולצת טי/i.test(itemRaw) && !/button[-_ ]?down|מכופתר|hoodie|sweatshirt|קפוצ/i.test(itemRaw)) {
    if (subRaw.toLowerCase().includes('tailored') || /מכופתר/.test(subRaw) || subRaw.toLowerCase() === 'shirt') {
      subRaw = 't_shirts';
    }
  } else if (/boot|מגפ/i.test(itemRaw)) {
    subRaw = 'boots';
  } else if (!/glove|mitten|כפפ/i.test(`${subRaw} ${out.name || ''} ${out.title || ''}`) && (isBag || /bag|backpack|tote|purse|clutch|תיק/i.test(itemRaw) || /bag|backpack|tote|purse|clutch|תיק/i.test(fullBagBlob))) {
    subRaw = 'bags';
    out.category = 'Accessories';
  } else if (/glove|mitten|כפפ/i.test(`${subRaw} ${itemRaw} ${out.name || ''} ${out.title || ''} ${out.caption || ''}`)) {
    subRaw = 'gloves';
    out.category = 'Accessories';
  }
  const subCanonical = subRaw.toLowerCase().replace(/[\s\-]+/g, '_');
  const isGenericItem = !itemRaw || ['top', 'tops', 'bottom', 'bottoms', 'outerwear', 'full body', 'footwear', 'shoes', 'accessories', 'clothing', 'garment', 'item'].includes(String(itemRaw).toLowerCase().trim()) || String(itemRaw).trim().toLowerCase() === String(subRaw).trim().toLowerCase() || String(itemRaw).trim().toLowerCase() === String(catLower).trim().toLowerCase();
  if (isGenericItem) {
    if (subCanonical === 't_shirts' || /t[-_ ]?shirt|tee|חולצת טי|חולצות טי/i.test(subRaw)) {
      itemRaw = 'short_sleeve_t_shirt';
    } else if (subCanonical === 'tailored_shirts' || /shirt|מכופתרת/i.test(subRaw)) {
      itemRaw = 'button_down_shirt';
    } else if (subCanonical === 'blouses' || /blouse|בלוזה/i.test(subRaw)) {
      itemRaw = 'cap_sleeve_blouse';
    } else if (subCanonical === 'jeans' || /jeans|ג׳ינס|גינס/i.test(subRaw)) {
      itemRaw = 'straight_jeans';
    } else if (subCanonical === 'coats' || /coat|מעיל/i.test(subRaw)) {
      itemRaw = 'trench_coat';
    } else if (subCanonical === 'jackets' || /jacket|ג׳קט/i.test(subRaw)) {
      itemRaw = 'denim_jacket';
    } else if (subCanonical === 'trousers' || /pants|trousers|מכנס/i.test(subRaw)) {
      itemRaw = 'chinos';
    } else if (subCanonical === 'knitwear' || /sweater|סוודר|סריג/i.test(subRaw)) {
      itemRaw = 'crew_neck_sweater';
    } else if (subCanonical === 'headwear' || /headwear|כובע/i.test(subRaw)) {
      itemRaw = /beanie/i.test(itemRaw) ? 'beanie' : (/trapper/i.test(itemRaw) ? 'trapper_hat' : 'beanie');
    } else if (subCanonical === 'bags' || /bag|תיק/i.test(subRaw)) {
      itemRaw = 'handbag';
    } else if (subCanonical === 'belts' || /belt|חגורה/i.test(subRaw)) {
      itemRaw = 'leather_belt';
    } else if (subCanonical === 'scarves_and_wraps' || /scarf|צעיף/i.test(subRaw)) {
      itemRaw = 'knit_scarf';
    } else if (subCanonical === 'gloves' || /glove|mitten|כפפ/i.test(subRaw)) {
      const glvHint = `${out.name} ${out.title} ${out.caption}`.toLowerCase();
      if (/ski|snow|סקי|שלג/i.test(glvHint)) {
        itemRaw = lang === 'he' ? 'כפפות סקי' : 'ski_gloves';
      } else if (/sport|athletic|running|touch|ספורט|ריצה|מגע/i.test(glvHint)) {
        itemRaw = lang === 'he' ? 'כפפות ספורט' : 'athletic_gloves';
      } else {
        itemRaw = lang === 'he' ? 'כפפות חורף' : 'gloves';
      }
    } else if (subCanonical === 'shoes' || /shoe|נעלי/i.test(subRaw)) {
      itemRaw = 'casual_shoes';
    } else if (subCanonical === 'sneakers' || /sneaker|סניקרס/i.test(subRaw)) {
      itemRaw = 'low_top_sneakers';
    } else if (subCanonical === 'sandals' || /sandal|סנדל/i.test(subRaw)) {
      itemRaw = 'flat_sandals';
    } else if (subCanonical === 'boots' || /boot|מגפ/i.test(subRaw)) {
      const bootHint = `${out.name} ${out.title} ${out.caption}`.toLowerCase();
      itemRaw = /(?:knee|thigh|tall|high|over[-_\s]*the[-_\s]*knee|ברך|גבוה|גבוהים|גבוהות|bottes\s*hautes|cuissardes|botas\s*altas)/i.test(bootHint)
        ? 'tall_boots'
        : 'ankle_boots';
    } else {
      itemRaw = subRaw;
    }
  }

  // 2. Fallback pattern: if model returned solid/empty but text indicates embroidered/printed/geometric/stripes/etc.
  let curPattern = String(out.pattern || '').trim().toLowerCase();
  if (curPattern === 'embroidery') {
    out.pattern = 'embroidered';
    curPattern = 'embroidered';
  }
  const fullPatternBlob = `${out.name} ${out.title} ${out.caption} ${(Array.isArray(out.tags) ? out.tags : []).join(' ')}`.toLowerCase();
  const isGlovesItem = /glove|mitten|כפפ/i.test(`${subRaw} ${itemRaw} ${fullPatternBlob}`);
  const isCapOrHeadwear = !isGlovesItem && (/cap|hat|headwear|baseball|כובע/.test(fullPatternBlob) || /headwear/i.test(`${out.sub_category}`));
  const hasTextOrWords = /word|words|letter|letters|lettering|text|slogan|typography|patch|emblem|crest|flag|כיתוב|מילה|אותיות|דגל|סמל/.test(fullPatternBlob);
  const isExplicitEmbroidered = /embroid|needlework|stitch|רקמ|רקום|תפיר/.test(fullPatternBlob);

  if (isExplicitEmbroidered || (isCapOrHeadwear && hasTextOrWords)) {
    out.pattern = 'embroidered';
    curPattern = 'embroidered';
  } else if (!curPattern || curPattern === 'solid') {
    if (/camo|camouflage|הסוואה|קמופלאז/.test(fullPatternBlob)) {
      out.pattern = 'camouflage';
    } else if (/print|printed|graphic|logo|lettering|artwork|slogan|הדפס|הדפסה|גרפי|לוגו|כיתוב|איור/.test(fullPatternBlob) || hasTextOrWords) {
      out.pattern = 'printed';
    } else if (/geometric|גיאומטרי|weave|textured|מרקם|טקסטורה|נקודות|עיגולים|מחורר|dots|eyelet|perforated|waffle|jacquard|pique|subtle/.test(fullPatternBlob)) {
      out.pattern = 'geometric';
    } else if (/strip|striped|stripe|פסים/.test(fullPatternBlob)) {
      out.pattern = 'striped';
    } else if (/plaid|check|משובץ/.test(fullPatternBlob)) {
      out.pattern = 'plaid';
    } else if (/floral|flower|פרח/.test(fullPatternBlob)) {
      out.pattern = 'floral';
    }
  }

  // 3. Fallback price: ensure realistic estimate if 0 or missing
  if (!out.price_cents || Number(out.price_cents) === 0) {
    const basePrices = {
      'Base Layer': 2500,
      'Mid Layer': 5500,
      'Outer Layer / Shell': 9500,
      Top: 2500,
      Bottom: 4500,
      Outerwear: 9500,
      'Full Body': 6500,
      Footwear: 6000,
      Accessories: 2500,
      Underwear: 1500,
    };
    out.price_cents = basePrices[out.category] || 2500;
  }

  const userGenderRaw = String(user?.gender || user?.sex || user?.avatar_gender || '').trim().toLowerCase();
  const userGenderNorm = (userGenderRaw === 'male' || userGenderRaw === 'men' || userGenderRaw === 'גבר' || userGenderRaw === 'זכר')
    ? 'men'
    : ((userGenderRaw === 'female' || userGenderRaw === 'women' || userGenderRaw === 'אישה' || userGenderRaw === 'נקבה')
      ? 'women'
      : null);

  const femBlob = `${subRaw} ${itemRaw} ${out.name || ''} ${out.title || ''} ${out.caption || ''} ${(Array.isArray(out.tags) ? out.tags : []).join(' ')}`.toLowerCase();
  const isHijabFeminine =
    /\b(hijabs?|sheilas?|shaylas?|khimars?|niqabs?|al-?amiras?|jilbabs?|burqas?|burkas?|chadors?)\b/i.test(femBlob) ||
    /חיג['’׳]?אב|חיגאב|חג['’׳]?אב|ניקאב|ג'ילבאב|חגאב|حجاب|شيلة|خمار|طرحة|نقاب|جلباب/.test(femBlob);
  const isDistinctlyFem =
    isHijabFeminine ||
    /dress|gown|skirt|blouse|bra|bralette|corset|lingerie|heels|pumps|stiletto|peplum|sweetheart|בלוזה|שמלה|חצאית|חזייה|מחוך|עקבים/.test(femBlob);
  const isDistinctlyMasc = !isHijabFeminine && /tuxedo|boxer|sherwani|thobe|dishdasha|kurta|טוקסידו|בוקסר|שרוואני|קורטה/.test(femBlob);

  // Specific hijabs are worn strictly by women; otherwise visual model gender leads
  if (isHijabFeminine) {
    out.gender = 'women';
  } else if (out.model_gender === 'women' || out.model_gender === 'men') {
    out.gender = out.model_gender;
  } else if (isDistinctlyFem) {
    out.gender = 'women';
  } else if (isDistinctlyMasc) {
    out.gender = 'men';
  } else if (userGenderNorm) {
    // Primary rule: default to user's profile gender if set for all wardrobe basics
    out.gender = userGenderNorm;
  } else if (!out.gender) {
    out.gender = 'unisex';
  }

  // Cultural attire dress code and tradition inference
  const culturalSubKey = canonicalSubCategoryKey(subRaw || itemRaw);
  const culturalItemKey = canonicalSubCategoryKey(itemRaw || '');
  const culturalBlob = `${subRaw} ${itemRaw} ${out.name || ''} ${out.title || ''}`;
  const isIslamicHijab =
    culturalSubKey === 'hijab' ||
    culturalItemKey === 'hijab' ||
    /\b(hijabs?|sheilas?|shaylas?|khimars?|niqabs?|al-?amiras?|jilbabs?|burqas?|burkas?|chadors?)\b/i.test(culturalBlob) ||
    /חיג['’׳]?אב|חיגאב|חג['’׳]?אב|ניקאב|ג'ילבאב|חגאב|حجاب|شيلة|خمار|طرحة|نقاب|جلباب/.test(culturalBlob);

  const isTraditionalGarment =
    isIslamicHijab ||
    [
      'kurta', 'sherwani', 'achkan', 'bandhgala', 'sari', 'lehenga',
      'galabiya', 'kaftan', 'thobe', 'abaya', 'hanbok', 'kimono',
      'dirndl', 'guayabera', 'dhoti', 'salwar', 'kippah', 'keffiyeh',
      'turban', 'hijab', 'mitpachat', 'shtreimel', 'tarboush', 'rumal'
    ].includes(culturalSubKey) ||
    [
      'kurta', 'sherwani', 'achkan', 'bandhgala', 'sari', 'lehenga',
      'galabiya', 'kaftan', 'thobe', 'abaya', 'hanbok', 'kimono',
      'dirndl', 'guayabera', 'dhoti', 'salwar', 'kippah', 'keffiyeh',
      'turban', 'hijab', 'mitpachat', 'shtreimel', 'tarboush', 'rumal'
    ].includes(culturalItemKey) ||
    /קורטה|שרוואני|אצ'קאן|בנדגאלה|כפתן|עבאיה|גלבייה|תוב|סארי|להנגה|הנבוק|קימונו|דירנדל|גוואיאברה/.test(`${subRaw} ${itemRaw}`);

  if (isTraditionalGarment) {
    if (!out.dress_code || out.dress_code === 'casual') {
      out.dress_code = 'traditional';
    }
    if (!out.tradition) {
      const langPrefix = (i18n?.language || 'en').split('-')[0].toLowerCase();
      const isHeLang = langPrefix === 'he' || langPrefix === 'iw';
      if (isIslamicHijab || ['galabiya', 'thobe', 'abaya'].includes(culturalSubKey) || /עבאיה|גלבייה|תוב/.test(`${subRaw} ${itemRaw}`)) {
        out.tradition = isHeLang ? 'איסלאמית' : 'Islamic';
      } else if (['kurta', 'sherwani', 'achkan', 'bandhgala', 'sari', 'lehenga', 'dhoti', 'salwar', 'turban', 'rumal'].includes(culturalSubKey) || /קורטה|שרוואני|סארי|להנגה/.test(`${subRaw} ${itemRaw}`)) {
        out.tradition = isHeLang ? 'הודית' : 'South Asian / Indian';
      } else if (['kaftan', 'keffiyeh', 'tarboush'].includes(culturalSubKey) || /כפתן|כאפייה/.test(`${subRaw} ${itemRaw}`)) {
        out.tradition = isHeLang ? 'ערבית / מזרח תיכונית' : 'Middle Eastern / Arab';
      } else if (['kippah', 'mitpachat', 'shtreimel'].includes(culturalSubKey) || /כיפה|מטפחת|שטריימל/.test(`${subRaw} ${itemRaw}`)) {
        out.tradition = isHeLang ? 'יהודית' : 'Jewish';
      } else if (['kimono'].includes(culturalSubKey) || /קימונו/.test(`${subRaw} ${itemRaw}`)) {
        out.tradition = isHeLang ? 'יפנית' : 'Japanese';
      } else if (['hanbok'].includes(culturalSubKey) || /הנבוק/.test(`${subRaw} ${itemRaw}`)) {
        out.tradition = isHeLang ? 'קוריאנית' : 'Korean';
      } else if (['dirndl'].includes(culturalSubKey) || /דירנדל/.test(`${subRaw} ${itemRaw}`)) {
        out.tradition = isHeLang ? 'בווארית / אלפינית' : 'Bavarian / Alpine';
      } else if (['guayabera'].includes(culturalSubKey) || /גוואיאברה/.test(`${subRaw} ${itemRaw}`)) {
        out.tradition = isHeLang ? 'לטינית / קריבית' : 'Latin American / Caribbean';
      }
    }
  }

  // 5. Fallback season: hijabs apply to all seasons; short sleeves / light fabrics are summer
  const seasons = Array.isArray(out.season) ? out.season : (out.season ? [out.season] : []);
  if (isIslamicHijab) {
    out.season = ['all'];
  } else if (seasons.length === 0 || (seasons.length === 1 && seasons[0] === 'all')) {
    const seaBlob = `${subRaw} ${itemRaw} ${out.name} ${out.title} ${out.caption}`.toLowerCase();
    if (/short[- ]sleeve|cap[- ]sleeve|sleeveless|linen|cotton|summer|קיץ|קצר/.test(seaBlob)) {
      out.season = ['summer'];
    } else if (/coat|jacket|outerwear|wool|sweater|winter|חורף|מעיל/.test(seaBlob)) {
      out.season = ['fall', 'winter'];
    }
  }

  // 6. Fallback dress code & condition & quality & state
  if (!out.dress_code) out.dress_code = isTraditionalGarment ? 'traditional' : 'casual';
  if (!out.fit) out.fit = isTraditionalGarment ? 'loose' : 'regular';
  if (!out.condition) out.condition = 'good';
  if (!out.quality) out.quality = 'mid';
  if (!out.state) out.state = 'used';

  if (t && i18n) {
    const lang = (i18n.language || 'en').split('-')[0].toLowerCase();
    const isEn = lang === 'en';
    if (!isEn) {
      // Explicit hoodie and sweatshirt normalization
      const fullGarmentBlob = `${subRaw} ${itemRaw} ${out.name || ''} ${out.title || ''} ${out.caption || ''}`.toLowerCase();
      const isHoodieOrSweatshirt = /hoodie|hooded|sweatshirt|קפוצ|סווטשירט|толстовק|худи/.test(fullGarmentBlob);
      if (isHoodieOrSweatshirt) {
        const isZip = /zip|רוכסן/.test(fullGarmentBlob);
        out.category = 'Mid Layer';
        out.sub_category = (lang === 'he' || lang === 'iw') ? "סווטשירטים וקפוצ'ונים" : t('taxonomy.sub_category.sweatshirts', { defaultValue: 'Sweatshirts & Hoodies' });
        out.item_type = isZip
          ? ((lang === 'he' || lang === 'iw') ? "קפוצ'ון עם רוכסן" : t('taxonomy.item_type.zip_hoodie', { defaultValue: 'Zip hoodie' }))
          : ((lang === 'he' || lang === 'iw') ? "קפוצ'ון" : t('taxonomy.item_type.hoodie', { defaultValue: 'Hoodie' }));
      } else {
        // Localize sub_category and item_type into Hebrew / active language
        const subKey = canonicalSubCategoryKey(subRaw);
        const catCanonical = canonicalCategoryForSubCategory(subRaw);
        if (catCanonical) {
          const currentCatSlug = typeof slug === 'function'
            ? slug(out.category)
            : String(out.category || '').trim().toLowerCase().replace(/\s+/g, '_');
          if (currentCatSlug === 'accessories' || currentCatSlug === 'accessory' || currentCatSlug === 'אקססוריז') {
            if (['Base Layer', 'Mid Layer', 'Outer Layer / Shell', 'Bottom'].includes(catCanonical)) {
              out.category = catCanonical;
            }
          }
        }
        if (subKey && subKey !== 'other') {
          const localizedSub = labelForSubCategory(subKey, t);
          if (localizedSub && localizedSub !== subKey) out.sub_category = localizedSub;
          else out.sub_category = subRaw;
        } else {
          out.sub_category = subRaw;
        }

        // Localize item_type using labelForItemType first, otherwise keep specific itemRaw
        const localizedItem = labelForItemType(itemRaw, t);
        if (localizedItem && localizedItem !== itemRaw && (isEn || !/[a-zA-Z]/.test(localizedItem))) {
          out.item_type = localizedItem;
        } else {
          if (!isEn && /[a-zA-Z]/.test(itemRaw)) {
            const rawLow = String(itemRaw).toLowerCase();
            if (rawLow.includes('cargo') && (rawLow.includes('short') || rawLow.includes('קצר'))) {
              out.item_type = (lang === 'he' || lang === 'iw') ? 'מכנסי דגמ"ח קצרים' : t('taxonomy.item_type.cargo_shorts', { defaultValue: 'Cargo Shorts' });
            } else if (rawLow.includes('cargo')) {
              out.item_type = (lang === 'he' || lang === 'iw') ? 'מכנסי דגמ"ח' : t('taxonomy.item_type.cargo_pants', { defaultValue: 'Cargo Pants' });
            } else if (rawLow.includes('heel') || rawLow.includes('pump')) {
              out.item_type = (lang === 'he' || lang === 'iw') ? 'נעלי עקב' : t('taxonomy.item_type.heels', { defaultValue: 'Heels' });
            } else if (rawLow.includes('sweater') || rawLow.includes('knit') || rawLow.includes('sv')) {
              out.item_type = (lang === 'he' || lang === 'iw') ? 'סוודר סריג' : t('taxonomy.item_type.sweater', { defaultValue: 'Sweater' });
            } else if (rawLow.includes('jacket')) {
              out.item_type = (lang === 'he' || lang === 'iw') ? "ז'קט קז'ואל" : t('taxonomy.item_type.casual_jacket', { defaultValue: 'Casual Jacket' });
            } else {
              const subKey = canonicalSubCategoryKey(itemRaw);
              const trySub = labelForSubCategory(subKey, t);
              out.item_type = (trySub && trySub !== subKey && !/[a-zA-Z]/.test(trySub)) ? trySub : (out.sub_category || itemRaw);
            }
          } else {
            out.item_type = itemRaw;
          }
        }
      }

      // Hard check: ensure sub_category and item_type are NEVER visually identical
      if (String(out.item_type).trim().toLowerCase() === String(out.sub_category).trim().toLowerCase()) {
        const subK = canonicalSubCategoryKey(subRaw);
        if (subK === 'sweatshirts' || /hoodie|sweatshirt|קפוצ|סווטשירט/i.test(out.sub_category || subRaw)) {
          const isZip = /zip|רוכסן/.test(`${out.caption || ''} ${out.name || ''} ${out.title || ''} ${itemRaw || ''}`.toLowerCase());
          out.item_type = isZip
            ? ((lang === 'he' || lang === 'iw') ? "קפוצ'ון עם רוכסן" : t('taxonomy.item_type.zip_hoodie', { defaultValue: 'Zip hoodie' }))
            : ((lang === 'he' || lang === 'iw') ? "קפוצ'ון" : t('taxonomy.item_type.hoodie', { defaultValue: 'Hoodie' }));
        } else if (subK === 'basket_bags') {
          out.item_type = t('taxonomy.item_type.basket_bag', { defaultValue: 'Basket bag' });
        } else if (subK === 'bags') {
          out.item_type = t('taxonomy.item_type.handbag', { defaultValue: 'Handbag' });
        } else if (subK === 't_shirts' || /חולצת טי|חולצות טי|t[-_ ]?shirt/i.test(out.sub_category)) {
          out.item_type = t('taxonomy.item_type.short_sleeve_t_shirt', { defaultValue: 'Short-sleeve T-shirt' });
        } else if (subK === 'tailored_shirts' || /מכופתרת|shirt/i.test(out.sub_category)) {
          out.item_type = t('taxonomy.item_type.button_down_shirt', { defaultValue: 'Button-down shirt' });
        } else if (subK === 'blouses' || /בלוזה|blouse/i.test(out.sub_category)) {
          out.item_type = t('taxonomy.item_type.cap_sleeve_blouse', { defaultValue: 'Cap-sleeve blouse' });
        } else if (subK === 'clogs' || /clog|slide|כפכפ/i.test(out.sub_category)) {
          out.item_type = t('taxonomy.item_type.platform_clogs', { defaultValue: 'Platform Clogs' });
        } else if (subK === 'shoes' || subK === 'oxfords' || /shoe|נעלי/i.test(out.sub_category)) {
          const capOrName = `${out.caption || ''} ${out.name || ''} ${out.title || ''} ${itemRaw || ''}`.toLowerCase();
          const subLower = String(out.sub_category).toLowerCase();
          if (/oxford|אוקספורד/.test(capOrName) || subK === 'oxfords') {
            out.item_type = subLower.includes('אוקספורד') || subLower.includes('oxford')
              ? ((lang === 'he' || lang === 'iw') ? 'נעלי אוקספורד קלאסיות' : t('taxonomy.item_type.classic_oxford_shoes', { defaultValue: 'Classic Oxford Shoes' }))
              : t('taxonomy.item_type.oxford_shoes', { defaultValue: 'Oxford Shoes' });
          } else if (/derby|דרבי/.test(capOrName)) {
            out.item_type = subLower.includes('דרבי') || subLower.includes('derby')
              ? ((lang === 'he' || lang === 'iw') ? 'נעלי דרבי קלאסיות' : t('taxonomy.item_type.classic_derby_shoes', { defaultValue: 'Classic Derby Shoes' }))
              : t('taxonomy.item_type.derby_shoes', { defaultValue: 'Derby Shoes' });
          } else if (/double[-_ ]monk|דאבל.*מאנק/.test(capOrName)) {
            out.item_type = t('taxonomy.item_type.double_monk_strap_shoes', { defaultValue: 'Double Monk Strap Shoes' });
          } else if (/monk|מאנק/.test(capOrName)) {
            out.item_type = t('taxonomy.item_type.monk_strap_shoes', { defaultValue: 'Monk Strap Shoes' });
          } else if (/brogue|ברוג/.test(capOrName)) {
            out.item_type = t('taxonomy.item_type.brogues', { defaultValue: 'Brogues' });
          } else if (/loafer|לופר|מוקסין/.test(capOrName)) {
            out.item_type = subLower.includes('לופר') || subLower.includes('loafer')
              ? ((lang === 'he' || lang === 'iw') ? 'נעלי לופר קלאסיות' : t('taxonomy.item_type.classic_loafers', { defaultValue: 'Classic Loafers' }))
              : t('taxonomy.item_type.loafers', { defaultValue: 'Loafers' });
          } else if (/heel|עקב/.test(capOrName)) {
            out.item_type = subLower.includes('עקב') || subLower.includes('heel')
              ? ((lang === 'he' || lang === 'iw') ? 'נעלי עקב קלאסיות' : t('taxonomy.item_type.classic_heels', { defaultValue: 'Classic Heels' }))
              : t('taxonomy.item_type.heels', { defaultValue: 'Heels' });
          } else if (/dress|אלגנט|formal|business/.test(capOrName) || out.dress_code === 'business' || out.dress_code === 'formal') {
            out.item_type = t('taxonomy.item_type.dress_shoes', { defaultValue: 'Dress Shoes' });
          } else {
            out.item_type = t('taxonomy.item_type.casual_shoes', { defaultValue: 'Casual Shoes' });
          }
        } else if (subK === 'sandals' || /sandal|סנדל/i.test(out.sub_category)) {
          out.item_type = t('taxonomy.item_type.platform_sandals', { defaultValue: 'Platform Sandals' });
        } else if (subK === 'boots' || /boot|מגפ/i.test(out.sub_category)) {
          out.item_type = t('taxonomy.item_type.ankle_boots', { defaultValue: 'Ankle Boots' });
        } else if (subK === 'sneakers' || /sneaker|סניקרס/i.test(out.sub_category)) {
          out.item_type = t('taxonomy.item_type.low_top_sneakers', { defaultValue: 'Low-top Sneakers' });
        } else if (subK === 'kurta' || /קורטה|kurta/i.test(out.sub_category)) {
          out.item_type = (lang === 'he' || lang === 'iw') ? 'קורטה קלאסית' : t('taxonomy.item_type.classic_kurta', { defaultValue: 'Classic Kurta' });
        } else if (subK === 'sherwani' || /שרוואני|sherwani/i.test(out.sub_category)) {
          out.item_type = (lang === 'he' || lang === 'iw') ? 'שרוואני קלאסי' : t('taxonomy.item_type.classic_sherwani', { defaultValue: 'Classic Sherwani' });
        } else {
          out.item_type = (lang === 'he' || lang === 'iw') ? `${out.sub_category} קלאסי` : `${out.sub_category} (Classic)`;
        }
      }

      if (Array.isArray(out.colors) && out.colors.length > 0) {
        const fullColorBlob = `${out.name} ${out.title} ${out.caption} ${(Array.isArray(out.tags) ? out.tags : []).join(' ')}`.toLowerCase();
        out.colors = out.colors.map((c) => {
          let rawName = typeof c === 'string' ? c : c?.name || '';
          const rawLower = String(rawName).trim().toLowerCase();
          if (rawLower === 'blue' || rawName === 'כחול') {
            if (/light[- ]blue|sky[- ]blue|baby[- ]blue|cyan|turquoise|תכלת|כחול בהיר|שמיים/.test(fullColorBlob)) {
              rawName = 'light_blue';
            }
          } else if (rawLower === 'green' || rawName === 'ירוק') {
            if (/olive|זית/.test(fullColorBlob)) rawName = 'olive';
            else if (/mint|sage|מנטה/.test(fullColorBlob)) rawName = 'mint';
          }
          const localized = labelForColor(rawName, t);
          const finalName = localized || rawName;
          return typeof c === 'string' ? { name: finalName, pct: null } : { ...c, name: finalName };
        });
      }
      // Localize materials
      if (Array.isArray(out.fabric_materials) && out.fabric_materials.length > 0) {
        out.fabric_materials = out.fabric_materials.map((m) => {
          const rawName = typeof m === 'string' ? m : m?.name || '';
          const localized = labelForMaterial(rawName, t);
          const finalName = localized || rawName;
          return typeof m === 'string' ? { name: finalName, pct: null } : { ...m, name: finalName };
        });
      }

      // Deduplicate and localize tags
      if (Array.isArray(out.tags) && out.tags.length > 0) {
        const seen = new Set();
        const cleanTags = [];
        const isAccessory = String(out.category || '').toLowerCase() === 'accessories';
        const excluded = new Set([
          String(out.category || '').toLowerCase(),
          String(out.sub_category || '').toLowerCase(),
          String(out.item_type || '').toLowerCase(),
          'clothing', 'garment', 'fashion', 'apparel',
          "women's footwear", "womens footwear", "men's footwear", "mens footwear",
          "women's clothing", "womens clothing", "men's clothing", "mens clothing",
          "footwear"
        ]);
        if (!isAccessory) {
          ['rings', 'ring', 'טבעות', 'טבעת', 'кольца', 'кольцо', 'earrings', 'earring', 'עגילים', 'עגיל', 'necklaces', 'necklace', 'שרשראות', 'שרשרת', 'bracelets', 'bracelet', 'צמידים', 'צמיד'].forEach((j) => excluded.add(j));
        }
        for (const tg of out.tags) {
          if (!tg) continue;
          const rawLow = String(tg).trim().toLowerCase();
          if (!isAccessory && (rawLow === 'rings' || rawLow === 'ring' || rawLow === 'טבעות' || rawLow === 'טבעת')) {
            continue;
          }
          const localizedTg = labelForTag(tg, t) || tg;
          const k = String(localizedTg).trim().toLowerCase();
          if (!k || seen.has(k) || excluded.has(k)) continue;
          // In Hebrew/non-Latin mode, drop tags that still contain Latin characters to prevent English leaks
          if (['he', 'iw', 'ar', 'ru', 'zh', 'ja', 'hi'].includes(lang) && /[a-zA-Z]/.test(localizedTg)) {
            continue;
          }
          seen.add(k);
          cleanTags.push(localizedTg);
        }
        out.tags = cleanTags;
      }

      const rawTitle = (out.title || out.name || '').trim();
      const hasTargetScript = (lang === 'he' || lang === 'iw')
        ? /[\u0590-\u05FF]/.test(rawTitle)
        : (lang === 'ar')
        ? /[\u0600-\u06FF]/.test(rawTitle)
        : (lang === 'ru')
        ? /[\u0400-\u04FF]/.test(rawTitle)
        : (lang === 'zh')
        ? /[\u4e00-\u9fff]/.test(rawTitle)
        : (lang === 'ja')
        ? /[\u3040-\u30ff\u4e00-\u9fff]/.test(rawTitle)
        : (lang === 'hi')
        ? /[\u0900-\u097f]/.test(rawTitle)
        : false;
      const isNonLatinLang = ['he', 'iw', 'ar', 'ru', 'zh', 'ja', 'hi'].includes(lang);
      const hasLatin = /[a-zA-Z]/.test(rawTitle);
      const isGenericName = !rawTitle
        || /^(בגד(\s|$)|garment(\s|$)|clothing(\s|$))/i.test(rawTitle)
        || /^(בגד ירוק|בגד חום|בגד שחור|בגד לבן|בגד כחול|בגד אפור|בגד צהוב|בגד אדום)$/.test(rawTitle);

      const needsSynthesis = isNonLatinLang
        ? (!hasTargetScript || hasLatin || isGenericName)
        : (isGenericName || (!isEn && (rawTitle.toLowerCase().includes('garment') || rawTitle.toLowerCase().includes('clothing'))));

      if (needsSynthesis) {
        const itemTypeRaw = out.item_type || out.sub_category || out.label || '';
        const localizedItem = labelForItemType(itemTypeRaw, t);
        const subCatKey = canonicalSubCategoryKey(out.sub_category || itemTypeRaw);
        const localizedSub = labelForSubCategory(subCatKey, t);

        const isGoodNoun = (val) => {
          if (!val) return false;
          const s = String(val).trim();
          if (/^(garment|clothing|item|apparel|בגד|פריט)$/i.test(s)) return false;
          if (isNonLatinLang && /[a-zA-Z]/.test(s)) return false;
          return true;
        };

        let baseNoun = isGoodNoun(localizedItem) ? localizedItem : (isGoodNoun(localizedSub) ? localizedSub : '');

        const cat = String(out.category || '').toLowerCase();
        const captionBlob = `${out.caption || ''} ${itemTypeRaw} ${out.sub_category || ''}`.toLowerCase();
        if (lang === 'he' || lang === 'iw') {
          if (cat === 'footwear' || /shoe|footwear|sneaker|נעלי|סנדל|מגפ/.test(subCatKey)) {
            if (/אוקספורד|oxford/.test(captionBlob)) baseNoun = 'נעלי אוקספורד';
            else if (/דרבי|derby/.test(captionBlob)) baseNoun = 'נעלי דרבי';
            else if (/דאבל.*מאנק|double.*monk/.test(captionBlob)) baseNoun = 'נעלי דאבל מאנק סטרפ';
            else if (/מאנק|monk/.test(captionBlob)) baseNoun = 'נעלי מאנק סטרפ';
            else if (/ברוג|brogue/.test(captionBlob)) baseNoun = 'נעלי ברוג';
            else if (/מוקסין|לופר|loafer/.test(captionBlob)) baseNoun = 'נעלי לופר';
            else if (/עקב|heel/.test(captionBlob)) baseNoun = 'נעלי עקב';
            else if (/סנדל|sandal/.test(captionBlob)) baseNoun = 'סנדלים';
            else if (/מגפ|boot/.test(captionBlob)) baseNoun = 'מגפיים';
            else if (/סניקר|sneaker/.test(captionBlob)) baseNoun = 'סניקרס';
            else if (!baseNoun || baseNoun === 'בגד') baseNoun = 'נעליים';
          } else if (cat === 'bottom' || /pant|skirt|bottom|מכנסי|חצאי/.test(subCatKey)) {
            if (/פליסה|pleated/.test(captionBlob) || /חצאי|skirt/.test(captionBlob)) baseNoun = 'חצאית פליסה';
            else if (/צ'ינו|chino/.test(captionBlob)) baseNoun = "מכנסי צ'ינו";
            else if (/טרנינג|ג'וגר|פוטר|sweat|jogger/.test(captionBlob)) baseNoun = 'מכנסי טרנינג';
            else if (/ג'ינס|גינס|denim|jean/.test(captionBlob)) baseNoun = "ג'ינס";
            else if (/קצר|short/.test(captionBlob)) baseNoun = 'מכנסיים קצרים';
            else if (!baseNoun || baseNoun === 'בגד') baseNoun = 'מכנסיים';
          } else if (cat === 'top' || /shirt|top|blouse|חולצ|בלוז|סוודר/.test(subCatKey)) {
            if (/קורטה|kurta/.test(captionBlob) || subCatKey === 'kurta') baseNoun = 'קורטה';
            else if (/שרוואני|sherwani/.test(captionBlob) || subCatKey === 'sherwani') baseNoun = 'שרוואני';
            else if (/פולו|polo/.test(captionBlob)) baseNoun = 'חולצת פולו';
            else if (/מכופתרת|button[-_ ]?down/.test(captionBlob)) baseNoun = 'חולצה מכופתרת';
            else if (/בלוז|blouse/.test(captionBlob)) baseNoun = 'בלוזה';
            else if (/(?:^|[^\u0590-\u05ea])(חולצת טי|חולצת-טי|טי)(?:$|[^\u0590-\u05ea])|tee\b|t-shirt\b/.test(captionBlob) && !/kurta|קורטה/.test(subCatKey)) baseNoun = 'חולצת טי';
            else if (/סוודר|סריג|sweater|knit/.test(captionBlob)) baseNoun = 'סוודר';
            else if (/גופיי|tank/.test(captionBlob)) baseNoun = 'גופייה';
            else if (!baseNoun || baseNoun === 'בגד') baseNoun = 'חולצה';
          } else if (cat === 'outerwear' || /coat|jacket|outerwear|מעיל|ז'קט/.test(subCatKey)) {
            if (/טרנץ'|trench/.test(captionBlob)) baseNoun = "מעיל טרנץ'";
            else if (/ז'קט|jacket/.test(captionBlob)) baseNoun = "ז'קט";
            else if (!baseNoun || baseNoun === 'בגד') baseNoun = 'מעיל';
          } else if (cat === 'accessories' || /bag|glass|belt|accessory|accessories|תיק|משקפ|חגור/.test(subCatKey)) {
            if (/משקפ|sunglass|glasses/.test(captionBlob)) baseNoun = 'משקפי שמש';
            else if (/חגור|belt/.test(captionBlob)) baseNoun = 'חגורה';
            else if (/צעיף|scarf/.test(captionBlob)) baseNoun = 'צעיף';
            else if (/כובע|hat|cap|beanie/.test(captionBlob)) baseNoun = 'כובע';
            else if (/כיסוי מזוודה|suitcase/.test(captionBlob) || /תיק|bag/.test(captionBlob)) baseNoun = 'תיק יד';
            else if (!baseNoun || baseNoun === 'בגד') baseNoun = 'תיק יד';
          } else if (!baseNoun || baseNoun === 'בגד') {
            baseNoun = 'פריט אופנה';
          }
        }

        const primaryColor = (typeof out.colors?.[0] === 'string' ? out.colors[0] : out.colors?.[0]?.name) || '';
        const cleanColor = isNonLatinLang
          ? ((!/[a-zA-Z]/.test(primaryColor)) ? primaryColor : '')
          : primaryColor;

        const parts = [];
        if (lang === 'he' || lang === 'iw') {
          if (baseNoun) parts.push(baseNoun);
          if (cleanColor && !baseNoun.includes(cleanColor)) {
            let agreedColor = cleanColor;
            const isFemSing = (baseNoun.endsWith('ה') || baseNoun.endsWith('ת')) && !baseNoun.endsWith('ות') && !['נעליים', 'מגפיים', 'סנדלים'].includes(baseNoun);
            const isFemPlur = baseNoun.endsWith('ות') || ['נעליים', 'נעלי אוקספורד', 'נעלי דרבי', 'נעלי לופר', 'נעלי מאנק סטרפ', 'נעלי ברוג', 'נעלי עקב', 'נעליים שטוחות', 'נעלי קז\'ואל', 'נעליים אלגנטיות', 'סניקרס'].includes(baseNoun);
            const isMascPlur = baseNoun.endsWith('ים') || ['מכנסיים', 'מכנסי טרנינג', 'מכנסי ג\'וגר', 'מכנסי צ\'ינו', 'מכנסיים קצרים', 'מוקסינים', 'לופרים', 'מגפיים', 'מגפונים', 'כפכפים', 'קבקבים', 'משקפי שמש', 'סנדלים'].includes(baseNoun);
            if (isFemSing) {
              if (agreedColor === 'ירוק') agreedColor = 'ירוקה';
              else if (agreedColor === 'לבן') agreedColor = 'לבנה';
              else if (agreedColor === 'שחור') agreedColor = 'שחורה';
              else if (agreedColor === 'אפור') agreedColor = 'אפורה';
              else if (agreedColor === 'צהוב') agreedColor = 'צהובה';
              else if (agreedColor === 'אדום') agreedColor = 'אדומה';
              else if (agreedColor === 'חום') agreedColor = 'חומה';
              else if (agreedColor === 'כחול') agreedColor = 'כחולה';
              else if (agreedColor === 'ורוד') agreedColor = 'ורודה';
              else if (agreedColor === 'כתום') agreedColor = 'כתומה';
              else if (agreedColor === 'סגול') agreedColor = 'סגולה';
            } else if (isFemPlur) {
              if (agreedColor === 'ירוק') agreedColor = 'ירוקות';
              else if (agreedColor === 'לבן') agreedColor = 'לבנות';
              else if (agreedColor === 'שחור') agreedColor = 'שחורות';
              else if (agreedColor === 'אפור') agreedColor = 'אפורות';
              else if (agreedColor === 'צהוב') agreedColor = 'צהובות';
              else if (agreedColor === 'אדום') agreedColor = 'אדומות';
              else if (agreedColor === 'חום') agreedColor = 'חומות';
              else if (agreedColor === 'כחול') agreedColor = 'כחולות';
              else if (agreedColor === 'ורוד') agreedColor = 'ורודות';
              else if (agreedColor === 'כתום') agreedColor = 'כתומות';
              else if (agreedColor === 'סגול') agreedColor = 'סגולות';
            } else if (isMascPlur) {
              if (agreedColor === 'ירוק') agreedColor = 'ירוקים';
              else if (agreedColor === 'לבן') agreedColor = 'לבנים';
              else if (agreedColor === 'שחור') agreedColor = 'שחורים';
              else if (agreedColor === 'אפור') agreedColor = 'אפורים';
              else if (agreedColor === 'צהוב') agreedColor = 'צהובים';
              else if (agreedColor === 'אדום') agreedColor = 'אדומים';
              else if (agreedColor === 'חום') agreedColor = 'חומים';
              else if (agreedColor === 'כחול') agreedColor = 'כחולים';
              else if (agreedColor === 'ורוד') agreedColor = 'ורודים';
              else if (agreedColor === 'כתום') agreedColor = 'כתומים';
              else if (agreedColor === 'סגול') agreedColor = 'סגולים';
            }
            parts.push(agreedColor);
          }
          if (/עור|leather/.test(`${out.caption || ''} ${(out.fabric_materials || []).map(m => m.name || m).join(' ')}`) && ['נעלי אוקספורד', 'נעלי דרבי', 'נעלי לופר', 'נעלי עקב', 'נעליים', 'תיק', 'ז\'קט'].includes(baseNoun) && !parts.includes('מעור')) {
            parts.push('מעור');
          }
        } else if (lang === 'ar' || ['es', 'fr', 'it', 'pt'].includes(lang)) {
          // Romance and Arabic: Noun + Adjective
          if (baseNoun) parts.push(baseNoun);
          if (cleanColor && !baseNoun.toLowerCase().includes(cleanColor.toLowerCase())) parts.push(cleanColor);
        } else {
          // Germanic, Slavic, Asian: Adjective + Noun
          if (cleanColor && !baseNoun.toLowerCase().includes(cleanColor.toLowerCase())) parts.push(cleanColor);
          if (baseNoun) parts.push(baseNoun);
        }

        if (parts.length > 0) {
          out.title = parts.join(' ');
          out.name = parts.join(' ');
        }
      }

      if (!isEn) {
        const capStr = String(out.caption || '').trim();
        const hasTargetCap = (lang === 'he' || lang === 'iw')
          ? /[\u0590-\u05FF]/.test(capStr)
          : (lang === 'ar')
          ? /[\u0600-\u06FF]/.test(capStr)
          : (lang === 'ru')
          ? /[\u0400-\u04FF]/.test(capStr)
          : (lang === 'zh')
          ? /[\u4e00-\u9fff]/.test(capStr)
          : (lang === 'ja')
          ? /[\u3040-\u30ff\u4e00-\u9fff]/.test(capStr)
          : (lang === 'hi')
          ? /[\u0900-\u097f]/.test(capStr)
          : true;
        const capHasEnglishBleed = isNonLatinLang
          ? /[a-zA-Z]{3,}/.test(capStr)
          : /for (?:formal|business|casual|evening)|wear\.|garment|clothing/i.test(capStr);

        if ((!hasTargetCap || capHasEnglishBleed) && capStr) {
          const title = out.title || out.name;
          if (lang === 'he' || lang === 'iw') {
            const cat = String(out.category || '').toLowerCase();
            const cues = [];
            const comb = `${capStr} ${(out.tags || []).join(' ')}`.toLowerCase();
            if (/hood|קפוצ'ון/.test(comb)) cues.push("עם קפוצ'ון");
            if (/zip|רוכסן/.test(comb)) cues.push(cues.length ? "ורוכסן קדמי" : "עם רוכסן קדמי");
            if (/cargo|pocket|דגמ\"ח|כיסים/.test(comb)) cues.push(cues.length ? "וכיסים שימושיים" : "עם כיסים שימושיים");
            if (/camo|הסוואה/.test(comb) && !title?.includes('הסוואה')) cues.push("בהדפס הסוואה");
            if (/knit|סריג|סרוג/.test(comb) && !title?.includes('סריג')) cues.push("במרקם סרוג נעים");
            if (/heel|עקב/.test(comb) && !title?.includes('עקב')) cues.push("עם עקב אלגנטי");
            const cueText = cues.length ? ` ${cues.join(' ')}` : '';
            if (/קורטה|שרוואני|כפתן|עבאיה|סארי|להנגה/.test(title)) {
              out.caption = `${title}${cueText} בעיצוב מסורתי אלגנטי ומרשים.`;
            } else if (cat === 'outerwear' || /מעיל|ז'קט/.test(title)) {
              out.caption = `${title}${cueText} מושלם לעונות הקרירות ולהשלמת המראה.`;
            } else if (cat === 'footwear' || /נעלי|מוקסין|סנדל|מגפ|סניקרס/.test(title)) {
              out.caption = `${title}${cueText} המשלב נוחות וסטייל לכל הופעה.`;
            } else if (/מכנסי|דגמ\"ח|חצאית|ג'ינס/.test(title)) {
              out.caption = `${title}${cueText} בעיצוב יומיומי מחמיא ונוח.`;
            } else {
              out.caption = `${title || 'פריט אופנה'}${cueText} בעיצוב איכותי להשלמת המראה.`;
            }
          } else {
            out.caption = `${title || 'Classic wardrobe item'}.`;
          }
        }
        if (lang === 'he' || lang === 'iw') {
          if (out.caption) out.caption = sanitizeArabicBleedInHebrew(out.caption);
          if (out.name) out.name = sanitizeArabicBleedInHebrew(out.name);
          if (out.title) out.title = sanitizeArabicBleedInHebrew(out.title);
          if (Array.isArray(out.tags)) {
            out.tags = out.tags.map((tag) => (typeof tag === 'string' ? sanitizeArabicBleedInHebrew(tag) : tag)).filter(Boolean);
          }
        }
      }
    } else {
      // English: format canonical keys into proper display labels (e.g. 'tailored_shirts' -> 'Tailored Shirts', 'headwear' -> 'Headwear')
      const fullGarmentBlob = `${subRaw} ${itemRaw} ${out.name || ''} ${out.title || ''} ${out.caption || ''}`.toLowerCase();
      const isHoodieOrSweatshirt = /hoodie|hooded|sweatshirt|קפוצ|סווטשירט|толстовк|худи/.test(fullGarmentBlob);
      if (isHoodieOrSweatshirt && !/bottom|pant|skirt|shoe|footwear/i.test(String(out.category || ''))) {
        const isZip = /zip|רוכסן/.test(fullGarmentBlob);
        out.category = 'Mid Layer';
        out.sub_category = t('taxonomy.sub_category.sweatshirts', { defaultValue: 'Sweatshirts & Hoodies' });
        out.item_type = isZip
          ? t('taxonomy.item_type.zip_hoodie', { defaultValue: 'Zip hoodie' })
          : t('taxonomy.item_type.hoodie', { defaultValue: 'Hoodie' });
      } else {
        const subKey = canonicalSubCategoryKey(subRaw);
        if (subKey && subKey !== 'other') {
          const formattedSub = labelForSubCategory(subKey, t);
          out.sub_category = (formattedSub && formattedSub !== subKey) ? formattedSub : subRaw;
        } else {
          out.sub_category = subRaw;
        }

        const formattedItem = labelForItemType(itemRaw, t);
        if (formattedItem && formattedItem !== itemRaw) {
          out.item_type = formattedItem;
        } else {
          out.item_type = itemRaw;
        }
      }

      // Check for foreign language bleed in English mode (e.g. Spanish terms from model)
      const foreignBleedPattern = /\b(zapatos?|tacón|tacon|de tacón|en ante|con tira|al tobillo|tiras finas|vestido|camisa|pantalón|pantalones|falda|chaqueta|abrigo|sandalias?|botas?|elegantes?|para mujer|para hombre)\b/i;
      const hasForeignBleed = foreignBleedPattern.test(out.name || '') || foreignBleedPattern.test(out.title || '') || foreignBleedPattern.test(out.caption || '');

      const foreignToEnMap = {
        'negro': 'Black', 'negra': 'Black', 'blanco': 'White', 'blanca': 'White',
        'gris': 'Grey', 'azul': 'Blue', 'rojo': 'Red', 'roja': 'Red',
        'verde': 'Green', 'amarillo': 'Yellow', 'amarilla': 'Yellow',
        'marrón': 'Brown', 'marron': 'Brown', 'beige': 'Beige',
        'rosa': 'Pink', 'morado': 'Purple', 'naranja': 'Orange',
        'ante': 'Suede', 'gamuza': 'Suede', 'caucho': 'Rubber', 'goma': 'Rubber',
        'cuero': 'Leather', 'charol': 'Patent Leather', 'terciopelo': 'Velvet',
        'satén': 'Satin', 'saten': 'Satin', 'lona': 'Canvas', 'pana': 'Corduroy'
      };

      if (Array.isArray(out.colors)) {
        out.colors = out.colors.map((c) => {
          const rawN = typeof c === 'string' ? c : c?.name || '';
          const normN = String(rawN).trim().toLowerCase();
          if (foreignToEnMap[normN]) {
            const repl = foreignToEnMap[normN];
            return typeof c === 'string' ? repl : { ...c, name: repl };
          }
          return c;
        });
      }

      if (Array.isArray(out.fabric_materials)) {
        out.fabric_materials = out.fabric_materials.map((m) => {
          const rawM = typeof m === 'string' ? m : m?.name || '';
          const normM = String(rawM).trim().toLowerCase();
          if (foreignToEnMap[normM]) {
            const repl = foreignToEnMap[normM];
            return typeof m === 'string' ? repl : { ...m, name: repl };
          }
          return m;
        });
      }

      if (hasForeignBleed) {
        const colStr = (Array.isArray(out.colors) && out.colors[0]?.name) || '';
        const matStr = (Array.isArray(out.fabric_materials) && out.fabric_materials[0]?.name) || '';
        const itypeStr = out.item_type || out.sub_category || 'Garment';
        const parts = [colStr, matStr, itypeStr].filter(Boolean);
        const synthTitle = parts.join(' ');
        if (foreignBleedPattern.test(out.name || '') || !out.name) {
          out.name = synthTitle;
        }
        if (foreignBleedPattern.test(out.title || '') || !out.title) {
          out.title = synthTitle;
        }
        if (foreignBleedPattern.test(out.caption || '')) {
          out.caption = `Elegant ${synthTitle.toLowerCase()} featuring a refined silhouette.`;
        }
      }
    }
  } else {
    out.sub_category = subRaw;
    out.item_type = itemRaw;
  }

  // Always guarantee valid percentages summing strictly to 100%
  if (Array.isArray(out.colors) && out.colors.length > 0) {
    out.colors = normalizeWeightedTags(out.colors);
  } else if (a?.color || out.color) {
    const colName = (t ? labelForColor(out.color || a?.color, t) : null) || out.color || a?.color;
    out.colors = normalizeWeightedTags([{ name: colName, pct: 100 }]);
  }
  if (Array.isArray(out.fabric_materials) && out.fabric_materials.length > 0) {
    out.fabric_materials = normalizeWeightedTags(out.fabric_materials);
  }

  const replaceNude = (str) => {
    if (!str || typeof str !== 'string') return str;
    return str
      .replace(/(^|[^\u0590-\u05ea])(בצבע|בגוון)\s*ניוד(?=$|[^\u0590-\u05ea])/gu, "$1$2 בז' בהיר")
      .replace(/(^|[^\u0590-\u05ea])ניוד(?=$|[^\u0590-\u05ea])/gu, "$1בז' בהיר")
      .replace(/\bnude\b/gi, (lang === 'he' || lang === 'iw') ? "בז' בהיר" : "Light Beige")
      .replace(/\s{2,}/g, ' ')
      .trim();
  };

  const isHeContext = (lang === 'he' || lang === 'iw') || /[\u0590-\u05FF]/.test(`${out.name || ''} ${out.title || ''} ${out.caption || ''} ${out.color || ''}`);

  if (isHeContext) {
    const sanitizeHebrewHallucinations = (str) => {
      if (!str || typeof str !== 'string') return str;
      return str
        .replace(/(^|[^\u0590-\u05ea])מנוספת(?=$|[^\u0590-\u05ea])/gu, '$1מכווצת')
        .replace(/(^|[^\u0590-\u05ea])מנוסף(?=$|[^\u0590-\u05ea])/gu, '$1מכווץ')
        .replace(/(^|[^\u0590-\u05ea])מנוספות(?=$|[^\u0590-\u05ea])/gu, '$1מכווצות')
        .replace(/(^|[^\u0590-\u05ea])מנוספים(?=$|[^\u0590-\u05ea])/gu, '$1מכווצים');
    };

    if (out.name) out.name = sanitizeHebrewHallucinations(out.name);
    if (out.title) out.title = sanitizeHebrewHallucinations(out.title);
    if (out.caption) out.caption = sanitizeHebrewHallucinations(out.caption);
    if (out.name) out.name = replaceNude(out.name);
    if (out.title) out.title = replaceNude(out.title);
    if (out.caption) out.caption = replaceNude(out.caption);
    if (out.color) out.color = replaceNude(out.color);
    if (Array.isArray(out.colors)) {
      out.colors = out.colors.map((c) => {
        if (!c) return c;
        if (typeof c === 'string') return { name: replaceNude(c), pct: 100 };
        return { ...c, name: replaceNude(c.name) };
      });
    }
    if (Array.isArray(out.tags)) {
      out.tags = out.tags.map((t) => (typeof t === 'string' ? replaceNude(t) : t)).filter(Boolean);
    }
  }

  out.category = resolveCanonicalCategoryValue({ ...out, sub_category: out.sub_category || subRaw, item_type: out.item_type || itemRaw }) || out.category || 'Base Layer';
  return out;
};

/* -------------------- Stepper Component -------------------- */
function Stepper({ cards, saving, bgBatch }) {
  const { t } = useTranslation();

  // Calculate states
  const total = cards.length || (bgBatch ? bgBatch.total : 0);
  const scanned = cards.filter(
    (c) => c.status !== "scanning" && c.status !== "error",
  ).length;

  let currentStep = 1;
  if (saving || (bgBatch && bgBatch.processed === bgBatch.total)) {
    currentStep = 3;
  } else if (total > 0) {
    currentStep = 2;
  }
  const steps = [
    {
      id: 1,
      key: "capture",
      label: t("addItem.step.capture", { defaultValue: "Capture" }),
    },
    {
      id: 2,
      key: "refinement",
      label: t("addItem.step.refinement", { defaultValue: "Refine" }),
    },
    {
      id: 3,
      key: "save",
      label: t("addItem.step.save", { defaultValue: "Integrate" }),
    },
  ];

  const progressWidth =
    currentStep === 1 ? "0%" : currentStep === 2 ? "50%" : "100%";

  return (
    <>
      <div
        className="w-full max-w-2xl mx-auto mb-10 px-4"
        data-testid="capture-stepper"
      >
        <div className="relative flex items-center justify-between">
          {/* Track — inset by half circle width (w-8 = 32px, so inset 16px = start-4/end-4) */}
          <div className="absolute start-4 end-4 top-4 h-[2px] bg-border rounded-full">
            <motion.div
              className="h-full rounded-full bg-primary-brand"
              initial={false}
              animate={{ width: progressWidth }}
              transition={{ duration: 0.35, ease: "easeInOut" }}
            />
          </div>

          {steps.map((step) => {
            const isDone = currentStep > step.id;
            const isActive = currentStep === step.id;
            const isFinal = step.id === 3;

            return (
              <div
                key={step.id}
                className="relative z-10 flex flex-col items-center gap-2"
              >
                <div
                  className={[
                    "flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-bold transition-all duration-300",
                    isFinal && isActive
                      ? "bg-brand text-brand-foreground border-brand shadow-[0_0_0_4px_rgba(31,92,69,0.12)] animate-pulse"
                      : isDone
                        ? "bg-primary-brand text-white border-primary-brand shadow-[0_0_0_4px_rgba(31,92,69,0.12)]"
                        : isActive
                          ? "bg-primary-brand text-white border-primary-brand font-bold shadow-[0_0_0_4px_rgba(31,92,69,0.12)]"
                          : "bg-background text-text-brand border-border",
                  ].join(" ")}
                >
                  {isDone ? (
                    <Check className="h-4 w-4" strokeWidth={3} />
                  ) : (
                    step.id
                  )}
                </div>

                <span
                  className={[
                    "text-[12px] font-bold uppercase tracking-wide text-center transition-colors duration-300",
                    isActive || isDone ? "text-dark-brand" : "text-text-brand",
                  ].join(" ")}
                >
                  {step.label}
                  {isActive && step.key === "refinement" && total > 0 && (
                    <span className="text-text-brand font-normal normal-case tracking-normal">
                      {" "}
                      ({scanned}/{total})
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

const isClusterOrRackItem = (analysis) => {
  if (!analysis || typeof analysis !== "object") return false;
  const combined = [
    analysis.title,
    analysis.name,
    analysis.category,
    analysis.sub_category,
    analysis.item_type,
    analysis.caption,
    analysis.summary,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const patterns = [
    "clothes rack",
    "clothing rack",
    "garment rack",
    "hanger rack",
    "hanging rack",
    "hangers on a rack",
    "coat rack",
    "closet rack",
    "wardrobe rack",
    "closet rod",
    "hanging rod",
    "rack of clothes",
    "rack of garments",
    "clothes on a rack",
    "garments on a rack",
    "variety of clothes",
    "assortment of clothes",
    "multiple clothes",
    "multiple garments",
    "collection of clothes",
    "cluster of clothes",
    "pile of clothes",
    "stack of clothes",
    "pile of garments",
    "shoe rack",
    "shelf of shoes",
    "rack of shoes",
    "shoe shelf",
    "shoe shelves",
    "shoes on a rack",
    "shoes on a shelf",
    "hanging on a rack",
    "hanging on a hanger rack",
    "hanging on a clothes rack",
    "hanging on hangers",
    "hung on a rack",
    "hanging in a closet",
    "מתלה בגדים",
    "קולב בגדים",
    "ערימת בגדים",
    "מתלה",
    "perchero",
    "estante de ropa",
    "pila de ropa",
    "kleiderständer",
    "kleiderstange",
    "portant à vêtements",
    "porte-manteau",
    "pile de vêtements",
    "شماعة ملابس",
    "رف ملابس",
    "كومة ملابس",
  ];
  return patterns.some((p) => combined.includes(p));
};

/* -------------------- page -------------------- */
export default function AddItem() {
  const { t, i18n } = useTranslation();
  const rawLangCode = (i18n.language || "en").split("-")[0].toLowerCase();
  const activeLang = rawLangCode === "iw" ? "he" : rawLangCode;
  const nav = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const {
    maxClosetSlots,
    isFree,
    canAccessMassUpload,
    aiReconstructionCredits,
    minClusterCredits,
    nanoBananaMonthlyLimit,
    nanoBananaMonthlyRemaining,
    onpremCreditsBalance,
  } = useTierLimits();
  const [searchParams, setSearchParams] = useSearchParams();
  const isSuitcase = searchParams.get("from") === "suitcase";
  const [cards, setCards] = useState([]); // [{id,file,previewUrl,base64,status,progress,fields,error,dppData?}]
  const [saving, setSaving] = useState(false);
  const [is3DPreviewOpen, setIs3DPreviewOpen] = useState(false);
  const [preview3DItems, setPreview3DItems] = useState({});

  const handleOpen3DPreview = (targetCard) => {
    if (targetCard) {
      const f = targetCard.fields || {};
      const rawCat = f.category || "top";
      const slot = resolveGarmentSlot(f, rawCat) || "top";
      const img = targetCard.previewUrl || targetCard.reconstructedUrl || targetCard.originalCropUrl;
      const itemLike = {
        ...f,
        id: targetCard.id || "preview-item",
        title: f.name || f.title || "Garment",
        name: f.name || f.title || "Garment",
        caption: f.caption || f.description || "",
        description: f.description || f.caption || "",
        category: rawCat,
        sub_category: f.sub_category || f.subCategory || "",
        item_type: f.item_type || f.itemType || "",
        pattern: f.pattern || "",
        length: f.length || "",
        sleeve_length: f.sleeve_length || f.sleeveLength || "",
        fit: f.fit || "",
        material: f.material || "",
        colors: f.colors || [],
        image_url: img,
        clean_image_url: targetCard.previewUrl || img,
        rawItem: f,
      };
      setPreview3DItems({ [slot]: itemLike });
    } else {
      const map = {};
      (cards || []).forEach((c) => {
        const f = c.fields || {};
        const rawCat = f.category || "top";
        const slot = resolveGarmentSlot(f, rawCat) || "top";
        const img = c.previewUrl || c.reconstructedUrl || c.originalCropUrl;
        if (!map[slot] && img) {
          map[slot] = {
            ...f,
            id: c.id,
            title: f.name || f.title || "Garment",
            name: f.name || f.title || "Garment",
            caption: f.caption || f.description || "",
            description: f.description || f.caption || "",
            category: rawCat,
            sub_category: f.sub_category || f.subCategory || "",
            item_type: f.item_type || f.itemType || "",
            pattern: f.pattern || "",
            length: f.length || "",
            sleeve_length: f.sleeve_length || f.sleeveLength || "",
            fit: f.fit || "",
            material: f.material || "",
            colors: f.colors || [],
            image_url: img,
            clean_image_url: c.previewUrl || img,
            rawItem: f,
          };
        }
      });
      setPreview3DItems(map);
    }
    setIs3DPreviewOpen(true);
  };
  const pipelineMode = "auto";

  const resolveAnalyzeErrorMessage = (err) => {
    const detail = err?.response?.data?.detail;
    if (detail && typeof detail === "object") {
      if (detail.i18n_key) {
        return t(detail.i18n_key, {
          limit: detail.limit ?? 100,
          used: detail.used ?? 100,
          defaultValue: detail.message || "Analysis failed",
        });
      }
      if (detail.message) return detail.message;
    }
    if (typeof detail === "string" && detail.trim()) return detail;
    return (
      err?.response?.data?._error ||
      err?.message ||
      t("addItem.analyzeFailed", { defaultValue: "Analysis failed" })
    );
  };

  const [quickConfirm, setQuickConfirm] = useState(false);
  // Phase R — receipt ingest animation overlay state.
  // ``ingestPhase``: null | 'saving' | 'syncing'
  // ``ingestProgress``: { done: number, total: number }
  const [ingestPhase, setIngestPhase] = useState(null);
  const [ingestProgress, setIngestProgress] = useState({ done: 0, total: 0 });
  // Patch M20.2 (May 2026) — auto-save queue.
  //
  // Problem: user uploads N photos, presses Save the moment the FIRST
  // one finishes analysing. The previous ``saveAll`` filtered cards
  // by ``status in {ready, error}`` and silently dropped the others,
  // then navigated to /closet — so the still-scanning N-1 photos
  // vanished.
  //
  // Fix: when Save is pressed while some cards are still ``scanning``,
  // persist the ready ones AND flip ``pendingAutoSave=true``. The
  // user stays on /add, sees a small banner explaining the queue, and
  // when all scanning cards reach a terminal state an effect re-fires
  // ``saveAll`` to flush them too and then navigates.
  const [pendingAutoSave, setPendingAutoSave] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [receiptText, setReceiptText] = useState("");
  const [isExtracting, setIsExtracting] = useState(false);
  const [importMode, setImportMode] = useState("text"); // 'text' | 'file' | 'url'
  const [importFile, setImportFile] = useState(null);
  const [importUrl, setImportUrl] = useState("");
  const [selectors, setSelectors] = useState([]);
  const [dragState, setDragState] = useState(null);
  const [extractedItems, setExtractedItems] = useState([]);
  const [linkingItemId, setLinkingItemId] = useState(null);
  const [closetModalOpen, setClosetModalOpen] = useState(false);
  const [closetSearch, setClosetSearch] = useState("");
  const itemImageInputRef = useRef(null);
  const [activeItemForImage, setActiveItemForImage] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState(null);
  const [closetItemDetailPane, setClosetItemDetailPane] = useState(null); // closet item to show in detail pane

  // useClosetItems() subscribes to the items-only snapshot via
  // useSyncExternalStore so this component only re-renders when the
  // item list actually changes — not on loading / repair-progress ticks.
  // Cross-tab sync is automatic: the storage event in closetStore.js
  // replaces the array reference, triggering useSyncExternalStore on
  // every open tab simultaneously.
  const closetItems = useClosetItems();
  const closetItemsFiltered = useMemo(() => {
    return (closetItems || []).filter(
      (it) =>
        it.title?.toLowerCase().includes(closetSearch.toLowerCase()) ||
        it.brand?.toLowerCase().includes(closetSearch.toLowerCase()) ||
        it.category?.toLowerCase().includes(closetSearch.toLowerCase()),
    );
  }, [closetItems, closetSearch]);

  useEffect(() => {
    if (!importFile) {
      setImagePreviewUrl(null);
      return;
    }
    if (
      importFile.type.startsWith("image/") ||
      importFile.type === "application/pdf"
    ) {
      const url = URL.createObjectURL(importFile);
      setImagePreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
  }, [importFile]);

  const receiptFileInputRef = useRef(null);
  // Background batch state — shown instead of cards when user uploads
  // more than BG_THRESHOLD photos at once. Auto-analyzes + auto-saves
  // each item with sane defaults; user is told to fix any misfits in
  // /closet afterwards.
  const [bgBatch, setBgBatch] = useState(null);
  // Phase Z3 — pre-flight duplicate dialog state. Holds the
  // ``matches`` array returned by ``findDuplicatesInCloset`` plus a
  // continuation closure that resumes the upload flow once the user
  // function that the dialog calls once the user has decided
  // skip/add per row. Null when the dialog is closed.
  const [preflight, setPreflight] = useState(null);
  const [massClusterModal, setMassClusterModal] = useState(null);
  const [quotaModal, setQuotaModal] = useState(null); // { isOpen, creditBalance, requiredCount, pendingCards }

  const handleQuotaExceeded = ({ creditBalance, requiredCount, pendingCards }) => {
    (pendingCards || []).forEach((c) => {
      analyzeInFlight.current.delete(c.id);
      workStore.completeAnalyze(c.id);
    });
    setCards((prev) =>
      prev.map((c) =>
        (pendingCards || []).some((pc) => pc.id === c.id || c.id.startsWith(`${pc.id}-`))
          ? { ...c, status: "ready", progress: 100, error: null }
          : c
      )
    );
    setQuotaModal({
      isOpen: true,
      creditBalance: typeof creditBalance === "number" ? Math.max(0, creditBalance) : 0,
      requiredCount: requiredCount || (pendingCards || []).length,
      pendingCards: pendingCards || [],
    });
  };

  const handleAddAllowedGarments = () => {
    if (!quotaModal) return;
    const { creditBalance, pendingCards } = quotaModal;
    setQuotaModal(null);
    if (creditBalance <= 0 || !pendingCards || pendingCards.length === 0) return;

    const allowedCards = pendingCards.slice(0, creditBalance);
    const allowedIds = new Set(allowedCards.map((c) => c.id));
    const pendingIds = new Set(pendingCards.map((c) => c.id));

    setCards((prev) =>
      prev
        .filter((c) => allowedIds.has(c.id) || !pendingIds.has(c.id))
        .map((c) =>
          allowedIds.has(c.id)
            ? { ...c, status: "scanning", progress: 5, error: null }
            : c
        )
    );

    setTimeout(() => {
      analyzeCards(allowedCards);
    }, 50);
  };

  const handleUpgradePlan = () => {
    setQuotaModal(null);
    nav("/pricing#plans-section");
  };

  const handleManualDrafts = () => {
    setQuotaModal(null);
    toast.info(
      t("addItem.quota.manualContinueHint", {
        defaultValue: "You can manually enter details and save your garments.",
      })
    );
  };
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const captureSectionRef = useRef(null);
  const uploadDropzoneRef = useRef(null);
  const [captureTab, setCaptureTab] = useState("upload");
  // Patch 12 (May 2026) — analyzeCard in-flight guard. The user reported
  // a single upload producing two `/analyze` passes 90 s apart (saving
  // 8 items where 4 were expected). The exact trigger was elusive
  // — possibly a `useEffect` double-fire under React StrictMode, a
  // network-layer retry, or a manual "Try again" click that landed
  // before the original promise resolved. Regardless, ``analyzeCard``
  // must be idempotent per card: ``analyzeInFlight.current`` tracks
  // the set of card IDs currently being analysed and short-circuits any
  // duplicate invocation. Cleared in the ``finally`` block.
  const analyzeInFlight = useRef(new Set());

  const openCamera = () => cameraInputRef.current?.click();
  const openScanner = () => setScanOpen(true);

  // Remember last-used directory independently for image uploads and receipt
  // uploads.  On Chrome/Edge the File System Access API (showOpenFilePicker)
  // persists a FileSystemFileHandle in IndexedDB so the OS-level picker
  // re-opens in the same folder next time.  Safari/Firefox fall back to the
  // hidden <input> .click() path — the browser handles its own last-dir.
  const [isUrlModalOpen, setIsUrlModalOpen] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [isUrlLoading, setIsUrlLoading] = useState(false);

  const { openFilePicker: openImagePicker } = useRememberedDirectory("images");
  const { openFilePicker: openReceiptPicker } =
    useRememberedDirectory("receipts");

  const handleUrlUpload = async (url) => {
    if (!url || !url.trim()) return;
    if (isFree && (closetItems?.length || 0) >= maxClosetSlots) {
      toast.error(
        t("common.upgradeToUse", {
          feature: t("common.features.moreClosetSlots"),
          defaultValue: "Upgrade your plan to use more closet slots",
        }),
      );
      return;
    }
    setIsUrlLoading(true);
    const loadingId = toast.loading(
      t("addItem.urlImporting", {
        defaultValue: "Importing image from URL...",
      }),
    );
    try {
      const res = await api.fetchImageUrl(url.trim());
      if (res?.image_b64) {
        let filename = "url-upload.jpg";
        try {
          const parsedUrl = new URL(url.trim());
          const cleanPath = parsedUrl.pathname.split("/").filter(Boolean).pop();
          if (cleanPath && /\.(jpe?g|png|webp|avif)$/i.test(cleanPath)) {
            filename = cleanPath;
          }
        } catch (_) {}

        const mime = res.mime_type || "image/jpeg";
        const byteCharacters = atob(res.image_b64);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], { type: mime });
        let file;
        try {
          file = new File([blob], filename, { type: mime });
        } catch (_) {
          file = blob;
          try {
            Object.defineProperty(file, "name", {
              value: filename,
              writable: false,
              configurable: true,
            });
          } catch (_) {
            file.name = filename;
          }
        }

        setIsUrlModalOpen(false);
        setUrlInput("");
        toast.success(
          t("addItem.urlImportSuccess", {
            defaultValue: "Image imported successfully!",
          }),
          { id: loadingId },
        );

        await handleFiles([file]);
      } else {
        toast.error(
          t("addItem.urlImportFailed", {
            defaultValue: "Failed to import image from URL",
          }),
          { id: loadingId },
        );
      }
    } catch (err) {
      console.error("[handleUrlUpload] Error:", err);
      toast.error(
        err?.response?.data?.detail ||
        t("addItem.urlImportFailed", {
          defaultValue: "Failed to import image from URL",
        }),
        { id: loadingId },
      );
    } finally {
      setIsUrlLoading(false);
    }
  };

  const pickFilesWithMemory = () =>
    openImagePicker({
      accept: [{ description: "Images", accept: { "image/*": [] } }],
      multiple: true,
      fallbackInputRef: fileInputRef,
      onFiles: (files) => handleFiles(files),
    });

  const sourceParam = searchParams.get("source");

  const scrollToUploadControls = () => {
    if (typeof window === "undefined") return;
    const sectionEl = captureSectionRef.current;
    const dropzoneEl = uploadDropzoneRef.current;
    const targetEl = sectionEl || dropzoneEl;
    if (!targetEl) return;

    const mainEl = document.getElementById("main-content");
    const usesMainScroller = Boolean(mainEl && mainEl.scrollHeight > mainEl.clientHeight + 2);
    const currentScrollY = usesMainScroller
      ? mainEl.scrollTop
      : (window.scrollY || window.pageYOffset || document.documentElement?.scrollTop || 0);
    const viewportH = usesMainScroller ? mainEl.clientHeight : window.innerHeight;
    const scrollerTop = usesMainScroller ? mainEl.getBoundingClientRect().top : 0;

    // Leave clearance under the sticky top navbar, and ensure the upload buttons clear the bottom nav bar
    const topNavOffset = 72;
    const bottomNavClearance = 108;
    const targetTopInDoc = currentScrollY + (targetEl.getBoundingClientRect().top - scrollerTop);
    let targetY = Math.max(0, targetTopInDoc - topNavOffset);

    if (dropzoneEl) {
      const dropBottomInDoc = currentScrollY + (dropzoneEl.getBoundingClientRect().bottom - scrollerTop);
      const minYForButtons = dropBottomInDoc - (viewportH - bottomNavClearance);
      if (minYForButtons > targetY) {
        targetY = minYForButtons;
      }
    }

    const prefersReduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = prefersReduced ? "auto" : "smooth";

    if (usesMainScroller) {
      mainEl.scrollTo({ top: targetY, behavior });
    } else {
      window.scrollTo({ top: targetY, behavior });
    }
  };

  // Hydrate from a DPP scan or scroll straight to the upload controls when navigated via bottom camera FAB (?source=camera)
  useEffect(() => {
    if (sourceParam === "camera") {
      setCaptureTab("upload");
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("source");
      setSearchParams(nextParams, { replace: true, state: { fromCameraFab: true } });
      const rafId = requestAnimationFrame(() => scrollToUploadControls());
      const timer = setTimeout(() => scrollToUploadControls(), 120);
      return () => {
        cancelAnimationFrame(rafId);
        clearTimeout(timer);
      };
    }
    if (sourceParam !== "dpp") return undefined;
    let raw = null;
    try {
      raw = sessionStorage.getItem("dpp_draft");
      sessionStorage.removeItem("dpp_draft");
    } catch (_) {
      /* ignore */
    }
    // Always clear the query string so a browser refresh doesn't replay.
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("source");
    setSearchParams(nextParams, { replace: true });
    if (!raw) return undefined;
    let parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch (_) {
      return undefined;
    }
    const res = parsed?.payload;
    if (!res) return undefined;
    hydrateFromDpp(res);
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceParam]);

  const hydrateFromDpp = (res) => {
    const items = res?.items || [];
    const first = items[0] || {};
    const analysis = first.analysis || {};
    const dppData = first.dpp_data || null;
    const hasImage = !!first.crop_base64;
    const mime = first.crop_mime || "image/png";
    const previewUrl = hasImage
      ? `data:${mime};base64,${first.crop_base64}`
      : null;
    const draft = {
      id: `dpp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file: null,
      mime: hasImage ? mime : null,
      previewUrl,
      base64: hasImage ? first.crop_base64 : null,
      status: "ready",
      progress: 100,
      fields: hydrate(analysis, user, t, i18n),
      error: null,
      label:
        analysis.sub_category ||
        analysis.item_type ||
        analysis.category ||
        first.label ||
        null,
      dppData,
      source: "dpp",
    };
    setCards((prev) => [draft, ...prev]);
    toast.success(t("dpp.scanner.imported"));
  };

  const handleScanDecoded = async (payload) => {
    setScanOpen(false);
    if (!payload) return;
    const loadingId = toast.loading(t("dpp.scanner.importing"));
    try {
      const res = await api.importDpp(payload, activeLang);
      toast.dismiss(loadingId);
      if (res?.parse_error) {
        toast.error(
          t(`dpp.scanner.errors.${res.parse_error}`, {
            defaultValue: t("dpp.scanner.noData"),
          }),
        );
        return;
      }
      hydrateFromDpp(res);
    } catch (err) {
      toast.dismiss(loadingId);
      toast.error(err?.response?.data?.detail || t("dpp.scanner.importFailed"));
    }
  };

  const handleImportFileChange = async (e) => {
    const file = e.target.files?.[0] || null;
    if (!file) {
      setImportFile(null);
      return;
    }

    setImportFile(file);

    const isImage = file.type.startsWith("image/");
    const isPdf = file.type === "application/pdf";

    if (isPdf) {
      setIsExtracting(true);
      const loadingId = toast.loading(
        t("addItem.import.extractingText", {
          defaultValue: "Reading receipt text...",
        }),
      );
      try {
        const formData = new FormData();
        formData.append("file", file);
        const res = await api.extractPdfText(formData);
        if (res.text) {
          setReceiptText(res.text);
          toast.success(
            t("addItem.import.textExtracted", {
              defaultValue: "Details read from your file.",
            }),
            { id: loadingId },
          );
          await handleExtractReceipt(file, res.text);
        } else {
          toast.error(
            t("addItem.import.textEmpty", {
              defaultValue: "No readable text found.",
            }),
            { id: loadingId },
          );
        }
      } catch (err) {
        console.error(err);
        toast.error(
          err?.response?.data?.detail ||
          t("addItem.import.textError", {
            defaultValue: "Failed to extract text.",
          }),
          { id: loadingId },
        );
      } finally {
        setIsExtracting(false);
      }
      return;
    }

    if (isImage) {
      handleExtractReceipt(file);
      return;
    }

    // Check if it is a text-based format
    const isText =
      file.type.startsWith("text/") ||
      file.name.endsWith(".txt") ||
      file.name.endsWith(".csv") ||
      file.name.endsWith(".json") ||
      file.name.endsWith(".html") ||
      file.name.endsWith(".rtf") ||
      file.name.endsWith(".xml") ||
      file.name.endsWith(".md");

    if (isText) {
      const reader = new FileReader();
      reader.onload = async (evt) => {
        const text = evt.target?.result || "";
        setReceiptText(text);
        await handleExtractReceipt(file, text);
      };
      reader.readAsText(file);
    }
  };

  const handleCancelDocument = () => {
    setImportFile(null);
    setReceiptText("");
    setImportUrl("");
    setExtractedItems([]);
  };

  const cropImageFile = async (file, selector) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");

          // Calculate bounds in pixels
          const x = (selector.x / 100) * img.width;
          const y = (selector.y / 100) * img.height;
          const w = (selector.w / 100) * img.width;
          const h = (selector.h / 100) * img.height;

          canvas.width = w;
          canvas.height = h;
          ctx.drawImage(img, x, y, w, h, 0, 0, w, h);

          canvas.toBlob(
            (blob) => {
              if (blob) {
                const croppedFile = new File(
                  [blob],
                  `crop-${selector.id}-${file.name}`,
                  { type: "image/jpeg" },
                );
                resolve(croppedFile);
              } else {
                reject(new Error("Canvas crop failed"));
              }
            },
            "image/jpeg",
            0.9,
          );
        };
        img.onerror = () => reject(new Error("Image load failed"));
        img.src = e.target.result;
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  };

  const cropText = (text, selector) => {
    const lines = text.split("\n");
    const startLine = Math.floor((selector.y / 100) * lines.length);
    const endLine = Math.ceil(((selector.y + selector.h) / 100) * lines.length);
    return lines.slice(startLine, endLine).join("\n");
  };

  const handleSelectorMouseDown = (e, id, mode) => {
    e.preventDefault();
    const selector = selectors.find((s) => s.id === id);
    if (!selector) return;

    const clientX = e.clientX;
    const clientY = e.clientY;

    const container = e.currentTarget.closest(".selector-container");
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const host = container.parentElement;

    setDragState({
      id,
      mode,
      startX: clientX,
      startY: clientY,
      startLeft: selector.x,
      startTop: selector.y,
      startWidth: selector.w,
      startHeight: selector.h,
      containerWidth: rect.width,
      containerHeight: rect.height,
      startScrollTop: host ? host.scrollTop : 0,
      startScrollLeft: host ? host.scrollLeft : 0,
    });
  };

  const handleSelectorTouchStart = (e, id, mode) => {
    const selector = selectors.find((s) => s.id === id);
    if (!selector) return;

    const container = e.currentTarget.closest(".selector-container");
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const host = container.parentElement;

    if (e.touches.length === 2) {
      e.preventDefault();
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dx = t1.clientX - t2.clientX;
      const dy = t1.clientY - t2.clientY;
      const initialDist = Math.sqrt(dx * dx + dy * dy);
      const angleRad = Math.abs(Math.atan2(dy, dx));
      const angleDeg = (angleRad * 180) / Math.PI;

      let pinchMode = "pinchDiag";
      if (angleDeg < 25) {
        pinchMode = "pinchX";
      } else if (angleDeg > 65) {
        pinchMode = "pinchY";
      }

      setDragState({
        id,
        mode: pinchMode,
        startWidth: selector.w,
        startHeight: selector.h,
        startLeft: selector.x,
        startTop: selector.y,
        initialDx: Math.abs(t1.clientX - t2.clientX) || 1,
        initialDy: Math.abs(t1.clientY - t2.clientY) || 1,
        initialDist: initialDist || 1,
        containerWidth: rect.width,
        containerHeight: rect.height,
        startScrollTop: host ? host.scrollTop : 0,
        startScrollLeft: host ? host.scrollLeft : 0,
      });
      return;
    }

    // Fallback to 1-finger drag/resize
    const touch = e.touches[0];
    if (!touch) return;

    setDragState({
      id,
      mode,
      startX: touch.clientX,
      startY: touch.clientY,
      startLeft: selector.x,
      startTop: selector.y,
      startWidth: selector.w,
      startHeight: selector.h,
      containerWidth: rect.width,
      containerHeight: rect.height,
      startScrollTop: host ? host.scrollTop : 0,
      startScrollLeft: host ? host.scrollLeft : 0,
    });
  };

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!dragState) return;
      if (e.type === "touchmove" && e.cancelable) {
        e.preventDefault();
      }

      if (
        (dragState.mode === "pinchX" ||
          dragState.mode === "pinchY" ||
          dragState.mode === "pinchDiag") &&
        e.type === "touchmove" &&
        e.touches &&
        e.touches.length === 2
      ) {
        const t1 = e.touches[0];
        const t2 = e.touches[1];

        if (dragState.mode === "pinchX") {
          const currentDx = Math.abs(t1.clientX - t2.clientX);
          const scaleX = currentDx / (dragState.initialDx || 1);
          setSelectors((prev) =>
            prev.map((s) => {
              if (s.id !== dragState.id) return s;
              const newW = Math.max(
                5,
                Math.min(100 - s.x, dragState.startWidth * scaleX),
              );
              return { ...s, w: Number(newW.toFixed(2)) };
            }),
          );
        } else if (dragState.mode === "pinchY") {
          const currentDy = Math.abs(t1.clientY - t2.clientY);
          const scaleY = currentDy / (dragState.initialDy || 1);
          setSelectors((prev) =>
            prev.map((s) => {
              if (s.id !== dragState.id) return s;
              const newH = Math.max(
                1.2,
                Math.min(100 - s.y, dragState.startHeight * scaleY),
              );
              return { ...s, h: Number(newH.toFixed(2)) };
            }),
          );
        } else if (dragState.mode === "pinchDiag") {
          const dx = t1.clientX - t2.clientX;
          const dy = t1.clientY - t2.clientY;
          const currentDist = Math.sqrt(dx * dx + dy * dy);
          const scale = currentDist / (dragState.initialDist || 1);
          setSelectors((prev) =>
            prev.map((s) => {
              if (s.id !== dragState.id) return s;
              const newW = Math.max(
                5,
                Math.min(100 - s.x, dragState.startWidth * scale),
              );
              const newH = Math.max(
                1.2,
                Math.min(100 - s.y, dragState.startHeight * scale),
              );
              return {
                ...s,
                w: Number(newW.toFixed(2)),
                h: Number(newH.toFixed(2)),
              };
            }),
          );
        }
        return;
      }

      const clientX = e.type === "touchmove" ? e.touches[0].clientX : e.clientX;
      const clientY = e.type === "touchmove" ? e.touches[0].clientY : e.clientY;

      const container = document.querySelector(".selector-container");
      const host = container ? container.parentElement : null;
      const currentScrollTop = host ? host.scrollTop : 0;
      const currentScrollLeft = host ? host.scrollLeft : 0;

      const scrollDeltaX = currentScrollLeft - (dragState.startScrollLeft || 0);
      const scrollDeltaY = currentScrollTop - (dragState.startScrollTop || 0);

      const deltaX = clientX - dragState.startX + scrollDeltaX;
      const deltaY = clientY - dragState.startY + scrollDeltaY;

      const deltaXPercent = (deltaX / dragState.containerWidth) * 100;
      const deltaYPercent = (deltaY / dragState.containerHeight) * 100;

      setSelectors((prev) =>
        prev.map((s) => {
          if (s.id !== dragState.id) return s;

          if (dragState.mode === "move") {
            const newX = Math.max(
              0,
              Math.min(100 - s.w, dragState.startLeft + deltaXPercent),
            );
            const newY = Math.max(
              0,
              Math.min(100 - s.h, dragState.startTop + deltaYPercent),
            );
            return {
              ...s,
              x: Number(newX.toFixed(2)),
              y: Number(newY.toFixed(2)),
            };
          } else if (dragState.mode === "resize") {
            const newW = Math.max(
              5,
              Math.min(100 - s.x, dragState.startWidth + deltaXPercent),
            );
            const newH = Math.max(
              1.2,
              Math.min(100 - s.y, dragState.startHeight + deltaYPercent),
            );
            return {
              ...s,
              w: Number(newW.toFixed(2)),
              h: Number(newH.toFixed(2)),
            };
          }
          return s;
        }),
      );
    };

    const handleMouseUp = () => {
      setDragState(null);
    };

    if (dragState) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      window.addEventListener("touchmove", handleMouseMove, { passive: false });
      window.addEventListener("touchend", handleMouseUp);
    }

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("touchmove", handleMouseMove, {
        passive: false,
      });
      window.removeEventListener("touchend", handleMouseUp);
    };
  }, [dragState]);

  const handleAddSelector = () => {
    // Place the new selector directly below the last one (bottom edge + small gap)
    const last = selectors[selectors.length - 1];
    const nextY = last ? Math.min(last.y + last.h + 2, 90) : 10;
    setSelectors((prev) => [
      ...prev,
      {
        id: Date.now(),
        x: last ? last.x : 0,
        y: nextY,
        w: last ? last.w : 100,
        h: last ? last.h : 2,
      },
    ]);
  };

  const handleRemoveSelector = (id) => {
    setSelectors((prev) => prev.filter((s) => s.id !== id));
  };

  const handleExtractReceipt = async (fileToUse = null, textToUse = null) => {
    setIsExtracting(true);
    const loadingId = toast.loading(
      t("addItem.import.extracting", { defaultValue: "Extracting items..." }),
    );

    try {
      const file = fileToUse !== null ? fileToUse : importFile;
      const textVal = textToUse !== null ? textToUse : receiptText;
      const isImage = file && file.type.startsWith("image/");

      const formData = new FormData();
      if (isImage) {
        formData.append("file", file);
      } else if (file) {
        formData.append("text", textVal || "");
      } else if (importMode === "text") {
        formData.append("text", textVal || "");
      } else if (importMode === "url") {
        formData.append("url", importUrl);
      }
      formData.append("language", activeLang);

      let res;
      try {
        res = await api.parseReceipt(formData);
      } catch (parseErr) {
        toast.dismiss(loadingId);
        const isTimeout =
          parseErr?.code === "ECONNABORTED" ||
          parseErr?.message?.toLowerCase().includes("timeout");
        toast.error(
          parseErr?.response?.data?.detail ||
          (isTimeout
            ? t("addItem.import.timeout", {
              defaultValue: "Receipt parsing timed out. Please try again or crop a smaller section.",
            })
            : t("addItem.import.error", {
              defaultValue:
                "Could not parse receipt. Please verify formatting and try again.",
            })),
        );
        return;
      }

      if (!res) {
        throw new Error(
          t("addItem.import.error", {
            defaultValue: "Could not parse receipt. Please verify formatting and try again.",
          }),
        );
      }

      const brand = res.brand || "Generic";
      const item_type = res.item_type || "";
      const size = res.size || "M";
      const priceCents = res.price_cents || 0;
      const category = res.category || "Top";
      const name = res.name || (item_type ? `${brand} ${item_type}` : brand);
      const gender = res.gender || "unisex";

      let colors = [];
      if (res.colors && res.colors.length) {
        const rawColors = res.colors
          .map((c) => {
            if (typeof c === "string" && c.trim()) return { name: c.trim(), pct: null };
            if (c && typeof c === "object" && c.name)
              return { name: c.name, pct: c.pct ?? null };
            return null;
          })
          .filter(Boolean);

        if (rawColors.length) {
          const hasPctCount = rawColors.filter((c) => c.pct !== null).length;
          const totalKnownPct = rawColors.reduce(
            (sum, c) => sum + (c.pct || 0),
            0,
          );

          if (hasPctCount === rawColors.length) {
            colors = rawColors;
          } else {
            const remainingPct = Math.max(0, 100 - totalKnownPct);
            const nullCount = rawColors.length - hasPctCount;
            const share = Math.floor(remainingPct / nullCount);
            let distributed = 0;

            colors = rawColors.map((c, idx) => {
              if (c.pct !== null) return c;
              const isLastNull = rawColors
                .slice(idx + 1)
                .every((rc) => rc.pct !== null);
              const val = isLastNull ? remainingPct - distributed : share;
              distributed += val;
              return { name: c.name, pct: val };
            });
          }
        }
      }

      let base64Preview = null;
      if (res.image_base64) {
        base64Preview = `data:${res.image_mime || "image/jpeg"};base64,${res.image_base64}`;
      } else if (file && isImage) {
        try {
          const b64 = await fileToBase64(file);
          base64Preview = `data:image/jpeg;base64,${b64}`;
        } catch (_) { }
      } else {
        const svgColor =
          (colors && colors[0] && colors[0].name) || "#9ca3af";
        const svgIcon = `
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">
            <defs>
              <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" style="stop-color:hsl(200, 30%, 20%);stop-opacity:1" />
                <stop offset="100%" style="stop-color:hsl(200, 30%, 10%);stop-opacity:1" />
              </linearGradient>
            </defs>
            <rect width="100" height="100" rx="10" fill="url(#grad)" />
            <circle cx="50" cy="50" r="30" fill="none" stroke="${svgColor}" stroke-width="2" stroke-dasharray="4 2" opacity="0.3" />
            <path d="M35 30 L50 20 L65 30 L65 45 L50 40 L35 45 Z" fill="none" stroke="${svgColor}" stroke-width="3" stroke-linejoin="round" />
            <path d="M50 20 L50 40" fill="none" stroke="${svgColor}" stroke-width="2" opacity="0.5" />
            <text x="50" y="75" font-family="system-ui, sans-serif" font-size="8" font-weight="bold" fill="white" text-anchor="middle" letter-spacing="1">${brand.toUpperCase()}</text>
            <text x="50" y="85" font-family="system-ui, sans-serif" font-size="6" fill="hsl(var(--muted-foreground))" text-anchor="middle">${item_type.toUpperCase()}</text>
          </svg>
        `;
        const base64Svg = btoa(unescape(encodeURIComponent(svgIcon.trim())));
        base64Preview = `data:image/svg+xml;base64,${base64Svg}`;
      }

      setSaving(true);
      setIngestPhase("saving");

      const isSvg =
        base64Preview && base64Preview.startsWith("data:image/svg+xml");
      const hasImage = !!(base64Preview && !isSvg);

      const receiptLockedFields = [
        name ? "title" : null,
        brand ? "brand" : null,
        size ? "size" : null,
        priceCents || priceCents === 0 ? "price_cents" : null,
        priceCents || priceCents === 0 ? "purchase_price_cents" : null,
        category ? "category" : null,
        colors && colors.length ? "colors" : null,
        colors && colors.length ? "color" : null,
        gender ? "gender" : null,
        "state",
      ].filter(Boolean);

      const payload = {
        title: name || t("addItem.unnamedGarment", { defaultValue: "Unnamed Garment" }),
        category: category || "Top",
        item_type: !hasImage && item_type ? item_type : undefined,
        brand: brand || "Generic",
        size: size || "",
        price_cents: priceCents || 0,
        purchase_price_cents: priceCents || 0,
        color: colors?.[0]?.name || undefined,
        colors: colors,
        gender: gender,
        state: "new",
        purchase_date: new Date().toISOString().split("T")[0],
        image_base64: hasImage ? base64Preview.split(",")[1] : undefined,
        image_mime: hasImage
          ? base64Preview.split(";")[0].split(":")[1] || "image/jpeg"
          : undefined,
        from_receipt: true,
        receipt_locked_fields: receiptLockedFields,
        language: activeLang,
      };

      let created;
      try {
        created = await api.createItem(payload);
        if (created?.item) {
          closetStore.upsert(created.item);
        }
      } catch (saveErr) {
        toast.dismiss(loadingId);
        toast.error(
          saveErr?.response?.data?.detail ||
          t("addItem.import.saveFailed", {
            defaultValue: "Failed to save item to closet.",
          }),
        );
        return;
      }

      toast.dismiss(loadingId);
      toast.success(
        t("addItem.import.success", {
          defaultValue: "Successfully extracted and saved item!",
        }),
      );

      setIngestPhase("syncing");
      await closetStore.prewarm({ force: true });

      setReceiptText("");
      setImportFile(null);
      setImportUrl("");

      nav("/closet");
    } catch (err) {
      toast.dismiss(loadingId);
      toast.error(
        err?.response?.data?.detail ||
        err?.message ||
        t("addItem.import.error", {
          defaultValue:
            "Could not parse receipt. Please verify formatting and try again.",
        }),
      );
    } finally {
      setIsExtracting(false);
      setSaving(false);
      setIngestPhase("idle");
    }
  };

  const handleItemImageChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeItemForImage) return;

    try {
      const b64 = await fileToBase64(file);
      setExtractedItems((prev) =>
        prev.map((item) => {
          if (item.id === activeItemForImage) {
            return {
              ...item,
              base64Image: `data:${file.type || "image/jpeg"};base64,${b64}`,
            };
          }
          return item;
        }),
      );
      toast.success(
        t("addItem.import.imageAttached", { defaultValue: "Photo attached." }),
      );
    } catch (err) {
      console.error(err);
      toast.error(
        t("addItem.failedToLoadImage", {
          defaultValue: "Failed to load image.",
        }),
      );
    } finally {
      setActiveItemForImage(null);
      e.target.value = "";
    }
  };

  const triggerFileForExtractedItem = (itemId) => {
    setActiveItemForImage(itemId);
    itemImageInputRef.current?.click();
  };

  const openSelectClosetItemModal = (itemId) => {
    setLinkingItemId(itemId);
    setClosetSearch("");
    setClosetModalOpen(true);
  };

  const handleLinkItem = (closetItem) => {
    setExtractedItems((prev) =>
      prev.map((item) => {
        if (item.id === linkingItemId) {
          return {
            ...item,
            closetItem,
            base64Image:
              item.base64Image ||
              resolveMediaUrl(bestImageUrl(closetItem)) ||
              closetItem.clean_image_url ||
              closetItem.thumbnail_data_url ||
              closetItem.original_image_url ||
              null,
          };
        }
        return item;
      }),
    );
    setClosetModalOpen(false);
    setLinkingItemId(null);
  };

  const handleUnlinkItem = (itemId) => {
    setExtractedItems((prev) =>
      prev.map((item) => {
        if (item.id === itemId) {
          return { ...item, closetItem: null };
        }
        return item;
      }),
    );
  };

  const handleToggleItemSelect = (itemId) => {
    setExtractedItems((prev) =>
      prev.map((item) => {
        if (item.id === itemId) {
          return { ...item, selected: !item.selected };
        }
        return item;
      }),
    );
  };

  const handleEditItemField = (itemId, field, value) => {
    setExtractedItems((prev) =>
      prev.map((item) => {
        if (item.id === itemId) {
          return { ...item, [field]: value };
        }
        return item;
      }),
    );
  };

  const handleSaveExtractedItems = async () => {
    const itemsToSave = extractedItems.filter((item) => item.selected);
    if (!itemsToSave.length) {
      toast.error(
        t("addItem.import.noSelectedItems", {
          defaultValue: "Please select at least one item to save.",
        }),
      );
      return;
    }

    setSaving(true);
    setIngestPhase("saving");
    setIngestProgress({ done: 0, total: itemsToSave.length });

    try {
      for (const item of itemsToSave) {
        if (item.closetItem) {
          const patchBody = {
            brand: item.brand || item.closetItem.brand,
            size: item.size || item.closetItem.size,
            price_cents: item.price_cents || 0,
            purchase_price_cents: item.price_cents || 0,
            purchase_date: new Date().toISOString().split("T")[0],
          };
          const updated = await api.updateItem(item.closetItem.id, patchBody);
          // Upsert the patched item into the store immediately so the
          // Closet grid shows the fresh price/brand without a round-trip.
          if (updated?.item) closetStore.upsert(updated.item);
        } else {
          const isSvg =
            item.base64Image &&
            item.base64Image.startsWith("data:image/svg+xml");
          const hasImage = !!(item.base64Image && !isSvg);

          const receiptLockedFields = [
            item.name ? "title" : null,
            item.brand ? "brand" : null,
            item.size ? "size" : null,
            item.price_cents || item.price_cents === 0 ? "price_cents" : null,
            item.price_cents || item.price_cents === 0
              ? "purchase_price_cents"
              : null,
            item.category ? "category" : null,
            item.colors && item.colors.length ? "colors" : null,
            item.colors && item.colors.length ? "color" : null,
          ].filter(Boolean);

          const payload = {
            title: item.name || t("addItem.unnamedGarment", { defaultValue: "Unnamed Garment" }),
            category: item.category || "Top",
            brand: item.brand || "Generic",
            size: item.size || "",
            price_cents: item.price_cents || 0,
            purchase_price_cents: item.price_cents || 0,
            color: item.colors?.[0]?.name || undefined,
            colors:
              item.colors && item.colors.length
                ? item.colors.map((c) =>
                  typeof c === "string" ? { name: c, pct: null } : c,
                )
                : [],
            purchase_date: new Date().toISOString().split("T")[0],
            image_base64: hasImage ? item.base64Image.split(",")[1] : undefined,
            image_mime: hasImage
              ? item.base64Image.split(";")[0].split(":")[1] || "image/jpeg"
              : undefined,
            from_receipt: true,
            receipt_locked_fields: receiptLockedFields,
            language: activeLang,
          };
          const created = await api.createItem(payload);
          // Optimistic upsert: push the new item into the store right
          // away so it's visible when we navigate to /closet.
          if (created?.item) closetStore.upsert(created.item);
        }
        // Advance the progress ring after each item saves.
        setIngestProgress((prev) => ({ ...prev, done: prev.done + 1 }));
      }

      // Phase 2: force-refresh the store so the Closet grid shows the
      // real server state (includes clean_image_status, thumbnails, etc.)
      setIngestPhase("syncing");
      await closetStore.prewarm({ force: true });

      // All done — navigate with a clean slate.
      setExtractedItems([]);
      setReceiptText("");
      setImportFile(null);
      setImportUrl("");
      nav("/closet");
    } catch (err) {
      toast.error(
        err?.response?.data?.detail ||
        t("addItem.import.saveFailed", { defaultValue: "Ingestion failed" }),
      );
    } finally {
      setSaving(false);
      setIngestPhase(null);
      setIngestProgress({ done: 0, total: 0 });
    }
  };

  const handleFiles = async (fileList) => {
    if (pipelineMode === "mass" && !canAccessMassUpload) {
      setMassClusterModal({
        previewUrl: null,
        filename: null,
      });
      return;
    }
    if (isFree && (closetItems?.length || 0) >= maxClosetSlots) {
      toast.error(
        t("common.upgradeToUse", {
          feature: t("common.features.moreClosetSlots"),
          defaultValue: "Upgrade your plan to use more closet slots",
        }),
      );
      return;
    }
    const rawList = Array.from(fileList || []);
    const files = rawList.filter((f) => {
      const type = f.type || "";
      const name = f.name || "";
      return (
        !type ||
        type.startsWith("image/") ||
        /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i.test(name)
      );
    });
    if (!files.length) return;
    console.info(`[AddItem] handleFiles: received ${files.length} valid images`);
    try {
      api.recordFunnelEvent?.("upload_started", { count: files.length, isFree });
    } catch (_) {}

    // BG_THRESHOLD: above this we skip the per-card editor and run
    // the auto-save batch path. Anything above 5 (6+ photos) is a batch
    // wardrobe upload.
    const BG_THRESHOLD = 5;
    const isBatch = files.length > BG_THRESHOLD;

    if (isBatch) {
      setBgBatch({
        total: files.length,
        processed: 0,
        saved: 0,
        failed: 0,
        fallbackSaves: 0,
        skippedDuplicates: 0,
        pendingDuplicates: 0,
        analyzeFailed: 0,
        preparing: true,
      });
    }

    // ----------------------------------------------------------------
    // Phase Z3 — pre-flight duplicate detection (client-side).
    // ----------------------------------------------------------------
    const fingerprints = [];
    for (let i = 0; i < files.length; i++) {
      const rawF = files[i];
      try {
        const b64 = await fileToBase64(rawF);
        if (!b64) {
          if (isBatch) {
            setBgBatch((b) => (b ? { ...b, processed: i + 1 } : null));
          }
          continue;
        }

        // Convert base64 to Blob synchronously to bypass CSP connection blocks on data URLs
        let blob;
        try {
          const byteCharacters = atob(b64);
          const byteArrays = [];
          const sliceSize = 512;
          for (
            let offset = 0;
            offset < byteCharacters.length;
            offset += sliceSize
          ) {
            const slice = byteCharacters.slice(offset, offset + sliceSize);
            const byteNumbers = new Array(slice.length);
            for (let j = 0; j < slice.length; j++) {
              byteNumbers[j] = slice.charCodeAt(j);
            }
            const byteArray = new Uint8Array(byteNumbers);
            byteArrays.push(byteArray);
          }
          blob = new Blob(byteArrays, { type: "image/jpeg" });
        } catch (_) {
          blob = rawF;
        }

        // Use a safe File constructor wrapper that falls back to Blob to avoid TypeError on certain WebView/mobile browsers
        let f;
        try {
          f = new File([blob], rawF.name || "image.jpg", {
            type: "image/jpeg",
          });
        } catch (_) {
          f = blob;
          try {
            Object.defineProperty(f, "name", {
              value: rawF.name || "image.jpg",
              writable: false,
              configurable: true,
            });
          } catch (_) {
            f.name = rawF.name || "image.jpg";
          }
        }

        const sha256 = await sha256File(f);
        const phash = await aHashFile(f);
        const color_sig = await colorSignatureFile(f);

        fingerprints.push({
          file: f,
          originalFile: rawF,
          sha256,
          phash,
          color_sig,
          filename: rawF.name || null,
          size_bytes: blob.size || rawF.size || 0,
          _b64: b64,
        });
      } catch (err) {
        console.error(
          "[handleFiles] Error processing image file:",
          rawF.name,
          err,
        );
      }
      if (isBatch) {
        setBgBatch((b) => (b ? { ...b, processed: i + 1 } : null));
      }
    }

    if (!fingerprints.length) {
      if (isBatch) setBgBatch(null);
      try {
        api.recordFunnelEvent?.("upload_failed_validation", { count: files.length, isFree });
      } catch (_) {}
      toast.error(
        t("addItem.uploadFailed", {
          defaultValue: "Failed to process image. Please try again.",
        }),
      );
      return;
    }

    let matches = [];
    try {
      const fpForLookup = fingerprints
        .filter((fp) => fp.sha256 || fp.phash)
        .map((fp) => ({
          sha256: fp.sha256 || null,
          phash: fp.phash || null,
          color_sig: fp.color_sig || null,
          filename: fp.filename,
          size_bytes: fp.size_bytes,
        }));
      if (fpForLookup.length) {
        const closetItems = closetStore.getSnapshot().items || [];
        const res = findDuplicatesInCloset(fpForLookup, closetItems);
        matches = Array.isArray(res?.matches) ? res.matches : [];
      }
    } catch (err) {
      matches = [];
    }

    // No duplicates → straight through.
    if (!matches.length) {
      if (isBatch) return handleBatchBackground(fingerprints, 0);
      return continueInteractive(fingerprints, /* duplicateAcks */ {});
    }

    // BATCH path (>5 photos): in bulk upload, only filter out EXACT file re-uploads
    // (same SHA-256 byte digest) so different items with similar silhouettes are never dropped.
    if (isBatch) {
      const dupShas = new Set();
      matches.forEach((m) => {
        if (m.existing?.id && !m.existing.id.startsWith("batch-") && m.sha256) {
          dupShas.add(m.sha256);
        }
      });

      const seenShas = new Set();
      const survivors = [];
      for (const fp of fingerprints) {
        const isClosetDup = fp.sha256 && dupShas.has(fp.sha256);
        if (isClosetDup) continue;

        const isBatchDup = fp.sha256 && seenShas.has(fp.sha256);
        if (isBatchDup) continue;

        if (fp.sha256) seenShas.add(fp.sha256);
        survivors.push(fp);
      }

      const skipped = fingerprints.length - survivors.length;
      if (skipped > 0) {
        try {
          api.recordFunnelEvent?.("upload_duplicate_skipped", { count: skipped, allSkipped: !survivors.length, isFree });
        } catch (_) {}
      }
      if (!survivors.length) {
        setBgBatch(null);
        toast.message(
          t("addItem.preflight.allDuplicatesSkippedBatch", {
            count: skipped,
            defaultValue: `Skipped ${skipped} photos already in your closet — nothing new to upload.`,
          }),
        );
        return;
      }
      return handleBatchBackground(survivors, skipped);
    }

    // INTERACTIVE path (≤5 photos): open the scrollable confirm
    // dialog. We need previewUrls *now* (data: URLs computed from the
    // already-read base64) so the dialog can show side-by-side
    // thumbnails without a network round-trip.
    //
    // Each match gets a stable composite key (sha256 || phash) so
    // the dialog's per-row decision map can survive matches that
    // only carry one fingerprint or the other (sha256-only for
    // post-Z2 items, phash-only for legacy items).
    const matchesEnriched = matches.map((m) => {
      const fp = fingerprints.find(
        (x) =>
          (m.sha256 && x.sha256 === m.sha256) ||
          (m.phash && x.phash === m.phash),
      );
      const file = fp?.file;
      const previewUrl = fp?._b64
        ? `data:${file?.type || "image/jpeg"};base64,${fp._b64}`
        : null;
      const matchKey = m.sha256 || m.phash || `${m.filename}-${m.size_bytes}`;
      return { ...m, previewUrl, matchKey };
    });

    setPreflight({
      matches: matchesEnriched,
      onResolve: (decisions) => {
        // Free the temporary object URLs we created for the dialog.
        matchesEnriched.forEach((m) => {
          if (m.previewUrl?.startsWith("blob:")) {
            URL.revokeObjectURL(m.previewUrl);
          }
        });
        setPreflight(null);

        // ``decisions`` is { matchKey: 'add' | 'skip' }.
        // Map back onto fingerprints by either sha256 or phash.
        const decisionFor = (fp) => {
          for (const m of matchesEnriched) {
            const matched =
              (m.sha256 && fp.sha256 === m.sha256) ||
              (m.phash && fp.phash === m.phash);
            if (matched) return decisions[m.matchKey];
          }
          return undefined;
        };

        const survivors = fingerprints.filter((fp) => {
          const choice = decisionFor(fp);
          if (choice === undefined) return true; // wasn't a duplicate
          return choice === "add";
        });
        if (!survivors.length) {
          toast.message(
            t("addItem.preflight.allSkipped", {
              defaultValue:
                "All selected photos were duplicates and were skipped.",
            }),
          );
          return;
        }
        // Per-photo "this one is a known duplicate" map so cards can
        // carry it through to /closet POST and the closet UI can
        // paint the red ⭐. Indexed by both sha256 and phash for
        // robust lookup.
        const acks = { sha: new Set(), ph: new Set() };
        matchesEnriched.forEach((m) => {
          if (decisions[m.matchKey] === "add") {
            if (m.sha256) acks.sha.add(m.sha256);
            if (m.phash) acks.ph.add(m.phash);
          }
        });
        continueInteractive(survivors, acks);
      },
    });
  };

  // Support pasting images directly from clipboard anywhere on the page (Ctrl+V)
  useEffect(() => {
    const handlePaste = (e) => {
      const activeTag = document.activeElement?.tagName;
      if (
        activeTag === "INPUT" ||
        activeTag === "TEXTAREA" ||
        document.activeElement?.isContentEditable
      ) {
        return;
      }

      const items = e.clipboardData?.items;
      if (!items || !items.length) return;

      const pastedFiles = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === "file" && item.type?.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) pastedFiles.push(file);
        }
      }

      if (pastedFiles.length > 0) {
        e.preventDefault();
        toast.success(
          t("addItem.clipboardPasted", {
            defaultValue: "Image pasted from clipboard!",
          }),
        );
        handleFiles(pastedFiles);
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [handleFiles, t]);

  // Carved out of handleFiles so the pre-flight dialog can call it
  // after the user resolves the duplicates list. ``fingerprints`` is
  // the post-filter array of {file, sha256, phash, filename, size_bytes};
  // ``duplicateAcks`` is {sha:Set, ph:Set} of fingerprints the user
  // explicitly approved as duplicates.
  const continueInteractive = async (fingerprints, duplicateAcks) => {
    // Normalise the empty-call case from the no-duplicates path.
    const acks =
      duplicateAcks && (duplicateAcks.sha || duplicateAcks.ph)
        ? duplicateAcks
        : { sha: new Set(), ph: new Set() };
    const drafts = [];
    for (const fp of fingerprints) {
      const file = fp.file;
      const b64 = fp._b64 || (await fileToBase64(file));
      const isDup =
        (fp.sha256 && acks.sha.has(fp.sha256)) ||
        (fp.phash && acks.ph.has(fp.phash));
      drafts.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        mime: file.type || "image/jpeg",
        previewUrl: b64
          ? `data:${file.type || "image/jpeg"};base64,${b64}`
          : null,
        base64: b64,
        status: "scanning", // scanning | ready | error | saving | saved
        progress: 4,
        fields: blankFields(),
        error: null,
        label: null,
        // Phase Z2 — fingerprint passthrough. Stored on the card so
        // buildCreatePayload can hand them to /closet POST and the
        // backend can persist them on the ClosetItem document.
        sourceSha256: fp.sha256 || null,
        sourcePhash: fp.phash || null,
        sourceColorSig: fp.color_sig || null,
        sourceFilename: fp.filename || null,
        sourceSizeBytes: fp.size_bytes || null,
        isDuplicate: !!isDup,
        pipelineMode,
      });
    }
    console.info(
      `[AddItem] continueInteractive: created ${drafts.length} drafts for analysis (mode=${pipelineMode})`,
    );
    setCards((prev) => [...prev, ...drafts]);
    analyzeCards(drafts);
  };

  // ------------------------------------------------------------------
  // Background batch upload (>5 photos): analyze + auto-save each one
  // with whatever the analyzer returns. We process **strictly
  // sequentially** because the analyze pipeline (SegFormer + rembg +
  // Gemini) is RAM-heavy: running multiple in parallel on a small
  // production VPS reliably OOMs the second/third call. With one at a
  // time, items 2..N actually get analysed instead of silently
  // falling through to the "save raw image" branch.
  // ------------------------------------------------------------------
  async function handleBatchBackground(fingerprints, skippedDuplicates = 0) {
    console.log(
      `[handleBatchBackground] Starting: ${fingerprints.length} fingerprints, ${skippedDuplicates} skipped dups`,
    );
    setBgBatch({
      total: fingerprints.length,
      processed: 0,
      saved: 0,
      failed: 0,
      fallbackSaves: 0,
      skippedDuplicates,
      pendingDuplicates: 0,
      analyzeFailed: 0,
      preparing: false,
    });

    const requestLang = (i18n.language || "").split("-")[0] || "en";
    let savedTotal = 0;
    let failedTotal = 0;
    let pendingDuplicatesTotal = 0;
    let lastErrorMsg = null;

    const validPhotos = [];
    for (let i = 0; i < fingerprints.length; i++) {
      const fp = fingerprints[i];
      let b64 = "";
      try {
        if (fp._b64) {
          b64 = fp._b64;
        } else if (fp.imgUrl) {
          b64 = fp.imgUrl;
        } else if (fp.file) {
          b64 = await fileToBase64(fp.file);
        }
      } catch (readErr) {
        console.warn(`[handleBatchBackground] Error reading photo ${i}:`, readErr);
      }

      if (!b64) {
        failedTotal += 1;
        setBgBatch((b) => (b ? { ...b, failed: failedTotal } : null));
        continue;
      }

      validPhotos.push({
        origIndex: i,
        fp,
        b64,
        sourceMeta: {
          sourceSha256: fp.sha256 || null,
          sourcePhash: fp.phash || null,
          sourceColorSig: fp.color_sig || null,
          sourceFilename: fp.file?.name || fp.filename || null,
          sourceSizeBytes:
            typeof fp.file?.size === "number"
              ? fp.file.size
              : typeof fp.size_bytes === "number"
                ? fp.size_bytes
                : null,
        },
      });
    }

    if (validPhotos.length > 0) {
      const images_base64 = validPhotos.map((p) => p.b64);
      let batchDetectMetas = [];
      const savePromises = [];
      const savedPhotoIndices = new Set();

      const handleDetect = (frame) => {
        batchDetectMetas = frame.items_meta || [];
      };

      const handleItem = (frame) => {
        const p = (async () => {
          const meta = batchDetectMetas[frame.index] || batchDetectMetas[0] || {};
          const analysis = frame.analysis || {};
          const photoIdx = frame.image_index != null ? frame.image_index : 0;
          const photoObj = validPhotos[photoIdx] || validPhotos[0];
          const b64 = photoObj?.b64 || "";
          const rec = frame.reconstruction;
          const recValidated = !!(rec && rec.validated && rec.image_b64);
          const cropB64 = frame.crop_base64 || meta.crop_base64 || b64;
          const mime = frame.crop_mime || meta.crop_mime || photoObj?.fp?.file?.type || "image/jpeg";

          const cardLike = {
            base64: b64,
            cropBase64: cropB64 || undefined,
            mime,
            file: null,
            fields: hydrate(analysis, user, t, i18n),
            useReconstructed: recValidated,
            reconstructedB64: recValidated ? rec.image_b64 : null,
            reconstructionMeta: recValidated
              ? {
                  reasons: rec.reasons || [],
                  prompt: rec.prompt,
                  model: rec.model,
                  mime_type: rec.mime_type || "image/png",
                }
              : null,
            deferMatte: !!(frame.defer_matte ?? meta.defer_matte),
            ...(photoObj?.sourceMeta || {}),
          };

          if (frame.potential_duplicate && !frame.saved) {
            const dupCard = {
              id: `bgdup-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              file: null,
              mime,
              previewUrl: `data:${mime};base64,${cropB64}`,
              base64: cropB64,
              originalCropUrl: `data:${mime};base64,${cropB64}`,
              status: "ready",
              progress: 100,
              fields: cardLike.fields,
              potentialDuplicate: frame.potential_duplicate,
              pendingBatchSave: true,
            };
            setCards((prev) => [...prev, dupCard]);
            pendingDuplicatesTotal += 1;
            savedPhotoIndices.add(photoIdx);
            setBgBatch((b) =>
              b ? { ...b, pendingDuplicates: pendingDuplicatesTotal, processed: savedPhotoIndices.size } : null,
            );
            return;
          }

          // When auto_save=true succeeded on the backend, avoid a duplicate
          // POST /closet and simply hydrate the local closet store.
          if (frame.saved && (frame.item_doc || frame.item_id)) {
            const docToStore = frame.item_doc || {
              id: frame.item_id,
              ...(cardLike.fields || {}),
              clean_image_url: frame.clean_image_url || undefined,
              original_image_url: frame.original_image_url || undefined,
              thumbnail_data_url: frame.thumbnail_data_url || undefined,
            };
            try {
              closetStore.upsert(docToStore);
            } catch {
              /* ignore */
            }
            savedTotal += 1;
            savedPhotoIndices.add(photoIdx);
            setBgBatch((b) => (b ? { ...b, saved: savedTotal, processed: savedPhotoIndices.size } : null));
            return;
          }

          try {
            const created = await api.createItem(
              buildCreatePayload(cardLike, isSuitcase, activeLang),
            );
            if (created && created.id) {
              try {
                closetStore.upsert(created);
              } catch {
                /* ignore */
              }
              savedTotal += 1;
              savedPhotoIndices.add(photoIdx);
              setBgBatch((b) => (b ? { ...b, saved: savedTotal, processed: savedPhotoIndices.size } : null));
            }
          } catch (createErr) {
            console.error(`[handleBatchBackground] createItem failed for photo ${photoIdx}:`, createErr);
            const detailMsg = resolveAnalyzeErrorMessage(createErr);
            if (detailMsg) lastErrorMsg = detailMsg;
          }
        })();
        savePromises.push(p);
        return p;
      };

      const handleItemSkip = (frame) => {
        console.log(
          `[handleBatchBackground] item_skip: photo=${frame.image_index}, index=${frame.index}, reason=${frame.reason}`,
        );
      };

      if (
        isFree &&
        typeof onpremCreditsBalance === "number" &&
        onpremCreditsBalance < validPhotos.length
      ) {
        handleQuotaExceeded({
          creditBalance: onpremCreditsBalance,
          requiredCount: validPhotos.length,
          pendingCards: [],
        });
        setBgBatch(null);
        return;
      }

      try {
        await api.analyzeItemImage(
          {
            images_base64,
            language: requestLang,
            mode: pipelineMode,
            multi: pipelineMode !== "single",
            auto_save: true,
            in_suitcase: !!isSuitcase,
            source_metas: validPhotos.map((p) => ({
              source_sha256: p.sourceMeta.sourceSha256 || null,
              source_phash: p.sourceMeta.sourcePhash || null,
              source_color_sig: p.sourceMeta.sourceColorSig || null,
              source_filename: p.sourceMeta.sourceFilename || null,
              source_size_bytes: p.sourceMeta.sourceSizeBytes ?? null,
            })),
          },
          {
            onDetect: handleDetect,
            onItem: handleItem,
            onItemSkip: handleItemSkip,
            onMassRestricted: (frame) => {
              const imgIdx = frame.image_index ?? 0;
              savedPhotoIndices.add(imgIdx);
              const photoObj = validPhotos[imgIdx] || validPhotos[0];
              setMassClusterModal({
                previewUrl: photoObj?.b64 ? `data:image/jpeg;base64,${photoObj.b64}` : null,
                filename: photoObj?.sourceMeta?.sourceFilename || null,
                message: frame.message || null,
              });
            },
          },
        );
      } catch (err) {
        console.warn(`[handleBatchBackground] analyzeItemImage failed:`, err);
        const errDetail = err?.response?.data?.detail;
        const isInsufficient =
          err?.response?.status === 402 ||
          errDetail?.code === "insufficient_credits" ||
          errDetail?.code === "credits_exhausted" ||
          (typeof errDetail === "string" && (
            errDetail.toLowerCase().includes("insufficient credits") ||
            errDetail.toLowerCase().includes("quota limit reached")
          )) ||
          (typeof errDetail?.message === "string" && (
            errDetail.message.toLowerCase().includes("insufficient credits") ||
            errDetail.message.toLowerCase().includes("quota limit reached")
          ));

        if (isInsufficient) {
          setBgBatch(null);
          const balance =
            typeof errDetail?.credit_balance === "number"
              ? errDetail.credit_balance
              : typeof onpremCreditsBalance === "number"
              ? onpremCreditsBalance
              : 0;
          handleQuotaExceeded({
            creditBalance: balance,
            requiredCount: validPhotos.length,
            pendingCards: [],
          });
          return;
        }

        if (err?.streamStarted) {
          await Promise.all(savePromises);
          try {
            await closetStore.prewarm({ force: true });
          } catch (_) {
            /* ignore */
          }
          toast.message(
            t("addItem.bgUpload.processingBody", {
              defaultValue:
                "You can leave this page — we’ll keep going in the background. Edit any misfits in your closet when we’re done.",
            }),
          );
          setBgBatch(null);
          return;
        }

        const detailMsg = resolveAnalyzeErrorMessage(err);
        if (detailMsg) lastErrorMsg = detailMsg;
      }

      await Promise.all(savePromises);

      for (let pi = 0; pi < validPhotos.length; pi++) {
        if (!savedPhotoIndices.has(pi)) {
          failedTotal += 1;
        }
      }
      setBgBatch((b) => (b ? { ...b, failed: failedTotal, processed: fingerprints.length } : null));
    }

    try {
      await closetStore.prewarm({ force: true });
    } catch (_) {
      /* ignore */
    }

    console.log(
      `[handleBatchBackground] ALL DONE: saved=${savedTotal}, failed=${failedTotal}, pendingDuplicates=${pendingDuplicatesTotal}, skippedDups=${skippedDuplicates}`,
    );

    const dupTrailer = skippedDuplicates
      ? " " +
      t("addItem.bgUpload.skippedDupSuffix", {
        count: skippedDuplicates,
        defaultValue: "(skipped {{count}} already in closet)",
      })
      : "";

    if (lastErrorMsg && failedTotal > 0 && savedTotal === 0 && !pendingDuplicatesTotal) {
      toast.error(lastErrorMsg);
    } else if (pendingDuplicatesTotal) {
      toast.message(
        t("addItem.bgUpload.duplicatesPending", {
          saved: savedTotal,
          pending: pendingDuplicatesTotal,
          defaultValue:
            "Saved {{saved}} new items · {{pending}} look like duplicates — review them below.",
        }) + dupTrailer,
      );
    } else if (savedTotal && !failedTotal) {
      toast.success(
        t("addItem.bgUpload.done", {
          count: savedTotal,
          defaultValue:
            "Saved {{count}} items. Edit any misfits in your closet.",
        }) + dupTrailer,
      );
    } else if (savedTotal && failedTotal) {
      toast.message(
        t("addItem.bgUpload.partial", {
          saved: savedTotal,
          failed: failedTotal,
          defaultValue: "Saved {{saved}} · {{failed}} failed",
        }) + dupTrailer,
      );
    } else if (!savedTotal && !pendingDuplicatesTotal && !skippedDuplicates) {
      toast.error(
        lastErrorMsg ||
        t("addItem.bgUpload.failed", {
          defaultValue: "Could not save any items. Please try again.",
        }),
      );
    }

    setTimeout(() => {
      if (savedTotal && !pendingDuplicatesTotal) {
        nav(isSuitcase ? "/suitcase" : "/closet");
      }
      setBgBatch(null);
    }, 1500);
  }

  const analyzeCards = async (cardsList) => {
    const cardsToProcess = cardsList.filter((card) => {
      if (analyzeInFlight.current.has(card.id)) {
        console.warn(
          `[analyzeCards] skipped duplicate analyze for card ${card.id} — already in flight`,
        );
        return false;
      }
      analyzeInFlight.current.add(card.id);
      workStore.registerAnalyze(
        card.id,
        card.sourceFilename || card.file?.name || null,
      );
      return true;
    });

    if (cardsToProcess.length === 0) return;

    if (
      isFree &&
      typeof onpremCreditsBalance === "number" &&
      onpremCreditsBalance < cardsToProcess.length
    ) {
      handleQuotaExceeded({
        creditBalance: onpremCreditsBalance,
        requiredCount: cardsToProcess.length,
        pendingCards: cardsToProcess,
      });
      return;
    }

    const startedAt = Date.now();
    const tick = setInterval(() => {
      setCards((prev) => {
        const hasScanning = prev.some(
          (c) =>
            c.status === "scanning" &&
            cardsToProcess.some(
              (cp) => c.id === cp.id || c.id.startsWith(`${cp.id}-`),
            ),
        );
        if (!hasScanning) {
          clearInterval(tick);
          return prev;
        }
        const elapsed = (Date.now() - startedAt) / 1000;
        const target = Math.min(92, 4 + elapsed * 5);
        return prev.map((c) =>
          c.status === "scanning" &&
          cardsToProcess.some(
            (cp) => c.id === cp.id || c.id.startsWith(`${cp.id}-`),
          )
            ? { ...c, progress: target }
            : c,
        );
      });
    }, 1000);

    let perCardIds = {};
    let readyCountByOrigCard = {};
    cardsToProcess.forEach((c) => {
      perCardIds[c.id] = [];
      readyCountByOrigCard[c.id] = 0;
    });
    let flatSlotIds = [];
    const massRestrictedIndices = new Set();

    try {
      const requestLang = (i18n.language || "").split("-")[0] || "en";

      const buildBaseCard = (meta, cardId, originalCard, isMultiSplit = false) => ({
        id: cardId,
        file: null,
        mime: meta.crop_mime || "image/jpeg",
        cropMime: meta.crop_mime || "image/jpeg",
        previewUrl: meta.crop_base64
          ? `data:${meta.crop_mime || "image/jpeg"};base64,${meta.crop_base64}`
          : originalCard.previewUrl,
        base64: meta.crop_base64 || originalCard.base64,
        cropBase64: meta.crop_base64 || undefined,
        originalCropUrl: meta.crop_base64
          ? `data:${meta.crop_mime || "image/jpeg"};base64,${meta.crop_base64}`
          : null,
        reconstructedUrl: null,
        reconstructedB64: null,
        reconstructionMeta: null,
        useReconstructed: false,
        status: "scanning",
        progress: 60,
        fields: hydrate({}, user),
        error: null,
        label: meta.label || null,
        potentialDuplicate: null,
        fromOnePass: false,
        reconstructionAdvised: false,
        deferMatte: !!meta.defer_matte,
        _streamSlot: meta._slot,
        sourceSha256: isMultiSplit ? null : (originalCard.sourceSha256 || null),
        sourcePhash: isMultiSplit ? null : (originalCard.sourcePhash || null),
        sourceColorSig: isMultiSplit ? null : (originalCard.sourceColorSig || null),
        sourceFilename: originalCard.sourceFilename || null,
        sourceSizeBytes: originalCard.sourceSizeBytes || null,
        isDuplicate: isMultiSplit ? false : !!originalCard.isDuplicate,
        pipelineMode: meta.pipeline_mode || originalCard.pipelineMode || pipelineMode,
      });

      const handleDetect = (frame) => {
        const metas = (frame.items_meta || []).map((m, i) => ({
          ...m,
          _slot: i,
        }));
        if (metas.length === 0) return;

        const counts = {};
        metas.forEach((m) => {
          const imgIdx = m.image_index ?? 0;
          counts[imgIdx] = (counts[imgIdx] || 0) + 1;
        });

        const newCards = [];
        metas.forEach((m) => {
          const imgIdx = m.image_index ?? 0;
          const origCard = cardsToProcess[imgIdx];
          if (!origCard) {
            flatSlotIds.push(null);
            return;
          }
          const detectedMode = m.pipeline_mode || origCard.pipelineMode || pipelineMode;
          const isMultiSplit =
            (counts[imgIdx] || 0) > 1 ||
            detectedMode === "mass" ||
            detectedMode === "multi";
          const newId = `${origCard.id}-${perCardIds[origCard.id].length}`;
          perCardIds[origCard.id].push(newId);
          flatSlotIds.push({ id: newId, origCard });
          newCards.push(buildBaseCard(m, newId, origCard, isMultiSplit));
        });

        const fallbackCards = [];
        cardsToProcess.forEach((origCard, idx) => {
          if (massRestrictedIndices.has(idx)) {
            workStore.completeAnalyze(origCard.id);
            return;
          }
          const count = counts[idx] || 0;
          if (count > 0) {
            workStore.updateAnalyze(origCard.id, { items: 0, total: count });
          } else {
            // No items detected for this card. Retain it in state with fallback fields
            // so the photo and card never disappear from the screen!
            fallbackCards.push({
              ...origCard,
              status: "ready",
              progress: 100,
              label: origCard.label || "Garment",
              fields: origCard.fields || hydrate({}, user),
            });
            workStore.completeAnalyze(origCard.id);
          }
        });

        setCards((prev) => {
          const idsToRemove = new Set(cardsToProcess.map((c) => c.id));
          const filtered = prev.filter((c) => !idsToRemove.has(c.id));
          return [...filtered, ...newCards, ...fallbackCards];
        });

        cardsToProcess.forEach((c) => {
          if (c.previewUrl?.startsWith("blob:"))
            URL.revokeObjectURL(c.previewUrl);
        });
      };

      const handleItem = (frame) => {
        const slot = flatSlotIds[frame.index];
        if (!slot) return;
        const { id: slotId, origCard } = slot;
        if (origCard) {
          readyCountByOrigCard[origCard.id] = (readyCountByOrigCard[origCard.id] || 0) + 1;
        }

        if (!canAccessMassUpload && isClusterOrRackItem(frame.analysis)) {
          console.warn("[AddItem] handleItem: detected cluster/rack item for free user, blocking slot", slotId);
          if (origCard) {
            workStore.completeAnalyze(origCard.id);
            setCards((prev) =>
              prev.filter(
                (c) => c.id !== slotId && c.id !== origCard.id && !c.id.startsWith(`${origCard.id}-`),
              ),
            );
          } else {
            setCards((prev) => prev.filter((c) => c.id !== slotId));
          }
          setMassClusterModal({
            previewUrl: origCard?.previewUrl || null,
            filename: origCard?.sourceFilename || origCard?.file?.name || null,
            message: t("addItem.pipeline.massClusterFreeBlocked", {
              minCredits: minClusterCredits || 15,
              defaultValue:
                "Multi-item closet photos (hangers, racks, or piles) use 15 photo credits on the Free plan, or come included with Manager and Professional.",
            }),
          });
          return;
        }

        const job = workStore.getSnapshot().analyzeJobs[origCard.id];
        if (job) {
          workStore.updateAnalyze(origCard.id, {
            items: Math.min((job.items || 0) + 1, job.total || job.items + 1),
          });
        }

        const rec = frame.reconstruction;
        const recValidated = !!(rec && rec.validated && rec.image_b64);
        const reconstructedUrl = recValidated
          ? `data:${rec.mime_type || "image/png"};base64,${rec.image_b64}`
          : null;
        if (frame.item_id && frame.item_doc) {
          closetStore.upsert(frame.item_doc);
        }

        setCards((prev) =>
          prev.map((c) =>
            c.id === slotId
              ? {
                ...c,
                status: "ready",
                progress: 100,
                serverItemId: frame.item_id || null,
                saved: !!frame.saved,
                fields: hydrate(frame.analysis || {}, user, t, i18n),
                label:
                  frame.analysis?.sub_category ||
                  frame.analysis?.item_type ||
                  frame.analysis?.category ||
                  frame.label ||
                  c.label,
                potentialDuplicate: frame.potential_duplicate || null,
                fromOnePass: !!frame.one_pass,
                reconstructionAdvised: !!frame.reconstruction_advised,
                deferMatte: !!frame.defer_matte,
                needsReconstruction: !!frame.needs_reconstruction,
                reconstructionReasons: frame.reconstruction_reasons || [],
                imageQualityStatus:
                  frame.analysis?.image_quality_status || null,
                imageQualityReason:
                  frame.analysis?.image_quality_reason || null,
                reconstructionPrompt:
                  frame.analysis?.reconstruction_prompt || null,
                footwearAnatomy:
                  frame.analysis?.footwear_anatomy || null,
                garmentAnatomy:
                  frame.analysis?.garment_anatomy || null,
                reconstructedUrl,
                reconstructedB64: recValidated ? rec.image_b64 : null,
                reconstructionMeta: recValidated
                  ? {
                    reasons: rec.reasons || [],
                    prompt: rec.prompt,
                    model: rec.model,
                    mime_type: rec.mime_type,
                  }
                  : null,
                useReconstructed: recValidated,
                originalCropUrl: frame.original_crop_base64
                  ? `data:image/jpeg;base64,${frame.original_crop_base64}`
                  : c.originalCropUrl,
                cropBase64: frame.crop_base64 || c.cropBase64,
                cropMime: frame.crop_mime || c.cropMime,
                previewUrl: recValidated
                  ? reconstructedUrl
                  : (frame.crop_base64
                    ? `data:${frame.crop_mime || "image/png"};base64,${frame.crop_base64}`
                    : c.previewUrl),
              }
              : c,
          ),
        );
      };

      const handleMatte = (frame) => {
        const slot = flatSlotIds[frame.index];
        if (!slot) return;
        const { id: slotId } = slot;
        const cropB64 = frame.crop_base64;
        const cropMime = frame.crop_mime || "image/png";
        if (!cropB64) return;
        const newPreview = `data:${cropMime};base64,${cropB64}`;
        setCards((prev) =>
          prev.map((c) =>
            c.id === slotId
              ? {
                  ...c,
                  cropBase64: cropB64,
                  cropMime: cropMime,
                  previewUrl: newPreview,
                  originalCropUrl: newPreview,
                }
              : c,
          ),
        );
      };

      const handleItemSkip = (frame) => {
        const slot = flatSlotIds[frame.index];
        if (!slot) return;
        setCards((prev) => prev.filter((c) => c.id !== slot.id));
      };

      const handleField = (frame) => {
        const slot = flatSlotIds[frame.index];
        if (!slot) return;
        const { id: slotId } = slot;
        setCards((prev) =>
          prev.map((c) =>
            c.id === slotId
              ? {
                ...c,
                fields: {
                  ...c.fields,
                  ...frame.fields,
                },
                label:
                  frame.fields.sub_category ||
                  frame.fields.item_type ||
                  c.label ||
                  frame.fields.title ||
                  frame.fields.name,
              }
              : c,
          ),
        );
      };

      const handleProgress = (frame) => {
        const elapsed = frame.elapsed_s || 0;
        setCards((prev) =>
          prev.map((c) =>
            c.status === "scanning" &&
            (!frame.mode || frame.mode !== "mass" || c.pipelineMode === "mass")
              ? {
                  ...c,
                  progress: Math.min(95, Math.round(55 + elapsed * 1.5)),
                  scanElapsedS: elapsed,
                  scanStage: frame.stage || c.scanStage,
                  scanCompleted: frame.completed ?? c.scanCompleted,
                  scanTotal: frame.total ?? c.scanTotal,
                }
              : c,
          ),
        );
      };

      const images_base64 = cardsToProcess.map((c) => c.base64);
      const activeMode = "auto";
      const payload = {
        images_base64,
        language: requestLang,
        mode: activeMode,
        multi: true,
      };

      console.info(
        `[AddItem] analyzeCards: sending ${images_base64.length} images to /closet/analyze (mode=${activeMode})`,
      );

      const handleMassRestricted = (frame) => {
        const imgIdx = frame.image_index ?? 0;
        massRestrictedIndices.add(imgIdx);
        const origCard = cardsToProcess[imgIdx] || cardsToProcess[0];
        if (origCard) {
          workStore.completeAnalyze(origCard.id);
          setCards((prev) =>
            prev.filter(
              (c) => c.id !== origCard.id && !c.id.startsWith(`${origCard.id}-`),
            ),
          );
        }
        setMassClusterModal({
          previewUrl: origCard?.previewUrl || null,
          filename: origCard?.sourceFilename || origCard?.file?.name || null,
          message: frame.message || null,
        });
      };

      const resp = await api.analyzeItemImage(payload, {
        onDetect: handleDetect,
        onMatte: handleMatte,
        onItem: handleItem,
        onItemSkip: handleItemSkip,
        onField: handleField,
        onProgress: handleProgress,
        onMassRestricted: handleMassRestricted,
      });
      clearInterval(tick);

      // If streaming callbacks were bypassed (e.g. axios POST fallback),
      // hydrate any cards still scanning from resp.items so they don't get stuck!
      if (Array.isArray(resp?.items) && resp.items.length > 0) {
        if (!canAccessMassUpload) {
          const clusterItems = resp.items.filter((it) => isClusterOrRackItem(it.analysis));
          if (clusterItems.length > 0) {
            const firstOrig = cardsToProcess[0];
            const clusterCardIds = new Set(
              clusterItems.map((it, idx) => {
                const imgIdx = it.image_index !== undefined ? it.image_index : idx;
                return cardsToProcess[imgIdx]?.id;
              }).filter(Boolean),
            );
            setCards((prev) => prev.filter((c) => !clusterCardIds.has(c.id)));
            setMassClusterModal({
              previewUrl: firstOrig?.previewUrl || null,
              filename: firstOrig?.sourceFilename || firstOrig?.file?.name || null,
              message: t("addItem.pipeline.massClusterFreeBlocked", {
                minCredits: minClusterCredits || 15,
                defaultValue:
                  "Multi-item closet photos (hangers, racks, or piles) use 15 photo credits on the Free plan, or come included with Manager and Professional.",
              }),
            });
          }
        }
        setCards((prev) =>
          prev.map((c) => {
            if (c.status !== "scanning") return c;
            const match = resp.items.find(
              (it, idx) =>
                (it.image_index !== undefined && cardsToProcess[it.image_index]?.id === c.id) ||
                (cardsToProcess[idx]?.id === c.id),
            );
            if (match) {
              const analysis = match.analysis || {};
              if (!canAccessMassUpload && isClusterOrRackItem(analysis)) {
                return null;
              }
              return {
                ...c,
                status: "ready",
                progress: 100,
                serverItemId: match.item_id || null,
                saved: !!match.saved,
                fields: hydrate(analysis, user, t, i18n),
                label:
                  analysis.sub_category ||
                  analysis.item_type ||
                  analysis.category ||
                  c.label,
              };
            }
            return c;
          }).filter(Boolean),
        );
        resp.items.forEach((it, idx) => {
          const orig = it.image_index !== undefined ? cardsToProcess[it.image_index] : cardsToProcess[idx];
          if (orig) readyCountByOrigCard[orig.id] = (readyCountByOrigCard[orig.id] || 0) + 1;
        });
      }

      const skippedOrigCards = cardsToProcess.filter((origCard, idx) => {
        if (massRestrictedIndices.has(idx)) return false;
        const hadSlots = (perCardIds[origCard.id] || []).length > 0;
        const gotReady = (readyCountByOrigCard[origCard.id] || 0) > 0;
        return hadSlots && !gotReady;
      });
      if (skippedOrigCards.length > 0) {
        setCards((prev) => {
          const existingIds = new Set(prev.map((c) => c.id));
          const restored = skippedOrigCards
            .filter((cp) => !existingIds.has(cp.id))
            .map((cp) => ({
              ...cp,
              previewUrl: cp.base64
                ? `data:${cp.mime || "image/jpeg"};base64,${cp.base64}`
                : cp.previewUrl,
              status: "error",
              progress: 0,
              fields: cp.fields || hydrate({}, user, t, i18n),
              error: t("addItem.analyzeFailed", {
                defaultValue: "Analysis failed",
              }),
            }));
          return [...prev, ...restored];
        });
      }

      const finalCount = resp?.count || (resp?.items || []).length;
      if (finalCount === 0) {
        if (massRestrictedIndices.size > 0) {
          return;
        }
        setCards((prev) =>
          prev.map((c) =>
            cardsToProcess.some((cp) => cp.id === c.id)
              ? {
                ...c,
                status: "error",
                progress: 0,
                error: t("addItem.analyzeFailed", {
                  defaultValue: "Analysis failed",
                }),
              }
              : c,
          ),
        );
        toast.error(
          t("addItem.analyzeFailed", { defaultValue: "Analysis failed" }),
        );
        return;
      }

      if (skippedOrigCards.length > 0) {
        toast.error(
          t("addItem.analyzeFailed", { defaultValue: "Analysis failed" }),
        );
      }
      toast.success(
        t("addItem.detected", {
          count: finalCount,
          defaultValue: "Detected {{count}} item(s)",
        }),
      );
    } catch (err) {
      clearInterval(tick);
      const errDetail = err?.response?.data?.detail;

      const isInsufficientCredits =
        err?.response?.status === 402 ||
        errDetail?.code === "insufficient_credits" ||
        errDetail?.code === "credits_exhausted" ||
        (typeof errDetail === "string" && (
          errDetail.toLowerCase().includes("insufficient credits") ||
          errDetail.toLowerCase().includes("quota limit reached")
        )) ||
        (typeof errDetail?.message === "string" && (
          errDetail.message.toLowerCase().includes("insufficient credits") ||
          errDetail.message.toLowerCase().includes("quota limit reached")
        ));

      if (isInsufficientCredits) {
        const balance =
          typeof errDetail?.credit_balance === "number"
            ? errDetail.credit_balance
            : typeof onpremCreditsBalance === "number"
            ? onpremCreditsBalance
            : 0;

        handleQuotaExceeded({
          creditBalance: balance,
          requiredCount: cardsToProcess.length,
          pendingCards: cardsToProcess,
        });
        return;
      }
      if (
        errDetail?.code === "mass_pipeline_tier_restricted" ||
        errDetail?.i18n_key === "addItem.pipeline.massClusterFreeBlocked"
      ) {
        const firstOrig = cardsToProcess[0];
        const removeIds = new Set(cardsToProcess.map((c) => c.id));
        setCards((prev) => prev.filter((c) => !removeIds.has(c.id)));
        setMassClusterModal({
          previewUrl: firstOrig?.previewUrl || null,
          filename: firstOrig?.sourceFilename || firstOrig?.file?.name || null,
          message: errDetail?.message || null,
        });
        return;
      }
      const msg = resolveAnalyzeErrorMessage(err);

      const erroredIds = new Set();
      cardsToProcess.forEach((origCard) => {
        const children = perCardIds[origCard.id] || [];
        if (children.length > 0) {
          children.forEach((cid) => erroredIds.add(cid));
        } else {
          erroredIds.add(origCard.id);
        }
      });

      setCards((prev) =>
        prev.map((c) =>
          erroredIds.has(c.id)
            ? { ...c, status: "error", progress: 0, error: msg }
            : c,
        ),
      );
      toast.error(msg);
    } finally {
      clearInterval(tick);
      cardsToProcess.forEach((origCard) => {
        analyzeInFlight.current.delete(origCard.id);
        workStore.completeAnalyze(origCard.id);
      });
    }
  };

  const analyzeCard = (card) => analyzeCards([card]);

  const _analyzeCard = async (card) => {
    // Patch 12 (May 2026) — idempotency guard. If an analyze for this
    // card is already mid-flight, refuse to start another one.
    // Prevents the "8 items saved from one upload" duplication where
    // the same card got analysed twice and both result sets persisted.
    if (analyzeInFlight.current.has(card.id)) {
      // eslint-disable-next-line no-console
      console.warn(
        `[analyzeCard] skipped duplicate analyze for card ${card.id} — already in flight`,
      );
      return;
    }
    analyzeInFlight.current.add(card.id);
    // Patch M20 (May 2026) — Register this analyze job with the
    // global ``workStore`` so the cross-page progress floater
    // (``WorkProgressFloater`` mounted at App root) can show "Analysing
    // N photos…" even if the user navigates away from /add mid-batch.
    // The label uses the source filename when available so a multi-
    // upload batch shows recognisable progress.
    workStore.registerAnalyze(
      card.id,
      card.sourceFilename || card.file?.name || null,
    );
    // Faux-progress timer so the scanning animation paces with the API call.
    const startedAt = Date.now();
    const tick = setInterval(() => {
      setCards((prev) => {
        const hasScanning = prev.some(
          (c) =>
            c.status === "scanning" &&
            (c.id === card.id || c.id.startsWith(`${card.id}-`)),
        );
        if (!hasScanning) {
          clearInterval(tick);
          return prev;
        }
        const elapsed = (Date.now() - startedAt) / 1000;
        const target = Math.min(92, 4 + elapsed * 5); // reaches ~92 by 18s
        return prev.map((c) =>
          c.status === "scanning" &&
          (c.id === card.id || c.id.startsWith(`${card.id}-`))
            ? { ...c, progress: target }
            : c,
        );
      });
    }, 1000);
    // Hoisted above the try/catch so the catch handler can read
    // ``perCardIds`` after ``handleDetect`` has expanded the original
    // card into per-item slot cards. Originally declared inside the
    // try block (May 2026 patch M19) — that was correct for the
    // happy path, but left ``perCardIds`` out of scope for the catch
    // and produced a ``ReferenceError: perCardIds is not defined``
    // when the stream raised after ``detect`` (production 403 case).
    let detectMeta = null;
    let perCardIds = [];
    try {
      // Pass current UI locale so Gemini name/caption come back in the
      // language the user is reading the app in — see ``AnalyzeIn.language``.
      const requestLang = (i18n.language || "").split("-")[0] || "en";

      // Patch M19 (May 2026) — streaming NDJSON path. The backend's
      // /closet/analyze emits frames as Gemini's batched call streams
      // back: a ``detect`` frame within ~5-7 s carrying placeholder
      // crops for every garment, then one ``item`` frame per analysed
      // crop (~1-2 s apart) until the final ``done`` marker. We split
      // the single card into N placeholder cards on ``detect`` and
      // hydrate them on ``item`` so the user sees progress instead of
      // staring at a single spinner for 17+ s. Single-item uploads
      // take the same path: ``detect`` count=1 → one placeholder →
      // ``item`` hydrates it.

      const buildBaseCard = (meta, cardId) => ({
        id: cardId,
        file: null,
        mime: meta.crop_mime || "image/jpeg",
        previewUrl: meta.crop_base64
          ? `data:${meta.crop_mime || "image/jpeg"};base64,${meta.crop_base64}`
          : card.previewUrl,
        base64: meta.crop_base64 || card.base64,
        cropBase64: meta.crop_base64 || undefined,
        originalCropUrl: meta.crop_base64
          ? `data:${meta.crop_mime || "image/jpeg"};base64,${meta.crop_base64}`
          : null,
        reconstructedUrl: null,
        reconstructedB64: null,
        reconstructionMeta: null,
        useReconstructed: false,
        // Still scanning until the matching ``item`` frame lands.
        status: "scanning",
        progress: 60,
        fields: hydrate({}, user),
        error: null,
        label: meta.label || null,
        potentialDuplicate: null,
        fromOnePass: false,
        reconstructionAdvised: false,
        deferMatte: !!meta.defer_matte,
        // Tracked so onItem can locate the right card in state.
        _streamSlot: meta._slot,
        pipelineMode: meta.pipeline_mode || card.pipelineMode || pipelineMode,
      });

      const handleDetect = (frame) => {
        detectMeta = frame;
        const metas = (frame.items_meta || []).map((m, i) => ({
          ...m,
          _slot: i,
        }));
        if (metas.length === 0) {
          // No usable crops — backend will follow with an `error`
          // frame; let the streaming wrapper throw, the catch
          // handler below will set card status=error.
          return;
        }
        // Patch M20 — surface the expected item count on the global
        // floater so the user can see "Analysing 0/N items" tick
        // up as the per-item frames arrive.
        workStore.updateAnalyze(card.id, { items: 0, total: metas.length });
        const newIds = metas.map((m, i) => `${card.id}-${i}`);
        perCardIds = newIds;
        const newCards = metas.map((m, i) => buildBaseCard(m, newIds[i]));
        setCards((prev) => {
          const idx = prev.findIndex((c) => c.id === card.id);
          if (idx < 0) return prev;
          return [...prev.slice(0, idx), ...newCards, ...prev.slice(idx + 1)];
        });
        if (card.previewUrl?.startsWith("blob:"))
          URL.revokeObjectURL(card.previewUrl);
      };

      const handleItem = (frame) => {
        const slotId = perCardIds[frame.index];
        if (!slotId) return;
        // Patch M20 — bump the global analyze progress one tick.
        // We use a functional update on the local job snapshot so
        // concurrent uploads don't clobber each other.
        const job = workStore.getSnapshot().analyzeJobs[card.id];
        if (job) {
          workStore.updateAnalyze(card.id, {
            items: Math.min((job.items || 0) + 1, job.total || job.items + 1),
          });
        }
        const rec = frame.reconstruction;
        const recValidated = !!(rec && rec.validated && rec.image_b64);
        const reconstructedUrl = recValidated
          ? `data:${rec.mime_type || "image/png"};base64,${rec.image_b64}`
          : null;
        if (frame.item_id && frame.item_doc) {
          closetStore.upsert(frame.item_doc);
        }
        setCards((prev) =>
          prev.map((c) =>
            c.id === slotId
              ? {
                ...c,
                status: "ready",
                progress: 100,
                serverItemId: frame.item_id || null,
                saved: !!frame.saved,
                fields: hydrate(frame.analysis || {}, user, t, i18n),
                label:
                  frame.analysis?.sub_category ||
                  frame.analysis?.item_type ||
                  frame.analysis?.category ||
                  frame.label ||
                  c.label,
                potentialDuplicate: frame.potential_duplicate || null,
                fromOnePass: !!frame.one_pass,
                reconstructionAdvised: !!frame.reconstruction_advised,
                deferMatte:
                  frame.defer_matte !== undefined
                    ? !!frame.defer_matte
                    : c.deferMatte,
                needsReconstruction: !!frame.needs_reconstruction,
                reconstructionReasons: frame.reconstruction_reasons || [],
                imageQualityStatus:
                  frame.analysis?.image_quality_status || null,
                imageQualityReason:
                  frame.analysis?.image_quality_reason || null,
                reconstructionPrompt:
                  frame.analysis?.reconstruction_prompt || null,
                footwearAnatomy:
                  frame.analysis?.footwear_anatomy || null,
                garmentAnatomy:
                  frame.analysis?.garment_anatomy || null,
                reconstructedUrl,
                reconstructedB64: recValidated ? rec.image_b64 : null,
                reconstructionMeta: recValidated
                  ? {
                    reasons: rec.reasons || [],
                    prompt: rec.prompt,
                    model: rec.model,
                    mime_type: rec.mime_type,
                  }
                  : null,
                useReconstructed: recValidated,
                originalCropUrl: frame.original_crop_base64
                  ? `data:image/jpeg;base64,${frame.original_crop_base64}`
                  : c.originalCropUrl,
                cropBase64: frame.crop_base64 || c.cropBase64,
                cropMime: frame.crop_mime || c.cropMime,
                previewUrl: recValidated
                  ? reconstructedUrl
                  : (frame.crop_base64
                    ? `data:${frame.crop_mime || "image/png"};base64,${frame.crop_base64}`
                    : c.previewUrl),
              }
              : c,
          ),
        );
      };

      const handleMatte = (frame) => {
        const slotId = perCardIds[frame.index];
        if (!slotId) return;
        const cropB64 = frame.crop_base64;
        const cropMime = frame.crop_mime || "image/png";
        if (!cropB64) return;
        const newPreview = `data:${cropMime};base64,${cropB64}`;
        setCards((prev) =>
          prev.map((c) =>
            c.id === slotId
              ? {
                  ...c,
                  cropBase64: cropB64,
                  cropMime: cropMime,
                  previewUrl: newPreview,
                  originalCropUrl: newPreview,
                }
              : c,
          ),
        );
      };

      const handleItemSkip = (frame) => {
        const slotId = perCardIds[frame.index];
        if (!slotId) return;
        setCards((prev) => prev.filter((c) => c.id !== slotId));
      };

      const handleField = (frame) => {
        const slotId = perCardIds[frame.index];
        if (!slotId) return;
        setCards((prev) =>
          prev.map((c) =>
            c.id === slotId
              ? {
                ...c,
                fields: hydrate({
                  ...c.fields,
                  ...frame.fields,
                }, user, t, i18n),
                label:
                  frame.fields.sub_category ||
                  frame.fields.item_type ||
                  c.label ||
                  frame.fields.title ||
                  frame.fields.name,
              }
              : c,
          ),
        );
      };

      const handleProgress = (frame) => {
        const elapsed = frame.elapsed_s || 0;
        setCards((prev) =>
          prev.map((c) =>
            c.id === card.id || c.id.startsWith(`${card.id}-`)
              ? {
                  ...c,
                  progress: Math.min(95, Math.round(55 + elapsed * 1.5)),
                  scanElapsedS: elapsed,
                  scanStage: frame.stage || c.scanStage,
                  scanCompleted: frame.completed ?? c.scanCompleted,
                  scanTotal: frame.total ?? c.scanTotal,
                }
              : c,
          ),
        );
      };

      const resp = await api.analyzeItemImage(
        {
          image_base64: card.base64,
          language: requestLang,
          mode: "auto",
          multi: true,
        },
        {
          onDetect: handleDetect,
          onMatte: handleMatte,
          onItem: handleItem,
          onItemSkip: handleItemSkip,
          onField: handleField,
          onProgress: handleProgress,
        },
      );
      clearInterval(tick);

      const finalCount = resp?.count || (resp?.items || []).length;
      if (finalCount === 0) {
        // Backend produced a detect with all-skipped items — surface
        // the same UX as the legacy 422 path.
        setCards((prev) =>
          prev.map((c) =>
            c.id === card.id
              ? {
                ...c,
                status: "error",
                progress: 0,
                error: t("addItem.analyzeFailed", {
                  defaultValue: "Analysis failed",
                }),
              }
              : c,
          ),
        );
        toast.error(
          t("addItem.analyzeFailed", { defaultValue: "Analysis failed" }),
        );
        return;
      }

      toast.success(
        t("addItem.detected", {
          count: finalCount,
          defaultValue: "Detected {{count}} item(s)",
        }),
      );
    } catch (err) {
      clearInterval(tick);
      const msg = resolveAnalyzeErrorMessage(err);
      // Bug-fix May 2026 — when ``handleDetect`` has already replaced
      // the original ``card.id`` with per-item slot cards
      // (``perCardIds`` populated), the stream error that follows
      // (e.g. production Gemini 403) must be written onto THOSE new
      // cards. Otherwise ``prev.map((c) => c.id === card.id)`` would
      // match nothing (the original id is gone) and the per-item
      // cards would stay in ``status: 'scanning'`` forever, showing
      // placeholder values like "Cream Linen Blazer" as if Gemini
      // had populated them — the exact mis-state reported on
      // production after the May 18 outage.
      const erroredIds =
        perCardIds && perCardIds.length > 0
          ? new Set(perCardIds)
          : new Set([card.id]);
      setCards((prev) =>
        prev.map((c) =>
          erroredIds.has(c.id)
            ? { ...c, status: "error", progress: 0, error: msg }
            : c,
        ),
      );
      toast.error(msg);
    } finally {
      clearInterval(tick);
      // Patch 12 — release in-flight slot regardless of success/failure
      // so the user can legitimately retry via the "Try again" button.
      analyzeInFlight.current.delete(card.id);
      // Patch M20 — clear the global floater entry for this job.
      // Done in ``finally`` so a thrown stream error (network blip,
      // 4xx, malformed frame) doesn't leave a phantom job ticking
      // forever on the floater.
      workStore.completeAnalyze(card.id);
    }
  };

  const retryCard = (card) => {
    setCards((prev) =>
      prev.map((c) =>
        c.id === card.id
          ? { ...c, status: "scanning", progress: 4, error: null }
          : c,
      ),
    );
    analyzeCard(card);
  };

  const removeCard = (cardId) => {
    setCards((prev) => {
      const target = prev.find((c) => c.id === cardId);
      if (target?.previewUrl?.startsWith("blob:"))
        URL.revokeObjectURL(target.previewUrl);
      return prev.filter((c) => c.id !== cardId);
    });
  };

  const updateField = (cardId, patch) => {
    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId ? { ...c, fields: { ...c.fields, ...patch } } : c,
      ),
    );
  };

  const createItemWithTimeout = async (body, timeoutMs = 45000) => {
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(t("addItem.saveTimeout", { defaultValue: "Save timed out" }))),
          timeoutMs,
        );
      });
      return await Promise.race([api.createItem(body), timeout]);
    } finally {
      clearTimeout(timer);
    }
  };

  // Phase Q: patch top-level card props (e.g., `useReconstructed` toggle).
  const patchCard = (cardId, patch) => {
    setCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, ...patch } : c)),
    );
  };

  const saveAll = async () => {
    const ready = cards.filter(
      (c) =>
        (c.status === "ready" ||
        c.status === "error") &&
        (!c.potentialDuplicate || c.duplicateConfirmed),
    );
    const scanning = cards.filter((c) => c.status === "scanning");

    // Patch M20.2 — neither ready nor scanning → nothing to save.
    if (!ready.length && !scanning.length) {
      toast.error(
        t("addItem.nothingToSave", { defaultValue: "Nothing to save yet" }),
      );
      return;
    }

    // Patch M20.2 — All cards still scanning. Mark the batch as
    // queued and bail — the ``pendingAutoSave`` effect below will
    // re-fire ``saveAll`` once they all finish.
    if (!ready.length) {
      setPendingAutoSave(true);
      toast.info(
        t("addItem.queuedForAutoSave", {
          count: scanning.length,
          defaultValue:
            scanning.length === 1
              ? "Waiting for 1 photo to finish analysing — will save automatically."
              : `Waiting for ${scanning.length} photos to finish analysing — will save automatically.`,
        }),
      );
      return;
    }

    // Phase Z4 — optimistic-first "Save all".
    //
    // The previous implementation serialised every ``api.createItem``
    // call behind ``await`` and only navigated once the last one
    // returned (5-30 s for a typical batch). For an add-flow that's
    // already vouched-for by the analyse step, the network round-trip
    // is pure dead time the user spends staring at spinners.
    //
    // The new flow:
    //   1. Build an OPTIMISTIC ClosetItem for every card (real UUID,
    //      data-URL image, ``_pendingSync: true`` marker for the card
    //      sparkle overlay).
    //   2. Push every optimistic item into ``closetStore`` immediately
    //      so the Closet page paints them on the very next render.
    //   3. Toast "saved" and navigate to /closet so the user sees
    //      their new pieces inside ~16 ms.
    //   4. Fire all ``api.createItem`` calls in PARALLEL via
    //      ``Promise.allSettled`` (was sequential — also a free win).
    //   5. Reconcile per result: on success replace the optimistic
    //      ghost with the canonical server item; on failure pull the
    //      ghost and stash the failure descriptor on the store. The
    //      Closet page reads that and renders a single warning dialog
    //      listing every failed item with its thumbnail + filename so
    //      the user knows exactly what didn't make it (Q1a + thumbs).

    setSaving(true);

    const validCards = [];
    const skipped = [];
    for (const card of ready) {
      if (card.status === "error" && !card.fields?.title) {
        skipped.push(card);
        continue;
      }
      try {
        const body = buildCreatePayload(card, isSuitcase, activeLang);
        if (!body.title)
          throw new Error(
            t("addItem.titleRequired", { defaultValue: "Title is required" }),
          );
        validCards.push({ card, body });
      } catch (err) {
        skipped.push({ ...card, _buildErr: err });
      }
    }

    if (skipped.length) {
      setCards((prev) =>
        prev.map((c) =>
          skipped.find((s) => s.id === c.id)
            ? {
              ...c,
              status: "error",
              error:
                c.error ||
                t("addItem.titleRequired", {
                  defaultValue: "Title is required",
                }),
            }
            : c,
        ),
      );
    }
    if (!validCards.length) {
      setSaving(false);
      toast.error(
        t("addItem.noneSaved", { defaultValue: "No items were saved" }),
      );
      return;
    }

    // Step 1+2 — build optimistic items and push into closetStore.
    // We hold ``ghosts`` in a small map keyed by tempId so the
    // reconciliation phase below can find each card's filename /
    // thumbnail without holding a closure over the AddItem state
    // tree (which is about to unmount on navigation).
    const ghosts = new Map();
    const nowIso = new Date().toISOString();
    for (const { card, body } of validCards) {
      const tempId =
        card.serverItemId ||
        (typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
      // Use a data URL (not blob:) so the thumbnail survives the
      // AddItem unmount. blob: URLs are document-scoped and would
      // 404 the moment the user lands on /closet.
      const rawB64 = card.cropBase64 || card.base64;
      const dataUrl = rawB64
        ? (rawB64.startsWith("data:") ? rawB64 : `data:${card.mime || card.file?.type || "image/jpeg"};base64,${rawB64}`)
        : card.previewUrl || null;
      const filename = card.sourceFilename || card.file?.name || null;
      const isPngCutout = card.mime === "image/png" || (typeof dataUrl === "string" && dataUrl.startsWith("data:image/png"));
      const optimisticItem = {
        id: tempId,
        user_id: undefined, // server fills on create; never rendered
        source: body.source || "Private",
        name: body.name || body.title,
        title: body.title,
        caption: body.caption || null,
        category: body.category || "Top",
        sub_category: body.sub_category || null,
        item_type: body.item_type || null,
        brand: body.brand || null,
        gender: body.gender || null,
        dress_code: body.dress_code || null,
        fit: body.fit || null,
        season: body.season || [],
        size: body.size || null,
        color: body.color || null,
        colors: body.colors || [],
        fabric_materials: body.fabric_materials || [],
        pattern: body.pattern || null,
        state: body.state || null,
        condition: body.condition || null,
        quality: body.quality || null,
        price_cents: body.price_cents || 0,
        currency: body.currency || getDefaultCurrency(),
        marketplace_intent: body.marketplace_intent || "own",
        tags: body.tags || [],
        clean_image_url: card.cleanImageUrl || (isPngCutout ? dataUrl : null),
        clean_image_status: isPngCutout ? "ready" : "pending",
        original_image_url: dataUrl,
        thumbnail_data_url: dataUrl,
        created_at: nowIso,
        updated_at: nowIso,
        source_sha256: body.source_sha256 || null,
        source_filename: filename,
        source_phash: body.source_phash || null,
        source_color_sig: body.source_color_sig || null,
        is_duplicate: !!body.is_duplicate,
        // Phase Z4 marker — Closet card paints a sparkling overlay
        // while this is truthy; cleared the moment the server item
        // replaces the ghost in ``closetStore``.
        _pendingSync: true,
      };
      ghosts.set(tempId, {
        body,
        title: optimisticItem.title,
        thumbnail: dataUrl,
        filename,
        serverItemId: card.serverItemId || null,
      });
      closetStore.upsert(optimisticItem);
      // Visual state on the AddItem cards in case the user doesn't
      // navigate immediately (e.g. nav blocked by an unsaved-changes
      // guard somewhere upstream).
      setCards((prev) =>
        prev.map((c) => (c.id === card.id ? { ...c, status: "saved" } : c)),
      );
    }

    // Step 3 — instant feedback + (conditional) navigate.
    //
    // Patch M20.2 — If any cards are still ``scanning``, we DON'T
    // navigate yet. The user stays on /add and watches the remaining
    // analyses complete; the ``pendingAutoSave`` effect below will
    // re-fire ``saveAll`` once they finish to flush the rest into
    // the closet, then navigate.
    const stillScanning = cards.some((c) => c.status === "scanning");
    if (stillScanning) {
      toast.info(
        t("addItem.savedSomeWaitingForRest", {
          saved: validCards.length,
          remaining: cards.filter((c) => c.status === "scanning").length,
          defaultValue: `Saved ${validCards.length} — waiting for ${cards.filter((c) => c.status === "scanning").length} more to finish analysing.`,
        }),
      );
      setPendingAutoSave(true);
      setSaving(false);
      // settle() still fires below for the just-saved cards; only
      // the navigation is deferred.
    } else {
      toast.success(
        t("addItem.savedOptimistic", {
          count: validCards.length,
          defaultValue:
            validCards.length === 1
              ? "Added to your closet — syncing in background"
              : `${validCards.length} items added to your closet — syncing in background`,
        }),
      );
      setSaving(false);
      setPendingAutoSave(false);
      nav(isSuitcase ? "/suitcase" : "/closet");
    }

    // Step 4+5 — parallel persistence + reconciliation. Runs after
    // navigation; failures surface via ``closetStore.recordSaveFailures``
    // which the Closet page renders as a single end-of-batch dialog.
    const settle = async () => {
      const tempIds = Array.from(ghosts.keys());
      const results = [];
      for (const tid of tempIds) {
        const g = ghosts.get(tid);
        try {
          let res;
          if (g?.serverItemId) {
            res = await api.updateItem(g.serverItemId, g.body);
          } else {
            res = await createItemWithTimeout(g.body);
          }
          results.push({ status: "fulfilled", value: res });
        } catch (err) {
          results.push({ status: "rejected", reason: err });
        }
      }
      const failures = [];
      const polishCandidates = [];
      for (let i = 0; i < results.length; i += 1) {
        const tid = tempIds[i];
        const g = ghosts.get(tid);
        const r = results[i];
        if (r.status === "fulfilled" && r.value && r.value.id) {
          // Swap ghost → canonical. We remove first so a server item
          // that re-uses the temp UUID by coincidence (impossible —
          // server mints its own — but defensive) doesn't collide.
          closetStore.remove(tid);
          closetStore.upsert(r.value);
          // Patch M20 — items returned with ``clean_image_status:
          // "pending"`` have a deferred matte BackgroundTask running
          // on the backend. Register them with the global workStore
          // so the cross-page floater + the completion toast
          // ("You have news in your closet") fire when the last one
          // drains, regardless of which page the user is on.
          const isMattePending = r.value.clean_image_status === "pending" && !r.value.clean_image_url;
          const isReconPending = Boolean(r.value.needs_reconstruction && !r.value.clean_image_url && !r.value.reconstructed_image_url);
          if (isMattePending || isReconPending) {
            polishCandidates.push(r.value);
          }
        } else {
          closetStore.remove(tid);
          const detail =
            (r.reason &&
              (r.reason.response?.data?.detail || r.reason.message)) ||
            "Save failed";
          failures.push({
            id: tid,
            title: g.title,
            filename: g.filename,
            thumbnail: g.thumbnail,
            error: detail,
          });
        }
      }
      if (polishCandidates.length) {
        workStore.registerPolishItems(polishCandidates);
      }
      const successfulCount = results.filter((r) => r.status === "fulfilled" && r.value?.id).length;
      if (successfulCount > 0) {
        try {
          api.recordFunnelEvent?.("upload_completed", { count: successfulCount, isFree });
        } catch (_) {}
      }
      if (failures.length) {
        try {
          api.recordFunnelEvent?.("upload_failed_save", {
            count: failures.length,
            reasons: failures.map((f) => String(f.error || "")).slice(0, 5),
            isFree,
          });
        } catch (_) {}
        closetStore.recordSaveFailures(failures);
      }
    };
    // Don't await — let it run in the background. The Closet page
    // is a separate React tree at this point.
    settle().catch(() => {
      /* recorded individually above */
    });
  };

  // Patch M20.2 — Auto-save queue driver.
  //
  // When the user pressed Save mid-batch, ``pendingAutoSave`` is set
  // and ready cards are already on their way to the closet. We stay
  // on /add and watch the remaining ``scanning`` cards. As soon as
  // none are left scanning we re-fire ``saveAll`` to flush the cards
  // that just finished, and ``saveAll`` itself navigates once there's
  // nothing left to do.
  //
  // We use a ref to call the LATEST ``saveAll`` (which closes over
  // the latest ``cards`` snapshot). Without the ref the effect would
  // capture the saveAll from the render it was scheduled on, which
  // would still see ``status='scanning'`` for the cards we're waiting
  // on and re-queue forever.
  const saveAllRef = useRef(null);
  useEffect(() => {
    saveAllRef.current = saveAll;
  });
  useEffect(() => {
    if (!pendingAutoSave) return;
    const stillScanning = cards.some((c) => c.status === "scanning");
    if (stillScanning) return;
    // Drain — flush whatever's ready/error now. saveAll handles the
    // navigation if no scanning cards remain after this pass.
    if (typeof saveAllRef.current === "function") {
      saveAllRef.current();
    }
  }, [cards, pendingAutoSave]);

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
              {/* {t("addItem.label", { defaultValue: "Add to closet" })} */}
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
                {t("addItem.title", { defaultValue: "Upload & auto-fill" })}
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
                {t("addItem.subtitle", {
                  defaultValue:
                    "Pick one or more photos. DressApp fills in the details for each piece so you can review, edit, and save them to your closet.",
                })}
              </p>
            </div>
          </div>
        </div>
      </PageHeroBanner>
      <section
        ref={captureSectionRef}
        className="w-full overflow-hidden bg-[var(--accent-beige)] px-[40px] py-[80px] max-[991px]:px-[15px] max-[991px]:py-[30px]
            max-[767px]:px-[15px] max-[767px]:py-[30px]
            max-[480px]:px-[15px] max-[480px]:py-[30px]">
        {/* go-back-button */}
        <button
          onClick={() => nav(-1)}
          className="inline-flex items-center text-[14px] font-bold text-dark-brand mb-5 hover:text-primary-brand">
          <ArrowLeft className="h-4 w-4 me-1 rtl:rotate-180" />{" "}
          {t("common.back")}
        </button>
        {/* stepper-component */}
        <Stepper cards={cards} saving={saving} bgBatch={bgBatch} />
        <div className="" data-testid="add-item-page">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            data-testid="add-item-file-input"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
          {/* Native camera capture — on mobile, `capture="environment"` opens
          the rear camera directly; on desktop, falls back to a file
          picker so the button is safe to show everywhere. */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            className="sr-only"
            data-testid="add-item-camera-input"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
          {/* Phase Z2 — pre-flight duplicate dialog. Pops up BEFORE any
          analyze / Gemini cost when the user has selected ≤5 photos
          and at least one of them collides on SHA-256 with an item
          already in their closet. Multi-row, scrollable, per-row
          Skip / "Add anyway ⭐" — see component for full spec. */}
          <DuplicatePreflightDialog
            open={!!preflight}
            matches={preflight?.matches || []}
            onResolve={(decisions) => {
              if (preflight?.onResolve) {
                preflight.onResolve(decisions);
              } else {
                setPreflight(null);
              }
            }}
          />
          <Dialog
            open={!!massClusterModal}
            onOpenChange={(open) => {
              if (!open) setMassClusterModal(null);
            }}
          >
            {massClusterModal && (
              <DialogContent
              className="sm:max-w-md"
              data-testid="mass-cluster-free-blocked-dialog"
            >
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-dark-brand">
                  <Sparkles className="h-5 w-5 text-amber-600 shrink-0" />
                  <span>
                    {t("addItem.pipeline.massClusterFreeTitle", {
                      defaultValue: "Cluster Garment Upload Requires an Upgrade",
                    })}
                  </span>
                </DialogTitle>
                <DialogDescription className="text-sm text-text-brand pt-2 leading-relaxed">
                  {t("addItem.pipeline.massClusterFreeBlocked", {
                    required: minClusterCredits || 15,
                    available: aiReconstructionCredits ?? 0,
                    defaultValue:
                      "Multi-item closet photos (hangers, racks, or piles) use 15 photo credits on the Free plan, or come included with Manager and Professional.",
                  })}
                </DialogDescription>
              </DialogHeader>
              {massClusterModal?.previewUrl && (
                <div className="my-2 flex items-center gap-3 rounded-lg border border-border bg-accent-beige/50 p-3">
                  <img
                    src={massClusterModal.previewUrl}
                    alt={massClusterModal.filename || "Cluster upload"}
                    className="h-16 w-16 rounded-md object-cover border border-border shrink-0"
                  />
                  <div className="text-xs text-text-brand leading-snug">
                    <div className="font-bold text-dark-brand mb-0.5">
                      {t("addItem.pipeline.massClusterCapabilitiesTitle", {
                        defaultValue: "Unlock Full Closet & Rack Digitization",
                      })}
                    </div>
                    {t("addItem.pipeline.massClusterCapabilitiesNote", {
                      defaultValue:
                        "Manager & Professional plans—or Free accounts with 15+ AI reconstruction credits—let you photograph garments hanging in your closet, shoe racks, and folded piles to digitize your wardrobe in seconds.",
                    })}
                  </div>
                </div>
              )}
              <div className="my-1 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                <span className="font-semibold">
                  {t("addItem.pipeline.massClusterCreditsRequiredLabel", {
                    required: minClusterCredits || 15,
                    defaultValue: "Minimum AI Reconstruction Credits: 15",
                  })}
                </span>
                <span className="font-bold">
                  {t("addItem.pipeline.massClusterCurrentCreditsLabel", {
                    available: aiReconstructionCredits ?? 0,
                    defaultValue: `Your Balance: ${aiReconstructionCredits ?? 0}`,
                  })}
                </span>
              </div>
              <DialogFooter className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setMassClusterModal(null)}
                  data-testid="mass-cluster-skip-button"
                  className="rounded-full px-6 py-2.5 text-sm font-semibold"
                >
                  {t("addItem.pipeline.skipClusterImage", {
                    defaultValue: "Skip Image",
                  })}
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setMassClusterModal(null);
                    nav("/pricing#pricing-credit-packs-section");
                  }}
                  data-testid="mass-cluster-upgrade-button"
                  className="rounded-full bg-[var(--primary-color)] hover:bg-[var(--primary-hover)] text-white px-6 py-2.5 text-sm font-semibold"
                >
                  {t("addItem.pipeline.upgradePlanCta", {
                    defaultValue: "Get AI Credits or Upgrade",
                  })}
                </Button>
              </DialogFooter>
            </DialogContent>
            )}
          </Dialog>
          {/* Quota Exceeded Modal */}
          <Dialog
            open={!!quotaModal?.isOpen}
            onOpenChange={(open) => {
              if (!open) setQuotaModal(null);
            }}
          >
            {quotaModal && (
              <DialogContent
                className="sm:max-w-md"
                data-testid="quota-exceeded-dialog"
              >
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-dark-brand">
                    <Sparkles className="h-5 w-5 text-amber-500 shrink-0" />
                    <span>
                      {t("addItem.quota.title", {
                        defaultValue: "Credits Quota Reached",
                      })}
                    </span>
                  </DialogTitle>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 text-xs font-medium w-fit mt-1">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {t("addItem.quota.insufficientSubtitle", {
                        defaultValue: "Insufficient credits or quota limit reached",
                      })}
                    </span>
                  </div>
                  <DialogDescription className="text-sm text-text-brand pt-3 leading-relaxed">
                    {(quotaModal?.creditBalance || 0) > 0
                      ? t("addItem.quota.messageWithBalance", {
                          count: quotaModal?.requiredCount ?? 0,
                          balance: quotaModal?.creditBalance ?? 0,
                          defaultValue: `Your request for ${quotaModal?.requiredCount ?? 0} garments exceeded your credits quota. You have ${quotaModal?.creditBalance ?? 0} garment credit(s) available on your Free plan. Would you like to add ${quotaModal?.creditBalance ?? 0} garments now, or upgrade your plan?`,
                        })
                      : t("addItem.quota.messageZeroBalance", {
                          count: quotaModal?.requiredCount ?? 0,
                          defaultValue: `Your request for ${quotaModal?.requiredCount ?? 0} garments exceeded your daily credits quota. You have 0 credits remaining today on your Free plan. Upgrade your plan for unlimited AI analysis, or continue adding your garments manually without AI.`,
                        })}
                  </DialogDescription>
                </DialogHeader>

                <div className="my-2 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
                  <span className="font-semibold">
                    {t("addItem.quota.availableCreditsLabel", {
                      defaultValue: "Available AI Credits:",
                    })}
                  </span>
                  <span className="font-bold text-sm">
                    {quotaModal?.creditBalance ?? 0}
                  </span>
                </div>

                <DialogFooter className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setQuotaModal(null)}
                    className="rounded-full px-5 py-2 text-sm font-semibold"
                    data-testid="quota-cancel-button"
                  >
                    {t("common.cancel", { defaultValue: "Cancel" })}
                  </Button>

                  {(quotaModal?.creditBalance || 0) > 0 ? (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleUpgradePlan}
                        data-testid="quota-upgrade-btn"
                        className="rounded-full px-5 py-2 text-sm font-semibold border-amber-300 text-amber-800 hover:bg-amber-50"
                      >
                        <Zap className="h-4 w-4 mr-1.5 text-amber-600" />
                        {t("addItem.quota.upgradeButton", { defaultValue: "Upgrade Plan" })}
                      </Button>
                      <Button
                        type="button"
                        onClick={handleAddAllowedGarments}
                        data-testid="quota-add-allowed-btn"
                        className="rounded-full bg-[var(--primary-color)] hover:bg-[var(--primary-hover)] text-white px-6 py-2 text-sm font-semibold"
                      >
                        <Check className="h-4 w-4 mr-1.5" />
                        {t("addItem.quota.addAllowedButton", {
                          count: quotaModal?.creditBalance ?? 0,
                          defaultValue: `Add ${quotaModal?.creditBalance ?? 0} garments`,
                        })}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleManualDrafts}
                        data-testid="quota-manual-btn"
                        className="rounded-full px-5 py-2 text-sm font-semibold"
                      >
                        {t("addItem.quota.editManuallyButton", { defaultValue: "Continue manually" })}
                      </Button>
                      <Button
                        type="button"
                        onClick={handleUpgradePlan}
                        data-testid="quota-upgrade-btn"
                        className="rounded-full bg-[var(--primary-color)] hover:bg-[var(--primary-hover)] text-white px-6 py-2 text-sm font-semibold"
                      >
                        <Zap className="h-4 w-4 mr-1.5" />
                        {t("addItem.quota.upgradeButton", { defaultValue: "Upgrade Plan" })}
                      </Button>
                    </>
                  )}
                </DialogFooter>
              </DialogContent>
            )}
          </Dialog>
          <Dialog
            open={isUrlModalOpen}
            onOpenChange={(open) => {
              if (!open) {
                setIsUrlModalOpen(false);
                setUrlInput("");
              }
            }}
          >
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {t("addItem.urlModalTitle", {
                    defaultValue: "Import image from URL",
                  })}
                </DialogTitle>
                <DialogDescription>
                  {t("addItem.urlModalLabel", {
                    defaultValue: "Paste image web address (URL)",
                  })}
                </DialogDescription>
              </DialogHeader>
              <div className="flex items-center space-x-2 py-4 rtl:space-x-reverse">
                <div className="grid flex-1 gap-2">
                  <Label htmlFor="url" className="sr-only">
                    URL
                  </Label>
                  <Input
                    id="url"
                    placeholder={t("addItem.urlModalPlaceholder", {
                      defaultValue: "https://example.com/garment.jpg",
                    })}
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    disabled={isUrlLoading}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !isUrlLoading) {
                        if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
                        e.preventDefault();
                        handleUrlUpload(urlInput);
                      }
                    }}
                    className=" h-11 w-full rounded-[8px]
                                border border-gray-200
                                bg-white
                                text-sm text-gray-900
                                shadow-none outline-none
                                placeholder:text-gray-400
                                focus:border-primary-brand
                                focus:outline-none
                                focus:ring-0
                                focus-visible:outline-none
                                focus-visible:ring-0"
                  />
                </div>
              </div>
              <DialogFooter className="sm:justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setIsUrlModalOpen(false);
                    setUrlInput("");
                  }}
                  disabled={isUrlLoading}
                  className="h-auto
                              rounded-full
                              border-0
                              px-7
                              py-2.5
                              font-sans
                              text-[14px]
                              font-semibold
                              text-dark-brand
                              shadow-none
                              transition-all
                              duration-300
                              hover:-translate-y-0.5"
                >
                  {t("common.cancel", { defaultValue: "Cancel" })}
                </Button>
                <Button
                  type="button"
                  onClick={() => handleUrlUpload(urlInput)}
                  disabled={isUrlLoading || !urlInput.trim()}
                  className=" h-auto
                              rounded-full
                              border-0
                              bg-[var(--primary-color)]
                              px-7
                              py-2.5
                              font-sans
                              text-[14px]
                              font-medium
                              text-white
                              shadow-none
                              transition-all
                              duration-300
                              hover:-translate-y-0.5
                              hover:bg-[var(--primary-hover)]
                              hover:text-white
                              hover:shadow-[0_10px_30px_rgba(31,92,69,0.22)] 
                              disabled:transform-none 
                              disabled:opacity-50"
                >
                  {isUrlLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin me-2" />
                      {t("addItem.urlModalButton", { defaultValue: "Import" })}
                    </>
                  ) : (
                    t("addItem.urlModalButton", { defaultValue: "Import" })
                  )}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          {/* Duplicate-detection modal (post-analysis fallback). Pops one
          first card with an unconfirmed potentialDuplicate becomes the
          active question. "Cancel" discards that card; "Add anyway"
          stamps it as confirmed and moves on (or, for cards that came
          from the batch path, immediately POSTs /closet so the
          fire-and-forget batch flow stays fire-and-forget). */}
          <DuplicateConfirmDialog
            cards={cards}
            onCancel={(cardId) => {
              setCards((prev) => {
                const removed = prev.find((c) => c.id === cardId);
                if (removed?.previewUrl?.startsWith("blob:"))
                  URL.revokeObjectURL(removed.previewUrl);
                // Decrement the batch's pendingDuplicates counter so the
                // final toast / nav logic stays accurate after a discard.
                if (removed?.pendingBatchSave) {
                  setBgBatch((b) =>
                    b
                      ? {
                        ...b,
                        pendingDuplicates: Math.max(
                          0,
                          (b.pendingDuplicates || 0) - 1,
                        ),
                      }
                      : b,
                  );
                }
                return prev.filter((c) => c.id !== cardId);
              });
            }}
            onConfirm={async (cardId) => {
              // Snapshot the card so we don't lose state to the
              // setCards stamp below if we have to read from it after.
              const card = cards.find((c) => c.id === cardId);
              if (!card) return;

              // Cards that came through the foreground / interactive path
              // just get stamped — the user clicks "Save All" afterwards.
              if (!card.pendingBatchSave) {
                setCards((prev) =>
                  prev.map((c) =>
                    c.id === cardId ? { ...c, duplicateConfirmed: true } : c,
                  ),
                );
                return;
              }

              // Batch-origin cards: save immediately and remove from the
              // cards list. This restores the "uploads continue in the
              // background" UX while still requiring an explicit user
              // confirmation for each duplicate.
              try {
                await api.createItem(buildCreatePayload(card, isSuitcase, activeLang));
                setCards((prev) => prev.filter((c) => c.id !== cardId));
                setBgBatch((b) =>
                  b
                    ? {
                      ...b,
                      saved: (b.saved || 0) + 1,
                      pendingDuplicates: Math.max(
                        0,
                        (b.pendingDuplicates || 0) - 1,
                      ),
                    }
                    : b,
                );
              } catch (err) {
                // Saving failed — keep the card visible so the user can
                // edit + retry through the normal Save All flow. We stamp
                // duplicateConfirmed so the dialog doesn't pop again for
                // this card.
                setCards((prev) =>
                  prev.map((c) =>
                    c.id === cardId
                      ? {
                        ...c,
                        duplicateConfirmed: true,
                        pendingBatchSave: false,
                      }
                      : c,
                  ),
                );
                toast.error(
                  err?.response?.data?.detail ||
                  t("addItem.duplicate.saveFailed", {
                    defaultValue:
                      "Could not save the duplicate item. Please review and use Save All.",
                  }),
                );
              }
            }}
          />
          {bgBatch ? (
            <div
              className="w-full border border-border rounded-[12px] p-8 sm:p-10 bg-card flex flex-col items-center text-center"
              data-testid="add-item-bg-batch-card"
              aria-live="polite"
            >
              <ScanningPipeline variant="block" />
              <div className="text-sm text-text-brand mt-1 max-w-md">
                {t("addItem.bgUpload.processingBody", {
                  defaultValue:
                    "You can leave this page — we’ll keep going in the background. Edit any misfits in your closet when we’re done.",
                })}
              </div>
              <div className="mt-5 w-full max-w-md">
                <div className="flex items-center justify-between text-xs text-text-brand mb-1">
                  <span data-testid="bg-batch-counter">
                    {bgBatch.processed} / {bgBatch.total}
                  </span>
                  <span>
                    {bgBatch.preparing
                      ? t("addItem.bgUpload.preparing", {
                          defaultValue: "Preparing photos...",
                        })
                      : t("addItem.bgUpload.savedFailed", {
                          saved: bgBatch.saved,
                          failed: bgBatch.failed,
                          defaultValue: `saved ${bgBatch.saved} · failed ${bgBatch.failed}`,
                        })}
                  </span>
                </div>
                <Progress
                  value={
                    bgBatch.total
                      ? (bgBatch.processed / bgBatch.total) * 100
                      : 0
                  }
                  className="h-2"
                  data-testid="bg-batch-progress"
                />
                {bgBatch.pendingDuplicates ? (
                  // Surfaced inline so the user knows the modal popping
                  // up over the progress card is intentional — these
                  // are uploads that matched something already in the
                  // closet and need their explicit OK before saving.
                  <div
                    className="mt-3 text-xs text-amber-700 dark:text-amber-400"
                    data-testid="bg-batch-duplicates"
                  >
                    {t("addItem.bgUpload.duplicatesInline", {
                      count: bgBatch.pendingDuplicates,
                      defaultValue: `${bgBatch.pendingDuplicates} item(s) need your confirmation — they look like duplicates of items already in your closet.`,
                    })}
                  </div>
                ) : null}
              </div>
            </div>
          ) : cards.length === 0 ? (
            <Tabs value={captureTab} onValueChange={setCaptureTab} className="w-full">
              <div className="flex w-full justify-center">
                <TabsList className="inline-flex mb-10 items-center gap-1 rounded-full bg-white p-[5px]">
                  <TabsTrigger
                    value="upload"
                    className="group flex items-center gap-[7px] rounded-full px-[20px] py-[12px] text-[12px] font-bold text-text-brand bg-transparent border-0 transition-all duration-200 whitespace-nowrap hover:text-primary-brand hover:bg-primary-shadow data-[state=active]:bg-primary-brand data-[state=active]:text-white"
                    data-testid="add-item-tab-upload"
                  >
                    <Camera className="h-4 w-4" />
                    {t("addItem.tabs.upload", {
                      defaultValue: "Camera & Upload",
                    })}
                  </TabsTrigger>
                  <TabsTrigger
                    value="import"
                    className="group flex items-center gap-[7px] rounded-full px-[20px] py-[12px] text-[12px] font-bold text-text-brand bg-transparent border-0 transition-all duration-200 whitespace-nowrap hover:text-primary-brand hover:bg-primary-shadow data-[state=active]:bg-primary-brand data-[state=active]:text-white"
                    data-testid="add-item-tab-import"
                  >
                    <Sparkles className="h-4 w-4" />
                    {t("addItem.tabs.import", {
                      defaultValue: "Digital Import",
                    })}
                  </TabsTrigger>
                  <button
                    type="button"
                    onClick={() => handleOpen3DPreview()}
                    className="group flex items-center gap-[7px] rounded-full px-[18px] py-[10px] text-[12px] font-bold text-text-brand bg-transparent border-0 transition-all duration-200 whitespace-nowrap hover:text-primary-brand hover:bg-primary-shadow"
                    data-testid="add-item-tab-3d"
                    title={t("dressingRoom.title", { defaultValue: "3D Dressing Room" })}
                  >
                    <Box className="h-4 w-4 text-primary-brand" />
                    <span>{t("dressingRoom.title", { defaultValue: "3D Dressing Room" })}</span>
                  </button>
                </TabsList>
              </div>
              <TabsContent
                value="upload"
                className="mt-0 focus-visible:ring-0 focus-visible:ring-offset-0"
              >
                <div
                  ref={uploadDropzoneRef}
                  className="w-full border-2 border-dashed border-border rounded-[12px] p-10 max-[480px]:p-5 bg-white flex flex-col items-center text-center cursor-pointer hover:bg-card/85 transition-colors"
                  data-testid="add-item-dropzone"
                  onClick={pickFilesWithMemory}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleFiles(e.dataTransfer.files);
                  }}
                >
                  <div className="h-14 w-14 rounded-full bg-accent-beige flex items-center justify-center mb-3">
                    <Eye className="h-6 w-6 text-primary-brand" />
                  </div>
                  <h6 className="text-[20px] text-dark-brand font-bold max-[480px]:text-[16px]">
                    {t("addItem.dropzoneTitle", {
                      defaultValue: "Add photos of your clothes",
                    })}
                  </h6>
                  <p className="text-[14px] text-text-brand font-bold mt-1 max-w-md">
                    {t("addItem.dropzoneBody", {
                      defaultValue:
                        "Take a photo, upload from your device, or paste from clipboard (Ctrl+V). JPG, PNG, and HEIC are supported.",
                    })}
                  </p>
                  <div
                    className="mt-5 flex flex-wrap items-center justify-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      type="button"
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
                      onClick={openCamera}
                      data-testid="add-item-open-camera-button"
                    >
                      <Camera className="h-4 w-4" />{" "}
                      {t("addItem.takePhoto", { defaultValue: "Take photo" })}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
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
                      onClick={pickFilesWithMemory}
                      data-testid="add-item-pick-files-button"
                    >
                      <Upload className="h-4 w-4" />{" "}
                      {t("addItem.uploadPhotos", {
                        defaultValue: "Upload photos",
                      })}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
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
                      onClick={() => setIsUrlModalOpen(true)}
                      data-testid="add-item-url-button"
                    >
                      <Link2 className="h-4 w-4" />{" "}
                      {t("addItem.uploadUrl", { defaultValue: "URL" })}
                    </Button>
                    <Button
                      type="button"
                      className="group h-12 w-12 rounded-full bg-accent-beige flex items-center justify-center hover:text-white"
                      onClick={openScanner}
                      title={t("dpp.nav.scanLabel")}
                      aria-label={t("dpp.nav.scanLabel")}
                      data-testid="add-item-scan-dpp-button"
                    >
                      <QrCode className="h-6 w-6 text-primary-brand group-hover:text-white transition-colors " />
                    </Button>
                  </div>

                  {/* Bottom badge + subtitle section — redesigned */}
                  <div
                    className="mt-5 flex items-center justify-center gap-2 max-w-md mx-auto rounded-full border border-border bg-accent-beige px-4 py-2 max-[480px]:flex-wrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Badge
                      variant="outline"
                      className="shrink-0 rounded-full border-[hsl(var(--accent))] bg-primary-shadow text-primary-brand font-medium px-2.5 py-0.5 text-[11px] tracking-wide"
                    >
                      {t("dpp.addItem.tileBadge")}
                    </Badge>
                    <span className="text-[12px] text-text-brand font-bold text-left">
                      {t("dpp.addItem.tileSubtitle")}
                    </span>
                  </div>
                </div>
              </TabsContent>
              <TabsContent
                value="import"
                className="mt-0 focus-visible:ring-0 focus-visible:ring-offset-0"
              >
                <div
                  className="w-full border-2 border-dashed border-border rounded-[12px] p-10 max-[480px]:p-5 bg-white flex flex-col items-center text-center cursor-pointer hover:bg-card/85 transition-colors"
                  data-testid="add-item-digital-import-pane"
                >
                  {!importFile ? (
                    <>
                      <div className="h-14 w-14 rounded-full bg-accent-beige flex items-center justify-center mb-3">
                        <Sparkles className="h-6 w-6 text-primary-brand" />
                      </div>
                      <h6 className="text-[20px] text-dark-brand font-bold max-[480px]:text-[16px]">
                        {t("addItem.import.title", {
                          defaultValue: "Digital Receipt & Email Import",
                        })}
                      </h6>
                      <p className="text-[14px] text-text-brand font-bold mt-2 mb-5 max-w-lg">
                        {t("addItem.import.body", {
                          defaultValue:
                            "Paste the text of a digital receipt, order confirmation email, or store invoice. Our parser will instantly extract brand, price, size, and category details.",
                        })}
                      </p>
                      {/* Import Mode Selector */}
                      <div className="flex items-center gap-1.5 p-1 bg-primary-shadow rounded-full mb-6 max-w-sm w-full border border-border/40">
                        <button
                          type="button"
                          onClick={() => {
                            setImportMode("text");
                            setImportFile(null);
                          }}
                          className={`flex-1 py-2 px-3 rounded-lg text-[12px] font-bold transition-all duration-200 ${importMode === "text"
                            ? "bg-white text-primary-brand shadow-sm"
                            : "text-text-brand hover:text-primary-brand"
                            }`}
                        >
                          {t("addItem.import.modes.text", {
                            defaultValue: "Paste Text",
                          })}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setImportMode("file");
                            setReceiptText("");
                          }}
                          className={`flex-1 py-2 px-3 rounded-lg text-[12px] font-bold transition-all duration-200 ${importMode === "file"
                            ? "bg-white text-primary-brand shadow-sm"
                            : "text-text-brand hover:text-primary-brand"
                            }`}
                        >
                          {t("addItem.import.modes.file", {
                            defaultValue: "Upload File",
                          })}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setImportMode("url");
                            setImportFile(null);
                            setReceiptText("");
                          }}
                          className={`flex-1 py-2 px-3 rounded-lg text-[12px] font-bold transition-all duration-200 ${importMode === "url"
                            ? "bg-white text-primary-brand shadow-sm"
                            : "text-text-brand hover:text-primary-brand"
                            }`}
                        >
                          {t("addItem.import.modes.url", {
                            defaultValue: "Web Link",
                          })}
                        </button>
                      </div>
                      <div className="w-full max-w-lg mb-6 min-h-[160px] flex flex-col justify-center">
                        {importMode === "text" && (
                          <Textarea
                            value={receiptText}
                            onChange={(e) => setReceiptText(e.target.value)}
                            placeholder={t("addItem.import.placeholder", {
                              defaultValue:
                                "Paste order confirmation email or receipt text here...\n\nExample:\nOrder Date: June 15, 2026\nMerchant: Zara\n1x Cotton Poplin Shirt - Blue - Size M - $49.90",
                            })}
                            className="
                            w-full rounded-[8px]
                            border border-gray-200
                            bg-white
                            text-sm text-gray-900
                            shadow-none outline-none
                            placeholder:text-gray-400
                            focus:border-primary-brand
                            focus:outline-none
                            focus:ring-0
                            focus-visible:outline-none
                            focus-visible:ring-0
                            min-h-[160px] transition-all duration-300 resize-y p-4"
                            disabled={isExtracting}
                          />
                        )}
                        {importMode === "file" && (
                          <div
                            onClick={() =>
                              openReceiptPicker({
                                accept: [
                                  {
                                    description: "Images",
                                    accept: { "image/*": [] },
                                  },
                                  {
                                    description: "Documents",
                                    accept: {
                                      "application/pdf": [".pdf"],
                                      "text/plain": [".txt"],
                                      "text/html": [".html", ".htm"],
                                      "text/csv": [".csv"],
                                      "application/json": [".json"],
                                      "application/rtf": [".rtf"],
                                    },
                                  },
                                ],
                                multiple: false,
                                fallbackInputRef: receiptFileInputRef,
                                onFiles: ([file]) => {
                                  // Synthesise a fake event to reuse the existing handler
                                  const dt = new DataTransfer();
                                  dt.items.add(file);
                                  handleImportFileChange({
                                    target: { files: dt.files },
                                  });
                                },
                              })
                            }
                            className="border-2 border-dashed border-border hover:border-primary-brand hover:bg-accent-beige rounded-[12px] p-6 flex flex-col items-center justify-center cursor-pointer transition-smooth duration-300 group min-h-[160px]"
                          >
                            <input
                              type="file"
                              ref={receiptFileInputRef}
                              accept="image/*, application/pdf, text/plain, text/html, text/csv, application/json, application/rtf, .txt, .html, .htm, .csv, .json, .rtf, .doc, .docx"
                              onChange={handleImportFileChange}
                              className="sr-only"
                            />
                            <Upload className="h-8 w-8 text-text-brand group-hover:text-primary-brand mb-2 transition-colors" />
                            <div className="text-[16px] font-bold text-dark-brand mb-1">
                              {t("addItem.import.fileDropzoneTitle", {
                                defaultValue:
                                  "Drag & drop your receipt or invoice",
                              })}
                            </div>
                            <div className="text-[14px] text-text-brand font-semibold">
                              {t("addItem.import.fileDropzoneBody", {
                                defaultValue:
                                  "Supports image, PDF, text, JSON, and document files",
                              })}
                            </div>
                          </div>
                        )}
                        {importMode === "url" && (
                          <Input
                            type="url"
                            value={importUrl}
                            onChange={(e) => setImportUrl(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && importUrl.trim() && !isExtracting) {
                                if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
                                e.preventDefault();
                                handleExtractReceipt();
                              }
                            }}
                            placeholder={t("addItem.import.urlPlaceholder", {
                              defaultValue:
                                "Enter receipt URL (e.g., https://zara.com/orders/...)",
                            })}
                            className=" h-11 w-full rounded-[8px]
                                        border border-gray-200
                                        bg-white
                                        text-sm text-gray-900
                                        shadow-none outline-none
                                        placeholder:text-gray-400
                                        focus:border-primary-brand
                                        focus:outline-none
                                        focus:ring-0
                                        focus-visible:outline-none
                                        focus-visible:ring-0"
                            disabled={isExtracting}
                          />
                        )}
                      </div>
                    </>
                  ) : (
                    /* Document Preview & Selector Container */
                    <div className="w-full flex flex-col items-center">
                      <div className="text-sm font-bold mb-4 flex items-center justify-between w-full">
                        <span className="flex items-center gap-1.5">
                          <FileText className="h-4 w-4 text-primary-brand" />
                          {t("addItem.import.previewTitle", {
                            defaultValue: "Receipt Preview",
                          })}
                        </span>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={handleCancelDocument}
                            className="text-text-brand hover:text-dark-brand hover:bg-transparent flex items-center gap-1"
                            data-testid="add-item-change-file-button"
                          >
                            <ArrowLeft className="h-3 w-3" />
                            {t("addItem.import.changeDocument", {
                              defaultValue: "Change File",
                            })}
                          </Button>
                        </div>
                      </div>

                      {/* Selector Container */}
                      <div className="max-w-sm w-full border border-border rounded-[12px] mb-[20px]">
                        <div className="relative aspect-[4/3] selector-container select-none">
                          {/* The Preview Content */}
                          {receiptText ? (
                            // Text block (either pasted, text file, or OCR'd text)
                            <div className="w-full h-auto rounded-[12px] p-4 text-text-brand bg-primary-shadow font-semibold text-[12px] text-left whitespace-pre-wrap leading-normal pointer-events-none">
                              {receiptText}
                            </div>
                          ) : importFile &&
                            importFile.type.startsWith("image/") &&
                            imagePreviewUrl ? (
                            <img
                              src={imagePreviewUrl}
                              alt={t("addItem.receiptPreviewAlt", {
                                defaultValue: "Receipt Preview",
                              })}
                              className="w-full h-full object-contain pointer-events-none"
                            />
                          ) : importFile &&
                            importFile.type === "application/pdf" &&
                            imagePreviewUrl ? (
                            <object
                              data={imagePreviewUrl}
                              type="application/pdf"
                              className="w-full h-[2000px] border-0 pointer-events-none"
                            >
                              <iframe
                                src={imagePreviewUrl}
                                className="w-full h-[2000px] border-0 pointer-events-none"
                                title={t("addItem.pdfPreviewTitle", {
                                  defaultValue: "PDF Preview",
                                })}
                              />
                            </object>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  )}
                  {!importFile && (
                    <div className="flex justify-center w-full">
                      <Button
                        type="button"
                        onClick={handleExtractReceipt}
                        disabled={
                          isExtracting ||
                          (importMode === "text" && !receiptText.trim()) ||
                          (importMode === "url" && !importUrl.trim())
                        }
                        className=" h-auto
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
                                    disabled:transform-none 
                                    disabled:opacity-50"
                        data-testid="extract-receipt-button"
                      >
                        {isExtracting ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {t("addItem.import.extracting", {
                              defaultValue: "Extracting...",
                            })}
                          </>
                        ) : (
                          <>
                            <Sparkles className="h-4 w-4" />
                            {t("addItem.import.extractButton", {
                              defaultValue: "Extract Items",
                            })}
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                  {/* Extracted Ingestion List */}
                  {extractedItems.length > 0 && (
                    <div className="w-full flex flex-col mt-8 border-t border-border/40 pt-6 text-left">
                      {/* Header */}
                      <h4 className="font-display text-base font-semibold mb-4 flex items-center justify-between">
                        <span>
                          {t("addItem.import.extractedListTitle", {
                            defaultValue: "Parsed Receipt Items",
                          })}
                        </span>

                        <span className="text-xs text-text-brand">
                          {extractedItems.filter((i) => i.selected).length} /{" "}
                          {extractedItems.length}{" "}
                          {t("addItem.import.selected", {
                            defaultValue: "selected",
                          })}
                        </span>
                      </h4>

                      {/* Items */}
                      <div className="space-y-4 max-h-[500px] overflow-y-auto pe-1 scrollbar-thin">
                        {extractedItems.map((item) => (
                          <div
                            key={item.id}
                            className={cn(
                              "p-4 rounded-2xl border flex flex-col md:flex-row gap-4 transition-all duration-300 relative",
                              item.selected
                                ? "border-border bg-card"
                                : "border-border/30 bg-card/20 opacity-60",
                            )}
                          >
                            {/* Checkbox */}
                            <div className="absolute top-4 left-4 md:static flex items-center justify-center">
                              <input
                                type="checkbox"
                                checked={item.selected}
                                onChange={() => handleToggleItemSelect(item.id)}
                                className="h-4 w-4 rounded border-border text-[hsl(var(--accent))] focus:ring-[hsl(var(--accent))]"
                              />
                            </div>

                            {/* Image */}
                            <div className="relative w-20 h-24 bg-secondary/10 rounded-xl overflow-hidden shrink-0 border border-border/40 flex items-center justify-center self-center">
                              {item.base64Image ? (
                                <img
                                  src={item.base64Image}
                                  alt={item.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="flex flex-col items-center justify-center p-2 text-center text-[10px] text-text-brand/60">
                                  <Shirt className="h-6 w-6 opacity-30 mb-1" />
                                  <span>
                                    {t("addItem.import.noImage", {
                                      defaultValue: "No Image",
                                    })}
                                  </span>
                                </div>
                              )}
                            </div>

                            {/* Details */}
                            <div className="flex-1 min-w-0 grid grid-cols-2 gap-3 pt-6 md:pt-0">
                              <div className="col-span-2">
                                <Label className="text-[10px] text-text-brand uppercase tracking-wider font-semibold">
                                  {t("addItem.import.fieldTitle", {
                                    defaultValue: "Title",
                                  })}
                                </Label>

                                <Input
                                  value={item.name}
                                  onChange={(e) =>
                                    handleEditItemField(
                                      item.id,
                                      "name",
                                      e.target.value,
                                    )
                                  }
                                  className="h-9 rounded-lg text-xs"
                                />
                              </div>

                              <div>
                                <Label className="text-[10px] text-text-brand uppercase tracking-wider font-semibold">
                                  {t("addItem.import.fieldBrand", {
                                    defaultValue: "Brand",
                                  })}
                                </Label>

                                <Input
                                  value={item.brand}
                                  onChange={(e) =>
                                    handleEditItemField(
                                      item.id,
                                      "brand",
                                      e.target.value,
                                    )
                                  }
                                  className="h-9 rounded-lg text-xs"
                                />
                              </div>

                              <div>
                                <Label className="text-[10px] text-text-brand uppercase tracking-wider font-semibold">
                                  {t("addItem.import.fieldPrice", {
                                    defaultValue: "Price ($)",
                                  })}
                                </Label>

                                <Input
                                  type="number"
                                  step="0.01"
                                  value={item.price_cents / 100}
                                  onChange={(e) =>
                                    handleEditItemField(
                                      item.id,
                                      "price_cents",
                                      Math.round(Number(e.target.value) * 100),
                                    )
                                  }
                                  className="h-9 rounded-lg text-xs"
                                />
                              </div>
                            </div>

                            {/* Actions */}
                            <div className="flex flex-row md:flex-col justify-center gap-2 border-t md:border-t-0 md:border-s border-border/30 pt-3 md:pt-0 md:ps-4 min-w-[120px]">
                              {/* Attach Photo */}
                              <Button
                                variant="outline"
                                size="xs"
                                type="button"
                                onClick={() =>
                                  triggerFileForExtractedItem(item.id)
                                }
                                className="flex-1 md:flex-initial rounded-lg text-[10px] font-semibold h-8 flex items-center justify-center gap-1.5"
                              >
                                <Plus className="h-3 w-3" />

                                {t("addItem.import.attachPhoto", {
                                  defaultValue: "Attach Photo",
                                })}
                              </Button>

                              {/* Closet Link */}
                              {item.closetItem ? (
                                <div className="flex flex-col items-center gap-1 mt-0.5">
                                  <button
                                    type="button"
                                    title={item.closetItem.title}
                                    onClick={() =>
                                      setClosetItemDetailPane(item.closetItem)
                                    }
                                    className="relative w-16 h-16 rounded-xl overflow-hidden border-2 border-[hsl(var(--accent))] shadow-md hover:scale-105 active:scale-95 transition-transform bg-secondary/20 flex items-center justify-center cursor-pointer"
                                  >
                                    {bestImageUrl(item.closetItem) ||
                                      item.closetItem.clean_image_url ||
                                      item.closetItem.thumbnail_data_url ||
                                      item.closetItem.original_image_url ? (
                                      <img
                                        src={
                                          resolveMediaUrl(
                                            bestImageUrl(item.closetItem) ||
                                            item.closetItem.clean_image_url ||
                                            item.closetItem.thumbnail_data_url ||
                                            item.closetItem.original_image_url
                                          )
                                        }
                                        alt={item.closetItem.title}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <Shirt className="h-6 w-6 text-[hsl(var(--accent))]/60" />
                                    )}

                                    <span className="absolute inset-0 flex items-end justify-center pb-1 bg-gradient-to-t from-black/50 to-transparent">
                                      <span className="text-[8px] font-bold text-white leading-none text-center px-0.5 truncate max-w-full">
                                        {t("addItem.import.linked", {
                                          defaultValue: "Linked",
                                        })}
                                      </span>
                                    </span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      openSelectClosetItemModal(item.id)
                                    }
                                    className="text-[8px] text-text-brand hover:text-foreground border-0 bg-transparent cursor-pointer underline underline-offset-1"
                                  >
                                    {t("addItem.import.change", {
                                      defaultValue: "Change",
                                    })}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleUnlinkItem(item.id)}
                                    className="text-[8px] text-rose-500 hover:text-rose-700 border-0 bg-transparent cursor-pointer"
                                  >
                                    {t("addItem.import.unlink", {
                                      defaultValue: "Unlink",
                                    })}
                                  </button>
                                </div>
                              ) : (
                                <Button
                                  variant="outline"
                                  size="xs"
                                  type="button"
                                  onClick={() =>
                                    openSelectClosetItemModal(item.id)
                                  }
                                  className="flex-1 md:flex-initial rounded-lg text-[10px] font-semibold h-8 flex items-center justify-center gap-1.5"
                                >
                                  <Folder className="h-3 w-3" />

                                  {t("addItem.import.linkCloset", {
                                    defaultValue: "Link Closet",
                                  })}
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Bottom Actions */}
                      <div className="flex justify-end gap-3 mt-6">
                        <Button
                          variant="outline"
                          type="button"
                          onClick={() => setExtractedItems([])}
                          className="rounded-xl px-5 h-11 text-sm font-semibold"
                        >
                          {t("addItem.import.clearList", {
                            defaultValue: "Clear List",
                          })}
                        </Button>

                        <Button
                          type="button"
                          onClick={handleSaveExtractedItems}
                          disabled={
                            saving || !extractedItems.some((i) => i.selected)
                          }
                          className="rounded-xl px-6 h-11 bg-brand text-brand-foreground hover:bg-brand/90 font-semibold shadow-sm flex items-center gap-2"
                        >
                          {saving ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              {t("addItem.import.saving", {
                                defaultValue: "Saving…",
                              })}
                            </>
                          ) : (
                            <>
                              <Check className="h-4 w-4" />
                              {t("addItem.import.saveIngest", {
                                defaultValue: "Save & Ingest Items",
                              })}
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Hidden file input for item attachment */}
                  <input
                    type="file"
                    ref={itemImageInputRef}
                    accept="image/*"
                    onChange={handleItemImageChange}
                    className="sr-only"
                  />

                  {/* Select Closet Item Dialog */}
                  <Dialog
                    open={closetModalOpen}
                    onOpenChange={setClosetModalOpen}
                  >
                    <DialogContent className="sm:max-w-[425px]">
                      <DialogHeader>
                        <DialogTitle>
                          {t("addItem.import.selectClosetItem", {
                            defaultValue: "Link to Closet Item",
                          })}
                        </DialogTitle>
                        <DialogDescription>
                          {t("addItem.import.selectClosetItemDesc", {
                            defaultValue:
                              "Select an existing item in your closet to update its price and brand details.",
                          })}
                        </DialogDescription>
                      </DialogHeader>

                      <div className="space-y-4 py-2">
                        <Input
                          type="search"
                          placeholder={t("common.search", {
                            defaultValue: "Search closet...",
                          })}
                          value={closetSearch}
                          onChange={(e) => setClosetSearch(e.target.value)}
                          className="rounded-xl border-border focus-visible:ring-[hsl(var(--accent))]"
                        />

                        <ScrollArea className="h-[250px] pr-2">
                          <div className="space-y-2">
                            {closetItemsFiltered.map((it) => (
                              <div
                                key={it.id}
                                onClick={() => handleLinkItem(it)}
                                className="flex items-center gap-3 p-2 rounded-xl border border-border/60 hover:border-[hsl(var(--accent))] hover:bg-secondary/40 cursor-pointer transition-colors"
                              >
                                <div className="w-10 h-10 rounded-lg bg-secondary/20 overflow-hidden shrink-0 border border-border/40 flex items-center justify-center">
                                  {it.thumbnail_data_url ||
                                    bestImageUrl(it) ||
                                    it.clean_image_url ||
                                    it.original_image_url ? (
                                    <img
                                      src={
                                        resolveMediaUrl(
                                          it.thumbnail_data_url ||
                                          bestImageUrl(it) ||
                                          it.clean_image_url ||
                                          it.original_image_url
                                        )
                                      }
                                      alt={it.title}
                                      loading="lazy"
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <Shirt className="h-5 w-5 text-text-brand" />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-semibold text-foreground truncate">
                                    {it.title}
                                  </div>
                                  <div className="text-[10px] text-text-brand truncate">
                                    {it.brand ||
                                      t("addItem.genericBrand", {
                                        defaultValue: "Generic",
                                      })}{" "}
                                    · {labelForCategory(it.category, t) || it.category}
                                  </div>
                                </div>
                              </div>
                            ))}
                            {closetItemsFiltered.length === 0 && (
                              <div className="text-center py-8 text-xs text-text-brand">
                                {t("addItem.import.noMatchingItems", {
                                  defaultValue: "No closet items found.",
                                })}
                              </div>
                            )}
                          </div>
                        </ScrollArea>
                      </div>
                    </DialogContent>
                  </Dialog>

                  {/* Closet Item Detail Pane */}
                  <Dialog
                    open={!!closetItemDetailPane}
                    onOpenChange={(open) => {
                      if (!open) setClosetItemDetailPane(null);
                    }}
                  >
                    <DialogContent className="sm:max-w-[380px] p-0 overflow-hidden rounded-2xl">
                      {closetItemDetailPane && (
                        <>
                          {/* Image */}
                          <div className="w-full aspect-[3/4] bg-secondary/20 relative overflow-hidden">
                            {bestImageUrl(closetItemDetailPane) ||
                              closetItemDetailPane.clean_image_url ||
                              closetItemDetailPane.thumbnail_data_url ||
                              closetItemDetailPane.original_image_url ? (
                              <img
                                src={
                                  resolveMediaUrl(
                                    bestImageUrl(closetItemDetailPane) ||
                                    closetItemDetailPane.clean_image_url ||
                                    closetItemDetailPane.thumbnail_data_url ||
                                    closetItemDetailPane.original_image_url
                                  )
                                }
                                alt={closetItemDetailPane.title}
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <Shirt className="h-20 w-20 text-text-brand/30" />
                              </div>
                            )}
                            {/* Gradient overlay */}
                            <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background/90 to-transparent pointer-events-none" />
                          </div>
                          {/* Details */}
                          <div className="px-5 pb-5 pt-3 space-y-2">
                            <h3 className="font-display font-semibold text-base text-foreground leading-tight">
                              {closetItemDetailPane.title}
                            </h3>
                            <div className="flex flex-wrap gap-2">
                              {closetItemDetailPane.brand && (
                                <span className="text-[11px] bg-secondary px-2 py-0.5 rounded-full text-text-brand font-medium">
                                  {closetItemDetailPane.brand}
                                </span>
                              )}
                              {closetItemDetailPane.category && (
                                <span className="text-[11px] bg-secondary px-2 py-0.5 rounded-full text-text-brand font-medium">
                                  {closetItemDetailPane.category}
                                </span>
                              )}
                              {closetItemDetailPane.size && (
                                <span className="text-[11px] bg-secondary px-2 py-0.5 rounded-full text-text-brand font-medium">
                                  {t("addItem.sizeChipLabel", {
                                    size: closetItemDetailPane.size,
                                    defaultValue: "Size {{size}}",
                                  })}
                                </span>
                              )}
                              {closetItemDetailPane.color && (
                                <span className="text-[11px] bg-secondary px-2 py-0.5 rounded-full text-text-brand font-medium">
                                  {closetItemDetailPane.color}
                                </span>
                              )}
                            </div>
                            {closetItemDetailPane.price_cents > 0 && (
                              <p className="text-sm font-semibold text-[hsl(var(--accent))]">
                                $
                                {(
                                  closetItemDetailPane.price_cents / 100
                                ).toFixed(2)}
                              </p>
                            )}
                          </div>
                        </>
                      )}
                    </DialogContent>
                  </Dialog>
                </div>
              </TabsContent>
            </Tabs>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3 bg-white rounded-[12px] p-5">
                <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                  <div className="flex items-center gap-2 bg-secondary/30 px-3 py-1.5 rounded-xl border border-border/50">
                    <input
                      type="checkbox"
                      id="quick-confirm-mode"
                      checked={quickConfirm}
                      onChange={(e) => setQuickConfirm(e.target.checked)}
                      className="sr-only peer"
                      data-testid="quick-confirm-toggle"
                    />
                    <label
                      htmlFor="quick-confirm-mode"
                      className="relative w-8 h-4 bg-muted peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-[hsl(var(--accent))] cursor-pointer"
                    />
                    <label
                      htmlFor="quick-confirm-mode"
                      className="text-xs font-semibold cursor-pointer select-none text-foreground flex items-center gap-1.5"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[hsl(var(--accent))]" />
                      {t("addItem.quickConfirmMode", {
                        defaultValue: "Quick Confirm Mode",
                      })}
                    </label>
                  </div>
                </div>
                <div className="flex items-center gap-2 justify-end flex-wrap">
                  <Button
                    type="button"
                    size="sm"
                    className=" h-auto
                                rounded-full
                                border-0
                                bg-[var(--primary-color)]
                                px-4
                                py-2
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
                    onClick={openCamera}
                    data-testid="add-item-camera-more-button"
                  >
                    <Camera className="h-4 w-4" />
                    {t("addItem.takePhoto")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className=" h-auto
                                rounded-full
                                border
                                border-black/10
                                bg-white
                                px-4
                                py-2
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
                    onClick={pickFilesWithMemory}
                    data-testid="add-item-upload-more-button"
                  >
                    <Plus className="h-4 w-4" />
                    {t("addItem.addPhotos")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className=" h-auto
                                rounded-full
                                border
                                border-black/10
                                bg-white
                                px-4
                                py-2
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
                    onClick={() => setIsUrlModalOpen(true)}
                    data-testid="add-item-url-more-button"
                  >
                    <Link2 className="h-4 w-4" />
                    {t("addItem.uploadUrl", { defaultValue: "URL" })}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="group h-9 w-9 rounded-full bg-accent-beige flex items-center justify-center hover:text-white"
                    onClick={openScanner}
                    title={t("dpp.nav.scanLabel")}
                    aria-label={t("dpp.nav.scanLabel")}
                    data-testid="add-item-scan-dpp-more-button"
                  >
                    <QrCode className="h-6 w-6 text-primary-brand group-hover:text-white transition-colors" />
                  </Button>
                  {(cards.length > 0 || !!bgBatch) && (
                    <div className="flex items-center gap-2" data-testid="add-item-action-bar">
                      <Button
                        type="button"
                        variant="default"
                        onClick={() => handleOpen3DPreview()}
                        disabled={!cards.some((c) => c.previewUrl || c.reconstructedUrl)}
                        className="group h-auto rounded-full border border-[#111315] dark:border-white/20 !bg-[#111315] px-3.5 py-2 text-sm font-semibold !text-white shadow-sm transition-all hover:!bg-[var(--primary-color)] hover:!border-[var(--primary-color)] disabled:opacity-50 flex items-center gap-1.5"
                        data-testid="add-item-3d-tryon-btn"
                        title={t("dressingRoom.tryOn3D", { defaultValue: "Try on in 3D" })}
                      >
                        <Box className="h-4 w-4 text-sky-400 group-hover:text-sky-300 transition-colors" />
                        <span>{t("dressingRoom.title", { defaultValue: "3D Dressing Room" })}</span>
                      </Button>
                      <Button
                        onClick={saveAll}
                        disabled={
                          saving ||
                          !!bgBatch ||
                          // Patch M20.2 — Allow Save while some cards are still
                          // scanning (so the user can queue the batch); keep
                          // disabled while a previous queue is still draining
                          // (``pendingAutoSave``) to avoid re-entrant calls.
                          pendingAutoSave ||
                          (!cards.some((c) => c.status === "ready") &&
                            !cards.some((c) => c.status === "scanning"))
                        }
                        className=" h-auto
                                    rounded-full
                                    border-0
                                    bg-[var(--primary-color)]
                                    px-4
                                    py-2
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
                        data-testid="add-item-save-all"
                      >
                        {saving || pendingAutoSave ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )}
                        {pendingAutoSave
                          ? t("addItem.saveAllPending", {
                            defaultValue: "Saving — waiting for analysis…",
                          })
                          : t("addItem.saveAll", { defaultValue: "Save" })}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
              <div
                className="grid grid-cols-1 lg:grid-cols-2 gap-4"
                data-testid="add-item-cards-grid"
              >
                {cards.map((card) => (
                  <ItemCard
                    key={card.id}
                    card={card}
                    onRetry={() => retryCard(card)}
                    onRemove={() => removeCard(card.id)}
                    onChange={(patch) => updateField(card.id, patch)}
                    onCardPatch={(patch) => patchCard(card.id, patch)}
                    quickConfirm={quickConfirm}
                    onOpen3D={handleOpen3DPreview}
                  />
                ))}
              </div>
            </>
          )}
          <DppScanner
            open={scanOpen}
            onOpenChange={setScanOpen}
            onDecoded={handleScanDecoded}
          />
        </div>
        {/* 3D Dressing Room Modal */}
        {is3DPreviewOpen && (
          <Suspense fallback={null}>
            <DressingRoom3D
              open={is3DPreviewOpen}
              isOpen={is3DPreviewOpen}
              onOpenChange={(v) => !v && setIs3DPreviewOpen(false)}
              onClose={() => setIs3DPreviewOpen(false)}
              outfitItems={preview3DItems}
              garments={preview3DItems}
              focusedSlot={Object.keys(preview3DItems)[0] || 'top'}
              profile={user?.profile || user || {}}
              sex={user?.gender || user?.sex || 'female'}
              skinColor={user?.skin_tone}
              hair={user?.hair}
              shapeParams={user?.avatar_shape_params || {}}
              measurements={user?.body_measurements || user?.measurements}
            />
          </Suspense>
        )}
      </section>
    </>
  );
}

/* -------------------- item card -------------------- */
function DrapedClothSwitcher({ fields, onChange, disabled }) {
  const { t } = useTranslation();
  const active = detectDrapedClothType(fields);
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-muted/40 px-3 py-2"
      data-testid="draped-cloth-switcher"
    >
      <span className="text-[11px] font-semibold text-text-brand me-1">
        {t("addItem.drapedCloth.label", { defaultValue: "Wear as" })}
      </span>
      <div className="flex flex-wrap items-center gap-1.5" role="group">
        {DRAPED_CLOTH_TYPES.map((type) => {
          const isActive = active === type;
          const fallback =
            type === "hijab" ? "Hijab" : type === "shawl" ? "Shawl" : "Scarf";
          const label = t(`addItem.drapedCloth.${type}`, {
            defaultValue: fallback,
          });
          return (
            <button
              key={type}
              type="button"
              disabled={disabled}
              aria-pressed={isActive}
              data-testid={`draped-cloth-pill-${type}`}
              onClick={() => onChange(buildDrapedClothPatch(fields, type, t))}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
                isActive
                  ? "bg-primary-brand text-white shadow-sm"
                  : "bg-white text-dark-brand border border-border hover:bg-secondary",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ItemCard({
  card,
  onRetry,
  onRemove,
  onChange,
  onCardPatch,
  quickConfirm,
  onOpen3D,
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isFree } = useTierLimits();
  const { fields, status, progress, previewUrl, error } = card;
  const isBusy = status === "scanning";
  const saved = status === "saved";
  const hasReconstruction = !!(
    card.reconstructedUrl && card.reconstructionMeta
  );
  const showingReconstructed = hasReconstruction && card.useReconstructed;

  const isQuotaError = !!(
    error &&
    (error.toLowerCase().includes("credit") ||
      error.toLowerCase().includes("quota") ||
      error.toLowerCase().includes("limit") ||
      error.toLowerCase().includes("exhausted"))
  );

  const [sections, setSections] = useState({
    basic: true,
    styling: false,
    care: false,
  });

  const toggleSection = (sec) => {
    setSections((prev) => ({ ...prev, [sec]: !prev[sec] }));
  };

  return (
    <Card
      className={`rounded-[12px] shadow-sm overflow-hidden ${saved ? "opacity-75" : ""}`}
      data-testid="add-item-card"
    >
      <CardContent>
        <div className="grid grid-cols-1 md:grid-cols-[350px_1fr] gap-0 bg-white">
          {/* Photo + scanning */}
          <div className="relative">
            <div
              className={`aspect-[3/4] bg-white md:aspect-auto md:h-full w-full ${isBusy ? "scanning" : ""}`}
              data-testid="add-item-card-photo"
            >
              <img
                src={previewUrl}
                alt={
                  fields.name ||
                  fields.title ||
                  t("addItem.pendingGarmentAlt", {
                    defaultValue: "Pending garment",
                  })
                }
                className={cn(
                  "w-full h-full",
                  showingReconstructed || card.cropMime === "image/png"
                    ? "object-contain"
                    : "object-cover",
                )}
              />
            </div>
            {hasReconstruction && !isBusy && (
              <div
                className="absolute top-2 start-2 inline-flex items-center gap-1.5 rounded-full bg-background/90 backdrop-blur border border-border px-2 py-1 text-[10px] font-semibold"
                data-testid="add-item-repaired-badge"
              >
                <Wand2 className="h-3 w-3 text-[hsl(var(--accent))]" />
                {showingReconstructed
                  ? t("itemDetail.repair.showingRepaired")
                  : t("itemDetail.repair.showingOriginal")}
              </div>
            )}
            {hasReconstruction && !isBusy && (
              <button
                type="button"
                onClick={() =>
                  onCardPatch?.({
                    useReconstructed: !showingReconstructed,
                    previewUrl: showingReconstructed
                      ? card.originalCropUrl
                      : card.reconstructedUrl,
                  })
                }
                className="absolute top-2 end-2 inline-flex items-center gap-1 rounded-full bg-background/90 backdrop-blur border border-border px-2 py-1 text-[10px] font-medium hover:bg-secondary transition-colors"
                aria-label={
                  showingReconstructed
                    ? t("itemDetail.repair.ariaShowOriginal")
                    : t("itemDetail.repair.ariaShowRepaired")
                }
                data-testid="add-item-toggle-reconstruction"
              >
                {showingReconstructed ? (
                  <>
                    <RefreshCw className="h-3 w-3" />{" "}
                    {t("itemDetail.repair.toggleOriginal")}
                  </>
                ) : (
                  <>
                    <Wand2 className="h-3 w-3" />{" "}
                    {t("itemDetail.repair.toggleAI")}
                  </>
                )}
              </button>
            )}
            {/* 3D TRY-ON BUTTON */}
            {previewUrl && !isBusy && (
              <button
                type="button"
                onClick={() => onOpen3D?.(card)}
                className="group absolute bottom-2 end-2 z-20 inline-flex items-center gap-1.5 rounded-full bg-[#111315]/90 hover:bg-[var(--primary-color)] px-3 py-1.5 text-xs font-semibold text-white shadow-md backdrop-blur-md transition-all hover:scale-105 active:scale-95 border border-white/15 hover:border-[var(--primary-color)] cursor-pointer"
                title={t("dressingRoom.tryOn3D", { defaultValue: "Try on in 3D" })}
                aria-label={t("dressingRoom.tryOn3D", { defaultValue: "Try on in 3D" })}
                data-testid="draft-card-3d-btn"
              >
                <Box className="h-3.5 w-3.5 text-sky-400 group-hover:text-sky-300 transition-colors" />
                <span>{t("dressingRoom.title", { defaultValue: "3D Dressing Room" })}</span>
              </button>
            )}
            {isBusy && (
              <div
                className="absolute bottom-0 start-0 end-0 bg-background/95 backdrop-blur-md px-3 py-2.5 border-t border-border shadow-md transition-all"
                data-testid="add-item-scanning-overlay"
              >
                {card.scanStage === "mass_cataloging" ? (
                  <div className="text-[11px] font-semibold text-primary-brand flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                    <span>
                      {t("addItem.pipeline.stageCataloging", {
                        defaultValue: "Cataloging garments in photo…",
                      })}
                    </span>
                  </div>
                ) : card.scanStage === "mass_reconstructing" ? (
                  <div className="text-[11px] font-semibold text-primary-brand flex items-center gap-1.5">
                    <Wand2 className="h-3 w-3 animate-pulse shrink-0" />
                    <span>
                      {t("addItem.pipeline.stageReconstructing", {
                        completed: card.scanCompleted || 0,
                        total: card.scanTotal || 1,
                        defaultValue:
                          "Rebuilding studio cards ({{completed}}/{{total}})…",
                      })}
                    </span>
                  </div>
                ) : (
                  <ScanningPipeline variant="inline" />
                )}
                <Progress value={progress} className="h-1.5 mt-2" />
              </div>
            )}
            {status === "error" && !isBusy && (
              <div className="absolute bg-rose-50/95 text-rose-900 px-3 py-2 text-xs flex flex-col gap-1.5 border-t border-rose-200">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-rose-600" />
                  <span className="flex-1 font-medium">
                    {isQuotaError && isFree
                      ? t("common.upgradeToUse", {
                          feature: t("common.features.moreAiActions", { defaultValue: "more AI actions" }),
                          defaultValue: "Upgrade your plan to use more AI actions.",
                        })
                      : error ||
                      t("addItem.analyzeFailed", {
                        defaultValue: "Analysis failed",
                      })}
                  </span>
                </div>
                {isQuotaError ? (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 ps-6 text-[11px] font-semibold text-rose-800">
                    <button
                      type="button"
                      onClick={() => navigate("/pricing")}
                      className="px-2.5 py-1 rounded bg-rose-600 text-white font-bold hover:bg-rose-700 cursor-pointer transition-colors shadow-sm"
                    >
                      {t("addItem.upgradeTierLink", {
                        defaultValue: "Upgrade Tier",
                      })}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate("/me?open=ai-config")}
                      className="underline hover:text-rose-950 cursor-pointer text-[10px]"
                    >
                      {t("addItem.configureKeyLink", {
                        defaultValue: "Configure API Key",
                      })}
                    </button>
                  </div>
                ) : (
                  <div className="ps-6">
                    <button
                      onClick={onRetry}
                      className="underline font-bold shrink-0 hover:text-rose-950"
                      data-testid="add-item-retry"
                    >
                      {t("addItem.tryAgain", { defaultValue: "Try again" })}
                    </button>
                  </div>
                )}
              </div>
            )}
            {saved && (
              <div className="absolute inset-0 flex items-center justify-center bg-background/60 backdrop-blur-[2px]">
                <Badge className="bg-emerald-600 text-white">
                  {t("addItem.saved", { defaultValue: "Saved" })}
                </Badge>
              </div>
            )}
            {!saved && (
              <button
                type="button"
                onClick={onRemove}
                className="absolute top-2 end-2 h-8 w-8 rounded-full bg-background/80 backdrop-blur flex items-center justify-center hover:bg-background"
                aria-label={t("addItem.removePhoto", {
                  defaultValue: "Remove this photo",
                })}
                data-testid="add-item-remove"
              >
                <X className="h-4 w-4" />
              </button>
            )}
            {card.label && !isBusy && status !== "error" && (
              <div
                className="absolute top-2 start-2 max-w-[70%]"
                data-testid="add-item-detected-label"
              >
                <Badge
                  variant="outline"
                  className="bg-background/85 backdrop-blur text-[10px] capitalize border-border/60 flex items-center gap-1"
                >
                  <Sparkles className="h-2.5 w-2.5 text-[hsl(var(--accent))]" />
                  {formatDetectedGarmentLabel(card.label, t)}
                </Badge>
              </div>
            )}
            {card.polishStatus === "pending" && (
              <div className="absolute bottom-2 start-2">
                <Badge
                  variant="secondary"
                  className="bg-background/90 text-[10px] backdrop-blur border-border/60 flex items-center gap-1 text-text-brand"
                >
                  <Loader2 className="h-2.5 w-2.5 animate-spin text-[hsl(var(--accent))]" />
                  {t("item.polishingPhoto", {
                    defaultValue: "Polishing photo…",
                  })}
                </Badge>
              </div>
            )}
          </div>
          {/* Fields */}
          <div className="p-5">
            {quickConfirm ? (
              <div className="space-y-4" data-testid="quick-confirm-fields">
                {/* Item Name */}
                <div className="space-y-1">
                  <Label
                    htmlFor={`${card.id}-quick-name`}
                    className="caps-label text-text-brand"
                  >
                    {t("addItem.itemName", { defaultValue: "Item Name" })}
                  </Label>
                  <Input
                    id={`${card.id}-quick-name`}
                    value={fields.name || ""}
                    onChange={(e) => onChange({ name: e.target.value })}
                    placeholder={t("addItem.namePlaceholder", {
                      defaultValue: "e.g. Cotton Blue Shirt",
                    })}
                    disabled={saved}
                    data-testid="add-item-name"
                    className="font-display text-lg bg-transparent border-0 border-b rounded-none px-0 focus-visible:ring-0 focus-visible:border-[hsl(var(--accent))]"
                  />
                </div>
                {!isBusy && isDrapedClothCandidate(fields) && (
                  <DrapedClothSwitcher
                    fields={fields}
                    onChange={onChange}
                    disabled={saved}
                  />
                )}
                {/* Category, Brand, Size Grid */}
                <div className="grid grid-cols-3 gap-3">
                  {/* Category */}
                  <div className="space-y-1">
                    <Label
                      htmlFor={`${card.id}-quick-category`}
                      className="caps-label text-text-brand"
                    >
                      {t("addItem.category", { defaultValue: "Category" })}
                    </Label>
                    <Select
                      value={fields.category || ""}
                      onValueChange={(v) =>
                        onChange({ category: v === "__clear" ? "" : v })
                      }
                      disabled={saved}
                    >
                      <SelectTrigger
                        id={`${card.id}-quick-category`}
                        className="rounded-xl"
                        data-testid="add-item-category"
                      >
                        <SelectValue
                          placeholder={t("addItem.selectPlaceholder", {
                            defaultValue: "Select...",
                          })}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {CATEGORY_OPTIONS.map((o) => (
                          <SelectItem key={o} value={o}>
                            {labelForCategory(o, t)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Brand */}
                  <div className="space-y-1">
                    <Label
                      htmlFor={`${card.id}-quick-brand`}
                      className="caps-label text-text-brand"
                    >
                      {t("addItem.brand", { defaultValue: "Brand" })}
                    </Label>
                    <Input
                      id={`${card.id}-quick-brand`}
                      value={fields.brand || ""}
                      onChange={(e) => onChange({ brand: e.target.value })}
                      placeholder={t("addItem.brandPlaceholder", {
                        defaultValue: "e.g. Zara",
                      })}
                      disabled={saved}
                      data-testid="add-item-brand"
                      className="rounded-xl"
                    />
                  </div>

                  {/* Size */}
                  <div className="space-y-1">
                    <Label
                      htmlFor={`${card.id}-quick-size`}
                      className="caps-label text-text-brand"
                    >
                      {t("addItem.size", { defaultValue: "Size" })}
                    </Label>
                    <Input
                      id={`${card.id}-quick-size`}
                      value={fields.size || ""}
                      onChange={(e) => onChange({ size: e.target.value })}
                      placeholder={t("addItem.sizePlaceholder", {
                        defaultValue: "e.g. M",
                      })}
                      disabled={saved}
                      data-testid="add-item-size"
                      className="rounded-xl"
                    />
                  </div>
                </div>
                {/* Colors */}
                <WeightedList
                  idPrefix={card.id}
                  labelKey="addItem.color"
                  items={fields.colors}
                  onChange={(v) => onChange({ colors: v })}
                  placeholder={t("addItem.colorSlotPlaceholder", {
                    defaultValue: "Color name",
                  })}
                  disabled={saved}
                  testid="add-item-colors"
                />
              </div>
            ) : (
              <>
                {/* 1. Basic Info Section */}
                <div className="">
                  <button
                    type="button"
                    onClick={() => toggleSection("basic")}
                    className="w-full flex items-center justify-between p-3 bg-yellow-shadow mb-5 rounded-[8px] transition-colors text-start focus:outline-none"
                  >
                    <div className="flex-1 min-w-0 pe-2">
                      <span className="text-[12px] font-bold text-dark-brand">
                        {t("addItem.section.basic", {
                          defaultValue: "Basic Info",
                        })}
                      </span>
                      {!sections.basic && (
                        <div className="text-[12px] text-text-brand font-bold truncate">
                          {[
                            labelForCategory(fields.category, t) || fields.category,
                            fields.brand,
                            fields.size,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </div>
                      )}
                    </div>
                    {sections.basic ? (
                      <ChevronUp className="h-4 w-4 text-dark-brand" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-dark-brand" />
                    )}
                  </button>
                  <AnimatePresence initial={false}>
                    {sections.basic && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="space-y-4 overflow-hidden"
                      >
                        <NameCaption
                          idPrefix={card.id}
                          fields={fields}
                          onChange={onChange}
                          disabled={saved}
                        />
                        {!isBusy && isDrapedClothCandidate(fields) && (
                          <DrapedClothSwitcher
                            fields={fields}
                            onChange={onChange}
                            disabled={saved}
                          />
                        )}
                        <BasicTaxonomyGrid
                          idPrefix={card.id}
                          fields={fields}
                          onChange={onChange}
                          disabled={saved}
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
                {/* 2. Styling Details Section */}
                <div className="">
                  <button
                    type="button"
                    onClick={() => toggleSection("styling")}
                    className="w-full flex items-center justify-between p-3 bg-yellow-shadow mb-5 rounded-[8px] transition-colors text-start focus:outline-none"
                  >
                    <div className="flex-1 min-w-0 pe-2">
                      <span className="text-[12px] font-bold text-dark-brand">
                        {t("addItem.section.styling", {
                          defaultValue: "Styling Details",
                        })}
                      </span>
                      {!sections.styling && (
                        <div className="text-[12px] text-text-brand font-bold truncate">
                          {[
                            labelForGender(fields.gender, t) || fields.gender,
                            labelForDressCode(fields.dress_code, t) || fields.dress_code,
                            fields.season && fields.season.length
                              ? fields.season.map((s) => labelForSeason(s, t) || s).join("/")
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </div>
                      )}
                    </div>
                    {sections.styling ? (
                      <ChevronUp className="h-4 w-4 text-text-brand" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-text-brand" />
                    )}
                  </button>

                  <AnimatePresence initial={false}>
                    {sections.styling && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="space-y-4 overflow-hidden"
                      >
                        <StylingTaxonomyGrid
                          idPrefix={card.id}
                          fields={fields}
                          onChange={onChange}
                          disabled={saved}
                        />
                        <SeasonPicker
                          idPrefix={card.id}
                          fields={fields}
                          onChange={onChange}
                          disabled={saved}
                        />
                        <WeightedList
                          idPrefix={card.id}
                          labelKey="addItem.color"
                          items={fields.colors}
                          onChange={(v) => onChange({ colors: v })}
                          placeholder={t("addItem.colorSlotPlaceholder", {
                            defaultValue: "Color name",
                          })}
                          disabled={saved}
                          testid="add-item-colors"
                        />
                        <TagsEditor
                          idPrefix={card.id}
                          items={fields.tags}
                          onChange={(v) => onChange({ tags: v })}
                          disabled={saved}
                        />
                        <IntentSelector
                          idPrefix={card.id}
                          fields={fields}
                          onChange={onChange}
                          disabled={saved}
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
                {/* 3. Care & Repair Section */}
                <div className="">
                  <button
                    type="button"
                    onClick={() => toggleSection("care")}
                    className="w-full flex items-center justify-between p-3 bg-yellow-shadow mb-5 rounded-[8px] transition-colors text-start focus:outline-none"
                  >
                    <div className="flex-1 min-w-0 pe-2">
                      <span className="text-[12px] font-bold text-dark-brand">
                        {t("addItem.section.care", {
                          defaultValue: "Care & Repair",
                        })}
                      </span>
                      {!sections.care && (
                        <div className="text-[12px] text-text-brand font-bold truncate mt-0.5">
                          {[
                            labelForState(fields.state, t) || fields.state,
                            labelForCondition(fields.condition, t) || fields.condition,
                            labelForQuality(fields.quality, t) || fields.quality,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </div>
                      )}
                    </div>
                    {sections.care ? (
                      <ChevronUp className="h-4 w-4 text-text-brand" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-text-brand" />
                    )}
                  </button>

                  <AnimatePresence initial={false}>
                    {sections.care && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="space-y-4 overflow-hidden"
                      >
                        {fields.repair_advice && (
                          <div
                            className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 text-amber-900 text-xs"
                            data-testid="add-item-repair-advice"
                          >
                            <Wand2 className="h-4 w-4 mt-0.5 shrink-0" />
                            <div>
                              <div className="font-medium">
                                {t("addItem.repairTip", {
                                  defaultValue: "Repair tip",
                                })}
                              </div>
                              <div className="mt-0.5">
                                {fields.repair_advice}
                              </div>
                            </div>
                          </div>
                        )}
                        <QualityRow
                          idPrefix={card.id}
                          fields={fields}
                          onChange={onChange}
                          disabled={saved}
                        />
                        <WeightedList
                          idPrefix={card.id}
                          labelKey="addItem.material"
                          items={fields.fabric_materials}
                          onChange={(v) => onChange({ fabric_materials: v })}
                          placeholder={t("addItem.fabricSlotPlaceholder", {
                            defaultValue: "Fabric name",
                          })}
                          disabled={saved}
                          testid="add-item-fabrics"
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/* -------------------- sub-sections -------------------- */
function NameCaption({ idPrefix, fields, onChange, disabled }) {
  const { t } = useTranslation();
  return (
    <div className="">
      <div>
        <Label htmlFor={`${idPrefix}-name`}>{t("addItem.itemName")}</Label>
        <Input
          id={`${idPrefix}-name`}
          value={fields.name || ""}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder={t("addItem.namePlaceholder")}
          disabled={disabled}
          data-testid="add-item-name"
        />
      </div>
      <div>
        <Label htmlFor={`${idPrefix}-caption`}>{t("addItem.caption")}</Label>
        <Textarea
          id={`${idPrefix}-caption`}
          value={fields.caption || ""}
          onChange={(e) => onChange({ caption: e.target.value })}
          rows={2}
          placeholder={t("addItem.captionPlaceholder")}
          disabled={disabled}
          data-testid="add-item-caption"
        />
      </div>
    </div>
  );
}

function IntentSelector({ idPrefix, fields, onChange, disabled }) {
  const { t } = useTranslation();
  const intent = fields.marketplace_intent || "own";
  const showPriceInput = intent === "for_sale" || intent === "rent";
  // Only compute preview for 'for_sale' or 'rent'
  const priceCents = Number(fields.price_cents) || 0;
  const stripeFee = showPriceInput
    ? Math.round(priceCents * 0.029) + (priceCents > 0 ? 30 : 0)
    : 0;
  const netAfterStripe = Math.max(0, priceCents - stripeFee);
  const platformFee = Math.round(netAfterStripe * 0.07);
  const sellerNet = netAfterStripe - platformFee;

  return (
    <div className="rounded-[12px] border border-border p-3 bg-primary-shadow !mb-[20px]">
      <div className="flex items-center justify-between mb-2">
        <Label className="flex items-center gap-1 mb-0">
          <Tag className="!h-4 !w-4 text-primary-brand" /> {t("addItem.marketplaceIntent")}
        </Label>
        <Badge variant="outline" className="text-[10px] bg-white text-dark-brand border-border">
          {t("addItem.intent_own")}
        </Badge>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2"
        role="radiogroup"
        aria-label={t("addItem.marketplaceIntent")}
      >
        {INTENT_OPTIONS.map((o) => {
          const active = intent === o.value;
          const Icon = o.icon;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => onChange({ marketplace_intent: o.value })}
              data-testid={`add-item-intent-${o.value}`}
              className={`rounded-xl font-bold bg-primary-brand border px-2 py-2 text-[12px] flex items-center justify-center gap-1 transition-colors ${active
                ? `${o.tone} font-bold`
                : "bg-yellow-brand text-primary-brand hover:text-dark-brand border-border"
                }`}
            >
              <Icon className="h-3.5 w-3.5" />{labelForIntent(o.value, t)}
            </button>
          );
        })}
      </div>
      {showPriceInput && (
        <div
          className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3"
          data-testid="add-item-fee-preview"
        >
          <div>
            <Label
              htmlFor={`${idPrefix}-price`}
            >
              {intent === "rent"
                ? `${t("addItem.priceDaily", { defaultValue: "Daily Tariff" })} (${fields.currency || "USD"})`
                : `${t("addItem.price")} (${fields.currency || "USD"})`}
            </Label>
            <Input
              id={`${idPrefix}-price`}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              // Whole-unit pricing: the input represents currency
              // *units* (e.g. ``100`` = $100 / ₪100), no fractional
              // cents. We still persist as ``price_cents`` on the
              // wire so all downstream fee math stays in cents — the
              // ×100 happens in the change handler. Fractions were
              // intentionally dropped after users reported the
              // previous decimal flow felt like the system "divided
              // their price by 100" (typing 100 in ItemDetail saved
              // it as 100 cents = $1). Whole-unit semantics are now
              // identical between AddItem and ItemDetail.
              value={
                fields.price_cents != null &&
                  fields.price_cents !== "" &&
                  Number(fields.price_cents) !== 0
                  ? String(Math.round(Number(fields.price_cents) / 100))
                  : ""
              }
              onChange={(e) => {
                const raw = e.target.value;
                // Integer-only: drop anything that isn't a digit. An
                // empty field collapses to 0 so the user can never
                // accidentally save a "no price" listing.
                if (raw && !/^\d*$/.test(raw)) return;
                const units =
                  raw === "" ? 0 : Math.max(0, parseInt(raw, 10) || 0);
                onChange({ price_cents: units * 100 });
              }}
              placeholder="0"
              disabled={disabled}
              data-testid="add-item-price"
              className="mb-0"
            />
          </div>
          <div className="text-[10px] text-text-brand self-end">
            <div className="flex justify-between">
              <span>{t("addItem.stripeFee")}</span>
              <span className="font-bold">{fmtCents(stripeFee)}</span>
            </div>
            <div className="flex justify-between">
              <span>{t("transactions.platform7")}</span>
              <span className="font-bold">{fmtCents(platformFee)}</span>
            </div>
            <div className="flex justify-between font-medium text-foreground">
              <span>{t("addItem.youReceive")}</span>
              <span className="font-bold">{fmtCents(sellerNet)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function BasicTaxonomyGrid({ idPrefix, fields, onChange, disabled }) {
  const { t } = useTranslation();
  const row = (
    label,
    value,
    setter,
    options,
    testid,
    placeholder,
    formatter,
  ) => {
    const fieldId = `${idPrefix}-${testid}`;
    return (
      <div>
        <Label htmlFor={fieldId}>{label}</Label>
        {options ? (
          <Select
            value={value || ""}
            onValueChange={(v) => setter(v === "__clear" ? "" : v)}
            disabled={disabled}
          >
            <SelectTrigger
              id={fieldId}
              data-testid={testid}
            >
              <SelectValue
                placeholder={placeholder || t("addItem.selectPlaceholder")}
              />
            </SelectTrigger>
            <SelectContent>
              {options.map((o) => (
                <SelectItem key={o} value={o}>
                  {formatter ? formatter(o, t) : o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Input
            id={fieldId}
            value={value || ""}
            onChange={(e) => setter(e.target.value)}
            placeholder={placeholder || ""}
            disabled={disabled}
            data-testid={testid}
          />
        )}
      </div>
    );
  };
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
      {row(
        t("addItem.category"),
        fields.category,
        (v) => onChange({ category: v }),
        CATEGORY_OPTIONS,
        "add-item-category",
        t("addItem.categoryPlaceholder"),
        labelForCategory,
      )}
      {row(
        t("addItem.subCategory"),
        fields.sub_category,
        (v) => onChange({ sub_category: v }),
        null,
        "add-item-subcategory",
        t("addItem.subCategoryPlaceholder"),
      )}
      {row(
        t("addItem.itemType"),
        fields.item_type,
        (v) => onChange({ item_type: v }),
        null,
        "add-item-itemtype",
        t("addItem.itemTypePlaceholder"),
      )}
      {row(
        t("addItem.brand"),
        fields.brand,
        (v) => onChange({ brand: v }),
        null,
        "add-item-brand",
        t("addItem.brandPlaceholder"),
      )}
      {row(
        t("addItem.size"),
        fields.size,
        (v) => onChange({ size: v }),
        null,
        "add-item-size",
        t("addItem.sizePlaceholder"),
      )}
    </div>
  );
}

function StylingTaxonomyGrid({ idPrefix, fields, onChange, disabled }) {
  const { t } = useTranslation();
  const row = (
    label,
    value,
    setter,
    options,
    testid,
    placeholder,
    formatter,
  ) => {
    const fieldId = `${idPrefix}-${testid}`;
    return (
      <div>
        <Label htmlFor={fieldId}>{label}</Label>
        {options ? (
          <Select
            value={value || ""}
            onValueChange={(v) => setter(v === "__clear" ? "" : v)}
            disabled={disabled}
          >
            <SelectTrigger
              id={fieldId}
              data-testid={testid}
            >
              <SelectValue
                placeholder={placeholder || t("addItem.selectPlaceholder")}
              />
            </SelectTrigger>
            <SelectContent>
              {options.map((o) => (
                <SelectItem key={o} value={o}>
                  {formatter ? formatter(o, t) : o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Input
            id={fieldId}
            value={value || ""}
            onChange={(e) => setter(e.target.value)}
            placeholder={placeholder || ""}
            disabled={disabled}
            data-testid={testid}
          />
        )}
      </div>
    );
  };
  return (
    <div className="grid grid-cols-2 sm:grid-cols-2 gap-3">
      {row(
        t("itemDetail.edit.gender"),
        fields.gender,
        (v) => onChange({ gender: v }),
        GENDER_OPTIONS,
        "add-item-gender",
        t("addItem.genderPlaceholder"),
        labelForGender,
      )}
      {row(
        t("addItem.dressCode"),
        fields.dress_code,
        (v) => onChange({ dress_code: v }),
        DRESS_CODE_OPTIONS,
        "add-item-dresscode",
        t("addItem.dressCodePlaceholder"),
        labelForDressCode,
      )}
      {row(
        t("addItem.fit", { defaultValue: "Fit" }),
        fields.fit,
        (v) => onChange({ fit: v }),
        FIT_OPTIONS,
        "add-item-fit",
        t("addItem.fitPlaceholder", { defaultValue: "Select fit" }),
        labelForFit,
      )}
      {row(
        t("addItem.pattern"),
        fields.pattern,
        (v) => onChange({ pattern: v }),
        PATTERN_OPTIONS,
        "add-item-pattern",
        t("addItem.patternPlaceholder"),
        labelForPattern,
      )}
      {row(
        t("addItem.tradition"),
        fields.tradition,
        (v) => onChange({ tradition: v }),
        null,
        "add-item-tradition",
        t("addItem.traditionPlaceholder"),
      )}
    </div>
  );
}

function QualityRow({ idPrefix, fields, onChange, disabled }) {
  const { t } = useTranslation();
  const cell = (label, value, setter, options, testid, formatter) => {
    const fieldId = `${idPrefix}-${testid}`;
    return (
      <div>
        <Label htmlFor={fieldId}>{label}</Label>
        <Select
          value={value || ""}
          onValueChange={(v) => setter(v === "__clear" ? "" : v)}
          disabled={disabled}
        >
          <SelectTrigger id={fieldId} data-testid={testid}>
            <SelectValue placeholder={t("addItem.selectPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o} value={o}>
                {formatter ? formatter(o, t) : o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  };
  return (
    <div className="grid grid-cols-3 gap-3">
      {cell(
        t("addItem.state"),
        fields.state,
        (v) => onChange({ state: v }),
        STATE_OPTIONS,
        "add-item-state",
        labelForState,
      )}
      {cell(
        t("addItem.condition"),
        fields.condition,
        (v) => onChange({ condition: v }),
        CONDITION_OPTIONS,
        "add-item-condition",
        labelForCondition,
      )}
      {cell(
        t("addItem.qualityLabel"),
        fields.quality,
        (v) => onChange({ quality: v }),
        QUALITY_OPTIONS,
        "add-item-quality",
        labelForQuality,
      )}
    </div>
  );
}

function SeasonPicker({ idPrefix, fields, onChange, disabled }) {
  const { t } = useTranslation();
  const active = new Set(fields.season || []);
  const toggle = (s) => {
    const next = new Set(active);
    if (s === "all") {
      next.clear();
      next.add("all");
    } else {
      next.delete("all");
      if (next.has(s)) next.delete(s);
      else next.add(s);
    }
    onChange({ season: Array.from(next) });
  };
  const labelId = `${idPrefix}-season`;
  return (
    <div>
      <Label id={labelId}>{t("addItem.season")}</Label>
      <div
        className="mt-1 flex flex-wrap gap-1.5"
        role="group"
        aria-labelledby={labelId}
        data-testid="add-item-season"
      >
        {SEASON_OPTIONS.map((s) => {
          const on = active.has(s);
          return (
            <button
              key={s}
              type="button"
              disabled={disabled}
              onClick={() => toggle(s)}
              aria-pressed={on}
              data-testid={`add-item-season-${s}`}
              className={`rounded-full px-3 py-1 text-[12px] font-bold border ${on
                ? "bg-primary-shadow text-primary-brand border-border"
                : "bg-white border-border text-text-brand"
                }`}
            >
              {labelForSeason(s, t)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// `WeightedList` (colour & fabric percentage editor) now lives in
// `components/WeightedList.jsx` so the Item Detail edit page can
// reuse the exact same control. See top-of-file imports.
function TagsEditor({ idPrefix, items, onChange, disabled }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");

  // Deduplicate tags by both raw key and localized display label
  const displayedTags = useMemo(() => {
    const result = [];
    const seenDisplay = new Set();
    const seenRaw = new Set();
    (items || []).forEach((tag) => {
      if (!tag || typeof tag !== 'string') return;
      const clean = tag.trim();
      if (!clean) return;
      const rawKey = clean.toLowerCase();
      const label = labelForTag(clean, t) || clean;
      const displayKey = label.trim().toLowerCase();
      if (!seenRaw.has(rawKey) && !seenDisplay.has(displayKey)) {
        seenRaw.add(rawKey);
        seenDisplay.add(displayKey);
        result.push({ raw: clean, label });
      }
    });
    return result;
  }, [items, t]);

  const add = () => {
    const v = draft.trim();
    if (!v) return;
    const vLabel = (labelForTag(v, t) || v).trim().toLowerCase();
    const exists = displayedTags.some(
      (dt) => dt.raw.toLowerCase() === v.toLowerCase() || dt.label.trim().toLowerCase() === vLabel
    );
    if (!exists) {
      onChange([...(items || []), v]);
    }
    setDraft("");
  };
  const fieldId = `${idPrefix}-tag-input`;
  return (
    <div>
      <Label htmlFor={fieldId}>
        {t("addItem.tags")}
      </Label>
      <div className="mt-1" data-testid="add-item-tags">
        {/* Only tags */}
        <div className="flex flex-wrap gap-1.5">
          {displayedTags.map(({ raw, label }) => (
            <Badge
              key={raw}
              variant="outline"
              className="text-[11px] ps-2 pe-1 flex items-center !gap-0.5"
            >
              {label}
              <button
                type="button"
                onClick={() =>
                  onChange(
                    (items || []).filter(
                      (x) =>
                        x !== raw &&
                        (labelForTag(x, t) || x).trim().toLowerCase() !== label.trim().toLowerCase()
                    )
                  )
                }
                disabled={disabled}
                className="h-4 w-4 rounded-full hover:bg-secondary flex items-center justify-center"
                aria-label={t("addItem.removeTagAria", { label })}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
        {/* Input + Add button */}
        <div className="flex items-center gap-1 mt-1.5">
          <Input
            id={fieldId}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
                e.preventDefault();
                add();
              }
            }}
            placeholder={t("addItem.addTag")}
            disabled={disabled}
            className="rounded-full mb-0 h-9 w-50"
            data-testid="add-item-tag-input"
          />
          <Button
            type="button"
            onClick={add}
            className="!gap-1"
            disabled={disabled || !draft.trim()}
          >
            <Plus className="h-3 w-3 text-white me-1" />{t("addItem.addAction", { defaultValue: "Add" })}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* -------------------- payload builder -------------------- */
function buildCreatePayload(card, inSuitcase = false, language = null) {
  const f = card.fields || {};
  const asBase64 = card.cropBase64 || card.base64;
  // Drop empty/falsy optional keys to satisfy enum validators on the backend.
  const body = {
    source:
      f.marketplace_intent && f.marketplace_intent !== "own"
        ? "Shared"
        : "Private",
    name: f.name || undefined,
    title: f.name || f.title || "Unnamed garment",
    caption: f.caption || undefined,
    category: f.category || "Top",
    sub_category: f.sub_category || undefined,
    item_type: f.item_type || undefined,
    brand: f.brand || undefined,
    gender: f.gender || undefined,
    dress_code: f.dress_code || undefined,
    fit: f.fit || undefined,
    season: f.season || [],
    tradition: f.tradition || undefined,
    size: f.size || undefined,
    color: (f.colors && f.colors[0]?.name) || undefined,
    colors: (f.colors || []).filter((c) => c.name),
    fabric_materials: (f.fabric_materials || []).filter((c) => c.name),
    pattern: f.pattern || undefined,
    state: f.state || undefined,
    condition: f.condition || undefined,
    quality: f.quality || undefined,
    repair_advice: f.repair_advice || undefined,
    price_cents:
      f.price_cents === "" || f.price_cents == null ? 0 : Number(f.price_cents),
    currency: f.currency || getDefaultCurrency(),
    marketplace_intent: f.marketplace_intent || "own",
    tags: f.tags || [],
    image_base64: asBase64 || undefined,
    crop_base64: card.cropBase64 || undefined,
    image_mime: asBase64
      ? card.cropMime || card.mime || card.file?.type || "image/jpeg"
      : undefined,
    // Phase Q: forward the reconstructed image when the user kept it
    reconstructed_image_b64:
      card.useReconstructed && card.reconstructedB64
        ? card.reconstructedB64
        : undefined,
    reconstruction_metadata:
      card.useReconstructed && card.reconstructionMeta
        ? card.reconstructionMeta
        : undefined,
    // Phase V6: preserve DPP provenance imported via QR scan.
    dpp_data: card.dppData || undefined,
    // Phase Z2 — photo fingerprint passthrough so future uploads of
    // the same JPEG get caught by the Phase-Z3 client-side duplicate
    // check (was /closet/preflight before), and the closet card knows
    // whether to paint the red ⭐ overlay.
    source_sha256: card.sourceSha256 || undefined,
    source_phash: card.sourcePhash || undefined,
    source_color_sig: card.sourceColorSig || undefined,
    source_filename: card.sourceFilename || undefined,
    source_size_bytes:
      typeof card.sourceSizeBytes === "number"
        ? card.sourceSizeBytes
        : undefined,
    is_duplicate: (card.isDuplicate || card.duplicateConfirmed) ? true : undefined,
    in_suitcase: inSuitcase ? true : undefined,
    // Phase O.6 — flag the backend so it skips the synchronous
    // SegFormer cutout (the photo is already bbox-cropped to a single
    // garment) and queues rembg as a BackgroundTask that populates
    // ``clean_image_url`` asynchronously. Legacy clients that didn't
    // receive ``one_pass: true`` on the /analyze response simply omit
    // the field and keep the existing synchronous SegFormer path.
    from_one_pass: card.fromOnePass ? true : undefined,
    // Patch 8 (May 2026) — same code path as ``from_one_pass`` but
    // signals that we came through the *legacy* (multi-crop SegFormer)
    // /analyze flow with rembg deferred. The backend queues
    // ``_run_background_matte`` either way.
    defer_matte: card.deferMatte ? true : undefined,
    needs_reconstruction: card.needsReconstruction ? true : undefined,
    reconstruction_reasons:
      card.reconstructionReasons && card.reconstructionReasons.length
        ? card.reconstructionReasons
        : undefined,
    image_quality_status:
      f.image_quality_status || card.imageQualityStatus || undefined,
    image_quality_reason:
      f.image_quality_reason || card.imageQualityReason || undefined,
    reconstruction_prompt:
      f.reconstruction_prompt || card.reconstructionPrompt || undefined,
    footwear_anatomy:
      f.footwear_anatomy || card.footwearAnatomy || undefined,
    garment_anatomy:
      f.garment_anatomy || card.garmentAnatomy || undefined,
    language: language || undefined,
  };
  // Strip undefined to keep payload clean (Pydantic `extra=forbid` still accepts unset fields).
  return Object.fromEntries(
    Object.entries(body).filter(([, v]) => v !== undefined),
  );
}

/* -------------------- DuplicateConfirmDialog -------------------- */
/**
 * Surfaces a confirm dialog the moment ``analyze`` returns a card whose
 * matched garment already exists in the user's closet. Pops one card at
 * a time — the first card in the list with an unconfirmed
 * ``potentialDuplicate`` becomes the active question. This avoids a
 * stack of overlays when the user uploads a batch of dupes.
 *
 * Pure UI — all state lives on the cards array passed in. Parent owns
 * the cancel/confirm handlers (which mutate ``cards`` to either remove
 * the offending entry or stamp it ``duplicateConfirmed: true``).
 */
function DuplicateConfirmDialog({ cards, onCancel, onConfirm }) {
  const { t } = useTranslation();
  const active = cards.find(
    (c) => c.potentialDuplicate && !c.duplicateConfirmed,
  );
  const open = !!active;
  const dup = active?.potentialDuplicate;
  const newTitle =
    active?.fields?.title ||
    active?.fields?.name ||
    active?.fields?.item_type ||
    t("addItem.duplicate.thisItem", { defaultValue: "this item" });
  const existingTitle =
    dup?.title ||
    dup?.name ||
    dup?.item_type ||
    t("addItem.duplicate.thisItem", { defaultValue: "this item" });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        // Treat a backdrop-click / ESC the same as Cancel — discard the
        // upload to keep behaviour predictable.
        if (!o && active) onCancel(active.id);
      }}
    >
      <DialogContent
        className="sm:max-w-md rounded-[calc(var(--radius)+4px)]"
        data-testid="duplicate-confirm-dialog"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-xl">
            <AlertTriangle className="h-5 w-5 text-amber-500" />
            {t("addItem.duplicate.title", {
              defaultValue: "Already in your closet",
            })}
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed">
            {t("addItem.duplicate.body", {
              defaultValue:
                "It looks like “{{existing}}” is already in your closet. Do you want to add this new “{{incoming}}” as a duplicate?",
              existing: existingTitle,
              incoming: newTitle,
            })}
          </DialogDescription>
        </DialogHeader>

        {/* Side-by-side preview helps the user confirm visually that
            it's actually the same garment vs a similar-looking one. */}
        <div className="flex items-center gap-3 my-2">
          {dup?.thumbnail_data_url ? (
            <div className="flex-1 flex flex-col items-center gap-1">
              <img
                src={dup.thumbnail_data_url}
                alt={existingTitle}
                className="h-28 w-28 object-contain rounded-lg border border-border bg-secondary/30"
                data-testid="duplicate-existing-thumb"
              />
              <span className="caps-label text-text-brand">
                {t("addItem.duplicate.existing", { defaultValue: "Existing" })}
              </span>
            </div>
          ) : null}
          {active?.previewUrl ? (
            <div className="flex-1 flex flex-col items-center gap-1">
              <img
                src={active.previewUrl}
                alt={newTitle}
                className="h-28 w-28 object-contain rounded-lg border border-border bg-secondary/30"
                data-testid="duplicate-incoming-thumb"
              />
              <span className="caps-label text-text-brand">
                {t("addItem.duplicate.incoming", {
                  defaultValue: "New upload",
                })}
              </span>
            </div>
          ) : null}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            className="rounded-xl"
            onClick={() => active && onCancel(active.id)}
            data-testid="duplicate-cancel-button"
          >
            <X className="h-4 w-4 me-2" />
            {t("addItem.duplicate.cancel", { defaultValue: "Discard upload" })}
          </Button>
          <Button
            type="button"
            className="rounded-xl"
            onClick={() => active && onConfirm(active.id)}
            data-testid="duplicate-confirm-button"
          >
            <Plus className="h-4 w-4 me-2" />
            {t("addItem.duplicate.confirm", { defaultValue: "Add anyway" })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
