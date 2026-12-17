import {
  rowRuns,
  resampleAlphaMask,
  isConsistentView,
  classifyGroupView,
  resolveBottomLength,
  analyzeGarmentFit,
} from '@/lib/garmentSilhouette';
import { synthesizeBackFabricData } from '@/lib/fabricPixelSynth';
import { normalizeGarmentRole, inferRoleFromName } from '@/lib/garmentClassifier';
import { resolveShellFit } from '@/lib/anatomicalGarmentGeometry';

/** Paints a synthetic cut-out into a vertex mask of the given grid size. */
function paintMask(nx, ny, painter) {
  const vw = nx + 1;
  const vh = ny + 1;
  const mask = new Uint8Array(vw * vh);
  for (let j = 0; j < vh; j++) {
    for (let i = 0; i < vw; i++) {
      mask[j * vw + i] = painter(i / nx, j / ny) ? 1 : 0;
    }
  }
  return mask;
}

describe('silhouette helpers & view consistency', () => {
  test('rowRuns splits a row into torso + sleeves', () => {
    const nx = 40;
    const ny = 40;
    const mask = paintMask(nx, ny, (u) => (u > 0.1 && u < 0.3) || (u > 0.7 && u < 0.9));
    const runs = rowRuns(mask, nx, 10);
    expect(runs).toHaveLength(2);
  });

  test('resampleAlphaMask follows the alpha channel', () => {
    const w = 64;
    const h = 64;
    const alpha = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 16; x < 48; x++) alpha[y * w + x] = 255;
    const mask = resampleAlphaMask(alpha, w, h, 16, 16);
    const vw = 17;
    expect(mask[8 * vw + 8]).toBe(1);
    expect(mask[8 * vw + 1]).toBe(0);
  });

  test('isConsistentView accepts a matching back photo and rejects a different garment', () => {
    const front = { mean: [120, 120, 125], area: 0.55, aspect: 0.8 };
    expect(isConsistentView(front, { mean: [110, 112, 118], area: 0.58, aspect: 0.78 })).toBe(true);
    expect(isConsistentView(front, { mean: [30, 30, 30], area: 0.55, aspect: 0.8 })).toBe(false);
    expect(isConsistentView(front, { mean: [118, 120, 124], area: 0.1, aspect: 0.8 })).toBe(false);
  });
});

