import * as THREE from 'three';
import { resolveGarmentLength } from './garmentBuilder3D.js';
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

function smoothstep01(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Exact anatomical shoulder ridge height Y(x) measured from the male and female
 * 3D avatar meshes across the trapezius/clavicle/acromion span.
 * Follows natural human shoulder slope without robotic step-ledges or flat shelves.
 */
export function getAvatarShoulderRidgeY(absX, isMale = false) {
  const ax = Math.max(0, Number(absX) || 0);
  if (isMale) {
    if (ax <= 0.068) return 1.535;
    if (ax >= 0.220) {
      // Natural deltoid downward curvature beyond acromion tip
      const t = Math.min(1.0, (ax - 0.220) / 0.05);
      return 1.470 - 0.065 * t * t;
    }
    // Smooth anatomical slope across trapezius & clavicle (concave-to-convex S-curve)
    const t = (ax - 0.068) / (0.220 - 0.068);
    return 1.535 - 0.065 * (t * 0.90 + 0.10 * smoothstep01(t));
  }
  if (ax <= 0.058) return 1.435;
  if (ax >= 0.198) {
    // Natural deltoid downward curvature beyond acromion tip
    const t = Math.min(1.0, (ax - 0.198) / 0.05);
    return 1.375 - 0.060 * t * t;
  }
  const t = (ax - 0.058) / (0.198 - 0.058);
  return 1.435 - 0.060 * (t * 0.90 + 0.10 * smoothstep01(t));
}

/**
 * Piecewise linear interpolation across anatomical depth & contour profiles.
 */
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
      aspect,
      isMale,
    });
  }

  // Bottoms (pants, shorts, culottes, etc.) across all 13 languages with Unicode word boundaries
  const isMiniShorts = hasUnicodeTerm(metaText, RE_BOTTOM_MINI_SHORTS);
  const isBermudaOrKnee = hasUnicodeTerm(metaText, RE_BOTTOM_BERMUDA);
  const isShortsText = hasUnicodeTerm(metaText, RE_BOTTOM_SHORTS);
  const isCapriOr78 = hasUnicodeTerm(metaText, RE_BOTTOM_CAPRI);
  const isFullPantsExplicit = hasUnicodeTerm(metaText, RE_BOTTOM_FULL_PANTS);

  let lengthType = 'full';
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

  return { lengthType, yBottom: yBottomMap[lengthType] };
}

/**
 * Catalog photos show sleeves in all sorts of poses (arms raised, stretched out).
 * The avatar's arms hang down, so each sleeve is swung about the shoulder joint until
 * its cuff points along the avatar's arm. Torso vertices never move.
 * Operates in place on the vertex x / y arrays.
 */
export function retargetSleeves({ xs, ys, inside, vw, vh, isMale, layerOffset, getTorsoSlice }) {
  const yShoulder = isMale ? 1.48 : 1.42;
  const sh = getTorsoSlice(yShoulder, isMale);
  const pivotX = isMale ? 0.205 : 0.177;
  const pivotY = isMale ? 1.435 : 1.368;
  const target = isMale ? { x: 0.440, y: 1.00 } : { x: 0.410, y: 0.95 };
  const thetaTarget = Math.atan2(target.y - pivotY, target.x - pivotX);
  const applied = [];

  const yWrist = isMale ? 0.98 : 0.93;
  const yPelvisLimit = isMale ? 0.72 : 0.68;

  [-1, 1].forEach((side) => {
    let best = -1;
    let bestR = 0;
    for (let idx = 0; idx < vw * vh; idx++) {
      if (!inside[idx]) continue;
      const x = xs[idx] * side;
      const y = ys[idx];
      if (x <= 0 || y < yPelvisLimit) continue;
      const torso = getTorsoSlice(y, isMale);
      if (x <= torso.rx + layerOffset + 0.06) continue;
      const r = Math.hypot(x - pivotX, y - pivotY);
      if (r > bestR) {
        bestR = r;
        best = idx;
      }
    }
    if (best < 0 || bestR < 0.12) return;

    const thetaPhoto = Math.atan2(ys[best] - pivotY, xs[best] * side - pivotX);
    const phi = thetaTarget - thetaPhoto;
    if (thetaPhoto < -1.25 || Math.abs(phi) < 0.14 || Math.abs(phi) > 1.95) return;

    // Short sleeves (T-shirts, polos, cap sleeves with bestR <= 0.22m) already drape naturally
    // over the deltoid and must NOT be sheared into sharp angular sticks.
    // For mid and long sleeves (bestR > 0.22m), rotation smoothly scales with sleeve length.
    if (bestR <= 0.22) return;
    const sleeveLengthFactor = smoothstep01((bestR - 0.22) / 0.16);
    if (sleeveLengthFactor <= 0.02) return;
    const effectivePhi = phi * sleeveLengthFactor;
    const cos = Math.cos(effectivePhi);
    const sin = Math.sin(effectivePhi);

    const dirX = Math.cos(thetaPhoto);
    const dirY = Math.sin(thetaPhoto);

    for (let idx = 0; idx < vw * vh; idx++) {
      const x = xs[idx] * side;
      const y = ys[idx];
      if (x <= 0 || y < yPelvisLimit) continue;

      const dxp = x - pivotX;
      const dyp = y - pivotY;
      const distAlongArm = dxp * dirX + dyp * dirY;
      if (distAlongArm <= 0.012) continue;

      const torso = getTorsoSlice(y, isMale);
      const distFromTorso = x - (torso.rx + layerOffset);
      if (distFromTorso <= 0.005) continue;

      // Smooth C2 continuous blend along arm axis: entire tubular sleeve cross-section
      // rotates uniformly without tearing the armscye or crushing the inner underarm.
      const wArm = smoothstep01((distAlongArm - 0.012) / 0.055);
      const wTorso = smoothstep01(distFromTorso / 0.040);
      const w = wArm * wTorso;
      if (w <= 0) continue;

      const nx2 = pivotX + dxp * cos - dyp * sin;
      const ny2 = pivotY + dxp * sin + dyp * cos;
      xs[idx] = side * (x + (nx2 - x) * w);
      ys[idx] = y + (ny2 - y) * w;
    }
    applied.push({ side, phiDeg: (effectivePhi * 180) / Math.PI });
  });
  return applied;
}

/**
 * Detects the row index of the garment's shoulder line in the photographed silhouette.
 */
export function detectGarmentShoulderRow(runsByRow, nx, ny, dxUniform = 0.007) {
  if (!runsByRow || !runsByRow.length) return 0;
  const vh = ny + 1;
  const widths = new Float32Array(vh);
  for (let j = 0; j < vh; j++) {
    const runs = runsByRow[j];
    if (runs && runs.length) {
      let minA = Infinity;
      let maxB = -Infinity;
      for (let k = 0; k < runs.length; k++) {
        if (runs[k][0] < minA) minA = runs[k][0];
        if (runs[k][1] > maxB) maxB = runs[k][1];
      }
      widths[j] = Math.max(0, maxB - minA);
    }
  }

  const jStart = Math.floor(0.15 * ny);
  const jEnd = Math.floor(0.65 * ny);
  let wMax = 0;
  for (let j = jStart; j <= jEnd; j++) {
    if (widths[j] > wMax) wMax = widths[j];
  }
  if (wMax <= 0) return 0;

  let topMaxW = 0;
  const topRows = Math.max(1, Math.floor(0.08 * ny));
  for (let j = 0; j < topRows; j++) {
    if (widths[j] > topMaxW) topMaxW = widths[j];
  }
  const topWorldW = topMaxW * dxUniform;
  const topFrac = topMaxW / nx;
  const isNarrowHeadOrHanger = topWorldW <= 0.18 && topFrac <= 0.26;
  if (!isNarrowHeadOrHanger) {
    return 0;
  }

  const maxScan = Math.floor(0.55 * ny);
  for (let j = 0; j <= maxScan; j++) {
    if (widths[j] >= 0.68 * wMax) {
      return j;
    }
  }

  return 0;
}

/**
 * Builds the front and back sheets of a silhouette shell.
 */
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

