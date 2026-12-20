import * as THREE from 'three';
import {
  createRealisticDressGeometry,
  createRealisticBottomGeometry,
  createRealisticTopGeometry,
  createRealisticJumpsuitGeometry,
  createRealisticCapeGeometry,
  createRealisticSwimwearGeometry,
  createRealisticSocksGeometry,
} from '../garmentBuilder3D';
import { classifyInteriorAlphaHoles } from '../garmentTextureLoader';

function assertValidBufferGeometry(geo, { minVerts = 20, minGroups = 2 } = {}) {
  expect(geo).toBeInstanceOf(THREE.BufferGeometry);
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const idx = geo.index;

  expect(pos).toBeDefined();
  expect(norm).toBeDefined();
  expect(uv).toBeDefined();
  expect(idx).toBeDefined();
  expect(pos.count).toBeGreaterThanOrEqual(minVerts);
  expect(norm.count).toBe(pos.count);
  expect(uv.count).toBe(pos.count);
  expect(idx.count).toBeGreaterThan(0);
  expect(idx.count % 3).toBe(0);
  expect(geo.groups.length).toBeGreaterThanOrEqual(minGroups);

  for (let i = 0; i < pos.array.length; i++) {
    expect(Number.isFinite(pos.array[i])).toBe(true);
  }
  for (let i = 0; i < norm.array.length; i++) {
    expect(Number.isFinite(norm.array[i])).toBe(true);
  }
  for (let i = 0; i < uv.array.length; i++) {
    expect(Number.isFinite(uv.array[i])).toBe(true);
  }
  for (let i = 0; i < idx.array.length; i++) {
    expect(idx.array[i]).toBeGreaterThanOrEqual(0);
    expect(idx.array[i]).toBeLessThan(pos.count);
  }

  geo.computeBoundingBox();
  const size = new THREE.Vector3();
  geo.boundingBox.getSize(size);
  expect(size.x).toBeGreaterThan(0.05);
  expect(size.y).toBeGreaterThan(0.05);
  expect(size.z).toBeGreaterThan(0.05);
  expect(geo.boundingSphere).toBeDefined();
  expect(geo.boundingSphere.radius).toBeGreaterThan(0.05);
}

function measureWidthAtYBand(geo, yCenter, halfBand = 0.03) {
  const pos = geo.attributes.position;
  let minX = Infinity;
  let maxX = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (Math.abs(y - yCenter) <= halfBand) {
      const x = pos.getX(i);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
  }
  return maxX - minX;
}

function measureMaxRadiusAtYBand(geo, yCenter, halfBand = 0.025) {
  const pos = geo.attributes.position;
  let maxR = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (Math.abs(y - yCenter) <= halfBand) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      if (r > maxR) maxR = r;
    }
  }
  return maxR;
}

function measureRadialSpreadAtYBand(geo, yCenter, halfBand = 0.025) {
  const pos = geo.attributes.position;
  let minR = Infinity;
  let maxR = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (Math.abs(y - yCenter) <= halfBand) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
    }
  }
  return maxR - minR;
}

function measureSleeveSpan(geo) {
  const pos = geo.attributes.position;
  const start = geo.userData?.armscyeMeta?.torsoVertCount ?? 0;
  const end = geo.userData?.armscyeMeta?.sleeveEndVertCount ?? pos.count;
  let minAbsX = Infinity;
  let maxAbsX = 0;
  let maxR = 0;
  for (let i = start; i < end; i++) {
    const ax = Math.abs(pos.getX(i));
    if (ax < minAbsX) minAbsX = ax;
    if (ax > maxAbsX) maxAbsX = ax;
    if (ax > 0.19) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      if (r > maxR) maxR = r;
    }
  }
  return { minAbsX, maxAbsX, maxR };
}

function makeTestImageData(width, height, fill = [20, 28, 48, 255]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    const o = p * 4;
    data[o] = fill[0];
    data[o + 1] = fill[1];
    data[o + 2] = fill[2];
    data[o + 3] = fill[3];
  }
  return { data, width, height };
}

