import * as THREE from 'three';
import { createRealisticTopGeometry } from '@/lib/garmentBuilder3D';

jest.mock('@react-three/fiber', () => ({
  Canvas: () => null,
  useThree: () => ({ camera: { position: { set: jest.fn() } } }),
  useFrame: () => {},
}));

jest.mock('@react-three/drei', () => ({
  useGLTF: Object.assign(() => ({ scene: null }), { preload: jest.fn() }),
}));

jest.mock('three-stdlib', () => ({
  mergeBufferGeometries: (g) => g?.[0] || null,
  mergeVertices: (g) => g,
}));

jest.mock('@/lib/avatarMorphField', () => ({
  buildAvatarMorphField: () => null,
  applyAvatarMorphsToGeometry: (g) => g,
}));

jest.mock('@/components/AvatarMesh3D', () => ({
  MALE_GLB_URL: '/models/avatar_male.glb',
  FEMALE_GLB_URL: '/models/avatar_female.glb',
}));

jest.mock('@/lib/footwearFitting', () => ({
  resolveFootwearSpec: () => null,
  createHeelGeometry: () => null,
  createFootwearHardwareGeometry: () => null,
  poseGeometry: (g) => g,
}));

jest.mock('@/lib/footwearBuilder3D', () => ({
  extractShoePhotoLayout: () => ({ mode: 'side', toeLeft: true, boxes: null, box: null }),
  createRealisticFootwearGeometry: () => null,
  normalizeFlatFootwearSpec: (s) => s,
}));

jest.mock('@/lib/garmentTemplatesCatalog', () => ({
  resolveGarmentTemplate: () => 'top_tshirt',
  getTemplateGlbUrl: () => '/models/templates/male/top_tshirt.glb',
  AVAILABLE_TEMPLATES: {},
  isHoodedGarment: () => false,
}));

import { synthesizeBackFabricData } from '@/lib/garmentSilhouette';

import {
  fillTransparentCanvasMargins,
  stripOpaqueBrightStudioHalos,
  healCutoutDetailNotches,
  extractTopPhotoUvLayout,
  detectFrontPlacketCenter,
  extractSeamlessFabricTile,
  resolveFabricTileInfo,
  remapTopTshirtSleeveUvs,
  detectSleeveStyle,
  resolveShellFit,
} from '@/components/GarmentMesh3D';

function buildParametricTshirtPosUv(isMale) {
  const geo = createRealisticTopGeometry({
    isMale,
    isOuterwear: false,
    hasSleeves: true,
    sleeveFactor: 0.48,
    garmentText: 'Graphic T-Shirt Short Sleeve Tee',
  });
  return {
    posAttr: geo.attributes.position,
    uvAttr: geo.attributes.uv,
    geo,
  };
}

function buildSyntheticFlatLayTshirt(w = 160, h = 160) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const setPx = (x, y, r, g, b, a = 255) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const o = (y * w + x) * 4;
    rgba[o] = r;
    rgba[o + 1] = g;
    rgba[o + 2] = b;
    rgba[o + 3] = a;
  };

  // Torso rectangle: x in [36..124], y in [10..150] -> black fabric (28,28,30)
  for (let y = 10; y <= 150; y++) {
    for (let x = 36; x <= 124; x++) {
      setPx(x, y, 28, 28, 30, 255);
    }
  }
  // White chest logo patch (simulates small Adidas chest logo): x in [92..102], y in [42..50]
  for (let y = 42; y <= 50; y++) {
    for (let x = 92; x <= 102; x++) {
      setPx(x, y, 248, 248, 250, 255);
    }
  }
  // Left sleeve wing: x from 36 down to 6, sloping down by +0.9 px per col, span ~ 34 -> 18 px
  for (let x = 6; x <= 36; x++) {
    const t = (36 - x) / 30;
    const yTop = Math.round(14 + t * 28);
    const span = Math.round(34 - t * 14);
    for (let dy = 0; dy <= span; dy++) {
      const y = yTop + dy;
      if (dy >= 3 && dy <= 7) {
        // White Adidas shoulder stripes (after 3px black outer piping)
        setPx(x, y, 252, 252, 254, 255);
      } else {
        setPx(x, y, 26, 26, 28, 255);
      }
    }
  }
  // Right sleeve wing: x from 124 to 154
  for (let x = 124; x <= 154; x++) {
    const t = (x - 124) / 30;
    const yTop = Math.round(14 + t * 28);
    const span = Math.round(34 - t * 14);
    for (let dy = 0; dy <= span; dy++) {
      const y = yTop + dy;
      if (dy >= 3 && dy <= 7) {
        setPx(x, y, 252, 252, 254, 255);
      } else {
        setPx(x, y, 26, 26, 28, 255);
      }
    }
  }
  return rgba;
}

