/**
 * Hybrid Closet-to-Avatar Garment Fitting Engine (`closetGarmentFitter.js`)
 *
 * Ports and unifies the anatomical fitting techniques from
 * `scripts/fit_onboarding_garments_to_avatar.py` so ANY closet item curated into
 * an avatar outfit (in AI Stylist, Closet Try-On, Outfit Canvas, Daily Outfit,
 * Suitcase, Style Sandbox, or Onboarding) is fitted to the Default Avatar's
 * `200 x 450` SVG anatomy and dynamically warped to the user's live avatar
 * proportions via 56 horizontal anatomical slices + a triangulated Point-Cloud Mesh.
 *
 * Hybrid Two-Tier Strategy:
 *   - Tier 1 (Real-Photo Alpha-Contour Warping):
 *     When a closet item has a clean, segmented front-facing cutout photo, scans
 *     its per-row alpha contour `[uMin(v), uMax(v)]`, maps its vertical span to
 *     the exact Default Avatar anatomical landmarks (`yChin - 0.6` collar line,
 *     `yShoulders`, `yChest`, `yWaist`, `yHip`, `yCrotch`, `yKnees`, `yAnkles`,
 *     `yFeet`), smoothly aligns each horizontal slice to the avatar's body contour
 *     while preserving natural skirt/robe flare, and builds its 2D Point-Cloud Mesh.
 *   - Tier 2 (Cubic-Bezier Silhouette + Real Fabric Texture Reconstruction):
 *     When a closet item photo is unsegmented (full rectangular background),
 *     heavily asymmetrical/folded, or unavailable due to CORS/network, reconstructs
 *     the garment onto the exact Cubic-Bezier avatar templates (`buildSmoothTorsoAndSleevesPath`,
 *     `buildSmoothTrousersPath`, `buildSmoothSkirtPath`, `buildSmoothShoesPath`)
 *     using its extracted central fabric texture patch, catalog colors, pattern,
 *     and 3D cylindrical shading.
 */

import { getDefaultAvatarAnatomy } from './avatarAnatomyHelpers';
import {
  createShoeOpacityPredicate,
  analyzeShoeBoxOrientation,
  resolvePairOrientationConsensus,
} from './footwearOrientation';
import {
  detectGarmentInteriorOpening,
  applyInteriorOpeningAlphaMask,
  buildOpenFrontBackPanelCanvas,
  stripOpaqueBrightStudioHalos,
} from './fabricPixelSynth';

const SVG_W = 200;
const SVG_H = 450;
const SCALE = 2; // 400 x 900 supersampled Default Avatar canvas
const CANVAS_W = SVG_W * SCALE;
const CANVAS_H = SVG_H * SCALE;

// Cache of fitted closet garment results keyed by `${sex}::${id || url}::${category}::${color}`
const fittedClosetGarmentCache = new Map();
const MAX_FITTED_CACHE_ENTRIES = 24;

function storeFittedClosetCache(key, value) {
  if (fittedClosetGarmentCache.has(key)) {
    fittedClosetGarmentCache.delete(key);
  }
  while (fittedClosetGarmentCache.size >= MAX_FITTED_CACHE_ENTRIES) {
    const oldestKey = fittedClosetGarmentCache.keys().next().value;
    if (oldestKey === undefined) break;
    fittedClosetGarmentCache.delete(oldestKey);
  }
  fittedClosetGarmentCache.set(key, value);
}

export function evictFittedClosetGarmentCache(urlOrId) {
  if (!urlOrId) return;
  const needle = String(urlOrId);
  for (const key of Array.from(fittedClosetGarmentCache.keys())) {
    if (key.includes(needle)) {
      fittedClosetGarmentCache.delete(key);
    }
  }
}

const NAMED_COLOR_HEX = {
  black: '#1F2026',
  charcoal: '#2F343D',
  slate: '#4E5869',
  grey: '#7C828D',
  gray: '#7C828D',
  silver: '#C0C5CE',
  white: '#F4F3EF',
  ivory: '#F5F1E6',
  cream: '#EDE5D2',
  off_white: '#F2EFE9',
  beige: '#D5C3AA',
  tan: '#C4A482',
  camel: '#BC9162',
  khaki: '#BDB094',
  taupe: '#9B8B7A',
  brown: '#5C3E2B',
  chocolate: '#3F271B',
  espresso: '#2E1D14',
  cognac: '#8F4B2A',
  navy: '#1E2D4A',
  blue: '#345E96',
  light_blue: '#98B9E2',
  sky_blue: '#7DB0DE',
  cobalt: '#2048A8',
  indigo: '#283B63',
  denim: '#3B587E',
  teal: '#1F6368',
  turquoise: '#3AA8A8',
  emerald: '#145F37',
  green: '#2A6B47',
  olive: '#5A6338',
  sage: '#8FA189',
  mint: '#9ED2BE',
  red: '#9E2629',
  crimson: '#8C1D24',
  burgundy: '#5F1A27',
  maroon: '#5A1B24',
  wine: '#581826',
  coral: '#D96B56',
  rust: '#9C4328',
  terracotta: '#B55338',
  orange: '#CF6A2D',
  peach: '#EBCFB2',
  pink: '#D88A9E',
  blush: '#E4B7C0',
  rose: '#C4687B',
  magenta: '#A62B69',
  purple: '#5B3773',
  plum: '#4F284B',
  lavender: '#B29EC9',
  lilac: '#C3B1D8',
  yellow: '#D9B44A',
  mustard: '#C4932B',
  gold: '#D4AF37',
};

export function resolveGarmentHexColor(garment = {}) {
  if (typeof garment.hex_color === 'string' && /^#[0-9a-f]{6}$/i.test(garment.hex_color.trim())) {
    return garment.hex_color.trim();
  }
  const candidates = [];
  if (typeof garment.color === 'string') candidates.push(garment.color);
  if (Array.isArray(garment.colors)) {
    garment.colors.forEach((c) => {
      if (typeof c === 'string') candidates.push(c);
      else if (c && typeof c.hex === 'string') candidates.push(c.hex);
      else if (c && typeof c.name === 'string') candidates.push(c.name);
    });
  }
  if (typeof garment.name === 'string') candidates.push(garment.name);
  if (typeof garment.title === 'string') candidates.push(garment.title);

  for (const raw of candidates) {
    const s = String(raw || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s;
    const norm = s.toLowerCase().replace(/[\s-]+/g, '_');
    if (NAMED_COLOR_HEX[norm]) return NAMED_COLOR_HEX[norm];
    for (const [key, hex] of Object.entries(NAMED_COLOR_HEX)) {
      if (norm.includes(key)) return hex;
    }
  }
  return '#334155';
}

export function hexToRgb(hexStr) {
  const h = String(hexStr || '#334155').replace('#', '').trim();
  if (h.length !== 6) return [72, 82, 98];
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return [72, 82, 98];
  return [r, g, b];
}

function adjustRgb(rgb, factor) {
  return [
    Math.max(0, Math.min(255, Math.round(rgb[0] * factor))),
    Math.max(0, Math.min(255, Math.round(rgb[1] * factor))),
    Math.max(0, Math.min(255, Math.round(rgb[2] * factor))),
  ];
}

function rgbCss(rgb, alpha = 1) {
  return alpha >= 1
    ? `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
    : `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

/**
 * Evaluates a Cubic Bezier curve at `steps + 1` points from `t = 0` to `t = 1`.
 */
export function evalCubicBezier(p0, p1, p2, p3, steps = 20) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x =
      u * u * u * p0[0] +
      3 * u * u * t * p1[0] +
      3 * u * t * t * p2[0] +
      t * t * t * p3[0];
    const y =
      u * u * u * p0[1] +
      3 * u * u * t * p1[1] +
      3 * u * t * t * p2[1] +
      t * t * t * p3[1];
    pts.push([x, y]);
  }
  return pts;
}

/**
 * Mirrors `compute_avatar_geometry` in `scripts/fit_onboarding_garments_to_avatar.py`.
 */
export function getDefaultAvatarFitterGeometry(sex = 'female', customAnatomy = null) {
  const a = customAnatomy || getDefaultAvatarAnatomy(sex);
  const isMale = Boolean(a.isMale ?? String(sex).toLowerCase() === 'male');
  const defaultCenterX = Number.isFinite(a.X0) ? a.X0 : 100;
  const wSh = a.wShoulders || (isMale ? 44.0 : 37.62);
  return {
    ...a,
    x0: defaultCenterX,
    isMale,
    neckHeight: (a.yShoulders || 116) - (a.yChin || 100),
    wElbowOut: Number.isFinite(a.wElbowOut) ? a.wElbowOut : wSh + (isMale ? 13.0 : 11.4),
    wElbowIn: Number.isFinite(a.wElbowIn) ? a.wElbowIn : wSh - (isMale ? 7.8 : 7.4),
    wWristOut: Number.isFinite(a.wWristOut) ? a.wWristOut : wSh + (isMale ? 17.0 : 18.4),
    wWristIn: Number.isFinite(a.wWristIn) ? a.wWristIn : wSh + (isMale ? 6.2 : 9.6),
    armThickUpper: isMale ? 9.0 : 7.8,
    armThickElbow: isMale ? 8.2 : 7.0,
    armThickWrist: isMale ? 5.4 : 4.4,
    centerXAtY:
      typeof a.centerXAtY === 'function'
        ? a.centerXAtY
        : () => defaultCenterX,
  };
}

/**
 * Returns true if the garment text describes a hoodie (whose cropped top edge
 * is the top of the hood rather than the neckline/collar).
 */
