/**
 * apps/mobile/src/lib/taxonomy.ts
 *
 * Taxonomy label helpers and canonical option constants for DressApp Mobile.
 */

import type { TFunction } from 'i18next';

export const CATEGORY_OPTIONS = [
  'Base Layer',
  'Mid Layer',
  'Outer Layer / Shell',
  'Bottom',
  'Full Body',
  'Footwear',
  'Accessories',
  'Underwear',
] as const;

export const SUBCATEGORY_OPTIONS: Record<string, string[]> = {
  'Base Layer': ['T-Shirt', 'Shirt', 'Blouse', 'Polo', 'Tank Top', 'Crop Top', 'Kurta', 'Guayabera'],
  'Mid Layer': ['Sweater', 'Hoodie', 'Cardigan', 'Vest', 'Knitwear'],
  'Outer Layer / Shell': ['Jacket', 'Coat', 'Blazer', 'Trench', 'Parka', 'Windbreaker', 'Puffer', 'Bomber'],
  Top: ['T-Shirt', 'Shirt', 'Blouse', 'Sweater', 'Hoodie', 'Polo', 'Tank Top', 'Crop Top', 'Vest', 'Knitwear', 'Kurta', 'Guayabera'],
  Bottom: ['Jeans', 'Trousers', 'Pants', 'Shorts', 'Skirt', 'Leggings', 'Sweatpants', 'Cargo Pants', 'Dhoti', 'Salwar'],
  'Full Body': ['Dress', 'Jumpsuit', 'Romper', 'Suit', 'Overall', 'Abaya', 'Kaftan', 'Galabiya', 'Thobe', 'Sherwani', 'Sari', 'Lehenga', 'Hanbok', 'Kimono', 'Dirndl'],
  Outerwear: ['Jacket', 'Coat', 'Blazer', 'Trench', 'Cardigan', 'Parka', 'Windbreaker', 'Puffer', 'Bomber'],
  Footwear: ['Sneakers', 'Boots', 'Loafers', 'Sandals', 'Heels', 'Flats', 'Oxfords', 'Slippers', 'Espadrilles'],
  Accessories: ['Bag', 'Belt', 'Hat', 'Scarf', 'Sunglasses', 'Jewelry', 'Watch', 'Tie', 'Gloves', 'Wallet', 'Kippah', 'Keffiyeh', 'Turban', 'Hijab', 'Mitpachat', 'Shtreimel', 'Tarboush'],
};

export const COLOR_OPTIONS = [
  { name: 'Black', hex: '#111827' },
  { name: 'White', hex: '#F9FAFB' },
  { name: 'Grey', hex: '#6B7280' },
  { name: 'Navy', hex: '#1E3A8A' },
  { name: 'Blue', hex: '#3B82F6' },
  { name: 'Beige', hex: '#D4B996' },
  { name: 'Brown', hex: '#78350F' },
  { name: 'Cream', hex: '#FEF3C7' },
  { name: 'Red', hex: '#EF4444' },
  { name: 'Green', hex: '#10B981' },
  { name: 'Olive', hex: '#556B2F' },
  { name: 'Burgundy', hex: '#800020' },
  { name: 'Pink', hex: '#EC4899' },
  { name: 'Purple', hex: '#8B5CF6' },
  { name: 'Yellow', hex: '#F59E0B' },
  { name: 'Orange', hex: '#F97316' },
  { name: 'Gold', hex: '#D97706' },
  { name: 'Silver', hex: '#9CA3AF' },
];

export const SEASON_OPTIONS = ['spring', 'summer', 'fall', 'winter', 'all'] as const;

export const FORMALITY_OPTIONS = ['casual', 'smart-casual', 'business', 'formal'] as const;

export const GENDER_OPTIONS = ['men', 'women', 'unisex', 'kids'] as const;

export const DRESS_CODE_OPTIONS = [
  'casual',
  'smart-casual',
  'business',
  'formal',
  'athletic',
  'traditional',
] as const;

export const CONDITION_OPTIONS = ['bad', 'fair', 'good', 'excellent'] as const;

export const QUALITY_OPTIONS = ['budget', 'mid', 'premium', 'luxury'] as const;

export const INTENT_OPTIONS = ['own', 'for_sale', 'donate', 'swap', 'rent'] as const;

export const PATTERN_OPTIONS = [
  'solid',
  'printed',
  'embroidered',
  'striped',
  'plaid',
  'floral',
  'polka_dot',
  'geometric',
  'animal_print',
  'graphic',
  'tie_dye',
  'abstract',
  'camouflage',
] as const;

const slug = (value?: string) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');

const fallback = (t: TFunction, key: string, raw?: string) => {
  try {
    const out = t(key, { defaultValue: raw ?? '' });
    if (!out || typeof out !== 'string' || out === key || out.includes('returned an object instead of string')) {
      return raw ?? '';
    }
    return out;
  } catch {
    return raw ?? '';
  }
};

const _MOBILE_CATEGORY_ALIASES: Record<string, string> = {
  'base layer': 'base_layer',
  'base_layer': 'base_layer',
  'base-layer': 'base_layer',
  'שכבת בסיס': 'base_layer',
  'שכבת_בסיס': 'base_layer',
  'طبقة أساسية': 'base_layer',
  'mid layer': 'mid_layer',
  'mid_layer': 'mid_layer',
  'mid-layer': 'mid_layer',
  'midlayer': 'mid_layer',
  'שכבת ביניים': 'mid_layer',
  'שכבת_ביניים': 'mid_layer',
  'طبقة متوسطة': 'mid_layer',
  'outer layer / shell': 'outer_layer',
  'outer_layer_/_shell': 'outer_layer',
  'outer_layer_shell': 'outer_layer',
  'outer layer': 'outer_layer',
  'outer_layer': 'outer_layer',
  'shell': 'outer_layer',
  'shell_layer': 'outer_layer',
  'outer_shell': 'outer_layer',
  'שכבה חיצונית / מעטפת': 'outer_layer',
  'שכבה_חיצונית_/_מעטפת': 'outer_layer',
  'שכבה חיצונית': 'outer_layer',
  'מעטפת': 'outer_layer',
  'طبقة خارجية / واقية': 'outer_layer',
  'full body': 'full_body',
  'full_body': 'full_body',
};

