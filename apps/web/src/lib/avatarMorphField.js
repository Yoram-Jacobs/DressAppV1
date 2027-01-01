import * as THREE from 'three';
import { normalizeMaleAvatarScene } from './avatarPosture';
import { blendSleeveArmscyeNormals } from './garmentBuilder3D';

/**
 * Avatar Morph Field & Point-Cloud Non-Penetration Alignment
 *
 * Garment shells are authored against the avatar's *base* (un-morphed) body
 * coordinates. The avatar itself is reshaped at runtime by morph targets
 * (tall, legs_long, busty, shoulders_wide, ...), which can move the shoulder
 * line by 20 cm or more in local space. Without compensation, garments stay
 * at base coordinates and appear to sag down the body.
 *
 * This module:
 *   1. Extracts the base vertex positions and per-vertex morph displacement
 *      vectors from the avatar GLB.
 *   2. Transfers the exact same body deformation onto every garment vertex via
 *      k-nearest-neighbour inverse distance weighting.
 *   3. Enforces a strict point-cloud surface envelope clearance so the avatar's
 *      skin never shows or pokes through any garment sheet.
 */

const CELL = 0.05; // spatial hash cell size (metres)
const K = 6; // neighbours per garment vertex
const ENV_Y_STEP = 0.025; // 2.5 cm vertical slice height for morphed skin envelope & gravity drape
const ENV_NY = 96; // covers y in [0.0, 2.40m]
const ENV_NA = 48; // 7.5° angular sectors around body axis
const MAX_ENVELOPE_CACHE = 12;
const fieldCache = new WeakMap();

function smoothstep(edge0, edge1, x) {
  if (x <= edge0) return 0;
  if (x >= edge1) return 1;
  const t = (x - edge0) / Math.max(1e-6, edge1 - edge0);
  return t * t * (3 - 2 * t);
}

// Packed 32-bit integer key for spatial hashing (avoids string allocation in hot loops)
// Range: ix, iy, iz in [-512, 511]
function cellKey(ix, iy, iz) {
  return ((ix + 512) & 0x3FF) | (((iy + 512) & 0x3FF) << 10) | (((iz + 512) & 0x3FF) << 20);
}

/**
 * Builds (and caches per GLTF scene) a morph field: base positions, body
 * morph displacement arrays, and spatial hashes for nearest-neighbour lookup.
 * Hair targets are ignored so hair styling never drags garments around.
 */
export function buildAvatarMorphField(scene, options = {}) {
  if (!scene || typeof scene.traverse !== 'function') return null;
  if (options?.isMale) {
    normalizeMaleAvatarScene(scene, true);
  }
  if (fieldCache.has(scene)) return fieldCache.get(scene);
  try {
    return buildField(scene, options?.isMale);
  } catch (err) {
    console.warn('Avatar morph field unavailable:', err);
    return null;
  }
}

function buildField(scene, isMaleOpt) {
  scene.updateMatrixWorld?.(true);
  const positions = [];
  const targets = {}; // name -> number[] (flattened xyz displacement, aligned with positions)
  const v = new THREE.Vector3();
  const d = new THREE.Vector3();

  scene.traverse((node) => {
    if (!node.isMesh || !node.geometry?.attributes?.position) return;
    const matLabel = Array.isArray(node.material)
      ? node.material.map((m) => m?.name || '').join(' ')
      : String(node.material?.name || '');
    if (/hair|eye|lash|teeth|tongue|cornea|iris|pupil/i.test(`${node.name || ''} ${matLabel}`)) return;
    const geo = node.geometry;
    const pos = geo.attributes.position;
    const dict = node.morphTargetDictionary || {};
    const morphPos = geo.morphAttributes?.position || [];
    const relative = geo.morphTargetsRelative !== false;
    const linear = new THREE.Matrix4().extractRotation(node.matrixWorld);
    const scale = new THREE.Vector3().setFromMatrixScale(node.matrixWorld);

    const start = positions.length / 3;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld);
      positions.push(v.x, v.y, v.z);
    }

    Object.entries(dict).forEach(([name, idx]) => {
      if (name.startsWith('hair_')) return;
      const attr = morphPos[idx];
      if (!attr) return;
      if (!targets[name]) targets[name] = [];
      const arr = targets[name];
      // Pad any vertices from previous meshes that lacked this target
      while (arr.length < start * 3) arr.push(0);
      for (let i = 0; i < pos.count; i++) {
        d.fromBufferAttribute(attr, i);
        if (!relative) {
          v.fromBufferAttribute(pos, i);
          d.sub(v);
        }
        d.multiply(scale).applyMatrix4(linear);
        arr.push(d.x, d.y, d.z);
      }
    });
  });

  const count = positions.length / 3;
  Object.values(targets).forEach((arr) => {
    while (arr.length < count * 3) arr.push(0);
  });
  if (count === 0) return null;

  const basePositions = new Float32Array(positions);
  let maxBaseY = -Infinity;
  for (let i = 0; i < count; i++) {
    const by = basePositions[i * 3 + 1];
    if (by > maxBaseY) maxBaseY = by;
  }
  const isMale = typeof isMaleOpt === 'boolean' ? isMaleOpt : maxBaseY > 1.73;

  const targetArrays = {};
  Object.entries(targets).forEach(([name, arr]) => {
    targetArrays[name] = new Float32Array(arr);
  });

  const grid = new Map();
  const fullGrid = new Map();
  const torsoIndicesArr = [];
  const headCutY = isMale ? 1.50 : 1.44;
  for (let i = 0; i < count; i++) {
    const bx = basePositions[i * 3];
    const by = basePositions[i * 3 + 1];
    const bz = basePositions[i * 3 + 2];
    const absX = Math.abs(bx);
    const key = cellKey(
      Math.floor(bx / CELL),
      Math.floor(by / CELL),
      Math.floor(bz / CELL)
    );

    let fullBucket = fullGrid.get(key);
    if (!fullBucket) {
      fullBucket = [];
      fullGrid.set(key, fullBucket);
    }
    fullBucket.push(i);

    // Exclude hanging upper arms, forearms, wrists, hands, fingers, and outer deltoid caps
    // from the primary torso/hip/leg grid using exact anatomical X-gaps measured on
    // avatar_{male,female}_1.glb so neither female elbows (y≈1.05..1.20) nor male outer
    // deltoids (y≈1.33..1.48) inflate the torso armscye wall past the sleeve seam.
    const isArmVertex = isMale
      ? (
          (by >= 0.55 && by <= 1.05 && absX > 0.205) ||
          (by > 1.05 && by <= 1.32 && absX > (0.175 + Math.max(0, 1.30 - by) * 0.20)) ||
          (by > 1.32 && by <= 1.48 && absX > (0.184 + Math.min(1, (by - 1.32) / 0.12) * 0.020))
        )
      : (
          (by >= 0.55 && by <= 1.02 && absX > 0.195) ||
          (by > 1.02 && by <= 1.22 && absX > (0.148 + Math.max(0, 1.20 - by) * 0.16)) ||
          (by > 1.22 && by <= 1.32 && absX > (0.162 + (by - 1.22) * 0.14)) ||
          (by > 1.32 && by <= 1.38 && absX > 0.188)
        );
    if (isArmVertex) {
      continue;
    }
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(i);
    if (by >= 0.05 && by <= headCutY) {
      torsoIndicesArr.push(i);
    }
  }

  const field = {
    basePositions,
    targets: targetArrays,
    grid,
    fullGrid,
    count,
    isMale,
    torsoIndices: new Int32Array(torsoIndicesArr),
    envelopeCache: new Map(),
  };
  fieldCache.set(scene, field);
  return field;
}

