/**
 * Parametric anatomical garment geometry builders and 9-layer shell fit
 * solver (React-free).
 */
import * as THREE from 'three';
import { getTorsoSlice, getLegSlice } from './avatarAnatomyMath';
import { MALE_HEAD_POSTURE_SHIFT_Z } from './avatarPosture';
import { sampleAnatomicalNeckRing, resolveGarmentLength } from './garmentBuilder3D';
import { resolveBottomLength } from './garmentSilhouette';
import {
  LAYER_COLLISION_OFFSETS,
  RE_SKIRT_TERMS,
  RE_BLAZER_JACKET_CUT,
  RE_EXPLICIT_LONG_COAT,
  RE_NON_TUCKABLE_TOP,
  resolveFabricThickness,
  resolveGarmentIdentityText,
  resolveGarmentMetadataText,
} from './garmentClassifier';
import { hasUnicodeTerm } from './unicodeMatch';
import { createRealisticBeltGeometry } from './beltBuilder3D';

/**
 * Creates 3D Top or Outerwear geometry with anatomically contoured torso shell
 * wrapping seamlessly 360° around the avatar's body AND left/right sleeve shells.
 */
export function createAnatomicalTopGeometry({
  isMale = false,
  hasSleeves = true,
  sleeveFactor = 1.0,
  yTop = isMale ? 1.53 : 1.47,
  yBottom = isMale ? 0.88 : 0.84,
  layerOffset = 0.015,
  uSwatch: _uSwatch = 0.50,
  vSwatch: _vSwatch = 0.50,
  standalone: _standalone = false,
  isTucked = false,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];

  // 1. Torso Shell (wrapping 360° continuously around collar, chest, waist, and hips)
  const ny = 20;
  const nx = 28;
  const yShoulder = isMale ? 1.48 : 1.42;
  const yWaistTop = isMale ? 1.095 : 1.065;
  const effBottom = isTucked ? (isMale ? 1.03 : 1.00) : yBottom;
  const hasAnySleeve = hasSleeves && sleeveFactor > 0.05;

  for (let i = 0; i <= ny; i++) {
    const vNorm = i / ny;
    const y = yTop - vNorm * (yTop - effBottom);
    const slice = getTorsoSlice(y, isMale);

    const uTuck = (isTucked && y <= yWaistTop) ? Math.min(1.0, Math.max(0.0, (yWaistTop - y) / Math.max(0.01, yWaistTop - effBottom))) : 0;
    const effOffset = isTucked && y <= yWaistTop ? (layerOffset * (1 - uTuck) + 0.001 * uTuck) : layerOffset;
    const scaleRad = 1.0 - (isTucked ? 0.06 * uTuck : 0);
    const rx = (slice.rx + effOffset) * scaleRad;
    const cz = slice.cz;

    // vTex runs from 0.98 (collar) to 0.02 (bottom hem)
    const vTex = 0.98 - vNorm * 0.94;

    // Anatomical trapezoid UV mapping: collar to shoulder flare
    let uLeft, uRight;
    if (y >= yShoulder) {
      const tNeck = (y - yShoulder) / Math.max(0.01, yTop - yShoulder);
      uLeft = 0.22 + tNeck * (0.41 - 0.22);
      uRight = 0.78 - tNeck * (0.78 - 0.59);
    } else {
      uLeft = hasAnySleeve ? 0.20 : 0.05;
      uRight = hasAnySleeve ? 0.80 : 0.95;
    }

    for (let j = 0; j <= nx; j++) {
      const uFrac = j / nx;
      // theta: -PI (back center) -> -PI/2 (left flank) -> 0 (front center) -> +PI/2 (right flank) -> +PI (back center)
      const theta = -Math.PI + uFrac * 2 * Math.PI;

      const x = rx * Math.sin(theta);
      const isFront = Math.cos(theta) >= 0;

      // Anatomical bust / chest & belly projection guaranteeing zero penetration
      const bustFactor = Math.max(0, Math.cos(theta * 1.3));
      const bustBulge = (y >= 1.12 && y <= 1.34 && !isMale) ? 0.026 * bustFactor : 0.0;
      const frontCos = Math.pow(Math.max(0, Math.cos(theta)), 0.65);
      const rzFrontEff = ((slice.rzFront || slice.rz) + effOffset) * scaleRad;
      const rzBackEff = ((slice.rzBack || slice.rz) + effOffset) * scaleRad;
      const backEase = 0.012 * (1 - uTuck);
      const z = isFront
        ? cz + (rzFrontEff + bustBulge) * frontCos
        : cz - (rzBackEff + backEase) * Math.abs(Math.cos(theta));
      verts.push(x, y, z);

      // Continuous 360° UV projection: front and back views share the same texture and pattern
      // without side-flank UV jumps or tears.
      const uT = uLeft + ((Math.sin(theta) + 1) * 0.5) * (uRight - uLeft);
      uvs.push(Math.max(0.01, Math.min(0.99, uT)), Math.max(0.01, Math.min(0.99, vTex)));
    }
  }

  const frontIndices = [];
  const backIndices = [];

  for (let i = 0; i < ny; i++) {
    for (let j = 0; j < nx; j++) {
      const a = i * (nx + 1) + j;
      const b = a + 1;
      const c = a + (nx + 1);
      const d = c + 1;
      const uFracMid = (j + 0.5) / nx;
      const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
      if (Math.cos(thetaMid) >= 0) {
        frontIndices.push(a, c, b, b, c, d);
      } else {
        backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  // 2. Left & Right Sleeves (tailored elliptical contours, continuous shoulder-armscye bridge)
  if (hasAnySleeve) {
    const sides = [-1, 1]; // Left (-X), Right (+X)
    const nySleeve = Math.max(5, Math.round(10 * Math.min(1.0, sleeveFactor * 1.5)));
    const nxSleeve = 16;

    const yArmStart = isMale ? 1.45 : 1.40;
    const fullYArmEnd = isMale ? 1.069 : 0.956;
    const yArmEnd = yArmStart - sleeveFactor * (yArmStart - fullYArmEnd);

    // Seamless shoulder-to-armscye bridge with ZERO void or gap:
    const shoulderRx = (isMale ? 0.205 : 0.185) + layerOffset * 0.4;
    const xArmStart = shoulderRx - 0.005;
    const fullXArmEnd = isMale ? 0.355 : 0.325;
    const xArmEnd = xArmStart + sleeveFactor * (fullXArmEnd - xArmStart);

    const fullZArmEnd = isMale ? 0.012 : 0.009;
    const zArmEnd = 0.020 + sleeveFactor * (fullZArmEnd - 0.020);

    // Slim, tailored sleeve radii (eliminates barrel appearance)
    const rArmStart = 0.054 + Math.min(0.010, layerOffset * 0.3);
    const fullRArmEnd = 0.038 + Math.min(0.008, layerOffset * 0.2);
    const rArmEnd = rArmStart - sleeveFactor * (rArmStart - fullRArmEnd);

    // Sleeve UV runs from shoulder seam (0.85) down to cuff in the 2D photo
    const vCuff = 0.85 - sleeveFactor * (0.85 - 0.15);
    const uCuffOffset = sleeveFactor * (0.23 - 0.08);

    sides.forEach((side) => {
      const startIdx = verts.length / 3;

      for (let i = 0; i <= nySleeve; i++) {
        const t = i / nySleeve;
        const yArm = yArmStart - t * (yArmStart - yArmEnd);
        const xArm = side * (xArmStart + t * (xArmEnd - xArmStart));
        const zArm = 0.020 + t * (zArmEnd - 0.020);
        const rArm = rArmStart - t * (rArmStart - rArmEnd);
        const rx = rArm * 0.88; // Elliptical tailored cross-section
        const rz = rArm * 1.05;

        const vTex = 0.85 - t * (0.85 - vCuff);
        const uCenter = side === -1
          ? 0.20 - t * uCuffOffset
          : 0.80 + t * uCuffOffset;

        for (let j = 0; j <= nxSleeve; j++) {
          const uFrac = j / nxSleeve;
          const theta = -Math.PI + uFrac * 2 * Math.PI;
          const x = xArm + rx * Math.sin(theta);
          const y = yArm;
          const z = zArm + rz * Math.cos(theta);
          verts.push(x, y, z);

          const uArm = uCenter + Math.sin(theta) * 0.09 * Math.min(1.0, sleeveFactor);
          uvs.push(Math.max(0.01, Math.min(0.99, uArm)), Math.max(0.01, Math.min(0.99, vTex)));
        }
      }

      for (let i = 0; i < nySleeve; i++) {
        for (let j = 0; j < nxSleeve; j++) {
          const a = startIdx + i * (nxSleeve + 1) + j;
          const b = a + 1;
          const c = a + (nxSleeve + 1);
          const d = c + 1;
          const uFracMid = (j + 0.5) / nxSleeve;
          const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
          if (Math.cos(thetaMid) >= 0) {
            frontIndices.push(a, c, b, b, c, d);
          } else {
            backIndices.push(a, c, b, b, c, d);
          }
        }
      }

      // Manifold cuff end-cap (sealed cap vertex at cuff center)
      const cuffCenterIdx = verts.length / 3;
      const yCuffCenter = yArmEnd;
      const xCuffCenter = side * xArmEnd;
      const zCuffCenter = zArmEnd;
      verts.push(xCuffCenter, yCuffCenter, zCuffCenter);
      uvs.push(side === 1 ? 0.85 : 0.15, vCuff);

      const cuffRingStart = startIdx + nySleeve * (nxSleeve + 1);
      for (let j = 0; j < nxSleeve; j++) {
        const v0 = cuffRingStart + j;
        const v1 = cuffRingStart + j + 1;
        const uFracMid = (j + 0.5) / nxSleeve;
        const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
        if (Math.cos(thetaMid) >= 0) {
          frontIndices.push(v0, v1, cuffCenterIdx);
        } else {
          backIndices.push(v0, v1, cuffCenterIdx);
        }
      }
    });
  }

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  return geo;
}

export const createAnatomicalTorsoGeometry = (opts) => createAnatomicalTopGeometry(opts);

/**
 * Creates 3D Dress geometry combining a contoured bodice and a flared lower skirt shell
 * that wraps around the avatar's body in 3D down past the knees.
 */
export function createAnatomicalDressGeometry({
  isMale = false,
  hasSleeves = false,
  sleeveFactor = 1.0,
  yTop = isMale ? 1.53 : 1.47,
  yBottom = 0.50,
  layerOffset = 0.018,
  uSwatch: _uSwatch = 0.50,
  vSwatch: _vSwatch = 0.50,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];

  // 1. Bodice & Flared Skirt 360° Shell
  const ny = 22;
  const nx = 26;
  const yShoulder = isMale ? 1.48 : 1.42;

  for (let i = 0; i <= ny; i++) {
    const vNorm = i / ny;
    const y = yTop - vNorm * (yTop - yBottom);
    const slice = getTorsoSlice(Math.max(0.84, y), isMale);

    let rx = slice.rx + layerOffset;
    let rz = slice.rz + layerOffset;
    const cz = slice.cz;

    // Flare skirt naturally below hips (y < 0.84)
    if (y < 0.84) {
      const flareRatio = Math.pow((0.84 - y) / (0.84 - yBottom), 1.15);
      rx += flareRatio * 0.14;
      rz += flareRatio * 0.10;
    }

    const vTex = 0.98 - vNorm * 0.94;

    let uLeft, uRight;
    if (y >= yShoulder) {
      const tNeck = (y - yShoulder) / Math.max(0.01, yTop - yShoulder);
      uLeft = 0.12 + tNeck * (0.35 - 0.12);
      uRight = 0.88 - tNeck * (0.88 - 0.65);
    } else {
      uLeft = hasSleeves ? 0.20 : 0.05;
      uRight = hasSleeves ? 0.80 : 0.95;
    }

    for (let j = 0; j <= nx; j++) {
      const uFrac = j / nx;
      const theta = -Math.PI + uFrac * 2 * Math.PI;

      const x = rx * Math.sin(theta);
      const isFront = Math.cos(theta) >= 0;

      // Anatomical bust / chest & belly projection
      const bustFactor = Math.max(0, Math.cos(theta * 1.3));
      const bustBulge = (y >= 1.12 && y <= 1.34 && !isMale) ? 0.026 * bustFactor : 0.0;
      const frontCos = Math.pow(Math.max(0, Math.cos(theta)), 0.65);
      const rzFrontEff = (slice.rzFront || rz) + layerOffset;
      const rzBackEff = (slice.rzBack || rz) + layerOffset;
      const z = isFront
        ? cz + (rzFrontEff + bustBulge) * frontCos
        : cz - (rzBackEff + 0.012) * Math.abs(Math.cos(theta));
      verts.push(x, y, z);

      const uT = uLeft + ((Math.sin(theta) + 1) * 0.5) * (uRight - uLeft);
      uvs.push(Math.max(0.01, Math.min(0.99, uT)), Math.max(0.01, Math.min(0.99, vTex)));
    }
  }

  const frontIndices = [];
  const backIndices = [];

  for (let i = 0; i < ny; i++) {
    for (let j = 0; j < nx; j++) {
      const a = i * (nx + 1) + j;
      const b = a + 1;
      const c = a + (nx + 1);
      const d = c + 1;
      const uFracMid = (j + 0.5) / nx;
      const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
      if (Math.cos(thetaMid) >= 0) {
        frontIndices.push(a, c, b, b, c, d);
      } else {
        backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  // 2. Dress Sleeves (if dress has sleeves)
  const hasAnyDressSleeve = hasSleeves && sleeveFactor > 0.05;
  if (hasAnyDressSleeve) {
    const sides = [-1, 1];
    const nySleeve = Math.max(4, Math.round(10 * Math.min(1.0, sleeveFactor * 1.5)));
    const nxSleeve = 12;

    const yArmStart = isMale ? 1.48 : 1.42;
    const fullYArmEnd = isMale ? 0.96 : 0.90;
    const yArmEnd = yArmStart - sleeveFactor * (yArmStart - fullYArmEnd);

    const shoulderRx = (isMale ? 0.195 : 0.170) + layerOffset * 0.4;
    const xArmStart = shoulderRx + 0.015;
    const fullXArmEnd = isMale ? 0.355 : 0.325;
    const xArmEnd = xArmStart + sleeveFactor * (fullXArmEnd - xArmStart);

    const fullZArmEnd = 0.040;
    const zArmEnd = 0.020 + sleeveFactor * (fullZArmEnd - 0.020);

    const rArmStart = 0.060 + layerOffset;
    const fullRArmEnd = 0.042 + layerOffset;
    const rArmEnd = rArmStart - sleeveFactor * (rArmStart - fullRArmEnd);

    const vCuff = 0.85 - sleeveFactor * (0.85 - 0.20);
    const uCuffOffset = sleeveFactor * (0.23 - 0.08);

    sides.forEach((side) => {
      const startIdx = verts.length / 3;

      for (let i = 0; i <= nySleeve; i++) {
        const t = i / nySleeve;
        const yArm = yArmStart - t * (yArmStart - yArmEnd);
        const xArm = side * (xArmStart + t * (xArmEnd - xArmStart));
        const zArm = 0.020 + t * (zArmEnd - 0.020);
        const rArm = rArmStart - t * (rArmStart - rArmEnd);
        const vTex = 0.85 - t * (0.85 - vCuff);
        const uCenter = side === -1
          ? 0.23 - t * uCuffOffset
          : 0.77 + t * uCuffOffset;

        for (let j = 0; j <= nxSleeve; j++) {
          const uFrac = j / nxSleeve;
          const theta = -Math.PI + uFrac * 2 * Math.PI;
          const x = xArm + rArm * Math.sin(theta);
          const y = yArm;
          const z = zArm + rArm * Math.cos(theta);
          verts.push(x, y, z);

          const uArm = uCenter + ((Math.sin(theta) + 1) * 0.5 - 0.5) * (0.14 * Math.min(1.0, sleeveFactor * 1.3));
          uvs.push(Math.max(0.01, Math.min(0.99, uArm)), Math.max(0.01, Math.min(0.99, vTex)));
        }
      }

      for (let i = 0; i < nySleeve; i++) {
        for (let j = 0; j < nxSleeve; j++) {
          const a = startIdx + i * (nxSleeve + 1) + j;
          const b = a + 1;
          const c = a + (nxSleeve + 1);
          const d = c + 1;
          const uFracMid = (j + 0.5) / nxSleeve;
          const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
          if (Math.cos(thetaMid) >= 0) {
            frontIndices.push(a, c, b, b, c, d);
          } else {
            backIndices.push(a, c, b, b, c, d);
          }
        }
      }
    });
  }

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  return geo;
}

export function createAnatomicalBottomGeometry({
  isMale = false,
  isSkirt = false,
  isShorts = false,
  yTop = 1.05,
  yHem = 0.10,
  layerOffset = 0.014,
  uSwatch: _uSwatch = 0.50,
  vSwatch: _vSwatch = 0.50,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];

  // A. SKIRT MODE
  if (isSkirt) {
    const ny = 18;
    const nx = 28;
    const waistSlice = getTorsoSlice(yTop, isMale);
    const waistOff = Math.min(layerOffset, 0.0018); // <= 2mm physical fabric thickness at waistline
    const rxWaist = (waistSlice ? waistSlice.rx : 0.145) + waistOff;
    const rzFrontWaist = (waistSlice ? (waistSlice.rzFront || waistSlice.rz) : 0.095) + waistOff;
    const rzBackWaist = (waistSlice ? (waistSlice.rzBack || waistSlice.rz) : 0.095) + waistOff;
    const cz = waistSlice ? waistSlice.cz : 0.020;

    for (let i = 0; i <= ny; i++) {
      const vNorm = i / ny;
      const y = yTop - vNorm * (yTop - yHem);
      const bodySlice = getTorsoSlice(Math.max(0.50, y), isMale);

      // Smooth A-line contour anchored to exact waist circumference (<= 2mm thick at waist)
      const flareRatio = Math.pow(vNorm, 1.15);
      const rx = Math.max((bodySlice ? bodySlice.rx : rxWaist) + waistOff, rxWaist + flareRatio * 0.08);
      const rzFront = Math.max((bodySlice ? (bodySlice.rzFront || bodySlice.rz) : rzFrontWaist) + waistOff, rzFrontWaist + flareRatio * 0.05);
      const rzBack = Math.max((bodySlice ? (bodySlice.rzBack || bodySlice.rz) : rzBackWaist) + waistOff, rzBackWaist + flareRatio * 0.05);

      const vTex = 1.0 - vNorm;

      for (let j = 0; j <= nx; j++) {
        const uFrac = j / nx;
        const theta = -Math.PI + uFrac * 2 * Math.PI;
        const x = rx * Math.sin(theta);
        const isFront = Math.cos(theta) >= 0;
        const z = isFront
          ? cz + rzFront * Math.cos(theta)
          : cz - rzBack * Math.abs(Math.cos(theta));
        verts.push(x, y, z);

        // Continuous 360° UV mapping so front and back views share the skirt texture & pattern
        const uT = 0.5 + Math.sin(theta) * 0.42;
        uvs.push(Math.max(0.01, Math.min(0.99, uT)), Math.max(0.01, Math.min(0.99, vTex)));
      }
    }

    const frontIndices = [];
    const backIndices = [];

    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nx; j++) {
        const a = i * (nx + 1) + j;
        const b = a + 1;
        const c = a + (nx + 1);
        const d = c + 1;
        const uFracMid = (j + 0.5) / nx;
        const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
        if (Math.cos(thetaMid) >= 0) {
          frontIndices.push(a, c, b, b, c, d);
        } else {
          backIndices.push(a, c, b, b, c, d);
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
    return geo;
  }

  // B. PANTS / JEANS / TROUSERS / SHORTS MODE
  // Strict Waist & Crotch Anchor:
  // 1) Unified 360° pelvis shell from waistband (yWaist) down to crotch line (yCrotch).
  //    Pants can NEVER bifurcate or split higher than the crotch line.
  // 2) Bifurcated left/right leg cylinders exclusively from yCrotch down to yAnkle.
  const yWaist = yTop;
  const yCrotch = isMale ? 0.86 : 0.82;
  const yAnkle = isShorts ? (isMale ? 0.58 : 0.54) : Math.min(yHem, yCrotch - 0.06);

  // 1) Upper Pelvis & Waistband Shell (yWaist -> yCrotch)
  const nyPelvis = 8;
  const nxPelvis = 28;
  const pelvisStartIdx = verts.length / 3;
  const pelvisTexSpan = Math.min(0.42, Math.max(0.22, (yWaist - yCrotch) / Math.max(0.18, yWaist - yAnkle)));

  for (let i = 0; i <= nyPelvis; i++) {
    const tPelvis = i / nyPelvis; // 0 at waist, 1 at crotch
    const y = yWaist - tPelvis * (yWaist - yCrotch);
    const sliceTorso = getTorsoSlice(y, isMale);
    const legTopSlice = getLegSlice(yCrotch, isMale);
    const fitOff = Math.max(0.0055, Math.min(layerOffset, 0.012));

    // Smooth convergence across lower pelvis (tPelvis >= 0.65) to match leg top ring
    // Eliminates any lateral or front/back step between pelvis and legs at all viewing angles.
    const legOuterEdge = legTopSlice.cx + legTopSlice.r + fitOff;
    const tBlend = Math.max(0, Math.min(1, (tPelvis - 0.65) / 0.35));
    const sBlend = tBlend * tBlend * (3 - 2 * tBlend);

    const rx = (1 - sBlend) * (sliceTorso.rx + fitOff) + sBlend * legOuterEdge;
    const cz = (1 - sBlend) * sliceTorso.cz + sBlend * legTopSlice.cz;
    const rzFront = (1 - sBlend) * ((sliceTorso.rzFront || sliceTorso.rz) + fitOff) + sBlend * (legTopSlice.rzFront + fitOff);
    const rzBack = (1 - sBlend) * ((sliceTorso.rzBack || sliceTorso.rz) + fitOff) + sBlend * (legTopSlice.rzBack + fitOff);
    const vTex = 0.98 - tPelvis * pelvisTexSpan * 0.94;

    for (let j = 0; j <= nxPelvis; j++) {
      const uFrac = j / nxPelvis;
      const theta = -Math.PI + uFrac * 2 * Math.PI;
      const isFront = Math.cos(theta) >= 0;
      const x = rx * Math.sin(theta);
      // Subtle crotch saddle indentation exclusively at the bottom crotch boundary (tPelvis -> 1)
      const centerT = Math.max(0, 1 - Math.abs(Math.sin(theta)) / 0.28);
      const saddlePinch = Math.pow(tPelvis, 2.5) * centerT * 0.008;
      const z = isFront
        ? cz + Math.max(0.02, rzFront - saddlePinch) * Math.cos(theta)
        : cz - Math.max(0.02, rzBack - saddlePinch) * Math.abs(Math.cos(theta));
      verts.push(x, y, z);

      const uTex = 0.5 + 0.46 * Math.sin(theta);
      uvs.push(
        Math.max(0.02, Math.min(0.98, uTex)),
        Math.max(0.02, Math.min(0.98, vTex))
      );
    }
  }

  const frontIndices = [];
  const backIndices = [];

  for (let i = 0; i < nyPelvis; i++) {
    for (let j = 0; j < nxPelvis; j++) {
      const a = pelvisStartIdx + i * (nxPelvis + 1) + j;
      const b = a + 1;
      const c = a + (nxPelvis + 1);
      const d = c + 1;
      const uFracMid = (j + 0.5) / nxPelvis;
      const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
      if (Math.cos(thetaMid) >= 0) {
        frontIndices.push(a, c, b, b, c, d);
      } else {
        backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  // 2) Lower Leg Tubes (yCrotch -> yAnkle, strictly <= yCrotch)
  const nyLeg = 14;
  const nxLeg = 18;
  const legSides = [-1, 1]; // Right (-X), Left (+X)

  legSides.forEach((side) => {
    const startIdx = verts.length / 3;

    for (let i = 0; i <= nyLeg; i++) {
      const vLeg = i / nyLeg;
      const y = yCrotch - vLeg * (yCrotch - yAnkle);
      const slice = getLegSlice(y, isMale);
      const cx = side * slice.cx;
      const cz = slice.cz;
      const fitOff = Math.max(0.0055, Math.min(layerOffset, 0.012));
      const minAnkleRx = isShorts ? 0 : 0.048;
      const minAnkleRz = isShorts ? 0 : 0.054;
      const rx = Math.max(minAnkleRx, slice.r + fitOff);
      const rzFront = Math.max(minAnkleRz, (slice.rzFront || slice.r) + fitOff);
      const rzBack = Math.max(minAnkleRz, (slice.rzBack || slice.r) + fitOff);

      const vTex = (0.98 - pelvisTexSpan * 0.94) - vLeg * (1 - pelvisTexSpan) * 0.94;

      for (let j = 0; j <= nxLeg; j++) {
        const uFrac = j / nxLeg;
        const theta = -Math.PI + uFrac * 2 * Math.PI;

        const isFront = Math.cos(theta) >= 0;
        const x = cx + rx * Math.sin(theta);
        const z = isFront
          ? cz + rzFront * Math.cos(theta)
          : cz - rzBack * Math.abs(Math.cos(theta));
        verts.push(x, y, z);

        const legCenter = side === -1 ? 0.30 : 0.70;
        const legSpan = 0.18;
        const uLeg = legCenter + Math.sin(theta) * (side === -1 ? legSpan : -legSpan);
        uvs.push(
          Math.max(0.02, Math.min(0.98, uLeg)),
          Math.max(0.02, Math.min(0.98, vTex))
        );
      }
    }

    for (let i = 0; i < nyLeg; i++) {
      for (let j = 0; j < nxLeg; j++) {
        const a = startIdx + i * (nxLeg + 1) + j;
        const b = a + 1;
        const c = a + (nxLeg + 1);
        const d = c + 1;
        const uFracMid = (j + 0.5) / nxLeg;
        const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
        if (Math.cos(thetaMid) >= 0) {
          frontIndices.push(a, c, b, b, c, d);
        } else {
          backIndices.push(a, c, b, b, c, d);
        }
      }
    }
  });

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates 3D footwear geometry mapping directly over avatar feet stance.
 */
export function createAnatomicalFootwearGeometry({
  isMale = false,
  yTop = 0.095,
  ySole = -0.008,
  layerOffset = 0.012,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const indices = [];

  const footCenterX = isMale ? 0.158 : 0.178;
  const footSides = [-footCenterX, footCenterX];
  const ny = 6;
  const nx = 16;

  footSides.forEach((cx, idx) => {
    const startIdx = verts.length / 3;

    for (let i = 0; i <= ny; i++) {
      const v = i / ny;
      const y = yTop - v * (yTop - ySole);

      // Ankle collar down to toe/sole center and radii
      const cz = isMale
        ? 0.025 + v * (0.065 - 0.025)
        : 0.045 + v * (0.113 - 0.045);
      const rx = (isMale ? 0.052 : 0.046) + v * 0.014 + layerOffset;
      const rz = (isMale ? 0.090 : 0.082) + v * 0.055 + layerOffset;
      const vTex = 1.0 - v;

      for (let j = 0; j <= nx; j++) {
        const u = j / nx;
        const theta = -Math.PI + u * 2 * Math.PI;
        const x = cx + rx * Math.sin(theta);
        const z = cz + rz * Math.cos(theta);
        verts.push(x, y, z);

        const uT = idx === 0
          ? 0.02 + ((Math.sin(theta) + 1) * 0.5) * 0.46
          : 0.52 + ((Math.sin(theta) + 1) * 0.5) * 0.46;
        uvs.push(Math.max(0, Math.min(1, uT)), Math.max(0, Math.min(1, vTex)));
      }
    }

    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nx; j++) {
        const a = startIdx + i * (nx + 1) + j;
        const b = a + 1;
        const c = a + (nx + 1);
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  });

  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates 3D accessory geometry mapped directly to its anatomical anchor on the avatar:
 *  - 'watch': Wristwatch / bracelet wrapped around the avatar's LEFT wrist (+X side)
 *             with a raised watch dial/bezel on the dorsal wrist surface.
 *  - 'necktie': Contoured collar band + knot + tapered front blade hanging from the
 *               neckline (y = 1.50 M / 1.44 F) down to the beltline (y = 1.06 M / 1.04 F),
 *               or outer scarf/shawl at Layer 8 (+0.019m) over outerwear.
 *  - 'belt': 360° contoured elliptical strap (`deformWeight = 1.0`) + flat rigid front buckle
 *            (`deformWeight = 0.0`) around the waistline (y = 1.08 M / 1.05 F), dynamically
 *            wrapping active bottom (`+0.002m` over Layer 3) or bare avatar/dress (`+0.011m`).
 *  - 'headwear': Rigid crown dome + visor/brim on the head (`deformWeight = 0.0`).
 *  - 'glasses': Rigid front frame + nose bridge + side temples resting on the face (`deformWeight = 0.0`).
 *  - 'bag': Rigid handbag/shoulder bag body (`deformWeight = 0.0`) + conforming shoulder/crossbody
 *           strap (`deformWeight = 1.0`) wrapped `+0.003m` over the outermost active torso layer.
 */
export function createAnatomicalAccessoryGeometry(
  type,
  {
    isMale = false,
    layerOffset = LAYER_COLLISION_OFFSETS.belt,
    hasBottom = false,
    hasOuterwear = false,
    hasTop = false,
    hasCollaredTop = false,
    collarOpen = false,
    garmentText = '',
    aspect = 1.0,
    beltSpec = null,
    beltLayout = null,
  } = {}
) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const indices = [];
  const deformWeights = [];
  let glassesFrontIdxCount = 0;

  const baseHeadY = isMale ? 1.70 : 1.62;

  if (type === 'watch') {
    // Avatar's anatomical LEFT wrist (+X side) in canonical A-pose:
    // Female wrist (arm t=0.70): center = (+0.362, 0.969, +0.008), forearm axis = (0.422, -0.906, 0.047)
    // Male wrist   (arm t=0.70): center = (+0.415, 1.047, +0.016), forearm axis = (0.434, -0.899, 0.062)
    const cx = isMale ? 0.415 : 0.362;
    const cy = isMale ? 1.047 : 0.969;
    const cz = isMale ? 0.016 : 0.008;
    const ax = isMale ? 0.434 : 0.422;
    const ay = isMale ? -0.899 : -0.906;
    const az = isMale ? 0.062 : 0.047;
    const aLen = Math.hypot(ax, ay, az) || 1;
    const uX = ax / aLen, uY = ay / aLen, uZ = az / aLen;

    // Orthonormal frame perpendicular to the angled forearm:
    // n1 points anterior-dorsal (+Z), n2 = u x n1 points lateral-radial (+X/+Y)
    let d1X = -uZ, d1Y = 0, d1Z = uX; // roughly +Z? Wait: uX > 0, so (0,0,1) Gram-Schmidt:
    // Project world +Z (0, 0, 1) perpendicular to u:
    d1X = -uZ * uX;
    d1Y = -uZ * uY;
    d1Z = 1 - uZ * uZ;
    const d1L = Math.hypot(d1X, d1Y, d1Z) || 1;
    const n1X = d1X / d1L, n1Y = d1Y / d1L, n1Z = d1Z / d1L;
    // n2 = u x n1
    const n2X = uY * n1Z - uZ * n1Y;
    const n2Y = uZ * n1X - uX * n1Z;
    const n2Z = uX * n1Y - uY * n1X;

    const bandHalfW = 0.012;
    const r1 = isMale ? 0.041 : 0.036; // dorsal-palmar wrist clearance radius
    const r2 = isMale ? 0.045 : 0.040; // radial-ulnar wrist clearance radius
    const ny = 6;
    const nx = 28;

    // 1. 360° Contoured Wrist Strap Band perpendicular to forearm axis (deformable = 1.0)
    for (let i = 0; i <= ny; i++) {
      const v = i / ny;
      const s = (0.5 - v) * 2 * bandHalfW;
      const ringCx = cx + s * uX;
      const ringCy = cy + s * uY;
      const ringCz = cz + s * uZ;
      for (let j = 0; j <= nx; j++) {
        const u = j / nx;
        const theta = -Math.PI + u * 2 * Math.PI;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const px = ringCx + r1 * cosT * n1X + r2 * sinT * n2X;
        const py = ringCy + r1 * cosT * n1Y + r2 * sinT * n2Y;
        const pz = ringCz + r1 * cosT * n1Z + r2 * sinT * n2Z;
        verts.push(px, py, pz);
        uvs.push(u, 1 - v);
        deformWeights.push(1.0);
      }
    }
    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nx; j++) {
        const a = i * (nx + 1) + j;
        const b = a + 1;
        const c = a + (nx + 1);
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    // 2. 3D Raised Watch Case Wall + Dial Face on anterior-outer wrist surface (rigid case = 0.0)
    const caseAngle = Math.PI * 0.18; // faces cleanly toward front-3/4 camera
    const dirX = Math.cos(caseAngle) * n1X + Math.sin(caseAngle) * n2X;
    const dirY = Math.cos(caseAngle) * n1Y + Math.sin(caseAngle) * n2Y;
    const dirZ = Math.cos(caseAngle) * n1Z + Math.sin(caseAngle) * n2Z;
    const tanX = -Math.sin(caseAngle) * n1X + Math.cos(caseAngle) * n2X;
    const tanY = -Math.sin(caseAngle) * n1Y + Math.cos(caseAngle) * n2Y;
    const tanZ = -Math.sin(caseAngle) * n1Z + Math.cos(caseAngle) * n2Z;

    const baseR = isMale ? 0.042 : 0.037;
    const caseDepth = 0.0085;
    const caseRadius = isMale ? 0.023 : 0.020;
    const nCaseR = 20;

    // Bezel side wall connecting strap surface to raised dial face
    const wallStartIdx = verts.length / 3;
    for (let ring = 0; ring <= 1; ring++) {
      const h = baseR + ring * caseDepth;
      const bx = cx + h * dirX;
      const by = cy + h * dirY;
      const bz = cz + h * dirZ;
      for (let j = 0; j <= nCaseR; j++) {
        const phi = (j / nCaseR) * 2 * Math.PI;
        const cP = Math.cos(phi) * caseRadius;
        const sP = Math.sin(phi) * caseRadius;
        verts.push(
          bx + cP * tanX + sP * uX,
          by + cP * tanY + sP * uY,
          bz + cP * tanZ + sP * uZ
        );
        uvs.push(0.5 + 0.42 * Math.cos(phi), 0.5 + 0.42 * Math.sin(phi));
        deformWeights.push(0.0);
      }
    }
    for (let j = 0; j < nCaseR; j++) {
      const a = wallStartIdx + j;
      const b = a + 1;
      const c = a + (nCaseR + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }

    // Raised Watch Dial Face Cap
    const dialStartIdx = verts.length / 3;
    const dialX = cx + (baseR + caseDepth) * dirX;
    const dialY = cy + (baseR + caseDepth) * dirY;
    const dialZ = cz + (baseR + caseDepth) * dirZ;
    verts.push(dialX, dialY, dialZ);
    uvs.push(0.5, 0.5);
    deformWeights.push(0.0);
    for (let j = 0; j <= nCaseR; j++) {
      const phi = (j / nCaseR) * 2 * Math.PI;
      const cP = Math.cos(phi) * caseRadius;
      const sP = Math.sin(phi) * caseRadius;
      verts.push(
        dialX + cP * tanX + sP * uX,
        dialY + cP * tanY + sP * uY,
        dialZ + cP * tanZ + sP * uZ
      );
      uvs.push(0.5 + 0.38 * Math.cos(phi), 0.5 + 0.38 * Math.sin(phi));
      deformWeights.push(0.0);
    }
    for (let j = 1; j <= nCaseR; j++) {
      indices.push(dialStartIdx, dialStartIdx + j, dialStartIdx + j + 1);
    }
  } else if (type === 'necktie' || type === 'scarf') {
    // Contoured 3D Necktie (nested strictly inside collared shirt fold with knot framed in V-cradle)
    // or Outer Scarf/Shawl (Layer 8 wrapped outside outerwear and collars).
    const isScarf = type === 'scarf' || /(?:scarf|shawl|wrap|stole|pashmina|צעיף|שאל|מטפחת)/i.test(garmentText);
    const nestUnderCollar = !isScarf && (hasCollaredTop || (hasTop && !collarOpen));
    const tieOffset = isScarf
      ? Math.max(LAYER_COLLISION_OFFSETS.outer_accessory, layerOffset)
      : nestUnderCollar
        ? (hasOuterwear ? LAYER_COLLISION_OFFSETS.base_top + 0.005 : LAYER_COLLISION_OFFSETS.mid_layer + 0.004)
        : Math.max(LAYER_COLLISION_OFFSETS.mid_layer + 0.002, layerOffset);
    const yTop = isMale ? (nestUnderCollar ? 1.508 : 1.502) : (nestUnderCollar ? 1.434 : 1.436);
    const yKnotBottom = isMale ? 1.472 : 1.402;
    const yTip = isMale ? 1.06 : 1.04;

    // 1. Neck Strap around the neck (tucked strictly between collar stand +3.2mm and outer folded wing +8..13mm)
    const smoothT = (a, b, x) => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const nyCollar = 3;
    const nxCollar = 24;
    const collarStartIdx = verts.length / 3;
    for (let i = 0; i <= nyCollar; i++) {
      const v = i / nyCollar;
      for (let j = 0; j <= nxCollar; j++) {
        const u = j / nxCollar;
        if (nestUnderCollar) {
          const gapAng = 0.08;
          const theta = gapAng + u * (2 * Math.PI - 2 * gapAng);
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          const backRatio = 1 - smoothT(-0.35, 0.75, cosT);
          const backTopY = hasOuterwear ? (isMale ? 1.526 : 1.439) : (isMale ? 1.539 : 1.448);
          const backBotY = hasOuterwear ? (isMale ? 1.520 : 1.433) : (isMale ? 1.533 : 1.442);
          const yBandTop = backTopY * backRatio + (yTop - 0.002) * (1 - backRatio);
          const yBandBot = backBotY * backRatio + (yTop - 0.011) * (1 - backRatio);
          const y = yBandTop - v * (yBandTop - yBandBot);
          const neckPt = sampleAnatomicalNeckRing(y, theta, isMale, 0.0024);
          const maxStrapRx = isMale ? 0.066 : 0.051;
          const strapX = Math.min(neckPt.rx, maxStrapRx) * sinT;
          verts.push(strapX, neckPt.y, neckPt.z);
        } else {
          const y = yTop - v * (yTop - (isMale ? 1.44 : 1.385));
          const slice = getTorsoSlice(y, isMale);
          const theta = -Math.PI + u * 2 * Math.PI;
          const rx = Math.min(slice.rx, isMale ? 0.082 : 0.068) + tieOffset;
          const rz = Math.min(slice.rz, isMale ? 0.078 : 0.066) + tieOffset;
          verts.push(rx * Math.sin(theta), y, slice.cz + rz * Math.cos(theta));
        }
        uvs.push(0.35 + u * 0.30, 0.96 - v * 0.08);
        deformWeights.push(1.0);
      }
    }
    for (let i = 0; i < nyCollar; i++) {
      for (let j = 0; j < nxCollar; j++) {
        const a = collarStartIdx + i * (nxCollar + 1) + j;
        indices.push(a, a + nxCollar + 1, a + 1, a + 1, a + nxCollar + 1, a + nxCollar + 2);
      }
    }

    // 2. Front Tie Knot / Scarf Drape Blade (yTop -> yTip)
    const nyBlade = 22;
    const nxBlade = 6;
    const bladeStartIdx = verts.length / 3;
    const ySpanBlade = Math.max(0.10, yTop - yTip);
    const knotSpanFrac = (yTop - yKnotBottom) / ySpanBlade;
    const chestSliceTie = getTorsoSlice(isMale ? 1.30 : 1.24, isMale);
    const chestAnchorTieZ = chestSliceTie.cz + (chestSliceTie.rzFront || chestSliceTie.rz);
    for (let i = 0; i <= nyBlade; i++) {
      const v = i / nyBlade; // 0 at top knot, 1 at bottom tip
      const y = yTop - v * ySpanBlade;
      const slice = getTorsoSlice(y, isMale);

      let halfWidth;
      let knotBumpZ = 0;
      if (isScarf) {
        halfWidth = 0.065 + Math.sin(v * Math.PI) * 0.020;
        knotBumpZ = 0.006;
      } else if (v <= knotSpanFrac) {
        const kt = v / Math.max(0.02, knotSpanFrac);
        halfWidth = (nestUnderCollar ? 0.022 : 0.026) - kt * (nestUnderCollar ? 0.009 : 0.010);
        knotBumpZ = Math.sin(kt * Math.PI * 0.72) * (nestUnderCollar ? 0.009 : 0.009);
      } else if (v < 0.86) {
        const bt = (v - knotSpanFrac) / (0.86 - knotSpanFrac);
        halfWidth = 0.013 + bt * 0.029; // expands naturally down chest placket to 4.2cm blade
        const postKnotEase = Math.max(0, 1 - (v - knotSpanFrac) / 0.14);
        knotBumpZ = postKnotEase * 0.0055;
      } else {
        const tt = (v - 0.86) / 0.14;
        halfWidth = Math.max(0.002, 0.042 * (1 - tt)); // crisp V-point tip
      }

      const neckFront = (nestUnderCollar && v <= knotSpanFrac + 0.06)
        ? sampleAnatomicalNeckRing(y, 0, isMale, 0.0042)
        : null;
      // Clear shirt chest placket + untucked fit ease across full sternum/belly without floating at neck;
      // when worn under outerwear (`hasOuterwear`), tuck the lower blade smoothly inside the buttoned blazer front below y ≈ 1.32.
      const shirtFrontBonus = (!isScarf && (hasCollaredTop || hasTop))
        ? (hasOuterwear
            ? (isMale ? 0.019 : 0.020)
            : (isMale ? 0.030 : 0.035))
        : tieOffset;
      const manubriumBump = (!isScarf && (hasCollaredTop || hasTop))
        ? Math.exp(-Math.pow((y - (isMale ? 1.462 : 1.394)) / 0.034, 2)) * (hasOuterwear ? 0.002 : 0.003)
        : 0;
      const underBlazerFade = (!isScarf && hasOuterwear)
        ? smoothT(isMale ? 1.36 : 1.30, isMale ? 1.24 : 1.18, y)
        : 0;
      const tLowDrape = (!isScarf && !hasOuterwear && (hasCollaredTop || hasTop) && y < (isMale ? 1.30 : 1.24))
        ? smoothT(isMale ? 1.30 : 1.24, isMale ? 1.12 : 1.08, y)
        : 0;
      const rawTorsoZ = slice.cz + (slice.rzFront || slice.rz);
      const drapedTorsoZ = rawTorsoZ * (1 - tLowDrape) + Math.max(rawTorsoZ, chestAnchorTieZ * 0.96) * tLowDrape;
      const bustClear = (!isScarf && !isMale && y >= 1.15 && y <= 1.32 && (hasCollaredTop || hasTop))
        ? Math.sin(Math.max(0, Math.min(1, (y - 1.15) / 0.17)) * Math.PI) * (hasOuterwear ? 0.008 : 0.015)
        : 0;
      const baseFrontZ = drapedTorsoZ + (shirtFrontBonus + manubriumBump + bustClear) * (1 - 0.85 * underBlazerFade);
      const rzFrontZ = neckFront
        ? Math.max(baseFrontZ, neckFront.z + 0.0045)
        : baseFrontZ;
      for (let j = 0; j <= nxBlade; j++) {
        const u = j / nxBlade; // 0..1 across tie width
        const x = (u - 0.5) * 2 * halfWidth;
        const bevelZ = Math.sin(u * Math.PI) * (v <= knotSpanFrac ? 0.005 : 0.0035);
        const z = rzFrontZ + knotBumpZ + bevelZ;
        verts.push(x, y, z);
        uvs.push(0.32 + u * 0.36, 0.98 - v * 0.94);
        deformWeights.push(1.0);
      }
    }
    for (let i = 0; i < nyBlade; i++) {
      for (let j = 0; j < nxBlade; j++) {
        const a = bladeStartIdx + i * (nxBlade + 1) + j;
        const b = a + 1;
        const c = a + (nxBlade + 1);
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    if (!isScarf) {
      geo.userData.isNecktieOverlay = true;
      geo.userData.isInnerLayer = Boolean(hasOuterwear);
    }
  } else if (type === 'headwear') {
    // Rigid Anchor Transformation: snug scale offset on Head crown with zero shrinkwrap deformation
    const ny = 8;
    const nx = 20;
    const rHead = 0.118;
    for (let i = 0; i <= ny; i++) {
      const v = i / ny;
      const phi = v * (Math.PI * 0.45);
      const y = baseHeadY - 0.032 + rHead * Math.cos(phi);
      const r = rHead * Math.sin(phi) + 0.012;

      for (let j = 0; j <= nx; j++) {
        const u = j / nx;
        const theta = -Math.PI + u * 2 * Math.PI;
        const headCenterZ = 0.035 + (isMale ? MALE_HEAD_POSTURE_SHIFT_Z : 0);
        verts.push(r * Math.sin(theta), y, headCenterZ + r * Math.cos(theta));
        uvs.push(u, 1 - v);
        deformWeights.push(0.0);
      }
    }
    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nx; j++) {
        const a = i * (nx + 1) + j;
        indices.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
    }
  } else if (type === 'glasses') {
    // Align center of glasses directly to measured pupil/eyelash height (`1.6705 m` M / `1.569 m` F)
    // matching the 2D outfit view, with proportional frame bounds and nose-bridge clearance.
    const yEye = isMale ? 1.6705 : 1.569;
    const frameW = isMale ? 0.138 : 0.132;
    const clampedAspect = Number.isFinite(aspect) && aspect > 0.4
      ? Math.max(2.1, Math.min(3.6, aspect))
      : 3.0;
    const frameH = Math.max(0.038, Math.min(0.056, frameW / clampedAspect));
    const zFront = isMale ? 0.145 : 0.160;
    const zCurveDrop = 0.029;
    const nxG = 16;
    const nyG = 4;
    for (let i = 0; i <= nyG; i++) {
      const v = i / nyG;
      const y = yEye + frameH * 0.50 - v * frameH;
      for (let j = 0; j <= nxG; j++) {
        const u = j / nxG;
        const x = (u - 0.5) * frameW;
        const curveZ = zFront - Math.pow(Math.abs(u - 0.5) * 2, 1.8) * zCurveDrop;
        verts.push(x, y, curveZ);
        uvs.push(u, 1 - v);
        deformWeights.push(0.0);
      }
    }
    for (let i = 0; i < nyG; i++) {
      for (let j = 0; j < nxG; j++) {
        const a = i * (nxG + 1) + j;
        indices.push(a, a + nxG + 1, a + 1, a + 1, a + nxG + 1, a + nxG + 2);
      }
    }
    glassesFrontIdxCount = indices.length;

    // 2. Sculpted 3D Temple Arms / Handles (Group 1): connect seamlessly into the outer frame
    // hinges, clear the lateral temples, rest directly atop the superior ear crease, and curve
    // cleanly behind the ears on both male and female GLBs.
    const yHinge = yEye + frameH * 0.18;
    const zOuter = zFront - zCurveDrop;
    const templeStations = isMale
      ? [
          [frameW * 0.455, yHinge, zOuter + 0.004, 0.0030, 0.0014],
          [frameW * 0.495, yHinge, zOuter - 0.003, 0.0033, 0.0015],
          [0.0725, yHinge - 0.002, 0.080, 0.0029, 0.0014],
          [0.0755, yHinge - 0.005, 0.045, 0.0025, 0.0013],
          [0.0772, 1.671, 0.018, 0.0023, 0.0013], // superior ear crease (front)
          [0.0778, 1.669, 0.002, 0.0022, 0.0013], // resting atop ear crest
          [0.0762, 1.660, -0.010, 0.0024, 0.0014], // curving down behind ear helix
          [0.0740, 1.646, -0.018, 0.0022, 0.0013], // behind-ear tip
        ]
      : [
          [frameW * 0.455, yHinge, zOuter + 0.004, 0.0028, 0.0013],
          [frameW * 0.495, yHinge, zOuter - 0.003, 0.0031, 0.0014],
          [0.0695, yHinge - 0.001, 0.095, 0.0027, 0.0013],
          [0.0725, yHinge - 0.001, 0.062, 0.0024, 0.0012],
          [0.0742, 1.575, 0.038, 0.0022, 0.0012], // superior ear crease (front)
          [0.0748, 1.574, 0.022, 0.0021, 0.0012], // resting atop ear crest
          [0.0728, 1.564, 0.010, 0.0023, 0.0013], // curving down behind ear helix
          [0.0698, 1.550, 0.000, 0.0021, 0.0012], // behind-ear tip
        ];
    const segN = 8;
    for (const side of [-1, 1]) {
      const armStart = verts.length / 3;
      const nSt = templeStations.length;
      for (let s = 0; s < nSt; s++) {
        const [xAbs, py, pz, halfH, halfW] = templeStations[s];
        const px = side * xAbs;
        // Tangent along the temple spine in YZ plane to orient the cross-section cleanly around the ear bend
        const sPrev = Math.max(0, s - 1);
        const sNext = Math.min(nSt - 1, s + 1);
        const dy = templeStations[sNext][1] - templeStations[sPrev][1];
        const dz = templeStations[sNext][2] - templeStations[sPrev][2];
        const tLen = Math.hypot(dy, dz) || 1;
        // Up normal perpendicular to spine tangent in YZ plane (pointing generally +Y)
        const nyUp = -dz / tLen;
        const nzUp = dy / tLen;
        for (let k = 0; k <= segN; k++) {
          const ang = (k / segN) * Math.PI * 2;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          // Slightly squared superellipse cross-section for realistic acetate/metal temples
          const rx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.72) * halfW;
          const ry = Math.sign(sa) * Math.pow(Math.abs(sa), 0.72) * halfH;
          verts.push(px + rx, py + ry * nyUp, pz + ry * nzUp);
          uvs.push(s / (nSt - 1), k / segN);
          deformWeights.push(0.0);
        }
      }
      const stride = segN + 1;
      for (let s = 0; s < nSt - 1; s++) {
        for (let k = 0; k < segN; k++) {
          const a = armStart + s * stride + k;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }
      // Close rear temple tip cap cleanly
      const tipCenterIdx = verts.length / 3;
      const tipSt = templeStations[nSt - 1];
      verts.push(side * tipSt[0], tipSt[1], tipSt[2]);
      uvs.push(1, 0.5);
      deformWeights.push(0.0);
      const lastRing = armStart + (nSt - 1) * stride;
      for (let k = 0; k < segN; k++) {
        indices.push(lastRing + k, tipCenterIdx, lastRing + k + 1);
      }
    }
  } else if (type === 'bag') {
    // 1. Rigid Bag_Body (`deformWeight = 0.0`) slim rounded tote/handbag near right hip (-X side)
    const cx = isMale ? -0.235 : -0.21;
    const cy = isMale ? 0.84 : 0.80;
    const cz = 0.03;
    const hw = 0.032;
    const hh = 0.105;
    const hd = 0.088;
    const nyB = 8;
    const nxB = 20;
    for (let i = 0; i <= nyB; i++) {
      const v = i / nyB;
      const y = cy + hh - v * (hh * 2);
      for (let j = 0; j <= nxB; j++) {
        const u = j / nxB;
        const theta = -Math.PI + u * 2 * Math.PI;
        const sx = Math.sin(theta);
        const cz0 = Math.cos(theta);
        verts.push(
          cx + hw * Math.sign(sx) * Math.pow(Math.abs(sx), 0.55),
          y,
          cz + hd * Math.sign(cz0) * Math.pow(Math.abs(cz0), 0.55)
        );
        uvs.push(u, 1 - v);
        deformWeights.push(0.0);
      }
    }
    for (let i = 0; i < nyB; i++) {
      for (let j = 0; j < nxB; j++) {
        const a = i * (nxB + 1) + j;
        indices.push(a, a + nxB + 1, a + 1, a + 1, a + nxB + 1, a + nxB + 2);
      }
    }

    // 2. Conforming Strap (`deformWeight = 1.0`) for crossbody / shoulder / backpack bags:
    // Shrinkwraps against outermost active torso layer (Outerwear +0.016m or Mid-Layer +0.010m) + 0.003m
    const hasStrap = /(?:crossbody|shoulder|messenger|satchel|tote|backpack|תיק צד|תיק כתף|תרמיל|גב)/i.test(garmentText);
    if (hasStrap) {
      const strapStartIdx = verts.length / 3;
      const baseTorsoLayer = hasOuterwear
        ? LAYER_COLLISION_OFFSETS.outerwear
        : LAYER_COLLISION_OFFSETS.mid_layer;
      const strapOffset = baseTorsoLayer + LAYER_COLLISION_OFFSETS.bag_strap_delta;
      const yShoulder = isMale ? 1.46 : 1.40;
      const yBagTop = cy + hh;
      const nyS = 14;
      const nxS = 2;
      const strapHalfW = 0.012;
      for (let i = 0; i <= nyS; i++) {
        const v = i / nyS;
        const y = yShoulder - v * (yShoulder - yBagTop);
        const slice = getTorsoSlice(y, isMale);
        const xCenter = (isMale ? 0.11 : 0.09) * (1 - v) + cx * v;
        const rzFront = (slice.rzFront || slice.rz) + strapOffset;
        for (let j = 0; j <= nxS; j++) {
          const u = j / nxS;
          const x = xCenter + (u - 0.5) * 2 * strapHalfW;
          const z = slice.cz + rzFront;
          verts.push(x, y, z);
          uvs.push(0.45 + u * 0.1, 0.95 - v * 0.4);
          deformWeights.push(1.0);
        }
      }
      for (let i = 0; i < nyS; i++) {
        for (let j = 0; j < nxS; j++) {
          const a = strapStartIdx + i * (nxS + 1) + j;
          indices.push(a, a + nxS + 1, a + 1, a + 1, a + nxS + 1, a + nxS + 2);
        }
      }
    }
  } else {
    return createRealisticBeltGeometry({
      isMale,
      hasBottom,
      layerOffset,
      getTorsoSlice,
      garmentText,
      beltSpec,
      beltLayout,
    });
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('deformWeight', new THREE.Float32BufferAttribute(deformWeights, 1));
  geo.setIndex(indices);
  if (type === 'glasses' && glassesFrontIdxCount > 0 && indices.length > glassesFrontIdxCount) {
    geo.clearGroups();
    geo.addGroup(0, glassesFrontIdxCount, 0);
    geo.addGroup(glassesFrontIdxCount, indices.length - glassesFrontIdxCount, 1);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Vertical placement + clearance of a garment shell for each clothing slot,
 * expressed in the avatar's base (un-morphed) metric space.
 * Enforces the 9-Layer Collision Protocol radial offsets and realistic fabric thickness (0.2 mm to 3.0 mm).
 */
export function resolveShellFit({
  rawSlot,
  garmentText = '',
  isMale = false,
  hasOuterwear = false,
  hasBottom = false,
  garment = null,
  aspect = 0.55,
  shellMask = null,
  isOverCoat = false,
  hasOverCoat = false,
} = {}) {
  const fullText = `${garmentText} ${resolveGarmentMetadataText(garment)}`.toLowerCase();
  const has = (...words) => words.some((w) => fullText.includes(w));
  const isStrapless = has(
    'strapless', 'tube', 'bandeau', 'corset', 'bustier', 'sweetheart',
    'סטרפלס', 'בנדו', 'קורסט', 'מחוך', 'בוסטייה', 'טיוב',
    'sans bretelles', 'trägerlos', 'korsett', 'palabra de honor', 'corse', 'corsé',
    'بدון حمالات', 'كورسيه', 'مشد'
  );
  const isWideOrLoose = has('wide', 'loose', 'baggy', 'oversized', 'hip-hop', 'hip hop', 'cargo', 'relaxed', 'boyfriend', 'flair', 'flare', 'palazzo', 'ball gown', 'רחב', 'רפוי', 'אוברסייז');
  if (rawSlot === 'top') {
    const { lengthType, yBottom } = resolveGarmentLength({
      garment,
      garmentText: fullText,
      slot: 'top',
      isSkirt: false,
      shellMask,
      aspect,
      isMale,
    });
    const isExplicitOuterwear =
      hasUnicodeTerm(fullText, RE_NON_TUCKABLE_TOP) ||
      has('overcoat', 'parka', 'puffer') ||
      yBottom < (isMale ? 0.90 : 0.86);
    const isTuckable = !isExplicitOuterwear;
    const isTucked = hasBottom && isTuckable;
    const yTop = isStrapless ? (isMale ? 1.34 : 1.30) : (isMale ? 1.515 : 1.455);
    const fabricThickness = resolveFabricThickness(fullText, 'top', false);
    // Layer 1 (+0.003m) when tucked into bottom or worn under outerwear; Layer 4 (+0.010m) when worn as outer mid-layer
    const layerOffset = (hasOuterwear || isTucked)
      ? LAYER_COLLISION_OFFSETS.base_top
      : LAYER_COLLISION_OFFSETS.mid_layer;
    return { yTop, yBottom, layerOffset, fabricThickness, isSkirt: false, isStrapless, isWideOrLoose, isTucked, lengthType };
  }
  if (rawSlot === 'outerwear') {
    const idText = `${garmentText} ${garment ? resolveGarmentIdentityText(garment) : ''}`.toLowerCase().trim();
    const cutText = idText || fullText;
    const hasExplicitLongCoat = hasUnicodeTerm(cutText, RE_EXPLICIT_LONG_COAT);
    const isStandardBlazerOrJacket =
      !hasExplicitLongCoat &&
      hasUnicodeTerm(cutText, RE_BLAZER_JACKET_CUT);
    const { lengthType, yBottom } = resolveGarmentLength({
      garment,
      garmentText: fullText,
      slot: 'outerwear',
      isSkirt: false,
      shellMask,
      aspect,
      isMale,
    });
    const fabricThickness = resolveFabricThickness(fullText, 'outerwear', false);
    const layerOffset = isOverCoat
      ? LAYER_COLLISION_OFFSETS.outer_coat
      : (hasOverCoat ? LAYER_COLLISION_OFFSETS.mid_layer + 0.003 : LAYER_COLLISION_OFFSETS.outerwear);
    // Layer 7 (+0.016m, or +0.025m over mid-layer coat): worn strictly outside bottoms and mid-layers
    return {
      yTop: isMale ? 1.520 : 1.460,
      yBottom,
      layerOffset,
      fabricThickness,
      isSkirt: false,
      isStrapless: false,
      isWideOrLoose: !isStandardBlazerOrJacket || isWideOrLoose,
      lengthType,
    };
  }
  if (rawSlot === 'dress') {
    const { lengthType, yBottom } = resolveGarmentLength({
      garment,
      garmentText: fullText,
      slot: 'dress',
      isSkirt: false,
      shellMask,
      aspect,
      isMale,
    });
    const yTop = isStrapless ? (isMale ? 1.34 : 1.30) : (isMale ? 1.515 : 1.455);
    const fabricThickness = resolveFabricThickness(fullText, 'dress', false);
    return {
      yTop,
      yBottom,
      layerOffset: LAYER_COLLISION_OFFSETS.mid_layer,
      fabricThickness,
      isSkirt: false,
      isStrapless,
      isWideOrLoose,
      lengthType,
    };
  }
  if (rawSlot === 'bottom') {
    const isSkirt = hasUnicodeTerm(fullText, RE_SKIRT_TERMS);
    const { lengthType, yBottom } = resolveBottomLength({
      garment,
      garmentText: fullText,
      aspect,
      isMale,
      isSkirt,
      shellMask,
    }) || {};
    const fabricThickness = resolveFabricThickness(fullText, 'bottom', isSkirt);
    return {
      yTop: isMale ? 1.08 : 1.05,
      yBottom,
      layerOffset: LAYER_COLLISION_OFFSETS.bottom,
      fabricThickness,
      isSkirt,
      isStrapless: false,
      isWideOrLoose,
      lengthType,
    };
  }
  return null;
}

/**
 * GarmentMesh3D
 *
 * Renders an active outfit piece in the 3D Try-On Dressing Room. Clothing keeps the
 * silhouette of its own photo (sleeves, pant legs, hem) as a front/back shell that is
 * inflated to the avatar's body profile; item-group back views supply the back sheet.
 * Footwear and accessories use dedicated fitted geometry.
 */
