/**
 * Pure metric avatar anatomy profiles, GLB asset URLs, and geometric
 * skin-retraction / slicing helpers (Three.js-free, React-free).
 */

export const MALE_GLB_URL = '/models/avatar_male_1.glb?v=mblab4';
export const FEMALE_GLB_URL = '/models/avatar_female_1.glb?v=mblab4';

export const DEFAULT_TORSO_FEMALE = [
  { y: 1.46,  rx: 0.054, cz: 0.022, rz: 0.050, rzFront: 0.050, rzBack: 0.050 },
  { y: 1.435, rx: 0.058, cz: 0.018, rz: 0.050, rzFront: 0.050, rzBack: 0.050 },
  { y: 1.420, rx: 0.089, cz: 0.012, rz: 0.052, rzFront: 0.052, rzBack: 0.052 },
  { y: 1.405, rx: 0.149, cz: 0.011, rz: 0.056, rzFront: 0.056, rzBack: 0.056 },
  { y: 1.390, rx: 0.169, cz: 0.012, rz: 0.062, rzFront: 0.062, rzBack: 0.062 },
  { y: 1.360, rx: 0.175, cz: 0.015, rz: 0.080, rzFront: 0.082, rzBack: 0.078 },
  { y: 1.32, rx: 0.168, cz: 0.026, rz: 0.096, rzFront: 0.098, rzBack: 0.094 },
  { y: 1.25, rx: 0.160, cz: 0.050, rz: 0.124, rzFront: 0.130, rzBack: 0.110 },
  { y: 1.20, rx: 0.138, cz: 0.052, rz: 0.114, rzFront: 0.122, rzBack: 0.098 },
  { y: 1.15, rx: 0.128, cz: 0.054, rz: 0.110, rzFront: 0.118, rzBack: 0.090 },
  { y: 1.05, rx: 0.139, cz: 0.050, rz: 0.108, rzFront: 0.112, rzBack: 0.098 },
  { y: 0.95, rx: 0.168, cz: 0.024, rz: 0.126, rzFront: 0.134, rzBack: 0.120 },
  { y: 0.82, rx: 0.186, cz: 0.016, rz: 0.118, rzFront: 0.124, rzBack: 0.118 },
  { y: 0.65, rx: 0.186, cz: 0.032, rz: 0.108, rzFront: 0.112, rzBack: 0.100 },
];

export const DEFAULT_TORSO_MALE = [
  { y: 1.52, rx: 0.076, cz: -0.003, rz: 0.069, rzFront: 0.069, rzBack: 0.069 },
  { y: 1.50, rx: 0.160, cz: -0.006, rz: 0.073, rzFront: 0.073, rzBack: 0.073 },
  { y: 1.48, rx: 0.195, cz: -0.005, rz: 0.079, rzFront: 0.079, rzBack: 0.079 },
  { y: 1.44, rx: 0.214, cz: 0.012, rz: 0.102, rzFront: 0.102, rzBack: 0.102 },
  { y: 1.38, rx: 0.184, cz: 0.026, rz: 0.128, rzFront: 0.128, rzBack: 0.129 },
  { y: 1.32, rx: 0.172, cz: 0.034, rz: 0.135, rzFront: 0.135, rzBack: 0.136 },
  { y: 1.26, rx: 0.163, cz: 0.032, rz: 0.126, rzFront: 0.126, rzBack: 0.127 },
  { y: 1.20, rx: 0.156, cz: 0.038, rz: 0.111, rzFront: 0.112, rzBack: 0.111 },
  { y: 1.14, rx: 0.144, cz: 0.043, rz: 0.100, rzFront: 0.102, rzBack: 0.100 },
  { y: 1.08, rx: 0.148, cz: 0.044, rz: 0.106, rzFront: 0.107, rzBack: 0.106 },
  { y: 1.00, rx: 0.168, cz: 0.024, rz: 0.133, rzFront: 0.134, rzBack: 0.133 },
  { y: 0.94, rx: 0.178, cz: 0.018, rz: 0.133, rzFront: 0.133, rzBack: 0.133 },
  { y: 0.86, rx: 0.184, cz: 0.012, rz: 0.116, rzFront: 0.116, rzBack: 0.116 },
  { y: 0.70, rx: 0.188, cz: 0.030, rz: 0.108, rzFront: 0.108, rzBack: 0.108 },
];

export const DEFAULT_LEG_FEMALE = [
  { y: 0.82, cx: 0.094, r: 0.092, cz: 0.016, rzFront: 0.104, rzBack: 0.114 },
  { y: 0.75, cx: 0.101, r: 0.087, cz: 0.024, rzFront: 0.095, rzBack: 0.090 },
  { y: 0.65, cx: 0.115, r: 0.071, cz: 0.032, rzFront: 0.084, rzBack: 0.078 },
  { y: 0.50, cx: 0.129, r: 0.058, cz: 0.028, rzFront: 0.062, rzBack: 0.062 },
  { y: 0.40, cx: 0.148, r: 0.060, cz: 0.003, rzFront: 0.059, rzBack: 0.059 },
  { y: 0.30, cx: 0.155, r: 0.053, cz: 0.010, rzFront: 0.054, rzBack: 0.054 },
  { y: 0.20, cx: 0.166, r: 0.033, cz: 0.021, rzFront: 0.038, rzBack: 0.038 },
  { y: 0.10, cx: 0.167, r: 0.028, cz: 0.035, rzFront: 0.042, rzBack: 0.042 },
];

