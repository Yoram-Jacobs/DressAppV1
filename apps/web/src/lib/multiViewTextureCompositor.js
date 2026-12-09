/**
 * Unified Multi-Angle Texture Compositor for all DressApp 3D garment slots
 * (`headwear`, `top`, `outerwear`, `dress`, `bottom`, `bag`, `gloves`, `belt`).
 *
 * Converts multi-POV item-group images (`front`, `back`, `leftSide`, `rightSide`, `top`)
 * into unwrapped, feathered RGBA surface textures and atlas descriptors with zero
 * transparent-margin bleed, mirroring `buildShoeSurfaceTextures`'s architecture across
 * the entire closet.
 *
 * Pure RGBA buffer synthesizers are exported independently of Three.js/DOM Canvas so
 * Jest unit tests can verify pixel-level output directly.
 */
import * as THREE from 'three';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clampInt = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (e0, e1, x) => {
  if (Math.abs(e1 - e0) < 1e-6) return x >= e1 ? 1 : 0;
  if (e1 < e0) {
    const t = clamp01((e0 - x) / (e0 - e1));
    return t * t * (3 - 2 * t);
  }
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

export function parseHexRgb(hex, fallback = [196, 188, 178]) {
  if (typeof hex !== 'string') return [...fallback];
  const m = hex.trim().match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i);
  if (!m) return [...fallback];
  let raw = m[1];
  if (raw.length === 3) {
    raw = raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2];
  }
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16),
  ];
}

/**
 * Extracts `{ data: Uint8ClampedArray, width, height }` from either an ImageData-like
 * buffer or a browser HTMLCanvasElement.
 */
