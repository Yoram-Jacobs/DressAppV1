import * as THREE from 'three';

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

jest.mock('@/lib/footwearFitting', () => ({
  poseAvatarGeometry: (g) => g,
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
  getCustomGlbUrl: () => '/models/templates/male/top_tshirt.glb',
  isParametricOnlySlot: () => false,
  applyGlbFittingPolicy: (g) => g,
  CUSTOM_GLB_MODEL_SLOTS: new Set(),
  CUSTOM_GLB_MODELS: {},
  PARAMETRIC_ONLY_SLOTS: new Set(),
  FOOTWEAR_MESH_SLOTS: new Set(['shoes']),
  AVAILABLE_TEMPLATES: {},
  isHoodedGarment: () => false,
}));

jest.mock('@/lib/garmentSilhouette', () => ({
  analyzeGarmentFit: () => ({ fit: 'regular' }),
  buildSilhouetteShell: () => null,
  chooseGridResolution: () => ({ nx: 32, ny: 32 }),
  resampleAlphaMask: () => null,
  extractRowRuns: () => [],
  isConsistentView: () => true,
  classifyGroupView: () => 'front',
  extractSideProfile: () => null,
  synthesizeBackFabricData: () => null,
  resolveBottomLength: () => null,
}));

jest.mock('@/components/DynamicAvatar', () => ({
  resolveHairProperties: () => ({}),
  applyAvatarAppearance: () => {},
  MALE_GLB_URL: '/models/avatar_male_1.glb',
  FEMALE_GLB_URL: '/models/avatar_female_1.glb',
}));

const { retractCoveredAvatarSkin } = require('@/components/AvatarMesh3D');
const {
  normalizeSlipOnFootwearSpec,
  refineClosedShoeGeometry,
  synthesizeShoeSurfaceBuffers,
} = require('@/components/GarmentMesh3D');

function makePointGeometry(points) {
  const geo = new THREE.BufferGeometry();
  const flat = [];
  points.forEach(([x, y, z]) => flat.push(x, y, z));
  geo.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
  return geo;
}

