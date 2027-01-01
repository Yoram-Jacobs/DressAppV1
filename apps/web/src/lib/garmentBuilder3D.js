import { buildRealisticHeadwearGeometry } from './headwearBuilder3D.js';
import * as THREE from 'three';
import { buildUnicodeTermRegex, hasUnicodeTerm } from './unicodeMatch.js';
import {
  isNonCollaredTopText,
  isCollaredShirtText,
  isPoloShirtText,
  detectNecklineStyleFromText,
  detectExplicitNecklineStyleFromText,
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
  isSleevelessVestText,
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
  { y: 1.545, rx: 0.065, cz: 0.001, rzFront: 0.066, rzBack: 0.066 },
  { y: 1.530, rx: 0.084, cz: -0.001, rzFront: 0.068, rzBack: 0.068 },
  { y: 1.515, rx: 0.118, cz: -0.004, rzFront: 0.071, rzBack: 0.071 },
  { y: 1.500, rx: 0.162, cz: -0.006, rzFront: 0.073, rzBack: 0.073 },
  { y: 1.485, rx: 0.188, cz: -0.005, rzFront: 0.077, rzBack: 0.077 },
  { y: 1.470, rx: 0.205, cz: 0.001, rzFront: 0.085, rzBack: 0.085 },
];

const ANATOMICAL_NECK_FEMALE = [
  { y: 1.455, rx: 0.050, cz: 0.024, rzFront: 0.049, rzBack: 0.049 },
  { y: 1.440, rx: 0.054, cz: 0.020, rzFront: 0.049, rzBack: 0.049 },
  { y: 1.425, rx: 0.076, cz: 0.018, rzFront: 0.051, rzBack: 0.051 },
  { y: 1.412, rx: 0.106, cz: 0.017, rzFront: 0.053, rzBack: 0.053 },
  { y: 1.400, rx: 0.152, cz: 0.015, rzFront: 0.057, rzBack: 0.057 },
  { y: 1.388, rx: 0.171, cz: 0.013, rzFront: 0.062, rzBack: 0.062 },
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

/**
 * Smoothly pushes front-mesh horizontal UV coordinates outside any detected photo-space
 * interior-back cavity (inner back lining, back neck panel, hanger loop, or inner brand tag
 * visible inside V-neck, lapel, scoop, or square front openings in flat-lay / ghost-mannequin
 * product photos). Uses a strictly monotonic barrier (`dNew = c + pad * d / (c + pad)`) so
 * front vertices never sample inner-back pixels AND never produce clamped-UV vertical streaks,
 * while remaining an exact identity below the cavity apex (`v <= vBot`) and outside `c + pad`.
 */
function pushFrontUvOutsideInteriorCavity(u, v, interiorOpening, theta, uOuterHalf = 0.24) {
  if (
    !interiorOpening ||
    !interiorOpening.hasInteriorOpening ||
    interiorOpening.isFullHeightOpenFront
  ) {
    return u;
  }
  const shape = interiorOpening.openingShape;
  if (shape !== 'v_neck' && shape !== 'scoop' && shape !== 'square') {
    return u;
  }
  const vBot = Number.isFinite(interiorOpening.vFrontCollarRim) ? interiorOpening.vFrontCollarRim : null;
  if (vBot === null || v <= vBot - 0.014) return u;
  const vTop = Number.isFinite(interiorOpening.vCollarTopRim)
    ? Math.max(vBot + 0.04, interiorOpening.vCollarTopRim)
    : Math.max(vBot + 0.08, 0.96);
  const uCenter = Number.isFinite(interiorOpening.uCenter) ? interiorOpening.uCenter : 0.50;
  const rawHalfTop = Number.isFinite(interiorOpening.uHalfTop) && interiorOpening.uHalfTop > 0.02
    ? interiorOpening.uHalfTop
    : Math.min(0.14, Math.max(0.06, uOuterHalf * 0.45));
  const uHalfTop = Math.min(rawHalfTop, Math.max(0.05, uOuterHalf * 0.72));
  const t = clamp((v - (vBot - 0.008)) / Math.max(0.02, vTop - (vBot - 0.008)), 0, 1);
  let cavHalf = 0;
  if (shape === 'v_neck') {
    cavHalf = uHalfTop * t + 0.016 * smoothstep(0.0, 0.10, t);
  } else if (shape === 'scoop') {
    cavHalf = uHalfTop * Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t))) + 0.014 * smoothstep(0.0, 0.10, t);
  } else {
    cavHalf = uHalfTop * (t >= 0.08 ? 1.0 : Math.sqrt(t / 0.08)) + 0.014 * smoothstep(0.0, 0.10, t);
  }
  cavHalf = Math.min(cavHalf, Math.max(0.03, uOuterHalf - 0.025));
  if (cavHalf <= 1e-4) return u;

  const side = Math.abs(theta) > 1e-4 ? (theta >= 0 ? 1 : -1) : (u >= uCenter ? 1 : -1);
  const d = Math.abs(u - uCenter);
  const pad = Math.min(0.06, Math.max(0.024, uOuterHalf - cavHalf));
  if (d >= cavHalf + pad) return u;
  const dNew = cavHalf + pad * (d / Math.max(1e-4, cavHalf + pad));
  return clamp(uCenter + side * dNew, 0.02, 0.98);
}

/**
 * Evaluates photo-calibrated vertical neckline dip (meters), lateral opening half-sine,
 * and outer-shoulder strap widening boost so open women's necklines (`boat_neck`, `scoop`,
 * `v_neck` / plunge, `square`, `sweetheart`, `off_shoulder`, and natural `crew_neck`)
 * match the original garment cutout instead of collapsing to a choking high-neck wall.
 */
