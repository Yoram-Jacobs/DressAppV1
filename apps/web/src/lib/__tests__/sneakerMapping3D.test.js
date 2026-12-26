import {
  extractShoePhotoLayout,
  shoeUVAnatomical,
  createRealisticFootwearGeometry,
  getFootAnatomy,
  normalizeFlatFootwearSpec,
  normalizeFootwearSpecWithLayout,
  computeFootPose,
  createFootwearHardwareGeometry,
  createHeelGeometry,
  poseGeometry,
  resolveFootwearSpec,
  synthesizeShoeSurfaceBuffers,
} from '@/lib/footwearFitting';
import {
  getSandalFootMetrics,
  resolveSandalRecipe,
  evalFootDorsumSurface,
} from '@/lib/sandalBuilder3D';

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

describe('extractShoePhotoLayout', () => {
  test('splits overlapping 3/4 Nike-like pair (4cdc profile), sets heroBoxIndex=1, and detects toeUp=false', () => {
    const w = 313;
    const h = 374;
    const vx = 134;
    const buf = makeImageBuffer(w, h, (x, y) => {
      const ny = y / h;
      // Left shoe [8..134] (partially occluded ~126px), right shoe [134..306] (~172px)
      const leftCenter = 68;
      const rightCenter = 222;

      const leftHalfW = ny < 0.20 ? 18 + ny * 180 : 48 + Math.sin(Math.min(1, ny) * Math.PI * 0.75) * 20;
      const rightHalfW = ny < 0.20 ? 22 + ny * 210 : 54 + Math.sin(Math.min(1, ny) * Math.PI * 0.75) * 34;

      const inLeft = ny >= 0.06 && ny <= 0.94 && Math.abs(x - leftCenter) <= leftHalfW && x <= vx + 2;
      const inRight = ny >= 0.02 && ny <= 0.98 && Math.abs(x - rightCenter) <= rightHalfW && x >= vx - 2;

      // Overlapping valley around vx=134 spans lower mid/forefoot [0.36..0.94]
      const inMidOverlap = Math.abs(x - vx) <= 6 && ny >= 0.36 && ny <= 0.94;
      if (!inLeft && !inRight && !inMidOverlap) return [0, 0, 0, 0];

      if (ny >= 0.90) return [236, 238, 240, 255];
      if (ny <= 0.35) return [52, 54, 60, 255];
      return [178, 180, 184, 255];
    });

    const layout = extractShoePhotoLayout(buf, w, h);
    expect(layout.mode).toBe('pair');
    expect(layout.boxes).toHaveLength(2);
    expect(layout.heroBoxIndex).toBe(1);
    expect(layout.toeUp).toBe(false);
    expect(layout.boxes[0].toeUp).toBe(false);
    expect(layout.boxes[1].toeUp).toBe(false);
    expect(layout.isFrontThreeQuarter).toBe(true);
    expect(parseInt(layout.soleColor.slice(1, 3), 16)).toBeGreaterThan(205);
    expect(parseInt(layout.liningColor.slice(1, 3), 16)).toBeLessThan(90);
  });

  test('preserves pure white sneaker cutout (w_sneakers_white_navy profile) and detects toeUp=true', () => {
    const w = 258;
    const h = 342;
    const buf = makeImageBuffer(w, h, (x, y) => {
      const ny = y / h;
      const inLeft = x >= 16 && x <= 116;
      const inRight = x >= 142 && x <= 242;
      if ((!inLeft && !inRight) || ny < 0.04 || ny > 0.95) return [0, 0, 0, 0];
      const cx = inLeft ? 66 : 192;
      const hw = ny < 0.45 ? 46 : 36;
      if (Math.abs(x - cx) > hw) return [0, 0, 0, 0];
      if (ny >= 0.68 && ny <= 0.88 && Math.abs(x - cx) < 22) {
        return [20, 32, 62, 255];
      }
      return [249, 249, 251, 255];
    });

    const layout = extractShoePhotoLayout(buf, w, h);
    expect(layout.mode).toBe('pair');
    expect(layout.toeUp).toBe(true);
    expect(layout.boxes[0].toeUp).toBe(true);
    expect(layout.boxes[1].toeUp).toBe(true);
    expect(layout.boxes[0].v1 - layout.boxes[0].v0).toBeGreaterThan(0.8);
  });

  test('detects toeUp=false on top-down flat-lay sneaker pair (m_sneakers_navy_white profile)', () => {
    const w = 258;
    const h = 343;
    const buf = makeImageBuffer(w, h, (x, y) => {
      const ny = y / h;
      const inLeft = x >= 18 && x <= 116;
      const inRight = x >= 142 && x <= 240;
      if ((!inLeft && !inRight) || ny < 0.04 || ny > 0.96) return [0, 0, 0, 0];
      const cx = inLeft ? 67 : 191;
      const hw = ny < 0.45 ? 36 : 46;
      if (Math.abs(x - cx) > hw) return [0, 0, 0, 0];
      if (ny >= 0.10 && ny <= 0.30 && Math.abs(x - cx) < 24) {
        return [25, 34, 52, 255];
      }
      return [230, 232, 236, 255];
    });

    const layout = extractShoePhotoLayout(buf, w, h);
    expect(layout.mode).toBe('pair');
    expect(layout.toeUp).toBe(false);
    expect(layout.boxes[0].toeUp).toBe(false);
    expect(layout.boxes[1].toeUp).toBe(false);
  });

  test('does not split a single narrow boot into a pair', () => {
    const w = 140;
    const h = 360;
    const buf = makeImageBuffer(w, h, (x, y) => {
      const ny = y / h;
      if (ny < 0.04 || ny > 0.96) return [0, 0, 0, 0];
      const hw = ny < 0.55 ? 34 : 46;
      if (Math.abs(x - w / 2) > hw) return [0, 0, 0, 0];
      return [38, 36, 36, 255];
    });

    const layout = extractShoePhotoLayout(buf, w, h);
    expect(layout.mode).toBe('top');
    expect(layout.boxes).toBeNull();
    expect(parseInt(layout.soleColor.slice(1, 3), 16)).toBeLessThan(80);
  });

  test('detects side view horizontal shoe and toe direction', () => {
    const w = 320;
    const h = 170;
    const buf = makeImageBuffer(w, h, (x, y) => {
      const nx = x / w;
      const ny = y / h;
      if (nx < 0.06 || nx > 0.94 || ny > 0.90) return [0, 0, 0, 0];
      const topNy = nx < 0.45 ? 0.58 : 0.18;
      if (ny < topNy) return [0, 0, 0, 0];
      return [45, 48, 55, 255];
    });

    const layout = extractShoePhotoLayout(buf, w, h);
    expect(layout.mode).toBe('side');
    expect(layout.toeLeft).toBe(true);
  });
});

describe('shoeUVAnatomical', () => {
  const layout4cdc = {
    mode: 'pair',
    toeUp: false,
    isFrontThreeQuarter: true,
    heroBoxIndex: 1,
    boxes: [
      { u0: 0.02, u1: 0.42, v0: 0.04, v1: 0.95, toeUp: false, isFrontThreeQuarter: true },
      { u0: 0.45, u1: 0.97, v0: 0.03, v1: 0.98, toeUp: false, isFrontThreeQuarter: true },
    ],
  };

  test('maps toe to bottom, upright tongue logo to top on BOTH feet, and avoids duplicate logo on heel', () => {
    const bx = layout4cdc.boxes[1];
    for (const side of [-1, 1]) {
      const frame = {
        z0: -0.08,
        z1: 0.206,
        xMin: side > 0 ? 0.04 : -0.14,
        xMax: side > 0 ? 0.14 : -0.04,
        yMin: -0.006,
        yMax: 0.111,
        ankleZ: -0.005,
      };
      const xL = frame.xMin + 0.015;
      const xR = frame.xMax - 0.015;
      const xMid = (frame.xMin + frame.xMax) * 0.5;

      const [uLeftTongue, vTongue] = shoeUVAnatomical(side, xL, 0.105, -0.005, frame, layout4cdc);
      const [uRightTongue] = shoeUVAnatomical(side, xR, 0.105, -0.005, frame, layout4cdc);
      const [, vLaces] = shoeUVAnatomical(side, xMid, 0.075, 0.075, frame, layout4cdc);
      const [, vToe] = shoeUVAnatomical(side, xMid, 0.035, 0.204, frame, layout4cdc);
      const [, vHeel] = shoeUVAnatomical(side, xMid, 0.09, -0.076, frame, layout4cdc);

      // Both feet sample heroBoxIndex = 1 cleanly
      expect(uLeftTongue).toBeGreaterThanOrEqual(bx.u0);
      expect(uRightTongue).toBeLessThanOrEqual(bx.u1);
      // Non-mirrored left-to-right text reading across tongue on BOTH feet
      expect(uLeftTongue).toBeLessThan(uRightTongue);
      // Monotonic top-to-bottom progression: tongue -> laces -> toe
      expect(vTongue).toBeGreaterThan(bx.v0 + 0.78 * (bx.v1 - bx.v0));
      expect(vTongue).toBeGreaterThan(vLaces);
      expect(vLaces).toBeGreaterThan(vToe);
      expect(vToe).toBeLessThan(bx.v0 + 0.18 * (bx.v1 - bx.v0));
      // Back heel samples the clean forefoot knit weave zone, well below the top tongue logo [0.74..0.92]
      expect(vHeel).toBeLessThan(bx.v0 + 0.35 * (bx.v1 - bx.v0));
      expect(vHeel).toBeGreaterThan(bx.v0 + 0.12 * (bx.v1 - bx.v0));

      // Side quarters orient horizontal Z along U and vertical wallElev along V strictly inside clean vamp band [0.12..0.36]
      const [uQuarterFront, vQuarterMidF] = shoeUVAnatomical(side, frame.xMin + 0.01, 0.06, -0.02, frame, layout4cdc, {
        archU: 0.12,
        wallElev: 0.5,
      });
      const [uQuarterBack, vQuarterMidB] = shoeUVAnatomical(side, frame.xMin + 0.01, 0.06, -0.07, frame, layout4cdc, {
        archU: 0.12,
        wallElev: 0.5,
      });
      expect(vQuarterMidF).toBeLessThan(bx.v0 + 0.36 * (bx.v1 - bx.v0));
      expect(vQuarterMidB).toBeLessThan(bx.v0 + 0.36 * (bx.v1 - bx.v0));
      expect(Math.abs(uQuarterFront - uQuarterBack) / (bx.u1 - bx.u0)).toBeGreaterThan(0.025);

      const [, vQuarterBot] = shoeUVAnatomical(side, frame.xMin + 0.01, 0.02, -0.04, frame, layout4cdc, {
        archU: 0.12,
        wallElev: 0.05,
      });
      const [, vQuarterTop] = shoeUVAnatomical(side, frame.xMin + 0.01, 0.09, -0.04, frame, layout4cdc, {
        archU: 0.12,
        wallElev: 0.95,
      });
      expect(vQuarterTop - vQuarterBot).toBeGreaterThan(0.08 * (bx.v1 - bx.v0));

      const [uWall0] = shoeUVAnatomical(side, frame.xMin + 0.002, 0.03, 0.16, frame, layout4cdc, {
        archU: 0.0,
        wallElev: 0.0,
      });
      const [uWall3] = shoeUVAnatomical(side, frame.xMin + 0.002, 0.05, 0.16, frame, layout4cdc, {
        archU: 0.25,
        wallElev: 0.55,
      });
      expect(Math.abs(uWall0 - uWall3)).toBeGreaterThan(0.04);
    }
  });

  test('inverts v cleanly when toeUp is true', () => {
    const frame = {
      z0: -0.08,
      z1: 0.206,
      xMin: 0.04,
      xMax: 0.14,
      yMin: -0.006,
      yMax: 0.111,
      ankleZ: -0.005,
    };
    const layoutToeUp = {
      mode: 'top',
      toeUp: true,
      box: { u0: 0.1, u1: 0.9, v0: 0.05, v1: 0.95, toeUp: true },
    };
    const [, vToe] = shoeUVAnatomical(1, 0.09, 0.035, 0.204, frame, layoutToeUp);
    const [, vTongue] = shoeUVAnatomical(1, 0.09, 0.105, -0.005, frame, layoutToeUp);
    expect(vToe).toBeGreaterThan(0.80);
    expect(vTongue).toBeLessThan(0.25);
  });
});

