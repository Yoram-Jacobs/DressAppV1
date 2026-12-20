/**
 * Parametric watertight 3D jewelry and neckwear geometry builders (React-free).
 *
 * All builders operate in the avatar's canonical un-morphed metric coordinate space:
 *  - +Y up, feet at y ≈ 0, head crown at y ≈ 1.788 (M) / 1.687 (F)
 *  - +Z anterior (facing viewer), -Z posterior
 *  - +X avatar's anatomical LEFT, -X avatar's anatomical RIGHT
 *
 * Supported canonical subtypes:
 *  - 'bowtie'
 *  - 'scarf'
 *  - 'necklace'
 *  - 'choker'
 *  - 'earrings'
 *  - 'bracelet'
 *  - 'ring'
 */
import * as THREE from 'three';
import { getTorsoSlice } from './avatarAnatomyMath';
import { sampleAnatomicalNeckRing } from './garmentBuilder3D';
import { LAYER_COLLISION_OFFSETS } from './garmentClassifier';

export const JEWELRY_AND_NECKWEAR_SUBTYPES = Object.freeze([
  'bowtie',
  'scarf',
  'necklace',
  'choker',
  'earrings',
  'bracelet',
  'ring',
]);

const SUBTYPE_ALIASES = Object.freeze({
  bowtie: 'bowtie',
  bow_tie: 'bowtie',
  'bow-tie': 'bowtie',
  scarf: 'scarf',
  scarves: 'scarf',
  shawl: 'scarf',
  wrap: 'scarf',
  stole: 'scarf',
  pashmina: 'scarf',
  necklace: 'necklace',
  necklaces: 'necklace',
  pendant: 'necklace',
  chain: 'necklace',
  choker: 'choker',
  chokers: 'choker',
  collar_necklace: 'choker',
  earrings: 'earrings',
  earring: 'earrings',
  hoops: 'earrings',
  studs: 'earrings',
  bracelet: 'bracelet',
  bracelets: 'bracelet',
  bangle: 'bracelet',
  wristband: 'bracelet',
  ring: 'ring',
  rings: 'ring',
});

const RE_SCARF_TEXT =
  /(?:scarf|scarves|shawl|wrap|stole|pashmina|muffler|צעיף|שאל|מטפחת|وشاح|شال|écharpe|bufanda|schal|sciarpa|cachecol|шарф|围巾|マフラー|목도리)/iu;
const RE_BOWTIE_TEXT =
  /(?:bow[\s-]*tie|bowtie|פפיון|ربطة\s*عنق\s*فراشة|nœud\s*papillon|pajarita|fliege|papillon|бабочк|领结|蝶ネクタイ|나비\s*넥타이)/iu;