describe('garment slot inference from the item name', () => {
  test('cargo pants mislabeled as a top are still a bottom', () => {
    expect(normalizeGarmentRole('top', 'Top', 'grid-patterned utility cargo pants')).toBe('bottom');
    expect(inferRoleFromName('S-W-G Menswear Men\'s Cargo Pants Summer Spring')).toBe('bottom');
  });

  test('overcoats, dresses and tops keep their slot', () => {
    expect(normalizeGarmentRole('outerwear', 'Outerwear', 'dusty blue wool-blend overcoat')).toBe('outerwear');
    expect(normalizeGarmentRole('top', 'Top', 'Mustard Yellow Kaftan Robe')).toBe('dress');
    expect(normalizeGarmentRole('top', 'Top', 'Cotton T-shirt')).toBe('top');
    expect(normalizeGarmentRole('shoes', 'Footwear', 'Black Leather Boots')).toBe('shoes');
  });

  test('resolveShellFit places pants from waist to hem and long coats below the knee', () => {
    const pants = resolveShellFit({ rawSlot: 'bottom', garmentText: 'cargo pants', isMale: true });
    expect(pants.yTop).toBeGreaterThan(1.0);
    expect(pants.yBottom).toBeLessThan(0.2);
    const coat = resolveShellFit({ rawSlot: 'outerwear', garmentText: 'wool overcoat', isMale: false });
    expect(coat.yBottom).toBeLessThan(0.6);
  });

  test('resolveBottomLength and resolveShellFit respect shorts, bermudas, capris, and cutout aspect ratio', () => {
    // 1. Cargo shorts / knee length
    const cargoShorts = resolveShellFit({
      rawSlot: 'bottom',
      garment: { name: 'Cargo Shorts', length: 'knee_length' },
      garmentText: 'cargo shorts',
      aspect: 0.85,
      isMale: true,
    });
    expect(cargoShorts.lengthType).toBe('bermuda');
    expect(cargoShorts.yBottom).toBeCloseTo(0.48, 2);

    // 2. Running / swim shorts (high aspect ratio)
    const swimShorts = resolveShellFit({
      rawSlot: 'bottom',
      garment: { name: 'Swim Trunks' },
      garmentText: 'swim trunks',
      aspect: 1.1,
      isMale: true,
    });
    expect(swimShorts.lengthType).toBe('shorts');
    expect(swimShorts.yBottom).toBeCloseTo(0.60, 2);

    // 3. Capri / 7/8 pants
    const capri = resolveShellFit({
      rawSlot: 'bottom',
      garment: { name: 'Cropped 7/8 Chinos' },
      garmentText: 'cropped chinos 7/8',
      aspect: 0.65,
      isMale: false,
    });
    expect(capri.lengthType).toBe('capri');
    expect(capri.yBottom).toBeCloseTo(0.28, 2);

    // 4. Hebrew keywords detection (ברמודה / שורטס / עד הברך)
    const hebrewBermuda = resolveBottomLength({
      garmentText: 'מכנסי ברמודה לגבר עד הברך',
      aspect: 0.8,
      isMale: true,
    });
    expect(hebrewBermuda.lengthType).toBe('bermuda');
    expect(hebrewBermuda.yBottom).toBe(0.48);

    // 5. Full pants explicit keywords preserve full ankle length even if aspect is wide/cropped
    const khakiPantsWideAspect = resolveBottomLength({
      garmentText: 'formal khaki pants summer attire',
      aspect: 0.76, // Wide/spread flat-lay photo
      isMale: true,
    });
    expect(khakiPantsWideAspect.lengthType).toBe('full');
    expect(khakiPantsWideAspect.yBottom).toBeCloseTo(0.11, 2);

    const hebrewChinos = resolveBottomLength({
      garmentText: 'מכנסי צ׳ינו אלגנט לגבר',
      aspect: 0.82,
      isMale: true,
    });
    expect(hebrewChinos.lengthType).toBe('full');
    expect(hebrewChinos.yBottom).toBeCloseTo(0.11, 2);
  });
});

