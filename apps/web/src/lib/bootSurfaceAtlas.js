/**
 * Boot Surface Atlas synthesis & UV projection.
 * Keeps front lace/vamp panels sharp and faithful (including natural shadows)
 * while synthesizing seamless, stripe-free grained leather for quarters, shaft, and back.
 */

export const BOOT_ATLAS_Q_LACE = 0.40;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function parseHexColor(hex, fallback = [120, 120, 124]) {
  if (typeof hex !== 'string') return fallback;
  const m = hex.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return fallback;
  const intVal = parseInt(m[1], 16);
  return [(intVal >> 16) & 255, (intVal >> 8) & 255, intVal & 255];
}

function rgbToHex(r, g, b) {
  const toHex = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function mirrorIndex(i, n) {
  if (n <= 1) return 0;
  const period = 2 * n;
  const k = ((i % period) + period) % period;
  return k < n ? k : period - 1 - k;
}

function medianOf(arr) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * 0.5)];
}

/**
 * Selects the hero bounding box from a shoe photo layout.
 */
export function pickBootHeroBox(layout) {
  const fallback = { u0: 0.04, u1: 0.96, v0: 0.04, v1: 0.96, toeUp: false };
  if (!layout) return fallback;
  if (layout.mode === 'pair' && Array.isArray(layout.boxes) && layout.boxes.length >= 2) {
    const idx = Number.isInteger(layout.heroBoxIndex) && layout.boxes[layout.heroBoxIndex]
      ? layout.heroBoxIndex
      : 0;
    return layout.boxes[idx] || fallback;
  }
  if (layout.box) return layout.box;
  return fallback;
}

/**
 * Resolves fallback progression milestones and front panel angle for a boot atlas.
 */
export function resolveBootAtlasSpec(layout) {
  const box = pickBootHeroBox(layout);
  const toeUp = Boolean(box.toeUp !== undefined ? box.toeUp : layout?.toeUp);
  const overhead = Boolean((box.isOverheadTopDown || layout?.hasOverheadCavity) && Number.isFinite(box.laceFrontFrac));
  const pToe = 0.06;
  const pLace = overhead ? clamp(1 - box.laceFrontFrac, 0.18, 0.40) : 0.30;
  const pTop = overhead
    ? clamp(
        Math.min(
          1 - (box.tongueBackFrac ?? 0.36),
          1 - (box.cavityFrontFrac ?? 0.34) - 0.02
        ),
        pLace + 0.15,
        0.80
      )
    : 0.93;
  const pThroat = lerp(pLace, pTop, 0.45);
  const thetaPanel = 0.62;
  return { box, toeUp, pToe, pLace, pThroat, pTop, thetaPanel };
}

/**
 * Maps cylindrical boot angle theta (0 = front center, +-PI = back) and
 * front progression q in [0, 1] (0 = toe tip, BOOT_ATLAS_Q_LACE = laces start, 1 = top)
 * into boot atlas UV space.
 */
export function bootAtlasUV(theta, q) {
  const u = clamp(0.5 + theta / (2 * Math.PI), 0.002, 0.998);
  const v = lerp(0.03, 0.97, clamp(q, 0, 1));
  return [u, v];
}

function getRowExtents(box, vUV, u0, u1, v0, v1) {
  if (Array.isArray(box.rowSpans) && box.rowSpans.length >= 2) {
    const vBoxFrac = clamp((vUV - v0) / Math.max(1e-4, v1 - v0), 0, 1);
    const fIdx = vBoxFrac * (box.rowSpans.length - 1);
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(box.rowSpans.length - 1, i0 + 1);
    const ft = fIdx - i0;
    const L = lerp(box.rowSpans[i0][0], box.rowSpans[i1][0], ft);
    const R = lerp(box.rowSpans[i0][1], box.rowSpans[i1][1], ft);
    return [L, R];
  }
  return [u0, u1];
}