function fillRect(img, x0, y0, x1, y1, rgba) {
  for (let y = Math.max(0, y0); y <= Math.min(img.height - 1, y1); y++) {
    for (let x = Math.max(0, x0); x <= Math.min(img.width - 1, x1); x++) {
      const o = (y * img.width + x) * 4;
      img.data[o] = rgba[0];
      img.data[o + 1] = rgba[1];
      img.data[o + 2] = rgba[2];
      img.data[o + 3] = rgba[3];
    }
  }
}

describe('New Watertight 3D Apparel Builders', () => {
  test('createRealisticJumpsuitGeometry builds valid jumpsuit, romper, and overalls', () => {
    const jumpsuitF = createRealisticJumpsuitGeometry({ isMale: false, subtype: 'jumpsuit', hasSleeves: true, sleeveFactor: 0.5 });
    const jumpsuitM = createRealisticJumpsuitGeometry({ isMale: true, subtype: 'jumpsuit', cuffedHem: true, pleated: true, closureStyle: 'zip_up' });
    const romper = createRealisticJumpsuitGeometry({ isMale: false, subtype: 'romper' });
    const overalls = createRealisticJumpsuitGeometry({ isMale: false, subtype: 'overalls' });

    for (const geo of [jumpsuitF, jumpsuitM, romper, overalls]) {
      assertValidBufferGeometry(geo, { minVerts: 200 });
    }
    expect(jumpsuitF.userData.subtype).toBe('jumpsuit');
    expect(jumpsuitF.userData.hasSleeves).toBe(true);
    expect(jumpsuitF.boundingBox.min.y).toBeLessThan(0.15);
    expect(romper.userData.subtype).toBe('romper');
    expect(romper.boundingBox.min.y).toBeGreaterThan(0.45);
    expect(overalls.userData.subtype).toBe('overalls');
    const sleevelessJumpsuit = createRealisticJumpsuitGeometry({ isMale: false, subtype: 'jumpsuit', hasSleeves: false });
    expect(overalls.attributes.position.count).toBeGreaterThan(sleevelessJumpsuit.attributes.position.count);
    // Cuffed jumpsuit hem extends wider at ankle than uncuffed
    const uncuffed = createRealisticJumpsuitGeometry({ isMale: true, subtype: 'jumpsuit', cuffedHem: false });
    expect(measureWidthAtYBand(jumpsuitM, 0.12, 0.02)).toBeGreaterThan(
      measureWidthAtYBand(uncuffed, 0.12, 0.02) + 0.012
    );
  });

  test('createRealisticCapeGeometry builds valid cape, poncho, and shawl', () => {
    const cape = createRealisticCapeGeometry({ isMale: false, subtype: 'cape' });
    const capeSlits = createRealisticCapeGeometry({ isMale: false, subtype: 'cape', sideSlits: 'knee' });
    const poncho = createRealisticCapeGeometry({ isMale: true, subtype: 'poncho' });
    const shawl = createRealisticCapeGeometry({ isMale: false, subtype: 'shawl' });

    for (const geo of [cape, capeSlits, poncho, shawl]) {
      assertValidBufferGeometry(geo, { minVerts: 200 });
    }
    expect(cape.userData.hasFrontOpening).toBe(true);
    expect(poncho.userData.hasFrontOpening).toBe(false);
    expect(shawl.boundingBox.min.y).toBeGreaterThan(cape.boundingBox.min.y + 0.30);
    expect(capeSlits.index.count).toBeLessThan(cape.index.count);
  });

  test('createRealisticSwimwearGeometry builds valid swimsuit, two-piece bikini, bodysuit, and male trunks', () => {
    const swimsuit = createRealisticSwimwearGeometry({ isMale: false, subtype: 'swimsuit' });
    const bikini = createRealisticSwimwearGeometry({ isMale: false, subtype: 'bikini' });
    const bodysuit = createRealisticSwimwearGeometry({ isMale: false, subtype: 'bodysuit', hasSleeves: true, sleeveFactor: 1.0, sleeveCutStyle: 'puff' });
    const maleTrunks = createRealisticSwimwearGeometry({ isMale: true, subtype: 'swimsuit' });

    for (const geo of [swimsuit, bikini, bodysuit, maleTrunks]) {
      assertValidBufferGeometry(geo, { minVerts: 150 });
    }
    expect(bikini.userData.isTwoPiece).toBe(true);
    // Verify bikini leaves open midriff (no vertices in y ∈ [1.02, 1.12])
    const pos = bikini.attributes.position;
    let midriffVerts = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > 1.02 && y < 1.12) midriffVerts++;
    }
    expect(midriffVerts).toBe(0);
    expect(bodysuit.userData.hasSleeves).toBe(true);
    expect(maleTrunks.boundingBox.max.y).toBeLessThan(1.10);
  });

  test('createRealisticSocksGeometry builds valid ankle, crew, knee_high, thigh_high socks and tights', () => {
    const ankle = createRealisticSocksGeometry({ isMale: false, subtype: 'socks', sockHeight: 'ankle' });
    const crew = createRealisticSocksGeometry({ isMale: false, subtype: 'socks', sockHeight: 'crew' });
    const knee = createRealisticSocksGeometry({ isMale: true, subtype: 'socks', sockHeight: 'knee_high' });
    const thigh = createRealisticSocksGeometry({ isMale: false, subtype: 'socks', sockHeight: 'thigh_high' });
    const tights = createRealisticSocksGeometry({ isMale: false, subtype: 'tights' });

    for (const geo of [ankle, crew, knee, thigh, tights]) {
      assertValidBufferGeometry(geo, { minVerts: 300 });
    }
    expect(ankle.boundingBox.max.y).toBeLessThan(crew.boundingBox.max.y);
    expect(crew.boundingBox.max.y).toBeLessThan(knee.boundingBox.max.y);
    expect(knee.boundingBox.max.y).toBeLessThan(thigh.boundingBox.max.y);
    expect(thigh.boundingBox.max.y).toBeLessThan(tights.boundingBox.max.y);
    expect(tights.boundingBox.max.y).toBeGreaterThanOrEqual(1.0);
    // Both left (-X) and right (+X) feet/legs present
    expect(crew.boundingBox.min.x).toBeLessThan(-0.15);
    expect(crew.boundingBox.max.x).toBeGreaterThan(0.15);
  });
});

