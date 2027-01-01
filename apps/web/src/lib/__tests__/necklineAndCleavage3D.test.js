import * as THREE from 'three';
import {
  extractApparelSilhouetteProfile,
  createRealisticBottomGeometry,
  createRealisticDressGeometry,
  createRealisticTopGeometry,
} from '../garmentBuilder3D';
import {
  buildAvatarMorphField,
  applyAvatarMorphsToGeometry,
} from '../avatarMorphField';
import { detectExplicitNecklineStyleFromText } from '../necklineClassifier';
import {
  detectExplicitNecklineStyle,
  detectSleeveStyle,
  resolveEffectiveSleeveFactor,
} from '../garmentClassifier';
import { DEFAULT_TORSO_FEMALE } from '../avatarAnatomyMath';

function sampleFemaleTorso(y) {
  if (y >= DEFAULT_TORSO_FEMALE[0].y) return { ...DEFAULT_TORSO_FEMALE[0] };
  const last = DEFAULT_TORSO_FEMALE[DEFAULT_TORSO_FEMALE.length - 1];
  if (y <= last.y) return { ...last };
  for (let i = 0; i < DEFAULT_TORSO_FEMALE.length - 1; i++) {
    const p1 = DEFAULT_TORSO_FEMALE[i];
    const p2 = DEFAULT_TORSO_FEMALE[i + 1];
    if (y <= p1.y && y >= p2.y) {
      const t = (p1.y - y) / Math.max(1e-5, p1.y - p2.y);
      return {
        y,
        rx: p1.rx * (1 - t) + p2.rx * t,
        cz: p1.cz * (1 - t) + p2.cz * t,
        rzFront: p1.rzFront * (1 - t) + p2.rzFront * t,
        rzBack: p1.rzBack * (1 - t) + p2.rzBack * t,
      };
    }
  }
  return { ...last };
}

/**
 * Tailored sheath dress cutout matching the user's Black & White Sheath Dress photo:
 * wide rounded boat/scoop neckline (~7.5% of full dress height, ~62% of shoulder span)
 * plus outward merged cap sleeves above a narrower fitted underarm bodice.
 */
function makeSheathBoatCapSleeveMask(nx = 64, ny = 96) {
  const runsByRow = [];
  for (let j = 0; j < ny; j++) {
    const rel = j / (ny - 1);
    let outerHalf = 0.25;
    if (rel < 0.04) {
      outerHalf = 0.28 + (rel / 0.04) * 0.08; // shoulder strap slope out
    } else if (rel < 0.14) {
      // Merged cap sleeve wing flaring outward cleanly to ~0.41
      outerHalf = 0.36 + 0.05 * Math.sin(((rel - 0.04) / 0.10) * Math.PI);
    } else if (rel < 0.22) {
      // Underarm pinch back into fitted sheath bodice (~0.25)
      outerHalf = 0.36 - ((rel - 0.14) / 0.08) * 0.11;
    } else if (rel < 0.38) {
      outerHalf = 0.25 - ((rel - 0.22) / 0.16) * 0.04; // tailored waist
    } else if (rel < 0.60) {
      outerHalf = 0.21 + ((rel - 0.38) / 0.22) * 0.06; // sheath hips
    } else {
      outerHalf = 0.27 - ((rel - 0.60) / 0.40) * 0.03; // knee hem
    }
    const cx = nx * 0.5;
    const x0 = Math.round(cx - outerHalf * nx);
    const x1 = Math.round(cx + outerHalf * nx);

    // Wide rounded boat/scoop neck cutout (~8.5% of dress height, ~62% of shoulder span)
    if (rel < 0.085) {
      const t = rel / 0.085;
      const gapHalf = 0.185 * Math.sqrt(Math.max(0.08, 1 - t * t));
      const gL = Math.round(cx - gapHalf * nx);
      const gR = Math.round(cx + gapHalf * nx);
      runsByRow.push([[x0, gL], [gR, x1]]);
    } else {
      runsByRow.push([[x0, x1]]);
    }
  }
  return { nx, ny, runsByRow };
}

