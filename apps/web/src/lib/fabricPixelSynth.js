/**
 * Pure 2D pixel, RGBA buffer, alpha-bounds, UV layout, seamless tile,
 * halo-cleanup, and back-fabric synthesis helpers (Three.js-free, React-free).
 */
import { resolveBackSynthesisProfile } from './garmentClassifier';

/**
 * Backward compatibility helper for unit tests.
 */
export function extractImageAlphaBounds(img) {
  if (!img) return { uMin: 0, uMax: 1, vMin: 0, vMax: 1, hasSleeves: true };
  const w = img.naturalWidth || img.width || 1;
  const h = img.naturalHeight || img.height || 1;
  return { uMin: 0, uMax: 1, vMin: 0, vMax: 1, hasSleeves: (w / h) > 0.80 };
}

/** Mean colour, silhouette area and texture busyness of a cut-out canvas. */
export function computeCanvasStats(canvas) {
  const S = 48;
  const aspect = canvas.width / Math.max(1, canvas.height);
  const sw = aspect >= 1 ? S : Math.max(8, Math.round(S * aspect));
  const sh = aspect >= 1 ? Math.max(8, Math.round(S / aspect)) : S;
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.drawImage(canvas, 0, 0, sw, sh);
  const d = cx.getImageData(0, 0, sw, sh).data;
  let r = 0, g = 0, b = 0, n = 0;
  const lum = [];
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
    lum.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
  }
  const mean = n ? [r / n, g / n, b / n] : [128, 128, 128];
  const meanLum = lum.length ? lum.reduce((a, v) => a + v, 0) / lum.length : 128;
  const variance = lum.length ? lum.reduce((a, v) => a + (v - meanLum) * (v - meanLum), 0) / lum.length : 0;
  return { mean, area: n / (sw * sh), aspect, stdev: Math.sqrt(variance) };
}

/**
 * Mirrors opaque garment pixels horizontally outward by `padDistance` pixels along each row.
 * Unlike nearest-neighbour smearing, mirror padding preserves the natural fabric grain, weave,
 * texture, and color variations seamlessly across the silhouette flank so side views never smear.
 */
export function mirrorPadEdges(canvas, padDistance = 24) {
  try {
    const W = canvas.width;
    const H = canvas.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;

    for (let y = 0; y < H; y++) {
      const row = y * W;
      const spans = [];
      let inSpan = false;
      let spanStart = 0;
      for (let x = 0; x < W; x++) {
        const a = d[(row + x) * 4 + 3];
        if (a >= 120) {
          if (!inSpan) {
            inSpan = true;
            spanStart = x;
          }
        } else {
          if (inSpan) {
            spans.push([spanStart, x - 1]);
            inSpan = false;
          }
        }
      }
      if (inSpan) {
        spans.push([spanStart, W - 1]);
      }

      for (let s = 0; s < spans.length; s++) {
        const [a, b] = spans[s];
        const spanLen = b - a + 1;
        if (spanLen < 2) continue;

        // Mirror to the left into transparent margin
        const leftLimit = s === 0 ? 0 : Math.floor((spans[s - 1][1] + a) / 2) + 1;
        const padL = Math.min(padDistance, a - leftLimit);
        for (let k = 1; k <= padL; k++) {
          const targetX = a - k;
          const targetO = (row + targetX) * 4;
          if (d[targetO + 3] >= 200) continue;
          const srcX = Math.min(a + 2, a + (k - 1));
          const srcO = (row + srcX) * 4;
          d[targetO] = d[srcO];
          d[targetO + 1] = d[srcO + 1];
          d[targetO + 2] = d[srcO + 2];
          d[targetO + 3] = 255;
        }

        // Mirror to the right into transparent margin
        const rightLimit = s === spans.length - 1 ? W - 1 : Math.ceil((b + spans[s + 1][0]) / 2) - 1;
        const padR = Math.min(padDistance, rightLimit - b);
        for (let k = 1; k <= padR; k++) {
          const targetX = b + k;
          const targetO = (row + targetX) * 4;
          if (d[targetO + 3] >= 200) continue;
          const srcX = Math.max(b - 2, b - (k - 1));
          const srcO = (row + srcX) * 4;
          d[targetO] = d[srcO];
          d[targetO + 1] = d[srcO + 1];
          d[targetO + 2] = d[srcO + 2];
          d[targetO + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  } catch (err) {
    console.warn('mirrorPadEdges failed:', err);
  }
}

/**
 * Dilates opaque edge RGB+alpha outward by `passes` pixels and bridges narrow interior
 * scanline pinholes so boundary triangles of the 3D silhouette shell never clip or tear.
 */
export function dilateCanvasEdges(canvas, passes = 6) {
  try {
    const W = canvas.width;
    const H = canvas.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;

    // 1. Solidify semi-opaque garment pixels and bridge tiny interior pinholes (<= 1.8% width)
    // Never bridge across separated pant legs or sleeve gaps!
    const maxGap = Math.max(2, Math.round(W * 0.018));
    for (let y = 0; y < H; y++) {
      const row = y * W;
      let prevX = -1;
      for (let x = 0; x < W; x++) {
        const o = (row + x) * 4;
        if (d[o + 3] >= 80) {
          d[o + 3] = 255;
          if (prevX >= 0 && x - prevX > 1 && x - prevX - 1 <= maxGap) {
            const oL = (row + prevX) * 4;
            const span = x - prevX;
            for (let k = 1; k < span; k++) {
              const t = k / span;
              const oM = (row + prevX + k) * 4;
              d[oM] = Math.round(d[oL] * (1 - t) + d[o] * t);
              d[oM + 1] = Math.round(d[oL + 1] * (1 - t) + d[o + 1] * t);
              d[oM + 2] = Math.round(d[oL + 2] * (1 - t) + d[o + 2] * t);
              d[oM + 3] = 255;
            }
          }
          prevX = x;
        }
      }
    }

    // 1b. Bridge vertical gaps across interior rows in the upper half (e.g. horizontal cuts/creases across chest graphics <= 7% height)
    const maxVertGap = Math.max(4, Math.round(H * 0.07));
    const maxVertBridgeY = Math.round(H * 0.55);
    for (let x = 0; x < W; x++) {
      let prevY = -1;
      for (let y = 0; y < maxVertBridgeY; y++) {
        const o = (y * W + x) * 4;
        if (d[o + 3] >= 128) {
          if (prevY >= 0 && y - prevY > 1 && y - prevY - 1 <= maxVertGap) {
            const oTop = (prevY * W + x) * 4;
            const spanY = y - prevY;
            for (let k = 1; k < spanY; k++) {
              const t = k / spanY;
              const oM = ((prevY + k) * W + x) * 4;
              if (d[oM + 3] < 128) {
                d[oM] = Math.round(d[oTop] * (1 - t) + d[o] * t);
                d[oM + 1] = Math.round(d[oTop + 1] * (1 - t) + d[o + 1] * t);
                d[oM + 2] = Math.round(d[oTop + 2] * (1 - t) + d[o + 2] * t);
                d[oM + 3] = 255;
              }
            }
          }
          prevY = y;
        }
      }
    }

    // 2. Outward 4-neighbour RGB+alpha edge bleed
    for (let pass = 0; pass < passes; pass++) {
      const prev = new Uint8ClampedArray(d);
      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = 0; x < W; x++) {
          const p = row + x;
          const o = p * 4;
          if (prev[o + 3] >= 200) continue;
          let r = 0, g = 0, b = 0, cnt = 0;
          if (x > 0 && prev[o - 1] >= 200) {
            r += prev[o - 4]; g += prev[o - 3]; b += prev[o - 2]; cnt++;
          }
          if (x < W - 1 && prev[o + 7] >= 200) {
            r += prev[o + 4]; g += prev[o + 5]; b += prev[o + 6]; cnt++;
          }
          if (y > 0 && prev[(p - W) * 4 + 3] >= 200) {
            const uo = (p - W) * 4;
            r += prev[uo]; g += prev[uo + 1]; b += prev[uo + 2]; cnt++;
          }
          if (y < H - 1 && prev[(p + W) * 4 + 3] >= 200) {
            const doff = (p + W) * 4;
            r += prev[doff]; g += prev[doff + 1]; b += prev[doff + 2]; cnt++;
          }
          if (cnt > 0) {
            d[o] = Math.round(r / cnt);
            d[o + 1] = Math.round(g / cnt);
            d[o + 2] = Math.round(b / cnt);
            d[o + 3] = 255;
          }
        }
      }
    }

    ctx.putImageData(img, 0, 0);
  } catch {
    // ignore canvas security/read errors in headless mocks
  }
}

/**
 * Synthesizes the back fabric texture data from the front garment image:
 *   1. Preserves base fabric colors, lighting gradients, and repeating patterns
 *      (horizontal stripes, vertical stripes, plaid, herringbone, houndstooth, knit weave).
 *   2. Dumps front-only closures (zippers, buttonflies, plackets, belt buckles, drawstrings).
 *   3. Dumps asymmetric pockets, slash pockets, coin pockets, and front logos.
 *   4. Dumps chest/torso graphic prints, slogans, decals, and artwork.
 *   5. Restores authentic high-frequency fabric grain/weave so the back sheet looks
 *      like real woven cloth, not flat blur.
 *
 * Operates on Uint8ClampedArray or Uint8Array of RGBA bytes (length w * h * 4).
 */
export function synthesizeBackFabricData(data, w, h, fabricTile = null, topUvLayout = null) {
  if (!data || !w || !h) return data;

  // Optional ground-truth clean interior fabric tile (used for 2D seamless pattern inpainting
  // of centered button plackets, pockets, and unilateral outer-edge foreign artifacts).
  const hasTile = Boolean(
    fabricTile &&
    fabricTile.data &&
    fabricTile.width >= 8 &&
    fabricTile.height >= 8
  );
  const tilePalette = [];
  let tileNnTol = 30;
  let tileMinLum = 0;
  let tileMeanLum = 128;
  let tileMeanRgb = null;
  if (hasTile) {
    const td = fabricTile.data;
    const tw = fabricTile.width;
    const th = fabricTile.height;
    const nTile = tw * th;
    const tStep = Math.max(1, Math.floor(nTile / 96));
    let sumLum = 0, sumR = 0, sumG = 0, sumB = 0, cnt = 0;
    const lums = [];
    for (let p = 0; p < nTile; p += tStep) {
      const o = p * 4;
      if (td[o + 3] >= 180) {
        const r = td[o], g = td[o + 1], b = td[o + 2];
        tilePalette.push([r, g, b]);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        lums.push(lum);
        sumLum += lum;
        sumR += r; sumG += g; sumB += b;
        cnt++;
      }
    }
    if (cnt >= 6) {
      tileMeanLum = sumLum / cnt;
      tileMeanRgb = [sumR / cnt, sumG / cnt, sumB / cnt];
      lums.sort((a, b) => a - b);
      tileMinLum = lums[Math.max(0, Math.floor(lums.length * 0.03))];
      // Nearest-neighbor self-distance inside clean tile stays compact (~12..28) even for high-contrast jacquard/brocade
      const nnDists = [];
      for (let a = 0; a < tilePalette.length; a++) {
        let best = Infinity;
        for (let b = 0; b < tilePalette.length; b++) {
          if (a === b) continue;
          const d = Math.hypot(
            tilePalette[a][0] - tilePalette[b][0],
            tilePalette[a][1] - tilePalette[b][1],
            tilePalette[a][2] - tilePalette[b][2]
          );
          if (d < best) best = d;
        }
        if (Number.isFinite(best)) nnDists.push(best);
      }
      nnDists.sort((a, b) => a - b);
      const p95Nn = nnDists[Math.min(nnDists.length - 1, Math.floor(nnDists.length * 0.95))] || 14;
      tileNnTol = Math.max(24, Math.min(44, p95Nn * 2.0 + 10));
    }
  }
  const distToTilePalette = (r, g, b) => {
    if (!tilePalette.length) return 0;
    let best = Infinity;
    for (let k = 0; k < tilePalette.length; k++) {
      const p = tilePalette[k];
      const d = Math.hypot(r - p[0], g - p[1], b - p[2]);
      if (d < best) best = d;
    }
    return best;
  };

  const measureOsc = (samples) => {
    if (samples.length < 4) return 0;
    let hits = 0;
    for (let k = 2; k < samples.length; k++) {
      const d = Math.hypot(
        samples[k][0] - samples[k - 2][0],
        samples[k][1] - samples[k - 2][1],
        samples[k][2] - samples[k - 2][2]
      );
      if (d > 8.5) hits++;
    }
    return hits / (samples.length - 2);
  };

  const scanMergedRowRuns = (rowOffset) => {
    const runs = [];
    let inRun = false;
    let rStart = 0;
    for (let x = 0; x < w; x++) {
      if (data[rowOffset + x * 4 + 3] >= 96) {
        if (!inRun) {
          inRun = true;
          rStart = x;
        }
      } else if (inRun) {
        inRun = false;
        runs.push([rStart, x - 1]);
      }
    }
    if (inRun) runs.push([rStart, w - 1]);
    const merged = [];
    for (const r of runs) {
      const prev = merged[merged.length - 1];
      const gap = prev ? r[0] - prev[1] : 999;
      const isTorsoGap = prev && prev[1] >= w * 0.25 && r[0] <= w * 0.75;
      const maxGap = isTorsoGap ? Math.max(6, Math.floor(w * 0.12)) : Math.max(2, Math.floor(w * 0.04));
      if (merged.length > 0 && gap <= maxGap) {
        merged[merged.length - 1][1] = r[1];
      } else {
        merged.push([r[0], r[1]]);
      }
    }
    return merged;
  };

  // Detect central trunk bounds [trunkX0, trunkX1], torso core cloth color, and color-blocked
  // sleeves (e.g. jet-black raglan sleeves on a charcoal-grey sweatshirt) so outer sleeve wings
  // on merged upper-chest rows NEVER poison torso flank sampling and paint a dark square on the back!
  let trunkX0 = Number.isFinite(topUvLayout?.uTorsoL) ? Math.round(topUvLayout.uTorsoL * w) : -1;
  let trunkX1 = Number.isFinite(topUvLayout?.uTorsoR) ? Math.round(topUvLayout.uTorsoR * w) : -1;
  if (trunkX0 < 0 || trunkX1 <= trunkX0 + 12) {
    const sepLs = [];
    const sepRs = [];
    const midX = w * 0.5;
    for (let y = Math.floor(h * 0.30); y < Math.floor(h * 0.88); y += Math.max(1, Math.floor(h / 40))) {
      const merged = scanMergedRowRuns(y * w * 4);
      if (merged.length >= 2) {
        let best = null;
        let bestD = Infinity;
        for (const r of merged) {
          if (r[1] - r[0] < Math.max(10, w * 0.12)) continue;
          const d = r[0] <= midX && r[1] >= midX ? Math.abs((r[0] + r[1]) * 0.5 - midX) : 1e5;
          if (d < bestD) { bestD = d; best = r; }
        }
        if (best && bestD < 1e4) {
          sepLs.push(best[0]);
          sepRs.push(best[1]);
        }
      }
    }
    if (sepLs.length >= 3) {
      sepLs.sort((a, b) => a - b);
      sepRs.sort((a, b) => a - b);
      trunkX0 = sepLs[Math.floor(sepLs.length * 0.5)];
      trunkX1 = sepRs[Math.floor(sepRs.length * 0.5)];
    }
  }

  let torsoCoreRgb = Array.isArray(topUvLayout?.torsoRgb)
    ? topUvLayout.torsoRgb.slice(0, 3)
    : null;
  let wingCoreRgb = Array.isArray(topUvLayout?.sleeveRgb)
    ? topUvLayout.sleeveRgb.slice(0, 3)
    : null;
  const hasKnownTrunk = trunkX0 >= 0 && trunkX1 - trunkX0 >= Math.max(16, w * 0.20);

  if (hasKnownTrunk && (!torsoCoreRgb || !wingCoreRgb)) {
    const tR = [], tG = [], tB = [];
    const sR = [], sG = [], sB = [];
    const tSpan = trunkX1 - trunkX0;
    const tMid = (trunkX0 + trunkX1) * 0.5;
    const stepY = Math.max(1, Math.floor(h / 36));
    const stepX = Math.max(1, Math.floor(w / 48));
    for (let y = Math.floor(h * 0.34); y < Math.floor(h * 0.84); y += stepY) {
      const rowOff = y * w * 4;
      for (let x = 0; x < w; x += stepX) {
        const o = rowOff + x * 4;
        if (data[o + 3] < 180) continue;
        if (x >= trunkX0 + tSpan * 0.12 && x <= trunkX1 - tSpan * 0.12 && Math.abs(x - tMid) >= tSpan * 0.10) {
          tR.push(data[o]); tG.push(data[o + 1]); tB.push(data[o + 2]);
        } else if (x < trunkX0 - Math.max(4, w * 0.025) || x > trunkX1 + Math.max(4, w * 0.025)) {
          sR.push(data[o]); sG.push(data[o + 1]); sB.push(data[o + 2]);
        }
      }
    }
    const medOf = (arr) => {
      const s = arr.slice().sort((a, b) => a - b);
      return s[Math.floor(s.length / 2)];
    };
    if (!torsoCoreRgb && tR.length >= 12) {
      torsoCoreRgb = [medOf(tR), medOf(tG), medOf(tB)];
    }
    if (!wingCoreRgb && sR.length >= 12) {
      wingCoreRgb = [medOf(sR), medOf(sG), medOf(sB)];
    }
  }
  if (!torsoCoreRgb && tileMeanRgb) {
    torsoCoreRgb = tileMeanRgb.slice();
  }

  const wingTorsoColorDiff =
    torsoCoreRgb && wingCoreRgb
      ? Math.hypot(
          wingCoreRgb[0] - torsoCoreRgb[0],
          wingCoreRgb[1] - torsoCoreRgb[1],
          wingCoreRgb[2] - torsoCoreRgb[2]
        )
      : 0;
  // Compare apples-to-apples (median vs median) and never falsely classify a uniform all-over
  // patterned garment (e.g. diamond brocade Sherwani) as having color-blocked sleeves!
  const hasColorBlockedSleeves =
    topUvLayout != null
      ? Boolean(topUvLayout.isColorBlockedSleeves)
      : (hasKnownTrunk && !fabricTile?.isPatterned && Boolean(torsoCoreRgb) && Boolean(wingCoreRgb) && wingTorsoColorDiff >= 36);

  const isContrastingSleevePx = (r, g, b) => {
    if (!hasColorBlockedSleeves || !wingCoreRgb || !torsoCoreRgb) return false;
    const dWing = Math.hypot(r - wingCoreRgb[0], g - wingCoreRgb[1], b - wingCoreRgb[2]);
    const dTorso = Math.hypot(r - torsoCoreRgb[0], g - torsoCoreRgb[1], b - torsoCoreRgb[2]);
    return dWing < 46 && dWing + 16 < dTorso;
  };

  // Global pre-pass: detect item-wide repeating fabric pattern & clean core fabric median color
  // so localized hangtags/pockets overlapping 1 flank never turn patterned rows into solid blur.
  const globalR = [];
  const globalG = [];
  const globalB = [];
  let patVotes = 0;
  let totalVotes = 0;
  const gStrideY = Math.max(1, Math.floor(h / 28));
  const gStrideX = Math.max(1, Math.floor(w / 40));
  for (let y = 0; y < h; y += gStrideY) {
    const rowOff = y * w * 4;
    let xL = -1;
    let xR = -1;
    const scanStart = hasKnownTrunk && hasColorBlockedSleeves ? trunkX0 : 0;
    const scanEnd = hasKnownTrunk && hasColorBlockedSleeves ? trunkX1 : w - 1;
    for (let x = scanStart; x <= scanEnd; x++) {
      if (data[rowOff + x * 4 + 3] >= 96) {
        if (xL < 0) xL = x;
        xR = x;
      }
    }
    if (xL < 0 || xR - xL < 16) continue;
    const sp = xR - xL + 1;
    const fl = [];
    const fr = [];
    for (let i = Math.floor(0.02 * sp); i < Math.floor(0.14 * sp); i++) {
      const idx = rowOff + (xL + i) * 4;
      if (data[idx + 3] >= 96 && !isContrastingSleevePx(data[idx], data[idx + 1], data[idx + 2])) {
        fl.push([data[idx], data[idx + 1], data[idx + 2]]);
      }
    }
    for (let i = Math.floor(0.86 * sp); i < Math.floor(0.98 * sp); i++) {
      const idx = rowOff + (xL + i) * 4;
      if (data[idx + 3] >= 96 && !isContrastingSleevePx(data[idx], data[idx + 1], data[idx + 2])) {
        fr.push([data[idx], data[idx + 1], data[idx + 2]]);
      }
    }
    if (fl.length >= 4 && fr.length >= 4) {
      totalVotes++;
      if (Math.min(measureOsc(fl), measureOsc(fr)) >= 0.08) patVotes++;
    }
    for (let x = xL; x <= xR; x += gStrideX) {
      const idx = rowOff + x * 4;
      if (data[idx + 3] >= 96 && !isContrastingSleevePx(data[idx], data[idx + 1], data[idx + 2])) {
        globalR.push(data[idx]);
        globalG.push(data[idx + 1]);
        globalB.push(data[idx + 2]);
      }
    }
  }
  const globalIsPatterned =
    Boolean(hasTile && fabricTile.isPatterned) ||
    (totalVotes >= 3 && patVotes / totalVotes >= 0.45);
  let globalMedRgb = torsoCoreRgb ? torsoCoreRgb.slice() : null;
  if (!globalMedRgb && globalR.length > 0) {
    globalR.sort((a, b) => a - b);
    globalG.sort((a, b) => a - b);
    globalB.sort((a, b) => a - b);
    const m = Math.floor(globalR.length / 2);
    globalMedRgb = [globalR[m], globalG[m], globalB[m]];
  }

  for (let y = 0; y < h; y++) {
    const vRel = y / Math.max(1, h - 1);
    const rowOffset = y * w * 4;
    const merged = scanMergedRowRuns(rowOffset);

    for (const [rawMin, rawMax] of merged) {
      const rawSpan = rawMax - rawMin + 1;
      if (rawSpan < 16) continue;

      // If there are multiple disconnected runs in this row,
      // outer runs that don't cross the central torso region (0.38..0.62) are sleeves!
      // Keep sleeve fabric intact and pristine (no center closure removal or asymmetry mirroring).
      if (merged.length > 1 && (rawMax < w * 0.38 || rawMin > w * 0.62)) {
        continue;
      }

      // On color-blocked garments (e.g. grey torso + black raglan sleeves, or white torso + navy
      // raglan sleeves), locate the exact torso body interval [xMin..xMax] by scanning OUTWARD from
      // the torso interior until hitting >= 4 consecutive contrasting sleeve pixels!
      // This is immune to outer AA fringes, white stripes touching the raglan seam, and narrow upper
      // rows — preserving 100% of contrasting raglan shoulders & white sleeve stripes on the back!
      let xMin = rawMin;
      let xMax = rawMax;
      let isRaglanTrimmedRow = false;
      if (hasColorBlockedSleeves && hasKnownTrunk && vRel < 0.87) {
        const trunkWKnown = Math.max(16, trunkX1 - trunkX0);
        const xMidTorso = Math.round(
          Number.isFinite(topUvLayout?.uTorsoCenter) ? topUvLayout.uTorsoCenter * w : (trunkX0 + trunkX1) * 0.5
        );
        const centerClear = Math.max(5, Math.round(trunkWKnown * 0.08));
        const limL = Math.max(rawMin, trunkX0);
        const limR = Math.min(rawMax, trunkX1);
        const startL = Math.max(limL, Math.min(limR, xMidTorso - centerClear));
        const startR = Math.max(limL, Math.min(limR, xMidTorso + centerClear));
        const MIN_SLEEVE_RUN = 4;

        let tL = limL;
        let runL = 0;
        for (let x = startL; x >= limL; x--) {
          const o = rowOffset + x * 4;
          if (data[o + 3] < 96 || isContrastingSleevePx(data[o], data[o + 1], data[o + 2])) {
            runL++;
            if (runL >= MIN_SLEEVE_RUN) {
              tL = x + MIN_SLEEVE_RUN;
              break;
            }
          } else {
            runL = 0;
          }
        }

        let tR = limR;
        let runR = 0;
        for (let x = startR; x <= limR; x++) {
          const o = rowOffset + x * 4;
          if (data[o + 3] < 96 || isContrastingSleevePx(data[o], data[o + 1], data[o + 2])) {
            runR++;
            if (runR >= MIN_SLEEVE_RUN) {
              tR = x - MIN_SLEEVE_RUN;
              break;
            }
          } else {
            runR = 0;
          }
        }

        if (tR - tL >= 12) {
          xMin = tL;
          xMax = tR;
          if (tL > rawMin || tR < rawMax) isRaglanTrimmedRow = true;
        } else {
          // Entire row is contrasting sleeve/collar bridge — keep untouched
          continue;
        }
      }

      const span = xMax - xMin + 1;
      if (span < 14) continue;

      // Clean outer flanks: left [2%..12%], right [88%..98%]
      const lStart = Math.min(span - 1, Math.max(0, Math.floor(0.02 * span)));
      const lEnd = Math.min(span, Math.max(lStart + 1, Math.floor(0.12 * span)));
      const rStart = Math.min(span - 1, Math.max(0, Math.floor(0.88 * span)));
      const rEnd = Math.min(span, Math.max(rStart + 1, Math.floor(0.98 * span)));
      const filterAgainstTorsoCore = !globalIsPatterned && Boolean(torsoCoreRgb) && vRel < 0.87 && (isRaglanTrimmedRow || hasColorBlockedSleeves);

      let lSumR = 0, lSumG = 0, lSumB = 0, lCount = 0;
      const lSamples = [];
      for (let i = lStart; i < lEnd; i++) {
        const idx = rowOffset + (xMin + i) * 4;
        if (data[idx + 3] >= 96) {
          const r = data[idx], g = data[idx + 1], b = data[idx + 2];
          if (filterAgainstTorsoCore && Math.hypot(r - torsoCoreRgb[0], g - torsoCoreRgb[1], b - torsoCoreRgb[2]) > 50) {
            continue;
          }
          lSumR += r; lSumG += g; lSumB += b; lCount++;
          lSamples.push([r, g, b]);
        }
      }

      let rSumR = 0, rSumG = 0, rSumB = 0, rCount = 0;
      const rSamples = [];
      for (let i = rStart; i < rEnd; i++) {
        const idx = rowOffset + (xMin + i) * 4;
        if (data[idx + 3] >= 96) {
          const r = data[idx], g = data[idx + 1], b = data[idx + 2];
          if (filterAgainstTorsoCore && Math.hypot(r - torsoCoreRgb[0], g - torsoCoreRgb[1], b - torsoCoreRgb[2]) > 50) {
            continue;
          }
          rSumR += r; rSumG += g; rSumB += b; rCount++;
          rSamples.push([r, g, b]);
        }
      }

      if (filterAgainstTorsoCore) {
        if (lCount < 2) {
          lSumR = torsoCoreRgb[0]; lSumG = torsoCoreRgb[1]; lSumB = torsoCoreRgb[2]; lCount = 1;
          lSamples.push([...torsoCoreRgb]);
        }
        if (rCount < 2) {
          rSumR = torsoCoreRgb[0]; rSumG = torsoCoreRgb[1]; rSumB = torsoCoreRgb[2]; rCount = 1;
          rSamples.push([...torsoCoreRgb]);
        }
      }

      if (lCount === 0 && rCount === 0) continue;

      let cL = lCount > 0 ? [lSumR / lCount, lSumG / lCount, lSumB / lCount] : null;
      let cR = rCount > 0 ? [rSumR / rCount, rSumG / rCount, rSumB / rCount] : null;
      if (!cL) cL = cR;
      if (!cR) cR = cL;

      // On color-blocked torso rows (except matching ribbed bottom hem vRel >= 0.87),
      // never let sleeve/piping bleed pull cL or cR into contrasting sleeve color!
      if (hasColorBlockedSleeves && torsoCoreRgb && vRel < 0.87) {
        if (isContrastingSleevePx(cL[0], cL[1], cL[2])) {
          cL = [...torsoCoreRgb];
          lSamples.length = 0;
          lSamples.push([...torsoCoreRgb]);
        }
        if (isContrastingSleevePx(cR[0], cR[1], cR[2])) {
          cR = [...torsoCoreRgb];
          rSamples.length = 0;
          rSamples.push([...torsoCoreRgb]);
        }
      }

      // If one flank was contaminated by an overlapping edge detail/hangtag (`||cL - cR||` huge),
      // mirror the flank that aligns with the global core fabric color!
      if (globalMedRgb && lSamples.length > 0 && rSamples.length > 0) {
        const dFlank = Math.hypot(cL[0] - cR[0], cL[1] - cR[1], cL[2] - cR[2]);
        if (dFlank > 44) {
          const dLM = Math.hypot(cL[0] - globalMedRgb[0], cL[1] - globalMedRgb[1], cL[2] - globalMedRgb[2]);
          const dRM = Math.hypot(cR[0] - globalMedRgb[0], cR[1] - globalMedRgb[1], cR[2] - globalMedRgb[2]);
          if (dLM > dRM * 1.4 + 20) {
            lSamples.length = 0;
            rSamples.forEach((p) => lSamples.push(p));
            cL = [...cR];
          } else if (dRM > dLM * 1.4 + 20) {
            rSamples.length = 0;
            lSamples.forEach((p) => rSamples.push(p));
            cR = [...cL];
          }
        }
      }

      const grainSrc = [...lSamples, ...rSamples];
      // Measure flank variance and high-frequency oscillation within each flank separately
      // so all-over patterns (including low-contrast monograms, pinstripes, plaid) are
      // distinguished cleanly from smooth solid fabric with localized center details.
      const flankVarL = lSamples.length > 0 ? (lSamples.reduce((acc, s) => acc + Math.hypot(s[0] - cL[0], s[1] - cL[1], s[2] - cL[2]), 0) / lSamples.length) : 8;
      const flankVarR = rSamples.length > 0 ? (rSamples.reduce((acc, s) => acc + Math.hypot(s[0] - cR[0], s[1] - cR[1], s[2] - cR[2]), 0) / rSamples.length) : 8;
      const oscL = measureOsc(lSamples);
      const oscR = measureOsc(rSamples);
      const sigma = Math.max(flankVarL, flankVarR);
      const minFlankSigma = Math.min(flankVarL, flankVarR);
      const isAllOverPatternRow =
        globalIsPatterned ||
        sigma >= 26 ||
        (minFlankSigma >= 5.5 && Math.min(oscL, oscR) >= 0.08);

      const curR = new Float32Array(span);
      const curG = new Float32Array(span);
      const curB = new Float32Array(span);
      const baseR = new Float32Array(span);
      const baseG = new Float32Array(span);
      const baseB = new Float32Array(span);
      const diffBase = new Float32Array(span);

      for (let i = 0; i < span; i++) {
        const idx = rowOffset + (xMin + i) * 4;
        const cr = data[idx], cg = data[idx + 1], cb = data[idx + 2];
        curR[i] = cr; curG[i] = cg; curB[i] = cb;

        const u = i / (span - 1);
        const bR = (1 - u) * cL[0] + u * cR[0];
        const bG = (1 - u) * cL[1] + u * cR[1];
        const bB = (1 - u) * cL[2] + u * cR[2];
        baseR[i] = bR; baseG[i] = bG; baseB[i] = bB;

        const dr = cr - bR;
        const dg = cg - bG;
        const db = cb - bB;
        diffBase[i] = Math.sqrt(dr * dr + dg * dg + db * db);
      }

      // Compute nearest distance to bilateral flanking fabric color palette (handles two-tone/monogram patterns
      // while rejecting unilateral contamination if a hangtag/pocket edge overlaps one flank).
      const cleanFlankPool = [];
      const minDistBetween = (pt, arr) => {
        if (!arr.length) return 0;
        let best = Infinity;
        for (let k = 0; k < arr.length; k++) {
          const d = Math.hypot(pt[0] - arr[k][0], pt[1] - arr[k][1], pt[2] - arr[k][2]);
          if (d < best) best = d;
        }
        return best;
      };
      for (let k = 0; k < lSamples.length; k++) {
        if (rSamples.length === 0 || minDistBetween(lSamples[k], rSamples) <= Math.max(38, sigma * 1.9)) {
          cleanFlankPool.push(lSamples[k]);
        }
      }
      for (let k = 0; k < rSamples.length; k++) {
        if (lSamples.length === 0 || minDistBetween(rSamples[k], lSamples) <= Math.max(38, sigma * 1.9)) {
          cleanFlankPool.push(rSamples[k]);
        }
      }
      const paletteSrc = cleanFlankPool.length >= 4 ? cleanFlankPool : grainSrc;
      const flankPalette = [];
      const fStep = Math.max(1, Math.floor(paletteSrc.length / 24));
      for (let k = 0; k < paletteSrc.length; k += fStep) flankPalette.push(paletteSrc[k]);
      const distToFlankPalette = (r, g, b) => {
        let best = Infinity;
        for (let k = 0; k < flankPalette.length; k++) {
          const p = flankPalette[k];
          const d = Math.hypot(r - p[0], g - p[1], b - p[2]);
          if (d < best) best = d;
        }
        return best;
      };

      // 1. Center closures: zipper tracks, zipper pulls, button plackets, buttonflies, J-stitch fly seams, waistband button/fly
      const cMidL = Math.floor(0.35 * span);
      const cMidR = Math.min(span - 1, Math.ceil(0.65 * span));
      if (!isAllOverPatternRow && cMidR > cMidL + 2) {
        if (diffBase[cMidL] <= 8 && diffBase[cMidR] <= 8) {
          const colLR = curR[cMidL], colLG = curG[cMidL], colLB = curB[cMidL];
          const colRR = curR[cMidR], colRG = curG[cMidR], colRB = curB[cMidR];
          for (let i = cMidL + 1; i < cMidR; i++) {
            const t = (i - cMidL) / (cMidR - cMidL);
            const s = t * t * (3 - 2 * t);
            const brR = (1 - s) * colLR + s * colRR;
            const brG = (1 - s) * colLG + s * colRG;
            const brB = (1 - s) * colLB + s * colRB;
            const distFromBridge = Math.sqrt(
              (curR[i] - brR) ** 2 + (curG[i] - brG) ** 2 + (curB[i] - brB) ** 2
            );
            if (diffBase[i] > 6 || distFromBridge > 6) {
              curR[i] = brR;
              curG[i] = brG;
              curB[i] = brB;
              const dr = brR - baseR[i], dg = brG - baseG[i], db = brB - baseB[i];
              diffBase[i] = Math.sqrt(dr * dr + dg * dg + db * db);
            }
          }
        }
      }

      // 2. Eliminate all front-view details: double-breasted buttons, zippers,
      // zipper pulls, breast pockets, kangaroo/patch pockets, hangtags, chest graphics, piping, lettering, and plackets.
      // When fabric is an all-over pattern row, preserve every pixel matching the flank pattern gamut
      // and pattern-inpaint localized outlier details (dark hangtags, logos, hardware, buttons) symmetrically.
      const isChestTorsoZone = vRel >= 0.08 && vRel <= 0.90;
      const cleanFullTorsoSpan = isAllOverPatternRow || isRaglanTrimmedRow || filterAgainstTorsoCore;
      const pStart = cleanFullTorsoSpan ? 0 : Math.floor(0.03 * span);
      const pEnd = cleanFullTorsoSpan ? span - 1 : Math.min(span - 1, Math.ceil(0.97 * span));
      if (pEnd > pStart + 2) {
        const isGraphic = new Uint8Array(span);
        const fineThreshold = Math.max(3.0, Math.min(6.5, sigma * 0.65));
        const patternOutlierTol = Math.max(34.0, Math.min(72.0, sigma * 1.9));
        for (let i = cleanFullTorsoSpan ? 0 : pStart + 1; i <= (cleanFullTorsoSpan ? pEnd : pEnd - 1); i++) {
          if (isAllOverPatternRow) {
            // Keep repeating front pattern everywhere, flag localized outlier details (buttons, tags, dark pockets, foreign edge stripes)
            const dFlankPal = distToFlankPalette(curR[i], curG[i], curB[i]);
            const dTilePal = hasTile ? distToTilePalette(curR[i], curG[i], curB[i]) : 0;
            const lumI = 0.299 * curR[i] + 0.587 * curG[i] + 0.114 * curB[i];
            const isDarkPocketDrop = hasTile && lumI < tileMinLum - 12 && tileMeanLum - lumI >= 16;
            if (dFlankPal > patternOutlierTol || (hasTile && (dTilePal > tileNnTol * 0.90 || isDarkPocketDrop))) {
              isGraphic[i] = 1;
            }
          } else {
            const u_rel = i / (span - 1);
            const inChestBox = isChestTorsoZone && u_rel >= 0.06 && u_rel <= 0.94;
            const prevDiff = i > 0 ? Math.hypot(curR[i] - curR[i - 1], curG[i] - curG[i - 1], curB[i] - curB[i - 1]) : 0;
            if (diffBase[i] > fineThreshold || prevDiff > Math.max(4.5, sigma * 0.75) || (inChestBox && diffBase[i] > 2.5)) {
              isGraphic[i] = 1;
            }
          }
        }

        // Dilate detail mask (3px on solid fabric & patterned outlier details to remove edge fringes/drawstring shadows)
        const dilateR = 3;
        const isGraphicDilated = new Uint8Array(isGraphic);
        for (let i = 0; i < span; i++) {
          if (isGraphic[i]) {
            const start = Math.max(0, i - dilateR);
            const end = Math.min(span - 1, i + dilateR);
            for (let k = start; k <= end; k++) isGraphicDilated[k] = 1;
          }
        }
        for (let i = 0; i < span; i++) {
          isGraphic[i] = isGraphicDilated[i];
        }

        for (let i = 0; i < span; i++) {
          if (isGraphic[i]) {
            if (isAllOverPatternRow && (hasTile || paletteSrc.length > 0)) {
              // Prefer 2D seamless interior fabric tile when available (eliminates 1D streak fallback on dead-center buttons & edge patches)
              if (hasTile) {
                const tx = (xMin + i) % fabricTile.width;
                const ty = y % fabricTile.height;
                const to = (ty * fabricTile.width + tx) * 4;
                curR[i] = fabricTile.data[to];
                curG[i] = fabricTile.data[to + 1];
                curB[i] = fabricTile.data[to + 2];
              } else {
                // Symmetric / clean bilateral pattern tile replacement so repeating pattern stays unbroken
                const mirrorI = span - 1 - i;
                if (!isGraphic[mirrorI] && distToFlankPalette(curR[mirrorI], curG[mirrorI], curB[mirrorI]) <= patternOutlierTol) {
                  curR[i] = curR[mirrorI];
                  curG[i] = curG[mirrorI];
                  curB[i] = curB[mirrorI];
                } else {
                  const tileSample = paletteSrc[i % paletteSrc.length];
                  curR[i] = tileSample[0];
                  curG[i] = tileSample[1];
                  curB[i] = tileSample[2];
                }
              }
            } else {
              let synR = baseR[i];
              let synG = baseG[i];
              let synB = baseB[i];
              const symI = Math.min(i, span - 1 - i);
              const microNoise = Math.round(((symI * 37 + y * 17) % 5) - 2) * 0.5;
              curR[i] = Math.max(0, Math.min(255, synR + microNoise));
              curG[i] = Math.max(0, Math.min(255, synG + microNoise));
              curB[i] = Math.max(0, Math.min(255, synB + microNoise));
            }
            diffBase[i] = 0;
          }
        }
      }

      // 4. Fill collar cavity & inner neck lining in upper 16% of solid/non-patterned garments
      if (!isAllOverPatternRow && vRel < 0.16) {
        const cStart = Math.floor(0.38 * span);
        const cEnd = Math.min(span - 1, Math.ceil(0.62 * span));
        const colL = Math.max(0, cStart - 2);
        const colR = Math.min(span - 1, cEnd + 2);
        const collarR = (curR[colL] + curR[colR]) / 2;
        const collarG = (curG[colL] + curG[colR]) / 2;
        const collarB = (curB[colL] + curB[colR]) / 2;
        for (let i = cStart; i <= cEnd; i++) {
          const dNeck = Math.hypot(curR[i] - collarR, curG[i] - collarG, curB[i] - collarB);
          if (dNeck > 12 || diffBase[i] > 8) {
            curR[i] = collarR;
            curG[i] = collarG;
            curB[i] = collarB;
          }
        }
      }

      for (let i = 0; i < span; i++) {
        const idx = rowOffset + (xMin + i) * 4;
        data[idx] = Math.max(0, Math.min(255, Math.round(curR[i])));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(curG[i])));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(curB[i])));
      }
    }
  }

  return data;
}