describe('Existing Builder Option Effects (riseOffset, cuffedHem, pleated, sleeveCutStyle, side_slits, silhouette_shape, has_front_opening)', () => {
  test('bottom riseOffset shifts waistline Y cleanly', () => {
    const low = createRealisticBottomGeometry({ isMale: false, isSkirt: false, riseOffset: -0.04 });
    const mid = createRealisticBottomGeometry({ isMale: false, isSkirt: false, riseOffset: 0 });
    const high = createRealisticBottomGeometry({ isMale: false, isSkirt: false, riseOffset: 0.04 });
    assertValidBufferGeometry(low);
    assertValidBufferGeometry(mid);
    assertValidBufferGeometry(high);
    expect(high.boundingBox.max.y).toBeGreaterThan(mid.boundingBox.max.y + 0.03);
    expect(mid.boundingBox.max.y).toBeGreaterThan(low.boundingBox.max.y + 0.03);
  });

  test('bottom cuffedHem widens trouser hem and pleated adds surface wave variance on skirts & trousers', () => {
    const plainPants = createRealisticBottomGeometry({ isMale: false, isSkirt: false, cuffedHem: false, pleated: false });
    const cuffedPants = createRealisticBottomGeometry({ isMale: false, isSkirt: false, cuffedHem: true });
    const pleatedPants = createRealisticBottomGeometry({ isMale: false, isSkirt: false, pleated: true });
    expect(measureWidthAtYBand(cuffedPants, 0.11, 0.02)).toBeGreaterThan(
      measureWidthAtYBand(plainPants, 0.11, 0.02) + 0.012
    );
    let maxFrontZDelta = 0;
    const plainPos = plainPants.attributes.position;
    const pleatPos = pleatedPants.attributes.position;
    for (let i = 0; i < plainPos.count; i++) {
      if (Math.abs(plainPos.getY(i) - 0.65) <= 0.04 && plainPos.getZ(i) > 0) {
        const dz = pleatPos.getZ(i) - plainPos.getZ(i);
        if (dz > maxFrontZDelta) maxFrontZDelta = dz;
      }
    }
    expect(maxFrontZDelta).toBeGreaterThan(0.003);

    const flatSkirt = createRealisticBottomGeometry({ isMale: false, isSkirt: true, silhouetteShape: 'straight', pleated: false });
    const pleatedSkirt = createRealisticBottomGeometry({ isMale: false, isSkirt: true, silhouetteShape: 'straight', pleated: true });
    expect(measureRadialSpreadAtYBand(pleatedSkirt, 0.55, 0.03)).toBeGreaterThan(
      measureRadialSpreadAtYBand(flatSkirt, 0.55, 0.03) + 0.005
    );
  });

  test('side_slits removes lateral flank quads on dresses, skirts, and long tops', () => {
    const dressNoSlit = createRealisticDressGeometry({ isMale: false, garment: { garment_anatomy: { side_slits: 'none' } }, yBottom: 0.18 });
    const dressShortSlit = createRealisticDressGeometry({ isMale: false, garment: { garment_anatomy: { side_slits: 'short' } }, yBottom: 0.18 });
    const dressThighSlit = createRealisticDressGeometry({ isMale: false, garment: { garment_anatomy: { side_slits: 'thigh' } }, yBottom: 0.18 });
    expect(dressShortSlit.index.count).toBeLessThan(dressNoSlit.index.count);
    expect(dressThighSlit.index.count).toBeLessThan(dressShortSlit.index.count);

    const skirtNoSlit = createRealisticBottomGeometry({ isMale: false, isSkirt: true, yHem: 0.20, sideSlits: 'none' });
    const skirtKneeSlit = createRealisticBottomGeometry({ isMale: false, isSkirt: true, yHem: 0.20, sideSlits: 'knee' });
    expect(skirtKneeSlit.index.count).toBeLessThan(skirtNoSlit.index.count);

    const coatNoSlit = createRealisticTopGeometry({ isMale: false, isOuterwear: true, yBottom: 0.35, sideSlits: 'none' });
    const coatKneeSlit = createRealisticTopGeometry({ isMale: false, isOuterwear: true, yBottom: 0.35, sideSlits: 'knee' });
    expect(coatKneeSlit.index.count).toBeLessThan(coatNoSlit.index.count);
  });

  test('silhouette_shape from garment_anatomy drives dress, bottom, and top shaping', () => {
    const fittedDress = createRealisticDressGeometry({ isMale: false, yBottom: 0.20, garment: { garment_anatomy: { silhouette_shape: 'fitted' } } });
    const alineDress = createRealisticDressGeometry({ isMale: false, yBottom: 0.20, garment: { garment_anatomy: { silhouette_shape: 'a_line' } } });
    expect(fittedDress.userData.silhouetteShape).toBe('pencil');
    expect(alineDress.userData.silhouetteShape).toBe('aline');
    expect(measureWidthAtYBand(alineDress, 0.25, 0.04)).toBeGreaterThan(measureWidthAtYBand(fittedDress, 0.25, 0.04) + 0.04);

    const slimPants = createRealisticBottomGeometry({ isMale: false, isSkirt: false, garment: { garment_anatomy: { silhouette_shape: 'fitted' } } });
    const flaredPants = createRealisticBottomGeometry({ isMale: false, isSkirt: false, garment: { garment_anatomy: { silhouette_shape: 'flared' } } });
    expect(slimPants.userData.silhouetteShape).toBe('slim');
    expect(flaredPants.userData.silhouetteShape).toBe('flared');
    expect(measureWidthAtYBand(flaredPants, 0.14, 0.03)).toBeGreaterThan(measureWidthAtYBand(slimPants, 0.14, 0.03) + 0.04);

    const fittedTop = createRealisticTopGeometry({ isMale: false, hasSleeves: false, garment: { garment_anatomy: { silhouette_shape: 'fitted' } } });
    const boxyTop = createRealisticTopGeometry({ isMale: false, hasSleeves: false, garment: { garment_anatomy: { silhouette_shape: 'boxy' } } });
    expect(measureWidthAtYBand(boxyTop, 1.08, 0.03)).toBeGreaterThan(measureWidthAtYBand(fittedTop, 1.08, 0.03) + 0.02);
  });

  test('sleeveCutStyle supports all 6 variants with distinct geometry signatures', () => {
    const styles = ['standard', 'raglan', 'puff', 'bell', 'cap', 'cold_shoulder'];
    const geos = {};
    for (const s of styles) {
      geos[s] = createRealisticTopGeometry({
        isMale: false,
        hasSleeves: true,
        sleeveFactor: 0.75,
        sleeveCutStyle: s,
      });
      assertValidBufferGeometry(geos[s]);
      expect(geos[s].userData.sleeveCutStyle).toBe(s);
    }

    const capSpan = measureSleeveSpan(geos.cap);
    const stdSpan = measureSleeveSpan(geos.standard);
    const bellSpan = measureSleeveSpan(geos.bell);
    const coldSpan = measureSleeveSpan(geos.cold_shoulder);

    expect(capSpan.maxAbsX).toBeLessThan(stdSpan.maxAbsX - 0.05);
    expect(coldSpan.minAbsX).toBeGreaterThan(stdSpan.minAbsX + 0.01);
    expect(bellSpan.maxR).toBeGreaterThan(stdSpan.maxR + 0.015);
    // Puff sleeve has wider upper-arm volume than standard sleeve at shoulder-to-elbow midpoint
    const puffUpperW = measureWidthAtYBand(geos.puff, 1.24, 0.04);
    const stdUpperW = measureWidthAtYBand(geos.standard, 1.24, 0.04);
    expect(puffUpperW).toBeGreaterThan(stdUpperW + 0.015);
  });

  test('has_front_opening respects closureStyle and garment_anatomy', () => {
    const pullover = createRealisticTopGeometry({ isMale: false, closureStyle: 'pullover' });
    const buttonUp = createRealisticTopGeometry({ isMale: false, closureStyle: 'button_up' });
    const openFront = createRealisticTopGeometry({ isMale: false, isOuterwear: true, closureStyle: 'open_front' });
    expect(pullover.userData.hasFrontOpening).toBe(false);
    expect(buttonUp.userData.hasFrontOpening).toBe(true);
    expect(openFront.userData.hasFrontOpening).toBe(true);
  });
});