export function extractRgbaSource(source) {
  if (!source) return null;
  if (source.data && Number.isFinite(source.width) && Number.isFinite(source.height) && source.width > 0 && source.height > 0) {
    const data = source.data instanceof Uint8ClampedArray ? source.data : new Uint8ClampedArray(source.data);
    return { data, width: source.width, height: source.height };
  }
  if (typeof source.getContext === 'function' && source.width > 0 && source.height > 0) {
    try {
      const ctx = source.getContext('2d', { willReadFrequently: true });
      const imgData = ctx?.getImageData?.(0, 0, source.width, source.height);
      if (imgData?.data?.length) {
        return {
          data: imgData.data instanceof Uint8ClampedArray ? imgData.data : new Uint8ClampedArray(imgData.data),
          width: imgData.width,
          height: imgData.height,
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Finds the tight foreground bounding box and per-row horizontal opaque spans
 * using the Three.js bottom-up V coordinate convention (py=0 top => v=1, py=H-1 bottom => v=0).
 */
export function getOpaqueBounds(rgba, alphaThreshold = 14) {
  if (!rgba?.data || !rgba.width || !rgba.height) {
    return { valid: false, x0: 0, x1: 0, y0: 0, y1: 0, u0: 0, u1: 1, v0: 0, v1: 1, rowSpans: [] };
  }
  const { data, width: w, height: h } = rgba;
  let x0 = w;
  let x1 = -1;
  let y0 = h;
  let y1 = -1;
  const rowSpans = new Array(h);

  for (let py = 0; py < h; py++) {
    let rL = w;
    let rR = -1;
    const rowOff = py * w * 4;
    for (let px = 0; px < w; px++) {
      if (data[rowOff + px * 4 + 3] >= alphaThreshold) {
        if (px < rL) rL = px;
        if (px > rR) rR = px;
      }
    }
    if (rR >= rL) {
      rowSpans[py] = [rL, rR];
      if (rL < x0) x0 = rL;
      if (rR > x1) x1 = rR;
      if (py < y0) y0 = py;
      if (py > y1) y1 = py;
    } else {
      rowSpans[py] = null;
    }
  }

  if (x1 < x0 || y1 < y0) {
    return { valid: false, x0: 0, x1: w - 1, y0: 0, y1: h - 1, u0: 0, u1: 1, v0: 0, v1: 1, rowSpans };
  }
  const denomW = Math.max(1, w - 1);
  const denomH = Math.max(1, h - 1);
  return {
    valid: true,
    x0,
    x1,
    y0,
    y1,
    u0: x0 / denomW,
    u1: x1 / denomW,
    v0: 1 - y1 / denomH,
    v1: 1 - y0 / denomH,
    rowSpans,
  };
}

/**
 * Samples `(u, v)` in Three.js bottom-up UV coordinates (`v=0` bottom, `v=1` top) using
 * bilinear filtering constrained to opaque pixels in the active row span, falling back
 * to the nearest opaque row or `fallbackRgb` so transparent halos never bleed in.
 */
export function sampleBilinearOpaque(rgba, bounds, u, v, fallbackRgb, alphaThreshold = 14) {
  if (!rgba?.data || !bounds?.valid) return [...fallbackRgb, 255];
  const { data, width: w, height: h } = rgba;
  const fy = clamp01(1 - clamp01(v)) * Math.max(1, h - 1);
  const py0 = clampInt(Math.floor(fy), bounds.y0, bounds.y1);
  const py1 = clampInt(py0 + 1, bounds.y0, bounds.y1);
  const ty = fy - py0;

  const findRowSpan = (py) => {
    if (bounds.rowSpans[py]) return bounds.rowSpans[py];
    for (let d = 1; d < 24; d++) {
      if (py - d >= bounds.y0 && bounds.rowSpans[py - d]) return bounds.rowSpans[py - d];
      if (py + d <= bounds.y1 && bounds.rowSpans[py + d]) return bounds.rowSpans[py + d];
    }
    return [bounds.x0, bounds.x1];
  };

  const sampleRow = (py, uTarget) => {
    const [rL, rR] = findRowSpan(py);
    const fx = clampInt(Math.round(clamp01(uTarget) * Math.max(1, w - 1)), rL, rR);
    const spanPx = clamp01(uTarget) * Math.max(1, w - 1);
    const pxA = clampInt(Math.floor(spanPx), rL, rR);
    const pxB = clampInt(pxA + 1, rL, rR);
    const tx = clamp01(spanPx - pxA);
    const iA = (py * w + pxA) * 4;
    const iB = (py * w + pxB) * 4;
    const aA = data[iA + 3] >= alphaThreshold;
    const aB = data[iB + 3] >= alphaThreshold;
    if (aA && aB) {
      return [
        data[iA] * (1 - tx) + data[iB] * tx,
        data[iA + 1] * (1 - tx) + data[iB + 1] * tx,
        data[iA + 2] * (1 - tx) + data[iB + 2] * tx,
      ];
    }
    if (aA) return [data[iA], data[iA + 1], data[iA + 2]];
    if (aB) return [data[iB], data[iB + 1], data[iB + 2]];
    const iFallback = (py * w + fx) * 4;
    if (data[iFallback + 3] >= alphaThreshold) {
      return [data[iFallback], data[iFallback + 1], data[iFallback + 2]];
    }
    return fallbackRgb;
  };

  const c0 = sampleRow(py0, u);
  const c1 = sampleRow(py1, u);
  return [
    Math.round(c0[0] * (1 - ty) + c1[0] * ty),
    Math.round(c0[1] * (1 - ty) + c1[1] * ty),
    Math.round(c0[2] * (1 - ty) + c1[2] * ty),
    255,
  ];
}

/**
 * Samples an opaque-normalized region inside `src`:
 * `(nu, nv) in [0..1]^2` maps onto the opaque foreground span `[u0..u1] x [v0..v1]`
 * of `src` (insetting outer pixels slightly to avoid edge matting fringe).
 */
function sampleNormalizedForeground(src, bounds, nu, nv, fallbackRgb, insetU = 0.015, insetV = 0.01) {
  if (!src || !bounds?.valid) return fallbackRgb;
  const uSpan = Math.max(1e-3, bounds.u1 - bounds.u0);
  const vSpan = Math.max(1e-3, bounds.v1 - bounds.v0);
  const mappedU = bounds.u0 + (insetU + clamp01(nu) * (1 - 2 * insetU)) * uSpan;
  const mappedV = bounds.v0 + (insetV + clamp01(nv) * (1 - 2 * insetV)) * vSpan;
  return sampleBilinearOpaque(src, bounds, mappedU, mappedV, fallbackRgb);
}

/**
 * Computes average opaque RGB within a normalized `(nu0..nu1, nv0..nv1)` box of an RGBA source.
 */
function computeRegionMeanRgb(src, bounds, nu0, nu1, nv0, nv1, fallbackRgb) {
  if (!src || !bounds?.valid) return [...fallbackRgb];
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let iy = 0; iy < 8; iy++) {
    const nv = nv0 + (iy + 0.5) * ((nv1 - nv0) / 8);
    for (let ix = 0; ix < 8; ix++) {
      const nu = nu0 + (ix + 0.5) * ((nu1 - nu0) / 8);
      const px = sampleNormalizedForeground(src, bounds, nu, nv, fallbackRgb, 0.02, 0.02);
      r += px[0];
      g += px[1];
      b += px[2];
      n++;
    }
  }
  return n > 0 ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : [...fallbackRgb];
}

/**
 * Fills any transparent (`alpha < 128`) pixels across a synthesized texture using horizontal
 * nearest opaque pixel extrusion followed by vertical extrapolation so bilinear mipmapping
 * never smears background/black edge color onto UV seams.
 */
export function fillTransparentRgba(data, width, height, dominantColor = '#cbd5e1') {
  const fallbackRgb = parseHexRgb(dominantColor, [196, 188, 178]);
  for (let py = 0; py < height; py++) {
    const rowOff = py * width * 4;
    let firstValid = -1;
    let lastValid = -1;
    for (let px = 0; px < width; px++) {
      if (data[rowOff + px * 4 + 3] >= 128) {
        if (firstValid < 0) firstValid = px;
        lastValid = px;
      }
    }
    if (firstValid < 0) continue;
    for (let px = 0; px < firstValid; px++) {
      const dst = rowOff + px * 4;
      const src = rowOff + firstValid * 4;
      data[dst] = data[src];
      data[dst + 1] = data[src + 1];
      data[dst + 2] = data[src + 2];
      data[dst + 3] = 255;
    }
    let lastPx = firstValid;
    for (let px = firstValid + 1; px <= lastValid; px++) {
      const idx = rowOff + px * 4;
      if (data[idx + 3] >= 128) {
        lastPx = px;
      } else {
        const src = rowOff + lastPx * 4;
        data[idx] = data[src];
        data[idx + 1] = data[src + 1];
        data[idx + 2] = data[src + 2];
        data[idx + 3] = 255;
      }
    }
    for (let px = lastValid + 1; px < width; px++) {
      const dst = rowOff + px * 4;
      const src = rowOff + lastValid * 4;
      data[dst] = data[src];
      data[dst + 1] = data[src + 1];
      data[dst + 2] = data[src + 2];
      data[dst + 3] = 255;
    }
  }
  // Fill any completely empty top/bottom rows
  let firstValidRow = -1;
  let lastValidRow = -1;
  for (let py = 0; py < height; py++) {
    if (data[py * width * 4 + 3] >= 128) {
      if (firstValidRow < 0) firstValidRow = py;
      lastValidRow = py;
    }
  }
  if (firstValidRow < 0) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = fallbackRgb[0];
      data[i + 1] = fallbackRgb[1];
      data[i + 2] = fallbackRgb[2];
      data[i + 3] = 255;
    }
    return data;
  }
  for (let py = 0; py < height; py++) {
    if (data[py * width * 4 + 3] >= 128) continue;
    const refPy = py < firstValidRow ? firstValidRow : lastValidRow;
    const dstStart = py * width * 4;
    const srcStart = refPy * width * 4;
    data.copyWithin(dstStart, srcStart, srcStart + width * 4);
  }
  return data;
}

/**
 * Computes angular sample weight around a cardinal angle center `centerDeg` with feathering.
 */
function angularWeight(deg, centerDeg, halfSpanDeg) {
  let diff = ((deg - centerDeg + 540) % 360) - 180;
  diff = Math.abs(diff);
  if (diff >= halfSpanDeg) return 0;
  const inner = halfSpanDeg * 0.35;
  if (diff <= inner) return 1;
  const t = clamp01((halfSpanDeg - diff) / Math.max(1e-4, halfSpanDeg - inner));
  return t * t * (3 - 2 * t);
}

/**
 * Maps `headwear` angle images (`frontRgba`, `backRgba`, `leftSideRgba`, `rightSideRgba`, `topRgba`)
 * into a unified 1024x512 360° equirectangular panorama + Crown Top Dome atlas (`Group 0` compatible).
 *
 * Coordinate convention (Three.js headwear mesh `x = r*sin(theta), z = r*cos(theta)`):
 *   - Panorama Band (`v ∈ [0.02..0.76]`):
 *       `u = 0.5 + theta / (2π)`:
 *       - `u = 0.00 / 1.00` (`±180°`): Back `-Z` (`backRgba`)
 *       - `u = 0.25` (`-90°`): Right ear `-X` (`rightSideRgba`, brim pointing right)
 *       - `u = 0.50` (`0°`): Front `+Z` (`frontRgba`)
 *       - `u = 0.75` (`+90°`): Left ear `+X` (`leftSideRgba`, brim pointing left)
 *   - Crown Top Dome (`v ∈ [0.76..0.98]`):
 *       Blends upper crown roof fabric from `topRgba` (if provided) or the uppermost bright
 *       panel band of non-front views (`backRgba` / side views) seamlessly from `v = 0.76` to `0.98`
 *       so crown domes never collapse into front-only black mesh highlights.
 */
export function synthesizeHeadwearSurfaceAtlas({
  frontRgba = null,
  backRgba = null,
  leftSideRgba = null,
  rightSideRgba = null,
  topRgba = null,
  dominantColor = '#c8bfb2',
  width = 1024,
  height = 512,
} = {}) {
  const fSrc = extractRgbaSource(frontRgba);
  const bSrc = extractRgbaSource(backRgba);
  const lSrc = extractRgbaSource(leftSideRgba);
  const rSrc = extractRgbaSource(rightSideRgba);
  const tSrc = extractRgbaSource(topRgba);

  if (!fSrc && !bSrc && !lSrc && !rSrc && !tSrc) return null;

  const fallbackRgb = parseHexRgb(dominantColor, [196, 188, 178]);
  const fBounds = getOpaqueBounds(fSrc);
  const bBounds = getOpaqueBounds(bSrc);
  const lBounds = getOpaqueBounds(lSrc);
  const rBounds = getOpaqueBounds(rSrc);
  const tBounds = getOpaqueBounds(tSrc);

  // Mirror single available side profile cleanly if the opposite ear angle wasn't photographed
  const effLeftSrc = lSrc || rSrc;
  const effLeftBounds = lSrc ? lBounds : rBounds;
  const effLeftMirrored = !lSrc && Boolean(rSrc);

  const effRightSrc = rSrc || lSrc;
  const effRightBounds = rSrc ? rBounds : lBounds;
  const effRightMirrored = !rSrc && Boolean(lSrc);

  const data = new Uint8ClampedArray(width * height * 4);

  const PAN_V0 = 0.02;
  const PAN_V1 = 0.76;
  const TOP_V1 = 0.98;

  // Estimate bright top-roof panel tone from side/back crown apexes or topRgba
  const crownTopSource = tSrc
    ? { src: tSrc, bounds: tBounds }
    : (bSrc ? { src: bSrc, bounds: bBounds } : (lSrc ? { src: lSrc, bounds: lBounds } : (rSrc ? { src: rSrc, bounds: rBounds } : { src: fSrc, bounds: fBounds })));
  const zenithRgb = crownTopSource.src
    ? computeRegionMeanRgb(crownTopSource.src, crownTopSource.bounds, 0.30, 0.70, 0.80, 0.96, fallbackRgb)
    : [...fallbackRgb];

  for (let py = 0; py < height; py++) {
    const vAtlas = 1 - py / Math.max(1, height - 1);
    const inTopZone = vAtlas > PAN_V1;
    // Remap panorama vertical coordinate [PAN_V0..PAN_V1] -> photo foreground [0..1]
    const nvPan = clamp01((vAtlas - PAN_V0) / Math.max(1e-4, PAN_V1 - PAN_V0));
    const topBlend = inTopZone ? smoothstep(PAN_V1, TOP_V1, vAtlas) : 0;

    for (let px = 0; px < width; px++) {
      const u = px / Math.max(1, width - 1);
      const deg = (u - 0.5) * 360; // -180..+180 (0 = front, +90 = +X left ear, -90 = -X right ear, +-180 = back)

      let wF = fSrc ? angularWeight(deg, 0, 58) : 0;
      let wL = effLeftSrc ? angularWeight(deg, 90, 62) : 0;
      let wR = effRightSrc ? angularWeight(deg, -90, 62) : 0;
      let wB = bSrc ? angularWeight(deg, 180, 62) : 0;

      // Fallback weights if some cardinal photos are missing
      if (!bSrc) {
        if (effLeftSrc) wL += angularWeight(deg, 180, 70) * 0.75;
        if (effRightSrc) wR += angularWeight(deg, 180, 70) * 0.75;
        if (fSrc && !effLeftSrc && !effRightSrc) wF += angularWeight(deg, 180, 95);
      }
      if (!effLeftSrc && !effRightSrc && fSrc) {
        wF += angularWeight(deg, 90, 75) + angularWeight(deg, -90, 75);
      }
      if (!fSrc) {
        if (effLeftSrc) wL += angularWeight(deg, 0, 60);
        if (effRightSrc) wR += angularWeight(deg, 0, 60);
        if (bSrc && !effLeftSrc && !effRightSrc) wB += angularWeight(deg, 0, 95);
      }

      const wSum = wF + wL + wR + wB;
      let accR = 0;
      let accG = 0;
      let accB = 0;

      if (wSum > 1e-4) {
        if (wF > 0 && fSrc) {
          // Front photo [-58..+58 deg] -> nu in [0.05..0.95]
          const nuF = clamp01(0.5 + (deg / 58) * 0.45);
          const col = sampleNormalizedForeground(fSrc, fBounds, nuF, nvPan, fallbackRgb, 0.02, 0.015);
          accR += col[0] * wF;
          accG += col[1] * wF;
          accB += col[2] * wF;
        }
        if (wL > 0 && effLeftSrc) {
          // +X view (+90 deg): photo left=front (0 deg), photo right=back (+180 deg)
          const rawNuL = clamp01(deg / 180);
          const nuL = effLeftMirrored ? (1 - rawNuL) : rawNuL;
          const col = sampleNormalizedForeground(effLeftSrc, effLeftBounds, nuL, nvPan, fallbackRgb, 0.025, 0.015);
          accR += col[0] * wL;
          accG += col[1] * wL;
          accB += col[2] * wL;
        }
        if (wR > 0 && effRightSrc) {
          // -X view (-90 deg): photo left=back (-180 deg), photo right=front (0 deg)
          const rawNuR = clamp01((deg + 180) / 180);
          const nuR = effRightMirrored ? (1 - rawNuR) : rawNuR;
          const col = sampleNormalizedForeground(effRightSrc, effRightBounds, nuR, nvPan, fallbackRgb, 0.025, 0.015);
          accR += col[0] * wR;
          accG += col[1] * wR;
          accB += col[2] * wR;
        }
        if (wB > 0 && bSrc) {
          // Back view (+-180 deg): looking toward +Z, +X (+90..+180) is image LEFT (nu 0..0.5),
          // -X (-180..-90) is image RIGHT (nu 0.5..1).
          const backRelDeg = deg >= 0 ? (deg - 180) : (deg + 180); // in [-90..+90], 0 at rear center
          const nuB = clamp01(0.5 - (backRelDeg / 90) * 0.46);
          const col = sampleNormalizedForeground(bSrc, bBounds, nuB, nvPan, fallbackRgb, 0.02, 0.015);
          accR += col[0] * wB;
          accG += col[1] * wB;
          accB += col[2] * wB;
        }
        accR /= wSum;
        accG /= wSum;
        accB /= wSum;
      } else {
        accR = fallbackRgb[0];
        accG = fallbackRgb[1];
        accB = fallbackRgb[2];
      }

      if (topBlend > 0) {
        let topR = zenithRgb[0];
        let topG = zenithRgb[1];
        let topB = zenithRgb[2];
        if (tSrc) {
          const rNorm = 1 - topBlend;
          const rad = (deg * Math.PI) / 180;
          const tNu = clamp01(0.5 + 0.36 * rNorm * Math.sin(rad));
          const tNv = clamp01(0.5 + 0.36 * rNorm * Math.cos(rad));
          const tCol = sampleNormalizedForeground(tSrc, tBounds, tNu, tNv, zenithRgb, 0.05, 0.05);
          topR = tCol[0];
          topG = tCol[1];
          topB = tCol[2];
        } else if (bSrc || lSrc || rSrc) {
          // Blend crown-top pixels from uppermost bright section across back + side panels
          const apexNv = clamp01(0.84 + 0.12 * topBlend);
          const sideBackSrc = bSrc || effLeftSrc || effRightSrc;
          const sideBackBounds = bSrc ? bBounds : (effLeftSrc ? effLeftBounds : effRightBounds);
          const panelU = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin((deg * Math.PI) / 180));
          const pCol = sampleNormalizedForeground(sideBackSrc, sideBackBounds, panelU, apexNv, zenithRgb, 0.04, 0.02);
          topR = pCol[0] * 0.55 + zenithRgb[0] * 0.45;
          topG = pCol[1] * 0.55 + zenithRgb[1] * 0.45;
          topB = pCol[2] * 0.55 + zenithRgb[2] * 0.45;
        }
        accR = accR * (1 - topBlend) + topR * topBlend;
        accG = accG * (1 - topBlend) + topG * topBlend;
        accB = accB * (1 - topBlend) + topB * topBlend;
      }

      const idx = (py * width + px) * 4;
      data[idx] = clampInt(Math.round(accR), 0, 255);
      data[idx + 1] = clampInt(Math.round(accG), 0, 255);
      data[idx + 2] = clampInt(Math.round(accB), 0, 255);
      data[idx + 3] = 255;
    }
  }

  return {
    atlasData: data,
    atlasWidth: width,
    atlasHeight: height,
    headwearAtlasMeta: {
      hasMultiViewAtlas: true,
      hasBackView: Boolean(bSrc),
      hasSideViews: Boolean(lSrc || rSrc),
      hasTopView: Boolean(tSrc),
      panoramaVMin: PAN_V0,
      panoramaVMax: PAN_V1,
      crownTopVMax: TOP_V1,
    },
  };
}

/**
 * Multi-angle buffer compositor for core apparel (`top`, `outerwear`, `dress`, `bottom`):
 *   - Uses `backRgba` when present, aligned across canvas dimensions.
 *   - Feathers lateral wrap margins (`u in [0..0.14]` & `[0.86..1]`) using central strips
 *     of `leftSideRgba` / `rightSideRgba` when photographed, so pockets, side stripes, buttons,
 *     and cuff hems wrap organically around the silhouette.
 *   - Produces a dedicated `sideTileData` (`256 x 512`) sampled from real side view(s) for
 *     Group 2 (`fabricTileMat` / `appendSideFlankTileStrip`) instead of falling back to a flat chest chip.
 */
export function synthesizeApparelMultiViewBuffers({
  frontRgba = null,
  backRgba = null,
  leftSideRgba = null,
  rightSideRgba = null,
  dominantColor = '#cbd5e1',
  width = 512,
  height = 512,
} = {}) {
  const fSrc = extractRgbaSource(frontRgba);
  const bSrc = extractRgbaSource(backRgba);
  const lSrc = extractRgbaSource(leftSideRgba);
  const rSrc = extractRgbaSource(rightSideRgba);
  if (!bSrc && !lSrc && !rSrc) return null;

  const fallbackRgb = parseHexRgb(dominantColor, [196, 188, 178]);
  const fBounds = getOpaqueBounds(fSrc);
  const bBounds = getOpaqueBounds(bSrc);
  const lBounds = getOpaqueBounds(lSrc);
  const rBounds = getOpaqueBounds(rSrc);

  const outW = fSrc?.width || width;
  const outH = fSrc?.height || height;
  let backData = null;

  if (bSrc || lSrc || rSrc) {
    backData = new Uint8ClampedArray(outW * outH * 4);
    const baseSrc = bSrc || fSrc;
    const baseBounds = bSrc ? bBounds : fBounds;
    const effL = lSrc || rSrc;
    const effLBounds = lSrc ? lBounds : rBounds;
    const effR = rSrc || lSrc;
    const effRBounds = rSrc ? rBounds : lBounds;

    for (let py = 0; py < outH; py++) {
      const v = 1 - py / Math.max(1, outH - 1);
      for (let px = 0; px < outW; px++) {
        const u = px / Math.max(1, outW - 1);
        const baseCol = baseSrc
          ? sampleBilinearOpaque(baseSrc, baseBounds, u, v, fallbackRgb)
          : [...fallbackRgb, 255];

        let r = baseCol[0];
        let g = baseCol[1];
        let b = baseCol[2];

        // Feather real side-view center column into left/right flanks of back texture
        if (effL && u < 0.16) {
          const wSide = (1 - smoothstep(0.04, 0.16, u)) * 0.78;
          const sideNu = clamp01(0.35 + (u / 0.16) * 0.30);
          const sCol = sampleNormalizedForeground(effL, effLBounds, sideNu, v, fallbackRgb, 0.05, 0.02);
          r = r * (1 - wSide) + sCol[0] * wSide;
          g = g * (1 - wSide) + sCol[1] * wSide;
          b = b * (1 - wSide) + sCol[2] * wSide;
        } else if (effR && u > 0.84) {
          const wSide = smoothstep(0.84, 0.96, u) * 0.78;
          const sideNu = clamp01(0.35 + ((u - 0.84) / 0.16) * 0.30);
          const sCol = sampleNormalizedForeground(effR, effRBounds, sideNu, v, fallbackRgb, 0.05, 0.02);
          r = r * (1 - wSide) + sCol[0] * wSide;
          g = g * (1 - wSide) + sCol[1] * wSide;
          b = b * (1 - wSide) + sCol[2] * wSide;
        }

        const idx = (py * outW + px) * 4;
        backData[idx] = clampInt(Math.round(r), 0, 255);
        backData[idx + 1] = clampInt(Math.round(g), 0, 255);
        backData[idx + 2] = clampInt(Math.round(b), 0, 255);
        backData[idx + 3] = 255;
      }
    }
    fillTransparentRgba(backData, outW, outH, dominantColor);
  }

  let sideTileData = null;
  const sideTileW = 256;
  const sideTileH = 512;
  const primarySide = lSrc || rSrc;
  const primarySideBounds = lSrc ? lBounds : rBounds;
  if (primarySide && primarySideBounds.valid) {
    sideTileData = new Uint8ClampedArray(sideTileW * sideTileH * 4);
    for (let py = 0; py < sideTileH; py++) {
      const nv = 1 - py / Math.max(1, sideTileH - 1);
      for (let px = 0; px < sideTileW; px++) {
        const nu = clamp01(0.28 + (px / Math.max(1, sideTileW - 1)) * 0.44);
        const col = sampleNormalizedForeground(primarySide, primarySideBounds, nu, nv, fallbackRgb, 0.03, 0.02);
        const idx = (py * sideTileW + px) * 4;
        sideTileData[idx] = col[0];
        sideTileData[idx + 1] = col[1];
        sideTileData[idx + 2] = col[2];
        sideTileData[idx + 3] = 255;
      }
    }
  }

  return {
    backData,
    backWidth: outW,
    backHeight: outH,
    sideTileData,
    sideTileWidth: sideTileW,
    sideTileHeight: sideTileH,
    usedRealBackPhoto: Boolean(bSrc),
    usedRealSidePhoto: Boolean(lSrc || rSrc),
  };
}

/**
 * Multi-angle buffer compositor for `bag` Material 1 (side gussets + back wall).
 * Aligns cleanly with `bagBuilder3D.js`:
 *   - Central region (`u in [0.18..0.82]`) shows `backRgba` (rear pocket, backpack padded straps, logo).
 *   - Outer lateral strips (`u < 0.20` and `u > 0.80`) blend smoothly from `leftSideRgba`/`rightSideRgba`
 *     so side slip pockets, gusset pleats, and zipper pulls render authentically.
 */
export function synthesizeBagMultiViewBuffers({
  frontRgba = null,
  backRgba = null,
  leftSideRgba = null,
  rightSideRgba = null,
  dominantColor = '#3b2f2a',
  width = 512,
  height = 512,
} = {}) {
  const fSrc = extractRgbaSource(frontRgba);
  const bSrc = extractRgbaSource(backRgba);
  const lSrc = extractRgbaSource(leftSideRgba);
  const rSrc = extractRgbaSource(rightSideRgba);
  if (!bSrc && !lSrc && !rSrc) return null;

  const fallbackRgb = parseHexRgb(dominantColor, [59, 47, 42]);
  const fBounds = getOpaqueBounds(fSrc);
  const bBounds = getOpaqueBounds(bSrc);
  const lBounds = getOpaqueBounds(lSrc);
  const rBounds = getOpaqueBounds(rSrc);

  const outW = fSrc?.width || width;
  const outH = fSrc?.height || height;
  const backData = new Uint8ClampedArray(outW * outH * 4);
  const bodySrc = bSrc || fSrc;
  const bodyBounds = bSrc ? bBounds : fBounds;
  const effL = lSrc || rSrc;
  const effLBounds = lSrc ? lBounds : rBounds;
  const effR = rSrc || lSrc;
  const effRBounds = rSrc ? rBounds : lBounds;

  for (let py = 0; py < outH; py++) {
    const v = 1 - py / Math.max(1, outH - 1);
    for (let px = 0; px < outW; px++) {
      const u = px / Math.max(1, outW - 1);
      const rearCol = bodySrc
        ? sampleNormalizedForeground(bodySrc, bodyBounds, u, v, fallbackRgb, 0.02, 0.02)
        : fallbackRgb;
      let r = rearCol[0];
      let g = rearCol[1];
      let b = rearCol[2];

      if (effL && u < 0.22) {
        const w = 1 - smoothstep(0.08, 0.22, u);
        const gussetCol = sampleNormalizedForeground(effL, effLBounds, clamp01(0.25 + (u / 0.22) * 0.5), v, fallbackRgb, 0.04, 0.02);
        r = r * (1 - w) + gussetCol[0] * w;
        g = g * (1 - w) + gussetCol[1] * w;
        b = b * (1 - w) + gussetCol[2] * w;
      } else if (effR && u > 0.78) {
        const w = smoothstep(0.78, 0.92, u);
        const gussetCol = sampleNormalizedForeground(effR, effRBounds, clamp01(0.25 + ((u - 0.78) / 0.22) * 0.5), v, fallbackRgb, 0.04, 0.02);
        r = r * (1 - w) + gussetCol[0] * w;
        g = g * (1 - w) + gussetCol[1] * w;
        b = b * (1 - w) + gussetCol[2] * w;
      }

      const idx = (py * outW + px) * 4;
      backData[idx] = clampInt(Math.round(r), 0, 255);
      backData[idx + 1] = clampInt(Math.round(g), 0, 255);
      backData[idx + 2] = clampInt(Math.round(b), 0, 255);
      backData[idx + 3] = 255;
    }
  }

  return {
    backData,
    backWidth: outW,
    backHeight: outH,
    usedRealBackPhoto: Boolean(bSrc),
    usedRealSidePhoto: Boolean(lSrc || rSrc),
  };
}

/**
 * Multi-angle buffer compositor for `belt` (`512 x 128` wrap-around strap texture).
 * Samples real horizontal strap weave/leather/stitching from `backRgba` / `sideRgba` / `frontRgba`
 * across `[0.2..0.8]` width and `[0.35..0.65]` strap band height.
 */
export function synthesizeBeltMultiViewStrapBuffer({
  frontRgba = null,
  backRgba = null,
  leftSideRgba = null,
  rightSideRgba = null,
  dominantColor = '#3a2b22',
  width = 512,
  height = 128,
} = {}) {
  const bSrc = extractRgbaSource(backRgba);
  const sSrc = extractRgbaSource(leftSideRgba) || extractRgbaSource(rightSideRgba);
  const fSrc = extractRgbaSource(frontRgba);
  const strapSrc = bSrc || sSrc || fSrc;
  if (!bSrc && !sSrc) return null;

  const fallbackRgb = parseHexRgb(dominantColor, [58, 43, 34]);
  const bounds = getOpaqueBounds(strapSrc);
  if (!bounds.valid) return null;

  const strapData = new Uint8ClampedArray(width * height * 4);
  for (let py = 0; py < height; py++) {
    const vBand = 0.36 + (1 - py / Math.max(1, height - 1)) * 0.28;
    for (let px = 0; px < width; px++) {
      const uBand = 0.14 + (px / Math.max(1, width - 1)) * 0.72;
      const col = sampleNormalizedForeground(strapSrc, bounds, uBand, vBand, fallbackRgb, 0.02, 0.02);
      const idx = (py * width + px) * 4;
      strapData[idx] = col[0];
      strapData[idx + 1] = col[1];
      strapData[idx + 2] = col[2];
      strapData[idx + 3] = 255;
    }
  }
  return { strapData, strapWidth: width, strapHeight: height };
}

/**
 * Multi-angle buffer compositor for `gloves`: composites `frontRgba` on the left half/dorsal
 * and `backRgba`/`sideRgba` palm/cuff detail blended into outer material regions when supplied.
 */
export function synthesizeGloveMultiViewBuffer({
  frontRgba = null,
  backRgba = null,
  leftSideRgba = null,
  rightSideRgba = null,
  dominantColor = '#4b5563',
  width = 512,
  height = 512,
} = {}) {
  const fSrc = extractRgbaSource(frontRgba);
  const bSrc = extractRgbaSource(backRgba) || extractRgbaSource(leftSideRgba) || extractRgbaSource(rightSideRgba);
  if (!fSrc || !bSrc) return null;

  const fallbackRgb = parseHexRgb(dominantColor, [75, 85, 99]);
  const fBounds = getOpaqueBounds(fSrc);
  const bBounds = getOpaqueBounds(bSrc);
  const outW = fSrc.width || width;
  const outH = fSrc.height || height;
  const compositeData = new Uint8ClampedArray(outW * outH * 4);
  // Paint clean front pixels directly and preserve alpha; store secondary view in backData
  const backData = new Uint8ClampedArray(outW * outH * 4);
  for (let py = 0; py < outH; py++) {
    const v = 1 - py / Math.max(1, outH - 1);
    for (let px = 0; px < outW; px++) {
      const u = px / Math.max(1, outW - 1);
      const fCol = sampleBilinearOpaque(fSrc, fBounds, u, v, fallbackRgb);
      const bCol = sampleNormalizedForeground(bSrc, bBounds, u, v, fallbackRgb, 0.02, 0.02);
      const idx = (py * outW + px) * 4;
      compositeData[idx] = fCol[0];
      compositeData[idx + 1] = fCol[1];
      compositeData[idx + 2] = fCol[2];
      compositeData[idx + 3] = 255;
      backData[idx] = bCol[0];
      backData[idx + 1] = bCol[1];
      backData[idx + 2] = bCol[2];
      backData[idx + 3] = 255;
    }
  }
  return { compositeData, backData, width: outW, height: outH };
}

function createThreeTextureFromRgba(data, width, height, { wrapRepeatU = false } = {}) {
  if (!data || !width || !height) return null;
  const wrapSMode = wrapRepeatU ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
  if (typeof document !== 'undefined' && !isJsdom) {
    try {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d');
      if (ctx && typeof ImageData !== 'undefined') {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = wrapSMode;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        return tex;
      }
    } catch {
      // fall through to DataTexture
    }
  }
  const dt = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  dt.flipY = true;
  dt.colorSpace = THREE.SRGBColorSpace;
  dt.wrapS = wrapSMode;
  dt.wrapT = THREE.ClampToEdgeWrapping;
  dt.magFilter = THREE.LinearFilter;
  dt.minFilter = THREE.LinearMipmapLinearFilter;
  dt.generateMipmaps = true;
  dt.needsUpdate = true;
  return dt;
}

/**
 * Unified Three.js entry point: builds multi-view composited textures for ANY garment slot
 * (`headwear`, `top`, `outerwear`, `dress`, `bottom`, `bag`, `belt`, `gloves`).
 * (`shoes` continue to use `buildShoeSurfaceTextures`).
 */
export function buildMultiViewGarmentTextures({
  slot = 'top',
  frontSource = null,
  backSource = null,
  leftSideSource = null,
  rightSideSource = null,
  topSource = null,
  dominantColor = '#cbd5e1',
} = {}) {
  const normSlot = String(slot || 'top').toLowerCase();
  if (!backSource && !leftSideSource && !rightSideSource && !topSource) return null;

  if (normSlot === 'headwear') {
    const res = synthesizeHeadwearSurfaceAtlas({
      frontRgba: frontSource,
      backRgba: backSource,
      leftSideRgba: leftSideSource,
      rightSideRgba: rightSideSource,
      topRgba: topSource,
      dominantColor,
    });
    if (!res) return null;
    const headwearAtlasTexture = createThreeTextureFromRgba(res.atlasData, res.atlasWidth, res.atlasHeight, { wrapRepeatU: true });
    return {
      slot: 'headwear',
      headwearAtlasTexture,
      headwearAtlasMeta: res.headwearAtlasMeta,
      backTexture: headwearAtlasTexture,
    };
  }

  if (normSlot === 'bag') {
    const res = synthesizeBagMultiViewBuffers({
      frontRgba: frontSource,
      backRgba: backSource,
      leftSideRgba: leftSideSource,
      rightSideRgba: rightSideSource,
      dominantColor,
    });
    if (!res) return null;
    return {
      slot: 'bag',
      backTexture: createThreeTextureFromRgba(res.backData, res.backWidth, res.backHeight),
      usedRealSidePhoto: res.usedRealSidePhoto,
      usedRealBackPhoto: res.usedRealBackPhoto,
    };
  }

  if (normSlot === 'belt') {
    const res = synthesizeBeltMultiViewStrapBuffer({
      frontRgba: frontSource,
      backRgba: backSource,
      leftSideRgba: leftSideSource,
      rightSideRgba: rightSideSource,
      dominantColor,
    });
    if (!res) return null;
    return {
      slot: 'belt',
      beltStrapTexture: createThreeTextureFromRgba(res.strapData, res.strapWidth, res.strapHeight),
    };
  }

  if (normSlot === 'gloves') {
    const res = synthesizeGloveMultiViewBuffer({
      frontRgba: frontSource,
      backRgba: backSource,
      leftSideRgba: leftSideSource,
      rightSideRgba: rightSideSource,
      dominantColor,
    });
    if (!res) return null;
    return {
      slot: 'gloves',
      backTexture: createThreeTextureFromRgba(res.backData, res.width, res.height),
    };
  }

  // Core apparel slots: top, outerwear, dress, bottom
  const res = synthesizeApparelMultiViewBuffers({
    frontRgba: frontSource,
    backRgba: backSource,
    leftSideRgba: leftSideSource,
    rightSideRgba: rightSideSource,
    dominantColor,
  });
  if (!res) return null;
  return {
    slot: normSlot,
    backTexture: res.backData ? createThreeTextureFromRgba(res.backData, res.backWidth, res.backHeight) : null,
    sideTileTexture: res.sideTileData ? createThreeTextureFromRgba(res.sideTileData, res.sideTileWidth, res.sideTileHeight) : null,
    usedRealBackPhoto: res.usedRealBackPhoto,
    usedRealSidePhoto: res.usedRealSidePhoto,
  };
}
