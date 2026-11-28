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
