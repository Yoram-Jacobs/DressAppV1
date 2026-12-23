import {
  resolveGarmentLength,
  extractApparelSilhouetteProfile,
  resolveBottomPhotoLength,
} from './garmentLengthProfile.js';
import { buildUnicodeTermRegex, hasUnicodeTerm } from './unicodeMatch.js';

/**
 * Silhouette-driven garment shells
 * --------------------------------
 * Instead of wrapping a photo around a generic cylinder (which discards sleeves,
 * pant legs and every other part of the real silhouette) the garment is rebuilt
 * from its own cut-out:
 *
 *   • The alpha channel of the (background-removed) photo is scanned row by row.
 *   • Every grid row is split into horizontal runs (torso, each sleeve, each leg)
 *     with sub-cell accurate left/right ends, so the shell meets the photographed
 *     outline exactly (no staircase edges).
 *   • Each run is inflated into an elliptical cross-section whose depth follows the
 *     avatar's body profile (torso slice / leg slice), so the garment keeps the
 *     photographed silhouette AND hugs the avatar's point cloud.
 *   • Strict Anatomical Anchors:
 *       - Tops, outerwear, and full-body dresses (except strapless) are strictly
 *         anchored to the avatar's shoulder contour (cannot go lower or higher).
 *       - Bottoms are anchored to the waist and to the crotch (pants leg split
 *         can never go higher than the crotch line).
 *   • A front sheet carries the front photo; a back sheet carries the back photo of
 *     the item group when available (otherwise a clean detail-damped back synthesis).
 *
 * The functions here are pure (no DOM / canvas) so they can be unit-tested.
 * A "run" is [a, b]: left / right boundary of fabric in grid-column units.
 */

/** Chooses a grid resolution that gives roughly square cells. */
export function chooseGridResolution(aspect, ny = 104) {
  const nx = Math.max(28, Math.min(112, Math.round(ny * aspect)));
  return { nx, ny };
}

/** Converts a (nx+1)x(ny+1) vertex mask into integer runs (cell-centred boundaries). */
export function rowRuns(mask, nx, j, minLen = 2) {
  const vw = nx + 1;
  const runs = [];
  let s = -1;
  for (let i = 0; i <= vw; i++) {
    const on = i < vw && mask[j * vw + i] === 1;
    if (on && s < 0) s = i;
    if (!on && s >= 0) {
      const e = i - 1;
      if (e - s + 1 >= minLen) runs.push([s - 0.5, e + 0.5]);
      s = -1;
    }
  }
  return runs;
}

/** Downsamples an alpha channel to a (nx+1) x (ny+1) vertex mask. */
export function resampleAlphaMask(alpha, w, h, nx, ny, threshold = 110) {
  const vw = nx + 1;
  const vh = ny + 1;
  const out = new Uint8Array(vw * vh);
  for (let j = 0; j < vh; j++) {
    const y = Math.min(h - 1, Math.max(0, Math.round((j / ny) * (h - 1))));
    for (let i = 0; i < vw; i++) {
      const x = Math.min(w - 1, Math.max(0, Math.round((i / nx) * (w - 1))));
      out[j * vw + i] = alpha[y * w + x] >= threshold ? 1 : 0;
    }
  }
  return out;
}

/**
 * Sub-cell accurate runs of fabric for every grid row, measured on the full
 * resolution alpha channel. Returns runsByRow[j] = [[a, b], ...] in grid columns.
 */
export function extractRowRuns(alpha, w, h, nx, ny, threshold = 110) {
  const runsByRow = [];
  const minRunPx = Math.max(2, (w / nx) * 1.4);
  for (let j = 0; j <= ny; j++) {
    const y = Math.min(h - 1, Math.max(0, Math.round((j / ny) * (h - 1))));
    const row = y * w;
    const px = [];
    let s = -1;
    for (let x = 0; x <= w; x++) {
      const on = x < w && alpha[row + x] >= threshold;
      if (on && s < 0) s = x;
      if (!on && s >= 0) {
        px.push([s, x - 1]);
        s = -1;
      }
    }
    // Merge runs separated by tiny anti-aliasing pinholes (<= 1.2% width)
    // without merging the top of the pant crotch split!
    const merged = [];
    px.forEach((r) => {
      const last = merged[merged.length - 1];
      if (last && r[0] - last[1] <= 2) last[1] = r[1];
      else merged.push([r[0], r[1]]);
    });
    let rowGridRuns = merged
      .filter(([x0, x1]) => x1 - x0 + 1 >= minRunPx)
      .map(([x0, x1]) => [
        clamp((x0 / (w - 1)) * nx, 0, nx),
        clamp(((x1 + 1) / (w - 1)) * nx, 0, nx),
      ]);
    if (rowGridRuns.length > 1) {
      const maxRunW = Math.max(...rowGridRuns.map(([a, b]) => b - a));
      if (maxRunW >= 0.25 * nx) {
        rowGridRuns = rowGridRuns.filter(([a, b]) => (b - a) >= Math.max(2.0, 0.05 * nx));
      }
    }
    runsByRow.push(rowGridRuns);
  }

  // Vertical bridge across dropped interior rows (e.g. horizontal creases, graphics, or alpha dropouts)
  let firstFabric = 0;
  while (firstFabric <= ny && (!runsByRow[firstFabric] || !runsByRow[firstFabric].length)) firstFabric++;
  let lastFabric = ny;
  while (lastFabric >= 0 && (!runsByRow[lastFabric] || !runsByRow[lastFabric].length)) lastFabric--;

  for (let j = firstFabric + 1; j < lastFabric; j++) {
    if (!runsByRow[j] || runsByRow[j].length === 0) {
      let prevJ = j - 1;
      while (prevJ >= firstFabric && (!runsByRow[prevJ] || !runsByRow[prevJ].length)) prevJ--;
      let nextJ = j + 1;
      while (nextJ <= lastFabric && (!runsByRow[nextJ] || !runsByRow[nextJ].length)) nextJ++;

      const maxBridgeGap = Math.max(16, Math.floor(ny * 0.25));
      if (prevJ >= firstFabric && nextJ <= lastFabric && (nextJ - prevJ) <= maxBridgeGap) {
        const t = (j - prevJ) / (nextJ - prevJ);
        const prevRuns = runsByRow[prevJ];
        const nextRuns = runsByRow[nextJ];
        if (prevRuns.length === nextRuns.length) {
          runsByRow[j] = prevRuns.map((r, k) => [
            r[0] * (1 - t) + nextRuns[k][0] * t,
            r[1] * (1 - t) + nextRuns[k][1] * t,
          ]);
        } else {
          const minA = Math.min(...prevRuns.map((r) => r[0])) * (1 - t) + Math.min(...nextRuns.map((r) => r[0])) * t;
          const maxB = Math.max(...prevRuns.map((r) => r[1])) * (1 - t) + Math.max(...nextRuns.map((r) => r[1])) * t;
          runsByRow[j] = [[minA, maxB]];
        }
      }
    }
  }

  return runsByRow;
}

