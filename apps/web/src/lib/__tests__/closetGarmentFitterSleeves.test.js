import {
  detectTopTorsoAndSleeves,
  estimateTargetSleeveArmFrac,
  buildSleeveRetargetQuads,
  computeTorsoHalfBounds,
  measureFootwearBoxMetrics,
  mapCollarMetersTo2DLegY,
  compute2DShoeYTop,
  computeBottomPhotoProportions,
  computeUpperGarmentPhotoYBot,
  stripProtrudingHoodFromCrop,
  getDefaultAvatarFitterGeometry,
  getGarmentAnatomicalEnvelope,
  getBottomRiseAndCrotchMetrics,
} from '../closetGarmentFitter';

/**
 * Helper to fill a horizontal span [x0, x1] in row y of an alpha mask.
 */
function fillRowSpan(alpha, width, height, y, x0, x1) {
  if (y < 0 || y >= height) return;
  const start = Math.max(0, Math.round(x0));
  const end = Math.min(width - 1, Math.round(x1));
  for (let x = start; x <= end; x++) {
    alpha[y * width + x] = 255;
  }
}

/**
 * Builds a synthetic flat-lay hoodie cutout mirroring the user's navy zip hoodie
 * after hood trimming: central torso in [0.30..0.69] * W, wide-spread left wing
 * ending around v = 0.68, and asymmetrically lower right wing ending around v = 0.78.
 */
function createAsymmetricHoodieAlphaMask(width = 180, height = 80) {
  const alpha = new Uint8ClampedArray(width * height);
  const lerp = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));

  for (let y = 0; y < height; y++) {
    const v = y / Math.max(1, height - 1);

    // Central torso silhouette (collar widening cleanly into torso core)
    if (v <= 0.14) {
      const f = v / 0.14;
      fillRowSpan(alpha, width, height, y, lerp(0.41, 0.305, f) * width, lerp(0.59, 0.685, f) * width);
    } else if (v <= 0.96) {
      fillRowSpan(alpha, width, height, y, 0.305 * width, 0.685 * width);
    }

    // Left sleeve wing: slopes from (0.305, v=0.14) to tip (0.01, v=0.66), ending higher than right sleeve
    if (v >= 0.12 && v <= 0.68) {
      const u = (v - 0.12) / (0.68 - 0.12);
      const outerX = lerp(0.305, 0.01, Math.min(1, u * 1.08)) * width;
      const innerX = u < 0.72
        ? 0.305 * width
        : lerp(0.27, 0.04, (u - 0.72) / 0.28) * width;
      if (outerX < innerX) {
        fillRowSpan(alpha, width, height, y, outerX, innerX);
      }
    }

    // Right sleeve wing: extends further down to v = 0.79 (asymmetric cuff drop)
    if (v >= 0.12 && v <= 0.79) {
      const u = (v - 0.12) / (0.79 - 0.12);
      const outerX = lerp(0.685, 0.99, Math.min(1, u * 1.06)) * width;
      const innerX = u < 0.68
        ? 0.685 * width
        : lerp(0.71, 0.92, (u - 0.68) / 0.32) * width;
      if (innerX < outerX) {
        fillRowSpan(alpha, width, height, y, innerX, outerX);
      }
    }
  }

  return alpha;
}

/**
 * Builds a synthetic flat-lay short-sleeve T-shirt cutout (wings end early in upper half).
 */
function createShortSleeveTeeAlphaMask(width = 160, height = 100) {
  const alpha = new Uint8ClampedArray(width * height);
  const lerp = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));

  for (let y = 0; y < height; y++) {
    const v = y / Math.max(1, height - 1);
    if (v <= 0.12) {
      const f = v / 0.12;
      fillRowSpan(alpha, width, height, y, lerp(0.38, 0.25, f) * width, lerp(0.62, 0.75, f) * width);
    } else if (v <= 0.96) {
      fillRowSpan(alpha, width, height, y, 0.25 * width, 0.75 * width);
    }

    if (v >= 0.10 && v <= 0.38) {
      const u = (v - 0.10) / 0.28;
      fillRowSpan(alpha, width, height, y, lerp(0.25, 0.08, u) * width, 0.25 * width);
      fillRowSpan(alpha, width, height, y, 0.75 * width, lerp(0.75, 0.92, u) * width);
    }
  }

  return alpha;
}