export const DEFAULT_LEG_MALE = [
  { y: 0.86, cx: 0.094, r: 0.092, cz: 0.018, rzFront: 0.116, rzBack: 0.116 },
  { y: 0.78, cx: 0.098, r: 0.094, cz: 0.024, rzFront: 0.105, rzBack: 0.104 },
  { y: 0.70, cx: 0.105, r: 0.084, cz: 0.028, rzFront: 0.098, rzBack: 0.095 },
  { y: 0.58, cx: 0.115, r: 0.061, cz: 0.024, rzFront: 0.073, rzBack: 0.073 },
  { y: 0.50, cx: 0.133, r: 0.058, cz: 0.000, rzFront: 0.072, rzBack: 0.072 },
  { y: 0.40, cx: 0.142, r: 0.066, cz: -0.022, rzFront: 0.062, rzBack: 0.062 },
  { y: 0.30, cx: 0.144, r: 0.059, cz: -0.025, rzFront: 0.052, rzBack: 0.052 },
  { y: 0.20, cx: 0.149, r: 0.036, cz: -0.023, rzFront: 0.039, rzBack: 0.039 },
  { y: 0.10, cx: 0.144, r: 0.034, cz: -0.004, rzFront: 0.050, rzBack: 0.050 },
];

export const TORSO_PROFILE_FEMALE = DEFAULT_TORSO_FEMALE;
export const TORSO_PROFILE_MALE = DEFAULT_TORSO_MALE;
export const LEG_PROFILE_FEMALE = DEFAULT_LEG_FEMALE;
export const LEG_PROFILE_MALE = DEFAULT_LEG_MALE;

export const FOOT_PROFILE_FEMALE = [
  { z: -0.013, x0: 0.144, x1: 0.181, top: 0.124 },
  { z: 0.005, x0: 0.134, x1: 0.195, top: 0.129 },
  { z: 0.023, x0: 0.134, x1: 0.205, top: 0.129 },
  { z: 0.041, x0: 0.135, x1: 0.205, top: 0.124 },
  { z: 0.059, x0: 0.137, x1: 0.208, top: 0.129 },
  { z: 0.077, x0: 0.140, x1: 0.212, top: 0.117 },
  { z: 0.095, x0: 0.141, x1: 0.214, top: 0.093 },
  { z: 0.113, x0: 0.137, x1: 0.215, top: 0.072 },
  { z: 0.131, x0: 0.131, x1: 0.216, top: 0.056 },
  { z: 0.149, x0: 0.125, x1: 0.216, top: 0.050 },
  { z: 0.167, x0: 0.125, x1: 0.215, top: 0.038 },
  { z: 0.185, x0: 0.125, x1: 0.215, top: 0.029 },
  { z: 0.203, x0: 0.130, x1: 0.213, top: 0.023 },
  { z: 0.221, x0: 0.131, x1: 0.203, top: 0.020 },
  { z: 0.239, x0: 0.134, x1: 0.172, top: 0.017 },
];

export const FOOT_PROFILE_MALE = [
  { z: -0.070, x0: 0.133, x1: 0.173, top: 0.060 },
  { z: -0.051, x0: 0.117, x1: 0.183, top: 0.128 },
  { z: -0.032, x0: 0.107, x1: 0.192, top: 0.121 },
  { z: -0.013, x0: 0.107, x1: 0.192, top: 0.118 },
  { z: 0.006, x0: 0.113, x1: 0.194, top: 0.125 },
  { z: 0.025, x0: 0.118, x1: 0.196, top: 0.128 },
  { z: 0.044, x0: 0.115, x1: 0.200, top: 0.103 },
  { z: 0.063, x0: 0.108, x1: 0.200, top: 0.081 },
  { z: 0.082, x0: 0.098, x1: 0.201, top: 0.071 },
  { z: 0.101, x0: 0.096, x1: 0.201, top: 0.058 },
  { z: 0.120, x0: 0.096, x1: 0.200, top: 0.044 },
  { z: 0.140, x0: 0.099, x1: 0.201, top: 0.033 },
  { z: 0.159, x0: 0.098, x1: 0.200, top: 0.024 },
  { z: 0.178, x0: 0.100, x1: 0.185, top: 0.019 },
  { z: 0.197, x0: 0.105, x1: 0.149, top: 0.017 },
];

