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
  createRealisticBottomGeometry,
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

  test('thoracic upper-back hump eases mildly while lumbar lordosis S-curve is preserved and arms stay untouched', () => {
    // Upper thoracic kyphotic hump peak (y=1.34, z=-0.117) eases gently (+Z) without flattening flat
    const humpDz = normalizeMalePostureDeltaZ(0, 1.34, -0.117);
    expect(humpDz).toBeGreaterThan(0.008);
    expect(humpDz).toBeLessThan(0.020);

    // Lumbar lordosis curve (y=1.13, z=-0.059) is preserved naturally while pelvis border (y <= 1.02) stays untouched
    const lumbarDz = normalizeMalePostureDeltaZ(0, 1.13, -0.059);
    expect(lumbarDz).toBeGreaterThanOrEqual(0);
    expect(lumbarDz).toBeLessThan(0.008);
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

  test('normalizeMaleAvatarGeometry smooths hips_narrow and waist_thick pelvis-waist morph deltas while keeping lumbar S-curve', () => {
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
    // Waist_thick shelf just above underwear rim is tapered and posterior lumbar curve is preserved
    expect(Math.abs(waistThickAttr.getZ(1))).toBeLessThan(0.010);
    expect(waistThickAttr.getZ(2)).toBeGreaterThan(-0.020);
    expect(waistThickAttr.getZ(2)).toBeLessThan(-0.008);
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
    expect(afterFirst0).toBeGreaterThan(-0.108);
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
    expect(flatCap.boundingBox.max.z).toBeCloseTo(0.170, 2);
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

  function loadRealAvatarField(relPath, isMale) {
    const buf = execFileSync('git', ['show', `HEAD:${relPath}`], { maxBuffer: 50 * 1024 * 1024 });
    const jsonLen = buf.readUInt32LE(12);
    const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
    const bin = buf.subarray(20 + jsonLen + 8);
    const targetNames = json.meshes[0].extras?.targetNames || [];
    const scene = new THREE.Group();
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
    return buildAvatarMorphField(scene, { isMale });
  }

  test('morphed male Sherwani eliminates side/posterior hip shelves and obeys straight gravity drape', () => {
    const maleField = loadRealAvatarField('apps/web/public/models/avatar_male_1.glb', true);
    const presets = [
      { heavy: 0.4, waist_thick: 0.3, tall: 0.3, shoulders_wide: 0.25 },
      { heavy: 0.8, waist_thick: 0.6, hips_wide: 0.5 },
      { heavy: 0.5, waist_thick: 0.5, hips_narrow: 0.5 },
    ];

    for (const inf of presets) {
      const baseGeo = createRealisticDressGeometry({
        isMale: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        aspect: 0.48,
        garment: { title: 'שרוואני כחול', category: 'Dress', garment_anatomy: null },
        garmentText: 'שרוואני כחול',
      });
      const morphed = applyAvatarMorphsToGeometry(baseGeo, maleField, inf, { includeArms: true });
      const mp = morphed.attributes.position;
      const torsoEnd = baseGeo.userData.armscyeMeta.torsoVertCount;

      // Group torso vertices into horizontal bands (0.04m) from waist down to hem
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < torsoEnd; i++) {
        const y = mp.getY(i);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const bandTop = minY + (maxY - minY) * 0.60; // waist/hip down to hem
      const step = 0.04;
      const bands = [];
      for (let y0 = bandTop; y0 >= minY + 0.01; y0 -= step) {
        let rx = 0;
        let zB = Infinity;
        let cnt = 0;
        for (let i = 0; i < torsoEnd; i++) {
          const y = mp.getY(i);
          if (y <= y0 && y > y0 - step) {
            rx = Math.max(rx, Math.abs(mp.getX(i)));
            zB = Math.min(zB, mp.getZ(i));
            cnt++;
          }
        }
        if (cnt >= 10) bands.push({ y: y0 - step * 0.5, rx, zB });
      }
      expect(bands.length).toBeGreaterThanOrEqual(8);

      // Verify zero abrupt side or posterior inward shelf between consecutive bands
      let maxSideDrop = 0;
      let maxBackDrop = 0;
      for (let b = 1; b < bands.length; b++) {
        maxSideDrop = Math.max(maxSideDrop, bands[b - 1].rx - bands[b].rx);
        maxBackDrop = Math.max(maxBackDrop, bands[b].zB - bands[b - 1].zB);
      }
      expect(maxSideDrop).toBeLessThanOrEqual(0.008);
      expect(maxBackDrop).toBeLessThanOrEqual(0.008);

      // Straight cut obeys gravity: hem width stays >= hip width (no pencil-skirt pinch)
      const midBand = bands[Math.floor(bands.length * 0.35)];
      const hemBand = bands[bands.length - 1];
      expect(hemBand.rx).toBeGreaterThanOrEqual(midBand.rx - 0.006);
    }

    // Group 2 duplicated side-flank quads (appended after sleeveEndVertCount) must stay
    // 100% watertight (0mm gap) and share welded smooth normals with Group 0/1 after morphing!
    const tiledBase = createRealisticDressGeometry({
      isMale: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      aspect: 0.48,
      garment: { title: 'שרוואני כחול', category: 'Dress', garment_anatomy: null },
      garmentText: 'שרוואני כחול',
      fabricTileInfo: { enabled: true, tileU: 0.14, tileV: 0.14, applyToSides: true, applyToSleeves: true },
    });
    const { torsoVertCount, sleeveEndVertCount } = tiledBase.userData.armscyeMeta;
    expect(tiledBase.attributes.position.count).toBeGreaterThan(sleeveEndVertCount);

    const tiledMorphed = applyAvatarMorphsToGeometry(
      tiledBase,
      maleField,
      { heavy: 0.6, waist_thick: 0.4, tall: 0.3, shoulders_wide: 0.25 },
      { includeArms: true }
    );
    const bp = tiledBase.attributes.position;
    const mp = tiledMorphed.attributes.position;
    const mn = tiledMorphed.attributes.normal;
    // Map base torso vertex positions -> torso indices to match every Group 2 boundary vertex
    const torsoKeyMap = new Map();
    for (let i = 0; i < torsoVertCount; i++) {
      const k = `${Math.round(bp.getX(i) * 5000)},${Math.round(bp.getY(i) * 5000)},${Math.round(bp.getZ(i) * 5000)}`;
      torsoKeyMap.set(k, i);
    }
    let matchedBoundary = 0;
    let maxGap = 0;
    let minNormalDot = 1;
    for (let k = sleeveEndVertCount; k < bp.count; k++) {
      const key = `${Math.round(bp.getX(k) * 5000)},${Math.round(bp.getY(k) * 5000)},${Math.round(bp.getZ(k) * 5000)}`;
      const ti = torsoKeyMap.get(key);
      if (ti === undefined) continue;
      matchedBoundary++;
      const gap = Math.hypot(
        mp.getX(k) - mp.getX(ti),
        mp.getY(k) - mp.getY(ti),
        mp.getZ(k) - mp.getZ(ti)
      );
      if (gap > maxGap) maxGap = gap;
      const dot =
        mn.getX(k) * mn.getX(ti) +
        mn.getY(k) * mn.getY(ti) +
        mn.getZ(k) * mn.getZ(ti);
      if (dot < minNormalDot) minNormalDot = dot;
    }
    expect(matchedBoundary).toBeGreaterThan(100);
    expect(maxGap).toBeLessThan(0.0005);
    expect(minNormalDot).toBeGreaterThan(0.999);
  });

  test('armscye shoulder blend has zero seam shear and sleeve cuffs track morphed real wrist joints', () => {
    const maleField = loadRealAvatarField('apps/web/public/models/avatar_male_1.glb', true);
    const shInf = { tall: 0.35, heavy: 0.4, shoulders_wide: 0.5, arms_long: 0.3 };

    // 1. Torso and sleeve cap vertices sharing XYZ inside shoulderAcromionRx move identically (0mm shear)
    for (const [x, y, z] of [
      [0.17, 1.42, 0.02],
      [0.19, 1.42, 0.02],
      [0.18, 1.34, 0.02],
      [0.19, 1.30, -0.05],
    ]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([x, y, z, x, y, z]), 3));
      g.userData.armscyeMeta = { torsoVertCount: 1, sleeveEndVertCount: 2, isMale: true, shoulderAcromionRx: 0.214 };
      const m = applyAvatarMorphsToGeometry(g, maleField, shInf, { includeArms: true });
      const p = m.attributes.position;
      const diff = Math.hypot(p.getX(0) - p.getX(1), p.getY(0) - p.getY(1), p.getZ(0) - p.getZ(1));
      expect(diff).toBeLessThan(0.0005);
    }

    // 2. Wrist-anchored sleeve vertex tracks real morphed male wrist within 10mm across tall/shoulders_wide/arms_long
    const baseWrist = [0.430, 1.028, 0.015];
    const wristGeo = new THREE.BufferGeometry();
    wristGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(baseWrist), 3));
    wristGeo.userData.armscyeMeta = { torsoVertCount: 0, sleeveEndVertCount: 1, isMale: true, shoulderAcromionRx: 0.214 };
    const morphedWrist = applyAvatarMorphsToGeometry(
      wristGeo,
      maleField,
      { tall: 0.35, heavy: 0.35, shoulders_wide: 0.25 },
      { includeArms: true }
    );
    const wp = morphedWrist.attributes.position;
    // Real morphed male wrist neck sits at x≈0.465, y≈1.142..1.165, z≈0.022
    expect(wp.getX(0)).toBeGreaterThan(0.455);
    expect(wp.getX(0)).toBeLessThan(0.480);
    expect(wp.getY(0)).toBeGreaterThan(1.130);
    expect(wp.getY(0)).toBeLessThan(1.175);
  });

  test('zero belly, hip, thigh, knee, or calf hem skin poke-through on morphed male and female avatars', () => {
    const maleField = loadRealAvatarField('apps/web/public/models/avatar_male_1.glb', true);
    const femaleField = loadRealAvatarField('apps/web/public/models/avatar_female_1.glb', false);

    const cases = [
      { field: maleField, isMale: true, inf: { tall: 0.35, heavy: 0.35, waist_thick: 0.25, shoulders_wide: 0.25 } },
      { field: maleField, isMale: true, inf: { heavy: 0.7, waist_thick: 0.5, hips_wide: 0.4 } },
      { field: maleField, isMale: true, inf: { heavy: 0.5, hips_narrow: 0.5 } },
      { field: maleField, isMale: true, inf: { legs_short: 0.6 } },
      { field: femaleField, isMale: false, inf: { tall: 0.35, heavy: 0.35, hips_wide: 0.35 } },
    ];

    for (const { field, isMale, inf } of cases) {
      const baseGeo = createRealisticDressGeometry({
        isMale,
        hasSleeves: true,
        sleeveFactor: 1.0,
        aspect: 0.48,
        garment: { title: 'שרוואני כחול', category: 'Dress', garment_anatomy: null },
        garmentText: 'שרוואני כחול',
      });
      const morphed = applyAvatarMorphsToGeometry(baseGeo, field, inf, { includeArms: true });
      const mp = morphed.attributes.position;
      const torsoEnd = baseGeo.userData.armscyeMeta.torsoVertCount;

      let yMinG = Infinity;
      let yMaxG = -Infinity;
      const czRef = isMale ? 0.015 : 0.025;
      // Group morphed torso vertices into 3cm vertical bands for angular clearance check
      const bandMap = new Map();
      for (let i = 0; i < torsoEnd; i++) {
        const vx = mp.getX(i), vy = mp.getY(i), vz = mp.getZ(i);
        if (vy < yMinG) yMinG = vy;
        if (vy > yMaxG) yMaxG = vy;
        const b = Math.round(vy / 0.03);
        let list = bandMap.get(b);
        if (!list) { list = []; bandMap.set(b, list); }
        list.push([vx, vy, vz]);
      }

      let poked = 0;
      for (let k = 0; k < field.torsoIndices.length; k++) {
        const idx = field.torsoIndices[k];
        let sx = field.basePositions[idx * 3];
        let sy = field.basePositions[idx * 3 + 1];
        let sz = field.basePositions[idx * 3 + 2];
        for (const [name, w] of Object.entries(inf)) {
          const arr = field.targets[name];
          if (arr && w) {
            sx += w * arr[idx * 3];
            sy += w * arr[idx * 3 + 1];
            sz += w * arr[idx * 3 + 2];
          }
        }
        if (sy < yMinG + 0.008 || sy > yMaxG - 0.08) continue;

        const b = Math.round(sy / 0.03);
        const candidates = [
          ...(bandMap.get(b) || []),
          ...(bandMap.get(b - 1) || []),
          ...(bandMap.get(b + 1) || []),
        ];
        if (candidates.length < 10) continue;

        const ang = Math.atan2(sx, sz - czRef);
        let bestG = null;
        let bestDa = Infinity;
        for (let c = 0; c < candidates.length; c++) {
          const gp = candidates[c];
          if (Math.abs(gp[1] - sy) > 0.032) continue;
          const ga = Math.atan2(gp[0], gp[2] - czRef);
          let da = Math.abs(ga - ang);
          if (da > Math.PI) da = 2 * Math.PI - da;
          if (da < bestDa) { bestDa = da; bestG = gp; }
        }
        if (bestG) {
          const rSkin = Math.hypot(sx, sz - czRef);
          const rG = Math.hypot(bestG[0], bestG[2] - czRef);
          if (rSkin - rG > 0.002) poked++;
        }
      }
      expect(poked).toBe(0);
    }
  });

  test('all-clothes morph parity: tops, sweatshirts, hoodies, and blazers receive polar skin clearance with zero poke-through on morphed avatars', () => {
    const maleField = loadRealAvatarField('apps/web/public/models/avatar_male_1.glb', true);
    const femaleField = loadRealAvatarField('apps/web/public/models/avatar_female_1.glb', false);

    const topCases = [
      {
        field: maleField,
        isMale: true,
        isOuterwear: true,
        isHooded: false,
        title: 'Zip-Up Track Sweatshirt',
        inf: { tall: 0.35, heavy: 0.55, waist_thick: 0.45, shoulders_wide: 0.30 },
      },
      {
        field: maleField,
        isMale: true,
        isOuterwear: true,
        isHooded: true,
        title: 'Plaid Zip-Up Hoodie',
        inf: { heavy: 0.65, waist_thick: 0.40 },
      },
      {
        field: femaleField,
        isMale: false,
        isOuterwear: true,
        isHooded: false,
        title: 'Zip-Up Track Sweatshirt',
        inf: { tall: 0.25, heavy: 0.45, busty: 0.45, hips_wide: 0.35 },
      },
    ];

    for (const c of topCases) {
      const baseGeo = createRealisticTopGeometry({
        isMale: c.isMale,
        isOuterwear: c.isOuterwear,
        hasSleeves: true,
        sleeveFactor: 1.0,
        isHooded: c.isHooded,
        hoodMode: 'off',
        garment: { title: c.title, category: 'Outerwear' },
        garmentText: c.title,
      });
      const morphed = applyAvatarMorphsToGeometry(baseGeo, c.field, c.inf, { includeArms: true });
      const mp = morphed.attributes.position;
      const torsoEnd = baseGeo.userData.armscyeMeta.torsoVertCount;

      let yMinG = Infinity;
      let yMaxG = -Infinity;
      const czRef = c.isMale ? 0.015 : 0.025;
      const bandMap = new Map();
      for (let i = 0; i < torsoEnd; i++) {
        const vx = mp.getX(i), vy = mp.getY(i), vz = mp.getZ(i);
        if (vy < yMinG) yMinG = vy;
        if (vy > yMaxG) yMaxG = vy;
        const b = Math.round(vy / 0.03);
        let list = bandMap.get(b);
        if (!list) { list = []; bandMap.set(b, list); }
        list.push([vx, vy, vz]);
      }

      let poked = 0;
      for (let k = 0; k < c.field.torsoIndices.length; k++) {
        const idx = c.field.torsoIndices[k];
        let sx = c.field.basePositions[idx * 3];
        let sy = c.field.basePositions[idx * 3 + 1];
        let sz = c.field.basePositions[idx * 3 + 2];
        for (const [name, w] of Object.entries(c.inf)) {
          const arr = c.field.targets[name];
          if (arr && w) {
            sx += w * arr[idx * 3];
            sy += w * arr[idx * 3 + 1];
            sz += w * arr[idx * 3 + 2];
          }
        }
        if (sy < yMinG + 0.012 || sy > yMaxG - 0.08) continue;
        const b = Math.round(sy / 0.03);
        const candidates = [
          ...(bandMap.get(b) || []),
          ...(bandMap.get(b - 1) || []),
          ...(bandMap.get(b + 1) || []),
        ];
        if (candidates.length < 10) continue;
        const ang = Math.atan2(sx, sz - czRef);
        let bestG = null;
        let bestDa = Infinity;
        for (let ci = 0; ci < candidates.length; ci++) {
          const gp = candidates[ci];
          if (Math.abs(gp[1] - sy) > 0.032) continue;
          const ga = Math.atan2(gp[0], gp[2] - czRef);
          let da = Math.abs(ga - ang);
          if (da > Math.PI) da = 2 * Math.PI - da;
          if (da < bestDa) { bestDa = da; bestG = gp; }
        }
        if (bestG) {
          const rSkin = Math.hypot(sx, sz - czRef);
          const rG = Math.hypot(bestG[0], bestG[2] - czRef);
          if (rSkin - rG > 0.002) poked++;
        }
      }
      expect(poked).toBe(0);
    }
  });

  test('morphed slim trousers preserve positive clearance over un-shrunk female and male pelvis and leg skin', () => {
    const maleField = loadRealAvatarField('apps/web/public/models/avatar_male_1.glb', true);
    const femaleField = loadRealAvatarField('apps/web/public/models/avatar_female_1.glb', false);

    const cases = [
      { field: femaleField, isMale: false, inf: {} },
      { field: femaleField, isMale: false, inf: { tall: 0.25, heavy: 0.45, hips_wide: 0.40 } },
      { field: maleField, isMale: true, inf: {} },
      { field: maleField, isMale: true, inf: { tall: 0.30, heavy: 0.50, hips_wide: 0.35 } },
    ];

    for (let caseIdx = 0; caseIdx < cases.length; caseIdx++) {
      const c = cases[caseIdx];
      const baseGeo = createRealisticBottomGeometry({
        isMale: c.isMale,
        isSkirt: false,
        isLoose: false,
        garment: { title: 'Slim Chinos', category: 'Bottoms' },
        garmentText: 'Slim Chinos',
      });
      const morphed = applyAvatarMorphsToGeometry(baseGeo, c.field, c.inf, {
        includeArms: false,
        exactLowerBody: true,
      });
      const mesh = new THREE.Mesh(morphed, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mesh);
      const rc = new THREE.Raycaster();
      const yScale = 1 + 0.14 * (c.inf?.tall || 0);
      const yCrotch = (c.isMale ? 0.86 : 0.82) * yScale;
      const saddleX = c.field.saddleHalfWidth || 0.036;

      const mp = morphed.attributes.position;
      const legCenters = new Map();
      for (let i = 0; i < mp.count; i++) {
        const vx = mp.getX(i), vy = mp.getY(i), vz = mp.getZ(i);
        const side = vx >= 0 ? 'R' : 'L';
        const key = `${side}_${Math.round(vy / 0.025)}`;
        let acc = legCenters.get(key);
        if (!acc) { acc = { sx: 0, sz: 0, n: 0 }; legCenters.set(key, acc); }
        acc.sx += vx; acc.sz += vz; acc.n += 1;
      }

      const pokes = [];
      for (const idx of c.field.torsoIndices) {
        let sx = c.field.basePositions[idx * 3];
        let sy = c.field.basePositions[idx * 3 + 1];
        let sz = c.field.basePositions[idx * 3 + 2];
        for (const [name, w] of Object.entries(c.inf)) {
          const arr = c.field.targets[name];
          if (arr && w) {
            sx += w * arr[idx * 3];
            sy += w * arr[idx * 3 + 1];
            sz += w * arr[idx * 3 + 2];
          }
        }
        if (sy < box.min.y + 0.02 || sy > box.max.y - 0.015) continue;
        if (sy > 0.70 * yScale && Math.abs(sx) > 0.28) continue;

        const isLegZone = sy < yCrotch;
        if (isLegZone && Math.abs(sx) < saddleX) continue;
        const side = sx >= 0 ? 'R' : 'L';
        const band = Math.round(sy / 0.025);
        const legAcc = isLegZone ? legCenters.get(`${side}_${band}`) : null;
        const cx = isLegZone && legAcc ? legAcc.sx / legAcc.n : (isLegZone ? (sx >= 0 ? 0.095 : -0.095) : 0);
        const cz = isLegZone && legAcc ? legAcc.sz / legAcc.n : 0.02;
        const dx = sx - cx;
        const dz = sz - cz;
        const aR = Math.hypot(dx, dz);
        if (aR < 0.015) continue;
        rc.set(new THREE.Vector3(cx, sy, cz), new THREE.Vector3(dx / aR, 0, dz / aR));
        const hits = rc.intersectObject(mesh, false);
        if (hits.length === 0) continue;
        const gR = hits[hits.length - 1].distance;
        if (aR - gR > 0.002) {
          pokes.push({ sy: +sy.toFixed(3), sx: +sx.toFixed(3), sz: +sz.toFixed(3), pokeMm: +((aR - gR) * 1000).toFixed(1) });
        }
      }
      expect(pokes).toEqual([]);
    }
  });

  test('normalized male avatar preserves natural S-curve across rest and morphed builds with zero garment back clipping', () => {
    const maleField = loadRealAvatarField('apps/web/public/models/avatar_male_1.glb', true);

    const minBackZForState = (inf, yLo, yHi) => {
      let minZ = Infinity;
      for (const idx of maleField.torsoIndices) {
        let sx = maleField.basePositions[idx * 3];
        let sy = maleField.basePositions[idx * 3 + 1];
        let sz = maleField.basePositions[idx * 3 + 2];
        for (const [name, w] of Object.entries(inf)) {
          const arr = maleField.targets[name];
          if (arr && w) {
            sx += w * arr[idx * 3];
            sy += w * arr[idx * 3 + 1];
            sz += w * arr[idx * 3 + 2];
          }
        }
        if (Math.abs(sx) <= 0.12 && sy >= yLo && sy <= yHi) {
          minZ = Math.min(minZ, sz);
        }
      }
      return minZ;
    };

    for (const inf of [{}, { heavy: 0.4, waist_thick: 0.5, hips_narrow: 0.3 }]) {
      const thoracicZ = minBackZForState(inf, 1.30, 1.38);
      const lumbarZ = minBackZForState(inf, 1.08, 1.16);
      const gluteZ = minBackZForState(inf, 0.91, 0.99);
      expect(thoracicZ).toBeLessThan(lumbarZ - 0.030);
      expect(gluteZ).toBeLessThan(lumbarZ - 0.040);
    }

    // Rest-pose male tee, tailored blazer, and slim chinos clear the curved male back & glutes cleanly
    const tee = createRealisticTopGeometry({ isMale: true, layerOffset: 0.008, sleeveFactor: 0.28, garmentText: 'White Cotton T-Shirt' });
    const blazer = createRealisticTopGeometry({ isMale: true, layerOffset: 0.022, isOuterwear: true, isOpenFront: true, sleeveFactor: 0.90, garmentText: 'Charcoal Wool Suit Blazer' });
    const chinos = createRealisticBottomGeometry({ isMale: true, isSkirt: false, isLoose: false, garment: { title: 'Slim Chinos', category: 'Bottoms' }, garmentText: 'Slim Chinos' });

    const checkRestClearance = (geo, yMinCheck, yMaxCheck) => {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mesh);
      const rc = new THREE.Raycaster();
      const cz = 0.025;
      const pokes = [];
      for (const idx of maleField.torsoIndices) {
        const sx = maleField.basePositions[idx * 3];
        const sy = maleField.basePositions[idx * 3 + 1];
        const sz = maleField.basePositions[idx * 3 + 2];
        if (sz > -0.02 || Math.abs(sx) > 0.16) continue;
        if (sy < Math.max(yMinCheck, box.min.y + 0.02) || sy > Math.min(yMaxCheck, box.max.y - 0.02)) continue;
        const aR = Math.hypot(sx, sz - cz);
        rc.set(new THREE.Vector3(0, sy, cz), new THREE.Vector3(sx / aR, 0, (sz - cz) / aR));
        const hits = rc.intersectObject(mesh, false);
        if (hits.length === 0) continue;
        const gR = hits[hits.length - 1].distance;
        if (aR - gR > 0.002) {
          pokes.push({ sy: +sy.toFixed(3), sx: +sx.toFixed(3), sz: +sz.toFixed(3), pokeMm: +((aR - gR) * 1000).toFixed(1) });
        }
      }
      return pokes;
    };

    expect(checkRestClearance(tee, 1.00, 1.46)).toEqual([]);
    expect(checkRestClearance(blazer, 0.96, 1.46)).toEqual([]);
    expect(checkRestClearance(chinos, 0.86, 1.02)).toEqual([]);
  });
});
