import i18n from './i18n';
import {
  labelForSubCategory,
  labelForItemType,
  labelForColor,
  labelForMaterial,
} from './taxonomy';
import {
  ONBOARDING_STATIC_DATASET,
  ONBOARDING_DATASET_BY_ID,
} from './onboardingDataset';

const ONBOARDING_DATASET_BY_IMAGE_URL = {};
const ONBOARDING_DATASET_BY_EN_TITLE = {};
ONBOARDING_STATIC_DATASET.forEach((tmpl) => {
  if (tmpl.image_url) {
    ONBOARDING_DATASET_BY_IMAGE_URL[tmpl.image_url] = tmpl;
  }
  if (tmpl.avatar_overlay_url) {
    ONBOARDING_DATASET_BY_IMAGE_URL[tmpl.avatar_overlay_url] = tmpl;
  }
  if (tmpl.title) {
    ONBOARDING_DATASET_BY_EN_TITLE[tmpl.title.trim().toLowerCase()] = tmpl;
  }
  if (tmpl.name) {
    ONBOARDING_DATASET_BY_EN_TITLE[tmpl.name.trim().toLowerCase()] = tmpl;
  }
});

/**
 * Finds the matching starter capsule template (`ONBOARDING_STATIC_DATASET` entry)
 * for a closet item or template object, or returns null if it is a user-uploaded item.
 */
export function findStarterTemplateForItem(item) {
  if (!item || typeof item !== 'object') return null;
  if (item.id && ONBOARDING_DATASET_BY_ID[item.id]) {
    return ONBOARDING_DATASET_BY_ID[item.id];
  }
  const urls = [item.clean_image_url, item.original_image_url, item.image_url].filter(Boolean);
  for (const u of urls) {
    if (ONBOARDING_DATASET_BY_IMAGE_URL[u]) {
      return ONBOARDING_DATASET_BY_IMAGE_URL[u];
    }
    const match = String(u).match(/\/assets\/onboarding\/([a-z0-9_]+)\.(?:png|jpg|jpeg|webp)/i);
    if (match && match[1]) {
      const baseId = match[1].replace(/_cutout$/i, '');
      if (ONBOARDING_DATASET_BY_ID[baseId]) {
        return ONBOARDING_DATASET_BY_ID[baseId];
      }
    }
  }
  const isStarter =
    Boolean(item.is_starter_capsule) ||
    (Array.isArray(item.tags) && item.tags.includes('starter_capsule'));
  if (isStarter) {
    const titleKey = String(item.title || item.name || '').trim().toLowerCase();
    if (titleKey && ONBOARDING_DATASET_BY_EN_TITLE[titleKey]) {
      return ONBOARDING_DATASET_BY_EN_TITLE[titleKey];
    }
  }
  return null;
}

/**
 * Localizes a starter capsule item's details (`title`, `name`, `caption`,
 * `sub_category`, `item_type`, `color`, `colors`, `material`, `fabric_materials`)
 * into the user's active language when those fields still hold the default
 * template values. Non-starter items or user-customized fields are preserved as-is.
 */
export function localizeStarterItem(item, tFn) {
  if (!item || typeof item !== 'object') return item;
  const template = findStarterTemplateForItem(item);
  if (!template) return item;

  const translate =
    typeof tFn === 'function'
      ? tFn
      : typeof i18n?.t === 'function'
        ? i18n.t.bind(i18n)
        : null;
  if (!translate) return item;

  const sid = template.id;
  const localizedTitle = translate(`onboarding.items.${sid}`, {
    defaultValue: template.title || template.name,
  });
  const localizedCaption = translate(`onboarding.itemCaptions.${sid}`, {
    defaultValue: template.caption || '',
  });
  const localizedSubCategory = labelForSubCategory(template.sub_category, translate);
  const localizedItemType = translate(`onboarding.itemTypes.${sid}`, {
    defaultValue: labelForItemType(template.item_type, translate) || template.item_type || '',
  });

  const isDefaultText = (val, tmplVal) => {
    if (!val) return true;
    const norm = String(val).trim();
    if (!norm) return true;
    return norm.toLowerCase() === String(tmplVal || '').trim().toLowerCase();
  };

  const nextTitle = isDefaultText(item.title, template.title) ? localizedTitle : item.title;
  const nextName = isDefaultText(item.name, template.name) ? localizedTitle : item.name;
  const nextCaption = isDefaultText(item.caption, template.caption) ? localizedCaption : item.caption;
  const nextSubCategory = isDefaultText(item.sub_category, template.sub_category)
    ? localizedSubCategory
    : item.sub_category;
  const nextItemType = isDefaultText(item.item_type, template.item_type)
    ? localizedItemType
    : item.item_type;

  const rawColors =
    Array.isArray(item.colors) && item.colors.length > 0
      ? item.colors
      : Array.isArray(template.colors)
        ? template.colors
        : [];
  const nextColors = rawColors.map((c, idx) => {
    const tmplColorName = template.colors?.[idx]?.name || c?.name || '';
    const currentName = c?.name || '';
    const shouldLocalize = isDefaultText(currentName, tmplColorName);
    return {
      ...c,
      name: shouldLocalize ? labelForColor(tmplColorName || currentName, translate) : currentName,
    };
  });

  const nextColor = isDefaultText(item.color, template.color)
    ? nextColors[0]?.name || labelForColor(template.color, translate)
    : item.color;

  const rawMaterials =
    Array.isArray(item.fabric_materials) && item.fabric_materials.length > 0
      ? item.fabric_materials
      : Array.isArray(template.fabric_materials)
        ? template.fabric_materials
        : [];
  const nextFabricMaterials = rawMaterials.map((m, idx) => {
    const tmplMatName = template.fabric_materials?.[idx]?.name || m?.name || '';
    const currentName = m?.name || '';
    const shouldLocalize = isDefaultText(currentName, tmplMatName);
    return {
      ...m,
      name: shouldLocalize ? labelForMaterial(tmplMatName || currentName, translate) : currentName,
    };
  });

  const nextMaterial = isDefaultText(item.material, template.material)
    ? nextFabricMaterials[0]?.name || labelForMaterial(template.material, translate)
    : item.material;

  const isOnboardingAssetUrl = (u) =>
    !u || /\/assets\/onboarding\/[a-z0-9_]+\.(?:png|jpg|jpeg|webp)/i.test(String(u));
  const realPhotoUrl = template.image_url;

  return {
    ...item,
    name: nextName,
    title: nextTitle,
    caption: nextCaption,
    sub_category: nextSubCategory,
    item_type: nextItemType,
    color: nextColor,
    colors: nextColors,
    material: nextMaterial,
    fabric_materials: nextFabricMaterials,
    image_url: isOnboardingAssetUrl(item.image_url) ? realPhotoUrl : item.image_url,
    clean_image_url: isOnboardingAssetUrl(item.clean_image_url)
      ? realPhotoUrl
      : item.clean_image_url,
    original_image_url: isOnboardingAssetUrl(item.original_image_url)
      ? realPhotoUrl
      : item.original_image_url,
    ...(item.thumbnail_data_url
      ? {
          thumbnail_data_url: isOnboardingAssetUrl(item.thumbnail_data_url)
            ? realPhotoUrl
            : item.thumbnail_data_url,
        }
      : {}),
    avatar_overlay_url: template.avatar_overlay_url || item.avatar_overlay_url || null,
  };
}