/**
 * Detects smooth multi-tone fabric washes (e.g. washed indigo denim thighs/knees, ombre fades)
 * directly from front cutout pixels so garments lacking explicit wash tags still keep their wash.
 */
export function detectSmoothWashPattern(data, w, h) {
  if (!data || w < 16 || h < 16) return false;
  let yTop = -1;
  let yBottom = -1;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x * 4 + 3] >= 96) {
        if (yTop < 0) yTop = y;
        yBottom = y;
        break;
      }
    }
  }
  if (yTop < 0 || yBottom - yTop < 16) return false;

  const oh = yBottom - yTop + 1;
  const yStart = Math.min(yBottom, yTop + Math.floor(oh * 0.34));
  const yEnd = Math.min(yBottom, yTop + Math.floor(oh * 0.88));
  const strideY = Math.max(2, Math.floor((yEnd - yStart + 1) / 28));
  let washRows = 0;
  let scannedRows = 0;

  for (let y = yStart; y <= yEnd; y += strideY) {
    const rowOff = y * w * 4;
    const runs = [];
    let inRun = false;
    let rStart = 0;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x * 4 + 3] >= 96) {
        if (!inRun) {
          inRun = true;
          rStart = x;
        }
      } else if (inRun) {
        inRun = false;
        runs.push([rStart, x - 1]);
      }
    }
    if (inRun) runs.push([rStart, w - 1]);

    for (const [xMin, xMax] of runs) {
      const span = xMax - xMin + 1;
      if (span < 18) continue;

      let eR = 0, eG = 0, eB = 0, eN = 0;
      const eL = Math.max(1, Math.floor(span * 0.12));
      const eRStart = Math.min(span - 1, Math.floor(span * 0.88));
      for (let i = Math.floor(span * 0.02); i < span; i++) {
        if (i >= eL && i < eRStart) continue;
        if (i > Math.floor(span * 0.98)) break;
        const o = rowOff + (xMin + i) * 4;
        if (data[o + 3] >= 96) {
          eR += data[o]; eG += data[o + 1]; eB += data[o + 2]; eN++;
        }
      }

      let mR = 0, mG = 0, mB = 0, mN = 0;
      const mStart = Math.floor(span * 0.30);
      const mEnd = Math.ceil(span * 0.70);
      let jumpSum = 0;
      let jumpN = 0;
      let prevLum = -1;
      for (let i = mStart; i <= mEnd; i += 2) {
        const o = rowOff + (xMin + i) * 4;
        if (data[o + 3] >= 96) {
          const r = data[o], g = data[o + 1], b = data[o + 2];
          mR += r; mG += g; mB += b; mN++;
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (prevLum >= 0) {
            jumpSum += Math.abs(lum - prevLum);
            jumpN++;
          }
          prevLum = lum;
        }
      }

      if (eN >= 2 && mN >= 4) {
        scannedRows++;
        const dWash = Math.hypot(
          mR / mN - eR / eN,
          mG / mN - eG / eN,
          mB / mN - eB / eN
        );
        const avgJump = jumpN > 0 ? jumpSum / jumpN : 0;
        if (dWash >= 13 && avgJump < 12) {
          washRows++;
        }
      }
    }
  }

  return scannedRows >= 6 && (washRows / scannedRows) >= 0.35;
}

/**
 * Reconstructs clean back-view fabric data for washed/denim/gradient garments:
 *   - Keeps authentic washed pattern, thigh/knee fades, color gradients, and weave grain.
 *   - Smoothly removes front-only hardware (zipper fly, waistband button, front placket, rivets).
 */
export function synthesizeWashedBackData(data, w, h, rawSlot = 'bottom') {
  if (!data || w < 12 || h < 12) return data;

  let yTop = -1;
  let yBottom = -1;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x * 4 + 3] >= 96) {
        if (yTop < 0) yTop = y;
        yBottom = y;
        break;
      }
    }
  }
  if (yTop < 0 || yBottom - yTop < 12) return data;
  const opaqueH = yBottom - yTop + 1;

  const findRowRuns = (rowOff) => {
    const runs = [];
    let inRun = false;
    let rStart = 0;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x * 4 + 3] >= 96) {
        if (!inRun) {
          inRun = true;
          rStart = x;
        }
      } else if (inRun) {
        inRun = false;
        runs.push([rStart, x - 1]);
      }
    }
    if (inRun) runs.push([rStart, w - 1]);
    return runs;
  };

  const bridgeCenterWithFlankGrain = (rowOff, xMin, xMax, uL, uR, y) => {
    const span = xMax - xMin + 1;
    if (span < 16) return;
    const iL = Math.max(1, Math.floor(uL * span));
    const iR = Math.min(span - 2, Math.ceil(uR * span));
    if (iR <= iL + 2) return;

    const flStart = Math.max(0, Math.floor((uL - 0.16) * span));
    const flEnd = Math.max(flStart + 1, Math.floor((uL - 0.015) * span));
    const frStart = Math.min(span - 1, Math.ceil((uR + 0.015) * span));
    const frEnd = Math.min(span, Math.ceil((uR + 0.16) * span));

    const lPx = [];
    let lSumR = 0, lSumG = 0, lSumB = 0;
    for (let i = flStart; i < flEnd; i++) {
      const o = rowOff + (xMin + i) * 4;
      if (data[o + 3] >= 96) {
        const px = [data[o], data[o + 1], data[o + 2]];
        lPx.push(px);
        lSumR += px[0]; lSumG += px[1]; lSumB += px[2];
      }
    }

    const rPx = [];
    let rSumR = 0, rSumG = 0, rSumB = 0;
    for (let i = frStart; i < frEnd; i++) {
      const o = rowOff + (xMin + i) * 4;
      if (data[o + 3] >= 96) {
        const px = [data[o], data[o + 1], data[o + 2]];
        rPx.push(px);
        rSumR += px[0]; rSumG += px[1]; rSumB += px[2];
      }
    }
    if (lPx.length === 0 && rPx.length === 0) return;

    const cL = lPx.length > 0
      ? [lSumR / lPx.length, lSumG / lPx.length, lSumB / lPx.length]
      : [rSumR / rPx.length, rSumG / rPx.length, rSumB / rPx.length];
    const cR = rPx.length > 0
      ? [rSumR / rPx.length, rSumG / rPx.length, rSumB / rPx.length]
      : cL;

    const grainPool = [...lPx, ...rPx];
    const feather = 3;
    const fStart = Math.max(0, iL - feather);
    const fEnd = Math.min(span - 1, iR + feather);
    for (let i = fStart; i <= fEnd; i++) {
      const o = rowOff + (xMin + i) * 4;
      if (data[o + 3] < 96) continue;
      const t = (i - iL) / Math.max(1, iR - iL);
      const tc = Math.max(0, Math.min(1, t));
      const s = tc * tc * (3 - 2 * tc);
      const baseR = (1 - s) * cL[0] + s * cR[0];
      const baseG = (1 - s) * cL[1] + s * cR[1];
      const baseB = (1 - s) * cL[2] + s * cR[2];

      const gSample = grainPool[(i + y * 5) % grainPool.length];
      const gMean = s < 0.5 ? cL : cR;
      const synR = baseR + (gSample[0] - gMean[0]) * 0.72;
      const synG = baseG + (gSample[1] - gMean[1]) * 0.72;
      const synB = baseB + (gSample[2] - gMean[2]) * 0.72;

      let alphaBlend = 1;
      if (i < iL) alphaBlend = 1 - (iL - i) / (feather + 1);
      else if (i > iR) alphaBlend = 1 - (i - iR) / (feather + 1);

      data[o] = Math.max(0, Math.min(255, Math.round(data[o] * (1 - alphaBlend) + synR * alphaBlend)));
      data[o + 1] = Math.max(0, Math.min(255, Math.round(data[o + 1] * (1 - alphaBlend) + synG * alphaBlend)));
      data[o + 2] = Math.max(0, Math.min(255, Math.round(data[o + 2] * (1 - alphaBlend) + synB * alphaBlend)));
    }
  };

  if (rawSlot === 'bottom') {
    const yFlyEnd = Math.min(yBottom, yTop + Math.floor(opaqueH * 0.34));
    const yPocketEnd = Math.min(yBottom, yTop + Math.floor(opaqueH * 0.24));
    for (let y = yTop; y <= yBottom; y++) {
      const rowOff = y * w * 4;
      const runs = findRowRuns(rowOff);
      for (const [xMin, xMax] of runs) {
        if (y <= yFlyEnd && xMin <= w * 0.42 && xMax >= w * 0.58) {
          const tFly = (y - yTop) / Math.max(1, yFlyEnd - yTop);
          const flyHalf = 0.125 * (1 - 0.42 * tFly);
          bridgeCenterWithFlankGrain(rowOff, xMin, xMax, 0.5 - flyHalf, 0.5 + flyHalf, y);
        }
        // Suppress bright metallic rivets/hangtags in top front pocket corners without disturbing denim wash
        if (y <= yPocketEnd && (xMax - xMin) >= 24) {
          const span = xMax - xMin + 1;
          let sumR = 0, sumG = 0, sumB = 0, cnt = 0;
          for (let i = Math.floor(span * 0.10); i <= Math.ceil(span * 0.90); i += 3) {
            const o = rowOff + (xMin + i) * 4;
            if (data[o + 3] >= 96) {
              sumR += data[o]; sumG += data[o + 1]; sumB += data[o + 2]; cnt++;
            }
          }
          if (cnt >= 6) {
            const meanR = sumR / cnt, meanG = sumG / cnt, meanB = sumB / cnt;
            for (let i = 2; i < span - 2; i++) {
              const o = rowOff + (xMin + i) * 4;
              if (data[o + 3] < 96) continue;
              const dRow = Math.hypot(data[o] - meanR, data[o + 1] - meanG, data[o + 2] - meanB);
              if (dRow > 68) {
                const refI = i < span * 0.5 ? Math.max(2, i - 6) : Math.min(span - 3, i + 6);
                const ro = rowOff + (xMin + refI) * 4;
                if (data[ro + 3] >= 96 && Math.hypot(data[ro] - meanR, data[ro + 1] - meanG, data[ro + 2] - meanB) <= 45) {
                  data[o] = data[ro];
                  data[o + 1] = data[ro + 1];
                  data[o + 2] = data[ro + 2];
                }
              }
            }
          }
        }
      }
    }
    return data;
  }

  // Washed / denim top, jacket, or dress: bridge center placket & inner neck notch while keeping wash fades
  const yNeckEnd = yTop + Math.floor(opaqueH * 0.16);
  for (let y = yTop; y <= yBottom; y++) {
    const rowOff = y * w * 4;
    const runs = findRowRuns(rowOff);
    for (const [xMin, xMax] of runs) {
      if (xMin <= w * 0.42 && xMax >= w * 0.58) {
        const halfW = y <= yNeckEnd ? 0.11 : 0.08;
        bridgeCenterWithFlankGrain(rowOff, xMin, xMax, 0.5 - halfW, 0.5 + halfW, y);
      }
    }
  }
  return data;
}

/**
 * Synthesizes the clean back fabric canvas from the front garment canvas:
 *   - Preserves base fabric colors, washed denim fades, lighting gradients, and repeating
 *     patterns (stripes, plaid, herringbone, houndstooth, knit weave).
 *   - Bridges over center closures (zipper tracks, zipper pulls, button plackets, fly seams).
 *   - Excludes and inpaints front-only logos, graphic prints, and pocket hardware.
 *   - Restores authentic high-frequency fabric grain/weave so the back sheet looks
 *     like real woven cloth rather than a flat solid fill.
 */