function percentile(values, p) {
  if (!values.length) return 1;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))));
  return sorted[idx];
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
const RE_BOTTOM_MINI_SHORTS = buildUnicodeTermRegex([
  'hot pants', 'hotpants', 'micro short', 'micro shorts', 'mini short', 'mini shorts',
  'brief', 'briefs', 'thong', 'bikini', 'bikini bottom',
  'קצרצר', 'קצרצרים', 'ביקיני', 'תחתונים',
  'ميكرو شورت', 'بكيني', 'كلوت',
  'biquini', 'braguita', 'culotte corta', 'slip', 'mini-short', 'tangas',
  'трусы', 'бикини', 'плавки', 'мини-шорты',
  '比基尼', '超短裤', '三角裤', 'ビキニ', 'ショートパンツ', '비키니', '핫팬츠',
]);

const RE_BOTTOM_BERMUDA = buildUnicodeTermRegex([
  'bermuda', 'knee', 'knee-high', 'knee_length', 'knee-length',
  'ברמודה', 'עד הברך', 'ברך', 'שורטס ברך',
  'برمودا', 'للركبة',
  'bermudas', 'rodilla', 'genou', 'knie', 'ginocchio', 'joelho',
  'бермуды', 'до колена', 'бриджи',
  '百慕大', '五分裤', '及膝裤', 'バミューダ', 'ハーフパンツ', '버뮤다',
]);

const RE_BOTTOM_SHORTS = buildUnicodeTermRegex([
  'short', 'shorts', 'trunk', 'trunks', 'boxer', 'boxers', 'swim_short', 'swim short',
  'שורט', 'שורטס', 'קצרים', 'קצר', 'מכנסי ים', 'מכנסי_ים', 'בוקסר', 'מכנסיים קצרים', 'מכנס קצר',
  'شورت', 'شورتات', 'قصير',
  'pantalón corto', 'pantalones cortos', 'calzones', 'bañador',
  'short de bain', 'caleçon', 'kurze hose', 'kurz', 'pantaloncini', 'bermuda', 'korte broek',
  'шорты', 'трусы-боксеры', 'короткие шорты',
  '短裤', '热裤', 'ビーチパンツ', 'ショーパン', '반바지', '쇼츠',
]);

const RE_BOTTOM_CAPRI = buildUnicodeTermRegex([
  'capri', 'cropped', 'culotte', 'culottes', '3/4', '7/8', 'seven_eighths', 'ankle pant', 'ankle pants',
  'קפרי', 'שבע שמיניות', 'שלושת רבעי', 'שבע_שמיניות', 'מכנסיים קרופ', 'קרסול',
  'كابري', 'قصير', 'بنطال قصير',
  'capri', 'pirata', 'tobillero', 'corsaire', 'pantacourt', 'dreiviertel', 'knöchellang',
  'pinocchietto', 'calça capri', 'driekwart',
  'капри', 'укороченные', 'кюлоты', 'бриджи',
  '七分裤', '九分裤', '阔腿七分', 'クロップド', 'カプリ', 'ガウチョ', '크롭', '카프리', '칠부',
]);

const RE_BOTTOM_FULL_PANTS = buildUnicodeTermRegex([
  'pants', 'pant', 'trousers', 'trouser', 'chino', 'chinos', 'jean', 'jeans', 'slacks', 'sweatpants', 'jogger', 'joggers', 'leggings',
  'dhoti', 'salwar', 'shalwar', 'churidar',
  'pantalon', 'pantalón', 'pantalones', 'vaqueros', 'pantaloni', 'calça', 'calças', 'hose', 'broek', 'spijkerbroek',
  'מכנס', 'מכנסי', 'מכנסיים', "ג'ינס", 'ג׳ינס', 'דגמ"ח', 'דגמ״ח', 'דגמח', 'צ\'ינו', 'טרנינג', 'טייץ',
  'بنطال', 'بنطلون', 'جينز', 'سروال',
  'брюки', 'штаны', 'джинсы', 'леггинсы', 'джоггеры', 'спортивные штаны',
  '长裤', '裤子', '牛仔裤', '休闲裤', '西裤', '打底裤',
  'パンツ', 'ズボン', 'ジーンズ', 'デニム', 'レギンス',
  '바지', '팬츠', '청바지', '진', '트레이닝복', '레깅스',
]);

