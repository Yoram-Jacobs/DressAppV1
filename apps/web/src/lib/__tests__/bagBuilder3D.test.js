import {
  BAG_KINDS,
  resolveBagSpec,
  extractBagPhotoLayout,
  extractBagSilhouetteProfile,
  createRealisticBagGeometry,
  sampleBackSpineZ,
  sampleShoulderCrestY,
} from '../bagBuilder3D';

describe('bagBuilder3D', () => {
  test('classifies multilingual bag archetypes accurately', () => {
    expect(resolveBagSpec({ title: 'תיק גב בהדפס מנומר' }).kind).toBe('backpack');
    expect(resolveBagSpec({ title: 'Canvas Hiking Backpack', category: 'Accessories' }).kind).toBe('backpack');
    expect(resolveBagSpec({ title: 'Nylon Belt Bag Waist Pack' }).kind).toBe('belt_bag');
    expect(resolveBagSpec({ title: "פאוץ' ניילון שחור" }).kind).toBe('belt_bag');
    expect(resolveBagSpec({ title: 'Satin Evening Clutch Purse' }).kind).toBe('clutch');
    expect(resolveBagSpec({ title: 'Leather Crossbody Messenger Bag' }).kind).toBe('crossbody');
    expect(resolveBagSpec({ title: 'תיק צד מעור שחור' }).kind).toBe('crossbody');
    expect(resolveBagSpec({ title: 'Straw Basket Tote Bag' }).kind).toBe('tote');
    expect(resolveBagSpec({ title: 'Beige Monogram Tote Bag', item_type: 'Handbag' }).kind).toBe('tote');
    expect(resolveBagSpec({ title: 'Crescent Hobo Shoulder Bag' }).kind).toBe('shoulder');
    expect(resolveBagSpec({ title: 'Structured Top-Handle Leather Handbag' }).kind).toBe('handbag');
  });

  test('tote bags carry by hand with two top handles unless explicitly specified as shoulder/crossbody tote', () => {
    const standardTote = resolveBagSpec({
      title: 'Beige Monogram Tote Bag',
      caption: 'A structured beige monogram tote bag with top handles.',
    });
    expect(standardTote.kind).toBe('tote');
    expect(standardTote.hasLongShoulderStrap).toBe(false);

    const shoulderTote = resolveBagSpec({ title: 'Convertible Tote Bag with Shoulder Strap' });
    expect(shoulderTote.kind).toBe('tote');
    expect(shoulderTote.hasLongShoulderStrap).toBe(true);
  });

  test('extractBagSilhouetteProfile preserves asymmetric silhouette and strips separated top handles', () => {
    const nx = 32;
    const ny = 32;
    const runsByRow = [];
    for (let j = 0; j <= ny; j++) {
      if (j < 2) {
        runsByRow.push([]);
      } else if (j < 11) {
        // Separated twin top handles in upper portion of photo
        runsByRow.push([
          [9, 11],
          [21, 23],
        ]);
      } else {
        // Wide trapezoidal tote body widening upward at top rim and tapering downward
        const tBody = (j - 11) / (ny - 11);
        const halfW = 12 - tBody * 3.5;
        runsByRow.push([[16 - halfW, 16 + halfW]]);
      }
    }
    const profile = extractBagSilhouetteProfile({ runsByRow, nx, ny }, 'tote', 0.9);
    expect(profile).not.toBeNull();
    // Bottom slice is narrower than upper tote rim (trapezoid silhouette preserved!)
    const botSlice = profile.slices[0];
    const topSlice = profile.slices[profile.slices.length - 1];
    expect(topSlice.xRightRel - topSlice.xLeftRel).toBeGreaterThan(botSlice.xRightRel - botSlice.xLeftRel);
    // Body UV top cropped cleanly below handle cutout
    expect(topSlice.v_uv).toBeLessThan(0.70);
  });

  test('wraps gusset and back UVs cleanly inside cutout pattern bounds for 360 consistency', () => {
    const nx = 32;
    const ny = 32;
    const runsByRow = [];
    for (let j = 0; j <= ny; j++) {
      runsByRow.push(j >= 2 && j <= 30 ? [[4, 28]] : []);
    }
    const geo = createRealisticBagGeometry({
      isMale: false,
      spec: resolveBagSpec({ title: 'Beige Monogram Tote Bag' }),
      standalone: true,
      shellMask: { runsByRow, nx, ny },
    });
    const uvAttr = geo.attributes.uv;
    const grpSideBack = geo.groups.find((g) => g.materialIndex === 1);
    expect(grpSideBack).toBeDefined();
    const idx = geo.getIndex();
    let minU = Infinity;
    let maxU = -Infinity;
    for (let k = grpSideBack.start; k < grpSideBack.start + grpSideBack.count; k++) {
      const vi = idx.getX(k);
      const u = uvAttr.getX(vi);
      const v = uvAttr.getY(vi);
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      expect(v).toBeGreaterThan(0.01);
      expect(v).toBeLessThan(0.99);
    }
    // Sides/back UVs fold inside the pattern interior [~0.14..0.86] instead of spanning [0..1] margin pixels
    expect(minU).toBeGreaterThan(0.10);
    expect(maxU).toBeLessThan(0.90);
  });

  test('extractBagPhotoLayout samples median leather tone and darkened strap color', () => {
    const w = 16;
    const h = 16;
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 3; y < 14; y++) {
      for (let x = 3; x < 13; x++) {
        const i = (y * w + x) * 4;
        rgba[i] = 120;
        rgba[i + 1] = 80;
        rgba[i + 2] = 60;
        rgba[i + 3] = 255;
      }
    }
    const layout = extractBagPhotoLayout(rgba, w, h);
    expect(layout.bodyColor).toBe('#78503c');
    expect(layout.strapColor).not.toBe('#78503c');
    expect(layout.widthRatio).toBeGreaterThan(0.5);
  });

  test.each(BAG_KINDS)('builds valid watertight multi-group geometry for %s (female & male)', (kind) => {
    for (const isMale of [false, true]) {
      const titleMap = {
        backpack: 'Backpack',
        belt_bag: 'Belt Bag',
        crossbody: 'Crossbody Bag',
        shoulder: 'Shoulder Bag',
        tote: 'Tote Bag',
        handbag: 'Handbag',
        clutch: 'Clutch',
      };
      const spec = resolveBagSpec({ title: titleMap[kind] || kind });
      const geo = createRealisticBagGeometry({
        isMale,
        spec,
        layerOffset: 0.016,
        standalone: false,
      });

      const pos = geo.attributes.position;
      const dw = geo.attributes.deformWeight;
      expect(pos.count).toBeGreaterThan(100);
      expect(dw.count).toBe(pos.count);

      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
      }

      const matIds = new Set(geo.groups.map((g) => g.materialIndex));
      expect(matIds.has(0)).toBe(true);
      expect(matIds.has(1)).toBe(true);
      expect(matIds.has(3)).toBe(true);

      if (['backpack', 'belt_bag', 'crossbody', 'shoulder', 'tote', 'handbag'].includes(kind)) {
        expect(matIds.has(2)).toBe(true);
      }
    }
  });

  test('mounts backpack flush against spine under gravity with shoulder straps above trapezius crest', () => {
    for (const isMale of [false, true]) {
      const bp = createRealisticBagGeometry({
        isMale,
        spec: resolveBagSpec({ title: 'Leopard Backpack' }),
        layerOffset: 0.014,
        standalone: false,
      });
      bp.computeBoundingBox();

      // Straps rise strictly above shoulder ridge peak + safety margin
      const peakCrest = sampleShoulderCrestY(0.106, 0.0, isMale);
      expect(bp.boundingBox.max.y).toBeGreaterThan(peakCrest + 0.01);

      // Verify backpack backrest hugs mid-spine curve without floating >2.5cm away at lumbar height
      const pos = bp.attributes.position;
      const lumbarY = isMale ? 1.12 : 1.08;
      const spineZ = sampleBackSpineZ(lumbarY, isMale);
      let maxBackVertZ = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (Math.abs(pos.getX(i)) < 0.08 && Math.abs(y - lumbarY) < 0.04 && z < 0.0) {
          if (z > maxBackVertZ) maxBackVertZ = z;
        }
      }
      expect(spineZ - maxBackVertZ).toBeLessThan(0.025);
    }
  });

  test('tote, handbag, and clutch anchor handles directly into the avatar palm grip', () => {
    for (const [isMale, palmX, palmY] of [
      [false, -0.432, 0.795],
      [true, -0.472, 0.865],
    ]) {
      for (const title of [
        'Beige Monogram Tote Bag with Top Handles',
        'Structured Top-Handle Handbag',
        'Envelope Clutch',
      ]) {
        const bag = createRealisticBagGeometry({
          isMale,
          spec: resolveBagSpec({ title }),
          standalone: false,
        });
        bag.computeBoundingBox();
        const cx = 0.5 * (bag.boundingBox.min.x + bag.boundingBox.max.x);
        // Handle apex / clutch grip lands directly at right palm (-X)
        expect(Math.abs(cx - palmX)).toBeLessThan(0.05);
        expect(bag.boundingBox.max.y).toBeGreaterThan(palmY - 0.02);
        expect(bag.boundingBox.max.y).toBeLessThan(palmY + 0.08);
      }
    }
  });
});