function detectAlphaCutout(rgbaData, width, height) {
  let sampleCount = 0;
  let transparentCount = 0;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      sampleCount++;
      if (rgbaData[(y * width + x) * 4 + 3] < 128) transparentCount++;
    }
  }
  return sampleCount > 0 && transparentCount / sampleCount >= 0.02;
}

function samplePhotoBilinear(rgbaData, width, height, u, vUV, hasAlphaCutout = true) {
  const px = clamp(u * width - 0.5, 0, width - 1);
  const py = clamp((1 - vUV) * height - 0.5, 0, height - 1);
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = px - x0;
  const fy = py - y0;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  const i00 = (y0 * width + x0) * 4;
  const i10 = (y0 * width + x1) * 4;
  const i01 = (y1 * width + x0) * 4;
  const i11 = (y1 * width + x1) * 4;

  const a00 = rgbaData[i00 + 3];
  const a10 = rgbaData[i10 + 3];
  const a01 = rgbaData[i01 + 3];
  const a11 = rgbaData[i11 + 3];

  const aBilin = w00 * a00 + w10 * a10 + w01 * a01 + w11 * a11;
  if (aBilin < 128) {
    return { valid: false, r: 0, g: 0, b: 0 };
  }

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let wSum = 0;
  const accum = (idx, w, a) => {
    if (a >= 128 && w > 0) {
      rSum += rgbaData[idx] * w;
      gSum += rgbaData[idx + 1] * w;
      bSum += rgbaData[idx + 2] * w;
      wSum += w;
    }
  };
  accum(i00, w00, a00);
  accum(i10, w10, a10);
  accum(i01, w01, a01);
  accum(i11, w11, a11);

  if (wSum <= 1e-6) {
    return { valid: false, r: 0, g: 0, b: 0 };
  }

  const r = rSum / wSum;
  const g = gSum / wSum;
  const b = bSum / wSum;

  if (!hasAlphaCutout) {
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (lum > 232 && chroma < 20) {
      return { valid: false, r: 0, g: 0, b: 0 };
    }
  }

  return { valid: true, r, g, b };
}

/**
 * Detects real toe-upper start (pToeEdge), lace/vamp start (pLace), and top of front panel (pTop)
 * directly from photo row luminance & gradient profiles.
 */