/**
 * Builds a synthetic sleeveless tank top alpha mask (single solid torso column, no sleeve wings).
 */
function createSleevelessTankAlphaMask(width = 120, height = 120) {
  const alpha = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    fillRowSpan(alpha, width, height, y, 0.18 * width, 0.82 * width);
  }
  return alpha;
}

describe('closetGarmentFitter wide-sleeve and asymmetric top retargeting', () => {
  test('isolates torso core and detects retargeting need on asymmetric flat-lay hoodie', () => {
    const W = 180;
    const H = 80;
    const alpha = createAsymmetricHoodieAlphaMask(W, H);

    const info = detectTopTorsoAndSleeves(alpha, W, H, 0.5);

    expect(info.needsSleeveRetarget).toBe(true);
    expect(info.torsoLeftU).toBeGreaterThanOrEqual(0.27);
    expect(info.torsoLeftU).toBeLessThanOrEqual(0.34);
    expect(info.torsoRightU).toBeGreaterThanOrEqual(0.65);
    expect(info.torsoRightU).toBeLessThanOrEqual(0.72);
    expect(info.lenToTorsoW).toBeGreaterThanOrEqual(0.72);
    expect(info.tipAsymmetryFrac).toBeGreaterThanOrEqual(0.05);
    expect(info.leftWing.columns.length).toBeGreaterThanOrEqual(10);
    expect(info.rightWing.columns.length).toBeGreaterThanOrEqual(10);
  });

  test('estimates full wrist reach for named hoodie and generic long-sleeve top', () => {
    const W = 180;
    const H = 80;
    const alpha = createAsymmetricHoodieAlphaMask(W, H);
    const info = detectTopTorsoAndSleeves(alpha, W, H, 0.5);

    expect(estimateTargetSleeveArmFrac({ category: 'Top', name: 'Navy Zip Hoodie' }, info)).toBeCloseTo(0.95, 2);
    expect(estimateTargetSleeveArmFrac({ category: 'Top' }, info)).toBeCloseTo(0.95, 2);
  });

  test('retargets both asymmetric hoodie sleeves symmetrically to canonical wrists on male & female avatars', () => {
    const W = 180;
    const H = 80;
    const alpha = createAsymmetricHoodieAlphaMask(W, H);
    const info = detectTopTorsoAndSleeves(alpha, W, H, 0.5);
    const garment = { category: 'Top', name: 'Navy Zip Hoodie' };
    const armFrac = estimateTargetSleeveArmFrac(garment, info);

    // Male default avatar
    const maleEnv = getGarmentAnatomicalEnvelope(garment, 'top', 'male');
    const maleG = getDefaultAvatarFitterGeometry('male');
    const maleLeftQuads = buildSleeveRetargetQuads(info.leftWing, -1, maleG, maleEnv.yTop0, armFrac, true);
    const maleRightQuads = buildSleeveRetargetQuads(info.rightWing, 1, maleG, maleEnv.yTop0, armFrac, true);

    expect(maleLeftQuads.length).toBeGreaterThanOrEqual(8);
    expect(maleRightQuads.length).toBeGreaterThanOrEqual(8);

    const lastML = maleLeftQuads[maleLeftQuads.length - 1];
    const lastMR = maleRightQuads[maleRightQuads.length - 1];
    const leftCuffCenter = {
      x: 0.5 * (lastML.dTop1.x + lastML.dBot1.x),
      y: 0.5 * (lastML.dTop1.y + lastML.dBot1.y),
    };
    const rightCuffCenter = {
      x: 0.5 * (lastMR.dTop1.x + lastMR.dBot1.x),
      y: 0.5 * (lastMR.dTop1.y + lastMR.dBot1.y),
    };

    // Wrists measured on canonical male snapshot sit near x = 100 +/- 90, y ~ 202..208
    expect(Math.abs(leftCuffCenter.x - 10.5)).toBeLessThanOrEqual(5);
    expect(Math.abs(rightCuffCenter.x - 189.5)).toBeLessThanOrEqual(5);
    expect(Math.abs(leftCuffCenter.y - 205)).toBeLessThanOrEqual(6);
    expect(Math.abs(leftCuffCenter.y - rightCuffCenter.y)).toBeLessThan(1.0);

    // Shoulder cap coverage at sleeve root
    expect(maleLeftQuads[0].dTop0.y).toBeLessThanOrEqual(116);
    expect(maleRightQuads[0].dTop0.y).toBeLessThanOrEqual(116);

    // Every destination quad stays within 200x450 viewBox and is non-degenerate
    for (const q of [...maleLeftQuads, ...maleRightQuads]) {
      for (const pt of [q.dTop0, q.dTop1, q.dBot0, q.dBot1]) {
        expect(pt.x).toBeGreaterThanOrEqual(0);
        expect(pt.x).toBeLessThanOrEqual(200);
        expect(pt.y).toBeGreaterThanOrEqual(0);
        expect(pt.y).toBeLessThanOrEqual(450);
      }
      expect(Math.hypot(q.dTop0.x - q.dBot0.x, q.dTop0.y - q.dBot0.y)).toBeGreaterThan(2);
    }

    // Female default avatar
    const femEnv = getGarmentAnatomicalEnvelope(garment, 'top', 'female');
    const femG = getDefaultAvatarFitterGeometry('female');
    const femLeftQuads = buildSleeveRetargetQuads(info.leftWing, -1, femG, femEnv.yTop0, armFrac, true);
    const femRightQuads = buildSleeveRetargetQuads(info.rightWing, 1, femG, femEnv.yTop0, armFrac, true);
    const lastFL = femLeftQuads[femLeftQuads.length - 1];
    const lastFR = femRightQuads[femRightQuads.length - 1];
    const femLeftCuff = {
      x: 0.5 * (lastFL.dTop1.x + lastFL.dBot1.x),
      y: 0.5 * (lastFL.dTop1.y + lastFL.dBot1.y),
    };
    const femRightCuff = {
      x: 0.5 * (lastFR.dTop1.x + lastFR.dBot1.x),
      y: 0.5 * (lastFR.dTop1.y + lastFR.dBot1.y),
    };

    expect(Math.abs(femLeftCuff.x - 23.0)).toBeLessThanOrEqual(5);
    expect(Math.abs(femRightCuff.x - 177.0)).toBeLessThanOrEqual(5);
    expect(Math.abs(femLeftCuff.y - 207)).toBeLessThanOrEqual(5);
    expect(Math.abs(femLeftCuff.y - femRightCuff.y)).toBeLessThan(1.0);
  });

  test('keeps short-sleeve T-shirts at upper arm without stretching to wrists', () => {
    const W = 160;
    const H = 100;
    const alpha = createShortSleeveTeeAlphaMask(W, H);
    const info = detectTopTorsoAndSleeves(alpha, W, H, 0.5);

    const armFrac = estimateTargetSleeveArmFrac({ category: 'Top', sub_category: 'T-Shirt' }, info);
    expect(armFrac).toBeGreaterThan(0);
    expect(armFrac).toBeLessThanOrEqual(0.45);
  });

  test('does not retarget sleeveless tank tops', () => {
    const W = 120;
    const H = 120;
    const alpha = createSleevelessTankAlphaMask(W, H);
    const info = detectTopTorsoAndSleeves(alpha, W, H, 0.5);

    expect(info.needsSleeveRetarget).toBe(false);
    expect(estimateTargetSleeveArmFrac({ category: 'Top', name: 'Black Tank Top' }, info)).toBe(0);
  });

  test('computeTorsoHalfBounds independently aligns slumped right shoulder to left shoulder without shifting hem', () => {
    const W = 160;
    const H = 100;
    const alpha = new Uint8ClampedArray(W * H);
    for (let y = 0; y < H; y++) {
      // Left half starts near y = 2%; right half droops to y = 24%; both end at y = 94%
      if (y >= 2 && y <= 94) {
        fillRowSpan(alpha, W, H, y, 40, 79);
      }
      if (y >= 24 && y <= 94) {
        fillRowSpan(alpha, W, H, y, 80, 119);
      }
    }

    const leftBounds = computeTorsoHalfBounds(alpha, W, H, 40, 80);
    const rightBounds = computeTorsoHalfBounds(alpha, W, H, 80, 120);

    expect(leftBounds.topV).toBeLessThan(0.05);
    expect(rightBounds.topV).toBeGreaterThanOrEqual(0.22);
    expect(rightBounds.topV).toBeLessThanOrEqual(0.28);
    expect(leftBounds.botV).toBeGreaterThanOrEqual(0.92);
    expect(rightBounds.botV).toBeGreaterThanOrEqual(0.92);
  });

  test('stripProtrudingHoodFromCrop removes thin hanger hook and tall left-slumped hood down to shoulder flare', () => {
    const W = 200;
    const H = 200;
    const alpha = new Uint8ClampedArray(W * H);
    for (let y = 0; y < H; y++) {
      const ny = y / H;
      if (ny < 0.08) {
        // 1.5%-wide hanger hook at top
        fillRowSpan(alpha, W, H, y, 80, 83);
      } else if (ny < 0.36) {
        // Tall left-shifted protruding hood dome (~22% width)
        fillRowSpan(alpha, W, H, y, 62, 108);
      } else if (ny < 0.48) {
        // Shoulders flare symmetrically across torso [0.27..0.79]
        const t = (ny - 0.36) / 0.12;
        const x0 = Math.round(58 - t * 14);
        const x1 = Math.round(142 + t * 24);
        fillRowSpan(alpha, W, H, y, x0, x1);
      } else if (ny <= 0.90) {
        // Central torso + spread sleeves
        fillRowSpan(alpha, W, H, y, 54, 158);
      }
    }

    const res = stripProtrudingHoodFromCrop(null, alpha, W, H);
    expect(res.hoodStripped).toBe(true);
    expect(res.yCut).toBeGreaterThanOrEqual(Math.floor(H * 0.35));
    expect(res.yCut).toBeLessThanOrEqual(Math.ceil(H * 0.41));
  });

  test('compute2DShoeYTop preserves proportional boot shaft heights while keeping sneakers low-cut', () => {
    const g = { yKnees: 332, yAnkles: 410, yFeet: 430 };
    const shoeW = 20;
    const yBot0 = g.yFeet + 2.8;
    const sneakerYTop = g.yAnkles - 2.5;

    // Low-cut front/top-down sneaker (h/w ~ 1.75) stays at sneaker height
    expect(
      compute2DShoeYTop({ name: 'White Low-Top Sneaker', category: 'shoes' }, 100, 175, g, shoeW, yBot0, sneakerYTop)
    ).toBe(sneakerYTop);

    // Tall grey lace-up boots (מגפי עור אפורים, h/w ~ 2.4) render proportionally tall (never squashed)
    const laceBootTop = compute2DShoeYTop(
      { name: 'מגפי עור אפורים', category: 'shoes', sub_category: 'boot' },
      96,
      230,
      g,
      shoeW,
      yBot0,
      g.yAnkles - 6.5
    );
    expect(laceBootTop).toBeLessThan(g.yAnkles - 20);
    expect(yBot0 - laceBootTop).toBeGreaterThan(44);

    // Side-profile ankle boot still clears ankle bone cleanly
    const ankleBootTop = compute2DShoeYTop(
      { name: 'Chelsea Ankle Boot', category: 'shoes', sub_category: 'ankle boot' },
      120,
      115,
      g,
      shoeW,
      yBot0,
      g.yAnkles - 6.5
    );
    expect(ankleBootTop).toBeLessThanOrEqual(g.yAnkles - 12);

    // Knee-high and over-the-knee boots scale proportionally up to/past the knee
    const kneeBootTop = compute2DShoeYTop(
      { name: 'Leather Knee-High Boot', category: 'shoes', sub_category: 'boot' },
      80,
      280,
      g,
      shoeW,
      yBot0,
      g.yAnkles - 6.5
    );
    expect(kneeBootTop).toBeLessThanOrEqual(g.yKnees + 32);

    const otkBootTop = compute2DShoeYTop(
      { name: 'Over-the-Knee Suede Boot', category: 'shoes', sub_category: 'boot' },
      70,
      320,
      g,
      shoeW,
      yBot0,
      g.yAnkles - 6.5
    );
    expect(otkBootTop).toBeLessThan(g.yKnees);
  });

  test('image-first 2D footwear trims pull-loops and maps side-view Dr. Martens (~0.22m), OTK, low sneaker, and overhead cavity', () => {
    const g = getDefaultAvatarFitterGeometry('female');
    const yBot0 = g.yFeet + 2.8;

    // 1. Side-view Dr. Martens combat boot with thin top pull-loop (260 x 244 total; 24px pull-loop, 220px shaft+foot)
    const W = 260;
    const H = 244;
    const alpha = new Uint8ClampedArray(W * H);
    for (let y = 0; y < H; y++) {
      if (y < 24) {
        // Thin pull-loop (~18px wide, < 0.28 * midShaftWidth 95px)
        fillRowSpan(alpha, W, H, y, 10, 27);
      } else if (y < 165) {
        // Vertical boot shaft (~95px wide)
        fillRowSpan(alpha, W, H, y, 8, 102);
      } else if (y < 185) {
        // Vamp slope bridging shaft to toe box
        const t = (y - 165) / 20;
        fillRowSpan(alpha, W, H, y, 4, Math.round(130 + t * 124));
      } else {
        // Full toe-to-heel lower foot/outsole (~252px wide across rows 78%..96%)
        fillRowSpan(alpha, W, H, y, 4, 255);
      }
    }

    const metrics = measureFootwearBoxMetrics(alpha, W, H, null, false);
    expect(metrics.effTopRy).toBeGreaterThanOrEqual(22);
    expect(metrics.effTopRy).toBeLessThanOrEqual(26);
    expect(metrics.effectiveH).toBeGreaterThanOrEqual(218);
    expect(metrics.effectiveH).toBeLessThanOrEqual(223);
    expect(metrics.footSpanPx).toBeGreaterThan(230);
    expect(metrics.isSideProfile).toBe(true);

    const drmYTop = compute2DShoeYTop(
      { name: 'מגפי עור שחורים גבוהים', category: 'shoes', sub_category: 'boot' },
      W,
      H,
      g,
      24,
      yBot0,
      g.yAnkles - 6.5,
      metrics
    );
    const expected022 = mapCollarMetersTo2DLegY(0.22, g);
    const fracAboveAnkle = (g.yAnkles - drmYTop) / (g.yAnkles - g.yKnees);
    expect(Math.abs(drmYTop - expected022)).toBeLessThan(3.5);
    expect(fracAboveAnkle).toBeGreaterThan(0.28);
    expect(fracAboveAnkle).toBeLessThan(0.42);
    expect(drmYTop).toBeGreaterThan(g.yKnees + 35); // well below knee!

    // 2. Side-view OTK boot (effectiveH / footSpanPx ~ 2.05 -> 0.62m above knee)
    const otkYTop = compute2DShoeYTop(
      { name: 'Shoe', category: 'shoes' },
      180,
      370,
      g,
      24,
      yBot0,
      g.yAnkles - 2.5,
      { effectiveH: 370, footSpanPx: 180, isSideProfile: true, isPaired: false }
    );
    expect(otkYTop).toBeLessThan(g.yKnees - 25);
    expect(Math.abs(otkYTop - mapCollarMetersTo2DLegY(0.62, g))).toBeLessThan(2.0);

    // 3. Side-view low sneaker (effectiveH / footSpanPx ~ 0.48 -> stays low-cut)
    const sneakerYTop = compute2DShoeYTop(
      { name: 'Running Sneaker', category: 'shoes' },
      240,
      115,
      g,
      24,
      yBot0,
      g.yAnkles - 2.5,
      { effectiveH: 115, footSpanPx: 240, isSideProfile: true, isPaired: false }
    );
    expect(sneakerYTop).toBeCloseTo(g.yAnkles - 2.5, 2);

    // 4. Overhead top-down cavity keeps sneakers low-cut, while explicit boots retain realistic shaft heights
    expect(
      compute2DShoeYTop(
        { name: 'Sneaker', category: 'shoes' },
        100,
        280,
        g,
        24,
        yBot0,
        g.yAnkles - 2.5,
        { hasOverheadCavity: true, isPaired: true }
      )
    ).toBeCloseTo(g.yAnkles - 2.5, 2);
    // Chelsea / pull-on boot with visible dark ankle cavity stays at realistic ~0.19m ankle-boot height (never flattened sneaker)
    const chelseaCavityTop = compute2DShoeYTop(
      { name: 'Sturdy Black Leather Australian Pull-On Boots', category: 'Footwear', sub_category: 'Boots', item_type: 'Chelsea boots' },
      387,
      1005,
      g,
      24,
      yBot0,
      g.yAnkles - 6.5,
      { hasOverheadCavity: true, isPaired: true }
    );
    expect(chelseaCavityTop).toBeCloseTo(mapCollarMetersTo2DLegY(0.19, g), 1);
    expect(yBot0 - chelseaCavityTop).toBeGreaterThan(36);
    // Over-the-knee boot identified via Hebrew caption keeps full OTK height above the knee even if mislabeled as booties
    const otkCaptionTop = compute2DShoeYTop(
      {
        name: 'מגפי עור שחורים',
        category: 'Footwear',
        sub_category: 'מגפיים',
        item_type: 'מגפונים',
        caption: 'מגפי עור גבוהים מעל הברך עם עקב גבוה.',
      },
      257,
      1040,
      g,
      24,
      yBot0,
      g.yAnkles - 6.5,
      { hasOverheadCavity: true, isPaired: true }
    );
    expect(otkCaptionTop).toBeLessThan(g.yKnees - 12);
    expect(otkCaptionTop).toBeLessThanOrEqual(mapCollarMetersTo2DLegY(0.56, g) + 0.1);
    // Unlabeled glossy tall OTK boot (`H/W >= 3.55`) still clears the knee even if cavity fires
    const unlabeledOtkTop = compute2DShoeYTop(
      { name: 'מגפי עור שחורים', category: 'Footwear', sub_category: 'מגפיים' },
      257,
      1040,
      g,
      24,
      yBot0,
      g.yAnkles - 6.5,
      { hasOverheadCavity: true, isPaired: true }
    );
    expect(unlabeledOtkTop).toBeLessThan(g.yKnees - 12);
  });

  test('image-first 2D upper-garment lengths scale from shoulderWidth even with generic titles', () => {
    const g = getDefaultAvatarFitterGeometry('female');
    const yTop0 = g.yChin - 0.6;
    const shoulderCorePx = 100;

    const cropYBot = computeUpperGarmentPhotoYBot({ yTop0, activeBodyH: 85, shoulderCorePx, g, easeMult: 1.04 });
    const teeYBot = computeUpperGarmentPhotoYBot({ yTop0, activeBodyH: 138, shoulderCorePx, g, easeMult: 1.04 });
    const tunicYBot = computeUpperGarmentPhotoYBot({ yTop0, activeBodyH: 180, shoulderCorePx, g, easeMult: 1.04 });
    const kneeYBot = computeUpperGarmentPhotoYBot({ yTop0, activeBodyH: 260, shoulderCorePx, g, easeMult: 1.04 });
    const maxiYBot = computeUpperGarmentPhotoYBot({ yTop0, activeBodyH: 330, shoulderCorePx, g, easeMult: 1.04 });

    expect(Math.abs(cropYBot - g.yWaist)).toBeLessThan(12);
    expect(Math.abs(teeYBot - (g.yHip + 3))).toBeLessThan(12);
    expect(tunicYBot).toBeGreaterThan(g.yCrotch + 10);
    expect(tunicYBot).toBeLessThan(g.yKnees - 20);
    expect(Math.abs(kneeYBot - g.yKnees)).toBeLessThan(28);
    expect(maxiYBot).toBeGreaterThanOrEqual(g.yAnkles - 12);
    expect(cropYBot).toBeLessThan(teeYBot);
    expect(teeYBot).toBeLessThan(tunicYBot);
    expect(tunicYBot).toBeLessThan(kneeYBot);
    expect(kneeYBot).toBeLessThan(maxiYBot);
  });

  test('estimateTargetSleeveArmFrac follows measured lenToTorsoW over generic words (short-sleeve jacket vs long-sleeve tee)', () => {
    const shortJacketInfo = { needsSleeveRetarget: true, lenToTorsoW: 0.30, lenToTorsoH: 0.25 };
    const threeQuarterInfo = { needsSleeveRetarget: true, lenToTorsoW: 0.49, lenToTorsoH: 0.40 };
    const longTeeInfo = { needsSleeveRetarget: true, lenToTorsoW: 0.78, lenToTorsoH: 0.65 };

    // Short-sleeve jacket must NOT stretch to wrist despite the word "Jacket"
    const shortJacketArm = estimateTargetSleeveArmFrac({ category: 'Outerwear', name: 'Denim Jacket' }, shortJacketInfo);
    expect(shortJacketArm).toBeGreaterThanOrEqual(0.28);
    expect(shortJacketArm).toBeLessThanOrEqual(0.42);

    // 3/4 sleeve lands around ~0.67
    const q3Arm = estimateTargetSleeveArmFrac({ category: 'Top', name: 'Top' }, threeQuarterInfo);
    expect(q3Arm).toBeGreaterThanOrEqual(0.60);
    expect(q3Arm).toBeLessThanOrEqual(0.75);

    // Long-sleeve tee stretches cleanly to wrist despite the word "T-Shirt"
    const longTeeArm = estimateTargetSleeveArmFrac({ category: 'Top', name: 'T-Shirt' }, longTeeInfo);
    expect(longTeeArm).toBeCloseTo(0.95, 2);
  });

  test('image-first 2D bottoms anchor to waistPx so capris vs full-length spread-leg pants keep true lengths and flare', () => {
    const g = getDefaultAvatarFitterGeometry('female');
    const bm = getBottomRiseAndCrotchMetrics({ category: 'Bottom', name: 'Pants' }, g);

    const makeBottomMask = (cropW, cropH, waistW, hemW) => {
      const alpha = new Uint8ClampedArray(cropW * cropH);
      for (let y = 0; y < cropH; y++) {
        // Flat waistband in top 14%, then linear flare/taper to hem (realistic trouser silhouette)
        const tRaw = y / Math.max(1, cropH - 1);
        const t = tRaw <= 0.14 ? 0 : (tRaw - 0.14) / 0.86;
        const halfW = 0.5 * (waistW + (hemW - waistW) * t);
        fillRowSpan(alpha, cropW, cropH, y, Math.ceil(cropW * 0.5 - halfW), Math.floor(cropW * 0.5 + halfW - 1));
      }
      return alpha;
    };

    // Short shorts / mini (cropH / waistPx = 0.80) -> mid-thigh
    const shortsAlpha = makeBottomMask(140, 80, 100, 104);
    const shortsProps = computeBottomPhotoProportions(shortsAlpha, 140, 80, bm.yTop0, bm.yCrotchTarget, g, bm);
    expect(shortsProps.yBotPhoto).toBeGreaterThan(bm.yCrotchTarget);
    expect(shortsProps.yBotPhoto).toBeLessThan(g.yKnees - 25);

    // Bermuda (cropH / waistPx = 1.40) -> near knee
    const bermudaAlpha = makeBottomMask(140, 140, 100, 96);
    const bermudaProps = computeBottomPhotoProportions(bermudaAlpha, 140, 140, bm.yTop0, bm.yCrotchTarget, g, bm);
    expect(Math.abs(bermudaProps.yBotPhoto - (g.yKnees - 2))).toBeLessThan(12);

    // Capri (cropH / waistPx = 1.85) -> mid-calf
    const capriAlpha = makeBottomMask(140, 185, 100, 92);
    const capriProps = computeBottomPhotoProportions(capriAlpha, 140, 185, bm.yTop0, bm.yCrotchTarget, g, bm);
    const midCalf = 0.5 * (g.yKnees + g.yAnkles);
    expect(Math.abs(capriProps.yBotPhoto - midCalf)).toBeLessThan(18);

    // Full-length spread-leg trousers (wide cropW=220 with narrow waistPx=100, cropH=245 -> cropH/waistPx=2.45)
    const spreadPantsAlpha = makeBottomMask(220, 245, 100, 170);
    const spreadPantsProps = computeBottomPhotoProportions(
      spreadPantsAlpha,
      220,
      245,
      bm.yTop0,
      bm.yCrotchTarget,
      g,
      bm
    );
    expect(spreadPantsProps.waistPx).toBeGreaterThanOrEqual(98);
    expect(spreadPantsProps.waistPx).toBeLessThanOrEqual(116);
    expect(spreadPantsProps.yBotPhoto).toBeGreaterThanOrEqual(g.yAnkles - 2);
    expect(spreadPantsProps.yBotPhoto).toBeLessThanOrEqual(g.yAnkles + 3.5);
    expect(spreadPantsProps.hemFlareScale).toBeGreaterThan(1.25);

    expect(shortsProps.yBotPhoto).toBeLessThan(bermudaProps.yBotPhoto);
    expect(bermudaProps.yBotPhoto).toBeLessThan(capriProps.yBotPhoto);
    expect(capriProps.yBotPhoto).toBeLessThan(spreadPantsProps.yBotPhoto);
  });

  test('splayed A-frame straight trousers with transparent center gap keep neutral hemFlareScale', () => {
    const g = getDefaultAvatarFitterGeometry('male');
    const bm = getBottomRiseAndCrotchMetrics({ category: 'Bottom', name: 'Black pleated tailored trousers' }, g);
    const W = 200;
    const H = 240;
    const alpha = new Uint8ClampedArray(W * H);
    for (let y = 0; y < H; y++) {
      const t = y / (H - 1);
      if (t <= 0.28) {
        // Unified pelvis narrowing smoothly from waist (x=55..145, width 90)
        fillRowSpan(alpha, W, H, y, 55, 145);
      } else {
        // Two straight legs (50px wide each = 100px opaque) splayed apart to x=[2..52] and [148..198] (196px outer)
        const legT = (t - 0.28) / 0.72;
        const leftL = Math.round(55 - legT * 53);
        const rightR = Math.round(145 + legT * 53);
        fillRowSpan(alpha, W, H, y, leftL, leftL + 49);
        fillRowSpan(alpha, W, H, y, rightR - 49, rightR);
      }
    }
    const props = computeBottomPhotoProportions(alpha, W, H, bm.yTop0, bm.yCrotchTarget, g, bm);
    expect(props.hemPx).toBeGreaterThanOrEqual(96);
    expect(props.hemPx).toBeLessThanOrEqual(104);
    expect(props.hemFlareScale).toBeLessThanOrEqual(1.06);
  });
});
