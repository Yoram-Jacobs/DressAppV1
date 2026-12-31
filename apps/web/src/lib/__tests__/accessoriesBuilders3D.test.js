import * as THREE from 'three';
import {
  createAnatomicalAccessoryGeometry,
  JEWELRY_AND_NECKWEAR_SUBTYPES,
} from '../anatomicalGarmentGeometry';
import {
  createJewelryOrNeckwearGeometry,
  normalizeAccessorySubtype,
} from '../jewelryAndNeckwear3D';

function assertValidGeometry(geo, { expectRigid = false } = {}) {
  expect(geo).toBeInstanceOf(THREE.BufferGeometry);
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const dw = geo.attributes.deformWeight;
  const idx = geo.index;

  expect(pos).toBeDefined();
  expect(norm).toBeDefined();
  expect(uv).toBeDefined();
  expect(dw).toBeDefined();
  expect(idx).toBeDefined();

  expect(pos.count).toBeGreaterThan(20);
  expect(norm.count).toBe(pos.count);
  expect(uv.count).toBe(pos.count);
  expect(dw.count).toBe(pos.count);
  expect(idx.count).toBeGreaterThan(0);
  expect(idx.count % 3).toBe(0);

  for (let i = 0; i < pos.count; i++) {
    expect(Number.isFinite(pos.getX(i))).toBe(true);
    expect(Number.isFinite(pos.getY(i))).toBe(true);
    expect(Number.isFinite(pos.getZ(i))).toBe(true);

    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);
    expect(Number.isFinite(nx)).toBe(true);
    expect(Number.isFinite(ny)).toBe(true);
    expect(Number.isFinite(nz)).toBe(true);
    expect(Math.hypot(nx, ny, nz)).toBeGreaterThan(0.5);

    expect(Number.isFinite(uv.getX(i))).toBe(true);
    expect(Number.isFinite(uv.getY(i))).toBe(true);

    const w = dw.getX(i);
    expect(Number.isFinite(w)).toBe(true);
    expect(w).toBe(expectRigid ? 0.0 : 1.0);
  }

  for (let i = 0; i < idx.count; i++) {
    const v = idx.getX(i);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(pos.count);
  }

  geo.computeBoundingBox();
  return geo.boundingBox;
}

/**
 * Checks closed-manifold watertightness by welding identical XYZ vertices (quantized to 1e-5 m)
 * and verifying every directed boundary edge `(a, b)` matches its opposite `(b, a)`.
 */
function measureBoundaryEdges(geo) {
  const pos = geo.attributes.position;
  const idx = geo.index;
  const keyMap = new Map();
  const vertToWelded = new Int32Array(pos.count);
  let nextId = 0;

  for (let i = 0; i < pos.count; i++) {
    const qx = Math.round(pos.getX(i) * 1e5);
    const qy = Math.round(pos.getY(i) * 1e5);
    const qz = Math.round(pos.getZ(i) * 1e5);
    const key = `${qx},${qy},${qz}`;
    let id = keyMap.get(key);
    if (id === undefined) {
      id = nextId++;
      keyMap.set(key, id);
    }
    vertToWelded[i] = id;
  }

  const edgeCounts = new Map();
  const addEdge = (a, b) => {
    if (a === b) return;
    const key = `${a}->${b}`;
    edgeCounts.set(key, (edgeCounts.get(key) || 0) + 1);
  };

  for (let i = 0; i < idx.count; i += 3) {
    const a = vertToWelded[idx.getX(i)];
    const b = vertToWelded[idx.getX(i + 1)];
    const c = vertToWelded[idx.getX(i + 2)];
    if (a === b || b === c || c === a) continue;
    addEdge(a, b);
    addEdge(b, c);
    addEdge(c, a);
  }

  let openOrBad = 0;
  for (const [edge, count] of edgeCounts.entries()) {
    const [a, b] = edge.split('->');
    const rev = edgeCounts.get(`${b}->${a}`) || 0;
    if (count !== rev) openOrBad++;
  }
  return openOrBad;
}