export function isHoodieGarment(garment = {}) {
  if (!garment) return false;
  const text = `${garment.name || ''} ${garment.title || ''} ${garment.sub_category || ''} ${garment.item_type || ''} ${garment.category || ''}`;
  return /(?:(?:^|[^\p{L}\p{N}])(?:hoodies?|hooded|[הו]?(?:קפוצ['׳’"]?ון|הודי|הודיס)|هودي|capucha|capuche|kapuzen|худи|толстовк\p{L}*)(?=$|[^\p{L}\p{N}])|连帽|卫衣|パーカー|후드)/iu.test(text);
}

/**
 * Returns true if an outerwear piece is a closed pullover/hoodie/sweatshirt
 * that should completely cover an underlying top in 2D previews.
 */
export function isClosedOuterwear(garment = {}) {
  if (!garment) return false;
  const text = `${garment.name || ''} ${garment.title || ''} ${garment.sub_category || ''} ${garment.item_type || ''} ${garment.category || ''}`;
  if (/(?:^|[^\p{L}\p{N}])(?:open[\s-]*front|cardigan|blazer|vest|gilet|kimono|shrug|bolero|poncho|cape|[הו]?(?:קרדיגן|בלייזר|וסט|אפודה|עליונית))(?=$|[^\p{L}\p{N}])/iu.test(text)) {
    return false;
  }
  return /(?:^|[^\p{L}\p{N}])(?:hoodies?|hooded|sweatshirts?|pullovers?|sweaters?|fleeces?|anoraks?|[הו]?(?:קפוצ['׳"]?ון|הודי|הודיס|סווטשירט|סוודר|פליז))(?=$|[^\p{L}\p{N}])/iu.test(text);
}

/**
 * Computes style-dependent rise position (`yTop0` between `g.yWaist` upper limit
 * and `g.yHip` lower limit), pelvis width interpolation, and the absolute
 * crotch ("crunch") barrier (`yCrotchTarget >= g.yCrotch`) for any bottom/pants item.
 */
export function getBottomRiseAndCrotchMetrics(garment = {}, g) {
  const text = `${garment.name || ''} ${garment.title || ''} ${garment.sub_category || ''} ${garment.item_type || ''} ${garment.category || ''}`.toLowerCase();

  const isSkirt = /(?:(?:^|[^\p{L}\p{N}])(?:skirts?|[הו]?(?:חצאית|חצאיות)|تنورة|falda|jupe|rock|gonna|saia|rok|юбка)(?=$|[^\p{L}\p{N}])|半身裙|短裙|长裙|スカート|스커트|치마)/iu.test(text);
  const isBriefOrBikini = /(?:^|[^\p{L}\p{N}])(?:bikinis?|briefs?|thongs?|swim_briefs?|[הו]?(?:תחתונים|ביקיני))(?=$|[^\p{L}\p{N}])/iu.test(text);
  const isShort = /(?:(?:^|[^\p{L}\p{N}])(?:shorts?|trunks?|boxers?|bermudas?|[הו]?(?:שורטס?|קצרים|ברמודה)|شورت|шорты)(?=$|[^\p{L}\p{N}])|短裤|ショートパンツ|반바지)/iu.test(text);
  const isLoose = /(?:(?:^|[^\p{L}\p{N}])(?:wide|loose|palazzo|relaxed|baggy|joggers?|sweatpants?|cargo|[הו]?(?:רחבים|טרנינג|דגמ['״"]?ח))(?=$|[^\p{L}\p{N}])|阔腿|ワイド|와이드)/iu.test(text);

  // Determine style riseRatio in [0.0 (waist upper limit) .. 1.0 (hip lower limit)]
  let riseStyle = 'mid_rise';
  let riseRatio = 0.35;

  if (
    /(?:^|[^\p{L}\p{N}])(?:low[-_\s]*rise|hipster|hip[-_\s]*hugger|גזרה\s*נמוכה)(?=$|[^\p{L}\p{N}])/iu.test(text) ||
    isBriefOrBikini
  ) {
    riseStyle = 'low_rise';
    riseRatio = isBriefOrBikini ? 0.92 : 0.85;
  } else if (
    /(?:^|[^\p{L}\p{N}])(?:high[-_\s]*rise|high[-_\s]*waist|tailored|pleat|dress\s*pants|dress\s*trousers|formal|palazzo|wide[-_\s]*leg|culotte|גזרה\s*גבוהה|מחוייט|פליסה)(?=$|[^\p{L}\p{N}])/iu.test(
      text
    ) ||
    isSkirt
  ) {
    riseStyle = 'high_rise';
    riseRatio = 0.0;
  } else if (
    /(?:^|[^\p{L}\p{N}])(?:joggers?|sweatpants?|track|cargo|relaxed|baggy|trunks?|boxers?|shorts?|טרנינג|שורטס?|מכנסי\s*ים)(?=$|[^\p{L}\p{N}])/iu.test(
      text
    )
  ) {
    riseStyle = 'relaxed_rise';
    riseRatio = 0.62;
  } else {
    // Classic jeans, chinos, straight/slim trousers, leggings, capris
    riseStyle = 'mid_rise';
    riseRatio = 0.35;
  }

  // Clamp yTop0 strictly between g.yWaist (upper limit) and g.yHip (lower limit)
  const rawYTop = g.yWaist + riseRatio * (g.yHip - g.yWaist);
  const yTop0 = Math.max(g.yWaist, Math.min(g.yHip, rawYTop));

  // Absolute Crunch (Crotch) Barrier: pants crunch point can NEVER be higher than avatar's g.yCrotch
  const dropCrotchExtra = isLoose ? 3.2 : 1.0;
  const yCrotchTarget = Math.max(g.yCrotch, g.yCrotch + dropCrotchExtra);

  // Avatar pelvis half-width at any y in [g.yWaist, g.yHip] using smooth cubic Hermite S-curve
  const avatarPelvisHalfWidthAtY = (y) => {
    const t = Math.max(0, Math.min(1, (y - g.yWaist) / Math.max(1, g.yHip - g.yWaist)));
    const s = t * t * (3 - 2 * t);
    return g.wWaist + (g.wHip - g.wWaist) * s;
  };

  return {
    riseStyle,
    riseRatio,
    yTop0,
    yCrotchTarget,
    isSkirt,
    isBriefOrBikini,
    isShort,
    isLoose,
    avatarPelvisHalfWidthAtY,
  };
}

/**
 * Computes the target vertical span `[yTop0, yBot0]`, per-Y anatomical half-width
 * `halfWidthAtY(y)`, and horizontal spine center `centerXAtY(y)` for any closet
 * garment slot & subtype on either the Default Avatar (`customAnatomy = null`)
 * or a Full-Body Photo / Live Avatar (`customAnatomy = photoAnatomy`).
 */
export function getGarmentAnatomicalEnvelope(
  garment = {},
  roleKey = 'top',
  sex = 'female',
  customAnatomy = null
) {
  const g = getDefaultAvatarFitterGeometry(sex, customAnatomy);
  const text = `${garment.name || ''} ${garment.title || ''} ${garment.caption || ''} ${garment.sub_category || ''} ${garment.item_type || ''} ${garment.category || ''} ${garment.neckline || ''}`.replace(/\u00a0/g, ' ').toLowerCase();
  const isOffShoulder = /(?:^|[^\p{L}\p{N}])(?:off[\s_-]*(?:the[\s_-]*)?shoulder|bardot|cold[\s_-]*shoulder|כתפיים\s*חשופות|أكتاف\s*مكشوفة|schulterfrei|hombros\s*descubiertos|épaules\s*dénudées|spalle\s*scoperte|オフショルダー|오프숄더|открытые\s*плечи|露肩)(?=$|[^\p{L}\p{N}])/iu.test(text);
  const isSweetheart = /(?:^|[^\p{L}\p{N}])(?:sweetheart|מחשוף\s*לב|herzausschnitt|escote\s*corazón|col\s*cœur|scollo\s*a\s*cuore|ハートネック|하트넥|вырез\s*сердечком|桃心领)(?=$|[^\p{L}\p{N}])/iu.test(text);
  const isStrapless =
    !isOffShoulder &&
    !isSweetheart &&
    /(?:^|[^\p{L}\p{N}])(?:strapless|tube\s*top|tube\s*dress|bandeau|[הו]?(?:סטרפלס|בנדו))(?=$|[^\p{L}\p{N}])/iu.test(text);

  let yTop0 = g.yChin - 0.6;
  let yBot0 = g.yHip + 3.0;
  let flareExtra = 0;
  let easeMult = 1.04;
  let bottomMetrics = null;

  if (roleKey === 'dress' || roleKey === 'full_body') {
    yTop0 = isStrapless ? g.yChest - 7.5 : isOffShoulder ? g.yShoulders + 1.5 : g.yChin - 0.6;
    const isBallGown = /(?:ball\s*gown|ballgown|ball\s*dress(?:es)?|princess\s*(?:dress|gown)|quincea[nñ]era|prom\s*(?:dress|gown)|שמלת\s*נשף|бальное\s*платье)/iu.test(text);
    const isMermaid = /(?:mermaid|fishtail|trumpet\s*(?:dress|gown)|שמלת\s*בת\s*ים)/iu.test(text);
    const isEveningGown = /(?:evening\s*(?:gown|dress)|formal\s*gown|wedding\s*dress|bridal\s*gown|floor[\s-]*length|שמלת\s*ערב|שמלת\s*כלה|עד\s*הרצפה)/iu.test(text);
    const isBodyconOrPencil = /(?:bodycon|pencil\s*dress|sheath\s*dress|column\s*dress|שמלת\s*בודיקון|שמלה\s*ישרה)/iu.test(text);
    const isFitFlareOrAline = /(?:fit\s*(?:and|&)\s*flare|skater|a[\s-]*line|empire|שמלת\s*גזרת\s*a|שמלה\s*מתרחבת|שמלת\s*אמפייר)/iu.test(text);
    const isMini = /(?:(?:^|[^\p{L}\p{N}])(?:mini|short\s+dress|[הו]?(?:שמלת\s*מיני|שמלה\s*קצרה|מיני|קצרה))(?=$|[^\p{L}\p{N}])|迷你|短裙|ミニ|미니)/iu.test(text);
    const isMidi = /(?:^|[^\p{L}\p{N}])(?:midi|tea[\s-]*length|שמלת\s*מידי|מידי)(?=$|[^\p{L}\p{N}])/iu.test(text);

    if (/(?:^|[^\p{L}\p{N}])(?:one_piece|swimsuit|monokini|bodysuit|בגד\s*ים\s*שלם)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yCrotch + 3.0;
      easeMult = 1.01;
    } else if (isBallGown) {
      yBot0 = g.yFeet + 4.5;
      flareExtra = 32.0;
    } else if (isMermaid) {
      yBot0 = g.yFeet + 4.0;
      flareExtra = 22.0;
    } else if (isEveningGown) {
      yBot0 = g.yFeet + 4.5;
      flareExtra = 20.0;
    } else if (isMini) {
      yBot0 = g.yCrotch + (g.yKnees - g.yCrotch) * 0.55;
      flareExtra = isFitFlareOrAline ? 12.0 : 4.0;
    } else if (/(?:(?:^|[^\p{L}\p{N}])(?:maxi|gown|abaya|kaftan|caftan|jalabiya|galabiya|thobe|kandura|saree|sari|jumpsuit|suit|[הו]?(?:מקסי|ארוכה|עבאיה|כפתן|גלבייה|אוברול))(?=$|[^\p{L}\p{N}])|长款|长裙|マキシ|ロング|맥시|롱)/iu.test(text)) {
      yBot0 = g.yAnkles + 3.0;
      flareExtra = /(?:^|[^\p{L}\p{N}])(?:abaya|kaftan|caftan|jalabiya|galabiya|gown|saree|[הו]?(?:עבאיה|כפתן|גלבייה))(?=$|[^\p{L}\p{N}])/iu.test(text) ? 14.5 : 5.0;
    } else if (isBodyconOrPencil) {
      yBot0 = isMidi ? g.yKnees + 18.0 : g.yKnees + 6.0;
      flareExtra = 2.0;
      easeMult = 1.02;
    } else if (isFitFlareOrAline) {
      yBot0 = isMidi ? g.yKnees + 18.0 : g.yKnees + 6.0;
      flareExtra = 14.0;
    } else {
      yBot0 = isMidi ? g.yKnees + 18.0 : g.yKnees + 6.0;
      flareExtra = 3.5;
    }
  } else if (roleKey === 'outerwear' || roleKey === 'mid_layer') {
    easeMult = roleKey === 'outerwear' ? 1.09 : 1.06;
    if (/(?:^|[^\p{L}\p{N}])(?:crop|bolero|shrug|[הו]?(?:קרופ|עליונית\s*קצרה))(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yWaist + 4.0;
    } else if (/(?:^|[^\p{L}\p{N}])(?:trench|overcoat|duster|cardigan|achkan|sherwani|long\s+coat|maxi\s+coat|parka|[הו]?(?:מעיל\s*ארוך|טרנץ|פארקה))(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yKnees + 14.0;
      flareExtra = 6.5;
    } else if (/(?:^|[^\p{L}\p{N}])(?:bomber|biker|moto|denim|trucker|varsity|harrington|blouson|flight|slim(?:[-\s]?fit)?\b|windbreaker|[הו]?(?:בומבר|ז['׳]?קט\s*ג['׳]?ינס|ז['׳]?קט\s*עור))(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yHip - 1.5;
      flareExtra = 1.5;
    } else {
      yBot0 = g.yHip + 3.0;
      flareExtra = 2.0;
    }
    yTop0 = g.yChin - 0.6;
  } else if (roleKey === 'bottom') {
    bottomMetrics = getBottomRiseAndCrotchMetrics(garment, g);
    yTop0 = bottomMetrics.yTop0;
    easeMult = 1.0;

    if (bottomMetrics.isBriefOrBikini) {
      yBot0 = bottomMetrics.yCrotchTarget + 1.5;
    } else if (bottomMetrics.isSkirt && /(?:(?:^|[^\p{L}\p{N}])(?:mini_skirt|mini\s+skirt|mini|micro|[הו]?(?:חצאית\s*מיני|מיני|קצרה))(?=$|[^\p{L}\p{N}])|迷你|短裙|ミニ|미니)/iu.test(text)) {
      yBot0 = g.yCrotch + (g.yKnees - g.yCrotch) * 0.45;
      flareExtra = 6.0;
    } else if (/(?:^|[^\p{L}\p{N}])(?:skort|חצאית\s*מכנס)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yCrotch + (g.yKnees - g.yCrotch) * 0.45;
      flareExtra = 6.0;
    } else if (/(?:^|[^\p{L}\p{N}])(?:biker\s*shorts?|bike\s*shorts?|cycling\s*shorts?|טייץ\s*קצר)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yCrotch + (g.yKnees - g.yCrotch) * 0.52;
      flareExtra = 0.5;
    } else if (/(?:^|[^\p{L}\p{N}])(?:palazzo|פלאצו)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yFeet - 1.5;
      flareExtra = 9.5;
    } else if (/(?:^|[^\p{L}\p{N}])(?:culottes?|קולוט)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yKnees + 18.0;
      flareExtra = 8.0;
    } else if (/(?:^|[^\p{L}\p{N}])(?:sarong|pareo|סרונג|פראו)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yKnees + 14.0;
      flareExtra = 7.0;
    } else if (bottomMetrics.isShort) {
      yBot0 = /(?:^|[^\p{L}\p{N}])(?:bermuda|ברמודה|knee|עד\s*הברך)(?=$|[^\p{L}\p{N}])/iu.test(text)
        ? g.yKnees - 2.0
        : bottomMetrics.yCrotchTarget + (g.yKnees - bottomMetrics.yCrotchTarget) * 0.48;
      flareExtra = 2.0;
    } else if (bottomMetrics.isSkirt) {
      const isMaxi = /(?:(?:^|[^\p{L}\p{N}])(?:maxi|long|[הו]?(?:מקסי|ארוכה)|ماكسي|طويلة|макси|длинная)(?=$|[^\p{L}\p{N}])|长裙|マキシ|ロング|맥시|롱)/iu.test(text);
      const isPencilSkirt = /(?:(?:^|[^\p{L}\p{N}])(?:pencil|sheath|column|straight|narrow|[הו]?(?:עיפרון|עפרון|ישרה|צמודה))(?=$|[^\p{L}\p{N}])|铅笔裙|タイト|펜슬)/iu.test(text);
      yBot0 = isMaxi ? g.yAnkles + 1.0 : g.yKnees + 22.0;
      flareExtra = isPencilSkirt ? 2.0 : (/(?:^|[^\p{L}\p{N}])(?:pleat|a-line|a_line|flared|[הו]?פליסה|מתרחבת)(?=$|[^\p{L}\p{N}])/iu.test(text) ? 13.0 : 8.0);
    } else if (/(?:^|[^\p{L}\p{N}])(?:capris?|cropped|culottes?|pedal\s*pushers?|three[\s-]*quarters?|3\/4|7\/8|קפרי|שבע\s*שמיניות|מתחת\s*לברך)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yKnees + 16.0;
      flareExtra = 2.5;
    } else {
      yBot0 = g.yAnkles + 2.0;
      flareExtra = bottomMetrics.isLoose ? 5.5 : 1.5;
    }
  } else if (roleKey === 'garter') {
    const isThighGarterOnly =
      /(?:thigh\s*garter|bridal\s*garter|wedding\s*garter|leg\s*garter|בירית\s*ירך)/iu.test(text) &&
      !/(?:belt|suspender|חגורת)/iu.test(text);
    if (isThighGarterOnly) {
      yTop0 = g.yCrotch + 10.0;
      yBot0 = g.yCrotch + 24.0;
    } else {
      yTop0 = g.yWaist + 6.0;
      yBot0 = g.yCrotch + 30.0;
    }
    easeMult = 1.01;
  } else if (roleKey === 'socks') {
    if (/(?:tights|pantyhose|fishnet|גרביונ)/iu.test(text)) {
      yTop0 = g.yWaist + 2.0;
      yBot0 = g.yFeet + 1.0;
    } else if (/(?:stockings?|thigh[\s-]*high|stay[\s-]*ups?|hold[\s-]*ups?|גרבי\s*ירך)/iu.test(text)) {
      yTop0 = g.yCrotch + 16.0;
      yBot0 = g.yFeet + 1.0;
    } else if (/(?:leg\s*warmers?|חותלות)/iu.test(text)) {
      yTop0 = g.yKnees + 4.0;
      yBot0 = g.yAnkles + 4.0;
    } else {
      yTop0 = g.yAnkles - 18.0;
      yBot0 = g.yFeet + 1.0;
    }
    easeMult = 1.01;
  } else if (roleKey === 'shoes') {
    const isBoot = /(?:^|[^\p{L}\p{N}])(?:boot|chelsea|ankle\s*boot|[הו]?(?:מגפיים|מגפי|מגפונים)|بوت)(?=$|[^\p{L}\p{N}])/iu.test(text);
    yTop0 = g.yAnkles - (isBoot ? 6.5 : 2.5);
    yBot0 = g.yFeet + 2.8;
  } else {
    // 'top'
    if (/(?:bralettes?|sports[\s_-]*bras?|bikini[\s_-]*tops?|bra\s*tops?|ברלט|חזיית\s*ספורט)/iu.test(text)) {
      // Factor in 3D shoulder depth & trapezius crest height: flat-lay straps wrap over
      // the shoulder thickness, lifting the worn bralette higher onto the chest/underbust.
      const shoulderRidgeLift = Math.min(13.2, Math.max(10.8, (g.neckHeight || 16.4) * 0.77));
      yTop0 = isStrapless ? g.yChest - 7.5 : g.yShoulders - shoulderRidgeLift;
      yBot0 = g.yChest + 6.0;
      easeMult = 1.01;
    } else if (/(?:corset|bustier|מחוך|בוסטייה)/iu.test(text)) {
      const shoulderRidgeLift = Math.min(10.5, Math.max(8.5, (g.neckHeight || 16.4) * 0.57));
      yTop0 = isStrapless ? g.yChest - 7.5 : g.yShoulders - shoulderRidgeLift;
      yBot0 = g.yWaist + 7.0;
      easeMult = 1.01;
    } else if (/(?:tube\s*top|bandeau|טופ\s*צינור|בנדו)/iu.test(text)) {
      yTop0 = g.yChest - 7.5;
      yBot0 = g.yWaist + 2.0;
    } else if (/(?:^|[^\p{L}\p{N}])(?:crop|belly\s*top|[הו]?(?:קרופ|חולצת\s*בטן))(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yTop0 = isStrapless ? g.yChest - 7.5 : g.yChin - 0.6;
      yBot0 = g.yWaist - 3.5;
    } else if (/(?:peplum|פפלום)/iu.test(text)) {
      yTop0 = isStrapless ? g.yChest - 7.5 : g.yChin - 0.6;
      yBot0 = g.yHip + 2.0;
      flareExtra = 9.0;
    } else {
      yTop0 = isStrapless ? g.yChest - 7.5 : g.yChin - 0.6;
      if (/(?:^|[^\p{L}\p{N}])(?:tunic|kurta|longline|kaftan|galabiya|[הו]?(?:טוניקה|קורטה))(?=$|[^\p{L}\p{N}])/iu.test(text)) {
        yBot0 = g.yCrotch + 26.0;
        flareExtra = 4.5;
      } else {
        yBot0 = g.yHip + 3.0;
        flareExtra = 2.0;
      }
    }
  }

  /**
   * Canonical lower-body minimum half-width covering the rendered avatar's actual
   * hip, upper-thigh, spread-knee, calf, and ankle silhouette (`avatar_female_canonical.png`
   * / `avatar_male_canonical.png`) so skirts and dresses never leave bare hips or thighs exposed.
   */
  const canonicalLowerBodyMinHalfW = (y) => {
    const smooth01 = (a, b, v) => {
      const t = Math.max(0, Math.min(1, (v - a) / Math.max(1e-5, b - a)));
      return t * t * (3 - 2 * t);
    };
    const wWaistMin = g.wWaist + 2.0;
    const wHipMin = Math.max(g.wHip + 5.6, g.isMale ? 39.6 : 38.6);
    const wThighMin = Math.max(g.wHip + 7.8, g.isMale ? 41.2 : 41.2);
    const wCalfMin = Math.max(g.wOuterKnee + 3.8, g.isMale ? 44.8 : 45.4);
    const wAnkleMin = Math.max(g.wOuterAnkle + 2.6, g.isMale ? 41.5 : 44.6);

    if (y <= g.yWaist) return wWaistMin;
    if (y <= g.yHip) {
      // Convex anatomical iliac-crest flare so upper hips & underwear stay fully covered
      const tHip = Math.max(0, Math.min(1, (y - g.yWaist) / Math.max(1e-5, g.yHip - g.yWaist)));
      return wWaistMin + (wHipMin - wWaistMin) * Math.pow(tHip, 0.65);
    }
    const yUpperThigh = g.yCrotch + 16.0;
    if (y <= yUpperThigh) {
      return wHipMin + (wThighMin - wHipMin) * smooth01(g.yHip, yUpperThigh, y);
    }
    const yCalfPeak = g.yKnees + 20.0;
    if (y <= yCalfPeak) {
      return wThighMin + (wCalfMin - wThighMin) * smooth01(yUpperThigh, yCalfPeak, y);
    }
    return wCalfMin + (wAnkleMin - wCalfMin) * smooth01(yCalfPeak, g.yAnkles, y);
  };

  /**
   * Evaluates the target anatomical half-width at any SVG `y` coordinate in `[yTop0, yBot0]`.
   */
  const halfWidthAtY = (y) => {
    if (roleKey === 'shoes') {
      const t = Math.max(0, Math.min(1, (y - yTop0) / Math.max(1, yBot0 - yTop0)));
      return (g.wOuterAnkle + 1.8) * (1 - t) + (g.wFootTip + 2.2) * t;
    }

    if (roleKey === 'bottom' && bottomMetrics) {
      // 1. Waist-to-Hip Pelvis Zone [g.yWaist .. g.yHip]:
      //    Map the pants top hem and upper pelvis directly to the avatar's exact body width at `y`
      //    (e.g., if top hem is at yWaist, width fits avatar's wWaist; if at yHip, fits wHip).
      if (y <= g.yHip) {
        const pelvisHalfW = bottomMetrics.avatarPelvisHalfWidthAtY(y);
        const t = Math.max(0, Math.min(1, (y - g.yWaist) / Math.max(1, g.yHip - g.yWaist)));
        const ease = 1.0 + 1.1 * t;
        if (bottomMetrics.isSkirt) {
          return Math.max(pelvisHalfW + ease, canonicalLowerBodyMinHalfW(y));
        }
        return pelvisHalfW + ease;
      }
      // 2. Skirt flare below hip (always covers the full canonical hip/thigh/calf silhouette)
      if (bottomMetrics.isSkirt) {
        const t = Math.max(0, Math.min(1, (y - g.yHip) / Math.max(1, yBot0 - g.yHip)));
        const minBody = canonicalLowerBodyMinHalfW(y);
        const w0 = Math.max(g.wHip + 6.5, minBody);
        const legOuterAtHem = yBot0 > g.yKnees + 25 ? Math.max(g.wOuterAnkle, 44.0) : Math.max(g.wOuterKnee, 44.2);
        const wEnd = Math.max(minBody + Math.max(0, flareExtra - 2.0), legOuterAtHem + Math.max(3.5, flareExtra * 0.45));
        return Math.max(minBody, w0 + (wEnd - w0) * t);
      }
      // 3. Pants / Jeans / Shorts below hip: follow avatar's outer thigh -> knee -> calf -> ankle
      const wHipOut = g.wHip + (bottomMetrics.isLoose ? 3.6 : 2.3);
      const wKneeOut = g.wOuterKnee + (bottomMetrics.isLoose ? 5.5 : 2.2);
      const wCalfOut = Math.max(wKneeOut, 44.2) + (bottomMetrics.isLoose ? 4.2 : 2.2);
      const wAnkleOut = g.wOuterAnkle + (bottomMetrics.isLoose ? 5.5 : 2.0);
      if (y <= g.yKnees) {
        const t = Math.max(0, Math.min(1, (y - g.yHip) / Math.max(1, g.yKnees - g.yHip)));
        return wHipOut + (wKneeOut - wHipOut) * t;
      }
      const t = Math.max(0, Math.min(1, (y - g.yKnees) / Math.max(1, g.yAnkles - g.yKnees)));
      // Smoothly bow out over the 3D calf (~35% down from knee to ankle) before tapering to ankle
      const calfBump = Math.sin(t * Math.PI) * Math.max(0, wCalfOut - (wKneeOut * (1 - t) + wAnkleOut * t));
      return wKneeOut + (wAnkleOut - wKneeOut) * t + calfBump;
    }

    if (y <= g.yShoulders) {
      const t = Math.max(0, Math.min(1, (y - (g.yChin - 0.6)) / Math.max(1, g.yShoulders - (g.yChin - 0.6))));
      const wCollar = Math.max(6.0, g.wNeck - 0.5);
      const wSh = g.wShoulders * easeMult + 2.0;
      const smoothT = 1 - Math.pow(1 - t, 1.85);
      return wCollar + (wSh - wCollar) * smoothT;
    }
    if (y <= g.yChest) {
      const t = (y - g.yShoulders) / Math.max(1, g.yChest - g.yShoulders);
      const w0 = g.wShoulders * easeMult + 2.0;
      const w1 = (g.wChest + 3.2) * easeMult;
      return w0 + (w1 - w0) * t;
    }
    if (y <= g.yWaist) {
      const t = (y - g.yChest) / Math.max(1, g.yWaist - g.yChest);
      const w0 = (g.wChest + 3.2) * easeMult;
      const w1 = (flareExtra >= 10 ? Math.max(g.wWaist + 5.5, g.wChest * 0.94) : g.wWaist + 2.2) * easeMult;
      return w0 + (w1 - w0) * t;
    }
    if (y <= g.yHip) {
      const t = (y - g.yWaist) / Math.max(1, g.yHip - g.yWaist);
      const w0 = (flareExtra >= 10 ? Math.max(g.wWaist + 5.5, g.wChest * 0.94) : g.wWaist + 2.2) * easeMult;
      const w1 = (g.wHip + 2.6 + flareExtra * 0.35) * easeMult;
      return w0 + (w1 - w0) * t;
    }
    // Below hip down to knees/ankles for dresses/outerwear/long tops
    const t = Math.max(0, Math.min(1, (y - g.yHip) / Math.max(1, yBot0 - g.yHip)));
    const w0 = (g.wHip + 2.6 + flareExtra * 0.35) * easeMult;
    const legOuterAtHem = yBot0 > g.yKnees + 20 ? g.wOuterAnkle : g.wOuterKnee;
    const wEnd = Math.max(g.wHip + flareExtra, legOuterAtHem + flareExtra);
    return w0 + (wEnd - w0) * t;
  };

  /**
   * Evaluates the inner-leg half-width (distance from centerline `x0` to inner thigh/knee/ankle seam)
   * for pants/shorts below `yCrotchTarget` so trouser legs cover the avatar's inner leg contour.
   */
  const innerLegHalfWidthAtY = (y) => {
    const yCr = bottomMetrics ? bottomMetrics.yCrotchTarget : g.yCrotch + 1.0;
    if (y <= yCr) return 0;
    const isLoose = Boolean(bottomMetrics?.isLoose);
    const wInKn = Math.max(2.2, g.wInnerKnee - (isLoose ? 2.8 : 1.5));
    const wInAn = Math.max(2.2, g.wInnerAnkle - (isLoose ? 2.4 : 1.2));
    if (y <= g.yKnees) {
      const t = Math.max(0, Math.min(1, (y - yCr) / Math.max(1, g.yKnees - yCr)));
      // Smoothly open from 0 at crotch to wInKn at knee
      return wInKn * Math.pow(t, 0.78);
    }
    const t = Math.max(0, Math.min(1, (y - g.yKnees) / Math.max(1, g.yAnkles - g.yKnees)));
    return wInKn + (wInAn - wInKn) * t;
  };

  const centerXAtY = (y) => g.centerXAtY(y);
  const spanAtY = (y) => {
    const cx = centerXAtY(y);
    const hw = halfWidthAtY(y);
    return { xLeft: cx - hw, xRight: cx + hw, centerX: cx, halfWidth: hw };
  };

  return {
    g,
    yTop0,
    yBot0,
    yCrotchTarget: bottomMetrics ? bottomMetrics.yCrotchTarget : g.yCrotch,
    riseStyle: bottomMetrics ? bottomMetrics.riseStyle : null,
    riseRatio: bottomMetrics ? bottomMetrics.riseRatio : null,
    bottomMetrics,
    flareExtra,
    easeMult,
    isStrapless,
    halfWidthAtY,
    canonicalLowerBodyMinHalfW,
    innerLegHalfWidthAtY,
    centerXAtY,
    spanAtY,
  };
}

/**
 * Builds the 2D Point-Cloud Mesh (`rows x cols` vertices + triangulated wireframe)
 * from an alpha crop (`alphaData`, `cw`, `ch`) and `default_viewbox`, matching
 * `build_point_cloud_mesh` in `scripts/fit_onboarding_garments_to_avatar.py`.
 */
export function buildPointCloudMeshFromAlpha(alphaData, cw, ch, defaultViewbox, sex = 'female', roleKey = 'top') {
  const g = getDefaultAvatarFitterGeometry(sex);
  const vx = defaultViewbox.x;
  const vy = defaultViewbox.y;
  const vw = Math.max(1.0, defaultViewbox.width);
  const vh = Math.max(1.0, defaultViewbox.height);

  const rows = roleKey === 'shoes' ? 4 : 8;
  const cols = 5;
  const vertices = [];
  const gridIdx = new Map();

  const classifyZone = (svgY) => {
    if (svgY <= g.yShoulders + 6) return 'shoulders';
    if (svgY <= (g.yChest + g.yWaist) * 0.5) return 'chest';
    if (svgY <= (g.yWaist + g.yHip) * 0.5) return 'waist';
    if (svgY <= g.yCrotch + 10) return 'hip';
    if (svgY <= g.yKnees + 15) return 'knee';
    if (svgY <= g.yAnkles + 6) return 'ankle';
    return 'feet';
  };

  let minOpaqueY = -1;
  let maxOpaqueY = -1;
  if (alphaData && cw > 1 && ch > 1) {
    for (let y = 0; y < ch; y++) {
      const rowOff = y * cw;
      for (let x = 0; x < cw; x++) {
        if (alphaData[rowOff + x] > 25) {
          if (minOpaqueY === -1) minOpaqueY = y;
          maxOpaqueY = y;
          break;
        }
      }
    }
  }
  const pyStart = minOpaqueY !== -1 && maxOpaqueY > minOpaqueY + 2 ? minOpaqueY + 1 : 0;
  const pyEnd =
    minOpaqueY !== -1 && maxOpaqueY > minOpaqueY + 2
      ? Math.max(pyStart + 1, maxOpaqueY - 1)
      : Math.max(1, ch - 1);

  for (let r = 0; r < rows; r++) {
    const tRow = r / (rows - 1);
    const py = Math.min(ch - 1, Math.max(0, Math.round(pyStart + tRow * (pyEnd - pyStart))));
    const vNorm = ch > 1 ? py / (ch - 1) : tRow;
    const halfBand = r === 0 || r === rows - 1 ? 3 : Math.max(2, Math.floor(ch / 45));
    const bandY0 = Math.max(0, py - halfBand);
    const bandY1 = Math.min(ch, py + halfBand + 1);

    let minOpaqueX = -1;
    let maxOpaqueX = -1;
    if (alphaData && cw > 1 && ch > 1) {
      for (let x = 0; x < cw; x++) {
        let hit = false;
        for (let y = bandY0; y < bandY1; y++) {
          if (alphaData[y * cw + x] > 25) {
            hit = true;
            break;
          }
        }
        if (hit) {
          if (minOpaqueX === -1) minOpaqueX = x;
          maxOpaqueX = x;
        }
      }
    }

    const uMin = minOpaqueX !== -1 && maxOpaqueX > minOpaqueX ? minOpaqueX / Math.max(1, cw - 1) : 0.25;
    const uMax = minOpaqueX !== -1 && maxOpaqueX > minOpaqueX ? maxOpaqueX / Math.max(1, cw - 1) : 0.75;
    const svgY = vy + vNorm * vh;
    const zone = classifyZone(svgY);

    for (let c = 0; c < cols; c++) {
      const tCol = c / (cols - 1);
      const uNorm = uMin + tCol * (uMax - uMin);
      const svgX = vx + uNorm * vw;
      const idx = vertices.length;
      gridIdx.set(`${r},${c}`, idx);
      vertices.push({
        u: Number(uNorm.toFixed(4)),
        v: Number(vNorm.toFixed(4)),
        svg_x: Number(svgX.toFixed(2)),
        svg_y: Number(svgY.toFixed(2)),
        zone,
        is_edge: Boolean(c === 0 || c === cols - 1 || r === 0 || r === rows - 1),
        is_center: Boolean(c === Math.floor(cols / 2)),
      });
    }
  }

  const triangles = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i00 = gridIdx.get(`${r},${c}`);
      const i10 = gridIdx.get(`${r},${c + 1}`);
      const i01 = gridIdx.get(`${r + 1},${c}`);
      const i11 = gridIdx.get(`${r + 1},${c + 1}`);
      triangles.push([i00, i10, i11]);
      triangles.push([i00, i11, i01]);
    }
  }

  return {
    rows,
    cols,
    vertices,
    triangles,
  };
}

/**
 * Inspects a cropped garment image's alpha channel to determine whether it is a
 * clean segmented garment cutout suitable for Tier 1 Real-Photo Contour Warping
 * or whether it should fall back to Tier 2 Cubic-Bezier Silhouette Reconstruction.
 */
export function assessPhotoContourQuality(croppedAlpha, cropW, cropH, roleKey = 'top') {
  if (!croppedAlpha || cropW < 16 || cropH < 16) {
    return { canWarpPhoto: false, reason: 'too_small' };
  }

  let opaqueCount = 0;
  let borderOpaqueCount = 0;
  const totalPixels = cropW * cropH;
  const borderTotal = 2 * cropW + 2 * cropH;

  for (let y = 0; y < cropH; y++) {
    const rowOff = y * cropW;
    for (let x = 0; x < cropW; x++) {
      const a = croppedAlpha[rowOff + x];
      if (a > 25) {
        opaqueCount++;
        if (y === 0 || y === cropH - 1 || x === 0 || x === cropW - 1) {
          borderOpaqueCount++;
        }
      }
    }
  }

  const coverageRatio = opaqueCount / Math.max(1, totalPixels);
  const borderRatio = borderOpaqueCount / Math.max(1, borderTotal);

  // Unsegmented rectangular background photo (almost 100% opaque rectangle)
  if (coverageRatio > 0.95 && borderRatio > 0.92) {
    return { canWarpPhoto: false, reason: 'unsegmented_rectangle', coverageRatio };
  }

  if (coverageRatio < 0.08) {
    return { canWarpPhoto: false, reason: 'sparse_alpha', coverageRatio };
  }

  // Measure horizontal symmetry across 16 vertical slices
  const BANDS = 16;
  const leftU = new Float64Array(BANDS);
  const rightU = new Float64Array(BANDS);
  let validBands = 0;
  let centerDeviationSum = 0;

  for (let b = 0; b < BANDS; b++) {
    const y0 = Math.floor((b / BANDS) * cropH);
    const y1 = Math.max(y0 + 1, Math.floor(((b + 1) / BANDS) * cropH));
    let minX = -1;
    let maxX = -1;
    for (let x = 0; x < cropW; x++) {
      let hit = false;
      for (let y = y0; y < y1; y++) {
        if (croppedAlpha[y * cropW + x] > 25) {
          hit = true;
          break;
        }
      }
      if (hit) {
        if (minX === -1) minX = x;
        maxX = x;
      }
    }
    if (minX !== -1 && maxX > minX + 2) {
      const u0 = minX / Math.max(1, cropW - 1);
      const u1 = maxX / Math.max(1, cropW - 1);
      leftU[b] = u0;
      rightU[b] = u1;
      const mid = 0.5 * (u0 + u1);
      centerDeviationSum += Math.abs(mid - 0.5);
      validBands++;
    } else {
      leftU[b] = 0.15;
      rightU[b] = 0.85;
    }
  }

  if (validBands < 6) {
    return { canWarpPhoto: false, reason: 'insufficient_bands', coverageRatio };
  }

  const meanCenterDeviation = centerDeviationSum / validBands;
  // Heavily lopsided/folded garment pile
  if (meanCenterDeviation > 0.24 && roleKey !== 'shoes') {
    return { canWarpPhoto: false, reason: 'asymmetrical_cutout', meanCenterDeviation };
  }

  return {
    canWarpPhoto: true,
    coverageRatio,
    meanCenterDeviation,
    leftU,
    rightU,
  };
}

/**
 * Detects the normalized vertical position `vCrotchPhoto` (`0..1` from top of cropped pants)
 * where the single pelvis/fly span splits into separated left and right trouser legs.
 * Used to enforce the absolute Crunch (Crotch) Barrier (`yCrotch_pants >= avatar.yCrotch`).
 */
export function detectPantsCrotchRatio(croppedAlpha, cropW, cropH, isShort = false) {
  const defaultRatio = isShort ? 0.56 : 0.28;
  if (!croppedAlpha || cropW < 16 || cropH < 16) return defaultRatio;

  const yStart = Math.floor(cropH * 0.14);
  const yEnd = Math.floor(cropH * (isShort ? 0.82 : 0.62));
  let consecutiveSplitRows = 0;

  for (let y = yStart; y <= yEnd; y++) {
    const rowOff = y * cropW;
    let minX = -1;
    let maxX = -1;
    for (let x = 0; x < cropW; x++) {
      if (croppedAlpha[rowOff + x] > 65) {
        if (minX === -1) minX = x;
        maxX = x;
      }
    }
    const span = maxX - minX;
    if (minX === -1 || span < cropW * 0.25) continue;

    // Check central 34% corridor of [minX, maxX] for an interior leg-split gap
    const c0 = Math.max(minX + 2, Math.floor(minX + span * 0.33));
    const c1 = Math.min(maxX - 2, Math.ceil(minX + span * 0.67));
    let hasLeftLeg = false;
    for (let x = minX; x < c0; x++) {
      if (croppedAlpha[rowOff + x] > 65) {
        hasLeftLeg = true;
        break;
      }
    }
    let hasRightLeg = false;
    for (let x = c1 + 1; x <= maxX; x++) {
      if (croppedAlpha[rowOff + x] > 65) {
        hasRightLeg = true;
        break;
      }
    }

    let maxGapRun = 0;
    let curGap = 0;
    for (let x = c0; x <= c1; x++) {
      if (croppedAlpha[rowOff + x] <= 65) {
        curGap++;
        if (curGap > maxGapRun) maxGapRun = curGap;
      } else {
        curGap = 0;
      }
    }

    if (hasLeftLeg && hasRightLeg && maxGapRun >= Math.max(2, Math.floor(cropW * 0.025))) {
      consecutiveSplitRows++;
      if (consecutiveSplitRows >= 3) {
        const splitY = y - 2;
        const ratio = splitY / Math.max(1, cropH - 1);
        return isShort
          ? Math.max(0.32, Math.min(0.76, ratio))
          : Math.max(0.18, Math.min(0.52, ratio));
      }
    } else {
      consecutiveSplitRows = 0;
    }
  }

  return defaultRatio;
}

/**
 * Analyzes a cropped footwear alpha mask (`croppedAlpha`, `cropW`, `cropH`) to determine
 * whether the image shows a **pair of shoes** side-by-side (`isPaired = true`) or a
 * **single shoe** (`isPaired = false`).
 *
 * When `isPaired === true`, finds the exact vertical split column `splitX` separating
 * the left shoe from the right shoe and returns each individual shoe's tight bounding box
 * (`leftBox`, `rightBox`) so exactly ONE shoe is mapped onto each of the avatar's feet.
 */
export function analyzeFootwearCutout(croppedAlpha, cropW, cropH) {
  const fullBox = { x: 0, y: 0, w: Math.max(1, cropW), h: Math.max(1, cropH) };
  if (!croppedAlpha || cropW < 8 || cropH < 8) {
    return { isPaired: false, splitX: Math.floor(cropW * 0.5), leftBox: fullBox, rightBox: fullBox };
  }

  const minRunWidth = Math.max(2, Math.floor(cropW * 0.035));
  const splitGapMidpoints = [];

  // 1. Scan rows for 2+ horizontal opaque islands separated by a gap near the center
  for (let y = 0; y < cropH; y++) {
    const rowOff = y * cropW;
    const runs = [];
    let inRun = false;
    let runStart = 0;
    for (let x = 0; x < cropW; x++) {
      if (croppedAlpha[rowOff + x] > 40) {
        if (!inRun) {
          inRun = true;
          runStart = x;
        }
      } else if (inRun) {
        if (x - runStart >= minRunWidth) {
          runs.push({ start: runStart, end: x - 1 });
        }
        inRun = false;
      }
    }
    if (inRun && cropW - runStart >= minRunWidth) {
      runs.push({ start: runStart, end: cropW - 1 });
    }

    if (runs.length >= 2) {
      // Find the gap between consecutive runs closest to the horizontal center (0.5 * cropW)
      let bestGapMid = null;
      let bestDist = Infinity;
      for (let i = 0; i < runs.length - 1; i++) {
        const gapStart = runs[i].end + 1;
        const gapEnd = runs[i + 1].start - 1;
        const gapMid = 0.5 * (gapStart + gapEnd);
        if (gapMid >= cropW * 0.25 && gapMid <= cropW * 0.75) {
          const dist = Math.abs(gapMid - cropW * 0.5);
          if (dist < bestDist) {
            bestDist = dist;
            bestGapMid = gapMid;
          }
        }
      }
      if (bestGapMid !== null) {
        splitGapMidpoints.push(bestGapMid);
      }
    }
  }

  // 2. Compute column opacity profiles (full height, upper 45% collar zone, lower 35% toe zone)
  const colCount = new Float64Array(cropW);
  const topColCount = new Float64Array(cropW);
  const botColCount = new Float64Array(cropW);
  const topH = Math.max(1, Math.floor(cropH * 0.45));
  const botStartY = Math.min(cropH - 1, Math.floor(cropH * 0.65));

  for (let x = 0; x < cropW; x++) {
    let allC = 0;
    let topC = 0;
    let botC = 0;
    for (let y = 0; y < cropH; y++) {
      if (croppedAlpha[y * cropW + x] > 40) {
        allC++;
        if (y < topH) topC++;
        if (y >= botStartY) botC++;
      }
    }
    colCount[x] = allC / cropH;
    topColCount[x] = topC / topH;
    botColCount[x] = botC / Math.max(1, cropH - botStartY);
  }

  const lStart = Math.max(0, Math.floor(cropW * 0.10));
  const lEnd = Math.max(lStart + 1, Math.floor(cropW * 0.44));
  const rStart = Math.min(cropW - 2, Math.ceil(cropW * 0.56));
  const rEnd = Math.min(cropW - 1, Math.ceil(cropW * 0.90));

  let leftPeakX = Math.floor(cropW * 0.25);
  let leftPeakVal = 0;
  let topLeftPeak = 0;
  for (let x = lStart; x <= lEnd; x++) {
    if (colCount[x] > leftPeakVal) {
      leftPeakVal = colCount[x];
      leftPeakX = x;
    }
    if (topColCount[x] > topLeftPeak) topLeftPeak = topColCount[x];
  }

  let rightPeakX = Math.floor(cropW * 0.75);
  let rightPeakVal = 0;
  let topRightPeak = 0;
  for (let x = rStart; x <= rEnd; x++) {
    if (colCount[x] > rightPeakVal) {
      rightPeakVal = colCount[x];
      rightPeakX = x;
    }
    if (topColCount[x] > topRightPeak) topRightPeak = topColCount[x];
  }

  const searchX0 = Math.max(Math.floor(cropW * 0.32), Math.min(leftPeakX + 1, Math.floor(cropW * 0.45)));
  const searchX1 = Math.min(Math.ceil(cropW * 0.68), Math.max(rightPeakX - 1, Math.ceil(cropW * 0.55)));
  let valleyX = Math.floor(cropW * 0.5);
  let valleyScore = Infinity;
  for (let x = searchX0; x <= searchX1; x++) {
    const score = colCount[x] + 0.75 * topColCount[x] + 0.45 * botColCount[x];
    if (score < valleyScore) {
      valleyScore = score;
      valleyX = x;
    }
  }

  // 3. Measure vertical span symmetry between left half [8%..44%] and right half [56%..92%]
  let leftMinY = cropH;
  let leftMaxY = 0;
  let rightMinY = cropH;
  let rightMaxY = 0;
  for (let y = 0; y < cropH; y++) {
    const rowOff = y * cropW;
    for (let x = lStart; x <= lEnd; x++) {
      if (croppedAlpha[rowOff + x] > 40) {
        if (y < leftMinY) leftMinY = y;
        if (y > leftMaxY) leftMaxY = y;
      }
    }
    for (let x = rStart; x <= rEnd; x++) {
      if (croppedAlpha[rowOff + x] > 40) {
        if (y < rightMinY) rightMinY = y;
        if (y > rightMaxY) rightMaxY = y;
      }
    }
  }

  const splitRowRatio = splitGapMidpoints.length / Math.max(1, cropH);
  const minPeak = Math.min(leftPeakVal, rightPeakVal);
  const minTopPeak = Math.min(topLeftPeak, topRightPeak);
  const hasFullValley = minPeak > 0.2 && colCount[valleyX] <= minPeak * 0.84;
  const hasTopCollarValley = minTopPeak > 0.15 && topColCount[valleyX] <= minTopPeak * 0.78;
  const bothSidesReachTopAndBottom =
    leftMinY <= cropH * 0.24 &&
    rightMinY <= cropH * 0.24 &&
    leftMaxY >= cropH * 0.76 &&
    rightMaxY >= cropH * 0.76 &&
    cropW / Math.max(1, cropH) >= 0.48;

  const isPaired =
    splitGapMidpoints.length >= Math.max(2, Math.floor(cropH * 0.05)) ||
    splitRowRatio >= 0.05 ||
    hasFullValley ||
    hasTopCollarValley ||
    bothSidesReachTopAndBottom;

  let splitX = valleyX;
  if (splitGapMidpoints.length >= 2) {
    const sorted = splitGapMidpoints.toSorted((a, b) => a - b);
    const medianGap = sorted[Math.floor(sorted.length * 0.5)];
    splitX = Math.round(0.65 * medianGap + 0.35 * valleyX);
  }
  splitX = Math.max(Math.floor(cropW * 0.32), Math.min(Math.ceil(cropW * 0.68), splitX));

  if (!isPaired) {
    return { isPaired: false, splitX, leftBox: fullBox, rightBox: fullBox };
  }

  const computeHalfBox = (xStart, xEndInclusive) => {
    let bx0 = xEndInclusive;
    let by0 = cropH - 1;
    let bx1 = xStart;
    let by1 = 0;
    let found = false;
    for (let y = 0; y < cropH; y++) {
      const rowOff = y * cropW;
      for (let x = xStart; x <= xEndInclusive; x++) {
        if (croppedAlpha[rowOff + x] > 35) {
          found = true;
          if (x < bx0) bx0 = x;
          if (x > bx1) bx1 = x;
          if (y < by0) by0 = y;
          if (y > by1) by1 = y;
        }
      }
    }
    if (!found || bx1 <= bx0 + 2 || by1 <= by0 + 2) {
      return {
        x: xStart,
        y: 0,
        w: Math.max(1, xEndInclusive - xStart + 1),
        h: cropH,
      };
    }
    return {
      x: bx0,
      y: by0,
      w: Math.max(1, bx1 - bx0 + 1),
      h: Math.max(1, by1 - by0 + 1),
    };
  };

  const leftBox = computeHalfBox(0, Math.max(0, splitX - 1));
  const rightBox = computeHalfBox(Math.min(cropW - 1, splitX), cropW - 1);

  return {
    isPaired: true,
    splitX,
    leftBox,
    rightBox,
  };
}

/**
 * Determines whether 2D footwear cutout boxes are upside down (overhead top-down
 * wearer POV with `toeUp === true`) so 2D Outfit Canvas rotates each shoe 180 deg
 * and swaps left/right pair slots onto the front-facing avatar's feet.
 */
export function detectFootwear2DOrientation(cropRgba, cropW, cropH, shoeAnalysis, garment = null) {
  const neutral = {
    flipLeft180: false,
    flipRight180: false,
    swapPair: false,
    flipSingle180: false,
  };
  if (!cropRgba || cropW < 8 || cropH < 8) {
    return neutral;
  }
  if (!shoeAnalysis?.isPaired && cropW / Math.max(1, cropH) > 1.25) {
    return neutral;
  }

  const isOpaque = createShoeOpacityPredicate(cropRgba, cropW, cropH);
  const bootText = [
    garment?.sub_category,
    garment?.subcategory,
    garment?.item_name,
    garment?.item_type,
    garment?.name,
    garment?.title,
    garment?.caption,
    garment?.description,
    garment?.category,
  ]
    .filter(Boolean)
    .join(' ');
  const isBoot = /(?:^|[^\p{L}\p{N}])(?:boots?|booties?|chelseas?|chukkas?|[הו]?(?:מגפיים|מגפי|מגפונים)|بوت|ботильон|сапог|stiefel|botas?|bottes?)(?=$|[^\p{L}\p{N}])/iu.test(bootText);

  const shouldFlipBox = (boxInfo) =>
    Boolean(
      boxInfo?.toeUp &&
      !boxInfo.isFrontThreeQuarter &&
      (!isBoot || boxInfo.hasOverheadCavity) &&
      (boxInfo.boxAspect === undefined || boxInfo.boxAspect > 0.34)
    );

  if (shoeAnalysis?.isPaired) {
    const toRegionBox = (box) => ({
      px0: Math.max(0, box.x),
      py0: Math.max(0, box.y),
      px1: Math.min(cropW - 1, box.x + box.w - 1),
      py1: Math.min(cropH - 1, box.y + box.h - 1),
    });
    const analyzed = [
      toRegionBox(shoeAnalysis.leftBox),
      toRegionBox(shoeAnalysis.rightBox),
    ].map((rb) => analyzeShoeBoxOrientation(cropRgba, cropW, cropH, rb, isOpaque));
    resolvePairOrientationConsensus(analyzed);

    const flipLeft180 = shouldFlipBox(analyzed[0]);
    const flipRight180 = shouldFlipBox(analyzed[1]);
    return {
      flipLeft180,
      flipRight180,
      swapPair: flipLeft180 && flipRight180,
      flipSingle180: false,
      boxes: analyzed,
    };
  }

  const single = analyzeShoeBoxOrientation(
    cropRgba,
    cropW,
    cropH,
    { px0: 0, py0: 0, px1: cropW - 1, py1: cropH - 1 },
    isOpaque
  );
  return {
    flipLeft180: false,
    flipRight180: false,
    swapPair: false,
    flipSingle180: shouldFlipBox(single),
    boxes: [single],
  };
}

/**
 * Detects and crops off a protruding hood dome at the top of a hoodie cutout so
 * 2D anterior rendering starts cleanly at the collar/shoulder junction (matching
 * the 3D Dressing Room anterior view) without colliding with the avatar's neck/chin.
 */
export function stripProtrudingHoodFromCrop(cropCanvas, croppedAlpha, cropW, cropH) {
  if (!croppedAlpha || cropW < 24 || cropH < 32) {
    return { cropCanvas, croppedAlpha, cropW, cropH, yCut: 0, hoodStripped: false };
  }

  const maxScanY = Math.min(cropH - 1, Math.floor(cropH * 0.68));
  const rawSpanU = new Float64Array(maxScanY + 1);
  for (let y = 0; y <= maxScanY; y++) {
    const rowOff = y * cropW;
    let minX = -1;
    let maxX = -1;
    for (let x = 0; x < cropW; x++) {
      if (croppedAlpha[rowOff + x] > 60) {
        if (minX === -1) minX = x;
        maxX = x;
      }
    }
    rawSpanU[y] = minX !== -1 && maxX > minX ? (maxX - minX) / Math.max(1, cropW - 1) : 0;
  }

  const spanU = new Float64Array(maxScanY + 1);
  for (let y = 0; y <= maxScanY; y++) {
    let sum = 0;
    let cnt = 0;
    for (let k = Math.max(0, y - 2); k <= Math.min(maxScanY, y + 2); k++) {
      if (rawSpanU[k] > 0) {
        sum += rawSpanU[k];
        cnt++;
      }
    }
    spanU[y] = cnt > 0 ? sum / cnt : 0;
  }

  // Skip thin hanger hooks / strap stalks at the top edge before locating the hood cap.
  let yHoodStart = Math.floor(cropH * 0.03);
  const hoodStartLim = Math.min(maxScanY, Math.floor(cropH * 0.22));
  for (let y = 0; y <= hoodStartLim; y++) {
    if (spanU[y] >= 0.08) {
      yHoodStart = y;
      break;
    }
  }

  const bodySpans = [];
  for (let y = Math.floor(cropH * 0.36); y <= Math.min(maxScanY, Math.floor(cropH * 0.66)); y++) {
    if (spanU[y] > 0.15) bodySpans.push(spanU[y]);
  }
  bodySpans.sort((a, b) => a - b);
  const bodySpanU =
    bodySpans.length > 0 ? bodySpans[Math.floor(bodySpans.length * 0.75)] : 0.85;

  const hoodTopSpans = [];
  const hoodTopY0 = Math.min(maxScanY, yHoodStart + Math.floor(cropH * 0.02));
  const hoodTopY1 = Math.min(maxScanY, yHoodStart + Math.floor(cropH * 0.12));
  for (let y = hoodTopY0; y <= hoodTopY1; y++) {
    if (spanU[y] >= 0.06) hoodTopSpans.push(spanU[y]);
  }
  hoodTopSpans.sort((a, b) => a - b);
  const hoodTopSpanU =
    hoodTopSpans.length > 0 ? hoodTopSpans[Math.floor(hoodTopSpans.length * 0.5)] : 0;

  // Only strip when a narrow protruding hood cap actually exists above wider shoulders
  if (!hoodTopSpanU || hoodTopSpanU <= 0.05 || hoodTopSpanU >= bodySpanU * 0.68) {
    return { cropCanvas, croppedAlpha, cropW, cropH, yCut: 0, hoodStripped: false };
  }

  const flareTarget = hoodTopSpanU + 0.30 * (bodySpanU - hoodTopSpanU);
  let yFlare = Math.floor(cropH * 0.24);
  let foundFlare = false;
  const flareScanStart = Math.max(yHoodStart + Math.floor(cropH * 0.06), Math.floor(cropH * 0.10));
  const flareScanEnd = Math.min(maxScanY, Math.floor(cropH * 0.48));
  for (let y = flareScanStart; y <= flareScanEnd; y++) {
    if (spanU[y] >= flareTarget) {
      yFlare = y;
      foundFlare = true;
      break;
    }
  }
  if (!foundFlare) {
    return { cropCanvas, croppedAlpha, cropW, cropH, yCut: 0, hoodStripped: false };
  }

  const yCut = Math.max(
    Math.round(cropH * 0.10),
    Math.min(Math.round(cropH * 0.44), yFlare)
  );
  const newH = Math.max(16, cropH - yCut);
  const trimmedAlpha = croppedAlpha.subarray(yCut * cropW, (yCut + newH) * cropW);
  if (!cropCanvas || typeof document === 'undefined') {
    return {
      cropCanvas: cropCanvas || null,
      croppedAlpha: trimmedAlpha,
      cropW,
      cropH: newH,
      yCut,
      hoodStripped: true,
    };
  }
  const trimmedCanvas = document.createElement('canvas');
  trimmedCanvas.width = cropW;
  trimmedCanvas.height = newH;
  const trimmedCtx = trimmedCanvas.getContext('2d', { willReadFrequently: true });
  if (!trimmedCtx) {
    return { cropCanvas, croppedAlpha, cropW, cropH, yCut: 0, hoodStripped: false };
  }
  trimmedCtx.drawImage(cropCanvas, 0, yCut, cropW, newH, 0, 0, cropW, newH);

  return {
    cropCanvas: trimmedCanvas,
    croppedAlpha: trimmedAlpha,
    cropW,
    cropH: newH,
    yCut,
    hoodStripped: true,
  };
}

function medianNumber(values, fallback = 0) {
  if (!values || values.length === 0) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Computes clean opaque top (`yTop`, `topV`) and bottom (`yBot`, `botV`) bounds for
 * either the left or right torso half `[xStart..xEnd]` so asymmetric/slumped shoulders
 * align evenly to the avatar shoulder line while keeping both bottom hems level.
 */
export function computeTorsoHalfBounds(croppedAlpha, cropW, cropH, xStart, xEnd) {
  const full = {
    yTop: 0,
    yBot: Math.max(0, cropH - 1),
    topV: 0,
    botV: 1,
  };
  if (!croppedAlpha || cropW < 4 || cropH < 8) return full;

  const x0Raw = Math.max(0, Math.min(cropW - 1, Math.floor(xStart)));
  const x1Raw = Math.max(x0Raw, Math.min(cropW - 1, Math.floor(xEnd)));
  const span = Math.max(1, x1Raw - x0Raw + 1);
  const pad = Math.floor(span * 0.14);
  const x0 = Math.min(x1Raw, x0Raw + pad);
  const x1 = Math.max(x0, x1Raw - pad);

  const tops = [];
  const bots = [];
  for (let x = x0; x <= x1; x++) {
    let firstY = -1;
    let lastY = -1;
    for (let y = 0; y < cropH; y++) {
      if (croppedAlpha[y * cropW + x] > 55) {
        if (firstY === -1) firstY = y;
        lastY = y;
      }
    }
    if (firstY !== -1 && lastY > firstY) {
      tops.push(firstY);
      bots.push(lastY);
    }
  }
  if (tops.length === 0) return full;

  tops.sort((a, b) => a - b);
  bots.sort((a, b) => a - b);
  const yTop = Math.max(0, Math.min(Math.floor(cropH * 0.42), tops[Math.floor(tops.length * 0.25)]));
  const minBot = Math.max(Math.floor(cropH * 0.65), yTop + Math.max(8, Math.floor(cropH * 0.30)));
  const yBot = Math.min(cropH - 1, Math.max(minBot, bots[Math.floor(bots.length * 0.75)]));
  return {
    yTop,
    yBot,
    topV: yTop / Math.max(1, cropH - 1),
    botV: (yBot + 1) / Math.max(1, cropH),
  };
}

/**
 * Separates the central torso core `[torsoLeftX, torsoRightX]` from extended left
 * and right sleeve wings in a flat-lay or wide-A-pose top cutout, and traces each
 * sleeve column-by-column outward from the torso edge to the cuff tip.
 */
export function detectTopTorsoAndSleeves(croppedAlpha, cropW, cropH, topCenterU = 0.5, options = {}) {
  const none = { needsSleeveRetarget: false, needsVerticalSleeveRetarget: false };
  if (!croppedAlpha || cropW < 28 || cropH < 28) {
    return none;
  }

  const centerPx = Math.max(2, Math.min(cropW - 3, topCenterU * (cropW - 1)));
  const minRunW = Math.max(2, Math.floor(cropW * 0.03));
  const centerMargin = Math.max(2, cropW * 0.04);
  const yStart = Math.floor(cropH * 0.18);
  const maxScanFrac = Number.isFinite(options?.maxScanFrac) ? options.maxScanFrac : 0.94;
  const yEnd = Math.min(cropH - 1, Math.floor(cropH * maxScanFrac));

  const gapTorsoLefts = [];
  const gapTorsoRights = [];
  const leftGapRowYs = [];
  const rightGapRowYs = [];
  const lowerTorsoLefts = [];
  const lowerTorsoRights = [];
  const rowRunsCache = new Array(cropH);

  for (let y = 0; y < cropH; y++) {
    const rowOff = y * cropW;
    const runs = [];
    let inRun = false;
    let r0 = 0;
    for (let x = 0; x < cropW; x++) {
      if (croppedAlpha[rowOff + x] > 55) {
        if (!inRun) {
          inRun = true;
          r0 = x;
        }
      } else if (inRun) {
        if (x - r0 >= minRunW) runs.push({ start: r0, end: x - 1 });
        inRun = false;
      }
    }
    if (inRun && cropW - r0 >= minRunW) {
      runs.push({ start: r0, end: cropW - 1 });
    }
    rowRunsCache[y] = runs;

    if (y < yStart || y > yEnd) continue;

    if (runs.length >= 2) {
      // A true torso-vs-sleeve gap row MUST have a central torso run straddling centerPx;
      // center-front cutaway blazer hems or open-front splits leave centerPx empty and are ignored.
      const torsoRun = runs.find(
        (r) => r.start <= centerPx - centerMargin && r.end >= centerPx + centerMargin
      );
      if (!torsoRun) continue;
      const runFrac = (torsoRun.end - torsoRun.start + 1) / cropW;
      if (runFrac >= 0.22 && runFrac <= 0.78) {
        const hasLeftOuter = runs.some((r) => r.end < torsoRun.start);
        const hasRightOuter = runs.some((r) => r.start > torsoRun.end);
        if (hasLeftOuter) {
          gapTorsoLefts.push(torsoRun.start);
          leftGapRowYs.push(y);
        }
        if (hasRightOuter) {
          gapTorsoRights.push(torsoRun.end);
          rightGapRowYs.push(y);
        }
      }
    } else if (y >= Math.floor(cropH * 0.72) && runs.length === 1 && maxScanFrac > 0.72) {
      const r = runs[0];
      const runFrac = (r.end - r.start + 1) / cropW;
      if (runFrac >= 0.22 && runFrac <= 0.76 && r.start < centerPx - centerMargin && r.end > centerPx + centerMargin) {
        lowerTorsoLefts.push(r.start);
        lowerTorsoRights.push(r.end);
      }
    }
  }

  const leftSamples = [];
  const rightSamples = [];
  const gapWeightL = gapTorsoLefts.length >= 2 ? 2 : 1;
  const gapWeightR = gapTorsoRights.length >= 2 ? 2 : 1;
  for (let w = 0; w < gapWeightL; w++) {
    for (let i = 0; i < gapTorsoLefts.length; i++) leftSamples.push(gapTorsoLefts[i]);
  }
  for (let w = 0; w < gapWeightR; w++) {
    for (let i = 0; i < gapTorsoRights.length; i++) rightSamples.push(gapTorsoRights[i]);
  }
  for (let i = 0; i < lowerTorsoLefts.length; i++) {
    leftSamples.push(lowerTorsoLefts[i]);
    rightSamples.push(lowerTorsoRights[i]);
  }

  if (leftSamples.length < 2 || rightSamples.length < 2) {
    return none;
  }

  const torsoLeftX = Math.max(0, Math.min(cropW - 2, Math.round(medianNumber(leftSamples, cropW * 0.3))));
  const torsoRightX = Math.max(torsoLeftX + 1, Math.min(cropW - 1, Math.round(medianNumber(rightSamples, cropW * 0.7))));
  const torsoWidth = torsoRightX - torsoLeftX;
  const torsoFrac = torsoWidth / cropW;
  const minWingPx = Math.max(8, cropW * 0.10);

  if (torsoFrac < 0.24 || torsoFrac > 0.76 || torsoLeftX < minWingPx || cropW - 1 - torsoRightX < minWingPx) {
    return none;
  }

  // Helper to trace a vertical/steeply-hanging sleeve row-by-row from shoulder cap down to cuff.
  const traceVerticalSleeve = (side) => {
    const torsoEdgeX = side < 0 ? torsoLeftX : torsoRightX;
    const gapRowYs = side < 0 ? leftGapRowYs : rightGapRowYs;
    if (gapRowYs.length < 3) return null;

    const yGapFirst = gapRowYs[0];
    const yGapLast = gapRowYs[gapRowYs.length - 1];
    const overlapPx = Math.max(2, Math.round(torsoWidth * 0.05));
    const innerClampX = side < 0
      ? Math.min(cropW - 2, torsoEdgeX + overlapPx)
      : Math.max(1, torsoEdgeX - overlapPx);

    const rawRows = [];
    const maxRowY = Math.min(cropH - 1, Math.max(yGapLast + 4, Math.floor(cropH * maxScanFrac)));

    for (let y = 0; y <= maxRowY; y++) {
      const runs = rowRunsCache[y];
      if (!runs || runs.length === 0) continue;

      if (y < yGapFirst) {
        // Above armpit separation: outer sleeve contour to shoulder-armpit seam
        const edgeRun = side < 0 ? runs[0] : runs[runs.length - 1];
        const xOuter = side < 0 ? edgeRun.start : edgeRun.end;
        const distFromTorso = side < 0 ? torsoEdgeX - xOuter : xOuter - torsoEdgeX;
        if (distFromTorso >= 3) {
          rawRows.push({
            y,
            xOuter,
            xInner: innerClampX,
            width: Math.abs(innerClampX - xOuter) + 1,
            separated: false,
          });
        }
      } else {
        // Below armpit separation: locate the detached outer sleeve run on this side
        const sideRuns = side < 0
          ? runs.filter((r) => r.end < torsoEdgeX + overlapPx && r.start < torsoEdgeX - 2)
          : runs.filter((r) => r.start > torsoEdgeX - overlapPx && r.end > torsoEdgeX + 2);
        if (sideRuns.length === 0) {
          if (y > yGapLast) break;
          continue;
        }
        const sleeveRun = side < 0 ? sideRuns[0] : sideRuns[sideRuns.length - 1];
        const xOuter = side < 0 ? sleeveRun.start : sleeveRun.end;
        const rawInner = side < 0 ? Math.min(sleeveRun.end, innerClampX) : Math.max(sleeveRun.start, innerClampX);
        const rawW = Math.abs(rawInner - xOuter) + 1;
        const insetPx = rawW >= 8 ? 1 : 0;
        const xInner = side < 0 ? Math.max(xOuter + 2, rawInner - insetPx) : Math.min(xOuter - 2, rawInner + insetPx);
        const w = Math.abs(xInner - xOuter) + 1;
        if (w >= 3) {
          rawRows.push({
            y,
            xOuter,
            xInner,
            width: w,
            separated: true,
          });
        }
      }
    }

    if (rawRows.length < 8) return null;

    // Require sleeve shoulder start in upper portion of the garment so split hems never trigger
    if (rawRows[0].y > cropH * 0.36) return null;

    const widths = rawRows.map((r) => r.width);
    const rootSamples = rawRows.slice(0, Math.min(rawRows.length, Math.max(6, Math.floor(rawRows.length * 0.25))));
    const rootWidth = Math.max(4, medianNumber(rootSamples.map((r) => r.width), medianNumber(widths, 10)));
    const medianWidth = medianNumber(widths, rootWidth);
    if (medianWidth < Math.max(4, cropW * 0.055) || medianWidth > torsoWidth * 0.78) {
      return null;
    }

    // Trim faint bottom cuff slivers while preserving >= 6 rows
    const minTipW = Math.max(3, rootWidth * 0.22);
    while (rawRows.length > 6 && rawRows[rawRows.length - 1].width < minTipW) {
      rawRows.pop();
    }

    // Smooth xOuter and xInner with a 3-tap moving average
    const rows = rawRows.map((row, idx) => {
      let sumOut = 0;
      let sumIn = 0;
      let cnt = 0;
      for (let k = Math.max(0, idx - 1); k <= Math.min(rawRows.length - 1, idx + 1); k++) {
        sumOut += rawRows[k].xOuter;
        sumIn += rawRows[k].xInner;
        cnt += 1;
      }
      const xOuter = sumOut / cnt;
      const xInner = sumIn / cnt;
      return {
        y: row.y,
        xOuter,
        xInner,
        xMid: 0.5 * (xOuter + xInner),
        width: Math.max(2, Math.abs(xInner - xOuter) + 1),
      };
    });

    const first = rows[0];
    const last = rows[rows.length - 1];
    const lengthPx = Math.hypot(last.xMid - first.xMid, last.y - first.y);
    if (lengthPx < cropH * 0.30) return null;

    return {
      rows,
      yStart: first.y,
      yEnd: last.y,
      yGapFirst,
      lengthPx,
      rootWidth,
      medianWidth,
    };
  };

  const collectColRuns = (x, maxY = cropH - 1) => {
    const colRuns = [];
    let inRun = false;
    let r0 = 0;
    const yLim = Math.min(cropH - 1, maxY);
    for (let y = 0; y <= yLim; y++) {
      if (croppedAlpha[y * cropW + x] > 55) {
        if (!inRun) {
          inRun = true;
          r0 = y;
        }
      } else if (inRun) {
        if (y - r0 >= 2) colRuns.push({ start: r0, end: y - 1 });
        inRun = false;
      }
    }
    if (inRun && yLim + 1 - r0 >= 2) {
      colRuns.push({ start: r0, end: yLim });
    }
    return colRuns;
  };

  const traceWing = (side) => {
    const torsoEdgeX = side < 0 ? torsoLeftX : torsoRightX;
    const probeOffset = Math.max(2, Math.round(cropW * 0.02));
    const xProbe = Math.max(0, Math.min(cropW - 1, torsoEdgeX + side * probeOffset));
    const probeRuns = collectColRuns(xProbe, Math.floor(cropH * 0.82));
    if (probeRuns.length === 0) return null;

    // Pick the upper/dominant sleeve run at the armpit probe column
    const seedRun = probeRuns.reduce((best, cur) => {
      const curScore = (cur.end - cur.start) - cur.start * 0.35;
      const bestScore = (best.end - best.start) - best.start * 0.35;
      return curScore > bestScore ? cur : best;
    });

    let prevTop = seedRun.start;
    let prevBot = seedRun.end;
    const sleeveBotCap = Math.min(cropH - 1, prevBot + Math.round(cropH * 0.06));
    const overlapPx = Math.max(2, Math.round(torsoWidth * 0.08));
    const xRoot = side < 0
      ? Math.min(cropW - 2, torsoLeftX + overlapPx)
      : Math.max(1, torsoRightX - overlapPx);

    const rawCols = [];
    let missStreak = 0;
    const distTol = Math.max(6, Math.round(cropH * 0.12));

    for (let x = xRoot; side < 0 ? x >= 0 : x < cropW; x += side) {
      const insideTorso = side < 0 ? x >= torsoLeftX : x <= torsoRightX;
      const colRuns = collectColRuns(x, insideTorso ? sleeveBotCap : cropH - 1);
      let bestRun = null;
      let bestScore = -Infinity;

      for (const r of colRuns) {
        const overlap = Math.min(prevBot, r.end) - Math.max(prevTop, r.start);
        const gap = overlap >= 0 ? 0 : Math.max(prevTop - r.end, r.start - prevBot);
        if (overlap >= 0 || gap <= distTol) {
          const score = overlap * 3 - gap * 2 - Math.abs(r.start - prevTop) * 0.25;
          if (score > bestScore) {
            bestScore = score;
            bestRun = r;
          }
        }
      }

      if (bestRun) {
        missStreak = 0;
        // Clamp inward overlap root against lower torso seam leak
        const topClamped = insideTorso ? Math.max(0, Math.min(bestRun.start, seedRun.start + 4)) : bestRun.start;
        const botClamped = insideTorso ? Math.min(bestRun.end, sleeveBotCap) : bestRun.end;
        if (botClamped > topClamped + 1) {
          rawCols.push({
            x,
            yTop: topClamped,
            yBot: botClamped,
          });
          prevTop = topClamped;
          prevBot = botClamped;
        }
      } else {
        missStreak += 1;
        if (missStreak >= 2 && rawCols.length >= 2) break;
      }
    }

    if (rawCols.length < 4) return null;

    // Determine root thickness from columns near the torso boundary
    const rootSamples = rawCols.slice(0, Math.min(rawCols.length, Math.max(4, overlapPx + 3)));
    const rootThickness = Math.max(
      4,
      medianNumber(rootSamples.map((c) => c.yBot - c.yTop + 1), prevBot - prevTop + 1)
    );

    // Trim faint trailing cuff slivers while preserving >= 4 columns
    const minTipThick = Math.max(3, rootThickness * 0.18);
    while (rawCols.length > 4) {
      const last = rawCols[rawCols.length - 1];
      if (last.yBot - last.yTop + 1 < minTipThick) {
        rawCols.pop();
      } else {
        break;
      }
    }

    // 3-tap moving average smoothing on yTop & yBot
    const columns = rawCols.map((col, idx) => {
      let sumTop = 0;
      let sumBot = 0;
      let cnt = 0;
      for (let k = Math.max(0, idx - 1); k <= Math.min(rawCols.length - 1, idx + 1); k++) {
        sumTop += rawCols[k].yTop;
        sumBot += rawCols[k].yBot;
        cnt += 1;
      }
      const yTop = sumTop / cnt;
      const yBot = Math.max(yTop + 2, sumBot / cnt);
      return {
        x: col.x,
        yTop,
        yBot,
        yMid: 0.5 * (yTop + yBot),
        thickness: yBot - yTop + 1,
      };
    });

    const first = columns[0];
    const last = columns[columns.length - 1];
    const edgeCol = columns.find((c) => (side < 0 ? c.x <= torsoEdgeX : c.x >= torsoEdgeX)) || first;
    const lengthPx = Math.hypot(last.x - edgeCol.x, last.yMid - edgeCol.yMid);

    return {
      xRoot: first.x,
      xEdge: torsoEdgeX,
      xTip: last.x,
      columns,
      lengthPx,
      yMidRoot: edgeCol.yMid,
      yMidTip: last.yMid,
      rootThickness,
    };
  };

  const leftWing = traceWing(-1);
  const rightWing = traceWing(1);
  const verticalLeftSleeve = traceVerticalSleeve(-1);
  const verticalRightSleeve = traceVerticalSleeve(1);

  if (!leftWing || !rightWing) {
    if (verticalLeftSleeve && verticalRightSleeve) {
      const vLenPx = Math.max(verticalLeftSleeve.lengthPx, verticalRightSleeve.lengthPx);
      return {
        needsSleeveRetarget: false,
        needsVerticalSleeveRetarget: true,
        torsoLeftX,
        torsoRightX,
        torsoWidth,
        torsoLeftU: torsoLeftX / Math.max(1, cropW - 1),
        torsoRightU: torsoRightX / Math.max(1, cropW - 1),
        verticalLeftSleeve,
        verticalRightSleeve,
        sleeveLenPx: vLenPx,
        lenToTorsoW: vLenPx / Math.max(1, torsoWidth),
        lenToTorsoH: vLenPx / Math.max(1, cropH),
        wingSpanRatio: (torsoLeftX + (cropW - 1 - torsoRightX)) / Math.max(1, cropW),
        tipAsymmetryFrac: Math.abs(verticalLeftSleeve.yEnd - verticalRightSleeve.yEnd) / Math.max(1, cropH),
      };
    }
    return none;
  }

  const leftSpanPx = Math.abs(leftWing.xEdge - leftWing.xTip);
  const rightSpanPx = Math.abs(rightWing.xTip - rightWing.xEdge);
  if (leftSpanPx < minWingPx || rightSpanPx < minWingPx) {
    if (verticalLeftSleeve && verticalRightSleeve) {
      const vLenPx = Math.max(verticalLeftSleeve.lengthPx, verticalRightSleeve.lengthPx);
      return {
        needsSleeveRetarget: false,
        needsVerticalSleeveRetarget: true,
        torsoLeftX,
        torsoRightX,
        torsoWidth,
        torsoLeftU: torsoLeftX / Math.max(1, cropW - 1),
        torsoRightU: torsoRightX / Math.max(1, cropW - 1),
        verticalLeftSleeve,
        verticalRightSleeve,
        sleeveLenPx: vLenPx,
        lenToTorsoW: vLenPx / Math.max(1, torsoWidth),
        lenToTorsoH: vLenPx / Math.max(1, cropH),
        wingSpanRatio: (leftSpanPx + rightSpanPx) / Math.max(1, cropW),
        tipAsymmetryFrac: Math.abs(verticalLeftSleeve.yEnd - verticalRightSleeve.yEnd) / Math.max(1, cropH),
      };
    }
    return none;
  }

  const sleeveLenPx = Math.max(leftWing.lengthPx, rightWing.lengthPx);
  const lenToTorsoW = sleeveLenPx / Math.max(1, torsoWidth);
  const lenToTorsoH = sleeveLenPx / Math.max(1, cropH);
  const wingSpanRatio = (leftSpanPx + rightSpanPx) / Math.max(1, cropW);
  const tipAsymmetryFrac = Math.abs(leftWing.yMidTip - rightWing.yMidTip) / Math.max(1, cropH);
  // Reject horizontal-column wing retargeting when sleeves hang nearly straight down
  // beside the torso (e.g. tailored blazers, zip fleeces, hanging long-sleeve tops):
  // those use row-by-row vertical sleeve retargeting instead so shoulders never tear.
  const leftStartY = leftWing.columns[0]?.yTop ?? 0;
  const rightStartY = rightWing.columns[0]?.yTop ?? 0;
  const avgStartFrac = 0.5 * (leftStartY + rightStartY) / Math.max(1, cropH);
  const leftVertH = Math.max(
    1,
    Math.max(...leftWing.columns.map((c) => c.yBot)) - Math.min(...leftWing.columns.map((c) => c.yTop))
  );
  const rightVertH = Math.max(
    1,
    Math.max(...rightWing.columns.map((c) => c.yBot)) - Math.min(...rightWing.columns.map((c) => c.yTop))
  );
  const isVerticalHangingSleeve =
    avgStartFrac >= 0.42 ||
    (leftVertH > leftSpanPx * 1.55 && rightVertH > rightSpanPx * 1.55);
  const needsSleeveRetarget = !isVerticalHangingSleeve && (wingSpanRatio >= 0.24 || tipAsymmetryFrac >= 0.08);
  const needsVerticalSleeveRetarget = Boolean(
    !needsSleeveRetarget && isVerticalHangingSleeve && verticalLeftSleeve && verticalRightSleeve
  );
  const effSleeveLenPx = needsVerticalSleeveRetarget
    ? Math.max(verticalLeftSleeve.lengthPx, verticalRightSleeve.lengthPx)
    : sleeveLenPx;

  return {
    needsSleeveRetarget,
    needsVerticalSleeveRetarget,
    torsoLeftX,
    torsoRightX,
    torsoWidth,
    torsoLeftU: torsoLeftX / Math.max(1, cropW - 1),
    torsoRightU: torsoRightX / Math.max(1, cropW - 1),
    leftWing,
    rightWing,
    verticalLeftSleeve,
    verticalRightSleeve,
    sleeveLenPx: effSleeveLenPx,
    lenToTorsoW: effSleeveLenPx / Math.max(1, torsoWidth),
    lenToTorsoH: effSleeveLenPx / Math.max(1, cropH),
    wingSpanRatio,
    tipAsymmetryFrac,
  };
}

/**
 * Estimates target normalized reach `[0..1]` along the avatar's canonical arm
 * (`0` = sleeveless, `0.38` = short sleeve, `0.72` = 3/4 sleeve, `0.95` = wrist/long sleeve)
 * from multilingual garment metadata combined with measured wing geometry.
 */
export function estimateTargetSleeveArmFrac(garment = {}, sleeveInfo = null) {
  const anatomySleeve = String(garment?.garment_anatomy?.sleeve_length || '').toLowerCase();
  if (anatomySleeve === 'sleeveless') return 0;
  const text = `${garment.name || ''} ${garment.title || ''} ${garment.sub_category || ''} ${garment.item_type || ''} ${garment.category || ''} ${garment.sleeve_length || ''} ${anatomySleeve}`.toLowerCase();

  const hasMeasuredSleeves = Boolean(
    (sleeveInfo?.needsSleeveRetarget || sleeveInfo?.needsVerticalSleeveRetarget) &&
    Number.isFinite(sleeveInfo?.lenToTorsoW) &&
    sleeveInfo.lenToTorsoW > 0
  );

  // Respect explicit sleeveless metadata unless the segmented photo itself clearly shows extended sleeves.
  if (
    /(?:(?:^|[^\p{L}\p{N}])(?:sleeveless|tank(?:\s*tops?)?|singlet|vests?|waistcoats?|gilets?|camisole|cami|halter|strapless|tube\s*top|bandeau|muscle\s*tee|bralettes?|sports[\s_-]*bras?|bikini[\s_-]*tops?|bra\s*tops?|[הו]?(?:גופייה|גופיה|גופיית|גופיות|וסט|אפודה|ברלט)|חזיית\s*ספורט|ללא\s*שרוולים|sin\s*mangas|sans\s*manches|ärmellos|بدون\s*أكمام|سترة|ستره|جيليه|جليكت|weste|chaleco|colete|bodywarmer|жилет|वेस्ट)(?=$|[^\p{L}\p{N}])|无袖|马甲|背心|ノースリーブ|ベスト|민소매)/iu.test(
      text
    ) &&
    !/(?:long[\s_-]*sleeve|short[\s_-]*sleeve|שרוול\s*(?:ארוך|קצר)|كم\s*طويل|كم\s*قصير)/iu.test(text) &&
    (!hasMeasuredSleeves || sleeveInfo.lenToTorsoW < 0.45)
  ) {
    return 0;
  }

  // Image-first sleeve reach: when separated sleeve wings are measured from the cutout,
  // drive reach (0.22..0.96) directly from lenToTorsoW instead of letting generic words override the photo.
  if (hasMeasuredSleeves) {
    const lenW = sleeveInfo.lenToTorsoW;
    if (lenW < 0.36) {
      return Number(Math.max(0.22, Math.min(0.42, 0.28 + (lenW / 0.36) * 0.12)).toFixed(3));
    }
    if (lenW < 0.62) {
      const t = (lenW - 0.36) / (0.62 - 0.36);
      return Number((0.56 + t * 0.22).toFixed(3));
    }
    return 0.95;
  }

  if (
    /(?:(?:^|[^\p{L}\p{N}])(?:long[\s_-]*sleeve|hoodies?|hooded|sweatshirts?|pullovers?|sweaters?|jackets?|coats?|blazers?|cardigans?|fleeces?|parkas?|trench|[הו]?(?:קפוצ['׳’"]?ון|הודי|הודיס|סווטשירט|סוודר|ז['׳]?קט|ג['׳]?קט|מעיל)|שרוול\s*ארוך)(?=$|[^\p{L}\p{N}])|长袖|连帽|卫衣|長袖|パーカー|긴팔|후드)/iu.test(
      text
    )
  ) {
    return 0.95;
  }

  if (
    /(?:^|[^\p{L}\p{N}])(?:3\/4|three[\s_-]*quarters?|שלושת\s*רבעי)(?=$|[^\p{L}\p{N}])/iu.test(text)
  ) {
    return 0.72;
  }

  const lenToTorsoW = sleeveInfo?.lenToTorsoW || 0;
  const lenToTorsoH = sleeveInfo?.lenToTorsoH || 0;

  if (
    /(?:(?:^|[^\p{L}\p{N}])(?:short[\s_-]*sleeve|t[\s_-]*shirt|tee|polo|[הו]?(?:טישירט|חולצת\s*טי)|שרוול\s*קצר)(?=$|[^\p{L}\p{N}])|短袖|半袖|반팔)/iu.test(
      text
    )
  ) {
    if (lenToTorsoW >= 0.62 || lenToTorsoH >= 0.62) {
      return 0.95;
    }
    return 0.36;
  }

  if (lenToTorsoW >= 0.62 || lenToTorsoH >= 0.62) {
    return 0.95;
  }
  if (lenToTorsoW >= 0.36) {
    const t = (lenToTorsoW - 0.36) / (0.62 - 0.36);
    return Number((0.56 + t * 0.22).toFixed(3));
  }
  if (lenToTorsoW <= 0) {
    return 0;
  }
  return Number(Math.max(0.22, Math.min(0.42, 0.28 + (lenToTorsoW / 0.36) * 0.12)).toFixed(3));
}

/**
 * Returns canonical 2D avatar arm spine waypoints calibrated against the
 * rendered `avatar_male_canonical.png` and `avatar_female_canonical.png` A-pose arms.
 */
export function getCanonicalArmSpine(g, isLooseOrOuterwear = false) {
  const ease = isLooseOrOuterwear ? 1.18 : 1.09;
  const armSpanScale = Number.isFinite(g.yWrist) && Number.isFinite(g.yShoulders)
    ? Math.max(0.78, Math.min(1.22, (g.yWrist - g.yShoulders) / (g.isMale ? 116.3 : 115.0)))
    : 1.0;

  if (g.isMale) {
    return [
      { t: 0.00, dx: 34.0, y: g.yShoulders + 7.0 * armSpanScale, r: 13.6 * ease },
      { t: 0.28, dx: 52.5, y: g.yShoulders + 32.0 * armSpanScale, r: 11.4 * ease },
      { t: 0.54, dx: 66.0, y: g.yShoulders + 53.0 * armSpanScale, r: 10.6 * ease },
      { t: 0.80, dx: 80.0, y: g.yShoulders + 75.0 * armSpanScale, r: 9.4 * ease },
      { t: 1.00, dx: 92.0, y: g.yShoulders + 93.0 * armSpanScale, r: 7.4 * ease },
    ];
  }
  return [
    { t: 0.00, dx: 29.0, y: g.yShoulders + 4.5 * armSpanScale, r: 12.6 * ease },
    { t: 0.28, dx: 45.0, y: g.yShoulders + 33.0 * armSpanScale, r: 11.0 * ease },
    { t: 0.55, dx: 58.5, y: g.yShoulders + 55.5 * armSpanScale, r: 10.8 * ease },
    { t: 0.80, dx: 71.5, y: g.yShoulders + 76.5 * armSpanScale, r: 9.2 * ease },
    { t: 1.00, dx: 82.0, y: g.yShoulders + 95.5 * armSpanScale, r: 7.0 * ease },
  ];
}

function sampleCanonicalArmSpine(waypoints, tNorm, side, x0) {
  const t = Math.max(0, Math.min(1, tNorm));
  let idx = 0;
  while (idx < waypoints.length - 2 && t > waypoints[idx + 1].t) {
    idx += 1;
  }
  const p0 = waypoints[idx];
  const p1 = waypoints[idx + 1];
  const segSpan = Math.max(1e-4, p1.t - p0.t);
  const f = Math.max(0, Math.min(1, (t - p0.t) / segSpan));

  const dx = p0.dx + f * (p1.dx - p0.dx);
  const y = p0.y + f * (p1.y - p0.y);
  const r = p0.r + f * (p1.r - p0.r);

  const txRaw = side * (p1.dx - p0.dx);
  const tyRaw = p1.y - p0.y;
  const len = Math.max(1e-4, Math.hypot(txRaw, tyRaw));
  const tx = txRaw / len;
  const ty = tyRaw / len;

  // Normal pointing toward the upper/outer side of the downward-angled arm
  const nxTop = side * ty;
  const nyTop = -Math.abs(tx);

  return {
    cx: x0 + side * dx,
    cy: y,
    r,
    nxTop,
    nyTop,
  };
}

/**
 * Generates paired source/destination quad strips mapping a sleeve wing onto
 * the canonical avatar arm spine (`200 x 450` SVG coordinates).
 */
export function buildSleeveRetargetQuads(
  wing,
  side,
  g,
  yTop0,
  targetArmFrac,
  isLooseOrOuterwear = false,
  segments = 14
) {
  if (!wing || !wing.columns || wing.columns.length < 2 || targetArmFrac <= 0) {
    return [];
  }

  const waypoints = getCanonicalArmSpine(g, isLooseOrOuterwear);
  const stations = [];
  const capX = g.x0 + side * (g.wShoulders * 0.66);
  const yShoulderCap = Math.max(yTop0 + 0.8, (g.yShoulders || (yTop0 + 10)) - (isLooseOrOuterwear ? 8.5 : 6.5));
  const capY = yShoulderCap;
  const shoulderArcFrac = 0.32;
  const spJoin = sampleCanonicalArmSpine(waypoints, Math.min(1, shoulderArcFrac * targetArmFrac), side, g.x0);
  const p2X = spJoin.cx + spJoin.nxTop * spJoin.r;
  const p2Y = spJoin.cy + spJoin.nyTop * spJoin.r;
  // Smooth outer deltoid control point anchored to real shoulder height (never chin-high on collared jackets)
  const ctrlX = g.x0 + side * Math.max(g.wShoulders * (isLooseOrOuterwear ? 1.18 : 1.08), Math.abs(p2X - g.x0) * 0.96);
  const ctrlY = yShoulderCap + 1.0;

  for (let k = 0; k <= segments; k++) {
    const u = k / segments;
    const fCol = u * (wing.columns.length - 1);
    const i0 = Math.floor(fCol);
    const i1 = Math.min(wing.columns.length - 1, i0 + 1);
    const cf = fCol - i0;
    const c0 = wing.columns[i0];
    const c1 = wing.columns[i1];

    const sx = c0.x + cf * (c1.x - c0.x);
    const syTop = c0.yTop + cf * (c1.yTop - c0.yTop);
    const syBot = c0.yBot + cf * (c1.yBot - c0.yBot);
    const sThick = c0.thickness + cf * (c1.thickness - c0.thickness);

    const tArm = Math.max(0, Math.min(1, u * targetArmFrac));
    const sp = sampleCanonicalArmSpine(waypoints, tArm, side, g.x0);

    const expTaper = 1 - 0.38 * u;
    const photoRatio = (sThick / Math.max(4, wing.rootThickness)) / Math.max(0.4, expTaper);
    const rMod = sp.r * Math.max(0.95, Math.min(1.22, photoRatio));

    // Outer (superior/lateral) edge follows the arm's outer normal (+nxTop, +nyTop).
    // Inner (inferior/medial) edge follows the exact opposite medial normal (-nxTop, -nyTop)
    // so both sides of the sleeve align cleanly to the avatar's arm from shoulder to wrist.
    const rOuter = rMod;
    const rInner = sp.r * Math.max(1.0, Math.min(1.18, photoRatio));

    let dTopX = sp.cx + sp.nxTop * rOuter;
    let dTopY = sp.cy + sp.nyTop * rOuter;
    let dBotX = sp.cx - sp.nxTop * rInner;
    let dBotY = sp.cy - sp.nyTop * rInner;

    if (u < shoulderArcFrac) {
      const s = u / shoulderArcFrac;
      const omt = 1 - s;
      dTopX = omt * omt * capX + 2 * omt * s * ctrlX + s * s * p2X;
      dTopY = Math.min(dTopY, omt * omt * capY + 2 * omt * s * ctrlY + s * s * p2Y);
    }
    if (u < 0.24) {
      const wPit = Math.pow(1 - u / 0.24, 2);
      const armpitX = g.x0 + side * (g.wChest * 0.78);
      const armpitY = g.yChest + 5.0;
      dBotX = dBotX * (1 - wPit * 0.65) + armpitX * (wPit * 0.65);
      dBotY = dBotY * (1 - wPit * 0.65) + armpitY * (wPit * 0.65);
    }

    dTopX = Math.max(1.2, Math.min(SVG_W - 1.2, dTopX));
    dTopY = Math.max(yTop0, Math.min(SVG_H - 2, dTopY));
    dBotX = Math.max(1.2, Math.min(SVG_W - 1.2, dBotX));
    dBotY = Math.max(yTop0, Math.min(SVG_H - 2, dBotY));

    stations.push({
      sTop: { x: sx, y: syTop },
      sBot: { x: sx, y: syBot },
      dTop: { x: dTopX, y: dTopY },
      dBot: { x: dBotX, y: dBotY },
    });
  }

  const quads = [];
  for (let k = 0; k < stations.length - 1; k++) {
    const a = stations[k];
    const b = stations[k + 1];
    quads.push({
      sTop0: a.sTop,
      sTop1: b.sTop,
      sBot0: a.sBot,
      sBot1: b.sBot,
      dTop0: a.dTop,
      dTop1: b.dTop,
      dBot0: a.dBot,
      dBot1: b.dBot,
    });
  }
  return quads;
}

/**
 * Generates paired source/destination quad strips mapping a vertical/steeply-hanging sleeve
 * (traced row-by-row from shoulder cap down to cuff) onto the canonical avatar A-pose arm
 * spine (`200 x 450` SVG coordinates) via an orientation-preserving rotation with aligned
 * outer and medial edges.
 */
export function buildVerticalSleeveRetargetQuads(
  vSleeve,
  side,
  g,
  yTop0,
  targetArmFrac,
  isLooseOrOuterwear = false,
  segments = 16
) {
  if (!vSleeve || !vSleeve.rows || vSleeve.rows.length < 2 || targetArmFrac <= 0) {
    return [];
  }

  const waypoints = getCanonicalArmSpine(g, isLooseOrOuterwear);
  const stations = [];
  const capX = g.x0 + side * (g.wShoulders * 0.66);
  const yShoulderCap = Math.max(yTop0 + 0.8, (g.yShoulders || (yTop0 + 10)) - (isLooseOrOuterwear ? 8.5 : 6.5));
  const capY = yShoulderCap;
  const armpitX = g.x0 + side * (g.wChest * 0.78);
  const armpitY = g.yChest + 6.0;
  const shoulderArcFrac = 0.34;
  const spJoin = sampleCanonicalArmSpine(waypoints, Math.min(1, shoulderArcFrac * targetArmFrac), side, g.x0);
  const p2X = spJoin.cx + spJoin.nxTop * spJoin.r;
  const p2Y = spJoin.cy + spJoin.nyTop * spJoin.r;
  const ctrlX = g.x0 + side * Math.max(g.wShoulders * (isLooseOrOuterwear ? 1.18 : 1.10), Math.abs(p2X - g.x0) * 0.96);
  const ctrlY = yShoulderCap + 1.0;

  for (let k = 0; k <= segments; k++) {
    const u = k / segments;
    const fRow = u * (vSleeve.rows.length - 1);
    const i0 = Math.floor(fRow);
    const i1 = Math.min(vSleeve.rows.length - 1, i0 + 1);
    const rf = fRow - i0;
    const r0 = vSleeve.rows[i0];
    const r1 = vSleeve.rows[i1];

    const sy = r0.y + rf * (r1.y - r0.y);
    const sxOuter = r0.xOuter + rf * (r1.xOuter - r0.xOuter);
    const sxInner = r0.xInner + rf * (r1.xInner - r0.xInner);
    const sWidth = r0.width + rf * (r1.width - r0.width);

    const tArm = Math.max(0, Math.min(1, u * targetArmFrac));
    const sp = sampleCanonicalArmSpine(waypoints, tArm, side, g.x0);

    const expTaper = 1 - 0.34 * u;
    const photoRatio = (sWidth / Math.max(4, vSleeve.rootWidth)) / Math.max(0.45, expTaper);
    const rOuter = sp.r * Math.max(0.98, Math.min(1.18, photoRatio));
    const rInner = sp.r * Math.max(1.0, Math.min(1.18, photoRatio));

    let dTopX = sp.cx + sp.nxTop * rOuter;
    let dTopY = sp.cy + sp.nyTop * rOuter;
    let dBotX = sp.cx - sp.nxTop * rInner;
    let dBotY = sp.cy - sp.nyTop * rInner;

    if (u < shoulderArcFrac) {
      const s = u / shoulderArcFrac;
      const omt = 1 - s;
      dTopX = omt * omt * capX + 2 * omt * s * ctrlX + s * s * p2X;
      dTopY = Math.min(dTopY, omt * omt * capY + 2 * omt * s * ctrlY + s * s * p2Y);
    }
    if (u < 0.24) {
      const wPit = Math.pow(1 - u / 0.24, 2);
      dBotX = dBotX * (1 - wPit * 0.65) + armpitX * (wPit * 0.65);
      dBotY = dBotY * (1 - wPit * 0.65) + armpitY * (wPit * 0.65);
    }

    dTopX = Math.max(1.2, Math.min(SVG_W - 1.2, dTopX));
    dTopY = Math.max(yTop0, Math.min(SVG_H - 2, dTopY));
    dBotX = Math.max(1.2, Math.min(SVG_W - 1.2, dBotX));
    dBotY = Math.max(yTop0, Math.min(SVG_H - 2, dBotY));

    stations.push({
      sTop: { x: sxOuter, y: sy },
      sBot: { x: sxInner, y: sy },
      dTop: { x: dTopX, y: dTopY },
      dBot: { x: dBotX, y: dBotY },
    });
  }

  const quads = [];
  for (let k = 0; k < stations.length - 1; k++) {
    const a = stations[k];
    const b = stations[k + 1];
    quads.push({
      sTop0: a.sTop,
      sTop1: b.sTop,
      sBot0: a.sBot,
      sBot1: b.sBot,
      dTop0: a.dTop,
      dTop1: b.dTop,
      dBot0: a.dBot,
      dBot1: b.dBot,
    });
  }
  return quads;
}

function drawTexturedTriangle(ctx, img, s0, s1, s2, d0, d1, d2) {
  const denom = (s0.x - s2.x) * (s1.y - s2.y) - (s1.x - s2.x) * (s0.y - s2.y);
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-4) return;

  const a = ((d0.x - d2.x) * (s1.y - s2.y) - (d1.x - d2.x) * (s0.y - s2.y)) / denom;
  const b = ((d0.y - d2.y) * (s1.y - s2.y) - (d1.y - d2.y) * (s0.y - s2.y)) / denom;
  const c = ((d1.x - d2.x) * (s0.x - s2.x) - (d0.x - d2.x) * (s1.x - s2.x)) / denom;
  const d = ((d1.y - d2.y) * (s0.x - s2.x) - (d0.y - d2.y) * (s1.x - s2.x)) / denom;
  const e = d2.x - a * s2.x - c * s2.y;
  const f = d2.y - b * s2.x - d * s2.y;

  if (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    !Number.isFinite(c) ||
    !Number.isFinite(d) ||
    !Number.isFinite(e) ||
    !Number.isFinite(f)
  ) {
    return;
  }

  // Expand clip boundary radially by ~0.55px so adjacent strips have zero hairline seams
  const cx = (d0.x + d1.x + d2.x) / 3;
  const cy = (d0.y + d1.y + d2.y) / 3;
  const expand = (pt) => {
    const vx = pt.x - cx;
    const vy = pt.y - cy;
    const dist = Math.hypot(vx, vy);
    if (dist < 1e-4) return pt;
    const scale = (dist + 0.55) / dist;
    return { x: cx + vx * scale, y: cy + vy * scale };
  };
  const c0 = expand(d0);
  const c1 = expand(d1);
  const c2 = expand(d2);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(c0.x, c0.y);
  ctx.lineTo(c1.x, c1.y);
  ctx.lineTo(c2.x, c2.y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

const SIDE_FOOTWEAR_COLLAR_ANCHORS = [
  [0.55, 0.145],
  [0.85, 0.22],
  [1.15, 0.33],
  [1.62, 0.48],
  [2.05, 0.62],
];

const FRONT_FOOTWEAR_COLLAR_ANCHORS = [
  [1.35, 0.11],
  [1.85, 0.16],
  [2.25, 0.225],
  [2.75, 0.35],
  [3.40, 0.48],
  [4.40, 0.62],
];

function interpAnchorCurve(x, anchors) {
  if (!anchors || anchors.length === 0) return 0;
  if (x <= anchors[0][0]) return anchors[0][1];
  for (let i = 0; i < anchors.length - 1; i++) {
    const [x0, y0] = anchors[i];
    const [x1, y1] = anchors[i + 1];
    if (x <= x1) {
      const t = (x - x0) / Math.max(1e-6, x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return anchors[anchors.length - 1][1];
}

/**
 * Measures an individual footwear cutout box with thin top pull-loop trimming
 * (`width < 0.28 * midShaftWidth` ignored at top), mid-shaft vs lower-foot horizontal spans,
 * and side-profile vs front/3/4 classification.
 */
export function measureFootwearBoxMetrics(croppedAlpha, cropW, cropH, box = null, isPaired = false) {
  const bx0 = box ? Math.max(0, Math.floor(box.x)) : 0;
  const by0 = box ? Math.max(0, Math.floor(box.y)) : 0;
  const bw = box ? Math.max(1, Math.min(cropW - bx0, Math.floor(box.w))) : Math.max(1, cropW);
  const bh = box ? Math.max(1, Math.min(cropH - by0, Math.floor(box.h))) : Math.max(1, cropH);

  if (!croppedAlpha || cropW < 4 || cropH < 4 || bw < 4 || bh < 4) {
    return {
      bw,
      bh,
      effTopRy: 0,
      effBotRy: bh - 1,
      effectiveH: bh,
      midShaftWidth: bw,
      footSpanPx: bw,
      isSideProfile: !isPaired && bw / Math.max(1, bh) >= 0.78,
      isPaired: Boolean(isPaired),
    };
  }

  const rowSpans = new Float64Array(bh);
  let lastOpaqueRy = -1;
  for (let ry = 0; ry < bh; ry++) {
    const rowOff = (by0 + ry) * cropW;
    let minX = -1;
    let maxX = -1;
    for (let x = bx0; x < bx0 + bw; x++) {
      if (croppedAlpha[rowOff + x] > 40) {
        if (minX === -1) minX = x;
        maxX = x;
      }
    }
    if (minX !== -1 && maxX >= minX) {
      rowSpans[ry] = maxX - minX + 1;
      lastOpaqueRy = ry;
    }
  }

  // Sample mid-shaft width in [28%..56%] of raw box height so thin pull-loops never inflate height.
  const midSamples = [];
  const midY0 = Math.floor(bh * 0.28);
  const midY1 = Math.max(midY0, Math.floor(bh * 0.56));
  for (let ry = midY0; ry <= midY1; ry++) {
    if (rowSpans[ry] > 0) midSamples.push(rowSpans[ry]);
  }
  const midShaftWidth = medianNumber(midSamples, bw * 0.5);
  const pullLoopThresh = midShaftWidth * 0.28;

  let effTopRy = 0;
  const maxTrimRy = Math.floor(bh * 0.30);
  const reqConsec = bh >= 30 ? 2 : 1;
  let consec = 0;
  for (let ry = 0; ry <= maxTrimRy; ry++) {
    if (rowSpans[ry] >= pullLoopThresh) {
      consec++;
      if (consec >= reqConsec) {
        effTopRy = ry - consec + 1;
        break;
      }
    } else {
      consec = 0;
    }
  }
  const effBotRy = lastOpaqueRy > effTopRy ? lastOpaqueRy : bh - 1;
  const effectiveH = Math.max(1, effBotRy - effTopRy + 1);

  const bandSpan = (f0, f1, fallback) => {
    const samples = [];
    const r0 = effTopRy + Math.floor(effectiveH * f0);
    const r1 = Math.min(effBotRy, Math.max(r0, effTopRy + Math.floor(effectiveH * f1)));
    for (let ry = r0; ry <= r1; ry++) {
      if (rowSpans[ry] > 0) samples.push(rowSpans[ry]);
    }
    return samples.length > 0 ? medianNumber(samples, fallback) : fallback;
  };

  const shaftBandSpan = bandSpan(0.18, 0.52, midShaftWidth);
  const footSpanPx = bandSpan(0.78, 0.96, bw);

  const isSideProfile =
    (!isPaired && bw / Math.max(1, effectiveH) >= 0.78) ||
    (shaftBandSpan > 0 && footSpanPx >= 1.40 * shaftBandSpan && bw / Math.max(1, effectiveH) >= 0.45);

  return {
    bw,
    bh,
    effTopRy,
    effBotRy,
    effectiveH,
    midShaftWidth: shaftBandSpan,
    footSpanPx,
    isSideProfile,
    isPaired: Boolean(isPaired),
  };
}

/**
 * Maps a physical boot collar height in meters (`collarM`) smoothly onto the 2D
 * avatar leg landmarks (`feet=0m`, `ankle=0.085m`, `knee=0.49m`, `crotch=0.78m`).
 */
export function mapCollarMetersTo2DLegY(collarM, g) {
  const feetY = Number.isFinite(g?.yFeet) ? g.yFeet : (Number.isFinite(g?.yAnkles) ? g.yAnkles + 18.5 : 412);
  const ankleY = Number.isFinite(g?.yAnkles) ? g.yAnkles : 394;
  const kneeY = Number.isFinite(g?.yKnees) ? g.yKnees : 316;
  const crotchY = Number.isFinite(g?.yCrotch) ? g.yCrotch : (kneeY - (ankleY - kneeY) * 0.97);
  const m = Math.max(0.03, Math.min(0.68, Number(collarM) || 0.085));

  if (m <= 0.085) {
    const t = m / 0.085;
    return feetY + (ankleY - feetY) * t;
  }
  if (m <= 0.49) {
    const t = (m - 0.085) / (0.49 - 0.085);
    return ankleY + (kneeY - ankleY) * t;
  }
  const t = Math.min(1, (m - 0.49) / (0.78 - 0.49));
  return kneeY + (crotchY - kneeY) * t;
}

export function compute2DShoeYTop(garment, singleW, singleH, g, shoeWidthSvg, yBot0, defaultYTop0, shoeMetrics = null) {
  const text = [
    garment?.name,
    garment?.title,
    garment?.item_name,
    garment?.sub_category,
    garment?.subcategory,
    garment?.item_type,
    garment?.category,
    garment?.caption,
    garment?.description,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const isExplicitOTK = /(?:over[\s-]*the[\s-]*knee|thigh[\s-]*high|\botk\b|cuissardes|overknee|מעל\s*הברך|ירך|גבוהים\s*מעל\s*הברך)/iu.test(text);
  const isExplicitKnee = !isExplicitOTK && /(?:knee[\s-]*high|below[\s-]*the[\s-]*knee|עד\s*הברך|מגפי\s*ברך|מגפיים\s*גבוהים)/iu.test(text);
  const isExplicitMidCalf = !isExplicitOTK && !isExplicitKnee && /(?:mid[\s-]*calf|calf[\s-]*length|חצי\s*שוק|אמצע\s*שוק)/iu.test(text);
  const isExplicitBoot =
    isExplicitOTK ||
    isExplicitKnee ||
    isExplicitMidCalf ||
    /(?:^|[^\p{L}\p{N}])(?:boot|boots|bootie|booties|chelsea|combat|chukka|ankle\s*boot|pull[\s-]*on\s*boot|[הו]?(?:מגפיים|מגפי|מגפונים)|بوت|ботильон|сапог|stiefel|botas?|bottes?)(?=$|[^\p{L}\p{N}])/iu.test(text);

  const explicitMinCollarM = isExplicitOTK
    ? 0.56
    : isExplicitKnee
      ? 0.46
      : isExplicitMidCalf
        ? 0.31
        : isExplicitBoot
          ? 0.19
          : null;

  // Overhead top-down cavity: for low-cut shoes (sneakers, loafers, flats) vertical pixels
  // represent foot length, not leg shaft. For explicit boots (whose open cuffs/pull-tabs
  // routinely trigger cavity contrast from 3/4 angles), keep realistic shaft height instead
  // of squashing them into flattened sneakers.
  if (shoeMetrics?.hasOverheadCavity) {
    if (!isExplicitBoot) {
      return g.yAnkles - 2.5;
    }
    const maxBootYTop = g.yAnkles - 8.0;
    const rawRatio = (shoeMetrics?.effectiveH || singleH || 1) / Math.max(1, singleW || 1);
    const tallRatioM = rawRatio >= 3.55
      ? interpAnchorCurve(rawRatio, FRONT_FOOTWEAR_COLLAR_ANCHORS)
      : 0;
    const targetM = Math.max(explicitMinCollarM || 0.19, tallRatioM);
    return Math.min(maxBootYTop, mapCollarMetersTo2DLegY(targetM, g));
  }

  let effectiveH = Math.max(1, singleH || 1);
  let footSpanPx = Math.max(1, singleW || 1);
  let isPaired = Boolean(shoeMetrics?.isPaired);
  let isSideProfile = false;

  if (shoeMetrics && Number.isFinite(shoeMetrics.effectiveH) && shoeMetrics.effectiveH > 0) {
    effectiveH = shoeMetrics.effectiveH;
    footSpanPx = Math.max(1, shoeMetrics.footSpanPx || singleW || 1);
    isSideProfile = Boolean(shoeMetrics.isSideProfile);
  } else if (shoeMetrics?.croppedAlpha && shoeMetrics.cropW > 0 && shoeMetrics.cropH > 0) {
    const measured = measureFootwearBoxMetrics(
      shoeMetrics.croppedAlpha,
      shoeMetrics.cropW,
      shoeMetrics.cropH,
      shoeMetrics.box || null,
      isPaired
    );
    effectiveH = measured.effectiveH;
    footSpanPx = Math.max(1, measured.footSpanPx);
    isSideProfile = measured.isSideProfile;
  } else {
    isSideProfile = !isPaired && (singleW || 1) / effectiveH >= 0.78;
  }

  const propRatio = isSideProfile
    ? effectiveH / Math.max(1, footSpanPx)
    : effectiveH / Math.max(1, singleW || 1);

  // Keep non-boot low-cut sneakers anchored at sneaker collar height.
  if (!isExplicitBoot) {
    if (isSideProfile && propRatio < 0.72) {
      return Number.isFinite(defaultYTop0) ? defaultYTop0 : g.yAnkles - 2.5;
    }
    if (!isSideProfile && propRatio < 2.05) {
      return Number.isFinite(defaultYTop0) ? defaultYTop0 : g.yAnkles - 2.5;
    }
  }

  const inferredCollarM = isSideProfile
    ? interpAnchorCurve(propRatio, SIDE_FOOTWEAR_COLLAR_ANCHORS)
    : interpAnchorCurve(propRatio, FRONT_FOOTWEAR_COLLAR_ANCHORS);
  const collarM = explicitMinCollarM != null
    ? Math.max(inferredCollarM, explicitMinCollarM)
    : inferredCollarM;

  const mappedYTop = mapCollarMetersTo2DLegY(collarM, g);
  const maxYTop = Number.isFinite(g?.yAnkles) ? g.yAnkles - 2.5 : mappedYTop;
  return Math.min(maxYTop, mappedYTop);
}

/**
 * Image-first bottom proportion estimator anchored to the avatar's waist/pelvis width.
 * Measures top waistband span `waistPx` (rows 3%..14%) and bottom hem span `hemPx` (86%..97%),
 * derives `yBotPhoto` from `cropH / waistPx`, and computes lower-leg/hem flare scaling.
 */
export function computeBottomPhotoProportions(
  croppedAlpha,
  cropW,
  cropH,
  yTop0,
  yCrotchTarget,
  g,
  bottomMetrics
) {
  if (!croppedAlpha || cropW < 8 || cropH < 8 || !g || !bottomMetrics) {
    return null;
  }

  const measureBandSpan = (f0, f1, useOpaqueCount = false) => {
    const y0 = Math.max(0, Math.floor(cropH * f0));
    const y1 = Math.min(cropH - 1, Math.max(y0, Math.floor(cropH * f1)));
    const spans = [];
    for (let y = y0; y <= y1; y++) {
      const rowOff = y * cropW;
      let minX = -1;
      let maxX = -1;
      let opaqueCnt = 0;
      for (let x = 0; x < cropW; x++) {
        if (croppedAlpha[rowOff + x] > 55) {
          if (minX === -1) minX = x;
          maxX = x;
          opaqueCnt++;
        }
      }
      if (minX !== -1 && maxX >= minX) {
        const span = useOpaqueCount ? opaqueCnt : maxX - minX + 1;
        if (span >= Math.max(4, cropW * 0.12)) {
          spans.push(span);
        }
      }
    }
    return medianNumber(spans, 0);
  };

  const waistPx = measureBandSpan(0.03, 0.14, false);
  // Measure true opaque fabric width at hem (excluding any empty inter-leg gap on
  // splayed A-frame flat-lay photos) so straight trousers never flare like chaps.
  const hemPx = measureBandSpan(0.86, 0.97, true) || waistPx;
  if (waistPx < 8) {
    return null;
  }

  const waistHalfSvg = bottomMetrics.avatarPelvisHalfWidthAtY(yTop0);
  const kBottomScale = 1.50;
  const heightToWaistRatio = cropH / Math.max(8, waistPx);
  const yBotPhotoRaw = yTop0 + heightToWaistRatio * (2 * waistHalfSvg) * kBottomScale;
  const yBotPhoto = Math.max(yCrotchTarget + 1.5, Math.min(g.yAnkles + 3.5, yBotPhotoRaw));
  const hemRatio = hemPx / Math.max(8, waistPx);
  const hemFlareScale = Math.max(0.85, Math.min(1.48, hemRatio / 1.10));

  return {
    waistPx,
    hemPx,
    waistHalfSvg,
    heightToWaistRatio,
    yBotPhoto,
    hemRatio,
    hemFlareScale,
  };
}

/**
 * Image-first upper-garment / dress length estimator anchored to the avatar's
 * isolated shoulder width (`2 * g.wShoulders * easeMult`).
 */
export function computeUpperGarmentPhotoYBot({
  yTop0,
  activeBodyH,
  shoulderCorePx,
  g,
  easeMult = 1.04,
  kTopScale = 1.14,
}) {
  if (!g || !Number.isFinite(activeBodyH) || activeBodyH < 8 || !Number.isFinite(shoulderCorePx) || shoulderCorePx < 12) {
    return null;
  }
  const anchorW = 2 * g.wShoulders * easeMult;
  const rawYBot = yTop0 + (activeBodyH / Math.max(12, shoulderCorePx)) * anchorW * kTopScale;
  const minYBot = Math.max(yTop0 + 18, (g.yChest || yTop0 + 40) + 8);
  const maxYBot = (g.yAnkles || 394) + 4.0;
  return Math.max(minYBot, Math.min(maxYBot, rawYBot));
}

function midPhotoXDress(centerU, cropW) {
  return Math.max(1, Math.min(cropW - 1, Math.round(centerU * cropW)));
}

/**
 * Detects dual (or SegFormer-clipped) narrow shoulder straps above a bodice in 2D cutout pixels
 * so the 2D dress canvas can replace crooked/clipped raw straps with straight symmetric straps
 * matched to the intact strap color.
 */
export function detectDualThinStraps2D(croppedAlpha, cropCanvas, cropW, cropH) {
  if (!croppedAlpha || cropW < 24 || cropH < 36) return null;
  const maxScanRow = Math.min(cropH - 1, Math.floor(cropH * 0.25));
  const rRef0 = Math.max(0, Math.floor(cropH * 0.16));
  const rRef1 = Math.min(cropH - 1, Math.ceil(cropH * 0.38));
  const refSpans = [];
  const refCenters = [];
  for (let r = rRef0; r <= rRef1; r++) {
    const off = r * cropW;
    let mn = -1;
    let mx = -1;
    for (let x = 0; x < cropW; x++) {
      if (croppedAlpha[off + x] > 100) {
        if (mn < 0) mn = x;
        mx = x;
      }
    }
    if (mn >= 0 && mx - mn >= cropW * 0.16) {
      refSpans.push(mx - mn + 1);
      refCenters.push(0.5 * (mn + mx));
    }
  }
  if (!refSpans.length) return null;
  refSpans.sort((a, b) => a - b);
  refCenters.sort((a, b) => a - b);
  const bodiceRefSpan = refSpans[Math.floor(refSpans.length * 0.5)];
  const bodiceCenterPx = refCenters[Math.floor(refCenters.length * 0.5)];
  const maxStrapW = Math.max(2, bodiceRefSpan * 0.18);
  const minCenterGap = Math.max(4, bodiceRefSpan * 0.28);

  let dualStrapRows = 0;
  let singleEdgeStrapRows = 0;
  let lastStrapRow = -1;
  const leftRuns = [];
  const rightRuns = [];

  for (let r = 0; r <= maxScanRow; r++) {
    const off = r * cropW;
    const runs = [];
    let inRun = false;
    let r0 = 0;
    for (let x = 0; x < cropW; x++) {
      if (croppedAlpha[off + x] > 100) {
        if (!inRun) {
          inRun = true;
          r0 = x;
        }
      } else if (inRun) {
        runs.push([r0, x]);
        inRun = false;
      }
    }
    if (inRun) runs.push([r0, cropW]);
    if (!runs.length) continue;

    if (runs.length === 2) {
      const lRun = runs[0];
      const rRun = runs[1];
      const lW = lRun[1] - lRun[0];
      const rW = rRun[1] - rRun[0];
      const gap = rRun[0] - lRun[1];
      if (lW > 0 && rW > 0 && lW <= maxStrapW && rW <= maxStrapW && gap >= minCenterGap) {
        lastStrapRow = r;
        dualStrapRows++;
        leftRuns.push({ r, x0: lRun[0], x1: lRun[1] });
        rightRuns.push({ r, x0: rRun[0], x1: rRun[1] });
        continue;
      }
    }
    if (runs.length === 1) {
      const sRun = runs[0];
      const sW = sRun[1] - sRun[0];
      const sCenter = 0.5 * (sRun[0] + sRun[1]);
      const offCenter = Math.abs(sCenter - bodiceCenterPx);
      if (sW > 0 && sW <= maxStrapW && offCenter >= bodiceRefSpan * 0.20) {
        lastStrapRow = r;
        singleEdgeStrapRows++;
        if (sCenter < bodiceCenterPx) leftRuns.push({ r, x0: sRun[0], x1: sRun[1] });
        else rightRuns.push({ r, x0: sRun[0], x1: sRun[1] });
        continue;
      }
    }

    const hasEnoughStrapEvidence =
      dualStrapRows >= 2 ||
      (dualStrapRows >= 1 && singleEdgeStrapRows >= 2) ||
      singleEdgeStrapRows >= 4;
    if (hasEnoughStrapEvidence && r > lastStrapRow) {
      let maxRunSpan = 0;
      let totalSpan = 0;
      for (const [a, b] of runs) {
        const sp = b - a;
        if (sp > maxRunSpan) maxRunSpan = sp;
        totalSpan += sp;
      }
      if (maxRunSpan >= bodiceRefSpan * 0.45 || totalSpan >= bodiceRefSpan * 0.45) {
        const primaryRuns = leftRuns.length > rightRuns.length ? leftRuns : rightRuns;
        let strapHex = '#1f2026';
        try {
          const sctx = cropCanvas?.getContext?.('2d', { willReadFrequently: true });
          if (sctx && primaryRuns.length && lastStrapRow >= 0) {
            const band = sctx.getImageData(0, 0, cropW, lastStrapRow + 1).data;
            const rs = [];
            const gs = [];
            const bs = [];
            for (const run of primaryRuns) {
              for (let x = run.x0; x < run.x1; x++) {
                const o = (run.r * cropW + x) * 4;
                if (band[o + 3] >= 180) {
                  rs.push(band[o]);
                  gs.push(band[o + 1]);
                  bs.push(band[o + 2]);
                }
              }
            }
            if (rs.length) {
              rs.sort((a, b) => a - b);
              gs.sort((a, b) => a - b);
              bs.sort((a, b) => a - b);
              const mid = Math.floor(rs.length * 0.5);
              const toH = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
              strapHex = `#${toH(rs[mid])}${toH(gs[mid])}${toH(bs[mid])}`;
            }
          }
        } catch {
          // Keep default dark strap fallback
        }
        return {
          cutRow: lastStrapRow + 1,
          strapHex,
          leftStrapRows: leftRuns.length,
          rightStrapRows: rightRuns.length,
        };
      }
    }
  }
  return null;
}

/**
 * Tier 1: Warps a real segmented closet garment cutout (`cropCanvas`, `croppedAlpha`)
 * onto the Default Avatar's `400 x 900` canvas so its collar, shoulders, chest,
 * waist, hips, crotch barrier, and hem align with the Default Avatar's exact landmarks.
 */
function warpRealGarmentPhotoToDefaultCanvas(
  cropCanvas,
  croppedAlpha,
  cropW,
  cropH,
  garment,
  roleKey,
  sex = 'female',
  options = {}
) {
  const env = getGarmentAnatomicalEnvelope(garment, roleKey, sex);
  let { g, yTop0, yBot0, yCrotchTarget, bottomMetrics, halfWidthAtY, canonicalLowerBodyMinHalfW } = env;
  if (options.hoodStripped) {
    yTop0 = g.yShoulders - g.neckHeight * 0.56;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = CANVAS_W;
  outCanvas.height = CANVAS_H;
  const ctx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  // Special handling for Footwear: map exactly ONE shoe per foot
  if (roleKey === 'shoes') {
    const shoeAnalysis = analyzeFootwearCutout(croppedAlpha, cropW, cropH);
    const cropRgba =
      options.cropRgba ||
      cropCanvas.getContext('2d', { willReadFrequently: true })?.getImageData(0, 0, cropW, cropH)?.data ||
      null;
    const orientation = detectFootwear2DOrientation(cropRgba, cropW, cropH, shoeAnalysis, garment);
    const hasOverheadCavity = Boolean(orientation.boxes?.some((b) => b?.hasOverheadCavity));

    const footIn = Math.max(2.0, Math.min(g.wInnerAnkle, g.wFootHeel || g.wInnerAnkle) - 2.0);
    const footOut = g.wFootTip + 2.2;
    const shoeWidthSvg = footOut - footIn;

    // Preserve true vertical boot proportions from the trimmed individual shoe cutout
    // anchored to foot length (side profile) or vamp width (front/3/4 profile).
    const singleBox = shoeAnalysis.isPaired ? shoeAnalysis.leftBox : { x: 0, y: 0, w: cropW, h: cropH };
    const singleW = shoeAnalysis.isPaired
      ? 0.5 * (shoeAnalysis.leftBox.w + shoeAnalysis.rightBox.w)
      : cropW;
    const singleH = shoeAnalysis.isPaired
      ? 0.5 * (shoeAnalysis.leftBox.h + shoeAnalysis.rightBox.h)
      : cropH;
    const leftMetrics = measureFootwearBoxMetrics(croppedAlpha, cropW, cropH, shoeAnalysis.leftBox, shoeAnalysis.isPaired);
    const rightMetrics = shoeAnalysis.isPaired
      ? measureFootwearBoxMetrics(croppedAlpha, cropW, cropH, shoeAnalysis.rightBox, true)
      : leftMetrics;
    const avgMetrics = {
      effTopRy: Math.round(0.5 * (leftMetrics.effTopRy + rightMetrics.effTopRy)),
      effectiveH: 0.5 * (leftMetrics.effectiveH + rightMetrics.effectiveH),
      footSpanPx: 0.5 * (leftMetrics.footSpanPx + rightMetrics.footSpanPx),
      isSideProfile: leftMetrics.isSideProfile || rightMetrics.isSideProfile,
      isPaired: shoeAnalysis.isPaired,
      hasOverheadCavity,
      box: singleBox,
    };
    const effectiveYTop0 = compute2DShoeYTop(garment, singleW, singleH, g, shoeWidthSvg, yBot0, yTop0, avgMetrics);

    // Draw the trimmed shaft span into [effectiveYTop0 .. yBot0] while keeping any thin top
    // pull-loop visible just above effectiveYTop0 without inflating the collar line.
    const collarHeightSvg = Math.max(4, yBot0 - effectiveYTop0);
    const fullToEffH = Math.max(1, singleH / Math.max(1, avgMetrics.effectiveH));
    const dh = collarHeightSvg * fullToEffH * SCALE;
    const dy = Math.max(0, yBot0 * SCALE - dh);

    // Avoid horizontally crushing side-profile toe-to-heel cutouts when singleW > singleH.
    const effAspect = singleW / Math.max(1, avgMetrics.effectiveH);
    let drawWSvg = shoeWidthSvg;
    if (!hasOverheadCavity && (avgMetrics.isSideProfile || effAspect > 1.0) && effAspect > 0.72) {
      const footCenterOffset = 0.5 * (footIn + footOut);
      const maxNonOverlapW = 2 * Math.max(shoeWidthSvg * 0.5, footCenterOffset - 3.5);
      const naturalW = collarHeightSvg * Math.min(effAspect, 1.35);
      drawWSvg = Math.max(shoeWidthSvg, Math.min(naturalW, shoeWidthSvg * 1.85, maxNonOverlapW));
    }
    const extraW = Math.max(0, drawWSvg - shoeWidthSvg);
    const rightInnerX = Math.max(g.x0 + 3.0, g.x0 + footIn - extraW * 0.35);
    const shoeW = drawWSvg * SCALE;
    const dxRight = rightInnerX * SCALE;
    const dxLeft = (2 * g.x0 - rightInnerX - drawWSvg) * SCALE;

    const drawOrientedShoe = (sx, sy, sw, sh, dstX, dstY, dstW, dstH, flipX = false, flipY = false) => {
      if (!flipX && !flipY) {
        ctx.drawImage(cropCanvas, sx, sy, sw, sh, dstX, dstY, dstW, dstH);
        return;
      }
      ctx.save();
      ctx.translate(dstX + dstW * 0.5, dstY + dstH * 0.5);
      ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
      ctx.drawImage(cropCanvas, sx, sy, sw, sh, -dstW * 0.5, -dstH * 0.5, dstW, dstH);
      ctx.restore();
    };

    if (shoeAnalysis.isPaired) {
      const { leftBox, rightBox } = shoeAnalysis;
      if (orientation.swapPair) {
        // Wearer-POV top-down pair: rotating 180 deg puts collars at the top ankle
        // and swaps wearer-right/left into viewer-left/right feet on the front-facing avatar.
        drawOrientedShoe(rightBox.x, rightBox.y, rightBox.w, rightBox.h, dxLeft, dy, shoeW, dh, true, true);
        drawOrientedShoe(leftBox.x, leftBox.y, leftBox.w, leftBox.h, dxRight, dy, shoeW, dh, true, true);
      } else {
        drawOrientedShoe(
          leftBox.x,
          leftBox.y,
          leftBox.w,
          leftBox.h,
          dxLeft,
          dy,
          shoeW,
          dh,
          orientation.flipLeft180,
          orientation.flipLeft180
        );
        drawOrientedShoe(
          rightBox.x,
          rightBox.y,
          rightBox.w,
          rightBox.h,
          dxRight,
          dy,
          shoeW,
          dh,
          orientation.flipRight180,
          orientation.flipRight180
        );
      }
    } else if (orientation.flipSingle180) {
      // Single upside-down shoe: rotate 180 deg onto right foot and mirror across centerline onto left foot.
      drawOrientedShoe(0, 0, cropW, cropH, dxRight, dy, shoeW, dh, true, true);
      drawOrientedShoe(0, 0, cropW, cropH, dxLeft, dy, shoeW, dh, false, true);
    } else {
      // Single upright shoe in photo: draw onto right foot and mirror onto left foot.
      drawOrientedShoe(0, 0, cropW, cropH, dxRight, dy, shoeW, dh, false, false);
      drawOrientedShoe(0, 0, cropW, cropH, dxLeft, dy, shoeW, dh, true, false);
    }
    return outCanvas;
  }

  const SLICES = 64;
  const isPantsOrShorts =
    roleKey === 'bottom' &&
    bottomMetrics &&
    !bottomMetrics.isSkirt &&
    !bottomMetrics.isBriefOrBikini;

  // Image-first 2D Bottoms Proportions anchored to avatar waist/pelvis width (waist/2)
  const bottomPhotoProps = roleKey === 'bottom'
    ? computeBottomPhotoProportions(croppedAlpha, cropW, cropH, yTop0, yCrotchTarget, g, bottomMetrics)
    : null;
  if (bottomPhotoProps) {
    yBot0 = bottomPhotoProps.yBotPhoto;
  }

  // Detect photo crotch ("crunch") split ratio for pants/shorts so we can map
  // [0..vCrotchPhoto] -> [yTop0..yCrotchTarget] and [vCrotchPhoto..1] -> [yCrotchTarget..yBot0]
  const vCrotchPhoto = isPantsOrShorts
    ? detectPantsCrotchRatio(croppedAlpha, cropW, cropH, bottomMetrics.isShort)
    : null;

  const isHoodieUpper =
    !options.hoodStripped && (roleKey === 'top' || roleKey === 'mid_layer' || roleKey === 'outerwear') && isHoodieGarment(garment);

  // Helper that maps normalized SVG slice position `tSvg` (0..1 in [yTop0, yBot0])
  // to normalized photo vertical coordinate `vPhoto` (0..1 in [0, cropH])
  const mapSvgFractionToPhotoV = (tSvg) => {
    const ySvg = yTop0 + tSvg * (yBot0 - yTop0);
    if (isHoodieUpper && g.yShoulders > yTop0 + 4 && g.yShoulders < yBot0 - 10) {
      const vHoodPhoto = 0.21;
      if (ySvg <= g.yShoulders) {
        const hoodFrac = (ySvg - yTop0) / Math.max(1, g.yShoulders - yTop0);
        return hoodFrac * vHoodPhoto;
      }
      const torsoFrac = (ySvg - g.yShoulders) / Math.max(1, yBot0 - g.yShoulders);
      return vHoodPhoto + torsoFrac * (1 - vHoodPhoto);
    }
    if (
      !isPantsOrShorts ||
      vCrotchPhoto === null ||
      yCrotchTarget <= yTop0 + 4 ||
      yCrotchTarget >= yBot0 - 4
    ) {
      return tSvg;
    }
    if (ySvg <= yCrotchTarget) {
      const riseFrac = (ySvg - yTop0) / Math.max(1, yCrotchTarget - yTop0);
      return riseFrac * vCrotchPhoto;
    }
    const legFrac = (ySvg - yCrotchTarget) / Math.max(1, yBot0 - yCrotchTarget);
    return vCrotchPhoto + legFrac * (1 - vCrotchPhoto);
  };

  const rawU0 = new Float64Array(SLICES);
  const rawU1 = new Float64Array(SLICES);

  for (let s = 0; s < SLICES; s++) {
    const v0 = mapSvgFractionToPhotoV(s / SLICES);
    const v1 = mapSvgFractionToPhotoV((s + 1) / SLICES);
    const sy0 = Math.max(0, Math.min(cropH - 1, Math.floor(v0 * cropH)));
    const sy1 = Math.max(sy0 + 1, Math.min(cropH, Math.ceil(v1 * cropH)));
    let minX = -1;
    let maxX = -1;
    for (let x = 0; x < cropW; x++) {
      let hit = false;
      for (let y = sy0; y < sy1; y++) {
        if (croppedAlpha[y * cropW + x] > 60) {
          hit = true;
          break;
        }
      }
      if (hit) {
        if (minX === -1) minX = x;
        maxX = x;
      }
    }
    if (minX !== -1 && maxX > minX + 2) {
      let curU0 = minX / Math.max(1, cropW - 1);
      let curU1 = maxX / Math.max(1, cropW - 1);
      // For pants/shorts: below crotch, detect when one leg ends before the other (uneven hems or cuffs)
      // to prevent bounding box collapse, coordinate shifts, and diagonal smeared stretching!
      if (isPantsOrShorts && s > 0 && s >= Math.floor(SLICES * 0.35)) {
        const prevSpan = rawU1[s - 1] - rawU0[s - 1];
        const curSpan = curU1 - curU0;
        if (prevSpan > 0.24 && curSpan < 0.68 * prevSpan) {
          const leftJump = curU0 - rawU0[s - 1];
          const rightJump = rawU1[s - 1] - curU1;
          if (curU1 < 0.50 || rightJump > leftJump + 0.06) {
            curU1 = rawU1[s - 1];
          } else if (curU0 > 0.50 || leftJump > rightJump + 0.06) {
            curU0 = rawU0[s - 1];
          }
        }
      }
      rawU0[s] = curU0;
      rawU1[s] = curU1;
    } else {
      rawU0[s] = s > 0 ? rawU0[s - 1] : 0.15;
      rawU1[s] = s > 0 ? rawU1[s - 1] : 0.85;
    }
  }

  // Smooth [rawU0, rawU1] with a 7-tap moving average
  const smoothU0 = new Float64Array(SLICES);
  const smoothU1 = new Float64Array(SLICES);
  for (let s = 0; s < SLICES; s++) {
    let sum0 = 0;
    let sum1 = 0;
    let cnt = 0;
    for (let k = Math.max(0, s - 3); k <= Math.min(SLICES - 1, s + 3); k++) {
      sum0 += rawU0[k];
      sum1 += rawU1[k];
      cnt++;
    }
    smoothU0[s] = sum0 / cnt;
    smoothU1[s] = sum1 / cnt;
  }

  // =========================================================================
  // 2. TOPS / OUTERWEAR / DRESSES:
  //    Fit the avatar's shoulders and neckline (`yTop0 = g.yChin - 0.6`,
  //    shoulder width `2 * (g.wShoulders * easeMult + 2.2)`), leaving the
  //    garment's original silhouette and cut 100% untouched.
  // =========================================================================
  if (
    roleKey === 'top' ||
    roleKey === 'mid_layer' ||
    roleKey === 'outerwear' ||
    roleKey === 'dress' ||
    roleKey === 'full_body'
  ) {
    const isDressRole = roleKey === 'dress' || roleKey === 'full_body';
    const dressText = isDressRole
      ? `${garment?.title || ''} ${garment?.name || ''} ${garment?.caption || ''} ${garment?.sub_category || ''} ${garment?.item_type || ''} ${garment?.category || ''}`.replace(/\u00a0/g, ' ').toLowerCase()
      : '';
    const isFittedDressKeyword =
      isDressRole &&
      /(?:bodycon|pencil\s*dress|sheath\s*dress|column\s*dress|mermaid|fishtail|trumpet|empire|shirt\s*dress|slip\s*dress|wrap\s*dress|שמלת\s*בודיקון|שמלה\s*ישרה|שמלת\s*בת\s*ים)/iu.test(
        dressText
      );
    const isFloorLengthGown =
      isDressRole &&
      (String(garment?.garment_anatomy?.hem_landmark || '').toLowerCase() === 'floor' ||
        /(?:ball\s*gown|ballgown|ball\s*dress(?:es)?|evening\s*(?:gown|dress)|formal\s*gown|wedding\s*dress|bridal\s*gown|mermaid|fishtail|floor[\s-]*length|prom\s*gown|quincea[nñ]era|שמלת\s*נשף|שמלת\s*ערב|שמלת\s*כלה|שמלת\s*בת\s*ים|עד\s*הרצפה)/iu.test(
          dressText
        ) ||
        (!isFittedDressKeyword && /(?:^|[^\p{L}\p{N}])gown(?=$|[^\p{L}\p{N}])/iu.test(dressText)));
    const isFlaredDressKeyword =
      isDressRole &&
      (/(?:ball\s*gown|ballgown|ball\s*dress(?:es)?|evening\s*gown|a[\s-]*line|skater|fit\s*(?:and|&)\s*flare|mermaid|princess|empire|flared|שמלת\s*נשף|שמלת\s*גזרת\s*a|שמלה\s*מתרחבת)/iu.test(
        dressText
      ) ||
        (!isFittedDressKeyword && /(?:^|[^\p{L}\p{N}])gown(?=$|[^\p{L}\p{N}])/iu.test(dressText)));

    // ── Dedicated Bodice-vs-Skirt Decoupled Dress Fitter ──
    // On wide-skirt dresses (ball gowns, A-line, skater, fit-and-flare, mermaid),
    // scaling the whole photo by a single factor clamped to canvas width crushes
    // the bodice so the avatar's bra cups and bikini briefs stick out past the dress.
    // Measure the upper bust bodice independently (0.06..0.18), center on the bodice
    // spine (ignoring asymmetrical billowing trains), and sweep smoothly to the floor.
    if (isDressRole) {
      const upperSpans = [];
      const chestCoreSpans = [];
      const upperCenters = [];
      const sU0 = Math.floor(SLICES * 0.06);
      const sU1 = Math.floor(SLICES * 0.18);
      for (let s = sU0; s <= sU1; s++) {
        const sp = smoothU1[s] - smoothU0[s];
        if (sp > 0.05) {
          upperSpans.push(sp);
          upperCenters.push(0.5 * (smoothU0[s] + smoothU1[s]));
        }
      }
      // Exclude flared cap/flutter shoulder sleeves above the ribcage when measuring the fitted bodice core
      for (let s = Math.floor(SLICES * 0.16); s <= Math.floor(SLICES * 0.30); s++) {
        const sp = smoothU1[s] - smoothU0[s];
        if (sp > 0.06) {
          chestCoreSpans.push(sp);
        }
      }
      upperSpans.sort((a, b) => a - b);
      chestCoreSpans.sort((a, b) => a - b);
      upperCenters.sort((a, b) => a - b);
      const topShoulderSpanU =
        upperSpans.length > 0
          ? Math.max(0.08, upperSpans[Math.floor(upperSpans.length * 0.5)])
          : 0.30;
      const midChestSpanU =
        chestCoreSpans.length > 0
          ? Math.max(0.08, chestCoreSpans[Math.floor(chestCoreSpans.length * 0.5)])
          : topShoulderSpanU;
      const bodiceSpanU = topShoulderSpanU > midChestSpanU * 1.24
        ? Math.max(0.14, midChestSpanU * 1.06)
        : topShoulderSpanU;
      const bodiceCenterU =
        upperCenters.length > 0
          ? Math.max(0.28, Math.min(0.72, upperCenters[Math.floor(upperCenters.length * 0.5)]))
          : 0.5;

      // Measure narrowest waist slice between 18% and 44%
      let sWaist = Math.floor(SLICES * 0.30);
      let minWaistSpanU = Infinity;
      for (let s = Math.floor(SLICES * 0.18); s <= Math.floor(SLICES * 0.44); s++) {
        const sp = smoothU1[s] - smoothU0[s];
        if (sp > 0.06 && sp < minWaistSpanU) {
          minWaistSpanU = sp;
          sWaist = s;
        }
      }
      let skirtMaxSpanU = 0;
      for (let s = Math.floor(SLICES * 0.55); s <= Math.floor(SLICES * 0.96); s++) {
        const sp = smoothU1[s] - smoothU0[s];
        if (sp > skirtMaxSpanU) skirtMaxSpanU = sp;
      }

      const isWideSkirtDress = skirtMaxSpanU > bodiceSpanU * 1.32 || isFlaredDressKeyword || isFloorLengthGown;

      // Use true bodice width (NOT inflated billowing skirt width) to estimate length
      const dressYBotPhoto = computeUpperGarmentPhotoYBot({
        yTop0,
        activeBodyH: cropH,
        shoulderCorePx: Math.max(12, bodiceSpanU * cropW),
        g,
        easeMult: env.easeMult,
      });
      if (isFloorLengthGown) {
        yBot0 = g.yFeet + 4.5;
      } else if (Number.isFinite(dressYBotPhoto)) {
        yBot0 = Math.max(yBot0, dressYBotPhoto);
      }

      const bodiceTargetHalfW =
        Math.max(g.wShoulders * 0.96, g.wChest + 8.5) * env.easeMult;
      const bodiceFullSvgWidth = (2 * bodiceTargetHalfW) / Math.max(0.10, bodiceSpanU);
      const skirtEndFullWidth = Math.min(
        bodiceFullSvgWidth,
        196 / Math.max(0.45, skirtMaxSpanU)
      );

      if (isWideSkirtDress) {
        // ── Straight A-line / Triangle Skirt below waist (ZERO spherical bulge, ZERO hip pinch) ──
        // Above sWaist: keep the upper bodice & cap sleeves fitted to the chest/shoulders.
        // At & below sWaist: map the actual opaque left/right photo edges linearly from a smooth
        // waist half-width (`waistHalfW`) down to the full hem half-width (`hemHalfW`) in a
        // straight triangle, guaranteeing hips & underwear stay completely covered.
        const maxLeftDist = g.x0 - 2.0;
        const maxRightDist = CANVAS_W / SCALE - 2.0 - g.x0;
        const maxHemHalfW = Math.min(maxLeftDist, maxRightDist);
        const smooth01 = (a, b, x) => {
          const t = Math.max(0, Math.min(1, (x - a) / Math.max(1e-5, b - a)));
          return t * t * (3 - 2 * t);
        };

        const photoLeftU = new Float64Array(SLICES);
        const photoRightU = new Float64Array(SLICES);
        for (let s = 0; s < SLICES; s++) {
          photoLeftU[s] = Math.max(0.05, bodiceCenterU - smoothU0[s]);
          photoRightU[s] = Math.max(0.05, smoothU1[s] - bodiceCenterU);
        }

        // Compute waist half-width right at sWaist (snug to waist, never ballooning above chest width)
        const waistRawHalfL = photoLeftU[sWaist] * bodiceFullSvgWidth;
        const waistRawHalfR = photoRightU[sWaist] * bodiceFullSvgWidth;
        const waistHalfW = Math.max(
          g.wWaist + 3.0,
          Math.min(g.wChest + 3.5, 0.5 * (waistRawHalfL + waistRawHalfR))
        );
        const hemHalfW = Math.max(
          Math.min(maxHemHalfW, 0.5 * skirtMaxSpanU * skirtEndFullWidth),
          isFloorLengthGown
            ? Math.min(maxHemHalfW, Math.max(g.wFootTip - g.x0 + 36, 82))
            : Math.min(maxHemHalfW, g.wHip + 26)
        );
        const yWaistSvg = yTop0 + ((sWaist + 0.5) / SLICES) * (yBot0 - yTop0);

        const targetHalfL = new Float64Array(SLICES);
        const targetHalfR = new Float64Array(SLICES);
        for (let s = 0; s < SLICES; s++) {
          const ySvgMid = yTop0 + ((s + 0.5) / SLICES) * (yBot0 - yTop0);
          if (s <= sWaist) {
            const rawL = photoLeftU[s] * bodiceFullSvgWidth;
            const rawR = photoRightU[s] * bodiceFullSvgWidth;
            // Gently taper the bottom few bodice rows right above sWaist into waistHalfW so there
            // is zero step or spherical bulge at the waist seam while keeping cap sleeves intact.
            const tTaper = smooth01(Math.max(0, sWaist - 4), sWaist, s);
            const effL = rawL > waistHalfW ? rawL * (1 - tTaper) + waistHalfW * tTaper : rawL;
            const effR = rawR > waistHalfW ? rawR * (1 - tTaper) + waistHalfW * tTaper : rawR;
            targetHalfL[s] = effL;
            targetHalfR[s] = effR;
          } else {
            const yFrac = Math.max(0, Math.min(1, (ySvgMid - yWaistSvg) / Math.max(1, yBot0 - yWaistSvg)));
            let triHalf = waistHalfW + (hemHalfW - waistHalfW) * yFrac;
            // Safety floor covering the full canonical avatar waist/hips/thighs/knees/calves
            // so narrower A-line or midi dresses never expose hip skin or underwear straps.
            const bodyFloor = canonicalLowerBodyMinHalfW(ySvgMid);
            triHalf = Math.max(triHalf, bodyFloor);
            // Keep waist-to-knee strictly symmetric straight triangle; allow subtle natural train
            // asymmetry only on the lower 35% of floor-length gowns, capped safely inside canvas.
            let hL = Math.min(maxLeftDist, triHalf);
            let hR = Math.min(maxRightDist, triHalf);
            if (isFloorLengthGown && yFrac > 0.62) {
              const asymBlend = smooth01(0.62, 0.96, yFrac);
              const symU = Math.max(0.08, 0.5 * (photoLeftU[s] + photoRightU[s]));
              const ratioL = Math.min(1.18, Math.max(0.92, photoLeftU[s] / symU));
              const ratioR = Math.min(1.18, Math.max(0.92, photoRightU[s] / symU));
              hL = Math.min(maxLeftDist, triHalf * (1 - asymBlend) + triHalf * ratioL * asymBlend);
              hR = Math.min(maxRightDist, triHalf * (1 - asymBlend) + triHalf * ratioR * asymBlend);
            }
            targetHalfL[s] = hL;
            targetHalfR[s] = hR;
          }
        }

        // Smooth waist-seam transition across target rendered edges (never blurring width multipliers!)
        const smoothHalfL = new Float64Array(targetHalfL);
        const smoothHalfR = new Float64Array(targetHalfR);
        for (let s = Math.max(1, sWaist - 3); s <= Math.min(SLICES - 2, sWaist + 3); s++) {
          smoothHalfL[s] = 0.25 * targetHalfL[s - 1] + 0.50 * targetHalfL[s] + 0.25 * targetHalfL[s + 1];
          smoothHalfR[s] = 0.25 * targetHalfR[s - 1] + 0.50 * targetHalfR[s] + 0.25 * targetHalfR[s + 1];
        }

        // Smooth photoLeftU/photoRightU slightly so tiny lace cutouts don't ripple the straight edge
        const smoothPL = new Float64Array(SLICES);
        const smoothPR = new Float64Array(SLICES);
        for (let s = 0; s < SLICES; s++) {
          let sumL = 0;
          let sumR = 0;
          let cnt = 0;
          for (let d = -2; d <= 2; d++) {
            const idx = Math.max(0, Math.min(SLICES - 1, s + d));
            sumL += photoLeftU[idx];
            sumR += photoRightU[idx];
            cnt++;
          }
          smoothPL[s] = sumL / cnt;
          smoothPR[s] = sumR / cnt;
        }

        // Render fine ~2px vertical strips with linearly interpolated edge targets & photo spans
        const renderStrips = Math.max(SLICES, Math.ceil((yBot0 - yTop0) * SCALE / 2));
        const sampleArr = (arr, tMid) => {
          const pos = Math.max(0, Math.min(SLICES - 1, tMid * (SLICES - 1)));
          const i0 = Math.floor(pos);
          const i1 = Math.min(SLICES - 1, i0 + 1);
          const frac = pos - i0;
          return arr[i0] * (1 - frac) + arr[i1] * frac;
        };
        const splitX = midPhotoXDress(bodiceCenterU, cropW);
        const rightSrcW = Math.max(1, cropW - splitX);

        const gaStrapStyle2d = String(garment?.garment_anatomy?.strap_style || '').toLowerCase().trim();
        const isExplicitThinStrap2d =
          gaStrapStyle2d === 'spaghetti' ||
          gaStrapStyle2d === 'thin' ||
          /\b(?:spaghetti\s*straps?|thin\s*straps?)\b/iu.test(dressText);
        const isExcludedFormal2d =
          /(?:ball\s*gown|ballgown|cap\s*sleeves?|off[\s_-]*(?:the[\s_-]*)?shoulder|halter|one[\s_-]*shoulder)/iu.test(dressText) ||
          (!isExplicitThinStrap2d && /(?:evening\s*(?:gown|dress)|formal\s*gown|wedding\s*dress|bridal\s*gown|embroider|beaded|sequin|rhinestone|flutter)/iu.test(dressText));
        const thinStrapInfo2d =
          !g.isMale &&
          !env.isStrapless &&
          gaStrapStyle2d !== 'strapless' &&
          gaStrapStyle2d !== 'cap' &&
          gaStrapStyle2d !== 'wide' &&
          !isExcludedFormal2d
            ? detectDualThinStraps2D(croppedAlpha, cropCanvas, cropW, cropH)
            : null;
        const cutRowPx = thinStrapInfo2d ? thinStrapInfo2d.cutRow : 0;

        for (let s = 0; s < renderStrips; s++) {
          const t0 = s / renderStrips;
          const t1 = (s + 1) / renderStrips;
          const tMid = 0.5 * (t0 + t1);
          const v0 = mapSvgFractionToPhotoV(t0);
          const v1 = mapSvgFractionToPhotoV(t1);
          let sy = v0 * cropH;
          let sh = Math.max(1, (v1 - v0) * cropH);
          const ySvgTop = yTop0 + t0 * (yBot0 - yTop0);
          const ySvgBot = yTop0 + t1 * (yBot0 - yTop0);
          let dy = ySvgTop * SCALE;
          let dh = (ySvgBot - ySvgTop) * SCALE + 0.95;

          if (cutRowPx > 0) {
            if (sy + sh <= cutRowPx) continue;
            if (sy < cutRowPx) {
              const trimFrac = (cutRowPx - sy) / sh;
              sy = cutRowPx;
              sh = Math.max(1, sh * (1 - trimFrac));
              dy += dh * trimFrac;
              dh = Math.max(1, dh * (1 - trimFrac));
            }
          }

          const hL = sampleArr(smoothHalfL, tMid);
          const hR = sampleArr(smoothHalfR, tMid);
          const pL = sampleArr(smoothPL, tMid);
          const pR = sampleArr(smoothPR, tMid);
          const leftDestW = (hL / Math.max(0.05, pL)) * bodiceCenterU * SCALE;
          const rightDestW = (hR / Math.max(0.05, pR)) * (1 - bodiceCenterU) * SCALE;
          ctx.drawImage(cropCanvas, 0, sy, splitX, sh, g.x0 * SCALE - leftDestW, dy, leftDestW + 0.5, dh);
          ctx.drawImage(
            cropCanvas,
            splitX,
            sy,
            rightSrcW,
            sh,
            g.x0 * SCALE,
            dy,
            rightDestW,
            dh
          );
        }

        if (thinStrapInfo2d) {
          // Draw two straight, symmetric thin shoulder straps matched to the intact strap color,
          // anchored cleanly from the avatar's shoulder slope down into the real opaque bra-cup edge.
          const strapOffsetSvg = Math.max(g.wNeck + 8.0, g.wShoulders * 0.54);
          const strapWPx = Math.round(Math.max(5.5, Math.min(7.5, g.wShoulders * 0.17)) * 1);
          // Anchor top of each strap flush on the avatar's rendered shoulder/trapezius ridge
          // (~0.57 * neckHeight above the shoulder-joint landmark yShoulders in the 2D snapshot).
          const shoulderRidgeLift = Math.min(10.5, Math.max(8.5, (g.neckHeight || 16.6) * 0.57));
          const yStrapTopPx = Math.round((g.yShoulders - shoulderRidgeLift) * SCALE);
          const maxScanYPx = Math.min(CANVAS_H - 1, Math.round((g.yChest + 22) * SCALE));
          let outDataForStraps = null;
          try {
            outDataForStraps = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H).data;
          } catch {
            outDataForStraps = null;
          }
          const findCupTopPx = (centerX) => {
            if (!outDataForStraps) return Math.round((g.yChest - 4) * SCALE);
            const x0 = Math.max(0, centerX - 1);
            const x1 = Math.min(CANVAS_W - 1, centerX + 1);
            for (let y = Math.max(0, yStrapTopPx); y <= maxScanYPx; y++) {
              const rowOff = y * CANVAS_W;
              for (let x = x0; x <= x1; x++) {
                if (outDataForStraps[(rowOff + x) * 4 + 3] >= 160) return y;
              }
            }
            return Math.round((g.yChest - 4) * SCALE);
          };
          const leftCx = Math.round((g.x0 - strapOffsetSvg) * SCALE);
          const rightCx = Math.round((g.x0 + strapOffsetSvg) * SCALE);
          const yCupPx = Math.max(findCupTopPx(leftCx), findCupTopPx(rightCx));
          const yStrapBotPx = Math.min(CANVAS_H - 1, yCupPx + 6);
          const strapHPx = Math.max(6, yStrapBotPx - yStrapTopPx);

          ctx.save();
          ctx.fillStyle = thinStrapInfo2d.strapHex;
          for (const cx of [leftCx, rightCx]) {
            const sx = Math.round(cx - strapWPx / 2);
            if (typeof ctx.roundRect === 'function') {
              ctx.beginPath();
              ctx.roundRect(sx, yStrapTopPx, strapWPx, strapHPx, [2, 2, 0, 0]);
              ctx.fill();
            } else {
              ctx.fillRect(sx, yStrapTopPx, strapWPx, strapHPx);
            }
          }
          ctx.restore();
        }
        return outCanvas;
      }

      // ── Straight / Column / Bodycon / Sheath / Sleeved Dress Fitter ──
      // Never fall back to a uniform shoulder-width rectangle for straight/fitted dresses:
      // retarget sleeves if present, and fit every row from bodice down through waist, hips,
      // thighs, knees, and calves so the dress covers the full avatar silhouette cleanly.
      const dressSleeveInfo = detectTopTorsoAndSleeves(croppedAlpha, cropW, cropH, bodiceCenterU, { maxScanFrac: 0.58 });
      const dressTargetArmFrac = estimateTargetSleeveArmFrac(garment, dressSleeveInfo);
      const hasDressSleeveRetarget = Boolean(
        dressTargetArmFrac > 0.15 &&
        (dressSleeveInfo.needsSleeveRetarget || dressSleeveInfo.needsVerticalSleeveRetarget)
      );

      if (hasDressSleeveRetarget) {
        const scalePt = (pt) => ({ x: pt.x * SCALE, y: pt.y * SCALE });
        const drawDressSleeveQuads = (quads) => {
          for (const q of quads) {
            const dT0 = scalePt(q.dTop0);
            const dT1 = scalePt(q.dTop1);
            const dB0 = scalePt(q.dBot0);
            const dB1 = scalePt(q.dBot1);
            drawTexturedTriangle(ctx, cropCanvas, q.sTop0, q.sTop1, q.sBot1, dT0, dT1, dB1);
            drawTexturedTriangle(ctx, cropCanvas, q.sTop0, q.sBot1, q.sBot0, dT0, dB1, dB0);
          }
        };
        if (dressSleeveInfo.needsSleeveRetarget) {
          drawDressSleeveQuads(buildSleeveRetargetQuads(dressSleeveInfo.leftWing, -1, g, yTop0, dressTargetArmFrac, false));
          drawDressSleeveQuads(buildSleeveRetargetQuads(dressSleeveInfo.rightWing, 1, g, yTop0, dressTargetArmFrac, false));
        } else if (dressSleeveInfo.needsVerticalSleeveRetarget) {
          drawDressSleeveQuads(buildVerticalSleeveRetargetQuads(dressSleeveInfo.verticalLeftSleeve, -1, g, yTop0, dressTargetArmFrac, false));
          drawDressSleeveQuads(buildVerticalSleeveRetargetQuads(dressSleeveInfo.verticalRightSleeve, 1, g, yTop0, dressTargetArmFrac, false));
        }
      }

      const maxLeftDistFit = g.x0 - 2.0;
      const maxRightDistFit = CANVAS_W / SCALE - 2.0 - g.x0;
      const targetHalfFit = new Float64Array(SLICES);
      const photoLeftFit = new Float64Array(SLICES);
      const photoRightFit = new Float64Array(SLICES);
      const bodiceCoreLeftU = hasDressSleeveRetarget ? dressSleeveInfo.torsoLeftU : 0;
      const bodiceCoreRightU = hasDressSleeveRetarget ? dressSleeveInfo.torsoRightU : 1;
      const centerUFit = hasDressSleeveRetarget
        ? 0.5 * (bodiceCoreLeftU + bodiceCoreRightU)
        : bodiceCenterU;
      const splitXFit = midPhotoXDress(centerUFit, cropW);

      for (let s = 0; s < SLICES; s++) {
        const ySvgMid = yTop0 + ((s + 0.5) / SLICES) * (yBot0 - yTop0);
        const useTorsoClip = hasDressSleeveRetarget && ySvgMid <= g.yWaist + 4;
        const uL = useTorsoClip ? Math.max(smoothU0[s], bodiceCoreLeftU) : smoothU0[s];
        const uR = useTorsoClip ? Math.min(smoothU1[s], bodiceCoreRightU) : smoothU1[s];
        const pL = Math.max(0.06, centerUFit - uL);
        const pR = Math.max(0.06, uR - centerUFit);
        photoLeftFit[s] = pL;
        photoRightFit[s] = pR;

        const naturalHalf = 0.5 * (pL + pR) * bodiceFullSvgWidth;
        const bodyFloor = ySvgMid <= g.yWaist
          ? Math.max(halfWidthAtY(ySvgMid), g.wChest + 3.5)
          : canonicalLowerBodyMinHalfW(ySvgMid);
        targetHalfFit[s] = Math.min(Math.min(maxLeftDistFit, maxRightDistFit), Math.max(naturalHalf, bodyFloor));
      }

      // 3-tap smooth on target half-width so waist-to-hip flare is organic with zero steps
      const smoothHalfFit = new Float64Array(SLICES);
      for (let s = 0; s < SLICES; s++) {
        let sum = 0;
        let cnt = 0;
        for (let d = -1; d <= 1; d++) {
          const idx = Math.max(0, Math.min(SLICES - 1, s + d));
          sum += targetHalfFit[idx];
          cnt++;
        }
        smoothHalfFit[s] = sum / cnt;
      }

      const gaStrapFit = String(garment?.garment_anatomy?.strap_style || '').toLowerCase().trim();
      const isExplicitThinStrapFit =
        gaStrapFit === 'spaghetti' ||
        gaStrapFit === 'thin' ||
        /\b(?:spaghetti\s*straps?|thin\s*straps?)\b/iu.test(dressText);
      const thinStrapInfoFit =
        !g.isMale &&
        !env.isStrapless &&
        !hasDressSleeveRetarget &&
        gaStrapFit !== 'strapless' &&
        gaStrapFit !== 'cap' &&
        gaStrapFit !== 'wide' &&
        (isExplicitThinStrapFit || !/(?:cap\s*sleeves?|off[\s_-]*(?:the[\s_-]*)?shoulder|halter|one[\s_-]*shoulder)/iu.test(dressText))
          ? detectDualThinStraps2D(croppedAlpha, cropCanvas, cropW, cropH)
          : null;
      const cutRowFit = thinStrapInfoFit ? thinStrapInfoFit.cutRow : 0;

      for (let s = 0; s < SLICES; s++) {
        const t0 = s / SLICES;
        const t1 = (s + 1) / SLICES;
        const v0 = mapSvgFractionToPhotoV(t0);
        const v1 = mapSvgFractionToPhotoV(t1);
        let sy = v0 * cropH;
        let sh = Math.max(1, (v1 - v0) * cropH);
        const ySvgTop = yTop0 + t0 * (yBot0 - yTop0);
        const ySvgBot = yTop0 + t1 * (yBot0 - yTop0);
        const ySvgMid = 0.5 * (ySvgTop + ySvgBot);
        let dy = ySvgTop * SCALE;
        let dh = (ySvgBot - ySvgTop) * SCALE + 0.95;

        if (cutRowFit > 0) {
          if (sy + sh <= cutRowFit) continue;
          if (sy < cutRowFit) {
            const trimFrac = (cutRowFit - sy) / sh;
            sy = cutRowFit;
            sh = Math.max(1, sh * (1 - trimFrac));
            dy += dh * trimFrac;
            dh = Math.max(1, dh * (1 - trimFrac));
          }
        }

        const useTorsoClip = hasDressSleeveRetarget && ySvgMid <= g.yWaist + 4;
        const srcLX = useTorsoClip ? dressSleeveInfo.torsoLeftX : 0;
        const srcLW = Math.max(1, splitXFit - srcLX);
        const srcRX = splitXFit;
        const srcRW = Math.max(1, (useTorsoClip ? dressSleeveInfo.torsoRightX : cropW) - splitXFit);
        const hT = smoothHalfFit[s];
        const pL = Math.max(0.06, photoLeftFit[s]);
        const pR = Math.max(0.06, photoRightFit[s]);
        const srcLeftFrac = srcLW / Math.max(1, cropW);
        const srcRightFrac = srcRW / Math.max(1, cropW);
        const leftDestW = (hT / pL) * srcLeftFrac * SCALE;
        const rightDestW = (hT / pR) * srcRightFrac * SCALE;

        ctx.drawImage(cropCanvas, srcLX, sy, srcLW, sh, g.x0 * SCALE - leftDestW, dy, leftDestW + 0.5, dh);
        ctx.drawImage(cropCanvas, srcRX, sy, srcRW, sh, g.x0 * SCALE, dy, rightDestW, dh);
      }

      if (thinStrapInfoFit) {
        const strapOffsetSvg = Math.max(g.wNeck + 8.0, g.wShoulders * 0.54);
        const strapWPx = Math.round(Math.max(5.5, Math.min(7.5, g.wShoulders * 0.17)));
        const shoulderRidgeLift = Math.min(10.5, Math.max(8.5, (g.neckHeight || 16.6) * 0.57));
        const yStrapTopPx = Math.round((g.yShoulders - shoulderRidgeLift) * SCALE);
        const maxScanYPx = Math.min(CANVAS_H - 1, Math.round((g.yChest + 22) * SCALE));
        let outDataForStraps = null;
        try {
          outDataForStraps = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H).data;
        } catch {
          outDataForStraps = null;
        }
        const findCupTopPx = (centerX) => {
          if (!outDataForStraps) return Math.round((g.yChest - 4) * SCALE);
          const x0 = Math.max(0, centerX - 1);
          const x1 = Math.min(CANVAS_W - 1, centerX + 1);
          for (let y = Math.max(0, yStrapTopPx); y <= maxScanYPx; y++) {
            const rowOff = y * CANVAS_W;
            for (let x = x0; x <= x1; x++) {
              if (outDataForStraps[(rowOff + x) * 4 + 3] >= 160) return y;
            }
          }
          return Math.round((g.yChest - 4) * SCALE);
        };
        const leftCx = Math.round((g.x0 - strapOffsetSvg) * SCALE);
        const rightCx = Math.round((g.x0 + strapOffsetSvg) * SCALE);
        const yCupPx = Math.max(findCupTopPx(leftCx), findCupTopPx(rightCx));
        const yStrapBotPx = Math.min(CANVAS_H - 1, yCupPx + 6);
        const strapHPx = Math.max(6, yStrapBotPx - yStrapTopPx);

        ctx.save();
        ctx.fillStyle = thinStrapInfoFit.strapHex;
        for (const cx of [leftCx, rightCx]) {
          const sx = Math.round(cx - strapWPx / 2);
          if (typeof ctx.roundRect === 'function') {
            ctx.beginPath();
            ctx.roundRect(sx, yStrapTopPx, strapWPx, strapHPx, [2, 2, 0, 0]);
            ctx.fill();
          } else {
            ctx.fillRect(sx, yStrapTopPx, strapWPx, strapHPx);
          }
        }
        ctx.restore();
      }
      return outCanvas;
    }

    const isExplicitSleeveless =
      (roleKey === 'top' || roleKey === 'outerwear' || roleKey === 'mid_layer') &&
      (String(garment?.garment_anatomy?.sleeve_length || '').toLowerCase() === 'sleeveless' ||
        estimateTargetSleeveArmFrac(garment, null) === 0);

    let upperMaxSpanU = 0;
    for (let s = Math.floor(SLICES * 0.10); s <= Math.floor(SLICES * 0.44); s++) {
      const sp = smoothU1[s] - smoothU0[s];
      if (sp > upperMaxSpanU) upperMaxSpanU = sp;
    }

    const lowerSpans = [];
    for (let s = Math.floor(SLICES * 0.52); s <= Math.floor(SLICES * 0.86); s++) {
      const sp = smoothU1[s] - smoothU0[s];
      if (sp > 0.18) lowerSpans.push(sp);
    }
    lowerSpans.sort((a, b) => a - b);
    const lowerBodySpanU =
      lowerSpans.length > 0 ? lowerSpans[Math.floor(lowerSpans.length * 0.5)] : 0.68;

    const minRunW = Math.max(2, Math.floor(cropW * 0.035));
    const innerTorsoSpans = [];
    const innerTorsoCenters = [];
    if (!isExplicitSleeveless) {
      const scanY0 = Math.floor(cropH * 0.28);
      const scanY1 = Math.floor(cropH * 0.82);
      const hemL = [];
      const hemR = [];
      for (let s = Math.floor(SLICES * 0.66); s <= Math.floor(SLICES * 0.86); s++) {
        if (smoothU1[s] - smoothU0[s] > 0.18) {
          hemL.push(smoothU0[s]);
          hemR.push(smoothU1[s]);
        }
      }
      hemL.sort((a, b) => a - b);
      hemR.sort((a, b) => a - b);
      const hasHemBounds = hemL.length >= 2 && hemR.length >= 2;
      const hemU0 = hasHemBounds ? hemL[Math.floor(hemL.length * 0.5)] : 0;
      const hemU1 = hasHemBounds ? hemR[Math.floor(hemR.length * 0.5)] : 1;

      for (let y = scanY0; y <= scanY1; y += Math.max(1, Math.floor((scanY1 - scanY0) / 28))) {
        const rowOff = y * cropW;
        const runs = [];
        let inRun = false;
        let r0 = 0;
        for (let x = 0; x < cropW; x++) {
          if (croppedAlpha[rowOff + x] > 55) {
            if (!inRun) {
              inRun = true;
              r0 = x;
            }
          } else if (inRun) {
            if (x - r0 >= minRunW) runs.push({ start: r0, end: x - 1 });
            inRun = false;
          }
        }
        if (inRun && cropW - r0 >= minRunW) runs.push({ start: r0, end: cropW - 1 });
        // Top/Outerwear with visible gap(s) separating one or both sleeves from the main torso
        if (runs.length >= 2) {
          // Guard against interior chest alpha holes (e.g. erased white logo ink) inside the torso:
          // if the outer extent of all runs stays inside the continuous lower hem, skip this row.
          const rowOuterU0 = runs[0].start / Math.max(1, cropW - 1);
          const rowOuterU1 = runs[runs.length - 1].end / Math.max(1, cropW - 1);
          const insideHem =
            hasHemBounds &&
            rowOuterU0 >= hemU0 - 0.04 &&
            rowOuterU1 <= hemU1 + 0.04;
          if (insideHem) continue;

          const dominantRun = runs.reduce((best, cur) =>
            cur.end - cur.start > best.end - best.start ? cur : best
          );
          const domCenter = 0.5 * (dominantRun.start + dominantRun.end) / Math.max(1, cropW - 1);
          const domSpan = (dominantRun.end - dominantRun.start + 1) / Math.max(1, cropW - 1);
          if (domCenter >= 0.25 && domCenter <= 0.78 && domSpan >= 0.25 && domSpan <= 0.85) {
            innerTorsoSpans.push(domSpan);
            innerTorsoCenters.push(domCenter);
          }
        }
      }
    }

    let coreShoulderSpanU = lowerBodySpanU;
    if (isExplicitSleeveless) {
      coreShoulderSpanU = Math.max(0.65, Math.min(0.98, Math.max(lowerBodySpanU, upperMaxSpanU * 0.90)));
    } else if (innerTorsoSpans.length >= 2) {
      innerTorsoSpans.sort((a, b) => a - b);
      coreShoulderSpanU = innerTorsoSpans[Math.floor(innerTorsoSpans.length * 0.5)] * 1.03;
    } else if (upperMaxSpanU > lowerBodySpanU * 1.12) {
      // Short/medium sleeves stick out in upper half; lower half is the pure torso body
      coreShoulderSpanU = lowerBodySpanU * 1.02;
    } else if (upperMaxSpanU > 0.78 && cropW / Math.max(1, cropH) > 0.76) {
      // Long sleeves hanging down beside torso without a transparent gap
      coreShoulderSpanU = upperMaxSpanU * (isHoodieUpper ? 0.56 : 0.68);
    } else {
      // Sleeveless top, tank, vest, or A-line dress
      coreShoulderSpanU = Math.min(upperMaxSpanU || lowerBodySpanU, lowerBodySpanU);
    }
    coreShoulderSpanU = Math.max(0.28, Math.min(0.98, coreShoulderSpanU));

    // Anchor horizontal centerline using dominant torso runs + lower hem when separated wings exist
    // so an asymmetrically extended sleeve or slumped hood never pulls the torso spine off-center.
    const isHoodieTop = !options.hoodStripped && isHoodieGarment(garment);
    const collarStartFrac = isHoodieTop ? 0.22 : 0.04;
    const collarEndFrac = isHoodieTop ? 0.34 : 0.26;
    const collarCenters = [];
    if (innerTorsoCenters.length < 2) {
      for (let s = Math.floor(SLICES * collarStartFrac); s <= Math.floor(SLICES * collarEndFrac); s++) {
        collarCenters.push(0.5 * (smoothU0[s] + smoothU1[s]));
      }
    }
    for (let s = Math.floor(SLICES * 0.78); s <= Math.floor(SLICES * 0.92); s++) {
      collarCenters.push(0.5 * (smoothU0[s] + smoothU1[s]));
    }
    innerTorsoCenters.forEach((c) => collarCenters.push(c));
    collarCenters.sort((a, b) => a - b);
    const topCenterU =
      collarCenters.length > 0 ? collarCenters[Math.floor(collarCenters.length * 0.5)] : 0.5;

    const isBraletteTop =
      roleKey === 'top' &&
      /(?:bralettes?|sports[\s_-]*bras?|bikini[\s_-]*tops?|bra\s*tops?|ברלט|חזיית\s*ספורט)/iu.test(
        `${garment?.name || ''} ${garment?.title || ''} ${garment?.caption || ''} ${garment?.sub_category || ''} ${garment?.item_type || ''} ${garment?.category || ''}`
      );
    const targetShoulderHalfW = isBraletteTop
      ? Math.max(g.wChest + 3.8, g.wShoulders * 0.78) * env.easeMult + 1.0
      : isExplicitSleeveless
        ? Math.max(g.wChest, g.wShoulders * 0.72) * env.easeMult + 1.0
        : (g.wShoulders + 4.0) * env.easeMult + 2.2;
    const maxSvgWidth = isBraletteTop
      ? Math.max(66, g.wShoulders * 1.82)
      : isExplicitSleeveless
        ? Math.max(56, g.wShoulders * 1.75)
        : 168;
    const shoulderFullSvgWidth = Math.max(
      isExplicitSleeveless ? 44 : 52,
      Math.min(maxSvgWidth, (2 * targetShoulderHalfW) / coreShoulderSpanU)
    );

    const midPhotoX = Math.max(1, Math.min(cropW - 1, Math.round(topCenterU * cropW)));
    const sleeveInfo = detectTopTorsoAndSleeves(croppedAlpha, cropW, cropH, topCenterU);
    const targetArmFrac = estimateTargetSleeveArmFrac(garment, sleeveInfo);

    // Precompute isolated torso bounds when sleeves are separated so both length estimation
    // and Pass 2 rendering share the exact same torso core dimensions.
    const hasAnySleeveRetarget = Boolean(
      sleeveInfo.needsSleeveRetarget || sleeveInfo.needsVerticalSleeveRetarget
    );
    let preTorsoMidX = midPhotoX;
    let preLeftBounds = null;
    let preRightBounds = null;
    if (hasAnySleeveRetarget && sleeveInfo.torsoWidth >= 12) {
      const coreMidX = Math.round(0.5 * (sleeveInfo.torsoLeftX + sleeveInfo.torsoRightX));
      const midJitterPx = Math.round(sleeveInfo.torsoWidth * 0.06);
      const centeredMidX = Math.max(coreMidX - midJitterPx, Math.min(coreMidX + midJitterPx, midPhotoX));
      preTorsoMidX = Math.max(
        sleeveInfo.torsoLeftX + 2,
        Math.min(sleeveInfo.torsoRightX - 2, centeredMidX)
      );
      preLeftBounds = computeTorsoHalfBounds(croppedAlpha, cropW, cropH, sleeveInfo.torsoLeftX, preTorsoMidX);
      preRightBounds = computeTorsoHalfBounds(croppedAlpha, cropW, cropH, preTorsoMidX, sleeveInfo.torsoRightX);
    }

    // Image-first 2D upper-garment / dress length anchored to isolated shoulder width.
    const shoulderCorePx =
      hasAnySleeveRetarget && sleeveInfo.torsoWidth >= 12
        ? sleeveInfo.torsoWidth
        : coreShoulderSpanU * cropW;
    const activeBodyH =
      preLeftBounds && preRightBounds
        ? Math.max(8, 0.5 * ((preLeftBounds.botV - preLeftBounds.topV) + (preRightBounds.botV - preRightBounds.topV)) * cropH)
        : (isHoodieUpper ? cropH * 0.79 : cropH);
    const yBotPhoto = computeUpperGarmentPhotoYBot({
      yTop0,
      activeBodyH,
      shoulderCorePx,
      g,
      easeMult: env.easeMult,
    });
    const isLongOuterCoat =
      roleKey === 'dress' ||
      roleKey === 'full_body' ||
      /(?:^|[^\p{L}\p{N}])(?:trench|overcoat|duster|cardigan|achkan|sherwani|long\s+coat|maxi\s+coat|parka|robe|cloak|cape|[הו]?(?:מעיל\s*ארוך|טרנץ|פארקה))(?=$|[^\p{L}\p{N}])/iu.test(
        `${garment?.title || ''} ${garment?.name || ''} ${garment?.sub_category || ''} ${garment?.item_type || ''} ${garment?.category || ''}`
      );
    if (isFloorLengthGown) {
      yBot0 = g.yFeet + 4.5;
    } else if (Number.isFinite(yBotPhoto)) {
      if (isLongOuterCoat) {
        yBot0 = yBotPhoto;
      } else {
        // Prevent narrow slim-fit waist/bomber jackets, hoodies, and bralettes from stretching past their natural hem
        const maxStandardUpperYBot = env.yBot0 + (roleKey === 'outerwear' ? 4.5 : isBraletteTop ? 1.0 : 3.5);
        yBot0 = Math.min(yBotPhoto, maxStandardUpperYBot);
      }
    }

    if (
      hasAnySleeveRetarget &&
      targetArmFrac > 0.15 &&
      (roleKey === 'top' || roleKey === 'mid_layer' || roleKey === 'outerwear')
    ) {
      const isLooseOrOuterwear =
        roleKey === 'outerwear' || roleKey === 'mid_layer' || isHoodieGarment(garment) || isClosedOuterwear(garment);

      // Pass 1: Retarget both sleeves (splayed horizontal wings OR vertical-hanging sleeves)
      // via monotonic affine triangle strips onto the canonical A-pose arms.
      const scalePt = (pt) => ({ x: pt.x * SCALE, y: pt.y * SCALE });
      const drawQuads = (quads) => {
        for (const q of quads) {
          const dT0 = scalePt(q.dTop0);
          const dT1 = scalePt(q.dTop1);
          const dB0 = scalePt(q.dBot0);
          const dB1 = scalePt(q.dBot1);
          drawTexturedTriangle(ctx, cropCanvas, q.sTop0, q.sTop1, q.sBot1, dT0, dT1, dB1);
          drawTexturedTriangle(ctx, cropCanvas, q.sTop0, q.sBot1, q.sBot0, dT0, dB1, dB0);
        }
      };
      if (sleeveInfo.needsSleeveRetarget) {
        drawQuads(buildSleeveRetargetQuads(sleeveInfo.leftWing, -1, g, yTop0, targetArmFrac, isLooseOrOuterwear));
        drawQuads(buildSleeveRetargetQuads(sleeveInfo.rightWing, 1, g, yTop0, targetArmFrac, isLooseOrOuterwear));
      } else if (sleeveInfo.needsVerticalSleeveRetarget) {
        drawQuads(buildVerticalSleeveRetargetQuads(sleeveInfo.verticalLeftSleeve, -1, g, yTop0, targetArmFrac, isLooseOrOuterwear));
        drawQuads(buildVerticalSleeveRetargetQuads(sleeveInfo.verticalRightSleeve, 1, g, yTop0, targetArmFrac, isLooseOrOuterwear));
      }

      // Pass 2: Draw ONLY the clean central torso core onto the canonical torso envelope,
      // lifting any slumped shoulder independently per side and eliminating upper-shoulder cutouts.
      const torsoMidX = preTorsoMidX;
      const leftTorsoSrcW = Math.max(1, torsoMidX - sleeveInfo.torsoLeftX);
      const rightTorsoSrcW = Math.max(1, sleeveInfo.torsoRightX - torsoMidX);
      const leftBounds = preLeftBounds || computeTorsoHalfBounds(
        croppedAlpha,
        cropW,
        cropH,
        sleeveInfo.torsoLeftX,
        torsoMidX
      );
      const rightBounds = preRightBounds || computeTorsoHalfBounds(
        croppedAlpha,
        cropW,
        cropH,
        torsoMidX,
        sleeveInfo.torsoRightX
      );
      const isOuterShell = roleKey === 'outerwear';
      const isMidLayerShell =
        roleKey === 'mid_layer' ||
        (!isOuterShell && (isHoodieGarment(garment) || isClosedOuterwear(garment)));
      // Give mid-layers (hoodies, fleeces, sweaters) and outerwear visibly fuller torso
      // volume so they overhang skirts/bottoms naturally instead of forming a flat box.
      const torsoTargetHalfW = isOuterShell
        ? Math.max(g.wChest + 11.5, g.wHip + 10.5, g.wShoulders * 1.05) * env.easeMult
        : isMidLayerShell
          ? Math.max(g.wChest + 9.5, g.wHip + 8.5, g.wShoulders * 0.98) * env.easeMult
          : Math.max(g.wChest + 6.0, g.wHip + 3.8, g.wShoulders * 0.84) * env.easeMult;
      const shoulderTopHalfW = isOuterShell
        ? Math.min(torsoTargetHalfW, g.wShoulders * 1.04 * env.easeMult)
        : Math.min(torsoTargetHalfW, g.wShoulders * 0.96 * env.easeMult);
      const edgeTrimPx = leftTorsoSrcW > 12 && rightTorsoSrcW > 12 ? 1 : 0;

      for (let s = 0; s < SLICES; s++) {
        const t0 = s / SLICES;
        const t1 = (s + 1) / SLICES;
        const vL0 = leftBounds.topV + t0 * (leftBounds.botV - leftBounds.topV);
        const vL1 = leftBounds.topV + t1 * (leftBounds.botV - leftBounds.topV);
        const vR0 = rightBounds.topV + t0 * (rightBounds.botV - rightBounds.topV);
        const vR1 = rightBounds.topV + t1 * (rightBounds.botV - rightBounds.topV);
        const syL = vL0 * cropH;
        const shL = Math.max(1, (vL1 - vL0) * cropH);
        const syR = vR0 * cropH;
        const shR = Math.max(1, (vR1 - vR0) * cropH);
        const ySvgTop = yTop0 + t0 * (yBot0 - yTop0);
        const ySvgBot = yTop0 + t1 * (yBot0 - yTop0);
        const dy = ySvgTop * SCALE;
        const dh = (ySvgBot - ySvgTop) * SCALE + 0.95;

        // Smoothly taper top torso slices into the shoulder seam so collared jackets blend
        // into their sleeves without a harsh rectangular step.
        const tShBlend = Math.min(1, t0 / 0.22);
        const smoothSh = tShBlend * tShBlend * (3 - 2 * tShBlend);
        const sliceHalfDestPx = (shoulderTopHalfW + (torsoTargetHalfW - shoulderTopHalfW) * smoothSh) * SCALE;

        // Always sample the full torso half-width so narrow upper collar rims and sloped
        // shoulders are never stretched horizontally into a bar across the neck/throat.
        const srcLX = sleeveInfo.torsoLeftX + edgeTrimPx;
        const srcLW = Math.max(1, leftTorsoSrcW - edgeTrimPx);
        const srcRW = Math.max(1, rightTorsoSrcW - edgeTrimPx);

        ctx.drawImage(
          cropCanvas,
          srcLX,
          syL,
          srcLW,
          shL,
          g.x0 * SCALE - sliceHalfDestPx,
          dy,
          sliceHalfDestPx + 0.5,
          dh
        );
        ctx.drawImage(
          cropCanvas,
          torsoMidX,
          syR,
          srcRW,
          shR,
          g.x0 * SCALE,
          dy,
          sliceHalfDestPx,
          dh
        );
      }
    } else {
      // Smooth garment-wide horizontal scaling (never crush individual torso slices)
      // For flat-lay sleeveless vests/tops with strong bottom perspective flare (e.g. hem ~2x shoulder width),
      // fit each row's opaque span to a snug anatomical torso envelope so the hem never flares past the arms.
      const upperSpansArr = [];
      for (let s = Math.floor(SLICES * 0.08); s <= Math.floor(SLICES * 0.30); s++) {
        const sp = smoothU1[s] - smoothU0[s];
        if (sp > 0.15) upperSpansArr.push(sp);
      }
      upperSpansArr.sort((a, b) => a - b);
      const upperSpanU = upperSpansArr.length > 0 ? upperSpansArr[Math.floor(upperSpansArr.length * 0.5)] : lowerBodySpanU;
      const isFlaredSleeveless =
        isExplicitSleeveless && roleKey !== 'dress' && lowerBodySpanU > upperSpanU * 1.18;

      if (isFlaredSleeveless) {
        const isOuterVest = roleKey === 'outerwear';
        const isPuffyVest =
          isOuterVest &&
          /(?:puff|padd|quilt|down|parka|מרופד|מרופדת|מبطن|مبطنة|مبثن|دافئة|دافئ|пухов|утеплен|стеган|doudoune|wattiert|acolchad|imbottit|acolchoad|羽绒|棉|中綿|패딩)/iu.test(
            `${garment?.name || ''} ${garment?.title || ''} ${garment?.sub_category || ''} ${garment?.item_type || ''} ${garment?.description || ''}`
          );
        const baseTorsoHalf = Math.max(g.wChest + 6.5, g.wHip + 4.5, g.wShoulders * 0.84) * env.easeMult;
        const shHalf = isOuterVest
          ? Math.max(g.wShoulders * 0.96, baseTorsoHalf) + (isPuffyVest ? 2.5 : 1.0)
          : roleKey === 'mid_layer'
            ? baseTorsoHalf + 0.5
            : g.wChest * env.easeMult + 1.0;
        const hemHalf = isOuterVest
          ? baseTorsoHalf + (isPuffyVest ? 4.5 : 2.5)
          : roleKey === 'mid_layer'
            ? baseTorsoHalf + 1.5
            : Math.max(g.wChest, g.wHip) * env.easeMult + 2.0;

        // Find the dominant shoulder-to-chest span (avoiding narrow stand-collar rows at the very top).
        const shSpans = [];
        for (let s = Math.floor(SLICES * 0.16); s <= Math.floor(SLICES * 0.36); s++) {
          const sp = smoothU1[s] - smoothU0[s];
          if (sp > 0.20) shSpans.push(sp);
        }
        shSpans.sort((a, b) => a - b);
        const shoulderRefU = shSpans.length > 0 ? shSpans[Math.floor(shSpans.length * 0.5)] : Math.max(0.35, upperSpanU);

        for (let s = 0; s < SLICES; s++) {
          const t0 = s / SLICES;
          const t1 = (s + 1) / SLICES;
          const tMid = 0.5 * (t0 + t1);
          const v0 = mapSvgFractionToPhotoV(t0);
          const v1 = mapSvgFractionToPhotoV(t1);
          const sy = v0 * cropH;
          const sh = Math.max(1, (v1 - v0) * cropH);
          const ySvgTop = yTop0 + t0 * (yBot0 - yTop0);
          const ySvgBot = yTop0 + t1 * (yBot0 - yTop0);
          const dy = ySvgTop * SCALE;
          const dh = (ySvgBot - ySvgTop) * SCALE + 0.95;

          const rowSpanU = Math.max(0.08, smoothU1[s] - smoothU0[s]);
          const uL = Math.max(0, Math.min(topCenterU - 0.04, smoothU0[s]));
          const uR = Math.min(1, Math.max(topCenterU + 0.04, smoothU1[s]));
          const srcMid = Math.max(uL * cropW + 1, Math.min(uR * cropW - 1, midPhotoX));
          const sxL = uL * cropW;
          const swL = Math.max(1, srcMid - sxL);
          const swR = Math.max(1, uR * cropW - srcMid);
          let targetHalf = shHalf + (hemHalf - shHalf) * Math.pow(Math.max(0, tMid), 0.85);
          // Preserve narrow stand-collar width above the shoulders instead of stretching it to full chest width.
          if (tMid < 0.24 && rowSpanU < shoulderRefU * 0.85) {
            const collarRatio = Math.max(0.34, rowSpanU / Math.max(0.20, shoulderRefU));
            targetHalf = Math.min(targetHalf, shHalf * collarRatio);
          }
          const dstHalfPx = targetHalf * SCALE;

          ctx.drawImage(cropCanvas, sxL, sy, swL, sh, g.x0 * SCALE - dstHalfPx, dy, dstHalfPx + 0.5, dh);
          ctx.drawImage(cropCanvas, srcMid, sy, swR, sh, g.x0 * SCALE, dy, dstHalfPx, dh);
        }
      } else if (isBraletteTop && !env.isStrapless) {
        // Flat-lay shoulder-depth foreshortening + anatomical shoulder-slope conformance:
        // When a flat-lay bralette is worn on a 3D body, the top ~7.5% of the flat strap
        // wraps front-to-back over the shoulder thickness (foreshortening front drop & raising
        // the V-crossover and cups to match 3D Try-On), and the strap top slopes gently downward
        // from the inner trapezius ridge toward the outer deltoid so straps hug the shoulder curve.
        const leftDestW = topCenterU * shoulderFullSvgWidth * SCALE;
        const rightDestW = (1 - topCenterU) * shoulderFullSvgWidth * SCALE;
        const vShoulderDepth = 0.075;
        const syDepth = Math.round(vShoulderDepth * cropH);
        const shDepth = Math.max(1, cropH - syDepth);
        const innerDxSvg = Math.max(14.5, g.wNeck + 7.2);
        const outerDxSvg = Math.max(innerDxSvg + 8.0, g.wShoulders * 0.76);
        const slopeDropSvg = 2.9;
        const N_HALF_COLS = 14;

        const drawSlopedSide = (sideSign, srcX0, srcW, dstStartPx, dstSideW) => {
          for (let c = 0; c < N_HALF_COLS; c++) {
            const f0 = c / N_HALF_COLS;
            const f1 = (c + 1) / N_HALF_COLS;
            const sx = srcX0 + f0 * srcW;
            const sw = Math.max(0.5, (f1 - f0) * srcW);
            const dxPx = dstStartPx + f0 * dstSideW;
            const dwPx = (f1 - f0) * dstSideW + 0.55;
            const colCenterSvgX = (dxPx + dwPx * 0.5) / SCALE;
            const distFromCenterSvg = Math.abs(colCenterSvgX - g.x0);
            const slopeT = Math.max(0, Math.min(1, (distFromCenterSvg - innerDxSvg) / Math.max(1, outerDxSvg - innerDxSvg)));
            const smoothSlope = slopeT * slopeT * (3 - 2 * slopeT);
            const yColTopSvg = yTop0 + slopeDropSvg * smoothSlope;
            const dyPx = yColTopSvg * SCALE;
            const dhPx = Math.max(2, (yBot0 - yColTopSvg) * SCALE);
            ctx.drawImage(cropCanvas, sx, syDepth, sw, shDepth, dxPx, dyPx, dwPx, dhPx);
          }
          void sideSign;
        };

        drawSlopedSide(-1, 0, midPhotoX, g.x0 * SCALE - leftDestW, leftDestW);
        drawSlopedSide(1, midPhotoX, cropW - midPhotoX, g.x0 * SCALE, rightDestW);
      } else {
        const leftDestW = topCenterU * shoulderFullSvgWidth * SCALE;
        const rightDestW = (1 - topCenterU) * shoulderFullSvgWidth * SCALE;
        for (let s = 0; s < SLICES; s++) {
          const t0 = s / SLICES;
          const t1 = (s + 1) / SLICES;
          const v0 = mapSvgFractionToPhotoV(t0);
          const v1 = mapSvgFractionToPhotoV(t1);
          const sy = v0 * cropH;
          const sh = Math.max(1, (v1 - v0) * cropH);
          const ySvgTop = yTop0 + t0 * (yBot0 - yTop0);
          const ySvgBot = yTop0 + t1 * (yBot0 - yTop0);
          const dy = ySvgTop * SCALE;
          const dh = (ySvgBot - ySvgTop) * SCALE + 0.95;

          ctx.drawImage(
            cropCanvas,
            0,
            sy,
            midPhotoX,
            sh,
            g.x0 * SCALE - leftDestW,
            dy,
            leftDestW + 0.5,
            dh
          );
          ctx.drawImage(
            cropCanvas,
            midPhotoX,
            sy,
            cropW - midPhotoX,
            sh,
            g.x0 * SCALE,
            dy,
            rightDestW,
            dh
          );
        }
      }
    }
    if (options.hoodStripped) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      const neckRx = Math.max(7.2, g.wNeck * 0.90) * SCALE;
      const neckRy = 2.6 * SCALE;
      ctx.ellipse(g.x0 * SCALE, (yTop0 - 0.8) * SCALE, neckRx, neckRy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    return outCanvas;
  }

  // =========================================================================
  // 3. BOTTOMS (PANTS / JEANS / TROUSERS / SHORTS / SKIRTS):
  //    Fit the avatar's waist (`yTop0`), pelvis (`g.yHip`), and leg contour
  //    with the crotch barrier at `yCrotchTarget >= g.yCrotch`.
  // =========================================================================
  const tHipSvg = Math.max(
    0.04,
    Math.min(0.45, (g.yHip - yTop0) / Math.max(1, yBot0 - yTop0))
  );
  const sHip = Math.max(1, Math.min(SLICES - 2, Math.round(tHipSvg * (SLICES - 1))));

  let waistSpanSum = 0;
  let waistSpanCnt = 0;
  const waistEndSlice = Math.min(3, sHip);
  for (let s = 0; s <= waistEndSlice; s++) {
    waistSpanSum += Math.max(0.22, smoothU1[s] - smoothU0[s]);
    waistSpanCnt++;
  }
  const waistPhotoSpanU = waistSpanSum / Math.max(1, waistSpanCnt);

  let pelvisSpanSum = 0;
  let pelvisSpanCnt = 0;
  for (let s = Math.max(0, sHip - 2); s <= Math.min(SLICES - 1, sHip + 2); s++) {
    pelvisSpanSum += Math.max(0.22, smoothU1[s] - smoothU0[s]);
    pelvisSpanCnt++;
  }
  const pelvisPhotoSpanU = pelvisSpanSum / Math.max(1, pelvisSpanCnt);

  const waistTargetHalfW = halfWidthAtY(yTop0);
  const pelvisTargetHalfW = bottomMetrics?.isSkirt
    ? Math.max(g.wHip + 6.5, canonicalLowerBodyMinHalfW(g.yHip))
    : g.wHip + 2.3;

  const maxBottomSliceW = bottomMetrics?.isSkirt ? 192 : 156;
  const waistFullSvgWidth = Math.max(
    40,
    Math.min(maxBottomSliceW, (2 * waistTargetHalfW) / Math.max(0.22, waistPhotoSpanU))
  );
  const pelvisFullSvgWidth = Math.max(
    44,
    Math.min(maxBottomSliceW, (2 * pelvisTargetHalfW) / Math.max(0.22, pelvisPhotoSpanU))
  );

  const pelvisCenters = [];
  for (let s = 0; s <= Math.min(SLICES - 1, sHip + 2); s++) {
    pelvisCenters.push(0.5 * (smoothU0[s] + smoothU1[s]));
  }
  const medianPelvisCenterU = medianNumber(pelvisCenters, 0.5);

  // Pre-scan separated trouser legs below the crotch so tilted/uneven-hem pants level
  // both cuffs cleanly onto the ankles and a single longer leg NEVER falls through to
  // the full-waist single-slice warp (which produces a rectangular "fin" behind one foot).
  let separatedLegsInfo = null;
  if (isPantsOrShorts) {
    const legScanY0 = Math.max(0, Math.min(cropH - 2, Math.floor((vCrotchPhoto ?? 0.28) * cropH)));
    const minLegRunW = Math.max(4, Math.floor(cropW * 0.06));
    const minGapPx = Math.max(4, Math.floor(cropW * 0.03));
    const scanRowRuns = (y) => {
      const rowOff = y * cropW;
      const runs = [];
      let inRun = false;
      let r0 = 0;
      for (let x = 0; x < cropW; x++) {
        if (croppedAlpha[rowOff + x] > 55) {
          if (!inRun) {
            inRun = true;
            r0 = x;
          }
        } else if (inRun) {
          if (x - r0 >= minLegRunW) runs.push({ start: r0, end: x - 1 });
          inRun = false;
        }
      }
      if (inRun && cropW - r0 >= minLegRunW) {
        runs.push({ start: r0, end: cropW - 1 });
      }
      return runs;
    };

    let sepRows = 0;
    const splitCenters = [];
    let lastLeftBotY = legScanY0;
    let lastRightBotY = legScanY0;
    let lastLeftRun = null;
    let lastRightRun = null;

    for (let y = legScanY0; y < cropH; y++) {
      const runs = scanRowRuns(y);
      if (runs.length >= 2) {
        const lRun = runs[0];
        const rRun = runs[runs.length - 1];
        if (rRun.start - lRun.end >= minGapPx) {
          sepRows++;
          splitCenters.push(0.5 * (lRun.end + rRun.start));
          lastLeftBotY = y;
          lastRightBotY = y;
          lastLeftRun = lRun;
          lastRightRun = rRun;
          continue;
        }
      }
      // After at least 4 separated rows, track whichever leg continues past the shorter hem
      if (sepRows >= 4 && runs.length === 1) {
        const splitX = medianNumber(splitCenters, cropW * 0.5);
        const r = runs[0];
        const rCenter = 0.5 * (r.start + r.end);
        const rSpan = r.end - r.start + 1;
        const maxSingleLegSpan = lastLeftRun && lastRightRun
          ? Math.max(lastLeftRun.end - lastLeftRun.start + 1, lastRightRun.end - lastRightRun.start + 1) * 1.45
          : cropW * 0.55;
        if (rSpan <= maxSingleLegSpan) {
          if (rCenter < splitX) {
            lastLeftBotY = y;
            lastLeftRun = r;
          } else {
            lastRightBotY = y;
            lastRightRun = r;
          }
        }
      }
    }

    const totalLegRows = Math.max(1, cropH - legScanY0);
    if (sepRows >= Math.max(4, Math.floor(totalLegRows * 0.25)) && lastLeftRun && lastRightRun) {
      const splitX = medianNumber(splitCenters, cropW * 0.5);
      // Helper: sample the horizontal opaque span of one side (left: [0, splitX], right: [splitX, cropW-1])
      const sampleSideRun = (yRow, side, fallback) => {
        const yClamped = Math.max(legScanY0, Math.min(cropH - 1, yRow));
        const rowOff = yClamped * cropW;
        const x0 = side === 'left' ? 0 : Math.max(0, Math.floor(splitX));
        const x1 = side === 'left' ? Math.min(cropW - 1, Math.ceil(splitX)) : cropW - 1;
        let mn = -1;
        let mx = -1;
        for (let x = x0; x <= x1; x++) {
          if (croppedAlpha[rowOff + x] > 55) {
            if (mn === -1) mn = x;
            mx = x;
          }
        }
        if (mn !== -1 && mx - mn + 1 >= minLegRunW) {
          return { start: mn, end: mx };
        }
        return fallback;
      };
      const leftSpanY = Math.max(1, lastLeftBotY - legScanY0);
      const rightSpanY = Math.max(1, lastRightBotY - legScanY0);
      separatedLegsInfo = {
        legScanY0,
        splitX,
        leftBotY: lastLeftBotY,
        rightBotY: lastRightBotY,
        leftSpanY,
        rightSpanY,
        fallbackLeft: lastLeftRun,
        fallbackRight: lastRightRun,
        sampleSideRun,
      };
    }
  }

  const skirtHemRefSpans = [];
  if (bottomMetrics?.isSkirt) {
    for (let s = Math.max(0, SLICES - 10); s <= Math.max(0, SLICES - 5); s++) {
      const sp = smoothU1[s] - smoothU0[s];
      if (sp > 0.20) skirtHemRefSpans.push(sp);
    }
  }
  const refSkirtHemSpanU = medianNumber(skirtHemRefSpans, 0);

  for (let s = 0; s < SLICES; s++) {
    const t0 = s / SLICES;
    const t1 = (s + 1) / SLICES;
    const tMid = 0.5 * (t0 + t1);

    const v0 = mapSvgFractionToPhotoV(t0);
    const v1 = mapSvgFractionToPhotoV(t1);
    const sy = v0 * cropH;
    const sh = Math.max(1, (v1 - v0) * cropH);

    const ySvgTop = yTop0 + t0 * (yBot0 - yTop0);
    const ySvgBot = yTop0 + t1 * (yBot0 - yTop0);
    const ySvgMid = yTop0 + tMid * (yBot0 - yTop0);

    const dy = ySvgTop * SCALE;
    const dh = (ySvgBot - ySvgTop) * SCALE + 0.95;

    // For separated trouser legs below the crotch, warp each leg independently onto the
    // avatar's left/right anatomical leg envelopes so splayed A-frame or tilted flat-lay
    // pants never leave bare center skin OR a single-leg rectangular fin at the ankle.
    if (isPantsOrShorts && ySvgMid > yCrotchTarget) {
      const uLegFromCrotch = Math.max(0, Math.min(1, (ySvgMid - yCrotchTarget) / Math.max(1, yBot0 - yCrotchTarget)));
      let outerLegHalfW = halfWidthAtY(ySvgMid);
      if (bottomPhotoProps && bottomPhotoProps.hemFlareScale > 1.02) {
        const uHem = Math.max(0, Math.min(1, (ySvgMid - g.yHip) / Math.max(1, yBot0 - g.yHip)));
        const flareFactor = 1.0 + (bottomPhotoProps.hemFlareScale - 1.0) * Math.pow(uHem, 0.85);
        outerLegHalfW = Math.max(g.wHip * 0.55, outerLegHalfW * flareFactor);
      }
      const kneeAnkleInner =
        ySvgMid <= g.yKnees
          ? (g.wInnerKnee ?? (g.isMale ? 13.2 : 14.5)) *
            Math.min(1, Math.max(0, (ySvgMid - yCrotchTarget) / Math.max(1, g.yKnees - yCrotchTarget)))
          : (g.wInnerKnee ?? (g.isMale ? 13.2 : 14.5)) +
            ((g.wInnerAnkle ?? (g.isMale ? 16.8 : 21.5)) - (g.wInnerKnee ?? (g.isMale ? 13.2 : 14.5))) *
              Math.min(1, Math.max(0, (ySvgMid - g.yKnees) / Math.max(1, g.yAnkles - g.yKnees)));
      const innerLegHalfW = Math.max(0, Math.min(outerLegHalfW - 8, kneeAnkleInner - 2.0 * uLegFromCrotch));
      const dstLeftX = (g.x0 - outerLegHalfW) * SCALE;
      const dstLeftW = Math.max(4, (outerLegHalfW - innerLegHalfW) * SCALE);
      const dstRightX = (g.x0 + innerLegHalfW) * SCALE;
      const dstRightW = Math.max(4, (outerLegHalfW - innerLegHalfW) * SCALE);

      if (separatedLegsInfo) {
        const uL0 = Math.max(0, Math.min(1, (ySvgTop - yCrotchTarget) / Math.max(1, yBot0 - yCrotchTarget)));
        const uL1 = Math.max(uL0, Math.min(1, (ySvgBot - yCrotchTarget) / Math.max(1, yBot0 - yCrotchTarget)));
        const syL0 = Math.max(0, Math.min(cropH - 1, separatedLegsInfo.legScanY0 + uL0 * separatedLegsInfo.leftSpanY));
        const syL1 = Math.max(syL0 + 1, Math.min(cropH, separatedLegsInfo.legScanY0 + uL1 * separatedLegsInfo.leftSpanY));
        const syR0 = Math.max(0, Math.min(cropH - 1, separatedLegsInfo.legScanY0 + uL0 * separatedLegsInfo.rightSpanY));
        const syR1 = Math.max(syR0 + 1, Math.min(cropH, separatedLegsInfo.legScanY0 + uL1 * separatedLegsInfo.rightSpanY));
        const leftRun = separatedLegsInfo.sampleSideRun(Math.floor(0.5 * (syL0 + syL1)), 'left', separatedLegsInfo.fallbackLeft);
        const rightRun = separatedLegsInfo.sampleSideRun(Math.floor(0.5 * (syR0 + syR1)), 'right', separatedLegsInfo.fallbackRight);
        separatedLegsInfo.fallbackLeft = leftRun;
        separatedLegsInfo.fallbackRight = rightRun;
        const leftW = Math.max(1, leftRun.end - leftRun.start + 1);
        const rightW = Math.max(1, rightRun.end - rightRun.start + 1);
        ctx.drawImage(cropCanvas, leftRun.start, syL0, leftW, Math.max(1, syL1 - syL0), dstLeftX, dy, dstLeftW, dh);
        ctx.drawImage(cropCanvas, rightRun.start, syR0, rightW, Math.max(1, syR1 - syR0), dstRightX, dy, dstRightW, dh);
        continue;
      }

      const sy0Leg = Math.max(0, Math.min(cropH - 1, Math.floor(sy)));
      const sy1Leg = Math.max(sy0Leg + 1, Math.min(cropH, Math.ceil(sy + sh)));
      const yMidLeg = Math.min(cropH - 1, Math.floor(0.5 * (sy0Leg + sy1Leg)));
      const rowOffLeg = yMidLeg * cropW;
      const minLegRunW = Math.max(4, Math.floor(cropW * 0.06));
      const legRuns = [];
      let inLegRun = false;
      let lr0 = 0;
      for (let x = 0; x < cropW; x++) {
        if (croppedAlpha[rowOffLeg + x] > 55) {
          if (!inLegRun) {
            inLegRun = true;
            lr0 = x;
          }
        } else if (inLegRun) {
          if (x - lr0 >= minLegRunW) legRuns.push({ start: lr0, end: x - 1 });
          inLegRun = false;
        }
      }
      if (inLegRun && cropW - lr0 >= minLegRunW) {
        legRuns.push({ start: lr0, end: cropW - 1 });
      }
      if (legRuns.length >= 2) {
        const leftRun = legRuns[0];
        const rightRun = legRuns[legRuns.length - 1];
        const gapPx = rightRun.start - leftRun.end;
        if (gapPx >= Math.max(4, Math.floor(cropW * 0.03))) {
          const leftW = Math.max(1, leftRun.end - leftRun.start + 1);
          const rightW = Math.max(1, rightRun.end - rightRun.start + 1);
          ctx.drawImage(cropCanvas, leftRun.start, sy, leftW, sh, dstLeftX, dy, dstLeftW, dh);
          ctx.drawImage(cropCanvas, rightRun.start, sy, rightW, sh, dstRightX, dy, dstRightW, dh);
          continue;
        }
      }
    }

    let sliceSpanU = Math.max(0.22, smoothU1[s] - smoothU0[s]);
    // On rounded skirt hems, prevent the last 5 tapering slices from dividing by a tiny
    // tip span and flaring outward into horizontal corner spikes.
    if (bottomMetrics?.isSkirt && s >= SLICES - 5 && refSkirtHemSpanU > 0.22) {
      sliceSpanU = Math.max(sliceSpanU, refSkirtHemSpanU * 0.90);
    }
    const sliceCenterU = 0.5 * (smoothU0[s] + smoothU1[s]);
    let targetHalfW = halfWidthAtY(ySvgMid);
    // Scale lower-leg/hem flare proportionally from the cutout's measured hemPx / waistPx ratio.
    // For skirts, never shrink narrower than the canonical hip/thigh/calf coverage floor.
    if (bottomPhotoProps && ySvgMid > g.yHip) {
      const uHem = Math.max(0, Math.min(1, (ySvgMid - g.yHip) / Math.max(1, yBot0 - g.yHip)));
      const flareFactor = 1.0 + (bottomPhotoProps.hemFlareScale - 1.0) * Math.pow(uHem, 0.85);
      const minHalfW = bottomMetrics?.isSkirt ? canonicalLowerBodyMinHalfW(ySvgMid) : g.wHip * 0.55;
      targetHalfW = Math.max(minHalfW, targetHalfW * flareFactor);
    }
    const maxSliceWidth = bottomMetrics?.isSkirt
      ? 192
      : (bottomPhotoProps && bottomPhotoProps.hemFlareScale > 1.15 ? 176 : 156);
    const envelopeFullSvgWidth = Math.max(
      40,
      Math.min(maxSliceWidth, (2 * targetHalfW) / sliceSpanU)
    );

    let fullSliceSvgWidth = envelopeFullSvgWidth;
    if (ySvgMid <= g.yHip && g.yHip > yTop0 + 0.5 && !bottomMetrics?.isSkirt) {
      const uPelvis = Math.max(0, Math.min(1, (ySvgMid - yTop0) / (g.yHip - yTop0)));
      const sCurve = uPelvis * uPelvis * (3 - 2 * uPelvis);
      fullSliceSvgWidth = waistFullSvgWidth + (pelvisFullSvgWidth - waistFullSvgWidth) * sCurve;
    } else if (isPantsOrShorts) {
      // Blend smoothly from pelvis width at g.yHip to anatomical leg envelope width below crotch
      const uLeg = Math.max(0, Math.min(1, (ySvgMid - g.yHip) / Math.max(1, yBot0 - g.yHip)));
      const blend = Math.min(1, uLeg * 1.6);
      fullSliceSvgWidth = pelvisFullSvgWidth * (1 - blend) + envelopeFullSvgWidth * blend;
    }

    const effectiveCenterU = isPantsOrShorts
      ? Math.max(0.38, Math.min(0.62, 0.65 * sliceCenterU + 0.35 * medianPelvisCenterU))
      : sliceCenterU;
    const svgLeftX = g.x0 - effectiveCenterU * fullSliceSvgWidth;
    const dx = svgLeftX * SCALE;
    const dw = fullSliceSvgWidth * SCALE;

    ctx.drawImage(cropCanvas, 0, sy, cropW, sh, dx, dy, dw, dh);
  }

  return outCanvas;
}

/**
 * Tier 2: Direct JS port of `scripts/fit_onboarding_garments_to_avatar.py`
 * Cubic-Bezier garment silhouette + real fabric texture & 3D cylindrical shading.
 */
export function renderProceduralBezierFittedGarment(garment, roleKey, sex = 'female', sourceImg = null) {
  const g = getDefaultAvatarFitterGeometry(sex);
  const outCanvas = document.createElement('canvas');
  outCanvas.width = CANVAS_W;
  outCanvas.height = CANVAS_H;
  const ctx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const text = `${garment.name || ''} ${garment.title || ''} ${garment.sub_category || ''} ${garment.item_type || ''} ${garment.category || ''} ${garment.pattern || ''}`.toLowerCase();
  const baseHex = resolveGarmentHexColor(garment);
  const baseRgb = hexToRgb(baseHex);
  const darkRgb = adjustRgb(baseRgb, 0.72);
  const seamRgb = adjustRgb(baseRgb, 0.55);
  const trimRgb = adjustRgb(baseRgb, 1.22);

  const fillPolygonList = (polyList, fillRgb, strokeRgb = seamRgb, lineWidth = 2) => {
    const list = Array.isArray(polyList[0]?.[0]) ? polyList : [polyList];
    list.forEach((pts) => {
      if (!pts || pts.length < 3) return;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] * SCALE, pts[0][1] * SCALE);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0] * SCALE, pts[i][1] * SCALE);
      }
      ctx.closePath();
      ctx.fillStyle = rgbCss(fillRgb);
      ctx.fill();
      if (strokeRgb) {
        ctx.strokeStyle = rgbCss(strokeRgb);
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }
    });
  };

  const strokeLine = (pts, strokeRgb, lineWidth = 2) => {
    if (!pts || pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0] * SCALE, pts[0][1] * SCALE);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0] * SCALE, pts[i][1] * SCALE);
    }
    ctx.strokeStyle = rgbCss(strokeRgb);
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  };

  const buildTorsoAndSleevesPolys = ({
    hemY,
    easeSh = 2.0,
    easeCh = 2.2,
    easeWa = 2.5,
    easeHip = 3.0,
    easeHem = 3.5,
    sleeveEndY = null,
    cuffWidth = 9.5,
    neckDepth = 3.5,
  }) => {
    const x0 = g.x0;
    const yChin = g.yChin;
    const ySh = g.yShoulders;
    const yCh = g.yChest;
    const yWa = g.yWaist;
    const yHip = g.yHip;
    const wSh = g.wShoulders + easeSh + (sleeveEndY !== null ? 4.2 : 0.0);
    const wCh = g.wChest + easeCh;
    let wWa = g.wWaist + easeWa;
    if (easeHem >= 10.0) wWa = Math.max(wWa, wCh * 0.95);
    const wHip = g.wHip + easeHip;

    const neckHeight = ySh - yChin;
    const collarTopY = yChin - 0.6;
    const wCollarAnchor = Math.max(6.0, g.wNeck - 0.5);
    const neckDipY = Math.min(ySh + neckDepth * 0.45, yChin + 0.8 + neckDepth * 0.35);

    const pNeckC = [x0, neckDipY];
    const pNeckR = [x0 + wCollarAnchor, collarTopY];
    const pShR = [x0 + wSh, ySh - 0.5];
    const pChR = [x0 + wCh, yCh];
    const pWaR = [x0 + wWa, yWa];

    const torsoR = [pNeckC];
    torsoR.push(
      ...evalCubicBezier(
        pNeckC,
        [x0 + wCollarAnchor * 0.55, neckDipY],
        [x0 + wCollarAnchor * 0.90, collarTopY + 0.6],
        pNeckR,
        16
      )
    );
    torsoR.push(
      ...evalCubicBezier(
        pNeckR,
        [x0 + wCollarAnchor + (wSh - wCollarAnchor) * 0.48, yChin + neckHeight * 0.30],
        [x0 + wSh * 0.82, ySh - 2.5],
        pShR,
        16
      )
    );
    torsoR.push(
      ...evalCubicBezier(
        pShR,
        [x0 + wSh + 1.0, ySh + 9.0],
        [x0 + wCh + 1.2, yCh - 5.0],
        pChR,
        16
      )
    );
    torsoR.push(
      ...evalCubicBezier(
        pChR,
        [x0 + wCh - (g.isMale ? 1.0 : 2.5), yCh + (yWa - yCh) * 0.5],
        [x0 + wWa + (g.isMale ? 1.5 : -1.5), yWa - 7.0],
        pWaR,
        16
      )
    );

    let wHem = wHip + easeHem;
    if (hemY <= yHip + 6.0) {
      wHem = wHip + easeHem * 0.5;
      torsoR.push(
        ...evalCubicBezier(
          pWaR,
          [x0 + wWa + 2.0, yWa + (hemY - yWa) * 0.5],
          [x0 + wHem, hemY - 4.0],
          [x0 + wHem, hemY],
          16
        )
      );
    } else {
      const legOuterAtHem = hemY > g.yKnees + 20 ? g.wOuterAnkle : g.wOuterKnee;
      wHem = Math.max(wHip + easeHem, legOuterAtHem + easeHem);
      const pHipR = [x0 + wHip, yHip];
      torsoR.push(
        ...evalCubicBezier(
          pWaR,
          [x0 + wWa + (g.isMale ? 1.0 : 3.5), yWa + (yHip - yWa) * 0.5],
          [x0 + wHip + 1.5, yHip - 7.0],
          pHipR,
          16
        )
      );
      torsoR.push(
        ...evalCubicBezier(
          pHipR,
          [x0 + wHip + easeHem * 0.35, yHip + (hemY - yHip) * 0.45],
          [x0 + wHem, hemY - 8.0],
          [x0 + wHem, hemY],
          18
        )
      );
    }

    const hemCurve = evalCubicBezier(
      [x0 + wHem, hemY],
      [x0 + wHem * 0.35, hemY + 2.5],
      [x0 - wHem * 0.35, hemY + 2.5],
      [x0 - wHem, hemY],
      16
    );
    const torsoL = torsoR
      .toReversed()
      .map(([px, py]) => [2.0 * x0 - px, py]);
    const polys = [[...torsoR, ...hemCurve, ...torsoL]];

    if (sleeveEndY !== null && sleeveEndY > ySh + 6.0) {
      const yEl = g.yElbow;
      const yWr = g.yWrist;
      const armSpan = Math.max(1.0, yWr - ySh);
      const elFrac = Math.max(0.25, Math.min(0.75, (yEl - ySh) / armSpan));
      const frac = Math.min(1.08, Math.max(0.15, (sleeveEndY - ySh) / armSpan));

      const armpitOff = Math.min(wCh, wWa) - 3.5;
      const armpitY = Math.min(hemY - 4.0, yCh + 16.0);

      const outElOff = g.wElbowOut + easeSh + (easeHem >= 10.0 ? 2.2 : 1.2);
      const inElOff = g.wElbowIn - (easeHem >= 10.0 ? 3.5 : 2.6);
      const outWrOff = g.wWristOut + easeSh * 0.85 + (easeHem >= 10.0 ? 3.2 : 1.4);
      const inWrOff = Math.min(outWrOff - cuffWidth, g.wWristIn - (easeHem >= 10.0 ? 3.6 : 2.2));

      let outEndOff;
      let inEndOff;
      let ctrlOut1Off;
      let ctrlOut2Off;
      let ctrlIn1Off;
      let ctrlIn2Off;

      if (frac <= elFrac) {
        const tU = frac / elFrac;
        outEndOff = wSh + (outElOff - wSh) * tU;
        inEndOff = Math.min(outEndOff - cuffWidth, armpitOff + (inElOff - armpitOff) * tU);
        ctrlOut1Off = wSh + 3.2;
        ctrlOut2Off = outEndOff + 0.5;
        ctrlIn1Off = inEndOff - 1.5;
        ctrlIn2Off = armpitOff;
      } else {
        const tF = (frac - elFrac) / Math.max(0.05, 1.0 - elFrac);
        outEndOff = outElOff + (outWrOff - outElOff) * tF;
        inEndOff = inElOff + (inWrOff - inElOff) * tF;
        ctrlOut1Off = outElOff + 0.8;
        ctrlOut2Off = outEndOff + 1.0;
        ctrlIn1Off = inElOff - 2.2;
        ctrlIn2Off = armpitOff - 1.0;
      }

      for (const sign of [1, -1]) {
        const outerShX = x0 + sign * wSh;
        const outerEndX = x0 + sign * outEndOff;
        const innerEndX = x0 + sign * inEndOff;
        const innerArmpitX = x0 + sign * armpitOff;
        const sleevePoly = [
          [x0 + sign * (wSh - Math.min(14.0, cuffWidth * 0.95)), ySh],
          [outerShX, ySh - 0.5],
          ...evalCubicBezier(
            [outerShX, ySh - 0.5],
            [x0 + sign * ctrlOut1Off, ySh + (sleeveEndY - ySh) * 0.38],
            [x0 + sign * ctrlOut2Off, sleeveEndY - 6.0],
            [outerEndX, sleeveEndY],
            16
          ),
          ...evalCubicBezier(
            [outerEndX, sleeveEndY],
            [(outerEndX + innerEndX) * 0.5, sleeveEndY + 1.8],
            [(outerEndX + innerEndX) * 0.5, sleeveEndY + 1.8],
            [innerEndX, sleeveEndY + 1.5],
            8
          ),
          ...evalCubicBezier(
            [innerEndX, sleeveEndY + 1.5],
            [x0 + sign * ctrlIn1Off, armpitY + (sleeveEndY - armpitY) * 0.45],
            [x0 + sign * ctrlIn2Off, armpitY + 4.0],
            [innerArmpitX, armpitY],
            14
          ),
        ];
        polys.push(sleevePoly);
      }
    }
    return polys;
  };

  const buildTrousersPoly = (isLoose = false) => {
    const bm = getBottomRiseAndCrotchMetrics(garment, g);
    const x0 = g.x0;
    const yTop = bm.yTop0;
    const yHip = g.yHip;
    const yCr = bm.yCrotchTarget;
    const yKn = g.yKnees;
    const yAn = g.yAnkles + 3.0;

    const wTop = bm.avatarPelvisHalfWidthAtY(yTop) + 1.2;
    const isChino = /(?:^|[^\p{L}\p{N}])(?:chino|slim|tapered)(?=$|[^\p{L}\p{N}])/iu.test(text);
    const wHip = g.wHip + (isLoose ? 3.6 : isChino ? 2.0 : 2.4);
    const wOutKn = isLoose ? 46.8 : isChino ? 44.6 : 45.2;
    const wOutAn = isLoose ? 47.2 : isChino ? (g.isMale ? 43.2 : 43.8) : 44.8;
    const wInKn = isLoose ? (g.isMale ? 11.5 : 12.5) : isChino ? (g.isMale ? 14.0 : 15.2) : (g.isMale ? 13.2 : 14.5);
    const wInAn = isLoose ? (g.isMale ? 14.5 : 18.5) : isChino ? (g.isMale ? 18.2 : 23.2) : (g.isMale ? 16.8 : 21.5);

    const ptsR = [[x0, yTop], [x0 + wTop, yTop]];
    if (yTop < yHip - 1.0) {
      ptsR.push(
        ...evalCubicBezier(
          [x0 + wTop, yTop],
          [x0 + wTop + (wHip - wTop) * 0.55, yTop + (yHip - yTop) * 0.48],
          [x0 + wHip + 0.6, yHip - 4.0],
          [x0 + wHip, yHip],
          14
        )
      );
    } else {
      ptsR.push([x0 + wHip, yHip]);
    }
    ptsR.push(
      ...evalCubicBezier(
        [x0 + wHip, yHip],
        [x0 + wHip + (wOutKn - wHip) * 0.38, yHip + (yKn - yHip) * 0.36],
        [x0 + wOutKn - (wOutKn - wHip) * 0.15, yKn - (yKn - yHip) * 0.28],
        [x0 + wOutKn, yKn],
        16
      ),
      ...evalCubicBezier(
        [x0 + wOutKn, yKn],
        [x0 + wOutKn + (wOutAn - wOutKn) * 0.32, yKn + (yAn - yKn) * 0.34],
        [x0 + wOutKn + (wOutAn - wOutKn) * 0.68, yAn - (yAn - yKn) * 0.32],
        [x0 + wOutAn, yAn],
        16
      ),
      [x0 + wInAn, yAn],
      ...evalCubicBezier(
        [x0 + wInAn, yAn],
        [x0 + wInKn + (wInAn - wInKn) * 0.60, yAn - (yAn - yKn) * 0.34],
        [x0 + wInKn + (wInAn - wInKn) * 0.18, yKn + (yAn - yKn) * 0.34],
        [x0 + wInKn, yKn],
        16
      ),
      ...evalCubicBezier(
        [x0 + wInKn, yKn],
        [x0 + wInKn * 0.52, yKn - (yKn - yCr) * 0.42],
        [x0 + 0.6, yCr + (yKn - yCr) * 0.22],
        [x0, yCr],
        16
      )
    );
    const ptsL = ptsR
      .toReversed()
      .map(([px, py]) => [2.0 * x0 - px, py]);
    return [...ptsR, ...ptsL];
  };

  const buildSkirtPoly = (hemY, flare = 12.0) => {
    const x0 = g.x0;
    const yWa = g.yWaist;
    const yHip = g.yHip;
    const wWa = g.wWaist + 1.0;
    const wHip = g.wHip + 1.8;
    const legOuterAtHem = hemY > g.yKnees + 25.0 ? g.wOuterAnkle : Math.max(g.wOuterKnee, 44.2);
    const wHem = Math.max(wHip + flare, legOuterAtHem + Math.max(3.5, flare * 0.45));

    const ptsR = [[x0, yWa], [x0 + wWa, yWa]];
    ptsR.push(
      ...evalCubicBezier(
        [x0 + wWa, yWa],
        [x0 + wWa + 3.5, yWa + (yHip - yWa) * 0.45],
        [x0 + wHip + 1.5, yHip - 6.0],
        [x0 + wHip, yHip],
        14
      ),
      ...evalCubicBezier(
        [x0 + wHip, yHip],
        [x0 + wHip + flare * 0.45, yHip + (hemY - yHip) * 0.45],
        [x0 + wHem, hemY - 8.0],
        [x0 + wHem, hemY],
        16
      )
    );
    const hemCurve = evalCubicBezier(
      [x0 + wHem, hemY],
      [x0 + wHem * 0.35, hemY + 3.2],
      [x0 - wHem * 0.35, hemY + 3.2],
      [x0 - wHem, hemY],
      14
    );
    const ptsL = ptsR
      .toReversed()
      .map(([px, py]) => [2.0 * x0 - px, py]);
    return [...ptsR, ...hemCurve, ...ptsL];
  };

  if (roleKey === 'dress' || roleKey === 'full_body') {
    const isMaxi = /(?:(?:^|[^\p{L}\p{N}])(?:maxi|gown|abaya|kaftan|caftan|jalabiya|galabiya|thobe|saree|jumpsuit|suit|[הו]?(?:מקסי|ארוכה|עבאיה|כפתן|גלבייה|אוברול)|макси|длинная|ماكسي|طويلة)(?=$|[^\p{L}\p{N}])|长款|长裙|マキシ|ロング|맥시|롱)/iu.test(text);
    const hemY = isMaxi ? g.yAnkles + 3.0 : g.yKnees + 6.0;
    const polys = buildTorsoAndSleevesPolys({
      hemY,
      easeSh: 2.2,
      easeCh: 2.8,
      easeWa: isMaxi ? 6.0 : 2.0,
      easeHip: 4.0,
      easeHem: isMaxi ? 14.0 : 3.5,
      sleeveEndY: isMaxi ? g.yWrist : g.yShoulders + 16.0,
      cuffWidth: isMaxi ? 12.0 : 9.0,
      neckDepth: 3.5,
    });
    fillPolygonList(polys, baseRgb, seamRgb, 2);
  } else if (roleKey === 'bottom') {
    const isSkirt = /(?:(?:^|[^\p{L}\p{N}])(?:skirt|skirts|[הו]?(?:חצאית|חצאיות)|تنورة|falda|jupe|rock|gonna|saia|rok|юбка)(?=$|[^\p{L}\p{N}])|半身裙|短裙|长裙|スカート|스커트|치마)/iu.test(text);
    if (isSkirt) {
      const isMaxiSkirt = /(?:(?:^|[^\p{L}\p{N}])(?:maxi|long|[הו]?(?:מקסי|ארוכה)|ماكسي|طويلة|макси|длинная)(?=$|[^\p{L}\p{N}])|长裙|マキシ|ロング|맥시|롱)/iu.test(text);
      const isPencilSkirt = /(?:(?:^|[^\p{L}\p{N}])(?:pencil|sheath|column|straight|narrow|[הו]?(?:עיפרון|עפרון|ישרה|צמודה))(?=$|[^\p{L}\p{N}])|铅笔裙|タイト|펜슬)/iu.test(text);
      const hemY = isMaxiSkirt ? g.yAnkles + 1.0 : g.yKnees + 22.0;
      const poly = buildSkirtPoly(hemY, isPencilSkirt ? 2.0 : 12.0);
      fillPolygonList([poly], baseRgb, seamRgb, 2);
    } else {
      const isLoose = /(?:^|[^\p{L}\p{N}])(?:wide|loose|palazzo|relaxed|baggy|[הו]?(?:רחבים|רפוי))(?=$|[^\p{L}\p{N}])/iu.test(text);
      const poly = buildTrousersPoly(isLoose);
      fillPolygonList([poly], baseRgb, seamRgb, 2);
    }
  } else if (roleKey === 'outerwear' || roleKey === 'mid_layer') {
    const isLong = /(?:^|[^\p{L}\p{N}])(?:trench|overcoat|duster|cardigan|achkan|long\s+coat|[הו]?(?:טרנץ|מעיל\s*ארוך|קרדיגן))(?=$|[^\p{L}\p{N}])/iu.test(text);
    const hemY = isLong ? g.yKnees + 14.0 : g.yHip + 9.0;
    const polys = buildTorsoAndSleevesPolys({
      hemY,
      easeSh: 3.6,
      easeCh: 3.8,
      easeWa: 3.8,
      easeHip: 4.5,
      easeHem: isLong ? 7.5 : 4.2,
      sleeveEndY: g.yWrist + 1.0,
      cuffWidth: 11.0,
      neckDepth: 12.0,
    });
    fillPolygonList(polys, baseRgb, seamRgb, 2);
    const wCollar = Math.max(6.0, g.wNeck - 0.5);
    fillPolygonList(
      [
        [[g.x0 - wCollar - 0.5, g.yChin - 0.4], [g.x0 - wCollar - 9.5, g.yShoulders + 10.0], [g.x0, g.yShoulders + 13.5]],
        [[g.x0 + wCollar + 0.5, g.yChin - 0.4], [g.x0 + wCollar + 9.5, g.yShoulders + 10.0], [g.x0, g.yShoulders + 13.5]],
      ],
      darkRgb,
      seamRgb,
      2
    );
    strokeLine([[g.x0, g.yShoulders + 13.5], [g.x0, hemY]], seamRgb, 2);
  } else if (roleKey === 'garter') {
    const isThighGarterOnly =
      /(?:thigh\s*garter|bridal\s*garter|wedding\s*garter|leg\s*garter|בירית\s*ירך)/iu.test(text) &&
      !/(?:belt|suspender|חגורת)/iu.test(text);
    if (isThighGarterOnly) {
      const yG = g.yCrotch + 16.0;
      const bandPoly = [
        [g.x0 + 2.0, yG - 4.0],
        [g.x0 + g.wHip * 0.92, yG - 4.0],
        [g.x0 + g.wHip * 0.90, yG + 4.0],
        [g.x0 + 2.0, yG + 4.0],
      ];
      fillPolygonList([bandPoly], baseRgb, seamRgb, 2);
    } else {
      const yBandT = g.yWaist + 6.0;
      const yBandB = g.yWaist + 18.0;
      const wBand = g.wWaist + 4.0;
      const waistBand = [
        [g.x0 - wBand, yBandT],
        [g.x0 + wBand, yBandT],
        [g.x0 + wBand + 4.0, yBandB],
        [g.x0 - wBand - 4.0, yBandB],
      ];
      fillPolygonList([waistBand], baseRgb, seamRgb, 2);
      const yStrapB = g.yCrotch + 28.0;
      for (const frac of [-0.72, -0.26, 0.26, 0.72]) {
        const sx = g.x0 + frac * wBand;
        strokeLine([[sx, yBandB], [sx * 0.98 + g.x0 * 0.02, yStrapB]], baseRgb, 4);
      }
    }
  } else if (roleKey === 'socks') {
    const isTights = /(?:tights|pantyhose|fishnet|גרביונ)/iu.test(text);
    const isStockings = /(?:stockings?|thigh[\s-]*high|stay[\s-]*ups?|hold[\s-]*ups?|גרבי\s*ירך)/iu.test(text);
    const isLegWarmers = /(?:leg\s*warmers?|חותלות)/iu.test(text);
    const yTopLeg = isTights ? g.yWaist + 2.0 : isStockings ? g.yCrotch + 16.0 : isLegWarmers ? g.yKnees + 4.0 : g.yAnkles - 18.0;
    const yBotLeg = isLegWarmers ? g.yAnkles + 4.0 : g.yFeet + 1.0;
    for (const sign of [-1, 1]) {
      const legIn = Math.max(2.0, g.wInnerAnkle - 2.0);
      const legOut = isStockings || isTights ? g.wOuterKnee + 2.0 : g.wOuterAnkle + 2.0;
      const tube = [
        [g.x0 + sign * legIn, yTopLeg],
        [g.x0 + sign * legOut, yTopLeg],
        [g.x0 + sign * (g.wOuterAnkle + 1.5), yBotLeg],
        [g.x0 + sign * Math.max(2.0, g.wInnerAnkle - 1.5), yBotLeg],
      ];
      fillPolygonList([tube], baseRgb, seamRgb, 2);
    }
  } else if (roleKey === 'shoes') {
    const isBoot = /(?:^|[^\p{L}\p{N}])(?:boot|chelsea|[הו]?(?:מגפיים|מגפי))(?=$|[^\p{L}\p{N}])/iu.test(text);
    const topShoeY = g.yAnkles - (isBoot ? 4.0 : 0.0);
    const yFt = g.yFeet;
    for (const sign of [-1, 1]) {
      const inAnX = g.x0 + sign * (g.wInnerAnkle - 2.0);
      const inFtX = g.x0 + sign * ((g.wFootHeel || g.wInnerAnkle) - 2.2);
      const outAnX = g.x0 + sign * (g.wOuterAnkle + 2.0);
      const outToeX = g.x0 + sign * (g.wFootTip + 2.5);
      const shoeCurve = [
        [inAnX, topShoeY],
        [outAnX, topShoeY],
        ...evalCubicBezier(
          [outAnX, topShoeY],
          [outAnX + sign * 1.5, g.yAnkles + 6.0],
          [outToeX + sign * 1.2, yFt - 3.0],
          [outToeX, yFt + 1.5],
          10
        ),
        ...evalCubicBezier(
          [outToeX, yFt + 1.5],
          [(inFtX + outToeX) * 0.5, yFt + 2.8],
          [(inFtX + outToeX) * 0.5, yFt + 2.8],
          [inFtX, yFt + 1.5],
          10
        ),
      ];
      fillPolygonList([shoeCurve], baseRgb, seamRgb, 2);
    }
  } else {
    // 'top'
    const isShortSleeve = /(?:^|[^\p{L}\p{N}])(?:t-shirt|tee|polo|short\s*sleeve|tank(?:\s*tops?)?|singlet|camisole|cami|halter|muscle\s*tee|[הו]?(?:חולצת\s*טי|גופייה|גופיה|גופיית|גופיות)|ללא\s*שרוולים|sin\s*mangas|sans\s*manches|ärmellos|بدون\s*أكمام)(?=$|[^\p{L}\p{N}])/iu.test(text);
    const isLongline = /(?:^|[^\p{L}\p{N}])(?:tunic|kurta|longline|[הו]?(?:טוניקה|קורטה))(?=$|[^\p{L}\p{N}])/iu.test(text);
    const hemY = isLongline ? g.yCrotch + 26.0 : g.yHip + 3.0;
    const polys = buildTorsoAndSleevesPolys({
      hemY,
      easeSh: 2.0,
      easeCh: 2.4,
      easeWa: isLongline ? 4.5 : 2.2,
      easeHip: 2.4,
      easeHem: isLongline ? 5.0 : 2.4,
      sleeveEndY: isShortSleeve ? g.yElbow - 4.0 : g.yWrist,
      cuffWidth: 9.5,
      neckDepth: 3.0,
    });
    fillPolygonList(polys, baseRgb, seamRgb, 2);
    const wCollar = Math.max(6.0, g.wNeck - 0.5);
    strokeLine(
      [
        [g.x0 - wCollar - 0.4, g.yChin - 0.3],
        [g.x0, g.yChin + 3.2],
        [g.x0 + wCollar + 0.4, g.yChin - 0.3],
      ],
      trimRgb,
      4
    );
  }

  // Blend central fabric patch from `sourceImg` + cylindrical 3D shading where alpha > 0
  try {
    const imgData = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
    const data = imgData.data;

    let patchData = null;
    if (sourceImg && (sourceImg.naturalWidth || sourceImg.width) > 32) {
      try {
        const sw = sourceImg.naturalWidth || sourceImg.width;
        const sh = sourceImg.naturalHeight || sourceImg.height;
        const pCanvas = document.createElement('canvas');
        pCanvas.width = CANVAS_W;
        pCanvas.height = CANVAS_H;
        const pCtx = pCanvas.getContext('2d', { willReadFrequently: true });
        pCtx.drawImage(
          sourceImg,
          Math.floor(sw * 0.28),
          Math.floor(sh * 0.32),
          Math.max(1, Math.floor(sw * 0.44)),
          Math.max(1, Math.floor(sh * 0.40)),
          0,
          0,
          CANVAS_W,
          CANVAS_H
        );
        patchData = pCtx.getImageData(0, 0, CANVAS_W, CANVAS_H).data;
      } catch {
        patchData = null;
      }
    }

    for (let y = 0; y < CANVAS_H; y++) {
      const rowOff = y * CANVAS_W;
      for (let x = 0; x < CANVAS_W; x++) {
        const idx = (rowOff + x) * 4;
        const a = data[idx + 3];
        if (a <= 10) continue;
        const normX = (x - CANVAS_W * 0.5) / (CANVAS_W * 0.24);
        const shade =
          1.0 +
          0.11 * Math.exp(-Math.pow((normX + 0.28) / 0.42, 2)) -
          0.16 * Math.min(1.2, Math.pow(Math.abs(normX), 1.65));

        let r = data[idx] * shade;
        let gr = data[idx + 1] * shade;
        let b = data[idx + 2] * shade;

        if (patchData) {
          r = r * 0.82 + patchData[idx] * 0.18;
          gr = gr * 0.82 + patchData[idx + 1] * 0.18;
          b = b * 0.82 + patchData[idx + 2] * 0.18;
        }

        data[idx] = Math.max(0, Math.min(255, Math.round(r)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(gr)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Ignore getImageData errors in restricted environments
  }

  return outCanvas;
}

/**
 * Crops a `400 x 900` Default Avatar canvas to its opaque bounding box and computes
 * `{ croppedCanvas, default_viewbox, point_cloud }` identical in format to
 * `scripts/fit_onboarding_garments_to_avatar.py`.
 */
function finalizeDefaultCanvasFit(fullCanvas400x900, sex = 'female', roleKey = 'top') {
  if (!fullCanvas400x900) return null;
  const ctx = fullCanvas400x900.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  let imgData;
  try {
    imgData = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
  } catch {
    return null;
  }
  const data = imgData.data;
  let minX = CANVAS_W;
  let minY = CANVAS_H;
  let maxX = 0;
  let maxY = 0;
  let hasOpaque = false;

  for (let y = 0; y < CANVAS_H; y++) {
    const rowOff = y * CANVAS_W;
    for (let x = 0; x < CANVAS_W; x++) {
      if (data[(rowOff + x) * 4 + 3] > 12) {
        hasOpaque = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!hasOpaque) return null;

  const pad = 4;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(CANVAS_W - 1, maxX + pad);
  maxY = Math.min(CANVAS_H - 1, maxY + pad);

  const cw = Math.max(1, maxX - minX + 1);
  const ch = Math.max(1, maxY - minY + 1);

  const croppedCanvas = document.createElement('canvas');
  croppedCanvas.width = cw;
  croppedCanvas.height = ch;
  const cropCtx = croppedCanvas.getContext('2d', { willReadFrequently: true });
  cropCtx.drawImage(fullCanvas400x900, minX, minY, cw, ch, 0, 0, cw, ch);

  const croppedData = cropCtx.getImageData(0, 0, cw, ch).data;
  const alphaCrop = new Uint8ClampedArray(cw * ch);
  for (let i = 0; i < cw * ch; i++) {
    alphaCrop[i] = croppedData[i * 4 + 3];
  }

  const defaultViewbox = {
    x: Number((minX / SCALE).toFixed(2)),
    y: Number((minY / SCALE).toFixed(2)),
    width: Number((cw / SCALE).toFixed(2)),
    height: Number((ch / SCALE).toFixed(2)),
  };

  const pointCloud = buildPointCloudMeshFromAlpha(alphaCrop, cw, ch, defaultViewbox, sex, roleKey);

  let dataUrl = null;
  try {
    const candidate = croppedCanvas.toDataURL('image/png');
    if (typeof candidate === 'string' && candidate.startsWith('data:image/') && candidate.length > 100) {
      dataUrl = candidate;
    }
  } catch {
    dataUrl = null;
  }

  return {
    croppedCanvas,
    dataUrl,
    default_viewbox: defaultViewbox,
    point_cloud: pointCloud,
  };
}

/**
 * Main entry point: Given any closet garment and loaded `HTMLImageElement` (optional),
 * fits the garment to the Default Avatar using the Hybrid Two-Tier Engine:
 *   - Tier 1: Real-Photo Alpha-Contour Warping onto Default Avatar anatomy
 *   - Tier 2: Cubic-Bezier Silhouette + Real Fabric Texture Reconstruction
 *
 * Returns `{ imageSource, avatarFit }` ready for `FittedGarmentLayer` & `PointCloudMeshOverlay`.
 */
export function fitClosetGarmentToDefaultAvatar(garment, loadedImg, roleKey = 'top', sex = 'female') {
  if (!garment || typeof document === 'undefined') return null;

  // Accessories (headwear, glasses, earrings, scarf, belt, watch, gloves, bag) use landmark overlays
  if (!['top', 'mid_layer', 'bottom', 'dress', 'full_body', 'outerwear', 'shoes', 'garter', 'socks'].includes(roleKey)) {
    return null;
  }

  const hasLoadedImg = Boolean(loadedImg && (loadedImg.naturalWidth || loadedImg.width) > 16);
  const loadedImgSrc = hasLoadedImg ? String(loadedImg.currentSrc || loadedImg.src || '') : '';
  const cacheKey = `v28::${sex}::${roleKey}::img:${hasLoadedImg ? 1 : 0}::${loadedImgSrc}::${garment.id || ''}::${garment.url || ''}::${garment.category || ''}::${garment.sub_category || ''}::${garment.color || ''}`;
  if (fittedClosetGarmentCache.has(cacheKey)) {
    return fittedClosetGarmentCache.get(cacheKey);
  }

  let fitMode = 'bezier_reconstructed';
  let fullCanvas400x900 = null;
  let backPanelCropCanvas = null;
  let backFullCanvas400x900 = null;

  if (hasLoadedImg) {
    try {
      const w = loadedImg.naturalWidth || loadedImg.width;
      const h = loadedImg.naturalHeight || loadedImg.height;
      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = w;
      srcCanvas.height = h;
      const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
      if (srcCtx) {
        srcCtx.drawImage(loadedImg, 0, 0);
        const srcData = srcCtx.getImageData(0, 0, w, h).data;

        let minX = w;
        let minY = h;
        let maxX = 0;
        let maxY = 0;
        let hasOpaque = false;
        for (let y = 0; y < h; y++) {
          const rowOff = y * w;
          for (let x = 0; x < w; x++) {
            const pIdx = (rowOff + x) * 4;
            const a = srcData[pIdx + 3];
            if (a > 35) {
              hasOpaque = true;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        if (hasOpaque) {
          const cropW = Math.max(1, maxX - minX + 1);
          const cropH = Math.max(1, maxY - minY + 1);
          const cropCanvas = document.createElement('canvas');
          cropCanvas.width = cropW;
          cropCanvas.height = cropH;
          const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
          cropCtx.drawImage(srcCanvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

          const cropImageData = cropCtx.getImageData(0, 0, cropW, cropH);
          const cropData = cropImageData.data;
          const croppedAlpha = new Uint8ClampedArray(cropW * cropH);
          let modifiedFringe = false;
          for (let i = 0; i < cropW * cropH; i++) {
            const p = i * 4;
            let a = cropData[p + 3];
            // Strip faint translucent white/gray matting fringe (e.g. between trouser legs)
            if (a > 0 && a < 95 && cropData[p] > 215 && cropData[p + 1] > 215 && cropData[p + 2] > 215) {
              a = 0;
              cropData[p + 3] = 0;
              modifiedFringe = true;
            }
            croppedAlpha[i] = a;
          }
          if (['top', 'mid_layer', 'outerwear', 'dress', 'full_body', 'bottom'].includes(roleKey)) {
            stripOpaqueBrightStudioHalos(cropData, cropW, cropH);
            for (let i = 0; i < cropW * cropH; i++) {
              if (cropData[i * 4 + 3] !== croppedAlpha[i]) {
                croppedAlpha[i] = cropData[i * 4 + 3];
                modifiedFringe = true;
              }
            }
          }
          if (modifiedFringe) {
            cropCtx.putImageData(cropImageData, 0, 0);
          }

          let activeCropCanvas = cropCanvas;
          let activeCroppedAlpha = croppedAlpha;
          let activeCropW = cropW;
          let activeCropH = cropH;
          let hoodStripped = false;
          if ((roleKey === 'top' || roleKey === 'mid_layer' || roleKey === 'outerwear') && isHoodieGarment(garment)) {
            const stripped = stripProtrudingHoodFromCrop(cropCanvas, croppedAlpha, cropW, cropH);
            activeCropCanvas = stripped.cropCanvas;
            activeCroppedAlpha = stripped.croppedAlpha;
            activeCropW = stripped.cropW;
            activeCropH = stripped.cropH;
            hoodStripped = stripped.hoodStripped;
          }

          // Hide visible garment interior (back lining, hanger loop, inner brand label,
          // rear waistband arc) in the 2D avatar view so the avatar's neck/underlayer shows
          // through the real garment opening. Skip 'shoes' so dark boot tongues, laces, and
          // front shafts stay 100% solid and opaque (never exposing skin through boot tongues).
          let maskedCropRgba = null;
          if (['top', 'mid_layer', 'outerwear', 'dress', 'full_body', 'bottom'].includes(roleKey)) {
            try {
              const maskCanvas = document.createElement('canvas');
              maskCanvas.width = activeCropW;
              maskCanvas.height = activeCropH;
              const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
              if (maskCtx) {
                maskCtx.drawImage(activeCropCanvas, 0, 0);
                const maskImg = maskCtx.getImageData(0, 0, activeCropW, activeCropH);
                const slotForOpening = roleKey === 'full_body' ? 'dress' : roleKey === 'mid_layer' ? 'outerwear' : roleKey;
                const garmentText2d = `${garment.title || ''} ${garment.name || ''} ${garment.caption || ''} ${garment.sub_category || ''} ${garment.item_type || ''} ${garment.category || ''} ${garment.neckline || ''}`;
                let shoeBoxes = null;
                if (slotForOpening === 'shoes') {
                  const sa = analyzeFootwearCutout(activeCroppedAlpha, activeCropW, activeCropH);
                  shoeBoxes = sa?.isPaired ? [sa.leftBox, sa.rightBox] : [{ x: 0, y: 0, w: activeCropW, h: activeCropH }];
                }
                const isHoodedTop = (roleKey === 'top' || roleKey === 'mid_layer' || roleKey === 'outerwear') && isHoodieGarment(garment);
                const collarStyle2d = garment?.garment_anatomy?.closure_style === 'open_front'
                  ? 'open_front'
                  : (garment?.neckline || garment?.garment_anatomy?.neckline || (isHoodedTop && hoodStripped ? 'crew' : undefined));
                const opening = detectGarmentInteriorOpening(maskImg.data, activeCropW, activeCropH, {
                  rawSlot: slotForOpening,
                  garmentText: garmentText2d,
                  collarStyle: collarStyle2d,
                  shoeBoxes,
                  allowGeometricFallback: !hoodStripped && slotForOpening !== 'shoes' && slotForOpening !== 'bottom',
                });
                if (opening?.isFullHeightOpenFront) {
                  backPanelCropCanvas = buildOpenFrontBackPanelCanvas(maskCanvas, opening);
                }
                if (opening?.hasInteriorOpening && applyInteriorOpeningAlphaMask(maskCanvas, opening, 1.5)) {
                  const updatedData = maskCtx.getImageData(0, 0, activeCropW, activeCropH).data;
                  const updatedAlpha = new Uint8ClampedArray(activeCropW * activeCropH);
                  for (let pi = 0; pi < updatedAlpha.length; pi++) {
                    updatedAlpha[pi] = updatedData[pi * 4 + 3];
                  }
                  activeCropCanvas = maskCanvas;
                  activeCroppedAlpha = updatedAlpha;
                  maskedCropRgba = updatedData;
                }
              }
            } catch {
              // Keep unmasked cutout if canvas readback fails
            }
          }

          const quality = assessPhotoContourQuality(activeCroppedAlpha, activeCropW, activeCropH, roleKey);
          if (quality.canWarpPhoto) {
            fullCanvas400x900 = warpRealGarmentPhotoToDefaultCanvas(
              activeCropCanvas,
              activeCroppedAlpha,
              activeCropW,
              activeCropH,
              garment,
              roleKey,
              sex,
              {
                hoodStripped,
                cropRgba: maskedCropRgba || (activeCropCanvas === cropCanvas ? cropData : null),
              }
            );
            if (fullCanvas400x900 && backPanelCropCanvas) {
              backFullCanvas400x900 = warpRealGarmentPhotoToDefaultCanvas(
                backPanelCropCanvas,
                activeCroppedAlpha,
                activeCropW,
                activeCropH,
                garment,
                roleKey,
                sex,
                {
                  hoodStripped,
                  cropRgba: maskedCropRgba || (activeCropCanvas === cropCanvas ? cropData : null),
                }
              );
            }
            if (fullCanvas400x900) {
              fitMode = 'photo_contour';
            }
          }
        }
      }
    } catch {
      // Canvas tainted by CORS or unsupported in test runner -> fall back to Tier 2 Bezier Reconstruction
      fullCanvas400x900 = null;
    }
  }

  if (!fullCanvas400x900) {
    fullCanvas400x900 = renderProceduralBezierFittedGarment(garment, roleKey, sex, loadedImg);
    fitMode = 'bezier_reconstructed';
  }

  const finalized = finalizeDefaultCanvasFit(fullCanvas400x900, sex, roleKey);
  const backFinalized = backFullCanvas400x900
    ? finalizeDefaultCanvasFit(backFullCanvas400x900, sex, roleKey)
    : null;
  if (!finalized) {
    // Fallback metadata when running in headless test environments without 2D canvas pixel readback
    const env = getGarmentAnatomicalEnvelope(garment, roleKey, sex);
    const fallbackHalfW = env.halfWidthAtY(0.5 * (env.yTop0 + env.yBot0));
    const fallbackVb = {
      x: Number((100 - fallbackHalfW).toFixed(2)),
      y: Number(env.yTop0.toFixed(2)),
      width: Number((fallbackHalfW * 2).toFixed(2)),
      height: Number(Math.max(10, env.yBot0 - env.yTop0).toFixed(2)),
    };
    const fallbackRes = {
      imageSource: loadedImg || null,
      avatarFit: {
        fitted_to_default_avatar: true,
        default_sex: sex,
        fit_mode: fitMode,
        default_viewbox: fallbackVb,
        point_cloud: buildPointCloudMeshFromAlpha(null, 0, 0, fallbackVb, sex, roleKey),
      },
    };
    storeFittedClosetCache(cacheKey, fallbackRes);
    return fallbackRes;
  }

  const result = {
    imageSource: finalized.croppedCanvas,
    dataUrl: finalized.dataUrl || null,
    backImageSource: backFinalized?.croppedCanvas || null,
    backDataUrl: backFinalized?.dataUrl || null,
    avatarFit: {
      fitted_to_default_avatar: true,
      default_sex: sex,
      fit_mode: fitMode,
      default_viewbox: finalized.default_viewbox,
      point_cloud: finalized.point_cloud,
    },
  };

  storeFittedClosetCache(cacheKey, result);
  return result;
}

const bodyPhotoAnatomyCache = new Map();

/**
 * Extracts a full `0 0 200 450` anatomical landmark table (`yHeadTop`, `yChin`,
 * `yShoulders`, `yChest`, `yWaist`, `yHip`, `yCrotch`, `yKnees`, `yAnkles`, `yFeet`,
 * `wNeck`, `wShoulders`, `wChest`, `wWaist`, `wHip`, `wOuterKnee`, `wOuterAnkle`,
 * `wFootTip`, and per-Y spine centerline `centerXAtY(y)`) directly from a user's
 * real full-body photo (`HTMLImageElement`, `HTMLCanvasElement`, or `{ data, width, height }`
 * RGBA buffer), calibrated with `baseAnatomy` (user's measurements/sliders).
 */
export function extractBodyPhotoAnatomy(
  imgOrImageData,
  baseAnatomy = null,
  sex = 'female'
) {
  const fallback = baseAnatomy || getDefaultAvatarAnatomy(sex);
  if (!imgOrImageData) return fallback;

  const cacheSrcKey =
    typeof imgOrImageData.src === 'string' && imgOrImageData.src
      ? `${imgOrImageData.src}::${sex}::${Math.round(fallback.yShoulders || 85)}_${Math.round(fallback.wShoulders || 36)}_${Math.round(fallback.wWaist || 24)}_${Math.round(fallback.wHip || 36)}`
      : null;

  if (cacheSrcKey && bodyPhotoAnatomyCache.has(cacheSrcKey)) {
    return bodyPhotoAnatomyCache.get(cacheSrcKey);
  }

  const W = 200;
  const H = 450;
  let rgba = null;
  let drawX0 = 0;
  let drawY0 = 0;
  let drawW = W;
  let drawH = H;

  try {
    if (
      imgOrImageData.data &&
      Number.isFinite(imgOrImageData.width) &&
      Number.isFinite(imgOrImageData.height)
    ) {
      const srcW = Math.max(1, imgOrImageData.width);
      const srcH = Math.max(1, imgOrImageData.height);
      const srcData = imgOrImageData.data;
      const scale = Math.min(W / srcW, H / srcH);
      drawW = srcW * scale;
      drawH = srcH * scale;
      drawX0 = (W - drawW) * 0.5;
      drawY0 = (H - drawH) * 0.5;

      rgba = new Uint8ClampedArray(W * H * 4);
      for (let y = 0; y < H; y++) {
        const sy = Math.floor((y - drawY0) / scale);
        if (sy < 0 || sy >= srcH) continue;
        for (let x = 0; x < W; x++) {
          const sx = Math.floor((x - drawX0) / scale);
          if (sx < 0 || sx >= srcW) continue;
          const sIdx = (sy * srcW + sx) * 4;
          const dIdx = (y * W + x) * 4;
          rgba[dIdx] = srcData[sIdx];
          rgba[dIdx + 1] = srcData[sIdx + 1];
          rgba[dIdx + 2] = srcData[sIdx + 2];
          rgba[dIdx + 3] = srcData[sIdx + 3];
        }
      }
    } else if (typeof document !== 'undefined') {
      const srcW = imgOrImageData.naturalWidth || imgOrImageData.width || 0;
      const srcH = imgOrImageData.naturalHeight || imgOrImageData.height || 0;
      if (srcW < 16 || srcH < 16) return fallback;

      const scale = Math.min(W / srcW, H / srcH);
      drawW = srcW * scale;
      drawH = srcH * scale;
      drawX0 = (W - drawW) * 0.5;
      drawY0 = (H - drawH) * 0.5;

      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return fallback;
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(imgOrImageData, drawX0, drawY0, drawW, drawH);
      rgba = ctx.getImageData(0, 0, W, H).data;
    }
  } catch {
    return fallback;
  }

  if (!rgba) return fallback;

  const ix0 = Math.max(0, Math.floor(drawX0));
  const ix1 = Math.min(W - 1, Math.ceil(drawX0 + drawW) - 1);
  const iy0 = Math.max(0, Math.floor(drawY0));
  const iy1 = Math.min(H - 1, Math.ceil(drawY0 + drawH) - 1);
  if (ix1 - ix0 < 20 || iy1 - iy0 < 60) return fallback;

  // Determine whether the photo within [ix0..ix1, iy0..iy1] has an alpha cutout or solid background
  let borderCount = 0;
  let borderTransparent = 0;
  const bgSamples = [];

  for (let x = ix0; x <= ix1; x += 2) {
    const topIdx = (iy0 * W + x) * 4;
    const botIdx = (iy1 * W + x) * 4;
    borderCount += 2;
    if (rgba[topIdx + 3] <= 35) borderTransparent++;
    else bgSamples.push([rgba[topIdx], rgba[topIdx + 1], rgba[topIdx + 2]]);
    if (rgba[botIdx + 3] <= 35) borderTransparent++;
  }
  for (let y = iy0; y <= iy1; y += 3) {
    const leftIdx = (y * W + ix0) * 4;
    const rightIdx = (y * W + ix1) * 4;
    borderCount += 2;
    if (rgba[leftIdx + 3] <= 35) borderTransparent++;
    else bgSamples.push([rgba[leftIdx], rgba[leftIdx + 1], rgba[leftIdx + 2]]);
    if (rgba[rightIdx + 3] <= 35) borderTransparent++;
    else bgSamples.push([rgba[rightIdx], rgba[rightIdx + 1], rgba[rightIdx + 2]]);
  }

  const useAlphaMask = borderCount > 0 && borderTransparent / borderCount >= 0.12;
  let bgR = 245;
  let bgG = 245;
  let bgB = 245;
  if (!useAlphaMask && bgSamples.length > 0) {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    for (let i = 0; i < bgSamples.length; i++) {
      sr += bgSamples[i][0];
      sg += bgSamples[i][1];
      sb += bgSamples[i][2];
    }
    bgR = sr / bgSamples.length;
    bgG = sg / bgSamples.length;
    bgB = sb / bgSamples.length;
  }

  const isForeground = (x, y) => {
    if (x < ix0 || x > ix1 || y < iy0 || y > iy1) return false;
    const idx = (y * W + x) * 4;
    const a = rgba[idx + 3];
    if (a <= 35) return false;
    if (useAlphaMask) return true;
    const dr = rgba[idx] - bgR;
    const dg = rgba[idx + 1] - bgG;
    const db = rgba[idx + 2] - bgB;
    return Math.hypot(dr, dg, db) > 26;
  };

  const rowHasFg = new Uint8Array(H);
  const outerHalfW = new Float64Array(H);
  const coreHalfW = new Float64Array(H);
  const rowCenterX = new Float64Array(H);
  rowCenterX.fill(100);

  let yHeadTop = -1;
  let yFeet = -1;

  for (let y = iy0; y <= iy1; y++) {
    let minX = -1;
    let maxX = -1;
    let count = 0;
    let sumX = 0;
    for (let x = ix0; x <= ix1; x++) {
      if (isForeground(x, y)) {
        if (minX === -1) minX = x;
        maxX = x;
        count++;
        sumX += x;
      }
    }
    if (count >= 3 && maxX - minX >= 4) {
      rowHasFg[y] = 1;
      if (yHeadTop === -1) yHeadTop = y;
      yFeet = y;
      const cx = sumX / count;
      rowCenterX[y] = Math.max(82, Math.min(118, cx));
      outerHalfW[y] = (maxX - minX) * 0.5;

      // Scan outward from row center to find contiguous torso core (ignoring separated arms)
      const startX = Math.round(cx);
      let coreL = startX;
      let gapL = 0;
      for (let x = startX; x >= minX; x--) {
        if (isForeground(x, y)) {
          coreL = x;
          gapL = 0;
        } else {
          gapL++;
          if (gapL >= 3) break;
        }
      }
      let coreR = startX;
      let gapR = 0;
      for (let x = startX; x <= maxX; x++) {
        if (isForeground(x, y)) {
          coreR = x;
          gapR = 0;
        } else {
          gapR++;
          if (gapR >= 3) break;
        }
      }
      const detectedCore = (coreR - coreL) * 0.5;
      coreHalfW[y] = detectedCore >= 4 ? detectedCore : outerHalfW[y];
    }
  }

  const bodyH = yFeet - yHeadTop;
  if (yHeadTop === -1 || bodyH < 160) {
    return fallback;
  }

  // Smooth row arrays with 7-tap moving average
  const smoothOuterW = new Float64Array(H);
  const smoothCoreW = new Float64Array(H);
  const smoothCenterX = new Float64Array(H);
  smoothCenterX.fill(100);

  for (let y = 0; y < H; y++) {
    let sOut = 0;
    let sCore = 0;
    let sCx = 0;
    let n = 0;
    for (let dy = -4; dy <= 4; dy++) {
      const yy = Math.max(yHeadTop, Math.min(yFeet, y + dy));
      if (rowHasFg[yy]) {
        sOut += outerHalfW[yy];
        sCore += coreHalfW[yy];
        sCx += rowCenterX[yy];
        n++;
      }
    }
    if (n > 0) {
      smoothOuterW[y] = sOut / n;
      smoothCoreW[y] = sCore / n;
      smoothCenterX[y] = sCx / n;
    }
  }

  const isMale = Boolean(fallback.isMale ?? String(sex).toLowerCase() === 'male');

  // 1. Neck / Chin (`yChin`, `wNeck`): local width minimum between 10% and 17% of body height
  const neckY0 = Math.round(yHeadTop + bodyH * 0.10);
  const neckY1 = Math.round(yHeadTop + bodyH * 0.17);
  let yChin = Math.round(yHeadTop + bodyH / 7.3);
  let minNeckW = Infinity;
  for (let y = neckY0; y <= neckY1; y++) {
    if (smoothCoreW[y] > 3 && smoothCoreW[y] < minNeckW) {
      minNeckW = smoothCoreW[y];
      yChin = y;
    }
  }
  const rawNeckW = Number.isFinite(minNeckW) ? minNeckW : fallback.wNeck;
  const wNeck = Math.max(6.5, Math.min(18.5, rawNeckW * 0.72 + fallback.wNeck * 0.28));

  // 2. Shoulders (`yShoulders`, `wShoulders`): upper-torso shoulder flare below yChin
  const shY0 = Math.max(yChin + 5, Math.round(yHeadTop + bodyH * 0.155));
  const shY1 = Math.max(shY0 + 4, Math.round(yHeadTop + bodyH * 0.22));
  let yShoulders = Math.round(yChin + bodyH * 0.032);
  let maxShW = 0;
  for (let y = shY0; y <= shY1; y++) {
    if (smoothOuterW[y] > maxShW) {
      maxShW = smoothOuterW[y];
      yShoulders = y;
    }
  }
  // Keep yShoulders snug to collar base so necklines stay natural
  yShoulders = Math.min(yShoulders, Math.round(yChin + bodyH * 0.045));
  const detectedShW = maxShW > 12 ? maxShW * 0.92 : fallback.wShoulders;
  const wShoulders = Math.max(
    22,
    Math.min(62, detectedShW * 0.72 + fallback.wShoulders * 0.28)
  );

  // 3. Ankles, Feet & Crotch
  const yAnkles = Math.round(yFeet - Math.max(12, bodyH * 0.048));
  const yCrotch = Math.round(yHeadTop + bodyH * (isMale ? 0.535 : 0.525));
  const torsoH = Math.max(40, yCrotch - yShoulders);

  // 4. Chest, Waist, Hips
  const yChest = Math.round(yShoulders + torsoH * (isMale ? 0.30 : 0.26));
  const waistY0 = Math.round(yShoulders + torsoH * 0.48);
  const waistY1 = Math.round(yShoulders + torsoH * 0.70);
  let yWaist = Math.round(yShoulders + torsoH * (isMale ? 0.62 : 0.58));
  let minWaistW = Infinity;
  for (let y = waistY0; y <= waistY1; y++) {
    const candidateW = Math.min(smoothCoreW[y], smoothOuterW[y] * 0.80);
    if (candidateW > 8 && candidateW < minWaistW) {
      minWaistW = candidateW;
      yWaist = y;
    }
  }

  const hipY0 = Math.max(yWaist + 6, Math.round(yShoulders + torsoH * 0.76));
  const hipY1 = Math.max(hipY0 + 4, Math.round(yShoulders + torsoH * 0.96));
  let yHip = Math.round(yShoulders + torsoH * 0.88);
  let maxHipW = 0;
  for (let y = hipY0; y <= hipY1; y++) {
    const candidateW = Math.min(smoothCoreW[y], smoothOuterW[y] * 0.88);
    if (candidateW > maxHipW) {
      maxHipW = candidateW;
      yHip = y;
    }
  }

  const inseamSvg = Math.max(40, yFeet - yCrotch);
  const yKnees = Math.round(yCrotch + inseamSvg * 0.48);

  const rawChestW = Math.min(smoothCoreW[yChest], smoothOuterW[yChest] * 0.84) || fallback.wChest;
  const rawWaistW = Number.isFinite(minWaistW) ? minWaistW : fallback.wWaist;
  const rawHipW = maxHipW > 10 ? maxHipW : fallback.wHip;
  const rawKneeW = smoothOuterW[yKnees] > 8 ? smoothOuterW[yKnees] : fallback.wOuterKnee;
  const rawAnkleW = smoothOuterW[yAnkles] > 6 ? smoothOuterW[yAnkles] : fallback.wOuterAnkle;
  const rawFootW = smoothOuterW[Math.min(H - 1, yAnkles + 6)] > 6
    ? smoothOuterW[Math.min(H - 1, yAnkles + 6)]
    : fallback.wFootTip;

  const wChest = Math.max(18, Math.min(58, rawChestW * 0.68 + fallback.wChest * 0.32));
  const wWaist = Math.max(15, Math.min(54, rawWaistW * 0.68 + fallback.wWaist * 0.32));
  const wHip = Math.max(20, Math.min(62, rawHipW * 0.70 + fallback.wHip * 0.30));
  const wOuterKnee = Math.max(12, Math.min(42, rawKneeW * 0.65 + fallback.wOuterKnee * 0.35));
  const wOuterAnkle = Math.max(10, Math.min(34, rawAnkleW * 0.65 + fallback.wOuterAnkle * 0.35));
  const wFootTip = Math.max(12, Math.min(38, rawFootW * 0.65 + fallback.wFootTip * 0.35));

  const centerXAtY = (y) => {
    const idx = Math.max(0, Math.min(H - 1, Math.round(Number(y) || 0)));
    return smoothCenterX[idx] || 100;
  };

  const photoAnatomy = {
    ...fallback,
    X0: centerXAtY(yWaist),
    viewBoxHeight: H,
    isMale,
    isPhotoExtracted: true,
    yHeadTop,
    yChin,
    yShoulders,
    yChest,
    yWaist,
    yHip,
    yCrotch,
    yKnees,
    yAnkles,
    yFeet,
    wNeck,
    wShoulders,
    wChest,
    wWaist,
    wHip,
    wOuterKnee,
    wOuterAnkle,
    wFootTip,
    shoulderYPercent: (yShoulders / H) * 100,
    shoulderWidthPercent: ((wShoulders * 4) / H) * 100,
    centerXAtY,
  };

  if (cacheSrcKey) {
    bodyPhotoAnatomyCache.set(cacheSrcKey, photoAnatomy);
  }
  return photoAnatomy;
}

export {
  classifyHeadwear2D,
  analyzeHeadwearContour,
  fitHeadwearForAvatar2D,
} from './headwearFitter2D.js';