export function resolveBottomLength({
  garment = null,
  garmentText = '',
  aspect = 0.55,
  isMale = false,
  isSkirt = false,
  shellMask = null,
  silhouetteProfile = null,
} = {}) {
  const g = garment || {};
  const metaText = `${g.length || ''} ${g.bottom_length || ''} ${g.item_length || ''} ${g.metadata?.length || ''} ${garmentText}`.toLowerCase();

  if (isSkirt) {
    return resolveGarmentLength({
      garment: g,
      garmentText,
      slot: 'bottom',
      isSkirt: true,
      shellMask,
      silhouetteProfile,
      aspect,
      isMale,
    });
  }

  // 1. Image-first waist-anchored cutout measurement BEFORE text presets whenever shellMask is valid
  const prof = silhouetteProfile || (shellMask ? extractApparelSilhouetteProfile({
    shellMask,
    aspect,
    rawSlot: 'bottom',
    isSkirt: false,
    garment: g,
    garmentText,
  }) : null);
  const ratio = Number.isFinite(prof?.bottomHeightToWaistRatio)
    ? prof.bottomHeightToWaistRatio
    : prof?.heightToWaistRatio;
  if (prof && Number.isFinite(ratio) && ratio > 0.35) {
    return resolveBottomPhotoLength(ratio, isMale, false);
  }

  // 2. Bottoms text keyword fallback (pants, shorts, culottes, etc.) when no valid cutout is present
  const isMiniShorts = hasUnicodeTerm(metaText, RE_BOTTOM_MINI_SHORTS);
  const isBermudaOrKnee = hasUnicodeTerm(metaText, RE_BOTTOM_BERMUDA);
  const isShortsText = hasUnicodeTerm(metaText, RE_BOTTOM_SHORTS);
  const isCapriOr78 = hasUnicodeTerm(metaText, RE_BOTTOM_CAPRI);
  const isFullPantsExplicit = hasUnicodeTerm(metaText, RE_BOTTOM_FULL_PANTS);

  let lengthType = 'full';
  let source = 'keyword';
  if (isMiniShorts) {
    lengthType = 'mini_shorts';
  } else if (isBermudaOrKnee) {
    lengthType = 'bermuda';
  } else if (isShortsText) {
    // If aspect is tall (< 0.75), might be longer bermuda, otherwise standard shorts
    lengthType = aspect < 0.88 ? 'bermuda' : 'shorts';
  } else if (isCapriOr78) {
    lengthType = 'capri';
  } else if (isFullPantsExplicit) {
    // Explicit pants/trousers/chinos must stay full-length even if the cutout photo has spread legs or wide framing!
    lengthType = 'full';
  } else {
    source = 'aspect';
    // Physical cutout aspect ratio fallback (only when no explicit pants/shorts keywords exist):
    // Full trousers: aspect ~ 0.35..0.58
    // Capri / 7/8: aspect ~ 0.58..0.72
    // Bermuda / Knee-length: aspect ~ 0.72..0.90
    // Shorts: aspect >= 0.90
    if (aspect >= 1.05) {
      lengthType = 'shorts';
    } else if (aspect >= 0.72) {
      lengthType = 'bermuda';
    } else if (aspect >= 0.58) {
      lengthType = 'capri';
    } else {
      lengthType = 'full';
    }
  }

  const yBottomMap = {
    mini_shorts: isMale ? 0.72 : 0.68,
    shorts: isMale ? 0.60 : 0.56,
    bermuda: isMale ? 0.48 : 0.44, // Right at / just around knee (e.g. cargo shorts)
    capri: isMale ? 0.32 : 0.28,   // 7/8 length / mid calf
    full: isMale ? 0.11 : 0.10,    // Ankle length
  };

  return { lengthType, yBottom: yBottomMap[lengthType], source };
}

const VALID_FITS = new Set(['slim', 'regular', 'loose', 'oversized', 'flared']);
const FIT_ALIASES = {
  'slim-fit': 'slim',
  slim_fit: 'slim',
  slimfit: 'slim',
  skinny: 'slim',
  fitted: 'slim',
  tight: 'slim',
  bodycon: 'slim',
  compression: 'slim',
  pencil: 'slim',
  'צמוד': 'slim',
  'סקיני': 'slim',
  'regular-fit': 'regular',
  regular_fit: 'regular',
  classic: 'regular',
  straight: 'regular',
  tailored: 'regular',
  standard: 'regular',
  'רגיל': 'regular',
  'קלאסי': 'regular',
  'loose-fit': 'loose',
  loose_fit: 'loose',
  relaxed: 'loose',
  'wide-leg': 'loose',
  wide_leg: 'loose',
  wide: 'loose',
  boyfriend: 'loose',
  cargo: 'loose',
  'רפוי': 'loose',
  'רחב': 'loose',
  oversize: 'oversized',
  baggy: 'oversized',
  boxy: 'oversized',
  slouchy: 'oversized',
  'אוברסייז': 'oversized',
  'באגי': 'oversized',
  flare: 'flared',
  'a-line': 'flared',
  a_line: 'flared',
  aline: 'flared',
  peplum: 'flared',
  bootcut: 'flared',
  skater: 'flared',
  'מתרחב': 'flared',
};

function normalizeFitValue(raw) {
  if (!raw) return null;
  const s = String(raw).trim().toLowerCase();
  if (VALID_FITS.has(s)) return s;
  return FIT_ALIASES[s] || null;
}

/**
 * Analyzes and detects a garment's fit ('slim' | 'regular' | 'loose' | 'oversized' | 'flared')
 * and returns anchor-locked 3D draping parameters.
 *
 * Common Anchoring Invariant Across All Fits:
 *   • Tops / Outerwear / Full-Body (`top`, `outerwear`, `dress`):
 *     Anchored strictly to the avatar's shoulders and neckline (`anchorType: 'shoulders_neckline'`).
 *   • Bottoms (`bottom` — pants, jeans, shorts, skirts):
 *     Anchored strictly to the avatar's waistline (`anchorType: 'waistline'`).
 */