export function synthesizeBackFabricCanvas(frontCanvas, dominantColor = '#CBD5E1', options = {}) {
  if (!frontCanvas || typeof document === 'undefined') return frontCanvas;
  const W = frontCanvas.width;
  const H = frontCanvas.height;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  try {
    ctx.drawImage(frontCanvas, 0, 0);
    const imgData = ctx.getImageData(0, 0, W, H);
    const origData = new Uint8ClampedArray(imgData.data);
    const profile = options?.preserveSurface !== undefined
      ? options
      : resolveBackSynthesisProfile(options);
    // Sleeve-to-torso luminance differences on A-pose jackets/tops must never be mistaken for leg washes.
    const hasBottomWash = profile.rawSlot === 'bottom' && detectSmoothWashPattern(imgData.data, W, H);

    if (profile.mode === 'wash_bottom' || profile.mode === 'wash_garment' || hasBottomWash) {
      synthesizeWashedBackData(imgData.data, W, H, profile.rawSlot || 'bottom');
      ctx.putImageData(imgData, 0, 0);
      return out;
    }

    const fabricTile = options?.fabricTile || null;
    const topUvLayout = options?.topUvLayout || null;
    synthesizeBackFabricData(imgData.data, W, H, fabricTile, topUvLayout);

    // If a front button placket was detected on a uniform fabric garment, cleanly inpaint the
    // narrow vertical placket seam strip with the seamless 2D fabric tile so zero button rims,
    // placket shadows, or vertical stitch lines bleed through to the back view.
    if (
      fabricTile &&
      fabricTile.data &&
      fabricTile.width >= 8 &&
      fabricTile.height >= 8 &&
      fabricTile.hasUniformFabric &&
      topUvLayout?.placketDetected &&
      Number.isFinite(topUvLayout.uTorsoCenter)
    ) {
      const px = imgData.data;
      const td = fabricTile.data;
      const tw = fabricTile.width;
      const th = fabricTile.height;
      const trunkSpanPx = Math.max(
        16,
        Math.round(((topUvLayout.uTorsoR ?? 0.72) - (topUvLayout.uTorsoL ?? 0.28)) * W)
      );
      const xCenter = Math.round(topUvLayout.uTorsoCenter * W);
      const halfPlacket = Math.max(5, Math.round(trunkSpanPx * 0.085));
      const feather = Math.max(3, Math.round(halfPlacket * 0.45));
      const x0 = Math.max(0, xCenter - halfPlacket - feather);
      const x1 = Math.min(W - 1, xCenter + halfPlacket + feather);
      for (let cy = Math.floor(H * 0.04); cy < Math.ceil(H * 0.96); cy++) {
        const rowOff = cy * W * 4;
        const ty = cy % th;
        for (let cx = x0; cx <= x1; cx++) {
          const o = rowOff + cx * 4;
          if (px[o + 3] < 96) continue;
          const dist = Math.abs(cx - xCenter);
          let blend = 1;
          if (dist > halfPlacket) {
            blend = Math.max(0, 1 - (dist - halfPlacket) / Math.max(1, feather));
          }
          const to = (ty * tw + (cx % tw)) * 4;
          px[o] = Math.round(px[o] * (1 - blend) + td[to] * blend);
          px[o + 1] = Math.round(px[o + 1] * (1 - blend) + td[to + 1] * blend);
          px[o + 2] = Math.round(px[o + 2] * (1 - blend) + td[to + 2] * blend);
        }
      }
    }

    // Second-pass solid/heather cloth cleanup:
    // On dark or solid garments (e.g. charcoal blazers, solid coats/shirts, raglan sweatshirts),
    // front lapels, buttons, piping, and pocket flaps can survive flank-thresholding.
    // Reconstruct ONLY the front-detail torso interior using the garment's true torso cloth color
    // + weave grain (NEVER sampling contrasting color-blocked sleeves into torso color, and NEVER
    // overwriting all-over patterned prints like floral dresses or plaid hoodies!).
    if (!profile.preserveSurface && !fabricTile?.isPatterned) {
      const px = imgData.data;
      const isColorBlocked = Boolean(topUvLayout?.isColorBlockedSleeves);
      const trunkX0 = Number.isFinite(topUvLayout?.uTorsoL) ? Math.round(topUvLayout.uTorsoL * W) : Math.floor(W * 0.22);
      const trunkX1 = Number.isFinite(topUvLayout?.uTorsoR) ? Math.round(topUvLayout.uTorsoR * W) : Math.ceil(W * 0.78);
      const trunkSpan = Math.max(16, trunkX1 - trunkX0);
      const wingRgb = Array.isArray(topUvLayout?.sleeveRgb) ? topUvLayout.sleeveRgb : null;
      const layoutTorsoRgb = Array.isArray(topUvLayout?.torsoRgb) ? topUvLayout.torsoRgb : null;
      const x0 = Math.max(0, trunkX0 + Math.floor(trunkSpan * 0.12));
      const x1 = Math.min(W, trunkX1 - Math.floor(trunkSpan * 0.12));
      const y0 = Math.floor(H * 0.28);
      const y1 = Math.ceil(H * 0.84);
      const rSamples = [];
      const gSamples = [];
      const bSamples = [];
      const step = Math.max(1, Math.floor(Math.min(W, H) / 64));
      for (let cy = y0; cy < y1; cy += step) {
        const rowOff = cy * W * 4;
        for (let cx = x0; cx < x1; cx += step) {
          const o = rowOff + cx * 4;
          if (px[o + 3] >= 200) {
            rSamples.push(px[o]);
            gSamples.push(px[o + 1]);
            bSamples.push(px[o + 2]);
          }
        }
      }
      if (rSamples.length >= 24) {
        const median = (arr) => {
          const s = arr.slice().sort((a, b) => a - b);
          return s[Math.floor(s.length / 2)];
        };
        const percentile = (arr, q) => {
          const s = arr.slice().sort((a, b) => a - b);
          return s[Math.max(0, Math.min(s.length - 1, Math.floor((s.length - 1) * q)))];
        };
        const medR = layoutTorsoRgb ? layoutTorsoRgb[0] : median(rSamples);
        const medG = layoutTorsoRgb ? layoutTorsoRgb[1] : median(gSamples);
        const medB = layoutTorsoRgb ? layoutTorsoRgb[2] : median(bSamples);
        let madSum = 0;
        for (let k = 0; k < rSamples.length; k++) {
          madSum += Math.abs(rSamples[k] - medR) + Math.abs(gSamples[k] - medG) + Math.abs(bSamples[k] - medB);
        }
        const mad = madSum / (rSamples.length * 3);
        const isContrastingSleeve = (r, g, b) => {
          if (!isColorBlocked || !wingRgb) return false;
          const dW = Math.hypot(r - wingRgb[0], g - wingRgb[1], b - wingRgb[2]);
          const dT = Math.hypot(r - medR, g - medG, b - medB);
          return dW < 46 && dW + 16 < dT;
        };
        if (mad < 18) {
          // Sample true base torso cloth color from clean outer torso flanks (and matching sleeves ONLY
          // when sleeves are NOT color-blocked!), avoiding dark V-neck/placket shadows and contrasting sleeves.
          const flankR = [];
          const flankG = [];
          const flankB = [];
          const collectRuns = (buf, rowOff) => {
            const runs = [];
            let inR = false;
            let sX = 0;
            for (let x = 0; x < W; x++) {
              if (buf[rowOff + x * 4 + 3] >= 96) {
                if (!inR) { inR = true; sX = x; }
              } else if (inR) {
                inR = false; runs.push([sX, x - 1]);
              }
            }
            if (inR) runs.push([sX, W - 1]);
            const merged = [];
            for (const r of runs) {
              const prev = merged[merged.length - 1];
              if (prev && r[0] - prev[1] <= Math.max(6, Math.floor(W * 0.12)) && prev[1] >= W * 0.30 && r[0] <= W * 0.70) {
                prev[1] = r[1];
              } else {
                merged.push(r);
              }
            }
            return merged;
          };

          for (let cy = Math.floor(H * 0.24); cy < Math.floor(H * 0.84); cy += Math.max(1, Math.floor(H / 48))) {
            const rowOff = cy * W * 4;
            const merged = collectRuns(origData, rowOff);
            for (const [rx0, rx1] of merged) {
              const sp = rx1 - rx0 + 1;
              if (sp < 12) continue;
              const isSleeve = merged.length > 1 && (rx1 < W * 0.38 || rx0 > W * 0.62);
              if (isSleeve && isColorBlocked) continue;
              const isWideMerged = !isSleeve && (rx0 < trunkX0 - W * 0.04 || rx1 > trunkX1 + W * 0.04);
              const effL = isWideMerged ? Math.max(rx0, trunkX0) : rx0;
              const effR = isWideMerged ? Math.min(rx1, trunkX1) : rx1;
              const effSp = effR - effL + 1;
              if (effSp < 12) continue;
              const sampleCols = isSleeve
                ? [Math.floor(effL + effSp * 0.3), Math.floor(effL + effSp * 0.5), Math.floor(effL + effSp * 0.7)]
                : [Math.floor(effL + effSp * 0.08), Math.floor(effL + effSp * 0.14), Math.floor(effL + effSp * 0.86), Math.floor(effL + effSp * 0.92)];
              for (const sx of sampleCols) {
                const o = rowOff + sx * 4;
                if (origData[o + 3] >= 200) {
                  const r = origData[o], g = origData[o + 1], b = origData[o + 2];
                  if (isContrastingSleeve(r, g, b)) continue;
                  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
                  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
                  const medLum = 0.299 * medR + 0.587 * medG + 0.114 * medB;
                  const isWhiteHalo = medLum < 150 && lum >= 205 && chroma <= 32;
                  const dMed = Math.abs(r - medR) + Math.abs(g - medG) + Math.abs(b - medB);
                  if (!isWhiteHalo && dMed <= (isColorBlocked ? 90 : 140)) {
                    flankR.push(r);
                    flankG.push(g);
                    flankB.push(b);
                  }
                }
              }
            }
          }

          // Use 65th-percentile clean torso flank tone (or fabricTile meanRgb on color-blocked garments)
          let refR = flankR.length >= 12 ? percentile(flankR, 0.65) : medR;
          let refG = flankG.length >= 12 ? percentile(flankG, 0.65) : medG;
          let refB = flankB.length >= 12 ? percentile(flankB, 0.65) : medB;
          if (isColorBlocked && Array.isArray(fabricTile?.meanRgb)) {
            const [tr, tg, tb] = fabricTile.meanRgb;
            if (Math.hypot(tr - medR, tg - medG, tb - medB) <= 45) {
              refR = tr; refG = tg; refB = tb;
            }
          }
          const refLum = 0.299 * refR + 0.587 * refG + 0.114 * refB;

          for (let cy = 0; cy < H; cy++) {
            const vRel = cy / Math.max(1, H - 1);
            const rowOff = cy * W * 4;
            const merged = collectRuns(origData, rowOff);
            for (const [rx0, rx1] of merged) {
              const sp = rx1 - rx0 + 1;
              if (sp < 12) continue;
              const isSleeve = merged.length > 1 && (rx1 < W * 0.38 || rx0 > W * 0.62);
              if (isSleeve) {
                // Sleeves never carry lapels/buttons/chest pockets — keep exact front sleeve color & stripes
                for (let cx = rx0; cx <= rx1; cx++) {
                  const o = rowOff + cx * 4;
                  px[o] = origData[o];
                  px[o + 1] = origData[o + 1];
                  px[o + 2] = origData[o + 2];
                }
                continue;
              }

              // On color-blocked garments, preserve matching dark ribbed bottom hem (vRel >= 0.87)
              if (isColorBlocked && vRel >= 0.87) {
                let hemDark = 0, hemTot = 0;
                for (let cx = Math.max(rx0, trunkX0); cx <= Math.min(rx1, trunkX1); cx += 2) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] >= 160) {
                    hemTot++;
                    if (isContrastingSleeve(origData[o], origData[o + 1], origData[o + 2])) hemDark++;
                  }
                }
                if (hemTot >= 6 && hemDark / hemTot >= 0.65) continue;
              }

              // Reconstruct torso front-detail zone [tL .. tR], keeping outer sleeves, white stripes & raglan seams pristine.
              // On color-blocked tops, scan OUTWARD from the torso center until hitting >= 4 consecutive contrasting
              // sleeve pixels — immune to outer AA fringes, white sleeve stripes, and narrow raglan top rows,
              // while spanning the FULL clean torso width so bottom-right corner logos are 100% erased on the back!
              let tL = isColorBlocked
                ? Math.max(rx0, trunkX0)
                : Math.max(rx0 + Math.floor(sp * 0.06), Math.floor(W * 0.23));
              let tR = isColorBlocked
                ? Math.min(rx1, trunkX1)
                : Math.min(rx1 - Math.floor(sp * 0.06), Math.ceil(W * 0.77));
              if (isColorBlocked) {
                const xMidTorso = Math.round(
                  Number.isFinite(topUvLayout?.uTorsoCenter) ? topUvLayout.uTorsoCenter * W : (trunkX0 + trunkX1) * 0.5
                );
                const centerClear = Math.max(5, Math.round(trunkSpan * 0.08));
                const limL = Math.max(rx0, trunkX0);
                const limR = Math.min(rx1, trunkX1);
                const startL = Math.max(limL, Math.min(limR, xMidTorso - centerClear));
                const startR = Math.max(limL, Math.min(limR, xMidTorso + centerClear));
                const MIN_SLEEVE_RUN = 4;
                tL = limL;
                let runL = 0;
                for (let cx = startL; cx >= limL; cx--) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] < 96 || isContrastingSleeve(origData[o], origData[o + 1], origData[o + 2])) {
                    runL++;
                    if (runL >= MIN_SLEEVE_RUN) { tL = cx + MIN_SLEEVE_RUN; break; }
                  } else {
                    runL = 0;
                  }
                }
                tR = limR;
                let runR = 0;
                for (let cx = startR; cx <= limR; cx++) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] < 96 || isContrastingSleeve(origData[o], origData[o + 1], origData[o + 2])) {
                    runR++;
                    if (runR >= MIN_SLEEVE_RUN) { tR = cx - MIN_SLEEVE_RUN; break; }
                  } else {
                    runR = 0;
                  }
                }
                // Restore outer sleeve/raglan/white-stripe pixels outside [tL..tR] cleanly from origData
                for (let cx = rx0; cx < tL; cx++) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] >= 120) {
                    px[o] = origData[o]; px[o + 1] = origData[o + 1]; px[o + 2] = origData[o + 2];
                  }
                }
                for (let cx = tR + 1; cx <= rx1; cx++) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] >= 120) {
                    px[o] = origData[o]; px[o + 1] = origData[o + 1]; px[o + 2] = origData[o + 2];
                  }
                }
              }
              if (tR <= tL + 6) continue;

              const refChroma = Math.max(refR, refG, refB) - Math.min(refR, refG, refB);
              const sampleSideFlank = (a, b) => {
                let sR = 0, sG = 0, sB = 0, sN = 0;
                const samples = [];
                for (let sx = Math.max(rx0, a); sx <= Math.min(rx1, b); sx++) {
                  const o = rowOff + sx * 4;
                  if (origData[o + 3] >= 180) {
                    const or = origData[o], og = origData[o + 1], ob = origData[o + 2];
                    if (isContrastingSleeve(or, og, ob)) continue;
                    const dRef = Math.abs(or - refR) + Math.abs(og - refG) + Math.abs(ob - refB);
                    const pxChroma = Math.max(or, og, ob) - Math.min(or, og, ob);
                    if (dRef <= (isColorBlocked ? 72 : 68) && pxChroma <= refChroma + (isColorBlocked ? 28 : 22)) {
                      sR += or; sG += og; sB += ob; sN++;
                      samples.push([or, og, ob]);
                    }
                  }
                }
                if (sN < 2) return { col: [refR, refG, refB], rawMean: [refR, refG, refB], samples: [] };
                const mR = sR / sN, mG = sG / sN, mB = sB / sN;
                const mLum = 0.299 * mR + 0.587 * mG + 0.114 * mB;
                const refW = mLum < refLum - 6 ? 0.85 : 0.72;
                return {
                  col: [mR * (1 - refW) + refR * refW, mG * (1 - refW) + refG * refW, mB * (1 - refW) + refB * refW],
                  rawMean: [mR, mG, mB],
                  samples,
                };
              };

              const flankSpanW = Math.max(6, Math.floor((tR - tL) * 0.12));
              const fL = isColorBlocked
                ? sampleSideFlank(tL, tL + flankSpanW)
                : sampleSideFlank(tL - Math.max(6, Math.floor(sp * 0.10)), tL);
              const fR = isColorBlocked
                ? sampleSideFlank(tR - flankSpanW, tR)
                : sampleSideFlank(tR, tR + Math.max(6, Math.floor(sp * 0.10)));
              const grainPool = [...fL.samples, ...fR.samples];
              const feather = isColorBlocked ? 2 : Math.max(4, Math.floor((tR - tL) * 0.08));

              for (let cx = Math.max(rx0, tL - (isColorBlocked ? 0 : feather)); cx <= Math.min(rx1, tR + (isColorBlocked ? 0 : feather)); cx++) {
                const o = rowOff + cx * 4;
                if (px[o + 3] < 96) continue;
                const t = (cx - tL) / Math.max(1, tR - tL);
                const tc = Math.max(0, Math.min(1, t));
                const s = tc * tc * (3 - 2 * tc);
                const bR = fL.col[0] * (1 - s) + fR.col[0] * s;
                const bG = fL.col[1] * (1 - s) + fR.col[1] * s;
                const bB = fL.col[2] * (1 - s) + fR.col[2] * s;

                let weave = (((cx * 17 + cy * 31) % 7) - 3) * 0.75;
                if (grainPool.length >= 4) {
                  const gIdx = (cx + cy * 5) % grainPool.length;
                  const gS = grainPool[gIdx];
                  const gRef = gIdx < fL.samples.length ? fL.rawMean : fR.rawMean;
                  weave = (gS[0] - gRef[0] + (gS[1] - gRef[1]) + (gS[2] - gRef[2])) / 3 * 0.55 + weave * 0.4;
                }
                weave = Math.max(-6.5, Math.min(6.5, weave));
                const synR = bR + weave;
                const synG = bG + weave;
                const synB = bB + weave;

                let blend = 1;
                if (!isColorBlocked) {
                  if (cx < tL) blend = 1 - (tL - cx) / (feather + 1);
                  else if (cx > tR) blend = 1 - (cx - tR) / (feather + 1);
                }

                // Keep outer shoulder/sleeve/arm pixels pristine outside front-detail core,
                // except high-chroma chest graphic tips falling inside the feather zone (force blend = 1).
                const baseO = origData[o + 3] >= 120 ? origData : px;
                const boCh = Math.max(baseO[o], baseO[o + 1], baseO[o + 2]) - Math.min(baseO[o], baseO[o + 1], baseO[o + 2]);
                const boDiff = Math.abs(baseO[o] - refR) + Math.abs(baseO[o + 1] - refG) + Math.abs(baseO[o + 2] - refB);
                if (blend < 1 && vRel >= 0.14 && vRel <= 0.60 && boCh > refChroma + 24 && boDiff > 64) {
                  blend = 1;
                }
                px[o] = Math.max(0, Math.min(255, Math.round(baseO[o] * (1 - blend) + synR * blend)));
                px[o + 1] = Math.max(0, Math.min(255, Math.round(baseO[o + 1] * (1 - blend) + synG * blend)));
                px[o + 2] = Math.max(0, Math.min(255, Math.round(baseO[o + 2] * (1 - blend) + synB * blend)));
              }

              // Restore clean outer arms/flanks from origData when outer pixels were dimmed by Pass 1,
              // while inpainting any high-chroma front chest graphic tips extending past tR (e.g. wide chest lettering).
              if (!isColorBlocked) {
                for (let cx = rx0; cx < Math.max(rx0, tL - feather); cx++) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] >= 120) {
                    const or = origData[o], og = origData[o + 1], ob = origData[o + 2];
                    const dRef = Math.abs(or - refR) + Math.abs(og - refG) + Math.abs(ob - refB);
                    const pxChroma = Math.max(or, og, ob) - Math.min(or, og, ob);
                    if (dRef <= 68 && pxChroma <= refChroma + 22) {
                      px[o] = or; px[o + 1] = og; px[o + 2] = ob;
                    } else if (vRel >= 0.14 && vRel <= 0.60 && (pxChroma > refChroma + 22 || dRef > 68)) {
                      const wv = (((cx * 17 + cy * 31) % 7) - 3) * 0.75;
                      px[o] = Math.max(0, Math.min(255, Math.round(fL.col[0] + wv)));
                      px[o + 1] = Math.max(0, Math.min(255, Math.round(fL.col[1] + wv)));
                      px[o + 2] = Math.max(0, Math.min(255, Math.round(fL.col[2] + wv)));
                    }
                  }
                }
                for (let cx = Math.min(rx1, tR + feather) + 1; cx <= rx1; cx++) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] >= 120) {
                    const or = origData[o], og = origData[o + 1], ob = origData[o + 2];
                    const dRef = Math.abs(or - refR) + Math.abs(og - refG) + Math.abs(ob - refB);
                    const pxChroma = Math.max(or, og, ob) - Math.min(or, og, ob);
                    if (dRef <= 68 && pxChroma <= refChroma + 22) {
                      px[o] = or; px[o + 1] = og; px[o + 2] = ob;
                    } else if (vRel >= 0.14 && vRel <= 0.60 && (pxChroma > refChroma + 22 || dRef > 68)) {
                      const wv = (((cx * 17 + cy * 31) % 7) - 3) * 0.75;
                      px[o] = Math.max(0, Math.min(255, Math.round(fR.col[0] + wv)));
                      px[o + 1] = Math.max(0, Math.min(255, Math.round(fR.col[1] + wv)));
                      px[o + 2] = Math.max(0, Math.min(255, Math.round(fR.col[2] + wv)));
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    // Women's clothing rule (strictly skipped for male clothing):
    // Never copy front breast cups, bustier panels, underwire seams, sweetheart dips,
    // or plunge/cleavage shadows onto a synthesized back texture when no real back photo
    // exists — even on patterned garments. Replace the upper-back chest zone with clean,
    // flat matching bodice fabric (matching the back of a real bra band / dress back).
    const isWomenUpperGarment =
      options?.isMale === false &&
      ['dress', 'top', 'jumpsuit', 'swimwear'].includes(profile.rawSlot || '');
    if (isWomenUpperGarment) {
      const px = imgData.data;
      const gText = String(options?.garmentText || profile?.garmentText || '');
      const hasBustFrontKeyword = /\b(?:bustier|bra|bralette|corset|sweetheart|cup(?:s|ped)?|underwire|cleavage|push[\s-]?up|plunge|plunging|boning)\b|מחוך|חזיי?ה|קאפ|מחשוף/iu.test(gText);

      // Find vertical opaque bounds of the garment
      let yOpMin = H;
      let yOpMax = -1;
      for (let cy = 0; cy < H; cy++) {
        const rowOff = cy * W * 4;
        for (let cx = 0; cx < W; cx += 2) {
          if (px[rowOff + cx * 4 + 3] >= 120) {
            if (cy < yOpMin) yOpMin = cy;
            if (cy > yOpMax) yOpMax = cy;
            break;
          }
        }
      }
      const opH = yOpMax - yOpMin + 1;
      if (opH >= 24) {
        // Estimate main chest/upper-bodice color from rows 12%..26% of opaque height
        // (below thin shoulder straps, across the solid bustier cups)
        const uR0 = yOpMin + Math.floor(opH * 0.12);
        const uR1 = yOpMin + Math.floor(opH * 0.26);
        const uRs = [], uGs = [], uBs = [];
        for (let cy = uR0; cy <= uR1; cy += Math.max(1, Math.floor(opH / 80))) {
          const rowOff = cy * W * 4;
          for (let cx = Math.floor(W * 0.18); cx < Math.ceil(W * 0.82); cx += Math.max(1, Math.floor(W / 60))) {
            const o = rowOff + cx * 4;
            if (px[o + 3] >= 200) {
              uRs.push(origData[o]); uGs.push(origData[o + 1]); uBs.push(origData[o + 2]);
            }
          }
        }
        const lR0 = yOpMin + Math.floor(opH * 0.36);
        const lR1 = yOpMin + Math.floor(opH * 0.65);
        const lRs = [], lGs = [], lBs = [];
        for (let cy = lR0; cy <= lR1; cy += Math.max(1, Math.floor(opH / 80))) {
          const rowOff = cy * W * 4;
          for (let cx = Math.floor(W * 0.20); cx < Math.ceil(W * 0.80); cx += Math.max(1, Math.floor(W / 60))) {
            const o = rowOff + cx * 4;
            if (px[o + 3] >= 200) {
              lRs.push(origData[o]); lGs.push(origData[o + 1]); lBs.push(origData[o + 2]);
            }
          }
        }
        if (uRs.length >= 16 && lRs.length >= 16) {
          const med = (arr) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
          const uR = med(uRs), uG = med(uGs), uB = med(uBs);
          const lR = med(lRs), lG = med(lGs), lB = med(lBs);
          let uMad = 0, lMad = 0;
          for (let k = 0; k < uRs.length; k++) uMad += Math.abs(uRs[k] - uR) + Math.abs(uGs[k] - uG) + Math.abs(uBs[k] - uB);
          uMad /= (uRs.length * 3);
          for (let k = 0; k < lRs.length; k++) lMad += Math.abs(lRs[k] - lR) + Math.abs(lGs[k] - lG) + Math.abs(lBs[k] - lB);
          lMad /= (lRs.length * 3);
          const ulDist = Math.hypot(uR - lR, uG - lG, uB - lB);
          const hasContrastingSolidBustPanel = uMad < 22 && (ulDist >= 26 || Math.abs(lMad - uMad) >= 14);

          if (hasBustFrontKeyword || hasContrastingSolidBustPanel) {
            // Trace down from uR1 to locate the exact underbust seam where the solid bustier ends
            let yBustEnd = yOpMin + Math.floor(opH * (profile.rawSlot === 'dress' ? 0.28 : 0.42));
            if (hasContrastingSolidBustPanel) {
              const scanMax = yOpMin + Math.floor(opH * (profile.rawSlot === 'dress' ? 0.40 : 0.55));
              for (let cy = uR1; cy <= scanMax; cy++) {
                const rowOff = cy * W * 4;
                let diffPx = 0, totPx = 0;
                for (let cx = Math.floor(W * 0.20); cx < Math.ceil(W * 0.80); cx += 2) {
                  const o = rowOff + cx * 4;
                  if (px[o + 3] >= 180) {
                    totPx++;
                    const d = Math.hypot(origData[o] - uR, origData[o + 1] - uG, origData[o + 2] - uB);
                    if (d > 38) diffPx++;
                  }
                }
                if (totPx >= 8 && diffPx / totPx >= 0.26) {
                  yBustEnd = Math.max(yOpMin + Math.floor(opH * 0.16), cy - 1);
                  break;
                }
              }
            }
            const featherRows = Math.max(4, Math.min(8, Math.floor(opH * 0.02)));
            for (let cy = yOpMin; cy <= Math.min(yOpMax, yBustEnd + featherRows); cy++) {
              const rowOff = cy * W * 4;
              const fade = cy <= yBustEnd ? 1.0 : Math.max(0, 1 - (cy - yBustEnd) / (featherRows + 1));
              for (let cx = 0; cx < W; cx++) {
                const o = rowOff + cx * 4;
                if (px[o + 3] < 96) continue;
                const wv = (((cx * 13 + cy * 29) % 5) - 2) * 0.85;
                const tR = Math.max(0, Math.min(255, Math.round(uR + wv)));
                const tG = Math.max(0, Math.min(255, Math.round(uG + wv)));
                const tB = Math.max(0, Math.min(255, Math.round(uB + wv)));
                px[o] = Math.round(px[o] * (1 - fade) + tR * fade);
                px[o + 1] = Math.round(px[o + 1] * (1 - fade) + tG * fade);
                px[o + 2] = Math.round(px[o + 2] * (1 - fade) + tB * fade);
              }
            }
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return out;
  } catch {
    ctx.fillStyle = dominantColor;
    ctx.fillRect(0, 0, W, H);
    return out;
  }
}

/**
 * Builds the texture for the BACK sheet of a garment, aligned to the front cut-out:
 *   1. Always uses the front garment canvas aligned 1:1 with uvBack === uvFront,
 *      excluding graphics, prints, pockets, zippers, and fine details while preserving
 *      the front garment's texture, colors, and pattern (stripes, plaid, herringbone).
 *   2. When a consistent back photo exists in the item group, lays the mirrored back
 *      photo on top of the silhouette.
 */
/**
 * Heals narrow enclosed cutout transparency bites on light garment details (e.g. white
 * sleeve stripes or piping that rembg eroded near outer borders) and trims only 1-2px
 * semi-transparent studio background halo (< 215 alpha) on dark garments.
 */
export function healCutoutDetailNotches(rgba, w, h) {
  if (!rgba || w < 8 || h < 8) return rgba;
  const maxGap = Math.max(12, Math.round(h * 0.045));
  const lumArr = new Float32Array(w * h);
  let sumOpaqueLum = 0;
  let cntOpaque = 0;
  for (let p = 0; p < w * h; p++) {
    const o = p * 4;
    const lum = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
    lumArr[p] = lum;
    if (rgba[o + 3] >= 200) {
      sumOpaqueLum += lum;
      cntOpaque++;
    }
  }
  const coreLum = cntOpaque > 0 ? sumOpaqueLum / cntOpaque : 128;

  // Heal narrow vertical detail notches bounded immediately above & below by opaque garment
  const healedAlpha = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) healedAlpha[p] = rgba[p * 4 + 3];
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (rgba[(y * w + x) * 4 + 3] < 190) {
        const y0 = y;
        while (y < h && rgba[(y * w + x) * 4 + 3] < 190) y++;
        const y1 = y - 1;
        const gapLen = y1 - y0 + 1;
        if (
          y0 > 0 &&
          y1 < h - 1 &&
          gapLen <= maxGap &&
          rgba[((y0 - 1) * w + x) * 4 + 3] >= 150 &&
          rgba[((y1 + 1) * w + x) * 4 + 3] >= 150
        ) {
          for (let yy = y0; yy <= y1; yy++) {
            const p = yy * w + x;
            const alp = rgba[p * 4 + 3];
            if (lumArr[p] >= 190 && alp >= 2) {
              healedAlpha[p] = 245;
            }
          }
        }
      } else {
        y++;
      }
    }
  }
  for (let p = 0; p < w * h; p++) {
    rgba[p * 4 + 3] = healedAlpha[p];
  }

  // Also recover narrow enclosed transparent (alpha === 0) top-sleeve stripe slots punched out by
  // background removal when the adjacent sleeve or mirrored opposite sleeve preserves bright stripes.
  const topMargin = Math.max(20, Math.round(h * 0.055));
  const yMirrorWin = Math.max(8, Math.round(h * 0.05));
  const wingLimitL = Math.floor(w * 0.34);
  const wingLimitR = Math.ceil(w * 0.66);
  const findColTop = (x) => {
    for (let y = 0; y < h; y++) {
      if (healedAlpha[y * w + x] >= 150) return y;
    }
    return -1;
  };
  for (let x = 0; x < w; x++) {
    if (x >= wingLimitL && x <= wingLimitR) continue;
    const yt = findColTop(x);
    if (yt < 0) continue;
    let y = yt + 2;
    const scanMax = Math.min(h - 1, yt + topMargin + maxGap);
    while (y < scanMax) {
      if (healedAlpha[y * w + x] < 140) {
        const y0 = y;
        while (y < scanMax && healedAlpha[y * w + x] < 140) y++;
        const y1 = y - 1;
        const gapLen = y1 - y0 + 1;
        let botOpaque = 0;
        for (let k = 1; k <= 14 && y1 + k < h; k++) {
          if (healedAlpha[(y1 + k) * w + x] >= 150) botOpaque++;
        }
        if (y0 - yt >= 2 && y0 - yt <= topMargin && gapLen >= 2 && gapLen <= maxGap && botOpaque >= 10) {
          let sumR = 0, sumG = 0, sumB = 0, cntB = 0;
          const searchCol = (cx) => {
            if (cx < 0 || cx >= w) return;
            const cYt = findColTop(cx);
            if (cYt < 0) return;
            const sy0 = Math.max(cYt + 1, y0 - yMirrorWin);
            const sy1 = Math.min(h - 1, y1 + yMirrorWin);
            for (let sy = sy0; sy <= sy1; sy++) {
              const sp = sy * w + cx;
              if (healedAlpha[sp] >= 180 && lumArr[sp] >= 180 && lumArr[sp] - coreLum >= 60) {
                sumR += rgba[sp * 4];
                sumG += rgba[sp * 4 + 1];
                sumB += rgba[sp * 4 + 2];
                cntB++;
              }
            }
          };
          for (let dx = -16; dx <= 16; dx++) searchCol(x + dx);
          if (cntB === 0) {
            const mx = w - 1 - x;
            for (let dx = -16; dx <= 16; dx++) searchCol(mx + dx);
          }
          if (cntB > 0) {
            const sr = Math.round(sumR / cntB);
            const sg = Math.round(sumG / cntB);
            const sb = Math.round(sumB / cntB);
            for (let yy = y0; yy <= y1; yy++) {
              const p = yy * w + x;
              rgba[p * 4] = sr;
              rgba[p * 4 + 1] = sg;
              rgba[p * 4 + 2] = sb;
              rgba[p * 4 + 3] = 245;
              healedAlpha[p] = 245;
            }
          }
        }
      } else {
        y++;
      }
    }
  }

  // Peel up to 2 passes of bright studio background halo bordering dark garments:
  // both semi-transparent fringe (< 215 alpha) and 1-2px opaque bright neutral studio rims
  // where pixels 4px inward are dark garment cloth (keeps 4px+ white stripes & trims intact).
  if (coreLum < 170) {
    for (let pass = 0; pass < 2; pass++) {
      const toZero = [];
      for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const p = row + x;
          const a = rgba[p * 4 + 3];
          if (a < 20) continue;
          const bgL = x === 0 || rgba[(p - 1) * 4 + 3] < 32;
          const bgR = x === w - 1 || rgba[(p + 1) * 4 + 3] < 32;
          const bgU = y === 0 || rgba[(p - w) * 4 + 3] < 32;
          const bgD = y === h - 1 || rgba[(p + w) * 4 + 3] < 32;
          if (!bgL && !bgR && !bgU && !bgD) continue;

          if (a < 215 && lumArr[p] > coreLum + 55) {
            toZero.push(p * 4 + 3);
            continue;
          }
          if (coreLum < 120) {
            const r = rgba[p * 4], g = rgba[p * 4 + 1], b = rgba[p * 4 + 2];
            const chroma = Math.max(r, g, b) - Math.min(r, g, b);
            if (lumArr[p] >= 145 && lumArr[p] - coreLum >= 80 && chroma <= 28) {
              const inDx = bgL && !bgR ? 4 : (bgR && !bgL ? -4 : 0);
              const inDy = bgU && !bgD ? 4 : (bgD && !bgU ? -4 : 0);
              const ix = Math.max(0, Math.min(w - 1, x + inDx));
              const iy = Math.max(0, Math.min(h - 1, y + inDy));
              const ip = iy * w + ix;
              if (rgba[ip * 4 + 3] >= 180 && lumArr[ip] <= coreLum + 45) {
                toZero.push(p * 4 + 3);
              }
            }
          }
        }
      }
      if (toZero.length === 0) break;
      for (let k = 0; k < toZero.length; k++) rgba[toZero[k]] = 0;
    }
  }
  return rgba;
}

/**
 * Peels 1-5px studio white-blended cutout halos along ANY silhouette boundary
 * (straight, curved armpits, angled sleeves, tapered skirt edges, bottom hems & slits)
 * on both neutral/grey AND chromatic garments (e.g. burgundy -> pink/white rim),
 * while strictly preserving genuine >= 6px white cuffs, sleeve stripes, trims, or collars.
 */
function peelWhiteBlendedSilhouetteHalo(rgba, w, h, coreLum, { maxPasses = 5, alphaFloor = 32, bgAlphaCut = 64 } = {}) {
  if (!rgba || w < 12 || h < 12 || coreLum >= 195) return;
  const maxInwardLum = Math.min(202, coreLum + 48);

  for (let pass = 0; pass < maxPasses; pass++) {
    const toZero = [];
    const deepPass = pass >= 3;
    const minDLum = deepPass ? 30 : 22;
    const minTWhite = deepPass ? 0.30 : 0.20;
    const maxPerp = deepPass ? 32 : 40;

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const p = row + x;
        const alpha = rgba[p * 4 + 3];
        if (alpha < alphaFloor) continue;

        const bgL = x === 0 || rgba[(p - 1) * 4 + 3] < bgAlphaCut;
        const bgR = x === w - 1 || rgba[(p + 1) * 4 + 3] < bgAlphaCut;
        const bgU = y === 0 || rgba[(p - w) * 4 + 3] < bgAlphaCut;
        const bgD = y === h - 1 || rgba[(p + w) * 4 + 3] < bgAlphaCut;
        if (!bgL && !bgR && !bgU && !bgD) continue;

        // Compute 8-neighbor inward normal pointing away from transparent cutout background
        let nx = 0;
        let ny = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const sy = y + dy;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const sx = x + dx;
            const isTrans = sx < 0 || sx >= w || sy < 0 || sy >= h || rgba[(sy * w + sx) * 4 + 3] < bgAlphaCut;
            if (isTrans) {
              nx -= dx;
              ny -= dy;
            }
          }
        }
        const nLen = Math.hypot(nx, ny);
        if (nLen < 1e-4) continue;
        nx /= nLen;
        ny /= nLen;

        // Sample genuine interior cloth 6px inward along the silhouette normal (3x3 opaque patch)
        let inR = 0, inG = 0, inB = 0, inN = 0;
        const sampleDist = pass >= 2 ? 5 : 6;
        const cxIn = Math.max(0, Math.min(w - 1, Math.round(x + nx * sampleDist)));
        const cyIn = Math.max(0, Math.min(h - 1, Math.round(y + ny * sampleDist)));
        for (let oy = -1; oy <= 1; oy++) {
          const iy = cyIn + oy;
          if (iy < 0 || iy >= h) continue;
          const iRow = iy * w;
          for (let ox = -1; ox <= 1; ox++) {
            const ix = cxIn + ox;
            if (ix < 0 || ix >= w) continue;
            const io = (iRow + ix) * 4;
            if (rgba[io + 3] >= 180) {
              inR += rgba[io];
              inG += rgba[io + 1];
              inB += rgba[io + 2];
              inN++;
            }
          }
        }
        if (inN < 2) continue;
        inR /= inN;
        inG /= inN;
        inB /= inN;
        const inLum = 0.299 * inR + 0.587 * inG + 0.114 * inB;
        // Protect genuine thick white cuffs, white stripes, white collars, and white color-blocked panels
        if (inLum > maxInwardLum) continue;

        const r = rgba[p * 4];
        const g = rgba[p * 4 + 1];
        const b = rgba[p * 4 + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const dLum = lum - inLum;
        const isSemi = alpha < 205;
        if (dLum < (isSemi ? 15 : minDLum)) continue;

        // Collinearity check along segment from interior cloth (inR,inG,inB) toward studio white (255,255,255):
        // catches both neutral grey-to-white halos AND chromatic burgundy-to-pink-to-white halos!
        const dr = 255 - inR;
        const dg = 255 - inG;
        const db = 255 - inB;
        const d2 = dr * dr + dg * dg + db * db;
        if (d2 < 900) continue;
        const tWhite = ((r - inR) * dr + (g - inG) * dg + (b - inB) * db) / d2;
        const pr = inR + tWhite * dr;
        const pg = inG + tWhite * dg;
        const pb = inB + tWhite * db;
        const perpDist = Math.hypot(r - pr, g - pg, b - pb);

        if (
          tWhite >= (isSemi ? 0.14 : minTWhite) &&
          tWhite <= 1.18 &&
          perpDist <= (isSemi ? 44 : maxPerp)
        ) {
          toZero.push(p * 4 + 3);
        }
      }
    }
    if (toZero.length === 0) break;
    for (let k = 0; k < toZero.length; k++) rgba[toZero[k]] = 0;
  }
}

/**
 * Strips 1-5px opaque bright studio cutout halos (neutral OR white-blended chromatic rims)
 * along outer borders/slits AND 1-2px white cutout hairline creases on dark non-patterned garments
 * while preserving genuine >= 6px white cuffs, trims, or stripes.
 */
export function stripOpaqueBrightStudioHalos(rgba, w, h, options = {}) {
  if (!rgba || w < 12 || h < 12) return rgba;
  const borderOnly = Boolean(options?.borderOnly);
  const lumSamples = [];
  const stride = Math.max(1, Math.floor(Math.sqrt((w * h) / 3600)));
  for (let y = 0; y < h; y += stride) {
    for (let x = 0; x < w; x += stride) {
      const o = (y * w + x) * 4;
      if (rgba[o + 3] >= 200) {
        lumSamples.push(0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]);
      }
    }
  }
  lumSamples.sort((a, b) => a - b);
  const coreLum = lumSamples.length > 0 ? lumSamples[Math.floor(lumSamples.length * 0.5)] : 128;
  if (coreLum >= 195) return rgba;

  const lumAt = (p) => {
    const o = p * 4;
    return 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
  };

  // 1. Universal 2D inward-normal white-blend silhouette halo peeler (handles curved armpits,
  // diagonal sleeves, hem corners, zipper slits, and chromatic red/burgundy->pink->white rims)
  peelWhiteBlendedSilhouetteHalo(rgba, w, h, coreLum, {
    maxPasses: 5,
    alphaFloor: 32,
    bgAlphaCut: 64,
  });

  if (borderOnly) return rgba;

  // 1b. Clear large neutral pale-grey/white un-matted rembg underarm shadow blobs (`>= 7px` thick
  // in both axes touching a transparent gap in y >= 20%) when garment itself is dark, chromatic, or medium grey.
  if (coreLum <= 188) {
    const blobMinLum = Math.max(176, coreLum + (coreLum >= 145 ? 44 : 58));
    const isNeutralStudio = (p) => {
      const o = p * 4;
      if (rgba[o + 3] < 120) return false;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const ch = Math.max(r, g, b) - Math.min(r, g, b);
      return lum >= blobMinLum && ch <= 24;
    };
    const seen = new Uint8Array(w * h);
    const yBlobMin = Math.floor(h * 0.20);
    const yBlobMax = Math.ceil(h * 0.92);
    for (let y = yBlobMin; y < yBlobMax; y++) {
      for (let x = 1; x < w - 1; x++) {
        const startP = y * w + x;
        if (seen[startP] || !isNeutralStudio(startP)) continue;
        const touchesBg =
          rgba[(startP - 1) * 4 + 3] < 64 ||
          rgba[(startP + 1) * 4 + 3] < 64 ||
          rgba[(startP - w) * 4 + 3] < 64 ||
          rgba[(startP + w) * 4 + 3] < 64;
        const inLowerSideSlitZone =
          y >= Math.floor(h * 0.44) &&
          y <= Math.floor(h * 0.78) &&
          ((x >= Math.floor(w * 0.16) && x <= Math.floor(w * 0.28)) ||
            (x >= Math.ceil(w * 0.72) && x <= Math.floor(w * 0.84)));
        const sO = startP * 4;
        const sLum = 0.299 * rgba[sO] + 0.587 * rgba[sO + 1] + 0.114 * rgba[sO + 2];
        const sCh = Math.max(rgba[sO], rgba[sO + 1], rgba[sO + 2]) - Math.min(rgba[sO], rgba[sO + 1], rgba[sO + 2]);
        const isEnclosedUnderarmWhite =
          !touchesBg &&
          inLowerSideSlitZone &&
          sLum >= 222 &&
          sCh <= 14;
        if (!touchesBg && !isEnclosedUnderarmWhite) continue;
        const comp = [];
        const q = [startP];
        seen[startP] = 1;
        let touchesBgComp = touchesBg;
        let bMinX = x, bMaxX = x, bMinY = y, bMaxY = y;
        let interiorDeepCnt = 0;
        for (let qi = 0; qi < q.length; qi++) {
          const cp = q[qi];
          comp.push(cp);
          const cx = cp % w;
          const cy = (cp - cx) / w;
          if (cx < bMinX) bMinX = cx;
          if (cx > bMaxX) bMaxX = cx;
          if (cy < bMinY) bMinY = cy;
          if (cy > bMaxY) bMaxY = cy;
          if (!touchesBgComp && cx > 0 && cx < w - 1 && cy > 0 && cy < h - 1) {
            if (rgba[(cp - 1) * 4 + 3] < 64 || rgba[(cp + 1) * 4 + 3] < 64 ||
              rgba[(cp - w) * 4 + 3] < 64 || rgba[(cp + w) * 4 + 3] < 64) {
              touchesBgComp = true;
            }
          }
          // Count pixels buffered >= 3px away from non-neutral garment cloth on left/right/up/down
          if (cx >= 3 && cx < w - 3 && cy >= 3 && cy < h - 3 &&
            isNeutralStudio(cp - 3) && isNeutralStudio(cp + 3) &&
            isNeutralStudio(cp - w * 3) && isNeutralStudio(cp + w * 3)) {
            interiorDeepCnt++;
          }
          const nbrs = [
            cx > 0 ? cp - 1 : -1,
            cx + 1 < w ? cp + 1 : -1,
            cy > 0 ? cp - w : -1,
            cy + 1 < h ? cp + w : -1,
          ];
          for (let ni = 0; ni < 4; ni++) {
            const np = nbrs[ni];
            if (np < 0 || seen[np] || !isNeutralStudio(np)) continue;
            const ny = (np / w) | 0;
            if (ny < yBlobMin || ny >= yBlobMax) continue;
            seen[np] = 1;
            q.push(np);
          }
        }
        const bw = bMaxX - bMinX + 1;
        const bh = bMaxY - bMinY + 1;
        // Ribbons/stripes/cuffs are narrow in at least one dimension (interiorDeepCnt ≈ 0);
        // un-matted underarm shadow triangles have genuine >= 7x12 extent and deep interior studio pixels.
        const minW = touchesBgComp ? 7 : 10;
        const minH = touchesBgComp ? 12 : 22;
        const minLen = touchesBgComp ? 90 : 160;
        const minDeep = touchesBgComp ? 8 : 16;
        if (bw >= minW && bh >= minH && comp.length >= minLen && interiorDeepCnt >= minDeep) {
          for (let ci = 0; ci < comp.length; ci++) {
            rgba[comp[ci] * 4 + 3] = 0;
          }
        }
      }
    }
  }

  // 2. Heal narrow 1-2px enclosed bright white hairlines sandwiched inside dark lower cuff/slit regions
  // while strictly preserving genuine 2-4px twin/triple diagonal or upper-arm white garment stripes!
  const darkCap = coreLum + 40;
  const isBrightNeutral = (p) => {
    const o = p * 4;
    if (rgba[o + 3] < 120) return false;
    const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    return lum >= 130 && lum - coreLum >= 65 && chroma <= 28;
  };
  const isDarkOpaque = (p) => rgba[p * 4 + 3] >= 180 && lumAt(p) <= darkCap;

  // Horizontal bright hairlines <= 2px tall only in lower cuff/hem crease zone (y >= 72% height)
  // and NEVER if another bright stripe runs parallel within 3..18px vertically (paired sleeve stripes!).
  for (let x = 0; x < w; x++) {
    for (let y = Math.max(3, Math.floor(h * 0.72)); y < h - 3; y++) {
      if (!isBrightNeutral(y * w + x)) continue;
      let y1 = y;
      while (y1 + 1 < h - 3 && y1 - y < 4 && isBrightNeutral((y1 + 1) * w + x)) y1++;
      const thick = y1 - y + 1;
      if (thick <= 2 && isDarkOpaque((y - 2) * w + x) && isDarkOpaque((y1 + 2) * w + x)) {
        let hasParallelStripe = false;
        for (let dy = 3; dy <= 18; dy++) {
          if ((y - dy >= 0 && isBrightNeutral((y - dy) * w + x)) || (y1 + dy < h && isBrightNeutral((y1 + dy) * w + x))) {
            hasParallelStripe = true;
            break;
          }
        }
        if (!hasParallelStripe) {
          const tO = ((y - 2) * w + x) * 4;
          const bO = ((y1 + 2) * w + x) * 4;
          const mr = Math.round((rgba[tO] + rgba[bO]) * 0.5);
          const mg = Math.round((rgba[tO + 1] + rgba[bO + 1]) * 0.5);
          const mb = Math.round((rgba[tO + 2] + rgba[bO + 2]) * 0.5);
          for (let yy = y; yy <= y1; yy++) {
            const o = (yy * w + x) * 4;
            rgba[o] = mr; rgba[o + 1] = mg; rgba[o + 2] = mb;
          }
        }
      }
      y = y1;
    }
  }

  // Vertical bright hairlines <= 2px wide along sleeve-to-torso slit boundaries (strictly below upper-arm stripe zone y >= 36%)
  for (let y = Math.floor(h * 0.36); y < h; y++) {
    const row = y * w;
    for (let x = 3; x < w - 3; x++) {
      const inSlitZone = (x >= w * 0.16 && x <= w * 0.40) || (x >= w * 0.60 && x <= w * 0.84);
      if (!inSlitZone || !isBrightNeutral(row + x)) continue;
      let x1 = x;
      while (x1 + 1 < w - 3 && x1 - x < 4 && isBrightNeutral(row + x1 + 1)) x1++;
      const thick = x1 - x + 1;
      if (thick <= 2 && isDarkOpaque(row + x - 2) && isDarkOpaque(row + x1 + 2)) {
        let hasParallelStripe = false;
        for (let dx = 3; dx <= 18; dx++) {
          if ((x - dx >= 0 && isBrightNeutral(row + x - dx)) || (x1 + dx < w && isBrightNeutral(row + x1 + dx))) {
            hasParallelStripe = true;
            break;
          }
        }
        if (!hasParallelStripe) {
          const lO = (row + x - 2) * 4;
          const rO = (row + x1 + 2) * 4;
          const mr = Math.round((rgba[lO] + rgba[rO]) * 0.5);
          const mg = Math.round((rgba[lO + 1] + rgba[rO + 1]) * 0.5);
          const mb = Math.round((rgba[lO + 2] + rgba[rO + 2]) * 0.5);
          for (let xx = x; xx <= x1; xx++) {
            const o = (row + xx) * 4;
            rgba[o] = mr; rgba[o + 1] = mg; rgba[o + 2] = mb;
          }
        }
      }
      x = x1;
    }
  }

  return rgba;
}