describe('jewelryAndNeckwear3D & createAnatomicalAccessoryGeometry', () => {
  test('exports all 7 canonical jewelry & neckwear subtypes', () => {
    expect(JEWELRY_AND_NECKWEAR_SUBTYPES).toEqual([
      'bowtie',
      'scarf',
      'necklace',
      'choker',
      'earrings',
      'bracelet',
      'ring',
    ]);
  });

  test.each([false, true])(
    'produces valid, finite, watertight geometries for all 7 subtypes (isMale=%s)',
    (isMale) => {
      for (const subtype of JEWELRY_AND_NECKWEAR_SUBTYPES) {
        const geo = createAnatomicalAccessoryGeometry(subtype, { isMale });
        const box = assertValidGeometry(geo, { expectRigid: subtype === 'earrings' });
        expect(geo.userData.accessorySubtype).toBe(subtype);
        expect(geo.userData.isRigidAnchor).toBe(subtype === 'earrings');
        expect(measureBoundaryEdges(geo)).toBe(0);

        const size = new THREE.Vector3();
        box.getSize(size);
        expect(size.x).toBeGreaterThan(0.005);
        expect(size.y).toBeGreaterThan(0.005);
        expect(size.z).toBeGreaterThan(0.005);
      }
    }
  );

  test.each([
    {
      isMale: false,
      neckY: 1.44,
      chokerMinY: 1.425,
      earY: 1.536,
      earX: 0.074,
      wristX: 0.371,
      wristY: 0.958,
      ringX: 0.445,
      ringY: 0.822,
    },
    {
      isMale: true,
      neckY: 1.51,
      chokerMinY: 1.515,
      earY: 1.632,
      earX: 0.077,
      wristX: 0.424,
      wristY: 1.036,
      ringX: 0.487,
      ringY: 0.896,
    },
  ])(
    'positions every subtype accurately relative to avatar landmarks (isMale=$isMale)',
    ({ isMale, neckY, chokerMinY, earY, earX, wristX, wristY, ringX, ringY }) => {
      const bowtie = createAnatomicalAccessoryGeometry('bowtie', { isMale });
      const bBox = assertValidGeometry(bowtie);
      expect(bBox.min.x).toBeLessThan(-0.045);
      expect(bBox.max.x).toBeGreaterThan(0.045);
      expect(bBox.max.y).toBeGreaterThan(neckY - 0.02);
      expect(bBox.min.y).toBeLessThan(neckY + 0.02);
      expect(bBox.max.z).toBeGreaterThan(0.06);
      expect(bBox.min.z).toBeLessThan(0.0);

      const scarf = createAnatomicalAccessoryGeometry('scarf', { isMale });
      const sBox = assertValidGeometry(scarf);
      expect(sBox.max.y).toBeGreaterThan(neckY);
      expect(sBox.min.y).toBeLessThan(neckY - 0.25);
      expect(sBox.min.z).toBeLessThan(-0.02);
      expect(sBox.max.z).toBeGreaterThan(0.11);

      const choker = createAnatomicalAccessoryGeometry('choker', { isMale });
      const cBox = assertValidGeometry(choker);
      expect(cBox.min.y).toBeGreaterThan(chokerMinY);
      expect(cBox.min.z).toBeLessThan(-0.02);
      expect(cBox.max.z).toBeGreaterThan(0.06);

      const necklace = createAnatomicalAccessoryGeometry('necklace', { isMale });
      const nBox = assertValidGeometry(necklace);
      expect(nBox.min.y).toBeLessThan(cBox.min.y - 0.06);
      expect(nBox.max.y).toBeGreaterThan(neckY - 0.01);
      expect(nBox.min.z).toBeLessThan(-0.02);
      expect(nBox.max.z).toBeGreaterThan(0.10);

      const earrings = createAnatomicalAccessoryGeometry('earrings', { isMale });
      const eBox = assertValidGeometry(earrings, { expectRigid: true });
      expect(eBox.min.x).toBeLessThan(-earX);
      expect(eBox.max.x).toBeGreaterThan(earX);
      expect(eBox.max.y).toBeGreaterThan(earY - 0.005);
      expect(eBox.min.y).toBeLessThan(earY - 0.02);

      const bracelet = createAnatomicalAccessoryGeometry('bracelet', { isMale });
      const brBox = assertValidGeometry(bracelet);
      const brCenter = new THREE.Vector3();
      brBox.getCenter(brCenter);
      expect(Math.abs(brCenter.x - wristX)).toBeLessThan(0.02);
      expect(Math.abs(brCenter.y - wristY)).toBeLessThan(0.02);

      const ring = createAnatomicalAccessoryGeometry('ring', { isMale });
      const rBox = assertValidGeometry(ring);
      const rCenter = new THREE.Vector3();
      const rSize = new THREE.Vector3();
      rBox.getCenter(rCenter);
      rBox.getSize(rSize);
      expect(Math.abs(rCenter.x - ringX)).toBeLessThan(0.015);
      expect(Math.abs(rCenter.y - ringY)).toBeLessThan(0.015);
      expect(rSize.x).toBeLessThan(0.055);
      expect(rSize.y).toBeLessThan(0.045);
    }
  );

  test('supports side, pendant, hoop/stud, dropLength, bandWidth, and alias routing', () => {
    const rightBracelet = createAnatomicalAccessoryGeometry('bracelet', {
      isMale: false,
      side: 'right',
    });
    expect(assertValidGeometry(rightBracelet).max.x).toBeLessThan(-0.30);

    const bothRings = createAnatomicalAccessoryGeometry('ring', {
      isMale: true,
      side: 'both',
    });
    const bothRingBox = assertValidGeometry(bothRings);
    expect(bothRingBox.min.x).toBeLessThan(-0.45);
    expect(bothRingBox.max.x).toBeGreaterThan(0.45);
    expect(measureBoundaryEdges(bothRings)).toBe(0);

    const leftEarring = createAnatomicalAccessoryGeometry('jewelry', {
      subtype: 'earring',
      side: 'left',
      garmentText: 'gold hoop earrings',
    });
    const leBox = assertValidGeometry(leftEarring, { expectRigid: true });
    expect(leBox.min.x).toBeGreaterThan(0.05);
    expect(measureBoundaryEdges(leftEarring)).toBe(0);

    const studEarrings = createAnatomicalAccessoryGeometry('earrings', {
      garmentText: 'pearl stud earrings',
    });
    const studBox = assertValidGeometry(studEarrings, { expectRigid: true });
    const dropBox = createAnatomicalAccessoryGeometry('earrings', {
      dropLength: 0.05,
    }).boundingBox;
    expect(studBox.max.y - studBox.min.y).toBeLessThan(dropBox.max.y - dropBox.min.y);

    const plainChain = createAnatomicalAccessoryGeometry('necklace', { pendant: false });
    const withPendant = createAnatomicalAccessoryGeometry('necklace', { pendant: true });
    expect(withPendant.attributes.position.count).toBeGreaterThan(plainChain.attributes.position.count);

    const wideChoker = createAnatomicalAccessoryGeometry('choker', { bandWidth: 0.032 });
    const narrowChoker = createAnatomicalAccessoryGeometry('choker', { bandWidth: 0.010 });
    expect(wideChoker.boundingBox.max.y - wideChoker.boundingBox.min.y).toBeGreaterThan(
      narrowChoker.boundingBox.max.y - narrowChoker.boundingBox.min.y
    );

    expect(normalizeAccessorySubtype('neckwear', { garmentText: 'silk bow tie' })).toBe('bowtie');
    expect(normalizeAccessorySubtype('necktie', { garmentText: 'gold pendant necklace' })).toBe('necklace');
    expect(normalizeAccessorySubtype('necktie', { garmentText: 'black velvet choker' })).toBe('choker');
    expect(normalizeAccessorySubtype('watch', { garmentText: 'gold charm bracelet' })).toBe('bracelet');
    expect(normalizeAccessorySubtype('watch', { garmentText: 'silver watch bracelet' })).toBeNull();
    expect(normalizeAccessorySubtype('jewelry', { subtype: 'bangle' })).toBe('bracelet');
    expect(normalizeAccessorySubtype('accessory', { garmentText: 'cashmere shawl' })).toBe('scarf');
    expect(normalizeAccessorySubtype('accessory', { garmentText: 'leather belt' })).toBeNull();
    expect(() => createJewelryOrNeckwearGeometry('unknown_piece')).toThrow();
  });

  test('preserves backwards compatibility for watch, necktie, headwear, glasses, bag, and belt', () => {
    const watch = createAnatomicalAccessoryGeometry('watch', { isMale: true });
    expect(watch.attributes.position.count).toBeGreaterThan(50);
    expect(watch.boundingBox || (watch.computeBoundingBox(), watch.boundingBox)).toBeDefined();
    expect(watch.boundingBox.min.x).toBeGreaterThan(0.30);

    const plainTie = createAnatomicalAccessoryGeometry('necktie', {
      isMale: true,
      hasCollaredTop: true,
      garmentText: 'navy silk tie',
    });
    expect(plainTie.userData.isNecktieOverlay).toBe(true);
    expect(plainTie.userData.accessorySubtype).toBeUndefined();

    const scarfViaNecktie = createAnatomicalAccessoryGeometry('necktie', {
      isMale: false,
      garmentText: 'wool scarf',
    });
    expect(scarfViaNecktie.userData.accessorySubtype).toBe('scarf');
    expect(measureBoundaryEdges(scarfViaNecktie)).toBe(0);

    const bowtieViaNecktie = createAnatomicalAccessoryGeometry('necktie', {
      isMale: true,
      garmentText: 'black satin bow tie',
    });
    expect(bowtieViaNecktie.userData.accessorySubtype).toBe('bowtie');
    expect(measureBoundaryEdges(bowtieViaNecktie)).toBe(0);

    const headwear = createAnatomicalAccessoryGeometry('headwear', { isMale: false });
    headwear.computeBoundingBox();
    expect(headwear.boundingBox.min.y).toBeGreaterThan(1.55);

    const glasses = createAnatomicalAccessoryGeometry('glasses', { isMale: true });
    expect(glasses.groups.length).toBe(2);

    const bag = createAnatomicalAccessoryGeometry('bag', {
      isMale: false,
      garmentText: 'crossbody bag',
    });
    bag.computeBoundingBox();
    expect(bag.boundingBox.min.x).toBeLessThan(-0.15);

    const belt = createAnatomicalAccessoryGeometry('belt', { isMale: true });
    expect(belt.attributes.position.count).toBeGreaterThan(50);
  });

  test('3D glasses clear female and male nose bridges & brows while centering on measured eye height', () => {
    const fs = require('fs');
    const path = require('path');
    for (const [isMale, file, matName, expectedEyeY] of [
      [false, 'avatar_female_1.glb', 'MBLab_skin3.001', 1.565],
      [true, 'avatar_male_1.glb', 'MBLab_skin3', 1.67],
    ]) {
      const glbPath = path.resolve(__dirname, '../../../public/models', file);
      const buf = fs.readFileSync(glbPath);
      const jl = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jl));
      const binStart = 20 + jl + 8;
      const skin = [];
      for (const m of gltf.meshes || []) {
        for (const pr of m.primitives || []) {
          const mat = pr.material !== undefined ? (gltf.materials?.[pr.material]?.name || '') : '';
          if (mat !== matName) continue;
          const acc = gltf.accessors[pr.attributes.POSITION];
          const bv = gltf.bufferViews[acc.bufferView];
          const off = binStart + (bv.byteOffset || 0) + (acc.byteOffset || 0);
          const st = bv.byteStride || 12;
          for (let i = 0; i < acc.count; i++) {
            skin.push(buf.readFloatLE(off + i * st), buf.readFloatLE(off + i * st + 4), buf.readFloatLE(off + i * st + 8));
          }
        }
      }
      const gGeo = createAnatomicalAccessoryGeometry('glasses', { isMale, aspect: 2.6 });
      expect(gGeo.userData.yEye).toBeCloseTo(expectedEyeY, 3);
      const gp = gGeo.attributes.position.array;
      let minZClear = Infinity;
      for (let i = 0; i < 85; i++) {
        const gx = gp[i * 3], gy = gp[i * 3 + 1], gz = gp[i * 3 + 2];
        for (let k = 0; k < skin.length; k += 3) {
          if (Math.abs(skin[k] - gx) < 0.008 && Math.abs(skin[k + 1] - gy) < 0.008) {
            minZClear = Math.min(minZClear, gz - skin[k + 2]);
          }
        }
      }
      expect(minZClear).toBeGreaterThan(0.001);
    }
  });
});
