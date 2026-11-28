import fs from 'fs';
import path from 'path';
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

import {
  fillTransparentCanvasMargins,
  healCutoutDetailNotches,
  extractTopPhotoUvLayout,
  remapTopTshirtSleeveUvs,
} from '@/components/GarmentMesh3D';

function readGlbPosUv(relPath) {
  const full = path.resolve(__dirname, '../../../public/models/templates', relPath);
  const buf = fs.readFileSync(full);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  const binOff = 20 + jsonLen + 8;

  const readAccessor = (accIdx) => {
    const acc = gltf.accessors[accIdx];
    const bv = gltf.bufferViews[acc.bufferView];
    const off = binOff + (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const numComp = acc.type === 'VEC3' ? 3 : 2;
    const arr = new Float32Array(acc.count * numComp);
    const stride = bv.byteStride || numComp * 4;
    for (let i = 0; i < acc.count; i++) {
      for (let c = 0; c < numComp; c++) {
        arr[i * numComp + c] = buf.readFloatLE(off + i * stride + c * 4);
      }
    }
    return arr;
  };

  const prim = gltf.meshes[0].primitives[0];
  const posArr = readAccessor(prim.attributes.POSITION);
  const uvArr = readAccessor(prim.attributes.TEXCOORD_0);
  const idxAcc = gltf.accessors[prim.indices];
  const idxBv = gltf.bufferViews[idxAcc.bufferView];
  const idxOff = binOff + (idxBv.byteOffset || 0) + (idxAcc.byteOffset || 0);
  const idxArr = new Uint32Array(idxAcc.count);
  for (let i = 0; i < idxAcc.count; i++) {
    idxArr[i] = idxAcc.componentType === 5123 ? buf.readUInt16LE(idxOff + i * 2) : buf.readUInt32LE(idxOff + i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  geo.setIndex(new THREE.BufferAttribute(idxArr, 1));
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

  test('extractTopPhotoUvLayout & remapTopTshirtSleeveUvs map sleeve stripes cleanly on both male and female top_tshirt GLBs without altering chest logo UVs', () => {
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

    for (const relPath of ['male/top_tshirt.glb', 'female/top_tshirt.glb']) {
      const { posAttr, uvAttr, geo } = readGlbPosUv(relPath);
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

      // 2. Top-ridge sleeve vertices near z ~ 0 map onto the diagonal sleeve wing (NOT empty margin below sleeve!)
      let checkedRidgeVerts = 0;
      for (let i = 0; i < finalPos.count; i++) {
        const x = finalPos.getX(i);
        const y = finalPos.getY(i);
        const z = finalPos.getZ(i);
        if (x > 0.24 && y > 1.24 && Math.abs(z) < 0.025) {
          const u = finalUv.getX(i);
          const v = finalUv.getY(i);
          expect(u).toBeGreaterThanOrEqual(layout.uTorsoR - 0.05);
          expect(u).toBeLessThanOrEqual(0.99);
          expect(v).toBeGreaterThan(0.60);
          checkedRidgeVerts++;
        }
      }
      expect(checkedRidgeVerts).toBeGreaterThan(0);
    }
  });
});