export function analyzeGarmentFit({
  garment = null,
  rawSlot = 'top',
  garmentText = '',
  shellMask = null,
  isSkirt = false,
} = {}) {
  const isBottomSlot = rawSlot === 'bottom';
  const anchorType = isBottomSlot ? 'waistline' : 'shoulders_neckline';

  const rawItem = garment?.rawItem || garment || {};
  const explicitFit = normalizeFitValue(garment?.fit || rawItem?.fit);

  const subCat = String(rawItem?.sub_category || garment?.sub_category || '').toLowerCase();
  const itemType = String(rawItem?.item_type || garment?.item_type || '').toLowerCase();
  const matStr = String(rawItem?.material || garment?.material || '').toLowerCase();
  const fabrics = Array.isArray(rawItem?.fabric_materials)
    ? rawItem.fabric_materials
    : (Array.isArray(garment?.fabric_materials) ? garment.fabric_materials : []);

  let spandexPct = 0;
  const fabricNames = [];
  for (const f of fabrics) {
    if (f && typeof f === 'object' && f.name) {
      const fn = String(f.name).toLowerCase();
      fabricNames.push(fn);
      if (fn.includes('spandex') || fn.includes('elastane') || fn.includes('lycra')) {
        spandexPct += Number(f.pct) || 0;
      }
    } else if (typeof f === 'string') {
      fabricNames.push(f.toLowerCase());
    }
  }

  const fullText = `${garmentText} ${subCat} ${itemType} ${matStr} ${fabricNames.join(' ')}`.toLowerCase();
  const has = (...words) => words.some((w) => fullText.includes(w));

  // 1. Material elasticity & stiffness analysis
  const isHighStretchMaterial =
    spandexPct >= 6 ||
    has('spandex', 'elastane', 'lycra', 'ribbed', 'compression', 'bodycon', 'לייקרה', 'אלסטן', 'ריב');
  const isStructuredMaterial = has(
    'denim', 'leather', 'suede', 'wool', 'tweed', 'corduroy', 'canvas', 'linen', 'fleece',
    "ג'ינס", 'עור', 'זמש', 'צמר', 'פשתן', 'פליז', 'קורדורוי'
  );

  // 2. 2D Cutout Contour Analysis relative to the anatomical anchor (shoulders/neckline or waistline)
  let contourFit = null;
  let contourRatio = null;
  const runsByRow = shellMask?.runsByRow;
  const nx = shellMask?.nx || 0;
  const ny = shellMask?.ny || 0;
  if (Array.isArray(runsByRow) && runsByRow.length > 8 && nx > 8 && ny > 8) {
    let jTop = 0;
    while (jTop < runsByRow.length && (!runsByRow[jTop] || !runsByRow[jTop].length)) jTop++;
    let jBot = runsByRow.length - 1;
    while (jBot >= 0 && (!runsByRow[jBot] || !runsByRow[jBot].length)) jBot--;
    const hRows = Math.max(1, jBot - jTop);
    const colMid = nx * 0.5;

    const spanInBand = (f0, f1, centralTrunkOnly = false, q = 0.50) => {
      const r0 = Math.min(jBot, Math.max(jTop, Math.round(jTop + f0 * hRows)));
      const r1 = Math.min(jBot, Math.max(r0, Math.round(jTop + f1 * hRows)));
      const widths = [];
      for (let j = r0; j <= r1; j++) {
        const runs = runsByRow[j];
        if (!runs || !runs.length) continue;
        if (centralTrunkOnly) {
          let best = runs[0];
          let bestD = Math.abs((best[0] + best[1]) * 0.5 - colMid);
          for (let k = 1; k < runs.length; k++) {
            const d = Math.abs((runs[k][0] + runs[k][1]) * 0.5 - colMid);
            if (d < bestD) {
              bestD = d;
              best = runs[k];
            }
          }
          widths.push(Math.max(0, best[1] - best[0]));
        } else {
          let minA = Infinity;
          let maxB = -Infinity;
          for (let k = 0; k < runs.length; k++) {
            if (runs[k][0] < minA) minA = runs[k][0];
            if (runs[k][1] > maxB) maxB = runs[k][1];
          }
          if (maxB > minA) widths.push(maxB - minA);
        }
      }
      return widths.length ? percentile(widths, q) : 0;
    };

    if (anchorType === 'shoulders_neckline') {
      const wShoulder = spanInBand(0.08, 0.18, false);
      const wWaist = spanInBand(0.44, 0.64, true);
      const wHem = spanInBand(0.80, 0.94, true);
      if (wShoulder > 2 && wWaist > 2) {
        const waistToShoulder = wWaist / wShoulder;
        const hemToWaist = wHem > 2 ? wHem / wWaist : 1.0;
        contourRatio = waistToShoulder;
        if (hemToWaist >= 1.18) contourFit = 'flared';
        else if (waistToShoulder <= 0.72) contourFit = 'slim';
        else if (waistToShoulder >= 0.96) contourFit = 'oversized';
        else if (waistToShoulder >= 0.86) contourFit = 'loose';
        else contourFit = 'regular';
      }
    } else {
      // Bottoms: anchored at waistline
      const wWaist = spanInBand(0.0, 0.14, false, 0.75);
      const wHemSpan = spanInBand(0.74, 0.92, false, 0.50);
      if (wWaist > 2 && wHemSpan > 2) {
        if (isSkirt) {
          const hemToWaist = wHemSpan / wWaist;
          contourRatio = hemToWaist;
          if (hemToWaist >= 1.20) contourFit = 'flared';
          else if (hemToWaist <= 1.04) contourFit = 'slim';
          else if (hemToWaist >= 1.14) contourFit = 'loose';
          else contourFit = 'regular';
        } else {
          const r0 = Math.min(jBot, Math.max(jTop, Math.round(jTop + 0.68 * hRows)));
          const r1 = Math.min(jBot, Math.max(r0, Math.round(jTop + 0.88 * hRows)));
          const legWidths = [];
          for (let j = r0; j <= r1; j++) {
            const runs = runsByRow[j];
            if (!runs || !runs.length) continue;
            if (runs.length >= 2) {
              const sorted = [...runs].sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]));
              legWidths.push(0.5 * ((sorted[0][1] - sorted[0][0]) + (sorted[1][1] - sorted[1][0])));
            } else {
              legWidths.push(0.48 * (runs[0][1] - runs[0][0]));
            }
          }
          const wLeg = legWidths.length ? percentile(legWidths, 0.50) : wHemSpan * 0.48;
          const legToHalfWaist = wLeg / Math.max(1, 0.5 * wWaist);
          contourRatio = legToHalfWaist;
          if (legToHalfWaist <= 0.58) contourFit = 'slim';
          else if (legToHalfWaist >= 1.05) contourFit = 'oversized';
          else if (legToHalfWaist >= 0.96) contourFit = 'loose';
          else contourFit = 'regular';
        }
      }
    }
  }

  // 3. Keyword + Material + Explicit Vision Fit + Contour synthesis
  const isFlaredKw = has(
    'trench', 'a-line', 'aline', 'flared', 'flare', 'peplum', 'skater', 'ball gown',
    'bootcut', 'bell-bottom', 'pleated skirt', 'circle skirt',
    'טרנץ', 'גזרת a', 'מתרחב', 'פפלום', 'קפלים'
  );
  const isOversizedKw = has(
    'oversized', 'oversize', 'baggy', 'boxy', 'slouchy', 'poncho', 'cape', 'shawl', 'hip-hop', 'parachute',
    'אוברסייז', 'באגי', "פונצ'ו", 'שכמייה'
  );
  const isLooseKw = has(
    'loose', 'relaxed', 'wide-leg', 'wide leg', 'wide', 'palazzo', 'boyfriend', 'mom jeans', 'cargo',
    'kaftan', 'caftan', 'galabiya', 'galabiye', 'jalabiya', 'abaya', 'thobe', 'djellaba', 'kimono',
    'sweatpants', 'jogger', 'hoodie', 'sweatshirt', 'kurta', 'tunic',
    'רחב', 'רפוי', 'דגמ"ח', 'דגמח', 'כפתן', 'גלבייה', 'גלביה', 'עבאיה', "קפוצ'ון", 'סווטשירט', 'טרנינג', 'טוניקה', 'קורטה'
  );
  const isSlimKw = has(
    'slim', 'skinny', 'fitted', 'tight', 'bodycon', 'compression', 'legging', 'biker short',
    'pencil skirt', 'pencil', 'sheath', 'corset', 'bustier', 'singlet', 'camisole', 'tank',
    'צמוד', 'סקיני', 'טייץ', 'עיפרון', 'גופייה', 'גופיה', 'מחוך'
  );

  let fit = 'regular';
  if (isFlaredKw) {
    fit = 'flared';
  } else if (isOversizedKw) {
    fit = 'oversized';
  } else if (isLooseKw) {
    fit = 'loose';
  } else if (isSlimKw || (isHighStretchMaterial && !isStructuredMaterial && rawSlot !== 'outerwear')) {
    fit = 'slim';
  } else if (explicitFit) {
    if (explicitFit === 'regular' && contourFit && contourFit !== 'regular') {
      fit = contourFit;
    } else {
      fit = explicitFit;
    }
  } else if (contourFit) {
    fit = contourFit;
  } else if (rawSlot === 'outerwear') {
    fit = 'regular';
  }

  const profiles = {
    slim: {
      fit: 'slim',
      anchorType,
      bodyConformity: 1.0,
      radialEase: 0.0015,
      lateralEase: 0.0015,
      flareRate: 0.0,
      sleeveEase: 0.001,
      templateWidthScale: 0.94,
      templateDepthScale: 0.94,
      isWideOrLoose: false,
    },
    regular: {
      fit: 'regular',
      anchorType,
      bodyConformity: isStructuredMaterial ? 0.42 : 0.55,
      radialEase: isStructuredMaterial ? 0.010 : 0.007,
      lateralEase: isStructuredMaterial ? 0.010 : 0.008,
      flareRate: 0.0,
      sleeveEase: 0.005,
      templateWidthScale: 1.0,
      templateDepthScale: 1.0,
      isWideOrLoose: false,
    },
    loose: {
      fit: 'loose',
      anchorType,
      bodyConformity: 0.15,
      radialEase: 0.018,
      lateralEase: 0.022,
      flareRate: 0.05,
      sleeveEase: 0.012,
      templateWidthScale: 1.10,
      templateDepthScale: 1.08,
      isWideOrLoose: true,
    },
    oversized: {
      fit: 'oversized',
      anchorType,
      bodyConformity: 0.0,
      radialEase: 0.028,
      lateralEase: 0.035,
      flareRate: 0.08,
      sleeveEase: 0.020,
      templateWidthScale: 1.18,
      templateDepthScale: 1.15,
      isWideOrLoose: true,
    },
    flared: {
      fit: 'flared',
      anchorType,
      bodyConformity: 0.85,
      radialEase: 0.008,
      lateralEase: 0.010,
      flareRate: rawSlot === 'outerwear' ? 0.38 : 0.32,
      sleeveEase: 0.006,
      templateWidthScale: 1.04,
      templateDepthScale: 1.04,
      isWideOrLoose: true,
    },
  };

  return {
    ...(profiles[fit] || profiles.regular),
    contourRatio,
    isHighStretchMaterial,
    isStructuredMaterial,
  };
}

