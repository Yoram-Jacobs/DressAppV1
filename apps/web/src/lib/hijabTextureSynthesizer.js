import * as THREE from 'three';
import { buildUnicodeTermRegex, hasUnicodeTerm } from './unicodeMatch';

export const HIJAB_ATLAS_SIZE = 512;
export const HIJAB_MAIN_ZONE_MAX_Y_FRAC = 0.84;
export const HIJAB_CUTOUT_HEM_START_FRAC = 0.82;

const ALPHA_SOLID = 200;
const MIN_ERODED_MAIN_PIXELS = 16;
const MIN_ERODED_HEM_PIXELS = 12;

export const RE_HIJAB_GARMENT = buildUnicodeTermRegex([
  'hijab', 'hijabs', 'khimar', 'shayla', 'sheila', 'sheilas', 'al-amira', 'alamira', 'chador', 'niqab', 'jilbab',
  'headscarf', 'headscarves', 'head scarf', 'head wrap', 'headwrap', 'tichel', 'mitpachat',
  'מטפחת', 'כיסוי ראש', 'כיסויי ראש', 'טיכל',
  "חיג'אב", 'חיג׳אב', "חג'אב", 'חג׳אב',
  'حجاب', 'خمار', 'شيلة', 'طرحة', 'جلباب',
  'foulard', 'kopftuch', 'хиджаб', 'ヒジャブ', '히잡',
]);

const RE_EXPLICIT_SCARF_OR_SHAWL = buildUnicodeTermRegex([
  'scarf', 'scarves', 'scarves & wraps', 'shawl', 'shawls', 'wrap', 'wraps', 'pashmina', 'stole',
  'צעיף', 'צעיפים', 'שאל', 'שלים',
  'وشاح', 'شال', 'шарф', 'шаль', 'платок', 'палантин',
  'écharpe', 'echarpe', 'bufanda', 'schal', 'sciarpa', 'cachecol', 'châle', 'chal',
  '围巾', '披肩', 'マフラー', 'スカーフ', 'ショール', '스카프', '목도리', '숄', 'स्कार्फ', 'शॉल',
]);

/**
 * Detects whether a garment item or metadata text represents a hijab / full-coverage headscarf.
 */
export function isHijabGarment(garmentTextOrItem = '', maybeGarment = null) {
  const garment = typeof garmentTextOrItem === 'object' && garmentTextOrItem !== null
    ? garmentTextOrItem
    : maybeGarment;

  if (garment && typeof garment === 'object') {
    const raw = garment.rawItem || {};
    const structuredText = [
      garment.sub_category,
      garment.subcategory,
      garment.item_type,
      garment.itemType,
      raw.sub_category,
      raw.subcategory,
      raw.item_type,
      raw.itemType,
    ]
      .filter(Boolean)
      .join(' ')
      .trim();
    const identityText = [
      structuredText,
      garment.name,
      garment.title,
      raw.name,
      raw.title,
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    if (
      structuredText
      && hasUnicodeTerm(structuredText, RE_EXPLICIT_SCARF_OR_SHAWL)
      && !hasUnicodeTerm(identityText, RE_HIJAB_GARMENT)
    ) {
      return false;
    }
  }

  const textParts = [];
  if (typeof garmentTextOrItem === 'string' && garmentTextOrItem.trim()) {
    textParts.push(garmentTextOrItem);
  }
  if (garment && typeof garment === 'object') {
    const raw = garment.rawItem || {};
    textParts.push(
      garment.sub_category,
      garment.subcategory,
      garment.item_type,
      garment.itemType,
      garment.name,
      garment.title,
      garment.category,
      garment.caption,
      garment.description,
      raw.sub_category,
      raw.subcategory,
      raw.item_type,
      raw.itemType,
      raw.name,
      raw.title,
      raw.category,
      raw.caption,
      raw.description,
    );
  }
  const combined = textParts.filter(Boolean).join(' ').trim();
  if (!combined) return false;
  return hasUnicodeTerm(combined, RE_HIJAB_GARMENT);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function parseHexColor(hex, fallback = [203, 213, 225]) {
  if (typeof hex !== 'string') return fallback;
  const m = hex.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return fallback;
  const intVal = parseInt(m[1], 16);
  return [(intVal >> 16) & 255, (intVal >> 8) & 255, intVal & 255];
}

function computeMedianRgb(samples) {
  if (!samples || samples.length === 0) return null;
  const n = samples.length;
  const rs = new Uint8Array(n);
  const gs = new Uint8Array(n);
  const bs = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    rs[i] = samples[i][0];
    gs[i] = samples[i][1];
    bs[i] = samples[i][2];
  }
  rs.sort();
  gs.sort();
  bs.sort();
  const mid = n >> 1;
  return [rs[mid], gs[mid], bs[mid]];
}

function fillSolidRgba(out, width, height, rgb) {
  const [r, g, b] = rgb;
  const total = width * height;
  for (let p = 0; p < total; p++) {
    const o = p * 4;
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
    out[o + 3] = 255;
  }
}

function mirrorFloat(coord, size) {
  if (size <= 1) return 0;
  const span = size - 1;
  const period = 2 * span;
  let m = coord % period;
  if (m < 0) m += period;
  return m <= span ? m : period - m;
}

/**
 * Computes 8-connected Chebyshev distance (capped at maxDist) from any pixel with alpha < ALPHA_SOLID.
 */
function computeTransparencyDistanceMap(rgbaPixels, width, height, maxDist = 6) {
  const total = width * height;
  const dist = new Uint8Array(total);
  const queue = new Int32Array(total);
  dist.fill(255);
  let head = 0;
  let tail = 0;

  for (let p = 0; p < total; p++) {
    if (rgbaPixels[p * 4 + 3] < ALPHA_SOLID) {
      dist[p] = 0;
      queue[tail++] = p;
    }
  }

  while (head < tail) {
    const p = queue[head++];
    const d = dist[p];
    if (d >= maxDist) continue;
    const x = p % width;
    const y = (p - x) / width;
    const nd = d + 1;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= width) continue;
        const np = ny * width + nx;
        if (dist[np] > nd) {
          dist[np] = nd;
          queue[tail++] = np;
        }
      }
    }
  }

  return dist;
}