function makeMockShoeWithCylinder() {
  // Build minimal left+right shoe geometry matching footwearBuilder3D groups:
  // group 0: upper dome vertices, group 1: sole contour vertices, group 2: legacy tall cylinder collarWall
  const positions = [];
  const uvs = [];
  const indices = [];
  const geo = new THREE.BufferGeometry();

  // Group 0 (upper): 4 vertices on +X right shoe & 4 on -X left shoe
  for (const side of [-1, 1]) {
    const cx = side * 0.148;
    const base = positions.length / 3;
    positions.push(
      cx - 0.04, -0.005, 0.06,
      cx + 0.04, -0.005, 0.06,
      cx, 0.055, 0.06,
      cx, 0.044, 0.12
    );
    uvs.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5);
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const g0Start = 0;
  const g0Count = indices.length;

  // Group 1 (sole contour from z=-0.07 to z=0.19):
  const g1Start = indices.length;
  for (const side of [-1, 1]) {
    const cx = side * 0.148;
    const base = positions.length / 3;
    const zVals = [-0.07, 0.0, 0.08, 0.16];
    zVals.forEach((z) => {
      positions.push(cx - 0.04, -0.005, z);
      positions.push(cx + 0.04, -0.005, z);
      uvs.push(0.2, 0.2, 0.8, 0.2);
    });
    for (let i = 0; i < zVals.length - 1; i++) {
      const a = base + i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g1Count = indices.length - g1Start;

  // Group 2 (legacy tall detached cylinder collarWall extending up to y=0.095):
  const g2Start = indices.length;
  const cylBase = positions.length / 3;
  positions.push(
    0.12, 0.00, -0.02,
    0.17, 0.00, -0.02,
    0.15, 0.095, -0.02
  );
  uvs.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5);
  indices.push(cylBase, cylBase + 1, cylBase + 2);
  const g2Count = indices.length - g2Start;

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.addGroup(g0Start, g0Count, 0);
  geo.addGroup(g1Start, g1Count, 1);
  geo.addGroup(g2Start, g2Count, 2);
  return geo;
}

describe('Closed low-profile slip-on footwear retraction & cylinder removal', () => {
  test('leaves real avatar foot & ankle completely unshifted and un-cramped inside closed low-profile shoes', () => {
    const pts = [
      [0.155, 0.072, 0.070], // 0: midfoot/instep
      [0.148, 0.048, 0.105], // 1: forefoot vamp
      [0.148, 0.025, 0.165], // 2: toe box
      [0.152, 0.020, -0.055], // 3: rear heel
      [0.145, 0.095, -0.005], // 4: bare ankle above collar
      [0.145, 0.120, 0.010], // 5: bare lower shin
    ];
    const geo = makePointGeometry(pts);
    retractCoveredAvatarSkin(
      geo,
      { hasShoes: true, shoeKind: 'loafer', shoeCollar: 0.092 },
      true
    );
    const arr = geo.attributes.position.array;

    // Every X, Y, Z coordinate stays at 100% real anatomical position (zero cramp, zero Z-shift)
    pts.forEach(([px, py, pz], idx) => {
      expect(arr[idx * 3]).toBeCloseTo(px, 5);
      expect(arr[idx * 3 + 1]).toBeCloseTo(py, 5);
      expect(arr[idx * 3 + 2]).toBeCloseTo(pz, 5);
    });
  });

  test('works cleanly for female avatar foot & ankle coordinates under loafer/slip-on and sneaker', () => {
    const pts = [
      [0.175, 0.070, 0.110],
      [0.165, 0.098, 0.035],
    ];
    for (const shoeKind of ['loafer', 'sneaker']) {
      const geo = makePointGeometry(pts);
      retractCoveredAvatarSkin(
        geo,
        { hasShoes: true, shoeKind, shoeCollar: 0.092 },
        false
      );
      const arr = geo.attributes.position.array;
      expect(arr[0]).toBeCloseTo(0.175, 5);
      expect(arr[1]).toBeCloseTo(0.070, 5);
      expect(arr[2]).toBeCloseTo(0.110, 5);
      expect(arr[3]).toBeCloseTo(0.165, 5);
      expect(arr[4]).toBeCloseTo(0.098, 5);
      expect(arr[5]).toBeCloseTo(0.035, 5);
    }
  });

  test('removes cylindrical collarWall figures from closed shoes, adds flush footbed, and gives closed upper anatomical volume', () => {
    const raw = makeMockShoeWithCylinder();
    const refined = refineClosedShoeGeometry(raw, {
      isMale: true,
      spec: { kind: 'loafer', collar: 0.092 },
    });

    const g2 = refined.groups.filter((g) => g.materialIndex === 2);
    expect(g2.length).toBe(1);
    const idx = refined.getIndex().array;
    const pos = refined.attributes.position.array;
    let maxGroup2Y = -Infinity;
    for (let i = g2[0].start; i < g2[0].start + g2[0].count; i++) {
      const y = pos[idx[i] * 3 + 1];
      if (y > maxGroup2Y) maxGroup2Y = y;
    }
    expect(maxGroup2Y).toBeLessThan(0.005);

    // Closed loafer upper gains real anatomical loft (~0.08+ at dorsal instep while welt stays anchored)
    expect(pos[2 * 3 + 1]).toBeGreaterThan(0.075);
    expect(pos[0 * 3 + 1]).toBeCloseTo(-0.005, 5);

    // X-centering: medial edge shifts inward toward x=0 and midline centers on ankle (0.144 male)
    const rightMidX = pos[6 * 3]; // +X dorsal midline vertex originally at +0.148
    expect(rightMidX).toBeLessThan(0.148);
    expect(rightMidX).toBeGreaterThan(0.140);

    // Z-alignment: collar throat eases forward around the ankle while posterior upper collar hugs Achilles
    const rightMidZ = pos[6 * 3 + 2]; // originally at z=0.06
    expect(rightMidZ).toBeGreaterThan(0.065);

    // Sidewall & Achilles checks on full height range (lower wall vs upper collar):
    const wallTestGeo = makePointGeometry([
      [0.1485 + 0.042, 0.028, 0.020], // lower lateral quarter wall (y=0.028): must flare outward, not pinch in
      [0.1485, 0.080, -0.070],        // upper posterior Achilles tab (y=0.080): must pull forward toward Achilles
      [0.1485, 0.004, -0.070],        // lower calcaneus heel cup (y=0.004): must stay anchored back behind heel
    ]);
    wallTestGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 2));
    wallTestGeo.setIndex([0, 1, 2, 0, 0, 1]);
    wallTestGeo.addGroup(0, 3, 0);
    wallTestGeo.addGroup(3, 3, 1);
    const wallRefined = refineClosedShoeGeometry(wallTestGeo, {
      isMale: true,
      spec: { kind: 'sneaker', collar: 0.105 },
    });
    const wp = wallRefined.attributes.position.array;
    expect(wp[0]).toBeGreaterThan(0.1485 + 0.042); // lower lateral wall clears outer foot
    expect(wp[5]).toBeGreaterThan(-0.070 + 0.015); // upper heel tab hugs Achilles forward
    expect(wp[8]).toBeLessThan(-0.065);            // lower calcaneus heel stays back

    // Closed sneaker upper also widens, centers, & lifts without keeping cylinders
    const sneakerRefined = refineClosedShoeGeometry(makeMockShoeWithCylinder(), {
      isMale: false,
      spec: { kind: 'sneaker', collar: 0.105 },
    });
    expect(sneakerRefined.groups.filter((g) => g.materialIndex === 2).length).toBe(1);
    expect(sneakerRefined.attributes.position.array[2 * 3 + 1]).toBeGreaterThan(0.070);

    // Sandals and boots bypass refineClosedShoeGeometry unchanged
    const rawSandal = makeMockShoeWithCylinder();
    expect(refineClosedShoeGeometry(rawSandal, { isMale: true, spec: { kind: 'sandal' } })).toBe(rawSandal);
    const rawBoot = makeMockShoeWithCylinder();
    expect(refineClosedShoeGeometry(rawBoot, { isMale: true, spec: { kind: 'boot' } })).toBe(rawBoot);
  });

  test('preserves open instep for heels/open-flats, leaves sandals untouched, and retracts boot shafts without Z push', () => {
    const instep = [0.175, 0.068, 0.110];
    const ankle = [0.160, 0.120, 0.035];
    const toe = [0.175, 0.032, 0.210];

    const heelGeo = makePointGeometry([instep, ankle, toe]);
    retractCoveredAvatarSkin(heelGeo, { hasShoes: true, shoeKind: 'heel', shoeCollar: 0.082 }, false);
    expect(heelGeo.attributes.position.array[1]).toBeCloseTo(0.068, 5);
    expect(heelGeo.attributes.position.array[7]).toBeCloseTo(0.030, 5);
    expect(heelGeo.attributes.position.array[8]).toBeCloseTo(0.210, 5); // toe Z unshifted

    const sandalGeo = makePointGeometry([instep, ankle]);
    retractCoveredAvatarSkin(sandalGeo, { hasShoes: true, shoeKind: 'sandal', shoeCollar: 0.065 }, false);
    expect(sandalGeo.attributes.position.array[1]).toBeCloseTo(0.068, 5);

    const bootGeo = makePointGeometry([[0.155, 0.060, -0.020], [0.165, 0.120, -0.005]]);
    retractCoveredAvatarSkin(bootGeo, { hasShoes: true, shoeKind: 'ankle_boot', shoeCollar: 0.135 }, true);
    expect(bootGeo.attributes.position.array[1]).toBeCloseTo(0.056, 5);
    expect(bootGeo.attributes.position.array[2]).toBeCloseTo(-0.020, 5);
    expect(bootGeo.attributes.position.array[4]).toBeCloseTo(0.120, 5);
    expect(bootGeo.attributes.position.array[3]).toBeLessThan(0.165);
  });

  test('promotes slip-on shoes from open flat to closed loafer silhouette while preserving ballet flats', () => {
    const baseFlat = { kind: 'flat', collar: 0.095, hasTongue: false };

    const slipOn = normalizeSlipOnFootwearSpec(baseFlat, 'Black Leather Slip-On Shoes');
    expect(slipOn.kind).toBe('loafer');
    expect(slipOn.hasTongue).toBe(true);
    expect(slipOn.collar).toBe(0.092);

    const hebrewSlipOn = normalizeSlipOnFootwearSpec(baseFlat, 'נעלי סליפ-און מעור שחור');
    expect(hebrewSlipOn.kind).toBe('loafer');
    expect(hebrewSlipOn.hasTongue).toBe(true);

    const balletFlat = normalizeSlipOnFootwearSpec(baseFlat, 'Black Leather Ballet Slip-On Flats');
    expect(balletFlat.kind).toBe('flat');
    expect(balletFlat.hasTongue).toBe(false);
  });
});

