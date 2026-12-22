import * as THREE from 'three';

export const BAG_KINDS = Object.freeze([
  'backpack',
  'belt_bag',
  'crossbody',
  'shoulder',
  'tote',
  'handbag',
  'clutch',
]);

// Measured directly from canonical avatar_female_1.glb and avatar_male_1.glb in world meters
export const BAG_TORSO_FEMALE = [
  { y: 1.44, rx: 0.068, cz: 0.022, rzFront: 0.056, rzBack: 0.056 },
  { y: 1.40, rx: 0.162, cz: 0.016, rzFront: 0.068, rzBack: 0.068 },
  { y: 1.34, rx: 0.174, cz: 0.022, rzFront: 0.092, rzBack: 0.084 },
  { y: 1.25, rx: 0.172, cz: 0.048, rzFront: 0.128, rzBack: 0.114 },
  { y: 1.15, rx: 0.155, cz: 0.052, rzFront: 0.122, rzBack: 0.090 },
  { y: 1.05, rx: 0.146, cz: 0.050, rzFront: 0.114, rzBack: 0.090 },
  { y: 0.95, rx: 0.166, cz: 0.024, rzFront: 0.132, rzBack: 0.118 },
  { y: 0.82, rx: 0.186, cz: 0.016, rzFront: 0.120, rzBack: 0.116 },
  { y: 0.65, rx: 0.186, cz: 0.032, rzFront: 0.110, rzBack: 0.100 },
];

export const BAG_TORSO_MALE = [
  { y: 1.52, rx: 0.072, cz: 0.008, rzFront: 0.064, rzBack: 0.068 },
  { y: 1.48, rx: 0.182, cz: 0.004, rzFront: 0.082, rzBack: 0.092 },
  { y: 1.40, rx: 0.194, cz: 0.012, rzFront: 0.106, rzBack: 0.116 },
  { y: 1.30, rx: 0.188, cz: 0.026, rzFront: 0.126, rzBack: 0.142 },
  { y: 1.18, rx: 0.168, cz: 0.034, rzFront: 0.116, rzBack: 0.112 },
  { y: 1.08, rx: 0.152, cz: 0.042, rzFront: 0.106, rzBack: 0.104 },
  { y: 0.96, rx: 0.170, cz: 0.024, rzFront: 0.124, rzBack: 0.136 },
  { y: 0.86, rx: 0.184, cz: 0.018, rzFront: 0.114, rzBack: 0.114 },
  { y: 0.70, rx: 0.188, cz: 0.028, rzFront: 0.108, rzBack: 0.104 },
];

// Measured midline back spine surface z(y) from avatar_female_1.glb & avatar_male_1.glb
const BACK_SPINE_FEMALE = [
  { y: 1.40, z: -0.056 },
  { y: 1.32, z: -0.066 },
  { y: 1.24, z: -0.049 },
  { y: 1.16, z: -0.031 },
  { y: 1.08, z: -0.034 },
  { y: 1.00, z: -0.058 },
  { y: 0.92, z: -0.101 },
  { y: 0.86, z: -0.087 },
];

const BACK_SPINE_MALE = [
  { y: 1.44, z: -0.102 },
  { y: 1.36, z: -0.117 },
  { y: 1.28, z: -0.110 },
  { y: 1.20, z: -0.073 },
  { y: 1.12, z: -0.059 },
  { y: 1.04, z: -0.089 },
  { y: 0.96, z: -0.108 },
  { y: 0.90, z: -0.114 },
];

// Measured shoulder ridge crest y(z) across |x| ~ 0.085..0.125 (excluding hair)
const SHOULDER_CREST_FEMALE = [
  { z: -0.065, y: 1.372 },
  { z: -0.040, y: 1.398 },
  { z: -0.020, y: 1.416 },
  { z: 0.000, y: 1.422 },
  { z: 0.025, y: 1.416 },
  { z: 0.050, y: 1.406 },
  { z: 0.075, y: 1.388 },
  { z: 0.095, y: 1.352 },
];

const SHOULDER_CREST_MALE = [
  { z: -0.065, y: 1.504 },
  { z: -0.040, y: 1.524 },
  { z: -0.020, y: 1.532 },
  { z: 0.000, y: 1.532 },
  { z: 0.025, y: 1.526 },
  { z: 0.050, y: 1.494 },
  { z: 0.075, y: 1.474 },
  { z: 0.095, y: 1.440 },
];

function sampleCurve1D(pts, keyIn, keyOut, val) {
  if (val <= pts[0][keyIn]) return pts[0][keyOut];
  const last = pts[pts.length - 1];
  if (val >= last[keyIn]) return last[keyOut];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (val >= a[keyIn] && val <= b[keyIn]) {
      const t = (val - a[keyIn]) / Math.max(1e-5, b[keyIn] - a[keyIn]);
      return a[keyOut] * (1 - t) + b[keyOut] * t;
    }
  }
  return last[keyOut];
}

export function sampleBackSpineZ(y, isMale) {
  const pts = isMale ? BACK_SPINE_MALE : BACK_SPINE_FEMALE;
  if (y >= pts[0].y) return pts[0].z;
  const last = pts[pts.length - 1];
  if (y <= last.y) return last.z;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (y <= a.y && y >= b.y) {
      const t = (a.y - y) / Math.max(1e-5, a.y - b.y);
      return a.z * (1 - t) + b.z * t;
    }
  }
  return last.z;
}

export function sampleShoulderCrestY(xAbs, z, isMale) {
  const baseY = sampleCurve1D(isMale ? SHOULDER_CREST_MALE : SHOULDER_CREST_FEMALE, 'z', 'y', z);
  // Trapezius rises closer to neck midline (|x| < 0.095)
  const trapLift = Math.max(0, 0.098 - xAbs) * (isMale ? 0.55 : 0.65);
  return baseY + trapLift;
}

