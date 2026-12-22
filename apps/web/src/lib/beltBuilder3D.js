import * as THREE from 'three';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const RE_GOLD_HW = /(?:gold|brass|bronze|gilt|champagne|זהב|פליז|ברונזה|מזהב|בזהב)/i;
const RE_ROSE_GOLD_HW = /(?:rose[\s_-]*gold|copper|זהב\s*ורוד|נחושת)/i;
const RE_GUNMETAL_HW = /(?:gunmetal|matte\s*black|black\s*buckle|pewter|אבזם\s*שחור|כהה)/i;
const RE_SILVER_HW = /(?:silver|chrome|nickel|steel|platinum|rhodium|כסף|ניקל|כרום)/i;

const RE_WIDE_BELT = /(?:wide|corset|obi|cinch|waist[\s_-]*cincher|statement|רחב|רחבה|מחוך|אובי)/i;
const RE_SLIM_BELT = /(?:skinny|slim|thin|narrow|petite|דק|דקה|צרה|צר)/i;
const RE_STITCHED = /(?:stitch|stitched|stitching|saddle|leather|faux\s*leather|calf|calfskin|bridle|תפור|תפירה|תפר|עור|דמוי\s*עור)/i;
const RE_SEAMLESS = /(?:seamless|smooth|minimalist|bonded|ללא\s*תפרים)/i;
const RE_BRAIDED = /(?:braid|braided|woven|plaited|intricate|קלוע|קלועה|ארוג)/i;
const RE_SUEDE = /(?:suede|nubuck|velvet|זמש|קטיפה)/i;
const RE_PATENT = /(?:patent|glossy|lacquer|shiny|לכה|מבריק)/i;
const RE_SASH = /(?:sash|tie[\s_-]*belt|wrap[\s_-]*belt|fabric[\s_-]*belt|ribbon|obi|סרט|קשירה|חגורת\s*בד)/i;
const RE_PLAQUE = /(?:plaque|plate|logo[\s_-]*buckle|monogram|box[\s_-]*buckle|פלטה)/i;
const RE_OVAL_BUCKLE = /(?:oval|round|circle|ring[\s_-]*buckle|horseshoe|עגול|אובלי)/i;
const RE_DOUBLE_RING = /(?:double[\s_-]*ring|d[\s_-]*ring|o[\s_-]*ring|twin[\s_-]*ring)/i;

function toHex(r, g, b) {
  return `#${[r, g, b].map((c) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0')).join('')}`;
}