const _RE_MOBILE_MID = /(?:overshirts?|shackets?|shirt\s*jackets?|surchemise|sobrecamisa|hemdjacke|שאקט|חולצה\s*עליונית|sweaters?|knitwear|pullovers?|jumpers?|cardigans?|hoodies?|sweatshirts?|fleece|vests?|waistcoats?|gilets?|סוודר|סריג|קרדיגן|קפוצ|סווטשירט|פליז|ווסט|וסט|אפודה|كنزة|سويتر|هودي|سويت\s*شيرت|كارديجان|صديري|su[eé]ter|sudadera|chaleco|felpa|maglione|moletom|свитер|худи|толстовка|кардиган|жилет|毛衣|卫衣|开衫|马甲|セーター|パーカー|カーディガン|ベスト|स्वेटर|हुडी|स्वेटशर्ट|कार्डिगन|니트|스웨터|후드|가디건)/i;
const _RE_MOBILE_TURTLENECK_BASE = /(?:turtlenecks?|turtle\s*necks?|mock\s*necks?|roll\s*necks?|גולף|חולצת\s*גולף|водолазка|高领|タートルネック)/i;
const _RE_MOBILE_KNIT_EXCL = /chunky|cable|oversized|cardigan|hoodie|sweatshirt|sweater|pullover|סוודר|אוברסייז|קפוצ|קרדיגן/i;
const _RE_MOBILE_SHELL = /(?:coats?|overcoats?|trench|raincoats?|rain\s*jackets?|windbreakers?|windcoats?|anoraks?|parkas?|peacoats?|jackets?|blazers?|bombers?|field\s*jackets?|utility\s*coats?|chore\s*coats?|suede\s*jackets?|ponchos?|capes?|sherwanis?|achkans?|מעיל|ז'?קט|ג'?קט|בלייזר|שכמיי?ה|פונצ|שרוואני|معطف|جاكيت|سترة|بليزر|mantel|jacke|abrigo|chaqueta|manteau|veste|cappotto|giacca|casaco|jaqueta|пальто|куртка|плащ|ветровка|пиджак|大衣|外套|夹克|风衣|雨衣|コート|ジャケット|코트|재킷|블레이저)/i;

export const canonicalMobileCategoryKey = (code?: string): string => {
  if (!code) return '';
  const raw = String(code).trim().toLowerCase();
  const s = raw.replace(/\s+/g, '_');
  return _MOBILE_CATEGORY_ALIASES[raw] || _MOBILE_CATEGORY_ALIASES[s] || s;
};

export const isMobileMidLayerGarment = (item?: any): boolean => {
  if (!item || typeof item !== 'object') return false;
  const cat = canonicalMobileCategoryKey(item.category);
  if (cat === 'mid_layer') return true;
  if (['bottom', 'footwear', 'shoes', 'accessories', 'accessory', 'full_body', 'dress', 'underwear', 'headwear'].includes(cat)) {
    return false;
  }
  const blob = [item.sub_category, item.subcategory, item.item_type, item.title, item.name].filter(Boolean).join(' ');
  if (!blob || /sweatpants?|joggers?|טרנינג|מכנס/i.test(blob)) return false;
  if (_RE_MOBILE_TURTLENECK_BASE.test(blob) && !_RE_MOBILE_KNIT_EXCL.test(blob) && (cat === 'base_layer' || cat === 'top' || !cat)) {
    return false;
  }
  if (_RE_MOBILE_SHELL.test(blob) && !/fleece|vest|waistcoat|gilet|cardigan|hoodie|sweatshirt|sweater|overshirt|shacket|סוודר|קפוצ|סווטשירט|קרדיגן|ווסט|וסט|אפודה|שאקט/i.test(blob)) {
    return false;
  }
  return _RE_MOBILE_MID.test(blob);
};

export const resolveEffectiveCategoryKey = (item?: any): string => {
  if (!item) return '';
  if (typeof item === 'string') return canonicalMobileCategoryKey(item);
  const cat = canonicalMobileCategoryKey(item.category);
  if (cat === 'base_layer' || cat === 'mid_layer' || cat === 'outer_layer') return cat;
  if (cat === 'top' || cat === 'tops' || cat === 'outerwear' || !cat) {
    if (isMobileMidLayerGarment(item)) return 'mid_layer';
    const blob = [item.sub_category, item.subcategory, item.item_type, item.title, item.name].filter(Boolean).join(' ');
    if (cat === 'outerwear' || _RE_MOBILE_SHELL.test(blob)) return 'outer_layer';
    if (cat === 'top' || cat === 'tops') return 'base_layer';
  }
  return cat;
};

export const resolveCanonicalCategoryValue = (item?: any): string => {
  const k = resolveEffectiveCategoryKey(item);
  const map: Record<string, string> = {
    base_layer: 'Base Layer',
    mid_layer: 'Mid Layer',
    outer_layer: 'Outer Layer / Shell',
    top: 'Base Layer',
    outerwear: 'Outer Layer / Shell',
    bottom: 'Bottom',
    full_body: 'Full Body',
    dress: 'Full Body',
    footwear: 'Footwear',
    shoes: 'Footwear',
    accessories: 'Accessories',
    accessory: 'Accessories',
    underwear: 'Underwear',
  };
  return map[k] || (typeof item === 'object' ? item?.category : item) || 'Base Layer';
};

export const labelForCategory = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  if (code === 'all' || code === '__all__') return fallback(t, 'taxonomy.categories.all', 'All');
  const k = canonicalMobileCategoryKey(code);
  return fallback(t, `taxonomy.categories.${k}`, code);
};

export const labelForItemCategory = (item?: any, t?: TFunction): string => {
  if (!item) return '';
  const eff = resolveEffectiveCategoryKey(item);
  return labelForCategory(eff || item.category, t);
};

