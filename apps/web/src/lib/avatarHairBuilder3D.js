import * as THREE from 'three';

/**
 * Procedural 3D hairstyle attachments for DressApp avatars.
 *
 * The bundled MBLab GLB hair meshes (`avatar_female_1.glb`, `avatar_male_1.glb`)
 * only deform the bob/short base scalp mesh: `hair_updo` pulls hair tightly up into
 * a short skullcap without any ponytail, bun, or braid geometry, and male `hair_long`
 * only extends ~3.6 cm downward. This builder attaches lightweight, anatomically
 * anchored, shaded 3D hair geometry (ponytail, bun, braid, and male long drape)
 * so Hair & Grooming selections visibly update the avatar from all 360° angles.
 */

const HAIR_ADDON_SEGMENTS = {
  ponytailU: 16,
  ponytailV: 8,
  strandU: 12,
  strandV: 5,
};

function createHairMaterial({ color, roughness, metalness }) {
  const safeColor = color || '#3B2316';
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(safeColor),
    roughness: Number.isFinite(roughness) ? roughness : 0.38,
    metalness: Number.isFinite(metalness) ? metalness : 0.04,
    side: THREE.DoubleSide,
  });
}

function createHairTieMaterial(color) {
  const base = new THREE.Color(color || '#2A221D');
  const tieColor = base.clone().multiplyScalar(0.32);
  // Ensure blonde/white hair still has a subtle dark visible band
  if (tieColor.r + tieColor.g + tieColor.b > 0.75) {
    tieColor.set('#3A2F2A');
  }
  return new THREE.MeshStandardMaterial({
    color: tieColor,
    roughness: 0.72,
    metalness: 0.02,
  });
}

/**
 * Lofts an elliptical tapered strand along a spine curve function `sample(t)`.
 * Returns a watertight BufferGeometry with outward vertex normals.
 */
