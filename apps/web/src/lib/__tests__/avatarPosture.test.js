import * as THREE from 'three';
import { execFileSync } from 'node:child_process';
import {
  MALE_HEAD_POSTURE_SHIFT_Z,
  normalizeMalePostureDeltaZ,
  normalizeMaleAvatarGeometry,
  normalizeMaleAvatarScene,
} from '@/lib/avatarPosture';
import {
  buildAvatarMorphField,
  applyAvatarMorphsToGeometry,
} from '@/lib/avatarMorphField';
import {
  createRealisticDressGeometry,
  createRealisticTopGeometry,
  createRealisticHeadwearGeometry,
} from '@/lib/garmentBuilder3D';

describe('Male Avatar Posture Normalization & Synced Garment Fit', () => {
  test('head/neck shift aligns craniofacial mesh upright rigidly above y = 1.57 with zero facial distortion', () => {
    const refDz = normalizeMalePostureDeltaZ(0, 1.65, 0.14);
    expect(refDz).toBeCloseTo(MALE_HEAD_POSTURE_SHIFT_Z, 6);

    for (const [x, y, z] of [
      [-0.08, 1.58, 0.16],
      [0.08, 1.66, 0.17],
      [0.0, 1.72, -0.06],
      [0.03, 1.78, 0.05],
    ]) {
      expect(normalizeMalePostureDeltaZ(x, y, z)).toBeCloseTo(MALE_HEAD_POSTURE_SHIFT_Z, 6);
    }
  });

  test('thoracic upper-back hump is pulled forward while lumbar swayback hollow is filled smoothly and arms stay untouched', () => {
    // Upper thoracic kyphotic hump peak (y=1.34, z=-0.117) pulls forward (+Z)
    const humpDz = normalizeMalePostureDeltaZ(0, 1.34, -0.117);
    expect(humpDz).toBeGreaterThan(0.020);

    // Concave lumbar swayback hollow (y=1.13, z=-0.059) settles gently backward (-Z)
    // while keeping pelvis border (y <= 1.02) flat so no backward shelf forms
    const lumbarDz = normalizeMalePostureDeltaZ(0, 1.13, -0.059);
    expect(lumbarDz).toBeLessThan(-0.012);
    expect(Math.abs(normalizeMalePostureDeltaZ(0, 1.00, -0.090))).toBeLessThan(0.001);

    // Outer arms & hands (|x| >= 0.25) remain untouched
    expect(normalizeMalePostureDeltaZ(0.26, 1.32, -0.06)).toBe(0);
    expect(normalizeMalePostureDeltaZ(-0.38, 1.08, 0.01)).toBe(0);

    // Lateral symmetry across X
    expect(normalizeMalePostureDeltaZ(0.09, 1.34, -0.10)).toBeCloseTo(
      normalizeMalePostureDeltaZ(-0.09, 1.34, -0.10),
      6
    );
  });

  test('normalizeMaleAvatarGeometry smooths hips_narrow and waist_thick pelvis-waist morph deltas without creating a backward step', () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([
        0, 0.94, -0.114, // posterior glute
        0, 1.02, -0.088, // pelvis-waist border
        0, 1.12, -0.059, // lumbar waist
      ]), 3)
    );
    const hipsNarrowAttr = new THREE.BufferAttribute(
      new Float32Array([
        -0.01, 0, 0.043,
        -0.01, 0, 0.008,
        0, 0, 0,
      ]),
      3
    );
    const waistThickAttr = new THREE.BufferAttribute(
      new Float32Array([
        0, 0, -0.002,
        0, 0, -0.025,
        0, 0, -0.030,
      ]),
      3
    );
    geo.morphTargetsRelative = true;
    geo.morphAttributes = { position: [hipsNarrowAttr, waistThickAttr] };

    normalizeMaleAvatarGeometry(geo, { hips_narrow: 0, waist_thick: 1 });

    // Glute forward collapse in hips_narrow is attenuated so glutes don't cave behind the waist seam
    expect(hipsNarrowAttr.getZ(0)).toBeLessThan(0.010);
    // Waist_thick shelf just above underwear rim is tapered while full lumbar waist retains expansion
    expect(Math.abs(waistThickAttr.getZ(1))).toBeLessThan(0.010);
    expect(waistThickAttr.getZ(2)).toBeLessThan(-0.025);
  });

  test('normalizeMaleAvatarGeometry and normalizeMaleAvatarScene are strictly idempotent', () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([0, 1.34, -0.117, 0, 1.65, 0.15]), 3)
    );
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial()));

    normalizeMaleAvatarScene(group, true);
    const afterFirst0 = geo.attributes.position.getZ(0);
    const afterFirst1 = geo.attributes.position.getZ(1);
    expect(afterFirst0).toBeGreaterThan(-0.095);
    expect(afterFirst1).toBeCloseTo(0.15 + MALE_HEAD_POSTURE_SHIFT_Z, 6);

    normalizeMaleAvatarGeometry(geo);
    normalizeMaleAvatarScene(group, true);
    expect(geo.attributes.position.getZ(0)).toBeCloseTo(afterFirst0, 6);
    expect(geo.attributes.position.getZ(1)).toBeCloseTo(afterFirst1, 6);
  });

  test('male blazer drapes cleanly outside inner crew tee along upper back without scapula poke-through', () => {
    const tee = createRealisticTopGeometry({
      isMale: true,
      layerOffset: 0.008,
      sleeveFactor: 0.28,
      garmentText: 'White Cotton T-Shirt',
    });
    const blazer = createRealisticTopGeometry({
      isMale: true,
      layerOffset: 0.022,
      isOuterwear: true,
      isOpenFront: true,
      sleeveFactor: 0.90,
      garmentText: 'Charcoal Wool Suit Blazer',
    });

    const minBackZInRange = (geo, yMin, yMax) => {
      const p = geo.attributes.position;
      let minZ = Infinity;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        if (y >= yMin && y <= yMax && Math.abs(p.getX(i)) <= 0.14) {
          minZ = Math.min(minZ, p.getZ(i));
        }
      }
      return minZ;
    };

    // Outerwear must sit clearly behind (more negative Z) the tee across upper back & scapula
    expect(minBackZInRange(blazer, 1.28, 1.42)).toBeLessThan(
      minBackZInRange(tee, 1.28, 1.42) - 0.005
    );

    // Headwear aligns over shifted upright male skull center
    const flatCap = createRealisticHeadwearGeometry({ isMale: true, garmentText: 'Black Tweed Flat Cap' });
    expect(flatCap.boundingBox.max.z).toBeCloseTo(0.165, 2);
  });

  test('morphed male Sherwani keeps compact fitted wrist cuffs, prevents forearm poke-through, and preserves stitched shoulder normals', () => {
    const buf = execFileSync('git', ['show', 'HEAD:apps/web/public/models/avatar_male_1.glb'], { maxBuffer: 50 * 1024 * 1024 });
    const jsonLen = buf.readUInt32LE(12);
    const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
    const bin = buf.subarray(20 + jsonLen + 8);
    const targetNames = json.meshes[0].extras?.targetNames || [];
    const scene = new THREE.Group();
    const influences = { tall: 0.35, heavy: 0.35, waist_thick: 0.25, shoulders_wide: 0.25 };
    const morphedSkinPts = [];

    for (const prim of json.meshes[0].primitives) {
      const pa = json.accessors[prim.attributes.POSITION];
      const bv = json.bufferViews[pa.bufferView];
      const st = bv.byteStride || 12;
      const off = (bv.byteOffset || 0) + (pa.byteOffset || 0);
      const arr = new Float32Array(pa.count * 3);
      for (let i = 0; i < pa.count; i++) {
        const p = off + i * st;
        arr[i * 3] = bin.readFloatLE(p);
        arr[i * 3 + 1] = bin.readFloatLE(p + 4);
        arr[i * 3 + 2] = bin.readFloatLE(p + 8);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      geo.morphTargetsRelative = true;
      const dict = {};
      const mPos = [];
      (prim.targets || []).forEach((tgt, idx) => {
        const tName = targetNames[idx] || `t_${idx}`;
        dict[tName] = idx;
        const ta = tgt?.POSITION != null ? json.accessors[tgt.POSITION] : null;
        const tbv = ta && ta.bufferView != null ? json.bufferViews[ta.bufferView] : null;
        const tarr = new Float32Array(pa.count * 3);
        if (tbv) {
          const tst = tbv.byteStride || 12;
          const toff = (tbv.byteOffset || 0) + (ta.byteOffset || 0);
          for (let i = 0; i < Math.min(pa.count, ta.count); i++) {
            const p = toff + i * tst;
            tarr[i * 3] = bin.readFloatLE(p);
            tarr[i * 3 + 1] = bin.readFloatLE(p + 4);
            tarr[i * 3 + 2] = bin.readFloatLE(p + 8);
          }
        }
        mPos.push(new THREE.BufferAttribute(tarr, 3));
      });
      geo.morphAttributes = { position: mPos };
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
      mesh.morphTargetDictionary = dict;
      scene.add(mesh);
    }

    const field = buildAvatarMorphField(scene, { isMale: true });
    expect(field).not.toBeNull();

    // Collect morphed male arm/forearm skin points using exact normalized GLB + active morph weights
    scene.traverse((m) => {
      if (!m.isMesh) return;
      const p = m.geometry.attributes.position;
      const dict = m.morphTargetDictionary || {};
      const mPos = m.geometry.morphAttributes.position || [];
      for (let i = 0; i < p.count; i++) {
        let sx = p.getX(i), sy = p.getY(i), sz = p.getZ(i);
        for (const [k, w] of Object.entries(influences)) {
          if (dict[k] != null && mPos[dict[k]]) {
            sx += w * mPos[dict[k]].getX(i);
            sy += w * mPos[dict[k]].getY(i);
            sz += w * mPos[dict[k]].getZ(i);
          }
        }
        morphedSkinPts.push([sx, sy, sz]);
      }
    });

    const baseGeo = createRealisticDressGeometry({
      isMale: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      aspect: 0.48,
      garment: { title: 'שרוואני כחול', category: 'Dress', garment_anatomy: null },
      garmentText: 'שרוואני כחול',
    });
    expect(baseGeo.userData.hasSleeves).toBe(true);
    expect(baseGeo.userData.armscyeMeta).toBeTruthy();

    const morphedGeo = applyAvatarMorphsToGeometry(baseGeo, field, influences, { includeArms: true });
    const pos = morphedGeo.attributes.position;
    const norm = morphedGeo.attributes.normal;
    const { torsoVertCount, sleeveEndVertCount, shoulderAcromionRx } = baseGeo.userData.armscyeMeta;

    // 1. Check both wrist cuff rings remain compact (max cross-section radius <= 0.085m -> no exploded flared wings)
    const perSideCount = Math.floor((sleeveEndVertCount - torsoVertCount) / 2);
    const nxRing = 21;
    for (const sideBase of [torsoVertCount, torsoVertCount + perSideCount]) {
      const cuffStart = sideBase + (perSideCount - nxRing);
      let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j < nxRing; j++) {
        cx += pos.getX(cuffStart + j);
        cy += pos.getY(cuffStart + j);
        cz += pos.getZ(cuffStart + j);
      }
      cx /= nxRing; cy /= nxRing; cz /= nxRing;
      let maxR = 0;
      for (let j = 0; j < nxRing; j++) {
        const r = Math.hypot(pos.getX(cuffStart + j) - cx, pos.getY(cuffStart + j) - cy, pos.getZ(cuffStart + j) - cz);
        if (r > maxR) maxR = r;
      }
      expect(maxR).toBeLessThanOrEqual(0.085);
    }

    // 2. Check no morphed arm/forearm skin pokes outside the morphed sleeve tubes (|x| in [0.22..0.40], y in [1.04..1.38])
    const armSkin = morphedSkinPts.filter(([x, y]) => Math.abs(x) >= 0.22 && Math.abs(x) <= 0.40 && y >= 1.04 && y <= 1.38);
    expect(armSkin.length).toBeGreaterThan(20);
    for (const [sx, sy, sz] of armSkin) {
      let bestDistYZ = Infinity;
      let bestSign = 0;
      for (let k = torsoVertCount; k < sleeveEndVertCount; k++) {
        const vx = pos.getX(k);
        if (vx * sx <= 0) continue;
        if (Math.abs(vx - sx) < 0.03) {
          const d = Math.hypot(pos.getY(k) - sy, pos.getZ(k) - sz);
          if (d < bestDistYZ) bestDistYZ = d;
          bestSign = 1;
        }
      }
      if (bestSign) {
        // Compute sleeve center at matching X
        let scy = 0, scz = 0, scR = 0, n = 0;
        const ringPts = [];
        for (let k = torsoVertCount; k < sleeveEndVertCount; k++) {
          const vx = pos.getX(k);
          if (vx * sx > 0 && Math.abs(vx - sx) < 0.025) {
            ringPts.push([pos.getY(k), pos.getZ(k)]);
            scy += pos.getY(k); scz += pos.getZ(k); n++;
          }
        }
        if (n >= 4) {
          scy /= n; scz /= n;
          for (const [ry, rz] of ringPts) scR = Math.max(scR, Math.hypot(ry - scy, rz - scz));
          const skinDist = Math.hypot(sy - scy, sz - scz);
          expect(skinDist).toBeLessThanOrEqual(scR + 0.008);
        }
      }
    }

    // 3. Stitched armscye normals survive morphing (dot > 0.65 at seam)
    const torsoUpper = [];
    for (let i = 0; i < torsoVertCount; i++) {
      if (pos.getY(i) >= 1.25 && Math.abs(pos.getX(i)) >= 0.09) torsoUpper.push(i);
    }
    for (let k = torsoVertCount; k < sleeveEndVertCount; k++) {
      const vx = pos.getX(k);
      const vy = pos.getY(k);
      const vz = pos.getZ(k);
      const absVx = Math.abs(vx);
      if (vy >= 1.28 && absVx >= 0.14 && absVx <= shoulderAcromionRx + 0.015) {
        let bestIdx = -1, bestD2 = Infinity;
        for (const ti of torsoUpper) {
          if (pos.getX(ti) * vx < 0) continue;
          const d2 = (pos.getX(ti) - vx) ** 2 + (pos.getY(ti) - vy) ** 2 + (pos.getZ(ti) - vz) ** 2;
          if (d2 < bestD2) { bestD2 = d2; bestIdx = ti; }
        }
        expect(bestIdx).toBeGreaterThanOrEqual(0);
        const dot = norm.getX(k) * norm.getX(bestIdx) + norm.getY(k) * norm.getY(bestIdx) + norm.getZ(k) * norm.getZ(bestIdx);
        expect(dot).toBeGreaterThan(0.65);
      }
    }
  });
});