function parseHexRgb(hex) {
  if (typeof hex !== 'string') return null;
  const m = hex.trim().match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return null;
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

/**
 * Resolves belt structural proportions, surface finish, and buckle style
 * from item title, category metadata, and material descriptors.
 */
export function resolveBeltSpec(garment = null, garmentText = '', beltLayout = null) {
  const fullText = `${garmentText} ${garment?.title || ''} ${garment?.name || ''} ${garment?.sub_category || ''} ${garment?.material || ''} ${garment?.description || ''}`.toLowerCase();

  const isWide = RE_WIDE_BELT.test(fullText);
  const isSlim = !isWide && RE_SLIM_BELT.test(fullText);
  let halfH = isWide ? 0.023 : (isSlim ? 0.013 : 0.017);
  if (!isWide && !isSlim && Number.isFinite(beltLayout?.measuredStrapRatio) && beltLayout.measuredStrapRatio > 0) {
    // Baseline strap thickness / span ~ 0.045 -> 0.017m; modulate smoothly across 0.011..0.027m
    halfH = clamp(0.017 + (beltLayout.measuredStrapRatio - 0.045) * 0.24, 0.011, 0.027);
  }

  const isSash = RE_SASH.test(fullText) && !/(?:leather|buckle|עור|אבזם)/i.test(fullText);
  const isBraided = RE_BRAIDED.test(fullText);
  const isSuede = RE_SUEDE.test(fullText);
  const isPatent = RE_PATENT.test(fullText);
  const isStitched = !isSash && !RE_SEAMLESS.test(fullText) && RE_STITCHED.test(fullText);

  let buckleStyle = 'rectangular';
  if (isSash) buckleStyle = 'sash';
  else if (RE_DOUBLE_RING.test(fullText)) buckleStyle = 'double_ring';
  else if (RE_PLAQUE.test(fullText)) buckleStyle = 'plaque';
  else if (RE_OVAL_BUCKLE.test(fullText)) buckleStyle = 'oval';

  let explicitTone = null;
  if (RE_ROSE_GOLD_HW.test(fullText)) explicitTone = 'rose_gold';
  else if (RE_GOLD_HW.test(fullText)) explicitTone = 'gold';
  else if (RE_GUNMETAL_HW.test(fullText)) explicitTone = 'gunmetal';
  else if (RE_SILVER_HW.test(fullText)) explicitTone = 'silver';

  return {
    halfH,
    isWide,
    isSlim,
    isSash,
    isBraided,
    isSuede,
    isPatent,
    isStitched,
    buckleStyle,
    explicitTone,
  };
}

/**
 * Separates belt strap body color (ignoring coiled hole margins and specular buckle glare)
 * from metallic buckle hardware tone using opaque pixels of the cutout photo.
 */
export function extractBeltPhotoLayout(rgbaData, effW, effH, dominantHex = '#1c1d20', garmentText = '') {
  const spec = resolveBeltSpec(null, garmentText);
  const hardwareMap = {
    gold: '#d4af37',
    rose_gold: '#cf967e',
    gunmetal: '#4b5058',
    silver: '#d8dde6',
  };

  const domRgb = parseHexRgb(dominantHex) || [28, 29, 32];
  const fallbackTone = spec.explicitTone || 'silver';
  const fallback = {
    strapHex: toHex(domRgb[0], domRgb[1], domRgb[2]),
    edgeHex: toHex(domRgb[0] * 0.65, domRgb[1] * 0.65, domRgb[2] * 0.65),
    stitchHex: (domRgb[0] + domRgb[1] + domRgb[2]) / 3 < 75 ? '#8f8b84' : '#3a2b20',
    liningHex: '#231f1d',
    hardwareTone: fallbackTone,
    hardwareHex: hardwareMap[fallbackTone],
    measuredStrapRatio: null,
  };

  if (!rgbaData || effW < 8 || effH < 8) return fallback;

  const isOpaqueBeltPx = (x, y) => {
    const idx = (y * effW + x) * 4;
    if (rgbaData[idx + 3] < 180) return false;
    const r = rgbaData[idx];
    const g = rgbaData[idx + 1];
    const b = rgbaData[idx + 2];
    return !(r > 246 && g > 246 && b > 246);
  };

  // Measure foreground strap thickness / horizontal span ratio (handles both flat & coiled belts)
  let minBX = effW;
  let maxBX = -1;
  let minBY = effH;
  let maxBY = -1;
  const geomStride = Math.max(1, Math.floor(Math.min(effW, effH) / 64));
  for (let y = 0; y < effH; y += geomStride) {
    for (let x = 0; x < effW; x += geomStride) {
      if (isOpaqueBeltPx(x, y)) {
        if (x < minBX) minBX = x;
        if (x > maxBX) maxBX = x;
        if (y < minBY) minBY = y;
        if (y > maxBY) maxBY = y;
      }
    }
  }
  let measuredStrapRatio = null;
  if (maxBX > minBX + 4 && maxBY >= minBY) {
    const spanW = maxBX - minBX + 1;
    const spanH = maxBY - minBY + 1;
    const isFlatHorizontal = spanW / Math.max(1, spanH) >= 2.2;
    const colStart = minBX + Math.floor(spanW * (isFlatHorizontal ? 0.22 : 0.34));
    const colEnd = minBX + Math.ceil(spanW * (isFlatHorizontal ? 0.78 : 0.66));
    const runSamples = [];
    for (let x = colStart; x <= colEnd; x += Math.max(1, Math.floor((colEnd - colStart + 1) / 14))) {
      let curRun = 0;
      const runs = [];
      for (let y = minBY; y <= maxBY; y++) {
        if (isOpaqueBeltPx(x, y)) {
          curRun++;
        } else if (curRun > 0) {
          runs.push(curRun);
          curRun = 0;
        }
      }
      if (curRun > 0) runs.push(curRun);
      if (runs.length > 0) {
        if (isFlatHorizontal) {
          runSamples.push(Math.max(...runs));
        } else {
          // Coiled belt shows upper & lower strap arcs; take the slimmer strap wall rather than whole coil height
          const validWalls = runs.filter((r) => r >= 2);
          if (validWalls.length > 0) runSamples.push(Math.min(...validWalls));
        }
      }
    }
    if (runSamples.length > 0) {
      runSamples.sort((a, b) => a - b);
      const medThick = runSamples[Math.floor(runSamples.length * 0.5)];
      const effLen = isFlatHorizontal ? spanW : spanW * 2.2;
      measuredStrapRatio = Number(clamp(medThick / Math.max(1, effLen), 0.015, 0.14).toFixed(4));
    }
  }

  const strapR = [];
  const strapG = [];
  const strapB = [];
  const darkR = [];
  const darkG = [];
  const darkB = [];
  let goldCount = 0;
  let silverCount = 0;
  let lightBorderCount = 0;
  let lightR = 0;
  let lightG = 0;
  let lightB = 0;

  const stride = Math.max(1, Math.floor(Math.min(effW, effH) / 64));
  for (let y = 0; y < effH; y += stride) {
    const rowOff = y * effW * 4;
    for (let x = 0; x < effW; x += stride) {
      const idx = rowOff + x * 4;
      if (rgbaData[idx + 3] < 210) continue;
      const r = rgbaData[idx];
      const g = rgbaData[idx + 1];
      const b = rgbaData[idx + 2];
      // Skip unclipped near-white background fringe
      if (r > 246 && g > 246 && b > 246) continue;

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;

      // Detect gold/brass buckle cluster
      if (r > 135 && g > 95 && b < r - 28 && sat > 0.22 && luma > 105) {
        goldCount++;
      } else if (sat < 0.18 && luma >= 145) {
        silverCount++;
      }

      strapR.push(r);
      strapG.push(g);
      strapB.push(b);
      if (luma < 125) {
        darkR.push(r);
        darkG.push(g);
        darkB.push(b);
      } else if (luma >= 115 && luma < 225) {
        lightBorderCount++;
        lightR += r;
        lightG += g;
        lightB += b;
      }
    }
  }

  if (strapR.length === 0) return fallback;

  // Prefer the darker strap leather cluster if >25% of pixels are darker strap vs bright buckle glare
  const useDarkCluster = darkR.length >= strapR.length * 0.25;
  const rArr = (useDarkCluster ? darkR : strapR).slice().sort((a, b) => a - b);
  const gArr = (useDarkCluster ? darkG : strapG).slice().sort((a, b) => a - b);
  const bArr = (useDarkCluster ? darkB : strapB).slice().sort((a, b) => a - b);
  const mid = Math.floor(rArr.length / 2);
  const sr = rArr[mid];
  const sg = gArr[mid];
  const sb = bArr[mid];
  const strapLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb;

  const strapHex = toHex(sr, sg, sb);
  const edgeHex = toHex(sr * 0.62, sg * 0.62, sb * 0.62);
  const liningHex = strapLuma < 65 ? '#262322' : toHex(sr * 0.55, sg * 0.55, sb * 0.55);

  let stitchHex = strapLuma < 80 ? '#9c968d' : (strapLuma > 165 ? '#4a3d33' : toHex(sr * 1.45 + 24, sg * 1.40 + 22, sb * 1.35 + 20));
  if (lightBorderCount >= 6 && strapLuma < 75) {
    const lr = lightR / lightBorderCount;
    const lg = lightG / lightBorderCount;
    const lb = lightB / lightBorderCount;
    if (Math.abs(lr - lg) < 25 && Math.abs(lg - lb) < 25 && lr < 185) {
      stitchHex = toHex(lr, lg, lb);
    }
  }

  let hardwareTone = spec.explicitTone;
  if (!hardwareTone) {
    if (goldCount > silverCount * 1.15 && goldCount >= 4) hardwareTone = 'gold';
    else hardwareTone = 'silver';
  }

  return {
    strapHex,
    edgeHex,
    stitchHex,
    liningHex,
    hardwareTone,
    hardwareHex: hardwareMap[hardwareTone] || hardwareMap.silver,
    measuredStrapRatio,
  };
}

/**
 * Paints a crisp 1024 x 128 strap texture with genuine leather pebble grain,
 * burnished bevel borders, twin saddle stitching, and punched tail belt holes.
 * Eliminates curled-photo background artifacts and metallic buckle smears.
 */
export function drawBeltStrapTextureCanvas(canvas, beltLayout = null, beltSpec = null) {
  if (!canvas) return null;
  const W = 1024;
  const H = 128;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const strapHex = beltLayout?.strapHex || '#1c1d20';
  const edgeHex = beltLayout?.edgeHex || '#101113';
  const stitchHex = beltLayout?.stitchHex || '#9c968d';
  const baseRgb = parseHexRgb(strapHex) || [28, 29, 32];

  // 1. Base strap surface
  ctx.fillStyle = strapHex;
  ctx.fillRect(0, 0, W, H);

  // 2. Subtle leather pebble grain / weave variation (deterministic PRNG, zero external assets)
  const grainGrad = ctx.createLinearGradient(0, 0, 0, H);
  grainGrad.addColorStop(0.0, edgeHex);
  grainGrad.addColorStop(0.09, strapHex);
  grainGrad.addColorStop(0.5, toHex(baseRgb[0] + 6, baseRgb[1] + 6, baseRgb[2] + 6));
  grainGrad.addColorStop(0.91, strapHex);
  grainGrad.addColorStop(1.0, edgeHex);
  ctx.fillStyle = grainGrad;
  ctx.fillRect(0, 0, W, H);

  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  if (beltSpec?.isBraided) {
    ctx.strokeStyle = toHex(baseRgb[0] * 0.72, baseRgb[1] * 0.72, baseRgb[2] * 0.72);
    ctx.lineWidth = 4;
    for (let x = -H; x < W + H; x += 22) {
      ctx.beginPath();
      ctx.moveTo(x, 6);
      ctx.lineTo(x + H * 0.8, H - 6);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + H * 0.8, 6);
      ctx.lineTo(x, H - 6);
      ctx.stroke();
    }
  } else {
    const speckleCount = beltSpec?.isSuede ? 2400 : 1200;
    for (let i = 0; i < speckleCount; i++) {
      const gx = nextRand() * W;
      const gy = 8 + nextRand() * (H - 16);
      const delta = nextRand() > 0.5 ? 9 : -9;
      ctx.fillStyle = toHex(baseRgb[0] + delta, baseRgb[1] + delta, baseRgb[2] + delta);
      ctx.fillRect(gx, gy, 2.2, 1.5);
    }
  }

  // 3. Top & bottom beveled edge crease lines
  ctx.strokeStyle = edgeHex;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 8);
  ctx.lineTo(W, 8);
  ctx.moveTo(0, H - 8);
  ctx.lineTo(W, H - 8);
  ctx.stroke();

  // 4. Crisp twin-row saddle stitching along upper & lower borders
  if (beltSpec?.isStitched) {
    const stitchDark = '#09090b';
    for (const sy of [17, H - 17]) {
      for (let x = 4; x < W; x += 14) {
        // Needle puncture recessed dimple
        ctx.fillStyle = stitchDark;
        ctx.fillRect(x - 1, sy - 1, 9, 3.2);
        // Thread dash
        ctx.fillStyle = stitchHex;
        ctx.fillRect(x, sy - 0.6, 7.2, 2.2);
      }
    }
  }

  // 5. Punched belt eyelet holes strictly inside reserved tail UV range (u = 0.525..0.630)
  if (!beltSpec?.isSash) {
    const holeStart = Math.round(W * 0.525);
    const holeStep = Math.round(W * 0.025);
    for (let k = 0; k < 5; k++) {
      const hx = holeStart + k * holeStep;
      const hy = H * 0.5;
      ctx.beginPath();
      ctx.ellipse(hx, hy, 4.2, 5.2, 0, 0, Math.PI * 2);
      ctx.fillStyle = toHex(baseRgb[0] * 0.45, baseRgb[1] * 0.45, baseRgb[2] * 0.45);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(hx, hy, 2.8, 3.6, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#070709';
      ctx.fill();
    }
  }

  return canvas;
}

