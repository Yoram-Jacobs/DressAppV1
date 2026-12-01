import * as THREE from 'three';
import {
  resolveGloveSpec,
  extractGlovePhotoLayout,
  createRealisticGlovesGeometry,
} from '../gloveBuilder3D';
import {
  normalizeGarmentRole,
  resolveGarmentRenderOrder,
} from '../../components/GarmentMesh3D';
import { retractCoveredAvatarSkin } from '../../components/AvatarMesh3D';

describe('gloveBuilder3D & gloves role integration', () => {
  test('recognizes gloves and mittens across supported languages without hijacking core apparel', () => {
    const gloveCases = [
      { category: 'Accessories', title: 'Grey Sport Knit Gloves' },
      { category: 'אביזרים', title: 'כפפות ספורט אפורות' },
      { category: 'accessories', title: 'Guantes de cuero negro' },
      { category: 'accessoires', title: 'Gants en laine' },
      { category: 'accessoires', title: 'Lederhandschuhe' },
      { category: 'accessories', title: 'قفازات شتوية' },
      { category: 'аксессуары', title: 'Зимние перчатки' },
      { category: 'аксессуары', title: 'Шерстяные варежки' },
      { category: 'accessories', title: '黑色皮手套' },
      { category: 'accessories', title: 'ニット手袋' },
      { category: 'accessories', title: '니트 장갑' },
      { category: 'accessories', title: 'ऊनी दस्ताने' },
    ];
    for (const item of gloveCases) {
      expect(normalizeGarmentRole('', item.category, item.title)).toBe('gloves');
    }

    expect(normalizeGarmentRole('', 'Bottoms', 'מכנסי ספורט אפורים')).toBe('bottom');
    expect(normalizeGarmentRole('', 'Tops', 'חולצת כפתורים לבנה')).toBe('top');
    expect(normalizeGarmentRole('', 'Dresses', 'Evening Gown')).toBe('dress');
    expect(resolveGarmentRenderOrder('gloves')).toBeGreaterThanOrEqual(14);
  });

  test('resolveGloveSpec detects regular, fingerless, mitten, and opera styles', () => {
    const knit = resolveGloveSpec({ title: 'כפפות ספורט סרוגות' });
    expect(knit.style).toBe('regular');
    expect(knit.materialType).toBe('knit');
    expect(knit.hasRibbedCuff).toBe(true);

    const fingerless = resolveGloveSpec({ title: 'Fingerless Black Leather Cycling Gloves' });
    expect(fingerless.style).toBe('fingerless');
    expect(fingerless.materialType).toBe('leather');

    const mittens = resolveGloveSpec({ title: 'Warm Wool Mittens' });
    expect(mittens.style).toBe('mittens');
    expect(mittens.hasRibbedCuff).toBe(true);

    const opera = resolveGloveSpec({ title: 'Long Satin Opera Evening Gloves' });
    expect(opera.style).toBe('opera');
    expect(opera.materialType).toBe('satin');
    expect(opera.cuffLengthM).toBeGreaterThan(0.15);
  });

  test('extractGlovePhotoLayout splits pair images and keeps UV spans inside opaque cloth', () => {
    const w = 120;
    const h = 140;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const fillRect = (x0, x1, y0, y1, r, g, b) => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = (y * w + x) * 4;
          rgba[i] = r;
          rgba[i + 1] = g;
          rgba[i + 2] = b;
          rgba[i + 3] = 255;
        }
      }
    };
    // Left glove (cols 14..48) and right glove (cols 72..106)
    for (const base of [14, 72]) {
      fillRect(base + 4, base + 28, 12, 42, 85, 92, 98); // cuff
      fillRect(base, base + 34, 43, 92, 96, 102, 108); // palm + thumb
      fillRect(base + 2, base + 7, 93, 126, 96, 102, 108); // pinky
      fillRect(base + 9, base + 14, 93, 130, 96, 102, 108); // ring
      fillRect(base + 16, base + 21, 93, 132, 96, 102, 108); // middle
      fillRect(base + 23, base + 28, 93, 128, 96, 102, 108); // index
      fillRect(base + 30, base + 35, 76, 106, 96, 102, 108); // thumb
    }
    const layout = extractGlovePhotoLayout(rgba, w, h);
    expect(layout.isPair).toBe(true);
    expect(layout.leftBox.uMax).toBeLessThan(0.5);
    expect(layout.rightBox.uMin).toBeGreaterThan(0.5);
    expect(layout.leftBox.rowSpans.length).toBeGreaterThan(8);
    expect(layout.leftBox.fingerUs.length).toBe(5);
    expect(layout.leftBox.fingerSpans.length).toBe(5);
    expect(layout.rightBox.fingerSpans.length).toBe(5);
    for (const [u0, u1] of layout.leftBox.fingerSpans) {
      expect(u1).toBeGreaterThan(u0);
    }
    for (const [u0, u1] of layout.rightBox.fingerSpans) {
      expect(u1).toBeGreaterThan(u0);
    }

    // Verify fingers receive varying UVs horizontally across each digit (no single-column barcode striping)
    const pairGeo = createRealisticGlovesGeometry({
      isMale: true,
      layout,
      standalone: true,
    });
    const pairPos = pairGeo.attributes.position;
    const pairUv = pairGeo.attributes.uv;
    const fingerUsRight = new Set();
    for (let i = 0; i < pairPos.count; i++) {
      if (pairPos.getX(i) > 0.04 && pairPos.getY(i) < 0.81) {
        fingerUsRight.add(Number(pairUv.getX(i).toFixed(4)));
      }
    }
    expect(fingerUsRight.size).toBeGreaterThan(8);
  });

  test.each([
    { isMale: true, style: 'regular', standalone: false },
    { isMale: false, style: 'regular', standalone: false },
    { isMale: false, style: 'fingerless', standalone: false },
    { isMale: false, style: 'mittens', standalone: false },
    { isMale: true, style: 'opera', standalone: false },
    { isMale: false, style: 'regular', standalone: true },
  ])('createRealisticGlovesGeometry generates valid finite geometry (%o)', ({ isMale, style, standalone }) => {
    const geo = createRealisticGlovesGeometry({
      isMale,
      spec: { style, materialType: 'knit', hasRibbedCuff: true, cuffLengthM: style === 'opera' ? 0.2 : 0.068 },
      standalone,
    });
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const norm = geo.attributes.normal;
    expect(pos.count).toBeGreaterThan(400);
    expect(geo.groups.length).toBe(2);

    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
      expect(Number.isFinite(z)).toBe(true);
      expect(Number.isFinite(norm.getX(i))).toBe(true);
      expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getX(i)).toBeLessThanOrEqual(1);
      expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getY(i)).toBeLessThanOrEqual(1);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }

    if (standalone) {
      expect(minX).toBeLessThan(-0.08);
      expect(maxX).toBeGreaterThan(0.08);
      expect(Math.abs(maxX)).toBeLessThan(0.25);
    } else {
      expect(minX).toBeLessThan(-0.38);
      expect(maxX).toBeGreaterThan(0.38);
    }
  });

  test('retractCoveredAvatarSkin tucks palm/purlicue inside regular gloves while keeping fingerless tips exposed', () => {
    const buildGeo = () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute(
        'position',
        new THREE.BufferAttribute(
          new Float32Array([
            0.482, 0.884, 0.103, // male purlicue web vertex
            0.485, 0.825, 0.052, // male middle fingertip
            0.050, 1.250, 0.040, // chest vertex (must stay untouched)
          ]),
          3
        )
      );
      return g;
    };

    const gRegular = buildGeo();
    retractCoveredAvatarSkin(
      gRegular,
      { hasGloves: true, gloveStyle: 'regular', gloveCuffY: 1.088 },
      true
    );
    const pReg = gRegular.attributes.position;
    expect(pReg.getZ(0)).toBeLessThan(0.085); // purlicue web retracted back cleanly
    expect(pReg.getY(1)).toBeGreaterThan(0.825); // fingertip lifted slightly into glove dome
    expect(pReg.getX(2)).toBeCloseTo(0.05, 5); // torso untouched

    // Verify male PIP dorsal knuckle & female PIP knuckle retract inward toward finger arch centerline
    const buildPipGeo = (px, py, pz) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([px, py, pz]), 3));
      return g;
    };
    const malePip = buildPipGeo(0.502, 0.870, 0.052);
    retractCoveredAvatarSkin(malePip, { hasGloves: true, gloveStyle: 'regular', gloveCuffY: 1.088 }, true);
    expect(malePip.attributes.position.getX(0)).toBeLessThan(0.496);

    const femalePip = buildPipGeo(0.460, 0.796, 0.029);
    retractCoveredAvatarSkin(femalePip, { hasGloves: true, gloveStyle: 'regular', gloveCuffY: 1.008 }, false);
    expect(femalePip.attributes.position.getX(0)).toBeLessThan(0.456);

    const gFingerless = buildGeo();
    retractCoveredAvatarSkin(
      gFingerless,
      { hasGloves: true, gloveStyle: 'fingerless', gloveCuffY: 1.088 },
      true
    );
    const pFl = gFingerless.attributes.position;
    expect(pFl.getY(1)).toBeCloseTo(0.825, 5); // bare distal finger untouched in fingerless mode
  });

  test('detects medial tucked-thumb flat-lay pairs, swaps chirality, and tucks standalone thumbs palmarly', () => {
    const w = 160, h = 160;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const fillRect = (x0, x1, y0, y1, r = 90, g = 96, b = 104) => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = (y * w + x) * 4;
          rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
        }
      }
    };
    // Medial flat-lay pair with hidden thumbs (4 fingers only; shorter outer pinkies, longer inner index fingers):
    // Left glove in photo = anatomical RIGHT hand (x: 16..58)
    fillRect(20, 54, 14, 48); // cuff
    fillRect(16, 58, 49, 98); // palm (no side thumb wing)
    fillRect(18, 25, 99, 122); // pinky (outer left, shorter)
    fillRect(28, 35, 99, 138); // ring
    fillRect(38, 45, 99, 142); // middle
    fillRect(48, 56, 99, 136); // index (medial right, longer)

    // Right glove in photo = anatomical LEFT hand (x: 102..144)
    fillRect(106, 140, 14, 48); // cuff
    fillRect(102, 144, 49, 98); // palm (no side thumb wing)
    fillRect(104, 112, 99, 136); // index (medial left, longer)
    fillRect(115, 122, 99, 142); // middle
    fillRect(125, 132, 99, 138); // ring
    fillRect(135, 142, 99, 122); // pinky (outer right, shorter)

    const layout = extractGlovePhotoLayout(rgba, w, h);
    expect(layout.isPair).toBe(true);
    expect(layout.thumbVisible).toBe(false);
    expect(layout.thumbArrangement).toBe('medial');
    expect(layout.leftHandBox).toEqual(layout.rightBox);
    expect(layout.rightHandBox).toEqual(layout.leftBox);
    expect(layout.leftHandBox.thumbSide).toBe('left');
    expect(layout.rightHandBox.thumbSide).toBe('right');
    // Hidden thumb span reuses opaque interior palmSafeU rather than protruding outside fingers
    expect(layout.leftHandBox.fingerSpans[4]).toEqual(layout.leftHandBox.palmSafeU);
    expect(layout.rightHandBox.fingerSpans[4]).toEqual(layout.rightHandBox.palmSafeU);

    const standaloneGeo = createRealisticGlovesGeometry({ isMale: false, layout, standalone: true });
    const pos = standaloneGeo.attributes.position;
    const uv = standaloneGeo.attributes.uv;
    let maxAbsX = 0;
    for (let i = 0; i < pos.count; i++) {
      maxAbsX = Math.max(maxAbsX, Math.abs(pos.getX(i)));
    }
    // Without splayed thumbs sticking outward, both standalone gloves remain compact within |x| < 0.16m
    expect(maxAbsX).toBeLessThan(0.16);
    // Spot-check hidden-thumb UV V stays above vKnuckle (palmar fabric swatch, never dipping into inter-finger gaps)
    let thumbVertCount = 0;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      const y = pos.getY(i);
      // Palmar tucked thumb protrudes on -Z (world z < -0.008) in palm band (0.83..0.91)
      if (z < -0.008 && y >= 0.83 && y <= 0.91) {
        thumbVertCount++;
        expect(uv.getY(i)).toBeGreaterThanOrEqual(layout.leftHandBox.vKnuckle - 1e-4);
        expect(uv.getY(i)).toBeLessThanOrEqual(layout.leftHandBox.vWrist + 1e-4);
      }
    }
    expect(thumbVertCount).toBeGreaterThan(20);
  });

  test('preserves lateral arrangement and leftHandBox/rightHandBox identity for splayed-thumb pairs', () => {
    const w = 160, h = 160;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const fillRect = (x0, x1, y0, y1) => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = (y * w + x) * 4;
          rgba[i] = 92; rgba[i + 1] = 98; rgba[i + 2] = 104; rgba[i + 3] = 255;
        }
      }
    };
    // Lateral pair: LEFT glove has splayed thumb on OUTER LEFT (x: 10..17), RIGHT glove on OUTER RIGHT (x: 143..150)
    fillRect(24, 54, 14, 48); // left cuff
    fillRect(20, 58, 49, 98); // left palm
    fillRect(10, 17, 74, 108); // left splayed thumb (outer left)
    fillRect(21, 27, 99, 134); // index
    fillRect(30, 36, 99, 140); // middle
    fillRect(39, 45, 99, 136); // ring
    fillRect(48, 54, 99, 124); // pinky

    fillRect(106, 136, 14, 48); // right cuff
    fillRect(102, 140, 49, 98); // right palm
    fillRect(143, 150, 74, 108); // right splayed thumb (outer right)
    fillRect(106, 112, 99, 124); // pinky
    fillRect(115, 121, 99, 136); // ring
    fillRect(124, 130, 99, 140); // middle
    fillRect(133, 139, 99, 134); // index

    const layout = extractGlovePhotoLayout(rgba, w, h);
    expect(layout.isPair).toBe(true);
    expect(layout.thumbVisible).toBe(true);
    expect(layout.thumbArrangement).toBe('lateral');
    expect(layout.leftHandBox).toEqual(layout.leftBox);
    expect(layout.rightHandBox).toEqual(layout.rightBox);
    expect(layout.leftHandBox.thumbSide).toBe('left');
    expect(layout.rightHandBox.thumbSide).toBe('right');
  });
});
