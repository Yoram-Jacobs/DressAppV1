import {
  extractApparelSilhouetteProfile,
  createRealisticDressGeometry,
  createRealisticTopGeometry,
} from '../garmentBuilder3D';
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
});
