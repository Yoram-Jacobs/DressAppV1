/**
 * Male Avatar Posture & Pelvis-Waist Morph Normalization
 *
 * The raw MB-Lab `avatar_male_1.glb` rest mesh exhibits an exaggerated upper-thoracic
 * dorsal hump (y ≈ 1.24..1.46, zBack ≈ -0.118 m) and a forward-craned cervical spine
 * / head (y >= 1.50, midZ ≈ +0.062 m), while `hips_narrow` and `waist_thick` morph
 * targets create a sharp 100° posterior step/overhang across the pelvis-to-lumbar
 * border (y ≈ 1.00..1.04 m).
 *
 * This module applies a C1-smooth, idempotent Z-axis posture alignment and
 * pelvis-to-lumbar morph transition smoothing across all male avatar geometries so
 * the head sits upright while preserving a natural anatomical S-curve (gentle
 * rounded thoracic upper back, inward lumbar lordosis, and full gluteal contour)
 * across every body shape morph.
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
 * Begins lumbar adjustment strictly above the pelvis rim (y > 1.02 m) so the
 * glute-to-waistband contour never creates a backward step.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {number} deltaZ
 */
export function normalizeMalePostureDeltaZ(x, y, z) {
  const ax = Math.abs(x);
  const xBack = 1 - smoothstep(0.08, 0.20, ax);

  // 1. Cervical & head upright alignment (rigid translation for y >= 1.57)
  const dzHead = MALE_HEAD_POSTURE_SHIFT_Z * smoothstep(1.43, 1.57, y);

  // 2. Mild upper-thoracic dorsal hump easing (retains a natural rounded upper-back arch)
  const humpBand = smoothstep(1.22, 1.34, y) * (1 - smoothstep(1.39, 1.50, y));
  const postMask = 1 - smoothstep(-0.090, -0.020, z);
  const dzHump = 0.014 * humpBand * xBack * postMask;

  // 3. Natural lumbar lordosis preservation strictly above pelvis rim (y = 1.03..1.25)
  const lumbarBand = smoothstep(1.03, 1.13, y) * (1 - smoothstep(1.16, 1.25, y));
  const lumbarPostMask = 1 - smoothstep(-0.075, -0.015, z);
  const dzLumbar = 0.004 * lumbarBand * xBack * lumbarPostMask;

  return dzHead + dzHump + dzLumbar;
}

/**
 * Normalizes a posterior pelvis/lumbar morph delta so `hips_narrow` and
 * `waist_thick` blend smoothly across the pelvis-to-lumbar border without
 * caving glutes forward, creating a 100° step overhang, or flattening
 * the natural lumbar lordosis curve into a ruler-straight back.
 */
export function normalizeMaleMorphDeltaZ(targetName, x0, y0, z0, dz) {
  if (z0 >= -0.015 || Math.abs(x0) > 0.24 || y0 < 0.84 || y0 > 1.24) {
    return dz;
  }
  const postW = 1 - smoothstep(-0.065, -0.015, z0);
  if (targetName === 'hips_narrow' && dz > 0) {
    const gluteW = smoothstep(0.85, 0.91, y0) * (1 - smoothstep(1.01, 1.07, y0));
    return dz * (1 - 0.90 * gluteW * postW);
  }
  if (targetName === 'waist_thick' && dz < 0) {
    const rimZone = (1 - smoothstep(1.10, 1.16, y0)) * (1 - smoothstep(0.99, 1.11, y0));
    const lumbarZone = smoothstep(1.00, 1.08, y0) * (1 - smoothstep(1.18, 1.24, y0));
    const atten = Math.max(rimZone, 0.55 * lumbarZone);
    return dz * (1 - atten * postW);
  }
  return dz;
}

/**
 * Idempotently normalizes a single THREE.BufferGeometry (and its pelvis/waist
 * morph target deltas when `morphTargetDictionary` is provided) from male GLB.
 */
export function normalizeMaleAvatarGeometry(geometry, morphTargetDictionary = null) {
  const pos = geometry?.attributes?.position;
  if (!pos || geometry.userData?.__malePostureNormalized) {
    return geometry;
  }

  // Snapshot original base coordinates before shifting if morph targets need smoothing
  const dict = morphTargetDictionary || geometry.userData?.morphTargetDictionary || null;
  const morphPos = geometry.morphAttributes?.position;
  const hasRelevantMorphs =
    dict &&
    Array.isArray(morphPos) &&
    geometry.morphTargetsRelative !== false &&
    (['hips_narrow', 'waist_thick'].some((k) => {
      const idx = dict[k] ?? dict[`${k} `];
      return idx !== undefined && morphPos[idx];
    }));

  const origCoords = hasRelevantMorphs ? new Float32Array(pos.count * 3) : null;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (origCoords) {
      origCoords[i * 3] = x;
      origCoords[i * 3 + 1] = y;
      origCoords[i * 3 + 2] = z;
    }
    const dz = normalizeMalePostureDeltaZ(x, y, z);
    if (dz !== 0) {
      pos.setZ(i, z + dz);
    }
  }
  pos.needsUpdate = true;

  if (origCoords) {
    for (const targetName of ['hips_narrow', 'waist_thick']) {
      const idx = dict[targetName] ?? dict[`${targetName} `];
      const attr = idx !== undefined ? morphPos[idx] : null;
      if (!attr || attr.count !== pos.count) continue;
      for (let i = 0; i < pos.count; i++) {
        const dz = attr.getZ(i);
        const nextDz = normalizeMaleMorphDeltaZ(
          targetName,
          origCoords[i * 3],
          origCoords[i * 3 + 1],
          origCoords[i * 3 + 2],
          dz
        );
        if (nextDz !== dz) {
          attr.setZ(i, nextDz);
        }
      }
      attr.needsUpdate = true;
    }
  }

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
      normalizeMaleAvatarGeometry(node.geometry, node.morphTargetDictionary);
    }
  });
  scene.userData = {
    ...(scene.userData || {}),
    __malePostureNormalized: true,
  };
  return scene;
}