/**
 * Deep plunging V-neck dress cutout with NO neckline keyword in title/caption.
 */
function makePlungeVNeckDressMask(nx = 64, ny = 96) {
  const runsByRow = [];
  for (let j = 0; j < ny; j++) {
    const rel = j / (ny - 1);
    const cx = nx * 0.5;
    const outerHalf = rel < 0.25 ? 0.28 - rel * 0.12 : 0.25 + (rel - 0.25) * 0.06;
    const x0 = Math.round(cx - outerHalf * nx);
    const x1 = Math.round(cx + outerHalf * nx);
    if (rel < 0.23) {
      // Deep linear V-plunge reaching ~23% down full dress height
      const gapHalf = 0.135 * (1 - rel / 0.23);
      if (gapHalf * nx >= 1.5) {
        runsByRow.push([[x0, Math.round(cx - gapHalf * nx)], [Math.round(cx + gapHalf * nx), x1]]);
        continue;
      }
    }
    runsByRow.push([[x0, x1]]);
  }
  return { nx, ny, runsByRow };
}

function makeSquareNeckTopMask(nx = 64, ny = 72) {
  const runsByRow = [];
  for (let j = 0; j < ny; j++) {
    const rel = j / (ny - 1);
    const cx = nx * 0.5;
    const x0 = Math.round(cx - 0.34 * nx);
    const x1 = Math.round(cx + 0.34 * nx);
    if (rel < 0.24) {
      const gL = Math.round(cx - 0.16 * nx);
      const gR = Math.round(cx + 0.16 * nx);
      runsByRow.push([[x0, gL], [gR, x1]]);
    } else {
      runsByRow.push([[x0, x1]]);
    }
  }
  return { nx, ny, runsByRow };
}

function measureFrontCenterTopY(geo) {
  const pos = geo.attributes.position;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (z > 0.02 && Math.abs(x) < 0.025 && y > maxY) {
      maxY = y;
      maxZ = z;
    }
  }
  return { y: maxY, z: maxZ };
}

function measureShoulderCrestY(geo) {
  const pos = geo.attributes.position;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(pos.getX(i));
    const y = pos.getY(i);
    if (x >= 0.08 && x <= 0.17 && y > maxY) maxY = y;
  }
  return maxY;
}