describe('3D Garment Surface Details & T-Shirt Sleeve UV Preservation', () => {
  test('healCutoutDetailNotches heals rembg white stripe bites and strips semi-alpha studio halo without erasing opaque stripes', () => {
    const w = 160;
    const h = 160;
    const rgba = buildSyntheticFlatLayTshirt(w, h);

    // Simulate rembg punching low-alpha transparency through left sleeve white stripe at x=10..20
    for (let x = 10; x <= 20; x++) {
      const t = (36 - x) / 30;
      const yTop = Math.round(14 + t * 28);
      for (let dy = 4; dy <= 6; dy++) {
        rgba[((yTop + dy) * w + x) * 4 + 3] = 16;
      }
    }
    // Add 1px semi-transparent studio white halo directly outside torso hem (y=151)
    for (let x = 40; x <= 120; x++) {
      const o = (151 * w + x) * 4;
      rgba[o] = 240;
      rgba[o + 1] = 240;
      rgba[o + 2] = 240;
      rgba[o + 3] = 110;
    }

    healCutoutDetailNotches(rgba, w, h);

    // Left sleeve stripe should be healed back to opaque (>= 240)
    const testT = (36 - 15) / 30;
    const testY = Math.round(14 + testT * 28) + 5;
    expect(rgba[(testY * w + 15) * 4 + 3]).toBeGreaterThanOrEqual(240);
    // Exterior white AA halo outside dark hem should be stripped to 0
    expect(rgba[(151 * w + 80) * 4 + 3]).toBe(0);
    // Opaque chest logo must stay fully intact
    expect(rgba[(46 * w + 96) * 4 + 3]).toBe(255);
    expect(rgba[(46 * w + 96) * 4]).toBe(248);

    // Symmetric alpha=0 [0,0,0,0] cutout stripe slot recovery:
    // If left sleeve stripe pixels were completely wiped to [0,0,0,0] while right sleeve retains white stripes,
    // healCutoutDetailNotches recovers the white stripe pixels from symmetric mirror matching.
    const rgbaZeroed = buildSyntheticFlatLayTshirt(w, h);
    for (let x = 8; x <= 32; x++) {
      const t = (36 - x) / 30;
      const yTop = Math.round(14 + t * 28);
      for (let dy = 3; dy <= 7; dy++) {
        const o = ((yTop + dy) * w + x) * 4;
        rgbaZeroed[o] = 0;
        rgbaZeroed[o + 1] = 0;
        rgbaZeroed[o + 2] = 0;
        rgbaZeroed[o + 3] = 0;
      }
    }
    healCutoutDetailNotches(rgbaZeroed, w, h);
    const healedZeroO = (testY * w + 15) * 4;
    expect(rgbaZeroed[healedZeroO + 3]).toBeGreaterThanOrEqual(240);
    expect(rgbaZeroed[healedZeroO]).toBeGreaterThan(200);
  });

  test('fillTransparentCanvasMargins preserves white chest logos and white sleeve stripes on dark garments', () => {
    const w = 160;
    const h = 160;
    const rgba = buildSyntheticFlatLayTshirt(w, h);

    // Also place a tiny alpha=0 pinhole adjacent to the chest logo (previously triggered the 28-pass logo eraser!)
    rgba[(46 * w + 91) * 4 + 3] = 0;

    let writtenData = null;
    const fakeCanvas = {
      width: w,
      height: h,
      getContext: () => ({
        getImageData: () => ({ data: rgba }),
        putImageData: (imgData) => {
          writtenData = imgData.data;
        },
      }),
    };

    fillTransparentCanvasMargins(fakeCanvas, '#1c1c1e', false);
    expect(writtenData).not.toBeNull();

    // Chest logo pixel must stay white (> 230), never painted black!
    const chestLogoO = (46 * w + 96) * 4;
    expect(writtenData[chestLogoO]).toBeGreaterThan(230);
    expect(writtenData[chestLogoO + 1]).toBeGreaterThan(230);
    expect(writtenData[chestLogoO + 2]).toBeGreaterThan(230);

    // Left & right sleeve stripe pixels must stay white (> 230)!
    const leftStripeT = (36 - 20) / 30;
    const leftStripeY = Math.round(14 + leftStripeT * 28) + 5;
    expect(writtenData[(leftStripeY * w + 20) * 4]).toBeGreaterThan(230);
    const rightStripeY = Math.round(14 + ((140 - 124) / 30) * 28) + 5;
    expect(writtenData[(rightStripeY * w + 140) * 4]).toBeGreaterThan(230);

    // Transparent outer margin corner (0,0) should be filled with dark core fabric color (< 50), not white!
    expect(writtenData[0]).toBeLessThan(50);
  });

  test('extractTopPhotoUvLayout & remapTopTshirtSleeveUvs map sleeve stripes cleanly on both male and female parametric tees without altering chest logo UVs', () => {
    const w = 160;
    const h = 160;
    const rgba = buildSyntheticFlatLayTshirt(w, h);
    const layout = extractTopPhotoUvLayout(rgba, w, h);

    expect(layout).not.toBeNull();
    expect(layout.left).not.toBeNull();
    expect(layout.right).not.toBeNull();
    expect(layout.left.u).toHaveLength(33);
    expect(layout.right.vTop[0]).toBeGreaterThan(layout.right.vBot[0]);
    expect(layout.right.vTop[16]).toBeGreaterThan(layout.right.vTop[32]);

    for (const isMale of [true, false]) {
      const { posAttr, uvAttr, geo } = buildParametricTshirtPosUv(isMale);
      const origChestUvs = [];
      for (let i = 0; i < posAttr.count; i++) {
        if (Math.abs(posAttr.getX(i)) < 0.11 && posAttr.getZ(i) > 0.04) {
          origChestUvs.push({ i, u: uvAttr.getX(i), v: uvAttr.getY(i) });
        }
      }
      expect(origChestUvs.length).toBeGreaterThan(20);

      expect(layout.left.hasBand).toBe(true);
      expect(layout.right.hasBand).toBe(true);
      const remapped = remapTopTshirtSleeveUvs(posAttr, uvAttr, layout, geo);
      expect(remapped).toBe(true);
      const finalPos = geo.attributes.position;
      const finalUv = geo.attributes.uv;

      // 1. Torso/chest logo UVs remain completely intact
      for (const sample of origChestUvs) {
        expect(finalUv.getX(sample.i)).toBeCloseTo(sample.u, 6);
        expect(finalUv.getY(sample.i)).toBeCloseTo(sample.v, 6);
      }

      // 2. Sleeve outer vertices map onto sleeve wings
      let checkedSleeveVerts = 0;
      for (let i = 0; i < finalPos.count; i++) {
        const x = finalPos.getX(i);
        const y = finalPos.getY(i);
        const z = finalPos.getZ(i);
        if (x > 0.20 && y > 1.24 && Math.abs(z) < 0.08) {
          const u = finalUv.getX(i);
          const v = finalUv.getY(i);
          expect(u).toBeGreaterThanOrEqual(layout.uTorsoR - 0.12);
          expect(u).toBeLessThanOrEqual(0.99);
          expect(v).toBeGreaterThan(0.20);
          checkedSleeveVerts++;
        }
      }
      expect(checkedSleeveVerts).toBeGreaterThan(0);
    }
  });

  test('extractTopPhotoUvLayout isolates central trunk on asymmetric long-sleeve jackets and fillTransparentCanvasMargins fills underarm gaps without dot/stripe artifacts', () => {
    const w = 160;
    const h = 160;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const setPx = (x, y, r, g, b, a = 255) => {
      if (x < 0 || x >= w || y < 0 || y >= h) return;
      const o = (y * w + x) * 4;
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = a;
    };

    // Blazer trunk: x in [58..118], y in [16..146] -> dark navy (20, 32, 68)
    for (let y = 16; y <= 146; y++) {
      for (let x = 58; x <= 118; x++) {
        setPx(x, y, 20, 32, 68, 255);
      }
    }
    // Outstretched left sleeve down to y=112, leaving clear underarm bay between sleeve and trunk x=58
    for (let y = 26; y <= 112; y++) {
      const t = (y - 26) / 86;
      const x1 = Math.round(58 - t * 22);
      const x0 = Math.max(4, x1 - 24);
      for (let x = x0; x <= x1; x++) {
        setPx(x, y, 18, 28, 60, 255);
      }
    }
    // Bent right sleeve alongside hip down to y=128 with elbow gap at x=119..128
    for (let y = 32; y <= 128; y++) {
      const x0 = y < 50 ? 118 : 129;
      const x1 = 148;
      for (let x = x0; x <= x1; x++) {
        setPx(x, y, 22, 36, 74, 255);
      }
    }
    // Simulate a 2px bluish-white studio anti-aliasing fringe on both walls of the underarm bay
    for (let y = 60; y <= 104; y++) {
      const t = (y - 26) / 86;
      const sleeveR = Math.round(58 - t * 22);
      setPx(sleeveR, y, 165, 178, 205, 255);
      setPx(58, y, 168, 180, 208, 255);
    }

    const layout = extractTopPhotoUvLayout(rgba, w, h);
    expect(layout).not.toBeNull();
    // uTorsoL/R stay anchored to the blazer trunk (~0.36..0.74), NOT pulled out to sleeves (~0.06..0.92)
    expect(layout.uTorsoL).toBeGreaterThanOrEqual(0.34);
    expect(layout.uTorsoR).toBeLessThanOrEqual(0.76);

    let writtenData = null;
    const fakeCanvas = {
      width: w,
      height: h,
      getContext: () => ({
        getImageData: () => ({ data: rgba }),
        putImageData: (imgData) => {
          writtenData = imgData.data;
        },
      }),
    };
    fillTransparentCanvasMargins(fakeCanvas, '#142044', false);
    expect(writtenData).not.toBeNull();

    // Check inside the filled underarm bay (y=82, x between left sleeve & trunk):
    // must be smooth dark navy with zero bright halo leak or alternating even/odd column dots
    for (let x = 45; x <= 55; x++) {
      const o = (82 * w + x) * 4;
      const lum = 0.299 * writtenData[o] + 0.587 * writtenData[o + 1] + 0.114 * writtenData[o + 2];
      expect(lum).toBeLessThan(65);
      if (x < 55) {
        const oNext = (82 * w + (x + 1)) * 4;
        const lumNext = 0.299 * writtenData[oNext] + 0.587 * writtenData[oNext + 1] + 0.114 * writtenData[oNext + 2];
        expect(Math.abs(lumNext - lum)).toBeLessThan(8);
      }
    }
  });

  test('detectSleeveStyle & resolveShellFit honor garment_anatomy and keep long narrow Kurtas/Robes sleeved at knee/below-knee lengths', () => {
    const kurtaSleeve = detectSleeveStyle({
      garmentText: 'Navy Blue Embroidered Kurta',
      rawSlot: 'top',
      aspect: 0.52,
    });
    expect(kurtaSleeve.type).toBe('long');
    expect(kurtaSleeve.factor).toBeCloseTo(1.0, 2);

    const kurtaFit = resolveShellFit({
      rawSlot: 'top',
      garmentText: 'Navy Blue Embroidered Kurta',
      isMale: true,
      hasBottom: true,
      aspect: 0.52,
    });
    expect(kurtaFit.yBottom).toBeCloseTo(0.50, 2);
    expect(kurtaFit.isTucked).toBe(false);

    const robeFit = resolveShellFit({
      rawSlot: 'outerwear',
      garmentText: 'Plush Cotton Bath Robe',
      isMale: false,
      aspect: 0.55,
      garment: { garment_anatomy: { hem_landmark: 'below_knee', sleeve_length: 'three_quarter' } },
    });
    expect(robeFit.yBottom).toBeCloseTo(0.36, 2);
    expect(detectSleeveStyle({
      garmentText: 'Plush Cotton Bath Robe',
      rawSlot: 'outerwear',
      aspect: 0.55,
      garment: { garment_anatomy: { sleeve_length: 'three_quarter' } },
    }).type).toBe('three_quarter');
  });

  test('detectSleeveStyle & extractTopPhotoUvLayout classify Hebrew Sherwani (שרוואני כחול) as long-sleeved and isolate high hanging-sleeve trunks', () => {
    const sherwaniSleeve = detectSleeveStyle({
      garmentText: 'שרוואני כחול',
      rawSlot: 'dress',
      aspect: 0.48,
    });
    expect(sherwaniSleeve.type).toBe('long');
    expect(sherwaniSleeve.factor).toBeCloseTo(1.0, 2);

    const w = 120;
    const h = 240;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const fillRect = (x0, x1, y0, y1) => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const o = (y * w + x) * 4;
          rgba[o] = 20; rgba[o + 1] = 45; rgba[o + 2] = 110; rgba[o + 3] = 255;
        }
      }
    };
    // Shoulders
    fillRect(34, 86, 10, 48);
    // Hanging sleeves separating from y=0.28..0.62 (67..149)
    fillRect(10, 26, 48, 149);
    fillRect(94, 110, 48, 149);
    // Tall straight central trunk down to knee (10..228)
    fillRect(34, 86, 48, 228);

    const layout = extractTopPhotoUvLayout(rgba, w, h);
    expect(layout).not.toBeNull();
    expect(layout.uTorsoL).toBeGreaterThanOrEqual(0.26);
    expect(layout.uTorsoL).toBeLessThanOrEqual(0.32);
    expect(layout.uTorsoR).toBeGreaterThanOrEqual(0.68);
    expect(layout.uTorsoR).toBeLessThanOrEqual(0.75);
  });

  test('detectFrontPlacketCenter & extractTopPhotoUvLayout center off-center button plackets and resist merged sleeves & polka dots', () => {
    const w = 240;
    const h = 320;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const setPx = (x, y, r, g, b, a = 255) => {
      if (x < 0 || x >= w || y < 0 || y >= h) return;
      const o = (y * w + x) * 4;
      rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = a;
    };
    const drawDiamondBrocade = (x, y) => {
      const p = 14;
      const dx = Math.abs((x % p) - p / 2);
      const dy = Math.abs((y % p) - p / 2);
      const onDiamond = Math.abs(dx + dy - p / 2) <= 1.3;
      if (onDiamond) setPx(x, y, 88, 138, 212, 255);
      else setPx(x, y, 18, 38, 92, 255);
    };

    // Trunk [62..178] (midpoint = 120 = 0.50), with left hanging sleeve merged near upper-mid [20..62]
    // and detached right hanging sleeve [190..220], lower straight skirt [62..178] from y=210..308.
    for (let y = 16; y <= 308; y++) {
      for (let x = 62; x <= 178; x++) drawDiamondBrocade(x, y);
    }
    // Left hanging sleeve touching trunk (merged 2-run rows from y=70..195)
    for (let y = 30; y <= 195; y++) {
      for (let x = 22; x <= 62; x++) drawDiamondBrocade(x, y);
    }
    // Right hanging sleeve separated by underarm gap [179..191]
    for (let y = 30; y <= 195; y++) {
      for (let x = 192; x <= 220; x++) drawDiamondBrocade(x, y);
    }

    // 6 bright white circular front buttons shifted RIGHT of silhouette midpoint at x = 134 (u = 0.5583)
    const btnX = 134;
    for (const btnY of [58, 92, 126, 160, 194, 228]) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          if (dx * dx + dy * dy <= 16) setPx(btnX + dx, btnY + dy, 244, 246, 250, 255);
        }
      }
    }
    // Dark breast pocket on upper-right chest (must NOT confuse button detector)
    for (let y = 70; y <= 84; y++) {
      for (let x = 152; x <= 168; x++) setPx(x, y, 8, 12, 20, 255);
    }

    const layout = extractTopPhotoUvLayout(rgba, w, h);
    expect(layout).not.toBeNull();
    // Lower-hem disambiguation keeps uTorsoL near the true trunk (~0.26), not pulled out to merged left sleeve (0.09)
    expect(layout.uTorsoL).toBeGreaterThanOrEqual(0.23);
    expect(layout.uTorsoR).toBeLessThanOrEqual(0.77);
    // Button placket detector locks dead-center onto x=134 (u=0.5583)
    expect(layout.placketDetected).toBe(true);
    expect(layout.uTorsoCenter).toBeCloseTo(btnX / w, 2);
    expect(layout.uTorsoHalf).toBeGreaterThanOrEqual(0.12);
    // Inset front-face span stays cleanly inside outer trunk borders (keeps outer-edge cuff/stripe artifacts off Group 0)
    expect(layout.uTorsoCenter - layout.uTorsoHalf).toBeGreaterThanOrEqual(layout.uTorsoL + 0.02);
    expect(layout.uTorsoCenter + layout.uTorsoHalf).toBeLessThanOrEqual(layout.uTorsoR - 0.02);

    // Double-breasted guard: two symmetric button columns at x=98 and x=142 -> midpoint x=120 (u=0.50)
    const dbRgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 16; y <= 300; y++) {
      for (let x = 60; x <= 180; x++) {
        const o = (y * w + x) * 4;
        dbRgba[o] = 24; dbRgba[o + 1] = 36; dbRgba[o + 2] = 72; dbRgba[o + 3] = 255;
      }
    }
    for (const bx of [98, 142]) {
      for (const by of [72, 118, 164, 210]) {
        for (let dy = -3; dy <= 3; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            const o = ((by + dy) * w + (bx + dx)) * 4;
            dbRgba[o] = 242; dbRgba[o + 1] = 242; dbRgba[o + 2] = 246; dbRgba[o + 3] = 255;
          }
        }
      }
    }
    const dbPlacket = detectFrontPlacketCenter(dbRgba, w, h, 0.25, 0.75);
    expect(dbPlacket).not.toBeNull();
    expect(dbPlacket.doubleBreasted).toBe(true);
    expect(dbPlacket.uCenter).toBeCloseTo(0.50, 2);

    // Polka-dot guard: 5 vertical columns of white dots across trunk must NOT falsely trigger placket detection
    const dotRgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 16; y <= 300; y++) {
      for (let x = 60; x <= 180; x++) {
        const o = (y * w + x) * 4;
        dotRgba[o] = 24; dotRgba[o + 1] = 36; dotRgba[o + 2] = 72; dotRgba[o + 3] = 255;
      }
    }
    for (const bx of [76, 98, 120, 142, 164]) {
      for (const by of [60, 100, 140, 180, 220]) {
        for (let dy = -3; dy <= 3; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            const o = ((by + dy) * w + (bx + dx)) * 4;
            dotRgba[o] = 242; dotRgba[o + 1] = 242; dotRgba[o + 2] = 246; dotRgba[o + 3] = 255;
          }
        }
      }
    }
    expect(detectFrontPlacketCenter(dotRgba, w, h, 0.25, 0.75)).toBeNull();
  });

  test('extractSeamlessFabricTile, synthesizeBackFabricData, and fillTransparentCanvasMargins preserve crisp diamond brocade while eliminating buttons, dark pockets, and right-side white-stripe edge artifacts', () => {
    const w = 240;
    const h = 320;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const setPx = (x, y, r, g, b, a = 255) => {
      if (x < 0 || x >= w || y < 0 || y >= h) return;
      const o = (y * w + x) * 4;
      rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = a;
    };
    const drawDiamond = (x, y) => {
      const p = 14;
      const dx = Math.abs((x % p) - p / 2);
      const dy = Math.abs((y % p) - p / 2);
      const onDiamond = Math.abs(dx + dy - p / 2) <= 1.3;
      if (onDiamond) setPx(x, y, 88, 138, 212, 255);
      else setPx(x, y, 18, 38, 92, 255);
    };

    // Trunk [60..180] + sleeves [16..46] & [194..224]
    for (let y = 16; y <= 308; y++) {
      for (let x = 60; x <= 180; x++) drawDiamond(x, y);
    }
    for (let y = 30; y <= 190; y++) {
      for (let x = 16; x <= 46; x++) drawDiamond(x, y);
      for (let x = 194; x <= 224; x++) drawDiamond(x, y);
    }
    // 6 white center buttons at x = 120
    for (const btnY of [58, 92, 126, 160, 194, 228]) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          if (dx * dx + dy * dy <= 16) setPx(120 + dx, btnY + dy, 245, 247, 252, 255);
        }
      }
    }
    // Dark chest pocket at [142..172] x [72..92] matching real Sherwani dark navy/black pocket [12, 16, 28]
    for (let y = 72; y <= 92; y++) {
      for (let x = 142; x <= 172; x++) setPx(x, y, 12, 16, 28, 255);
    }
    // Foreign right-side dark patch with horizontal white stripe at [168..180] x [215..238] (Issue #8)
    for (let y = 215; y <= 238; y++) {
      for (let x = 168; x <= 180; x++) {
        const isStripe = y >= 225 && y <= 228;
        setPx(x, y, isStripe ? 248 : 8, isStripe ? 248 : 10, isStripe ? 250 : 16, 255);
      }
    }

    const layout = extractTopPhotoUvLayout(rgba, w, h);
    expect(layout).not.toBeNull();

    const tile = extractSeamlessFabricTile(rgba, w, h, { topUvLayout: layout, dominantColor: '#19326e' });
    expect(tile).not.toBeNull();
    expect(tile.width).toBeGreaterThanOrEqual(14);
    expect(tile.height).toBeGreaterThanOrEqual(14);
    expect(tile.isPatterned).toBe(true);
    expect(tile.hasUniformFabric).toBe(true);
    expect(tile.tileU).toBeCloseTo(tile.width / w, 4);
    expect(tile.tileV).toBeCloseTo(tile.height / h, 4);

    // 1. Tile preserves diamond brocade contrast (both navy and light-blue diamond pixels present)
    //    while excluding ALL white button/stripe pixels and ALL black pocket pixels!
    let navyPx = 0;
    let diamondPx = 0;
    let maxLum = 0;
    let minLum = 255;
    for (let p = 0; p < tile.width * tile.height; p++) {
      const o = p * 4;
      const lum = 0.299 * tile.data[o] + 0.587 * tile.data[o + 1] + 0.114 * tile.data[o + 2];
      if (lum > maxLum) maxLum = lum;
      if (lum < minLum) minLum = lum;
      if (lum < 58) navyPx++;
      if (lum > 105) diamondPx++;
    }
    expect(navyPx).toBeGreaterThan(20);
    expect(diamondPx).toBeGreaterThan(20);
    expect(maxLum).toBeLessThan(195); // Zero white buttons or white edge stripes!
    expect(minLum).toBeGreaterThan(18); // Zero black pocket / dark foreign box!

    // 2. Seamless wrap continuity across horizontal & vertical tile borders
    let seamDiffX = 0;
    for (let y = 0; y < tile.height; y++) {
      const oL = (y * tile.width) * 4;
      const oR = (y * tile.width + tile.width - 1) * 4;
      seamDiffX += Math.abs(tile.data[oL] - tile.data[oR]) + Math.abs(tile.data[oL + 1] - tile.data[oR + 1]) + Math.abs(tile.data[oL + 2] - tile.data[oR + 2]);
    }
    expect(seamDiffX / (tile.height * 3)).toBeLessThan(28);

    // 3. resolveFabricTileInfo enables isotropic tiling on Sherwani sleeves/sides,
    //    but disables sleeve tiling on striped Adidas T-shirts (hasBand = true)
    const sherwaniTileInfo = resolveFabricTileInfo({
      fabricTileMeta: { tileU: tile.tileU, tileV: tile.tileV, hasUniformFabric: tile.hasUniformFabric, isPatterned: tile.isPatterned },
      topUvLayout: layout,
      shellFit: { yTop: 1.515, yBottom: 0.50 },
      isMale: true,
      rawSlot: 'dress',
    });
    expect(sherwaniTileInfo.enabled).toBe(true);
    expect(sherwaniTileInfo.applyToSides).toBe(true);
    expect(sherwaniTileInfo.applyToSleeves).toBe(true);

    const adidasTileInfo = resolveFabricTileInfo({
      fabricTileMeta: { tileU: tile.tileU, tileV: tile.tileV, hasUniformFabric: true, isPatterned: false },
      topUvLayout: { ...layout, left: { hasBand: true }, right: { hasBand: true } },
      shellFit: { yTop: 1.515, yBottom: 0.96 },
      isMale: true,
      rawSlot: 'top',
    });
    expect(adidasTileInfo.applyToSleeves).toBe(false);

    // 4. Back synthesis with fabricTile strips white center buttons, dark chest pocket, AND right-side white-stripe patch
    const backData = new Uint8ClampedArray(rgba);
    synthesizeBackFabricData(backData, w, h, tile);
    // White button at (120, 126) removed
    const btnO = (126 * w + 120) * 4;
    expect(0.299 * backData[btnO] + 0.587 * backData[btnO + 1] + 0.114 * backData[btnO + 2]).toBeLessThan(165);
    // Dark chest pocket at (156, 79) removed (restored to blue brocade, not near-black)
    const pktO = (79 * w + 156) * 4;
    expect(backData[pktO + 2]).toBeGreaterThan(60);
    // Foreign right-side white stripe at (174, 226) removed
    const strO = (226 * w + 174) * 4;
    expect(0.299 * backData[strO] + 0.587 * backData[strO + 1] + 0.114 * backData[strO + 2]).toBeLessThan(165);

    // 5. fillTransparentCanvasMargins with fabricTile fills underarm bay with crisp patterned brocade (not flat streaks)
    const marginCopy = new Uint8ClampedArray(rgba);
    let writtenMargin = null;
    const fakeCanvas = {
      width: w,
      height: h,
      getContext: () => ({
        getImageData: () => ({ data: marginCopy }),
        putImageData: (imgData) => { writtenMargin = imgData.data; },
      }),
    };
    fillTransparentCanvasMargins(fakeCanvas, '#19326e', true, tile);
    expect(writtenMargin).not.toBeNull();
    let bayBright = 0;
    let bayDark = 0;
    for (let y = 90; y <= 140; y++) {
      for (let x = 48; x <= 58; x++) {
        const o = (y * w + x) * 4;
        const lum = 0.299 * writtenMargin[o] + 0.587 * writtenMargin[o + 1] + 0.114 * writtenMargin[o + 2];
        if (lum > 100) bayBright++;
        if (lum < 58) bayDark++;
      }
    }
    expect(bayBright).toBeGreaterThan(15);
    expect(bayDark).toBeGreaterThan(30);
  });

  test('color-blocked raglan track sweatshirt preserves jet-black sleeves, twin white stripes, bottom-right logo, and spotless grey back without black square', () => {
    const w = 240;
    const h = 180;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const setPx = (x, y, r, g, b, a = 255) => {
      if (x < 0 || x >= w || y < 0 || y >= h) return;
      const o = (y * w + x) * 4;
      rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = a;
    };

    // Charcoal-grey torso [64..176] x [14..166]
    for (let y = 14; y <= 166; y++) {
      for (let x = 64; x <= 176; x++) {
        setPx(x, y, 82, 80, 78, 255);
      }
    }
    // Black ribbed bottom hem [64..176] x [156..166]
    for (let y = 156; y <= 166; y++) {
      for (let x = 64; x <= 176; x++) {
        setPx(x, y, 14, 14, 15, 255);
      }
    }
    // Diagonal black raglan shoulders + spread A-pose jet-black sleeves
    for (let y = 18; y <= 158; y++) {
      const t = (y - 18) / 140;
      const lx0 = Math.round(52 - t * 42);
      const lx1 = y < 80 ? Math.round(92 - ((y - 18) / 62) * 28) : Math.round(lx0 + 26);
      for (let x = lx0; x <= lx1; x++) setPx(x, y, 14, 14, 15, 255);

      const rx1 = Math.round(188 + t * 42);
      const rx0 = y < 80 ? Math.round(148 + ((y - 18) / 62) * 28) : Math.round(rx1 - 26);
      for (let x = rx0; x <= rx1; x++) setPx(x, y, 14, 14, 15, 255);
    }
    // Two crisp white upper-arm stripes on BOTH sleeves (3px thick each, y ~ 34..48)
    for (let y = 34; y <= 48; y++) {
      const isStripe = (y >= 35 && y <= 37) || (y >= 42 && y <= 44);
      if (!isStripe) continue;
      for (let x = 36; x <= 74; x++) {
        const o = (y * w + x) * 4;
        if (rgba[o + 3] >= 200 && rgba[o] < 30) setPx(x, y, 246, 246, 248, 255);
      }
      for (let x = 166; x <= 204; x++) {
        const o = (y * w + x) * 4;
        if (rgba[o + 3] >= 200 && rgba[o] < 30) setPx(x, y, 246, 246, 248, 255);
      }
    }
    // Center dark zipper track x=119..121
    for (let y = 16; y <= 164; y++) {
      for (let x = 119; x <= 121; x++) setPx(x, y, 24, 24, 26, 255);
    }
    // Red V-chevron chest piping across torso (y = 48..60)
    for (let x = 76; x <= 164; x++) {
      const distMid = Math.abs(x - 120);
      const yPiping = Math.round(62 - distMid * 0.28);
      for (let dy = -1; dy <= 1; dy++) setPx(x, yPiping + dy, 168, 26, 36, 255);
    }
    // Bottom-right red/white crest logo at x=[158..168], y=[140..150] (u ~ 0.68, near right trunk edge 0.73)
    for (let y = 140; y <= 150; y++) {
      for (let x = 158; x <= 168; x++) {
        const isCenter = x >= 161 && x <= 165 && y >= 143 && y <= 147;
        setPx(x, y, isCenter ? 245 : 190, isCenter ? 245 : 32, isCenter ? 245 : 44, 255);
      }
    }

    // 1. Layout detection: color-blocked sleeves, upper-arm stripes, spread-sleeve (NOT hanging), logo preserved!
    const layout = extractTopPhotoUvLayout(rgba, w, h);
    expect(layout).not.toBeNull();
    expect(layout.isColorBlockedSleeves).toBe(true);
    expect(layout.hasSleeveDetail).toBe(true);
    expect(layout.hasHangingSleeves).toBe(false);
    expect(layout.left?.trace?.u).toHaveLength(33);
    expect(layout.right?.trace?.u).toHaveLength(33);
    // Front torso UV half-span reaches bottom-right crest logo (~u=0.68..0.70)
    expect(layout.uTorsoCenter + layout.uTorsoHalf).toBeGreaterThanOrEqual(168 / w - 0.01);

    // 2. Sleeve trace hits jet-black sleeves AND crisp white upper-arm stripes without entering grey torso
    let upperWhiteHits = 0;
    let lowerBlackHits = 0;
    for (const wing of [layout.left, layout.right]) {
      for (let k = 1; k < 32; k++) {
        const sx = Math.round(wing.trace.u[k] * (w - 1));
        const sy = Math.round((1 - wing.trace.v[k]) * (h - 1));
        const o = (sy * w + sx) * 4;
        const lum = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
        if (k <= 14 && lum >= 180) upperWhiteHits++;
        if (k >= 16 && lum <= 35) lowerBlackHits++;
      }
    }
    expect(upperWhiteHits).toBeGreaterThanOrEqual(2);
    expect(lowerBlackHits).toBeGreaterThanOrEqual(20);

    // 3. Fabric tile picks clean charcoal-grey torso cloth (zero crimson red piping, zero black raglan)
    const tile = extractSeamlessFabricTile(rgba, w, h, { topUvLayout: layout, dominantColor: '#3a3938' });
    expect(tile).not.toBeNull();
    expect(tile.meanRgb[0]).toBeGreaterThan(60);
    expect(tile.meanRgb[0] - tile.meanRgb[1]).toBeLessThan(15);

    // 4. resolveFabricTileInfo disables sleeve & side tiling on solid color-blocked raglan sweatshirt
    const tileInfo = resolveFabricTileInfo({
      fabricTileMeta: { tileU: tile.tileU, tileV: tile.tileV, hasUniformFabric: tile.hasUniformFabric, isPatterned: tile.isPatterned },
      topUvLayout: layout,
      shellFit: { yTop: 1.515, yBottom: 0.90 },
      isMale: true,
      rawSlot: 'outerwear',
    });
    expect(tileInfo.applyToSleeves).toBe(false);
    expect(tileInfo.applyToSides).toBe(false);

    // 5. fillTransparentCanvasMargins preserves white upper-arm stripes & bottom-right logo while filling black sleeve margins black
    const marginCopy = new Uint8ClampedArray(rgba);
    let writtenMargin = null;
    const fakeCanvas = {
      width: w,
      height: h,
      getContext: () => ({
        getImageData: () => ({ data: marginCopy }),
        putImageData: (imgData) => { writtenMargin = imgData.data; },
      }),
    };
    fillTransparentCanvasMargins(fakeCanvas, '#3a3938', false, tile, { isColorBlockedSleeves: true });
    expect(writtenMargin).not.toBeNull();
    // White stripe on left sleeve intact
    expect(writtenMargin[(36 * w + 50) * 4]).toBeGreaterThan(220);
    // Bottom-right crest logo intact
    expect(writtenMargin[(145 * w + 163) * 4]).toBeGreaterThan(220);
    // Outer margin left of black sleeve (x=5, y=100) stays dark black (< 35), not grey torso!
    expect(writtenMargin[(100 * w + 5) * 4]).toBeLessThan(35);

    // 6. Back synthesis produces clean charcoal-grey upper & lower back (ZERO black square!),
    //    removes red V-chevron, center zipper & bottom-right logo, and keeps black sleeves + white stripes!
    const backData = new Uint8ClampedArray(rgba);
    synthesizeBackFabricData(backData, w, h, tile, layout);
    // Upper chest center (x=120, y=42) must be charcoal-grey (~82), NEVER pitch-black (< 35)!
    const upperCenterO = (42 * w + 120) * 4;
    expect(backData[upperCenterO]).toBeGreaterThan(60);
    expect(backData[upperCenterO + 1]).toBeGreaterThan(60);
    // Red V-chevron piping at (x=100, y=56) removed (neutral grey, not red)
    const pipeO = (56 * w + 100) * 4;
    expect(backData[pipeO] - backData[pipeO + 1]).toBeLessThan(18);
    expect(backData[pipeO]).toBeGreaterThan(60);
    // Bottom-right red/white crest logo at (x=163, y=145) removed on back
    const logoO = (145 * w + 163) * 4;
    expect(backData[logoO]).toBeLessThan(120);
    expect(backData[logoO] - backData[logoO + 1]).toBeLessThan(18);
    // Left sleeve white stripe at (x=50, y=36) & black forearm at (x=30, y=110) preserved on back
    expect(backData[(36 * w + 50) * 4]).toBeGreaterThan(220);
    expect(backData[(110 * w + 30) * 4]).toBeLessThan(30);

    // 7. V-neck back margin fill (preserveNeckKeyhole: false) closes interior front V-neck void completely
    const vnW = 120, vnH = 120;
    const vnData = new Uint8ClampedArray(vnW * vnH * 4);
    for (let y = 10; y < 110; y++) {
      for (let x = 20; x < 100; x++) {
        // Transparent V-neck wedge at upper center (y=10..32, |x-60| < (32-y)*0.7)
        if (y < 32 && Math.abs(x - 60) < (32 - y) * 0.7) continue;
        const o = (y * vnW + x) * 4;
        vnData[o] = 160; vnData[o + 1] = 164; vnData[o + 2] = 170; vnData[o + 3] = 255;
      }
    }
    let vnWritten = null;
    fillTransparentCanvasMargins(
      {
        width: vnW,
        height: vnH,
        getContext: () => ({
          getImageData: () => ({ data: vnData }),
          putImageData: (im) => { vnWritten = im.data; },
        }),
      },
      '#a0a4aa',
      false,
      null,
      { preserveNeckKeyhole: false }
    );
    expect(vnWritten[(18 * vnW + 60) * 4 + 3]).toBe(255);
    expect(vnWritten[(18 * vnW + 60) * 4]).toBeGreaterThan(120);

    // 8. Patterned uniform garments keep applyToSleeves=true even if a unilateral cuff artifact triggers detail
    const patTileInfo = resolveFabricTileInfo({
      fabricTileMeta: { tileU: 0.15, tileV: 0.15, hasUniformFabric: true, isPatterned: true },
      topUvLayout: { ...layout, isColorBlockedSleeves: false, hasSleeveDetail: true, left: { hasBand: false }, right: { hasBand: true } },
      shellFit: { yTop: 1.515, yBottom: 0.50 },
      isMale: true,
      rawSlot: 'dress',
    });
    expect(patTileInfo.applyToSleeves).toBe(true);

    // 9. Olive-green long-sleeve tee: stripOpaqueBrightStudioHalos peels 3px vertical bright neutral
    //    studio side halos down the trunk flanks while preserving bright chest graphics inside core
    const olW = 140, olH = 140;
    const olRgba = new Uint8ClampedArray(olW * olH * 4);
    for (let y = 16; y < 128; y++) {
      for (let x = 42; x <= 98; x++) {
        const o = (y * olW + x) * 4;
        const isHalo = x <= 44 || x >= 96;
        olRgba[o] = isHalo ? 232 : 95;
        olRgba[o + 1] = isHalo ? 234 : 112;
        olRgba[o + 2] = isHalo ? 232 : 36;
        olRgba[o + 3] = 255;
      }
    }
    // Interior chest graphic
    for (let y = 38; y <= 50; y++) {
      for (let x = 58; x <= 82; x++) {
        const o = (y * olW + x) * 4;
        olRgba[o] = 228; olRgba[o + 1] = 230; olRgba[o + 2] = 220; olRgba[o + 3] = 255;
      }
    }
    stripOpaqueBrightStudioHalos(olRgba, olW, olH);
    expect(olRgba[(72 * olW + 42) * 4 + 3]).toBe(0);
    expect(olRgba[(72 * olW + 44) * 4 + 3]).toBe(0);
    expect(olRgba[(72 * olW + 98) * 4 + 3]).toBe(0);
    expect(olRgba[(44 * olW + 70) * 4 + 3]).toBe(255);
  });

  test('extractTopPhotoUvLayout resists upper collar/armhole 2-run cutout splits and stripOpaqueBrightStudioHalos preserves enclosed white left-chest logos', () => {
    const w = 320;
    const h = 312;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const setPx = (x, y, r, g, b, a = 255) => {
      if (x < 0 || x >= w || y < 0 || y >= h) return;
      const o = (y * w + x) * 4;
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = a;
    };

    // Torso [58..259] (u = 0.181 .. 0.809), y = [12..302]
    for (let y = 12; y <= 302; y++) {
      for (let x = 58; x <= 259; x++) {
        setPx(x, y, 22, 22, 24, 255);
      }
    }
    // Short sleeves [6..58] and [259..312]
    for (let x = 6; x <= 58; x++) {
      const t = (58 - x) / 52;
      const yt = Math.round(28 + t * 52);
      for (let y = yt; y <= yt + 42; y++) setPx(x, y, 22, 22, 24, 255);
    }
    for (let x = 259; x <= 312; x++) {
      const t = (x - 259) / 53;
      const yt = Math.round(28 + t * 52);
      for (let y = yt; y <= yt + 42; y++) setPx(x, y, 22, 22, 24, 255);
    }
    // Simulate 7 upper 2-run cutout notch rows around y = 76..82 splitting right shoulder at x = 196..204 (u = 0.612)
    for (let y = 76; y <= 82; y++) {
      for (let x = 196; x <= 204; x++) {
        setPx(x, y, 0, 0, 0, 0);
      }
    }
    // Enclosed white Adidas-style chest logo at u ∈ [0.591, 0.641] (x = 189..205), y = 82..94 (~0.27*h)
    for (let y = 84; y <= 96; y++) {
      for (let x = 189; x <= 205; x++) {
        setPx(x, y, 246, 246, 248, 255);
      }
    }

    stripOpaqueBrightStudioHalos(rgba, w, h);
    // White chest logo must remain 100% opaque & bright white
    const logoIdx = (90 * w + 197) * 4;
    expect(rgba[logoIdx + 3]).toBe(255);
    expect(rgba[logoIdx]).toBeGreaterThan(235);

    const layout = extractTopPhotoUvLayout(rgba, w, h);
    expect(layout).not.toBeNull();
    expect(layout.uTorsoL).toBeGreaterThanOrEqual(0.16);
    expect(layout.uTorsoL).toBeLessThanOrEqual(0.21);
    expect(layout.uTorsoR).toBeGreaterThanOrEqual(0.78);
    expect(layout.uTorsoR).toBeLessThanOrEqual(0.84);
    expect(Math.abs(layout.uTorsoCenter - 0.495)).toBeLessThan(0.025);
  });
});