function buildTaperedLoftGeometry(sampleFn, uSteps, vSteps, radiusFn, tipCap = true) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const upVec = new THREE.Vector3();
  const sideVec = new THREE.Vector3(1, 0, 0);
  const orthoVec = new THREE.Vector3();
  const p = new THREE.Vector3();
  const pNext = new THREE.Vector3();
  const tangent = new THREE.Vector3();

  for (let i = 0; i <= uSteps; i += 1) {
    const t = i / uSteps;
    sampleFn(t, p);
    const tAhead = Math.min(1, t + 0.02);
    const tBehind = Math.max(0, t - 0.02);
    sampleFn(tAhead, pNext);
    sampleFn(tBehind, upVec);
    tangent.subVectors(pNext, upVec);
    if (tangent.lengthSq() < 1e-10) tangent.set(0, -1, 0);
    tangent.normalize();

    // Keep side axis aligned to avatar X so the tail fans naturally across the back
    sideVec.set(1, 0, 0);
    if (Math.abs(tangent.dot(sideVec)) > 0.92) {
      sideVec.set(0, 0, 1);
    }
    orthoVec.crossVectors(tangent, sideVec).normalize();
    sideVec.crossVectors(orthoVec, tangent).normalize();

    const { rx, rz } = radiusFn(t);

    for (let j = 0; j <= vSteps; j += 1) {
      const theta = (j / vSteps) * Math.PI * 2;
      const cx = Math.cos(theta) * rx;
      const cz = Math.sin(theta) * rz;
      const vx = p.x + sideVec.x * cx + orthoVec.x * cz;
      const vy = p.y + sideVec.y * cx + orthoVec.y * cz;
      const vz = p.z + sideVec.z * cx + orthoVec.z * cz;
      positions.push(vx, vy, vz);
      uvs.push(j / vSteps, t);
    }
  }

  const rowStride = vSteps + 1;
  for (let i = 0; i < uSteps; i += 1) {
    for (let j = 0; j < vSteps; j += 1) {
      const a = i * rowStride + j;
      const b = a + rowStride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, d, b);
      indices.push(d, c, b);
    }
  }

  if (tipCap) {
    const startIdx = positions.length / 3;
    const pStart = new THREE.Vector3();
    sampleFn(0, pStart);
    positions.push(pStart.x, pStart.y, pStart.z);
    uvs.push(0.5, 0);
    for (let j = 0; j < vSteps; j += 1) {
      indices.push(startIdx, j + 1, j);
    }

    const endIdx = positions.length / 3;
    const pEnd = new THREE.Vector3();
    sampleFn(1, pEnd);
    positions.push(pEnd.x, pEnd.y, pEnd.z);
    uvs.push(0.5, 1);
    const lastRow = uSteps * rowStride;
    for (let j = 0; j < vSteps; j += 1) {
      indices.push(endIdx, lastRow + j, lastRow + j + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function getPonytailLength(lengthBucket, isMale) {
  if (lengthBucket === 'short') return isMale ? 0.12 : 0.14;
  if (lengthBucket === 'medium') return isMale ? 0.21 : 0.23;
  return isMale ? 0.34 : 0.36;
}

function getTextureWaveParams(textureType) {
  if (textureType === 'wavy') {
    return { ampX: 0.006, ampZ: 0.011, freq: 2.2, volumeMult: 1.15 };
  }
  if (textureType === 'curly') {
    return { ampX: 0.011, ampZ: 0.016, freq: 3.8, volumeMult: 1.38 };
  }
  if (textureType === 'coily') {
    return { ampX: 0.014, ampZ: 0.019, freq: 5.0, volumeMult: 1.62 };
  }
  return { ampX: 0.0, ampZ: 0.003, freq: 1.0, volumeMult: 1.0 };
}

function addHairTie(group, material, y, z, scale, radius = 0.019, tube = 0.0065, rotX = Math.PI * 0.44) {
  const geo = new THREE.TorusGeometry(radius * scale, tube * scale, 10, 20);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(0, y, z);
  mesh.rotation.x = rotX;
  mesh.name = 'avatar_hair_tie';
  group.add(mesh);
}

/**
 * Adds a smooth tapered gathered hair root bridging from inside the rear hair skullcap
 * (`z = +0.018 * scale`) directly through the hair tie (`z = -0.012 * scale`) so ponytails
 * and braids emerge seamlessly from the back of the head with zero air gap from any angle.
 */
function addGatheredRootTuft(group, hairMat, scale, tieZ = -0.012, tieRadius = 0.017) {
  const rootGeo = buildTaperedLoftGeometry(
    (t, out) => {
      const y = (0.010 * (1 - t)) * scale;
      const z = (0.018 * (1 - t) + (tieZ - 0.004) * t) * scale;
      out.set(0, y, z);
    },
    8,
    10,
    (t) => {
      const rx = (0.032 * (1 - t) + tieRadius * t) * scale;
      const rz = (0.024 * (1 - t) + tieRadius * 0.92 * t) * scale;
      return { rx, rz };
    }
  );
  const rootMesh = new THREE.Mesh(rootGeo, hairMat);
  rootMesh.name = 'avatar_hair_root_tuft';
  group.add(rootMesh);
}

// Measured rear surface profiles `[dropBelowOcciputM, zRelativeToAnchorM]` calibrated
// directly against `avatar_female_1.glb`, `avatar_male_1.glb`, and 3D folded hoodie/jacket meshes.
const REAR_CONTOUR_PROFILES = {
  female: {
    none: [
      [0.00, -0.014], [0.06, -0.004], [0.11, 0.032], [0.15, 0.014],
      [0.21, -0.008], [0.27, -0.018], [0.35, -0.002], [0.45, 0.018],
    ],
    outerwear: [
      [0.00, -0.014], [0.09, 0.012], [0.14, -0.022], [0.20, -0.044],
      [0.27, -0.050], [0.36, -0.042], [0.46, -0.030],
    ],
    hood_off: [
      [0.00, -0.014], [0.09, 0.012], [0.135, -0.032], [0.16, -0.042], [0.19, -0.063],
      [0.23, -0.081], [0.27, -0.085], [0.31, -0.072], [0.35, -0.053], [0.43, -0.034],
    ],
    hood_over_outer: [
      [0.00, -0.014], [0.08, -0.002], [0.12, -0.064], [0.16, -0.076], [0.20, -0.098],
      [0.25, -0.109], [0.31, -0.087], [0.35, -0.075], [0.43, -0.055],
    ],
  },
  male: {
    none: [
      [0.00, -0.014], [0.10, 0.015], [0.18, -0.015], [0.26, -0.038],
      [0.34, -0.064], [0.44, -0.048],
    ],
    outerwear: [
      [0.00, -0.014], [0.10, 0.010], [0.18, -0.048], [0.26, -0.072],
      [0.34, -0.090], [0.44, -0.076],
    ],
    hood_off: [
      [0.00, -0.014], [0.10, 0.006], [0.16, -0.086], [0.19, -0.096], [0.24, -0.114],
      [0.32, -0.129], [0.38, -0.106], [0.44, -0.086],
    ],
    hood_over_outer: [
      [0.00, -0.014], [0.10, 0.002], [0.155, -0.111], [0.19, -0.122], [0.24, -0.140],
      [0.30, -0.151], [0.36, -0.131], [0.44, -0.106],
    ],
  },
};

function sampleRearContourRelZ(dropDistM, isMale, backLayerMode) {
  const genderSet = isMale ? REAR_CONTOUR_PROFILES.male : REAR_CONTOUR_PROFILES.female;
  const key = String(backLayerMode || 'none').toLowerCase();
  const pts = genderSet[key] || genderSet.none;
  if (dropDistM <= pts[0][0]) return pts[0][1];
  const last = pts[pts.length - 1];
  if (dropDistM >= last[0]) return last[1];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [d0, z0] = pts[i];
    const [d1, z1] = pts[i + 1];
    if (dropDistM >= d0 && dropDistM <= d1) {
      const f = (dropDistM - d0) / Math.max(1e-5, d1 - d0);
      return z0 + (z1 - z0) * f;
    }
  }
  return last[1];
}

/**
 * Solves a realistic gravity-draped spine `z(t)` (in addon local space) that hangs vertically
 * from the skullcap hair tie under gravity, rests directly against the body/clothing/hood
 * contour with minimal contact clearance (zero floating in midair, zero clipping), and curves
 * smoothly inward below any upper-back or hood crest.
 */
function buildGravityDrapeSpineSampler({
  lengthM,
  isMale,
  backLayerMode = 'none',
  scale = 1,
  tieZ = -0.012,
  contactOffsetFn = () => 0.016,
  gravityPull = 0.24,
  steps = 40,
}) {
  const invScale = 1 / Math.max(0.4, scale);
  const zArr = new Float32Array(steps + 1);
  const zLimit = new Float32Array(steps + 1);

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const dropRest = (t * lengthM) * invScale;
    const surfRelZ = sampleRearContourRelZ(dropRest, isMale, backLayerMode);
    const offset = contactOffsetFn(t);
    zLimit[i] = (surfRelZ - offset) * scale;
  }

  // Pass 1: Top-down gravity integration — falls straight downward from hair tie, deflecting
  // smoothly outward ONLY where it contacts the nape/hood/upper-back surface, and relaxing
  // gently back toward the body under gravity once past the crest.
  zArr[0] = tieZ * scale;
  for (let i = 1; i <= steps; i += 1) {
    const target = zLimit[i];
    if (target < zArr[i - 1]) {
      // Surface slopes further backward (e.g. upper hood slope): follow surface flush!
      zArr[i] = target;
    } else {
      // Open air behind neck or below hood peak: hang straight down with gentle gravity drape
      // inward toward the body/lower hood tip (never floating horizontally away from body).
      const stepPull = gravityPull * (40 / steps);
      zArr[i] = zArr[i - 1] + (target - zArr[i - 1]) * Math.min(0.55, stepPull);
    }
    if (zArr[i] > target) zArr[i] = target;
  }

  // Pass 2: Smooth C1 curvature (removes sharp bend at collar contact) while strictly enforcing
  // non-penetration (`zArr[i] <= zLimit[i]`) at every single sample!
  const tmp = new Float32Array(steps + 1);
  for (let pass = 0; pass < 3; pass += 1) {
    tmp[0] = zArr[0];
    tmp[steps] = zArr[steps];
    for (let i = 1; i < steps; i += 1) {
      const sm = 0.25 * zArr[i - 1] + 0.50 * zArr[i] + 0.25 * zArr[i + 1];
      tmp[i] = Math.min(sm, zLimit[i]);
    }
    zArr.set(tmp);
  }

  return (t) => {
    const f = Math.max(0, Math.min(1, t)) * steps;
    const i0 = Math.floor(f);
    const i1 = Math.min(steps, i0 + 1);
    const frac = f - i0;
    return zArr[i0] * (1 - frac) + zArr[i1] * frac;
  };
}

function buildPonytailIntoGroup(group, { hairMat, tieMat, lengthBucket, textureType, isMale, scale, backLayerMode = 'none' }) {
  const tailLen = getPonytailLength(lengthBucket, isMale) * scale;
  const wave = getTextureWaveParams(textureType);
  const tieZ = -0.012;

  addGatheredRootTuft(group, hairMat, scale, tieZ, 0.018);
  addHairTie(group, tieMat, 0.001 * scale, tieZ * scale, scale, 0.020, 0.0068, Math.PI * 0.44);

  const sampleSpineZ = buildGravityDrapeSpineSampler({
    lengthM: tailLen,
    isMale,
    backLayerMode,
    scale,
    tieZ,
    // Ponytail has natural initial lift out of the hair tie + fullness resting against back/hood
    contactOffsetFn: (t) => {
      const swell = Math.sin(Math.pow(t, 0.6) * Math.PI);
      const rCore = (0.016 + 0.015 * swell) * (textureType === 'coily' ? 1.35 : wave.volumeMult * 0.92);
      const liftOut = Math.sin(Math.min(1, t * 2.4) * Math.PI) * 0.016;
      return rCore + liftOut + 0.004;
    },
    gravityPull: 0.16,
  });

  const sampleCore = (t, out, opts = {}) => {
    const xOffset = opts.xOffset || 0;
    const zOffset = opts.zOffset || 0;
    const phase = opts.phase || 0;
    const lenScale = opts.lenScale || 1;
    const L = tailLen * lenScale;
    const liftY = Math.sin(Math.min(1, t * 2.8) * Math.PI * 0.5) * 0.008 * scale * (1 - t);
    const dropY = -Math.pow(t, 1.08) * L;
    const backSweep = sampleSpineZ(Math.min(1, t * lenScale));
    const waveEnv = Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.85);
    const wX = Math.sin(t * Math.PI * 2 * wave.freq + phase) * wave.ampX * scale * waveEnv;
    const wZ = Math.cos(t * Math.PI * 2 * wave.freq + phase) * wave.ampZ * scale * waveEnv;
    // Fan side strands gracefully outward near upper/mid tail, then converge at tip
    const fanX = xOffset * scale * (0.45 + 0.9 * Math.sin(t * Math.PI * 0.85));
    out.set(fanX + wX, liftY + dropY, backSweep + zOffset * scale + wZ);
  };

  // Core sculpted volumetric ponytail
  const coreGeo = buildTaperedLoftGeometry(
    (t, out) => sampleCore(t, out),
    HAIR_ADDON_SEGMENTS.ponytailU,
    HAIR_ADDON_SEGMENTS.ponytailV,
    (t) => {
      const swell = Math.sin(Math.pow(t, 0.6) * Math.PI);
      const baseRx = (0.017 + 0.022 * swell) * wave.volumeMult;
      const baseRz = (0.015 + 0.015 * swell) * (textureType === 'coily' ? 1.45 : wave.volumeMult * 0.92);
      const tipTaper = 1 - Math.pow(t, 2.2) * 0.88;
      return {
        rx: Math.max(0.0025, baseRx * tipTaper * scale),
        rz: Math.max(0.0025, baseRz * tipTaper * scale),
      };
    }
  );
  const coreMesh = new THREE.Mesh(coreGeo, hairMat);
  coreMesh.name = 'avatar_hair_ponytail_core';
  group.add(coreMesh);

  // Flanking layered locks for silky multi-strand silhouette from side & back angles
  const strands = [
    { xOffset: -0.016, zOffset: -0.006, lenScale: 0.90, phase: 0.4, width: 0.68 },
    { xOffset: 0.016, zOffset: -0.006, lenScale: 0.92, phase: 1.9, width: 0.68 },
    { xOffset: -0.009, zOffset: -0.018, lenScale: 0.82, phase: 3.1, width: 0.56 },
    { xOffset: 0.009, zOffset: -0.018, lenScale: 0.85, phase: 4.4, width: 0.56 },
  ];
  strands.forEach((s, idx) => {
    const sGeo = buildTaperedLoftGeometry(
      (t, out) => sampleCore(t, out, s),
      HAIR_ADDON_SEGMENTS.strandU,
      HAIR_ADDON_SEGMENTS.strandV,
      (t) => {
        const swell = Math.sin(Math.pow(t, 0.65) * Math.PI);
        const r = (0.009 + 0.010 * swell) * s.width * wave.volumeMult;
        const tipTaper = 1 - Math.pow(t, 2.0) * 0.92;
        return {
          rx: Math.max(0.0018, r * tipTaper * scale),
          rz: Math.max(0.0018, r * 0.82 * tipTaper * scale),
        };
      }
    );
    const sMesh = new THREE.Mesh(sGeo, hairMat);
    sMesh.name = `avatar_hair_ponytail_strand_${idx}`;
    group.add(sMesh);
  });
}