/**
 * Detects the normalized horizontal centerline (`uCenter`) of a front button placket
 * (single-breasted or double-breasted) inside the isolated garment trunk `[uTrunkL, uTrunkR]`.
 * Immune to diamond brocade, plaid, stripes, dark pockets, and all-over polka dots.
 */
export function detectFrontPlacketCenter(rgba, w, h, uTrunkL = 0.25, uTrunkR = 0.75) {
  if (!rgba || w < 24 || h < 24) return null;
  const xL = Math.max(0, Math.round(uTrunkL * w));
  const xR = Math.min(w - 1, Math.round(uTrunkR * w));
  const trunkW = xR - xL;
  if (trunkW < 18) return null;

  const innerL = xL + Math.floor(trunkW * 0.20);
  const innerR = xR - Math.floor(trunkW * 0.20);
  let yTop = -1;
  let yBot = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let opaque = 0;
    for (let x = innerL; x <= innerR; x += 2) {
      if (rgba[(row + x) * 4 + 3] >= 160) opaque++;
    }
    if (opaque >= Math.max(3, Math.floor((innerR - innerL) * 0.25))) {
      if (yTop < 0) yTop = y;
      yBot = y;
    }
  }
  if (yTop < 0 || yBot - yTop < 24) return null;
  const trunkH = yBot - yTop;

  // Compute robust trunk core color median & 85th-percentile fabric spread
  const rs = [];
  const gs = [];
  const bs = [];
  const sampleStepY = Math.max(1, Math.floor(trunkH / 40));
  const sampleStepX = Math.max(1, Math.floor(trunkW / 32));
  const coreY0 = yTop + Math.floor(trunkH * 0.10);
  const coreY1 = yBot - Math.floor(trunkH * 0.10);
  const coreX0 = xL + Math.floor(trunkW * 0.10);
  const coreX1 = xR - Math.floor(trunkW * 0.10);
  for (let y = coreY0; y <= coreY1; y += sampleStepY) {
    const row = y * w;
    for (let x = coreX0; x <= coreX1; x += sampleStepX) {
      const o = (row + x) * 4;
      if (rgba[o + 3] >= 180) {
        rs.push(rgba[o]);
        gs.push(rgba[o + 1]);
        bs.push(rgba[o + 2]);
      }
    }
  }
  if (rs.length < 24) return null;
  const pickQ = (arr, q) => {
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.max(0, Math.min(s.length - 1, Math.floor((s.length - 1) * q)))];
  };
  const medR = pickQ(rs, 0.50);
  const medG = pickQ(gs, 0.50);
  const medB = pickQ(bs, 0.50);

  const searchY0 = yTop + Math.floor(trunkH * 0.05);
  const searchY1 = yBot - Math.floor(trunkH * 0.06);
  const searchX0 = xL + Math.floor(trunkW * 0.16);
  const searchX1 = xR - Math.floor(trunkW * 0.16);
  const minRunW = Math.max(2, Math.floor(trunkW * 0.012));
  const maxRunW = Math.max(8, Math.ceil(trunkW * 0.15));
  const flankL0 = xL + Math.floor(trunkW * 0.06);
  const flankL1 = xL + Math.floor(trunkW * 0.22);
  const flankR0 = xR - Math.floor(trunkW * 0.22);
  const flankR1 = xR - Math.floor(trunkW * 0.06);

  // Build representative multi-tone cloth palette from clean outer trunk flanks so high-contrast
  // two-tone patterns (diamond brocade, houndstooth, plaid) never inflate button thresholds.
  const flankPalette = [];
  const pStepY = Math.max(2, Math.floor(trunkH / 24));
  const pStepX = Math.max(1, Math.floor(Math.max(1, flankL1 - flankL0) / 4));
  for (let py = searchY0; py <= searchY1; py += pStepY) {
    const pRow = py * w;
    for (let fx = flankL0; fx <= flankL1; fx += pStepX) {
      const o = (pRow + fx) * 4;
      if (rgba[o + 3] >= 180) flankPalette.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
    }
    for (let fx = flankR0; fx <= flankR1; fx += pStepX) {
      const o = (pRow + fx) * 4;
      if (rgba[o + 3] >= 180) flankPalette.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
    }
  }
  // Subsample to <= 64 representative cloth colors & compute nearest-neighbor palette radius
  const compactPalette = [];
  const cpStep = Math.max(1, Math.floor(flankPalette.length / 64));
  for (let k = 0; k < flankPalette.length; k += cpStep) compactPalette.push(flankPalette[k]);
  let p95Nn = 14;
  if (compactPalette.length >= 6) {
    const nnD = [];
    for (let a = 0; a < compactPalette.length; a++) {
      let best = Infinity;
      for (let b = 0; b < compactPalette.length; b++) {
        if (a === b) continue;
        const d = Math.hypot(
          compactPalette[a][0] - compactPalette[b][0],
          compactPalette[a][1] - compactPalette[b][1],
          compactPalette[a][2] - compactPalette[b][2]
        );
        if (d < best) best = d;
      }
      if (Number.isFinite(best)) nnD.push(best);
    }
    if (nnD.length) p95Nn = pickQ(nnD, 0.95);
  }
  const threshMed = 52;
  const threshFlank = Math.max(46, Math.min(84, p95Nn * 2.0 + 34));

  // Collect compact horizontal outlier runs per row & merge into 2D button blobs
  const blobs = [];
  const xLinkTol = Math.max(3, Math.round(trunkW * 0.045));
  for (let y = searchY0; y <= searchY1; y++) {
    const row = y * w;
    // Combine per-row flank samples (rejects horizontal stripes) with trunk cloth palette
    const rowFlank = compactPalette.slice();
    const fStep = Math.max(1, Math.floor((flankL1 - flankL0) / 6));
    for (let fx = flankL0; fx <= flankL1; fx += fStep) {
      const o = (row + fx) * 4;
      if (rgba[o + 3] >= 180) rowFlank.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
    }
    for (let fx = flankR0; fx <= flankR1; fx += fStep) {
      const o = (row + fx) * 4;
      if (rgba[o + 3] >= 180) rowFlank.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
    }
    if (rowFlank.length < 4) continue;

    const isOutlierPx = (x) => {
      const o = (row + x) * 4;
      if (rgba[o + 3] < 160) return false;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      const dMed = Math.hypot(r - medR, g - medG, b - medB);
      if (dMed <= threshMed) return false;
      let minFlank = Infinity;
      for (let k = 0; k < rowFlank.length; k++) {
        const d = Math.hypot(r - rowFlank[k][0], g - rowFlank[k][1], b - rowFlank[k][2]);
        if (d < minFlank) minFlank = d;
      }
      return minFlank > threshFlank;
    };

    let x = searchX0;
    while (x <= searchX1) {
      if (!isOutlierPx(x)) {
        x++;
        continue;
      }
      const r0 = x;
      while (x <= searchX1 && isOutlierPx(x)) x++;
      const r1 = x - 1;
      const runW = r1 - r0 + 1;
      if (runW < minRunW || runW > maxRunW) continue;

      // Require normal opaque trunk fabric immediately left & right (exclude neckline/cutout edges)
      const checkL = Math.max(xL + 1, r0 - 3);
      const checkR = Math.min(xR - 1, r1 + 3);
      if (
        rgba[(row + checkL) * 4 + 3] < 160 ||
        rgba[(row + checkR) * 4 + 3] < 160 ||
        isOutlierPx(checkL) ||
        isOutlierPx(checkR)
      ) {
        continue;
      }

      let sR = 0, sG = 0, sB = 0;
      for (let rx = r0; rx <= r1; rx++) {
        const o = (row + rx) * 4;
        sR += rgba[o]; sG += rgba[o + 1]; sB += rgba[o + 2];
      }
      const cx = (r0 + r1) * 0.5;
      let attached = null;
      for (let bi = blobs.length - 1; bi >= 0; bi--) {
        const bl = blobs[bi];
        if (y - bl.maxY > 2) break;
        if (Math.abs(bl.cx - cx) <= xLinkTol) {
          attached = bl;
          break;
        }
      }
      if (attached) {
        attached.minX = Math.min(attached.minX, r0);
        attached.maxX = Math.max(attached.maxX, r1);
        attached.maxY = y;
        attached.sumX += cx * runW;
        attached.sumY += y * runW;
        attached.sumR += sR;
        attached.sumG += sG;
        attached.sumB += sB;
        attached.n += runW;
        attached.cx = attached.sumX / attached.n;
        attached.cy = attached.sumY / attached.n;
      } else {
        blobs.push({
          minX: r0,
          maxX: r1,
          minY: y,
          maxY: y,
          sumX: cx * runW,
          sumY: y * runW,
          sumR: sR,
          sumG: sG,
          sumB: sB,
          n: runW,
          cx,
          cy: y,
        });
      }
    }
  }

  // Filter for button-shaped compact blobs
  const minBtnH = Math.max(2, Math.floor(trunkH * 0.008));
  const maxBtnH = Math.max(10, Math.ceil(trunkH * 0.090));
  const buttons = blobs
    .map((b) => {
      const bw = b.maxX - b.minX + 1;
      const bh = b.maxY - b.minY + 1;
      return {
        cx: b.cx,
        cy: b.cy,
        bw,
        bh,
        r: b.sumR / b.n,
        g: b.sumG / b.n,
        b: b.sumB / b.n,
      };
    })
    .filter((b) => {
      if (b.bh < minBtnH || b.bh > maxBtnH) return false;
      const ar = b.bw / Math.max(1, b.bh);
      return ar >= 0.35 && ar <= 2.85;
    });

  if (buttons.length < 2) return null;

  const colTol = Math.max(4, trunkW * 0.048);
  const minVertGap = Math.max(4, trunkH * 0.025);
  const midTrunkX = (xL + xR) * 0.5;
  const candidateCols = [];

  for (let i = 0; i < buttons.length; i++) {
    const seed = buttons[i];
    const members = buttons
      .filter(
        (b) =>
          Math.abs(b.cx - seed.cx) <= colTol &&
          Math.hypot(b.r - seed.r, b.g - seed.g, b.b - seed.b) <= 78
      )
      .sort((a, b) => a.cy - b.cy);

    // Count vertically distinct buttons along this column
    const distinct = [];
    for (const m of members) {
      if (!distinct.length || m.cy - distinct[distinct.length - 1].cy >= minVertGap) {
        distinct.push(m);
      }
    }
    const minCount = trunkH / Math.max(1, trunkW) < 1.35 ? 2 : 3;
    if (distinct.length < minCount) continue;
    const vSpan = distinct[distinct.length - 1].cy - distinct[0].cy;
    if (vSpan < trunkH * 0.16) continue;
    const xsSorted = distinct.map((m) => m.cx).sort((a, b) => a - b);
    const medX = xsSorted[Math.floor(xsSorted.length / 2)];
    candidateCols.push({
      medX,
      count: distinct.length,
      vSpan,
      distMid: Math.abs(medX - midTrunkX),
      members: distinct,
    });
  }

  if (!candidateCols.length) return null;
  candidateCols.sort((a, b) => b.count - a.count || b.vSpan - a.vSpan || a.distMid - b.distMid);

  // Merge overlapping columns into disjoint vertical button lines
  const distinctCols = [];
  for (const col of candidateCols) {
    if (distinctCols.every((c) => Math.abs(c.medX - col.medX) > colTol * 2.0)) {
      distinctCols.push(col);
    }
  }

  // Polka-dot / all-over stud guard: 3+ distinct vertical columns means repeating motif, not a placket
  if (distinctCols.length >= 3) return null;

  // Double-breasted guard: two symmetric parallel button columns -> center is their midpoint
  if (distinctCols.length === 2) {
    const [c0, c1] = distinctCols;
    const sep = Math.abs(c0.medX - c1.medX);
    if (
      c0.count >= 2 &&
      c1.count >= 2 &&
      Math.abs(c0.count - c1.count) <= 1 &&
      sep >= trunkW * 0.12 &&
      sep <= trunkW * 0.52
    ) {
      const midDb = (c0.medX + c1.medX) * 0.5;
      if (midDb >= xL + trunkW * 0.22 && midDb <= xR - trunkW * 0.22) {
        return { uCenter: midDb / w, count: c0.count + c1.count, doubleBreasted: true };
      }
    }
  }

  const best = distinctCols[0];
  if (
    best.medX < xL + trunkW * 0.22 ||
    best.medX > xR - trunkW * 0.22 ||
    best.distMid > trunkW * 0.14
  ) {
    return null;
  }
  return { uCenter: best.medX / w, count: best.count, doubleBreasted: false };
}

/**
 * Extracts a clean, seamless, illumination-leveled repeating fabric swatch directly from
 * the garment's interior trunk cloth (strictly excluding buttons, chest pockets, cuffs,
 * sleeves, and outer cutout borders) for isotropic 3D sleeve and side-flank tiling.
 * Pure pixel-buffer function (no DOM) so it can be unit-tested directly in Node/Jest.
 */
export function extractSeamlessFabricTile(rgba, w, h, { topUvLayout = null, dominantColor = '#CBD5E1' } = {}) {
  if (!rgba || w < 24 || h < 24) return null;

  const uL = Number.isFinite(topUvLayout?.uTorsoL) ? topUvLayout.uTorsoL : 0.24;
  const uR = Number.isFinite(topUvLayout?.uTorsoR) ? topUvLayout.uTorsoR : 0.76;
  const uCenter = Number.isFinite(topUvLayout?.uTorsoCenter) ? topUvLayout.uTorsoCenter : (uL + uR) * 0.5;
  const xL = Math.max(0, Math.round(uL * w));
  const xR = Math.min(w - 1, Math.round(uR * w));
  const trunkW = Math.max(16, xR - xL);
  const xCenter = Math.round(uCenter * w);

  // Measure global core trunk median color & upper-vs-lower uniformity
  const coreR = [];
  const coreG = [];
  const coreB = [];
  const upperR = [], upperG = [], upperB = [];
  const lowerR = [], lowerG = [], lowerB = [];
  const yScan0 = Math.floor(h * 0.18);
  const yScan1 = Math.ceil(h * 0.86);
  const sStepY = Math.max(1, Math.floor((yScan1 - yScan0) / 36));
  const sStepX = Math.max(1, Math.floor(trunkW / 32));
  const placketPad = Math.max(4, Math.round(trunkW * 0.11));
  const edgePad = Math.max(4, Math.round(trunkW * 0.08));

  for (let y = yScan0; y < yScan1; y += sStepY) {
    const row = y * w;
    for (let x = xL + edgePad; x <= xR - edgePad; x += sStepX) {
      if (Math.abs(x - xCenter) < placketPad && trunkW >= 48) continue;
      const o = (row + x) * 4;
      if (rgba[o + 3] < 200) continue;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      coreR.push(r); coreG.push(g); coreB.push(b);
      if (y < h * 0.48) {
        upperR.push(r); upperG.push(g); upperB.push(b);
      } else if (y > h * 0.54) {
        lowerR.push(r); lowerG.push(g); lowerB.push(b);
      }
    }
  }
  if (coreR.length < 16) return null;

  const pickQ = (arr, q) => {
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.max(0, Math.min(s.length - 1, Math.floor((s.length - 1) * q)))];
  };
  const coreLums = coreR.map((r, i) => 0.299 * r + 0.587 * coreG[i] + 0.114 * coreB[i]);
  const p05Lum = pickQ(coreLums, 0.05);
  const p10Lum = pickQ(coreLums, 0.10);
  const p90Lum = pickQ(coreLums, 0.90);
  const p95Lum = pickQ(coreLums, 0.95);

  // Use trimmed global MEAN (10th..90th luminance) rather than raw median so two-tone
  // patterned weaves (e.g. dark navy base + light-blue diamonds) never reward a dark pocket
  // window for pulling the patch mean down toward the dark background median!
  let trimR = 0, trimG = 0, trimB = 0, trimLumSum = 0, trimN = 0;
  for (let i = 0; i < coreR.length; i++) {
    const lum = coreLums[i];
    if (lum >= p10Lum && lum <= p90Lum) {
      trimR += coreR[i];
      trimG += coreG[i];
      trimB += coreB[i];
      trimLumSum += lum;
      trimN++;
    }
  }
  const refR = trimN > 0 ? trimR / trimN : pickQ(coreR, 0.50);
  const refG = trimN > 0 ? trimG / trimN : pickQ(coreG, 0.50);
  const refB = trimN > 0 ? trimB / trimN : pickQ(coreB, 0.50);
  const refLum = trimN > 0 ? trimLumSum / trimN : (0.299 * refR + 0.587 * refG + 0.114 * refB);
  const darkOutlierLum = Math.max(p05Lum - 8, refLum >= 36 ? refLum * 0.45 : -1);
  const brightOutlierLum = p95Lum + 18;
  // Also measure color-distance spread so iso-luminant colored piping/logos (e.g. red V-chevron
  // piping on charcoal grey) are rejected from clean fabric swatch candidates!
  const coreColorDists = coreR.map((r, i) => Math.hypot(r - refR, coreG[i] - refG, coreB[i] - refB));
  const p92ColorDist = pickQ(coreColorDists, 0.92);
  const colorOutlierDist = Math.max(54, p92ColorDist * 1.25 + 16);

  // Measure fraction of trunk pixels close to the trimmed global cloth color, separately for upper
  // and lower torso halves: localized chest-logo tees have clean solid cloth across the lower half,
  // whereas all-over printed garments (e.g. graffiti/floral/camo hoodies on a dark base) have
  // widespread non-base print across BOTH upper and lower torso halves!
  let cleanClothCnt = 0;
  let upperContrastCnt = 0, upperTotalCnt = 0;
  let lowerContrastCnt = 0, lowerTotalCnt = 0;
  for (let i = 0; i < coreColorDists.length; i++) {
    if (coreColorDists[i] <= 28) cleanClothCnt++;
  }
  for (let i = 0; i < upperR.length; i++) {
    upperTotalCnt++;
    if (Math.hypot(upperR[i] - refR, upperG[i] - refG, upperB[i] - refB) > 28) upperContrastCnt++;
  }
  for (let i = 0; i < lowerR.length; i++) {
    lowerTotalCnt++;
    if (Math.hypot(lowerR[i] - refR, lowerG[i] - refG, lowerB[i] - refB) > 28) lowerContrastCnt++;
  }
  const isAllOverPrint =
    upperTotalCnt >= 8 &&
    lowerTotalCnt >= 8 &&
    upperContrastCnt / upperTotalCnt >= 0.20 &&
    lowerContrastCnt / lowerTotalCnt >= 0.20;
  const isSolidBaseGarment =
    !isAllOverPrint &&
    coreColorDists.length > 0 &&
    cleanClothCnt / coreColorDists.length >= 0.52;
  const effColorOutlierDist = isSolidBaseGarment ? Math.min(colorOutlierDist, 32) : colorOutlierDist;

  let hasUniformFabric = true;
  if (upperR.length >= 8 && lowerR.length >= 8) {
    const dUL = Math.hypot(
      pickQ(upperR, 0.50) - pickQ(lowerR, 0.50),
      pickQ(upperG, 0.50) - pickQ(lowerG, 0.50),
      pickQ(upperB, 0.50) - pickQ(lowerB, 0.50)
    );
    hasUniformFabric = dUL < 68;
  }

  // Generate clean interior candidate windows on left & right of center (plus narrower outer flanks
  // and lower torso rows above the hem on wide-chest graphic tees so we always find a clean base cloth swatch).
  const rawW = isSolidBaseGarment
    ? Math.max(20, Math.min(96, Math.floor(trunkW * 0.24)))
    : Math.max(36, Math.min(128, Math.floor(trunkW * (isAllOverPrint ? 0.40 : 0.34))));
  const rawH = isSolidBaseGarment
    ? Math.max(20, Math.min(96, Math.floor(h * 0.18)))
    : Math.max(36, Math.min(144, Math.floor(h * (isAllOverPrint ? 0.32 : 0.26))));
  const leftZone0 = xL + edgePad;
  const leftZone1 = Math.max(leftZone0, xCenter - placketPad - rawW);
  const rightZone0 = Math.min(xR - edgePad - rawW, xCenter + placketPad);
  const rightZone1 = xR - edgePad - rawW;

  const candXs = [];
  const pushZoneXs = (z0, z1) => {
    if (z1 < z0) return;
    candXs.push(z0);
    if (z1 > z0 + 6) {
      candXs.push(Math.round((z0 + z1) * 0.5));
      candXs.push(z1);
    }
  };
  pushZoneXs(leftZone0, leftZone1);
  pushZoneXs(rightZone0, rightZone1);
  if (isSolidBaseGarment) {
    const flankLeft = Math.max(xL + 2, xCenter - Math.floor(trunkW * 0.42));
    const flankRight = Math.min(xR - rawW - 2, xCenter + Math.floor(trunkW * 0.42) - rawW);
    if (flankLeft + rawW <= xR - 2) candXs.push(flankLeft);
    if (flankRight >= xL + 2) candXs.push(flankRight);
  }
  // Fallback for very narrow cutouts where half-trunk < rawW
  if (!candXs.length) {
    const fX0 = Math.max(0, Math.min(w - rawW, xL + Math.floor((trunkW - rawW) * 0.5)));
    candXs.push(fX0);
  }

  const candYs = [];
  const yStartC = Math.max(0, Math.floor(h * 0.16));
  const yEndC = Math.max(yStartC, Math.min(h - rawH, Math.floor(h * (isSolidBaseGarment ? 0.92 : 0.86)) - rawH));
  const nYSteps = isSolidBaseGarment ? 9 : 6;
  for (let k = 0; k <= nYSteps; k++) {
    candYs.push(Math.round(yStartC + (k / nYSteps) * Math.max(0, yEndC - yStartC)));
  }

  let bestPatch = null;
  let bestScore = Infinity;

  for (const cy of candYs) {
    for (const cx of candXs) {
      if (cx < 0 || cy < 0 || cx + rawW > w || cy + rawH > h) continue;
      let opaqueCnt = 0;
      let totalCnt = 0;
      let outlierCnt = 0;
      let sumR = 0, sumG = 0, sumB = 0;
      let lLum = 0, rLum = 0, tLum = 0, bLum = 0;
      let lN = 0, rN = 0, tN = 0, bN = 0;
      let detailSum = 0, detailN = 0;
      const blkLum = new Float32Array(9);
      const blkCnt = new Int32Array(9);
      const halfW = rawW * 0.5;
      const halfH = rawH * 0.5;
      const step = rawW >= 64 ? 2 : 1;

      for (let py = 0; py < rawH; py += step) {
        const row = (cy + py) * w;
        const by = Math.min(2, Math.floor((py * 3) / rawH));
        for (let px = 0; px < rawW; px += step) {
          totalCnt++;
          const o = (row + cx + px) * 4;
          if (rgba[o + 3] < 210) continue;
          opaqueCnt++;
          const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
          sumR += r; sumG += g; sumB += b;
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const colorDist = Math.hypot(r - refR, g - refG, b - refB);
          if (lum < darkOutlierLum || lum > brightOutlierLum || colorDist > effColorOutlierDist) outlierCnt++;
          const bx = Math.min(2, Math.floor((px * 3) / rawW));
          const bIdx = by * 3 + bx;
          blkLum[bIdx] += lum;
          blkCnt[bIdx]++;
          if (px < halfW) { lLum += lum; lN++; } else { rLum += lum; rN++; }
          if (py < halfH) { tLum += lum; tN++; } else { bLum += lum; bN++; }
          if (px >= step) {
            const po = (row + cx + px - step) * 4;
            if (rgba[po + 3] >= 210) {
              const pLum = 0.299 * rgba[po] + 0.587 * rgba[po + 1] + 0.114 * rgba[po + 2];
              detailSum += Math.abs(lum - pLum);
              detailN++;
            }
          }
        }
      }
      if (totalCnt === 0 || opaqueCnt / totalCnt < 0.98) continue;

      const outlierFrac = outlierCnt / opaqueCnt;
      const mR = sumR / opaqueCnt;
      const mG = sumG / opaqueCnt;
      const mB = sumB / opaqueCnt;
      const meanShift = Math.hypot(mR - refR, mG - refG, mB - refB);
      const gradDrift =
        (lN && rN ? Math.abs(lLum / lN - rLum / rN) : 0) +
        (tN && bN ? Math.abs(tLum / tN - bLum / bN) : 0);
      const detailEnergy = detailN > 0 ? detailSum / detailN : 0;

      // 3x3 sub-block spatial homogeneity check: catches localized dark chest pockets, logos,
      // hangtags, and button overlaps that drop/spike one sub-block vs repeating cloth weave!
      let minBlkLum = Infinity;
      let maxBlkLum = -Infinity;
      for (let bi = 0; bi < 9; bi++) {
        if (blkCnt[bi] > 0) {
          const bl = blkLum[bi] / blkCnt[bi];
          if (bl < minBlkLum) minBlkLum = bl;
          if (bl > maxBlkLum) maxBlkLum = bl;
        }
      }
      const subBlockRange = Number.isFinite(minBlkLum) && Number.isFinite(maxBlkLum)
        ? (maxBlkLum - minBlkLum)
        : 0;
      // Gently prefer mid/lower trunk windows over upper-chest pocket/graphic zone when equally clean
      const upperChestBias = cy < h * (isSolidBaseGarment ? 0.52 : 0.34) ? 8.0 : 0.0;

      // Strongly penalize any patch touching buttons, dark chest pockets, logos, chest prints, or harsh shadows
      const detailTerm = isSolidBaseGarment ? detailEnergy * 1.5 : -Math.min(22, detailEnergy) * 0.22;
      const score =
        outlierFrac * 600 +
        subBlockRange * 3.5 +
        meanShift * 1.4 +
        gradDrift * 0.9 +
        upperChestBias +
        detailTerm;
      if (score < bestScore) {
        bestScore = score;
        bestPatch = { cx, cy, rawW, rawH, detailEnergy };
      }
    }
  }

  if (!bestPatch) return null;

  // Copy raw patch RGB into Float32 buffers for illumination leveling
  const { cx: pX0, cy: pY0, rawW: pw, rawH: ph } = bestPatch;
  const nPx = pw * ph;
  const bufR = new Float32Array(nPx);
  const bufG = new Float32Array(nPx);
  const bufB = new Float32Array(nPx);
  let sumMR = 0, sumMG = 0, sumMB = 0;
  for (let y = 0; y < ph; y++) {
    const srcRow = (pY0 + y) * w;
    const dstRow = y * pw;
    for (let x = 0; x < pw; x++) {
      const o = (srcRow + pX0 + x) * 4;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      bufR[dstRow + x] = r;
      bufG[dstRow + x] = g;
      bufB[dstRow + x] = b;
      sumMR += r; sumMG += g; sumMB += b;
    }
  }
  const meanR = sumMR / nPx;
  const meanG = sumMG / nPx;
  const meanB = sumMB / nPx;

  // Separable low-frequency box blur to remove broad studio flash/fold gradients while keeping crisp weave/brocade
  const blurRad = Math.max(5, Math.min(22, Math.floor(Math.min(pw, ph) * 0.20)));
  const boxBlur = (src) => {
    const tmp = new Float32Array(nPx);
    const out = new Float32Array(nPx);
    for (let y = 0; y < ph; y++) {
      const row = y * pw;
      let acc = 0;
      const win = blurRad * 2 + 1;
      for (let k = -blurRad; k <= blurRad; k++) {
        acc += src[row + Math.max(0, Math.min(pw - 1, k))];
      }
      for (let x = 0; x < pw; x++) {
        tmp[row + x] = acc / win;
        const xRem = Math.max(0, Math.min(pw - 1, x - blurRad));
        const xAdd = Math.max(0, Math.min(pw - 1, x + blurRad + 1));
        acc += src[row + xAdd] - src[row + xRem];
      }
    }
    for (let x = 0; x < pw; x++) {
      let acc = 0;
      const win = blurRad * 2 + 1;
      for (let k = -blurRad; k <= blurRad; k++) {
        acc += tmp[Math.max(0, Math.min(ph - 1, k)) * pw + x];
      }
      for (let y = 0; y < ph; y++) {
        out[y * pw + x] = acc / win;
        const yRem = Math.max(0, Math.min(ph - 1, y - blurRad));
        const yAdd = Math.max(0, Math.min(ph - 1, y + blurRad + 1));
        acc += tmp[yAdd * pw + x] - tmp[yRem * pw + x];
      }
    }
    return out;
  };

  const lfR = boxBlur(bufR);
  const lfG = boxBlur(bufG);
  const lfB = boxBlur(bufB);
  const levelStrength = isAllOverPrint ? 0.30 : 0.72;
  for (let i = 0; i < nPx; i++) {
    bufR[i] = Math.max(0, Math.min(255, bufR[i] - levelStrength * (lfR[i] - meanR)));
    bufG[i] = Math.max(0, Math.min(255, bufG[i] - levelStrength * (lfG[i] - meanG)));
    bufB[i] = Math.max(0, Math.min(255, bufB[i] - levelStrength * (lfB[i] - meanB)));
  }

  // Detect dominant repeating period via fast SAD autocorrelation so diamond/plaid/stripe tiles wrap in-phase
  const minLagX = Math.max(12, Math.floor(pw * 0.42));
  const maxLagX = Math.max(minLagX, Math.floor(pw * 0.80));
  let bestDx = maxLagX;
  let bestSadX = Infinity;
  const stepYAuto = Math.max(1, Math.floor(ph / 28));
  for (let dx = minLagX; dx <= maxLagX; dx++) {
    const ov = pw - dx;
    if (ov < 4) continue;
    let sad = 0;
    let cnt = 0;
    for (let y = 0; y < ph; y += stepYAuto) {
      const row = y * pw;
      for (let x = 0; x < ov; x++) {
        const a = row + x;
        const b = row + x + dx;
        sad += Math.abs(bufR[a] - bufR[b]) + Math.abs(bufG[a] - bufG[b]) + Math.abs(bufB[a] - bufB[b]);
        cnt++;
      }
    }
    const avgSad = cnt > 0 ? sad / cnt : Infinity;
    if (avgSad < bestSadX) {
      bestSadX = avgSad;
      bestDx = dx;
    }
  }

  const minLagY = Math.max(12, Math.floor(ph * 0.42));
  const maxLagY = Math.max(minLagY, Math.floor(ph * 0.80));
  let bestDy = maxLagY;
  let bestSadY = Infinity;
  const stepXAuto = Math.max(1, Math.floor(pw / 28));
  for (let dy = minLagY; dy <= maxLagY; dy++) {
    const ov = ph - dy;
    if (ov < 4) continue;
    let sad = 0;
    let cnt = 0;
    for (let y = 0; y < ov; y++) {
      const rowA = y * pw;
      const rowB = (y + dy) * pw;
      for (let x = 0; x < pw; x += stepXAuto) {
        sad += Math.abs(bufR[rowA + x] - bufR[rowB + x]) + Math.abs(bufG[rowA + x] - bufG[rowB + x]) + Math.abs(bufB[rowA + x] - bufB[rowB + x]);
        cnt++;
      }
    }
    const avgSad = cnt > 0 ? sad / cnt : Infinity;
    if (avgSad < bestSadY) {
      bestSadY = avgSad;
      bestDy = dy;
    }
  }

  const tileW = Math.max(12, bestDx);
  const tileH = Math.max(12, bestDy);
  const ovX = Math.max(1, Math.min(pw - tileW, Math.max(4, Math.round(tileW * 0.22))));
  const ovY = Math.max(1, Math.min(ph - tileH, Math.max(4, Math.round(tileH * 0.22))));

  // Horizontal toroidal cross-fade wrap
  const hR = new Float32Array(tileW * ph);
  const hG = new Float32Array(tileW * ph);
  const hB = new Float32Array(tileW * ph);
  for (let y = 0; y < ph; y++) {
    const srcRow = y * pw;
    const dstRow = y * tileW;
    for (let x = 0; x < tileW; x++) {
      if (x < ovX && tileW + x < pw) {
        const t = x / ovX;
        const s = t * t * (3 - 2 * t);
        const a = srcRow + x;
        const b = srcRow + tileW + x;
        hR[dstRow + x] = bufR[b] * (1 - s) + bufR[a] * s;
        hG[dstRow + x] = bufG[b] * (1 - s) + bufG[a] * s;
        hB[dstRow + x] = bufB[b] * (1 - s) + bufB[a] * s;
      } else {
        hR[dstRow + x] = bufR[srcRow + x];
        hG[dstRow + x] = bufG[srcRow + x];
        hB[dstRow + x] = bufB[srcRow + x];
      }
    }
  }

  // Vertical toroidal cross-fade wrap -> final seamless RGBA tile buffer
  const tileRgba = new Uint8ClampedArray(tileW * tileH * 4);
  let varSum = 0;
  for (let y = 0; y < tileH; y++) {
    const rowA = y * tileW;
    const rowB = (tileH + y) * tileW;
    const useBlendY = y < ovY && tileH + y < ph;
    const ty = useBlendY ? y / ovY : 1;
    const sy = ty * ty * (3 - 2 * ty);
    for (let x = 0; x < tileW; x++) {
      const r = useBlendY ? hR[rowB + x] * (1 - sy) + hR[rowA + x] * sy : hR[rowA + x];
      const g = useBlendY ? hG[rowB + x] * (1 - sy) + hG[rowA + x] * sy : hG[rowA + x];
      const b = useBlendY ? hB[rowB + x] * (1 - sy) + hB[rowA + x] * sy : hB[rowA + x];
      const o = (rowA + x) * 4;
      tileRgba[o] = Math.max(0, Math.min(255, Math.round(r)));
      tileRgba[o + 1] = Math.max(0, Math.min(255, Math.round(g)));
      tileRgba[o + 2] = Math.max(0, Math.min(255, Math.round(b)));
      tileRgba[o + 3] = 255;
      varSum += Math.hypot(r - meanR, g - meanG, b - meanB);
    }
  }

  const avgDeviation = varSum / (tileW * tileH);
  const isPatterned = avgDeviation >= 14 || bestPatch.detailEnergy >= 7.5;

  return {
    data: tileRgba,
    width: tileW,
    height: tileH,
    tileU: tileW / w,
    tileV: tileH / h,
    hasUniformFabric,
    isPatterned,
    meanRgb: [Math.round(meanR), Math.round(meanG), Math.round(meanB)],
    dominantColor,
  };
}

