/**
 * 3D footwear surface buffer synthesis, boot/shoe texture construction,
 * slip-on spec normalization, and closed-shoe geometry refinement (React-free).
 */
import * as THREE from 'three';
import { synthesizeBootSurfaceAtlas } from './bootSurfaceAtlas';

/**
 * Pure RGBA synthesizer for closed footwear (sneakers & loafers) photographed from overhead
 * (top-down pair or single shoe) plus optional multi-POV side-view photo:
 *  1) Produces a 1024x512 continuous cosine-unwrapped upper atlas (left shoe in u=[0.015..0.485],
 *     right shoe in u=[0.515..0.985], v=[0.02..0.98] from heel=0 to toe=1) that un-foreshortens
 *     outer lateral & inner medial flanks so side logos (e.g. Lotto double-lozenge, Nike Swoosh),
 *     mudguards, and heel counters stay crisp and upright with zero V-chevron warp and zero
 *     dark/grey insole cavity bleed onto quarters or heel counter.
 *  2) Produces a dedicated 256x256 cavity-free tongue texture sampled strictly ahead of the
 *     detected ankle opening lip so dark/grey footbed insoles can never render onto the tongue.
 */
export function synthesizeShoeSurfaceBuffers({
  rgbaData,
  width,
  height,
  shoeLayout,
  dominantColor = '#e2e4e8',
  sideViewRgba = null,
  sideViewWidth = 0,
  sideViewHeight = 0,
  sideViewLayout = null,
  backViewRgba = null,
  backViewWidth = 0,
  backViewHeight = 0,
  backViewLayout = null,
} = {}) {
  if (!rgbaData || !width || !height || !shoeLayout) return null;
  const mode = shoeLayout.mode || 'top';
  if (mode === 'side') return null;

  const clampVal = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerpVal = (a, b, t) => a + (b - a) * t;
  const smooth01 = (e0, e1, x) => {
    const t = clampVal((x - e0) / (e1 - e0 || 1), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const lumOf = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
  const chromaOf = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b);
  const rgbDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const parseHex = (hex, fb = [226, 228, 232]) => {
    if (typeof hex !== 'string') return fb;
    const m = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : fb;
  };

  const domRGB = parseHex(dominantColor, [226, 228, 232]);

  // Detect alpha cutout vs opaque white studio backdrop.
  let sampleCnt = 0;
  let transpCnt = 0;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      sampleCnt++;
      if (rgbaData[(y * width + x) * 4 + 3] < 128) transpCnt++;
    }
  }
  const hasAlphaCutout = sampleCnt > 0 && transpCnt / sampleCnt >= 0.02;

  // Build border-connected exterior background mask for the primary photo so bright white
  // patent-leather glare (`R,G,B > 242`) AND `rembg`-punched holes strictly inside the shoe
  // silhouette are NEVER mistaken for background holes!
  const extBgMask = new Uint8Array(width * height);
  {
    const isBgCandidate = (idx) => {
      const o = idx * 4;
      const a = rgbaData[o + 3];
      if (a <= 45) return true;
      if (hasAlphaCutout) return false;
      return rgbaData[o] > 242 && rgbaData[o + 1] > 242 && rgbaData[o + 2] > 242;
    };
    const queue = new Int32Array(width * height);
    let qHead = 0;
    let qTail = 0;
    const pushIfBg = (x, y) => {
      const idx = y * width + x;
      if (extBgMask[idx] || !isBgCandidate(idx)) return;
      extBgMask[idx] = 1;
      queue[qTail++] = idx;
    };
    for (let x = 0; x < width; x++) {
      pushIfBg(x, 0);
      pushIfBg(x, height - 1);
    }
    for (let y = 1; y < height - 1; y++) {
      pushIfBg(0, y);
      pushIfBg(width - 1, y);
    }
    while (qHead < qTail) {
      const cur = queue[qHead++];
      const cy = Math.floor(cur / width);
      const cx = cur - cy * width;
      if (cx > 0) pushIfBg(cx - 1, cy);
      if (cx < width - 1) pushIfBg(cx + 1, cy);
      if (cy > 0) pushIfBg(cx, cy - 1);
      if (cy < height - 1) pushIfBg(cx, cy + 1);
    }
  }

  // Heal enclosed transparent glare holes (`extBgMask === 0 && alpha <= 45`) using nearby opaque
  // interior neighbors (avoiding white/light-gray bleed on dark patent shoes).
  let primaryRgba = rgbaData;
  let enclosedHoleCount = 0;
  for (let i = 0; i < width * height; i++) {
    if (extBgMask[i] === 0 && rgbaData[i * 4 + 3] <= 45) {
      enclosedHoleCount++;
    }
  }
  if (enclosedHoleCount > 0) {
    const healed = new Uint8ClampedArray(rgbaData);
    const fgPool = [];
    for (let y = 0; y < height; y += 3) {
      for (let x = 0; x < width; x += 3) {
        const i = y * width + x;
        if (extBgMask[i] === 0 && rgbaData[i * 4 + 3] > 180) {
          const o = i * 4;
          fgPool.push([rgbaData[o], rgbaData[o + 1], rgbaData[o + 2], lumOf(rgbaData[o], rgbaData[o + 1], rgbaData[o + 2])]);
        }
      }
    }
    fgPool.sort((a, b) => a[3] - b[3]);
    const medFg = fgPool.length ? fgPool[Math.floor(fgPool.length * 0.35)] : [domRGB[0], domRGB[1], domRGB[2], lumOf(domRGB[0], domRGB[1], domRGB[2])];
    const maxR = 14;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (extBgMask[i] !== 0 || rgbaData[i * 4 + 3] > 45) continue;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let sw = 0;
        for (let rad = 2; rad <= maxR && sw < 4; rad += 3) {
          const x0 = Math.max(0, x - rad);
          const x1 = Math.min(width - 1, x + rad);
          const y0 = Math.max(0, y - rad);
          const y1 = Math.min(height - 1, y + rad);
          const step = Math.max(1, Math.floor(rad / 2));
          for (let sx = x0; sx <= x1; sx += step) {
            for (const sy of [y0, y1]) {
              const ni = sy * width + sx;
              if (extBgMask[ni] === 0 && rgbaData[ni * 4 + 3] > 120) {
                const no = ni * 4;
                sr += rgbaData[no];
                sg += rgbaData[no + 1];
                sb += rgbaData[no + 2];
                sw++;
              }
            }
          }
          for (let sy = y0 + step; sy < y1; sy += step) {
            for (const sx of [x0, x1]) {
              const ni = sy * width + sx;
              if (extBgMask[ni] === 0 && rgbaData[ni * 4 + 3] > 120) {
                const no = ni * 4;
                sr += rgbaData[no];
                sg += rgbaData[no + 1];
                sb += rgbaData[no + 2];
                sw++;
              }
            }
          }
        }
        const o = i * 4;
        if (sw > 0) {
          healed[o] = Math.round(sr / sw);
          healed[o + 1] = Math.round(sg / sw);
          healed[o + 2] = Math.round(sb / sw);
        } else {
          healed[o] = medFg[0];
          healed[o + 1] = medFg[1];
          healed[o + 2] = medFg[2];
        }
        healed[o + 3] = 255;
      }
    }
    primaryRgba = healed;
  }

  const isPrimaryBgMaskActive = (buf) => buf === primaryRgba || buf === rgbaData;
  const isFg = (buf, w, x, y, alphaCut, minAlpha = 45) => {
    if (x < 0 || x >= w) return false;
    const idx = y * w + x;
    const o = idx * 4;
    if (isPrimaryBgMaskActive(buf)) {
      if (extBgMask[idx] === 1) return false;
      return buf[o + 3] > minAlpha || buf === primaryRgba;
    }
    const a = buf[o + 3];
    if (a <= minAlpha) return false;
    if (alphaCut) return true;
    return !(buf[o] > 242 && buf[o + 1] > 242 && buf[o + 2] > 242);
  };

  const sampleBilinear = (buf, w, h, fx, fy, fb, alphaCut = true) => {
    const cx = clampVal(fx, 0, w - 1);
    const cy = clampVal(fy, 0, h - 1);
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const tx = cx - x0;
    const ty = cy - y0;

    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sw = 0;
    const pts = [
      [x0, y0, (1 - tx) * (1 - ty)],
      [x1, y0, tx * (1 - ty)],
      [x0, y1, (1 - tx) * ty],
      [x1, y1, tx * ty],
    ];
    for (let i = 0; i < 4; i++) {
      const px = pts[i][0];
      const py = pts[i][1];
      const wt = pts[i][2];
      if (wt <= 0) continue;
      if (isFg(buf, w, px, py, alphaCut, 45)) {
        const o = (py * w + px) * 4;
        const aw = wt * (buf[o + 3] / 255);
        sr += buf[o] * aw;
        sg += buf[o + 1] * aw;
        sb += buf[o + 2] * aw;
        sw += aw;
      }
    }
    if (sw > 1e-4) {
      return [sr / sw, sg / sw, sb / sw];
    }
    return fb;
  };

  // Resolve pixel bounding box for a layout box entry.
  const resolvePixelBox = (bx) => {
    if (bx?.pixelBox && Number.isFinite(bx.pixelBox.px0) && bx.pixelBox.px1 > bx.pixelBox.px0) {
      const pb = bx.pixelBox;
      const px0 = clampVal(Math.floor(pb.px0), 0, width - 2);
      const px1 = clampVal(Math.ceil(pb.px1), px0 + 1, width - 1);
      const py0 = clampVal(Math.floor(pb.py0), 0, height - 2);
      const py1 = clampVal(Math.ceil(pb.py1), py0 + 1, height - 1);
      return { px0, px1, py0, py1, bw: px1 - px0 + 1, bh: py1 - py0 + 1 };
    }
    const u0 = bx?.u0 ?? 0.02;
    const u1 = bx?.u1 ?? 0.98;
    const v0 = bx?.v0 ?? 0.02;
    const v1 = bx?.v1 ?? 0.98;
    const px0 = clampVal(Math.floor(u0 * width), 0, width - 2);
    const px1 = clampVal(Math.ceil(u1 * width) - 1, px0 + 1, width - 1);
    const py0 = clampVal(Math.floor((1 - v1) * height), 0, height - 2);
    const py1 = clampVal(Math.ceil((1 - v0) * height) - 1, py0 + 1, height - 1);
    return { px0, px1, py0, py1, bw: px1 - px0 + 1, bh: py1 - py0 + 1 };
  };

  // Resolve left-foot (side=+1) and right-foot (side=-1) boxes matching footwearBuilder3D contract.
  const isPair = mode === 'pair' && Array.isArray(shoeLayout.boxes) && shoeLayout.boxes.length >= 2;
  const primaryBox = isPair
    ? shoeLayout.boxes[Number.isInteger(shoeLayout.heroBoxIndex) ? shoeLayout.heroBoxIndex : 0]
    : (shoeLayout.box || { u0: 0.04, u1: 0.96, v0: 0.04, v1: 0.96, toeUp: Boolean(shoeLayout.toeUp) });

  const getBoxForSide = (side) => {
    if (isPair) {
      const b0 = shoeLayout.boxes[0];
      const b1 = shoeLayout.boxes[1];
      const tUp = Boolean(b1?.toeUp ?? b0?.toeUp ?? shoeLayout.toeUp);
      if (Number.isInteger(shoeLayout.heroBoxIndex) && shoeLayout.boxes[shoeLayout.heroBoxIndex]) {
        const hero = shoeLayout.boxes[shoeLayout.heroBoxIndex];
        const heroSide = shoeLayout.heroBoxIndex === 0 ? (tUp ? 1 : -1) : (tUp ? -1 : 1);
        return { box: { ...hero, toeUp: hero.toeUp ?? tUp }, mirrorX: side !== heroSide };
      }
      // toeUp===false (toes down): boxes[0] -> side=-1 (right shoe), boxes[1] -> side=+1 (left shoe)
      // toeUp===true  (toes up):   boxes[1] -> side=-1 (right shoe), boxes[0] -> side=+1 (left shoe)
      const picked = tUp ? (side > 0 ? b0 : b1) : (side > 0 ? b1 : b0);
      return { box: { ...picked, toeUp: picked?.toeUp ?? tUp }, mirrorX: false };
    }
    const tUp = Boolean(primaryBox?.toeUp ?? shoeLayout.toeUp);
    const latEdge = primaryBox?.lateralEdge || shoeLayout.lateralEdge || 'left';
    // Ensure single-shoe lateral edge sits on outer flank of each foot (side=-1 outer=uLocal 0; side=+1 outer=uLocal 1).
    const baseOuterIsLeft = tUp ? (latEdge === 'right') : (latEdge !== 'right');
    const wantOuterLeft = side < 0;
    return {
      box: { ...primaryBox, toeUp: tUp },
      mirrorX: baseOuterIsLeft !== wantOuterLeft,
    };
  };

  // Optional multi-POV real side-view & back-view helpers (declare before analyzeBoxForUnwrap so heel fallback can read side heel color).
  const hasRealSidePhoto = Boolean(
    sideViewRgba && sideViewWidth >= 16 && sideViewHeight >= 16 && sideViewLayout?.mode === 'side'
  );
  let sideViewBox = null;
  let sideViewAlphaCut = true;
  let sideBotY = null;
  let sideTopY = null;
  let sideFrontRefH = 0;
  let sideHeelOuterRGB = null;
  if (hasRealSidePhoto) {
    let sc = 0;
    let tc = 0;
    for (let y = 0; y < sideViewHeight; y += 2) {
      for (let x = 0; x < sideViewWidth; x += 2) {
        sc++;
        if (sideViewRgba[(y * sideViewWidth + x) * 4 + 3] < 128) tc++;
      }
    }
    sideViewAlphaCut = sc > 0 && tc / sc >= 0.02;
    const sb = sideViewLayout.box || { u0: 0.02, u1: 0.98, v0: 0.02, v1: 0.98 };
    const sbPx0 = clampVal(Math.floor(sb.u0 * sideViewWidth), 0, sideViewWidth - 2);
    const sbPx1 = clampVal(Math.ceil(sb.u1 * sideViewWidth) - 1, sbPx0 + 1, sideViewWidth - 1);
    const sbPy0 = clampVal(Math.floor((1 - sb.v1) * sideViewHeight), 0, sideViewHeight - 2);
    const sbPy1 = clampVal(Math.ceil((1 - sb.v0) * sideViewHeight) - 1, sbPy0 + 1, sideViewHeight - 1);
    const sbW = sbPx1 - sbPx0 + 1;
    const sbH = sbPy1 - sbPy0 + 1;
    sideBotY = new Float32Array(sbW);
    sideTopY = new Float32Array(sbW);
    const sbValid = new Uint8Array(sbW);
    for (let dx = 0; dx < sbW; dx++) {
      const sx = sbPx0 + dx;
      let tY = -1;
      let bY = -1;
      for (let y = sbPy0; y <= sbPy1; y++) {
        if (isFg(sideViewRgba, sideViewWidth, sx, y, sideViewAlphaCut, 120)) { tY = y; break; }
      }
      if (tY < 0) {
        for (let y = sbPy0; y <= sbPy1; y++) {
          if (isFg(sideViewRgba, sideViewWidth, sx, y, sideViewAlphaCut, 45)) { tY = y; break; }
        }
      }
      if (tY >= 0) {
        for (let y = sbPy1; y >= tY; y--) {
          if (isFg(sideViewRgba, sideViewWidth, sx, y, sideViewAlphaCut, 120)) { bY = y; break; }
        }
        if (bY < tY) {
          for (let y = sbPy1; y >= tY; y--) {
            if (isFg(sideViewRgba, sideViewWidth, sx, y, sideViewAlphaCut, 45)) { bY = y; break; }
          }
        }
      }
      if (tY >= 0 && bY > tY) {
        sbValid[dx] = 1;
        sideTopY[dx] = tY;
        sideBotY[dx] = bY;
      }
    }
    let firstValidCol = -1;
    let lastValidCol = -1;
    for (let dx = 0; dx < sbW; dx++) {
      if (sbValid[dx]) {
        if (firstValidCol < 0) firstValidCol = dx;
        lastValidCol = dx;
      }
    }
    if (firstValidCol < 0) {
      for (let dx = 0; dx < sbW; dx++) { sideTopY[dx] = sbPy0; sideBotY[dx] = sbPy1; }
    } else {
      for (let dx = 0; dx < firstValidCol; dx++) { sideTopY[dx] = sideTopY[firstValidCol]; sideBotY[dx] = sideBotY[firstValidCol]; }
      for (let dx = lastValidCol + 1; dx < sbW; dx++) { sideTopY[dx] = sideTopY[lastValidCol]; sideBotY[dx] = sideBotY[lastValidCol]; }
      for (let dx = firstValidCol + 1; dx < lastValidCol; dx++) {
        if (!sbValid[dx]) { sideTopY[dx] = sideTopY[dx - 1]; sideBotY[dx] = sideBotY[dx - 1]; }
      }
    }
    for (let pass = 0; pass < 5; pass++) {
      const cT = sideTopY.slice();
      const cB = sideBotY.slice();
      for (let dx = 1; dx < sbW - 1; dx++) {
        sideTopY[dx] = cT[dx - 1] * 0.25 + cT[dx] * 0.5 + cT[dx + 1] * 0.25;
        sideBotY[dx] = cB[dx - 1] * 0.25 + cB[dx] * 0.5 + cB[dx + 1] * 0.25;
      }
    }
    sideFrontRefH = Math.min(sbH, sbW / 2.15);
    const sideUpperBotY = new Float32Array(sbW);
    for (let dx = 0; dx < sbW; dx++) {
      const bY = sideBotY[dx];
      const tY = sideTopY[dx];
      const distFromToe = (sideViewLayout.toeLeft !== false)
        ? (dx / Math.max(1, sbW - 1))
        : (1 - dx / Math.max(1, sbW - 1));
      const baseSoleCut = sideFrontRefH * (0.17 + 0.07 * smooth01(0.60, 0.95, distFromToe));
      let upperLumSum = 0;
      let upperLumCnt = 0;
      const uYStart = clampVal(Math.round(bY - 0.55 * sideFrontRefH), sbPy0, sbPy1);
      const uYEnd = clampVal(Math.round(bY - 0.30 * sideFrontRefH), sbPy0, sbPy1);
      const sx = sbPx0 + dx;
      for (let y = Math.min(uYStart, uYEnd); y <= Math.max(uYStart, uYEnd); y++) {
        if (isFg(sideViewRgba, sideViewWidth, sx, y, sideViewAlphaCut, 100)) {
          const o = (y * sideViewWidth + sx) * 4;
          upperLumSum += lumOf(sideViewRgba[o], sideViewRgba[o + 1], sideViewRgba[o + 2]);
          upperLumCnt++;
        }
      }
      let colUpperBot = bY - baseSoleCut;
      if (upperLumCnt > 0) {
        const upperLum = upperLumSum / upperLumCnt;
        if (upperLum < 125) {
          const minSoleY = clampVal(Math.round(bY - 0.34 * sideFrontRefH), Math.round(tY) + 4, Math.round(bY));
          let soleTopY = Math.round(colUpperBot);
          let startedSole = false;
          for (let y = Math.round(bY); y >= minSoleY; y--) {
            if (!isFg(sideViewRgba, sideViewWidth, sx, y, sideViewAlphaCut, 60)) continue;
            const o = (y * sideViewWidth + sx) * 4;
            const r = sideViewRgba[o];
            const g = sideViewRgba[o + 1];
            const b = sideViewRgba[o + 2];
            const lum = lumOf(r, g, b);
            const ch = chromaOf(r, g, b);
            if (lum > upperLum + 45 && lum > 142 && ch < 34) {
              startedSole = true;
              soleTopY = y;
            } else if (startedSole) {
              break;
            }
          }
          if (startedSole) {
            colUpperBot = Math.min(colUpperBot, soleTopY - 2);
          }
        }
      }
      sideUpperBotY[dx] = clampVal(colUpperBot, tY + 4, Math.max(tY + 4, bY - 4));
    }
    for (let pass = 0; pass < 3; pass++) {
      const cUB = sideUpperBotY.slice();
      for (let dx = 1; dx < sbW - 1; dx++) {
        sideUpperBotY[dx] = clampVal(
          cUB[dx - 1] * 0.25 + cUB[dx] * 0.5 + cUB[dx + 1] * 0.25,
          sideTopY[dx] + 4,
          Math.max(sideTopY[dx] + 4, sideBotY[dx] - 4)
        );
      }
    }
    sideViewBox = {
      px0: sbPx0,
      px1: sbPx1,
      py0: sbPy0,
      py1: sbPy1,
      w: sbW,
      h: sbH,
      toeLeft: sideViewLayout.toeLeft !== false,
      upperBotY: sideUpperBotY,
    };

    // Sample clean outer heel counter color from the rear end of the side view (skips bottom sole and background shoe)
    const sideHeelPool = [];
    for (const vHeel of [0.05, 0.08, 0.12]) {
      const alongH = sideViewBox.toeLeft ? (1 - vHeel) : vHeel;
      const sfx = lerpVal(sideViewBox.px0, sideViewBox.px1, clampVal(alongH * 0.94 + 0.03, 0.02, 0.98));
      const dxH = clampVal(Math.round(sfx) - sideViewBox.px0, 0, sbW - 1);
      const bY = sideBotY[dxH];
      const tY = sideTopY[dxH];
      const uBot = bY - sideFrontRefH * 0.20;
      const uTop = Math.max(tY + 1, bY - Math.min(bY - tY, sideFrontRefH * 0.92));
      for (const tH of [0.30, 0.45, 0.60, 0.72]) {
        const sfy = lerpVal(uBot, uTop, tH);
        if (isFg(sideViewRgba, sideViewWidth, Math.round(sfx), Math.round(sfy), sideViewAlphaCut, 80)) {
          const c = sampleBilinear(sideViewRgba, sideViewWidth, sideViewHeight, sfx, sfy, domRGB, sideViewAlphaCut);
          sideHeelPool.push({ rgb: c, lum: lumOf(c[0], c[1], c[2]) });
        }
      }
    }
    if (sideHeelPool.length >= 4) {
      sideHeelPool.sort((a, b) => a.lum - b.lum);
      sideHeelOuterRGB = sideHeelPool[Math.floor(sideHeelPool.length * 0.5)].rgb;
    }
  }

  // Optional real back-view photo preparation (separates paired left/right standing heels and skips rubber soles).
  const hasRealBackPhoto = Boolean(backViewRgba && backViewWidth >= 16 && backViewHeight >= 16);
  let backViewAlphaCut = true;
  const backHeelCache = new Map();
  const analyzeBackHeelBox = (side) => {
    if (!hasRealBackPhoto) return null;
    if (backHeelCache.has(side)) return backHeelCache.get(side);
    let bs = 0;
    let bt = 0;
    for (let y = 0; y < backViewHeight; y += 2) {
      for (let x = 0; x < backViewWidth; x += 2) {
        bs++;
        if (backViewRgba[(y * backViewWidth + x) * 4 + 3] < 128) bt++;
      }
    }
    backViewAlphaCut = bs > 0 && bt / bs >= 0.02;
    let bx = null;
    if (backViewLayout?.mode === 'pair' && Array.isArray(backViewLayout.boxes) && backViewLayout.boxes.length >= 2) {
      bx = side > 0 ? backViewLayout.boxes[0] : backViewLayout.boxes[1];
    } else if (backViewLayout?.box) {
      bx = backViewLayout.box;
    }
    const px0 = bx?.pixelBox ? clampVal(Math.floor(bx.pixelBox.px0), 0, backViewWidth - 2) : clampVal(Math.floor((bx?.u0 ?? 0.04) * backViewWidth), 0, backViewWidth - 2);
    const px1 = bx?.pixelBox ? clampVal(Math.ceil(bx.pixelBox.px1), px0 + 1, backViewWidth - 1) : clampVal(Math.ceil((bx?.u1 ?? 0.96) * backViewWidth) - 1, px0 + 1, backViewWidth - 1);
    const py0 = bx?.pixelBox ? clampVal(Math.floor(bx.pixelBox.py0), 0, backViewHeight - 2) : clampVal(Math.floor((1 - (bx?.v1 ?? 0.96)) * backViewHeight), 0, backViewHeight - 2);
    const py1 = bx?.pixelBox ? clampVal(Math.ceil(bx.pixelBox.py1), py0 + 1, backViewHeight - 1) : clampVal(Math.ceil((1 - (bx?.v0 ?? 0.04)) * backViewHeight) - 1, py0 + 1, backViewHeight - 1);
    const bh = py1 - py0 + 1;
    const rowL = new Float32Array(bh);
    const rowR = new Float32Array(bh);
    const rValid = new Uint8Array(bh);
    for (let dy = 0; dy < bh; dy++) {
      const y = py0 + dy;
      let lx = -1;
      let rx = -1;
      for (let x = px0; x <= px1; x++) {
        if (isFg(backViewRgba, backViewWidth, x, y, backViewAlphaCut, 120)) { lx = x; break; }
      }
      if (lx < 0) {
        for (let x = px0; x <= px1; x++) {
          if (isFg(backViewRgba, backViewWidth, x, y, backViewAlphaCut, 45)) { lx = x; break; }
        }
      }
      if (lx >= 0) {
        for (let x = px1; x >= lx; x--) {
          if (isFg(backViewRgba, backViewWidth, x, y, backViewAlphaCut, 120)) { rx = x; break; }
        }
        if (rx < lx) {
          for (let x = px1; x >= lx; x--) {
            if (isFg(backViewRgba, backViewWidth, x, y, backViewAlphaCut, 45)) { rx = x; break; }
          }
        }
      }
      if (lx >= 0 && rx > lx + 2) {
        rValid[dy] = 1;
        rowL[dy] = lx;
        rowR[dy] = rx;
      }
    }
    let firstV = -1;
    let lastV = -1;
    for (let dy = 0; dy < bh; dy++) {
      if (rValid[dy]) { if (firstV < 0) firstV = dy; lastV = dy; }
    }
    if (firstV < 0) {
      for (let dy = 0; dy < bh; dy++) { rowL[dy] = px0; rowR[dy] = px1; }
    } else {
      for (let dy = 0; dy < firstV; dy++) { rowL[dy] = rowL[firstV]; rowR[dy] = rowR[firstV]; }
      for (let dy = lastV + 1; dy < bh; dy++) { rowL[dy] = rowL[lastV]; rowR[dy] = rowR[lastV]; }
      for (let dy = firstV + 1; dy < lastV; dy++) {
        if (!rValid[dy]) { rowL[dy] = rowL[dy - 1]; rowR[dy] = rowR[dy - 1]; }
      }
    }
    for (let pass = 0; pass < 3; pass++) {
      const cL = rowL.slice();
      const cR = rowR.slice();
      for (let dy = 1; dy < bh - 1; dy++) {
        rowL[dy] = cL[dy - 1] * 0.25 + cL[dy] * 0.5 + cL[dy + 1] * 0.25;
        rowR[dy] = cR[dy - 1] * 0.25 + cR[dy] * 0.5 + cR[dy + 1] * 0.25;
      }
    }
    // Detect white/bright rubber sole band at bottom of standing heel so back projection starts cleanly above midsole
    const sampleBackRowLum = (dy) => {
      const i = clampVal(Math.round(dy), 0, bh - 1);
      const y = py0 + i;
      const xL = rowL[i];
      const xR = rowR[i];
      let sum = 0;
      let cnt = 0;
      for (let j = 0; j <= 4; j++) {
        const fx = lerpVal(xL, xR, lerpVal(0.28, 0.72, j / 4));
        const c = sampleBilinear(backViewRgba, backViewWidth, backViewHeight, fx, y, domRGB, backViewAlphaCut);
        sum += lumOf(c[0], c[1], c[2]);
        cnt++;
      }
      return cnt ? sum / cnt : 140;
    };
    let upperLumSum = 0;
    let upperCnt = 0;
    for (let dy = Math.floor(bh * 0.25); dy <= Math.floor(bh * 0.55); dy += 2) {
      upperLumSum += sampleBackRowLum(dy);
      upperCnt++;
    }
    const upperBackLum = upperCnt ? upperLumSum / upperCnt : 120;
    let soleCutFrac = 0.24;
    if (upperBackLum < 130) {
      let detectedSoleFrac = soleCutFrac;
      for (let dy = bh - 2; dy >= Math.floor(bh * 0.64); dy--) {
        const rl = sampleBackRowLum(dy);
        if (rl <= upperBackLum + 42) {
          detectedSoleFrac = clampVal((bh - 1 - dy) / Math.max(1, bh), 0.16, 0.36);
          break;
        }
      }
      soleCutFrac = detectedSoleFrac;
    }
    const upperBotY = Math.max(py0 + 4, (py1 - bh * soleCutFrac) - 2);
    const upperTopY = py0 + Math.max(2, bh * 0.06);
    const out = { px0, px1, py0, py1, bh, rowL, rowR, upperBotY, upperTopY };
    backHeelCache.set(side, out);
    return out;
  };

  // Analyze per-box row spans, diagonal overlap split guard, optional 3/4 principal-axis deskew, adaptive midsole-rim trim, cavity mask, and clean heel/tongue colors.
  const analyzeBoxForUnwrap = (bx) => {
    const pb = resolvePixelBox(bx);
    const toeUp = Boolean(bx?.toeUp ?? shoeLayout.toeUp);
    const diagSplit = bx?.diagSplit || null;
    const inDiagHalf = (px, py) => {
      if (!diagSplit) return true;
      const seamX = diagSplit.uSeam + diagSplit.slope * (py - diagSplit.midY);
      return ((px - seamX) * diagSplit.keepSide) >= -1;
    };
    const bh = pb.bh;
    const bw = pb.bw;

    // Estimate 2nd-moment principal axis angle of oblique 3/4 front shoes (e.g. diagonal catalog pair)
    let mCnt = 0;
    let sumX = 0;
    let sumY = 0;
    for (let y = pb.py0; y <= pb.py1; y += 2) {
      for (let x = pb.px0; x <= pb.px1; x += 2) {
        if (inDiagHalf(x, y) && isFg(primaryRgba, width, x, y, hasAlphaCutout, 120)) {
          sumX += x;
          sumY += y;
          mCnt++;
        }
      }
    }
    const centX = mCnt > 0 ? sumX / mCnt : (pb.px0 + pb.px1) * 0.5;
    const centY = mCnt > 0 ? sumY / mCnt : (pb.py0 + pb.py1) * 0.5;
    let mxx = 0;
    let myy = 0;
    let mxy = 0;
    if (mCnt >= 20) {
      for (let y = pb.py0; y <= pb.py1; y += 2) {
        for (let x = pb.px0; x <= pb.px1; x += 2) {
          if (inDiagHalf(x, y) && isFg(primaryRgba, width, x, y, hasAlphaCutout, 120)) {
            const dx = x - centX;
            const dy = y - centY;
            mxx += dx * dx;
            myy += dy * dy;
            mxy += dx * dy;
          }
        }
      }
      mxx /= mCnt;
      myy /= mCnt;
      mxy /= mCnt;
    }
    const tiltRad = mCnt >= 20 ? 0.5 * Math.atan2(-2 * mxy, myy - mxx) : 0;
    const enableDeskew = mCnt >= 20 && myy > mxx && Math.abs(tiltRad) >= 0.14 && Math.abs(tiltRad) <= 0.72;
    const deskewAngle = enableDeskew ? clampVal(tiltRad, -0.58, 0.58) : 0;
    const cosA = Math.cos(deskewAngle);
    const sinA = Math.sin(deskewAngle);
    const mapLocalToPhoto = (lx, ly) => {
      if (deskewAngle === 0) return [lx, ly];
      const dx = lx - centX;
      const dy = ly - centY;
      return [centX + dx * cosA - dy * sinA, centY + dx * sinA + dy * cosA];
    };
    const isBoxLocalFg = (lx, ly, minAlpha) => {
      const [px, py] = mapLocalToPhoto(lx, ly);
      const rx = Math.round(px);
      const ry = Math.round(py);
      if (rx < pb.px0 || rx > pb.px1 || ry < pb.py0 || ry > pb.py1) return false;
      if (!inDiagHalf(rx, ry)) return false;
      return isFg(primaryRgba, width, rx, ry, hasAlphaCutout, minAlpha);
    };
    const sampleBoxXY = (lx, ly, fb = domRGB) => {
      const [px, py] = mapLocalToPhoto(lx, ly);
      const cPy = clampVal(py, pb.py0, pb.py1);
      let cPx = clampVal(px, pb.px0, pb.px1);
      if (diagSplit) {
        const seamX = diagSplit.uSeam + diagSplit.slope * (cPy - diagSplit.midY);
        if (diagSplit.keepSide > 0) cPx = Math.max(cPx, seamX + 1);
        else cPx = Math.min(cPx, seamX - 1);
        cPx = clampVal(cPx, pb.px0, pb.px1);
      }
      return sampleBilinear(
        primaryRgba,
        width,
        height,
        cPx,
        cPy,
        fb,
        hasAlphaCutout
      );
    };

    const rawL = new Float32Array(bh);
    const rawR = new Float32Array(bh);
    const innerL = new Float32Array(bh);
    const innerR = new Float32Array(bh);
    const validRow = new Uint8Array(bh);
    const scanPadX = deskewAngle === 0 ? 0 : Math.round(bh * 0.25);
    const scanMinX = pb.px0 - scanPadX;
    const scanMaxX = pb.px1 + scanPadX;

    for (let dy = 0; dy < bh; dy++) {
      const y = pb.py0 + dy;
      let lx = -1;
      let rx = -1;
      let hasLx = false;
      for (let x = scanMinX; x <= scanMaxX; x++) {
        if (isBoxLocalFg(x, y, 150)) {
          lx = x;
          hasLx = true;
          break;
        }
      }
      if (!hasLx) {
        for (let x = scanMinX; x <= scanMaxX; x++) {
          if (isBoxLocalFg(x, y, 45)) {
            lx = x;
            hasLx = true;
            break;
          }
        }
      }
      if (hasLx) {
        for (let x = scanMaxX; x >= lx; x--) {
          if (isBoxLocalFg(x, y, 150)) {
            rx = x;
            break;
          }
        }
        if (rx < lx) {
          for (let x = scanMaxX; x >= lx; x--) {
            if (isBoxLocalFg(x, y, 45)) {
              rx = x;
              break;
            }
          }
        }
      }

      if (hasLx && rx > lx + 4) {
        validRow[dy] = 1;
        rawL[dy] = lx;
        rawR[dy] = rx;
        const rowW = rx - lx + 1;
        const aaTrim = Math.min(3, Math.max(1, Math.round(rowW * 0.014)));

        // Adaptive symmetric outsole/midsole-rim trim:
        //  - Peels thin contrasting bright rubber midsole rim outside dark leather (e.g. Nike Dunk mudguard/heel)
        //  - Peels thin dark rubber outsole toe/heel bumper outside bright/light-grey upper (e.g. Lotto & 4cdc toes)
        //  - Never eats into mid-quarter side logos on white uppers.
        const sRow = toeUp ? 1 - dy / Math.max(1, bh - 1) : dy / Math.max(1, bh - 1);
        const readLocalLumCh = (sx) => {
          const [px, py] = mapLocalToPhoto(sx, y);
          const ix = clampVal(Math.round(px), pb.px0, pb.px1);
          const iy = clampVal(Math.round(py), pb.py0, pb.py1);
          const o = (iy * width + ix) * 4;
          return {
            ok: isFg(primaryRgba, width, ix, iy, hasAlphaCutout, 120),
            lum: lumOf(primaryRgba[o], primaryRgba[o + 1], primaryRgba[o + 2]),
            ch: chromaOf(primaryRgba[o], primaryRgba[o + 1], primaryRgba[o + 2]),
          };
        };
        const trimEdge = (startX, dir) => {
          const baseX = clampVal(startX + dir * aaTrim, lx, rx);
          const outerEnd = Math.max(aaTrim + 1, Math.round(rowW * 0.045));
          const inStart = Math.round(rowW * 0.065);
          const inEnd = Math.round(rowW * 0.145);
          if (inEnd <= inStart + 1 || rowW < 24) return baseX;

          let oLum = 0;
          let oCh = 0;
          let oCnt = 0;
          for (let d = aaTrim; d <= outerEnd; d++) {
            const sx = clampVal(startX + dir * d, lx, rx);
            const pxInfo = readLocalLumCh(sx);
            if (!pxInfo.ok) continue;
            oLum += pxInfo.lum;
            oCh += pxInfo.ch;
            oCnt++;
          }
          let iLum = 0;
          let iCnt = 0;
          for (let d = inStart; d <= inEnd; d++) {
            const sx = clampVal(startX + dir * d, lx, rx);
            const pxInfo = readLocalLumCh(sx);
            if (!pxInfo.ok) continue;
            iLum += pxInfo.lum;
            iCnt++;
          }
          if (oCnt >= 2 && iCnt >= 2) {
            const avgOL = oLum / oCnt;
            const avgOC = oCh / oCnt;
            const avgIL = iLum / iCnt;
            // Case 1: bright white midsole rim outside dark leather mudguard / heel
            if (avgIL < 118 && avgOL > avgIL + 48 && avgOL > 160 && avgOC < 32) {
              const maxWalk = Math.min(14, Math.round(rowW * 0.095));
              for (let d = aaTrim; d <= maxWalk; d++) {
                const sx = clampVal(startX + dir * d, lx, rx);
                if (readLocalLumCh(sx).lum <= avgIL + 38) {
                  return sx;
                }
              }
            }
            // Case 2: dark rubber outsole toe/heel bumper rim outside white/light-grey upper (skip midfoot logos!)
            if ((sRow > 0.68 || sRow < 0.22) && avgIL > 142 && avgOL < avgIL - 40 && avgOL < 118) {
              const maxWalk = Math.min(10, Math.round(rowW * 0.075));
              for (let d = aaTrim; d <= maxWalk; d++) {
                const sx = clampVal(startX + dir * d, lx, rx);
                if (readLocalLumCh(sx).lum >= avgIL - 32) {
                  return sx;
                }
              }
            }
          }
          return baseX;
        };

        innerL[dy] = trimEdge(lx, 1);
        innerR[dy] = trimEdge(rx, -1);
        if (innerR[dy] - innerL[dy] < Math.max(6, rowW * 0.55)) {
          innerL[dy] = lx + aaTrim;
          innerR[dy] = rx - aaTrim;
        }
      }
    }

    // Fill any empty top/bottom rows from nearest valid row.
    let firstValid = -1;
    let lastValid = -1;
    for (let dy = 0; dy < bh; dy++) {
      if (validRow[dy]) {
        if (firstValid < 0) firstValid = dy;
        lastValid = dy;
      }
    }
    if (firstValid < 0) {
      for (let dy = 0; dy < bh; dy++) {
        innerL[dy] = pb.px0;
        innerR[dy] = pb.px1;
      }
    } else {
      for (let dy = 0; dy < firstValid; dy++) {
        innerL[dy] = innerL[firstValid];
        innerR[dy] = innerR[firstValid];
      }
      for (let dy = lastValid + 1; dy < bh; dy++) {
        innerL[dy] = innerL[lastValid];
        innerR[dy] = innerR[lastValid];
      }
      for (let dy = firstValid + 1; dy < lastValid; dy++) {
        if (!validRow[dy]) {
          innerL[dy] = innerL[dy - 1];
          innerR[dy] = innerR[dy - 1];
        }
      }
    }

    // Smooth span arrays across 5 passes to eliminate jagged sawtooth stairs along curved mudguards.
    for (let pass = 0; pass < 5; pass++) {
      const cL = innerL.slice();
      const cR = innerR.slice();
      for (let dy = 1; dy < bh - 1; dy++) {
        innerL[dy] = cL[dy - 1] * 0.25 + cL[dy] * 0.5 + cL[dy + 1] * 0.25;
        innerR[dy] = cR[dy - 1] * 0.25 + cR[dy] * 0.5 + cR[dy + 1] * 0.25;
      }
    }

    const sToY = (s) => (toeUp ? lerpVal(pb.py1, pb.py0, clampVal(s, 0, 1)) : lerpVal(pb.py0, pb.py1, clampVal(s, 0, 1)));
    const getSpanAtY = (fy) => {
      const dyF = clampVal(fy - pb.py0, 0, bh - 1);
      const i0 = Math.floor(dyF);
      const i1 = Math.min(bh - 1, i0 + 1);
      const t = dyF - i0;
      const xL = lerpVal(innerL[i0], innerL[i1], t);
      const xR = lerpVal(innerR[i0], innerR[i1], t);
      return [xL, Math.max(xL + 2, xR)];
    };

    // Detect vertical outsole/midsole rim trim at front toe tip & rear heel tip
    // (handles both bright white midsole tips outside dark mudguards AND dark rubber/shadow toe rims outside light/grey uppers).
    let toeTrimFrac = 0.015;
    let heelTrimFrac = 0.015;
    {
      const sampleBandLum = (s0, s1) => {
        let sum = 0;
        let cnt = 0;
        for (let k = 0; k <= 4; k++) {
          const fy = sToY(lerpVal(s0, s1, k / 4));
          const [xL, xR] = getSpanAtY(fy);
          for (let j = 0; j <= 4; j++) {
            const fx = lerpVal(xL, xR, lerpVal(0.35, 0.65, j / 4));
            const c = sampleBoxXY(fx, fy, domRGB);
            sum += lumOf(c[0], c[1], c[2]);
            cnt++;
          }
        }
        return cnt ? sum / cnt : 180;
      };
      const tipLum = sampleBandLum(0.962, 0.995);
      const mudLum = sampleBandLum(0.875, 0.935);
      // Bright midsole tip outside dark mudguard (e.g. Nike Dunk)
      if (mudLum < 118 && tipLum > mudLum + 45 && tipLum > 155) {
        for (let step = 1; step <= 14; step++) {
          const sf = 1 - step * 0.0045;
          if (sampleBandLum(sf - 0.004, sf) <= mudLum + 35) {
            toeTrimFrac = clampVal(1 - sf + 0.006, 0.018, 0.068);
            break;
          }
        }
      } else if (mudLum > 65 && tipLum < mudLum - 26) {
        // Dark rubber outsole bumper/shadow outside light/medium/gray/tan toe
        for (let step = 1; step <= 16; step++) {
          const sf = 1 - step * 0.0045;
          if (sampleBandLum(sf - 0.004, sf) >= mudLum - 18) {
            toeTrimFrac = clampVal(1 - sf + 0.018, 0.032, 0.088);
            break;
          }
        }
      }
      const heelTipLum = sampleBandLum(0.005, 0.032);
      const heelCounterLum = sampleBandLum(0.045, 0.088);
      if (heelCounterLum < 118 && heelTipLum > heelCounterLum + 48 && heelTipLum > 160) {
        heelTrimFrac = 0.032;
      } else if (heelCounterLum > 65 && heelTipLum < heelCounterLum - 26) {
        heelTrimFrac = 0.030;
      }
    }

    const cavBack = clampVal(bx?.cavityBackFrac ?? shoeLayout.cavityBackFrac ?? 0.07, 0.03, 0.20);
    const cavFront = clampVal(bx?.cavityFrontFrac ?? shoeLayout.cavityFrontFrac ?? 0.34, cavBack + 0.10, 0.46);
    const tongueBack = clampVal(bx?.tongueBackFrac ?? shoeLayout.tongueBackFrac ?? Math.min(0.42, cavFront + 0.015), cavFront, 0.50);
    const tongueFront = clampVal(bx?.tongueFrontFrac ?? shoeLayout.tongueFrontFrac ?? Math.min(0.54, tongueBack + 0.11), tongueBack + 0.04, 0.62);

    // Measure actual insole RGB strictly inside the cavity center.
    const insoleSamples = [];
    for (let k = 0; k <= 8; k++) {
      const s = lerpVal(cavBack + 0.03, cavFront - 0.03, k / 8);
      const fy = sToY(s);
      const [xL, xR] = getSpanAtY(fy);
      for (let j = 0; j <= 6; j++) {
        const fx = lerpVal(xL, xR, lerpVal(0.36, 0.64, j / 6));
        const c = sampleBoxXY(fx, fy, [40, 42, 48]);
        insoleSamples.push({ rgb: c, lum: lumOf(c[0], c[1], c[2]) });
      }
    }
    insoleSamples.sort((a, b) => a.lum - b.lum);
    const insoleRGB = insoleSamples.length >= 4
      ? insoleSamples[Math.floor(insoleSamples.length * 0.32)].rgb
      : parseHex(bx?.insoleColor || shoeLayout.insoleColor || shoeLayout.liningColor, [35, 38, 46]);
    const insoleLum = lumOf(insoleRGB[0], insoleRGB[1], insoleRGB[2]);

    // Measure TRUE outer heel-counter leather strictly from the outermost shell rim:
    //  1) Forefoot outer leather (foreEdgeMedRGB) distinguishes white-leather sneakers (Lotto) from
    //     two-tone / dark-overlay sneakers (Nike Dunk, 4cdc).
    //  2) Rear heel outer curve & outer flanks track totalRearChecked vs darkRearCount BEFORE lining filtering
    //     so true black/dark heel counters on light-toe two-tone sneakers are NEVER overwritten by bright white!
    const foreEdgeSamples = [];
    for (let k = 0; k <= 5; k++) {
      const s = lerpVal(0.74, 0.89, k / 5);
      const fy = sToY(s);
      const [xL, xR] = getSpanAtY(fy);
      for (const pFrac of [0.025, 0.055, 0.945, 0.975]) {
        const c = sampleBoxXY(lerpVal(xL, xR, pFrac), fy, domRGB);
        foreEdgeSamples.push({ rgb: c, lum: lumOf(c[0], c[1], c[2]) });
      }
    }
    foreEdgeSamples.sort((a, b) => a.lum - b.lum);
    const foreEdgeMedRGB = foreEdgeSamples.length ? foreEdgeSamples[Math.floor(foreEdgeSamples.length * 0.5)].rgb : domRGB;
    const foreEdgeLum = lumOf(foreEdgeMedRGB[0], foreEdgeMedRGB[1], foreEdgeMedRGB[2]);

    // Estimate true shoe upper base color from forefoot + midfoot samples (rejecting extreme patent glare on dark shoes).
    const basePool = [];
    for (let k = 0; k <= 8; k++) {
      const s = lerpVal(Math.max(0.36, cavFront + 0.04), 0.88, k / 8);
      const fy = sToY(s);
      const [xL, xR] = getSpanAtY(fy);
      for (const pFrac of [0.10, 0.22, 0.35, 0.65, 0.78, 0.90]) {
        const c = sampleBoxXY(lerpVal(xL, xR, pFrac), fy, foreEdgeMedRGB);
        basePool.push({ rgb: c, lum: lumOf(c[0], c[1], c[2]) });
      }
    }
    basePool.sort((a, b) => a.lum - b.lum);
    const shoeBaseRGB = basePool.length ? basePool[Math.floor(basePool.length * 0.35)].rgb : foreEdgeMedRGB;
    const shoeBaseLum = lumOf(shoeBaseRGB[0], shoeBaseRGB[1], shoeBaseRGB[2]);
    // Glossy black patent leather can reflect bright white studio light right on the forefoot rim,
    // lifting foreEdgeLum >= 95 while the shoe body itself (35th-pct) stays jet black (< 60).
    const isDarkShoe = (foreEdgeLum < 95 && shoeBaseLum < 95) || shoeBaseLum < 60;

    const isDarkCollarLining = (c) => {
      // On dark/black shoes (e.g. black patent Oxfords with black insoles), NEVER discard dark leather
      // as "collar lining" — doing so deletes the entire heel counter and turns it light gray!
      if (foreEdgeLum < 115 || foreEdgeLum <= insoleLum + 45) return false;
      const lv = lumOf(c[0], c[1], c[2]);
      if (rgbDist(c, insoleRGB) < 42) return true;
      // On bright-leather shoes with dark insoles (e.g. Lotto white shoe + black/navy collar lining),
      // dark navy collar lining (~rgb(32,34,52)) sits within dist ~45..80 of pitch-black insole: reject it!
      if (foreEdgeLum > 165 && insoleLum < 60 && (rgbDist(c, insoleRGB) < 82 || lv < 78)) return true;
      return false;
    };

    let totalRearChecked = 0;
    let darkRearCount = 0;
    const allRearDarkSamples = [];
    const rearCurveSamples = [];
    for (let k = 0; k <= 5; k++) {
      const s = lerpVal(0.004, 0.032, k / 5);
      const fy = sToY(s);
      const [xL, xR] = getSpanAtY(fy);
      for (const pFrac of [0.26, 0.38, 0.50, 0.62, 0.74]) {
        const fx = lerpVal(xL, xR, pFrac);
        const c = sampleBoxXY(fx, fy, foreEdgeMedRGB);
        const lv = lumOf(c[0], c[1], c[2]);
        totalRearChecked++;
        if (lv < 85) {
          darkRearCount++;
          allRearDarkSamples.push({ rgb: c, lum: lv });
        }
        if (!isDarkCollarLining(c)) {
          rearCurveSamples.push({ rgb: c, lum: lv });
        }
      }
    }
    const rearFlankSamples = [];
    for (let k = 0; k <= 8; k++) {
      const s = lerpVal(Math.max(0.08, heelTrimFrac + 0.04), Math.min(0.26, cavFront * 0.82), k / 8);
      const fy = sToY(s);
      const [xL, xR] = getSpanAtY(fy);
      for (const pFrac of [0.016, 0.035, 0.058, 0.942, 0.965, 0.984]) {
        const fx = lerpVal(xL, xR, pFrac);
        const c = sampleBoxXY(fx, fy, foreEdgeMedRGB);
        const lv = lumOf(c[0], c[1], c[2]);
        totalRearChecked++;
        if (lv < 85) {
          darkRearCount++;
          allRearDarkSamples.push({ rgb: c, lum: lv });
        }
        if (!isDarkCollarLining(c)) {
          rearFlankSamples.push({ rgb: c, lum: lv });
        }
      }
    }

    const heelOuterRGB = (() => {
      // On dark shoes / dark-overlay sneakers (e.g. Black Patent Oxfords, Nike Dunk navy heel),
      // trust verified dark rear curve/flank samples directly and NEVER let bright glare or
      // noisy studio white in a staggered 2-shoe side photo turn the heel light gray!
      if (isDarkShoe) {
        const darkRear = [...rearCurveSamples, ...rearFlankSamples].filter((s) => s.lum < 115);
        if (darkRear.length >= 4) {
          darkRear.sort((a, b) => a.lum - b.lum);
          return darkRear[Math.floor(darkRear.length * 0.40)].rgb;
        }
        return shoeBaseRGB;
      }
      if (foreEdgeLum < 125 && rearCurveSamples.length >= 6) {
        rearCurveSamples.sort((a, b) => a.lum - b.lum);
        const curveDark = rearCurveSamples.filter((s) => s.lum < 120);
        if (curveDark.length >= rearCurveSamples.length * 0.35) {
          return curveDark[Math.floor(curveDark.length * 0.5)].rgb;
        }
      }
      // Two-tone heel authority from verified side view when no back photo is present (and distinct from forefoot color,
      // excluding near-white background bleed).
      const sideHeelLum = sideHeelOuterRGB ? lumOf(sideHeelOuterRGB[0], sideHeelOuterRGB[1], sideHeelOuterRGB[2]) : 255;
      const rearConfirmsLight =
        rearFlankSamples.length >= 6 &&
        rearFlankSamples.filter((s) => s.lum > 155).length >= rearFlankSamples.length * 0.5;
      if (
        hasRealSidePhoto &&
        sideHeelOuterRGB &&
        sideHeelLum < 215 &&
        !hasRealBackPhoto &&
        rgbDist(sideHeelOuterRGB, foreEdgeMedRGB) > 45 &&
        (foreEdgeLum >= 105 || rearConfirmsLight)
      ) {
        return sideHeelOuterRGB;
      }
      // True dark outer heel counter on two-tone light-toe sneaker (both outer rear flanks & rear curve dark)
      if (totalRearChecked >= 10 && darkRearCount / totalRearChecked >= 0.62 && allRearDarkSamples.length >= 4) {
        allRearDarkSamples.sort((a, b) => a.lum - b.lum);
        return allRearDarkSamples[Math.floor(allRearDarkSamples.length * 0.5)].rgb;
      }
      // On bright-leather sneakers (e.g. Lotto), use verified clean outer rear flank leather (white!).
      if (rearFlankSamples.length >= 6) {
        rearFlankSamples.sort((a, b) => a.lum - b.lum);
        if (foreEdgeLum > 165) {
          return rearFlankSamples[Math.floor(rearFlankSamples.length * 0.72)].rgb;
        }
        return rearFlankSamples[Math.floor(rearFlankSamples.length * 0.5)].rgb;
      }
      return foreEdgeMedRGB;
    })();

    // Measure clean midfoot quarter base leather color per flank:
    //  - On bright/two-tone sneakers (Lotto, Nike Dunk), 75th-percentile selects crisp white quarter leather.
    //  - On dark/black shoes (e.g. Black Patent Oxfords), 35th-percentile avoids glossy white studio glare!
    const measureMidQuarterBase = (isLeftInPhoto) => {
      const pool = [];
      for (let k = 0; k <= 10; k++) {
        const s = lerpVal(Math.max(0.34, cavFront + 0.03), 0.60, k / 10);
        const fy = sToY(s);
        const [xL, xR] = getSpanAtY(fy);
        for (const d of [0.06, 0.095, 0.13, 0.165, 0.195]) {
          const pFrac = isLeftInPhoto ? d : 1 - d;
          const c = sampleBoxXY(lerpVal(xL, xR, pFrac), fy, heelOuterRGB);
          pool.push({ rgb: c, lum: lumOf(c[0], c[1], c[2]) });
        }
      }
      if (pool.length < 4) return heelOuterRGB;
      pool.sort((a, b) => a.lum - b.lum);
      return pool[Math.floor(pool.length * (isDarkShoe ? 0.35 : 0.75))].rgb;
    };
    const midQuarterLeftRGB = measureMidQuarterBase(true);
    const midQuarterRightRGB = measureMidQuarterBase(false);

    // Precompute tangentially-smoothed outer mudguard color per row (clamped strictly inside trimmed
    // heel/toe bounds so dark toe-bumper tips never bleed into forefoot corner mudguards).
    const minValidS = heelTrimFrac + 0.008;
    const maxValidS = 1 - toeTrimFrac - 0.012;
    const mudLeftRGB = new Array(bh);
    const mudRightRGB = new Array(bh);
    for (let dy = 0; dy < bh; dy++) {
      const sRaw = toeUp ? 1 - dy / Math.max(1, bh - 1) : dy / Math.max(1, bh - 1);
      const sClamped = clampVal(sRaw, minValidS, maxValidS);
      const fyMud = sToY(sClamped);
      const [xL, xR] = getSpanAtY(fyMud);
      const span = Math.max(2, xR - xL);
      const avgBand = (p0, p1) => {
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let j = 0; j <= 4; j++) {
          const fx = xL + lerpVal(p0, p1, j / 4) * span;
          const c = sampleBoxXY(fx, fyMud, heelOuterRGB);
          r += c[0];
          g += c[1];
          b += c[2];
          n++;
        }
        return n ? [r / n, g / n, b / n] : heelOuterRGB;
      };
      mudLeftRGB[dy] = avgBand(0.025, 0.095);
      mudRightRGB[dy] = avgBand(0.905, 0.975);
    }
    // 5-row tangential smooth on forefoot mudguard samples
    const smoothRGBList = (list) => {
      const out = new Array(list.length);
      for (let i = 0; i < list.length; i++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let wSum = 0;
        for (let k = -2; k <= 2; k++) {
          const idx = clampVal(i + k, 0, list.length - 1);
          const wt = k === 0 ? 3 : Math.abs(k) === 1 ? 2 : 1;
          r += list[idx][0] * wt;
          g += list[idx][1] * wt;
          b += list[idx][2] * wt;
          wSum += wt;
        }
        out[i] = [r / wSum, g / wSum, b / wSum];
      }
      return out;
    };
    const mudLeftSmooth = smoothRGBList(mudLeftRGB);
    const mudRightSmooth = smoothRGBList(mudRightRGB);

    return {
      pb,
      bw,
      bh,
      toeUp,
      innerL,
      innerR,
      sToY,
      getSpanAtY,
      sampleBoxXY,
      toeTrimFrac,
      heelTrimFrac,
      cavBack,
      cavFront,
      tongueBack,
      tongueFront,
      insoleRGB,
      insoleLum,
      shoeBaseRGB,
      shoeBaseLum,
      isDarkShoe,
      heelOuterRGB,
      midQuarterLeftRGB,
      midQuarterRightRGB,
      mudLeftSmooth,
      mudRightSmooth,
    };
  };

  // Multi-POV upper atlas assembly (with foreground side isolation & real back heel projection).
  const mapUArchToPhotoP = (uLocal, pL, pR) => {
    const uSh = 0.28;
    if (uLocal <= uSh) {
      const t = clampVal(uLocal / uSh, 0, 1);
      return pL * Math.pow(t, 1.12);
    }
    if (uLocal >= 1 - uSh) {
      const t = clampVal((1 - uLocal) / uSh, 0, 1);
      return 1 - (1 - pR) * Math.pow(t, 1.12);
    }
    const td = (uLocal - uSh) / (1 - 2 * uSh);
    return lerpVal(pL, pR, td);
  };

  // --- 1. BUILD 1024x512 CONTINUOUS UNWRAPPED UPPER ATLAS ---
  const UW = 1024;
  const UH = 512;
  const upperData = new Uint8ClampedArray(UW * UH * 4);

  const sideConfigs = [
    { side: -1, uStart: 0.015, uEnd: 0.485, xPixelMin: 0, xPixelMax: 511 },
    { side: 1, uStart: 0.515, uEnd: 0.985, xPixelMin: 512, xPixelMax: 1023 },
  ];

  const analysisCache = new Map();
  const getAnalysis = (bx) => {
    const key = `${bx.u0?.toFixed(4)}_${bx.u1?.toFixed(4)}_${bx.v0?.toFixed(4)}_${bx.v1?.toFixed(4)}_${bx.toeUp ? 1 : 0}_${bx.diagSplit ? bx.diagSplit.keepSide : 0}`;
    if (!analysisCache.has(key)) analysisCache.set(key, analyzeBoxForUnwrap(bx));
    return analysisCache.get(key);
  };

  for (const cfg of sideConfigs) {
    const { box, mirrorX } = getBoxForSide(cfg.side);
    const info = getAnalysis(box);
    const backHeelBox = hasRealBackPhoto ? analyzeBackHeelBox(cfg.side) : null;

    for (let cy = 0; cy < UH; cy++) {
      // Three.js flipY=true: cy=0 -> v=1.0 (toe), cy=UH-1 -> v=0.0 (heel).
      const vUV = 1 - cy / (UH - 1);
      const vLocal = clampVal((vUV - 0.02) / (0.98 - 0.02), 0, 1);
      const srcS = lerpVal(info.heelTrimFrac, 1 - info.toeTrimFrac, vLocal);
      const fy = info.sToY(srcS);
      const [xL, xR] = info.getSpanAtY(fy);
      const dyIdx = clampVal(Math.round(fy - info.pb.py0), 0, info.bh - 1);

      const flipX = Boolean(info.toeUp) !== Boolean(mirrorX);
      const sampleAtP = (pPhoto) => {
        const pFinal = flipX ? 1 - pPhoto : pPhoto;
        const fx = lerpVal(xL, xR, clampVal(pFinal, 0.005, 0.995));
        return info.sampleBoxXY(fx, fy, info.heelOuterRGB);
      };

      const leftQuarterBase = flipX ? info.midQuarterRightRGB : info.midQuarterLeftRGB;
      const rightQuarterBase = flipX ? info.midQuarterLeftRGB : info.midQuarterRightRGB;
      const leftMudRGB = flipX ? info.mudRightSmooth[dyIdx] : info.mudLeftSmooth[dyIdx];
      const rightMudRGB = flipX ? info.mudLeftSmooth[dyIdx] : info.mudRightSmooth[dyIdx];

      // Zone weights along shoe length vLocal (0=heel -> 1=toe)
      const rearHeelMask = 1 - smooth01(info.cavFront - 0.04, info.cavFront + 0.03, vLocal);
      const forefootMask = smooth01(0.62, 0.68, vLocal);
      const midQuarterMask = clampVal((1 - rearHeelMask) * (1 - forefootMask), 0, 1);

      // In the entire midfoot quarter (vLocal in [cavFront .. 0.64]), fill the lower cuff right above
      // the midsole with the clean quarter base leather color (never repeating dark side-logo edge pixels
      // downward into tree-trunk legs or blocks under the Swoosh / Lotto double-lozenge!).
      // In the forefoot (vLocal >= 0.64), forefootMask smoothly hands over to the solid mudguard.
      const leftUseCuffBase = midQuarterMask;
      const rightUseCuffBase = midQuarterMask;

      // Clean rear-heel leather color on this row (verified outer shell only — rejects collar foam & black lining!)
      const leftHeelOuter = (() => {
        const s0 = sampleAtP(0.022);
        return rgbDist(s0, info.heelOuterRGB) < 40
          ? [lerpVal(info.heelOuterRGB[0], s0[0], 0.45), lerpVal(info.heelOuterRGB[1], s0[1], 0.45), lerpVal(info.heelOuterRGB[2], s0[2], 0.45)]
          : info.heelOuterRGB;
      })();
      const rightHeelOuter = (() => {
        const s0 = sampleAtP(0.978);
        return rgbDist(s0, info.heelOuterRGB) < 40
          ? [lerpVal(info.heelOuterRGB[0], s0[0], 0.45), lerpVal(info.heelOuterRGB[1], s0[1], 0.45), lerpVal(info.heelOuterRGB[2], s0[2], 0.45)]
          : info.heelOuterRGB;
      })();

      for (let cx = cfg.xPixelMin; cx <= cfg.xPixelMax; cx++) {
        const uUV = cx / (UW - 1);
        const uLocal = clampVal((uUV - cfg.uStart) / (cfg.uEnd - cfg.uStart), 0, 1);
        const isLeftWall = uLocal < 0.28;
        const isRightWall = uLocal > 0.72;
        const wallElev = isLeftWall ? uLocal / 0.28 : isRightWall ? (1 - uLocal) / 0.28 : 1.0;

        let rgb;
        if (rearHeelMask > 0.99 || (vLocal < info.cavFront + 0.01 && !isLeftWall && !isRightWall)) {
          // Rear heel counter & rear quarter walls (vLocal < cavFront):
          // Paint clean outer heel-counter leather across the entire rear shell so neither dark inner
          // collar lining (Lotto) nor white/grey inner collar foam (Nike Dunk) ever bleeds outside!
          const tAcross = clampVal(uLocal, 0, 1);
          const baseHeel = [
            lerpVal(leftHeelOuter[0], rightHeelOuter[0], tAcross),
            lerpVal(leftHeelOuter[1], rightHeelOuter[1], tAcross),
            lerpVal(leftHeelOuter[2], rightHeelOuter[2], tAcross),
          ];
          const shade = lerpVal(-4.5, 3.5, clampVal(wallElev, 0, 1));
          const grain = (((cx * 11 + cy * 17) % 5) - 2) * 0.45;
          rgb = [baseHeel[0] + shade + grain, baseHeel[1] + shade + grain, baseHeel[2] + shade + grain];
        } else {
          // Midfoot + Forefoot: clean 3-band sidewall (lower cuff -> mid-quarter logo / mudguard -> eyestay shoulder)
          // seamlessly joined to the crisp dorsal top (laces, eyestay, perforated toe box).
          let sampledRGB;
          if (isLeftWall || isRightWall) {
            const quarterBase = isLeftWall ? leftQuarterBase : rightQuarterBase;
            const mudBase = isLeftWall ? leftMudRGB : rightMudRGB;
            const useCuff = isLeftWall ? leftUseCuffBase : rightUseCuffBase;

            // Midfoot un-foreshortening:
            //  wallElev in [0.00..0.24] (uLocal 0..0.067): clean lower cuff above midsole
            //  wallElev in [0.24..0.84] (uLocal 0.067..0.235): outer flank logo / Swoosh band p in [0.008..0.155]
            //  wallElev in [0.84..1.00] (uLocal 0.235..0.280): smooth transition to eyestay edge p in [0.155..0.220]
            let pSideMid;
            if (wallElev <= 0.24) {
              pSideMid = 0.008;
            } else if (wallElev <= 0.84) {
              const tLogo = (wallElev - 0.24) / 0.60;
              pSideMid = lerpVal(0.008, 0.155, Math.pow(tLogo, 1.04));
            } else {
              const tSh = (wallElev - 0.84) / 0.16;
              pSideMid = lerpVal(0.155, 0.220, tSh);
            }

            // Forefoot mudguard un-foreshortening:
            //  wallElev in [0.00..0.68]: clean solid mudguard leather (tangentially smoothed -> zero sawtooth!)
            //  wallElev in [0.68..1.00]: smooth transition across mudguard stitch line into dorsal toe box
            const pSideFore = wallElev <= 0.68
              ? lerpVal(0.015, 0.095, wallElev / 0.68)
              : lerpVal(0.095, 0.220, (wallElev - 0.68) / 0.32);

            const pSide = lerpVal(pSideMid, pSideFore, forefootMask);
            const pPhoto = isLeftWall ? pSide : 1 - pSide;
            const rawSideRGB = sampleAtP(pPhoto);

            // Blend lower cuff cleanly above midsole so side logos float cleanly at mid-quarter height
            // with spotless quarter leather underneath (zero dark vertical legs under logos).
            const cuffBlend = (1 - smooth01(0.16, 0.27, wallElev)) * useCuff;
            const midWithCuff = [
              lerpVal(rawSideRGB[0], quarterBase[0], cuffBlend),
              lerpVal(rawSideRGB[1], quarterBase[1], cuffBlend),
              lerpVal(rawSideRGB[2], quarterBase[2], cuffBlend),
            ];

            // Blend forefoot lower wall with tangentially smoothed mudguard color for crisp welt seam.
            const mudSmoothW = (1 - smooth01(0.55, 0.78, wallElev)) * forefootMask * 0.72;
            sampledRGB = [
              lerpVal(midWithCuff[0], mudBase[0], mudSmoothW),
              lerpVal(midWithCuff[1], mudBase[1], mudSmoothW),
              lerpVal(midWithCuff[2], mudBase[2], mudSmoothW),
            ];
          } else {
            const pPhoto = mapUArchToPhotoP(uLocal, 0.22, 0.78);
            sampledRGB = sampleAtP(pPhoto);
          }

          // Smooth C1 transition from rear heel counter into midfoot quarter.
          if (rearHeelMask > 0.001) {
            const tAcross = clampVal(uLocal, 0, 1);
            const baseHeel = [
              lerpVal(leftHeelOuter[0], rightHeelOuter[0], tAcross),
              lerpVal(leftHeelOuter[1], rightHeelOuter[1], tAcross),
              lerpVal(leftHeelOuter[2], rightHeelOuter[2], tAcross),
            ];
            const shade = lerpVal(-4.5, 3.5, clampVal(wallElev, 0, 1));
            rgb = [
              lerpVal(sampledRGB[0], baseHeel[0] + shade, rearHeelMask),
              lerpVal(sampledRGB[1], baseHeel[1] + shade, rearHeelMask),
              lerpVal(sampledRGB[2], baseHeel[2] + shade, rearHeelMask),
            ];
          } else {
            rgb = sampledRGB;
          }
        }

        // Multi-POV real side-view photo override on vertical sidewalls with foreground shoe isolation
        // and per-column adaptive white-midsole trim (so curved rear wedge soles never bleed onto black heels).
        if (hasRealSidePhoto && sideViewBox && (uLocal < 0.30 || uLocal > 0.70)) {
          const sideT = uLocal < 0.5 ? (uLocal / 0.28) : ((1 - uLocal) / 0.28);
          const sideBackFade = rearHeelMask > 0.01 && hasRealBackPhoto
            ? (1 - rearHeelMask * smooth01(0.08, 0.22, uLocal) * (1 - smooth01(0.78, 0.92, uLocal)))
            : 1.0;
          const blendW = (1 - smooth01(0.84, 1.07, sideT)) * sideBackFade;
          if (blendW > 0.01) {
            const along = sideViewBox.toeLeft ? (1 - vLocal) : vLocal;
            const sfx = lerpVal(sideViewBox.px0, sideViewBox.px1, clampVal(along * 0.94 + 0.03, 0.01, 0.99));
            const dx = clampVal(Math.round(sfx) - sideViewBox.px0, 0, sideViewBox.w - 1);
            const bY = sideBotY[dx];
            const tY = sideTopY[dx];
            const upperBotY = sideViewBox.upperBotY[dx];
            const soleCutPx = Math.max(4, bY - upperBotY);
            const profileHFrac = clampVal(0.38 + 0.58 * smooth01(0.08, 0.72, 1 - vLocal), 0.38, 0.96);
            const upperMaxPx = Math.min(bY - tY, sideFrontRefH * profileHFrac);
            const upperTopY = Math.max(tY + 1, bY - Math.max(soleCutPx + 4, upperMaxPx));
            const sfy = lerpVal(upperBotY, upperTopY, clampVal(sideT, 0, 1));
            if (isFg(sideViewRgba, sideViewWidth, Math.round(sfx), Math.round(sfy), sideViewAlphaCut, 60)) {
              const sideRGB = sampleBilinear(sideViewRgba, sideViewWidth, sideViewHeight, sfx, sfy, rgb, sideViewAlphaCut);
              rgb = [
                lerpVal(rgb[0], sideRGB[0], blendW),
                lerpVal(rgb[1], sideRGB[1], blendW),
                lerpVal(rgb[2], sideRGB[2], blendW),
              ];
            }
          }
        }

        // Multi-POV real back-view photo projection onto the rear heel counter (eliminates white center oval & captures heel tab).
        if (backHeelBox && rearHeelMask > 0.01) {
          const uCenterFade = smooth01(0.08, 0.22, uLocal) * (1 - smooth01(0.78, 0.92, uLocal));
          const backWeight = clampVal(rearHeelMask * uCenterFade, 0, 1);
          if (backWeight > 0.01) {
            const heelEndV = Math.max(0.11, info.cavBack + 0.04);
            const yNorm = clampVal((vLocal / heelEndV) * Math.sin(uLocal * Math.PI), 0, 1);
            const bfy = lerpVal(backHeelBox.upperBotY, backHeelBox.upperTopY, yNorm);
            const dyB = clampVal(Math.round(bfy - backHeelBox.py0), 0, backHeelBox.bh - 1);
            const pBackX = clampVal(1 - uLocal, 0.06, 0.94);
            const bfx = lerpVal(backHeelBox.rowL[dyB], backHeelBox.rowR[dyB], pBackX);
            if (isFg(backViewRgba, backViewWidth, Math.round(bfx), Math.round(bfy), backViewAlphaCut, 60)) {
              const backRGB = sampleBilinear(backViewRgba, backViewWidth, backViewHeight, bfx, bfy, rgb, backViewAlphaCut);
              rgb = [
                lerpVal(rgb[0], backRGB[0], backWeight),
                lerpVal(rgb[1], backRGB[1], backWeight),
                lerpVal(rgb[2], backRGB[2], backWeight),
              ];
            }
          }
        }

        // Compress blown-out achromatic patent-leather studio glare on dark shoes (toe cap / heel counter)
        // into smooth glossy dark-leather sheen so 3D diffuse maps never show white cutout holes while
        // Three.js PBR (`roughness: 0.16`) renders authentic moving specular highlights.
        if (info.isDarkShoe) {
          const pxLum = lumOf(rgb[0], rgb[1], rgb[2]);
          const pxCh = chromaOf(rgb[0], rgb[1], rgb[2]);
          if ((vLocal >= 0.60 || vLocal <= 0.30) && pxLum > 105 && pxCh < 28) {
            const targetLum = 24 + smooth01(105, 255, pxLum) * 52;
            const scale = targetLum / Math.max(1, pxLum);
            const blend = smooth01(100, 155, pxLum);
            rgb = [
              lerpVal(rgb[0], rgb[0] * scale + info.shoeBaseRGB[0] * 0.22, blend),
              lerpVal(rgb[1], rgb[1] * scale + info.shoeBaseRGB[1] * 0.22, blend),
              lerpVal(rgb[2], rgb[2] * scale + info.shoeBaseRGB[2] * 0.22, blend),
            ];
          } else if ((uLocal < 0.28 || uLocal > 0.72) && pxLum > 165 && pxCh < 22) {
            const midTarget = 32 + smooth01(165, 255, pxLum) * 54;
            const scale = midTarget / Math.max(1, pxLum);
            const blend = smooth01(165, 215, pxLum);
            rgb = [
              lerpVal(rgb[0], rgb[0] * scale + info.shoeBaseRGB[0] * 0.20, blend),
              lerpVal(rgb[1], rgb[1] * scale + info.shoeBaseRGB[1] * 0.20, blend),
              lerpVal(rgb[2], rgb[2] * scale + info.shoeBaseRGB[2] * 0.20, blend),
            ];
          }
        }

        const outO = (cy * UW + cx) * 4;
        upperData[outO] = clampVal(Math.round(rgb[0]), 0, 255);
        upperData[outO + 1] = clampVal(Math.round(rgb[1]), 0, 255);
        upperData[outO + 2] = clampVal(Math.round(rgb[2]), 0, 255);
        upperData[outO + 3] = 255;
      }
    }

    // Gentle local sharpening strictly inside the midfoot logo band so side logos stay crisp
    // without amplifying 1px edge noise on mudguards or heels.
    const snap = upperData.slice();
    const sharpAmount = 0.18;
    for (let cy = 1; cy < UH - 1; cy++) {
      const vUV = 1 - cy / (UH - 1);
      const vLocal = (vUV - 0.02) / (0.98 - 0.02);
      if (vLocal < info.cavFront + 0.02 || vLocal > 0.68) continue;
      for (let cx = cfg.xPixelMin + 1; cx < cfg.xPixelMax; cx++) {
        const uUV = cx / (UW - 1);
        const uLocal = (uUV - cfg.uStart) / (cfg.uEnd - cfg.uStart);
        if (uLocal < 0.06 || uLocal > 0.94 || (uLocal > 0.24 && uLocal < 0.76)) continue;
        const o = (cy * UW + cx) * 4;
        const oL = o - 4;
        const oR = o + 4;
        const oU = o - UW * 4;
        const oD = o + UW * 4;
        for (let ch = 0; ch < 3; ch++) {
          const blur = (snap[oL + ch] + snap[oR + ch] + snap[oU + ch] + snap[oD + ch]) * 0.25;
          const v = snap[o + ch] + (snap[o + ch] - blur) * sharpAmount;
          upperData[o + ch] = clampVal(Math.round(v), 0, 255);
        }
      }
    }
  }

  // --- 2. BUILD 256x256 DEDICATED CAVITY-FREE TONGUE TEXTURE ---
  const TW = 256;
  const TH = 256;
  const tongueData = new Uint8ClampedArray(TW * TH * 4);
  const tongueInfo = getAnalysis(primaryBox);

  // Measure row shoulder & center luminance from heel->toe to pinpoint the exact clean tongue crest
  // (immediately forward of the ankle cavity lip) and exact top lace bar (never including dark laces!).
  const measureTongueRow = (s) => {
    const fy = tongueInfo.sToY(s);
    const [xL, xR] = tongueInfo.getSpanAtY(fy);
    let shR = 0;
    let shG = 0;
    let shB = 0;
    let shCnt = 0;
    for (const pSh of [0.28, 0.32, 0.36, 0.64, 0.68, 0.72]) {
      const c = tongueInfo.sampleBoxXY(lerpVal(xL, xR, pSh), fy, domRGB);
      shR += c[0];
      shG += c[1];
      shB += c[2];
      shCnt++;
    }
    let cLumSum = 0;
    let cMaxLum = 0;
    let cCnt = 0;
    for (let j = 0; j <= 8; j++) {
      const c = tongueInfo.sampleBoxXY(lerpVal(xL, xR, lerpVal(0.32, 0.68, j / 8)), fy, domRGB);
      const lv = lumOf(c[0], c[1], c[2]);
      cLumSum += lv;
      if (lv > cMaxLum) cMaxLum = lv;
      cCnt++;
    }
    const shRGB = shCnt ? [shR / shCnt, shG / shCnt, shB / shCnt] : domRGB;
    return {
      shRGB,
      shLum: lumOf(shRGB[0], shRGB[1], shRGB[2]),
      centerLum: cCnt ? cLumSum / cCnt : 180,
      centerMaxLum: cMaxLum,
    };
  };

  // Scan forward from inside cavity (s=0.16..0.44) to locate the exact bright tongue crest row
  // (catches both Lotto white tongue at s~0.26..0.37 and Nike Dunk white NIKE tag at s~0.25..0.34!).
  let detectedBack = clampVal(tongueInfo.cavFront + 0.01, 0.22, 0.44);
  const scanStartS = clampVal(Math.min(0.18, tongueInfo.cavBack + 0.08), 0.12, 0.24);
  const scanEndS = clampVal(Math.max(0.42, tongueInfo.cavFront + 0.08), 0.36, 0.48);
  const nFwdScan = 48;
  let peakBrightLum = tongueInfo.insoleLum;
  for (let i = 0; i <= nFwdScan; i++) {
    const s = lerpVal(scanStartS, scanEndS, i / nFwdScan);
    const m = measureTongueRow(s);
    if (m.shLum > peakBrightLum) peakBrightLum = m.shLum;
  }
  const hasBrightTongue = peakBrightLum > tongueInfo.insoleLum + 26;
  if (hasBrightTongue) {
    const enterThresh = lerpVal(tongueInfo.insoleLum, peakBrightLum, 0.62);
    for (let i = 0; i <= nFwdScan; i++) {
      const s = lerpVal(scanStartS, scanEndS, i / nFwdScan);
      const m = measureTongueRow(s);
      if (m.shLum >= enterThresh && rgbDist(m.shRGB, tongueInfo.insoleRGB) > 28) {
        detectedBack = clampVal(s + 0.008, 0.21, 0.44);
        break;
      }
    }
  }

  // Sample clean tongue base fabric color right inside [detectedBack .. detectedBack + 0.085].
  const tongueSamples = [];
  for (let k = 0; k <= 8; k++) {
    const s = lerpVal(detectedBack + 0.005, Math.min(0.56, detectedBack + 0.085), k / 8);
    const fy = tongueInfo.sToY(s);
    const [xL, xR] = tongueInfo.getSpanAtY(fy);
    for (let j = 0; j <= 8; j++) {
      const fx = lerpVal(xL, xR, lerpVal(0.28, 0.72, j / 8));
      const c = tongueInfo.sampleBoxXY(fx, fy, domRGB);
      const lv = lumOf(c[0], c[1], c[2]);
      if (hasBrightTongue && rgbDist(c, tongueInfo.insoleRGB) < 28 && lv < peakBrightLum - 25) continue;
      tongueSamples.push({ rgb: c, lum: lv });
    }
  }
  tongueSamples.sort((a, b) => a.lum - b.lum);
  const tongueBaseRGB = tongueSamples.length >= 4
    ? tongueSamples[Math.floor(tongueSamples.length * 0.78)].rgb
    : parseHex(primaryBox?.tongueColor || shoeLayout.tongueColor, [240, 241, 244]);
  const tongueBaseLum = lumOf(tongueBaseRGB[0], tongueBaseRGB[1], tongueBaseRGB[2]);

  // Walk forward from detectedBack to find where the top lace bar begins (stops strictly BEFORE dark laces!).
  let safeTongueBack = detectedBack;
  let safeTongueFront = clampVal(detectedBack + 0.088, detectedBack + 0.050, 0.52);
  for (let i = 4; i <= 28; i++) {
    const sTest = detectedBack + i * 0.0045;
    if (sTest > 0.52) break;
    const m = measureTongueRow(sTest);
    // Dark horizontal lace bar cuts across both shoulders and center (e.g. Nike Dunk navy top lace)
    if (tongueBaseLum > 165 && m.centerLum < tongueBaseLum - 44 && m.shLum < tongueBaseLum - 32) {
      safeTongueFront = clampVal(sTest - 0.014, safeTongueBack + 0.042, 0.52);
      break;
    }
  }
  // Ensure we stay cleanly ahead of insole cavity lip.
  if (hasBrightTongue) {
    for (let i = 0; i <= 16; i++) {
      const sTest = lerpVal(safeTongueBack, safeTongueFront - 0.025, i / 16);
      const m = measureTongueRow(sTest);
      if (m.shLum >= tongueBaseLum - 24 && rgbDist(m.shRGB, tongueInfo.insoleRGB) > 26) {
        safeTongueBack = sTest;
        break;
      }
    }
  }
  if (safeTongueFront < safeTongueBack + 0.042) {
    safeTongueFront = Math.min(0.54, safeTongueBack + 0.058);
  }

  for (let ty = 0; ty < TH; ty++) {
    // Three.js flipY=true: ty=0 -> v=1.0 (top tongue crest), ty=TH-1 -> v=0.0 (base at laces).
    const vUV = 1 - ty / (TH - 1);
    const vNorm = clampVal((vUV - 0.04) / (0.96 - 0.04), 0, 1);

    // Center the verified tongue tag patch inside vNorm [0.16..0.78] with clean padded tongue margins above/below.
    const inTagV = clampVal((vNorm - 0.16) / (0.78 - 0.16), 0, 1);
    const topFeather = smooth01(0.70, 0.84, vNorm);
    const botFeather = 1 - smooth01(0.10, 0.22, vNorm);
    const sSample = lerpVal(safeTongueFront, safeTongueBack, inTagV);
    const fy = tongueInfo.sToY(sSample);
    const [xL, xR] = tongueInfo.getSpanAtY(fy);

    for (let tx = 0; tx < TW; tx++) {
      const uUV = tx / (TW - 1);
      const uNorm = clampVal((uUV - 0.04) / (0.96 - 0.04), 0, 1);
      // Crop strictly inside tongue interior [0.28..0.72] framed inside uNorm [0.16..0.84] so dark side
      // collar piping / eyestays stay out while LOTTO / NIKE text stays sharp & naturally proportioned.
      const inTagU = clampVal((uNorm - 0.16) / (0.84 - 0.16), 0, 1);
      const uOrient = tongueInfo.toeUp ? 1 - inTagU : inTagU;
      const pX = lerpVal(0.28, 0.72, uOrient);
      const fx = lerpVal(xL, xR, pX);

      let rgb = tongueInfo.sampleBoxXY(fx, fy, tongueBaseRGB);

      // Belt-and-suspenders guard strictly at the TOP crest & far outer margins (never inside central tag text!).
      const isTopCrestEdge = vNorm > 0.72 || uNorm < 0.16 || uNorm > 0.84;
      if (
        isTopCrestEdge &&
        tongueBaseLum > tongueInfo.insoleLum + 28 &&
        rgbDist(rgb, tongueInfo.insoleRGB) < 32 &&
        rgbDist(rgb, tongueBaseRGB) > 30
      ) {
        rgb = tongueBaseRGB;
      }

      // Feather top rounded padded tongue crest, bottom lace edge, and side margins cleanly into tongueBaseRGB.
      const sideEdgeFeather = Math.max(1 - smooth01(0.08, 0.22, uNorm), smooth01(0.78, 0.92, uNorm));
      const totalFeather = clampVal(Math.max(topFeather, botFeather, sideEdgeFeather), 0, 1);
      const grain = (((tx * 13 + ty * 7) % 5) - 2) * 0.55;
      const r = lerpVal(rgb[0], tongueBaseRGB[0] + grain, totalFeather);
      const g = lerpVal(rgb[1], tongueBaseRGB[1] + grain, totalFeather);
      const b = lerpVal(rgb[2], tongueBaseRGB[2] + grain, totalFeather);

      const o = (ty * TW + tx) * 4;
      tongueData[o] = clampVal(Math.round(r), 0, 255);
      tongueData[o + 1] = clampVal(Math.round(g), 0, 255);
      tongueData[o + 2] = clampVal(Math.round(b), 0, 255);
      tongueData[o + 3] = 255;
    }
  }

  return {
    upperWidth: UW,
    upperHeight: UH,
    upperData,
    tongueWidth: TW,
    tongueHeight: TH,
    tongueData,
    hasUnwrappedUpperAtlas: true,
    hasDedicatedTongueTexture: true,
    isDarkUpper: Boolean(tongueInfo.isDarkShoe),
    safeTongueBack,
    safeTongueFront,
    usedRealSidePhoto: hasRealSidePhoto,
    usedRealBackPhoto: hasRealBackPhoto,
  };
}