function buildBunIntoGroup(group, { hairMat, tieMat, lengthBucket, textureType, scale }) {
  const sizeMult =
    lengthBucket === 'short' ? 0.78 : lengthBucket === 'long' ? 1.24 : 1.0;
  const volMult =
    textureType === 'coily' ? 1.32 : textureType === 'curly' ? 1.18 : 1.0;
  const s = scale * sizeMult * volMult;

  addGatheredRootTuft(group, hairMat, scale * Math.min(1.1, sizeMult), -0.010, 0.024);
  addHairTie(group, tieMat, 0.006 * scale, -0.010 * scale, scale * sizeMult, 0.026, 0.0065, Math.PI * 0.48);

  // Inner sculpted bun mass seated tightly against the rear occiput (zero air gap)
  const coreGeo = new THREE.SphereGeometry(0.044 * s, 20, 16);
  coreGeo.scale(1.06, 0.92, 0.84);
  const coreMesh = new THREE.Mesh(coreGeo, hairMat);
  coreMesh.position.set(0, 0.012 * scale, -0.032 * s);
  coreMesh.name = 'avatar_hair_bun_core';
  group.add(coreMesh);

  // Wrapped twisted coil ring around the bun for realistic texture
  const coilGeo = new THREE.TorusGeometry(0.032 * s, 0.016 * s, 12, 24);
  const coilMesh = new THREE.Mesh(coilGeo, hairMat);
  coilMesh.position.set(0, 0.012 * scale, -0.028 * s);
  coilMesh.rotation.y = 0.08;
  coilMesh.rotation.x = 0.25;
  coilMesh.name = 'avatar_hair_bun_coil';
  group.add(coilMesh);
}