export function detectFrontZones({
  rgbaData,
  width,
  height,
  hasAlphaCutout,
  spec,
  rowGeometry,
}) {
  const pixelLum = (ix, iy) => {
    const cx = clamp(ix, 0, width - 1);
    const cy = clamp(iy, 0, height - 1);
    const o = (cy * width + cx) * 4;
    return 0.2126 * rgbaData[o] + 0.7152 * rgbaData[o + 1] + 0.0722 * rgbaData[o + 2];
  };

  const rowStats = (p) => {
    const { vUV, center, half } = rowGeometry(p);
    const py = clamp(Math.round((1 - vUV) * height - 0.5), 0, height - 1);
    let lumSum = 0;
    let gradSum = 0;
    let validCnt = 0;
    const total = 17;
    for (let k = 0; k < total; k++) {
      const t = (k / (total - 1)) * 2 - 1;
      const u = center + t * 0.40 * half;
      const s = samplePhotoBilinear(rgbaData, width, height, u, vUV, hasAlphaCutout);
      if (s.valid) {
        validCnt++;
        lumSum += 0.2126 * s.r + 0.7152 * s.g + 0.0722 * s.b;
        const px = clamp(Math.round(u * width - 0.5), 0, width - 1);
        const gx = Math.abs(pixelLum(px + 1, py) - pixelLum(px - 1, py));
        const gy = Math.abs(pixelLum(px, py + 1) - pixelLum(px, py - 1));
        gradSum += gx + gy;
      }
    }
    return {
      p,
      validFrac: validCnt / total,
      mean: validCnt > 0 ? lumSum / validCnt : 0,
      grad: validCnt > 0 ? gradSum / validCnt : 0,
    };
  };

  const rows = [];
  for (let i = 0; i <= 100; i++) {
    rows.push(rowStats(i / 100));
  }

  const toePlateauMeans = rows
    .slice(16, 31)
    .filter((r) => r.validFrac >= 0.5)
    .map((r) => r.mean);
  const toePlateauLum = toePlateauMeans.length ? medianOf(toePlateauMeans) : null;

  let pToeEdge = spec.pToe;
  for (let i = 0; i <= 50; i++) {
    let ok = true;
    const baseMean = rows[i].mean;
    for (let d = 0; d < 4; d++) {
      const r = rows[i + d];
      const prev = i + d > 0 ? rows[i + d - 1] : r;
      if (
        !r ||
        r.validFrac < 0.8 ||
        r.grad >= 18 ||
        Math.abs(r.mean - prev.mean) >= 12 ||
        Math.abs(r.mean - baseMean) >= 12 ||
        (toePlateauLum !== null && Math.abs(r.mean - toePlateauLum) > 25)
      ) {
        ok = false;
        break;
      }
    }
    if (ok) {
      pToeEdge = rows[i].p + 0.01;
      break;
    }
  }

  const toeMeans = [];
  const toeGrads = [];
  for (const r of rows) {
    if (r.p >= pToeEdge && r.p <= pToeEdge + 0.12 && r.validFrac >= 0.5) {
      toeMeans.push(r.mean);
      toeGrads.push(r.grad);
    }
  }
  const leatherLum = toeMeans.length ? medianOf(toeMeans) : 100;
  const toeGrad = toeGrads.length ? medianOf(toeGrads) : 8;

  const isLaceRow = (r) =>
    r.validFrac >= 0.3 &&
    (r.grad > Math.max(18, 2.2 * toeGrad) || r.mean < 0.55 * leatherLum);

  let pLace = Math.max(pToeEdge + 0.10, spec.pLace);
  const startLaceIdx = Math.ceil((pToeEdge + 0.08) * 100);
  for (let i = startLaceIdx; i <= 85; i++) {
    if (isLaceRow(rows[i])) {
      let followHits = 0;
      for (let d = 1; d <= 3 && i + d <= 100; d++) {
        if (isLaceRow(rows[i + d])) followHits++;
      }
      if (followHits >= 2) {
        pLace = Math.max(pToeEdge + 0.10, rows[i].p - 0.01);
        break;
      }
    }
  }

  let pTop = spec.pTop;
  const startTopIdx = Math.ceil((pLace + 0.15) * 100);
  let i = startTopIdx;
  while (i <= 99) {
    const r = rows[i];
    const isDarkCavity = r.validFrac >= 0.5 && r.mean < 0.40 * leatherLum && r.grad < 14;
    const isBgInvalid = r.validFrac < 0.5;
    if (isDarkCavity || isBgInvalid) {
      const runType = isDarkCavity ? 'cavity' : 'bg';
      const runStartP = r.p;
      let j = i;
      while (j <= 99) {
        const rj = rows[j];
        const matches = runType === 'cavity'
          ? (rj.validFrac >= 0.5 && rj.mean < 0.40 * leatherLum && rj.grad < 14)
          : (rj.validFrac < 0.5);
        if (!matches) break;
        j++;
      }
      const runEndP = rows[Math.min(99, j - 1)].p;
      const span = runEndP - runStartP + 0.01;
      if ((runType === 'cavity' && span >= 0.06) || (runType === 'bg' && span >= 0.03)) {
        pTop = runStartP - 0.01;
        break;
      }
      i = j;
    } else {
      i++;
    }
  }

  pTop = clamp(pTop, pLace + 0.15, 0.97);
  return { pToeEdge, pLace, pTop, toeGrad, leatherLum };
}

/**
 * Synthesizes a 1024x1024 boot surface atlas RGBA buffer with a faithful
 * front lace/vamp panel and seamless, stripe-free grained leather everywhere else.
 */