function extractShoeRgbaFromSource(imgData, canvas) {
  let rgbaData = imgData?.data || null;
  let width = imgData?.width || 0;
  let height = imgData?.height || 0;
  if ((!rgbaData || !width || !height) && canvas) {
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const read = ctx?.getImageData?.(0, 0, canvas.width, canvas.height);
      if (read) {
        rgbaData = read.data;
        width = read.width;
        height = read.height;
      }
    } catch {
      return null;
    }
  }
  if (!rgbaData || width < 8 || height < 8) return null;
  return { rgbaData, width, height };
}

function makeShoeTextureFromRGBA(data, w, h) {
  if (typeof document !== 'undefined') {
    try {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (ctx && typeof ImageData !== 'undefined') {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        return { tex, canvas: c };
      }
    } catch {
      // fall through to DataTexture
    }
  }
  const dt = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  dt.flipY = true;
  dt.colorSpace = THREE.SRGBColorSpace;
  dt.wrapS = THREE.ClampToEdgeWrapping;
  dt.wrapT = THREE.ClampToEdgeWrapping;
  dt.magFilter = THREE.LinearFilter;
  dt.minFilter = THREE.LinearMipmapLinearFilter;
  dt.generateMipmaps = true;
  dt.needsUpdate = true;
  return { tex: dt, canvas: null };
}