function buildBraidIntoGroup(group, { hairMat, tieMat, lengthBucket, isMale, scale, backLayerMode = 'none' }) {
  const braidLen = getPonytailLength(lengthBucket, isMale) * 1.02 * scale;
  const tieZ = -0.012;

  addGatheredRootTuft(group, hairMat, scale, tieZ, 0.016);
  addHairTie(group, tieMat, 0.001 * scale, tieZ * scale, scale, 0.0185, 0.006, Math.PI * 0.46);

  // Gravity-draped spine that hangs naturally down the nape and rests directly against the
  // body, folded hood, or outerwear contour with ~3 mm surface contact (zero floating!).
  const evalBraidSpineZ = buildGravityDrapeSpineSampler({
    lengthM: braidLen,
    isMale,
    backLayerMode,
    scale,
    tieZ,
    contactOffsetFn: (t) => {
      const r = 0.0128 * (1 - t * 0.54) * 0.88;
      const weaveZ = 0.0065 * Math.min(1, t / 0.07) * (1 - t * 0.46);
      return r + weaveZ + 0.0055;
    },
    gravityPull: 0.45,
  });

  // True 3-strand interlocking plait with Nyquist-safe longitudinal resolution (smooth woven look)
  const plaitFreq = Math.max(5, Math.round(braidLen / (0.044 * scale)));
  const braidUSteps = Math.max(36, plaitFreq * 6);
  [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3].forEach((phaseOff, idx) => {
    const strandGeo = buildTaperedLoftGeometry(
      (t, out) => {
        const dropY = -t * braidLen;
        const spineZ = evalBraidSpineZ(t);
        const taper = 1 - t * 0.46;
        // Fade plait wave cleanly to 0 right inside the top hair tie (`t = 0`)
        const weaveEnv = Math.min(1, t / 0.07) * taper;
        const sx = Math.sin(t * Math.PI * 2 * plaitFreq + phaseOff) * 0.0105 * weaveEnv * scale;
        const sz = Math.cos(t * Math.PI * 2 * plaitFreq + phaseOff) * 0.0065 * weaveEnv * scale;
        out.set(sx, dropY, spineZ + sz);
      },
      braidUSteps,
      6,
      (t) => {
        const r = (0.0128 * (1 - t * 0.54)) * scale;
        return { rx: Math.max(0.0028, r), rz: Math.max(0.0026, r * 0.88) };
      }
    );
    const mesh = new THREE.Mesh(strandGeo, hairMat);
    mesh.name = `avatar_hair_braid_strand_${idx}`;
    group.add(mesh);
  });

  // Lower band and short feathered tail tip
  const tipT = 0.90;
  const tipY = -braidLen * tipT;
  const tipZ = evalBraidSpineZ(tipT);
  addHairTie(group, tieMat, tipY, tipZ, scale, 0.011, 0.0045, Math.PI * 0.5);

  const tasselGeo = buildTaperedLoftGeometry(
    (t, out) => {
      out.set(0, tipY - t * 0.055 * scale, tipZ - Math.sin(t * Math.PI) * 0.003 * scale);
    },
    10,
    HAIR_ADDON_SEGMENTS.ponytailV,
    (t) => {
      const r = 0.0125 * (1 - t * 0.82) * scale;
      return { rx: Math.max(0.002, r), rz: Math.max(0.002, r * 0.8) };
    }
  );
  const tasselMesh = new THREE.Mesh(tasselGeo, hairMat);
  tasselMesh.name = 'avatar_hair_braid_tassel';
  group.add(tasselMesh);
}