export const SHAFT_PROFILE_FEMALE = [
  { y: 0.10, cx: 0.166, rx: 0.032, cz: 0.035, rz: 0.048 },
  { y: 0.20, cx: 0.165, rx: 0.035, cz: 0.028, rz: 0.044 },
  { y: 0.35, cx: 0.151, rx: 0.052, cz: 0.020, rz: 0.056 },
  { y: 0.48, cx: 0.131, rx: 0.058, cz: 0.032, rz: 0.063 },
  { y: 0.56, cx: 0.123, rx: 0.058, cz: 0.042, rz: 0.060 },
  { y: 0.68, cx: 0.113, rx: 0.072, cz: 0.038, rz: 0.077 },
];

export const SHAFT_PROFILE_MALE = [
  { y: 0.10, cx: 0.142, rx: 0.038, cz: -0.002, rz: 0.052 },
  { y: 0.20, cx: 0.148, rx: 0.040, cz: 0.005, rz: 0.048 },
  { y: 0.35, cx: 0.142, rx: 0.056, cz: 0.012, rz: 0.060 },
  { y: 0.48, cx: 0.139, rx: 0.058, cz: -0.004, rz: 0.070 },
  { y: 0.56, cx: 0.120, rx: 0.059, cz: 0.020, rz: 0.071 },
  { y: 0.68, cx: 0.111, rx: 0.074, cz: 0.039, rz: 0.081 },
];

/** Canonical foot and lower-leg shaft anatomy metrics measured from the base avatar GLBs. */
export function getFootAnatomy(isMale) {
  if (isMale) {
    return {
      profile: FOOT_PROFILE_MALE,
      shaft: SHAFT_PROFILE_MALE,
      heelZ: -0.070,
      toeZ: 0.197,
      ballZ: 0.122,
      heelContactZ: -0.048,
      ankleY: 0.085,
      ankleZ: -0.005,
      soleBottomY: -0.0061,
    };
  }
  return {
    profile: FOOT_PROFILE_FEMALE,
    shaft: SHAFT_PROFILE_FEMALE,
    heelZ: -0.013,
    toeZ: 0.239,
    ballZ: 0.168,
    heelContactZ: 0.008,
    ankleY: 0.085,
    ankleZ: 0.035,
    soleBottomY: -0.0061,
  };
}

// Metric scaling and floor positioning helper for the 3D human avatar model
export function getAvatarMetricTransform({ isMale = false, height = 170, morphInfluences = {} } = {}) {
  const defaultH = isMale ? 178 : 168;
  const numH = Math.max(130, Math.min(215, Number(height) || defaultH));
  const baseModelHeightM = isMale ? 1.7877 : 1.6873;
  const baseModelYMinM = -0.0061;

  const targetHeightM = numH / 100.0;
  const defaultHeightM = defaultH / 100.0;

  // Compensate for vertical expansion from morph targets so total height matches targetHeightM
  const morphUniformRatio =
    1 +
    (morphInfluences?.tall || 0) * (isMale ? 0.334 : 0.247) -
    (morphInfluences?.short || 0) * (isMale ? 0.230 : 0.241);
  const morphHeightRatio =
    morphUniformRatio +
    (morphInfluences?.legs_long || 0) * 0.13 -
    (morphInfluences?.legs_short || 0) * 0.06;

  const scaleY = targetHeightM / (baseModelHeightM * Math.max(0.75, morphHeightRatio));
  const scaleXZ = defaultHeightM / (baseModelHeightM * Math.max(0.75, morphUniformRatio));

  // Place soles of feet precisely at y = 0
  const posY = -baseModelYMinM * scaleY;

  return {
    scale: [scaleXZ, scaleY, scaleXZ],
    position: [0, posY, 0],
  };
}

/**
 * Closes the center-back vertical parting cleft on MBLab's hair mesh (notably the female bob)
 * so the underlying orange scalp never peeks through between crown and nape, while preserving
 * front bangs and morph-scaled proportions.
 */