/**
 * Wraps synthesizeShoeSurfaceBuffers into Three.js CanvasTextures (or DataTextures in headless mode)
 * for direct consumption by GarmentMesh3D shoe materials.
 */
export function buildShoeSurfaceTextures({
  imgData = null,
  canvas = null,
  shoeLayout = null,
  dominantColor = '#e2e4e8',
  sideViewImgData = null,
  sideViewLayout = null,
  backViewImgData = null,
  backViewLayout = null,
} = {}) {
  if (!shoeLayout || shoeLayout.mode === 'side') return null;
  const src = extractShoeRgbaFromSource(imgData, canvas);
  if (!src) return null;

  const synthesized = synthesizeShoeSurfaceBuffers({
    rgbaData: src.rgbaData,
    width: src.width,
    height: src.height,
    shoeLayout,
    dominantColor,
    sideViewRgba: sideViewImgData?.data || null,
    sideViewWidth: sideViewImgData?.width || 0,
    sideViewHeight: sideViewImgData?.height || 0,
    sideViewLayout,
    backViewRgba: backViewImgData?.data || null,
    backViewWidth: backViewImgData?.width || 0,
    backViewHeight: backViewImgData?.height || 0,
    backViewLayout,
  });
  if (!synthesized) return null;

  const upper = makeShoeTextureFromRGBA(synthesized.upperData, synthesized.upperWidth, synthesized.upperHeight);
  const tongue = makeShoeTextureFromRGBA(synthesized.tongueData, synthesized.tongueWidth, synthesized.tongueHeight);
  return {
    upperTexture: upper.tex,
    tongueTexture: tongue.tex,
    upperCanvas: upper.canvas,
    tongueCanvas: tongue.canvas,
    upperData: synthesized.upperData,
    tongueData: synthesized.tongueData,
    upperWidth: synthesized.upperWidth,
    upperHeight: synthesized.upperHeight,
    tongueWidth: synthesized.tongueWidth,
    tongueHeight: synthesized.tongueHeight,
    hasUnwrappedUpperAtlas: true,
    hasDedicatedTongueTexture: true,
    isDarkUpper: Boolean(synthesized.isDarkUpper),
    usedRealSidePhoto: synthesized.usedRealSidePhoto,
  };
}