function buildLongBackDrapeIntoGroup(group, { hairMat, textureType, isMale = true, scale, backLayerMode = 'none' }) {
  const wave = getTextureWaveParams(textureType);
  const drapeLen = 0.21 * scale;
  const strandXs = [-0.068, -0.044, -0.022, 0, 0.022, 0.044, 0.068];
  const sampleCenterZ = buildGravityDrapeSpineSampler({
    lengthM: drapeLen,
    isMale,
    backLayerMode,
    scale,
    tieZ: -0.036,
    contactOffsetFn: (t) => 0.014 * (1 - t * 0.35) + 0.004,
    gravityPull: 0.20,
  });

  strandXs.forEach((xOff, idx) => {
    const absNorm = Math.abs(xOff) / 0.068;
    const localLen = drapeLen * (1 - absNorm * 0.14);
    const sGeo = buildTaperedLoftGeometry(
      (t, out) => {
        const dropY = 0.020 * scale - t * localLen;
        const centerZ = sampleCenterZ(t);
        const sideCurve = (1 - Math.cos(absNorm * 0.92)) * 0.032 * scale;
        const zWrap = Math.min(-0.048 * Math.cos(absNorm * 0.92) * scale - Math.sin(t * Math.PI * 0.65) * 0.016 * scale, centerZ + sideCurve);
        const xSpread = xOff * scale * (1 + t * 0.14);
        const wZ = Math.sin(t * Math.PI * 2 * wave.freq + idx * 0.7) * wave.ampZ * 0.55 * scale * t;
        out.set(xSpread, dropY, zWrap + wZ);
      },
      HAIR_ADDON_SEGMENTS.ponytailU,
      HAIR_ADDON_SEGMENTS.ponytailV,
      (t) => {
        const r = (0.019 + 0.006 * Math.sin(t * Math.PI)) * (1 - Math.pow(t, 2.6) * 0.62) * wave.volumeMult;
        return {
          rx: Math.max(0.004, r * scale),
          rz: Math.max(0.003, r * 0.68 * scale),
        };
      }
    );
    const mesh = new THREE.Mesh(sGeo, hairMat);
    mesh.name = `avatar_hair_long_drape_${idx}`;
    group.add(mesh);
  });
}