/**
 * Multilingual POV angle matchers covering all 13 DressApp locales
 * (`ar`, `de`, `en`, `es`, `fr`, `he`, `hi`, `it`, `ja`, `nl`, `pt`, `ru`, `zh`) plus `ko`.
 */
const ANGLE_FRONT_RE = buildUnicodeTermRegex([
  // en
  'front', 'front view', 'frontView',
  // he
  'חזית', 'קדימה', 'לפנים', 'מלפנים', 'מבט קדמי', 'מבט מלפנים',
  // ar
  'أمام', 'امام', 'أمامي', 'امامي', 'الأمام', 'الامام', 'عرض أمامي', 'من الأمام',
  // de
  'vorderseite', 'vorderansicht', 'vorne', 'frontansicht',
  // es
  'frente', 'delantero', 'delantera', 'delante', 'vista frontal', 'vista delantera',
  // fr
  'devant', 'face', 'avant', 'vue de face', 'vue de devant',
  // hi
  'सामने', 'आगे', 'फ्रंट', 'सामने का दृश्य',
  // it
  'fronte', 'davanti', 'anteriore', 'vista frontale',
  // ja
  '正面', '前面', '前側', 'フロント',
  // nl
  'voorkant', 'vooraanzicht', 'voorzijde',
  // pt
  'frente', 'dianteira', 'dianteiro', 'vista frontal',
  // ru
  'спереди', 'вид спереди', 'лицевая', 'фас',
  // zh
  '正面', '前面', '正视',
  // ko
  '정면', '앞', '앞면', '앞쪽',
]);