export const ONBOARDING_DRAFT_KEY = 'dressapp.onboarding_draft';
export const ONBOARDING_COMPLETED_KEY = 'dressapp.onboarding_completed';
export const ONBOARDING_FIRST_OUTFIT_KEY = 'dressapp.onboarding_first_outfit';
export const ONBOARDING_TOUR_PENDING_KEY = 'dressapp.closet_tour_pending';
export const ONBOARDING_TOUR_COMPLETED_KEY = 'dressapp.closet_tour_completed';
export const STYLIST_TOUR_PENDING_KEY = 'dressapp.stylist_tour_pending';
export const STYLIST_TOUR_COMPLETED_KEY = 'dressapp.stylist_tour_completed';

export const DEFAULT_ONBOARDING_DRAFT = {
  step: 1,
  sex: 'female',
  aesthetics: ['minimalist', 'smart_casual'],
  color_palette: ['neutrals'],
  conservativeness: 'moderate',
  occupation: 'office_corporate',
  is_professional: false,
  professional: {
    is_professional: false,
    profession: 'personal_stylist',
    business: {
      name: '',
      address: '',
      website: '',
      description: '',
    },
  },
  unit_system: 'metric',
  measurements: {
    height_cm: 168,
    weight_kg: 62,
    waist_cm: 72,
    foot_length_cm: 24.5,
    skin_tone: '#E0AC69',
  },
  hair: {
    length: 'medium',
    type: 'straight',
    color: 'Brunette',
    style: 'Karre',
  },
  predicted_sizes: null,
  starter_item_ids: [],
  migration_flag: null,
  updated_at: null,
};

export function getOnboardingDraft() {
  if (typeof window === 'undefined') return { ...DEFAULT_ONBOARDING_DRAFT };
  try {
    const raw = window.localStorage.getItem(ONBOARDING_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const resolvedDraft = {
      ...DEFAULT_ONBOARDING_DRAFT,
      ...parsed,
      measurements: {
        ...DEFAULT_ONBOARDING_DRAFT.measurements,
        ...(parsed.measurements || {}),
      },
      hair: {
        ...DEFAULT_ONBOARDING_DRAFT.hair,
        ...(parsed.hair || {}),
      },
      professional: {
        ...DEFAULT_ONBOARDING_DRAFT.professional,
        ...(parsed.professional || {}),
        business: {
          ...DEFAULT_ONBOARDING_DRAFT.professional.business,
          ...(parsed.professional?.business || {}),
        },
      },
    };
    if (!Array.isArray(resolvedDraft.starter_item_ids) || resolvedDraft.starter_item_ids.length === 0) {
      resolvedDraft.starter_item_ids = autoSelectStarterCapsule(resolvedDraft);
    }
    return resolvedDraft;
  } catch {
    return null;
  }
}

export function saveOnboardingDraft(patch = {}, baseDraft = null) {
  const existing = getOnboardingDraft() || baseDraft || { ...DEFAULT_ONBOARDING_DRAFT };
  const next = {
    ...DEFAULT_ONBOARDING_DRAFT,
    ...existing,
    ...patch,
    measurements: {
      ...DEFAULT_ONBOARDING_DRAFT.measurements,
      ...(existing.measurements || {}),
      ...(patch.measurements || {}),
    },
    hair: {
      ...DEFAULT_ONBOARDING_DRAFT.hair,
      ...(existing.hair || {}),
      ...(patch.hair || {}),
    },
    professional: {
      ...DEFAULT_ONBOARDING_DRAFT.professional,
      ...(existing.professional || {}),
      ...(patch.professional || {}),
      business: {
        ...DEFAULT_ONBOARDING_DRAFT.professional.business,
        ...(existing.professional?.business || {}),
        ...(patch.professional?.business || {}),
      },
    },
    updated_at: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ONBOARDING_DRAFT_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function clearOnboardingDraft() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ONBOARDING_DRAFT_KEY);
  } catch {
    // ignore
  }
}

export function markOnboardingCompleted(userId = 'guest') {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ONBOARDING_COMPLETED_KEY, String(userId || 'done'));
    if (!window.localStorage.getItem(ONBOARDING_TOUR_COMPLETED_KEY)) {
      window.localStorage.setItem(ONBOARDING_TOUR_PENDING_KEY, 'true');
    }
    if (!window.localStorage.getItem(STYLIST_TOUR_COMPLETED_KEY)) {
      window.localStorage.setItem(STYLIST_TOUR_PENDING_KEY, 'true');
    }
  } catch {
    // ignore
  }
}

export function hasCompletedOnboarding(user, hasClosetItems = false) {
  if (hasClosetItems) return true;
  if (typeof window !== 'undefined') {
    try {
      const done = window.localStorage.getItem(ONBOARDING_COMPLETED_KEY);
      if (done && (!user?.id || done === String(user.id) || done === 'done')) {
        return true;
      }
    } catch {
      // ignore
    }
  }
  if (!user) return false;
  const bm = user.body_measurements || user.measurements || {};
  const hasMeasurements = Boolean(
    (bm.height || bm.height_cm) && (bm.weight || bm.weight_kg)
  );
  const hasStyleAesthetics = Boolean(
    Array.isArray(user.style_profile?.aesthetics) && user.style_profile.aesthetics.length > 0
  );
  const hasMigrationFlag = Boolean(user.migration_flag);
  return (hasMeasurements && hasStyleAesthetics) || hasMigrationFlag;
}

/**
 * Ranks and filters the 24 gender-matched items from the static dataset
 * according to the user's Step 1 Style DNA (`sex`, `aesthetics`, `conservativeness`, `occupation`).
 */