/**
 * Finds the largest axis-aligned rectangle of safe pixels within [minX..maxX, minY..maxY] in O(W*H).
 */
function findLargestSafeRectangle(dist, width, minX, maxX, minY, maxY, erodeThresh) {
  const rwSpan = maxX - minX + 1;
  if (rwSpan <= 0 || maxY < minY) return null;
  const heights = new Int32Array(rwSpan);
  const stackIdx = new Int32Array(rwSpan + 1);
  let bestArea = 0;
  let bestRect = null;

  for (let y = minY; y <= maxY; y++) {
    const rowOff = y * width;
    for (let i = 0; i < rwSpan; i++) {
      const x = minX + i;
      heights[i] = dist[rowOff + x] >= erodeThresh ? heights[i] + 1 : 0;
    }

    let sp = 0;
    for (let i = 0; i <= rwSpan; i++) {
      const curH = i < rwSpan ? heights[i] : 0;
      while (sp > 0 && heights[stackIdx[sp - 1]] > curH) {
        const h = heights[stackIdx[--sp]];
        const left = sp > 0 ? stackIdx[sp - 1] + 1 : 0;
        const w = i - left;
        const area = w * h;
        if (area > bestArea) {
          bestArea = area;
          bestRect = {
            x: minX + left,
            y: y - h + 1,
            w,
            h,
          };
        }
      }
      stackIdx[sp++] = i;
    }
  }

  return bestRect;
}

function collectSafePixels(rgbaPixels, dist, width, minX, maxX, minY, maxY, erodeThresh) {
  const samples = [];
  for (let y = minY; y <= maxY; y++) {
    const rowOff = y * width;
    for (let x = minX; x <= maxX; x++) {
      const p = rowOff + x;
      if (dist[p] >= erodeThresh) {
        const o = p * 4;
        samples.push([rgbaPixels[o], rgbaPixels[o + 1], rgbaPixels[o + 2]]);
      }
    }
  }
  return samples;
}