/**
 * Builds the Three.js Group for a procedural 3D hair attachment, or returns `null`
 * if no addon is needed (`styleAddon === 'none'` or invalid inputs).
 */
export function buildHairStyleAddonGroup({
  styleAddon = 'none',
  lengthBucket = 'medium',
  textureType = 'straight',
  color = '#3B2316',
  roughness = 0.38,
  metalness = 0.04,
  isMale = false,
  anchor = null,
  scale = 1,
  backLayerMode = 'none',
  castShadow = true,
  receiveShadow = true,
} = {}) {
  const mode = String(styleAddon || 'none').toLowerCase();
  if (!mode || mode === 'none') return null;
  if (!['ponytail', 'bun', 'braid', 'long_back'].includes(mode)) return null;

  const s = Number.isFinite(scale) && scale > 0.4 ? scale : 1;
  const defaultAnchor = isMale
    ? [0, 1.700 * s, -0.056 * s]
    : [0, 1.590 * s, -0.056 * s];
  const pos = Array.isArray(anchor) && anchor.length === 3 ? anchor : defaultAnchor;

  const group = new THREE.Group();
  group.name = `avatar_hair_addon_${mode}`;
  group.position.set(pos[0], pos[1], pos[2]);
  group.userData = {
    hairStyleAddon: mode,
    lengthBucket,
    textureType,
    isMale: Boolean(isMale),
    backLayerMode: String(backLayerMode || 'none'),
  };

  const hairMat = createHairMaterial({ color, roughness, metalness });
  const tieMat = createHairTieMaterial(color);

  if (mode === 'ponytail') {
    buildPonytailIntoGroup(group, { hairMat, tieMat, lengthBucket, textureType, isMale, scale: s, backLayerMode });
  } else if (mode === 'bun') {
    buildBunIntoGroup(group, { hairMat, tieMat, lengthBucket, textureType, scale: s });
  } else if (mode === 'braid') {
    buildBraidIntoGroup(group, { hairMat, tieMat, lengthBucket, isMale, scale: s, backLayerMode });
  } else if (mode === 'long_back') {
    buildLongBackDrapeIntoGroup(group, { hairMat, textureType, isMale, scale: s, backLayerMode });
  }

  group.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = castShadow;
      child.receiveShadow = receiveShadow;
    }
  });

  return group;
}

