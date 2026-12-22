import * as THREE from 'three';
import { buildUnicodeTermRegex, hasUnicodeTerm } from './unicodeMatch.js';
import {
  isNonCollaredTopText,
  isCollaredShirtText,
  isPoloShirtText,
  detectNecklineStyleFromText,
} from './necklineClassifier.js';
import {
  DEFAULT_TORSO_FEMALE,
  DEFAULT_TORSO_MALE,
  DEFAULT_LEG_FEMALE,
  DEFAULT_LEG_MALE,
  getFootAnatomy,
} from './avatarAnatomyMath';
import {
  RE_KURTA_ARCHETYPE,
  RE_SLEEVED_CULTURAL_ARCHETYPE,
  RE_ROBE_ARCHETYPE,
  RE_TUNIC_CUT,
  RE_BLAZER_JACKET_CUT,
  RE_EXPLICIT_LONG_COAT,
  RE_SKIRT_TERMS,
} from './garmentClassifier';
export {
  DEFAULT_TORSO_FEMALE,
  DEFAULT_TORSO_MALE,
  DEFAULT_LEG_FEMALE,
  DEFAULT_LEG_MALE,
  RE_KURTA_ARCHETYPE,
  RE_SLEEVED_CULTURAL_ARCHETYPE,
  RE_ROBE_ARCHETYPE,
  RE_TUNIC_CUT,
  RE_BLAZER_JACKET_CUT,
  RE_EXPLICIT_LONG_COAT,
  RE_SKIRT_TERMS,
};

/**
 * Photo-Silhouette-Driven 3D Dress & Bottom (Skirts, Trousers, Shorts) Builder.
 *
 * Replaces static, fixed-cut Blender GLBs (`dress.glb`, `bottom_skirt.glb`, `skirt_pencil.glb`,
 * `bottom_trousers.glb`, etc.) with 360-degree watertight parametric meshes whose length,
 * waistline, skirt taper/flare, mermaid knee pinch, hem asymmetry, slit, neckline cut, and
 * sleeves follow the garment's real 2D photo cutout (`shellMask`) while guaranteeing
 * anatomical avatar clearance across all morph states.
 */

// ─── Anatomical Profiles (Synchronized with GarmentMesh3D & avatar_{female,male}_1.glb) ───

function interpProfile(profile, y) {
  if (y >= profile[0].y) return { ...profile[0] };
  const last = profile[profile.length - 1];
  if (y <= last.y) return { ...last };
  for (let i = 0; i < profile.length - 1; i++) {
    const p1 = profile[i];
    const p2 = profile[i + 1];
    if (y <= p1.y && y >= p2.y) {
      const t = (p1.y - y) / Math.max(1e-5, p1.y - p2.y);
      const res = { y };
      for (const k of Object.keys(p1)) {
        if (k !== 'y') res[k] = p1[k] * (1 - t) + p2[k] * t;
      }
      return res;
    }
  }
  return { ...last };
}

function defaultGetTorsoSlice(y, isMale) {
  return interpProfile(isMale ? DEFAULT_TORSO_MALE : DEFAULT_TORSO_FEMALE, y);
}

function defaultGetLegSlice(y, isMale) {
  return interpProfile(isMale ? DEFAULT_LEG_MALE : DEFAULT_LEG_FEMALE, y);
}

// Anatomical GLB-calibrated neck slices (`avatar_male_1.glb` post-posture & `avatar_female_1.glb`)
// so shirt collar stands and under-collar neckties hug real neck geometry with zero nape/lateral gap.
const ANATOMICAL_NECK_MALE = [
  { y: 1.548, rx: 0.064, cz: 0.001, rzFront: 0.065, rzBack: 0.066 },
  { y: 1.538, rx: 0.078, cz: 0.000, rzFront: 0.067, rzBack: 0.070 },
  { y: 1.528, rx: 0.098, cz: -0.002, rzFront: 0.068, rzBack: 0.073 },
  { y: 1.518, rx: 0.118, cz: -0.005, rzFront: 0.071, rzBack: 0.077 },
  { y: 1.505, rx: 0.138, cz: -0.007, rzFront: 0.073, rzBack: 0.079 },
  { y: 1.485, rx: 0.190, cz: -0.007, rzFront: 0.077, rzBack: 0.079 },
];

const ANATOMICAL_NECK_FEMALE = [
  { y: 1.455, rx: 0.050, cz: 0.025, rzFront: 0.049, rzBack: 0.049 },
  { y: 1.445, rx: 0.052, cz: 0.021, rzFront: 0.048, rzBack: 0.048 },
  { y: 1.435, rx: 0.059, cz: 0.017, rzFront: 0.050, rzBack: 0.049 },
  { y: 1.425, rx: 0.073, cz: 0.014, rzFront: 0.051, rzBack: 0.051 },
  { y: 1.415, rx: 0.092, cz: 0.012, rzFront: 0.052, rzBack: 0.052 },
  { y: 1.400, rx: 0.160, cz: 0.011, rzFront: 0.056, rzBack: 0.056 },
];

/**
 * Samples the real anatomical neck & trapezius cross-section at world height `y` and angle `theta`.
 * In front of the sternocleidomastoid hollow (`cos(theta) > 0`), lateral width stays compact
 * around the cylindrical throat radius rather than flaring across the lower lateral trapezius.
 */
export function sampleAnatomicalNeckRing(y, theta = 0, isMale = false, clearance = 0) {
  const sl = interpProfile(isMale ? ANATOMICAL_NECK_MALE : ANATOMICAL_NECK_FEMALE, y);
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const frontMask = smoothstep(-0.05, 0.55, cosT);
  const rxCyl = isMale ? 0.074 : 0.056;
  const rx = sl.rx * (1 - frontMask) + Math.min(sl.rx, rxCyl) * frontMask + clearance;
  const rzF = sl.rzFront + clearance;
  const rzB = sl.rzBack + clearance + (isMale ? 0.004 : 0.003) * (1 - smoothstep(-0.85, -0.15, cosT));
  const frontCos = Math.pow(Math.max(0, cosT), 0.72);
  const backCos = Math.pow(Math.max(0, -cosT), 0.56);
  const x = rx * sinT;
  const z = cosT >= 0 ? sl.cz + rzF * frontCos : sl.cz - rzB * backCos;
  return { x, y, z, rx, cz: sl.cz, rzFront: rzF, rzBack: rzB };
}

/**
 * Resolves the tailored 2-piece collar preset (`dress_spread` | `oxford_button_down` | `polo_knit`)
 * for collared tops.
 */
export function resolveCollarPreset({
  cutText = '',
  fullText = '',
  isPoloShirt = false,
  topUvLayout = null,
} = {}) {
  const txt = `${cutText} ${fullText}`.toLowerCase();
  if (isPoloShirt || /\b(?:polo|golf\s*shirt|rugby\s*shirt|pique|knit\s*collar)\b|פולו/i.test(txt)) {
    return 'polo_knit';
  }
  if (
    /\b(?:oxford|button[-\s]?down)\b|אוקספורד|כפתורי\s*צווארון/i.test(txt) ||
    Boolean(topUvLayout?.collarInfo?.hasCollarButtons)
  ) {
    return 'oxford_button_down';
  }
  return 'dress_spread';
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / Math.max(1e-5, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

// ─── Pure Length, Headwear Regex & Silhouette Helpers (extracted to garmentLengthProfile.js) ───
import {
  median,
  percentile,
  stripSleeveLengthPhrases,
  RE_MINI_LENGTH,
  RE_KNEE_LENGTH,
  RE_ABOVE_KNEE_LENGTH,
  RE_BELOW_KNEE_LENGTH,
  RE_ANKLE_CULTURAL_ARCHETYPE,
  RE_MIDI_LENGTH,
  RE_EXPLICIT_MAXI_LENGTH,
  RE_MAXI_LENGTH,
  RE_PENCIL_CUT,
  RE_ALINE_FLARE_CUT,
  RE_MERMAID_CUT,
  RE_WRAP_OR_SLIT,
  RE_ONE_SHOULDER,
  RE_SWEETHEART_CUT,
  RE_STRAPLESS_CUT,
  RE_CROP_TOP_CUT,
  RE_COAT_OUTER_CUT,
  RE_HOODED_ITEM,
  RE_HOODIE_SWEATSHIRT_CUT,
  RE_HAT_TRAPPER,
  RE_HAT_LEGIONNAIRE,
  RE_HAT_HIKING_WIDE_BRIM,
  RE_HAT_NEWSBOY,
  RE_HAT_FLAT_CAP,
  RE_HAT_CAP_EXPLICIT,
  RE_HAT_CAP,
  RE_HAT_BEANIE,
  RE_HAT_BERET,
  RE_HAT_COWBOY,
  RE_HAT_HEADBAND,
  RE_HAT_BANDANA,
  RE_HAT_HIJAB,
  RE_HAT_HEADSCARF,
  RE_HAT_BRIMMED,
  RE_DRESS_STRAPLESS,
  RE_DRESS_HALTER,
  RE_DRESS_VNECK,
  RE_DRESS_SQUARE,
  RE_DRESS_SCOOP,
  RE_DRESS_HIGH_NECK,
  RE_DRESS_SLEEVELESS,
  HEM_LANDMARKS,
  resolveHemLandmarkY,
  resolveGarmentLength,
  extractApparelSilhouetteProfile,
} from './garmentLengthProfile.js';
export {
  RE_MINI_LENGTH,
  RE_KNEE_LENGTH,
  RE_ABOVE_KNEE_LENGTH,
  RE_BELOW_KNEE_LENGTH,
  RE_ANKLE_CULTURAL_ARCHETYPE,
  RE_MIDI_LENGTH,
  RE_EXPLICIT_MAXI_LENGTH,
  RE_MAXI_LENGTH,
  RE_PENCIL_CUT,
  RE_ALINE_FLARE_CUT,
  RE_MERMAID_CUT,
  RE_WRAP_OR_SLIT,
  RE_ONE_SHOULDER,
  RE_SWEETHEART_CUT,
  RE_STRAPLESS_CUT,
  RE_CROP_TOP_CUT,
  RE_COAT_OUTER_CUT,
  RE_HOODED_ITEM,
  RE_HOODIE_SWEATSHIRT_CUT,
  RE_HAT_TRAPPER,
  RE_HAT_LEGIONNAIRE,
  RE_HAT_HIKING_WIDE_BRIM,
  RE_HAT_NEWSBOY,
  RE_HAT_FLAT_CAP,
  RE_HAT_CAP_EXPLICIT,
  RE_HAT_CAP,
  RE_HAT_BEANIE,
  RE_HAT_BERET,
  RE_HAT_COWBOY,
  RE_HAT_HEADBAND,
  RE_HAT_BANDANA,
  RE_HAT_HIJAB,
  RE_HAT_HEADSCARF,
  RE_HAT_BRIMMED,
  HEM_LANDMARKS,
  resolveHemLandmarkY,
  resolveGarmentLength,
  extractApparelSilhouetteProfile,
};


// ─── Anatomical Clearance Floor Helpers ───

const SIDE_FLANK_COS_CUT = 0.42; // |theta| in [65.2°, 114.8°] routes to Group 2 seamless fabric tile when enabled
const SIDE_FLANK_THETA_CUT = Math.acos(SIDE_FLANK_COS_CUT); // ~1.1374 rad

function sampleMinLowerEnvelope(y, isMale, offset, getTorsoSlice, getLegSlice) {
  const torso = getTorsoSlice(Math.max(0.65, y), isMale);
  const yCrotch = isMale ? 0.86 : 0.82;
  if (y >= yCrotch) {
    return {
      rx: torso.rx + offset,
      cz: torso.cz,
      rzFront: (torso.rzFront || torso.rz) + offset,
      rzBack: (torso.rzBack || torso.rz) + offset,
    };
  }

  const leg = getLegSlice(y, isMale);
  const hipPeak = getTorsoSlice(isMale ? 0.90 : 0.88, isMale);
  const belowCrotchT = 1 - smoothstep(yCrotch - 0.18, yCrotch, y);

  // Full outer leg/calf span with smooth transition from crotch downward so calves
  // (male |x| up to 0.209m at y=0.36..0.48, female |x| up to 0.210m at y=0.34..0.40) never pierce skirts/dresses.
  const legOuterRx = leg.cx + leg.r * (isMale ? 1.08 : 1.06) + offset + (isMale ? 0.005 : 0.002) * belowCrotchT;
  const rx = Math.max(torso.rx * (1 - 0.12 * belowCrotchT) + offset, legOuterRx);

  // Smooth C1-continuous gravity drape in Z with 2-leg super-ellipse corner clearance:
  // At x = ±(leg.cx + 0.58 * leg.r), a single centered super-ellipse narrows by (1 - (x/rx)^2)^(exp/2);
  // inflating rzBack/rzFront smoothly by 1/cornerFactor guarantees zero posterolateral calf or knee hem holes.
  const cz = torso.cz * (1 - belowCrotchT * 0.60) + leg.cz * (belowCrotchT * 0.60);
  const calfFrontBound = leg.cz + (leg.rzFront || leg.r) * 1.12 + offset + 0.008 * belowCrotchT;
  const calfBackBound = leg.cz - (leg.rzBack || leg.r) * 1.14 - offset - 0.010 * belowCrotchT;
  const hipFront = hipPeak.cz + (hipPeak.rzFront || hipPeak.rz) + offset;
  const hipBack = hipPeak.cz - (hipPeak.rzBack || hipPeak.rz) - offset;

  const xCorner = Math.min(rx * 0.88, leg.cx + leg.r * 0.58);
  const cosCorner = Math.sqrt(Math.max(0.20, 1 - (xCorner / Math.max(0.05, rx)) ** 2));
  const cornerFactor = 1 - belowCrotchT * (1 - Math.pow(cosCorner, 0.52));
  const reqRzFront = (calfFrontBound - cz) / Math.max(0.55, cornerFactor);
  const reqRzBack = (cz - calfBackBound) / Math.max(0.55, cornerFactor);

  const frontZ = Math.max(
    cz + reqRzFront,
    hipFront * (1 - 0.16 * belowCrotchT) + calfFrontBound * (0.16 * belowCrotchT)
  );
  const backZ = Math.min(
    cz - reqRzBack,
    hipBack * (1 - 0.12 * belowCrotchT) + calfBackBound * (0.12 * belowCrotchT)
  );
  return {
    rx,
    cz,
    rzFront: Math.max(0.055, frontZ - cz),
    rzBack: Math.max(0.055, cz - backZ),
  };
}

function sampleProfileCurve(arr, v) {
  if (!arr || !arr.length) return 1.0;
  const f = clamp(v, 0, 1) * (arr.length - 1);
  const lo = Math.floor(f);
  const hi = Math.min(arr.length - 1, lo + 1);
  return arr[lo] * (1 - (f - lo)) + arr[hi] * (f - lo);
}

/**
 * Resolves a strictly centered, symmetric front torso UV span `{ uCenter, uHalf, uMin, uMax }`
 * so front button plackets and vertical closures align dead-center at `sinT = 0` (`x = 0`)
 * without asymmetric clamping drift.
 */
function resolveTorsoFrontUvSpan({
  topUvLayout = null,
  shellMask = null,
  effHasSleeves = false,
  isArchetypeLongSleeve = false,
  aspect = 0.65,
  isStrapless = false,
  defaultHalf = null,
} = {}) {
  const hasL = topUvLayout && Number.isFinite(topUvLayout.uTorsoL);
  const hasR = topUvLayout && Number.isFinite(topUvLayout.uTorsoR);
  const hasCenter = topUvLayout && Number.isFinite(topUvLayout.uTorsoCenter);
  const hasHalf = topUvLayout && Number.isFinite(topUvLayout.uTorsoHalf) && topUvLayout.uTorsoHalf > 0.04;

  let uCenter = 0.5;
  if (hasCenter) {
    uCenter = clamp(topUvLayout.uTorsoCenter, 0.22, 0.78);
  } else if (hasL && hasR) {
    uCenter = clamp((topUvLayout.uTorsoL + topUvLayout.uTorsoR) * 0.5, 0.22, 0.78);
  } else if (shellMask && Array.isArray(shellMask.runsByRow) && shellMask.runsByRow.length >= 8) {
    // Fallback symmetry center from separated trunk rows in shellMask
    const nxM = Math.max(1, shellMask.nx || 40);
    const nyM = shellMask.runsByRow.length - 1;
    const mids = [];
    for (let r = Math.floor(nyM * 0.30); r <= Math.floor(nyM * 0.85); r++) {
      const runs = (shellMask.runsByRow[r] || []).filter(([a, b]) => (b - a) >= nxM * 0.12);
      if (runs.length >= 3) {
        let best = runs[0];
        let bestD = Infinity;
        for (const run of runs) {
          const d = Math.abs((run[0] + run[1]) * 0.5 - nxM * 0.5);
          if (d < bestD) { bestD = d; best = run; }
        }
        mids.push(((best[0] + best[1]) * 0.5) / nxM);
      }
    }
    if (mids.length >= 4) {
      uCenter = clamp(median(mids), 0.30, 0.70);
    }
  }

  // Guard sleeveless garments (tank tops, camisoles, vests) against interior alpha holes or
  // erroneous sleeve splits that narrow/skew the torso UV box and clip chest graphics (e.g. BACKSTAGE).
  const isSkewedOrNarrowSleeveless =
    !effHasSleeves &&
    !topUvLayout?.placketDetected &&
    hasL &&
    hasR &&
    ((topUvLayout.uTorsoR - topUvLayout.uTorsoL) < 0.70 || Math.abs(uCenter - 0.5) > 0.10);
  if (isSkewedOrNarrowSleeveless) {
    const safeHalf = Number.isFinite(defaultHalf) ? clamp(defaultHalf, 0.36, 0.46) : 0.44;
    return {
      uCenter: 0.5,
      uHalf: safeHalf,
      uHalfLeft: safeHalf,
      uHalfRight: safeHalf,
      uMin: 0.5 - safeHalf,
      uMax: 0.5 + safeHalf,
    };
  }

  let uHalf;
  const spreadSleeves = topUvLayout && topUvLayout.hasHangingSleeves === false;
  const maxAllowedHalf = spreadSleeves ? 0.46 : 0.44;
  if (hasHalf) {
    uHalf = clamp(topUvLayout.uTorsoHalf, 0.08, maxAllowedHalf);
  } else if (hasL && hasR) {
    const safeHalf = Math.min(uCenter - topUvLayout.uTorsoL, topUvLayout.uTorsoR - uCenter);
    const insetRatio = spreadSleeves ? 0.94 : 0.86;
    const rawHalf = safeHalf > 0.05 ? safeHalf * insetRatio : (topUvLayout.uTorsoR - topUvLayout.uTorsoL) * 0.40;
    uHalf = clamp(rawHalf, 0.08, maxAllowedHalf);
  } else if (Number.isFinite(defaultHalf)) {
    uHalf = defaultHalf;
  } else {
    uHalf = isStrapless ? 0.44 : (effHasSleeves ? (isArchetypeLongSleeve || aspect <= 0.78 ? 0.21 : 0.28) : 0.46);
  }

  // Keep symmetric bounds strictly inside [0.02, 0.98] without shifting uCenter.
  // For clean spread-sleeve garments (hasHangingSleeves === false), also expose separate
  // uHalfLeft / uHalfRight reaching ~95% of each torso flank so off-center zippers stay dead-center
  // while bottom-corner logos near uTorsoR remain 100% unclipped on the front view.
  uHalf = Math.min(uHalf, uCenter - 0.02, 0.98 - uCenter);
  let uHalfLeft = uHalf;
  let uHalfRight = uHalf;
  if (spreadSleeves && hasL && hasR) {
    uHalfLeft = clamp((uCenter - topUvLayout.uTorsoL) * 0.95, uHalf, Math.min(0.47, uCenter - 0.015));
    uHalfRight = clamp((topUvLayout.uTorsoR - uCenter) * 0.95, uHalf, Math.min(0.47, 0.985 - uCenter));
  }
  return {
    uCenter,
    uHalf,
    uHalfLeft,
    uHalfRight,
    uMin: uCenter - uHalfLeft,
    uMax: uCenter + uHalfRight,
  };
}

function resolveTorsoVRange(topUvLayout, defaultVTop, defaultVBot) {
  if (
    topUvLayout &&
    Number.isFinite(topUvLayout.vTorsoTop) &&
    Number.isFinite(topUvLayout.vTorsoBot) &&
    topUvLayout.vTorsoTop - topUvLayout.vTorsoBot >= 0.40
  ) {
    const vTop = clamp(topUvLayout.vTorsoTop, 0.72, 0.98);
    const vBot = clamp(topUvLayout.vTorsoBot, 0.02, 0.25);
    if (vTop - vBot >= 0.40) return [vTop, vBot];
  }
  return [defaultVTop, defaultVBot];
}

function sampleTraceArray(arr, t) {
  if (!arr || !arr.length) return 0;
  const f = clamp(t, 0, 1) * (arr.length - 1);
  const i0 = Math.floor(f);
  const i1 = Math.min(arr.length - 1, i0 + 1);
  return arr[i0] * (1 - (f - i0)) + arr[i1] * (f - i0);
}

/**
 * Computes physical meters per 1.0 tile UV repeat matched 1:1 to the front torso's UV scale.
 */
function computeFabricTileWorldScale({
  fabricTileInfo,
  uHalf,
  refTorsoRx,
  vTexSpan,
  ySpan,
}) {
  if (!fabricTileInfo || !fabricTileInfo.enabled) return null;
  const frontHalfArcM = Math.max(0.08, SIDE_FLANK_THETA_CUT * refTorsoRx * 0.92);
  const duDsFront = Math.max(0.10, uHalf / frontHalfArcM);
  const dvDyFront = Math.max(0.10, vTexSpan / Math.max(0.18, ySpan));

  const tileWorldW = Number.isFinite(fabricTileInfo.tileU) && fabricTileInfo.tileU > 0.005
    ? clamp(fabricTileInfo.tileU / duDsFront, 0.04, 0.65)
    : clamp(Number(fabricTileInfo.tileWidthM) || 0.14, 0.04, 0.65);
  const tileWorldH = Number.isFinite(fabricTileInfo.tileV) && fabricTileInfo.tileV > 0.005
    ? clamp(fabricTileInfo.tileV / dvDyFront, 0.04, 0.65)
    : clamp(Number(fabricTileInfo.tileHeightM) || 0.14, 0.04, 0.65);

  return { tileWorldW, tileWorldH };
}

/**
 * Appends duplicated side-flank quads (`|cosMid| < SIDE_FLANK_COS_CUT`) using isotropic
 * world-space arc-length UVs onto Group 2 (`tileIndices`) AFTER sleeve vertices so
 * `armscyeMeta` torso/sleeve ranges stay intact, and records `[primaryIdx, flankIdx]`
 * seam pairs so normals weld seamlessly across front/side/back boundaries.
 */
function appendSideFlankTileStrip({
  verts,
  uvs,
  deformWeights = null,
  tileIndices,
  ny,
  nx,
  yBottomRef: _yBottomRef,
  tileWorldW,
  tileWorldH,
  ySlitTop = null,
}) {
  const seamWeldPairs = [];
  // Identify contiguous left (theta < 0) and right (theta > 0) side-flank quad column spans
  const leftCols = [];
  const rightCols = [];
  for (let j = 0; j < nx; j++) {
    const thetaMid = -Math.PI + ((j + 0.5) / nx) * 2 * Math.PI;
    if (Math.abs(Math.cos(thetaMid)) < SIDE_FLANK_COS_CUT) {
      if (thetaMid < 0) leftCols.push(j);
      else rightCols.push(j);
    }
  }

  for (const cols of [leftCols, rightCols]) {
    if (!cols.length) continue;
    const jMin = cols[0];
    const jMax = cols[cols.length - 1];
    const nColVerts = (jMax - jMin) + 2; // inclusive of boundary vertex columns jMin..jMax+1
    const stripStart = verts.length / 3;

    // Pre-integrate true 3D meridian arc length down each column so bust/waist slopes never stretch weave UVs
    const colArcs = Array.from({ length: nColVerts }, () => new Float32Array(ny + 1));
    for (let k = 0; k < nColVerts; k++) {
      const j = jMin + k;
      let acc = 0;
      for (let i = 0; i <= ny; i++) {
        const origIdx = i * (nx + 1) + j;
        if (i > 0) {
          const prevOrig = (i - 1) * (nx + 1) + j;
          acc += Math.hypot(
            verts[origIdx * 3] - verts[prevOrig * 3],
            verts[origIdx * 3 + 1] - verts[prevOrig * 3 + 1],
            verts[origIdx * 3 + 2] - verts[prevOrig * 3 + 2]
          );
        }
        colArcs[k][i] = acc;
      }
    }

    for (let i = 0; i <= ny; i++) {
      let sArc = 0;
      let prevX = 0;
      let prevZ = 0;
      for (let k = 0; k < nColVerts; k++) {
        const j = jMin + k;
        const origIdx = i * (nx + 1) + j;
        const x = verts[origIdx * 3];
        const y = verts[origIdx * 3 + 1];
        const z = verts[origIdx * 3 + 2];
        if (k > 0) {
          sArc += Math.hypot(x - prevX, z - prevZ);
        }
        prevX = x;
        prevZ = z;

        const flankIdx = verts.length / 3;
        verts.push(x, y, z);
        if (deformWeights) deformWeights.push(1.0);
        const totalColArc = colArcs[k][ny];
        const arcFromHem = Math.max(0, totalColArc - colArcs[k][i]);
        uvs.push(sArc / tileWorldW, arcFromHem / tileWorldH);
        // Weld normals on boundary edges (k === 0 and k === nColVerts - 1) so lighting is 100% continuous
        if (k === 0 || k === nColVerts - 1) {
          seamWeldPairs.push(origIdx, flankIdx);
        }
      }
    }

    for (let i = 0; i < ny; i++) {
      for (let k = 0; k < nColVerts - 1; k++) {
        const j = jMin + k;
        const a = stripStart + i * nColVerts + k;
        const b = a + 1;
        const c = a + nColVerts;
        const d = c + 1;
        if (Number.isFinite(ySlitTop)) {
          const thetaMid = -Math.PI + ((j + 0.5) / nx) * 2 * Math.PI;
          const yQuadMid = 0.25 * (verts[a * 3 + 1] + verts[b * 3 + 1] + verts[c * 3 + 1] + verts[d * 3 + 1]);
          if (Math.abs(Math.cos(thetaMid)) < SIDE_SLIT_COS_CUT && yQuadMid < ySlitTop) continue;
        }
        tileIndices.push(a, c, b, b, c, d);
      }
    }
  }

  return seamWeldPairs.length ? new Int32Array(seamWeldPairs) : null;
}

/**
 * Averages and normalizes vertex normals across duplicated UV-seam vertex pairs
 * (`geo.userData.seamWeldPairs`) so Group 0/1/2 boundaries shade with 0° crease.
 */
export function weldGarmentSeamNormals(geo) {
  const pairs = geo?.userData?.seamWeldPairs;
  const normAttr = geo?.attributes?.normal;
  if (!pairs || !pairs.length || !normAttr) return;
  for (let p = 0; p < pairs.length; p += 2) {
    const a = pairs[p];
    const b = pairs[p + 1];
    if (a < 0 || b < 0 || a >= normAttr.count || b >= normAttr.count) continue;
    const nx = normAttr.getX(a) + normAttr.getX(b);
    const ny = normAttr.getY(a) + normAttr.getY(b);
    const nz = normAttr.getZ(a) + normAttr.getZ(b);
    const len = Math.hypot(nx, ny, nz) || 1;
    const ux = nx / len;
    const uy = ny / len;
    const uz = nz / len;
    normAttr.setXYZ(a, ux, uy, uz);
    normAttr.setXYZ(b, ux, uy, uz);
  }
  normAttr.needsUpdate = true;
}

/**
 * Integrates true 3D surface arc length (in metres) horizontally and vertically across a
 * topological `(ny + 1) x (nx + 1)` grid so fabric weaves stay undistorted across bust/waist curves.
 */
function computeTorsoMetricGrid(verts, ny, nx, startVertIdx = 0) {
  const count = (ny + 1) * (nx + 1);
  const clothArcs = new Float32Array(count * 2);
  const vArcFracs = new Float32Array(count);

  // Horizontal ring distance in metres (`0 -> circumference`)
  for (let i = 0; i <= ny; i++) {
    let hAcc = 0;
    for (let j = 0; j <= nx; j++) {
      const localIdx = i * (nx + 1) + j;
      const vIdx = startVertIdx + localIdx;
      if (j > 0) {
        const pIdx = vIdx - 1;
        hAcc += Math.hypot(verts[vIdx * 3] - verts[pIdx * 3], verts[vIdx * 3 + 2] - verts[pIdx * 3 + 2]);
      }
      clothArcs[localIdx * 2] = hAcc;
    }
  }

  // Vertical meridian 3D distance in metres (`0 -> total drop`), plus normalized `[0..1]` per column
  for (let j = 0; j <= nx; j++) {
    let vAcc = 0;
    for (let i = 0; i <= ny; i++) {
      const localIdx = i * (nx + 1) + j;
      const vIdx = startVertIdx + localIdx;
      if (i > 0) {
        const upIdx = vIdx - (nx + 1);
        vAcc += Math.hypot(
          verts[vIdx * 3 + 1] - verts[upIdx * 3 + 1],
          verts[vIdx * 3 + 2] - verts[upIdx * 3 + 2]
        );
      }
      clothArcs[localIdx * 2 + 1] = vAcc;
    }
    const totalCol = Math.max(1e-5, clothArcs[(ny * (nx + 1) + j) * 2 + 1]);
    for (let i = 0; i <= ny; i++) {
      const localIdx = i * (nx + 1) + j;
      vArcFracs[localIdx] = clothArcs[localIdx * 2 + 1] / totalCol;
    }
  }

  return { clothArcs, vArcFracs };
}

/**
 * Turns a free cloth boundary row under along a half-circle roll (`phi ∈ [0, 0.96*PI]`)
 * with an inward-tucked return strip sitting at `-(2r + 0.2mm)` to prevent razor-thin CG edges
 * and underside dark gaps (3d-cloth-material Rule #9 & Gotcha #8).
 */
function appendTurnedUnderEdgeStrip({
  verts,
  uvs,
  deformWeights,
  lapelProfiles,
  clothArcs,
  edgeIndices,
  prevIndices,
  baseArcs = null,
  czAtY,
  radius = 0.0017,
  returnDepth = 0.011,
  partKind = 0.14,
  baseFoldT = 0.0,
  uvNudgeSign = 1.0,
  reverseWinding = false,
  clampPointFn = null,
  tipWFn = null,
  sideSignFn = null,
  routeQuadIndices,
}) {
  const nCols = edgeIndices.length;
  if (nCols < 2 || radius <= 0) return;

  // Profile steps: 0.35pi, 0.70pi, 0.96pi curve, then inner facing return at 2r + 0.2mm
  const phis = [0.35 * Math.PI, 0.70 * Math.PI, 0.96 * Math.PI];
  const rowIndices = [edgeIndices];
  const nSteps = phis.length + 1; // 3 curve rings + 1 inner return ring

  for (let sIdx = 0; sIdx < nSteps; sIdx++) {
    const ring = new Int32Array(nCols);
    const isReturn = sIdx === nSteps - 1;
    const phi = isReturn ? Math.PI : phis[sIdx];
    const stepFrac = (sIdx + 1) / nSteps;

    for (let k = 0; k < nCols; k++) {
      const eIdx = edgeIndices[k];
      const pIdx = prevIndices[k];
      const ex = verts[eIdx * 3];
      const ey = verts[eIdx * 3 + 1];
      const ez = verts[eIdx * 3 + 2];
      const px = verts[pIdx * 3];
      const py = verts[pIdx * 3 + 1];
      const pz = verts[pIdx * 3 + 2];

      let tx = ex - px;
      let ty = ey - py;
      let tz = ez - pz;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen;
      ty /= tLen;
      tz /= tLen;

      const cz = czAtY ? czAtY(ey) : 0;
      let nxOut = ex;
      let nzOut = ez - cz;
      const nLen = Math.hypot(nxOut, nzOut) || 1;
      nxOut /= nLen;
      nzOut /= nLen;

      let vx;
      let vy;
      let vz;
      let stepArcM;
      if (isReturn) {
        const backOffset = 2.0 * radius + 0.0002;
        vx = ex - tx * returnDepth - nxOut * backOffset;
        vy = ey - ty * returnDepth;
        vz = ez - tz * returnDepth - nzOut * backOffset;
        stepArcM = radius * 0.96 * Math.PI + returnDepth;
      } else {
        const sPhi = Math.sin(phi);
        const cOff = 1.0 - Math.cos(phi);
        vx = ex + tx * (radius * sPhi) - nxOut * (radius * cOff);
        vy = ey + ty * (radius * sPhi);
        vz = ez + tz * (radius * sPhi) - nzOut * (radius * cOff);
        stepArcM = radius * phi;
      }

      if (clampPointFn) {
        const clamped = clampPointFn(k, vx, vy, vz);
        if (clamped) {
          vx = clamped[0];
          vy = clamped[1];
          vz = clamped[2];
        }
      }

      const newIdx = verts.length / 3;
      verts.push(vx, vy, vz);
      ring[k] = newIdx;

      const origU = uvs[eIdx * 2];
      const origV = uvs[eIdx * 2 + 1];
      // Nudge UV slightly inside opaque interior margin so turned-under return never samples transparent fringe
      uvs.push(origU, clamp(origV + uvNudgeSign * stepFrac * 0.014, 0.02, 0.98));
      deformWeights.push(deformWeights[eIdx] ?? 1.0);

      const arcU = baseArcs ? baseArcs[k * 2] : (clothArcs[eIdx * 2] || 0);
      const arcV = (baseArcs ? baseArcs[k * 2 + 1] : (clothArcs[eIdx * 2 + 1] || 0)) + stepArcM;
      clothArcs.push(arcU, arcV);

      const foldT = clamp(baseFoldT + (1.0 - baseFoldT) * stepFrac, 0, 1);
      const tipW = tipWFn ? tipWFn(k, nCols) : 1.0;
      const sideS = sideSignFn ? sideSignFn(k, nCols, vx) : (vx >= 0 ? 1.0 : -1.0);
      lapelProfiles.push(partKind, foldT, tipW, sideS);
    }
    rowIndices.push(ring);
  }

  for (let r = 0; r < nSteps; r++) {
    const topRow = rowIndices[r];
    const botRow = rowIndices[r + 1];
    for (let k = 0; k < nCols - 1; k++) {
      if (reverseWinding) {
        routeQuadIndices(k, topRow[k], topRow[k + 1], botRow[k], botRow[k + 1]);
      } else {
        routeQuadIndices(k, topRow[k], botRow[k], topRow[k + 1], botRow[k + 1]);
      }
    }
  }
}

// ─── 1. Parametric 3D Dress Builder ───

/**
 * Builds a complete, 360° watertight Dress geometry (bodice + neckline cut + skirt + sleeves)
 * sculpted directly from the photographed silhouette and cut parameters.
 */
const SIDE_SLIT_COS_CUT = 0.17; // ~19° bilateral side slit when side_slits !== 'none'

function resolveAnatomySilhouetteShape(garment, silhouetteShapeArg = null, { isBottom = false, isTop = false } = {}) {
  const raw = String(
    silhouetteShapeArg ||
      garment?.garment_anatomy?.silhouette_shape ||
      garment?.rawItem?.garment_anatomy?.silhouette_shape ||
      ''
  ).toLowerCase().trim();
  if (!raw) return null;
  switch (raw) {
    case 'fitted':
    case 'slim':
    case 'bodycon':
    case 'pencil':
      return isBottom ? 'slim' : 'pencil';
    case 'straight':
    case 'column':
    case 'regular':
      return 'straight';
    case 'a_line':
    case 'aline':
      return 'aline';
    case 'flared':
    case 'flare':
    case 'wide':
      return isBottom ? 'flared' : (isTop ? 'flared' : 'aline');
    case 'mermaid':
      return isTop ? 'straight' : 'mermaid';
    case 'boxy':
    case 'oversized':
      return isTop ? 'boxy' : (isBottom ? 'wide' : 'straight');
    case 'draped':
    case 'loose':
      return isTop ? 'draped' : (isBottom ? 'wide' : 'aline');
    case 'ballgown':
      return 'ballgown';
    default:
      return null;
  }
}

function resolveAnatomySideSlits(garment, sideSlitsArg = null) {
  const raw = String(
    sideSlitsArg ||
      garment?.garment_anatomy?.side_slits ||
      garment?.rawItem?.garment_anatomy?.side_slits ||
      ''
  ).toLowerCase().trim();
  if (raw === 'short' || raw === 'knee' || raw === 'thigh' || raw === 'none') return raw;
  return 'none';
}

function resolveSideSlitTopY({ sideSlits, yBottom, yHip, isMale = false }) {
  if (!sideSlits || sideSlits === 'none') return null;
  const span = yHip - yBottom;
  if (span < 0.08) return null;
  if (sideSlits === 'short') {
    return clamp(yBottom + Math.min(0.18, Math.max(0.08, span * 0.30)), yBottom + 0.04, yHip - 0.01);
  }
  if (sideSlits === 'knee') {
    return clamp(isMale ? 0.56 : 0.54, yBottom + 0.06, yHip - 0.01);
  }
  if (sideSlits === 'thigh') {
    return clamp(isMale ? 0.74 : 0.72, yBottom + 0.08, yHip - 0.01);
  }
  return null;
}

const FRONT_OPENING_CLOSURES = new Set(['button_up', 'zip_up', 'wrap', 'open_front']);

function resolveHasFrontOpening({ garment = null, closureStyle = null, hasFrontOpeningArg = null, isOuterwear = false, isRobe = false } = {}) {
  if (typeof hasFrontOpeningArg === 'boolean') return hasFrontOpeningArg;
  const ga = garment?.garment_anatomy || garment?.rawItem?.garment_anatomy || null;
  const effClosure = String(closureStyle || ga?.closure_style || '').toLowerCase().trim();
  if (FRONT_OPENING_CLOSURES.has(effClosure)) return true;
  if (ga?.has_front_opening === true) return true;
  if (ga?.has_front_opening === false && !isRobe) return false;
  if (effClosure === 'pullover') return false;
  return Boolean(isRobe || (isOuterwear && ga?.has_front_opening === true));
}

const VALID_SLEEVE_CUT_STYLES = new Set(['standard', 'raglan', 'puff', 'bell', 'cap', 'cold_shoulder']);

function resolveNormalizedSleeveCutStyle(sleeveCutStyleArg = null, garment = null) {
  const raw = String(
    sleeveCutStyleArg ||
      garment?.garment_anatomy?.sleeve_cut_style ||
      garment?.rawItem?.garment_anatomy?.sleeve_cut_style ||
      'standard'
  ).toLowerCase().trim();
  return VALID_SLEEVE_CUT_STYLES.has(raw) ? raw : 'standard';
}

function resolveSleeveFactorFromAnatomy(garment) {
  const sl = garment?.garment_anatomy?.sleeve_length || garment?.rawItem?.garment_anatomy?.sleeve_length;
  switch (sl) {
    case 'sleeveless': return 0;
    case 'cap': return 0.18;
    case 'short': return 0.50;
    case 'elbow':
    case 'three_quarter': return 0.65;
    case 'long': return 1.0;
    default: return null;
  }
}

/**
 * Appends orthonormal articulated arm-axis sleeves with seamless anatomical deltoid cap
 * and exact avatar wrist reach across tops, blazers, robes, kurtas, sherwanis, and dresses.
 */
function appendArmSleevesToGeometry({
  verts,
  uvs,
  deformWeights = null,
  frontIndices,
  backIndices,
  tileIndices = null,
  fabricTileConfig = null,
  topUvLayout = null,
  isMale,
  effSleeveFactor,
  sleeveEase,
  sleeveCuffScale = 1.0,
  isOneShoulder = false,
  oneShoulderSign = 1,
  resolvedNeck: _resolvedNeck = 'crew_neck',
  yTop: _yTop,
  yShoulder,
  shoulderAcromionRx,
  effLayerOffset: _effLayerOffset,
  torsoCzAtArmscye = null,
  shellMask = null,
  sleeveCutStyle = 'standard',
}) {
  const cutStyle = VALID_SLEEVE_CUT_STYLES.has(sleeveCutStyle) ? sleeveCutStyle : 'standard';
  const sides = [-1, 1];
  const torsoVertCount = verts.length / 3;
  const minRoofYFilter = isMale ? 1.24 : 1.18;
  const torsoRoofPts = [];
  for (let i = 0; i < torsoVertCount; i++) {
    const ty = verts[i * 3 + 1];
    const tx = verts[i * 3];
    if (ty >= minRoofYFilter && Math.abs(tx) >= 0.08) {
      torsoRoofPts.push([tx, ty, verts[i * 3 + 2]]);
    }
  }
  const yAcromion = isMale ? 1.478 : 1.418;
  const yShoulderCapRoof = Math.min(yAcromion, (Number.isFinite(yShoulder) ? yShoulder : yAcromion) + 0.002);
  const nySleeve = Math.max(12, Math.round(24 * Math.min(1.0, effSleeveFactor * 1.35)));
  const nxSleeve = 20;
  const effArmscyeCz = Number.isFinite(torsoCzAtArmscye) ? torsoCzAtArmscye : (isMale ? 0.020 : 0.018);

  // Calibrated directly against avatar_male_1.glb (wrist crease y=1.00, x=0.445) & avatar_female_1.glb (y=0.90, x=0.409)
  const armPts = isMale
    ? [
        [0.142, 1.406, 0.006],
        [0.208, 1.382, -0.008],
        [0.282, 1.258, -0.011],
        [0.364, 1.128, 0.010],
        [0.448, 0.996, 0.021],
      ]
    : [
        [0.128, 1.340, 0.014],
        [0.184, 1.298, 0.008],
        [0.244, 1.174, 0.000],
        [0.324, 1.038, 0.006],
        [0.408, 0.902, 0.018],
      ];
  const armR = isMale
    ? [0.094, 0.088, 0.072, 0.058, 0.045]
    : [0.086, 0.073, 0.056, 0.043, 0.036];

  const sampleArmAt = (side, t) => {
    const segs = armPts.length - 1;
    const sc = clamp(t, 0, 1) * segs;
    const k = Math.min(segs - 1, Math.floor(sc));
    const f = sc - k;
    const p0 = armPts[k], p1 = armPts[k + 1];
    const armscyeBlend = 1 - smoothstep(0.0, 0.30, t);
    const zRaw = p0[2] + (p1[2] - p0[2]) * f;
    const pos = [
      side * (p0[0] + (p1[0] - p0[0]) * f),
      p0[1] + (p1[1] - p0[1]) * f,
      zRaw * (1 - armscyeBlend * 0.72) + effArmscyeCz * (armscyeBlend * 0.72),
    ];
    // Smooth tangent across segment joints using central difference so shoulder cap has C1 curvature
    const dt = 0.02;
    const tA = clamp(t - dt, 0, 1) * segs;
    const tB = clamp(t + dt, 0, 1) * segs;
    const kA = Math.min(segs - 1, Math.floor(tA)), fA = tA - kA;
    const kB = Math.min(segs - 1, Math.floor(tB)), fB = tB - kB;
    const xA = armPts[kA][0] + (armPts[kA + 1][0] - armPts[kA][0]) * fA;
    const yA = armPts[kA][1] + (armPts[kA + 1][1] - armPts[kA][1]) * fA;
    const zA = armPts[kA][2] + (armPts[kA + 1][2] - armPts[kA][2]) * fA;
    const xB = armPts[kB][0] + (armPts[kB + 1][0] - armPts[kB][0]) * fB;
    const yB = armPts[kB][1] + (armPts[kB + 1][1] - armPts[kB][1]) * fB;
    const zB = armPts[kB][2] + (armPts[kB + 1][2] - armPts[kB][2]) * fB;
    const tx = side * (xB - xA);
    const ty = yB - yA;
    const tz = zB - zA;
    const tl = Math.hypot(tx, ty, tz) || 1;
    const r = armR[k] + (armR[k + 1] - armR[k]) * f;
    return { pos, tan: [tx / tl, ty / tl, tz / tl], r };
  };

  const vCuff = 0.84 - effSleeveFactor * 0.56;
  const useTile = Boolean(fabricTileConfig && tileIndices);
  const rawTMax = Math.min(1.0, effSleeveFactor);
  const tStart = cutStyle === 'cold_shoulder' ? Math.min(0.18, Math.max(0.08, rawTMax * 0.36)) : 0.0;
  const tMax = cutStyle === 'cap'
    ? Math.min(rawTMax, 0.28)
    : cutStyle === 'cold_shoulder'
      ? Math.max(rawTMax, tStart + 0.18)
      : rawTMax;
  let usedWingTrace = false;
  const sleeveSeamPairs = [];

  for (const side of sides) {
    if (isOneShoulder && side * (oneShoulderSign || 1) > 0) {
      continue;
    }
    const wing = side === -1 ? topUvLayout?.left : topUvLayout?.right;
    const useBandedWing =
      !useTile &&
      Boolean(
        wing?.hasBand &&
        wing.u?.length >= 4 &&
        wing.vBandTop?.length >= 4 &&
        wing.vBandBot?.length >= 4 &&
        wing.vBot?.length >= 4 &&
        effSleeveFactor <= 0.62
      );
    const allowWingTrace = !useTile && !(wing?.hasBand && effSleeveFactor <= 0.62);
    const wingTrace =
      allowWingTrace &&
      wing?.trace &&
      wing.trace.u?.length >= 4 &&
      wing.trace.v?.length >= 4 &&
      wing.trace.perpU?.length >= 4 &&
      wing.trace.perpV?.length >= 4
        ? wing.trace
        : null;
    if (wingTrace || useBandedWing) usedWingTrace = true;
    const [effVCuff, effVTop] = resolveSleeveVSpan(shellMask, side, 0.84, vCuff);
    const startIdx = verts.length / 3;

    // Precompute ring centerline arc length & mean radius for isotropic tiled & wing-trace sleeve UVs
    const ringSamples = [];
    const axisArc = new Float32Array(nySleeve + 1);
    let rSum = 0;
    for (let i = 0; i <= nySleeve; i++) {
      const frac = i / nySleeve;
      const t = tStart + frac * (tMax - tStart);
      const sample = sampleArmAt(side, t);
      ringSamples.push(sample);
      const rootTuck = 0.94 + 0.06 * smoothstep(0.0, 0.24, t);
      let cuffScale = 1 + (sleeveCuffScale - 1) * smoothstep(0.6, 1.0, frac);
      let cutRadiusAdd = 0;
      if (cutStyle === 'puff') {
        cutRadiusAdd = Math.sin(clamp(frac / 0.88, 0, 1) * Math.PI) * 0.030;
        cuffScale *= 1 - 0.16 * smoothstep(0.76, 1.0, frac);
      } else if (cutStyle === 'bell') {
        cuffScale *= 1 + 0.58 * Math.pow(smoothstep(0.38, 1.0, frac), 1.2);
      } else if (cutStyle === 'cap') {
        cuffScale *= 1 - 0.08 * smoothstep(0.65, 1.0, frac);
      }
      rSum += (sample.r + sleeveEase + cutRadiusAdd) * rootTuck * cuffScale;
      if (i > 0) {
        const prev = ringSamples[i - 1].pos;
        const cur = sample.pos;
        axisArc[i] = axisArc[i - 1] + Math.hypot(cur[0] - prev[0], cur[1] - prev[1], cur[2] - prev[2]);
      }
    }
    const totalSleeveArc = Math.max(1e-4, axisArc[nySleeve]);
    // Offset wing-trace start past the buried internal armscye root (armPts[0]->armPts[1]) so
    // upper-arm/raglan stripes (even high shoulder stripes k=2..6) emerge 100% outside the torso.
    const armscyeRootArc = Math.min(totalSleeveArc * 0.34, isMale ? 0.074 : 0.064);
    const visibleSleeveArc = Math.max(1e-4, totalSleeveArc - armscyeRootArc);
    const avgSleeveR = rSum / (nySleeve + 1);
    const circRepeats = useTile
      ? Math.max(1, Math.round((2 * Math.PI * avgSleeveR) / Math.max(0.04, fabricTileConfig.tileWorldW)))
      : 1;

    // For upper-sleeve striped tees (e.g. Adidas 3-stripes), build a 24-vertex angular ring centered
    // on the true upper sleeve ridge (`alpha = 0`, `theta = side * pi/2`) with a hidden underarm seam
    // (`alpha = ±pi`) and a clean duplicated-UV seam at `-THETA_BAND` so zero triangles smear across the band.
    let bandedCols = null;
    if (useBandedWing) {
      const THETA_BAND = 0.42;
      const alphaCenter = -side * 0.06;
      const bandLo = alphaCenter - THETA_BAND;
      const bandHi = alphaCenter + THETA_BAND;
      bandedCols = [];
      for (let k = 0; k <= 8; k++) {
        bandedCols.push({
          alpha: -Math.PI + (k / 8) * (bandLo + Math.PI),
          kind: 'rear',
          f: k / 8,
        });
      }
      for (let k = 0; k <= 6; k++) {
        bandedCols.push({
          alpha: bandLo + (k / 6) * (bandHi - bandLo),
          kind: 'band',
          f: k / 6,
        });
      }
      for (let k = 1; k <= 8; k++) {
        bandedCols.push({
          alpha: bandHi + (k / 8) * (Math.PI - bandHi),
          kind: 'front',
          f: k / 8,
        });
      }
    }

    let nFwd = [0, 0, 1];
    for (let i = 0; i <= nySleeve; i++) {
      const frac = i / nySleeve;
      const t = tStart + frac * (tMax - tStart);
      const { pos, tan, r } = ringSamples[i];
      const dotF = nFwd[0] * tan[0] + nFwd[1] * tan[1] + nFwd[2] * tan[2];
      nFwd = [nFwd[0] - dotF * tan[0], nFwd[1] - dotF * tan[1], nFwd[2] - dotF * tan[2]];
      const nFl = Math.hypot(nFwd[0], nFwd[1], nFwd[2]) || 1;
      nFwd = [nFwd[0] / nFl, nFwd[1] / nFl, nFwd[2] / nFl];
      const nLatRaw = [
        nFwd[1] * tan[2] - nFwd[2] * tan[1],
        nFwd[2] * tan[0] - nFwd[0] * tan[2],
        nFwd[0] * tan[1] - nFwd[1] * tan[0],
      ];

      // Flush anatomical shoulder cap: match anterior/posterior Z fullness across armscye
      // so the sleeve merges continuously into the torso without a recessed shoulder step.
      const capBlend = 1 - smoothstep(0.0, 0.30, t);
      const rootTuck = cutStyle === 'cold_shoulder'
        ? 1.0
        : (0.94 + 0.06 * smoothstep(0.0, 0.24, t));
      let cuffScale = 1 + (sleeveCuffScale - 1) * smoothstep(0.6, 1.0, frac);
      let cutRadiusAdd = 0;
      let raglanLiftY = 0;
      if (cutStyle === 'puff') {
        cutRadiusAdd = Math.sin(clamp(frac / 0.88, 0, 1) * Math.PI) * 0.030;
        cuffScale *= 1 - 0.16 * smoothstep(0.76, 1.0, frac);
      } else if (cutStyle === 'bell') {
        cuffScale *= 1 + 0.58 * Math.pow(smoothstep(0.38, 1.0, frac), 1.2);
      } else if (cutStyle === 'cap') {
        cuffScale *= 1 - 0.08 * smoothstep(0.65, 1.0, frac);
      } else if (cutStyle === 'raglan') {
        raglanLiftY = 0.020 * (1 - smoothstep(0.0, 0.42, frac));
      }
      const effR = (r + sleeveEase + cutRadiusAdd) * rootTuck * cuffScale;
      const effRFwd = effR * (1 + (cutStyle === 'raglan' ? 0.14 : 0.10) * capBlend);
      const effRLat = effR * (cutStyle === 'raglan' ? (1 + 0.10 * capBlend) : 1.0);

      const capClampedVertex = (theta) => {
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const puffBoost = cutStyle === 'puff'
          ? 1.0 + 0.12 * Math.sin(clamp(frac / 0.88, 0, 1) * Math.PI) * (sinT * sinT)
          : 1.0;
        const vx = pos[0] + effRFwd * puffBoost * cosT * nFwd[0] + effRLat * puffBoost * sinT * nLatRaw[0];
        let vy = pos[1] + raglanLiftY + effRFwd * puffBoost * cosT * nFwd[1] + effRLat * puffBoost * sinT * nLatRaw[1];
        const vz = pos[2] + effRFwd * puffBoost * cosT * nFwd[2] + effRLat * puffBoost * sinT * nLatRaw[2];
        if (cutStyle === 'cap' && sinT * side < 0) {
          vy += 0.018 * frac * Math.abs(sinT);
        }
        if (cutStyle !== 'cold_shoulder' && cutStyle !== 'puff' && cutStyle !== 'raglan' && t < 0.46 && vy > pos[1]) {
          let localRoofY = -Infinity;
          for (let ri = 0; ri < torsoRoofPts.length; ri++) {
            const tp = torsoRoofPts[ri];
            if (Math.hypot(tp[0] - vx, tp[2] - vz) < 0.028 && tp[1] > localRoofY) {
              localRoofY = tp[1];
            }
          }
          if (localRoofY > -Infinity && vy > localRoofY - 0.0006) {
            vy = localRoofY - 0.0006;
          }
          const xCapW = smoothstep(shoulderAcromionRx - 0.024, shoulderAcromionRx + 0.002, Math.abs(vx));
          const capW = (1 - smoothstep(0.34, 0.46, t)) * xCapW;
          if (capW > 1e-4) {
            const dxOut = Math.max(0, Math.abs(vx) - shoulderAcromionRx);
            const deltoidCeiling = yShoulderCapRoof - dxOut * 0.92 - dxOut * dxOut * 3.5;
            if (vy > deltoidCeiling) {
              vy = vy * (1 - capW) + deltoidCeiling * capW;
            }
          }
        }
        return [vx, vy, vz, sinT];
      };

      if (useBandedWing && bandedCols) {
        const ringBase = verts.length / 3;
        const bandRootArc = Math.min(totalSleeveArc * 0.25, isMale ? 0.054 : 0.046);
        const rawSFrac = clamp((axisArc[i] - bandRootArc) / Math.max(1e-4, totalSleeveArc - bandRootArc), 0, 1);
        const bStart = clamp(Number(wing.bandStartFrac) || 0, 0, 0.32);
        const sFrac = bStart + (1 - bStart) * rawSFrac;
        const uArm = clamp(sampleTraceArray(wing.u, sFrac), 0.01, 0.99);
        const bt = sampleTraceArray(wing.vBandTop, sFrac);
        const bb = sampleTraceArray(wing.vBandBot, sFrac);
        const vb = sampleTraceArray(wing.vBot, sFrac);
        const vUnder = Math.min(bb - 0.004, vb + 0.010);
        const vRearTop = Math.max(vUnder + 0.004, bb - 0.012);
        for (let c = 0; c < bandedCols.length; c++) {
          const col = bandedCols[c];
          const theta = col.alpha + side * (Math.PI * 0.5);
          const [vx, vy, vz] = capClampedVertex(theta);
          verts.push(vx, vy, vz);
          if (deformWeights) deformWeights.push(1.0);
          let vArm;
          if (col.kind === 'band') {
            vArm = bt * (1 - col.f) + bb * col.f;
          } else if (col.kind === 'rear') {
            vArm = vUnder * (1 - col.f) + vRearTop * col.f;
          } else {
            vArm = bb * (1 - col.f) + vUnder * col.f;
          }
          uvs.push(uArm, clamp(vArm, 0.01, 0.99));
        }
        sleeveSeamPairs.push(ringBase + 0, ringBase + (bandedCols.length - 1));
        sleeveSeamPairs.push(ringBase + 8, ringBase + 9);
        continue;
      }

      let traceU = 0;
      let traceV = 0;
      let tracePerpU = 0;
      let tracePerpV = 0;
      let vTex = 0.5;
      let uSlMin = 0.16;
      let uSlMax = 0.28;
      let uSlCenter = 0.22;
      let uSlHalf = 0.05;
      if (wingTrace) {
        const traceT = clamp((axisArc[i] - armscyeRootArc) / visibleSleeveArc, 0, 1);
        traceU = sampleTraceArray(wingTrace.u, traceT);
        traceV = sampleTraceArray(wingTrace.v, traceT);
        tracePerpU = sampleTraceArray(wingTrace.perpU, traceT);
        tracePerpV = sampleTraceArray(wingTrace.perpV, traceT);
      } else if (!useTile) {
        vTex = effVTop - frac * (effVTop - effVCuff);
        [uSlMin, uSlMax] = sampleOpaqueUSpan(shellMask, vTex, side === -1 ? 'left_sleeve' : 'right_sleeve');
        uSlCenter = (uSlMin + uSlMax) * 0.5;
        uSlHalf = Math.min(0.08, (uSlMax - uSlMin) * 0.48);
      }

      for (let j = 0; j <= nxSleeve; j++) {
        const theta = -Math.PI + (j / nxSleeve) * 2 * Math.PI;
        const [vx, vy, vz, sinT] = capClampedVertex(theta);
        const sArm = (2 / Math.PI) * Math.asin(clamp(sinT, -1, 1));
        verts.push(vx, vy, vz);
        if (deformWeights) deformWeights.push(1.0);
        if (useTile) {
          const uTile = (j / nxSleeve) * circRepeats;
          const vTile = -axisArc[i] / Math.max(0.04, fabricTileConfig.tileWorldH);
          uvs.push(uTile, vTile);
        } else if (wingTrace) {
          const uArm = clamp(traceU + sArm * tracePerpU, 0.01, 0.99);
          const vArm = clamp(traceV + sArm * tracePerpV, 0.01, 0.99);
          uvs.push(uArm, vArm);
        } else {
          const uArm = uSlCenter + sArm * uSlHalf;
          uvs.push(clamp(uArm, uSlMin, uSlMax), clamp(vTex, 0.06, 0.92));
        }
      }
    }
    if (useBandedWing && bandedCols) {
      const stride = bandedCols.length;
      for (let i = 0; i < nySleeve; i++) {
        for (let c = 0; c < stride - 1; c++) {
          if (c === 8) continue; // zero-width rear UV seam step between rear cloth & 3-stripe band
          const a = startIdx + i * stride + c;
          const b = a + 1;
          const cIdx = a + stride;
          const d = cIdx + 1;
          frontIndices.push(a, cIdx, b, b, cIdx, d);
        }
      }
    } else {
      for (let i = 0; i < nySleeve; i++) {
        for (let j = 0; j < nxSleeve; j++) {
          const a = startIdx + i * (nxSleeve + 1) + j;
          const b = a + 1;
          const c = a + (nxSleeve + 1);
          const d = c + 1;
          if (useTile) {
            tileIndices.push(a, c, b, b, c, d);
          } else {
            const thetaMid = -Math.PI + ((j + 0.5) / nxSleeve) * 2 * Math.PI;
            if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
            else backIndices.push(a, c, b, b, c, d);
          }
        }
      }
    }
  }
  return { hasMappedSleeveUvs: usedWingTrace, sleeveSeamPairs };
}

/**
 * Smooths vertex normals across the torso-to-sleeve armscye junction (and welds duplicated
 * UV-seam boundary normals when present) so set-in sleeves and side flanks shade seamlessly
 * without a dark vertical grazing crease.
 */
export function blendSleeveArmscyeNormals(
  geo,
  torsoVertCount,
  { isMale = false, shoulderAcromionRx = 0.21, yShoulder: _yShoulder = 1.44, endVertCount = null } = {}
) {
  weldGarmentSeamNormals(geo);

  const posAttr = geo.attributes?.position;
  const normAttr = geo.attributes?.normal;
  if (!posAttr || !normAttr || torsoVertCount <= 0 || torsoVertCount >= posAttr.count) return;
  const sleeveEnd = Number.isFinite(endVertCount) ? Math.min(posAttr.count, endVertCount) : posAttr.count;
  if (sleeveEnd <= torsoVertCount) return;

  const yArmpit = isMale ? 1.25 : 1.20;
  const upperTorsoIndices = [];

  for (let i = 0; i < torsoVertCount; i++) {
    const y = posAttr.getY(i);
    if (y < yArmpit - 0.04) continue;
    const x = posAttr.getX(i);
    const absX = Math.abs(x);
    if (absX >= shoulderAcromionRx * 0.72) {
      const nx = normAttr.getX(i);
      const ny = normAttr.getY(i);
      const nz = normAttr.getZ(i);
      if (y >= yArmpit && Math.abs(nx) > 0.68) {
        const signX = nx >= 0 ? 1 : -1;
        const targetAbsX = 0.66;
        const targetRem = Math.sqrt(1 - targetAbsX * targetAbsX);
        const rem = Math.hypot(ny, nz);
        if (rem > 0.02) {
          normAttr.setXYZ(i, signX * targetAbsX, (ny / rem) * targetRem, (nz / rem) * targetRem);
        } else {
          const zSign = posAttr.getZ(i) >= 0 ? 1 : -1;
          normAttr.setXYZ(i, signX * targetAbsX, 0.22, zSign * Math.sqrt(Math.max(0.01, targetRem * targetRem - 0.22 * 0.22)));
        }
      }
    }
    if (absX >= 0.09) {
      upperTorsoIndices.push(i);
    }
  }

  if (!upperTorsoIndices.length) {
    normAttr.needsUpdate = true;
    return;
  }

  // Bidirectional soft blend: align sleeve root normals smoothly to torso shoulder contour
  for (let k = torsoVertCount; k < sleeveEnd; k++) {
    const vx = posAttr.getX(k);
    const vy = posAttr.getY(k);
    const absX = Math.abs(vx);
    if (vy < yArmpit - 0.04 || absX > shoulderAcromionRx + 0.075) continue;

    const vz = posAttr.getZ(k);
    const w = (1 - smoothstep(shoulderAcromionRx + 0.008, shoulderAcromionRx + 0.075, absX)) * 0.90;
    if (w <= 0.01) continue;

    let bestIdx = -1;
    let bestD2 = Infinity;
    for (let u = 0; u < upperTorsoIndices.length; u++) {
      const tIdx = upperTorsoIndices[u];
      const tx = posAttr.getX(tIdx);
      if (tx * vx < 0) continue;
      const dx = tx - vx;
      const dy = posAttr.getY(tIdx) - vy;
      const dz = posAttr.getZ(tIdx) - vz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = tIdx;
      }
    }
    if (bestIdx < 0) continue;

    const bx = normAttr.getX(k) * (1 - w) + normAttr.getX(bestIdx) * w;
    const by = normAttr.getY(k) * (1 - w) + normAttr.getY(bestIdx) * w;
    const bz = normAttr.getZ(k) * (1 - w) + normAttr.getZ(bestIdx) * w;
    const bl = Math.hypot(bx, by, bz) || 1;
    normAttr.setXYZ(k, bx / bl, by / bl, bz / bl);
  }
  // Re-weld side-flank seam normals after torso armscye normal softening
  weldGarmentSeamNormals(geo);
  normAttr.needsUpdate = true;
}

export function createRealisticDressGeometry({
  isMale = false,
  hasSleeves = false,
  sleeveFactor = 0.0,
  sleeveCutStyle = 'standard',
  yTop = null,
  yBottom = null,
  layerOffset = 0.010,
  silhouetteShape = null,
  sideSlits = null,
  closureStyle = null,
  hasFrontOpening = null,
  pleated = false,
  graphicPlacement = null,
  garmentText = '',
  garment = null,
  shellMask = null,
  aspect = 0.65,
  fitProfile = null,
  silhouetteProfile = null,
  necklineStyle = null,
  topUvLayout = null,
  fabricTileInfo = null,
  getTorsoSlice = defaultGetTorsoSlice,
  getLegSlice = defaultGetLegSlice,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];

  const profile =
    silhouetteProfile ||
    extractApparelSilhouetteProfile({
      shellMask,
      aspect,
      rawSlot: 'dress',
      isSkirt: false,
      garment,
      garmentText,
    });

  const lowerText = `${garmentText} ${garment?.title || ''} ${garment?.name || ''} ${garment?.neckline || ''} ${garment?.cut || ''} ${garment?.fit || ''}`.toLowerCase();

  const ga = garment?.garment_anatomy || garment?.rawItem?.garment_anatomy || null;
  const isKurta = hasUnicodeTerm(lowerText, RE_KURTA_ARCHETYPE);
  const isRobe = hasUnicodeTerm(lowerText, RE_ROBE_ARCHETYPE);
  const isSleevedCultural = hasUnicodeTerm(lowerText, RE_SLEEVED_CULTURAL_ARCHETYPE);
  const isArchetypeLongSleeve = isKurta || isRobe || isSleevedCultural;
  const anatomyDressSleeve = resolveSleeveFactorFromAnatomy(garment);

  // Resolve neckline cut (explicit text & anatomy take priority, then cutout mask heuristic)
  const isExplicitStrapless = hasUnicodeTerm(lowerText, RE_DRESS_STRAPLESS);
  const isHalter = hasUnicodeTerm(lowerText, RE_DRESS_HALTER);
  const isVNeck = hasUnicodeTerm(lowerText, RE_DRESS_VNECK);
  const isSquareNeck = hasUnicodeTerm(lowerText, RE_DRESS_SQUARE);
  const isScoopNeck = hasUnicodeTerm(lowerText, RE_DRESS_SCOOP);
  const isHighNeck = hasUnicodeTerm(lowerText, RE_DRESS_HIGH_NECK);

  const maskNeckAllowed = profile?.necklineFromMask &&
    !(profile.necklineFromMask === 'strapless' && (isArchetypeLongSleeve || (hasSleeves && sleeveFactor > 0.05) || (anatomyDressSleeve != null && anatomyDressSleeve > 0.05) || Boolean(profile?.sleeveFromMask)));

  let resolvedNeck = necklineStyle || 'crew_neck';
  if (isExplicitStrapless) resolvedNeck = 'strapless';
  else if (profile?.isOneShoulder || hasUnicodeTerm(lowerText, RE_ONE_SHOULDER)) resolvedNeck = 'one_shoulder';
  else if (isHalter) resolvedNeck = 'halter';
  else if (isVNeck) resolvedNeck = 'v_neck';
  else if (isSquareNeck) resolvedNeck = 'square';
  else if (isScoopNeck) resolvedNeck = 'scoop';
  else if (isHighNeck) resolvedNeck = 'high_neck';
  else if (ga?.neckline) resolvedNeck = ga.neckline === 'collared' ? (isRobe ? 'v_neck' : 'crew_neck') : ga.neckline;
  else if (maskNeckAllowed) resolvedNeck = profile.necklineFromMask;

  // Resolve top and bottom bounds
  const lengthInfo = resolveGarmentLength({
    garment,
    garmentText,
    slot: 'dress',
    isSkirt: false,
    shellMask,
    silhouetteProfile: profile,
    aspect,
    isMale,
  });

  const isStrapless = resolvedNeck === 'strapless';
  const yShoulderBase = isMale ? 1.49 : 1.43;
  const minMandarinTop = isMale ? 1.522 : 1.462;
  let effYTop = Number.isFinite(yTop)
    ? (isStrapless ? Math.min(yTop, isMale ? 1.33 : 1.29) : yTop)
    : (isStrapless ? (isMale ? 1.33 : 1.29) : (isHighNeck ? yShoulderBase + 0.04 : yShoulderBase + 0.02));
  if (!isStrapless && isKurta && (resolvedNeck === 'crew_neck' || resolvedNeck === 'high_neck')) {
    effYTop = Math.max(effYTop, minMandarinTop);
  }
  const effYBottom = Number.isFinite(yBottom) ? yBottom : lengthInfo.yBottom;

  // Determine lower skirt archetype from explicit prop / anatomy / keywords / photo + fitProfile
  const explicitDressShape = silhouetteShape ? resolveAnatomySilhouetteShape(garment, silhouetteShape, { isBottom: false }) : null;
  const anatomyDressShape = resolveAnatomySilhouetteShape(garment, null, { isBottom: false });
  let shape = explicitDressShape || profile?.skirtShape || 'straight';
  if (!explicitDressShape) {
    if (hasUnicodeTerm(lowerText, RE_MERMAID_CUT)) shape = 'mermaid';
    else if (hasUnicodeTerm(lowerText, RE_PENCIL_CUT) || fitProfile?.fit === 'slim') shape = 'pencil';
    else if (hasUnicodeTerm(lowerText, RE_ALINE_FLARE_CUT) || fitProfile?.fit === 'flared') {
      shape = (profile?.hemToHip || 1.25) >= 1.50 ? 'ballgown' : 'aline';
    } else if (anatomyDressShape) {
      shape = anatomyDressShape;
    }
  }
  if ((isArchetypeLongSleeve || isMale) && shape === 'mermaid' && !explicitDressShape && !hasUnicodeTerm(lowerText, RE_MERMAID_CUT)) {
    shape = 'straight';
  }
  if (isArchetypeLongSleeve && shape === 'pencil' && !explicitDressShape && !hasUnicodeTerm(lowerText, RE_PENCIL_CUT)) {
    shape = 'straight';
  }

  const effSideSlits = resolveAnatomySideSlits(garment, sideSlits);
  const effClosureStyle = closureStyle || ga?.closure_style || null;
  const effHasFrontOpening = resolveHasFrontOpening({
    garment,
    closureStyle: effClosureStyle,
    hasFrontOpeningArg: hasFrontOpening,
    isRobe,
  });
  const effSleeveCutStyle = resolveNormalizedSleeveCutStyle(sleeveCutStyle, garment);
  const effPleated = Boolean(pleated || /\b(?:pleat(?:ed|s)?|accordion)\b|קפלים|פליסה/i.test(lowerText));

  // Sleeve setup (structured Vision garment_anatomy + archetype + keyword/cutout wing detection)
  let effSleeveFactor = anatomyDressSleeve != null ? anatomyDressSleeve : (hasSleeves ? sleeveFactor : 0);
  let sleeveCuffScale = 1.0;
  if (!isStrapless && resolvedNeck !== 'halter' && anatomyDressSleeve == null && !hasUnicodeTerm(lowerText, RE_DRESS_SLEEVELESS)) {
    if (isArchetypeLongSleeve) {
      effSleeveFactor = Math.max(effSleeveFactor, 1.0);
    } else if (effSleeveFactor <= 0.05 && profile?.sleeveFromMask) {
      effSleeveFactor = profile.sleeveFromMask.factor;
      sleeveCuffScale = profile.sleeveFromMask.cuffScale || 1.0;
    }
  }
  const effHasSleeves = !isStrapless && resolvedNeck !== 'halter' && effSleeveFactor > 0.05;

  const ny = 34;
  const nx = 40;
  const yWaist = isMale ? 1.08 : 1.05;
  const yHip = isMale ? 0.90 : 0.88;
  const hipTorso = getTorsoSlice(yHip, isMale);
  const crotchTorso = getTorsoSlice(isMale ? 0.86 : 0.82, isMale);
  const hipRefRx = Math.max(hipTorso.rx, crotchTorso.rx) + layerOffset;
  const chestRefRx = getTorsoSlice(isMale ? 1.30 : 1.24, isMale).rx + layerOffset;
  const hipBackZ = hipTorso.cz - (hipTorso.rzBack || hipTorso.rz) - layerOffset - 0.010;
  const hipFrontZ = hipTorso.cz + (hipTorso.rzFront || hipTorso.rz) + layerOffset;

  const yDressShoulder = isMale ? 1.475 : 1.415;
  const shoulderRef = getTorsoSlice(yDressShoulder, isMale).rx + layerOffset;

  const { uCenter: trunkUCenter, uHalf: trunkUHalf } = resolveTorsoFrontUvSpan({
    topUvLayout,
    shellMask,
    effHasSleeves,
    isArchetypeLongSleeve,
    aspect,
    isStrapless,
  });

  const hasSpecialSleeves = Boolean(
    topUvLayout?.left?.hasBand ||
    topUvLayout?.right?.hasBand ||
    topUvLayout?.hasSleeveDetail ||
    topUvLayout?.isColorBlockedSleeves
  );
  const useFabricTile = Boolean(fabricTileInfo && fabricTileInfo.enabled);
  const useSideTile =
    useFabricTile &&
    fabricTileInfo.applyToSides !== false &&
    !(topUvLayout?.isColorBlockedSleeves && !fabricTileInfo.isPatterned && !topUvLayout?.hasHangingSleeves);
  const useSleeveTile = useFabricTile && fabricTileInfo.applyToSleeves !== false && !hasSpecialSleeves;
  const [rawDressVTop, dressVBot] = resolveTorsoVRange(topUvLayout, 0.98, 0.04);
  const dressInteriorRimV =
    topUvLayout?.interiorOpening?.hasInteriorOpening && Number.isFinite(topUvLayout.interiorOpening.vFrontCollarRim)
      ? clamp(topUvLayout.interiorOpening.vFrontCollarRim, 0.66, 0.96)
      : null;
  const dressVTop = dressInteriorRimV !== null ? Math.min(rawDressVTop, dressInteriorRimV) : rawDressVTop;
  const dressVSpan = dressVTop - dressVBot;
  // When Group 2 wraps the side flanks, keep Group 0/1 safely inset inside the clean trunk interior
  // (avoid double-insetting when extractTopPhotoUvLayout already provides an inset uTorsoHalf).
  const hasExplicitDressHalf = Boolean(topUvLayout && Number.isFinite(topUvLayout.uTorsoHalf) && topUvLayout.uTorsoHalf > 0.04);
  const effectiveTrunkUHalf = (useSideTile && !hasExplicitDressHalf) ? trunkUHalf * 0.84 : trunkUHalf;
  const tileScale = useFabricTile
    ? computeFabricTileWorldScale({
        fabricTileInfo,
        uHalf: effectiveTrunkUHalf,
        refTorsoRx: Math.max(chestRefRx, hipRefRx),
        vTexSpan: dressVSpan,
        ySpan: effYTop - effYBottom,
      })
    : null;

  // Pass 1: Compute continuous per-ring cross-section targets across [effYTop .. effYBottom]
  const rings = new Array(ny + 1);
  const isStraightColumn = shape === 'straight';
  const isRelaxedStraightDrape = isStraightColumn && (isArchetypeLongSleeve || isMale);

  for (let i = 0; i <= ny; i++) {
    const vNorm = i / ny;
    const yBase = effYTop - vNorm * (effYTop - effYBottom);
    const torso = getTorsoSlice(Math.max(0.65, yBase), isMale);
    const minEnv = sampleMinLowerEnvelope(yBase, isMale, layerOffset, getTorsoSlice, getLegSlice);

    let targetRx = minEnv.rx;
    let targetRzF = minEnv.rzFront;
    let targetRzB = minEnv.rzBack;
    const cz = minEnv.cz;

    if (yBase < yHip) {
      const belowHipNorm = clamp((yHip - yBase) / Math.max(0.08, yHip - effYBottom), 0, 1);
      let shapeMult = 1.0;
      if (shape === 'pencil') {
        shapeMult = 1.0 - 0.08 * belowHipNorm;
      } else if (shape === 'mermaid') {
        if (belowHipNorm <= 0.58) {
          shapeMult = 1.0 - 0.14 * smoothstep(0.0, 0.58, belowHipNorm);
        } else {
          const flareT = smoothstep(0.58, 1.0, belowHipNorm);
          const photoHemMult = profile ? clamp(profile.hemToHip, 1.18, 1.85) : 1.38;
          shapeMult = 0.86 + (photoHemMult - 0.86) * Math.pow(flareT, 1.15);
        }
      } else if (shape === 'aline' || shape === 'ballgown') {
        const defaultHemMult = shape === 'ballgown' ? 1.75 : 1.38;
        const photoHemMult = profile ? clamp(profile.hemToHip, 1.16, 2.05) : defaultHemMult;
        const flarePow = shape === 'ballgown' ? 0.88 : 1.05;
        shapeMult = 1.0 + (photoHemMult - 1.0) * Math.pow(belowHipNorm, flarePow);
      } else {
        // Straight / column cut obeys gravity: hangs straight/relaxed downward from the hip envelope
        // (NEVER pinches inward below the hip like a pencil skirt)
        const baseStraight = 1.02 + 0.05 * belowHipNorm;
        const photoMult = profile ? clamp(sampleProfileCurve(profile.widthByV, vNorm), 1.00, 1.24) : baseStraight;
        shapeMult = Math.max(baseStraight, baseStraight * 0.55 + photoMult * 0.45);
      }

      if (profile && shape !== 'pencil' && shape !== 'mermaid' && shape !== 'straight') {
        const photoSample = sampleProfileCurve(profile.widthByV, vNorm);
        const clampedPhoto = clamp(photoSample, 1.0, 2.05);
        shapeMult = shapeMult * 0.45 + clampedPhoto * 0.55;
      }

      const scaledRx = hipRefRx * shapeMult;
      targetRx = Math.max(minEnv.rx, scaledRx);

      const radialExcess = Math.max(0, targetRx - minEnv.rx);
      if (isStraightColumn) {
        // Straight gravity drape in Z: hang cleanly down from glute/hip plumb line with full calf clearance
        targetRzF = Math.max(minEnv.rzFront + radialExcess * 0.45, hipFrontZ - cz - 0.014 * belowHipNorm);
        targetRzB = Math.max(minEnv.rzBack + radialExcess * 0.45, cz - hipBackZ);
      } else {
        targetRzF = minEnv.rzFront + radialExcess * 0.58;
        targetRzB = minEnv.rzBack + radialExcess * 0.58;
      }
    } else if (yBase >= yWaist) {
      const yNeckLine = effHasSleeves ? yDressShoulder : (isMale ? 1.48 : 1.42);
      const yBustSmooth = isMale ? 1.26 : 1.21;
      const tChestBlend = smoothstep(yWaist, yBustSmooth, yBase);
      const straightWaistFloor = isRelaxedStraightDrape
        ? Math.max(torso.rx + layerOffset + 0.012, Math.min(chestRefRx, hipRefRx) * 0.91)
        : (torso.rx + (shape === 'pencil' || fitProfile?.fit === 'slim' ? Math.max(0.008, layerOffset) : layerOffset));
      const waistRx = isRelaxedStraightDrape
        ? Math.max(minEnv.rx, straightWaistFloor)
        : Math.min(targetRx, straightWaistFloor);
      if (isStrapless) {
        const chestRx = (isMale ? 0.170 : 0.156) + layerOffset;
        targetRx = waistRx * (1 - tChestBlend) + Math.min(targetRx, chestRx) * tChestBlend;
      } else if (yBase >= yNeckLine) {
        const tCollar = smoothstep(yNeckLine, effYTop, yBase);
        const shoulderEdge = effHasSleeves ? shoulderRef : ((isMale ? 0.170 : 0.154) + layerOffset);
        const isClosedKurtaCollar = isKurta && (resolvedNeck === 'crew_neck' || resolvedNeck === 'high_neck');
        const neckRx = (resolvedNeck === 'halter'
          ? (isMale ? 0.075 : 0.065)
          : (isClosedKurtaCollar ? (isMale ? 0.082 : 0.070) : (isMale ? 0.106 : 0.088))) + layerOffset;
        const slopePow = effHasSleeves ? Math.pow(tCollar, 1.35) : tCollar;
        targetRx = shoulderEdge * (1 - slopePow) + neckRx * slopePow;
      } else {
        const chestBaseRx = torso.rx + layerOffset;
        const ribRx = effHasSleeves ? Math.max(chestBaseRx, (isMale ? 0.178 : 0.162) + layerOffset) : ((isMale ? 0.168 : 0.154) + layerOffset);
        const tShoulder = smoothstep(yBustSmooth, yNeckLine, yBase);
        const shoulderEdge = effHasSleeves ? shoulderRef : ((isMale ? 0.170 : 0.154) + layerOffset);
        const chestShoulderRx = effHasSleeves
          ? (chestBaseRx * 0.55 + (ribRx * (1 - tShoulder) + shoulderEdge * tShoulder) * 0.45)
          : (ribRx * (1 - tShoulder) + shoulderEdge * tShoulder);
        targetRx = waistRx * (1 - tChestBlend) + chestShoulderRx * tChestBlend;
      }
      if (resolvedNeck === 'halter' && !isStrapless) {
        const tHalter = smoothstep(isMale ? 1.28 : 1.22, effYTop, yBase);
        targetRx = targetRx * (1 - tHalter * 0.52);
      }
    } else {
      // Mid-zone between yHip and yWaist: smooth organic transition without side hip bulges or shelves
      const tHipToWaist = smoothstep(yHip, yWaist, yBase);
      if (shape === 'pencil' || fitProfile?.fit === 'slim') {
        targetRx = torso.rx + Math.max(0.008, layerOffset);
        targetRzF = (torso.rzFront || torso.rz) + Math.max(0.008, layerOffset);
        targetRzB = (torso.rzBack || torso.rz) + Math.max(0.008, layerOffset);
      } else if (isRelaxedStraightDrape) {
        const waistSoftRx = Math.max(getTorsoSlice(yWaist, isMale).rx + layerOffset + 0.012, Math.min(chestRefRx, hipRefRx) * 0.91);
        const hipStartRx = hipRefRx * 1.02;
        targetRx = Math.max(minEnv.rx, hipStartRx * (1 - tHipToWaist) + waistSoftRx * tHipToWaist);
        const hipBackSpan = Math.max(minEnv.rzBack, cz - hipBackZ);
        targetRzB = Math.max(minEnv.rzBack, hipBackSpan * (1 - tHipToWaist) + minEnv.rzBack * tHipToWaist);
      } else if (profile && (fitProfile?.fit === 'loose' || fitProfile?.fit === 'oversized')) {
        const easeBonus = fitProfile.fit === 'oversized' ? 0.024 : 0.014;
        const tWaist = 1 - smoothstep(yWaist, effYTop, yBase);
        targetRx = Math.max(minEnv.rx, torso.rx + layerOffset + easeBonus * tWaist);
        targetRzF += easeBonus * 0.65 * tWaist;
        targetRzB += easeBonus * 0.65 * tWaist;
      }
    }

    rings[i] = { vNorm, yBase, targetRx, targetRzF, targetRzB, cz, minEnv };
  }

  // Pass 2: Gentle 2-pass vertical smoothing across interior rings while strictly preserving >= minEnv clearance
  // (eliminates any horizontal crease or step around yHip/yWaist/yShoulder)
  for (let pass = 0; pass < 2; pass++) {
    const nextRx = rings.map((r) => r.targetRx);
    const nextRzF = rings.map((r) => r.targetRzF);
    const nextRzB = rings.map((r) => r.targetRzB);
    const nextCz = rings.map((r) => r.cz);
    for (let i = 1; i < ny; i++) {
      // Preserve crisp collar slope near top 2 rings
      if (rings[i].yBase >= yDressShoulder) continue;
      nextRx[i] = Math.max(
        rings[i].minEnv.rx,
        0.22 * rings[i - 1].targetRx + 0.56 * rings[i].targetRx + 0.22 * rings[i + 1].targetRx
      );
      nextRzF[i] = Math.max(
        rings[i].minEnv.rzFront,
        0.22 * rings[i - 1].targetRzF + 0.56 * rings[i].targetRzF + 0.22 * rings[i + 1].targetRzF
      );
      nextRzB[i] = Math.max(
        rings[i].minEnv.rzBack,
        0.22 * rings[i - 1].targetRzB + 0.56 * rings[i].targetRzB + 0.22 * rings[i + 1].targetRzB
      );
      nextCz[i] = 0.22 * rings[i - 1].cz + 0.56 * rings[i].cz + 0.22 * rings[i + 1].cz;
    }
    for (let i = 1; i < ny; i++) {
      rings[i].targetRx = nextRx[i];
      rings[i].targetRzF = nextRzF[i];
      rings[i].targetRzB = nextRzB[i];
      rings[i].cz = nextCz[i];
    }
  }

  for (let i = 0; i <= ny; i++) {
    const { vNorm, yBase, targetRx, targetRzF, targetRzB, cz, minEnv } = rings[i];
    const flareAmt = Math.max(0, targetRx - minEnv.rx);
    const vTex = dressVTop - vNorm * dressVSpan;

    // Symmetric per-ring UV half-width around trunkUCenter (keeps center buttons dead-center at sinT = 0)
    let uHalfRing = effectiveTrunkUHalf;
    if (yBase >= (isMale ? 1.48 : 1.42)) {
      const tNeck = clamp((yBase - (isMale ? 1.48 : 1.42)) / Math.max(0.01, effYTop - (isMale ? 1.48 : 1.42)), 0, 1);
      uHalfRing = effectiveTrunkUHalf * (1 - tNeck * 0.28);
    } else if (effHasSleeves && yBase < yHip && (shape === 'aline' || shape === 'ballgown')) {
      const tFlaredHem = smoothstep(yHip, effYBottom, yBase);
      const maxFlaredHalf = Math.min(0.40, trunkUCenter - 0.06, 0.94 - trunkUCenter);
      uHalfRing = effectiveTrunkUHalf + Math.max(0, maxFlaredHalf - effectiveTrunkUHalf) * tFlaredHem;
    }

    // Continuous super-ellipse exponents across Y (no sharp jumps at yHip or yWaist)
    const tAboveHip = smoothstep(yHip - 0.08, yHip + 0.10, yBase);
    const tAboveWaist = smoothstep(yWaist - 0.04, yWaist + 0.14, yBase);
    const upperFrontExp = (effHasSleeves && !isStrapless) ? 0.58 : 0.64;
    const upperBackExp = (effHasSleeves && !isStrapless) ? 0.60 : 0.66;
    const midFrontExp = isRelaxedStraightDrape ? 0.56 : 0.62;
    const midBackExp = isRelaxedStraightDrape ? 0.58 : 0.64;
    const frontExp = 0.50 * (1 - tAboveHip) + (midFrontExp * (1 - tAboveWaist) + upperFrontExp * tAboveWaist) * tAboveHip;
    const backExp = 0.52 * (1 - tAboveHip) + (midBackExp * (1 - tAboveWaist) + upperBackExp * tAboveWaist) * tAboveHip;

    for (let j = 0; j <= nx; j++) {
      const uFrac = j / nx;
      const theta = -Math.PI + uFrac * 2 * Math.PI;
      const sinT = (j === 0 || j === nx) ? 0 : Math.sin(theta);
      const cosT = Math.cos(theta);
      const isFront = cosT >= 0;

      // Vertical fabric drapery folds when skirt flares away from body OR explicit pleated skirt
      const pleatWave = effPleated && yBase < yWaist
        ? Math.sin(theta * 14) * 0.015 * smoothstep(yWaist, yHip - 0.06, yBase)
        : (flareAmt > 0.025
            ? Math.sin(theta * 8) * Math.min(0.016, flareAmt * 0.14) * smoothstep(yHip, effYBottom, yBase)
            : 0);
      // Subtle center-front placket ridge when dress has front button/zip opening
      const placketBump = effHasFrontOpening && isFront && (effClosureStyle === 'button_up' || effClosureStyle === 'zip_up') && Math.abs(sinT) < 0.07
        ? 0.0025 * (1 - Math.abs(sinT) / 0.07)
        : 0;

      const x = (targetRx + pleatWave * 0.5) * sinT;

      // Neckline contour carving near upper bodice (first 24% of bodice rings)
      let y = yBase;
      if (vNorm < 0.26) {
        const collarFade = 1 - smoothstep(0.0, 0.26, vNorm);
        const absSin = Math.abs(sinT);
        if (resolvedNeck === 'v_neck' && isFront && absSin < 0.52) {
          const dip = (1 - absSin / 0.52) * 0.135 * collarFade * cosT;
          y -= dip;
        } else if (resolvedNeck === 'scoop' && isFront && absSin < 0.55) {
          const t = absSin / 0.55;
          const dip = (1 - t * t) * 0.095 * collarFade * cosT;
          y -= dip;
        } else if (resolvedNeck === 'square' && isFront && absSin < 0.46) {
          const edge = 1 - smoothstep(0.34, 0.46, absSin);
          y -= edge * 0.090 * collarFade * cosT;
        } else if (resolvedNeck === 'sweetheart' && isFront) {
          const heartDip = absSin < 0.28 ? (1 - absSin / 0.28) * 0.036 : 0;
          y -= heartDip * collarFade;
        } else if (resolvedNeck === 'one_shoulder') {
          const bareSide = profile?.oneShoulderSign || 1;
          const dropFrac = clamp((sinT * bareSide + 0.35) / 1.35, 0, 1);
          y -= dropFrac * 0.115 * collarFade;
        }
      }

      // Asymmetric / high-low hem modulation across lower 35% of skirt
      if (profile?.hasAsymmetricHem && vNorm > 0.65) {
        const hemWeight = smoothstep(0.65, 1.0, vNorm);
        const uBucket = (sinT + 1) * 0.5;
        const lift = sampleProfileCurve(profile.hemLiftByU, uBucket) * Math.max(0.25, effYTop - effYBottom);
        y += lift * hemWeight;
      }

      const bustFactor = Math.max(0, Math.cos(theta * 1.3));
      const bustBulge = y >= 1.12 && y <= 1.34 && !isMale ? 0.025 * bustFactor : 0;
      const frontCos = Math.pow(Math.max(0, cosT), frontExp);
      const backCos = Math.pow(Math.abs(cosT), backExp);
      // Continuous back ease (no hard 1.2cm shelf at y = yHip!)
      const backEase = isStraightColumn
        ? 0.010
        : 0.011 * smoothstep(yHip - 0.14, yHip + 0.08, y);
      const backScapulaAdd = !isFront && !isStrapless
        ? (isMale ? 0.010 : 0.007) * smoothstep(isMale ? 1.20 : 1.18, isMale ? 1.32 : 1.28, y)
        : 0;
      const z = isFront
        ? cz + (targetRzF + bustBulge + pleatWave + placketBump) * frontCos
        : cz - (targetRzB + backEase + backScapulaAdd + pleatWave) * backCos;

      verts.push(x, y, z);

      let uT;
      if (useSideTile) {
        // Linear-in-angle projection across front (|theta| <= 65°) and back (|theta| >= 115°):
        // dead-center at theta=0 / theta=±PI, zero foreshortening smear, zero outer-edge bleed.
        if (isFront) {
          uT = trunkUCenter + clamp(theta / SIDE_FLANK_THETA_CUT, -1, 1) * uHalfRing;
        } else {
          const alphaBack = theta >= 0 ? (Math.PI - theta) : (-Math.PI - theta);
          // Viewer looking at the back sees +X on the left and -X on the right; negate so back graphics/text never mirror.
          uT = trunkUCenter - clamp(alphaBack / SIDE_FLANK_THETA_CUT, -1, 1) * uHalfRing;
        }
      } else {
        const sWrap = 0.30 * sinT + 0.70 * ((2 / Math.PI) * Math.asin(clamp(sinT, -1, 1)));
        uT = trunkUCenter + (isFront ? sWrap : -sWrap) * uHalfRing;
        if (shellMask && !isStrapless && effHasSleeves && vTex > 0.04) {
          const [trunkUMin, trunkUMax] = sampleOpaqueUSpan(shellMask, vTex, 'trunk');
          uT = clamp(uT, trunkUMin, trunkUMax);
        }
      }
      uvs.push(clamp(uT, 0.02, 0.98), clamp(vTex, 0.02, 0.98));
    }
  }

  const frontIndices = [];
  const backIndices = [];
  const tileIndices = [];

  const ySlitTop = resolveSideSlitTopY({ sideSlits: effSideSlits, yBottom: effYBottom, yHip, isMale });

  for (let i = 0; i < ny; i++) {
    for (let j = 0; j < nx; j++) {
      const a = i * (nx + 1) + j;
      const b = a + 1;
      const c = a + (nx + 1);
      const d = c + 1;
      const uFracMid = (j + 0.5) / nx;
      const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
      const cosMid = Math.cos(thetaMid);
      if (Number.isFinite(ySlitTop)) {
        const yQuadMid = 0.25 * (verts[a * 3 + 1] + verts[b * 3 + 1] + verts[c * 3 + 1] + verts[d * 3 + 1]);
        if (Math.abs(cosMid) < SIDE_SLIT_COS_CUT && yQuadMid < ySlitTop) continue;
      }
      if (useSideTile) {
        if (cosMid >= SIDE_FLANK_COS_CUT) {
          frontIndices.push(a, c, b, b, c, d);
        } else if (cosMid <= -SIDE_FLANK_COS_CUT) {
          backIndices.push(a, c, b, b, c, d);
        }
        // |cosMid| < SIDE_FLANK_COS_CUT emitted by appendSideFlankTileStrip onto Group 2
      } else if (cosMid >= 0) {
        frontIndices.push(a, c, b, b, c, d);
      } else {
        backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  // Optional 3D articulated sleeve tubes matching sleeve length & cuff flare
  const torsoVertCount = verts.length / 3;
  const hasAppendedSleeves = effHasSleeves && effSleeveFactor > 0.05;
  let sleeveEndVertCount = torsoVertCount;
  let hasMappedSleeveUvs = false;
  if (hasAppendedSleeves) {
    const sleeveRes = appendArmSleevesToGeometry({
      verts,
      uvs,
      deformWeights: null,
      frontIndices,
      backIndices,
      tileIndices: useSleeveTile ? tileIndices : null,
      fabricTileConfig: useSleeveTile ? tileScale : null,
      topUvLayout,
      isMale,
      effSleeveFactor,
      sleeveEase: layerOffset * 0.45 + 0.006,
      sleeveCuffScale,
      isOneShoulder: resolvedNeck === 'one_shoulder',
      oneShoulderSign: profile?.oneShoulderSign || 1,
      resolvedNeck,
      yTop: effYTop,
      yShoulder: yDressShoulder,
      shoulderAcromionRx: shoulderRef,
      effLayerOffset: layerOffset,
      torsoCzAtArmscye: getTorsoSlice(yDressShoulder - 0.04, isMale).cz,
      shellMask,
      sleeveCutStyle: effSleeveCutStyle,
    });
    hasMappedSleeveUvs = Boolean(sleeveRes?.hasMappedSleeveUvs);
    sleeveEndVertCount = verts.length / 3;
  }

  // Append duplicated side-flank quads AFTER sleeves so armscyeMeta sleeve index range stays exact
  let seamWeldPairs = null;
  if (useSideTile && tileScale) {
    seamWeldPairs = appendSideFlankTileStrip({
      verts,
      uvs,
      deformWeights: null,
      tileIndices,
      ny,
      nx,
      yBottomRef: effYBottom,
      tileWorldW: tileScale.tileWorldW,
      tileWorldH: tileScale.tileWorldH,
      ySlitTop,
    });
  }

  const allIndices = tileIndices.length > 0
    ? [...frontIndices, ...backIndices, ...tileIndices]
    : [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  if (tileIndices.length > 0) {
    geo.addGroup(frontIndices.length + backIndices.length, tileIndices.length, 2);
  }
  geo.userData = {
    ...(geo.userData || {}),
    seamWeldPairs,
  };
  geo.computeVertexNormals();
  const armscyeMeta = hasAppendedSleeves
    ? {
        torsoVertCount,
        sleeveEndVertCount,
        isMale,
        shoulderAcromionRx: shoulderRef,
        yShoulder: yDressShoulder,
        endVertCount: sleeveEndVertCount,
      }
    : null;
  if (hasAppendedSleeves) {
    blendSleeveArmscyeNormals(geo, torsoVertCount, armscyeMeta);
  } else {
    weldGarmentSeamNormals(geo);
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    ...(geo.userData || {}),
    silhouetteShape: shape,
    neckline: resolvedNeck,
    yTop: effYTop,
    yBottom: effYBottom,
    hasSleeves: hasAppendedSleeves,
    sleeveCutStyle: effSleeveCutStyle,
    sideSlits: effSideSlits,
    ySlitTop,
    pleated: effPleated,
    hasFrontOpening: effHasFrontOpening,
    closureStyle: effClosureStyle,
    graphicPlacement: graphicPlacement || null,
    hasMappedSleeveUvs,
    hasFabricTileGroup: tileIndices.length > 0,
    armscyeMeta,
    seamWeldPairs,
  };
  return geo;
}

/**
 * Samples a safe opaque horizontal UV span [uMin, uMax] from `shellMask.runsByRow`
 * at a given texture V coordinate (0 = bottom, 1 = top), inset from cutout edges so
 * UV wrapping never samples dilated studio halo or inter-leg background gaps.
 */
export function sampleOpaqueUSpan(shellMask, vTex, region = 'full') {
  const defaults = {
    full: [0.18, 0.82],
    left_leg: [0.19, 0.40],
    right_leg: [0.60, 0.81],
    left_sleeve: [0.16, 0.28],
    right_sleeve: [0.72, 0.84],
  };
  const fallback = defaults[region] || defaults.full;
  if (!shellMask || !Array.isArray(shellMask.runsByRow) || !shellMask.runsByRow.length) {
    return fallback;
  }
  const nx = Math.max(1, shellMask.nx || 40);
  const ny = Math.max(1, shellMask.ny || shellMask.runsByRow.length - 1);
  const rowIdx = clamp(Math.round((1 - clamp(vTex, 0.02, 0.98)) * ny), 0, shellMask.runsByRow.length - 1);
  let runs = shellMask.runsByRow[rowIdx];
  if (!runs || !runs.length) {
    for (let d = 1; d <= 6; d++) {
      const rUp = shellMask.runsByRow[Math.max(0, rowIdx - d)];
      if (rUp && rUp.length) { runs = rUp; break; }
      const rDn = shellMask.runsByRow[Math.min(shellMask.runsByRow.length - 1, rowIdx + d)];
      if (rDn && rDn.length) { runs = rDn; break; }
    }
  }
  if (!runs || !runs.length) return fallback;

  const uRuns = runs
    .map(([a, b]) => [clamp(a / nx, 0.02, 0.98), clamp(b / nx, 0.02, 0.98)])
    .filter(([a, b]) => b - a >= 0.04);
  if (!uRuns.length) return fallback;

  if (region === 'full') {
    const u0 = uRuns[0][0];
    const u1 = uRuns[uRuns.length - 1][1];
    const span = u1 - u0;
    const inset = Math.max(0.03, span * 0.10);
    return u1 - u0 > inset * 2.2 ? [u0 + inset, u1 - inset] : fallback;
  }

  if (region === 'left_leg' || region === 'right_leg') {
    let seg = null;
    if (uRuns.length >= 2) {
      seg = region === 'left_leg' ? uRuns[0] : uRuns[uRuns.length - 1];
    } else {
      const [u0, u1] = uRuns[0];
      const mid = (u0 + u1) * 0.5;
      seg = region === 'left_leg' ? [u0, mid - 0.03] : [mid + 0.03, u1];
    }
    const span = seg[1] - seg[0];
    const inset = Math.max(0.025, span * 0.16);
    if (span <= inset * 2.2) return fallback;
    return [seg[0] + inset, seg[1] - inset];
  }

  if (region === 'left_sleeve' || region === 'right_sleeve') {
    const isLeft = region === 'left_sleeve';
    let seg = null;
    if (uRuns.length >= 2) {
      seg = isLeft ? uRuns[0] : uRuns[uRuns.length - 1];
      if (seg[1] - seg[0] > 0.34) {
        const wSeg = seg[1] - seg[0];
        seg = isLeft ? [seg[0], seg[0] + wSeg * 0.16] : [seg[1] - wSeg * 0.16, seg[1]];
      }
    } else {
      const [u0, u1] = uRuns[0];
      const w = u1 - u0;
      seg = isLeft ? [u0, u0 + w * 0.16] : [u1 - w * 0.16, u1];
    }
    const span = seg[1] - seg[0];
    const inset = Math.min(span * 0.24, Math.max(0.012, span * 0.18));
    if (span <= inset * 2.1) return fallback;
    return [seg[0] + inset, seg[1] - inset];
  }

  if (region === 'trunk') {
    if (uRuns.length >= 2) {
      let best = null;
      let bestDist = Infinity;
      for (const seg of uRuns) {
        if (seg[1] - seg[0] < 0.14) continue;
        const d = (seg[0] <= 0.5 && seg[1] >= 0.5) ? 0 : Math.min(Math.abs(seg[0] - 0.5), Math.abs(seg[1] - 0.5));
        if (d < bestDist) {
          bestDist = d;
          best = seg;
        }
      }
      if (best) {
        const span = best[1] - best[0];
        const inset = Math.max(0.015, span * 0.04);
        if (span > inset * 2.2) return [best[0] + inset, best[1] - inset];
      }
    }
    return [0.04, 0.96];
  }

  return fallback;
}

/**
 * Resolves the safe vertical texture-V span `[vBotSafe, vTopSafe]` for a sleeve wing
 * from `shellMask.runsByRow` so sleeve UVs never walk off the bottom cuff edge of a
 * photo into a bright cutout halo or transparent margin fill.
 */
export function resolveSleeveVSpan(shellMask, side, defaultVTop = 0.84, defaultVBot = 0.28) {
  const safeFallback = [clamp(defaultVBot, 0.08, defaultVTop - 0.12), defaultVTop];
  if (!shellMask || !Array.isArray(shellMask.runsByRow) || !shellMask.runsByRow.length) {
    return safeFallback;
  }
  const nx = Math.max(1, shellMask.nx || 40);
  const ny = Math.max(1, shellMask.ny || shellMask.runsByRow.length - 1);
  const startRow = clamp(Math.round((1 - defaultVTop) * ny), 0, ny);
  const endRow = clamp(Math.round((1 - 0.06) * ny), startRow, ny);

  let wingRows = 0;
  let splitWingRows = 0;
  let missStreak = 0;
  let lastWingV = null;
  let lastSplitWingV = null;
  for (let r = startRow; r <= endRow; r++) {
    const uRuns = (shellMask.runsByRow[r] || [])
      .map(([a, b]) => [clamp(a / nx, 0.02, 0.98), clamp(b / nx, 0.02, 0.98)])
      .filter(([a, b]) => b - a >= 0.04);
    const hasSplitWing = uRuns.length >= 2 && (
      side < 0
        ? (uRuns[0][0] < 0.34 && uRuns[0][1] < 0.44 && uRuns[1][0] - uRuns[0][1] >= 0.005)
        : (uRuns[uRuns.length - 1][1] > 0.66 && uRuns[uRuns.length - 1][0] > 0.56 && uRuns[uRuns.length - 1][0] - uRuns[uRuns.length - 2][1] >= 0.005)
    );
    const hasOuterArm = uRuns.length === 1 && (
      side < 0 ? uRuns[0][0] < 0.22 : uRuns[0][1] > 0.78
    );
    if (hasSplitWing || hasOuterArm) {
      wingRows++;
      missStreak = 0;
      const vRow = 1 - r / ny;
      lastWingV = vRow;
      if (hasSplitWing) {
        splitWingRows++;
        lastSplitWingV = vRow;
      }
    } else if (wingRows >= 3) {
      missStreak++;
      if (missStreak >= 2) break;
    }
  }

  const effectiveLastV = (splitWingRows >= 3 && lastSplitWingV != null) ? lastSplitWingV : lastWingV;
  if (wingRows < 3 || effectiveLastV == null) {
    return safeFallback;
  }
  const vBotSafe = clamp(Math.max(defaultVBot, effectiveLastV + 0.045), 0.10, defaultVTop - 0.14);
  return [vBotSafe, defaultVTop];
}

// ─── 2. Parametric 3D Bottom Builder (Skirts & Trousers/Shorts) ───

/**
 * Builds a complete, 360° watertight Skirt OR Trousers/Shorts geometry sculpted
 * from the garment's photo silhouette while anchored strictly at the avatar waistline
 * and clearing knees/calves/hips cleanly.
 */
export function createRealisticBottomGeometry({
  isMale = false,
  isSkirt = false,
  isShorts = false,
  yTop = null,
  yHem = null,
  layerOffset = 0.007,
  riseOffset = 0,
  cuffedHem = false,
  pleated = false,
  silhouetteShape = null,
  sideSlits = null,
  closureStyle = null,
  hasFrontOpening = null,
  garmentText = '',
  garment = null,
  shellMask = null,
  aspect = 0.65,
  fitProfile = null,
  silhouetteProfile = null,
  hasBootShoe = false,
  bootCollarY = 0,
  interiorOpening = null,
  getTorsoSlice = defaultGetTorsoSlice,
  getLegSlice = defaultGetLegSlice,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const frontIndices = [];
  const backIndices = [];

  const ga = garment?.garment_anatomy || garment?.rawItem?.garment_anatomy || null;
  const effRiseOffset = Number.isFinite(riseOffset) ? clamp(riseOffset, -0.08, 0.08) : 0;
  const yCrotchRef = isMale ? 0.86 : 0.82;
  const effYTop = Math.max(
    yCrotchRef + 0.08,
    (Number.isFinite(yTop) ? yTop : (isMale ? 1.08 : 1.05)) + effRiseOffset
  );
  const lowerText = `${garmentText} ${garment?.title || ''} ${garment?.name || ''} ${garment?.fit || ''} ${garment?.cut || ''}`.toLowerCase();
  const effPleated = Boolean(pleated || /\b(?:pleat(?:ed|s)?|accordion)\b|קפלים|פליסה/i.test(lowerText));
  const effCuffedHem = Boolean(cuffedHem);
  const effSideSlits = resolveAnatomySideSlits(garment, sideSlits);
  const effClosureStyle = closureStyle || ga?.closure_style || null;
  const effHasFrontOpening = resolveHasFrontOpening({
    garment,
    closureStyle: effClosureStyle,
    hasFrontOpeningArg: hasFrontOpening,
  });

  const profile =
    silhouetteProfile ||
    extractApparelSilhouetteProfile({
      shellMask,
      aspect,
      rawSlot: 'bottom',
      isSkirt,
      garment,
      garmentText,
    });

  // ── A. SKIRT MODE (Pencil / Straight / A-line / Pleated / Mermaid / High-Low / Mini..Maxi) ──
  if (isSkirt) {
    const lengthInfo = resolveGarmentLength({
      garment,
      garmentText,
      slot: 'bottom',
      isSkirt: true,
      shellMask,
      silhouetteProfile: profile,
      aspect,
      isMale,
    });
    const effYHem = Number.isFinite(yHem) ? yHem : lengthInfo.yBottom;

    const explicitSkirtShape = silhouetteShape ? resolveAnatomySilhouetteShape(garment, silhouetteShape, { isBottom: false }) : null;
    const anatomySkirtShape = resolveAnatomySilhouetteShape(garment, null, { isBottom: false });
    let shape = explicitSkirtShape || profile?.skirtShape || 'straight';
    if (!explicitSkirtShape) {
      if (hasUnicodeTerm(lowerText, RE_MERMAID_CUT)) shape = 'mermaid';
      else if (hasUnicodeTerm(lowerText, RE_PENCIL_CUT) || fitProfile?.fit === 'slim') shape = 'pencil';
      else if (hasUnicodeTerm(lowerText, RE_ALINE_FLARE_CUT) || fitProfile?.fit === 'flared') {
        shape = (profile?.hemToHip || 1.25) >= 1.50 ? 'ballgown' : 'aline';
      } else if (anatomySkirtShape) {
        shape = anatomySkirtShape;
      }
    }

    const ny = 28;
    const nx = 40;
    const waistSlice = getTorsoSlice(effYTop, isMale);
    const waistOff = Math.min(layerOffset, 0.0018); // <= 1.8mm physical thickness at waistband
    const rxWaist = waistSlice.rx + waistOff;
    const rzFrontWaist = (waistSlice.rzFront || waistSlice.rz) + waistOff;
    const rzBackWaist = (waistSlice.rzBack || waistSlice.rz) + waistOff;

    for (let i = 0; i <= ny; i++) {
      const vNorm = i / ny;
      const yBase = effYTop - vNorm * (effYTop - effYHem);
      const minEnv = sampleMinLowerEnvelope(yBase, isMale, layerOffset, getTorsoSlice, getLegSlice);
      const tWaistFade = smoothstep(0.0, 0.14, vNorm);

      let targetRx = Math.max(minEnv.rx, rxWaist * (1 - tWaistFade) + minEnv.rx * tWaistFade);
      let targetRzF = Math.max(minEnv.rzFront, rzFrontWaist * (1 - tWaistFade) + minEnv.rzFront * tWaistFade);
      let targetRzB = Math.max(minEnv.rzBack, rzBackWaist * (1 - tWaistFade) + minEnv.rzBack * tWaistFade);

      if (vNorm > 0.08) {
        let shapeScale = 1.0;
        const hipNorm = clamp(vNorm, 0, 1);
        if (shape === 'pencil') {
          // Hug hips & legs cleanly down to ankle/knee without A-line flare
          const photoPencil = profile ? clamp(sampleProfileCurve(profile.widthByV, vNorm), 0.90, 1.06) : 0.96;
          shapeScale = photoPencil;
        } else if (shape === 'mermaid') {
          if (hipNorm <= 0.56) {
            shapeScale = 1.02 - 0.12 * smoothstep(0.15, 0.56, hipNorm);
          } else {
            const flareT = smoothstep(0.56, 1.0, hipNorm);
            const targetHem = profile ? clamp(profile.hemToHip, 1.20, 1.80) : 1.40;
            shapeScale = 0.90 + (targetHem - 0.90) * Math.pow(flareT, 1.15);
          }
        } else if (shape === 'aline' || shape === 'ballgown') {
          const defaultHem = shape === 'ballgown' ? 1.72 : 1.38;
          const photoHem = profile ? clamp(profile.hemToHip, 1.16, 2.0) : defaultHem;
          shapeScale = 1.0 + (photoHem - 1.0) * Math.pow(hipNorm, shape === 'ballgown' ? 0.9 : 1.05);
          if (profile) {
            const pWidth = clamp(sampleProfileCurve(profile.widthByV, vNorm), 1.0, 2.0);
            shapeScale = shapeScale * 0.45 + pWidth * 0.55;
          }
        } else {
          // Straight skirt
          shapeScale = profile ? clamp(sampleProfileCurve(profile.widthByV, vNorm), 0.95, 1.22) : 1.04;
        }

        const hipRef = getTorsoSlice(isMale ? 0.90 : 0.88, isMale).rx + layerOffset;
        const scaledRx = rxWaist * (1 - tWaistFade) + (hipRef * shapeScale) * tWaistFade;
        targetRx = Math.max(minEnv.rx, scaledRx);

        const flareExcess = Math.max(0, targetRx - minEnv.rx);
        targetRzF = Math.max(minEnv.rzFront, targetRzF + flareExcess * 0.55);
        targetRzB = Math.max(minEnv.rzBack, targetRzB + flareExcess * 0.55);
      }

      const flareAmt = Math.max(0, targetRx - minEnv.rx);
      const cz = minEnv.cz;
      const vTex = 0.98 - vNorm * 0.94;

      for (let j = 0; j <= nx; j++) {
        const uFrac = j / nx;
        const theta = -Math.PI + uFrac * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const isFront = cosT >= 0;

        const pleatWave = effPleated
          ? Math.sin(theta * 14) * 0.015 * smoothstep(0.06, 0.85, vNorm)
          : (flareAmt > 0.025
              ? Math.sin(theta * 8) * Math.min(0.015, flareAmt * 0.14) * smoothstep(0.15, 1.0, vNorm)
              : 0);

        let y = yBase;
        if (profile?.hasAsymmetricHem && vNorm > 0.62) {
          const hemWeight = smoothstep(0.62, 1.0, vNorm);
          const uBucket = (sinT + 1) * 0.5;
          const lift = sampleProfileCurve(profile.hemLiftByU, uBucket) * Math.max(0.20, effYTop - effYHem);
          y += lift * hemWeight;
        }

        const x = (targetRx + pleatWave * 0.5) * sinT;
        const frontCos = Math.pow(Math.max(0, cosT), 0.68);
        const backCos = Math.pow(Math.abs(cosT), 0.70);
        const z = isFront
          ? cz + (targetRzF + pleatWave) * frontCos
          : cz - (targetRzB + pleatWave) * backCos;
        verts.push(x, y, z);

        const uT = 0.5 + (isFront ? sinT : -sinT) * 0.44;
        uvs.push(clamp(uT, 0.02, 0.98), clamp(vTex, 0.02, 0.98));
      }
    }

    const yHipSkirt = isMale ? 0.90 : 0.88;
    const ySlitTopSkirt = resolveSideSlitTopY({ sideSlits: effSideSlits, yBottom: effYHem, yHip: yHipSkirt, isMale });
    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nx; j++) {
        const a = i * (nx + 1) + j;
        const b = a + 1;
        const c = a + (nx + 1);
        const d = c + 1;
        const thetaMid = -Math.PI + ((j + 0.5) / nx) * 2 * Math.PI;
        if (Number.isFinite(ySlitTopSkirt)) {
          const yQuadMid = 0.25 * (verts[a * 3 + 1] + verts[b * 3 + 1] + verts[c * 3 + 1] + verts[d * 3 + 1]);
          if (Math.abs(Math.cos(thetaMid)) < SIDE_SLIT_COS_CUT && yQuadMid < ySlitTopSkirt) continue;
        }
        if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }

    const allIndices = [...frontIndices, ...backIndices];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
    geo.clearGroups();
    geo.addGroup(0, frontIndices.length, 0);
    geo.addGroup(frontIndices.length, backIndices.length, 1);
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    geo.userData = {
      ...(geo.userData || {}),
      silhouetteShape: shape,
      yTop: effYTop,
      yBottom: effYHem,
      isSkirt: true,
      riseOffset: effRiseOffset,
      cuffedHem: false,
      pleated: effPleated,
      sideSlits: effSideSlits,
      ySlitTop: ySlitTopSkirt,
      hasFrontOpening: effHasFrontOpening,
      closureStyle: effClosureStyle,
    };
    return geo;
  }

  // ── B. TROUSERS / PANTS / SHORTS MODE ──
  const yWaist = effYTop;
  const yCrotch = isMale ? 0.86 : 0.82;
  const effYHem = Number.isFinite(yHem) ? yHem : (isShorts ? (isMale ? 0.58 : 0.54) : (isMale ? 0.11 : 0.10));
  const rawAnkle = isShorts ? Math.min(effYHem, isMale ? 0.62 : 0.58) : Math.min(effYHem, yCrotch - 0.06);

  const explicitBottomShape = silhouetteShape ? resolveAnatomySilhouetteShape(garment, silhouetteShape, { isBottom: true }) : null;
  const anatomyBottomShape = resolveAnatomySilhouetteShape(garment, null, { isBottom: true });
  const fitMode = fitProfile?.fit || 'regular';
  const photoLegRatio = profile?.legToWaistRatio || null;
  const isExplicitStraight = /(?:^|[^\p{L}\p{N}])(?:straight|regular|classic|relaxed|boyfriend|גזרה\s*ישרה|ישרה|ישר|קלאסי|רגיל)(?=$|[^\p{L}\p{N}])/iu.test(lowerText);
  const isWidePants = explicitBottomShape === 'wide' || (!explicitBottomShape && (fitMode === 'loose' || fitMode === 'oversized' || anatomyBottomShape === 'wide' || (photoLegRatio != null && photoLegRatio >= 0.88)));
  const isFlaredPants = explicitBottomShape === 'flared' || (!explicitBottomShape && (fitMode === 'flared' || anatomyBottomShape === 'flared' || hasUnicodeTerm(lowerText, RE_ALINE_FLARE_CUT)));
  const isSlimPants = explicitBottomShape === 'slim' || (!explicitBottomShape && !isExplicitStraight && (fitMode === 'slim' || anatomyBottomShape === 'slim' || (photoLegRatio != null && photoLegRatio <= 0.32)));

  const isTuckedInBoot = Boolean(hasBootShoe && !isShorts && !isWidePants && !isFlaredPants && bootCollarY >= 0.14);
  const isOverBoot = Boolean(hasBootShoe && !isShorts && (isWidePants || isFlaredPants) && bootCollarY >= 0.14);
  const yAnkle = isTuckedInBoot ? Math.min(yCrotch - 0.08, Math.max(rawAnkle, bootCollarY - 0.11)) : rawAnkle;

  // 1) Upper Pelvis & Waistband Shell (yWaist -> yCrotch)
  // Smoothly morphs from the anatomical waist/hip oval into the EXACT twin-leg
  // figure-8 cross-section at yCrotch so there is 0.0 mm radial/depth step and
  // zero overhanging horizontal lip where the pelvis meets the bifurcated legs.
  const nyPelvis = 16;
  const nxPelvis = 48;
  const pelvisStartIdx = 0;
  const pelvisTexSpan = Math.min(0.42, Math.max(0.22, (yWaist - yCrotch) / Math.max(0.18, yWaist - yAnkle)));

  const resolveUnifiedPelvisV = (targetV) => {
    if (!shellMask || !Array.isArray(shellMask.runsByRow) || !shellMask.runsByRow.length) return targetV;
    const nyM = Math.max(1, shellMask.ny || shellMask.runsByRow.length - 1);
    const nxM = Math.max(1, shellMask.nx || 40);
    const targetRow = clamp(Math.round((1 - clamp(targetV, 0.04, 0.96)) * nyM), 0, nyM);
    const isUnifiedRow = (r) => {
      const uR = (shellMask.runsByRow[r] || [])
        .map(([a, b]) => [a / nxM, b / nxM])
        .filter(([a, b]) => b - a >= 0.04);
      return uR.length === 1 && (uR[0][1] - uR[0][0]) >= 0.18;
    };
    if (isUnifiedRow(targetRow)) return targetV;
    for (let r = targetRow - 1; r >= 0; r--) {
      if (isUnifiedRow(r)) return clamp(1 - r / nyM, 0.14, 0.92);
    }
    return targetV;
  };

  // Shared seam parameters at yCrotch (exact match with leg tube row at y = yCrotch)
  const hipBaseOff = isSlimPants ? 0.0095 : Math.max(0.0095, Math.min(layerOffset, 0.012));
  const hipEase = isWidePants ? 0.005 : (!isSlimPants ? 0.0015 : 0);
  const hipSeamOff = hipBaseOff + hipEase;
  const legTopSlice = getLegSlice(yCrotch, isMale);
  const legTopCx = legTopSlice.cx;
  const legTopCz = legTopSlice.cz;
  const legTopRxOut = Math.max(0.024, legTopSlice.r + hipSeamOff);
  const legTopRzF = Math.max(0.026, (legTopSlice.rzFront || legTopSlice.r) + hipSeamOff);
  const legTopRzB = Math.max(0.026, (legTopSlice.rzBack || legTopSlice.r) + hipSeamOff);
  const legOuterEdge = legTopCx + legTopRxOut;

  for (let i = 0; i <= nyPelvis; i++) {
    const tPelvis = i / nyPelvis;
    const y = yWaist - tPelvis * (yWaist - yCrotch);
    const sliceTorso = getTorsoSlice(y, isMale);
    const fitOff = hipBaseOff + hipEase * smoothstep(0.25, 0.92, tPelvis);

    const sBlend = smoothstep(0.55, 1.0, tPelvis);
    const rxOval = sliceTorso.rx + fitOff;
    const czOval = sliceTorso.cz;
    const rzFrontOval = (sliceTorso.rzFront || sliceTorso.rz) + fitOff;
    const rzBackOval = (sliceTorso.rzBack || sliceTorso.rz) + fitOff + 0.005 * Math.sin(tPelvis * Math.PI);
    const rx = (1 - sBlend) * rxOval + sBlend * legOuterEdge;
    const bottomWaistVTop =
      interiorOpening?.hasInteriorOpening && Number.isFinite(interiorOpening.vFrontCollarRim)
        ? clamp(interiorOpening.vFrontCollarRim, 0.78, 0.94)
        : 0.92;
    const vTex = resolveUnifiedPelvisV(bottomWaistVTop - tPelvis * pelvisTexSpan * 0.88);

    const [uPelvisMin, uPelvisMax] = sampleOpaqueUSpan(shellMask, vTex, 'full');
    const uPelvisCenter = (uPelvisMin + uPelvisMax) * 0.5;
    const uPelvisHalf = (uPelvisMax - uPelvisMin) * 0.5;

    for (let j = 0; j <= nxPelvis; j++) {
      const uFrac = j / nxPelvis;
      const theta = -Math.PI + uFrac * 2 * Math.PI;
      const sinT = (j === 0 || j === nxPelvis) ? 0 : Math.sin(theta);
      const cosT = Math.cos(theta);
      const isFront = cosT >= 0;
      const x = rx * sinT;

      // Upper torso/hip super-ellipse z
      const zOval = isFront
        ? czOval + rzFrontOval * Math.pow(Math.max(0, cosT), 0.65)
        : czOval - rzBackOval * Math.pow(Math.max(0, -cosT), 0.62);

      // Exact stadium-to-twin-leg cross-section at y = yCrotch:
      // - Outer halves (|x| >= legTopCx) match the leg tubes' exact ellipse (0.0 mm step)
      // - Center span (|x| < legTopCx) bridges smoothly across the fly/seat (0.96..1.0)
      //   so the pelvis meets the crotch saddle bridge with zero skin poke and C1 smoothness
      const xFig8 = legOuterEdge * sinT;
      const side = xFig8 >= 0 ? 1 : -1;
      const dx = xFig8 - side * legTopCx;
      let fig8Cos;
      if (Math.abs(xFig8) >= legTopCx) {
        const sLeg = clamp(dx / Math.max(0.01, legTopRxOut), -1, 1);
        fig8Cos = Math.sqrt(Math.max(0, 1 - sLeg * sLeg));
      } else {
        const uMid = 1 - Math.abs(xFig8) / Math.max(0.01, legTopCx);
        fig8Cos = 1.0 - 0.04 * uMid * uMid;
      }
      const zFig8 = isFront
        ? legTopCz + legTopRzF * fig8Cos
        : legTopCz - legTopRzB * fig8Cos;

      const z = (1 - sBlend) * zOval + sBlend * zFig8;
      // Subtle center-front fly placket ridge on zip/button trousers
      const flyBump = effHasFrontOpening && isFront && (effClosureStyle === 'button_up' || effClosureStyle === 'zip_up') && tPelvis < 0.72 && Math.abs(sinT) < 0.08
        ? 0.0022 * (1 - Math.abs(sinT) / 0.08)
        : 0;
      verts.push(x, y, z + flyBump);
      uvs.push(clamp(uPelvisCenter + uPelvisHalf * (isFront ? sinT : -sinT), uPelvisMin, uPelvisMax), clamp(vTex, 0.04, 0.92));
    }
  }

  for (let i = 0; i < nyPelvis; i++) {
    for (let j = 0; j < nxPelvis; j++) {
      const a = pelvisStartIdx + i * (nxPelvis + 1) + j;
      const b = a + 1;
      const c = a + (nxPelvis + 1);
      const d = c + 1;
      const thetaMid = -Math.PI + ((j + 0.5) / nxPelvis) * 2 * Math.PI;
      if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
      else backIndices.push(a, c, b, b, c, d);
    }
  }

  // 2) Bifurcated Leg Tubes with exact y = yCrotch seam row + C1-smooth inward overlap tuck
  const nyOverlap = 3;
  const nyLegBelow = 22;
  const nyLeg = nyOverlap + nyLegBelow;
  const nxLeg = 28;
  const legSides = [-1, 1];
  const yLegStart = yCrotch + 0.045;
  const legTopRadius = legTopSlice.r + Math.max(0.006, Math.min(layerOffset, 0.010));

  for (const side of legSides) {
    const startIdx = verts.length / 3;
    for (let i = 0; i <= nyLeg; i++) {
      const y = i <= nyOverlap
        ? yLegStart - (i / nyOverlap) * (yLegStart - yCrotch)
        : yCrotch - ((i - nyOverlap) / nyLegBelow) * (yCrotch - yAnkle);
      const vLeg = clamp((yCrotch - y) / Math.max(0.06, yCrotch - yAnkle), 0, 1);
      const tOver = clamp((y - yCrotch) / Math.max(1e-4, yLegStart - yCrotch), 0, 1);
      const slice = getLegSlice(Math.min(yCrotch, y), isMale);
      const cx = side * slice.cx * (1 - 0.12 * tOver * tOver);
      const cz = slice.cz;
      const baseOff = hipSeamOff;
      const minR = slice.r + baseOff;

      // Blend target leg ease smoothly from 0 at yCrotch so there is zero horizontal step at the hip seam
      const seamRamp = 1 - smoothstep(yCrotch - 0.14, yCrotch, y);
      let outerAdd = 0;
      if (isWidePants) {
        const lowerWideRamp = 0.45 + 0.55 * (1 - smoothstep(0.32, 0.68, y));
        const straightFloor = Math.max(minR + 0.005, legTopRadius * (0.90 + (photoLegRatio ? clamp((photoLegRatio - 0.85) * 0.30, 0, 0.12) : 0.06)));
        outerAdd = Math.max(0.006, straightFloor - minR) * lowerWideRamp * seamRamp;
      } else if (isFlaredPants && y < 0.50) {
        outerAdd = Math.max(0, (0.50 - y) * 0.24);
      } else if (!isSlimPants) {
        const straightTargetR = Math.max(minR + 0.006, legTopRadius * 0.80);
        outerAdd = Math.max(0.004, (straightTargetR - minR) * (1 - smoothstep(0.50, 0.78, y))) * seamRamp;
      }

      // Boot interaction: slim/straight trousers taper smoothly INSIDE boot shaft; wide/flared clear OVER boot
      let bootInShift = 0;
      let bootOutAdd = 0;
      if (isTuckedInBoot && y <= bootCollarY + 0.09) {
        const tBoot = 1 - smoothstep(bootCollarY + 0.018, bootCollarY + 0.09, y);
        outerAdd *= (1 - tBoot);
        bootInShift = -0.014 * tBoot;
      } else if (isOverBoot && y <= bootCollarY + 0.04) {
        const tOverB = 1 - smoothstep(bootCollarY - 0.04, bootCollarY + 0.04, y);
        bootOutAdd = 0.014 * tOverB;
      }

      // C1-smooth inward tuck above yCrotch (zero slope at yCrotch so vertex normals stay continuous)
      const overInset = -0.018 * Math.pow(tOver, 2.2);
      const cuffHeight = isShorts ? 0.032 : 0.048;
      const cuffBand = effCuffedHem && y <= yAnkle + cuffHeight
        ? 0.009 * (1 - smoothstep(yAnkle + cuffHeight - 0.008, yAnkle + cuffHeight, y))
        : 0;
      const innerFactor = isWidePants ? 0.55 : (!isSlimPants ? 0.68 : 0.30);
      const depthFactor = isSlimPants ? 0.72 : 0.85;
      const rxOuter = Math.max(0.024, minR + outerAdd + bootOutAdd + bootInShift + overInset + cuffBand);
      const rxInner = Math.max(0.022, Math.min(slice.cx - 0.0005, minR + outerAdd * innerFactor + bootOutAdd + bootInShift + overInset + cuffBand));
      const rzFront = Math.max(0.026, (slice.rzFront || slice.r) + baseOff + outerAdd * depthFactor + bootOutAdd + bootInShift + overInset + cuffBand);
      const rzBack = Math.max(0.026, (slice.rzBack || slice.r) + baseOff + outerAdd * depthFactor + bootOutAdd + bootInShift + overInset + cuffBand);
      const vTex = 0.92 - (pelvisTexSpan + vLeg * (1.0 - pelvisTexSpan)) * 0.88;
      const [uLegMin, uLegMax] = sampleOpaqueUSpan(shellMask, vTex, side === -1 ? 'left_leg' : 'right_leg');
      const uLegCenter = (uLegMin + uLegMax) * 0.5;
      const uLegHalf = (uLegMax - uLegMin) * 0.5;

      for (let j = 0; j <= nxLeg; j++) {
        const theta = -Math.PI + (j / nxLeg) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const isInnerSide = side * sinT < 0;
        const rxEff = isInnerSide ? rxInner : rxOuter;
        // Subtle front pressed trouser pleat ridges when pleated === true
        const thighPleat = effPleated && cosT > 0.35 && y > yAnkle + 0.06
          ? Math.exp(-Math.pow((Math.abs(sinT) - 0.34) / 0.14, 2)) * 0.0065 * smoothstep(yAnkle + 0.06, yCrotch - 0.08, y)
          : 0;
        const x = cx + rxEff * sinT;
        const z = cosT >= 0
          ? cz + (rzFront + thighPleat) * Math.pow(cosT, 0.90)
          : cz - rzBack * Math.pow(Math.abs(cosT), 0.90);
        verts.push(x, y, z);

        const uLeg = uLegCenter + sinT * uLegHalf;
        uvs.push(clamp(uLeg, uLegMin, uLegMax), clamp(vTex, 0.04, 0.92));
      }
    }
    for (let i = 0; i < nyLeg; i++) {
      for (let j = 0; j < nxLeg; j++) {
        const a = startIdx + i * (nxLeg + 1) + j;
        const b = a + 1;
        const c = a + (nxLeg + 1);
        const d = c + 1;
        const thetaMid = -Math.PI + ((j + 0.5) / nxLeg) * 2 * Math.PI;
        if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  // 3) Crotch Saddle Bridge closing center perineum between inner thighs
  {
    const nxCr = 8;
    const nzCr = 10;
    const crStart = verts.length / 3;
    const xSpan = Math.min(0.088, legTopCx * 0.94);
    const zFrontCr = legTopCz + legTopRzF * 1.02;
    const zBackCr = legTopCz - legTopRzB * 1.04;
    // Sample solid pelvic fabric strictly above any inter-leg split so the saddle never hits transparent gap
    const vCrotchTex = resolveUnifiedPelvisV(clamp(0.92 - pelvisTexSpan * 0.72, 0.14, 0.88));
    const [uCrMin, uCrMax] = sampleOpaqueUSpan(shellMask, vCrotchTex, 'full');
    const uCrMid = (uCrMin + uCrMax) * 0.5;
    for (let iz = 0; iz <= nzCr; iz++) {
      const tz = iz / nzCr; // 0 = front, 1 = back
      const z = zFrontCr * (1 - tz) + zBackCr * tz;
      const saddleArch = Math.pow(Math.sin(tz * Math.PI), 0.72); // lowest right underneath at midline
      for (let ix = 0; ix <= nxCr; ix++) {
        const tx = ix / nxCr; // 0 = -xSpan .. 1 = +xSpan
        const x = (-0.5 + tx) * 2 * xSpan;
        const y = (yCrotch + 0.012) - saddleArch * 0.054 + Math.abs(x) * 0.05;
        verts.push(x, y, z);
        uvs.push(clamp(uCrMid + (tx - 0.5) * 0.06, uCrMin, uCrMax), vCrotchTex);
      }
    }
    for (let iz = 0; iz < nzCr; iz++) {
      for (let ix = 0; ix < nxCr; ix++) {
        const a = crStart + iz * (nxCr + 1) + ix;
        const b = a + 1;
        const c = a + (nxCr + 1);
        const d = c + 1;
        if (iz < nzCr / 2) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    ...(geo.userData || {}),
    silhouetteShape: isWidePants ? 'wide' : (isFlaredPants ? 'flared' : (isSlimPants ? 'slim' : 'regular')),
    yTop: yWaist,
    yBottom: yAnkle,
    isSkirt: false,
    riseOffset: effRiseOffset,
    cuffedHem: effCuffedHem,
    pleated: effPleated,
    sideSlits: 'none',
    ySlitTop: null,
    hasFrontOpening: effHasFrontOpening,
    closureStyle: effClosureStyle,
  };
  return geo;
}

// ─── Photo-Silhouette 3D Tops, Corsets, Outerwear & Hooded Builder ───

/**
 * Generates an anatomically contoured 3D top, corset/bustier, blazer, coat, or hooded garment
 * directly from photo cutout proportions (`shellMask`) + multilingual garment attributes.
 * Replaces all static Blender GLB top/outerwear templates (`top_tshirt`, `corset`, `strapless_torso`,
 * `jacket_blazer`, `coat`, `hoodie`, `hoodie_hood_on`, etc.).
 */
export function createRealisticTopGeometry({
  isMale = false,
  isOuterwear = false,
  hasSleeves = true,
  sleeveFactor = 1.0,
  sleeveCutStyle = 'standard',
  hasBottom = false,
  hasOuterwear = false,
  hasSleevedOuterwear = hasOuterwear,
  isTucked = false,
  isHooded = false,
  hoodMode = 'off',
  pullHoodOverOuterwear = false,
  outerLayerClearance = null,
  hasNecktie = false,
  collarMode = 'auto',
  yTop: yTopArg = null,
  yBottom: yBottomArg = null,
  layerOffset = 0.010,
  silhouetteShape = null,
  sideSlits = null,
  closureStyle = null,
  hasFrontOpening = null,
  graphicPlacement = null,
  garmentText = '',
  garment = null,
  shellMask = null,
  aspect = 0.75,
  fitProfile = null,
  silhouetteProfile = null,
  necklineStyle = null,
  topUvLayout = null,
  fabricTileInfo = null,
  getTorsoSlice = null,
  getLegSlice = null,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const torsoAt = typeof getTorsoSlice === 'function' ? getTorsoSlice : defaultGetTorsoSlice;
  const legAt = typeof getLegSlice === 'function' ? getLegSlice : defaultGetLegSlice;
  const identityText = `${garmentText} ${garment?.title || ''} ${garment?.name || ''} ${garment?.sub_category || ''} ${garment?.item_type || ''}`.toLowerCase();
  const fullText = `${identityText} ${garment?.caption || ''}`.toLowerCase();
  const cutText = identityText.trim() ? identityText : fullText;

  const rawSlot = isOuterwear ? 'outerwear' : 'top';
  const profile =
    silhouetteProfile ||
    (shellMask
      ? extractApparelSilhouetteProfile({
          shellMask,
          aspect,
          rawSlot,
          isSkirt: false,
          garment,
          garmentText: fullText,
        })
      : null);

  const isSweetheart =
    hasUnicodeTerm(fullText, RE_SWEETHEART_CUT) ||
    necklineStyle === 'sweetheart' ||
    Boolean(profile?.isSweetheartFromMask);
  const allowMaskStrapless =
    !isOuterwear &&
    !(hasSleeves && Number(sleeveFactor) > 0.05) &&
    !profile?.sleeveFromMask &&
    !isHooded;
  const isStraplessTop =
    !isOuterwear &&
    (hasUnicodeTerm(fullText, RE_STRAPLESS_CUT) ||
      isSweetheart ||
      necklineStyle === 'strapless' ||
      (allowMaskStrapless && profile?.necklineFromMask === 'strapless'));
  const rawMaskNeck = profile?.necklineFromMask || null;
  const allowMaskHalter = !isOuterwear && !hasSleeves && !profile?.sleeveFromMask && !isHooded;
  const safeMaskNeck =
    (rawMaskNeck === 'halter' && !allowMaskHalter) || (rawMaskNeck === 'strapless' && !allowMaskStrapless)
      ? null
      : rawMaskNeck;
  const textNeck = detectNecklineStyleFromText(cutText);
  const resolvedNeck = isStraplessTop
    ? (isSweetheart ? 'sweetheart' : 'strapless')
    : (necklineStyle && necklineStyle !== 'standard'
        ? necklineStyle
        : (textNeck || safeMaskNeck || 'crew_neck'));

  const ga = garment?.garment_anatomy || garment?.rawItem?.garment_anatomy || null;
  const isOneShoulderTop = !isOuterwear && !isStraplessTop && (resolvedNeck === 'one_shoulder' || profile?.isOneShoulder);
  const isCrop = !isOuterwear && hasUnicodeTerm(fullText, RE_CROP_TOP_CUT);
  const isKurta = hasUnicodeTerm(cutText, RE_KURTA_ARCHETYPE);
  const isRobe = hasUnicodeTerm(cutText, RE_ROBE_ARCHETYPE);
  const isTunic = hasUnicodeTerm(cutText, RE_TUNIC_CUT) || isKurta;
  const hemCutTop = stripSleeveLengthPhrases(cutText);
  const hasExplicitLongCoat = hasUnicodeTerm(hemCutTop, RE_EXPLICIT_LONG_COAT) || hasUnicodeTerm(hemCutTop, RE_EXPLICIT_MAXI_LENGTH);
  const isBlazerOrJacket = !hasExplicitLongCoat && hasUnicodeTerm(cutText, RE_BLAZER_JACKET_CUT);
  const isCoatOuter = isOuterwear && !isBlazerOrJacket && (hasExplicitLongCoat || hasUnicodeTerm(cutText, RE_COAT_OUTER_CUT));
  const isTailoredBlazer = isOuterwear && isBlazerOrJacket && /\b(blazer|suit\s*jacket|sport\s*coat|tuxedo)\b|בלייזר|מקטורן/i.test(cutText);
  const effClosureStyle = closureStyle || ga?.closure_style || null;
  const effHasFrontOpening = resolveHasFrontOpening({
    garment,
    closureStyle: effClosureStyle,
    hasFrontOpeningArg: hasFrontOpening,
    isOuterwear,
    isRobe,
  });
  const effSideSlits = resolveAnatomySideSlits(garment, sideSlits);
  const effSleeveCutStyle = resolveNormalizedSleeveCutStyle(sleeveCutStyle, garment);
  const isOpenRobeFront = (isOuterwear || isRobe) && (effHasFrontOpening && (effClosureStyle === 'open_front' || effClosureStyle === 'wrap' || ga?.has_front_opening === true || isRobe));
  const resolvedNeckFinal = ((isTailoredBlazer || isOpenRobeFront) && (resolvedNeck === 'crew_neck' || resolvedNeck === 'collared')) ? 'v_neck' : resolvedNeck;
  const isVest = /(?:^|[^\p{L}\p{N}])(?:vest|waistcoat|gilet|ווסט|אפודה)(?=$|[^\p{L}\p{N}])/iu.test(fullText) &&
    !/(?:long sleeve|שרוול ארוך)/iu.test(fullText);
  const effectiveIsHooded = Boolean(isHooded) || hasUnicodeTerm(fullText, RE_HOODED_ITEM);
  const effectiveHoodOn = effectiveIsHooded && hoodMode === 'on';

  const isExplicitSleevelessTop =
    /(?:^|[^\p{L}\p{N}])(?:sleeveless|tank(?:\s*tops?)?|singlet|camisole|cami|halter|strapless|tube\s*top|bandeau|[הו]?(?:גופי(?:ה|יה|ית|יות)|סטרפלס|מחוך)|ללא\s*שרוולים|sin\s*mangas|sans\s*manches|ärmellos|بدون\s*أكمام)(?=$|[^\p{L}\p{N}])/iu.test(fullText) &&
    !/\b(?:long[-\s]?sleeved?|short[-\s]?sleeved?|with\s+sleeves?)\b|שרוול\s*(?:ארוך|קצר)|שרוולים/i.test(fullText);
  const anatomySleeveFactor = resolveSleeveFactorFromAnatomy(garment);
  const effHasSleeves =
    !isStraplessTop &&
    !isVest &&
    !isExplicitSleevelessTop &&
    !hasSleevedOuterwear &&
    resolvedNeck !== 'halter' &&
    (anatomySleeveFactor != null
      ? anatomySleeveFactor > 0.05
      : (hasSleeves || isKurta || isRobe || Boolean(profile?.sleeveFromMask)));
  const hasExplicitLongSleeveText = /\b(?:long[-\s]?sleeved?|sweatshirt|hoodie|jacket|blazer|coat|cardigan|sweater|pullover)\b|שרוול\s*ארוך|שרוולים\s*ארוכים/i.test(fullText);
  const hasExplicitShortSleeveText = !hasExplicitLongSleeveText && /\b(?:t-?shirt|tshirt|tee|short[-\s]?sleeved?|polo)\b|טי\s*שירט|חולצת\s*טי|שרוול\s*קצר/i.test(fullText);
  const hasExplicitShortFactor =
    Number.isFinite(sleeveFactor) &&
    sleeveFactor > 0.05 &&
    sleeveFactor <= 0.55 &&
    !isKurta &&
    !isRobe &&
    !isCoatOuter &&
    (hasExplicitShortSleeveText || sleeveFactor <= 0.42);
  const effSleeveFactor = effHasSleeves
    ? (anatomySleeveFactor != null
        ? anatomySleeveFactor
        : hasExplicitShortFactor
          ? sleeveFactor
          : Math.max(sleeveFactor || 0, (isKurta || isRobe) ? 1.0 : 0, profile?.sleeveFromMask?.factor || 0.44))
    : 0;
  const sleeveCuffScale = profile?.sleeveFromMask?.cuffScale || 1.0;

  // Vertical bounds calibrated to avatar torso/hips/knees/calves via unified resolveGarmentLength
  let defaultYTop = resolvedNeck === 'high_neck'
    ? (isMale ? 1.54 : 1.48)
    : (isMale ? 1.520 : 1.460);
  if (isStraplessTop) {
    defaultYTop = isMale ? 1.335 : 1.300;
  }
  const yTop = Number.isFinite(yTopArg) ? yTopArg : defaultYTop;

  const lengthInfo = resolveGarmentLength({
    garment,
    garmentText: fullText,
    slot: isOuterwear ? 'outerwear' : 'top',
    isSkirt: false,
    shellMask,
    silhouetteProfile: profile,
    aspect,
    isMale,
  });
  let defaultYBottom = lengthInfo.yBottom;
  if (isSweetheart && !isOuterwear && lengthInfo.source === 'default') {
    defaultYBottom = isMale ? 0.96 : 0.94;
  }
  const rawYBottom = Number.isFinite(yBottomArg) ? yBottomArg : defaultYBottom;
  const effBottom = isTucked ? Math.max(rawYBottom, isMale ? 1.052 : 1.022) : rawYBottom;
  const yBottom = Math.min(yTop - 0.08, effBottom);

  const yShoulder = isMale ? 1.472 : 1.412;
  const yWaist = isMale ? 1.08 : 1.05;
  const yHipTop = isMale ? 0.90 : 0.88;
  const yBust = isMale ? 1.29 : 1.24;
  const effLayerOffset = clamp(Number.isFinite(layerOffset) ? layerOffset : (isOuterwear ? 0.015 : 0.006), 0.0025, 0.036);

  const isHoodieSweatshirtCut =
    !hasExplicitLongCoat &&
    !isCoatOuter &&
    !isRobe &&
    !isKurta &&
    !isTunic &&
    hasUnicodeTerm(hemCutTop, RE_HOODIE_SWEATSHIRT_CUT);
  const explicitTopShape = silhouetteShape ? resolveAnatomySilhouetteShape(garment, silhouetteShape, { isTop: true }) : null;
  const anatomyTopShape = resolveAnatomySilhouetteShape(garment, null, { isTop: true });
  const shape = explicitTopShape
    || ((isKurta || isRobe || isHoodieSweatshirtCut) ? 'straight' : (anatomyTopShape || profile?.skirtShape || fitProfile?.fit || 'regular'));
  const isBoxyCut = shape === 'boxy';
  const isDrapedCut = shape === 'draped';
  const isExplicitFlaredTop =
    explicitTopShape === 'aline' ||
    explicitTopShape === 'flared' ||
    anatomyTopShape === 'aline' ||
    anatomyTopShape === 'flared' ||
    (!isOuterwear && hasUnicodeTerm(fullText, RE_ALINE_FLARE_CUT));
  const isExplicitFittedShape = explicitTopShape === 'pencil' || anatomyTopShape === 'pencil';
  const isSlimFitCut = isExplicitFittedShape || (!isBoxyCut && !isDrapedCut && (fitProfile?.fit === 'slim' || /\bslim(?:[-\s]?fit)?\b|tailored|fitted|צמוד|מחויט/i.test(cutText)));
  const isRelaxedTopCut =
    !isTucked &&
    !isStraplessTop &&
    !isSlimFitCut &&
    !isSweetheart &&
    (isOuterwear ||
      isBoxyCut ||
      isDrapedCut ||
      effectiveIsHooded ||
      /\b(?:sweatshirt|track\s*jacket|fleece|pullover|sweater|jumper|anorak|windbreaker|bomber|parka)\b|סווטשירט|סווטשרט|קפוצ׳ון/i.test(cutText));
  const rawFitEase =
    fitProfile?.fit === 'oversized' || isCoatOuter || isBoxyCut
      ? 0.019
      : isDrapedCut
        ? 0.016
        : isBlazerOrJacket && isSlimFitCut
          ? 0.011
          : fitProfile?.fit === 'loose' || fitProfile?.fit === 'relaxed' || isOuterwear
            ? 0.011
            : (fitProfile?.fit === 'slim' || isExplicitFittedShape || isSweetheart ? 0.002 : 0.003);
  const fitEase = !isOuterwear && hasOuterwear
    ? -0.002
    : (isOuterwear && hasOuterwear ? 0.002 : rawFitEase);

  const ny = 28;
  const nx = 44;
  const verts = [];
  const uvs = [];
  const deformWeights = [];
  const lapelProfiles = [];
  const clothArcs = [];
  const frontIndices = [];
  const backIndices = [];
  const tileIndices = [];

  const {
    uCenter: torsoUStart,
    uHalf: torsoUHalf,
    uHalfLeft: torsoUHalfLeft,
    uHalfRight: torsoUHalfRight,
  } = resolveTorsoFrontUvSpan({
    topUvLayout,
    shellMask,
    effHasSleeves,
    isArchetypeLongSleeve: isKurta || isRobe,
    aspect,
    isStrapless: isStraplessTop,
    defaultHalf: isStraplessTop ? 0.44 : (effHasSleeves ? 0.23 : 0.42),
  });

  const hasSpecialSleeves = Boolean(
    topUvLayout?.left?.hasBand ||
    topUvLayout?.right?.hasBand ||
    topUvLayout?.hasSleeveDetail ||
    topUvLayout?.isColorBlockedSleeves
  );
  const useFabricTile = Boolean(fabricTileInfo && fabricTileInfo.enabled);
  const useSideTile =
    useFabricTile &&
    fabricTileInfo.applyToSides !== false &&
    !(topUvLayout?.isColorBlockedSleeves && !fabricTileInfo.isPatterned && !topUvLayout?.hasHangingSleeves);
  const useSleeveTile = useFabricTile && fabricTileInfo.applyToSleeves !== false && !hasSpecialSleeves;
  const [rawTopVTop, topVBot] = resolveTorsoVRange(topUvLayout, 0.96, 0.04);
  const isCrewTeeText = isNonCollaredTopText(cutText);
  const isCollaredShirt =
    !isOuterwear &&
    !isStraplessTop &&
    !effectiveIsHooded &&
    !isCrewTeeText &&
    !isKurta &&
    !isRobe &&
    resolvedNeckFinal !== 'v_neck' &&
    resolvedNeckFinal !== 'scoop' &&
    resolvedNeckFinal !== 'square' &&
    resolvedNeckFinal !== 'halter' &&
    resolvedNeckFinal !== 'boat_neck' &&
    resolvedNeckFinal !== 'high_neck' &&
    (resolvedNeckFinal === 'collared' ||
      Boolean(topUvLayout?.placketDetected) ||
      isCollaredShirtText(cutText));
  const isPoloShirt = isCollaredShirt && isPoloShirtText(cutText);
  const collarPreset = isCollaredShirt
    ? resolveCollarPreset({ cutText, fullText, isPoloShirt, topUvLayout })
    : null;
  const effectiveCollarOpen = Boolean(
    isCollaredShirt &&
    (collarMode === 'open' ? true : collarMode === 'buttoned' ? false : !hasNecktie)
  );
  const isRibbedOrCrewJacket = Boolean(
    isOuterwear &&
    !isTailoredBlazer &&
    !isOpenRobeFront &&
    !effectiveHoodOn &&
    (/\b(?:bomber|varsity|track\s*jacket|windbreaker|anorak|puffer|flight\s*jacket|harrington|baseball\s*jacket|coach\s*jacket|blouson|zip[-\s]?up)\b|בומבר|ג['׳]?קט\s*רוח|מעיל\s*רוח|פופר|פוך/i.test(cutText) ||
      topUvLayout?.interiorOpening?.openingShape === 'zip_crew')
  );
  const isLapelOuterwear = Boolean(
    isOuterwear &&
    !isStraplessTop &&
    !isVest &&
    !effectiveHoodOn &&
    !isRibbedOrCrewJacket &&
    (isTailoredBlazer || isBlazerOrJacket || isCoatOuter)
  );
  // Keep clean chest/placket pixels on collared shirts and exclude protruding hood dome / interior
  // (plus detected inner back lining, hanger loops & inner brand labels) from 3D front chest UVs.
  // For ribbed/crew-neck jackets, drop past the photo's flat U-shaped collar band so the chest
  // starts cleanly at the jacket body/zipper while a true 3D ribbed collar encircles the neck.
  const hoodTopV = Number.isFinite(topUvLayout?.vHoodCollarTop)
    ? topUvLayout.vHoodCollarTop
    : Math.min(topUvLayout?.vCleanYokeTop ?? 0.74, 0.74);
  const interiorRimV =
    topUvLayout?.interiorOpening?.hasInteriorOpening && Number.isFinite(topUvLayout.interiorOpening.vFrontCollarRim)
      ? clamp(topUvLayout.interiorOpening.vFrontCollarRim, 0.66, 0.94)
      : null;
  let topVTop = effectiveIsHooded
    ? Math.min(rawTopVTop, hoodTopV)
    : isCollaredShirt
      ? Math.min(rawTopVTop, topUvLayout?.vCleanYokeTop ?? 0.815)
      : (isTailoredBlazer ? Math.min(rawTopVTop, 0.915) : rawTopVTop);
  if (interiorRimV !== null && !effectiveHoodOn) {
    const collarBandDrop = isRibbedOrCrewJacket ? 0.068 : 0.0;
    topVTop = Math.min(topVTop, Math.max(0.60, interiorRimV - collarBandDrop));
  } else if (isRibbedOrCrewJacket && !effectiveHoodOn) {
    topVTop = Math.min(topVTop, 0.79);
  }
  const hasRibbedJacketCollar = Boolean(isRibbedOrCrewJacket && !effectiveHoodOn && !isCollaredShirt);
  const isRoundNeckTop = Boolean(
    (!isOuterwear || effectiveHoodOn || isRibbedOrCrewJacket) &&
    !isCollaredShirt &&
    !isStraplessTop &&
    !isOneShoulderTop &&
    !isLapelOuterwear
  );
  const isOpenCutRoundNeck = !effectiveHoodOn && (
    resolvedNeckFinal === 'v_neck' || resolvedNeckFinal === 'scoop' || resolvedNeckFinal === 'square'
  );
  const innerUnderOuter = !isOuterwear && hasOuterwear;
  const crewNeckBackY = effectiveHoodOn
    ? (isMale ? 1.534 : 1.447)
    : resolvedNeckFinal === 'high_neck'
      ? (isMale ? 1.540 : 1.454)
      : isOpenCutRoundNeck
        ? (isMale ? 1.523 : 1.440)
        : (isMale ? (innerUnderOuter ? 1.506 : 1.533) : (innerUnderOuter ? 1.419 : 1.446));
  const crewNeckSideY = effectiveHoodOn
    ? (isMale ? 1.531 : 1.444)
    : resolvedNeckFinal === 'high_neck'
      ? (isMale ? 1.536 : 1.450)
      : isOpenCutRoundNeck
        ? (isMale ? 1.520 : 1.437)
        : (isMale ? (innerUnderOuter ? 1.502 : 1.530) : (innerUnderOuter ? 1.416 : 1.443));
  const crewNeckFrontY = effectiveHoodOn
    ? (isMale ? 1.488 : 1.421)
    : resolvedNeckFinal === 'high_neck'
      ? (isMale ? 1.518 : 1.434)
      : resolvedNeckFinal === 'boat_neck'
        ? (isMale ? 1.498 : 1.426)
        : (isMale ? (innerUnderOuter ? 1.460 : 1.480) : (innerUnderOuter ? 1.396 : 1.415));
  const crewNeckRimY = (cosT) => {
    if (cosT <= 0) {
      const tBack = smoothstep(-1.0, 0.0, cosT);
      return crewNeckBackY * (1 - tBack) + crewNeckSideY * tBack;
    }
    const scoopFrac = Math.pow(Math.max(0, cosT), 1.35);
    return crewNeckSideY - (crewNeckSideY - crewNeckFrontY) * scoopFrac;
  };
  const collarStandH = isCollaredShirt
    ? (collarPreset === 'polo_knit'
        ? (isMale ? 0.017 : 0.014)
        : (isMale ? 0.022 : 0.019)) * (hasOuterwear ? 0.90 : 1.0)
    : 0;
  const collarBaseLineY = (cosT) => {
    const yBack = isMale ? (hasOuterwear ? 1.512 : 1.526) : (hasOuterwear ? 1.428 : 1.440);
    const ySide = isMale ? (hasOuterwear ? 1.504 : 1.521) : (hasOuterwear ? 1.422 : 1.434);
    const yFront = isMale ? (effectiveCollarOpen ? 1.490 : 1.495) : (effectiveCollarOpen ? 1.416 : 1.421);
    if (cosT < 0) {
      const tBack = smoothstep(-1.0, 0.0, cosT);
      return yBack * (1 - tBack) + ySide * tBack;
    }
    const tFront = smoothstep(0.0, 1.0, cosT);
    return ySide * (1 - tFront) + yFront * tFront;
  };
  const collarSeamBaseY = (cosT, absSin = 0) => {
    const yBS = collarBaseLineY(cosT);
    if (!effectiveCollarOpen) return yBS;
    const vW = collarPreset === 'polo_knit' ? 0.19 : 0.17;
    const vD = collarPreset === 'polo_knit' ? (isMale ? 0.050 : 0.042) : (isMale ? 0.036 : 0.030);
    if (cosT > 0.35) {
      const openScale = smoothstep(0.35, 0.92, cosT);
      const dip = Math.max(0, 1 - absSin / vW);
      return yBS - Math.pow(dip, 1.15) * vD * openScale;
    }
    return yBS;
  };
  const topVSpan = topVTop - topVBot;
  const hasExplicitTopHalf = Boolean(topUvLayout && Number.isFinite(topUvLayout.uTorsoHalf) && topUvLayout.uTorsoHalf > 0.04);
  const effectiveTopUHalf = (useSideTile && !hasExplicitTopHalf) ? torsoUHalf * 0.84 : torsoUHalf;
  const hipSliceTop = torsoAt(yHipTop, isMale);
  const hipRefRxTop = hipSliceTop.rx + effLayerOffset + fitEase;
  const hipBackZTop = hipSliceTop.cz - (hipSliceTop.rzBack || hipSliceTop.rz) - effLayerOffset - 0.010;
  const chestRefRxTop = torsoAt(isMale ? 1.30 : 1.24, isMale).rx + effLayerOffset + fitEase;
  const tileScale = useFabricTile
    ? computeFabricTileWorldScale({
        fabricTileInfo,
        uHalf: effectiveTopUHalf,
        refTorsoRx: Math.max(chestRefRxTop, hipRefRxTop),
        vTexSpan: topVSpan,
        ySpan: yTop - yBottom,
      })
    : null;
  const isLongStraightGarment = !isTucked && yBottom < yHipTop - 0.05 && (isKurta || isRobe || isCoatOuter || shape === 'straight');
  const isSpreadSleeveTop = Boolean(topUvLayout && topUvLayout.hasHangingSleeves === false);

  const evalTorsoSurfaceAt = (theta, yIn, { lowerTuckFlag = false, hemMaskWidthScale = 1.0 } = {}) => {
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const absSin = Math.abs(sinT);
    const isFront = cosT >= 0;
    const y = yIn;
    const torso = torsoAt(Math.max(0.65, y), isMale);
    const envBelowHip = y < (isMale ? 0.86 : 0.82) ? sampleMinLowerEnvelope(y, isMale, effLayerOffset, torsoAt, legAt) : null;
    const uTuck = lowerTuckFlag ? (1 - smoothstep(yWaist + 0.002, yWaist + 0.034, y)) : 0;
    const untuckHemClear = (!isTucked && hasBottom) ? (1 - smoothstep(yWaist - 0.02, yWaist + 0.06, y)) * 0.008 : 0;
    const localOff = (lowerTuckFlag ? (effLayerOffset * (1 - uTuck) + 0.004 * uTuck) : effLayerOffset) + untuckHemClear;

    let baseRx = torso.rx;
    if (isStraplessTop && y >= (isMale ? 1.20 : 1.16)) {
      baseRx = Math.min(torso.rx, isMale ? 0.172 : 0.166);
    }
    let targetRx = baseRx + localOff + (lowerTuckFlag ? fitEase * (1 - uTuck) : fitEase);
    if (isOuterwear && y < yWaist) {
      const flareExtra = (shape === 'aline' || shape === 'ballgown' || isCoatOuter)
        ? (yWaist - y) * 0.20 * clamp(hemMaskWidthScale - 0.1, 0.4, 1.5)
        : 0;
      targetRx = Math.max(targetRx, torso.rx + localOff + fitEase + flareExtra);
    } else if (!isOuterwear && !isTucked && y < yWaist && profile?.widthByV && hemMaskWidthScale > 1.02) {
      const tFlare = 1 - smoothstep(yBottom, yWaist, y);
      const maxFlareRatio = isSweetheart ? 1.04 : 1.08;
      const flareRx = Math.min(torso.rx * maxFlareRatio + localOff + fitEase, torso.rx * hemMaskWidthScale + localOff + fitEase);
      targetRx = targetRx * (1 - tFlare) + Math.max(targetRx, flareRx) * tFlare;
    }

    if (!isOuterwear && hasOuterwear) {
      // Inner top worn under blazer/jacket/coat stays snug within outerwear cavity
      targetRx = Math.min(targetRx, torso.rx + Math.max(0.001, localOff - 0.002));
    } else if (!isTucked && !isStraplessTop && !isSweetheart && !isCrop && y < yBust + 0.04) {
      const tGrav = 1 - smoothstep(yBust - 0.12, yBust + 0.04, y);
      const minDrapeRatio = isOuterwear ? 0.99 : ((isSlimFitCut || isCrewTeeText) ? 0.93 : 0.94);
      const chestAnchorRx = chestRefRxTop;
      const gravityFloorRx = chestAnchorRx * minDrapeRatio;
      targetRx = Math.max(targetRx, targetRx * (1 - tGrav) + Math.max(targetRx, gravityFloorRx) * tGrav);
    } else if (isRelaxedTopCut && y < yBust && y > yHipTop - 0.04) {
      const waistSoftW = Math.sin(clamp((y - (yHipTop - 0.04)) / Math.max(0.08, yBust - (yHipTop - 0.04)), 0, 1) * Math.PI);
      const relaxedWaistFloor = Math.min(chestRefRxTop, hipRefRxTop) * 0.90;
      targetRx = Math.max(targetRx, targetRx * (1 - waistSoftW) + Math.max(targetRx, relaxedWaistFloor) * waistSoftW);
    }
    if (isLongStraightGarment && y < yHipTop) {
      const belowHipFrac = clamp((yHipTop - y) / Math.max(0.08, yHipTop - yBottom), 0, 1);
      targetRx = Math.max(targetRx, hipRefRxTop * (1.02 + 0.04 * belowHipFrac));
    }
    if (isExplicitFlaredTop && !isTucked && y < yWaist) {
      const belowWaistFrac = clamp((yWaist - y) / Math.max(0.08, yWaist - yBottom), 0, 1);
      targetRx += 0.026 * belowWaistFrac;
    } else if (isBoxyCut && !isTucked && y < yBust) {
      const boxyFloorRx = chestRefRxTop * 1.02;
      targetRx = Math.max(targetRx, boxyFloorRx);
    }
    if (envBelowHip) {
      targetRx = Math.max(targetRx, envBelowHip.rx);
    }

    let neckBlend = 0;
    let neckSample = null;
    let roundCollarZ = null;
    const collarStandBaseClear = isCollaredShirt ? (hasOuterwear ? 0.0026 : 0.0034) : localOff;
    if (!isStraplessTop && y > yBust) {
      const shoulderEdgeRx = torsoAt(yShoulder, isMale).rx + localOff + (isOuterwear ? 0.004 : 0.002);
      if (y >= yShoulder) {
        if (isCollaredShirt) {
          const ySeamHere = collarSeamBaseY(cosT, absSin);
          neckBlend = smoothstep(yShoulder, Math.max(yShoulder + 0.015, ySeamHere), y);
          neckSample = sampleAnatomicalNeckRing(Math.max(yShoulder, y), theta, isMale, collarStandBaseClear);
          const seamScale = hasOuterwear ? 0.90 : 1.0;
          const shoulderSlope = Math.pow(neckBlend, 1.35);
          const trapPad = hasOuterwear
            ? 0
            : Math.sin(neckBlend * Math.PI) * (isMale ? 0.012 : 0.013) * (1 - smoothstep(0.0, 0.65, cosT));
          targetRx = Math.max(
            neckSample.rx * seamScale,
            shoulderEdgeRx * (1 - shoulderSlope) + (neckSample.rx * seamScale) * shoulderSlope
          ) + trapPad;
        } else if (isRoundNeckTop) {
          const yRimHere =
            effectiveHoodOn || resolvedNeckFinal === 'crew_neck' || resolvedNeckFinal === 'high_neck' || resolvedNeckFinal === 'boat_neck'
              ? crewNeckRimY(cosT)
              : (cosT <= 0 ? crewNeckRimY(cosT) : Math.max(yShoulder + 0.006, crewNeckFrontY));
          neckBlend = smoothstep(yShoulder, Math.max(yShoulder + 0.006, yRimHere), y);
          const neckClear = hasOuterwear ? 0.0026 : (isOuterwear ? Math.max(0.006, localOff) : 0.0038);
          const anatAtY = sampleAnatomicalNeckRing(Math.max(yShoulder, y), theta, isMale, neckClear);
          const outerCollarBoost = effectiveHoodOn
            ? Math.max(0.014, localOff * 1.05)
            : (isOuterwear ? localOff * 0.85 : 0);
          const rxCollar = (effectiveHoodOn
            ? (isMale ? 0.076 : 0.058)
            : resolvedNeckFinal === 'halter'
              ? (isMale ? 0.074 : 0.060)
              : resolvedNeckFinal === 'boat_neck'
                ? (isMale ? 0.112 : 0.094)
                : ((isMale ? 0.076 : 0.058) + (hasOuterwear ? -0.002 : 0))) + outerCollarBoost;
          const shoulderSlope = Math.pow(neckBlend, 1.28);
          const trapPad = hasOuterwear
            ? 0
            : Math.sin(neckBlend * Math.PI) * (isMale ? 0.010 : 0.010) * (1 - smoothstep(-0.05, 0.55, cosT));
          const outerFloorRx = (isOuterwear && !effectiveHoodOn) ? (torso.rx + localOff) : 0;
          targetRx = Math.max(
            outerFloorRx,
            anatAtY.rx,
            shoulderEdgeRx * (1 - shoulderSlope) + rxCollar * shoulderSlope
          ) + trapPad;

          const czRound = isMale ? 0.000 : 0.019;
          const rzBackRound = (isMale ? 0.073 : 0.052) + (hasOuterwear ? -0.0015 : 0) + outerCollarBoost;
          const rzFrontRound = (isMale ? 0.093 : 0.075) + (hasOuterwear ? -0.002 : 0) + outerCollarBoost;
          const zPureRound = cosT >= 0
            ? czRound + rzFrontRound * cosT
            : czRound - rzBackRound * (-cosT);
          roundCollarZ = cosT >= 0
            ? Math.max(zPureRound, anatAtY.z)
            : Math.min(zPureRound, anatAtY.z);
        } else {
          const tCollar = smoothstep(yShoulder, yTop, y);
          const neckRx = (resolvedNeck === 'halter' ? (isMale ? 0.075 : 0.065) : (isMale ? 0.104 : 0.088)) + localOff;
          const slopePow = effHasSleeves ? Math.pow(tCollar, 1.38) : tCollar;
          targetRx = Math.max(torso.rx + localOff, shoulderEdgeRx * (1 - slopePow) + neckRx * slopePow);
        }
      } else {
        const chestBaseRx = torso.rx + localOff + fitEase * 0.45;
        const ribRx = effHasSleeves
          ? Math.max(chestBaseRx, (isMale ? 0.168 : 0.154) + localOff)
          : ((isMale ? 0.158 : 0.146) + localOff);
        const tSh = smoothstep(yBust, yShoulder, y);
        const chestMidRx = Math.max(torso.rx + localOff, chestBaseRx * 0.55 + ribRx * 0.45);
        const sleekShoulderRx = chestMidRx * (1 - tSh) + shoulderEdgeRx * tSh;
        targetRx = Math.max(torso.rx + localOff, targetRx * (1 - tSh) + sleekShoulderRx * tSh);
      }
    }

    const x = targetRx * sinT;
    const czBase = envBelowHip ? envBelowHip.cz : (torso.cz || 0);
    let rawRzF = envBelowHip ? envBelowHip.rzFront : ((torso.rzFront || torso.rz) + localOff);
    let rawRzB = envBelowHip ? envBelowHip.rzBack : ((torso.rzBack || torso.rz) + localOff);
    if (!isOuterwear && hasOuterwear && !isTucked && !isStraplessTop && !isSweetheart && !isCrop && y < yBust + 0.04 && !envBelowHip) {
      rawRzF = (torso.rzFront || torso.rz) + localOff;
      rawRzB = (torso.rzBack || torso.rz) + localOff;
    } else if (!isTucked && !isStraplessTop && !isSweetheart && !isCrop && y < yBust + 0.04 && !envBelowHip) {
      const tZGrav = 1 - smoothstep(yBust - 0.12, yBust + 0.04, y);
      const chestSliceZ = torsoAt(isMale ? 1.30 : 1.24, isMale);
      const chestRzF = (chestSliceZ.rzFront || chestSliceZ.rz) + localOff;
      const chestRzB = (chestSliceZ.rzBack || chestSliceZ.rz) + localOff;
      const zDrapeRatio = isOuterwear ? 0.96 : (isSlimFitCut ? 0.84 : 0.88);
      rawRzF = Math.max(rawRzF, rawRzF * (1 - tZGrav) + Math.max(rawRzF, chestRzF * zDrapeRatio) * tZGrav);
      rawRzB = Math.max(rawRzB, rawRzB * (1 - tZGrav) + Math.max(rawRzB, chestRzB * zDrapeRatio) * tZGrav);
    }
    if (isLongStraightGarment && y < yHipTop) {
      rawRzB = Math.max(rawRzB, czBase - hipBackZTop);
    }

    let bustBump = 0;
    if (!isMale && y >= 1.15 && y <= 1.31 && cosT > 0) {
      const yBustPeakW = smoothstep(1.15, 1.24, y) * (1 - smoothstep(1.26, 1.32, y));
      const cupMound = Math.exp(-Math.pow((absSin - 0.45) / 0.34, 2));
      bustBump = (0.012 + 0.016 * cupMound) * yBustPeakW;
    }

    const collarDepthFade = !isStraplessTop ? (1 - smoothstep(yShoulder, yTop, y)) : 1.0;
    const scapZoneW = !isStraplessTop
      ? smoothstep(isMale ? 1.20 : 1.18, isMale ? 1.32 : 1.28, y) * collarDepthFade
      : 0;
    const underOuterDepthScale = !isOuterwear && hasOuterwear ? 0.0 : 1.0;
    const rearAxillaW = (!isFront && !isStraplessTop && isMale)
      ? smoothstep(1.22, 1.29, y) * (1 - smoothstep(1.38, 1.45, y)) * Math.exp(-Math.pow((absSin - 0.80) / 0.22, 2))
      : 0;
    const backScapulaAdd = !isFront
      ? (isMale ? 0.005 : 0.004) * underOuterDepthScale * scapZoneW * (0.52 + 0.48 * Math.exp(-Math.pow((absSin - 0.52) / 0.42, 2))) +
        0.022 * underOuterDepthScale * rearAxillaW
      : 0;
    const frontPecAdd = isFront && isMale
      ? 0.007 * underOuterDepthScale * scapZoneW * Math.exp(-Math.pow((absSin - 0.42) / 0.38, 2))
      : 0;

    const backEase = (lowerTuckFlag ? (0.010 * (1 - uTuck)) : (isOuterwear ? 0.010 : 0.006 * underOuterDepthScale)) * (0.25 + 0.75 * collarDepthFade);
    const tUpperExp = smoothstep(yWaist - 0.06, yWaist + 0.08, y);
    const baseFrontExp = isStraplessTop ? 0.56 : (0.58 * (1 - tUpperExp) + 0.55 * tUpperExp);
    const baseBackExp = isStraplessTop ? 0.62 : (0.60 * (1 - tUpperExp) + 0.58 * tUpperExp);
    const frontExp = lowerTuckFlag ? baseFrontExp * (1 - uTuck) + 0.65 * uTuck : baseFrontExp;
    const backExp = lowerTuckFlag ? baseBackExp * (1 - uTuck) + 0.62 * uTuck : baseBackExp;
    const frontCos = Math.pow(Math.max(0, cosT), frontExp);
    const backCos = Math.pow(Math.max(0, -cosT), backExp);
    const fitEaseDepth = (lowerTuckFlag ? fitEase * 0.45 * (1 - uTuck) : fitEase * 0.45) * (0.20 + 0.80 * collarDepthFade);
    const topPlacketBump =
      effHasFrontOpening &&
      isFront &&
      (effClosureStyle === 'button_up' || effClosureStyle === 'zip_up') &&
      absSin < 0.07
        ? 0.0024 * (1 - absSin / 0.07)
        : 0;
    const bodyRzF = Math.max(rawRzF + bustBump + frontPecAdd + fitEaseDepth + topPlacketBump, isMale ? 0.068 : 0.062);
    const bodyRzB = Math.max(rawRzB + backScapulaAdd + backEase + (isOuterwear ? fitEaseDepth : 0), isMale ? 0.064 : 0.058);
    const bodyZ = isFront ? czBase + bodyRzF * frontCos : czBase - bodyRzB * backCos;
    const zTrapPad = ((neckSample || roundCollarZ !== null) && !isFront)
      ? -Math.sin(neckBlend * Math.PI) * (isMale ? 0.008 : 0.005)
      : 0;
    const zBase = neckSample
      ? (bodyZ * (1 - neckBlend) + neckSample.z * neckBlend)
      : roundCollarZ !== null
        ? (bodyZ * (1 - neckBlend) + roundCollarZ * neckBlend)
        : bodyZ;
    const z = zBase + zTrapPad;
    const yTrapLift = ((isCollaredShirt || isRoundNeckTop) && y >= yShoulder && (neckSample || roundCollarZ !== null))
      ? Math.sin(neckBlend * Math.PI) * (isMale ? 0.005 : 0.003) * smoothstep(0.35, 0.90, absSin)
      : 0;

    return { x, y: y + yTrapLift, z, rx: targetRx, cz: neckSample ? (czBase * (1 - neckBlend) + neckSample.cz * neckBlend) : czBase };
  };

  for (let i = 0; i <= ny; i++) {
    const vNorm = i / ny; // 0 = top edge, 1 = bottom hem
    const vTex = topVTop - vNorm * topVSpan;
    const isLowerTuck = isTucked && (yTop - vNorm * (yTop - yBottom)) <= (yWaist + 0.034);

    // Sample normalized width curve if extracted from cutout
    let maskWidthScale = 1.0;
    if (profile?.widthByV && vNorm > 0.15) {
      const idxF = clamp(vNorm * (profile.widthByV.length - 1), 0, profile.widthByV.length - 1);
      const i0 = Math.floor(idxF);
      const i1 = Math.min(profile.widthByV.length - 1, i0 + 1);
      const frac = idxF - i0;
      maskWidthScale = profile.widthByV[i0] * (1 - frac) + profile.widthByV[i1] * frac;
    }

    for (let j = 0; j <= nx; j++) {
      const uFrac = j / nx;
      const theta = -Math.PI + uFrac * 2 * Math.PI;
      const sinT = (j === 0 || j === nx) ? 0 : Math.sin(theta);
      const cosT = Math.cos(theta);
      const absSin = Math.abs(sinT);
      const isFront = cosT >= 0;

      // Local top Y contour (carves sweetheart bust cups, strapless dip, V-neck, scoop, square, one-shoulder)
      let yLocalTop = yTop;
      if (isStraplessTop) {
        if (isFront) {
          if (isSweetheart) {
            // Dual-cup sweetheart silhouette: peaks cleanly over BOTH breasts (`|sin| ≈ 0.45..0.75`),
            // dips gracefully at center sternum (`|sin| = 0`), wraps under armhole at flanks (`|sin| = 1`).
            let dropAmt = 0;
            if (profile?.topDropByU) {
              const uIdx = clamp((sinT + 1) * 4, 0, 8);
              const b0 = Math.floor(uIdx);
              const b1 = Math.min(8, b0 + 1);
              const bf = uIdx - b0;
              const rawDrop = profile.topDropByU[b0] * (1 - bf) + profile.topDropByU[b1] * bf;
              dropAmt = clamp(rawDrop * 0.36, 0, 0.068);
            }
            const centerDip = Math.exp(-Math.pow(absSin / 0.28, 2)) * (isMale ? 0.036 : 0.056);
            const sideSlope = smoothstep(0.68, 1.0, absSin) * 0.048;
            const analyticDrop = centerDip + sideSlope;
            const finalDrop = profile?.topDropByU ? (dropAmt * 0.45 + analyticDrop * 0.55) : analyticDrop;
            yLocalTop = yTop - finalDrop;
          } else {
            // Straight / soft-arch bandeau strapless: gentle arch across front chest covering upper breasts
            yLocalTop = yTop - 0.008 * Math.pow(cosT, 2) - smoothstep(0.75, 1.0, absSin) * 0.035;
          }
        } else {
          // Continuous back strapless wrap at shoulder-blade height (never pinches or drops off)
          yLocalTop = yTop - 0.052 - Math.abs(cosT) * 0.008;
        }
      } else if (isOneShoulderTop) {
        const bareFactor = clamp(sinT * (profile?.oneShoulderSign || 1), 0, 1);
        yLocalTop = yTop - smoothstep(0.05, 0.9, bareFactor) * 0.14;
      } else if (isCollaredShirt) {
        // End shirt torso cleanly along the 360-degree anatomical neck-base seam (`collarSeamBaseY`),
        // opening smoothly into an unbuttoned front V-placket when `effectiveCollarOpen` is true.
        // The separate 2-piece Collar Stand & Folded Wings (Group 3) stitch directly onto this seam.
        yLocalTop = collarSeamBaseY(cosT, absSin);
      } else if (
        isRoundNeckTop &&
        (effectiveHoodOn || resolvedNeckFinal === 'crew_neck' || resolvedNeckFinal === 'high_neck' || resolvedNeckFinal === 'boat_neck')
      ) {
        // Snug round crew-neck / mock-neck / boat-neck / sewn-hoodie neckline hugging the anatomical
        // neck base 360° so no underlayer shows when a raised hood is sewn directly onto row `i = 0`.
        yLocalTop = crewNeckRimY(cosT);
      } else if (isFront && cosT > 0.05) {
        const yFrontBase = isRoundNeckTop ? crewNeckSideY : yTop;
        const openScale = clamp((cosT - 0.05) / 0.95, 0, 1);
        if (resolvedNeckFinal === 'v_neck') {
          const dip = Math.max(0, 1 - absSin / 0.58);
          const vDepth = isTailoredBlazer ? (isMale ? 0.175 : 0.168) : (isMale ? 0.155 : 0.155);
          yLocalTop = yFrontBase - dip * vDepth * openScale;
        } else if (resolvedNeckFinal === 'scoop') {
          const dip = Math.max(0, 1 - Math.pow(absSin / 0.58, 2));
          yLocalTop = yFrontBase - dip * (isMale ? 0.105 : 0.105) * openScale;
        } else if (resolvedNeckFinal === 'square') {
          const inSquare = 1 - smoothstep(0.42, 0.58, absSin);
          yLocalTop = yFrontBase - inSquare * 0.095 * openScale;
        } else if (isRoundNeckTop) {
          yLocalTop = crewNeckRimY(cosT);
        }
      } else if (isRoundNeckTop) {
        yLocalTop = crewNeckRimY(cosT);
      } else if (isLapelOuterwear && isFront && cosT > 0.05) {
        // Carve a smooth anatomical front lapel/collar opening dip on jackets/coats/blazers
        // with rounded shoulder-to-lapel corners so the neck emerges cleanly without notches.
        const openScale = smoothstep(0.05, 0.92, cosT);
        const dip = Math.max(0, 1 - smoothstep(0.0, 0.56, absSin));
        const vDepth = isTailoredBlazer ? (isMale ? 0.165 : 0.158) : (isMale ? 0.095 : 0.088);
        yLocalTop = yTop - dip * vDepth * openScale;
      }

      // Local bottom hem contour (preserves pointed corset basque tips, cropped/curved shirt hems)
      let yLocalBot = yBottom;
      if (!isTucked && profile?.hasAsymmetricHem && Array.isArray(profile.hemLiftByU)) {
        const uIdx = clamp((sinT + 1) * 4, 0, 8);
        const b0 = Math.floor(uIdx);
        const b1 = Math.min(8, b0 + 1);
        const bf = uIdx - b0;
        const liftNorm = profile.hemLiftByU[b0] * (1 - bf) + profile.hemLiftByU[b1] * bf;
        yLocalBot = clamp(yBottom + liftNorm * Math.min(0.24, yTop - yBottom), yBottom, yWaist + 0.08);
      }

      const y = yLocalTop - vNorm * (yLocalTop - yLocalBot);
      const surfPt = evalTorsoSurfaceAt(theta, y, {
        lowerTuckFlag: isLowerTuck,
        hemMaskWidthScale: maskWidthScale,
      });
      verts.push(surfPt.x, surfPt.y, surfPt.z);
      deformWeights.push(1.0);
      const isOpenVLapel = resolvedNeckFinal === 'v_neck';
      const maxLapelV = isOpenVLapel ? 0.34 : 0.22;
      if (isLapelOuterwear && isFront && cosT > 0.25 && vNorm <= maxLapelV) {
        // Chest V-lapel & notch region (`foldT` runs 0 inner V-gorge -> 1 outer lapel notch/roll crease)
        const innerSin = isOpenVLapel ? 0.04 + (maxLapelV - vNorm) * 0.26 : 0.06 + (maxLapelV - vNorm) * 0.42;
        const notchBell = smoothstep(0.0, maxLapelV * 0.55, vNorm) * (1 - smoothstep(maxLapelV * 0.55, maxLapelV, vNorm));
        const outerSin = innerSin + 0.12 + 0.22 * notchBell;
        if (absSin >= innerSin - 0.03 && absSin <= outerSin + 0.04) {
          const lpFoldT = clamp((absSin - innerSin) / Math.max(0.08, outerSin - innerSin), 0, 1);
          const lpFade = 1 - smoothstep(maxLapelV * 0.48, maxLapelV, vNorm);
          const lpTipW =
            (isOpenVLapel ? 1.0 : 0.55) *
            lpFade *
            smoothstep(0.0, 0.08, vNorm + 0.04) *
            (1 - smoothstep(outerSin - 0.04, outerSin + 0.04, absSin));
          lapelProfiles.push(0.85, lpFoldT, lpTipW, sinT >= 0 ? 1.0 : -1.0);
        } else {
          lapelProfiles.push(0.0, 0.0, 0.0, 0.0);
        }
      } else if (isLapelOuterwear && cosT <= 0.35 && vNorm <= 0.14) {
        const nkFrac = 1 - clamp(vNorm / 0.14, 0, 1);
        const nkMask = (1 - smoothstep(-0.20, 0.35, cosT)) * 0.65 + 0.35;
        lapelProfiles.push(0.45, nkFrac, nkMask, Math.abs(sinT) < 0.05 ? 0.0 : (sinT >= 0 ? 1.0 : -1.0));
      } else if (isCollaredShirt && isFront && cosT > 0.45 && vNorm <= 0.22 && absSin <= 0.26) {
        lapelProfiles.push(
          0.25,
          1 - clamp(vNorm / 0.22, 0, 1),
          1 - smoothstep(0.08, 0.26, absSin),
          sinT >= 0 ? 1.0 : -1.0
        );
      } else {
        lapelProfiles.push(0.0, 0.0, 0.0, 0.0);
      }

      // For sculpted crew/V/scoop/square necklines & collared shirts, sample V at actual world height y
      // so front chest graphics/logos & buttons align cleanly with zero 2D cutout neck-hole blotches on the yoke.
      const vRefTop = isCollaredShirt
        ? collarSeamBaseY(-1, 0)
        : isRoundNeckTop
          ? (crewNeckBackY + (isMale ? 0.018 : 0.015))
          : yTop;
      const vLocal = (!isStraplessTop && (isRoundNeckTop || isLapelOuterwear || resolvedNeckFinal === 'v_neck' || resolvedNeckFinal === 'scoop' || resolvedNeckFinal === 'square' || isCollaredShirt))
        ? clamp(topVTop - clamp((vRefTop - y) / Math.max(0.10, vRefTop - yBottom), 0, 1) * topVSpan, 0.02, topVTop)
        : clamp(vTex, 0.02, 0.98);

      // Narrow collar UV span smoothly above yShoulder in proportion to actual 3D neck narrowing
      const yCollarTopRef = isRoundNeckTop ? crewNeckBackY : yTop;
      const collarNarrow = (!isStraplessTop && !isCollaredShirt && y >= yShoulder)
        ? (1 - Math.pow(clamp((y - yShoulder) / Math.max(0.015, yCollarTopRef - yShoulder), 0, 1), 1.65) * (isRoundNeckTop ? 0.36 : 0.28))
        : 1.0;
      const uHalfRing = (useSideTile ? effectiveTopUHalf : torsoUHalf) * collarNarrow;

      let finalU;
      if (useSideTile) {
        if (isFront) {
          finalU = torsoUStart + clamp(theta / SIDE_FLANK_THETA_CUT, -1, 1) * uHalfRing;
        } else {
          const alphaBack = theta >= 0 ? (Math.PI - theta) : (-Math.PI - theta);
          // Viewer looking at the back sees +X on the left and -X on the right; negate so back graphics/text never mirror.
          finalU = torsoUStart - clamp(alphaBack / SIDE_FLANK_THETA_CUT, -1, 1) * uHalfRing;
        }
      } else {
        if (isSpreadSleeveTop && !isStraplessTop) {
          // Front-facing projection reaches full clean torso flanks by |theta| ≈ 76° so bottom-corner
          // logos (e.g. lower-right crest) stay squarely visible on the front view instead of wrapping
          // sideways, while keeping center zippers/plackets locked dead-center at theta = 0.
          const uHalfSide = (sinT >= 0 ? torsoUHalfRight : torsoUHalfLeft) * collarNarrow;
          if (isFront) {
            const sFront = Math.sin(clamp(theta / 1.32, -1, 1) * Math.PI * 0.5);
            finalU = torsoUStart + sFront * uHalfSide;
          } else {
            const sBack = 0.35 * sinT + 0.65 * ((2 / Math.PI) * Math.asin(clamp(sinT, -1, 1)));
            finalU = clamp(torsoUStart - sBack * uHalfSide * 0.92, 0.04, 0.96);
          }
        } else {
          const sWrap = 0.30 * sinT + 0.70 * ((2 / Math.PI) * Math.asin(clamp(sinT, -1, 1)));
          const uRaw = isStraplessTop ? (0.5 + sWrap * 0.44) : (torsoUStart + sWrap * uHalfRing);
          finalU = isFront ? uRaw : clamp(torsoUStart - sWrap * uHalfRing * 0.85, 0.04, 0.96);
        }
        if (shellMask && !isStraplessTop && effHasSleeves && vLocal < 0.76 && !isSpreadSleeveTop) {
          const [trunkUMin, trunkUMax] = sampleOpaqueUSpan(shellMask, vLocal, 'trunk');
          finalU = clamp(finalU, trunkUMin, trunkUMax);
        }
      }
      uvs.push(clamp(finalU, 0.02, 0.98), vLocal);
    }
  }

  // Integrate exact 3D arc length across torso ring/meridians so bust & waist curves never stretch weaves
  const { clothArcs: torsoMetricArcs, vArcFracs } = computeTorsoMetricGrid(verts, ny, nx, 0);
  for (let k = 0; k < torsoMetricArcs.length; k++) {
    clothArcs.push(torsoMetricArcs[k]);
  }
  const canRemapVerticalArc = !isStraplessTop && resolvedNeckFinal === 'crew_neck' && !isCollaredShirt;
  if (canRemapVerticalArc) {
    const arcMix = (useSideTile || !topUvLayout) ? 0.65 : 0.30;
    for (let j = 0; j <= nx; j++) {
      const colTopV = uvs[j * 2 + 1];
      const colSpanV = Math.max(0.05, colTopV - topVBot);
      for (let i = 0; i <= ny; i++) {
        const idx = i * (nx + 1) + j;
        const arcV = clamp(colTopV - vArcFracs[idx] * colSpanV, 0.02, colTopV);
        const origV = uvs[idx * 2 + 1];
        uvs[idx * 2 + 1] = clamp(origV * (1 - arcMix) + arcV * arcMix, 0.02, 0.98);
      }
    }
  }

  const yTopSlitLimit = resolveSideSlitTopY({
    sideSlits: effSideSlits,
    yBottom,
    yHip: Math.max(yBottom + 0.10, isMale ? 1.08 : 1.05),
    isMale,
  });

  for (let i = 0; i < ny; i++) {
    for (let j = 0; j < nx; j++) {
      const a = i * (nx + 1) + j;
      const b = a + 1;
      const c = a + (nx + 1);
      const d = c + 1;
      const thetaMid = -Math.PI + ((j + 0.5) / nx) * 2 * Math.PI;
      const cosMid = Math.cos(thetaMid);
      if (Number.isFinite(yTopSlitLimit)) {
        const yQuadMid = 0.25 * (verts[a * 3 + 1] + verts[b * 3 + 1] + verts[c * 3 + 1] + verts[d * 3 + 1]);
        if (Math.abs(cosMid) < SIDE_SLIT_COS_CUT && yQuadMid < yTopSlitLimit) continue;
      }
      if (useSideTile) {
        if (cosMid >= SIDE_FLANK_COS_CUT) {
          frontIndices.push(a, c, b, b, c, d);
        } else if (cosMid <= -SIDE_FLANK_COS_CUT) {
          backIndices.push(a, c, b, b, c, d);
        }
      } else if (cosMid >= 0) {
        frontIndices.push(a, c, b, b, c, d);
      } else {
        backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  // Sleeves (anatomical diagonal arm-axis tubes with orthonormal cross-sections embedded cleanly into deltoid root)
  const torsoVertCount = (ny + 1) * (nx + 1);
  let topShoulderRx = torsoAt(yShoulder, isMale).rx + effLayerOffset + (isOuterwear ? 0.004 : 0.002);
  let sleeveEndVertCount = torsoVertCount;
  let hasMappedSleeveUvs = false;
  let sleeveSeamWeldPairs = null;
  const hasAppendedSleeves = effHasSleeves && effSleeveFactor > 0.05;
  if (hasAppendedSleeves) {
    const sleeveEase = Math.min(0.012, effLayerOffset * 0.42 + fitEase * 0.25 + (isOuterwear ? 0.004 : 0.003));
    topShoulderRx = torsoAt(yShoulder, isMale).rx + effLayerOffset + (isOuterwear ? 0.004 : 0.002);
    const sleeveRes = appendArmSleevesToGeometry({
      verts,
      uvs,
      deformWeights,
      frontIndices,
      backIndices,
      tileIndices: useSleeveTile ? tileIndices : null,
      fabricTileConfig: useSleeveTile ? tileScale : null,
      topUvLayout,
      isMale,
      effSleeveFactor,
      sleeveEase,
      sleeveCuffScale,
      isOneShoulder: isOneShoulderTop,
      oneShoulderSign: profile?.oneShoulderSign || 1,
      resolvedNeck,
      yTop,
      yShoulder,
      shoulderAcromionRx: topShoulderRx,
      effLayerOffset,
      torsoCzAtArmscye: torsoAt(yShoulder - 0.04, isMale).cz,
      shellMask,
      sleeveCutStyle: effSleeveCutStyle,
    });
    hasMappedSleeveUvs = Boolean(sleeveRes?.hasMappedSleeveUvs);
    if (sleeveRes?.sleeveSeamPairs?.length) {
      sleeveSeamWeldPairs = sleeveRes.sleeveSeamPairs;
    }
    sleeveEndVertCount = verts.length / 3;
  }

  // Append side-flank Group 2 strip AFTER sleeves so armscyeMeta sleeve range stays exact
  let seamWeldPairs = null;
  if (useSideTile && tileScale) {
    seamWeldPairs = appendSideFlankTileStrip({
      verts,
      uvs,
      deformWeights,
      tileIndices,
      ny,
      nx,
      yBottomRef: yBottom,
      tileWorldW: tileScale.tileWorldW,
      tileWorldH: tileScale.tileWorldH,
      ySlitTop: yTopSlitLimit,
    });
  }
  if (sleeveSeamWeldPairs?.length) {
    seamWeldPairs = seamWeldPairs ? [...seamWeldPairs, ...sleeveSeamWeldPairs] : sleeveSeamWeldPairs;
  }

  // Turned-under bottom hem thickness (`3d-cloth-material` Rule #9 + Gotcha #8) AFTER sleeves & flanks so armscyeMeta indices stay exact
  if (!isTucked) {
    while (lapelProfiles.length < (verts.length / 3) * 4) {
      lapelProfiles.push(0.0, 0.0, 0.0, 0.0);
    }
    while (clothArcs.length < (verts.length / 3) * 2) {
      const vi = clothArcs.length / 2;
      clothArcs.push((uvs[vi * 2] || 0) * 0.65, (uvs[vi * 2 + 1] || 0) * 0.65);
    }
    const hemEdgeRow = new Int32Array(nx + 1);
    const hemPrevRow = new Int32Array(nx + 1);
    for (let j = 0; j <= nx; j++) {
      hemEdgeRow[j] = ny * (nx + 1) + j;
      hemPrevRow[j] = (ny - 1) * (nx + 1) + j;
    }
    const hemRadius = isOuterwear ? 0.0024 : 0.0017;
    const hemReturnDepth = isOuterwear ? 0.015 : 0.011;
    appendTurnedUnderEdgeStrip({
      verts,
      uvs,
      deformWeights,
      lapelProfiles,
      clothArcs,
      edgeIndices: hemEdgeRow,
      prevIndices: hemPrevRow,
      czAtY: (y) => torsoAt(y, isMale).cz,
      radius: hemRadius,
      returnDepth: hemReturnDepth,
      partKind: -1.0,
      baseFoldT: 0.0,
      routeQuadIndices: (k, a, c, b, d) => {
        const thetaMid = -Math.PI + ((k + 0.5) / nx) * 2 * Math.PI;
        const cosMid = Math.cos(thetaMid);
        if (useSideTile) {
          if (cosMid >= SIDE_FLANK_COS_CUT) {
            frontIndices.push(a, c, b, b, c, d);
          } else if (cosMid <= -SIDE_FLANK_COS_CUT) {
            backIndices.push(a, c, b, b, c, d);
          } else {
            tileIndices.push(a, c, b, b, c, d);
          }
        } else if (cosMid >= 0) {
          frontIndices.push(a, c, b, b, c, d);
        } else {
          backIndices.push(a, c, b, b, c, d);
        }
      },
    });
  }

  // Turned-under ribbed crew/V-neck collar rim thickness (`3d-cloth-material` Rule #9).
  // Omit when `effectiveHoodOn` because the raised hood shell itself is sewn directly onto row `i = 0`.
  const hasRoundNeckEdgeThickness = Boolean(isRoundNeckTop && !effectiveHoodOn);
  if (hasRoundNeckEdgeThickness) {
    while (lapelProfiles.length < (verts.length / 3) * 4) {
      lapelProfiles.push(0.0, 0.0, 0.0, 0.0);
    }
    while (clothArcs.length < (verts.length / 3) * 2) {
      const vi = clothArcs.length / 2;
      clothArcs.push((uvs[vi * 2] || 0) * 0.65, (uvs[vi * 2 + 1] || 0) * 0.65);
    }
    const neckEdgeRow = new Int32Array(nx + 1);
    const neckPrevRow = new Int32Array(nx + 1);
    for (let j = 0; j <= nx; j++) {
      neckEdgeRow[j] = j;
      neckPrevRow[j] = (nx + 1) + j;
    }
    appendTurnedUnderEdgeStrip({
      verts,
      uvs,
      deformWeights,
      lapelProfiles,
      clothArcs,
      edgeIndices: neckEdgeRow,
      prevIndices: neckPrevRow,
      czAtY: (y) => sampleAnatomicalNeckRing(Math.max(yShoulder, y), 0, isMale, 0.002).cz,
      radius: 0.0014,
      returnDepth: 0.0050,
      partKind: 0.0,
      baseFoldT: 0.0,
      uvNudgeSign: -1.0,
      reverseWinding: true,
      clampPointFn: (k, vx, vy, vz) => {
        if (vy < yShoulder) return null;
        const theta = -Math.PI + (k / nx) * 2 * Math.PI;
        const minRing = sampleAnatomicalNeckRing(vy, theta, isMale, 0.0020);
        const dz = vz - minRing.cz;
        const rCur = Math.hypot(vx, dz);
        const rMin = Math.hypot(minRing.x, minRing.z - minRing.cz);
        if (rCur > 1e-5 && rCur < rMin) {
          const s = rMin / rCur;
          return [vx * s, vy, minRing.cz + dz * s];
        }
        return null;
      },
      routeQuadIndices: (k, a, c, b, d) => {
        const thetaMid = -Math.PI + ((k + 0.5) / nx) * 2 * Math.PI;
        const cosMid = Math.cos(thetaMid);
        if (useSideTile) {
          if (cosMid >= SIDE_FLANK_COS_CUT) {
            frontIndices.push(a, c, b, b, c, d);
          } else if (cosMid <= -SIDE_FLANK_COS_CUT) {
            backIndices.push(a, c, b, b, c, d);
          } else {
            tileIndices.push(a, c, b, b, c, d);
          }
        } else if (cosMid >= 0) {
          frontIndices.push(a, c, b, b, c, d);
        } else {
          backIndices.push(a, c, b, b, c, d);
        }
      },
    });
  }

  // Parametric Hood routed to Group 3 (`hoodIndices` bound to dual-band `hoodTexture`):
  //   - Hood Off: tucked folded posterior cowl draped behind upper back (`v` in top outer band)
  //   - Hood On: natural horseshoe tunnel hood with rounded brow arch, rolled front lip, and
  //     inset double-walled inner lining (outer band v in [0.54..0.96], inner lining v in [0.06..0.46])
  const hoodIndices = [];
  let hoodStartIdx = Infinity;
  let hoodEndIdx = -1;
  let hoodRearSpineWeld = null;
  let hoodCollarWeldGroups = null;
  const shouldPullHoodOverOuter = Boolean(
    effectiveIsHooded && (pullHoodOverOuterwear || (!isOuterwear && hasOuterwear))
  );
  const resolvedOuterClearance = Number.isFinite(outerLayerClearance)
    ? outerLayerClearance
    : 0.026;
  if (effectiveIsHooded) {
    hoodStartIdx = verts.length / 3;
    if (effectiveHoodOn) {
      const ns = 36;
      const nxHalf = nx / 2;
      const nt = nxHalf;
      const ntInner = Math.round(nt * 0.82);
      const sampleTorsoCollarAt = (signS, tVal) => {
        const tc = clamp(tVal, 0, 1);
        const fIdx = clamp(nxHalf + (signS < 0 ? -tc : tc) * nxHalf, 0, nx);
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(nx, i0 + 1);
        const frac = fIdx - i0;
        const x0 = verts[i0 * 3];
        const y0 = verts[i0 * 3 + 1];
        const z0 = verts[i0 * 3 + 2];
        const x1 = verts[i1 * 3];
        const y1 = verts[i1 * 3 + 1];
        const z1 = verts[i1 * 3 + 2];
        const xInterp = x0 * (1 - frac) + x1 * frac;
        const yInterp = y0 * (1 - frac) + y1 * frac;
        let zInterp = z0 * (1 - frac) + z1 * frac;
        // When wearing a hoodie under a jacket/coat with the hood raised, pull the rear
        // collar skirt slightly outward so it emerges cleanly over the outerwear back collar.
        if (shouldPullHoodOverOuter && tc > 0.55) {
          const backW = smoothstep(0.55, 0.98, tc);
          zInterp -= Math.max(0, resolvedOuterClearance - effLayerOffset) * 0.55 * backW;
        }
        return {
          x: tc <= 1e-6 || tc >= 1 - 1e-6 ? 0 : xInterp,
          y: yInterp,
          z: zInterp,
        };
      };
      const hoodDeformW = (s) => Math.pow(smoothstep(0.52, 1.0, Math.abs(s)), 1.5);
      const { evalOuterHood, evalInnerHood } = createRaisedHoodEvaluator(
        isMale,
        effLayerOffset,
        sampleTorsoCollarAt
      );

      // Part 1: Outer hood shell (`v` in top outer band [0.58..0.96], buffered above `v=0.50` mipmap boundary)
      // Col-0 (`s=-1`) and col-`ns` (`s=+1`) weld 1:1 onto the 360-deg hoodie torso neckline row (`i=0`).
      const outerGridStart = verts.length / 3;
      hoodCollarWeldGroups = [];
      for (let i = 0; i <= nt; i++) {
        const t = i / nt;
        const vTex = 0.58 + (1 - t) * 0.38;
        for (let j = 0; j <= ns; j++) {
          const uFrac = j / ns;
          const s = -1 + uFrac * 2;
          const p = evalOuterHood(s, t);
          verts.push(p.x, p.y, p.z);
          deformWeights.push(hoodDeformW(s));
          uvs.push(clamp(0.06 + uFrac * 0.88, 0.02, 0.98), clamp(vTex, 0.56, 0.98));
        }
        const hL = outerGridStart + i * (ns + 1);
        const hR = hL + ns;
        if (i === 0) {
          hoodCollarWeldGroups.push([nxHalf, hL, hR]);
        } else if (i === nt) {
          hoodCollarWeldGroups.push([0, nx, hL, hR]);
        } else {
          hoodCollarWeldGroups.push([nxHalf - i, hL]);
          hoodCollarWeldGroups.push([nxHalf + i, hR]);
        }
      }
      hoodRearSpineWeld = {
        rowStart: outerGridStart + nt * (ns + 1),
        ns,
      };
      for (let i = 0; i < nt; i++) {
        for (let j = 0; j < ns; j++) {
          const a = outerGridStart + i * (ns + 1) + j;
          const b = a + 1;
          const c = a + (ns + 1);
          const d = c + 1;
          hoodIndices.push(a, b, c, b, d, c);
        }
      }

      // Part 2: Rounded front hem lip connecting outer rim to inner lining (`v` 0.95 -> 0.40)
      const lipStart = verts.length / 3;
      for (let r = 0; r < 3; r++) {
        const vTex = r === 0 ? 0.95 : (r === 1 ? 0.56 : 0.40);
        for (let j = 0; j <= ns; j++) {
          const uFrac = j / ns;
          const s = -1 + uFrac * 2;
          const pOut = evalOuterHood(s, 0);
          const pIn = evalInnerHood(s, 0);
          const lipNudge = r === 0 && Math.abs(s) > 0.88 ? smoothstep(0.88, 1.0, Math.abs(s)) * 0.14 : 0;
          const p = r === 0
            ? {
                x: pOut.x * (1 - lipNudge) + pIn.x * lipNudge,
                y: pOut.y * (1 - lipNudge) + pIn.y * lipNudge,
                z: pOut.z * (1 - lipNudge) + pIn.z * lipNudge,
              }
            : r === 1
              ? { x: 0.5 * (pOut.x + pIn.x), y: 0.5 * (pOut.y + pIn.y), z: 0.5 * (pOut.z + pIn.z) + 0.003 }
              : pIn;
          verts.push(p.x, p.y, p.z);
          deformWeights.push(r === 0 ? hoodDeformW(s) * 0.92 : hoodDeformW(s) * 0.45);
          uvs.push(clamp(0.06 + uFrac * 0.88, 0.02, 0.98), vTex);
        }
      }
      for (let r = 0; r < 2; r++) {
        for (let j = 0; j < ns; j++) {
          const a = lipStart + r * (ns + 1) + j;
          const b = a + 1;
          const c = a + (ns + 1);
          const d = c + 1;
          hoodIndices.push(a, c, b, b, c, d);
        }
      }

      // Part 3: Inner hood lining shell (`v` in bottom lining band [0.06..0.44], inward normals).
      // Terminates cleanly at `t = 0.82` behind the skull/neck so inner lining triangles can never
      // bleed or z-fight along the rear spine (`t = 1`) or sewn outer collar skirt.
      const innerGridStart = verts.length / 3;
      for (let i = 0; i <= ntInner; i++) {
        const t = i / nt;
        for (let j = 0; j <= ns; j++) {
          const uFrac = j / ns;
          const s = -1 + uFrac * 2;
          const p = evalInnerHood(s, t);
          // Preserve horizontal stripe orientation across the inner hood walls (`v` in [0.05..0.41], below guard band)
          const vLining = 0.05 + (1 - Math.abs(s)) * 0.36;
          verts.push(p.x, p.y, p.z);
          deformWeights.push(hoodDeformW(s) * 0.45);
          uvs.push(clamp(0.06 + t * 0.88, 0.02, 0.98), clamp(vLining, 0.02, 0.42));
        }
      }
      for (let i = 0; i < ntInner; i++) {
        for (let j = 0; j < ns; j++) {
          const a = innerGridStart + i * (ns + 1) + j;
          const b = a + 1;
          const c = a + (ns + 1);
          const d = c + 1;
          hoodIndices.push(a, c, b, b, c, d);
        }
      }
    } else if (shouldPullHoodOverOuter) {
      // Pulled-out folded hood emerging cleanly FROM the neck/collar opening and draping
      // flush OVER the back & collar of outerwear (jacket/coat) as a realistic upside-down
      // rounded-corner triangle (broad upper shoulders tapering to a softly rounded point).
      const nyHood = 16;
      const nxHood = 24;
      const yNapeCenter = isMale ? 1.522 : 1.446;
      const yNapeSide = isMale ? 1.512 : 1.436;
      const yCrestCenter = isMale ? 1.516 : 1.440;
      const yCrestSide = isMale ? 1.500 : 1.426;
      const yBotCowl = isMale ? 1.310 : 1.248;
      const rxCollar = isMale ? 0.092 : 0.076;
      const rxShoulderMax = isMale ? 0.148 : 0.128;
      const rxTip = isMale ? 0.036 : 0.030;

      for (let i = 0; i <= nyHood; i++) {
        const v = i / nyHood;
        // Phase 1 (v in [0..0.16]): collar exit wrap rising from nape neck ring over the jacket collar.
        // Phase 2 (v in [0.16..1.0]): upside-down rounded-corner triangle draping down the upper back.
        const collarExitT = clamp(v / 0.16, 0, 1);
        const drapeV = clamp((v - 0.16) / 0.84, 0, 1);
        const exitSmooth = smoothstep(0, 1, collarExitT);

        // Upside-down rounded-corner triangle width curve:
        // broad rounded upper corners peaking around drapeV ≈ 0.22, then tapering smoothly
        // into a softly rounded bottom apex at drapeV = 1.0.
        let rxDrape;
        if (drapeV <= 0.22) {
          const tTop = smoothstep(0, 0.22, drapeV);
          rxDrape = rxCollar + (rxShoulderMax - rxCollar) * tTop;
        } else {
          const tTaper = clamp((drapeV - 0.22) / 0.78, 0, 1);
          const roundCap = Math.pow(Math.max(0, 1 - Math.pow(tTaper, 1.35)), 0.72);
          rxDrape = rxTip + (rxShoulderMax - rxTip) * roundCap;
        }
        const rx = rxCollar * (1 - exitSmooth) + rxDrape * exitSmooth;
        const foldArch = Math.sin(drapeV * Math.PI);
        const tipRound = smoothstep(0.76, 1.0, drapeV);

        for (let j = 0; j <= nxHood; j++) {
          const u = j / nxHood;
          const s = (u - 0.5) * 2; // -1 .. +1 across upper back
          const absS = Math.abs(s);
          const archS = Math.cos(s * Math.PI * 0.5);

          const thetaNeck = Math.PI - s * Math.PI * 0.44;
          const yNeckAnchor = yNapeCenter - (yNapeCenter - yNapeSide) * (absS * absS);
          const neckPt = sampleAnatomicalNeckRing(yNeckAnchor, thetaNeck, isMale, 0.005);

          const yCrestHere = yCrestCenter - (yCrestCenter - yCrestSide) * (absS * absS);
          const yBotHere = yBotCowl + (isMale ? 0.022 : 0.018) * (absS * absS);
          const yDrape = yCrestHere - drapeV * (yCrestHere - yBotHere);
          const xDrape = s * rx;

          const collarArchLift = Math.sin(collarExitT * Math.PI) * (isMale ? 0.010 : 0.008) * (0.45 + 0.55 * archS);
          const xH = neckPt.x * (1 - exitSmooth) + xDrape * exitSmooth;
          const yH = (neckPt.y * (1 - exitSmooth) + yDrape * exitSmooth) + collarArchLift;

          const sl = torsoAt(Math.max(0.65, yH), isMale);
          const rxOuter = sl.rx + resolvedOuterClearance + 0.008;
          const rzOuterBack = (sl.rzBack || sl.rz) + resolvedOuterClearance + 0.005;
          const latRatio = clamp(Math.abs(xH) / Math.max(0.06, rxOuter), 0, 0.95);
          const zOuterSurf = sl.cz - rzOuterBack * Math.pow(Math.max(0, 1 - latRatio * latRatio), 0.28);

          const collarRoll = Math.sin(collarExitT * Math.PI * 0.5) * (1 - smoothstep(0.16, 0.42, v)) * 0.014 * Math.pow(archS, 0.65);
          const bodyLoft = (0.011 + 0.022 * foldArch) * Math.pow(archS, 0.68) * (1 - 0.45 * tipRound);
          const centerCrease = 0.005 * Math.exp(-Math.pow(s / 0.22, 2)) * foldArch;
          const edgeClear = 0.0075;
          const zDrape = zOuterSurf - edgeClear - Math.max(0, collarRoll + bodyLoft - centerCrease);

          const zNape = Math.min(neckPt.z - 0.012, zOuterSurf + 0.004 * (1 - absS) - 0.004 * absS);
          const zH = zNape * (1 - exitSmooth) + zDrape * exitSmooth;

          verts.push(xH, yH, zH);
          deformWeights.push(1.0);
          uvs.push(clamp(0.12 + u * 0.76, 0.04, 0.96), clamp(0.92 - v * 0.34, 0.54, 0.96));
        }
      }
      for (let i = 0; i < nyHood; i++) {
        for (let j = 0; j < nxHood; j++) {
          const a = hoodStartIdx + i * (nxHood + 1) + j;
          const b = a + 1;
          const c = a + (nxHood + 1);
          const d = c + 1;
          hoodIndices.push(a, b, c, b, d, c);
        }
      }
    } else {
      // Standalone folded hood attached directly to the rear collar seam (`crewNeckBackY`)
      // and draped across the upper back as a real upside-down rounded-corner triangle
      // (broad rounded upper shoulders tapering cleanly to a softly rounded point).
      // Samples the hoodie's OWN torso back surface (`evalTorsoSurfaceAt`) at every vertex
      // so 100% of the triangle perimeter rests cleanly OUTSIDE the back shell (never clipped
      // into a floating oval stain!).
      const nyHood = 16;
      const nxHood = 24;
      const yTopCenter = crewNeckBackY - 0.004;
      const yTopSide = crewNeckSideY - 0.012;
      const yBotCenter = isMale ? 1.310 : 1.248;
      const rxCollar = isMale ? 0.092 : 0.076;
      const rxShoulderMax = isMale ? 0.148 : 0.128;
      const rxTip = isMale ? 0.036 : 0.030;

      for (let i = 0; i <= nyHood; i++) {
        const v = i / nyHood;
        let rx;
        if (v <= 0.22) {
          const tTop = smoothstep(0, 0.22, v);
          rx = rxCollar + (rxShoulderMax - rxCollar) * tTop;
        } else {
          const tTaper = clamp((v - 0.22) / 0.78, 0, 1);
          const roundCap = Math.pow(Math.max(0, 1 - Math.pow(tTaper, 1.35)), 0.72);
          rx = rxTip + (rxShoulderMax - rxTip) * roundCap;
        }
        const foldArch = Math.sin(v * Math.PI);
        const tipRound = smoothstep(0.76, 1.0, v);

        for (let j = 0; j <= nxHood; j++) {
          const u = j / nxHood;
          const s = (u - 0.5) * 2; // -1 .. +1 across upper back
          const absS = Math.abs(s);
          const archS = Math.cos(s * Math.PI * 0.5);

          const xH = s * rx;
          const yTopHere = yTopCenter - (yTopCenter - yTopSide) * (absS * absS);
          // Slightly rounded bottom tip so the triangle apex looks like soft draped fleece
          const yBotHere = yBotCenter + (isMale ? 0.024 : 0.020) * (absS * absS);
          const yH = yTopHere - v * (yTopHere - yBotHere);

          // Sample the EXACT back surface of this hoodie's torso shell at (xH, yH)
          const refSl = torsoAt(Math.max(0.65, yH), isMale);
          const rxRef = Math.max(0.08, refSl.rx + effLayerOffset + fitEase);
          const sinBack = clamp(xH / rxRef, -0.92, 0.92);
          const thetaBack = sinBack >= 0
            ? Math.PI - Math.asin(sinBack)
            : -Math.PI - Math.asin(sinBack);
          const torsoPt = evalTorsoSurfaceAt(thetaBack, yH, {});

          // Guaranteed positive rear clearance across the entire triangle perimeter
          // plus soft folded double-layer fleece loft and subtle central drape crease.
          const collarRoll = (1 - smoothstep(0.0, 0.24, v)) * 0.015 * Math.pow(archS, 0.65);
          const bodyLoft = (0.012 + 0.022 * foldArch) * Math.pow(archS, 0.68) * (1 - 0.45 * tipRound);
          const centerCrease = 0.005 * Math.exp(-Math.pow(s / 0.22, 2)) * foldArch;
          const edgeClear = 0.010;
          const zH = torsoPt.z - edgeClear - Math.max(0, collarRoll + bodyLoft - centerCrease);

          verts.push(xH, yH, zH);
          deformWeights.push(1.0);
          uvs.push(clamp(0.12 + u * 0.76, 0.04, 0.96), clamp(0.92 - v * 0.34, 0.54, 0.96));
        }
      }
      for (let i = 0; i < nyHood; i++) {
        for (let j = 0; j < nxHood; j++) {
          const a = hoodStartIdx + i * (nxHood + 1) + j;
          const b = a + 1;
          const c = a + (nxHood + 1);
          const d = c + 1;
          // Outward normals point strictly toward -Z (rear of avatar)
          hoodIndices.push(a, b, c, b, d, c);
        }
      }
    }
    hoodEndIdx = verts.length / 3;
  }

  // True 2-Piece Tailored Collar (`isCollaredShirt`, Group 3):
  //   1) Snug 360-degree Collar Stand hugging cylindrical neck (+3.2 mm clearance), seamlessly
  //      joining the torso V-placket when open or closing to top button when buttoned (`0 mm` step).
  //   2) Steeply draped conical Folded Collar Wings welded 1:1 along top fold crease, rolling
  //      naturally downward around the neck with crisp chest-resting collar points.
  while (lapelProfiles.length < (verts.length / 3) * 4) {
    lapelProfiles.push(0.0, 0.0, 0.0, 0.0);
  }
  const collarIndices = [];
  let collarVertStart = Infinity;
  const hasCollarButtons = Boolean(isCollaredShirt && collarPreset === 'oxford_button_down');
  if (isCollaredShirt && collarStandH > 0) {
    const nxCollar = 56;
    const nyStand = 5;
    const nyWing = 8;
    const outerCompact = hasOuterwear ? 0.88 : 1.0;
    const standClear = hasOuterwear ? 0.0026 : 0.0032;

    // Co-terminous front placket transition: no bare stand tab poking inside the open V,
    // and clean spread around tie knot when buttoned so collar points visibly flank both sides of the knot.
    const thetaGapBase = effectiveCollarOpen
      ? (collarPreset === 'polo_knit' ? 0.115 : 0.105)
      : 0.012;
    const thetaGapTop = effectiveCollarOpen
      ? (collarPreset === 'polo_knit' ? 0.165 : 0.155)
      : (hasNecktie ? 0.115 : 0.022);

    const evalStandPoint = (s, yNorm) => {
      // yNorm: 1.0 = top fold crease rim, 0.0 = base seam stitched onto shirt torso
      const gapAng = thetaGapBase * (1 - yNorm) + thetaGapTop * yNorm;
      const theta = gapAng + s * (2 * Math.PI - 2 * gapAng);
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const absSin = Math.abs(sinT);
      const yBase = collarSeamBaseY(cosT, absSin);
      // Smooth continuous upper fold crease (zero V-dip kink near front points & zero side cliff!)
      const frontAngleDist = Math.min(Math.abs(theta), Math.abs(2 * Math.PI - theta));
      const frontTaper = effectiveCollarOpen ? (0.45 + 0.55 * smoothstep(0.12, 0.48, frontAngleDist)) : 1.0;
      const yTopCrease = collarBaseLineY(cosT) + collarStandH * frontTaper;
      const yPt = yBase * (1 - yNorm) + yTopCrease * yNorm;
      const hLocal = Math.max(0.005, yTopCrease - yBase);
      // Snug cylindrical neck near fold crease while bottom seam (`yNorm = 0`) matches torso trapezius (`0 mm` gap)
      const rawNeck = sampleAnatomicalNeckRing(yPt, theta, isMale, standClear);
      const cylCapRx = (isMale ? 0.072 : 0.058) + standClear;
      const seamBlend = smoothstep(0.0, 0.72, yNorm);
      const rxUse = rawNeck.rx * (1 - seamBlend) + Math.min(rawNeck.rx, cylCapRx) * seamBlend;
      const x = rxUse * sinT;
      const z = rawNeck.z;
      return { x, y: yPt, z, cz: rawNeck.cz, rx: rxUse, theta, cosT, sinT, absSin, yBase, hLocal };
    };

    // Part A: Collar Stand (built top-to-bottom so quads face strictly outward)
    const standStartIdx = verts.length / 3;
    collarVertStart = standStartIdx;
    for (let i = 0; i <= nyStand; i++) {
      const yNorm = 1 - i / nyStand;
      for (let j = 0; j <= nxCollar; j++) {
        const s = j / nxCollar;
        const pt = evalStandPoint(s, yNorm);
        verts.push(pt.x, pt.y, pt.z);
        uvs.push(s, 0.03 + yNorm * 0.44);
        deformWeights.push(1.0);
        const stTip = 1 - smoothstep(0.0, 0.45, Math.min(s, 1 - s));
        lapelProfiles.push(0.40, yNorm, stTip, s < 0.5 ? 1.0 : -1.0);
      }
    }
    for (let i = 0; i < nyStand; i++) {
      for (let j = 0; j < nxCollar; j++) {
        const a = standStartIdx + i * (nxCollar + 1) + j;
        const b = a + 1;
        const c = a + (nxCollar + 1);
        const d = c + 1;
        collarIndices.push(a, c, b, b, c, d);
      }
    }

    // Part B: Crisp Tailored Collar Wings (angled diagonal front leading edge + razor-sharp pointed tip + slim side/back hug)
    const backDrop = collarStandH * (hasOuterwear ? 0.86 : (collarPreset === 'polo_knit' ? 0.84 : 0.82));
    const extraPoint = (
      collarPreset === 'oxford_button_down'
        ? (isMale ? 0.032 : 0.026)
        : collarPreset === 'polo_knit'
          ? (isMale ? 0.022 : 0.018)
          : (isMale ? 0.030 : 0.024)
    ) * (hasOuterwear ? 0.85 : 1.0);
    const wingSpreadDelta = (
      effectiveCollarOpen
        ? (collarPreset === 'polo_knit' ? 0.185 : (collarPreset === 'oxford_button_down' ? 0.165 : 0.215))
        : (hasNecktie
            ? (collarPreset === 'oxford_button_down' ? 0.175 : (collarPreset === 'polo_knit' ? 0.185 : 0.235))
            : (collarPreset === 'oxford_button_down' ? 0.085 : 0.115))
    ) * outerCompact;

    const frontTieLift = hasNecktie && !effectiveCollarOpen ? (hasOuterwear ? 0.0022 : 0.0040) : 0;

    const evalWingPoint = (s, wNorm) => {
      // wNorm: 0.0 = top fold crease (identical to stand top rim), 1.0 = outer folded edge & sharp front points
      const foldGap = thetaGapTop + wNorm * wingSpreadDelta;
      const theta = foldGap + s * (2 * Math.PI - 2 * foldGap);
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const absSin = Math.abs(sinT);
      const sEdgeDist = Math.min(s, 1 - s);

      const topPt = evalStandPoint(s, 1.0);
      // Sharp non-zero-slope point apex (`s = 0`) rising steeply along front (`s = 0 -> 0.145`) with zero duck-foot spoon belly
      const pTip = Math.pow(clamp(1 - sEdgeDist / 0.145, 0, 1), 1.75);
      const totalDrop = backDrop + pTip * extraPoint;
      const yWing = topPt.y - wNorm * totalDrop;

      const standAnchor = topPt;
      const frontEdgeWeight = smoothstep(0.20, 0.80, cosT);
      const rollBase = hasOuterwear
        ? (0.0014 + 0.0020 * frontEdgeWeight)
        : (hasNecktie ? (0.0046 + 0.0030 * frontEdgeWeight) : (0.0036 + 0.0022 * frontEdgeWeight));
      const coneSpread = hasOuterwear
        ? (0.0010 + 0.0022 * frontEdgeWeight)
        : (0.0022 + 0.0042 * frontEdgeWeight);
      const radialFlare = rollBase * Math.sin(clamp(wNorm / 0.28, 0, 1) * Math.PI * 0.5) + wNorm * coneSpread;

      // Interpolate radial contour cleanly along exact `theta` around neck cylinder (`zero lateral ear flaps!`)
      const ancDx = standAnchor.x;
      const ancDz = standAnchor.z - standAnchor.cz;
      const ancR = Math.max(0.035, Math.hypot(ancDx, ancDz));
      const wingRad = ancR + radialFlare;
      const dirX = topPt.sinT * (1 - wNorm * 0.65) + sinT * (wNorm * 0.65);
      const dirZ = topPt.cosT * (1 - wNorm * 0.65) + cosT * (wNorm * 0.65);
      const dirLen = Math.max(0.001, Math.hypot(dirX, dirZ));
      let wx = wingRad * (dirX / dirLen);
      let wz = standAnchor.cz + wingRad * (dirZ / dirLen);

      if (wNorm > 0.14 && frontEdgeWeight > 0.02) {
        const torsoUnder = evalTorsoSurfaceAt(theta, Math.min(collarSeamBaseY(cosT, absSin), yWing), {});
        const tuDx = torsoUnder.x;
        const tuDz = torsoUnder.z - torsoUnder.cz;
        const tuR = Math.hypot(tuDx, tuDz);
        const tieKnotClear = frontTieLift * (1 - wNorm * 0.25) * smoothstep(0.35, 1.0, cosT);
        const minShirtClear = (hasOuterwear ? (0.0010 + 0.0028 * frontEdgeWeight) : (0.0030 + 0.0034 * frontEdgeWeight)) + tieKnotClear;
        const wFade = smoothstep(0.14, 0.52, wNorm) * frontEdgeWeight;
        const wDx = wx;
        const wDz = wz - torsoUnder.cz;
        const wR = Math.max(0.03, Math.hypot(wDx, wDz));
        const reqR = tuR + minShirtClear;
        if (wR < reqR) {
          const nextR = wR + (reqR - wR) * wFade;
          const sc = nextR / wR;
          wx = wDx * sc;
          wz = torsoUnder.cz + wDz * sc;
        }
      }
      return { x: wx, y: yWing, z: wz, sinT, cosT };
    };

    const wingStartIdx = verts.length / 3;
    while (clothArcs.length < wingStartIdx * 2) {
      const vi = clothArcs.length / 2;
      clothArcs.push((uvs[vi * 2] || 0) * 0.45, (uvs[vi * 2 + 1] || 0) * 0.08);
    }
    for (let i = 0; i <= nyWing; i++) {
      const wNorm = i / nyWing;
      for (let j = 0; j <= nxCollar; j++) {
        const s = j / nxCollar;
        const pt = evalWingPoint(s, wNorm);
        const pTipWg = Math.pow(clamp(1 - Math.min(s, 1 - s) / 0.145, 0, 1), 1.75);
        verts.push(pt.x, pt.y, pt.z);
        uvs.push(s, 0.51 + (1 - wNorm) * 0.48);
        deformWeights.push(1.0);
        lapelProfiles.push(1.0, wNorm, pTipWg, s < 0.5 ? 1.0 : -1.0);
      }
    }
    const { clothArcs: wingMetricArcs } = computeTorsoMetricGrid(verts, nyWing, nxCollar, wingStartIdx);
    for (let k = 0; k < wingMetricArcs.length; k++) {
      clothArcs.push(wingMetricArcs[k]);
    }
    for (let i = 0; i < nyWing; i++) {
      for (let j = 0; j < nxCollar; j++) {
        const a = wingStartIdx + i * (nxCollar + 1) + j;
        const b = a + 1;
        const c = a + (nxCollar + 1);
        const d = c + 1;
        collarIndices.push(a, c, b, b, c, d);
      }
    }

    // Turned-under outer collar wing edge thickness (Group 3, zero inside-out edges & torso clearance safe)
    const wingEdgeRow = new Int32Array(nxCollar + 1);
    const wingPrevRow = new Int32Array(nxCollar + 1);
    for (let j = 0; j <= nxCollar; j++) {
      wingEdgeRow[j] = wingStartIdx + nyWing * (nxCollar + 1) + j;
      wingPrevRow[j] = wingStartIdx + (nyWing - 1) * (nxCollar + 1) + j;
    }
    appendTurnedUnderEdgeStrip({
      verts,
      uvs,
      deformWeights,
      lapelProfiles,
      clothArcs,
      edgeIndices: wingEdgeRow,
      prevIndices: wingPrevRow,
      czAtY: (y) => sampleAnatomicalNeckRing(y, 0, isMale, 0.002).cz,
      radius: hasOuterwear ? 0.00045 : 0.0011,
      returnDepth: hasOuterwear ? 0.005 : 0.0085,
      partKind: 1.0,
      baseFoldT: 0.90,
      tipWFn: (k) => {
        const s = k / nxCollar;
        return Math.pow(clamp(1 - Math.min(s, 1 - s) / 0.145, 0, 1), 1.75);
      },
      sideSignFn: (k) => ((k / nxCollar) < 0.5 ? 1.0 : -1.0),
      routeQuadIndices: (_k, a, c, b, d) => {
        collarIndices.push(a, c, b, b, c, d);
      },
    });

    // Optional subtle 3D collar-point buttons (`oxford_button_down`) seated cleanly on left & right points
    if (hasCollarButtons) {
      const btnSegs = 10;
      const btnRadius = isMale ? 0.0040 : 0.0036;
      const btnLift = 0.0018;
      for (const sTip of [0.025, 0.975]) {
        const bp = evalWingPoint(sTip, 0.86);
        const sideSign = bp.x >= 0 ? 1 : -1;
        // Outward normal tilted slightly away from sternum midline
        const nLen = Math.hypot(sideSign * 0.25, 0.96);
        const nxB = (sideSign * 0.25) / nLen;
        const nzB = 0.96 / nLen;
        const bx = bp.x + nxB * btnLift;
        const by = bp.y;
        const bz = bp.z + nzB * btnLift;
        // Orthonormal tangents on button disc plane: right = (+nzB, 0, -nxB), up = (0, 1, 0)
        const cIdx = verts.length / 3;
        verts.push(bx, by, bz);
        uvs.push(0.5, 0.62);
        deformWeights.push(1.0);
        lapelProfiles.push(0.98, 0.86, 0.90, sideSign);
        for (let k = 0; k <= btnSegs; k++) {
          const phi = (k / btnSegs) * 2 * Math.PI;
          const cr = Math.cos(phi) * btnRadius;
          const sr = Math.sin(phi) * btnRadius;
          verts.push(bx + cr * nzB, by + sr, bz - cr * nxB);
          uvs.push(0.5, 0.62);
          deformWeights.push(1.0);
          lapelProfiles.push(0.98, 0.86, 0.90, sideSign);
        }
        for (let k = 1; k <= btnSegs; k++) {
          collarIndices.push(cIdx, cIdx + k, cIdx + k + 1);
        }
      }
    }
  } else if (hasRibbedJacketCollar) {
    // True 3D double-walled ribbed bomber/track-jacket collar encircling the avatar's neck.
    // Welds seamlessly onto the jacket torso neckline (row i=0), rises ~2.2-2.6 cm around the
    // anatomical neck cylinder with a softly rolled knit crest, and tucks down inside the neck
    // opening so the collar reads as a distinct 3D neckband from every camera angle (never a flat
    // U-shaped circle printed on the chest!).
    const nxRib = nx;
    const ribRows = 5; // 0: outer seam base, 1: mid outer, 2: crest top outer, 3: crest inner, 4: inner lining base
    const ribH = isMale ? 0.024 : 0.021;
    const ribThick = isMale ? 0.0055 : 0.0048;
    const ribNeckClear = isMale ? 0.011 : 0.009;
    collarVertStart = verts.length / 3;
    while (clothArcs.length < collarVertStart * 2) {
      const vi = clothArcs.length / 2;
      clothArcs.push((uvs[vi * 2] || 0) * 0.45, (uvs[vi * 2 + 1] || 0) * 0.08);
    }

    for (let r = 0; r < ribRows; r++) {
      // r=0: torso neckline seam | r=1: 55% up outer | r=2: 100% top crest | r=3: top inner | r=4: tucked inside base
      const vRibTex = r === 0 ? 0.04 : (r === 1 ? 0.28 : (r === 2 ? 0.50 : (r === 3 ? 0.62 : 0.90)));
      for (let j = 0; j <= nxRib; j++) {
        const uFrac = j / nxRib;
        const theta = -Math.PI + uFrac * 2 * Math.PI;
        const sinT = (j === 0 || j === nxRib) ? 0 : Math.sin(theta);
        const cosT = Math.cos(theta);
        // Sample exact welded torso row i=0 seam position
        const bx = verts[j * 3];
        const by = verts[j * 3 + 1];
        const bz = verts[j * 3 + 2];

        // Target snug anatomical neck ring around the collar height (uniform standing rib band)
        const hScale = 0.84 + 0.16 * (1 - smoothstep(-0.3, 0.9, cosT));
        const hHere = ribH * hScale;
        const neckTop = sampleAnatomicalNeckRing(by + hHere, theta, isMale, ribNeckClear + ribThick);
        const neckInner = sampleAnatomicalNeckRing(by + hHere, theta, isMale, ribNeckClear);
        const neckBaseIn = sampleAnatomicalNeckRing(by + 0.002, theta, isMale, ribNeckClear - 0.002);

        let px, py, pz;
        if (r === 0) {
          // Sit flush on torso neckline row (1 mm radial lift to prevent z-fighting with chest seam)
          const rLen = Math.hypot(bx, bz) || 1;
          px = bx + (bx / rLen) * 0.0012;
          py = by;
          pz = bz + (bz / rLen) * 0.0012;
        } else if (r === 1) {
          // Rise crisply around the neck ring (not sloping flat across the chest)
          px = bx * 0.22 + neckTop.x * 0.78;
          py = by + hHere * 0.56;
          pz = bz * 0.22 + neckTop.z * 0.78;
        } else if (r === 2) {
          // Outer rounded top crest encircling the neck
          px = neckTop.x * 0.92 + neckInner.x * 0.08;
          py = by + hHere;
          pz = neckTop.z * 0.92 + neckInner.z * 0.08;
        } else if (r === 3) {
          // Inner top crest lip rolling gently into the neck opening
          px = neckInner.x;
          py = by + hHere * 0.95;
          pz = neckInner.z;
        } else {
          // Inner collar wall tucking cleanly down toward the neck base
          px = neckBaseIn.x;
          py = by + 0.002;
          pz = neckBaseIn.z;
        }

        // Preserve exact seam continuity at theta = -PI / +PI
        if (j === 0 || j === nxRib) px = 0;

        verts.push(px, py, pz);
        uvs.push(clamp(uFrac, 0.02, 0.98), clamp(vRibTex, 0.02, 0.96));
        deformWeights.push(1.0);
        lapelProfiles.push(0.0, 0.0, 0.0, 0.0);
        clothArcs.push(uFrac * 0.42, (r / (ribRows - 1)) * 0.03);
      }
    }
    for (let r = 0; r < ribRows - 1; r++) {
      for (let j = 0; j < nxRib; j++) {
        const a = collarVertStart + r * (nxRib + 1) + j;
        const b = a + 1;
        const c = a + (nxRib + 1);
        const d = c + 1;
        // Outward normals point away from neck center
        collarIndices.push(a, b, c, b, d, c);
      }
    }
  }

  let allIndices = tileIndices.length > 0
    ? [...frontIndices, ...backIndices, ...tileIndices]
    : [...frontIndices, ...backIndices];
  geo.setIndex(null);
  const detailIndices = collarIndices.length > 0 ? collarIndices : hoodIndices;
  if (detailIndices.length > 0) {
    allIndices = [...allIndices, ...detailIndices];
  }
  while (lapelProfiles.length < (verts.length / 3) * 4) {
    lapelProfiles.push(0.0, 0.0, 0.0, 0.0);
  }
  while (clothArcs.length < (verts.length / 3) * 2) {
    const vi = clothArcs.length / 2;
    clothArcs.push((uvs[vi * 2] || 0) * 0.65, (uvs[vi * 2 + 1] || 0) * 0.65);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('deformWeight', new THREE.Float32BufferAttribute(deformWeights, 1));
  geo.setAttribute('aLapelProfile', new THREE.Float32BufferAttribute(lapelProfiles, 4));
  geo.setAttribute('aClothArc', new THREE.Float32BufferAttribute(clothArcs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  if (tileIndices.length > 0) {
    geo.addGroup(frontIndices.length + backIndices.length, tileIndices.length, 2);
  }
  if (detailIndices.length > 0) {
    geo.addGroup(frontIndices.length + backIndices.length + tileIndices.length, detailIndices.length, 3);
  }
  geo.userData = {
    ...(geo.userData || {}),
    seamWeldPairs,
  };
  geo.computeVertexNormals();
  if (hoodRearSpineWeld && geo.attributes.normal) {
    const nAttr = geo.attributes.normal;
    const { rowStart, ns: nsW } = hoodRearSpineWeld;
    for (let j = 0; j <= Math.floor(nsW / 2); j++) {
      const iL = rowStart + j;
      const iR = rowStart + (nsW - j);
      const nx = nAttr.getX(iL) + nAttr.getX(iR);
      const ny = nAttr.getY(iL) + nAttr.getY(iR);
      const nz = nAttr.getZ(iL) + nAttr.getZ(iR);
      const len = Math.hypot(nx, ny, nz) || 1;
      nAttr.setXYZ(iL, nx / len, ny / len, nz / len);
      nAttr.setXYZ(iR, nx / len, ny / len, nz / len);
    }
    nAttr.needsUpdate = true;
  }
  const topArmscyeMeta = hasAppendedSleeves
    ? {
        torsoVertCount,
        sleeveEndVertCount,
        isMale,
        shoulderAcromionRx: topShoulderRx,
        yShoulder,
        endVertCount: sleeveEndVertCount,
      }
    : null;
  if (hasAppendedSleeves) {
    blendSleeveArmscyeNormals(geo, torsoVertCount, topArmscyeMeta);
  } else {
    weldGarmentSeamNormals(geo);
  }
  if (hoodCollarWeldGroups && geo.attributes.normal) {
    const nAttr = geo.attributes.normal;
    for (let g = 0; g < hoodCollarWeldGroups.length; g++) {
      const grp = hoodCollarWeldGroups[g];
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let k = 0; k < grp.length; k++) {
        const idx = grp[k];
        sx += nAttr.getX(idx);
        sy += nAttr.getY(idx);
        sz += nAttr.getZ(idx);
      }
      const len = Math.hypot(sx, sy, sz) || 1;
      const nxW = sx / len;
      const nyW = sy / len;
      const nzW = sz / len;
      for (let k = 0; k < grp.length; k++) {
        nAttr.setXYZ(grp[k], nxW, nyW, nzW);
      }
    }
    nAttr.needsUpdate = true;
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    ...(geo.userData || {}),
    silhouetteShape: isSweetheart ? 'sweetheart' : (isStraplessTop ? 'strapless' : shape),
    yTop,
    yBottom,
    isStrapless: isStraplessTop,
    isSweetheart,
    isTucked: Boolean(isTucked),
    isOuterwear: Boolean(isOuterwear),
    isInnerLayer: Boolean(!isOuterwear && hasOuterwear),
    hasStandingCollar: Boolean(isCollaredShirt),
    hasRibbedCollar: Boolean(hasRibbedJacketCollar),
    hasCollarLapels: Boolean(isCollaredShirt),
    hasLapelOuterwear: isLapelOuterwear,
    hasTurnedUnderHem: !isTucked,
    hasCollarEdgeThickness: Boolean((isCollaredShirt && collarStandH > 0) || hasRoundNeckEdgeThickness),
    isTailoredBlazer: Boolean(isTailoredBlazer),
    collarPreset,
    collarOpen: effectiveCollarOpen,
    hasCollarButtons,
    collarVertStart,
    hoodVertStart: hoodStartIdx,
    hoodVertEnd: hoodEndIdx,
    hasHoodGroup: hoodIndices.length > 0,
    isHooded: effectiveIsHooded,
    hoodOn: effectiveHoodOn,
    hasSleeves: hasAppendedSleeves,
    sleeveCutStyle: effSleeveCutStyle,
    sideSlits: effSideSlits,
    ySlitTop: yTopSlitLimit,
    hasFrontOpening: effHasFrontOpening,
    closureStyle: effClosureStyle,
    graphicPlacement: graphicPlacement || null,
    hasMappedSleeveUvs,
    hasFabricTileGroup: tileIndices.length > 0,
    armscyeMeta: topArmscyeMeta,
    seamWeldPairs,
  };
  return geo;
}

// ─── Shared Raised-Hood Envelope & Universal Headwear Containment ───

/**
 * Single source of truth for the raised-hood parametric outer and inner lining shells.
 * Shared between `createRealisticTopGeometry` (Hood-On) and `clampHeadwearVerticesToRaisedHood`
 * so headwear containment always matches the exact rendered hood geometry.
 */
function createRaisedHoodEvaluator(isMale, effLayerOffset = 0, sampleTorsoCollarAt = null) {
  const yCenter = isMale ? 1.655 : 1.565;
  const rxOpen = isMale ? 0.104 : 0.096;
  const ryOpen = isMale ? 0.158 : 0.146;
  const czHead = isMale ? 0.019 : 0.045;
  const zBrow = isMale ? 0.118 : 0.134;
  const zCheek = isMale ? 0.088 : 0.106;
  const yBackTop = isMale ? 1.778 : 1.681;
  const yBackNape = isMale ? 1.534 : 1.447;
  const ySideNape = isMale ? 1.531 : 1.444;
  const yFrontThroat = isMale ? 1.488 : 1.421;
  const zBackOcc = isMale ? -0.120 : -0.098;
  const collarRx = (isMale ? 0.076 : 0.058) + Math.max(0.014, effLayerOffset * 1.05);
  const headCoreY = yCenter - 0.02;

  const evalAnalyticCollarSeam = (signS, tVal) => {
    const tc = clamp(tVal, 0, 1);
    const theta = (signS < 0 ? -1 : 1) * tc * Math.PI;
    const cosT = Math.cos(theta);
    const sinT = tc <= 1e-6 || tc >= 1 - 1e-6 ? 0 : Math.sin(theta);
    let ySeam;
    if (cosT <= 0) {
      const tBack = smoothstep(-1.0, 0.0, cosT);
      ySeam = yBackNape * (1 - tBack) + ySideNape * tBack;
    } else {
      ySeam = ySideNape - (ySideNape - yFrontThroat) * Math.pow(Math.max(0, cosT), 1.35);
    }
    const yShoulder = isMale ? 1.472 : 1.412;
    const neckClear = Math.max(0.006, effLayerOffset);
    const anatAtY = sampleAnatomicalNeckRing(Math.max(yShoulder, ySeam), theta, isMale, neckClear);
    const outerCollarBoost = Math.max(0.014, effLayerOffset * 1.05);
    const rx = Math.max(anatAtY.rx, collarRx);
    const czRound = isMale ? 0.000 : 0.019;
    const rzB = (isMale ? 0.073 : 0.052) + outerCollarBoost;
    const rzF = (isMale ? 0.093 : 0.075) + outerCollarBoost;
    const zPure = cosT >= 0 ? czRound + rzF * cosT : czRound - rzB * (-cosT);
    const z = cosT >= 0 ? Math.max(zPure, anatAtY.z) : Math.min(zPure, anatAtY.z);
    return { x: rx * sinT, y: ySeam, z };
  };

  const sampleCollar = sampleTorsoCollarAt || evalAnalyticCollarSeam;
  const pSeamFront = sampleCollar(1, 0);
  const pSeamBack = sampleCollar(1, 1);

  const evalOuterHood = (s, t) => {
    const absS = Math.abs(s);
    const signS = s < 0 ? -1 : 1;
    const pSeam = sampleCollar(signS, t);
    if (absS >= 1 - 1e-7) {
      return { x: pSeam.x, y: pSeam.y, z: pSeam.z };
    }

    // Front face-opening arch (`t = 0`), closing smoothly onto `pSeamFront` at `|s| = 1`
    const ang = s * Math.PI;
    const yCrownF = yCenter + ryOpen;
    const yMidF = 0.5 * (yCrownF + pSeamFront.y);
    const ryArchF = 0.5 * (yCrownF - pSeamFront.y);
    const xF = Math.sin(ang) * rxOpen * (1 + 0.08 * absS);
    const yF = yMidF + Math.cos(ang) * ryArchF;
    const browW = Math.pow(Math.max(0, Math.cos(absS * Math.PI * 0.5)), 1.35);
    const chinW = Math.pow(absS, 2.2);
    const zF =
      zBrow * browW +
      (zCheek * (1 - chinW) + pSeamFront.z * chinW) * (1 - browW);

    // Smooth C1-continuous rear occiput spine (`t = 1`, `xB = 0`), meeting `pSeamBack` at `|s| = 1`
    const occDome = Math.pow(Math.max(0, Math.cos(absS * Math.PI * 0.5)), 1.18);
    const yB = pSeamBack.y + (yBackTop - pSeamBack.y) * occDome;
    const zOccCurve =
      (zBackOcc + 0.014 * Math.pow(Math.max(0, Math.cos(absS * Math.PI * 0.5)), 2.4)) -
      0.026 * Math.sin(Math.pow(absS, 0.80) * Math.PI);
    const backNeckW = Math.pow(smoothstep(0.68, 1.0, absS), 1.6);
    const zB = zOccCurve * (1 - backNeckW) + pSeamBack.z * backNeckW;

    // Transfinite Coons blend onto the 360-deg sewn hoodie neckline seam at `|s| = 1`
    const xUpper = xF * Math.cos(t * Math.PI * 0.5) * (1 + 0.14 * Math.sin(t * Math.PI));
    const crownLift =
      (isMale ? 0.016 : 0.014) *
      Math.sin(t * Math.PI) *
      Math.pow(Math.max(0, 1 - absS * 1.10), 1.4);
    const yUpper = yF * (1 - t) + yB * t + crownLift;
    const zUpper = zF * Math.cos(t * Math.PI * 0.5) + zB * Math.sin(t * Math.PI * 0.5);

    const seamW = Math.pow(smoothstep(0.56, 1.0, absS), 1.45);
    const dySeam = pSeam.y - (pSeamFront.y * (1 - t) + pSeamBack.y * t);
    const dzSeam = pSeam.z - (pSeamFront.z * Math.cos(t * Math.PI * 0.5) + pSeamBack.z * Math.sin(t * Math.PI * 0.5));

    let x = xUpper * (1 - seamW * Math.sin(t * Math.PI * 0.5)) + pSeam.x * seamW;
    let y = yUpper + seamW * dySeam;
    let z = zUpper + seamW * dzSeam;

    // Sculpted hoodie tailoring details, fading strictly to 0 along the sewn collar seam (`|s| -> 1`)
    const detailFade = 1 - smoothstep(0.72, 0.98, absS);
    const hemCasingLoft = 0.0016 * Math.sin(clamp(t / 0.11, 0, 1) * Math.PI);
    const centerSeamGroove = -0.0007 * Math.exp(-(s * s) / 0.0014) * smoothstep(0.09, 0.22, t);
    const softDrapeWave =
      0.0018 *
      Math.pow(Math.sin(clamp((absS - 0.38) / 0.54, 0, 1) * Math.PI), 1.5) *
      Math.sin(t * Math.PI);
    const radialDetail = (hemCasingLoft + centerSeamGroove + softDrapeWave) * detailFade;
    const rxDir = x;
    const ryDir = Math.max(0, y - headCoreY);
    const rzDir = z - czHead;
    const rLen = Math.max(1e-4, Math.hypot(rxDir, ryDir, rzDir));
    x += (rxDir / rLen) * radialDetail;
    y += (ryDir / rLen) * radialDetail;
    z += (rzDir / rLen) * radialDetail;

    return { x, y, z };
  };

  const evalInnerHood = (s, t) => {
    const absS = Math.abs(s);
    const p = evalOuterHood(s, t);
    // Keep inward vector horizontal/downward at the flared lower collar (`p.y < headCoreY`)
    // so inner lining triangles never pull upward across a concave outer collar curve.
    const targetY = Math.min(headCoreY, p.y);
    const vx = -p.x;
    const vy = targetY - p.y;
    const vz = czHead - p.z;
    const vLen = Math.max(1e-4, Math.hypot(vx, vy, vz));
    const tWall = 0.0068 + 0.0022 * smoothstep(0.62, 1.0, absS);
    return {
      x: p.x + (vx / vLen) * tWall,
      y: p.y + (vy / vLen) * tWall,
      z: p.z + (vz / vLen) * tWall,
    };
  };

  return {
    yCenter,
    headCoreY,
    czHead,
    rxOpen,
    ryOpen,
    zBrow,
    zCheek,
    zCollarF: pSeamFront.z,
    yBackTop,
    yBackNape: pSeamBack.y,
    zBackOcc,
    collarRx,
    evalOuterHood,
    evalInnerHood,
  };
}

const RAISED_HOOD_CAVITY_CACHE = new Map();

/**
 * Builds and caches an exact ray-triangle containment structure against the tightest
 * (`effLayerOffset = 0`) raised-hood inner lining mesh (`ns = 24`, `nt = 14`), mirrored on `|x|`.
 */
function getRaisedHoodCavity(isMale) {
  const key = isMale ? 'M' : 'F';
  if (RAISED_HOOD_CAVITY_CACHE.has(key)) {
    return RAISED_HOOD_CAVITY_CACHE.get(key);
  }

  const hood = createRaisedHoodEvaluator(isMale, 0);
  const { headCoreY, czHead, evalInnerHood } = hood;

  // Front opening rim curve (`t = 0`, `s` in [0..1]) indexed monotonically by clock angle `beta = atan2(|x|, y - headCoreY)`
  const rimSteps = 32;
  const rimSamples = [];
  for (let k = 0; k <= rimSteps; k++) {
    const s = k / rimSteps;
    const p = evalInnerHood(s, 0);
    const dx = Math.max(0, p.x);
    const dy = p.y - headCoreY;
    const dz = p.z - czHead;
    const r = Math.max(1e-4, Math.hypot(dx, dy, dz));
    const alpha = Math.acos(clamp(dz / r, -1, 1));
    const beta = Math.atan2(dx, dy);
    rimSamples.push({ beta, alpha, r });
  }
  rimSamples.sort((a, b) => a.beta - b.beta);

  // Exact right-half inner hood mesh triangles (`s` in [0..1], matching rendered `ns = 36`, `nt = 22`)
  const nsHalf = 18;
  const nt = 22;
  const grid = [];
  for (let i = 0; i <= nt; i++) {
    const t = i / nt;
    const row = [];
    for (let j = 0; j <= nsHalf; j++) {
      const s = j / nsHalf;
      const p = evalInnerHood(s, t);
      row.push([p.x, p.y - headCoreY, p.z - czHead]);
    }
    grid.push(row);
  }

  const numBuckets = 16;
  const buckets = Array.from({ length: numBuckets }, () => []);
  const addTri = (a, b, c) => {
    const e1x = b[0] - a[0];
    const e1y = b[1] - a[1];
    const e1z = b[2] - a[2];
    const e2x = c[0] - a[0];
    const e2y = c[1] - a[1];
    const e2z = c[2] - a[2];
    const tri = { ax: a[0], ay: a[1], az: a[2], e1x, e1y, e1z, e2x, e2y, e2z };
    const bA = Math.atan2(Math.max(0, a[0]), a[1]);
    const bB = Math.atan2(Math.max(0, b[0]), b[1]);
    const bC = Math.atan2(Math.max(0, c[0]), c[1]);
    const bMin = Math.max(0, Math.min(bA, bB, bC) - 0.14);
    const bMax = Math.min(Math.PI, Math.max(bA, bB, bC) + 0.14);
    const i0 = Math.max(0, Math.floor((bMin / Math.PI) * numBuckets));
    const i1 = Math.min(numBuckets - 1, Math.floor((bMax / Math.PI) * numBuckets));
    for (let bi = i0; bi <= i1; bi++) {
      buckets[bi].push(tri);
    }
  };

  for (let i = 0; i < nt; i++) {
    for (let j = 0; j < nsHalf; j++) {
      const a = grid[i][j];
      const b = grid[i][j + 1];
      const c = grid[i + 1][j];
      const d = grid[i + 1][j + 1];
      addTri(a, c, b);
      addTri(b, c, d);
    }
  }

  // Fallback lower collar arc (`s = 1`, `t` in [0..1]) indexed by `alpha`
  const collarSamples = [];
  for (let i = 0; i <= nt; i++) {
    const pt = grid[i][nsHalf];
    const r = Math.max(1e-4, Math.hypot(pt[0], pt[1], pt[2]));
    const alpha = Math.acos(clamp(pt[2] / r, -1, 1));
    collarSamples.push({ alpha, r });
  }
  collarSamples.sort((a, b) => a.alpha - b.alpha);

  const sampleRimAtBeta = (beta) => {
    if (beta <= rimSamples[0].beta) {
      return { alphaRim: rimSamples[0].alpha, rRim: rimSamples[0].r };
    }
    const last = rimSamples[rimSamples.length - 1];
    if (beta >= last.beta) {
      return { alphaRim: last.alpha, rRim: last.r };
    }
    for (let k = 0; k < rimSamples.length - 1; k++) {
      const s0 = rimSamples[k];
      const s1 = rimSamples[k + 1];
      if (beta <= s1.beta) {
        const span = Math.max(1e-6, s1.beta - s0.beta);
        const w = (beta - s0.beta) / span;
        return {
          alphaRim: s0.alpha + (s1.alpha - s0.alpha) * w,
          rRim: s0.r + (s1.r - s0.r) * w,
        };
      }
    }
    return { alphaRim: last.alpha, rRim: last.r };
  };

  const sampleCollarRadiusAtAlpha = (alpha) => {
    if (alpha <= collarSamples[0].alpha) return collarSamples[0].r;
    const last = collarSamples[collarSamples.length - 1];
    if (alpha >= last.alpha) return last.r;
    for (let k = 0; k < collarSamples.length - 1; k++) {
      const c0 = collarSamples[k];
      const c1 = collarSamples[k + 1];
      if (alpha <= c1.alpha) {
        const w = (alpha - c0.alpha) / Math.max(1e-6, c1.alpha - c0.alpha);
        return c0.r + (c1.r - c0.r) * w;
      }
    }
    return last.r;
  };

  // Möller–Trumbore ray-triangle hit from headCore origin `(0, 0, 0)` along unit ray `(ux, uy, uz)` (`ux > 0`)
  const sampleInnerRadius = (ux, uy, uz, beta) => {
    const bi = clamp(Math.floor((beta / Math.PI) * numBuckets), 0, numBuckets - 1);
    const tris = buckets[bi];
    let bestT = Infinity;
    const BARY_EPS = 1e-4;
    for (let k = 0; k < tris.length; k++) {
      const tr = tris[k];
      const px = uy * tr.e2z - uz * tr.e2y;
      const py = uz * tr.e2x - ux * tr.e2z;
      const pz = ux * tr.e2y - uy * tr.e2x;
      const det = tr.e1x * px + tr.e1y * py + tr.e1z * pz;
      if (Math.abs(det) < 1e-9) continue;
      const invDet = 1 / det;
      const tx = -tr.ax;
      const ty = -tr.ay;
      const tz = -tr.az;
      const u = (tx * px + ty * py + tz * pz) * invDet;
      if (u < -BARY_EPS || u > 1 + BARY_EPS) continue;
      const qx = ty * tr.e1z - tz * tr.e1y;
      const qy = tz * tr.e1x - tx * tr.e1z;
      const qz = tx * tr.e1y - ty * tr.e1x;
      const v = (ux * qx + uy * qy + uz * qz) * invDet;
      if (v < -BARY_EPS || u + v > 1 + BARY_EPS) continue;
      const hitT = (tr.e2x * qx + tr.e2y * qy + tr.e2z * qz) * invDet;
      if (hitT > 0.02 && hitT < bestT) {
        bestT = hitT;
      }
    }
    return Number.isFinite(bestT) ? bestT : null;
  };

  const cavity = {
    ...hood,
    maxRimBeta: rimSamples[rimSamples.length - 1].beta,
    sampleRimAtBeta,
    sampleCollarRadiusAtAlpha,
    sampleInnerRadius,
  };
  RAISED_HOOD_CAVITY_CACHE.set(key, cavity);
  return cavity;
}

/**
 * Universally clamps ALL headwear vertices strictly inside the raised hood's inner cavity
 * wherever covered by the hood shell (top crown, sides, temples, occiput, rear nape),
 * while leaving the front face opening (front brow band / cap visor) cleanly visible.
 */
function clampHeadwearVerticesToRaisedHood(verts, { isMale = false, kind = 'beanie' } = {}) {
  const cavity = getRaisedHoodCavity(isMale);
  const { headCoreY, czHead, yCenter, rxOpen, zBrow, yBackNape } = cavity;
  const isVisorKind =
    kind === 'baseball_cap' ||
    kind === 'flat_cap' ||
    kind === 'newsboy' ||
    kind === 'legionnaire';
  const clearance = 0.0055; // 5.5 mm inside inner lining (>= 7.4..11 mm inside outer hood shell)
  const rimBlendArc = 0.14; // ~8 deg smooth transition across front hem lip

  for (let i = 0; i < verts.length; i += 3) {
    const x = verts[i];
    const y = verts[i + 1];
    const z = verts[i + 2];

    const absX = Math.abs(x);
    const dy = y - headCoreY;
    const dz = z - czHead;
    const r = Math.hypot(absX, dy, dz);
    if (r < 1e-4) continue;

    // Tiny +1um bias away from x=0 prevents grazing-edge misses along the symmetry seam
    const dxRay = Math.max(1e-6, absX);
    const rRay = Math.hypot(dxRay, dy, dz);
    const ux = dxRay / rRay;
    const uy = dy / rRay;
    const uz = dz / rRay;
    const alpha = Math.acos(clamp(uz, -1, 1));
    const beta = Math.atan2(dxRay, dy);

    const { alphaRim, rRim } = cavity.sampleRimAtBeta(beta);
    let rInner = cavity.sampleInnerRadius(ux, uy, uz, beta);

    // Guard vertices in the hood-covered angular dome that fall near the lower throat/collar seam
    if (rInner === null && alpha >= alphaRim && y >= yBackNape - 0.085) {
      rInner = cavity.sampleCollarRadiusAtAlpha(alpha);
    }

    if (rInner !== null) {
      const rAllowed = Math.max(0.055, rInner - clearance);
      if (r > rAllowed) {
        const sc = rAllowed / r;
        verts[i] = x * sc;
        verts[i + 1] = headCoreY + dy * sc;
        verts[i + 2] = czHead + dz * sc;
      }
    } else if (alpha > alphaRim - rimBlendArc) {
      // Allow forward-projecting cap visors to pass cleanly out of the front face aperture
      const isForwardVisor =
        isVisorKind &&
        z > zBrow - 0.012 &&
        y < yCenter + 0.095 &&
        absX < rxOpen * 0.90;
      if (!isForwardVisor) {
        const rLipAllowed = Math.max(0.055, rRim - clearance);
        if (r > rLipAllowed) {
          const blend = smoothstep(alphaRim - rimBlendArc, alphaRim, alpha);
          const rNew = r - (r - rLipAllowed) * blend;
          const sc = rNew / r;
          verts[i] = x * sc;
          verts[i + 1] = headCoreY + dy * sc;
          verts[i + 2] = czHead + dz * sc;
        }
      }
    }
  }
}

// ─── Photo-Silhouette 3D Hat / Headwear Builder ───

/**
 * Generates an anatomically fitted 3D hat or headscarf mesh tailored to avatar skull
 * & brow coordinates (`avatar_female_1.glb` & `avatar_male_1.glb`) with `deformWeight = 0.0`.
 * Supports baseball/flat caps (with front curved visor), fedoras/sun hats/bucket/cowboy hats
 * (with 360-degree shaped brims & pinched crowns), knit beanies/kippahs (with ribbed cuff),
 * berets (tilted disk crown), and headscarves/turbans/hijabs.
 */
export function createRealisticHeadwearGeometry({
  isMale = false,
  layerOffset = 0.012,
  garmentText = '',
  garment = null,
  shellMask = null,
  aspect = 1.0,
  headwearLayout = null,
  bandanaStyle = null,
  hasHoodOn = false,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const identityText = `${garmentText} ${garment?.title || ''} ${garment?.name || ''} ${garment?.sub_category || ''} ${garment?.item_type || ''}`.toLowerCase();
  const fullText = `${identityText} ${garment?.caption || ''}`.toLowerCase();

  // Infer hat brim flare & overhead crown-to-visor UV seam from photo cutout
  let maskBrimRatio = 1.0;
  let vCapSeam = 0.28;
  if (Array.isArray(shellMask?.runsByRow) && shellMask.runsByRow.length >= 6) {
    const runs = shellMask.runsByRow;
    let jTop = 0;
    while (jTop < runs.length && !runs[jTop]?.length) jTop++;
    let jBot = runs.length - 1;
    while (jBot >= 0 && !runs[jBot]?.length) jBot--;
    const h = jBot - jTop;
    if (h >= 5) {
      const spanAt = (j) => {
        const rs = runs[j] || [];
        return rs.length ? Math.max(...rs.map((r) => r[1])) - Math.min(...rs.map((r) => r[0])) : 0;
      };
      const midW = spanAt(jTop + Math.floor(h * 0.40));
      const botW = spanAt(jTop + Math.floor(h * 0.84));
      if (midW > 0) maskBrimRatio = botW / midW;

      // Overhead cap cutouts narrow cleanly along the lower visor bill -> lift crown UV root
      let peakW = 0;
      let peakJ = jTop + Math.floor(h * 0.42);
      for (let j = jTop + Math.floor(h * 0.30); j <= jTop + Math.floor(h * 0.65); j++) {
        const wj = spanAt(j);
        if (wj > peakW) {
          peakW = wj;
          peakJ = j;
        }
      }
      if (peakW > 0 && aspect < 1.15 && botW < peakW * 0.86) {
        let seamJ = peakJ;
        for (let j = peakJ; j <= jTop + Math.floor(h * 0.66); j++) {
          if (spanAt(j) >= peakW * 0.90) seamJ = j;
        }
        vCapSeam = clamp(1 - (seamJ - jTop) / h, 0.32, 0.48);
      }
    }
  }

  // Detect side-profile hanging neck-cape silhouettes (e.g. Legionnaire / Sahara caps shot sideways)
  // even when title/caption is sparse or generic.
  let hasAsymmetricNeckCapeMask = false;
  if (Array.isArray(shellMask?.runsByRow) && shellMask.runsByRow.length >= 6) {
    const [uC0, uC1] = sampleOpaqueUSpan(shellMask, 0.74, 'full');
    const [uM0, uM1] = sampleOpaqueUSpan(shellMask, 0.54, 'full');
    const cCenter = (uC0 + uC1) * 0.5;
    const midSpan = uM1 - uM0;
    for (const vTail of [0.22, 0.14]) {
      const [uB0, uB1] = sampleOpaqueUSpan(shellMask, vTail, 'full');
      const bCenter = (uB0 + uB1) * 0.5;
      const botSpan = uB1 - uB0;
      const visorLeftProtrude = (uC0 - uM0 > 0.07) && (uB0 > uM0 + 0.12) && (bCenter > cCenter - 0.04);
      const visorRightProtrude = (uM1 - uC1 > 0.07) && (uB1 < uM1 - 0.12) && (bCenter < cCenter + 0.04);
      if (aspect <= 1.22 && midSpan > 0.45 && botSpan > 0.16 && botSpan < midSpan * 0.80 && (visorLeftProtrude || visorRightProtrude)) {
        hasAsymmetricNeckCapeMask = true;
        break;
      }
    }
  }

  // Classify identity fields (title/name/sub_category/item_type) before caption so AI captions
  // describing non-baseball hats ("curved visor", "cap-like crown") never override distinct hat archetypes.
  // However, an explicit neck-flap/legionnaire caption or silhouette ALWAYS promotes generic sun/classic
  // hats (fedora/baseball_cap) so neck capes are never lost as fedoras.
  const classifyHatText = (txt) => {
    if (!txt || !txt.trim()) return null;
    if (hasUnicodeTerm(txt, RE_HAT_HIJAB)) return 'hijab';
    if (hasUnicodeTerm(txt, RE_HAT_HEADBAND)) return 'headband';
    if (hasUnicodeTerm(txt, RE_HAT_BANDANA)) return 'bandana';
    if (hasUnicodeTerm(txt, RE_HAT_HEADSCARF)) return 'headscarf';
    if (hasUnicodeTerm(txt, RE_HAT_BERET)) return 'beret';
    if (hasUnicodeTerm(txt, RE_HAT_TRAPPER)) return 'trapper';
    if (hasUnicodeTerm(txt, RE_HAT_LEGIONNAIRE)) return 'legionnaire';
    if (hasUnicodeTerm(txt, RE_HAT_BEANIE)) return 'beanie';
    if (hasUnicodeTerm(txt, RE_HAT_COWBOY)) return 'cowboy';
    if (hasUnicodeTerm(txt, RE_HAT_NEWSBOY)) return 'newsboy';
    if (hasUnicodeTerm(txt, RE_HAT_FLAT_CAP)) return 'flat_cap';
    if (hasUnicodeTerm(txt, RE_HAT_BRIMMED)) return 'fedora';
    if (hasUnicodeTerm(txt, RE_HAT_CAP_EXPLICIT)) return 'baseball_cap';
    return null;
  };

  let kind = classifyHatText(identityText);
  if (
    (!kind || kind === 'fedora' || kind === 'baseball_cap') &&
    !hasUnicodeTerm(fullText, RE_HAT_HIJAB) &&
    (hasUnicodeTerm(fullText, RE_HAT_LEGIONNAIRE) || hasAsymmetricNeckCapeMask)
  ) {
    kind = 'legionnaire';
  }
  if (!kind && hasUnicodeTerm(identityText, RE_HAT_CAP)) {
    kind = hasAsymmetricNeckCapeMask ? 'legionnaire' : 'baseball_cap';
  }
  if (!kind) {
    kind = classifyHatText(fullText);
  }
  if (!kind) {
    if (hasAsymmetricNeckCapeMask) kind = 'legionnaire';
    else if (hasUnicodeTerm(fullText, RE_HAT_CAP)) kind = 'baseball_cap';
    else if (maskBrimRatio >= 1.32 || aspect >= 1.18) kind = 'fedora';
    else kind = 'beanie';
  }
  if ((kind === 'bandana' || kind === 'headband') && (bandanaStyle === 'folded' || bandanaStyle === 'full')) {
    kind = bandanaStyle === 'folded' ? 'headband' : 'bandana';
  }

  const isBucket = /(?:bucket|floppy|sun\s*hat|sunhat|כובע שמש|כובע טמבל|渔夫帽|バケット|버킷)/i.test(fullText);
  const isSunHat = /(?:sun\s*hat|sunhat|straw\s*hat|floppy|beach\s*hat|כובע שמש|כובע קש|草帽)/i.test(fullText);
  const isKippah = /(?:kippah|yarmulke|כיפה)/i.test(fullText);
  const isBeanieCuffed = kind === 'beanie' && !isKippah;

  // Measured skull & brow anchors (kept strictly above avatar eyes: F >= 1.59, M >= 1.685)
  const cz = isMale ? (kind === 'baseball_cap' ? 0.020 : 0.019) : (kind === 'baseball_cap' ? 0.045 : 0.045);
  const yBrim = isKippah
    ? (isMale ? 1.75 : 1.655)
    : kind === 'beanie'
      ? (isMale ? 1.698 : 1.608)
      : kind === 'baseball_cap'
        ? (isMale ? 1.693 : 1.607)
        : (isMale ? 1.705 : 1.615);
  const off = clamp(Number.isFinite(layerOffset) ? layerOffset * 0.55 : 0.008, 0.004, 0.020);
  const capOff = (kind === 'baseball_cap' || kind === 'beanie') ? clamp(off * 0.30, 0.0018, 0.0036) : clamp(off, 0.004, 0.011);
  const rxBase = kind === 'baseball_cap'
    ? (isMale ? 0.0815 : 0.0785) + capOff
    : kind === 'beanie'
      ? (isKippah ? (isMale ? 0.0835 : 0.081) : (isMale ? 0.0835 : 0.0810)) + capOff
      : (isMale ? 0.090 : 0.088) + off;
  const rzBase = kind === 'baseball_cap'
    ? (isMale ? 0.1070 : 0.1000) + capOff
    : kind === 'beanie'
      ? (isKippah ? (isMale ? 0.104 : 0.098) : (isMale ? 0.107 : 0.100)) + capOff
      : (isMale ? 0.112 : 0.105) + off;

  const verts = [];
  const uvs = [];
  const deformWeights = [];
  const frontIndices = [];
  const backIndices = [];

  const analyzeHeadwearMask = (mask) => {
    const res = { vCrownBot: 0.04, vCrownTop: 0.94, hasTopKnob: false, hasSplitBraids: false };
    const rows = mask?.runsByRow;
    if (!Array.isArray(rows) || rows.length < 6) return res;
    const nx = Math.max(1, mask.nx || 40);
    const lastIdx = rows.length - 1;
    const rowStats = new Array(rows.length);
    let peakRunW = 0;
    for (let r = 0; r <= lastIdx; r++) {
      const v = 1 - r / lastIdx;
      const runs = (rows[r] || [])
        .map(([a, b]) => [clamp(a / nx, 0, 1), clamp(b / nx, 0, 1)])
        .filter(([a, b]) => b - a >= 0.02);
      let maxRunW = 0;
      let widestRun = null;
      for (const run of runs) {
        const rw = run[1] - run[0];
        if (rw > maxRunW) { maxRunW = rw; widestRun = run; }
      }
      let hasSplitGap = false;
      let leftRun = null;
      let rightRun = null;
      if (runs.length >= 2) {
        for (let k = 0; k < runs.length - 1; k++) {
          if (runs[k + 1][0] - runs[k][1] >= 0.18) {
            hasSplitGap = true;
            leftRun = runs[0];
            rightRun = runs[runs.length - 1];
            break;
          }
        }
      }
      if (maxRunW > peakRunW) peakRunW = maxRunW;
      rowStats[r] = { v, runs, maxRunW, widestRun, hasSplitGap, leftRun, rightRun };
    }
    if (peakRunW <= 0.10) return res;

    let vBot = 0.04;
    for (let r = lastIdx; r >= 0; r--) {
      if (rowStats[r].maxRunW >= 0.55 * peakRunW) {
        vBot = rowStats[r].v;
        break;
      }
    }
    let vTop = 0.94;
    for (let r = 0; r <= lastIdx; r++) {
      if (rowStats[r].maxRunW >= 0.42 * peakRunW) {
        vTop = rowStats[r].v;
        break;
      }
    }
    if (vTop - vBot < 0.22) {
      vBot = 0.04;
      vTop = 0.94;
    }

    let hasTopKnob = false;
    if (vTop <= 0.88) {
      for (let r = 0; r <= lastIdx; r++) {
        const st = rowStats[r];
        if (st.v > vTop + 0.01 && st.maxRunW > 0 && st.maxRunW < 0.40 * peakRunW && st.widestRun) {
          const mid = (st.widestRun[0] + st.widestRun[1]) * 0.5;
          if (Math.abs(mid - 0.5) <= 0.24) {
            hasTopKnob = true;
            break;
          }
        }
      }
    }

    let hasSplitBraids = false;
    if (vBot >= 0.20) {
      for (let r = 0; r <= lastIdx; r++) {
        const st = rowStats[r];
        if (st.v < vBot - 0.01 && st.hasSplitGap && st.leftRun && st.rightRun) {
          if (st.leftRun[0] < 0.44 && st.rightRun[1] > 0.56) {
            hasSplitBraids = true;
            break;
          }
        }
      }
    }

    return { vCrownBot: vBot, vCrownTop: vTop, hasTopKnob, hasSplitBraids };
  };

  const maskInfo = analyzeHeadwearMask(shellMask);
  const atlasMeta = headwearLayout?.hasMultiViewAtlas ? headwearLayout : null;
  const atlasPanV0 = atlasMeta?.panoramaVMin ?? 0.02;
  const atlasPanV1 = atlasMeta?.panoramaVMax ?? 0.76;
  const atlasTopV1 = atlasMeta?.crownTopVMax ?? 0.98;
  const atlasPanSpan = atlasPanV1 - atlasPanV0;
  // Continuous un-wrapped U for RepeatWrapping atlas so seams crossing +-PI never invert interpolation
  const mapAtlasU = (theta) => 0.5 + theta / (2 * Math.PI);
  const mapAtlasPanV = (vRel) => clamp(atlasPanV0 + clamp(vRel, 0, 1) * atlasPanSpan, atlasPanV0, atlasPanV1);
  const mapAtlasCrownV = (vRelPan, vHeightFrac) => {
    const panV = mapAtlasPanV(vRelPan);
    const domeT = smoothstep(0.55, 0.96, vHeightFrac);
    return clamp(panV + (atlasTopV1 - panV) * domeT, atlasPanV0, atlasTopV1);
  };
  const clampUVToOpaqueRow = (u, v, inset = 0.03) => {
    const [uMinR, uMaxR] = sampleOpaqueUSpan(shellMask, v, 'full');
    if (uMaxR - uMinR <= inset * 2.2) return clamp(u, 0.18, 0.82);
    return clamp(u, uMinR + inset, uMaxR - inset);
  };

  let hijabWeldPairs = null;
  let hijabBackPoleRange = null;
  let hijabHemVertStart = null;
  if (kind === 'hijab') {
    // Dedicated Anatomical 3D Hijab Shell (smooth rounded front-polar spherical wrap +
    // conforming neck wrap & curved U-hem shoulder/chest drape with strict shared UV contract):
    //   - Primary cloth vertices (crown, rounded back, sides, face-frame rim, neck, shoulders, chest):
    //     u in [0.05, 0.95], v in [0.18, 0.95]
    //   - Bottom-most hem / lace-trim ring ONLY (y-lowest drape skirt ring):
    //     u in [0.05, 0.95], v in [0.02, 0.16]
    const hOff = clamp(off, 0.005, 0.012);
    const yC = isMale ? 1.676 : 1.576;
    const zC = isMale ? 0.046 : 0.040;
    const rxHead = (isMale ? 0.102 : 0.098) + hOff * 0.5;
    const ryTop = (isMale ? 0.141 : 0.138) + hOff * 0.5;
    const ryBot = isMale ? 0.126 : 0.123;
    const rzFront = (isMale ? 0.125 : 0.122) + hOff * 0.5;
    const rzBack = (isMale ? 0.128 : 0.120) + hOff * 0.5;

    // Part 1: Smooth Rounded Cranial Wrap (front-polar ellipsoid -> zero back corner, zero crown/forehead poke)
    const nAlpha = 24;
    const nPhi = 48;
    const alphaForehead = isMale ? 0.325 : 0.335;
    const alphaChin = isMale ? 1.23 : 1.25;
    const hoodStartIdx = verts.length / 3;
    hijabWeldPairs = [];

    for (let i = 0; i <= nAlpha; i++) {
      const uRing = i / nAlpha;
      const isBackPole = i === nAlpha;
      for (let j = 0; j <= nPhi; j++) {
        const phi = -Math.PI + (j / nPhi) * 2 * Math.PI;
        const uPhi = 0.5 * (1 - Math.cos(phi));
        const alphaOpen = alphaForehead + (alphaChin - alphaForehead) * Math.pow(uPhi, 0.90);
        const alpha = alphaOpen + (Math.PI - alphaOpen) * uRing;

        const sinA = isBackPole ? 0 : Math.sin(alpha);
        const cosA = isBackPole ? -1 : Math.cos(alpha);
        const sinP = Math.sin(phi);
        const cosP = Math.cos(phi);
        const ry = cosP >= 0 ? ryTop : ryBot;
        const rz = cosA >= 0 ? rzFront : rzBack;

        // Ultra-subtle organic wrap ripple (<= 1.2 mm), fading smoothly to zero at rim and rear pole
        const wrapRipple =
          0.0012 *
          Math.sin(phi * 3.0 + uRing * 4.5) *
          Math.sin(uRing * Math.PI) *
          smoothstep(0.15, 0.55, uPhi);

        const x = isBackPole ? 0 : (rxHead + wrapRipple * 0.6) * sinA * sinP;
        const y = isBackPole ? yC : yC + (ry + wrapRipple * 0.5) * sinA * cosP;
        const z = zC + (rz + (cosA < 0 ? wrapRipple : 0)) * cosA;

        verts.push(x, y, z);
        // Track cranial morph scale (tall/short head expansion) so scalp/forehead never pokes from top-down view
        deformWeights.push(1.0);

        const uRaw = clamp(0.5 + 0.42 * sinA * sinP, 0.06, 0.94);
        const vRaw = clamp(0.92 - 0.44 * uRing - 0.14 * uPhi * (1 - uRing), 0.22, 0.94);
        uvs.push(uRaw, vRaw);
      }
      const rowStart = hoodStartIdx + i * (nPhi + 1);
      hijabWeldPairs.push([rowStart, rowStart + nPhi]);
      if (isBackPole) {
        hijabBackPoleRange = [rowStart, rowStart + nPhi];
      }
    }

    for (let i = 0; i < nAlpha; i++) {
      for (let j = 0; j < nPhi; j++) {
        const a = hoodStartIdx + i * (nPhi + 1) + j;
        const b = a + 1;
        const c = a + (nPhi + 1);
        const d = c + 1;
        frontIndices.push(a, b, c, b, d, c);
      }
    }

    // Part 2: Conforming Neck Wrap & Shoulder-to-Shoulder Curved Arch Drape (no vertical skirting)
    // (suppressed under raised hood so exterior cape tucks cleanly inside the hoodie collar without bleeding)
    if (!hasHoodOn) {
      const nyDrape = 18;
      const nxDrape = 48;
      const drapeStartIdx = verts.length / 3;
      const neckClear = Math.max(0.014, hOff * 1.45);

      const yTopFront = isMale ? 1.574 : 1.476;
      const yTopSide = isMale ? 1.610 : 1.514;
      const yTopBack = isMale ? 1.640 : 1.544;

      const yBotFront = isMale ? 1.295 : 1.215;
      const yBotSide = isMale ? 1.440 : 1.352;
      const yBotBack = isMale ? 1.325 : 1.245;

      const evalHijabDrapeTop = (theta) => {
        const cosT = Math.cos(theta);
        const fW = Math.pow(Math.max(0, cosT), 1.4);
        const bW = Math.pow(Math.max(0, -cosT), 1.3);
        const yDesired = yTopSide + (yTopFront - yTopSide) * fW + (yTopBack - yTopSide) * bW;
        const anat = sampleAnatomicalNeckRing(Math.min(yDesired, isMale ? 1.585 : 1.490), theta, isMale, neckClear);
        // Tuck seamlessly INSIDE the lower boundary of Part 1 (under chin, below jaw, and inside rear occiput)
        // so zero neck/nape skin gap or inward pinch exists from side, oblique, or back angles.
        const zChinAnchor = isMale ? 0.095 : 0.086;
        const zNapeAnchor = isMale ? -0.070 : -0.075;
        let zCol = anat.z;
        if (cosT > 0) zCol = zCol * (1 - fW * 0.45) + Math.max(zCol, zChinAnchor) * (fW * 0.45);
        if (cosT < 0) zCol = zCol * (1 - bW * 0.65) + Math.min(zCol, zNapeAnchor) * (bW * 0.65);

        // Enforce exact geometric overlap above Part 1's lower ellipsoid wall at (anat.x, zCol)
        const radSq = (anat.x / rxHead) ** 2 + ((zCol - zC) / (zCol >= zC ? rzFront : rzBack)) ** 2;
        const yEllipWall = yC - ryBot * Math.sqrt(Math.max(0, 1 - Math.min(1, radSq)));
        const yCol = Math.max(yDesired, yEllipWall + 0.020);
        return { x: anat.x, y: yCol, z: zCol, rx: Math.abs(anat.x) };
      };

      const shoulderSpanX = (isMale ? 0.250 : 0.218) + hOff * 0.5;

      for (let i = 0; i <= nyDrape; i++) {
        const isHemRing = i === nyDrape;
        const vDrape = isHemRing ? 1.0 : (i / (nyDrape - 1)) * 0.90;
        const fSpread = Math.pow(smoothstep(0.02, 1.0, vDrape), 0.55);
        const fChest = Math.pow(smoothstep(0.00, 0.85, vDrape), 0.62);
        const vTex = isHemRing ? 0.06 : clamp(0.54 - (i / (nyDrape - 1)) * (0.54 - 0.185), 0.185, 0.54);

        for (let j = 0; j <= nxDrape; j++) {
          const theta = -Math.PI + (j / nxDrape) * 2 * Math.PI;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const pTop = evalHijabDrapeTop(theta);

          let x;
          let y;
          let z;
          if (i === 0) {
            x = pTop.x;
            y = pTop.y;
            z = pTop.z;
          } else {
            const frontW = Math.pow(Math.max(0, cosT), 1.35);
            const backW = Math.pow(Math.max(0, -cosT), 1.35);
            const sideW = Math.max(0, 1 - frontW - backW * 0.85);
            const yBot = yBotSide + (yBotFront - yBotSide) * frontW + (yBotBack - yBotSide) * backW;
            // Arch smoothly upward over the trapezius/deltoid ridge before meeting the shoulder edge
            const yBlend = vDrape + (Math.pow(vDrape, 1.38) - vDrape) * sideW;
            y = pTop.y + (yBot - pTop.y) * yBlend;

            const torsoSl = defaultGetTorsoSlice(y, isMale);
            const anatNeck = sampleAnatomicalNeckRing(Math.max(y, isMale ? 1.485 : 1.400), theta, isMale, neckClear);
            const clothClr = 0.015 + 0.006 * vDrape;

            // Smooth diagonal slope along shoulders terminating at outer shoulder crest (zero vertical cylinder skirt)
            const archWidth = shoulderSpanX * (1 - 0.12 * (frontW + backW));
            const rxTarget = Math.max(anatNeck.rx, torsoSl.rx + clothClr + 0.005, pTop.rx + (archWidth - pTop.rx) * fSpread);

            const zShoulderFront = (isMale ? 0.068 : 0.064) + 0.012 * vDrape;
            const zShoulderBack = (isMale ? -0.072 : -0.070) - 0.008 * vDrape;
            const zFrontTarget = Math.max(anatNeck.z, torsoSl.cz + torsoSl.rzFront + clothClr + 0.004, zShoulderFront);
            const zBackTarget = Math.min(anatNeck.z, torsoSl.cz - torsoSl.rzBack - clothClr - 0.006, zShoulderBack);

        // Strictly 2*pi-periodic folds (integer harmonics in theta) so j=0 and j=nxDrape weld seamlessly along the back midline
            const pleat =
              0.0024 *
              (0.5 + 0.5 * Math.cos(theta * 6.0 + 0.35 * Math.sin(vDrape * Math.PI))) *
              smoothstep(0.10, 0.50, vDrape);
            const wrapWave =
              0.0018 *
              (0.5 + 0.5 * Math.cos(theta * 2.0 - vDrape * 3.0 * Math.PI)) *
              smoothstep(0.08, 0.40, vDrape) *
              (1 - 0.3 * vDrape);
            const foldOut = pleat + wrapWave;

            const xTarget = (rxTarget + foldOut * 0.35) * sinT;
            const cosFull = Math.sign(cosT) * Math.pow(Math.abs(cosT), 0.72);
            const zBase =
              cosT >= 0
                ? torsoSl.cz + (zFrontTarget - torsoSl.cz + foldOut) * cosFull
                : torsoSl.cz + (zBackTarget - torsoSl.cz - foldOut * 0.6) * (-cosFull);

            x = pTop.x * (1 - fSpread) + xTarget * fSpread;
            z = pTop.z * (1 - fChest) + zBase * fChest;
            if (cosT >= 0.15) z = Math.max(z, torsoSl.cz + torsoSl.rzFront * cosFull + 0.012 * fChest);
            if (cosT <= -0.15) z = Math.min(z, torsoSl.cz - torsoSl.rzBack * (-cosFull) - 0.012 * fChest);
          }

          if (j === nxDrape) {
            const firstIdx = drapeStartIdx + i * (nxDrape + 1);
            x = verts[firstIdx * 3];
            y = verts[firstIdx * 3 + 1];
            z = verts[firstIdx * 3 + 2];
          }

          verts.push(x, y, z);
          deformWeights.push(1.0);

          const uDrape = clamp(0.5 + 0.42 * sinT, 0.06, 0.94);
          uvs.push(uDrape, vTex);
        }
      }

      hijabHemVertStart = drapeStartIdx + nyDrape * (nxDrape + 1);

      for (let i = 0; i < nyDrape; i++) {
        for (let j = 0; j < nxDrape; j++) {
          const a = drapeStartIdx + i * (nxDrape + 1) + j;
          const b = a + 1;
          const c = a + (nxDrape + 1);
          const d = c + 1;
          frontIndices.push(a, c, b, b, c, d);
        }
      }

      for (let i = 0; i <= nyDrape; i++) {
        const rowBase = drapeStartIdx + i * (nxDrape + 1);
        hijabWeldPairs.push([rowBase, rowBase + nxDrape]);
      }
    }
  } else if (kind === 'flat_cap') {
    // Dedicated British Ivy / Duckbill Flat Cap:
    // 1. Snug occipital/brow headband hiding temple hair cleanly (zero brow hair poke or gap).
    // 2. Classic sleek forward-canted teardrop wedge crown curving gently inward to a broad top
    //    deck, tapering cleanly forward onto the curved stiff visor (matching flat-cap side profile).
    // 3. Elevated-front planar (x, z - dy) UVs strictly clamped inside opaque cloth bounds
    //    [vClothMin..vClothMax] and clampUVToOpaqueRow so shadow/arch background never leaks in.
    const nyC = 18;
    const nxC = 32;
    const fcCz = isMale ? 0.019 : 0.041;
    const fcRx = isMale ? 0.0840 : 0.0825;
    const fcRz = isMale ? 0.105 : 0.101;
    const yBand = isMale ? 1.696 : 1.606;
    const crownRise = isMale ? 0.089 : 0.082;

    const clothSpan = Math.max(0.24, maskInfo.vCrownTop - maskInfo.vCrownBot);
    const vClothMin = clamp(maskInfo.vCrownBot + 0.10 * clothSpan, 0.14, 0.45);
    const vClothMax = clamp(maskInfo.vCrownTop - 0.08 * clothSpan, 0.62, 0.88);
    const [uMinMid, uMaxMid] = sampleOpaqueUSpan(shellMask, (vClothMin + vClothMax) * 0.5, 'full');
    const [uMinTop, uMaxTop] = sampleOpaqueUSpan(shellMask, clamp(vClothMax - 0.06, 0.25, 0.85), 'full');
    const uSafeMin = Math.max(uMinMid, uMinTop);
    const uSafeMax = Math.min(uMaxMid, uMaxTop);
    const hasSafeSpan = uSafeMax - uSafeMin > 0.20;
    const uCapMin = hasSafeSpan ? uSafeMin : uMinMid;
    const uCapMax = hasSafeSpan ? uSafeMax : uMaxMid;
    const uCapCenter = (uCapMin + uCapMax) * 0.5;
    const uEll = Math.min(0.30, Math.max(0.14, (uCapMax - uCapMin) * 0.42));
    const vCapCenter = (vClothMin + vClothMax) * 0.5;
    const vEll = Math.min(0.24, Math.max(0.10, (vClothMax - vClothMin) * 0.46));

    for (let i = 0; i <= nyC; i++) {
      const v = i / nyC; // 0 = snug headband rim, 1 = broad flat deck center
      const sinV = Math.sin(v * Math.PI * 0.5);
      const cosV = Math.cos(v * Math.PI * 0.5);
      // Rounded-flat crown deck clearing retracted skull & hair cleanly while sloping cleanly from sides
      const deckH = Math.pow(sinV, 0.42) * crownRise;
      // Gently tapered ivy dome: snug skull band -> slight lower cheek curve -> smoothly tapered top
      const midSwell = Math.sin(Math.pow(v, 0.85) * Math.PI);
      const rxRing = v === 1 ? 0 : fcRx * (0.98 * Math.pow(cosV, 0.88) + midSwell * 0.075);
      const rzRing = v === 1 ? 0 : fcRz * (Math.pow(cosV, 0.84) + midSwell * 0.045);

      for (let j = 0; j <= nxC; j++) {
        const theta = -Math.PI + (j / nxC) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const frontW = Math.max(0, cosT);
        const backW = Math.max(0, -cosT);

        // Rear band hugs occiput (-2.1 cm), front brow clears upper forehead corners & sits flush on visor root
        const yBandContour = -0.021 * Math.pow(backW, 1.3) - 0.004 * Math.pow(frontW, 1.2);
        const backHugInset = -0.002 * Math.pow(backW, 1.4) * (1 - v);
        // Classic British wedge slope fading smoothly to 0 at v=1 via cosV (zero apex bump!)
        const wedgeCant = (-0.017 * Math.pow(frontW, 1.15) + 0.005 * Math.pow(backW, 1.2)) * Math.sin(v * Math.PI) * cosV;
        // Forward-extended crown apron + brow root clearance ahead of forehead corners (z ~ 0.118 at +-30deg)
        const browClearZ = 0.015 * Math.pow(frontW, 1.05) * Math.pow(1 - v, 0.7);
        const noseCurve = Math.sin(Math.pow(v, 0.45) * Math.PI);
        const zForwardPull = browClearZ + 0.026 * Math.pow(frontW, 1.35) * noseCurve * (1 - 0.25 * v);
        const frontSealDrop = -0.006 * Math.pow(frontW, 1.4) * Math.sin(clamp(v / 0.40, 0, 1) * Math.PI) * cosV;
        const frontTaperX = 1.0 - (0.04 + 0.10 * Math.pow(v, 0.6)) * Math.pow(frontW, 1.4);

        const x = rxRing * frontTaperX * sinT;
        const z = fcCz + rzRing * cosT + zForwardPull + backHugInset;
        const y = yBand + yBandContour * (1 - Math.pow(v, 0.85)) + deckH + wedgeCant + frontSealDrop;

        verts.push(x, y, z);
        deformWeights.push(0.0);

        // Elevated-front orthographic UVs (x, z vs height) clamped strictly inside opaque crown cloth
        const nxPlanar = clamp(x / (fcRx * 1.06), -1, 1);
        const nzTilted = clamp(
          ((z - fcCz) / (fcRz * 1.15)) * 0.64 - (((y - yBand) / crownRise) - 0.45) * 0.48,
          -1,
          1,
        );
        const vTex = atlasMeta
          ? mapAtlasCrownV(clamp(0.45 + v * 0.45, 0.35, 0.95), v)
          : clamp(vCapCenter - nzTilted * vEll, vClothMin, vClothMax);
        const uTex = atlasMeta
          ? mapAtlasU(theta)
          : clampUVToOpaqueRow(uCapCenter + nxPlanar * uEll, vTex, 0.04);
        uvs.push(uTex, vTex);
      }
    }
    for (let i = 0; i < nyC; i++) {
      for (let j = 0; j < nxC; j++) {
        const a = i * (nxC + 1) + j;
        const b = a + 1;
        const c = a + (nxC + 1);
        const d = c + 1;
        frontIndices.push(a, c, b, b, c, d);
      }
    }

    // 2. Integrated Stiff Curved Peak seated strictly inside & beneath front crown rim (zero pinhole gap)
    const peakLen = isMale ? 0.062 : 0.056;
    const billThick = 0.0046;
    const nyB = 6;
    const nxB = 22;
    const vPeakMin = clamp(vClothMin + 0.04 * clothSpan, vClothMin, vClothMax - 0.08);
    const vPeakMax = clamp(vClothMin + 0.22 * clothSpan, vPeakMin + 0.04, vClothMax);
    const buildPeakLayer = (yOff, flip) => {
      const startIdx = verts.length / 3;
      for (let i = 0; i <= nyB; i++) {
        const vb = i / nyB; // 0 = anchored deep inside forehead band, 1 = curved front peak tip
        const edgeRound = Math.max(0.45, Math.sin(vb * Math.PI));
        for (let j = 0; j <= nxB; j++) {
          const ub = j / nxB;
          const uCentered = (ub - 0.5) * 2; // -1 .. +1
          const theta = uCentered * 0.42 * Math.PI;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const crescent = Math.pow(Math.max(0, Math.cos(uCentered * Math.PI * 0.5)), 1.25);
          const extendR = vb * peakLen * crescent;
          const x = (fcRx * 0.92 + extendR * 0.14) * sinT;
          const z = fcCz + (fcRz * 0.85 + extendR) * cosT;
          const yCenter = yBand + 0.002 * (1 - vb) - 0.003 * cosT - vb * (0.009 * crescent);
          const y = yCenter + yOff * edgeRound * Math.max(0.30, crescent);
          verts.push(x, y, z);
          deformWeights.push(0.0);
          const nxPeak = clamp(x / (fcRx * 1.06), -1, 1);
          const vTex = atlasMeta
            ? mapAtlasPanV(clamp(vPeakMax - vb * (vPeakMax - vPeakMin), vClothMin, vClothMax))
            : clamp(vPeakMax - vb * (vPeakMax - vPeakMin), vClothMin, vClothMax);
          const uTex = atlasMeta
            ? mapAtlasU(theta)
            : clampUVToOpaqueRow(uCapCenter + nxPeak * uEll * 0.90, vTex, 0.04);
          uvs.push(uTex, vTex);
        }
      }
      for (let i = 0; i < nyB; i++) {
        for (let j = 0; j < nxB; j++) {
          const a = startIdx + i * (nxB + 1) + j;
          const b = a + 1;
          const c = a + (nxB + 1);
          const d = c + 1;
          if (flip) frontIndices.push(a, b, c, b, d, c);
          else frontIndices.push(a, c, b, b, c, d);
        }
      }
      return startIdx;
    };
    const topPeakIdx = buildPeakLayer(+billThick * 0.5, false);
    const botPeakIdx = buildPeakLayer(-billThick * 0.5, true);
    const rimRowOff = nyB * (nxB + 1);
    for (let j = 0; j < nxB; j++) {
      const t0 = topPeakIdx + rimRowOff + j;
      const t1 = t0 + 1;
      const b0 = botPeakIdx + rimRowOff + j;
      const b1 = b0 + 1;
      frontIndices.push(t0, b0, t1, t1, b0, b1);
    }
  } else if (kind === 'newsboy') {
    // Dedicated 8-Panel Newsboy / Gatsby / Baker Boy Cap:
    // 1. Snug occipital/brow headband clearing forehead corners cleanly.
    // 2. Fuller bloused 8-panel crown with subtle panel lobe puff and forward overhang over the visor.
    // 3. Integrated stiff curved peak seated inside and beneath the bloused front crown rim.
    // 4. Classic 3D fabric-covered button at the crown apex (0, yBand + crownRise, nbCz).
    const nyC = 18;
    const nxC = 32;
    const nbCz = isMale ? 0.019 : 0.041;
    const nbRx = isMale ? 0.091 : 0.088;
    const nbRz = isMale ? 0.111 : 0.106;
    const yBand = isMale ? 1.696 : 1.606;
    const crownRise = isMale ? 0.098 : 0.090;

    const clothSpan = Math.max(0.24, maskInfo.vCrownTop - maskInfo.vCrownBot);
    const vClothMin = clamp(maskInfo.vCrownBot + 0.10 * clothSpan, 0.14, 0.45);
    const vClothMax = clamp(maskInfo.vCrownTop - 0.08 * clothSpan, 0.62, 0.88);
    const [uMinMid, uMaxMid] = sampleOpaqueUSpan(shellMask, (vClothMin + vClothMax) * 0.5, 'full');
    const [uMinTop, uMaxTop] = sampleOpaqueUSpan(shellMask, clamp(vClothMax - 0.06, 0.25, 0.85), 'full');
    const uSafeMin = Math.max(uMinMid, uMinTop);
    const uSafeMax = Math.min(uMaxMid, uMaxTop);
    const hasSafeSpan = uSafeMax - uSafeMin > 0.20;
    const uCapMin = hasSafeSpan ? uSafeMin : uMinMid;
    const uCapMax = hasSafeSpan ? uSafeMax : uMaxMid;
    const uCapCenter = (uCapMin + uCapMax) * 0.5;
    const uEll = Math.min(0.30, Math.max(0.14, (uCapMax - uCapMin) * 0.42));
    const vCapCenter = (vClothMin + vClothMax) * 0.5;
    const vEll = Math.min(0.24, Math.max(0.10, (vClothMax - vClothMin) * 0.46));

    for (let i = 0; i <= nyC; i++) {
      const v = i / nyC;
      const sinV = Math.sin(v * Math.PI * 0.5);
      const cosV = Math.cos(v * Math.PI * 0.5);
      const deckH = Math.pow(sinV, 0.50) * crownRise;
      const midSwell = Math.sin(Math.pow(v, 0.82) * Math.PI);
      const rxBaseRing = v === 1 ? 0 : nbRx * (0.94 * Math.pow(cosV, 0.78) + midSwell * 0.16);
      const rzBaseRing = v === 1 ? 0 : nbRz * (0.96 * Math.pow(cosV, 0.76) + midSwell * 0.12);

      for (let j = 0; j <= nxC; j++) {
        const theta = -Math.PI + (j / nxC) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const frontW = Math.max(0, cosT);
        const backW = Math.max(0, -cosT);

        // Subtle 8-panel bloused lobes fading to 0 at headband (v=0) and button apex (v=1)
        const panelPuff = 0.0028 * Math.abs(Math.sin(4 * theta)) * Math.sin(v * Math.PI) * cosV;
        const rxRing = v === 1 ? 0 : rxBaseRing + panelPuff;
        const rzRing = v === 1 ? 0 : rzBaseRing + panelPuff;

        const yBandContour = -0.021 * Math.pow(backW, 1.3) - 0.004 * Math.pow(frontW, 1.2);
        const backHugInset = -0.002 * Math.pow(backW, 1.4) * (1 - v);
        // Classic forward-bloused newsboy overhang over the stiff peak
        const browClearZ = 0.014 * Math.pow(frontW, 1.05) * Math.pow(1 - v, 0.7);
        const overhangCurve = Math.sin(Math.pow(v, 0.55) * Math.PI);
        const zForwardPull = browClearZ + 0.024 * Math.pow(frontW, 1.25) * overhangCurve * (1 - 0.30 * v);
        const frontDrop = -0.008 * Math.pow(frontW, 1.3) * Math.sin(v * Math.PI) * cosV;
        const frontTaperX = 1.0 - 0.04 * Math.pow(v, 0.6) * Math.pow(frontW, 1.4);

        const x = rxRing * frontTaperX * sinT;
        const z = nbCz + rzRing * cosT + zForwardPull + backHugInset;
        const y = yBand + yBandContour * (1 - Math.pow(v, 0.85)) + deckH + frontDrop;

        verts.push(x, y, z);
        deformWeights.push(0.0);

        const nxPlanar = clamp(x / (nbRx * 1.12), -1, 1);
        const nzTilted = clamp(
          ((z - nbCz) / (nbRz * 1.18)) * 0.64 - (((y - yBand) / crownRise) - 0.45) * 0.48,
          -1,
          1,
        );
        const vTex = atlasMeta
          ? mapAtlasCrownV(clamp(0.45 + v * 0.45, 0.35, 0.95), v)
          : clamp(vCapCenter - nzTilted * vEll, vClothMin, vClothMax);
        const uTex = atlasMeta
          ? mapAtlasU(theta)
          : clampUVToOpaqueRow(uCapCenter + nxPlanar * uEll, vTex, 0.04);
        uvs.push(uTex, vTex);
      }
    }
    for (let i = 0; i < nyC; i++) {
      for (let j = 0; j < nxC; j++) {
        const a = i * (nxC + 1) + j;
        const b = a + 1;
        const c = a + (nxC + 1);
        const d = c + 1;
        frontIndices.push(a, c, b, b, c, d);
      }
    }

    // 2. Integrated Stiff Curved Peak seated inside & beneath the bloused front crown rim
    const peakLen = isMale ? 0.058 : 0.052;
    const billThick = 0.0046;
    const nyB = 6;
    const nxB = 22;
    const vPeakMin = clamp(vClothMin + 0.04 * clothSpan, vClothMin, vClothMax - 0.08);
    const vPeakMax = clamp(vClothMin + 0.22 * clothSpan, vPeakMin + 0.04, vClothMax);
    const buildNbPeakLayer = (yOff, flip) => {
      const startIdx = verts.length / 3;
      for (let i = 0; i <= nyB; i++) {
        const vb = i / nyB;
        const edgeRound = Math.max(0.45, Math.sin(vb * Math.PI));
        for (let j = 0; j <= nxB; j++) {
          const ub = j / nxB;
          const uCentered = (ub - 0.5) * 2;
          const theta = uCentered * 0.41 * Math.PI;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const crescent = Math.pow(Math.max(0, Math.cos(uCentered * Math.PI * 0.5)), 1.25);
          const extendR = vb * peakLen * crescent;
          const x = (nbRx * 0.86 + extendR * 0.14) * sinT;
          const z = nbCz + (nbRz * 0.82 + extendR) * cosT;
          const yCenter = yBand + 0.002 * (1 - vb) - 0.003 * cosT - vb * (0.009 * crescent);
          const y = yCenter + yOff * edgeRound * Math.max(0.30, crescent);
          verts.push(x, y, z);
          deformWeights.push(0.0);
          const nxPeak = clamp(x / (nbRx * 1.12), -1, 1);
          const vTex = atlasMeta
            ? mapAtlasPanV(clamp(vPeakMax - vb * (vPeakMax - vPeakMin), vClothMin, vClothMax))
            : clamp(vPeakMax - vb * (vPeakMax - vPeakMin), vClothMin, vClothMax);
          const uTex = atlasMeta
            ? mapAtlasU(theta)
            : clampUVToOpaqueRow(uCapCenter + nxPeak * uEll * 0.90, vTex, 0.04);
          uvs.push(uTex, vTex);
        }
      }
      for (let i = 0; i < nyB; i++) {
        for (let j = 0; j < nxB; j++) {
          const a = startIdx + i * (nxB + 1) + j;
          const b = a + 1;
          const c = a + (nxB + 1);
          const d = c + 1;
          if (flip) frontIndices.push(a, b, c, b, d, c);
          else frontIndices.push(a, c, b, b, c, d);
        }
      }
      return startIdx;
    };
    const topNbPeakIdx = buildNbPeakLayer(+billThick * 0.5, false);
    const botNbPeakIdx = buildNbPeakLayer(-billThick * 0.5, true);
    const rimNbRowOff = nyB * (nxB + 1);
    for (let j = 0; j < nxB; j++) {
      const t0 = topNbPeakIdx + rimNbRowOff + j;
      const t1 = t0 + 1;
      const b0 = botNbPeakIdx + rimNbRowOff + j;
      const b1 = b0 + 1;
      frontIndices.push(t0, b0, t1, t1, b0, b1);
    }

    // 3. Classic Fabric-Covered Top Button at the 8-Panel Crown Apex (suppressed under raised hood)
    if (!hasHoodOn) {
      const rBtn = 0.0115;
      const hBtn = 0.0068;
      const nyBtn = 5;
      const nxBtn = 16;
      const yApex = yBand + crownRise;
      const btnStartIdx = verts.length / 3;
      const vBtn = clamp(vClothMax - 0.04 * clothSpan, vClothMin, vClothMax);
      for (let i = 0; i <= nyBtn; i++) {
        const tBtn = i / nyBtn; // 0 = tucked base rim, 0.25 = outer equator, 1 = domed center top
        let rRing;
        let yRel;
        if (tBtn <= 0.25) {
          const s = tBtn / 0.25;
          rRing = rBtn * (0.72 + 0.28 * s);
          yRel = -0.0015 + s * 0.0028;
        } else {
          const s = (tBtn - 0.25) / 0.75; // 0 .. 1 dome
          rRing = s === 1 ? 0 : rBtn * Math.cos(s * Math.PI * 0.5);
          yRel = 0.0013 + Math.sin(s * Math.PI * 0.5) * (hBtn - 0.0028);
        }
        for (let j = 0; j <= nxBtn; j++) {
          const th = -Math.PI + (j / nxBtn) * 2 * Math.PI;
          const x = rRing * Math.sin(th);
          const z = nbCz + rRing * Math.cos(th);
          const y = yApex + yRel;
          verts.push(x, y, z);
          deformWeights.push(0.0);
          const uBtn = clampUVToOpaqueRow(uCapCenter + 0.05 * Math.sin(th), vBtn, 0.04);
          uvs.push(uBtn, clamp(vBtn - tBtn * 0.04, vClothMin, vClothMax));
        }
      }
      for (let i = 0; i < nyBtn; i++) {
        for (let j = 0; j < nxBtn; j++) {
          const a = btnStartIdx + i * (nxBtn + 1) + j;
          const b = a + 1;
          const c = a + (nxBtn + 1);
          const d = c + 1;
          frontIndices.push(a, c, b, b, c, d);
        }
      }
    }
  } else if (kind === 'trapper') {
    // Dedicated Quilted Trapper / Ushanka / Aviator Hat:
    // 1. Insulated dome crown clearing male/female retracted skull + hair cleanly, with
    //    elevated planar UVs mapped strictly into the upper crown cloth (never dipping into chin gap).
    // 2. Compact thick padded front brow peak / upturned cuff nested seamlessly into forehead rim.
    // 3. Double-sided volumetric hanging left/right earflaps flared smoothly outside avatar ears
    //    (|x| >= 0.095 at ear height so ears never clip) tapering beside jawline + rear nape curtain.
    const trCz = isMale ? 0.019 : 0.042;
    const trRx = (isMale ? 0.0845 : 0.0820) + capOff * 0.4;
    const trRz = (isMale ? 0.109 : 0.102) + capOff * 0.4;
    const yBand = isMale ? 1.696 : 1.608;
    const crownH = isMale ? 0.092 : 0.085;

    const [uMinCrown, uMaxCrown] = sampleOpaqueUSpan(shellMask, 0.72, 'full');
    const [uMinMid, uMaxMid] = sampleOpaqueUSpan(shellMask, 0.56, 'full');
    const uSafeMin = Math.max(uMinCrown, uMinMid);
    const uSafeMax = Math.min(uMaxCrown, uMaxMid);
    const uCrownMin = uSafeMax - uSafeMin > 0.18 ? uSafeMin : uMinCrown;
    const uCrownMax = uSafeMax - uSafeMin > 0.18 ? uSafeMax : uMaxCrown;
    const uCrownC = (uCrownMin + uCrownMax) * 0.5;
    const uCrownHalf = Math.min(0.30, Math.max(0.14, (uCrownMax - uCrownMin) * 0.43));

    const [uMinFlapRow, uMaxFlapRow] = sampleOpaqueUSpan(shellMask, 0.25, 'full');
    const flapRowWidth = Math.max(0.40, uMaxFlapRow - uMinFlapRow);
    // Anchor earflap UVs strictly inside the outer 18% left/right flap fabric strips so chin gaps are never sampled
    const uFlapMinL = clamp(uMinFlapRow + 0.04, 0.08, 0.26);
    const uFlapMaxL = clamp(uFlapMinL + flapRowWidth * 0.16, uFlapMinL + 0.06, 0.30);
    const uFlapMaxR = clamp(uMaxFlapRow - 0.04, 0.74, 0.92);
    const uFlapMinR = clamp(uFlapMaxR - flapRowWidth * 0.16, 0.70, uFlapMaxR - 0.06);

    // Part A: Insulated quilted crown dome
    const nyC = 16;
    const nxC = 32;
    for (let i = 0; i <= nyC; i++) {
      const v = i / nyC;
      const sinV = Math.sin(v * Math.PI * 0.5);
      const cosV = Math.cos(v * Math.PI * 0.5);
      const domeH = Math.pow(sinV, 0.74) * crownH;
      const rxRing = v === 1 ? 0 : trRx * (1.0 - 0.04 * v) * Math.pow(cosV, 0.68);
      const rzRing = v === 1 ? 0 : trRz * Math.pow(cosV, 0.68);

      for (let j = 0; j <= nxC; j++) {
        const theta = -Math.PI + (j / nxC) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const frontW = Math.max(0, cosT);
        const backW = Math.max(0, -cosT);
        const yRimTilt = (-0.004 * frontW - 0.014 * Math.pow(backW, 1.3)) * (1 - v);
        const browFwd = 0.010 * Math.pow(frontW, 1.1) * Math.pow(1 - v, 0.8);
        const x = rxRing * sinT;
        const z = trCz + rzRing * cosT + browFwd;
        const y = yBand + domeH + yRimTilt;

        verts.push(x, y, z);
        deformWeights.push(0.0);
        const nxP = clamp(x / (trRx * 1.05), -1, 1);
        const nzP = clamp(((z - trCz) / (trRz * 1.12)) * 0.62 - ((y - yBand) / crownH - 0.45) * 0.42, -1, 1);
        const uTex = atlasMeta ? mapAtlasU(theta) : clamp(uCrownC + nxP * uCrownHalf, uCrownMin + 0.03, uCrownMax - 0.03);
        const vTex = atlasMeta ? mapAtlasCrownV(clamp(0.55 + v * 0.38, 0.50, 0.94), v) : clamp(0.74 - nzP * 0.13, 0.58, 0.91);
        uvs.push(uTex, vTex);
      }
    }
    for (let i = 0; i < nyC; i++) {
      for (let j = 0; j < nxC; j++) {
        const a = i * (nxC + 1) + j;
        const b = a + 1;
        const c = a + (nxC + 1);
        const d = c + 1;
        frontIndices.push(a, c, b, b, c, d);
      }
    }

    // Part B: Compact thick padded front brow peak / cuff (seated inside forehead rim, zero pinhole gap)
    const peakStart = verts.length / 3;
    const nxP = 22;
    const peakMaxA = 0.36 * Math.PI;
    const peakLen = isMale ? 0.025 : 0.022;
    // Closed padded bolster cross-section: [radFrac, yOffMeters, vTex]
    const bolsterLoop = [
      [-0.08,  0.006, 0.56], // anchored inside front brow band
      [ 0.15,  0.008, 0.54],
      [ 0.62,  0.006, 0.50],
      [ 0.96,  0.001, 0.46],
      [ 1.00, -0.004, 0.44],
      [ 0.72, -0.007, 0.46],
      [ 0.18, -0.006, 0.50],
      [-0.08, -0.003, 0.54],
    ];
    for (let s = 0; s < bolsterLoop.length; s++) {
      const [rFrac, yOff, vP] = bolsterLoop[s];
      const extF = Math.max(0, rFrac);
      const tuck = rFrac < 0 ? 0.93 : 1.0;
      for (let j = 0; j <= nxP; j++) {
        const ub = j / nxP;
        const uC = (ub - 0.5) * 2;
        const theta = uC * peakMaxA;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const crescent = Math.pow(Math.max(0, Math.cos(uC * Math.PI * 0.5)), 1.15);
        const ext = extF * peakLen * crescent;
        const x = (trRx * tuck + ext * 0.12) * sinT;
        const z = trCz + (trRz * tuck + 0.008 * Math.pow(Math.max(0, cosT), 1.1) + ext) * cosT;
        const y = yBand - 0.004 * cosT - ext * 0.14 + yOff * (0.35 + 0.65 * crescent);
        verts.push(x, y, z);
        deformWeights.push(0.0);
        const uTex = atlasMeta ? mapAtlasU(theta) : clamp(uCrownC + uC * uCrownHalf * 0.85, uCrownMin + 0.03, uCrownMax - 0.03);
        uvs.push(uTex, atlasMeta ? mapAtlasPanV(vP) : vP);
      }
    }
    for (let s = 0; s < bolsterLoop.length - 1; s++) {
      for (let j = 0; j < nxP; j++) {
        const a = peakStart + s * (nxP + 1) + j;
        const b = a + 1;
        const c = a + (nxP + 1);
        const d = c + 1;
        frontIndices.push(a, c, b, b, c, d);
      }
    }

    // Part C: Volumetric quilted & fur-lined earflaps + contoured rear nape guard (clears ears |x| <= 0.0873 m)
    const flapHalfThick = 0.0042;
    const flapLen = isMale ? 0.124 : 0.114;
    const napeDrop = isMale ? 0.044 : 0.040;
    const nyF = 12;
    const nxF = 28;
    // Flap+nape wrap starts neatly behind peak temples (0.38*PI -> -0.38*PI) so side junction stays flush
    const flapStartA = 0.38 * Math.PI;
    const flapSpanA = 2 * Math.PI - 2 * flapStartA; // 223.2 deg wrapping sides + back
    const buildEarflapSurface = (isInner) => {
      const startIdx = verts.length / 3;
      for (let i = 0; i <= nyF; i++) {
        const vf = i / nyF; // 0 = flush inside crown base, 1 = rounded bottom earflap tips
        const outerTransition = smoothstep(0.0, 0.22, vf);
        const radialBias = isInner ? -flapHalfThick : (0.0005 + (flapHalfThick - 0.0005) * outerTransition);
        // Lateral flare swells outward around ear helix (vf=0.25..0.55) to ~0.092 m (clears |x|_ear <= 0.0873 m), then tapers smoothly
        const earClear = Math.sin(clamp(vf / 0.72, 0, 1) * Math.PI) * 0.0065;
        const jawIn = vf > 0.55 ? ((vf - 0.55) / 0.45) * 0.011 : 0;
        const bottomRimRound = vf > 0.85 ? (isInner ? -0.0015 : +0.0015) * ((vf - 0.85) / 0.15) : 0;

        for (let j = 0; j <= nxF; j++) {
          const uj = j / nxF;
          // Sweep front cheek edge smoothly backward as it descends to meet cheek/jawline naturally
          const baseTheta = flapStartA + uj * flapSpanA;
          const frontSweptBack = uj < 0.20
            ? 0.07 * Math.PI * (1 - uj / 0.20) * vf
            : (uj > 0.80 ? -0.07 * Math.PI * ((uj - 0.80) / 0.20) * vf : 0);
          const theta = baseTheta + frontSweptBack;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const absSin = Math.abs(sinT);
          const backW = Math.max(0, -cosT);

          // Twin symmetrical rounded earflap lobes peaking over left/right ears (absSin ~ 1), rising smoothly into rear nape skirt
          const leftCenter = -0.54 * Math.PI;
          const rightCenter = 0.54 * Math.PI;
          const distSide = sinT >= 0 ? Math.abs(theta - rightCenter) : Math.abs((theta > Math.PI ? theta - 2 * Math.PI : theta) - leftCenter);
          const earLobeEnv = Math.pow(Math.max(0, Math.cos(clamp(distSide / (0.28 * Math.PI), 0, 1) * Math.PI * 0.5)), 1.35);
          const napeEnv = Math.pow(backW, 1.4);
          const localDropMax = Math.max(earLobeEnv * flapLen, napeEnv * napeDrop);
          // Smooth cheek corner curve descending cleanly from behind brow bolster
          const edgePinch = 1.0 - 0.92 * Math.pow(Math.max(0, 1 - uj / 0.14), 1.4) - 0.92 * Math.pow(Math.max(0, (uj - 0.86) / 0.14), 1.4);
          const yRoot = yBand + 0.002 - 0.014 * Math.pow(backW, 1.3);
          const y = yRoot - vf * localDropMax * clamp(edgePinch, 0.04, 1.0);

          const rxLocal = (trRx * 0.99) + earClear * absSin - jawIn * earLobeEnv + radialBias + bottomRimRound;
          const rzLocal = (trRz * 0.98) + earClear * 0.35 + radialBias;
          const x = rxLocal * sinT;
          const z = trCz + rzLocal * cosT + 0.006 * vf * earLobeEnv;

          verts.push(x, y, z);
          deformWeights.push(0.0);

          // Sample outer/inner earflap UVs strictly inside outer solid left/right earflap strips
          let uTex;
          let vTex;
          if (sinT < -0.22) {
            const uT = isInner ? (0.45 + 0.35 * (1 - vf)) : (0.25 + 0.45 * (1 - Math.abs(sinT)));
            uTex = clamp(uFlapMinL + (uFlapMaxL - uFlapMinL) * uT, uFlapMinL, uFlapMaxL);
            vTex = isInner ? clamp(0.24 - vf * 0.08, 0.12, 0.30) : clamp(0.40 - vf * 0.20 * earLobeEnv, 0.14, 0.42);
          } else if (sinT > 0.22) {
            const uT = isInner ? (0.55 - 0.35 * (1 - vf)) : (0.75 - 0.45 * (1 - Math.abs(sinT)));
            uTex = clamp(uFlapMinR + (uFlapMaxR - uFlapMinR) * uT, uFlapMinR, uFlapMaxR);
            vTex = isInner ? clamp(0.24 - vf * 0.08, 0.12, 0.30) : clamp(0.40 - vf * 0.20 * earLobeEnv, 0.14, 0.42);
          } else {
            if (isInner) {
              // Inner rear nape lining samples solid dark earflap strip rather than center chin gap
              uTex = clamp((uFlapMinL + uFlapMaxL) * 0.50, uFlapMinL, uFlapMaxL);
              vTex = clamp(0.24 - vf * 0.06, 0.12, 0.28);
            } else {
              uTex = clamp(uCrownC + sinT * uCrownHalf, uCrownMin + 0.04, uCrownMax - 0.04);
              vTex = clamp(0.62 - vf * 0.08, 0.50, 0.68);
            }
          }
          if (atlasMeta && !isInner) {
            uTex = mapAtlasU(theta);
            vTex = mapAtlasPanV(clamp(0.54 - vf * 0.44, 0.06, 0.58));
          }
          uvs.push(uTex, vTex);
        }
      }
      for (let i = 0; i < nyF; i++) {
        for (let j = 0; j < nxF; j++) {
          const a = startIdx + i * (nxF + 1) + j;
          const b = a + 1;
          const c = a + (nxF + 1);
          const d = c + 1;
          if (isInner) frontIndices.push(a, b, c, b, d, c);
          else frontIndices.push(a, c, b, b, c, d);
        }
      }
      return startIdx;
    };
    const outerFlapIdx = buildEarflapSurface(false);
    const innerFlapIdx = buildEarflapSurface(true);
    // Stitch closed volumetric bottom rim and front cheek vertical edges of earflaps
    const botOff = nyF * (nxF + 1);
    for (let j = 0; j < nxF; j++) {
      const o0 = outerFlapIdx + botOff + j;
      const o1 = o0 + 1;
      const n0 = innerFlapIdx + botOff + j;
      const n1 = n0 + 1;
      frontIndices.push(o0, n0, o1, o1, n0, n1);
    }
    for (let i = 0; i < nyF; i++) {
      // Right cheek front edge (j=0) & left cheek front edge (j=nxF)
      const rO0 = outerFlapIdx + i * (nxF + 1);
      const rO1 = rO0 + (nxF + 1);
      const rI0 = innerFlapIdx + i * (nxF + 1);
      const rI1 = rI0 + (nxF + 1);
      frontIndices.push(rO0, rO1, rI0, rI0, rO1, rI1);

      const lO0 = outerFlapIdx + i * (nxF + 1) + nxF;
      const lO1 = lO0 + (nxF + 1);
      const lI0 = innerFlapIdx + i * (nxF + 1) + nxF;
      const lI1 = lI0 + (nxF + 1);
      frontIndices.push(lO0, lI0, lO1, lO1, lI0, lI1);
    }
  } else if (kind === 'legionnaire') {
    // Dedicated Legionnaire / Wide-Brimmed Hiking Neck-Flap Sun Hat:
    // 1. Sport / hiking crown dome calibrated above retracted skull & hair, mapping cleanly across
    //    headband + mesh/cloth crown bands up to the upper crown panel while clamping inside opaque rows.
    // 2. Curved sun visor (compact cap visor for legionnaire caps, or wide-wrapping ~200 deg outdoor
    //    hiking sun brim for safari/hiking/boonie neck-flap hats) projecting seamlessly from the band.
    // 3. Long flowing pleated sun-shield cape wrapping sides & rear neck (~15 cm drop) clearing ears,
    //    sampling exterior bright cloth when a front view exposes a dark under-cape shadow cavity.
    const isWideBrimLegionnaire = hasUnicodeTerm(fullText, RE_HAT_HIKING_WIDE_BRIM);
    const lgCz = isMale ? 0.019 : 0.042;
    const lgRx = (isMale ? 0.0835 : 0.0805) + capOff * 0.35;
    const lgRz = (isMale ? 0.107 : 0.100) + capOff * 0.35;
    const yBand = isMale ? 1.696 : 1.608;
    const crownH = isMale ? (isWideBrimLegionnaire ? 0.095 : 0.091) : (isWideBrimLegionnaire ? 0.089 : 0.085);

    const vCrownLo = clamp(headwearLayout?.vCrownLo ?? 0.60, 0.50, 0.72);
    const vCrownHi = clamp(headwearLayout?.vCrownHi ?? 0.92, vCrownLo + 0.14, 0.96);
    const vBrimLo = clamp(headwearLayout?.vBrimLo ?? 0.48, 0.35, 0.60);
    const vBrimHi = clamp(headwearLayout?.vBrimHi ?? 0.63, vBrimLo + 0.05, 0.70);
    const useBrightOuterCapeFromBrim = Boolean(headwearLayout?.hasDarkUnderCapeBottom);

    const [uC0, uC1] = sampleOpaqueUSpan(shellMask, clamp(vCrownLo + 0.30 * (vCrownHi - vCrownLo), 0.55, 0.85), 'full');
    const [uC0b, uC1b] = sampleOpaqueUSpan(shellMask, clamp(vCrownLo + 0.65 * (vCrownHi - vCrownLo), 0.62, 0.92), 'full');
    const uCrRaw0 = Math.max(uC0, uC0b);
    const uCrRaw1 = Math.min(uC1, uC1b);
    const crownSpanOk = (uCrRaw1 - uCrRaw0) > 0.16;
    const uCrownRawMin = crownSpanOk ? uCrRaw0 : uC0;
    const uCrownRawMax = crownSpanOk ? uCrRaw1 : uC1;
    const crownInset = Math.max(0.03, (uCrownRawMax - uCrownRawMin) * 0.14);
    const uCrownMin = clamp(uCrownRawMin + crownInset, 0.06, 0.88);
    const uCrownMax = clamp(uCrownRawMax - crownInset, uCrownMin + 0.08, 0.94);
    const uCrownC = (uCrownMin + uCrownMax) * 0.5;
    const uCrownHalf = (uCrownMax - uCrownMin) * 0.5;

    const [uM0, uM1] = sampleOpaqueUSpan(shellMask, (vBrimLo + vBrimHi) * 0.5, 'full');
    let uVisorMin = clamp(uCrownC - uCrownHalf * 0.72, 0.08, 0.84);
    let uVisorMax = clamp(uCrownC + uCrownHalf * 0.72, uVisorMin + 0.08, 0.92);
    if (uCrownRawMin - uM0 > 0.10) {
      // Sideways profile with visor extending left
      uVisorMin = clamp(uM0 + 0.05, 0.05, uCrownRawMin);
      uVisorMax = clamp(Math.max(uVisorMin + 0.10, uCrownRawMin + 0.05), uVisorMin + 0.08, 0.55);
    } else if (uM1 - uCrownRawMax > 0.10) {
      // Sideways profile with visor extending right
      uVisorMax = clamp(uM1 - 0.05, uCrownRawMax, 0.95);
      uVisorMin = clamp(Math.min(uVisorMax - 0.10, uCrownRawMax - 0.05), 0.45, uVisorMax - 0.08);
    }
    const uVisorC = (uVisorMin + uVisorMax) * 0.5;
    const uVisorHalf = (uVisorMax - uVisorMin) * 0.5;

    const [uB0, uB1] = sampleOpaqueUSpan(shellMask, 0.22, 'full');
    const [uB0b, uB1b] = sampleOpaqueUSpan(shellMask, 0.36, 'full');
    const uCpRaw0 = Math.max(uB0, uB0b);
    const uCpRaw1 = Math.min(uB1, uB1b);
    const capeSpanOk = (uCpRaw1 - uCpRaw0) > 0.14;
    const uCapeRawMin = capeSpanOk ? uCpRaw0 : uB0;
    const uCapeRawMax = capeSpanOk ? uCpRaw1 : uB1;
    const capeInset = Math.max(0.03, (uCapeRawMax - uCapeRawMin) * 0.16);
    const uCapeMin = clamp(uCapeRawMin + capeInset, 0.06, 0.88);
    const uCapeMax = clamp(uCapeRawMax - capeInset, uCapeMin + 0.08, 0.94);

    // Part A: Crown dome
    const nyC = 14;
    const nxC = 32;
    for (let i = 0; i <= nyC; i++) {
      const v = i / nyC;
      const sinV = Math.sin(v * Math.PI * 0.5);
      const cosV = Math.cos(v * Math.PI * 0.5);
      const domeH = isWideBrimLegionnaire
        ? Math.pow(sinV, 0.76) * crownH
        : Math.pow(sinV, 0.84) * crownH;
      const rxRing = v === 1 ? 0 : lgRx * (1 - 0.04 * v) * Math.pow(cosV, isWideBrimLegionnaire ? 0.72 : 0.78);
      const rzRing = v === 1 ? 0 : lgRz * Math.pow(cosV, isWideBrimLegionnaire ? 0.70 : 0.76);

      for (let j = 0; j <= nxC; j++) {
        const theta = -Math.PI + (j / nxC) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const frontW = Math.max(0, cosT);
        const backW = Math.max(0, -cosT);
        const yRimTilt = (-0.002 * frontW - 0.008 * frontW * frontW - 0.006 * backW) * (1 - v);
        const browClear = cosT > 0.15 ? 0.0032 * smoothstep(0.15, 0.85, cosT) * (1 - smoothstep(0, 0.35, v)) : 0;
        const x = (rxRing + browClear) * sinT;
        const z = lgCz + (rzRing + browClear) * cosT;
        const y = yBand + domeH + yRimTilt;

        verts.push(x, y, z);
        deformWeights.push(0.0);
        let uTex;
        let vTex;
        if (atlasMeta) {
          vTex = mapAtlasCrownV(clamp(vCrownLo + v * (vCrownHi - vCrownLo) - 0.015 * cosT * (1 - v), vCrownLo, vCrownHi), v);
          uTex = mapAtlasU(theta);
        } else {
          const uSpread = uCrownHalf * (1 - 0.75 * smoothstep(0.55, 1.0, v));
          vTex = clamp(vCrownLo + v * (vCrownHi - vCrownLo) - 0.02 * cosT * (1 - v), vCrownLo, vCrownHi);
          uTex = clampUVToOpaqueRow(clamp(uCrownC + uSpread * sinT, uCrownMin, uCrownMax), vTex, 0.03);
        }
        uvs.push(uTex, vTex);
      }
    }
    for (let i = 0; i < nyC; i++) {
      for (let j = 0; j < nxC; j++) {
        const a = i * (nxC + 1) + j;
        const b = a + 1;
        const c = a + (nxC + 1);
        const d = c + 1;
        frontIndices.push(a, c, b, b, c, d);
      }
    }

    // Part B: Stiff curved sun visor (compact cap peak or wide-brimmed hiking sun brim; folds to compact visor under raised hood)
    const effectiveWideBrim = isWideBrimLegionnaire && !hasHoodOn;
    const visorStart = verts.length / 3;
    const nxV = effectiveWideBrim ? 36 : 26;
    const visorLen = effectiveWideBrim ? (isMale ? 0.078 : 0.072) : (isMale ? 0.068 : 0.062);
    const vThetaMax = effectiveWideBrim ? (0.72 * Math.PI) : (0.35 * Math.PI);
    const lgVisorStations = [
      [-0.08,  1.0, 0.02],
      [ 0.00,  0.4, 0.08],
      [ 0.35,  1.0, 0.36],
      [ 0.72,  1.0, 0.68],
      [ 0.97,  0.75, 0.92],
      [ 1.00,  0.00, 0.96],
      [ 0.97, -0.75, 0.92],
      [ 0.65, -1.0, 0.62],
      [ 0.25, -1.0, 0.26],
      [-0.08, -1.0, 0.02],
    ];
    for (let s = 0; s < lgVisorStations.length; s++) {
      const [radFrac, sideY, vUv] = lgVisorStations[s];
      const vExt = Math.max(0, radFrac);
      const tuckScale = radFrac < 0 ? (1 + radFrac * 0.70) : 1.0;
      for (let j = 0; j <= nxV; j++) {
        const u = j / nxV;
        const theta = -vThetaMax + u * (2 * vThetaMax);
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const edgeFade = Math.sin(u * Math.PI);
        const sideBrimTaper = effectiveWideBrim ? Math.pow(edgeFade, 0.42) : Math.pow(edgeFade, 1.25);
        const yRoot = yBand - 0.002 * cosT - 0.008 * cosT * cosT;
        const rootClear = cosT > 0.15 ? 0.0032 * smoothstep(0.15, 0.85, cosT) : 0;
        const extendR = vExt * visorLen * sideBrimTaper;
        const archDrop = vExt * edgeFade * (effectiveWideBrim ? (0.015 + 0.005 * (1 - edgeFade)) : (0.012 + 0.004 * (1 - edgeFade)));
        const halfThick = 0.0014 * edgeFade * (1 - 0.20 * vExt);
        const tuckLift = radFrac < 0 ? 0.0042 * edgeFade : (radFrac === 0 && sideY > 0 ? 0.0012 * edgeFade : 0);
        const radialScaleX = effectiveWideBrim ? ((lgRx + rootClear) * tuckScale + extendR * 0.92) : ((lgRx + rootClear) * tuckScale + extendR * 0.09);
        const x = radialScaleX * sinT;
        const z = lgCz + ((lgRz + rootClear) * tuckScale + extendR) * cosT;
        const y = yRoot - archDrop + sideY * halfThick + tuckLift;
        verts.push(x, y, z);
        deformWeights.push(0.0);
        const vTex = atlasMeta
          ? mapAtlasPanV(clamp(vBrimHi - vUv * (vBrimHi - vBrimLo), vBrimLo, vBrimHi))
          : clamp(vBrimHi - vUv * (vBrimHi - vBrimLo), vBrimLo, vBrimHi);
        const uTex = atlasMeta
          ? mapAtlasU(theta)
          : clampUVToOpaqueRow(clamp(uVisorC + (u - 0.5) * 2 * uVisorHalf, uVisorMin, uVisorMax), vTex, 0.03);
        uvs.push(uTex, vTex);
      }
    }
    for (let s = 0; s < lgVisorStations.length - 1; s++) {
      for (let j = 0; j < nxV; j++) {
        const a = visorStart + s * (nxV + 1) + j;
        const b = a + 1;
        const c = a + (nxV + 1);
        const d = c + 1;
        frontIndices.push(a, c, b, b, c, d);
      }
    }

    // Part C: Long flowing pleated Legionnaire / Hiking sun cape covering ears, nape & upper back neck
    // (suppressed under raised hood so rear cape tucks cleanly inside the hoodie collar without bleeding)
    if (!hasHoodOn) {
      const capeHalfThick = 0.0014;
      const capeLen = isWideBrimLegionnaire ? (isMale ? 0.154 : 0.144) : (isMale ? 0.148 : 0.138);
      const nyK = 14;
      const nxK = 30;
      const capeStartA = isWideBrimLegionnaire ? 0.48 * Math.PI : 0.42 * Math.PI; // begins seamlessly beneath rear brim edges
      const capeSpanA = 2 * Math.PI - 2 * capeStartA; // wrapping sides & rear neck
      const buildSunCapeSurface = (isInner) => {
        const startIdx = verts.length / 3;
        for (let i = 0; i <= nyK; i++) {
          const vk = i / nyK; // 0 = tucked neatly into crown band, 1 = flowing hem above trapezius
          const outerFade = smoothstep(0.0, 0.18, vk);
          const rBias = isInner ? -capeHalfThick : (0.0004 + (capeHalfThick - 0.0004) * outerFade);
          // Clear avatar ear helix (|x| <= 0.0873 at vk ~ 0.15..0.55) and flare loosely down behind neck
          const earClear = Math.sin(clamp(vk / 0.70, 0, 1) * Math.PI) * 0.0085 + 0.006 * vk;
          const backDrapeFlare = 0.018 * Math.pow(vk, 1.1);

          for (let j = 0; j <= nxK; j++) {
            const uj = j / nxK;
            const baseTheta = capeStartA + uj * capeSpanA;
            // Front cheek edges taper slightly backward as they drop so jaw/face stay open
            const frontCurveBack = uj < 0.16
              ? 0.08 * Math.PI * (1 - uj / 0.16) * vk
              : (uj > 0.84 ? -0.08 * Math.PI * ((uj - 0.84) / 0.16) * vk : 0);
            const theta = baseTheta + frontCurveBack;
            const sinT = Math.sin(theta);
            const cosT = Math.cos(theta);
            const absSin = Math.abs(sinT);
            const backW = Math.max(0, -cosT);

            // Full length across ears & rear neck, softly rounded up only at very front corners
            const sideBevel = 1.0 - 0.24 * Math.pow(Math.max(0, 1 - uj / 0.14), 1.4) - 0.24 * Math.pow(Math.max(0, (uj - 0.86) / 0.14), 1.4);
            const pleatRipple = Math.sin((uj - 0.5) * Math.PI * 5.0) * 0.0038 * Math.pow(vk, 1.25) * (0.4 + 0.6 * backW);
            const yRoot = yBand + 0.002 - 0.006 * backW;
            const y = yRoot - vk * capeLen * sideBevel;

            const rxLocal = lgRx * 0.99 + earClear * absSin + 0.005 * vk + rBias + pleatRipple * 0.6;
            const rzLocal = lgRz * 0.99 + earClear * 0.30 + backDrapeFlare * backW + rBias;
            const x = rxLocal * sinT;
            const z = lgCz + rzLocal * cosT - backDrapeFlare * backW * 0.45 - pleatRipple * backW;

            verts.push(x, y, z);
            deformWeights.push(0.0);

            let vTex;
            let uTex;
            if (atlasMeta) {
              if (!isInner) {
                // Exterior cape wraps 360 around sides (+X / -X) and rear (-Z) drawing directly from real side/back views
                vTex = mapAtlasPanV(clamp(0.46 - vk * 0.41, 0.04, 0.48));
                uTex = mapAtlasU(theta);
              } else {
                // Inner facing surface under brim samples shaded interior or dark front-bottom region
                vTex = mapAtlasPanV(clamp(0.42 - vk * 0.28, 0.12, 0.45));
                uTex = clamp(uCapeMin + (uCapeMax - uCapeMin) * uj, 0.40, 0.60);
              }
            } else if (!isInner && useBrightOuterCapeFromBrim) {
              vTex = clamp(vBrimHi - vk * (vBrimHi - vBrimLo), vBrimLo, vBrimHi);
              uTex = clampUVToOpaqueRow(clamp(uVisorC + (uj - 0.5) * 1.6 * uVisorHalf, uVisorMin, uVisorMax), vTex, 0.03);
            } else {
              vTex = clamp(0.42 - vk * 0.28, 0.12, 0.45);
              uTex = clampUVToOpaqueRow(clamp(uCapeMin + (uCapeMax - uCapeMin) * uj, uCapeMin, uCapeMax), vTex, 0.03);
            }
            uvs.push(uTex, vTex);
          }
        }
        for (let i = 0; i < nyK; i++) {
          for (let j = 0; j < nxK; j++) {
            const a = startIdx + i * (nxK + 1) + j;
            const b = a + 1;
            const c = a + (nxK + 1);
            const d = c + 1;
            if (isInner) frontIndices.push(a, b, c, b, d, c);
            else frontIndices.push(a, c, b, b, c, d);
          }
        }
        return startIdx;
      };
      const outerCapeIdx = buildSunCapeSurface(false);
      const innerCapeIdx = buildSunCapeSurface(true);
      const capeBotOff = nyK * (nxK + 1);
      for (let j = 0; j < nxK; j++) {
        const o0 = outerCapeIdx + capeBotOff + j;
        const o1 = o0 + 1;
        const n0 = innerCapeIdx + capeBotOff + j;
        const n1 = n0 + 1;
        frontIndices.push(o0, n0, o1, o1, n0, n1);
      }
      for (let i = 0; i < nyK; i++) {
        const rO0 = outerCapeIdx + i * (nxK + 1);
        const rO1 = rO0 + (nxK + 1);
        const rI0 = innerCapeIdx + i * (nxK + 1);
        const rI1 = rI0 + (nxK + 1);
        frontIndices.push(rO0, rO1, rI0, rI0, rO1, rI1);

        const lO0 = outerCapeIdx + i * (nxK + 1) + nxK;
        const lO1 = lO0 + (nxK + 1);
        const lI0 = innerCapeIdx + i * (nxK + 1) + nxK;
        const lI1 = lI0 + (nxK + 1);
        frontIndices.push(lO0, lI0, lO1, lO1, lI0, lI1);
      }
    }
  } else if (kind === 'beret') {
    const nyC = 12;
    const nxC = 28;
    const yBandBot = yBrim - 0.006;
    const yCrownTop = yBrim + 0.088;
    for (let i = 0; i <= nyC; i++) {
      const v = i / nyC;
      // Soft mushroom disk bulging out at v=0.45 and closing cleanly to 0 at apex (compressed snugly under raised hood)
      const bulgeGain = hasHoodOn ? 0.04 : 0.42;
      const lowerFlare = hasHoodOn ? 0.05 : 0.40;
      const rScale = v === 1
        ? 0
        : v < 0.22
          ? 0.98 + v * lowerFlare
          : (0.98 + Math.sin(clamp((v - 0.15) / 0.85, 0, 1) * Math.PI * 0.82) * bulgeGain) *
            Math.pow(Math.cos(clamp((v - 0.55) / 0.45, 0, 1) * Math.PI * 0.5), 0.72);
      const y = yBandBot + Math.sin(clamp(v, 0, 1) * Math.PI * 0.5) * (yCrownTop - yBandBot);
      const driftX = hasHoodOn ? 0 : v * 0.014;
      const driftZ = hasHoodOn ? 0 : -v * 0.012;
      for (let j = 0; j <= nxC; j++) {
        const theta = -Math.PI + (j / nxC) * 2 * Math.PI;
        const x = driftX + rxBase * rScale * Math.sin(theta);
        const z = cz + driftZ + rzBase * rScale * Math.cos(theta);
        const tiltY = (-0.012 * Math.cos(theta) + 0.008 * Math.sin(theta) * v) * (1 - v * 0.6);
        verts.push(x, y + tiltY, z);
        deformWeights.push(0.0);
        uvs.push(
          atlasMeta ? mapAtlasU(theta) : clamp(0.5 + 0.42 * Math.sin(theta) * (1 - v * 0.4), 0.04, 0.96),
          atlasMeta ? mapAtlasCrownV(clamp(0.18 + v * 0.72, 0.15, 0.92), v) : clamp(0.15 + v * 0.78, 0.04, 0.96)
        );
      }
    }
    for (let i = 0; i < nyC; i++) {
      for (let j = 0; j < nxC; j++) {
        const a = i * (nxC + 1) + j;
        const b = a + 1;
        const c = a + (nxC + 1);
        const d = c + 1;
        const thetaMid = -Math.PI + ((j + 0.5) / nxC) * 2 * Math.PI;
        if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }
  } else if (kind === 'bandana') {
    // Dedicated Tied Crown Bandana / Do-Rag:
    // 1. Snug skull-hugging full-crown wrap clearing retracted skull & forehead completely
    //    (zero bald scalp poke-through, zero oversized tire gap, strictly above eyes).
    // 2. Subtle folded forehead band ridge + radial gather folds converging at the occiput.
    // 3. Sculpted 3D rear knot, central triangular nape drape flap, and twin tapered tied tails.
    // 4. All vertices in Group 0 with UVs strictly clamped inside opaque paisley/fabric rows.
    const bdCz = isMale ? 0.021 : 0.044;
    const bdRx = isMale ? 0.0845 : 0.0820;
    const bdRz = isMale ? 0.1100 : 0.1015;
    const yBand = isMale ? 1.695 : 1.606;
    const crownH = isMale ? 0.098 : 0.088;

    const bdSpan = Math.max(0.24, maskInfo.vCrownTop - maskInfo.vCrownBot);
    const vBdBot = clamp(maskInfo.vCrownBot + 0.18 * bdSpan, 0.22, 0.48);
    const vBdTop = clamp(maskInfo.vCrownTop - 0.06 * bdSpan, 0.62, 0.90);
    const [uMinBdMid, uMaxBdMid] = sampleOpaqueUSpan(shellMask, (vBdBot + vBdTop) * 0.5, 'full');
    const [uMinBdTop, uMaxBdTop] = sampleOpaqueUSpan(shellMask, clamp(vBdTop - 0.06, 0.28, 0.88), 'full');
    const uSafeMin = Math.max(uMinBdMid, uMinBdTop) + 0.03;
    const uSafeMax = Math.min(uMaxBdMid, uMaxBdTop) - 0.03;
    const uBdCenter = uSafeMax - uSafeMin > 0.20 ? (uSafeMin + uSafeMax) * 0.5 : 0.5;
    const uBdHalf = uSafeMax - uSafeMin > 0.20 ? Math.min(0.32, (uSafeMax - uSafeMin) * 0.42) : 0.26;
    const sampleBdUV = (uNorm, vNorm) => {
      const vTex = clamp(vBdBot + clamp(vNorm, 0, 1) * (vBdTop - vBdBot), vBdBot, vBdTop);
      const uTex = clampUVToOpaqueRow(clamp(uBdCenter + clamp(uNorm, -1, 1) * uBdHalf, 0.08, 0.92), vTex, 0.055);
      return [uTex, vTex];
    };
    const uTriWrap = (th) => (Math.abs(th) <= Math.PI * 0.5
      ? th / (Math.PI * 0.5)
      : (th > 0 ? 2 - th / (Math.PI * 0.5) : -2 - th / (Math.PI * 0.5)));

    // Part 1: Full-crown dome + inward-tucked lower hem lip
    const nyC = 18;
    const nxC = 36;
    const totalRings = nyC + 2; // ring 0 = inner hem lip, rings 1..nyC+1 = outer lower rim..apex
    const domeStartIdx = verts.length / 3;
    for (let ring = 0; ring <= totalRings - 1; ring++) {
      const isInnerLip = ring === 0;
      const v = isInnerLip ? 0 : (ring - 1) / nyC;
      const sinV = Math.sin(v * Math.PI * 0.5);
      const cosV = Math.cos(v * Math.PI * 0.5);
      const domeH = Math.pow(sinV, 0.82) * crownH;
      const radScaleX = v === 1 ? 0 : (1.0 - 0.03 * v) * Math.pow(cosV, 0.78);
      const radScaleZ = v === 1 ? 0 : Math.pow(cosV, 0.74);

      for (let j = 0; j <= nxC; j++) {
        const theta = -Math.PI + (j / nxC) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const frontW = Math.max(0, cosT);
        const backW = Math.max(0, -cosT);
        const foldSwell = isInnerLip
          ? -0.0040
          : Math.sin(clamp(v / 0.28, 0, 1) * Math.PI) * 0.0026 * (0.65 + 0.35 * frontW);
        const gatherWave = v === 1
          ? 0
          : 0.0018 * Math.sin(theta * 14) * smoothstep(-0.35, -0.95, cosT) * (1 - smoothstep(0.0, 0.58, v));
        const browClear = cosT > 0.20 ? 0.0028 * smoothstep(0.20, 0.85, cosT) * (1 - smoothstep(0.0, 0.35, v)) : 0;
        const backTuck = hasHoodOn ? (1 - smoothstep(-0.35, 0.25, cosT)) : 0;
        const rx = v === 1 ? 0 : (bdRx + foldSwell + gatherWave + browClear - 0.006 * backTuck) * radScaleX;
        const rz = v === 1 ? 0 : (bdRz + foldSwell + gatherWave + browClear - 0.010 * backTuck) * radScaleZ;
        const yRimTilt = (0.003 * frontW - 0.028 * Math.pow(backW, 1.35) * (1 - 0.35 * backTuck)) * (1 - v);
        const lipDy = isInnerLip ? 0.0025 : 0;

        verts.push(rx * sinT, yBand + domeH + yRimTilt + lipDy, bdCz + rz * cosT);
        deformWeights.push(0.0);
        const [uT, vT] = sampleBdUV(uTriWrap(theta) * (1 - 0.65 * v), 0.10 + v * 0.86);
        uvs.push(uT, vT);
      }
    }
    for (let i = 0; i < totalRings - 1; i++) {
      for (let j = 0; j < nxC; j++) {
        const a = domeStartIdx + i * (nxC + 1) + j;
        const b = a + 1;
        const c = a + (nxC + 1);
        const d = c + 1;
        frontIndices.push(a, b, c, b, d, c);
      }
    }

    if (!hasHoodOn) {
      // Part 2: Sculpted 3D Rear Occiput Knot
      const knotY = yBand - 0.026;
      const knotZ = bdCz - bdRz - 0.007;
      const knotStartIdx = verts.length / 3;
      const nyK = 10;
      const nxK = 16;
      for (let i = 0; i <= nyK; i++) {
        const phi = -Math.PI * 0.5 + (i / nyK) * Math.PI;
        const cosP = Math.cos(phi);
        const sinP = Math.sin(phi);
        for (let j = 0; j <= nxK; j++) {
          const th = -Math.PI + (j / nxK) * 2 * Math.PI;
          const pinch = 1.0 - 0.14 * Math.exp(-Math.pow(Math.sin(th) / 0.25, 2)) * cosP;
          const x = 0.017 * pinch * cosP * Math.sin(th);
          const y = knotY + 0.013 * pinch * sinP;
          const z = knotZ + 0.014 * cosP * Math.cos(th);
          verts.push(x, y, z);
          deformWeights.push(0.0);
          const [uT, vT] = sampleBdUV(0.28 * Math.sin(th) * cosP, 0.35 + 0.30 * sinP);
          uvs.push(uT, vT);
        }
      }
      for (let i = 0; i < nyK; i++) {
        for (let j = 0; j < nxK; j++) {
          const a = knotStartIdx + i * (nxK + 1) + j;
          const b = a + 1;
          const c = a + (nxK + 1);
          const d = c + 1;
          frontIndices.push(a, b, c, b, d, c);
        }
      }

      // Part 3: Central Triangular Rear Drape Flap behind nape
      const flapLen = isMale ? 0.056 : 0.050;
      const flapNy = 8;
      const flapNx = 10;
      const pushFlapSheet = (zOff, flip) => {
        const startIdx = verts.length / 3;
        for (let i = 0; i <= flapNy; i++) {
          const vf = i / flapNy; // 0 = under knot, 1 = tapered lower V-tip
          const halfW = 0.048 * (1 - vf * 0.86) + 0.005 * Math.sin(vf * Math.PI);
          const zDrape = knotZ + 0.003 - 0.010 * Math.sin(vf * Math.PI * 0.65) + zOff;
          const yDrape = knotY + 0.004 - vf * flapLen;
          for (let j = 0; j <= flapNx; j++) {
            const uf = (j / flapNx - 0.5) * 2; // -1..1
            const foldZ = 0.0022 * Math.cos(uf * Math.PI * 1.5) * (1 - 0.4 * vf);
            verts.push(uf * halfW, yDrape, zDrape + foldZ);
            deformWeights.push(0.0);
            const [uT, vT] = sampleBdUV(uf * 0.52 * (1 - vf * 0.55), 0.58 - vf * 0.44);
            uvs.push(uT, vT);
          }
        }
        for (let i = 0; i < flapNy; i++) {
          for (let j = 0; j < flapNx; j++) {
            const a = startIdx + i * (flapNx + 1) + j;
            const b = a + 1;
            const c = a + (flapNx + 1);
            const d = c + 1;
            if (!flip) frontIndices.push(a, c, b, b, c, d);
            else frontIndices.push(a, b, c, b, d, c);
          }
        }
      };
      pushFlapSheet(0.0011, false);
      pushFlapSheet(-0.0011, true);

      // Part 4: Two Tapered Tied Fabric Tails curving outward and downward from rear knot
      const tailLen = isMale ? 0.088 : 0.078;
      const tailNy = 9;
      const tailNx = 8;
      for (const sideSign of [-1, 1]) {
        const tailStart = verts.length / 3;
        for (let i = 0; i <= tailNy; i++) {
          const vt = i / tailNy; // 0 = knot root, 1 = tapered tail tip
          const cxT = sideSign * (0.010 + 0.036 * Math.sin(vt * Math.PI * 0.72));
          const cyT = knotY - 0.004 - vt * tailLen;
          const czT = knotZ - 0.006 - 0.014 * Math.sin(vt * Math.PI * 0.85);
          const halfW = 0.014 * Math.sin(clamp(vt + 0.18, 0.18, 1.0) * Math.PI * 0.85) + 0.003 * (1 - vt);
          const halfTh = 0.0028 * (1 - 0.65 * vt);
          for (let j = 0; j <= tailNx; j++) {
            const th = -Math.PI + (j / tailNx) * 2 * Math.PI;
            const x = cxT + halfW * Math.cos(th);
            const y = cyT + halfTh * Math.sin(th) * 0.3;
            const z = czT + halfTh * Math.sin(th);
            verts.push(x, y, z);
            deformWeights.push(0.0);
            const [uT, vT] = sampleBdUV(sideSign * 0.25 + 0.14 * Math.cos(th), 0.70 - vt * 0.52);
            uvs.push(uT, vT);
          }
        }
        for (let i = 0; i < tailNy; i++) {
          for (let j = 0; j < tailNx; j++) {
            const a = tailStart + i * (tailNx + 1) + j;
            const b = a + 1;
            const c = a + (tailNx + 1);
            const d = c + 1;
            frontIndices.push(a, b, c, b, d, c);
          }
        }
      }
    }
  } else if (kind === 'headband') {
    // Dedicated Open-Crown Folded Forehead Headband:
    // Leaves 100% of top avatar hair visible (NO crown dome) while hugging the un-retracted
    // forehead, temples, and occiput above the eyebrows/ears with a compact rear knot & short tails.
    const hbCz = isMale ? 0.020 : 0.044;
    const hbRx = isMale ? 0.0838 : 0.0815;
    const hbRz = isMale ? 0.1095 : 0.1015;
    const yFrontCenter = isMale ? 1.708 : 1.618;
    const bandHalfH = isMale ? 0.021 : 0.019;
    const bandThick = 0.0028;

    const hbSpan = Math.max(0.20, maskInfo.vCrownTop - maskInfo.vCrownBot);
    const vHbBot = clamp(maskInfo.vCrownBot + 0.16 * hbSpan, 0.20, 0.48);
    const vHbTop = clamp(maskInfo.vCrownTop - 0.10 * hbSpan, 0.60, 0.88);
    const uHbTriWrap = (th) => (Math.abs(th) <= Math.PI * 0.5
      ? th / (Math.PI * 0.5)
      : (th > 0 ? 2 - th / (Math.PI * 0.5) : -2 - th / (Math.PI * 0.5)));
    const sampleHbUV = (uNorm, vNorm) => {
      const vTex = clamp(vHbBot + clamp(vNorm, 0, 1) * (vHbTop - vHbBot), vHbBot, vHbTop);
      const [uMinR, uMaxR] = sampleOpaqueUSpan(shellMask, vTex, 'full');
      const uC = (uMinR + uMaxR) * 0.5;
      const uHalf = Math.min(0.32, Math.max(0.12, (uMaxR - uMinR) * 0.42));
      const uTex = clampUVToOpaqueRow(clamp(uC + clamp(uNorm, -1, 1) * uHalf, 0.08, 0.92), vTex, 0.055);
      return [uTex, vTex];
    };

    // Closed cross-section profile around headband circumference:
    // stations follow outer bottom -> outer pleat -> outer top -> inner top -> inner bottom
    const stations = [
      { vH: 0.00, rOff: 0.0000, vTex: 0.08 },
      { vH: 0.25, rOff: bandThick + 0.0010, vTex: 0.28 },
      { vH: 0.50, rOff: bandThick + 0.0002, vTex: 0.50 },
      { vH: 0.75, rOff: bandThick + 0.0010, vTex: 0.72 },
      { vH: 1.00, rOff: 0.0000, vTex: 0.92 },
      { vH: 0.85, rOff: -0.0012, vTex: 0.78 },
      { vH: 0.15, rOff: -0.0012, vTex: 0.22 },
      { vH: 0.00, rOff: 0.0000, vTex: 0.08 },
    ];
    const nxH = 36;
    const stripStart = verts.length / 3;
    for (let sIdx = 0; sIdx < stations.length; sIdx++) {
      const st = stations[sIdx];
      const yOff = (st.vH - 0.5) * 2 * bandHalfH;
      for (let j = 0; j <= nxH; j++) {
        const theta = -Math.PI + (j / nxH) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const backW = Math.max(0, -cosT);
        const ySlant = -0.026 * Math.pow(backW, 1.25);
        const archOverEar = 0.003 * Math.exp(-Math.pow(cosT / 0.35, 2)) * (st.vH < 0.3 ? 1 : 0);
        const backTuck = hasHoodOn ? (1 - smoothstep(-0.45, 0.15, cosT)) : 0;
        const rx = hbRx + st.rOff - 0.006 * backTuck;
        const rz = hbRz + st.rOff - 0.006 * backTuck;
        verts.push(rx * sinT, yFrontCenter + ySlant + archOverEar + yOff, hbCz + rz * cosT);
        deformWeights.push(0.0);
        const [uT, vT] = sampleHbUV(uHbTriWrap(theta) * 0.90, st.vTex);
        uvs.push(uT, vT);
      }
    }
    for (let i = 0; i < stations.length - 1; i++) {
      for (let j = 0; j < nxH; j++) {
        const a = stripStart + i * (nxH + 1) + j;
        const b = a + 1;
        const c = a + (nxH + 1);
        const d = c + 1;
        frontIndices.push(a, b, c, b, d, c);
      }
    }

    if (!hasHoodOn) {
      // Compact 3D rear knot & short tails behind occiput hair
      const hbKnotY = yFrontCenter - 0.026;
      const hbKnotZ = hbCz - hbRz - bandThick - 0.005;
      const hbKnotStart = verts.length / 3;
      const nyK = 8;
      const nxK = 14;
      for (let i = 0; i <= nyK; i++) {
        const phi = -Math.PI * 0.5 + (i / nyK) * Math.PI;
        const cosP = Math.cos(phi);
        const sinP = Math.sin(phi);
        for (let j = 0; j <= nxK; j++) {
          const th = -Math.PI + (j / nxK) * 2 * Math.PI;
          const pinch = 1.0 - 0.12 * Math.exp(-Math.pow(Math.sin(th) / 0.25, 2)) * cosP;
          verts.push(
            0.015 * pinch * cosP * Math.sin(th),
            hbKnotY + 0.012 * pinch * sinP,
            hbKnotZ + 0.013 * cosP * Math.cos(th),
          );
          deformWeights.push(0.0);
          const [uT, vT] = sampleHbUV(0.28 * Math.sin(th) * cosP, 0.45 + 0.30 * sinP);
          uvs.push(uT, vT);
        }
      }
      for (let i = 0; i < nyK; i++) {
        for (let j = 0; j < nxK; j++) {
          const a = hbKnotStart + i * (nxK + 1) + j;
          const b = a + 1;
          const c = a + (nxK + 1);
          const d = c + 1;
          frontIndices.push(a, b, c, b, d, c);
        }
      }

      const tailLen = isMale ? 0.068 : 0.060;
      const tailNy = 7;
      const tailNx = 8;
      for (const sideSign of [-1, 1]) {
        const tailStart = verts.length / 3;
        for (let i = 0; i <= tailNy; i++) {
          const vt = i / tailNy;
          const cxT = sideSign * (0.008 + 0.028 * Math.sin(vt * Math.PI * 0.72));
          const cyT = hbKnotY - 0.003 - vt * tailLen;
          const czT = hbKnotZ - 0.004 - 0.010 * Math.sin(vt * Math.PI * 0.85);
          const halfW = 0.011 * Math.sin(clamp(vt + 0.20, 0.20, 1.0) * Math.PI * 0.85) + 0.003 * (1 - vt);
          const halfTh = 0.0024 * (1 - 0.65 * vt);
          for (let j = 0; j <= tailNx; j++) {
            const th = -Math.PI + (j / tailNx) * 2 * Math.PI;
            verts.push(cxT + halfW * Math.cos(th), cyT + halfTh * Math.sin(th) * 0.3, czT + halfTh * Math.sin(th));
            deformWeights.push(0.0);
            const [uT, vT] = sampleHbUV(sideSign * 0.22 + 0.14 * Math.cos(th), 0.70 - vt * 0.48);
            uvs.push(uT, vT);
          }
        }
        for (let i = 0; i < tailNy; i++) {
          for (let j = 0; j < tailNx; j++) {
            const a = tailStart + i * (tailNx + 1) + j;
            const b = a + 1;
            const c = a + (tailNx + 1);
            const d = c + 1;
            frontIndices.push(a, b, c, b, d, c);
          }
        }
      }
    }
  } else {
    // 1. Crown Dome (shared with type-specific height, cuff, or crease shaping)
    const nyCrown = (kind === 'baseball_cap' || kind === 'beanie') ? 16 : 11;
    const nxCrown = (kind === 'baseball_cap' || kind === 'beanie') ? 32 : 28;
    const crownH =
      kind === 'headscarf' ? (isMale ? 0.104 : 0.096) :
      isKippah ? 0.036 :
      kind === 'beanie' ? (isMale ? 0.102 : 0.095) :
      kind === 'cowboy' ? 0.112 :
      kind === 'fedora' ? 0.098 :
      kind === 'baseball_cap' ? (isMale ? 0.092 : 0.086) : 0.095;
    const yBaseStart = kind === 'headscarf' ? (yBrim - 0.012) : yBrim;

    const beanieCrownSpan = Math.max(0.24, maskInfo.vCrownTop - maskInfo.vCrownBot);
    const vBeanieLo = maskInfo.vCrownBot;
    const vBeanieHi = maskInfo.vCrownTop;
    const [uBMinMid, uBMaxMid] = sampleOpaqueUSpan(shellMask, vBeanieLo + 0.25 * beanieCrownSpan, 'full');
    const [uBMinTop, uBMaxTop] = sampleOpaqueUSpan(shellMask, vBeanieLo + 0.65 * beanieCrownSpan, 'full');
    const uBSafeMin = Math.max(uBMinMid, uBMinTop) + 0.03;
    const uBSafeMax = Math.min(uBMaxMid, uBMaxTop) - 0.03;
    const uBeanieMin = uBSafeMax - uBSafeMin > 0.22 ? uBSafeMin : 0.18;
    const uBeanieMax = uBSafeMax - uBSafeMin > 0.22 ? uBSafeMax : 0.82;
    const uBeanieC = (uBeanieMin + uBeanieMax) * 0.5;
    const uBeanieHalf = Math.min(0.32, Math.max(0.14, (uBeanieMax - uBeanieMin) * 0.45));

    for (let i = 0; i <= nyCrown; i++) {
      const v = i / nyCrown; // 0 = brim band, 1 = apex
      let domeH = Math.sin(v * Math.PI * 0.5) * crownH;
      let radialScaleX = v === 1 ? 0 : Math.cos(v * Math.PI * 0.5);
      let radialScaleZ = radialScaleX;
      if (kind === 'baseball_cap') {
        // Tailored oval skull fit wrapping occiput cleanly without pinching upper corners
        radialScaleX = v === 1 ? 0 : (1 - 0.04 * v) * Math.pow(Math.cos(v * Math.PI * 0.5), 0.80);
        radialScaleZ = v === 1 ? 0 : Math.pow(Math.cos(v * Math.PI * 0.5), 0.76);
        domeH = Math.pow(Math.sin(v * Math.PI * 0.5), 0.88) * crownH;
      } else if (kind === 'fedora' || kind === 'cowboy') {
        radialScaleX = v === 1 ? 0 : (v < 0.78 ? (1.0 - v * 0.14) : (1.0 - 0.78 * 0.14) * Math.cos(((v - 0.78) / 0.22) * Math.PI * 0.5));
        radialScaleZ = radialScaleX;
        domeH = Math.min(1, v / 0.85) * crownH;
      } else if (kind === 'beanie') {
        // C1-smooth knit dome without any hard radial kink or step tear at cuff top
        domeH = Math.pow(Math.sin(v * Math.PI * 0.5), 0.86) * crownH;
        const lowerSnug = 1.0 - 0.05 * smoothstep(0.0, 0.34, v);
        const upperDome = v <= 0.30 ? 1.0 : Math.pow(Math.cos(((v - 0.30) / 0.70) * Math.PI * 0.5), 0.76);
        radialScaleX = v === 1 ? 0 : lowerSnug * upperDome;
        radialScaleZ = radialScaleX;
      } else if (kind === 'headscarf') {
        radialScaleX = v === 1 ? 0 : (0.97 * (v < 0.4 ? 1.0 - v * 0.08 : Math.cos(((v - 0.4) / 0.6) * Math.PI * 0.5)));
        radialScaleZ = radialScaleX;
      }

      // Smooth rounded knit cuff swell (C1 continuous, zero hard step crease at v=0.28)
      const cuffThick = isBeanieCuffed ? Math.sin(clamp(v / 0.34, 0, 1) * Math.PI) * 0.0045 : 0;
      const rx = v === 1 ? 0 : (rxBase + cuffThick) * radialScaleX;
      const rz = v === 1 ? 0 : (rzBase + cuffThick) * radialScaleZ;

      for (let j = 0; j <= nxCrown; j++) {
        const theta = -Math.PI + (j / nxCrown) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        // C-infinity smooth rim contour hugging lower occiput & front brow cleanly
        const frontW = Math.max(0, cosT);
        const backW = Math.max(0, -cosT);
        const yTilt = kind === 'baseball_cap'
          ? (-0.002 * cosT - 0.008 * cosT * cosT - 0.003 * Math.max(0, -cosT)) * (1 - v)
          : kind === 'beanie'
            ? (isKippah ? -0.006 * cosT * (1 - v) : (0.002 * frontW - 0.022 * Math.pow(backW, 1.3)) * (1 - v))
            : (kind === 'headscarf' && cosT < 0 ? cosT * 0.032 * (1 - v) : -0.012 * cosT * (1 - v));
        // Pinched longitudinal crease in fedora / cowboy crowns
        let creaseDip = 0;
        if ((kind === 'fedora' || kind === 'cowboy') && v > 0.74) {
          const ridgeDip = Math.exp(-Math.pow(sinT / 0.35, 2));
          creaseDip = -0.016 * ridgeDip * smoothstep(0.74, 0.96, v);
        }
        // Gentle strap hug around lower rim (`v < 0.18`) + subtle front brow corner clearance
        const bandTuck = kind === 'baseball_cap'
          ? 1 - 0.015 * (1 - smoothstep(0.0, 0.18, v)) * (0.40 + 0.60 * Math.max(0, -cosT))
          : 1.0;
        const browCornerClear = ((kind === 'baseball_cap' || kind === 'beanie') && cosT > 0.15)
          ? 0.0032 * smoothstep(0.15, 0.85, cosT) * (1 - smoothstep(0.0, 0.35, v))
          : 0;
        const x = (rx + browCornerClear) * bandTuck * sinT;
        const z = cz + (rz + browCornerClear) * bandTuck * cosT;
        const y = yBaseStart + domeH + yTilt + creaseDip;
        verts.push(x, y, z);
        deformWeights.push(0.0);
        const backMask = (kind === 'baseball_cap' || kind === 'beanie') ? (1 - smoothstep(-0.55, -0.08, cosT)) : 0;
        const vFrontCap = clamp(vCapSeam + v * (0.90 - vCapSeam), 0.04, 0.94);
        let vTex;
        let uTex;
        if (atlasMeta) {
          const baseVRel = (kind === 'fedora' || kind === 'cowboy')
            ? clamp(0.28 + v * 0.64, 0.06, 0.94)
            : (kind === 'baseball_cap'
              ? clamp(vCapSeam + v * (0.90 - vCapSeam), 0.10, 0.92)
              : clamp(0.12 + v * 0.80, 0.06, 0.94));
          vTex = mapAtlasCrownV(baseVRel, v);
          uTex = mapAtlasU(theta);
        } else if (kind === 'baseball_cap') {
          vTex = vFrontCap * (1 - backMask) + clamp(0.84 + v * 0.08, 0.84, 0.92) * backMask;
          const apexSpread = 0.36 * (1 - 0.78 * backMask) * (1 - 0.70 * smoothstep(0.72, 1.0, v));
          uTex = clamp(0.5 + apexSpread * sinT, 0.04, 0.96);
        } else if (kind === 'beanie') {
          // Sample strictly inside contiguous crown rows [vCrownLower..vCrownUpper] and clamp per-row so
          // Peruvian earflap braids / pom-pom neck gaps never appear on the beanie crown.
          const hasExteriorFeature = maskInfo.hasTopKnob || maskInfo.hasSplitBraids;
          const vCrownUpper = hasExteriorFeature
            ? Math.max(vBeanieLo + 0.22, vBeanieHi - 0.02)
            : Math.min(0.76, vBeanieLo + 0.80 * beanieCrownSpan);
          const vCrownLower = clamp(vBeanieLo + 0.03 * beanieCrownSpan, 0.05, vCrownUpper - 0.14);
          const vFrontBeanie = clamp(vCrownLower + v * (vCrownUpper - vCrownLower), vCrownLower, vCrownUpper);
          const vBackStart = Math.max(vCrownLower + (vCrownUpper - vCrownLower) * 0.42, vCrownUpper - 0.34);
          const vBackBeanie = clamp(vBackStart + v * (vCrownUpper - vBackStart), vBackStart, vCrownUpper);
          vTex = vFrontBeanie * (1 - backMask) + vBackBeanie * backMask;
          const beanieSpread = uBeanieHalf * (1 - 0.72 * backMask) * (1 - smoothstep(0.45, 1.0, v));
          uTex = clampUVToOpaqueRow(clamp(uBeanieC + beanieSpread * sinT, uBeanieMin, uBeanieMax), vTex, 0.03);
        } else {
          vTex = (kind === 'fedora' || kind === 'cowboy')
            ? clamp(0.28 + v * 0.64, 0.04, 0.96)
            : clamp(0.10 + v * 0.84, 0.04, 0.96);
          uTex = clamp(0.5 + 0.40 * sinT, 0.04, 0.96);
        }
        uvs.push(uTex, vTex);
      }
    }

    for (let i = 0; i < nyCrown; i++) {
      for (let j = 0; j < nxCrown; j++) {
        const a = i * (nxCrown + 1) + j;
        const b = a + 1;
        const c = a + (nxCrown + 1);
        const d = c + 1;
        const thetaMid = -Math.PI + ((j + 0.5) / nxCrown) * 2 * Math.PI;
        if (kind === 'baseball_cap' || kind === 'beanie' || Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }

    // 1b. Optional 3D Fluffy Pom-Pom & Hanging Peruvian Earflap Braids for Beanies
    if (kind === 'beanie' && !isKippah) {
      const hasPomTerm = /pom[\s-]?pom|pompom|bobble|פונפון|ポンポン|방울/i.test(fullText);
      if ((hasPomTerm || maskInfo.hasTopKnob) && !hasHoodOn) {
        const nyP = 8;
        const nxP = 14;
        const rPom = 0.025;
        const pomYCenter = yBaseStart + crownH + 0.014;
        const pomZCenter = cz;
        const vPom = maskInfo.hasTopKnob
          ? clamp(vBeanieHi + 0.06, 0.80, 0.94)
          : clamp(vBeanieHi - 0.08, 0.65, 0.85);
        const [uPomMin, uPomMax] = sampleOpaqueUSpan(shellMask, vPom, 'full');
        const uPomC = (uPomMin + uPomMax) * 0.5;
        const uPomHalf = Math.min(0.10, Math.max(0.02, (uPomMax - uPomMin) * 0.35));
        const pomStart = verts.length / 3;
        for (let i = 0; i <= nyP; i++) {
          const phi = -Math.PI * 0.5 + (i / nyP) * Math.PI;
          const cosPhi = Math.cos(phi);
          const sinPhi = Math.sin(phi);
          for (let j = 0; j <= nxP; j++) {
            const th = -Math.PI + (j / nxP) * 2 * Math.PI;
            const tuft = 1 + 0.08 * Math.sin(3 * phi) * Math.cos(5 * th);
            const r = rPom * tuft;
            const x = r * cosPhi * Math.sin(th);
            const y = pomYCenter + r * sinPhi;
            const z = pomZCenter + r * cosPhi * Math.cos(th);
            verts.push(x, y, z);
            deformWeights.push(0.0);
            const uP = clamp(uPomC + uPomHalf * Math.sin(th) * cosPhi, 0.04, 0.96);
            const vP = clamp(vPom + 0.03 * sinPhi, 0.04, 0.96);
            uvs.push(uP, vP);
          }
        }
        for (let i = 0; i < nyP; i++) {
          for (let j = 0; j < nxP; j++) {
            const a = pomStart + i * (nxP + 1) + j;
            const b = a + 1;
            const c = a + (nxP + 1);
            const d = c + 1;
            frontIndices.push(a, c, b, b, c, d);
          }
        }
      }

      if (maskInfo.hasSplitBraids) {
        const nyBr = 12;
        const nxBr = 10;
        const braidDrop = 0.145;
        const addHangingBraid = (side) => {
          const startIdx = verts.length / 3;
          const reg = side < 0 ? 'left_leg' : 'right_leg';
          const vBraidTop = clamp(vBeanieLo - 0.02, 0.14, 0.72);
          for (let i = 0; i <= nyBr; i++) {
            const vb = i / nyBr; // 0 = top seamlessly tucked at beanie rim, 1 = bottom tassel tip
            const y = yBaseStart + 0.004 - vb * braidDrop;
            // Flare gently past avatar ears (|x| <= 0.0873 at y=1.66) then taper down to a compact braided cord
            const earFlare = Math.sin(clamp(vb / 0.35, 0, 1) * Math.PI * 0.5) * (1 - smoothstep(0.28, 0.72, vb));
            const cxSide = side * (rxBase * 0.97 + 0.015 * earFlare - 0.006 * smoothstep(0.45, 1.0, vb));
            const czSide = cz - 0.012 - 0.006 * vb;
            const tUpper = vb / 0.25;
            const tLower = (vb - 0.25) / 0.75;
            const cordRx = vb < 0.25 ? (0.010 - 0.0015 * tUpper) : (0.0085 - 0.0040 * tLower);
            const cordRz = vb < 0.25 ? (0.024 - 0.010 * tUpper) : (0.014 - 0.0085 * tLower);
            const vSample = clamp(vBraidTop + (0.06 - vBraidTop) * vb, 0.05, 0.85);
            const [uS0, uS1] = sampleOpaqueUSpan(shellMask, vSample, reg);
            const uSC = (uS0 + uS1) * 0.5;
            const uSH = Math.max(0.015, (uS1 - uS0) * 0.35);
            for (let j = 0; j <= nxBr; j++) {
              const th = -Math.PI + (j / nxBr) * 2 * Math.PI;
              const twist = 1 + 0.09 * Math.sin(vb * Math.PI * 10 + th * 2);
              const x = cxSide + cordRx * twist * Math.sin(th);
              const z = czSide + cordRz * twist * Math.cos(th);
              verts.push(x, y, z);
              deformWeights.push(0.0);
              uvs.push(clamp(uSC + uSH * Math.sin(th), 0.03, 0.97), vSample);
            }
          }
          for (let i = 0; i < nyBr; i++) {
            for (let j = 0; j < nxBr; j++) {
              const a = startIdx + i * (nxBr + 1) + j;
              const b = a + 1;
              const c = a + (nxBr + 1);
              const d = c + 1;
              frontIndices.push(a, c, b, b, c, d);
            }
          }
        };
        addHangingBraid(-1);
        addHangingBraid(1);
      }
    }

    // 2. Volumetric Seamless Front Visor (`baseball_cap`)
    //    Tucks 4mm inside crown sweatband so zero seam pinholes appear, wraps closed top+edge+underside
    //    thickness (~2.8mm), and fades smoothly to 0 extension & 0 drop at both temples (no side steps).
    if (kind === 'baseball_cap') {
      const innerBandStart = verts.length / 3;
      const nxBand = nxCrown;
      for (let r = 0; r <= 1; r++) {
        const scaleR = r === 0 ? 1.0 : 0.935;
        const lipLift = r === 0 ? 0.0 : 0.0055;
        for (let j = 0; j <= nxBand; j++) {
          const theta = -Math.PI + (j / nxBand) * 2 * Math.PI;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const yRimTilt = -0.002 * cosT - 0.008 * cosT * cosT - 0.003 * Math.max(0, -cosT);
          const rimTuck = 1 - 0.015 * (0.40 + 0.60 * Math.max(0, -cosT));
          const rimBrowClear = cosT > 0.15 ? 0.0032 * smoothstep(0.15, 0.85, cosT) : 0;
          verts.push((rxBase + rimBrowClear) * scaleR * rimTuck * sinT, yBaseStart + yRimTilt + lipLift, cz + (rzBase + rimBrowClear) * scaleR * rimTuck * cosT);
          deformWeights.push(0.0);
          uvs.push(clamp(0.5 + 0.12 * sinT, 0.35, 0.65), 0.86);
        }
      }
      for (let j = 0; j < nxBand; j++) {
        const a = innerBandStart + j;
        const b = a + 1;
        const c = a + (nxBand + 1);
        const d = c + 1;
        frontIndices.push(a, b, c, b, d, c);
      }

      const visorStartIdx = verts.length / 3;
      const nxV = 28;
      const visorLen = isMale ? 0.066 : 0.062;
      const thetaMax = 0.34 * Math.PI;
      // Profile stations around visor thickness loop: [radialFrac, surfaceSide (+1 top, 0 tip, -1 bot), vUv]
      const visorStations = [
        [-0.08,  1.0, 0.02], // tucked cleanly inside lower crown wall
        [ 0.00,  0.4, 0.05], // overlaps slightly under outer crown rim (zero pinhole gap)
        [ 0.35,  1.0, 0.34],
        [ 0.72,  1.0, 0.68],
        [ 0.97,  0.75, 0.93],
        [ 1.00,  0.00, 0.98],
        [ 0.97, -0.75, 0.93],
        [ 0.65, -1.0, 0.62],
        [ 0.25, -1.0, 0.26],
        [ 0.00, -1.0, 0.05],
        [-0.08, -1.0, 0.02],
      ];
      for (let i = 0; i < visorStations.length; i++) {
        const [radFrac, sideY, vUv] = visorStations[i];
        const vExt = Math.max(0, radFrac);
        const tuckScale = radFrac < 0 ? (1 + radFrac * 0.72) : 1.0;
        for (let j = 0; j <= nxV; j++) {
          const u = j / nxV;
          const theta = -thetaMax + u * (2 * thetaMax);
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const edgeFade = Math.sin(u * Math.PI); // strictly 0 at both temple corners
          const yRoot = yBrim - 0.002 * cosT - 0.008 * cosT * cosT;
          const rootTuck = 1 - 0.015 * 0.40;
          const rootBrowClear = cosT > 0.15 ? 0.0032 * smoothstep(0.15, 0.85, cosT) : 0;
          const extendR = vExt * visorLen * Math.pow(edgeFade, 1.25);
          const archDrop = vExt * edgeFade * (0.011 + 0.004 * (1 - edgeFade));
          const halfThick = 0.0014 * edgeFade * (1 - 0.20 * vExt);
          const tuckLift = radFrac < 0 ? 0.0042 * edgeFade : (radFrac === 0 && sideY > 0 ? 0.0012 * edgeFade : 0);
          const x = ((rxBase + rootBrowClear) * rootTuck * tuckScale + extendR * 0.09) * sinT;
          const z = cz + ((rzBase + rootBrowClear) * rootTuck * tuckScale + extendR) * cosT;
          const y = yRoot - archDrop + sideY * halfThick + tuckLift;
          verts.push(x, y, z);
          deformWeights.push(0.0);
          uvs.push(
            atlasMeta ? mapAtlasU(theta) : clamp(0.24 + u * 0.52, 0.04, 0.96),
            atlasMeta ? mapAtlasPanV(clamp((vCapSeam - 0.02) * (1 - vUv * 0.84), 0.04, 0.96)) : clamp((vCapSeam - 0.02) * (1 - vUv * 0.84), 0.04, 0.96)
          );
        }
      }
      const nSt = visorStations.length;
      for (let i = 0; i < nSt - 1; i++) {
        for (let j = 0; j < nxV; j++) {
          const a = visorStartIdx + i * (nxV + 1) + j;
          const b = a + 1;
          const c = a + (nxV + 1);
          const d = c + 1;
          frontIndices.push(a, c, b, b, c, d);
        }
      }
    }

    // 3. 360-Degree Brim (`fedora`, `sun_hat`, `bucket`, `cowboy`)
    if (kind === 'fedora' || kind === 'cowboy') {
      const brimStartIdx = verts.length / 3;
      const nyB = 5;
      const nxB = 28;
      const brimW = kind === 'cowboy' ? 0.084 : (isSunHat ? 0.110 : (isBucket ? 0.056 : 0.064));
      for (let i = 0; i <= nyB; i++) {
        const v = i / nyB; // 0 = crown seam, 1 = outer brim rim
        for (let j = 0; j <= nxB; j++) {
          const theta = -Math.PI + (j / nxB) * 2 * Math.PI;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          // Under a raised hood, side/rear brims fold flush with the crown while keeping a modest front peak
          const effBrimW = hasHoodOn
            ? Math.min(brimW, 0.028) * smoothstep(0.22, 0.82, cosT)
            : brimW;
          const curRx = rxBase + v * effBrimW;
          const curRz = rzBase + v * effBrimW * 0.95;
          let brimSlope = -0.008 * v;
          if (hasHoodOn) {
            brimSlope = -v * 0.012 * Math.max(0, cosT);
          } else if (kind === 'cowboy') {
            // Cowboy sides roll upward while front/back snap slightly down
            brimSlope = v * (0.026 * Math.pow(Math.abs(sinT), 1.5) - 0.010 * cosT);
          } else if (isBucket || isSunHat) {
            brimSlope = -v * (isBucket ? 0.030 : 0.018);
          } else {
            brimSlope = -v * (0.012 * cosT - 0.006 * (cosT < 0 ? -cosT : 0));
          }
          const yTilt = -0.012 * cosT;
          verts.push(curRx * sinT, yBrim + yTilt + brimSlope, cz + curRz * cosT);
          deformWeights.push(0.0);
          uvs.push(
            atlasMeta ? mapAtlasU(theta) : clamp(0.5 + 0.44 * sinT, 0.04, 0.96),
            atlasMeta ? mapAtlasPanV(clamp(0.28 - v * 0.22, 0.04, 0.96)) : clamp(0.28 - v * 0.22, 0.04, 0.96)
          );
        }
      }
      for (let i = 0; i < nyB; i++) {
        for (let j = 0; j < nxB; j++) {
          const a = brimStartIdx + i * (nxB + 1) + j;
          const b = a + 1;
          const c = a + (nxB + 1);
          const d = c + 1;
          const thetaMid = -Math.PI + ((j + 0.5) / nxB) * 2 * Math.PI;
          if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
          else backIndices.push(a, c, b, b, c, d);
        }
      }
    }
  }

  if (hasHoodOn) {
    clampHeadwearVerticesToRaisedHood(verts, { isMale, kind });
  }

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('deformWeight', new THREE.Float32BufferAttribute(deformWeights, 1));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  if (hijabBackPoleRange && geo.attributes.normal) {
    const nAttr = geo.attributes.normal;
    for (let idx = hijabBackPoleRange[0]; idx <= hijabBackPoleRange[1]; idx++) {
      nAttr.setXYZ(idx, 0, 0, -1);
    }
    nAttr.needsUpdate = true;
  }
  if (hijabWeldPairs && geo.attributes.normal) {
    const nAttr = geo.attributes.normal;
    for (let k = 0; k < hijabWeldPairs.length; k++) {
      const [ia, ib] = hijabWeldPairs[k];
      const nxW = nAttr.getX(ia) + nAttr.getX(ib);
      const nyW = nAttr.getY(ia) + nAttr.getY(ib);
      const nzW = nAttr.getZ(ia) + nAttr.getZ(ib);
      const len = Math.hypot(nxW, nyW, nzW) || 1;
      nAttr.setXYZ(ia, nxW / len, nyW / len, nzW / len);
      nAttr.setXYZ(ib, nxW / len, nyW / len, nzW / len);
    }
    nAttr.needsUpdate = true;
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    ...(geo.userData || {}),
    hatKind: kind,
    yBrim,
    yTop: geo.boundingBox?.max?.y || yBrim + 0.1,
    ...(hijabHemVertStart != null ? { hijabHemVertStart } : {}),
  };
  return geo;
}

// ─── 3. Parametric 3D Jumpsuit / Romper / Overalls Builder ───

/**
 * Builds a complete, watertight 3D Jumpsuit, Romper, or Overalls geometry combining
 * a contoured bodice (or overall bib + shoulder straps), smooth pelvis-to-figure-8
 * transition, bifurcated leg tubes, crotch saddle bridge, and optional sleeves.
 */
export function createRealisticJumpsuitGeometry({
  isMale = false,
  subtype = 'jumpsuit',
  hasSleeves = false,
  sleeveFactor = 0.0,
  sleeveCutStyle = 'standard',
  necklineStyle = null,
  layerOffset = 0.010,
  riseOffset = 0,
  cuffedHem = false,
  pleated = false,
  closureStyle = null,
  hasFrontOpening = null,
  silhouetteShape = null,
  sideSlits = null,
  graphicPlacement = null,
  garmentText = '',
  garment = null,
  shellMask = null,
  aspect = 0.55,
  fitProfile = null,
  topUvLayout = null,
  fabricTileInfo = null,
  getTorsoSlice = defaultGetTorsoSlice,
  getLegSlice = defaultGetLegSlice,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const frontIndices = [];
  const backIndices = [];
  const tileIndices = [];

  const normSubtype = String(subtype || 'jumpsuit').toLowerCase().trim();
  const isRomper = normSubtype === 'romper';
  const isOveralls = normSubtype === 'overalls';
  const ga = garment?.garment_anatomy || garment?.rawItem?.garment_anatomy || null;
  const lowerText = `${garmentText} ${garment?.title || ''} ${garment?.name || ''} ${garment?.cut || ''} ${garment?.fit || ''}`.toLowerCase();

  const resolvedShape =
    resolveAnatomySilhouetteShape(garment, silhouetteShape, { isBottom: true }) ||
    (fitProfile?.fit === 'slim' ? 'slim' : (fitProfile?.fit === 'flared' ? 'flared' : (fitProfile?.fit === 'loose' || fitProfile?.fit === 'oversized' ? 'wide' : 'straight')));
  const isWideLeg = resolvedShape === 'wide';
  const isFlaredLeg = resolvedShape === 'flared';
  const isSlimLeg = resolvedShape === 'slim';

  const textNeck = detectNecklineStyleFromText(lowerText);
  let resolvedNeck = necklineStyle || ga?.neckline || textNeck || 'crew_neck';
  if (resolvedNeck === 'crew') resolvedNeck = 'crew_neck';
  if (isOveralls) resolvedNeck = 'square';
  const isStrapless = resolvedNeck === 'strapless' || resolvedNeck === 'sweetheart';

  const effRiseOffset = Number.isFinite(riseOffset) ? clamp(riseOffset, -0.06, 0.06) : 0;
  const yCrotch = isMale ? 0.86 : 0.82;
  const yWaist = (isMale ? 1.08 : 1.05) + effRiseOffset;
  const yShoulder = isMale ? 1.472 : 1.412;
  const yTop = isOveralls
    ? (isMale ? 1.32 : 1.28)
    : isStrapless
      ? (isMale ? 1.33 : 1.29)
      : (resolvedNeck === 'high_neck' ? (isMale ? 1.54 : 1.48) : (isMale ? 1.51 : 1.45));
  const yHem = isRomper ? (isMale ? 0.58 : 0.54) : (isMale ? 0.11 : 0.10);

  const anatomySleeve = resolveSleeveFactorFromAnatomy(garment);
  const effSleeveCutStyle = resolveNormalizedSleeveCutStyle(sleeveCutStyle, garment);
  const effSleeveFactor = (!isOveralls && !isStrapless && resolvedNeck !== 'halter')
    ? (anatomySleeve != null ? anatomySleeve : (hasSleeves ? (sleeveFactor || 0.50) : 0))
    : 0;
  const effHasSleeves = effSleeveFactor > 0.05;

  const effClosureStyle = closureStyle || ga?.closure_style || null;
  const effHasFrontOpening = resolveHasFrontOpening({
    garment,
    closureStyle: effClosureStyle,
    hasFrontOpeningArg: hasFrontOpening,
  });
  const effSideSlits = resolveAnatomySideSlits(garment, sideSlits);
  const effCuffedHem = Boolean(cuffedHem);
  const effPleated = Boolean(pleated || /\b(?:pleat(?:ed|s)?|accordion)\b|קפלים|פליסה/i.test(lowerText));
  const effLayerOff = clamp(Number.isFinite(layerOffset) ? layerOffset : 0.010, 0.004, 0.030);

  const legTopSlice = getLegSlice(yCrotch, isMale);
  const hipSeamOff = isSlimLeg ? 0.0095 : Math.max(0.0095, Math.min(effLayerOff, 0.013));
  const legTopCx = legTopSlice.cx;
  const legTopCz = legTopSlice.cz;
  const legTopRxOut = Math.max(0.024, legTopSlice.r + hipSeamOff);
  const legTopRzF = Math.max(0.026, (legTopSlice.rzFront || legTopSlice.r) + hipSeamOff);
  const legTopRzB = Math.max(0.026, (legTopSlice.rzBack || legTopSlice.r) + hipSeamOff);
  const legOuterEdge = legTopCx + legTopRxOut;
  const easeBonus = isWideLeg ? 0.010 : (isSlimLeg ? 0.0 : 0.004);

  // 1. Continuous Upper Bodice + Pelvis Shell (yTop -> yCrotch)
  const nyUpper = 30;
  const nxUpper = 44;
  for (let i = 0; i <= nyUpper; i++) {
    const vNorm = i / nyUpper; // 0 = top, 1 = yCrotch
    const yBase = yTop - vNorm * (yTop - yCrotch);
    const slice = getTorsoSlice(Math.max(0.65, yBase), isMale);
    const sPelvisBlend = smoothstep(0.76, 1.0, vNorm);
    const rxOval = slice.rx + effLayerOff + easeBonus * (1 - sPelvisBlend);
    const czOval = slice.cz;
    const rzFOval = (slice.rzFront || slice.rz) + effLayerOff + easeBonus * 0.65 * (1 - sPelvisBlend);
    const rzBOval = (slice.rzBack || slice.rz) + effLayerOff + easeBonus * 0.65 * (1 - sPelvisBlend);
    const rx = rxOval * (1 - sPelvisBlend) + legOuterEdge * sPelvisBlend;
    const vTex = 0.96 - vNorm * 0.48;

    for (let j = 0; j <= nxUpper; j++) {
      const uFrac = j / nxUpper;
      const theta = -Math.PI + uFrac * 2 * Math.PI;
      const sinT = (j === 0 || j === nxUpper) ? 0 : Math.sin(theta);
      const cosT = Math.cos(theta);
      const absSin = Math.abs(sinT);
      const isFront = cosT >= 0;

      let y = yBase;
      if (isOveralls && yBase > yWaist) {
        // Taper upper bib sides/back smoothly down to waistband while keeping chest bib raised
        const aboveWaistT = clamp((yBase - yWaist) / Math.max(0.05, yTop - yWaist), 0, 1);
        const bibKeep = isFront ? (1 - smoothstep(0.46, 0.72, absSin)) : 0.18 * (1 - smoothstep(0.55, 0.85, absSin));
        y = yWaist + (yBase - yWaist) * (0.0 + bibKeep * (1.0 - 0.0 * aboveWaistT));
      } else if (vNorm < 0.22 && !isStrapless) {
        const collarFade = 1 - smoothstep(0.0, 0.22, vNorm);
        if (resolvedNeck === 'v_neck' && isFront && absSin < 0.52) {
          y -= (1 - absSin / 0.52) * 0.125 * collarFade * cosT;
        } else if (resolvedNeck === 'scoop' && isFront && absSin < 0.55) {
          const t = absSin / 0.55;
          y -= (1 - t * t) * 0.088 * collarFade * cosT;
        } else if (resolvedNeck === 'square' && isFront && absSin < 0.46) {
          y -= (1 - smoothstep(0.34, 0.46, absSin)) * 0.080 * collarFade * cosT;
        }
      }

      const xOval = rx * sinT;
      const bustBulge = !isMale && y >= 1.15 && y <= 1.32 && isFront ? 0.018 * Math.pow(cosT, 1.4) : 0;
      const placketBump = effHasFrontOpening && isFront && (effClosureStyle === 'button_up' || effClosureStyle === 'zip_up') && absSin < 0.07
        ? 0.0024 * (1 - absSin / 0.07)
        : 0;
      const zOval = isFront
        ? czOval + (rzFOval + bustBulge + placketBump) * Math.pow(Math.max(0, cosT), 0.62)
        : czOval - rzBOval * Math.pow(Math.max(0, -cosT), 0.60);

      // Smooth figure-8 morph matching bifurcated leg tubes at yCrotch
      const xFig8 = legOuterEdge * sinT;
      const side = xFig8 >= 0 ? 1 : -1;
      const dx = xFig8 - side * legTopCx;
      let fig8Cos;
      if (Math.abs(xFig8) >= legTopCx) {
        const sLeg = clamp(dx / Math.max(0.01, legTopRxOut), -1, 1);
        fig8Cos = Math.sqrt(Math.max(0, 1 - sLeg * sLeg));
      } else {
        const uMid = 1 - Math.abs(xFig8) / Math.max(0.01, legTopCx);
        fig8Cos = 1.0 - 0.04 * uMid * uMid;
      }
      const zFig8 = isFront ? legTopCz + legTopRzF * fig8Cos : legTopCz - legTopRzB * fig8Cos;
      const z = zOval * (1 - sPelvisBlend) + zFig8 * sPelvisBlend;

      verts.push(xOval, y, z);
      const uT = 0.5 + sinT * 0.42;
      uvs.push(clamp(uT, 0.02, 0.98), clamp(vTex, 0.02, 0.98));
    }
  }

  for (let i = 0; i < nyUpper; i++) {
    for (let j = 0; j < nxUpper; j++) {
      const a = i * (nxUpper + 1) + j;
      const b = a + 1;
      const c = a + (nxUpper + 1);
      const d = c + 1;
      const thetaMid = -Math.PI + ((j + 0.5) / nxUpper) * 2 * Math.PI;
      if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
      else backIndices.push(a, c, b, b, c, d);
    }
  }

  // Optional overall shoulder straps connecting front bib corners over shoulders to back waist
  if (isOveralls) {
    const strapHalfW = 0.018;
    const strapThick = 0.004;
    const nSeg = 16;
    for (const side of [-1, 1]) {
      const strapStart = verts.length / 3;
      const sx = side * (isMale ? 0.098 : 0.088);
      for (let i = 0; i <= nSeg; i++) {
        const t = i / nSeg; // 0 = front bib top, 0.5 = shoulder peak, 1 = back waist
        let sy;
        let sz;
        if (t <= 0.5) {
          const f = t / 0.5;
          sy = yTop * (1 - f) + (yShoulder + 0.014) * f;
          const sl = getTorsoSlice(Math.min(yShoulder, sy), isMale);
          sz = sl.cz + (sl.rzFront || sl.rz) + effLayerOff + strapThick - f * ((sl.rzFront || sl.rz) * 0.72);
        } else {
          const f = (t - 0.5) / 0.5;
          sy = (yShoulder + 0.014) * (1 - f) + yWaist * f;
          const sl = getTorsoSlice(Math.min(yShoulder, sy), isMale);
          sz = sl.cz - (sl.rzBack || sl.rz) - effLayerOff - strapThick + (1 - f) * ((sl.rzBack || sl.rz) * 0.68);
        }
        verts.push(sx - strapHalfW, sy, sz, sx + strapHalfW, sy, sz);
        uvs.push(0.45, 0.90 - t * 0.25, 0.55, 0.90 - t * 0.25);
      }
      for (let i = 0; i < nSeg; i++) {
        const a = strapStart + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        if (i < nSeg / 2) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, b, c, b, d, c);
      }
    }
  }

  // 2. Bifurcated Leg Tubes (with overlap tuck + optional cuffed hem & front pleats)
  const nyOverlap = 3;
  const nyLegBelow = isRomper ? 14 : 22;
  const nyLeg = nyOverlap + nyLegBelow;
  const nxLeg = 28;
  const yLegStart = yCrotch + 0.045;
  const legTopRadius = legTopSlice.r + Math.max(0.006, Math.min(effLayerOff, 0.010));

  for (const side of [-1, 1]) {
    const startIdx = verts.length / 3;
    for (let i = 0; i <= nyLeg; i++) {
      const y = i <= nyOverlap
        ? yLegStart - (i / nyOverlap) * (yLegStart - yCrotch)
        : yCrotch - ((i - nyOverlap) / nyLegBelow) * (yCrotch - yHem);
      const vLeg = clamp((yCrotch - y) / Math.max(0.06, yCrotch - yHem), 0, 1);
      const tOver = clamp((y - yCrotch) / Math.max(1e-4, yLegStart - yCrotch), 0, 1);
      const slice = getLegSlice(Math.min(yCrotch, y), isMale);
      const cx = side * slice.cx * (1 - 0.12 * tOver * tOver);
      const cz = slice.cz;
      const minR = slice.r + hipSeamOff;
      const seamRamp = 1 - smoothstep(yCrotch - 0.14, yCrotch, y);
      let outerAdd = 0;
      if (isWideLeg) {
        const lowerWideRamp = 0.45 + 0.55 * (1 - smoothstep(0.32, 0.68, y));
        const straightFloor = Math.max(minR + 0.006, legTopRadius * 0.94);
        outerAdd = Math.max(0.006, straightFloor - minR) * lowerWideRamp * seamRamp;
      } else if (isFlaredLeg && y < 0.50) {
        outerAdd = Math.max(0, (0.50 - y) * 0.24);
      } else if (!isSlimLeg) {
        const straightTargetR = Math.max(minR + 0.006, legTopRadius * 0.80);
        outerAdd = Math.max(0.004, (straightTargetR - minR) * (1 - smoothstep(0.50, 0.78, y))) * seamRamp;
      }
      const cuffHeight = isRomper ? 0.032 : 0.048;
      const cuffBand = effCuffedHem && y <= yHem + cuffHeight
        ? 0.009 * (1 - smoothstep(yHem + cuffHeight - 0.008, yHem + cuffHeight, y))
        : 0;
      const overInset = -0.018 * Math.pow(tOver, 2.2);
      const innerFactor = isWideLeg ? 0.55 : (!isSlimLeg ? 0.68 : 0.30);
      const depthFactor = isSlimLeg ? 0.72 : 0.85;
      const rxOuter = Math.max(0.024, minR + outerAdd + overInset + cuffBand);
      const rxInner = Math.max(0.022, Math.min(slice.cx - 0.0005, minR + outerAdd * innerFactor + overInset + cuffBand));
      const rzFront = Math.max(0.026, (slice.rzFront || slice.r) + hipSeamOff + outerAdd * depthFactor + overInset + cuffBand);
      const rzBack = Math.max(0.026, (slice.rzBack || slice.r) + hipSeamOff + outerAdd * depthFactor + overInset + cuffBand);
      const vTex = 0.48 - vLeg * 0.44;

      for (let j = 0; j <= nxLeg; j++) {
        const theta = -Math.PI + (j / nxLeg) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const rxEff = side * sinT < 0 ? rxInner : rxOuter;
        const thighPleat = effPleated && cosT > 0.35 && y > yHem + 0.05
          ? Math.exp(-Math.pow((Math.abs(sinT) - 0.34) / 0.14, 2)) * 0.0065 * smoothstep(yHem + 0.05, yCrotch - 0.08, y)
          : 0;
        const x = cx + rxEff * sinT;
        const z = cosT >= 0
          ? cz + (rzFront + thighPleat) * Math.pow(cosT, 0.90)
          : cz - rzBack * Math.pow(Math.abs(cosT), 0.90);
        verts.push(x, y, z);
        uvs.push(clamp(0.5 + sinT * 0.36, 0.02, 0.98), clamp(vTex, 0.02, 0.98));
      }
    }
    for (let i = 0; i < nyLeg; i++) {
      for (let j = 0; j < nxLeg; j++) {
        const a = startIdx + i * (nxLeg + 1) + j;
        const b = a + 1;
        const c = a + (nxLeg + 1);
        const d = c + 1;
        const thetaMid = -Math.PI + ((j + 0.5) / nxLeg) * 2 * Math.PI;
        if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  // 3. Crotch Saddle Bridge
  {
    const nxCr = 8;
    const nzCr = 10;
    const crStart = verts.length / 3;
    const xSpan = Math.min(0.088, legTopCx * 0.94);
    const zFrontCr = legTopCz + legTopRzF * 1.02;
    const zBackCr = legTopCz - legTopRzB * 1.04;
    for (let iz = 0; iz <= nzCr; iz++) {
      const tz = iz / nzCr;
      const z = zFrontCr * (1 - tz) + zBackCr * tz;
      const saddleArch = Math.pow(Math.sin(tz * Math.PI), 0.72);
      for (let ix = 0; ix <= nxCr; ix++) {
        const tx = ix / nxCr;
        const x = (-0.5 + tx) * 2 * xSpan;
        const y = (yCrotch + 0.012) - saddleArch * 0.054 + Math.abs(x) * 0.05;
        verts.push(x, y, z);
        uvs.push(clamp(0.47 + tx * 0.06, 0.02, 0.98), 0.48);
      }
    }
    for (let iz = 0; iz < nzCr; iz++) {
      for (let ix = 0; ix < nxCr; ix++) {
        const a = crStart + iz * (nxCr + 1) + ix;
        const b = a + 1;
        const c = a + (nxCr + 1);
        const d = c + 1;
        if (iz < nzCr / 2) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  // 4. Optional Sleeves
  const torsoVertCount = verts.length / 3;
  let sleeveEndVertCount = torsoVertCount;
  let hasMappedSleeveUvs = false;
  let seamWeldPairs = null;
  if (effHasSleeves) {
    const shoulderRef = getTorsoSlice(yShoulder, isMale).rx + effLayerOff;
    const sleeveRes = appendArmSleevesToGeometry({
      verts,
      uvs,
      deformWeights: null,
      frontIndices,
      backIndices,
      tileIndices: fabricTileInfo?.enabled ? tileIndices : null,
      fabricTileConfig: null,
      topUvLayout,
      isMale,
      effSleeveFactor,
      sleeveEase: effLayerOff * 0.45 + 0.005,
      sleeveCuffScale: 1.0,
      resolvedNeck,
      yTop,
      yShoulder,
      shoulderAcromionRx: shoulderRef,
      effLayerOffset: effLayerOff,
      torsoCzAtArmscye: getTorsoSlice(yShoulder - 0.04, isMale).cz,
      shellMask,
      sleeveCutStyle: effSleeveCutStyle,
    });
    hasMappedSleeveUvs = Boolean(sleeveRes?.hasMappedSleeveUvs);
    seamWeldPairs = sleeveRes?.sleeveSeamPairs?.length ? new Int32Array(sleeveRes.sleeveSeamPairs) : null;
    sleeveEndVertCount = verts.length / 3;
  }

  const allIndices = tileIndices.length > 0
    ? [...frontIndices, ...backIndices, ...tileIndices]
    : [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  if (tileIndices.length > 0) {
    geo.addGroup(frontIndices.length + backIndices.length, tileIndices.length, 2);
  }
  geo.computeVertexNormals();
  const armscyeMeta = effHasSleeves
    ? {
        torsoVertCount,
        sleeveEndVertCount,
        isMale,
        shoulderAcromionRx: getTorsoSlice(yShoulder, isMale).rx + effLayerOff,
        yShoulder,
        endVertCount: sleeveEndVertCount,
      }
    : null;
  if (effHasSleeves) {
    geo.userData = { ...(geo.userData || {}), seamWeldPairs };
    blendSleeveArmscyeNormals(geo, torsoVertCount, armscyeMeta);
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    ...(geo.userData || {}),
    archetype: 'jumpsuit',
    subtype: isRomper ? 'romper' : (isOveralls ? 'overalls' : 'jumpsuit'),
    silhouetteShape: resolvedShape,
    neckline: resolvedNeck,
    yTop,
    yBottom: yHem,
    isSkirt: false,
    riseOffset: effRiseOffset,
    cuffedHem: effCuffedHem,
    pleated: effPleated,
    sideSlits: effSideSlits,
    hasFrontOpening: effHasFrontOpening,
    closureStyle: effClosureStyle,
    hasSleeves: effHasSleeves,
    sleeveCutStyle: effSleeveCutStyle,
    graphicPlacement: graphicPlacement || null,
    hasMappedSleeveUvs,
    armscyeMeta,
    seamWeldPairs,
  };
  return geo;
}

// ─── 4. Parametric 3D Cape / Poncho / Shawl Builder ───

/**
 * Builds a volumetric, double-walled watertight 3D Cape, Poncho, or Shawl draping cleanly
 * over the shoulders and upper arms with real thickness and optional front opening / arm slits.
 */
export function createRealisticCapeGeometry({
  isMale = false,
  subtype = 'cape',
  yTop: yTopArg = null,
  yBottom: yBottomArg = null,
  layerOffset = 0.020,
  silhouetteShape = null,
  sideSlits = null,
  closureStyle = null,
  hasFrontOpening = null,
  isHooded: _isHooded = false,
  garmentText = '',
  garment = null,
  shellMask: _shellMask = null,
  aspect: _aspect = 0.85,
  getTorsoSlice = defaultGetTorsoSlice,
  getLegSlice = defaultGetLegSlice,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const frontIndices = [];
  const backIndices = [];

  const normSubtype = String(subtype || 'cape').toLowerCase().trim();
  const isPoncho = normSubtype === 'poncho';
  const isShawl = normSubtype === 'shawl';
  const ga = garment?.garment_anatomy || garment?.rawItem?.garment_anatomy || null;

  const effClosureStyle = closureStyle || ga?.closure_style || (isPoncho ? 'pullover' : 'open_front');
  const effHasFrontOpening = typeof hasFrontOpening === 'boolean'
    ? hasFrontOpening
    : (isPoncho ? effClosureStyle === 'open_front' : (effClosureStyle !== 'pullover'));
  const effSideSlits = resolveAnatomySideSlits(garment, sideSlits);
  const resolvedShape = resolveAnatomySilhouetteShape(garment, silhouetteShape, { isBottom: false }) || (isPoncho ? 'aline' : 'draped');

  const yTop = Number.isFinite(yTopArg)
    ? yTopArg
    : (isShawl ? (isMale ? 1.47 : 1.40) : (isMale ? 1.51 : 1.445));
  const yBottom = Number.isFinite(yBottomArg)
    ? yBottomArg
    : (isShawl
        ? (isMale ? 1.08 : 1.04)
        : isPoncho
          ? (isMale ? 0.80 : 0.78)
          : (isMale ? 0.56 : 0.54));
  const effOff = clamp(Number.isFinite(layerOffset) ? layerOffset : 0.020, 0.008, 0.045);
  const clothThick = isShawl ? 0.004 : 0.006;

  const ny = isShawl ? 18 : 26;
  const nx = 44;
  const yHip = isMale ? 0.90 : 0.88;
  const ySlitTop = !isShawl
    ? resolveSideSlitTopY({ sideSlits: effSideSlits, yBottom, yHip: isMale ? 1.15 : 1.10, isMale })
    : null;

  // Build outer shell (wall = 0) and inner lining shell (wall = 1) for true volumetric thickness
  const shellVertCount = (ny + 1) * (nx + 1);
  for (let wall = 0; wall <= 1; wall++) {
    const isInner = wall === 1;
    const thicknessShift = isInner ? -clothThick : 0;
    for (let i = 0; i <= ny; i++) {
      const vNorm = i / ny; // 0 = neck/shoulder, 1 = hem
      const yBase = yTop - vNorm * (yTop - yBottom);
      const torso = getTorsoSlice(Math.max(0.65, yBase), isMale);
      const lowerEnv = sampleMinLowerEnvelope(Math.max(0.25, yBase), isMale, effOff, getTorsoSlice, getLegSlice);

      const shoulderClearRx = (isMale ? 0.255 : 0.228) + effOff;
      let targetRx;
      if (isShawl) {
        targetRx = Math.max(torso.rx + effOff, shoulderClearRx * (0.86 + 0.14 * Math.sin(vNorm * Math.PI * 0.7)));
      } else if (isPoncho) {
        const neckRx = (isMale ? 0.095 : 0.082) + effOff;
        const flare = resolvedShape === 'straight' ? 0.30 : 0.42;
        targetRx = Math.max(lowerEnv.rx, neckRx + (shoulderClearRx * (1.0 + flare * vNorm) - neckRx) * smoothstep(0.0, 0.30, vNorm));
      } else {
        const neckRx = (isMale ? 0.088 : 0.076) + effOff;
        const flare = resolvedShape === 'straight' ? 0.16 : 0.32;
        targetRx = Math.max(lowerEnv.rx, neckRx + (shoulderClearRx * (1.0 + flare * vNorm) - neckRx) * smoothstep(0.0, 0.28, vNorm));
      }
      targetRx = Math.max(0.05, targetRx + thicknessShift);
      const targetRzF = Math.max(0.05, (isShawl ? (torso.rzFront || torso.rz) + effOff + 0.024 : lowerEnv.rzFront + 0.025 + 0.075 * vNorm) + thicknessShift);
      const targetRzB = Math.max(0.05, (isShawl ? (torso.rzBack || torso.rz) + effOff + 0.024 : lowerEnv.rzBack + 0.032 + 0.095 * vNorm) + thicknessShift);
      const cz = isShawl ? torso.cz : lowerEnv.cz;
      const frontGap = effHasFrontOpening ? ((isShawl ? 0.28 : 0.18) + (isShawl ? 0.08 : 0.20) * vNorm) : 0;

      for (let j = 0; j <= nx; j++) {
        const uFrac = j / nx;
        const theta = effHasFrontOpening
          ? (frontGap + uFrac * (2 * Math.PI - 2 * frontGap))
          : (-Math.PI + uFrac * 2 * Math.PI);
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const drapeWave = Math.sin(theta * (isShawl ? 8 : 6)) * (isShawl ? 0.009 : 0.014) * smoothstep(0.14, 1.0, vNorm);
        let y = yBase;
        if (isPoncho && vNorm > 0.35) {
          // Authentic poncho diamond V-dip hem: longer at front/back center, lifted at lateral flanks
          const dipW = smoothstep(0.35, 1.0, vNorm);
          y += (1 - Math.abs(cosT)) * 0.14 * dipW;
        } else if (isShawl && Math.abs(cosT) > 0.2) {
          y -= 0.045 * smoothstep(0.2, 1.0, Math.abs(cosT)) * vNorm;
        }
        const x = (targetRx + drapeWave * 0.5) * sinT;
        const z = cosT >= 0
          ? cz + (targetRzF + drapeWave) * Math.pow(Math.max(0, cosT), 0.72)
          : cz - (targetRzB + drapeWave) * Math.pow(Math.max(0, -cosT), 0.72);
        verts.push(x, y, z);
        uvs.push(clamp(uFrac, 0.02, 0.98), clamp(0.96 - vNorm * 0.92, 0.02, 0.98));
      }
    }
  }

  for (let i = 0; i < ny; i++) {
    for (let j = 0; j < nx; j++) {
      const aO = i * (nx + 1) + j;
      const bO = aO + 1;
      const cO = aO + (nx + 1);
      const dO = cO + 1;
      const uFracMid = (j + 0.5) / nx;
      const frontGapMid = effHasFrontOpening ? (isShawl ? 0.32 : 0.28) : 0;
      const thetaMid = effHasFrontOpening
        ? (frontGapMid + uFracMid * (2 * Math.PI - 2 * frontGapMid))
        : (-Math.PI + uFracMid * 2 * Math.PI);
      const cosMid = Math.cos(thetaMid);
      if (Number.isFinite(ySlitTop)) {
        const yQuadMid = 0.25 * (verts[aO * 3 + 1] + verts[bO * 3 + 1] + verts[cO * 3 + 1] + verts[dO * 3 + 1]);
        if (Math.abs(cosMid) < SIDE_SLIT_COS_CUT && yQuadMid < ySlitTop) continue;
      }
      const aI = shellVertCount + aO;
      const bI = shellVertCount + bO;
      const cI = shellVertCount + cO;
      const dI = shellVertCount + dO;
      const target = cosMid >= 0 ? frontIndices : backIndices;
      // Outer shell
      target.push(aO, cO, bO, bO, cO, dO);
      // Inner shell (reversed winding)
      target.push(aI, bI, cI, bI, dI, cI);
    }
  }

  // Stitch bottom hem edge between outer & inner shells so edge is closed & watertight
  for (let j = 0; j < nx; j++) {
    const aO = ny * (nx + 1) + j;
    const bO = aO + 1;
    const aI = shellVertCount + aO;
    const bI = shellVertCount + bO;
    frontIndices.push(aO, aI, bO, bO, aI, bI);
  }
  // Stitch open front edges when hasFrontOpening is true
  if (effHasFrontOpening) {
    for (let i = 0; i < ny; i++) {
      const lO = i * (nx + 1);
      const lNextO = lO + (nx + 1);
      const lI = shellVertCount + lO;
      const lNextI = shellVertCount + lNextO;
      frontIndices.push(lO, lI, lNextO, lNextO, lI, lNextI);
      const rO = i * (nx + 1) + nx;
      const rNextO = rO + (nx + 1);
      const rI = shellVertCount + rO;
      const rNextI = shellVertCount + rNextO;
      frontIndices.push(rO, rNextO, rI, rNextO, rNextI, rI);
    }
  }

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    ...(geo.userData || {}),
    archetype: 'cape',
    subtype: isPoncho ? 'poncho' : (isShawl ? 'shawl' : 'cape'),
    silhouetteShape: resolvedShape,
    yTop,
    yBottom,
    hasFrontOpening: effHasFrontOpening,
    isOpenFront: effHasFrontOpening,
    closureStyle: effClosureStyle,
    sideSlits: effSideSlits,
    ySlitTop,
  };
  return geo;
}

// ─── 5. Parametric 3D Swimwear / Bikini / Bodysuit Builder ───

/**
 * Builds a snug, anatomically contoured 3D Swimsuit, Bikini (two-piece with open midriff),
 * or Bodysuit geometry with high-cut leg arches and watertight crotch gusset bridge.
 */
export function createRealisticSwimwearGeometry({
  isMale = false,
  subtype = 'swimsuit',
  necklineStyle = null,
  hasSleeves = false,
  sleeveFactor = 0.0,
  sleeveCutStyle = 'standard',
  layerOffset = 0.005,
  riseOffset = 0,
  silhouetteShape = null,
  closureStyle = null,
  garmentText = '',
  garment = null,
  shellMask = null,
  aspect = 0.60,
  topUvLayout = null,
  getTorsoSlice = defaultGetTorsoSlice,
  getLegSlice = defaultGetLegSlice,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const frontIndices = [];
  const backIndices = [];

  const normSubtype = String(subtype || 'swimsuit').toLowerCase().trim();
  const isBikini = normSubtype === 'bikini';
  const isBodysuit = normSubtype === 'bodysuit';
  const ga = garment?.garment_anatomy || garment?.rawItem?.garment_anatomy || null;
  const lowerText = `${garmentText} ${garment?.title || ''} ${garment?.name || ''} ${garment?.neckline || ''}`.toLowerCase();

  const textNeck = detectNecklineStyleFromText(lowerText);
  let resolvedNeck = necklineStyle || ga?.neckline || textNeck || (isBikini ? 'strapless' : 'scoop');
  if (resolvedNeck === 'crew') resolvedNeck = 'crew_neck';
  const isStrapless = resolvedNeck === 'strapless' || resolvedNeck === 'sweetheart' || isBikini;

  const effOff = clamp(Number.isFinite(layerOffset) ? layerOffset : 0.005, 0.0025, 0.020);
  const effRiseOffset = Number.isFinite(riseOffset) ? clamp(riseOffset, -0.05, 0.05) : 0;
  const yCrotch = isMale ? 0.85 : 0.81;
  const yShoulder = isMale ? 1.472 : 1.412;
  const effSleeveCutStyle = resolveNormalizedSleeveCutStyle(sleeveCutStyle, garment);
  const anatomySleeve = resolveSleeveFactorFromAnatomy(garment);
  const effSleeveFactor = (!isBikini && !isStrapless && resolvedNeck !== 'halter')
    ? (anatomySleeve != null ? anatomySleeve : (hasSleeves ? (sleeveFactor || 0.50) : 0))
    : 0;
  const effHasSleeves = effSleeveFactor > 0.05;
  const isMaleTrunks = isMale && normSubtype === 'swimsuit' && !effHasSleeves;

  const appendBodyRingGrid = (yHi, yLo, nySeg, nxSeg, vStart, vEnd, { highCutLeg = false, carveNeck = false } = {}) => {
    const startIdx = verts.length / 3;
    for (let i = 0; i <= nySeg; i++) {
      const vNorm = i / nySeg;
      const vTex = vStart - vNorm * (vStart - vEnd);
      for (let j = 0; j <= nxSeg; j++) {
        const theta = -Math.PI + (j / nxSeg) * 2 * Math.PI;
        const sinT = (j === 0 || j === nxSeg) ? 0 : Math.sin(theta);
        const cosT = Math.cos(theta);
        const absSin = Math.abs(sinT);
        const isFront = cosT >= 0;

        let localTop = yHi;
        if (carveNeck) {
          if (resolvedNeck === 'v_neck' && isFront && absSin < 0.52) {
            localTop -= (1 - absSin / 0.52) * 0.125 * cosT;
          } else if (resolvedNeck === 'scoop' && isFront && absSin < 0.55) {
            const t = absSin / 0.55;
            localTop -= (1 - t * t) * 0.088 * cosT;
          } else if (resolvedNeck === 'square' && isFront && absSin < 0.46) {
            localTop -= (1 - smoothstep(0.34, 0.46, absSin)) * 0.080 * cosT;
          }
        }
        let localBot = yLo;
        if (highCutLeg) {
          const hipArch = isMale ? 0.055 : 0.128;
          localBot += hipArch * Math.pow(absSin, 1.35);
        }

        const y = localTop - vNorm * (localTop - localBot);
        const sl = getTorsoSlice(Math.max(0.65, y), isMale);
        const rx = sl.rx + effOff;
        const rzF = (sl.rzFront || sl.rz) + effOff;
        const rzB = (sl.rzBack || sl.rz) + effOff;
        const bustBulge = !isMale && y >= 1.15 && y <= 1.31 && isFront ? 0.014 * Math.pow(cosT, 1.4) : 0;
        const x = rx * sinT;
        const z = isFront
          ? sl.cz + (rzF + bustBulge) * Math.pow(Math.max(0, cosT), 0.62)
          : sl.cz - rzB * Math.pow(Math.max(0, -cosT), 0.60);
        verts.push(x, y, z);
        uvs.push(clamp(0.5 + sinT * 0.44, 0.02, 0.98), clamp(vTex, 0.02, 0.98));
      }
    }
    for (let i = 0; i < nySeg; i++) {
      for (let j = 0; j < nxSeg; j++) {
        const a = startIdx + i * (nxSeg + 1) + j;
        const b = a + 1;
        const c = a + (nxSeg + 1);
        const d = c + 1;
        const thetaMid = -Math.PI + ((j + 0.5) / nxSeg) * 2 * Math.PI;
        if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }
  };

  const appendCrotchGusset = (vTex = 0.06) => {
    const legTop = getLegSlice(yCrotch, isMale);
    const nxCr = 6;
    const nzCr = 8;
    const crStart = verts.length / 3;
    const xSpan = Math.min(0.056, legTop.cx * 0.60);
    const zF = legTop.cz + (legTop.rzFront || legTop.r) + effOff;
    const zB = legTop.cz - (legTop.rzBack || legTop.r) - effOff;
    for (let iz = 0; iz <= nzCr; iz++) {
      const tz = iz / nzCr;
      const z = zF * (1 - tz) + zB * tz;
      const arch = Math.pow(Math.sin(tz * Math.PI), 0.72);
      for (let ix = 0; ix <= nxCr; ix++) {
        const tx = ix / nxCr;
        const x = (-0.5 + tx) * 2 * xSpan;
        const y = (yCrotch + 0.008) - arch * 0.046 + Math.abs(x) * 0.04;
        verts.push(x, y, z);
        uvs.push(clamp(0.46 + tx * 0.08, 0.02, 0.98), vTex);
      }
    }
    for (let iz = 0; iz < nzCr; iz++) {
      for (let ix = 0; ix < nxCr; ix++) {
        const a = crStart + iz * (nxCr + 1) + ix;
        const b = a + 1;
        const c = a + (nxCr + 1);
        const d = c + 1;
        if (iz < nzCr / 2) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }
  };

  let yTopOut;
  let yBotOut;
  if (isBikini) {
    const topHi = isMale ? 1.35 : 1.31;
    const topLo = isMale ? 1.21 : 1.18;
    const botHi = Math.max(yCrotch + 0.08, (isMale ? 0.98 : 0.95) + effRiseOffset);
    appendBodyRingGrid(topHi, topLo, 10, 40, 0.96, 0.56, { highCutLeg: false, carveNeck: false });
    appendBodyRingGrid(botHi, yCrotch, 10, 40, 0.44, 0.06, { highCutLeg: true, carveNeck: false });
    appendCrotchGusset(0.06);
    yTopOut = topHi;
    yBotOut = yCrotch;
  } else if (isMaleTrunks) {
    const waistHi = Math.max(yCrotch + 0.08, 1.02 + effRiseOffset);
    const hemLo = 0.68;
    appendBodyRingGrid(waistHi, yCrotch, 10, 40, 0.95, 0.55, { highCutLeg: false, carveNeck: false });
    // Short bifurcated swim trunk legs
    const nxLeg = 24;
    const nyLeg = 8;
    for (const side of [-1, 1]) {
      const startIdx = verts.length / 3;
      for (let i = 0; i <= nyLeg; i++) {
        const t = i / nyLeg;
        const y = yCrotch - t * (yCrotch - hemLo);
        const sl = getLegSlice(y, true);
        const cx = side * sl.cx;
        const rx = sl.r + effOff + 0.008;
        const rzF = (sl.rzFront || sl.r) + effOff + 0.008;
        const rzB = (sl.rzBack || sl.r) + effOff + 0.008;
        for (let j = 0; j <= nxLeg; j++) {
          const theta = -Math.PI + (j / nxLeg) * 2 * Math.PI;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const x = cx + rx * sinT;
          const z = cosT >= 0 ? sl.cz + rzF * Math.pow(cosT, 0.90) : sl.cz - rzB * Math.pow(Math.abs(cosT), 0.90);
          verts.push(x, y, z);
          uvs.push(clamp(0.5 + sinT * 0.35, 0.02, 0.98), clamp(0.55 - t * 0.48, 0.02, 0.98));
        }
      }
      for (let i = 0; i < nyLeg; i++) {
        for (let j = 0; j < nxLeg; j++) {
          const a = startIdx + i * (nxLeg + 1) + j;
          const b = a + 1;
          const c = a + (nxLeg + 1);
          const d = c + 1;
          const thetaMid = -Math.PI + ((j + 0.5) / nxLeg) * 2 * Math.PI;
          if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
          else backIndices.push(a, c, b, b, c, d);
        }
      }
    }
    appendCrotchGusset(0.50);
    yTopOut = waistHi;
    yBotOut = hemLo;
  } else {
    yTopOut = isStrapless ? (isMale ? 1.33 : 1.29) : (isMale ? 1.49 : 1.43);
    appendBodyRingGrid(yTopOut, yCrotch, 26, 40, 0.96, 0.06, { highCutLeg: true, carveNeck: !isStrapless });
    appendCrotchGusset(0.06);
    yBotOut = yCrotch;
  }

  const torsoVertCount = verts.length / 3;
  let sleeveEndVertCount = torsoVertCount;
  let hasMappedSleeveUvs = false;
  let seamWeldPairs = null;
  if (effHasSleeves) {
    const shoulderRef = getTorsoSlice(yShoulder, isMale).rx + effOff;
    const sleeveRes = appendArmSleevesToGeometry({
      verts,
      uvs,
      deformWeights: null,
      frontIndices,
      backIndices,
      tileIndices: null,
      fabricTileConfig: null,
      topUvLayout,
      isMale,
      effSleeveFactor,
      sleeveEase: effOff + 0.002,
      sleeveCuffScale: 1.0,
      resolvedNeck,
      yTop: yTopOut,
      yShoulder,
      shoulderAcromionRx: shoulderRef,
      effLayerOffset: effOff,
      torsoCzAtArmscye: getTorsoSlice(yShoulder - 0.04, isMale).cz,
      shellMask,
      sleeveCutStyle: effSleeveCutStyle,
    });
    hasMappedSleeveUvs = Boolean(sleeveRes?.hasMappedSleeveUvs);
    seamWeldPairs = sleeveRes?.sleeveSeamPairs?.length ? new Int32Array(sleeveRes.sleeveSeamPairs) : null;
    sleeveEndVertCount = verts.length / 3;
  }

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  const armscyeMeta = effHasSleeves
    ? {
        torsoVertCount,
        sleeveEndVertCount,
        isMale,
        shoulderAcromionRx: getTorsoSlice(yShoulder, isMale).rx + effOff,
        yShoulder,
        endVertCount: sleeveEndVertCount,
      }
    : null;
  if (effHasSleeves) {
    geo.userData = { ...(geo.userData || {}), seamWeldPairs };
    blendSleeveArmscyeNormals(geo, torsoVertCount, armscyeMeta);
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    ...(geo.userData || {}),
    archetype: 'swimwear',
    subtype: isBikini ? 'bikini' : (isBodysuit ? 'bodysuit' : 'swimsuit'),
    silhouetteShape: resolveAnatomySilhouetteShape(garment, silhouetteShape, { isTop: true }) || 'fitted',
    neckline: resolvedNeck,
    yTop: yTopOut,
    yBottom: yBotOut,
    isTwoPiece: isBikini,
    riseOffset: effRiseOffset,
    closureStyle: closureStyle || ga?.closure_style || null,
    hasSleeves: effHasSleeves,
    sleeveCutStyle: effSleeveCutStyle,
    hasMappedSleeveUvs,
    armscyeMeta,
    seamWeldPairs,
  };
  return geo;
}

// ─── 6. Parametric 3D Socks & Tights Builder ───

/**
 * Builds watertight paired left/right 3D Socks (`ankle`, `crew`, `knee_high`, `thigh_high`)
 * or full-length Tights (with snug waistband pelvis shell & crotch gusset) anchored directly
 * to `getFootAnatomy(isMale)` and `getLegSlice(y, isMale)`.
 */
export function createRealisticSocksGeometry({
  isMale = false,
  subtype = 'socks',
  sockHeight = null,
  layerOffset = 0.0025,
  garmentText = '',
  garment = null,
  getTorsoSlice = defaultGetTorsoSlice,
  getLegSlice = defaultGetLegSlice,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const frontIndices = [];
  const backIndices = [];

  const normSubtype = String(subtype || 'socks').toLowerCase().trim();
  const isTights = normSubtype === 'tights';
  const lowerText = `${garmentText} ${garment?.title || ''} ${garment?.name || ''}`.toLowerCase();
  let effHeight = sockHeight ? String(sockHeight).toLowerCase().trim() : '';
  if (!isTights && !effHeight) {
    if (/\b(?:thigh[\s-]?high|over[\s-]?the[\s-]?knee)\b|ירך/i.test(lowerText)) effHeight = 'thigh_high';
    else if (/\b(?:knee[\s-]?high|knee[\s-]?sock)\b|עד\s*הברך|ברך/i.test(lowerText)) effHeight = 'knee_high';
    else if (/\b(?:ankle|no[\s-]?show|low[\s-]?cut)\b|קרסול/i.test(lowerText)) effHeight = 'ankle';
    else effHeight = 'crew';
  }
  const yCrotch = isMale ? 0.86 : 0.82;
  const yShaftTop = isTights
    ? yCrotch
    : effHeight === 'thigh_high'
      ? (isMale ? 0.74 : 0.72)
      : effHeight === 'knee_high'
        ? (isMale ? 0.50 : 0.48)
        : effHeight === 'ankle'
          ? 0.14
          : 0.26;
  const effOff = clamp(Number.isFinite(layerOffset) ? layerOffset : 0.0025, 0.001, 0.012);
  const foot = getFootAnatomy(isMale);
  const soleY = Math.max(-0.006, foot.soleBottomY - effOff * 0.25);

  const pushTri = (a, b, c, isFront, flip) => {
    const arr = isFront ? frontIndices : backIndices;
    if (flip) arr.push(a, c, b);
    else arr.push(a, b, c);
  };

  for (const side of [-1, 1]) {
    const flip = side < 0;

    // 1. Watertight Foot Enclosure along FOOT_PROFILE (heel -> toe)
    const fp = foot.profile;
    const nxFoot = 16;
    const footStart = verts.length / 3;
    for (let i = 0; i < fp.length; i++) {
      const s = fp[i];
      const tFoot = i / Math.max(1, fp.length - 1);
      const z = s.z + (i === 0 ? -effOff : (i === fp.length - 1 ? effOff : 0));
      const cx = side * (0.5 * (s.x0 + s.x1));
      const rx = 0.5 * (s.x1 - s.x0) + effOff;
      const yTopFoot = s.top + effOff;
      const yMid = 0.5 * (yTopFoot + soleY);
      const ry = Math.max(0.006, 0.5 * (yTopFoot - soleY));
      for (let j = 0; j <= nxFoot; j++) {
        const phi = (j / nxFoot) * Math.PI * 2;
        const sinP = Math.sin(phi);
        const cosP = Math.cos(phi);
        const x = cx + side * sinP * rx;
        const y = cosP >= 0
          ? yMid + ry * Math.pow(cosP, 0.78)
          : Math.max(soleY, yMid - ry * Math.pow(-cosP, 0.45));
        verts.push(x, y, z);
        uvs.push(clamp(j / nxFoot, 0.02, 0.98), clamp(0.04 + (1 - tFoot) * 0.24, 0.02, 0.98));
      }
    }
    for (let i = 0; i < fp.length - 1; i++) {
      for (let j = 0; j < nxFoot; j++) {
        const a = footStart + i * (nxFoot + 1) + j;
        const b = a + 1;
        const c = a + (nxFoot + 1);
        const d = c + 1;
        const isFront = i >= Math.floor(fp.length * 0.4);
        pushTri(a, c, b, isFront, flip);
        pushTri(b, c, d, isFront, flip);
      }
    }
    // Closed heel cap & toe cap poles
    const heelS = fp[0];
    const heelPoleIdx = verts.length / 3;
    verts.push(side * 0.5 * (heelS.x0 + heelS.x1), 0.5 * (heelS.top + soleY), heelS.z - effOff * 1.6);
    uvs.push(0.5, 0.28);
    for (let j = 0; j < nxFoot; j++) {
      pushTri(heelPoleIdx, footStart + j, footStart + j + 1, false, flip);
    }
    const lastFootRow = footStart + (fp.length - 1) * (nxFoot + 1);
    const toeS = fp[fp.length - 1];
    const toePoleIdx = verts.length / 3;
    verts.push(side * 0.5 * (toeS.x0 + toeS.x1), 0.5 * (toeS.top + soleY), toeS.z + effOff * 1.6);
    uvs.push(0.5, 0.02);
    for (let j = 0; j < nxFoot; j++) {
      pushTri(toePoleIdx, lastFootRow + j + 1, lastFootRow + j, true, flip);
    }

    // 2. Leg Shaft Tube (ankle -> yShaftTop, with subtle ribbed cuff band on socks)
    const nyShaft = Math.max(8, Math.round((yShaftTop - foot.ankleY) * 26));
    const nxShaft = 20;
    const shaftStart = verts.length / 3;
    for (let i = 0; i <= nyShaft; i++) {
      const t = i / nyShaft;
      const y = foot.ankleY + t * (yShaftTop - foot.ankleY);
      const sl = getLegSlice(y, isMale);
      const cx = side * sl.cx;
      const cuffRib = !isTights && y >= yShaftTop - 0.028 ? 0.0018 : 0;
      const rx = sl.r + effOff + cuffRib;
      const rzF = (sl.rzFront || sl.r) + effOff + cuffRib;
      const rzB = (sl.rzBack || sl.r) + effOff + cuffRib;
      const vTex = 0.28 + t * (isTights ? 0.44 : 0.68);
      for (let j = 0; j <= nxShaft; j++) {
        const theta = -Math.PI + (j / nxShaft) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const x = cx + rx * sinT;
        const z = cosT >= 0 ? sl.cz + rzF * Math.pow(cosT, 0.90) : sl.cz - rzB * Math.pow(-cosT, 0.90);
        verts.push(x, y, z);
        uvs.push(clamp(j / nxShaft, 0.02, 0.98), clamp(vTex, 0.02, 0.98));
      }
    }
    for (let i = 0; i < nyShaft; i++) {
      for (let j = 0; j < nxShaft; j++) {
        const a = shaftStart + i * (nxShaft + 1) + j;
        const b = a + 1;
        const c = a + (nxShaft + 1);
        const d = c + 1;
        const thetaMid = -Math.PI + ((j + 0.5) / nxShaft) * 2 * Math.PI;
        const isFront = Math.cos(thetaMid) >= 0;
        pushTri(a, b, c, isFront, false);
        pushTri(b, d, c, isFront, false);
      }
    }
  }

  // 3. Tights Waistband Pelvis Shell + Crotch Saddle Bridge
  const yWaistTop = isTights ? (isMale ? 1.05 : 1.02) : yShaftTop;
  if (isTights) {
    const nyPelvis = 10;
    const nxPelvis = 40;
    const pelvisStart = verts.length / 3;
    for (let i = 0; i <= nyPelvis; i++) {
      const t = i / nyPelvis;
      const y = yWaistTop - t * (yWaistTop - yCrotch);
      const sl = getTorsoSlice(y, isMale);
      const rx = sl.rx + effOff;
      const rzF = (sl.rzFront || sl.rz) + effOff;
      const rzB = (sl.rzBack || sl.rz) + effOff;
      for (let j = 0; j <= nxPelvis; j++) {
        const theta = -Math.PI + (j / nxPelvis) * 2 * Math.PI;
        const sinT = (j === 0 || j === nxPelvis) ? 0 : Math.sin(theta);
        const cosT = Math.cos(theta);
        const x = rx * sinT;
        const z = cosT >= 0
          ? sl.cz + rzF * Math.pow(Math.max(0, cosT), 0.65)
          : sl.cz - rzB * Math.pow(Math.max(0, -cosT), 0.62);
        verts.push(x, y, z);
        uvs.push(clamp(0.5 + sinT * 0.42, 0.02, 0.98), clamp(0.96 - t * 0.24, 0.02, 0.98));
      }
    }
    for (let i = 0; i < nyPelvis; i++) {
      for (let j = 0; j < nxPelvis; j++) {
        const a = pelvisStart + i * (nxPelvis + 1) + j;
        const b = a + 1;
        const c = a + (nxPelvis + 1);
        const d = c + 1;
        const thetaMid = -Math.PI + ((j + 0.5) / nxPelvis) * 2 * Math.PI;
        if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }
    // Crotch bridge
    const legTop = getLegSlice(yCrotch, isMale);
    const nxCr = 6;
    const nzCr = 8;
    const crStart = verts.length / 3;
    const xSpan = Math.min(0.080, legTop.cx * 0.90);
    const zF = legTop.cz + (legTop.rzFront || legTop.r) + effOff;
    const zB = legTop.cz - (legTop.rzBack || legTop.r) - effOff;
    for (let iz = 0; iz <= nzCr; iz++) {
      const tz = iz / nzCr;
      const z = zF * (1 - tz) + zB * tz;
      const arch = Math.pow(Math.sin(tz * Math.PI), 0.72);
      for (let ix = 0; ix <= nxCr; ix++) {
        const tx = ix / nxCr;
        const x = (-0.5 + tx) * 2 * xSpan;
        const y = (yCrotch + 0.010) - arch * 0.048 + Math.abs(x) * 0.04;
        verts.push(x, y, z);
        uvs.push(clamp(0.46 + tx * 0.08, 0.02, 0.98), 0.72);
      }
    }
    for (let iz = 0; iz < nzCr; iz++) {
      for (let ix = 0; ix < nxCr; ix++) {
        const a = crStart + iz * (nxCr + 1) + ix;
        const b = a + 1;
        const c = a + (nxCr + 1);
        const d = c + 1;
        if (iz < nzCr / 2) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    ...(geo.userData || {}),
    archetype: 'socks',
    subtype: isTights ? 'tights' : 'socks',
    sockHeight: isTights ? 'waist' : effHeight,
    yTop: yWaistTop,
    yBottom: soleY,
  };
  return geo;
}