function buildSideBootSampler(rgbaData, width, height, sideLayout) {
  if (!rgbaData || !width || !height || width < 16 || height < 16) return null;
  const hasAlphaCutout = detectAlphaCutout(rgbaData, width, height);
  const isFg = (x, y, thresh = 96) => {
    const o = (y * width + x) * 4;
    if (hasAlphaCutout) return rgbaData[o + 3] >= thresh;
    const r = rgbaData[o];
    const g = rgbaData[o + 1];
    const b = rgbaData[o + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    return !(lum > 232 && chroma < 20);
  };

  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  const rowCounts = new Int32Array(height);
  for (let y = 0; y < height; y++) {
    let rc = 0;
    for (let x = 0; x < width; x++) {
      if (isFg(x, y, 80)) {
        rc++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    rowCounts[y] = rc;
  }
  if (maxX <= minX + 8 || maxY <= minY + 8) return null;

  const fullW = maxX - minX + 1;
  const fullH = maxY - minY + 1;
  let py0 = minY;
  let py1 = maxY;

  // If the side photo contains two horizontal boots stacked vertically (tall aspect),
  // isolate the lower foreground boot cleanly at the narrowest waist between them.
  if (sideLayout?.hintedStackedSide || fullH / Math.max(1, fullW) > 0.62) {
    const scanStart = minY + Math.floor(fullH * 0.35);
    const scanEnd = minY + Math.floor(fullH * 0.68);
    let splitY = -1;
    let minRc = Infinity;
    let peakRc = 0;
    for (let y = minY; y <= maxY; y++) {
      if (rowCounts[y] > peakRc) peakRc = rowCounts[y];
    }
    for (let y = scanStart; y <= scanEnd; y++) {
      if (rowCounts[y] < minRc) {
        minRc = rowCounts[y];
        splitY = y;
      }
    }
    if (splitY > minY + 10 && maxY - splitY > 10 && minRc < peakRc * 0.90) {
      // Pick the unoccluded upper boot so the ankle collar peak and ribbed elastic gore panel aren't clipped by the lower boot's overlap.
      py1 = splitY;
    }
  }

  let px0 = width;
  let px1 = -1;
  for (let y = py0; y <= py1; y++) {
    for (let x = 0; x < width; x++) {
      if (isFg(x, y, 80)) {
        if (x < px0) px0 = x;
        if (x > px1) px1 = x;
      }
    }
  }
  if (px1 <= px0 + 8) return null;

  const bw = px1 - px0 + 1;
  const colTop = new Int32Array(bw);
  const colBot = new Int32Array(bw);
  let leftMinTop = height;
  let rightMinTop = height;
  for (let dx = 0; dx < bw; dx++) {
    const x = px0 + dx;
    let t = -1;
    let b = -1;
    for (let y = py0; y <= py1; y++) {
      if (isFg(x, y, 96)) {
        if (t === -1) t = y;
        b = y;
      }
    }
    colTop[dx] = t === -1 ? py0 : t;
    colBot[dx] = b === -1 ? py1 : b;
    if (t !== -1) {
      if (dx < bw * 0.42 && t < leftMinTop) leftMinTop = t;
      if (dx > bw * 0.58 && t < rightMinTop) rightMinTop = t;
    }
  }

  // The heel/collar end rises highest on screen (smallest Y), even when a perspective shot slopes the sole down toward the toe.
  const toeLeft = typeof sideLayout?.toeLeft === 'boolean' && !sideLayout?.hintedStackedSide
    ? sideLayout.toeLeft
    : leftMinTop > rightMinTop;

  const sample = (along, hFrac) => {
    const a = clamp(along, 0.02, 0.98);
    const fx = toeLeft ? lerp(px0, px1, a) : lerp(px1, px0, a);
    const dx = clamp(Math.round(fx) - px0, 0, bw - 1);
    const tY = colTop[dx];
    const bY = colBot[dx];
    if (bY <= tY + 2) return null;
    const fy = lerp(bY, tY, clamp(hFrac, 0.02, 0.98));
    const u = (fx + 0.5) / width;
    const vUV = 1 - (fy + 0.5) / height;
    const s = samplePhotoBilinear(rgbaData, width, height, u, vUV, hasAlphaCutout);
    return s.valid ? s : null;
  };

  return { sample, toeLeft };
}

export function synthesizeBootSurfaceAtlas({
  rgbaData,
  width,
  height,
  shoeLayout,
  dominantColor = '#6b6b6e',
  sideViewRgba = null,
  sideViewWidth = 0,
  sideViewHeight = 0,
  sideViewLayout = null,
} = {}) {
  if (!rgbaData || !width || !height || width < 8 || height < 8 || !shoeLayout || shoeLayout.mode === 'side') {
    return null;
  }
  const sideSampler = buildSideBootSampler(sideViewRgba, sideViewWidth, sideViewHeight, sideViewLayout);

  const spec = resolveBootAtlasSpec(shoeLayout);
  const { box, toeUp } = spec;
  const u0 = box.u0 ?? 0.04;
  const u1 = box.u1 ?? 0.96;
  const v0 = box.v0 ?? 0.04;
  const v1 = box.v1 ?? 0.96;
  const hasAlphaCutout = detectAlphaCutout(rgbaData, width, height);

  const rowGeometry = (p) => {
    const vUV = toeUp ? lerp(v1, v0, p) : lerp(v0, v1, p);
    const [L, R] = getRowExtents(box, vUV, u0, u1, v0, v1);
    const center = (L + R) * 0.5;
    const half = Math.max(1e-4, (R - L) * 0.5);
    return { vUV, center, half };
  };

  const zones = detectFrontZones({
    rgbaData,
    width,
    height,
    box,
    toeUp,
    hasAlphaCutout,
    spec,
    rowGeometry,
  });
  const { pToeEdge, pLace, pTop } = zones;

  // Extract clean lace-free toe-box leather patch strictly inside [pToeEdge+0.02 .. pLace-0.04]
  const pLo = pToeEdge + 0.02;
  const pHi = Math.max(pToeEdge + 0.06, pLace - 0.04);
  const midRow = rowGeometry((pLo + pHi) * 0.5);
  const PW = Math.max(8, Math.round(0.80 * midRow.half * width));
  const PH = Math.max(8, Math.round((pHi - pLo) * Math.abs(v1 - v0) * height));

  const patchRGB = new Float32Array(PW * PH * 3);
  const patchValid = new Uint8Array(PW * PH);
  const patchLum = new Float32Array(PW * PH);
  const validSamples = [];

  for (let py = 0; py < PH; py++) {
    const tY = PH > 1 ? py / (PH - 1) : 0.5;
    const p = lerp(pLo, pHi, tY);
    const { vUV, center, half } = rowGeometry(p);
    for (let px = 0; px < PW; px++) {
      const tX = PW > 1 ? (px / (PW - 1)) * 2 - 1 : 0;
      const u = center + tX * 0.40 * half;
      const sample = samplePhotoBilinear(rgbaData, width, height, u, vUV, hasAlphaCutout);
      const pIdx = py * PW + px;
      if (sample.valid) {
        patchValid[pIdx] = 1;
        patchRGB[pIdx * 3] = sample.r;
        patchRGB[pIdx * 3 + 1] = sample.g;
        patchRGB[pIdx * 3 + 2] = sample.b;
        const lum = 0.2126 * sample.r + 0.7152 * sample.g + 0.0722 * sample.b;
        patchLum[pIdx] = lum;
        validSamples.push({ r: sample.r, g: sample.g, b: sample.b, lum });
      }
    }
  }

  let leatherRGB;
  let medianLum;
  if (validSamples.length >= 16) {
    validSamples.sort((a, b) => a.lum - b.lum);
    const med = validSamples[Math.floor(validSamples.length * 0.5)];
    leatherRGB = [med.r, med.g, med.b];
    medianLum = med.lum;
  } else {
    leatherRGB = parseHexColor(dominantColor, [120, 120, 124]);
    medianLum = 0.2126 * leatherRGB[0] + 0.7152 * leatherRGB[1] + 0.0722 * leatherRGB[2];
  }

  for (let i = 0; i < PW * PH; i++) {
    if (!patchValid[i] || Math.abs(patchLum[i] - medianLum) > 25) {
      patchRGB[i * 3] = leatherRGB[0];
      patchRGB[i * 3 + 1] = leatherRGB[1];
      patchRGB[i * 3 + 2] = leatherRGB[2];
    }
  }

  // Separable box-blur to extract high-frequency leather grain detail
  const radius = Math.max(2, Math.round(Math.min(PW, PH) / 8));
  const horiz = new Float32Array(PW * PH * 3);
  for (let py = 0; py < PH; py++) {
    for (let px = 0; px < PW; px++) {
      let rS = 0;
      let gS = 0;
      let bS = 0;
      let cnt = 0;
      const xStart = Math.max(0, px - radius);
      const xEnd = Math.min(PW - 1, px + radius);
      for (let kx = xStart; kx <= xEnd; kx++) {
        const idx = (py * PW + kx) * 3;
        rS += patchRGB[idx];
        gS += patchRGB[idx + 1];
        bS += patchRGB[idx + 2];
        cnt++;
      }
      const outIdx = (py * PW + px) * 3;
      horiz[outIdx] = rS / cnt;
      horiz[outIdx + 1] = gS / cnt;
      horiz[outIdx + 2] = bS / cnt;
    }
  }

  const detail = new Float32Array(PW * PH * 3);
  for (let py = 0; py < PH; py++) {
    const yStart = Math.max(0, py - radius);
    const yEnd = Math.min(PH - 1, py + radius);
    const cnt = yEnd - yStart + 1;
    for (let px = 0; px < PW; px++) {
      let rS = 0;
      let gS = 0;
      let bS = 0;
      for (let ky = yStart; ky <= yEnd; ky++) {
        const idx = (ky * PW + px) * 3;
        rS += horiz[idx];
        gS += horiz[idx + 1];
        bS += horiz[idx + 2];
      }
      const outIdx = (py * PW + px) * 3;
      detail[outIdx] = patchRGB[outIdx] - rS / cnt;
      detail[outIdx + 1] = patchRGB[outIdx + 1] - gS / cnt;
      detail[outIdx + 2] = patchRGB[outIdx + 2] - bS / cnt;
    }
  }

  const atlasW = 1024;
  const atlasH = 1024;
  const data = new Uint8ClampedArray(atlasW * atlasH * 4);
  const { thetaPanel } = spec;
  const xSign = toeUp ? -1 : 1;

  for (let ty = 0; ty < atlasH; ty++) {
    const v = 1 - (ty + 0.5) / atlasH;
    const q = clamp((v - 0.03) / 0.94, 0, 1);
    const p = q < BOOT_ATLAS_Q_LACE
      ? lerp(pToeEdge, pLace, q / BOOT_ATLAS_Q_LACE)
      : lerp(pLace, pTop, (q - BOOT_ATLAS_Q_LACE) / (1 - BOOT_ATLAS_Q_LACE));
    const { vUV, center, half } = rowGeometry(p);
    const my = mirrorIndex(ty, PH);
    const qFade = 1 - smoothstep(0.97, 1.0, q);

    for (let tx = 0; tx < atlasW; tx++) {
      const mx = mirrorIndex(tx, PW);
      const dIdx = (my * PW + mx) * 3;
      const lr = clamp(leatherRGB[0] + clamp(0.6 * detail[dIdx], -14, 14), 0, 255);
      const lg = clamp(leatherRGB[1] + clamp(0.6 * detail[dIdx + 1], -14, 14), 0, 255);
      const lb = clamp(leatherRGB[2] + clamp(0.6 * detail[dIdx + 2], -14, 14), 0, 255);

      const u = (tx + 0.5) / atlasW;
      const theta = (u - 0.5) * 2 * Math.PI;
      const absTheta = Math.abs(theta);

      let outR = lr;
      let outG = lg;
      let outB = lb;

      // Project real side-view photo (elastic gore panels, quarter & welt stitching) onto side quarters & shaft.
      if (sideSampler && absTheta > thetaPanel * 0.62) {
        const sideFadeIn = smoothstep(thetaPanel * 0.62, thetaPanel * 1.15, absTheta);
        const sideFadeOut = 1 - smoothstep(Math.PI * 0.80, Math.PI * 0.96, absTheta);
        const sideW = sideFadeIn * sideFadeOut;
        if (sideW > 0.005) {
          let along;
          let hFrac;
          if (q >= BOOT_ATLAS_Q_LACE) {
            const vShaft = clamp((q - BOOT_ATLAS_Q_LACE) / Math.max(1e-4, 1 - BOOT_ATLAS_Q_LACE), 0, 1);
            // Map front-side (0.62*thetaPanel) through pure lateral (pi/2) to rear heel (0.90*pi)
            // so the ribbed elastic gore panel (along ~0.58..0.86) lands dead-center on both sides of the ankle.
            const tAng = clamp((absTheta - thetaPanel * 0.62) / Math.max(1e-4, Math.PI * 0.90 - thetaPanel * 0.62), 0, 1);
            along = lerp(0.48, 0.90, tAng);
            // Keep hFrac strictly inside the clean shaft body (above sole & below collar lip) so the elastic panel + stitching fill cleanly.
            hFrac = lerp(0.28, 0.80, vShaft);
          } else {
            const tVamp = clamp(q / Math.max(1e-4, BOOT_ATLAS_Q_LACE), 0, 1);
            along = lerp(0.06, 0.46, tVamp);
            const wallFrac = clamp((absTheta - thetaPanel * 0.62) / Math.max(1e-4, Math.PI * 0.5 - thetaPanel * 0.62), 0, 1);
            // Near the welt rim (wallFrac -> 1) sample the contrast welt stitching (0.06..0.24); higher up sample smooth vamp leather.
            hFrac = lerp(0.58, 0.14, wallFrac);
          }
          const sideSample = sideSampler.sample(along, hFrac);
          if (sideSample) {
            outR = lerp(outR, sideSample.r, sideW);
            outG = lerp(outG, sideSample.g, sideW);
            outB = lerp(outB, sideSample.b, sideW);
          }
        }
      }

      if (absTheta < thetaPanel) {
        const uPhoto = center + half * 0.96 * Math.sin(theta) * xSign;
        const sample = samplePhotoBilinear(rgbaData, width, height, uPhoto, vUV, hasAlphaCutout);
        if (sample.valid) {
          const w = (1 - smoothstep(0.72 * thetaPanel, thetaPanel, absTheta)) * qFade;
          outR = lerp(outR, sample.r, w);
          outG = lerp(outG, sample.g, w);
          outB = lerp(outB, sample.b, w);
        }
      }

      const oIdx = (ty * atlasW + tx) * 4;
      data[oIdx] = clamp(Math.round(outR), 0, 255);
      data[oIdx + 1] = clamp(Math.round(outG), 0, 255);
      data[oIdx + 2] = clamp(Math.round(outB), 0, 255);
      data[oIdx + 3] = 255;
    }
  }

  return {
    data,
    width: atlasW,
    height: atlasH,
    spec,
    zones: { pToeEdge, pLace, pTop },
    leatherHex: rgbToHex(leatherRGB[0], leatherRGB[1], leatherRGB[2]),
    usedRealSidePhoto: Boolean(sideSampler),
  };
}
