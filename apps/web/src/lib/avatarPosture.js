/**
 * Male Avatar Posture Normalization
 *
 * The raw MB-Lab `avatar_male_1.glb` rest mesh exhibits an exaggerated sagittal
 * S-curve: an upper-thoracic posterior hump (y ≈ 1.24..1.46, zBack ≈ -0.118 m),
 * an overly concave lumbar hollow (y ≈ 1.05..1.18, zBack ≈ -0.059 m), and a
 * forward-craned cervical spine / head (y >= 1.50, midZ ≈ +0.062 m).
 *
 * This module applies a C1-smooth, idempotent Z-axis posture alignment to all
 * male avatar geometries (base body, hair, eyes, teeth, underwear) so the
 * spine sits naturally upright while keeping limbs (|x| > 0.23 m) and rigid
 * craniofacial proportions (y >= 1.57 m) undistorted.
 */

export const MALE_HEAD_POSTURE_SHIFT_Z = -0.029;

function smoothstep(edge0, edge1, x) {
  if (x <= edge0) return 0;
  if (x >= edge1) return 1;
  const t = (x - edge0) / (edge1 - edge0);
  return t * t * (3 - 2 * t);
}

/**
 * Computes the Z-axis posture correction (metres) for a male rest-pose vertex.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {number} deltaZ
 */
export function normalizeMalePostureDeltaZ(x, y, z) {
  const ax = Math.abs(x);
  const xCore = 1 - smoothstep(0.14, 0.23, ax);
  const xBack = 1 - smoothstep(0.08, 0.20, ax);

  // 1. Cervical & head upright alignment (rigid translation for y >= 1.57)
  const dzHead = MALE_HEAD_POSTURE_SHIFT_Z * smoothstep(1.43, 1.57, y);

  // 2. Upper-thoracic dorsal hump reduction across scapula / posterior ribs
  const humpBand = smoothstep(1.20, 1.33, y) * (1 - smoothstep(1.38, 1.49, y));
  const postMask = 1 - smoothstep(-0.088, -0.020, z);
  const dzHump = 0.030 * humpBand * xBack * postMask;

  // 3. Lumbar swayback moderation: settle hyper-lordotic waist curve smoothly
  const lumbarBand = smoothstep(0.96, 1.08, y) * (1 - smoothstep(1.13, 1.24, y));
  const lumbarPostMask = 1 - smoothstep(-0.06, 0.01, z);
  const dzLumbar = (-0.010 - 0.012 * lumbarPostMask) * lumbarBand * xCore;

  return dzHead + dzHump + dzLumbar;
}

/**
 * Idempotently normalizes a single THREE.BufferGeometry from the male GLB.
 */
export function normalizeMaleAvatarGeometry(geometry) {
  const pos = geometry?.attributes?.position;
  if (!pos || geometry.userData?.__malePostureNormalized) {
    return geometry;
  }

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const dz = normalizeMalePostureDeltaZ(x, y, z);
    if (dz !== 0) {
      pos.setZ(i, z + dz);
    }
  }
  pos.needsUpdate = true;
  if (typeof geometry.computeBoundingBox === 'function') geometry.computeBoundingBox();
  if (typeof geometry.computeBoundingSphere === 'function') geometry.computeBoundingSphere();
  geometry.userData = {
    ...(geometry.userData || {}),
    __malePostureNormalized: true,
  };
  return geometry;
}

/**
 * Idempotently normalizes all mesh geometries in a loaded male GLB scene.
 */
export function normalizeMaleAvatarScene(scene, isMale = true) {
  if (!isMale || !scene || typeof scene.traverse !== 'function') return scene;
  if (scene.userData?.__malePostureNormalized) return scene;

  scene.traverse((node) => {
    if (node.isMesh && node.geometry) {
      normalizeMaleAvatarGeometry(node.geometry);
    }
  });
  scene.userData = {
    ...(scene.userData || {}),
    __malePostureNormalized: true,
  };
  return scene;
}
