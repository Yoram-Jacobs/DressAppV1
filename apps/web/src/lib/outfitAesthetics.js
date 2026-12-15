/**
 * Client-side Deterministic Outfit Aesthetic, Fit-Layering & Contextual Rule Evaluator.
 * Mirrors backend `outfit_aesthetics.py` for instant 0ms feedback in 2D/3D previews
 * and manual outfit builder UIs (complementing `POST /api/v1/outfits/evaluate`).
 */

import { resolveEffectiveCategoryKey } from './taxonomy';

const LAYER_DISPLAY_NAME = {
  base_layer: 'base layer',
  mid_layer: 'mid layer',
  outer_layer: 'outer layer / shell',
};

function layerDisplayForPiece(piece, roleFallback) {
  const eff = resolveEffectiveCategoryKey(piece);
  if (eff && LAYER_DISPLAY_NAME[eff]) return LAYER_DISPLAY_NAME[eff];
  if (roleFallback === 'top') return 'base layer';
  if (roleFallback === 'outerwear') return 'outer layer';
  return roleFallback || 'garment';
}

const TIGHT_KEYWORDS = [
  'tight', 'skinny', 'bodycon', 'compression', 'fitted', 'slim fit', 'slim-fit',
  'slim', 'tailored', 'cropped', 'corset', 'bustier', 'pencil', 'sheath',
  'second skin', 'second-skin', 'form fitting', 'form-fitting', 'ribbed', 'stretch',
  'צמוד', 'צמודה', 'סקיני', 'מחויט', 'מחויטת', 'קרופ', 'גזרה צרה',
  'ضيق', 'مفصل', 'ajustado', 'cintré', 'eng', 'attillato',
];

const FITTED_KEYWORDS = [
  'fitted', 'slim', 'tailored', 'structured', 'trim', 'athletic fit',
  'מחויט', 'מחויטת', 'גזרה צמודה', 'מוצמד',
];

const LOOSE_KEYWORDS = [
  'loose', 'relaxed', 'baggy', 'wide', 'wide-leg', 'wide leg', 'boyfriend',
  'slouchy', 'flowy', 'draped', 'boxy', 'flare', 'flared', 'palazzo', 'kaftan',
  'caftan', 'tunic', 'batwing', 'dolman', 'balloon', 'peplum', 'a-line',
  'רפוי', 'רפויה', 'רחב', 'רחבה', 'באגי', 'נפוח', 'נפוחה', 'משוחרר',
  'فضفاض', 'واسع', 'holgado', 'ample', 'locker', 'largo',
];

const OVERSIZED_BULKY_KEYWORDS = [
  'oversized', 'over-sized', 'over sized', 'chunky', 'cable knit', 'cable-knit',
  'puffer', 'quilted', 'shearling', 'heavy knit', 'hoodie', 'sweatshirt',
  'fleece', 'parka', 'blanket', 'poncho', 'extra loose',
  'אוברסייז', 'אובר סייז', 'קפוצ\'ון', 'סווטשירט', 'סוודר עבה', 'פליז',
  'ضخم', 'كبير جدا', 'سويت شيرت',
];

const TIGHT_OUTER_GARMENTS = [
  'corset', 'bustier', 'waistcoat', 'vest', 'cropped jacket', 'slim blazer',
  'fitted blazer', 'moto jacket', 'biker jacket', 'denim jacket', 'bolero',
  'shrug', 'fitted cardigan', 'מחוך', 'בוסטייה', 'ווסט', 'וסט', 'בולרו',
  'ז\'קט צמוד', 'ג\'קט צמוד', 'בלייזר צמוד',
];

const NEUTRAL_COLORS = new Set([
  'black', 'white', 'ivory', 'cream', 'ecru', 'beige', 'tan', 'khaki', 'camel',
  'sand', 'taupe', 'oatmeal', 'grey', 'gray', 'charcoal', 'silver', 'navy',
  'midnight', 'dark blue', 'indigo', 'denim', 'brown', 'espresso', 'chocolate',
  'cognac', 'chestnut', 'olive', 'stone', 'bone',
  'שחור', 'לבן', 'שמנת', 'אפור', 'בז\'', 'כחול כהה', 'חום', 'זית', 'ג\'ינס',
  'أسود', 'أبيض', 'رمادي', 'بيج', 'بني', 'كحلي',
]);

const SATURATED_COLORS = [
  'red', 'crimson', 'burgundy', 'maroon', 'wine', 'oxblood', 'coral', 'orange',
  'rust', 'terracotta', 'yellow', 'mustard', 'gold', 'green', 'emerald', 'sage',
  'teal', 'turquoise', 'cyan', 'blue', 'cobalt', 'royal blue', 'sky blue',
  'purple', 'violet', 'lavender', 'plum', 'magenta', 'pink', 'fuchsia', 'neon',
  'אדום', 'כתום', 'צהוב', 'ירוק', 'תכלת', 'כחול', 'סגול', 'ורוד', 'בורדו', 'טורקיז',
];

const SOLID_PATTERNS = new Set([
  '', 'solid', 'plain', 'none', 'monochrome', 'solid color',
  'textured', 'ribbed', 'rib knit', 'rib-knit', 'knit', 'cable', 'cable knit', 'cable-knit',
  'waffle', 'quilted', 'corduroy', 'heathered', 'marled', 'melange', 'fleece',
  'חלק', 'אחיד', 'ריב', 'סריג', 'קורדרוי', 'פליז', 'מתופר', 'سادة',
]);

const PATTERN_SCALES = [
  { terms: ['pinstripe', 'micro', 'thin stripe', 'pin dot', 'herringbone', 'houndstooth', 'subtle'], scale: 'small' },
  { terms: ['stripe', 'striped', 'check', 'checked', 'gingham', 'polka', 'dot', 'geometric', 'argyle', 'chevron', 'פסים', 'משבצות', 'נקודות', 'גיאומטרי'], scale: 'medium' },
  { terms: ['plaid', 'tartan', 'floral', 'leopard', 'animal', 'camo', 'camouflage', 'graphic', 'printed', 'tie-dye', 'paisley', 'abstract', 'optical', 'פרחוני', 'מנומר', 'הסוואה', 'גרפי', 'הדפס'], scale: 'bold' },
];

const REFLECTIVE_OR_TRIM_TERMS = [
  'reflective', 'hi-vis', 'high-vis', 'high visibility', 'piping', 'side stripe', 'side-stripe',
  'פסים זוהרים', 'פס זוהר', 'מחזיר אור', 'מחזירי אור', 'פס צד', 'פסי צד',
];

const LOGO_OR_WORDMARK_TERMS = [
  'logo', 'wordmark', 'embroidered', 'embroidery', 'כיתוב', 'רקמה', 'לוגו',
];

const NEGATED_PATTERN_TERMS = [
  'no stripes', 'without stripes', 'unstriped', 'non-striped', 'ללא פסים', 'בלי פסים', 'ללא הדפס', 'בלי הדפס',
];

const KNIT_SURFACE_TERMS = [
  'ribbed', 'rib knit', 'rib-knit', 'cable', 'waffle', 'quilted', 'corduroy', 'ריב', 'סריג',
];

const GEOMETRIC_PRINT_TERMS = [
  'geometric', 'argyle', 'chevron', 'aztec', 'optical', 'houndstooth', 'herringbone', 'גיאומטרי', 'אופטי', 'מעוינים',
];