function findNearest(field, x, y, z, includeArms = false) {
  const { basePositions } = field;
  const activeGrid = includeArms && field.fullGrid ? field.fullGrid : field.grid;
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  const cz = Math.floor(z / CELL);

  // Maintain top-K nearest neighbors in fixed inline arrays to eliminate GC garbage
  const bestIdx = new Int32Array(K);
  const bestD2 = new Float32Array(K);
  let bestCount = 0;

  function insertNeighbor(idx, d2) {
    if (bestCount < K) {
      // Find insertion position to keep sorted ascending
      let pos = bestCount;
      while (pos > 0 && bestD2[pos - 1] > d2) {
        bestIdx[pos] = bestIdx[pos - 1];
        bestD2[pos] = bestD2[pos - 1];
        pos--;
      }
      bestIdx[pos] = idx;
      bestD2[pos] = d2;
      bestCount++;
    } else if (d2 < bestD2[K - 1]) {
      let pos = K - 1;
      while (pos > 0 && bestD2[pos - 1] > d2) {
        bestIdx[pos] = bestIdx[pos - 1];
        bestD2[pos] = bestD2[pos - 1];
        pos--;
      }
      bestIdx[pos] = idx;
      bestD2[pos] = d2;
    }
  }

  const maxR = includeArms ? 6 : 4;
  for (let r = 0; r <= maxR; r++) {
    for (let ix = cx - r; ix <= cx + r; ix++) {
      for (let iy = cy - r; iy <= cy + r; iy++) {
        for (let iz = cz - r; iz <= cz + r; iz++) {
          // Only visit the outer shell of the cube at radius r
          if (r > 0 && Math.abs(ix - cx) !== r && Math.abs(iy - cy) !== r && Math.abs(iz - cz) !== r) continue;
          const key = ((ix + 512) & 0x3FF) | (((iy + 512) & 0x3FF) << 10) | (((iz + 512) & 0x3FF) << 20);
          const bucket = activeGrid.get(key);
          if (!bucket) continue;
          for (let b = 0; b < bucket.length; b++) {
            const i = bucket[b];
            const dx = basePositions[i * 3] - x;
            const dy = basePositions[i * 3 + 1] - y;
            const dz = basePositions[i * 3 + 2] - z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (bestCount < K || d2 < bestD2[K - 1]) {
              insertNeighbor(i, d2);
            }
          }
        }
      }
    }
    // Any point outside the searched cube is at least r*CELL away
    if (bestCount >= K && bestD2[K - 1] <= (r * CELL) * (r * CELL)) break;
  }

  const result = [];
  for (let k = 0; k < bestCount; k++) {
    result.push({ i: bestIdx[k], d2: bestD2[k] });
  }
  return result;
}

function evalNearestDelta(field, active, x, y, z, includeArms) {
  const nn = findNearest(field, x, y, z, includeArms);
  if (nn.length === 0) return null;
  let wSum = 0;
  let ox = 0;
  let oy = 0;
  let oz = 0;
  for (let n = 0; n < nn.length; n++) {
    const { i, d2 } = nn[n];
    const w = 1 / (d2 + 1e-6);
    let dx = 0;
    let dy = 0;
    let dz = 0;
    for (let t = 0; t < active.length; t++) {
      const [name, inf] = active[t];
      const arr = field.targets[name];
      dx += inf * arr[i * 3];
      dy += inf * arr[i * 3 + 1];
      dz += inf * arr[i * 3 + 2];
    }
    ox += w * dx;
    oy += w * dy;
    oz += w * dz;
    wSum += w;
  }
  return wSum > 0 ? [ox / wSum, oy / wSum, oz / wSum] : [0, 0, 0];
}

function sample1DTable(table, y, step, count) {
  const f = y / step;
  if (f <= 0) return table[0];
  if (f >= count - 1) return table[count - 1];
  const lo = Math.floor(f);
  const hi = lo + 1;
  const t = f - lo;
  return table[lo] * (1 - t) + table[hi] * t;
}

function samplePolarGrid(grid, y, theta, yStep, nY, nA, _conservativeMax = false) {
  const fy = Math.max(0, Math.min(nY - 1.0001, y / yStep - 0.5));
  const y0 = Math.floor(fy);
  const y1 = Math.min(nY - 1, y0 + 1);
  const ty = fy - y0;

  let normA = ((theta + Math.PI) / (2 * Math.PI)) * nA - 0.5;
  normA = ((normA % nA) + nA) % nA;
  const a0 = Math.floor(normA) % nA;
  const a1 = (a0 + 1) % nA;
  const ta = normA - Math.floor(normA);

  const r00 = grid[y0 * nA + a0];
  const r01 = grid[y0 * nA + a1];
  const r10 = grid[y1 * nA + a0];
  const r11 = grid[y1 * nA + a1];
  const r0 = r00 * (1 - ta) + r01 * ta;
  const r1 = r10 * (1 - ta) + r11 * ta;
  const bilin = r0 * (1 - ty) + r1 * ty;
  return bilin;
}

function dilatePolarGrid(rawMaxR, yNoUpwardBin = Infinity) {
  const envMaxR = new Float32Array(ENV_NY * ENV_NA);
  for (let yBin = 0; yBin < ENV_NY; yBin++) {
    const rowOff = yBin * ENV_NA;
    for (let a = 0; a < ENV_NA; a++) {
      const rC = rawMaxR[rowOff + a];
      const rL = rawMaxR[rowOff + ((a - 1 + ENV_NA) % ENV_NA)];
      const rR = rawMaxR[rowOff + ((a + 1) % ENV_NA)];
      envMaxR[rowOff + a] = Math.max(rC, rL * 0.985, rR * 0.985);
    }
  }
  const dilatedR = new Float32Array(ENV_NY * ENV_NA);
  for (let yBin = 0; yBin < ENV_NY; yBin++) {
    const rowOff = yBin * ENV_NA;
    const prevOff = Math.max(0, yBin - 1) * ENV_NA;
    const nextOff = Math.min(ENV_NY - 1, yBin + 1) * ENV_NA;
    // Above the acromion, never smear wide shoulder/deltoid radii upward into the sloping trapezius/neck.
    const allowUpward = yBin < yNoUpwardBin;
    for (let a = 0; a < ENV_NA; a++) {
      dilatedR[rowOff + a] = Math.max(
        envMaxR[rowOff + a],
        allowUpward ? envMaxR[prevOff + a] * 0.985 : 0,
        envMaxR[nextOff + a] * 0.985
      );
    }
  }
  const smoothR = new Float32Array(ENV_NY * ENV_NA);
  for (let yBin = 0; yBin < ENV_NY; yBin++) {
    const rowOff = yBin * ENV_NA;
    const prevOff = Math.max(0, yBin - 1) * ENV_NA;
    const nextOff = Math.min(ENV_NY - 1, yBin + 1) * ENV_NA;
    const allowUpward = yBin < yNoUpwardBin;
    for (let a = 0; a < ENV_NA; a++) {
      const aL = (a - 1 + ENV_NA) % ENV_NA;
      const aR = (a + 1) % ENV_NA;
      const upContrib = allowUpward ? dilatedR[prevOff + a] : dilatedR[rowOff + a];
      const blended =
        dilatedR[rowOff + a] * 0.52 +
        (dilatedR[rowOff + aL] + dilatedR[rowOff + aR] + upContrib + dilatedR[nextOff + a]) * 0.12;
      smoothR[rowOff + a] = Math.max(blended, envMaxR[rowOff + a] * 0.996, rawMaxR[rowOff + a] * 1.008);
    }
  }
  return smoothR;
}