const ANGLE_BACK_RE = buildUnicodeTermRegex([
  // en
  'back', 'rear', 'behind', 'back view', 'rear view',
  // he
  'גב', 'אחור', 'מאחור', 'אחורי', 'אחורית', 'מהגב', 'מבט מאחור', 'מבט אחורי',
  // ar
  'خلف', 'خلفي', 'خلفية', 'وراء', 'عرض خلفي', 'من الخلف',
  // de
  'rückseite', 'rückansicht', 'rücken', 'hinten', 'von hinten',
  // es
  'espalda', 'atrás', 'atras', 'detrás', 'detras', 'trasero', 'trasera', 'dorso', 'vista trasera',
  // fr
  'dos', 'arrière', 'arriere', 'derrière', 'derriere', 'vue de dos', 'vue arrière',
  // hi
  'पीछे', 'पीठ', 'बैक', 'बैक व्यू', 'पिछला',
  // it
  'retro', 'dietro', 'schiena', 'posteriore', 'vista posteriore',
  // ja
  '背面', '後ろ', '後側', '真後ろ', 'バック',
  // nl
  'achterkant', 'achteraanzicht', 'achterzijde', 'achter', 'rug', 'van achter',
  // pt
  'costas', 'atrás', 'atras', 'traseiro', 'traseira', 'verso', 'vista traseira',
  // ru
  'сзади', 'вид сзади', 'задний', 'задняя', 'спина', 'спинка',
  // zh
  '背面', '后面', '后背', '背后', '背部', '后视图',
  // ko
  '뒤', '뒷면', '후면', '뒤쪽',
]);

const ANGLE_SIDE_CORE_RE = buildUnicodeTermRegex([
  // en
  'side', 'profile', 'side view', 'side profile',
  // he
  'צד', 'מהצד', 'צדי', 'פרופיל', 'מבט צד', 'מבט מהצד',
  // ar
  'جانب', 'جانبي', 'جانبية', 'عرض جانبي', 'بروفايل', 'بروفيل',
  // de
  'seite', 'seitenansicht', 'seitlich', 'profil',
  // es
  'lado', 'lateral', 'perfil', 'vista lateral', 'de lado',
  // fr
  'côté', 'cote', 'profil', 'latéral', 'latérale', 'laterale', 'vue de côté', 'vue de cote', 'vue de profil',
  // hi
  'साइड', 'साइड व्यू', 'प्रोफ़ाइल', 'प्रोफाइल', 'बगल', 'पार्श्व',
  // it
  'lato', 'laterale', 'profilo', 'vista laterale', 'di lato',
  // ja
  '側面', '横', '横向き', 'サイド', 'プロフィール',
  // nl
  'zijkant', 'zijaanzicht', 'zijde', 'opzij', 'profiel',
  // pt
  'lado', 'lateral', 'perfil', 'vista lateral', 'de lado',
  // ru
  'бок', 'сбоку', 'вид сбоку', 'боковой', 'боковая', 'профиль',
  // zh
  '侧面', '侧视', '侧边', '侧面照',
  // ko
  '옆', '옆면', '측면', '프로필',
]);

const ANGLE_LEFT_RE = buildUnicodeTermRegex([
  // en
  'left', 'lhs', 'left side', 'left view',
  // he
  'שמאל', 'שמאלי', 'שמאלית', 'צד שמאל',
  // ar
  'يسار', 'أيسر', 'ايسر', 'يسرى', 'الجانب الأيسر',
  // de
  'links', 'linke', 'linker', 'linke seite',
  // es
  'izquierda', 'izquierdo', 'lado izquierdo',
  // fr
  'gauche', 'côté gauche', 'cote gauche',
  // hi
  'बाएं', 'बाएँ', 'बायें', 'बायां', 'बायाँ',
  // it
  'sinistra', 'sinistro', 'lato sinistro',
  // ja
  '左', '左側', '左向き',
  // nl
  'links', 'linker', 'linkerkant',
  // pt
  'esquerda', 'esquerdo', 'lado esquerdo',
  // ru
  'слева', 'левый', 'левая', 'левая сторона',
  // zh
  '左', '左侧', '左边',
  // ko
  '왼쪽', '좌측',
]);

const ANGLE_RIGHT_RE = buildUnicodeTermRegex([
  // en
  'right', 'rhs', 'right side', 'right view',
  // he
  'ימין', 'ימני', 'ימנית', 'צד ימין',
  // ar
  'يمين', 'أيمن', 'ايمن', 'يمنى', 'الجانب الأيمن',
  // de
  'rechts', 'rechte', 'rechter', 'rechte seite',
  // es
  'derecha', 'derecho', 'lado derecho',
  // fr
  'droite', 'droit', 'côté droit', 'cote droit',
  // hi
  'दाएं', 'दाएँ', 'दायें', 'दायां', 'दायाँ',
  // it
  'destra', 'destro', 'lato destro',
  // ja
  '右', '右側', '右向き',
  // nl
  'rechts', 'rechter', 'rechterkant',
  // pt
  'direita', 'direito', 'lado direito',
  // ru
  'справа', 'правый', 'правая', 'правая сторона',
  // zh
  '右', '右侧', '右边',
  // ko
  '오른쪽', '우측',
]);