describe('createRealisticFootwearGeometry', () => {
  function assertValidGeometry(geo) {
    const pos = geo.getAttribute('position');
    const norm = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    expect(pos.count).toBeGreaterThan(100);
    for (let i = 0; i < pos.count; i++) {
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getY(i))).toBe(true);
      expect(Number.isFinite(pos.getZ(i))).toBe(true);
      expect(Number.isFinite(norm.getX(i))).toBe(true);
      expect(Number.isFinite(norm.getY(i))).toBe(true);
      expect(Number.isFinite(norm.getZ(i))).toBe(true);
      expect(Number.isFinite(uv.getX(i))).toBe(true);
      expect(Number.isFinite(uv.getY(i))).toBe(true);
    }
    geo.computeBoundingBox();
    return geo.boundingBox;
  }

  test('builds multi-zone male sneaker aligned to avatar foot bounds with no NaN attributes', () => {
    const anatomy = getFootAnatomy(true);
    const spec = { kind: 'sneaker', soleThickness: 0.024 };
    const realistic = createRealisticFootwearGeometry({
      isMale: true,
      spec,
      layout: { mode: 'pair', toeUp: false, boxes: null },
      standalone: true,
    });

    const rBox = assertValidGeometry(realistic);

    // Group 0 (upper), Group 1 (sole), Group 2 (lining)
    const groupMats = new Set(realistic.groups.map((g) => g.materialIndex));
    expect(groupMats.has(0)).toBe(true);
    expect(groupMats.has(1)).toBe(true);
    expect(groupMats.has(2)).toBe(true);
    expect(groupMats.size).toBe(3);

    // Aligned closely to avatar foot envelope in X and Z, flush ground contact at -soleThickness
    const expectedMaxX = Math.max(...anatomy.profile.map((p) => p.x1)) + 0.0095;
    const expectedMinX = -expectedMaxX;
    expect(Math.abs(rBox.min.x - expectedMinX)).toBeLessThan(0.015);
    expect(Math.abs(rBox.max.x - expectedMaxX)).toBeLessThan(0.015);
    expect(Math.abs(rBox.min.z - (anatomy.heelZ - 0.012))).toBeLessThan(0.015);
    expect(Math.abs(rBox.max.z - (anatomy.toeZ + 0.012))).toBeLessThan(0.015);
    expect(rBox.min.y).toBeLessThan(-0.020);
    expect(rBox.min.y).toBeGreaterThan(-0.045);

    // Group 2 interior lining remains behind the front tongue crest so tongue text is never clipped
    const pos = realistic.getAttribute('position');
    const idx = realistic.getIndex();
    let liningMaxZ = -Infinity;
    for (const grp of realistic.groups) {
      if (grp.materialIndex !== 2) continue;
      for (let k = grp.start; k < grp.start + grp.count; k++) {
        const vi = idx.getX(k);
        const pz = pos.getZ(vi);
        if (pz > liningMaxZ) liningMaxZ = pz;
      }
    }
    expect(liningMaxZ).toBeLessThan(anatomy.ankleZ);

    // Watertight toe & heel seams: Group 0 (upper) and Group 1 (sole) share exact welt-plane apexes
    const group0Verts = [];
    let soleToeApex = null;
    let soleHeelApex = null;
    for (const grp of realistic.groups) {
      for (let k = grp.start; k < grp.start + grp.count; k++) {
        const vi = idx.getX(k);
        const vx = pos.getX(vi);
        if (vx <= 0) continue; // inspect right-side shoe cleanly
        const pt = { x: vx, y: pos.getY(vi), z: pos.getZ(vi) };
        if (grp.materialIndex === 0) {
          group0Verts.push(pt);
        } else if (grp.materialIndex === 1) {
          if (!soleToeApex || pt.z > soleToeApex.z) soleToeApex = pt;
          if (!soleHeelApex || pt.z < soleHeelApex.z) soleHeelApex = pt;
        }
      }
    }
    const minDistToGroup0 = (target) =>
      group0Verts.reduce(
        (best, p) => Math.min(best, Math.hypot(p.x - target.x, p.y - target.y, p.z - target.z)),
        Infinity
      );
    expect(soleToeApex).not.toBeNull();
    expect(soleHeelApex).not.toBeNull();
    expect(minDistToGroup0(soleToeApex)).toBeLessThan(1e-5);
    expect(minDistToGroup0(soleHeelApex)).toBeLessThan(1e-5);

    // Rounded athletic sneaker last: toe box (at z ~ toeZ) and heel (at z ~ heelZ) are full & rounded, not a pointed wedge
    const toeBand = group0Verts.filter((p) => p.z >= anatomy.toeZ - 0.006 && p.z <= anatomy.toeZ + 0.004);
    const toeMinX = Math.min(...toeBand.map((p) => p.x));
    const toeMaxX = Math.max(...toeBand.map((p) => p.x));
    expect(toeMaxX - toeMinX).toBeGreaterThan(0.062);
    expect(toeMinX).toBeLessThan(0.104);
    expect(toeMaxX).toBeGreaterThan(0.165);

    const heelBand = group0Verts.filter((p) => p.z <= anatomy.heelZ + 0.006 && p.z >= anatomy.heelZ - 0.004);
    const heelMinX = Math.min(...heelBand.map((p) => p.x));
    const heelMaxX = Math.max(...heelBand.map((p) => p.x));
    expect(heelMaxX - heelMinX).toBeGreaterThan(0.050);
  });

  test('supports worn sneakers, sandals, heels, flats, loafers, and boots cleanly', () => {
    for (const [isMale, spec, standalone] of [
      [false, { kind: 'sneaker', soleThickness: 0.024 }, false],
      [false, { kind: 'sandal', sandalStyle: 'tstrap', heelHeight: 0.04, soleThickness: 0.01 }, true],
      [false, { kind: 'heel', heelHeight: 0.08, soleThickness: 0.01 }, true],
      [true, { kind: 'loafer', soleThickness: 0.014 }, true],
      [true, { kind: 'ankle_boot', soleThickness: 0.020 }, false],
      [false, { kind: 'boot', collar: 0.40, soleThickness: 0.022 }, false],
    ]) {
      const geo = createRealisticFootwearGeometry({ isMale, spec, standalone });
      const box = assertValidGeometry(geo);
      const groupMats = new Set(geo.groups.map((g) => g.materialIndex));
      expect(groupMats.has(0)).toBe(true);
      expect(groupMats.has(1)).toBe(true);
      if (spec.kind === 'boot') {
        expect(box.max.y).toBeGreaterThan(0.35);
        expect(groupMats.has(2)).toBe(true);
      } else if (spec.kind === 'ankle_boot') {
        expect(box.max.y).toBeGreaterThan(0.13);
        expect(groupMats.has(2)).toBe(true);
      }
    }
  });

  test('ankle_boot and boot have rounded toe/heel domes, lined collar (Group 2), and smooth heel-to-shaft transition', () => {
    for (const [isMale, spec] of [
      [true, { kind: 'ankle_boot', soleThickness: 0.020 }],
      [false, { kind: 'boot', collar: 0.40, soleThickness: 0.022 }],
    ]) {
      const geo = createRealisticFootwearGeometry({ isMale, spec, standalone: true });
      assertValidGeometry(geo);
      const groupMats = new Set(geo.groups.map((g) => g.materialIndex));
      expect(groupMats.has(0)).toBe(true);
      expect(groupMats.has(1)).toBe(true);
      expect(groupMats.has(2)).toBe(true);

      const pos = geo.getAttribute('position');
      const idx = geo.getIndex();
      const anatomy = getFootAnatomy(isMale);
      const group0Verts = [];
      let soleToeApex = null;
      let soleHeelApex = null;
      for (const grp of geo.groups) {
        for (let k = grp.start; k < grp.start + grp.count; k++) {
          const vi = idx.getX(k);
          const vx = pos.getX(vi);
          if (vx <= 0) continue;
          const pt = { x: vx, y: pos.getY(vi), z: pos.getZ(vi) };
          if (grp.materialIndex === 0) {
            group0Verts.push(pt);
          } else if (grp.materialIndex === 1) {
            if (!soleToeApex || pt.z > soleToeApex.z) soleToeApex = pt;
            if (!soleHeelApex || pt.z < soleHeelApex.z) soleHeelApex = pt;
          }
        }
      }
      const minDistToGroup0 = (target) =>
        group0Verts.reduce(
          (best, p) => Math.min(best, Math.hypot(p.x - target.x, p.y - target.y, p.z - target.z)),
          Infinity
        );
      expect(minDistToGroup0(soleToeApex)).toBeLessThan(1e-5);
      expect(minDistToGroup0(soleHeelApex)).toBeLessThan(1e-5);

      const toeBand = group0Verts.filter((p) => p.z >= anatomy.toeZ - 0.006 && p.z <= anatomy.toeZ + 0.004);
      const toeMinX = Math.min(...toeBand.map((p) => p.x));
      const toeMaxX = Math.max(...toeBand.map((p) => p.x));
      expect(toeMaxX - toeMinX).toBeGreaterThan(isMale ? 0.060 : 0.056);

      // Collar shaft centerline must align closely with the foot's own centerline (no sideways cylinder offset)
      const collarBand = group0Verts.filter((p) => p.y > (spec.kind === 'ankle_boot' ? 0.13 : 0.34));
      expect(collarBand.length).toBeGreaterThan(8);
      const collarMinX = Math.min(...collarBand.map((p) => p.x));
      const collarMaxX = Math.max(...collarBand.map((p) => p.x));
      const collarCx = 0.5 * (collarMinX + collarMaxX);
      const footMidBand = group0Verts.filter((p) => Math.abs(p.z - anatomy.ankleZ) < 0.025 && p.y < 0.04);
      const footCx = 0.5 * (Math.min(...footMidBand.map((p) => p.x)) + Math.max(...footMidBand.map((p) => p.x)));
      expect(Math.abs(collarCx - footCx)).toBeLessThan(spec.kind === 'ankle_boot' ? 0.008 : 0.030);
    }
  });

  test('normalizeFlatFootwearSpec flattens no-heel Chelsea boots while preserving heeled boots', () => {
    const flatChelsea = normalizeFlatFootwearSpec(
      { kind: 'ankle_boot', heelHeight: 0.025, soleThickness: 0.02 },
      'Sturdy Black Leather Australian Pull-On Boots'
    );
    expect(flatChelsea.heelHeight).toBe(0);

    const heeledBoot = normalizeFlatFootwearSpec(
      { kind: 'ankle_boot', heelHeight: 0.06, soleThickness: 0.014 },
      'High Heel Leather Ankle Boot'
    );
    expect(heeledBoot.heelHeight).toBe(0.06);
  });

  test('renders flat safety shoes, sneakers, loafers, and platforms level on the ground without raised-heel tilt', () => {
    const flatCases = [
      {
        name: 'נעלי בטיחות אפורות עם סוליה עבה',
        footwear_anatomy: { silhouette: 'closed_shoe', sole_type: 'lug_sole', heel_height_cm: 3 },
      },
      {
        name: 'Gray Lace-Up Safety Shoes',
        heel_height_cm: 2.5,
        footwear_anatomy: { silhouette: 'closed_shoe', sole_type: 'athletic', heel_height_cm: 2.5 },
      },
      {
        name: 'נעליים אפורות',
        footwear_anatomy: { silhouette: 'closed_shoe', sole_type: 'lug_sole', heel_height_cm: 2.5 },
      },
      {
        name: 'Classic Brown Leather Oxfords',
      },
      {
        name: 'Chunky Platform Creeper Sneakers',
        footwear_anatomy: { silhouette: 'closed_shoe', sole_type: 'flatform', heel_height_cm: 3.5 },
      },
      {
        name: 'נעלי ריצה אפורות',
        footwear_anatomy: { silhouette: 'closed_shoe', sole_type: 'athletic', heel_height_cm: 3.5 },
      },
      {
        name: 'Running Shoes',
        heel_height_cm: 3.2,
      },
      {
        name: 'Sport Shoes',
        footwear_anatomy: { silhouette: 'closed_shoe', heel_height_cm: 3.0 },
      },
      {
        name: 'נעלי טיולים',
        footwear_anatomy: { silhouette: 'closed_shoe', sole_type: 'lug_sole', heel_height_cm: 3.0 },
      },
      {
        name: 'Ballet Flats',
        footwear_anatomy: { silhouette: 'closed_shoe', sole_type: 'flat_leather', heel_height_cm: 2.0 },
      },
      {
        name: 'סנדלים שטוחים',
        footwear_anatomy: { silhouette: 'slide_double', sole_type: 'contoured_cork', heel_height_cm: 2.5 },
      },
      {
        name: 'Sport Velcro Sandals',
        footwear_anatomy: { silhouette: 'sport_velcro', heel_height_cm: 3.0 },
      },
      {
        name: 'Brown Leather Flip Flops',
        footwear_anatomy: { silhouette: 'thong_flipflop', sole_type: 'flat_leather', heel_height_cm: 2.0 },
      },
      {
        name: 'Leather Slides',
        heel_height_cm: 2.5,
      },
    ];

    for (const item of flatCases) {
      const spec = normalizeFlatFootwearSpec(resolveFootwearSpec(item), item.name);
      expect(spec.heelHeight).toBe(0);

      const pose = computeFootPose(false, spec.heelHeight, spec.soleThickness);
      expect(pose.active).toBe(false);
      expect(pose.theta).toBe(0);
      expect(createHeelGeometry({ isMale: false, spec, pose })).toBeNull();

      if (spec.kind === 'sandal') {
        const recipe = resolveSandalRecipe(spec, {});
        expect(recipe.heelHeight).toBe(0);
        expect(['flat_leather', 'contoured_cork', 'flatform']).toContain(recipe.soleType);
        const sGeo = poseGeometry(
          createRealisticFootwearGeometry({ isMale: false, spec, standalone: true }),
          pose
        );
        const sPos = sGeo.getAttribute('position');
        const sIdx = sGeo.getIndex();
        const anat = getFootAnatomy(false);
        let sHeelY = Infinity;
        let sBallY = Infinity;
        for (const grp of sGeo.groups) {
          if (grp.materialIndex !== 1) continue;
          for (let k = grp.start; k < grp.start + grp.count; k++) {
            const vi = sIdx.getX(k);
            const z = sPos.getZ(vi);
            const y = sPos.getY(vi);
            if (Math.abs(z - anat.heelContactZ) < 0.02) sHeelY = Math.min(sHeelY, y);
            if (Math.abs(z - anat.ballZ) < 0.02) sBallY = Math.min(sBallY, y);
          }
        }
        expect(Math.abs(sHeelY - sBallY)).toBeLessThan(0.001);
        sGeo.dispose?.();
      }
    }

    // Side-view flat running shoe (bh/bw ≈ 0.56, solid sole) must not false-trigger a 7.5cm wedge heel
    const sw = 240;
    const sh = 140;
    const flatSideBuf = makeImageBuffer(sw, sh, (x, y) => {
      if (x >= 20 && x <= 220 && y >= 14 && y <= 126) {
        return [120, 122, 125, 255];
      }
      return [0, 0, 0, 0];
    });
    const flatSideLayout = extractShoePhotoLayout(flatSideBuf, sw, sh);
    expect(flatSideLayout.mode).toBe('side');
    expect(flatSideLayout.detectedHeelStyle).toBeNull();

    // Verify posed safety-shoe outsole sits flat horizontally from heel to ball
    const safetyItem = flatCases[0];
    const safetySpec = normalizeFootwearSpecWithLayout(
      normalizeFlatFootwearSpec(resolveFootwearSpec(safetyItem), safetyItem.name),
      { mode: 'pair', hasOverheadCavity: true, detectedHeelStyle: 'block' },
      safetyItem.name
    );
    expect(safetySpec.kind).toBe('sneaker');
    expect(safetySpec.heelHeight).toBe(0);

    const safetyPose = computeFootPose(false, safetySpec.heelHeight, safetySpec.soleThickness);
    const geo = poseGeometry(
      createRealisticFootwearGeometry({ isMale: false, spec: safetySpec, standalone: true }),
      safetyPose
    );
    const pos = geo.getAttribute('position');
    const idx = geo.getIndex();
    const anatomy = getFootAnatomy(false);
    let heelSoleMinY = Infinity;
    let ballSoleMinY = Infinity;
    for (const grp of geo.groups) {
      if (grp.materialIndex !== 1) continue;
      for (let k = grp.start; k < grp.start + grp.count; k++) {
        const vi = idx.getX(k);
        const z = pos.getZ(vi);
        const y = pos.getY(vi);
        if (Math.abs(z - anatomy.heelContactZ) < 0.02) heelSoleMinY = Math.min(heelSoleMinY, y);
        if (Math.abs(z - anatomy.ballZ) < 0.02) ballSoleMinY = Math.min(ballSoleMinY, y);
      }
    }
    expect(Math.abs(heelSoleMinY - ballSoleMinY)).toBeLessThan(0.001);
    geo.dispose?.();

    // Overhead wide sneaker pair cutout with tongue/cavity split must never false-trigger detectedHeelStyle
    const w = 220;
    const h = 220;
    const wideOverheadBuf = makeImageBuffer(w, h, (x, y) => {
      if (y < 20 || y > 200) return [0, 0, 0, 0];
      const ny = (y - 20) / 180;
      for (const cx of [58, 162]) {
        const hw = 42; // boxAspect = 85/181 ≈ 0.47 >= 0.42
        const dx = Math.abs(x - cx);
        if (dx <= hw) {
          if (ny >= 0.08 && ny <= 0.30 && dx < 22) return [18, 18, 20, 255];
          if (ny >= 0.62 && ny <= 0.85 && dx < 12) return [0, 0, 0, 0]; // hollow cutout / lace gap
          return [110, 112, 115, 255];
        }
      }
      return [0, 0, 0, 0];
    });
    const wideLayout = extractShoePhotoLayout(wideOverheadBuf, w, h);
    expect(wideLayout.hasOverheadCavity).toBe(true);
    expect(wideLayout.detectedHeelStyle).toBeNull();
  });

  test('restricts ring hardware ornament strictly to ring sandals and keeps plain sandals free of rings', () => {
    // 1. Plain flat leather sandals (from user photo & report)
    const plainGarment = {
      name: 'סנדלי עור שטוחים',
      title: 'סנדלי עור שטוחים',
      description: 'סנדלי עור חומים ושטוחים בעיצוב מינימליסטי.',
      category: 'נעליים',
      subCategory: 'סנדלים',
    };
    const plainSpec = normalizeFlatFootwearSpec(resolveFootwearSpec(plainGarment), plainGarment.title);
    expect(plainSpec.kind).toBe('sandal');
    expect(plainSpec.hasRingHardware).toBe(false);

    // Hardware geometry must be null for plain sandals
    const plainHw = createFootwearHardwareGeometry({
      isMale: false,
      spec: plainSpec,
      layout: { sandalStyle: 'tstrap', hasRingHardware: false },
      pose: null,
    });
    expect(plainHw).toBeNull();

    // 2. Sandal with explicit metal ring hardware
    const ringGarment = {
      name: 'סנדלי עור עם טבעות מתכת',
      title: 'Black leather O-ring detail sandals',
      description: 'סנדלי עור שחורים בעיצוב טבעת מתכת במרכז הרגל.',
      category: 'נעליים',
      subCategory: 'סנדלים',
    };
    const ringSpec = normalizeFlatFootwearSpec(resolveFootwearSpec(ringGarment), ringGarment.title);
    expect(ringSpec.kind).toBe('sandal');
    expect(ringSpec.hasRingHardware).toBe(true);

    const ringHw = createFootwearHardwareGeometry({
      isMale: false,
      spec: ringSpec,
      layout: { sandalStyle: 'tstrap', hasRingHardware: true },
      pose: null,
    });
    expect(ringHw).not.toBeNull();
    expect(ringHw.attributes.position.count).toBeGreaterThan(0);
    ringHw.dispose?.();

    // 3. Realistic footwear geometry builds watertight sole and proper T-strap for plain sandals
    const geo = createRealisticFootwearGeometry({
      isMale: false,
      spec: plainSpec,
      layout: { sandalStyle: 'tstrap', tstrap: true, hasRingHardware: false },
      standalone: true,
    });
    expect(geo.attributes.position.count).toBeGreaterThan(0);
    const groups = geo.groups.map((g) => g.materialIndex);
    expect(groups).toContain(0); // upper T-strap & post
    expect(groups).toContain(1); // capped footbed & sole
    expect(groups).toContain(2); // cupped footbed insole & heel cup lining
    geo.dispose?.();
  });

  test('modular sandal eliminates 3.7cm instep clamp, aligns toe post to cleft, and leaves open heel cup unobstructed', () => {
    const tStrapFa = {
      silhouette: 't_strap',
      sole_type: 'flat_leather',
      heel_height_cm: 1.0,
      platform_height_cm: 1.0,
      toe_style: 'thong_post',
      forefoot_strap: 'toe_post_only',
      instep_strap: 'scalloped_v_collar',
      back_style: 'open_heel_cup',
      strap_width: 'medium',
      hardware: ['micro_studs'],
    };
    const garment = {
      name: 'Flat Brown Leather Studded T-Strap Sandals',
      title: 'סנדלי עור שטוחים',
      category: 'Footwear',
      sub_category: 'Sandals',
      footwear_anatomy: tStrapFa,
    };
    const spec = normalizeFlatFootwearSpec(resolveFootwearSpec(garment), garment.title);
    expect(spec.kind).toBe('sandal');
    expect(spec.hasRingHardware).toBe(false);
    expect(spec.hasStuds).toBe(true);
    expect(spec.hardwareTone).toBe('brass');

    const geo = createRealisticFootwearGeometry({
      isMale: false,
      spec,
      layout: { mode: 'pair', toeUp: false, boxes: null },
      standalone: true,
    });
    assertValidGeometry(geo);

    const pos = geo.getAttribute('position');
    const norm = geo.getAttribute('normal');
    const idx = geo.getIndex();
    const metrics = getSandalFootMetrics(false);

    // Collect right (+X) Group 0 (straps & heel cup) and Group 1 (sole hull) vertices
    const strapPts = [];
    const solePts = [];
    const soleBotNorms = [];
    const heelCupPts = [];
    for (const grp of geo.groups) {
      for (let k = grp.start; k < grp.start + grp.count; k++) {
        const vi = idx.getX(k);
        const x = pos.getX(vi);
        const y = pos.getY(vi);
        const z = pos.getZ(vi);
        if (x <= 0) continue;
        if (grp.materialIndex === 0) {
          strapPts.push({ x, y, z });
          if (z < 0.048 && y > 0.015) heelCupPts.push({ x, y, z, ny: norm.getY(vi), nz: norm.getZ(vi) });
        } else if (grp.materialIndex === 1) {
          solePts.push({ x, y, z, ny: norm.getY(vi) });
          if (y < -0.015) soleBotNorms.push(norm.getY(vi));
        }
      }
    }

    // 1. Outsole hull bottom normals face strictly downward (-Y)
    expect(soleBotNorms.length).toBeGreaterThan(20);
    const avgBotNy = soleBotNorms.reduce((s, v) => s + v, 0) / soleBotNorms.length;
    expect(avgBotNy).toBeLessThan(-0.7);

    // 2. Instep strap clears true anatomical instep height (no 0.045m / 3.7cm height clamp!)
    const zCollarApex = metrics.instepZ + 0.014;
    const instepStraps = strapPts.filter((p) => p.z >= zCollarApex - 0.012 && p.z <= zCollarApex + 0.012);
    expect(instepStraps.length).toBeGreaterThan(10);
    const maxInstepY = Math.max(...instepStraps.map((p) => p.y));
    const bareInstepY = evalFootDorsumSurface(metrics, zCollarApex, -0.08);
    expect(maxInstepY).toBeGreaterThan(0.080);
    expect(maxInstepY).toBeGreaterThan(bareInstepY + 0.004);

    // 3. Toe post sits cleanly in the big-toe / 2nd-toe cleft (~0.159 female) and anchors into footbed
    const toePostPts = strapPts.filter((p) => p.z >= metrics.toeCleftZ - 0.008);
    expect(toePostPts.length).toBeGreaterThan(8);
    const avgPostX = toePostPts.reduce((s, p) => s + p.x, 0) / toePostPts.length;
    expect(Math.abs(avgPostX - metrics.toeCleftX)).toBeLessThan(0.008);
    const minPostY = Math.min(...toePostPts.map((p) => p.y));
    expect(minPostY).toBeLessThan(0.0);

    // 4. Open heel cup leaves ankle center completely unobstructed (no arched beak over y > 0.03 in heel core)
    const blockingCore = heelCupPts.filter(
      (p) => Math.abs(p.x - 0.168) < 0.015 && p.z > metrics.heelBackZ + 0.015 && p.y > 0.045
    );
    expect(blockingCore.length).toBe(0);

    // Back center of heel cup points backward (-Z)
    const backCenterPts = heelCupPts.filter(
      (p) => Math.abs(p.x - 0.170) < 0.014 && p.z < metrics.heelBackZ + 0.005
    );
    expect(backCenterPts.length).toBeGreaterThan(4);
    geo.dispose?.();

    // 5. Stud hardware generates cleanly when micro_studs present, and null when stripped
    const studHw = createFootwearHardwareGeometry({ isMale: false, spec, layout: {}, pose: null });
    expect(studHw).not.toBeNull();
    expect(studHw.attributes.position.count).toBeGreaterThan(50);
    studHw.dispose?.();
  });

  test('supports all modular sandal archetypes via footwear_anatomy tags and buckle never triggers floating rings', () => {
    const archetypes = [
      { silhouette: 't_strap', back_style: 'open_heel_cup', hardware: ['none'] },
      { silhouette: 'thong_flipflop', sole_type: 'flat_leather', hardware: ['none'] },
      { silhouette: 'slide_single', sole_type: 'flat_leather', hardware: ['none'] },
      { silhouette: 'slide_double', sole_type: 'contoured_cork', hardware: ['buckle'] },
      { silhouette: 'criss_cross', sole_type: 'flatform', platform_height_cm: 3.5, hardware: ['none'] },
      { silhouette: 'ankle_strap', sole_type: 'block_heel', heel_height_cm: 7.0, back_style: 'ankle_strap', hardware: ['ankle_buckle'] },
      { silhouette: 'wedge_sandal', sole_type: 'wedge', heel_height_cm: 7.5, hardware: ['none'] },
      { silhouette: 'gladiator', back_style: 'lace_up_calf', hardware: ['none'] },
    ];

    archetypes.forEach((fa) => {
      const garment = {
        name: `Test ${fa.silhouette}`,
        category: 'Footwear',
        sub_category: 'Sandals',
        footwear_anatomy: fa,
      };
      const spec = normalizeFlatFootwearSpec(resolveFootwearSpec(garment), garment.name);
      expect(spec.kind).toBe('sandal');
      expect(spec.hasRingHardware).toBe(false);

      const recipe = resolveSandalRecipe(spec, {});
      expect(recipe.hardware).not.toContain('metal_ring');

      for (const isMale of [false, true]) {
        const geo = createRealisticFootwearGeometry({ isMale, spec, layout: {}, standalone: true });
        assertValidGeometry(geo);
        const mats = new Set(geo.groups.map((g) => g.materialIndex));
        expect(mats.has(0)).toBe(true);
        expect(mats.has(1)).toBe(true);
        expect(mats.has(2)).toBe(true);
        geo.dispose?.();
      }

      const hw = createFootwearHardwareGeometry({ isMale: false, spec, layout: {}, pose: null });
      if (fa.hardware.includes('none')) {
        expect(hw).toBeNull();
      } else {
        expect(hw).not.toBeNull();
        hw.dispose?.();
      }
    });
  });

  test('detects solid-footbed top-down T-strap, recessed heel cavity, and leather footbedColor', () => {
    const w = 320;
    const h = 380;
    // Synthesize pair of top-down leather sandals (toeUp=false, darker heel cavity, cognac footbed, slightly darker T-strap ridge)
    const buf = makeImageBuffer(w, h, (x, y) => {
      const ny = y / h;
      const inLeft = x >= 22 && x <= 142;
      const inRight = x >= 178 && x <= 298;
      if ((!inLeft && !inRight) || ny < 0.05 || ny > 0.94) return [0, 0, 0, 0];
      const cx = inLeft ? 82 : 238;
      const hw = ny < 0.42 ? 46 : ny < 0.78 ? 55 : 40;
      if (Math.abs(x - cx) > hw) return [0, 0, 0, 0];

      // Dark recessed heel cavity near top (ny in [0.06..0.24]) bordered by lighter heel walls
      if (ny < 0.24 && Math.abs(x - cx) < hw * 0.52) {
        return [52, 30, 22, 255];
      }
      // Subtle darker center T-strap stem in forefoot/midfoot (ny in [0.40..0.80])
      if (ny >= 0.40 && ny <= 0.80 && Math.abs(x - cx) <= 7) {
        return [80, 48, 34, 255];
      }
      // Cognac brown leather footbed wings
      return [122, 78, 56, 255];
    });

    const layout = extractShoePhotoLayout(buf, w, h);
    expect(layout.mode).toBe('pair');
    expect(layout.tstrap).toBe(true);
    expect(layout.hasHeelCup).toBe(true);
    expect(layout.hasRingHardware).toBe(false);
    expect(layout.footbedColor).toMatch(/^#[0-9a-f]{6}$/i);
    // Extracted footbed color should mirror the cognac brown leather (red > blue)
    const r = parseInt(layout.footbedColor.slice(1, 3), 16);
    const b = parseInt(layout.footbedColor.slice(5, 7), 16);
    expect(r).toBeGreaterThan(b + 30);
  });

  test('routes plural Black Suede Heeled Sandals & multilingual footwear accurately without collapsing into pumps', () => {
    const blackSandals = resolveFootwearSpec({
      name: 'Black Suede Heeled Sandals',
      category: 'Footwear',
      caption: 'Elegant black suede heeled sandals featuring delicate straps and slim stiletto heels.',
    });
    expect(blackSandals.kind).toBe('sandal');
    expect(blackSandals.sandalStyle).toBe('ankle_strap');
    expect(blackSandals.heelStyle).toBe('stiletto');
    expect(blackSandals.heelHeight).toBeGreaterThanOrEqual(0.08);

    const recipe = resolveSandalRecipe(blackSandals, {});
    expect(recipe.forefootStrap).toBe('single_band');
    expect(recipe.backStyle).toBe('ankle_strap');
    expect(recipe.hardware).toContain('ankle_buckle');

    const pose = computeFootPose(false, blackSandals.heelHeight, blackSandals.soleThickness);
    const heelGeo = createHeelGeometry({ isMale: false, spec: blackSandals, pose });
    assertValidGeometry(heelGeo);
    // Multi-ring sculpted stiletto has smooth radial geometry (> 48 triangles) rather than a 4-corner cube
    expect(heelGeo.index.count / 3).toBeGreaterThan(100);
    heelGeo.dispose?.();

    const hwGeo = createFootwearHardwareGeometry({ isMale: false, spec: blackSandals, layout: {}, pose });
    assertValidGeometry(hwGeo);
    hwGeo.dispose?.();

    expect(resolveFootwearSpec({ name: 'סנדלי עקב סטילטו' }).kind).toBe('sandal');
    expect(resolveFootwearSpec({ name: 'Sandalias de tacón alto' }).kind).toBe('sandal');
    expect(resolveFootwearSpec({ name: 'Stiletto Pumps' }).kind).toBe('heel');
    expect(resolveFootwearSpec({ name: 'Stiletto Pumps' }).toeShape).toBe('pointed');
    expect(resolveFootwearSpec({ name: 'Burgundy Square-Toe Mary Jane Flats' })).toMatchObject({
      kind: 'flat',
      toeShape: 'square',
      isMaryJane: true,
    });
    expect(resolveFootwearSpec({ name: 'Cream Suede Peep-Toe Slingback Heels' })).toMatchObject({
      kind: 'heel',
      isPeepToe: true,
      isSlingback: true,
    });
  });

  test('builds valid sculpted low-cut pumps, slingbacks, Mary Janes, wedges & detects 3/4 heel silhouette', () => {
    const courtCases = [
      { name: 'Red Patent Pointed-Toe Stiletto Pumps', category: 'Footwear' },
      { name: 'Cream Suede Peep-Toe Slingback Heels', category: 'Footwear' },
      { name: 'Burgundy Square-Toe Mary Jane Flats', category: 'Footwear' },
    ];
    for (const item of courtCases) {
      const spec = resolveFootwearSpec(item);
      const geo = createRealisticFootwearGeometry({ isMale: false, spec, layout: null, standalone: false });
      assertValidGeometry(geo);
      expect(geo.userData?.hasSculptedOpenCollar).toBe(true);
      geo.dispose?.();
    }

    const wedgeSpec = resolveFootwearSpec({
      name: 'Tan Suede Wedge Sandals',
      footwear_anatomy: { silhouette: 'wedge_sandal', sole_type: 'wedge', heel_height_cm: 8 },
    });
    const wedgePose = computeFootPose(false, wedgeSpec.heelHeight, wedgeSpec.soleThickness);
    const wedgeHeel = createHeelGeometry({ isMale: false, spec: wedgeSpec, pose: wedgePose });
    assertValidGeometry(wedgeHeel);
    wedgeHeel.dispose?.();

    // Side-angled heeled sandal cutout with open dorsal instep window and narrow stiletto heel stem
    const w = 280;
    const h = 160;
    const sideSandalBuf = makeImageBuffer(w, h, (x, y) => {
      const ny = (y - 16) / 128;
      const nx = (x - 20) / 240;
      if (ny < 0 || ny > 1 || nx < 0 || nx > 1) return [0, 0, 0, 0];
      if (ny >= 0.04 && ny <= 0.18 && nx >= 0.68 && nx <= 0.92) {
        if (!(ny > 0.07 && ny < 0.15 && nx > 0.72 && nx < 0.88)) return [30, 30, 35, 255];
      }
      if (ny > 0.14 && ny <= 0.56 && nx >= 0.74 && nx <= 0.90) return [30, 30, 35, 255];
      // Curved insole shank connecting forefoot sole smoothly up into the heel seat
      if (nx >= 0.44 && nx <= 0.80) {
        const tArch = (nx - 0.44) / 0.36;
        const yArch = 0.84 - tArch * 0.30;
        if (Math.abs(ny - yArch) <= 0.045) return [30, 30, 35, 255];
      }
      if (ny > 0.56 && ny <= 0.96 && nx >= 0.80 && nx <= 0.85) return [30, 30, 35, 255];
      if (ny >= 0.78 && ny <= 0.94 && nx >= 0.04 && nx <= 0.48) return [30, 30, 35, 255];
      if (ny >= 0.66 && ny <= 0.76 && nx >= 0.14 && nx <= 0.36) return [30, 30, 35, 255];
      return [0, 0, 0, 0];
    });
    const photoLayout = extractShoePhotoLayout(sideSandalBuf, w, h);
    expect(photoLayout.mode).toBe('side');
    expect(photoLayout.detectedHeelStyle).toBe('stiletto');
    expect(photoLayout.isOpenSandalCut).toBe(true);
    expect(photoLayout.hasAnkleStrap).toBe(true);

    const inferred = normalizeFootwearSpecWithLayout(resolveFootwearSpec({ name: 'Black Footwear', category: 'Footwear' }), photoLayout, 'Black Footwear');
    expect(inferred.kind).toBe('sandal');
    expect(inferred.heelStyle).toBe('stiletto');
  });

  test('renders tall over-the-knee leather boots at thigh height without booties downgrade or inverted UVs', () => {
    const otkGarment = {
      name: 'מגפי עור שחורים',
      sub_category: 'Boots',
      item_type: 'Ankle Boots',
      caption: 'מגפי עור גבוהים מעל הברך עם עקב גבוה.',
    };
    const otkSpec = resolveFootwearSpec(otkGarment);
    expect(otkSpec.kind).toBe('boot');
    expect(otkSpec.collar).toBeGreaterThanOrEqual(0.60);
    expect(otkSpec.heelHeight).toBeGreaterThanOrEqual(0.08);

    // Tall pair photo cutout (wider thigh cuff at top than ankle): must stay toeUp=false and yield high bootCollarRatio
    const pw = 240;
    const ph = 360;
    const tallBootBuf = makeImageBuffer(pw, ph, (x, y) => {
      const ny = (y - 16) / 328;
      if (ny < 0 || ny > 1) return [0, 0, 0, 0];
      for (const cxB of [68, 172]) {
        const hw = ny < 0.20 ? 28 - ny * 35 : ny < 0.85 ? 21 : 25;
        if (Math.abs(x - cxB) <= hw) return [28, 28, 32, 255];
      }
      return [0, 0, 0, 0];
    });
    const tallLayout = extractShoePhotoLayout(tallBootBuf, pw, ph);
    expect(tallLayout.mode).toBe('pair');
    expect(tallLayout.bootCollarRatio).toBeGreaterThan(2.8);

    // Even if metadata only said generic Ankle Boots without tall text, tall photo cutout upgrades it to full boot
    const rescued = normalizeFootwearSpecWithLayout(
      resolveFootwearSpec({ name: 'Black Leather Boots', item_type: 'Ankle Boots' }),
      tallLayout,
      'Black Leather Boots Ankle Boots'
    );
    expect(rescued.kind).toBe('boot');
    expect(rescued.collar).toBeGreaterThanOrEqual(0.60);

    const otkGeo = createRealisticFootwearGeometry({ isMale: false, spec: otkSpec, layout: tallLayout, standalone: false });
    assertValidGeometry(otkGeo);
    expect(otkGeo.boundingBox.max.y).toBeGreaterThan(0.58);
    otkGeo.dispose?.();
  });

  test('male tall boot vamp clears retracted dorsum across ball and toe box without instep pokes', () => {
    const bootGeo = createRealisticFootwearGeometry({
      isMale: true,
      spec: { kind: 'boot', collar: 0.40, heelHeight: 0, toeShape: 'round' },
      standalone: false,
    });
    assertValidGeometry(bootGeo);
    const pos = bootGeo.attributes.position;
    let vampYAtBall = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      const y = pos.getY(i);
      if (pos.getX(i) > 0.08 && z >= 0.085 && z <= 0.125 && y < 0.14) {
        vampYAtBall = Math.max(vampYAtBall, y);
      }
    }
    // Must stay clearly above retracted forefoot dorsum (~0.046m)
    expect(vampYAtBall).toBeGreaterThan(0.056);
    bootGeo.dispose?.();
  });

  test('Hebrew and English Chelsea boots stay ankle-height even with tall-aspect pair cutouts', () => {
    const heSpec = normalizeFlatFootwearSpec(
      { kind: 'boot', collar: 0.40, heelHeight: 0.025, toeShape: 'round' },
      "מגפי צ'לסי מעור חום עשיר"
    );
    expect(heSpec.kind).toBe('ankle_boot');
    expect(heSpec.collar).toBeLessThanOrEqual(0.16);

    const withTallPair = normalizeFootwearSpecWithLayout(
      heSpec,
      { mode: 'pair', bootCollarRatio: 2.85, isOpenSandalCut: false },
      "מגפי צ'לסי מעור חום עשיר"
    );
    expect(withTallPair.kind).toBe('ankle_boot');
    expect(withTallPair.collar).toBeLessThanOrEqual(0.16);
  });

  test('top-down overhead pair of generic gray leather boots (מגפי עור אפורים) stays ankle-boot height instead of knee/over-knee', () => {
    const pw = 240;
    const ph = 260;
    const overheadBootPairBuf = makeImageBuffer(pw, ph, (x, y) => {
      if (y < 14 || y > 246) return [0, 0, 0, 0];
      const f = (y - 14) / 232;
      for (const cx of [66, 174]) {
        const hw = f < 0.35 ? 36 : f < 0.72 ? 34 : 38 * Math.sqrt(Math.max(0.1, 1 - Math.pow((f - 0.72) / 0.28, 2)));
        const dx = Math.abs(x - cx);
        if (dx <= hw) {
          // Recessed dark ankle collar cavity in upper heel end (`f = 0.08..0.32`), lighter collar & gray suede vamp below
          if (f >= 0.08 && f <= 0.32 && dx < hw * 0.55) {
            return [20, 18, 18, 255];
          }
          if (f <= 0.36) return [105, 92, 85, 255];
          return [96, 94, 92, 255];
        }
      }
      return [0, 0, 0, 0];
    });
    const layout = extractShoePhotoLayout(overheadBootPairBuf, pw, ph);
    expect(layout.mode).toBe('pair');
    expect(layout.hasOverheadCavity).toBe(true);
    expect(layout.bootCollarRatio).toBeNull();

    const baseSpec = normalizeFlatFootwearSpec(
      resolveFootwearSpec({ title: 'מגפי עור אפורים' }),
      'מגפי עור אפורים'
    );
    const refined = normalizeFootwearSpecWithLayout(baseSpec, layout, 'מגפי עור אפורים');
    expect(refined.kind).toBe('ankle_boot');
    expect(refined.collar).toBeLessThanOrEqual(0.16);

    const geo = createRealisticFootwearGeometry({ isMale: true, spec: refined, layout, standalone: false });
    assertValidGeometry(geo);
    expect(geo.boundingBox.max.y).toBeLessThan(0.22);
    geo.dispose?.();
  });

  test('distinguishes ankle, knee-high, and over-the-knee boots by width-to-height proportions in both front and side views', () => {
    // 1. Side-L knee-high boot (shaft ~42cm vs foot length ~26cm -> H/L ≈ 1.62)
    const sideKneeBuf = makeImageBuffer(240, 320, (x, y) => {
      if (y < 20 || y > 280) return [0, 0, 0, 0];
      const f = (y - 20) / 260;
      // Foot length = 160px (`x=40..200`), calf shaft = 64px (`x=45..109`) -> bh/footLen = 260/160 = 1.625
      if (f < 0.72) return (x >= 45 && x <= 109) ? [45, 32, 26, 255] : [0, 0, 0, 0];
      return (x >= 40 && x <= 200) ? [45, 32, 26, 255] : [0, 0, 0, 0];
    });
    const sideKneeLayout = extractShoePhotoLayout(sideKneeBuf, 240, 320);
    expect(sideKneeLayout.inferredBootTier).toBe('knee');
    expect(sideKneeLayout.inferredBootCollarM).toBeCloseTo(0.48, 2);

    // 2. Front-view knee-high boot pair (`H/W = 3.40` per boot, not over-the-knee `>= 4.05`)
    const frontKneeBuf = makeImageBuffer(240, 320, (x, y) => {
      if (y < 20 || y >= 292) return [0, 0, 0, 0];
      for (const cx of [66, 174]) {
        // Exact 80px wide x 272px tall -> H/W = 3.40 -> knee-high (0.48m), NOT over-the-knee (0.62m)
        if (x >= cx - 40 && x < cx + 40) return [32, 30, 30, 255];
      }
      return [0, 0, 0, 0];
    });
    const frontKneeLayout = extractShoePhotoLayout(frontKneeBuf, 240, 320);
    expect(frontKneeLayout.inferredBootTier).toBe('knee');
    const frontKneeSpec = normalizeFootwearSpecWithLayout(
      resolveFootwearSpec({ title: 'מגפי עור' }),
      frontKneeLayout,
      'מגפי עור'
    );
    expect(frontKneeSpec.kind).toBe('boot');
    expect(frontKneeSpec.collar).toBeCloseTo(0.48, 2);

    // 3. Front-view ankle boot pair (`H/W ≈ 1.85` -> must stay `ankle_boot` ~0.16m, never knee/over-knee)
    const frontAnkleBuf = makeImageBuffer(260, 220, (x, y) => {
      if (y < 30 || y > 178) return [0, 0, 0, 0];
      for (const cx of [70, 190]) {
        if (Math.abs(x - cx) <= 40) return [60, 56, 54, 255];
      }
      return [0, 0, 0, 0];
    });
    const frontAnkleLayout = extractShoePhotoLayout(frontAnkleBuf, 260, 220);
    expect(frontAnkleLayout.inferredBootTier).toBe('ankle');
    const frontAnkleSpec = normalizeFootwearSpecWithLayout(
      resolveFootwearSpec({ title: 'מגפי עור אפורים' }),
      frontAnkleLayout,
      'מגפי עור אפורים'
    );
    expect(frontAnkleSpec.kind).toBe('ankle_boot');
    expect(frontAnkleSpec.collar).toBeLessThanOrEqual(0.16);
  });

  test('Dr. Martens side-view high combat boot ("מגפי עור שחורים גבוהים") strips pull-loop and resolves continuously to ~0.20-0.24m', () => {
    const meta = {
      name: 'מגפי עור שחורים גבוהים',
      title: 'מגפי עור שחורים גבוהים',
      caption: 'מגפי עור שחורים קלאסיים עם שרוכים וסוליה עבה.',
      category: 'Footwear',
    };
    const fullText = `${meta.name} ${meta.caption}`;

    // 1. Bare "high boots" / "tall boots" / "גבוהים" without photo layout stays ~0.22m, NOT knee-high 0.48m
    for (const phrase of ['מגפי עור שחורים גבוהים', 'מגפיים גבוהים', 'high boots', 'tall boots']) {
      const base = resolveFootwearSpec({ name: phrase, category: 'Footwear' });
      expect(base.kind).toBe('boot');
      expect(base.collar).toBeCloseTo(0.22, 2);
    }

    // Explicit anatomical landmarks still resolve to knee (0.48m) / OTK (0.62m)
    expect(resolveFootwearSpec({ name: 'knee-high riding boots' }).collar).toBeCloseTo(0.48, 2);
    expect(resolveFootwearSpec({ name: 'מגפי ברך' }).collar).toBeCloseTo(0.48, 2);
    expect(resolveFootwearSpec({ name: 'over-the-knee boots' }).collar).toBeCloseTo(0.62, 2);
    expect(resolveFootwearSpec({ name: 'מגפי עור מעל הברך' }).collar).toBeCloseTo(0.62, 2);

    // 2. Side-view Dr. Martens cutout: footLen=210px (x=40..249), shaft width=84px (x=46..129),
    //    effective shaft height=176px (y=60..235 -> H/L=0.838 ≈ 0.217m),
    //    plus thin 28px rear pull-loop sticking up above cuff (y=32..59, width=12px < 0.28 * 84px).
    const w = 290;
    const h = 260;
    const dmBuf = makeImageBuffer(w, h, (x, y) => {
      // Thin rear pull-loop tab
      if (y >= 32 && y < 60 && x >= 44 && x < 56) return [24, 24, 26, 255];
      // Vertical 8-eyelet shaft
      if (y >= 60 && y < 185 && x >= 46 && x < 130) return [18, 18, 20, 255];
      // Foot + thick lug sole (210px long)
      if (y >= 185 && y < 236 && x >= 40 && x < 250) {
        return y >= 216 ? [74, 58, 38, 255] : [18, 18, 20, 255];
      }
      return [0, 0, 0, 0];
    });

    const layout = extractShoePhotoLayout(dmBuf, w, h);
    expect(layout.hasOverheadCavity).toBe(false);
    expect(layout.inferredBootTier).toBe('high_ankle');
    expect(layout.inferredBootCollarM).toBeGreaterThanOrEqual(0.20);
    expect(layout.inferredBootCollarM).toBeLessThanOrEqual(0.24);

    // 3. Image-first precedence lowers even an erroneous 0.48m text spec down to ~0.22m
    const lowered = normalizeFootwearSpecWithLayout(
      { ...resolveFootwearSpec(meta), kind: 'boot', collar: 0.48 },
      layout,
      fullText
    );
    expect(lowered.kind).toBe('boot');
    expect(lowered.collar).toBeGreaterThanOrEqual(0.20);
    expect(lowered.collar).toBeLessThanOrEqual(0.24);

    // 4. Continuous 3D loft matches ~0.20-0.24m (no Math.max(0.36, ...) dead-zone cliff!)
    const geo = createRealisticFootwearGeometry({ isMale: true, spec: lowered, layout, standalone: false });
    assertValidGeometry(geo);
    expect(geo.boundingBox.max.y).toBeGreaterThanOrEqual(0.19);
    expect(geo.boundingBox.max.y).toBeLessThanOrEqual(0.26);
    geo.dispose?.();
  });

  test('tight-cropped side-L combat boot (aspect≈1.14, glossy edge highlights) routes to mode=side without false overhead cavity, and tall side-L boots (H/L=1.15, 1.62) use p90 footSpan', () => {
    // 1. Tight-cropped 270x236 (aspect = 1.14) Dr. Martens with glossy white collar/edge highlights
    //    (triggers false cavity if sent to analyzeShoeBoxOrientation instead of side-L detection!)
    const cw = 290;
    const ch = 256;
    const tightDmBuf = makeImageBuffer(cw, ch, (x, y) => {
      const bx = x - 10;
      const by = y - 10;
      if (bx < 0 || bx >= 270 || by < 0 || by >= 236) return [0, 0, 0, 0];
      // Thin rear pull-loop (top 30px, width 16px)
      if (by < 30 && bx >= 6 && bx < 22) return [22, 22, 24, 255];
      // Vertical shaft (y=30..176 -> 108px wide) with glossy edge highlights flanking dark interior
      if (by >= 30 && by < 176 && bx >= 8 && bx < 116) {
        if (by < 90 && (bx < 24 || bx > 96)) return [120, 120, 126, 255];
        return [18, 18, 22, 255];
      }
      // Foot + lug sole (270px wide, bottom 60px -> H_eff/L = 206/270 = 0.763 -> ~0.198m)
      if (by >= 176 && by < 236) {
        return by >= 210 ? [82, 64, 42, 255] : [20, 20, 24, 255];
      }
      return [0, 0, 0, 0];
    });
    const tightLayout = extractShoePhotoLayout(tightDmBuf, cw, ch);
    expect(tightLayout.mode).toBe('side');
    expect(tightLayout.hasOverheadCavity).toBe(false);
    expect(tightLayout.detectedHeelStyle).toBeNull();
    expect(tightLayout.inferredBootTier).toBe('high_ankle');
    expect(tightLayout.inferredBootCollarM).toBeGreaterThanOrEqual(0.19);
    expect(tightLayout.inferredBootCollarM).toBeLessThanOrEqual(0.24);
    const tightSpec = normalizeFootwearSpecWithLayout(
      normalizeFlatFootwearSpec(resolveFootwearSpec({ name: 'מגפי עור שחורים גבוהים' }), 'מגפי עור שחורים גבוהים'),
      tightLayout,
      'מגפי עור שחורים גבוהים'
    );
    expect(tightSpec.heelHeight).toBeLessThanOrEqual(0.025);

    // 2. Side-L mid-calf (H/L = 1.15, footLen=150, shaftH=172) and knee-high (H/L = 1.62, footLen=150, shaftH=243)
    for (const [shaftH, footH, expectedTier, expectedM, tol] of [
      [172, 26, 'mid_calf', 0.33, 0.02],
      [243, 28, 'knee', 0.48, 0.02],
    ]) {
      const footLen = 150;
      const shaftW = 60;
      const tw = footLen + 24;
      const th = shaftH + 24;
      const buf = makeImageBuffer(tw, th, (x, y) => {
        const bx = x - 12;
        const by = y - 12;
        if (bx < 0 || bx >= footLen || by < 0 || by >= shaftH) return [0, 0, 0, 0];
        if (by < shaftH - footH) return bx < shaftW ? [34, 28, 26, 255] : [0, 0, 0, 0];
        return [34, 28, 26, 255];
      });
      const layout = extractShoePhotoLayout(buf, tw, th);
      expect(layout.mode).toBe('side');
      expect(layout.hasOverheadCavity).toBe(false);
      expect(layout.detectedHeelStyle).toBeNull();
      expect(layout.inferredBootTier).toBe(expectedTier);
      expect(Math.abs(layout.inferredBootCollarM - expectedM)).toBeLessThanOrEqual(tol);
    }
  });

  test('front-view continuous anchors accurately scale high-ankle (0.225m), mid-calf (0.35m), knee (0.48m), and OTK (0.62m)', () => {
    const cases = [
      { bw: 80, bh: 180, expectedTier: 'high_ankle', expectedM: 0.225 }, // H/W = 2.25
      { bw: 80, bh: 220, expectedTier: 'mid_calf', expectedM: 0.35 },    // H/W = 2.75
      { bw: 80, bh: 272, expectedTier: 'knee', expectedM: 0.48 },        // H/W = 3.40
      { bw: 80, bh: 352, expectedTier: 'over_the_knee', expectedM: 0.62 }, // H/W = 4.40
    ];
    for (const c of cases) {
      const w = 240;
      const h = c.bh + 40;
      const buf = makeImageBuffer(w, h, (x, y) => {
        if (y < 20 || y >= 20 + c.bh) return [0, 0, 0, 0];
        for (const cx of [65, 175]) {
          if (x >= cx - c.bw / 2 && x < cx + c.bw / 2) return [28, 26, 26, 255];
        }
        return [0, 0, 0, 0];
      });
      const layout = extractShoePhotoLayout(buf, w, h);
      expect(layout.hasOverheadCavity).toBe(false);
      expect(layout.inferredBootTier).toBe(c.expectedTier);
      expect(layout.inferredBootCollarM).toBeCloseTo(c.expectedM, 2);

      // Image-first overrides both low (ankle_boot 0.135m) and tall (0.55m) non-landmark defaults
      const spec = normalizeFootwearSpecWithLayout(
        { kind: 'boot', collar: 0.40, heelHeight: 0 },
        layout,
        'מגפי עור'
      );
      expect(spec.collar).toBeCloseTo(c.expectedM, 2);

      const geo = createRealisticFootwearGeometry({ isMale: false, spec, layout, standalone: false });
      assertValidGeometry(geo);
      expect(Math.abs(geo.boundingBox.max.y - c.expectedM)).toBeLessThan(0.03);
      geo.dispose?.();
    }
  });

  test('explicit over-the-knee caption wins over mislabeled item_type="מגפונים" (live DB regression)', () => {
    const item = {
      name: 'מגפי עור שחורים',
      title: 'מגפי עור שחורים',
      caption: 'מגפי עור גבוהים מעל הברך עם עקב גבוה.',
      category: 'Footwear',
      sub_category: 'מגפיים',
      item_type: 'מגפונים',
    };
    const fullText = `${item.name} ${item.title} ${item.caption} ${item.category} ${item.sub_category} ${item.item_type}`;
    const raw = resolveFootwearSpec(item);
    expect(raw.kind).toBe('boot');
    expect(raw.collar).toBeCloseTo(0.62, 2);

    const flat = normalizeFlatFootwearSpec(raw, fullText);
    expect(flat.kind).toBe('boot');
    expect(flat.collar).toBeCloseTo(0.62, 2);

    const refined = normalizeFootwearSpecWithLayout(
      flat,
      { mode: 'pair', hasOverheadCavity: false, inferredBootTier: 'knee', inferredBootCollarM: 0.48, bootCollarRatio: 3.66 },
      fullText
    );
    expect(refined.kind).toBe('boot');
    expect(refined.collar).toBeCloseTo(0.62, 2);
    expect(refined.heelHeight).toBeGreaterThanOrEqual(0.08);
  });
});