describe('classifyInteriorAlphaHoles', () => {
  test('classifies rembg-erased white chest ink hole as inkHole while keeping outer border background & neck keyhole transparent', () => {
    const img = makeTestImageData(100, 100, [0, 0, 0, 0]);
    // Dark navy shirt body
    fillRect(img, 18, 12, 82, 92, [18, 26, 48, 255]);
    // Neck keyhole opening (top center, area >= 0.4%)
    fillRect(img, 42, 14, 58, 22, [0, 0, 0, 0]);
    // Erased white chest logo hole (enclosed in chest center)
    fillRect(img, 44, 42, 56, 50, [0, 0, 0, 0]);

    const res = classifyInteriorAlphaHoles(img, {
      dominantColor: '#121A30',
      rawSlot: 'top',
      preserveNeckKeyhole: true,
    });

    expect(res.inkHoles.length).toBe(1);
    expect(res.inkHoles[0].fillRgb[0]).toBeGreaterThan(220);
    expect(res.inkHoles[0].fillRgb[1]).toBeGreaterThan(220);
    expect(res.inkHoles[0].fillRgb[2]).toBeGreaterThan(220);
    // Chest logo center pixel is flagged as ink hole
    expect(res.inkHoleMask[46 * 100 + 50]).toBe(1);
    expect(res.backgroundCutoutMask[46 * 100 + 50]).toBe(0);
    // Outer background border pixel is flagged as background cutout
    expect(res.backgroundCutoutMask[0]).toBe(1);
    expect(res.inkHoleMask[0]).toBe(0);
    // Neck keyhole stays classified as cutout hole
    expect(res.cutoutHoles.some((h) => h.reason === 'neck_keyhole')).toBe(true);
    expect(res.backgroundCutoutMask[18 * 100 + 50]).toBe(1);
  });

  test('recovers bright anti-aliased fringe RGB for erased graphic holes', () => {
    const img = makeTestImageData(80, 80, [15, 18, 26, 255]);
    // Outer transparent border
    fillRect(img, 0, 0, 79, 5, [0, 0, 0, 0]);
    // Cream-yellow anti-aliased fringe enclosing transparent core
    fillRect(img, 34, 34, 44, 44, [245, 232, 180, 60]);
    fillRect(img, 36, 36, 42, 42, [0, 0, 0, 0]);

    const res = classifyInteriorAlphaHoles(img, { dominantColor: '#0F121A', rawSlot: 'top' });
    expect(res.inkHoles.length).toBe(1);
    expect(res.inkHoles[0].reason).toBe('erased_bright_ink_fringe');
    expect(res.inkHoles[0].fillRgb[0]).toBeGreaterThan(230);
    expect(res.inkHoles[0].fillRgb[2]).toBeLessThan(200);
  });

  test('keeps large enclosed cutouts, bag handle loops, and lateral sleeve gaps transparent', () => {
    // 1. Large cutout > 4%
    const big = makeTestImageData(100, 100, [20, 24, 36, 255]);
    fillRect(big, 30, 30, 60, 60, [0, 0, 0, 0]); // 31*31 = 961 = 9.61%
    const bigRes = classifyInteriorAlphaHoles(big, { dominantColor: '#141824', rawSlot: 'top' });
    expect(bigRes.inkHoles.length).toBe(0);
    expect(bigRes.cutoutHoles.some((h) => h.reason === 'too_large_cutout')).toBe(true);

    // 2. Bag handle loop
    const bag = makeTestImageData(100, 100, [80, 50, 30, 255]);
    fillRect(bag, 40, 20, 60, 30, [0, 0, 0, 0]);
    const bagRes = classifyInteriorAlphaHoles(bag, { dominantColor: '#50321E', rawSlot: 'bag' });
    expect(bagRes.inkHoles.length).toBe(0);
    expect(bagRes.cutoutHoles.some((h) => h.reason === 'non_apparel_loop')).toBe(true);

    // 3. Elongated lateral armpit sleeve gap
    const sleeveGap = makeTestImageData(100, 100, [20, 24, 36, 255]);
    fillRect(sleeveGap, 15, 32, 20, 62, [0, 0, 0, 0]); // nx=0.175, bw=6, bh=31, area=186 (1.86%)
    const gapRes = classifyInteriorAlphaHoles(sleeveGap, { dominantColor: '#141824', rawSlot: 'top' });
    expect(gapRes.inkHoles.length).toBe(0);
    expect(gapRes.cutoutHoles.some((h) => h.reason === 'lateral_sleeve_gap')).toBe(true);
  });

  test('handles null/empty imageData gracefully', () => {
    const empty = classifyInteriorAlphaHoles(null);
    expect(empty.inkHoles).toEqual([]);
    expect(empty.cutoutHoles).toEqual([]);
    expect(empty.inkHoleMask).toBeInstanceOf(Uint8Array);
    expect(empty.backgroundCutoutMask).toBeInstanceOf(Uint8Array);
  });
});