function makeSculptedClosedShoeMock() {
  const positions = [];
  const uvs = [];
  const indices = [];
  const geo = new THREE.BufferGeometry();

  // Group 0 (upper): heel, midfoot lateral wall, low dorsal instep, rounded toe tip
  const g0Start = 0;
  positions.push(
    0.1485, 0.075, -0.070, // 0: heel collar top
    0.1485 + 0.042, 0.028, 0.040, // 1: lower lateral midfoot wall
    0.1485, 0.055, 0.063, // 2: dorsal instep (below bare male foot top 0.082 -> needs floor clearance on avatar)
    0.1485, 0.025, 0.195  // 3: rounded toe tip (must stay 100% undistorted)
  );
  uvs.push(0.5, 0.05, 0.15, 0.45, 0.5, 0.55, 0.5, 0.98);
  indices.push(0, 1, 2, 1, 3, 2);
  const g0Count = indices.length - g0Start;

  // Group 1 (sole welt)
  const g1Start = indices.length;
  const b1 = positions.length / 3;
  positions.push(
    0.10, -0.005, -0.070,
    0.19, -0.005, -0.070,
    0.15, -0.005, 0.195
  );
  uvs.push(0.1, 0.0, 0.9, 0.0, 0.5, 1.0);
  indices.push(b1, b1 + 1, b1 + 2);
  const g1Count = indices.length - g1Start;

  // Group 2 (sculpted rolled collar lining + recessed footbed)
  const g2Start = indices.length;
  const b2 = positions.length / 3;
  positions.push(
    0.125, 0.068, -0.040,
    0.172, 0.068, -0.040,
    0.148, 0.005, -0.030
  );
  uvs.push(0.2, 0.8, 0.8, 0.8, 0.5, 0.2);
  indices.push(b2, b2 + 1, b2 + 2);
  const g2Count = indices.length - g2Start;

  // Group 3 (dedicated sculpted padded tongue)
  const g3Start = indices.length;
  const b3 = positions.length / 3;
  positions.push(
    0.130, 0.082, 0.020,
    0.167, 0.082, 0.020,
    0.148, 0.098, 0.012
  );
  uvs.push(0.1, 0.1, 0.9, 0.1, 0.5, 0.95);
  indices.push(b3, b3 + 1, b3 + 2);
  const g3Count = indices.length - g3Start;

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.addGroup(g0Start, g0Count, 0);
  geo.addGroup(g1Start, g1Count, 1);
  geo.addGroup(g2Start, g2Count, 2);
  geo.addGroup(g3Start, g3Count, 3);
  geo.userData = { hasSculptedClosedLast: true };
  return geo;
}