describe('back fabric synthesis (synthesizeBackFabricData)', () => {
  test('excludes graphics, prints and zippers while preserving horizontal stripes', () => {
    const w = 100;
    const h = 100;
    const data = new Uint8ClampedArray(w * h * 4);

    // Torso: x from 20 to 80, y from 10 to 90
    // Horizontal stripes: alternating navy [20, 35, 75] and white [240, 240, 245] every 10 rows
    for (let y = 10; y < 90; y++) {
      const isNavy = Math.floor(y / 10) % 2 === 0;
      const r = isNavy ? 20 : 240;
      const g = isNavy ? 35 : 240;
      const b = isNavy ? 75 : 245;
      for (let x = 20; x <= 80; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }

    // Add metallic zipper down center: x in [48..52], y in [15..85]
    for (let y = 15; y < 85; y++) {
      for (let x = 48; x <= 52; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = 180; data[idx + 1] = 180; data[idx + 2] = 190;
      }
    }

    // Add bright yellow chest graphic print: x in [35..65], y in [35..55]
    for (let y = 35; y <= 55; y++) {
      for (let x = 35; x <= 65; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = 255; data[idx + 1] = 210; data[idx + 2] = 20;
      }
    }

    // Synthesize back fabric
    synthesizeBackFabricData(data, w, h);

    // 1. Center zipper in navy stripe row (e.g. y = 25, x = 50) must be restored to navy
    const idxZipNavy = (25 * w + 50) * 4;
    expect(data[idxZipNavy]).toBeCloseTo(20, -1);
    expect(data[idxZipNavy + 1]).toBeCloseTo(35, -1);
    expect(data[idxZipNavy + 2]).toBeCloseTo(75, -1);

    // 2. Center zipper in white stripe row (e.g. y = 75, x = 50) must be restored to white
    const idxZipWhite = (75 * w + 50) * 4;
    expect(data[idxZipWhite]).toBeGreaterThan(200);
    expect(data[idxZipWhite + 1]).toBeGreaterThan(200);
    expect(data[idxZipWhite + 2]).toBeGreaterThan(200);

    // 3. Graphic print area on navy row (y = 45 is in row 40..49, which is navy)
    // Center of graphic (x = 50, y = 45) must NOT be yellow! It must be navy!
    const idxGraphicNavy = (45 * w + 50) * 4;
    expect(data[idxGraphicNavy]).toBeLessThan(60);
    expect(data[idxGraphicNavy + 1]).toBeLessThan(60);
    expect(data[idxGraphicNavy + 2]).toBeCloseTo(75, -1);

    // 4. Graphic print area on white row (y = 52 is in row 50..59, which is white)
    // Center of graphic (x = 50, y = 52) must be white, not yellow!
    const idxGraphicWhite = (52 * w + 50) * 4;
    expect(data[idxGraphicWhite]).toBeGreaterThan(200);
    expect(data[idxGraphicWhite + 1]).toBeGreaterThan(200);
    expect(data[idxGraphicWhite + 2]).toBeGreaterThan(200);
  });

  test('excludes asymmetric breast pockets and preserves plaid pattern', () => {
    const w = 100;
    const h = 100;
    const data = new Uint8ClampedArray(w * h * 4);

    // Plaid pattern across torso: x in 20..80, y in 10..90
    // Red [180, 30, 30] and Green [20, 100, 30] blocks of 12x12 px
    for (let y = 10; y < 90; y++) {
      const yBand = Math.floor(y / 12) % 2;
      for (let x = 20; x <= 80; x++) {
        const xBand = Math.floor((x - 20) / 12) % 2;
        const isRed = (yBand === 0 && xBand === 0) || (yBand === 1 && xBand === 1);
        const idx = (y * w + x) * 4;
        data[idx] = isRed ? 180 : 20;
        data[idx + 1] = isRed ? 30 : 100;
        data[idx + 2] = 30;
        data[idx + 3] = 255;
      }
    }

    // Add a contrasting breast pocket on the right chest: x in [56..70], y in [25..45]
    for (let y = 25; y <= 45; y++) {
      for (let x = 56; x <= 70; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = 230; data[idx + 1] = 230; data[idx + 2] = 230;
      }
    }

    synthesizeBackFabricData(data, w, h);

    // Pocket area at (x=63, y=30): was white [230, 230, 230], must now match the mirrored plaid color!
    const idxPocket = (30 * w + 63) * 4;
    expect(data[idxPocket]).not.toBe(230);
    // At y=30, x=63: mirrored position is xMirror = 20 + 80 - 63 = 37.
    const idxMirror = (30 * w + 37) * 4;
    expect(data[idxPocket]).toBe(data[idxMirror]);
    expect(data[idxPocket + 1]).toBe(data[idxMirror + 1]);
    expect(data[idxPocket + 2]).toBe(data[idxMirror + 2]);
  });

  test('preserves disconnected sleeve runs without injecting torso graphics or bilateral mirroring', () => {
    const w = 100;
    const h = 100;
    const data = new Uint8ClampedArray(w * h * 4);

    // Torso: x in [35..65], y in [20..80], color solid blue [30, 60, 180]
    for (let y = 20; y < 80; y++) {
      for (let x = 35; x <= 65; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = 30; data[idx + 1] = 60; data[idx + 2] = 180; data[idx + 3] = 255;
      }
    }
    // Add bright graphic on torso center: x in [45..55], y in [35..45]
    for (let y = 35; y <= 45; y++) {
      for (let x = 45; x <= 55; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = 255; data[idx + 1] = 255; data[idx + 2] = 0;
      }
    }

    // Disconnected Left sleeve run: x in [5..22], y in [40..75], dark charcoal [40, 40, 42]
    // with a light gray cuff at y in [65..75]: [180, 180, 185]
    for (let y = 40; y <= 75; y++) {
      const isCuff = y >= 65;
      const r = isCuff ? 180 : 40;
      const g = isCuff ? 180 : 40;
      const b = isCuff ? 185 : 42;
      for (let x = 5; x <= 22; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = r; data[idx + 1] = g; data[idx + 2] = b; data[idx + 3] = 255;
      }
    }

    // Disconnected Right sleeve run: x in [78..95], y in [40..75], dark charcoal [40, 40, 42]
    for (let y = 40; y <= 75; y++) {
      for (let x = 78; x <= 95; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = 40; data[idx + 1] = 40; data[idx + 2] = 42; data[idx + 3] = 255;
      }
    }

    synthesizeBackFabricData(data, w, h);

    // 1. Torso center graphic must be synthesized away to blue
    const idxTorso = (40 * w + 50) * 4;
    expect(data[idxTorso]).toBeCloseTo(30, -1);
    expect(data[idxTorso + 1]).toBeCloseTo(60, -1);
    expect(data[idxTorso + 2]).toBeCloseTo(180, -1);

    // 2. Left sleeve cuff must remain 100% pristine light-gray
    const idxLeftCuff = (70 * w + 12) * 4;
    expect(data[idxLeftCuff]).toBe(180);
    expect(data[idxLeftCuff + 1]).toBe(180);
    expect(data[idxLeftCuff + 2]).toBe(185);

    // 3. Right sleeve must NOT have the left sleeve cuff mirrored into it!
    const idxRightSleeve = (70 * w + 85) * 4;
    expect(data[idxRightSleeve]).toBe(40);
    expect(data[idxRightSleeve + 1]).toBe(40);
    expect(data[idxRightSleeve + 2]).toBe(42);
  });
});

describe('garment group views & fit analysis', () => {
  test('classifyGroupView distinguishes back vs side views', () => {
    const frontStats = { mean: [90, 100, 120], area: 0.48, aspect: 0.78, spanRatio: 0.72 };
    const backStats = { mean: [88, 98, 118], area: 0.47, aspect: 0.77, spanRatio: 0.71 };
    const sideStats = { mean: [92, 101, 119], area: 0.25, aspect: 0.41, spanRatio: 0.38 };

    expect(classifyGroupView(frontStats, backStats)).toBe('back');
    expect(classifyGroupView(frontStats, sideStats)).toBe('side');
  });

  test('analyzeGarmentFit resolves slim, loose, and flared draping profiles', () => {
    const fit = resolveShellFit({ rawSlot: 'bottom', garmentText: 'slim blue jeans', isMale: true });
    expect(fit.layerOffset).toBeCloseTo(0.007, 3);

    const slimTop = analyzeGarmentFit({
      garment: { fit: 'slim', fabric_materials: '92% Cotton, 8% Elastane' },
      rawSlot: 'top',
      garmentText: 'fitted rib top',
    });
    expect(slimTop.fit).toBe('slim');
    expect(slimTop.anchorType).toBe('shoulders_neckline');
    expect(slimTop.bodyConformity).toBeGreaterThan(0.8);

    const looseBottom = analyzeGarmentFit({
      garment: { fit: 'loose', fabric_materials: '100% Linen' },
      rawSlot: 'bottom',
      garmentText: 'relaxed linen trousers',
    });
    expect(looseBottom.fit).toBe('loose');
    expect(looseBottom.anchorType).toBe('waistline');
    expect(looseBottom.lateralEase).toBeGreaterThan(slimTop.lateralEase);

    const trench = analyzeGarmentFit({
      garment: { category: 'outerwear' },
      rawSlot: 'outerwear',
      garmentText: 'Classic beige trench coat',
    });
    expect(trench.fit).toBe('flared');
    expect(trench.anchorType).toBe('shoulders_neckline');
    expect(trench.flareRate).toBeGreaterThan(0.1);
  });
});
