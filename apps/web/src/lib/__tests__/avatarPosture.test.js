import * as THREE from 'three';
import {
  MALE_HEAD_POSTURE_SHIFT_Z,
  normalizeMalePostureDeltaZ,
  normalizeMaleAvatarGeometry,
  normalizeMaleAvatarScene,
} from '@/lib/avatarPosture';
import {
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
});