const RE_CHOKER_TEXT =
  /(?:choker|צ['׳]?וקר|קולר|شوكر|gargantilla|halsband|чокер|颈链|チョーカー|초커)/iu;
const RE_NECKLACE_TEXT =
  /(?:necklace|pendant|locket|medallion|שרשרת|תליון|عقد|قلادة|collier|collar|halskette|collana|colar|ожерелье|кулон|项链|ネックレス|목걸이)/iu;
const RE_PLAIN_CHAIN_TEXT = /(?:plain\s*chain|chain\s*only|no\s*pendant|ללא\s*תליון)/iu;
const RE_EARRINGS_TEXT =
  /(?:earrings?|hoops?|studs?|עגיל|עגילים|أقراط|حلق|boucles?\s*d['’]?oreilles?|pendientes?|ohrringe?|orecchini|brincos?|серьг|耳环|耳钉|ピアス|イヤリング|귀걸이)/iu;
const RE_HOOP_EARRING_TEXT = /(?:hoop|creole|créole|aro|חישוק|חישוקים|حلقة|フープ|링)/iu;
const RE_STUD_EARRING_TEXT = /(?:stud|button\s*earring|צמוד|צמודים|برغي)/iu;
const RE_BRACELET_TEXT =
  /(?:bracelets?|bangles?|armlet|wrist[\s-]*cuff|צמיד|צמידים|سوار|أساور|pulsera|armband|bracciale|pulseira|браслет|手链|手镯|ブレスレット|팔찌)/iu;
const RE_WATCH_TEXT =
  /(?:(?:^|[^\p{L}\p{N}])(?:smart[\s-]*watch|watch(?:es)?|timepiece)(?=$|[^\p{L}\p{N}])|שעון|ساعة|montre|reloj|uhr|orologio|relógio|часы|手表|腕時計|시계)/iu;
const RE_RING_TEXT =
  /(?:(?:^|[^\p{L}\p{N}])rings?(?=$|[^\p{L}\p{N}])|signet|solitaire|טבעת|טבעות|خاتم|خواتم|bague|anillo|anello|anel|кольц|戒指|指环|指輪|반지)/iu;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

function normalizeToken(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

/**
 * Resolves a rawSlot + opts pair to one of the 7 canonical jewelry/neckwear subtypes,
 * or null if the slot belongs to another accessory type (watch, belt, bag, glasses, headwear, plain necktie).
 */
export function normalizeAccessorySubtype(rawSlot, opts = {}) {
  const explicit = normalizeToken(opts?.subtype);
  if (explicit && SUBTYPE_ALIASES[explicit]) {
    return SUBTYPE_ALIASES[explicit];
  }

  const slot = normalizeToken(rawSlot);
  if (slot && SUBTYPE_ALIASES[slot]) {
    return SUBTYPE_ALIASES[slot];
  }

  const text = String(opts?.garmentText || '');
  if (slot === 'necktie') {
    if (RE_BOWTIE_TEXT.test(text)) return 'bowtie';
    if (RE_SCARF_TEXT.test(text)) return 'scarf';
    if (RE_CHOKER_TEXT.test(text)) return 'choker';
    if (RE_NECKLACE_TEXT.test(text)) return 'necklace';
    return null;
  }

  if (slot === 'watch') {
    if (RE_BRACELET_TEXT.test(text) && !RE_WATCH_TEXT.test(text)) return 'bracelet';
    return null;
  }

  if (slot === 'jewelry' || slot === 'neckwear' || slot === 'accessory' || slot === 'accessories') {
    if (RE_BOWTIE_TEXT.test(text)) return 'bowtie';
    if (RE_SCARF_TEXT.test(text)) return 'scarf';
    if (RE_CHOKER_TEXT.test(text)) return 'choker';
    if (RE_EARRINGS_TEXT.test(text)) return 'earrings';
    if (RE_BRACELET_TEXT.test(text)) return 'bracelet';
    if (RE_RING_TEXT.test(text)) return 'ring';
    if (RE_NECKLACE_TEXT.test(text)) return 'necklace';
  }

  return null;
}

function normalizeSide(side, defaultSide = 'left') {
  const s = normalizeToken(side);
  if (s === 'left' || s === 'right' || s === 'both') return s;
  return defaultSide;
}

function sideSignsFor(side) {
  if (side === 'both') return [1, -1]; // +X anatomical left, -X anatomical right
  return [side === 'right' ? -1 : 1];
}

function vSub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vAdd(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function vScale(a, s) {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function vDot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function vNorm(a, fallback = [0, 1, 0]) {
  const len = Math.hypot(a[0], a[1], a[2]);
  if (len < 1e-8) return fallback;
  return [a[0] / len, a[1] / len, a[2] / len];
}

function createMeshBuilder() {
  return {
    verts: [],
    uvs: [],
    indices: [],
    deformWeights: [],
  };
}

function pushVertex(ctx, x, y, z, u, v, deformWeight) {
  const idx = ctx.verts.length / 3;
  ctx.verts.push(x, y, z);
  ctx.uvs.push(u, v);
  ctx.deformWeights.push(deformWeight);
  return idx;
}

function finalizeGeometry(ctx, userData = {}) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(ctx.verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(ctx.uvs, 2));
  geo.setAttribute('deformWeight', new THREE.Float32BufferAttribute(ctx.deformWeights, 1));
  geo.setIndex(ctx.indices);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = { ...geo.userData, ...userData };
  return geo;
}

/**
 * Computes a stable orthonormal frame (n1, n2) perpendicular to unit axis `u`.
 */
function buildFrameFromAxis(axis, ref = [0, 0, 1]) {
  const u = vNorm(axis, [0, -1, 0]);
  let d = vSub(ref, vScale(u, vDot(ref, u)));
  if (Math.hypot(d[0], d[1], d[2]) < 1e-5) {
    const alt = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    d = vSub(alt, vScale(u, vDot(alt, u)));
  }
  const n1 = vNorm(d, [0, 0, 1]);
  const n2 = vNorm(vCross(u, n1), [1, 0, 0]);
  return { u, n1, n2 };
}

/**
 * Appends a watertight closed 360° swept tube/band along a closed loop of points.
 * `profileFn(stationIdx, theta, uNorm)` returns `[offsetAlongB, offsetAlongN]`, where
 * `b` is radial-outward normal (or projected ref) and `n = normalize(cross(tangent, b))`.
 */
function appendClosedLoopTube(
  ctx,
  {
    points,
    radialNormals,
    radialSegments = 12,
    profileFn,
    deformWeight = 1.0,
    uRange = [0, 1],
    vRange = [0, 1],
  }
) {
  const nLoop = points.length;
  const nSeg = radialSegments;
  const stride = nSeg + 1;
  const baseIdx = ctx.verts.length / 3;

  for (let i = 0; i <= nLoop; i++) {
    const ii = i % nLoop;
    const pPrev = points[(ii - 1 + nLoop) % nLoop];
    const pNext = points[(ii + 1) % nLoop];
    const p = points[ii];
    const tan = vNorm(vSub(pNext, pPrev), [1, 0, 0]);

    const rawN = radialNormals ? radialNormals[ii] : [0, 1, 0];
    let b = vSub(rawN, vScale(tan, vDot(rawN, tan)));
    if (Math.hypot(b[0], b[1], b[2]) < 1e-5) {
      const alt = Math.abs(tan[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
      b = vSub(alt, vScale(tan, vDot(alt, tan)));
    }
    b = vNorm(b, [0, 0, 1]);
    const n = vNorm(vCross(tan, b), [0, 1, 0]);

    const uNorm = i / nLoop;
    const u = uRange[0] + (uRange[1] - uRange[0]) * uNorm;
    for (let j = 0; j <= nSeg; j++) {
      const vNormCoord = j / nSeg;
      const phi = vNormCoord * Math.PI * 2;
      const [db, dn] = profileFn(ii, phi, uNorm);
      const px = p[0] + b[0] * db + n[0] * dn;
      const py = p[1] + b[1] * db + n[1] * dn;
      const pz = p[2] + b[2] * db + n[2] * dn;
      const v = vRange[0] + (vRange[1] - vRange[0]) * vNormCoord;
      pushVertex(ctx, px, py, pz, u, v, deformWeight);
    }
  }

  for (let i = 0; i < nLoop; i++) {
    for (let j = 0; j < nSeg; j++) {
      const a = baseIdx + i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      ctx.indices.push(a, b, c, b, d, c);
    }
  }
}

/**
 * Superellipse helper for sleek beveled bands / cushions.
 */
function superellipse(phi, rx, ry, power = 1.0) {
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  return [
    Math.sign(c) * Math.pow(Math.abs(c), power) * rx,
    Math.sign(s) * Math.pow(Math.abs(s), power) * ry,
  ];
}

/**
 * Appends a watertight capped lofted tube along an open spine with parallel-transport frames.
 */
function appendCappedLoft(
  ctx,
  {
    points,
    profileAt,
    radialSegments = 16,
    initialNormal = [0, 0, 1],
    deformWeight = 1.0,
    capStart = true,
    capEnd = true,
    uRange = [0, 1],
    vRange = [0, 1],
  }
) {
  const nSt = points.length;
  const nSeg = radialSegments;
  const stride = nSeg + 1;
  const baseIdx = ctx.verts.length / 3;

  let prevTan = vNorm(vSub(points[1], points[0]), [0, 1, 0]);
  let n1 = vSub(initialNormal, vScale(prevTan, vDot(initialNormal, prevTan)));
  if (Math.hypot(n1[0], n1[1], n1[2]) < 1e-5) {
    const alt = Math.abs(prevTan[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    n1 = vSub(alt, vScale(prevTan, vDot(alt, prevTan)));
  }
  n1 = vNorm(n1, [0, 0, 1]);

  const frameNormals = [];
  const frameBins = [];

  for (let i = 0; i < nSt; i++) {
    const pPrev = points[Math.max(0, i - 1)];
    const pNext = points[Math.min(nSt - 1, i + 1)];
    const tan = vNorm(vSub(pNext, pPrev), prevTan);
    // Project previous normal onto new tangent plane (minimizes twist)
    let proj = vSub(n1, vScale(tan, vDot(n1, tan)));
    if (Math.hypot(proj[0], proj[1], proj[2]) < 1e-5) {
      const alt = Math.abs(tan[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      proj = vSub(alt, vScale(tan, vDot(alt, tan)));
    }
    n1 = vNorm(proj, [0, 0, 1]);
    const n2 = vNorm(vCross(tan, n1), [1, 0, 0]);
    frameNormals.push(n1);
    frameBins.push(n2);
    prevTan = tan;

    const uNorm = nSt > 1 ? i / (nSt - 1) : 0;
    const u = uRange[0] + (uRange[1] - uRange[0]) * uNorm;
    for (let j = 0; j <= nSeg; j++) {
      const vNormCoord = j / nSeg;
      const phi = vNormCoord * Math.PI * 2;
      const [d1, d2] = profileAt(i, uNorm, phi);
      const px = points[i][0] + n1[0] * d1 + n2[0] * d2;
      const py = points[i][1] + n1[1] * d1 + n2[1] * d2;
      const pz = points[i][2] + n1[2] * d1 + n2[2] * d2;
      const v = vRange[0] + (vRange[1] - vRange[0]) * vNormCoord;
      pushVertex(ctx, px, py, pz, u, v, deformWeight);
    }
  }

  for (let i = 0; i < nSt - 1; i++) {
    for (let j = 0; j < nSeg; j++) {
      const a = baseIdx + i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      ctx.indices.push(a, b, c, b, d, c);
    }
  }

  if (capStart) {
    const p0 = points[0];
    const center = pushVertex(ctx, p0[0], p0[1], p0[2], uRange[0], (vRange[0] + vRange[1]) * 0.5, deformWeight);
    for (let j = 0; j < nSeg; j++) {
      ctx.indices.push(center, baseIdx + j + 1, baseIdx + j);
    }
  }

  if (capEnd) {
    const last = nSt - 1;
    const pEnd = points[last];
    const ringStart = baseIdx + last * stride;
    const center = pushVertex(ctx, pEnd[0], pEnd[1], pEnd[2], uRange[1], (vRange[0] + vRange[1]) * 0.5, deformWeight);
    for (let j = 0; j < nSeg; j++) {
      ctx.indices.push(center, ringStart + j, ringStart + j + 1);
    }
  }

  return { frameNormals, frameBins };
}

/**
 * Appends a watertight closed thick cloth ribbon (front + back + left/right walls + top/bottom caps).
 */
function appendSolidRibbon(
  ctx,
  {
    stations, // [{ center: [x,y,z], right: [x,y,z], normal: [x,y,z], halfWidth, halfThick }]
    nx = 6,
    deformWeight = 1.0,
    uRange = [0, 1],
    vRange = [0, 1],
  }
) {
  const nY = stations.length;
  // Cross-section perimeter loop around each station: 2*(nx+1) vertices ordered CCW around station
  const perim = [];
  // Front surface left -> right (offset +normal)
  for (let j = 0; j <= nx; j++) {
    const t = (j / nx) * 2 - 1; // -1..+1
    perim.push({ t, side: 1, edgeFactor: Math.sin((j / nx) * Math.PI) });
  }
  // Back surface right -> left (offset -normal)
  for (let j = nx; j >= 0; j--) {
    const t = (j / nx) * 2 - 1; // +1..-1
    perim.push({ t, side: -1, edgeFactor: Math.sin((j / nx) * Math.PI) });
  }
  const nP = perim.length;
  const stride = nP + 1;
  const baseIdx = ctx.verts.length / 3;

  for (let i = 0; i < nY; i++) {
    const st = stations[i];
    const vNorm = nY > 1 ? i / (nY - 1) : 0;
    const vCoord = vRange[1] - (vRange[1] - vRange[0]) * vNorm;
    for (let k = 0; k <= nP; k++) {
      const pInfo = perim[k % nP];
      const bevel = 0.55 + 0.45 * Math.pow(Math.max(0, pInfo.edgeFactor), 0.55);
      const wOff = pInfo.t * st.halfWidth;
      const nOff = pInfo.side * st.halfThick * bevel;
      const px = st.center[0] + st.right[0] * wOff + st.normal[0] * nOff;
      const py = st.center[1] + st.right[1] * wOff + st.normal[1] * nOff;
      const pz = st.center[2] + st.right[2] * wOff + st.normal[2] * nOff;
      const uNorm = k <= nx ? k / nx : 1 - (k - nx - 1) / nx;
      const uCoord = uRange[0] + (uRange[1] - uRange[0]) * clamp(uNorm, 0, 1);
      pushVertex(ctx, px, py, pz, uCoord, vCoord, deformWeight);
    }
  }

  for (let i = 0; i < nY - 1; i++) {
    for (let k = 0; k < nP; k++) {
      const a = baseIdx + i * stride + k;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      ctx.indices.push(a, c, b, b, c, d);
    }
  }

  // Top cap
  const topSt = stations[0];
  const topC = pushVertex(
    ctx,
    topSt.center[0],
    topSt.center[1],
    topSt.center[2],
    (uRange[0] + uRange[1]) * 0.5,
    vRange[1],
    deformWeight
  );
  for (let k = 0; k < nP; k++) {
    ctx.indices.push(topC, baseIdx + k, baseIdx + k + 1);
  }

  // Bottom cap
  const botSt = stations[nY - 1];
  const botRing = baseIdx + (nY - 1) * stride;
  const botC = pushVertex(
    ctx,
    botSt.center[0],
    botSt.center[1],
    botSt.center[2],
    (uRange[0] + uRange[1]) * 0.5,
    vRange[0],
    deformWeight
  );
  for (let k = 0; k < nP; k++) {
    ctx.indices.push(botC, botRing + k + 1, botRing + k);
  }
}

/**
 * Samples a closed neck-to-chest 3D curve point + outward radial normal for neckwear.
 */
function sampleNeckPoint(y, theta, isMale, clearance) {
  const pt = sampleAnatomicalNeckRing(y, theta, isMale, clearance);
  const pos = [pt.x, pt.y, pt.z];
  const normal = vNorm([Math.sin(theta), 0, Math.cos(theta)], [0, 0, 1]);
  return { pos, normal, pt };
}

/**
 * Samples the anatomical ear anchor measured from the avatar GLBs (matches glasses temple stations).
 */
function getEarAnchor(isMale, sideSign) {
  if (isMale) {
    return {
      lobe: [sideSign * 0.077, 1.632, 0.006],
      outDir: [sideSign, 0, 0.06],
    };
  }
  return {
    lobe: [sideSign * 0.074, 1.536, 0.024],
    outDir: [sideSign, 0, 0.08],
  };
}

/**
 * Samples the anatomical distal wrist anchor & orthonormal frame measured from avatar GLBs
 * (aligned with `watch` in anatomicalGarmentGeometry.js and `getAnatomicalHandSpec` in gloveBuilder3D.js).
 */
function getWristFrame(isMale, sideSign) {
  const cx = sideSign * (isMale ? 0.424 : 0.371);
  const cy = isMale ? 1.036 : 0.958;
  const cz = isMale ? 0.018 : 0.010;
  const axis = isMale
    ? [sideSign * 0.434, -0.899, 0.062]
    : [sideSign * 0.422, -0.906, 0.047];
  const frame = buildFrameFromAxis(axis, [0, 0, 1]);
  return {
    center: [cx, cy, cz],
    r1: isMale ? 0.0385 : 0.0330, // anterior-posterior radius
    r2: isMale ? 0.0410 : 0.0355, // lateral-medial radius
    ...frame,
  };
}

/**
 * Samples the exact proximal phalanx of the ring finger (`fingers[1]`) from avatar GLB measurements
 * (`gloveBuilder3D.js` getAnatomicalHandSpec).
 */
function getRingFingerFrame(isMale, sideSign) {
  const t = 0.38;
  const p0 = isMale
    ? [sideSign * 0.486, 0.908, 0.030]
    : [sideSign * 0.443, 0.834, 0.011];
  const p1 = isMale
    ? [sideSign * 0.488, 0.876, 0.030]
    : [sideSign * 0.448, 0.802, 0.011];
  const center = [
    p0[0] + (p1[0] - p0[0]) * t,
    p0[1] + (p1[1] - p0[1]) * t,
    p0[2] + (p1[2] - p0[2]) * t,
  ];
  const axis = vSub(p1, p0);
  // Orient outward normal along the dorsal back of the hand (+X for left hand, -X for right hand)
  const frame = buildFrameFromAxis(axis, [sideSign, 0, 0]);
  const rDorsal = (isMale ? 0.0148 + (0.0118 - 0.0148) * t : 0.0128 + (0.0102 - 0.0128) * t) + (isMale ? 0.0018 : 0.0016);
  const rLateral = (isMale ? 0.0114 + (0.0098 - 0.0114) * t : 0.0100 + (0.0084 - 0.0100) * t) + (isMale ? 0.0018 : 0.0016);
  return {
    center,
    rDorsal,
    rLateral,
    ...frame,
  };
}

/**
 * 1. BOWTIE — watertight collar band + pleated center knot + symmetric flared winged loops.
 */
function buildBowtieGeometry(ctx, opts) {
  const { isMale = false, hasTop = false, hasCollaredTop = false, hasOuterwear = false, collarOpen = false } = opts;
  const nestUnderCollar = hasCollaredTop || (hasTop && !collarOpen);
  const knotY = isMale ? 1.498 : 1.432;
  const bandClear = nestUnderCollar ? 0.0024 : 0.0042;
  const bandHalfH = isMale ? 0.0055 : 0.0050;
  const bandHalfT = 0.0019;

  // Collar band closed loop hugging anatomical neck
  const nCollar = 44;
  const collarPts = [];
  const collarNormals = [];
  for (let i = 0; i < nCollar; i++) {
    const theta = (i / nCollar) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const backRatio = 1 - smoothstep(-0.35, 0.75, cosT);
    const backY = hasOuterwear
      ? (isMale ? 1.522 : 1.436)
      : (isMale ? 1.535 : 1.445);
    const y = backY * backRatio + knotY * (1 - backRatio);
    const { pos, normal, pt } = sampleNeckPoint(y, theta, isMale, bandClear);
    const maxRx = isMale ? 0.068 : 0.053;
    if (nestUnderCollar && Math.abs(pos[0]) > maxRx * Math.abs(Math.sin(theta)) + 1e-6) {
      pos[0] = Math.min(pt.rx, maxRx) * Math.sin(theta);
    }
    collarPts.push(pos);
    collarNormals.push(normal);
  }
  appendClosedLoopTube(ctx, {
    points: collarPts,
    radialNormals: collarNormals,
    radialSegments: 8,
    profileFn: (_i, phi) => superellipse(phi, bandHalfT, bandHalfH, 0.55),
    deformWeight: 1.0,
    uRange: [0.05, 0.95],
    vRange: [0.05, 0.25],
  });

  // Compute front anchor right at the throat hollow
  const frontNeck = sampleAnatomicalNeckRing(knotY, 0, isMale, bandClear + (nestUnderCollar ? 0.004 : 0.003));
  const bowFrontZ = frontNeck.z + (isMale ? 0.011 : 0.010);

  // Center pleated knot (watertight rounded cushion)
  const knotHalfH = isMale ? 0.0115 : 0.0102;
  const knotPts = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const y = knotY + knotHalfH * (1 - 2 * t);
    knotPts.push([0, y, bowFrontZ + Math.sin(t * Math.PI) * 0.0025]);
  }
  appendCappedLoft(ctx, {
    points: knotPts,
    radialSegments: 14,
    initialNormal: [0, 0, 1],
    deformWeight: 1.0,
    uRange: [0.42, 0.58],
    vRange: [0.35, 0.85],
    profileAt: (_i, uNorm, phi) => {
      const pinch = 0.82 + 0.26 * Math.sin(uNorm * Math.PI);
      const rx = (isMale ? 0.0105 : 0.0092) * pinch;
      const rz = (isMale ? 0.0125 : 0.0110) * pinch;
      return superellipse(phi, rz, rx, 0.65);
    },
  });

  // Left & Right symmetric flared butterfly wing loops
  const wingLen = isMale ? 0.056 : 0.049;
  const maxWingH = isMale ? 0.027 : 0.024;
  for (const sideSign of [1, -1]) {
    const nW = 10;
    const wingPts = [];
    for (let i = 0; i <= nW; i++) {
      const t = i / nW;
      const x = sideSign * (0.006 + t * (wingLen - 0.006));
      // Hug slightly backward around throat curvature as wings extend outward
      const curveZ = bowFrontZ - t * t * (isMale ? 0.013 : 0.012) + Math.sin(t * Math.PI) * 0.004;
      wingPts.push([x, knotY, curveZ]);
    }
    appendCappedLoft(ctx, {
      points: wingPts,
      radialSegments: 16,
      initialNormal: [0, 0, 1],
      deformWeight: 1.0,
      uRange: sideSign > 0 ? [0.54, 0.98] : [0.02, 0.46],
      vRange: [0.30, 0.92],
      profileAt: (_i, uNorm, phi) => {
        // Pinch tightly at knot, flare gracefully toward wing tip, then tuck cleanly closed
        const endTaper = uNorm > 0.86 ? Math.max(0.28, 1 - (uNorm - 0.86) / 0.14 * 0.72) : 1.0;
        const flare = (0.34 + 0.66 * Math.pow(uNorm, 0.65)) * endTaper;
        const halfH = maxWingH * flare;
        const halfT = (0.0045 + 0.0085 * Math.sin(Math.pow(uNorm, 0.7) * Math.PI)) * endTaper;
        // Subtle horizontal double-pleat crease on front face of the bow wing
        const cosP = Math.cos(phi);
        const pleat = cosP > 0.2 ? 1 - 0.18 * Math.exp(-Math.pow(Math.sin(phi), 2) / 0.08) * Math.sin(uNorm * Math.PI) : 1;
        return superellipse(phi, halfT * pleat, halfH, 0.68);
      },
    });
  }

  return {
    accessorySubtype: 'bowtie',
    isRigidAnchor: false,
  };
}

/**
 * 2. SCARF — watertight wrapped 360° neck cowl + staggered sculpted draped front hanging tails.
 */
function buildScarfGeometry(ctx, opts) {
  const {
    isMale = false,
    layerOffset = LAYER_COLLISION_OFFSETS.outer_accessory,
    dropLength = null,
    bandWidth = null,
    garmentText = '',
  } = opts;
  const isShawl = /(?:shawl|wrap|stole|pashmina|שאל|شال)/iu.test(garmentText);
  const scarfOffset = Math.max(LAYER_COLLISION_OFFSETS.outer_accessory, Number(layerOffset) || 0);
  const wrapCenterY = isMale ? 1.498 : 1.422;
  const wrapHalfH = bandWidth ? clamp(bandWidth * 0.5, 0.018, 0.060) : (isShawl ? 0.044 : (isMale ? 0.036 : 0.032));
  const wrapHalfT = isShawl ? 0.012 : 0.015;

  // 1. Thick watertight 360° sculpted neck loop with gentle layered cloth waves
  const nLoop = 52;
  const loopPts = [];
  const loopNormals = [];
  for (let i = 0; i < nLoop; i++) {
    const theta = (i / nLoop) * Math.PI * 2;
    const cosT = Math.cos(theta);
    // Sit slightly lower at the front clavicle hollow and higher around the nape
    const yDip = cosT > 0 ? cosT * (isMale ? 0.018 : 0.015) : cosT * 0.004;
    const y = wrapCenterY - yDip;
    const ringPt = sampleAnatomicalNeckRing(y, theta, isMale, scarfOffset * 0.65 + wrapHalfT * 0.55);
    const wave = Math.sin(theta * 3) * 0.0025;
    loopPts.push([ringPt.x * (1 + wave * 3), y, ringPt.z + Math.cos(theta) * wave]);
    loopNormals.push(vNorm([Math.sin(theta), 0, Math.cos(theta)], [0, 0, 1]));
  }
  appendClosedLoopTube(ctx, {
    points: loopPts,
    radialNormals: loopNormals,
    radialSegments: 14,
    deformWeight: 1.0,
    uRange: [0.0, 1.0],
    vRange: [0.55, 0.98],
    profileFn: (idx, phi) => {
      const ang = (idx / nLoop) * Math.PI * 2;
      const frontFullness = 1 + 0.22 * smoothstep(-0.2, 1.0, Math.cos(ang));
      const ribRipple = 1 + 0.07 * Math.sin(phi * 3 + ang * 2);
      return superellipse(phi, wrapHalfT * frontFullness * ribRipple, wrapHalfH * frontFullness, 0.72);
    },
  });

  // 2. Two staggered watertight draped front tails flowing over torso slice
  const defaultLen = isMale ? 0.34 : 0.31;
  const tailLen = Number.isFinite(dropLength) ? clamp(dropLength, 0.14, 0.56) : defaultLen;
  const tailConfigs = [
    {
      sideSign: 1,
      xTop: isMale ? 0.036 : 0.031,
      xBot: isMale ? 0.058 : 0.050,
      length: tailLen,
      halfWidth: isShawl ? 0.064 : (isMale ? 0.044 : 0.040),
      halfThick: isShawl ? 0.0055 : 0.0065,
      zBoost: 0.004,
      uRange: [0.50, 0.96],
    },
    {
      sideSign: -1,
      xTop: isMale ? -0.034 : -0.029,
      xBot: isMale ? -0.052 : -0.045,
      length: tailLen * 0.84,
      halfWidth: isShawl ? 0.058 : (isMale ? 0.040 : 0.036),
      halfThick: isShawl ? 0.0050 : 0.0060,
      zBoost: 0.0,
      uRange: [0.04, 0.48],
    },
  ];

  const yTailStart = wrapCenterY - 0.016;
  const chestRefSlice = getTorsoSlice(isMale ? 1.30 : 1.24, isMale);
  const chestFrontZ = chestRefSlice.cz + (chestRefSlice.rzFront || chestRefSlice.rz);

  for (const cfg of tailConfigs) {
    const nY = 16;
    const stations = [];
    for (let i = 0; i <= nY; i++) {
      const t = i / nY;
      const y = yTailStart - t * cfg.length;
      const sl = getTorsoSlice(y, isMale);
      const xBase = cfg.xTop + (cfg.xBot - cfg.xTop) * Math.pow(t, 0.85);
      const swayX = cfg.sideSign * Math.sin(t * Math.PI * 1.4) * 0.008;
      const x = xBase + swayX;
      // Compute surface front Z on the curved torso ellipse at lateral offset x
      const xFrac = clamp(Math.abs(x) / Math.max(0.05, sl.rx), 0, 0.92);
      const ellipScale = Math.sqrt(Math.max(0.08, 1 - xFrac * xFrac));
      const rawZ = sl.cz + (sl.rzFront || sl.rz) * ellipScale;
      // Gentle free-hang drape below the chest apex instead of suctioning into the waist
      const drapeT = y < (isMale ? 1.30 : 1.24) ? smoothstep(isMale ? 1.30 : 1.24, isMale ? 1.12 : 1.08, y) : 0;
      const drapedZ = rawZ * (1 - drapeT) + Math.max(rawZ, chestFrontZ * ellipScale * 0.98) * drapeT;
      // Ensure top smoothly tucks out from the wrapped loop front
      const topEase = 1 - smoothstep(0.0, 0.14, t);
      const z = drapedZ + scarfOffset + cfg.halfThick + cfg.zBoost + topEase * 0.008 + Math.sin(t * Math.PI * 2.2) * 0.0025;
      const widthFlare = cfg.halfWidth * (0.86 + 0.24 * Math.sin(t * Math.PI * 0.72) + (t > 0.82 ? (t - 0.82) * 0.2 : 0));
      stations.push({
        center: [x, y, z],
        right: vNorm([1, 0, -cfg.sideSign * 0.14 * Math.cos(t * Math.PI)], [1, 0, 0]),
        normal: vNorm([cfg.sideSign * 0.14 * Math.cos(t * Math.PI), 0.06, 1], [0, 0, 1]),
        halfWidth: widthFlare,
        halfThick: cfg.halfThick * (1 - 0.12 * t),
      });
    }
    appendSolidRibbon(ctx, {
      stations,
      nx: 6,
      deformWeight: 1.0,
      uRange: cfg.uRange,
      vRange: [0.02, 0.58],
    });
  }

  return {
    accessorySubtype: 'scarf',
    isRigidAnchor: false,
  };
}

/**
 * 3. CHOKER — snug watertight high mid-neck collar band with front clasp/cabochon charm.
 */
function buildChokerGeometry(ctx, opts) {
  const { isMale = false, bandWidth = null } = opts;
  const centerY = isMale ? 1.530 : 1.444;
  const halfH = bandWidth ? clamp(bandWidth * 0.5, 0.004, 0.018) : (isMale ? 0.0090 : 0.0080);
  const halfT = 0.0021;
  const clearance = 0.0026 + halfT * 0.8;

  const nLoop = 48;
  const loopPts = [];
  const loopNormals = [];
  for (let i = 0; i < nLoop; i++) {
    const theta = (i / nLoop) * Math.PI * 2;
    const { pos, normal } = sampleNeckPoint(centerY, theta, isMale, clearance);
    loopPts.push(pos);
    loopNormals.push(normal);
  }
  appendClosedLoopTube(ctx, {
    points: loopPts,
    radialNormals: loopNormals,
    radialSegments: 10,
    deformWeight: 1.0,
    uRange: [0.0, 1.0],
    vRange: [0.25, 0.75],
    profileFn: (_i, phi) => superellipse(phi, halfT, halfH, 0.52),
  });

  // Front central cabochon jewel / clasp accent
  const frontPt = sampleAnatomicalNeckRing(centerY, 0, isMale, clearance + halfT);
  const charmR = isMale ? 0.0072 : 0.0064;
  const charmPts = [
    [0, centerY, frontPt.z - 0.0012],
    [0, centerY, frontPt.z + 0.0012],
    [0, centerY, frontPt.z + 0.0042],
    [0, centerY, frontPt.z + 0.0058],
  ];
  const charmScales = [0.85, 1.0, 0.78, 0.35];
  appendCappedLoft(ctx, {
    points: charmPts,
    radialSegments: 14,
    initialNormal: [0, 1, 0],
    deformWeight: 1.0,
    uRange: [0.38, 0.62],
    vRange: [0.38, 0.62],
    profileAt: (idx, _uNorm, phi) => {
      const s = charmScales[idx] || 0.5;
      return [Math.cos(phi) * charmR * s, Math.sin(phi) * charmR * 0.9 * s];
    },
  });

  return {
    accessorySubtype: 'choker',
    isRigidAnchor: false,
  };
}

/**
 * 4. NECKLACE — watertight 360° catenary chain hugging nape/collarbones/chest + optional sculpted pendant.
 */
function buildNecklaceGeometry(ctx, opts) {
  const {
    isMale = false,
    hasOuterwear = false,
    hasTop = false,
    dropLength = null,
    pendant = undefined,
    garmentText = '',
  } = opts;

  const yBack = isMale ? 1.518 : 1.442;
  const defaultDrop = isMale ? 0.118 : 0.112;
  const drop = Number.isFinite(dropLength) ? clamp(dropLength, 0.045, 0.28) : defaultDrop;
  const yFront = yBack - drop;
  const chainR = isMale ? 0.0034 : 0.0030;
  const baseClear = (hasOuterwear ? 0.011 : hasTop ? 0.0065 : 0.0042) + chainR * 0.9;

  const nLoop = 60;
  const loopPts = [];
  const loopNormals = [];
  for (let i = 0; i < nLoop; i++) {
    const theta = (i / nLoop) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    // Smooth catenary drop from nape (cosT=-1) over clavicles to front sternum (cosT=+1)
    const frontFactor = Math.pow(Math.max(0, (cosT + 0.15) / 1.15), 1.45);
    const y = yBack - drop * frontFactor;

    const neckPt = sampleAnatomicalNeckRing(y, theta, isMale, baseClear);
    const sl = getTorsoSlice(y, isMale);
    const chestRx = Math.min(sl.rx * 0.62, isMale ? 0.098 : 0.082);
    const chestRz = (cosT >= 0 ? (sl.rzFront || sl.rz) : (sl.rzBack || sl.rz)) + baseClear;
    const chestX = chestRx * sinT;
    const chestZ = sl.cz + chestRz * cosT;

    const blendTorso = smoothstep(-0.05, 0.65, cosT);
    const px = neckPt.x * (1 - blendTorso) + chestX * blendTorso;
    const pz = neckPt.z * (1 - blendTorso) + chestZ * blendTorso;

    loopPts.push([px, y, pz]);
    loopNormals.push(vNorm([sinT, -0.18 * frontFactor, cosT], [0, 0, 1]));
  }

  appendClosedLoopTube(ctx, {
    points: loopPts,
    radialNormals: loopNormals,
    radialSegments: 10,
    deformWeight: 1.0,
    uRange: [0.0, 1.0],
    vRange: [0.0, 0.45],
    profileFn: (idx, phi) => {
      // Subtle beaded/linked sheen along the chain so studio lighting reads fine jewelry detail
      const linkPulse = 1 + 0.14 * Math.sin(idx * 2.2);
      const r = chainR * linkPulse;
      return [Math.cos(phi) * r, Math.sin(phi) * r];
    },
  });

  // Sculpted front pendant (bail + teardrop medallion) unless explicitly disabled
  const showPendant = pendant === undefined ? !RE_PLAIN_CHAIN_TEXT.test(garmentText) : Boolean(pendant);
  if (showPendant) {
    const frontAnchor = loopPts[0]; // theta = 0 is the lowest front sternum station
    const bailR = chainR * 1.45;
    const bailPts = [];
    const bailNormals = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      bailPts.push([
        frontAnchor[0],
        frontAnchor[1] - 0.002 + Math.cos(a) * bailR,
        frontAnchor[2] + 0.002 + Math.sin(a) * bailR,
      ]);
      bailNormals.push(vNorm([0, Math.cos(a), Math.sin(a)], [0, 1, 0]));
    }
    appendClosedLoopTube(ctx, {
      points: bailPts,
      radialNormals: bailNormals,
      radialSegments: 6,
      deformWeight: 1.0,
      uRange: [0.42, 0.58],
      vRange: [0.45, 0.60],
      profileFn: (_i, phi) => [Math.cos(phi) * 0.0014, Math.sin(phi) * 0.0014],
    });

    // Teardrop / medallion jewel hanging vertically flush with sternum normal
    const pendTopY = frontAnchor[1] - bailR - 0.001;
    const pendH = isMale ? 0.025 : 0.022;
    const pendMaxW = isMale ? 0.0095 : 0.0085;
    const pendMaxT = 0.0038;
    const pendZ = frontAnchor[2] + 0.0035;
    const nP = 8;
    const pendPts = [];
    for (let i = 0; i <= nP; i++) {
      const t = i / nP;
      pendPts.push([0, pendTopY - t * pendH, pendZ + Math.sin(t * Math.PI) * 0.0012]);
    }
    appendCappedLoft(ctx, {
      points: pendPts,
      radialSegments: 16,
      initialNormal: [0, 0, 1],
      deformWeight: 1.0,
      uRange: [0.35, 0.65],
      vRange: [0.55, 0.98],
      profileAt: (_i, uNorm, phi) => {
        // Classic teardrop profile: narrow at bail, plump near 68% down, tapered bottom tip
        const profile = Math.max(0.18, Math.sin(Math.pow(uNorm, 0.72) * Math.PI));
        return superellipse(phi, pendMaxT * profile, pendMaxW * profile, 0.78);
      },
    });
  }

  return {
    accessorySubtype: 'necklace',
    isRigidAnchor: false,
  };
}

/**
 * 5. EARRINGS — watertight earlobe stud/clasp + hoop, stud, or sculpted teardrop drop (rigid head anchor).
 */
function buildEarringsGeometry(ctx, opts) {
  const { isMale = false, side = 'both', dropLength = null, garmentText = '' } = opts;
  const resolvedSide = normalizeSide(side, 'both');
  const signs = sideSignsFor(resolvedSide);
  const isHoop = RE_HOOP_EARRING_TEXT.test(garmentText);
  const isStud = !isHoop && RE_STUD_EARRING_TEXT.test(garmentText);
  const dropH = Number.isFinite(dropLength) ? clamp(dropLength, 0.010, 0.068) : (isMale ? 0.025 : 0.029);

  for (const s of signs) {
    const { lobe } = getEarAnchor(isMale, s);
    const uBase = s > 0 ? [0.52, 0.98] : [0.02, 0.48];

    // Earlobe stud pearl/cabochon + snug rear post backing
    const studR = isStud ? 0.0052 : 0.0036;
    const studPts = [
      [lobe[0] - s * 0.0035, lobe[1], lobe[2]],
      [lobe[0], lobe[1], lobe[2]],
      [lobe[0] + s * 0.0036, lobe[1], lobe[2]],
      [lobe[0] + s * 0.0058, lobe[1], lobe[2]],
    ];
    const studScales = [0.65, 0.55, 1.0, 0.48];
    appendCappedLoft(ctx, {
      points: studPts,
      radialSegments: 12,
      initialNormal: [0, 0, 1],
      deformWeight: 0.0,
      uRange: uBase,
      vRange: [0.72, 0.98],
      profileAt: (idx, _uNorm, phi) => {
        const sc = studScales[idx] || 0.5;
        return [Math.cos(phi) * studR * sc, Math.sin(phi) * studR * sc];
      },
    });

    if (isHoop) {
      // Closed watertight torus hoop hanging cleanly below the earlobe
      const hoopR = Number.isFinite(dropLength) ? clamp(dropLength * 0.5, 0.008, 0.032) : 0.015;
      const tubeR = 0.0022;
      const hoopCy = lobe[1] - hoopR - 0.001;
      const nHoop = 28;
      const hoopPts = [];
      const hoopNormals = [];
      for (let i = 0; i < nHoop; i++) {
        const a = (i / nHoop) * Math.PI * 2;
        const py = hoopCy + Math.cos(a) * hoopR;
        const pz = lobe[2] + Math.sin(a) * hoopR;
        hoopPts.push([lobe[0] + s * 0.002, py, pz]);
        hoopNormals.push(vNorm([0, Math.cos(a), Math.sin(a)], [0, 1, 0]));
      }
      appendClosedLoopTube(ctx, {
        points: hoopPts,
        radialNormals: hoopNormals,
        radialSegments: 8,
        deformWeight: 0.0,
        uRange: uBase,
        vRange: [0.05, 0.70],
        profileFn: (_i, phi) => [Math.cos(phi) * tubeR, Math.sin(phi) * tubeR],
      });
    } else if (!isStud) {
      // Sculpted teardrop drop dangling from the stud
      const dropStartY = lobe[1] - 0.003;
      const dropMaxR = isMale ? 0.0058 : 0.0066;
      const nD = 8;
      const dropPts = [];
      for (let i = 0; i <= nD; i++) {
        const t = i / nD;
        dropPts.push([lobe[0] + s * 0.0025, dropStartY - t * dropH, lobe[2]]);
      }
      appendCappedLoft(ctx, {
        points: dropPts,
        radialSegments: 14,
        initialNormal: [0, 0, 1],
        deformWeight: 0.0,
        uRange: uBase,
        vRange: [0.04, 0.70],
        profileAt: (_i, uNorm, phi) => {
          const shape = Math.max(0.18, Math.sin(Math.pow(uNorm, 0.76) * Math.PI));
          const r = dropMaxR * shape;
          return [Math.cos(phi) * r * 0.85, Math.sin(phi) * r];
        },
      });
    }
  }

  return {
    accessorySubtype: 'earrings',
    isRigidAnchor: true,
    side: resolvedSide,
  };
}

/**
 * 6. BRACELET — watertight rounded bangle/cuff perpendicular to the forearm axis + dorsal clasp charm.
 */
function buildBraceletGeometry(ctx, opts) {
  const { isMale = false, side = 'left', bandWidth = null } = opts;
  const resolvedSide = normalizeSide(side, 'left');
  const signs = sideSignsFor(resolvedSide);
  const halfW = bandWidth ? clamp(bandWidth * 0.5, 0.003, 0.025) : (isMale ? 0.0058 : 0.0050);
  const halfT = isMale ? 0.0024 : 0.0022;

  for (const s of signs) {
    const wf = getWristFrame(isMale, s);
    const nLoop = 40;
    const loopPts = [];
    const loopNormals = [];
    for (let i = 0; i < nLoop; i++) {
      const theta = (i / nLoop) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const dir = [
        cosT * wf.n1[0] + sinT * wf.n2[0],
        cosT * wf.n1[1] + sinT * wf.n2[1],
        cosT * wf.n1[2] + sinT * wf.n2[2],
      ];
      const px = wf.center[0] + (wf.r1 + halfT * 0.85) * cosT * wf.n1[0] + (wf.r2 + halfT * 0.85) * sinT * wf.n2[0];
      const py = wf.center[1] + (wf.r1 + halfT * 0.85) * cosT * wf.n1[1] + (wf.r2 + halfT * 0.85) * sinT * wf.n2[1];
      const pz = wf.center[2] + (wf.r1 + halfT * 0.85) * cosT * wf.n1[2] + (wf.r2 + halfT * 0.85) * sinT * wf.n2[2];
      loopPts.push([px, py, pz]);
      loopNormals.push(vNorm(dir, [0, 0, 1]));
    }
    appendClosedLoopTube(ctx, {
      points: loopPts,
      radialNormals: loopNormals,
      radialSegments: 10,
      deformWeight: 1.0,
      uRange: [0.0, 1.0],
      vRange: [0.15, 0.85],
      profileFn: (_i, phi) => superellipse(phi, halfT, halfW, 0.62),
    });

    // Subtle dorsal clasp / gemstone bar facing front-3/4 camera
    const charmAngle = s * Math.PI * 0.22;
    const dir = vNorm(
      vAdd(vScale(wf.n1, Math.cos(charmAngle)), vScale(wf.n2, Math.sin(charmAngle))),
      wf.n1
    );
    const surfR = (wf.r1 + wf.r2) * 0.5 + halfT * 1.45;
    const charmBase = vAdd(wf.center, vScale(dir, surfR));
    const charmTop = vAdd(wf.center, vScale(dir, surfR + 0.0038));
    const charmHalfW = isMale ? 0.0085 : 0.0074;
    const charmHalfL = isMale ? 0.0052 : 0.0046;
    appendCappedLoft(ctx, {
      points: [charmBase, charmTop],
      radialSegments: 12,
      initialNormal: wf.u,
      deformWeight: 1.0,
      uRange: [0.35, 0.65],
      vRange: [0.35, 0.65],
      profileAt: (idx, _uNorm, phi) => {
        const sc = idx === 0 ? 1.0 : 0.72;
        return superellipse(phi, charmHalfL * sc, charmHalfW * sc, 0.60);
      },
    });
  }

  return {
    accessorySubtype: 'bracelet',
    isRigidAnchor: false,
    side: resolvedSide,
  };
}

/**
 * 7. RING — watertight band around the exact ring-finger proximal phalanx + dorsal bezel & faceted stone.
 */
function buildRingGeometry(ctx, opts) {
  const { isMale = false, side = 'left', bandWidth = null } = opts;
  const resolvedSide = normalizeSide(side, 'left');
  const signs = sideSignsFor(resolvedSide);
  const halfW = bandWidth ? clamp(bandWidth * 0.5, 0.0018, 0.009) : (isMale ? 0.0028 : 0.0024);
  const halfT = isMale ? 0.0015 : 0.0013;

  for (const s of signs) {
    const rf = getRingFingerFrame(isMale, s);
    const nLoop = 28;
    const loopPts = [];
    const loopNormals = [];
    for (let i = 0; i < nLoop; i++) {
      const theta = (i / nLoop) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      // Taper band gently thinner on palmar side, slightly thicker on dorsal crest
      const dir = vAdd(vScale(rf.n1, cosT), vScale(rf.n2, sinT));
      const px = rf.center[0] + (rf.rDorsal + halfT * 0.8) * cosT * rf.n1[0] + (rf.rLateral + halfT * 0.8) * sinT * rf.n2[0];
      const py = rf.center[1] + (rf.rDorsal + halfT * 0.8) * cosT * rf.n1[1] + (rf.rLateral + halfT * 0.8) * sinT * rf.n2[1];
      const pz = rf.center[2] + (rf.rDorsal + halfT * 0.8) * cosT * rf.n1[2] + (rf.rLateral + halfT * 0.8) * sinT * rf.n2[2];
      loopPts.push([px, py, pz]);
      loopNormals.push(vNorm(dir, rf.n1));
    }
    appendClosedLoopTube(ctx, {
      points: loopPts,
      radialNormals: loopNormals,
      radialSegments: 8,
      deformWeight: 1.0,
      uRange: [0.0, 1.0],
      vRange: [0.15, 0.85],
      profileFn: (idx, phi) => {
        const theta = (idx / nLoop) * Math.PI * 2;
        const dorsalBoost = 1 + 0.25 * Math.max(0, Math.cos(theta));
        return superellipse(phi, halfT * dorsalBoost, halfW * (0.9 + 0.2 * Math.max(0, Math.cos(theta))), 0.65);
      },
    });

    // Dorsal prong setting + faceted crown gemstone on outward face of ring finger (+n1)
    const bezelBase = vAdd(rf.center, vScale(rf.n1, rf.rDorsal + halfT * 1.4));
    const bezelMid = vAdd(rf.center, vScale(rf.n1, rf.rDorsal + halfT * 1.4 + 0.0028));
    const gemTop = vAdd(rf.center, vScale(rf.n1, rf.rDorsal + halfT * 1.4 + 0.0052));
    const gemR = isMale ? 0.0044 : 0.0038;
    const gemScales = [0.68, 1.0, 0.56];
    appendCappedLoft(ctx, {
      points: [bezelBase, bezelMid, gemTop],
      radialSegments: 8, // crisp octagonal gemstone facets
      initialNormal: rf.u,
      deformWeight: 1.0,
      uRange: [0.35, 0.65],
      vRange: [0.35, 0.65],
      profileAt: (idx, _uNorm, phi) => {
        const r = gemR * (gemScales[idx] || 0.5);
        return [Math.cos(phi) * r, Math.sin(phi) * r];
      },
    });
  }

  return {
    accessorySubtype: 'ring',
    isRigidAnchor: false,
    side: resolvedSide,
  };
}

const BUILDERS = Object.freeze({
  bowtie: buildBowtieGeometry,
  scarf: buildScarfGeometry,
  necklace: buildNecklaceGeometry,
  choker: buildChokerGeometry,
  earrings: buildEarringsGeometry,
  bracelet: buildBraceletGeometry,
  ring: buildRingGeometry,
});

/**
 * Builds a watertight 3D BufferGeometry for any of the 7 jewelry & neckwear subtypes.
 */
export function createJewelryOrNeckwearGeometry(subtype, opts = {}) {
  const canonical = normalizeAccessorySubtype(subtype, opts) || normalizeAccessorySubtype(opts?.subtype, opts);
  const builder = canonical ? BUILDERS[canonical] : null;
  if (!builder) {
    throw new Error(`Unsupported jewelry/neckwear subtype: "${subtype}"`);
  }
  const ctx = createMeshBuilder();
  const meta = builder(ctx, opts) || {};
  return finalizeGeometry(ctx, {
    accessorySubtype: canonical,
    ...meta,
  });
}
