/**
 * Taxonomy label helpers.
 *
 * The backend stores stable English codes for category / dress_code / gender /
 * season / state / condition / quality / pattern / formality / intent / source,
 * and `role` for stylist recommendation items. This module converts those
 * codes into display labels honoring the active i18next locale, with a safe
 * fallback that keeps the original code if we don't have a translation yet.
 *
 * Usage:
 *   const { t } = useTranslation();
 *   <SelectItem value="top">{labelForCategory('top', t)}</SelectItem>
 */

/**
 * Normalize a taxonomy code into the key shape we use in locale files.
 *
 * Category labels in the DB/API often arrive capitalized (e.g. "Top",
 * "Full Body", "Accessories"). We map them to lowercase with underscore
 * separators so JSON keys stay predictable.
 */
export const slug = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');

export const CATEGORY_OPTIONS = [
  'Base Layer',
  'Mid Layer',
  'Outer Layer / Shell',
  'Bottom',
  'Full Body',
  'Footwear',
  'Accessories',
  'Underwear',
];

export const DRESS_CODE_OPTIONS = [
  'casual',
  'smart-casual',
  'business',
  'formal',
  'athletic',
  'traditional',
];

export const GENDER_OPTIONS = ['men', 'women', 'unisex', 'kids'];
export const SEASON_OPTIONS = ['spring', 'summer', 'fall', 'winter', 'all'];
export const STATE_OPTIONS = ['new', 'used'];
export const CONDITION_OPTIONS = ['bad', 'fair', 'good', 'excellent'];
export const QUALITY_OPTIONS = ['budget', 'mid', 'premium', 'luxury'];

export const PATTERN_OPTIONS = [
  'solid',
  'printed',
  'embroidered',
  'striped',
  'plaid',
  'floral',
  'herringbone',
  'polka',
  'paisley',
  'geometric',
  'abstract',
  'camouflage',
  'animal_print',
  'graphic',
  'tie_dye',
];

const PATTERN_ALIAS_MAP = {
  polka_dot: 'polka',
  polkadot: 'polka',
  embroidery: 'embroidered',
  print: 'printed',
  camo: 'camouflage',
  camouflaged: 'camouflage',
  animalprint: 'animal_print',
  tiedye: 'tie_dye',
};

export const normalizePatternCode = (value) => {
  if (!value) return '';
  const code = slug(value).replace(/-/g, '_');
  return PATTERN_ALIAS_MAP[code] || code;
};

export const INTENT_VALUES = ['own', 'for_sale', 'donate', 'swap', 'rent'];

export const ALL_CURRENCY_OPTIONS = [
  'USD', 'EUR', 'GBP', 'ILS', 'CAD', 'AUD', 'JPY', 'INR', 'RUB', 'CNY',
  'BRL', 'MXN', 'CHF', 'AED', 'SAR', 'ZAR', 'SGD', 'HKD', 'SEK', 'NOK',
  'TRY', 'NZD', 'KRW',
];

export const FIT_OPTIONS = ['slim', 'regular', 'loose', 'oversized', 'flared'];

const FIT_FALLBACK_EN = {
  slim: 'Slim Fit',
  regular: 'Regular Fit',
  loose: 'Loose / Relaxed Fit',
  oversized: 'Oversized Fit',
  flared: 'Flared / A-Line',
};

const FIT_FALLBACK_HE = {
  slim: 'גזרה צמודה (Slim)',
  regular: 'גזרה רגילה (Regular)',
  loose: 'גזרה רפויה / רחבה (Loose)',
  oversized: 'אוברסייז (Oversized)',
  flared: 'מתרחבת / גזרת A (Flared)',
};

export const labelForFit = (value, t, isRtl = false) => {
  if (!value) return '';
  const code = slug(value).replace(/-/g, '_');
  if (typeof t === 'function') {
    const key = `taxonomy.fit.${code}`;
    const res = t(key, { defaultValue: '' });
    if (res && res !== key) return res;
  }
  if (isRtl && FIT_FALLBACK_HE[code]) return FIT_FALLBACK_HE[code];
  return FIT_FALLBACK_EN[code] || String(value);
};

export const CANONICAL_CATEGORY_KEYS = {
  // Hebrew
  'חלק עליון': 'top',
  'חלק_עליון': 'top',
  'עליון': 'top',
  'טופ': 'top',
  'חולצה': 'top',
  'חולצות': 'top',
  'חלק תחתון': 'bottom',
  'חלק_תחתון': 'bottom',
  'תחתון': 'bottom',
  'מכנסיים': 'bottom',
  'מכנס': 'bottom',
  'מעיל': 'outerwear',
  'מעילים': 'outerwear',
  'עליונית': 'outerwear',
  'עליוניות': 'outerwear',
  "ז'קט": 'outerwear',
  "ג'קט": 'outerwear',
  'חלק שלם': 'full_body',
  'חלק_שלם': 'full_body',
  'שמלה': 'full_body',
  'שמלות': 'full_body',
  'אוברול': 'full_body',
  'סרבל': 'full_body',
  'הנעלה': 'footwear',
  'נעליים': 'shoes',
  'נעלי': 'shoes',
  'אקססוריז': 'accessories',
  'אביזר': 'accessory',
  'אביזרים': 'accessories',
  'הלבשה תחתונה': 'underwear',
  'הלבשה_תחתונה': 'underwear',
  'בגדי ים': 'swimwear',
  'בגדי_ים': 'swimwear',
  'בגדי ספורט': 'activewear',
  'בגדי_ספורט': 'activewear',
  'כיסויי ראש': 'headwear',
  'כיסויי_ראש': 'headwear',
  'כובע': 'headwear',
  'כובעים': 'headwear',
  'משקפיים': 'glasses',
  'משקפי': 'glasses',
  'חגורה': 'belt',
  'חגורות': 'belt',
  // 3-Layer System canonical & localized aliases
  'base layer': 'base_layer',
  'base_layer': 'base_layer',
  'base-layer': 'base_layer',
  'baselayer': 'base_layer',
  'first layer': 'base_layer',
  'first_layer': 'base_layer',
  'inner layer': 'base_layer',
  'inner_layer': 'base_layer',
  'שכבת בסיס': 'base_layer',
  'שכבת_בסיס': 'base_layer',
  'طبقة أساسية': 'base_layer',
  'طبقة_أساسية': 'base_layer',
  'basisschicht': 'base_layer',
  'capa base': 'base_layer',
  'capa_base': 'base_layer',
  'couche de base': 'base_layer',
  'couche_de_base': 'base_layer',
  'strato base': 'base_layer',
  'strato_base': 'base_layer',
  'basislaag': 'base_layer',
  'camada base': 'base_layer',
  'camada_base': 'base_layer',
  'базовый слой': 'base_layer',
  'базовый_слой': 'base_layer',
  '基础层': 'base_layer',
  'ベースレイヤー': 'base_layer',
  'आधार परत': 'base_layer',
  'आधार_परत': 'base_layer',
  'mid layer': 'mid_layer',
  'mid_layer': 'mid_layer',
  'mid-layer': 'mid_layer',
  'midlayer': 'mid_layer',
  'middle layer': 'mid_layer',
  'middle_layer': 'mid_layer',
  'insulating layer': 'mid_layer',
  'insulating_layer': 'mid_layer',
  'שכבת ביניים': 'mid_layer',
  'שכבת_ביניים': 'mid_layer',
  'طبقة متوسطة': 'mid_layer',
  'طبقة_متوسطة': 'mid_layer',
  'zwischenschicht': 'mid_layer',
  'capa intermedia': 'mid_layer',
  'capa_intermedia': 'mid_layer',
  'couche intermédiaire': 'mid_layer',
  'couche_intermédiaire': 'mid_layer',
  'couche intermediaire': 'mid_layer',
  'couche_intermediaire': 'mid_layer',
  'strato intermedio': 'mid_layer',
  'strato_intermedio': 'mid_layer',
  'tussenlaag': 'mid_layer',
  'camada intermediária': 'mid_layer',
  'camada_intermediária': 'mid_layer',
  'camada intermediaria': 'mid_layer',
  'camada_intermediaria': 'mid_layer',
  'средний слой': 'mid_layer',
  'средний_слой': 'mid_layer',
  '中间层': 'mid_layer',
  'ミドルレイヤー': 'mid_layer',
  'ミッドレイヤー': 'mid_layer',
  'मध्य परत': 'mid_layer',
  'मध्य_परत': 'mid_layer',
  'outer layer / shell': 'outer_layer',
  'outer_layer_/_shell': 'outer_layer',
  'outer_layer_shell': 'outer_layer',
  'outer layer': 'outer_layer',
  'outer_layer': 'outer_layer',
  'outer-layer': 'outer_layer',
  'shell': 'outer_layer',
  'shell layer': 'outer_layer',
  'shell_layer': 'outer_layer',
  'outer shell': 'outer_layer',
  'outer_shell': 'outer_layer',
  'שכבה חיצונית / מעטפת': 'outer_layer',
  'שכבה_חיצונית_/_מעטפת': 'outer_layer',
  'שכבה חיצונית': 'outer_layer',
  'שכבה_חיצונית': 'outer_layer',
  'מעטפת': 'outer_layer',
  'طبقة خارجية / واقية': 'outer_layer',
  'طبقة_خارجية_/_واقية': 'outer_layer',
  'طبقة خارجية': 'outer_layer',
  'طبقة_خارجية': 'outer_layer',
  'außenschicht / shell': 'outer_layer',
  'außenschicht_/_shell': 'outer_layer',
  'aussenschicht_/_shell': 'outer_layer',
  'außenschicht': 'outer_layer',
  'capa exterior / shell': 'outer_layer',
  'capa_exterior_/_shell': 'outer_layer',
  'capa exterior': 'outer_layer',
  'capa_exterior': 'outer_layer',
  'couche externe / shell': 'outer_layer',
  'couche_externe_/_shell': 'outer_layer',
  'couche externe': 'outer_layer',
  'couche_externe': 'outer_layer',
  'strato esterno / guscio': 'outer_layer',
  'strato_esterno_/_guscio': 'outer_layer',
  'strato esterno': 'outer_layer',
  'strato_esterno': 'outer_layer',
  'strato esterno / shell': 'outer_layer',
  'strato_esterno_/_shell': 'outer_layer',
  'buitenlaag / shell': 'outer_layer',
  'buitenlaag_/_shell': 'outer_layer',
  'buitenlaag': 'outer_layer',
  'camada externa / shell': 'outer_layer',
  'camada_externa_/_shell': 'outer_layer',
  'camada externa': 'outer_layer',
  'camada_externa': 'outer_layer',
  'внешний слой / защитная оболочка': 'outer_layer',
  'внешний_слой_/_защитная_оболочка': 'outer_layer',
  'внешний слой': 'outer_layer',
  'внешний_слой': 'outer_layer',
  'внешний слой / шелл': 'outer_layer',
  'внешний_слой_/_шелл': 'outer_layer',
  '外层 / 防护壳': 'outer_layer',
  '外层_/_防护壳': 'outer_layer',
  '外层': 'outer_layer',
  '外层／防护壳层': 'outer_layer',
  'アウターレイヤー／シェル': 'outer_layer',
  'アウターレイヤー': 'outer_layer',
  'बाहरी परत / शेल': 'outer_layer',
  'बाहरी_परत_/_शेल': 'outer_layer',
  'बाहरी परत': 'outer_layer',
  'बाहरी_परत': 'outer_layer',
  // English / standard
  'top': 'top',
  'tops': 'top',
  'bottom': 'bottom',
  'bottoms': 'bottom',
  'outerwear': 'outerwear',
  'full_body': 'full_body',
  'full body': 'full_body',
  'one_piece': 'full_body',
  'one-piece': 'full_body',
  'footwear': 'footwear',
  'shoes': 'shoes',
  'shoe': 'shoes',
  'accessories': 'accessories',
  'accessory': 'accessory',
  'underwear': 'underwear',
  'dress': 'dress',
  'swimwear': 'swimwear',
  'activewear': 'activewear',
  'headwear': 'headwear',
  'hat': 'headwear',
  'glasses': 'glasses',
  'belt': 'belt',
  // Multilingual exact locale labels (all 13 languages)
  'قطعة سفلية': 'bottom', 'قطعة_سفلية': 'bottom', 'inferior': 'bottom', 'bas': 'bottom',
  'unterteil': 'bottom', 'pantaloni e gonne': 'bottom', 'pantaloni_e_gonne': 'bottom',
  'partes de baixo': 'bottom', 'partes_de_baixo': 'bottom', 'onderkleding': 'bottom',
  'низ': 'bottom', '下装': 'bottom', 'ボトムス': 'bottom', 'बॉटम्स': 'bottom',
  'فستان': 'dress', 'قطعة كاملة': 'full_body', 'قطعة_كاملة': 'full_body',
  'vestido': 'dress', 'cuerpo entero': 'full_body', 'cuerpo_entero': 'full_body',
  'robe': 'dress', 'corps entier': 'full_body', 'corps_entier': 'full_body',
  'kleid': 'dress', 'ganzkörper': 'full_body', 'abito': 'dress',
  'completi e abiti': 'full_body', 'completi_e_abiti': 'full_body',
  'corpo inteiro': 'full_body', 'corpo_inteiro': 'full_body',
  'jurk': 'dress', 'volledig lichaam': 'full_body', 'volledig_lichaam': 'full_body',
  'платье': 'dress', 'полный образ / платья': 'full_body', 'полный_образ_/_платья': 'full_body',
  '连衣裙': 'dress', '连体/套装': 'full_body', 'ドレス': 'dress',
  'ワンピース/セットアップ': 'full_body', 'ड्रेस': 'dress', 'फुल बॉडी / ड्रेस': 'full_body',
  'أحذية': 'footwear', 'calzado': 'footwear', 'zapatos': 'shoes',
  'chaussure': 'footwear', 'chaussures': 'shoes', 'schuhwerk': 'footwear', 'schuhe': 'shoes',
  'scarpe': 'footwear', 'calçados': 'footwear', 'sapatos': 'shoes', 'schoenen': 'footwear',
  'обувь': 'footwear', 'туфли': 'shoes', '鞋履': 'footwear', '鞋子': 'shoes',
  'シューズ': 'footwear', '靴': 'shoes', 'जूते': 'footwear',
  'ملابس داخلية': 'underwear', 'ملابس_داخلية': 'underwear',
  'ropa interior': 'underwear', 'ropa_interior': 'underwear',
  'sous-vêtement': 'underwear', 'sous_vêtement': 'underwear', 'unterwäsche': 'underwear',
  'intimo': 'underwear', 'roupa íntima': 'underwear', 'roupa_íntima': 'underwear',
  'ondergoed': 'underwear', 'нижнее бельё': 'underwear', 'нижнее_бельё': 'underwear',
  '内衣': 'underwear', 'アンダーウェア': 'underwear', 'अंडरवियर': 'underwear',
  'إكسسوارات': 'accessories', 'إكسسوار': 'accessory',
  'accesorios': 'accessories', 'accesorio': 'accessory',
  'accessoires': 'accessories', 'accessoire': 'accessory',
  'accessori': 'accessories', 'accessorio': 'accessory',
  'acessórios': 'accessories', 'acessório': 'accessory',
  'аксессуары': 'accessories', 'аксессуар': 'accessory',
  '配饰': 'accessories', 'アクセサリー': 'accessories', '小物': 'accessory',
  'एक्सेसरीज़': 'accessories', 'एक्सेसरी': 'accessory',
};