/**
 * Appends a solid 3D chamfered beam between `p0` and `p1` with half-width `hw`,
 * half-depth `hd`, and optional Z-curve offset callback. All vertices carry uniform `deformW`.
 */
function appendChamferedBeam(verts, uvs, weights, indices, x0, y0, z0, x1, y1, z1, ux, uy, uz, vx, vy, vz, hw, hd, deformW) {
  const ring = [
    [-1.0, -0.65],
    [-0.65, -1.0],
    [0.65, -1.0],
    [1.0, -0.65],
    [1.0, 0.65],
    [0.65, 1.0],
    [-0.65, 1.0],
    [-1.0, 0.65],
  ];
  const m = ring.length;
  const start = verts.length / 3;

  const pushCapRing = (bx, by, bz, u) => {
    for (let k = 0; k < m; k++) {
      const a = ring[k][0] * hw;
      const b = ring[k][1] * hd;
      verts.push(bx + ux * a + vx * b, by + uy * a + vy * b, bz + uz * a + vz * b);
      uvs.push(u, k / m);
      weights.push(deformW);
    }
  };
  pushCapRing(x0, y0, z0, 0.15);
  pushCapRing(x1, y1, z1, 0.85);

  for (let k = 0; k < m; k++) {
    const kn = (k + 1) % m;
    const a = start + k;
    const b = start + kn;
    const c = start + m + k;
    const d = start + m + kn;
    indices.push(a, c, b, b, c, d);
  }
  // End caps
  for (let k = 1; k < m - 1; k++) {
    indices.push(start, start + k, start + k + 1);
    indices.push(start + m, start + m + k + 1, start + m + k);
  }
}