export function enforceHairScalpClearance(geometry, isMale = false, meshName = '', materialName = '') {
  if (!geometry) return geometry;
  const matLower = (materialName || '').toLowerCase();
  const meshLower = (meshName || '').toLowerCase();
  const isHairMesh = (matLower.includes('hair') || meshLower.includes('hair')) && !matLower.includes('skin');
  if (!isHairMesh) return geometry;

  const pos = geometry.attributes?.position;
  if (!pos) return geometry;
  const arr = pos.array;
  const n = pos.count;
  if (n < 16) return geometry;

  let yMin = Infinity;
  let yMax = -Infinity;
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = arr[i * 3 + 1];
    const z = arr[i * 3 + 2];
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
    if (z < zMin) zMin = z;
    if (z > zMax) zMax = z;
  }
  if (!Number.isFinite(yMin) || yMax - yMin < 0.08) return geometry;

  const cy = yMin + (yMax - yMin) * 0.48;
  const cz = zMin + (zMax - zMin) * 0.48;
  const N_BINS = 48;
  const phiLo = -0.35 * Math.PI;
  const phiHi = 0.65 * Math.PI;
  const flankMaxR = new Float32Array(N_BINS);

  for (let i = 0; i < n; i++) {
    const x = arr[i * 3];
    const y = arr[i * 3 + 1];
    const z = arr[i * 3 + 2];
    const ax = Math.abs(x);
    if (ax < 0.006 || ax > 0.024) continue;
    const phi = Math.atan2(y - cy, -(z - cz));
    if (phi < phiLo || phi > phiHi) continue;
    const b = Math.min(N_BINS - 1, Math.max(0, Math.floor(((phi - phiLo) / (phiHi - phiLo)) * N_BINS)));
    const r = Math.hypot(x, y - cy, z - cz);
    if (r > flankMaxR[b]) flankMaxR[b] = r;
  }

  let hasAnyBin = false;
  for (let b = 0; b < N_BINS; b++) {
    if (flankMaxR[b] > 0) {
      hasAnyBin = true;
      continue;
    }
    for (let d = 1; d < N_BINS; d++) {
      if (b - d >= 0 && flankMaxR[b - d] > 0) {
        flankMaxR[b] = flankMaxR[b - d];
        hasAnyBin = true;
        break;
      }
      if (b + d < N_BINS && flankMaxR[b + d] > 0) {
        flankMaxR[b] = flankMaxR[b + d];
        hasAnyBin = true;
        break;
      }
    }
  }
  if (!hasAnyBin) return geometry;

  const smooth = (e0, e1, v) => {
    const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  let moved = false;
  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    const x = arr[idx];
    const y = arr[idx + 1];
    const z = arr[idx + 2];
    const ax = Math.abs(x);
    if (ax >= 0.0085) continue;

    const phi = Math.atan2(y - cy, -(z - cz));
    if (phi < phiLo || phi > phiHi) continue;

    const fBin = ((phi - phiLo) / (phiHi - phiLo)) * (N_BINS - 1);
    const b0 = Math.max(0, Math.min(N_BINS - 1, Math.floor(fBin)));
    const b1 = Math.min(N_BINS - 1, b0 + 1);
    const ft = fBin - b0;
    const refR = flankMaxR[b0] * (1 - ft) + flankMaxR[b1] * ft;
    if (refR <= 0.02) continue;

    const dy = y - cy;
    const dz = z - cz;
    const r = Math.hypot(x, dy, dz);
    if (r < 1e-4) continue;

    const wX = 1 - smooth(0.0025, 0.0085, ax);
    const wPhi = smooth(phiLo, phiLo + 0.14, phi) * (1 - smooth(phiHi - 0.14, phiHi, phi));
    const w = wX * wPhi;
    const targetR = refR - 0.001;
    if (r < targetR && w > 0.001) {
      const newR = r + (targetR - r) * w;
      const sc = newR / r;
      arr[idx + 1] = cy + dy * sc;
      arr[idx + 2] = cz + dz * sc;
      moved = true;
    }
  }

  if (moved) {
    pos.needsUpdate = true;
    geometry.computeVertexNormals?.();
  }
  return geometry;
}

/**
 * Gently tucks only peripheral extremities inside tight enclosing gear (hair under hat brims
 * or worn hoods, fingers inside gloves, and calves/instep inside boots) while preserving 100%
 * of the avatar's true anatomical shape across torso, bust, pelvis, hips, thighs, knees,
 * and arms. Never hides or shrinks the pelvis/underwear mesh (which is part of the
 * continuous surface mesh in MBLab GLBs), so the pelvis never turns transparent or narrow.
 */
