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

/**
 * Computes additional rearward Z drape (negative meters, in addon local space relative to
 * `anchorZ`) so braids, ponytails, and long back hair rest cleanly OUTSIDE a folded hoodie
 * hood (`hood_off` / `hood_over_outer`) or outerwear collar/back (`outerwear`) instead of
 * intersecting through the garment mesh, while staying 0 right at the skullcap hair tie.
 */
function evalBackLayerExtraZ(dropYM, isMale, backLayerMode, scale) {
  const mode = String(backLayerMode || 'none').toLowerCase();
  if (mode === 'none') return 0;
  // Normalize drop distance below occiput hair tie (`dropYM` is negative downward)
  const d = Math.max(0, -dropYM) / Math.max(0.4, scale);
  // Smooth onset right below hair tie so the root stays tightly anchored inside the skullcap
  const rampIn = Math.min(1, d / 0.11);
  const smoothIn = rampIn * rampIn * (3 - 2 * rampIn);

  if (mode === 'outerwear') {
    // Upper-back collar/jacket pillow centered around d = 0.22 m (y ≈ 1.37 F / 1.48 M)
    const jacketBell = Math.exp(-Math.pow((d - 0.23) / 0.16, 2));
    return -(isMale ? 0.022 : 0.024) * smoothIn * (0.45 + 0.55 * jacketBell) * scale;
  }

  // Folded hood rests from nape collar (d ≈ 0.13 m) over peak upper-back bulge (d ≈ 0.24..0.30 m)
  // down to the rounded hood tip (d ≈ 0.35..0.40 m), then tapers gently back toward the lower back.
  const isOverOuter = mode === 'hood_over_outer';
  const peakD = isMale ? 0.30 : 0.255;
  const sigmaUp = isMale ? 0.145 : 0.135;
  const sigmaDown = isMale ? 0.19 : 0.17;
  const sigma = d <= peakD ? sigmaUp : sigmaDown;
  const hoodBell = Math.exp(-Math.pow((d - peakD) / sigma, 2));
  // Ensure even the upper collar lip (d ≈ 0.14..0.18) clears the folded hood's top fold cleanly
  const collarLip = Math.exp(-Math.pow((d - (isMale ? 0.19 : 0.155)) / 0.085, 2));
  const envelope = Math.max(hoodBell, collarLip * (isOverOuter ? 0.90 : 0.78));
  const peakPush = isOverOuter
    ? (isMale ? 0.108 : 0.096)
    : (isMale ? 0.076 : 0.068);
  return -peakPush * smoothIn * envelope * scale;
}

function buildPonytailIntoGroup(group, { hairMat, tieMat, lengthBucket, textureType, isMale, scale, backLayerMode = 'none' }) {
  const tailLen = getPonytailLength(lengthBucket, isMale) * scale;
  const wave = getTextureWaveParams(textureType);
  // Smoothly clear occiput & male/female upper back spine without floating detached behind the neck
  const backClear = (isMale ? 0.086 : 0.062) * scale;
  const tieZ = -0.012;

  addGatheredRootTuft(group, hairMat, scale, tieZ, 0.018);
  addHairTie(group, tieMat, 0.001 * scale, tieZ * scale, scale, 0.020, 0.0068, Math.PI * 0.44);

  const sampleCore = (t, out, opts = {}) => {
    const xOffset = opts.xOffset || 0;
    const zOffset = opts.zOffset || 0;
    const phase = opts.phase || 0;
    const lenScale = opts.lenScale || 1;
    const L = tailLen * lenScale;
    // Start seated inside the hair tie (`tieZ`) and arch smoothly over the upper back / folded hood
    const archOut = backClear * (1 - Math.exp(-t * 4.2));
    const liftY = Math.sin(Math.min(1, t * 2.8) * Math.PI * 0.5) * 0.009 * scale * (1 - t);
    const dropY = -Math.pow(t, 1.15) * L;
    const layerExtraZ = evalBackLayerExtraZ(dropY, isMale, backLayerMode, scale) * 0.72;
    const backSweep = tieZ * scale - archOut - Math.sin(t * Math.PI) * 0.008 * scale + layerExtraZ;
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
  // Close anatomical drape: stays flush with occiput at the hair tie and clears the upper-back
  // spine cleanly (-0.066 female, -0.108 male), arching smoothly OVER any folded hoodie hood.
  const backClear = (isMale ? 0.076 : 0.042) * scale;
  const tieZ = -0.012;

  addGatheredRootTuft(group, hairMat, scale, tieZ, 0.016);
  addHairTie(group, tieMat, 0.001 * scale, tieZ * scale, scale, 0.0185, 0.006, Math.PI * 0.46);

  // Smooth S-curve spine from hair tie over nape/upper back + folded hood clearance envelope
  const evalBraidSpineZ = (t) => {
    const smoothT = t * t * (3 - 2 * t);
    const archOut = backClear * (0.35 * (1 - Math.exp(-t * 3.8)) + 0.65 * smoothT);
    const dropY = -t * braidLen;
    return tieZ * scale - archOut + evalBackLayerExtraZ(dropY, isMale, backLayerMode, scale);
  };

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

  strandXs.forEach((xOff, idx) => {
    const absNorm = Math.abs(xOff) / 0.068;
    const localLen = drapeLen * (1 - absNorm * 0.14);
    const sGeo = buildTaperedLoftGeometry(
      (t, out) => {
        const dropY = 0.020 * scale - t * localLen;
        const centerHoodWeight = Math.max(0.25, Math.cos(absNorm * 1.1));
        const layerExtraZ = evalBackLayerExtraZ(Math.min(0, dropY), isMale, backLayerMode, scale) * centerHoodWeight;
        const zWrap = -0.048 * Math.cos(absNorm * 0.92) * scale - Math.sin(t * Math.PI * 0.65) * 0.022 * scale + layerExtraZ;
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