/**
 * Extracts outer hood fabric RGB and inner hood lining bounds/contrast from a garment cutout RGBA buffer.
 * Powers `buildHoodTexture` and unit tests so two-tone hoodies (e.g. navy outer hood + striped inner lining)
 * render both surfaces faithfully without gray torso bleed.
 */
export function extractHoodBandColorsFromRgba(rgba, w, h, topUvLayout = null) {
  if (!rgba || w < 16 || h < 16) return null;

  const hMinX = new Int32Array(h).fill(-1);
  const hMaxX = new Int32Array(h).fill(-1);
  let yHoodTop = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let mn = -1;
    let mx = -1;
    let cnt = 0;
    for (let x = 0; x < w; x++) {
      if (rgba[(row + x) * 4 + 3] >= 150) {
        if (mn < 0) mn = x;
        mx = x;
        cnt++;
      }
    }
    if (cnt >= 4 && mn >= 0) {
      hMinX[y] = mn;
      hMaxX[y] = mx;
      if (yHoodTop < 0) yHoodTop = y;
    }
  }
  if (yHoodTop < 0) return null;

  const vHoodTop = Number.isFinite(topUvLayout?.vHoodCollarTop) ? topUvLayout.vHoodCollarTop : 0.70;
  const yHoodBot = Math.min(h - 1, Math.max(yHoodTop + 16, Math.round((1.0 - vHoodTop) * h)));
  const hoodH = Math.max(12, yHoodBot - yHoodTop);

  const pctNum = (arr, q = 0.5) => {
    if (!arr.length) return 128;
    const s = arr.slice().sort((a, b) => a - b);
    const idx = Math.max(0, Math.min(s.length - 1, Math.floor((s.length - 1) * q)));
    return s[idx];
  };
  const medNum = (arr) => pctNum(arr, 0.5);
  const stdLumOf = (rArr, gArr, bArr) => {
    const n = rArr.length;
    if (n < 4) return 0;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += 0.299 * rArr[i] + 0.587 * gArr[i] + 0.114 * bArr[i];
    const mean = sum / n;
    let vSum = 0;
    for (let i = 0; i < n; i++) {
      const d = 0.299 * rArr[i] + 0.587 * gArr[i] + 0.114 * bArr[i] - mean;
      vSum += d * d;
    }
    return Math.sqrt(vSum / n);
  };

  // Sample outer hood crown + outer lateral hood wall flanks separately so open-folded striped
  // crown linings on two-tone hoodies never wash out solid dark outer hood walls, while also
  // capturing the unshadowed 68th-percentile tone to defeat flat-lay fold shadows on same-fabric hoodies.
  const crR = [];
  const crG = [];
  const crB = [];
  const flR = [];
  const flG = [];
  const flB = [];
  const yCrown0 = Math.min(yHoodBot, yHoodTop + Math.floor(hoodH * 0.06));
  const yCrown1 = Math.min(yHoodBot, yHoodTop + Math.floor(hoodH * 0.36));
  const yFlank1 = Math.min(yHoodBot, yHoodTop + Math.floor(hoodH * 0.85));

  for (let y = yCrown0; y <= yFlank1; y++) {
    const mn = hMinX[y];
    const mx = hMaxX[y];
    if (mn < 0 || mx <= mn + 4) continue;
    const span = mx - mn;
    const row = y * w;
    if (y <= yCrown1) {
      for (let x = mn + Math.floor(span * 0.14); x <= mx - Math.floor(span * 0.14); x += 2) {
        const o = (row + x) * 4;
        if (rgba[o + 3] >= 175) {
          crR.push(rgba[o]);
          crG.push(rgba[o + 1]);
          crB.push(rgba[o + 2]);
        }
      }
    } else {
      const leftEnd = mn + Math.floor(span * 0.20);
      const rightStart = mx - Math.floor(span * 0.20);
      for (let x = mn + 2; x <= leftEnd; x += 2) {
        const o = (row + x) * 4;
        if (rgba[o + 3] >= 175) {
          flR.push(rgba[o]);
          flG.push(rgba[o + 1]);
          flB.push(rgba[o + 2]);
        }
      }
      for (let x = rightStart; x <= mx - 2; x += 2) {
        const o = (row + x) * 4;
        if (rgba[o + 3] >= 175) {
          flR.push(rgba[o]);
          flG.push(rgba[o + 1]);
          flB.push(rgba[o + 2]);
        }
      }
    }
  }
  const crownStd = stdLumOf(crR, crG, crB);
  const flankStd = stdLumOf(flR, flG, flB);
  const preferCleanFlanks = flR.length >= 12 && crownStd >= 24 && crownStd > flankStd + 10;
  const oR = preferCleanFlanks ? flR : [...crR, ...flR];
  const oG = preferCleanFlanks ? flG : [...crG, ...flG];
  const oB = preferCleanFlanks ? flB : [...crB, ...flB];
  const outerRgb = oR.length >= 6 ? [medNum(oR), medNum(oG), medNum(oB)] : null;
  const outerLitRgb = oR.length >= 6 ? [pctNum(oR, 0.70), pctNum(oG, 0.70), pctNum(oB, 0.70)] : null;

  // Locate clean central hood-lining interior box (excluding lower 16% brand tags/drawstrings)
  const yInStart = Math.min(yHoodBot, yHoodTop + Math.floor(hoodH * 0.36));
  const yInEnd = Math.min(yHoodBot, yHoodTop + Math.floor(hoodH * 0.84));
  const candidateRows = [];
  for (let y = yInStart; y <= yInEnd; y++) {
    const mn = hMinX[y];
    const mx = hMaxX[y];
    if (mn < 0 || mx <= mn + 8) continue;
    const span = mx - mn;
    const midL = mn + Math.floor(span * 0.24);
    const midR = mx - Math.floor(span * 0.24);
    if (midR - midL < 8) continue;
    const row = y * w;
    let op = 0;
    let tot = 0;
    let lSum = 0;
    for (let x = midL; x <= midR; x++) {
      tot++;
      const o = (row + x) * 4;
      if (rgba[o + 3] >= 175) {
        op++;
        lSum += 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
      }
    }
    if (tot >= 6 && op / tot >= 0.85) {
      candidateRows.push({ y, x0: midL, x1: midR, meanLum: lSum / op });
    }
  }

  let innerBox = null;
  let innerRgb = null;
  let innerLumaRange = 0;
  let hasDistinctLining = false;

  if (candidateRows.length >= 6) {
    const maxW = Math.max(...candidateRows.map((r) => r.x1 - r.x0));
    const wideRows = candidateRows.filter((r) => r.x1 - r.x0 >= maxW * 0.62);
    if (wideRows.length >= 6) {
      const x0 = Math.max(...wideRows.map((r) => r.x0));
      const x1 = Math.min(...wideRows.map((r) => r.x1));
      const y0 = wideRows[0].y;
      const y1 = wideRows[wideRows.length - 1].y;
      if (x1 - x0 >= 8 && y1 - y0 >= 6) {
        innerBox = { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
        const iR = [];
        const iG = [];
        const iB = [];
        let minLum = Infinity;
        let maxLum = -Infinity;
        for (let y = y0; y <= y1; y++) {
          const row = y * w;
          let rSum = 0;
          let rCnt = 0;
          for (let x = x0; x <= x1; x++) {
            const o = (row + x) * 4;
            if (rgba[o + 3] >= 175) {
              iR.push(rgba[o]);
              iG.push(rgba[o + 1]);
              iB.push(rgba[o + 2]);
              rSum += 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
              rCnt++;
            }
          }
          if (rCnt > 0) {
            const rl = rSum / rCnt;
            if (rl < minLum) minLum = rl;
            if (rl > maxLum) maxLum = rl;
          }
        }
        if (iR.length >= 6) {
          innerRgb = [medNum(iR), medNum(iG), medNum(iB)];
        }
        if (Number.isFinite(minLum) && Number.isFinite(maxLum)) {
          innerLumaRange = maxLum - minLum;
        }
        const outerInnerDiff =
          outerRgb && innerRgb
            ? Math.hypot(outerRgb[0] - innerRgb[0], outerRgb[1] - innerRgb[1], outerRgb[2] - innerRgb[2])
            : 0;
        hasDistinctLining = innerLumaRange >= 32 || outerInnerDiff >= 36;
      }
    }
  }

  return {
    yHoodTop,
    yHoodBot,
    outerRgb,
    outerLitRgb,
    innerRgb,
    innerBox,
    innerLumaRange,
    hasDistinctLining,
    hMinX,
    hMaxX,
  };
}

/**
 * Resolves the `fabricTileInfo` contract passed into `createRealisticDressGeometry` and
 * `createRealisticTopGeometry` so side flanks and sleeves render isotropic repeating cloth
 * at the exact physical scale of the front torso photo.
 */
export function resolveFabricTileInfo({
  fabricTileMeta = null,
  topUvLayout = null,
  shellFit = null,
  isMale = false,
  rawSlot = 'dress',
} = {}) {
  if (!fabricTileMeta) return null;
  if (!['top', 'outerwear', 'dress'].includes(rawSlot)) return null;
  const hasSleeveBand = Boolean(topUvLayout?.left?.hasBand || topUvLayout?.right?.hasBand);
  const hasSleeveDetail = Boolean(
    topUvLayout?.hasSleeveDetail ||
    topUvLayout?.left?.hasDetail ||
    topUvLayout?.right?.hasDetail
  );
  const isColorBlockedSleeves = Boolean(topUvLayout?.isColorBlockedSleeves);
  const hasHangingSleeves = Boolean(topUvLayout?.hasHangingSleeves);
  const ySpan = Math.max(
    0.25,
    (shellFit?.yTop ?? (isMale ? 1.515 : 1.455)) - (shellFit?.yBottom ?? (isMale ? 0.50 : 0.46))
  );
  const refRx = isMale ? 0.19 : 0.17;
  const trunkSpanU = topUvLayout && Number.isFinite(topUvLayout.uTorsoHalf)
    ? topUvLayout.uTorsoHalf * 2
    : (topUvLayout && Number.isFinite(topUvLayout.uTorsoL) && Number.isFinite(topUvLayout.uTorsoR)
        ? Math.max(0.22, topUvLayout.uTorsoR - topUvLayout.uTorsoL)
        : 0.44);
  const vSpan = rawSlot === 'dress' ? 0.94 : 0.82;
  const tileWidthM = Math.max(
    0.05,
    Math.min(0.45, (fabricTileMeta.tileU * 1.137 * refRx) / Math.max(0.12, trunkSpanU * 0.5))
  );
  const tileHeightM = Math.max(
    0.05,
    Math.min(0.45, (fabricTileMeta.tileV * ySpan) / vSpan)
  );
  const allowTile = Boolean(fabricTileMeta.hasUniformFabric);
  const isPatterned = Boolean(fabricTileMeta.isPatterned);
  // Keep Group 2 isotropic side flanks on patterned or hanging-sleeve garments (Sherwani, plaid hoodies),
  // but disable on solid color-blocked raglan garments so side seams wrap continuously across raglan
  // shoulders & ribbed bottom hems without inserting a vertical grey divider strip!
  const applyToSides = allowTile && (isPatterned || hasHangingSleeves || (!isColorBlockedSleeves && !hasSleeveBand));
  // For uniform all-over patterned garments without color-blocked sleeves (Sherwani, plaid hoodies,
  // floral dresses), ALWAYS use isotropic fabricTile on sleeves so repeating patterns never warp and
  // unilateral wrist-cuff cutout artifacts never bleed onto 3D sleeves!
  const isUniformPatternedSleeves = isPatterned && !isColorBlockedSleeves;
  const applyToSleeves =
    allowTile &&
    (isUniformPatternedSleeves || (!hasSleeveBand && !hasSleeveDetail && !isColorBlockedSleeves));
  return {
    enabled: allowTile && (applyToSides || applyToSleeves),
    tileU: fabricTileMeta.tileU,
    tileV: fabricTileMeta.tileV,
    tileWidthM,
    tileHeightM,
    hasUniformFabric: allowTile,
    isPatterned,
    hasSleeveBand,
    hasSleeveDetail,
    isColorBlockedSleeves,
    applyToSides,
    applyToSleeves,
  };
}

/**
 * Extracts normalized 2D left/right sleeve wing UV envelopes (u, vTop, vBot) AND
 * centered torso/placket alignment (`uTorsoL`, `uTorsoR`, `uTorsoCenter`, `uTorsoHalf`)
 * from a flat-lay or ghost-mannequin top/dress cutout photo.
 */