export function retractCoveredAvatarSkin(geometry, coveredZones = null, isMale = false, meshName = '', materialName = '') {
  if (!geometry || !coveredZones) return geometry;
  const { hasShoes, hasHeadwear, hasHijab, hasHoodOn, hasGloves } = coveredZones;
  if (!hasShoes && !hasHeadwear && !hasHijab && !hasHoodOn && !hasGloves) return geometry;

  const pos = geometry.attributes?.position;
  if (!pos) return geometry;
  const arr = pos.array;
  const n = pos.count;
  const footCx = isMale ? 0.148 : 0.170;
  const isHairMesh = Boolean(
    (materialName && materialName.toLowerCase().includes('hair')) ||
    (meshName && meshName.toLowerCase().includes('hair'))
  );

  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    const x = arr[idx];
    const y = arr[idx + 1];
    const z = arr[idx + 2];
    const absX = Math.abs(x);

    // 0a. Full-coverage hijab hair retraction: compress all hair vertices (crown, temples,
    // nape, and long strands) inside the skull envelope so hair never clips through.
    if (hasHijab && isHairMesh) {
      const czSkull = isMale ? 0.020 : 0.045;
      const skullTargetY = isMale ? 1.66 : 1.58;
      arr[idx] = x * 0.45;
      arr[idx + 1] = skullTargetY + (y - skullTargetY) * 0.45;
      arr[idx + 2] = czSkull + (z - czSkull) * 0.45;
      continue;
    }

    // 0. Headwear hair/crown collision mask: NEVER shrink or push exposed temple/nape hair
    // below the cap rim inside the skull skin. Only compress dome hair strictly inside the crown.
    const capCrownBaseY = isMale ? 1.699 : 1.612;
    if (hasHeadwear && !hasHijab && y > capCrownBaseY) {
      const tCrown = Math.min(1.0, (y - capCrownBaseY) / 0.065);
      const radXRetract = isHairMesh ? 0.16 : 0.05;
      const radZRetract = isHairMesh ? 0.18 : 0.05;
      const yRetract = isHairMesh ? 0.026 : 0.008;
      const czSkull = isMale ? 0.020 : 0.045;
      arr[idx] = x * (1 - radXRetract * tCrown);
      arr[idx + 1] = y - yRetract * tCrown;
      arr[idx + 2] = czSkull + (z - czSkull) * (1 - radZRetract * tCrown);
      continue;
    }

    // 0b. Hood-On hair retraction: never push hair inside the skull skin (which causes a
    // crown/occiput bald spot). Base short/medium hair sits safely inside the raised hood,
    // while loose lower-lateral bob/nape hair smoothly tucks inward inside the hood cheek wall.
    if (hasHoodOn && isHairMesh) {
      const crownCeilY = isMale ? 1.797 : 1.691;
      const lowerJawTopY = isMale ? 1.60 : 1.555;
      const lowerJawBotY = isMale ? 1.52 : 1.465;
      const jawT = Math.max(0, Math.min(1, (lowerJawTopY - y) / Math.max(0.02, lowerJawTopY - lowerJawBotY)));
      const jawSmooth = jawT * jawT * (3 - 2 * jawT);
      const backZoneW = Math.max(0, Math.min(1, ((isMale ? 0.055 : 0.070) - z) / 0.045));
      const sideMaxX = 0.084 - jawSmooth * backZoneW * (isMale ? 0.012 : 0.018);
      const napeY = isMale ? 1.56 : 1.50;
      const napeT = Math.max(0, Math.min(1, (napeY - y) / 0.06));
      const occiputMinZ = isMale ? -0.064 : (-0.068 + napeT * 0.014);
      if (absX > sideMaxX) {
        const signX = x < 0 ? -1 : 1;
        arr[idx] = signX * (sideMaxX + (absX - sideMaxX) * 0.18);
      }
      if (y > crownCeilY) {
        arr[idx + 1] = crownCeilY + (y - crownCeilY) * 0.30;
      }
      if (z < occiputMinZ) {
        arr[idx + 2] = occiputMinZ + (z - occiputMinZ) * 0.30;
      }
      continue;
    }

    // 1b. Covered hand, palm, wrist, and finger retraction under gloves/mittens:
    // Slims covered hand/wrist/finger skin inside regular/mitten/opera gloves while leaving
    // bare distal fingers untouched for fingerless styles and fading cleanly at the glove cuff edge.
    const gloveMaxY = Math.min(1.24, Math.max(0.95, Number(coveredZones?.gloveCuffY) || (isMale ? 1.07 : 0.99)));
    const gloveStyle = coveredZones?.gloveStyle || 'regular';
    const isFingerless = gloveStyle === 'fingerless';
    const armHandMinX = isMale ? 0.34 : 0.31;
    if (hasGloves && absX >= armHandMinX && y <= gloveMaxY) {
      const sign = x < 0 ? -1 : 1;
      const fingerTipKeepY = isMale ? 0.870 : 0.802;
      const thumbTipKeepZ = isMale ? 0.122 : 0.095;
      const isBareFingerlessTip = isFingerless && (y < fingerTipKeepY || z > thumbTipKeepZ);
      if (!isBareFingerlessTip) {
        const cuffFade = Math.max(0, Math.min(1, (gloveMaxY - y) / 0.025));
        const tipOpeningFade = isFingerless
          ? Math.max(0, Math.min(1, Math.min((y - fingerTipKeepY) / 0.015, (thumbTipKeepZ - z) / 0.018)))
          : 1.0;
        const w = cuffFade * tipOpeningFade;
        const wristY = isMale ? 1.020 : 0.940;
        const knuckleRefY = isMale ? 0.897 : 0.822;
        const thumbMaxX = isMale ? 0.463 : 0.417;
        const isThumb = absX <= thumbMaxX && y >= (isMale ? 0.880 : 0.805) && z > (isMale ? 0.072 : 0.056);
        if (y >= wristY) {
          const tFore = Math.max(0, Math.min(1, (y - wristY) / Math.max(0.05, (isMale ? 1.22 : 1.16) - wristY)));
          const foreCx = sign * ((isMale ? 0.441 : 0.388) + tFore * ((isMale ? 0.326 : 0.296) - (isMale ? 0.441 : 0.388)));
          const foreCz = (isMale ? 0.021 : 0.014) + tFore * (-0.004 - (isMale ? 0.021 : 0.014));
          arr[idx] = foreCx + (x - foreCx) * (1 - 0.34 * w);
          arr[idx + 2] = foreCz + (z - foreCz) * (1 - 0.30 * w);
        } else if (isThumb) {
          // Interpolate along exact anatomical thumb axis from web root -> tip
          const thumbRootY = isMale ? 0.960 : 0.885;
          const thumbTipY = isMale ? 0.892 : 0.815;
          const tTh = Math.max(0, Math.min(1, (thumbRootY - y) / Math.max(0.02, thumbRootY - thumbTipY)));
          const thumbCx = sign * ((isMale ? 0.456 : 0.412) + tTh * ((isMale ? 0.451 : 0.402) - (isMale ? 0.456 : 0.412)));
          const thumbCz = (isMale ? 0.072 : 0.050) + tTh * ((isMale ? 0.132 : 0.102) - (isMale ? 0.072 : 0.050));
          arr[idx] = thumbCx + (x - thumbCx) * (1 - 0.40 * w);
          arr[idx + 2] = thumbCz + (z - thumbCz) * (1 - 0.42 * w);
          if (!isFingerless) {
            arr[idx + 1] = y + (0.006 - tTh * 0.004) * w;
          }
        } else {
          // Continuous wrist -> knuckle -> fingertip arch axis so knuckles & PIP joints tuck cleanly
          const fingerTipRefY = isMale ? 0.815 : 0.744;
          const isFingerZone = y < knuckleRefY;
          const tPal = Math.max(0, Math.min(1, (wristY - y) / Math.max(0.04, wristY - knuckleRefY)));
          const tFin = isFingerZone
            ? Math.max(0, Math.min(1, (knuckleRefY - y) / Math.max(0.03, knuckleRefY - fingerTipRefY)))
            : 0;
          const basePalmCx = (isMale ? 0.441 : 0.388) + tPal * ((isMale ? 0.486 : 0.443) - (isMale ? 0.441 : 0.388));
          const fingerArchCx = isFingerZone
            ? (isMale ? 0.486 : 0.443) + Math.sin(tFin * Math.PI) * (isMale ? 0.004 : 0.006) - tFin * (isMale ? 0.008 : 0.003)
            : basePalmCx;
          const palmCx = sign * fingerArchCx;
          const palmCz = (isMale ? 0.021 : 0.014) + tPal * ((isMale ? 0.042 : 0.024) - (isMale ? 0.021 : 0.014));
          const purlicueWeb = z > (isMale ? 0.078 : 0.052) && y > (isMale ? 0.865 : 0.795);
          const shrinkX = isFingerZone ? 0.42 : 0.38;
          const shrinkZ = purlicueWeb ? 0.56 : (isFingerZone ? 0.30 : 0.28);
          arr[idx] = palmCx + (x - palmCx) * (1 - shrinkX * w);
          arr[idx + 2] = palmCz + (z - palmCz) * (1 - shrinkZ * w);
          // Lift bottom fingernail tips inside rounded fingertip domes
          const tipLiftY = isMale ? 0.840 : 0.768;
          if (!isFingerless && y < tipLiftY) {
            arr[idx + 1] = y + Math.min(0.006, (tipLiftY - y) * 0.28);
          }
        }
        continue;
      }
    }

    // 1. Foot, toe, and boot-shaft enclosure under shoes:
    // - Sandals are open-toe/open-instep and NEVER shrink the avatar's feet.
    // - Open-instep low shoes (pumps/heels/ballet flats) retract only covered toe/heel cups,
    //   keeping the open dorsal instep and ankle bare.
    // - Closed low-profile shoes (loafers/slip-ons/oxfords/sneakers) retract the entire foot,
    //   forefoot, and instep inside the closed upper while keeping the bare ankle emerging naturally above the collar.
    // - Boots/ankle boots retract the covered foot & lower-leg shaft up to the boot collar.
    const shoeKind = coveredZones?.shoeKind || null;
    const isSandal = shoeKind === 'sandal';
    const isOpenInstepShoe = shoeKind === 'heel' || shoeKind === 'flat';
    const isBootShoe = shoeKind === 'boot' || shoeKind === 'ankle_boot';
    const isClosedLowShoe = hasShoes && !isSandal && !isOpenInstepShoe && !isBootShoe;
    const shoeCollarY = Math.max(0.128, Number(coveredZones?.shoeCollar) || 0.128);
    const maxShoeRetractY = isBootShoe ? shoeCollarY : 0.125;
    if (hasShoes && !isSandal && y < maxShoeRetractY) {
      const sign = x < 0 ? -1 : 1;
      const cx = sign * footCx;
      if (isOpenInstepShoe) {
        const ballZ = isMale ? 0.122 : 0.168;
        const heelCupZ = isMale ? -0.022 : 0.035;
        const toeEndZ = isMale ? 0.203 : 0.245;
        const toeCovered = coveredZones?.shoePeepToe ? z <= toeEndZ - 0.024 : true;
        const heelCovered = coveredZones?.shoeSlingback ? false : z <= heelCupZ;
        const inToeOrHeel = (z >= ballZ - 0.015 && toeCovered) || heelCovered;
        if (y < 0.045 && inToeOrHeel) {
          arr[idx] = cx + (x - cx) * 0.90;
          arr[idx + 1] = Math.min(y, 0.030);
        }
        continue;
      }
      if (isClosedLowShoe) {
        // Closed low-profile shoes (loafers / slip-ons / sneakers) provide full anatomical
        // upper volume in GarmentMesh3D, so the avatar's real foot sits untouched inside
        // without any artificial shrinking, dorsal flattening, or forward Z-shift.
        continue;
      }
      if (y < 0.088) {
        // Gently ease covered boot foot vertically (keeping dorsal instep below bootBallY) without Z-shift
        const bootVampMaxY = z > (isMale ? 0.04 : 0.08) ? 0.046 : 0.056;
        arr[idx] = cx + (x - cx) * 0.84;
        arr[idx + 1] = Math.min(y, bootVampMaxY);
        continue;
      }
      // For ankle boots & tall boots: retract calf / lower leg skin within the boot shaft
      const tShaft = Math.max(0, Math.min(1, (y - 0.088) / Math.max(0.04, shoeCollarY - 0.088)));
      const shaftShrink = 0.35 * (1 - 0.4 * tShaft); // 35% at ankle, 21% at collar
      const legCx = sign * (isMale ? 0.145 : 0.160);
      const legCz = isMale ? -0.002 : 0.035;
      arr[idx] = legCx + (x - legCx) * (1 - shaftShrink);
      arr[idx + 2] = legCz + (z - legCz) * (1 - shaftShrink);
      continue;
    }

    // 2. Body clothing (tops, outerwear, dresses, bottoms, skirts, shorts) NEVER reshapes
    // or hides the avatar. The torso, bust, pelvis, hips, thighs, knees, and calves
    // preserve their exact customized morphed anatomy, while garment builders & morph
    // envelopes guarantee positive clearance over the avatar surface.
  }

  pos.needsUpdate = true;
  geometry.computeVertexNormals?.();
  return geometry;
}