export function buildSilhouetteShell({
  fitProfile = null,
  runsByRow: providedRuns = null,
  mask = null,
  nx,
  ny,
  aspect,
  slot,
  isMale = false,
  isSkirt = false,
  isStrapless = false,
  isWideOrLoose = false,
  isStandalone = false,
  hasOuterwear = false,
  yTop,
  yBottom,
  layerOffset = 0.02,
  fabricThickness = null,
  poseSleeves = true,
  sideProfile = null,
  getTorsoSlice,
  getLegSlice,
}) {
  const vw = nx + 1;
  const vh = ny + 1;
  const isBottom = slot === 'bottom' && !isSkirt;
  const isTopOrBody = slot === 'top' || slot === 'outerwear' || slot === 'dress';
  const yCrotchBody = isMale ? 0.86 : 0.82;
  const yShoulderAvatar = isMale ? 1.48 : 1.42;
  const yHeadTop = isMale ? 1.74 : 1.70;

  // 9-Layer Collision Protocol & Realistic Physical Waistline Thickness:
  // - Layer 1 (Base Top under Outerwear): +0.003m (3mm)
  // - Layer 3 (Bottoms / Skirts): +0.007m (7mm) below waist, <= 0.0018m (1.8mm) on the waistline
  // - Layer 4 (Mid-Layers / Standalone Top / Dress): +0.010m (10mm)
  // - Layer 7 (Outerwear - Cardigans / Jackets / Coats): +0.016m (16mm)
  const isOuterwear = slot === 'outerwear';
  const isInnerTopUnderOuterwear = slot === 'top' && hasOuterwear && !isStandalone;
  const effOffset = isStandalone
    ? layerOffset
    : isOuterwear
      ? Math.max(layerOffset || 0.016, 0.016)
      : isInnerTopUnderOuterwear
        ? 0.003
        : (isBottom || isSkirt)
          ? Math.max(layerOffset || 0.007, Number.isFinite(fabricThickness) ? clamp(fabricThickness, 0.0002, 0.0035) : 0.007)
          : Math.max(layerOffset || 0.010, Number.isFinite(fabricThickness) ? clamp(fabricThickness, 0.0002, 0.0035) : 0.010);
  const waistOffset = isStandalone
    ? layerOffset
    : Math.min(Number.isFinite(fabricThickness) ? clamp(fabricThickness, 0.0002, 0.0018) : 0.0018, 0.0018);

  // Enforce strict top anchor bounds:
  // - Bottoms / skirts are anchored to the avatar waist (isMale ? 1.08 : 1.05).
  // - Strapless tops/dresses sit at the bust/chest line (isMale ? 1.34 : 1.30).
  const effectiveYTop = isBottom || isSkirt
    ? (isMale ? 1.08 : 1.05)
    : (isTopOrBody && isStrapless ? Math.min(yTop, isMale ? 1.34 : 1.30) : yTop);
  const hWorld = Math.max(0.10, effectiveYTop - yBottom);

  // ── Row analysis & Detached Shard Pruning ──
  const runsByRow = [];
  let total = 0;
  let minCol = Infinity;
  let maxCol = -Infinity;
  for (let j = 0; j < vh; j++) {
    let runs = providedRuns
      ? (providedRuns[j] ? providedRuns[j].map((r) => [r[0], r[1]]) : [])
      : (mask ? rowRuns(mask, nx, j) : []);
    // Prune detached cutout shards / noise slivers so a stray side artifact is never
    // mistaken for a pant leg or stretched into a gray horizontal band across the garment.
    if (runs.length > 1) {
      const maxRunW = Math.max(...runs.map(([a, b]) => b - a));
      const minShardW = (isBottom || isSkirt)
        ? Math.max(2.5, Math.min(0.15 * nx, 0.42 * maxRunW))
        : (maxRunW >= 0.25 * nx ? Math.max(2.0, 0.05 * nx) : 0);
      if (minShardW > 0) {
        const filtered = runs.filter(([a, b]) => (b - a) >= minShardW);
        if (filtered.length > 0) runs = filtered;
      }
    }
    runsByRow.push(runs);
    runs.forEach(([a, b]) => {
      total += b - a;
      if (a < minCol) minCol = a;
      if (b > maxCol) maxCol = b;
    });
  }
  if (total < 120 || maxCol - minCol < 6) {
    return { ok: false, reason: 'mask_too_small' };
  }

  // Find the first and last rows that actually contain fabric
  let jFabricTop = 0;
  while (jFabricTop < vh && (!runsByRow[jFabricTop] || !runsByRow[jFabricTop].length)) jFabricTop++;
  let jFabricBottom = vh - 1;
  while (jFabricBottom >= 0 && (!runsByRow[jFabricBottom] || !runsByRow[jFabricBottom].length)) jFabricBottom--;
  const fabricHeight = Math.max(1, jFabricBottom - jFabricTop);
  const colMid = (minCol + maxCol) / 2;

  const resolvedFit = fitProfile || {
    fit: isWideOrLoose ? 'loose' : 'regular',
    anchorType: (slot === 'bottom' || isSkirt) ? 'waistline' : 'shoulders_neckline',
    bodyConformity: isWideOrLoose ? 0.15 : 0.55,
    radialEase: isWideOrLoose ? 0.018 : 0.0,
    lateralEase: isWideOrLoose ? 0.022 : 0.0,
    flareRate: slot === 'outerwear' ? 0.38 : 0.0,
    isWideOrLoose: Boolean(isWideOrLoose),
  };
  const fitMode = resolvedFit.fit || (isWideOrLoose ? 'loose' : 'regular');
  const bodyConformity = Number.isFinite(resolvedFit.bodyConformity)
    ? resolvedFit.bodyConformity
    : (isWideOrLoose ? 0.15 : 0.55);
  const fitRadialEase = Number.isFinite(resolvedFit.radialEase)
    ? resolvedFit.radialEase
    : (isWideOrLoose ? 0.018 : 0.007);
  const fitLateralEase = Number.isFinite(resolvedFit.lateralEase)
    ? resolvedFit.lateralEase
    : (isWideOrLoose ? 0.022 : 0.008);
  const fitFlareRate = Number.isFinite(resolvedFit.flareRate)
    ? resolvedFit.flareRate
    : (slot === 'outerwear' ? 0.38 : 0.0);
  const effectiveWideOrLoose = Boolean(isWideOrLoose || resolvedFit.isWideOrLoose);

  // Helper: validate that a row's runs represent two genuine left/right pant legs
  // rather than a single body span plus an edge shard or pocket flap.
  const getValidLegPair = (runs) => {
    if (!runs || runs.length < 2) return null;
    const sorted = [...runs]
      .sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))
      .slice(0, 2)
      .sort((p, q) => p[0] - q[0]);
    const w0 = sorted[0][1] - sorted[0][0];
    const w1 = sorted[1][1] - sorted[1][0];
    const minLegW = Math.max(3, 0.16 * nx);
    if (w0 < minLegW || w1 < minLegW) return null;
    if (Math.min(w0, w1) / Math.max(1e-3, Math.max(w0, w1)) < 0.48) return null;
    const gapCenter = (sorted[0][1] + sorted[1][0]) * 0.5;
    if (Math.abs(gapCenter - colMid) > 0.18 * nx) return null;
    return sorted;
  };

  // ── Bottoms: Strict Waist & Crotch Anchor Detection ──
  // Pants are anchored at the waist (jFabricTop -> effectiveYTop) and at the crotch (crotchRow -> yCrotchBody).
  // In no case can pants split into legs higher than the crotch line (yCrotchBody)!
  const isShortBottom = isBottom && hWorld <= 0.66;
  const anatomicalRiseFrac = clamp((effectiveYTop - yCrotchBody) / Math.max(0.12, hWorld), 0.16, 0.62);
  const pelvisSplitRow = jFabricTop + Math.max(2, Math.round(anatomicalRiseFrac * fabricHeight));
  let crotchRow = -1;
  if (isBottom) {
    const scanStart = Math.min(ny - 3, jFabricTop + Math.max(2, Math.floor(0.14 * fabricHeight)));
    const scanEnd = Math.min(ny - 3, jFabricTop + Math.floor((isShortBottom ? 0.90 : 0.56) * fabricHeight));
    for (let j = scanStart; j <= scanEnd; j++) {
      let stable = true;
      for (let k = 0; k < 3; k++) {
        if (!getValidLegPair(runsByRow[j + k])) {
          stable = false;
          break;
        }
      }
      if (stable) {
        crotchRow = j;
        break;
      }
    }
    const minCrotchRow = jFabricTop + Math.max(2, Math.round(0.16 * fabricHeight));
    const maxCrotchRow = jFabricTop + Math.max(4, Math.round((isShortBottom ? 0.92 : 0.55) * fabricHeight));
    if (crotchRow < 0) {
      crotchRow = pelvisSplitRow;
    } else if (isShortBottom) {
      crotchRow = clamp(Math.max(pelvisSplitRow, crotchRow), minCrotchRow, maxCrotchRow);
    } else {
      crotchRow = clamp(crotchRow, minCrotchRow, maxCrotchRow);
    }

    // Strictly unify any split runs ABOVE the crotch split row into a single continuous pelvis/thigh span [minA, maxB]
    // so bottoms NEVER split higher than the crotch line and never tear into triangles!
    const unifyLimitRow = Math.max(pelvisSplitRow, crotchRow);
    for (let j = jFabricTop; j < unifyLimitRow; j++) {
      const r = runsByRow[j];
      if (r && r.length > 1) {
        let rMin = Infinity;
        let rMax = -Infinity;
        for (let k = 0; k < r.length; k++) {
          if (r[k][0] < rMin) rMin = r[k][0];
          if (r[k][1] > rMax) rMax = r[k][1];
        }
        if (rMax > rMin) {
          runsByRow[j] = [[rMin, rMax]];
        }
      }
    }
  } else if (isSkirt) {
    // A skirt is a single continuous envelope from waist to hem
    for (let j = jFabricTop; j <= jFabricBottom; j++) {
      const r = runsByRow[j];
      if (r && r.length > 1) {
        let rMin = Infinity;
        let rMax = -Infinity;
        for (let k = 0; k < r.length; k++) {
          if (r[k][0] < rMin) rMin = r[k][0];
          if (r[k][1] > rMax) rMax = r[k][1];
        }
        if (rMax > rMin) {
          runsByRow[j] = [[rMin, rMax]];
        }
      }
    }
  }

  // Track first opaque row per column for waistband UV leveling and level arched/tabbed top waistband rows
  // Applies to BOTH pants/shorts (isBottom) and skirts (isSkirt) so cutout waistbands never create sawtooth teeth!
  const waistLevelLimitRow = isBottom
    ? crotchRow
    : (isSkirt ? Math.min(jFabricBottom, jFabricTop + Math.max(4, Math.floor(0.28 * fabricHeight))) : -1);
  let jFirstWaistCol = null;
  if ((isBottom || isSkirt) && !isStandalone && waistLevelLimitRow > jFabricTop) {
    const jWaistScanEnd = Math.min(waistLevelLimitRow - 1, jFabricTop + Math.max(2, Math.floor(0.14 * fabricHeight)));
    const waistWidths = [];
    for (let j = jFabricTop; j <= jWaistScanEnd; j++) {
      const r = runsByRow[j];
      if (r && r.length) waistWidths.push(r[0][1] - r[0][0]);
    }
    const maxWaistW = waistWidths.length ? Math.max(...waistWidths) : 0;
    let jWaistFull = jFabricTop;
    for (let j = jFabricTop; j <= jWaistScanEnd; j++) {
      const r = runsByRow[j];
      if (r && r.length && (r[0][1] - r[0][0]) >= 0.88 * maxWaistW) {
        jWaistFull = j;
        break;
      }
    }
    const fullRun = runsByRow[jWaistFull] && runsByRow[jWaistFull][0];
    if (fullRun && jWaistFull > jFabricTop) {
      const wMinA = fullRun[0];
      const wMaxB = fullRun[1];
      jFirstWaistCol = new Int32Array(vw).fill(jWaistFull);
      for (let i = 0; i < vw; i++) {
        for (let j = jFabricTop; j <= jWaistFull; j++) {
          const r = runsByRow[j];
          if (r && r.length && i >= r[0][0] && i <= r[0][1]) {
            jFirstWaistCol[i] = j;
            break;
          }
        }
      }
      for (let j = jFabricTop; j < jWaistFull; j++) {
        const r = runsByRow[j];
        if (r && r.length) {
          runsByRow[j] = [[Math.min(r[0][0], wMinA), Math.max(r[0][1], wMaxB)]];
        } else {
          runsByRow[j] = [[wMinA, wMaxB]];
        }
      }
    }
  }

  // ── Tops & Dresses: Continuous Torso & Waist Envelope Unification ──
  // For dresses, skirts, and tops below the bust line / armpits, the garment forms a single
  // continuous body sheath. Any interior transparency gap, wrinkle tear, or cutout artifact
  // must never slice holes or detach the torso into disconnected tubes.
  if (isTopOrBody) {
    const isDress = slot === 'dress';
    const isTop = slot === 'top';
    const torsoStartRow = jFabricTop + Math.max(2, Math.floor((isDress ? 0.22 : 0.30) * fabricHeight));
    for (let j = torsoStartRow; j <= jFabricBottom; j++) {
      const r = runsByRow[j];
      if (!r || r.length <= 1) continue;
      if (isDress) {
        // A dress below bust is strictly a single continuous body envelope
        let rMin = Infinity;
        let rMax = -Infinity;
        for (let k = 0; k < r.length; k++) {
          if (r[k][0] < rMin) rMin = r[k][0];
          if (r[k][1] > rMax) rMax = r[k][1];
        }
        if (rMax > rMin) runsByRow[j] = [[rMin, rMax]];
      } else {
        // For general tops: only bridge tiny interior pinhole tears within the torso (<= 2.5% width);
        // never bridge across empty armpit gaps between hanging sleeves and the chest!
        const merged = [];
        let cur = [r[0][0], r[0][1]];
        for (let k = 1; k < r.length; k++) {
          const gap = r[k][0] - cur[1];
          if (gap <= Math.max(1.5, 0.025 * nx)) {
            cur[1] = Math.max(cur[1], r[k][1]);
          } else {
            merged.push(cur);
            cur = [r[k][0], r[k][1]];
          }
        }
        merged.push(cur);
        runsByRow[j] = merged;
      }
    }
  }

  // Which vertices lie inside the fabric (for smoothing / cell selection)
  const inside = new Uint8Array(vw * vh);
  runsByRow.forEach((runs, j) => {
    runs.forEach(([a, b]) => {
      for (let i = Math.max(0, Math.ceil(a)); i <= Math.min(nx, Math.floor(b)); i++) inside[j * vw + i] = 1;
    });
  });

  // ── Horizontal scale & Shoulder line detection ──
  const dxUniform = (aspect * hWorld) / nx;

  const detectedShoulder = isTopOrBody && !isStrapless
    ? detectGarmentShoulderRow(runsByRow, nx, ny, dxUniform)
    : 0;
  const shoulderFrac = detectedShoulder / ny;
  const hasHoodOrHanger = !isStandalone && shoulderFrac >= 0.12;

  const rowY = (j) => {
    if (isBottom && crotchRow > jFabricTop) {
      // Strict Waist & Crotch Anchor Mapping for ALL bottoms (pants, capris, bermudas, shorts):
      // Waist (jFabricTop) anchors strictly to effectiveYTop.
      // Crotch split (crotchRow) anchors strictly to yCrotchBody (or yBottom if yBottom > yCrotchBody).
      // In no case can pants split or go higher than the crotch line!
      const effectiveCrotchY = Math.min(effectiveYTop - 0.04, Math.max(yBottom, yCrotchBody));
      if (j <= jFabricTop) return effectiveYTop;
      if (j <= crotchRow) {
        const yVal = effectiveYTop + (effectiveCrotchY - effectiveYTop) * ((j - jFabricTop) / Math.max(1, crotchRow - jFabricTop));
        return clamp(yVal, effectiveCrotchY, effectiveYTop);
      }
      const bRow = jFabricBottom > crotchRow ? jFabricBottom : ny;
      if (j >= bRow) return yBottom;
      const yLeg = effectiveCrotchY + (yBottom - effectiveCrotchY) * ((j - crotchRow) / Math.max(1, bRow - crotchRow));
      return Math.min(effectiveCrotchY, yLeg);
    }
    if (hasHoodOrHanger) {
      const torsoRows = Math.max(1, jFabricBottom - detectedShoulder);
      const bodyHeight = yShoulderAvatar - yBottom;
      if (j >= detectedShoulder) {
        return Math.max(yBottom, yShoulderAvatar - ((j - detectedShoulder) / torsoRows) * bodyHeight);
      }
      const theoreticalHeadHeight = (detectedShoulder / torsoRows) * bodyHeight;
      const headRoom = yHeadTop - yShoulderAvatar;
      const cHood = theoreticalHeadHeight > 1e-3 ? Math.min(1.0, headRoom / theoreticalHeadHeight) : 1.0;
      return yShoulderAvatar + ((detectedShoulder - j) / torsoRows) * bodyHeight * cHood;
    }
    if (isSkirt && jFabricBottom > jFabricTop) {
      if (j <= jFabricTop) return effectiveYTop;
      if (j >= jFabricBottom) return yBottom;
      return effectiveYTop - ((j - jFabricTop) / (jFabricBottom - jFabricTop)) * hWorld;
    }
    if (isTopOrBody && jFabricBottom > jFabricTop) {
      if (j <= jFabricTop) return effectiveYTop;
      if (j >= jFabricBottom) return yBottom;
      return effectiveYTop - ((j - jFabricTop) / (jFabricBottom - jFabricTop)) * hWorld;
    }
    return effectiveYTop - (j / ny) * hWorld;
  };

  const bodyHalfAt = (y) => {
    if (isBottom && y < yCrotchBody) {
      const leg = getLegSlice(y, isMale);
      return leg.cx + leg.r;
    }
    return getTorsoSlice(y, isMale).rx;
  };
  const ratios = [];
  for (let j = Math.floor(vh * 0.12); j < Math.floor(vh * 0.92); j++) {
    const runs = runsByRow[j];
    if (!runs.length) continue;
    let wCols = 0;
    runs.forEach(([a, b]) => { wCols += b - a; });
    const wWorld = wCols * dxUniform;
    const y = rowY(j);
    const target = 2 * (bodyHalfAt(y) + effOffset);
    if (wWorld > 1e-3) ratios.push(target / wWorld);
  }

  let waistCenterCol = colMid;
  let collarCenterCol = colMid;
  let spineCenterCol = colMid;
  let sWaistSkirt = 1.0;
  let sCorr;
  if (isStandalone) {
    sCorr = 1.0;
  } else if (isSkirt) {
    // ── Skirt Slicing: Align & scale top-hem slice with avatar's waist slice circumference (<= 2mm thick) ──
    const yWaist = effectiveYTop;
    const waistTorso = getTorsoSlice(yWaist, isMale);
    const reqWaistHalf = waistTorso.rx + waistOffset;

    const waistScanStart = jFabricTop;
    const waistScanEnd = Math.min(vh - 1, jFabricTop + Math.max(3, Math.floor(0.10 * fabricHeight)));
    const topWidths = [];
    const topCenters = [];
    for (let j = waistScanStart; j <= waistScanEnd; j++) {
      const runs = runsByRow[j];
      if (!runs || !runs.length) continue;
      let minA = Infinity, maxB = -Infinity;
      runs.forEach(([a, b]) => {
        if (a < minA) minA = a;
        if (b > maxB) maxB = b;
      });
      if (maxB > minA) {
        topWidths.push(maxB - minA);
        topCenters.push((minA + maxB) / 2);
      }
    }
    const waistCols = topWidths.length ? percentile(topWidths, 0.55) : nx * 0.4;
    waistCenterCol = topCenters.length ? percentile(topCenters, 0.50) : colMid;
    const waistHalfWorld = Math.max(1e-3, 0.5 * waistCols * dxUniform);
    const sWaist = reqWaistHalf / waistHalfWorld;
    sWaistSkirt = sWaist;
    sCorr = clamp(sWaist, 0.45, 2.20);
  } else if (isBottom) {
    // ── Bottom Slicing: Align & scale top-hem slice with avatar's waist slice circumference (<= 2mm thick) ──
    const waistTorso = getTorsoSlice(effectiveYTop, isMale);
    const reqWaistHalf = waistTorso.rx + waistOffset;
    const waistScanEnd = Math.min(vh - 1, jFabricTop + Math.max(2, Math.floor(0.12 * fabricHeight)));
    const topWidths = [];
    const topCenters = [];
    for (let j = jFabricTop; j <= waistScanEnd; j++) {
      const runs = runsByRow[j];
      if (!runs || !runs.length) continue;
      let minA = Infinity, maxB = -Infinity;
      runs.forEach(([a, b]) => {
        if (a < minA) minA = a;
        if (b > maxB) maxB = b;
      });
      if (maxB > minA) {
        topWidths.push(maxB - minA);
        topCenters.push((minA + maxB) / 2);
      }
    }
    const waistCols = topWidths.length ? percentile(topWidths, 0.60) : nx * 0.4;
    waistCenterCol = topCenters.length ? percentile(topCenters, 0.50) : colMid;
    const waistHalfWorld = Math.max(1e-3, 0.5 * waistCols * dxUniform);
    const sWaist = reqWaistHalf / waistHalfWorld;
    sCorr = clamp(sWaist, 0.55, 1.65);
  } else if (isTopOrBody) {
    // ── Top / Dress / Outerwear Slicing:
    // 1. Align the top's collar center with the avatar's neck center (x = 0).
    // 2. Align & scale the top's shoulder slices with the avatar's shoulder slice circumference.
    // 3. Keep the original silhouette and cut below the shoulders.
    const jTopAnchor = hasHoodOrHanger ? detectedShoulder : jFabricTop;
    const collarScanEnd = Math.min(vh - 1, jTopAnchor + Math.max(2, Math.floor(0.08 * fabricHeight)));
    const collarCenters = [];
    for (let j = jTopAnchor; j <= collarScanEnd; j++) {
      const runs = runsByRow[j];
      if (!runs || !runs.length) continue;
      let minA = Infinity, maxB = -Infinity;
      runs.forEach(([a, b]) => {
        if (a < minA) minA = a;
        if (b > maxB) maxB = b;
      });
      if (maxB > minA) collarCenters.push((minA + maxB) * 0.5);
    }
    collarCenterCol = collarCenters.length ? percentile(collarCenters, 0.50) : colMid;

    // Measure torso trunk width & center
    const trunkWidths = [];
    const trunkCenters = [];
    const tStart = Math.min(vh - 1, jTopAnchor + Math.floor(0.35 * fabricHeight));
    const tEnd = Math.min(vh - 1, jTopAnchor + Math.floor(0.75 * fabricHeight));
    for (let j = tStart; j <= tEnd; j++) {
      const runs = runsByRow[j];
      if (!runs || !runs.length) continue;
      let bestRun = runs[0];
      let bestDist = Math.abs((bestRun[0] + bestRun[1]) / 2 - colMid);
      for (let k = 1; k < runs.length; k++) {
        const d = Math.abs((runs[k][0] + runs[k][1]) / 2 - colMid);
        if (d < bestDist) {
          bestDist = d;
          bestRun = runs[k];
        }
      }
      trunkWidths.push(bestRun[1] - bestRun[0]);
      trunkCenters.push((bestRun[0] + bestRun[1]) * 0.5);
    }
    const trunkCols = trunkWidths.length ? percentile(trunkWidths, 0.50) : nx * 0.45;
    spineCenterCol = trunkCenters.length ? percentile(trunkCenters, 0.50) : colMid;

    // Measure shoulder slice width at the shoulder line (excluding outstretched sleeves)
    const shScanStart = Math.min(vh - 1, jTopAnchor + Math.max(1, Math.floor(0.06 * fabricHeight)));
    const shScanEnd = Math.min(vh - 1, jTopAnchor + Math.max(3, Math.floor(0.18 * fabricHeight)));
    const shWidths = [];
    for (let j = shScanStart; j <= shScanEnd; j++) {
      const runs = runsByRow[j];
      if (!runs || !runs.length) continue;
      let minA = Infinity, maxB = -Infinity;
      runs.forEach(([a, b]) => {
        if (a < minA) minA = a;
        if (b > maxB) maxB = b;
      });
      if (maxB > minA) shWidths.push(maxB - minA);
    }
    const rawShoulderCols = shWidths.length ? percentile(shWidths, 0.60) : trunkCols * 1.12;
    const shoulderCols = rawShoulderCols > trunkCols * 1.20
      ? clamp(rawShoulderCols * 0.78, trunkCols * 1.06, trunkCols * 1.18)
      : Math.max(rawShoulderCols, trunkCols * 1.04);

    const shTorso = getTorsoSlice(yShoulderAvatar, isMale);
    const reqShoulderHalf = shTorso.rx + effOffset;
    const shoulderHalfWorld = Math.max(1e-3, 0.5 * shoulderCols * dxUniform);
    const sShoulder = reqShoulderHalf / shoulderHalfWorld;

    const trunkHalfWorld = Math.max(1e-3, 0.5 * trunkCols * dxUniform);
    const targetTrunkHalf = getTorsoSlice(isMale ? 1.24 : 1.18, isMale).rx + effOffset;
    const sTrunk = targetTrunkHalf / trunkHalfWorld;

        const isOuter = slot === 'outerwear';
    if (isOuter) {
      // Outerwear keeps its full authentic photographed width & drape; never squashed narrower than body
      sCorr = clamp(Math.max(1.0, sShoulder), 0.95, 1.25);
    } else if (effectiveWideOrLoose) {
      sCorr = clamp(Math.max(0.96, sShoulder), 0.85, 1.45);
    } else {
      sCorr = fitMode === 'slim'
        ? clamp(Math.max(sShoulder, sTrunk * 0.96), 0.55, 1.65)
        : clamp(Math.max(sShoulder, sTrunk * 0.88), 0.65, 1.50);
    }
  } else {
    sCorr = clamp(percentile(ratios, 0.85), 0.72, 1.4);
  }

  const dx = dxUniform * sCorr;

  // When an inner top (`slot === 'top'`) is worn under outerwear (`hasOuterwear === true`),
  // clip each row's active runs to the central neck/chest/torso corridor so the inner top's
  // cap sleeves and outer shoulder tips can NEVER stick out past the outerwear's shoulders or sleeves.
  if (isInnerTopUnderOuterwear) {
    inside.fill(0);
    for (let j = jFabricTop; j <= jFabricBottom; j++) {
      const y = rowY(j);
      const torso = getTorsoSlice(Math.max(0.5, y), isMale);
      const tCollar = clamp((j - jFabricTop) / Math.max(1, 0.20 * fabricHeight), 0, 1);
      const rowCenter = collarCenterCol * (1 - tCollar) + spineCenterCol * tCollar;
      const yNeckLine = isMale ? 1.40 : 1.35;
      const yChestLine = isMale ? 1.24 : 1.18;
      const tNeckToChest = smoothstep01((yNeckLine - y) / Math.max(0.04, yNeckLine - yChestLine));
      const neckCorridorHalf = isMale ? 0.088 : 0.076;
      const torsoCorridorHalf = Math.min(torso.rx * 0.78, isMale ? 0.142 : 0.125);
      const maxHalfWorld = neckCorridorHalf * (1 - tNeckToChest) + torsoCorridorHalf * tNeckToChest;
      const maxHalfCols = Math.max(2.5, maxHalfWorld / Math.max(1e-4, dx));
      const cMin = Math.max(0, rowCenter - maxHalfCols);
      const cMax = Math.min(nx, rowCenter + maxHalfCols);
      const clipped = [];
      for (const [a, b] of runsByRow[j] || []) {
        const na = Math.max(a, cMin);
        const nb = Math.min(b, cMax);
        if (nb - na >= 1.5) clipped.push([na, nb]);
      }
      if (!clipped.length && (runsByRow[j] || []).length) {
        clipped.push([cMin, cMax]);
      }
      runsByRow[j] = clipped;
      clipped.forEach(([a, b]) => {
        for (let i = Math.max(0, Math.ceil(a)); i <= Math.min(nx, Math.floor(b)); i++) {
          inside[j * vw + i] = 1;
        }
      });
    }
  }

  // Helper: resolve the owning run [a, b] for vertex (i, j), including vertical cap rows
  const distToRun = (col, r) => (col < r[0] ? r[0] - col : col > r[1] ? col - r[1] : 0);
  const runsOverlap = (r1, r2) => r1[0] <= r2[1] + 1.5 && r2[0] <= r1[1] + 1.5;
  const resolveVertexRun = (i, j) => {
    const runs = runsByRow[j];
    let bestCurr = null;
    let bestCurrDist = Infinity;
    for (let k = 0; k < runs.length; k++) {
      const d = distToRun(i, runs[k]);
      if (d < bestCurrDist) {
        bestCurrDist = d;
        bestCurr = runs[k];
      }
    }
    if (bestCurr && bestCurrDist <= 1.5) return bestCurr;

    let bestAdj = null;
    let bestAdjDist = Infinity;
    for (let dj = -1; dj <= 1; dj += 2) {
      const rj = j + dj;
      if (rj < 0 || rj >= vh) continue;
      const adjRuns = runsByRow[rj];
      for (let k = 0; k < adjRuns.length; k++) {
        const d = distToRun(i, adjRuns[k]);
        if (d < bestAdjDist) {
          bestAdjDist = d;
          bestAdj = adjRuns[k];
        }
      }
    }
    if (bestAdj && bestAdjDist <= 1.5) {
      if (bestCurr && runsOverlap(bestCurr, bestAdj)) return bestCurr;
      return bestAdj;
    }
    return bestCurr || bestAdj;
  };

  // Optional side-view profile depth modulation from item group POV image
  const sideScaleAtRow = (j) => {
    if (!sideProfile || !sideProfile.ratios || !sideProfile.ratios.length) return 1.0;
    const t = clamp((j - jFabricTop) / Math.max(1, fabricHeight), 0, 1);
    const idx = Math.min(sideProfile.ratios.length - 1, Math.max(0, Math.round(t * (sideProfile.ratios.length - 1))));
    return clamp(sideProfile.ratios[idx] || 1.0, 0.85, 1.30);
  };

  // ── Per-row geometry ──
  const offF = new Float32Array(vw * vh);
  const offB = new Float32Array(vw * vh);
  const baseZ = new Float32Array(vw * vh);
  const xs = new Float32Array(vw * vh);
  const ys = new Float32Array(vw * vh);
  const uCols = new Float32Array(vw * vh);

  for (let j = 0; j < vh; j++) {
    const y = rowY(j);
    const runs = runsByRow[j];
    const effectiveRuns = (runs && runs.length)
      ? runs
      : (runsByRow[clamp(j, jFabricTop, jFabricBottom)] || []);
    const torso = getTorsoSlice(Math.max(0.5, y), isMale);
    const leg = isBottom ? getLegSlice(Math.min(yCrotchBody, y), isMale) : null;
    const crotchBlend = isBottom ? smoothstep01((yCrotchBody + 0.03 - y) / 0.06) : 0;

    const legRuns = isBottom && j >= crotchRow ? getValidLegPair(effectiveRuns) : null;
    let singleLegRun = null;
    let singleLegSide = 0;
    if (isBottom && j >= crotchRow && !legRuns && effectiveRuns && effectiveRuns.length >= 1) {
      const sortedLegs = [...effectiveRuns].sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]));
      const candidate = sortedLegs[0];
      const wCandidate = candidate[1] - candidate[0];
      const cCandidate = (candidate[0] + candidate[1]) * 0.5;
      if (wCandidate >= Math.max(2, 0.08 * nx)) {
        singleLegRun = candidate;
        singleLegSide = cCandidate < colMid ? -1 : 1;
      }
    }

    let rMinA = Infinity, rMaxB = -Infinity;
    if (effectiveRuns && effectiveRuns.length) {
      effectiveRuns.forEach(([a, b]) => {
        if (a < rMinA) rMinA = a;
        if (b > rMaxB) rMaxB = b;
      });
    }
    const rMid = Number.isFinite(rMinA) ? (rMinA + rMaxB) / 2 : colMid;
    const rHalf = Number.isFinite(rMinA)
      ? Math.max(Math.max(3, 0.12 * nx), (rMaxB - rMinA) / 2)
      : Math.max(4, 0.25 * nx);

    for (let i = 0; i < vw; i++) {
      const idx = j * vw + i;
      const run = resolveVertexRun(i, j);
      const col = run ? clamp(i, run[0], run[1]) : i;
      if (run && !isSkirt) {
        const spanW = Math.max(0, run[1] - run[0]);
        const uvInset = spanW >= 8 ? Math.min(3.2, spanW * 0.075) : 0;
        uCols[idx] = clamp(col, run[0] + uvInset, run[1] - uvInset);
      } else {
        uCols[idx] = col;
      }

      let x = (col - colMid) * dx;
      if (isTopOrBody && !isStandalone) {
        // Align collar center with avatar neck (x = 0) and transition smoothly down the spine,
        // keeping the garment's original photographed silhouette & cut while ensuring torso clearance.
        const tCollar = clamp((j - jFabricTop) / Math.max(1, 0.20 * fabricHeight), 0, 1);
        const rowCenter = collarCenterCol * (1 - tCollar) + spineCenterCol * tCollar;
        x = (col - rowCenter) * dx;
        const minExpandY = 0.10;
        if (!isInnerTopUnderOuterwear && y >= minExpandY && y <= yShoulderAvatar - 0.04 && run && run[0] <= rowCenter && run[1] >= rowCenter) {
          const trunkHalfWorld = Math.max(1e-3, ((run[1] - run[0]) * 0.5) * dx);
          const yWaistBody = isMale ? 1.08 : 1.05;
          const yHips = isMale ? 0.92 : 0.90;
          const hipPeakSlice = getTorsoSlice(yHips, isMale);
          let minTrunkHalf;
          if (isOuterwear && y <= yWaistBody) {
            // Trench coat / long outerwear A-line silhouette:
            // Cinched at waist, clears hips, and continuously widens from waist down all the way to the hem!
            const waistHalf = torso.rx + effOffset + 0.008;
            const hipHalf = hipPeakSlice.rx + effOffset + 0.024;
            if (y >= yHips) {
              const tWtoH = smoothstep01((yWaistBody - y) / Math.max(1e-3, yWaistBody - yHips));
              minTrunkHalf = waistHalf * (1 - tWtoH) + hipHalf * tWtoH;
            } else {
              const flareBelowHip = (yHips - y) * 0.38;
              minTrunkHalf = hipHalf + flareBelowHip;
            }
          } else {
            const belowWaistT = smoothstep01((yWaistBody - y) / 0.10);
            const baseRx = y < yHips
              ? Math.max(torso.rx, hipPeakSlice.rx)
              : torso.rx;
            const tDropFromShoulder = smoothstep01((yShoulderAvatar - 0.04 - y) / 0.18);
            const chestSlice = getTorsoSlice(isMale ? 1.26 : 1.20, isMale);
            const straightEnvelopeRx = Math.max(torso.rx, chestSlice.rx * 0.94, y < yHips ? hipPeakSlice.rx : 0);
            const fitEaseBridge = (straightEnvelopeRx - baseRx) * (1 - bodyConformity) + fitLateralEase * tDropFromShoulder + (fitMode === 'flared' ? Math.max(0, yWaistBody - y) * fitFlareRate : 0);
            const outerDrapeClearance = (isOuterwear ? 0.014 * belowWaistT : (y < yHips ? 0.006 * belowWaistT : 0)) + Math.max(0, fitEaseBridge);
            minTrunkHalf = baseRx + effOffset + outerDrapeClearance;
          }
          if (trunkHalfWorld < minTrunkHalf) {
            const trunkMid = (run[0] + run[1]) * 0.5;
            const scaleBoost = minTrunkHalf / trunkHalfWorld;
            x = (col - trunkMid) * dx * scaleBoost;
          }
        }
      } else if (isStandalone && isOuterwear && y <= (isMale ? 1.08 : 1.05) && run && run[0] <= colMid && run[1] >= colMid) {
        // Standalone 3D Garment View: Trench coat flares outward progressively from waist down
        const yWaistBody = isMale ? 1.08 : 1.05;
        const yHips = isMale ? 0.92 : 0.90;
        const trunkHalfWorld = Math.max(1e-3, ((run[1] - run[0]) * 0.5) * dx);
        const waistHalf = (isMale ? 0.155 : 0.145) + layerOffset;
        const hipHalf = (isMale ? 0.20 : 0.19) + layerOffset;
        let minTrunkHalf;
        if (y >= yHips) {
          const tWtoH = smoothstep01((yWaistBody - y) / Math.max(1e-3, yWaistBody - yHips));
          minTrunkHalf = waistHalf * (1 - tWtoH) + hipHalf * tWtoH;
        } else {
          minTrunkHalf = hipHalf + (yHips - y) * 0.38;
        }
        if (trunkHalfWorld < minTrunkHalf) {
          const trunkMid = (run[0] + run[1]) * 0.5;
          const scaleBoost = minTrunkHalf / trunkHalfWorld;
          x = (col - trunkMid) * dx * scaleBoost;
        }
      } else if (isSkirt && !isStandalone) {
        // Align top-hem slice center to waist (x = 0) and scale top-hem slice to avatar waist circumference,
        // while keeping the skirt's original photographed silhouette and cut below the waist.
        const tSkirt = clamp((effectiveYTop - y) / Math.max(0.01, hWorld), 0, 1);
        const rowMid = waistCenterCol * (1 - tSkirt) + rMid * tSkirt;
        const naturalHalf = rHalf * dx;
        const waistTorso = getTorsoSlice(effectiveYTop, isMale);
        const reqWaistHalf = waistTorso.rx + waistOffset;
        const minBodyHalf = (y >= yCrotchBody ? torso.rx : getTorsoSlice(Math.max(0.68, y), isMale).rx * 0.96) + effOffset;
        const waistLock = smoothstep01(tSkirt / 0.14);
        const targetRowHalf = reqWaistHalf * (1 - waistLock) + Math.max(minBodyHalf, naturalHalf) * waistLock;
        const uSkirt = clamp((col - rowMid) / Math.max(1, rHalf), -1, 1);
        x = uSkirt * targetRowHalf;
      } else if (isBottom && !isStandalone) {
        // Anchor top-hem slice to avatar's waist slice circumference with <= 1.8mm thickness,
        // and keep original silhouette for wide/loose/hip-hop/cargo pants below the waist.
        const waistTorso = getTorsoSlice(effectiveYTop, isMale);
        const reqWaistHalf = waistTorso.rx + waistOffset;
        const bodyOuterHalf = (torso.rx * (1 - crotchBlend) + (leg.cx + leg.r) * crotchBlend) + effOffset;
        const currentHalf = rHalf * dx;
        const tBelowWaist = smoothstep01((effectiveYTop - y) / 0.08);
        const pelvisEase = (fitMode === 'slim' || fitMode === 'regular') ? 0 : (fitLateralEase * 0.45 * tBelowWaist);
        const naturalPelvisHalf = (isShortBottom || effectiveWideOrLoose || currentHalf > bodyOuterHalf * 1.08)
          ? clamp(currentHalf, bodyOuterHalf, bodyOuterHalf * 1.38)
          : (bodyOuterHalf + pelvisEase);
        const targetRowHalf = reqWaistHalf * (1 - tBelowWaist) + naturalPelvisHalf * tBelowWaist;
        const rowCenter = waistCenterCol * (1 - tBelowWaist) + rMid * tBelowWaist;
        const uPelvis = clamp((col - rowCenter) / Math.max(1, rHalf), -1, 1);
        const xCont = uPelvis * targetRowHalf;

        if (legRuns && y <= yCrotchBody + 1e-4) {
          const c0 = (legRuns[0][0] + legRuns[0][1]) / 2;
          const c1 = (legRuns[1][0] + legRuns[1][1]) / 2;
          const k = Math.abs(col - c0) <= Math.abs(col - c1) ? 0 : 1;
          const ck = k === 0 ? c0 : c1;
          const halfCols = Math.max(1, (legRuns[k][1] - legRuns[k][0]) / 2);
          const uLeg = clamp((col - ck) / halfCols, -1, 1);
          const side = k === 0 ? -1 : 1;

          const minLegRadius = leg.r + effOffset;
          const photoLegRadius = halfCols * dx;
          const legFitEase = (fitMode === 'slim' || fitMode === 'regular')
            ? 0
            : (fitLateralEase + (fitMode === 'flared' ? Math.max(0, 0.52 - y) * fitFlareRate : 0));
          const outerRadius = (effectiveWideOrLoose || photoLegRadius > minLegRadius * 1.12)
            ? clamp(Math.max(photoLegRadius, minLegRadius + legFitEase), minLegRadius, minLegRadius * 1.48)
            : (minLegRadius + legFitEase);
          const crotchClose = clamp((y - (yCrotchBody - 0.06)) / 0.06, 0, 1);
          const baseInnerRadius = minLegRadius;
          const innerRadius = Math.min(
            leg.cx - 0.001 * (1 - crotchClose),
            baseInnerRadius + crotchClose * Math.max(0, leg.cx - baseInnerRadius)
          );

          const isInnerSide = side * uLeg < 0;
          const rActive = isInnerSide ? innerRadius : outerRadius;
          const xLeg = side * leg.cx + uLeg * rActive;
          const legBlend = smoothstep01((j - crotchRow + 1) / (isShortBottom ? 4 : 2.5));
          x = xCont * (1 - legBlend) + xLeg * legBlend;
        } else if (singleLegRun && y <= yCrotchBody + 1e-4) {
          const c0 = (singleLegRun[0] + singleLegRun[1]) / 2;
          const halfCols = Math.max(1, (singleLegRun[1] - singleLegRun[0]) / 2);
          const uLeg = clamp((col - c0) / halfCols, -1, 1);
          const side = singleLegSide;

          const minLegRadius = leg.r + effOffset;
          const photoLegRadius = halfCols * dx;
          const legFitEase = (fitMode === 'slim' || fitMode === 'regular')
            ? 0
            : (fitLateralEase + (fitMode === 'flared' ? Math.max(0, 0.52 - y) * fitFlareRate : 0));
          const outerRadius = (effectiveWideOrLoose || photoLegRadius > minLegRadius * 1.12)
            ? clamp(Math.max(photoLegRadius, minLegRadius + legFitEase), minLegRadius, minLegRadius * 1.48)
            : (minLegRadius + legFitEase);
          const crotchClose = clamp((y - (yCrotchBody - 0.06)) / 0.06, 0, 1);
          const baseInnerRadius = minLegRadius;
          const innerRadius = Math.min(
            leg.cx - 0.001 * (1 - crotchClose),
            baseInnerRadius + crotchClose * Math.max(0, leg.cx - baseInnerRadius)
          );

          const isInnerSide = side * uLeg < 0;
          const rActive = isInnerSide ? innerRadius : outerRadius;
          const xLeg = side * leg.cx + uLeg * rActive;
          const legBlend = smoothstep01((j - crotchRow + 1) / (isShortBottom ? 4 : 2.5));
          x = xCont * (1 - legBlend) + xLeg * legBlend;
        } else {
          x = xCont;
        }
      }
      xs[idx] = x;
      ys[idx] = y;
      baseZ[idx] = isStandalone
        ? 0
        : (isBottom ? (torso.cz * (1 - crotchBlend) + leg.cz * crotchBlend) : torso.cz);
    }

    const sideMod = sideScaleAtRow(j);

    // Depth profile per run (elliptical cross-section, strictly closed at a and b).
    runs.forEach(([a, b]) => {
      const mid = (a + b) / 2;
      const half = Math.max(0.5, (b - a) / 2);
      const halfWorld = half * dx;

      let bodyRzFront, bodyRzBack;
      if (isBottom) {
        const tWaist = smoothstep01((effectiveYTop - y) / 0.06);
        const depthEase = fitMode === 'slim' ? 0 : fitRadialEase * tWaist;
        const fitOffset = (isStandalone ? layerOffset : (waistOffset * (1 - tWaist) + effOffset * tWaist)) + depthEase;
        const torsoF = (torso.rzFront || torso.rz) + fitOffset;
        const torsoB = (torso.rzBack || torso.rz) + fitOffset;
        const legF = (leg.rzFront || leg.r) + fitOffset;
        const legB = (leg.rzBack || leg.r) + fitOffset;
        const crotchProximity = clamp((y - (yCrotchBody - 0.06)) / 0.08, 0, 1);
        const minF = legRuns
          ? Math.max(legF, torsoF * 0.95 * crotchProximity)
          : (torsoF * (1 - crotchBlend) + legF * crotchBlend);
        const minB = legRuns
          ? Math.max(legB, torsoB * 0.95 * crotchProximity)
          : (torsoB * (1 - crotchBlend) + legB * crotchBlend);
        bodyRzFront = Math.max(minF, minF * sideMod);
        bodyRzBack = Math.max(minB, minB * sideMod);
      } else if (isSkirt) {
        // Skirt waistline thickness is strictly <= 1.8 mm (waistOffset) on the waist!
        // Below the waist, follow the avatar's exact hip/buttock contour and drape smoothly downward.
        const tWaist = smoothstep01((effectiveYTop - y) / 0.08);
        const fitOff = isStandalone ? layerOffset : (waistOffset * (1 - tWaist) + effOffset * tWaist);
        const hipPeakSlice = getTorsoSlice(isMale ? 0.92 : 0.90, isMale);
        // Below the hip peak (y < 0.90), a skirt hangs straight or flares outward rather than pinching between the legs
        const belowHipT = smoothstep01(((isMale ? 0.92 : 0.90) - y) / 0.14);
        const baseRzFront = ((torso.rzFront || torso.rz) * (1 - belowHipT) + (hipPeakSlice.rzFront || hipPeakSlice.rz) * belowHipT) + fitOff;
        const baseRzBack = ((torso.rzBack || torso.rz) * (1 - belowHipT) + (hipPeakSlice.rzBack || hipPeakSlice.rz) * belowHipT) + fitOff;

        // When outerwear is worn over the skirt, restrain excessive Z flare so the skirt stays under the cardigan/coat
        const skirtFlareScale = (hasOuterwear && !isStandalone) ? 0.12 : 0.42;
        const lateralFlare = Math.max(0, halfWorld - (torso.rx + fitOff)) * skirtFlareScale * tWaist;
        bodyRzFront = (baseRzFront + lateralFlare) * sideMod;
        bodyRzBack = (baseRzBack + lateralFlare) * sideMod;
      } else if (isTopOrBody) {
        // Layer 7 (Outerwear: +0.016m) and Layer 4 (Dresses / Tunics / Tops: +0.010m):
        // Outerwear and untucked tops/tunics follow the full hipPeakSlice contour below the waist
        // so lower flanks never narrow or slice into the avatar's hips/underwear.
        const yWaistBody = isMale ? 1.08 : 1.05;
        const tBelowWaist = smoothstep01((yWaistBody + 0.04 - y) / 0.10);
        const yHips = isMale ? 0.92 : 0.90;
        const hipPeakSlice = getTorsoSlice(yHips, isMale);
        const belowHipT = smoothstep01((yHips - y) / 0.14);
        const tDropFromShoulder = smoothstep01((yShoulderAvatar - 0.04 - y) / 0.18);
        const topDepthEase = fitMode === 'slim' ? 0 : fitRadialEase * tDropFromShoulder;
        const outerDrapeBoost = (!isStandalone ? ((isOuterwear ? 0.016 : 0.008) * tBelowWaist) : 0) + topDepthEase;
        const baseRzFront = ((torso.rzFront || torso.rz) * (1 - belowHipT) + (hipPeakSlice.rzFront || hipPeakSlice.rz) * belowHipT) + effOffset + outerDrapeBoost;
        const baseRzBack = ((torso.rzBack || torso.rz) * (1 - belowHipT) + (hipPeakSlice.rzBack || hipPeakSlice.rz) * belowHipT) + effOffset + outerDrapeBoost;
        // Natural A-line cone drape in Z (never ballooning into a sphere from horizontal sleeve span!)
        const aLineDrapeZ = isOuterwear ? (Math.max(0, yHips - y) * 0.07) : (Math.max(0, yHips - y) * 0.03);
        const flareScale = isOuterwear ? 0.10 : 0.35;
        const maxExcess = isOuterwear ? 0.08 : 0.25;
        const lateralFlare = Math.max(0, Math.min(maxExcess, halfWorld - (torso.rx + effOffset))) * flareScale * tBelowWaist;
        bodyRzFront = (baseRzFront + lateralFlare + aLineDrapeZ) * sideMod;
        bodyRzBack = (baseRzBack + lateralFlare + aLineDrapeZ) * sideMod;
      } else {
        const minF = (torso.rzFront || torso.rz) + effOffset;
        const minB = (torso.rzBack || torso.rz) + effOffset;
        bodyRzFront = Math.max(minF, minF * sideMod);
        bodyRzBack = Math.max(minB, minB * sideMod);
      }

      // In standalone 3D Garment View, use a consistent 0.82 scale of the full anatomical depth
      // across both pelvis and legs (and torso) so the pelvis NEVER deflates relative to the legs!
      if (isStandalone) {
        bodyRzFront *= 0.82;
        bodyRzBack *= 0.82;
      }

      // Dresses / ball gowns flare below the hips proportional to their silhouette width (excluding outerwear)
      if (!isBottom && !isSkirt && !isOuterwear && slot === 'dress' && !isStandalone && y < 0.84) {
        const hipRx = getTorsoSlice(0.88, isMale).rx + effOffset;
        const dressFlare = Math.max(0, halfWorld - hipRx) * 0.48;
        bodyRzFront = Math.max(bodyRzFront, bodyRzFront + dressFlare);
        bodyRzBack = Math.max(bodyRzBack, bodyRzBack + dressFlare);
      }

      const isShoulderZone = !isBottom && !isSkirt && y >= (isMale ? 1.35 : 1.29);
      const isOuterLowerBody = isTopOrBody && y <= (isMale ? 1.08 : 1.05);
      const isBodySpan = isBottom || isSkirt || isOuterLowerBody || halfWorld >= torso.rx * 0.72 || isShoulderZone;
      const ampFront = (isBottom || isSkirt || isOuterLowerBody) ? bodyRzFront : (isBodySpan ? bodyRzFront : Math.min(bodyRzFront, halfWorld + 0.010));
      const ampBack = (isBottom || isSkirt || isOuterLowerBody) ? bodyRzBack : (isBodySpan ? bodyRzBack : Math.min(bodyRzBack, halfWorld + 0.010));

      // For sloped shoulder rows near the top of shirts/jackets, normalize u against the full shoulder span
      // so diagonal shoulder edges retain full anterior/posterior clavicle & scapula depth.
      const effectiveHalf = isShoulderZone
        ? Math.max(half, ((torso.rx + effOffset) * 1.04) / Math.max(1e-4, dx))
        : half;

      const iStart = Math.max(0, Math.ceil(a + 0.02));
      const iEnd = Math.min(nx, Math.floor(b - 0.02));

      for (let i = iStart; i <= iEnd; i++) {
        const u = clamp((i - mid) / effectiveHalf, -1, 1);
        const s = Math.max(0, 1 - u * u);
        // Tight 0.05 flank taper and fuller s^0.34 super-ellipse for bottoms, skirts, and lower outerwear so
        // waistbands, pant legs, and cardigans/coats wrap cleanly around the waist, hip, and thigh.
        const taperWidth = (isBottom || isSkirt || isOuterLowerBody) ? 0.05 : 0.16;
        const edgeTaper = isShoulderZone
          ? smoothstep01((1 - Math.abs(u)) / 0.15)
          : smoothstep01((1 - Math.abs(u)) / taperWidth);
        const hhFront = ((isBottom || isSkirt || isOuterLowerBody) ? Math.pow(s, 0.34) : (isBodySpan ? Math.pow(s, 0.42) : Math.sqrt(s))) * edgeTaper;
        const hhBack = ((isBottom || isSkirt || isOuterLowerBody) ? Math.pow(s, 0.34) : (isBodySpan ? Math.pow(s, 0.40) : Math.pow(s, 0.46))) * edgeTaper;

        // Shoulder Rolloff: For columns beyond the anatomical shoulder boundary (deltoid crest),
        // roll depth off smoothly into garment drape depth so outerwear / tops don't project boxy square wings
        const xCol = (i - nx / 2) * dxUniform;
        const absX = Math.abs(xCol);
        const shoulderRx = (torso.rx || (isMale ? 0.22 : 0.192)) + effOffset;
        let shoulderRolloff = 1.0;
        if (isShoulderZone && absX > shoulderRx) {
          const overReach = (absX - shoulderRx) / 0.08;
          shoulderRolloff = Math.max(0.18, 1 - 0.82 * smoothstep01(overReach));
        }

        offF[j * vw + i] = ampFront * hhFront * shoulderRolloff;
        offB[j * vw + i] = ampBack * hhBack * shoulderRolloff;
      }
    });
  }

  // For bottoms: at the crotch transition row (j = crotchRow), bridge offF and offB across any
  // central gap columns that connect upward to the lower pelvis row (crotchRow - 1)
  // so the lower pelvis center NEVER gets pulled inward to z = baseZ!
  if (isBottom && crotchRow > 0 && crotchRow < vh) {
    const prevRow = (crotchRow - 1) * vw;
    const currRow = crotchRow * vw;
    for (let i = 0; i < vw; i++) {
      if (offF[currRow + i] <= 1e-4 && offF[prevRow + i] > 1e-4) {
        offF[currRow + i] = offF[prevRow + i] * 0.92;
        offB[currRow + i] = offB[prevRow + i] * 0.92;
        xs[currRow + i] = xs[prevRow + i];
        baseZ[currRow + i] = baseZ[prevRow + i];
      }
    }
  }

  // Vertical X-smoothing for bottoms and skirts across consecutive rows with matching topology
  // so pocket flaps or cutout noise never create horizontal step shelves.
  if (isBottom || isSkirt) {
    for (let pass = 0; pass < 2; pass++) {
      const tmpX = new Float32Array(xs);
      for (let j = Math.max(1, jFabricTop + 1); j < Math.min(vh - 1, jFabricBottom); j++) {
        const rUp = runsByRow[j - 1];
        const rCur = runsByRow[j];
        const rDn = runsByRow[j + 1];
        if (!rUp || !rCur || !rDn || rUp.length !== rCur.length || rDn.length !== rCur.length) continue;
        for (let i = 0; i < vw; i++) {
          const idx = j * vw + i;
          if (!inside[idx] || !inside[idx - vw] || !inside[idx + vw]) continue;
          tmpX[idx] = 0.18 * xs[idx - vw] + 0.64 * xs[idx] + 0.18 * xs[idx + vw];
        }
      }
      xs.set(tmpX);
    }
  }

  // ── Strict Column-Wise Shoulder Line Anchor for Tops, Outerwear & Full-Body Garments ──
  // Anchors the top shoulder edge of every column across the left and right shoulders
  // smoothly along the avatar's anatomical shoulder contour without sharp shelves or skin holes.
  if (isTopOrBody && !isStrapless) {
    const minNeckX = isMale ? 0.064 : 0.054;
    const maxShoulderX = isMale ? 0.222 : 0.198;
    const decayRows = Math.max(6, Math.round(0.28 * fabricHeight));
    const minStartRow = hasHoodOrHanger ? Math.max(0, detectedShoulder - 2) : 0;

    const jFirsts = new Int32Array(vw).fill(-1);
    const dys = new Float32Array(vw);
    const weights = new Float32Array(vw);

    for (let i = 0; i < vw; i++) {
      let jFirst = -1;
      for (let j = minStartRow; j <= jFabricBottom; j++) {
        if (inside[j * vw + i]) {
          jFirst = j;
          break;
        }
      }
      if (jFirst < 0 || jFirst > jFabricTop + Math.round(0.28 * fabricHeight)) continue;
      jFirsts[i] = jFirst;
      const xCol = xs[jFirst * vw + i];
      const absX = Math.abs(xCol);

      // Smooth blend near neck line and outer deltoid/acromion
      const neckBlend = smoothstep01((absX - (minNeckX - 0.025)) / 0.035);
      const shoulderBlend = 1 - smoothstep01((absX - (maxShoulderX - 0.010)) / 0.055);
      const shoulderWeight = neckBlend * shoulderBlend;
      weights[i] = shoulderWeight;

      if (shoulderWeight > 1e-3) {
        const yTarget = getAvatarShoulderRidgeY(absX, isMale) + effOffset;
        const yActual = ys[jFirst * vw + i];
        dys[i] = (yTarget - yActual) * shoulderWeight;
      }
    }

    // 1D Gaussian-like smoothing across columns to prevent stepped ledges between adjacent columns
    const smoothedDy = new Float32Array(dys);
    for (let i = 1; i < vw - 1; i++) {
      if (weights[i] > 1e-3 || weights[i - 1] > 1e-3 || weights[i + 1] > 1e-3) {
        smoothedDy[i] = 0.25 * dys[i - 1] + 0.50 * dys[i] + 0.25 * dys[i + 1];
      }
    }

    for (let i = 0; i < vw; i++) {
      const jFirst = jFirsts[i];
      if (jFirst < 0) continue;
      const shoulderWeight = weights[i];
      if (shoulderWeight <= 1e-3) continue;

      const xCol = xs[jFirst * vw + i];
      const absX = Math.abs(xCol);
      const dy = smoothedDy[i];
      const yTarget = getAvatarShoulderRidgeY(absX, isMale) + effOffset;
      const shSlice = getTorsoSlice(yTarget, isMale);

      // Anatomically contoured deltoid & trapezius depth that rolls smoothly over the shoulder cap
      // and guarantees full anterior clavicle & posterior trapezius clearance (zero shoulder skin holes!)
      const lateralRolloff = Math.cos(clamp(absX / (maxShoulderX + 0.045), 0, 1) * (Math.PI * 0.42));
      const minShFront = (shSlice.rzFront + effOffset + 0.004) * Math.max(0.48, lateralRolloff) * shoulderWeight;
      const minShBack = (shSlice.rzBack + effOffset + 0.004) * Math.max(0.48, lateralRolloff) * shoulderWeight;

      for (let dj = 0; dj <= 6 && jFirst + dj < vh; dj++) {
        const sIdx = (jFirst + dj) * vw + i;
        if (!inside[sIdx]) continue;
        const depthGrad = 0.92 + 0.08 * Math.sin((dj / 6) * (Math.PI * 0.5));
        offF[sIdx] = Math.max(offF[sIdx], minShFront * depthGrad);
        offB[sIdx] = Math.max(offB[sIdx], minShBack * depthGrad);
      }

      if (Math.abs(dy) >= 1e-4) {
        for (let j = 0; j < jFirst; j++) {
          ys[j * vw + i] += dy;
        }
        for (let dj = 0; dj <= decayRows && jFirst + dj < vh; dj++) {
          const w = 1 - smoothstep01(dj / decayRows);
          ys[(jFirst + dj) * vw + i] += dy * w;
        }
      }


    }

    // Enforce strict vertical monotonicity down every column so triangles never fold backwards or invert normals
    for (let i = 0; i < vw; i++) {
      for (let j = 1; j < vh; j++) {
        const prevIdx = (j - 1) * vw + i;
        const curIdx = j * vw + i;
        if (ys[curIdx] >= ys[prevIdx] - 1e-4) {
          ys[curIdx] = ys[prevIdx] - 0.001;
        }
      }
    }
  }

  // 4-pass Laplacian smoothing of the depth offsets (strictly positive interior neighbors only
  // so boundary/cap-row offF=0 vertices never pull waistbands, shoulders, or outer thighs inward)
  for (let pass = 0; pass < 4; pass++) {
    const tmpF = new Float32Array(offF);
    const tmpB = new Float32Array(offB);
    for (let j = 1; j < vh - 1; j++) {
      for (let i = 1; i < vw - 1; i++) {
        const idx = j * vw + i;
        if (!inside[idx] || offF[idx] <= 1e-5) continue;
        const up = idx - vw;
        const dn = idx + vw;
        const lf = idx - 1;
        const rt = idx + 1;
        if (!inside[up] || !inside[dn] || !inside[lf] || !inside[rt]) continue;
        if (offF[up] <= 1e-5 || offF[dn] <= 1e-5 || offF[lf] <= 1e-5 || offF[rt] <= 1e-5) continue;
        const smF = 0.125 * (offF[up] + offF[dn] + offF[lf] + offF[rt]) + 0.5 * offF[idx];
        const smB = 0.125 * (offB[up] + offB[dn] + offB[lf] + offB[rt]) + 0.5 * offB[idx];
        tmpF[idx] = smF;
        tmpB[idx] = smB;
      }
    }
    offF.set(tmpF);
    offB.set(tmpB);
  }

  // ── Column-Wise Top & Bottom Boundary Vertex Snap ──
  // For any column i, vertices strictly above jFirstCol[i] (or below jLastCol[i]) are outside the
  // garment's vertical span in that column. Snapping them onto (i, jFirstCol[i]) / (i, jLastCol[i])
  // collapses any stepped quad along a sloped shoulder, collar, waistband, or hem into a smooth
  // diagonal triangle with full surface depth (never diving to z = baseZ or creating sawtooth teeth!).
  for (let i = 0; i < vw; i++) {
    let jFirst = -1;
    let jLast = -1;
    for (let j = jFabricTop; j <= jFabricBottom; j++) {
      if (inside[j * vw + i]) {
        if (jFirst < 0) jFirst = j;
        jLast = j;
      }
    }
    if (jFirst > 0) {
      const src = jFirst * vw + i;
      const jMinSnap = Math.max(0, jFirst - 2);
      for (let j = jMinSnap; j < jFirst; j++) {
        const dst = j * vw + i;
        xs[dst] = xs[src];
        ys[dst] = ys[src];
        offF[dst] = offF[src];
        offB[dst] = offB[src];
        baseZ[dst] = baseZ[src];
        uCols[dst] = uCols[src];
      }
    }
    if (jLast >= 0 && jLast < vh - 1) {
      const src = jLast * vw + i;
      const jMaxSnap = Math.min(vh - 1, jLast + 2);
      for (let j = jLast + 1; j <= jMaxSnap; j++) {
        const dst = j * vw + i;
        xs[dst] = xs[src];
        ys[dst] = ys[src];
        offF[dst] = offF[src];
        offB[dst] = offB[src];
        baseZ[dst] = baseZ[src];
        uCols[dst] = uCols[src];
      }
    }
  }

  // Swing photographed sleeves down along the avatar's arms (drape is identical with and without avatar)
  let sleevePose = null;
  if (poseSleeves && isTopOrBody && !isInnerTopUnderOuterwear) {
    sleevePose = retargetSleeves({ xs, ys, inside, vw, vh, isMale, layerOffset: effOffset, getTorsoSlice });
  }

  const frontPos = new Float32Array(vw * vh * 3);
  const backPos = new Float32Array(vw * vh * 3);
  for (let idx = 0; idx < vw * vh; idx++) {
    frontPos[idx * 3] = xs[idx];
    frontPos[idx * 3 + 1] = ys[idx];
    frontPos[idx * 3 + 2] = baseZ[idx] + offF[idx];
    backPos[idx * 3] = xs[idx];
    backPos[idx * 3 + 1] = ys[idx];
    backPos[idx * 3 + 2] = baseZ[idx] - offB[idx];
  }

  // UVs: both sheets sample their texture at the same normalised position, clamped
  // inside the opaque run so boundary triangles never clip or tear along the seam.
  const uvFront = new Float32Array(vw * vh * 2);
  const uvBack = new Float32Array(vw * vh * 2);
  for (let j = 0; j < vh; j++) {
    for (let i = 0; i < vw; i++) {
      const idx = j * vw + i;
      const u = clamp(uCols[idx] / nx, 0, 1);
      let jSample = j;
      if (jFirstWaistCol && j >= jFabricTop && j <= waistLevelLimitRow) {
        const colIdx = Math.round(clamp(uCols[idx], 0, nx));
        const jTopCol = Math.min(waistLevelLimitRow - 1, jFirstWaistCol[colIdx] + 0.5);
        const tRow = (j - jFabricTop) / Math.max(1, waistLevelLimitRow - jFabricTop);
        jSample = jTopCol + tRow * (waistLevelLimitRow - jTopCol);
      }
      const v = 1 - clamp(jSample / ny, 0, 1);
      uvFront[idx * 2] = u;
      uvFront[idx * 2 + 1] = v;
      uvBack[idx * 2] = u;
      uvBack[idx * 2 + 1] = v;
    }
  }

  // Helper: check if a row's runs contain fabric on the specified leg side
  const hasLegOnSide = (runs, side) => {
    if (!runs || !runs.length) return false;
    for (let k = 0; k < runs.length; k++) {
      const c = (runs[k][0] + runs[k][1]) * 0.5;
      if (side < 0 && c <= colMid) return true;
      if (side > 0 && c >= colMid) return true;
    }
    return false;
  };

  // Index: keep every cell the fabric overlaps (in this row band or the next)
  const cellHasFabric = (i, j) => {
    if (j < jFabricTop || j >= jFabricBottom) return false;
    const lo = i;
    const hi = i + 1;
    const currRuns = runsByRow[j];
    const nextRuns = runsByRow[j + 1];

    // For tops/outerwear/dresses:
    // Do not bridge across the underarm or neck void between separated sleeve and torso runs!
    if (isTopOrBody) {
      if (currRuns && currRuns.length >= 2) {
        for (let k = 0; k < currRuns.length - 1; k++) {
          if (lo >= currRuns[k][1] && hi <= currRuns[k + 1][0]) return false;
        }
      }
      if (nextRuns && nextRuns.length >= 2) {
        for (let k = 0; k < nextRuns.length - 1; k++) {
          if (lo >= nextRuns[k][1] && hi <= nextRuns[k + 1][0]) return false;
        }
      }
    }

    // For pants/bottoms below crotch:
    // 1. Do not bridge across the crotch void where separated legs have empty space between them.
    // 2. Do not bridge under a terminated pant leg hem when the adjacent row has no fabric on that side
    //    (strictly prevents horizontal polygon shelves spanning from a shorter cuff across to the other leg).
    if (isBottom) {
      if (currRuns && currRuns.length >= 2 && nextRuns && nextRuns.length >= 2) {
        const gapStart = Math.max(currRuns[0][1], nextRuns[0][1]);
        const gapEnd = Math.min(currRuns[1][0], nextRuns[1][0]);
        if (gapEnd > gapStart && lo >= gapStart && hi <= gapEnd) {
          // Strictly only bridge at the exact crotch apex row (j === crotchRow) across 1 cell
          const isCrotchApexRow = j === crotchRow;
          const isCenterApexCell = Math.abs((lo + hi) * 0.5 - colMid) <= 1.0;
          if (isCrotchApexRow && isCenterApexCell) {
            return true;
          }
          return false;
        }
      }

      if (j >= crotchRow) {
        const cCell = (lo + hi) * 0.5;
        const side = cCell < colMid ? -1 : 1;
        const hasCurrOnSide = hasLegOnSide(currRuns, side);
        const hasNextOnSide = hasLegOnSide(nextRuns, side);
        if (hasCurrOnSide && !hasNextOnSide) return false;
        if (!hasCurrOnSide && hasNextOnSide) return false;
      }
    }

    for (let r = j; r <= j + 1; r++) {
      const runs = runsByRow[r];
      for (let k = 0; k < runs.length; k++) {
        if (runs[k][0] <= hi - 0.15 && runs[k][1] >= lo + 0.15) return true;
      }
    }
    return false;
  };
  const addTri = (idxArr, posArr, p0, p1, p2) => {
    const ax = posArr[p1 * 3] - posArr[p0 * 3];
    const ay = posArr[p1 * 3 + 1] - posArr[p0 * 3 + 1];
    const az = posArr[p1 * 3 + 2] - posArr[p0 * 3 + 2];
    const bx = posArr[p2 * 3] - posArr[p0 * 3];
    const by = posArr[p2 * 3 + 1] - posArr[p0 * 3 + 1];
    const bz = posArr[p2 * 3 + 2] - posArr[p0 * 3 + 2];
    // Reject degenerate or excessively stretched triangles spanning across decoupled voids (e.g. underarm or crotch gaps)
    const len01Sq = ax * ax + ay * ay + az * az;
    const len02Sq = bx * bx + by * by + bz * bz;
    const dx12 = posArr[p2 * 3] - posArr[p1 * 3];
    const dy12 = posArr[p2 * 3 + 1] - posArr[p1 * 3 + 1];
    const dz12 = posArr[p2 * 3 + 2] - posArr[p1 * 3 + 2];
    const len12Sq = dx12 * dx12 + dy12 * dy12 + dz12 * dz12;
    if (len01Sq > 0.0081 || len02Sq > 0.0081 || len12Sq > 0.0081) return;

    const cx = ay * bz - az * by;
    const cy = az * bx - ax * bz;
    const cz = ax * by - ay * bx;
    const areaSq = cx * cx + cy * cy + cz * cz;
    if (areaSq > 1e-10) {
      idxArr.push(p0, p1, p2);
    }
  };

  const frontIdx = [];
  const backIdx = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!cellHasFabric(i, j)) continue;
      const a = j * vw + i;
      const b = a + 1;
      const c = a + vw;
      const d = c + 1;
      addTri(frontIdx, frontPos, a, c, b);
      addTri(frontIdx, frontPos, b, c, d);
      addTri(backIdx, backPos, a, b, c);
      addTri(backIdx, backPos, b, d, c);
    }
  }

  const makeGeo = (pos, uv, index) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  };

  const front = makeGeo(frontPos, uvFront, frontIdx);
  const back = makeGeo(backPos, uvBack, backIdx);

  // Smooth boundary vertex normals between front and back sheets:
  // At edge vertices where depth offset is small (offF <= 0.006 and offB <= 0.006),
  // average the normals (setting normal Z to 0 so light wraps continuously around the flank).
  const fNorm = front.attributes.normal.array;
  const bNorm = back.attributes.normal.array;
  for (let idx = 0; idx < vw * vh; idx++) {
    if (offF[idx] <= 0.006 && offB[idx] <= 0.006) {
      const p = idx * 3;
      const nxAvg = (fNorm[p] + bNorm[p]) * 0.5;
      const nyAvg = (fNorm[p + 1] + bNorm[p + 1]) * 0.5;
      const len = Math.hypot(nxAvg, nyAvg);
      if (len > 1e-4) {
        const nxN = nxAvg / len;
        const nyN = nyAvg / len;
        fNorm[p] = nxN;
        fNorm[p + 1] = nyN;
        fNorm[p + 2] = 0;
        bNorm[p] = nxN;
        bNorm[p + 1] = nyN;
        bNorm[p + 2] = 0;
      }
    }
  }
  front.attributes.normal.needsUpdate = true;
  back.attributes.normal.needsUpdate = true;

  return {
    ok: true,
    front,
    back,
    info: { nx, ny, crotchRow, sCorr, sleevePose, runsPerRow: runsByRow.map((r) => r.length) },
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

/**
 * Extracts a row-by-row sagittal depth modulation profile from a side-view silhouette mask.
 */
export function extractSideProfile(shellMask, sideAspect = 0.5, frontAspect = 1.0) {
  if (!shellMask || !shellMask.runsByRow || !shellMask.runsByRow.length) return null;
  const { runsByRow, nx } = shellMask;
  const widths = runsByRow.map((runs) => {
    if (!runs || !runs.length) return 0;
    let minA = Infinity, maxB = -Infinity;
    runs.forEach(([a, b]) => {
      if (a < minA) minA = a;
      if (b > maxB) maxB = b;
    });
    return maxB > minA ? (maxB - minA) / Math.max(1, nx) : 0;
  });
  const nonZero = widths.filter((w) => w > 0.05);
  if (!nonZero.length) return null;
  const med = percentile(nonZero, 0.50) || 0.5;
  const baseScale = clamp((sideAspect / Math.max(0.2, frontAspect)) / 0.45, 0.88, 1.22);
  const ratios = widths.map((w) => (w > 0.05 ? clamp((w / med) * baseScale, 0.85, 1.30) : baseScale));
  return { ratios, baseScale };
}

/**
 * Synthesizes the back fabric texture data from the front garment image:
 *   1. Preserves base fabric colors, lighting gradients, and repeating patterns
 *      (horizontal stripes, vertical stripes, plaid, herringbone, houndstooth, knit weave).
 *   2. Dumps front-only closures (zippers, buttonflies, plackets, belt buckles, drawstrings).
 *   3. Dumps asymmetric pockets, slash pockets, coin pockets, and front logos.
 *   4. Dumps chest/torso graphic prints, slogans, decals, and artwork.
 *   5. Restores authentic high-frequency fabric grain/weave so the back sheet looks
 *      like real woven cloth, not flat blur.
 *
 * Operates on Uint8ClampedArray or Uint8Array of RGBA bytes (length w * h * 4).
 */
export function synthesizeBackFabricData(data, w, h, fabricTile = null, topUvLayout = null) {
  if (!data || !w || !h) return data;

  // Optional ground-truth clean interior fabric tile (used for 2D seamless pattern inpainting
  // of centered button plackets, pockets, and unilateral outer-edge foreign artifacts).
  const hasTile = Boolean(
    fabricTile &&
    fabricTile.data &&
    fabricTile.width >= 8 &&
    fabricTile.height >= 8
  );
  const tilePalette = [];
  let tileNnTol = 30;
  let tileMinLum = 0;
  let tileMeanLum = 128;
  let tileMeanRgb = null;
  if (hasTile) {
    const td = fabricTile.data;
    const tw = fabricTile.width;
    const th = fabricTile.height;
    const nTile = tw * th;
    const tStep = Math.max(1, Math.floor(nTile / 96));
    let sumLum = 0, sumR = 0, sumG = 0, sumB = 0, cnt = 0;
    const lums = [];
    for (let p = 0; p < nTile; p += tStep) {
      const o = p * 4;
      if (td[o + 3] >= 180) {
        const r = td[o], g = td[o + 1], b = td[o + 2];
        tilePalette.push([r, g, b]);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        lums.push(lum);
        sumLum += lum;
        sumR += r; sumG += g; sumB += b;
        cnt++;
      }
    }
    if (cnt >= 6) {
      tileMeanLum = sumLum / cnt;
      tileMeanRgb = [sumR / cnt, sumG / cnt, sumB / cnt];
      lums.sort((a, b) => a - b);
      tileMinLum = lums[Math.max(0, Math.floor(lums.length * 0.03))];
      // Nearest-neighbor self-distance inside clean tile stays compact (~12..28) even for high-contrast jacquard/brocade
      const nnDists = [];
      for (let a = 0; a < tilePalette.length; a++) {
        let best = Infinity;
        for (let b = 0; b < tilePalette.length; b++) {
          if (a === b) continue;
          const d = Math.hypot(
            tilePalette[a][0] - tilePalette[b][0],
            tilePalette[a][1] - tilePalette[b][1],
            tilePalette[a][2] - tilePalette[b][2]
          );
          if (d < best) best = d;
        }
        if (Number.isFinite(best)) nnDists.push(best);
      }
      nnDists.sort((a, b) => a - b);
      const p95Nn = nnDists[Math.min(nnDists.length - 1, Math.floor(nnDists.length * 0.95))] || 14;
      tileNnTol = Math.max(24, Math.min(44, p95Nn * 2.0 + 10));
    }
  }
  const distToTilePalette = (r, g, b) => {
    if (!tilePalette.length) return 0;
    let best = Infinity;
    for (let k = 0; k < tilePalette.length; k++) {
      const p = tilePalette[k];
      const d = Math.hypot(r - p[0], g - p[1], b - p[2]);
      if (d < best) best = d;
    }
    return best;
  };

  const measureOsc = (samples) => {
    if (samples.length < 4) return 0;
    let hits = 0;
    for (let k = 2; k < samples.length; k++) {
      const d = Math.hypot(
        samples[k][0] - samples[k - 2][0],
        samples[k][1] - samples[k - 2][1],
        samples[k][2] - samples[k - 2][2]
      );
      if (d > 8.5) hits++;
    }
    return hits / (samples.length - 2);
  };

  const scanMergedRowRuns = (rowOffset) => {
    const runs = [];
    let inRun = false;
    let rStart = 0;
    for (let x = 0; x < w; x++) {
      if (data[rowOffset + x * 4 + 3] >= 96) {
        if (!inRun) {
          inRun = true;
          rStart = x;
        }
      } else if (inRun) {
        inRun = false;
        runs.push([rStart, x - 1]);
      }
    }
    if (inRun) runs.push([rStart, w - 1]);
    const merged = [];
    for (const r of runs) {
      const prev = merged[merged.length - 1];
      const gap = prev ? r[0] - prev[1] : 999;
      const isTorsoGap = prev && prev[1] >= w * 0.25 && r[0] <= w * 0.75;
      const maxGap = isTorsoGap ? Math.max(6, Math.floor(w * 0.12)) : Math.max(2, Math.floor(w * 0.04));
      if (merged.length > 0 && gap <= maxGap) {
        merged[merged.length - 1][1] = r[1];
      } else {
        merged.push([r[0], r[1]]);
      }
    }
    return merged;
  };

  // Detect central trunk bounds [trunkX0, trunkX1], torso core cloth color, and color-blocked
  // sleeves (e.g. jet-black raglan sleeves on a charcoal-grey sweatshirt) so outer sleeve wings
  // on merged upper-chest rows NEVER poison torso flank sampling and paint a dark square on the back!
  let trunkX0 = Number.isFinite(topUvLayout?.uTorsoL) ? Math.round(topUvLayout.uTorsoL * w) : -1;
  let trunkX1 = Number.isFinite(topUvLayout?.uTorsoR) ? Math.round(topUvLayout.uTorsoR * w) : -1;
  if (trunkX0 < 0 || trunkX1 <= trunkX0 + 12) {
    const sepLs = [];
    const sepRs = [];
    const midX = w * 0.5;
    for (let y = Math.floor(h * 0.30); y < Math.floor(h * 0.88); y += Math.max(1, Math.floor(h / 40))) {
      const merged = scanMergedRowRuns(y * w * 4);
      if (merged.length >= 2) {
        let best = null;
        let bestD = Infinity;
        for (const r of merged) {
          if (r[1] - r[0] < Math.max(10, w * 0.12)) continue;
          const d = r[0] <= midX && r[1] >= midX ? Math.abs((r[0] + r[1]) * 0.5 - midX) : 1e5;
          if (d < bestD) { bestD = d; best = r; }
        }
        if (best && bestD < 1e4) {
          sepLs.push(best[0]);
          sepRs.push(best[1]);
        }
      }
    }
    if (sepLs.length >= 3) {
      sepLs.sort((a, b) => a - b);
      sepRs.sort((a, b) => a - b);
      trunkX0 = sepLs[Math.floor(sepLs.length * 0.5)];
      trunkX1 = sepRs[Math.floor(sepRs.length * 0.5)];
    }
  }

  let torsoCoreRgb = Array.isArray(topUvLayout?.torsoRgb)
    ? topUvLayout.torsoRgb.slice(0, 3)
    : null;
  let wingCoreRgb = Array.isArray(topUvLayout?.sleeveRgb)
    ? topUvLayout.sleeveRgb.slice(0, 3)
    : null;
  const hasKnownTrunk = trunkX0 >= 0 && trunkX1 - trunkX0 >= Math.max(16, w * 0.20);

  if (hasKnownTrunk && (!torsoCoreRgb || !wingCoreRgb)) {
    const tR = [], tG = [], tB = [];
    const sR = [], sG = [], sB = [];
    const tSpan = trunkX1 - trunkX0;
    const tMid = (trunkX0 + trunkX1) * 0.5;
    const stepY = Math.max(1, Math.floor(h / 36));
    const stepX = Math.max(1, Math.floor(w / 48));
    for (let y = Math.floor(h * 0.34); y < Math.floor(h * 0.84); y += stepY) {
      const rowOff = y * w * 4;
      for (let x = 0; x < w; x += stepX) {
        const o = rowOff + x * 4;
        if (data[o + 3] < 180) continue;
        if (x >= trunkX0 + tSpan * 0.12 && x <= trunkX1 - tSpan * 0.12 && Math.abs(x - tMid) >= tSpan * 0.10) {
          tR.push(data[o]); tG.push(data[o + 1]); tB.push(data[o + 2]);
        } else if (x < trunkX0 - Math.max(4, w * 0.025) || x > trunkX1 + Math.max(4, w * 0.025)) {
          sR.push(data[o]); sG.push(data[o + 1]); sB.push(data[o + 2]);
        }
      }
    }
    const medOf = (arr) => {
      const s = arr.slice().sort((a, b) => a - b);
      return s[Math.floor(s.length / 2)];
    };
    if (!torsoCoreRgb && tR.length >= 12) {
      torsoCoreRgb = [medOf(tR), medOf(tG), medOf(tB)];
    }
    if (!wingCoreRgb && sR.length >= 12) {
      wingCoreRgb = [medOf(sR), medOf(sG), medOf(sB)];
    }
  }
  if (!torsoCoreRgb && tileMeanRgb) {
    torsoCoreRgb = tileMeanRgb.slice();
  }

  const wingTorsoColorDiff =
    torsoCoreRgb && wingCoreRgb
      ? Math.hypot(
          wingCoreRgb[0] - torsoCoreRgb[0],
          wingCoreRgb[1] - torsoCoreRgb[1],
          wingCoreRgb[2] - torsoCoreRgb[2]
        )
      : 0;
  // Compare apples-to-apples (median vs median) and never falsely classify a uniform all-over
  // patterned garment (e.g. diamond brocade Sherwani) as having color-blocked sleeves!
  const hasColorBlockedSleeves =
    topUvLayout != null
      ? Boolean(topUvLayout.isColorBlockedSleeves)
      : (hasKnownTrunk && !fabricTile?.isPatterned && Boolean(torsoCoreRgb) && Boolean(wingCoreRgb) && wingTorsoColorDiff >= 36);

  const isContrastingSleevePx = (r, g, b) => {
    if (!hasColorBlockedSleeves || !wingCoreRgb || !torsoCoreRgb) return false;
    const dWing = Math.hypot(r - wingCoreRgb[0], g - wingCoreRgb[1], b - wingCoreRgb[2]);
    const dTorso = Math.hypot(r - torsoCoreRgb[0], g - torsoCoreRgb[1], b - torsoCoreRgb[2]);
    return dWing < 46 && dWing + 16 < dTorso;
  };

  // Global pre-pass: detect item-wide repeating fabric pattern & clean core fabric median color
  // so localized hangtags/pockets overlapping 1 flank never turn patterned rows into solid blur.
  const globalR = [];
  const globalG = [];
  const globalB = [];
  let patVotes = 0;
  let totalVotes = 0;
  const gStrideY = Math.max(1, Math.floor(h / 28));
  const gStrideX = Math.max(1, Math.floor(w / 40));
  for (let y = 0; y < h; y += gStrideY) {
    const rowOff = y * w * 4;
    let xL = -1;
    let xR = -1;
    const scanStart = hasKnownTrunk && hasColorBlockedSleeves ? trunkX0 : 0;
    const scanEnd = hasKnownTrunk && hasColorBlockedSleeves ? trunkX1 : w - 1;
    for (let x = scanStart; x <= scanEnd; x++) {
      if (data[rowOff + x * 4 + 3] >= 96) {
        if (xL < 0) xL = x;
        xR = x;
      }
    }
    if (xL < 0 || xR - xL < 16) continue;
    const sp = xR - xL + 1;
    const fl = [];
    const fr = [];
    for (let i = Math.floor(0.02 * sp); i < Math.floor(0.14 * sp); i++) {
      const idx = rowOff + (xL + i) * 4;
      if (data[idx + 3] >= 96 && !isContrastingSleevePx(data[idx], data[idx + 1], data[idx + 2])) {
        fl.push([data[idx], data[idx + 1], data[idx + 2]]);
      }
    }
    for (let i = Math.floor(0.86 * sp); i < Math.floor(0.98 * sp); i++) {
      const idx = rowOff + (xL + i) * 4;
      if (data[idx + 3] >= 96 && !isContrastingSleevePx(data[idx], data[idx + 1], data[idx + 2])) {
        fr.push([data[idx], data[idx + 1], data[idx + 2]]);
      }
    }
    if (fl.length >= 4 && fr.length >= 4) {
      totalVotes++;
      if (Math.min(measureOsc(fl), measureOsc(fr)) >= 0.08) patVotes++;
    }
    for (let x = xL; x <= xR; x += gStrideX) {
      const idx = rowOff + x * 4;
      if (data[idx + 3] >= 96 && !isContrastingSleevePx(data[idx], data[idx + 1], data[idx + 2])) {
        globalR.push(data[idx]);
        globalG.push(data[idx + 1]);
        globalB.push(data[idx + 2]);
      }
    }
  }
  const globalIsPatterned =
    Boolean(hasTile && fabricTile.isPatterned) ||
    (totalVotes >= 3 && patVotes / totalVotes >= 0.45);
  let globalMedRgb = torsoCoreRgb ? torsoCoreRgb.slice() : null;
  if (!globalMedRgb && globalR.length > 0) {
    globalR.sort((a, b) => a - b);
    globalG.sort((a, b) => a - b);
    globalB.sort((a, b) => a - b);
    const m = Math.floor(globalR.length / 2);
    globalMedRgb = [globalR[m], globalG[m], globalB[m]];
  }

  for (let y = 0; y < h; y++) {
    const vRel = y / Math.max(1, h - 1);
    const rowOffset = y * w * 4;
    const merged = scanMergedRowRuns(rowOffset);

    for (const [rawMin, rawMax] of merged) {
      const rawSpan = rawMax - rawMin + 1;
      if (rawSpan < 16) continue;

      // If there are multiple disconnected runs in this row,
      // outer runs that don't cross the central torso region (0.38..0.62) are sleeves!
      // Keep sleeve fabric intact and pristine (no center closure removal or asymmetry mirroring).
      if (merged.length > 1 && (rawMax < w * 0.38 || rawMin > w * 0.62)) {
        continue;
      }

      // On color-blocked garments (e.g. grey torso + black raglan sleeves, or white torso + navy
      // raglan sleeves), locate the exact torso body interval [xMin..xMax] by scanning OUTWARD from
      // the torso interior until hitting >= 4 consecutive contrasting sleeve pixels!
      // This is immune to outer AA fringes, white stripes touching the raglan seam, and narrow upper
      // rows — preserving 100% of contrasting raglan shoulders & white sleeve stripes on the back!
      let xMin = rawMin;
      let xMax = rawMax;
      let isRaglanTrimmedRow = false;
      if (hasColorBlockedSleeves && hasKnownTrunk && vRel < 0.87) {
        const trunkWKnown = Math.max(16, trunkX1 - trunkX0);
        const xMidTorso = Math.round(
          Number.isFinite(topUvLayout?.uTorsoCenter) ? topUvLayout.uTorsoCenter * w : (trunkX0 + trunkX1) * 0.5
        );
        const centerClear = Math.max(5, Math.round(trunkWKnown * 0.08));
        const limL = Math.max(rawMin, trunkX0);
        const limR = Math.min(rawMax, trunkX1);
        const startL = Math.max(limL, Math.min(limR, xMidTorso - centerClear));
        const startR = Math.max(limL, Math.min(limR, xMidTorso + centerClear));
        const MIN_SLEEVE_RUN = 4;

        let tL = limL;
        let runL = 0;
        for (let x = startL; x >= limL; x--) {
          const o = rowOffset + x * 4;
          if (data[o + 3] < 96 || isContrastingSleevePx(data[o], data[o + 1], data[o + 2])) {
            runL++;
            if (runL >= MIN_SLEEVE_RUN) {
              tL = x + MIN_SLEEVE_RUN;
              break;
            }
          } else {
            runL = 0;
          }
        }

        let tR = limR;
        let runR = 0;
        for (let x = startR; x <= limR; x++) {
          const o = rowOffset + x * 4;
          if (data[o + 3] < 96 || isContrastingSleevePx(data[o], data[o + 1], data[o + 2])) {
            runR++;
            if (runR >= MIN_SLEEVE_RUN) {
              tR = x - MIN_SLEEVE_RUN;
              break;
            }
          } else {
            runR = 0;
          }
        }

        if (tR - tL >= 12) {
          xMin = tL;
          xMax = tR;
          if (tL > rawMin || tR < rawMax) isRaglanTrimmedRow = true;
        } else {
          // Entire row is contrasting sleeve/collar bridge — keep untouched
          continue;
        }
      }

      const span = xMax - xMin + 1;
      if (span < 14) continue;

      // Clean outer flanks: left [2%..12%], right [88%..98%]
      const lStart = Math.min(span - 1, Math.max(0, Math.floor(0.02 * span)));
      const lEnd = Math.min(span, Math.max(lStart + 1, Math.floor(0.12 * span)));
      const rStart = Math.min(span - 1, Math.max(0, Math.floor(0.88 * span)));
      const rEnd = Math.min(span, Math.max(rStart + 1, Math.floor(0.98 * span)));
      const filterAgainstTorsoCore = !globalIsPatterned && Boolean(torsoCoreRgb) && vRel < 0.87 && (isRaglanTrimmedRow || hasColorBlockedSleeves);

      let lSumR = 0, lSumG = 0, lSumB = 0, lCount = 0;
      const lSamples = [];
      for (let i = lStart; i < lEnd; i++) {
        const idx = rowOffset + (xMin + i) * 4;
        if (data[idx + 3] >= 96) {
          const r = data[idx], g = data[idx + 1], b = data[idx + 2];
          if (filterAgainstTorsoCore && Math.hypot(r - torsoCoreRgb[0], g - torsoCoreRgb[1], b - torsoCoreRgb[2]) > 50) {
            continue;
          }
          lSumR += r; lSumG += g; lSumB += b; lCount++;
          lSamples.push([r, g, b]);
        }
      }

      let rSumR = 0, rSumG = 0, rSumB = 0, rCount = 0;
      const rSamples = [];
      for (let i = rStart; i < rEnd; i++) {
        const idx = rowOffset + (xMin + i) * 4;
        if (data[idx + 3] >= 96) {
          const r = data[idx], g = data[idx + 1], b = data[idx + 2];
          if (filterAgainstTorsoCore && Math.hypot(r - torsoCoreRgb[0], g - torsoCoreRgb[1], b - torsoCoreRgb[2]) > 50) {
            continue;
          }
          rSumR += r; rSumG += g; rSumB += b; rCount++;
          rSamples.push([r, g, b]);
        }
      }

      if (filterAgainstTorsoCore) {
        if (lCount < 2) {
          lSumR = torsoCoreRgb[0]; lSumG = torsoCoreRgb[1]; lSumB = torsoCoreRgb[2]; lCount = 1;
          lSamples.push([...torsoCoreRgb]);
        }
        if (rCount < 2) {
          rSumR = torsoCoreRgb[0]; rSumG = torsoCoreRgb[1]; rSumB = torsoCoreRgb[2]; rCount = 1;
          rSamples.push([...torsoCoreRgb]);
        }
      }

      if (lCount === 0 && rCount === 0) continue;

      let cL = lCount > 0 ? [lSumR / lCount, lSumG / lCount, lSumB / lCount] : null;
      let cR = rCount > 0 ? [rSumR / rCount, rSumG / rCount, rSumB / rCount] : null;
      if (!cL) cL = cR;
      if (!cR) cR = cL;

      // On color-blocked torso rows (except matching ribbed bottom hem vRel >= 0.87),
      // never let sleeve/piping bleed pull cL or cR into contrasting sleeve color!
      if (hasColorBlockedSleeves && torsoCoreRgb && vRel < 0.87) {
        if (isContrastingSleevePx(cL[0], cL[1], cL[2])) {
          cL = [...torsoCoreRgb];
          lSamples.length = 0;
          lSamples.push([...torsoCoreRgb]);
        }
        if (isContrastingSleevePx(cR[0], cR[1], cR[2])) {
          cR = [...torsoCoreRgb];
          rSamples.length = 0;
          rSamples.push([...torsoCoreRgb]);
        }
      }

      // If one flank was contaminated by an overlapping edge detail/hangtag (`||cL - cR||` huge),
      // mirror the flank that aligns with the global core fabric color!
      if (globalMedRgb && lSamples.length > 0 && rSamples.length > 0) {
        const dFlank = Math.hypot(cL[0] - cR[0], cL[1] - cR[1], cL[2] - cR[2]);
        if (dFlank > 44) {
          const dLM = Math.hypot(cL[0] - globalMedRgb[0], cL[1] - globalMedRgb[1], cL[2] - globalMedRgb[2]);
          const dRM = Math.hypot(cR[0] - globalMedRgb[0], cR[1] - globalMedRgb[1], cR[2] - globalMedRgb[2]);
          if (dLM > dRM * 1.4 + 20) {
            lSamples.length = 0;
            rSamples.forEach((p) => lSamples.push(p));
            cL = [...cR];
          } else if (dRM > dLM * 1.4 + 20) {
            rSamples.length = 0;
            lSamples.forEach((p) => rSamples.push(p));
            cR = [...cL];
          }
        }
      }

      const grainSrc = [...lSamples, ...rSamples];
      // Measure flank variance and high-frequency oscillation within each flank separately
      // so all-over patterns (including low-contrast monograms, pinstripes, plaid) are
      // distinguished cleanly from smooth solid fabric with localized center details.
      const flankVarL = lSamples.length > 0 ? (lSamples.reduce((acc, s) => acc + Math.hypot(s[0] - cL[0], s[1] - cL[1], s[2] - cL[2]), 0) / lSamples.length) : 8;
      const flankVarR = rSamples.length > 0 ? (rSamples.reduce((acc, s) => acc + Math.hypot(s[0] - cR[0], s[1] - cR[1], s[2] - cR[2]), 0) / rSamples.length) : 8;
      const oscL = measureOsc(lSamples);
      const oscR = measureOsc(rSamples);
      const sigma = Math.max(flankVarL, flankVarR);
      const minFlankSigma = Math.min(flankVarL, flankVarR);
      const isAllOverPatternRow =
        globalIsPatterned ||
        sigma >= 26 ||
        (minFlankSigma >= 5.5 && Math.min(oscL, oscR) >= 0.08);
      const tol = Math.max(18, sigma * 1.9);

      const curR = new Float32Array(span);
      const curG = new Float32Array(span);
      const curB = new Float32Array(span);
      const baseR = new Float32Array(span);
      const baseG = new Float32Array(span);
      const baseB = new Float32Array(span);
      const diffBase = new Float32Array(span);

      for (let i = 0; i < span; i++) {
        const idx = rowOffset + (xMin + i) * 4;
        const cr = data[idx], cg = data[idx + 1], cb = data[idx + 2];
        curR[i] = cr; curG[i] = cg; curB[i] = cb;

        const u = i / (span - 1);
        const bR = (1 - u) * cL[0] + u * cR[0];
        const bG = (1 - u) * cL[1] + u * cR[1];
        const bB = (1 - u) * cL[2] + u * cR[2];
        baseR[i] = bR; baseG[i] = bG; baseB[i] = bB;

        const dr = cr - bR;
        const dg = cg - bG;
        const db = cb - bB;
        diffBase[i] = Math.sqrt(dr * dr + dg * dg + db * db);
      }

      // Compute nearest distance to bilateral flanking fabric color palette (handles two-tone/monogram patterns
      // while rejecting unilateral contamination if a hangtag/pocket edge overlaps one flank).
      const cleanFlankPool = [];
      const minDistBetween = (pt, arr) => {
        if (!arr.length) return 0;
        let best = Infinity;
        for (let k = 0; k < arr.length; k++) {
          const d = Math.hypot(pt[0] - arr[k][0], pt[1] - arr[k][1], pt[2] - arr[k][2]);
          if (d < best) best = d;
        }
        return best;
      };
      for (let k = 0; k < lSamples.length; k++) {
        if (rSamples.length === 0 || minDistBetween(lSamples[k], rSamples) <= Math.max(38, sigma * 1.9)) {
          cleanFlankPool.push(lSamples[k]);
        }
      }
      for (let k = 0; k < rSamples.length; k++) {
        if (lSamples.length === 0 || minDistBetween(rSamples[k], lSamples) <= Math.max(38, sigma * 1.9)) {
          cleanFlankPool.push(rSamples[k]);
        }
      }
      const paletteSrc = cleanFlankPool.length >= 4 ? cleanFlankPool : grainSrc;
      const flankPalette = [];
      const fStep = Math.max(1, Math.floor(paletteSrc.length / 24));
      for (let k = 0; k < paletteSrc.length; k += fStep) flankPalette.push(paletteSrc[k]);
      const distToFlankPalette = (r, g, b) => {
        let best = Infinity;
        for (let k = 0; k < flankPalette.length; k++) {
          const p = flankPalette[k];
          const d = Math.hypot(r - p[0], g - p[1], b - p[2]);
          if (d < best) best = d;
        }
        return best;
      };

      // 1. Center closures: zipper tracks, zipper pulls, button plackets, buttonflies, J-stitch fly seams, waistband button/fly
      const cMidL = Math.floor(0.35 * span);
      const cMidR = Math.min(span - 1, Math.ceil(0.65 * span));
      if (!isAllOverPatternRow && cMidR > cMidL + 2) {
        if (diffBase[cMidL] <= 8 && diffBase[cMidR] <= 8) {
          const colLR = curR[cMidL], colLG = curG[cMidL], colLB = curB[cMidL];
          const colRR = curR[cMidR], colRG = curG[cMidR], colRB = curB[cMidR];
          for (let i = cMidL + 1; i < cMidR; i++) {
            const t = (i - cMidL) / (cMidR - cMidL);
            const s = t * t * (3 - 2 * t);
            const brR = (1 - s) * colLR + s * colRR;
            const brG = (1 - s) * colLG + s * colRG;
            const brB = (1 - s) * colLB + s * colRB;
            const distFromBridge = Math.sqrt(
              (curR[i] - brR) ** 2 + (curG[i] - brG) ** 2 + (curB[i] - brB) ** 2
            );
            if (diffBase[i] > 6 || distFromBridge > 6) {
              curR[i] = brR;
              curG[i] = brG;
              curB[i] = brB;
              const dr = brR - baseR[i], dg = brG - baseG[i], db = brB - baseB[i];
              diffBase[i] = Math.sqrt(dr * dr + dg * dg + db * db);
            }
          }
        }
      }

      // 2. Eliminate all front-view details: double-breasted buttons, zippers,
      // zipper pulls, breast pockets, kangaroo/patch pockets, hangtags, chest graphics, piping, lettering, and plackets.
      // When fabric is an all-over pattern row, preserve every pixel matching the flank pattern gamut
      // and pattern-inpaint localized outlier details (dark hangtags, logos, hardware, buttons) symmetrically.
      const isChestTorsoZone = vRel >= 0.08 && vRel <= 0.90;
      const cleanFullTorsoSpan = isAllOverPatternRow || isRaglanTrimmedRow || filterAgainstTorsoCore;
      const pStart = cleanFullTorsoSpan ? 0 : Math.floor(0.03 * span);
      const pEnd = cleanFullTorsoSpan ? span - 1 : Math.min(span - 1, Math.ceil(0.97 * span));
      if (pEnd > pStart + 2) {
        const isGraphic = new Uint8Array(span);
        const fineThreshold = Math.max(3.0, Math.min(6.5, sigma * 0.65));
        const patternOutlierTol = Math.max(34.0, Math.min(72.0, sigma * 1.9));
        for (let i = cleanFullTorsoSpan ? 0 : pStart + 1; i <= (cleanFullTorsoSpan ? pEnd : pEnd - 1); i++) {
          if (isAllOverPatternRow) {
            // Keep repeating front pattern everywhere, flag localized outlier details (buttons, tags, dark pockets, foreign edge stripes)
            const dFlankPal = distToFlankPalette(curR[i], curG[i], curB[i]);
            const dTilePal = hasTile ? distToTilePalette(curR[i], curG[i], curB[i]) : 0;
            const lumI = 0.299 * curR[i] + 0.587 * curG[i] + 0.114 * curB[i];
            const isDarkPocketDrop = hasTile && lumI < tileMinLum - 12 && tileMeanLum - lumI >= 16;
            if (dFlankPal > patternOutlierTol || (hasTile && (dTilePal > tileNnTol * 0.90 || isDarkPocketDrop))) {
              isGraphic[i] = 1;
            }
          } else {
            const u_rel = i / (span - 1);
            const inChestBox = isChestTorsoZone && u_rel >= 0.06 && u_rel <= 0.94;
            const prevDiff = i > 0 ? Math.hypot(curR[i] - curR[i - 1], curG[i] - curG[i - 1], curB[i] - curB[i - 1]) : 0;
            if (diffBase[i] > fineThreshold || prevDiff > Math.max(4.5, sigma * 0.75) || (inChestBox && diffBase[i] > 2.5)) {
              isGraphic[i] = 1;
            }
          }
        }

        // Dilate detail mask (3px on solid fabric & patterned outlier details to remove edge fringes/drawstring shadows)
        const dilateR = 3;
        const isGraphicDilated = new Uint8Array(isGraphic);
        for (let i = 0; i < span; i++) {
          if (isGraphic[i]) {
            const start = Math.max(0, i - dilateR);
            const end = Math.min(span - 1, i + dilateR);
            for (let k = start; k <= end; k++) isGraphicDilated[k] = 1;
          }
        }
        for (let i = 0; i < span; i++) {
          isGraphic[i] = isGraphicDilated[i];
        }

        for (let i = 0; i < span; i++) {
          if (isGraphic[i]) {
            if (isAllOverPatternRow && (hasTile || paletteSrc.length > 0)) {
              // Prefer 2D seamless interior fabric tile when available (eliminates 1D streak fallback on dead-center buttons & edge patches)
              if (hasTile) {
                const tx = (xMin + i) % fabricTile.width;
                const ty = y % fabricTile.height;
                const to = (ty * fabricTile.width + tx) * 4;
                curR[i] = fabricTile.data[to];
                curG[i] = fabricTile.data[to + 1];
                curB[i] = fabricTile.data[to + 2];
              } else {
                // Symmetric / clean bilateral pattern tile replacement so repeating pattern stays unbroken
                const mirrorI = span - 1 - i;
                if (!isGraphic[mirrorI] && distToFlankPalette(curR[mirrorI], curG[mirrorI], curB[mirrorI]) <= patternOutlierTol) {
                  curR[i] = curR[mirrorI];
                  curG[i] = curG[mirrorI];
                  curB[i] = curB[mirrorI];
                } else {
                  const tileSample = paletteSrc[i % paletteSrc.length];
                  curR[i] = tileSample[0];
                  curG[i] = tileSample[1];
                  curB[i] = tileSample[2];
                }
              }
            } else {
              let synR = baseR[i];
              let synG = baseG[i];
              let synB = baseB[i];
              const symI = Math.min(i, span - 1 - i);
              const microNoise = Math.round(((symI * 37 + y * 17) % 5) - 2) * 0.5;
              curR[i] = Math.max(0, Math.min(255, synR + microNoise));
              curG[i] = Math.max(0, Math.min(255, synG + microNoise));
              curB[i] = Math.max(0, Math.min(255, synB + microNoise));
            }
            diffBase[i] = 0;
          }
        }
      }

      // 4. Fill collar cavity & inner neck lining in upper 16% of solid/non-patterned garments
      if (!isAllOverPatternRow && vRel < 0.16) {
        const cStart = Math.floor(0.38 * span);
        const cEnd = Math.min(span - 1, Math.ceil(0.62 * span));
        const colL = Math.max(0, cStart - 2);
        const colR = Math.min(span - 1, cEnd + 2);
        const collarR = (curR[colL] + curR[colR]) / 2;
        const collarG = (curG[colL] + curG[colR]) / 2;
        const collarB = (curB[colL] + curB[colR]) / 2;
        for (let i = cStart; i <= cEnd; i++) {
          const dNeck = Math.hypot(curR[i] - collarR, curG[i] - collarG, curB[i] - collarB);
          if (dNeck > 12 || diffBase[i] > 8) {
            curR[i] = collarR;
            curG[i] = collarG;
            curB[i] = collarB;
          }
        }
      }

      for (let i = 0; i < span; i++) {
        const idx = rowOffset + (xMin + i) * 4;
        data[idx] = Math.max(0, Math.min(255, Math.round(curR[i])));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(curG[i])));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(curB[i])));
      }
    }
  }

  return data;
}