/**
 * Computes and caches the morphed non-arm body's 1D vertical dy curve, leg centerline
 * tables, and 2D polar skin envelopes (torso/pelvis + bifurcated left/right legs).
 * Shared across all garments worn on the same avatar morph state.
 */
function getMorphedBodyEnvelope(field, active) {
  const key = active
    .map(([name, w]) => `${name}:${Math.round(Number(w) * 10000)}`)
    .sort()
    .join('|');
  const cached = field.envelopeCache?.get(key);
  if (cached) return cached;

  const { basePositions, targets, torsoIndices, isMale } = field;
  const nTorso = torsoIndices ? torsoIndices.length : 0;

  const legDySum = new Float32Array(ENV_NY);
  const legDyCnt = new Uint32Array(ENV_NY);
  const morphedPts = new Float32Array(nTorso * 3);
  // Single fixed cylindrical axis inside the body across all heights so polar radii
  // can be safely dilated and compared vertically without origin-shift artifacts.
  const envCzRef = isMale ? 0.015 : 0.025;

  for (let k = 0; k < nTorso; k++) {
    const i = torsoIndices[k];
    const i3 = i * 3;
    const bx = basePositions[i3];
    const by = basePositions[i3 + 1];
    const bz = basePositions[i3 + 2];
    let dx = 0;
    let dy = 0;
    let dz = 0;
    for (let t = 0; t < active.length; t++) {
      const [name, inf] = active[t];
      const arr = targets[name];
      dx += inf * arr[i3];
      dy += inf * arr[i3 + 1];
      dz += inf * arr[i3 + 2];
    }
    const mx = bx + dx;
    const my = by + dy;
    const mz = bz + dz;
    morphedPts[k * 3] = mx;
    morphedPts[k * 3 + 1] = my;
    morphedPts[k * 3 + 2] = mz;

    const bBin = Math.max(0, Math.min(ENV_NY - 1, Math.floor(by / ENV_Y_STEP)));
    legDySum[bBin] += dy;
    legDyCnt[bBin]++;
  }

  // 1. Build smooth 1D vertical dy table by base height y
  const legDyTable = new Float32Array(ENV_NY);
  const hasDy = new Uint8Array(ENV_NY);
  for (let b = 0; b < ENV_NY; b++) {
    if (legDyCnt[b] > 0) {
      legDyTable[b] = legDySum[b] / legDyCnt[b];
      hasDy[b] = 1;
    }
  }
  fillAndSmooth1D(legDyTable, hasDy, 0);

  const baseShoulderY = isMale ? 1.48 : 1.40;
  const baseCrotchY = isMale ? 0.86 : 0.82;
  const baseHipCrestY = isMale ? 0.94 : 0.90;
  const yShoulderMorphed = baseShoulderY + sample1DTable(legDyTable, baseShoulderY, ENV_Y_STEP, ENV_NY);
  const yCrotchMorphed = baseCrotchY + sample1DTable(legDyTable, baseCrotchY, ENV_Y_STEP, ENV_NY);
  const yHipCrestMorphed = baseHipCrestY + sample1DTable(legDyTable, baseHipCrestY, ENV_Y_STEP, ENV_NY);

  // 2. Build 1D morphed leg centerline tables strictly below the crotch bifurcation so
  // unified pelvis vertices never drag legCx toward x=0 and inflate outer hip clearance.
  const legCxSum = new Float32Array(ENV_NY);
  const legCzSum = new Float32Array(ENV_NY);
  const legCnt = new Uint32Array(ENV_NY);
  for (let k = 0; k < nTorso; k++) {
    const mx = morphedPts[k * 3];
    const my = morphedPts[k * 3 + 1];
    const mz = morphedPts[k * 3 + 2];
    if (my > yCrotchMorphed - 0.02 || Math.abs(mx) < 0.020) continue;
    const yBin = Math.max(0, Math.min(ENV_NY - 1, Math.floor(my / ENV_Y_STEP)));
    legCxSum[yBin] += Math.abs(mx);
    legCzSum[yBin] += mz;
    legCnt[yBin]++;
  }
  const legCxTable = new Float32Array(ENV_NY);
  const legCzTable = new Float32Array(ENV_NY);
  const hasLegC = new Uint8Array(ENV_NY);
  for (let b = 0; b < ENV_NY; b++) {
    if (legCnt[b] > 0) {
      legCxTable[b] = legCxSum[b] / legCnt[b];
      legCzTable[b] = legCzSum[b] / legCnt[b];
      hasLegC[b] = 1;
    }
  }
  fillAndSmooth1D(legCxTable, hasLegC, isMale ? 0.115 : 0.120);
  fillAndSmooth1D(legCzTable, hasLegC, isMale ? 0.015 : 0.020);

  // 3. Populate 2D morphed skin polar max-radius grids (torso + bifurcated left/right legs)
  const rawMaxR = new Float32Array(ENV_NY * ENV_NA);
  const leftLegRawMaxR = new Float32Array(ENV_NY * ENV_NA);
  const rightLegRawMaxR = new Float32Array(ENV_NY * ENV_NA);
  for (let k = 0; k < nTorso; k++) {
    const mx = morphedPts[k * 3];
    const my = morphedPts[k * 3 + 1];
    const mz = morphedPts[k * 3 + 2];
    const yBin = Math.max(0, Math.min(ENV_NY - 1, Math.floor(my / ENV_Y_STEP)));
    const dz = mz - envCzRef;
    const r = Math.hypot(mx, dz);
    const theta = Math.atan2(mx, dz);
    let aBin = Math.floor(((theta + Math.PI) / (2 * Math.PI)) * ENV_NA);
    if (aBin < 0) aBin = 0;
    else if (aBin >= ENV_NA) aBin = ENV_NA - 1;
    const cell = yBin * ENV_NA + aBin;
    if (r > rawMaxR[cell]) rawMaxR[cell] = r;

    if (my <= yCrotchMorphed + 0.005) {
      const lCx = sample1DTable(legCxTable, my, ENV_Y_STEP, ENV_NY);
      const lCz = sample1DTable(legCzTable, my, ENV_Y_STEP, ENV_NY);
      if (mx <= 0.01) {
        const ldx = mx + lCx;
        const ldz = mz - lCz;
        const lr = Math.hypot(ldx, ldz);
        const lTheta = Math.atan2(ldx, ldz);
        let laBin = Math.floor(((lTheta + Math.PI) / (2 * Math.PI)) * ENV_NA);
        if (laBin < 0) laBin = 0;
        else if (laBin >= ENV_NA) laBin = ENV_NA - 1;
        const lCell = yBin * ENV_NA + laBin;
        if (lr > leftLegRawMaxR[lCell]) leftLegRawMaxR[lCell] = lr;
      }
      if (mx >= -0.01) {
        const rdx = mx - lCx;
        const rdz = mz - lCz;
        const rr = Math.hypot(rdx, rdz);
        const rTheta = Math.atan2(rdx, rdz);
        let raBin = Math.floor(((rTheta + Math.PI) / (2 * Math.PI)) * ENV_NA);
        if (raBin < 0) raBin = 0;
        else if (raBin >= ENV_NA) raBin = ENV_NA - 1;
        const rCell = yBin * ENV_NA + raBin;
        if (rr > rightLegRawMaxR[rCell]) rightLegRawMaxR[rCell] = rr;
      }
    }
  }

  const yNoUpwardBin = Math.floor((yShoulderMorphed + 0.02) / ENV_Y_STEP);
  const dilatedR = dilatePolarGrid(rawMaxR, yNoUpwardBin);
  const leftLegMaxR = dilatePolarGrid(leftLegRawMaxR);
  const rightLegMaxR = dilatePolarGrid(rightLegRawMaxR);

  const env = {
    legDyTable,
    legCxTable,
    legCzTable,
    envCzRef,
    envMaxR: dilatedR,
    leftLegMaxR,
    rightLegMaxR,
    yShoulderMorphed,
    yCrotchMorphed,
    yHipCrestMorphed,
  };

  if (field.envelopeCache) {
    if (field.envelopeCache.size >= MAX_ENVELOPE_CACHE) {
      const oldestKey = field.envelopeCache.keys().next().value;
      field.envelopeCache.delete(oldestKey);
    }
    field.envelopeCache.set(key, env);
  }
  return env;
}