export function extractTopPhotoUvLayout(rgba, w, h) {
  if (!rgba || w < 24 || h < 24) return null;
  const lumAt = (x, y) => {
    const o = (y * w + x) * 4;
    return 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
  };
  const waistY0 = Math.floor(h * 0.24);
  const waistY1 = Math.ceil(h * 0.90);
  const threeRunTrunkRows = [];
  const twoRunTrunkRows = [];
  const separatedTrunkRows = [];
  const lowerHemTrunkRows = [];
  const allWaistRows = [];
  const leftGaps = [];
  const rightGaps = [];
  const holeBridgeMax = Math.max(2, Math.floor(w * 0.015));
  const minRunSpan = Math.max(4, Math.floor(w * 0.08));
  const rowMinX = new Int32Array(h).fill(-1);
  const rowMaxX = new Int32Array(h).fill(-1);
  const leftSepRunsByY = new Array(h).fill(null);
  const rightSepRunsByY = new Array(h).fill(null);
  const midX = w * 0.5;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const rawRuns = [];
    let inR = false;
    let rStart = 0;
    for (let x = 0; x < w; x++) {
      if (rgba[(row + x) * 4 + 3] >= 150) {
        if (!inR) { inR = true; rStart = x; }
      } else if (inR) {
        inR = false;
        rawRuns.push([rStart, x - 1]);
      }
    }
    if (inR) rawRuns.push([rStart, w - 1]);
    if (!rawRuns.length) continue;
    rowMinX[y] = rawRuns[0][0];
    rowMaxX[y] = rawRuns[rawRuns.length - 1][1];

    // Merge tiny interior pinholes without bridging across underarm sleeve gaps
    const runs = [];
    for (const r of rawRuns) {
      const prev = runs[runs.length - 1];
      if (prev && r[0] - prev[1] <= holeBridgeMax) prev[1] = r[1];
      else runs.push([r[0], r[1]]);
    }
    const sigRuns = runs.filter(([a, b]) => (b - a + 1) >= minRunSpan);
    if (!sigRuns.length) continue;

    // Pick the central trunk run (covering/closest to image center x = 0.5 * w)
    let best = sigRuns[0];
    let bestIdx = 0;
    let bestScore = Infinity;
    for (let ri = 0; ri < sigRuns.length; ri++) {
      const [a, b] = sigRuns[ri];
      const containsMid = a <= midX && b >= midX;
      const dist = containsMid ? 0 : Math.min(Math.abs(a - midX), Math.abs(b - midX));
      const score = containsMid ? Math.abs((a + b) * 0.5 - midX) * 0.25 : 1000 + dist;
      if (score < bestScore) {
        bestScore = score;
        best = [a, b];
        bestIdx = ri;
      }
    }
    const crossesCenter = best[0] <= midX + w * 0.08 && best[1] >= midX - w * 0.08;
    const strictlyContainsMid = best[0] <= midX && best[1] >= midX;
    // Only record separated sleeve runs below the neckline scoop where a real central trunk spans midX
    // (never mistake the right half of a split crew/V-neck collar at y < 24% for a separated right sleeve!)
    if (strictlyContainsMid && y >= waistY0 && sigRuns.length >= 2) {
      if (bestIdx > 0) leftSepRunsByY[y] = sigRuns[0];
      if (bestIdx < sigRuns.length - 1) rightSepRunsByY[y] = sigRuns[sigRuns.length - 1];
    }
    if (y >= waistY0 && y < waistY1) {
      if (sigRuns.length >= 3 && crossesCenter) {
        threeRunTrunkRows.push(best);
        separatedTrunkRows.push(best);
        if (bestIdx > 0) leftGaps.push((best[0] - sigRuns[bestIdx - 1][1]) / w);
        if (bestIdx < sigRuns.length - 1) rightGaps.push((sigRuns[bestIdx + 1][0] - best[1]) / w);
      } else if (sigRuns.length === 2 && crossesCenter && y >= Math.floor(h * 0.30)) {
        const other = bestIdx === 0 ? sigRuns[1] : sigRuns[0];
        if (other[1] < w * 0.34 || other[0] > w * 0.66) {
          twoRunTrunkRows.push({
            trunk: best,
            other,
            wingOnRight: other[0] > best[1],
          });
          separatedTrunkRows.push(best);
        }
      } else if (sigRuns.length === 1 && y >= Math.floor(h * 0.66) && crossesCenter) {
        lowerHemTrunkRows.push(best);
      }
      if (y >= Math.floor(h * 0.55)) allWaistRows.push(best);
    }
  }

  const pickPct = (arr, q) => arr[Math.max(0, Math.min(arr.length - 1, Math.floor((arr.length - 1) * q)))];
  let uTorsoL;
  let uTorsoR;

  const hemLMed = lowerHemTrunkRows.length >= 4
    ? pickPct(lowerHemTrunkRows.map((r) => r[0]).sort((a, b) => a - b), 0.50)
    : null;
  const hemRMed = lowerHemTrunkRows.length >= 4
    ? pickPct(lowerHemTrunkRows.map((r) => r[1]).sort((a, b) => a - b), 0.50)
    : null;
  // Filter out 2-run splits caused by an interior chest alpha hole (e.g. erased white logo ink)
  // rather than an external hanging sleeve: if the outer edge of `other` stays inside the
  // continuous lower hem below it, the row is a single trunk split internally by a hole.
  const externalTwoRunRows = (hemLMed !== null && hemRMed !== null)
    ? twoRunTrunkRows.filter((r) => (
        r.wingOnRight
          ? r.other[1] > hemRMed + w * 0.04
          : r.other[0] < hemLMed - w * 0.04
      ))
    : twoRunTrunkRows;
  const isInteriorHoleSplitOnly =
    hemLMed !== null &&
    twoRunTrunkRows.length > 0 &&
    externalTwoRunRows.length === 0;

  const minTwoRunCount = lowerHemTrunkRows.length >= 8
    ? Math.max(4, Math.floor(lowerHemTrunkRows.length * 0.25))
    : 4;
  if (threeRunTrunkRows.length >= 4) {
    // Both left & right sleeves are cleanly detached -> purest trunk bounds
    const ls = threeRunTrunkRows.map((r) => r[0]).sort((a, b) => a - b);
    const rs = threeRunTrunkRows.map((r) => r[1]).sort((a, b) => a - b);
    const wideLeft = leftGaps.length >= 4 && pickPct(leftGaps.slice().sort((a, b) => a - b), 0.75) >= 0.032;
    const wideRight = rightGaps.length >= 4 && pickPct(rightGaps.slice().sort((a, b) => a - b), 0.75) >= 0.032;
    const useSpreadQuantile = wideLeft && wideRight && (w / Math.max(1, h)) >= 0.72;
    uTorsoL = pickPct(ls, useSpreadQuantile ? 0.50 : 0.60) / w;
    uTorsoR = pickPct(rs, useSpreadQuantile ? 0.50 : 0.40) / w;
  } else if (externalTwoRunRows.length >= minTwoRunCount) {
    // Only one sleeve separated: check against lower-hem single-run rows so a merged opposite sleeve
    // or upper collar/armhole notch never pulls uTorsoL/uTorsoR and shifts center collars/buttons sideways!
    const ls = externalTwoRunRows.map((r) => r.trunk[0]).sort((a, b) => a - b);
    const rs = externalTwoRunRows.map((r) => r.trunk[1]).sort((a, b) => a - b);
    let xTL = pickPct(ls, 0.60);
    let xTR = pickPct(rs, 0.40);
    const rightWingCount = externalTwoRunRows.filter((r) => r.wingOnRight).length;
    const leftWingCount = externalTwoRunRows.length - rightWingCount;
    if (hemLMed !== null && hemRMed !== null) {
      if (rightWingCount > leftWingCount && hemLMed - xTL > w * 0.05) {
        xTL = hemLMed;
      } else if (leftWingCount > rightWingCount && xTR - hemRMed > w * 0.05) {
        xTR = hemRMed;
      }
      if (Math.abs((xTL + xTR) * 0.5 - (hemLMed + hemRMed) * 0.5) > w * 0.035) {
        if (xTL - hemLMed > w * 0.05) xTL = hemLMed;
        if (hemRMed - xTR > w * 0.05) xTR = hemRMed;
      }
    }
    uTorsoL = xTL / w;
    uTorsoR = xTR / w;
  } else {
    const useSepRows = !isInteriorHoleSplitOnly && separatedTrunkRows.length >= minTwoRunCount;
    const sourceRows = useSepRows
      ? separatedTrunkRows
      : (lowerHemTrunkRows.length >= 4 ? lowerHemTrunkRows : allWaistRows);
    if (sourceRows.length < 2) return null;
    const trunkLs = sourceRows.map((r) => r[0]).sort((a, b) => a - b);
    const trunkRs = sourceRows.map((r) => r[1]).sort((a, b) => a - b);
    uTorsoL = (useSepRows ? pickPct(trunkLs, 0.60) : pickPct(trunkLs, 0.50)) / w;
    uTorsoR = (useSepRows ? pickPct(trunkRs, 0.40) : pickPct(trunkRs, 0.50)) / w;
  }

  if (uTorsoR - uTorsoL < 0.22) {
    uTorsoL = Math.max(0.15, Math.min(uTorsoL, 0.36));
    uTorsoR = Math.min(0.85, Math.max(uTorsoR, 0.64));
  }
  const xSeamL = Math.round(uTorsoL * w);
  const xSeamR = Math.round(uTorsoR * w);
  const trunkWPx = Math.max(12, xSeamR - xSeamL);

  let xMin = w;
  let xMax = -1;
  for (let y = 0; y < h; y++) {
    if (rowMinX[y] >= 0 && rowMinX[y] < xMin) xMin = rowMinX[y];
    if (rowMaxX[y] > xMax) xMax = rowMaxX[y];
  }
  if (xMax <= xMin) return null;

  const hasLeftWingExt = (xSeamL - xMin) > w * 0.06;
  const hasRightWingExt = (xMax - xSeamR) > w * 0.06;
  const aspectRatio = w / Math.max(1, h);
  const hasSpreadOutWings =
    aspectRatio >= 0.92 &&
    threeRunTrunkRows.length >= 4 &&
    (xSeamL - xMin) >= w * 0.14 &&
    (xMax - xSeamR) >= w * 0.10;
  const hasMergedSleeveSide =
    !hasSpreadOutWings &&
    twoRunTrunkRows.length >= 4 &&
    threeRunTrunkRows.length < twoRunTrunkRows.length;
  const p75GapL = leftGaps.length ? pickPct(leftGaps.slice().sort((a, b) => a - b), 0.75) : 0;
  const p75GapR = rightGaps.length ? pickPct(rightGaps.slice().sort((a, b) => a - b), 0.75) : 0;
  const hasWideBothBays =
    hasSpreadOutWings ||
    (leftGaps.length >= 4 && rightGaps.length >= 4 && p75GapL >= 0.032 && p75GapR >= 0.032);
  const isShortSleeveOrSleeveless = !hasMergedSleeveSide && threeRunTrunkRows.length < 4 && lowerHemTrunkRows.length >= 8;
  const hasHangingSleeves =
    (hasLeftWingExt || hasRightWingExt) &&
    (hasMergedSleeveSide || aspectRatio < 0.72 || (!isShortSleeveOrSleeveless && !hasWideBothBays));

  // Detect true front placket / button centerline so front buttons align dead-center at x = 0.
  // Keep tight 78% cuff-avoidance inset ONLY when hanging sleeves hug/merge with the lower trunk
  // (e.g. Sherwani). On clean spread-sleeve tops/sweatshirts/tees, preserve 94% of clean trunk width
  // so bottom-corner logos, side pockets, and raglan shoulder panels stay 100% visible!
  const placket = detectFrontPlacketCenter(rgba, w, h, uTorsoL, uTorsoR);
  const uSilMid = (uTorsoL + uTorsoR) * 0.5;
  const trunkSpanU = uTorsoR - uTorsoL;
  const uTorsoCenter = placket
    ? Math.max(uTorsoL + trunkSpanU * 0.35, Math.min(uTorsoR - trunkSpanU * 0.35, placket.uCenter))
    : uSilMid;
  const rawHalfSpan = Math.min(uTorsoCenter - uTorsoL, uTorsoR - uTorsoCenter);
  const uTorsoHalf = hasHangingSleeves
    ? Math.max(0.10, Math.min(0.40, rawHalfSpan * 0.78))
    : Math.max(0.10, Math.min(0.46, rawHalfSpan * 0.94));
  const placketDetected = Boolean(placket);

  // Measure clean opaque torso vertical span (vTorsoTop .. vTorsoBot) so collars & bottom hems/logos stay unclipped
  const xCenterPx = Math.max(0, Math.min(w - 1, Math.round(uTorsoCenter * w)));
  let yTorsoTopPx = h - 1;
  let yTorsoBotPx = 0;
  const vScanL = Math.max(xSeamL, xCenterPx - Math.floor(trunkWPx * 0.22));
  const vScanR = Math.min(xSeamR, xCenterPx + Math.floor(trunkWPx * 0.22));
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let op = 0;
    for (let x = vScanL; x <= vScanR; x += 2) {
      if (rgba[(row + x) * 4 + 3] >= 160) op++;
    }
    if (op >= Math.max(2, Math.floor((vScanR - vScanL) * 0.18))) {
      if (y < yTorsoTopPx) yTorsoTopPx = y;
      if (y > yTorsoBotPx) yTorsoBotPx = y;
    }
  }
  if (yTorsoBotPx <= yTorsoTopPx) {
    yTorsoTopPx = Math.floor(h * 0.04);
    yTorsoBotPx = Math.floor(h * 0.96);
  }
  // On wide-skirt dresses/gowns whose bodice sits narrower/offset above a billowing skirt,
  // avoid cropping off the upper embroidered bodice/straps when the central vertical strip misses them.
  const minAnyTopSpan = Math.max(4, Math.floor(w * 0.06));
  let yAnyTopPx = -1;
  for (let y = 0; y < h; y++) {
    if (rowMinX[y] >= 0 && (rowMaxX[y] - rowMinX[y] + 1) >= minAnyTopSpan) {
      yAnyTopPx = y;
      break;
    }
  }
  if (yAnyTopPx >= 0 && yAnyTopPx < yTorsoTopPx - h * 0.04) {
    yTorsoTopPx = yAnyTopPx;
  }
  const vTorsoTop = Math.max(0.75, Math.min(0.98, 1.0 - (yTorsoTopPx + Math.max(1, h * 0.015)) / h));
  const vTorsoBot = Math.max(0.02, Math.min(0.25, 1.0 - (yTorsoBotPx - Math.max(1, h * 0.015)) / h));

  // Measure clean interior torso RGB + palette vs left & right sleeve wing RGB to detect
  // color-blocked / raglan sleeves (e.g. black raglan sleeves on a charcoal-grey sweatshirt).
  const torsoR = [], torsoG = [], torsoB = [];
  const torsoPalette = [];
  const tPadX = Math.max(3, Math.floor(trunkWPx * 0.14));
  const tPlackPad = Math.max(3, Math.floor(trunkWPx * 0.10));
  const cStepY = Math.max(1, Math.floor(h / 42));
  const cStepX = Math.max(1, Math.floor(w / 48));
  for (let y = Math.floor(h * 0.26); y < Math.floor(h * 0.84); y += cStepY) {
    const row = y * w;
    for (let x = xSeamL + tPadX; x <= xSeamR - tPadX; x += cStepX) {
      if (Math.abs(x - xCenterPx) < tPlackPad && trunkWPx >= 36) continue;
      const o = (row + x) * 4;
      if (rgba[o + 3] >= 185) {
        torsoR.push(rgba[o]); torsoG.push(rgba[o + 1]); torsoB.push(rgba[o + 2]);
      }
    }
  }
  const medArr = (arr) => {
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const torsoRgb = torsoR.length >= 10
    ? [medArr(torsoR), medArr(torsoG), medArr(torsoB)]
    : null;
  let torsoBrightCnt = 0;
  for (let i = 0; i < torsoR.length; i++) {
    if (0.299 * torsoR[i] + 0.587 * torsoG[i] + 0.114 * torsoB[i] >= 175) torsoBrightCnt++;
  }
  const torsoBrightFrac = torsoR.length > 0 ? torsoBrightCnt / torsoR.length : 0;
  if (torsoR.length >= 8) {
    const pStep = Math.max(1, Math.floor(torsoR.length / 48));
    for (let i = 0; i < torsoR.length; i += pStep) {
      torsoPalette.push([torsoR[i], torsoG[i], torsoB[i]]);
    }
  }
  const distToTorsoPalette = (r, g, b) => {
    if (!torsoPalette.length) return 0;
    let best = Infinity;
    for (let i = 0; i < torsoPalette.length; i++) {
      const p = torsoPalette[i];
      const d = Math.hypot(r - p[0], g - p[1], b - p[2]);
      if (d < best) best = d;
    }
    return best;
  };

  const sampleWingRgb = (side) => {
    const sR = [], sG = [], sB = [];
    const pad = Math.max(2, Math.floor(w * 0.015));
    const x0 = side < 0 ? xMin : Math.min(w - 1, xSeamR + pad);
    const x1 = side < 0 ? Math.max(0, xSeamL - pad) : xMax;
    if (x1 <= x0 + 2) return null;
    for (let y = Math.floor(h * 0.14); y < Math.floor(h * 0.90); y += cStepY) {
      const row = y * w;
      for (let x = x0; x <= x1; x += cStepX) {
        const o = (row + x) * 4;
        if (rgba[o + 3] >= 185) {
          sR.push(rgba[o]); sG.push(rgba[o + 1]); sB.push(rgba[o + 2]);
        }
      }
    }
    if (sR.length < 8) return null;
    return [medArr(sR), medArr(sG), medArr(sB)];
  };
  const leftWingRgb = hasLeftWingExt ? sampleWingRgb(-1) : null;
  const rightWingRgb = hasRightWingExt ? sampleWingRgb(1) : null;
  const sleeveRgb = leftWingRgb && rightWingRgb
    ? [
        Math.round((leftWingRgb[0] + rightWingRgb[0]) * 0.5),
        Math.round((leftWingRgb[1] + rightWingRgb[1]) * 0.5),
        Math.round((leftWingRgb[2] + rightWingRgb[2]) * 0.5),
      ]
    : (leftWingRgb || rightWingRgb);
  const diffLeft = torsoRgb && leftWingRgb
    ? Math.hypot(leftWingRgb[0] - torsoRgb[0], leftWingRgb[1] - torsoRgb[1], leftWingRgb[2] - torsoRgb[2])
    : 0;
  const diffRight = torsoRgb && rightWingRgb
    ? Math.hypot(rightWingRgb[0] - torsoRgb[0], rightWingRgb[1] - torsoRgb[1], rightWingRgb[2] - torsoRgb[2])
    : 0;
  const sleeveTorsoColorDiff = Math.max(diffLeft, diffRight);
  const isColorBlockedSleeves = Boolean(torsoRgb && sleeveRgb && sleeveTorsoColorDiff >= 36);

  const interpArr = (arr, t) => {
    const idx = Math.max(0, Math.min(arr.length - 1, t * (arr.length - 1)));
    const i0 = Math.floor(idx);
    const i1 = Math.min(arr.length - 1, i0 + 1);
    const f = idx - i0;
    return arr[i0] * (1 - f) + arr[i1] * f;
  };

  const clamp01 = (val, lo, hi) => Math.max(lo, Math.min(hi, val));

  const buildWingAxisAndDetail = (side, colTrimmed, wingMedRgb) => {
    const sepArr = side < 0 ? leftSepRunsByY : rightSepRunsByY;
    const otherSepArr = side < 0 ? rightSepRunsByY : leftSepRunsByY;
    const sepRows = [];
    let otherFirstY = h, otherLastY = -1;
    for (let y = 0; y < h; y++) {
      if (sepArr[y]) sepRows.push({ y, x0: sepArr[y][0], x1: sepArr[y][1] });
      if (otherSepArr[y]) {
        if (y < otherFirstY) otherFirstY = y;
        if (y > otherLastY) otherLastY = y;
      }
    }
    const isTorsoMatchPx = (r, g, b) => {
      if (!isColorBlockedSleeves || !torsoRgb || !wingMedRgb) return false;
      const dT = Math.hypot(r - torsoRgb[0], g - torsoRgb[1], b - torsoRgb[2]);
      const dW = Math.hypot(r - wingMedRgb[0], g - wingMedRgb[1], b - wingMedRgb[2]);
      return dT < 50 && dT + 14 < dW;
    };
    const isWingClothPx = (r, g, b) => {
      if (!wingMedRgb) return false;
      const dW = Math.hypot(r - wingMedRgb[0], g - wingMedRgb[1], b - wingMedRgb[2]);
      const dT = torsoRgb ? Math.hypot(r - torsoRgb[0], g - torsoRgb[1], b - torsoRgb[2]) : 999;
      return dW < 52 && dW + 12 < dT;
    };

    const sepVertSpan = sepRows.length >= 2 ? (sepRows[sepRows.length - 1].y - sepRows[0].y) : 0;
    const otherSepVertSpan = otherLastY > otherFirstY ? (otherLastY - otherFirstY) : 0;
    const colHorizSpan = colTrimmed && colTrimmed.length >= 2
      ? Math.abs(colTrimmed[colTrimmed.length - 1].x - colTrimmed[0].x)
      : 0;
    const hasPairedLongSleeve = sepRows.length >= 4 && (otherSepVertSpan >= h * 0.14 || (isColorBlockedSleeves && sepRows[sepRows.length - 1].y >= h * 0.68));
    const useLongVerticalTrace =
      (sepRows.length >= 8 && sepVertSpan >= Math.max(h * 0.14, colHorizSpan * 0.72)) ||
      hasPairedLongSleeve ||
      (isColorBlockedSleeves && sepRows.length >= 8 && sepVertSpan >= h * 0.10);

    let rawPts = [];
    if (useLongVerticalTrace) {
      const topSliceCount = Math.max(3, Math.floor(sepRows.length * 0.25));
      const widths = sepRows.slice(0, topSliceCount).map((r) => r.x1 - r.x0 + 1).sort((a, b) => a - b);
      const refSleeveW = Math.max(6, Math.min(Math.round(w * 0.28), widths[Math.floor(widths.length / 2)]));
      const ySplit = sepRows[0].y;
      const upperRows = [];
      let yGarmentTopPx = yTorsoTopPx;
      for (let y = 0; y < h; y++) {
        if (rowMinX[y] >= 0) { yGarmentTopPx = y; break; }
      }
      const minTopY = Math.max(0, yGarmentTopPx + Math.floor(h * 0.07));
      const yWalkStop = minTopY;
      // Require a solid run of torso pixels (>= 7px) AND verify sleeve cloth does NOT reappear further
      // inward (so white stripes on navy sleeves of a white-torso raglan tee never falsely stop the walk!).
      const minTorsoRun = Math.max(7, Math.round(refSleeveW * 0.18));
      const stripeLookahead = Math.max(14, Math.round(refSleeveW * 0.48));
      const torsoInnerPad = Math.max(10, Math.round(trunkWPx * 0.20));
      for (let y = ySplit - 1; y >= yWalkStop; y--) {
        const rxMin = rowMinX[y];
        const rxMax = rowMaxX[y];
        if (rxMin < 0 || rxMax < 0) break;
        let x0, x1;
        if (side < 0) {
          x0 = rxMin;
          const xStop = isColorBlockedSleeves
            ? (xCenterPx - Math.max(8, Math.round(trunkWPx * 0.14)))
            : (xSeamL + Math.round(trunkWPx * 0.14));
          if (x0 >= xStop) break;
          if (isColorBlockedSleeves && wingMedRgb && torsoRgb) {
            const xLimit = Math.min(xCenterPx - torsoInnerPad, x0 + Math.round(refSleeveW * 1.24));
            let hitTorso = 0;
            let gapAlpha = 0;
            x1 = xLimit;
            for (let x = x0 + 3; x <= xLimit; x++) {
              const o = (y * w + x) * 4;
              if (rgba[o + 3] < 150) {
                gapAlpha++;
                if (gapAlpha >= 8) { x1 = x - gapAlpha; break; }
                continue;
              }
              gapAlpha = 0;
              if (isTorsoMatchPx(rgba[o], rgba[o + 1], rgba[o + 2])) {
                hitTorso++;
                if (hitTorso >= minTorsoRun) {
                  let wingAhead = 0;
                  for (let lx = x + 1; lx <= Math.min(xLimit, x + stripeLookahead); lx++) {
                    const lo = (y * w + lx) * 4;
                    if (rgba[lo + 3] >= 150 && isWingClothPx(rgba[lo], rgba[lo + 1], rgba[lo + 2])) wingAhead++;
                  }
                  if (wingAhead >= 3) {
                    hitTorso = 0;
                  } else {
                    x1 = x - minTorsoRun;
                    break;
                  }
                }
              } else {
                hitTorso = 0;
              }
            }
          } else {
            x1 = Math.min(xSeamL + Math.round(trunkWPx * 0.04), x0 + refSleeveW);
          }
        } else {
          x1 = rxMax;
          const xStop = isColorBlockedSleeves
            ? (xCenterPx + Math.max(8, Math.round(trunkWPx * 0.14)))
            : (xSeamR - Math.round(trunkWPx * 0.14));
          if (x1 <= xStop) break;
          if (isColorBlockedSleeves && wingMedRgb && torsoRgb) {
            const xLimit = Math.max(xCenterPx + torsoInnerPad, x1 - Math.round(refSleeveW * 1.24));
            let hitTorso = 0;
            let gapAlpha = 0;
            x0 = xLimit;
            for (let x = x1 - 3; x >= xLimit; x--) {
              const o = (y * w + x) * 4;
              if (rgba[o + 3] < 150) {
                gapAlpha++;
                if (gapAlpha >= 8) { x0 = x + gapAlpha; break; }
                continue;
              }
              gapAlpha = 0;
              if (isTorsoMatchPx(rgba[o], rgba[o + 1], rgba[o + 2])) {
                hitTorso++;
                if (hitTorso >= minTorsoRun) {
                  let wingAhead = 0;
                  for (let lx = x - 1; lx >= Math.max(xLimit, x - stripeLookahead); lx--) {
                    const lo = (y * w + lx) * 4;
                    if (rgba[lo + 3] >= 150 && isWingClothPx(rgba[lo], rgba[lo + 1], rgba[lo + 2])) wingAhead++;
                  }
                  if (wingAhead >= 3) {
                    hitTorso = 0;
                  } else {
                    x0 = x + minTorsoRun;
                    break;
                  }
                }
              } else {
                hitTorso = 0;
              }
            }
          } else {
            x0 = Math.max(xSeamR - Math.round(trunkWPx * 0.04), x1 - refSleeveW);
          }
        }
        if (x1 - x0 < Math.max(5, Math.round(refSleeveW * 0.22))) break;
        upperRows.push({ y, x0, x1 });
      }
      upperRows.reverse();
      const combined = [...upperRows, ...sepRows];
      const trimTop = Math.min(3, Math.floor(combined.length * 0.015));
      const trimBot = Math.min(Math.floor(combined.length * 0.10), Math.max(1, Math.floor(combined.length * 0.02)));
      const sliced = combined.length > trimTop + trimBot + 4 ? combined.slice(trimTop, combined.length - trimBot) : combined;
      rawPts = sliced.map((r) => ({ x: (r.x0 + r.x1) * 0.5, y: r.y }));
    } else if (colTrimmed && colTrimmed.length >= 4) {
      rawPts = colTrimmed.map((c) => ({ x: c.x, y: (c.yt + c.yb) * 0.5 }));
    }
    if (rawPts.length < 3) return { trace: null, hasDetail: false };

    // Lightly smooth raw centerline before arc-length resampling
    for (let pass = 0; pass < 2; pass++) {
      const nx = rawPts.map((p) => p.x);
      const ny = rawPts.map((p) => p.y);
      for (let i = 1; i < rawPts.length - 1; i++) {
        nx[i] = 0.25 * rawPts[i - 1].x + 0.5 * rawPts[i].x + 0.25 * rawPts[i + 1].x;
        ny[i] = 0.25 * rawPts[i - 1].y + 0.5 * rawPts[i].y + 0.25 * rawPts[i + 1].y;
      }
      for (let i = 0; i < rawPts.length; i++) {
        rawPts[i].x = nx[i];
        rawPts[i].y = ny[i];
      }
    }

    const cumLen = new Float32Array(rawPts.length);
    for (let i = 1; i < rawPts.length; i++) {
      cumLen[i] = cumLen[i - 1] + Math.hypot(rawPts[i].x - rawPts[i - 1].x, rawPts[i].y - rawPts[i - 1].y);
    }
    const totalLen = Math.max(1, cumLen[rawPts.length - 1]);
    const samplePolyline = (sFrac) => {
      const target = clamp01(sFrac, 0, 1) * totalLen;
      let lo = 0;
      let hi = rawPts.length - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (cumLen[mid] <= target) lo = mid;
        else hi = mid;
      }
      const seg = Math.max(1e-5, cumLen[hi] - cumLen[lo]);
      const f = clamp01((target - cumLen[lo]) / seg, 0, 1);
      return {
        x: rawPts[lo].x * (1 - f) + rawPts[hi].x * f,
        y: rawPts[lo].y * (1 - f) + rawPts[hi].y * f,
      };
    };

    const SAMPLES = 33;
    const cxArr = new Float32Array(SAMPLES);
    const cyArr = new Float32Array(SAMPLES);
    for (let k = 0; k < SAMPLES; k++) {
      const pt = samplePolyline(k / (SAMPLES - 1));
      cxArr[k] = pt.x;
      cyArr[k] = pt.y;
    }

    const maxRay = Math.max(12, Math.round(Math.min(w, h) * 0.22));
    const castPerp = (sx, sy, dirX, dirY) => {
      let hitTorso = 0;
      let lastOk = 0;
      const inRaglanZone = (px) => (side < 0 ? px >= xSeamL - 6 : px <= xSeamR + 6);
      for (let step = 1; step <= maxRay; step++) {
        const px = Math.round(sx + dirX * step);
        const py = Math.round(sy + dirY * step);
        if (px < 0 || px >= w || py < 0 || py >= h) break;
        const o = (py * w + px) * 4;
        if (rgba[o + 3] < 150) break;
        if (inRaglanZone(px) && isTorsoMatchPx(rgba[o], rgba[o + 1], rgba[o + 2])) {
          hitTorso++;
          if (hitTorso >= 5) {
            let wingAhead = 0;
            for (let ls = step + 1; ls <= Math.min(maxRay, step + 10); ls++) {
              const lpx = Math.round(sx + dirX * ls);
              const lpy = Math.round(sy + dirY * ls);
              if (lpx < 0 || lpx >= w || lpy < 0 || lpy >= h) break;
              const lo = (lpy * w + lpx) * 4;
              if (rgba[lo + 3] >= 150 && isWingClothPx(rgba[lo], rgba[lo + 1], rgba[lo + 2])) wingAhead++;
            }
            if (wingAhead >= 2) {
              hitTorso = 0;
              lastOk = step;
            } else {
              break;
            }
          }
        } else {
          hitTorso = 0;
          lastOk = step;
        }
      }
      return lastOk;
    };

    const traceU = new Array(SAMPLES);
    const traceV = new Array(SAMPLES);
    const perpU = new Array(SAMPLES);
    const perpV = new Array(SAMPLES);
    const perpDirX = new Float32Array(SAMPLES);
    const perpDirY = new Float32Array(SAMPLES);
    const halfRArr = new Float32Array(SAMPLES);

    for (let k = 0; k < SAMPLES; k++) {
      const kPrev = Math.max(0, k - 1);
      const kNext = Math.min(SAMPLES - 1, k + 1);
      const dx = cxArr[kNext] - cxArr[kPrev];
      const dy = cyArr[kNext] - cyArr[kPrev];
      const dLen = Math.hypot(dx, dy) || 1;
      // Pixel perpendicular (+dy, -dx)/len maps directly to UV (-dv, +du) matching nLatRaw = (-ty, +tx, 0)
      const pX = dy / dLen;
      const pY = -dx / dLen;
      perpDirX[k] = pX;
      perpDirY[k] = pY;

      const rPos = castPerp(cxArr[k], cyArr[k], pX, pY);
      const rNeg = castPerp(cxArr[k], cyArr[k], -pX, -pY);
      const spanSum = rPos + rNeg;
      const shift = Math.max(-spanSum * 0.35, Math.min(spanSum * 0.35, (rPos - rNeg) * 0.5));
      const rcx = clamp01(cxArr[k] + pX * shift, 1, w - 2);
      const rcy = clamp01(cyArr[k] + pY * shift, 1, h - 2);
      const halfR = Math.max(1.5, spanSum * 0.5 * 0.88);
      cxArr[k] = rcx;
      cyArr[k] = rcy;
      halfRArr[k] = halfR;

      traceU[k] = clamp01(rcx / w, 0.01, 0.99);
      traceV[k] = clamp01(1.0 - rcy / h, 0.01, 0.99);
      perpU[k] = (pX * halfR) / w;
      perpV[k] = (-pY * halfR) / h;
    }

    // Light 1-pass smoothing on traceU/traceV/perpU/perpV so rings transition silkily
    const smooth1 = (arr) => {
      const copy = arr.slice();
      for (let k = 1; k < arr.length - 1; k++) {
        arr[k] = 0.25 * copy[k - 1] + 0.5 * copy[k] + 0.25 * copy[k + 1];
      }
    };
    smooth1(traceU);
    smooth1(traceV);
    smooth1(perpU);
    smooth1(perpV);

    // Generalized high-contrast sleeve detail/stripe detector across 65 dense stations along the wing:
    // catches upper-arm/bicep/forearm white stripes, varsity bands, contrasting cuffs, and sleeve badges,
    // while returning false for uniform all-over jacquard/plaid/brocade shared with the torso!
    let hasDetail = false;
    let detailOnlyAtCuff = false;
    if (wingMedRgb) {
      const wingMedLum = 0.299 * wingMedRgb[0] + 0.587 * wingMedRgb[1] + 0.114 * wingMedRgb[2];
      const wingMedChroma = Math.max(wingMedRgb[0], wingMedRgb[1], wingMedRgb[2]) - Math.min(wingMedRgb[0], wingMedRgb[1], wingMedRgb[2]);
      const DETAIL_STATIONS = 65;
      let hitStations = 0;
      let upperMidHitStations = 0;
      let coreHitStations = 0;
      let totalChecked = 0;
      let totalDetailPx = 0;
      for (let st = 2; st <= DETAIL_STATIONS - 3; st++) {
        const sFrac = st / (DETAIL_STATIONS - 1);
        const uC = interpArr(traceU, sFrac);
        const vC = interpArr(traceV, sFrac);
        const pu = interpArr(perpU, sFrac);
        const pv = interpArr(perpV, sFrac);
        let stHits = 0;
        let stCoreHits = 0;
        let stValid = 0;
        for (let m = -4; m <= 4; m++) {
          const sf = m * 0.20; // -0.80 .. +0.80 inside opaque inset sleeve cross-section
          const sx = Math.round(clamp01(uC + sf * pu, 0, 1) * (w - 1));
          const sy = Math.round(clamp01(1.0 - (vC + sf * pv), 0, 1) * (h - 1));
          const o = (sy * w + sx) * 4;
          if (rgba[o + 3] < 175) continue;
          const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
          stValid++;
          totalChecked++;
          const dWing = Math.hypot(r - wingMedRgb[0], g - wingMedRgb[1], b - wingMedRgb[2]);
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          const lumDiff = Math.abs(lum - wingMedLum);
          const chromaDiff = Math.abs(chroma - wingMedChroma);
          if (dWing >= 68 && (lumDiff >= 48 || chromaDiff >= 55)) {
            if (isColorBlockedSleeves || distToTorsoPalette(r, g, b) >= 52) {
              stHits++;
              if (Math.abs(m) <= 2) stCoreHits++;
              totalDetailPx++;
            }
          }
        }
        if (stValid >= 3 && stHits / stValid >= 0.22) {
          hitStations++;
          if (stCoreHits >= 1) coreHitStations++;
          if (sFrac <= 0.80) upperMidHitStations++;
        }
      }
      const stationFrac = hitStations / Math.max(1, DETAIL_STATIONS - 4);
      const detailAreaFrac = totalChecked > 0 ? totalDetailPx / totalChecked : 0;
      hasDetail =
        hitStations >= 2 &&
        coreHitStations >= 1 &&
        stationFrac <= 0.60 &&
        detailAreaFrac >= 0.012 &&
        detailAreaFrac <= 0.48;
      detailOnlyAtCuff = hasDetail && upperMidHitStations === 0;
    }

    return {
      trace: { u: traceU, v: traceV, perpU, perpV },
      hasDetail,
      detailOnlyAtCuff,
    };
  };

  const traceWing = (xStart, xEnd, step, side, wingMedRgb) => {
    const cols = [];
    for (let x = xStart; step > 0 ? x <= xEnd : x >= xEnd; x += step) {
      let yt = -1;
      for (let y = 0; y < h; y++) {
        if (rgba[(y * w + x) * 4 + 3] >= 150) {
          yt = y;
          break;
        }
      }
      if (yt < 0) continue;
      let yb = yt;
      const maxSearchY = Math.min(h - 1, Math.floor(h * 0.94));
      for (let yy = yt + 1; yy <= maxSearchY; yy++) {
        if (rgba[(yy * w + x) * 4 + 3] >= 150) {
          yb = yy;
        } else if (yy + 1 <= maxSearchY && rgba[((yy + 1) * w + x) * 4 + 3] >= 150) {
          continue;
        } else if (yy - yb > 3) {
          break;
        }
      }
      if (yb - yt >= 4) cols.push({ x, yt, yb, sp: yb - yt });
    }
    if (cols.length < 6) {
      const axisOnly = buildWingAxisAndDetail(side, null, wingMedRgb);
      if (!axisOnly.trace) return null;
      return {
        u: axisOnly.trace.u,
        vTop: axisOnly.trace.v,
        vBot: axisOnly.trace.v,
        vBandTop: axisOnly.trace.v,
        vBandBot: axisOnly.trace.v,
        hasBand: false,
        hasDetail: axisOnly.hasDetail,
        wingRgb: wingMedRgb,
        trace: axisOnly.trace,
      };
    }

    let bodySpan = 0;
    for (let i = Math.max(2, Math.floor(cols.length / 3)); i < cols.length; i++) {
      if (cols[i].sp > bodySpan) bodySpan = cols[i].sp;
    }
    if (bodySpan < 6) return null;
    let endIdx = cols.length - 1;
    while (endIdx > Math.floor(cols.length / 2) && cols[endIdx].sp < 0.45 * bodySpan) {
      endIdx--;
    }
    if (cols.length > 12) {
      endIdx = Math.max(Math.floor(cols.length / 2), endIdx - Math.max(3, Math.floor(cols.length * 0.05)));
    }
    const trimmed = cols.slice(0, endIdx + 1);
    if (trimmed.length < 4) return null;

    const uArr = trimmed.map((c) => c.x / w);
    const rawTop = trimmed.map((c) => c.yt);
    const smoothTop = rawTop.slice();
    for (let pass = 0; pass < 2; pass++) {
      const next = smoothTop.slice();
      for (let i = 1; i < smoothTop.length - 1; i++) {
        next[i] = 0.25 * smoothTop[i - 1] + 0.5 * smoothTop[i] + 0.25 * smoothTop[i + 1];
      }
      for (let i = 0; i < smoothTop.length; i++) smoothTop[i] = next[i];
    }
    const vTopArr = smoothTop.map((yt) => 1.0 - yt / h);
    const vBotArr = trimmed.map((c) => Math.min(1.0 - c.yt / h - 0.01, 1.0 - (c.yb - 2.5) / h));
    const spans = vTopArr.map((t, i) => t - vBotArr[i]);
    const mid = Math.floor(spans.length / 2);
    if (spans.length > 6) {
      const slope = Math.max(0.001, Math.min(0.015, (spans[mid] - spans[spans.length - 2]) / Math.max(1, spans.length - 2 - mid)));
      for (let i = mid - 1; i >= 0; i--) {
        const expMax = spans[i + 1] + slope * 1.4;
        if (spans[i] > expMax) {
          spans[i] = expMax;
          vBotArr[i] = vTopArr[i] - expMax;
        }
      }
    }

    // Measure pixel-constant light top-shoulder stripe band offsets so narrow multi-stripes stay razor-sharp
    // from shoulder all the way to cuff without tapering or mirror-doubling across the top ridge.
    const topOffs = [];
    const botOffs = [];
    let firstBandIdx = -1;
    for (let i = Math.floor(trimmed.length * 0.06); i < trimmed.length; i++) {
      const { x, yt, yb, sp } = trimmed[i];
      const hi = Math.min(yb, yt + Math.max(14, Math.floor(0.42 * sp)));
      let firstHit = -1;
      let lastHit = -1;
      for (let k = 1; k <= hi - yt; k++) {
        if (lumAt(x, yt + k) >= 175) {
          if (firstHit < 0) firstHit = k;
          lastHit = k;
        }
      }
      if (firstHit >= 0) {
        if (firstBandIdx < 0) firstBandIdx = i;
        topOffs.push(Math.max(1, firstHit - 2));
        botOffs.push(lastHit + 3);
      }
    }
    let vBandTopArr = vTopArr.slice();
    let vBandBotArr = vTopArr.slice();
    let hasBand = false;
    let bandStartFrac = 0;
    // Bright top-ridge shoulder stripes belong to solid dark garments (e.g. Adidas 3-stripe tees);
    // do not falsely trigger on bright all-over patterned plaid/floral motifs shared across the torso!
    if (torsoBrightFrac < 0.08 && topOffs.length >= Math.max(3, Math.floor(trimmed.length / 4))) {
      hasBand = true;
      if (firstBandIdx > 0 && trimmed.length > 1) {
        bandStartFrac = Math.min(0.32, (firstBandIdx + 1) / (trimmed.length - 1));
      }
      topOffs.sort((a, b) => a - b);
      botOffs.sort((a, b) => a - b);
      const medTopV = topOffs[Math.floor(topOffs.length / 2)] / h;
      const medBotV = botOffs[Math.floor(botOffs.length / 2)] / h;
      vBandTopArr = vTopArr.map((vt, i) => Math.max(vBotArr[i] + 0.01, vt - medTopV));
      vBandBotArr = vTopArr.map((vt, i) => Math.max(vBotArr[i] + 0.005, Math.min(vBandTopArr[i] - 0.005, vt - medBotV)));
    }

    const SAMPLES = 33;
    const u = new Array(SAMPLES);
    const vTop = new Array(SAMPLES);
    const vBot = new Array(SAMPLES);
    const vBandTop = new Array(SAMPLES);
    const vBandBot = new Array(SAMPLES);
    for (let k = 0; k < SAMPLES; k++) {
      const t = k / (SAMPLES - 1);
      u[k] = interpArr(uArr, t);
      vTop[k] = interpArr(vTopArr, t);
      vBot[k] = interpArr(vBotArr, t);
      vBandTop[k] = interpArr(vBandTopArr, t);
      vBandBot[k] = interpArr(vBandBotArr, t);
    }

    const axisRes = buildWingAxisAndDetail(side, trimmed, wingMedRgb);
    return {
      u,
      vTop,
      vBot,
      vBandTop,
      vBandBot,
      hasBand,
      bandStartFrac,
      hasDetail: axisRes.hasDetail,
      detailOnlyAtCuff: axisRes.detailOnlyAtCuff,
      wingRgb: wingMedRgb,
      trace: axisRes.trace,
    };
  };

  const left = hasLeftWingExt ? traceWing(xSeamL, xMin, -1, -1, leftWingRgb) : null;
  const right = hasRightWingExt ? traceWing(xSeamR, xMax, 1, 1, rightWingRgb) : null;
  // Ignore unilateral wrist-tip cuff cutout artifacts (e.g. Sherwani right-cuff tag) when the opposite wing is clean
  const unilateralCuffArtifact =
    Boolean(left?.hasDetail !== right?.hasDetail) &&
    ((left?.hasDetail && left?.detailOnlyAtCuff) || (right?.hasDetail && right?.detailOnlyAtCuff));
  const hasSleeveDetail = !unilateralCuffArtifact && Boolean(left?.hasDetail || right?.hasDetail);

  // Detect 2D flat-lay neck-hole / brand-tag end (`vCleanYokeTop`) so collared shirt torso chest UVs
  // exclude dark cutout interior shadows, and extract symmetric contrast collar tipping/buttons info.
  let vCleanYokeTop = Math.min(vTorsoTop, 0.845);
  let collarInfo = null;
  if (torsoRgb) {
    const tLum = 0.299 * torsoRgb[0] + 0.587 * torsoRgb[1] + 0.114 * torsoRgb[2];
    const yokeScanL = Math.max(0, xCenterPx - Math.floor(trunkWPx * 0.22));
    const yokeScanR = Math.min(w - 1, xCenterPx + Math.floor(trunkWPx * 0.22));
    const yScanMax = Math.min(h - 1, Math.floor(h * 0.24));
    let yHoleEnd = yTorsoTopPx;
    const tipR = [], tipG = [], tipB = [];
    let tipL = 0, tipRCount = 0, wingChecked = 0;

    for (let y = yTorsoTopPx; y <= yScanMax; y++) {
      const row = y * w;
      let holeOrShadowHits = 0;
      for (let x = yokeScanL; x <= yokeScanR; x += 2) {
        const o = (row + x) * 4;
        const a = rgba[o + 3];
        const inCenterHole = Math.abs(x - xCenterPx) <= Math.max(4, Math.floor(trunkWPx * 0.14));
        if (a < 150) {
          if (inCenterHole) holeOrShadowHits += 2;
          continue;
        }
        const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
        const dPal = distToTorsoPalette(r, g, b);
        if (dPal >= 40) {
          holeOrShadowHits++;
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const distFromCtr = Math.abs(x - xCenterPx);
          if (
            y >= yTorsoTopPx + Math.floor(h * 0.08) &&
            y <= Math.floor(h * 0.20) &&
            distFromCtr >= Math.floor(trunkWPx * 0.15) &&
            distFromCtr <= Math.floor(trunkWPx * 0.34) &&
            Math.abs(lum - tLum) >= 72 &&
            dPal >= 78
          ) {
            tipR.push(r); tipG.push(g); tipB.push(b);
            if (x < xCenterPx) tipL++;
            else tipRCount++;
          }
        }
        if (Math.abs(x - xCenterPx) >= Math.floor(trunkWPx * 0.08)) wingChecked++;
      }
      if (holeOrShadowHits >= 2) yHoleEnd = y;
    }

    if (yHoleEnd > yTorsoTopPx + 2) {
      vCleanYokeTop = Math.max(0.75, Math.min(0.845, 1.0 - (yHoleEnd + Math.max(4, Math.round(h * 0.015))) / h));
    }

    const tipFrac = wingChecked > 0 ? tipR.length / wingChecked : 0;
    const hasTipping =
      tipL >= 4 &&
      tipRCount >= 4 &&
      tipFrac >= 0.015 &&
      tipFrac <= 0.34;
    collarInfo = {
      hasTipping,
      stripeRgb: hasTipping ? [medArr(tipR), medArr(tipG), medArr(tipB)] : null,
    };
  }

  if (!left && !right && !placketDetected && (uTorsoR - uTorsoL) > 0.88) return null;

  // Detect protruding hood dome & contrasting hood-interior / neck-tag cavity (`vHoodCollarTop`)
  // so 3D front chest UVs start cleanly at the neckline/collar seam without projecting the rear hood onto the chest.
  const hoodScanMaxY = Math.min(h - 1, Math.floor(h * 0.68));
  const rawSpanU = new Float64Array(hoodScanMaxY + 1);
  for (let y = 0; y <= hoodScanMaxY; y++) {
    if (rowMinX[y] >= 0 && rowMaxX[y] > rowMinX[y]) {
      rawSpanU[y] = (rowMaxX[y] - rowMinX[y]) / Math.max(1, w - 1);
    }
  }
  const spanU = new Float64Array(hoodScanMaxY + 1);
  for (let y = 0; y <= hoodScanMaxY; y++) {
    let sum = 0;
    let cnt = 0;
    for (let k = Math.max(0, y - 2); k <= Math.min(hoodScanMaxY, y + 2); k++) {
      if (rawSpanU[k] > 0) {
        sum += rawSpanU[k];
        cnt++;
      }
    }
    spanU[y] = cnt > 0 ? sum / cnt : 0;
  }
  let yHoodStart = Math.floor(h * 0.03);
  const hoodStartLim = Math.min(hoodScanMaxY, Math.floor(h * 0.22));
  for (let y = 0; y <= hoodStartLim; y++) {
    if (spanU[y] >= 0.06) {
      yHoodStart = y;
      break;
    }
  }
  const bodySpans = [];
  for (let y = Math.floor(h * 0.36); y <= Math.min(hoodScanMaxY, Math.floor(h * 0.64)); y++) {
    if (spanU[y] > 0.15) bodySpans.push(spanU[y]);
  }
  bodySpans.sort((a, b) => a - b);
  const bodySpanU = bodySpans.length > 0 ? bodySpans[Math.floor(bodySpans.length * 0.75)] : 0.85;
  const hoodTopSpans = [];
  const hoodTopY0 = Math.min(hoodScanMaxY, yHoodStart + Math.floor(h * 0.02));
  const hoodTopY1 = Math.min(hoodScanMaxY, yHoodStart + Math.floor(h * 0.12));
  for (let y = hoodTopY0; y <= hoodTopY1; y++) {
    if (spanU[y] >= 0.06) hoodTopSpans.push(spanU[y]);
  }
  hoodTopSpans.sort((a, b) => a - b);
  const hoodTopSpanU = hoodTopSpans.length > 0 ? hoodTopSpans[Math.floor(hoodTopSpans.length * 0.5)] : 0;

  let hasProtrudingHood = false;
  let yCollarCut = yTorsoTopPx;
  if (hoodTopSpanU > 0.05 && hoodTopSpanU < bodySpanU * 0.68) {
    const flareTarget = hoodTopSpanU + 0.30 * (bodySpanU - hoodTopSpanU);
    let yFlare = -1;
    const flareScanStart = Math.max(yHoodStart + Math.floor(h * 0.06), Math.floor(h * 0.08));
    for (let y = flareScanStart; y <= Math.min(hoodScanMaxY, Math.floor(h * 0.48)); y++) {
      if (spanU[y] >= flareTarget) {
        yFlare = y;
        break;
      }
    }
    if (yFlare >= 0) {
      let minHoodSpanU = hoodTopSpanU;
      for (let y = Math.max(yHoodStart, Math.floor(h * 0.04)); y <= yFlare; y++) {
        if (spanU[y] > 0.05 && spanU[y] < minHoodSpanU) {
          minHoodSpanU = spanU[y];
        }
      }
      const cutThreshold = minHoodSpanU + 0.16 * (bodySpanU - minHoodSpanU);
      let yCutRaw = Math.round(h * 0.20);
      for (let y = yFlare; y >= Math.max(yHoodStart, Math.floor(h * 0.08)); y--) {
        if (spanU[y] > 0 && spanU[y] <= cutThreshold) {
          yCutRaw = y;
          break;
        }
      }
      yCollarCut = Math.max(Math.round(h * 0.14), Math.min(Math.round(h * 0.44), Math.max(yCutRaw, yFlare)));
      hasProtrudingHood = true;
    }
  }

  if (torsoRgb) {
    // Build clean mid/lower-chest palette strictly below any hood opening (y >= 44% H)
    // so upper hood interior pixels never pollute the torso reference colors.
    const chestPalette = [];
    const chY0 = Math.floor(h * 0.44);
    const chY1 = Math.floor(h * 0.84);
    for (let y = chY0; y < chY1; y += Math.max(1, Math.floor((chY1 - chY0) / 14))) {
      const row = y * w;
      for (let x = xSeamL + tPadX; x <= xSeamR - tPadX; x += Math.max(1, Math.floor(trunkWPx / 12))) {
        if (Math.abs(x - xCenterPx) < tPlackPad && trunkWPx >= 36) continue;
        const o = (row + x) * 4;
        if (rgba[o + 3] >= 185) {
          chestPalette.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
        }
      }
    }
    const distToChest = (r, g, b) => {
      if (!chestPalette.length) {
        return Math.hypot(r - torsoRgb[0], g - torsoRgb[1], b - torsoRgb[2]);
      }
      let best = Infinity;
      for (let i = 0; i < chestPalette.length; i++) {
        const p = chestPalette[i];
        const d = Math.hypot(r - p[0], g - p[1], b - p[2]);
        if (d < best) best = d;
      }
      return best;
    };

    const cavHalfFrac = hasProtrudingHood ? 0.24 : 0.16;
    const cavL = Math.max(0, xCenterPx - Math.floor(trunkWPx * cavHalfFrac));
    const cavR = Math.min(w - 1, xCenterPx + Math.floor(trunkWPx * cavHalfFrac));
    const cavMaxY = Math.min(h - 1, Math.floor(h * (hasProtrudingHood ? 0.44 : 0.42)));
    const cavStartY = Math.max(0, Math.min(cavMaxY, hasProtrudingHood ? yCollarCut : yTorsoTopPx));
    const minContrastRatio = hasProtrudingHood ? 0.26 : 0.40;
    let yInteriorEnd = -1;
    let cleanStreak = 0;
    for (let y = cavStartY; y <= cavMaxY; y++) {
      const row = y * w;
      let samples = 0;
      let contrastOrTrans = 0;
      for (let x = cavL; x <= cavR; x += Math.max(1, Math.floor((cavR - cavL) / 18))) {
        const o = (row + x) * 4;
        samples++;
        if (rgba[o + 3] < 150 || distToChest(rgba[o], rgba[o + 1], rgba[o + 2]) >= 45) {
          contrastOrTrans++;
        }
      }
      if (samples >= 3 && contrastOrTrans / samples >= minContrastRatio) {
        yInteriorEnd = y;
        cleanStreak = 0;
      } else if (samples >= 3) {
        cleanStreak++;
        if (cleanStreak >= 5 && yInteriorEnd >= 0) break;
      }
    }
    if (
      yInteriorEnd >= 0 &&
      (hasProtrudingHood ? yInteriorEnd > yCollarCut : yInteriorEnd >= Math.floor(h * 0.14))
    ) {
      yCollarCut = Math.min(Math.round(h * (hasProtrudingHood ? 0.44 : 0.42)), yInteriorEnd);
      hasProtrudingHood = true;
    }
  }

  const vHoodCollarTop = hasProtrudingHood
    ? Math.max(0.52, Math.min(0.86, 1.0 - (yCollarCut + Math.max(2, Math.round(h * 0.015))) / h))
    : null;

  return {
    uTorsoL,
    uTorsoR,
    uTorsoCenter,
    uTorsoHalf,
    vTorsoTop,
    vTorsoBot,
    vCleanYokeTop,
    vHoodCollarTop,
    hasProtrudingHood,
    collarInfo,
    placketDetected,
    hasHangingSleeves,
    isColorBlockedSleeves,
    hasSleeveDetail,
    torsoRgb,
    sleeveRgb,
    sleeveTorsoColorDiff,
    left,
    right,
  };
}