/**
 * Piecewise linear interpolation across anatomical depth & contour profiles.
 */
function interpolateProfile(profile, y) {
  if (y >= profile[0].y) return { ...profile[0] };
  const last = profile[profile.length - 1];
  if (y <= last.y) return { ...last };

  for (let i = 0; i < profile.length - 1; i++) {
    const p1 = profile[i];
    const p2 = profile[i + 1];
    if (y <= p1.y && y >= p2.y) {
      const t = (p1.y - y) / (p1.y - p2.y);
      const res = {};
      Object.keys(p1).forEach((key) => {
        if (key === 'y') res.y = y;
        else res[key] = p1[key] * (1 - t) + p2[key] * t;
      });
      return res;
    }
  }
  return { ...last };
}

export function getTorsoSlice(y, isMale) {
  const profile = isMale ? TORSO_PROFILE_MALE : TORSO_PROFILE_FEMALE;
  return interpolateProfile(profile, y);
}

export function getLegSlice(y, isMale) {
  const profile = isMale ? LEG_PROFILE_MALE : LEG_PROFILE_FEMALE;
  return interpolateProfile(profile, y);
}

/**
 * Bakes active morph target deltas directly into base position/normal buffers and
 * strips `morphAttributes` so Three.js runs the lightweight non-morphed vertex shader
 * without evaluating 22 morph attributes across every avatar pass per frame.
 * Never mutates `originalGeometry`.
 */
