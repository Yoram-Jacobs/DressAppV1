import fs from 'node:fs';
import path from 'node:path';
import {
  resolveGarmentLength,
  extractApparelSilhouetteProfile,
  resolveBottomPhotoLength,
} from '../garmentLengthProfile';
import { resolveBottomLength } from '../garmentSilhouette';
import {
  createRealisticTopGeometry,
  createRealisticDressGeometry,
  createRealisticBottomGeometry,
} from '../garmentBuilder3D';

function makeSyntheticMask({ nx = 100, ny = 100, runsAtFrac }) {
  const runsByRow = [];
  for (let j = 0; j <= ny; j++) {
    runsByRow.push(runsAtFrac(j / ny, nx));
  }
  return { runsByRow, nx, ny };
}

/**
 * Builds a clean rectangular upper-body mask whose exact shoulder-to-hem height/width ratio
 * equals `targetRatio` (ignoring sleeves or optional hood dome).
 */
function makeUpperBodyCutout({
  targetRatio,
  aspect = 0.75,
  torsoFrac = 0.50,
  sleeveMode = 'none', // 'none' | 'short_merged' | 'three_q_sep' | 'long_sep'
  hoodDomeFrac = 0,    // fraction of body height sticking up as narrow hood above shoulders
  nx = 100,
  ny = 120,
}) {
  // targetRatio = (bodyHeightRows / ny) / ((shoulderTrunkW / nx) * aspect)
  const wNorm = torsoFrac * aspect;
  const bodyHFrac = Math.min(0.92 - hoodDomeFrac, targetRatio * wNorm);
  const effectiveAspect = bodyHFrac < targetRatio * wNorm
    ? (0.90 - hoodDomeFrac) / (targetRatio * torsoFrac)
    : aspect;
  const finalBodyHFrac = Math.min(0.90 - hoodDomeFrac, targetRatio * torsoFrac * effectiveAspect);
  const fShoulder = Math.max(0.04, 0.05 + hoodDomeFrac);
  const fBot = Math.min(0.96, fShoulder + finalBodyHFrac);
  const fTop = fShoulder - hoodDomeFrac;
  const tHalf = torsoFrac * 0.5;
  const tL = 0.5 - tHalf;
  const tR = 0.5 + tHalf;

  const shellMask = makeSyntheticMask({
    nx,
    ny,
    runsAtFrac: (f, w) => {
      if (f < fTop || f > fBot) return [];
      if (f < fShoulder) {
        // Narrow protruding hood dome above shoulders
        return [[w * (0.5 - tHalf * 0.45), w * (0.5 + tHalf * 0.45)]];
      }
      const bRel = (f - fShoulder) / Math.max(0.01, fBot - fShoulder);
      if (sleeveMode === 'short_merged' && bRel <= 0.36) {
        return [[w * (tL - 0.16), w * (tR + 0.16)]];
      }
      if (sleeveMode === 'three_q_sep') {
        if (bRel <= 0.18) return [[w * (tL - 0.16), w * (tR + 0.16)]];
        if (bRel <= 0.60) return [[w * (tL - 0.16), w * (tL - 0.04)], [w * tL, w * tR], [w * (tR + 0.04), w * (tR + 0.16)]];
      }
      if (sleeveMode === 'long_sep') {
        if (bRel <= 0.18) return [[w * (tL - 0.16), w * (tR + 0.16)]];
        if (bRel <= 0.88) return [[w * (tL - 0.16), w * (tL - 0.04)], [w * tL, w * tR], [w * (tR + 0.04), w * (tR + 0.16)]];
      }
      return [[w * tL, w * tR]];
    },
  });
  return { shellMask, aspect: effectiveAspect };
}

/**
 * Builds a clean bottom mask (trousers with optional spread legs, or flared skirt) whose
 * exact `hRows / ny / ((topWaistW / nx) * aspect)` equals `targetRatio`.
 */