export const labelForSubCategory = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  const s = slug(code);
  const fromSub = fallback(t, `taxonomy.subcategories.${s}`, '');
  if (fromSub && fromSub !== s) return fromSub;
  const fromSingular = fallback(t, `taxonomy.sub_category.${s}`, '');
  if (fromSingular && fromSingular !== s) return fromSingular;
  const fromItemType = fallback(t, `taxonomy.item_type.${s}`, '');
  if (fromItemType && fromItemType !== s) return fromItemType;
  return code;
};

export const labelForSeason = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  const s = slug(code);
  const capitalized = code.charAt(0).toUpperCase() + code.slice(1);
  return fallback(t, `taxonomy.season.${s}`, capitalized);
};

export const labelForFormality = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  const s = slug(code);
  const capitalized = code.replace(/[-_]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
  return fallback(t, `taxonomy.dress_code.${s}`, fallback(t, `taxonomy.formality.${s}`, capitalized));
};

export const labelForDressCode = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  const s = slug(code);
  const capitalized = code.replace(/[-_]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
  return fallback(t, `taxonomy.dress_code.${s}`, capitalized);
};

export const labelForCondition = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  const s = slug(code);
  const capitalized = code.replace(/[-_]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
  return fallback(t, `taxonomy.condition.${s}`, capitalized);
};

export const labelForQuality = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  const s = slug(code);
  const capitalized = code.replace(/[-_]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
  return fallback(t, `taxonomy.quality.${s}`, capitalized);
};

export const labelForIntent = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  let normalized = code.toLowerCase().trim();
  if (normalized === 'keep') normalized = 'own';
  if (normalized === 'sell') normalized = 'for_sale';
  const map: Record<string, string> = {
    own: 'Keep',
    for_sale: 'For sale',
    donate: 'Donate',
    swap: 'Swap',
    rent: 'Rent',
  };
  return fallback(t, `addItem.intent_${normalized}`, fallback(t, `taxonomy.intent.${normalized}`, map[normalized] || code));
};

const MOBILE_CANONICAL_COLORS: Record<string, string> = {
  // English & aliases
  light_gray: 'light_grey',
  gray: 'grey',
  dark_gray: 'charcoal',
  dark_grey: 'charcoal',
  charcoal_grey: 'charcoal',
  charcoal_gray: 'charcoal',
  navy_blue: 'navy',
  dark_blue: 'navy',
  offwhite: 'off_white',
  champagne: 'champagne_gold',
  terracotta: 'terracotta_brown',
  sage: 'sage_green',
  olive_green: 'olive',
  sky: 'sky_blue',
  cobalt_blue: 'cobalt',
  crimson_red: 'crimson',
  royal_blue: 'blue',
  bordeaux: 'burgundy',
  oxblood: 'burgundy',
  wine: 'burgundy',
  maroon: 'burgundy',
  // Hebrew
  לבן: 'white',
  שחור: 'black',
  אפור: 'grey',
  אפור_בהיר: 'light_grey',
  אפור_כהה: 'charcoal',
  אפור_פחם: 'charcoal',
  אפור_עכבר: 'charcoal',
  אפור_חום: 'taupe',
  בורדו: 'burgundy',
  חום: 'brown',
  חום_שוקולד: 'chocolate',
  חום_ערמוני: 'burgundy',
  כחול: 'blue',
  תכלת: 'light_blue',
  כחול_בהיר: 'light_blue',
  כחול_שמיים: 'sky_blue',
  שמיים: 'sky_blue',
  ציאן: 'cyan',
  טורקיז: 'turquoise',
  כחול_ירקרק: 'teal',
  כחול_כהה: 'navy',
  כחול_נייבי: 'navy',
  כחול_קובלט: 'cobalt',
  'ג׳ינס': 'denim',
  "ג'ינס": 'denim',
  גינס: 'denim',
  אינדיגו: 'indigo',
  ירוק: 'green',
  מרווה: 'sage_green',
  ירוק_מרווה: 'sage_green',
  ירוק_יער: 'forest_green',
  ירוק_כהה: 'forest_green',
  אזמרגד: 'emerald',
  מנטה: 'mint',
  ירוק_מנטה: 'mint',
  ירוק_זית: 'olive',
  זית: 'olive',
  ליים: 'lime',
  צהוב: 'yellow',
  חרדל: 'mustard',
  ענבר: 'amber',
  כתום: 'orange',
  חלודה: 'rust',
  אפרסק: 'peach',
  ורוד: 'pink',
  ורוד_פוקסיה: 'hot_pink',
  סומק: 'blush',
  ורוד_עתיק: 'dusty_rose',
  סלמון: 'salmon',
  סגול: 'purple',
  לילך: 'purple',
  לבנדר: 'lavender',
  שזיף: 'purple',
  אדום: 'red',
  שני: 'scarlet',
  ארגמן: 'crimson',
  בז: 'beige',
  "בז'": 'beige',
  'בז׳': 'beige',
  ניוד: 'beige',
  שנהב: 'ivory',
  לבן_שבור: 'off_white',
  קרם: 'cream',
  שמנת: 'cream',
  קאמל: 'camel',
  שזוף: 'tan',
  חאקי: 'khaki',
  חול: 'sand',
  זהב: 'gold',
  כסף: 'silver',
  // Arabic
  أحمر: 'red',
  احمر: 'red',
  أزرق: 'blue',
  ازرق: 'blue',
  أسود: 'black',
  اسود: 'black',
  أبيض: 'white',
  ابيض: 'white',
  رمادي: 'grey',
  أخضر: 'green',
  اخضر: 'green',
  بني: 'brown',
  بيج: 'beige',
  كحلي: 'navy',
  عنابي: 'burgundy',
  أصفر: 'yellow',
  برتقالي: 'orange',
  وردي: 'pink',
  بنفسجي: 'purple',
  // European common
  rouge: 'red',
  rojo: 'red',
  rot: 'red',
  rosso: 'red',
  vermelho: 'red',
  бордовый: 'burgundy',
  бордо: 'burgundy',
  красный: 'red',
  синий: 'blue',
  голубой: 'light_blue',
  темно_синий: 'navy',
  белый: 'white',
  черный: 'black',
  чёрный: 'black',
  серый: 'grey',
  коричневый: 'brown',
  бежевый: 'beige',
  зеленый: 'green',
};