export function bakeAvatarMorphTargets(
  originalGeometry,
  morphTargetDictionary,
  morphInfluences,
  { transformBase = null, preserveMorphsForPose = false, postCloneTransform = null } = {}
) {
  if (!originalGeometry?.attributes?.position) return null;

  const activeEntries = [];
  if (morphTargetDictionary && morphInfluences) {
    Object.entries(morphInfluences).forEach(([targetName, rawVal]) => {
      const val = Number(rawVal);
      if (!Number.isFinite(val) || Math.abs(val) <= 1e-5) return;
      const idx = morphTargetDictionary[targetName] ?? morphTargetDictionary[`${targetName} `];
      if (idx !== undefined) {
        activeEntries.push([idx, val]);
      }
    });
  }

  let bakedGeo;
  let morphPositions;
  let morphNormals;
  const relative = originalGeometry.morphTargetsRelative !== false;

  if (preserveMorphsForPose) {
    bakedGeo = originalGeometry.clone();
    bakedGeo.setAttribute('aRestPosition', originalGeometry.attributes.position.clone());
    if (typeof transformBase === 'function') {
      transformBase(bakedGeo);
    }
    if (typeof postCloneTransform === 'function') {
      postCloneTransform(bakedGeo);
    }
    morphPositions = bakedGeo.morphAttributes?.position || [];
    morphNormals = bakedGeo.morphAttributes?.normal || [];
  } else {
    bakedGeo = new originalGeometry.constructor();
    Object.entries(originalGeometry.attributes).forEach(([key, attr]) => {
      if (attr && typeof attr.clone === 'function') {
        bakedGeo.setAttribute(key, attr.clone());
      }
    });
    bakedGeo.setAttribute('aRestPosition', originalGeometry.attributes.position.clone());
    if (originalGeometry.index && typeof originalGeometry.index.clone === 'function') {
      bakedGeo.setIndex(originalGeometry.index.clone());
    }
    if (Array.isArray(originalGeometry.groups)) {
      originalGeometry.groups.forEach((g) => {
        bakedGeo.addGroup(g.start, g.count, g.materialIndex);
      });
    }
    if (typeof transformBase === 'function') {
      transformBase(bakedGeo);
    }
    morphPositions = originalGeometry.morphAttributes?.position || [];
    morphNormals = originalGeometry.morphAttributes?.normal || [];
  }

  const posAttr = bakedGeo.attributes?.position;
  const posArr = posAttr?.array;
  const normAttr = bakedGeo.attributes?.normal;
  const normArr = normAttr?.array;
  let normalsModified = false;

  if (activeEntries.length > 0 && posAttr && posArr) {
    if (!relative) {
      let weightSum = 0;
      for (let e = 0; e < activeEntries.length; e += 1) {
        const idx = activeEntries[e][0];
        if (morphPositions[idx]) weightSum += activeEntries[e][1];
      }
      const baseScale = 1 - weightSum;
      for (let i = 0; i < posArr.length; i += 1) {
        posArr[i] *= baseScale;
      }
      if (normArr) {
        let normWeightSum = 0;
        for (let e = 0; e < activeEntries.length; e += 1) {
          const idx = activeEntries[e][0];
          if (morphNormals[idx]) normWeightSum += activeEntries[e][1];
        }
        if (normWeightSum !== 0) {
          const normBaseScale = 1 - normWeightSum;
          for (let i = 0; i < normArr.length; i += 1) {
            normArr[i] *= normBaseScale;
          }
          normalsModified = true;
        }
      }
    }

    for (let e = 0; e < activeEntries.length; e += 1) {
      const [idx, weight] = activeEntries[e];
      const mp = morphPositions[idx];
      if (mp) {
        if (!mp.normalized && mp.array instanceof Float32Array && posArr instanceof Float32Array) {
          const src = mp.array;
          const len = Math.min(posArr.length, src.length);
          for (let i = 0; i < len; i += 1) {
            posArr[i] += src[i] * weight;
          }
        } else {
          const count = Math.min(posAttr.count, mp.count);
          for (let i = 0; i < count; i += 1) {
            posAttr.setXYZ(
              i,
              posAttr.getX(i) + mp.getX(i) * weight,
              posAttr.getY(i) + mp.getY(i) * weight,
              posAttr.getZ(i) + mp.getZ(i) * weight
            );
          }
        }
      }

      const mn = morphNormals[idx];
      if (mn && normAttr && normArr) {
        normalsModified = true;
        if (!mn.normalized && mn.array instanceof Float32Array && normArr instanceof Float32Array) {
          const src = mn.array;
          const len = Math.min(normArr.length, src.length);
          for (let i = 0; i < len; i += 1) {
            normArr[i] += src[i] * weight;
          }
        } else {
          const count = Math.min(normAttr.count, mn.count);
          for (let i = 0; i < count; i += 1) {
            normAttr.setXYZ(
              i,
              normAttr.getX(i) + mn.getX(i) * weight,
              normAttr.getY(i) + mn.getY(i) * weight,
              normAttr.getZ(i) + mn.getZ(i) * weight
            );
          }
        }
      }
    }

    if (normalsModified && normArr) {
      const count = normAttr.count;
      for (let i = 0; i < count; i += 1) {
        const i3 = i * 3;
        const nx = normArr[i3];
        const ny = normArr[i3 + 1];
        const nz = normArr[i3 + 2];
        const len = Math.hypot(nx, ny, nz);
        if (len > 1e-8) {
          const inv = 1 / len;
          normArr[i3] = nx * inv;
          normArr[i3 + 1] = ny * inv;
          normArr[i3 + 2] = nz * inv;
        }
      }
    }
  }

  bakedGeo.morphAttributes = {};
  if (posAttr) posAttr.needsUpdate = true;
  if (normAttr) normAttr.needsUpdate = true;
  bakedGeo.computeBoundingBox?.();
  bakedGeo.computeBoundingSphere?.();
  return bakedGeo;
}
