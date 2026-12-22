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

import { getDefaultAvatarAnatomy } from '@/components/DynamicAvatar';
import {
  createShoeOpacityPredicate,
  analyzeShoeBoxOrientation,
  resolvePairOrientationConsensus,
} from './footwearOrientation';
import {
  detectGarmentInteriorOpening,
  applyInteriorOpeningAlphaMask,
} from './fabricPixelSynth';

const SVG_W = 200;
const SVG_H = 450;
const SCALE = 2; // 400 x 900 supersampled Default Avatar canvas
const CANVAS_W = SVG_W * SCALE;
const CANVAS_H = SVG_H * SCALE;

// Cache of fitted closet garment results keyed by `${sex}::${id || url}::${category}::${color}`
const fittedClosetGarmentCache = new Map();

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
  const text = `${garment.name || ''} ${garment.title || ''} ${garment.sub_category || ''} ${garment.item_type || ''} ${garment.category || ''}`.toLowerCase();
  const isStrapless = /(?:^|[^\p{L}\p{N}])(?:strapless|tube\s*top|tube\s*dress|bandeau|off[\s_-]*shoulder|[הו]?(?:סטרפלס|בנדו))(?=$|[^\p{L}\p{N}])/iu.test(text);

  let yTop0 = g.yChin - 0.6;
  let yBot0 = g.yHip + 3.0;
  let flareExtra = 0;
  let easeMult = 1.04;
  let bottomMetrics = null;

  if (roleKey === 'dress' || roleKey === 'full_body') {
    yTop0 = isStrapless ? g.yChest - 7.5 : g.yChin - 0.6;
    if (/(?:^|[^\p{L}\p{N}])(?:one_piece|swimsuit|monokini|bodysuit|בגד\s*ים\s*שלם)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yCrotch + 3.0;
      easeMult = 1.01;
    } else if (/(?:(?:^|[^\p{L}\p{N}])(?:mini|short\s+dress|[הו]?(?:שמלת\s*מיני|שמלה\s*קצרה|מיני|קצרה))(?=$|[^\p{L}\p{N}])|迷你|短裙|ミニ|미니)/iu.test(text)) {
      yBot0 = g.yCrotch + (g.yKnees - g.yCrotch) * 0.55;
      flareExtra = 4.0;
    } else if (/(?:(?:^|[^\p{L}\p{N}])(?:maxi|gown|abaya|kaftan|caftan|jalabiya|galabiya|thobe|kandura|saree|sari|jumpsuit|suit|[הו]?(?:מקסי|ארוכה|עבאיה|כפתן|גלבייה|אוברול))(?=$|[^\p{L}\p{N}])|长款|长裙|マキシ|ロング|맥시|롱)/iu.test(text)) {
      yBot0 = g.yAnkles + 3.0;
      flareExtra = /(?:^|[^\p{L}\p{N}])(?:abaya|kaftan|caftan|jalabiya|galabiya|gown|saree|[הו]?(?:עבאיה|כפתן|גלבייה))(?=$|[^\p{L}\p{N}])/iu.test(text) ? 14.5 : 5.0;
    } else {
      yBot0 = g.yKnees + 6.0;
      flareExtra = 3.5;
    }
  } else if (roleKey === 'outerwear' || roleKey === 'mid_layer') {
    easeMult = roleKey === 'outerwear' ? 1.09 : 1.06;
    if (/(?:^|[^\p{L}\p{N}])(?:crop|bolero|shrug|[הו]?(?:קרופ|עליונית\s*קצרה))(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yWaist + 4.0;
    } else if (/(?:^|[^\p{L}\p{N}])(?:trench|overcoat|duster|cardigan|achkan|sherwani|long\s+coat|maxi\s+coat|[הו]?(?:מעיל\s*ארוך|טרנץ))(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yKnees + 14.0;
      flareExtra = 6.5;
    } else {
      yBot0 = g.yHip + 9.0;
      flareExtra = 3.0;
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
  } else if (roleKey === 'shoes') {
    const isBoot = /(?:^|[^\p{L}\p{N}])(?:boot|chelsea|ankle\s*boot|[הו]?(?:מגפיים|מגפי|מגפונים)|بوت)(?=$|[^\p{L}\p{N}])/iu.test(text);
    yTop0 = g.yAnkles - (isBoot ? 6.5 : 2.5);
    yBot0 = g.yFeet + 2.8;
  } else {
    // 'top'
    yTop0 = isStrapless ? g.yChest - 7.5 : g.yChin - 0.6;
    if (/(?:^|[^\p{L}\p{N}])(?:crop|bralette|sports_bra|bikini_top|[הו]?(?:קרופ|חולצת\s*בטן|חזיית))(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yWaist - 2.0;
    } else if (/(?:^|[^\p{L}\p{N}])(?:tunic|kurta|longline|kaftan|galabiya|[הו]?(?:טוניקה|קורטה))(?=$|[^\p{L}\p{N}])/iu.test(text)) {
      yBot0 = g.yCrotch + 26.0;
      flareExtra = 4.5;
    } else {
      yBot0 = g.yHip + 3.0;
      flareExtra = 2.0;
    }
  }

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
        return pelvisHalfW + ease;
      }
      // 2. Skirt flare below hip
      if (bottomMetrics.isSkirt) {
        const t = Math.max(0, Math.min(1, (y - g.yHip) / Math.max(1, yBot0 - g.yHip)));
        const w0 = g.wHip + 1.4;
        const legOuterAtHem = yBot0 > g.yKnees + 25 ? g.wOuterAnkle : Math.max(g.wOuterKnee, 44.2);
        const wEnd = Math.max(g.wHip + flareExtra, legOuterAtHem + Math.max(3.5, flareExtra * 0.45));
        return w0 + (wEnd - w0) * t;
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
    garment?.name,
    garment?.category,
  ]
    .filter(Boolean)
    .join(' ');
  const isBoot = /\bboot(s|ie|ies)?\b/i.test(bootText);

  const shouldFlipBox = (boxInfo) =>
    Boolean(boxInfo?.toeUp && !boxInfo.isFrontThreeQuarter && (!isBoot || boxInfo.hasOverheadCavity));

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
export function detectTopTorsoAndSleeves(croppedAlpha, cropW, cropH, topCenterU = 0.5) {
  const none = { needsSleeveRetarget: false };
  if (!croppedAlpha || cropW < 28 || cropH < 28) {
    return none;
  }

  const centerPx = Math.max(2, Math.min(cropW - 3, topCenterU * (cropW - 1)));
  const minRunW = Math.max(2, Math.floor(cropW * 0.03));
  const yStart = Math.floor(cropH * 0.24);
  const yEnd = Math.floor(cropH * 0.94);

  const gapTorsoLefts = [];
  const gapTorsoRights = [];
  const lowerTorsoLefts = [];
  const lowerTorsoRights = [];

  for (let y = yStart; y <= yEnd; y++) {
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

    if (runs.length >= 2) {
      let torsoRun = runs.find((r) => r.start <= centerPx && centerPx <= r.end);
      if (!torsoRun) {
        torsoRun = runs.reduce((best, cur) => {
          const curDist = Math.abs(0.5 * (cur.start + cur.end) - centerPx);
          const bestDist = Math.abs(0.5 * (best.start + best.end) - centerPx);
          return curDist < bestDist ? cur : best;
        });
      }
      const runFrac = (torsoRun.end - torsoRun.start + 1) / cropW;
      if (runFrac >= 0.22 && runFrac <= 0.78) {
        gapTorsoLefts.push(torsoRun.start);
        gapTorsoRights.push(torsoRun.end);
      }
    } else if (y >= Math.floor(cropH * 0.72) && runs.length === 1) {
      const r = runs[0];
      const runFrac = (r.end - r.start + 1) / cropW;
      if (runFrac >= 0.22 && runFrac <= 0.76 && r.start < centerPx && r.end > centerPx) {
        lowerTorsoLefts.push(r.start);
        lowerTorsoRights.push(r.end);
      }
    }
  }

  const leftSamples = [];
  const rightSamples = [];
  const gapWeight = gapTorsoLefts.length >= 2 ? 2 : 1;
  for (let w = 0; w < gapWeight; w++) {
    for (let i = 0; i < gapTorsoLefts.length; i++) {
      leftSamples.push(gapTorsoLefts[i]);
      rightSamples.push(gapTorsoRights[i]);
    }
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
  if (!leftWing || !rightWing) {
    return none;
  }

  const leftSpanPx = Math.abs(leftWing.xEdge - leftWing.xTip);
  const rightSpanPx = Math.abs(rightWing.xTip - rightWing.xEdge);
  if (leftSpanPx < minWingPx || rightSpanPx < minWingPx) {
    return none;
  }

  const sleeveLenPx = Math.max(leftWing.lengthPx, rightWing.lengthPx);
  const lenToTorsoW = sleeveLenPx / Math.max(1, torsoWidth);
  const lenToTorsoH = sleeveLenPx / Math.max(1, cropH);
  const wingSpanRatio = (leftSpanPx + rightSpanPx) / Math.max(1, cropW);
  const tipAsymmetryFrac = Math.abs(leftWing.yMidTip - rightWing.yMidTip) / Math.max(1, cropH);
  const needsSleeveRetarget = wingSpanRatio >= 0.24 || tipAsymmetryFrac >= 0.08;

  return {
    needsSleeveRetarget,
    torsoLeftX,
    torsoRightX,
    torsoWidth,
    torsoLeftU: torsoLeftX / Math.max(1, cropW - 1),
    torsoRightU: torsoRightX / Math.max(1, cropW - 1),
    leftWing,
    rightWing,
    sleeveLenPx,
    lenToTorsoW,
    lenToTorsoH,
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

  if (
    /(?:(?:^|[^\p{L}\p{N}])(?:sleeveless|tank(?:\s*tops?)?|singlet|vests?|waistcoats?|gilets?|camisole|cami|halter|strapless|tube\s*top|bandeau|muscle\s*tee|[הו]?(?:גופייה|גופיה|גופיית|גופיות|וסט|אפודה)|ללא\s*שרוולים|sin\s*mangas|sans\s*manches|ärmellos|بدون\s*أكمام|سترة|ستره|جيليه|جليكت|weste|chaleco|colete|bodywarmer|жилет|वेस्ट)(?=$|[^\p{L}\p{N}])|无袖|马甲|背心|ノースリーブ|ベスト|민소매)/iu.test(
      text
    ) &&
    !/(?:long[\s_-]*sleeve|short[\s_-]*sleeve|שרוול\s*(?:ארוך|קצר)|كم\s*طويل|كم\s*قصير)/iu.test(text)
  ) {
    return 0;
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
    if (lenToTorsoW >= 0.72 || lenToTorsoH >= 0.65) {
      return 0.95;
    }
    return 0.38;
  }

  if (lenToTorsoW >= 0.68 || lenToTorsoH >= 0.62) {
    return 0.95;
  }
  if (lenToTorsoW >= 0.50) {
    return 0.72;
  }
  if (lenToTorsoW <= 0) {
    return 0;
  }
  return Math.max(0.26, Math.min(0.45, lenToTorsoW * 0.98));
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
    { t: 0.00, dx: 29.0, y: g.yShoulders + 8.0 * armSpanScale, r: 11.8 * ease },
    { t: 0.30, dx: 44.5, y: g.yShoulders + 35.0 * armSpanScale, r: 9.8 * ease },
    { t: 0.55, dx: 58.0, y: g.yShoulders + 55.5 * armSpanScale, r: 9.6 * ease },
    { t: 0.80, dx: 70.5, y: g.yShoulders + 76.0 * armSpanScale, r: 8.4 * ease },
    { t: 1.00, dx: 79.0, y: g.yShoulders + 90.0 * armSpanScale, r: 6.2 * ease },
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
  const capX = g.x0 + side * (g.wShoulders * 0.64);
  const capY = yTop0 + (g.yShoulders - yTop0) * 0.38;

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

    let dTopX = sp.cx + sp.nxTop * rMod;
    let dTopY = sp.cy + sp.nyTop * rMod;
    const dBotX = Math.max(1.2, Math.min(SVG_W - 1.2, sp.cx - sp.nxTop * rMod));
    const dBotY = Math.max(yTop0, Math.min(SVG_H - 2, sp.cy - sp.nyTop * rMod));

    if (u < 0.18) {
      const wCap = Math.pow(1 - u / 0.18, 2);
      dTopX = dTopX * (1 - wCap) + capX * wCap;
      dTopY = dTopY * (1 - wCap) + capY * wCap;
    }

    dTopX = Math.max(1.2, Math.min(SVG_W - 1.2, dTopX));
    dTopY = Math.max(yTop0, Math.min(SVG_H - 2, dTopY));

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

export function compute2DShoeYTop(garment, singleW, singleH, g, shoeWidthSvg, yBot0, defaultYTop0) {
  const text = `${garment?.name || ''} ${garment?.title || ''} ${garment?.sub_category || ''} ${garment?.item_type || ''} ${garment?.category || ''}`.toLowerCase();
  const isExplicitBoot = /(?:^|[^\p{L}\p{N}])(?:boot|bootie|chelsea|combat|chukka|ankle\s*boot|mid[\s-]*calf|knee[\s-]*high|thigh[\s-]*high|over[\s-]*the[\s-]*knee|[הו]?(?:מגפיים|מגפי|מגפונים)|بوت|ботильон|сапог|stiefel|botas?|bottes?)(?=$|[^\p{L}\p{N}])/iu.test(text);
  const isOverKnee = /(?:over[\s-]*the[\s-]*knee|thigh[\s-]*high|מעל\s*הברך|ירך)/iu.test(text);
  const isKneeHigh = !isOverKnee && /(?:knee[\s-]*high|riding\s*boot|עד\s*הברך)/iu.test(text);
  const hOverW = Math.max(0.2, (singleH || 0) / Math.max(1, singleW || 1));

  // Treat as a boot when metadata declares a boot OR when a front-view cutout is clearly
  // tall-shafted (h/w >= 2.35), keeping low-cut front/top-down sneakers at ankle height.
  const treatAsBoot = isExplicitBoot || hOverW >= 2.35;
  if (!treatAsBoot) {
    return defaultYTop0;
  }

  const naturalH = Math.max(1, shoeWidthSvg) * hOverW;
  const naturalYTop = yBot0 - naturalH;
  const maxYTopAnkle = g.yAnkles - 12.0;
  const isOverKneeMatch = isOverKnee || hOverW >= 3.9;
  const isKneeHighMatch = !isOverKneeMatch && (isKneeHigh || hOverW >= 2.85);
  const minYTopCap = isOverKneeMatch
    ? g.yKnees - 28.0
    : isKneeHighMatch
      ? g.yKnees + 4.0
      : g.yKnees + 18.0;
  const targetYTop = isOverKneeMatch
    ? Math.min(naturalYTop, g.yKnees - 12.0)
    : isKneeHighMatch
      ? Math.min(naturalYTop, g.yKnees + 18.0)
      : naturalYTop;
  return Math.max(minYTopCap, Math.min(maxYTopAnkle, targetYTop));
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
  let { g, yTop0, yBot0, yCrotchTarget, bottomMetrics, halfWidthAtY } = env;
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
    const footIn = Math.max(2.0, Math.min(g.wInnerAnkle, g.wFootHeel || g.wInnerAnkle) - 2.0);
    const footOut = g.wFootTip + 2.2;
    const shoeW = (footOut - footIn) * SCALE;
    const dxLeft = (g.x0 - footOut) * SCALE;
    const dxRight = (g.x0 + footIn) * SCALE;

    // Preserve true vertical boot proportions from the individual shoe's height/width ratio
    // so ankle, mid-calf, knee-high, and over-the-knee boots never squash into sneakers.
    const singleW = shoeAnalysis.isPaired
      ? 0.5 * (shoeAnalysis.leftBox.w + shoeAnalysis.rightBox.w)
      : cropW;
    const singleH = shoeAnalysis.isPaired
      ? 0.5 * (shoeAnalysis.leftBox.h + shoeAnalysis.rightBox.h)
      : cropH;
    const shoeWidthSvg = footOut - footIn;
    const effectiveYTop0 = compute2DShoeYTop(garment, singleW, singleH, g, shoeWidthSvg, yBot0, yTop0);

    const dy = effectiveYTop0 * SCALE;
    const dh = Math.max(8, (yBot0 - effectiveYTop0) * SCALE);

    const cropRgba =
      options.cropRgba ||
      cropCanvas.getContext('2d', { willReadFrequently: true })?.getImageData(0, 0, cropW, cropH)?.data ||
      null;
    const orientation = detectFootwear2DOrientation(cropRgba, cropW, cropH, shoeAnalysis, garment);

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
      coreShoulderSpanU = upperMaxSpanU * 0.72;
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

    const targetShoulderHalfW = isExplicitSleeveless
      ? Math.max(g.wChest, g.wShoulders * 0.72) * env.easeMult + 1.0
      : (g.wShoulders + 4.0) * env.easeMult + 2.2;
    const maxSvgWidth = isExplicitSleeveless ? Math.max(56, g.wShoulders * 1.75) : 168;
    const shoulderFullSvgWidth = Math.max(
      isExplicitSleeveless ? 44 : 52,
      Math.min(maxSvgWidth, (2 * targetShoulderHalfW) / coreShoulderSpanU)
    );

    const midPhotoX = Math.max(1, Math.min(cropW - 1, Math.round(topCenterU * cropW)));
    const sleeveInfo = detectTopTorsoAndSleeves(croppedAlpha, cropW, cropH, topCenterU);
    const targetArmFrac = estimateTargetSleeveArmFrac(garment, sleeveInfo);

    if (
      sleeveInfo.needsSleeveRetarget &&
      targetArmFrac > 0.15 &&
      (roleKey === 'top' || roleKey === 'mid_layer' || roleKey === 'outerwear')
    ) {
      const isLooseOrOuterwear =
        roleKey === 'outerwear' || roleKey === 'mid_layer' || isHoodieGarment(garment) || isClosedOuterwear(garment);

      // Pass 1: Retarget both sleeve wings via monotonic affine triangle strips onto canonical arms
      const scalePt = (pt) => ({ x: pt.x * SCALE, y: pt.y * SCALE });
      const drawWingQuads = (wing, side) => {
        const quads = buildSleeveRetargetQuads(
          wing,
          side,
          g,
          yTop0,
          targetArmFrac,
          isLooseOrOuterwear
        );
        for (const q of quads) {
          const dT0 = scalePt(q.dTop0);
          const dT1 = scalePt(q.dTop1);
          const dB0 = scalePt(q.dBot0);
          const dB1 = scalePt(q.dBot1);
          drawTexturedTriangle(ctx, cropCanvas, q.sTop0, q.sTop1, q.sBot1, dT0, dT1, dB1);
          drawTexturedTriangle(ctx, cropCanvas, q.sTop0, q.sBot1, q.sBot0, dT0, dB1, dB0);
        }
      };
      drawWingQuads(sleeveInfo.leftWing, -1);
      drawWingQuads(sleeveInfo.rightWing, 1);

      // Pass 2: Draw ONLY the clean central torso core onto the canonical torso envelope,
      // lifting any slumped shoulder independently per side and eliminating upper-shoulder cutouts.
      const coreMidX = Math.round(0.5 * (sleeveInfo.torsoLeftX + sleeveInfo.torsoRightX));
      const midJitterPx = Math.round(sleeveInfo.torsoWidth * 0.06);
      const centeredMidX = Math.max(coreMidX - midJitterPx, Math.min(coreMidX + midJitterPx, midPhotoX));
      const torsoMidX = Math.max(
        sleeveInfo.torsoLeftX + 2,
        Math.min(sleeveInfo.torsoRightX - 2, centeredMidX)
      );
      const leftTorsoSrcW = Math.max(1, torsoMidX - sleeveInfo.torsoLeftX);
      const rightTorsoSrcW = Math.max(1, sleeveInfo.torsoRightX - torsoMidX);
      const leftBounds = computeTorsoHalfBounds(
        croppedAlpha,
        cropW,
        cropH,
        sleeveInfo.torsoLeftX,
        torsoMidX
      );
      const rightBounds = computeTorsoHalfBounds(
        croppedAlpha,
        cropW,
        cropH,
        torsoMidX,
        sleeveInfo.torsoRightX
      );
      const torsoTargetHalfW =
        Math.max(g.wChest + 6.5, g.wHip + 4.5, g.wShoulders * 0.84) * env.easeMult;
      const torsoHalfDestPx = torsoTargetHalfW * SCALE;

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

        // Always sample the full torso half-width so narrow upper collar rims and sloped
        // shoulders are never stretched horizontally into a bar across the neck/throat.
        const srcLX = sleeveInfo.torsoLeftX;
        const srcLW = leftTorsoSrcW;
        const srcRW = rightTorsoSrcW;

        ctx.drawImage(
          cropCanvas,
          srcLX,
          syL,
          srcLW,
          shL,
          g.x0 * SCALE - torsoHalfDestPx,
          dy,
          torsoHalfDestPx + 0.5,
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
          torsoHalfDestPx,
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
  const pelvisTargetHalfW = g.wHip + 2.3;

  const waistFullSvgWidth = Math.max(
    40,
    Math.min(152, (2 * waistTargetHalfW) / Math.max(0.22, waistPhotoSpanU))
  );
  const pelvisFullSvgWidth = Math.max(
    44,
    Math.min(156, (2 * pelvisTargetHalfW) / Math.max(0.22, pelvisPhotoSpanU))
  );

  const pelvisCenters = [];
  for (let s = 0; s <= Math.min(SLICES - 1, sHip + 2); s++) {
    pelvisCenters.push(0.5 * (smoothU0[s] + smoothU1[s]));
  }
  const medianPelvisCenterU = medianNumber(pelvisCenters, 0.5);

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

    const sliceSpanU = Math.max(0.22, smoothU1[s] - smoothU0[s]);
    const sliceCenterU = 0.5 * (smoothU0[s] + smoothU1[s]);
    const targetHalfW = halfWidthAtY(ySvgMid);
    const envelopeFullSvgWidth = Math.max(
      40,
      Math.min(156, (2 * targetHalfW) / sliceSpanU)
    );

    let fullSliceSvgWidth = envelopeFullSvgWidth;
    if (ySvgMid <= g.yHip && g.yHip > yTop0 + 0.5) {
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

  return {
    croppedCanvas,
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
  if (!['top', 'mid_layer', 'bottom', 'dress', 'full_body', 'outerwear', 'shoes'].includes(roleKey)) {
    return null;
  }

  const hasLoadedImg = Boolean(loadedImg && (loadedImg.naturalWidth || loadedImg.width) > 16);
  const loadedImgSrc = hasLoadedImg ? String(loadedImg.currentSrc || loadedImg.src || '') : '';
  const cacheKey = `v13::${sex}::${roleKey}::img:${hasLoadedImg ? 1 : 0}::${loadedImgSrc}::${garment.id || ''}::${garment.url || ''}::${garment.category || ''}::${garment.sub_category || ''}::${garment.color || ''}`;
  if (fittedClosetGarmentCache.has(cacheKey)) {
    return fittedClosetGarmentCache.get(cacheKey);
  }

  let fitMode = 'bezier_reconstructed';
  let fullCanvas400x900 = null;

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
                const garmentText2d = `${garment.title || ''} ${garment.name || ''} ${garment.sub_category || ''} ${garment.item_type || ''} ${garment.category || ''} ${garment.neckline || ''}`;
                let shoeBoxes = null;
                if (slotForOpening === 'shoes') {
                  const sa = analyzeFootwearCutout(activeCroppedAlpha, activeCropW, activeCropH);
                  shoeBoxes = sa?.isPaired ? [sa.leftBox, sa.rightBox] : [{ x: 0, y: 0, w: activeCropW, h: activeCropH }];
                }
                const isHoodedTop = (roleKey === 'top' || roleKey === 'mid_layer' || roleKey === 'outerwear') && isHoodieGarment(garment);
                const opening = detectGarmentInteriorOpening(maskImg.data, activeCropW, activeCropH, {
                  rawSlot: slotForOpening,
                  garmentText: garmentText2d,
                  collarStyle: garment?.neckline || garment?.garment_anatomy?.neckline || (isHoodedTop && hoodStripped ? 'crew' : undefined),
                  shoeBoxes,
                  allowGeometricFallback: !hoodStripped && slotForOpening !== 'shoes' && slotForOpening !== 'bottom',
                });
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
    fittedClosetGarmentCache.set(cacheKey, fallbackRes);
    return fallbackRes;
  }

  const result = {
    imageSource: finalized.croppedCanvas,
    avatarFit: {
      fitted_to_default_avatar: true,
      default_sex: sex,
      fit_mode: fitMode,
      default_viewbox: finalized.default_viewbox,
      point_cloud: finalized.point_cloud,
    },
  };

  fittedClosetGarmentCache.set(cacheKey, result);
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

// ─── 2D Headwear Classification, Orientation & Anatomical Skull Fitting ───

const fittedHeadwear2DCache = new Map();

const RE_HW_HEADBAND = /(?:^|[^\p{L}\p{N}])(?:headbands?|head\s*bands?|sweatbands?|hairbands?|hair\s*bands?|bandeau|stirnband|[הו]?(?:סרט\s*ראש|סרט\s*זיעה|קשת)|عصابة\s*رأس|повязка)(?=$|[^\p{L}\p{N}])|发带|ヘアバンド|헤어밴드/iu;
const RE_HW_BANDANA = /(?:^|[^\p{L}\p{N}])(?:bandanas?|bandannas?|do-?rags?|durags?|kerchiefs?|[הו]?(?:בנדנה|בנדנות)|باندانا|бандана)(?=$|[^\p{L}\p{N}])|头巾|バンダナ|반다나/iu;
const RE_HW_HEADSCARF = /(?:^|[^\p{L}\p{N}])(?:head\s*scarf|headscarf|hair\s*scarf|head\s*wrap|headwrap|turban|hijab|tichel|mitpachat|[הו]?(?:מטפחת|טורבן|טיכל|חיג['’]?אב|כיסוי\s*ראש))(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_KIPPAH = /(?:^|[^\p{L}\p{N}])(?:kippah|yarmulke|kippa|[הו]?כיפה)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_BERET = /(?:^|[^\p{L}\p{N}])(?:beret|boina|béret|[הו]?ברט)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_TRAPPER = /(?:^|[^\p{L}\p{N}])(?:trapper|ushanka|aviator\s*hat|bomber\s*hat|trooper\s*hat|earflap|כובע\s*(?:טייס|פרווה|אוזניים)|אושנקה|ушанка)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_LEGIONNAIRE = /(?:^|[^\p{L}\p{N}])(?:legionnaire|sahara|saharienne|neck\s*flap|sun\s*flap|flap\s*cap|neck\s*shield|neck\s*cover|neck\s*protection|back\s*flap|nape\s*flap|kepi|לגיונר|ליגיונר|מגן\s*עורף|כיסוי\s*עורף|כיסוי\s*לעורף|הגנה\s*(?:מלאה\s*)?לעורף|הגנת\s*עורף|מגן\s*צוואר|כיסוי\s*צוואר)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_BEANIE = /(?:^|[^\p{L}\p{N}])(?:beanies?|skullcaps?|toques?|tuques?|watch\s*caps?|knit\s*caps?|pom\s*hats?|bobble\s*hats?|כובע\s*צמר|כובע\s*גרב)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_COWBOY = /(?:^|[^\p{L}\p{N}])(?:cowboy|stetson|western\s*hat|ranch\s*hat|outback|cattleman|קאובוי)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_NEWSBOY = /(?:^|[^\p{L}\p{N}])(?:newsboy|baker\s*boy|bakerboy|gatsby|cabbie|8-panel|eight\s*panel|applejack|poorboy|peaky|כובע\s*(?:ניוזבוי|גטסבי)|gavroche|ballonmütze|восьмиклинка|报童帽|八角帽|キャスケット|뉴스보이캡)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_FLAT_CAP = /(?:^|[^\p{L}\p{N}])(?:flat\s*cap|driver\s*cap|driving\s*cap|ivy\s*cap|scally|duckbill|tweed\s*cap|קסקט)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_BRIMMED = /(?:^|[^\p{L}\p{N}])(?:fedoras?|trilby|panama|bowler|derby|boater|bucket|sun\s*hat|sunhat|straw\s*hat|floppy|beach\s*hat|cloche|sombrero|פדורה|מגבעת|קלוש|כובע\s*(?:שמש|קש|טמבל))(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_BASEBALL_CAP = /(?:^|[^\p{L}\p{N}])(?:baseball|snapback|trucker|dad\s*hat|strapback|fitted\s*cap|visor|sports?\s*cap|tennis\s*cap|running\s*cap|golf\s*cap|caps?|כובע\s*מצחייה|מצחייה)(?=$|[^\p{L}\p{N}])/iu;

const HEADWEAR_SPEC = {
  baseball_cap: { wFactor: 1.14, topFrac: -0.21, maxBotFrac: 0.365, targetCrownFrac: 0.42 },
  flat_cap:     { wFactor: 1.10, topFrac: -0.17, maxBotFrac: 0.35,  targetCrownFrac: 0.38 },
  newsboy:      { wFactor: 1.14, topFrac: -0.20, maxBotFrac: 0.36,  targetCrownFrac: 0.42 },
  beanie:       { wFactor: 1.10, topFrac: -0.22, maxBotFrac: 0.28,  targetCrownFrac: 0.46 },
  kippah:       { wFactor: 0.66, topFrac: -0.12, maxBotFrac: 0.10,  targetCrownFrac: 0.22 },
  beret:        { wFactor: 1.24, topFrac: -0.20, maxBotFrac: 0.25,  targetCrownFrac: 0.42 },
  fedora:       { wFactor: 1.54, topFrac: -0.23, maxBotFrac: 0.31,  targetCrownFrac: 0.46 },
  cowboy:       { wFactor: 1.66, topFrac: -0.27, maxBotFrac: 0.31,  targetCrownFrac: 0.50 },
  headscarf:    { wFactor: 1.26, topFrac: -0.14, maxBotFrac: 0.62,  targetCrownFrac: 0.72 },
  bandana:      { wFactor: 1.08, topFrac: -0.10, maxBotFrac: 0.30,  targetCrownFrac: 0.40 },
  headband:     { wFactor: 1.05, topFrac: 0.06,  maxBotFrac: 0.28,  targetCrownFrac: 0.22 },
  trapper:      { wFactor: 1.24, topFrac: -0.20, maxBotFrac: 1.05,  targetCrownFrac: 0.44 },
  legionnaire:  { wFactor: 1.20, topFrac: -0.20, maxBotFrac: 1.15,  targetCrownFrac: 0.42 },
};

/**
 * Classifies a headwear catalog item into its anatomical 2D fitting style.
 * @param {object|string} garment
 * @returns {string}
 */
export function classifyHeadwear2D(garment = {}) {
  const idText = typeof garment === 'string'
    ? garment
    : `${garment?.sub_category || ''} ${garment?.item_type || ''} ${garment?.title || ''} ${garment?.name || ''}`.toLowerCase();
  const fullText = typeof garment === 'string'
    ? garment
    : `${idText} ${garment?.caption || ''}`.toLowerCase();
  const matchSpecific = (t) => {
    if (RE_HW_HEADBAND.test(t)) return 'headband';
    if (RE_HW_BANDANA.test(t)) return 'bandana';
    if (RE_HW_HEADSCARF.test(t)) return 'headscarf';
    if (RE_HW_KIPPAH.test(t)) return 'kippah';
    if (RE_HW_BERET.test(t)) return 'beret';
    if (RE_HW_TRAPPER.test(t)) return 'trapper';
    if (RE_HW_LEGIONNAIRE.test(t)) return 'legionnaire';
    if (RE_HW_BEANIE.test(t)) return 'beanie';
    if (RE_HW_COWBOY.test(t)) return 'cowboy';
    if (RE_HW_NEWSBOY.test(t)) return 'newsboy';
    if (RE_HW_FLAT_CAP.test(t)) return 'flat_cap';
    if (RE_HW_BRIMMED.test(t)) return 'fedora';
    return null;
  };
  const idMatch = matchSpecific(idText);
  if ((!idMatch || idMatch === 'fedora' || idMatch === 'baseball_cap') && RE_HW_LEGIONNAIRE.test(fullText)) {
    return 'legionnaire';
  }
  return idMatch || (RE_HW_BASEBALL_CAP.test(idText) ? 'baseball_cap' : null) || matchSpecific(fullText) || (RE_HW_BASEBALL_CAP.test(fullText) ? 'baseball_cap' : 'baseball_cap');
}

function scanAlphaSpans(alpha, w, h, threshold = 45) {
  const left = new Int32Array(h).fill(-1);
  const right = new Int32Array(h).fill(-1);
  const width = new Float32Array(h);
  const midX = new Float32Array(h);
  const rowOpaque = new Int32Array(h);
  let opaqueCount = 0;
  let maxW = 0;
  let maxRowOpaque = 0;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    let l = -1;
    let r = -1;
    let rCount = 0;
    for (let x = 0; x < w; x++) {
      if (alpha[rowOff + x] > threshold) {
        opaqueCount++;
        rCount++;
        if (l < 0) l = x;
        r = x;
      }
    }
    rowOpaque[y] = rCount;
    if (rCount > maxRowOpaque) maxRowOpaque = rCount;
    if (l >= 0) {
      left[y] = l;
      right[y] = r;
      const rw = r - l + 1;
      width[y] = rw;
      midX[y] = 0.5 * (l + r);
      if (rw > maxW) maxW = rw;
    }
  }
  return { left, right, width, midX, rowOpaque, opaqueCount, maxW, maxRowOpaque };
}

/**
 * Analyzes a cropped headwear alpha mask to detect:
 *  - whether it is a clean cutout (`isSegmented`) vs opaque rectangle
 *  - unintentional in-plane tilt (`rollDeg`) to straighten upright hats
 *  - crown-to-visor seam (`ySeam`, `hasDownwardVisor`) when overhead flat-lay caps
 *    point their bill downward across what would become the avatar's eyes/face.
 */
export function analyzeHeadwearContour(alpha, w, h, kind = 'baseball_cap') {
  if (!alpha || w < 8 || h < 8) {
    return {
      isSegmented: false,
      rollDeg: 0,
      hasDownwardVisor: false,
      ySeam: h,
      seamRatio: 1,
      isSideProfile: w > h * 1.28,
      maxW: w,
    };
  }

  const spans = scanAlphaSpans(alpha, w, h, 45);
  const fillRatio = spans.opaqueCount / Math.max(1, w * h);
  const isSegmented = fillRatio < 0.92;
  const maxW = Math.max(1, spans.maxW);
  const isSideProfile = w > h * 1.28;

  // Estimate unintentional roll tilt from vertical centerlines of upper/mid crown
  let rollDeg = 0;
  if (isSegmented && !isSideProfile && kind !== 'beret' && kind !== 'headscarf' && kind !== 'bandana' && kind !== 'headband') {
    const y0 = Math.floor(h * 0.16);
    const y1 = Math.floor(h * 0.58);
    let sw = 0;
    let sy = 0;
    let sx = 0;
    let syy = 0;
    let syx = 0;
    let count = 0;
    for (let y = y0; y <= y1; y++) {
      if (spans.width[y] >= maxW * 0.42) {
        const wt = spans.width[y];
        const mx = spans.midX[y];
        sw += wt;
        sy += wt * y;
        sx += wt * mx;
        syy += wt * y * y;
        syx += wt * y * mx;
        count++;
      }
    }
    if (count >= 6 && sw > 0) {
      const meanY = sy / sw;
      const meanX = sx / sw;
      const denom = syy - sw * meanY * meanY;
      if (denom > 1e-3) {
        const slopeDxDy = (syx - sw * meanY * meanX) / denom;
        const deg = (Math.atan(slopeDxDy) * 180) / Math.PI;
        // Only straighten meaningful tilted photos and avoid over-rotating asymmetric brims
        if (Math.abs(deg) >= 3.5 && Math.abs(deg) <= 36) {
          rollDeg = deg;
        }
      }
    }
  }

  // Detect overhead flat-lay caps whose curved visor points downward (`ySeam..h-1`)
  let hasDownwardVisor = false;
  let ySeam = h - 1;
  if (
    isSegmented &&
    !isSideProfile &&
    (kind === 'baseball_cap' || kind === 'flat_cap') &&
    h / maxW >= 0.78
  ) {
    const searchStart = Math.max(2, Math.floor(h * 0.34));
    const searchEnd = Math.min(h - 3, Math.floor(h * 0.68));
    // Crown widens to temple band around yMax; lower brow seam is the lowest row staying broad
    // right before the bill begins narrowing cleanly toward the rounded visor tip.
    let crownPeakY = searchStart;
    let crownPeakW = 0;
    for (let y = searchStart; y <= searchEnd; y++) {
      if (spans.width[y] > crownPeakW) {
        crownPeakW = spans.width[y];
        crownPeakY = y;
      }
    }
    let seamCand = crownPeakY;
    const minSeamW = crownPeakW * 0.93;
    for (let y = crownPeakY; y <= searchEnd; y++) {
      if (spans.width[y] >= minSeamW) {
        seamCand = y;
      }
    }
    // Refine to local notch or inflection if one exists shortly after crownPeakY
    let bestDropSeam = seamCand;
    for (let y = Math.max(Math.floor(h * 0.42), crownPeakY); y <= searchEnd; y++) {
      const lookAhead = Math.min(h - 1, y + Math.max(3, Math.round(h * 0.08)));
      if (spans.width[y] >= crownPeakW * 0.88 && spans.width[lookAhead] < spans.width[y] * 0.90) {
        bestDropSeam = y;
        break;
      }
    }
    const candidateY = Math.max(Math.floor(h * 0.44), Math.min(Math.floor(h * 0.66), bestDropSeam));
    const visorFrac = (h - 1 - candidateY) / Math.max(1, h);
    const wVisorMid = spans.width[Math.min(h - 1, Math.round(candidateY + (h - 1 - candidateY) * 0.55))];
    const wVisorTip = spans.width[Math.min(h - 1, Math.round(candidateY + (h - 1 - candidateY) * 0.85))];
    if (visorFrac >= 0.24 && (wVisorMid < maxW * 0.92 || wVisorTip < maxW * 0.72 || h / maxW >= 0.88)) {
      hasDownwardVisor = true;
      ySeam = candidateY;
    }
  }

  // Detect the solid knit crown band for beanies so tall top pom-poms or hanging
  // earflap cords/tassels below the cuff do not shrink the crown tiny on the avatar's head.
  let crownTopFrac = 0;
  let crownBotFrac = 1;
  let crownWidthFrac = 1;
  if (isSegmented && kind === 'beanie' && spans.maxRowOpaque > 0) {
    let peakY = 0;
    for (let y = 0; y < h; y++) {
      if (spans.rowOpaque[y] === spans.maxRowOpaque) {
        peakY = y;
        break;
      }
    }
    const denseThresh = spans.maxRowOpaque * 0.50;
    let cTop = peakY;
    let gap = 0;
    for (let y = peakY - 1; y >= 0; y--) {
      if (spans.rowOpaque[y] >= denseThresh) {
        cTop = y;
        gap = 0;
      } else {
        gap++;
        if (gap > Math.max(2, Math.round(h * 0.03))) break;
      }
    }
    let cBot = peakY;
    gap = 0;
    for (let y = peakY + 1; y < h; y++) {
      if (spans.rowOpaque[y] >= denseThresh) {
        cBot = y;
        gap = 0;
      } else {
        gap++;
        if (gap > Math.max(2, Math.round(h * 0.03))) break;
      }
    }
    let crownW = 0;
    for (let y = cTop; y <= cBot; y++) {
      if (spans.width[y] > crownW) crownW = spans.width[y];
    }
    if (crownW > 0 && cBot > cTop) {
      crownTopFrac = cTop / Math.max(1, h);
      crownBotFrac = (cBot + 1) / Math.max(1, h);
      crownWidthFrac = Math.max(0.55, Math.min(1, crownW / Math.max(1, w)));
    }
  }

  return {
    isSegmented,
    rollDeg,
    hasDownwardVisor,
    ySeam,
    seamRatio: ySeam / Math.max(1, h),
    isSideProfile,
    maxW,
    fillRatio,
    crownTopFrac,
    crownBotFrac,
    crownWidthFrac,
  };
}

function stripWhiteBorderBackdropIfOpaque(data, w, h) {
  const n = w * h;
  if (n < 64) return false;
  let borderCount = 0;
  let whiteBorderCount = 0;
  let transparentCount = 0;
  const isNeutralWhite = (p) => (
    data[p + 3] > 220 &&
    data[p] >= 234 &&
    data[p + 1] >= 234 &&
    data[p + 2] >= 234 &&
    Math.max(data[p], data[p + 1], data[p + 2]) - Math.min(data[p], data[p + 1], data[p + 2]) <= 18
  );
  for (let x = 0; x < w; x++) {
    for (const y of [0, h - 1]) {
      borderCount++;
      const p = (y * w + x) * 4;
      if (data[p + 3] < 40) transparentCount++;
      else if (isNeutralWhite(p)) whiteBorderCount++;
    }
  }
  for (let y = 1; y < h - 1; y++) {
    for (const x of [0, w - 1]) {
      borderCount++;
      const p = (y * w + x) * 4;
      if (data[p + 3] < 40) transparentCount++;
      else if (isNeutralWhite(p)) whiteBorderCount++;
    }
  }
  // Only run on non-transparent product photos resting on a bright neutral white backdrop
  if (transparentCount > borderCount * 0.10 || whiteBorderCount < borderCount * 0.80) {
    return false;
  }

  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  const tryPush = (idx) => {
    if (visited[idx]) return;
    if (!isNeutralWhite(idx * 4)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };
  for (let x = 0; x < w; x++) {
    tryPush(x);
    tryPush((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    tryPush(y * w);
    tryPush(y * w + (w - 1));
  }
  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) tryPush(idx - 1);
    if (x + 1 < w) tryPush(idx + 1);
    if (y > 0) tryPush(idx - w);
    if (y + 1 < h) tryPush(idx + w);
  }
  const removedFrac = tail / n;
  if (removedFrac < 0.08 || removedFrac > 0.88) return false;
  for (let i = 0; i < tail; i++) {
    data[queue[i] * 4 + 3] = 0;
  }
  return true;
}

function cropRgbaTight(srcCanvas, alphaThreshold = 35) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let fringeModified = stripWhiteBorderBackdropIfOpaque(data, w, h);

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const p = (rowOff + x) * 4;
      let a = data[p + 3];
      if (a > 0 && a < 90 && data[p] > 218 && data[p + 1] > 218 && data[p + 2] > 218) {
        a = 0;
        data[p + 3] = 0;
        fringeModified = true;
      }
      if (a > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (fringeModified) {
    ctx.putImageData(imgData, 0, 0);
  }
  if (maxX < minX || maxY < minY) return null;

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = cropW;
  cropCanvas.height = cropH;
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
  if (!cropCtx) return null;
  cropCtx.drawImage(srcCanvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
  const cropData = cropCtx.getImageData(0, 0, cropW, cropH).data;
  const alpha = new Uint8ClampedArray(cropW * cropH);
  for (let i = 0; i < cropW * cropH; i++) {
    alpha[i] = cropData[i * 4 + 3];
  }
  return { canvas: cropCanvas, alpha, w: cropW, h: cropH };
}

function rotateCanvasUpright(cropCanvas, rollDeg) {
  const cw = cropCanvas.width;
  const ch = cropCanvas.height;
  const rad = (-rollDeg * Math.PI) / 180;
  const diag = Math.ceil(Math.hypot(cw, ch)) + 4;
  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = diag;
  rotCanvas.height = diag;
  const rctx = rotCanvas.getContext('2d', { willReadFrequently: true });
  if (!rctx) return null;
  rctx.save();
  rctx.translate(diag * 0.5, diag * 0.5);
  rctx.rotate(rad);
  rctx.drawImage(cropCanvas, -cw * 0.5, -ch * 0.5);
  rctx.restore();
  return cropRgbaTight(rotCanvas, 35);
}

/**
 * Re-projects an overhead/flat-lay baseball or flat cap onto a front-worn perspective:
 * - Crown rows (`0..ySeam`) stay crisp and upright (preserving logos and embroidery)
 *   with a slight natural temple perspective pinch near the brow edge.
 * - Downward-pointing visor (`ySeam..h-1`) is pitch-foreshortened into an arched
 *   front brow brim (~24% of crown height) with subtle under-bill depth contrast.
 */
function renderFrontPitchedCapCanvas(cropCanvas, alpha, w, h, ySeam) {
  const crownH = Math.max(12, ySeam);
  const visorSrcH = Math.max(4, h - 1 - ySeam);
  const outW = Math.max(32, w);
  // Overhead flat-lay caps show deeper back-to-front crown depth; pitch upper dome gently to front view
  const crownOutH = Math.min(crownH, Math.max(14, Math.round(outW * 0.58)));
  const visorOutH = Math.max(7, Math.round(crownOutH * 0.21));
  const outH = crownOutH + visorOutH;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!octx) return cropCanvas;

  // 1. Project upright crown (`0..ySeam`) onto front view with arched brow contour
  //    Compress upper/rear dome slightly more than lower front logo panel so emblems stay crisp
  const crownCurveLift = Math.max(1.5, crownOutH * 0.045);
  const colSlices = Math.min(48, Math.max(16, Math.round(outW / 3)));
  const sliceW = outW / colSlices;
  const splitSrcY = Math.round(crownH * 0.42);
  const splitOutY = Math.round(crownOutH * 0.36);

  for (let c = 0; c < colSlices; c++) {
    const sx0 = (c / colSlices) * outW;
    const sw = Math.max(1, sliceW + 0.6);
    const u = (c + 0.5) / colSlices; // 0..1 left..right
    const archOffset = Math.sin(u * Math.PI) * crownCurveLift; // brow center curves gently upward in front view

    // Upper dome band (soft pitch foreshortening)
    octx.drawImage(
      cropCanvas,
      sx0, 0, sw, splitSrcY,
      sx0, 0, sw, splitOutY
    );
    // Lower front emblem panel (preserved upright above brow arch)
    octx.drawImage(
      cropCanvas,
      sx0, splitSrcY, sw, Math.max(2, crownH - splitSrcY),
      sx0, splitOutY, sw, Math.max(2, crownOutH - splitOutY - archOffset)
    );

    // 2. Foreshortened arched front visor strip (`ySeam..h-1` compressed & arched over brow)
    const syV0 = ySeam;
    const dyV0 = Math.max(1, crownOutH - archOffset - 1);
    const edgeDrop = (1 - Math.sin(u * Math.PI)) * (visorOutH * 0.24);
    const stripVisorH = Math.max(3, visorOutH * (1 - 0.15 * Math.pow(Math.abs(u - 0.5) * 2, 2)));
    octx.drawImage(
      cropCanvas,
      sx0, syV0, sw, visorSrcH,
      sx0, dyV0 + edgeDrop * 0.25, sw, stripVisorH
    );
  }

  // Subtle under-bill cast gradient along compressed visor so it reads as projecting forward
  const grad = octx.createLinearGradient(0, Math.max(0, crownOutH - crownCurveLift), 0, outH);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.12)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.04)');
  octx.save();
  octx.globalCompositeOperation = 'source-atop';
  octx.fillStyle = grad;
  octx.fillRect(0, Math.max(0, crownOutH - crownCurveLift - 1), outW, outH - Math.max(0, crownOutH - crownCurveLift - 1));
  octx.restore();

  // Final tight crop to eliminate any leftover transparent rim around arched visor
  return cropRgbaTight(outCanvas, 20)?.canvas || outCanvas;
}

/**
 * Re-projects a triangular or square flat-lay bandana / folded headband onto a crisp
 * front-view 2D crown skull dome (or curved forehead strip for `headband`) using
 * strictly opaque interior pixels so corner cutouts never leak white edges.
 */
function renderCrownBandanaCanvas(cropCanvas, alpha, w, h, kind) {
  if (!cropCanvas || !alpha || w < 10 || h < 10) return cropCanvas;
  const spans = scanAlphaSpans(alpha, w, h, 45);
  const maxW = Math.max(1, spans.maxW);
  const fillRatio = spans.opaqueCount / Math.max(1, w * h);

  let topSum = 0;
  let topCnt = 0;
  let botSum = 0;
  let botCnt = 0;
  for (let y = 0; y < Math.max(1, Math.floor(h * 0.30)); y++) {
    if (spans.width[y] > 0) { topSum += spans.width[y]; topCnt++; }
  }
  for (let y = Math.floor(h * 0.65); y < h; y++) {
    if (spans.width[y] > 0) { botSum += spans.width[y]; botCnt++; }
  }
  const wTop = topCnt > 0 ? topSum / topCnt : maxW;
  const wBot = botCnt > 0 ? botSum / botCnt : 0;

  if (kind === 'bandana') {
    const isFlatTriangle = wTop > wBot * 1.15 || wBot < maxW * 0.58 || fillRatio < 0.72;
    if (!isFlatTriangle) return cropCanvas;

    const srcCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) return cropCanvas;
    const srcImg = srcCtx.getImageData(0, 0, w, h).data;

    const outW = Math.min(320, Math.max(160, w));
    const outH = Math.round(outW * 0.54);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const octx = outCanvas.getContext('2d', { willReadFrequently: true });
    if (!octx) return cropCanvas;

    const outImg = octx.createImageData(outW, outH);
    const out = outImg.data;
    const validRows = [];
    for (let y = 0; y < h; y++) {
      if (spans.width[y] >= maxW * 0.28) validRows.push(y);
    }
    const ySrcStart = validRows.length > 0 ? validRows[0] : 0;
    const ySrcEnd = validRows.length > 0 ? validRows[validRows.length - 1] : h - 1;
    const ySpan = Math.max(1, ySrcEnd - ySrcStart);

    for (let ox = 0; ox < outW; ox++) {
      const u = (ox + 0.5) / outW; // 0..1 left..right temple
      const xc = (u - 0.5) * 2; // -1..1
      const yTopCurve = outH * (0.04 + 0.34 * Math.pow(Math.abs(xc), 1.85));
      const yBotCurve = outH * (0.94 + 0.05 * (1 - Math.sin(u * Math.PI)));
      const bandH = Math.max(2, yBotCurve - yTopCurve);
      // Slight temple cylinder darkening + folded brow crease around ~72% height
      const cylShade = 1.0 - 0.18 * Math.pow(Math.abs(xc), 1.7);

      for (let oy = Math.floor(yTopCurve); oy <= Math.min(outH - 1, Math.ceil(yBotCurve)); oy++) {
        if (oy < 0 || oy >= outH) continue;
        const vNorm = Math.max(0, Math.min(1, (oy - yTopCurve) / bandH));
        // Soft edge AA at top dome and bottom brow hem
        const dEdge = Math.min(oy - yTopCurve, yBotCurve - oy);
        const edgeAlpha = dEdge < 1.3 ? Math.max(0, Math.min(1, dEdge / 1.3)) : 1;

        // Map upper dome from widest opaque core (`0..0.72` of height), avoiding tip narrowing at bottom
        const syFloat = ySrcStart + vNorm * ySpan * 0.72;
        const sy = Math.max(0, Math.min(h - 1, Math.round(syFloat)));
        const rowL = spans.left[sy] >= 0 ? spans.left[sy] : 0;
        const rowR = spans.right[sy] >= 0 ? spans.right[sy] : w - 1;
        const rowW = Math.max(1, rowR - rowL + 1);
        const inset = Math.max(1, rowW * 0.045);
        const sx = Math.max(0, Math.min(w - 1, Math.round(rowL + inset + u * Math.max(1, rowW - 2 * inset))));
        const sp = (sy * w + sx) * 4;
        const dp = (oy * outW + ox) * 4;

        const creaseShade = 1.0 - 0.12 * Math.exp(-Math.pow((vNorm - 0.72) / 0.06, 2));
        const shade = cylShade * creaseShade;
        out[dp] = Math.round(srcImg[sp] * shade);
        out[dp + 1] = Math.round(srcImg[sp + 1] * shade);
        out[dp + 2] = Math.round(srcImg[sp + 2] * shade);
        out[dp + 3] = Math.round(Math.min(255, Math.max(180, srcImg[sp + 3])) * edgeAlpha);
      }
    }
    octx.putImageData(outImg, 0, 0);
    return cropRgbaTight(outCanvas, 20)?.canvas || outCanvas;
  }

  if (kind === 'headband' && h / w > 0.42) {
    const srcCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) return cropCanvas;
    const srcImg = srcCtx.getImageData(0, 0, w, h).data;

    const outW = Math.min(320, Math.max(160, w));
    const outH = Math.round(outW * 0.28);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const octx = outCanvas.getContext('2d', { willReadFrequently: true });
    if (!octx) return cropCanvas;

    const outImg = octx.createImageData(outW, outH);
    const out = outImg.data;
    const midYStart = Math.floor(h * 0.12);
    const midYEnd = Math.min(h - 1, Math.ceil(h * 0.48));
    const midYSpan = Math.max(1, midYEnd - midYStart);

    for (let ox = 0; ox < outW; ox++) {
      const u = (ox + 0.5) / outW;
      const xc = (u - 0.5) * 2;
      const bowY = outH * (0.14 * (1 - Math.sin(u * Math.PI)));
      const yTopCurve = Math.max(0, bowY + 1);
      const yBotCurve = Math.min(outH - 1, yTopCurve + outH * 0.76);
      const bandH = Math.max(2, yBotCurve - yTopCurve);
      const cylShade = 1.0 - 0.16 * Math.pow(Math.abs(xc), 1.6);

      for (let oy = Math.floor(yTopCurve); oy <= Math.ceil(yBotCurve); oy++) {
        if (oy < 0 || oy >= outH) continue;
        const vNorm = Math.max(0, Math.min(1, (oy - yTopCurve) / bandH));
        const dEdge = Math.min(oy - yTopCurve, yBotCurve - oy);
        const edgeAlpha = dEdge < 1.2 ? Math.max(0, Math.min(1, dEdge / 1.2)) : 1;

        const sy = Math.max(0, Math.min(h - 1, Math.round(midYStart + vNorm * midYSpan)));
        const rowL = spans.left[sy] >= 0 ? spans.left[sy] : 0;
        const rowR = spans.right[sy] >= 0 ? spans.right[sy] : w - 1;
        const rowW = Math.max(1, rowR - rowL + 1);
        const inset = Math.max(1, rowW * 0.045);
        const sx = Math.max(0, Math.min(w - 1, Math.round(rowL + inset + u * Math.max(1, rowW - 2 * inset))));
        const sp = (sy * w + sx) * 4;
        const dp = (oy * outW + ox) * 4;

        const pleatShade = 1.0 - 0.07 * Math.abs(Math.sin(vNorm * Math.PI * 2.5));
        const shade = cylShade * pleatShade;
        out[dp] = Math.round(srcImg[sp] * shade);
        out[dp + 1] = Math.round(srcImg[sp + 1] * shade);
        out[dp + 2] = Math.round(srcImg[sp + 2] * shade);
        out[dp + 3] = Math.round(Math.min(255, Math.max(180, srcImg[sp + 3])) * edgeAlpha);
      }
    }
    octx.putImageData(outImg, 0, 0);
    return cropRgbaTight(outCanvas, 20)?.canvas || outCanvas;
  }

  return cropCanvas;
}

/**
 * Fits any 2D headwear item onto `liveAnatomy` (`200 x 450` SVG space):
 *  - Proportional skull sizing (~18.8% for baseball caps vs old 32-34% oversize)
 *  - Upright leveling for tilted hat photos
 *  - Front-view visor pitch foreshortening for overhead flat-lay caps so
 *    eyebrows, eyes, nose, and face stay strictly uncovered.
 */
export function fitHeadwearForAvatar2D(garment, loadedImg = null, liveAnatomy = null, options = {}) {
  const anatomy = liveAnatomy || getDefaultAvatarFitterGeometry('female');
  const W = 200;
  const H = anatomy.viewBoxHeight || 450;
  const isMale = Boolean(anatomy.isMale);
  let kind = classifyHeadwear2D(garment);
  const bandanaStyle = options?.bandanaStyle;
  if ((kind === 'bandana' || kind === 'headband') && (bandanaStyle === 'folded' || bandanaStyle === 'full')) {
    kind = bandanaStyle === 'folded' ? 'headband' : 'bandana';
  }
  const spec = HEADWEAR_SPEC[kind] || HEADWEAR_SPEC.baseball_cap;

  const yHeadTop = Number.isFinite(anatomy.yHeadTop) ? anatomy.yHeadTop : 52;
  const yChin = Number.isFinite(anatomy.yChin) ? anatomy.yChin : (yHeadTop + 47);
  const headH = Math.max(24, yChin - yHeadTop);
  const templeW = headH * (isMale ? 0.695 : 0.675);
  const cx = typeof anatomy.centerXAtY === 'function'
    ? anatomy.centerXAtY(yHeadTop + headH * 0.25)
    : (anatomy.X0 || 100);

  const imgW = loadedImg ? (loadedImg.naturalWidth || loadedImg.width || 0) : 0;
  const imgH = loadedImg ? (loadedImg.naturalHeight || loadedImg.height || 0) : 0;
  const srcUrl = garment?.clean_image_url || garment?.image_url || garment?.imageUrl || garment?.url || '';
  const loadedImgSrc = loadedImg ? String(loadedImg.currentSrc || loadedImg.src || '') : '';
  const cacheKey = `v4::${srcUrl}::${loadedImgSrc}::${isMale ? 'M' : 'F'}::${kind}::${yHeadTop.toFixed(1)}::${yChin.toFixed(1)}::${cx.toFixed(1)}::${imgW}x${imgH}`;
  if (fittedHeadwear2DCache.has(cacheKey)) {
    return fittedHeadwear2DCache.get(cacheKey);
  }

  let canvas = null;
  let rollDeg = 0;
  let foreshortenedVisor = false;
  let seamRatio = 1;
  let isSideProfile = false;
  let isSegmentedCutout = false;
  let crownBotFrac = 1;
  let crownWidthFrac = 1;
  let naturalAspect = spec.targetCrownFrac / (spec.wFactor * 0.70);

  if (loadedImg && imgW >= 16 && imgH >= 16 && typeof document !== 'undefined') {
    try {
      const maxDim = 512;
      const scale = Math.min(1, maxDim / Math.max(imgW, imgH));
      const sw = Math.max(8, Math.round(imgW * scale));
      const sh = Math.max(8, Math.round(imgH * scale));
      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = sw;
      srcCanvas.height = sh;
      const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
      if (sctx) {
        sctx.drawImage(loadedImg, 0, 0, sw, sh);
        let cropped = cropRgbaTight(srcCanvas, 35);
        if (cropped && cropped.w >= 10 && cropped.h >= 10) {
          let analysis = analyzeHeadwearContour(cropped.alpha, cropped.w, cropped.h, kind);
          if (Math.abs(analysis.rollDeg) >= 3.5) {
            rollDeg = analysis.rollDeg;
            const upright = rotateCanvasUpright(cropped.canvas, rollDeg);
            if (upright && upright.w >= 10 && upright.h >= 10) {
              cropped = upright;
              analysis = analyzeHeadwearContour(cropped.alpha, cropped.w, cropped.h, kind);
            }
          }
          isSideProfile = analysis.isSideProfile;
          seamRatio = analysis.seamRatio;
          isSegmentedCutout = Boolean(analysis.isSegmented);
          if (kind === 'beanie' && isSegmentedCutout) {
            crownBotFrac = Number.isFinite(analysis.crownBotFrac) ? analysis.crownBotFrac : 1;
            crownWidthFrac = Number.isFinite(analysis.crownWidthFrac) ? analysis.crownWidthFrac : 1;
          }
          if (analysis.hasDownwardVisor) {
            canvas = renderFrontPitchedCapCanvas(cropped.canvas, cropped.alpha, cropped.w, cropped.h, analysis.ySeam);
            foreshortenedVisor = true;
          } else if (kind === 'bandana' || kind === 'headband') {
            canvas = renderCrownBandanaCanvas(cropped.canvas, cropped.alpha, cropped.w, cropped.h, kind);
          } else {
            canvas = cropped.canvas;
          }
          if (canvas && canvas.width > 0 && canvas.height > 0) {
            naturalAspect = canvas.height / canvas.width;
          }
        }
      }
    } catch {
      // CORS-tainted external URL or canvas unsupported -> fall through to proportional box only
      canvas = null;
    }
  }

  // Compute exact anatomical box in `200 x H` SVG space keeping face & eyes uncovered
  const widthAdjust = isSideProfile && (kind === 'baseball_cap' || kind === 'flat_cap') ? 1.16 : 1.0;
  let targetW = templeW * spec.wFactor * widthAdjust;
  const topY = yHeadTop + headH * spec.topFrac;
  const maxBotY = yHeadTop + headH * spec.maxBotFrac;
  const maxBoxH = Math.max(headH * 0.22, maxBotY - topY);

  let targetH = Math.min(maxBoxH, targetW * naturalAspect);
  let anchorBotY = kind === 'kippah'
    ? Math.min(maxBotY, topY + targetH)
    : maxBotY;
  let finalTopY = Math.max(2, anchorBotY - targetH);

  if (kind === 'beanie' && isSegmentedCutout && canvas && canvas.width > 0 && canvas.height > 0) {
    // Size the beanie so the actual knit crown matches head templeW, letting top pom-poms
    // extend above yHeadTop and hanging earflap cords/tassels drape below the brow cuff line.
    targetW = (templeW * spec.wFactor) / Math.max(0.55, crownWidthFrac);
    const maxBeanieH = headH * 1.65;
    targetH = Math.min(maxBeanieH, targetW * naturalAspect);
    if (targetW * naturalAspect > maxBeanieH * 1.02) {
      targetW = Math.max(templeW * 0.92, targetH / naturalAspect);
    }
    const cuffYInBox = Math.max(0.35, Math.min(1.0, crownBotFrac)) * targetH;
    finalTopY = Math.max(1, maxBotY - cuffYInBox);
    anchorBotY = finalTopY + targetH;
  } else if (kind === 'beanie' && !canvas && loadedImg && imgW >= 16 && imgH >= 16 && imgH / imgW > 1.05) {
    // CORS-tainted fallback for tall pom-pom / tassel beanies: preserve full skull width
    const imgAspect = Math.min(2.2, imgH / imgW);
    targetH = Math.min(headH * 1.35, targetW * imgAspect);
    finalTopY = Math.max(1, maxBotY - targetH * 0.72);
    anchorBotY = finalTopY + targetH;
  } else if (canvas && canvas.width > 0 && canvas.height > 0 && targetW * naturalAspect > maxBoxH * 1.02) {
    // If an unsegmented photo is very tall relative to skull envelope, constrain width so aspect stays intact
    targetH = maxBoxH;
    targetW = Math.max(templeW * 0.72, Math.min(targetW, targetH / naturalAspect));
    anchorBotY = kind === 'kippah' ? Math.min(maxBotY, topY + targetH) : maxBotY;
    finalTopY = Math.max(2, anchorBotY - targetH);
  }

  const box = {
    x: Number((cx - targetW * 0.5).toFixed(2)),
    y: Number(finalTopY.toFixed(2)),
    width: Number(targetW.toFixed(2)),
    height: Number(targetH.toFixed(2)),
    leftPct: `${((cx / W) * 100).toFixed(2)}%`,
    topPct: `${((finalTopY / H) * 100).toFixed(2)}%`,
    widthPct: `${((targetW / W) * 100).toFixed(2)}%`,
    heightPct: `${((targetH / H) * 100).toFixed(2)}%`,
  };

  const result = {
    canvas,
    box,
    meta: {
      kind,
      rollDeg: Number(rollDeg.toFixed(2)),
      seamRatio: Number(seamRatio.toFixed(3)),
      foreshortenedVisor,
      isSideProfile,
    },
  };

  if (srcUrl && (canvas || !loadedImg)) {
    if (fittedHeadwear2DCache.size > 80) fittedHeadwear2DCache.clear();
    fittedHeadwear2DCache.set(cacheKey, result);
  }
  return result;
}