export const canonicalColorKey = (code?: string): string => {
  if (!code) return '';
  const s = slug(code).replace(/['’׳"]/g, '');
  const rawSlug = slug(code);
  return (
    MOBILE_CANONICAL_COLORS[rawSlug] ||
    MOBILE_CANONICAL_COLORS[s] ||
    rawSlug
  );
};

export const labelForColor = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  let colorSlug = canonicalColorKey(code);
  if (colorSlug === 'navy_blue' || colorSlug === 'dark_blue') colorSlug = 'navy';
  else if (colorSlug === 'light_blue' || colorSlug === 'sky_blue') colorSlug = 'blue';
  else if (colorSlug === 'off_white') colorSlug = 'cream';
  const keyPlural = `taxonomy.colors.${colorSlug}`;
  const keySingular = `taxonomy.color.${colorSlug}`;
  const fromPlural = fallback(t, keyPlural, '');
  if (fromPlural && fromPlural !== colorSlug) return fromPlural;
  const fromSingular = fallback(t, keySingular, '');
  if (fromSingular && fromSingular !== colorSlug) return fromSingular;
  return code;
};

export const labelForGender = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  return fallback(t, `taxonomy.gender.${code}`, code);
};

export const labelForState = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  return fallback(t, `taxonomy.state.${code}`, code);
};

export const labelForSource = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  if (code === 'all') return fallback(t, 'taxonomy.source.all', 'All sources');
  return fallback(t, `taxonomy.source.${code}`, code);
};

export const labelForRole = (code?: string, t?: TFunction, item?: any): string => {
  if (!code) return '';
  if (!t) return code;
  const k = canonicalMobileCategoryKey(code);
  const aliasMap: Record<string, string> = {
    top: 'base_layer',
    tops: 'base_layer',
    shirt: 'base_layer',
    outerwear: 'outer_layer',
    coat: 'outer_layer',
    jacket: 'outer_layer',
    footwear: 'shoes',
    shoe: 'shoes',
    accessories: 'accessory',
    full_body: 'dress',
    one_piece: 'dress',
  };
  let finalRole = aliasMap[k] || k;
  if (item && typeof item === 'object' && (finalRole === 'base_layer' || finalRole === 'outer_layer')) {
    if (isMobileMidLayerGarment(item)) finalRole = 'mid_layer';
  }
  return fallback(t, `taxonomy.role.${finalRole}`, fallback(t, `taxonomy.categories.${finalRole}`, code));
};

export const labelForItemType = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  return fallback(t, `taxonomy.subcategories.${slug(code)}`, code);
};

export const labelForPattern = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  let s = slug(code);
  if (s === 'embroidery') s = 'embroidered';
  const capitalized = code.replace(/[-_]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
  return fallback(t, `taxonomy.pattern.${s}`, capitalized);
};

export const labelForProfession = (code?: string, t?: TFunction): string => {
  if (!code) return '';
  if (!t) return code;
  if (code === 'all' || code === '__all__') return fallback(t, 'closet.filterAll', 'All');
  const s = slug(code);
  const canonicalMap: Record<string, string> = {
    fashion_designer: 'designer',
    personal_stylist: 'stylist',
    fashion_stylist: 'stylist',
    stylist: 'stylist',
    tailor: 'tailor',
    seamstress: 'tailor',
    'tailor_/_seamstress': 'tailor',
    barber: 'barber',
    hair_stylist: 'hair_stylist',
    ai_for_fashion: 'ai_fashion',
    ai_fashion: 'ai_fashion',
    personal_shopper: 'shopper',
    shopper: 'shopper',
    wardrobe_consultant: 'consultant',
    consultant: 'consultant',
    color_analyst: 'color',
    color: 'color',
  };
  const mappedSlug = canonicalMap[s] || s;
  return fallback(
    t,
    `experts.professions.${mappedSlug}`,
    fallback(t, `experts.professions.${s}`, fallback(t, `taxonomy.professions.${s}`, code))
  );
};