const OPEN_FRONT_OUTERWEAR_TERMS = [
  'blazer', 'sport coat', 'sportcoat', 'suit jacket', 'cardigan', 'vest', 'waistcoat',
  'gilet', 'bolero', 'shrug', 'overshirt', 'shacket', 'open', 'kimono',
  'בלייזר', 'קרדיגן', 'ווסט', 'וסט', 'עליונית פתוחה', 'פתוח',
];

const ULTRA_LIGHT_FABRIC_KEYWORDS = [
  'silk', 'satin', 'chiffon', 'sheer', 'poplin', 'linen', 'modal', 'viscose', 'rayon',
  'lightweight tee', 'lightweight t-shirt', 'lightweight long-sleeve', 'lightweight shirt',
  'fine-gauge', 'fine gauge',
  'משי', 'סאטן', 'שיפון', 'פופלין', 'פשתן',
];

const SMOOTH_BASE_FABRIC_KEYWORDS = [
  't-shirt', 'tshirt', 'tee', 'oxford', 'ocbd', 'chambray', 'turtleneck', 'turtle neck',
  'mock neck', 'mock-neck', 'roll neck', 'merino', 'cotton shirt', 'dress shirt', 'jersey',
  'חולצת טי', 'טי-שירט', 'אוקספורד', 'גולף', 'מרינו', 'כותנה',
];

const MID_INSULATING_FABRIC_KEYWORDS = [
  'flannel', 'corduroy', 'denim shirt', 'overshirt', 'shacket', 'shirt jacket',
  'cardigan', 'sweater', 'knitwear', 'knit', 'fleece', 'hoodie', 'sweatshirt',
  'quilted vest', 'puffer vest', 'chunky', 'cable knit', 'cable-knit', 'heavy knit',
  'פלנל', 'קורדרוי', 'חולצת ג\'ינס', 'שאקט', 'קרדיגן', 'סוודר', 'סריג', 'פליז', 'קפוצ\'ון', 'סווטשירט',
];

const HEAVY_OUTER_FABRIC_KEYWORDS = [
  'overcoat', 'trench', 'parka', 'leather jacket', 'moto jacket', 'biker jacket',
  'suede jacket', 'leather', 'suede', 'tweed', 'canvas', 'duck', 'bomber',
  'field jacket', 'utility coat', 'utility jacket', 'chore coat', 'blazer', 'sport coat',
  'suit jacket', 'hardshell', 'hard shell', 'gore-tex', 'heavy wool', 'wool coat',
  'peacoat', 'shearling', 'puffer coat', 'puffer jacket', 'down jacket', 'raincoat', 'rain jacket',
  'מעיל צמר', 'מעיל עור', 'מעיל גשם', 'זמש', 'טוויד', 'קנבס', 'פארקה', 'בלייזר', 'טרנץ\'',
];

const CROPPED_OUTER_TERMS = [
  'cropped', 'crop jacket', 'cropped jacket', 'cropped blazer', 'cropped bomber',
  'short bomber', 'bolero', 'shrug', 'waist-length', 'waist length',
  'קרופ', 'ז\'קט קצר', 'ג\'קט קצר', 'בלייזר קצר',
];

const LONGLINE_UNTUCKED_INNER_TERMS = [
  'longline', 'long-line', 'tunic', 'elongated', 'extra-long', 'extra long',
  'oversized long', 'untucked long', 'hip-length tunic', 'kurta',
  'טוניקה', 'ארוכה מאוד', 'קורטה',
];

const TUCKED_TERMS = ['tucked', 'french tuck', 'bodysuit', 'מוכנס', 'בגד גוף', 'בגדי גוף'];

const ACCENT_HUE_FAMILIES = [
  ['red_burgundy', ['red', 'crimson', 'burgundy', 'maroon', 'wine', 'oxblood', 'אדום', 'בורדו', 'أحمر']],
  ['orange_rust', ['coral', 'orange', 'rust', 'terracotta', 'כתום', 'برتقالي']],
  ['yellow_gold', ['yellow', 'mustard', 'gold', 'צהוב', 'أصفر']],
  ['green_emerald', ['green', 'emerald', 'sage', 'mint', 'forest', 'lime', 'ירוק', 'أخضر']],
  ['teal_cyan', ['teal', 'turquoise', 'cyan', 'aqua', 'טורקיז']],
  ['blue_cobalt', ['blue', 'cobalt', 'royal blue', 'sky blue', 'azure', 'תכלת', 'כחול', 'أزرق']],
  ['purple_violet', ['purple', 'violet', 'lavender', 'plum', 'lilac', 'סגול', 'بنفسجي']],
  ['pink_rose', ['pink', 'fuchsia', 'magenta', 'rose', 'ורוד', 'وردي']],
];

export function classifyFabricWeightClient(item) {
  if (!item || typeof item !== 'object') return null;
  const text = getItemText(item);
  if (!text) return null;
  const role = normalizeOutfitRole(item);
  if (hasAny(text, HEAVY_OUTER_FABRIC_KEYWORDS)) return 4;
  if (
    role === 'outerwear' &&
    ['jacket', 'coat', 'blazer', 'parka', 'trench', 'overcoat'].some((w) => text.includes(w)) &&
    !['poplin', 'shirt jacket', 'overshirt', 'shacket', 'linen', 'silk'].some((w) => text.includes(w))
  ) {
    return 4;
  }
  if ((text.includes('fine-gauge') || text.includes('fine gauge')) && role === 'outerwear') return 2;
  if (hasAny(text, ULTRA_LIGHT_FABRIC_KEYWORDS)) return 1;
  if (hasAny(text, MID_INSULATING_FABRIC_KEYWORDS)) return 3;
  if (hasAny(text, SMOOTH_BASE_FABRIC_KEYWORDS)) return 2;
  return null;
}

function accentHueFamilyClient(colorStr) {
  const col = String(colorStr || '').trim().toLowerCase();
  for (const [fam, kws] of ACCENT_HUE_FAMILIES) {
    if (kws.some((k) => col.includes(k))) return fam;
  }
  return col;
}

function isNeutralColorClient(colorStr) {
  const col = String(colorStr || '').trim().toLowerCase();
  if (!col) return false;
  return NEUTRAL_COLORS.has(col) || [...NEUTRAL_COLORS].some((n) => col.includes(n));
}

const CARIBBEAN_CAMO_BAN = ['barbados', 'jamaica', 'trinidad', 'tobago', 'antigua', 'barbuda', 'st lucia', 'saint lucia', 'grenada', 'dominica', 'bahamas'];
const STRICT_STATE_MODESTY = ['saudi', 'riyadh', 'jeddah', 'iran', 'tehran', 'afghanistan', 'kabul'];

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasTerm(text, term) {
  if (!text || !term) return false;
  if (/^[\x00-\x7F]+$/.test(term)) {
    return new RegExp(`(?<![a-z0-9])${escapeRegex(term)}(?![a-z0-9])`, 'i').test(text);
  }
  return text.includes(term.toLowerCase());
}

function hasAny(text, terms) {
  return terms.some((term) => hasTerm(text, term));
}