function sampleTorso(y, isMale) {
  const profile = isMale ? BAG_TORSO_MALE : BAG_TORSO_FEMALE;
  if (y >= profile[0].y) return { ...profile[0] };
  const last = profile[profile.length - 1];
  if (y <= last.y) return { ...last };
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i];
    const b = profile[i + 1];
    if (y <= a.y && y >= b.y) {
      const t = (a.y - y) / (a.y - b.y);
      return {
        y,
        rx: a.rx + (b.rx - a.rx) * t,
        cz: a.cz + (b.cz - a.cz) * t,
        rzFront: a.rzFront + (b.rzFront - a.rzFront) * t,
        rzBack: a.rzBack + (b.rzBack - a.rzBack) * t,
      };
    }
  }
  return { ...last };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function collectGarmentText(garment) {
  if (!garment) return '';
  if (typeof garment === 'string') return garment.toLowerCase();
  const raw = garment.rawItem || {};
  return [
    garment.title,
    garment.name,
    garment.friendly_name,
    garment.item_type,
    garment.subcategory,
    garment.category,
    garment.caption,
    garment.description,
    raw.title,
    raw.name,
    raw.friendly_name,
    raw.item_type,
    raw.subcategory,
    raw.category,
    raw.caption,
    raw.description,
    Array.isArray(garment.tags) ? garment.tags.join(' ') : '',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/**
 * Classifies a bag item into its 3D anatomical archetype and silhouette spec.
 */
export function resolveBagSpec(garment, aspect = 0.85) {
  const text = collectGarmentText(garment);
  const safeAspect = clamp(Number.isFinite(aspect) ? aspect : 0.85, 0.52, 1.85);

  let kind = 'handbag';

  if (
    /(?:(?:^|[^\p{L}\p{N}])(?:back\s*pack|rucksack|knapsack|daypack|school\s*bag|bookbag|drawstring\s*bag|[הו]?(?:תיק\s*גב|תרמיל|תיק\s*טיולים|תיק\s*בית\s*ספר)|mochila|sac\s*[àa]\s*dos|рюкзак|حقيبة\s*ظهر)(?=$|[^\p{L}\p{N}])|双肩包|背包|リュック|백팩)/iu.test(
      text
    )
  ) {
    kind = 'backpack';
  } else if (
    /(?:(?:^|[^\p{L}\p{N}])(?:belt\s*bag|fanny\s*pack|bum\s*bag|waist\s*bag|hip\s*bag|waist\s*pouch|[הו]?(?:פאוץ['׳]?|תיק\s*מותן)|riñonera|sac\s*banane|bauchtasche|поясная\s*сумка)(?=$|[^\p{L}\p{N}])|腰包|ボディバッグ|ウエストポーチ|힙색)/iu.test(
      text
    )
  ) {
    kind = 'belt_bag';
  } else if (
    /(?:(?:^|[^\p{L}\p{N}])(?:clutch|evening\s*bag|minaudi[eè]re|wristlet|envelope\s*bag|wallet|coin\s*purse|cardholder|[הו]?(?:קלאץ['׳]?|תיק\s*ערב|ארנק)|pochette|abendtasche|клатч)(?=$|[^\p{L}\p{N}])|手拿包|クラッチ|클러치)/iu.test(
      text
    )
  ) {
    kind = 'clutch';
  } else if (
    /(?:(?:^|[^\p{L}\p{N}])(?:cross[\s-]?body|messenger|sling\s*bag|camera\s*bag|courier\s*bag|satchel\s*cross|[הו]?(?:תיק\s*צד|הצלב|אלכסון|מסנג['׳]?ר)|bandolera|bandoulière|umhängetasche)(?=$|[^\p{L}\p{N}])|斜挎包|ショルダーバッグ|크로스백)/iu.test(
      text
    )
  ) {
    kind = 'crossbody';
  } else if (
    /(?:(?:^|[^\p{L}\p{N}])(?:tote|shopper|beach\s*bag|market\s*bag|basket\s*bag|straw\s*bag|raffia\s*bag|weekender|duffel|duffle|carryall|gym\s*bag|barrel\s*bag|[הו]?(?:תיק\s*נשיאה|טוט|שופר|תיק\s*ים|תיק\s*סל|סל\s*קש|צ['׳]?ימידן|תיק\s*ספורט)|cabas|capazo|sac\s*panier|borsa\s*a\s*cesto|mandtas|korbtasche|сумка-шоппер)(?=$|[^\p{L}\p{N}])|托特包|トート|토트백)/iu.test(
      text
    )
  ) {
    kind = 'tote';
  } else if (
    /(?:(?:^|[^\p{L}\p{N}])(?:shoulder\s*bag|hobo|baguette|underarm|crescent\s*bag|bucket\s*bag|[הו]?(?:תיק\s*כתף|הובו|בגט|תיק\s*באקט)|bolso\s*de\s*hombro|sac\s*épaule|schultertasche)(?=$|[^\p{L}\p{N}])|单肩包|腋下包|숄더백)/iu.test(
      text
    )
  ) {
    kind = 'shoulder';
  } else if (
    /(?:(?:^|[^\p{L}\p{N}])(?:handbag|satchel|top[\s-]?handle|purse|doctor\s*bag|bowling\s*bag|frame\s*bag|briefcase|kelly|birkin|[הו]?(?:תיק\s*יד|תיק\s*עור|תיק\s*קלאסי)|sac\s*[àa]\s*main|handtasche|портфель)(?=$|[^\p{L}\p{N}])|手提包|ハンドバッグ|핸드백)/iu.test(
      text
    )
  ) {
    kind = 'handbag';
  } else if (safeAspect < 0.72) {
    kind = 'tote';
  } else if (safeAspect > 1.48) {
    kind = 'clutch';
  }

  const hardwareTone = /(?:gold|brass|bronze|champagne|gilt|זהב|ברונזה|נחושת)/iu.test(text)
    ? 'gold'
    : 'silver';
  const hasFlap =
    kind === 'crossbody' ||
    kind === 'clutch' ||
    /(?:flap|envelope|satchel|messenger|turnlock|קלאפ|דש|מעטפה)/iu.test(text);
  const hasFrontPocket =
    kind === 'backpack' ||
    /(?:pocket|cargo|front\s*zip|compartment|כיס)/iu.test(text);
  const isHobo = /(?:hobo|crescent|baguette|סירה|חצי\s*ירח|הובו|בגט)/iu.test(text);
  const hasWristLoop =
    kind === 'clutch' && /(?:wristlet|wrist\s*strap|loop|לולאה)/iu.test(text);
  // Totes carry by hand/two top handles unless explicitly described with a crossbody/shoulder strap
  const hasLongShoulderStrap =
    kind === 'crossbody' ||
    kind === 'shoulder' ||
    (kind === 'tote' &&
      /(?:cross[\s-]?body\s*tote|with\s+shoulder\s*strap|convertible\s+tote|רצועת\s*כתף)/iu.test(text));

  return {
    kind,
    aspect: safeAspect,
    hardwareTone,
    hasFlap,
    hasFrontPocket,
    isHobo,
    hasWristLoop,
    hasLongShoulderStrap,
  };
}

/**
 * Extracts clean body & strap accent colors from cutout pixels.
 */
export function extractBagPhotoLayout(rgbaData, effW, effH, dominantHex = '#3b2f2a') {
  const fallback = {
    bodyColor: dominantHex || '#3b2f2a',
    strapColor: dominantHex || '#2b221e',
    accentDark: '#1c1917',
    widthRatio: 1.0,
    bodyScale: 1.0,
    bodyAspect: 1.0,
  };
  if (!rgbaData || effW < 8 || effH < 8) return fallback;

  // Separate thin top handles/straps from the dense main bag body using per-row opaque counts & runs
  const rowOpaque = new Int32Array(effH);
  const rowMinX = new Int32Array(effH).fill(-1);
  const rowMaxX = new Int32Array(effH).fill(-1);
  const rowRuns = new Int32Array(effH);
  let maxRowOpaque = 0;

  for (let y = 0; y < effH; y++) {
    const rowOff = y * effW * 4;
    let cnt = 0;
    let l = -1;
    let r = -1;
    let inRun = false;
    let runs = 0;
    let gapLen = 0;
    for (let x = 0; x < effW; x++) {
      const a = rgbaData[rowOff + x * 4 + 3];
      const pr = rgbaData[rowOff + x * 4];
      const pg = rgbaData[rowOff + x * 4 + 1];
      const pb = rgbaData[rowOff + x * 4 + 2];
      const fg = a > 120 && !(a < 230 && pr > 246 && pg > 246 && pb > 246);
      if (fg) {
        cnt++;
        if (l < 0) l = x;
        r = x;
        if (!inRun) {
          inRun = true;
          runs++;
        }
        gapLen = 0;
      } else if (inRun) {
        gapLen++;
        if (gapLen >= Math.max(2, Math.round(effW * 0.04))) {
          inRun = false;
        }
      }
    }
    rowOpaque[y] = cnt;
    rowMinX[y] = l;
    rowMaxX[y] = r;
    rowRuns[y] = runs;
    if (cnt > maxRowOpaque) maxRowOpaque = cnt;
  }

  let bodyMinY = effH;
  let bodyMaxY = -1;
  let bodyMinX = effW;
  let bodyMaxX = -1;
  const denseThresh = Math.max(3, maxRowOpaque * 0.52);
  for (let y = 0; y < effH; y++) {
    const spanW = rowMaxX[y] >= rowMinX[y] ? rowMaxX[y] - rowMinX[y] + 1 : 0;
    const fillDensity = spanW > 0 ? rowOpaque[y] / spanW : 0;
    // Ignore upper split handle arches or thin single-strap rows
    const isUpperHandleRow = y < effH * 0.48 && rowRuns[y] >= 2 && fillDensity < 0.62;
    if (rowOpaque[y] >= denseThresh && !isUpperHandleRow) {
      if (y < bodyMinY) bodyMinY = y;
      if (y > bodyMaxY) bodyMaxY = y;
      if (rowMinX[y] >= 0 && rowMinX[y] < bodyMinX) bodyMinX = rowMinX[y];
      if (rowMaxX[y] > bodyMaxX) bodyMaxX = rowMaxX[y];
    }
  }

  let bodyAspect = 1.0;
  let bodyScale = 1.0;
  if (bodyMaxY > bodyMinY + 2 && bodyMaxX > bodyMinX + 2) {
    const bodyW = bodyMaxX - bodyMinX + 1;
    const bodyH = bodyMaxY - bodyMinY + 1;
    bodyAspect = Number(clamp(bodyW / Math.max(1, bodyH), 0.45, 2.2).toFixed(3));
    const normW = bodyW / effW;
    const normH = bodyH / effH;
    // Normalized visual mass factor anchored around a canonical mid-size bag (~0.72 x 0.68)
    bodyScale = Number(clamp(Math.sqrt((normW * normH) / (0.72 * 0.68)), 0.78, 1.28).toFixed(3));
  }

  const rBins = [];
  const gBins = [];
  const bBins = [];
  let rowWidths = 0;
  let rowSamples = 0;
  const stride = Math.max(1, Math.floor(Math.min(effW, effH) / 48));
  const sampleY0 = bodyMaxY > bodyMinY ? bodyMinY : Math.floor(effH * 0.28);
  const sampleY1 = bodyMaxY > bodyMinY ? bodyMaxY : Math.floor(effH * 0.88);

  for (let y = sampleY0; y < sampleY1; y += stride) {
    let minX = effW;
    let maxX = -1;
    const rowOff = y * effW * 4;
    for (let x = 0; x < effW; x += stride) {
      const a = rgbaData[rowOff + x * 4 + 3];
      if (a > 210) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        const r = rgbaData[rowOff + x * 4];
        const g = rgbaData[rowOff + x * 4 + 1];
        const b = rgbaData[rowOff + x * 4 + 2];
        if (r < 246 || g < 246 || b < 246) {
          rBins.push(r);
          gBins.push(g);
          bBins.push(b);
        }
      }
    }
    if (maxX > minX) {
      rowWidths += (maxX - minX) / effW;
      rowSamples++;
    }
  }

  if (rBins.length === 0) return { ...fallback, bodyScale, bodyAspect };
  rBins.sort((a, b) => a - b);
  gBins.sort((a, b) => a - b);
  bBins.sort((a, b) => a - b);
  const mid = Math.floor(rBins.length / 2);
  const mr = rBins[mid];
  const mg = gBins[mid];
  const mb = bBins[mid];
  const toHex = (r, g, b) =>
    `#${[r, g, b].map((c) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0')).join('')}`;

  const bodyColor = toHex(mr, mg, mb);
  const strapColor = toHex(mr * 0.78, mg * 0.78, mb * 0.78);
  const accentDark = toHex(mr * 0.62, mg * 0.62, mb * 0.62);
  const widthRatio = rowSamples > 0 ? clamp(rowWidths / rowSamples, 0.45, 1.0) : 1.0;

  return { bodyColor, strapColor, accentDark, widthRatio, bodyScale, bodyAspect };
}

/**
 * Extracts row-by-row left/right contour and UV crop bounds from `shellMask`
 * so every 3D bag preserves its exact 2D cutout silhouette and separates
 * top handles from the main bag body when present in the product photo.
 */
export function extractBagSilhouetteProfile(shellMask, kind = 'handbag', fullAspect = 0.85, nSamples = 20) {
  if (!shellMask || !Array.isArray(shellMask.runsByRow) || !shellMask.nx || !shellMask.ny) {
    return null;
  }
  const { runsByRow, nx, ny } = shellMask;
  const spans = new Array(ny + 1).fill(null);

  for (let j = 0; j <= ny; j++) {
    const runs = runsByRow[j];
    if (!runs || runs.length === 0) continue;
    let rMin = Infinity;
    let rMax = -Infinity;
    for (let k = 0; k < runs.length; k++) {
      if (runs[k][0] < rMin) rMin = runs[k][0];
      if (runs[k][1] > rMax) rMax = runs[k][1];
    }
    const totalW = rMax - rMin;
    if (totalW > 0.4) {
      let gapW = 0;
      if (runs.length >= 2) {
        gapW = Math.max(0, runs[1][0] - runs[0][1]);
      }
      spans[j] = { rMin, rMax, totalW, nRuns: runs.length, gapW };
    }
  }

  let jFirst = 0;
  while (jFirst <= ny && !spans[jFirst]) jFirst++;
  let jLast = ny;
  while (jLast >= 0 && !spans[jLast]) jLast--;
  if (jLast - jFirst < 4) return null;

  // Inspect middle-lower body to determine median body width & centerline
  const lowerMidWidths = [];
  const lowerMidCenters = [];
  const jMid0 = jFirst + Math.floor((jLast - jFirst) * 0.42);
  const jMid1 = jFirst + Math.floor((jLast - jFirst) * 0.86);
  for (let j = jMid0; j <= jMid1; j++) {
    if (!spans[j]) continue;
    lowerMidWidths.push(spans[j].totalW);
    lowerMidCenters.push(0.5 * (spans[j].rMin + spans[j].rMax) / nx);
  }
  if (lowerMidWidths.length === 0) return null;
  lowerMidWidths.sort((a, b) => a - b);
  lowerMidCenters.sort((a, b) => a - b);
  const medianW = lowerMidWidths[Math.floor(lowerMidWidths.length / 2)];
  const centerU = lowerMidCenters[Math.floor(lowerMidCenters.length / 2)];

  // Skip upper rows containing separated photo handle arches (tote/handbag/shoulder/crossbody)
  // or thin floating strap tips so handles are sculpted in 3D and not pasted onto the body.
  const mayHaveTopHandles = ['tote', 'handbag', 'shoulder', 'crossbody'].includes(kind);
  const minContinuousFrac = mayHaveTopHandles ? 0.76 : 0.24;
  const jScanLimit = jFirst + Math.floor((jLast - jFirst) * (mayHaveTopHandles ? 0.46 : 0.16));

  let jBodyTop = jFirst;
  let handleAnchorHalfSpan = 0.24;
  let handleRowsFound = 0;
  let sumHandleSpan = 0;

  for (let j = jFirst; j <= jScanLimit; j++) {
    const s = spans[j];
    if (!s) continue;
    const isSplitHandles =
      mayHaveTopHandles && s.nRuns >= 2 && s.gapW > medianW * 0.12;
    const isNarrowStrayTip = s.totalW < medianW * minContinuousFrac;
    if (isSplitHandles || isNarrowStrayTip) {
      if (isSplitHandles) {
        sumHandleSpan += (s.rMax - s.rMin) / Math.max(1e-4, medianW);
        handleRowsFound++;
      }
      jBodyTop = j + 1;
      continue;
    }
    break;
  }

  // Ensure valid minimum body height
  if (jLast - jBodyTop < Math.max(4, Math.floor((jLast - jFirst) * 0.35))) {
    jBodyTop = jFirst;
  }
  if (handleRowsFound > 0) {
    handleAnchorHalfSpan = clamp((sumHandleSpan / handleRowsFound) * 0.38, 0.16, 0.34);
  }

  // Fill any interior missing rows inside [jBodyTop .. jLast]
  const uLeftRaw = [];
  const uRightRaw = [];
  const jRows = [];
  for (let k = 0; k <= nSamples; k++) {
    const tv = k / nSamples; // 0 bottom .. 1 top
    const jFloat = jLast * (1 - tv) + jBodyTop * tv;
    const jIdx = clamp(Math.round(jFloat), jBodyTop, jLast);
    let s = spans[jIdx];
    if (!s) {
      for (let d = 1; d <= 6 && !s; d++) {
        if (jIdx - d >= jBodyTop && spans[jIdx - d]) s = spans[jIdx - d];
        else if (jIdx + d <= jLast && spans[jIdx + d]) s = spans[jIdx + d];
      }
    }
    const uL = s ? clamp(s.rMin / nx, 0.0, 0.96) : Math.max(0.05, centerU - 0.35);
    const uR = s ? clamp(s.rMax / nx, uL + 0.04, 1.0) : Math.min(0.95, centerU + 0.35);
    uLeftRaw.push(uL);
    uRightRaw.push(uR);
    jRows.push(jFloat);
  }

  // Mild 3-tap smoothing on interior silhouette edges (preserving endpoints)
  const uLeft = uLeftRaw.slice();
  const uRight = uRightRaw.slice();
  for (let k = 1; k < nSamples; k++) {
    uLeft[k] = 0.25 * uLeftRaw[k - 1] + 0.5 * uLeftRaw[k] + 0.25 * uLeftRaw[k + 1];
    uRight[k] = 0.25 * uRightRaw[k - 1] + 0.5 * uRightRaw[k] + 0.25 * uRightRaw[k + 1];
  }

  let maxSpanU = 0.08;
  for (let k = 0; k <= nSamples; k++) {
    maxSpanU = Math.max(maxSpanU, uRight[k] - uLeft[k]);
  }

  const slices = [];
  for (let k = 0; k <= nSamples; k++) {
    const uL = uLeft[k];
    const uR = uRight[k];
    const xLeftRel = clamp((uL - centerU) / maxSpanU, -0.68, 0.05);
    const xRightRel = clamp((uR - centerU) / maxSpanU, -0.05, 0.68);
    const vImg = clamp(1.0 - jRows[k] / ny, 0.015, 0.985);
    // Inset horizontal UV cleanly inside opaque cutout mask so seams & gussets stay pattern-clean
    const span = uR - uL;
    const inset = clamp(span * 0.04, 0.012, 0.036);
    slices.push({
      tv: k / nSamples,
      xLeftRel,
      xRightRel,
      uL_uv: clamp(uL + inset, 0.004, 0.994),
      uR_uv: clamp(uR - inset, 0.006, 0.996),
      v_uv: vImg,
    });
  }

  const bodyFracH = Math.max(0.25, (jLast - jBodyTop) / ny);
  const bodyAspect = clamp((maxSpanU * fullAspect) / bodyFracH, 0.45, 2.0);

  return {
    slices,
    bodyAspect,
    handleAnchorHalfSpan,
  };
}

function buildFallbackProfile({
  topWidthRatio = 0.95,
  cornerRoundness = 0.08,
  nSamples = 20,
}) {
  const slices = [];
  for (let k = 0; k <= nSamples; k++) {
    const tv = k / nSamples;
    const endRound =
      tv < cornerRoundness
        ? 0.84 + 0.16 * Math.sin((tv / cornerRoundness) * Math.PI * 0.5)
        : tv > 1 - cornerRoundness
          ? 0.86 + 0.14 * Math.sin(((1 - tv) / cornerRoundness) * Math.PI * 0.5)
          : 1.0;
    const halfSpan = 0.5 * (1 - tv + tv * topWidthRatio) * endRound;
    slices.push({
      tv,
      xLeftRel: -halfSpan,
      xRightRel: halfSpan,
      uL_uv: 0.5 - halfSpan * 0.94,
      uR_uv: 0.5 + halfSpan * 0.94,
      v_uv: 0.04 + 0.92 * tv,
    });
  }
  return slices;
}

function makeTransform(posArr, dirRight, dirUp, dirFront) {
  const m = new THREE.Matrix4();
  m.makeBasis(dirRight, dirUp, dirFront);
  m.setPosition(posArr[0], posArr[1], posArr[2]);
  return m;
}

/**
 * Low-level mesh collector supporting 4 distinct material groups:
 *   0 = front photo panel (mapped directly across authentic cutout silhouette)
 *   1 = gusset / back / base
 *   2 = straps / handles / belt
 *   3 = metallic hardware (zippers, clasps, D-rings, buckles)
 */
function createCollector() {
  const positions = [];
  const uvs = [];
  const weights = [];
  const buckets = [[], [], [], []];
  const vTmp = new THREE.Vector3();

  function addVertex(x, y, z, u, v, deformWeight = 0.0, transform = null) {
    vTmp.set(x, y, z);
    if (transform) vTmp.applyMatrix4(transform);
    const idx = positions.length / 3;
    positions.push(vTmp.x, vTmp.y, vTmp.z);
    uvs.push(u, v);
    weights.push(deformWeight);
    return idx;
  }

  function addTri(matIdx, a, b, c) {
    buckets[matIdx].push(a, b, c);
  }

  function addQuad(matIdx, a, b, c, d) {
    buckets[matIdx].push(a, b, c, a, c, d);
  }

  /**
   * Builds a single watertight 3D volumetric bag body whose (x, y) outline follows
   * `profileSlices` (either extracted from `shellMask` or fallback parametric outline).
   * Front half-shell faces (`cos(theta) > 0.12`) use Material 0 with exact planar cutout UVs;
   * side gussets, back wall, and end caps share welded vertices in Material 1.
   */
  function appendSilhouetteBagBody({
    profileSlices,
    width,
    height,
    depth,
    topDepthRatio = 0.80,
    topArchDome = 0.0,
    hoboDip = 0.0,
    backToFrontCurvature = 0.0,
    frontDome = 0.008,
    backWallOffsetFn = null,
    transform = null,
    deformWeight = 0.0,
    nx = 26,
  }) {
    const slices = profileSlices && profileSlices.length >= 4
      ? profileSlices
      : buildFallbackProfile({});
    const ny = slices.length - 1;
    const hh = height * 0.5;
    const hd0 = depth * 0.5;
    const shellRings = [];

    for (let i = 0; i <= ny; i++) {
      const s = slices[i];
      const tv = s.tv;
      const yBase = -hh + tv * height;
      const xL = s.xLeftRel * width;
      const xR = s.xRightRel * width;
      const sliceW = Math.max(0.015, xR - xL);
      const xMid = 0.5 * (xL + xR);

      const endPinchD =
        tv < 0.08
          ? 0.82 + 0.18 * (tv / 0.08)
          : tv > 0.92
            ? 0.84 + 0.16 * ((1 - tv) / 0.08)
            : 1.0;
      const hd = hd0 * (1 - tv + tv * topDepthRatio) * endPinchD;
      const backZOff = backWallOffsetFn ? backWallOffsetFn(tv, yBase) : 0.0;

      const ring = [];
      for (let j = 0; j <= nx; j++) {
        const tu = j / nx;
        const theta = -Math.PI + tu * Math.PI * 2; // 0 = +Z front center, +-PI = -Z back
        const st = Math.sin(theta);
        const ct = Math.cos(theta);

        // Superellipse distribution across slice width & depth
        const uSigned = Math.sign(st) * Math.pow(Math.abs(st), 0.72); // -1 .. +1
        const uNorm = 0.5 + 0.5 * uSigned; // 0 left .. 1 right
        const lx = xL + sliceW * uNorm;
        const xNorm = clamp((lx - xMid) / (sliceW * 0.5), -1, 1);

        let lz;
        if (ct >= 0) {
          lz =
            hd * Math.pow(Math.max(0, ct), 0.42) +
            frontDome * (1 - xNorm * xNorm * 0.55) -
            backToFrontCurvature * xNorm * xNorm;
        } else {
          lz =
            -hd * Math.pow(Math.max(0, -ct), 0.42) +
            backZOff -
            backToFrontCurvature * xNorm * xNorm;
        }

        const topInfluence = Math.max(0, (tv - 0.55) / 0.45);
        const ly =
          yBase +
          topInfluence * (topArchDome * (1 - xNorm * xNorm) - hoboDip * (1 - xNorm * xNorm));

        // UV: front & back share proportional 1:1 horizontal spacing across [uL_uv..uR_uv]
        // while side gussets (`ct < 0` near +-pi/2) progress steadily in depth so motifs never stretch flat.
        const uvSpan = s.uR_uv - s.uL_uv;
        let uUv;
        if (ct >= 0) {
          uUv = s.uL_uv + uvSpan * uNorm;
        } else {
          // Near side gusset (`ct` near 0), smoothly sweep inward ~18% over gusset thickness then align 1:1 across back
          const sideEdge = st >= 0 ? s.uR_uv : s.uL_uv;
          const midBackU = s.uL_uv + uvSpan * uNorm;
          const gussetDepthBlend = clamp(-ct / 0.55, 0, 1);
          const gussetSwipe = (st >= 0 ? -0.16 : 0.16) * uvSpan * (1 - Math.abs(ct)) * 0.5;
          uUv = clamp(sideEdge * (1 - gussetDepthBlend) + midBackU * gussetDepthBlend + gussetSwipe, s.uL_uv, s.uR_uv);
        }
        const vUv = s.v_uv;

        const vIdx = addVertex(lx, ly, lz, uUv, vUv, deformWeight, transform);
        ring.push({ idx: vIdx, ct });
      }
      shellRings.push(ring);
    }

    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nx; j++) {
        const a = shellRings[i][j];
        const b = shellRings[i][j + 1];
        const c = shellRings[i + 1][j];
        const d = shellRings[i + 1][j + 1];
        const avgCt = 0.25 * (a.ct + b.ct + c.ct + d.ct);
        // Front face triangles -> Mat 0 (clean photo texture); side gussets & back -> Mat 1 (synthesized pattern)
        const matIdx = avgCt > 0.14 ? 0 : 1;
        addQuad(matIdx, a.idx, b.idx, d.idx, c.idx);
      }
    }

    // Bottom & top watertight end caps (Material 1) carrying patterned interior UVs
    for (const [isTop, sliceIdx] of [
      [false, 0],
      [true, ny],
    ]) {
      const s = slices[sliceIdx];
      const ring = shellRings[sliceIdx];
      const cx = 0.5 * (s.xLeftRel + s.xRightRel) * width;
      const capY = isTop ? hh + topArchDome * 0.5 - hoboDip * 0.5 : -hh;
      const backZOff = backWallOffsetFn ? backWallOffsetFn(s.tv, capY) * 0.5 : 0.0;
      const uCapMid = 0.5 * (s.uL_uv + s.uR_uv);
      const vCapCenter = isTop ? Math.max(0.06, s.v_uv - 0.08) : Math.min(0.94, s.v_uv + 0.08);
      const centerIdx = addVertex(
        cx,
        capY,
        backZOff,
        uCapMid,
        vCapCenter,
        deformWeight,
        transform
      );
      for (let j = 0; j < nx; j++) {
        const p0 = ring[j].idx;
        const p1 = ring[j + 1].idx;
        if (isTop) {
          addTri(1, centerIdx, p0, p1);
        } else {
          addTri(1, centerIdx, p1, p0);
        }
      }
    }
  }

  /**
   * Appends a smaller rounded sculptural box (hardware bar, clasp, buckle, or D-ring).
   */
  function appendBox({
    matIdx,
    cx,
    cy,
    cz,
    w,
    h,
    d,
    transform = null,
    deformWeight = 0.0,
    chamfer = 0.18,
  }) {
    const hw = w * 0.5;
    const hh = h * 0.5;
    const hd = d * 0.5;
    const nSeg = 12;
    const nStack = 4;
    const rings = [];
    for (let i = 0; i <= nStack; i++) {
      const tv = i / nStack;
      const ly = cy - hh + tv * h;
      const edgeT = tv === 0 || tv === 1 ? 1 - chamfer : 1.0;
      const ring = [];
      for (let j = 0; j <= nSeg; j++) {
        const tu = j / nSeg;
        const th = -Math.PI + tu * Math.PI * 2;
        const sx = Math.sign(Math.sin(th)) * Math.pow(Math.abs(Math.sin(th)), 0.45);
        const sz = Math.sign(Math.cos(th)) * Math.pow(Math.abs(Math.cos(th)), 0.45);
        ring.push(
          addVertex(
            cx + hw * edgeT * sx,
            ly,
            cz + hd * edgeT * sz,
            tu,
            tv,
            deformWeight,
            transform
          )
        );
      }
      rings.push(ring);
    }
    for (let i = 0; i < nStack; i++) {
      for (let j = 0; j < nSeg; j++) {
        addQuad(matIdx, rings[i][j], rings[i][j + 1], rings[i + 1][j + 1], rings[i + 1][j]);
      }
    }
    const botC = addVertex(cx, cy - hh, cz, 0.5, 0, deformWeight, transform);
    const topC = addVertex(cx, cy + hh, cz, 0.5, 1, deformWeight, transform);
    for (let j = 0; j < nSeg; j++) {
      addTri(matIdx, botC, rings[0][j + 1], rings[0][j]);
      addTri(matIdx, topC, rings[nStack][j], rings[nStack][j + 1]);
    }
  }

  /**
   * Appends a beveled ribbon strap extruded along a centerline point+normal spine.
   */
  function appendRibbonPath({ stations, matIdx = 2, capEnds = true }) {
    if (!stations || stations.length < 2) return;
    const rings = [];
    const tan = new THREE.Vector3();
    const binorm = new THREE.Vector3();
    const norm = new THREE.Vector3();

    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      const pPrev = stations[Math.max(0, i - 1)].pos;
      const pNext = stations[Math.min(stations.length - 1, i + 1)].pos;
      tan.subVectors(pNext, pPrev);
      if (tan.lengthSq() < 1e-8) tan.set(0, 1, 0);
      tan.normalize();

      norm.copy(s.normal || new THREE.Vector3(0, 0, 1));
      norm.addScaledVector(tan, -norm.dot(tan));
      if (norm.lengthSq() < 1e-8) {
        norm.set(1, 0, 0).cross(tan);
        if (norm.lengthSq() < 1e-8) norm.set(0, 0, 1).cross(tan);
      }
      norm.normalize();

      binorm.crossVectors(tan, norm).normalize();

      const hw = s.halfWidth ?? 0.011;
      const ht = s.halfThick ?? 0.0025;
      const dw = s.deformWeight ?? 1.0;
      const tv = i / (stations.length - 1);

      const corners = [
        [-hw, ht],
        [hw, ht],
        [hw, -ht],
        [-hw, -ht],
      ];
      const ring = corners.map(([bMul, nMul], ci) => {
        const vx = s.pos.x + binorm.x * bMul + norm.x * nMul;
        const vy = s.pos.y + binorm.y * bMul + norm.y * nMul;
        const vz = s.pos.z + binorm.z * bMul + norm.z * nMul;
        return addVertex(vx, vy, vz, ci / 4, tv, dw, null);
      });
      ring.push(ring[0]);
      rings.push(ring);
    }

    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < 4; j++) {
        addQuad(matIdx, rings[i][j], rings[i][j + 1], rings[i + 1][j + 1], rings[i + 1][j]);
      }
    }
    if (capEnds) {
      addQuad(matIdx, rings[0][3], rings[0][2], rings[0][1], rings[0][0]);
      const last = rings[rings.length - 1];
      addQuad(matIdx, last[0], last[1], last[2], last[3]);
    }
  }

  /**
   * Appends a smooth tubular arched handle (totes, handbags, backpack top grab loop).
   */
  function appendArchHandle({
    pLeft,
    pRight,
    archHeight,
    zLean = 0,
    xLean = 0,
    radius = 0.0055,
    nArc = 16,
    nRadial = 8,
    transform = null,
    deformWeight = 0.0,
    matIdx = 2,
  }) {
    const centerPts = [];
    for (let i = 0; i <= nArc; i++) {
      const t = i / nArc;
      const lift = Math.sin(t * Math.PI);
      const px = pLeft[0] * (1 - t) + pRight[0] * t + xLean * lift;
      const py = pLeft[1] * (1 - t) + pRight[1] * t + archHeight * lift;
      const pz = pLeft[2] * (1 - t) + pRight[2] * t + zLean * lift;
      centerPts.push(new THREE.Vector3(px, py, pz));
    }

    const rings = [];
    const tan = new THREE.Vector3();
    const n1 = new THREE.Vector3();
    const n2 = new THREE.Vector3();
    const refUp = new THREE.Vector3(0, 0, 1);

    for (let i = 0; i <= nArc; i++) {
      const pPrev = centerPts[Math.max(0, i - 1)];
      const pNext = centerPts[Math.min(nArc, i + 1)];
      tan.subVectors(pNext, pPrev).normalize();
      if (Math.abs(tan.dot(refUp)) > 0.92) {
        n1.set(1, 0, 0).cross(tan).normalize();
      } else {
        n1.copy(refUp).cross(tan).normalize();
      }
      n2.crossVectors(tan, n1).normalize();

      const ring = [];
      for (let j = 0; j <= nRadial; j++) {
        const theta = (j / nRadial) * Math.PI * 2;
        const ox = (n1.x * Math.cos(theta) + n2.x * Math.sin(theta)) * radius;
        const oy = (n1.y * Math.cos(theta) + n2.y * Math.sin(theta)) * radius;
        const oz = (n1.z * Math.cos(theta) + n2.z * Math.sin(theta)) * radius;
        ring.push(
          addVertex(
            centerPts[i].x + ox,
            centerPts[i].y + oy,
            centerPts[i].z + oz,
            j / nRadial,
            i / nArc,
            deformWeight,
            transform
          )
        );
      }
      rings.push(ring);
    }

    for (let i = 0; i < nArc; i++) {
      for (let j = 0; j < nRadial; j++) {
        addQuad(matIdx, rings[i][j], rings[i][j + 1], rings[i + 1][j + 1], rings[i + 1][j]);
      }
    }
  }

  function buildGeometry() {
    const geo = new THREE.BufferGeometry();
    const mergedIndices = [];
    geo.clearGroups();
    for (let m = 0; m < 4; m++) {
      if (buckets[m].length > 0) {
        geo.addGroup(mergedIndices.length, buckets[m].length, m);
        for (let k = 0; k < buckets[m].length; k++) {
          mergedIndices.push(buckets[m][k]);
        }
      }
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('deformWeight', new THREE.Float32BufferAttribute(weights, 1));
    geo.setIndex(mergedIndices);
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }

  return { appendSilhouetteBagBody, appendBox, appendRibbonPath, appendArchHandle, buildGeometry };
}

/**
 * Generates dense shoulder-crossing stations directly over the measured trapezius
 * crest so shoulder skin NEVER pokes through backpack/crossbody/shoulder straps.
 */
function buildShoulderSaddleStations({ xAbs, sideSign, clearance, isMale, halfWidth = 0.019 }) {
  const zStations = [-0.060, -0.040, -0.020, 0.000, 0.025, 0.048, 0.070];
  return zStations.map((z) => {
    const crestY = sampleShoulderCrestY(xAbs, z, isMale);
    const y = crestY + 0.013 + clearance;
    // Tilt ribbon outward slightly matching natural trapezius slope so inner edge sits high over clavicle
    const nVec = new THREE.Vector3(-sideSign * 0.22, 0.96, z * 1.4).normalize();
    return {
      pos: new THREE.Vector3(sideSign * xAbs, y, z),
      normal: nVec,
      halfWidth,
      halfThick: 0.0038,
      deformWeight: 1.0,
    };
  });
}

function buildBackpackGeometry({ isMale, spec, layerOffset, standalone, shellMask, bagLayout = null }) {
  const c = createCollector();
  const profileInfo = extractBagSilhouetteProfile(shellMask, 'backpack', spec.aspect);
  const effAspect = profileInfo
    ? profileInfo.bodyAspect
    : (Number.isFinite(bagLayout?.bodyAspect) ? bagLayout.bodyAspect : spec.aspect);
  const photoScale = Number.isFinite(bagLayout?.bodyScale) ? clamp(bagLayout.bodyScale, 0.80, 1.24) : 1.0;
  const aspectScaleW = clamp(0.88 + (effAspect - 0.78) * 0.34, 0.76, 1.15);
  const width = (isMale ? 0.30 : 0.275) * aspectScaleW * photoScale;
  const height = (isMale ? 0.375 : 0.350) * clamp(0.88 + 0.12 * photoScale, 0.86, 1.16);
  // Weighted bottom under gravity, tapering gently toward upper shoulder pull
  const depth = isMale ? 0.145 : 0.134;
  const profileSlices = profileInfo
    ? profileInfo.slices
    : buildFallbackProfile({ topWidthRatio: 0.80, cornerRoundness: 0.18 });

  if (standalone) {
    const tf = makeTransform(
      [-0.24, 0.82, 0.04],
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, 1)
    );
    c.appendSilhouetteBagBody({
      profileSlices,
      width,
      height,
      depth,
      topDepthRatio: 0.64,
      topArchDome: profileInfo ? 0.008 : 0.022,
      frontDome: 0.012,
      transform: tf,
      deformWeight: 0.0,
    });
    const topSlice = profileSlices[profileSlices.length - 1];
    const topMidX = 0.5 * (topSlice.xLeftRel + topSlice.xRightRel) * width;
    c.appendArchHandle({
      pLeft: [topMidX - 0.042, height * 0.5 + 0.004, -depth * 0.12],
      pRight: [topMidX + 0.042, height * 0.5 + 0.004, -depth * 0.12],
      archHeight: 0.048,
      radius: 0.0075,
      transform: tf,
    });
    for (const side of [-1, 1]) {
      const xS = side * width * 0.23;
      const stations = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const y = 0.82 + height * (0.40 - t * 0.80);
        const bulge = Math.sin(t * Math.PI) * 0.044;
        stations.push({
          pos: new THREE.Vector3(-0.24 + xS + side * bulge * 0.18, y, 0.04 - depth * 0.44 - bulge),
          normal: new THREE.Vector3(0, 0, -1),
          halfWidth: 0.020,
          halfThick: 0.0038,
          deformWeight: 0.0,
        });
      }
      c.appendRibbonPath({ stations, matIdx: 2 });
    }
    return c.buildGeometry();
  }

  // Gravity-aligned back hang height: lower weight settles toward mid/lower back while shoulder straps pull upper back snug
  const yTop = isMale ? 1.33 : 1.26;
  const yBot = yTop - height;
  const packCenterY = (yTop + yBot) * 0.5;
  const hd0 = depth * 0.5;
  const backPadGap = Math.max(0.005, layerOffset - 0.006);

  // Reference center Z anchored behind upper-mid back; inner backrest wall tracks sampleBackSpineZ(y)
  // so ZERO empty triangular air wedge opens between the backpack and avatar's spine!
  const refSpineZ = sampleBackSpineZ(yTop - height * 0.25, isMale);
  const packCenterZ = refSpineZ - backPadGap - hd0 * 0.86;

  // Decorative front face points away from avatar (-Z), with -X on viewer right -> no mirrored prints
  const tf = makeTransform(
    [0, packCenterY, packCenterZ],
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, -1)
  );

  // In local coords before rotation, `-lz` maps to world `+Z` (toward the avatar's back!).
  // Therefore shifting local `lzBack` so `packCenterZ - lzBack = sampleBackSpineZ(y) - backPadGap`:
  // => `lzBackTarget = packCenterZ - (sampleBackSpineZ(y) - backPadGap)`
  // Since `appendSilhouetteBagBody` uses `-hd + backWallOffsetFn`, `backWallOffsetFn = hd + (packCenterZ - (spineZ - backPadGap))`?
  // Wait: worldZ = packCenterZ - lz! So we want `packCenterZ - lz_back = spineZ - backPadGap`,
  // meaning `lz_back = packCenterZ - (spineZ - backPadGap)`.
  // Note spineZ > packCenterZ (closer to +Z), so `lz_back < 0`!
  const backWallOffsetFn = (tv, ly) => {
    const worldY = packCenterY + ly;
    const spineZ = sampleBackSpineZ(worldY, isMale);
    const desiredLocalZ = packCenterZ - (spineZ - backPadGap);
    const defaultLocalZ = -hd0 * (1 - tv + tv * 0.64);
    // Clamp so weighted lower pack hugs lumbar curve smoothly without flattening outer volume
    return Math.max(-0.045, Math.min(0.042, desiredLocalZ - defaultLocalZ));
  };

  c.appendSilhouetteBagBody({
    profileSlices,
    width,
    height,
    depth,
    topDepthRatio: 0.62, // Weighted gravity drape: fuller bottom, slimmer upper shoulder pull
    topArchDome: profileInfo ? 0.008 : 0.020,
    frontDome: 0.012,
    backWallOffsetFn,
    transform: tf,
    deformWeight: 0.0,
  });

  const topSlice = profileSlices[profileSlices.length - 1];
  const topMidX = 0.5 * (topSlice.xLeftRel + topSlice.xRightRel) * width;
  c.appendArchHandle({
    pLeft: [topMidX - 0.040, height * 0.5 + 0.004, -depth * 0.14],
    pRight: [topMidX + 0.040, height * 0.5 + 0.004, -depth * 0.14],
    archHeight: 0.046,
    radius: 0.007,
    transform: tf,
    deformWeight: 0.0,
  });

  // Metallic zipper slider near top rim
  c.appendBox({
    matIdx: 3,
    cx: topMidX,
    cy: height * 0.40,
    cz: depth * 0.34,
    w: width * 0.36,
    h: 0.006,
    d: 0.008,
    transform: tf,
    deformWeight: 0.0,
  });

  // Contoured twin shoulder straps with dense shoulder-crest coverage (`0` skin poke!)
  const strapXAbs = isMale ? 0.114 : 0.106;
  const chestStrapClear = Math.max(0.010, layerOffset * 0.65);

  for (const side of [-1, 1]) {
    const stations = [];
    // 1) Upper pack anchor rising diagonally to back of shoulder saddle (4 stations)
    const upperAnchorZ = sampleBackSpineZ(yTop - 0.03, isMale) - backPadGap - 0.006;
    const pBackAnchor = new THREE.Vector3(side * Math.min(width * 0.28, 0.078), yTop - 0.025, upperAnchorZ);
    const saddle = buildShoulderSaddleStations({
      xAbs: strapXAbs,
      sideSign: side,
      clearance: Math.max(0.008, layerOffset - 0.008),
      isMale,
      halfWidth: 0.019,
    });
    const firstSaddle = saddle[0].pos;
    for (let i = 0; i < 4; i++) {
      const t = i / 4;
      const x = pBackAnchor.x * (1 - t) + firstSaddle.x * t;
      const y = pBackAnchor.y * (1 - t) + firstSaddle.y * t;
      const slice = sampleTorso(y, isMale);
      const minSafeZ = Math.min(slice.cz - slice.rzBack, sampleBackSpineZ(y, isMale)) - 0.010;
      const zLin = pBackAnchor.z * (1 - t) + firstSaddle.z * t;
      stations.push({
        pos: new THREE.Vector3(x, y, Math.min(zLin, minSafeZ)),
        normal: new THREE.Vector3(side * 0.1, 0.3, -1).normalize(),
        halfWidth: 0.019,
        halfThick: 0.0038,
        deformWeight: 1.0,
      });
    }

    // 2) Dense measured shoulder ridge saddle (7 stations) -> zero skin poke-through!
    for (const st of saddle) {
      stations.push(st);
    }

    // 3) Down pectoral slope curving under arm into lower backpack corner (10 stations)
    const lastSaddle = saddle[saddle.length - 1].pos;
    const nFront = 9;
    for (let i = 1; i <= nFront; i++) {
      const t = i / nFront;
      const y = lastSaddle.y * (1 - t) + (yBot + 0.11) * t;
      const slice = sampleTorso(y, isMale);
      const x = side * (strapXAbs + (slice.rx - strapXAbs + chestStrapClear * 0.35) * Math.pow(t, 1.35));
      const ratioX = clamp(Math.abs(x) / Math.max(0.08, slice.rx), 0, 0.96);
      const zFrontSurf = slice.cz + (slice.rzFront + chestStrapClear) * Math.sqrt(Math.max(0.04, 1 - ratioX * ratioX));
      const zSideBlend = t > 0.65 ? (t - 0.65) / 0.35 : 0;
      const z = zFrontSurf * (1 - zSideBlend) + slice.cz * zSideBlend;
      stations.push({
        pos: new THREE.Vector3(x, y, z),
        normal: new THREE.Vector3(side * (0.2 + 0.8 * zSideBlend), 0.1 * (1 - t), 1 - zSideBlend).normalize(),
        halfWidth: 0.019 - t * 0.005,
        halfThick: 0.0034,
        deformWeight: 1.0,
      });
    }

    // 4) Underarm loop back into lower outer corner of backpack
    const lowerSpineZ = sampleBackSpineZ(yBot + 0.06, isMale) - backPadGap - 0.014;
    const pBotAnchor = new THREE.Vector3(side * (width * 0.40), yBot + 0.055, lowerSpineZ);
    const lastPos = stations[stations.length - 1].pos.clone();
    for (let i = 1; i <= 5; i++) {
      const t = i / 5;
      const x = lastPos.x * (1 - t) + pBotAnchor.x * t;
      const y = lastPos.y * (1 - t) + pBotAnchor.y * t;
      const slice = sampleTorso(y, isMale);
      const zLim = slice.cz - slice.rzBack - chestStrapClear;
      const z = Math.min(lastPos.z * (1 - t) + pBotAnchor.z * t, zLim + 0.025 * (1 - t));
      stations.push({
        pos: new THREE.Vector3(x, y, z),
        normal: new THREE.Vector3(side * 0.6, 0, -0.8).normalize(),
        halfWidth: 0.014,
        halfThick: 0.0032,
        deformWeight: 1.0,
      });
    }
    c.appendRibbonPath({ stations, matIdx: 2 });
  }

  return c.buildGeometry();
}

function buildBeltBagGeometry({ isMale, spec, layerOffset, standalone, shellMask, bagLayout = null }) {
  const c = createCollector();
  const profileInfo = extractBagSilhouetteProfile(shellMask, 'belt_bag', spec.aspect);
  const photoScale = Number.isFinite(bagLayout?.bodyScale) ? clamp(bagLayout.bodyScale, 0.82, 1.22) : 1.0;
  const effAspect = profileInfo
    ? profileInfo.bodyAspect
    : (Number.isFinite(bagLayout?.bodyAspect) ? bagLayout.bodyAspect : spec.aspect);
  const width = (isMale ? 0.22 : 0.20) * photoScale;
  const height = clamp(width / clamp(effAspect, 1.35, 2.4), 0.088, 0.132);
  const depth = 0.068;
  const profileSlices = profileInfo
    ? profileInfo.slices
    : buildFallbackProfile({ topWidthRatio: 1.05, cornerRoundness: 0.25 });

  if (standalone) {
    const tf = makeTransform(
      [-0.24, 0.82, 0.04],
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, 1)
    );
    c.appendSilhouetteBagBody({
      profileSlices,
      width,
      height,
      depth,
      topDepthRatio: 0.90,
      topArchDome: 0.006,
      backToFrontCurvature: 0.016,
      frontDome: 0.012,
      transform: tf,
    });
    c.appendBox({
      matIdx: 3,
      cx: 0,
      cy: height * 0.26,
      cz: depth * 0.48,
      w: width * 0.58,
      h: 0.007,
      d: 0.008,
      transform: tf,
    });
    const beltStations = [];
    for (let i = 0; i <= 16; i++) {
      const th = -Math.PI + (i / 16) * Math.PI * 2;
      const bx = -0.24 + 0.145 * Math.sin(th);
      const bz = 0.04 - 0.085 + 0.085 * Math.cos(th);
      if (Math.cos(th) < 0.72) {
        beltStations.push({
          pos: new THREE.Vector3(bx, 0.825, bz),
          normal: new THREE.Vector3(Math.sin(th), 0, Math.cos(th)).normalize(),
          halfWidth: 0.016,
          halfThick: 0.0028,
          deformWeight: 0.0,
        });
      }
    }
    if (beltStations.length >= 2) c.appendRibbonPath({ stations: beltStations, matIdx: 2 });
    return c.buildGeometry();
  }

  const yWaist = isMale ? 1.02 : 0.99;
  const slice = sampleTorso(yWaist, isMale);
  const clearance = Math.max(0.012, layerOffset);
  const pouchZ = slice.cz + slice.rzFront + clearance + depth * 0.45;
  const tf = makeTransform(
    [0, yWaist, pouchZ],
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1)
  );

  c.appendSilhouetteBagBody({
    profileSlices,
    width,
    height,
    depth,
    topDepthRatio: 0.88,
    topArchDome: 0.006,
    backToFrontCurvature: 0.020,
    frontDome: 0.012,
    transform: tf,
    deformWeight: 0.0,
  });

  c.appendBox({
    matIdx: 3,
    cx: 0,
    cy: height * 0.25,
    cz: depth * 0.47,
    w: width * 0.60,
    h: 0.007,
    d: 0.008,
    transform: tf,
  });

  const rxBelt = slice.rx + clearance;
  const rzFrontBelt = slice.rzFront + clearance;
  const rzBackBelt = slice.rzBack + clearance;
  const beltStations = [];
  const nRing = 32;
  for (let i = 0; i <= nRing; i++) {
    const th = (i / nRing) * Math.PI * 2;
    const sx = Math.sin(th);
    const cz = Math.cos(th);
    const rz = cz >= 0 ? rzFrontBelt : rzBackBelt;
    beltStations.push({
      pos: new THREE.Vector3(rxBelt * sx, yWaist, slice.cz + rz * cz),
      normal: new THREE.Vector3(sx, 0, cz).normalize(),
      halfWidth: 0.016,
      halfThick: 0.0028,
      deformWeight: 1.0,
    });
  }
  c.appendRibbonPath({ stations: beltStations, matIdx: 2, capEnds: false });

  c.appendBox({
    matIdx: 3,
    cx: 0,
    cy: yWaist,
    cz: slice.cz - rzBackBelt - 0.003,
    w: 0.032,
    h: 0.036,
    d: 0.008,
    deformWeight: 1.0,
  });

  return c.buildGeometry();
}

/**
 * Shared builder for side-hung bags: crossbody, shoulder, tote, handbag, clutch.
 */
function buildSideBagGeometry({ isMale, spec, layerOffset, standalone, shellMask, bagLayout = null }) {
  const c = createCollector();
  const { kind } = spec;
  const profileInfo = extractBagSilhouetteProfile(shellMask, kind, spec.aspect);
  const aspect = profileInfo
    ? profileInfo.bodyAspect
    : (Number.isFinite(bagLayout?.bodyAspect) ? bagLayout.bodyAspect : spec.aspect);
  const photoScale = Number.isFinite(bagLayout?.bodyScale) ? clamp(bagLayout.bodyScale, 0.82, 1.22) : 1.0;
  const torsoWidthRatio = sampleTorso(isMale ? 1.30 : 1.25, isMale).rx / 0.172;
  const sizeMult = clamp(photoScale * (0.94 + 0.06 * torsoWidthRatio), 0.80, 1.26);
  const handleSpanFrac = profileInfo ? profileInfo.handleAnchorHalfSpan : 0.24;

  let width = 0.20;
  let height = 0.19;
  let depth = 0.075;
  let topWidthRatio = 0.94;
  let topDepthRatio = 0.78;
  let hoboDip = 0.0;

  if (kind === 'crossbody') {
    width = clamp((0.18 + (aspect - 0.85) * 0.06) * sizeMult, 0.15, 0.26);
    height = clamp(width / clamp(aspect, 0.72, 1.45), 0.13, 0.24);
    depth = 0.072;
    topWidthRatio = 0.95;
  } else if (kind === 'shoulder') {
    width = clamp((0.22 + (aspect - 0.95) * 0.06) * sizeMult, 0.18, 0.29);
    height = spec.isHobo ? 0.165 * clamp(sizeMult, 0.88, 1.15) : clamp(width / clamp(aspect, 0.80, 1.50), 0.13, 0.23);
    depth = 0.078;
    topWidthRatio = spec.isHobo ? 1.08 : 0.96;
    hoboDip = spec.isHobo && !profileInfo ? 0.024 : 0.0;
  } else if (kind === 'tote') {
    width = clamp((0.27 + (aspect - 1.0) * 0.07) * sizeMult, 0.23, 0.37);
    height = clamp(width / clamp(aspect, 0.72, 1.50), 0.19, 0.33);
    depth = 0.105;
    topWidthRatio = 1.14;
    topDepthRatio = 0.72;
  } else if (kind === 'handbag') {
    width = clamp((0.23 + (aspect - 0.95) * 0.06) * sizeMult, 0.19, 0.31);
    height = clamp(width / clamp(aspect, 0.76, 1.45), 0.15, 0.25);
    depth = 0.092;
    topWidthRatio = 0.86;
    topDepthRatio = 0.68;
  } else {
    // clutch
    width = clamp((0.22 + (aspect - 1.2) * 0.05) * sizeMult, 0.17, 0.27);
    height = clamp(width / clamp(aspect, 1.10, 2.10), 0.095, 0.155);
    depth = 0.038;
    topWidthRatio = 0.98;
    topDepthRatio = 0.75;
  }

  const profileSlices = profileInfo
    ? profileInfo.slices
    : buildFallbackProfile({ topWidthRatio, cornerRoundness: 0.12 });

  let cx;
  let cy;
  let cz;
  let tf;

  const hasLongStrap =
    spec.hasLongShoulderStrap !== undefined
      ? Boolean(spec.hasLongShoulderStrap)
      : kind === 'crossbody' || kind === 'shoulder';
  const useTwoTopHandles =
    kind === 'handbag' || (kind === 'tote' && !hasLongStrap);
  // Measured right-hand (-X) palm hollow grip coords from avatar_female_1.glb & avatar_male_1.glb
  const palmGrip = isMale
    ? { x: -0.472, y: 0.865, z: 0.036 }
    : { x: -0.432, y: 0.795, z: 0.034 };
  const handleH = kind === 'tote' ? 0.115 : 0.082;

  if (standalone) {
    cx = -0.24;
    cy = 0.82;
    cz = 0.04;
    tf = makeTransform(
      [cx, cy, cz],
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, 1)
    );
  } else if (useTwoTopHandles || kind === 'clutch') {
    // Anchor hand-carried tote, handbag, and clutch directly to the avatar's right palm
    if (kind === 'clutch') {
      cx = palmGrip.x + 0.018;
      cy = palmGrip.y - 0.018;
      cz = palmGrip.z + 0.014;
    } else {
      cx = palmGrip.x + 0.012;
      cy = palmGrip.y - handleH - height * 0.44;
      cz = palmGrip.z;
    }
    const yaw = kind === 'clutch' ? -Math.PI * 0.40 : -Math.PI * 0.44;
    const dirFront = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
    const dirUp = new THREE.Vector3(0, 1, 0);
    const dirRight = new THREE.Vector3().crossVectors(dirUp, dirFront).normalize();
    tf = makeTransform([cx, cy, cz], dirRight, dirUp, dirFront);
  } else {
    const hipY = kind === 'shoulder' ? (isMale ? 0.95 : 0.92) : isMale ? 0.84 : 0.80;
    const hipSlice = sampleTorso(hipY, isMale);
    const armClearedGap = Math.max(0.012, layerOffset) + depth * 0.5 + 0.014;
    cx = -(hipSlice.rx + armClearedGap);
    cy = kind === 'shoulder' ? (isMale ? 0.94 : 0.91) : (isMale ? 0.82 : 0.78);
    cz = hipSlice.cz + 0.022;

    const yaw = -Math.PI * 0.40;
    const dirFront = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
    const dirUp = new THREE.Vector3(0, 1, 0);
    const dirRight = new THREE.Vector3().crossVectors(dirUp, dirFront).normalize();
    tf = makeTransform([cx, cy, cz], dirRight, dirUp, dirFront);
  }

  c.appendSilhouetteBagBody({
    profileSlices,
    width,
    height,
    depth,
    topDepthRatio,
    hoboDip,
    frontDome: kind === 'clutch' ? 0.005 : 0.009,
    transform: tf,
    deformWeight: 0.0,
  });

  const topSlice = profileSlices[profileSlices.length - 1];
  const topWidthActual = Math.max(0.10, (topSlice.xRightRel - topSlice.xLeftRel) * width);
  const topMidX = 0.5 * (topSlice.xLeftRel + topSlice.xRightRel) * width;

  if (spec.hasFlap) {
    c.appendBox({
      matIdx: 3,
      cx: topMidX,
      cy: -height * 0.02,
      cz: depth * 0.49,
      w: 0.020,
      h: 0.015,
      d: 0.008,
      transform: tf,
      deformWeight: 0.0,
    });
  } else {
    c.appendBox({
      matIdx: 3,
      cx: topMidX,
      cy: height * 0.48,
      cz: 0,
      w: topWidthActual * 0.45,
      h: 0.006,
      d: 0.008,
      transform: tf,
      deformWeight: 0.0,
    });
  }

  // Hand-carry two top handles anchored smoothly into avatar palm grip
  if (useTwoTopHandles) {
    const handleSpanX = clamp(handleSpanFrac * width, 0.048, topWidthActual * 0.34);
    for (const zOff of [-depth * 0.22, depth * 0.22]) {
      c.appendArchHandle({
        pLeft: [topMidX - handleSpanX, height * 0.46, zOff],
        pRight: [topMidX + handleSpanX, height * 0.46, zOff],
        archHeight: handleH,
        zLean: standalone ? 0 : -zOff * 0.72,
        radius: 0.0055,
        transform: tf,
        deformWeight: 0.0,
      });
    }
  } else if (kind === 'clutch' && spec.hasWristLoop) {
    c.appendArchHandle({
      pLeft: [topMidX + topWidthActual * 0.46, height * 0.40, 0],
      pRight: [topMidX + topWidthActual * 0.46, height * 0.32, 0.012],
      archHeight: 0.022,
      xLean: 0.075,
      radius: 0.0035,
      transform: tf,
      deformWeight: 0.0,
    });
  }

  // Standalone arch for strapped bags (crossbody / shoulder / convertible shoulder tote)
  if (standalone && hasLongStrap) {
    c.appendArchHandle({
      pLeft: [topMidX - topWidthActual * 0.42, height * 0.45, 0],
      pRight: [topMidX + topWidthActual * 0.42, height * 0.45, 0],
      archHeight: kind === 'crossbody' ? 0.22 : 0.145,
      zLean: -0.025,
      radius: 0.0065,
      nArc: 22,
      transform: tf,
      deformWeight: 0.0,
    });
  }

  // Avatar strap routing for crossbody / shoulder / explicit shoulder-tote
  if (!standalone && hasLongStrap) {
    const yBagTop = cy + height * 0.46;
    const strapOuter = Math.max(0.010, layerOffset * 0.65);

    const dirRight = new THREE.Vector3();
    const dirUp = new THREE.Vector3();
    const dirFront = new THREE.Vector3();
    tf.extractBasis(dirRight, dirUp, dirFront);
    const ringOff = topWidthActual * 0.40;

    c.appendBox({
      matIdx: 3,
      cx: topMidX - ringOff,
      cy: height * 0.47,
      cz: 0,
      w: 0.014,
      h: 0.014,
      d: 0.014,
      transform: tf,
      deformWeight: 0.0,
    });
    c.appendBox({
      matIdx: 3,
      cx: topMidX + ringOff,
      cy: height * 0.47,
      cz: 0,
      w: 0.014,
      h: 0.014,
      d: 0.014,
      transform: tf,
      deformWeight: 0.0,
    });

    const ringFwd = new THREE.Vector3(cx, yBagTop, cz).addScaledVector(dirRight, topMidX - ringOff);
    const ringBack = new THREE.Vector3(cx, yBagTop, cz).addScaledVector(dirRight, topMidX + ringOff);
    if (ringFwd.z < ringBack.z) {
      const tmp = ringFwd.clone();
      ringFwd.copy(ringBack);
      ringBack.copy(tmp);
    }

    const shSide = kind === 'crossbody' ? 1 : -1;
    const shXAbs = kind === 'crossbody' ? (isMale ? 0.110 : 0.102) : (isMale ? 0.114 : 0.106);
    const saddle = buildShoulderSaddleStations({
      xAbs: shXAbs,
      sideSign: shSide,
      clearance: Math.max(0.008, layerOffset - 0.008),
      isMale,
      halfWidth: 0.011,
    });
    const firstSaddle = saddle[0].pos;
    const lastSaddle = saddle[saddle.length - 1].pos;

    const stations = [];
    const nSegHalf = 11;

    // 1. Front run: bag front ring -> chest slope -> front shoulder saddle edge
    for (let i = 0; i <= nSegHalf; i++) {
      const t = i / nSegHalf;
      const y = ringFwd.y * (1 - t) + lastSaddle.y * t;
      const slice = sampleTorso(y, isMale);
      const sEase = t * t * (3 - 2 * t);
      const xRaw = ringFwd.x * (1 - sEase) + lastSaddle.x * sEase;
      const xClamped =
        kind === 'crossbody'
          ? clamp(xRaw, -slice.rx * 0.94, slice.rx * 0.94)
          : (y > 1.15 ? Math.max(xRaw, -(slice.rx - 0.006)) : xRaw);
      const ratioX = clamp(Math.abs(xClamped) / Math.max(0.08, slice.rx), 0, 0.92);
      const zSurf = slice.cz + (slice.rzFront + strapOuter) * Math.sqrt(Math.max(0.04, 1 - ratioX * ratioX));
      const blendSurf = clamp(t / 0.34, 0, 1);
      const z = i === nSegHalf ? lastSaddle.z : ringFwd.z * (1 - blendSurf) + zSurf * blendSurf;
      const x = i === 0 ? ringFwd.x : xClamped;
      stations.push({
        pos: new THREE.Vector3(x, y, z),
        normal: new THREE.Vector3(x * 0.4, 0.2, 1.0 - t * 0.5).normalize(),
        halfWidth: 0.011,
        halfThick: 0.0026,
        deformWeight: 1.0,
      });
    }

    // 2. Shoulder ridge saddle (front -> back) so strap never slices shoulder skin
    for (let k = saddle.length - 2; k >= 0; k--) {
      stations.push(saddle[k]);
    }

    // 3. Back run: rear shoulder saddle edge -> scapula -> bag rear ring
    for (let i = 1; i <= nSegHalf; i++) {
      const t = i / nSegHalf;
      const y = firstSaddle.y * (1 - t) + ringBack.y * t;
      const slice = sampleTorso(y, isMale);
      const sEase = t * t * (3 - 2 * t);
      const xRaw = firstSaddle.x * (1 - sEase) + ringBack.x * sEase;
      const xClamped =
        kind === 'crossbody'
          ? clamp(xRaw, -slice.rx * 0.94, slice.rx * 0.94)
          : (y > 1.15 ? Math.max(xRaw, -(slice.rx - 0.006)) : xRaw);
      const ratioX = clamp(Math.abs(xClamped) / Math.max(0.08, slice.rx), 0, 0.92);
      const zSurf = slice.cz - (slice.rzBack + strapOuter) * Math.sqrt(Math.max(0.04, 1 - ratioX * ratioX));
      const blendSurf = clamp((1 - t) / 0.34, 0, 1);
      const z = zSurf * blendSurf + ringBack.z * (1 - blendSurf);
      const x = i === nSegHalf ? ringBack.x : xClamped;
      stations.push({
        pos: new THREE.Vector3(x, y, z),
        normal: new THREE.Vector3(x * 0.4, 0.2, -(1.0 - (1 - t) * 0.5)).normalize(),
        halfWidth: 0.011,
        halfThick: 0.0026,
        deformWeight: 1.0,
      });
    }

    c.appendRibbonPath({ stations, matIdx: 2 });
  }

  const geo = c.buildGeometry();
  geo.userData = {
    ...(geo.userData || {}),
    bagKind: kind,
    bagWidth: Number(width.toFixed(4)),
    bagHeight: Number(height.toFixed(4)),
    bodyScale: Number(photoScale.toFixed(3)),
    bodyAspect: Number(aspect.toFixed(3)),
  };
  return geo;
}

/**
 * Generates a silhouette-preserving anatomical 3D bag BufferGeometry with 4 material groups:
 *   0 = Front cutout photo panel
 *   1 = Body gusset / back / base
 *   2 = Strap / handles / waist belt
 *   3 = Metallic hardware (zippers, clasps, D-rings, buckles)
 */
export function createRealisticBagGeometry({
  isMale = false,
  spec = null,
  layerOffset = 0.016,
  standalone = false,
  shellMask = null,
  bagLayout = null,
} = {}) {
  const effectiveSpec = spec || resolveBagSpec(null, 0.85);
  if (effectiveSpec.kind === 'backpack') {
    return buildBackpackGeometry({ isMale, spec: effectiveSpec, layerOffset, standalone, shellMask, bagLayout });
  }
  if (effectiveSpec.kind === 'belt_bag') {
    return buildBeltBagGeometry({ isMale, spec: effectiveSpec, layerOffset, standalone, shellMask, bagLayout });
  }
  return buildSideBagGeometry({ isMale, spec: effectiveSpec, layerOffset, standalone, shellMask, bagLayout });
}
