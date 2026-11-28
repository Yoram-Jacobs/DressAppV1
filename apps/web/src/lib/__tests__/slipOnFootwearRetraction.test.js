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
  test('keeps avatar foot Z unshifted and comfortably fitted inside slip-on/loafer while keeping bare ankles visible', () => {
    const pts = [
      [0.155, 0.072, 0.070], // 0: midfoot/instep -> tucks below expanded leather upper
      [0.148, 0.048, 0.105], // 1: forefoot vamp
      [0.148, 0.025, 0.165], // 2: toe box
      [0.152, 0.020, -0.055], // 3: rear heel inside cavity (Z must NOT move forward!)
      [0.145, 0.095, -0.005], // 4: bare ankle above collar -> untouched
      [0.145, 0.120, 0.010], // 5: bare lower shin -> untouched
    ];
    const geo = makePointGeometry(pts);
    retractCoveredAvatarSkin(
      geo,
      { hasShoes: true, shoeKind: 'loafer', shoeCollar: 0.092 },
      true
    );
    const arr = geo.attributes.position.array;

    // Z coordinates NEVER move forward (~1 inch bug eliminated)
    expect(arr[2]).toBeCloseTo(0.070, 5);
    expect(arr[5]).toBeCloseTo(0.105, 5);
    expect(arr[8]).toBeCloseTo(0.165, 5);
    expect(arr[11]).toBeCloseTo(-0.055, 5);

    // Gentle comfortable width (no harsh 0.15x/0.42x cylinder cramp)
    expect(Math.abs(arr[0] - 0.148)).toBeGreaterThan(0.005);
    // Dorsal midfoot/instep fits comfortably beneath expanded loafer upper (~0.068)
    expect(arr[1]).toBeLessThan(0.060);
    // Bare ankle & shin remain completely untouched above low-profile collar
    expect(arr[12]).toBeCloseTo(0.145, 5);
    expect(arr[13]).toBeCloseTo(0.095, 5);
    expect(arr[14]).toBeCloseTo(-0.005, 5);
    expect(arr[15]).toBeCloseTo(0.145, 5);
    expect(arr[16]).toBeCloseTo(0.120, 5);
  });

  test('works cleanly for female avatar foot & ankle coordinates under loafer/slip-on', () => {
    const pts = [
      [0.175, 0.070, 0.110],
      [0.165, 0.098, 0.035],
    ];
    const geo = makePointGeometry(pts);
    retractCoveredAvatarSkin(
      geo,
      { hasShoes: true, shoeKind: 'loafer', shoeCollar: 0.092 },
      false
    );
    const arr = geo.attributes.position.array;
    expect(arr[1]).toBeLessThan(0.060);
    expect(arr[2]).toBeCloseTo(0.110, 5);
    expect(arr[3]).toBeCloseTo(0.165, 5);
    expect(arr[4]).toBeCloseTo(0.098, 5);
    expect(arr[5]).toBeCloseTo(0.035, 5);
  });

  test('removes cylindrical collarWall figures from closed shoes and replaces them with a flush footbed', () => {
    const raw = makeMockShoeWithCylinder();
    const refined = refineClosedShoeGeometry(raw, {
      isMale: true,
      spec: { kind: 'loafer', collar: 0.092 },
    });

    const g2 = refined.groups.filter((g) => g.materialIndex === 2);
    expect(g2.length).toBe(1);
    // Every vertex referenced by group 2 (footbed) must lie flush on soleTop (< 0.005), NEVER tall cylinder (0.095)!
    const idx = refined.getIndex().array;
    const pos = refined.attributes.position.array;
    let maxGroup2Y = -Infinity;
    for (let i = g2[0].start; i < g2[0].start + g2[0].count; i++) {
      const y = pos[idx[i] * 3 + 1];
      if (y > maxGroup2Y) maxGroup2Y = y;
    }
    expect(maxGroup2Y).toBeLessThan(0.005);

    // Closed loafer upper dorsal vertices gain comfortable +4..15mm headroom while welt stays fixed
    expect(pos[2 * 3 + 1]).toBeGreaterThan(0.055);
    expect(pos[0 * 3 + 1]).toBeCloseTo(-0.005, 5);

    // Sandals and boots bypass refineClosedShoeGeometry unchanged
    const rawSandal = makeMockShoeWithCylinder();
    expect(refineClosedShoeGeometry(rawSandal, { isMale: true, spec: { kind: 'sandal' } })).toBe(rawSandal);
    const rawBoot = makeMockShoeWithCylinder();
    expect(refineClosedShoeGeometry(rawBoot, { isMale: true, spec: { kind: 'boot' } })).toBe(rawBoot);
  });

  test('preserves open instep for heels/open-flats, leaves sandals untouched, and retracts boot shafts without Z push', () => {
    const instep = [0.175, 0.068, 0.110];
    const ankle = [0.160, 0.120, 0.035];

    const heelGeo = makePointGeometry([instep, ankle]);
    retractCoveredAvatarSkin(heelGeo, { hasShoes: true, shoeKind: 'heel', shoeCollar: 0.082 }, false);
    expect(heelGeo.attributes.position.array[1]).toBeCloseTo(0.068, 5);

    const sandalGeo = makePointGeometry([instep, ankle]);
    retractCoveredAvatarSkin(sandalGeo, { hasShoes: true, shoeKind: 'sandal', shoeCollar: 0.065 }, false);
    expect(sandalGeo.attributes.position.array[1]).toBeCloseTo(0.068, 5);

    const sneakerGeo = makePointGeometry([[0.155, 0.080, 0.060], [0.145, 0.118, -0.005]]);
    retractCoveredAvatarSkin(sneakerGeo, { hasShoes: true, shoeKind: 'sneaker', shoeCollar: 0.105 }, true);
    expect(sneakerGeo.attributes.position.array[1]).toBeLessThan(0.072);
    expect(sneakerGeo.attributes.position.array[2]).toBeCloseTo(0.060, 5);
    expect(sneakerGeo.attributes.position.array[3]).toBeCloseTo(0.145, 5);
    expect(sneakerGeo.attributes.position.array[4]).toBeCloseTo(0.118, 5);

    const bootGeo = makePointGeometry([[0.155, 0.060, -0.020], [0.165, 0.120, -0.005]]);
    retractCoveredAvatarSkin(bootGeo, { hasShoes: true, shoeKind: 'ankle_boot', shoeCollar: 0.135 }, true);
    expect(bootGeo.attributes.position.array[1]).toBeLessThan(0.056);
    expect(bootGeo.attributes.position.array[2]).toBeCloseTo(-0.020, 5); // boot Z no longer pushed forward!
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