export function normalizeOutfitRole(item, roleHint = '') {
  if (!item || typeof item !== 'object') return 'accessory';
  const raw = String(item.slot || item.role || item.category || roleHint || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const title = String(item.title || item.name || item.sub_category || '').toLowerCase();

  if (['outerwear', 'outer_layer', 'outer_layer_/_shell', 'outer_layer_shell', 'outer_shell', 'shell', 'shell_layer', 'mid_layer', 'midlayer', 'mid_layer_insulation', 'jacket', 'jackets', 'coat', 'coats', 'blazer', 'blazers', 'trench', 'parka', 'overcoat'].includes(raw)) {
    return 'outerwear';
  }
  if (['dress', 'dresses', 'gown', 'jumpsuit', 'romper', 'one_piece', 'full_body'].includes(raw)) {
    return 'dress';
  }
  if (['top', 'tops', 'base_layer', 'baselayer', 'first_layer', 'shirt', 'shirts', 't_shirt', 'tshirt', 'blouse', 'sweater', 'hoodie', 'polo', 'knitwear', 'tank', 'camisole'].includes(raw)) {
    return 'top';
  }
  if (['bottom', 'bottoms', 'pants', 'trousers', 'jeans', 'shorts', 'skirt', 'skirts', 'chinos', 'leggings', 'joggers'].includes(raw)) {
    return 'bottom';
  }
  if (['shoes', 'footwear', 'shoe', 'boots', 'sneakers', 'sandals', 'loafers', 'heels'].includes(raw)) {
    return 'shoes';
  }
  if (['belt', 'watch', 'bag', 'headwear', 'hat', 'glasses', 'scarf', 'necktie', 'tie', 'gloves', 'earrings'].includes(raw)) {
    return raw;
  }

  if (['coat', 'jacket', 'blazer', 'cardigan', 'vest', 'waistcoat', 'corset', 'מעיל', 'בלייזר', 'ז\'קט', 'ג\'קט'].some((w) => title.includes(w))) {
    return 'outerwear';
  }
  if (['dress', 'gown', 'jumpsuit', 'שמלה', 'אוברול'].some((w) => title.includes(w)) && !title.includes('dress shirt')) {
    return 'dress';
  }
  if (['pants', 'jeans', 'trousers', 'shorts', 'skirt', 'chinos', 'leggings', 'מכנסיים', 'חצאית', 'ג\'ינס', 'שורטס'].some((w) => title.includes(w))) {
    return 'bottom';
  }
  if (['shoe', 'sneaker', 'boot', 'loafer', 'heel', 'sandal', 'oxford', 'derby', 'נעל', 'מגף', 'סניקרס', 'כפכפ'].some((w) => title.includes(w))) {
    return 'shoes';
  }
  if (['shirt', 'tee', 't-shirt', 'blouse', 'sweater', 'hoodie', 'top', 'polo', 'חולצה', 'סוודר', 'קפוצ\'ון', 'גופייה'].some((w) => title.includes(w))) {
    return 'top';
  }
  return 'accessory';
}

function getItemText(item) {
  if (!item || typeof item !== 'object') return '';
  const src = item.rawItem && typeof item.rawItem === 'object' ? { ...item.rawItem, ...item } : item;
  const parts = [
    src.title,
    src.name,
    src.description,
    src.category,
    src.sub_category,
    src.item_type,
    src.fit,
    src.cut,
    src.silhouette,
    src.material,
    src.pattern,
    src.dress_code,
    src.sleeve_length,
    src.toe_style,
    src.color,
  ];
  if (Array.isArray(src.colors)) {
    src.colors.forEach((c) => parts.push(typeof c === 'object' && c ? c.name : c));
  }
  if (Array.isArray(src.tags)) parts.push(...src.tags);
  if (Array.isArray(src.custom_tags)) parts.push(...src.custom_tags);
  if (Array.isArray(src.fabric_materials)) {
    src.fabric_materials.forEach((fm) => parts.push(typeof fm === 'object' && fm ? fm.name : fm));
  }
  return parts
    .filter(Boolean)
    .map((v) => String(v).toLowerCase().trim())
    .join(' ');
}

const SWEATER_GARMENT_TERMS = [
  'sweater', 'pullover', 'jumper', 'cardigan', 'knitwear', 'knit sweater',
  'fair isle', 'cable knit', 'cable-knit', 'aran', 'fisherman knit',
  'סוודר', 'סריג', 'קרדיגן', 'كنزة', 'سترة صوف', 'pull', 'maglione', 'trui', 'свитер', '毛衣', 'セーター',
];

const WOOL_MATERIAL_TERMS = [
  'wool', 'lambswool', 'merino', 'cashmere', 'mohair', 'alpaca', 'angora',
  'shetland', 'tweed', 'fair isle', 'aran', 'worsted',
  'צמר', 'קשמיר', 'מרינו', 'صوف', 'كشمير', 'wolle', 'lana', 'laine', 'шерсть', '羊毛', 'ウール',
];

const NON_BASE_MID_OUTER_TERMS = [
  'sweater', 'pullover', 'jumper', 'cardigan', 'hoodie', 'sweatshirt', 'fleece',
  'jacket', 'coat', 'overcoat', 'trench', 'parka', 'blazer', 'vest', 'waistcoat',
  'gilet', 'windbreaker', 'raincoat', 'anorak', 'puffer', 'shacket', 'overshirt',
  'fair isle', 'cable knit', 'cable-knit', 'knitwear',
  'סוודר', 'סריג', 'קרדיגן', 'קפוצ\'ון', 'סווטשירט', 'פליז', 'מעיל', 'ז\'קט', 'ג\'קט', 'בלייזר', 'ווסט', 'וסט',
  'كنزة', 'معطف', 'سترة', 'جاكيت',
];

const TRUE_BASE_TOP_HINT_TERMS = [
  'shirt', 't-shirt', 'tshirt', 'tee', 'blouse', 'polo', 'camisole', 'tank',
  'button-down', 'button down', 'oxford', 'henley', 'undershirt', 'thermal top', 'base layer',
  'turtleneck', 'mock neck', 'mock-neck', 'roll neck', 'bodysuit', 'kurta', 'kurti', 'tunic',
  'חולצה', 'חולצת', 'טי-שירט', 'פולו', 'גופייה', 'גופיה', 'מכופתרת', 'טוניקה', 'קורטה', 'גולף',
  'قميص', 'بلوزة', 'تي شيرت', 'بولو',
];

export function isWoolSweaterClient(item) {
  if (!item || typeof item !== 'object') return false;
  const text = getItemText(item);
  if (!text) return false;
  return hasAny(text, SWEATER_GARMENT_TERMS) && hasAny(text, WOOL_MATERIAL_TERMS);
}

export function isTrueBaseTopClient(item) {
  if (!item || typeof item !== 'object') return false;
  const eff = resolveEffectiveCategoryKey(item);
  if (eff === 'mid_layer' || eff === 'outer_layer') return false;
  const text = getItemText(item);
  if (!text) return false;
  if (hasAny(text, ['t-shirt', 'tshirt', 'polo', 'undershirt', 'camisole', 'tank', 'חולצת טי', 'טי-שירט', 'פולו', 'גופייה'])) {
    return true;
  }
  if (hasAny(text, NON_BASE_MID_OUTER_TERMS)) {
    return false;
  }
  if (eff === 'base_layer') return true;
  const role = normalizeOutfitRole(item);
  return role === 'top' && (hasAny(text, TRUE_BASE_TOP_HINT_TERMS) || !hasAny(text, NON_BASE_MID_OUTER_TERMS));
}

export function classifyGarmentFitClient(item) {
  if (!item || typeof item !== 'object') {
    return { fit_level: 'regular', fit_rank: 2, is_bulky: false };
  }
  const src = item.rawItem && typeof item.rawItem === 'object' ? { ...item.rawItem, ...item } : item;
  const explicitFit = String(src.fit || src.cut || src.silhouette || '').toLowerCase().trim();
  const text = getItemText(src);
  const role = normalizeOutfitRole(src);

  if (['tight', 'skinny', 'bodycon', 'compression', 'corset'].includes(explicitFit)) {
    return { fit_level: 'tight', fit_rank: 0, is_bulky: false };
  }
  if (['fitted', 'slim', 'slim-fit', 'slim fit', 'tailored'].includes(explicitFit)) {
    return { fit_level: 'fitted', fit_rank: 1, is_bulky: false };
  }
  if (['oversized', 'chunky', 'baggy', 'boxy'].includes(explicitFit)) {
    return { fit_level: 'oversized', fit_rank: 4, is_bulky: true };
  }
  if (['loose', 'relaxed', 'wide', 'wide-leg', 'flowy'].includes(explicitFit)) {
    return { fit_level: 'loose', fit_rank: 3, is_bulky: true };
  }

  const isOversized = hasAny(text, OVERSIZED_BULKY_KEYWORDS);
  const isLoose = hasAny(text, LOOSE_KEYWORDS);
  const isTightExplicit = hasAny(text, ['tight', 'bodycon', 'skinny', 'corset', 'bustier', 'compression', 'second skin', 'second-skin', 'צמוד', 'צמודה', 'סקיני', 'מחוך']);
  const isFitted = hasAny(text, FITTED_KEYWORDS) || hasAny(text, TIGHT_KEYWORDS);

  if (isOversized && !isTightExplicit) {
    const chunky = ['chunky', 'cable', 'hoodie', 'puffer', 'shearling', 'קפוצ\'ון'].some((w) => text.includes(w));
    return { fit_level: chunky ? 'chunky' : 'oversized', fit_rank: 4, is_bulky: true };
  }
  if (isLoose && !isTightExplicit) {
    return { fit_level: 'loose', fit_rank: 3, is_bulky: true };
  }
  if (isTightExplicit) {
    return { fit_level: 'tight', fit_rank: 0, is_bulky: false };
  }
  if (isFitted || (role === 'outerwear' && hasAny(text, TIGHT_OUTER_GARMENTS))) {
    return { fit_level: 'fitted', fit_rank: 1, is_bulky: false };
  }

  if (role === 'outerwear' && ['blazer', 'suit jacket', 'biker', 'moto', 'cropped', 'בלייזר'].some((w) => text.includes(w))) {
    return { fit_level: 'fitted', fit_rank: 1, is_bulky: false };
  }
  if (role === 'top' && ['camisole', 'tank', 'turtleneck', 'bodysuit', 'גופייה', 'גולף'].some((w) => text.includes(w))) {
    return { fit_level: 'fitted', fit_rank: 1, is_bulky: false };
  }

  return { fit_level: 'regular', fit_rank: 2, is_bulky: false };
}

function extractPrimaryColor(item) {
  const src = item?.rawItem && typeof item.rawItem === 'object' ? { ...item.rawItem, ...item } : item;
  let c = String(src?.color || '').trim().toLowerCase();
  if (!c && Array.isArray(src?.colors) && src.colors.length > 0) {
    const c0 = src.colors[0];
    c = String(typeof c0 === 'object' && c0 ? c0.name : c0 || '').trim().toLowerCase();
  }
  if (c) return c;
  const text = getItemText(src);
  for (const token of [...NEUTRAL_COLORS, ...SATURATED_COLORS]) {
    if (hasTerm(text, token)) return token;
  }
  return '';
}

function isClosedUpperOuterwear(item) {
  if (!item || typeof item !== 'object') return false;
  const text = getItemText(item);
  if (hasAny(text, OPEN_FRONT_OUTERWEAR_TERMS)) return false;
  return [
    'hoodie', 'sweatshirt', 'sweater', 'pullover', 'jumper', 'raincoat', 'rain jacket',
    'parka', 'anorak', 'windbreaker', 'windcoat', 'puffer', 'coat', 'jacket',
    'קפוצ\'ון', 'סווטשירט', 'סוודר', 'מעיל גשם', 'מעיל רוח', 'פארקה', 'מעיל',
  ].some((w) => text.includes(w));
}

function extractPatternScale(item) {
  const src = item?.rawItem && typeof item.rawItem === 'object' ? { ...item.rawItem, ...item } : item;
  const role = src?._role || normalizeOutfitRole(src);
  if (!['top', 'outerwear', 'bottom', 'dress'].includes(role)) return null;

  const pat = String(src?.pattern || '').trim().toLowerCase();
  const fullText = getItemText(src);
  const titleText = [src?.title, src?.name, src?.sub_category, src?.item_type]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase().trim())
    .join(' ');

  // Explicit solid or knit-surface pattern tags never trigger print-scale clashes
  if (pat && SOLID_PATTERNS.has(pat)) return null;

  // Functional reflective safety strips / side piping on rainwear or workwear are not fashion stripes
  if (REFLECTIVE_OR_TRIM_TERMS.some((w) => fullText.includes(w)) && (!pat || pat.includes('strip') || pat.includes('פסים'))) {
    return null;
  }

  // Ribbed knit items mis-tagged as 'geometric' by vision without any geometric print keyword
  if (pat === 'geometric' && KNIT_SURFACE_TERMS.some((w) => titleText.includes(w)) && !GEOMETRIC_PRINT_TERMS.some((w) => titleText.includes(w))) {
    return null;
  }

  let probe = pat;
  if (!probe) {
    if (NEGATED_PATTERN_TERMS.some((w) => titleText.includes(w) || fullText.includes(w))) {
      return null;
    }
    if (LOGO_OR_WORDMARK_TERMS.some((w) => titleText.includes(w))) {
      const hasTrueAllOver = PATTERN_SCALES.some((grp) =>
        grp.terms.some((kw) => !['graphic', 'printed', 'גרפי', 'הדפס'].includes(kw) && hasTerm(titleText, kw))
      );
      if (!hasTrueAllOver) return null;
    }
    for (const grp of PATTERN_SCALES) {
      const hit = grp.terms.find((kw) => hasTerm(titleText, kw));
      if (hit) {
        probe = hit;
        break;
      }
    }
  }
  if (!probe || SOLID_PATTERNS.has(probe)) return null;
  if (
    ['printed', 'print', 'הדפס'].includes(probe) &&
    LOGO_OR_WORDMARK_TERMS.some((w) => titleText.includes(w))
  ) {
    return null;
  }
  for (const grp of PATTERN_SCALES) {
    if (grp.terms.some((kw) => probe.includes(kw))) return grp.scale;
  }
  return null;
}