export const canonicalSubCategoryKey = (raw?: string): string => {
  if (!raw) return '';
  const normalized = String(raw)
    .trim()
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[\s\/\-]+/g, '_')
    .replace(/[^\p{L}\p{M}\p{N}_]/gu, '');

  // Cultural Traditional Attire & Headwear
  if (normalized.includes('galabiya') || normalized.includes('djellaba') || normalized.includes('jalabiya') || normalized.includes('גלבייה') || normalized.includes('גלאביה') || normalized.includes('جلابية') || normalized.includes('جلابة') || normalized.includes('галабея') || normalized.includes('galabija')) return 'galabiya';
  if (normalized.includes('kaftan') || normalized.includes('caftan') || normalized.includes('כפתן') || normalized.includes('قفطان') || normalized.includes('кафтан') || normalized.includes('caftano') || normalized.includes('cafta')) return 'kaftan';
  if (normalized.includes('thobe') || normalized.includes('thoub') || normalized.includes('kandura') || normalized.includes('dishdasha') || normalized.includes('תוב') || normalized.includes('קנדורה') || normalized.includes('דישדשה') || normalized.includes('ثوب') || normalized.includes('كندورة') || normalized.includes('دشداشة') || normalized.includes('тоб') || normalized.includes('кандура')) return 'thobe';
  if (normalized.includes('abaya') || normalized.includes('עבאיה') || normalized.includes('عباية') || normalized.includes('عباءة') || normalized.includes('абайя') || normalized.includes('abaia')) return 'abaya';
  if (normalized.includes('kurta') || normalized.includes('kurti') || normalized.includes('קורטה') || normalized.includes('كورتة') || normalized.includes('كورتا') || normalized.includes('курта') || normalized.includes('कुर्ता')) return 'kurta';
  if (normalized.includes('sherwani') || normalized.includes('שרוואני') || normalized.includes('שירואני') || normalized.includes('شيرواني') || normalized.includes('шервани') || normalized.includes('शेरवानी') || normalized.includes('scherwani')) return 'sherwani';
  if (normalized.includes('sari') || normalized.includes('saree') || normalized.includes('סארי') || normalized.includes('ساري') || normalized.includes('сари') || normalized.includes('साड़ी')) return 'sari';
  if (normalized.includes('lehenga') || normalized.includes('lengha') || normalized.includes('chaniya_choli') || normalized.includes('להנגה') || normalized.includes('ליהנגה') || normalized.includes('لينجا') || normalized.includes('लेहंगा') || normalized.includes('лехенга')) return 'lehenga';
  if (normalized.includes('hanbok') || normalized.includes('chima_jeogori') || normalized.includes('הנבוק') || normalized.includes('هانبوك') || normalized.includes('ханбок') || normalized.includes('한복')) return 'hanbok';
  if (normalized.includes('kimono') || normalized.includes('yukata') || normalized.includes('קימונו') || normalized.includes('יוקאטה') || normalized.includes('كيمونو') || normalized.includes('кимоно') || normalized.includes('着物') || normalized.includes('和服') || normalized.includes('浴衣')) return 'kimono';
  if (normalized.includes('dirndl') || normalized.includes('trachtenkleid') || normalized.includes('דירנדל') || normalized.includes('ديرندل') || normalized.includes('дирндль')) return 'dirndl';
  if (normalized.includes('guayabera') || normalized.includes('chacabana') || normalized.includes('גוואיאברה') || normalized.includes('גואיברה') || normalized.includes('غوايابيرا') || normalized.includes('гуаябера')) return 'guayabera';
  if (normalized.includes('dhoti') || normalized.includes('דהוטי') || normalized.includes('دهوتي') || normalized.includes('дхоти') || normalized.includes('धोती')) return 'dhoti';
  if (normalized.includes('salwar') || normalized.includes('shalwar') || normalized.includes('sharwal') || normalized.includes('sirwal') || normalized.includes('שרוואל') || normalized.includes('שרואל') || normalized.includes('סלוואר') || normalized.includes('سروال') || normalized.includes('شروال') || normalized.includes('шальвары') || normalized.includes('सलवार')) return 'salwar';

  // Traditional Headwear & Accessories
  if (normalized.includes('kippah') || normalized.includes('yarmulke') || normalized.includes('yarmulka') || normalized.includes('kipa') || normalized.includes('כיפה') || normalized.includes('ירמולקה') || normalized.includes('كيباه') || normalized.includes('кипа') || normalized.includes('किप्पा')) return 'kippah';
  if (normalized.includes('keffiyeh') || normalized.includes('shemagh') || normalized.includes('ghutra') || normalized.includes('kufiyya') || normalized.includes('כאפייה') || normalized.includes('כפייה') || normalized.includes('שמאג') || normalized.includes('كوفية') || normalized.includes('شماغ') || normalized.includes('غترة') || normalized.includes('куфия') || normalized.includes('шемаг') || normalized.includes('केफ़ियेह')) return 'keffiyeh';
  if (normalized.includes('turban') || normalized.includes('dastar') || normalized.includes('pagri') || normalized.includes('pagdi') || normalized.includes('טורבן') || normalized.includes('דסטאר') || normalized.includes('טרבן') || normalized.includes('توربان') || normalized.includes('عمامة') || normalized.includes('тюрбан') || normalized.includes('दस्तार') || normalized.includes('पगड़ी')) return 'turban';
  if (normalized.includes('hijab') || normalized.includes('sheila') || normalized.includes('shayla') || normalized.includes('khimar') || normalized.includes('חיגאב') || normalized.includes('חיג\'אב') || normalized.includes('שיילה') || normalized.includes('חג\'אב') || normalized.includes('حجاب') || normalized.includes('شيلة') || normalized.includes('خمار') || normalized.includes('хиджаб') || normalized.includes('हिजाब')) return 'hijab';
  if (normalized.includes('mitpachat') || normalized.includes('tichel') || normalized.includes('מטפחת') || normalized.includes('טיכל') || normalized.includes('митпахат') || normalized.includes('тихель') || normalized.includes('मितपचत')) return 'mitpachat';
  if (normalized.includes('shtreimel') || normalized.includes('spodik') || normalized.includes('שטריימל') || normalized.includes('ספודיק') || normalized.includes('شتريمل') || normalized.includes('штраймл') || normalized.includes('штраймел') || normalized.includes('श्ट्रीमेल')) return 'shtreimel';
  if (normalized.includes('tarboush') || normalized.includes('tarbush') || normalized.includes('fez') || normalized.includes('תרבוש') || normalized.includes('פז') || normalized.includes('طربوش') || normalized.includes('فاس') || normalized.includes('феска') || normalized.includes('тарбуш') || normalized.includes('तरबश')) return 'tarboush';
  if (normalized.includes('rumal') || normalized.includes('רומאל') || normalized.includes('رومאל') || normalized.includes('румал') || normalized.includes('रुमाल')) return 'rumal';

  if (
    normalized.includes('basket_bag') ||
    normalized.includes('wicker_bag') ||
    normalized.includes('straw_bag') ||
    normalized.includes('סל_קש') ||
    normalized.includes('תיק_סל') ||
    normalized.includes('سلة_قش') ||
    normalized.includes('سله_قش') ||
    normalized.includes('حقيبة_سلة') ||
    normalized.includes('حقيبة_قش') ||
    normalized.includes('korbtasche') ||
    normalized.includes('capazo') ||
    normalized.includes('cesta') ||
    normalized.includes('sac_panier') ||
    normalized.includes('panier') ||
    normalized.includes('かごバッグ') ||
    normalized.includes('カゴバッグ') ||
    normalized.includes('草编包') ||
    normalized.includes('菜篮子') ||
    normalized.includes('बास्केट_बैग') ||
    normalized.includes('borsa_a_cesto') ||
    normalized.includes('mandtas') ||
    normalized.includes('korftas') ||
    normalized.includes('bolsa_de_palha') ||
    normalized.includes('сумка_корзина') ||
    normalized.includes('плетеная_сумка')
  ) return 'basket_bags';

  if (normalized.includes('sports_bra') || normalized.includes('חזיי_ספורט') || normalized.includes('спортивн_топ') || normalized.includes('спортивн_бра')) return 'sports_bras';
  if (normalized.includes('tracksuit') || normalized.includes('חליפת_ספורט') || normalized.includes('חליפות_ספורט') || normalized.includes('спортивн_костюм')) return 'tracksuits';
  if (normalized.includes('active_jacket') || normalized.includes('זקט_ספורט') || normalized.includes('спортивн_курт')) return 'active_jackets';
  if (normalized.includes('performance_top') || normalized.includes('חולצת_ספורט') || normalized.includes('חולצות_ספורט') || normalized.includes('спортивн_футбол')) return 'performance_tops';
  if (normalized.includes('running_short') || normalized.includes('מכנסי_ריצה') || normalized.includes('бегов_шорт')) return 'running_shorts';
  if (normalized.includes('compression_gear') || normalized.includes('ביגוד_לחץ') || normalized.includes('компрессион')) return 'compression_gear';
  if (normalized.includes('athleisure_dress') || normalized.includes('שמלת_ספורט') || normalized.includes('שמלות_ספורט') || normalized.includes('спортивн_плать')) return 'athleisure_dresses';

  if (normalized.includes('one_piece_swimsuit') || normalized.includes('בגד_ים_שלם') || normalized.includes('בגדי_ים_שלמים') || normalized.includes('слитн_купальник')) return 'one_piece_swimsuits';
  if (normalized.includes('bikini') || normalized.includes('ביקיני') || normalized.includes('бикини') || normalized.includes('раздельн_купальник')) return 'bikinis';
  if (normalized.includes('swim_trunk') || normalized.includes('מכנסי_ים') || normalized.includes('плавк') || normalized.includes('купальн_шорт')) return 'swim_trunks';
  if (normalized.includes('cover_up') || normalized.includes('עליונית_חוף') || normalized.includes('пляжн_накид')) return 'cover_ups';
  if (normalized.includes('rash_guard') || normalized.includes('חולצת_גלישה') || normalized.includes('рашгард')) return 'rash_guards';
  if (normalized.includes('wetsuit') || normalized.includes('חליפת_צלילה') || normalized.includes('гидрокостюм')) return 'wetsuits';
  if (normalized.includes('resort_romper') || normalized.includes('אוברול_נופש') || normalized.includes('курортн_ромпер')) return 'resort_rompers';

  if (normalized.includes('necklace') || normalized.includes('שרשרת') || normalized.includes('שרשראות') || normalized.includes('колье') || normalized.includes('цепочк') || normalized.includes('ожерель')) return 'necklaces';
  if (normalized.includes('earring') || normalized.includes('עגיל') || normalized.includes('серьг') || normalized.includes('сережк')) return 'earrings';
  if (normalized.includes('bracelet') || normalized.includes('bangle') || normalized.includes('צמיד') || normalized.includes('браслет')) return 'bracelets_and_bangles';
  if ((/(^|_)rings?(_|$)/.test(normalized) || normalized.includes('טבעת') || normalized.includes('טבעות') || normalized.includes('кольц') || normalized.includes('кольца')) && !normalized.includes('spring') && !normalized.includes('string') && !normalized.includes('earring')) return 'rings';
  if (normalized.includes('brooch') || /(^|_)pins?(_|$)/.test(normalized) || normalized.includes('סיכת_עיטור') || normalized.includes('סיכות_עיטור') || normalized.includes('סיכה') || normalized.includes('סיכות') || normalized.includes('брошь') || normalized.includes('броши') || normalized.includes('значок')) return 'brooches_and_pins';
  if (normalized.includes('watch') || normalized.includes('שעון') || normalized.includes('שעונים') || normalized.includes('часы') || normalized.includes('наручн_час')) return 'watches';
  if (normalized.includes('body_jewelry') || normalized.includes('תכשיט_גוף') || normalized.includes('украшен_для_тел')) return 'body_jewelry';

  if (
    normalized.includes('bag') ||
    normalized.includes('handbag') ||
    normalized.includes('backpack') ||
    normalized.includes('clutch') ||
    normalized.includes('תיק') ||
    normalized.includes('תרמיל') ||
    normalized.includes('сумк') ||
    normalized.includes('рюкзак') ||
    normalized.includes('حقيب') ||
    normalized.includes('شنط') ||
    normalized.includes('tasche') ||
    normalized.includes('bolso') ||
    normalized.includes('bolsa') ||
    normalized.includes('borsa') ||
    normalized.includes('sac') ||
    normalized.includes('बैग') ||
    normalized.includes('थैला') ||
    normalized.includes('バッグ') ||
    normalized.includes('包')
  ) return 'bags';
  if (normalized.includes('small_good') || normalized.includes('ארנקים') || normalized.includes('бумажник') || normalized.includes('кошелек')) return 'small_goods';
  if (normalized.includes('headwear') || normalized.includes('hat') || normalized.includes('cap') || normalized.includes('beanie') || normalized.includes('כובע') || normalized.includes('כובעים') || normalized.includes('головн_убор') || normalized.includes('шапк') || normalized.includes('шляп')) return 'headwear';
  if (normalized.includes('belt') || normalized.includes('חגורה') || normalized.includes('חגורות') || normalized.includes('ремень') || normalized.includes('ремни') || normalized.includes('пояс')) return 'belts';
  if (normalized.includes('glove') || normalized.includes('כפפה') || normalized.includes('כפפות') || normalized.includes('перчат') || normalized.includes('варежк')) return 'gloves';
  if (normalized.includes('scarf') || normalized.includes('wrap') || normalized.includes('צעיף') || normalized.includes('צעיפים') || normalized.includes('шарф') || normalized.includes('платок')) return 'scarves_and_wraps';
  if (normalized.includes('sock') || normalized.includes('hosiery') || normalized.includes('tight') || normalized.includes('גרבי') || normalized.includes('גרב') || normalized.includes('колгот')) return 'hosiery_and_socks';

  if (normalized.includes('soles') || normalized.includes('outsole') || normalized.includes('סוליה_חיצונית') || normalized.includes('подошв')) return 'soles_and_outsoles';
  if (normalized.includes('lifts') || normalized.includes('heel_stack') || normalized.includes('עקבים_והגבהה') || normalized.includes('каблук') || normalized.includes('набойк')) return 'heels_and_lifts';
  if (normalized.includes('midsole') || normalized.includes('cushioning') || normalized.includes('סוליית_אמצע') || normalized.includes('промежуточн_подошв')) return 'midsoles_and_cushioning';
  if (normalized.includes('insole') || normalized.includes('footbed') || normalized.includes('רפידה_פנימית') || normalized.includes('стельк')) return 'insoles_and_footbeds';
  if (normalized.includes('lace') || normalized.includes('fastener') || normalized.includes('שרוכים') || normalized.includes('אבזם') || normalized.includes('шнурки') || normalized.includes('застежк')) return 'laces_and_fasteners';
  if (normalized.includes('eyelet') || normalized.includes('grommet') || normalized.includes('לולאות') || normalized.includes('люверс')) return 'eyelets_and_grommets';
  if (normalized.includes('vamp') || normalized.includes('upper') || normalized.includes('חלקי_גפה') || normalized.includes('верх_обуви')) return 'vamps_and_uppers';

  if (normalized.includes('combat_boot') || normalized.includes('boot') || normalized.includes('מגפ') || normalized.includes('ботин') || normalized.includes('сапог')) return 'boots';
  if (normalized.includes('sandal') || normalized.includes('סנדל') || normalized.includes('сандал') || normalized.includes('босоножк')) return 'sandals';
  if (normalized.includes('sneaker') || normalized.includes('runner') || normalized.includes('trainer') || normalized.includes('high_top') || normalized.includes('low_top') || normalized.includes('סניקרס') || normalized.includes('סניקרס') || normalized.includes('ספורט') || normalized.includes('кроссов') || normalized.includes('кеды')) return 'sneakers';
  if (normalized.includes('heel') || normalized.includes('עקב') || normalized.includes('каблук')) return 'heels';
  if (normalized.includes('flat') || normalized.includes('שטוחות') || normalized.includes('балетк')) return 'flats';
  if (normalized.includes('slipper') || normalized.includes('בית') || normalized.includes('тапоч')) return 'slippers';
  if (normalized.includes('oxford') || normalized.includes('dress_shoe') || normalized.includes('loafer') || normalized.includes('אלגנט') || normalized.includes('נעליים') || normalized.includes('נעלי_עור') || normalized.includes('туфли') || normalized.includes('классическ_обув')) return 'dress_shoes';

  if (normalized.includes('overcoat') || normalized.includes('coat') || normalized.includes('parka') || normalized.includes('מעיל') || normalized.includes('пальто') || normalized.includes('плащ')) return 'coats';
  if (normalized.includes('jacket') || normalized.includes('bomber') || normalized.includes('moto') || normalized.includes('זקט') || normalized.includes('куртк')) return 'jackets';
  if (normalized.includes('performance_gear') || normalized.includes('windbreaker') || normalized.includes('ביגוד_טכני') || normalized.includes('ветров')) return 'performance_gear';
  if (normalized.includes('blazer') || normalized.includes('בלייזר') || normalized.includes('пиджак') || normalized.includes('блейзер')) return 'blazers';
  if (normalized.includes('vest') || normalized.includes('gilet') || normalized.includes('ווסט') || normalized.includes('жилет')) return 'vests';
  if (normalized.includes('cape') || normalized.includes('poncho') || normalized.includes('שכמי') || normalized.includes('פונצו') || normalized.includes('пончо')) return 'capes_and_ponchos';
  if (normalized.includes('shrug') || normalized.includes('bolero') || normalized.includes('עליונית_קצרה') || normalized.includes('болеро')) return 'shrugs';

  if (normalized.includes('tailored_shirt') || normalized.includes('button_down') || normalized.includes('oxford_shirt') || normalized.includes('dress_shirt') || normalized.includes('מכופתרת') || normalized.includes('חולצה') || normalized.includes('рубашк') || normalized === 'shirt' || normalized === 'shirts') return 'tailored_shirts';
  if (normalized.includes('knitwear') || normalized.includes('sweater') || normalized.includes('cardigan') || normalized.includes('pullover') || normalized.includes('סריג') || normalized.includes('סוודר') || normalized.includes('трикотаж') || normalized.includes('свитер')) return 'knitwear';
  if (normalized.includes('t_shirt') || normalized.includes('tshirt') || normalized.includes('t-shirt') || normalized.includes('tee') || normalized.includes('חולצת_טי') || normalized.includes('טישירט') || normalized.includes('футболк')) return 't_shirts';
  if (normalized.includes('blouse') || normalized.includes('בלוזה') || normalized.includes('блузк')) return 'blouses';
  if (normalized.includes('tank_top') || normalized.includes('tank') || normalized.includes('camisole') || normalized.includes('גופיי') || normalized.includes('גופיה') || normalized.includes('майк')) return 'tank_tops';
  if (normalized.includes('sweatshirt') || normalized.includes('hoodie') || normalized.includes('fleece') || normalized.includes('סווטשירט') || normalized.includes('קפוצ') || normalized.includes('худи') || normalized.includes('толстовк')) return 'sweatshirts';
  if (normalized.includes('tunic') || normalized.includes('טוניק') || normalized.includes('туник')) return 'tunics';

  if (normalized.includes('shorts') || normalized.includes('short') || normalized.includes('קצרים') || normalized.includes('שורט') || normalized.includes('шорты')) return 'shorts';
  if (normalized.includes('trouser') || normalized.includes('chino') || normalized.includes('pants') || normalized.includes('מכנסי') || normalized.includes('מכנס') || normalized.includes('брюк') || normalized.includes('штаны')) return 'trousers';
  if (normalized.includes('jeans') || normalized.includes('jean') || normalized.includes('denim') || normalized.includes('גינס') || normalized.includes('ג׳ינס') || normalized.includes('джинс')) return 'jeans';
  if (normalized.includes('legging') || normalized.includes('טייץ') || normalized.includes('легинс')) return 'leggings';
  if (normalized.includes('sweatpants') || normalized.includes('jogger') || normalized.includes('אימונית') || normalized.includes('טרניניג') || normalized.includes('джоггер')) return 'sweatpants';
  if (normalized.includes('jumpsuit') || normalized.includes('romper') || normalized.includes('אוברול') || normalized.includes('комбинезон') || normalized.includes('ромпер')) return 'jumpsuits_and_rompers';
  if (normalized.includes('overall') || normalized.includes('dungaree') || normalized.includes('סרבל') || normalized.includes('полукомбинезон')) return 'overalls';

  if (normalized.includes('skirt') || normalized.includes('חצאית') || normalized.includes('חצאיות') || normalized.includes('юбк')) return 'skirts';
  if (normalized.includes('mini_dress') || normalized.includes('מיני') || normalized.includes('мини_плать')) return 'mini_dresses';
  if (normalized.includes('maxi_dress') || normalized.includes('מקסי') || normalized.includes('макси_плать')) return 'maxi_dresses';
  if (normalized.includes('evening_dress') || normalized.includes('gown') || normalized.includes('שמלת_ערב') || normalized.includes('שמלות_ערב') || normalized.includes('вечерн_плать')) return 'evening_dresses';
  if (normalized.includes('midi_dress') || normalized.includes('cocktail_dress') || normalized.includes('מידי') || normalized.includes('миди_плать')) return 'midi_dresses';
  if (normalized.includes('sundress') || normalized.includes('שמלת_קיץ') || normalized.includes('сарафан')) return 'sundresses';
  if (normalized.includes('wrap_dress') || normalized.includes('מעטפת') || normalized.includes('платье_с_запах')) return 'wrap_dresses';
  if (normalized.includes('dress') || normalized.includes('שמלה') || normalized.includes('плать')) return 'midi_dresses';

  return normalized;
};