function makeSyntheticTopDownPairRGBA({ toeUp = true, variant = 'lotto' } = {}) {
  const W = 240;
  const H = 260;
  const data = new Uint8ClampedArray(W * H * 4);
  const setPx = (x, y, r, g, b, a = 255) => {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    const o = (y * W + x) * 4;
    data[o] = r;
    data[o + 1] = g;
    data[o + 2] = b;
    data[o + 3] = a;
  };

  const boxes = [
    { px0: 18, px1: 108, py0: 16, py1: 244, outerIsLeft: true },
    { px0: 132, px1: 222, py0: 16, py1: 244, outerIsLeft: false },
  ];

  for (const bx of boxes) {
    const bw = bx.px1 - bx.px0 + 1;
    const bh = bx.py1 - bx.py0 + 1;
    for (let y = bx.py0; y <= bx.py1; y++) {
      const s = toeUp ? 1 - (y - bx.py0) / (bh - 1) : (y - bx.py0) / (bh - 1); // 0=heel .. 1=toe
      // Natural rounded sneaker silhouette width profile
      const widthFrac = s < 0.15
        ? Math.sqrt(Math.max(0.18, s / 0.15))
        : s > 0.80
          ? Math.sqrt(Math.max(0.16, (1 - s) / 0.20))
          : 1.0;
      const halfW = (bw * 0.5) * widthFrac;
      const cx = (bx.px0 + bx.px1) * 0.5;
      const xL = Math.round(cx - halfW);
      const xR = Math.round(cx + halfW);

      for (let x = xL; x <= xR; x++) {
        const p = (x - xL) / Math.max(1, xR - xL);
        const outerDist = bx.outerIsLeft ? p : 1 - p; // 0 at outer lateral edge -> 1 at inner medial edge

        if (variant === 'lotto') {
          // Base white leather sneaker
          let col = [240, 241, 243];
          // Pitch-black insole cavity strictly inside s in [0.08..0.33], p in [0.24..0.76]
          if (s >= 0.08 && s <= 0.33 && p >= 0.24 && p <= 0.76) {
            col = [18, 20, 24];
          }
          // Clean white tongue s in [0.35..0.47], p in [0.30..0.70] with subtle small navy label at center
          else if (s >= 0.35 && s <= 0.47 && p >= 0.30 && p <= 0.70) {
            col = [244, 245, 247];
            if (s >= 0.39 && s <= 0.42 && p >= 0.46 && p <= 0.54) {
              col = [26, 36, 68];
            }
          }
          // Dark navy Lotto double-lozenge logo along outer lateral flank s in [0.38..0.64], outerDist in [0.03..0.19]
          else if (s >= 0.38 && s <= 0.64 && outerDist >= 0.03 && outerDist <= 0.19) {
            col = [24, 34, 72];
          }
          setPx(x, y, col[0], col[1], col[2], 255);
        } else {
          // Nike Dunk Low: navy mudguard/eyestay/heel/Swoosh, white perforated toe & quarter, grey insole
          let col = [238, 240, 244]; // white leather
          // Outer thin white rubber midsole rim
          if (outerDist < 0.035 || outerDist > 0.965 || s > 0.965 || s < 0.025) {
            col = [244, 245, 248];
          }
          // Grey insole cavity strictly inside s in [0.08..0.33], p in [0.25..0.75]
          else if (s >= 0.08 && s <= 0.33 && p >= 0.25 && p <= 0.75) {
            col = [132, 136, 144];
          }
          // Dark navy heel counter wrap
          else if (s < 0.28) {
            col = [30, 36, 66];
          }
          // Clean white tongue with small central navy NIKE tag
          else if (s >= 0.35 && s <= 0.48 && p >= 0.30 && p <= 0.70) {
            col = [242, 244, 246];
            if (s >= 0.39 && s <= 0.43 && p >= 0.45 && p <= 0.55) {
              col = [28, 34, 62];
            }
          }
          // Dark navy outer Swoosh on midfoot lateral flank s in [0.34..0.66], outerDist in [0.05..0.19]
          else if (s >= 0.34 && s <= 0.66 && outerDist >= 0.05 && outerDist <= 0.19) {
            col = [28, 34, 64];
          }
          // Dark navy toe mudguard around forefoot perimeter
          else if (s >= 0.70 && (outerDist < 0.21 || outerDist > 0.79 || s > 0.90)) {
            col = [28, 34, 64];
          }
          setPx(x, y, col[0], col[1], col[2], 255);
        }
      }
    }
  }

  const layoutBoxes = boxes.map((b) => ({
    u0: b.px0 / W,
    u1: (b.px1 + 1) / W,
    v0: 1 - (b.py1 + 1) / H,
    v1: 1 - b.py0 / H,
    pixelBox: { px0: b.px0, px1: b.px1, py0: b.py0, py1: b.py1, bw: b.px1 - b.px0 + 1, bh: b.py1 - b.py0 + 1 },
    toeUp,
    cavityBackFrac: 0.08,
    cavityFrontFrac: 0.34,
    tongueBackFrac: 0.35,
    tongueFrontFrac: 0.47,
    insoleColor: variant === 'lotto' ? '#121418' : '#848890',
    tongueColor: '#f2f4f6',
  }));

  return {
    rgbaData: data,
    width: W,
    height: H,
    shoeLayout: {
      mode: 'pair',
      toeUp,
      boxes: layoutBoxes,
      cavityBackFrac: 0.08,
      cavityFrontFrac: 0.34,
      tongueBackFrac: 0.35,
      tongueFrontFrac: 0.47,
      insoleColor: variant === 'lotto' ? '#121418' : '#848890',
      tongueColor: '#f2f4f6',
    },
  };
}