function sampleBilinearFromPatch(rgbaPixels, width, patch, fx, fy) {
  const x0 = clamp(Math.floor(fx), 0, patch.w - 1);
  const y0 = clamp(Math.floor(fy), 0, patch.h - 1);
  const x1 = Math.min(patch.w - 1, x0 + 1);
  const y1 = Math.min(patch.h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const sx0 = patch.x + x0;
  const sx1 = patch.x + x1;
  const sy0 = patch.y + y0;
  const sy1 = patch.y + y1;

  const o00 = (sy0 * width + sx0) * 4;
  const o10 = (sy0 * width + sx1) * 4;
  const o01 = (sy1 * width + sx0) * 4;
  const o11 = (sy1 * width + sx1) * 4;

  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  return [
    Math.round(rgbaPixels[o00] * w00 + rgbaPixels[o10] * w10 + rgbaPixels[o01] * w01 + rgbaPixels[o11] * w11),
    Math.round(rgbaPixels[o00 + 1] * w00 + rgbaPixels[o10 + 1] * w10 + rgbaPixels[o01 + 1] * w01 + rgbaPixels[o11 + 1] * w11),
    Math.round(rgbaPixels[o00 + 2] * w00 + rgbaPixels[o10 + 2] * w10 + rgbaPixels[o01 + 2] * w01 + rgbaPixels[o11 + 2] * w11),
  ];
}

function sampleRowSafeRgb(rgbaPixels, width, rowEntry, fx) {
  const xs = rowEntry.xs;
  const len = xs.length;
  if (len === 1) {
    const o = (rowEntry.y * width + xs[0]) * 4;
    return [rgbaPixels[o], rgbaPixels[o + 1], rgbaPixels[o + 2]];
  }
  const i0 = clamp(Math.floor(fx), 0, len - 1);
  const i1 = Math.min(len - 1, i0 + 1);
  const t = fx - i0;
  const o0 = (rowEntry.y * width + xs[i0]) * 4;
  const o1 = (rowEntry.y * width + xs[i1]) * 4;
  return [
    Math.round(rgbaPixels[o0] * (1 - t) + rgbaPixels[o1] * t),
    Math.round(rgbaPixels[o0 + 1] * (1 - t) + rgbaPixels[o1 + 1] * t),
    Math.round(rgbaPixels[o0 + 2] * (1 - t) + rgbaPixels[o1 + 2] * t),
  ];
}

/**
 * Synthesizes an opaque, hole-free square fabric atlas (outSize x outSize, alpha = 255 everywhere)
 * from a 2D worn-hijab cutout containing an internal transparent face hole and edge fringes.
 *
 * Shared UV Contract (with `flipY = true` in Three.js):
 * - Main cloth zone (`y < 0.84 * outSize`, matching `v in [0.18, 0.95]`): 100% opaque cloth sampled
 *   away from transparent holes & outer alpha edges (eroded 3-4px inward) and smoothly mirror-tiled.
 * - Bottom hem/lace trim band (`y >= 0.84 * outSize`, matching `v in [0.02, 0.16]`): opaque cloth
 *   sampled from the lower ~18% of the 2D cutout.
 */
export function synthesizeHijabTextureData(
  rgbaPixels,
  width,
  height,
  outSize = HIJAB_ATLAS_SIZE,
  options = {},
) {
  const size = Math.max(16, Math.round(Number(outSize) || HIJAB_ATLAS_SIZE));
  const out = new Uint8ClampedArray(size * size * 4);
  const fallbackRgb = parseHexColor(options?.dominantColor);

  if (!rgbaPixels || !width || !height || width <= 0 || height <= 0 || rgbaPixels.length < width * height * 4) {
    fillSolidRgba(out, size, size, fallbackRgb);
    return {
      data: out,
      width: size,
      height: size,
      dominantRgb: fallbackRgb,
      usedSolidFallback: true,
      mainSafeCount: 0,
      hemSafeCount: 0,
      mainPatch: null,
    };
  }

  // 1. Locate opaque cutout bounds and collect opaque pixels for deterministic fallback
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  const solidSamples = [];
  const softSamples = [];

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const o = (rowOff + x) * 4;
      const a = rgbaPixels[o + 3];
      if (a >= ALPHA_SOLID) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        solidSamples.push([rgbaPixels[o], rgbaPixels[o + 1], rgbaPixels[o + 2]]);
      } else if (a >= 64) {
        softSamples.push([rgbaPixels[o], rgbaPixels[o + 1], rgbaPixels[o + 2]]);
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    const medianRgb = computeMedianRgb(softSamples) || fallbackRgb;
    fillSolidRgba(out, size, size, medianRgb);
    return {
      data: out,
      width: size,
      height: size,
      dominantRgb: medianRgb,
      usedSolidFallback: true,
      mainSafeCount: 0,
      hemSafeCount: 0,
      mainPatch: null,
    };
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const dist = computeTransparencyDistanceMap(rgbaPixels, width, height, 6);

  // 2. Main cloth zone sampling (upper ~82% of opaque cutout, eroded 3-4px inward)
  const mainMaxY = Math.max(minY, minY + Math.floor(bh * HIJAB_CUTOUT_HEM_START_FRAC) - 1);
  let mainErodeThresh = 5; // 4px eroded inward
  let safeMainSamples = collectSafePixels(rgbaPixels, dist, width, minX, maxX, minY, mainMaxY, mainErodeThresh);
  let searchMaxY = mainMaxY;

  if (safeMainSamples.length < MIN_ERODED_MAIN_PIXELS) {
    mainErodeThresh = 4; // 3px eroded inward
    safeMainSamples = collectSafePixels(rgbaPixels, dist, width, minX, maxX, minY, mainMaxY, mainErodeThresh);
  }
  if (safeMainSamples.length < MIN_ERODED_MAIN_PIXELS) {
    // Retry across full cutout height while keeping strict 3-4px erosion
    for (const thresh of [5, 4]) {
      const fullSamples = collectSafePixels(rgbaPixels, dist, width, minX, maxX, minY, maxY, thresh);
      if (fullSamples.length >= MIN_ERODED_MAIN_PIXELS) {
        mainErodeThresh = thresh;
        safeMainSamples = fullSamples;
        searchMaxY = maxY;
        break;
      }
    }
  }

  const dominantRgb =
    computeMedianRgb(safeMainSamples) ||
    computeMedianRgb(solidSamples) ||
    computeMedianRgb(softSamples) ||
    fallbackRgb;

  const hemStartY = Math.ceil(HIJAB_MAIN_ZONE_MAX_Y_FRAC * size);
  const step = clamp(Math.max(bw, bh) / size, 0.35, 1.5);

  let mainPatch = null;
  let usedSolidFallback = false;

  if (safeMainSamples.length >= MIN_ERODED_MAIN_PIXELS) {
    mainPatch = findLargestSafeRectangle(dist, width, minX, maxX, minY, searchMaxY, mainErodeThresh);
  }

  if (mainPatch && mainPatch.w >= 4 && mainPatch.h >= 4) {
    const spanX = Math.max(1, mainPatch.w - 1);
    const nCyclesX = clamp(Math.round((size * step) / (2 * spanX)), 1, 4);
    const periodX = nCyclesX * 2 * spanX;
    const scaleY = mainPatch.h < 24 ? Math.min(step, mainPatch.h / 48) : step;

    for (let y = 0; y < hemStartY; y++) {
      const fy = mirrorFloat(y * scaleY, mainPatch.h);
      const rowOutOff = y * size * 4;
      for (let x = 0; x < size; x++) {
        const fx = mirrorFloat((x / size) * periodX, mainPatch.w);
        const [r, g, b] = sampleBilinearFromPatch(rgbaPixels, width, mainPatch, fx, fy);
        const o = rowOutOff + x * 4;
        out[o] = r;
        out[o + 1] = g;
        out[o + 2] = b;
        out[o + 3] = 255;
      }
    }
  } else {
    usedSolidFallback = true;
    const [mr, mg, mb] = dominantRgb;
    for (let y = 0; y < hemStartY; y++) {
      const rowOutOff = y * size * 4;
      for (let x = 0; x < size; x++) {
        const o = rowOutOff + x * 4;
        out[o] = mr;
        out[o + 1] = mg;
        out[o + 2] = mb;
        out[o + 3] = 255;
      }
    }
  }

  // 3. Bottom hem / lace trim band (y >= 0.84 * outSize, matching Three.js v in [0.02, 0.16])
  const hemSrcMinY = Math.min(maxY, minY + Math.floor(bh * HIJAB_CUTOUT_HEM_START_FRAC));
  let validHemRows = [];
  let hemSafeCount = 0;

  if (!usedSolidFallback) {
    for (const hemErode of [5, 4, 3]) {
      const candidateRows = [];
      let count = 0;
      for (let sy = hemSrcMinY; sy <= maxY; sy++) {
        const rowOff = sy * width;
        const xs = [];
        for (let sx = minX; sx <= maxX; sx++) {
          if (dist[rowOff + sx] >= hemErode) {
            xs.push(sx);
          }
        }
        if (xs.length >= 4) {
          candidateRows.push({ y: sy, xs });
          count += xs.length;
        }
      }
      if (candidateRows.length >= 1 && count >= MIN_ERODED_HEM_PIXELS) {
        validHemRows = candidateRows;
        hemSafeCount = count;
        break;
      }
    }
  }

  if (validHemRows.length > 0) {
    const hemOutRows = Math.max(1, size - 1 - hemStartY);
    for (let y = hemStartY; y < size; y++) {
      const tY = (y - hemStartY) / hemOutRows;
      const fRow = tY * (validHemRows.length - 1);
      const rIdx0 = clamp(Math.floor(fRow), 0, validHemRows.length - 1);
      const rIdx1 = Math.min(validHemRows.length - 1, rIdx0 + 1);
      const rowMix = fRow - rIdx0;

      const row0 = validHemRows[rIdx0];
      const row1 = validHemRows[rIdx1];
      const span0 = Math.max(1, row0.xs.length - 1);
      const span1 = Math.max(1, row1.xs.length - 1);
      const cyc0 = clamp(Math.round((size * step) / (2 * span0)), 1, 4);
      const cyc1 = clamp(Math.round((size * step) / (2 * span1)), 1, 4);
      const per0 = cyc0 * 2 * span0;
      const per1 = cyc1 * 2 * span1;

      const rowOutOff = y * size * 4;
      for (let x = 0; x < size; x++) {
        const uFrac = x / size;
        const c0 = sampleRowSafeRgb(rgbaPixels, width, row0, mirrorFloat(uFrac * per0, row0.xs.length));
        const c1 = rowIdxEqual(rIdx0, rIdx1)
          ? c0
          : sampleRowSafeRgb(rgbaPixels, width, row1, mirrorFloat(uFrac * per1, row1.xs.length));
        const o = rowOutOff + x * 4;
        out[o] = Math.round(c0[0] * (1 - rowMix) + c1[0] * rowMix);
        out[o + 1] = Math.round(c0[1] * (1 - rowMix) + c1[1] * rowMix);
        out[o + 2] = Math.round(c0[2] * (1 - rowMix) + c1[2] * rowMix);
        out[o + 3] = 255;
      }
    }
  } else {
    // Fallback for lower band: mirror bottom rows of main zone cleanly so alpha is 255 everywhere
    const srcCopyBase = Math.max(0, hemStartY - 1);
    for (let y = hemStartY; y < size; y++) {
      const sy = Math.max(0, srcCopyBase - (y - hemStartY));
      const srcOff = sy * size * 4;
      const dstOff = y * size * 4;
      for (let x = 0; x < size; x++) {
        const s = srcOff + x * 4;
        const d = dstOff + x * 4;
        out[d] = out[s];
        out[d + 1] = out[s + 1];
        out[d + 2] = out[s + 2];
        out[d + 3] = 255;
      }
    }
  }

  return {
    data: out,
    width: size,
    height: size,
    dominantRgb,
    usedSolidFallback,
    mainSafeCount: safeMainSamples.length,
    hemSafeCount,
    mainPatch,
  };
}

function rowIdxEqual(a, b) {
  return a === b;
}

/**
 * Browser/Three.js helper that builds an opaque 512x512 CanvasTexture (or DataTexture in headless Node)
 * from a garment cutout's ImageData or HTMLCanvasElement.
 */
export function createSynthesizedHijabTexture({
  imgData = null,
  canvas = null,
  rgbaPixels = null,
  width = 0,
  height = 0,
  dominantColor = '#CBD5E1',
  outSize = HIJAB_ATLAS_SIZE,
} = {}) {
  let pixels = rgbaPixels;
  let srcW = width;
  let srcH = height;

  if (!pixels && imgData && imgData.data) {
    pixels = imgData.data;
    srcW = imgData.width;
    srcH = imgData.height;
  } else if (!pixels && canvas && typeof canvas.getContext === 'function') {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx && canvas.width > 0 && canvas.height > 0) {
      const read = ctx.getImageData(0, 0, canvas.width, canvas.height);
      pixels = read.data;
      srcW = read.width;
      srcH = read.height;
    }
  }

  if (!pixels || !srcW || !srcH) return null;

  const synth = synthesizeHijabTextureData(pixels, srcW, srcH, outSize, { dominantColor });

  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
  if (typeof document !== 'undefined' && !isJsdom) {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = synth.width;
    outCanvas.height = synth.height;
    const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    if (outCtx) {
      const img = outCtx.createImageData(synth.width, synth.height);
      img.data.set(synth.data);
      outCtx.putImageData(img, 0, 0);
      const tex = new THREE.CanvasTexture(outCanvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.flipY = true;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      return tex;
    }
  }

  const dataTex = new THREE.DataTexture(synth.data, synth.width, synth.height, THREE.RGBAFormat);
  dataTex.colorSpace = THREE.SRGBColorSpace;
  dataTex.wrapS = THREE.RepeatWrapping;
  dataTex.wrapT = THREE.ClampToEdgeWrapping;
  dataTex.flipY = true;
  dataTex.generateMipmaps = true;
  dataTex.minFilter = THREE.LinearMipmapLinearFilter;
  dataTex.magFilter = THREE.LinearFilter;
  dataTex.needsUpdate = true;
  return dataTex;
}