describe('3D neckline, cleavage & cap-sleeve photo fidelity', () => {
  test('explicit neckline classifiers return null instead of forcing crew_neck', () => {
    expect(detectExplicitNecklineStyleFromText('Tailored Black & White Sheath Dress')).toBeNull();
    expect(detectExplicitNecklineStyle({ garmentText: 'Structured knee-length sheath dress with contrast trim.' })).toBeNull();
    expect(detectExplicitNecklineStyleFromText('Deep V plunge satin dress')).toBe('v_neck');
    expect(detectExplicitNecklineStyleFromText('Ballet neckline jersey top')).toBe('boat_neck');
    expect(detectExplicitNecklineStyleFromText('Wide scoop midi dress')).toBe('scoop');
  });

  test('sheath dress with wide boat/scoop cutout & cap sleeves stays faithful in 3D (no choking wall)', () => {
    const shellMask = makeSheathBoatCapSleeveMask(64, 96);
    const garmentText = 'Tailored Black & White Sheath Dress Structured knee-length sheath dress with contrast white neckline trim.';
    const garment = {
      title: 'Tailored Black & White Sheath Dress',
      caption: 'Structured knee-length sheath dress with contrast white neckline trim.',
      sub_category: 'Sheath Dresses',
      item_type: 'Sheath dress',
    };
    const profile = extractApparelSilhouetteProfile({
      shellMask,
      aspect: 0.65,
      rawSlot: 'dress',
      isSkirt: false,
      garment,
      garmentText,
    });

    expect(['boat_neck', 'scoop']).toContain(profile.necklineFromMask);
    expect(profile.neckCutout).toBeTruthy();
    expect(profile.neckCutout.hasOpenCutout).toBe(true);
    expect(profile.sleeveFromMask).toBeTruthy();
    expect(profile.sleeveFromMask.type).toBe('cap');

    const sleeveStyle = detectSleeveStyle({ garmentText, rawSlot: 'dress', aspect: 0.65, garment });
    expect(sleeveStyle.source).toBe('aspect_fallback');
    expect(resolveEffectiveSleeveFactor({ sleeveStyle, sleeveFromMask: profile.sleeveFromMask })).toBeCloseTo(0.20, 2);

    const geo = createRealisticDressGeometry({
      isMale: false,
      hasSleeves: true,
      sleeveFactor: 0.20,
      garmentText,
      garment,
      shellMask,
      aspect: 0.65,
      silhouetteProfile: profile,
      necklineStyle: detectExplicitNecklineStyle({ garmentText, garment }),
    });

    expect(geo.userData.hasSleeves).toBe(true);
    expect(['boat_neck', 'scoop']).toContain(geo.userData.neckline);

    const frontCenter = measureFrontCenterTopY(geo);
    const shoulderY = measureShoulderCrestY(geo);
    expect(shoulderY).toBeGreaterThanOrEqual(1.41);
    expect(frontCenter.y).toBeLessThanOrEqual(1.365);

    const sternumTorso = sampleFemaleTorso(frontCenter.y);
    expect(frontCenter.z).toBeGreaterThanOrEqual(sternumTorso.cz + sternumTorso.rzFront);
  });

  test('deep plunge V-neck dress (no neckline word in title) carves deep cleavage below modest scoop & crew', () => {
    const plungeMask = makePlungeVNeckDressMask(64, 96);
    const plungeProfile = extractApparelSilhouetteProfile({
      shellMask: plungeMask,
      aspect: 0.66,
      rawSlot: 'dress',
      isSkirt: false,
      garment: { title: 'Black Satin Evening Dress' },
      garmentText: 'Black Satin Evening Dress',
    });
    expect(plungeProfile.neckCutout?.isPlunge).toBe(true);
    expect(plungeProfile.necklineFromMask).toBe('v_neck');

    const plungeGeo = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Black Satin Evening Dress',
      shellMask: plungeMask,
      aspect: 0.66,
      silhouetteProfile: plungeProfile,
      necklineStyle: null,
    });
    const scoopGeo = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Black scoop dress',
      necklineStyle: 'scoop',
    });
    const crewGeo = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Black crew neck dress',
      necklineStyle: 'crew_neck',
    });

    const plungeCenter = measureFrontCenterTopY(plungeGeo);
    const scoopCenter = measureFrontCenterTopY(scoopGeo);
    const crewCenter = measureFrontCenterTopY(crewGeo);

    expect(plungeCenter.y).toBeLessThanOrEqual(1.27);
    expect(plungeCenter.y).toBeLessThan(scoopCenter.y - 0.03);
    expect(scoopCenter.y).toBeLessThan(crewCenter.y - 0.03);
  });

  test('square-neck top, sleeved sweetheart blouse, and strapless tube top stay distinct', () => {
    const sqMask = makeSquareNeckTopMask(64, 72);
    const sqProfile = extractApparelSilhouetteProfile({
      shellMask: sqMask,
      aspect: 0.88,
      rawSlot: 'top',
      isSkirt: false,
      garment: { title: 'White Ribbed Top' },
      garmentText: 'White Ribbed Top',
    });
    expect(sqProfile.necklineFromMask).toBe('square');

    const sqTopGeo = createRealisticTopGeometry({
      isMale: false,
      garmentText: 'White Ribbed Top',
      shellMask: sqMask,
      aspect: 0.88,
      silhouetteProfile: sqProfile,
      necklineStyle: null,
    });
    expect(measureFrontCenterTopY(sqTopGeo).y).toBeLessThan(1.36);

    const sweetheartBlouse = createRealisticTopGeometry({
      isMale: false,
      hasSleeves: true,
      sleeveFactor: 0.50,
      garmentText: 'Blush sweetheart short sleeve blouse',
      necklineStyle: 'sweetheart',
    });
    expect(sweetheartBlouse.userData.hasSleeves).toBe(true);
    expect(sweetheartBlouse.userData.isStrapless).toBeFalsy();

    const tubeTop = createRealisticTopGeometry({
      isMale: false,
      hasSleeves: false,
      sleeveFactor: 0,
      garmentText: 'Black strapless bandeau tube top',
      necklineStyle: 'strapless',
    });
    expect(tubeTop.userData.hasSleeves).toBe(false);
    expect(measureFrontCenterTopY(tubeTop).y).toBeLessThan(1.32);
  });

  test('tailored black boat-neck cap-sleeve sheath dress has flush sloped straps, smooth rim, tailored underarms & clean cap sleeves', () => {
    const shellMask = makeSheathBoatCapSleeveMask(64, 96);
    const garmentText = 'Tailored Black Sheath Dress Structured knee-length black sheath dress with a wide boat neckline and cap sleeves.';
    const garment = {
      title: 'Tailored Black Sheath Dress',
      caption: 'Structured knee-length black sheath dress with a wide boat neckline and cap sleeves.',
      sub_category: 'Sheath Dresses',
      item_type: 'Sheath Dress',
      colors: [{ name: 'Black', pct: 100 }],
    };
    const profile = extractApparelSilhouetteProfile({
      shellMask,
      aspect: 0.65,
      rawSlot: 'dress',
      isSkirt: false,
      garment,
      garmentText,
    });
    const geo = createRealisticDressGeometry({
      isMale: false,
      hasSleeves: true,
      sleeveFactor: 0.20,
      garmentText,
      garment,
      shellMask,
      aspect: 0.65,
      silhouetteProfile: profile,
      necklineStyle: detectExplicitNecklineStyle({ garmentText, garment }),
    });

    const pos = geo.attributes.position;
    const torsoVertCount = geo.userData.armscyeMeta?.torsoVertCount || pos.count;
    const nx = 40;

    // 1. Flush downward-sloping shoulder straps (no floating horn-ears)
    let innerStrapMaxY = -Infinity;
    let outerShoulderMaxY = -Infinity;
    for (let j = 0; j <= nx; j++) {
      const absX = Math.abs(pos.getX(j));
      const y = pos.getY(j);
      if (absX >= 0.08 && absX <= 0.11 && y > innerStrapMaxY) innerStrapMaxY = y;
      if (absX >= 0.145 && absX <= 0.175 && y > outerShoulderMaxY) outerShoulderMaxY = y;
    }
    expect(innerStrapMaxY).toBeGreaterThanOrEqual(1.402);
    expect(innerStrapMaxY).toBeLessThanOrEqual(1.428);
    expect(outerShoulderMaxY).toBeLessThanOrEqual(1.392);
    expect(innerStrapMaxY - outerShoulderMaxY).toBeGreaterThanOrEqual(0.018);

    // 2. C1-smooth top neckline rim (no front/back step-notches across shoulder crest)
    let maxTopRingStepY = 0;
    let maxShoulderCrestStepY = 0;
    for (let j = 0; j < nx; j++) {
      const dy = Math.abs(pos.getY(j + 1) - pos.getY(j));
      if (dy > maxTopRingStepY) maxTopRingStepY = dy;
      const thetaMid = -Math.PI + ((j + 0.5) / nx) * 2 * Math.PI;
      if (Math.abs(Math.cos(thetaMid)) <= 0.50 && dy > maxShoulderCrestStepY) {
        maxShoulderCrestStepY = dy;
      }
    }
    expect(maxTopRingStepY).toBeLessThanOrEqual(0.032);
    expect(maxShoulderCrestStepY).toBeLessThanOrEqual(0.015);

    // 3. No bulging underarm pouches in lower-bust/underarm band y in [1.14, 1.24]
    let maxUnderarmAbsX = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y >= 1.14 && y <= 1.24) {
        const absX = Math.abs(pos.getX(i));
        if (absX > maxUnderarmAbsX) maxUnderarmAbsX = absX;
      }
    }
    expect(maxUnderarmAbsX).toBeLessThanOrEqual(0.195);

    // 4. Smooth non-jagged cap sleeve rings (no torn spikes)
    expect(geo.userData.sleeveCutStyle).toBe('cap');
    const sleeveEnd = geo.userData.armscyeMeta?.sleeveEndVertCount || pos.count;
    const sleeveVerts = sleeveEnd - torsoVertCount;
    expect(sleeveVerts).toBeGreaterThan(0);
    const nxSleeve = 20;
    const stride = nxSleeve + 1;
    let maxSleeveStepY = 0;
    let maxSleeveSpikeY = 0;
    for (let base = torsoVertCount; base + stride <= sleeveEnd; base += stride) {
      for (let j = 0; j < nxSleeve; j++) {
        const dy = Math.abs(pos.getY(base + j + 1) - pos.getY(base + j));
        if (dy > maxSleeveStepY) maxSleeveStepY = dy;
      }
      for (let j = 1; j < nxSleeve; j++) {
        const d2y = Math.abs(pos.getY(base + j + 1) - 2 * pos.getY(base + j) + pos.getY(base + j - 1));
        if (d2y > maxSleeveSpikeY) maxSleeveSpikeY = d2y;
      }
    }
    expect(maxSleeveStepY).toBeLessThanOrEqual(0.032);
    expect(maxSleeveSpikeY).toBeLessThanOrEqual(0.024);
  });

  test('tucked crew-neck T-shirt has zero waist skin poke-through while staying cleanly inside pants waistband', () => {
    // Verified GLB skin waist extrema for avatar_male_1.glb (y=1.08) and avatar_female_1.glb (y=1.05)
    const cases = [
      { isMale: true, yWaist: 1.08, skinFrontZ: 0.1495, skinBackZ: -0.0599, maxHemY: 1.052 },
      { isMale: false, yWaist: 1.05, skinFrontZ: 0.1471, skinBackZ: -0.0323, maxHemY: 1.028 },
    ];
    for (const c of cases) {
      const tee = createRealisticTopGeometry({
        isMale: c.isMale,
        isOuterwear: false,
        hasBottom: true,
        isTucked: true,
        hasSleeves: true,
        sleeveFactor: 0.42,
        layerOffset: 0.006,
        garmentText: 'BOSS Black Graphic Print T-Shirt',
      });
      const pants = createRealisticBottomGeometry({
        isMale: c.isMale,
        isSkirt: false,
        layerOffset: 0.007,
        garmentText: 'Navy Cargo Pants',
      });
      const tp = tee.attributes.position;
      const pp = pants.attributes.position;
      const torsoCount = tee.userData.armscyeMeta?.torsoVertCount || tp.count;

      let teeF = -Infinity;
      let teeB = Infinity;
      let minTeeY = Infinity;
      for (let i = 0; i < torsoCount; i++) {
        const tx = tp.getX(i);
        const ty = tp.getY(i);
        const tz = tp.getZ(i);
        if (ty < minTeeY) minTeeY = ty;
        if (Math.abs(ty - c.yWaist) <= 0.008 && Math.abs(tx) < 0.14) {
          if (tz > teeF) teeF = tz;
          if (tz < teeB) teeB = tz;
        }
      }
      let pantF = -Infinity;
      let pantB = Infinity;
      for (let i = 0; i < pp.count; i++) {
        const px = pp.getX(i);
        const py = pp.getY(i);
        const pz = pp.getZ(i);
        if (Math.abs(py - c.yWaist) <= 0.008 && Math.abs(px) < 0.14) {
          if (pz > pantF) pantF = pz;
          if (pz < pantB) pantB = pz;
        }
      }
      // Strictly outside belly & back skin (eliminates waist holes)
      expect(teeF).toBeGreaterThan(c.skinFrontZ + 0.005);
      expect(teeB).toBeLessThan(c.skinBackZ - 0.005);
      // Strictly inside pants waistband (clean tucked layering)
      expect(teeF).toBeLessThan(pantF - 0.002);
      expect(teeB).toBeGreaterThan(pantB + 0.002);
      // Tucked hem reaches well below waistband top
      expect(minTeeY).toBeLessThanOrEqual(c.maxHemY);
    }
  });

  test('standard crew-neck T-shirt rejects shallow flat-lay scoop indentation and keeps smooth collar rim', () => {
    const shallowScoopMask = {
      necklineType: 'scoop',
      necklineDepthOverShoulder: 0.20,
      necklineWidthOverShoulder: 0.42,
      necklineEdgeY: 0.14,
      leftTopY: 0.08,
      rightTopY: 0.08,
    };
    const crewTee = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: false,
      hasBottom: true,
      isTucked: true,
      hasSleeves: true,
      sleeveFactor: 0.42,
      layerOffset: 0.006,
      garmentText: 'BOSS Black Graphic Print T-Shirt',
      shellMask: shallowScoopMask,
    });
    const cp = crewTee.attributes.position;
    let crewFrontMinY = Infinity;
    let crewMaxStepX = 0;
    for (let j = 16; j <= 28; j++) {
      crewFrontMinY = Math.min(crewFrontMinY, cp.getY(j));
      if (j > 16) crewMaxStepX = Math.max(crewMaxStepX, Math.abs(cp.getX(j) - cp.getX(j - 1)));
    }
    // Round crew-neck forms a snug, continuous O-ring (~1.502 front, <= 3.5mm curvature jump,
    // zero lateral trapezius flare or collarbone step-corners)
    expect(crewFrontMinY).toBeGreaterThanOrEqual(1.495);
    expect(crewMaxStepX).toBeLessThanOrEqual(0.016);
    expect(Math.abs(cp.getX(11))).toBeLessThanOrEqual(0.088);
    let maxCollarD2x = 0;
    for (let j = 12; j <= 32; j++) {
      const d2x = Math.abs(cp.getX(j + 1) - 2 * cp.getX(j) + cp.getX(j - 1));
      if (d2x > maxCollarD2x) maxCollarD2x = d2x;
    }
    expect(maxCollarD2x).toBeLessThanOrEqual(0.0035);

    // Men's athletic/sport sleeved tops without "t-shirt" in title also reject shallow mask scoop
    const athleticTee = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: false,
      hasBottom: true,
      isTucked: true,
      hasSleeves: true,
      sleeveFactor: 0.42,
      layerOffset: 0.006,
      garmentText: 'Black Athletic Performance Shirt',
      shellMask: shallowScoopMask,
    });
    expect(athleticTee.attributes.position.getY(22)).toBeGreaterThanOrEqual(1.495);

    // Explicit scoop & V-neck tops still carve their opening cleanly without a 26mm horizontal notch step
    for (const [label, neck] of [['Scoop Neck Top', 'scoop'], ['Black V-Neck T-Shirt', 'v_neck']]) {
      const g = createRealisticTopGeometry({
        isMale: true,
        isOuterwear: false,
        hasBottom: true,
        isTucked: true,
        hasSleeves: true,
        sleeveFactor: 0.42,
        layerOffset: 0.006,
        garmentText: label,
        necklineType: neck,
        shellMask: shallowScoopMask,
      });
      const p = g.attributes.position;
      let maxStepX = 0;
      for (let j = 16; j < 28; j++) {
        maxStepX = Math.max(maxStepX, Math.abs(p.getX(j + 1) - p.getX(j)));
      }
      expect(p.getY(22)).toBeLessThan(1.44);
      expect(maxStepX).toBeLessThanOrEqual(0.018);
    }
  });

  test('male short-sleeve T-shirt has flush shoulder seam, straight non-puffy sleeve silhouette, and positive arm clearance', () => {
    const tee = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: false,
      hasBottom: true,
      isTucked: true,
      hasSleeves: true,
      sleeveFactor: 0.42,
      layerOffset: 0.006,
      garmentText: 'BOSS Black Graphic Print T-Shirt',
    });
    const pos = tee.attributes.position;
    const { torsoVertCount, sleeveEndVertCount } = tee.userData.armscyeMeta;

    const maxYInBand = (start, end, xb, halfW = 0.008) => {
      let best = -Infinity;
      for (let i = start; i < end; i++) {
        if (Math.abs(pos.getX(i) - xb) <= halfW && pos.getY(i) > best) best = pos.getY(i);
      }
      return best;
    };

    // 1. Flush shoulder-to-sleeve transition at x=0.21 (zero shoulder-seam indentation)
    const torsoAtSeam = maxYInBand(0, torsoVertCount, 0.21);
    const sleeveAtSeam = maxYInBand(torsoVertCount, sleeveEndVertCount, 0.21);
    expect(Math.abs(torsoAtSeam - sleeveAtSeam)).toBeLessThanOrEqual(0.008);

    // 2. Monotonically descending, straight diagonal upper silhouette from x=0.21 to x=0.32 (no puffy dome)
    const xs = [0.21, 0.22, 0.23, 0.24, 0.25, 0.26, 0.27, 0.28, 0.29, 0.30, 0.31, 0.32];
    const ys = xs.map((xb) => maxYInBand(torsoVertCount, sleeveEndVertCount, xb));
    const yStart = ys[0];
    const yEnd = ys[ys.length - 1];
    for (let k = 1; k < ys.length; k++) {
      expect(ys[k]).toBeLessThan(ys[k - 1]);
      // Deviation from straight shoulder-to-cuff line must stay <= 12mm (no rounded puff bulge)
      const frac = (xs[k] - xs[0]) / (xs[xs.length - 1] - xs[0]);
      const straightY = yStart + frac * (yEnd - yStart);
      expect(Math.abs(ys[k] - straightY)).toBeLessThanOrEqual(0.012);
    }

    // 3. Verified positive clearance over avatar_male_1.glb upper arm skin along x=0.22..0.31
    const maleSkinMaxY = [
      [0.22, 1.4563],
      [0.24, 1.4310],
      [0.26, 1.4054],
      [0.28, 1.3781],
      [0.30, 1.3342],
    ];
    for (const [xb, skinY] of maleSkinMaxY) {
      const slvY = maxYInBand(torsoVertCount, sleeveEndVertCount, xb);
      expect(slvY).toBeGreaterThan(skinY + 0.005);
    }

    // 4. Pass B morphed-skin envelope must NOT inflate the torso armscye wall outward past the sleeve seam
    const bodyPts = [];
    for (let y = 0.20; y <= 1.50; y += 0.02) {
      const rTorso = y >= 1.32 ? 0.195 : 0.165;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        bodyPts.push(Math.sin(a) * rTorso, y, Math.cos(a) * 0.10);
      }
      // Synthetic outer male deltoid skin at x = ±0.222 (covered by sleeve, must NOT push torso wall)
      if (y >= 1.36 && y <= 1.47) {
        bodyPts.push(0.222, y, 0.0, -0.222, y, 0.0);
      }
    }
    const baseArr = new Float32Array(bodyPts);
    const deltaArr = new Float32Array(bodyPts.length);
    for (let i = 0; i < bodyPts.length; i += 3) {
      deltaArr[i] = bodyPts[i] * 0.02;
    }
    const avatarGeo = new THREE.BufferGeometry();
    avatarGeo.setAttribute('position', new THREE.BufferAttribute(baseArr, 3));
    avatarGeo.morphAttributes.position = [new THREE.BufferAttribute(deltaArr, 3)];
    avatarGeo.morphTargetsRelative = true;
    const avatarMesh = new THREE.Mesh(avatarGeo, new THREE.MeshBasicMaterial({ name: 'skin' }));
    avatarMesh.morphTargetDictionary = { heavy: 0 };
    const scene = new THREE.Group();
    scene.add(avatarMesh);
    const field = buildAvatarMorphField(scene, { isMale: true });
    const morphedTee = applyAvatarMorphsToGeometry(tee, field, { heavy: 0.05 }, {
      includeArms: true,
      minClearance: 0.006,
    });
    const mPos = morphedTee.attributes.position;
    const nx = 44;
    for (let r = 3; r <= 6; r++) {
      const vi = r * (nx + 1) + 33;
      expect(mPos.getX(vi) - pos.getX(vi)).toBeLessThanOrEqual(0.005);
    }
  });

  test('racerback V-neck bralette ends under bust, carves clean open front V without inner-back UV leak, and sculpts smooth racerback/halter back', () => {
    const misclassifiedBralette = {
      title: 'White Ribbed V-Neck Crop Top',
      caption: 'A white ribbed crop top featuring a V-neckline and wide racerback straps.',
      category: 'Base Layer',
      sub_category: 'T-Shirts',
      item_type: 'Short-sleeve T-shirt',
    };
    const text = `${misclassifiedBralette.title} ${misclassifiedBralette.caption} ${misclassifiedBralette.sub_category} ${misclassifiedBralette.item_type}`;
    // Even if an existing DB item still carries "Short-sleeve T-shirt", racerback/bralette overrides to sleeveless
    const sleeveInfo = detectSleeveStyle({ garmentText: text, rawSlot: 'top', garment: misclassifiedBralette });
    expect(sleeveInfo.type).toBe('sleeveless');
    expect(sleeveInfo.factor).toBe(0);

    const geo = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: false,
      hasBottom: false,
      hasSleeves: false,
      sleeveFactor: 0,
      layerOffset: 0.006,
      garmentText: text,
      garment: misclassifiedBralette,
    });
    expect(geo.userData.isBralette).toBe(true);
    expect(geo.userData.isRacerback).toBe(true);
    expect(geo.userData.hasSleeves).toBe(false);
    // Ends just below the female bust (~1.158 m)
    expect(geo.userData.yBottom).toBeGreaterThanOrEqual(1.15);
    expect(geo.userData.yBottom).toBeLessThanOrEqual(1.17);

    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;

    // 1. Open front V-neck: center upper chest (|x| < 0.03, y in [1.28..1.42], z > 0.02) has ZERO blocking mesh
    let frontBlocked = 0;
    let innerBackLeakUvs = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (Math.abs(x) < 0.03 && y > 1.28 && y < 1.42 && z > 0.02) frontBlocked++;
      if (z > 0.04 && y > 1.28 && y < 1.41) {
        const tApprox = (y - 1.22) / (1.442 - 1.22);
        const minOff = 0.01 + 0.25 * Math.pow(tApprox, 0.90);
        if (Math.abs(uv.getX(i) - 0.50) < minOff) innerBackLeakUvs++;
      }
    }
    expect(frontBlocked).toBe(0);
    expect(innerBackLeakUvs).toBe(0);

    // 2. Back racerback / halter silhouette: scoops cleanly inward across mid-scapula (y=1.30..1.34)
    //    while wrapping full torso at underbust band (y=1.18..1.22) and staying smooth across nape
    let midBackMaxX = 0;
    let bandBackMaxX = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = Math.abs(pos.getX(i));
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (z < 0.01) {
        if (y >= 1.30 && y <= 1.33 && x > midBackMaxX) midBackMaxX = x;
        if (y >= 1.18 && y <= 1.22 && x > bandBackMaxX) bandBackMaxX = x;
      }
    }
    expect(midBackMaxX).toBeLessThanOrEqual(0.085);
    expect(bandBackMaxX).toBeGreaterThanOrEqual(0.13);
    expect(bandBackMaxX - midBackMaxX).toBeGreaterThanOrEqual(0.05);
  });
});