describe('synthesizeShoeSurfaceBuffers', () => {
  function sampleUpper(res, side, uLocal, vLocal) {
    const uStart = side < 0 ? 0.015 : 0.515;
    const uEnd = side < 0 ? 0.485 : 0.985;
    const uUV = uStart + (uEnd - uStart) * uLocal;
    const vUV = 0.02 + 0.96 * vLocal;
    const cx = Math.min(res.upperWidth - 1, Math.max(0, Math.round(uUV * (res.upperWidth - 1))));
    const cy = Math.min(res.upperHeight - 1, Math.max(0, Math.round((1 - vUV) * (res.upperHeight - 1))));
    const o = (cy * res.upperWidth + cx) * 4;
    const r = res.upperData[o];
    const g = res.upperData[o + 1];
    const b = res.upperData[o + 2];
    return { r, g, b, lum: 0.299 * r + 0.587 * g + 0.114 * b };
  }

  test('projects uploaded pair back photo cleanly onto rear heel counter without white center oval', () => {
    const fw = 160;
    const fh = 180;
    const frontBuf = makeImageBuffer(fw, fh, (x, y) => {
      if (x < 42 || x > 118 || y < 14 || y > 164) return [0, 0, 0, 0];
      const s = (y - 14) / 150;
      const p = (x - 42) / 76;
      if (s < 0.24) return [24, 24, 26, 255]; // dark black heel collar
      if (s < 0.34 && p > 0.25 && p < 0.75) return [20, 20, 22, 255]; // dark insole cavity
      return [192, 192, 188, 255]; // light-grey geometric forefoot
    });
    const frontLayout = extractShoePhotoLayout(frontBuf, fw, fh);

    const bw = 160;
    const bh = 120;
    const backBuf = makeImageBuffer(bw, bh, (x, y) => {
      const inLeftHeel = x >= 18 && x <= 62;
      const inRightHeel = x >= 98 && x <= 142;
      if ((!inLeftHeel && !inRightHeel) || y < 18 || y > 106) return [0, 0, 0, 0];
      if (y >= 88) return [242, 242, 240, 255]; // white rubber sole at bottom of back photo
      return [22, 22, 26, 255]; // black heel counter
    });
    const backLayout = extractShoePhotoLayout(backBuf, bw, bh);

    const res = synthesizeShoeSurfaceBuffers({
      rgbaData: frontBuf,
      width: fw,
      height: fh,
      shoeLayout: frontLayout,
      dominantColor: '#b8b8b4',
      backViewRgba: backBuf,
      backViewWidth: bw,
      backViewHeight: bh,
      backViewLayout: backLayout,
    });

    expect(res).not.toBeNull();
    expect(res.usedRealBackPhoto).toBe(true);
    for (const side of [-1, 1]) {
      const centerHeel = sampleUpper(res, side, 0.50, 0.06);
      expect(centerHeel.lum).toBeLessThan(70);
    }
  });

  test('preserves dark heel counter on two-tone sneaker without back photo while keeping white Lotto heel white', () => {
    const fw = 160;
    const fh = 180;
    const twoToneBuf = makeImageBuffer(fw, fh, (x, y) => {
      if (x < 40 || x > 120 || y < 14 || y > 164) return [0, 0, 0, 0];
      const s = (y - 14) / 150;
      if (s < 0.26) return [24, 24, 26, 255]; // outer rear flanks & curve are all black
      return [195, 195, 190, 255]; // bright light-grey forefoot
    });
    const twoToneRes = synthesizeShoeSurfaceBuffers({
      rgbaData: twoToneBuf,
      width: fw,
      height: fh,
      shoeLayout: extractShoePhotoLayout(twoToneBuf, fw, fh),
      dominantColor: '#999999',
    });
    expect(sampleUpper(twoToneRes, -1, 0.50, 0.06).lum).toBeLessThan(85);

    const lottoWhiteBuf = makeImageBuffer(fw, fh, (x, y) => {
      if (x < 40 || x > 120 || y < 14 || y > 164) return [0, 0, 0, 0];
      const s = (y - 14) / 150;
      const p = (x - 40) / 80;
      if (s > 0.10 && s < 0.28 && p > 0.22 && p < 0.78) return [22, 22, 25, 255]; // dark interior insole only
      return [238, 238, 238, 255]; // crisp white outer rear flanks & white forefoot
    });
    const lottoRes = synthesizeShoeSurfaceBuffers({
      rgbaData: lottoWhiteBuf,
      width: fw,
      height: fh,
      shoeLayout: extractShoePhotoLayout(lottoWhiteBuf, fw, fh),
      dominantColor: '#eeeeee',
    });
    expect(sampleUpper(lottoRes, -1, 0.50, 0.06).lum).toBeGreaterThan(180);
  });

  test('isolates foreground shoe in overlapping stacked side photos without sampling ghost second shoe', () => {
    const fw = 150;
    const fh = 170;
    const frontBuf = makeImageBuffer(fw, fh, (x, y) => {
      if (x < 38 || x > 112 || y < 15 || y > 155) return [0, 0, 0, 0];
      const s = (y - 15) / 140;
      if (s < 0.30) return [30, 30, 34, 255];
      return [120, 120, 122, 255];
    });
    const frontLayout = extractShoePhotoLayout(frontBuf, fw, fh);

    // Side view 140x96 (aspect = 1.46) with stacked ghost red shoe in upper-left/top behind foreground low-top toe
    const sw = 140;
    const sh = 96;
    const sideBuf = makeImageBuffer(sw, sh, (x, y) => {
      if (x < 10 || x > 130) return [0, 0, 0, 0];
      const along = (x - 10) / 120; // 0 = left toe, 1 = right heel
      const fgTop = Math.round(along < 0.38 ? 50 : 34); // low toe box on left (y=50), taller collar on right (y=34)
      const fgBot = 86;
      if (y >= fgTop && y <= fgBot) {
        if (y >= 74) return [235, 235, 235, 255]; // white rubber sole
        return [88, 90, 94, 255]; // neutral grey/charcoal foreground sneaker
      }
      // Stacked second shoe peeking high above the foreground toe & midfoot (y in [12..fgTop-1])
      if (along > 0.12 && along < 0.85 && y >= 12 && y < fgTop) {
        return [220, 32, 32, 255]; // bright crimson ghost shoe
      }
      return [0, 0, 0, 0];
    });
    const sideLayout = extractShoePhotoLayout(sideBuf, sw, sh);
    expect(sideLayout.mode).toBe('side');

    const res = synthesizeShoeSurfaceBuffers({
      rgbaData: frontBuf,
      width: fw,
      height: fh,
      shoeLayout: frontLayout,
      dominantColor: '#666668',
      sideViewRgba: sideBuf,
      sideViewWidth: sw,
      sideViewHeight: sh,
      sideViewLayout: sideLayout,
    });
    expect(res.usedRealSidePhoto).toBe(true);
    // Sample upper sidewall near forefoot (uLocal=0.22, vLocal=0.72) — must stay neutral grey, never red!
    const foreWall = sampleUpper(res, -1, 0.22, 0.72);
    expect(foreWall.r - foreWall.g).toBeLessThan(25);
    expect(foreWall.lum).toBeLessThan(150);
  });

  test('deskews tilted 3/4 diagonal front sneaker so toe box samples clean knit without dark outsole smudge', () => {
    const w = 180;
    const h = 180;
    const rad = (24 * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    const tiltedBuf = makeImageBuffer(w, h, (x, y) => {
      const dx = x - 90;
      const dy = y - 90;
      const u = dx * cosA + dy * sinA;
      const v = -dx * sinA + dy * cosA;
      if (Math.abs(u) > 28 || Math.abs(v) > 64) return [0, 0, 0, 0];
      if (v > 58 || Math.abs(u) > 25) return [22, 22, 24, 255]; // thin outer dark rubber rim
      if (v < -30 && Math.abs(u) < 16) return [24, 24, 26, 255]; // insole cavity near heel (top end)
      return [212, 212, 208, 255]; // clean knit upper
    });
    const layout = extractShoePhotoLayout(tiltedBuf, w, h);
    const res = synthesizeShoeSurfaceBuffers({
      rgbaData: tiltedBuf,
      width: w,
      height: h,
      shoeLayout: layout,
      dominantColor: '#d0d0cc',
    });
    expect(res).not.toBeNull();
    const toeCenter = sampleUpper(res, -1, 0.50, 0.82);
    expect(toeCenter.lum).toBeGreaterThan(165);
  });

  test('splits oblique diagonal overlapping 3/4 pair via sheared valley into heroBoxIndex=1 with diagSplit while leaving single tilted shoes intact', () => {
    const w = 180;
    const h = 165;
    const k = -0.62;
    const diagPairBuf = makeImageBuffer(w, h, (x, y) => {
      // Back-left shoe shifted upper-left, front-right foreground shoe shifted lower-right along slope k=-0.62
      const backCx = 66 + k * (y - 56) * 0.45;
      const frontCx = 120 + k * (y - 90) * 0.45;
      const inBack = y >= 6 && y <= 112 && Math.abs(x - backCx) <= 26;
      const inFront = y >= 20 && y <= 152 && Math.abs(x - frontCx) <= 30;
      if (!inBack && !inFront) return [0, 0, 0, 0];
      if (y <= 55) return [28, 28, 32, 255];
      if (y >= 134) return [236, 236, 236, 255];
      return [178, 178, 174, 255];
    });
    const pairLayout = extractShoePhotoLayout(diagPairBuf, w, h);
    expect(pairLayout.mode).toBe('pair');
    expect(pairLayout.boxes).toHaveLength(2);
    expect(pairLayout.heroBoxIndex).toBe(1);
    expect(pairLayout.boxes[0].diagSplit).toBeDefined();
    expect(pairLayout.boxes[1].diagSplit).toBeDefined();

    // Single tilted shoe (30 deg) must NOT false-split into a pair
    const rad = (30 * Math.PI) / 180;
    const ca = Math.cos(rad);
    const sa = Math.sin(rad);
    const singleTiltedBuf = makeImageBuffer(180, 180, (x, y) => {
      const u = (x - 90) * ca + (y - 90) * sa;
      const v = -(x - 90) * sa + (y - 90) * ca;
      if (Math.abs(u) <= 28 && Math.abs(v) <= 64) return [180, 180, 178, 255];
      return [0, 0, 0, 0];
    });
    expect(extractShoePhotoLayout(singleTiltedBuf, 180, 180).mode).toBe('top');
  });

  test('Black Patent Leather Oxfords preserve jet-black heel, heal/compress patent toe glare holes, and use sleek Oxford dress cut without protruding collar cylinder', () => {
    const oxGarment = {
      title: 'Black Patent Leather Oxfords',
      category: 'Footwear',
      sub_category: 'Oxfords',
      caption: 'Sleek black patent leather oxfords with perforated detailing.',
    };
    const spec = resolveFootwearSpec(oxGarment);
    expect(spec.kind).toBe('loafer');
    expect(spec.isDressOxford).toBe(true);
    expect(spec.isPatent).toBe(true);
    expect(spec.collar).toBeLessThanOrEqual(0.080);
    expect(spec.toeShape).toBe('almond');

    // Geometry: sleek low dress profile, distinct arch waist rise above rear heel block, no protruding collar cylinder
    const oxGeo = createRealisticFootwearGeometry({ isMale: true, spec, standalone: true });
    const pos = oxGeo.getAttribute('position');
    const idx = oxGeo.getIndex();
    const anatomy = getFootAnatomy(true);
    let heelSoleMinY = Infinity;
    let waistSoleMinY = Infinity;
    let foreSoleMinY = Infinity;
    let maxCollarWallY = -Infinity;
    let minOuterUpperY = Infinity;
    for (const grp of oxGeo.groups) {
      for (let k = grp.start; k < grp.start + grp.count; k++) {
        const vi = idx.getX(k);
        const y = pos.getY(vi);
        const z = pos.getZ(vi);
        if (grp.materialIndex === 1) {
          if (z < anatomy.heelZ + 0.035) heelSoleMinY = Math.min(heelSoleMinY, y);
          else if (z > anatomy.heelZ + 0.065 && z < anatomy.ballZ - 0.025) waistSoleMinY = Math.min(waistSoleMinY, y);
          else if (z >= anatomy.ballZ - 0.005 && z <= anatomy.ballZ + 0.025) foreSoleMinY = Math.min(foreSoleMinY, y);
        } else if (grp.materialIndex === 2) {
          if (y > maxCollarWallY) maxCollarWallY = y;
        } else if (grp.materialIndex === 0 && z <= anatomy.ankleZ) {
          if (y > minOuterUpperY) minOuterUpperY = y;
        }
      }
    }
    // Arch waist rises noticeably higher off the ground than the rear dress heel block
    expect(waistSoleMinY).toBeGreaterThan(heelSoleMinY + 0.006);
    expect(foreSoleMinY).toBeGreaterThan(heelSoleMinY + 0.004);
    // Inner lining (group 2) must NEVER protrude above the outer upper rim
    expect(maxCollarWallY).toBeLessThanOrEqual(minOuterUpperY - 0.0005);
    oxGeo.dispose?.();

    // Surface synthesis: black patent pair with black insole, bright white toe glare AND rembg-punched alpha=0 glare hole
    // plus a noisy white-backed staggered side photo
    const w = 220;
    const h = 240;
    const pairRgba = makeImageBuffer(w, h, (x, y) => {
      const ny = y / (h - 1);
      if (ny < 0.06 || ny > 0.94) return [0, 0, 0, 0];
      const inLeft = x >= 22 && x <= 96;
      const inRight = x >= 124 && x <= 198;
      if (!inLeft && !inRight) return [0, 0, 0, 0];
      const cx = inLeft ? 59 : 161;
      const hw = ny < 0.16 ? 24 : ny > 0.80 ? 28 : 34;
      if (Math.abs(x - cx) > hw) return [0, 0, 0, 0];
      // Simulate rembg-punched alpha=0 hole right in the middle of the glossy toe cap
      if (ny >= 0.78 && ny <= 0.84 && Math.abs(x - cx) <= 8) return [0, 0, 0, 0];
      // Simulate blown-out pure white studio glare surrounding the toe-cap hole
      if (ny >= 0.74 && ny <= 0.88 && Math.abs(x - cx) <= 15) return [255, 255, 255, 255];
      // Pitch-black insole cavity
      if (ny >= 0.10 && ny <= 0.34 && Math.abs(x - cx) <= 16) return [18, 19, 22, 255];
      // Glossy black patent leather upper
      return [14, 15, 18, 255];
    });
    // Staggered side photo with bright white studio region near rear heel
    const sw = 200;
    const sh = 120;
    const sideRgba = makeImageBuffer(sw, sh, (x, y) => {
      if (x < 16 || x > 184 || y < 22 || y > 106) return [0, 0, 0, 0];
      // Noisy bright studio highlight / white background shoe behind rear heel
      if (x >= 145) return [248, 248, 250, 255];
      return [16, 17, 20, 255];
    });

    const layout = extractShoePhotoLayout(pairRgba, w, h);
    const sideLayout = extractShoePhotoLayout(sideRgba, sw, sh);
    const res = synthesizeShoeSurfaceBuffers({
      rgbaData: pairRgba,
      width: w,
      height: h,
      shoeLayout: layout,
      dominantColor: '#121316',
      sideViewRgba: sideRgba,
      sideViewWidth: sw,
      sideViewHeight: sh,
      sideViewLayout: sideLayout,
    });
    expect(res).toBeTruthy();
    expect(res.isDarkUpper).toBe(true);

    const lumAt = (cx, cy) => {
      const o = (cy * res.upperWidth + cx) * 4;
      return 0.299 * res.upperData[o] + 0.587 * res.upperData[o + 1] + 0.114 * res.upperData[o + 2];
    };

    // 1. Rear heel counter (vLocal in [0.04..0.24]) on BOTH shoes must stay jet black (NO gray wall!)
    let heelLumSum = 0;
    let heelCnt = 0;
    for (let cy = Math.floor(res.upperHeight * 0.76); cy <= Math.floor(res.upperHeight * 0.94); cy += 4) {
      for (const xRange of [[40, 460], [560, 980]]) {
        for (let cx = xRange[0]; cx <= xRange[1]; cx += 20) {
          heelLumSum += lumAt(cx, cy);
          heelCnt++;
        }
      }
    }
    expect(heelLumSum / heelCnt).toBeLessThan(55);

    // 2. Front toe cap (vLocal in [0.74..0.92]) must have ZERO white/gray glare holes
    let maxToeLum = 0;
    for (let cy = Math.floor(res.upperHeight * 0.08); cy <= Math.floor(res.upperHeight * 0.26); cy += 2) {
      for (const xRange of [[140, 360], [660, 880]]) {
        for (let cx = xRange[0]; cx <= xRange[1]; cx += 4) {
          const o = (cy * res.upperWidth + cx) * 4;
          expect(res.upperData[o + 3]).toBe(255);
          const lv = 0.299 * res.upperData[o] + 0.587 * res.upperData[o + 1] + 0.114 * res.upperData[o + 2];
          if (lv > maxToeLum) maxToeLum = lv;
        }
      }
    }
    expect(maxToeLum).toBeLessThan(120);
  });
});