function normalizeInputItems(itemsOrSlots) {
  if (!itemsOrSlots) return [];
  if (Array.isArray(itemsOrSlots)) {
    return itemsOrSlots
      .filter((it) => it && typeof it === 'object')
      .map((it) => ({ ...it, _role: normalizeOutfitRole(it) }));
  }
  if (typeof itemsOrSlots === 'object') {
    const list = [];
    Object.entries(itemsOrSlots).forEach(([slotKey, val]) => {
      if (!val || typeof val !== 'object') return;
      const roleHint = slotKey.split('_')[0];
      list.push({ ...val, _role: normalizeOutfitRole(val, roleHint) });
    });
    return list;
  }
  return [];
}

function getItemId(item) {
  return String(item?.id || item?.closet_item_id || item?.rawItem?.id || '');
}

function getItemName(item, fallback = 'Garment') {
  return item?.title || item?.name || item?.rawItem?.title || item?.rawItem?.name || fallback;
}

export function findBetterFitReplacements(issue, currentItems, closetItems, context = {}, limit = 3) {
  if (!issue || !Array.isArray(closetItems) || closetItems.length === 0) return [];
  const targetRole = issue.suggested_replacement_criteria?.role || issue.affected_roles?.[0];
  if (!targetRole) return [];
  const maxFitRank = issue.suggested_replacement_criteria?.max_fit_rank;
  const currentIds = new Set(currentItems.map(getItemId).filter(Boolean));

  const scored = [];
  for (const cand of closetItems) {
    if (!cand || typeof cand !== 'object') continue;
    const cid = getItemId(cand);
    if (!cid || currentIds.has(cid)) continue;
    if (normalizeOutfitRole(cand) !== targetRole) continue;
    const fitInfo = classifyGarmentFitClient(cand);
    if (maxFitRank !== undefined && maxFitRank !== null && fitInfo.fit_rank > Number(maxFitRank)) continue;

    const trial = currentItems.filter((it) => normalizeOutfitRole(it) !== targetRole).concat([{ ...cand, _role: targetRole }]);
    const trialEval = evaluateOutfitAestheticsClient(trial, { ...context, closetItems: null });
    if (trialEval.issues.some((i) => i.code === issue.code)) continue;

    scored.push({
      score: trialEval.harmony_score,
      item: {
        id: cid,
        closet_item_id: cid,
        role: targetRole,
        name: getItemName(cand, targetRole),
        fit: fitInfo.fit_level,
        image_url: cand.reconstructed_image_url || cand.clean_image_url || cand.image_url || cand.thumbnail_url || cand.imageUrl || null,
        projected_harmony_score: trialEval.harmony_score,
        rawItem: cand,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}

export function evaluateOutfitAestheticsClient(itemsOrSlots, options = {}) {
  const {
    userProfile = {},
    weather = null,
    occasion = 'daily',
    location = null,
    closetItems = null,
  } = options;

  const items = normalizeInputItems(itemsOrSlots);
  if (items.length === 0) {
    return {
      harmony_score: 50,
      is_aesthetic_pass: false,
      issues: [],
      visual_conflicts: [],
      tightOverLooseConflict: null,
      suggested_replacements: {},
      wardrobe_gap_note: null,
    };
  }

  const byRole = {};
  items.forEach((it) => {
    const r = it._role || normalizeOutfitRole(it);
    if (!byRole[r]) byRole[r] = [];
    byRole[r].push(it);
  });

  const issues = [];
  const visualConflicts = [];
  let score = 88;

  const hasCoreBody = (byRole.top && byRole.bottom) || byRole.dress;
  score += hasCoreBody ? 5 : -10;
  score += byRole.shoes ? 4 : -6;

  // 1. Layering & Fit Physics (Tight over Loose)
  const outerCandidates = [...(byRole.outerwear || [])];
  const tops = byRole.top || [];
  const dresses = byRole.dress || [];
  let innerUpper = tops[0] || dresses[0] || null;
  let innerRole = tops[0] ? 'top' : dresses[0] ? 'dress' : null;

  if (tops.length >= 2) {
    const ranked = [...tops].sort((a, b) => classifyGarmentFitClient(a).fit_rank - classifyGarmentFitClient(b).fit_rank);
    if (
      classifyGarmentFitClient(ranked[0]).fit_rank <= 1 &&
      classifyGarmentFitClient(ranked[ranked.length - 1]).fit_rank >= 3 &&
      hasAny(getItemText(ranked[0]), TIGHT_OUTER_GARMENTS)
    ) {
      outerCandidates.push(ranked[0]);
      innerUpper = ranked[ranked.length - 1];
      innerRole = 'top';
    }
  }

  let tightOverLooseConflict = null;
  if (outerCandidates.length > 0 && innerUpper && innerRole) {
    const outer = outerCandidates[0];
    if (outer !== innerUpper) {
      const outerFit = classifyGarmentFitClient(outer);
      const innerFit = classifyGarmentFitClient(innerUpper);
      const outerTightCut = outerFit.fit_rank <= 1 || hasAny(getItemText(outer), TIGHT_OUTER_GARMENTS);
      const innerBulkyOrLoose = innerFit.fit_rank >= 3 || (innerFit.is_bulky && outerFit.fit_rank <= 1);

      if (outerTightCut && innerBulkyOrLoose) {
        const innerId = getItemId(innerUpper);
        const outerId = getItemId(outer);
        const vEffect = {
          type: 'layering_bunching',
          inner_item_id: innerId,
          outer_item_id: outerId,
          inner_role: innerRole,
          outer_role: outer._role || 'outerwear',
          inner_fit: innerFit.fit_level,
          outer_fit: outerFit.fit_level,
          zones: ['torso', 'sleeves', 'hem'],
        };
        tightOverLooseConflict = vEffect;
        visualConflicts.push(vEffect);
        issues.push({
          code: 'tight_over_loose_layering',
          severity: 'high',
          rule_id: String(userProfile?.sex || '').toLowerCase() === 'male'
            ? 'rule_men_style_layering_hierarchy'
            : 'rule_women_fit_structural_checkpoints',
          title: 'Tight Layer Over Loose Garment',
          message: `'${getItemName(outer, 'Outerwear')}' (${outerFit.fit_level}) is worn over loose/bulky '${getItemName(innerUpper, innerRole)}' (${innerFit.fit_level}), causing visible fabric bunching and pulling.`,
          action: 'Replace the loose inner garment with a tighter/fitted one that will not interfere with the garment above it.',
          affected_roles: [innerRole, outer._role || 'outerwear'],
          affected_item_ids: [innerId, outerId].filter(Boolean),
          visual_effect: vEffect,
          suggested_replacement_criteria: { role: innerRole, max_fit_rank: 1 },
        });
        score -= 22;
      }
    }
  }

  // 1b. Thin-to-Thick Fabric Progression & Hemline Discipline (Universal Quick Rules)
  if (innerUpper && outerCandidates.length > 0) {
    const upperStack = [innerUpper, ...outerCandidates.filter((ow) => ow !== innerUpper)];
    for (let i = 0; i < upperStack.length - 1; i++) {
      const inLayer = upperStack[i];
      const outLayer = upperStack[i + 1];
      const wIn = classifyFabricWeightClient(inLayer);
      const wOut = classifyFabricWeightClient(outLayer);
      if (wIn !== null && wOut !== null && wIn >= 3 && wIn > wOut) {
        const inRole = inLayer._role || normalizeOutfitRole(inLayer);
        const outRole = outLayer._role || normalizeOutfitRole(outLayer);
        issues.push({
          code: 'fabric_weight_clash',
          severity: 'high',
          rule_id: 'rule_layering_universal_quick_rules',
          title: 'Thin-to-Thick Fabric Order Reversed',
          message: `Heavier/stiffer '${getItemName(inLayer, inRole)}' is layered underneath lighter/smoother '${getItemName(outLayer, outRole)}'.`,
          action: 'Keep the lightest, smoothest fabrics closest to your skin and heavier, stiffer fabrics on the outside.',
          affected_roles: [inRole, outRole],
          affected_item_ids: [getItemId(inLayer), getItemId(outLayer)].filter(Boolean),
          suggested_replacement_criteria: { role: inRole },
        });
        score -= 16;
        break;
      }
    }
  }

  if (tops.length > 0 && outerCandidates.length > 0 && innerRole === 'top') {
    const baseTxt = getItemText(tops[0]);
    const isTuckedBase = hasAny(baseTxt, TUCKED_TERMS);
    if (hasAny(baseTxt, LONGLINE_UNTUCKED_INNER_TERMS) && !isTuckedBase) {
      const croppedOuter = outerCandidates.find((ow) => hasAny(getItemText(ow), CROPPED_OUTER_TERMS));
      if (croppedOuter) {
        issues.push({
          code: 'hemline_discipline_clash',
          severity: 'medium',
          rule_id: 'rule_layering_universal_quick_rules',
          title: 'Inner Hem Pokes Below Shorter Outer Layer',
          message: `Long untucked '${getItemName(tops[0], 'base layer')}' extends awkwardly below shorter/cropped '${getItemName(croppedOuter, 'outer layer')}'.`,
          action: "Either tuck in your base layer or choose a slightly longer outer layer so the inner hem doesn't poke out awkwardly.",
          affected_roles: ['top', 'outerwear'],
          affected_item_ids: [getItemId(tops[0]), getItemId(croppedOuter)].filter(Boolean),
          suggested_replacement_criteria: { role: 'top' },
        });
        score -= 14;
      }
    }
  }

  // 2. Color Anchoring (2 Neutrals + 1 Accent / Tonal Shades) & Suit-to-Shoe Matrix
  const colors = items.map((it) => ({ item: it, color: extractPrimaryColor(it) })).filter((x) => x.color);
  const neutralItems = colors.filter((x) => isNeutralColorClient(x.color));
  const accentItems = colors.filter((x) => !isNeutralColorClient(x.color));
  const accentFamilies = new Set(accentItems.map((x) => accentHueFamilyClient(x.color)));
  const isMultilayerLook = outerCandidates.length >= 1 && (tops.length >= 1 || dresses.length >= 1);
  const occLower = String(occasion || '').toLowerCase();
  const isFestiveCultural = ['vivaha', 'hindu wedding', 'diwali', 'sangeet', 'baraat', 'holi', 'mimouna', 'aso ebi', 'quinceanera'].some((w) =>
    occLower.includes(w)
  );

  if (!isFestiveCultural && accentFamilies.size >= 2 && (accentFamilies.size >= 3 || (isMultilayerLook && neutralItems.length < 2))) {
    issues.push({
      code: 'color_clash',
      severity: 'high',
      rule_id: isMultilayerLook ? 'rule_layering_universal_quick_rules' : 'rule_color_60_30_10',
      title: 'Competing Saturated Colors',
      message: `Outfit mixes ${accentFamilies.size} competing non-neutral color families (${[...new Set(accentItems.map((x) => x.color))].sort().join(', ')}).`,
      action: 'Stick to two neutral tones and one accent color (or tonal shades of the same color) so multiple layers look cohesive rather than busy.',
      affected_roles: accentItems.map((x) => x.item._role || 'top'),
      affected_item_ids: accentItems.map((x) => getItemId(x.item)).filter(Boolean),
      suggested_replacement_criteria: { role: byRole.top ? 'top' : 'bottom' },
    });
    score -= 18;
  }

  const shoesList = byRole.shoes || [];
  const bottomsList = byRole.bottom || [];
  if (shoesList.length > 0 && (bottomsList.length > 0 || outerCandidates.length > 0)) {
    const shoe = shoesList[0];
    const pant = bottomsList[0] || outerCandidates[0];
    const shoeCol = extractPrimaryColor(shoe);
    const pantCol = extractPrimaryColor(pant);
    const pantText = getItemText(pant);
    const isTailoredPant = ['suit', 'trouser', 'slacks', 'wool', 'flannel', 'dress pant', 'מחויט'].some((w) => pantText.includes(w));
    const isBlackPant = pantCol.includes('black') || pantCol.includes('שחור');
    const isBrownShoe = ['brown', 'tan', 'cognac', 'chestnut', 'espresso', 'חום'].some((w) => shoeCol.includes(w));
    const isBurgundyShoe = ['burgundy', 'oxblood', 'maroon', 'בורדו'].some((w) => shoeCol.includes(w));
    const isBrownPant = ['brown', 'espresso', 'chocolate', 'camel', 'tan', 'חום'].some((w) => pantCol.includes(w));
    const isBlackShoe = shoeCol.includes('black') || shoeCol.includes('שחור');

    if (isTailoredPant && isBlackPant && (isBrownShoe || isBurgundyShoe)) {
      issues.push({
        code: 'suit_shoe_color_clash',
        severity: 'high',
        rule_id: 'rule_men_footwear_suit_shoe_color_matrix',
        title: 'Brown/Oxblood Shoes with Black Trousers',
        message: 'Black tailored trousers or suits must pair strictly with black leather footwear.',
        action: 'Swap shoes to polished black Oxfords, Derbies, or black loafers.',
        affected_roles: ['shoes'],
        affected_item_ids: [getItemId(shoe)].filter(Boolean),
        suggested_replacement_criteria: { role: 'shoes' },
      });
      score -= 18;
    } else if (isTailoredPant && isBrownPant && isBlackShoe) {
      issues.push({
        code: 'suit_shoe_color_clash',
        severity: 'high',
        rule_id: 'rule_men_footwear_suit_shoe_color_matrix',
        title: 'Black Shoes with Brown/Earth Trousers',
        message: 'Warm brown tailored trousers clash visually with harsh black leather shoes.',
        action: 'Swap shoes to dark brown, oxblood, cognac, or warm suede footwear.',
        affected_roles: ['shoes'],
        affected_item_ids: [getItemId(shoe)].filter(Boolean),
        suggested_replacement_criteria: { role: 'shoes' },
      });
      score -= 16;
    }
  }

  // 3. Pattern Scale Clashes (only simultaneously visible adjacent core garments)
  if (tops.length > 0 || outerCandidates.length > 0) {
    const outermostUpper = outerCandidates.length > 0 ? outerCandidates[outerCandidates.length - 1] : null;
    const anyClosedOuter = outerCandidates.some((ow) => isClosedUpperOuterwear(ow));
    const adjacentPairs = [];

    if (outermostUpper && tops.length > 0 && !anyClosedOuter) {
      adjacentPairs.push([tops[0], outermostUpper]);
    }
    if (bottomsList.length > 0) {
      const visibleTorso = anyClosedOuter && outermostUpper ? outermostUpper : (tops[0] || outermostUpper);
      if (visibleTorso) {
        adjacentPairs.push([visibleTorso, bottomsList[0]]);
      }
      if (!anyClosedOuter && outermostUpper && tops.length > 0) {
        adjacentPairs.push([outermostUpper, bottomsList[0]]);
      }
    }

    for (const [pieceA, pieceB] of adjacentPairs) {
      const scaleA = extractPatternScale(pieceA);
      const scaleB = extractPatternScale(pieceB);
      if (scaleA && scaleB && ((scaleA === 'bold' && scaleB === 'bold') || (scaleA === 'medium' && scaleB === 'medium'))) {
        const roleA = pieceA._role || 'top';
        const roleB = pieceB._role || 'bottom';
        const labelA = layerDisplayForPiece(pieceA, roleA);
        const labelB = layerDisplayForPiece(pieceB, roleB);
        issues.push({
          code: 'pattern_clash',
          severity: 'high',
          rule_id: 'rule_texture_pattern_scale_variation',
          title: 'Same-Scale Pattern Clash',
          message: `Adjacent ${labelB} and ${labelA} share competing ${scaleA}-scale patterns.`,
          action: 'Swap one patterned garment for a solid neutral or a distinctly smaller/larger pattern scale.',
          affected_roles: [roleA, roleB],
          affected_item_ids: [getItemId(pieceA), getItemId(pieceB)].filter(Boolean),
          suggested_replacement_criteria: { role: roleB === 'outerwear' ? 'outerwear' : roleA },
        });
        score -= 18;
        break;
      }
    }
  }

  // 4. Silhouette Double-Volume & Body Cut Balance
  if (tops.length > 0 && bottomsList.length > 0) {
    const topFit = classifyGarmentFitClient(tops[0]);
    const botFit = classifyGarmentFitClient(bottomsList[0]);
    if (topFit.fit_rank >= 3 && botFit.fit_rank >= 3 && !byRole.belt) {
      issues.push({
        code: 'double_volume_clash',
        severity: 'medium',
        rule_id: 'rule_silhouette_thirds_volume',
        title: 'Double-Volume Silhouette Imbalance',
        message: 'Pairing an un-tucked loose/oversized base layer with wide/baggy bottoms loses proportion balance.',
        action: 'Apply Volume Opposition (fitted base layer + wide bottom OR loose base layer + slim bottom) or define the waist.',
        affected_roles: ['top', 'bottom'],
        affected_item_ids: [getItemId(tops[0]), getItemId(bottomsList[0])].filter(Boolean),
        suggested_replacement_criteria: { role: 'top', max_fit_rank: 1 },
      });
      score -= 12;
    }
  }

  // 5. Footwear Formality
  if (shoesList.length > 0 && bottomsList.length > 0) {
    const shoeText = getItemText(shoesList[0]);
    const botText = getItemText(bottomsList[0]);
    const shoeId = getItemId(shoesList[0]);
    if (['oxford', 'balmoral'].some((w) => shoeText.includes(w)) && hasAny(botText, ['jean', 'jeans', 'denim', 'chino', 'chinos', 'short', 'shorts'])) {
      issues.push({
        code: 'footwear_formality_clash',
        severity: 'high',
        rule_id: 'rule_men_footwear_formality_ladder',
        title: 'Balmoral Oxfords Paired with Casual Bottoms',
        message: 'Closed-lacing dress Oxfords clash with casual jeans, chinos, or shorts.',
        action: 'Swap to Derbies, loafers, Chelsea boots, or minimalist sneakers.',
        affected_roles: ['shoes'],
        affected_item_ids: [shoeId].filter(Boolean),
        suggested_replacement_criteria: { role: 'shoes' },
      });
      score -= 16;
    } else if (
      hasAny(shoeText, ['flip-flop', 'flip-flops', 'flip flop', 'flip flops', 'slides', 'כפכפים']) &&
      (hasAny(botText, ['suit', 'trouser', 'slacks', 'blazer', 'midi', 'skirt', 'מחויט']) ||
        ['business', 'work', 'office', 'meeting', 'interview', 'formal'].some((w) => String(occasion || '').toLowerCase().includes(w)))
    ) {
      issues.push({
        code: 'footwear_formality_clash',
        severity: 'high',
        rule_id: 'rule_men_footwear_formality_ladder',
        title: 'Casual Flip-Flops in Professional Look',
        message: 'Rubber flip-flops or slides undercut tailored/work silhouettes.',
        action: 'Replace with loafers, clean minimalist sneakers, flats, or block heels.',
        affected_roles: ['shoes'],
        affected_item_ids: [shoeId].filter(Boolean),
        suggested_replacement_criteria: { role: 'shoes' },
      });
      score -= 18;
    }
  }

  // 6. Base-Layer Comfort & Weather Thermodynamics
  const hasTrueBaseShirt = tops.some((t) => isTrueBaseTopClient(t));
  const woolSweaters = [...tops, ...outerCandidates].filter((g) => isWoolSweaterClient(g));
  if (woolSweaters.length > 0 && !hasTrueBaseShirt && dresses.length === 0) {
    const wsId = getItemId(woolSweaters[0]);
    issues.push({
      code: 'wool_without_base_layer',
      severity: 'high',
      rule_id: 'rule_layering_wool_base_comfort',
      title: 'No Base Layer Under Wool Sweater',
      message: 'This outfit does not include a base layer. Wearing a wool sweater directly against the body might cause discomfort.',
      action: 'Add a light cotton T-shirt, undershirt, or fitted shirt underneath the wool sweater for comfort.',
      affected_roles: outerCandidates.length > 0 ? ['top', 'outerwear'] : ['top'],
      affected_item_ids: wsId ? [wsId] : [],
      suggested_replacement_criteria: { role: 'top' },
    });
    score -= 20;
  } else if ((outerCandidates.length > 0 || tops.length > 0) && !hasTrueBaseShirt && dresses.length === 0) {
    const refItem = outerCandidates[0] || tops[0];
    const refId = getItemId(refItem);
    issues.push({
      code: 'missing_base_layer',
      severity: 'high',
      rule_id: 'rule_layering_mandatory_base_shirt',
      title: 'Mid / Outer Layer Requires Base Layer Underneath',
      message: 'This outfit does not include a base layer. All mid layers (sweaters, hoodies, cardigans, vests) and outer layers / shells require a base layer underneath.',
      action: 'Add a fitted T-shirt, shirt, polo, or thermal base layer underneath.',
      affected_roles: outerCandidates.length > 0 ? ['top', 'outerwear'] : ['top'],
      affected_item_ids: refId ? [refId] : [],
      suggested_replacement_criteria: { role: 'top' },
    });
    score -= 20;
  }

  const parsedWeather = (() => {
    if (!weather) return null;
    if (typeof weather === 'object') {
      const rawTemp = weather.temp_c ?? weather.temperature_c ?? weather.temp;
      const cond = String(weather.condition || weather.description || weather.summary || '').toLowerCase();
      let temp = rawTemp !== undefined && rawTemp !== null && rawTemp !== '' ? Number(rawTemp) : NaN;
      if (!Number.isFinite(temp) && cond) {
        const m = cond.match(/(-?\d+(?:\.\d+)?)\s*°?\s*c\b/i);
        if (m) temp = Number(m[1]);
      }
      return { temp, cond };
    }
    if (typeof weather === 'string') {
      const cond = weather.toLowerCase();
      const m = cond.match(/(-?\d+(?:\.\d+)?)\s*°?\s*c\b/i);
      const temp = m ? Number(m[1]) : NaN;
      return Number.isFinite(temp) || cond ? { temp, cond } : null;
    }
    return null;
  })();

  if (parsedWeather) {
    const { temp, cond } = parsedWeather;
    const isCold = Number.isFinite(temp) && temp <= 12;
    const isCool = Number.isFinite(temp) && temp <= 17.5;
    const isHot = Number.isFinite(temp) && temp >= 28;
    const isRainy = ['rain', 'drizzle', 'shower', 'storm', 'wet', 'גשם'].some((w) => cond.includes(w));

    const SHORTS_TERMS = ['shorts', 'short', 'bermuda', 'capri', 'capris', 'שורטס', 'מכנסיים קצרים', 'מכנס קצר', 'ברמודה', 'شورت'];
    const shortsBottom = bottomsList.find((b) => hasAny(getItemText(b), SHORTS_TERMS));
    if (isCool && shortsBottom) {
      issues.push({
        code: 'weather_thermal_mismatch',
        severity: 'high',
        rule_id: 'rule_weather_transitional_layering',
        title: 'Shorts Too Cold for Weather',
        message: `Shorts are unsuitable for ${Math.round(temp)}°C weather and leave your legs exposed to the cold.`,
        action: 'Replace shorts with full-length trousers or jeans.',
        affected_roles: ['bottom'],
        affected_item_ids: [getItemId(shortsBottom)].filter(Boolean),
        suggested_replacement_criteria: { role: 'bottom' },
      });
      score -= 22;
    }

    const hasWarmTop = tops.some((t) => hasAny(getItemText(t), ['sweater', 'pullover', 'jumper', 'hoodie', 'sweatshirt', 'fleece', 'thermal', 'knit', 'wool', 'סוודר', 'קפוצ\'ון', 'סווטשירט', 'פליז']));
    if ((isCold || (isCool && !hasWarmTop)) && outerCandidates.length === 0) {
      issues.push({
        code: 'weather_thermal_mismatch',
        severity: 'high',
        rule_id: 'rule_thermal_cold_layering',
        title: isCold ? 'Insufficient Thermal Layering for Cold Weather' : 'Insufficient Thermal Layering for Cool Weather',
        message: `Current weather (${Math.round(temp)}°C) is too cool for an unlayered outfit without outerwear.`,
        action: 'Add a structured coat, jacket, blazer, or warm knit mid layer.',
        affected_roles: ['outerwear'],
        affected_item_ids: [],
        suggested_replacement_criteria: { role: 'outerwear' },
      });
      score -= 18;
    }
    if (isHot && outerCandidates.some((ow) => ['puffer', 'parka', 'heavy coat', 'overcoat', 'wool coat', 'trench', 'מעיל'].some((w) => getItemText(ow).includes(w)))) {
      issues.push({
        code: 'weather_thermal_mismatch',
        severity: 'high',
        rule_id: 'rule_thermal_hot_breathability',
        title: 'Heavy Coat in Hot Weather',
        message: `Heavy outer layer is unsuitable for ${Math.round(temp)}°C heat.`,
        action: 'Remove heavy outer layers and keep breathable fabrics.',
        affected_roles: ['outerwear'],
        affected_item_ids: [getItemId(outerCandidates[0])].filter(Boolean),
        suggested_replacement_criteria: { role: 'outerwear' },
      });
      score -= 22;
    }
    if (isRainy && shoesList.some((sh) => ['suede', 'canvas', 'sandal', 'flip-flop', 'flip-flops', 'espadrille'].some((w) => getItemText(sh).includes(w)))) {
      issues.push({
        code: 'weather_thermal_mismatch',
        severity: 'medium',
        rule_id: 'rule_weather_rain_footwear',
        title: 'Rain-Vulnerable Footwear',
        message: 'Suede, canvas, or open sandals are exposed to moisture damage in rainy weather.',
        action: 'Switch to water-resistant leather boots or treated closed-toe footwear.',
        affected_roles: ['shoes'],
        affected_item_ids: [getItemId(shoesList[0])].filter(Boolean),
        suggested_replacement_criteria: { role: 'shoes' },
      });
      score -= 12;
    }
  }

  // 7. Location Geopolitical Guards
  const locLow = String(location || userProfile?.home_location?.country || userProfile?.cultural_context?.region || '').toLowerCase();
  if (locLow) {
    if (CARIBBEAN_CAMO_BAN.some((c) => locLow.includes(c))) {
      const camo = items.find((it) => hasAny(getItemText(it), ['camo', 'camouflage', 'הסוואה']));
      if (camo) {
        issues.push({
          code: 'location_safety_violation',
          severity: 'critical',
          rule_id: 'rule_geopolitical_camouflage_military_ban',
          title: 'Prohibited Camouflage for Location',
          message: `Civilian camouflage is restricted in '${location}'.`,
          action: 'Replace camouflage garments with solid, non-military pieces.',
          affected_roles: [camo._role],
          affected_item_ids: [getItemId(camo)].filter(Boolean),
          suggested_replacement_criteria: { role: camo._role },
        });
        score -= 40;
      }
    }
    if (STRICT_STATE_MODESTY.some((c) => locLow.includes(c))) {
      const rev = items.find((it) => hasAny(getItemText(it), ['shorts', 'mini skirt', 'crop top', 'sleeveless', 'tank top']));
      if (rev) {
        issues.push({
          code: 'location_safety_violation',
          severity: 'critical',
          rule_id: 'rule_geopolitical_state_modesty_regimes',
          title: 'Location Modesty Law Violation',
          message: `Short or sleeveless cuts conflict with public dress codes in '${location}'.`,
          action: 'Cover shoulders and knees with loose, opaque full-length garments.',
          affected_roles: [rev._role],
          affected_item_ids: [getItemId(rev)].filter(Boolean),
          suggested_replacement_criteria: { role: rev._role },
        });
        score -= 40;
      }
    }
  }

  // 8. Event Dress Code
  const occLow = String(occasion || '').toLowerCase();
  const isFormalEvent = ['black tie', 'black-tie', 'white tie', 'business formal', 'interview', 'gala'].some((w) => occLow.includes(w));
  const isCocktail = ['cocktail', 'semi-formal', 'semi formal', 'wedding'].some((w) => occLow.includes(w));
  if (isFormalEvent || isCocktail) {
    const off = items.find((it) => {
      const txt = getItemText(it);
      return hasAny(txt, ['hoodie', 'sweatpants', 'joggers', 'flip-flop', 'flip-flops', 'graphic tee', 'distressed', 'ripped']) ||
        (isFormalEvent && hasAny(txt, ['sneaker', 'sneakers', 'jeans', 'denim', 'shorts']));
    });
    if (off) {
      issues.push({
        code: 'event_dresscode_mismatch',
        severity: 'high',
        rule_id: 'rule_women_dresscode_business_tiers',
        title: 'Too Casual for Scheduled Event',
        message: `Casual garments conflict with '${occasion}' dress-code expectations.`,
        action: 'Upgrade casual garments to tailored formalwear and dress shoes.',
        affected_roles: [off._role],
        affected_item_ids: [getItemId(off)].filter(Boolean),
        suggested_replacement_criteria: { role: off._role },
      });
      score -= 22;
    }
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  const hasBlocking = issues.some((i) => i.severity === 'critical' || i.severity === 'high');

  const suggestedReplacements = {};
  if (Array.isArray(closetItems) && closetItems.length > 0 && issues.length > 0) {
    issues.forEach((iss) => {
      const reps = findBetterFitReplacements(iss, items, closetItems, { userProfile, weather, occasion, location });
      if (reps.length > 0) suggestedReplacements[iss.code] = reps;
    });
  }

  return {
    harmony_score: clampedScore,
    is_aesthetic_pass: !hasBlocking && clampedScore >= 70,
    issues,
    visual_conflicts: visualConflicts,
    tightOverLooseConflict,
    suggested_replacements: suggestedReplacements,
    wardrobe_gap_note: null,
  };
}