function fillAndSmooth1D(arr, valid, fallback) {
  const n = arr.length;
  let firstValid = -1;
  let lastValid = -1;
  for (let i = 0; i < n; i++) {
    if (valid[i]) {
      if (firstValid < 0) firstValid = i;
      lastValid = i;
    }
  }
  if (firstValid < 0) {
    arr.fill(fallback);
    return;
  }
  for (let i = 0; i < firstValid; i++) arr[i] = arr[firstValid];
  for (let i = lastValid + 1; i < n; i++) arr[i] = arr[lastValid];
  let prev = firstValid;
  for (let i = firstValid + 1; i <= lastValid; i++) {
    if (valid[i]) {
      if (i - prev > 1) {
        for (let m = prev + 1; m < i; m++) {
          const t = (m - prev) / (i - prev);
          arr[m] = arr[prev] * (1 - t) + arr[i] * t;
        }
      }
      prev = i;
    }
  }
  const tmp = new Float32Array(n);
  for (let pass = 0; pass < 2; pass++) {
    tmp[0] = arr[0];
    tmp[n - 1] = arr[n - 1];
    for (let i = 1; i < n - 1; i++) {
      tmp[i] = arr[i - 1] * 0.25 + arr[i] * 0.5 + arr[i + 1] * 0.25;
    }
    arr.set(tmp);
  }
}

/**
 * Welds vertex normals across coincident non-sleeve positions (e.g. split-UV Group 0/1/2
 * seam boundaries including side-flank quads appended after sleeveEndVertCount, plus the
 * back closure seam) so morphing never introduces a visible vertical shading crease.
 */
function weldCoincidentNormals(geometry, isArmFlag = null) {
  const pos = geometry.attributes?.position;
  const norm = geometry.attributes?.normal;
  if (!pos || !norm) return;

  const limit = pos.count;
  const buckets = new Map();
  for (let i = 0; i < limit; i++) {
    if (isArmFlag && isArmFlag[i]) continue;
    const kx = Math.round(pos.getX(i) * 2000);
    const ky = Math.round(pos.getY(i) * 2000);
    const kz = Math.round(pos.getZ(i) * 2000);
    const key = `${kx},${ky},${kz}`;
    let b = buckets.get(key);
    if (!b) {
      b = [];
      buckets.set(key, b);
    }
    b.push(i);
  }

  for (const indices of buckets.values()) {
    if (indices.length < 2) continue;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let k = 0; k < indices.length; k++) {
      const idx = indices[k];
      sx += norm.getX(idx);
      sy += norm.getY(idx);
      sz += norm.getZ(idx);
    }
    const len = Math.hypot(sx, sy, sz);
    if (len > 1e-5) {
      const nx = sx / len;
      const ny = sy / len;
      const nz = sz / len;
      for (let k = 0; k < indices.length; k++) {
        norm.setXYZ(indices[k], nx, ny, nz);
      }
    }
  }
  norm.needsUpdate = true;
}

/**
 * After `blendSleeveArmscyeNormals` adjusts upper-torso armscye normals (`i < torsoVertCount`),
 * copies those exact normals onto any coincident post-sleeve side-flank vertices (`k >= sleeveEndVertCount`)
 * so Group 2 side flanks stay seamlessly shaded across both the vertical seam and the armscye.
 */
function syncPostSleeveSideNormals(geometry, torsoVertCount, sleeveEndVertCount) {
  const pos = geometry.attributes?.position;
  const norm = geometry.attributes?.normal;
  if (!pos || !norm || !Number.isFinite(torsoVertCount) || !Number.isFinite(sleeveEndVertCount)) return;
  if (sleeveEndVertCount >= pos.count) return;

  const torsoNormals = new Map();
  for (let i = 0; i < torsoVertCount; i++) {
    const key = `${Math.round(pos.getX(i) * 2000)},${Math.round(pos.getY(i) * 2000)},${Math.round(pos.getZ(i) * 2000)}`;
    if (!torsoNormals.has(key)) torsoNormals.set(key, i);
  }
  for (let k = sleeveEndVertCount; k < pos.count; k++) {
    const key = `${Math.round(pos.getX(k) * 2000)},${Math.round(pos.getY(k) * 2000)},${Math.round(pos.getZ(k) * 2000)}`;
    const ti = torsoNormals.get(key);
    if (ti !== undefined) {
      norm.setXYZ(k, norm.getX(ti), norm.getY(ti), norm.getZ(ti));
    }
  }
  norm.needsUpdate = true;
}

/**
 * Returns a new geometry whose vertices carry the same morph displacement the
 * avatar body receives at the matching surface location, plus point-cloud
 * non-penetration safety clearance and natural gravity drape so avatar skin
 * never pokes through and hip/posterior shelves never form.
 */