export const getTaxonomyMismatches = (itemA: any, itemB: any): string[] => {
  if (!itemA || !itemB) return [];
  const mismatches: string[] = [];

  const normCategory = (cat: string) => {
    const s = String(cat || '').trim().toLowerCase().replace(/\s+/g, '_');
    if (s === 'top' || s === 'tops') return 'top';
    if (s === 'bottom' || s === 'bottoms') return 'bottom';
    if (s === 'footwear' || s === 'shoes') return 'footwear';
    if (s === 'accessory' || s === 'accessories') return 'accessories';
    return s;
  };
  const catA = normCategory(itemA.category);
  const catB = normCategory(itemB.category);
  if (catA !== catB) mismatches.push('category');

  const subCatA = canonicalSubCategoryKey(itemA.sub_category);
  const subCatB = canonicalSubCategoryKey(itemB.sub_category);
  if (subCatA !== subCatB) mismatches.push('sub_category');

  const brandA = String(itemA.brand || '').trim().toLowerCase();
  const brandB = String(itemB.brand || '').trim().toLowerCase();
  if (brandA !== brandB) mismatches.push('brand');

  const genderA = String(itemA.gender || '').trim().toLowerCase();
  const genderB = String(itemB.gender || '').trim().toLowerCase();
  if (genderA !== genderB) mismatches.push('gender');

  const dcA = String(itemA.dress_code || '').trim().toLowerCase();
  const dcB = String(itemB.dress_code || '').trim().toLowerCase();
  if (dcA !== dcB) mismatches.push('dress_code');

  const tradA = String(itemA.tradition || '').trim().toLowerCase();
  const tradB = String(itemB.tradition || '').trim().toLowerCase();
  if (tradA !== tradB) mismatches.push('tradition');

  const normSeason = (list: any) => {
    let arr: any[] = [];
    if (Array.isArray(list)) {
      arr = list;
    } else if (typeof list === 'string') {
      arr = list.split(',').map((s) => s.trim());
    } else if (list) {
      arr = [list];
    }
    const sList = arr.map((s) => String(s || '').trim().toLowerCase());
    const hasAll = sList.includes('all') || (
      sList.includes('spring') && sList.includes('summer') && sList.includes('fall') && sList.includes('winter')
    );
    return hasAll ? ['all'] : sList.filter((s) => s && s !== 'all').sort();
  };
  const seasonA = normSeason(itemA.season);
  const seasonB = normSeason(itemB.season);
  if (seasonA.join(',') !== seasonB.join(',')) mismatches.push('season');

  return mismatches;
};

/**
 * Matches Islamic headscarves/hijabs across English, Hebrew, Arabic, Russian, and Hindi.
 */
export const isHijabGarment = (item?: any): boolean => {
  if (!item || typeof item !== 'object') return false;
  const blob = [
    item.sub_category,
    item.subcategory,
    item.item_type,
    item.title,
    item.name,
    item.caption,
    ...(Array.isArray(item.tags) ? item.tags : []),
    ...(Array.isArray(item.cultural_tags) ? item.cultural_tags : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return (
    /\b(hijabs?|sheilas?|shaylas?|khimars?|niqabs?|al-?amiras?|jilbabs?|burqas?|burkas?|chadors?)\b/i.test(blob) ||
    /חיג['’׳]?אב|חיגאב|חג['’׳]?אב|ניקאב|ג'ילבאב|חגאב|حجاب|شيلة|خمار|طرحة|نقاب|جلباب|хиджаб|हिजाब/.test(blob)
  );
};