// Compound / unambiguous overhead camera phrases (safe even alongside garment titles like "Tank Top" or "上着")
const ANGLE_TOP_PHRASE_RE = buildUnicodeTermRegex([
  // en
  'top view', 'top angle', 'from top', 'from above', 'overhead', 'crown view', "bird's-eye", 'birds-eye',
  // he
  'למעלה', 'מלמעלה', 'מבט מלמעלה', 'מבט עליון', 'חלק עליון',
  // ar
  'أعلى', 'اعلى', 'من الأعلى', 'من الاعلى', 'عرض علوي', 'فوق',
  // de
  'draufsicht', 'von oben', 'oberseite', 'ansicht von oben',
  // es
  'desde arriba', 'vista superior', 'arriba', 'parte superior',
  // fr
  'vue de dessus', 'au-dessus', 'dessus',
  // hi
  'ऊपर से', 'टॉप व्यू', 'ऊपरी दृश्य', 'शीर्ष',
  // it
  "dall'alto", 'dall alto', "vista dall'alto", 'vista dall alto', 'vista superiore', 'sopra',
  // ja
  '上面', '上から', '真上', 'トップビュー',
  // nl
  'bovenaanzicht', 'bovenkant', 'van boven', 'bovenzijde',
  // pt
  'de cima', 'vista superior', 'por cima',
  // ru
  'сверху', 'вид сверху', 'верхний вид',
  // zh
  '上面', '顶部', '顶视', '俯视', '从上面',
  // ko
  '윗면', '위쪽', '위에서', '상단',
]);

// Standalone bare "top"-like tokens only count when the caption/field itself is purely that word (e.g. `top_image_url` -> "top")
const ANGLE_TOP_EXACT_RE = /^\s*(?:top|above|crown|עליון|טופ|oben|haut|cima|topo|boven|верх|ऊपर|टॉप|上|위)\s*$/iu;

function matchesTopHint(hint) {
  return Boolean(hint) && (hasUnicodeTerm(hint, ANGLE_TOP_PHRASE_RE) || ANGLE_TOP_EXACT_RE.test(hint));
}

function matchesSideHint(hint) {
  return Boolean(hint) && (hasUnicodeTerm(hint, ANGLE_SIDE_CORE_RE) || hasUnicodeTerm(hint, ANGLE_LEFT_RE) || hasUnicodeTerm(hint, ANGLE_RIGHT_RE));
}