function evaluatePhotoNecklineDip({
  resolvedNeck,
  sinT,
  cosT,
  isMale = false,
  profile = null,
  isOuterwear = false,
  isTailoredBlazer = false,
  isKurta = false,
  shape = null,
  vBack = false,
  interiorOpening = null,
  garmentHeightM = 0.65,
  topVTop = 0.96,
  topVBot = 0.04,
} = {}) {
  const absSin = Math.abs(sinT);
  const isFront = cosT >= 0;
  const nc = profile?.neckCutout;
  const hasPhoto = Boolean(nc && nc.hasOpenCutout && Number.isFinite(nc.depthOverShoulder));
  const refShoulderM = isMale ? 0.41 : 0.365;
  const photoDepthM = hasPhoto ? clamp(nc.depthOverShoulder * refShoulderM, 0.032, 0.235) : null;
  const photoHalfSin = hasPhoto ? clamp((nc.widthOverShoulder || 0.5) * 1.08, 0.38, 0.86) : null;
  // Also calibrate open-cut neckline depth from opaque inner-back cavity detection
  // (flat-lay & ghost-mannequin photos where the inner back panel is opaque in alpha).
  const hasInteriorDepth = Boolean(
    interiorOpening?.hasInteriorOpening &&
    !interiorOpening.isFullHeightOpenFront &&
    Number.isFinite(interiorOpening.vFrontCollarRim) &&
    (interiorOpening.openingShape === 'v_neck' || interiorOpening.openingShape === 'scoop' || interiorOpening.openingShape === 'square')
  );
  const interiorDepthM = hasInteriorDepth
    ? clamp(
        ((topVTop - interiorOpening.vFrontCollarRim) / Math.max(0.25, topVTop - topVBot)) * Math.max(0.32, garmentHeightM),
        0.06,
        isMale ? 0.265 : 0.255
      )
    : null;

  const sampleCurveBlend = (analyticDip, frontDepth, weight) => {
    if (!isFront || !nc?.curveByU?.length || weight <= 0) return analyticDip;
    const uIdx = clamp((sinT + 1) * ((nc.curveByU.length - 1) * 0.5), 0, nc.curveByU.length - 1);
    const b0 = Math.floor(uIdx);
    const b1 = Math.min(nc.curveByU.length - 1, b0 + 1);
    const bf = uIdx - b0;
    const rawC = nc.curveByU[b0] * (1 - bf) + nc.curveByU[b1] * bf;
    const photoDip = clamp(rawC * refShoulderM, 0, 0.235);
    const maxCap = Math.max(frontDepth * 1.18, photoDepthM || frontDepth);
    return clamp(analyticDip * (1 - weight) + Math.min(photoDip, maxCap) * weight, 0, 0.235);
  };

  const frontW = smoothstep(0.0, 0.72, cosT);
  const backW = smoothstep(0.0, 0.72, -cosT);

  if (resolvedNeck === 'high_neck') {
    const dipY = 0.012 * frontW + 0.004 * backW;
    return { dipY, neckHalfSin: 0.34, rxOpenBoost: 0 };
  }
  if (resolvedNeck === 'boat_neck') {
    const neckHalfSin = photoHalfSin ? Math.max(0.66, photoHalfSin) : 0.76;
    const frontDepth = photoDepthM ? clamp(photoDepthM, 0.068, 0.125) : (isMale ? 0.064 : 0.082);
    const backDepth = isMale ? 0.028 : 0.042;
    const uLat = clamp(absSin / neckHalfSin, 0, 1);
    const bowl = Math.pow(1 - uLat * uLat, 2);
    const analytic = bowl * (frontDepth * frontW + backDepth * backW);
    const dipY = frontW > 0 ? sampleCurveBlend(analytic, frontDepth, 0.35 * frontW * (1 - smoothstep(0.75, 1.0, uLat))) : analytic;
    return { dipY, neckHalfSin, rxOpenBoost: isMale ? 0.028 : 0.030 };
  }
  if (resolvedNeck === 'v_neck') {
    const neckHalfSin = photoHalfSin ? clamp(photoHalfSin, 0.42, 0.72) : 0.56;
    const baseDepth = photoDepthM
      ? clamp(photoDepthM, 0.115, 0.225)
      : (isTailoredBlazer ? (isMale ? 0.175 : 0.168) : (isMale ? 0.145 : 0.158));
    const frontDepth = interiorDepthM !== null
      ? clamp(Math.max(baseDepth, interiorDepthM), 0.125, isMale ? 0.265 : 0.255)
      : baseDepth;
    const backDepth = isMale ? 0.012 : 0.014;
    const uF = clamp(absSin / neckHalfSin, 0, 1);
    const uB = clamp(absSin / 0.78, 0, 1);
    const shapeF = (1 - uF) * (1 - smoothstep(0.72, 1.0, uF));
    const shapeB = Math.pow(1 - uB * uB, 2);
    const analytic = shapeF * frontDepth * frontW + shapeB * backDepth * backW;
    const dipY = frontW > 0 ? sampleCurveBlend(analytic, frontDepth, 0.35 * frontW * (1 - smoothstep(0.72, 1.0, uF))) : analytic;
    return { dipY, neckHalfSin, rxOpenBoost: isOuterwear ? 0.012 : 0.018 };
  }
  if (resolvedNeck === 'scoop') {
    const neckHalfSin = photoHalfSin ? clamp(photoHalfSin, 0.48, 0.78) : 0.62;
    const baseDepth = photoDepthM ? clamp(photoDepthM, 0.088, 0.175) : (isMale ? 0.100 : 0.115);
    const frontDepth = interiorDepthM !== null
      ? clamp(Math.max(baseDepth, interiorDepthM), 0.095, isMale ? 0.185 : 0.175)
      : baseDepth;
    const backDepth = isMale ? 0.024 : 0.036;
    const uF = clamp(absSin / neckHalfSin, 0, 1);
    const uB = clamp(absSin / 0.52, 0, 1);
    const bowlF = Math.pow(1 - uF * uF, 2);
    const bowlB = Math.pow(1 - uB * uB, 2);
    const analytic = bowlF * frontDepth * frontW + bowlB * backDepth * backW;
    const dipY = frontW > 0 ? sampleCurveBlend(analytic, frontDepth, 0.35 * frontW * (1 - smoothstep(0.75, 1.0, uF))) : analytic;
    return { dipY, neckHalfSin, rxOpenBoost: 0.020 };
  }
  if (resolvedNeck === 'square') {
    const neckHalfSin = photoHalfSin ? clamp(photoHalfSin, 0.46, 0.70) : 0.56;
    const baseDepth = photoDepthM ? clamp(photoDepthM, 0.085, 0.160) : 0.102;
    const frontDepth = interiorDepthM !== null
      ? clamp(Math.max(baseDepth, interiorDepthM), 0.090, isMale ? 0.175 : 0.165)
      : baseDepth;
    const backDepth = 0.034;
    const edge = 1 - smoothstep(neckHalfSin * 0.68, neckHalfSin, absSin);
    const analytic = edge * (frontDepth * frontW + backDepth * backW);
    const dipY = frontW > 0 ? sampleCurveBlend(analytic, frontDepth, 0.35 * frontW * edge) : analytic;
    return { dipY, neckHalfSin, rxOpenBoost: 0.020 };
  }
  if (resolvedNeck === 'sweetheart' || resolvedNeck === 'off_shoulder_sweetheart') {
    const isBallOrFormalOpenBack =
      resolvedNeck === 'sweetheart' &&
      (shape === 'ballgown' || shape === 'mermaid' || shape === 'fit_and_flare' || vBack);
    const isSoftSweetheartBustier =
      !isMale && resolvedNeck === 'sweetheart' && !isBallOrFormalOpenBack;
    // Soft, gentle curved twin-cup sweetheart neckline for everyday/maxi bustier dresses
    // (preserves the deeper sculpted sweetheart dip for ball gowns & formal evening cuts).
    const centerDepth = isSoftSweetheartBustier
      ? (photoDepthM ? clamp(photoDepthM * 0.28, 0.024, 0.036) : 0.028)
      : (photoDepthM ? clamp(photoDepthM * 0.62, 0.068, 0.118) : 0.082);
    const centerDip = Math.exp(-Math.pow(absSin / (isSoftSweetheartBustier ? 0.30 : 0.25), 2)) * centerDepth;
    const cupPeak = Math.exp(-Math.pow((absSin - 0.44) / 0.20, 2)) * (isSoftSweetheartBustier ? 0.008 : 0.012);
    const sideSweep = smoothstep(0.60, 0.98, absSin) * (
      resolvedNeck === 'off_shoulder_sweetheart'
        ? 0.048
        : isSoftSweetheartBustier
          ? 0.024
          : 0.055
    );
    const frontDip = Math.max(0, centerDip + sideSweep - cupPeak);
    // Keep the back of women's everyday bustier dresses flat & horizontal right under the armpits
    // (matching the avatar's bra band height — never rising above the front sweetheart dip).
    let backDip = isSoftSweetheartBustier
      ? 0.024
      : (0.038 + Math.exp(-Math.pow(absSin / 0.34, 2)) * 0.014);
    if (isBallOrFormalOpenBack) {
      // Wide exposed-trapezius neckline tapering into an authentic open V-shaped evening back
      const vTaper = Math.pow(Math.max(0, 1 - clamp(absSin / 0.56, 0, 1)), 1.12);
      backDip = 0.034 + vTaper * 0.118;
    }
    const fBlend = smoothstep(-0.28, 0.28, cosT);
    return {
      dipY: (frontDip * fBlend + backDip * (1 - fBlend)) * Math.max(0.25, Math.abs(cosT)),
      neckHalfSin: 0.62,
      rxOpenBoost: resolvedNeck === 'off_shoulder_sweetheart' ? 0.036 : 0.018,
    };
  }
  if (resolvedNeck === 'off_shoulder') {
    const gentleDip = (1 - absSin * absSin) * (isFront ? 0.028 : 0.020);
    return { dipY: gentleDip * Math.max(0.3, Math.abs(cosT)), neckHalfSin: 0.78, rxOpenBoost: 0.036 };
  }
  if (resolvedNeck === 'one_shoulder') {
    const bareSide = profile?.oneShoulderSign || 1;
    const dropFrac = clamp((sinT * bareSide + 0.35) / 1.35, 0, 1);
    return { dipY: dropFrac * 0.115, neckHalfSin: 0.70, rxOpenBoost: 0.014 };
  }
  // Natural crew_neck collarbone dip (never a choking flat bar on women's dresses)
  const crewFront = isKurta ? 0.022 : (photoDepthM ? clamp(photoDepthM, 0.034, 0.068) : (isMale ? 0.038 : 0.044));
  const crewBack = isKurta ? 0.005 : 0.008;
  const crewHalf = 0.44;
  const uC = clamp(absSin / crewHalf, 0, 1);
  const bowlC = Math.pow(1 - uC * uC, 2);
  const dipY = bowlC * (crewFront * frontW + crewBack * backW);
  return { dipY, neckHalfSin: crewHalf, rxOpenBoost: isKurta ? 0 : 0.008 };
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
  RE_BALLGOWN_CUT,
  RE_FIT_AND_FLARE_CUT,
  RE_EMPIRE_CUT,
  RE_BODYCON_CUT,
  RE_SHIFT_CUT,
  RE_OFF_SHOULDER_CUT,
  RE_CROP_TOP_CUT,
  RE_COAT_OUTER_CUT,
  RE_HOODED_ITEM,
  RE_HOODIE_SWEATSHIRT_CUT,
  RE_HAT_TRAPPER,
  RE_HAT_LEGIONNAIRE,
  RE_HAT_HIKING_WIDE_BRIM,
  RE_HAT_FASCINATOR,
  RE_HAT_PILLBOX,
  RE_HAT_CLOCHE,
  RE_HAT_BOATER,
  RE_HAT_SUN_FLOPPY,
  RE_HAT_VISOR,
  RE_HAT_BUCKET,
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
  RE_BALLGOWN_CUT,
  RE_FIT_AND_FLARE_CUT,
  RE_EMPIRE_CUT,
  RE_BODYCON_CUT,
  RE_SHIFT_CUT,
  RE_OFF_SHOULDER_CUT,
  RE_CROP_TOP_CUT,
  RE_COAT_OUTER_CUT,
  RE_HOODED_ITEM,
  RE_HOODIE_SWEATSHIRT_CUT,
  RE_HAT_TRAPPER,
  RE_HAT_LEGIONNAIRE,
  RE_HAT_HIKING_WIDE_BRIM,
  RE_HAT_FASCINATOR,
  RE_HAT_PILLBOX,
  RE_HAT_CLOCHE,
  RE_HAT_BOATER,
  RE_HAT_SUN_FLOPPY,
  RE_HAT_VISOR,
  RE_HAT_BUCKET,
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
  thetaMidAtCol = null,
}) {
  const seamWeldPairs = [];
  // Identify contiguous left (theta < 0) and right (theta > 0) side-flank quad column spans
  const leftCols = [];
  const rightCols = [];
  for (let j = 0; j < nx; j++) {
    const thetaMid = typeof thetaMidAtCol === 'function'
      ? thetaMidAtCol(j)
      : (-Math.PI + ((j + 0.5) / nx) * 2 * Math.PI);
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
          const thetaMid = typeof thetaMidAtCol === 'function'
            ? thetaMidAtCol(j)
            : (-Math.PI + ((j + 0.5) / nx) * 2 * Math.PI);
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
    case 'pencil':
      return isBottom ? 'slim' : 'pencil';
    case 'bodycon':
      return isBottom ? 'slim' : 'bodycon';
    case 'straight':
    case 'column':
    case 'sheath':
    case 'regular':
      return 'straight';
    case 'a_line':
    case 'aline':
      return 'aline';
    case 'fit_and_flare':
    case 'skater':
      return isBottom ? 'flared' : 'fit_and_flare';
    case 'empire':
      return isBottom ? 'flared' : 'empire';
    case 'shift':
      return isBottom ? 'wide' : 'shift';
    case 'wrap':
      return isBottom ? 'flared' : 'wrap';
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
  isOuterwear = false,
  isCoatSleeve = false,
  torsoCzAtArmscye = null,
  shellMask = null,
  sleeveCutStyle = 'standard',
}) {
  const cutStyle = VALID_SLEEVE_CUT_STYLES.has(sleeveCutStyle) ? sleeveCutStyle : 'standard';
  const effSleeveEase = cutStyle === 'cap' ? Math.min(sleeveEase, 0.007) : sleeveEase;
  const sides = [-1, 1];
  const torsoVertCount = verts.length / 3;
  const minRoofYFilter = isMale ? 1.24 : 1.18;
  const minRoofXFilter = 0.08;
  const torsoRoofPts = [];
  for (let i = 0; i < torsoVertCount; i++) {
    const ty = verts[i * 3 + 1];
    const tx = verts[i * 3];
    if (ty >= minRoofYFilter && Math.abs(tx) >= minRoofXFilter) {
      torsoRoofPts.push([tx, ty, verts[i * 3 + 2]]);
    }
  }
  const yAcromion = cutStyle === 'cap'
    ? (isMale ? 1.445 : 1.378)
    : (isMale ? 1.479 : 1.397);
  const yShoulderCapRoof = Math.min(yAcromion, (Number.isFinite(yShoulder) ? yShoulder : yAcromion) + 0.004);
  // Precompute the actual outer torso shoulder slope height near the acromion so wide-ease
  // coats, trenches, blazers, and cardigans never create a stepped upward bump where the
  // sleeve root exits past the torsoRoofPts search radius.
  let outerSlopeMax = -Infinity;
  let outerSlopeCnt = 0;
  const acromionBandLo = Math.max(0.09, shoulderAcromionRx - 0.038);
  const acromionBandHi = shoulderAcromionRx + 0.018;
  for (let i = 0; i < torsoRoofPts.length; i++) {
    const [tx, ty] = torsoRoofPts[i];
    const ax = Math.abs(tx);
    if (ax >= acromionBandLo && ax <= acromionBandHi) {
      outerSlopeCnt++;
      if (ty > outerSlopeMax) outerSlopeMax = ty;
    }
  }
  const effectiveOuterRoofY = outerSlopeCnt > 0
    ? Math.min(yShoulderCapRoof, outerSlopeMax + 0.001)
    : yShoulderCapRoof;
  const nySleeve = Math.max(12, Math.round(24 * Math.min(1.0, effSleeveFactor * 1.35)));
  const nxSleeve = 20;
  const effArmscyeCz = Number.isFinite(torsoCzAtArmscye) ? torsoCzAtArmscye : (isMale ? 0.020 : 0.018);

  // Calibrated directly against avatar_male_1.glb (arm centerline + perpendicular skin radius)
  // and avatar_female_1.glb so sleeves drape along a straight anatomical diagonal with zero
  // shoulder-seam dip, zero puffy deltoid dome, and positive 360° skin clearance.
  const armPts = isMale
    ? [
        [0.154, 1.446, 0.004],
        [0.212, 1.368, -0.005],
        [0.284, 1.254, -0.008],
        [0.364, 1.126, 0.006],
        [0.448, 0.996, 0.018],
      ]
    : [
        [0.122, 1.356, 0.014],
        [0.184, 1.292, 0.008],
        [0.244, 1.174, 0.000],
        [0.324, 1.038, 0.006],
        [0.408, 0.902, 0.018],
      ];
  const armR = isMale
    ? [0.078, 0.073, 0.064, 0.056, 0.045]
    : [0.072, 0.064, 0.052, 0.041, 0.035];
  const isShortFittedSleeve =
    effSleeveFactor <= 0.55 &&
    cutStyle !== 'puff' &&
    cutStyle !== 'bell' &&
    cutStyle !== 'cap' &&
    (!Number.isFinite(_effLayerOffset) || _effLayerOffset < 0.012);

  const sampleArmAt = (side, t) => {
    const segs = armPts.length - 1;
    const cr = (a, b, c, d, f) => {
      const f2 = f * f;
      const f3 = f2 * f;
      return 0.5 * (
        2 * b +
        (-a + c) * f +
        (2 * a - 5 * b + 4 * c - d) * f2 +
        (-a + 3 * b - 3 * c + d) * f3
      );
    };
    const evalArmPos = (tau) => {
      const sc = clamp(tau, 0, 1) * segs;
      const k = Math.min(segs - 1, Math.floor(sc));
      const f = sc - k;
      const pM1 = armPts[Math.max(0, k - 1)];
      const p0 = armPts[k];
      const p1 = armPts[k + 1];
      const p2 = armPts[Math.min(segs, k + 2)];
      const armscyeBlend = 1 - smoothstep(0.0, 0.30, tau);
      const zRaw = cr(pM1[2], p0[2], p1[2], p2[2], f);
      return [
        side * cr(pM1[0], p0[0], p1[0], p2[0], f),
        cr(pM1[1], p0[1], p1[1], p2[1], f),
        zRaw * (1 - armscyeBlend * 0.40) + effArmscyeCz * (armscyeBlend * 0.40),
      ];
    };
    const pos = evalArmPos(t);
    const dt = 0.025;
    const pA = evalArmPos(t - dt);
    const pB = evalArmPos(t + dt);
    const tx = pB[0] - pA[0];
    const ty = pB[1] - pA[1];
    const tz = pB[2] - pA[2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    const sc = clamp(t, 0, 1) * segs;
    const k = Math.min(segs - 1, Math.floor(sc));
    const f = sc - k;
    const r = armR[k] + (armR[k + 1] - armR[k]) * f;
    return { pos, tan: [tx / tl, ty / tl, tz / tl], r };
  };

  const vCuff = 0.84 - effSleeveFactor * 0.56;
  const useTile = Boolean(fabricTileConfig && tileIndices);
  const rawTMax = Math.min(1.0, effSleeveFactor);
  const tStart = cutStyle === 'cold_shoulder' ? Math.min(0.18, Math.max(0.08, rawTMax * 0.36)) : 0.0;
  const tMax = cutStyle === 'cap'
    ? Math.min(rawTMax, 0.21)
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
    const rawWingTrace =
      allowWingTrace &&
      wing?.trace &&
      wing.trace.u?.length >= 4 &&
      wing.trace.v?.length >= 4 &&
      wing.trace.perpU?.length >= 4 &&
      wing.trace.perpV?.length >= 4
        ? wing.trace
        : null;
    // Reject tiny degenerate stub traces (< 12% of photo span, e.g. bent elbows touching the torso)
    // so we never stretch an 8-pixel sliver across a full 60 cm sleeve.
    const traceSpan = rawWingTrace
      ? Math.hypot(
          rawWingTrace.u[rawWingTrace.u.length - 1] - rawWingTrace.u[0],
          rawWingTrace.v[rawWingTrace.v.length - 1] - rawWingTrace.v[0]
        )
      : 0;
    const wingTrace = rawWingTrace && traceSpan >= 0.12 ? rawWingTrace : null;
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
      rSum += (sample.r + effSleeveEase + cutRadiusAdd) * rootTuck * cuffScale;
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

      // Flush anatomical shoulder cap: match anterior/posterior Z fullness to the shoulder
      // cross-section so the sleeve merges cleanly into the torso without front/back seam lumps.
      const capBlend = 1 - smoothstep(0.0, 0.30, t);
      const isOuterCoatSleeve = Boolean(isOuterwear) || (Number.isFinite(_effLayerOffset) && _effLayerOffset >= 0.012);
      const rootTuck = cutStyle === 'cold_shoulder' || isOuterCoatSleeve
        ? 1.0
        : (isShortFittedSleeve
            ? (0.97 + 0.03 * smoothstep(0.0, 0.22, t))
            : (0.92 + 0.08 * smoothstep(0.0, 0.26, t)));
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
      const effR = (r + effSleeveEase + cutRadiusAdd) * rootTuck * cuffScale;
      const fwdCapRatio = cutStyle === 'raglan' ? 0.98 : 0.94;
      const effRFwd = effR * (fwdCapRatio + (1 - fwdCapRatio) * smoothstep(0.0, 0.42, t));
      const latAnatRatio =
        cutStyle === 'raglan'
          ? (1 + 0.10 * capBlend)
          : (isMale && cutStyle !== 'puff' && cutStyle !== 'bell' && cutStyle !== 'cap'
              ? (isShortFittedSleeve ? 0.90 : 0.94)
              : 1.0);
      const effRLat = effR * latAnatRatio;

      const capClampedVertex = (theta) => {
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const puffBoost = cutStyle === 'puff'
          ? 1.0 + 0.12 * Math.sin(clamp(frac / 0.88, 0, 1) * Math.PI) * (sinT * sinT)
          : 1.0;
        let vx;
        let vy;
        let vz;
        if (cutStyle === 'cap') {
          // Authentic diagonal cap sleeve: drapes smoothly over the upper deltoid (`topW ≈ 1`)
          // and curves diagonally inward to tuck flush into the armpit crease (`underW ≈ 1`).
          const topW = smoothstep(-0.35, 0.65, sinT * side);
          const underW = 1 - topW;
          const tEff = tStart + frac * (tMax - tStart) * (0.22 + 0.78 * topW);
          const capSample = sampleArmAt(side, tEff);
          const underRadScale = 1 - 0.42 * underW * (0.45 + 0.55 * frac);
          const capR = (capSample.r + effSleeveEase) * rootTuck * cuffScale * underRadScale;
          const capRFwd = capR * (1 + 0.08 * capBlend);
          const capRLat = capR;
          vx = capSample.pos[0] + capRFwd * cosT * nFwd[0] + capRLat * sinT * nLatRaw[0];
          vy = capSample.pos[1] + capRFwd * cosT * nFwd[1] + capRLat * sinT * nLatRaw[1];
          vz = capSample.pos[2] + capRFwd * cosT * nFwd[2] + capRLat * sinT * nLatRaw[2];
          vy += 0.026 * underW * (0.35 + 0.65 * frac);
          vx -= side * 0.014 * underW * (0.35 + 0.65 * frac);
        } else {
          const effRFwdHere = cosT < 0 ? effR * (1 + 0.02 * capBlend) : effRFwd;
          vx = pos[0] + effRFwdHere * puffBoost * cosT * nFwd[0] + effRLat * puffBoost * sinT * nLatRaw[0];
          vy = pos[1] + raglanLiftY + effRFwdHere * puffBoost * cosT * nFwd[1] + effRLat * puffBoost * sinT * nLatRaw[1];
          vz = pos[2] + effRFwdHere * puffBoost * cosT * nFwd[2] + effRLat * puffBoost * sinT * nLatRaw[2];
          // Smoothly embed the sleeve root inside the torso shell so the open mouth of the
          // sleeve tube NEVER floats outside the sloping shoulder wall without creating a shelf.
          if (cutStyle !== 'cold_shoulder' && t < 0.20) {
            const topCapW = smoothstep(pos[1] - 0.024, pos[1] + 0.028, vy);
            const embedAmt = isShortFittedSleeve
              ? (isMale ? 0.020 : 0.018)
              : (isMale ? 0.032 : 0.028);
            const inwardEmbed = embedAmt * Math.pow(1 - smoothstep(0.0, 0.20, t), 1.35) * topCapW;
            vx -= side * inwardEmbed;
          }
          if (isShortFittedSleeve && t <= 0.40 && sinT * side < -0.15) {
            const underArmW = smoothstep(-0.15, -0.85, sinT * side) * (1 - smoothstep(0.18, 0.40, t));
            vy += 0.007 * underArmW;
            vx -= side * 0.004 * underArmW;
          }
        }
        if (cutStyle === 'cap') {
          const absVx = Math.abs(vx);
          const xInnerCap = isMale ? 0.115 : 0.095;
          const xOuterCap = isMale ? 0.208 : 0.168;
          const yInnerCap = isMale ? 1.490 : 1.418;
          const yOuterCap = isMale ? 1.440 : 1.374;
          const tCapSlope = clamp((absVx - xInnerCap) / Math.max(0.04, xOuterCap - xInnerCap), 0, 1);
          const dxCapOut = Math.max(0, absVx - xOuterCap);
          const capCeilingY = (yInnerCap * (1 - tCapSlope) + yOuterCap * tCapSlope) - dxCapOut * 0.85 - dxCapOut * dxCapOut * 3.0;
          const kCap = 0.018;
          const hCap = Math.max(0, kCap - Math.abs(vy - capCeilingY)) / kCap;
          vy = Math.min(vy, capCeilingY) - hCap * hCap * kCap * 0.25;
        } else if (cutStyle !== 'cold_shoulder' && cutStyle !== 'puff' && cutStyle !== 'raglan' && t < 0.56 && vy > pos[1] - 0.015) {
          // Analytic C1-smooth shoulder-to-deltoid ceiling: transitions straight and smoothly from
          // the shoulder seam down the upper arm with zero shoulder-seam dip or mid-sleeve puff.
          const capClampW = isShortFittedSleeve
            ? (1 - smoothstep(0.40, 0.56, t))
            : (1 - smoothstep(0.28, 0.48, t));
          const roofW = smoothstep(pos[1] - 0.015, pos[1] + 0.018, vy);
          const dxOut = Math.max(0, Math.abs(vx) - shoulderAcromionRx);
          const dSlope = isShortFittedSleeve ? (isMale ? 1.26 : 1.15) : (isCoatSleeve ? 0.54 : 0.62);
          const dCurve = isShortFittedSleeve ? 0.0 : (isCoatSleeve ? 1.6 : 1.5);
          const deltoidCeiling = effectiveOuterRoofY - 0.0006 - dxOut * dSlope - dxOut * dxOut * dCurve;
          if (vy > deltoidCeiling) {
            vy = vy - (vy - deltoidCeiling) * capClampW * roofW;
          }
        }
        if (t < 0.40 && sinT * side < -0.45 && vy < pos[1] - 0.025) {
          const underPushW = (1 - smoothstep(0.18, 0.40, t)) * smoothstep(0.45, 0.85, -sinT * side);
          vy += 0.014 * underPushW;
          vz += 0.024 * underPushW;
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
          const uArm = clamp(traceU + sArm * tracePerpU * 0.86, 0.01, 0.99);
          const vArm = clamp(traceV + sArm * tracePerpV * 0.86, 0.01, 0.99);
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

/**
 * Appends two slender anatomical 3D shoulder straps arching smoothly over the avatar's
 * collarbones/shoulders to anchor sweetheart and camisole dresses cleanly into both front
 * bust-cup peaks and the upper-back bodice rim.
 */
function appendDressShoulderStraps({
  verts,
  uvs,
  frontIndices,
  backIndices,
  isMale = false,
  yFrontAnchor = 1.34,
  yBackAnchor = 1.30,
  layerOffset = 0.010,
  uCenter = 0.5,
  vStrap = 0.80,
  wideStraps = false,
  shoulderUvMask = null,
  vStrapTop = 0.90,
  vStrapBot = 0.78,
  uLeftStrap = null,
  uRightStrap = null,
  yLeftFrontAnchor = null,
  yRightFrontAnchor = null,
  thinStrapVertRanges = null,
  getTorsoSlice = defaultGetTorsoSlice,
} = {}) {
  const nSeg = 16;
  const baseHalfW = wideStraps ? 0.025 : 0.009;
  const thick = wideStraps ? 0.004 : 0.0035;
  const shY = isMale ? 1.474 : 1.392;
  const frontTorso = getTorsoSlice(yFrontAnchor, isMale);
  const backTorso = getTorsoSlice(yBackAnchor, isMale);
  const shTorso = getTorsoSlice(Math.min(1.42, shY - 0.005), isMale);

  const fZ = frontTorso.cz + (frontTorso.rzFront || frontTorso.rz) + layerOffset + 0.003;
  const bZ = backTorso.cz - (backTorso.rzBack || backTorso.rz) - layerOffset - 0.003;
  const sZ = shTorso.cz + 0.003;

  const evalBezier = (p0, p1, p2, p3, t) => {
    const u = 1 - t;
    return [
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
      u * u * u * p0[2] + 3 * u * u * t * p1[2] + 3 * u * t * t * p2[2] + t * t * t * p3[2],
    ];
  };

  // Shoulder humeral-head / upper-deltoid capsule matching `appendArmSleevesToGeometry`
  // so every strap vertex clears the avatar's bare shoulder skin with zero missing patches.
  const armSeg0 = isMale ? [0.142, 1.406, 0.006] : [0.128, 1.340, 0.014];
  const armSeg1 = isMale ? [0.208, 1.382, -0.008] : [0.184, 1.298, 0.008];
  const armRad0 = isMale ? 0.094 : 0.072;
  const armRad1 = isMale ? 0.088 : 0.060;
  const pushOutsideShoulderCapsule = (p, sideSign, minClear) => {
    const ax = sideSign * armSeg0[0], ay = armSeg0[1], az = armSeg0[2];
    const bx = sideSign * armSeg1[0], by = armSeg1[1], bz = armSeg1[2];
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const abLenSq = abx * abx + aby * aby + abz * abz || 1;
    const u = clamp(((p[0] - ax) * abx + (p[1] - ay) * aby + (p[2] - az) * abz) / abLenSq, 0, 1);
    const cx = ax + abx * u, cy = ay + aby * u, cz = az + abz * u;
    const rad = armRad0 + (armRad1 - armRad0) * u;
    const dx = p[0] - cx, dy = p[1] - cy, dz = p[2] - cz;
    const dist = Math.hypot(dx, dy, dz) || 1e-4;
    const req = rad + minClear;
    if (dist < req) {
      const k = req / dist;
      p[0] = cx + dx * k;
      p[1] = cy + dy * k;
      p[2] = cz + dz * k;
    }
  };
  const pushOutsideTorso = (p, minClear) => {
    const sl = getTorsoSlice(clamp(p[1], 0.8, 1.52), isMale);
    const rx = Math.max(0.04, sl.rx + minClear);
    const rz = Math.max(0.04, (p[2] >= sl.cz ? (sl.rzFront || sl.rz) : (sl.rzBack || sl.rz)) + minClear);
    const nx = p[0] / rx;
    const nz = (p[2] - sl.cz) / rz;
    const e = Math.hypot(nx, nz);
    if (e > 1e-4 && e < 1.0) {
      const s = 1.0 / e;
      p[0] *= s;
      p[2] = sl.cz + (p[2] - sl.cz) * s;
    }
  };

  for (const sign of [-1, 1]) {
    if (!wideStraps) {
      // Anatomical contour-hugging thin strap: trace the exact torso ellipse Z at BOTH
      // inner and outer ribbon edges (`pIn.x`, `pOut.x`) and hug the GLB-calibrated
      // shoulder ridge `crestY(|x|)` across the top so there is zero floating gap in
      // front/back, zero submerged edge over the sloped shoulder, and zero twist/curl.
      const thinAbsX = isMale ? 0.095 : 0.084;
      const thinHalfW = 0.010;
      const thinClear = isMale ? 0.005 : 0.007;
      const evalTorsoZAtX = (ax, y, isFront, clr) => {
        const sl = getTorsoSlice(clamp(y, 0.80, isMale ? 1.54 : 1.44), isMale);
        const rx = Math.max(0.04, sl.rx + clr);
        const ratio = Math.min(0.96, ax / rx);
        const rz = (isFront ? (sl.rzFront || sl.rz) : (sl.rzBack || sl.rz)) + clr;
        const zOff = Math.sqrt(Math.max(0, 1 - ratio * ratio)) * rz;
        return isFront ? sl.cz + zOff : sl.cz - zOff;
      };
      const getThinCrestY = (ax) => {
        if (isMale) {
          if (ax <= 0.085) return 1.525;
          if (ax >= 0.115) return 1.512;
          return 1.525 - ((ax - 0.085) / 0.030) * 0.013;
        }
        if (ax <= 0.072) return 1.421;
        if (ax >= 0.120) return 1.402;
        return 1.421 - ((ax - 0.072) / 0.048) * 0.019;
      };
      const buildThinEdgeCurve = (ax) => {
        const cy = getThinCrestY(ax);
        const bClr = thinClear + 0.003;
        const sideFrontAnchor = (sign < 0 ? yLeftFrontAnchor : yRightFrontAnchor) ?? yFrontAnchor;
        const fAnchorY = sideFrontAnchor - 0.006;
        const bAnchorY = yBackAnchor - 0.004;
        const fShoulderY = cy - 0.030;
        const bShoulderY = cy - 0.028;
        const ctrl = [
          [fAnchorY, evalTorsoZAtX(ax, fAnchorY, true, thinClear)],
          [fAnchorY + (fShoulderY - fAnchorY) * 0.55, evalTorsoZAtX(ax, fAnchorY + (fShoulderY - fAnchorY) * 0.55, true, thinClear)],
          [fShoulderY, evalTorsoZAtX(ax, fShoulderY, true, thinClear)],
          [cy - 0.009, 0.029 + thinClear],
          [cy + thinClear + 0.002, isMale ? -0.002 : -0.004],
          [cy - 0.007, -0.028 - thinClear],
          [bShoulderY, evalTorsoZAtX(ax, bShoulderY, false, bClr)],
          [bAnchorY + (bShoulderY - bAnchorY) * 0.5, evalTorsoZAtX(ax, bAnchorY + (bShoulderY - bAnchorY) * 0.5, false, bClr)],
          [bAnchorY, evalTorsoZAtX(ax, bAnchorY, false, thinClear + 0.001)],
        ];
        const sampled = [];
        for (let i = 0; i <= nSeg; i++) {
          const u = (i / nSeg) * (ctrl.length - 1);
          const k = Math.min(ctrl.length - 2, Math.floor(u));
          const f = u - k;
          sampled.push([
            ctrl[k][0] + (ctrl[k + 1][0] - ctrl[k][0]) * f,
            ctrl[k][1] + (ctrl[k + 1][1] - ctrl[k][1]) * f,
          ]);
        }
        const cp = sampled.map((v) => [v[0], v[1]]);
        for (let i = 1; i < nSeg; i++) {
          sampled[i] = [
            0.18 * cp[i - 1][0] + 0.64 * cp[i][0] + 0.18 * cp[i + 1][0],
            0.18 * cp[i - 1][1] + 0.64 * cp[i][1] + 0.18 * cp[i + 1][1],
          ];
        }
        return sampled;
      };

      const innerAx = Math.max(0.050, thinAbsX - thinHalfW);
      const outerAx = thinAbsX + thinHalfW;
      const innerCurve = buildThinEdgeCurve(innerAx);
      const outerCurve = buildThinEdgeCurve(outerAx);
      const detectedStrapU = sign < 0 ? uLeftStrap : uRightStrap;
      const hasDetectedStrapU = Number.isFinite(detectedStrapU);
      const uThin = hasDetectedStrapU ? clamp(detectedStrapU, 0.03, 0.97) : null;
      const baseIdxThin = verts.length / 3;

      for (let i = 0; i <= nSeg; i++) {
        const t = i / nSeg;
        verts.push(
          sign * innerAx, innerCurve[i][0], innerCurve[i][1],
          sign * outerAx, outerCurve[i][0], outerCurve[i][1]
        );
        const uInner = hasDetectedStrapU ? uThin : clamp(uCenter + sign * 0.05, 0.04, 0.96);
        const uOuter = hasDetectedStrapU ? uThin : clamp(uCenter + sign * 0.075, 0.04, 0.96);
        const vEdge = hasDetectedStrapU ? clamp(vStrap, 0.04, 0.98) : clamp(vStrap + (t - 0.5) * 0.04, 0.04, 0.96);
        uvs.push(uInner, vEdge, uOuter, vEdge);
      }
      for (let i = 0; i < nSeg; i++) {
        const keepFrontArch = Number.isFinite(uLeftStrap) && Number.isFinite(uRightStrap);
        const targetIdx = keepFrontArch ? frontIndices : (i < nSeg / 2 ? frontIndices : backIndices);
        const a = baseIdxThin + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = c + 1;
        if (sign > 0) {
          targetIdx.push(a, b, c, b, d, c);
        } else {
          targetIdx.push(a, c, b, b, c, d);
        }
      }
      if (!isMale && Array.isArray(thinStrapVertRanges)) {
        thinStrapVertRanges.push({
          start: baseIdxThin,
          end: verts.length / 3,
          sign,
          thinAbsX,
          thinHalfW,
        });
      }
      continue;
    }

    // Wide embellished cap-shoulder sleeves span from the inner collarbone arch (`pInner`:
    // exposing the neck & trapezius) continuously down to the horizontal armhole hem (`pOuter`:
    // connecting the front and back bodice corners right across the outer upper arm/deltoid)
    // so there are zero exposed shoulder wedges, zero missing patches, and zero pointed corners.
    const p0 = [sign * (isMale ? 0.114 : 0.102), yFrontAnchor - 0.012, fZ - 0.008];
    const p1 = [sign * (isMale ? 0.146 : 0.132), shY + 0.044, fZ * 0.45 + sZ * 0.55];
    const p2 = [sign * (isMale ? 0.152 : 0.138), shY + 0.040, sZ * 0.45 + bZ * 0.55];
    const p3 = [sign * (isMale ? 0.116 : 0.104), yBackAnchor - 0.010, bZ + 0.008];

    // Outer cap-sleeve hem curve running cleanly and horizontally across the lateral deltoid
    // at `yHem` (connecting the front bodice corner `deg ≈ 60` directly to the back corner `deg ≈ 120`
    // along the exact green line, with zero upward arch gap).
    const yHem = isMale ? (yFrontAnchor - 0.025) : (yFrontAnchor - 0.028);
    const o0 = [sign * (isMale ? 0.160 : 0.146), yHem, isMale ? (fZ - 0.018) : (fZ - 0.016)];
    const o1 = [sign * (isMale ? 0.264 : 0.236), yHem, sZ + (fZ - sZ) * 0.46];
    const o2 = [sign * (isMale ? 0.264 : 0.236), yHem, sZ + (bZ - sZ) * 0.46];
    const o3 = [sign * (isMale ? 0.160 : 0.146), yHem, isMale ? (bZ + 0.024) : (bZ + 0.022)];
    const pushOutsideArmXZAtY = (p, sideSign, minClear) => {
      const uArm = clamp((armSeg0[1] - p[1]) / Math.max(1e-4, armSeg0[1] - armSeg1[1]), 0, 1);
      const ax = sideSign * (armSeg0[0] + (armSeg1[0] - armSeg0[0]) * uArm);
      const az = armSeg0[2] + (armSeg1[2] - armSeg0[2]) * uArm;
      const rad = armRad0 + (armRad1 - armRad0) * uArm + minClear;
      const dx = p[0] - ax;
      const dz = p[2] - az;
      const dXZ = Math.hypot(dx, dz) || 1e-4;
      if (dXZ < rad && sideSign * dx >= -0.02) {
        const s = rad / dXZ;
        p[0] = ax + dx * s;
        p[2] = az + dz * s;
      }
    };

    const [uCapMin, uCapMax] = shoulderUvMask
      ? sampleOpaqueUSpan(shoulderUvMask, clamp(vStrapTop - 0.05, 0.45, 0.96), sign < 0 ? 'left_sleeve' : 'right_sleeve')
      : [
          clamp(uCenter + (sign < 0 ? -0.18 : 0.10), 0.04, 0.94),
          clamp(uCenter + (sign < 0 ? -0.10 : 0.18), 0.06, 0.96),
        ];

    const cols = wideStraps ? 7 : 2;
    const gridPts = [];
    const gridUvs = [];

    for (let i = 0; i <= nSeg; i++) {
      const t = i / nSeg;
      const [cx, cy, cz] = evalBezier(p0, p1, p2, p3, t);
      const tNext = Math.min(1, t + 0.02);
      const tPrev = Math.max(0, t - 0.02);
      const pN = evalBezier(p0, p1, p2, p3, tNext);
      const pP = evalBezier(p0, p1, p2, p3, tPrev);
      const ty = pN[1] - pP[1];
      const tz = pN[2] - pP[2];
      const tl = Math.hypot(ty, tz) || 1;
      const ny = tz / tl;
      const nz = -ty / tl;
      const outSign = (ny * (cy - (yFrontAnchor + yBackAnchor) * 0.5) + nz * (cz - sZ)) >= 0 ? 1 : -1;
      const oy = ny * outSign * thick;
      const oz = nz * outSign * thick;

      const clearFade = smoothstep(0.0, 0.16, t) * (1 - smoothstep(0.84, 1.0, t));
      const rowPts = [];
      const rowUvs = [];
      if (wideStraps) {
        const [oxOuter, oyOuter, ozOuter] = evalBezier(o0, o1, o2, o3, t);
        const crestW = Math.sin(t * Math.PI);
        const pInBase = [cx - sign * 0.008 * crestW, cy + oy, cz + oz];
        const pOutBase = [oxOuter, oyOuter, ozOuter];
        const uInner = clamp(sign < 0 ? uCapMax : uCapMin, 0.04, 0.96);
        const uOuter = clamp(sign < 0 ? uCapMin : uCapMax, 0.04, 0.96);
        const vRow = clamp(vStrapTop * (1 - t * 0.75) + vStrapBot * (t * 0.75), 0.12, 0.96);
        for (let k = 0; k < cols; k++) {
          const wFrac = k / (cols - 1);
          // Convex dome bulge over the shoulder joint from inner collarbone arch down to horizontal hem
          const domeArc = Math.sin(wFrac * Math.PI) * (0.014 + 0.018 * crestW);
          const vx = pInBase[0] + (pOutBase[0] - pInBase[0]) * wFrac + sign * domeArc * 0.85;
          const vy = pInBase[1] + (pOutBase[1] - pInBase[1]) * wFrac + domeArc * 0.55;
          const vz = pInBase[2] + (pOutBase[2] - pInBase[2]) * wFrac;
          const pt = [vx, vy, vz];
          if (k === cols - 1) {
            // Keep the bottom cap-sleeve hem strictly horizontal in Y by pushing radially in (X,Z) only
            pushOutsideArmXZAtY(pt, sign, 0.007);
          } else {
            // Guarantee continuous full clearance over the entire upper-arm/deltoid capsule
            pushOutsideShoulderCapsule(pt, sign, 0.007);
          }
          pushOutsideTorso(pt, 0.006);
          rowPts.push(pt);
          rowUvs.push([uInner + (uOuter - uInner) * wFrac, vRow]);
        }
      } else {
        // Keep thin straps strictly straight in X, flat/untwisted, and snug against the shoulder:
        // push only the single centerline point gently outside the torso Z surface (never push
        // pIn/pOut independently against the humeral shoulder capsule, which twists & curls the ribbon).
        const cPt = [cx, cy + oy * 0.45, cz + oz * 0.45];
        if (clearFade > 0.01) {
          const sl = getTorsoSlice(clamp(cPt[1], 0.8, 1.52), isMale);
          const rxSafe = Math.max(0.04, sl.rx + 0.0025 * clearFade);
          const nxRatio = cPt[0] / rxSafe;
          if (Math.abs(nxRatio) < 1.0) {
            const rzHalf = cPt[2] >= sl.cz ? (sl.rzFront || sl.rz) : (sl.rzBack || sl.rz);
            const targetZOff = Math.sqrt(Math.max(0, 1 - nxRatio * nxRatio)) * (rzHalf + 0.0025 * clearFade);
            if (cPt[2] >= sl.cz) {
              cPt[2] = Math.max(cPt[2], sl.cz + targetZOff);
            } else {
              cPt[2] = Math.min(cPt[2], sl.cz - targetZOff);
            }
          }
        }
        const pIn = [cPt[0] - sign * baseHalfW, cPt[1], cPt[2]];
        const pOut = [cPt[0] + sign * baseHalfW, cPt[1], cPt[2]];
        rowPts.push(pIn, pOut);
        const detectedStrapU = sign < 0 ? uLeftStrap : uRightStrap;
        const hasDetectedStrapU = Number.isFinite(detectedStrapU);
        const uInner = hasDetectedStrapU
          ? clamp(detectedStrapU, 0.03, 0.97)
          : clamp(uCenter + sign * 0.05, 0.04, 0.96);
        const uOuter = hasDetectedStrapU
          ? clamp(detectedStrapU, 0.03, 0.97)
          : clamp(uCenter + sign * 0.075, 0.04, 0.96);
        rowUvs.push(
          [uInner, hasDetectedStrapU ? clamp(vStrap, 0.04, 0.98) : clamp(vStrap + (t - 0.5) * 0.04, 0.04, 0.96)],
          [uOuter, hasDetectedStrapU ? clamp(vStrap, 0.04, 0.98) : clamp(vStrap + (t - 0.5) * 0.04, 0.04, 0.96)]
        );
      }
      gridPts.push(rowPts);
      gridUvs.push(rowUvs);
    }

    // 2-pass smooth along arch parameter t (endpoints stay welded into bodice) for silky curvature
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < cols; k++) {
        const smoothed = gridPts.map((row) => [row[k][0], row[k][1], row[k][2]]);
        for (let i = 1; i < nSeg; i++) {
          for (let d = 0; d < 3; d++) {
            smoothed[i][d] = 0.25 * gridPts[i - 1][k][d] + 0.50 * gridPts[i][k][d] + 0.25 * gridPts[i + 1][k][d];
          }
          if (wideStraps) {
            if (k === cols - 1) {
              pushOutsideArmXZAtY(smoothed[i], sign, 0.007);
            } else {
              pushOutsideShoulderCapsule(smoothed[i], sign, 0.007);
            }
          }
        }
        for (let i = 1; i < nSeg; i++) {
          gridPts[i][k] = smoothed[i];
        }
      }
    }

    const baseIdx = verts.length / 3;
    for (let i = 0; i <= nSeg; i++) {
      for (let k = 0; k < cols; k++) {
        verts.push(gridPts[i][k][0], gridPts[i][k][1], gridPts[i][k][2]);
        uvs.push(gridUvs[i][k][0], gridUvs[i][k][1]);
      }
    }

    for (let i = 0; i < nSeg; i++) {
      // Keep wide embellished cap straps and photo-sampled thin straps on the front photo material
      // throughout the entire arch so there is zero color seam halfway over the shoulder.
      const keepFrontArch = wideStraps || (Number.isFinite(uLeftStrap) && Number.isFinite(uRightStrap));
      const targetIdx = keepFrontArch ? frontIndices : (i < nSeg / 2 ? frontIndices : backIndices);
      for (let k = 0; k < cols - 1; k++) {
        const a = baseIdx + i * cols + k;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        if (sign > 0) {
          targetIdx.push(a, b, c, b, d, c);
        } else {
          targetIdx.push(a, c, b, b, c, d);
        }
      }
    }
  }
}

/**
 * Detects a pair of narrow vertical shoulder straps rising above a bustier/sweetheart/straight
 * dress bodice directly from `shellMask.runsByRow`, returning the bodice cup top UV coordinate
 * (`vBodiceTop`) and strap UV sample height (`vStrapSample`) so:
 *  - Strapped dresses missing `"straps"` in text/metadata still render slender 3D straps
 *  - The empty sky/gap between the straps never wraps onto the chest above the bodice cups
 *  - True strapless tube dresses (zero upper vertical strap pair) and wide embellished cap
 *    sleeves (Burgundy Gown) remain untouched.
 */
function detectDualShoulderStrapsFromMask(shellMask) {
  if (!shellMask || !Array.isArray(shellMask.runsByRow) || shellMask.runsByRow.length < 10) {
    return null;
  }
  const nxM = Math.max(1, shellMask.nx || 40);
  const nyM = Math.max(1, shellMask.ny || shellMask.runsByRow.length - 1);
  const maxScanRow = Math.min(shellMask.runsByRow.length - 2, Math.floor(nyM * 0.28));

  // Estimate reference bodice width & center from upper-mid rows (22%..42% height)
  const refSpans = [];
  const refCenters = [];
  const rRef0 = Math.max(0, Math.floor(nyM * 0.22));
  const rRef1 = Math.min(shellMask.runsByRow.length - 1, Math.ceil(nyM * 0.42));
  for (let r = rRef0; r <= rRef1; r++) {
    const runs = shellMask.runsByRow[r];
    if (!runs || !runs.length) continue;
    const mn = runs[0][0];
    const mx = runs[runs.length - 1][1];
    const span = mx - mn;
    if (span >= nxM * 0.16) {
      refSpans.push(span);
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
  let firstStrapRow = -1;
  let lastStrapRow = -1;
  const leftCenters = [];
  const rightCenters = [];

  for (let r = 0; r <= maxScanRow; r++) {
    const runs = shellMask.runsByRow[r];
    if (!runs || !runs.length) continue;
    if (runs.length === 2) {
      const lRun = runs[0];
      const rRun = runs[1];
      const lW = lRun[1] - lRun[0];
      const rW = rRun[1] - rRun[0];
      const gap = rRun[0] - lRun[1];
      if (lW > 0 && rW > 0 && lW <= maxStrapW && rW <= maxStrapW && gap >= minCenterGap) {
        if (firstStrapRow < 0) firstStrapRow = r;
        lastStrapRow = r;
        dualStrapRows++;
        leftCenters.push(0.5 * (lRun[0] + lRun[1]) / nxM);
        rightCenters.push(0.5 * (rRun[0] + rRun[1]) / nxM);
        continue;
      }
    }
    // Handle SegFormer-clipped thin straps where one shoulder strap is shorter than the other
    // (1 narrow off-center run above the bodice cups before the solid bodice begins).
    if (runs.length === 1) {
      const sRun = runs[0];
      const sW = sRun[1] - sRun[0];
      const sCenter = 0.5 * (sRun[0] + sRun[1]);
      const offCenter = Math.abs(sCenter - bodiceCenterPx);
      if (sW > 0 && sW <= maxStrapW && offCenter >= bodiceRefSpan * 0.20) {
        if (firstStrapRow < 0) firstStrapRow = r;
        lastStrapRow = r;
        singleEdgeStrapRows++;
        if (sCenter < bodiceCenterPx) {
          leftCenters.push(sCenter / nxM);
        } else {
          rightCenters.push(sCenter / nxM);
        }
        continue;
      }
    }
    // Accept >= 2 dual-strap rows OR >= 1 dual-strap row + >= 2 single outer-edge strap rows
    // (OR >= 4 single outer-edge strap rows when SegFormer clipped the opposite strap entirely).
    const hasEnoughStrapEvidence =
      dualStrapRows >= 2 ||
      (dualStrapRows >= 1 && singleEdgeStrapRows >= 2) ||
      singleEdgeStrapRows >= 4;
    if (hasEnoughStrapEvidence && r > lastStrapRow) {
      let maxRunSpan = 0;
      for (const [a, b] of runs) maxRunSpan = Math.max(maxRunSpan, b - a);
      if (maxRunSpan >= bodiceRefSpan * 0.45) {
        const vBodiceTop = clamp(1 - (r + 0.5) / nyM, 0.70, 0.96);
        const midStrapRow = 0.5 * (firstStrapRow + lastStrapRow);
        const vStrapSample = clamp(1 - (midStrapRow + 0.5) / nyM, 0.76, 0.98);
        const uLeftRaw = leftCenters.length
          ? leftCenters[Math.floor(leftCenters.length * 0.5)]
          : (rightCenters.length ? clamp(1 - rightCenters[Math.floor(rightCenters.length * 0.5)], 0.04, 0.96) : null);
        const uRightRaw = rightCenters.length
          ? rightCenters[Math.floor(rightCenters.length * 0.5)]
          : (leftCenters.length ? clamp(1 - leftCenters[Math.floor(leftCenters.length * 0.5)], 0.04, 0.96) : null);
        // Sample both straps from the side with MORE intact opaque strap rows so a SegFormer-clipped
        // short strap never samples maroon/floral background inpaint above the clipped edge.
        const useLeftPrimary = leftCenters.length > rightCenters.length;
        const primaryU = useLeftPrimary ? uLeftRaw : uRightRaw;
        return {
          hasDualStraps: true,
          firstStrapRow,
          bodiceStartRow: r,
          vBodiceTop,
          vStrapSample,
          uLeftStrap: primaryU,
          uRightStrap: primaryU,
        };
      }
    }
  }
  return null;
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

  const lowerText = `${garmentText} ${garment?.title || ''} ${garment?.name || ''} ${garment?.caption || ''} ${garment?.sub_category || ''} ${garment?.item_type || ''} ${garment?.neckline || ''} ${garment?.cut || ''} ${garment?.fit || ''}`.replace(/\u00a0/g, ' ').toLowerCase();

  const ga = garment?.garment_anatomy || garment?.rawItem?.garment_anatomy || null;
  const gaStrapStyle = String(ga?.strap_style || '').toLowerCase().trim();
  const isKurta = hasUnicodeTerm(lowerText, RE_KURTA_ARCHETYPE);
  const isRobe = hasUnicodeTerm(lowerText, RE_ROBE_ARCHETYPE);
  const isSleevedCultural = hasUnicodeTerm(lowerText, RE_SLEEVED_CULTURAL_ARCHETYPE);
  const isArchetypeLongSleeve = isKurta || isRobe || isSleevedCultural;
  const anatomyDressSleeve = resolveSleeveFactorFromAnatomy(garment);

  // Detect explicit shoulder straps from caption/title/anatomy OR dual narrow vertical strap runs in shellMask
  const maskStrapInfo = !isArchetypeLongSleeve ? detectDualShoulderStrapsFromMask(shellMask) : null;
  const hasExplicitStrapStyle = ['spaghetti', 'thin', 'wide', 'cap', 'halter', 'one_shoulder'].includes(gaStrapStyle);
  const hasExplicitStrapText = hasUnicodeTerm(
    lowerText,
    /\b(?:spaghetti\s*straps?|thin\s*straps?|adjustable\s*straps?|wide\s*straps?|shoulder\s*straps?|straps?)\b|כתפיות/iu
  );
  const hasThinOrDualStraps = Boolean(
    hasExplicitStrapText ||
    ['spaghetti', 'thin', 'wide'].includes(gaStrapStyle) ||
    (maskStrapInfo?.hasDualStraps && gaStrapStyle !== 'strapless' && gaStrapStyle !== 'cap')
  );

  // Resolve neckline cut (explicit sweetheart / off_shoulder / sleeves / straps take priority so
  // embellished sweetheart, strapped bustier, or off-the-shoulder gowns NEVER collapse to flat strapless tubes)
  const isSweetheart =
    hasUnicodeTerm(lowerText, RE_SWEETHEART_CUT) ||
    necklineStyle === 'sweetheart' ||
    ga?.neckline === 'sweetheart' ||
    Boolean(profile?.isSweetheartFromMask);
  const isOffShoulder =
    hasUnicodeTerm(lowerText, RE_OFF_SHOULDER_CUT) ||
    necklineStyle === 'off_shoulder' ||
    ga?.neckline === 'off_shoulder';
  const hasExplicitSleevesOrStraps =
    hasUnicodeTerm(lowerText, /\b(?:cap\s*sleeves?|short\s*sleeves?|long\s*sleeves?|straps?|spaghetti\s*straps?|off[-\s]*(?:the[-\s]*)?shoulder|sleeves?)\b|שרוול|כתפיות/iu) ||
    hasExplicitStrapStyle ||
    hasThinOrDualStraps ||
    (anatomyDressSleeve != null && anatomyDressSleeve > 0.05) ||
    (hasSleeves && sleeveFactor > 0.05) ||
    Boolean(profile?.sleeveFromMask);
  const isExplicitStraplessWord = hasUnicodeTerm(lowerText, RE_DRESS_STRAPLESS) || gaStrapStyle === 'strapless';
  const isExplicitStrapless = isExplicitStraplessWord && !isOffShoulder && !hasExplicitSleevesOrStraps;
  const isHalter = hasUnicodeTerm(lowerText, RE_DRESS_HALTER);
  const isVNeck = hasUnicodeTerm(lowerText, RE_DRESS_VNECK);
  const isSquareNeck = hasUnicodeTerm(lowerText, RE_DRESS_SQUARE);
  const isScoopNeck = hasUnicodeTerm(lowerText, RE_DRESS_SCOOP);
  const isHighNeck = hasUnicodeTerm(lowerText, RE_DRESS_HIGH_NECK);

  const explicitTextNeck = detectExplicitNecklineStyleFromText(lowerText);
  const isBoatNeck =
    explicitTextNeck === 'boat_neck' ||
    necklineStyle === 'boat_neck' ||
    ga?.neckline === 'boat_neck';
  const hasExplicitPassedNeck = Boolean(
    necklineStyle &&
    necklineStyle !== 'standard' &&
    !(necklineStyle === 'crew_neck' && !explicitTextNeck && !ga?.neckline)
  );

  const maskNeckAllowed = profile?.necklineFromMask &&
    !(profile.necklineFromMask === 'strapless' && (isArchetypeLongSleeve || isSweetheart || isOffShoulder || hasExplicitSleevesOrStraps));

  let resolvedNeck = hasExplicitPassedNeck ? necklineStyle : 'crew_neck';
  if (isOffShoulder) resolvedNeck = isSweetheart ? 'off_shoulder_sweetheart' : 'off_shoulder';
  else if (isSweetheart) resolvedNeck = 'sweetheart';
  else if (isExplicitStrapless) resolvedNeck = 'strapless';
  else if (profile?.isOneShoulder || hasUnicodeTerm(lowerText, RE_ONE_SHOULDER)) resolvedNeck = 'one_shoulder';
  else if (isHalter) resolvedNeck = 'halter';
  else if (isVNeck) resolvedNeck = 'v_neck';
  else if (isSquareNeck) resolvedNeck = 'square';
  else if (isScoopNeck) resolvedNeck = 'scoop';
  else if (isBoatNeck) resolvedNeck = 'boat_neck';
  else if (isHighNeck) resolvedNeck = 'high_neck';
  else if (ga?.neckline && !(ga.neckline === 'strapless' && hasThinOrDualStraps)) resolvedNeck = ga.neckline === 'collared' ? (isRobe ? 'v_neck' : 'crew_neck') : ga.neckline;
  else if (hasExplicitPassedNeck) resolvedNeck = necklineStyle;
  else if (maskStrapInfo?.hasDualStraps) resolvedNeck = 'sweetheart';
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

  const isBareStrapless = resolvedNeck === 'strapless';
  const isStrapless = isBareStrapless || (resolvedNeck === 'sweetheart' && isExplicitStraplessWord && !hasExplicitSleevesOrStraps);
  const isOffShoulderNeck = resolvedNeck === 'off_shoulder' || resolvedNeck === 'off_shoulder_sweetheart';
  const isFormalSculptedCut =
    hasUnicodeTerm(lowerText, RE_BALLGOWN_CUT) ||
    hasUnicodeTerm(lowerText, RE_MERMAID_CUT) ||
    hasUnicodeTerm(lowerText, RE_FIT_AND_FLARE_CUT) ||
    /\bgown\b|שמלת\s*נשף|שמלת\s*ערב/iu.test(lowerText) ||
    /\bv[-\s]?back|open\s*back|גב\s*פתוח/iu.test(lowerText);
  // Women's everyday sweetheart/bustier dresses (never male, never Burgundy Gown/formal):
  // keep the bra-cup top rim at the true bustier line (~1.320 peaks, ~1.296 horizontal underarm back)
  // so no fake floral/black band floats above the cups or cuts off at the armpits.
  const isSoftBustierDress =
    !isMale &&
    !isStrapless &&
    !isOffShoulderNeck &&
    resolvedNeck === 'sweetheart' &&
    !isFormalSculptedCut;
  const yShoulderBase = isMale ? 1.474 : 1.392;
  const minMandarinTop = isMale ? 1.522 : 1.442;
  let effYTop = Number.isFinite(yTop)
    ? (isStrapless ? Math.min(yTop, isMale ? 1.33 : 1.29) : isOffShoulderNeck ? Math.min(yTop, isMale ? 1.405 : 1.355) : isSoftBustierDress ? Math.min(yTop, 1.320) : (resolvedNeck === 'sweetheart' ? Math.min(yTop, isMale ? 1.385 : 1.345) : yTop))
    : (isStrapless
        ? (isMale ? 1.33 : 1.29)
        : isOffShoulderNeck
          ? (isMale ? 1.405 : 1.355)
          : isSoftBustierDress
            ? 1.320
            : resolvedNeck === 'sweetheart'
              ? (isMale ? 1.385 : 1.345)
              : (isHighNeck ? yShoulderBase + 0.052 : yShoulderBase + 0.033));
  if (!isStrapless && isKurta && (resolvedNeck === 'crew_neck' || resolvedNeck === 'high_neck')) {
    effYTop = Math.max(effYTop, minMandarinTop);
  }
  const effYBottom = Number.isFinite(yBottom) ? yBottom : lengthInfo.yBottom;

  // Determine lower skirt archetype from explicit prop / keywords / photo / anatomy + fitProfile
  const explicitDressShape = silhouetteShape ? resolveAnatomySilhouetteShape(garment, silhouetteShape, { isBottom: false }) : null;
  const anatomyDressShape = resolveAnatomySilhouetteShape(garment, null, { isBottom: false });
  const isBallGownText =
    hasUnicodeTerm(lowerText, RE_BALLGOWN_CUT) ||
    (!isArchetypeLongSleeve &&
      !/\b(?:mermaid|fishtail|trumpet|empire|bodycon|pencil|sheath|column|shift|slip|shirt|t[-\s]?shirt|mini)\b/iu.test(lowerText) &&
      /\bgown\b|שמלת\s*נשף|שמלת\s*ערב/iu.test(lowerText) &&
      ((profile?.hemToHip || 1.25) >= 1.30 || fitProfile?.fit === 'flared' || ga?.silhouette_shape === 'flared' || profile?.skirtShape === 'aline' || profile?.skirtShape === 'ballgown'));
  let shape = explicitDressShape || profile?.skirtShape || 'straight';
  if (isBallGownText && (!explicitDressShape || explicitDressShape === 'aline' || explicitDressShape === 'flared' || explicitDressShape === 'straight')) {
    shape = 'ballgown';
  } else if (!explicitDressShape) {
    if (isBallGownText) shape = 'ballgown';
    else if (hasUnicodeTerm(lowerText, RE_MERMAID_CUT)) shape = 'mermaid';
    else if (hasUnicodeTerm(lowerText, RE_EMPIRE_CUT)) shape = 'empire';
    else if (hasUnicodeTerm(lowerText, RE_FIT_AND_FLARE_CUT)) shape = 'fit_and_flare';
    else if (hasUnicodeTerm(lowerText, RE_BODYCON_CUT)) shape = 'bodycon';
    else if (hasUnicodeTerm(lowerText, RE_SHIFT_CUT)) shape = 'shift';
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
  if (isArchetypeLongSleeve && (shape === 'pencil' || shape === 'bodycon') && !explicitDressShape && !hasUnicodeTerm(lowerText, RE_PENCIL_CUT) && !hasUnicodeTerm(lowerText, RE_BODYCON_CUT)) {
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
  let effSleeveCutStyle = resolveNormalizedSleeveCutStyle(sleeveCutStyle, garment);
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
  const needsSweetheartStraps =
    !isStrapless &&
    !isOffShoulderNeck &&
    !isHalter &&
    resolvedNeck !== 'one_shoulder' &&
    !isArchetypeLongSleeve &&
    (resolvedNeck === 'sweetheart' || (hasThinOrDualStraps && effSleeveFactor < 0.35));
  // Suppress bulky horizontal arm-tube cap sleeves on sweetheart/dual-strap dresses unless the garment
  // genuinely has short/3-4/long sleeves (>= 0.35) or is off-the-shoulder.
  if (needsSweetheartStraps && effSleeveFactor < 0.35) {
    effSleeveFactor = 0;
  }
  if (isOffShoulderNeck && effSleeveFactor <= 0.05) {
    effSleeveFactor = 0.22;
    effSleeveCutStyle = 'cap';
  }
  const isExplicitCapText =
    /\bcap\s*sleeves?\b|שרוול(?:י|ים)?\s*כובע|שרוול(?:י|ים)?\s*קאפ/iu.test(lowerText) ||
    ga?.sleeve_length === 'cap' ||
    gaStrapStyle === 'cap';
  const isWideEmbellishedStraps = Boolean(
    needsSweetheartStraps &&
    (isExplicitCapText ||
      gaStrapStyle === 'wide' ||
      profile?.sleeveFromMask?.type === 'cap' ||
      /\b(?:embellish(?:ed|ment)?|embroider(?:ed|y)?|lace|beaded|sequin(?:ed)?|rhinestone|flutter)\b|רקמה|תחרה|משובצת/iu.test(lowerText)) &&
    !/\bspaghetti\b/iu.test(lowerText) &&
    gaStrapStyle !== 'spaghetti' &&
    gaStrapStyle !== 'thin'
  );
  if (
    (!effSleeveCutStyle || effSleeveCutStyle === 'standard') &&
    !needsSweetheartStraps &&
    effSleeveFactor > 0.05 &&
    effSleeveFactor <= 0.28 &&
    (profile?.sleeveFromMask?.type === 'cap' || isExplicitCapText || effSleeveFactor <= 0.22)
  ) {
    effSleeveCutStyle = 'cap';
  }
  const effHasSleeves = !isStrapless && resolvedNeck !== 'halter' && effSleeveFactor > 0.05;

  const ny = 34;
  const nx = 40;
  const yWaist = isMale ? 1.08 : 1.05;
  const yEmpire = isMale ? 1.22 : 1.18;
  const yHip = isMale ? 0.90 : 0.88;
  const isFittedBodiceCut = !isMale && (shape === 'ballgown' || shape === 'mermaid' || shape === 'fit_and_flare');
  const bodiceEase = isFittedBodiceCut ? Math.min(layerOffset, 0.0055) : layerOffset;
  const waistTorso = getTorsoSlice(yWaist, isMale);
  const waistRefRx = waistTorso.rx + bodiceEase;
  const waistRefRzF = (waistTorso.rzFront || waistTorso.rz) + bodiceEase;
  const waistRefRzB = (waistTorso.rzBack || waistTorso.rz) + bodiceEase;
  const hipTorso = getTorsoSlice(yHip, isMale);
  const crotchTorso = getTorsoSlice(isMale ? 0.86 : 0.82, isMale);
  const hipRefRx = Math.max(hipTorso.rx, crotchTorso.rx) + layerOffset;
  const chestRefRx = getTorsoSlice(isMale ? 1.30 : 1.24, isMale).rx + layerOffset;
  const hipBackZ = hipTorso.cz - (hipTorso.rzBack || hipTorso.rz) - layerOffset - 0.010;
  const hipFrontZ = hipTorso.cz + (hipTorso.rzFront || hipTorso.rz) + layerOffset;

  const yDressShoulder = isMale ? 1.460 : 1.395;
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
  const isEmbellishedSweetheartGown = Boolean(
    (resolvedNeck === 'sweetheart' || shape === 'ballgown') &&
    /\b(?:embellish(?:ed|ment)?|embroider(?:ed|y)?|lace|beaded|sequin(?:ed)?|rhinestone|gown)\b/iu.test(lowerText)
  );
  const useSideTile =
    useFabricTile &&
    fabricTileInfo.applyToSides !== false &&
    !isEmbellishedSweetheartGown &&
    !(isSoftBustierDress && maskStrapInfo?.hasDualStraps) &&
    !(topUvLayout?.isColorBlockedSleeves && !fabricTileInfo.isPatterned && !topUvLayout?.hasHangingSleeves);
  const isUniformPatternedSleeves = Boolean(
    fabricTileInfo?.isPatterned && !topUvLayout?.isColorBlockedSleeves
  );
  const useSleeveTile = Boolean(
    useFabricTile &&
    fabricTileInfo.applyToSleeves !== false &&
    (isUniformPatternedSleeves || !hasSpecialSleeves)
  );
  const [rawDressVTop, dressVBot] = resolveTorsoVRange(topUvLayout, 0.98, 0.04);
  const dressOpeningShape = topUvLayout?.interiorOpening?.openingShape || null;
  const isOpenCutDressInterior =
    resolvedNeck === 'v_neck' ||
    resolvedNeck === 'scoop' ||
    resolvedNeck === 'square' ||
    dressOpeningShape === 'v_neck' ||
    dressOpeningShape === 'scoop' ||
    dressOpeningShape === 'square';
  const dressInteriorRimV =
    !isOpenCutDressInterior &&
    topUvLayout?.interiorOpening?.hasInteriorOpening &&
    Number.isFinite(topUvLayout.interiorOpening.vFrontCollarRim)
      ? clamp(topUvLayout.interiorOpening.vFrontCollarRim, 0.66, 0.96)
      : null;
  let dressVTop = dressInteriorRimV !== null ? Math.min(rawDressVTop, dressInteriorRimV) : rawDressVTop;
  // Preserve the topmost bodice/embroidered lace pixels on sweetheart, off-shoulder & ball gown cuts
  // when shellMask reveals opaque pixels higher than the computed torso V-top.
  let bodiceMaskCenterU = 0.5;
  if (shellMask && Array.isArray(shellMask.runsByRow) && shellMask.runsByRow.length) {
    const nxM = Math.max(1, shellMask.nx || 40);
    const nyM = Math.max(1, shellMask.ny || shellMask.runsByRow.length - 1);
    let firstOpRow = -1;
    const minSpanPx = Math.max(1, nxM * 0.04);
    for (let r = 0; r < shellMask.runsByRow.length; r++) {
      const runs = shellMask.runsByRow[r];
      if (!runs || !runs.length) continue;
      let totalSpan = 0;
      for (const [a, b] of runs) totalSpan += Math.max(0, b - a);
      if (totalSpan >= minSpanPx) {
        firstOpRow = r;
        break;
      }
    }
    const useDualStrapBodiceTop = Boolean(maskStrapInfo?.hasDualStraps && !isWideEmbellishedStraps);
    if (useDualStrapBodiceTop) {
      // Anchor dressVTop at the actual bustier cup top (below the empty inter-strap gap)
      // so background-filled strap gaps never wrap onto the chest above the cups.
      dressVTop = Math.min(rawDressVTop, maskStrapInfo.vBodiceTop);
    } else if (firstOpRow >= 0 && (!dressInteriorRimV || resolvedNeck === 'sweetheart' || isOffShoulderNeck || shape === 'ballgown')) {
      const vMaskTop = 1 - (firstOpRow + 0.5) / nyM;
      dressVTop = Math.max(dressVTop, clamp(vMaskTop - 0.008, 0.88, 0.985));
    }
    // Compute upper bodice horizontal center (10%..30% rows) so off-center bodices above
    // asymmetrical billowing trains align cleanly.
    const r0 = Math.max(0, Math.floor(nyM * 0.10));
    const r1 = Math.min(shellMask.runsByRow.length - 1, Math.ceil(nyM * 0.30));
    const centers = [];
    for (let r = r0; r <= r1; r++) {
      const runs = shellMask.runsByRow[r];
      if (!runs || !runs.length) continue;
      const mn = runs[0][0];
      const mx = runs[runs.length - 1][1];
      if (mx - mn >= minSpanPx) centers.push(0.5 * (mn + mx) / nxM);
    }
    if (centers.length) {
      centers.sort((a, b) => a - b);
      bodiceMaskCenterU = clamp(centers[Math.floor(centers.length * 0.5)], 0.25, 0.75);
    }
  }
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
    let cz = minEnv.cz;

    if ((isFittedBodiceCut || isSoftBustierDress) && yBase >= yWaist) {
      // Close-fitting upper bodice & cinched waist on structured evening/ball gowns before waist flare
      const upperWaistW = smoothstep(yWaist, yWaist + 0.06, yBase);
      const tEase = Math.min(layerOffset, 0.0055 + 0.002 * upperWaistW);
      targetRx = Math.max(torso.rx + 0.0035, torso.rx + tEase);
      targetRzF = Math.max((torso.rzFront || torso.rz) + 0.0035, (torso.rzFront || torso.rz) + tEase);
      targetRzB = Math.max((torso.rzBack || torso.rz) + 0.0035, (torso.rzBack || torso.rz) + tEase);
    }

    if (shape === 'ballgown' && yBase < yWaist) {
      // Dramatic bell/dome ball gown flare starting right below the fitted waist
      // (convex bell curve + balanced 3D Z sweep so front & side views read as an authentic ball gown)
      const tSkirt = clamp((yWaist - yBase) / Math.max(0.12, yWaist - effYBottom), 0, 1);
      const photoHemMult = profile ? clamp(profile.hemToHip, 2.58, 3.05) : 2.75;
      const flareT = 0.60 * Math.pow(tSkirt, 0.65) + 0.40 * tSkirt;
      const maxSkirtRx = hipRefRx * photoHemMult;
      targetRx = Math.max(minEnv.rx, waistRefRx + (maxSkirtRx - waistRefRx) * flareT);
      const radialExcess = Math.max(0, targetRx - waistRefRx);
      targetRzF = Math.max(minEnv.rzFront, waistRefRzF + radialExcess * 0.88);
      targetRzB = Math.max(minEnv.rzBack, waistRefRzB + radialExcess * 0.96);
    } else if ((shape === 'aline' || shape === 'fit_and_flare') && yBase < yWaist) {
      const tSkirt = clamp((yWaist - yBase) / Math.max(0.12, yWaist - effYBottom), 0, 1);
      const isFitFlare = shape === 'fit_and_flare';
      const defaultHemMult = isFitFlare ? 1.65 : 1.48;
      const photoHemMult = profile ? clamp(profile.hemToHip, isFitFlare ? 1.42 : 1.28, isFitFlare ? 1.95 : 1.72) : defaultHemMult;
      const flarePow = isFitFlare ? 0.80 : 0.96;
      const maxSkirtRx = hipRefRx * photoHemMult;
      targetRx = Math.max(minEnv.rx, waistRefRx + (maxSkirtRx - waistRefRx) * Math.pow(tSkirt, flarePow));
      const radialExcess = Math.max(0, targetRx - minEnv.rx);
      const zGain = isFitFlare ? 0.74 : 0.66;
      targetRzF = Math.max(minEnv.rzFront, minEnv.rzFront + radialExcess * zGain);
      targetRzB = Math.max(minEnv.rzBack, minEnv.rzBack + radialExcess * (zGain + 0.04));
    } else if (shape === 'empire' && yBase < yEmpire) {
      const tEmpire = clamp((yEmpire - yBase) / Math.max(0.12, yEmpire - effYBottom), 0, 1);
      const empireTorso = getTorsoSlice(yEmpire, isMale);
      const empireStartRx = empireTorso.rx + layerOffset;
      const photoHemMult = profile ? clamp(profile.hemToHip, 1.32, 1.85) : 1.52;
      const maxSkirtRx = hipRefRx * photoHemMult;
      targetRx = Math.max(minEnv.rx, empireStartRx + (maxSkirtRx - empireStartRx) * Math.pow(tEmpire, 0.92));
      const radialExcess = Math.max(0, targetRx - minEnv.rx);
      targetRzF = Math.max(minEnv.rzFront, (empireTorso.rzFront || empireTorso.rz) + layerOffset + radialExcess * 0.56);
      targetRzB = Math.max(minEnv.rzBack, (empireTorso.rzBack || empireTorso.rz) + layerOffset + radialExcess * 0.60);
    } else if (yBase < yHip) {
      const belowHipNorm = clamp((yHip - yBase) / Math.max(0.08, yHip - effYBottom), 0, 1);
      let shapeMult = 1.0;
      if (shape === 'pencil' || shape === 'bodycon') {
        shapeMult = shape === 'bodycon' ? (1.0 - 0.22 * belowHipNorm) : (1.0 - 0.08 * belowHipNorm);
      } else if (shape === 'mermaid') {
        if (belowHipNorm <= 0.58) {
          shapeMult = 1.0 - 0.14 * smoothstep(0.0, 0.58, belowHipNorm);
        } else {
          const flareT = smoothstep(0.58, 1.0, belowHipNorm);
          const photoHemMult = profile ? clamp(profile.hemToHip, 1.38, 1.95) : 1.58;
          shapeMult = 0.86 + (photoHemMult - 0.86) * Math.pow(flareT, 1.10);
        }
      } else if (shape === 'shift') {
        const chestStart = Math.max(hipRefRx * 0.98, chestRefRx);
        targetRx = Math.max(minEnv.rx, chestStart + 0.025 * belowHipNorm);
        const radialExcess = Math.max(0, targetRx - minEnv.rx);
        targetRzF = minEnv.rzFront + radialExcess * 0.45;
        targetRzB = minEnv.rzBack + radialExcess * 0.48;
      } else if (shape === 'wrap') {
        const photoHemMult = profile ? clamp(profile.hemToHip, 1.18, 1.55) : 1.32;
        shapeMult = 1.0 + (photoHemMult - 1.0) * Math.pow(belowHipNorm, 0.95);
      } else {
        // Straight / column cut obeys gravity: hangs straight/relaxed downward from the hip envelope
        // (NEVER pinches inward below the hip like a pencil skirt)
        const baseStraight = 1.02 + 0.05 * belowHipNorm;
        const photoMult = profile ? clamp(sampleProfileCurve(profile.widthByV, vNorm), 1.00, 1.24) : baseStraight;
        shapeMult = Math.max(baseStraight, baseStraight * 0.55 + photoMult * 0.45);
      }

      if (shape !== 'shift') {
        if (profile && shape !== 'pencil' && shape !== 'bodycon' && shape !== 'mermaid' && shape !== 'straight') {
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
        } else if (shape === 'mermaid') {
          targetRzF = minEnv.rzFront + radialExcess * 0.72;
          targetRzB = minEnv.rzBack + radialExcess * 0.76;
        } else {
          targetRzF = minEnv.rzFront + radialExcess * 0.58;
          targetRzB = minEnv.rzBack + radialExcess * 0.58;
        }
      }
    } else if (yBase >= yWaist) {
      const yNeckLine = effHasSleeves ? yDressShoulder : (isMale ? 1.465 : 1.402);
      const yBustSmooth = isMale ? 1.26 : 1.21;
      const tChestBlend = smoothstep(yWaist, yBustSmooth, yBase);
      const isFittedBodice =
        shape === 'pencil' ||
        shape === 'bodycon' ||
        shape === 'ballgown' ||
        shape === 'fit_and_flare' ||
        shape === 'mermaid' ||
        shape === 'aline' ||
        fitProfile?.fit === 'slim' ||
        effSleeveCutStyle === 'cap';
      const straightWaistFloor = isRelaxedStraightDrape
        ? Math.max(torso.rx + layerOffset + 0.012, Math.min(chestRefRx, hipRefRx) * 0.91)
        : shape === 'shift'
          ? Math.max(torso.rx + layerOffset + 0.016, chestRefRx * 0.96)
          : (torso.rx + (isFittedBodice ? Math.max(0.008, layerOffset) : layerOffset));
      const waistRx = isRelaxedStraightDrape
        ? Math.max(minEnv.rx, straightWaistFloor)
        : Math.min(targetRx, straightWaistFloor);
      if (isStrapless) {
        const chestRx = (isMale ? 0.170 : 0.156) + layerOffset;
        targetRx = waistRx * (1 - tChestBlend) + Math.min(targetRx, chestRx) * tChestBlend;
      } else if (isOffShoulderNeck) {
        const chestRx = Math.max(torso.rx + layerOffset, (isMale ? 0.174 : 0.160) + layerOffset);
        targetRx = waistRx * (1 - tChestBlend) + chestRx * tChestBlend;
      } else if (yBase >= yNeckLine) {
        const anatRing = sampleAnatomicalNeckRing(Math.max(yNeckLine, yBase), 0.5 * Math.PI, isMale, layerOffset);
        const tCollar = smoothstep(yNeckLine, effYTop, yBase);
        const isClosedKurtaCollar = isKurta && (resolvedNeck === 'crew_neck' || resolvedNeck === 'high_neck');
        const dressNeckRxBoost = resolvedNeck === 'boat_neck'
          ? (isMale ? 0.028 : 0.030)
          : resolvedNeck === 'scoop' || resolvedNeck === 'square'
            ? 0.020
            : resolvedNeck === 'v_neck'
              ? 0.018
              : (profile?.neckCutout?.hasOpenCutout ? clamp((profile.neckCutout.widthOverShoulder - 0.38) * 0.08, 0, 0.030) : 0);
        const neckRx = (resolvedNeck === 'halter'
          ? (isMale ? 0.075 : 0.065)
          : (isClosedKurtaCollar ? (isMale ? 0.082 : 0.070) : (isMale ? 0.096 : 0.078) + dressNeckRxBoost)) + layerOffset;
        const rimBoost = neckRx > anatRing.rx ? (neckRx - anatRing.rx) * Math.pow(tCollar, 1.35) : 0;
        targetRx = Math.max(torso.rx + layerOffset, anatRing.rx + rimBoost);
        targetRzF = Math.max(anatRing.rzFront, targetRzF * (1 - tCollar) + anatRing.rzFront * tCollar);
        targetRzB = Math.max(anatRing.rzBack, targetRzB * (1 - tCollar) + anatRing.rzBack * tCollar);
        cz = cz * (1 - tCollar) + anatRing.cz * tCollar;
      } else {
        const chestBaseRx = torso.rx + layerOffset;
        const tShoulder = smoothstep(yBustSmooth, yNeckLine, yBase);
        const shoulderEdge = effHasSleeves ? shoulderRef : ((isMale ? 0.170 : 0.154) + layerOffset);
        const relaxedEase = isFittedBodice ? 0 : (isRelaxedStraightDrape ? 0.010 : 0.006);
        const ribBase = chestBaseRx + relaxedEase;
        const chestShoulderRx = ribBase * (1 - tShoulder) + shoulderEdge * tShoulder;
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
    if (shape === 'ballgown') {
      // Enforce monotonic non-decreasing A-line flare below yWaist so the hem never curves inward ("bottle")
      for (let i = 1; i <= ny; i++) {
        if (rings[i].yBase < yWaist && rings[i - 1].yBase < yWaist) {
          nextRx[i] = Math.max(nextRx[i], nextRx[i - 1]);
          nextRzF[i] = Math.max(nextRzF[i], nextRzF[i - 1]);
          nextRzB[i] = Math.max(nextRzB[i], nextRzB[i - 1]);
        }
      }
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

    // Symmetric per-ring UV half-width around trunkUCenter (keeps bodice crisp & expands cleanly across flared skirts)
    let uHalfRing = effectiveTrunkUHalf;
    const isFlaredSkirtCut =
      shape === 'ballgown' ||
      shape === 'aline' ||
      shape === 'fit_and_flare' ||
      shape === 'empire' ||
      shape === 'mermaid';
    const flareStartY = shape === 'empire' ? yEmpire : yWaist;
    if (yBase >= (isMale ? 1.48 : 1.42)) {
      const tNeck = clamp((yBase - (isMale ? 1.48 : 1.42)) / Math.max(0.01, effYTop - (isMale ? 1.48 : 1.42)), 0, 1);
      uHalfRing = effectiveTrunkUHalf * (1 - tNeck * 0.28);
    } else if (isFlaredSkirtCut && yBase < flareStartY) {
      const tFlaredHem = smoothstep(flareStartY, effYBottom, yBase);
      const maxFlaredHalf = Math.min(0.46, trunkUCenter - 0.03, 0.97 - trunkUCenter);
      let skirtUHalf = effectiveTrunkUHalf + Math.max(0, maxFlaredHalf - effectiveTrunkUHalf) * Math.pow(tFlaredHem, 0.85);
      if (shellMask && vTex > 0.04) {
        const [rowUMin, rowUMax] = sampleOpaqueUSpan(shellMask, vTex);
        const maskHalf = 0.5 * Math.max(0.08, rowUMax - rowUMin);
        skirtUHalf = Math.max(skirtUHalf, Math.min(maxFlaredHalf, maskHalf * 0.94));
      }
      uHalfRing = skirtUHalf;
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
        ? Math.sin(theta * 14) * 0.016 * smoothstep(yWaist, yHip - 0.06, yBase)
        : shape === 'ballgown' && yBase < yWaist
          ? (Math.sin(theta * 12) * 0.022 + Math.sin(theta * 6 + 0.5) * 0.011) *
            Math.pow(smoothstep(yWaist, effYBottom, yBase), 1.1)
          : (flareAmt > 0.025
              ? Math.sin(theta * 8) * Math.min(0.016, flareAmt * 0.14) * smoothstep(yWaist, effYBottom, yBase)
              : 0);
      // Subtle center-front placket ridge when dress has front button/zip opening
      const placketBump = effHasFrontOpening && isFront && (effClosureStyle === 'button_up' || effClosureStyle === 'zip_up') && Math.abs(sinT) < 0.07
        ? 0.0025 * (1 - Math.abs(sinT) / 0.07)
        : 0;

      // Neckline contour & anatomical downward shoulder slope near upper bodice
      // Uses monotonic linear interpolation to yAnchor (strictly above waist) so deep V/boat dips
      // and sloped straps never invert rings or float like hollow horn-ears above the shoulders.
      let y = yBase;
      let effRingRx = targetRx;
      let effRingRzF = targetRzF;
      let effRingRzB = targetRzB;
      let effRingCz = cz;
      const absSin = Math.abs(sinT);
      const applyShoulderSlope =
        !isStrapless &&
        !isOffShoulderNeck &&
        resolvedNeck !== 'sweetheart' &&
        resolvedNeck !== 'halter' &&
        !(isKurta && (resolvedNeck === 'crew_neck' || resolvedNeck === 'high_neck'));
      const upperVLimit = clamp((effYTop - (yWaist + 0.02)) / Math.max(0.20, effYTop - effYBottom), 0.18, 0.44);
      const yAnchor = effYTop - upperVLimit * (effYTop - effYBottom);
      let shoulderCrestFade = 1.0;
      if (vNorm < upperVLimit && !isStrapless) {
        const dipInfo = evaluatePhotoNecklineDip({
          resolvedNeck,
          sinT,
          cosT,
          isMale,
          profile,
          isOuterwear: false,
          isKurta,
          shape,
          vBack: /\bv[-\s]?back|open\s*back|גב\s*פתוח/iu.test(lowerText),
          interiorOpening: topUvLayout?.interiorOpening || null,
          garmentHeightM: effYTop - effYBottom,
          topVTop: dressVTop,
          topVBot: dressVBot,
        });
        let shoulderSlopeDrop = 0;
        if (applyShoulderSlope) {
          const xNeckInner = isMale ? 0.108 : 0.094;
          const xAcromionOuter = isMale ? 0.205 : 0.168;
          const maxShoulderDrop = isMale ? 0.056 : 0.051;
          const xTopRef = Math.abs(Math.max(rings[0].targetRx, shoulderRef * 0.96) * sinT);
          const tSlope = clamp((xTopRef - xNeckInner) / Math.max(0.04, xAcromionOuter - xNeckInner), 0, 1.10);
          shoulderSlopeDrop = (isHighNeck && absSin < 0.45) ? 0 : maxShoulderDrop * Math.pow(tSlope, 1.08);
        }
        const yLocalTop = effYTop - shoulderSlopeDrop - dipInfo.dipY;
        const tUpper = clamp(vNorm / upperVLimit, 0, 1);
        y = yLocalTop * (1 - tUpper) + yAnchor * tUpper;
        shoulderCrestFade = smoothstep(0.0, 0.14, vNorm);
        // Re-evaluate chest/shoulder radii at the actual vertex height `y` so sloped straps
        // and deep V/scoop/boat cuts hug the real torso surface instead of floating or clipping.
        const appliedDrop = Math.max(0, (effYTop - yBase) + (yBase - y));
        if (yBase >= yWaist && appliedDrop > 0.004) {
          const carvedTorso = getTorsoSlice(Math.max(0.65, y), isMale);
          const reEvalBlend = smoothstep(0.004, 0.035, appliedDrop);
          const carvedRx = Math.max(targetRx, carvedTorso.rx + layerOffset);
          const carvedRzF = Math.max(targetRzF, (carvedTorso.rzFront || carvedTorso.rz) + layerOffset);
          const carvedRzB = Math.max(targetRzB, (carvedTorso.rzBack || carvedTorso.rz) + layerOffset);
          effRingRx = targetRx * (1 - reEvalBlend) + carvedRx * reEvalBlend;
          effRingRzF = targetRzF * (1 - reEvalBlend) + carvedRzF * reEvalBlend;
          effRingRzB = targetRzB * (1 - reEvalBlend) + carvedRzB * reEvalBlend;
          effRingCz = cz * (1 - reEvalBlend) + carvedTorso.cz * reEvalBlend;
        }
      }

      const x = (effRingRx + pleatWave * 0.5) * sinT;

      // Asymmetric / high-low hem modulation across lower 35% of skirt
      if (profile?.hasAsymmetricHem && vNorm > 0.65) {
        const hemWeight = smoothstep(0.65, 1.0, vNorm);
        const uBucket = (sinT + 1) * 0.5;
        const lift = sampleProfileCurve(profile.hemLiftByU, uBucket) * Math.max(0.25, effYTop - effYBottom);
        y += lift * hemWeight;
      }

      const bustFactor = Math.max(0, Math.cos(theta * 1.3));
      const bustBulge = y >= 1.12 && y <= 1.34 && !isMale && !isSoftBustierDress ? 0.025 * bustFactor : 0;
      const shoulderEllipseW = !isStrapless ? (1 - shoulderCrestFade) * smoothstep(0.45, 0.85, absSin) : 0;
      const effFrontExp = frontExp * (1 - shoulderEllipseW) + 0.95 * shoulderEllipseW;
      const effBackExp = backExp * (1 - shoulderEllipseW) + 0.95 * shoulderEllipseW;
      const frontCos = Math.pow(Math.max(0, cosT), effFrontExp);
      const backCos = Math.pow(Math.abs(cosT), effBackExp);
      // Continuous back ease (no hard 1.2cm shelf at y = yHip!) faded to 0 at shoulder crest
      const backEase = (isStraightColumn
        ? 0.010
        : 0.011 * smoothstep(yHip - 0.14, yHip + 0.08, y)) * shoulderCrestFade;
      const backScapulaAdd = !isFront && !isStrapless
        ? (isMale ? 0.010 : 0.007) * smoothstep(isMale ? 1.20 : 1.18, isMale ? 1.32 : 1.28, y) * shoulderCrestFade
        : 0;
      const z = isFront
        ? effRingCz + (effRingRzF + bustBulge + pleatWave + placketBump) * frontCos
        : effRingCz - (effRingRzB + backEase + backScapulaAdd + pleatWave) * backCos;

      verts.push(x, y, z);

      let vFinal;
      if (!isStrapless) {
        const hasWaistAnchor = Boolean(
          profile &&
          Number.isFinite(profile.waistRelY) &&
          profile.waistRelY >= 0.16 &&
          profile.waistRelY <= 0.48 &&
          effYTop - yWaist >= 0.14 &&
          yWaist - effYBottom >= 0.18
        );
        if (hasWaistAnchor) {
          const vWaistPhoto = clamp(
            dressVTop - profile.waistRelY * dressVSpan,
            dressVBot + 0.25 * dressVSpan,
            dressVTop - 0.14 * dressVSpan
          );
          if (y >= yWaist) {
            const tBodice = clamp((effYTop - y) / Math.max(0.08, effYTop - yWaist), 0, 1);
            vFinal = clamp(dressVTop - tBodice * (dressVTop - vWaistPhoto), 0.02, dressVTop);
          } else {
            const tSkirtV = clamp((yWaist - y) / Math.max(0.08, yWaist - effYBottom), 0, 1);
            vFinal = clamp(vWaistPhoto - tSkirtV * (vWaistPhoto - dressVBot), 0.02, dressVTop);
          }
        } else {
          vFinal = clamp(dressVTop - clamp((effYTop - y) / Math.max(0.15, effYTop - effYBottom), 0, 1) * dressVSpan, 0.02, dressVTop);
        }
      } else {
        vFinal = clamp(vTex, 0.02, 0.98);
      }

      const resolveDressPhotoRowU = (vLookup) => {
        if (!shellMask || !Array.isArray(shellMask.runsByRow) || !shellMask.runsByRow.length) return null;
        const nxM = Math.max(1, shellMask.nx || 40);
        const nyM = Math.max(1, shellMask.ny || shellMask.runsByRow.length - 1);
        const rIdx = clamp(Math.round((1 - clamp(vLookup, 0.02, 0.98)) * nyM), 0, shellMask.runsByRow.length - 1);
        let runs = shellMask.runsByRow[rIdx];
        if (!runs || !runs.length) {
          for (let d = 1; d <= 6; d++) {
            const up = shellMask.runsByRow[Math.max(0, rIdx - d)];
            if (up && up.length) { runs = up; break; }
            const dn = shellMask.runsByRow[Math.min(shellMask.runsByRow.length - 1, rIdx + d)];
            if (dn && dn.length) { runs = dn; break; }
          }
        }
        if (!runs || !runs.length) return null;
        const uRuns = runs
          .map(([a, b]) => [clamp(a / nxM, 0.02, 0.98), clamp(b / nxM, 0.02, 0.98)])
          .filter(([a, b]) => b - a >= 0.03);
        if (!uRuns.length) return null;
        if (
          !effHasSleeves &&
          uRuns.length === 2 &&
          isFront &&
          vLookup >= 0.62
        ) {
          const midU = 0.5 * (uRuns[0][0] + uRuns[1][1]);
          if (uRuns[0][1] <= midU + 0.08 && uRuns[1][0] >= midU - 0.08) {
            // Deep V / sweetheart center chest opening: map left & right front cups to their respective halves
            const leftSeg = uRuns[0];
            const rightSeg = uRuns[uRuns.length - 1];
            const seg = sinT < 0 ? leftSeg : rightSeg;
            const sp = seg[1] - seg[0];
            const ins = Math.max(0.008, sp * 0.10);
            if (sp > ins * 2.2) {
              return {
                segMin: seg[0] + ins,
                segMax: seg[1] - ins,
                isSplitHalf: true,
                centerGapU: (isSoftBustierDress && maskStrapInfo?.hasDualStraps)
                  ? 0.5 * (leftSeg[1] + rightSeg[0])
                  : null,
              };
            }
          }
        }
        let seg = uRuns[0];
        if (uRuns.length >= 2) {
          let bestDist = Infinity;
          for (const candidate of uRuns) {
            const d = (candidate[0] <= bodiceMaskCenterU && candidate[1] >= bodiceMaskCenterU)
              ? 0
              : Math.min(Math.abs(candidate[0] - bodiceMaskCenterU), Math.abs(candidate[1] - bodiceMaskCenterU));
            if (d < bestDist) { bestDist = d; seg = candidate; }
          }
        }
        const sp = seg[1] - seg[0];
        const ins = Math.max(0.012, sp * 0.06);
        if (sp > ins * 2.2) {
          return { segMin: seg[0] + ins, segMax: seg[1] - ins, isSplitHalf: false };
        }
        return null;
      };

      let uT;
      if (useSideTile) {
        if (isFront) {
          uT = trunkUCenter + clamp(theta / SIDE_FLANK_THETA_CUT, -1, 1) * uHalfRing;
        } else {
          const alphaBack = theta >= 0 ? (Math.PI - theta) : (-Math.PI - theta);
          uT = trunkUCenter - clamp(alphaBack / SIDE_FLANK_THETA_CUT, -1, 1) * uHalfRing;
        }
      } else {
        const sWrap = 0.30 * sinT + 0.70 * ((2 / Math.PI) * Math.asin(clamp(sinT, -1, 1)));
        const rowUV = (!isStrapless && vFinal > 0.04) ? resolveDressPhotoRowU(vFinal) : null;
        if (rowUV && rowUV.isSplitHalf) {
          if (Number.isFinite(rowUV.centerGapU) && Math.abs(sinT) < 0.02) {
            // Pin exact center vertex into the transparent sweetheart dip instead of
            // jumping onto rightSeg.segMin (eliminates the vertical center spire & balances both cups).
            uT = rowUV.centerGapU;
          } else {
            const halfT = clamp(Math.abs(sWrap), 0, 1);
            uT = sinT < 0
              ? (rowUV.segMax * (1 - halfT) + rowUV.segMin * halfT)
              : (rowUV.segMin * (1 - halfT) + rowUV.segMax * halfT);
          }
        } else if (rowUV && !effHasSleeves && !isArchetypeLongSleeve && (isFittedBodiceCut || yBase >= yWaist)) {
          // Rescale full chest/skirt wrap smoothly onto exact opaque photo silhouette bounds
          const rowMid = 0.5 * (rowUV.segMin + rowUV.segMax);
          const rowHalf = 0.5 * (rowUV.segMax - rowUV.segMin);
          const effWrapHalf = isFlaredSkirtCut && yBase < flareStartY
            ? Math.max(rowHalf, Math.min(uHalfRing, rowHalf * 1.05))
            : rowHalf;
          uT = clamp(rowMid + (isFront ? sWrap : -sWrap) * effWrapHalf, rowUV.segMin, rowUV.segMax);
        } else {
          uT = trunkUCenter + (isFront ? sWrap : -sWrap) * uHalfRing;
          if (shellMask && !isStrapless && effHasSleeves && vFinal > 0.04) {
            const [trunkUMin, trunkUMax] = sampleOpaqueUSpan(shellMask, vFinal, 'trunk');
            uT = clamp(uT, trunkUMin, trunkUMax);
          } else if (rowUV) {
            uT = clamp(uT, rowUV.segMin, rowUV.segMax);
          }
        }
      }
      if (isFront && !isStrapless && isOpenCutDressInterior && topUvLayout?.interiorOpening?.hasInteriorOpening) {
        uT = pushFrontUvOutsideInteriorCavity(uT, vFinal, topUvLayout.interiorOpening, theta, uHalfRing);
      }
      uvs.push(clamp(uT, 0.02, 0.98), vFinal);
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
  let hasAppendedStraps = false;
  const thinStrapVertRanges = [];
  if (needsSweetheartStraps) {
    let yLeftFrontAnchor = null;
    let yRightFrontAnchor = null;
    if (
      isSoftBustierDress &&
      !isWideEmbellishedStraps &&
      maskStrapInfo?.hasDualStraps &&
      shellMask &&
      Array.isArray(shellMask.runsByRow) &&
      shellMask.runsByRow.length
    ) {
      const nxM = Math.max(1, shellMask.nx || 40);
      const nyM = Math.max(1, shellMask.ny || shellMask.runsByRow.length - 1);
      const thinAbsX = 0.084;
      // Compute solid-bodice horizontal span (20%-35% below top) so we check the unwarped
      // photo column beneath each strap as well as the mesh UV (handles split-cup UV warping).
      let solidUMid = bodiceMaskCenterU;
      let solidUHalf = trunkUHalf;
      const solidRow = shellMask.runsByRow[clamp(Math.floor(nyM * 0.28), 0, shellMask.runsByRow.length - 1)];
      if (solidRow && solidRow.length) {
        const sMin = solidRow[0][0] / nxM;
        const sMax = solidRow[solidRow.length - 1][1] / nxM;
        if (sMax - sMin >= 0.20) {
          solidUMid = 0.5 * (sMin + sMax);
          solidUHalf = 0.5 * (sMax - sMin);
        }
      }
      const isMaskOpaqueAt = (uVal, vVal) => {
        const rIdx = clamp(Math.round((1 - clamp(vVal, 0, 1)) * nyM), 0, shellMask.runsByRow.length - 1);
        const runs = shellMask.runsByRow[rIdx];
        if (!runs || !runs.length) return false;
        const xPx = clamp(uVal, 0, 1) * nxM;
        return runs.some(([a, b]) => xPx >= a + 0.5 && xPx <= b - 0.5);
      };
      const sampleCupFrontAnchorY = (sideSign) => {
        const targetX = sideSign * thinAbsX;
        const maxRing = Math.min(ny, Math.floor(ny * 0.45));
        const strapRawU = clamp(solidUMid + sideSign * 0.44 * solidUHalf, 0.02, 0.98);
        for (let i = 0; i <= maxRing; i++) {
          let bestIdx = -1;
          let bestDx = Infinity;
          const rowBase = i * (nx + 1);
          for (let j = 0; j <= nx; j++) {
            const vIdx = rowBase + j;
            if (verts[vIdx * 3 + 2] <= 0.02) continue;
            const dx = Math.abs(verts[vIdx * 3] - targetX);
            if (dx < bestDx) {
              bestDx = dx;
              bestIdx = vIdx;
            }
          }
          if (bestIdx < 0) continue;
          const vy = verts[bestIdx * 3 + 1];
          if (vy < 1.24) break;
          const u = clamp(uvs[bestIdx * 2], 0, 1);
          const v = clamp(uvs[bestIdx * 2 + 1], 0, 1);
          if (isMaskOpaqueAt(u, v) && isMaskOpaqueAt(strapRawU, v)) {
            return clamp(vy - 0.012, 1.24, effYTop - 0.006);
          }
        }
        return clamp(effYTop - 0.032, 1.24, effYTop - 0.006);
      };
      const yLeftCand = sampleCupFrontAnchorY(-1);
      const yRightCand = sampleCupFrontAnchorY(1);
      const ySymCupAnchor = Math.min(yLeftCand, yRightCand);
      yLeftFrontAnchor = ySymCupAnchor;
      yRightFrontAnchor = ySymCupAnchor;
    }
    appendDressShoulderStraps({
      verts,
      uvs,
      frontIndices,
      backIndices,
      isMale,
      yFrontAnchor: effYTop,
      yBackAnchor: isSoftBustierDress ? effYTop - 0.024 : effYTop - 0.038,
      yLeftFrontAnchor,
      yRightFrontAnchor,
      layerOffset: isFittedBodiceCut ? Math.min(layerOffset, 0.0055) : layerOffset,
      uCenter: trunkUCenter,
      vStrap: (!isWideEmbellishedStraps && maskStrapInfo?.hasDualStraps)
        ? maskStrapInfo.vStrapSample
        : clamp(dressVTop - dressVSpan * 0.14, 0.15, 0.90),
      wideStraps: isWideEmbellishedStraps,
      shoulderUvMask: shellMask,
      vStrapTop: dressVTop,
      vStrapBot: clamp(dressVTop - dressVSpan * 0.14, 0.72, 0.95),
      uLeftStrap: (!isWideEmbellishedStraps && maskStrapInfo?.hasDualStraps) ? maskStrapInfo.uLeftStrap : null,
      uRightStrap: (!isWideEmbellishedStraps && maskStrapInfo?.hasDualStraps) ? maskStrapInfo.uRightStrap : null,
      thinStrapVertRanges,
      getTorsoSlice,
    });
    hasAppendedStraps = true;
  }
  let sleeveEndVertCount = verts.length / 3;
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
    ...(isSoftBustierDress
      ? {
          isSoftBustierDress: true,
          maskBodiceStartV: maskStrapInfo?.hasDualStraps ? maskStrapInfo.vBodiceTop : null,
        }
      : {}),
    ...(thinStrapVertRanges.length ? { thinStrapVertRanges } : {}),
    yTop: effYTop,
    yBottom: effYBottom,
    hasSleeves: hasAppendedSleeves,
    hasStraps: hasAppendedStraps,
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
      let cz = minEnv.cz;
      const vTex = 0.98 - vNorm * 0.94;
      const [skUMin, skUMax] = shellMask ? sampleOpaqueUSpan(shellMask, vTex, 'full') : [0.06, 0.94];
      const skUCenter = (skUMin + skUMax) * 0.5;
      const skUHalf = Math.max(0.08, Math.min(0.42, (skUMax - skUMin) * 0.44));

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

        const uT = skUCenter + (isFront ? sinT : -sinT) * skUHalf;
        uvs.push(clamp(uT, 0.04, 0.96), clamp(vTex, 0.02, 0.98));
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
  const isPalazzoOrCulottes = /(?:palazzo|culottes?|פלאצו|קולוט|палаццо|кюлоты)/iu.test(lowerText);
  const isBikerShorts = /(?:biker\s*shorts?|bike\s*shorts?|cycling\s*shorts?|טייץ\s*קצר|велосипедки)/iu.test(lowerText);
  const isWidePants = isPalazzoOrCulottes || explicitBottomShape === 'wide' || (!explicitBottomShape && (fitMode === 'loose' || fitMode === 'oversized' || anatomyBottomShape === 'wide' || (photoLegRatio != null && photoLegRatio >= 0.88)));
  const isFlaredPants = explicitBottomShape === 'flared' || (!explicitBottomShape && (fitMode === 'flared' || anatomyBottomShape === 'flared' || hasUnicodeTerm(lowerText, RE_ALINE_FLARE_CUT)));
  const isSlimPants = isBikerShorts || explicitBottomShape === 'slim' || (!explicitBottomShape && !isExplicitStraight && !isPalazzoOrCulottes && (fitMode === 'slim' || anatomyBottomShape === 'slim' || (photoLegRatio != null && photoLegRatio <= 0.32)));

  // Only tuck slim/straight legs inside mid-calf/knee/OTK boots (>= 0.28m);
  // for low ankle/Chelsea boots (0.14..0.28m), drape jeans cleanly over the boot collar
  // so the rear leather rim & pull-tab never clip through the cuff.
  const isTuckedInBoot = Boolean(hasBootShoe && !isShorts && !isWidePants && !isFlaredPants && bootCollarY >= 0.28);
  const isOverBoot = Boolean(hasBootShoe && !isShorts && bootCollarY >= 0.14 && !isTuckedInBoot);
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

/**
 * Dedicated parametric 3D builder for sleeveless bralettes and racerback/halter underbust tops.
 *
 * Solves two fundamental failure modes of the generic closed-cylinder top mesh:
 *   1. Front deep V-neck / crossover V-cups: physically carves the V-opening all the way down
 *      to the bust-center crossover apex (`yBandTop`), and maps front UVs strictly onto the
 *      left/right front cup & strap strips so the photo's inner back panel, brand tag, and
 *      side crescent holes visible through the flat-lay V-neck NEVER appear on the front chest.
 *   2. Back racerback / halter neckline: sculpts a smooth, continuous halter/racerback collar
 *      wrapping the nape with zero rounded/trapezoidal indentation, scooping cleanly inward
 *      across both shoulder blades into a sleek central spine bridge and welding watertight
 *      onto the front shoulder straps and 360° ribbed underbust band.
 */
function buildBraletteRacerbackGeometry({
  isMale = false,
  yBottom = 1.158,
  effLayerOffset = 0.006,
  resolvedNeckFinal = 'v_neck',
  isRacerback = true,
  torsoAt = defaultGetTorsoSlice,
  topVBot = 0.04,
  topVTop = 0.96,
  topUvLayout = null,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const deformWeights = [];
  const frontIndices = [];
  const backIndices = [];

  const yBot = yBottom;
  const yBandTop = Math.min(yBot + (isMale ? 0.068 : 0.062), isMale ? 1.28 : 1.220);
  const yStrapInTop = isMale ? 1.518 : 1.442;
  const yStrapOutTop = isMale ? 1.490 : 1.420;
  const yBackNapeCenter = isMale ? 1.510 : 1.436;
  const xStrapIn = isMale ? 0.078 : 0.068;
  const xStrapOut = isMale ? 0.136 : 0.120;
  const czNeck = isMale ? 0.000 : 0.015;
  const rzNeckBack = (isMale ? 0.074 : 0.067) + effLayerOffset;
  const zCrestAt = (f) => czNeck - 0.005 * f;
  const yBustPeak = isMale ? 1.29 : 1.245;

  const uCenter = Number.isFinite(topUvLayout?.uTorsoCenter) ? clamp(topUvLayout.uTorsoCenter, 0.42, 0.58) : 0.50;
  const uHalfPhoto = Number.isFinite(topUvLayout?.uTorsoHalf) ? clamp(topUvLayout.uTorsoHalf, 0.36, 0.46) : 0.43;
  const vBandSplit = topVBot + (topVTop - topVBot) * 0.24;

  // Anatomical surface helper: smoothly conforms to torso/bust/back with guaranteed skin clearance
  const evalBodyAt = (theta, y) => {
    const sl = torsoAt(clamp(y, 0.70, isMale ? 1.52 : 1.46), isMale);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const rx = sl.rx + effLayerOffset + 0.004;
    const bustBoost = !isMale && cosT > 0
      ? 0.008 * Math.exp(-Math.pow((y - yBustPeak) / 0.052, 2)) * Math.pow(cosT, 0.65)
      : 0;
    const shoulderFrontBoost = cosT > 0
      ? 0.008 * smoothstep(isMale ? 1.40 : 1.33, isMale ? 1.48 : 1.41, y)
      : 0;
    const rzF = (sl.rzFront || sl.rz) + effLayerOffset + 0.004 + bustBoost + shoulderFrontBoost;
    const rzB = (sl.rzBack || sl.rz) + effLayerOffset + 0.009;
    const zFrontCos = Math.pow(Math.max(0, cosT), 0.68);
    const zBackCos = Math.pow(Math.max(0, -cosT), 0.56);
    const x = rx * sinT;
    const z = cosT >= 0 ? (sl.cz + rzF * zFrontCos) : (sl.cz - rzB * zBackCos);
    return [x, y, z];
  };

  // Shared watertight shoulder-crest line where Front straps and Back halter/racerback straps weld 1:1
  const evalShoulderCrest = (side, f) => {
    const absX = xStrapIn + (xStrapOut - xStrapIn) * f;
    const y = yStrapInTop + (yStrapOutTop - yStrapInTop) * f;
    const z = zCrestAt(f);
    return [side * absX, y, z];
  };

  // ── PART A: 360° Ribbed Underbust Band (`yBot` .. `yBandTop`) ──
  const nBandY = 6;
  const nBandX = 48; // multiple of 4 so theta = -pi, -pi/2, 0, +pi/2, +pi land on exact columns
  const bandStart = verts.length / 3;
  for (let i = 0; i <= nBandY; i++) {
    const ty = i / nBandY;
    const y = yBot + ty * (yBandTop - yBot);
    const vUv = topVBot + ty * (vBandSplit - topVBot);
    for (let j = 0; j <= nBandX; j++) {
      const theta = -Math.PI + (j / nBandX) * 2 * Math.PI;
      const [px, py, pz] = evalBodyAt(theta, y);
      verts.push(px, py, pz);
      deformWeights.push(1.0);
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const sWrap = 0.30 * sinT + 0.70 * ((2 / Math.PI) * Math.asin(clamp(sinT, -1, 1)));
      const uUv = cosT >= 0
        ? clamp(uCenter + sWrap * uHalfPhoto, 0.03, 0.97)
        : clamp(uCenter - sWrap * uHalfPhoto * 0.85, 0.03, 0.97);
      uvs.push(uUv, clamp(vUv, 0.02, 0.98));
    }
  }
  for (let i = 0; i < nBandY; i++) {
    for (let j = 0; j < nBandX; j++) {
      const a = bandStart + i * (nBandX + 1) + j;
      const b = a + 1;
      const c = a + (nBandX + 1);
      const d = c + 1;
      const thetaMid = -Math.PI + ((j + 0.5) / nBandX) * 2 * Math.PI;
      if (Math.cos(thetaMid) >= 0) {
        frontIndices.push(a, b, c, b, d, c);
      } else {
        backIndices.push(a, b, c, b, d, c);
      }
    }
  }

  // ── PART B: Left & Right Front Crossover V-Cups & Straps (Group 0 Front) ──
  // Physically opens the entire front V-triangle above `yBandTop` (exposing natural chest skin)
  // and maps UVs strictly onto the outer front cup/strap strips so the photo's inner back panel
  // and crescent holes NEVER appear on the front.
  const isFrontHalter = resolvedNeckFinal === 'halter';
  const isFrontScoop = resolvedNeckFinal === 'scoop' || resolvedNeckFinal === 'crew_neck' || resolvedNeckFinal === 'square';
  const nCupY = 18;
  const nCupX = 12;
  for (const side of [-1, 1]) {
    const cupStart = verts.length / 3;
    for (let i = 0; i <= nCupY; i++) {
      const t = i / nCupY;
      // Inner V-edge angle `thetaIn(t)` and outer armhole angle `thetaOut(t)`
      const thetaIn = isFrontHalter
        ? (0.0 + 0.36 * Math.pow(t, 1.35))
        : isFrontScoop
          ? (0.0 + 0.62 * Math.pow(smoothstep(0.18, 1.0, t), 0.75))
          : (0.0 + 0.72 * Math.pow(t, 0.85)); // crisp wide crossover V-neck matching flat-lay bralette
      // Contoured sleeveless front armhole: scoops smoothly inward from side seam (pi/2) to outer strap
      const armScoop = Math.sin(clamp(t, 0, 1) * Math.PI) * 0.14;
      const thetaOut = Math.PI * 0.5 * (1 - smoothstep(0.0, 0.92, t)) + 1.12 * smoothstep(0.0, 0.92, t) - armScoop;
      const crestBlend = Math.pow(smoothstep(0.84, 1.0, t), 1.4);
      const crestArchY = Math.sin(smoothstep(0.76, 1.0, t) * Math.PI) * 0.014;

      // Front UV span strictly outside the photo's inner-back V-opening
      const uInnerOffset = isFrontHalter
        ? (0.015 + 0.14 * t)
        : isFrontScoop
          ? (0.015 + 0.24 * smoothstep(0.18, 1.0, t))
          : (0.015 + 0.295 * Math.pow(t, 0.90));
      const uOuterOffset = uHalfPhoto * (1 - 0.10 * t);
      const vUv = vBandSplit + t * (topVTop - vBandSplit);

      for (let j = 0; j <= nCupX; j++) {
        const f = j / nCupX; // 0 = inner V-edge, 1 = outer armhole edge
        const yTarget = yBandTop + t * ((yStrapInTop + (yStrapOutTop - yStrapInTop) * f) - yBandTop);
        const theta = side * (thetaIn + f * Math.max(0.12, thetaOut - thetaIn));
        const [bx, by, bz] = evalBodyAt(theta, yTarget);
        const [cx, cy, cz] = evalShoulderCrest(side, f);
        const px = bx * (1 - crestBlend) + cx * crestBlend;
        const py = by * (1 - crestBlend) + cy * crestBlend + crestArchY;
        const pz = bz * (1 - crestBlend) + cz * crestBlend;
        verts.push(px, py, pz);
        deformWeights.push(1.0);
        const uOffset = uInnerOffset + f * Math.max(0.06, uOuterOffset - uInnerOffset);
        const uUv = clamp(uCenter + side * uOffset, 0.03, 0.97);
        uvs.push(uUv, clamp(vUv, 0.02, 0.98));
      }
    }
    for (let i = 0; i < nCupY; i++) {
      for (let j = 0; j < nCupX; j++) {
        const a = cupStart + i * (nCupX + 1) + j;
        const b = a + 1;
        const c = a + (nCupX + 1);
        const d = c + 1;
        if (side > 0) {
          frontIndices.push(a, b, c, b, d, c);
        } else {
          frontIndices.push(a, c, b, b, c, d);
        }
      }
    }
  }

  // ── PART C: Smooth Racerback / Halter Back Panel (Group 1 Back) ──
  // Wraps seamlessly from the full 360° underbust band up through deeply scooped concave
  // shoulder-blade armholes into a continuous halter/racerback collar with zero nape notch,
  // welding 1:1 onto the front left & right shoulder crests.
  const nBackY = 18;
  const nBackX = 24; // even so center spine uCol = 0 and strap seams uCol = ±0.50 are exact columns
  const backStart = verts.length / 3;
  for (let i = 0; i <= nBackY; i++) {
    const t = i / nBackY;
    // Concave racerback / halter armhole sweep: pi/2 at underbust -> narrow central spine bridge
    // (~6 cm half-width) at mid-scapula exposing both shoulder blades -> smooth weld at shoulder top
    const waistBell = Math.sin(clamp((t - 0.04) / 0.88, 0, 1) * Math.PI);
    const phiWaist = isRacerback ? 0.28 : 0.96;
    const phiBase = Math.PI * 0.5 * (1 - smoothstep(0.0, 0.85, t)) + 1.04 * smoothstep(0.0, 0.85, t);
    const racerPull = 0.88 * Math.pow(waistBell, 0.75);
    const phiEdge = isRacerback
      ? (phiBase * (1 - racerPull) + phiWaist * racerPull)
      : phiBase;
    const topBlend = Math.pow(smoothstep(0.84, 1.0, t), 1.4);
    const backArchY = Math.sin(smoothstep(0.76, 1.0, t) * Math.PI) * 0.014;
    const vUv = vBandSplit + t * (topVTop - vBandSplit);

    for (let j = 0; j <= nBackX; j++) {
      const uCol = -1 + (j / nBackX) * 2; // -1 = left outer edge (-x), 0 = spine, +1 = right outer edge (+x)
      const absU = Math.abs(uCol);
      const side = uCol < 0 ? -1 : 1;

      // Smooth top-edge contour: center half (|uCol| <= 0.5) wraps smoothly around the nape
      // with zero rounded notch indentation; outer halves (|uCol| in [0.5..1.0]) match evalShoulderCrest 1:1.
      let topX, topY, topZ;
      if (absU <= 0.5) {
        const sNape = absU * 2; // 0 at center spine -> 1 at shoulder-strap inner edge
        const psi = uCol * Math.PI; // -pi/2 .. +pi/2 around posterior neck semicircle
        topX = xStrapIn * Math.sin(psi);
        topY = yBackNapeCenter + (yStrapInTop - yBackNapeCenter) * (sNape * sNape);
        topZ = czNeck - rzNeckBack * Math.cos(psi);
      } else {
        const fStrap = (absU - 0.5) * 2; // 0 = inner neck edge -> 1 = outer strap edge
        [topX, topY, topZ] = evalShoulderCrest(side, fStrap);
      }

      const yTarget = yBandTop + t * (topY - yBandTop);
      const phi = uCol * phiEdge;
      const theta = phi >= 0 ? (Math.PI - phi) : (-Math.PI - phi);
      const [bx, by, bz] = evalBodyAt(theta, yTarget);
      const strapArchMask = smoothstep(0.35, 0.65, absU);
      const px = bx * (1 - topBlend) + topX * topBlend;
      const py = by * (1 - topBlend) + topY * topBlend + backArchY * strapArchMask;
      const pz = bz * (1 - topBlend) + topZ * topBlend;
      verts.push(px, py, pz);
      deformWeights.push(1.0);
      const uUv = clamp(uCenter - uCol * uHalfPhoto * 0.72, 0.04, 0.96);
      uvs.push(uUv, clamp(vUv, 0.02, 0.98));
    }
  }
  for (let i = 0; i < nBackY; i++) {
    for (let j = 0; j < nBackX; j++) {
      const a = backStart + i * (nBackX + 1) + j;
      const b = a + 1;
      const c = a + (nBackX + 1);
      const d = c + 1;
      // Moving +j increases x from -x to +x on the BACK (-z), while +i increases +y;
      // (+x) x (+y) = +z (inward), so reverse winding (a, c, b, b, c, d) faces strictly outward (-z).
      backIndices.push(a, c, b, b, c, d);
    }
  }

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('deformWeight', new THREE.Float32BufferAttribute(deformWeights, 1));
  geo.setIndex(allIndices);
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  geo.userData = {
    isTop: true,
    isBralette: true,
    isRacerback: Boolean(isRacerback),
    hasSleeves: false,
    sleeveFactor: 0,
    neckline: resolvedNeckFinal,
    silhouetteShape: 'fitted',
    yTop: yStrapInTop,
    yBottom: yBot,
    isTucked: false,
    armscyeMeta: null,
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
  isOverCoat = false,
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
  shoulderOffset = null,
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

  const gaTop = garment?.garment_anatomy || garment?.rawItem?.garment_anatomy || null;
  const hasTopSleevesOrStraps = Boolean(
    (hasSleeves && Number(sleeveFactor) > 0.05) ||
    profile?.sleeveFromMask ||
    isHooded ||
    hasUnicodeTerm(fullText, /\b(?:cap\s*sleeves?|short\s*sleeves?|long\s*sleeves?|straps?|spaghetti\s*straps?|off[-\s]*(?:the[-\s]*)?shoulder|sleeves?)\b|שרוול|כתפיות/iu)
  );
  const isSweetheart =
    hasUnicodeTerm(fullText, RE_SWEETHEART_CUT) ||
    necklineStyle === 'sweetheart' ||
    Boolean(profile?.isSweetheartFromMask);
  const allowMaskStrapless =
    !isOuterwear &&
    !hasTopSleevesOrStraps;
  const isExplicitStraplessTop = !isOuterwear && (hasUnicodeTerm(fullText, RE_STRAPLESS_CUT) || necklineStyle === 'strapless');
  const isStraplessTop =
    !isOuterwear &&
    (isExplicitStraplessTop ||
      (isSweetheart && !hasTopSleevesOrStraps) ||
      (allowMaskStrapless && profile?.necklineFromMask === 'strapless'));
  const rawMaskNeck = profile?.necklineFromMask || null;
  const allowMaskHalter = !isOuterwear && !hasSleeves && !profile?.sleeveFromMask && !isHooded;
  const isStandardTeeLabel = !isOuterwear && /\b(?:t-?shirt|tshirt|tee)\b|טי\s*שירט|חולצת\s*טי/i.test(cutText);
  const isMaleStandardRoundTop = Boolean(
    isMale && !isOuterwear && hasTopSleevesOrStraps && !isSweetheart && !isStraplessTop
  );
  const maskNeckDepth = profile?.neckCutout?.depthOverShoulder || 0;
  // Standard round crew-neck T-shirts (and men's sleeved round-neck/athletic tops) photographed
  // flat-lay often have a ~16-30% collar opening in their cutout mask; do not carve an extra
  // scoop/square/boat indentation unless explicitly specified or genuinely plunge-deep.
  const rejectShallowTeeMaskNeck =
    (rawMaskNeck === 'scoop' || rawMaskNeck === 'square' || rawMaskNeck === 'boat_neck') &&
    ((isStandardTeeLabel && maskNeckDepth < 0.28) || (isMaleStandardRoundTop && maskNeckDepth < 0.34));
  const safeMaskNeck =
    (rawMaskNeck === 'halter' && !allowMaskHalter) ||
    (rawMaskNeck === 'strapless' && !allowMaskStrapless) ||
    rejectShallowTeeMaskNeck
      ? null
      : rawMaskNeck;
  const explicitTextNeck = detectExplicitNecklineStyleFromText(cutText);
  const hasExplicitTopNeck = Boolean(
    necklineStyle &&
    necklineStyle !== 'standard' &&
    !(necklineStyle === 'crew_neck' && !explicitTextNeck && !gaTop?.neckline)
  );
  const resolvedNeck = isStraplessTop
    ? (isSweetheart ? 'sweetheart' : 'strapless')
    : isSweetheart
      ? 'sweetheart'
      : (hasExplicitTopNeck
          ? necklineStyle
          : (explicitTextNeck || safeMaskNeck || 'crew_neck'));

  const ga = gaTop;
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
  const effHasFrontOpeningRaw = resolveHasFrontOpening({
    garment,
    closureStyle: effClosureStyle,
    hasFrontOpeningArg: hasFrontOpening,
    isOuterwear,
    isRobe,
  });
  const effSideSlits = resolveAnatomySideSlits(garment, sideSlits);
  const effSleeveCutStyle = resolveNormalizedSleeveCutStyle(sleeveCutStyle, garment);
  const isVest = isSleevelessVestText(fullText);
  const effectiveIsHooded = Boolean(isHooded) || hasUnicodeTerm(fullText, RE_HOODED_ITEM);
  const effectiveHoodOn = effectiveIsHooded && hoodMode === 'on';
  const isClosedWeatherOuterText = /\b(?:rain\s*coat|raincoat|rain\s*jacket|windbreaker|wind\s*jacket|parka|anorak|puffer|down\s*jacket|bomber|track\s*jacket|softshell|hardshell|tactical|thermal|hoodie|zip[-\s]?up|zippered)\b|מעיל\s*גשם|מעיל\s*רוח|פארקה|פוך|בומבר|קפוצ['׳’"]?ון|רוכסן/iu.test(fullText);
  const isExplicitOpenFrontPhrase = /\b(?:open[-\s]?front|open\s+cardigan|open\s+kimono|open\s+abaya|open\s+duster|waterfall\s+cardigan|drape\s+front)\b|חזית\s*פתוחה|קרדיגן\s*פתוח|פתוח\s*מלפנים/iu.test(fullText);
  const isExplicitOpenFront = Boolean(
    (isOuterwear || isRobe) &&
    !effectiveHoodOn &&
    effClosureStyle !== 'zip_up' &&
    effClosureStyle !== 'button_up' &&
    effClosureStyle !== 'pullover' &&
    (
      ga?.closure_style === 'open_front' ||
      isExplicitOpenFrontPhrase ||
      (effClosureStyle === 'open_front' && !isClosedWeatherOuterText)
    )
  );
  const isSoftKnitOuter = Boolean(
    isOuterwear &&
    !isTailoredBlazer &&
    !isBlazerOrJacket &&
    (isExplicitOpenFront || /\b(?:cardigan|kimono|duster|shrug|bolero|sweater|knitwear)\b|קרדיגן|קימונו|סריג/iu.test(fullText))
  );
  const effHasFrontOpening = Boolean(effHasFrontOpeningRaw || isExplicitOpenFront);
  const isOpenRobeFront = (isOuterwear || isRobe) && (effHasFrontOpening && (isExplicitOpenFront || effClosureStyle === 'wrap' || isRobe || (effClosureStyle === 'open_front' && !isClosedWeatherOuterText)));
  const isShawlOrPhotoVNeck = Boolean(
    !isOuterwear &&
    !effectiveIsHooded &&
    !isExplicitOpenFront &&
    resolvedNeck === 'crew_neck' &&
    !explicitTextNeck &&
    (/\bshawl[-\s]?collar\b|צווארון\s*שאל/i.test(fullText) ||
      topUvLayout?.interiorOpening?.openingShape === 'v_neck')
  );
  const resolvedNeckFinal = ((isTailoredBlazer || isOpenRobeFront || isShawlOrPhotoVNeck) && (resolvedNeck === 'crew_neck' || resolvedNeck === 'collared')) ? 'v_neck' : resolvedNeck;

  const isRacerbackOrHalterBack = Boolean(
    !isOuterwear &&
    !isStraplessTop &&
    (
      resolvedNeckFinal === 'halter' ||
      ga?.strap_style === 'racerback' ||
      ga?.strap_style === 'halter' ||
      /(?:^|[^\p{L}\p{N}])(?:racerback|racer-back|racer\s*back|y-back|t-back|halter|רייסרבק|גב\s*ספורטיבי|קולר)(?=$|[^\p{L}\p{N}])/iu.test(fullText)
    )
  );
  const isBraletteTop = Boolean(
    !isOuterwear &&
    !isStraplessTop &&
    (
      ga?.hem_landmark === 'underbust' ||
      /(?:^|[^\p{L}\p{N}])(?:bralettes?|bra\s*tops?|sports?\s*bras?|underbust|ברלט|גוזי(?:ה|יה)|бралетт)(?=$|[^\p{L}\p{N}])/iu.test(fullText) ||
      (isCrop && isRacerbackOrHalterBack)
    )
  );
  const isExplicitSleevelessTop =
    isBraletteTop ||
    isRacerbackOrHalterBack ||
    (/(?:^|[^\p{L}\p{N}])(?:sleeveless|tank(?:\s*tops?)?|singlet|camisole|cami|halter|strapless|tube\s*top|bandeau|[הו]?(?:גופי(?:ה|יה|ית|יות)|סטרפלס|מחוך)|ללא\s*שרוולים|sin\s*mangas|sans\s*manches|ärmellos|بدون\s*أكمام)(?=$|[^\p{L}\p{N}])/iu.test(fullText) &&
      !/\b(?:long[-\s]?sleeved?|short[-\s]?sleeved?|with\s+sleeves?)\b|שרוול\s*(?:ארוך|קצר)|שרוולים/i.test(fullText));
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
          : (hasExplicitShortSleeveText && !isKurta && !isRobe && !isCoatOuter)
            ? Math.min(sleeveFactor || 0.50, 0.55)
            : Math.max(sleeveFactor || 0, (isKurta || isRobe) ? 1.0 : 0, profile?.sleeveFromMask?.factor || 0.44))
    : 0;
  const sleeveCuffScale = profile?.sleeveFromMask?.cuffScale || 1.0;

  // Vertical bounds calibrated to avatar torso/hips/knees/calves via unified resolveGarmentLength
  const isHighNeckTop = resolvedNeck === 'high_neck' || resolvedNeckFinal === 'high_neck';
  let defaultYTop = isHighNeckTop
    ? (isMale ? 1.535 : 1.456)
    : (isSoftKnitOuter || isExplicitOpenFront)
      ? (isMale ? 1.530 : 1.444)
      : isOuterwear
        ? (isMale ? 1.518 : 1.444)
        : (isMale ? 1.520 : 1.444);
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
  const effBottom = isTucked ? Math.max(rawYBottom, isMale ? 1.048 : 1.022) : rawYBottom;
  const yBottom = Math.min(yTop - 0.08, effBottom);

  const yShoulder = isMale ? 1.474 : 1.392;
  const yWaist = isMale ? 1.08 : 1.05;
  const yHipTop = isMale ? 0.90 : 0.88;
  const yBust = isMale ? 1.29 : 1.24;
  const effLayerOffset = clamp(Number.isFinite(layerOffset) ? layerOffset : (isOuterwear ? 0.015 : 0.006), 0.0025, 0.036);
  const effShoulderOffset = Number.isFinite(shoulderOffset) ? clamp(shoulderOffset, 0.0025, 0.025) : null;

  // Dedicated 3D bralette / racerback-halter top builder: carves deep crossover front V-neck
  // without leaking the photo's inner back panel onto the front chest, ends cleanly under the bust,
  // and sculpts a smooth halter/racerback neckline & shoulder-blade armholes on the back.
  if (isBraletteTop && !effHasSleeves && !isOneShoulderTop) {
    const braletteBottom = Number.isFinite(yBottomArg)
      ? yBottomArg
      : Math.max(yBottom, isMale ? 1.19 : 1.155);
    return buildBraletteRacerbackGeometry({
      isMale,
      yBottom: braletteBottom,
      effLayerOffset,
      resolvedNeckFinal,
      isRacerback: isRacerbackOrHalterBack,
      torsoAt,
      topVBot: 0.04,
      topVTop: 0.96,
      topUvLayout,
    });
  }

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
    isSoftKnitOuter
      ? (fitProfile?.fit === 'oversized' ? 0.014 : 0.008)
      : (fitProfile?.fit === 'oversized' || isCoatOuter || isBoxyCut
          ? 0.019
          : isDrapedCut
            ? 0.016
            : isBlazerOrJacket && isSlimFitCut
              ? 0.011
              : fitProfile?.fit === 'loose' || fitProfile?.fit === 'relaxed' || isOuterwear
                ? 0.011
                : (fitProfile?.fit === 'slim' || isExplicitFittedShape || isSweetheart ? 0.002 : 0.003));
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
  const isUniformPatternedSleeves = Boolean(
    fabricTileInfo?.isPatterned && !topUvLayout?.isColorBlockedSleeves
  );
  const useSleeveTile = Boolean(
    useFabricTile &&
    fabricTileInfo.applyToSleeves !== false &&
    (isUniformPatternedSleeves || !hasSpecialSleeves)
  );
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
    !isSoftKnitOuter &&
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
  const topOpeningShape = topUvLayout?.interiorOpening?.openingShape || null;
  const isOpenCutInteriorOpening = Boolean(
    !isRibbedOrCrewJacket &&
    !effectiveHoodOn &&
    (
      isLapelOuterwear ||
      (isSoftKnitOuter && !isExplicitOpenFront) ||
      resolvedNeckFinal === 'v_neck' ||
      resolvedNeckFinal === 'scoop' ||
      resolvedNeckFinal === 'square' ||
      topOpeningShape === 'v_neck' ||
      topOpeningShape === 'scoop' ||
      topOpeningShape === 'square'
    )
  );
  // For shallow top-band openings (crew-neck, zip-crew bomber, collared shirt), shift topVTop
  // below the collar rim so inner labels never appear on the chest. For deep open-cut necklines
  // (blazers, coats, buttoned cardigans, V-neck/scoop/square tops), keep topVTop at the true
  // shoulder top and physically carve the 3D opening + exclude front UVs from the inner-back cavity.
  const interiorRimV =
    !isOpenCutInteriorOpening &&
    topUvLayout?.interiorOpening?.hasInteriorOpening &&
    !topUvLayout.interiorOpening.isFullHeightOpenFront &&
    Number.isFinite(topUvLayout.interiorOpening.vFrontCollarRim)
      ? clamp(topUvLayout.interiorOpening.vFrontCollarRim, 0.66, 0.94)
      : null;
  let topVTop = effectiveIsHooded
    ? Math.min(rawTopVTop, hoodTopV)
    : isCollaredShirt
      ? Math.min(rawTopVTop, topUvLayout?.vCleanYokeTop ?? 0.815)
      : ((isTailoredBlazer || isCoatOuter) ? Math.min(rawTopVTop, 0.945) : rawTopVTop);
  if (interiorRimV !== null && !effectiveHoodOn) {
    const collarBandDrop = isRibbedOrCrewJacket ? 0.068 : 0.0;
    topVTop = Math.min(topVTop, Math.max(0.60, interiorRimV - collarBandDrop));
  } else if (isRibbedOrCrewJacket && !effectiveHoodOn) {
    topVTop = Math.min(topVTop, 0.79);
  }
  // Resolve exact physical V-opening depth for lapel outerwear (tailored blazers, suit jackets,
  // tuxedos, sport coats, trench coats, overcoats) and buttoned cardigans so the 3D mesh opens
  // cleanly down to the photo's top button / gorge apex instead of rendering inner back lining on the chest.
  const topInteriorOpening = topUvLayout?.interiorOpening || null;
  const photoLapelDepthM = (
    topInteriorOpening?.hasInteriorOpening &&
    !topInteriorOpening.isFullHeightOpenFront &&
    topInteriorOpening.openingShape === 'v_neck' &&
    Number.isFinite(topInteriorOpening.vFrontCollarRim)
  )
    ? clamp(
        ((topVTop - topInteriorOpening.vFrontCollarRim) / Math.max(0.25, topVTop - topVBot)) * Math.max(0.35, yTop - yBottom),
        0.08,
        Math.max(0.14, yTop - (yWaist + (isMale ? 0.08 : 0.06)))
      )
    : null;
  const resolvedLapelVDepth = isLapelOuterwear
    ? (isTailoredBlazer
        ? (photoLapelDepthM !== null
            ? clamp(photoLapelDepthM, isMale ? 0.275 : 0.255, isMale ? 0.345 : 0.315)
            : (isMale ? 0.290 : 0.270))
        : isCoatOuter
          ? (photoLapelDepthM !== null
              ? clamp(photoLapelDepthM, isMale ? 0.175 : 0.165, isMale ? 0.29 : 0.27)
              : (isMale ? 0.210 : 0.195))
          : (photoLapelDepthM !== null
              ? clamp(photoLapelDepthM, isMale ? 0.105 : 0.098, isMale ? 0.23 : 0.21)
              : (isMale ? 0.125 : 0.118)))
    : 0;
  const isButtonedVCardigan = Boolean(
    isSoftKnitOuter &&
    !isExplicitOpenFront &&
    (resolvedNeckFinal === 'v_neck' || topOpeningShape === 'v_neck' || /\bcardigan\b|קרדיגן/i.test(fullText))
  );
  const resolvedCardiganVDepth = isButtonedVCardigan
    ? (photoLapelDepthM !== null
        ? clamp(photoLapelDepthM, isMale ? 0.17 : 0.155, isMale ? 0.29 : 0.27)
        : (isMale ? 0.22 : 0.20))
    : 0;
  const hasRibbedJacketCollar = Boolean(isRibbedOrCrewJacket && !effectiveIsHooded && !effectiveHoodOn && !isCollaredShirt);
  const isZipFrontHoodie = Boolean(
    effectiveIsHooded &&
    !effectiveHoodOn &&
    (effClosureStyle === 'zip_up' || /\b(?:zip(?:[-\s]?up|pered)?|full[-\s]?zip|half[-\s]?zip|quarter[-\s]?zip)\b|רוכסן/i.test(fullText))
  );
  // Only carve a V-neck opening on hoodies when explicitly V-neck (never on zipped-up hoodies!)
  const isOpenVFrontHoodie = Boolean(
    effectiveIsHooded &&
    !effectiveHoodOn &&
    (resolvedNeckFinal === 'v_neck' || topUvLayout?.interiorOpening?.openingShape === 'v_neck')
  );
  const isRoundNeckTop = Boolean(
    (!isOuterwear || effectiveHoodOn || effectiveIsHooded || isRibbedOrCrewJacket) &&
    !isCollaredShirt &&
    !isStraplessTop &&
    !isOneShoulderTop &&
    !isLapelOuterwear
  );
  const isOpenCutRoundNeck = !effectiveHoodOn && (
    isOpenVFrontHoodie ||
    resolvedNeckFinal === 'v_neck' ||
    resolvedNeckFinal === 'scoop' ||
    resolvedNeckFinal === 'square' ||
    resolvedNeckFinal === 'boat_neck' ||
    resolvedNeckFinal === 'sweetheart'
  );
  const innerUnderOuter = !isOuterwear && hasOuterwear;
  const isHoodUnderOuter = Boolean(effectiveHoodOn && hasOuterwear);
  const crewNeckBackY = effectiveHoodOn
    ? (isHoodUnderOuter ? (isMale ? 1.522 : 1.444) : (isMale ? 1.538 : 1.449))
    : resolvedNeckFinal === 'high_neck'
      ? (isMale ? 1.540 : 1.454)
      : isOpenCutRoundNeck
        ? (isMale ? 1.523 : 1.440)
        : (isMale ? (innerUnderOuter ? 1.528 : 1.532) : (innerUnderOuter ? 1.440 : 1.444));
  const crewNeckSideY = effectiveHoodOn
    ? (isHoodUnderOuter ? (isMale ? 1.520 : 1.442) : (isMale ? 1.533 : 1.444))
    : resolvedNeckFinal === 'high_neck'
      ? (isMale ? 1.536 : 1.450)
      : isOpenCutRoundNeck
        ? (isMale ? 1.521 : 1.436)
        : (isMale ? (innerUnderOuter ? 1.525 : 1.529) : (innerUnderOuter ? 1.436 : 1.438));
  const crewNeckFrontY = effectiveHoodOn
    ? (isMale ? 1.488 : 1.418)
    : resolvedNeckFinal === 'high_neck'
      ? (isMale ? 1.518 : 1.432)
      : isZipFrontHoodie && !isOpenVFrontHoodie
        ? (isMale ? 1.498 : 1.422)
        : resolvedNeckFinal === 'boat_neck'
          ? (isMale ? 1.498 : 1.424)
          : (isMale ? (innerUnderOuter ? 1.480 : 1.500) : 1.410);
  const crewNeckRimY = (cosT) => {
    if (cosT <= 0) {
      const tBack = smoothstep(-1.0, 0.0, cosT);
      return crewNeckBackY * (1 - tBack) + crewNeckSideY * tBack;
    }
    const scoopFrac = Math.pow(Math.max(0, cosT), 1.35);
    return crewNeckSideY - (crewNeckSideY - crewNeckFrontY) * scoopFrac;
  };
  const openFrontBackY = isMale ? 1.530 : 1.444;
  const openFrontSideY = isMale ? 1.525 : 1.439;
  const openFrontFrontY = isMale ? 1.496 : 1.416;
  const openFrontCollarRimY = (cosT) => {
    if (cosT <= 0) {
      const tBack = smoothstep(-1.0, 0.0, cosT);
      return openFrontBackY * (1 - tBack) + openFrontSideY * tBack;
    }
    const scoopFrac = Math.pow(Math.max(0, cosT), 1.30);
    return openFrontSideY - (openFrontSideY - openFrontFrontY) * scoopFrac;
  };
  const collarStandH = isCollaredShirt
    ? (collarPreset === 'polo_knit'
        ? (isMale ? 0.017 : 0.014)
        : (isMale ? 0.022 : 0.019)) * (hasOuterwear ? 0.90 : 1.0)
    : 0;
  const collarBaseLineY = (cosT) => {
    const yBack = isMale ? (hasOuterwear ? 1.520 : 1.525) : (hasOuterwear ? 1.432 : 1.436);
    const ySide = isMale ? (hasOuterwear ? 1.514 : 1.518) : (hasOuterwear ? 1.426 : 1.430);
    const yFront = isMale ? (effectiveCollarOpen ? 1.490 : 1.495) : (effectiveCollarOpen ? 1.412 : 1.417);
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
  const chestRefRxTop = torsoAt(isMale ? 1.30 : 1.26, isMale).rx + effLayerOffset + fitEase;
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
    const shoulderStackW = (effShoulderOffset !== null && !isStraplessTop)
      ? smoothstep(yBust + 0.01, yShoulder - 0.015, y)
      : 0;
    const baseOff = effShoulderOffset !== null
      ? (effLayerOffset * (1 - shoulderStackW) + effShoulderOffset * shoulderStackW)
      : effLayerOffset;
    // Keep tucked tops strictly outside avatar waist skin while staying cleanly inside
    // the outer pants/skirt waistband — male DEFAULT_TORSO_MALE hugs GLB waist skin tightly
    // (+4.5..+5.5 mm needed), whereas DEFAULT_TORSO_FEMALE already carries +18..+24 mm skin margin.
    const tuckSkinSafeOff = isMale
      ? Math.max(0.0045, Math.min(baseOff, 0.0055))
      : Math.min(baseOff, 0.0018);
    const localOff = (lowerTuckFlag ? (baseOff * (1 - uTuck) + tuckSkinSafeOff * uTuck) : baseOff) + untuckHemClear;
    const shoulderFitEase = fitEase * (1 - smoothstep(yBust + 0.04, yShoulder - 0.01, y));

    let baseRx = torso.rx;
    if (isStraplessTop && y >= (isMale ? 1.20 : 1.16)) {
      baseRx = Math.min(torso.rx, isMale ? 0.172 : 0.166);
    }
    let targetRx = baseRx + localOff + (lowerTuckFlag ? shoulderFitEase * (1 - uTuck) : shoulderFitEase);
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

    if (hasOuterwear) {
      // Inner top or mid-layer hoodie worn under blazer/jacket/coat stays snug within outerwear cavity
      targetRx = Math.min(targetRx, torso.rx + Math.max(0.001, localOff - 0.002));
    } else if (!isTucked && !isStraplessTop && !isSweetheart && !isCrop && y < yBust + 0.04) {
      const tGrav = 1 - smoothstep(yBust - 0.12, yBust + 0.04, y);
      const minDrapeRatio = isOuterwear ? 0.98 : (isSlimFitCut ? 0.84 : (isCrewTeeText ? 0.90 : 0.94));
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
      targetRx = Math.max(targetRx, envBelowHip.rx + (isOuterwear && y < yWaist ? 0.008 : 0));
    }

    let neckBlend = 0;
    let neckSample = null;
    let roundCollarZ = null;
    const shoulderClear = effShoulderOffset !== null ? effShoulderOffset : localOff;
    const collarStandBaseClear = isCollaredShirt ? (hasOuterwear ? 0.0026 : 0.0034) : shoulderClear;
    if (!isStraplessTop && y > yBust) {
      const shoulderEdgeRx = torsoAt(yShoulder, isMale).rx + shoulderClear + (isOuterwear && !isSoftKnitOuter ? 0.003 : 0.0015);
      if (y >= yShoulder) {
        if (isCollaredShirt) {
          const ySeamHere = collarSeamBaseY(cosT, absSin);
          neckBlend = smoothstep(yShoulder, Math.max(yShoulder + 0.015, ySeamHere), y);
          neckSample = sampleAnatomicalNeckRing(Math.max(yShoulder, y), theta, isMale, collarStandBaseClear);
          const seamScale = hasOuterwear ? 0.92 : 1.0;
          targetRx = Math.max(
            neckSample.rx * seamScale,
            torso.rx + collarStandBaseClear * seamScale
          );
        } else if (isRoundNeckTop) {
          const yRimHere =
            effectiveHoodOn || resolvedNeckFinal === 'crew_neck' || resolvedNeckFinal === 'high_neck' || resolvedNeckFinal === 'boat_neck'
              ? crewNeckRimY(cosT)
              : (cosT <= 0 ? crewNeckRimY(cosT) : Math.max(yShoulder + 0.006, crewNeckFrontY));
          neckBlend = smoothstep(yShoulder, Math.max(yShoulder + 0.006, yRimHere), y);
          const neckClear = effectiveHoodOn
            ? (isHoodUnderOuter ? 0.0025 : Math.max(0.006, localOff))
            : (hasOuterwear ? 0.0026 : Math.max(0.0030, shoulderClear));
          const anatAtY = sampleAnatomicalNeckRing(Math.max(yShoulder, y), theta, isMale, neckClear);
          const outerCollarBoost = effectiveHoodOn
            ? (isHoodUnderOuter ? 0.0020 : Math.max(0.014, localOff * 1.05))
            : (isOuterwear ? shoulderClear * 0.45 : 0);
          const wideRimRx = resolvedNeckFinal === 'boat_neck'
            ? ((isMale ? 0.122 : 0.108) + (profile?.neckCutout?.hasOpenCutout ? clamp((profile.neckCutout.widthOverShoulder - 0.50) * 0.08, 0, 0.025) : 0))
            : 0;
          const rimEase = wideRimRx > anatAtY.rx
            ? (wideRimRx - anatAtY.rx) * Math.pow(neckBlend, 1.35)
            : 0;
          if (effectiveHoodOn) {
            // When wearing a hoodie UNDER an outer jacket/coat with Hood On, keep the inner
            // hoodie's upper shoulders & back collar tucked strictly inside the jacket shell
            // (zero trapPadHood bulge, minimal outerCollarBoost) so the hoodie never pokes
            // through the jacket while the raised hood welds 1:1 onto the neck opening.
            const rxCollarHood = (isMale ? (isHoodUnderOuter ? 0.068 : 0.076) : (isHoodUnderOuter ? 0.055 : 0.058)) + outerCollarBoost;
            const shoulderSlopeHood = Math.pow(neckBlend, isHoodUnderOuter ? 0.65 : 1.28);
            const trapPadHood = isHoodUnderOuter
              ? 0
              : Math.sin(neckBlend * Math.PI) * 0.010 * (1 - smoothstep(-0.05, 0.55, cosT));
            const innerShoulderRx = isHoodUnderOuter ? Math.min(shoulderEdgeRx, torso.rx + 0.002) : shoulderEdgeRx;
            targetRx = isHoodUnderOuter
              ? Math.max(anatAtY.rx, innerShoulderRx * (1 - shoulderSlopeHood) + rxCollarHood * shoulderSlopeHood)
              : Math.max(
                  anatAtY.rx,
                  shoulderEdgeRx * (1 - shoulderSlopeHood) + rxCollarHood * shoulderSlopeHood
                ) + trapPadHood;
            const czRound = isMale ? 0.000 : 0.019;
            const rzBackRound = (isMale ? (isHoodUnderOuter ? 0.060 : 0.073) : (isHoodUnderOuter ? 0.046 : 0.052)) + outerCollarBoost;
            const rzFrontRound = (isMale ? (isHoodUnderOuter ? 0.080 : 0.093) : (isHoodUnderOuter ? 0.066 : 0.075)) + outerCollarBoost;
            const zPureRound = cosT >= 0 ? czRound + rzFrontRound * cosT : czRound - rzBackRound * (-cosT);
            roundCollarZ = cosT >= 0 ? Math.max(zPureRound, anatAtY.z) : Math.min(zPureRound, anatAtY.z);
          } else {
            // Smoothly blend collar rim onto a clean elliptical throat ring so crew-neck tops
            // form a continuous O-ring around the base of the neck (zero lateral trapezius flare
            // and zero inward collarbone step-corners at ±60°).
            const baseTorsoRx = torso.rx + neckClear;
            if (!isOpenCutRoundNeck && resolvedNeckFinal === 'crew_neck' && isMale) {
              // Continuous male crew-neck O-ring right at the collar rim (`neckBlend -> 1`),
              // using high-power rim blend (`neckBlend^4`) so mid-trapezius rows (`row 1-2`)
              // retain full anatomical shoulder coverage while row 0 forms a smooth O-ring
              // with zero lateral flare and zero inward collarbone step-corners.
              const crewOvalRx = (0.072 + 0.004 * (1 - smoothstep(-0.20, 0.70, cosT))) + neckClear;
              const rimW = Math.pow(neckBlend, 4.0);
              const targetOvalRx = baseTorsoRx * (1 - rimW) + crewOvalRx * rimW;
              // Keep back/trapezius and mid-shoulder rows safely above anatomical skin
              const rimOnlyMask = Math.pow(neckBlend, 3.0) * smoothstep(-0.25, 0.25, cosT);
              const safeFloorRx = anatAtY.rx * (1 - rimOnlyMask) + Math.min(anatAtY.rx, crewOvalRx) * rimOnlyMask;
              targetRx = Math.max(safeFloorRx, targetOvalRx) + outerCollarBoost * Math.pow(neckBlend, 1.2);
            } else {
              const frontCollarW = smoothstep(-0.05, 0.45, cosT) * Math.pow(neckBlend, 0.85);
              const blendedRx = baseTorsoRx * (1 - frontCollarW) + anatAtY.rx * frontCollarW;
              targetRx = Math.max(anatAtY.rx, blendedRx + rimEase) + outerCollarBoost * Math.pow(neckBlend, 1.2);
            }
            roundCollarZ = anatAtY.z + (cosT >= 0 ? outerCollarBoost : -outerCollarBoost) * Math.pow(neckBlend, 1.2);
          }
        } else if (isSoftKnitOuter || isExplicitOpenFront) {
          const yRimHere = openFrontCollarRimY(cosT);
          neckBlend = smoothstep(yShoulder, Math.max(yShoulder + 0.008, yRimHere), y);
          const neckClearOuter = shoulderClear + 0.0025;
          neckSample = sampleAnatomicalNeckRing(Math.max(yShoulder, y), theta, isMale, neckClearOuter);
          targetRx = Math.max(torso.rx + neckClearOuter, neckSample.rx);
          roundCollarZ = neckSample.z;
        } else if (isLapelOuterwear) {
          const tCollar = smoothstep(yShoulder, yTop, y);
          const anatAtY = sampleAnatomicalNeckRing(Math.max(yShoulder, y), theta, isMale, Math.max(0.0035, shoulderClear));
          const neckRx = (isMale ? 0.094 : 0.078) + shoulderClear;
          // Monotonic collar floor: prevents front-half `anatAtY.rx` from pinching inward below
          // `neckRx` and creating inward-jutting triangular protrusions along the side of the neck.
          const collarFloorRx = Math.max(anatAtY.rx, neckRx);
          targetRx = Math.max(torso.rx + shoulderClear, collarFloorRx);
          neckBlend = tCollar;
          roundCollarZ = anatAtY.z;
        } else {
          const tCollar = smoothstep(yShoulder, yTop, y);
          const anatAtY = sampleAnatomicalNeckRing(Math.max(yShoulder, y), theta, isMale, Math.max(0.0035, shoulderClear));
          const neckRx = (resolvedNeck === 'halter' ? (isMale ? 0.075 : 0.065) : (isMale ? 0.096 : 0.080)) + shoulderClear;
          const wideBlend = Math.pow(tCollar, 1.35);
          targetRx = Math.max(
            torso.rx + shoulderClear,
            anatAtY.rx * (1 - wideBlend) + Math.max(anatAtY.rx, neckRx) * wideBlend
          );
          neckBlend = tCollar;
          roundCollarZ = anatAtY.z;
        }
      } else {
        const chestBaseRx = torso.rx + localOff + shoulderFitEase * 0.45;
        const ribRx = effHasSleeves
          ? (isSlimFitCut ? chestBaseRx : Math.max(chestBaseRx, (isMale ? 0.158 : 0.142) + localOff))
          : ((isMale ? 0.158 : 0.146) + localOff);
        const yArmpit = isMale ? 1.35 : 1.30;
        const tSh = smoothstep(yArmpit, yShoulder, y);
        const chestMidRx = Math.max(torso.rx + localOff, chestBaseRx * 0.55 + ribRx * 0.45);
        const sleekShoulderRx = chestMidRx * (1 - tSh) + shoulderEdgeRx * tSh;
        targetRx = Math.max(torso.rx + localOff, targetRx * (1 - tSh) + sleekShoulderRx * tSh);
      }
    }

    const x = targetRx * sinT;
    const czBase = envBelowHip ? envBelowHip.cz : (torso.cz || 0);
    let rawRzF = envBelowHip ? envBelowHip.rzFront + (isOuterwear && y < yWaist ? 0.008 : 0) : ((torso.rzFront || torso.rz) + localOff);
    let rawRzB = envBelowHip ? envBelowHip.rzBack + (isOuterwear && y < yWaist ? 0.008 : 0) : ((torso.rzBack || torso.rz) + localOff);
    if (hasOuterwear && !isTucked && !isStraplessTop && !isSweetheart && !isCrop && y < yBust + 0.04 && !envBelowHip) {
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
    if (isOuterwear && !hasOuterwear && y < yWaist) {
      rawRzB = Math.max(rawRzB, (torso.rzBack || torso.rz) + localOff + 0.010);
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
    const underOuterDepthScale = hasOuterwear ? 0.0 : 1.0;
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

    const backEase = (lowerTuckFlag ? (0.006 * Math.pow(1 - uTuck, 2)) : (isOuterwear ? 0.010 * underOuterDepthScale : 0.006 * underOuterDepthScale)) * (0.25 + 0.75 * collarDepthFade);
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
    const tuckPullF = 0;
    const tuckPullB = 0;
    const bodyRzF = Math.max(rawRzF + bustBump + frontPecAdd + fitEaseDepth + topPlacketBump - tuckPullF, isMale ? 0.068 : 0.062);
    const bodyRzB = Math.max(rawRzB + backScapulaAdd + backEase + (isOuterwear ? fitEaseDepth : 0) - tuckPullB, isMale ? 0.064 : 0.058);
    const bodyZ = isFront ? czBase + bodyRzF * frontCos : czBase - bodyRzB * backCos;
    const zTrapPad = ((neckSample || roundCollarZ !== null) && !isFront && !hasOuterwear)
      ? -Math.sin(neckBlend * Math.PI) * (isMale ? 0.008 : 0.005)
      : 0;
    const zBase = neckSample
      ? (bodyZ * (1 - neckBlend) + neckSample.z * neckBlend)
      : roundCollarZ !== null
        ? (bodyZ * (1 - neckBlend) + roundCollarZ * neckBlend)
        : bodyZ;
    const z = zBase + zTrapPad;
    const yTrapLift = ((isCollaredShirt || isRoundNeckTop || isSoftKnitOuter || isExplicitOpenFront || isLapelOuterwear) && y >= yShoulder && (neckSample || roundCollarZ !== null) && !hasOuterwear)
      ? Math.sin(neckBlend * Math.PI) * (isMale ? 0.005 : 0.003) * smoothstep(0.35, 0.90, absSin)
      : 0;

    return { x, y: y + yTrapLift, z, rx: targetRx, cz: neckSample ? (czBase * (1 - neckBlend) + neckSample.cz * neckBlend) : czBase };
  };

  const openFrontHalfXAt = (vN) => (isMale ? 0.058 : 0.052) + 0.008 * smoothstep(0.25, 0.95, vN);
  const openFrontThetaArr = isExplicitOpenFront ? new Float32Array(ny + 1) : null;
  const openFrontHalfThetaAt = (vN) => {
    const idxF = clamp(vN * ny, 0, ny);
    if (openFrontThetaArr) {
      const i0 = Math.floor(idxF);
      const i1 = Math.min(ny, i0 + 1);
      const f = idxF - i0;
      return openFrontThetaArr[i0] * (1 - f) + openFrontThetaArr[i1] * f;
    }
    return 0.35;
  };

  const useDenseShoulderRows = Boolean(
    isOuterwear && !isStraplessTop && (yTop - yBottom) > 0.72
  );
  for (let i = 0; i <= ny; i++) {
    const vLinear = i / ny; // 0 = top edge, 1 = bottom hem
    const vNorm = useDenseShoulderRows ? Math.pow(vLinear, 1.18) : vLinear;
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

    if (isExplicitOpenFront && openFrontThetaArr) {
      // Solve exact placket angle against the true torso/collar radius at this row
      // so the vertical front edges stay dead-straight in world X from collar to hem.
      const yPlacketTop = openFrontCollarRimY(0.75);
      const yEst = yPlacketTop - vNorm * (yPlacketTop - yBottom);
      const sampleRx = evalTorsoSurfaceAt(0.65, yEst, {
        lowerTuckFlag: isLowerTuck,
        hemMaskWidthScale: maskWidthScale,
      }).rx;
      openFrontThetaArr[i] = Math.asin(clamp(openFrontHalfXAt(vNorm) / Math.max(0.055, sampleRx), 0.18, 0.90));
    }

    for (let j = 0; j <= nx; j++) {
      const uFrac = j / nx;
      let theta;
      if (isExplicitOpenFront) {
        const openT = openFrontThetaArr[i];
        const thetaRaw = openT + uFrac * (2 * Math.PI - 2 * openT);
        theta = thetaRaw > Math.PI ? thetaRaw - 2 * Math.PI : thetaRaw;
      } else {
        theta = -Math.PI + uFrac * 2 * Math.PI;
      }
      const sinT = (!isExplicitOpenFront && (j === 0 || j === nx)) ? 0 : Math.sin(theta);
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
        isOpenVFrontHoodie
      ) {
        // Clean, smooth analytic V-shaped front collar for slightly open / zip hoodies
        // (zero jagged mask steps or throat skin collision, cleanly revealing the base layer underneath).
        const frontW = smoothstep(0.0, 0.72, cosT);
        const uV = clamp(absSin / 0.52, 0, 1);
        const vDip = (1 - uV) * (1 - smoothstep(0.74, 1.0, uV)) * (isMale ? 0.068 : 0.058) * frontW;
        yLocalTop = crewNeckRimY(cosT) - vDip;
      } else if (
        isRoundNeckTop &&
        (effectiveHoodOn || resolvedNeckFinal === 'crew_neck' || resolvedNeckFinal === 'high_neck')
      ) {
        // Snug round crew-neck / mock-neck / sewn-hoodie neckline hugging the anatomical
        // neck base 360° so no underlayer shows when a raised hood is sewn directly onto row `i = 0`.
        yLocalTop = crewNeckRimY(cosT);
      } else if (
        isRoundNeckTop &&
        (resolvedNeckFinal === 'v_neck' ||
          resolvedNeckFinal === 'scoop' ||
          resolvedNeckFinal === 'square' ||
          resolvedNeckFinal === 'boat_neck' ||
          resolvedNeckFinal === 'sweetheart')
      ) {
        const dipInfo = evaluatePhotoNecklineDip({
          resolvedNeck: resolvedNeckFinal,
          sinT,
          cosT,
          isMale,
          profile,
          isOuterwear,
          isTailoredBlazer,
          isKurta,
          interiorOpening: topInteriorOpening,
          garmentHeightM: yTop - yBottom,
          topVTop,
          topVBot,
        });
        const yEdgeBase = resolvedNeckFinal === 'boat_neck' ? crewNeckSideY : (isFront ? crewNeckSideY : crewNeckRimY(cosT));
        yLocalTop = yEdgeBase - dipInfo.dipY;
      } else if (isRoundNeckTop) {
        yLocalTop = crewNeckRimY(cosT);
      } else if (isButtonedVCardigan) {
        // Buttoned V-neck cardigan opens cleanly down to the top button (never a closed crew wall
        // displaying the flat-lay's inner back panel across the front chest).
        const uOpenC = clamp(Math.abs(theta) / 0.95, 0, 1);
        const dipC = Math.pow(1 - uOpenC, 1.20);
        yLocalTop = openFrontCollarRimY(cosT) - dipC * resolvedCardiganVDepth;
      } else if (isExplicitOpenFront || isSoftKnitOuter) {
        // Seamless fitted round collar hugging the anatomical neck base 360° (no shoulder gaps)
        // and flowing continuously into the vertical open-front placket edges.
        yLocalTop = openFrontCollarRimY(cosT);
      } else if (isLapelOuterwear) {
        // C1-smooth tailored lapel V-opening flowing linearly down the front chest to the
        // photo-calibrated top-button apex (`uOpen <= 0.68`) and filleting smoothly into the
        // side-neck standing collar seam (`|theta| = 1.15 rad`), keeping the shoulder crest
        // step < 5 mm while carving the inner back lining completely open.
        const uOpen = clamp(Math.abs(theta) / 1.15, 0, 1);
        const dip = (1 - uOpen) * (1 - smoothstep(0.68, 1.0, uOpen));
        yLocalTop = yTop - dip * resolvedLapelVDepth;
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
      // For lapel outerwear (trench coats, overcoats, blazers, tailored jackets), smoothly solve
      // the front-opening rim angle `thetaSurf` near the neckline (`vNorm < lapelRimVLimit`) so the
      // V-neck edge runs in a straight, monotonic diagonal from center chest `(x=0, y=yTop-vDepth)`
      // directly to the side-neck standing collar seam `(|theta|=1.15, y=yTop)` — eliminating
      // inward triangular side-neck protrusions without disturbing outer chest/shoulder rows.
      const lapelRimVLimit = resolvedLapelVDepth > 0.20 ? 0.22 : 0.14;
      let thetaSurf = theta;
      if (isLapelOuterwear && Math.abs(theta) > 1e-4 && Math.abs(theta) < 1.15 && vNorm < lapelRimVLimit) {
        const lapelSideTheta = 1.15;
        const sLap = clamp(Math.abs(theta) / lapelSideTheta, 0, 1);
        const rimBlend = 1 - smoothstep(0.0, lapelRimVLimit, vNorm);
        const collarFloorRx = (isMale ? 0.094 : 0.078) + (effShoulderOffset ?? effLayerOffset);
        const xSideNeck = collarFloorRx * Math.sin(lapelSideTheta);
        const xDesired = xSideNeck * Math.pow(sLap, 0.68);
        const probeRx = evalTorsoSurfaceAt(theta, y, {
          lowerTuckFlag: isLowerTuck,
          hemMaskWidthScale: maskWidthScale,
        }).rx;
        const thetaTarget = Math.sign(theta) * Math.asin(clamp(xDesired / Math.max(0.04, probeRx), 0, Math.sin(lapelSideTheta)));
        const edgeFade = 1 - smoothstep(0.86, 1.0, sLap);
        thetaSurf = theta + (thetaTarget - theta) * rimBlend * edgeFade;
      } else if (
        (isButtonedVCardigan || (isRoundNeckTop && (isOpenVFrontHoodie || (isOpenCutRoundNeck && resolvedNeckFinal !== 'boat_neck')))) &&
        Math.abs(theta) > 1e-4 &&
        Math.abs(theta) < 0.78 &&
        vNorm < 0.16
      ) {
        // Monotonic collar rim solver for open V-neck / scoop / square / sweetheart / buttoned cardigan:
        // prevents the sudden shoulder-to-chest rx jump across yShoulder from creating stepped
        // horizontal notch corners along the collarbones.
        const vSideTheta = isButtonedVCardigan ? 0.78 : 0.72;
        const sV = clamp(Math.abs(theta) / vSideTheta, 0, 1);
        const rimBlend = 1 - smoothstep(0.0, 0.16, vNorm);
        const sideCollarY = isButtonedVCardigan ? openFrontCollarRimY(Math.cos(vSideTheta)) : crewNeckRimY(Math.cos(vSideTheta));
        const sideCollarRx = evalTorsoSurfaceAt(vSideTheta, sideCollarY, {
          lowerTuckFlag: isLowerTuck,
          hemMaskWidthScale: maskWidthScale,
        }).rx;
        const xSideV = sideCollarRx * Math.sin(vSideTheta);
        const rimPower = (isButtonedVCardigan || isOpenVFrontHoodie || resolvedNeckFinal === 'v_neck') ? 0.90 : 0.82;
        const xDesired = xSideV * Math.pow(sV, rimPower);
        const probeRx = evalTorsoSurfaceAt(theta, y, {
          lowerTuckFlag: isLowerTuck,
          hemMaskWidthScale: maskWidthScale,
        }).rx;
        const thetaTarget = Math.sign(theta) * Math.asin(clamp(xDesired / Math.max(0.04, probeRx), 0, Math.sin(vSideTheta)));
        const edgeFade = 1 - smoothstep(0.88, 1.0, sV);
        thetaSurf = theta + (thetaTarget - theta) * rimBlend * edgeFade;
      }
      const surfPt = evalTorsoSurfaceAt(thetaSurf, y, {
        lowerTuckFlag: isLowerTuck,
        hemMaskWidthScale: maskWidthScale,
      });
      verts.push(surfPt.x, surfPt.y, surfPt.z);
      deformWeights.push(1.0);
      const isOpenVLapel = resolvedNeckFinal === 'v_neck';
      const maxLapelV = isOpenVLapel
        ? clamp((resolvedLapelVDepth / Math.max(0.35, yTop - yBottom)) * 1.10, 0.34, 0.54)
        : 0.22;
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
      const vLocal = (!isStraplessTop && (isRoundNeckTop || isLapelOuterwear || isButtonedVCardigan || resolvedNeckFinal === 'v_neck' || resolvedNeckFinal === 'scoop' || resolvedNeckFinal === 'square' || resolvedNeckFinal === 'boat_neck' || resolvedNeckFinal === 'sweetheart' || isCollaredShirt))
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
          if (isExplicitOpenFront && isFront) {
            // Skip the dark center back-interior strip in open-front flat-lay photos so the
            // left/right front garment edges map directly onto the crisp vertical placket strips.
            const openHalfUV = Math.min(Math.PI * 0.46, openFrontHalfThetaAt(vNorm));
            const uPlacketStart = Math.max(0.075, uHalfRing * 0.28);
            const sSign = theta >= 0 ? 1 : -1;
            const panelFrac = clamp((Math.abs(theta) - openHalfUV) / Math.max(0.25, Math.PI * 0.5 - openHalfUV), 0, 1);
            finalU = torsoUStart + sSign * (uPlacketStart + (uHalfRing - uPlacketStart) * panelFrac);
          } else {
            const uRaw = isStraplessTop ? (0.5 + sWrap * 0.44) : (torsoUStart + sWrap * uHalfRing);
            finalU = isFront ? uRaw : clamp(torsoUStart - sWrap * uHalfRing * 0.85, 0.04, 0.96);
          }
        }
        if (shellMask && !isStraplessTop && effHasSleeves && vLocal < 0.76 && !isSpreadSleeveTop) {
          const [trunkUMin, trunkUMax] = sampleOpaqueUSpan(shellMask, vLocal, 'trunk');
          finalU = clamp(finalU, trunkUMin, trunkUMax);
        }
      }
      if (isFront && !isStraplessTop && !isExplicitOpenFront && isOpenCutInteriorOpening && topInteriorOpening?.hasInteriorOpening) {
        finalU = pushFrontUvOutsideInteriorCavity(finalU, vLocal, topInteriorOpening, theta, uHalfRing);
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

  const isQuadInOpenFront = (vN, thetaMid, cosMid) =>
    Boolean(isExplicitOpenFront && cosMid > 0 && Math.abs(thetaMid) < openFrontHalfThetaAt(vN));

  const sideStripOpenT = (useSideTile && isExplicitOpenFront) ? openFrontHalfThetaAt(0.5) : null;
  const sideThetaMidAtCol = (j) => {
    if (sideStripOpenT !== null) {
      const thetaRaw = sideStripOpenT + ((j + 0.5) / nx) * (2 * Math.PI - 2 * sideStripOpenT);
      return thetaRaw > Math.PI ? thetaRaw - 2 * Math.PI : thetaRaw;
    }
    return -Math.PI + ((j + 0.5) / nx) * 2 * Math.PI;
  };

  for (let i = 0; i < ny; i++) {
    const vMid = (i + 0.5) / ny;
    const openTMid = isExplicitOpenFront ? openFrontHalfThetaAt(vMid) : 0;
    for (let j = 0; j < nx; j++) {
      const a = i * (nx + 1) + j;
      const b = a + 1;
      const c = a + (nx + 1);
      const d = c + 1;
      let thetaMid;
      if (isExplicitOpenFront) {
        const thetaRaw = openTMid + ((j + 0.5) / nx) * (2 * Math.PI - 2 * openTMid);
        thetaMid = thetaRaw > Math.PI ? thetaRaw - 2 * Math.PI : thetaRaw;
      } else {
        thetaMid = -Math.PI + ((j + 0.5) / nx) * 2 * Math.PI;
        if (isQuadInOpenFront(vMid, thetaMid, Math.cos(thetaMid))) continue;
      }
      const cosMid = useSideTile ? Math.cos(sideThetaMidAtCol(j)) : Math.cos(thetaMid);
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

  // Vertical turned-under placket thickness strips framing the left & right edges of open-front garments
  if (isExplicitOpenFront) {
    const leftEdgeVerts = new Int32Array(ny + 1);
    const rightEdgeVerts = new Int32Array(ny + 1);
    for (let i = 0; i <= ny; i++) {
      // With continuous open-front parameterization, j=0 is right placket (+openT) and j=nx is left placket (-openT)
      rightEdgeVerts[i] = i * (nx + 1);
      leftEdgeVerts[i] = i * (nx + 1) + nx;
    }
    const buildPlacketReturn = (edgeArr, sideSign) => {
      const base = verts.length / 3;
      const returnIn = 0.0045;
      const returnLat = 0.0030;
  for (let i = 0; i <= ny; i++) {
        const vi = edgeArr[i];
        const px = verts[vi * 3];
        const py = verts[vi * 3 + 1];
        const pz = verts[vi * 3 + 2];
        const uE = uvs[vi * 2] ?? 0.5;
        const vE = uvs[vi * 2 + 1] ?? 0.5;
        verts.push(px, py, pz);
        uvs.push(uE, vE);
        deformWeights.push(1.0);
        lapelProfiles.push(0.0, 0.0, 0.0, 0.0);
        clothArcs.push(uE * 0.65, vE * 0.65);

        const czY = torsoAt(Math.max(0.65, py), isMale).cz;
        const dx = px;
        const dz = pz - czY;
        const rLen = Math.hypot(dx, dz) || 1;
        verts.push(
          px - (dx / rLen) * returnIn + sideSign * returnLat,
          py,
          pz - (dz / rLen) * returnIn
        );
        uvs.push(clamp(uE + sideSign * 0.006, 0.02, 0.98), vE);
        deformWeights.push(1.0);
        lapelProfiles.push(0.0, 0.0, 0.0, 0.0);
        clothArcs.push(uE * 0.65, vE * 0.65);
      }
      for (let i = 0; i < ny; i++) {
        const a = base + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = c + 1;
        if (sideSign < 0) frontIndices.push(a, c, b, b, c, d);
        else frontIndices.push(a, b, c, b, d, c);
      }
    };
    buildPlacketReturn(leftEdgeVerts, -1);
    buildPlacketReturn(rightEdgeVerts, 1);
  }

  // Sleeves (anatomical diagonal arm-axis tubes with orthonormal cross-sections embedded cleanly into deltoid root)
  const torsoVertCount = (ny + 1) * (nx + 1);
  let topShoulderRx = torsoAt(yShoulder, isMale).rx + (effShoulderOffset ?? effLayerOffset) + (isOuterwear ? 0.003 : 0.0015);
  let sleeveEndVertCount = torsoVertCount;
  let hasMappedSleeveUvs = false;
  let sleeveSeamWeldPairs = null;
  const hasAppendedSleeves = effHasSleeves && effSleeveFactor > 0.05;
  if (hasAppendedSleeves) {
    const sleeveShoulderOff = effShoulderOffset ?? effLayerOffset;
    const sleeveEase = Math.min(0.011, sleeveShoulderOff * 0.45 + fitEase * 0.20 + (isOuterwear ? 0.0035 : 0.003));
    topShoulderRx = torsoAt(yShoulder, isMale).rx + sleeveShoulderOff + (isOuterwear ? 0.003 : 0.0015);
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
      effLayerOffset: sleeveShoulderOff,
      isOuterwear,
      isCoatSleeve: Boolean(isCoatOuter),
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
      thetaMidAtCol: sideThetaMidAtCol,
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
        let thetaMid;
        if (isExplicitOpenFront) {
          const openTBot = openFrontHalfThetaAt(1.0);
          const thetaRaw = openTBot + ((k + 0.5) / nx) * (2 * Math.PI - 2 * openTBot);
          thetaMid = thetaRaw > Math.PI ? thetaRaw - 2 * Math.PI : thetaRaw;
        } else {
          thetaMid = -Math.PI + ((k + 0.5) / nx) * 2 * Math.PI;
          if (isQuadInOpenFront(1.0, thetaMid, Math.cos(thetaMid))) return;
        }
        const cosMid = useSideTile ? Math.cos(sideThetaMidAtCol(k)) : Math.cos(thetaMid);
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
        const cosMid = useSideTile ? Math.cos(sideThetaMidAtCol(k)) : Math.cos(thetaMid);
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
        const zInterp = z0 * (1 - frac) + z1 * frac;
        // Always weld 1:1 onto the hoodie's torso neckline row `i = 0` with zero Z detachment gap,
        // both solo and when layered under an outer jacket/coat!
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
      // flush OVER the upper back & collar of outerwear (jacket/coat) as a realistic upside-down
      // rounded-corner triangle (broad upper shoulders tapering to a softly rounded point).
      const nyHood = 16;
      const nxHood = 24;
      const yNapeCenter = isMale ? 1.528 : 1.450;
      const yNapeSide = isMale ? 1.516 : 1.438;
      const yCrestCenter = isMale ? 1.524 : 1.446;
      const yCrestSide = isMale ? 1.508 : 1.432;
      const yBotCowl = isMale ? 1.335 : 1.268;
      const rxCollar = isMale ? 0.092 : 0.076;
      const rxShoulderMax = isMale ? 0.148 : 0.128;
      const rxTip = isMale ? 0.034 : 0.028;
      const effOuterClr = Math.max(resolvedOuterClearance, 0.038);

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

          const collarArchLift = Math.sin(collarExitT * Math.PI) * (isMale ? 0.012 : 0.010) * (0.45 + 0.55 * archS);
          const xH = neckPt.x * (1 - exitSmooth) + xDrape * exitSmooth;
          const yH = (neckPt.y * (1 - exitSmooth) + yDrape * exitSmooth) + collarArchLift;

          const sl = torsoAt(Math.max(0.65, yH), isMale);
          const rxOuter = sl.rx + effOuterClr + 0.010;
          const rzOuterBack = (sl.rzBack || sl.rz) + effOuterClr + 0.012;
          const latRatio = clamp(Math.abs(xH) / Math.max(0.06, rxOuter), 0, 0.95);
          const zOuterSurf = sl.cz - rzOuterBack * Math.pow(Math.max(0, 1 - latRatio * latRatio), 0.28);

          const collarRoll = Math.sin(collarExitT * Math.PI * 0.5) * (1 - smoothstep(0.16, 0.42, v)) * 0.015 * Math.pow(archS, 0.65);
          const bodyLoft = (0.012 + 0.022 * foldArch) * Math.pow(archS, 0.68) * (1 - 0.45 * tipRound);
          const centerCrease = 0.005 * Math.exp(-Math.pow(s / 0.22, 2)) * foldArch;
          const edgeClear = 0.012;
          const zDrape = zOuterSurf - edgeClear - Math.max(0, collarRoll + bodyLoft - centerCrease);

          const zNape = Math.min(neckPt.z - 0.014, zOuterSurf + 0.002 * (1 - absS) - 0.006 * absS);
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
  } else if (isLapelOuterwear && !effectiveIsHooded && collarIndices.length === 0) {
    // Physical 3D tailored standing collar band for ALL lapel outerwear (trench coats, overcoats,
    // peacoats, blazers, and tailored jackets — both women & men, all colors, onboarding + Closet).
    // Eliminates flat crew-neck back silhouettes and detached inward-pointing front lapel corners.
    const nxLap = 40;
    const nyLap = 5; // 0: base seam | 1: mid outer | 2: top outer crest | 3: inner crest | 4: inner base
    const gapFront = 1.15; // ~66° side-neck: continues the front V-opening smoothly into the back collar with zero protrusions
    const lapStandH = isMale ? 0.042 : 0.038;
    const lapThick = 0.0085;
    const lapClear = 0.006 + effLayerOffset * 0.45;
    collarVertStart = verts.length / 3;
    for (let r = 0; r < nyLap; r++) {
      const vLap = r === 0 ? 0.06 : (r === 1 ? 0.30 : (r === 2 ? 0.50 : (r === 3 ? 0.64 : 0.90)));
      for (let j = 0; j <= nxLap; j++) {
        const s = j / nxLap;
        // Sweep around back/sides from left side-neck (+gapFront) through back (PI) to right (2*PI - gapFront)
        const theta = gapFront + s * (2 * Math.PI - 2 * gapFront);
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        // Sample the exact welded torso neckline row (i=0) so the collar base NEVER floats above
        // the back/side coat shoulders or leaves a tear/gap from any camera angle.
        const wrapped = ((theta + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
        const jF = (wrapped / (2 * Math.PI)) * nx;
        const j0 = Math.floor(jF);
        const j1 = Math.min(nx, j0 + 1);
        const jf = jF - j0;
        const bx = verts[j0 * 3] * (1 - jf) + verts[j1 * 3] * jf;
        const by = verts[j0 * 3 + 1] * (1 - jf) + verts[j1 * 3 + 1] * jf;
        const bz = verts[j0 * 3 + 2] * (1 - jf) + verts[j1 * 3 + 2] * jf;
        const rLen = Math.hypot(bx, bz) || 1;
        const seamX = bx + (bx / rLen) * 0.0012;
        const seamZ = bz + (bz / rLen) * 0.0012;
        // Slope-matched ramp from 0 at side-neck (s=0 / s=1) continuing the front V-opening slope into the nape
        const endDist = Math.min(s, 1 - s);
        const tLin = clamp(endDist / 0.36, 0, 1);
        const taper = tLin * 0.65 + smoothstep(0.0, 1.0, tLin) * 0.35;
        const backBoost = 0.85 + 0.15 * (1 - smoothstep(-0.35, 0.65, cosT));
        const hHere = lapStandH * taper * backBoost;
        // Gentle outward roll toward top crest so tailored collar hugs & flares cleanly off neck
        const rollOut = (isCoatOuter ? 0.006 : 0.004) * taper;
        const neckOut = sampleAnatomicalNeckRing(by + hHere, theta, isMale, lapClear + lapThick + rollOut);
        const neckIn = sampleAnatomicalNeckRing(by + hHere, theta, isMale, lapClear);
        const neckBaseIn = sampleAnatomicalNeckRing(by + 0.002, theta, isMale, Math.max(0.002, lapClear - 0.002));
        // Collapse ALL rows smoothly into the torso lapel seam at s=0 / s=1 (zero sticking-out notch!)
        let px, py, pz;
        if (r === 0) {
          px = seamX;
          py = by;
          pz = seamZ;
        } else if (r === 1) {
          const tx = bx * 0.28 + neckOut.x * 0.72;
          const tz = bz * 0.28 + neckOut.z * 0.72;
          px = seamX * (1 - taper) + tx * taper;
          py = by + hHere * 0.54;
          pz = seamZ * (1 - taper) + tz * taper;
        } else if (r === 2) {
          px = seamX * (1 - taper) + neckOut.x * taper;
          py = by + hHere;
          pz = seamZ * (1 - taper) + neckOut.z * taper;
        } else if (r === 3) {
          px = seamX * (1 - taper) + neckIn.x * taper;
          py = by + hHere * 0.94;
          pz = seamZ * (1 - taper) + neckIn.z * taper;
        } else {
          px = seamX * (1 - taper) + neckBaseIn.x * taper;
          py = by + 0.002 * taper;
          pz = seamZ * (1 - taper) + neckBaseIn.z * taper;
        }
        verts.push(px, py, pz);
        uvs.push(clamp(0.18 + s * 0.64, 0.04, 0.96), clamp(topVTop - 0.02 - vLap * 0.06, 0.04, 0.96));
        deformWeights.push(1.0);
        lapelProfiles.push(0.45, Math.min(1, r / 2), taper, sinT >= 0 ? 1.0 : -1.0);
        clothArcs.push(s * 0.46, (r / (nyLap - 1)) * 0.04);
      }
    }
    for (let r = 0; r < nyLap - 1; r++) {
      for (let j = 0; j < nxLap; j++) {
        const a = collarVertStart + r * (nxLap + 1) + j;
        const b = a + 1;
        const c = a + (nxLap + 1);
        const d = c + 1;
        collarIndices.push(a, b, c, b, d, c);
      }
    }
  }

  let allIndices = tileIndices.length > 0
    ? [...frontIndices, ...backIndices, ...tileIndices]
    : [...frontIndices, ...backIndices];
  geo.setIndex(null);
  const detailIndices = (effectiveIsHooded && hoodIndices.length > 0)
    ? hoodIndices
    : (collarIndices.length > 0 ? collarIndices : hoodIndices);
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
    isSlimFit: Boolean(isSlimFitCut && !isOverCoat),
    isOuterwear: Boolean(isOuterwear),
    isInnerLayer: Boolean(hasOuterwear),
    pullHoodOverOuterwear: Boolean(shouldPullHoodOverOuter),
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
    isOpenFront: isExplicitOpenFront,
    isSoftKnitOuter,
    openFrontHalfTheta: isExplicitOpenFront ? 0.28 : 0,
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
  const yBackTop = isMale ? 1.778 : 1.686;
  const yBackNape = isMale ? 1.534 : 1.447;
  const ySideNape = isMale ? 1.531 : 1.444;
  const yFrontThroat = isMale ? 1.488 : 1.421;
  const zBackOcc = isMale ? -0.120 : -0.114;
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
    const yShoulder = isMale ? 1.474 : 1.392;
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
    const zUpper =
      czHead +
      (zF - czHead) * Math.cos(t * Math.PI * 0.5) +
      (zB - czHead) * Math.sin(t * Math.PI * 0.5);

    const seamW = Math.pow(smoothstep(0.56, 1.0, absS), 1.45);
    const dySeam = pSeam.y - (pSeamFront.y * (1 - t) + pSeamBack.y * t);
    const dzSeam =
      pSeam.z -
      (czHead +
        (pSeamFront.z - czHead) * Math.cos(t * Math.PI * 0.5) +
        (pSeamBack.z - czHead) * Math.sin(t * Math.PI * 0.5));

    let x = xUpper * (1 - seamW * Math.sin(t * Math.PI * 0.5)) + pSeam.x * seamW;
    // Lower-lateral cheek/ear drape fullness fading strictly to 0 along the sewn collar seam (`|s| -> 1`)
    // so bob/medium side hair stays comfortably enclosed inside the raised hood wall.
    const sideFullness =
      (isMale ? 0.006 : 0.0095) *
      Math.sin(t * Math.PI) *
      smoothstep(0.32, 0.72, absS) *
      (1 - smoothstep(0.86, 1.0, absS));
    x += signS * sideFullness;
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

// ─── Photo-Silhouette 3D Hat / Headwear Builder (extracted to headwearBuilder3D.js, ADR-0043) ───
export function createRealisticHeadwearGeometry(options = {}) {
  return buildRealisticHeadwearGeometry(options, {
    defaultGetTorsoSlice,
    sampleAnatomicalNeckRing,
    clamp,
    smoothstep,
    sampleOpaqueUSpan,
    clampHeadwearVerticesToRaisedHood,
  });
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
  const yShoulder = isMale ? 1.474 : 1.392;
  const yTop = isOveralls
    ? (isMale ? 1.32 : 1.28)
    : isStrapless
      ? (isMale ? 1.33 : 1.29)
      : (resolvedNeck === 'high_neck' ? (isMale ? 1.54 : 1.45) : (isMale ? 1.508 : 1.430));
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
  const jumpsuitInterior = topUvLayout?.interiorOpening || null;
  const jumpsuitOpenCut = !isOveralls && !isStrapless && (
    resolvedNeck === 'v_neck' || resolvedNeck === 'scoop' || resolvedNeck === 'square'
  );
  const jumpsuitPhotoDepthM = (
    jumpsuitOpenCut &&
    jumpsuitInterior?.hasInteriorOpening &&
    !jumpsuitInterior.isFullHeightOpenFront &&
    Number.isFinite(jumpsuitInterior.vFrontCollarRim)
  )
    ? clamp(((0.96 - jumpsuitInterior.vFrontCollarRim) / 0.48) * (yTop - yCrotch), 0.08, isMale ? 0.25 : 0.23)
    : null;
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
      } else if (!isStrapless && (resolvedNeck === 'v_neck' || resolvedNeck === 'scoop' || resolvedNeck === 'square')) {
        let dipTop = 0;
        if (isFront) {
          if (resolvedNeck === 'v_neck' && absSin < 0.56) {
            const vDipJ = jumpsuitPhotoDepthM !== null ? clamp(Math.max(0.145, jumpsuitPhotoDepthM), 0.145, isMale ? 0.24 : 0.22) : 0.145;
            dipTop = (1 - absSin / 0.56) * vDipJ * cosT;
          } else if (resolvedNeck === 'scoop' && absSin < 0.56) {
            const sDipJ = jumpsuitPhotoDepthM !== null ? clamp(Math.max(0.095, jumpsuitPhotoDepthM), 0.095, 0.175) : 0.095;
            const t = absSin / 0.56;
            dipTop = (1 - t * t) * sDipJ * cosT;
          } else if (resolvedNeck === 'square' && absSin < 0.46) {
            const sqDipJ = jumpsuitPhotoDepthM !== null ? clamp(Math.max(0.085, jumpsuitPhotoDepthM), 0.085, 0.165) : 0.085;
            dipTop = (1 - smoothstep(0.34, 0.46, absSin)) * sqDipJ * cosT;
          }
        }
        const yLocalTopJ = yTop - dipTop;
        y = yLocalTopJ - vNorm * (yLocalTopJ - yCrotch);
      }

      const localSlice = (yBase - y > 0.004) ? getTorsoSlice(Math.max(0.65, y), isMale) : slice;
      const rxLocal = (yBase - y > 0.004)
        ? ((localSlice.rx + effLayerOff + easeBonus * (1 - sPelvisBlend)) * (1 - sPelvisBlend) + legOuterEdge * sPelvisBlend)
        : rx;
      const czLocal = localSlice.cz;
      const rzFLocal = (localSlice.rzFront || localSlice.rz) + effLayerOff + easeBonus * 0.65 * (1 - sPelvisBlend);
      const rzBLocal = (localSlice.rzBack || localSlice.rz) + effLayerOff + easeBonus * 0.65 * (1 - sPelvisBlend);

      const xOval = rxLocal * sinT;
      const bustBulge = !isMale && y >= 1.15 && y <= 1.32 && isFront
        ? (0.014 + 0.018 * Math.exp(-Math.pow((absSin - 0.45) / 0.34, 2))) * smoothstep(1.15, 1.24, y) * (1 - smoothstep(1.26, 1.32, y))
        : 0;
      const placketBump = effHasFrontOpening && isFront && (effClosureStyle === 'button_up' || effClosureStyle === 'zip_up') && absSin < 0.07
        ? 0.0024 * (1 - absSin / 0.07)
        : 0;
      let zOval = isFront
        ? czLocal + (rzFLocal + bustBulge + placketBump) * Math.pow(Math.max(0, cosT), 0.62)
        : czLocal - rzBLocal * Math.pow(Math.max(0, -cosT), 0.60);
      let xFinalOval = xOval;
      if (!isOveralls && !isStrapless && y > yShoulder) {
        const anat = sampleAnatomicalNeckRing(y, theta, isMale, Math.min(effLayerOff, 0.005));
        const b = smoothstep(yShoulder, yTop, y);
        xFinalOval = xOval * (1 - b) + anat.x * b;
        zOval = zOval * (1 - b) + anat.z * b;
      }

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

      verts.push(xFinalOval, y, z);
      const vLocalJ = jumpsuitOpenCut
        ? clamp(0.96 - clamp((yTop - y) / Math.max(0.15, yTop - yCrotch), 0, 1) * 0.48, 0.02, 0.96)
        : clamp(vTex, 0.02, 0.98);
      let uT = 0.5 + sinT * 0.42;
      if (isFront && jumpsuitOpenCut && jumpsuitInterior?.hasInteriorOpening) {
        uT = pushFrontUvOutsideInteriorCavity(uT, vLocalJ, jumpsuitInterior, theta, 0.42);
      }
      uvs.push(clamp(uT, 0.02, 0.98), vLocalJ);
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
  const yShoulder = isMale ? 1.474 : 1.392;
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
    yTopOut = isStrapless ? (isMale ? 1.33 : 1.29) : (isMale ? 1.495 : 1.425);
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
  const isStockings = normSubtype === 'stockings';
  const isLegWarmers = normSubtype === 'leg_warmers';
  const lowerText = `${garmentText} ${garment?.title || ''} ${garment?.name || ''}`.toLowerCase();
  let effHeight = sockHeight ? String(sockHeight).toLowerCase().trim() : '';
  if (!isTights && !effHeight) {
    if (isStockings || /\b(?:thigh[\s-]?high|over[\s-]?the[\s-]?knee|stay[\s-]?ups?|hold[\s-]?ups?)\b|ירך/i.test(lowerText)) effHeight = 'thigh_high';
    else if (isLegWarmers || /\b(?:knee[\s-]?high|knee[\s-]?sock)\b|עד\s*הברך|ברך/i.test(lowerText)) effHeight = 'knee_high';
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
  const soleY = isLegWarmers ? Math.max(foot.ankleY - 0.01, 0.085) : Math.max(-0.006, foot.soleBottomY - effOff * 0.25);

  const pushTri = (a, b, c, isFront, flip) => {
    const arr = isFront ? frontIndices : backIndices;
    if (flip) arr.push(a, c, b);
    else arr.push(a, b, c);
  };

  for (const side of [-1, 1]) {
    const flip = side < 0;

    // 1. Watertight Foot Enclosure along FOOT_PROFILE (heel -> toe; skipped for open-foot leg warmers)
    if (!isLegWarmers) {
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
    } // end !isLegWarmers

    // 2. Leg Shaft Tube (ankle -> yShaftTop, with lace cuff on stockings or slouch knit on leg warmers)
    const nyShaft = Math.max(8, Math.round((yShaftTop - foot.ankleY) * 26));
    const nxShaft = 20;
    const shaftStart = verts.length / 3;
    for (let i = 0; i <= nyShaft; i++) {
      const t = i / nyShaft;
      const y = foot.ankleY + t * (yShaftTop - foot.ankleY);
      const sl = getLegSlice(y, isMale);
      const cx = side * sl.cx;
      const laceCuff = isStockings && y >= yShaftTop - 0.048 ? 0.0028 * (0.6 + 0.4 * Math.sin(t * Math.PI * 10)) : 0;
      const slouchRip = isLegWarmers ? (0.0055 + 0.0032 * Math.sin(t * Math.PI * 7)) : 0;
      const cuffRib = !isTights && !isStockings && !isLegWarmers && y >= yShaftTop - 0.028 ? 0.0018 : 0;
      const rx = sl.r + effOff + cuffRib + laceCuff + slouchRip;
      const rzF = (sl.rzFront || sl.r) + effOff + cuffRib + laceCuff + slouchRip;
      const rzB = (sl.rzBack || sl.r) + effOff + cuffRib + laceCuff + slouchRip;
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
    subtype: isTights ? 'tights' : isStockings ? 'stockings' : isLegWarmers ? 'leg_warmers' : 'socks',
    sockHeight: isTights ? 'waist' : effHeight,
    yTop: yWaistTop,
    yBottom: soleY,
  };
  return geo;
}

// ─── 7. Parametric 3D Garter Belt & Thigh Garter Builder ───

/**
 * Builds watertight 3D garter lingerie geometry:
 *  - `garter_belt`: contoured lace waist/high-hip band (y ≈ 0.94..1.035 F) + 4 vertical
 *    suspender straps bridging smoothly down to upper thighs (y ≈ 0.72 F) with clasp tabs.
 *  - `thigh_garter`: single contoured lace ring around the upper right thigh (y ≈ 0.68..0.725 F)
 *    with a sculpted front ribbon bow/rosette.
 */
export function createRealisticGarterGeometry({
  isMale = false,
  layerOffset = 0.005,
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

  const lowerText = `${garmentText} ${garment?.title || ''} ${garment?.name || ''} ${garment?.sub_category || ''} ${garment?.item_type || ''}`.toLowerCase();
  const isThighGarterOnly =
    /\b(?:thigh\s*garter|bridal\s*garter|wedding\s*garter|leg\s*garter)\b|בירית\s*ירך/iu.test(lowerText) &&
    !/\b(?:belt|suspender)\b|חגורת/iu.test(lowerText);
  const effOff = clamp(Number.isFinite(layerOffset) ? layerOffset : 0.005, 0.002, 0.015);

  if (isThighGarterOnly) {
    const yBot = isMale ? 0.70 : 0.68;
    const yTop = isMale ? 0.745 : 0.725;
    const ny = 4;
    const nx = 28;
  for (let i = 0; i <= ny; i++) {
      const t = i / ny;
      const y = yBot + t * (yTop - yBot);
      const sl = getLegSlice(y, isMale);
      const cx = sl.cx;
      const laceWave = (i === 0 || i === ny) ? 0.0014 : 0;
      const rx = sl.r + effOff + laceWave;
      const rzF = (sl.rzFront || sl.r) + effOff + laceWave;
      const rzB = (sl.rzBack || sl.r) + effOff + laceWave;
      for (let j = 0; j <= nx; j++) {
        const theta = -Math.PI + (j / nx) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        verts.push(
          cx + rx * sinT,
          y + (i === 0 ? Math.sin(theta * 12) * 0.002 : 0),
          cosT >= 0 ? sl.cz + rzF * cosT : sl.cz + rzB * cosT
        );
        uvs.push(clamp(j / nx, 0.02, 0.98), clamp(t, 0.02, 0.98));
      }
    }
    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nx; j++) {
        const a = i * (nx + 1) + j, b = a + 1, c = a + nx + 1, d = c + 1;
        const isFront = Math.cos(-Math.PI + ((j + 0.5) / nx) * 2 * Math.PI) >= 0;
        if (isFront) frontIndices.push(a, b, c, b, d, c);
        else backIndices.push(a, b, c, b, d, c);
      }
    }
    // Small front ribbon bow on thigh garter
    const midSl = getLegSlice((yBot + yTop) * 0.5, isMale);
    const bowY = (yBot + yTop) * 0.5;
    const bowZ = midSl.cz + (midSl.rzFront || midSl.r) + effOff + 0.006;
    const bowStart = verts.length / 3;
    for (const s of [-1, 1]) {
      verts.push(midSl.cx, bowY, bowZ); uvs.push(0.5, 0.5);
      verts.push(midSl.cx + s * 0.020, bowY + 0.009, bowZ + 0.002); uvs.push(0.5 + s * 0.15, 0.65);
      verts.push(midSl.cx + s * 0.020, bowY - 0.009, bowZ + 0.002); uvs.push(0.5 + s * 0.15, 0.35);
      frontIndices.push(bowStart + (s > 0 ? 3 : 0), bowStart + (s > 0 ? 4 : 1), bowStart + (s > 0 ? 5 : 2));
    }
    const allIdx = [...frontIndices, ...backIndices];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIdx), 1));
    geo.clearGroups();
    geo.addGroup(0, frontIndices.length, 0);
    geo.addGroup(frontIndices.length, backIndices.length, 1);
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    geo.userData = { archetype: 'thigh_garter', yTop, yBottom: yBot };
    return geo;
  }

  // Garter Belt: contoured lace waist/hip band + 4 suspender straps down to upper thighs
  const yBandBot = isMale ? 0.96 : 0.94;
  const yBandTop = isMale ? 1.055 : 1.035;
  const nyBand = 6;
  const nxBand = 40;
  for (let i = 0; i <= nyBand; i++) {
    const t = i / nyBand;
    const y = yBandBot + t * (yBandTop - yBandBot);
    const sl = getTorsoSlice(y, isMale);
    const rx = sl.rx + effOff;
    const rzF = (sl.rzFront || sl.rz) + effOff;
    const rzB = (sl.rzBack || sl.rz) + effOff;
    for (let j = 0; j <= nxBand; j++) {
      const theta = -Math.PI + (j / nxBand) * 2 * Math.PI;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const scallop = i === 0 ? Math.sin(theta * 14) * 0.004 : 0;
      const x = rx * sinT;
      const z = cosT >= 0
        ? sl.cz + rzF * Math.pow(Math.max(0, cosT), 0.65)
        : sl.cz - rzB * Math.pow(Math.max(0, -cosT), 0.62);
      verts.push(x, y + scallop, z);
      uvs.push(clamp(0.5 + sinT * 0.44, 0.02, 0.98), clamp(0.45 + t * 0.48, 0.02, 0.98));
    }
  }
  for (let i = 0; i < nyBand; i++) {
    for (let j = 0; j < nxBand; j++) {
      const a = i * (nxBand + 1) + j, b = a + 1, c = a + nxBand + 1, d = c + 1;
      const isFront = Math.cos(-Math.PI + ((j + 0.5) / nxBand) * 2 * Math.PI) >= 0;
      if (isFront) frontIndices.push(a, b, c, b, d, c);
      else backIndices.push(a, b, c, b, d, c);
    }
  }

  // 4 suspender straps (front-L, front-R, back-L, back-R) down to upper thighs
  const yStrapBot = isMale ? 0.74 : 0.72;
  const strapHalfW = 0.009;
  const nStrapSteps = 8;
  for (const side of [-1, 1]) {
    for (const faceSign of [1, -1]) {
      const strapStart = verts.length / 3;
      const bandSl = getTorsoSlice(yBandBot, isMale);
      const thighSl = getLegSlice(yStrapBot, isMale);
      const topX = side * bandSl.rx * 0.56;
      const botX = side * thighSl.cx;
      const topZ = bandSl.cz + faceSign * ((faceSign > 0 ? (bandSl.rzFront || bandSl.rz) : (bandSl.rzBack || bandSl.rz)) * 0.84 + effOff + 0.002);
      const botZ = thighSl.cz + faceSign * ((faceSign > 0 ? (thighSl.rzFront || thighSl.r) : (thighSl.rzBack || thighSl.r)) + effOff + 0.002);
      for (let i = 0; i <= nStrapSteps; i++) {
        const t = i / nStrapSteps;
        const y = yBandBot + t * (yStrapBot - yBandBot);
        const bulge = Math.sin(t * Math.PI) * 0.012 * faceSign;
        const x = topX + (botX - topX) * t;
        const z = topZ + (botZ - topZ) * t + bulge;
        verts.push(x - strapHalfW, y, z);
        uvs.push(0.45, clamp(0.45 - t * 0.35, 0.02, 0.98));
        verts.push(x + strapHalfW, y, z);
        uvs.push(0.55, clamp(0.45 - t * 0.35, 0.02, 0.98));
      }
      for (let i = 0; i < nStrapSteps; i++) {
        const a = strapStart + i * 2, b = a + 1, c = a + 2, d = a + 3;
        if (faceSign > 0) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, b, c, b, d, c);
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
    archetype: 'garter_belt',
    yTop: yBandTop,
    yBottom: yStrapBot,
  };
  return geo;
}