/**
 * Generates a closed solid 3D multi-material belt geometry (`Group 0` = strap & keeper loop,
 * `Group 1` = rigid 3D metallic buckle frame + prong) wrapped anatomically around the waistline.
 */
export function createRealisticBeltGeometry({
  isMale = false,
  hasBottom = false,
  layerOffset = 0.011,
  getTorsoSlice,
  garmentText = '',
  garment = null,
  beltSpec: providedSpec = null,
  beltLayout = null,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const beltSpec = providedSpec || resolveBeltSpec(garment, garmentText, beltLayout);

  // Female centered at 1.05 (matches dressingRoom3D waistline test), male centered across trouser waist 1.072
  const yBelt = isMale ? 1.072 : 1.048;
  let halfH = beltSpec.halfH;
  if (
    !beltSpec.isWide &&
    !beltSpec.isSlim &&
    Number.isFinite(beltLayout?.measuredStrapRatio) &&
    beltLayout.measuredStrapRatio > 0
  ) {
    halfH = clamp(0.017 + (beltLayout.measuredStrapRatio - 0.045) * 0.24, 0.011, 0.027);
  }
  const slice = typeof getTorsoSlice === 'function'
    ? getTorsoSlice(yBelt, isMale)
    : { rx: isMale ? 0.149 : 0.136, cz: isMale ? 0.036 : 0.048, rz: isMale ? 0.108 : 0.098 };

  const beltOffset = hasBottom
    ? 0.0155
    : Math.max(0.012, layerOffset || 0.012);
  const rxOut = slice.rx + beltOffset;
  const rzFrontOut = (slice.rzFront || slice.rz) + beltOffset;
  const rzBackOut = (slice.rzBack || slice.rz) + beltOffset + 0.003;
  const thickness = 0.0034;

  const verts = [];
  const uvs = [];
  const deformWeights = [];
  const strapIndices = [];
  const hardwareIndices = [];

  // Cross-section profile around a single solid leather strap ring:
  // 0..3 = outer face (top->bot with subtle bevel), 4..5 = inner back face (bot->top)
  const crossSec = [
    { yNorm: 1.0, rOff: -0.0005, v: 1.0 },
    { yNorm: 0.72, rOff: 0.0, v: 0.86 },
    { yNorm: 0.0, rOff: 0.0004, v: 0.50 },
    { yNorm: -0.72, rOff: 0.0, v: 0.14 },
    { yNorm: -1.0, rOff: -0.0005, v: 0.0 },
    { yNorm: -0.82, rOff: -thickness, v: 0.08 },
    { yNorm: 0.82, rOff: -thickness, v: 0.92 },
  ];
  const nCross = crossSec.length;

  // Use super-elliptical waist curve matching garments & trousers (cos^0.54 front, |cos|^0.58 back)
  const sampleWaistAt = (theta, extraOut = 0, scaleY = 1.0) => {
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const isFront = cosT >= 0;
    const rx = rxOut + extraOut;
    const rz = (isFront ? rzFrontOut : rzBackOut) + extraOut;
    const x = rx * sinT;
    const zCurve = isFront ? Math.pow(cosT, 0.54) : -Math.pow(-cosT, 0.58);
    const z = (slice.cz || 0) + rz * zCurve;
    const nx = sinT;
    const nz = isFront ? Math.max(0.05, cosT) : -Math.max(0.05, -cosT);
    const nl = Math.hypot(nx, nz) || 1;
    return { x, z, nx: nx / nl, nz: nz / nl, halfH: halfH * scaleY };
  };

  // 1. Main 360° Solid Closed Leather Waistband (`deformWeight = 1.0` everywhere -> zero morph kink)
  // Sample U inside [0.02 .. 0.48] so stitched leather wraps cleanly without placing tail holes on bare strap
  const nxBand = 64;
  const bandStart = verts.length / 3;
  for (let j = 0; j <= nxBand; j++) {
    const u = j / nxBand;
    const uBand = 0.02 + u * 0.46;
    const theta = -Math.PI + u * 2 * Math.PI;
    const pt = sampleWaistAt(theta, 0, 1.0);
    for (let k = 0; k < nCross; k++) {
      const cs = crossSec[k];
      verts.push(
        pt.x + pt.nx * cs.rOff,
        yBelt + cs.yNorm * pt.halfH,
        pt.z + pt.nz * cs.rOff
      );
      uvs.push(uBand, cs.v);
      deformWeights.push(1.0);
    }
  }
  for (let j = 0; j < nxBand; j++) {
    for (let k = 0; k < nCross; k++) {
      const kn = (k + 1) % nCross;
      const a = bandStart + j * nCross + k;
      const b = bandStart + (j + 1) * nCross + k;
      const c = bandStart + j * nCross + kn;
      const d = bandStart + (j + 1) * nCross + kn;
      strapIndices.push(a, c, b, b, c, d);
    }
  }

  // 2. Overlapping Tapered Right-of-Buckle Strap Tail (English pointed tip emerging through keeper loop)
  if (!beltSpec.isSash) {
    const tailStart = verts.length / 3;
    const nTail = 14;
    const theta0 = 0.015;
    const theta1 = 0.36;
    for (let j = 0; j <= nTail; j++) {
      const t = j / nTail;
      const theta = theta0 + t * (theta1 - theta0);
      // Taper last 28% smoothly to rounded English tip
      const tipScale = t > 0.72 ? Math.max(0.22, Math.cos(((t - 0.72) / 0.28) * Math.PI * 0.44)) : 1.0;
      const extraOut = 0.0036 * Math.sin(Math.min(1, t / 0.16) * Math.PI * 0.5);
      const pt = sampleWaistAt(theta, extraOut, tipScale);
      const uTex = 0.51 + t * 0.16;
      for (let k = 0; k < nCross; k++) {
        const cs = crossSec[k];
        verts.push(
          pt.x + pt.nx * cs.rOff,
          yBelt + cs.yNorm * pt.halfH,
          pt.z + pt.nz * cs.rOff
        );
        uvs.push(uTex, cs.v);
        deformWeights.push(1.0);
      }
    }
    for (let j = 0; j < nTail; j++) {
      for (let k = 0; k < nCross; k++) {
        const kn = (k + 1) % nCross;
        const a = tailStart + j * nCross + k;
        const b = tailStart + (j + 1) * nCross + k;
        const c = tailStart + j * nCross + kn;
        const d = tailStart + (j + 1) * nCross + kn;
        strapIndices.push(a, c, b, b, c, d);
      }
    }
    // Seal pointed tail tip end cap
    const tipRing = tailStart + nTail * nCross;
    for (let k = 1; k < nCross - 1; k++) {
      strapIndices.push(tipRing, tipRing + k + 1, tipRing + k);
    }

    // 3. Stitched Leather Keeper Loop at theta = +0.16..+0.225 (`deformWeight = 1.0`)
    const keeperStart = verts.length / 3;
    const nKeep = 4;
    const kTheta0 = 0.162;
    const kTheta1 = 0.226;
    const kCross = [
      { yNorm: 1.0, rOff: 0.0046, v: 1.0 },
      { yNorm: 0.0, rOff: 0.0052, v: 0.5 },
      { yNorm: -1.0, rOff: 0.0046, v: 0.0 },
      { yNorm: -0.92, rOff: -thickness - 0.0005, v: 0.06 },
      { yNorm: 0.92, rOff: -thickness - 0.0005, v: 0.94 },
    ];
    const nKC = kCross.length;
    for (let j = 0; j <= nKeep; j++) {
      const t = j / nKeep;
      const theta = kTheta0 + t * (kTheta1 - kTheta0);
      const pt = sampleWaistAt(theta, 0, 1.13);
      for (let k = 0; k < nKC; k++) {
        const cs = kCross[k];
        verts.push(
          pt.x + pt.nx * cs.rOff,
          yBelt + cs.yNorm * pt.halfH,
          pt.z + pt.nz * cs.rOff
        );
        uvs.push(0.22 + t * 0.04, cs.v);
        deformWeights.push(1.0);
      }
    }
    for (let j = 0; j < nKeep; j++) {
      for (let k = 0; k < nKC; k++) {
        const kn = (k + 1) % nKC;
        const a = keeperStart + j * nKC + k;
        const b = keeperStart + (j + 1) * nKC + k;
        const c = keeperStart + j * nKC + kn;
        const d = keeperStart + (j + 1) * nKC + kn;
        strapIndices.push(a, c, b, b, c, d);
      }
    }
    for (let k = 1; k < nKC - 1; k++) {
      strapIndices.push(keeperStart, keeperStart + k, keeperStart + k + 1);
      const endR = keeperStart + nKeep * nKC;
      strapIndices.push(endR, endR + k + 1, endR + k);
    }
  }

  // 4. Crisp 3D Center-Front Metallic Buckle (`Group 1`, `deformWeight = 0.0`)
  const zFrontFace = (slice.cz || 0) + rzFrontOut + 0.0038;
  const hwFrame = 0.0235; // 4.7 cm realistic buckle width (never stretches across the waist!)
  const hhFrame = halfH + 0.0046;
  const barRadius = 0.0023;
  const barDepth = 0.0024;

  if (beltSpec.buckleStyle === 'sash') {
    // Fabric sash knot centered smoothly in front (`Group 0`)
    const knotCenterZ = zFrontFace + 0.006;
    appendChamferedBeam(
      verts, uvs, deformWeights, strapIndices,
      -0.016, yBelt, knotCenterZ,
      0.016, yBelt, knotCenterZ,
      0, 1, 0,
      0, 0, 1,
      halfH * 1.15, 0.009, 0.0
    );
  } else if (beltSpec.buckleStyle === 'plaque') {
    appendChamferedBeam(
      verts, uvs, deformWeights, hardwareIndices,
      -0.024, yBelt, zFrontFace + 0.0025,
      0.024, yBelt, zFrontFace + 0.0025,
      0, 1, 0,
      0, 0, 1,
      halfH + 0.0022, 0.0032, 0.0
    );
  } else if (beltSpec.buckleStyle === 'oval' || beltSpec.buckleStyle === 'double_ring') {
    // Smooth 28-segment elliptical metallic ring frame + center prong
    const nRing = 28;
    const ringStart = verts.length / 3;
    const rxBuckle = 0.024;
    const ryBuckle = hhFrame;
    const tubeR = 0.0026;
    const nTube = 6;
    for (let i = 0; i <= nRing; i++) {
      const phi = (i / nRing) * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      const cx = rxBuckle * cosP;
      const cy = yBelt + ryBuckle * sinP;
      const cz = zFrontFace + 0.0022 - 0.0014 * Math.pow(Math.abs(cosP), 1.6);
      for (let j = 0; j < nTube; j++) {
        const psi = (j / nTube) * Math.PI * 2;
        const rIn = tubeR * Math.cos(psi);
        const zIn = tubeR * Math.sin(psi);
        verts.push(cx + cosP * rIn, cy + sinP * rIn, cz + zIn);
        uvs.push(0.5, 0.5);
        deformWeights.push(0.0);
      }
    }
    for (let i = 0; i < nRing; i++) {
      for (let j = 0; j < nTube; j++) {
        const jn = (j + 1) % nTube;
        const a = ringStart + i * nTube + j;
        const b = ringStart + (i + 1) * nTube + j;
        const c = ringStart + i * nTube + jn;
        const d = ringStart + (i + 1) * nTube + jn;
        hardwareIndices.push(a, c, b, b, c, d);
      }
    }
    // Center prong pin across oval buckle
    appendChamferedBeam(
      verts, uvs, deformWeights, hardwareIndices,
      -rxBuckle, yBelt, zFrontFace + 0.0030,
      0.006, yBelt, zFrontFace + 0.0040,
      0, 1, 0,
      0, 0, 1,
      0.0016, 0.0016, 0.0
    );
  } else {
    // Classic 4-bar Chamfered Rectangular Dress Buckle Frame + Hinge + Prong
    // Top rail (curved gently across front waist arc)
    appendChamferedBeam(
      verts, uvs, deformWeights, hardwareIndices,
      -hwFrame, yBelt + hhFrame - barRadius, zFrontFace + 0.0016,
      hwFrame, yBelt + hhFrame - barRadius, zFrontFace + 0.0016,
      0, 1, 0,
      0, 0, 1,
      barRadius, barDepth, 0.0
    );
    // Bottom rail
    appendChamferedBeam(
      verts, uvs, deformWeights, hardwareIndices,
      -hwFrame, yBelt - hhFrame + barRadius, zFrontFace + 0.0016,
      hwFrame, yBelt - hhFrame + barRadius, zFrontFace + 0.0016,
      0, 1, 0,
      0, 0, 1,
      barRadius, barDepth, 0.0
    );
    // Left hinge vertical bar
    appendChamferedBeam(
      verts, uvs, deformWeights, hardwareIndices,
      -hwFrame + barRadius, yBelt - hhFrame, zFrontFace + 0.0016,
      -hwFrame + barRadius, yBelt + hhFrame, zFrontFace + 0.0016,
      1, 0, 0,
      0, 0, 1,
      barRadius, barDepth, 0.0
    );
    // Right strike vertical bar (slightly proud bezel, welded flush to rail corners)
    appendChamferedBeam(
      verts, uvs, deformWeights, hardwareIndices,
      hwFrame - barRadius, yBelt - hhFrame + barRadius * 0.2, zFrontFace + 0.0020,
      hwFrame - barRadius, yBelt + hhFrame - barRadius * 0.2, zFrontFace + 0.0020,
      1, 0, 0,
      0, 0, 1,
      barRadius, barDepth * 1.05, 0.0
    );
    // Center metallic prong / tongue pin engaging front strap hole
    appendChamferedBeam(
      verts, uvs, deformWeights, hardwareIndices,
      -hwFrame + barRadius, yBelt, zFrontFace + 0.0026,
      0.007, yBelt, zFrontFace + 0.0036,
      0, 1, 0,
      0, 0, 1,
      0.0017, 0.0016, 0.0
    );
  }

  const allIndices = [...strapIndices, ...hardwareIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('deformWeight', new THREE.Float32BufferAttribute(deformWeights, 1));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, strapIndices.length, 0);
  geo.addGroup(strapIndices.length, hardwareIndices.length, 1);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    ...(geo.userData || {}),
    buckleStyle: beltSpec.buckleStyle,
    beltHalfH: halfH,
    yBelt,
  };
  return geo;
}