export function applyAvatarMorphsToGeometry(geometry, field, influences, options = {}) {
  if (!geometry || !field) return geometry;
  const infObj = influences || {};
  const active = Object.entries(infObj).filter(
    ([name, w]) => field.targets[name] && Math.abs(Number(w) || 0) > 1e-4
  );

  const includeArms = Boolean(options?.includeArms);
  const exactLowerBody = Boolean(options?.exactLowerBody);

  if (active.length === 0) return geometry;

  if (options?.rigidAnchor && !geometry.attributes?.deformWeight) {
    return geometry;
  }

  const out = geometry.clone();
  const pos = out.attributes.position;
  const armscyeMeta = geometry.userData?.armscyeMeta || null;
  const extraArmRange = geometry.userData?.extraArmVertRange || null;
  const hasExplicitArmRange = Boolean(armscyeMeta && Number.isFinite(armscyeMeta.torsoVertCount));
  const armRangeStart = hasExplicitArmRange ? armscyeMeta.torsoVertCount : 0;
  const armRangeEnd = hasExplicitArmRange
    ? (Number.isFinite(armscyeMeta.sleeveEndVertCount) ? armscyeMeta.sleeveEndVertCount : pos.count)
    : 0;
  const torsoVertLimit = hasExplicitArmRange ? armRangeStart : pos.count;
  const isMaleField = typeof armscyeMeta?.isMale === 'boolean' ? armscyeMeta.isMale : Boolean(field.isMale);
  const acromionX = Number.isFinite(armscyeMeta?.shoulderAcromionRx)
    ? armscyeMeta.shoulderAcromionRx
    : (isMaleField ? 0.205 : 0.175);

  const deformWeightAttr =
    out.attributes.deformWeight ||
    out.attributes._DEFORM_WEIGHT ||
    out.attributes._deform_weight ||
    (out.attributes.color ? { getX: (i) => out.attributes.color.getX(i) } : null);
  const heavyInf = Math.max(0, Number(infObj.heavy) || 0);
  const waistInf = Math.max(0, Number(infObj.waist_thick) || 0);
  const hipsInf = Math.max(0, Number(infObj.hips_wide) || 0);
  const bustInf = Math.max(0, Number(infObj.busty) || 0);

  let baseMinY = Infinity;
  let baseMaxY = -Infinity;
  for (let vi = 0; vi < torsoVertLimit; vi++) {
    const by = pos.getY(vi);
    if (by < baseMinY) baseMinY = by;
    if (by > baseMaxY) baseMaxY = by;
  }
  const baseYSpan = baseMaxY - baseMinY;
  const isFootwearOrLowOnly = exactLowerBody || baseMaxY < 0.48;
  const bodyEnv = (!options?.rigidAnchor && baseMaxY >= 0.48 && field.torsoIndices?.length > 0)
    ? getMorphedBodyEnvelope(field, active)
    : null;

  // If geometry carries a `deformWeight` attribute (e.g. Belt_Buckle = 0, Belt_Strap = 1,
  // or Bag_Body = 0, Strap = 1), compute a single rigid anchor translation at the centroid of
  // weight-0 vertices so buckles and bag bodies translate with the body without warping.
  let rigidAnchorDelta = null;
  if (deformWeightAttr) {
    let cx = 0, cy = 0, cz = 0, rCount = 0;
    for (let vi = 0; vi < pos.count; vi++) {
      if (deformWeightAttr.getX(vi) < 0.5) {
        cx += pos.getX(vi);
        cy += pos.getY(vi);
        cz += pos.getZ(vi);
        rCount++;
      }
    }
    if (rCount > 0) {
      cx /= rCount; cy /= rCount; cz /= rCount;
      rigidAnchorDelta = evalNearestDelta(field, active, cx, cy, cz, includeArms) || [0, 0, 0];
      if ((heavyInf > 0 || waistInf > 0 || hipsInf > 0) && cz > 0.065 && cy >= 0.45 && cy <= 1.45) {
        const minFrontPush = heavyInf * 0.028 + waistInf * 0.012 + hipsInf * 0.010;
        if (rigidAnchorDelta[2] < minFrontPush) rigidAnchorDelta[2] = minFrontPush;
      }
    }
  }

  // Reference hip crest strictly above the male gluteal-cleft dip at y=0.900
  const yHipRef = isMaleField ? 0.94 : 0.90;
  const isArmFlag = new Uint8Array(pos.count);

  // ── Pass A: Smooth Base Morph Field Transfer ──
  for (let vi = 0; vi < pos.count; vi++) {
    const x = pos.getX(vi);
    const y = pos.getY(vi);
    const z = pos.getZ(vi);
    const dWeight = deformWeightAttr ? deformWeightAttr.getX(vi) : 1.0;
    if (dWeight <= 1e-4 && rigidAnchorDelta) {
      pos.setXYZ(vi, x + rigidAnchorDelta[0], y + rigidAnchorDelta[1], z + rigidAnchorDelta[2]);
      continue;
    }

    let armBlend = 0;
    if (includeArms) {
      if (hasExplicitArmRange) {
        if (
          (vi >= armRangeStart && vi < armRangeEnd) ||
          (extraArmRange && vi >= extraArmRange.start && vi < extraArmRange.end)
        ) {
          // C1-smooth transition from torso morph grid to arm morph grid across the deltoid
          // so sleeve armscye vertices at |x| <= acromionX match the torso with 0.0 mm shear.
          armBlend = smoothstep(acromionX - 0.015, acromionX + 0.055, Math.abs(x));
          isArmFlag[vi] = 1;
        }
      } else if (y >= 0.72 && y <= 1.54) {
        const armThreshX = y < 0.82 ? 0.31 : (0.156 + Math.max(0, 1.20 - y) * 0.38);
        armBlend = smoothstep(armThreshX - 0.02, armThreshX + 0.04, Math.abs(x));
        if (armBlend > 0.25) isArmFlag[vi] = 1;
      }
    }

    let dxFinal = 0;
    let dyFinal = 0;
    let dzFinal = 0;

    if (armBlend >= 1 - 1e-4) {
      const dArm = evalNearestDelta(field, active, x, y, z, true);
      if (!dArm) continue;
      [dxFinal, dyFinal, dzFinal] = dArm;
    } else if (armBlend > 1e-4) {
      const dTorso = evalNearestDelta(field, active, x, y, z, false);
      const dArm = evalNearestDelta(field, active, x, y, z, true);
      if (!dTorso && !dArm) continue;
      const tD = dTorso || dArm;
      const aD = dArm || dTorso;
      dxFinal = tD[0] * (1 - armBlend) + aD[0] * armBlend;
      dyFinal = tD[1] * (1 - armBlend) + aD[1] * armBlend;
      dzFinal = tD[2] * (1 - armBlend) + aD[2] * armBlend;
    } else {
      let lookupX = x;
      let lookupY = y;
      let belowHipW = 0;
      if (isFootwearOrLowOnly) {
        if (y < yHipRef) {
          lookupX = Math.max(-0.220, Math.min(0.220, x));
        }
      } else if (y < yHipRef + 0.04) {
        // C1-smooth transition across the hip crest into open-air skirt/dress/coat drape
        // (eliminates both the y=0.90 shelf kink and the y=0.44 hem discontinuity).
        belowHipW = 1 - smoothstep(yHipRef - 0.04, yHipRef + 0.04, y);
        lookupY = y * (1 - belowHipW) + yHipRef * belowHipW;
        const clampedX = Math.max(-0.185, Math.min(0.185, x));
        lookupX = x * (1 - belowHipW) + clampedX * belowHipW;
      }

      const dTorso = evalNearestDelta(field, active, lookupX, lookupY, z, false);
      if (!dTorso) continue;
      [dxFinal, dyFinal, dzFinal] = dTorso;

      // Track true vertical leg length scaling (tall/short/legs_long/legs_short) smoothly below hip
      if (belowHipW > 0 && bodyEnv) {
        const legDy = sample1DTable(bodyEnv.legDyTable, y, ENV_Y_STEP, ENV_NY);
        dyFinal = dyFinal * (1 - belowHipW) + legDy * belowHipW;
      }
    }

    // Smooth interior weight: strictly 0 near the side seam (z in [-0.025, +0.045]) so front and back
    // sheets never detach at the hip/thigh seam while still protecting anterolateral curves.
    const frontRamp = z > 0.045 ? Math.min(1, (z - 0.045) / 0.038) : 0;
    const backRamp = z < -0.025 ? Math.min(1, (-0.025 - z) / 0.038) : 0;
    const frontWeight = frontRamp * frontRamp * (3 - 2 * frontRamp);
    const backWeight = backRamp * backRamp * (3 - 2 * backRamp);

    // Guarantee baseline envelope clearance when body-mass expansion morphs are active
    if ((heavyInf > 0 || waistInf > 0 || hipsInf > 0 || bustInf > 0) && y >= 0.45 && y <= 1.45) {
      if (frontWeight > 0) {
        const minFrontPush = (heavyInf * 0.028 + waistInf * 0.012 + hipsInf * 0.010 + (y >= 1.12 && y <= 1.35 ? bustInf * 0.018 : 0)) * frontWeight;
        if (dzFinal < minFrontPush) dzFinal = minFrontPush;
      } else if (backWeight > 0) {
        const minBackPush = -(heavyInf * 0.024 + waistInf * 0.010 + hipsInf * 0.012) * backWeight;
        if (dzFinal > minBackPush) dzFinal = minBackPush;
      }
    }

    if (dWeight < 1.0 && rigidAnchorDelta) {
      dxFinal = rigidAnchorDelta[0] * (1 - dWeight) + dxFinal * dWeight;
      dyFinal = rigidAnchorDelta[1] * (1 - dWeight) + dyFinal * dWeight;
      dzFinal = rigidAnchorDelta[2] * (1 - dWeight) + dzFinal * dWeight;
    }

    pos.setXYZ(vi, x + dxFinal, y + dyFinal, z + dzFinal);
  }

  // ── Pass B: Real Morphed-Avatar Polar Skin Envelope Clearance ──
  // Guarantees zero belly, hip, thigh, knee, or calf skin poke-through across every morph state
  // for dresses, sherwanis, tops, sweatshirts, hoodies, blazers, coats, and kurtas while keeping
  // rigid parts (dWeight < 0.5 such as hood domes, buckles, bag bodies) untouched.
  const applyTorsoEnvelope = Boolean(
    bodyEnv &&
    !isFootwearOrLowOnly &&
    !options?.rigidAnchor &&
    baseYSpan > 0.25 &&
    Boolean(geometry.userData?.silhouetteShape || geometry.userData?.isNecktieOverlay || !deformWeightAttr)
  );
  const isTuckedTop = Boolean(geometry.userData?.isTucked);
  const collarVertStart = Number.isFinite(geometry.userData?.collarVertStart)
    ? geometry.userData.collarVertStart
    : Infinity;
  const isFoldedHoodGeo = Boolean(geometry.userData?.isHooded && !geometry.userData?.hoodOn);
  const hoodVertStart = Number.isFinite(geometry.userData?.hoodVertStart)
    ? geometry.userData.hoodVertStart
    : Infinity;
  const hoodVertEnd = Number.isFinite(geometry.userData?.hoodVertEnd)
    ? geometry.userData.hoodVertEnd
    : -1;
  if (applyTorsoEnvelope) {
    const optClear = Number.isFinite(options?.minClearance) ? options.minClearance : 0;
    const optShoulderClear = Number.isFinite(options?.minShoulderClearance) ? options.minShoulderClearance : null;
    const cz = bodyEnv.envCzRef;
    for (let vi = 0; vi < pos.count; vi++) {
      if (isArmFlag[vi]) continue;
      if (deformWeightAttr && deformWeightAttr.getX(vi) < 0.5) continue;
      const mx = pos.getX(vi);
      const my = pos.getY(vi);
      const mz = pos.getZ(vi);
      const neckFade = 1 - smoothstep(bodyEnv.yShoulderMorphed + 0.025, bodyEnv.yShoulderMorphed + 0.065, my);
      if (neckFade <= 0.01) continue;

      const dz = mz - cz;
      const r = Math.hypot(mx, dz);
      if (r < 1e-4) continue;

      const theta = Math.atan2(mx, dz);
      const skinR = samplePolarGrid(bodyEnv.envMaxR, my, theta, ENV_Y_STEP, ENV_NY, ENV_NA, true);
      if (skinR <= 0.02) continue;

      const shoulderBandW = smoothstep(bodyEnv.yShoulderMorphed - 0.08, bodyEnv.yShoulderMorphed, my);
      const effOptClear = optShoulderClear !== null
        ? optClear * (1 - shoulderBandW) + optShoulderClear * shoulderBandW
        : optClear;
      const baseShoulderSkinClear = geometry.userData?.isInnerLayer
        ? 0.0025
        : (optShoulderClear !== null ? 0.0030 : 0.012);

      let baseClear = geometry.userData?.isNecktieOverlay
        ? (geometry.userData?.isInnerLayer ? 0.011 : 0.024)
        : (my < bodyEnv.yCrotchMorphed ? 0.014 : baseShoulderSkinClear);
      if (isTuckedTop) {
        const yWaistBandTop = bodyEnv.yHipCrestMorphed + 0.145;
        if (my < yWaistBandTop) {
          const tuckCapR = skinR + 0.0045;
          if (r > tuckCapR) {
            const scale = tuckCapR / r;
            pos.setXYZ(vi, mx * scale, my, cz + dz * scale);
          }
          continue;
        }
        const tuckFade = smoothstep(bodyEnv.yHipCrestMorphed + 0.11, bodyEnv.yHipCrestMorphed + 0.18, my);
        baseClear = 0.0045 * tuckFade;
      }
      const collarOverlayBoost = (vi >= collarVertStart && !geometry.userData?.isInnerLayer) ? 0.0052 : 0;
      // Guarantee folded posterior hood vertices always clear the morphed torso/back shell
      // uniformly across their entire width — including pulled-out hoods layered over jackets/coats.
      const isFoldedHoodVert = isFoldedHoodGeo && vi >= hoodVertStart && vi < hoodVertEnd;
      const foldedHoodBoost = isFoldedHoodVert
        ? (geometry.userData?.pullHoodOverOuterwear ? 0.036 : (!geometry.userData?.isInnerLayer ? 0.018 : 0))
        : 0;
      const reqR = skinR + Math.max(baseClear, effOptClear) + collarOverlayBoost + foldedHoodBoost;
      // On sleeved garments, the sleeve shell itself covers the lateral deltoid/armscye portal;
      // damp the torso-only Pass B radial push across that portal so the torso side wall never
      // balloons outward past the sleeve seam to create a vertical shoulder-seam bump.
      let envPushWeight = neckFade;
      if (hasExplicitArmRange && includeArms && !isFoldedHoodVert) {
        const armscyeSideMask =
          smoothstep(0.66, 0.90, Math.abs(Math.sin(theta))) *
          smoothstep(bodyEnv.yShoulderMorphed - 0.14, bodyEnv.yShoulderMorphed - 0.07, my) *
          (1 - smoothstep(bodyEnv.yShoulderMorphed - 0.005, bodyEnv.yShoulderMorphed + 0.022, my));
        envPushWeight *= (1 - armscyeSideMask);
      }
      if (r < reqR && envPushWeight > 1e-4) {
        const nextR = r + (reqR - r) * envPushWeight;
        const scale = nextR / r;
        pos.setXYZ(vi, mx * scale, my, cz + dz * scale);
      }
    }
  }

  // ── Pass B2: Bifurcated Lower-Body Envelope Clearance (Trousers & Shorts) ──
  // Guarantees zero pelvis, glute, hip, thigh, knee, or calf skin poke-through across every
  // morph state while preserving the avatar's un-shrunk, full pelvis/leg anatomy.
  const applyLowerEnvelope = Boolean(
    exactLowerBody &&
    bodyEnv &&
    !options?.rigidAnchor &&
    baseMaxY >= 0.48 &&
    baseYSpan > 0.16
  );
  if (applyLowerEnvelope) {
    const optClear = Number.isFinite(options?.minClearance) ? options.minClearance : 0;
    const lowerClear = Math.max(0.0085, optClear);
    const cz = bodyEnv.envCzRef;
    const yCrotch = bodyEnv.yCrotchMorphed;
    const basePosAttr = geometry.attributes.position;
    for (let vi = 0; vi < pos.count; vi++) {
      if (isArmFlag[vi]) continue;
      if (deformWeightAttr && deformWeightAttr.getX(vi) < 0.5) continue;
      const mx = pos.getX(vi);
      const my = pos.getY(vi);
      const mz = pos.getZ(vi);

      if (my >= yCrotch - 0.010) {
        // Keep interior leg-overlap tuck rings untouched, while protecting anterior fly & posterior glute seam
        const inOverlapCore = my <= yCrotch + 0.050 && Math.abs(mx) < 0.055 && Math.abs(mz - cz) < 0.055;
        if (inOverlapCore) continue;
        const dz = mz - cz;
        const r = Math.hypot(mx, dz);
        if (r < 0.02) continue;
        const theta = Math.atan2(mx, dz);
        const skinR = samplePolarGrid(bodyEnv.envMaxR, my, theta, ENV_Y_STEP, ENV_NY, ENV_NA, true);
        if (skinR <= 0.03) continue;
        const reqR = skinR + lowerClear;
        if (r < reqR) {
          const scale = reqR / r;
          pos.setXYZ(vi, mx * scale, my, cz + dz * scale);
        }
      } else {
        // Bifurcated left/right leg tubes below crotch: protect posterior glute/crotch seam against envMaxR
        if (my >= yCrotch - 0.055 && Math.abs(mx) < 0.060) {
          const dz = mz - cz;
          const r = Math.hypot(mx, dz);
          if (r >= 0.025 && (mz < cz - 0.025 || mz > cz + 0.035)) {
            const theta = Math.atan2(mx, dz);
            const skinR = samplePolarGrid(bodyEnv.envMaxR, my, theta, ENV_Y_STEP, ENV_NY, ENV_NA, true);
            const reqR = skinR + lowerClear;
            if (skinR > 0.03 && r < reqR) {
              const scale = reqR / r;
              pos.setXYZ(vi, mx * scale, my, cz + dz * scale);
            }
          }
        }
        const curX = pos.getX(vi);
        const curZ = pos.getZ(vi);
        const origX = basePosAttr.getX(vi);
        const lCxAbs = sample1DTable(bodyEnv.legCxTable, my, ENV_Y_STEP, ENV_NY);
        const lCz = sample1DTable(bodyEnv.legCzTable, my, ENV_Y_STEP, ENV_NY);
        const isLeft = Math.abs(origX) > 1e-4 ? origX < 0 : curX < 0;
        const lCx = isLeft ? -lCxAbs : lCxAbs;
        const dx = curX - lCx;
        const dz = curZ - lCz;
        const rLeg = Math.hypot(dx, dz);
        if (rLeg < 0.012) continue;
        const theta = Math.atan2(dx, dz);
        const legGrid = isLeft ? bodyEnv.leftLegMaxR : bodyEnv.rightLegMaxR;
        const skinR = samplePolarGrid(legGrid, my, theta, ENV_Y_STEP, ENV_NY, ENV_NA, true);
        if (skinR <= 0.015) continue;
        const reqR = skinR + lowerClear;
        if (rLeg < reqR) {
          const scale = reqR / rLeg;
          pos.setXYZ(vi, lCx + dx * scale, my, lCz + dz * scale);
        }
      }
    }
  }

  // ── Pass C: Monotonic Gravity Drape Below Waist/Hip Crest ──
  // Prevents hanging garments (Sherwanis, Kurtas, straight dresses, robes, coats, A-line skirts)
  // from pinching inward or forming a horizontal shelf beneath the belly, hips, or buttocks.
  // Sweeps vertically WITHIN each angular sector (never interpolating across empty arcs) so
  // front belly or side widths can never bleed onto the back.
  const silhouetteShape = geometry.userData?.silhouetteShape || 'straight';
  const isUntuckedTop = Boolean(
    !geometry.userData?.isTucked &&
    !geometry.userData?.isInnerLayer &&
    !geometry.userData?.isSlimFit &&
    !geometry.userData?.isStrapless &&
    !geometry.userData?.isSweetheart &&
    baseMinY >= (isMaleField ? 0.84 : 0.80) &&
    baseMinY <= (isMaleField ? 1.00 : 0.96) &&
    baseMaxY > (isMaleField ? 1.38 : 1.32)
  );
  const applyGravityDrape = Boolean(
    applyTorsoEnvelope &&
    silhouetteShape !== 'mermaid' &&
    ((baseMinY < (isMaleField ? 0.84 : 0.80) && baseMaxY > (isMaleField ? 0.96 : 0.92)) || isUntuckedTop)
  );
  if (applyGravityDrape) {
    const isPencil = silhouetteShape === 'pencil';
    const czAnchor = bodyEnv.envCzRef;
    const yCrestTop = isUntuckedTop ? (isMaleField ? 1.22 : 1.18) : (bodyEnv.yHipCrestMorphed + 0.18);
    const DRAPE_NA = 36; // 10° angular sectors so every 40-col ring populates every sector

    let morphedMinY = Infinity;
    for (let vi = 0; vi < pos.count; vi++) {
      if (isArmFlag[vi]) continue;
      const my = pos.getY(vi);
      if (my < morphedMinY) morphedMinY = my;
    }

    const topBin = Math.min(ENV_NY - 1, Math.ceil(yCrestTop / ENV_Y_STEP));
    const botBin = Math.max(0, Math.floor(morphedMinY / ENV_Y_STEP));
    if (topBin > botBin) {
      const sectorPts = Array.from({ length: DRAPE_NA }, () => []);
      for (let vi = 0; vi < pos.count; vi++) {
        if (isArmFlag[vi]) continue;
        if (deformWeightAttr && deformWeightAttr.getX(vi) < 0.5) continue;
        const my = pos.getY(vi);
        if (my > yCrestTop + 0.06) continue;
        const mx = pos.getX(vi);
        const dz = pos.getZ(vi) - czAnchor;
        const r = Math.hypot(mx, dz);
        if (r < 1e-4) continue;
        const theta = Math.atan2(mx, dz);
        let aBin = Math.floor(((theta + Math.PI) / (2 * Math.PI)) * DRAPE_NA);
        aBin = ((aBin % DRAPE_NA) + DRAPE_NA) % DRAPE_NA;
        sectorPts[aBin].push([my, r]);
      }

      const maxSlopeByAngle = new Float32Array(DRAPE_NA);
      for (let a = 0; a < DRAPE_NA; a++) {
        const theta = -Math.PI + ((a + 0.5) / DRAPE_NA) * 2 * Math.PI;
        const cosT = Math.cos(theta);
        if (isPencil) {
          maxSlopeByAngle[a] = 0.15;
        } else if (isUntuckedTop) {
          maxSlopeByAngle[a] = cosT <= 0 ? (0.045 * (1 + cosT) + 0.025) : (0.14 * cosT + 0.045 * (1 - cosT));
        } else if (cosT <= 0) {
          // Sides (cosT = 0): strict vertical plumb line (0.00); back (cosT = -1): max 2.5mm per 10cm
          maxSlopeByAngle[a] = 0.025 * (-cosT);
        } else {
          // Front belly (cosT = +1): smooth natural drape (max 14mm per 10cm, zero shelf)
          maxSlopeByAngle[a] = 0.14 * cosT;
        }
      }

      const drapeFloor = new Float32Array(ENV_NY * DRAPE_NA);
      const hasSector = new Uint8Array(DRAPE_NA);

      for (let a = 0; a < DRAPE_NA; a++) {
        const pts = sectorPts[a];
        if (pts.length === 0) continue;
        hasSector[a] = 1;
        // Sort descending by height y within this single angular sector
        pts.sort((p1, p2) => p2[0] - p1[0]);

        // Sample sector's raw radius profile on ENV_Y_STEP grid via 1D vertical interpolation
        const slope = maxSlopeByAngle[a];
        let carried = 0;
        let ptr = 0;
        for (let yBin = topBin; yBin >= botBin; yBin--) {
          const ySample = (yBin + 0.5) * ENV_Y_STEP;
          while (ptr < pts.length - 1 && pts[ptr + 1][0] >= ySample) {
            ptr++;
          }
          let rawR;
          if (ySample >= pts[0][0]) {
            rawR = pts[0][1];
          } else if (ySample <= pts[pts.length - 1][0]) {
            rawR = pts[pts.length - 1][1];
          } else {
            const pHi = pts[ptr];
            const pLo = pts[Math.min(pts.length - 1, ptr + 1)];
            const span = Math.max(1e-5, pHi[0] - pLo[0]);
            const t = Math.max(0, Math.min(1, (pHi[0] - ySample) / span));
            rawR = pHi[1] * (1 - t) + pLo[1] * t;
          }
          if (yBin === topBin) {
            carried = rawR;
          } else {
            carried = Math.max(rawR, carried - ENV_Y_STEP * slope);
          }
          drapeFloor[yBin * DRAPE_NA + a] = carried;
        }
      }

      // Fill any unpopulated angular sector strictly from its immediate populated neighbors
      for (let a = 0; a < DRAPE_NA; a++) {
        if (hasSector[a]) continue;
        let left = (a - 1 + DRAPE_NA) % DRAPE_NA;
        let right = (a + 1) % DRAPE_NA;
        let dL = 1;
        let dR = 1;
        while (!hasSector[left] && dL < DRAPE_NA) { left = (left - 1 + DRAPE_NA) % DRAPE_NA; dL++; }
        while (!hasSector[right] && dR < DRAPE_NA) { right = (right + 1) % DRAPE_NA; dR++; }
        if (hasSector[left] && hasSector[right]) {
          const t = dL / (dL + dR);
          for (let yBin = botBin; yBin <= topBin; yBin++) {
            drapeFloor[yBin * DRAPE_NA + a] =
              drapeFloor[yBin * DRAPE_NA + left] * (1 - t) +
              drapeFloor[yBin * DRAPE_NA + right] * t;
          }
        }
      }

      // Gentle circular angular smoothing so neighboring sectors transition smoothly
      const smoothFloor = new Float32Array(drapeFloor);
      for (let yBin = botBin; yBin <= topBin; yBin++) {
        const rowOff = yBin * DRAPE_NA;
        for (let a = 0; a < DRAPE_NA; a++) {
          const rL = drapeFloor[rowOff + ((a - 1 + DRAPE_NA) % DRAPE_NA)];
          const rC = drapeFloor[rowOff + a];
          const rR = drapeFloor[rowOff + ((a + 1) % DRAPE_NA)];
          smoothFloor[rowOff + a] = Math.max(rC, rL * 0.15 + rC * 0.70 + rR * 0.15);
        }
      }

      // Apply gravity drape envelope to all non-arm torso/skirt/side-flank vertices below yCrestTop
      for (let vi = 0; vi < pos.count; vi++) {
        if (isArmFlag[vi]) continue;
        if (deformWeightAttr && deformWeightAttr.getX(vi) < 0.5) continue;
        const my = pos.getY(vi);
        if (my >= yCrestTop) continue;
        const fade = 1 - smoothstep(yCrestTop - 0.04, yCrestTop, my);
        if (fade <= 0.01) continue;
        const mx = pos.getX(vi);
        const dz = pos.getZ(vi) - czAnchor;
        const r = Math.hypot(mx, dz);
        if (r < 1e-4) continue;
        const theta = Math.atan2(mx, dz);
        const targetR = samplePolarGrid(smoothFloor, my, theta, ENV_Y_STEP, ENV_NY, DRAPE_NA, false);
        if (r < targetR) {
          const nextR = r + (targetR - r) * fade;
          const scale = nextR / r;
          pos.setXYZ(vi, mx * scale, my, czAnchor + dz * scale);
        }
      }
    }
  }

  // Keep women's thin shoulder straps razor-straight in X after per-vertex morph displacement:
  // shoulder/clavicle morph pushes act unevenly across the ribbon edges and bend them into an S-curve.
  // Applying each strap's mean X-center and uniform `±thinHalfW` width preserves morph tracking
  // while guaranteeing straight ribbons (strictly skipped for male clothing).
  const thinStrapRanges = !isMaleField ? geometry.userData?.thinStrapVertRanges : null;
  if (Array.isArray(thinStrapRanges) && thinStrapRanges.length > 0) {
    for (const rng of thinStrapRanges) {
      const start = Math.max(0, rng.start | 0);
      const end = Math.min(pos.count, rng.end | 0);
      if (end - start < 4 || ((end - start) & 1) !== 0) continue;
      const sign = rng.sign >= 0 ? 1 : -1;
      const halfW = Number.isFinite(rng.thinHalfW) ? rng.thinHalfW : 0.010;
      let sumAbsX = 0;
      let cnt = 0;
      for (let vi = start; vi < end; vi++) {
        sumAbsX += Math.abs(pos.getX(vi));
        cnt++;
      }
      if (cnt === 0) continue;
      const meanAbsX = sumAbsX / cnt;
      const innerX = sign * Math.max(0.050, meanAbsX - halfW);
      const outerX = sign * (meanAbsX + halfW);
      for (let vi = start; vi < end; vi += 2) {
        const yAvg = 0.5 * (pos.getY(vi) + pos.getY(vi + 1));
        const zAvg = 0.5 * (pos.getZ(vi) + pos.getZ(vi + 1));
        // Keep a slight slope drop from inner->outer edge (matching the shoulder ridge)
        const dySlope = Math.min(0.008, Math.max(-0.008, pos.getY(vi + 1) - pos.getY(vi)));
        pos.setXYZ(vi, innerX, yAvg - 0.5 * dySlope, zAvg);
        pos.setXYZ(vi + 1, outerX, yAvg + 0.5 * dySlope, zAvg);
      }
    }
  }

  pos.needsUpdate = true;
  out.computeVertexNormals();
  // Weld split-UV seam normals across all non-sleeve torso/side-flank vertices (Group 0/1/2)
  weldCoincidentNormals(out, isArmFlag);
  if (armscyeMeta) {
    blendSleeveArmscyeNormals(out, armscyeMeta.torsoVertCount, {
      isMale: armscyeMeta.isMale,
      shoulderAcromionRx: armscyeMeta.shoulderAcromionRx,
      yShoulder: armscyeMeta.yShoulder,
      endVertCount: armscyeMeta.sleeveEndVertCount,
    });
    syncPostSleeveSideNormals(out, armscyeMeta.torsoVertCount, armscyeMeta.sleeveEndVertCount);
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}
