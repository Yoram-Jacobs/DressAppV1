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
const { normalizeSlipOnFootwearSpec } = require('@/components/GarmentMesh3D');

function makePointGeometry(points) {
  const geo = new THREE.BufferGeometry();
  const flat = [];
  points.forEach(([x, y, z]) => flat.push(x, y, z));
  geo.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
  return geo;
}

describe('Closed low-profile slip-on footwear retraction & classification', () => {
  test('retracts midfoot/instep and toes inside closed slip-on/loafer shoes while keeping bare ankles visible', () => {
    // Male points:
    // 0: dorsal midfoot/instep (y=0.072, z=0.070) -> previously poked through top of slip-on!
    // 1: forefoot vamp (y=0.048, z=0.105) -> inside slip-on vamp
    // 2: toe box (y=0.025, z=0.165) -> inside toe box
    // 3: rear sole/heel pad inside cavity (y=0.020, z=-0.055) -> inside heel cup
    // 4: bare ankle above low collar (y=0.095, z=-0.005) -> MUST remain completely bare/unretracted
    // 5: bare lower shin (y=0.120, z=0.010) -> MUST remain completely bare/unretracted
    const pts = [
      [0.155, 0.072, 0.070],
      [0.148, 0.048, 0.105],
      [0.148, 0.025, 0.165],
      [0.152, 0.020, -0.055],
      [0.145, 0.095, -0.005],
      [0.145, 0.120, 0.010],
    ];
    const geo = makePointGeometry(pts);
    retractCoveredAvatarSkin(
      geo,
      { hasShoes: true, shoeKind: 'loafer', shoeCollar: 0.092 },
      true
    );
    const arr = geo.attributes.position.array;

    // Dorsal midfoot/instep must drop well below loafer dorsal shell (~0.055 at z=0.070)
    expect(arr[1]).toBeLessThan(0.050);
    // Forefoot vamp must drop inside forefoot upper (<0.038)
    expect(arr[4]).toBeLessThan(0.036);
    // Toe box stays low & tucked toward foot centerline
    expect(arr[7]).toBeLessThan(0.025);
    expect(Math.abs(arr[6] - 0.148)).toBeLessThan(0.001);
    // Lower heel pad retracted inward
    expect(arr[10]).toBeLessThan(0.022);
    // Bare ankle & shin remain completely untouched above low-profile collar
    expect(arr[12]).toBeCloseTo(0.145, 5);
    expect(arr[13]).toBeCloseTo(0.095, 5);
    expect(arr[14]).toBeCloseTo(-0.005, 5);
    expect(arr[15]).toBeCloseTo(0.145, 5);
    expect(arr[16]).toBeCloseTo(0.120, 5);
  });

  test('works identically for female avatar foot & ankle coordinates under loafer/slip-on', () => {
    const pts = [
      [0.175, 0.070, 0.110], // female midfoot/instep poke-through point
      [0.165, 0.098, 0.035], // female bare ankle above collar
    ];
    const geo = makePointGeometry(pts);
    retractCoveredAvatarSkin(
      geo,
      { hasShoes: true, shoeKind: 'loafer', shoeCollar: 0.092 },
      false
    );
    const arr = geo.attributes.position.array;
    expect(arr[1]).toBeLessThan(0.048);
    expect(arr[3]).toBeCloseTo(0.165, 5);
    expect(arr[4]).toBeCloseTo(0.098, 5);
    expect(arr[5]).toBeCloseTo(0.035, 5);
  });

  test('preserves open instep for heels/open-flats, leaves sandals untouched, and retracts boot shafts', () => {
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
    expect(sneakerGeo.attributes.position.array[1]).toBeLessThan(0.065);
    expect(sneakerGeo.attributes.position.array[3]).toBeCloseTo(0.145, 5);
    expect(sneakerGeo.attributes.position.array[4]).toBeCloseTo(0.118, 5);

    const bootGeo = makePointGeometry([[0.155, 0.060, 0.080], [0.165, 0.120, -0.005]]);
    retractCoveredAvatarSkin(bootGeo, { hasShoes: true, shoeKind: 'ankle_boot', shoeCollar: 0.135 }, true);
    expect(bootGeo.attributes.position.array[4]).toBeCloseTo(0.120, 5);
    // Boot shaft retracts X toward legCx=0.145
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
