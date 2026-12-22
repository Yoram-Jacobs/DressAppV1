function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lum(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * Builds an foreground-opacity predicate for a shoe RGBA buffer while
 * preserving white sneakers on transparent alpha cutouts.
 */
export function createShoeOpacityPredicate(rgbaData, effW, effH) {
  let sampleCount = 0;
  let transparentCount = 0;
  for (let y = 0; y < effH; y += 2) {
    for (let x = 0; x < effW; x += 2) {
      sampleCount++;
      if (rgbaData[(y * effW + x) * 4 + 3] < 128) transparentCount++;
    }
  }
  const hasAlphaCutout = sampleCount > 0 && transparentCount / sampleCount >= 0.02;

  return (o) => {
    const a = rgbaData[o + 3];
    if (a <= 45) return false;
    if (hasAlphaCutout) return true;
    return !(rgbaData[o] > 242 && rgbaData[o + 1] > 242 && rgbaData[o + 2] > 242);
  };
}

/**
 * Analyzes a single shoe bounding box `{ px0, py0, px1, py1 }` to determine
 * longitudinal toe-up vs toe-down orientation, overhead collar cavity, and
 * front-3/4 framing without pulling 3D dependencies into 2D renderers.
 */
export function analyzeShoeBoxOrientation(rgbaData, effW, effH, rb, isOpaque) {
  const bw = rb.px1 - rb.px0 + 1;
  const bh = rb.py1 - rb.py0 + 1;
  const boxAspect = bw / Math.max(1, bh);

  // Measure span & center luminance across vertical bands.
  const measureBand = (f0, f1) => {
    const rStart = rb.py0 + Math.floor(bh * f0);
    const rEnd = Math.max(rStart, rb.py0 + Math.floor(bh * f1));
    let spanSum = 0;
    let spanCnt = 0;
    let lumSum = 0;
    let lumCnt = 0;
    let fillRatioSum = 0;

    for (let y = rStart; y <= rEnd; y++) {
      let minX = bw;
      let maxX = -1;
      let rowOpaque = 0;
      const rowOff = y * effW;
      for (let x = rb.px0; x <= rb.px1; x++) {
        if (isOpaque(rowOff * 4 + x * 4)) {
          const lx = x - rb.px0;
          if (lx < minX) minX = lx;
          if (lx > maxX) maxX = lx;
          rowOpaque++;
        }
      }
      if (maxX >= minX) {
        const span = maxX - minX + 1;
        spanSum += span;
        spanCnt++;
        fillRatioSum += rowOpaque / span;
        const cx0 = rb.px0 + minX + Math.floor(span * 0.25);
        const cx1 = rb.px0 + minX + Math.floor(span * 0.75);
        for (let x = cx0; x <= cx1; x++) {
          const o = (rowOff + x) * 4;
          if (isOpaque(o)) {
            lumSum += lum(rgbaData[o], rgbaData[o + 1], rgbaData[o + 2]);
            lumCnt++;
          }
        }
      }
    }

    return {
      avgSpan: spanCnt ? spanSum / spanCnt : 0,
      avgLum: lumCnt ? lumSum / lumCnt : 128,
      avgFill: spanCnt ? fillRatioSum / spanCnt : 1,
      lumCnt,
    };
  };

  const topTip = measureBand(0.03, 0.15);
  const upperBand = measureBand(0.08, 0.36);
  const midBand = measureBand(0.40, 0.62);
  const lowerBand = measureBand(0.64, 0.92);
  const botTip = measureBand(0.85, 0.97);
  const maxSpan = Math.max(upperBand.avgSpan, midBand.avgSpan, lowerBand.avgSpan, 1);

  // Zero-bias width cue: wider end leans toward the toe/forefoot.
  const widthScore =
    ((upperBand.avgSpan - lowerBand.avgSpan) / Math.max(upperBand.avgSpan, lowerBand.avgSpan, 1)) * 2.4;

  // Collar opening interior luminance contrast cue (darker interior vs bright knit toe/midsole).
  let lumCue = 0;
  if (upperBand.lumCnt > 8 && lowerBand.lumCnt > 8) {
    const lumDiff = upperBand.avgLum - lowerBand.avgLum;
    if (Math.abs(lumDiff) > 22) {
      lumCue = clamp(lumDiff / 150, -0.55, 0.55) * 0.65;
    }
  }

  // Hollow ankle opening fill-ratio cue (cutouts with dark/transparent collar gaps vs solid forefoot).
  const fillCue = clamp(upperBand.avgFill - lowerBand.avgFill, -0.35, 0.35) * 0.5;

  const toeUpScore = widthScore + lumCue + fillCue;
  const toeUp = toeUpScore > 0;

  // Detect recessed overhead collar/insole cavity (left+right padded collar walls flanking a darker/contrasting center).
  // Overhead flat-lay photos (e.g. top-down sneaker pairs) exhibit a clear U-shaped collar opening at the heel end,
  // whereas front-3/4 eye-level shots have a narrow tapered top without a recessed horizontal cavity.
  let cavityContrastSlices = 0;
  let cavityCheckedSlices = 0;
  for (let k = 0; k < 10; k++) {
    const fracFromHeel = lerp(0.10, 0.33, k / 9);
    const y = clamp(Math.round(toeUp ? lerp(rb.py1, rb.py0, fracFromHeel) : lerp(rb.py0, rb.py1, fracFromHeel)), rb.py0, rb.py1);
    const rowOff = y * effW;
    let lx = -1;
    let rx = -1;
    for (let x = rb.px0; x <= rb.px1; x++) {
      if (isOpaque((rowOff + x) * 4)) { lx = x; break; }
    }
    if (lx < 0) continue;
    for (let x = rb.px1; x >= lx; x--) {
      if (isOpaque((rowOff + x) * 4)) { rx = x; break; }
    }
    const span = rx - lx + 1;
    if (span < 12) continue;
    const cLums = [];
    let cR = 0, cG = 0, cB = 0, cN = 0;
    let rLumSum = 0, rR = 0, rG = 0, rB = 0, rN = 0;
    const c0 = lx + Math.floor(span * 0.30);
    const c1 = lx + Math.floor(span * 0.70);
    const rl0 = lx + Math.floor(span * 0.07);
    const rl1 = lx + Math.floor(span * 0.22);
    const rr0 = lx + Math.floor(span * 0.78);
    const rr1 = lx + Math.floor(span * 0.93);
    for (let x = c0; x <= c1; x++) {
      const o = (rowOff + x) * 4;
      if (!isOpaque(o)) continue;
      const r = rgbaData[o], g = rgbaData[o + 1], b = rgbaData[o + 2];
      cLums.push(lum(r, g, b));
      cR += r; cG += g; cB += b; cN++;
    }
    for (const [a, bEnd] of [[rl0, rl1], [rr0, rr1]]) {
      for (let x = a; x <= bEnd; x++) {
        const o = (rowOff + x) * 4;
        if (!isOpaque(o)) continue;
        const r = rgbaData[o], g = rgbaData[o + 1], b = rgbaData[o + 2];
        rLumSum += lum(r, g, b);
        rR += r; rG += g; rB += b; rN++;
      }
    }
    if (cN >= 3 && rN >= 4) {
      cavityCheckedSlices++;
      cLums.sort((p, q) => p - q);
      const cLum35 = cLums[Math.floor(cLums.length * 0.35)];
      const rLumAvg = rLumSum / rN;
      const colorDist = Math.hypot(cR / cN - rR / rN, cG / cN - rG / rN, cB / cN - rB / rN);
      if (rLumAvg - cLum35 > 15 || colorDist > 34) {
        cavityContrastSlices++;
      }
    }
  }
  // A human foot viewed overhead is never >= 3.5x longer than wide (boxAspect <= 0.285);
  // cutouts that tall are standing knee-high or over-the-knee boots, never overhead cavities.
  const hasOverheadCavity =
    boxAspect > 0.285 &&
    cavityCheckedSlices >= 4 &&
    cavityContrastSlices / cavityCheckedSlices >= 0.35;

  // Front 3/4 perspective check: narrower collar end + vertical/slightly tilted box framing without overhead cavity.
  const collarTipSpan = toeUp ? botTip.avgSpan : topTip.avgSpan;
  const collarTipRatio = collarTipSpan / maxSpan;
  const isFrontThreeQuarter =
    !hasOverheadCavity && collarTipRatio < 0.72 && boxAspect < 0.72 && bh > bw * 1.15;

  return {
    ...rb,
    bw,
    bh,
    boxAspect,
    area: bw * bh,
    toeUpScore,
    toeUp,
    hasOverheadCavity,
    isFrontThreeQuarter,
  };
}

/**
 * Harmonizes orientation flags across a pair of shoe boxes unless both sides
 * have strong opposing cues. Mutates items in `analyzed` in place.
 */
export function resolvePairOrientationConsensus(analyzed) {
  if (!Array.isArray(analyzed) || analyzed.length < 2) return;
  const [a0, a1] = analyzed;
  if (a0.toeUp !== a1.toeUp) {
    const strongOpposing =
      Math.abs(a0.toeUpScore) > 0.35 &&
      Math.abs(a1.toeUpScore) > 0.35 &&
      Math.min(a0.bw, a1.bw) > Math.max(a0.bw, a1.bw) * 0.85;
    if (!strongOpposing) {
      const w0 = a0.area * (0.4 + Math.abs(a0.toeUpScore));
      const w1 = a1.area * (0.4 + Math.abs(a1.toeUpScore));
      const consensusToeUp = a0.toeUpScore * w0 + a1.toeUpScore * w1 > 0;
      a0.toeUp = consensusToeUp;
      a1.toeUp = consensusToeUp;
    }
  }
  if (a0.hasOverheadCavity || a1.hasOverheadCavity) {
    a0.hasOverheadCavity = true;
    a1.hasOverheadCavity = true;
    a0.isFrontThreeQuarter = false;
    a1.isFrontThreeQuarter = false;
  } else if (a0.isFrontThreeQuarter || a1.isFrontThreeQuarter) {
    a0.isFrontThreeQuarter = true;
    a1.isFrontThreeQuarter = true;
  }
}