function makeBottomCutout({
  targetRatio,
  waistFrac = 0.36,
  spreadLegWidth = 0.92,
  isSkirt = false,
  flareFactor = 1.0,
  tilted = false,
  nx = 100,
  ny = 120,
}) {
  // Keep vertical span at 0.90 so aspect encodes exact physical proportion
  const fTop = 0.05;
  const fBot = 0.95;
  const hFrac = fBot - fTop;
  const aspect = hFrac / (targetRatio * waistFrac);
  const wHalf = waistFrac * 0.5;

  const shellMask = makeSyntheticMask({
    nx,
    ny,
    runsAtFrac: (f, w) => {
      if (f < fTop || f > fBot) return [];
      const rel = (f - fTop) / hFrac;
      const cx = tilted ? w * (0.44 + rel * 0.12) : w * 0.5;
      if (isSkirt) {
        const hw = w * wHalf * (1 + (flareFactor - 1) * rel);
        return [[Math.max(0, cx - hw), Math.min(w, cx + hw)]];
      }
      if (rel < 0.28) {
        // Unified waistband + upper pelvis
        const hw = w * wHalf * (1 + rel * 0.25);
        return [[Math.max(0, cx - hw), Math.min(w, cx + hw)]];
      }
      // Bifurcated legs flaring outward to `spreadLegWidth`
      const spreadT = (rel - 0.28) / 0.72;
      const outerHalf = w * (wHalf * 1.07 + spreadT * (spreadLegWidth * 0.5 - wHalf * 1.07));
      const innerGapHalf = w * (0.04 + spreadT * Math.max(0.06, spreadLegWidth * 0.18));
      const lEnd = Math.max(cx - outerHalf + 4, cx - innerGapHalf);
      const rStart = Math.min(cx + outerHalf - 4, cx + innerGapHalf);
      return [
        [Math.max(0, cx - outerHalf), lEnd],
        [rStart, Math.min(w, cx + outerHalf)],
      ];
    },
  });
  return { shellMask, aspect };
}