/**
 * Wraps synthesizeBootSurfaceAtlas into a Three.js texture for boots.
 */
export function buildBootSurfaceTextures({
  imgData = null,
  canvas = null,
  shoeLayout = null,
  dominantColor = '#6b6b6e',
  sideViewImgData = null,
  sideViewLayout = null,
  backViewImgData = null,
  backViewLayout = null,
} = {}) {
  if (!shoeLayout || shoeLayout.mode === 'side') return null;
  const src = extractShoeRgbaFromSource(imgData, canvas);
  if (!src) return null;

  const synthesized = synthesizeBootSurfaceAtlas({
    rgbaData: src.rgbaData,
    width: src.width,
    height: src.height,
    shoeLayout,
    dominantColor,
    sideViewRgba: sideViewImgData?.data || null,
    sideViewWidth: sideViewImgData?.width || 0,
    sideViewHeight: sideViewImgData?.height || 0,
    sideViewLayout,
    backViewRgba: backViewImgData?.data || null,
    backViewWidth: backViewImgData?.width || 0,
    backViewHeight: backViewImgData?.height || 0,
    backViewLayout,
  });
  if (!synthesized) return null;

  const upper = makeShoeTextureFromRGBA(synthesized.data, synthesized.width, synthesized.height);
  return {
    upperTexture: upper.tex,
    tongueTexture: null,
    upperCanvas: upper.canvas,
    upperData: synthesized.data,
    upperWidth: synthesized.width,
    upperHeight: synthesized.height,
    hasBootAtlas: true,
    bootAtlasSpec: synthesized.spec,
  };
}