function computeChromaticDistance(meanA, meanB) {
  const sumA = Math.max(15, meanA[0] + meanA[1] + meanA[2]);
  const sumB = Math.max(15, meanB[0] + meanB[1] + meanB[2]);
  const dr = meanA[0] / sumA - meanB[0] / sumB;
  const dg = meanA[1] / sumA - meanB[1] / sumB;
  const db = meanA[2] / sumA - meanB[2] / sumB;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Decides whether another item-group POV image is a plausible companion view of the host
 * garment across all 13+ supported DressApp languages: comparable silhouette proportions and
 * consistent color (allowing shadow-vs-sunlight shifts when an explicit angle caption is present).
 */
export function isConsistentView(frontStats, otherStats, hintText = '') {
  if (!frontStats || !otherStats) return false;
  const hint = String(hintText || '').trim().toLowerCase();
  const dr = frontStats.mean[0] - otherStats.mean[0];
  const dg = frontStats.mean[1] - otherStats.mean[1];
  const db = frontStats.mean[2] - otherStats.mean[2];
  const colorDist = Math.sqrt(dr * dr + dg * dg + db * db);
  const chromaDist = computeChromaticDistance(frontStats.mean, otherStats.mean);
  // Note: frontStats.area is a fraction in (0, 1], so use 1e-3 (not 1) as denominator floor!
  const areaRatio = otherStats.area / Math.max(1e-3, frontStats.area);
  const aspectRatio = otherStats.aspect / Math.max(1e-3, frontStats.aspect);
  const hasExplicitAngleHint =
    matchesSideHint(hint) ||
    hasUnicodeTerm(hint, ANGLE_BACK_RE) ||
    matchesTopHint(hint) ||
    hasUnicodeTerm(hint, ANGLE_FRONT_RE);
  // Dark shadowed cavities on front vs bright lit exterior on back/sides are allowed when an explicit angle
  // hint is present; unhinted standalone calls keep strict RGB colorDist < 72 to reject mismatched dark/light items.
  const colorOk = hasExplicitAngleHint
    ? (colorDist < 260 && chromaDist < 0.34)
    : colorDist < 72;
  const geomOk = hasExplicitAngleHint
    ? (areaRatio > 0.25 && areaRatio < 2.6 && aspectRatio > 0.28 && aspectRatio < 2.4)
    : (areaRatio > 0.48 && areaRatio < 2.1 && aspectRatio > 0.62 && aspectRatio < 1.55);
  return colorOk && geomOk;
}

/**
 * Classifies an additional item-group POV image as 'back', 'side', 'top', 'front', or null,
 * supporting angle captions in all 13 DressApp languages plus geometric silhouette fallback.
 * When `options.inItemGroup` is true (grouped closet item or explicit angle caption),
 * shadowed-front vs sunlit-back luminance shifts within the same neutral/beige fabric hue are allowed.
 */
export function classifyGroupView(frontStats, otherStats, hintText = '', options = {}) {
  if (!frontStats || !otherStats) return null;
  const hint = String(hintText || '').trim().toLowerCase();
  const dr = frontStats.mean[0] - otherStats.mean[0];
  const dg = frontStats.mean[1] - otherStats.mean[1];
  const db = frontStats.mean[2] - otherStats.mean[2];
  const colorDist = Math.sqrt(dr * dr + dg * dg + db * db);
  const chromaDist = computeChromaticDistance(frontStats.mean, otherStats.mean);

  const hasSideCoreHint = hasUnicodeTerm(hint, ANGLE_SIDE_CORE_RE);
  const hasSideDirHint = hasUnicodeTerm(hint, ANGLE_LEFT_RE) || hasUnicodeTerm(hint, ANGLE_RIGHT_RE);
  const hasBackHint = hasUnicodeTerm(hint, ANGLE_BACK_RE);
  const hasTopHint = matchesTopHint(hint);
  const hasFrontHint = hasUnicodeTerm(hint, ANGLE_FRONT_RE);
  const hasExplicitHint = hasSideCoreHint || hasSideDirHint || hasBackHint || hasTopHint || hasFrontHint;
  const inItemGroup = Boolean(options?.inItemGroup);

  if (hasExplicitHint || inItemGroup) {
    if (colorDist >= 265 && chromaDist >= 0.34) return null;
    if (inItemGroup && !hasExplicitHint && colorDist >= 195 && chromaDist >= 0.20) return null;
  } else if (colorDist >= 85) {
    return null;
  }

  if (hasTopHint) return 'top';
  if (hasSideCoreHint) return 'side';
  if (hasBackHint) return 'back';
  if (hasSideDirHint) return 'side';
  if (hasFrontHint) return 'front';

  const aspectRatio = otherStats.aspect / Math.max(1e-3, frontStats.aspect);
  const areaRatio = otherStats.area / Math.max(1e-3, frontStats.area);
  // Symmetric back silhouette vs narrower or skewed side profile
  if (aspectRatio >= 0.62 && aspectRatio <= 1.55 && areaRatio > 0.45 && areaRatio < 2.2) {
    return 'back';
  }
  if (aspectRatio >= 0.20 && aspectRatio < 0.62 && areaRatio > 0.25 && areaRatio < 1.8) {
    return 'side';
  }
  if (aspectRatio > 1.55 && aspectRatio <= 2.4 && areaRatio > 0.35 && areaRatio < 2.2) {
    return 'side';
  }
  return null;
}

/**
 * Determines whether a side-view image shows the garment facing/extending 'left' or 'right',
 * using localized caption hints across all DressApp languages first and horizontal centroid /
 * brim protrusion asymmetry as geometric fallback.
 */
export function classifySideOrientation(shellMask = null, hintText = '') {
  const hint = String(hintText || '').toLowerCase();
  if (hasUnicodeTerm(hint, ANGLE_LEFT_RE)) return 'left';
  if (hasUnicodeTerm(hint, ANGLE_RIGHT_RE)) return 'right';
  if (!shellMask || !shellMask.rows || !shellMask.width || !shellMask.height) return null;

  const { rows, width, height } = shellMask;
  // Compare lateral mass in lower vs upper half and weighted X centroid of foreground bounds:
  // If front brim/toe/flap juts to the left vs right relative to crown center, detect dominant side.
  let sumX = 0;
  let sumW = 0;
  let topSumX = 0;
  let topSumW = 0;
  let midSumX = 0;
  let midSumW = 0;
  for (let r = 0; r < height; r++) {
    const row = rows[r];
    if (!row || !row.valid) continue;
    const w = Math.max(0, row.right - row.left);
    const cx = 0.5 * (row.left + row.right);
    sumX += cx * w;
    sumW += w;
    const ny = r / Math.max(1, height - 1);
    if (ny < 0.38) {
      topSumX += cx * w;
      topSumW += w;
    } else if (ny >= 0.38 && ny <= 0.72) {
      midSumX += cx * w;
      midSumW += w;
    }
  }
  if (sumW <= 0) return null;
  const globalCx = (sumX / sumW) / Math.max(1, width - 1);
  if (topSumW > 0 && midSumW > 0) {
    const topCx = (topSumX / topSumW) / Math.max(1, width - 1);
    const midCx = (midSumX / midSumW) / Math.max(1, width - 1);
    const shift = midCx - topCx;
    if (Math.abs(shift) > 0.035) {
      return shift < 0 ? 'left' : 'right';
    }
  }
  if (Math.abs(globalCx - 0.5) > 0.04) {
    return globalCx < 0.5 ? 'left' : 'right';
  }
  return null;
}

/**
 * Classifies and assigns extra item-group candidates into unique angle buckets:
 * { back, leftSide, rightSide, top }.
 */
export function resolveGroupViews(frontStats, candidates = []) {
  const result = { back: null, leftSide: null, rightSide: null, top: null };
  if (!frontStats || !Array.isArray(candidates) || candidates.length === 0) return result;

  const unassignedSides = [];
  for (const cand of candidates) {
    if (!cand || !cand.stats) continue;
    const kind = classifyGroupView(frontStats, cand.stats, cand.hintText || '', { inItemGroup: true });
    if (kind === 'front') {
      // Explicit duplicate front angle must never hijack rear or lateral buckets
      continue;
    } else if (kind === 'top') {
      if (!result.top) result.top = cand;
    } else if (kind === 'back') {
      if (!result.back) {
        result.back = cand;
      } else {
        // Two symmetric non-front candidates: if no side exists yet, treat extra symmetric angle as side
        unassignedSides.push(cand);
      }
    } else if (kind === 'side') {
      const orient = classifySideOrientation(cand.shellMask, cand.hintText || '');
      if (orient === 'left' && !result.leftSide) {
        result.leftSide = cand;
      } else if (orient === 'right' && !result.rightSide) {
        result.rightSide = cand;
      } else {
        unassignedSides.push(cand);
      }
    } else if (!result.back && isConsistentView(frontStats, cand.stats, cand.hintText || '')) {
      result.back = cand;
    } else if (!result.leftSide || !result.rightSide) {
      // Grouped item sibling without clear aspect match: queue as side candidate if chromatic distance is plausible
      const chroma = computeChromaticDistance(frontStats.mean, cand.stats.mean);
      if (chroma < 0.28) {
        unassignedSides.push(cand);
      }
    }
  }

  for (const sideCand of unassignedSides) {
    const orient = classifySideOrientation(sideCand.shellMask, sideCand.hintText || '');
    if (orient === 'left' && !result.leftSide) {
      result.leftSide = sideCand;
    } else if (orient === 'right' && !result.rightSide) {
      result.rightSide = sideCand;
    } else if (!result.leftSide) {
      result.leftSide = sideCand;
    } else if (!result.rightSide) {
      result.rightSide = sideCand;
    } else if (!result.back) {
      result.back = sideCand;
    }
  }

  return result;
}