describe('Image-first shoulder-anchored & waist-anchored 3D apparel proportions', () => {
  test('garmentLengthProfile.js remains a pure acyclic leaf module with zero THREE imports', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../garmentLengthProfile.js'), 'utf8');
    expect(src).not.toMatch(/from\s+['"]three['"]/);
    expect(src).not.toMatch(/require\(['"]three['"]\)/);
  });

  test('cropped vs hip vs tunic tops titled generically "Shirt" derive length purely from shoulder-anchored cutout', () => {
    const crop = makeUpperBodyCutout({ targetRatio: 0.85, sleeveMode: 'short_merged' });
    const hip = makeUpperBodyCutout({ targetRatio: 1.38, sleeveMode: 'short_merged' });
    const tunic = makeUpperBodyCutout({ targetRatio: 1.95, sleeveMode: 'long_sep' });

    const rCrop = resolveGarmentLength({ garment: { title: 'Shirt' }, garmentText: 'Shirt', slot: 'top', isMale: true, ...crop });
    const rHip = resolveGarmentLength({ garment: { title: 'Shirt' }, garmentText: 'Shirt', slot: 'top', isMale: true, ...hip });
    const rTunic = resolveGarmentLength({ garment: { title: 'Shirt' }, garmentText: 'Shirt', slot: 'top', isMale: true, ...tunic });

    expect(rCrop.source).toBe('photo');
    expect(rHip.source).toBe('photo');
    expect(rTunic.source).toBe('photo');

    // Anchored at yShoulder=1.48, refShoulderM=0.41 -> 1.13, 0.91, 0.68 m
    expect(rCrop.yBottom).toBeGreaterThan(1.06);
    expect(rCrop.yBottom).toBeLessThan(1.19);
    expect(rHip.yBottom).toBeGreaterThan(0.84);
    expect(rHip.yBottom).toBeLessThan(0.98);
    expect(rTunic.yBottom).toBeGreaterThan(0.60);
    expect(rTunic.yBottom).toBeLessThan(0.75);

    // Strictly monotonic top ordering
    expect(rCrop.yBottom).toBeGreaterThan(rHip.yBottom + 0.16);
    expect(rHip.yBottom).toBeGreaterThan(rTunic.yBottom + 0.16);

    // End-to-end 3D geometry matches photo drop (compare torso hem yBottom; boundingBox.min.y includes hanging cuffs)
    const cropGeo = createRealisticTopGeometry({ isMale: true, garmentText: 'Shirt', ...crop });
    const tunicGeo = createRealisticTopGeometry({ isMale: true, garmentText: 'Shirt', ...tunic });
    expect(cropGeo.userData.yBottom).toBeGreaterThan(tunicGeo.userData.yBottom + 0.35);
    expect(cropGeo.boundingBox.min.y).toBeGreaterThan(tunicGeo.boundingBox.min.y + 0.25);
  });

  test('protruding hood dome above shoulders is excluded from bodyHeightRows even when titled "Jacket"', () => {
    const plain = makeUpperBodyCutout({ targetRatio: 1.40, hoodDomeFrac: 0, sleeveMode: 'long_sep' });
    const hooded = makeUpperBodyCutout({ targetRatio: 1.40, hoodDomeFrac: 0.22, sleeveMode: 'long_sep' });

    const pPlain = extractApparelSilhouetteProfile({ ...plain, rawSlot: 'outerwear', garmentText: 'Jacket' });
    const pHooded = extractApparelSilhouetteProfile({ ...hooded, rawSlot: 'outerwear', garmentText: 'Jacket' });

    expect(pHooded.jShoulder).toBeGreaterThan(0);
    expect(pHooded.heightToShoulderRatio).toBeCloseTo(pPlain.heightToShoulderRatio, 1);

    const lenPlain = resolveGarmentLength({ garment: { title: 'Jacket' }, slot: 'outerwear', isMale: true, ...plain });
    const lenHooded = resolveGarmentLength({ garment: { title: 'Jacket' }, slot: 'outerwear', isMale: true, ...hooded });
    expect(Math.abs(lenHooded.yBottom - lenPlain.yBottom)).toBeLessThan(0.06);
  });

  test('short vs hip vs knee vs maxi outerwear titled generically "Jacket" / "Blazer" / "Coat" follow cutout ratios', () => {
    const shortJkt = makeUpperBodyCutout({ targetRatio: 0.85, sleeveMode: 'short_merged' });
    const hipJkt = makeUpperBodyCutout({ targetRatio: 1.42, sleeveMode: 'long_sep' });
    const kneeCoat = makeUpperBodyCutout({ targetRatio: 2.38, sleeveMode: 'long_sep' });
    const maxiCoat = makeUpperBodyCutout({ targetRatio: 3.18, sleeveMode: 'long_sep' });

    const rShort = resolveGarmentLength({ garment: { title: 'Jacket' }, garmentText: 'Jacket', slot: 'outerwear', isMale: true, ...shortJkt });
    const rHip = resolveGarmentLength({ garment: { title: 'Jacket' }, garmentText: 'Jacket', slot: 'outerwear', isMale: true, ...hipJkt });
    const rKnee = resolveGarmentLength({ garment: { title: 'Jacket' }, garmentText: 'Jacket', slot: 'outerwear', isMale: true, ...kneeCoat });
    const rMaxi = resolveGarmentLength({ garment: { title: 'Jacket' }, garmentText: 'Jacket', slot: 'outerwear', isMale: true, ...maxiCoat });

    expect([rShort.source, rHip.source, rKnee.source, rMaxi.source]).toEqual(['photo', 'photo', 'photo', 'photo']);
    expect(rShort.yBottom).toBeGreaterThan(1.06);
    expect(rHip.yBottom).toBeGreaterThan(0.83);
    expect(rHip.yBottom).toBeLessThan(0.96);
    expect(rKnee.yBottom).toBeGreaterThan(0.42);
    expect(rKnee.yBottom).toBeLessThan(0.58);
    expect(rMaxi.yBottom).toBeGreaterThanOrEqual(0.16);
    expect(rMaxi.yBottom).toBeLessThan(0.28);

    // Generic blazer/coat/hoodie words must NOT bypass the image
    const blazerLongPhoto = resolveGarmentLength({
      garment: { title: 'Blazer', sub_category: 'Outerwear' },
      garmentText: 'Blazer',
      slot: 'outerwear',
      isMale: true,
      ...kneeCoat,
    });
    expect(blazerLongPhoto.source).toBe('photo');
    expect(blazerLongPhoto.yBottom).toBeCloseTo(rKnee.yBottom, 2);

    const coatShortPhoto = resolveGarmentLength({
      garment: { title: 'Coat', sub_category: 'Outerwear' },
      garmentText: 'Coat',
      slot: 'outerwear',
      isMale: true,
      ...hipJkt,
    });
    expect(coatShortPhoto.source).toBe('photo');
    expect(coatShortPhoto.yBottom).toBeGreaterThan(0.82);

    // Explicit garment_anatomy.hem_landmark gently clamps extreme perspective distortion
    const extremeLong = makeUpperBodyCutout({ targetRatio: 3.40, sleeveMode: 'long_sep' });
    const clampedByLandmark = resolveGarmentLength({
      garment: { title: 'Jacket', garment_anatomy: { hem_landmark: 'hip' } },
      slot: 'outerwear',
      isMale: true,
      ...extremeLong,
    });
    expect(clampedByLandmark.source).toBe('photo');
    expect(clampedByLandmark.yBottom).toBeGreaterThanOrEqual(0.72);
    expect(clampedByLandmark.yBottom).toBeLessThanOrEqual(0.89);
  });

  test('mini vs knee vs maxi dresses derive length from shoulder-anchored cutout', () => {
    const mini = makeUpperBodyCutout({ targetRatio: 1.82 });
    const knee = makeUpperBodyCutout({ targetRatio: 2.48 });
    const maxi = makeUpperBodyCutout({ targetRatio: 3.45 });

    const rMini = resolveGarmentLength({ garment: { title: 'Dress' }, slot: 'dress', isMale: false, ...mini });
    const rKnee = resolveGarmentLength({ garment: { title: 'Dress' }, slot: 'dress', isMale: false, ...knee });
    const rMaxi = resolveGarmentLength({ garment: { title: 'Dress' }, slot: 'dress', isMale: false, ...maxi });

    expect([rMini.source, rKnee.source, rMaxi.source]).toEqual(['photo', 'photo', 'photo']);
    expect(rMini.lengthType).toBe('mini_dress');
    expect(rMini.yBottom).toBeGreaterThan(0.66);
    expect(rKnee.yBottom).toBeGreaterThan(0.42);
    expect(rKnee.yBottom).toBeLessThan(0.58);
    expect(rMaxi.lengthType).toBe('maxi_dress');
    expect(rMaxi.yBottom).toBeLessThanOrEqual(0.18);

    const miniGeo = createRealisticDressGeometry({ isMale: false, garmentText: 'Dress', ...mini });
    const maxiGeo = createRealisticDressGeometry({ isMale: false, garmentText: 'Dress', ...maxi });
    expect(miniGeo.boundingBox.min.y).toBeGreaterThan(maxiGeo.boundingBox.min.y + 0.45);
  });

  test('measured sleeve wing reach overrides misleading generic "T-Shirt" / "Jacket" text assumptions', () => {
    const sleeveless = makeUpperBodyCutout({ targetRatio: 1.35, sleeveMode: 'none' });
    const shortSlv = makeUpperBodyCutout({ targetRatio: 1.35, sleeveMode: 'short_merged' });
    const threeQSlv = makeUpperBodyCutout({ targetRatio: 1.35, sleeveMode: 'three_q_sep' });
    const longSlv = makeUpperBodyCutout({ targetRatio: 1.35, sleeveMode: 'long_sep' });

    const pNone = extractApparelSilhouetteProfile({ ...sleeveless, rawSlot: 'top', garmentText: 'Shirt' });
    const pShort = extractApparelSilhouetteProfile({ ...shortSlv, rawSlot: 'outerwear', garmentText: 'Jacket' });
    const pThreeQ = extractApparelSilhouetteProfile({ ...threeQSlv, rawSlot: 'top', garmentText: 'Shirt' });
    const pLong = extractApparelSilhouetteProfile({ ...longSlv, rawSlot: 'top', garmentText: 'T-Shirt' });

    expect(pNone.sleeveFromMask).toBeNull();
    expect(pShort.sleeveFromMask?.type).toBe('short');
    expect(pThreeQ.sleeveFromMask?.type).toBe('three_quarter');
    expect(pLong.sleeveFromMask?.type).toBe('long');

    // Continuous sleeveSpanRatio increases monotonically from sleeveless -> short -> 3/4 -> long
    expect(pNone.sleeveSpanRatio).toBe(0);
    expect(pShort.sleeveSpanRatio).toBeGreaterThan(0.2);
    expect(pThreeQ.sleeveSpanRatio).toBeGreaterThan(pShort.sleeveSpanRatio);
    expect(pLong.sleeveSpanRatio).toBeGreaterThan(pThreeQ.sleeveSpanRatio);

    // Explicit sleeveless preserved when outer width ≈ trunk width
    const pTank = extractApparelSilhouetteProfile({ ...sleeveless, rawSlot: 'top', garmentText: 'Tank Top sleeveless' });
    expect(pTank.sleeveFromMask).toBeNull();
  });

  test('spread-leg full trousers, capris, bermudas, and mini shorts titled "Pants" follow waist-anchored bottomHeightToWaistRatio', () => {
    const fullSpread = makeBottomCutout({ targetRatio: 2.40, waistFrac: 0.34, spreadLegWidth: 0.94 });
    const capri78 = makeBottomCutout({ targetRatio: 2.10, waistFrac: 0.36, spreadLegWidth: 0.72 });
    const capriMid = makeBottomCutout({ targetRatio: 1.78, waistFrac: 0.36, spreadLegWidth: 0.68 });
    const bermuda = makeBottomCutout({ targetRatio: 1.45, waistFrac: 0.36, spreadLegWidth: 0.62 });
    const shortShorts = makeBottomCutout({ targetRatio: 0.98, waistFrac: 0.36, spreadLegWidth: 0.56 });
    const miniShorts = makeBottomCutout({ targetRatio: 0.78, waistFrac: 0.36, spreadLegWidth: 0.52 });

    // Confirm spread-leg full trousers have wide outer bounding box aspect (> 0.85) yet stay full-length!
    const profFull = extractApparelSilhouetteProfile({ ...fullSpread, rawSlot: 'bottom', isSkirt: false, garmentText: 'Pants' });
    expect(profFull.bottomHeightToWaistRatio).toBeGreaterThanOrEqual(2.25);

    for (const isMale of [true, false]) {
      const rFull = resolveBottomLength({ garmentText: 'Pants', isMale, ...fullSpread });
      const rCapri78 = resolveBottomLength({ garmentText: 'Pants', isMale, ...capri78 });
      const rCapriMid = resolveBottomLength({ garmentText: 'Pants', isMale, ...capriMid });
      const rBermuda = resolveBottomLength({ garmentText: 'Pants', isMale, ...bermuda });
      const rShort = resolveBottomLength({ garmentText: 'Pants', isMale, ...shortShorts });
      const rMini = resolveBottomLength({ garmentText: 'Pants', isMale, ...miniShorts });

      expect(rFull.source).toBe('photo');
      expect(rFull.lengthType).toBe('full');
      expect(rFull.yBottom).toBeGreaterThanOrEqual(0.10);
      expect(rFull.yBottom).toBeLessThanOrEqual(0.12);

      expect(rCapri78.lengthType).toBe('capri');
      expect(rCapriMid.lengthType).toBe('capri');
      expect(rCapri78.yBottom).toBeGreaterThanOrEqual(0.18);
      expect(rCapriMid.yBottom).toBeLessThanOrEqual(0.34);
      expect(rCapriMid.yBottom).toBeGreaterThan(rCapri78.yBottom);

      expect(rBermuda.lengthType).toBe('bermuda');
      expect(rBermuda.yBottom).toBeGreaterThanOrEqual(0.46);
      expect(rBermuda.yBottom).toBeLessThanOrEqual(0.56);

      expect(rShort.yBottom).toBeGreaterThanOrEqual(0.62);
      expect(rShort.yBottom).toBeLessThanOrEqual(0.76);
      expect(rMini.yBottom).toBeGreaterThan(rShort.yBottom);
      expect(rMini.yBottom).toBeLessThanOrEqual(0.76);
    }

    // Misleading text ("Shorts" on full-length cutout, "Pants" on mini cutout) loses to image
    const fullCalledShorts = resolveBottomLength({ garmentText: 'Shorts', isMale: true, ...fullSpread });
    const miniCalledPants = resolveBottomLength({ garmentText: 'Pants', isMale: true, ...miniShorts });
    expect(fullCalledShorts.lengthType).toBe('full');
    expect(miniCalledPants.lengthType).toBe('mini_shorts');

    // Text fallback still works when shellMask is absent
    expect(resolveBottomLength({ garmentText: 'Capri Pants', isMale: false }).lengthType).toBe('capri');
    expect(resolveBottomLength({ garmentText: 'Bermuda Shorts', isMale: true }).lengthType).toBe('bermuda');
    expect(resolveBottomLength({ garmentText: 'Full Trousers', isMale: true, aspect: 0.92 }).lengthType).toBe('full');

    // 3D geometry reflects spread-leg full trousers vs bermudas when passed resolved length
    const rFullM = resolveBottomLength({ garmentText: 'Pants', isMale: true, ...fullSpread });
    const rBermudaM = resolveBottomLength({ garmentText: 'Pants', isMale: true, ...bermuda });
    const geoFull = createRealisticBottomGeometry({
      isMale: true,
      isSkirt: false,
      isShorts: rFullM.lengthType === 'shorts' || rFullM.lengthType === 'mini_shorts' || rFullM.lengthType === 'bermuda',
      yHem: rFullM.yBottom,
      garmentText: 'Pants',
      ...fullSpread,
    });
    const geoBermuda = createRealisticBottomGeometry({
      isMale: true,
      isSkirt: false,
      isShorts: rBermudaM.lengthType === 'shorts' || rBermudaM.lengthType === 'mini_shorts' || rBermudaM.lengthType === 'bermuda',
      yHem: rBermudaM.yBottom,
      garmentText: 'Pants',
      ...bermuda,
    });
    expect(geoFull.boundingBox.min.y).toBeLessThan(0.15);
    expect(geoBermuda.boundingBox.min.y).toBeGreaterThan(0.44);
  });

  test('mini vs knee vs midi vs maxi skirts titled generically "Skirt" derive length from waist-anchored cutout', () => {
    const mini = makeBottomCutout({ targetRatio: 0.95, isSkirt: true, flareFactor: 1.15 });
    const knee = makeBottomCutout({ targetRatio: 1.48, isSkirt: true, flareFactor: 1.25 });
    const midi = makeBottomCutout({ targetRatio: 1.92, isSkirt: true, flareFactor: 1.35 });
    const maxi = makeBottomCutout({ targetRatio: 2.60, isSkirt: true, flareFactor: 1.45, tilted: true });

    const rMini = resolveBottomLength({ garmentText: 'Skirt', isSkirt: true, isMale: false, ...mini });
    const rKnee = resolveBottomLength({ garmentText: 'Skirt', isSkirt: true, isMale: false, ...knee });
    const rMidi = resolveBottomLength({ garmentText: 'Skirt', isSkirt: true, isMale: false, ...midi });
    const rMaxi = resolveBottomLength({ garmentText: 'Skirt', isSkirt: true, isMale: false, ...maxi });

    expect([rMini.source, rKnee.source, rMidi.source, rMaxi.source]).toEqual(['photo', 'photo', 'photo', 'photo']);
    expect(rMini.lengthType).toBe('mini_skirt');
    expect(rMini.yBottom).toBeGreaterThanOrEqual(0.62);
    expect(rMini.yBottom).toBeLessThanOrEqual(0.76);
    expect(rKnee.lengthType).toBe('knee_skirt');
    expect(rKnee.yBottom).toBeGreaterThanOrEqual(0.46);
    expect(rKnee.yBottom).toBeLessThanOrEqual(0.56);
    expect(rMidi.lengthType).toBe('midi_skirt');
    expect(rMidi.yBottom).toBeGreaterThanOrEqual(0.18);
    expect(rMidi.yBottom).toBeLessThanOrEqual(0.34);
    expect(rMaxi.lengthType).toBe('maxi_skirt');
    expect(rMaxi.yBottom).toBeCloseTo(0.12, 2);

    // Misleading "Mini Skirt" title on a maxi cutout still respects the image
    const maxiCalledMini = resolveBottomLength({ garmentText: 'Mini Skirt', isSkirt: true, isMale: false, ...maxi });
    expect(maxiCalledMini.lengthType).toBe('maxi_skirt');
    expect(maxiCalledMini.yBottom).toBeCloseTo(0.12, 2);

    // Monotonic continuity of resolveBottomPhotoLength
    let prevY = Infinity;
    for (let r = 0.70; r <= 2.50; r += 0.05) {
      const { yBottom } = resolveBottomPhotoLength(r, false, false);
      expect(yBottom).toBeLessThanOrEqual(prevY + 1e-9);
      prevY = yBottom;
    }
  });
});
