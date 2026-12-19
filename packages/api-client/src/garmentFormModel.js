/**
 * Pure web garment form model shared by AddItem.jsx and ItemDetail.jsx.
 *
 * Zero React, DOM, router, Three.js, or API imports so every coercion,
 * hydration, dirty-diff, and payload builder function can be unit-tested
 * directly in Node/Jest without UI harness mocks.
 */

import { deriveSizeFromPreferences } from './sizePreferences.js';
import {
  ALL_CURRENCY_OPTIONS,
  CATEGORY_OPTIONS,
  CONDITION_OPTIONS,
  DRESS_CODE_OPTIONS,
  FIT_OPTIONS,
  GENDER_OPTIONS,
  INTENT_VALUES,
  PATTERN_OPTIONS,
  QUALITY_OPTIONS,
  SEASON_OPTIONS,
  STATE_OPTIONS,
  canonicalSubCategoryKey,
  labelForCategory,
  labelForColor,
  labelForItemType,
  labelForMaterial,
  labelForSubCategory,
  labelForTag,
  normalizePatternCode,
  resolveCanonicalCategoryValue,
} from './taxonomy.js';
import { buildUnicodeTermRegex, hasUnicodeTerm } from './unicodeMatch.js';

function _defaultFormatCurrency(cents, currency = 'USD') {
  if (cents == null || cents === '' || Number.isNaN(Number(cents))) return '';
  const code = String(currency || 'USD').trim().toUpperCase() || 'USD';
  const amount = Number(cents) / 100;
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(2)}`;
  }
}

export function resolveDefaultGarmentSource(intent) {
  const v = String(intent || 'own').trim().toLowerCase();
  return v && v !== 'own' ? 'Shared' : 'Private';
}

export {
  ALL_CURRENCY_OPTIONS,
  CATEGORY_OPTIONS,
  CONDITION_OPTIONS,
  DRESS_CODE_OPTIONS,
  FIT_OPTIONS,
  GENDER_OPTIONS,
  INTENT_VALUES,
  PATTERN_OPTIONS,
  QUALITY_OPTIONS,
  SEASON_OPTIONS,
  STATE_OPTIONS,
};

export const EDITABLE_FIELDS = [
  'title',
  'caption',
  'category',
  'sub_category',
  'item_type',
  'brand',
  'gender',
  'dress_code',
  'fit',
  'season',
  'tradition',
  'size',
  'color',
  'colors',
  'material',
  'fabric_materials',
  'pattern',
  'state',
  'condition',
  'quality',
  'repair_advice',
  'price_cents',
  'currency',
  'marketplace_intent',
  'formality',
  'cultural_tags',
  'tags',
  'notes',
  'reconstructed_image_url',
  'reconstruction_metadata',
  'clean_image_url',
  'clean_image_status',
  'preferred_image_view',
  'footwear_anatomy',
  'garment_anatomy',
];

const _COUNTRY_TO_CURRENCY = {
  US: 'USD',
  IL: 'ILS',
  GB: 'GBP',
  JP: 'JPY',
  IN: 'INR',
  RU: 'RUB',
  CN: 'CNY',
  TW: 'TWD',
  HK: 'HKD',
  CA: 'CAD',
  AU: 'AUD',
  NZ: 'NZD',
  CH: 'CHF',
  BR: 'BRL',
  MX: 'MXN',
  AR: 'ARS',
  CL: 'CLP',
  CO: 'COP',
  PE: 'PEN',
  UY: 'UYU',
  ZA: 'ZAR',
  SG: 'SGD',
  MY: 'MYR',
  TH: 'THB',
  ID: 'IDR',
  PH: 'PHP',
  KR: 'KRW',
  AE: 'AED',
  SA: 'SAR',
  EG: 'EGP',
  TR: 'TRY',
  SE: 'SEK',
  NO: 'NOK',
  DK: 'DKK',
  PL: 'PLN',
};

const _LANG_TO_CURRENCY = {
  he: 'ILS',
  iw: 'ILS',
  ja: 'JPY',
  hi: 'INR',
  ru: 'RUB',
  zh: 'CNY',
  de: 'EUR',
  fr: 'EUR',
  it: 'EUR',
  es: 'EUR',
  pt: 'EUR',
  ar: 'AED',
};

const _FALLBACK_PRICE_CENTS = {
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

const _RE_HIJAB = buildUnicodeTermRegex([
  'hijab', 'hijabs', 'khimar', 'shayla', 'sheila', 'sheilas', 'al-amira', 'alamira', 'chador', 'niqab', 'jilbab',
  'headscarf', 'headscarves', 'head scarf', 'head wrap', 'headwrap', 'tichel', 'mitpachat',
  'מטפחת', 'כיסוי ראש', 'כיסויי ראש', 'טיכל',
  "חיג'אב", 'חיג׳אב', "חג'אב", 'חג׳אב',
  'حجاب', 'خمار', 'شيلة', 'طرحة', 'جلباب',
  'foulard', 'kopftuch', 'хиджаб', 'ヒジャブ', '히잡',
]);

const _RE_EXPLICIT_SCARF_ONLY = buildUnicodeTermRegex([
  'neck scarf', 'silk scarf', 'wool scarf', 'winter scarf', 'knit scarf', 'cashmere scarf',
  'neckerchief', 'bandana', 'pashmina',
  'צעיף', 'צעיף צוואר', 'צעיף משי', 'צעיף צמר', 'שאל',
  'وشاح', 'écharpe', 'schal', 'bufanda', 'sciarpa', 'шарф', 'マフラー', '스카프',
]);

const _isHijabItem = (item) => {
  if (!item || typeof item !== 'object') return false;
  const structuredText = [item.sub_category, item.subcategory, item.item_type, item.itemType]
    .filter(Boolean)
    .join(' ')
    .trim();
  const identityText = [structuredText, item.name, item.title].filter(Boolean).join(' ').trim();
  if (
    structuredText
    && hasUnicodeTerm(structuredText, _RE_EXPLICIT_SCARF_ONLY)
    && !hasUnicodeTerm(identityText, _RE_HIJAB)
  ) {
    return false;
  }
  const fullBlob = [identityText, item.category, item.caption, item.tradition]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (!fullBlob) return false;
  if (
    hasUnicodeTerm(fullBlob, _RE_EXPLICIT_SCARF_ONLY)
    && !hasUnicodeTerm(fullBlob, _RE_HIJAB)
  ) {
    return false;
  }
  return hasUnicodeTerm(fullBlob, _RE_HIJAB);
};

/**
 * @param {Record<string, any> | null} [user]
 * @returns {string}
 */
export function getDefaultCurrency(user = null) {
  const userCurr = user?.currency && String(user.currency).trim().toUpperCase();
  if (userCurr && /^[A-Z]{3}$/.test(userCurr)) {
    return userCurr;
  }
  try {
    const rawLocale = typeof navigator !== 'undefined' && navigator?.language
      ? navigator.language
      : 'en-US';
    const locale = String(rawLocale).toUpperCase();
    const country = locale.split('-')[1];
    if (country && _COUNTRY_TO_CURRENCY[country]) {
      return _COUNTRY_TO_CURRENCY[country];
    }
    const lang = locale.split('-')[0].toLowerCase();
    return _LANG_TO_CURRENCY[lang] || 'USD';
  } catch {
    return 'USD';
  }
}

export const fmtCents = (cents, currency = 'USD', formatter = _defaultFormatCurrency) => formatter(cents, currency);

export const priceCentsToMajorUnits = (cents) =>
  Math.round(Number(cents ?? 0) / 100);

export const majorUnitsToPriceCents = (units) => {
  if (units === '' || units == null) return null;
  const rounded = Math.round(Number(units));
  return Number.isFinite(rounded) ? rounded * 100 : null;
};

export function toggleSeasonSelection(currentSeasons, value) {
  const next = new Set(Array.isArray(currentSeasons) ? currentSeasons : []);
  if (value === 'all') {
    if (next.has('all') && next.size === 1) {
      next.clear();
    } else {
      next.clear();
      next.add('all');
    }
  } else {
    next.delete('all');
    if (next.has(value)) next.delete(value);
    else next.add(value);
  }
  return Array.from(next);
}

/**
 * Normalizes an array of {name, pct} or string items so that:
 * 1. Every entry is { name: string, pct: number }.
 * 2. Missing, null, or zero percentages are intelligently inferred.
 * 3. Total sum strictly equals 100%.
 */
export function normalizeWeightedTags(tags) {
  if (!tags) return [];
  const arr = Array.isArray(tags) ? tags : [tags];
  const clean = [];
  for (const it of arr) {
    if (typeof it === 'string' && it.trim()) {
      clean.push({ name: it.trim(), pct: null });
    } else if (it && typeof it === 'object' && it.name) {
      const p = it.pct != null && it.pct !== '' && !isNaN(Number(it.pct)) ? Number(it.pct) : null;
      clean.push({ ...it, pct: p });
    }
  }
  if (!clean.length) return [];
  if (clean.length === 1) {
    clean[0].pct = 100;
    return clean;
  }
  const knownSum = clean.reduce((s, c) => s + (c.pct != null && c.pct > 0 ? c.pct : 0), 0);
  const unassigned = clean.filter((c) => c.pct == null || c.pct <= 0);

  if (unassigned.length === 0 && knownSum === 100) {
    return clean;
  }

  if (knownSum > 0 && knownSum < 100 && unassigned.length > 0) {
    const rem = 100 - knownSum;
    const share = Math.floor(rem / unassigned.length);
    let distributed = 0;
    unassigned.forEach((c, idx) => {
      if (idx === unassigned.length - 1) {
        c.pct = rem - distributed;
      } else {
        c.pct = share;
        distributed += share;
      }
    });
    return clean;
  }

  if (clean.length === 2) {
    clean[0].pct = 70;
    clean[1].pct = 30;
  } else if (clean.length === 3) {
    clean[0].pct = 60;
    clean[1].pct = 25;
    clean[2].pct = 15;
  } else if (clean.length === 4) {
    clean[0].pct = 50;
    clean[1].pct = 25;
    clean[2].pct = 15;
    clean[3].pct = 10;
  } else {
    const share = Math.floor(100 / clean.length);
    const rem = 100 % clean.length;
    clean.forEach((c, idx) => {
      c.pct = share + (idx === 0 ? rem : 0);
    });
  }
  return clean;
}

export const sanitizeArabicBleedInHebrew = (text) => {
  if (!text || typeof text !== 'string') return text;
  let s = text;
  const arBound = (pat) => new RegExp(`(^|[^\\u0600-\\u06FF])(?:${pat})(?=$|[^\\u0600-\\u06FF])`, 'gi');
  s = s.replace(arBound('درابيه(?:ات)?|درابية'), '$1כיווצים');
  s = s.replace(arBound('كشكش(?:ة|ات)?'), '$1כיווצים');
  s = s.replace(arBound('مكشكش'), '$1מכווץ');
  s = s.replace(arBound('كورسيه'), '$1מחוך');
  s = s.replace(arBound('شيفון|شيفون'), '$1שיפון');
  s = s.replace(arBound('ساتان'), '$1סאטן');
  s = s.replace(arBound('دانتيل'), '$1תחרה');
  s = s.replace(arBound('بليسيه'), '$1פליסה');
  s = s.replace(arBound('بليزر|بليزار'), '$1בלייזר');
  s = s.replace(arBound('سحاب'), '$1רוכסן');
  s = s.replace(arBound('أزرار'), '$1כפתורים');
  s = s.replace(arBound('تطريز'), '$1רקמה');
  s = s.replace(arBound('مطرز(?:ة)?'), '$1רקום');
  s = s.replace(arBound('ياقة'), '$1צווארון');
  s = s.replace(/(^|[^\u0590-\u05ea])מנוספת(?=$|[^\u0590-\u05ea])/gu, '$1מכווצת');
  s = s.replace(/(^|[^\u0590-\u05ea])מנוסף(?=$|[^\u0590-\u05ea])/gu, '$1מכווץ');
  s = s.replace(/(^|[^\u0590-\u05ea])מנוספות(?=$|[^\u0590-\u05ea])/gu, '$1מכווצות');
  s = s.replace(/(^|[^\u0590-\u05ea])מנוספים(?=$|[^\u0590-\u05ea])/gu, '$1מכווצים');
  s = s.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return s;
};

export const formatDetectedGarmentLabel = (raw, t) => {
  if (!raw) return '';
  const str = String(raw).trim();
  const s = str.toLowerCase().replace(/[\s-]+/g, '_');

  const direct = labelForItemType(str, t);
  if (direct && direct.toLowerCase() !== str.toLowerCase() && direct.toLowerCase() !== s) {
    return direct;
  }

  const lookupKeys = [
    `taxonomy.sub_category.${s}`,
    `taxonomy.subcategories.${s}`,
  ];
  if (s.endsWith('es')) {
    const sing = s.slice(0, -2);
    lookupKeys.push(`taxonomy.sub_category.${sing}`, `taxonomy.subcategories.${sing}`, `taxonomy.categories.${sing}`);
  }
  if (s.endsWith('s')) {
    const sing = s.slice(0, -1);
    lookupKeys.push(`taxonomy.sub_category.${sing}`, `taxonomy.subcategories.${sing}`, `taxonomy.categories.${sing}`);
  }
  for (const key of lookupKeys) {
    const translated = typeof t === 'function' ? t(key, { defaultValue: '' }) : '';
    if (translated && translated !== key) return translated;
  }

  const cat = labelForCategory(s, t);
  if (cat && cat.toLowerCase() !== str.toLowerCase() && cat.toLowerCase() !== s) {
    return cat;
  }
  return direct || str;
};

export function createBlankGarmentForm(user = null) {
  return {
    name: '',
    title: '',
    caption: '',
    category: 'Base Layer',
    sub_category: '',
    item_type: '',
    brand: '',
    gender: '',
    dress_code: '',
    fit: '',
    season: [],
    tradition: '',
    colors: [],
    fabric_materials: [],
    pattern: '',
    state: '',
    condition: '',
    quality: '',
    size: '',
    price_cents: 0,
    currency: getDefaultCurrency(user),
    marketplace_intent: 'own',
    repair_advice: '',
    tags: [],
    image_quality_status: '',
    image_quality_reason: '',
    reconstruction_prompt: '',
    footwear_anatomy: null,
    garment_anatomy: null,
  };
}

export function buildReceiptLockedFields(item = {}) {
  const hasPrice = item.price_cents != null && (item.price_cents || item.price_cents === 0);
  const hasColors = Array.isArray(item.colors) && item.colors.length > 0;
  return [
    (item.name || item.title) ? 'title' : null,
    item.brand ? 'brand' : null,
    item.size ? 'size' : null,
    hasPrice ? 'price_cents' : null,
    hasPrice ? 'purchase_price_cents' : null,
    item.category ? 'category' : null,
    hasColors ? 'colors' : null,
    hasColors ? 'color' : null,
    item.gender ? 'gender' : null,
    item.state ? 'state' : null,
  ].filter(Boolean);
}

const _dedupeTags = (tags) => {
  if (!Array.isArray(tags)) return [];
  const seen = new Set();
  const res = [];
  for (const raw of tags) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    const norm = clean.toLowerCase();
    const sing = norm.length > 3 && norm.endsWith('s') ? norm.slice(0, -1) : norm;
    if (!seen.has(norm) && !seen.has(sing)) {
      seen.add(norm);
      seen.add(sing);
      res.push(clean);
    }
  }
  return res;
};

const _normalizeUserGender = (user) => {
  const raw = String(user?.gender || user?.sex || user?.avatar_gender || '').trim().toLowerCase();
  if (['male', 'men', 'גבר', 'זכר'].includes(raw)) return 'men';
  if (['female', 'women', 'אישה', 'נקבה'].includes(raw)) return 'women';
  return null;
};

/**
 * Hydrate an analyzer/DPP response into an editable AddItem form dict.
 *
 * Heavy vision attribute coercion and multilingual repair already happen in
 * backend ``vision/validation.py``; this function handles client defaults
 * (user size preferences, category price floor, hijab safeguards, display
 * localization when ``t`` is provided, and weighted tag normalization).
 */
export function hydrateGarmentFromAnalysis(analysis, user = null, t = null, i18n = null) {
  const blank = createBlankGarmentForm(user);
  const a = analysis || {};
  const out = {
    ...blank,
    ...Object.fromEntries(Object.entries(a).filter(([k]) => k in blank)),
  };

  const lang = String(
    i18n?.language
      || (typeof i18n === 'string' ? i18n : '')
      || user?.preferred_language
      || 'en',
  ).split('-')[0].toLowerCase();
  const isHe = lang === 'he' || lang === 'iw';

  if (user && (!out.size || String(out.size).trim() === '')) {
    const pref = deriveSizeFromPreferences(user, out);
    if (pref) out.size = pref;
  }

  out.tags = _dedupeTags(out.tags);
  if (out.pattern) out.pattern = normalizePatternCode(out.pattern);

  if (!out.price_cents || Number(out.price_cents) === 0) {
    out.price_cents = _FALLBACK_PRICE_CENTS[out.category] || 2500;
  }

  const hijab = _isHijabItem(out);
  if (hijab) {
    out.gender = 'women';
    out.season = ['all'];
    if (!out.dress_code || out.dress_code === 'casual') {
      out.dress_code = 'traditional';
    }
    if (!out.tradition) {
      out.tradition = isHe ? 'איסלאמית' : 'Islamic';
    }
  } else if (!out.gender) {
    out.gender = a.model_gender === 'women' || a.model_gender === 'men'
      ? a.model_gender
      : (_normalizeUserGender(user) || 'unisex');
  }

  if (!out.season || (Array.isArray(out.season) && out.season.length === 0)) {
    out.season = [];
  } else if (!Array.isArray(out.season)) {
    out.season = [out.season];
  }

  if (!out.dress_code) out.dress_code = out.tradition ? 'traditional' : 'casual';
  if (!out.fit) out.fit = hijab ? 'loose' : 'regular';
  if (!out.condition) out.condition = 'good';
  if (!out.quality) out.quality = 'mid';
  if (!out.state) out.state = 'used';

  if (typeof t === 'function') {
    const subRaw = String(out.sub_category || '').trim();
    const itemRaw = String(out.item_type || '').trim();
    const subKey = canonicalSubCategoryKey(subRaw);
    if (subKey && subKey !== 'other') {
      const localizedSub = labelForSubCategory(subKey, t);
      if (localizedSub && localizedSub !== subKey) {
        out.sub_category = localizedSub;
      }
    }
    if (itemRaw) {
      const localizedItem = labelForItemType(itemRaw, t);
      if (localizedItem && localizedItem !== itemRaw && (lang === 'en' || !/[a-zA-Z]/.test(localizedItem))) {
        out.item_type = localizedItem;
      }
    }
  }

  if (isHe) {
    if (out.caption) out.caption = sanitizeArabicBleedInHebrew(out.caption);
    if (out.name) out.name = sanitizeArabicBleedInHebrew(out.name);
    if (out.title) out.title = sanitizeArabicBleedInHebrew(out.title);
    if (Array.isArray(out.tags)) {
      out.tags = out.tags.map((tag) => (typeof tag === 'string' ? sanitizeArabicBleedInHebrew(tag) : tag)).filter(Boolean);
    }
  }

  if (Array.isArray(out.colors) && out.colors.length > 0) {
    out.colors = normalizeWeightedTags(
      typeof t === 'function'
        ? out.colors.map((c) => {
          const rawName = typeof c === 'string' ? c : c?.name || '';
          const localized = rawName ? (labelForColor(rawName, t) || rawName) : rawName;
          return typeof c === 'string' ? { name: localized, pct: null } : { ...c, name: localized };
        })
        : out.colors,
    );
  } else if (a.color) {
    const colName = (typeof t === 'function' ? labelForColor(a.color, t) : null) || a.color;
    out.colors = normalizeWeightedTags([{ name: colName, pct: 100 }]);
  }
  if (Array.isArray(out.fabric_materials) && out.fabric_materials.length > 0) {
    out.fabric_materials = normalizeWeightedTags(
      typeof t === 'function'
        ? out.fabric_materials.map((m) => {
          const rawName = typeof m === 'string' ? m : m?.name || '';
          const localized = rawName ? (labelForMaterial(rawName, t) || rawName) : rawName;
          return typeof m === 'string' ? { name: localized, pct: null } : { ...m, name: localized };
        })
        : out.fabric_materials,
    );
  }
  if (typeof t === 'function' && Array.isArray(out.tags) && out.tags.length > 0) {
    const seen = new Set();
    const isAccessory = String(out.category || '').toLowerCase() === 'accessories';
    const excluded = new Set([
      String(out.category || '').toLowerCase(),
      String(out.sub_category || '').toLowerCase(),
      String(out.item_type || '').toLowerCase(),
      'clothing', 'garment', 'fashion', 'apparel', 'footwear',
    ]);
    const localizedTags = [];
    for (const tg of out.tags) {
      if (!tg) continue;
      const rawLow = String(tg).trim().toLowerCase();
      if (!isAccessory && (rawLow === 'rings' || rawLow === 'ring' || rawLow === 'טבעות' || rawLow === 'טבעת')) {
        continue;
      }
      const localizedTg = labelForTag(tg, t) || tg;
      const k = String(localizedTg).trim().toLowerCase();
      if (!k || seen.has(k) || excluded.has(k)) continue;
      seen.add(k);
      localizedTags.push(localizedTg);
    }
    out.tags = localizedTags;
  }

  out.category = resolveCanonicalCategoryValue(out) || out.category || 'Base Layer';
  return out;
}

/**
 * Convert a loaded API garment document into an editable ItemDetail form snapshot
 * (with ``price_cents`` converted to major currency units for the numeric input).
 */
export function toGarmentFormState(rawItem, user = null, t = null, options = {}) {
  const localizeItem = typeof options?.localizeItem === 'function' ? options.localizeItem : null;
  const item = (typeof t === 'function' && localizeItem ? localizeItem(rawItem, t) : null) || rawItem || {};
  const rawColors = Array.isArray(item.colors) && item.colors.length > 0
    ? item.colors
    : (item.color ? [{ name: item.color, pct: 100 }] : []);
  const normalisedColors = normalizeWeightedTags(rawColors);

  const rawMaterials = Array.isArray(item.fabric_materials) && item.fabric_materials.length > 0
    ? item.fabric_materials
    : (item.material ? [{ name: item.material, pct: 100 }] : []);
  const normalisedMaterials = normalizeWeightedTags(rawMaterials);

  const rawSize = item.size || '';
  const size = rawSize || (user ? deriveSizeFromPreferences(user, item) : '');
  const isHijabItem = _isHijabItem(item);
  const rawTradition = String(item.tradition || '').trim();
  const isHeTradition =
    (typeof t === 'function' && /[\u0590-\u05ea]/.test(t('itemDetail.edit.tradition', { defaultValue: 'Tradition' })))
    || /[\u0590-\u05ea]/.test(`${item.title || ''} ${item.sub_category || ''} ${item.item_type || ''}`);
  const tradition = rawTradition || (isHijabItem ? (isHeTradition ? 'איסלאמית' : 'Islamic') : '');
  const gender = isHijabItem ? 'women' : (item.gender || '');
  const rawSeasons = Array.isArray(item.season) ? item.season : [];
  const isLegacyThreeSeasonHijab =
    isHijabItem
    && rawSeasons.length === 3
    && ['spring', 'summer', 'fall'].every((s) => rawSeasons.includes(s))
    && !rawSeasons.includes('winter')
    && !rawSeasons.includes('all');
  const season = isHijabItem && (rawSeasons.length === 0 || isLegacyThreeSeasonHijab)
    ? ['all']
    : rawSeasons;

  return {
    title: item.title || item.name || '',
    caption: item.caption || '',
    category: resolveCanonicalCategoryValue(item) || 'Base Layer',
    sub_category: item.sub_category || '',
    item_type: item.item_type || '',
    brand: item.brand || '',
    gender,
    dress_code: item.dress_code || '',
    fit: item.fit || '',
    season,
    tradition,
    size,
    color: item.color || '',
    colors: normalisedColors,
    material: item.material || '',
    fabric_materials: normalisedMaterials,
    pattern: item.pattern || '',
    state: item.state || '',
    condition: item.condition || '',
    quality: item.quality || '',
    repair_advice: item.repair_advice || '',
    price_cents: priceCentsToMajorUnits(item.price_cents),
    currency: item.currency || getDefaultCurrency(user),
    marketplace_intent: item.marketplace_intent || 'own',
    formality: item.formality || '',
    cultural_tags: Array.isArray(item.cultural_tags) ? item.cultural_tags : [],
    tags: Array.isArray(item.tags) ? item.tags : [],
    notes: item.notes || '',
    reconstructed_image_url: item.reconstructed_image_url || null,
    reconstruction_metadata: item.reconstruction_metadata || null,
    clean_image_url: item.clean_image_url || null,
    clean_image_status: item.clean_image_status || null,
    preferred_image_view: item.preferred_image_view || null,
    footwear_anatomy: item.footwear_anatomy || null,
    garment_anatomy: item.garment_anatomy || null,
  };
}

function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k])) {
      return false;
    }
  }
  return true;
}

const _OBJECT_EDITABLE_FIELDS = new Set([
  'reconstruction_metadata',
  'footwear_anatomy',
  'garment_anatomy',
]);

/**
 * Compute a dirty-only PATCH payload comparing ``form`` against ``loadedItem``.
 * Deep-compares object/anatomy fields and converts whole-unit ``price_cents``
 * back into wire cents.
 */
export function buildGarmentPatch(loadedItem, form, user = null, t = null, options = {}) {
  const baseline = toGarmentFormState(loadedItem, user, t, options);
  const out = {};
  for (const key of EDITABLE_FIELDS) {
    const a = baseline[key];
    const b = form[key];
    if (Array.isArray(a) || Array.isArray(b)) {
      const aa = Array.isArray(a) ? a : [];
      const bb = Array.isArray(b) ? b : [];
      if (!deepEqual(aa, bb)) {
        out[key] = bb;
      }
      continue;
    }
    if (key === 'price_cents') {
      const aUnits = a === '' || a == null ? null : Math.round(Number(a));
      const bUnits = b === '' || b == null ? null : Math.round(Number(b));
      if (bUnits !== aUnits) {
        out[key] = majorUnitsToPriceCents(bUnits);
      }
      continue;
    }
    if (_OBJECT_EDITABLE_FIELDS.has(key)) {
      const oa = a || null;
      const ob = b || null;
      if (!deepEqual(oa, ob)) {
        out[key] = ob;
      }
      continue;
    }
    if ((a || '') !== (b || '')) {
      out[key] = b === '' ? null : b;
    }
  }
  if (Object.prototype.hasOwnProperty.call(out, 'title')) {
    out.name = out.title;
  }
  return out;
}

/**
 * Merge ItemDetail form values onto a closetStore item for optimistic UI updates,
 * converting ``form.price_cents`` major units back into wire cents.
 */
export function applyFormToOptimisticItem(hostItem, form, extraFields = {}) {
  return {
    ...hostItem,
    ...form,
    price_cents: majorUnitsToPriceCents(form?.price_cents) ?? 0,
    ...extraFields,
  };
}

export function buildGarmentCreatePayload(card, optionsOrInSuitcase = false, legacyLanguage = null) {
  const opts = typeof optionsOrInSuitcase === 'object' && optionsOrInSuitcase !== null
    ? optionsOrInSuitcase
    : { inSuitcase: Boolean(optionsOrInSuitcase), language: legacyLanguage };
  const inSuitcase = Boolean(opts.inSuitcase);
  const language = opts.language || null;
  const user = opts.user || null;

  const f = card?.fields || {};
  const asBase64 = card?.cropBase64 || card?.base64;
  const body = {
    source:
      f.marketplace_intent && f.marketplace_intent !== 'own'
        ? 'Shared'
        : 'Private',
    name: f.name || undefined,
    title: f.name || f.title || 'Unnamed garment',
    caption: f.caption || undefined,
    category: f.category || 'Base Layer',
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
      f.price_cents === '' || f.price_cents == null ? 0 : Number(f.price_cents),
    currency: f.currency || getDefaultCurrency(user),
    marketplace_intent: f.marketplace_intent || 'own',
    tags: f.tags || [],
    image_base64: asBase64 || undefined,
    crop_base64: card?.cropBase64 || undefined,
    image_mime: asBase64
      ? card?.cropMime || card?.mime || card?.file?.type || 'image/jpeg'
      : undefined,
    reconstructed_image_b64:
      card?.useReconstructed && card?.reconstructedB64
        ? card.reconstructedB64
        : undefined,
    reconstruction_metadata:
      card?.useReconstructed && card?.reconstructionMeta
        ? card.reconstructionMeta
        : undefined,
    dpp_data: card?.dppData || undefined,
    source_sha256: card?.sourceSha256 || undefined,
    source_phash: card?.sourcePhash || undefined,
    source_color_sig: card?.sourceColorSig || undefined,
    source_filename: card?.sourceFilename || undefined,
    source_size_bytes:
      typeof card?.sourceSizeBytes === 'number'
        ? card.sourceSizeBytes
        : undefined,
    is_duplicate: (card?.isDuplicate || card?.duplicateConfirmed) ? true : undefined,
    in_suitcase: inSuitcase ? true : undefined,
    from_one_pass: card?.fromOnePass ? true : undefined,
    defer_matte: card?.deferMatte ? true : undefined,
    needs_reconstruction: card?.needsReconstruction ? true : undefined,
    reconstruction_reasons:
      card?.reconstructionReasons && card.reconstructionReasons.length
        ? card.reconstructionReasons
        : undefined,
    image_quality_status:
      f.image_quality_status || card?.imageQualityStatus || undefined,
    image_quality_reason:
      f.image_quality_reason || card?.imageQualityReason || undefined,
    reconstruction_prompt:
      f.reconstruction_prompt || card?.reconstructionPrompt || undefined,
    footwear_anatomy:
      f.footwear_anatomy || card?.footwearAnatomy || undefined,
    garment_anatomy:
      f.garment_anatomy || card?.garmentAnatomy || undefined,
    language: language || undefined,
  };
  return Object.fromEntries(
    Object.entries(body).filter(([, v]) => v !== undefined),
  );
}
