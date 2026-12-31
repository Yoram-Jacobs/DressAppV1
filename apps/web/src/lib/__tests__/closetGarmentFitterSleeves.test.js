import {
  detectTopTorsoAndSleeves,
  estimateTargetSleeveArmFrac,
  buildSleeveRetargetQuads,
  buildVerticalSleeveRetargetQuads,
  computeTorsoHalfBounds,
  compute2DShoeYTop,
  stripProtrudingHoodFromCrop,
  getDefaultAvatarFitterGeometry,
  getGarmentAnatomicalEnvelope,
  fitClosetGarmentToDefaultAvatar,
} from '../closetGarmentFitter';
import {
  getBottomTopography,
  getDressTopography,
  computeEyewearLevelTransform,
} from '../avatarViewer2DMath';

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

  test('split-hem tailored blazer without armpit gaps does not mis-split torso or trigger wing retarget', () => {
    const W = 200;
    const H = 180;
    const alpha = new Uint8ClampedArray(W * H);
    for (let y = 0; y < H; y++) {
      const f = y / (H - 1);
      if (f < 0.05) {
        fillRowSpan(alpha, W, H, y, 76, 124);
      } else if (f < 0.88) {
        const half = Math.round(45 + f * 52);
        fillRowSpan(alpha, W, H, y, 100 - half, 100 + half);
      } else {
        // Center-front cutaway hem split right down the middle
        fillRowSpan(alpha, W, H, y, 36, 98);
        fillRowSpan(alpha, W, H, y, 112, 188);
      }
    }
    const res = detectTopTorsoAndSleeves(alpha, W, H, 0.5);
    expect(res.needsSleeveRetarget).toBe(false);
  });

  test('tailored jacket with narrow vertical hanging sleeves disables horizontal wing retargeting', () => {
    const W = 200;
    const H = 200;
    const alpha = new Uint8ClampedArray(W * H);
    for (let y = 0; y < H; y++) {
      const f = y / (H - 1);
      if (f < 0.25) {
        // Unified upper shoulder yoke
        fillRowSpan(alpha, W, H, y, 25, 175);
      } else {
        // Central torso + tall narrow vertical sleeves hanging straight down
        fillRowSpan(alpha, W, H, y, 60, 140);
        fillRowSpan(alpha, W, H, y, 18, 48);
        fillRowSpan(alpha, W, H, y, 152, 182);
      }
    }
    const res = detectTopTorsoAndSleeves(alpha, W, H, 0.5);
    expect(res.needsSleeveRetarget).toBe(false);
    expect(res.needsVerticalSleeveRetarget).toBe(true);
    expect(res.verticalLeftSleeve.rows.length).toBeGreaterThanOrEqual(20);
    expect(res.verticalRightSleeve.rows.length).toBeGreaterThanOrEqual(20);
  });

  test('vertical-hanging long-sleeve top (lower V-gap like half-zip top) retargets sleeves smoothly onto A-pose arms', () => {
    const W = 200;
    const H = 200;
    const alpha = new Uint8ClampedArray(W * H);
    for (let y = 0; y < H; y++) {
      const f = y / (H - 1);
      if (f < 0.08) continue;
      if (f < 0.52) {
        // Upper yoke & upper sleeves pressed close to torso without gap yet
        fillRowSpan(alpha, W, H, y, 22, 178);
      } else if (f < 0.94) {
        // Lower forearms separate slightly from torso with narrow V-gaps on both sides
        const u = (f - 0.52) / 0.42;
        const lOut = Math.round(22 - u * 10);
        const lIn = Math.round(52 - u * 8);
        const rIn = Math.round(148 + u * 8);
        const rOut = Math.round(178 + u * 10);
        fillRowSpan(alpha, W, H, y, lOut, lIn);
        fillRowSpan(alpha, W, H, y, 60, 140);
        fillRowSpan(alpha, W, H, y, rIn, rOut);
      }
    }

    const res = detectTopTorsoAndSleeves(alpha, W, H, 0.5);
    expect(res.needsSleeveRetarget).toBe(false);
    expect(res.needsVerticalSleeveRetarget).toBe(true);

    const garment = { category: 'Top', name: 'White Long Sleeve Half-Zip Top' };
    const armFrac = estimateTargetSleeveArmFrac(garment, res);
    expect(armFrac).toBeCloseTo(0.95, 2);

    const femEnv = getGarmentAnatomicalEnvelope(garment, 'top', 'female');
    const femG = getDefaultAvatarFitterGeometry('female');
    const leftQuads = buildVerticalSleeveRetargetQuads(res.verticalLeftSleeve, -1, femG, femEnv.yTop0, armFrac, false);
    const rightQuads = buildVerticalSleeveRetargetQuads(res.verticalRightSleeve, 1, femG, femEnv.yTop0, armFrac, false);

    expect(leftQuads.length).toBeGreaterThanOrEqual(12);
    expect(rightQuads.length).toBeGreaterThanOrEqual(12);

    // Cuff centers reach canonical female wrists (~x = 23 and ~x = 177, y ~ 207)
    const lastL = leftQuads[leftQuads.length - 1];
    const lastR = rightQuads[rightQuads.length - 1];
    const lCuffX = 0.5 * (lastL.dTop1.x + lastL.dBot1.x);
    const rCuffX = 0.5 * (lastR.dTop1.x + lastR.dBot1.x);
    const lCuffY = 0.5 * (lastL.dTop1.y + lastL.dBot1.y);
    const rCuffY = 0.5 * (lastR.dTop1.y + lastR.dBot1.y);

    expect(Math.abs(lCuffX - 23.0)).toBeLessThanOrEqual(5);
    expect(Math.abs(rCuffX - 177.0)).toBeLessThanOrEqual(5);
    expect(Math.abs(lCuffY - 207)).toBeLessThanOrEqual(5);
    expect(Math.abs(lCuffY - rCuffY)).toBeLessThan(1.0);

    // Medial edge stays strictly on the inner/torso side of the outer edge along the full arm
    for (const q of leftQuads) {
      expect(q.dBot1.x).toBeGreaterThan(q.dTop1.x);
    }
    for (const q of rightQuads) {
      expect(q.dBot1.x).toBeLessThan(q.dTop1.x);
    }
  });

  test('straight midi skirt covers full canonical female hip, thigh, and calf silhouette (no bare side skin)', () => {
    const skirt = { category: 'Bottom', sub_category: 'Midi Skirt', name: 'Burgundy Velvet Midi Skirt' };
    const env = getGarmentAnatomicalEnvelope(skirt, 'bottom', 'female');
    const g = env.g;

    // Canonical avatar_female_canonical.png outer half-widths:
    // hip (y=225): 36.8, upper thigh (y=245): 39.8, knees/calves (y=335): 44.3
    expect(env.halfWidthAtY(g.yHip)).toBeGreaterThanOrEqual(38.4);
    expect(env.halfWidthAtY(g.yCrotch + 8)).toBeGreaterThanOrEqual(41.0);
    expect(env.halfWidthAtY(g.yKnees + 15)).toBeGreaterThanOrEqual(44.8);
  });

  test('vertical sleeve shoulder cap stays high over deltoid with no bare-skin indentation', () => {
    const W = 200;
    const H = 200;
    const alpha = new Uint8ClampedArray(W * H);
    for (let y = 0; y < H; y++) {
      const f = y / (H - 1);
      if (f < 0.22) {
        fillRowSpan(alpha, W, H, y, 24, 176);
      } else {
        fillRowSpan(alpha, W, H, y, 18, 48);
        fillRowSpan(alpha, W, H, y, 60, 140);
        fillRowSpan(alpha, W, H, y, 152, 182);
      }
    }
    const res = detectTopTorsoAndSleeves(alpha, W, H, 0.5);
    expect(res.needsVerticalSleeveRetarget).toBe(true);
    const femG = getDefaultAvatarFitterGeometry('female');
    const yTop0 = femG.yShoulders - femG.neckHeight * 0.56;
    const leftQuads = buildVerticalSleeveRetargetQuads(res.verticalLeftSleeve, -1, femG, yTop0, 0.95, true);
    // At shoulder junction (quads 0..2), outer top edge must sit well above canonical deltoid (y=125 at dx=41)
    expect(leftQuads[0].dTop0.y).toBeLessThanOrEqual(yTop0 + 2.0);
    expect(leftQuads[1].dTop1.y).toBeLessThanOrEqual(118.0);
    expect(leftQuads[2].dTop1.y).toBeLessThanOrEqual(124.0);
  });

  test('computeEyewearLevelTransform detects diagonal tilt on 3/4 sunglasses and computes lens centroid', () => {
    const W = 120;
    const H = 100;
    const alpha = new Uint8ClampedArray(W * H);
    const angleDeg = -18;
    const rad = (angleDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    // Draw a tilted pair of sunglasses centered at (60, 52), 70px wide x 18px tall
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x - 60;
        const dy = y - 52;
        const lx = dx * cosA + dy * sinA;
        const ly = -dx * sinA + dy * cosA;
        if (Math.abs(lx) <= 35 && Math.abs(ly) <= 9) {
          alpha[y * W + x] = 255;
        }
      }
    }
    const lvl = computeEyewearLevelTransform(alpha, W, H);
    expect(lvl.shouldRotate).toBe(true);
    expect(Math.abs((lvl.angleRad * 180) / Math.PI - angleDeg)).toBeLessThan(2.5);
    expect(lvl.centerXRatio).toBeCloseTo(60 / (W - 1), 1);
    expect(lvl.centerYRatio).toBeCloseTo(52 / (H - 1), 1);
  });

  test('straight column dress covers full canonical female hips and thighs via per-slice fitting', () => {
    const W = 120;
    const H = 200;
    const srcRgba = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      const v = y / (H - 1);
      // Realistic straight column dress silhouette (scoop neckline + gentle hem taper)
      let halfW = 36;
      if (v < 0.08) halfW = 22 + (v / 0.08) * 14;
      else if (v > 0.95) halfW = 36 - ((v - 0.95) / 0.05) * 6;
      const x0 = Math.round(W * 0.5 - halfW);
      const x1 = Math.round(W * 0.5 + halfW);
      for (let x = x0; x <= x1; x++) {
        // Scoop neckline dip in upper center
        if (v < 0.07 && Math.abs(x - W * 0.5) < 12) continue;
        const idx = (y * W + x) * 4;
        srcRgba[idx] = 120;
        srcRgba[idx + 1] = 20;
        srcRgba[idx + 2] = 35;
        srcRgba[idx + 3] = 255;
      }
    }

    const drawnSlices = [];
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origCreateEl = document.createElement.bind(document);
    const makeMockCtx = (c) => ({
      clearRect: () => {},
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      rect: () => {},
      clip: () => {},
      fill: () => {},
      stroke: () => {},
      fillRect: () => {},
      putImageData: (id, px = 0, py = 0) => {
        if (!c.__buf || c.__buf.length !== c.width * c.height * 4) {
          c.__buf = new Uint8ClampedArray(c.width * c.height * 4);
        }
        const iw = id.width || c.width;
        const ih = id.height || c.height;
        for (let r = 0; r < ih; r++) {
          const dy = py + r;
          if (dy < 0 || dy >= c.height) continue;
          for (let col = 0; col < iw; col++) {
            const dx = px + col;
            if (dx < 0 || dx >= c.width) continue;
            const si = (r * iw + col) * 4;
            const di = (dy * c.width + dx) * 4;
            c.__buf[di] = id.data[si];
            c.__buf[di + 1] = id.data[si + 1];
            c.__buf[di + 2] = id.data[si + 2];
            c.__buf[di + 3] = id.data[si + 3];
          }
        }
      },
      getImageData: (gx = 0, gy = 0, gw, gh) => {
        const wOut = gw || c.width || W;
        const hOut = gh || c.height || H;
        const out = new Uint8ClampedArray(wOut * hOut * 4);
        const src = c.__buf || ((c.width === W && c.height === H) ? srcRgba : null);
        if (src) {
          const sw = c.width || W;
          for (let r = 0; r < hOut; r++) {
            const sy = gy + r;
            if (sy < 0 || sy >= (c.height || H)) continue;
            for (let col = 0; col < wOut; col++) {
              const sx = gx + col;
              if (sx < 0 || sx >= sw) continue;
              const si = (sy * sw + sx) * 4;
              const di = (r * wOut + col) * 4;
              out[di] = src[si];
              out[di + 1] = src[si + 1];
              out[di + 2] = src[si + 2];
              out[di + 3] = src[si + 3];
            }
          }
        }
        return { width: wOut, height: hOut, data: out };
      },
      drawImage: (srcEl, a1, a2, a3, a4, a5, a6, a7, a8) => {
        if (a7 !== undefined) {
          drawnSlices.push({ sx: a1, sy: a2, sw: a3, sh: a4, dx: a5, dy: a6, dw: a7, dh: a8, cw: c.width, ch: c.height });
        }
        const sBuf = srcEl === fakeImg ? srcRgba : srcEl?.__buf;
        if (sBuf && c.width > 0 && c.height > 0) {
          if (!c.__buf || c.__buf.length !== c.width * c.height * 4) {
            c.__buf = new Uint8ClampedArray(c.width * c.height * 4);
          }
          const srcW = srcEl.naturalWidth || srcEl.width || W;
          const srcH = srcEl.naturalHeight || srcEl.height || H;
          const sx = a3 !== undefined ? a1 : 0;
          const sy = a3 !== undefined ? a2 : 0;
          const sw = a7 !== undefined ? a3 : srcW;
          const sh = a7 !== undefined ? a4 : srcH;
          const dx0 = a7 !== undefined ? Math.round(a5) : Math.round(a1 || 0);
          const dy0 = a7 !== undefined ? Math.round(a6) : Math.round(a2 || 0);
          const dw = a7 !== undefined ? Math.round(a7) : Math.round(a3 || c.width);
          const dh = a7 !== undefined ? Math.round(a8) : Math.round(a4 || c.height);
          for (let r = 0; r < Math.max(1, dh); r++) {
            const dstY = dy0 + r;
            if (dstY < 0 || dstY >= c.height) continue;
            const sY = Math.max(0, Math.min(srcH - 1, Math.floor(sy + (r / Math.max(1, dh)) * sh)));
            for (let col = 0; col < Math.max(1, dw); col++) {
              const dstX = dx0 + col;
              if (dstX < 0 || dstX >= c.width) continue;
              const sX = Math.max(0, Math.min(srcW - 1, Math.floor(sx + (col / Math.max(1, dw)) * sw)));
              const si = (sY * srcW + sX) * 4;
              const di = (dstY * c.width + dstX) * 4;
              c.__buf[di] = sBuf[si];
              c.__buf[di + 1] = sBuf[si + 1];
              c.__buf[di + 2] = sBuf[si + 2];
              c.__buf[di + 3] = sBuf[si + 3];
            }
          }
        }
      },
    });
    HTMLCanvasElement.prototype.getContext = function mock2d(type) {
      return type === '2d' ? makeMockCtx(this) : (origGetContext ? origGetContext.call(this, type) : null);
    };
    const fakeImg = origCreateEl('canvas');
    fakeImg.width = W;
    fakeImg.height = H;
    fakeImg.naturalWidth = W;
    fakeImg.naturalHeight = H;

    try {
      const dress = { id: 'straight-column-dress-test', category: 'Dress', name: 'Burgundy Straight Midi Dress' };
      const res = fitClosetGarmentToDefaultAvatar(dress, fakeImg, 'dress', 'female');
      expect(res?.avatarFit?.fit_mode).toBe('photo_contour');
      const g = getDefaultAvatarFitterGeometry('female');
      const outCanvasDraws = drawnSlices.filter((d) => d.cw === 400 && d.ch === 900 && d.dh < 30);
      const hipDraws = outCanvasDraws.filter((d) => Math.abs(d.dy / 2 - g.yHip) < 6);
      expect(hipDraws.length).toBeGreaterThanOrEqual(2);
      const minLeftSvg = Math.min(...hipDraws.map((d) => d.dx / 2));
      const maxRightSvg = Math.max(...hipDraws.map((d) => (d.dx + d.dw) / 2));
      // Must cover canonical female hip width [63..137] (~74 SVG units) cleanly
      expect(maxRightSvg - minLeftSvg).toBeGreaterThanOrEqual(76);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  test('bottom garments and dresses render above boots/shoes (z-index > 10) so tall boots show underneath', () => {
    const extractZ = (cls) => {
      const m = String(cls || '').match(/\bz-\[(\d+)\]/);
      return m ? Number(m[1]) : 0;
    };
    const shoesZ = 10;
    expect(extractZ(getBottomTopography({ name: 'Burgundy Midi Skirt' }).classes)).toBeGreaterThan(shoesZ);
    expect(extractZ(getBottomTopography({ name: 'Mini Skirt' }).classes)).toBeGreaterThan(shoesZ);
    expect(extractZ(getBottomTopography({ name: 'Classic Straight Jeans' }).classes)).toBeGreaterThan(shoesZ);
    expect(extractZ(getDressTopography({ name: 'Midi Dress' }).classes)).toBeGreaterThan(shoesZ);
  });

  test('2D male slim-fit bomber jacket stays hip-length and anchors vertical sleeve shoulders below chin height', () => {
    const jacket = {
      category: 'Outerwear',
      sub_category: 'Jacket',
      name: "Fashionable slim fit men's jacket",
    };
    const env = getGarmentAnatomicalEnvelope(jacket, 'outerwear', 'male');
    const g = env.g;
    expect(env.yBot0).toBeLessThanOrEqual(g.yHip);

    const W = 180;
    const H = 200;
    const alpha = new Uint8ClampedArray(W * H);
    for (let y = 0; y < H; y++) {
      const f = y / (H - 1);
      if (f < 0.14) {
        fillRowSpan(alpha, W, H, y, 70, 110);
      } else if (f < 0.28) {
        fillRowSpan(alpha, W, H, y, 22, 158);
      } else {
        fillRowSpan(alpha, W, H, y, 18, 46);
        fillRowSpan(alpha, W, H, y, 56, 124);
        fillRowSpan(alpha, W, H, y, 134, 162);
      }
    }
    const res = detectTopTorsoAndSleeves(alpha, W, H, 0.5);
    expect(res.needsVerticalSleeveRetarget).toBe(true);
    const leftQuads = buildVerticalSleeveRetargetQuads(res.verticalLeftSleeve, -1, g, env.yTop0, 0.95, true);
    // Sleeve cap anchors near shoulder line rather than up at chin height (g.yChin)
    expect(leftQuads[0].dTop0.y).toBeGreaterThan(g.yChin + 8);
    expect(leftQuads[0].dTop0.y).toBeLessThanOrEqual(g.yShoulders);
  });
});