export function getStarterCapsuleForUser({
  sex = 'female',
  aesthetics = [],
  conservativeness = 'moderate',
  occupation = '',
} = {}) {
  const normalizedSex = sex === 'male' ? 'male' : 'female';
  const pool = ONBOARDING_STATIC_DATASET.filter((item) => item.sex === normalizedSex);
  const aestheticSet = new Set((aesthetics || []).map((a) => String(a).toLowerCase()));
  const occ = String(occupation || '').toLowerCase();

  const scored = pool.map((item, idx) => {
    let score = 0;

    // 1. Aesthetic alignment (+10 per matched aesthetic tag)
    (item.aesthetics || []).forEach((tag) => {
      if (aestheticSet.has(String(tag).toLowerCase())) {
        score += 10;
      }
    });

    // 2. Modesty / Conservativeness alignment
    if (conservativeness === 'high') {
      if (item.conservativeness === 'high') score += 8;
      if (['Abaya', 'Kaftan', 'Kurta Set', 'Saree', 'Thobe', 'Kurta', 'Tunic', 'Achkan', 'Waistcoat'].includes(item.sub_category)) {
        score += 6;
      }
    } else if (conservativeness === 'moderate') {
      if (item.conservativeness === 'moderate' || item.conservativeness === 'high') score += 4;
    }

    // 3. Occupation / Daily routine boost
    if (occ.includes('office') || occ.includes('corporate') || aestheticSet.has('business')) {
      if (item.dress_code === 'business' || item.dress_code === 'formal') score += 7;
    }
    if (occ.includes('remote') || occ.includes('student') || aestheticSet.has('relaxed')) {
      if (item.dress_code === 'casual' || item.dress_code === 'smart-casual') score += 5;
    }
    if (occ.includes('events') || aestheticSet.has('traditional')) {
      if (item.dress_code === 'formal' || (item.aesthetics || []).includes('traditional')) score += 6;
    }

    return { item, score, idx };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.map((entry) => entry.item);
}

const STARTER_MID_OUTER_RE =
  /\b(sweater|sweatshirt|hoodie|cardigan|vest|waistcoat|knitwear|pullover|blazer|coat|jacket|trench|achkan|overshirt|shacket)\b/i;
const STARTER_HEAVY_COAT_RE =
  /\b(trench\s*coat|overcoat|parka|puffer|wool\s*coat|heavy\s*coat|winter\s*coat|down\s*coat|down\s*jacket|peacoat|duffle\s*coat|anorak|shearling)\b/i;
const STARTER_SWEATER_KNIT_RE =
  /\b(sweater|cardigan|hoodie|pullover|sweatshirt|fleece|knitwear|knit|jumper|turtleneck)\b/i;
const STARTER_OPEN_FOOTWEAR_RE =
  /\b(sandal|sandals|slide|slides|flip[-\s]?flop|flip[-\s]?flops|mule|mules)\b/i;
const STARTER_SLEEVELESS_RE =
  /\b(sleeveless|tank\s*top|camisole|halter|strapless)\b/i;
const STARTER_TRADITIONAL_FULLBODY_RE =
  /\b(abaya|galabiya|jalabiya|kaftan|caftan|thobe|thawb|kurta|kimono|saree|sari)\b/i;
const STARTER_THERMAL_INSULATING_RE =
  /\b(wool|cashmere|fleece|thermal|merino|shearling|quilted)\b/i;
const STARTER_RAIN_RE = /\b(rain|rainy|drizzle|shower|storm|thunderstorm|wet)\b/i;
const STARTER_WIND_COOL_RE = /\b(wind|windy|breeze|breezy|overcast|shade|fog|mist)\b/i;
const STARTER_SUNNY_RE = /\b(clear|sunny|sun|sunshine|bright)\b/i;

function getCanonicalTemplate(item) {
  if (!item || typeof item !== 'object') return {};
  return findStarterTemplateForItem(item) || item;
}

function getCanonicalItemText(item) {
  const tmpl = getCanonicalTemplate(item);
  return [
    tmpl.id,
    tmpl.name,
    tmpl.title,
    tmpl.caption,
    tmpl.category,
    tmpl.sub_category,
    tmpl.item_type,
    tmpl.material,
    tmpl.dress_code,
    ...(Array.isArray(tmpl.tags) ? tmpl.tags : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function isStarterOuterOrMidLayer(item) {
  const tmpl = getCanonicalTemplate(item);
  const cat = String(tmpl.category || '').trim().toLowerCase();
  if (cat === 'outerwear' || cat === 'mid layer' || cat === 'mid_layer' || cat === 'outer layer') {
    return true;
  }
  if (cat !== 'top') return false;
  const subText = [tmpl.sub_category, tmpl.item_type, tmpl.name, tmpl.title]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return STARTER_MID_OUTER_RE.test(subText);
}

export function isStarterTrueBaseTop(item) {
  const tmpl = getCanonicalTemplate(item);
  const cat = String(tmpl.category || '').trim().toLowerCase();
  if (cat !== 'top' && cat !== 'base layer' && cat !== 'base_layer') return false;
  return !isStarterOuterOrMidLayer(tmpl);
}

function isStarterHeavyCoat(item) {
  return STARTER_HEAVY_COAT_RE.test(getCanonicalItemText(item));
}

function isStarterSweaterOrKnit(item) {
  const tmpl = getCanonicalTemplate(item);
  const text = [tmpl.sub_category, tmpl.item_type, tmpl.name, tmpl.title]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return STARTER_SWEATER_KNIT_RE.test(text);
}

function isStarterOpenSummerFootwear(item) {
  return STARTER_OPEN_FOOTWEAR_RE.test(getCanonicalItemText(item));
}

function isStarterSleeveless(item) {
  return STARTER_SLEEVELESS_RE.test(getCanonicalItemText(item));
}

function isStarterTraditionalFullBody(item) {
  return STARTER_TRADITIONAL_FULLBODY_RE.test(getCanonicalItemText(item));
}

function isStarterThermallySelfInsulatingFullBody(item) {
  const tmpl = getCanonicalTemplate(item);
  const matText = [tmpl.material, tmpl.name, tmpl.title].filter(Boolean).join(' ').toLowerCase();
  return STARTER_THERMAL_INSULATING_RE.test(matText);
}

function isStarterWarmTop(item) {
  const tmpl = getCanonicalTemplate(item);
  if (isStarterOuterOrMidLayer(tmpl)) return true;
  const text = getCanonicalItemText(tmpl);
  return /\b(long[-\s]?sleeve|turtleneck|flannel|thermal|kurta|tunic)\b/i.test(text);
}

function starterFullBodyRequiresBaseLayer(item, weatherCtx) {
  if (isStarterThermallySelfInsulatingFullBody(item)) return false;
  if (isStarterTraditionalFullBody(item)) return true;
  return Boolean(
    weatherCtx &&
      (weatherCtx.band === 'cold_full' ||
        weatherCtx.band === 'cool_layered' ||
        weatherCtx.isWinterCtx ||
        weatherCtx.isRain)
  );
}

function getAcclimatizationForMonth(monthNum) {
  const m = Number(monthNum);
  if (m === 12 || m === 1 || m === 2) return 'winter';
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'spring';
}

export function normalizeOnboardingWeather(weatherInput = 20, options = {}) {
  if (weatherInput && typeof weatherInput === 'object' && weatherInput.__normalized) {
    return weatherInput;
  }
  const isBareNumber = typeof weatherInput === 'number' && Number.isFinite(weatherInput);
  if (isBareNumber || weatherInput === null || weatherInput === undefined) {
    const rawTempC = isBareNumber ? weatherInput : 20;
    const band =
      rawTempC > 22
        ? 'warm_shorts'
        : rawTempC >= 18
          ? 'crossover'
          : rawTempC >= 14
            ? 'cool_layered'
            : 'cold_full';
    const targetSeason =
      rawTempC <= 14 ? 'winter' : rawTempC >= 23 ? 'summer' : rawTempC <= 19 ? 'fall' : 'spring';
    const heavyCoatAllowed = rawTempC <= 14;
    const needsLayering = rawTempC <= 19;
    return {
      __normalized: true,
      temp_c: rawTempC,
      tempC: rawTempC,
      effectiveTempC: rawTempC,
      condition: 'Clear',
      city: null,
      isRain: false,
      band,
      targetSeason,
      heavyCoatAllowed,
      needsLayering,
      isWinterCtx: targetSeason === 'winter' || band === 'cold_full',
      isHotCtx: band === 'warm_shorts',
    };
  }

  const w = typeof weatherInput === 'object' ? weatherInput : {};
  const candidateTemp = w.temp_c ?? w.tempC ?? w.temperature_c ?? w.temperature;
  const rawTempC = Number.isFinite(Number(candidateTemp)) ? Number(candidateTemp) : 20;
  const condition = String(w.condition || w.weather_condition || 'Clear').trim() || 'Clear';
  const city = w.city || w.location || null;
  const monthCandidate = w.month ?? options.month;
  const month =
    Number.isFinite(Number(monthCandidate)) && Number(monthCandidate) >= 1 && Number(monthCandidate) <= 12
      ? Number(monthCandidate)
      : new Date().getMonth() + 1;

  const condLower = condition.toLowerCase();
  const isRain = STARTER_RAIN_RE.test(condLower) || Boolean(w.is_rain || w.rain);
  const hasWindOrCloud = isRain || STARTER_WIND_COOL_RE.test(condLower);
  const sunWindShift = hasWindOrCloud
    ? -3
    : STARTER_SUNNY_RE.test(condLower) && rawTempC <= 22
      ? 3
      : 0;
  const acclimatization = getAcclimatizationForMonth(month);
  const seasonShift = acclimatization === 'spring' ? 1.5 : acclimatization === 'autumn' ? -1.5 : 0;
  const effectiveTempC = Math.round((rawTempC + sunWindShift + seasonShift) * 10) / 10;

  let band;
  let targetSeason;
  let heavyCoatAllowed;
  let needsLayering;

  if (effectiveTempC > 22.0) {
    band = 'warm_shorts';
    targetSeason = 'summer';
    heavyCoatAllowed = false;
    needsLayering = isRain;
  } else if (effectiveTempC >= 18.0) {
    band = 'crossover';
    targetSeason =
      acclimatization === 'winter' && rawTempC <= 20
        ? 'winter'
        : acclimatization === 'autumn'
          ? 'fall'
          : 'spring';
    heavyCoatAllowed = false;
    needsLayering = isRain;
  } else if (effectiveTempC >= 14.0) {
    band = 'cool_layered';
    targetSeason =
      acclimatization === 'winter' ? 'winter' : acclimatization === 'autumn' ? 'fall' : 'spring';
    heavyCoatAllowed = false;
    needsLayering = true;
  } else {
    band = 'cold_full';
    targetSeason = 'winter';
    heavyCoatAllowed = true;
    needsLayering = true;
  }

  return {
    __normalized: true,
    temp_c: rawTempC,
    tempC: rawTempC,
    effectiveTempC,
    condition,
    city,
    isRain,
    band,
    targetSeason,
    heavyCoatAllowed,
    needsLayering,
    isWinterCtx: targetSeason === 'winter' || band === 'cold_full',
    isHotCtx: band === 'warm_shorts',
  };
}

export function isStarterItemSeasonallyAllowed(item, weatherCtx) {
  if (!item || !weatherCtx) return true;
  const tmpl = getCanonicalTemplate(item);

  if (
    isStarterOpenSummerFootwear(tmpl) &&
    (weatherCtx.isWinterCtx || weatherCtx.isRain || weatherCtx.effectiveTempC < 18)
  ) {
    return false;
  }
  if (weatherCtx.isHotCtx && (isStarterHeavyCoat(tmpl) || isStarterSweaterOrKnit(tmpl))) {
    return false;
  }
  if (!weatherCtx.heavyCoatAllowed && isStarterHeavyCoat(tmpl)) {
    return false;
  }
  if (weatherCtx.isWinterCtx && isStarterSleeveless(tmpl)) {
    return false;
  }

  const seasons = Array.isArray(tmpl.season)
    ? tmpl.season.map((s) => String(s || '').toLowerCase().trim()).filter(Boolean)
    : [];
  const normSeasons = new Set(seasons.map((s) => (s === 'autumn' ? 'fall' : s)));
  if (
    normSeasons.size > 0 &&
    !normSeasons.has('all') &&
    ['spring', 'summer', 'fall', 'winter'].includes(weatherCtx.targetSeason)
  ) {
    if (!normSeasons.has(weatherCtx.targetSeason)) {
      return false;
    }
  }
  return true;
}

/**
 * Dual-Path Outfit Completeness Validator:
 * A user's Starter Capsule selection is valid when they pick >= 4 items
 * that form at least one complete head-to-toe outfit via EITHER:
 *   - Path A (Full-Body / One-Piece / Cultural): >= 1 Full Body + >= 1 Footwear (4+ items total)
 *   - Path B (Separates / Suit): >= 1 True Base Top + >= 1 Bottom (Trousers or Skirt) + >= 1 Footwear (4+ items total)
 */
export function validateStarterSelection(selectedIds = [], weatherInput = null) {
  const uniqueIds = Array.from(new Set(selectedIds || []));
  const items = uniqueIds
    .map((id) => ONBOARDING_DATASET_BY_ID[id])
    .filter(Boolean);

  const counts = {
    fullBody: 0,
    top: 0,
    baseTop: 0,
    bottom: 0,
    outerwear: 0,
    footwear: 0,
  };

  items.forEach((item) => {
    const cat = String(item.category || '').toLowerCase();
    if (cat === 'full body' || cat === 'dress') counts.fullBody += 1;
    else if (cat === 'top') {
      counts.top += 1;
      if (isStarterTrueBaseTop(item)) counts.baseTop += 1;
      else counts.outerwear += 1;
    } else if (cat === 'bottom') counts.bottom += 1;
    else if (cat === 'outerwear') counts.outerwear += 1;
    else if (cat === 'footwear') counts.footwear += 1;
  });

  const hasFullBodyPath = counts.fullBody >= 1 && counts.footwear >= 1;
  const hasSeparatesPath = counts.baseTop >= 1 && counts.bottom >= 1 && counts.footwear >= 1;
  const hasMinCount = items.length >= 4;
  const isComplete = hasMinCount && (hasFullBodyPath || hasSeparatesPath);

  const missingHints = [];
  if (!hasFullBodyPath && !hasSeparatesPath) {
    if (counts.fullBody >= 1) {
      if (counts.footwear === 0) missingHints.push('footwear');
    } else {
      if (counts.baseTop === 0 && counts.fullBody === 0) missingHints.push('top_or_fullbody');
      if (counts.bottom === 0 && counts.fullBody === 0) missingHints.push('bottom');
      if (counts.footwear === 0) missingHints.push('footwear');
    }
  }
  if (items.length < 4) {
    missingHints.push(`min_items_${4 - items.length}`);
  }

  const suitabilityWarnings = [];
  if (weatherInput !== null && weatherInput !== undefined) {
    const preview = assembleStarterOutfit(uniqueIds, weatherInput);
    (preview.issues || []).forEach((iss) => {
      const code = iss === 'missing_base_layer' ? 'missing_base_layer' : 'seasonal_mismatch';
      if (!suitabilityWarnings.includes(code)) {
        suitabilityWarnings.push(code);
      }
    });
  }

  return {
    isComplete,
    totalSelected: items.length,
    hasFullBodyPath,
    hasSeparatesPath,
    counts,
    missingHints,
    suitabilityWarnings,
    items,
  };
}

/**
 * Automatically selects 4 harmonious items for the user's style DNA and live weather
 * that satisfy the Dual-Path Outfit Completeness, base-layer, and seasonal rules.
 */
export function autoSelectStarterCapsule({
  sex = 'female',
  aesthetics = [],
  conservativeness = 'moderate',
  occupation = '',
  weather = 20,
} = {}) {
  const ranked = getStarterCapsuleForUser({ sex, aesthetics, conservativeness, occupation });
  const weatherCtx = normalizeOnboardingWeather(weather);
  const aestheticSet = new Set((aesthetics || []).map((a) => String(a).toLowerCase()));

  const preferAllowed = (bucket) => {
    const allowed = bucket.filter((i) => isStarterItemSeasonallyAllowed(i, weatherCtx));
    return allowed.length > 0 ? allowed : bucket;
  };

  const fullBodiesAll = ranked.filter((i) => i.category === 'Full Body');
  const allowedFullBodies = fullBodiesAll.filter((i) => isStarterItemSeasonallyAllowed(i, weatherCtx));
  const baseTops = preferAllowed(ranked.filter((i) => isStarterTrueBaseTop(i)));
  const bottoms = preferAllowed(ranked.filter((i) => i.category === 'Bottom'));
  const outerwears = preferAllowed(
    ranked.filter((i) => i.category === 'Outerwear' || isStarterOuterOrMidLayer(i))
  );
  const footwears = preferAllowed(ranked.filter((i) => i.category === 'Footwear'));

  const prefersFullBodyFirst =
    (aestheticSet.has('traditional') ||
      aestheticSet.has('modest') ||
      aestheticSet.has('dresses_skirts')) &&
    allowedFullBodies.length > 0;

  const selected = [];
  const pushUnique = (item) => {
    if (item && !selected.includes(item.id)) {
      selected.push(item.id);
    }
  };

  if (prefersFullBodyFirst) {
    pushUnique(allowedFullBodies[0]);
    pushUnique(footwears[0]);
    // Include a true base top so traditional garments & cool/winter dresses always have a base layer
    pushUnique(baseTops[0]);
    if (weatherCtx.needsLayering && outerwears[0]) {
      pushUnique(outerwears[0]);
    } else {
      pushUnique(bottoms[0]);
    }
  } else {
    pushUnique(baseTops[0]);
    pushUnique(bottoms[0]);
    pushUnique(footwears[0]);
    if (weatherCtx.needsLayering && outerwears[0]) {
      pushUnique(outerwears[0]);
    } else if (weatherCtx.isHotCtx) {
      pushUnique(baseTops[1] || bottoms[1] || allowedFullBodies[0] || outerwears[0]);
    } else {
      pushUnique(outerwears[0] || allowedFullBodies[0] || baseTops[1]);
    }
  }

  const rankedAllowedFirst = [
    ...ranked.filter((i) => isStarterItemSeasonallyAllowed(i, weatherCtx)),
    ...ranked,
  ];
  for (const item of rankedAllowedFirst) {
    if (selected.length >= 4) break;
    pushUnique(item);
  }

  return selected;
}

function toStarterAvatarEntry(item, role) {
  return {
    id: item.id,
    closet_item_id: item.id,
    role,
    name: item.name,
    title: item.title,
    caption: item.caption,
    category: item.category,
    sub_category: item.sub_category,
    item_type: item.item_type,
    color: item.color,
    url: item.avatar_overlay_url || item.image_url,
    image_url: item.image_url,
    clean_image_url: item.image_url,
    original_image_url: item.image_url,
    avatar_overlay_url: item.avatar_overlay_url || null,
    avatar_fit: item.avatar_fit || null,
  };
}

function evaluateStarterCandidate(pieces, tmplById, weatherCtx, firstMainCategory) {
  let score = 100;
  const issues = [];
  const dress = pieces.dress ? tmplById[pieces.dress.id] : null;
  const top = pieces.top ? tmplById[pieces.top.id] : null;
  const bottom = pieces.bottom ? tmplById[pieces.bottom.id] : null;
  const outerwear = pieces.outerwear ? tmplById[pieces.outerwear.id] : null;
  const shoes = pieces.shoes ? tmplById[pieces.shoes.id] : null;

  const presentTmpls = [dress, top, bottom, outerwear, shoes].filter(Boolean);
  presentTmpls.forEach((tmpl) => {
    if (!isStarterItemSeasonallyAllowed(tmpl, weatherCtx)) {
      if (!weatherCtx.heavyCoatAllowed && isStarterHeavyCoat(tmpl)) {
        score -= 25;
        issues.push('heavy_coat_too_warm');
      } else {
        score -= 25;
        issues.push('seasonal_mismatch');
      }
    }
  });

  const hasBaseTop = Boolean(top && isStarterTrueBaseTop(top));
  if ((outerwear || (top && isStarterOuterOrMidLayer(top))) && !hasBaseTop && !dress) {
    score -= 25;
    issues.push('missing_base_layer');
  }
  if (dress && starterFullBodyRequiresBaseLayer(dress, weatherCtx) && !hasBaseTop) {
    score -= 22;
    issues.push('missing_base_layer');
  }

  const hasWarmTopOrFullBody =
    (top && isStarterWarmTop(top)) || (dress && isStarterThermallySelfInsulatingFullBody(dress));
  if (weatherCtx.needsLayering && !outerwear && !hasWarmTopOrFullBody) {
    score -= 22;
    issues.push('missing_thermal_layer');
  }

  // Deterministic tie-breakers (< 5 points total so they never override a rule violation)
  if (firstMainCategory === 'Full Body' && dress) {
    score += 3;
  } else if (firstMainCategory !== 'Full Body' && top && bottom) {
    score += 1;
  }
  if (outerwear && !dress && !isStarterHeavyCoat(outerwear)) {
    score += 2;
  }

  if (dress && shoes) {
    const dressFormal = ['formal', 'business'].includes(String(dress.dress_code || '').toLowerCase());
    const shoeCasual = String(shoes.dress_code || '').toLowerCase() === 'casual';
    if (dressFormal && shoeCasual) {
      score -= 8;
    }
  }

  return {
    score,
    issues: Array.from(new Set(issues)),
  };
}

/**
 * Generates and ranks candidate complete outfits from `selectedIds` under `weatherInput`
 * using the same seasonal, thermal, and base-layer rules as the backend evaluator.
 */
export function getStarterOutfitCandidates(selectedIds = [], weatherInput = 20, tFn = null) {
  const weatherCtx = normalizeOnboardingWeather(weatherInput);
  const rawTemplates = [];
  const localizedItems = [];
  const orderIndex = {};
  const tmplById = {};

  (selectedIds || []).forEach((id, idx) => {
    const tmpl = ONBOARDING_DATASET_BY_ID[id];
    if (!tmpl || tmplById[id]) return;
    tmplById[id] = tmpl;
    orderIndex[id] = idx;
    rawTemplates.push(tmpl);
    localizedItems.push(localizeStarterItem(tmpl, tFn));
  });

  const fullBodies = localizedItems.filter((i) => tmplById[i.id]?.category === 'Full Body');
  const baseTops = localizedItems.filter((i) => isStarterTrueBaseTop(tmplById[i.id]));
  const midLayerTops = localizedItems.filter(
    (i) => tmplById[i.id]?.category === 'Top' && isStarterOuterOrMidLayer(tmplById[i.id])
  );
  const bottoms = localizedItems.filter((i) => tmplById[i.id]?.category === 'Bottom');
  const outerwears = [
    ...localizedItems.filter((i) => tmplById[i.id]?.category === 'Outerwear'),
    ...midLayerTops,
  ];
  const footwears = localizedItems.filter((i) => tmplById[i.id]?.category === 'Footwear');

  const firstMainItem = rawTemplates.find((i) =>
    ['Full Body', 'Top', 'Bottom'].includes(i.category)
  );
  const firstMainCategory = firstMainItem?.category || null;

  const candidates = [];
  const pushCandidate = (pieces, mode) => {
    const avatarOutfitItems = {};
    const outfitPieces = [];
    if (pieces.dress) {
      avatarOutfitItems.dress = toStarterAvatarEntry(pieces.dress, 'dress');
      outfitPieces.push(pieces.dress);
    }
    if (pieces.top) {
      avatarOutfitItems.top = toStarterAvatarEntry(pieces.top, 'top');
      outfitPieces.push(pieces.top);
    }
    if (pieces.bottom) {
      avatarOutfitItems.bottom = toStarterAvatarEntry(pieces.bottom, 'bottom');
      outfitPieces.push(pieces.bottom);
    }
    if (pieces.outerwear) {
      avatarOutfitItems.outerwear = toStarterAvatarEntry(pieces.outerwear, 'outerwear');
      outfitPieces.push(pieces.outerwear);
    }
    if (pieces.shoes) {
      avatarOutfitItems.shoes = toStarterAvatarEntry(pieces.shoes, 'shoes');
      outfitPieces.push(pieces.shoes);
    }

    const { score, issues } = evaluateStarterCandidate(
      pieces,
      tmplById,
      weatherCtx,
      firstMainCategory
    );
    const rankSum = outfitPieces.reduce((sum, p) => sum + (orderIndex[p.id] ?? 0), 0);

    candidates.push({
      avatarOutfitItems,
      outfitPieces,
      mode,
      score,
      rankSum,
      isSuitable: issues.length === 0,
      issues,
      weather: {
        temp_c: weatherCtx.tempC,
        condition: weatherCtx.condition,
        city: weatherCtx.city,
      },
    });
  };

  const outerOptions = [null, ...outerwears.slice(0, 4)];
  const shoeOptions = footwears.length > 0 ? footwears.slice(0, 3) : [null];

  // Path A: Separates (baseTop + bottom + optional outerwear + footwear)
  if (baseTops.length > 0 && bottoms.length > 0) {
    baseTops.slice(0, 3).forEach((top) => {
      bottoms.slice(0, 3).forEach((bottom) => {
        outerOptions.forEach((outer) => {
          if (outer && outer.id === top.id) return;
          shoeOptions.forEach((shoes) => {
            pushCandidate({ top, bottom, outerwear: outer, shoes }, 'separates');
          });
        });
      });
    });
  } else if (midLayerTops.length > 0 && bottoms.length > 0) {
    // User only selected a mid-layer knit/sweater without a base top
    bottoms.slice(0, 2).forEach((bottom) => {
      shoeOptions.forEach((shoes) => {
        pushCandidate({ top: midLayerTops[0], bottom, outerwear: null, shoes }, 'separates');
      });
    });
  }

  // Path B: Full-Body (dress/abaya/kaftan/suit + optional layered baseTop + optional outerwear + footwear)
  if (fullBodies.length > 0) {
    fullBodies.slice(0, 3).forEach((dress) => {
      const dressTmpl = tmplById[dress.id];
      const needsBase = starterFullBodyRequiresBaseLayer(dressTmpl, weatherCtx);
      const baseOptions =
        needsBase && baseTops.length > 0 ? [baseTops[0], null] : [null];
      baseOptions.forEach((baseTop) => {
        outerOptions.forEach((outer) => {
          shoeOptions.forEach((shoes) => {
            pushCandidate(
              { dress, top: baseTop, outerwear: outer, shoes },
              'full_body'
            );
          });
        });
      });
    });
  }

  // Fallback if selection is incomplete (e.g., partial draft preview)
  if (candidates.length === 0 && localizedItems.length > 0) {
    pushCandidate(
      {
        top: baseTops[0] || midLayerTops[0] || null,
        bottom: bottoms[0] || null,
        outerwear: outerwears[0] || null,
        shoes: footwears[0] || null,
      },
      'separates'
    );
  }

  candidates.sort((a, b) => b.score - a.score || a.rankSum - b.rankSum);
  return candidates;
}

/**
 * Assembles the highest-scoring weather- and rule-compliant head-to-toe outfit
 * from the user's selected starter items.
 */
export function assembleStarterOutfit(selectedIds = [], weatherInput = 20, tFn = null) {
  const weatherCtx = normalizeOnboardingWeather(weatherInput);
  const candidates = getStarterOutfitCandidates(selectedIds, weatherCtx, tFn);
  if (candidates.length > 0) {
    const best = candidates[0];
    return {
      avatarOutfitItems: best.avatarOutfitItems,
      outfitPieces: best.outfitPieces,
      mode: best.mode,
      weather: best.weather,
      isSuitable: best.isSuitable,
      issues: best.issues,
    };
  }
  return {
    avatarOutfitItems: {},
    outfitPieces: [],
    mode: 'separates',
    weather: {
      temp_c: weatherCtx.tempC,
      condition: weatherCtx.condition,
      city: weatherCtx.city,
    },
    isSuitable: false,
    issues: ['incomplete_selection'],
  };
}

/**
 * Flushes the guest/authenticated onboarding draft to the backend:
 *   1. Non-destructively merges profile fields via `api.patchMe(profilePatch)`
 *   2. Seeds selected Starter Capsule items via `api.createItem(itemPayload)`
 *   3. Stores the first outfit in `sessionStorage` so `/stylist` loads it immediately
 */
export async function flushOnboardingDraftToBackend({
  api,
  closetStore,
  currentUser,
  draft: explicitDraft,
  weather: explicitWeather,
  t: explicitT,
} = {}) {
  const draft = explicitDraft || getOnboardingDraft();
  if (!draft || !api) return { seededItems: [], updatedUser: currentUser };

  const activeLang =
    draft.preferred_language ||
    (typeof i18n?.language === 'string' && i18n.language.split('-')[0].toLowerCase()) ||
    currentUser?.preferred_language ||
    'en';
  if (activeLang && i18n && i18n.language !== activeLang && typeof i18n.changeLanguage === 'function') {
    try {
      await i18n.changeLanguage(activeLang);
    } catch {
      // ignore
    }
  }
  const translate =
    typeof explicitT === 'function'
      ? explicitT
      : typeof i18n?.t === 'function'
        ? i18n.t.bind(i18n)
        : null;

  const existingBM = currentUser?.body_measurements || currentUser?.measurements || {};
  const draftM = draft.measurements || {};
  const predicted = draft.predicted_sizes || {};
  const recSizes = predicted.recommended_sizes || {};

  const profilePatch = {
    preferred_language: activeLang,
  };

  if (!existingBM.height || draft.step >= 2) {
    const heightCm = Number(draftM.height_cm) || existingBM.height || existingBM.height_cm || 168;
    const weightKg = Number(draftM.weight_kg) || existingBM.weight || existingBM.weight_kg || 62;
    const waistCm = Number(draftM.waist_cm) || existingBM.waist || existingBM.waist_cm || 72;
    const footLengthCm = Number(draftM.foot_length_cm) || existingBM.foot_length || existingBM.foot_length_cm || 24.5;
    const shouldersCm = predicted.shoulders ? Math.round(predicted.shoulders * 10) / 10 : undefined;
    const chestCm = predicted.chest ? Math.round(predicted.chest * 10) / 10 : undefined;
    const hipCm = predicted.hip ? Math.round(predicted.hip * 10) / 10 : undefined;
    const sleeveCm = predicted.sleeve ? Math.round(predicted.sleeve * 10) / 10 : undefined;
    const inseamCm = predicted.inseam ? Math.round(predicted.inseam * 10) / 10 : undefined;
    const outseamCm = predicted.outseam ? Math.round(predicted.outseam * 10) / 10 : undefined;

    profilePatch.sex = draft.sex || currentUser?.sex || 'female';
    profilePatch.skin_tone = draftM.skin_tone || currentUser?.skin_tone || '#E0AC69';
    if (draft.hair && typeof draft.hair === 'object') {
      profilePatch.hair = {
        ...(currentUser?.hair || {}),
        ...draft.hair,
      };
    }
    profilePatch.units = {
      weight: draft.unit_system === 'imperial' ? 'lb' : 'kg',
      length: draft.unit_system === 'imperial' ? 'in' : 'cm',
    };
    profilePatch.body_measurements = {
      ...existingBM,
      height: heightCm,
      height_cm: heightCm,
      weight: weightKg,
      weight_kg: weightKg,
      waist: waistCm,
      waist_cm: waistCm,
      foot_length: footLengthCm,
      foot_length_cm: footLengthCm,
      ...(shouldersCm ? { shoulders: shouldersCm, shoulders_cm: shouldersCm } : {}),
      ...(chestCm ? { chest: chestCm, chest_cm: chestCm } : {}),
      ...(hipCm ? { hip: hipCm, hips: hipCm, hips_cm: hipCm } : {}),
      ...(sleeveCm ? { sleeve: sleeveCm, arm_length: sleeveCm } : {}),
      ...(inseamCm ? { inseam: inseamCm, inseam_cm: inseamCm } : {}),
      ...(outseamCm ? { outseam: outseamCm } : {}),
      ...(recSizes.shirt_size ? { shirt_size: recSizes.shirt_size } : {}),
      ...(recSizes.pants_size ? { pants_size: recSizes.pants_size } : {}),
      ...(recSizes.shoe_size_us ? { shoe_size: String(recSizes.shoe_size_us), shoe_size_us: String(recSizes.shoe_size_us) } : {}),
      ...(recSizes.dress_size && recSizes.dress_size !== 'N/A' ? { dress_size: String(recSizes.dress_size) } : {}),
      ...(recSizes.bra_size && recSizes.bra_size !== 'N/A' ? { bra_size: String(recSizes.bra_size) } : {}),
    };
  }

  profilePatch.style_profile = {
    ...(currentUser?.style_profile || {}),
    aesthetics: Array.isArray(draft.aesthetics) && draft.aesthetics.length > 0
      ? draft.aesthetics
      : currentUser?.style_profile?.aesthetics || ['minimalist'],
    color_palette: Array.isArray(draft.color_palette) && draft.color_palette.length > 0
      ? draft.color_palette
      : currentUser?.style_profile?.color_palette || ['neutrals'],
  };

  profilePatch.cultural_context = {
    ...(currentUser?.cultural_context || {}),
    dress_conservativeness:
      draft.conservativeness ||
      currentUser?.cultural_context?.dress_conservativeness ||
      'moderate',
  };

  if (draft.occupation && !currentUser?.occupation) {
    profilePatch.occupation = draft.occupation;
  }

  const sub = currentUser?.subscription || {};
  const isPaidTier = Boolean(sub.is_active && sub.plan_type && sub.plan_type !== 'free');
  profilePatch.migration_flag =
    isPaidTier && draft.migration_flag === 'Migrate'
      ? 'Migrate'
      : currentUser?.migration_flag || 'New';

  if (draft.is_professional || draft.professional?.is_professional) {
    profilePatch.professional = {
      ...(currentUser?.professional || {}),
      is_professional: true,
      profession: draft.professional?.profession || 'personal_stylist',
      approval_status: currentUser?.professional?.approval_status || 'self',
      business: {
        ...(currentUser?.professional?.business || {}),
        ...(draft.professional?.business || {}),
      },
    };
  }

  let updatedUser = currentUser;
  const updateUserFn = api.patchMe || api.updateMe;
  if (typeof updateUserFn === 'function') {
    try {
      updatedUser = await updateUserFn(profilePatch);
    } catch (err) {
      console.warn('Onboarding profile merge warning:', err);
    }
  }
  if (
    profilePatch.migration_flag === 'Migrate' &&
    typeof api.updateMigrationFlag === 'function'
  ) {
    try {
      await api.updateMigrationFlag('Migrate');
    } catch {
      // non-fatal if patchMe already persisted migration_flag
    }
  }

  // 2. Resolve live weather context so seeded outfits match real conditions
  const extractWeatherObj = (raw) => {
    if (!raw || typeof raw !== 'object') return null;
    const candidateTemp = raw.temp_c ?? raw.tempC ?? raw.temperature_c ?? raw.temperature;
    if (!Number.isFinite(Number(candidateTemp))) return null;
    return {
      temp_c: Math.round(Number(candidateTemp)),
      condition: raw.condition || raw.weather_condition || 'Clear',
      city: raw.city || raw.location || null,
    };
  };

  let resolvedWeather = extractWeatherObj(explicitWeather) || extractWeatherObj(draft.weather);
  const getWeatherFn = api.getWeather || api.misc?.getWeather;
  if (!resolvedWeather && typeof getWeatherFn === 'function') {
    try {
      const liveW = await getWeatherFn();
      resolvedWeather = extractWeatherObj(liveW);
    } catch {
      // non-fatal fallback below
    }
  }
  if (!resolvedWeather) {
    resolvedWeather = { temp_c: 20, condition: 'Clear', city: null };
  }

  // 3. Seed selected Starter Capsule items (idempotent: skip items already in closet)
  const selectedIds = Array.from(new Set(draft.starter_item_ids || []));
  const existingClosetItems =
    (typeof closetStore?.getSnapshot === 'function' && closetStore.getSnapshot()?.items) || [];
  const seededItems = [];
  const idMap = {};
  const seededByTemplateId = {};
  const createItemFn = api.createItem || api.closet?.createItem;

  const seedTemplateIfNeeded = async (starterId) => {
    if (!starterId) return null;
    if (idMap[starterId]) return seededByTemplateId[starterId] || { id: idMap[starterId] };
    const template = ONBOARDING_DATASET_BY_ID[starterId];
    if (!template) return null;

    const existingMatch = Array.isArray(existingClosetItems)
      ? existingClosetItems.find(
          (ci) =>
            ci &&
            (ci.clean_image_url === template.image_url ||
              ci.original_image_url === template.image_url ||
              (ci.is_starter_capsule && (ci.title === template.title || ci.name === template.name)))
        )
      : null;

    if (existingMatch) {
      const matchId = existingMatch.id || existingMatch._id;
      idMap[starterId] = matchId;
      seededByTemplateId[starterId] = existingMatch;
      return existingMatch;
    }

    if (typeof createItemFn !== 'function') return null;

    try {
      const localized = localizeStarterItem(template, translate);
      const created = await createItemFn({
        source: 'Private',
        name: localized.name,
        title: localized.title,
        caption: localized.caption,
        category: template.category,
        sub_category: localized.sub_category,
        item_type: localized.item_type,
        gender: template.gender,
        dress_code: template.dress_code,
        season: template.season,
        color: localized.color,
        colors: localized.colors,
        material: localized.material,
        fabric_materials: localized.fabric_materials,
        pattern: template.pattern,
        tags: Array.from(new Set(['starter_capsule', ...(template.tags || [])])),
        original_image_url: template.image_url,
        clean_image_url: template.image_url,
        clean_image_status: 'ready',
        is_starter_capsule: true,
      });
      if (created) {
        seededItems.push(created);
        idMap[starterId] = created.id || created._id;
        seededByTemplateId[starterId] = created;
        if (closetStore) {
          if (typeof closetStore.upsert === 'function') {
            closetStore.upsert(created);
          } else if (typeof closetStore.upsertItem === 'function') {
            closetStore.upsertItem(created);
          }
        }
        return created;
      }
    } catch (err) {
      console.warn(`Failed seeding starter item ${starterId}:`, err);
    }
    return null;
  };

  if (selectedIds.length > 0 && typeof createItemFn === 'function') {
    for (const starterId of selectedIds) {
      await seedTemplateIfNeeded(starterId);
    }
  }

  // 4. Assemble, validate against backend RAG rules when available, & store first outfit
  try {
    const evaluateFn = api.evaluateOutfit || api.outfits?.evaluateOutfit;
    const buildEvalItems = (candidate) =>
      Object.entries(candidate.avatarOutfitItems || {}).map(([slot, entry]) => {
        const tmpl = ONBOARDING_DATASET_BY_ID[entry.id] || {};
        const seededDoc = seededByTemplateId[entry.id] || {};
        const realId = idMap[entry.id] || entry.id;
        return {
          ...tmpl,
          ...seededDoc,
          id: realId,
          closet_item_id: realId,
          role: entry.role || slot,
          category: seededDoc.category || tmpl.category || entry.category,
          sub_category: seededDoc.sub_category || entry.sub_category || tmpl.sub_category,
          item_type: seededDoc.item_type || entry.item_type || tmpl.item_type,
          title: seededDoc.title || entry.title || entry.name,
          name: seededDoc.name || entry.name || entry.title,
          season: seededDoc.season || tmpl.season,
          material: seededDoc.material || tmpl.material,
          dress_code: seededDoc.dress_code || tmpl.dress_code,
          tags: seededDoc.tags || tmpl.tags,
        };
      });

    const evaluateCandidateWithBackend = async (candidate) => {
      if (typeof evaluateFn !== 'function' || !candidate) return null;
      try {
        return await evaluateFn({
          items: buildEvalItems(candidate),
          weather: resolvedWeather,
          occasion: 'daily',
          include_replacements: false,
        });
      } catch {
        return null;
      }
    };

    const initialCandidates = getStarterOutfitCandidates(selectedIds, resolvedWeather, translate);
    let chosenCandidate = initialCandidates[0] || null;
    let finalEval = null;

    if (typeof evaluateFn === 'function' && initialCandidates.length > 0) {
      let bestPassing = null;
      let bestOverall = null;
      for (const cand of initialCandidates.slice(0, 6)) {
        const ev = await evaluateCandidateWithBackend(cand);
        if (!ev) continue;
        if (!bestOverall || (ev.harmony_score ?? 0) > (bestOverall.ev.harmony_score ?? 0)) {
          bestOverall = { cand, ev };
        }
        if (ev.is_aesthetic_pass) {
          bestPassing = { cand, ev };
          break;
        }
      }

      if (bestPassing) {
        chosenCandidate = bestPassing.cand;
        finalEval = bestPassing.ev;
      } else {
        // User's selected starter pieces could not form a compliant outfit for live weather:
        // seed only the missing weather-safe staples from autoSelectStarterCapsule and re-evaluate.
        const fallbackIds = autoSelectStarterCapsule({
          sex: draft.sex || currentUser?.sex || 'female',
          aesthetics: draft.aesthetics,
          conservativeness: draft.conservativeness,
          occupation: draft.occupation,
          weather: resolvedWeather,
        });
        const missingFallbackIds = fallbackIds.filter((fid) => !selectedIds.includes(fid));
        for (const fid of missingFallbackIds) {
          await seedTemplateIfNeeded(fid);
        }
        const augmentedIds = Array.from(new Set([...selectedIds, ...missingFallbackIds]));
        const repairedCandidates = getStarterOutfitCandidates(
          augmentedIds,
          resolvedWeather,
          translate
        );
        for (const cand of repairedCandidates.slice(0, 8)) {
          const ev = await evaluateCandidateWithBackend(cand);
          if (!ev) continue;
          if (!bestOverall || (ev.harmony_score ?? 0) > (bestOverall.ev.harmony_score ?? 0)) {
            bestOverall = { cand, ev };
          }
          if (ev.is_aesthetic_pass) {
            bestPassing = { cand, ev };
            break;
          }
        }
        if (bestPassing) {
          chosenCandidate = bestPassing.cand;
          finalEval = bestPassing.ev;
        } else if (bestOverall) {
          chosenCandidate = bestOverall.cand;
          finalEval = bestOverall.ev;
        }
      }
    }

    const mappedAvatarItems = {};
    const garments = [];
    Object.entries((chosenCandidate && chosenCandidate.avatarOutfitItems) || {}).forEach(
      ([slot, entry]) => {
        const realId = idMap[entry.id] || entry.id;
        const mapped = {
          ...entry,
          id: realId,
          closet_item_id: realId,
        };
        mappedAvatarItems[slot] = mapped;
        garments.push({
          closet_item_id: realId,
          role: entry.role || slot,
          category: entry.category,
          sub_category: entry.sub_category,
          item_type: entry.item_type,
          title: entry.title || entry.name,
          name: entry.name || entry.title,
          image_url: entry.image_url,
          clean_image_url: entry.image_url,
          avatar_fit: entry.avatar_fit || null,
        });
      }
    );
    if (typeof window !== 'undefined' && Object.keys(mappedAvatarItems).length > 0) {
      const firstOutfitName = translate
        ? translate('onboarding.firstOutfitTitle', { defaultValue: 'My First AI Look' })
        : 'My First AI Look';
      window.sessionStorage.setItem(
        ONBOARDING_FIRST_OUTFIT_KEY,
        JSON.stringify({
          name: firstOutfitName,
          avatarOutfitItems: mappedAvatarItems,
          garments,
          weather: resolvedWeather,
          occasion: 'daily',
          aesthetic_evaluation: finalEval || null,
          createdAt: new Date().toISOString(),
        })
      );
    }
  } catch {
    // ignore sessionStorage errors
  }

  markOnboardingCompleted(updatedUser?.id || currentUser?.id || 'done');
  clearOnboardingDraft();

  return {
    flushed: true,
    createdCount: seededItems.length,
    seededItems,
    updatedUser,
    redirectTo: '/stylist?onboarded=1',
  };
}
