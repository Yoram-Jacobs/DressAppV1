/**
 * Boot Surface Atlas synthesis & UV projection.
 * Keeps front lace panels sharp and unstretched while synthesizing uniform
 * grained leather from a lace-free toe-box patch for quarters, shaft, and back.
 */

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
 * Resolves anatomical progression milestones and front panel angle for a boot atlas.
 */
export function resolveBootAtlasSpec(layout) {
  const box = pickBootHeroBox(layout);
  const toeUp = Boolean(box.toeUp !== undefined ? box.toeUp : layout?.toeUp);
  const overhead = Boolean((box.isOverheadTopDown || layout?.hasOverheadCavity) && Number.isFinite(box.laceFrontFrac));
  const pToe = 0.09;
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
 * photo progression p (0 = toe, 1 = heel/collar) into boot atlas UV space.
 */
export function bootAtlasUV(theta, p, spec) {
  const u = clamp(0.5 + theta / (2 * Math.PI), 0.002, 0.998);
  const pNorm = clamp((p - spec.pToe) / Math.max(1e-4, spec.pTop - spec.pToe), 0, 1);
  const v = lerp(0.03, 0.97, pNorm);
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

function samplePhotoBilinear(rgbaData, width, height, u, vUV) {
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
  return {
    valid: true,
    r: rSum / wSum,
    g: gSum / wSum,
    b: bSum / wSum,
  };
}

/**
 * Synthesizes a 1024x1024 boot surface atlas RGBA buffer with an unstretched
 * front lace/vamp panel and seamless grained leather everywhere else.
 */
export function synthesizeBootSurfaceAtlas({
  rgbaData,
  width,
  height,
  shoeLayout,
  dominantColor = '#6b6b6e',
} = {}) {
  if (!rgbaData || !width || !height || width < 8 || height < 8 || !shoeLayout || shoeLayout.mode === 'side') {
    return null;
  }

  const spec = resolveBootAtlasSpec(shoeLayout);
  const { box, toeUp } = spec;
  const u0 = box.u0 ?? 0.04;
  const u1 = box.u1 ?? 0.96;
  const v0 = box.v0 ?? 0.04;
  const v1 = box.v1 ?? 0.96;

  const rowGeometry = (p) => {
    const vUV = toeUp ? lerp(v1, v0, p) : lerp(v0, v1, p);
    const [L, R] = getRowExtents(box, vUV, u0, u1, v0, v1);
    const center = (L + R) * 0.5;
    const half = Math.max(1e-4, (R - L) * 0.5);
    return { vUV, center, half };
  };

  // Extract lace-free toe-box leather patch
  const pLo = 0.07;
  const pHi = Math.max(0.12, spec.pLace - 0.05);
  const midRow = rowGeometry((pLo + pHi) * 0.5);
  const PW = Math.max(8, Math.round(0.80 * midRow.half * width));
  const PH = Math.max(8, Math.round((pHi - pLo) * Math.abs(v1 - v0) * height));

  const patchRGB = new Float32Array(PW * PH * 3);
  const patchValid = new Uint8Array(PW * PH);
  const validSamples = [];

  for (let py = 0; py < PH; py++) {
    const tY = PH > 1 ? py / (PH - 1) : 0.5;
    const p = lerp(pLo, pHi, tY);
    const { vUV, center, half } = rowGeometry(p);
    for (let px = 0; px < PW; px++) {
      const tX = PW > 1 ? (px / (PW - 1)) * 2 - 1 : 0;
      const u = center + tX * 0.40 * half;
      const sample = samplePhotoBilinear(rgbaData, width, height, u, vUV);
      const pIdx = py * PW + px;
      if (sample.valid) {
        patchValid[pIdx] = 1;
        patchRGB[pIdx * 3] = sample.r;
        patchRGB[pIdx * 3 + 1] = sample.g;
        patchRGB[pIdx * 3 + 2] = sample.b;
        const lum = 0.2126 * sample.r + 0.7152 * sample.g + 0.0722 * sample.b;
        validSamples.push({ r: sample.r, g: sample.g, b: sample.b, lum });
      }
    }
  }

  let leatherRGB;
  if (validSamples.length >= 16) {
    validSamples.sort((a, b) => a.lum - b.lum);
    const med = validSamples[Math.floor(validSamples.length * 0.5)];
    leatherRGB = [med.r, med.g, med.b];
  } else {
    leatherRGB = parseHexColor(dominantColor, [120, 120, 124]);
  }

  for (let i = 0; i < PW * PH; i++) {
    if (!patchValid[i]) {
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
  const { pToe, pLace, pThroat, pTop, thetaPanel } = spec;
  const xSign = toeUp ? -1 : 1;
  const leatherLum = 0.2126 * leatherRGB[0] + 0.7152 * leatherRGB[1] + 0.0722 * leatherRGB[2];

  const sampleCenterRowLum = (p) => {
    const { vUV, center, half } = rowGeometry(p);
    let sum = 0;
    let cnt = 0;
    for (let k = -2; k <= 2; k++) {
      const s = samplePhotoBilinear(rgbaData, width, height, center + (k / 2) * 0.18 * half, vUV);
      if (s.valid) {
        sum += 0.2126 * s.r + 0.7152 * s.g + 0.0722 * s.b;
        cnt++;
      }
    }
    return cnt > 0 ? sum / cnt : null;
  };

  // Trim any remaining outsole rim at the toe tip and stop before the dark collar cavity at the top.
  let effectivePToe = pToe;
  const toeScanMax = Math.min(0.16, pLace - 0.04);
  for (let p = pToe; p <= toeScanMax; p += 0.015) {
    const rLum = sampleCenterRowLum(p);
    if (rLum !== null && Math.abs(rLum - leatherLum) > 34) {
      effectivePToe = Math.min(toeScanMax, p + 0.02);
    } else if (rLum !== null) {
      break;
    }
  }

  let effectivePTop = pTop;
  if (leatherLum > 60) {
    for (let p = pLace + 0.04; p <= pTop; p += 0.02) {
      const rLum = sampleCenterRowLum(p);
      if (rLum !== null && rLum < Math.min(48, leatherLum * 0.48)) {
        effectivePTop = Math.max(pLace + 0.12, p - 0.02);
        break;
      }
    }
  }

  for (let ty = 0; ty < atlasH; ty++) {
    const v = 1 - (ty + 0.5) / atlasH;
    const p = clamp(pToe + ((v - 0.03) / 0.94) * (pTop - pToe), pToe, pTop);
    const { vUV, center, half } = rowGeometry(p);
    const my = mirrorIndex(ty, PH);

    for (let tx = 0; tx < atlasW; tx++) {
      const mx = mirrorIndex(tx, PW);
      const dIdx = (my * PW + mx) * 3;
      const lr = clamp(leatherRGB[0] + 0.75 * detail[dIdx], 0, 255);
      const lg = clamp(leatherRGB[1] + 0.75 * detail[dIdx + 1], 0, 255);
      const lb = clamp(leatherRGB[2] + 0.75 * detail[dIdx + 2], 0, 255);

      const u = (tx + 0.5) / atlasW;
      const theta = (u - 0.5) * 2 * Math.PI;
      const absTheta = Math.abs(theta);

      let outR = lr;
      let outG = lg;
      let outB = lb;

      if (absTheta < thetaPanel && p >= effectivePToe && p <= effectivePTop) {
        const uPhoto = center + half * 0.96 * Math.sin(theta) * xSign;
        const sample = samplePhotoBilinear(rgbaData, width, height, uPhoto, vUV);
        if (sample.valid) {
          const sampleLum = 0.2126 * sample.r + 0.7152 * sample.g + 0.0722 * sample.b;
          const isOutsoleBleed = p < Math.min(0.14, pLace - 0.02) && Math.abs(sampleLum - leatherLum) > 38;
          const isCavityBleed = leatherLum > 60 && p > pThroat && sampleLum < Math.min(44, leatherLum * 0.44);
          if (!isOutsoleBleed && !isCavityBleed) {
            const w = 1 - smoothstep(0.72 * thetaPanel, thetaPanel, absTheta);
            outR = lerp(lr, sample.r, w);
            outG = lerp(lg, sample.g, w);
            outB = lerp(lb, sample.b, w);
          }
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
    leatherHex: rgbToHex(leatherRGB[0], leatherRGB[1], leatherRGB[2]),
  };
}
