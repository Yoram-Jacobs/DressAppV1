/**
 * Parametric anatomical garment geometry builders and 9-layer shell fit
 * solver (React-free).
 */
import * as THREE from 'three';
import { getTorsoSlice } from './avatarAnatomyMath';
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
import {
  JEWELRY_AND_NECKWEAR_SUBTYPES,
  normalizeAccessorySubtype,
  createJewelryOrNeckwearGeometry,
} from './jewelryAndNeckwear3D';

export { JEWELRY_AND_NECKWEAR_SUBTYPES };

/**
 * Creates 3D accessory geometry mapped directly to its anatomical anchor on the avatar:
 *  - 'watch': Wristwatch / bracelet wrapped around the avatar's LEFT wrist (+X side)
 *             with a raised watch dial/bezel on the dorsal wrist surface.
 *  - 'necktie': Contoured collar band + knot + tapered front blade hanging from the
 *               neckline (y = 1.50 M / 1.44 F) down to the beltline (y = 1.06 M / 1.04 F),
 *               or outer scarf/shawl at Layer 8 (+0.019m) over outerwear.
 *  - 'bowtie', 'scarf', 'necklace', 'choker', 'earrings', 'bracelet', 'ring':
 *      Watertight 3D jewelry & neckwear geometries delegated to `jewelryAndNeckwear3D.js`
 *      (also reachable via `opts.subtype` or generic `rawSlot` values `'jewelry'`, `'neckwear'`,
 *      `'accessory'`, `'accessories'`).
 *  - 'belt' (default fallback): 360° contoured elliptical strap (`deformWeight = 1.0`) + flat rigid front buckle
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
    bagLayout = null,
    subtype = '',
    side = null,
    dropLength = null,
    bandWidth = null,
    pendant = undefined,
  } = {}
) {
  const jewelrySubtype = normalizeAccessorySubtype(type, { subtype, garmentText });
  if (jewelrySubtype) {
    return createJewelryOrNeckwearGeometry(jewelrySubtype, {
      isMale,
      layerOffset,
      hasBottom,
      hasOuterwear,
      hasTop,
      hasCollaredTop,
      collarOpen,
      garmentText,
      aspect,
      side,
      dropLength,
      bandWidth,
      pendant,
    });
  }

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
    // Align center of glasses directly to measured pupil/eyelash height (`1.6705 m` M / `1.566 m` F)
    // matching the 2D outfit view, keeping lateral width & temple hinges locked to the avatar's exact
    // ear/temple landmarks while scaling frameHalfH proportionally from 1 / aspect (0.014..0.028 m).
    const yEye = isMale ? 1.6705 : 1.566;
    const frameW = isMale ? 0.138 : 0.130;
    const safeAspect = Number.isFinite(aspect) && aspect > 0.4 ? aspect : 3.0;
    const frameHalfH = Math.max(0.014, Math.min(0.028, (frameW * 0.5) / safeAspect));
    const frameH = frameHalfH * 2;
    const zFront = isMale ? 0.143 : 0.155;
    const zCurveDrop = 0.029;
    const nxG = 16;
    const nyG = 4;
    for (let i = 0; i <= nyG; i++) {
      const v = i / nyG;
      const y = yEye + frameHalfH - v * frameH;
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
    geo.userData = {
      ...(geo.userData || {}),
      frameW,
      frameHalfH,
      frameH,
      yEye,
    };
  } else if (type === 'bag') {
    // 1. Rigid Bag_Body (`deformWeight = 0.0`) slim rounded bag near right hip (-X side),
    //    scaled proportionally from photo bodyScale/bodyAspect relative to avatar torso width.
    const cx = isMale ? -0.235 : -0.21;
    const cy = isMale ? 0.84 : 0.80;
    const cz = 0.03;
    const hipSlice = getTorsoSlice(cy, isMale);
    const torsoScale = Math.max(0.88, Math.min(1.18, (hipSlice.rx || 0.17) / 0.17));
    const isClutch = /(?:clutch|pouch|wallet|evening|wristlet|קלאץ|ארנק)/i.test(garmentText);
    const isTote = /(?:tote|shopper|beach|weekender|duffel|backpack|טוט|שופר|תרמיל|תיק גב)/i.test(garmentText);
    const baseScale = isClutch ? 0.72 : (isTote ? 1.24 : 1.0);
    const photoScale = Number.isFinite(bagLayout?.bodyScale) ? Math.max(0.80, Math.min(1.25, bagLayout.bodyScale)) : 1.0;
    const effAspect = Number.isFinite(bagLayout?.bodyAspect) && bagLayout.bodyAspect > 0.3
      ? Math.max(0.50, Math.min(2.0, bagLayout.bodyAspect))
      : (Number.isFinite(aspect) && aspect > 0.3 ? Math.max(0.50, Math.min(2.0, aspect)) : 0.84);
    const sizeMult = baseScale * photoScale * torsoScale;
    const hw = 0.032 * Math.max(0.70, Math.min(1.30, sizeMult));
    const hd = Math.max(0.062, Math.min(0.145, 0.088 * sizeMult));
    const hh = Math.max(0.052, Math.min(0.165, hd / effAspect));
    geo.userData = {
      ...(geo.userData || {}),
      bagHalfW: hw,
      bagHalfH: hh,
      bagHalfD: hd,
      bodyScale: photoScale,
      bodyAspect: effAspect,
    };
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
  const fullText = `${garmentText} ${resolveGarmentMetadataText(garment)}`.replace(/\u00a0/g, ' ').toLowerCase();
  const has = (...words) => words.some((w) => fullText.includes(w));
  const gaSleeveLen = String(garment?.garment_anatomy?.sleeve_length || garment?.rawItem?.garment_anatomy?.sleeve_length || '').toLowerCase();
  const hasStrapsOrSleeves =
    (gaSleeveLen && gaSleeveLen !== 'sleeveless') ||
    /\b(?:off[\s_-]*(?:the[\s_-]*)?shoulder|bardot|straps?|spaghetti\s*straps?|cap\s*sleeves?|short\s*sleeves?|long\s*sleeves?)\b|שרוול|כתפיות/iu.test(fullText);
  const isStrapless =
    !hasStrapsOrSleeves &&
    has(
      'strapless', 'tube', 'bandeau', 'corset', 'bustier',
      'סטרפלס', 'בנדו', 'קורסט', 'מחוך', 'בוסטייה', 'טיוב',
      'sans bretelles', 'trägerlos', 'korsett', 'palabra de honor', 'corse', 'corsé',
      'بدון حمالات', 'كورسيه', 'مشد'
    );
  const isWideOrLoose = has('wide', 'loose', 'baggy', 'oversized', 'hip-hop', 'hip hop', 'cargo', 'relaxed', 'boyfriend', 'flair', 'flare', 'palazzo', 'ball gown', 'ball dress', 'רחב', 'רפוי', 'אוברסייז');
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
      yTop: isMale ? 1.514 : 1.442,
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