/**
 * Computes the local-space anchor `[x, y, z]` and uniform morph scale for attaching
 * hair addons directly to the baked hair mesh so tall/short morphs stay locked together.
 */
export function computeHairAddonTransform(bakedHairBox, isMale = false, morphInfluences = {}) {
  const tall = Math.max(0, Number(morphInfluences?.tall) || 0);
  const short = Math.max(0, Number(morphInfluences?.short) || 0);
  const legsLong = Math.max(0, Number(morphInfluences?.legs_long) || 0);
  const legsShort = Math.max(0, Number(morphInfluences?.legs_short) || 0);
  const scale = Math.max(
    0.65,
    1 + tall * (isMale ? 0.334 : 0.247) - short * (isMale ? 0.230 : 0.241)
  );
  if (bakedHairBox && Number.isFinite(bakedHairBox.max?.y) && Number.isFinite(bakedHairBox.min?.z)) {
    const anchorY = bakedHairBox.max.y - (isMale ? 0.095 : 0.102) * scale;
    const anchorZ = bakedHairBox.min.z + 0.014 * scale;
    return { anchor: [0, anchorY, anchorZ], scale };
  }
  // Exact GLB hair-crown fallback when bakedHairBox is unavailable (accounts for tall, short,
  // AND legs_long / legs_short vertical head translation so addons never detach behind the neck).
  const restCrownY = isMale ? 1.797 : 1.690;
  const crownY =
    restCrownY +
    tall * (isMale ? 0.582 : 0.392) -
    short * (isMale ? 0.401 : 0.381) +
    legsLong * (isMale ? 0.251 : 0.228) -
    legsShort * (isMale ? 0.105 : 0.110);
  const restMinZ = isMale ? -0.059 : -0.064;
  const hairMinZ =
    restMinZ +
    tall * (isMale ? -0.012 : -0.014) -
    short * (isMale ? -0.008 : 0.012);
  return {
    anchor: [
      0,
      crownY - (isMale ? 0.095 : 0.102) * scale,
      hairMinZ + 0.014 * scale,
    ],
    scale,
  };
}

/**
 * Disposes all geometries and unique materials inside a hair addon group.
 */
export function disposeHairStyleAddonGroup(group) {
  if (!group) return;
  const disposedMats = new Set();
  group.traverse((child) => {
    if (child.isMesh) {
      child.geometry?.dispose?.();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m) => {
        if (m && !disposedMats.has(m)) {
          disposedMats.add(m);
          m.dispose?.();
        }
      });
    }
  });
}