export function normalizeSlipOnFootwearSpec(spec, garmentText = '') {
  if (!spec || spec.kind !== 'flat') return spec;
  const text = String(garmentText || '').toLowerCase();
  const isOpenTopFlat = /(?:^|[^\p{L}\p{N}])(?:ballet|ballerina|mary\s*jane|slingback|d['’]orsay|court\s*shoe|pumps?|[הו]?בלרינה)(?=$|[^\p{L}\p{N}])/iu.test(text);
  const isClosedSlipOn = !isOpenTopFlat &&
    /(?:slip[-\s]?on|סליפ[-\s]?און|loafer|moccasin|espadrille|boat\s*shoe|deck\s*shoe|driving\s*shoe|monk\s*strap|smoking\s*shoe)/i.test(text);
  if (!isClosedSlipOn) return spec;
  return {
    ...spec,
    kind: 'loafer',
    collar: Math.min(Number(spec.collar) || 0.092, 0.092),
    hasTongue: true,
  };
}

/**
 * Strips detached collar-interior cylinders/plugs (materialIndex 2) from non-boot shoes,
 * replaces them with a flush anatomical footbed deck built from the outsole contour,
 * and adds comfortable dorsal/lateral upper room for closed loafers/slip-ons/sneakers
 * so avatar feet sit naturally inside the shoe without shrinking or forward displacement.
 */
export function refineClosedShoeGeometry(geo, { isMale = false, spec = null, standalone = false } = {}) {
  if (!geo || !geo.attributes?.position || !Array.isArray(geo.groups)) return geo;
  const kind = spec?.kind || 'sneaker';
  if (kind === 'sandal' || kind === 'boot' || kind === 'ankle_boot' || geo.userData?.hasSculptedOpenCollar) return geo;

  // Sculpted closed sneaker / loafer lasts built by footwearBuilder3D already include watertight
  // rolled collar lining (group 2), recessed footbed, and dedicated tongue (group 3).
  // Preserve 100% of their authentic silhouette in standalone mode, and apply only gentle,
  // floor-only anatomical clearance on avatar feet (never crushing the toe box or heel counter).
  if (geo.userData?.hasSculptedClosedLast) {
    if (standalone) return geo;

    const posAttr = geo.attributes.position;
    const idxAttr = geo.getIndex();
    if (!posAttr || !idxAttr) return geo;

    const out = geo.clone();
    out.userData = { ...(geo.userData || {}) };
    const arr = out.attributes.position.array;
    const indices = idxAttr.array;

    const soleVerts = new Set();
    const fitVerts = new Set();
    for (const grp of out.groups) {
      const end = grp.start + grp.count;
      for (let i = grp.start; i < end; i++) {
        const vi = indices[i];
        if (grp.materialIndex === 1) {
          soleVerts.add(vi);
        } else if (grp.materialIndex === 0 || grp.materialIndex === 3) {
          fitVerts.add(vi);
        }
      }
    }

    const smooth = (e0, e1, v) => {
      const t = Math.max(0, Math.min(1, (v - e0) / Math.max(1e-4, e1 - e0)));
      return t * t * (3 - 2 * t);
    };

    const footCxAbs = isMale ? 0.1485 : 0.1715;
    const heelZ = isMale ? -0.070 : -0.013;
    const ankleZ = isMale ? -0.005 : 0.035;
    const ballZ = isMale ? 0.122 : 0.168;
    const toeZ = isMale ? 0.197 : 0.239;

    // Bare avatar dorsal foot height profile (strictly floor-only clearance so zero instep poke-through).
    const dorsalKnots = isMale
      ? [
          [0.025, 0.082],
          [0.044, 0.088],
          [0.063, 0.082],
          [0.082, 0.072],
          [0.101, 0.059],
          [0.120, 0.046],
          [0.140, 0.036],
          [0.159, 0.028],
          [0.178, 0.023],
          [0.197, 0.020],
        ]
      : [
          [0.059, 0.086],
          [0.077, 0.088],
          [0.095, 0.084],
          [0.113, 0.073],
          [0.131, 0.058],
          [0.149, 0.051],
          [0.167, 0.040],
          [0.185, 0.032],
          [0.203, 0.026],
          [0.221, 0.022],
          [0.239, 0.019],
        ];
    const evalFootTopY = (zVal) => {
      if (zVal <= dorsalKnots[0][0]) return dorsalKnots[0][1];
      const last = dorsalKnots[dorsalKnots.length - 1];
      if (zVal >= last[0]) return last[1];
      for (let i = 0; i < dorsalKnots.length - 1; i++) {
        const a = dorsalKnots[i];
        const b = dorsalKnots[i + 1];
        if (zVal >= a[0] && zVal <= b[0]) {
          const t = (zVal - a[0]) / Math.max(1e-4, b[0] - a[0]);
          return a[1] + (b[1] - a[1]) * t;
        }
      }
      return last[1];
    };

    const soleTopBins = [];
    for (const vi of soleVerts) {
      const b = vi * 3;
      soleTopBins.push([arr[b + 2], arr[b + 1]]);
    }
    const getLocalSoleTopY = (zVal) => {
      let bestY = -Infinity;
      for (let i = 0; i < soleTopBins.length; i++) {
        if (Math.abs(soleTopBins[i][0] - zVal) <= 0.018 && soleTopBins[i][1] > bestY) {
          bestY = soleTopBins[i][1];
        }
      }
      return Number.isFinite(bestY) ? bestY : (kind === 'sneaker' ? 0.004 : -0.004);
    };

    let moved = false;
    for (const vi of fitVerts) {
      if (soleVerts.has(vi)) continue;
      const b = vi * 3;
      const xOld = arr[b];
      const yOld = arr[b + 1];
      const zOld = arr[b + 2];
      const localSoleTopY = getLocalSoleTopY(zOld);
      if (yOld <= localSoleTopY + 0.0025) continue;

      const sign = xOld < 0 ? -1 : 1;
      const absX = Math.abs(xOld);
      let xNew = xOld;
      let yNew = yOld;

      // 1. Subtle midfoot lateral fullness only in lower quarter wall (zero toe-box distortion).
      if (yOld < 0.056 && zOld > heelZ + 0.012 && zOld < ballZ + 0.018) {
        const wallBellY = smooth(localSoleTopY + 0.0025, localSoleTopY + 0.014, yOld) * (1 - smooth(0.036, 0.056, yOld));
        const zGate = smooth(heelZ + 0.012, heelZ + 0.036, zOld) * (1 - smooth(ballZ - 0.005, ballZ + 0.018, zOld));
        const dxFoot = absX - footCxAbs;
        const sideGain = dxFoot > 0 ? (isMale ? 0.0045 : 0.0040) : 0.0020;
        const distGate = smooth(0.018, 0.034, Math.abs(dxFoot));
        const deltaX = (dxFoot >= 0 ? 1 : -1) * sideGain * wallBellY * zGate * distGate;
        if (Math.abs(deltaX) > 1e-6) {
          xNew = sign * (absX + deltaX);
          moved = true;
        }
      }

      // 2. Floor-only dorsal instep clearance so avatar forefoot/instep never pokes through vamp/tongue.
      if (zOld >= ankleZ + 0.010 && zOld <= toeZ - 0.010 && yOld > localSoleTopY + 0.012) {
        const spineCenterGate = 1 - smooth(0.018, 0.044, Math.abs(absX - footCxAbs));
        const zDorsalGate = smooth(ankleZ + 0.010, ankleZ + 0.032, zOld) * (1 - smooth(ballZ + 0.018, toeZ - 0.010, zOld));
        const reqY = evalFootTopY(zOld) + 0.0045;
        if (yOld < reqY && spineCenterGate > 0.01 && zDorsalGate > 0.01) {
          yNew = yOld + (reqY - yOld) * spineCenterGate * zDorsalGate;
          moved = true;
        }
      }

      arr[b] = xNew;
      arr[b + 1] = yNew;
    }

    if (moved) {
      out.attributes.position.needsUpdate = true;
      out.computeVertexNormals();
      out.computeBoundingBox();
      out.computeBoundingSphere();
    }
    return out;
  }

  const posAttr = geo.attributes.position;
  const uvAttr = geo.attributes.uv;
  const idxAttr = geo.getIndex();
  if (!idxAttr) return geo;

  const oldPositions = posAttr.array;
  const oldUvs = uvAttr ? uvAttr.array : null;
  const oldIndices = idxAttr.array;
  const oldVertCount = posAttr.count;

  const soleVerts = [];
  const keptVertSet = new Set();
  const upperVertSet = new Set();
  const keptGroups = [];
  const keptIndices = [];

  for (const grp of geo.groups) {
    if (grp.materialIndex === 2) {
      // Drop floating collarWall cylinder, insoleCap drum, and socklinerCap cork plug.
      continue;
    }
    const start = keptIndices.length;
    const end = grp.start + grp.count;
    for (let i = grp.start; i < end; i++) {
      const vi = oldIndices[i];
      keptIndices.push(vi);
      keptVertSet.add(vi);
      if (grp.materialIndex === 1) {
        soleVerts.push(vi);
      } else if (grp.materialIndex === 0) {
        upperVertSet.add(vi);
      }
    }
    keptGroups.push({ start, count: grp.count, materialIndex: grp.materialIndex });
  }

  // Copy vertex attributes cleanly before aligning X/Z, lofting upper, and appending flush footbed.
  const newPositions = Array.from(oldPositions);
  const newUvs = oldUvs ? Array.from(oldUvs) : new Array(oldVertCount * 2).fill(0.5);

  const smooth = (e0, e1, v) => {
    const t = Math.max(0, Math.min(1, (v - e0) / Math.max(1e-4, e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  // Unified anatomical height-split fitting (applied across sole and upper so welt stays watertight):
  // 1. Lower foot enclosure (y <= 0.050 m) stays centered on the real foot (no inward shift) and adds
  //    vertical lower-quarter sidewall fullness so lateral midfoot / 5th-metatarsal bones never poke out.
  // 2. Upper collar rim (y > 0.052 m around ankle) centers smoothly onto true ankle midline (ankleCxAbs)
  //    and tapers snugly around both sides of the ankle so no lateral collar gap forms.
  // 3. Upper posterior heel collar (y > 0.024 m behind ankle) contours forward toward the Achilles curve
  //    while keeping the lower calcaneus heel cup and outsole anchored cleanly around the heel bone.
  const ankleCxAbs = isMale ? 0.1441 : 0.1657;
  const footCxAbs = isMale ? 0.1485 : 0.1715;
  const collarShiftIn = isMale ? 0.0085 : 0.0045;
  const heelZ = isMale ? -0.070 : -0.013;
  const ankleZ = isMale ? -0.005 : 0.035;
  const ballZ = isMale ? 0.122 : 0.168;
  const toeZ = isMale ? 0.203 : 0.245;
  const dzBase = kind === 'sneaker' ? 0.003 : 0.002;

  // Measure actual sole welt top-Y per Z station so upper welt-edge vertices stay 100% welded to the sole (zero slit).
  const soleTopBins = [];
  for (const vi of soleVerts) {
    const b = vi * 3;
    soleTopBins.push([newPositions[b + 2], newPositions[b + 1]]);
  }
  const getLocalSoleTopY = (zVal) => {
    let bestY = -Infinity;
    for (let i = 0; i < soleTopBins.length; i++) {
      if (Math.abs(soleTopBins[i][0] - zVal) <= 0.018 && soleTopBins[i][1] > bestY) {
        bestY = soleTopBins[i][1];
      }
    }
    return Number.isFinite(bestY) ? bestY : (kind === 'sneaker' ? 0.004 : -0.004);
  };

  for (const vi of keptVertSet) {
    const b = vi * 3;
    const xOld = newPositions[b];
    const yOld = newPositions[b + 1];
    const zOld = newPositions[b + 2];
    const sign = xOld < 0 ? -1 : 1;
    const absX = Math.abs(xOld);
    const isUpperVert = upperVertSet.has(vi);
    const localSoleTopY = getLocalSoleTopY(zOld);

    // 1. Lower sidewall fullness (above welt seam .. 0.056m) prevents sloped quarter panels from clipping outer foot
    let xFitAbs = absX;
    if (isUpperVert && yOld > localSoleTopY + 0.002 && yOld < 0.062 && zOld < toeZ - 0.025) {
      const wallBellY = smooth(localSoleTopY + 0.002, localSoleTopY + 0.015, yOld) * (1 - smooth(0.036, 0.056, yOld));
      const foreBackGate = smooth(heelZ - 0.015, heelZ + 0.012, zOld) * (1 - smooth(ballZ + 0.020, toeZ - 0.015, zOld));
      const dxFoot = absX - footCxAbs;
      // Outer (lateral) foot flares wider at 5th metatarsal/cuboid than inner arch
      const sideGainBase = dxFoot > 0 ? (isMale ? 0.0078 : 0.0068) : 0.0030;
      const sideGain = sideGainBase * (kind === 'loafer' ? 0.88 : 1.0);
      const sideDir = dxFoot >= 0 ? 1 : -1;
      const distGate = smooth(0.012, 0.028, Math.abs(dxFoot));
      xFitAbs += sideDir * sideGain * wallBellY * foreBackGate * distGate;
    }

    // 2. Smoothly transition from foot centerline below (0 shift) to ankle centerline at collar rim (y > 0.052)
    const collarZMask = 1 - smooth(ankleZ + 0.015, ankleZ + 0.068, zOld);
    const upperCollarMask = smooth(0.052, 0.078, yOld) * collarZMask;
    const xAbsCentered = xFitAbs - collarShiftIn * upperCollarMask;
    const collarScaleX = 1.0 + (0.90 - 1.0) * upperCollarMask;
    const xNew = sign * (ankleCxAbs + (xAbsCentered - ankleCxAbs) * collarScaleX);

    // 3. Z alignment: keep lower heel cup anchored behind calcaneus while curving upper heel collar
    // forward along the Achilles tendon so no posterior gap opens behind the leg, plus dorsal tongue ease.
    let zNew = zOld + dzBase;
    const achHeightT = smooth(0.028, 0.075, yOld);
    const rearZoneT = 1 - smooth(heelZ + 0.005, ankleZ + 0.022, zOld);
    const achPull = (isMale ? 0.022 : 0.015) * achHeightT * rearZoneT;
    zNew += achPull;

    const backGate = smooth(heelZ + 0.020, ankleZ, zOld);
    const frontGate = 1 - smooth(ballZ + 0.015, toeZ, zOld);
    const instepYGate = smooth(0.028, 0.062, yOld);
    const throatBell = Math.exp(-Math.pow((zOld - (ankleZ + 0.010)) / 0.055, 2));
    zNew += 0.018 * throatBell * backGate * frontGate * instepYGate;

    let yNew = yOld;
    if ((kind === 'loafer' || kind === 'sneaker') && isUpperVert && yOld > localSoleTopY + 0.002) {
      const wallT = smooth(localSoleTopY + 0.002, localSoleTopY + 0.022, yOld);
      let lift;
      if (kind === 'loafer') {
        const fwdBoost = smooth(ankleZ - 0.005, ankleZ + 0.045, zNew) * (1 - smooth(ballZ + 0.03, toeZ + dzBase, zNew) * 0.5);
        lift = 0.008 + 0.030 * fwdBoost;
      } else {
        const fwdBoost = smooth(ankleZ - 0.005, ankleZ + 0.045, zNew) * (1 - smooth(ankleZ + 0.095, ballZ + dzBase, zNew));
        lift = 0.006 + 0.018 * fwdBoost;
      }
      yNew = yOld + lift * wallT;
    }

    newPositions[b] = xNew;
    newPositions[b + 1] = yNew;
    newPositions[b + 2] = zNew;
  }

  // Build flush contour footbed deck (materialIndex: 2) directly inside sole welt perimeter per foot.
  const footbedIdxStart = keptIndices.length;
  for (const side of [-1, 1]) {
    const pts = [];
    for (const vi of soleVerts) {
      const b = vi * 3;
      const x = newPositions[b];
      if ((side < 0 && x < 0) || (side > 0 && x >= 0)) {
        pts.push([x, newPositions[b + 1], newPositions[b + 2]]);
      }
    }
    if (pts.length < 12) continue;

    let zMin = Infinity;
    let zMax = -Infinity;
    for (const p of pts) {
      if (p[2] < zMin) zMin = p[2];
      if (p[2] > zMax) zMax = p[2];
    }
    const zSpan = zMax - zMin;
    if (zSpan < 0.05) continue;

    const nRows = 24;
    const slices = [];
    for (let r = 0; r <= nRows; r++) {
      const t = r / nRows;
      const zc = zMin + 0.004 + t * (zSpan - 0.008);
      const halfWin = (zSpan / nRows) * 0.75;
      let topY = -Infinity;
      const winPts = [];
      for (const p of pts) {
        if (Math.abs(p[2] - zc) <= halfWin) {
          winPts.push(p);
          if (p[1] > topY) topY = p[1];
        }
      }
      if (!winPts.length || !Number.isFinite(topY)) continue;
      let xMin = Infinity;
      let xMax = -Infinity;
      for (const p of winPts) {
        if (p[1] >= topY - 0.005) {
          if (p[0] < xMin) xMin = p[0];
          if (p[0] > xMax) xMax = p[0];
        }
      }
      if (!Number.isFinite(xMin) || !Number.isFinite(xMax)) continue;
      const cx = (xMin + xMax) * 0.5;
      const hw = Math.max(0.004, (xMax - xMin) * 0.48);
      slices.push({ z: zc, cx, hw, y: topY + 0.0015 });
    }
    if (slices.length < 3) continue;

    const baseVert = newPositions.length / 3;
    for (let i = 0; i < slices.length; i++) {
      const s = slices[i];
      newPositions.push(s.cx - s.hw, s.y, s.z);
      newPositions.push(s.cx + s.hw, s.y, s.z);
      newUvs.push(0.25, i / Math.max(1, slices.length - 1));
      newUvs.push(0.75, i / Math.max(1, slices.length - 1));
    }
    for (let i = 0; i < slices.length - 1; i++) {
      const a = baseVert + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      keptIndices.push(a, c, b, b, c, d);
    }
  }
  const footbedIdxCount = keptIndices.length - footbedIdxStart;
  if (footbedIdxCount > 0) {
    keptGroups.push({ start: footbedIdxStart, count: footbedIdxCount, materialIndex: 2 });
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(newPositions, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(newUvs, 2));
  const useUint32 = newPositions.length / 3 > 65535;
  out.setIndex(new THREE.BufferAttribute(useUint32 ? new Uint32Array(keptIndices) : new Uint16Array(keptIndices), 1));
  for (const g of keptGroups) {
    out.addGroup(g.start, g.count, g.materialIndex);
  }
  out.computeVertexNormals();
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}