/**
 * Fills transparent canvas margins with clean edge fabric (sampling 2px inside seam)
 * and smoothly bridges interior underarm gaps. NEVER mirrors interior graphics!
 */
export function fillTransparentCanvasMargins(canvas, dominantColor = '#FFFFFF', patterned = false, fabricTile = null, options = {}) {
  if (!canvas || typeof document === 'undefined') return;
  try {
    const W = canvas.width;
    const H = canvas.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, W, H);
    const px = imgData.data;

    const hexColor = (dominantColor || '#CBD5E1').replace('#', '');
    const domR = parseInt(hexColor.substring(0, 2), 16) || 200;
    const domG = parseInt(hexColor.substring(2, 4), 16) || 200;
    const domB = parseInt(hexColor.substring(4, 6), 16) || 200;
    const domLum = 0.299 * domR + 0.587 * domG + 0.114 * domB;
    const isColorBlockedSleeves = Boolean(options?.isColorBlockedSleeves);
    const preserveNeckKeyhole = options?.preserveNeckKeyhole !== false;
    // Never bleed torso fabricTile into outer margins next to contrasting color-blocked sleeves
    const useTileFill = Boolean(
      !isColorBlockedSleeves &&
      fabricTile &&
      fabricTile.data &&
      fabricTile.width >= 8 &&
      fabricTile.height >= 8 &&
      (patterned || fabricTile.isPatterned)
    );
    const tileData = useTileFill ? fabricTile.data : null;
    const tileW = useTileFill ? fabricTile.width : 0;
    const tileH = useTileFill ? fabricTile.height : 0;

    const ALPHA_ON = 120;
    const sampleCleanClothWindow = (row, xStart, xEnd) => {
      const a = Math.max(0, Math.min(xStart, xEnd));
      const b = Math.min(W - 1, Math.max(xStart, xEnd));
      if (isColorBlockedSleeves) {
        // On color-blocked garments (e.g. white torso + navy sleeves, or grey torso + black sleeves),
        // filter bright neutral studio fringe relative to LOCAL window cloth tone rather than blended domLum!
        let minLum = 255;
        const winPx = [];
        for (let sx = a; sx <= b; sx++) {
          const o = row + sx * 4;
          if (px[o + 3] < ALPHA_ON) continue;
          const r = px[o], g = px[o + 1], bl = px[o + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
          if (lum < minLum) minLum = lum;
          winPx.push([r, g, bl, lum, Math.max(r, g, bl) - Math.min(r, g, bl)]);
        }
        if (winPx.length > 0) {
          let sR = 0, sG = 0, sB = 0, sN = 0;
          for (const [r, g, bl, lum, ch] of winPx) {
            if (minLum < 95 && lum > minLum + 105 && ch <= 32) continue;
            sR += r; sG += g; sB += bl; sN++;
          }
          if (sN > 0) return [sR / sN, sG / sN, sB / sN];
          return [winPx[0][0], winPx[0][1], winPx[0][2]];
        }
        return [domR, domG, domB];
      }
      const samples = [];
      for (let sx = a; sx <= b; sx++) {
        const o = row + sx * 4;
        if (px[o + 3] < ALPHA_ON) continue;
        const r = px[o], g = px[o + 1], bl = px[o + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
        const ch = Math.max(r, g, bl) - Math.min(r, g, bl);
        if (!patterned && domLum < 200) {
          const lumCutoff = domLum < 95 ? Math.max(105, domLum + 42) : Math.max(160, domLum + 35);
          if (lum > lumCutoff && (ch <= 48 || Math.hypot(r - domR, g - domG, b - domB) > 75)) {
            continue;
          }
        } else if (domLum < 165 && lum > Math.max(165, domLum + 55)) {
          // Reject isolated bright pearl dots, sequins, or white studio border specks on dark/chromatic garments
          continue;
        }
        samples.push([r, g, bl, lum]);
      }
      if (samples.length > 0) {
        if (domLum < 185 && samples.length >= 4) {
          // Reject top bright outliers (e.g. a white pearl dot near a burgundy skirt edge)
          // by sorting by luminance and averaging the clean body-cloth middle/lower band
          samples.sort((p1, p2) => p1[3] - p2[3]);
          const keepCount = Math.max(2, Math.ceil(samples.length * 0.65));
          let sR = 0, sG = 0, sB = 0;
          for (let k = 0; k < keepCount; k++) {
            sR += samples[k][0]; sG += samples[k][1]; sB += samples[k][2];
          }
          return [sR / keepCount, sG / keepCount, sB / keepCount];
        }
        let sR = 0, sG = 0, sB = 0;
        for (let k = 0; k < samples.length; k++) {
          sR += samples[k][0]; sG += samples[k][1]; sB += samples[k][2];
        }
        return [sR / samples.length, sG / samples.length, sB / samples.length];
      }
      return [domR, domG, domB];
    };
    // Peel any remaining 1-3px white-blended studio perimeter halo (including opaque alpha >= 175
    // on curved armpits, diagonal sleeves, hem corners, and chromatic skirt edges) right before
    // margin filling so the filled cloth meets genuine garment fabric with ZERO trapped white tear line!
    if (domLum < 198) {
      peelWhiteBlendedSilhouetteHalo(px, W, H, domLum, {
        maxPasses: 3,
        alphaFloor: ALPHA_ON,
        bgAlphaCut: ALPHA_ON,
      });
    }
    for (let cy = 0; cy < H; cy++) {
      const row = cy * W * 4;
      let left = -1;
      let right = -1;
      for (let cx = 0; cx < W; cx++) {
        if (px[row + cx * 4 + 3] >= ALPHA_ON) {
          if (left < 0) left = cx;
          right = cx;
        }
      }
      if (left >= 0 && right >= left) {
        const spanW = right - left + 1;
        const inset = spanW >= 24 ? 5 : 3;
        const edgeDepth = domLum < 120 ? 9 : 7;
        const leftSample = Math.min(right, left + edgeDepth);
        const rightSample = Math.max(left, right - edgeDepth);
        const [lR, lG, lB] = sampleCleanClothWindow(row, Math.min(right, left + inset), Math.min(right, leftSample + 6));
        const [rR, rG, rB] = sampleCleanClothWindow(row, Math.max(left, rightSample - 6), Math.max(left, right - inset));

        for (let cx = 0; cx < W; cx++) {
          const o = row + cx * 4;
          if (px[o + 3] < ALPHA_ON) {
            if (cx < left || cx > right) {
              if (useTileFill) {
                const to = ((cy % tileH) * tileW + (cx % tileW)) * 4;
                px[o] = tileData[to];
                px[o + 1] = tileData[to + 1];
                px[o + 2] = tileData[to + 2];
                px[o + 3] = 255;
              } else {
                const baseCol = cx < left ? [lR, lG, lB] : [rR, rG, rB];
                const noise = (((cx * 13 + cy * 7) % 3) - 1) * (domLum < 95 ? 0.5 : 1);
                px[o] = Math.max(0, Math.min(255, Math.round(baseCol[0] + noise)));
                px[o + 1] = Math.max(0, Math.min(255, Math.round(baseCol[1] + noise)));
                px[o + 2] = Math.max(0, Math.min(255, Math.round(baseCol[2] + noise)));
                px[o + 3] = 255;
              }
            } else {
              let gL = cx - 1;
              while (gL > left && px[row + gL * 4 + 3] < ALPHA_ON) gL--;
              let gR = cx + 1;
              while (gR < right && px[row + gR * 4 + 3] < ALPHA_ON) gR++;
              const gapWidth = gR - gL - 1;
              const isNeckKeyhole =
                preserveNeckKeyhole &&
                cy < H * 0.28 &&
                gapWidth >= Math.max(6, Math.floor(W * 0.06)) &&
                gL >= W * 0.25 &&
                gR <= W * 0.75;
              if (isNeckKeyhole) {
                px[o + 3] = 0;
              } else if (useTileFill) {
                const to = ((cy % tileH) * tileW + (cx % tileW)) * 4;
                px[o] = tileData[to];
                px[o + 1] = tileData[to + 1];
                px[o + 2] = tileData[to + 2];
                px[o + 3] = 255;
              } else {
                const winL1 = Math.max(left, gL - 2);
                const winL0 = Math.max(left, winL1 - Math.min(10, Math.max(5, Math.floor(gapWidth * 0.16))));
                const winR0 = Math.min(right, gR + 2);
                const winR1 = Math.min(right, winR0 + Math.min(10, Math.max(5, Math.floor(gapWidth * 0.16))));
                const tGap = (cx - gL) / Math.max(1, gR - gL);

                const [colLR, colLG, colLB] = sampleCleanClothWindow(row, winL0, winL1);
                const [colRR, colRG, colRB] = sampleCleanClothWindow(row, winR0, winR1);

                const baseR = colLR * (1 - tGap) + colRR * tGap;
                const baseG = colLG * (1 - tGap) + colRG * tGap;
                const baseB = colLB * (1 - tGap) + colRB * tGap;

                // Subtle deterministic cloth grain (never alternate cx%2 sL/sR columns which creates dot/stripe moire)
                const grainNoise = (((cx * 17 + cy * 31) % 5) - 2) * (domLum < 95 ? 0.45 : 0.75);

                px[o] = Math.max(0, Math.min(255, Math.round(baseR + grainNoise)));
                px[o + 1] = Math.max(0, Math.min(255, Math.round(baseG + grainNoise)));
                px[o + 2] = Math.max(0, Math.min(255, Math.round(baseB + grainNoise)));
                px[o + 3] = 255;
              }
            }
          }
        }
      } else {
        for (let cx = 0; cx < W; cx++) {
          const o = row + cx * 4;
          px[o] = domR;
          px[o + 1] = domG;
          px[o + 2] = domB;
          px[o + 3] = 255;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } catch (err) {
    console.warn('fillTransparentCanvasMargins failed:', err);
  }
}

/**
 * Resolves a normalized collar style key for conservative geometric interior framing.
 */
function normalizeInteriorCollarStyle(collarStyle, garmentText = '') {
  const s = String(collarStyle || '').toLowerCase().trim();
  if (s === 'open_front') return 'open_front';
  if (s === 'high_neck' || s === 'turtleneck' || s === 'mock_neck' || s === 'strapless' || s === 'sweetheart' || s === 'hood_on') {
    return s;
  }
  if (s === 'v_neck' || s === 'lapel' || s === 'scoop' || s === 'square' || s === 'collared' || s === 'zip_crew' || s === 'crew' || s === 'crew_neck') {
    return s === 'crew_neck' ? 'crew' : s;
  }
  const t = String(garmentText || '').toLowerCase();
  if (/\b(?:turtleneck|mock\s*neck|roll\s*neck|high\s*neck|halter|mandarin|bandhgala|nehru|stand\s*collar)\b|גולף|צווארון\s*(?:גבוה|סיני|מנדרין|עומד)/i.test(t)) return 'high_neck';
  if (/\b(?:strapless|tube\s*top|bandeau|corset|bustier|sweetheart)\b|סטרפלס|מחוך/i.test(t)) return 'strapless';
  if (/\b(?:open[-\s]?front|open\s+cardigan|open\s+kimono|open\s+abaya|open\s+duster|waterfall\s+cardigan|drape\s+front)\b|חזית\s*פתוחה|קרדיגן\s*פתוח|פתוח\s*מלפנים/i.test(t)) {
    return 'open_front';
  }
  if (/\b(?:blazer|suit\s*jacket|sport\s*coat|tuxedo|trench|lapel|overcoat|peacoat|suit\s*vest|waistcoat)\b|בלייזר|מקטורן|טרנץ/i.test(t)) return 'lapel';
  if (/\b(?:v[-\s]?neck|plunge|plunging|deep[-\s]?v|shawl\s*collar|cardigan|wrap|open[-\s]?front)\b|צווארון\s*(?:וי|שאל)|קרדיגן|מעטפת/i.test(t)) return 'v_neck';
  if (/\b(?:scoop|u[-\s]?neck)\b/i.test(t)) return 'scoop';
  if (/\b(?:square\s*neck)\b|צווארון\s*מרובע/i.test(t)) return 'square';
  if (/\b(?:bomber|varsity|zip[-\s]?up|track\s*jacket|windbreaker)\b|בומבר|רוכסן/i.test(t)) return 'zip_crew';
  if (/\b(?:button[-\s]?down|oxford|dress\s*shirt|polo|collared)\b|מכופתרת|פולו|אוקספורד/i.test(t)) return 'collared';
  return 'crew';
}

/**
 * Computes the front neckline rim Y-depth fraction (0 at top collar crest, 1 at lowest center dip)
 * for a given normalized lateral coordinate `uNorm` in [-1 .. +1].
 */
function evalCollarFrameProfile(uNorm, style) {
  const a = Math.min(1, Math.abs(uNorm));
  if (style === 'v_neck' || style === 'lapel') {
    return Math.max(0, 1 - a);
  }
  if (style === 'square') {
    if (a <= 0.72) return 1.0;
    const t = (a - 0.72) / 0.28;
    return Math.max(0, 1 - t * t);
  }
  if (style === 'scoop') {
    return Math.sqrt(Math.max(0, 1 - a * a));
  }
  if (style === 'collared') {
    return Math.max(0, 1 - a * a);
  }
  // crew / zip_crew
  return Math.pow(Math.max(0, 1 - a * a), 0.62);
}

/**
 * Single shared detector for visible garment interiors in front-view product cutouts:
 *  - Tops / outerwear / dresses: inner back lining, hanger loops, and inner brand labels
 *    framed by the front collar/lapel opening (with conservative collar-style geometric fallback).
 *  - Bottoms: recessed inner rear waistband arc / inner tag rising above front waistband rim.
 *  - Shoes (2D view): dark recessed insole/heel lining inside the ankle opening.
 *
 * Returns `{ hasInteriorOpening, source, openingShape, bounds, xCenterPx, vCollarTopRim,
 *            vFrontCollarRim, rimByY, cavityMask }`.
 */
export function detectGarmentInteriorOpening(rgba, w, h, options = {}) {
  const empty = {
    hasInteriorOpening: false,
    source: 'none',
    openingShape: null,
    bounds: null,
    xCenterPx: Math.round((w || 0) * 0.5),
    vCollarTopRim: null,
    vFrontCollarRim: null,
    rimByY: [],
    cavityMask: null,
  };
  if (!rgba || w < 24 || h < 24 || rgba.length < w * h * 4) return empty;

  const rawSlot = String(options.rawSlot || 'top').toLowerCase().trim();
  const topUvLayout = options.topUvLayout || null;
  const collarStyle = normalizeInteriorCollarStyle(options.collarStyle, options.garmentText || '');
  const allowGeometricFallback = options.allowGeometricFallback !== false;

  const lumAt = (x, y) => {
    const o = (y * w + x) * 4;
    return 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
  };
  const medOf = (arr, fb = 0) => {
    if (!arr.length) return fb;
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length * 0.5)];
  };

  // ── 1. BOTTOMS: Recessed inner rear waistband arc / label above front waistband rim ──
  if (rawSlot === 'bottom') {
    const scanMaxY = Math.min(h - 1, Math.floor(h * 0.16));
    const waistL = Math.floor(w * 0.16);
    const waistR = Math.ceil(w * 0.84);
    const midX = Math.round(w * 0.5);

    // Sample representative front fabric palette strictly below the waistband (22%..48% H)
    const palR = [], palG = [], palB = [];
    for (let y = Math.floor(h * 0.22); y <= Math.floor(h * 0.48); y += Math.max(1, Math.floor(h * 0.03))) {
      for (let x = Math.floor(w * 0.24); x <= Math.floor(w * 0.76); x += Math.max(1, Math.floor(w * 0.04))) {
        const o = (y * w + x) * 4;
        if (rgba[o + 3] >= 180) {
          palR.push(rgba[o]); palG.push(rgba[o + 1]); palB.push(rgba[o + 2]);
        }
      }
    }
    if (palR.length < 4) return empty;
    const refRgb = [medOf(palR), medOf(palG), medOf(palB)];
    const refLum = 0.299 * refRgb[0] + 0.587 * refRgb[1] + 0.114 * refRgb[2];

    // Find topmost opaque row of outer left/right waist corners vs central interior arc
    let yWaistTop = 0;
    for (let y = 0; y <= scanMaxY; y++) {
      let opaCnt = 0;
      for (let x = waistL; x <= waistR; x += 2) {
        if (rgba[(y * w + x) * 4 + 3] >= 150) opaCnt++;
      }
      if (opaCnt >= 4) {
        yWaistTop = y;
        break;
      }
    }

    const cavityMask = new Uint8Array(w * h);
    let hitCount = 0;
    let yBottomPx = yWaistTop;
    let xMinPx = w;
    let xMaxPx = 0;
    const rimByY = [];
    const maxDipY = Math.min(h - 1, yWaistTop + Math.round(h * 0.11));

    for (let y = yWaistTop; y <= maxDipY; y++) {
      const row = y * w;
      let rowOpaqueL = -1;
      let rowOpaqueR = -1;
      for (let x = waistL; x <= waistR; x++) {
        if (rgba[(row + x) * 4 + 3] >= 150) {
          if (rowOpaqueL < 0) rowOpaqueL = x;
          rowOpaqueR = x;
        }
      }
      if (rowOpaqueL < 0 || rowOpaqueR - rowOpaqueL < Math.round(w * 0.22)) continue;
      const innerL = rowOpaqueL + Math.max(4, Math.round((rowOpaqueR - rowOpaqueL) * 0.08));
      const innerR = rowOpaqueR - Math.max(4, Math.round((rowOpaqueR - rowOpaqueL) * 0.08));
      let rowContrast = 0;
      let rowSamples = 0;
      for (let x = innerL; x <= innerR; x++) {
        const o = (row + x) * 4;
        if (rgba[o + 3] < 150) continue;
        rowSamples++;
        const d = Math.hypot(rgba[o] - refRgb[0], rgba[o + 1] - refRgb[1], rgba[o + 2] - refRgb[2]);
        const lum = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
        // Recessed rear inner waistband is noticeably darker/shifted vs front denim/fabric
        if (d >= 36 || (refLum > 60 && lum < refLum - 28)) {
          rowContrast++;
        }
      }
      const isRearWaistRow = rowSamples >= 8 && rowContrast / rowSamples >= 0.42;
      if (isRearWaistRow) {
        rimByY.push({ y, xL: innerL, xR: innerR });
        for (let x = innerL; x <= innerR; x++) {
          const o = (row + x) * 4;
          if (rgba[o + 3] >= 120) {
            cavityMask[row + x] = 1;
            hitCount++;
            if (x < xMinPx) xMinPx = x;
            if (x > xMaxPx) xMaxPx = x;
          }
        }
        yBottomPx = y;
      } else if (hitCount > 0 && y > yBottomPx + 3) {
        break;
      }
    }

    if (hitCount < Math.max(12, Math.round(w * 0.20))) return empty;
    return {
      hasInteriorOpening: true,
      source: 'detected_waist_arc',
      openingShape: 'waist_arc',
      bounds: { x0: xMinPx, y0: yWaistTop, x1: xMaxPx, y1: yBottomPx },
      xCenterPx: midX,
      vCollarTopRim: Math.max(0, Math.min(1, 1 - yWaistTop / h)),
      vFrontCollarRim: Math.max(0.76, Math.min(0.97, 1 - (yBottomPx + 2) / h)),
      rimByY,
      cavityMask,
    };
  }

  // ── 2. SHOES (2D view): Recessed dark insole / inner heel opening above front vamp ──
  if (rawSlot === 'shoes') {
    const boxes = Array.isArray(options.shoeBoxes) && options.shoeBoxes.length
      ? options.shoeBoxes
      : [{ x: 0, y: 0, w, h }];
    const cavityMask = new Uint8Array(w * h);
    let totalMarked = 0;
    let gx0 = w, gy0 = h, gx1 = 0, gy1 = 0;
    for (const bx of boxes) {
      const bx0 = Math.max(0, Math.floor(bx.x || 0));
      const by0 = Math.max(0, Math.floor(bx.y || 0));
      const bw = Math.min(w - bx0, Math.floor(bx.w || w));
      const bh = Math.min(h - by0, Math.floor(bx.h || h));
      if (bw < 16 || bh < 16) continue;
      // Sample exterior upper color from lower-mid body (48%..78% height of shoe box)
      const uR = [], uG = [], uB = [];
      for (let y = by0 + Math.floor(bh * 0.48); y < by0 + Math.floor(bh * 0.78); y += 2) {
        for (let x = bx0 + Math.floor(bw * 0.16); x < bx0 + Math.floor(bw * 0.84); x += 2) {
          const o = (y * w + x) * 4;
          if (rgba[o + 3] >= 180) {
            uR.push(rgba[o]); uG.push(rgba[o + 1]); uB.push(rgba[o + 2]);
          }
        }
      }
      if (uR.length < 4) continue;
      const extLum = 0.299 * medOf(uR) + 0.587 * medOf(uG) + 0.114 * medOf(uB);
      if (extLum < 55) continue; // Skip solid black shoes to avoid eating outer leather
      const scanEndY = by0 + Math.floor(bh * 0.40);
      for (let y = by0; y <= scanEndY; y++) {
        const row = y * w;
        let oL = -1, oR = -1;
        for (let x = bx0; x < bx0 + bw; x++) {
          if (rgba[(row + x) * 4 + 3] >= 150) {
            if (oL < 0) oL = x;
            oR = x;
          }
        }
        if (oL < 0 || oR - oL < 10) continue;
        const padX = Math.max(3, Math.round((oR - oL) * 0.16));
        for (let x = oL + padX; x <= oR - padX; x++) {
          const o = (row + x) * 4;
          if (rgba[o + 3] < 140) continue;
          const lum = lumAt(x, y);
          // Dark recessed heel/insole cavity inside lighter shoe collar walls
          if (lum < Math.min(extLum - 38, 92)) {
            cavityMask[row + x] = 1;
            totalMarked++;
            if (x < gx0) gx0 = x;
            if (x > gx1) gx1 = x;
            if (y < gy0) gy0 = y;
            if (y > gy1) gy1 = y;
          }
        }
      }
    }
    if (totalMarked < 18) return empty;
    return {
      hasInteriorOpening: true,
      source: 'detected_shoe_opening',
      openingShape: 'shoe_opening',
      bounds: { x0: gx0, y0: gy0, x1: gx1, y1: gy1 },
      xCenterPx: Math.round(0.5 * (gx0 + gx1)),
      vCollarTopRim: Math.max(0, Math.min(1, 1 - gy0 / h)),
      vFrontCollarRim: Math.max(0, Math.min(1, 1 - gy1 / h)),
      rimByY: [],
      cavityMask,
    };
  }

  // ── 3. TOPS / OUTERWEAR / DRESSES: Collar interior, hanger loop, and inner brand label ──
  if (
    collarStyle === 'high_neck' ||
    collarStyle === 'turtleneck' ||
    collarStyle === 'mock_neck' ||
    collarStyle === 'strapless' ||
    collarStyle === 'sweetheart' ||
    collarStyle === 'hood_on'
  ) {
    return empty;
  }
  // On embellished/embroidered/lace/off-shoulder ball gowns, a dark embroidered bodice above
  // a lighter satin skirt must never be misclassified as a dark interior collar cavity.
  if (
    rawSlot === 'dress' &&
    /(?:ball[\s_-]*gown|ballgown|off[\s_-]*(?:the[\s_-]*)?shoulder|embellish(?:ed|ment)?|embroider(?:ed|y)?|beaded|sequin(?:ed)?|rhinestone|\blace\b|sweetheart|שמלת\s*נשף|רקמה|תחרה|משובצת)/iu.test(
      String(options.garmentText || '')
    )
  ) {
    return empty;
  }

  // Resolve torso center and trunk width strictly below the collar opening (42%..72% H)
  let xCenterPx = topUvLayout && Number.isFinite(topUvLayout.uTorsoCenter)
    ? Math.round(topUvLayout.uTorsoCenter * w)
    : Math.round(w * 0.5);
  let trunkWPx = topUvLayout && Number.isFinite(topUvLayout.uTorsoL) && Number.isFinite(topUvLayout.uTorsoR)
    ? Math.round((topUvLayout.uTorsoR - topUvLayout.uTorsoL) * w)
    : Math.round(w * 0.52);

  if (!topUvLayout || trunkWPx < w * 0.20) {
    const midLs = [], midRs = [];
    for (let y = Math.floor(h * 0.42); y <= Math.floor(h * 0.72); y += Math.max(1, Math.floor(h * 0.03))) {
      const row = y * w;
      let mn = -1, mx = -1;
      for (let x = 0; x < w; x++) {
        if (rgba[(row + x) * 4 + 3] >= 150) {
          if (mn < 0) mn = x;
          mx = x;
        }
      }
      if (mn >= 0 && mx - mn > w * 0.22) {
        midLs.push(mn);
        midRs.push(mx);
      }
    }
    if (midLs.length >= 2) {
      const mL = medOf(midLs);
      const mR = medOf(midRs);
      xCenterPx = Math.round(0.5 * (mL + mR));
      trunkWPx = Math.max(Math.round(w * 0.26), Math.round((mR - mL) * 0.76));
    }
  }
  xCenterPx = Math.max(Math.floor(w * 0.22), Math.min(Math.ceil(w * 0.78), xCenterPx));
  trunkWPx = Math.max(Math.round(w * 0.24), Math.min(Math.round(w * 0.88), trunkWPx));

  // Sample clean front chest fabric palette (38%..76% H, skipping center zipper/placket strip)
  const palSamples = [];
  const pX0 = Math.max(0, xCenterPx - Math.floor(trunkWPx * 0.36));
  const pX1 = Math.min(w - 1, xCenterPx + Math.floor(trunkWPx * 0.36));
  const placketSkip = Math.max(3, Math.floor(trunkWPx * 0.08));
  for (let y = Math.floor(h * 0.38); y <= Math.floor(h * 0.76); y += Math.max(1, Math.floor(h * 0.035))) {
    const row = y * w;
    for (let x = pX0; x <= pX1; x += Math.max(1, Math.floor(trunkWPx * 0.045))) {
      if (Math.abs(x - xCenterPx) < placketSkip) continue;
      const o = (row + x) * 4;
      if (rgba[o + 3] >= 185) {
        palSamples.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
      }
    }
  }
  if (palSamples.length < 6) return empty;
  const bodyR = medOf(palSamples.map((p) => p[0]));
  const bodyG = medOf(palSamples.map((p) => p[1]));
  const bodyB = medOf(palSamples.map((p) => p[2]));
  const bodyLum = 0.299 * bodyR + 0.587 * bodyG + 0.114 * bodyB;
  const distToBody = (r, g, b) => {
    let best = Infinity;
    for (let i = 0; i < palSamples.length; i++) {
      const p = palSamples[i];
      const d = Math.hypot(r - p[0], g - p[1], b - p[2]);
      if (d < best) best = d;
    }
    return best;
  };

  // Locate top outer collar-wall crest (`yCollarCrest`) near center-left/right shoulders
  // (skips thin floating hanger hooks above the neckline).
  const isLapelOrV = collarStyle === 'v_neck' || collarStyle === 'lapel';
  const shoulderOffMin = Math.max(4, Math.round(trunkWPx * 0.12));
  const shoulderOffMax = Math.max(shoulderOffMin + 4, Math.round(trunkWPx * 0.26));
  const crestYs = [];
  for (let side = -1; side <= 1; side += 2) {
    for (let dx = shoulderOffMin; dx <= shoulderOffMax; dx += 2) {
      const sx = xCenterPx + side * dx;
      if (sx < 0 || sx >= w) continue;
      for (let y = 0; y < Math.floor(h * 0.36); y++) {
        if (rgba[(y * w + sx) * 4 + 3] >= 165) {
          crestYs.push(y);
          break;
        }
      }
    }
  }
  const yCollarCrest = crestYs.length >= 2 ? medOf(crestYs) : Math.floor(h * 0.04);

  // Full-height open-front garments (open-front cardigans, kimonos, dusters, open abayas):
  // carves the entire vertical center opening from top collar to bottom hem so the interior
  // back wall never covers the avatar's base tee, waistband, or trousers in 2D worn view.
  if (collarStyle === 'open_front') {
    const notchLs = [];
    const notchRs = [];
    const minNotchHalf = Math.max(3, Math.round(trunkWPx * 0.05));
    const maxNotchHalf = Math.round(trunkWPx * 0.24);
    const panelReach = Math.round(trunkWPx * 0.35);
    for (let y = Math.floor(h * 0.86); y < h; y++) {
      const row = y * w;
      if (rgba[(row + xCenterPx) * 4 + 3] >= 120) continue;
      let nl = -1;
      for (let x = xCenterPx; x >= Math.max(0, xCenterPx - panelReach); x--) {
        if (rgba[(row + x) * 4 + 3] >= 165) {
          nl = x;
          break;
        }
      }
      let nr = -1;
      for (let x = xCenterPx; x <= Math.min(w - 1, xCenterPx + panelReach); x++) {
        if (rgba[(row + x) * 4 + 3] >= 165) {
          nr = x;
          break;
        }
      }
      if (nl >= 0 && nr > nl) {
        const hw = (nr - nl) * 0.5;
        if (hw >= minNotchHalf && hw <= maxNotchHalf) {
          notchLs.push(nl);
          notchRs.push(nr);
        }
      }
    }
    const detectedNotch = notchLs.length >= 2;
    let xLeftPx;
    let xRightPx;
    if (detectedNotch) {
      xLeftPx = Math.max(0, Math.round(medOf(notchLs)) + 1);
      xRightPx = Math.min(w - 1, Math.round(medOf(notchRs)) - 1);
    } else {
      const halfW = Math.max(4, Math.round(trunkWPx * 0.135));
      xLeftPx = Math.max(0, xCenterPx - halfW);
      xRightPx = Math.min(w - 1, xCenterPx + halfW);
    }
    const baseHalfW = Math.max(2, Math.round((xRightPx - xLeftPx) * 0.5));
    const topHalfW = Math.max(baseHalfW, Math.round(baseHalfW * 1.05));
    const yTopFlareEnd = yCollarCrest + Math.round(h * 0.04);
    const cavityMask = new Uint8Array(w * h);
    const rimByY = [];
    for (let y = 0; y < h; y++) {
      const row = y * w;
      const hw = y < yTopFlareEnd ? topHalfW : baseHalfW;
      const xL = Math.max(0, xCenterPx - hw);
      const xR = Math.min(w - 1, xCenterPx + hw);
      let rowL = -1;
      let rowR = -1;
      for (let x = xL; x <= xR; x++) {
        if (rgba[(row + x) * 4 + 3] >= 35) {
          cavityMask[row + x] = 1;
          if (rowL < 0) rowL = x;
          rowR = x;
        }
      }
      if (rowL >= 0 && rowR >= rowL) {
        rimByY.push({ y, xL: rowL, xR: rowR });
      }
    }
    return {
      hasInteriorOpening: true,
      isFullHeightOpenFront: true,
      source: detectedNotch ? 'detected_open_front_notch' : 'geometric_open_front',
      openingShape: 'open_front',
      bounds: { x0: Math.max(0, xCenterPx - topHalfW), y0: 0, x1: Math.min(w - 1, xCenterPx + topHalfW), y1: h - 1 },
      xCenterPx,
      vCollarTopRim: 0.96,
      vFrontCollarRim: null,
      rimByY,
      cavityMask,
    };
  }

  const lowerGarmentTxt = String(options.garmentText || '').toLowerCase();
  const isBraletteStyle = Boolean(
    /(?:^|[^\p{L}\p{N}])(?:bralettes?|sports[\s_-]*bras?|bikini[\s_-]*tops?|bra\s*tops?|ברלט|חזיית\s*ספורט)(?=$|[^\p{L}\p{N}])/iu.test(lowerGarmentTxt)
  );
  const isDeepBraletteV = Boolean(isBraletteStyle && isLapelOrV);
  const isTailoredBlazerStyle = Boolean(
    isLapelOrV &&
    !/\b(?:mandarin|bandhgala|nehru|stand\s*collar|bomber|zip[-\s]?up|windbreaker|trench|overcoat|peacoat)\b|מנדרין|בומבר|רוכסן|טרנץ/i.test(lowerGarmentTxt) &&
    /\b(?:blazer|suit\s*jacket|sport\s*coat|tuxedo|suit\s*vest|waistcoat)\b|בלייזר|מקטורן/i.test(lowerGarmentTxt)
  );
  const isButtonedCardiganOrWrap = Boolean(
    isLapelOrV &&
    !isTailoredBlazerStyle &&
    !isDeepBraletteV &&
    /\b(?:cardigan|wrap\s*(?:top|dress|blouse|sweater)|plunge|deep[-\s]?v)\b|קרדיגן|מעטפת/i.test(lowerGarmentTxt)
  );

  // For strapped V-neck bralettes/sports bras, measure the widest central transparent gap
  // between the two opaque shoulder straps near the top of the cutout so the V-neck opening
  // starts right at the real inner strap edges (never eating into the straps themselves).
  let braletteStrapInnerL = -1;
  let braletteStrapInnerR = -1;
  let braletteStrapTopY = yCollarCrest;
  if (isDeepBraletteV) {
    const topScanEnd = Math.min(h - 1, Math.max(4, Math.round(h * 0.12)));
    let bestSpan = 0;
    for (let y = 0; y <= topScanEnd; y++) {
      const row = y * w;
      if (rgba[(row + xCenterPx) * 4 + 3] >= 150) continue;
      let innerL = -1;
      for (let x = xCenterPx; x >= 0; x--) {
        if (rgba[(row + x) * 4 + 3] >= 150) {
          innerL = x;
          break;
        }
      }
      let innerR = -1;
      for (let x = xCenterPx; x < w; x++) {
        if (rgba[(row + x) * 4 + 3] >= 150) {
          innerR = x;
          break;
        }
      }
      if (innerL >= 0 && innerR > innerL + 6) {
        // Confirm each side has a real shoulder strap outer edge (so we can clamp inside strap midpoint)
        let outerL = innerL;
        while (outerL > 0 && rgba[(row + outerL - 1) * 4 + 3] >= 150) outerL--;
        let outerR = innerR;
        while (outerR < w - 1 && rgba[(row + outerR + 1) * 4 + 3] >= 150) outerR++;
        const leftStrapW = innerL - outerL + 1;
        const rightStrapW = outerR - innerR + 1;
        const span = innerR - innerL;
        if (leftStrapW >= 2 && rightStrapW >= 2 && span > bestSpan && span <= Math.round(w * 0.78)) {
          bestSpan = span;
          // Nudge 1-2px into the inner strap rim without ever crossing either strap's centerline
          const safeL = Math.max(Math.round(outerL + leftStrapW * 0.60), innerL - 2);
          const safeR = Math.min(Math.round(outerR - rightStrapW * 0.60), innerR + 2);
          braletteStrapInnerL = safeL;
          braletteStrapInnerR = safeR;
          if (y < braletteStrapTopY) braletteStrapTopY = y;
        }
      }
    }
  }
  const hasBraletteStrapSpan = braletteStrapInnerL >= 0 && braletteStrapInnerR > braletteStrapInnerL + 8;
  const braletteStrapHalfW = hasBraletteStrapSpan
    ? Math.max(8, Math.round(0.5 * (braletteStrapInnerR - braletteStrapInnerL)))
    : Math.max(8, Math.round(trunkWPx * 0.32));

  const scanFrac = isDeepBraletteV
    ? 0.72
    : (isTailoredBlazerStyle
        ? 0.54
        : (isButtonedCardiganOrWrap ? 0.44 : (isLapelOrV ? 0.34 : 0.25)));
  const yScanLimit = Math.min(h - 1, (isDeepBraletteV ? braletteStrapTopY : yCollarCrest) + Math.round(h * scanFrac));
  const maxHalfCollarW = isDeepBraletteV
    ? Math.max(8, Math.min(Math.round(w * 0.38), braletteStrapHalfW))
    : Math.max(8, Math.round(trunkWPx * (isTailoredBlazerStyle ? 0.23 : (isLapelOrV ? 0.21 : 0.185))));
  const minHalfCollarW = Math.max(5, Math.round(trunkWPx * 0.075));

  // Scan rows from yCollarCrest downward for genuine interior cues:
  // (a) transparent neck keyhole / hanger gap between opaque collar walls
  // (b) contrasting inner brand label (dark patch on light/mid garment, or light tag on dark garment)
  // (c) recessed interior shadow/lining shifted vs outer chest fabric (including dark satin lining
  //     inside dark navy/charcoal/black blazers & subtle shadowed linings inside V-necks)
  let cueCount = 0;
  let yCueTop = yScanLimit;
  let yCueBot = yCollarCrest;
  let xCueMin = xCenterPx;
  let xCueMax = xCenterPx;
  const cueMask = new Uint8Array(w * h);

  const isCuePixel = (o) => {
    const a = rgba[o + 3];
    if (a < 150) return true; // transparent keyhole or hanger gap
    const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const dPal = distToBody(r, g, b);
    // Dark inner brand label / recessed cavity shadow on light or mid-tone garments
    if (bodyLum >= 60 && (dPal >= 38 || lum < bodyLum - 32)) return true;
    // On dark V-neck/lapel garments (navy/charcoal/black blazers), inner satin lining is often
    // +13..+30 lum brighter or -12 lum darker than matte outer wool.
    if (bodyLum < 60) {
      if (isLapelOrV && (dPal >= 20 || lum > bodyLum + 13 || lum < bodyLum - 12)) return true;
      if (dPal >= 42 && lum > bodyLum + 32) return true;
    }
    return false;
  };

  let cleanRowStreak = 0;
  const maxCleanStreak = isDeepBraletteV ? 10 : (isTailoredBlazerStyle ? 7 : 4);
  for (let y = yCollarCrest; y <= yScanLimit; y++) {
    const row = y * w;
    // Verify BOTH left and right outer collar/shoulder walls are opaque at this row
    let hasLeftWall = false;
    let hasRightWall = false;
    for (let dx = Math.round(maxHalfCollarW * 0.72); dx <= Math.round(trunkWPx * 0.36); dx += 2) {
      const lx = xCenterPx - dx;
      const rx = xCenterPx + dx;
      if (lx >= 0 && rgba[(row + lx) * 4 + 3] >= 165) hasLeftWall = true;
      if (rx < w && rgba[(row + rx) * 4 + 3] >= 165) hasRightWall = true;
    }
    if (!hasLeftWall || !hasRightWall) continue;

    // For deep V-neck/lapel garments, taper the search corridor smoothly toward center
    // below 26% H so outer chest pockets / lapel notches never get swept into the cavity.
    const tDown = Math.max(0, (y - yCollarCrest) / Math.max(1, yScanLimit - yCollarCrest));
    const rowHalfLimit = isLapelOrV
      ? Math.max(4, Math.round(maxHalfCollarW * (1 - 0.78 * Math.max(0, (tDown - 0.18) / 0.82))))
      : maxHalfCollarW;
    const corL = Math.max(0, xCenterPx - rowHalfLimit);
    const corR = Math.min(w - 1, xCenterPx + rowHalfLimit);
    let rowHits = 0;
    let rowMinX = corR;
    let rowMaxX = corL;
    for (let x = corL; x <= corR; x++) {
      const o = (row + x) * 4;
      if (isCuePixel(o)) {
        // Confirm pixel is enclosed (not leaking onto transparent outer background outside shoulder)
        const distC = Math.abs(x - xCenterPx);
        if (distC <= rowHalfLimit * 0.96) {
          cueMask[row + x] = 1;
          rowHits++;
          if (x < rowMinX) rowMinX = x;
          if (x > rowMaxX) rowMaxX = x;
        }
      }
    }
    // Confirm rowHits is bounded inside the outer collar walls and NOT a full-width
    // horizontal patterned stripe/yoke (e.g. navy Fair Isle band on a cream sweater).
    let outerCueHits = 0;
    let outerSamples = 0;
    for (let side = -1; side <= 1; side += 2) {
      for (let dx = maxHalfCollarW + 2; dx <= Math.round(trunkWPx * 0.44); dx += 2) {
        const ox = xCenterPx + side * dx;
        if (ox < 0 || ox >= w) continue;
        const oOut = (row + ox) * 4;
        if (rgba[oOut + 3] < 165) continue;
        outerSamples++;
        if (isCuePixel(oOut)) outerCueHits++;
      }
    }
    const isHorizontalBandStripe = outerSamples >= 6 && outerCueHits / outerSamples >= 0.45;
    if (isHorizontalBandStripe) {
      if (cueCount > 0) {
        cleanRowStreak++;
        if (cleanRowStreak >= 2) break;
      }
      continue;
    }
    const minHitsForRow = Math.max(isLapelOrV && tDown > 0.45 ? 2 : 3, Math.round(trunkWPx * (isLapelOrV && tDown > 0.45 ? 0.015 : 0.035)));
    if (rowHits >= minHitsForRow) {
      cleanRowStreak = 0;
      cueCount += rowHits;
      if (y < yCueTop) yCueTop = y;
      if (y > yCueBot) yCueBot = y;
      if (rowMinX < xCueMin) xCueMin = rowMinX;
      if (rowMaxX > xCueMax) xCueMax = rowMaxX;
    } else if (cueCount > 0) {
      cleanRowStreak++;
      // Stop right at the front collar rim / top button / zipper start
      if (cleanRowStreak >= maxCleanStreak) break;
    }
  }

  // Straight-diagonal lapel/wrap V-edge scorer for tailored blazers, suit jackets, tuxedos,
  // waistcoats, AND deep V-neck bralettes: integrates horizontal luminance gradients along
  // candidate diagonal V-pairs down to `(xCenter, yApex)`. Immune to vertical inner-lining
  // creases and low-contrast white-on-white or dark-on-dark inner back panels!
  let yLapelEdgeBot = -1;
  if (isTailoredBlazerStyle || isDeepBraletteV) {
    const yBaseCrest = isDeepBraletteV ? braletteStrapTopY : yCollarCrest;
    const yVTop = yBaseCrest + Math.max(2, Math.round(h * 0.04));
    const halfTopCandidates = isDeepBraletteV
      ? [
          Math.max(minHalfCollarW, Math.round(braletteStrapHalfW * 0.90)),
          Math.max(minHalfCollarW, braletteStrapHalfW),
          Math.min(Math.round(w * 0.38), Math.round(braletteStrapHalfW * 1.08)),
        ]
      : [
          Math.max(minHalfCollarW, Math.round(trunkWPx * 0.14)),
          Math.max(minHalfCollarW, Math.round(trunkWPx * 0.175)),
          Math.max(minHalfCollarW, Math.round(trunkWPx * 0.21)),
        ];
    const yMinCand = yBaseCrest + Math.round(h * (isDeepBraletteV ? 0.44 : 0.36));
    const yMaxCand = Math.min(h - 3, yBaseCrest + Math.round(h * (isDeepBraletteV ? 0.74 : 0.54)));
    const gradFloor = isDeepBraletteV ? 7.5 : (bodyLum < 70 ? 6.0 : 9.0);
    let bestScore = 0;
    let bestApex = -1;
    for (let yApex = yMinCand; yApex <= yMaxCand; yApex += Math.max(1, Math.round(h * 0.015))) {
      const spanY = Math.max(1, yApex - yVTop);
      for (const halfTop of halfTopCandidates) {
        let sumGrad = 0;
        let hitRows = 0;
        let totalRows = 0;
        const stepY = Math.max(1, Math.round(spanY / 28));
        for (let y = yVTop + Math.round(spanY * 0.14); y <= yApex - 2; y += stepY) {
          totalRows++;
          const frac = 1 - (y - yVTop) / spanY;
          const dx = Math.max(2, Math.round(halfTop * frac));
          const lx = xCenterPx - dx;
          const rx = xCenterPx + dx;
          if (lx < 2 || rx >= w - 2) continue;
          const row = y * w;
          if (rgba[(row + lx) * 4 + 3] < 165 || rgba[(row + rx) * 4 + 3] < 165) continue;
          // Peak local horizontal gradient within ±2px of the ideal diagonal line
          let gL = 0;
          let gR = 0;
          for (let ox = -2; ox <= 2; ox++) {
            const gl = Math.abs(lumAt(lx + ox + 1, y) - lumAt(lx + ox - 1, y));
            const gr = Math.abs(lumAt(rx + ox + 1, y) - lumAt(rx + ox - 1, y));
            if (gl > gL) gL = gl;
            if (gr > gR) gR = gr;
          }
          // Penalize flat uniform rows; reward bilateral lapel edges
          const pairG = Math.min(gL, gR) * 0.70 + Math.max(gL, gR) * 0.30;
          if (gL >= gradFloor && gR >= gradFloor) {
            hitRows++;
            sumGrad += Math.min(40, pairG);
          }
        }
        if (totalRows >= 8 && hitRows / totalRows >= 0.58) {
          const avgScore = (sumGrad / totalRows) * (hitRows / totalRows);
          if (avgScore > bestScore) {
            bestScore = avgScore;
            bestApex = yApex;
          }
        }
      }
    }
    if (bestApex > 0 && bestScore >= gradFloor * 0.85) {
      yLapelEdgeBot = bestApex;
    }
  }

  const minCueArea = Math.max(24, Math.round(trunkWPx * h * 0.008));
  const hasStrongCue = (cueCount >= minCueArea && yCueBot > yCueTop + Math.max(4, Math.round(h * 0.025))) || yLapelEdgeBot > yCollarCrest + Math.round(h * 0.24);

  // If no strong contrast/alpha cue exists, fall back to a conservative geometric collar-frame
  // curve matching the garment collar style (per user requirement #2).
  if (!hasStrongCue && !allowGeometricFallback) {
    return empty;
  }

  const source = hasStrongCue ? 'detected_collar_cavity' : 'geometric_fallback';
  const openShape = collarStyle === 'collared' ? 'collared' : (isLapelOrV ? 'v_neck' : (collarStyle === 'scoop' || collarStyle === 'square' ? collarStyle : (collarStyle === 'zip_crew' ? 'zip_crew' : 'round')));

  let xLeftPx;
  let xRightPx;
  let yTopPx;
  let yBotPx;
  if (hasStrongCue) {
    // Expand slightly inside the enclosing collar walls so the entire recessed back-lining frame
    // around an inner brand label (like the bomber jacket's blue circle) is cleanly removed.
    const cueHalfW = cueCount >= minCueArea ? Math.max(xCenterPx - xCueMin, xCueMax - xCenterPx) : Math.round(trunkWPx * 0.16);
    const detectedHalfW = Math.max(
      minHalfCollarW,
      Math.min(maxHalfCollarW, cueHalfW + Math.round(trunkWPx * 0.028))
    );
    if (isDeepBraletteV && hasBraletteStrapSpan) {
      xLeftPx = braletteStrapInnerL;
      xRightPx = braletteStrapInnerR;
    } else {
      xLeftPx = Math.max(0, xCenterPx - detectedHalfW);
      xRightPx = Math.min(w - 1, xCenterPx + detectedHalfW);
    }
    yTopPx = isDeepBraletteV
      ? Math.max(0, Math.min(braletteStrapTopY, yCollarCrest))
      : Math.max(0, Math.min(yCollarCrest, cueCount >= minCueArea ? yCueTop : yCollarCrest));
    // Clamp front neckline rim safely inside garment opening (never cuts into chest graphics on crew tees!)
    const maxAllowedFrac = isDeepBraletteV
      ? 0.72
      : (isTailoredBlazerStyle ? 0.54 : (isButtonedCardiganOrWrap ? 0.44 : (isLapelOrV ? 0.32 : 0.22)));
    const maxAllowedBot = yTopPx + Math.round(h * maxAllowedFrac);
    const minDeepBraletteBot = isDeepBraletteV ? yTopPx + Math.round(h * 0.62) : 0;
    const bestBot = Math.max(yCueBot, yLapelEdgeBot, minDeepBraletteBot);
    yBotPx = Math.min(maxAllowedBot, Math.max(yTopPx + Math.round(h * 0.045), bestBot + 2));
  } else {
    const geoHalfFrac = collarStyle === 'collared'
      ? 0.115
      : (isDeepBraletteV ? 0.31 : (isTailoredBlazerStyle ? 0.175 : (isLapelOrV ? 0.145 : (collarStyle === 'scoop' || collarStyle === 'square' ? 0.15 : 0.125))));
    const geoDepthFrac = collarStyle === 'collared'
      ? 0.055
      : (isDeepBraletteV
          ? 0.66
          : (isTailoredBlazerStyle
              ? 0.44
              : (isButtonedCardiganOrWrap
                  ? 0.30
                  : (collarStyle === 'lapel'
                      ? 0.24
                      : (isLapelOrV
                          ? 0.20
                          : (collarStyle === 'scoop' ? 0.115 : (collarStyle === 'square' ? 0.095 : 0.080)))))));
    if (isDeepBraletteV && hasBraletteStrapSpan) {
      xLeftPx = braletteStrapInnerL;
      xRightPx = braletteStrapInnerR;
      yTopPx = Math.max(0, Math.min(braletteStrapTopY, yCollarCrest));
    } else {
      const geoHalfW = Math.max(minHalfCollarW, Math.round(trunkWPx * geoHalfFrac));
      xLeftPx = Math.max(0, xCenterPx - geoHalfW);
      xRightPx = Math.min(w - 1, xCenterPx + geoHalfW);
      yTopPx = yCollarCrest;
    }
    yBotPx = Math.min(h - 1, yTopPx + Math.max(6, Math.round(h * geoDepthFrac)));
  }

  // Build clean enclosing collar-frame cavityMask using the matched neckline profile
  const cavityMask = new Uint8Array(w * h);
  const rimByY = [];
  const halfSpan = Math.max(2, (xRightPx - xLeftPx) * 0.5);
  const frameMidX = 0.5 * (xLeftPx + xRightPx);
  const totalDepth = Math.max(2, yBotPx - yTopPx);

  for (let y = yTopPx; y <= yBotPx; y++) {
    const row = y * w;
    const tY = (y - yTopPx) / totalDepth;
    let rowL = -1;
    let rowR = -1;
    for (let x = xLeftPx; x <= xRightPx; x++) {
      const uNorm = (x - frameMidX) / halfSpan;
      const profileDepth = isDeepBraletteV
        ? Math.pow(Math.max(0, 1 - Math.min(1, Math.abs(uNorm))), 0.72)
        : evalCollarFrameProfile(uNorm, collarStyle);
      if (tY <= profileDepth) {
        if (rgba[(row + x) * 4 + 3] >= 35 || cueMask[row + x]) {
          cavityMask[row + x] = 1;
          if (rowL < 0) rowL = x;
          rowR = x;
        }
      }
    }
    if (isDeepBraletteV && rowL >= 0 && rowR >= rowL) {
      // Sweep any tiny detached inner-back collar slivers sitting immediately inside the
      // V-neck straps (separated from the solid front strap by a transparent racerback gap).
      const maxSliverW = Math.max(3, Math.round(w * 0.065));
      const sweepSide = (startX, step) => {
        let x = startX;
        let sliverPixels = [];
        for (let k = 0; k < maxSliverW + 4; k++, x += step) {
          if (x < 0 || x >= w) break;
          const a = rgba[(row + x) * 4 + 3];
          if (a >= 35 && !cavityMask[row + x]) {
            sliverPixels.push(x);
          } else if (a < 35 && sliverPixels.length > 0) {
            if (sliverPixels.length <= maxSliverW) {
              for (let si = 0; si < sliverPixels.length; si++) {
                cavityMask[row + sliverPixels[si]] = 1;
              }
            }
            break;
          } else if (sliverPixels.length > maxSliverW) {
            break;
          }
        }
      };
      sweepSide(rowL - 1, -1);
      sweepSide(rowR + 1, 1);
    }
    if (rowL >= 0 && rowR >= rowL) {
      rimByY.push({ y, xL: rowL, xR: rowR });
    }
  }

  // Always include any strongly detected inner cue pixels inside the slightly widened collar box
  if (hasStrongCue) {
    for (let y = yTopPx; y <= yBotPx; y++) {
      const row = y * w;
      for (let x = xLeftPx; x <= xRightPx; x++) {
        if (cueMask[row + x]) {
          cavityMask[row + x] = 1;
        }
      }
    }
  }
  // Clear any thin top horizontal back-collar bridge and upper corner tabs directly above
  // the collar opening (between the enclosing front collar walls) for BOTH detected cavities
  // and geometric fallback curves so solid stand/lapel/crew collars never leave a floating
  // horizontal ribbon or side triangles poking into the avatar's neck in 2D worn view.
  if (yTopPx > 0 && yTopPx <= Math.round(h * 0.16)) {
    const bL = isLapelOrV || collarStyle === 'collared'
      ? Math.max(0, xLeftPx)
      : (hasStrongCue && xCueMax > xCueMin ? Math.max(xLeftPx, xCueMin - 2) : xLeftPx);
    const bR = isLapelOrV || collarStyle === 'collared'
      ? Math.min(w - 1, xRightPx)
      : (hasStrongCue && xCueMax > xCueMin ? Math.min(xRightPx, xCueMax + 2) : xRightPx);
    const yBridgeEnd = Math.min(yBotPx, yTopPx + Math.max(2, Math.round(h * 0.015)));
    for (let y = 0; y < yBridgeEnd; y++) {
      const row = y * w;
      for (let x = bL; x <= bR; x++) {
        if (rgba[(row + x) * 4 + 3] >= 35) {
          cavityMask[row + x] = 1;
        }
      }
    }
  }

  const minFrontCollarV = isDeepBraletteV
    ? 0.26
    : (isTailoredBlazerStyle
        ? 0.42
        : (isButtonedCardiganOrWrap ? 0.50 : (isLapelOrV ? 0.58 : 0.64)));
  return {
    hasInteriorOpening: true,
    source,
    openingShape: openShape,
    bounds: { x0: xLeftPx, y0: yTopPx, x1: xRightPx, y1: yBotPx },
    xCenterPx,
    uCenter: xCenterPx / Math.max(1, w),
    uHalfTop: ((xRightPx - xLeftPx) * 0.5) / Math.max(1, w),
    vCollarTopRim: Math.max(0.55, Math.min(0.99, 1 - yTopPx / h)),
    vFrontCollarRim: Math.max(minFrontCollarV, Math.min(0.94, 1 - yBotPx / h)),
    rimByY,
    cavityMask,
  };
}

/**
 * Feathers alpha smoothly to 0 strictly inside `opening.cavityMask` on a 2D cutout canvas
 * (used by the 2D avatar fitter so the avatar's neck/underlayer/ankle shows through).
 */
export function applyInteriorOpeningAlphaMask(canvas, opening, featherPx = 1.5) {
  if (!canvas || !opening?.hasInteriorOpening || !opening.cavityMask) return false;
  const W = canvas.width;
  const H = canvas.height;
  const mask = opening.cavityMask;
  if (mask.length !== W * H) return false;
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    const imgData = ctx.getImageData(0, 0, W, H);
    const px = imgData.data;
    const b = opening.bounds || { x0: 0, y0: 0, x1: W - 1, y1: H - 1 };
    const x0 = Math.max(0, b.x0 - 2);
    // Start at y = 0 so top back-collar bridge pixels cleared into cavityMask above bounds.y0
    // are always masked out of the front layer (and rendered behind the neck via backCanvas).
    const y0 = 0;
    const x1 = Math.min(W - 1, b.x1 + 2);
    const y1 = Math.min(H - 1, b.y1 + 2);
    const doFeather = featherPx >= 0.8;

    for (let y = y0; y <= y1; y++) {
      const row = y * W;
      for (let x = x0; x <= x1; x++) {
        const idx = row + x;
        if (!mask[idx]) continue;
        const o = idx * 4;
        if (!doFeather) {
          px[o + 3] = 0;
          continue;
        }
        // Keep a soft anti-aliased edge strictly against opaque front garment fabric;
        // never leave a faint 25% hairline floating at the open top edge across the throat.
        const hasTopEdge = y === 0 || (!mask[idx - W] && px[(idx - W) * 4 + 3] < 35);
        const onBorder =
          !hasTopEdge && (
            (x > 0 && !mask[idx - 1] && px[(idx - 1) * 4 + 3] >= 35) ||
            (x < W - 1 && !mask[idx + 1] && px[(idx + 1) * 4 + 3] >= 35) ||
            (y < H - 1 && !mask[idx + W] && px[(idx + W) * 4 + 3] >= 35)
          );
        px[o + 3] = onBorder ? Math.round(px[o + 3] * 0.25) : 0;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Extracts a slightly shaded rear interior panel canvas for full-height open-front
 * garments (cardigans, kimonos, open coats) so 2D avatar views can render the back
 * of the garment BEHIND the avatar and jeans instead of leaving a white gap between legs.
 */
export function buildOpenFrontBackPanelCanvas(sourceImgOrCanvas, opening) {
  if (
    !sourceImgOrCanvas ||
    !opening?.isFullHeightOpenFront ||
    !opening?.cavityMask ||
    typeof document === 'undefined'
  ) {
    return null;
  }
  const w = opening.width || sourceImgOrCanvas.naturalWidth || sourceImgOrCanvas.width || 0;
  const h = opening.height || sourceImgOrCanvas.naturalHeight || sourceImgOrCanvas.height || 0;
  const mask = opening.cavityMask;
  if (w < 8 || h < 8 || mask.length !== w * h) return null;

  try {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const ctx = outCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(sourceImgOrCanvas, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const px = imgData.data;

    const yStart = Math.round(h * 0.24);
    const yFadeStart = Math.round(h * 0.20);
    const fadeDenom = Math.max(1, yStart - yFadeStart);
    let kept = 0;

    for (let y = 0; y < h; y++) {
      const row = y * w;
      if (y < yFadeStart) {
        for (let x = 0; x < w; x++) {
          px[(row + x) * 4 + 3] = 0;
        }
        continue;
      }
      const fade = y >= yStart ? 1 : (y - yFadeStart) / fadeDenom;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        const o = idx * 4;
        const a = px[o + 3];
        if (a <= 12) {
          px[o + 3] = 0;
          continue;
        }
        let nearCavity = mask[idx] === 1;
        if (!nearCavity) {
          const xMin = Math.max(0, x - 4);
          const xMax = Math.min(w - 1, x + 4);
          for (let nx = xMin; nx <= xMax; nx++) {
            if (mask[row + nx] === 1) {
              nearCavity = true;
              break;
            }
          }
        }
        if (!nearCavity) {
          px[o + 3] = 0;
          continue;
        }
        px[o] = Math.round(px[o] * 0.78);
        px[o + 1] = Math.round(px[o + 1] * 0.78);
        px[o + 2] = Math.round(px[o + 2] * 0.78);
        px[o + 3] = Math.round(a * fade);
        kept++;
      }
    }

    if (kept < 20) return null;
    ctx.putImageData(imgData, 0, 0);
    return outCanvas;
  } catch {
    return null;
  }
}

/**
 * Extracts a slightly shaded rear collar panel canvas for non-open-front collared/lapel/crew
 * upper garments so 2D avatar views render the back collar BEHIND the avatar's neck
 * (naturally obscured in the center while peeking out cleanly along both sides).
 */
export function buildCollarBackPanelCanvas(sourceImgOrCanvas, opening) {
  if (
    !sourceImgOrCanvas ||
    !opening?.hasInteriorOpening ||
    opening?.isFullHeightOpenFront ||
    !opening?.cavityMask ||
    typeof document === 'undefined'
  ) {
    return null;
  }
  const w = opening.width || sourceImgOrCanvas.naturalWidth || sourceImgOrCanvas.width || 0;
  const h = opening.height || sourceImgOrCanvas.naturalHeight || sourceImgOrCanvas.height || 0;
  const mask = opening.cavityMask;
  if (w < 8 || h < 8 || mask.length !== w * h) return null;

  try {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const ctx = outCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(sourceImgOrCanvas, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const px = imgData.data;

    const b = opening.bounds || { x0: 0, y0: 0, x1: w - 1, y1: Math.round(h * 0.14) };
    const yCollarEnd = Math.min(
      h - 1,
      b.y1,
      Math.max(b.y0 + Math.round(h * 0.04), Math.round(h * 0.16))
    );
    const yFadeStart = Math.max(0, yCollarEnd - Math.max(3, Math.round(h * 0.02)));
    const fadeDenom = Math.max(1, yCollarEnd - yFadeStart);
    let kept = 0;

    for (let y = 0; y < h; y++) {
      const row = y * w;
      if (y > yCollarEnd) {
        for (let x = 0; x < w; x++) {
          px[(row + x) * 4 + 3] = 0;
        }
        continue;
      }
      const fade = y <= yFadeStart ? 1 : Math.max(0, (yCollarEnd - y) / fadeDenom);
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        const o = idx * 4;
        const a = px[o + 3];
        if (a <= 12 || !mask[idx]) {
          px[o + 3] = 0;
          continue;
        }
        // Keep RGB color matched to the front collar (no heavy darkening that turns cream/light collars gray)
        px[o] = Math.round(px[o] * 0.98);
        px[o + 1] = Math.round(px[o + 1] * 0.98);
        px[o + 2] = Math.round(px[o + 2] * 0.98);
        px[o + 3] = Math.round(a * fade);
        kept++;
      }
    }

    if (kept < 10) return null;
    ctx.putImageData(imgData, 0, 0);
    return outCanvas;
  } catch {
    return null;
  }
}

/**
 * Inpaints `opening.cavityMask` pixels on a 3D worn-garment RGBA buffer with clean nearest
 * outer front fabric colors (or `fallbackRgb`), preventing dark inner labels or hanger loops
 * from ever bleeding onto the 3D chest, lapels, or collar rim.
 */
export function inpaintInteriorOpeningPixels(rgba, w, h, opening, fallbackRgb = null) {
  if (!rgba || !opening?.hasInteriorOpening || !opening.cavityMask) return false;
  const mask = opening.cavityMask;
  if (mask.length !== w * h) return false;

  const b = opening.bounds || { x0: 0, y0: 0, x1: w - 1, y1: h - 1 };
  const x0 = Math.max(0, b.x0);
  const y0 = Math.max(0, b.y0);
  const x1 = Math.min(w - 1, b.x1);
  const y1 = Math.min(h - 1, b.y1);
  const fbR = Array.isArray(fallbackRgb) ? fallbackRgb[0] : 203;
  const fbG = Array.isArray(fallbackRgb) ? fallbackRgb[1] : 213;
  const fbB = Array.isArray(fallbackRgb) ? fallbackRgb[2] : 225;

  // Dilate mask by 1px for dark-label anti-alias fringe cleanup
  const expanded = new Uint8Array(w * h);
  for (let y = y0; y <= y1; y++) {
    const row = y * w;
    for (let x = x0; x <= x1; x++) {
      if (mask[row + x]) {
        expanded[row + x] = 1;
        if (x > 0) expanded[row + x - 1] = 1;
        if (x < w - 1) expanded[row + x + 1] = 1;
        if (y > 0) expanded[row - w + x] = 1;
        if (y < h - 1) expanded[row + w + x] = 1;
      }
    }
  }

  for (let y = Math.max(0, y0 - 1); y <= Math.min(h - 1, y1 + 1); y++) {
    const row = y * w;
    // Locate exact per-row cavity span so triangular V-openings sample directly adjacent
    // lapel / neckline-trim pixels instead of distant bounding-box shoulder pixels.
    let rowX0 = -1;
    let rowX1 = -1;
    for (let x = Math.max(0, x0 - 1); x <= Math.min(w - 1, x1 + 1); x++) {
      if (expanded[row + x]) {
        if (rowX0 < 0) rowX0 = x;
        rowX1 = x;
      }
    }
    if (rowX0 < 0) continue;
    let lRgb = null;
    let rRgb = null;
    for (let lx = Math.max(0, rowX0 - 2); lx >= Math.max(0, rowX0 - 24); lx--) {
      const o = (row + lx) * 4;
      if (!expanded[row + lx] && rgba[o + 3] >= 180) {
        lRgb = [rgba[o], rgba[o + 1], rgba[o + 2]];
        break;
      }
    }
    for (let rx = Math.min(w - 1, rowX1 + 2); rx <= Math.min(w - 1, rowX1 + 24); rx++) {
      const o = (row + rx) * 4;
      if (!expanded[row + rx] && rgba[o + 3] >= 180) {
        rRgb = [rgba[o], rgba[o + 1], rgba[o + 2]];
        break;
      }
    }
    const baseL = lRgb || rRgb || [fbR, fbG, fbB];
    const baseR = rRgb || lRgb || [fbR, fbG, fbB];
    const span = Math.max(1, rowX1 - rowX0);
    for (let x = rowX0; x <= rowX1; x++) {
      const idx = row + x;
      if (!expanded[idx]) continue;
      const t = Math.max(0, Math.min(1, (x - rowX0) / span));
      const o = idx * 4;
      rgba[o] = Math.round(baseL[0] * (1 - t) + baseR[0] * t);
      rgba[o + 1] = Math.round(baseL[1] * (1 - t) + baseR[1] * t);
      rgba[o + 2] = Math.round(baseL[2] * (1 - t) + baseR[2] * t);
      rgba[o + 3] = 255;
    }
  }
  return true;
}