const _NON_UPPER_LAYER_KEYS = new Set([
  'bottom', 'footwear', 'shoes', 'accessories', 'accessory',
  'full_body', 'dress', 'underwear', 'headwear', 'bag', 'belt',
  'glasses', 'watch', 'necktie', 'scarf', 'jewelry', 'swimwear',
]);

const _RE_MID_LAYER = /(?:^|[^\p{L}\p{N}])(?:overshirts?|shackets?|shirt\s*jackets?|chore\s*shirts?|surchemises?|sobrecamisas?|hemdjacke|sweaters?|knitwear|knit\s*top|knitted\s*top|pullovers?|jumpers?|cardigans?|hoodies?|sweatshirts?|fleece(?:\s*(?:jacket|pullover|top|zip))?|vests?|waistcoats?|gilets?|sweater\s*vests?|puffer\s*vests?|quilted\s*vests?|חולצה\s*עליונית|שאקט|סוודר(?:ים)?|סריג(?:ים)?|קרדיגן(?:ים)?|קפוצ['’׳]?ון(?:ים)?|סווטשירט(?:ים)?|סווטשרט(?:ים)?|פליז|ווסט(?:ים)?|וסט(?:ים)?|אפוד(?:ה|ות)|كنز(?:ة|ات)|سويتر|هودي|سويت\s*شيرت|كارديجان|صديري|جيليه|جليكت|weste|strickjacke|kapuzenpullover|su[eé]ter|sudadera|chaleco|felpa|maglione|moletom|colete|bodywarmer|свитер|худи|толстовка|кардиган|жилет)(?=$|[^\p{L}\p{N}])|毛衣|卫衣|开衫|马甲|背心|セーター|パーカー|カーディガン|ベスト|वेस्ट|स्वेटर|हुडी|स्वेटशर्ट|कार्डिगन|니트|스웨터|후드|맨투맨|가디건|조끼/iu;

const _RE_FITTED_TURTLENECK_BASE = /(?:^|[^\p{L}\p{N}])(?:turtlenecks?|turtle\s*necks?|mock\s*necks?|roll\s*necks?|גולף|חולצת\s*גולף|водолазка|高领|タートルネック)(?=$|[^\p{L}\p{N}])/iu;
const _RE_CHUNKY_KNIT_EXCL = /chunky|cable|oversized|heavy\s*knit|cardigan|hoodie|sweatshirt|sweater|pullover|סוודר|אוברסייז|קפוצ['’׳]?ון|קרדיגן/iu;

const _RE_OUTER_SHELL = /(?:^|[^\p{L}\p{N}])(?:coats?|overcoats?|trench(?:\s*coats?)?|raincoats?|rain\s*jackets?|windcoats?|windbreakers?|hardshells?|hard\s*shells?|softshells?|soft\s*shells?|shell\s*jackets?|anoraks?|parkas?|peacoats?|jackets?|blazers?|sport\s*coats?|suit\s*jackets?|leather\s*jackets?|moto\s*jackets?|biker\s*jackets?|denim\s*jackets?|trucker\s*jackets?|bombers?|field\s*jackets?|utility\s*coats?|chore\s*coats?|suede\s*jackets?|puffer\s*jackets?|down\s*jackets?|capes?|ponchos?|sherwanis?|achkans?|bandhgalas?|nehru\s*jackets?|bisht|מעיל(?:ים|\s+גשם|\s+רוח)?|ז['’׳]?קט(?:ים)?|ג['’׳]?קט(?:ים)?|בלייזר(?:ים)?|מקטורן|שכמיי?ה|פונצ['’׳]?ו|שרוואני|מעיל\s*טרנץ['’׳]?|معطف|جاكيت|سترة|بليزر|mantel|jacke|regenmantel|windjacke|abrigo|chaqueta|cazadora|impermeable|cortavientos|manteau|veste|blouson|imperméable|coupe-vent|cappotto|giacca|casaco|jaqueta|corta-vento|jas|regenjas|пальто|куртка|плащ|ветровка|пиджак|блейзер)(?=$|[^\p{L}\p{N}])|大衣|外套|夹克|风衣|雨衣|冲锋衣|コート|ジャケット|ウィンドブレーカー|レインコート|ブレザー|कोट|जैकेट|ब्लेज़र|रेनकोट|코트|재킷|자켓|블레이저|점퍼|바람막이/iu;

const _RE_BOTTOM_EXCL = /sweatpants?|joggers?|track\s*pants?|טרנינג|מכנס|שורט/iu;

const _garmentMetaBlob = (item) => {
  const identity = [
    item?.sub_category,
    item?.subcategory,
    item?.item_type,
    item?.title,
    item?.name,
  ]
    .filter(Boolean)
    .join(' ');
  return identity || String(item?.caption || '');
};

export const isMidLayerGarment = (item) => {
  if (!item || typeof item !== 'object') return false;
  const catKey = canonicalCategoryKey(item.category);
  if (catKey === 'mid_layer') return true;
  if (catKey && _NON_UPPER_LAYER_KEYS.has(catKey)) return false;
  const blob = _garmentMetaBlob(item);
  if (!blob || _RE_BOTTOM_EXCL.test(blob)) return false;
  if (_RE_FITTED_TURTLENECK_BASE.test(blob) && !_RE_CHUNKY_KNIT_EXCL.test(blob) && (catKey === 'base_layer' || catKey === 'top' || !catKey)) {
    return false;
  }
  // Windbreakers, raincoats, overcoats, trenches, blazers, and parkas belong in Outer Layer / Shell even if wool/fleece-lined
  if (_RE_OUTER_SHELL.test(blob) && !/fleece|vest|waistcoat|gilet|cardigan|hoodie|sweatshirt|sweater|overshirt|shacket|סוודר|קפוצ|סווטשירט|קרדיגן|ווסט|וסט|אפודה|שאקט/i.test(blob)) {
    return false;
  }
  return _RE_MID_LAYER.test(blob);
};

export const isOuterShellGarment = (item) => {
  if (!item || typeof item !== 'object') return false;
  const catKey = canonicalCategoryKey(item.category);
  if (catKey === 'outer_layer') return true;
  if (catKey && _NON_UPPER_LAYER_KEYS.has(catKey)) return false;
  const blob = _garmentMetaBlob(item);
  if (!blob) return false;
  return _RE_OUTER_SHELL.test(blob) && !isMidLayerGarment(item);
};

export const resolveEffectiveCategoryKey = (item) => {
  if (!item) return '';
  if (typeof item === 'string') return canonicalCategoryKey(item);
  const catKey = canonicalCategoryKey(item.category);
  if (catKey === 'base_layer' || catKey === 'mid_layer' || catKey === 'outer_layer') {
    return catKey;
  }
  if (catKey === 'top' || catKey === 'outerwear' || !catKey) {
    if (isMidLayerGarment(item)) return 'mid_layer';
    if (isOuterShellGarment(item) || catKey === 'outerwear') return 'outer_layer';
    if (catKey === 'top') return 'base_layer';
  }
  return catKey;
};

const _CANONICAL_CATEGORY_VALUE_MAP = {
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

export const resolveCanonicalCategoryValue = (item) => {
  const key = resolveEffectiveCategoryKey(item);
  return _CANONICAL_CATEGORY_VALUE_MAP[key] || (typeof item === 'object' ? item?.category : item) || 'Base Layer';
};

export const labelForItemCategory = (item, t) => {
  if (!item) return '';
  const effKey = resolveEffectiveCategoryKey(item);
  if (effKey) {
    return labelForCategory(effKey, t);
  }
  return labelForCategory(item.category, t);
};

export const canonicalCategoryKey = (code) => {
  if (!code) return '';
  const raw = String(code).trim().toLowerCase();
  const normalizedSlug = raw.replace(/\s+/g, '_');
  return CANONICAL_CATEGORY_KEYS[raw] || CANONICAL_CATEGORY_KEYS[normalizedSlug] || normalizedSlug;
};

const fallback = (t, key, raw) => {
  if (typeof t !== 'function') return raw ?? '';
  try {
    const out = t(key, { defaultValue: raw ?? '' });
    // i18next will return the key itself when nothing matches — degrade to raw.
    if (!out || typeof out !== 'string' || out === key || out.includes('returned an object instead of string')) {
      return raw ?? '';
    }
    return out;
  } catch {
    return raw ?? '';
  }
};

export const labelForCategory = (code, t) => {
  if (!code) return '';
  if (code === 'all') return fallback(t, 'taxonomy.categories.all', 'All');
  const catKey = canonicalCategoryKey(code);
  const key = `taxonomy.categories.${catKey}`;
  return fallback(t, key, code);
};

export const labelForDressCode = (code, t) => {
  if (!code) return '';
  // Keep the original code (e.g. "smart-casual") so JSON keys match.
  const key = `taxonomy.dress_code.${code}`;
  return fallback(t, key, code);
};

export const labelForGender = (code, t) => {
  if (!code) return '';
  const key = `taxonomy.gender.${code}`;
  return fallback(t, key, code);
};

export const labelForSeason = (code, t) => {
  if (!code) return '';
  const key = `taxonomy.season.${code}`;
  return fallback(t, key, code);
};

export const labelForState = (code, t) => {
  if (!code) return '';
  const key = `taxonomy.state.${code}`;
  return fallback(t, key, code);
};

export const labelForCondition = (code, t) => {
  if (!code) return '';
  const normalized = String(code).trim().toLowerCase().replace(/\s+/g, '_');
  const key = `taxonomy.condition.${normalized}`;
  const rawFallback = normalized.replace(/_/g, ' ');
  return fallback(t, key, rawFallback);
};

export const labelForQuality = (code, t) => {
  if (!code) return '';
  const key = `taxonomy.quality.${code}`;
  return fallback(t, key, code);
};

export const labelForPattern = (code, t) => {
  if (!code) return '';
  const mapped = normalizePatternCode(code);
  const key = `taxonomy.pattern.${mapped}`;
  const rawFallback = mapped
    ? mapped.replace(/[-_]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())
    : code;
  return fallback(t, key, rawFallback);
};

export const labelForFormality = (code, t) => {
  if (!code) return '';
  const key = `taxonomy.formality.${code}`;
  return fallback(t, key, code);
};

export const labelForIntent = (code, t) => {
  if (!code) return '';
  let normalized = String(code).trim().toLowerCase().replace(/\s+/g, '_');
  if (normalized === 'keep') normalized = 'own';
  if (normalized === 'sell') normalized = 'for_sale';
  const map = {
    own: 'Keep',
    for_sale: 'For sale',
    donate: 'Donate',
    swap: 'Swap',
    rent: 'Rent',
  };
  const key = `taxonomy.intent.${normalized}`;
  const addItemKey = `addItem.intent_${normalized}`;
  return fallback(t, key, fallback(t, addItemKey, map[normalized] || code));
};

export const labelForSource = (code, t) => {
  if (!code) return '';
  if (code === 'all') return fallback(t, 'taxonomy.source.all', 'All sources');
  // Source codes in the DB are capitalized: Private | Shared | Retail.
  const key = `taxonomy.source.${code}`;
  return fallback(t, key, code);
};

export const labelForRole = (code, t, item = null) => {
  if (!code) return '';
  const normalized = canonicalCategoryKey(code);
  const aliasMap = {
    footwear: 'shoes',
    shoe: 'shoes',
    accessories: 'accessory',
    full_body: 'dress',
    one_piece: 'dress',
    shirt: 'base_layer',
    top: 'base_layer',
    tops: 'base_layer',
    coat: 'outer_layer',
    jacket: 'outer_layer',
    outerwear: 'outer_layer',
    shell: 'outer_layer',
    shell_layer: 'outer_layer',
    outer_shell: 'outer_layer',
  };
  let finalRole = aliasMap[normalized] || normalized;
  if (item && typeof item === 'object' && (finalRole === 'base_layer' || finalRole === 'outer_layer')) {
    if (isMidLayerGarment(item)) {
      finalRole = 'mid_layer';
    } else if (finalRole === 'base_layer' && isOuterShellGarment(item)) {
      finalRole = 'outer_layer';
    }
  }
  const key = `taxonomy.role.${finalRole}`;
  return fallback(t, key, fallback(t, `taxonomy.categories.${finalRole}`, code));
};

const CANONICAL_COLORS = {
  // English
  'white': 'white',
  'off_white': 'off_white',
  'ivory': 'ivory',
  'black': 'black',
  'grey': 'grey',
  'gray': 'grey',
  'light_grey': 'light_grey',
  'light_gray': 'light_grey',
  'burgundy': 'burgundy',
  'bordeaux': 'burgundy',
  'wine': 'burgundy',
  'brown': 'brown',
  'dark_brown': 'dark_brown',
  'chocolate': 'chocolate',
  'tan': 'tan',
  'camel': 'camel',
  'caramel': 'camel',
  'taupe': 'taupe',
  'sand': 'sand',
  'blue': 'blue',
  'light_blue': 'light_blue',
  'sky_blue': 'sky_blue',
  'baby_blue': 'baby_blue',
  'cobalt': 'cobalt',
  'denim': 'denim',
  'cyan': 'cyan',
  'navy': 'navy',
  'navy_blue': 'navy',
  'dark_blue': 'navy',
  'dark_blue_gray': 'charcoal',
  'blue_gray': 'charcoal',
  'slate_blue': 'slate_blue',
  'charcoal': 'charcoal',
  'charcoal_grey': 'charcoal',
  'charcoal_gray': 'charcoal',
  'heather_grey': 'heather_grey',
  'heather_gray': 'heather_grey',
  'green': 'green',
  'sage': 'sage_green',
  'sage_green': 'sage_green',
  'forest': 'forest_green',
  'forest_green': 'forest_green',
  'hunter_green': 'forest_green',
  'emerald': 'emerald',
  'emerald_green': 'emerald',
  'mint': 'mint',
  'mint_green': 'mint',
  'olive': 'olive',
  'olive_green': 'olive',
  'dark_olive': 'dark_olive',
  'dark_olive_green': 'dark_olive',
  'light_olive': 'light_olive',
  'light_olive_green': 'light_olive',
  'lime': 'lime',
  'lime_green': 'lime',
  'yellow': 'yellow',
  'mustard': 'mustard',
  'mustard_yellow': 'mustard',
  'amber': 'amber',
  'orange': 'orange',
  'burnt_orange': 'rust',
  'rust': 'rust',
  'pink': 'pink',
  'light_pink': 'light_pink',
  'hot_pink': 'hot_pink',
  'yellow': 'yellow',
  'mustard': 'mustard',
  'mustard_yellow': 'mustard',
  'amber': 'amber',
  'orange': 'orange',
  'burnt_orange': 'rust',
  'rust': 'rust',
  'pink': 'pink',
  'hot_pink': 'hot_pink',
  'blush': 'blush',
  'dusty_rose': 'dusty_rose',
  'rose': 'dusty_rose',
  'salmon': 'salmon',
  'purple': 'purple',
  'violet': 'purple',
  'mauve': 'mauve',
  'terracotta': 'terracotta_brown',
  'terracotta_brown': 'terracotta_brown',
  'beige': 'beige',
  'light_beige': 'light_beige',
  'nude': 'light_beige',
  'cream': 'cream',
  'champagne_gold': 'champagne_gold',
  'champagne': 'champagne_gold',
  'gold': 'gold',
  'red': 'red',
  'scarlet': 'scarlet',
  'crimson': 'crimson',
  'dark_grey': 'charcoal',
  'dark_gray': 'charcoal',
  'turquoise': 'turquoise',
  'teal': 'teal',
  'dark_teal': 'dark_teal',
  'silver': 'silver',
  'bronze': 'bronze',
  'peach': 'peach',
  'lilac': 'lilac',
  'lavender': 'lavender',
  'khaki': 'khaki',
  'coral': 'coral',
  'fuchsia': 'fuchsia',
  'magenta': 'magenta',
  'plum': 'plum',
  'plum_purple': 'plum',
  'dark_green': 'forest_green',
  'crimson_red': 'crimson',
  'royal_blue': 'blue',
  'indigo': 'indigo',
  'maroon': 'burgundy',
  'multi': 'multi',
  'multicolor': 'multi',
  'multicolour': 'multi',
  'multi_color': 'multi',
  'other': 'other',
  
  // Hebrew
  'לבן': 'white',
  'שחור': 'black',
  'אפור': 'grey',
  'אפור_בהיר': 'light_grey',
  'בורדו': 'burgundy',
  'חום': 'brown',
  'חום_כהה': 'dark_brown',
  'כחול': 'blue',
  'תכלת': 'light_blue',
  'כחול_בהיר': 'light_blue',
  'כחול_שמיים': 'sky_blue',
  'שמיים': 'sky_blue',
  'תכלת_בהיר': 'baby_blue',
  'ציאן': 'cyan',
  'טורקיז': 'turquoise',
  'כחול_כהה': 'navy',
  'כחול_נייבי': 'navy',
  'כחול_אפור_כהה': 'charcoal',
  'כחול_צפחה': 'slate_blue',
  'ירוק': 'green',
  'מרווה': 'sage_green',
  'ירוק_מרווה': 'sage_green',
  'ירוק_יער': 'forest_green',
  'ירוק_כהה': 'forest_green',
  'אזמרגד': 'emerald',
  'מנטה': 'mint',
  'ירוק_מנטה': 'mint',
  'ירוק_זית': 'olive',
  'זית': 'olive',
  'ירוק_זית_כהה': 'dark_olive',
  'ירוק_זית_בהיר': 'light_olive',
  'ליים': 'lime',
  'ירוק_ליים': 'lime',
  'צהוב': 'yellow',
  'חרדל': 'mustard',
  'ענבר': 'amber',
  'כתום': 'orange',
  'חלודה': 'rust',
  'ורוד': 'pink',
  'ורוד_בהיר': 'light_pink',
  'ורוד_פוקסיה': 'hot_pink',
  'סומק': 'blush',
  'ורוד_עתיק': 'dusty_rose',
  'סלמון': 'salmon',
  'סגול': 'purple',
  'חום_חמרה': 'terracotta_brown',
  'טראקוטה': 'terracotta_brown',
  'טרקוטה': 'terracotta_brown',
  'חאקי': 'khaki',
  'ורוד_סומק': 'blush',
  'חלמית': 'mauve',
  'שני': 'scarlet',
  'ארגמן': 'crimson',
  'שנהב': 'ivory',
  'לבן_שבור': 'off_white',
  'קאמל': 'camel',
  'שזוף': 'tan',
  'חום_שוקולד': 'chocolate',
  'אפור_חום': 'taupe',
  'חול': 'sand',
  'ג\'ינס': 'denim',
  'כחול_קובלט': 'cobalt',
  'בז\'': 'beige',
  'בז': 'beige',
  'בז_בהיר': 'light_beige',
  'בז\'_בהיר': 'light_beige',
  'ניוד': 'light_beige',
  'ניוד_בהיר': 'light_beige',
  'קרם': 'cream',
  'זהב': 'champagne_gold',
  'שמפניה': 'champagne_gold',
  'אדום': 'red',
  'אפור_כהה': 'charcoal',
  'אפור_עכבר': 'charcoal',
  'אפור_פחם': 'charcoal',
  'שחור_פחם': 'charcoal',
  'אפור_היתר': 'heather_grey',
  'אפור_מלנג': 'heather_grey',
  'כסף': 'light_grey',
  'ברונזה': 'brown',
  'אפרסק': 'peach',
  'לילך': 'purple',
  'לבנדר': 'lavender',
  'קאקי': 'khaki',
  'קורל': 'coral',
  'פוקסיה': 'pink',
  'מגנטה': 'pink',
  'שזיף': 'purple',
  'כחול_ירקרק': 'teal',
  'טורקיז_כהה': 'dark_teal',
  'זהב_שמפניה': 'champagne_gold',
  'בז׳': 'beige',
  'ג׳ינס': 'denim',
  'גינס': 'denim',
  'אינדיגו': 'indigo',
  'חום_ערמוני': 'burgundy',
  'צבעוני': 'multi',
  'רב_צבעוני': 'multi',

  // Russian
  'белый': 'white',
  'черный': 'black',
  'чёрный': 'black',
  'серый': 'grey',
  'светло_серый': 'light_grey',
  'бордовый': 'burgundy',
  'бордо': 'burgundy',
  'коричневый': 'brown',
  'синий': 'blue',
  'голубой': 'light_blue',
  'темно_синий': 'navy',
  'зеленый': 'green',
  'зелёный': 'green',
  'оливковый': 'olive',
  'желтый': 'yellow',
  'жёлтый': 'yellow',
  'оранжевый': 'orange',
  'розовый': 'pink',
  'фиолетовый': 'purple',
  'терракотовый': 'terracotta_brown',
  'бежевый': 'beige',
  'кремовый': 'cream',
  'золотой': 'champagne_gold',
  'шампань': 'champagne_gold',
  'красный': 'red',

  // Arabic
  'احمر': 'red',
  'أحمر': 'red',
  'رمادي_داكن': 'charcoal',
  'بيج': 'beige',

  // French
  'rouge': 'red',

  // Spanish
  'rojo': 'red',

  // German
  'rot': 'red',

  // Italian
  'rosso': 'red',

  // Portuguese
  'vermelho': 'red',

  // Hindi
  'लाल': 'red',
  'क्रीम': 'cream',

  // Japanese
  '赤': 'red',

  // Chinese
  '红': 'red',
  '红色': 'red',
  '酒红色': 'burgundy',
  '米白色': 'off_white'
};

export const CANONICAL_COLOR_HEX = {
  black: '#18181b',
  charcoal: '#36454f',
  charcoal_grey: '#36454f',
  grey: '#71717a',
  heather_grey: '#9ca3af',
  light_grey: '#d1d5db',
  silver: '#c0c0c0',
  white: '#ffffff',
  off_white: '#f3efe6',
  ivory: '#fffff0',
  cream: '#f5eccd',
  light_beige: '#e6d5b8',
  beige: '#d4b996',
  sand: '#c9b38c',
  khaki: '#b5a36a',
  tan: '#c19a6b',
  camel: '#c19a6b',
  taupe: '#8b7d6b',
  brown: '#784421',
  dark_brown: '#4a2c1a',
  chocolate: '#5c3317',
  bronze: '#8c6239',
  terracotta_brown: '#c65d3b',
  rust: '#b7410e',
  navy: '#001f5b',
  indigo: '#3f51b5',
  blue: '#2563eb',
  cobalt: '#0047ab',
  denim: '#4a6fa5',
  slate_blue: '#6a5acd',
  light_blue: '#7ec8e3',
  sky_blue: '#87ceeb',
  baby_blue: '#a3d5f5',
  cyan: '#06b6d4',
  turquoise: '#40e0d0',
  teal: '#0d9488',
  dark_teal: '#0f4c5c',
  green: '#16a34a',
  forest_green: '#1b5e20',
  emerald: '#059669',
  sage_green: '#87a96b',
  mint: '#6ee7b7',
  olive: '#6b7024',
  dark_olive: '#3f4a1c',
  light_olive: '#a3ad6a',
  lime: '#65c12b',
  yellow: '#eab308',
  mustard: '#d4a017',
  amber: '#f59e0b',
  gold: '#d4af37',
  champagne_gold: '#e6cfa3',
  orange: '#f97316',
  peach: '#ffb085',
  coral: '#ff7f50',
  salmon: '#fa8072',
  red: '#dc2626',
  scarlet: '#ff2400',
  crimson: '#b91c1c',
  burgundy: '#722f37',
  pink: '#ec4899',
  hot_pink: '#ff1493',
  light_pink: '#f9a8d4',
  blush: '#e8b4bc',
  dusty_rose: '#c08081',
  fuchsia: '#d946ef',
  magenta: '#c026d3',
  purple: '#7e22ce',
  plum: '#6b215e',
  mauve: '#b784a7',
  lilac: '#c8a2c8',
  lavender: '#a78bfa',
  multi: '#8b5cf6',
  other: '#a1a1aa',
};

export const getColorHex = (code) => {
  if (!code) return CANONICAL_COLOR_HEX.other;
  const key = canonicalColorKey(code);
  return CANONICAL_COLOR_HEX[key] || CANONICAL_COLOR_HEX.other;
};

export const canonicalColorKey = (code) => {
  if (!code) return '';
  const normalized = String(code)
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^\p{L}\p{M}\p{N}_]/gu, '');
  return CANONICAL_COLORS[normalized] || slug(code);
};

export const labelForColor = (code, t) => {
  if (!code) return '';
  const key = `taxonomy.color.${canonicalColorKey(code)}`;
  return fallback(t, key, code);
};

/**
 * Sub-category / item-type labels.
 *
 * Backend stores these as free-form English text (e.g., "Pants", "Shorts",
 * "Oxford shirt"). We normalize to a slug and look up a localized label; if
 * we don't have a translation we return the raw value unchanged so non-
 * dictionary garments (e.g., brand-specific nomenclature) still render.
 */
const itemSlug = (value) => {
  const s = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[\s\/\-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
  if (s === 'cargo' || s === 'cargos') return 'cargo_pants';
  if (s === 'cargo_short' || s === 'cargo_shorts') return 'cargo_shorts';
  if (s.includes('high_heel') || s.includes('pump') || s === 'heels' || s === 'high_heel_pump' || s === 'high_heel_pumps') return 'heels';
  if (s === 'long_sleeve_sv' || s === 'long_sleeve_sweater' || s === 'knit_sweater') return 'sweater';
  if (s === 'casual_jacket' || s === 'hooded_jacket') return 'casual_jacket';
  if (s === 'chino' || s === 'chinos') return 'chinos';
  if (s === 'pant' || s === 'pants') return 'pants';
  if (s === 'hoodie' || s === 'sweatshirt' || s.includes('hoodie')) {
    if (s.includes('zip') || s.includes('zipper')) return 'zip_hoodie';
    return 'hoodie';
  }
  return s;
};

export const canonicalSubCategoryKey = (raw) => {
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
  if (normalized.includes('sherwani') || normalized.includes('achkan') || normalized.includes('bandhgala') || normalized.includes('שרוואני') || normalized.includes('שירואני') || normalized.includes('אצקאן') || normalized.includes('אצ\'קאן') || normalized.includes('בנדגאלה') || normalized.includes('شيرواني') || normalized.includes('أشكان') || normalized.includes('باندغالا') || normalized.includes('шервани') || normalized.includes('ачкан') || normalized.includes('शेरवानी') || normalized.includes('अचकन') || normalized.includes('बांदगला') || normalized.includes('scherwani')) return 'sherwani';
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
  if (normalized.includes('rumal') || normalized.includes('רומאל') || normalized.includes('رومال') || normalized.includes('румал') || normalized.includes('रुमाल')) return 'rumal';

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
  if (normalized.includes('cape') || normalized.includes('poncho') || normalized.includes('שכמי') || normalized.includes('פונצו') || normalized.includes('пончо')) return 'capes_and_ponchos';
  // Women's Hats & Headwear, Garters & Legwear (MUST precede generic headwear/belt fallbacks)
  if (normalized.includes('fascinator') || normalized.includes('פסינייטור') || normalized.includes('כובעון_ערב') || normalized.includes('фасинатор')) return 'fascinators';
  if (normalized.includes('pillbox') || normalized.includes('פילבוקס') || normalized.includes('шляпка_таблетка')) return 'pillbox_hats';
  if (normalized.includes('cloche') || normalized.includes('קלוש') || normalized.includes('клош')) return 'cloche_hats';
  if (normalized.includes('boater') || normalized.includes('בואטר') || normalized.includes('канотье')) return 'boater_hats';
  if (normalized.includes('sun_hat') || normalized.includes('sunhat') || normalized.includes('floppy_hat') || normalized.includes('floppy') || normalized.includes('straw_hat') || normalized.includes('beach_hat') || normalized.includes('wide_brim') || normalized.includes('כובע_שמש') || normalized.includes('כובע_קש') || normalized.includes('שוליים_רחבים') || normalized.includes('соломенная_шляпа')) return 'sun_hats';
  if (normalized.includes('sun_visor') || normalized === 'visor' || normalized.includes('visors') || normalized.includes('מצחיית_שמש') || normalized.includes('козырек')) return 'visors';
  if (normalized.includes('bucket_hat') || normalized.includes('כובע_דלי') || normalized.includes('כובע_טמבל') || normalized.includes('панама')) return 'bucket_hats';
  if (normalized.includes('beret') || normalized.includes('ברט') || normalized.includes('берет')) return 'berets';
  if (normalized.includes('headband') || normalized.includes('hairband') || normalized.includes('turban_headband') || normalized.includes('קשת') || normalized.includes('סרט_ראש') || normalized.includes('ободок')) return 'headbands';
  if (normalized.includes('hair_scarf') || normalized.includes('head_scarf') || normalized.includes('headscarf') || normalized.includes('headwrap') || normalized.includes('מטפחת_ראש')) return 'hair_scarves';
  if (normalized.includes('garter_belt') || normalized.includes('suspender_belt') || normalized.includes('thigh_garter') || normalized.includes('bridal_garter') || normalized.includes('garter') || normalized.includes('חגורת_ביריות') || normalized.includes('ביריות') || normalized.includes('בירית') || normalized.includes('пояс_для_чулок') || normalized.includes('подвязк')) return 'garter_belts';
  if (normalized.includes('fishnet') || normalized.includes('גרביוני_רשת') || normalized.includes('колготки_в_сетку')) return 'fishnet_tights';
  if (normalized.includes('leg_warmer') || normalized.includes('חותלות') || normalized.includes('гетры')) return 'leg_warmers';
  if (normalized.includes('thigh_high_stocking') || normalized.includes('stocking') || normalized.includes('stay_up') || normalized.includes('hold_up') || normalized.includes('גרבי_ירך') || normalized.includes('גרביוני_ירך') || normalized.includes('чулки')) return 'stockings';
  if (normalized.includes('pantyhose') || normalized.includes('tights') || normalized.includes('גרביונים') || normalized.includes('колготки')) return 'tights';

  if (normalized.includes('headwear') || normalized.includes('hat') || (normalized.includes('cap') && !normalized.includes('cape')) || normalized.includes('beanie') || normalized.includes('כובע') || normalized.includes('כובעים') || normalized.includes('головн_убор') || normalized.includes('шапк') || normalized.includes('шляп') || normalized.includes('قبعة') || normalized.includes('hut') || normalized.includes('mütze') || normalized.includes('sombrero') || normalized.includes('gorra') || normalized.includes('chapeau') || normalized.includes('cappello') || normalized.includes('chapéu') || normalized.includes('टोपी') || normalized.includes('帽子')) return 'headwear';
  const hasCoreClothingInRaw =
    normalized.includes('coat') ||
    normalized.includes('overcoat') ||
    normalized.includes('trench') ||
    normalized.includes('parka') ||
    normalized.includes('מעיל') ||
    normalized.includes('пальто') ||
    normalized.includes('jacket') ||
    normalized.includes('זקט') ||
    normalized.includes('גקט') ||
    normalized.includes('куртк') ||
    normalized.includes('blazer') ||
    normalized.includes('בלייזר') ||
    normalized.includes('cardigan') ||
    normalized.includes('קרדיגן') ||
    normalized.includes('dress') ||
    normalized.includes('שמלה') ||
    normalized.includes('שמלת') ||
    normalized.includes('плать') ||
    normalized.includes('pant') ||
    normalized.includes('trouser') ||
    normalized.includes('מכנסי') ||
    normalized.includes('מכנס') ||
    normalized.includes('skirt') ||
    normalized.includes('חצאית') ||
    normalized.includes('юбк') ||
    normalized.includes('top') ||
    normalized.includes('shirt') ||
    normalized.includes('חולצ');

  if (!hasCoreClothingInRaw && (normalized.includes('belt') || normalized.includes('חגורה') || normalized.includes('חגורות') || normalized.includes('ремень') || normalized.includes('ремни') || normalized.includes('пояс') || normalized.includes('حزام') || normalized.includes('gürtel') || normalized.includes('cintur') || normalized.includes('ceinture') || normalized.includes('cinto') || normalized.includes('बेल्ट') || normalized.includes('ベルト') || normalized.includes('腰带'))) return 'belts';
  if (normalized.includes('glove') || normalized.includes('כפפה') || normalized.includes('כפפות') || normalized.includes('перчат') || normalized.includes('варежк') || normalized.includes('قفاز') || normalized.includes('handschuh') || normalized.includes('guante') || normalized.includes('gant') || normalized.includes('guanti') || normalized.includes('luva') || normalized.includes('दस्ताने') || normalized.includes('手袋') || normalized.includes('手套')) return 'gloves';
  if (normalized.includes('scarf') || normalized.includes('wrap') || normalized.includes('צעיף') || normalized.includes('צעיפים') || normalized.includes('шарф') || normalized.includes('платок') || normalized.includes('وشاح') || normalized.includes('schal') || normalized.includes('bufanda') || normalized.includes('écharpe') || normalized.includes('echarpe') || normalized.includes('sciarpa') || normalized.includes('cachecol') || normalized.includes('स्कार्फ') || normalized.includes('スカーフ') || normalized.includes('围巾')) return 'scarves_and_wraps';
  if (normalized.includes('sock') || normalized.includes('hosiery') || normalized.includes('tight') || normalized.includes('גרבי') || normalized.includes('גרב') || normalized.includes('колгот')) return 'hosiery_and_socks';
  if (
    normalized.includes('sunglass') ||
    normalized.includes('glasses') ||
    normalized.includes('eyewear') ||
    normalized === 'glass' ||
    normalized.includes('משקפי') ||
    normalized.includes('משקפ') ||
    normalized.includes('очки') ||
    normalized.includes('solbrill') ||
    normalized.includes('zonnebril') ||
    normalized.includes('brille') ||
    normalized.includes('lunette') ||
    normalized.includes('gafas') ||
    normalized.includes('lentes') ||
    normalized.includes('occhiali') ||
    normalized.includes('óculos') ||
    normalized.includes('oculos') ||
    normalized.includes('نظار') ||
    normalized.includes('सनग्लास') ||
    normalized.includes('चश्मा') ||
    normalized.includes('चश्म') ||
    normalized.includes('サングラス') ||
    normalized.includes('メガネ') ||
    normalized.includes('眼鏡') ||
    normalized.includes('太阳镜') ||
    normalized.includes('眼镜') ||
    normalized.includes('墨镜')
  ) return 'sunglasses';

  if (normalized.includes('soles') || normalized.includes('outsole') || normalized.includes('סוליה_חיצונית') || normalized.includes('подошв')) return 'soles_and_outsoles';
  if (normalized.includes('lifts') || normalized.includes('heel_stack') || normalized.includes('עקבים_והגבהה') || normalized.includes('каблук') || normalized.includes('набойк')) return 'heels_and_lifts';
  if (normalized.includes('midsole') || normalized.includes('cushioning') || normalized.includes('סוליית_אמצע') || normalized.includes('промежуточн_подошв')) return 'midsoles_and_cushioning';
  if (normalized.includes('insole') || normalized.includes('footbed') || normalized.includes('רפידה_פנימית') || normalized.includes('стельк')) return 'insoles_and_footbeds';
  if (normalized.includes('lace') || normalized.includes('fastener') || normalized.includes('שרוכים') || normalized.includes('אבזם') || normalized.includes('шнурки') || normalized.includes('застежк')) return 'laces_and_fasteners';
  if (normalized.includes('eyelet') || normalized.includes('grommet') || normalized.includes('לולאות') || normalized.includes('люверс')) return 'eyelets_and_grommets';
  if (normalized.includes('vamp') || normalized.includes('upper') || normalized.includes('חלקי_גפה') || normalized.includes('верх_обуви')) return 'vamps_and_uppers';

  if (
    normalized.includes('combat_boot') ||
    normalized.includes('boot') ||
    normalized.includes('מגפ') ||
    normalized.includes('ботин') ||
    normalized.includes('сапог') ||
    normalized.includes('stiefel') ||
    normalized.includes('bota') ||
    normalized.includes('botte') ||
    normalized.includes('stival') ||
    normalized.includes('جزمة') ||
    normalized.includes('बूट') ||
    normalized.includes('ブーツ') ||
    normalized.includes('靴子')
  ) return 'boots';
  if (
    normalized.includes('sandal') ||
    normalized.includes('סנדל') ||
    normalized.includes('сандал') ||
    normalized.includes('босоножк') ||
    normalized.includes('صندل') ||
    normalized.includes('सैंडल') ||
    normalized.includes('サンダル') ||
    normalized.includes('凉鞋')
  ) return 'sandals';
  // Women's Footwear (before generic flat/heel/boot/clog fallbacks)
  if (normalized.includes('ballet_flat') || normalized.includes('ballerina') || normalized.includes('נעלי_בובה') || normalized.includes('נעלי_בלט') || normalized.includes('балетки')) return 'ballet_flats';
  if (normalized.includes('mary_jane') || normalized.includes('מרי_גיין')) return 'mary_janes';
  if (normalized.includes('slingback') || normalized.includes('סלינגבק')) return 'slingbacks';
  if (normalized.includes('kitten_heel')) return 'kitten_heels';
  if (normalized.includes('platform_heel') || normalized.includes('platform_pump')) return 'platform_heels';
  if (normalized.includes('wedge') || normalized.includes('וודג')) return 'wedges';
  if (normalized.includes('espadrille') || normalized.includes('אספדריל') || normalized.includes('эспадрильи')) return 'espadrilles';
  if (normalized.includes('thigh_high_boot') || normalized.includes('over_the_knee_boot') || normalized.includes('מגפיים_מעל_הברך')) return 'thigh_high_boots';
  if (normalized.includes('knee_high_boot') || normalized.includes('מגפיים_עד_הברך')) return 'knee_high_boots';
  if (normalized.includes('mule') || normalized.includes('מיולס') || normalized.includes('мюли')) return 'mules';

  if (normalized.includes('clog') || normalized.includes('slide') || normalized.includes('flopper') || normalized.includes('flip_flop') || normalized.includes('כפכפ') || normalized.includes('קבקב')) return 'clogs';
  if (
    normalized.includes('sneaker') ||
    normalized.includes('runner') ||
    normalized.includes('trainer') ||
    normalized.includes('high_top') ||
    normalized.includes('low_top') ||
    normalized.includes('סניקרס') ||
    normalized.includes('кроссов') ||
    normalized.includes('кеды') ||
    normalized.includes('سنيكرز') ||
    normalized.includes('turnschuh') ||
    normalized.includes('zapatillas') ||
    normalized.includes('baskets') ||
    normalized.includes('tênis') ||
    normalized.includes('tenis') ||
    normalized.includes('स्नीकर्स') ||
    normalized.includes('スニーカー') ||
    normalized.includes('运动鞋') ||
    ((normalized.includes('נעלי') || normalized.includes('shoe') || normalized.includes('обув')) && (normalized.includes('ספורט') || normalized.includes('sport')))
  ) return 'sneakers';
  if (normalized.includes('heel') || normalized.includes('pump') || normalized.includes('stiletto') || normalized.includes('עקב') || normalized.includes('каблук') || normalized.includes('كعب') || normalized.includes('tacón') || normalized.includes('tacon') || normalized.includes('talon') || normalized.includes('tacco') || normalized.includes('salto') || normalized.includes('कील') || normalized.includes('ヒール') || normalized.includes('高跟鞋')) return 'heels';
  if (normalized.includes('flat') || (normalized.includes('שטוחות') && (normalized.includes('נעלי') || normalized.includes('shoe'))) || normalized.includes('балетк')) return 'flats';
  if (normalized.includes('slipper') || normalized.includes('נעלי_בית') || normalized.includes('тапоч') || ((normalized.includes('נעלי') || normalized.includes('shoe')) && normalized.includes('בית'))) return 'slippers';
  if (
    normalized.includes('loafer') ||
    normalized.includes('לופר') ||
    normalized.includes('מוקסין') ||
    normalized.includes('лофер') ||
    normalized.includes('мокасин') ||
    normalized.includes('لوفر') ||
    normalized.includes('موكاسين') ||
    normalized.includes('mocas') ||
    normalized.includes('mocass') ||
    normalized.includes('लोफर्स') ||
    normalized.includes('ローファー') ||
    normalized.includes('乐福鞋')
  ) return 'loafers';
  if (normalized.includes('double_monk') || normalized.includes('דאבל_מאנק') || normalized.includes('monk_strap') || normalized.includes('מאנק')) return 'dress_shoes';
  if (normalized.includes('oxford') || normalized.includes('אוקספורד')) return 'oxfords';
  if (normalized.includes('derby') || normalized.includes('דרבי')) return 'dress_shoes';
  if (normalized.includes('brogue') || normalized.includes('ברוג')) return 'dress_shoes';
  if (
    normalized.includes('dress_shoe') ||
    normalized.includes('נעלי_אלגנט') ||
    normalized.includes('נעלי_עור') ||
    normalized.includes('туфли') ||
    normalized.includes('классическ_обув') ||
    ((normalized.includes('נעלי') || normalized.includes('shoe') || normalized.includes('обув')) && (normalized.includes('אלגנט') || normalized.includes('dress') || normalized.includes('business') || normalized.includes('formal')))
  ) return 'dress_shoes';
  if (
    normalized.includes('casual_shoe') ||
    normalized.includes('נעלי_קזואל') ||
    normalized.includes('נעלי_יומיומ') ||
    ((normalized.includes('נעלי') || normalized.includes('shoe') || normalized.includes('обув')) && (normalized.includes('קזואל') || normalized.includes('יומיומ') || normalized.includes('casual')))
  ) return 'casual_shoes';
  if (normalized.includes('solid') && (normalized.includes('shoe') || normalized.includes('נעלי') || normalized.includes('обув'))) return 'shoes';
  if (normalized.includes('shoe') || normalized.includes('נעלי') || normalized.includes('обув')) return 'shoes';

  if (normalized.includes('overcoat') || normalized.includes('coat') || normalized.includes('parka') || normalized.includes('מעיל') || normalized.includes('пальто') || normalized.includes('плащ') || normalized.includes('معطف') || normalized.includes('mantel') || normalized.includes('abrigo') || normalized.includes('manteau') || normalized.includes('cappotto') || normalized.includes('casaco') || normalized.includes('कोट') || normalized.includes('コート') || normalized.includes('大衣')) return 'coats';
  if (normalized.includes('jacket') || normalized.includes('bomber') || normalized.includes('moto') || normalized.includes('זקט') || normalized.includes('куртк') || normalized.includes('جاكيت') || normalized.includes('سترة') || normalized.includes('jacke') || normalized.includes('chaqueta') || normalized.includes('veste') || normalized.includes('giacca') || normalized.includes('jaqueta') || normalized.includes('जैकेट') || normalized.includes('ジャケット') || normalized.includes('夹克')) return 'jackets';
  if (normalized.includes('performance_gear') || normalized.includes('windbreaker') || normalized.includes('ביגוד_טכני') || normalized.includes('ветров')) return 'performance_gear';
  if (normalized === 'suit' || normalized === 'suits' || normalized.includes('business_suit')) return 'suit';
  if (normalized.includes('polo_shirt') || normalized.includes('polo') || normalized.includes('פולו') || normalized.includes('поло')) return 'polo_shirt';
  if (normalized.includes('blazer') || normalized.includes('בלייזר') || normalized.includes('пиджак') || normalized.includes('блейзер')) return 'blazers';
  if (normalized.includes('vest') || normalized.includes('waistcoat') || normalized.includes('gilet') || normalized.includes('ווסט') || normalized.includes('жилет')) return 'vests';
  if (normalized.includes('cape') || normalized.includes('poncho') || normalized.includes('שכמי') || normalized.includes('פונצו') || normalized.includes('пончо')) return 'capes_and_ponchos';
  if (normalized.includes('shrug') || normalized.includes('bolero') || normalized.includes('עליונית_קצרה') || normalized.includes('болеро')) return 'shrugs';

  // Women's Tops & Intimates (before generic shirt/top fallbacks)
  if (normalized.includes('bralette') || normalized.includes('bra_top') || normalized.includes('lace_bra') || normalized.includes('sports_bra') || normalized.includes('ברלט') || normalized.includes('חזיית_ברלט') || normalized.includes('бралетт')) return 'bralettes';
  if (normalized.includes('crop_top') || normalized.includes('cropped_top') || normalized.includes('belly_top') || normalized.includes('חולצת_בטן') || normalized.includes('קרופ_טופ') || normalized.includes('кроп_топ')) return 'crop_tops';
  if (normalized.includes('corset') || normalized.includes('bustier') || normalized.includes('מחוך') || normalized.includes('בוסטייה') || normalized.includes('корсет') || normalized.includes('бюстье')) return 'corsets_and_bustiers';
  if (normalized.includes('tube_top') || normalized.includes('bandeau') || normalized.includes('טופ_צינור') || normalized.includes('בנדו') || normalized.includes('топ_бандо')) return 'tube_tops';
  if (normalized.includes('bodysuit') || normalized.includes('בגד_גוף') || normalized.includes('боди')) return 'bodysuits';
  if (normalized.includes('peplum_top') || normalized.includes('חולצת_פפלום')) return 'peplum_tops';
  if (normalized.includes('halter_top') || normalized.includes('גופיית_קולר') || normalized.includes('חולצת_קולר')) return 'halter_tops';
  if (normalized.includes('wrap_top') || normalized.includes('חולצת_מעטפת')) return 'wrap_tops';
  if (normalized.includes('off_shoulder_top') || normalized.includes('off_the_shoulder_top') || normalized.includes('חולצת_כתפיים_חשופות')) return 'off_shoulder_tops';
  if (normalized.includes('kimono_cardigan') || normalized.includes('kimono_jacket') || normalized.includes('קימונו_קרדיגן')) return 'kimono_cardigans';
  if (normalized.includes('camisole') || normalized.includes('cami_top') || normalized.includes('קמיסול') || normalized.includes('גופיית_סאטן')) return 'camisoles';
  if (normalized.includes('lingerie') || normalized.includes('babydoll') || normalized.includes('chemise') || normalized.includes('teddy') || normalized.includes('הלבשה_תחתונה')) return 'lingerie';
  if (normalized.includes('shapewear') || normalized.includes('מחטב')) return 'shapewear';
  if (normalized.includes('underslip') || normalized.includes('half_slip') || normalized.includes('full_slip')) return 'slips';

  if (normalized.includes('sweatshirt') || normalized.includes('hoodie') || normalized.includes('fleece') || normalized.includes('סווטשירט') || normalized.includes('קפוצ') || normalized.includes('худи') || normalized.includes('толстовк')) return 'sweatshirts';
  if (normalized.includes('tailored_shirt') || normalized.includes('button_down') || normalized.includes('oxford_shirt') || normalized.includes('dress_shirt') || normalized.includes('מכופתרת') || normalized.includes('חולצה') || normalized.includes('рубашк') || normalized.includes('قميص') || normalized.includes('hemd') || normalized.includes('camisa') || normalized.includes('chemise') || normalized.includes('camicia') || normalized.includes('overhemd') || normalized.includes('शर्ट') || normalized.includes('シャツ') || normalized.includes('衬衫') || normalized === 'shirt' || normalized === 'shirts' || normalized === 'top' || normalized === 'tops') return 'tailored_shirts';
  if (normalized.includes('knitwear') || normalized.includes('sweater') || normalized.includes('cardigan') || normalized.includes('pullover') || normalized.includes('סריג') || normalized.includes('סוודר') || normalized.includes('трикотаж') || normalized.includes('свитер') || normalized.includes('كنزة') || normalized.includes('suéter') || normalized.includes('sueter') || normalized.includes('pull') || normalized.includes('maglione') || normalized.includes('trui') || normalized.includes('स्वेटर') || normalized.includes('セーター') || normalized.includes('毛衣')) return 'knitwear';
  if (normalized.includes('t_shirt') || normalized.includes('tshirt') || normalized.includes('t-shirt') || normalized.includes('tee') || normalized.includes('חולצת_טי') || normalized.includes('טישירט') || normalized.includes('футболк') || normalized.includes('تيشيرت') || normalized.includes('t_शर्ट') || normalized.includes('tシャツ') || normalized.includes('t恤')) return 't_shirts';
  if (normalized.includes('blouse') || normalized.includes('בלוזה') || normalized.includes('блузк') || normalized.includes('بلوزة') || normalized.includes('bluse') || normalized.includes('blusa') || normalized.includes('chemisier') || normalized.includes('camicetta') || normalized.includes('ब्लाउज') || normalized.includes('ブラウス')) return 'blouses';
  if (normalized.includes('tank_top') || normalized.includes('tank') || normalized.includes('camisole') || normalized.includes('גופיי') || normalized.includes('גופיה') || normalized.includes('майк')) return 'tank_tops';
  if (normalized.includes('tunic') || normalized.includes('טוניק') || normalized.includes('туник')) return 'tunics';

  // Women's Bottoms & One-Pieces (before generic shorts/pants/dress fallbacks)
  if (normalized.includes('skort') || normalized.includes('חצאית_מכנס') || normalized.includes('юбка_шорты')) return 'skorts';
  if (normalized.includes('culotte') || normalized.includes('קולוט') || normalized.includes('кюлоты')) return 'culottes';
  if (normalized.includes('palazzo') || normalized.includes('פלאצו') || normalized.includes('палаццо')) return 'palazzo_pants';
  if (normalized.includes('biker_short') || normalized.includes('bike_short') || normalized.includes('cycling_short') || normalized.includes('טייץ_קצר') || normalized.includes('велосипедки')) return 'biker_shorts';
  if (normalized.includes('high_waisted_short') || normalized.includes('high_rise_short')) return 'high_waisted_shorts';
  if (normalized.includes('sarong') || normalized.includes('pareo') || normalized.includes('סרונג') || normalized.includes('פראו')) return 'sarongs';
  if (normalized.includes('playsuit') || normalized.includes('אוברול_קצר')) return 'playsuits';
  if (normalized.includes('pinafore') || normalized.includes('שמלת_סרפן')) return 'pinafore_dresses';

  if (
    normalized.includes('cargo') ||
    normalized.includes('דגמח') ||
    normalized.includes('דגמ״ח') ||
    normalized.includes('דגמ"ח') ||
    normalized.includes('карго')
  ) return 'cargo_pants';
  if (normalized.includes('shorts') || normalized.includes('short') || normalized.includes('קצרים') || normalized.includes('שורט') || normalized.includes('шорты')) return 'shorts';
  if (
    normalized.includes('trouser') ||
    normalized.includes('chino') ||
    normalized.includes('pants') ||
    normalized.includes('pant') ||
    normalized.includes('מכנסי') ||
    normalized.includes('מכנס') ||
    normalized.includes('брюк') ||
    normalized.includes('штаны') ||
    normalized.includes('بنطال') ||
    normalized.includes('بنطلون') ||
    normalized.includes('سروال') ||
    normalized.includes('hose') ||
    normalized.includes('hosen') ||
    normalized.includes('pantalon') ||
    normalized.includes('calca') ||
    normalized.includes('calça') ||
    normalized.includes('broek') ||
    normalized.includes('पतलून') ||
    normalized.includes('पैंट') ||
    normalized.includes('ズボン') ||
    normalized.includes('パンツ') ||
    normalized.includes('裤子') ||
    normalized.includes('长裤')
  ) return 'trousers';
  if (normalized.includes('jeans') || normalized.includes('jean') || normalized.includes('denim') || normalized.includes('גינס') || normalized.includes('ג׳ינס') || normalized.includes('джинс')) return 'jeans';
  if (normalized.includes('legging') || normalized.includes('טייץ') || normalized.includes('легинс')) return 'leggings';
  if (normalized.includes('sweatpants') || normalized.includes('jogger') || normalized.includes('אימונית') || normalized.includes('טרניניג') || normalized.includes('джоггер')) return 'sweatpants';
  if (normalized.includes('jumpsuit') || normalized.includes('romper') || normalized.includes('אוברול') || normalized.includes('комбинезон') || normalized.includes('ромпер')) return 'jumpsuits_and_rompers';
  if (normalized.includes('overall') || normalized.includes('dungaree') || normalized.includes('סרבל') || normalized.includes('полукомбинезон')) return 'overalls';

  if (normalized.includes('pleated_skirt') || normalized.includes('pleated skirt') || normalized.includes('pleated') || normalized.includes('פליסה') || normalized.includes('плиссирован') || normalized.includes('كسرات') || normalized.includes('plisada') || normalized.includes('plissée') || normalized.includes('plissee')) return 'pleated_skirt';
  if (normalized.includes('a_line_skirt') || ((normalized.includes('a-line') || normalized.includes('a_line') || normalized.includes('קו_a') || normalized.includes('трапец')) && !normalized.includes('dress') && !normalized.includes('gown') && !normalized.includes('שמל') && !normalized.includes('плать'))) return 'a_line_skirt';
  if (normalized.includes('pencil_skirt') || normalized.includes('עיפרון')) return 'pencil_skirt';
  if (normalized.includes('mini_skirt') || normalized.includes('חצאית_מיני')) return 'mini_skirt';
  if (normalized.includes('midi_skirt') || normalized.includes('חצאית_מידי')) return 'midi_skirt';
  if (normalized.includes('maxi_skirt') || normalized.includes('חצאית_מקסי')) return 'maxi_skirt';
  if (
    normalized.includes('skirt') ||
    normalized.includes('חצאית') ||
    normalized.includes('חצאיות') ||
    normalized.includes('юбк') ||
    normalized.includes('تنورة') ||
    normalized.includes('falda') ||
    normalized.includes('jupe') ||
    normalized.includes('gonna') ||
    normalized.includes('saia') ||
    normalized.includes('rok') ||
    normalized.includes('स्कर्ट') ||
    normalized.includes('スカート') ||
    normalized.includes('半身裙') ||
    normalized.includes('短裙')
  ) return 'skirts';
  if (normalized.includes('ball_gown') || normalized.includes('ballgown') || normalized.includes('prom_dress') || normalized.includes('quinceanera') || normalized.includes('quinceañera') || normalized.includes('שמלת_נשף') || normalized.includes('שמלות_נשף') || normalized.includes('бальн_плать')) return 'ball_gowns';
  if (normalized.includes('mermaid') || normalized.includes('fishtail') || normalized.includes('trumpet_dress') || normalized.includes('שמלת_בת_ים')) return 'mermaid_dresses';
  if (normalized.includes('evening_dress') || normalized.includes('evening_gown') || normalized.includes('formal_gown') || normalized.includes('gown') || normalized.includes('שמלת_ערב') || normalized.includes('שמלות_ערב') || normalized.includes('вечерн_плать')) return 'evening_dresses';
  if (normalized.includes('fit_and_flare') || normalized.includes('fit_&_flare') || normalized.includes('fit__flare') || normalized.includes('fit_flare') || normalized.includes('skater_dress') || normalized.includes('שמלה_מתרחבת')) return 'fit_and_flare_dresses';
  if (normalized.includes('a_line_dress') || normalized.includes('a-line_dress') || normalized.includes('aline_dress') || normalized.includes('שמלת_גזרת_a')) return 'a_line_dresses';
  if (normalized.includes('empire_dress') || normalized.includes('empire_waist') || normalized.includes('שמלת_אמפייר')) return 'empire_dresses';
  if (normalized.includes('bodycon') || normalized.includes('שמלת_בודיקון')) return 'bodycon_dresses';
  if (normalized.includes('sheath_dress') || normalized.includes('column_dress') || normalized.includes('pencil_dress') || normalized.includes('שמלה_ישרה')) return 'sheath_dresses';
  if (normalized.includes('shirt_dress') || normalized.includes('שמלת_חולצה')) return 'shirt_dresses';
  if (normalized.includes('slip_dress') || normalized.includes('שמלת_סליפ')) return 'slip_dresses';
  if (normalized.includes('cocktail_dress') || normalized.includes('שמלת_קוקטייל')) return 'cocktail_dresses';
  if (normalized.includes('mini_dress') || normalized.includes('מיני') || normalized.includes('мини_плать')) return 'mini_dresses';
  if (normalized.includes('maxi_dress') || normalized.includes('מקסי') || normalized.includes('макси_плать')) return 'maxi_dresses';
  if (normalized.includes('midi_dress') || normalized.includes('מידי') || normalized.includes('миди_плать')) return 'midi_dresses';
  if (normalized.includes('sundress') || normalized.includes('שמלת_קיץ') || normalized.includes('сарафан')) return 'sundresses';
  if (normalized.includes('wrap_dress') || normalized.includes('מעטפת') || normalized.includes('платье_с_запах')) return 'wrap_dresses';
  if (normalized.includes('dress') || normalized.includes('שמלה') || normalized.includes('плать')) return 'midi_dresses';

  if (normalized === 'clutches' || normalized === 'clutch' || normalized.includes('קלאץ')) return 'clutch';
  if (normalized === 'handbags' || normalized === 'handbag' || normalized.includes('תיק_יד')) return 'handbag';
  if (normalized === 'totes' || normalized === 'tote' || normalized === 'tote_bags' || normalized === 'tote_bag' || normalized === 'tote bag') return 'basket_bag';

  return normalized;
};

export const canonicalCategoryForSubCategory = (raw) => {
  const canonical = canonicalSubCategoryKey(raw);
  if (!canonical) return null;
  const baseKeys = new Set([
    't_shirts', 'tailored_shirts', 'polo_shirt', 'blouses', 'tank_tops', 'tunics', 'kurta', 'guayabera',
    'bralettes', 'crop_tops', 'corsets_and_bustiers', 'camisoles', 'tube_tops', 'bodysuits',
    'peplum_tops', 'halter_tops', 'wrap_tops', 'off_shoulder_tops',
  ]);
  const midKeys = new Set(['sweatshirts', 'knitwear', 'vests', 'kimono_cardigans']);
  const bottomKeys = new Set([
    'jeans', 'trousers', 'cargo_pants', 'shorts', 'sweatpants', 'leggings',
    'skorts', 'culottes', 'palazzo_pants', 'biker_shorts', 'high_waisted_shorts', 'sarongs',
    'skirts', 'pleated_skirt', 'a_line_skirt', 'pencil_skirt', 'mini_skirt', 'midi_skirt', 'maxi_skirt',
    'dhoti', 'salwar',
  ]);
  const outerShellKeys = new Set(['coats', 'jackets', 'blazers', 'capes_and_ponchos', 'shrugs', 'performance_gear']);
  const fullBodyKeys = new Set([
    'dress', 'dresses', 'ball_gowns', 'mermaid_dresses', 'a_line_dresses',
    'fit_and_flare_dresses', 'empire_dresses', 'bodycon_dresses', 'sheath_dresses',
    'shirt_dresses', 'slip_dresses', 'cocktail_dresses', 'pinafore_dresses', 'playsuits',
    'midi_dresses', 'mini_dresses', 'maxi_dresses',
    'evening_dresses', 'sundresses', 'wrap_dresses', 'suit', 'jumpsuits_and_rompers',
    'overalls', 'cultural_traditional', 'galabiya', 'kaftan', 'thobe', 'abaya',
    'sherwani', 'sari', 'lehenga', 'hanbok', 'kimono', 'dirndl',
  ]);
  const footwearKeys = new Set([
    'shoes', 'sneakers', 'boots', 'sandals', 'heels', 'flats',
    'ballet_flats', 'mary_janes', 'mules', 'slingbacks', 'wedges', 'espadrilles',
    'kitten_heels', 'platform_heels', 'thigh_high_boots', 'knee_high_boots',
    'slippers', 'loafers', 'oxfords', 'oxford_shoes', 'dress_shoes', 'casual_shoes', 'clogs',
  ]);
  const underwearKeys = new Set(['lingerie', 'shapewear', 'slips']);
  const accessoryKeys = new Set([
    'bags', 'belts', 'headwear', 'scarves_and_wraps', 'gloves', 'jewelry',
    'sunglasses', 'wallets', 'ties', 'socks', 'stockings', 'tights', 'fishnet_tights',
    'leg_warmers', 'garter_belts', 'handbag', 'clutch',
    'basket_bag', 'basket_bags', 'small_goods', 'hosiery_and_socks',
    'necklaces', 'earrings', 'bracelets_and_bangles', 'rings', 'watches',
    'brooches_and_pins', 'body_jewelry',
    'fascinators', 'pillbox_hats', 'cloche_hats', 'boater_hats', 'sun_hats',
    'visors', 'bucket_hats', 'berets', 'headbands', 'hair_scarves',
    'kippah', 'keffiyeh', 'turban', 'hijab', 'mitpachat', 'shtreimel', 'tarboush', 'rumal',
  ]);

  if (baseKeys.has(canonical)) return 'Base Layer';
  if (midKeys.has(canonical)) return 'Mid Layer';
  if (bottomKeys.has(canonical)) return 'Bottom';
  if (outerShellKeys.has(canonical)) return 'Outer Layer / Shell';
  if (fullBodyKeys.has(canonical)) return 'Full Body';
  if (footwearKeys.has(canonical)) return 'Footwear';
  if (underwearKeys.has(canonical)) return 'Underwear';
  if (accessoryKeys.has(canonical)) return 'Accessories';
  return null;
};

const SUBCATEGORY_DISPLAY_FALLBACKS = {
  ball_gowns: 'Ball Gowns',
  mermaid_dresses: 'Mermaid Dresses',
  a_line_dresses: 'A-Line Dresses',
  fit_and_flare_dresses: 'Fit & Flare Dresses',
  empire_dresses: 'Empire Dresses',
  bodycon_dresses: 'Bodycon Dresses',
  sheath_dresses: 'Sheath Dresses',
  shirt_dresses: 'Shirt Dresses',
  slip_dresses: 'Slip Dresses',
  cocktail_dresses: 'Cocktail Dresses',
  evening_dresses: 'Evening Gowns',
  bralettes: 'Bralettes',
  crop_tops: 'Crop Tops',
  corsets_and_bustiers: 'Corsets & Bustiers',
  camisoles: 'Camisoles',
  tube_tops: 'Tube Tops',
  bodysuits: 'Bodysuits',
  peplum_tops: 'Peplum Tops',
  halter_tops: 'Halter Tops',
  wrap_tops: 'Wrap Tops',
  off_shoulder_tops: 'Off-Shoulder Tops',
  kimono_cardigans: 'Kimono Cardigans',
  lingerie: 'Lingerie',
  shapewear: 'Shapewear',
  slips: 'Slips',
  garter_belts: 'Garter Belts',
  stockings: 'Stockings',
  fishnet_tights: 'Fishnet Tights',
  tights: 'Tights',
  leg_warmers: 'Leg Warmers',
  skorts: 'Skorts',
  culottes: 'Culottes',
  palazzo_pants: 'Palazzo Pants',
  biker_shorts: 'Biker Shorts',
  high_waisted_shorts: 'High-Waisted Shorts',
  sarongs: 'Sarongs',
  playsuits: 'Playsuits',
  pinafore_dresses: 'Pinafore Dresses',
  fascinators: 'Fascinators',
  pillbox_hats: 'Pillbox Hats',
  cloche_hats: 'Cloche Hats',
  boater_hats: 'Boater Hats',
  sun_hats: 'Sun Hats',
  visors: 'Sun Visors',
  bucket_hats: 'Bucket Hats',
  berets: 'Berets',
  headbands: 'Headbands',
  hair_scarves: 'Hair Scarves',
  ballet_flats: 'Ballet Flats',
  mary_janes: 'Mary Janes',
  mules: 'Mules',
  slingbacks: 'Slingbacks',
  wedges: 'Wedges',
  espadrilles: 'Espadrilles',
  kitten_heels: 'Kitten Heels',
  platform_heels: 'Platform Heels',
  thigh_high_boots: 'Thigh-High Boots',
  knee_high_boots: 'Knee-High Boots',
};

export const labelForSubCategory = (raw, t) => {
  if (!raw) return '';
  let canonical = canonicalSubCategoryKey(raw);
  if (canonical === 'other') {
    return t('stats.unknownSubcategory', { defaultValue: 'Other' });
  }
  if (canonical === 'oxford_shoes') canonical = 'oxfords';
  const key = `taxonomy.sub_category.${canonical}`;
  const translated = fallback(t, key, '');
  if (translated && translated !== key) return translated;
  const itemTypeFallback = fallback(t, `taxonomy.item_type.${canonical}`, '');
  if (itemTypeFallback && itemTypeFallback !== `taxonomy.item_type.${canonical}`) return itemTypeFallback;
  if (canonical === 'oxfords') {
    const alt = fallback(t, 'taxonomy.item_type.oxford_shoes', '');
    if (alt && alt !== 'taxonomy.item_type.oxford_shoes') return alt;
  }
  return fallback(t, key, SUBCATEGORY_DISPLAY_FALLBACKS[canonical] || raw);
};

export const labelForItemType = (raw, t) => {
  if (!raw) return '';
  const slug = itemSlug(raw);
  if (!slug) return raw;
  let val = fallback(t, `taxonomy.item_type.${slug}`, null);
  if (val) return val;
  val = fallback(t, `taxonomy.sub_category.${slug}`, null);
  if (val) return val;
  val = fallback(t, `taxonomy.subcategories.${slug}`, null);
  if (val) return val;
  if (slug === 'pants' || slug === 'pant' || slug === 'trousers' || slug === 'trouser') {
    val = fallback(t, 'taxonomy.sub_category.trousers', null);
    if (val) return val;
    val = fallback(t, 'taxonomy.categories.bottom', null);
    if (val) return val;
  }
  return fallback(t, `taxonomy.item_type.${slug}`, raw);
};

export const canonicalMaterialKey = (raw) => {
  if (!raw) return '';
  const rawStr = String(raw).trim().toLowerCase();

  // Chinese / Japanese / Arabic / multilingual leather detection
  if (rawStr === '革' || rawStr === '皮革' || rawStr === '皮' || rawStr.includes('革')) return 'leather';
  if (
    rawStr.includes('leather') ||
    rawStr.includes('עור') ||
    rawStr.includes('جلد') ||
    rawStr.includes('leder') ||
    rawStr.includes('cuir') ||
    rawStr.includes('cuero') ||
    rawStr.includes('couro') ||
    rawStr.includes('pelle') ||
    rawStr.includes('кожа') ||
    rawStr.includes('चमड़ा') ||
    rawStr.includes('cowhide')
  ) {
    if (rawStr.includes('oxblood') || rawStr.includes('cordovan') || rawStr.includes('בורדו')) return 'oxblood';
    return 'leather';
  }

  const normalized = rawStr
    .replace(/['’`]/g, '')
    .replace(/[\s\/\-]+/g, '_')
    .replace(/[^a-z0-9_א-תа-яё]/g, '');

  if (normalized === 'acrylic') return 'acrylic';
  if (normalized === 'brocade') return 'brocade';
  if (normalized === 'burlap') return 'burlap';
  if (normalized === 'canvas') return 'canvas';
  if (normalized === 'cashmere') return 'cashmere';
  if (normalized === 'chambray') return 'chambray';
  if (normalized === 'chiffon') return 'chiffon';
  if (normalized === 'copper') return 'copper';
  if (normalized === 'cotton') return 'cotton';
  if (normalized === 'denim') return 'denim';
  if (normalized === 'leather') return 'leather';
  if (normalized === 'linen') return 'linen';
  if (normalized === 'mesh') return 'mesh';
  if (normalized === 'nylon') return 'nylon';
  if (normalized === 'oxblood') return 'oxblood';
  if (normalized === 'polyester') return 'polyester';
  if (normalized === 'rayon') return 'rayon';
  if (normalized === 'ripstop') return 'ripstop';
  if (normalized === 'satin') return 'satin';
  if (normalized === 'silk') return 'silk';
  if (normalized === 'spandex') return 'spandex';
  if (normalized === 'suede') return 'suede';
  if (normalized === 'velvet') return 'velvet';
  if (normalized === 'vinyl') return 'vinyl';
  if (normalized === 'wool') return 'wool';
  if (normalized === 'synthetic') return 'synthetic';

  if (normalized.includes('synthetic') || normalized.includes('סינתטי') || normalized.includes('סינטטי') || normalized.includes('синтетик') || rawStr.includes('اصطناعي') || rawStr.includes('synthetisch') || rawStr.includes('synthétique') || rawStr.includes('sintético') || rawStr.includes('sintetico') || rawStr.includes('синтетика') || rawStr.includes('合成')) return 'synthetic';
  if (normalized.includes('cotton') || normalized.includes('כותנה') || normalized.includes('хлопок') || rawStr.includes('قطن') || rawStr.includes('baumwolle') || rawStr.includes('coton') || rawStr.includes('algod') || rawStr.includes('綿') || rawStr.includes('棉')) return 'cotton';
  if (normalized.includes('linen') || normalized.includes('פשתן') || normalized.includes('лен') || normalized.includes('лён') || rawStr.includes('كتان') || rawStr.includes('leinen') || rawStr.includes('lin') || rawStr.includes('lino') || rawStr.includes('リネン') || rawStr.includes('亚麻')) return 'linen';
  
  if (normalized.includes('burlap') || normalized.includes('jute') || normalized.includes('יוטה') || normalized.includes('джут') || normalized.includes('мешковина')) return 'burlap';
  if (normalized.includes('canvas') || normalized.includes('קנבס') || normalized.includes('холст') || normalized.includes('канвас')) return 'canvas';
  
  if (normalized.includes('satin') || normalized.includes('סאטן') || normalized.includes('атлас')) return 'satin';
  if (normalized.includes('brocade') || normalized.includes('זהב') || normalized.includes('gold') || normalized.includes('פייטים') || normalized.includes('sequins') || normalized.includes('парча') || normalized.includes('блестки')) return 'brocade';
  if (normalized.includes('copper') || normalized.includes('metal') || normalized.includes('נחושת') || normalized.includes('מתכת') || normalized.includes('סיבים_מתכתיים') || normalized.includes('медь') || normalized.includes('металл')) return 'copper';
  
  if (normalized.includes('cashmere') || normalized.includes('קשמיר') || normalized.includes('кашемир')) return 'cashmere';
  if (normalized.includes('chiffon') || normalized.includes('שיפון') || normalized.includes('טול') || normalized.includes('tulle') || normalized.includes('шифон') || normalized.includes('тюль')) return 'chiffon';
  if (normalized.includes('velvet') || normalized.includes('קטיפה') || normalized.includes('barhat') || normalized.includes('бархат')) return 'velvet';
  
  if (normalized.includes('suede') || normalized.includes('זמש') || normalized.includes('замша')) return 'suede';
  if (normalized.includes('chambray') || normalized.includes('שמברה')) return 'chambray';
  if (normalized.includes('denim') || normalized.includes('דנים') || normalized.includes('ג\'ינס') || normalized.includes('גינס') || normalized.includes('jeans') || rawStr.includes('джинс') || rawStr.includes('デニム') || rawStr.includes('牛仔')) return 'denim';
  if (normalized.includes('nylon') || normalized.includes('ניילון') || normalized.includes('нейлон') || rawStr.includes('نايلون') || rawStr.includes('ナイロン') || rawStr.includes('锦纶')) return 'nylon';
  
  if (normalized.includes('mesh') || normalized.includes('רשת') || normalized.includes('сетка')) return 'mesh';
  if (normalized.includes('polyester') || normalized.includes('פוליאסטר') || normalized.includes('полиэстер') || rawStr.includes('بوليستر') || rawStr.includes('ポリエステル') || rawStr.includes('聚酯')) return 'polyester';
  if (normalized.includes('rayon') || normalized.includes('viscose') || normalized.includes('ויסקוזה') || normalized.includes('ראיון') || normalized.includes('вискоза') || normalized.includes('район')) return 'rayon';
  if (normalized.includes('spandex') || normalized.includes('elastane') || normalized.includes('lycra') || normalized.includes('אלסטן') || normalized.includes('ספנדקס') || normalized.includes('לייקרה') || normalized.includes('эластан') || normalized.includes('лайкра')) return 'spandex';
  if (normalized.includes('acrylic') || normalized.includes('אקריליק') || normalized.includes('акрил')) return 'acrylic';
  
  if (normalized.includes('vinyl') || normalized.includes('tarp') || normalized.includes('rubber') || normalized.includes('ויניל') || normalized.includes('ברזנט') || normalized.includes('גומי') || normalized.includes('резина')) return 'vinyl';
  if (normalized.includes('ripstop') || normalized.includes('ריפסטופ')) return 'ripstop';
  
  if (normalized.includes('wool') || normalized.includes('צמר') || normalized.includes('флис') || normalized.includes('твил') || normalized.includes('шерсть') || normalized.includes('פליז') || normalized.includes('טוויל') || normalized.includes('קצף') || normalized.includes('foam') || rawStr.includes('صوف') || rawStr.includes('laine') || rawStr.includes('wolle') || rawStr.includes('ウール') || rawStr.includes('羊毛')) return 'wool';
  if (normalized.includes('silk') || normalized.includes('משי') || normalized.includes('шелк') || normalized.includes('шёлк') || rawStr.includes('حرير') || rawStr.includes('soie') || rawStr.includes('シルク') || rawStr.includes('丝')) return 'silk';

  if (normalized.includes('בד') || normalized.includes('ткань') || normalized.includes('fabric')) return 'other';

  return normalized;
};

export const labelForMaterial = (raw, t) => {
  if (!raw) return '';
  const canonical = canonicalMaterialKey(raw);
  if (canonical === 'other') {
    return t('stats.unknownMaterial', { defaultValue: 'Other' });
  }
  const key = `taxonomy.material.${canonical}`;
  return fallback(t, key, raw);
};

/** Generic helper to map an array of codes into translated Select-ready objects. */
export const makeLabeledOptions = (codes, labelFn, t) =>
  (codes || []).map((code) => ({ value: code, label: labelFn(code, t) }));

export const getTaxonomyMismatches = (itemA, itemB) => {
  if (!itemA || !itemB) return [];
  const mismatches = [];

  // Category (resolve 3-layer effective roles and normalize singular/plural aliases)
  const normCategory = (item) => {
    if (!item?.category) return '';
    const key = resolveEffectiveCategoryKey(item);
    if (key === 'top') return 'base_layer';
    if (key === 'outerwear') return 'outer_layer';
    if (key === 'shoes') return 'footwear';
    if (key === 'accessory') return 'accessories';
    if (key === 'dress') return 'full_body';
    return key;
  };
  const catA = normCategory(itemA);
  const catB = normCategory(itemB);
  if (catA !== catB) mismatches.push('category');

  // Sub-category (compare canonical keys to honor translation equivalent keys like 'shirt' vs 'חולצה')
  const subCatA = canonicalSubCategoryKey(itemA.sub_category);
  const subCatB = canonicalSubCategoryKey(itemB.sub_category);
  if (subCatA !== subCatB) mismatches.push('sub_category');

  // Brand
  const brandA = String(itemA.brand || '').trim().toLowerCase();
  const brandB = String(itemB.brand || '').trim().toLowerCase();
  if (brandA !== brandB) mismatches.push('brand');

  // Gender
  const genderA = String(itemA.gender || '').trim().toLowerCase();
  const genderB = String(itemB.gender || '').trim().toLowerCase();
  if (genderA !== genderB) mismatches.push('gender');

  // Dress Code
  const dcA = String(itemA.dress_code || '').trim().toLowerCase();
  const dcB = String(itemB.dress_code || '').trim().toLowerCase();
  if (dcA !== dcB) mismatches.push('dress_code');

  // Tradition
  const tradA = String(itemA.tradition || '').trim().toLowerCase();
  const tradB = String(itemB.tradition || '').trim().toLowerCase();
  if (tradA !== tradB) mismatches.push('tradition');

  // Season (list of strings - handle array, CSV, single string or falsy inputs)
  const normSeason = (list) => {
    let arr = [];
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

export const TAG_REVERSE_MAP = {
  'יומיומי': 'casual',
  'אלגנטי': 'smart_casual',
  'אלגנטי־יומיומי': 'smart_casual',
  'אלגנטי_יומיומי': 'smart_casual',
  'רשמי': 'formal',
  'עסקי': 'business',
  'ספורטיבי': 'athletic',
  'חולצת טי': 't_shirt',
  'חולצת_טי': 't_shirt',
  'טישירט': 't_shirt',
  'נשר': 'eagle',
  'עיט': 'eagle',
  'אייל': 'deer',
  'כותנה': 'cotton',
  'דנים': 'denim',
  'בורדו': 'burgundy',
  'הדפס': 'printed',
  'גרפי': 'graphic',
  'לוגו': 'logo',
  'וינטג\'': 'vintage',
  'וינטג': 'vintage',
  'אופנת רחוב': 'streetwear',
  'קיץ': 'summer',
  'חורף': 'winter',
  'אביב': 'spring',
  'סתיו': 'fall',
  'יוטיליטי': 'utility',
  'מרובה כיסים': 'multi_pocket',
  'קפוצ\'ון': 'hooded',
  'עם קפוצ\'ון': 'hooded',
  'רוכסן': 'zipper',
  'סרוג': 'knit',
  'סריג': 'knitwear',
  'סוודר': 'sweater',
  'סינתטי': 'synthetic',
  'הסוואה': 'camouflage',
  'נעלי עקב': 'heels',
  'מכנסי דגמ"ח קצרים': 'cargo_shorts',
  'מכנסי דגמ"ח': 'cargo_pants',
};

export const labelForTag = (raw, t) => {
  if (!raw) return '';
  let key = String(raw).trim().toLowerCase().replace(/[\s\-]+/g, '_');
  if (key === 'casual_wear' || key === 'casualwear') key = 'casual';
  if (key === 'multi_pocket' || key === 'multipocket' || key === 'multi_pockets') key = 'multi_pocket';
  if (key === 'high_heel' || key === 'high_heels' || key === 'high_heel_pump' || key === 'pump' || key === 'pumps') key = 'heels';
  if (key === 'hood' || key === 'hooded') key = 'hooded';
  if (key === 'zip' || key === 'zipper') key = 'zipper';
  const canonicalKey = TAG_REVERSE_MAP[String(raw).trim()] || TAG_REVERSE_MAP[key] || key;

  // 1. Try dedicated tags namespace
  const tagVal = t(`tags.${canonicalKey}`, { defaultValue: '' });
  if (tagVal && tagVal !== `tags.${canonicalKey}`) return tagVal;
  const taxTagVal = t(`taxonomy.tags.${canonicalKey}`, { defaultValue: '' });
  if (taxTagVal && taxTagVal !== `taxonomy.tags.${canonicalKey}`) return taxTagVal;

  // 2. Try taxonomy dress_code
  const dcVal = t(`taxonomy.dress_code.${canonicalKey}`, { defaultValue: '' });
  if (dcVal && dcVal !== `taxonomy.dress_code.${canonicalKey}`) return dcVal;

  // 3. Try taxonomy pattern
  const patVal = labelForPattern(canonicalKey, t);
  if (patVal && patVal.toLowerCase() !== canonicalKey) return patVal;

  // 4. Try taxonomy color
  const colorVal = labelForColor(canonicalKey, t);
  if (colorVal && colorVal.toLowerCase() !== canonicalKey) return colorVal;

  // If raw is already localized in Hebrew and current language is Hebrew,
  // return raw directly to avoid subcategory false positives
  const isHe = t?.language?.startsWith('he') || t?.language?.startsWith('iw');
  const hasHebrew = /[\u0590-\u05FF]/.test(raw);
  if (isHe && hasHebrew) {
    return raw;
  }

  // 5. Try taxonomy sub_category / item_type
  const subVal = labelForSubCategory(canonicalKey, t);
  if (subVal && subVal.toLowerCase() !== canonicalKey) return subVal;

  const itypeVal = labelForItemType(canonicalKey, t);
  if (itypeVal && itypeVal.toLowerCase() !== canonicalKey) return itypeVal;

  // 6. Try taxonomy material
  const matVal = labelForMaterial(canonicalKey, t);
  if (matVal && matVal.toLowerCase() !== canonicalKey) return matVal;

  // 7. Try taxonomy season
  const seasonVal = labelForSeason(canonicalKey, t);
  if (seasonVal && seasonVal.toLowerCase() !== canonicalKey) return seasonVal;

  // 8. Try taxonomy gender
  const genderVal = labelForGender(canonicalKey, t);
  if (genderVal && genderVal !== canonicalKey) return genderVal;

  // 9. Try taxonomy categories (e.g. "outerwear", "bottom", "footwear")
  const catVal = t(`taxonomy.categories.${canonicalKey}`, { defaultValue: '' });
  if (catVal && catVal !== `taxonomy.categories.${canonicalKey}`) return catVal;

  return raw;
};

// ============================================================
// Shared catalog helpers (unified from Mobile taxonomy.ts)
// ============================================================

export const SUBCATEGORY_OPTIONS = {
  'Base Layer': ['T-Shirt', 'Shirt', 'Blouse', 'Polo', 'Tank Top', 'Camisole', 'Bralette', 'Crop Top', 'Corset', 'Bustier', 'Tube Top', 'Bodysuit', 'Peplum Top', 'Halter Top', 'Wrap Top', 'Off-Shoulder Top', 'Kurta', 'Guayabera'],
  'Mid Layer': ['Sweater', 'Hoodie', 'Cardigan', 'Kimono Cardigan', 'Vest', 'Knitwear'],
  'Outer Layer / Shell': ['Jacket', 'Coat', 'Blazer', 'Trench', 'Parka', 'Windbreaker', 'Puffer', 'Bomber', 'Bolero', 'Shrug'],
  Top: ['T-Shirt', 'Shirt', 'Blouse', 'Sweater', 'Hoodie', 'Polo', 'Tank Top', 'Camisole', 'Bralette', 'Crop Top', 'Corset', 'Bustier', 'Tube Top', 'Bodysuit', 'Peplum Top', 'Halter Top', 'Wrap Top', 'Off-Shoulder Top', 'Vest', 'Knitwear', 'Kurta', 'Guayabera'],
  Bottom: ['Jeans', 'Trousers', 'Pants', 'Shorts', 'Biker Shorts', 'Skirt', 'Skort', 'Culottes', 'Palazzo Pants', 'Sarong', 'Leggings', 'Sweatpants', 'Cargo Pants', 'Dhoti', 'Salwar'],
  'Full Body': ['Dress', 'Ball Gowns', 'Evening Gowns', 'Maxi Dresses', 'Midi Dresses', 'Mini Dresses', 'A-Line Dresses', 'Mermaid Dresses', 'Fit & Flare Dresses', 'Empire Dresses', 'Bodycon Dresses', 'Sheath Dresses', 'Wrap Dresses', 'Shirt Dresses', 'Slip Dresses', 'Cocktail Dresses', 'Pinafore Dress', 'Playsuit', 'Jumpsuit', 'Romper', 'Suit', 'Overall', 'Abaya', 'Kaftan', 'Galabiya', 'Thobe', 'Sherwani', 'Sari', 'Lehenga', 'Hanbok', 'Kimono', 'Dirndl'],
  Outerwear: ['Jacket', 'Coat', 'Blazer', 'Trench', 'Cardigan', 'Kimono Cardigan', 'Bolero', 'Shrug', 'Parka', 'Windbreaker', 'Puffer', 'Bomber'],
  Footwear: ['Sneakers', 'Boots', 'Knee-High Boots', 'Thigh-High Boots', 'Loafers', 'Sandals', 'Heels', 'Kitten Heels', 'Platform Heels', 'Wedges', 'Slingbacks', 'Mules', 'Flats', 'Ballet Flats', 'Mary Janes', 'Oxfords', 'Slippers', 'Espadrilles'],
  Underwear: ['Bralette', 'Corset', 'Bustier', 'Bodysuit', 'Garter Belt', 'Thigh Garter', 'Stockings', 'Tights', 'Lingerie', 'Shapewear', 'Slip'],
  Accessories: ['Bag', 'Belt', 'Garter Belt', 'Thigh Garter', 'Stockings', 'Tights', 'Fishnet Tights', 'Leg Warmers', 'Hat', 'Sun Hat', 'Cloche Hat', 'Pillbox Hat', 'Fascinator', 'Boater Hat', 'Sun Visor', 'Bucket Hat', 'Beret', 'Headband', 'Hair Scarf', 'Scarf', 'Sunglasses', 'Jewelry', 'Watch', 'Tie', 'Gloves', 'Wallet', 'Kippah', 'Keffiyeh', 'Turban', 'Hijab', 'Mitpachat', 'Shtreimel', 'Tarboush'],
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

export const FORMALITY_OPTIONS = ['casual', 'smart-casual', 'business', 'formal'];
export const INTENT_OPTIONS = INTENT_VALUES;

export const canonicalMobileCategoryKey = (code) => canonicalCategoryKey(code);
export const isMobileMidLayerGarment = (item) => isMidLayerGarment(item);

export const labelForProfession = (code, t) => {
  if (!code) return '';
  if (typeof t !== 'function') return code;
  const safeT = (key, raw) => {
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
  if (code === 'all' || code === '__all__') return safeT('closet.filterAll', 'All');
  const s = slug(code);
  const canonicalMap = {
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
  return safeT(
    `experts.professions.${mappedSlug}`,
    safeT(`experts.professions.${s}`, safeT(`taxonomy.professions.${s}`, code))
  );
};

export const isHijabGarment = (item) => {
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

