import {
  extractShoePhotoLayout,
  shoeUVAnatomical,
  createRealisticFootwearGeometry,
  getFootAnatomy,
  FOOT_PROFILE_MALE,
  FOOT_PROFILE_FEMALE,
} from '@/lib/footwearBuilder3D';

function makeImageBuffer(w, h, paintPixel) {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = paintPixel(x, y, w, h);
      const o = (y * w + x) * 4;
      buf[o] = r;
      buf[o + 1] = g;
      buf[o + 2] = b;
      buf[o + 3] = a;
    }
  }
  return buf;
}

function hexLum(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * Builds a realistic synthetic top-down pair sneaker RGBA cutout matching
 * real catalog photos for either toes-up (Lotto) or toes-down (Nike Dunk).
 */
function makeTopDownPairCutout({
  w = 260,
  h = 340,
  toeUp = true,
  insoleRgb = [18, 22, 28],
  insoleLogoRgb = [235, 238, 242],
  collarRgb = [245, 246, 248],
  tongueRgb = [244, 245, 248],
  lacesRgb = [238, 240, 244],
  toeBoxRgb = [244, 246, 248],
  mudguardRgb = [244, 246, 248],
  sideLogoRgb = [22, 34, 68],
} = {}) {
  return makeImageBuffer(w, h, (x, y) => {
    const ny = y / h;
    if (ny < 0.04 || ny > 0.96) return [0, 0, 0, 0];
    const inLeft = x >= 14 && x <= 118;
    const inRight = x >= 142 && x <= 246;
    if (!inLeft && !inRight) return [0, 0, 0, 0];

    const cx = inLeft ? 66 : 194;
    const boxNy = (ny - 0.04) / 0.92;
    // fracFromHeel: 0 at heel back, 1 at toe tip
    const fracFromHeel = toeUp ? 1 - boxNy : boxNy;

    // Anatomical shoe silhouette width (wider forefoot around 0.65..0.82, narrower rounded heel)
    let hw;
    if (fracFromHeel < 0.14) {
      hw = 38 * Math.sqrt(Math.max(0.08, fracFromHeel / 0.14));
    } else if (fracFromHeel > 0.84) {
      hw = 46 * Math.sqrt(Math.max(0.08, (1 - fracFromHeel) / 0.16));
    } else {
      const tMid = (fracFromHeel - 0.14) / 0.70;
      hw = 38 + 8 * Math.sin(tMid * Math.PI * 0.65);
    }

    const dx = x - cx;
    if (Math.abs(dx) > hw) return [0, 0, 0, 0];
    const uNorm = (dx / Math.max(1, hw) + 1) * 0.5; // 0 = left edge, 1 = right edge
    const isOuterFlank = inLeft ? uNorm < 0.16 : uNorm > 0.84;

    // Outer lateral side logo on midfoot quarter (e.g. Lotto double-lozenge or Nike Swoosh)
    if (isOuterFlank && fracFromHeel >= 0.34 && fracFromHeel <= 0.68) {
      return [...sideLogoRgb, 255];
    }

    // Ankle cavity / insole opening in heel zone [0.09..0.33]
    if (fracFromHeel >= 0.09 && fracFromHeel <= 0.33 && Math.abs(dx) < hw * 0.56) {
      // Simulate printed brand text ("LOTTO" / "NIKE") down center of insole
      const isInsoleText =
        fracFromHeel >= 0.16 && fracFromHeel <= 0.26 && Math.abs(dx) < hw * 0.10 && Math.floor(y / 3) % 2 === 0;
      return [...(isInsoleText ? insoleLogoRgb : insoleRgb), 255];
    }

    // Padded collar rim around cavity
    if (fracFromHeel < 0.34) {
      return [...collarRgb, 255];
    }

    // Real tongue crest strictly forward of cavity [0.34..0.45]
    if (fracFromHeel >= 0.34 && fracFromHeel <= 0.45 && Math.abs(dx) < hw * 0.50) {
      return [...tongueRgb, 255];
    }

    // Laces / eyestay [0.45..0.70]
    if (fracFromHeel > 0.45 && fracFromHeel <= 0.70) {
      return [...lacesRgb, 255];
    }

    // Toe mudguard perimeter vs perforated toe box center [0.70..1.0]
    if (fracFromHeel > 0.91 || Math.abs(dx) > hw * 0.72) {
      return [...mudguardRgb, 255];
    }
    return [...toeBoxRgb, 255];
  });
}

describe('extractShoePhotoLayout — Issue #3 cavity & tongue separation (toe-up & toe-down)', () => {
  test('detects toeUp=true, exact black insole cavity, and clean white tongue on Lotto-style top-down pair', () => {
    const w = 260;
    const h = 340;
    const buf = makeTopDownPairCutout({
      w,
      h,
      toeUp: true,
      insoleRgb: [16, 20, 26],
      insoleLogoRgb: [238, 240, 244],
      collarRgb: [246, 247, 249],
      tongueRgb: [246, 247, 249],
      lacesRgb: [240, 242, 245],
      sideLogoRgb: [24, 36, 70],
    });

    const layout = extractShoePhotoLayout(buf, w, h);
    expect(layout.mode).toBe('pair');
    expect(layout.toeUp).toBe(true);
    expect(layout.isOverheadTopDown).toBe(true);
    expect(layout.isFrontThreeQuarter).toBe(false);
    expect(layout.boxes).toHaveLength(2);

    // Exact cavity boundary detected despite white printed logo inside black insole
    expect(layout.cavityBackFrac).toBeGreaterThanOrEqual(0.06);
    expect(layout.cavityBackFrac).toBeLessThanOrEqual(0.16);
    expect(layout.cavityFrontFrac).toBeGreaterThanOrEqual(0.28);
    expect(layout.cavityFrontFrac).toBeLessThanOrEqual(0.40);

    // Tongue starts strictly forward of cavity front edge (zero overlap!)
    expect(layout.tongueBackFrac).toBeGreaterThan(layout.cavityFrontFrac);
    expect(layout.tongueFrontFrac).toBeGreaterThan(layout.tongueBackFrac + 0.05);

    // Extracted colors reflect black insole vs crisp white tongue
    expect(hexLum(layout.insoleColor)).toBeLessThan(65);
    expect(hexLum(layout.tongueColor)).toBeGreaterThan(200);

    // Pair metadata & pixel boxes present for texture synthesis
    expect(layout.boxes[0].lateralEdge).toBe('left');
    expect(layout.boxes[1].lateralEdge).toBe('right');
    expect(layout.boxes[0].pixelBox.bw).toBeGreaterThan(50);
    expect(layout.boxes[1].pixelBox.bh).toBeGreaterThan(200);
    expect(layout.boxes[0].rowSpans.length).toBe(32);
  });

  test('detects toeUp=false, exact mid-grey insole cavity, and white tongue on Nike Dunk-style top-down pair', () => {
    const w = 260;
    const h = 340;
    const buf = makeTopDownPairCutout({
      w,
      h,
      toeUp: false,
      insoleRgb: [130, 134, 140],
      insoleLogoRgb: [38, 42, 48],
      collarRgb: [244, 245, 248],
      tongueRgb: [242, 244, 247],
      lacesRgb: [40, 46, 68],
      toeBoxRgb: [244, 245, 248],
      mudguardRgb: [34, 42, 68],
      sideLogoRgb: [30, 38, 64],
    });

    const layout = extractShoePhotoLayout(buf, w, h);
    expect(layout.mode).toBe('pair');
    expect(layout.toeUp).toBe(false);
    expect(layout.isOverheadTopDown).toBe(true);
    expect(layout.isFrontThreeQuarter).toBe(false);
    expect(layout.boxes).toHaveLength(2);

    expect(layout.cavityFrontFrac).toBeGreaterThanOrEqual(0.24);
    expect(layout.cavityFrontFrac).toBeLessThanOrEqual(0.40);
    expect(layout.tongueBackFrac).toBeGreaterThan(layout.cavityFrontFrac);
    expect(layout.tongueFrontFrac).toBeGreaterThan(layout.tongueBackFrac + 0.05);
    // Symmetric pair harmonization keeps left & right shoe cavity/tongue boundaries identical
    expect(layout.boxes[0].cavityFrontFrac).toBeCloseTo(layout.boxes[1].cavityFrontFrac, 5);
    expect(layout.boxes[0].tongueBackFrac).toBeCloseTo(layout.boxes[1].tongueBackFrac, 5);

    // Mid-grey insole vs bright white tongue clearly separated
    expect(hexLum(layout.insoleColor)).toBeGreaterThan(85);
    expect(hexLum(layout.insoleColor)).toBeLessThan(175);
    expect(hexLum(layout.tongueColor)).toBeGreaterThan(195);
  });

  test('handles side-view sneaker cutouts for both toeLeft=true and toeLeft=false', () => {
    for (const toeLeft of [true, false]) {
      const w = 320;
      const h = 160;
      const buf = makeImageBuffer(w, h, (x, y) => {
        const nx = x / w;
        const ny = y / h;
        if (nx < 0.05 || nx > 0.95 || ny > 0.90) return [0, 0, 0, 0];
        const fromToe = toeLeft ? nx : 1 - nx;
        const topNy = fromToe < 0.45 ? 0.56 : 0.16;
        if (ny < topNy) return [0, 0, 0, 0];
        return [240, 242, 246, 255];
      });
      const layout = extractShoePhotoLayout(buf, w, h);
      expect(layout.mode).toBe('side');
      expect(layout.toeLeft).toBe(toeLeft);
      expect(layout.isOverheadTopDown).toBe(false);
      expect(layout.box.pixelBox.bw).toBeGreaterThan(200);
    }
  });
});

describe('shoeUVAnatomical — Issue #2 (atlas + side preservation) & Issue #3 (zero insole on tongue)', () => {
  const frame = {
    z0: -0.085,
    z1: 0.215,
    xMin: 0.09,
    xMax: 0.21,
    yMin: -0.006,
    yMax: 0.105,
    ankleZ: -0.005,
    tongueStartZ: 0.0,
  };

  test('overhead direct fallback NEVER maps tongue into ankle/insole cavity for both toeUp=true and toeUp=false', () => {
    for (const toeUp of [true, false]) {
      const box = {
        u0: 0.05,
        u1: 0.45,
        v0: 0.04,
        v1: 0.96,
        toeUp,
        isOverheadTopDown: true,
        cavityBackFrac: 0.09,
        cavityFrontFrac: 0.34,
        tongueBackFrac: 0.36,
        tongueFrontFrac: 0.47,
      };
      const layout = { mode: 'top', toeUp, isOverheadTopDown: true, box };
      const [, vCrest] = shoeUVAnatomical(1, 0.15, 0.10, -0.002, frame, layout, {
        isTongue: true,
        tongueCrestT: 1.0,
        archU: 0.5,
      });
      const [, vBase] = shoeUVAnatomical(1, 0.15, 0.085, 0.025, frame, layout, {
        isTongue: true,
        tongueCrestT: 0.0,
        archU: 0.5,
      });

      // Convert sampled v back into fracFromHeel [0..1]
      const vSpan = box.v1 - box.v0;
      const fracCrest = toeUp ? (box.v1 - vCrest) / vSpan : (vCrest - box.v0) / vSpan;
      const fracFromHeelCrest = 1 - fracCrest;
      const fracBase = toeUp ? (box.v1 - vBase) / vSpan : (vBase - box.v0) / vSpan;
      const fracFromHeelBase = 1 - fracBase;

      // Strictly forward of cavityFrontFrac (0.34)!
      expect(fracFromHeelCrest).toBeGreaterThan(box.cavityFrontFrac + 0.005);
      expect(fracFromHeelBase).toBeGreaterThan(fracFromHeelCrest);
    }
  });

  test('continuous unwrapped upper atlas separates left/right shoes cleanly and preserves monotonic sidewalls', () => {
    const atlasLayout = {
      mode: 'pair',
      toeUp: true,
      hasUnwrappedUpperAtlas: true,
      hasDedicatedTongueTexture: true,
    };

    // Left shoe (-X, side=-1) stays in [0.015..0.485]; Right shoe (+X, side=+1) stays in [0.515..0.985]
    const [uLeftOuter, vHeel] = shoeUVAnatomical(-1, -0.20, 0.04, -0.08, frame, atlasLayout, { atlasU: 0.0 });
    const [uLeftInner, vMid] = shoeUVAnatomical(-1, -0.10, 0.04, 0.06, frame, atlasLayout, { atlasU: 1.0 });
    const [uRightInner, vToe] = shoeUVAnatomical(1, 0.10, 0.04, 0.21, frame, atlasLayout, { atlasU: 0.0 });
    const [uRightOuter] = shoeUVAnatomical(1, 0.20, 0.04, 0.06, frame, atlasLayout, { atlasU: 1.0 });

    expect(uLeftOuter).toBeCloseTo(0.015, 3);
    expect(uLeftInner).toBeCloseTo(0.485, 3);
    expect(uRightInner).toBeCloseTo(0.515, 3);
    expect(uRightOuter).toBeCloseTo(0.985, 3);

    // Monotonic heel -> mid -> toe along V (zero V-chevron reversal!)
    expect(vHeel).toBeLessThan(vMid);
    expect(vMid).toBeLessThan(vToe);
    expect(vToe).toBeGreaterThan(0.94);
  });
});

describe('createRealisticFootwearGeometry — Issue #1 sculpted last, Issue #2/#3 groups & regressions', () => {
  test('produces smooth rounded anatomical toe box (zero flat front cliff) and natural low-top tongue height', () => {
    for (const isMale of [true, false]) {
      const anatomy = getFootAnatomy(isMale);
      const geo = createRealisticFootwearGeometry({
        isMale,
        spec: { kind: 'sneaker', soleThickness: 0.024 },
        layout: {
          mode: 'pair',
          toeUp: true,
          isOverheadTopDown: true,
          hasUnwrappedUpperAtlas: true,
          hasDedicatedTongueTexture: true,
        },
        standalone: true,
      });

      expect(geo.userData.hasSculptedClosedLast).toBe(true);
      expect(geo.userData.hasDedicatedTongueGroup).toBe(true);

      // 4 material groups: 0=upper, 1=sole, 2=collar/footbed, 3=dedicated tongue
      const matIndices = new Set(geo.groups.map((g) => g.materialIndex));
      expect(matIndices).toEqual(new Set([0, 1, 2, 3]));

      const pos = geo.getAttribute('position');
      const uv = geo.getAttribute('uv');
      const idx = geo.getIndex();

      // Inspect +X shoe vertices by group
      const upperVerts = [];
      const tongueVerts = [];
      let liningMaxZ = -Infinity;
      let maxTongueY = -Infinity;
      for (const grp of geo.groups) {
        for (let k = grp.start; k < grp.start + grp.count; k++) {
          const vi = idx.getX(k);
          const x = pos.getX(vi);
          const y = pos.getY(vi);
          const z = pos.getZ(vi);
          if (x <= 0) continue;
          if (grp.materialIndex === 0) {
            upperVerts.push({ x, y, z, u: uv.getX(vi), v: uv.getY(vi) });
          } else if (grp.materialIndex === 2) {
            if (z > liningMaxZ) liningMaxZ = z;
          } else if (grp.materialIndex === 3) {
            tongueVerts.push({ x, y, z, u: uv.getX(vi), v: uv.getY(vi) });
            if (y > maxTongueY) maxTongueY = y;
          }
        }
      }

      // Group 2 lining/footbed stays strictly behind ankleZ
      expect(liningMaxZ).toBeLessThan(anatomy.ankleZ);

      // Low-top sneaker tongue stays flush & natural (no protruding tab or 15cm shark fin!)
      expect(maxTongueY).toBeGreaterThan(anatomy.ankleY + 0.008);
      expect(maxTongueY).toBeLessThan(anatomy.ankleY + 0.019);

      // Dedicated tongue UVs are upright, non-mirrored, strictly in [0.04..0.96]
      expect(tongueVerts.length).toBeGreaterThan(40);
      let leftU = 0, leftN = 0, rightU = 0, rightN = 0;
      const tMidX = tongueVerts.reduce((s, p) => s + p.x, 0) / tongueVerts.length;
      for (const p of tongueVerts) {
        expect(p.u).toBeGreaterThanOrEqual(0.039);
        expect(p.u).toBeLessThanOrEqual(0.961);
        expect(p.v).toBeGreaterThanOrEqual(0.039);
        expect(p.v).toBeLessThanOrEqual(0.961);
        if (p.x < tMidX - 0.005) { leftU += p.u; leftN++; }
        if (p.x > tMidX + 0.005) { rightU += p.u; rightN++; }
      }
      expect(leftU / leftN).toBeLessThan(rightU / rightN);

      // Smooth rounded toe box: monotonic width taper across front toe slices down to rounded tip
      const maxZ = Math.max(...upperVerts.map((p) => p.z));
      const sliceWidth = (zTarget, tol = 0.004) => {
        const band = upperVerts.filter((p) => Math.abs(p.z - zTarget) <= tol);
        if (band.length < 2) return 0;
        return Math.max(...band.map((p) => p.x)) - Math.min(...band.map((p) => p.x));
      };
      const wBall = sliceWidth(anatomy.ballZ);
      const wMidToe = sliceWidth((anatomy.ballZ + maxZ) * 0.5);
      const wNearTip = sliceWidth(maxZ - 0.006, 0.003);
      const wVeryTip = sliceWidth(maxZ - 0.001, 0.0015);

      expect(wBall).toBeGreaterThan(0.090);
      expect(wMidToe).toBeGreaterThan(wNearTip);
      expect(wNearTip).toBeGreaterThan(wVeryTip);
      // Very front tip narrows cleanly to a rounded apex (no blunt 6cm squared nose!)
      expect(wVeryTip).toBeLessThan(wBall * 0.42);
    }
  });

  test('encloses male & female bare avatar feet without toe/instep/lateral poke-through when worn (sneaker & loafer)', () => {
    for (const kind of ['sneaker', 'loafer']) {
      for (const [isMale, profile] of [
        [true, FOOT_PROFILE_MALE],
        [false, FOOT_PROFILE_FEMALE],
      ]) {
        const anatomy = getFootAnatomy(isMale);
        const geo = createRealisticFootwearGeometry({
          isMale,
          spec: { kind, soleThickness: kind === 'sneaker' ? 0.024 : 0.014 },
          layout: { mode: 'pair', toeUp: false, hasUnwrappedUpperAtlas: true, hasDedicatedTongueTexture: true },
          standalone: false,
        });
        const pos = geo.getAttribute('position');
        const idx = geo.getIndex();
        const rightPts = [];
        for (const grp of geo.groups) {
          if (grp.materialIndex !== 0 && grp.materialIndex !== 1) continue;
          for (let k = grp.start; k < grp.start + grp.count; k++) {
            const vi = idx.getX(k);
            const x = pos.getX(vi);
            if (x > 0) rightPts.push({ x, y: pos.getY(vi), z: pos.getZ(vi) });
          }
        }

        // Check every foot profile knot from heel to toe is laterally enclosed, and forefoot dorsum is cleared
        for (const knot of profile) {
          const band = rightPts.filter((p) => Math.abs(p.z - knot.z) <= 0.012);
          expect(band.length).toBeGreaterThan(4);
          const minX = Math.min(...band.map((p) => p.x));
          const maxX = Math.max(...band.map((p) => p.x));
          expect(minX).toBeLessThanOrEqual(knot.x0 - 0.002);
          expect(maxX).toBeGreaterThanOrEqual(knot.x1 + 0.002);
          if (knot.z >= anatomy.ankleZ + 0.045) {
            const maxY = Math.max(...band.map((p) => p.y));
            expect(maxY).toBeGreaterThanOrEqual(knot.top + 0.003);
          }
        }
      }
    }
  });

  test('preserves backward-compatible 3-group output when hasDedicatedTongueTexture is not set and supports all archetypes', () => {
    const legacySneaker = createRealisticFootwearGeometry({
      isMale: true,
      spec: { kind: 'sneaker' },
      layout: { mode: 'pair', toeUp: false },
      standalone: true,
    });
    expect(new Set(legacySneaker.groups.map((g) => g.materialIndex))).toEqual(new Set([0, 1, 2]));

    for (const spec of [
      { kind: 'loafer', soleThickness: 0.014 },
      { kind: 'ankle_boot', soleThickness: 0.020 },
      { kind: 'boot', collar: 0.42, soleThickness: 0.022 },
      { kind: 'heel', heelHeight: 0.08, soleThickness: 0.010 },
      { kind: 'flat', soleThickness: 0.010 },
      { kind: 'sandal', sandalStyle: 'slide', soleThickness: 0.012 },
    ]) {
      const geo = createRealisticFootwearGeometry({ isMale: false, spec, standalone: true });
      const pos = geo.getAttribute('position');
      expect(pos.count).toBeGreaterThan(100);
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
      }
    }
  });
});
