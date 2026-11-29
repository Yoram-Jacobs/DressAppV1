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
  { y: 1.40, rx: 0.162, cz: 0.016, rzFront: 0.064, rzBack: 0.068 },
  { y: 1.34, rx: 0.174, cz: 0.022, rzFront: 0.088, rzBack: 0.084 },
  { y: 1.25, rx: 0.172, cz: 0.048, rzFront: 0.124, rzBack: 0.114 },
  { y: 1.15, rx: 0.155, cz: 0.052, rzFront: 0.118, rzBack: 0.090 },
  { y: 1.05, rx: 0.146, cz: 0.050, rzFront: 0.112, rzBack: 0.090 },
  { y: 0.95, rx: 0.166, cz: 0.024, rzFront: 0.132, rzBack: 0.118 },
  { y: 0.82, rx: 0.186, cz: 0.016, rzFront: 0.120, rzBack: 0.116 },
  { y: 0.65, rx: 0.186, cz: 0.032, rzFront: 0.110, rzBack: 0.100 },
];

export const BAG_TORSO_MALE = [
  { y: 1.52, rx: 0.072, cz: 0.008, rzFront: 0.064, rzBack: 0.068 },
  { y: 1.48, rx: 0.182, cz: 0.004, rzFront: 0.080, rzBack: 0.092 },
  { y: 1.40, rx: 0.194, cz: 0.012, rzFront: 0.104, rzBack: 0.116 },
  { y: 1.30, rx: 0.188, cz: 0.026, rzFront: 0.124, rzBack: 0.142 },
  { y: 1.18, rx: 0.168, cz: 0.034, rzFront: 0.114, rzBack: 0.112 },
  { y: 1.08, rx: 0.152, cz: 0.042, rzFront: 0.104, rzBack: 0.104 },
  { y: 0.96, rx: 0.170, cz: 0.024, rzFront: 0.124, rzBack: 0.136 },
  { y: 0.86, rx: 0.184, cz: 0.018, rzFront: 0.114, rzBack: 0.114 },
  { y: 0.70, rx: 0.188, cz: 0.028, rzFront: 0.108, rzBack: 0.104 },
];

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
    /(?:\b(?:back\s*pack|rucksack|knapsack|daypack|school\s*bag|bookbag|drawstring\s*bag)\b|תיק\s*גב|תרמיל|תיק\s*טיולים|תיק\s*בית\s*ספר|mochila|sac\s*[àa]\s*dos|рюкзак|حقيبة\s*ظهر)/iu.test(
      text
    )
  ) {
    kind = 'backpack';
  } else if (
    /(?:\b(?:belt\s*bag|fanny\s*pack|bum\s*bag|waist\s*bag|hip\s*bag|waist\s*pouch)\b|פאוץ['׳]?|תיק\s*מותן|riñonera|sac\s*banane|bauchtasche|поясная\s*сумка)/iu.test(
      text
    )
  ) {
    kind = 'belt_bag';
  } else if (
    /(?:\b(?:clutch|evening\s*bag|minaudi[eè]re|wristlet|envelope\s*bag|wallet|coin\s*purse|cardholder)\b|קלאץ['׳]?|תיק\s*ערב|ארנק|pochette|abendtasche|клатч)/iu.test(
      text
    )
  ) {
    kind = 'clutch';
  } else if (
    /(?:\b(?:cross[\s-]?body|messenger|sling\s*bag|camera\s*bag|courier\s*bag|satchel\s*cross)\b|תיק\s*צד|הצלב|אלכסון|מסנג['׳]?ר|bandolera|bandoulière|umhängetasche)/iu.test(
      text
    )
  ) {
    kind = 'crossbody';
  } else if (
    /(?:\b(?:tote|shopper|beach\s*bag|market\s*bag|basket\s*bag|straw\s*bag|raffia\s*bag|weekender|duffel|duffle|carryall|gym\s*bag|barrel\s*bag)\b|תיק\s*נשיאה|טוט|שופר|תיק\s*ים|תיק\s*סל|סל\s*קש|צ['׳]?ימידן|תיק\s*ספורט|cabas|capazo|sac\s*panier|borsa\s*a\s*cesto|mandtas|korbtasche|сумка-шоппер)/iu.test(
      text
    )
  ) {
    kind = 'tote';
  } else if (
    /(?:\b(?:shoulder\s*bag|hobo|baguette|underarm|crescent\s*bag|bucket\s*bag)\b|תיק\s*כתף|הובו|בגט|תיק\s*באקט|bolso\s*de\s*hombro|sac\s*épaule|schultertasche)/iu.test(
      text
    )
  ) {
    kind = 'shoulder';
  } else if (
    /(?:\b(?:handbag|satchel|top[\s-]?handle|purse|doctor\s*bag|bowling\s*bag|frame\s*bag|briefcase|kelly|birkin)\b|תיק\s*יד|תיק\s*עור|תיק\s*קלאסי|sac\s*[àa]\s*main|handtasche|портфель)/iu.test(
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

  return {
    kind,
    aspect: safeAspect,
    hardwareTone,
    hasFlap,
    hasFrontPocket,
    isHobo,
    hasWristLoop,
  };
}

/**
 * Extracts a clean bag layout & solid body/strap accent colors from cutout pixels.
 */
export function extractBagPhotoLayout(rgbaData, effW, effH, dominantHex = '#3b2f2a') {
  const fallback = {
    bodyColor: dominantHex || '#3b2f2a',
    strapColor: dominantHex || '#2b221e',
    accentDark: '#1c1917',
    widthRatio: 1.0,
  };
  if (!rgbaData || effW < 8 || effH < 8) return fallback;

  const rBins = [];
  const gBins = [];
  const bBins = [];
  let rowWidths = 0;
  let rowSamples = 0;
  const stride = Math.max(1, Math.floor(Math.min(effW, effH) / 48));

  for (let y = Math.floor(effH * 0.25); y < Math.floor(effH * 0.88); y += stride) {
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
        // Exclude pure specular white highlights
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

  if (rBins.length === 0) return fallback;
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
  // Darken slightly for gussets/straps so seams & straps look grounded against prints
  const strapColor = toHex(mr * 0.78, mg * 0.78, mb * 0.78);
  const accentDark = toHex(mr * 0.62, mg * 0.62, mb * 0.62);
  const widthRatio = rowSamples > 0 ? clamp(rowWidths / rowSamples, 0.45, 1.0) : 1.0;

  return { bodyColor, strapColor, accentDark, widthRatio };
}

function makeTransform(posArr, dirRight, dirUp, dirFront) {
  const m = new THREE.Matrix4();
  m.makeBasis(dirRight, dirUp, dirFront);
  m.setPosition(posArr[0], posArr[1], posArr[2]);
  return m;
}

/**
 * Low-level mesh collector supporting 4 distinct material groups:
 *   0 = front photo panel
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
   * Appends a sculpted closed rounded bag body shell centered around local origin (0, 0, 0),
   * where local +Z is the decorative front face and local +Y is up.
   */
  function appendBagBody({
    width,
    height,
    depth,
    topWidthRatio = 1.0,
    topDepthRatio = 0.85,
    topArchDome = 0.0,
    hoboDip = 0.0,
    cornerSharpness = 0.38,
    backToFrontCurvature = 0.0,
    frontDome = 0.008,
    transform = null,
    deformWeight = 0.0,
    ny = 14,
    nx = 24,
  }) {
    const hw0 = width * 0.5;
    const hh = height * 0.5;
    const hd0 = depth * 0.5;

    const shellRings = [];

    // 1. Main gusseted side/back/top/bottom shell; planar photo front panel sits flush in Mat 0
    for (let i = 0; i <= ny; i++) {
      const tv = i / ny; // 0 bottom .. 1 top
      const yBase = -hh + tv * height;

      // Top/bottom bevel pinch for soft leather seams
      const endPinch =
        tv < 0.08
          ? 0.86 + 0.14 * (tv / 0.08)
          : tv > 0.92
            ? 0.88 + 0.12 * ((1 - tv) / 0.08)
            : 1.0;

      const wScale = (1 - tv + tv * topWidthRatio) * endPinch;
      const dScale = (1 - tv + tv * topDepthRatio) * endPinch;
      const hw = hw0 * wScale;
      const hd = hd0 * dScale;

      const ring = [];
      for (let j = 0; j <= nx; j++) {
        const tu = j / nx;
        const theta = -Math.PI + tu * Math.PI * 2;
        const st = Math.sin(theta);
        const ct = Math.cos(theta);

        // Superellipse rounded rectangular cross-section
        const sx = Math.sign(st) * Math.pow(Math.abs(st), cornerSharpness);
        const sz = Math.sign(ct) * Math.pow(Math.abs(ct), cornerSharpness);

        const lx = hw * sx;
        let lz = hd * sz;

        // Subtle outward crown on front (+Z) and slight waist curve (belt bag) if needed
        const frontFrac = Math.max(0, ct);
        const xNorm = clamp(lx / Math.max(1e-4, hw), -1, 1);
        lz += frontFrac * frontDome * (1 - xNorm * xNorm * 0.5);
        lz -= backToFrontCurvature * xNorm * xNorm;

        // Arch dome (for backpacks) or crescent dip (for hobo bags) across top region
        const topInfluence = Math.max(0, (tv - 0.55) / 0.45);
        const ly =
          yBase +
          topInfluence * (topArchDome * (1 - xNorm * xNorm) - hoboDip * (1 - xNorm * xNorm));

        const vIdx = addVertex(lx, ly, lz, tu, tv, deformWeight, transform);
        ring.push({ idx: vIdx });
      }
      shellRings.push(ring);
    }

    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nx; j++) {
        const a = shellRings[i][j];
        const b = shellRings[i][j + 1];
        const c = shellRings[i + 1][j];
        const d = shellRings[i + 1][j + 1];
        addQuad(1, a.idx, b.idx, d.idx, c.idx);
      }
    }

    // Bottom & top watertight caps (Material 1)
    for (const [isTop, ring] of [
      [false, shellRings[0]],
      [true, shellRings[ny]],
    ]) {
      const capY = isTop ? hh + topArchDome * 0.5 - hoboDip * 0.5 : -hh;
      const centerIdx = addVertex(0, capY, 0, 0.5, isTop ? 1.0 : 0.0, deformWeight, transform);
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

    // 2. Crisp Planar Photo Front Panel (Material 0) sitting flush in front of the gusset face
    // Ensures 100% undistorted, un-smeared [0..1]x[0..1] UV projection of the bag cutout photo.
    const fNu = 14;
    const fNv = 14;
    const fGrid = [];
    for (let i = 0; i <= fNv; i++) {
      const tv = i / fNv;
      const vSafe = 0.08 + 0.84 * tv;
      const endPinch =
        vSafe < 0.12 ? 0.90 + 0.10 * (vSafe / 0.12) : vSafe > 0.88 ? 0.92 + 0.08 * ((1 - vSafe) / 0.12) : 1.0;
      const hw = hw0 * (1 - vSafe + vSafe * topWidthRatio) * endPinch * 0.86;
      const hd = hd0 * (1 - vSafe + vSafe * topDepthRatio) * endPinch;
      const yBase = -hh + vSafe * height;
      const topInfluence = Math.max(0, (vSafe - 0.55) / 0.45);
      const row = [];
      for (let j = 0; j <= fNu; j++) {
        const tu = j / fNu; // 0 left .. 1 right
        const xNorm = -1 + 2 * tu;
        const lx = xNorm * hw;
        const ly = yBase + topInfluence * (topArchDome * (1 - xNorm * xNorm) - hoboDip * (1 - xNorm * xNorm));
        // Rounded square corner pull-back matched cleanly to superellipse corner curvature
        const cornerCurve = Math.pow(Math.abs(xNorm), 2.8) * 0.14;
        const lz =
          hd * (1 - cornerCurve) +
          frontDome * (1 - xNorm * xNorm * 0.4) -
          backToFrontCurvature * xNorm * xNorm +
          0.0045;
        row.push(addVertex(lx, ly, lz, 0.04 + 0.92 * tu, 0.04 + 0.92 * tv, deformWeight, transform));
      }
      fGrid.push(row);
    }
    for (let i = 0; i < fNv; i++) {
      for (let j = 0; j < fNu; j++) {
        addQuad(0, fGrid[i][j], fGrid[i][j + 1], fGrid[i + 1][j + 1], fGrid[i + 1][j]);
      }
    }
  }

  /**
   * Appends a smaller rounded sculptural box (front zip pocket, hardware bar, or flap lip).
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
   * Appends a rectangular/beveled ribbon strap extruded along a centerline point+normal spine.
   * Each spine station: { pos: Vector3, normal: Vector3, halfWidth, halfThick, deformWeight }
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
      // Orthogonalize normal to tangent so strap width never collapses at steep bends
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
      ring.push(ring[0]); // seam closure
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
   * Appends a smooth tubular arched handle (for handbags, totes, backpack top grab loop).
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

  return { appendBagBody, appendBox, appendRibbonPath, appendArchHandle, buildGeometry };
}

function buildBackpackGeometry({ isMale, spec, layerOffset, standalone }) {
  const c = createCollector();
  const aspectScaleW = clamp(0.86 + (spec.aspect - 0.78) * 0.34, 0.78, 1.15);
  const width = (isMale ? 0.30 : 0.275) * aspectScaleW;
  const height = isMale ? 0.39 : 0.365;
  const depth = isMale ? 0.145 : 0.132;

  if (standalone) {
    // Centered cleanly on Garment Studio camera target [-0.24, 0.82, 0.04], facing +Z
    const cx = -0.24;
    const cy = 0.82;
    const cz = 0.04;
    const tf = makeTransform(
      [cx, cy, cz],
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, 1)
    );
    c.appendBagBody({
      width,
      height,
      depth,
      topWidthRatio: 0.80,
      topDepthRatio: 0.78,
      topArchDome: 0.028,
      cornerSharpness: 0.36,
      frontDome: 0.012,
      transform: tf,
      deformWeight: 0.0,
    });
    // Top grab loop
    c.appendArchHandle({
      pLeft: [-0.045, height * 0.5 + 0.012, -depth * 0.12],
      pRight: [0.045, height * 0.5 + 0.012, -depth * 0.12],
      archHeight: 0.052,
      radius: 0.008,
      transform: tf,
    });
    // Zipper hardware on top & pocket
    c.appendBox({
      matIdx: 3,
      cx: 0,
      cy: height * 0.36,
      cz: depth * 0.45,
      w: width * 0.52,
      h: 0.007,
      d: 0.008,
      transform: tf,
    });
    // Backrest straps tucked neatly behind pack
    for (const side of [-1, 1]) {
      const xS = side * width * 0.24;
      const stations = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const y = cy + height * (0.40 - t * 0.80);
        const bulge = Math.sin(t * Math.PI) * 0.048;
        stations.push({
          pos: new THREE.Vector3(cx + xS + side * bulge * 0.18, y, cz - depth * 0.52 - bulge),
          normal: new THREE.Vector3(0, 0, -1),
          halfWidth: 0.021,
          halfThick: 0.004,
          deformWeight: 0.0,
        });
      }
      c.appendRibbonPath({ stations, matIdx: 2 });
    }
    return c.buildGeometry();
  }

  // Avatar back placement: inspect posterior zMin across back spine/scapulae band
  const yTop = isMale ? 1.38 : 1.31;
  const yBot = yTop - height;
  const minSliceBackZ = Math.min(
    sampleTorso(yTop, isMale).cz - sampleTorso(yTop, isMale).rzBack,
    sampleTorso((yTop + yBot) * 0.5, isMale).cz - sampleTorso((yTop + yBot) * 0.5, isMale).rzBack,
    sampleTorso(yBot, isMale).cz - sampleTorso(yBot, isMale).rzBack,
    isMale ? -0.118 : -0.068
  );

  const clearance = Math.max(0.012, layerOffset);
  const packCenterZ = minSliceBackZ - clearance - depth * 0.5;
  const packCenterY = (yTop + yBot) * 0.5;

  // Decorative front face of the backpack faces AWAY from the avatar (-Z),
  // so local +X points toward -X (right of viewer looking from behind) -> prevents mirrored logos!
  const tf = makeTransform(
    [0, packCenterY, packCenterZ],
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, -1)
  );

  c.appendBagBody({
    width,
    height,
    depth,
    topWidthRatio: 0.80,
    topDepthRatio: 0.78,
    topArchDome: 0.026,
    cornerSharpness: 0.36,
    frontDome: 0.012,
    transform: tf,
    deformWeight: 0.0,
  });

  c.appendArchHandle({
    pLeft: [-0.045, height * 0.5 + 0.012, -depth * 0.14],
    pRight: [0.045, height * 0.5 + 0.012, -depth * 0.14],
    archHeight: 0.048,
    radius: 0.0075,
    transform: tf,
    deformWeight: 0.0,
  });

  // Metallic upper arch zip hardware
  c.appendBox({
    matIdx: 3,
    cx: 0,
    cy: height * 0.35,
    cz: depth * 0.45,
    w: width * 0.50,
    h: 0.007,
    d: 0.008,
    transform: tf,
    deformWeight: 0.0,
  });

  // Contoured twin shoulder straps hugging collarbones + front pectorals + sweeping underarm to pack base
  const shPeakY = (isMale ? 1.500 : 1.402) + Math.min(0.008, clearance * 0.25);
  const shPeakX = isMale ? 0.112 : 0.104;
  const shPeakZ = isMale ? -0.016 : 0.014;
  const strapOuter = Math.max(0.005, clearance * 0.45);

  for (const side of [-1, 1]) {
    const stations = [];
    // 1) Upper pack anchor up to shoulder peak (6 steps)
    const pTopAnchor = new THREE.Vector3(side * 0.068, yTop - 0.02, packCenterZ + depth * 0.36);
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const x = pTopAnchor.x * (1 - t) + side * shPeakX * t;
      const y = pTopAnchor.y * (1 - t) + shPeakY * t;
      const slice = sampleTorso(y, isMale);
      const backZ = slice.cz - slice.rzBack - strapOuter;
      const zCurve = pTopAnchor.z * (1 - t) + Math.min(shPeakZ, backZ + 0.04 * t) * t;
      const z = i === 5 ? shPeakZ : Math.min(zCurve, backZ + 0.025 * t);
      stations.push({
        pos: new THREE.Vector3(x, y, z),
        normal: new THREE.Vector3(side * 0.15, t > 0.7 ? 1 : 0.2, -1).normalize(),
        halfWidth: 0.021,
        halfThick: 0.0035,
        deformWeight: 1.0,
      });
    }
    // 2) Shoulder peak forward down chest slope to lateral rib underarm (8 steps)
    const nFront = 9;
    for (let i = 1; i <= nFront; i++) {
      const t = i / nFront;
      const y = shPeakY * (1 - t) + (yBot + 0.12) * t;
      const slice = sampleTorso(y, isMale);
      // Travel down pectoral curve then sweep around lateral torso below armpit (arm clears inside |x| < 0.175 above y=1.16)
      const x = side * (shPeakX + (slice.rx - shPeakX + strapOuter * 0.4) * Math.pow(t, 1.35));
      const ratioX = clamp(Math.abs(x) / Math.max(0.08, slice.rx), 0, 0.96);
      const zEllipseFront = slice.cz + (slice.rzFront + strapOuter) * Math.sqrt(Math.max(0.04, 1 - ratioX * ratioX));
      // Smoothly transition from front face onto lateral side near bottom
      const zSideBlend = t > 0.65 ? (t - 0.65) / 0.35 : 0;
      const z = zEllipseFront * (1 - zSideBlend) + slice.cz * zSideBlend;
      stations.push({
        pos: new THREE.Vector3(x, y, z),
        normal: new THREE.Vector3(side * (0.2 + 0.8 * zSideBlend), 0.1 * (1 - t), 1 - zSideBlend).normalize(),
        halfWidth: 0.021 - t * 0.005,
        halfThick: 0.0032,
        deformWeight: 1.0,
      });
    }
    // 3) Underarm loop back into lower outer corner of backpack (5 steps)
    const pBotAnchor = new THREE.Vector3(side * (width * 0.44), yBot + 0.055, packCenterZ + depth * 0.25);
    const lastPos = stations[stations.length - 1].pos.clone();
    for (let i = 1; i <= 5; i++) {
      const t = i / 5;
      const x = lastPos.x * (1 - t) + pBotAnchor.x * t;
      const y = lastPos.y * (1 - t) + pBotAnchor.y * t;
      const slice = sampleTorso(y, isMale);
      const zLim = slice.cz - slice.rzBack - strapOuter;
      const z = Math.min(lastPos.z * (1 - t) + pBotAnchor.z * t, zLim + 0.03 * (1 - t));
      stations.push({
        pos: new THREE.Vector3(x, y, z),
        normal: new THREE.Vector3(side * 0.6, 0, -0.8).normalize(),
        halfWidth: 0.015,
        halfThick: 0.003,
        deformWeight: 1.0,
      });
    }
    c.appendRibbonPath({ stations, matIdx: 2 });
  }

  return c.buildGeometry();
}

function buildBeltBagGeometry({ isMale, spec, layerOffset, standalone }) {
  const c = createCollector();
  const width = isMale ? 0.22 : 0.20;
  const height = 0.105;
  const depth = 0.068;

  if (standalone) {
    const tf = makeTransform(
      [-0.24, 0.82, 0.04],
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, 1)
    );
    c.appendBagBody({
      width,
      height,
      depth,
      topWidthRatio: 1.05,
      topDepthRatio: 0.90,
      topArchDome: 0.008,
      cornerSharpness: 0.55,
      backToFrontCurvature: 0.016,
      frontDome: 0.012,
      transform: tf,
    });
    c.appendBox({
      matIdx: 3,
      cx: 0,
      cy: height * 0.26,
      cz: depth * 0.48,
      w: width * 0.64,
      h: 0.007,
      d: 0.008,
      transform: tf,
    });
    // Neatly curved waist belt extending left/right behind bag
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

  c.appendBagBody({
    width,
    height,
    depth,
    topWidthRatio: 1.06,
    topDepthRatio: 0.88,
    topArchDome: 0.008,
    cornerSharpness: 0.55,
    backToFrontCurvature: 0.020,
    frontDome: 0.012,
    transform: tf,
    deformWeight: 0.0,
  });

  // Top zip bar + side clasp hardware
  c.appendBox({
    matIdx: 3,
    cx: 0,
    cy: height * 0.25,
    cz: depth * 0.47,
    w: width * 0.65,
    h: 0.007,
    d: 0.008,
    transform: tf,
  });

  // 360-degree contoured waist belt (`deformWeight = 1.0`) hugging torso slice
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

  // Back waist clasp buckle hardware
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
function buildSideBagGeometry({ isMale, spec, layerOffset, standalone }) {
  const c = createCollector();
  const { kind, aspect } = spec;

  // Dimensions tuned per bag archetype + modulated softly by photo aspect
  let width = 0.20;
  let height = 0.19;
  let depth = 0.075;
  let topWidthRatio = 0.94;
  let topDepthRatio = 0.80;
  let topArchDome = 0.0;
  let hoboDip = 0.0;
  let cornerSharpness = 0.38;

  if (kind === 'crossbody') {
    width = clamp(0.18 + (aspect - 0.85) * 0.06, 0.16, 0.24);
    height = clamp(width / Math.max(0.75, Math.min(1.3, aspect)), 0.14, 0.22);
    depth = 0.072;
    topWidthRatio = 0.95;
  } else if (kind === 'shoulder') {
    width = clamp(0.22 + (aspect - 0.95) * 0.06, 0.19, 0.27);
    height = spec.isHobo ? 0.165 : 0.175;
    depth = 0.078;
    topWidthRatio = spec.isHobo ? 1.08 : 0.96;
    hoboDip = spec.isHobo ? 0.026 : 0.0;
    cornerSharpness = spec.isHobo ? 0.56 : 0.40;
  } else if (kind === 'tote') {
    width = clamp(0.26 + (aspect - 0.85) * 0.07, 0.23, 0.32);
    height = clamp(width / clamp(aspect, 0.72, 1.15), 0.24, 0.31);
    depth = 0.105;
    topWidthRatio = 1.14;
    topDepthRatio = 0.74;
    cornerSharpness = 0.30;
  } else if (kind === 'handbag') {
    width = clamp(0.23 + (aspect - 0.95) * 0.06, 0.20, 0.28);
    height = clamp(width / clamp(aspect, 0.80, 1.35), 0.17, 0.23);
    depth = 0.095;
    topWidthRatio = 0.86;
    topDepthRatio = 0.68;
    cornerSharpness = 0.32;
  } else {
    // clutch
    width = clamp(0.22 + (aspect - 1.2) * 0.05, 0.19, 0.26);
    height = clamp(width / clamp(aspect, 1.15, 1.90), 0.105, 0.145);
    depth = 0.038;
    topWidthRatio = 0.98;
    topDepthRatio = 0.75;
    cornerSharpness = 0.28;
  }

  // Bag center and orientation on avatar vs standalone turntable
  let cx;
  let cy;
  let cz;
  let tf;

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
  } else {
    const hipY = kind === 'shoulder' ? (isMale ? 0.95 : 0.92) : isMale ? 0.84 : 0.80;
    const hipSlice = sampleTorso(hipY, isMale);
    const armClearedGap = Math.max(0.012, layerOffset) + depth * 0.5 + (kind === 'tote' ? 0.018 : 0.014);
    cx = -(hipSlice.rx + armClearedGap);
    cy = kind === 'shoulder'
      ? isMale ? 0.94 : 0.91
      : kind === 'handbag'
        ? isMale ? 0.74 : 0.70
        : isMale ? 0.82 : 0.78;
    cz = hipSlice.cz + (kind === 'clutch' ? 0.032 : 0.022);

    // Angle decorative front outward (-X) with ~22 deg cant forward (+Z) so front 3/4 view & side view both read cleanly
    const yaw = kind === 'clutch' ? -Math.PI * 0.34 : -Math.PI * 0.40;
    const dirFront = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
    const dirUp = new THREE.Vector3(0, 1, 0);
    const dirRight = new THREE.Vector3().crossVectors(dirUp, dirFront).normalize();
    tf = makeTransform([cx, cy, cz], dirRight, dirUp, dirFront);
  }

  c.appendBagBody({
    width,
    height,
    depth,
    topWidthRatio,
    topDepthRatio,
    topArchDome,
    hoboDip,
    cornerSharpness,
    frontDome: kind === 'clutch' ? 0.005 : 0.009,
    transform: tf,
    deformWeight: 0.0,
  });

  // Envelope flap / clasp hardware cues
  if (spec.hasFlap) {
    c.appendBox({
      matIdx: 1,
      cx: 0,
      cy: height * 0.16,
      cz: depth * 0.48 + 0.006,
      w: width * 0.90 * topWidthRatio,
      h: height * 0.44,
      d: 0.010,
      transform: tf,
      deformWeight: 0.0,
    });
    c.appendBox({
      matIdx: 3,
      cx: 0,
      cy: -height * 0.04,
      cz: depth * 0.50 + 0.014,
      w: 0.022,
      h: 0.016,
      d: 0.008,
      transform: tf,
      deformWeight: 0.0,
    });
  } else {
    // Top zipper bar hardware
    c.appendBox({
      matIdx: 3,
      cx: 0,
      cy: height * 0.48,
      cz: 0,
      w: width * 0.55 * topWidthRatio,
      h: 0.006,
      d: 0.008,
      transform: tf,
      deformWeight: 0.0,
    });
  }

  // Handles for handbag (and standalone tote / shoulder / crossbody turntable preview)
  if (kind === 'handbag' || (kind === 'tote' && standalone)) {
    const handleSpanX = width * 0.25 * topWidthRatio;
    const handleH = kind === 'tote' ? 0.125 : 0.075;
    for (const zOff of [-depth * 0.24, depth * 0.24]) {
      c.appendArchHandle({
        pLeft: [-handleSpanX, height * 0.46, zOff],
        pRight: [handleSpanX, height * 0.46, zOff],
        archHeight: handleH,
        radius: 0.0055,
        transform: tf,
        deformWeight: 0.0,
      });
    }
  } else if (kind === 'clutch' && spec.hasWristLoop) {
    c.appendArchHandle({
      pLeft: [width * 0.46, height * 0.40, 0],
      pRight: [width * 0.46, height * 0.32, 0.012],
      archHeight: 0.022,
      xLean: 0.075,
      radius: 0.0035,
      transform: tf,
      deformWeight: 0.0,
    });
  }

  // Standalone strap preview arch for shoulder/crossbody so turntable shows silhouette cleanly
  if (standalone && (kind === 'crossbody' || kind === 'shoulder')) {
    c.appendArchHandle({
      pLeft: [-width * 0.44 * topWidthRatio, height * 0.45, 0],
      pRight: [width * 0.44 * topWidthRatio, height * 0.45, 0],
      archHeight: kind === 'crossbody' ? 0.22 : 0.145,
      zLean: -0.025,
      radius: 0.0065,
      nArc: 22,
      transform: tf,
      deformWeight: 0.0,
    });
  }

  // Avatar strap routing for shoulder / tote / crossbody (`deformWeight = 1.0`)
  if (!standalone && (kind === 'crossbody' || kind === 'shoulder' || kind === 'tote')) {
    const yBagTop = cy + height * 0.46;
    const strapOuter = Math.max(0.008, layerOffset * 0.55);

    // World coords of bag front/back top strap rings (D-rings along bag width direction)
    const dirRight = new THREE.Vector3();
    const dirUp = new THREE.Vector3();
    const dirFront = new THREE.Vector3();
    tf.extractBasis(dirRight, dirUp, dirFront);
    const ringOff = width * 0.42 * topWidthRatio;

    // Metallic D-rings
    c.appendBox({
      matIdx: 3,
      cx: -ringOff,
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
      cx: ringOff,
      cy: height * 0.47,
      cz: 0,
      w: 0.014,
      h: 0.014,
      d: 0.014,
      transform: tf,
      deformWeight: 0.0,
    });

    const ringFwd = new THREE.Vector3(cx, yBagTop, cz).addScaledVector(dirRight, -ringOff);
    const ringBack = new THREE.Vector3(cx, yBagTop, cz).addScaledVector(dirRight, ringOff);
    if (ringFwd.z < ringBack.z) {
      const tmp = ringFwd.clone();
      ringFwd.copy(ringBack);
      ringBack.copy(tmp);
    }

    const shY = (isMale ? 1.500 : 1.402) + Math.min(0.008, strapOuter * 0.35);
    const shX =
      kind === 'crossbody'
        ? isMale ? 0.110 : 0.100 // Opposite shoulder (+X)
        : -(isMale ? 0.112 : 0.104); // Same-side shoulder (-X)
    const shZ = isMale ? -0.016 : 0.014;

    const stations = [];
    const nSegHalf = 14;

    // 1. Front strap run: bag front ring -> torso chest slope -> shoulder peak
    for (let i = 0; i <= nSegHalf; i++) {
      const t = i / nSegHalf;
      const y = ringFwd.y * (1 - t) + shY * t;
      const slice = sampleTorso(y, isMale);
      const sEase = t * t * (3 - 2 * t);
      const xRaw = ringFwd.x * (1 - sEase) + shX * sEase;
      const xClamped =
        kind === 'crossbody'
          ? clamp(xRaw, -slice.rx * 0.94, slice.rx * 0.94)
          : (y > 1.15 ? Math.max(xRaw, -(slice.rx - 0.006)) : xRaw);
      const ratioX = clamp(Math.abs(xClamped) / Math.max(0.08, slice.rx), 0, 0.92);
      const zSurf = slice.cz + (slice.rzFront + strapOuter) * Math.sqrt(Math.max(0.04, 1 - ratioX * ratioX));
      const blendSurf = clamp(t / 0.34, 0, 1);
      const zTarget = i === nSegHalf ? shZ : zSurf;
      const z = ringFwd.z * (1 - blendSurf) + zTarget * blendSurf;
      const x = i === 0 ? ringFwd.x : xClamped;
      const nVec = new THREE.Vector3(x * 0.4, t > 0.85 ? 1.0 : 0.15, 1.0 - t * 0.6).normalize();
      stations.push({
        pos: new THREE.Vector3(x, y, z),
        normal: nVec,
        halfWidth: 0.011,
        halfThick: 0.0024,
        deformWeight: 1.0,
      });
    }

    // 2. Back strap run: shoulder peak -> back scapula curve -> bag rear ring
    for (let i = 1; i <= nSegHalf; i++) {
      const t = i / nSegHalf;
      const y = shY * (1 - t) + ringBack.y * t;
      const slice = sampleTorso(y, isMale);
      const sEase = t * t * (3 - 2 * t);
      const xRaw = shX * (1 - sEase) + ringBack.x * sEase;
      const xClamped =
        kind === 'crossbody'
          ? clamp(xRaw, -slice.rx * 0.94, slice.rx * 0.94)
          : (y > 1.15 ? Math.max(xRaw, -(slice.rx - 0.006)) : xRaw);
      const ratioX = clamp(Math.abs(xClamped) / Math.max(0.08, slice.rx), 0, 0.92);
      const zSurf = slice.cz - (slice.rzBack + strapOuter) * Math.sqrt(Math.max(0.04, 1 - ratioX * ratioX));
      const blendSurf = clamp((1 - t) / 0.34, 0, 1);
      const z = zSurf * blendSurf + ringBack.z * (1 - blendSurf);
      const x = i === nSegHalf ? ringBack.x : xClamped;
      const nVec = new THREE.Vector3(x * 0.4, (1 - t) > 0.85 ? 1.0 : 0.15, -(1.0 - (1 - t) * 0.6)).normalize();
      stations.push({
        pos: new THREE.Vector3(x, y, z),
        normal: nVec,
        halfWidth: 0.011,
        halfThick: 0.0024,
        deformWeight: 1.0,
      });
    }

    c.appendRibbonPath({ stations, matIdx: 2 });
  }

  return c.buildGeometry();
}

/**
 * Generates an anatomical 3D bag BufferGeometry with 4 material groups:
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
} = {}) {
  const effectiveSpec = spec || resolveBagSpec(null, 0.85);
  if (effectiveSpec.kind === 'backpack') {
    return buildBackpackGeometry({ isMale, spec: effectiveSpec, layerOffset, standalone });
  }
  if (effectiveSpec.kind === 'belt_bag') {
    return buildBeltBagGeometry({ isMale, spec: effectiveSpec, layerOffset, standalone });
  }
  return buildSideBagGeometry({ isMale, spec: effectiveSpec, layerOffset, standalone });
}