describe('Sculpted closed shoe preservation & unwrapped shoe texture synthesis', () => {
  test('refineClosedShoeGeometry preserves sculpted closed last untouched in standalone and gently clears avatar instep without toe/heel distortion', () => {
    const sculpted = makeSculptedClosedShoeMock();
    const standaloneOut = refineClosedShoeGeometry(sculpted, {
      isMale: true,
      spec: { kind: 'sneaker', collar: 0.105 },
      standalone: true,
    });
    expect(standaloneOut).toBe(sculpted);
    expect(standaloneOut.groups.map((g) => g.materialIndex)).toEqual([0, 1, 2, 3]);

    const avatarOut = refineClosedShoeGeometry(sculpted, {
      isMale: true,
      spec: { kind: 'sneaker', collar: 0.105 },
      standalone: false,
    });
    expect(avatarOut.groups.map((g) => g.materialIndex)).toEqual([0, 1, 2, 3]);
    const pos = avatarOut.attributes.position.array;
    // Heel collar Z stays un-crushed (no 2.2cm forward tilt), toe tip stays 100% pure
    expect(pos[0 * 3 + 2]).toBeCloseTo(-0.070, 5);
    expect(pos[3 * 3 + 0]).toBeCloseTo(0.1485, 5);
    expect(pos[3 * 3 + 1]).toBeCloseTo(0.025, 5);
    expect(pos[3 * 3 + 2]).toBeCloseTo(0.195, 5);
    // Midfoot lateral wall gains gentle clearance & low dorsal instep rises smoothly above bare foot
    expect(pos[1 * 3 + 0]).toBeGreaterThan(0.1485 + 0.042);
    expect(pos[2 * 3 + 1]).toBeGreaterThan(0.082);
  });

  test('synthesizeShoeSurfaceBuffers keeps Lotto (toeUp=true) tongue clean white, preserves outer navy logo, and blocks heel insole bleed', () => {
    const { rgbaData, width, height, shoeLayout } = makeSyntheticTopDownPairRGBA({ toeUp: true, variant: 'lotto' });
    const res = synthesizeShoeSurfaceBuffers({ rgbaData, width, height, shoeLayout, dominantColor: '#f0f1f3' });
    expect(res).not.toBeNull();
    expect(res.hasUnwrappedUpperAtlas).toBe(true);
    expect(res.hasDedicatedTongueTexture).toBe(true);

    // 1. Tongue texture must have ZERO pitch-black insole pixels
    let darkTonguePx = 0;
    let tongueLumSum = 0;
    const tTotal = res.tongueWidth * res.tongueHeight;
    for (let i = 0; i < tTotal; i++) {
      const o = i * 4;
      const lv = 0.299 * res.tongueData[o] + 0.587 * res.tongueData[o + 1] + 0.114 * res.tongueData[o + 2];
      tongueLumSum += lv;
      if (lv < 40) darkTonguePx++;
    }
    expect(tongueLumSum / tTotal).toBeGreaterThan(210);
    expect(darkTonguePx / tTotal).toBeLessThan(0.05);

    // 2. Outer lateral sidewalls on BOTH feet must preserve the dark navy Lotto side emblem
    const countNavyInRect = (u0, u1, v0, v1) => {
      let navy = 0;
      let total = 0;
      const x0 = Math.floor(u0 * (res.upperWidth - 1));
      const x1 = Math.ceil(u1 * (res.upperWidth - 1));
      const y0 = Math.floor((1 - v1) * (res.upperHeight - 1));
      const y1 = Math.ceil((1 - v0) * (res.upperHeight - 1));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const o = (y * res.upperWidth + x) * 4;
          const r = res.upperData[o];
          const g = res.upperData[o + 1];
          const b = res.upperData[o + 2];
          total++;
          if (b > r + 15 && 0.299 * r + 0.587 * g + 0.114 * b < 110) navy++;
        }
      }
      return navy / Math.max(1, total);
    };
    // side=-1 outer lateral: uLocal in [0.04..0.24] -> u in [0.034..0.128], v in [0.40..0.62]
    expect(countNavyInRect(0.034, 0.128, 0.40, 0.62)).toBeGreaterThan(0.35);
    // side=+1 outer lateral: uLocal in [0.76..0.96] -> u in [0.872..0.966], v in [0.40..0.62]
    expect(countNavyInRect(0.872, 0.966, 0.40, 0.62)).toBeGreaterThan(0.35);

    // 3. Back heel counter (v in [0.03..0.11], center uLocal in [0.32..0.68]) must be clean white, NOT black insole
    let heelLumSum = 0;
    let heelCnt = 0;
    for (let y = Math.floor((1 - 0.11) * (res.upperHeight - 1)); y <= Math.ceil((1 - 0.03) * (res.upperHeight - 1)); y++) {
      for (let x = Math.floor(0.18 * res.upperWidth); x <= Math.ceil(0.32 * res.upperWidth); x++) {
        const o = (y * res.upperWidth + x) * 4;
        heelLumSum += 0.299 * res.upperData[o] + 0.587 * res.upperData[o + 1] + 0.114 * res.upperData[o + 2];
        heelCnt++;
      }
    }
    expect(heelLumSum / Math.max(1, heelCnt)).toBeGreaterThan(200);
  });

  test('synthesizeShoeSurfaceBuffers keeps Nike Dunk (toeUp=false) tongue clean white, preserves outer Swoosh & navy mudguard, and skips side mode', () => {
    const { rgbaData, width, height, shoeLayout } = makeSyntheticTopDownPairRGBA({ toeUp: false, variant: 'dunk' });
    const res = synthesizeShoeSurfaceBuffers({ rgbaData, width, height, shoeLayout, dominantColor: '#283050' });
    expect(res).not.toBeNull();

    // 1. Tongue must stay bright clean white (not grey insole ~136 lum!)
    let tongueLumSum = 0;
    let greyInsolePx = 0;
    const tTotal = res.tongueWidth * res.tongueHeight;
    for (let i = 0; i < tTotal; i++) {
      const o = i * 4;
      const r = res.tongueData[o];
      const g = res.tongueData[o + 1];
      const b = res.tongueData[o + 2];
      const lv = 0.299 * r + 0.587 * g + 0.114 * b;
      tongueLumSum += lv;
      if (Math.hypot(r - 132, g - 136, b - 144) < 22) greyInsolePx++;
    }
    expect(tongueLumSum / tTotal).toBeGreaterThan(210);
    expect(greyInsolePx / tTotal).toBeLessThan(0.02);

    // 2. Outer lateral Swoosh on side=-1 (u in [0.04..0.13], v in [0.38..0.62]) must be preserved
    let swooshNavy = 0;
    let swooshTot = 0;
    for (let y = Math.floor((1 - 0.62) * (res.upperHeight - 1)); y <= Math.ceil((1 - 0.38) * (res.upperHeight - 1)); y++) {
      for (let x = Math.floor(0.04 * res.upperWidth); x <= Math.ceil(0.13 * res.upperWidth); x++) {
        const o = (y * res.upperWidth + x) * 4;
        const lv = 0.299 * res.upperData[o] + 0.587 * res.upperData[o + 1] + 0.114 * res.upperData[o + 2];
        swooshTot++;
        if (lv < 95 && res.upperData[o + 2] > res.upperData[o] + 10) swooshNavy++;
      }
    }
    expect(swooshNavy / Math.max(1, swooshTot)).toBeGreaterThan(0.35);

    // 3. Multi-POV real side photo overrides sidewall cleanly
    const sideW = 128;
    const sideH = 64;
    const sideRgba = new Uint8ClampedArray(sideW * sideH * 4);
    for (let i = 0; i < sideW * sideH; i++) {
      sideRgba[i * 4] = 190;
      sideRgba[i * 4 + 1] = 40;
      sideRgba[i * 4 + 2] = 40;
      sideRgba[i * 4 + 3] = 255;
    }
    const multiRes = synthesizeShoeSurfaceBuffers({
      rgbaData,
      width,
      height,
      shoeLayout,
      sideViewRgba: sideRgba,
      sideViewWidth: sideW,
      sideViewHeight: sideH,
      sideViewLayout: { mode: 'side', toeLeft: true, box: { u0: 0.02, u1: 0.98, v0: 0.02, v1: 0.98 } },
    });
    expect(multiRes.usedRealSidePhoto).toBe(true);
    const sampleSideO = (Math.floor(0.5 * multiRes.upperHeight) * multiRes.upperWidth + Math.floor(0.06 * multiRes.upperWidth)) * 4;
    expect(multiRes.upperData[sampleSideO]).toBeGreaterThan(150);

    // 4. Primary side-view mode returns null so direct side-view UV projection stays untouched
    expect(
      synthesizeShoeSurfaceBuffers({
        rgbaData: sideRgba,
        width: sideW,
        height: sideH,
        shoeLayout: { mode: 'side', toeLeft: true },
      })
    ).toBeNull();
  });
});
