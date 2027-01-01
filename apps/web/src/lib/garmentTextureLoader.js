/**
 * Cached garment cutout loading, Three.js texture assembly (fabric tiles,
 * collar, hood, back), and sleeve UV remapping (React-free).
 */
import * as THREE from 'three';
import {
  computeCanvasStats,
  mirrorPadEdges,
  dilateCanvasEdges,
  synthesizeBackFabricCanvas,
  healCutoutDetailNotches,
  stripOpaqueBrightStudioHalos,
  extractSeamlessFabricTile,
  extractHoodBandColorsFromRgba,
  extractTopPhotoUvLayout,
  fillTransparentCanvasMargins,
  detectGarmentInteriorOpening,
  inpaintInteriorOpeningPixels,
} from './fabricPixelSynth';
import {
  resolveBackSynthesisProfile,
  resolveGarmentSlot,
  resolveGarmentMetadataText,
} from './garmentClassifier';
import {
  chooseGridResolution,
  resampleAlphaMask,
  extractRowRuns,
} from './garmentSilhouette';
import { extractShoePhotoLayout } from './footwearFitting';
import { extractBagPhotoLayout } from './bagBuilder3D';
import { extractGlovePhotoLayout } from './gloveBuilder3D';
import { extractBeltPhotoLayout } from './beltBuilder3D';
import { computeEyewearLevelTransform } from './avatarViewer2DMath';

// Bounded LRU cache (capped at 16 textures) with automatic VRAM disposal
const MAX_TEXTURE_CACHE_ENTRIES = 16;

export const textureCache = new Map();

const pendingTexturePromises = new Map();

function setTextureCache(key, entry) {
  if (textureCache.has(key)) {
    textureCache.delete(key);
  } else if (textureCache.size >= MAX_TEXTURE_CACHE_ENTRIES) {
    const oldestKey = textureCache.keys().next().value;
    const oldEntry = textureCache.get(oldestKey);
    if (oldEntry) {
      oldEntry.texture?.dispose?.();
      oldEntry.opaqueTexture?.dispose?.();
      oldEntry.filledTexture?.dispose?.();
      oldEntry.wornFilledTexture?.dispose?.();
      oldEntry.backTexture?.dispose?.();
      oldEntry.fabricTileTexture?.dispose?.();
      oldEntry.collarTexture?.dispose?.();
      oldEntry.hoodTexture?.dispose?.();
    }
    textureCache.delete(oldestKey);
  }
  textureCache.set(key, entry);
}



/**
 * Builds a Three.js RepeatWrapping CanvasTexture + metadata from a cropped garment canvas
 * for isotropic sleeve & side-flank fabric pattern continuity.
 */
export function buildFabricTileTexture(cropCanvas, topUvLayout = null, dominantColor = '#CBD5E1') {
  if (!cropCanvas || typeof document === 'undefined') return null;
  try {
    const W = cropCanvas.width;
    const H = cropCanvas.height;
    const ctx = cropCanvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, W, H);
    const tile = extractSeamlessFabricTile(imgData.data, W, H, { topUvLayout, dominantColor });
    if (!tile) return null;

    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = tile.width;
    tileCanvas.height = tile.height;
    const tCtx = tileCanvas.getContext('2d', { willReadFrequently: true });
    const outImg = tCtx.createImageData(tile.width, tile.height);
    outImg.data.set(tile.data);
    tCtx.putImageData(outImg, 0, 0);

    const tex = new THREE.CanvasTexture(tileCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    tex.needsUpdate = true;

    return {
      texture: tex,
      canvas: tileCanvas,
      tile,
      meta: {
        tileU: tile.tileU,
        tileV: tile.tileV,
        hasUniformFabric: tile.hasUniformFabric,
        isPatterned: tile.isPatterned,
        meanRgb: tile.meanRgb,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Builds a dedicated 256x128 UV-mapped CanvasTexture (`Group 3`) for tailored 2-piece shirt/polo
 * collars: lower half (`v ∈ [0, 0.5]`) covers the collar stand & inner lining shade; upper half
 * (`v ∈ [0.5, 1.0]`) covers the folded collar wings with seamless weave/stripe continuity,
 * crisp crease/edge topstitching, and symmetric contrast tipping stripes when detected.
 */
export function buildCollarTexture(cropCanvas, fabricTileResult = null, topUvLayout = null, dominantColor = '#CBD5E1') {
  if (typeof document === 'undefined' || (!cropCanvas && !fabricTileResult?.canvas)) return null;
  try {
    const W = 256;
    const H = 128;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    const tileCanvas = fabricTileResult?.canvas || null;
    const baseRgb = topUvLayout?.torsoRgb || fabricTileResult?.meta?.meanRgb || null;
    const fallbackCss = baseRgb
      ? `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`
      : (dominantColor && dominantColor !== '#ffffff' ? dominantColor : '#E5E7EB');
    ctx.fillStyle = fallbackCss;
    ctx.fillRect(0, 0, W, H);

    if (tileCanvas && tileCanvas.width > 0 && tileCanvas.height > 0) {
      const tileW = 64;
      const tileH = Math.max(32, Math.round((tileW * tileCanvas.height) / tileCanvas.width));
      for (let ty = 0; ty < H; ty += tileH) {
        for (let tx = 0; tx < W; tx += tileW) {
          ctx.drawImage(tileCanvas, tx, ty, tileW, tileH);
        }
      }
    } else if (cropCanvas) {
      // Sample clean mid-chest cloth strip when seamless tile isn't available
      const sx = Math.round((topUvLayout?.uTorsoCenter ?? 0.5) * cropCanvas.width + cropCanvas.width * 0.08);
      const sw = Math.max(8, Math.round(cropCanvas.width * 0.14));
      const sy = Math.round(cropCanvas.height * 0.36);
      const sh = Math.max(8, Math.round(cropCanvas.height * 0.18));
      const cx0 = Math.max(0, Math.min(cropCanvas.width - sw, sx));
      for (let ty = 0; ty < H; ty += 64) {
        for (let tx = 0; tx < W; tx += 64) {
          ctx.drawImage(cropCanvas, cx0, sy, sw, sh, tx, ty, 64, 64);
        }
      }
    }

    // 1. Folded Collar Wing Half (`y = 0..63`, where y=0 is top fold crest, y=63 is outer wing edge)
    // Gentle fold crease shading along crest (`y = 0..3`)
    const crestGrad = ctx.createLinearGradient(0, 0, 0, 4);
    crestGrad.addColorStop(0, 'rgba(15, 23, 42, 0.06)');
    crestGrad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
    ctx.fillStyle = crestGrad;
    ctx.fillRect(0, 0, W, 4);

    // Crisp tailored edge definition along outer wing border (`y = 61..63`) so same-fabric collar points remain clearly sculpted
    ctx.fillStyle = 'rgba(15, 23, 42, 0.09)';
    ctx.fillRect(0, 62, W, 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.fillRect(0, 60, W, 1);

    // Optional symmetric contrast tipping stripe(s) (e.g. White Polo Navy-Trim Collar)
    const collarInfo = topUvLayout?.collarInfo;
    if (collarInfo?.hasTipping && Array.isArray(collarInfo.stripeRgb)) {
      const [sr, sg, sb] = collarInfo.stripeRgb;
      ctx.fillStyle = `rgb(${sr},${sg},${sb})`;
      // Clean twin tipping stripes along outer collar wing hem (`y = 54..55` & `y = 58..60`)
      ctx.fillRect(0, 58, W, 3);
      ctx.fillRect(0, 54, W, 2);
    }

    // 2. Collar Stand Half (`y = 64..127`, where y=64 is fold crease top, y=127 is neck-base seam)
    // Subtle fold occlusion shadow tucked under wing leaf (light enough to keep inside neck clean)
    const standCreaseGrad = ctx.createLinearGradient(0, 64, 0, 71);
    standCreaseGrad.addColorStop(0, 'rgba(15, 23, 42, 0.09)');
    standCreaseGrad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
    ctx.fillStyle = standCreaseGrad;
    ctx.fillRect(0, 64, W, 7);

    // Barely perceptible neck-base seam shade
    ctx.fillStyle = 'rgba(15, 23, 42, 0.03)';
    ctx.fillRect(0, 125, W, 3);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

/**
 * Builds a dedicated 512 x 512 dual-band hood DataTexture atlas for hooded tops & outerwear:
 *   - Top half (WebGL v in [0.50 .. 1.00]): Outer hood crown & wall fabric with isotropic weave
 *     continuity, front drawstring-casing hem topstitching, and 2-panel center crown seam detail.
 *   - Bottom half (WebGL v in [0.00 .. 0.50]): Inner hood lining (e.g. striped grey/navy interior)
 *
 * Calibrates flat-lay fold-shadowed same-fabric hoods (e.g. dark olive hoodies whose bunched flat-lay
 * hood sits in shadow) to the garment's unshadowed torso cloth color + seamless fabric weave tile,
 * while strictly preserving genuinely black or two-tone contrast hoods untouched.
 */
export function buildHoodTexture(
  cropCanvas,
  fabricTileResult = null,
  topUvLayout = null,
  dominantColor = '#CBD5E1',
  cleanCropImgData = null
) {
  if (!cropCanvas && !cleanCropImgData) return null;
  try {
    let srcW = 0;
    let srcH = 0;
    let rgba = null;
    if (cleanCropImgData?.data && cleanCropImgData.width >= 16 && cleanCropImgData.height >= 16) {
      srcW = cleanCropImgData.width;
      srcH = cleanCropImgData.height;
      rgba = cleanCropImgData.data;
    } else if (cropCanvas && cropCanvas.width >= 16 && cropCanvas.height >= 16) {
      srcW = cropCanvas.width;
      srcH = cropCanvas.height;
      const sctx = cropCanvas.getContext?.('2d', { willReadFrequently: true });
      if (!sctx) return null;
      rgba = sctx.getImageData(0, 0, srcW, srcH).data;
    }
    if (!rgba || srcW < 16 || srcH < 16) return null;
    const info = extractHoodBandColorsFromRgba(rgba, srcW, srcH, topUvLayout);
    if (!info) return null;

    const hexToRgb = (hex) => {
      const clean = String(hex || '#CBD5E1').replace('#', '').trim();
      if (clean.length !== 6) return [180, 185, 195];
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      return [
        Number.isFinite(r) ? r : 180,
        Number.isFinite(g) ? g : 185,
        Number.isFinite(b) ? b : 195,
      ];
    };

    // Sample unshadowed 68th-percentile torso flank cloth color (matching `synthesizeBackFabricCanvas`)
    // so same-fabric hoods match the 3D back/torso olive weave 1:1 instead of baking flat-lay fold shadows.
    const sampleUnshadowedTorsoClothRgb = () => {
      const tL = Number.isFinite(topUvLayout?.uTorsoL) ? Math.round(topUvLayout.uTorsoL * srcW) : Math.floor(srcW * 0.24);
      const tR = Number.isFinite(topUvLayout?.uTorsoR) ? Math.round(topUvLayout.uTorsoR * srcW) : Math.ceil(srcW * 0.76);
      const span = Math.max(16, tR - tL);
      const x0 = Math.max(0, tL + Math.floor(span * 0.08));
      const x1 = Math.min(srcW - 1, tR - Math.floor(span * 0.08));
      const y0 = Math.max(info.yHoodBot + 4, Math.floor(srcH * 0.34));
      const y1 = Math.min(srcH - 4, Math.floor(srcH * 0.84));
      if (y1 <= y0 + 8 || x1 <= x0 + 8) return null;
      const refT = topUvLayout?.torsoRgb || fabricTileResult?.meta?.meanRgb || null;
      const rs = [];
      const gs = [];
      const bs = [];
      const step = Math.max(2, Math.floor(Math.min(srcW, srcH) / 64));
      for (let y = y0; y <= y1; y += step) {
        const row = y * srcW;
        for (let x = x0; x <= x1; x += step) {
          const o = (row + x) * 4;
          if (rgba[o + 3] < 200) continue;
          const r = rgba[o];
          const g = rgba[o + 1];
          const b = rgba[o + 2];
          if (refT && Math.hypot(r - refT[0], g - refT[1], b - refT[2]) > 42) continue;
          rs.push(r);
          gs.push(g);
          bs.push(b);
        }
      }
      if (rs.length < 16) return null;
      const p82 = (arr) => {
        const s = arr.slice().sort((a, b) => a - b);
        return s[Math.max(0, Math.min(s.length - 1, Math.floor((s.length - 1) * 0.82)))];
      };
      return [p82(rs), p82(gs), p82(bs)];
    };

    const torsoClothRgb =
      sampleUnshadowedTorsoClothRgb() ||
      fabricTileResult?.meta?.meanRgb ||
      topUvLayout?.torsoRgb ||
      null;

    // Detect whether the hood is cut from the SAME fabric/colorway as the torso (merely bunched in
    // flat-lay shadow, e.g. dark olive hoodie `[47,41,25]` vs `[58,53,36]`) vs a genuinely contrasting
    // or black hood (e.g. black `[18,18,20]` hood on grey `[210,212,216]` or olive `[55,50,34]` body).
    let isSameFabricAsTorso = false;
    if (info.outerRgb && torsoClothRgb && !info.hasDistinctLining) {
      const oMed = info.outerRgb;
      const oLit = info.outerLitRgb || oMed;
      const tRef = torsoClothRgb;
      const dLit = Math.hypot(oLit[0] - tRef[0], oLit[1] - tRef[1], oLit[2] - tRef[2]);
      const dMed = Math.hypot(oMed[0] - tRef[0], oMed[1] - tRef[1], oMed[2] - tRef[2]);
      const sumO = Math.max(1, oLit[0] + oLit[1] + oLit[2]);
      const sumT = Math.max(1, tRef[0] + tRef[1] + tRef[2]);
      const hueDist = Math.hypot(
        oLit[0] / sumO - tRef[0] / sumT,
        oLit[1] / sumO - tRef[1] / sumT,
        oLit[2] / sumO - tRef[2] / sumT
      );
      const chromaO = Math.max(oMed[0], oMed[1], oMed[2]) - Math.min(oMed[0], oMed[1], oMed[2]);
      const chromaLitO = Math.max(oLit[0], oLit[1], oLit[2]) - Math.min(oLit[0], oLit[1], oLit[2]);
      const chromaT = Math.max(tRef[0], tRef[1], tRef[2]) - Math.min(tRef[0], tRef[1], tRef[2]);
      const lumO = 0.299 * oMed[0] + 0.587 * oMed[1] + 0.114 * oMed[2];
      const isAchromaticBlackOnColoredBody =
        chromaT >= 13 && Math.max(chromaO, chromaLitO) <= 7 && lumO < 30;
      if (!isAchromaticBlackOnColoredBody && dLit <= 22 && dMed <= 30 && hueDist <= 0.055) {
        isSameFabricAsTorso = true;
      }
    }

    const rawBaseRgb =
      info.outerRgb ||
      torsoClothRgb ||
      topUvLayout?.torsoRgb ||
      fabricTileResult?.meta?.meanRgb ||
      hexToRgb(dominantColor);

    const baseRgb = isSameFabricAsTorso && torsoClothRgb
      ? [
          Math.max(info.outerLitRgb?.[0] ?? 0, torsoClothRgb[0]),
          Math.max(info.outerLitRgb?.[1] ?? 0, torsoClothRgb[1]),
          Math.max(info.outerLitRgb?.[2] ?? 0, torsoClothRgb[2]),
        ]
      : rawBaseRgb;

    const S = 512;
    const HALF = 256;
    const pixels = new Uint8Array(S * S * 4);

    // Bilinear sample from `rgba` inside a clamped source rect, falling back cleanly to `fallbackRgb`
    // for transparent pixels so cutout margins never inject black into the hood shell.
    const sampleBilinear = (fx, fy, fallbackRgb) => {
      const cx = Math.max(0, Math.min(srcW - 1, fx));
      const cy = Math.max(0, Math.min(srcH - 1, fy));
      const x0 = Math.floor(cx);
      const y0 = Math.floor(cy);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const y1 = Math.min(srcH - 1, y0 + 1);
      const tx = cx - x0;
      const ty = cy - y0;
      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;
      const idx = [
        [(y0 * srcW + x0) * 4, w00],
        [(y0 * srcW + x1) * 4, w10],
        [(y1 * srcW + x0) * 4, w01],
        [(y1 * srcW + x1) * 4, w11],
      ];
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sw = 0;
      for (let k = 0; k < 4; k++) {
        const o = idx[k][0];
        const a = rgba[o + 3];
        if (a >= 175) {
          const wt = idx[k][1] * (a / 255);
          sr += rgba[o] * wt;
          sg += rgba[o + 1] * wt;
          sb += rgba[o + 2] * wt;
          sw += wt;
        }
      }
      if (sw < 0.05) return [fallbackRgb[0], fallbackRgb[1], fallbackRgb[2], 0];
      return [sr / sw, sg / sw, sb / sw, Math.min(1, sw)];
    };

    // Seamless fabric-tile weave sampler (re-centered to `baseRgb` so same-fabric hoods inherit true
    // isotropic cotton/fleece knit grain, and contrast hoods inherit zero-mean micro-weave texture).
    // For all-over printed/patterned hoods (`isPrintedHood`), preserve full-color graphic print pixels
    // directly from the fabric tile at realistic physical hoodie scale without clamping chroma/luminance!
    const tile = fabricTileResult?.tile;
    const hasTile = Boolean(tile?.data && tile.width >= 8 && tile.height >= 8);
    const tileMean = fabricTileResult?.meta?.meanRgb || tile?.meanRgb || torsoClothRgb || baseRgb;
    const isPrintedHood = Boolean(
      hasTile &&
      (fabricTileResult?.meta?.isPatterned || tile?.isPatterned) &&
      !info.hasDistinctLining &&
      (isSameFabricAsTorso || Math.hypot(
        (info.outerRgb?.[0] ?? tileMean[0]) - tileMean[0],
        (info.outerRgb?.[1] ?? tileMean[1]) - tileMean[1],
        (info.outerRgb?.[2] ?? tileMean[2]) - tileMean[2]
      ) <= 55)
    );
    const sampleTileFullRgb = (cx, cy) => {
      const tw = tile.width;
      const th = tile.height;
      // Scale print repeat to match torso/sleeve graphic proportion (~3.0x around hood, ~1.6x front-to-back)
      const repX = Math.max(2.0, Math.min(4.5, 0.28 / Math.max(0.06, tile.tileU || 0.14)));
      const repY = Math.max(1.2, Math.min(2.6, 0.18 / Math.max(0.06, tile.tileV || 0.14)));
      const fx = ((cx / S) * tw * repX) % tw;
      const fy = ((cy / HALF) * th * repY) % th;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = (x0 + 1) % tw;
      const y1 = (y0 + 1) % th;
      const tx = fx - x0;
      const ty = fy - y0;
      const o00 = (y0 * tw + x0) * 4;
      const o10 = (y0 * tw + x1) * 4;
      const o01 = (y1 * tw + x0) * 4;
      const o11 = (y1 * tw + x1) * 4;
      const tr =
        tile.data[o00] * (1 - tx) * (1 - ty) +
        tile.data[o10] * tx * (1 - ty) +
        tile.data[o01] * (1 - tx) * ty +
        tile.data[o11] * tx * ty;
      const tg =
        tile.data[o00 + 1] * (1 - tx) * (1 - ty) +
        tile.data[o10 + 1] * tx * (1 - ty) +
        tile.data[o01 + 1] * (1 - tx) * ty +
        tile.data[o11 + 1] * tx * ty;
      const tb =
        tile.data[o00 + 2] * (1 - tx) * (1 - ty) +
        tile.data[o10 + 2] * tx * (1 - ty) +
        tile.data[o01 + 2] * (1 - tx) * ty +
        tile.data[o11 + 2] * tx * ty;
      return [tr, tg, tb];
    };
    const sampleTileGrain = (cx, cy, fullChromaWeave) => {
      if (!hasTile) return [0, 0, 0];
      const tw = tile.width;
      const th = tile.height;
      // Tile ~5x across circumference and ~2.5x front-to-back at physical hoodie cloth scale
      const fx = ((cx / S) * tw * 5.0) % tw;
      const fy = ((cy / HALF) * th * 2.5) % th;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = (x0 + 1) % tw;
      const y1 = (y0 + 1) % th;
      const tx = fx - x0;
      const ty = fy - y0;
      const o00 = (y0 * tw + x0) * 4;
      const o10 = (y0 * tw + x1) * 4;
      const o01 = (y1 * tw + x0) * 4;
      const o11 = (y1 * tw + x1) * 4;
      const tr =
        tile.data[o00] * (1 - tx) * (1 - ty) +
        tile.data[o10] * tx * (1 - ty) +
        tile.data[o01] * (1 - tx) * ty +
        tile.data[o11] * tx * ty;
      const tg =
        tile.data[o00 + 1] * (1 - tx) * (1 - ty) +
        tile.data[o10 + 1] * tx * (1 - ty) +
        tile.data[o01 + 1] * (1 - tx) * ty +
        tile.data[o11 + 1] * tx * ty;
      const tb =
        tile.data[o00 + 2] * (1 - tx) * (1 - ty) +
        tile.data[o10 + 2] * tx * (1 - ty) +
        tile.data[o01 + 2] * (1 - tx) * ty +
        tile.data[o11 + 2] * tx * ty;
      if (fullChromaWeave) {
        return [
          Math.max(-18, Math.min(18, tr - tileMean[0])),
          Math.max(-18, Math.min(18, tg - tileMean[1])),
          Math.max(-18, Math.min(18, tb - tileMean[2])),
        ];
      }
      const dLum =
        0.299 * (tr - tileMean[0]) + 0.587 * (tg - tileMean[1]) + 0.114 * (tb - tileMean[2]);
      const clamped = Math.max(-7, Math.min(7, dLum * 0.55));
      return [clamped, clamped, clamped];
    };

    // 1. Top Half (canvas y = 0..255 -> GL row = 511..256 -> v in [0.50..1.00]): Outer Hood Shell
    const hoodH = Math.max(12, info.yHoodBot - info.yHoodTop);
    const crY0 = Math.min(info.yHoodBot, info.yHoodTop + Math.floor(hoodH * 0.08));
    const crY1 = Math.min(info.yHoodBot, info.yHoodTop + Math.floor(hoodH * 0.34));
    let crL = 0;
    let crR = srcW - 1;
    let validCrRows = 0;
    if (!isSameFabricAsTorso) {
      for (let y = crY0; y <= crY1; y++) {
        const mn = info.hMinX[y];
        const mx = info.hMaxX[y];
        if (mn < 0 || mx <= mn + 8) continue;
        const span = mx - mn;
        const rowL = mn + Math.floor(span * 0.24);
        const rowR = mx - Math.floor(span * 0.24);
        let nearOuter = 0;
        let total = 0;
        for (let x = rowL; x <= rowR; x++) {
          const o = (y * srcW + x) * 4;
          if (rgba[o + 3] >= 175) {
            total++;
            const d = Math.hypot(rgba[o] - baseRgb[0], rgba[o + 1] - baseRgb[1], rgba[o + 2] - baseRgb[2]);
            if (d < 42) nearOuter++;
          }
        }
        if (total >= 6 && nearOuter / total >= 0.84) {
          if (validCrRows === 0) {
            crL = rowL;
            crR = rowR;
          } else {
            crL = Math.max(crL, rowL);
            crR = Math.min(crR, rowR);
          }
          validCrRows++;
        }
      }
    }
    const useCrownPatch = !isSameFabricAsTorso && !hasTile && validCrRows >= 6 && crR - crL >= 10;
    const crSpanX = Math.max(1, crR - crL);
    const crSpanY = Math.max(1, crY1 - crY0);

    for (let cy = 0; cy < HALF; cy++) {
      const glRow = S - 1 - cy;
      const vGl = (glRow + 0.5) / S; // [0.50 .. 1.00]; outerGrid maps t=0 (front rim) -> 0.96, t=1 (back) -> 0.54
      const fy = useCrownPatch ? crY0 + (cy / (HALF - 1)) * crSpanY : 0;

      // Front drawstring-casing hem channel (`vGl` around 0.916..0.960)
      let hemFactor = 1.0;
      if (vGl >= 0.922 && vGl <= 0.958) {
        hemFactor += 0.032 * Math.sin(((vGl - 0.922) / 0.036) * Math.PI);
      }
      const dHemSeam = Math.abs(vGl - 0.918);
      if (dHemSeam < 0.0045) {
        hemFactor -= 0.11 * (1 - dHemSeam / 0.0045);
      }

      for (let cx = 0; cx < S; cx++) {
        const uGl = (cx + 0.5) / S; // u=0.50 is center crown seam (s=0)
        let r = baseRgb[0];
        let g = baseRgb[1];
        let b = baseRgb[2];

        if (isPrintedHood) {
          const pr = sampleTileFullRgb(cx, cy);
          r = pr[0];
          g = pr[1];
          b = pr[2];
        } else if (hasTile) {
          const gr = sampleTileGrain(cx, cy, isSameFabricAsTorso);
          r += gr[0];
          g += gr[1];
          b += gr[2];
        } else if (useCrownPatch) {
          const fx = crL + (cx / (S - 1)) * crSpanX;
          const s = sampleBilinear(fx, fy, baseRgb);
          const blend = 0.65 * s[3];
          r = r * (1 - blend) + s[0] * blend;
          g = g * (1 - blend) + s[1] * blend;
          b = b * (1 - blend) + s[2] * blend;
        } else {
          // Subtle deterministic fleece micro-knit grain when no tile/patch is present
          const h1 = Math.sin(cx * 12.9898 + cy * 78.233) * 43758.5453;
          const knit = ((h1 - Math.floor(h1)) - 0.5) * 3.2;
          r += knit;
          g += knit;
          b += knit;
        }

        // Authentic hoodie tailoring relief (proportional multiplier preserves hue on all colors)
        let detailMul = hemFactor;

        // Double-needle stitch dashes along front drawstring casing (`vGl` ~ 0.914 & 0.923)
        if (Math.abs(vGl - 0.914) < 0.0022 || Math.abs(vGl - 0.923) < 0.0020) {
          const stitchOn = (cx % 7) < 4;
          detailMul *= stitchOn ? 1.045 : 0.935;
        }

        // 2-panel center crown seam & twin coverstitch (`uGl` ~ 0.50, behind front hem channel)
        if (vGl < 0.916) {
          const duPx = Math.abs(cx - S * 0.5);
          if (duPx < 1.35) {
            detailMul *= 0.87 + 0.05 * (duPx / 1.35);
          } else if (duPx >= 1.35 && duPx < 2.8) {
            detailMul *= 1.045;
          } else if (Math.abs(duPx - 4.5) < 0.75) {
            const stitchOn = (cy % 6) < 4;
            detailMul *= stitchOn ? 1.035 : 0.94;
          }
        }

        // Subtle 360-deg sewn collar-seam ridge & coverstitch near outer neckline edges (`|s| -> 1` maps to `uGl = 0.06 / 0.94`)
        if (vGl >= 0.56 && vGl <= 0.93) {
          const dEdge = Math.abs(uGl - 0.5);
          if (Math.abs(dEdge - 0.434) < 0.004) {
            detailMul *= 0.91;
          } else if (dEdge >= 0.422 && dEdge < 0.430) {
            const stitchOn = (cy % 6) < 4;
            detailMul *= stitchOn ? 1.03 : 0.95;
          }
        }

        const dst = (glRow * S + cx) * 4;
        pixels[dst] = Math.max(0, Math.min(255, Math.round(r * detailMul)));
        pixels[dst + 1] = Math.max(0, Math.min(255, Math.round(g * detailMul)));
        pixels[dst + 2] = Math.max(0, Math.min(255, Math.round(b * detailMul)));
        pixels[dst + 3] = 255;
      }
    }

    // 2. Bottom Half (canvas y = 256..511 -> GL row = 255..0 -> v in [0.00..0.50]): Inner Hood Lining.
    // Keep a 36-row solid `baseRgb` mipmap guard band at the seam (`cy = 256..291`, GL rows `255..220`,
    // `v` in `[0.43..0.50]`) so trilinear mipmaps at grazing angles never bleed bright striped linings
    // across `v = 0.50` onto dark contrast outer hoods.
    const GUARD_ROWS = 36;
    const shadeRgb = [
      Math.max(0, Math.round(baseRgb[0] * 0.86)),
      Math.max(0, Math.round(baseRgb[1] * 0.86)),
      Math.max(0, Math.round(baseRgb[2] * 0.86)),
    ];
    const hasInnerPatch = Boolean(info.hasDistinctLining && info.innerBox && info.innerBox.w >= 8 && info.innerBox.h >= 6);
    const inBox = info.innerBox;
    const inSpanX = hasInnerPatch ? Math.max(1, inBox.w - 1) : 1;
    const inSpanY = hasInnerPatch ? Math.max(1, inBox.h - 1) : 1;
    const liningRows = Math.max(1, HALF - GUARD_ROWS);

    for (let cy = HALF; cy < S; cy++) {
      const glRow = S - 1 - cy;
      const ly = cy - HALF;
      const inGuard = ly < GUARD_ROWS;
      const fy = hasInnerPatch && !inGuard ? inBox.y0 + ((ly - GUARD_ROWS) / Math.max(1, liningRows - 1)) * inSpanY : 0;
      for (let cx = 0; cx < S; cx++) {
        let r = inGuard ? baseRgb[0] : shadeRgb[0];
        let g = inGuard ? baseRgb[1] : shadeRgb[1];
        let b = inGuard ? baseRgb[2] : shadeRgb[2];
        if (!inGuard && hasInnerPatch) {
          const fx = inBox.x0 + (cx / (S - 1)) * inSpanX;
          const s = sampleBilinear(fx, fy, shadeRgb);
          const blend = s[3];
          r = r * (1 - blend) + s[0] * blend;
          g = g * (1 - blend) + s[1] * blend;
          b = b * (1 - blend) + s[2] * blend;
        } else if (hasTile) {
          const gr = sampleTileGrain(cx, ly, isSameFabricAsTorso);
          r += gr[0] * 0.85;
          g += gr[1] * 0.85;
          b += gr[2] * 0.85;
        }
        const dst = (glRow * S + cx) * 4;
        pixels[dst] = Math.max(0, Math.min(255, Math.round(r)));
        pixels[dst + 1] = Math.max(0, Math.min(255, Math.round(g)));
        pixels[dst + 2] = Math.max(0, Math.min(255, Math.round(b)));
        pixels[dst + 3] = 255;
      }
    }

    const tex = new THREE.DataTexture(pixels, S, S, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

/**
 * Remaps short-sleeve arm UVs on canonical planar top_tshirt GLBs onto detected 2D sleeve wings
 * using an anatomical sleeve-axis polar coordinate (theta around the arm ridge), preserving chest/torso UVs.
 */
export function remapTopTshirtSleeveUvs(posAttr, uvAttr, layout, geo = null) {
  if (!posAttr || !uvAttr || !layout) return false;
  const count = posAttr.count;
  if (count < 20) return false;

  let yMin = Infinity;
  let yMax = -Infinity;
  let maxAbsX = 0;
  for (let i = 0; i < count; i++) {
    const x = Math.abs(posAttr.getX(i));
    const y = posAttr.getY(i);
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
    if (x > maxAbsX) maxAbsX = x;
  }
  const heightY = Math.max(1e-4, yMax - yMin);
  const yMid = yMin + 0.48 * heightY;
  const ribLo = yMin + 0.30 * heightY;
  const ribHi = yMin + 0.50 * heightY;
  const ribXs = [];
  for (let i = 0; i < count; i++) {
    const y = posAttr.getY(i);
    if (y >= ribLo && y <= ribHi) ribXs.push(Math.abs(posAttr.getX(i)));
  }
  ribXs.sort((a, b) => a - b);
  const xTorsoHalf = ribXs.length ? ribXs[Math.floor(ribXs.length * 0.98)] : 0.18;
  const xArmStart = Math.min(0.188, Math.max(0.145, Math.min(xTorsoHalf * 0.94, maxAbsX * 0.49)));

  const interpTable = (arr, s) => {
    const idx = Math.max(0, Math.min(arr.length - 1, s * (arr.length - 1)));
    const i0 = Math.floor(idx);
    const i1 = Math.min(arr.length - 1, i0 + 1);
    const f = idx - i0;
    return arr[i0] * (1 - f) + arr[i1] * f;
  };

  const linearFit = (xs, ys) => {
    const n = xs.length;
    if (n < 2) return [0, ys[0] || 0];
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) {
      sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i];
    }
    const denom = n * sxx - sx * sx;
    if (Math.abs(denom) < 1e-8) return [0, sy / n];
    const m = (n * sxy - sx * sy) / denom;
    return [m, (sy - m * sx) / n];
  };

  const vSide = new Int8Array(count);
  const vSc = new Float32Array(count);
  const vWb = new Float32Array(count);
  const vTheta = new Float32Array(count);
  const wingsBySign = { [-1]: layout.left, [1]: layout.right };

  const armMeta = geo?.userData?.armscyeMeta;
  const scanStart = 0;
  const scanEnd = Number.isFinite(armMeta?.sleeveEndVertCount)
    ? Math.max(0, Math.min(count, armMeta.sleeveEndVertCount))
    : count;

  let modified = false;
  for (const [sign, wing] of [[-1, layout.left], [1, layout.right]]) {
    if (!wing) continue;
    let innerMinY = Infinity, innerMaxY = -Infinity, innerCnt = 0;
    let tipMaxX = -Infinity;
    const armIndices = [];
    for (let i = scanStart; i < scanEnd; i++) {
      const sx = posAttr.getX(i) * sign;
      const y = posAttr.getY(i);
      if (sx > xArmStart && y > yMid) {
        armIndices.push(i);
        if (sx > tipMaxX) tipMaxX = sx;
        if (sx < xArmStart + 0.035) {
          if (y < innerMinY) innerMinY = y;
          if (y > innerMaxY) innerMaxY = y;
          innerCnt++;
        }
      }
    }
    if (armIndices.length < 10 || innerCnt === 0) continue;
    let outerMinY = Infinity, outerMaxY = -Infinity, outerCnt = 0;
    for (const i of armIndices) {
      const sx = posAttr.getX(i) * sign;
      if (sx > tipMaxX - 0.025) {
        const y = posAttr.getY(i);
        if (y < outerMinY) outerMinY = y;
        if (y > outerMaxY) outerMaxY = y;
        outerCnt++;
      }
    }
    if (outerCnt === 0) continue;

    const p0x = sign * (xArmStart + 0.008);
    const p0y = 0.5 * (innerMinY + innerMaxY);
    const p1x = sign * (tipMaxX - 0.008);
    const p1y = 0.5 * (outerMinY + outerMaxY);
    const ax = p1x - p0x;
    const ay = p1y - p0y;
    const axisLen = Math.max(1e-4, Math.hypot(ax, ay));
    const ux = ax / axisLen;
    const uy = ay / axisLen;
    const nx = sign > 0 ? -uy : uy;
    const ny = sign > 0 ? ux : -ux;

    const fitS = [];
    const fitP = [];
    const fitZ = [];
    const armFloorY = innerMinY - 0.035;
    for (let i = scanStart; i < scanEnd; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      if (x * sign <= xArmStart * 0.92 || y < armFloorY) continue;
      const dx = x - p0x;
      const dy = y - p0y;
      const sc = Math.max(0, Math.min(1, (dx * ux + dy * uy) / axisLen));
      fitS.push(sc);
      fitP.push(dx * nx + dy * ny);
      fitZ.push(posAttr.getZ(i));
    }
    const [pcSlope, pcIntercept] = linearFit(fitS, fitP);
    const [zcSlope, zcIntercept] = linearFit(fitS, fitZ);

    const effArmRoot = armMeta ? Math.min(xArmStart * 0.92, 0.145) : xArmStart * 0.92;
    for (let i = scanStart; i < scanEnd; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const sx = x * sign;
      if (sx <= effArmRoot || y < armFloorY) continue;
      const dx = x - p0x;
      const dy = y - p0y;
      const s = (dx * ux + dy * uy) / axisLen;
      if (s < -0.04 || s > 1.25) continue;
      const wb = Math.max(0, Math.min(1, (sx - effArmRoot) / (xArmStart * 0.16)));
      if (wb <= 0.001) continue;
      const sc = Math.max(0, Math.min(1, s));
      const pc = pcSlope * sc + pcIntercept;
      const zc = zcSlope * sc + zcIntercept;
      const dp = (dx * nx + dy * ny) - pc;
      const dz = z - zc;
      vSide[i] = sign;
      vSc[i] = sc;
      vWb[i] = wb;
      vTheta[i] = Math.atan2(dz, dp);
      modified = true;
    }
  }

  if (!modified) return false;

  const THETA_BAND = 0.52;
  const computeUv = (i, forceSeamBack = false) => {
    const sign = vSide[i];
    const wing = wingsBySign[sign];
    const sc = vSc[i];
    const uNew = interpTable(wing.u, sc);
    const vt = interpTable(wing.vTop, sc);
    const vb = interpTable(wing.vBot, sc);
    let vNew;
    if (wing.hasBand && wing.vBandTop && wing.vBandBot) {
      const bt = interpTable(wing.vBandTop, sc);
      const bb = interpTable(wing.vBandBot, sc);
      const th = vTheta[i];
      if (forceSeamBack) {
        vNew = Math.min(vt, bt + 0.004);
      } else if (Math.abs(th) <= THETA_BAND) {
        const f = (th + THETA_BAND) / (2.0 * THETA_BAND);
        vNew = bt * (1.0 - f) + bb * f;
      } else if (th > THETA_BAND) {
        const f = (th - THETA_BAND) / (Math.PI - THETA_BAND);
        vNew = bb * (1.0 - f) + vb * f;
      } else {
        const backTop = Math.max(vb + 0.01, bb - 0.025);
        const f = (-THETA_BAND - th) / (Math.PI - THETA_BAND);
        vNew = backTop * (1.0 - f) + vb * f;
      }
    } else {
      const rho = Math.min(0.985, Math.abs(vTheta[i]) / Math.PI);
      vNew = vt * (1.0 - rho) + vb * rho;
    }
    const wb = vWb[i];
    return [
      uvAttr.getX(i) * (1.0 - wb) + uNew * wb,
      uvAttr.getY(i) * (1.0 - wb) + vNew * wb,
    ];
  };

  const origUvs = [];
  for (let i = 0; i < count; i++) {
    if (vSide[i] !== 0) {
      const [nu, nv] = computeUv(i, false);
      origUvs.push({ i, nu, nv });
    }
  }

  // Split any indexed arm triangle straddling the rear -THETA_BAND seam so rear triangles stay clean solid
  if (geo && geo.index) {
    const idxArr = geo.index.array;
    const seamClones = new Map();
    const extraIndices = [];
    for (let t = 0; t < idxArr.length; t += 3) {
      const i0 = idxArr[t], i1 = idxArr[t + 1], i2 = idxArr[t + 2];
      const tri = [i0, i1, i2];
      const hasBandArm = tri.some((k) => vSide[k] !== 0 && wingsBySign[vSide[k]]?.hasBand);
      if (!hasBandArm) continue;
      const hasBack = tri.some((k) => vSide[k] !== 0 && vTheta[k] < -THETA_BAND);
      const hasFront = tri.some((k) => vSide[k] !== 0 && vTheta[k] >= -THETA_BAND);
      if (hasBack && hasFront) {
        for (let m = 0; m < 3; m++) {
          const vi = tri[m];
          if (vSide[vi] !== 0 && vTheta[vi] < -THETA_BAND) {
            if (!seamClones.has(vi)) {
              const newIdx = count + seamClones.size;
              const [su, sv] = computeUv(vi, true);
              seamClones.set(vi, { vi, newIdx, su, sv });
            }
            extraIndices.push({ posInIdx: t + m, newIdx: seamClones.get(vi).newIdx });
          }
        }
      }
    }
    if (seamClones.size > 0) {
      const normAttr = geo.attributes.normal;
      const dwAttr = geo.attributes.deformWeight;
      const lapelAttr = geo.attributes.aLapelProfile;
      const clothArcAttr = geo.attributes.aClothArc;
      const totalCount = count + seamClones.size;
      const newPos = new Float32Array(totalCount * 3);
      newPos.set(posAttr.array.subarray(0, count * 3));
      const newUv = new Float32Array(totalCount * 2);
      newUv.set(uvAttr.array.subarray(0, count * 2));
      const newNorm = normAttr ? new Float32Array(totalCount * 3) : null;
      if (newNorm) newNorm.set(normAttr.array.subarray(0, count * 3));
      const newDw = dwAttr ? new Float32Array(totalCount) : null;
      if (newDw) newDw.set(dwAttr.array.subarray(0, count));
      const newLapel = lapelAttr ? new Float32Array(totalCount * 4) : null;
      if (newLapel) newLapel.set(lapelAttr.array.subarray(0, count * 4));
      const newClothArc = clothArcAttr ? new Float32Array(totalCount * 2) : null;
      if (newClothArc) newClothArc.set(clothArcAttr.array.subarray(0, count * 2));
      for (const item of seamClones.values()) {
        newPos[item.newIdx * 3] = posAttr.getX(item.vi);
        newPos[item.newIdx * 3 + 1] = posAttr.getY(item.vi);
        newPos[item.newIdx * 3 + 2] = posAttr.getZ(item.vi);
        newUv[item.newIdx * 2] = item.su;
        newUv[item.newIdx * 2 + 1] = item.sv;
        if (newNorm) {
          newNorm[item.newIdx * 3] = normAttr.getX(item.vi);
          newNorm[item.newIdx * 3 + 1] = normAttr.getY(item.vi);
          newNorm[item.newIdx * 3 + 2] = normAttr.getZ(item.vi);
        }
        if (newDw) {
          newDw[item.newIdx] = dwAttr.getX(item.vi);
        }
        if (newLapel) {
          newLapel[item.newIdx * 4] = lapelAttr.getX(item.vi);
          newLapel[item.newIdx * 4 + 1] = lapelAttr.getY(item.vi);
          newLapel[item.newIdx * 4 + 2] = lapelAttr.getZ(item.vi);
          newLapel[item.newIdx * 4 + 3] = lapelAttr.getW(item.vi);
        }
        if (newClothArc) {
          newClothArc[item.newIdx * 2] = clothArcAttr.getX(item.vi);
          newClothArc[item.newIdx * 2 + 1] = clothArcAttr.getY(item.vi);
        }
      }
      for (const { i, nu, nv } of origUvs) {
        newUv[i * 2] = nu;
        newUv[i * 2 + 1] = nv;
      }
      const nextIdxArr = new (idxArr.constructor)(idxArr.length);
      nextIdxArr.set(idxArr);
      for (const upd of extraIndices) nextIdxArr[upd.posInIdx] = upd.newIdx;
      geo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
      if (newNorm) geo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
      if (newDw) geo.setAttribute('deformWeight', new THREE.BufferAttribute(newDw, 1));
      if (newLapel) geo.setAttribute('aLapelProfile', new THREE.BufferAttribute(newLapel, 4));
      if (newClothArc) geo.setAttribute('aClothArc', new THREE.BufferAttribute(newClothArc, 2));
      geo.setIndex(new THREE.BufferAttribute(nextIdxArr, 1));
      geo.userData = {
        ...(geo.userData || {}),
        extraArmVertRange: { start: count, end: totalCount },
      };
      return true;
    }
  }

  for (const { i, nu, nv } of origUvs) {
    uvAttr.setXY(i, nu, nv);
  }
  uvAttr.needsUpdate = true;
  return true;
}

export function buildBackTexture({ frontCanvas, backCanvas, dominantColor = '#FFFFFF', backSynthOptions = {}, fabricTile = null, topUvLayout = null }) {
  if (!frontCanvas || typeof document === 'undefined') return null;
  const W = frontCanvas.width;
  const H = frontCanvas.height;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d', { willReadFrequently: true });

  if (backCanvas) {
    // When a verified back photograph is available from the item group, render the back
    // photograph directly onto the back sheet so its authentic neckline/keyhole and pattern
    // are preserved without front-photo bleed-through.
    ctx.drawImage(backCanvas, 0, 0, W, H);
  } else {
    // Synthesize back fabric excluding front-only graphics, prints, pockets, zippers, and buttons
    const cleanBackCanvas = synthesizeBackFabricCanvas(frontCanvas, dominantColor, {
      ...backSynthOptions,
      fabricTile,
      topUvLayout,
    });
    ctx.drawImage(cleanBackCanvas, 0, 0);
  }
  // Fill transparent margins AND interior front neckline V-voids on the back canvas
  // so V-neck blazers/cardigans/tops render a continuous solid back with zero neck hole!
  fillTransparentCanvasMargins(
    out,
    dominantColor,
    Boolean(backSynthOptions?.preserveSurface || fabricTile?.isPatterned),
    fabricTile,
    {
      isColorBlockedSleeves: Boolean(topUvLayout?.isColorBlockedSleeves),
      preserveNeckKeyhole: false,
    }
  );

  const tex = new THREE.CanvasTexture(out);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const NON_APPAREL_HOLE_SLOTS = new Set([
  'bag',
  'headwear',
  'hat',
  'scarf',
  'accessories',
  'accessory',
  'shoes',
  'footwear',
  'belt',
  'gloves',
  'jewelry',
  'eyewear',
]);

function parseDominantHexRgb(dominantColor) {
  const clean = String(dominantColor || '#FFFFFF').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 255,
      parseInt(clean[1] + clean[1], 16) || 255,
      parseInt(clean[2] + clean[2], 16) || 255,
    ];
  }
  if (clean.length !== 6) return [255, 255, 255];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 255,
    Number.isFinite(g) ? g : 255,
    Number.isFinite(b) ? b : 255,
  ];
}

/**
 * Classifies enclosed transparent (`alpha < alphaThreshold`) connected components inside a garment
 * cutout so `rembg`-erased white chest ink / interior bright logos stay intact on `filledTexture`
 * while genuine open background cutouts (border background, neck keyholes, sleeve/handle loops)
 * remain transparent.
 *
 * Pure function (no DOM required) operating directly on `{ data, width, height }` / `ImageData`.
 *
 * @param {{ data: Uint8ClampedArray|Uint8Array, width: number, height: number }} imageData
 * @param {Object} [options]
 * @param {number} [options.alphaThreshold=120]
 * @param {string} [options.dominantColor='#FFFFFF']
 * @param {string} [options.rawSlot='top']
 * @param {boolean} [options.preserveNeckKeyhole=true]
 * @param {number} [options.maxInkHoleAreaRatio=0.04]
 * @param {number[]} [options.inkFillRgb]
 * @returns {{
 *   inkHoleMask: Uint8Array,
 *   inkHoleIds: Int32Array,
 *   backgroundCutoutMask: Uint8Array,
 *   inkHoles: Array<{ id: number, area: number, areaRatio: number, bounds: { x0: number, y0: number, x1: number, y1: number }, centroid: { x: number, y: number }, fillRgb: [number, number, number], reason: string }>,
 *   cutoutHoles: Array<{ id: number, area: number, areaRatio: number, bounds: { x0: number, y0: number, x1: number, y1: number }, centroid: { x: number, y: number }, reason: string }>,
 * }}
 */
export function classifyInteriorAlphaHoles(imageData, options = {}) {
  const width = imageData?.width | 0;
  const height = imageData?.height | 0;
  const data = imageData?.data;
  const total = width * height;
  if (!data || width <= 0 || height <= 0 || data.length < total * 4) {
    return {
      inkHoleMask: new Uint8Array(Math.max(0, total)),
      inkHoleIds: new Int32Array(Math.max(0, total)),
      backgroundCutoutMask: new Uint8Array(Math.max(0, total)),
      inkHoles: [],
      cutoutHoles: [],
    };
  }

  const alphaThreshold = Number.isFinite(options.alphaThreshold) ? options.alphaThreshold : 120;
  const rawSlot = String(options.rawSlot || 'top').toLowerCase();
  const preserveNeckKeyhole = options.preserveNeckKeyhole !== false;
  const maxInkHoleAreaRatio = Number.isFinite(options.maxInkHoleAreaRatio) ? options.maxInkHoleAreaRatio : 0.04;
  const [domR, domG, domB] = parseDominantHexRgb(options.dominantColor);
  const domLum = 0.299 * domR + 0.587 * domG + 0.114 * domB;
  const defaultInkRgb = Array.isArray(options.inkFillRgb) && options.inkFillRgb.length >= 3
    ? [
        Math.max(0, Math.min(255, Math.round(options.inkFillRgb[0]))),
        Math.max(0, Math.min(255, Math.round(options.inkFillRgb[1]))),
        Math.max(0, Math.min(255, Math.round(options.inkFillRgb[2]))),
      ]
    : [244, 244, 246];
  const isNonApparelSlot = NON_APPAREL_HOLE_SLOTS.has(rawSlot);

  const inkHoleMask = new Uint8Array(total);
  const inkHoleIds = new Int32Array(total);
  const backgroundCutoutMask = new Uint8Array(total);
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);

  // 1. Flood-fill outer background reachable from all 4 canvas borders.
  let qHead = 0;
  let qTail = 0;
  const pushOuter = (p) => {
    if (visited[p] || data[p * 4 + 3] >= alphaThreshold) return;
    visited[p] = 1;
    backgroundCutoutMask[p] = 1;
    queue[qTail++] = p;
  };
  for (let x = 0; x < width; x++) {
    pushOuter(x);
    pushOuter((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    pushOuter(y * width);
    pushOuter(y * width + (width - 1));
  }
  while (qHead < qTail) {
    const curr = queue[qHead++];
    const cx = curr % width;
    const cy = (curr - cx) / width;
    if (cx > 0) pushOuter(curr - 1);
    if (cx < width - 1) pushOuter(curr + 1);
    if (cy > 0) pushOuter(curr - width);
    if (cy < height - 1) pushOuter(curr + width);
  }

  // 2. Scan and classify enclosed interior transparent components.
  const inkHoles = [];
  const cutoutHoles = [];
  for (let startP = 0; startP < total; startP++) {
    if (visited[startP] || data[startP * 4 + 3] >= alphaThreshold) continue;

    visited[startP] = 1;
    qHead = 0;
    qTail = 0;
    queue[qTail++] = startP;

    let sumX = 0;
    let sumY = 0;
    let x0 = width;
    let y0 = height;
    let x1 = 0;
    let y1 = 0;
    let borderR = 0;
    let borderG = 0;
    let borderB = 0;
    let borderCount = 0;
    let brightFringeR = 0;
    let brightFringeG = 0;
    let brightFringeB = 0;
    let brightFringeCount = 0;

    while (qHead < qTail) {
      const curr = queue[qHead++];
      const co = curr * 4;
      const ca = data[co + 3];
      const cx = curr % width;
      const cy = (curr - cx) / width;
      sumX += cx;
      sumY += cy;
      if (cx < x0) x0 = cx;
      if (cx > x1) x1 = cx;
      if (cy < y0) y0 = cy;
      if (cy > y1) y1 = cy;

      if (ca >= 10) {
        const cr = data[co];
        const cg = data[co + 1];
        const cb = data[co + 2];
        const cLum = 0.299 * cr + 0.587 * cg + 0.114 * cb;
        if (cLum >= 160) {
          brightFringeR += cr;
          brightFringeG += cg;
          brightFringeB += cb;
          brightFringeCount++;
        }
      }

      const checkNeighbor = (np) => {
        const no = np * 4;
        const na = data[no + 3];
        if (na < alphaThreshold) {
          if (!visited[np]) {
            visited[np] = 1;
            queue[qTail++] = np;
          }
        } else {
          borderR += data[no];
          borderG += data[no + 1];
          borderB += data[no + 2];
          borderCount++;
        }
      };

      if (cx > 0) checkNeighbor(curr - 1);
      if (cx < width - 1) checkNeighbor(curr + 1);
      if (cy > 0) checkNeighbor(curr - width);
      if (cy < height - 1) checkNeighbor(curr + width);
    }

    const area = qTail;
    const areaRatio = area / Math.max(1, total);
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    const cxMean = sumX / Math.max(1, area);
    const cyMean = sumY / Math.max(1, area);
    const nx = cxMean / Math.max(1, width);
    const ny = cyMean / Math.max(1, height);
    const meanBorderR = borderCount > 0 ? borderR / borderCount : domR;
    const meanBorderG = borderCount > 0 ? borderG / borderCount : domG;
    const meanBorderB = borderCount > 0 ? borderB / borderCount : domB;
    const meanBorderLum = 0.299 * meanBorderR + 0.587 * meanBorderG + 0.114 * meanBorderB;
    const bounds = { x0, y0, x1, y1 };
    const centroid = { x: cxMean, y: cyMean };

    let cutoutReason = null;
    if (isNonApparelSlot) {
      cutoutReason = 'non_apparel_loop';
    } else if (
      preserveNeckKeyhole &&
      y0 < height * 0.18 &&
      ny < 0.21 &&
      nx >= 0.36 &&
      nx <= 0.64 &&
      areaRatio >= 0.004
    ) {
      cutoutReason = 'neck_keyhole';
    } else if (areaRatio > maxInkHoleAreaRatio) {
      cutoutReason = 'too_large_cutout';
    } else if (rawSlot === 'bottom' && y1 >= height * 0.85 && areaRatio >= 0.003) {
      cutoutReason = 'bottom_leg_gap';
    } else if (
      !isNonApparelSlot &&
      rawSlot !== 'bottom' &&
      (nx < 0.27 || nx > 0.73) &&
      ny >= 0.14 &&
      ny <= 0.76 &&
      areaRatio >= 0.0012 &&
      (bh / Math.max(1, bw) > 1.25 || brightFringeCount < Math.max(3, borderCount * 0.12))
    ) {
      cutoutReason = 'lateral_sleeve_gap';
    } else if (
      !isNonApparelSlot &&
      (bw / Math.max(1, bh) > 3.5 || bh / Math.max(1, bw) > 3.5) &&
      areaRatio < 0.015
    ) {
      cutoutReason = 'narrow_slit_cutout';
    } else if (
      !isNonApparelSlot &&
      (nx < 0.20 || nx > 0.80 || ny < 0.12 || ny > 0.88) &&
      areaRatio < 0.012
    ) {
      cutoutReason = 'edge_pinhole_cutout';
    } else if (borderCount < Math.max(3, Math.floor(Math.sqrt(area) * 0.5))) {
      cutoutReason = 'unbounded_cutout';
    } else if (meanBorderLum >= 165 && domLum >= 155 && areaRatio > 0.008) {
      cutoutReason = 'light_interior_cutout';
    }

    if (cutoutReason) {
      for (let k = 0; k < area; k++) {
        backgroundCutoutMask[queue[k]] = 1;
      }
      cutoutHoles.push({
        id: cutoutHoles.length + 1,
        area,
        areaRatio,
        bounds,
        centroid,
        reason: cutoutReason,
      });
    } else {
      let fillRgb;
      let inkReason = 'erased_bright_ink';
      if (brightFringeCount >= 2) {
        fillRgb = [
          Math.max(0, Math.min(255, Math.round(brightFringeR / brightFringeCount))),
          Math.max(0, Math.min(255, Math.round(brightFringeG / brightFringeCount))),
          Math.max(0, Math.min(255, Math.round(brightFringeB / brightFringeCount))),
        ];
        inkReason = 'erased_bright_ink_fringe';
      } else if (meanBorderLum < 165 || domLum < 155) {
        fillRgb = [defaultInkRgb[0], defaultInkRgb[1], defaultInkRgb[2]];
      } else {
        fillRgb = [
          Math.max(0, Math.min(255, Math.round(meanBorderR))),
          Math.max(0, Math.min(255, Math.round(meanBorderG))),
          Math.max(0, Math.min(255, Math.round(meanBorderB))),
        ];
        inkReason = 'light_fabric_pinhole';
      }

      const id = inkHoles.length + 1;
      for (let k = 0; k < area; k++) {
        const p = queue[k];
        inkHoleMask[p] = 1;
        inkHoleIds[p] = id;
      }
      inkHoles.push({
        id,
        area,
        areaRatio,
        bounds,
        centroid,
        fillRgb,
        reason: inkReason,
      });
    }
  }

  return {
    inkHoleMask,
    inkHoleIds,
    backgroundCutoutMask,
    inkHoles,
    cutoutHoles,
  };
}

export function buildTextureCacheKey(url, patterned = false, backSynthOptions = {}) {
  const genderTag = backSynthOptions?.isMale === true ? 'm' : backSynthOptions?.isMale === false ? 'f' : 'u';
  const modeKey = `${backSynthOptions?.mode || 'auto'}-${backSynthOptions?.rawSlot || 'top'}-${backSynthOptions?.preserveSurface ? 1 : 0}-${genderTag}`;
  return `${url}::${patterned ? 'pat' : 'sol'}::${modeKey}`;
}

export async function fetchAndCropTexture(url, patterned = false, backSynthOptions = {}) {
  if (!url || typeof document === 'undefined') return null;
  const cacheKey = buildTextureCacheKey(url, patterned, backSynthOptions);
  if (textureCache.has(cacheKey)) {
    return textureCache.get(cacheKey);
  }
  if (pendingTexturePromises.has(cacheKey)) {
    return pendingTexturePromises.get(cacheKey);
  }
  const promise = loadAndCropTextureUncached(url, patterned, cacheKey, backSynthOptions).finally(() => {
    pendingTexturePromises.delete(cacheKey);
  });
  pendingTexturePromises.set(cacheKey, promise);
  return promise;
}

/**
 * Pre-warm garment cutout & texture caches before revealing the 3D dressing room
 * so the avatar and all active garments appear together on the first visible frame.
 */
export async function preloadGarmentTextures(items = [], options = {}) {
  if (!Array.isArray(items) || items.length === 0 || typeof document === 'undefined') {
    return;
  }
  const tasks = items.map((entry) => {
    const garment = entry?.garment || entry;
    if (!garment?.url) return Promise.resolve(null);
    const slot = entry?.slot || garment?.slot;
    const rawSlot = resolveGarmentSlot(garment, slot);
    const garmentText = resolveGarmentMetadataText(garment);
    const patternLabel = String(garment?.pattern || garment?.rawItem?.pattern || '').toLowerCase().trim();
    const backSynthProfile = {
      ...resolveBackSynthesisProfile({ garmentText, rawSlot, patternLabel }),
      garmentText,
      ...(typeof options?.isMale === 'boolean' ? { isMale: options.isMale } : {}),
    };
    const reqs = [fetchAndCropTexture(garment.url, backSynthProfile.isExplicitPattern, backSynthProfile)];
    if (Array.isArray(garment.extraViews)) {
      for (const extraUrl of garment.extraViews.slice(0, 4)) {
        if (extraUrl && extraUrl !== garment.url) {
          reqs.push(fetchAndCropTexture(extraUrl, backSynthProfile.isExplicitPattern, backSynthProfile));
        }
      }
    }
    return Promise.allSettled(reqs);
  });
  await Promise.allSettled(tasks);
}

async function loadAndCropTextureUncached(url, patterned, cacheKey, backSynthOptions = {}) {

  let img;
  let objectUrlToRevoke = null;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Fetch failed');
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    objectUrlToRevoke = objectUrl;
    img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Image decode failed'));
      i.src = objectUrl;
    });
  } catch {
    img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.crossOrigin = 'anonymous';
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
  }

  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    if (objectUrlToRevoke) URL.revokeObjectURL(objectUrlToRevoke);
    return null;
  }
  // Cap working resolution high enough to keep chest logos & multi-stripes sharp without blowing GPU memory
  const MAX_SIDE = 1024;
  const downScale = Math.min(1, MAX_SIDE / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * downScale));
  const h = Math.max(1, Math.round(srcH * downScale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  try {
    ctx.drawImage(img, 0, 0, w, h);
  } finally {
    if (objectUrlToRevoke) {
      URL.revokeObjectURL(objectUrlToRevoke);
    }
  }

  let imgData = null;
  try {
    imgData = ctx.getImageData(0, 0, w, h);
  } catch {
    imgData = null;
  }

  let minX = 0, maxX = w - 1, minY = 0, maxY = h - 1;
  let dominantColor = '#CBD5E1';
  let isLightBg = false;
  let bgR = 255, bgG = 255, bgB = 255;
  let bgMask = null;

  let isMultiTonePattern = false;
  if (imgData) {
    const data = imgData.data;

    // Check if the image already has a transparent cutout border (e.g. rembg PNG)
    let transparentBorderCount = 0;
    let borderTotal = 0;
    for (let x = 0; x < w; x++) {
      borderTotal += 2;
      if (data[(x) * 4 + 3] < 40) transparentBorderCount++;
      if (data[((h - 1) * w + x) * 4 + 3] < 40) transparentBorderCount++;
    }
    for (let y = 1; y < h - 1; y++) {
      borderTotal += 2;
      if (data[(y * w) * 4 + 3] < 40) transparentBorderCount++;
      if (data[(y * w + (w - 1)) * 4 + 3] < 40) transparentBorderCount++;
    }
    const alreadyCutout = borderTotal > 0 && (transparentBorderCount / borderTotal) > 0.25;

    // Detect solid studio background from 4 image corners only when not already a transparent cutout
    const cornerOffsets = [
      (2 * w + 2) * 4,
      (2 * w + (w - 3)) * 4,
      ((h - 3) * w + 2) * 4,
      ((h - 3) * w + (w - 3)) * 4,
    ];
    let crSum = 0, cgSum = 0, cbSum = 0, cCount = 0;
    const cornerSamples = [];
    for (const off of cornerOffsets) {
      if (off >= 0 && off < data.length - 4 && data[off + 3] > 40) {
        const cr = data[off], cg = data[off + 1], cb = data[off + 2];
        crSum += cr;
        cgSum += cg;
        cbSum += cb;
        cCount++;
        cornerSamples.push([cr, cg, cb]);
      }
    }
    let isNeutralStudioBg = false;
    if (cCount > 0 && !alreadyCutout) {
      bgR = crSum / cCount;
      bgG = cgSum / cCount;
      bgB = cbSum / cCount;
      isLightBg = bgR > 220 && bgG > 220 && bgB > 220;
      if (!isLightBg && cCount >= 3) {
        let maxCornerDist = 0;
        let maxCornerChroma = 0;
        for (const [cr, cg, cb] of cornerSamples) {
          const d = Math.hypot(cr - bgR, cg - bgG, cb - bgB);
          if (d > maxCornerDist) maxCornerDist = d;
          const chroma = Math.max(cr, cg, cb) - Math.min(cr, cg, cb);
          if (chroma > maxCornerChroma) maxCornerChroma = chroma;
        }
        const bgChroma = Math.max(bgR, bgG, bgB) - Math.min(bgR, bgG, bgB);
        // Uniform neutral light-grey studio wall (e.g. [180..220]) — remove only when all corners agree
        isNeutralStudioBg = bgR >= 178 && bgG >= 178 && bgB >= 178
          && bgChroma <= 16
          && maxCornerChroma <= 20
          && maxCornerDist <= 55;
      }
    }

    // Background mask: fully transparent pixels are always background; near-white
    // (or uniform neutral light-grey studio wall) catalog backdrop is only background when
    // connected to the image border and closely matching the studio backdrop (so cream/white
    // zebra stripes, light shirts, or grey garments stay intact).
    const isLightPixel = (o) => {
      const r = data[o], g = data[o + 1], b = data[o + 2];
      if (Math.hypot(r - bgR, g - bgG, b - bgB) < 22 && r > 238 && g > 238 && b > 238) return true;
      return r > 246 && g > 246 && b > 246;
    };
    const measureSubjectCoreLum = () => {
      const cLums = [];
      const cStep = Math.max(1, Math.floor(Math.sqrt((w * h) / 2500)));
      for (let y = Math.floor(h * 0.28); y < Math.floor(h * 0.72); y += cStep) {
        for (let x = Math.floor(w * 0.28); x < Math.floor(w * 0.72); x += cStep) {
          const p = y * w + x;
          if (data[p * 4 + 3] >= 120) {
            const o = p * 4;
            cLums.push(0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]);
          }
        }
      }
      if (cLums.length < 25) return null;
      cLums.sort((a, b) => a - b);
      return cLums[Math.floor(cLums.length * 0.25)];
    };
    const trimFloodHalo = (lumFloorVal) => {
      const haloTrim = [];
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const p = y * w + x;
          if (bgMask[p]) continue;
          if (!bgMask[p - 1] && !bgMask[p + 1] && !bgMask[p - w] && !bgMask[p + w]) continue;
          const o = p * 4;
          const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
          const ch = Math.max(data[o], data[o + 1], data[o + 2]) - Math.min(data[o], data[o + 1], data[o + 2]);
          if (lum >= lumFloorVal - 16 && ch <= 28) haloTrim.push(p);
        }
      }
      for (let k = 0; k < haloTrim.length; k++) bgMask[haloTrim[k]] = 1;
    };
    let studioShadowFloor = null;
    if (isNeutralStudioBg) {
      const borderLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
      const subjectCoreLum = measureSubjectCoreLum();
      if (subjectCoreLum !== null && borderLum - subjectCoreLum >= 48) {
        studioShadowFloor = Math.max(subjectCoreLum + 34, subjectCoreLum + 0.38 * (borderLum - subjectCoreLum));
      }
    }
    const isNeutralStudioPixel = (o, parentO) => {
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const stepDist = parentO >= 0
        ? Math.hypot(r - data[parentO], g - data[parentO + 1], b - data[parentO + 2])
        : 0;
      const matchesUniform = chroma <= 22 && r >= 168 && g >= 168 && b >= 168
        && Math.hypot(r - bgR, g - bgG, b - bgB) <= 38
        && stepDist <= 16;
      if (matchesUniform) return true;
      if (studioShadowFloor !== null && chroma <= 24 && lum >= studioShadowFloor && stepDist <= 18) {
        return true;
      }
      return false;
    };
    healCutoutDetailNotches(data, w, h);
    bgMask = new Uint8Array(w * h);
    for (let p = 0; p < w * h; p++) {
      // Preserve semi-alpha detail edges (>= 32) so thin white logos and sleeve stripes survive;
      // healCutoutDetailNotches already healed enclosed stripe bites and stripped 1-2px bright studio AA halo.
      if (data[p * 4 + 3] < 32) bgMask[p] = 1;
    }
    if (isLightBg) {
      const stack = new Int32Array(w * h);
      let sp = 0;
      const push = (p) => {
        if (!bgMask[p] && isLightPixel(p * 4)) {
          bgMask[p] = 1;
          stack[sp++] = p;
        }
      };
      for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
      for (let y = 0; y < h; y++) { push(y * w); push(y * w + (w - 1)); }
      while (sp > 0) {
        const p = stack[--sp];
        const x = p % w;
        const y = (p - x) / w;
        if (x > 0) push(p - 1);
        if (x < w - 1) push(p + 1);
        if (y > 0) push(p - w);
        if (y < h - 1) push(p + w);
      }
    } else if (isNeutralStudioBg) {
      const preFloodMask = new Uint8Array(bgMask);
      const stack = new Int32Array(w * h);
      let sp = 0;
      let floodedCount = 0;
      const pushNeutral = (p, parentP) => {
        if (!bgMask[p] && isNeutralStudioPixel(p * 4, parentP >= 0 ? parentP * 4 : -1)) {
          bgMask[p] = 1;
          stack[sp++] = p;
          floodedCount++;
        }
      };
      for (let x = 0; x < w; x++) { pushNeutral(x, -1); pushNeutral((h - 1) * w + x, -1); }
      for (let y = 0; y < h; y++) { pushNeutral(y * w, -1); pushNeutral(y * w + (w - 1), -1); }
      while (sp > 0) {
        const p = stack[--sp];
        const x = p % w;
        const y = (p - x) / w;
        if (x > 0) pushNeutral(p - 1, p);
        if (x < w - 1) pushNeutral(p + 1, p);
        if (y > 0) pushNeutral(p - w, p);
        if (y < h - 1) pushNeutral(p + w, p);
      }
      // Safety guard: revert if flood fill captured almost nothing or ate a light-grey garment
      const totalPx = w * h;
      if (floodedCount < totalPx * 0.10 || floodedCount > totalPx * 0.95) {
        bgMask.set(preFloodMask);
      } else if (studioShadowFloor !== null) {
        trimFloodHalo(studioShadowFloor);
      }
    } else if (!alreadyCutout && cCount >= 4) {
      // Adaptive perimeter contrast flood-fill for real tabletop/wall photos with natural lighting
      // gradients or mottled stone/concrete surfaces where a dark/mid garment sits in the center.
      let minCLum = Infinity;
      let sumCLum = 0;
      let maxCChroma = 0;
      for (const [cr, cg, cb] of cornerSamples) {
        const cLum = 0.299 * cr + 0.587 * cg + 0.114 * cb;
        if (cLum < minCLum) minCLum = cLum;
        sumCLum += cLum;
        const cCh = Math.max(cr, cg, cb) - Math.min(cr, cg, cb);
        if (cCh > maxCChroma) maxCChroma = cCh;
      }
      const borderLum = sumCLum / cornerSamples.length;
      if (minCLum >= 90 && maxCChroma <= 42) {
        // Measure 25th-percentile luminance across central 44% box (ignores white chest logos/prints)
        const subjectCoreLum = measureSubjectCoreLum();
        if (subjectCoreLum !== null) {
          if (borderLum - subjectCoreLum >= 48) {
            const lumFloor = Math.max(subjectCoreLum + 32, subjectCoreLum + 0.38 * (borderLum - subjectCoreLum));
            const preFloodMask = new Uint8Array(bgMask);
            const stack = new Int32Array(w * h);
            let sp = 0;
            let floodedCount = 0;
            const pushAdaptive = (p, parentP) => {
              if (bgMask[p] || data[p * 4 + 3] < 40) return;
              const o = p * 4;
              const r = data[o], g = data[o + 1], b = data[o + 2];
              const lum = 0.299 * r + 0.587 * g + 0.114 * b;
              const ch = Math.max(r, g, b) - Math.min(r, g, b);
              if (lum < lumFloor || ch > 38) return;
              if (parentP >= 0) {
                const po = parentP * 4;
                if (Math.hypot(r - data[po], g - data[po + 1], b - data[po + 2]) > 22) return;
              }
              bgMask[p] = 1;
              stack[sp++] = p;
              floodedCount++;
            };
            for (let x = 0; x < w; x++) { pushAdaptive(x, -1); pushAdaptive((h - 1) * w + x, -1); }
            for (let y = 0; y < h; y++) { pushAdaptive(y * w, -1); pushAdaptive(y * w + (w - 1), -1); }
            while (sp > 0) {
              const p = stack[--sp];
              const x = p % w, y = (p - x) / w;
              if (x > 0) pushAdaptive(p - 1, p);
              if (x < w - 1) pushAdaptive(p + 1, p);
              if (y > 0) pushAdaptive(p - w, p);
              if (y < h - 1) pushAdaptive(p + w, p);
            }
            const totalPx = w * h;
            let coreOpaque = 0, coreTotal = 0;
            for (let y = Math.floor(h * 0.38); y < Math.floor(h * 0.62); y += 2) {
              for (let x = Math.floor(w * 0.38); x < Math.floor(w * 0.62); x += 2) {
                coreTotal++;
                if (!bgMask[y * w + x]) coreOpaque++;
              }
            }
            const coreFrac = coreTotal > 0 ? coreOpaque / coreTotal : 0;
            if (floodedCount < totalPx * 0.14 || floodedCount > totalPx * 0.95 || coreFrac < 0.12) {
              bgMask.set(preFloodMask);
            } else {
              isNeutralStudioBg = true;
              trimFloodHalo(lumFloor);
            }
          }
        }
      }
    }

    // Remove enclosed studio-background holes trapped inside accessory loops (e.g. chin-strapped
    // trapper earflaps or tote/bucket handles) — handles both raw studio photos and rembg PNG cutouts
    // that missed an interior loop hole — while leaving small logos, patches, and light hats untouched.
    const optSlot = String(backSynthOptions?.rawSlot || '').toLowerCase();
    const isAccessoryLoopSlot = optSlot === 'headwear' || optSlot === 'hat' || optSlot === 'bag' || optSlot === 'scarf' || optSlot === 'glasses' || optSlot === 'accessories';
    if (isAccessoryLoopSlot && (isLightBg || isNeutralStudioBg || alreadyCutout)) {
      const holeVisited = new Uint8Array(w * h);
      const holeQueue = new Int32Array(w * h);
      const minHolePx = Math.max(40, Math.floor(w * h * 0.005));
      const maxHolePx = Math.floor(w * h * 0.22);
      const minNeutralVal = 158;
      for (let p = 0; p < w * h; p++) {
        if (bgMask[p] || holeVisited[p] || data[p * 4 + 3] < 40) continue;
        const po0 = p * 4;
        const r0 = data[po0], g0 = data[po0 + 1], b0 = data[po0 + 2];
        const ch0 = Math.max(r0, g0, b0) - Math.min(r0, g0, b0);
        const effMinNeutral = alreadyCutout ? 232 : minNeutralVal;
        const effMaxCh = alreadyCutout ? 12 : 22;
        if (ch0 > effMaxCh || r0 < effMinNeutral || g0 < effMinNeutral || b0 < effMinNeutral) continue;
        if (!alreadyCutout && Math.hypot(r0 - bgR, g0 - bgG, b0 - bgB) > 52) continue;
        holeVisited[p] = 1;
        let head = 0, tail = 0;
        let sumR = 0, sumG = 0, sumB = 0;
        let touchesOuterBg = 0;
        let edgeChecks = 0, contrastEdges = 0;
        holeQueue[tail++] = p;
        while (head < tail) {
          const curr = holeQueue[head++];
          const co = curr * 4;
          sumR += data[co]; sumG += data[co + 1]; sumB += data[co + 2];
          const cLum = 0.299 * data[co] + 0.587 * data[co + 1] + 0.114 * data[co + 2];
          const cx = curr % w, cy = (curr - cx) / w;
          for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) { touchesOuterBg++; continue; }
            const np = ny * w + nx;
            if (bgMask[np] || data[np * 4 + 3] < 40) { touchesOuterBg++; continue; }
            if (holeVisited[np]) continue;
            const no = np * 4;
            const nr = data[no], ng = data[no + 1], nb = data[no + 2];
            const nCh = Math.max(nr, ng, nb) - Math.min(nr, ng, nb);
            const closeSeed = Math.hypot(nr - r0, ng - g0, nb - b0) <= 46;
            const stepSmooth = Math.hypot(nr - data[co], ng - data[co + 1], nb - data[co + 2]) <= 18;
            if (nCh <= effMaxCh && nr >= effMinNeutral && ng >= effMinNeutral && nb >= effMinNeutral && closeSeed && stepSmooth) {
              holeVisited[np] = 1;
              holeQueue[tail++] = np;
            } else {
              edgeChecks++;
              const nLum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
              if (cLum - nLum >= 28) contrastEdges++;
            }
          }
        }
        if (tail >= minHolePx && tail <= maxHolePx) {
          const isEnclosedContrastHole = alreadyCutout
            ? (touchesOuterBg <= Math.max(8, tail * 0.01) && edgeChecks > 0 && (contrastEdges / edgeChecks) >= 0.45)
            : (Math.hypot((sumR / tail) - bgR, (sumG / tail) - bgG, (sumB / tail) - bgB) <= 38);
          if (isEnclosedContrastHole) {
            for (let k = 0; k < tail; k++) bgMask[holeQueue[k]] = 1;
            // Strip 1-2px bright anti-aliased fringe along the inner edge of the removed hole
            for (let pass = 0; pass < 2; pass++) {
              const haloAdd = [];
              for (let k = 0; k < tail; k++) {
                const hp = holeQueue[k];
                const hx = hp % w, hy = (hp - hx) / w;
                for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                  const nx = hx + dx, ny = hy + dy;
                  if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                  const np = ny * w + nx;
                  if (bgMask[np]) continue;
                  const no = np * 4;
                  const nr = data[no], ng = data[no + 1], nb = data[no + 2];
                  if (nr >= 135 && ng >= 135 && nb >= 135 && (Math.max(nr, ng, nb) - Math.min(nr, ng, nb)) <= 24) {
                    haloAdd.push(np);
                  }
                }
              }
              for (let k = 0; k < haloAdd.length; k++) {
                bgMask[haloAdd[k]] = 1;
                holeQueue[tail++] = haloAdd[k];
              }
            }
          }
        }
      }
    }

    // Connected-component island filter: remove tiny detached border shards / floating dust
    // while keeping all garment pattern components (e.g. zebra stripes, color blocks).
    try {
      const visited = new Uint8Array(w * h);
      const compQueue = new Int32Array(w * h);
      const components = [];
      let maxCompSize = 0;

      for (let p = 0; p < w * h; p++) {
        if (bgMask[p] || visited[p]) continue;
        visited[p] = 1;
        let head = 0;
        let tail = 0;
        compQueue[tail++] = p;
        while (head < tail) {
          const curr = compQueue[head++];
          const cx = curr % w;
          const cy = (curr - cx) / w;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = cy + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = cx + dx;
              if (nx < 0 || nx >= w) continue;
              const np = ny * w + nx;
              if (!bgMask[np] && !visited[np]) {
                visited[np] = 1;
                compQueue[tail++] = np;
              }
            }
          }
        }
        if (tail > maxCompSize) maxCompSize = tail;
        components.push(compQueue.slice(0, tail));
      }

      if (components.length > 1 && maxCompSize > 0) {
        const minKeepSize = Math.max(16, Math.floor(maxCompSize * 0.015));
        for (let c = 0; c < components.length; c++) {
          const comp = components[c];
          if (comp.length < minKeepSize) {
            for (let k = 0; k < comp.length; k++) {
              bgMask[comp[k]] = 1;
            }
          }
        }
      }
    } catch {}

    // Measure interior luminance distribution to distinguish solid dark garments
    // from high-contrast multi-tone patterns (zebra print, black/white stripes, checks, florals).
    try {
      let coreR = 0, coreG = 0, coreB = 0, coreCount = 0;
      let sumLum = 0, lightCount = 0, darkCount = 0;
      const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 4000)));
      for (let y = Math.floor(h * 0.2); y < Math.floor(h * 0.8); y += step) {
        for (let x = Math.floor(w * 0.2); x < Math.floor(w * 0.8); x += step) {
          const p = y * w + x;
          if (!bgMask[p] && data[p * 4 + 3] >= 200) {
            const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            coreR += r;
            coreG += g;
            coreB += b;
            sumLum += lum;
            if (lum >= 175) lightCount++;
            if (lum <= 95) darkCount++;
            coreCount++;
          }
        }
      }
      if (coreCount > 20) {
        coreR /= coreCount;
        coreG /= coreCount;
        coreB /= coreCount;
        const coreLum = sumLum / coreCount;
        const lightCoreFrac = lightCount / coreCount;
        const darkCoreFrac = darkCount / coreCount;

        // Count alternating light<->dark fabric transitions per interior scanline so solid dark blazers
        // or leather boots with a single neck-label/collar pocket NEVER misclassify as zebra/patterned fabric!
        let totalTransitions = 0;
        let scannedRows = 0;
        const rowStride = Math.max(2, Math.floor((h * 0.5) / 18));
        for (let ry = Math.floor(h * 0.28); ry < Math.floor(h * 0.78); ry += rowStride) {
          let prevTone = 0;
          let rowTrans = 0;
          let rowOpaque = 0;
          for (let rx = Math.floor(w * 0.22); rx < Math.floor(w * 0.78); rx += 2) {
            const rp = ry * w + rx;
            if (!bgMask[rp] && data[rp * 4 + 3] >= 200) {
              rowOpaque++;
              const rLum = 0.299 * data[rp * 4] + 0.587 * data[rp * 4 + 1] + 0.114 * data[rp * 4 + 2];
              const tone = rLum >= 165 ? 1 : (rLum <= 105 ? -1 : 0);
              if (tone !== 0) {
                if (prevTone !== 0 && tone !== prevTone) rowTrans++;
                prevTone = tone;
              }
            }
          }
          if (rowOpaque >= 12) {
            totalTransitions += rowTrans;
            scannedRows++;
          }
        }
        const altTransitionsPerRow = scannedRows > 0 ? (totalTransitions / scannedRows) : 0;

        isMultiTonePattern =
          Boolean(patterned) ||
          (altTransitionsPerRow >= 3.2 && lightCoreFrac >= 0.14 && darkCoreFrac >= 0.14);

        const coreChroma = Math.max(coreR, coreG, coreB) - Math.min(coreR, coreG, coreB);
        // Strip trapped bright studio background pockets between sleeves & torso on non-cutout photos
        // ONLY inside enclosed underarm flank zones (never across sleeve stripes or chest logos).
        if (!alreadyCutout && !isMultiTonePattern && (coreLum < 180 || coreChroma > 24)) {
          const flankYMin = Math.floor(h * 0.28);
          const flankYMax = Math.ceil(h * 0.85);
          const flankLXMin = Math.floor(w * 0.16);
          const flankLXMax = Math.ceil(w * 0.42);
          const flankRXMin = Math.floor(w * 0.58);
          const flankRXMax = Math.ceil(w * 0.84);
          const inFlankZone = (x, y) =>
            y >= flankYMin && y <= flankYMax &&
            ((x >= flankLXMin && x <= flankLXMax) || (x >= flankRXMin && x <= flankRXMax));
          const isStudioFringe = (p) => {
            const o = p * 4;
            const r = data[o], g = data[o + 1], b = data[o + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const chroma = Math.max(r, g, b) - Math.min(r, g, b);
            const distCore = Math.hypot(r - coreR, g - coreG, b - coreB);
            return lum >= 220 && chroma <= 26 && distCore > 50;
          };
          const fQueue = new Int32Array(w * h);
          let fHead = 0;
          let fTail = 0;
          for (let y = flankYMin; y <= Math.min(h - 1, flankYMax); y++) {
            for (let x = flankLXMin; x <= Math.min(w - 1, flankRXMax); x++) {
              if (!inFlankZone(x, y)) continue;
              const p = y * w + x;
              if (bgMask[p]) continue;
              const touchesBg =
                (x > 0 && bgMask[p - 1]) ||
                (x < w - 1 && bgMask[p + 1]) ||
                (y > 0 && bgMask[p - w]) ||
                (y < h - 1 && bgMask[p + w]);
              if (touchesBg && isStudioFringe(p)) {
                bgMask[p] = 1;
                fQueue[fTail++] = p;
              }
            }
          }
          while (fHead < fTail) {
            const p = fQueue[fHead++];
            const x = p % w;
            const y = (p - x) / w;
            for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || nx >= w || ny < 0 || ny >= h || !inFlankZone(nx, ny)) continue;
              const np = ny * w + nx;
              if (!bgMask[np] && isStudioFringe(np)) {
                bgMask[np] = 1;
                fQueue[fTail++] = np;
              }
            }
          }
        }
      }
    } catch {}

    let foundMinX = w, foundMaxX = 0, foundMinY = h, foundMaxY = 0;
    let sumR = 0, sumG = 0, sumB = 0, countDom = 0;

    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let x = 0; x < w; x++) {
        const off = row + x * 4;
        if (!bgMask[y * w + x]) {
          if (x < foundMinX) foundMinX = x;
          if (x > foundMaxX) foundMaxX = x;
          if (y < foundMinY) foundMinY = y;
          if (y > foundMaxY) foundMaxY = y;

          // Sample genuine fabric / shoe leather
          sumR += data[off];
          sumG += data[off + 1];
          sumB += data[off + 2];
          countDom++;
        }
      }
    }

    if (foundMaxX > foundMinX && foundMaxY > foundMinY) {
      minX = foundMinX;
      maxX = foundMaxX;
      minY = foundMinY;
      maxY = foundMaxY;
    }

    if (countDom > 0) {
      const r = Math.round(sumR / countDom).toString(16).padStart(2, '0');
      const g = Math.round(sumG / countDom).toString(16).padStart(2, '0');
      const b = Math.round(sumB / countDom).toString(16).padStart(2, '0');
      dominantColor = `#${r}${g}${b}`;
    }
  }

  const cropW = Math.max(1, maxX - minX + 1);
  const cropH = Math.max(1, maxY - minY + 1);

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = cropW;
  cropCanvas.height = cropH;
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
  cropCtx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

  // Read crop pixels ONCE into memory, run background removal, halo trim, and edge despill
  // in a single pass, and write back once (eliminating repeated GPU<->CPU getImageData stalls).
  let cleanCropImgData = null;
  try {
    cleanCropImgData = cropCtx.getImageData(0, 0, cropW, cropH);
    const eData = cleanCropImgData.data;

    // 1. Remove background, detached cutout shards, and studio fringes from the crop (keeps interior whites intact)
    if (imgData && bgMask) {
      for (let cy = 0; cy < cropH; cy++) {
        for (let cx = 0; cx < cropW; cx++) {
          if (bgMask[(minY + cy) * w + (minX + cx)]) {
            eData[(cy * cropW + cx) * 4 + 3] = 0;
          }
        }
      }
    }

    // 2. Trim only 1 pass of semi-transparent light fringe (< 200 alpha) without chewing into opaque details
    for (let pass = 0; pass < 1; pass++) {
      const kill = [];
      for (let y = 0; y < cropH; y++) {
        for (let x = 0; x < cropW; x++) {
          const p = y * cropW + x;
          const alpha = eData[p * 4 + 3];
          if (alpha === 0 || alpha >= 200) continue;
          const left = x > 0 ? eData[(p - 1) * 4 + 3] : 255;
          const right = x < cropW - 1 ? eData[(p + 1) * 4 + 3] : 255;
          const up = y > 0 ? eData[(p - cropW) * 4 + 3] : 255;
          const down = y < cropH - 1 ? eData[(p + cropW) * 4 + 3] : 255;
          if (Math.min(left, right, up, down) < 64) kill.push(p);
        }
      }
      for (let k = 0; k < kill.length; k++) {
        eData[kill[k] * 4 + 3] = 0;
      }
    }

    // 3. Per-row edge despill & light-fringe trim: clean only 1-2px of semi-transparent (< 210) AA studio fringe
    // without ever eroding opaque stripes, collar piping, or trims.
    if (!isMultiTonePattern) {
      for (let y = 0; y < cropH; y++) {
        const row = y * cropW;
        let x = 0;
        while (x < cropW) {
          while (x < cropW && eData[(row + x) * 4 + 3] < 32) x++;
          if (x >= cropW) break;
          const a = x;
          while (x < cropW && eData[(row + x) * 4 + 3] >= 32) x++;
          const b = x - 1;
          const span = b - a + 1;
          if (span < 16) continue;

          const d0 = Math.min(2, Math.floor(span * 0.05));
          const d1 = Math.max(d0 + 2, Math.min(18, Math.floor(span * 0.22)));

          let lR = 0, lG = 0, lB = 0, lN = 0;
          for (let cx = a + d0; cx <= Math.min(b, a + d1); cx++) {
            const o = (row + cx) * 4;
            if (eData[o + 3] >= 200) {
              lR += eData[o]; lG += eData[o + 1]; lB += eData[o + 2]; lN++;
            }
          }
          let rR = 0, rG = 0, rB = 0, rN = 0;
          for (let cx = Math.max(a, b - d1); cx <= b - d0; cx++) {
            const o = (row + cx) * 4;
            if (eData[o + 3] >= 200) {
              rR += eData[o]; rG += eData[o + 1]; rB += eData[o + 2]; rN++;
            }
          }

          if (lN > 0) {
            lR /= lN; lG /= lN; lB /= lN;
            const lLum = 0.299 * lR + 0.587 * lG + 0.114 * lB;
            const lChroma = Math.max(lR, lG, lB) - Math.min(lR, lG, lB);
            for (let cx = a; cx < a + d0; cx++) {
              const o = (row + cx) * 4;
              if (eData[o + 3] >= 210) break;
              const r = eData[o], g = eData[o + 1], bl = eData[o + 2];
              const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
              const ch = Math.max(r, g, bl) - Math.min(r, g, bl);
              if (lum - lLum > 28 && ch <= lChroma + 14) {
                eData[o + 3] = 0;
              } else {
                break;
              }
            }
          }

          if (rN > 0) {
            rR /= rN; rG /= rN; rB /= rN;
            const rLum = 0.299 * rR + 0.587 * rG + 0.114 * rB;
            const rChroma = Math.max(rR, rG, rB) - Math.min(rR, rG, rB);
            for (let cx = b; cx > b - d0; cx--) {
              const o = (row + cx) * 4;
              if (eData[o + 3] >= 210) break;
              const r = eData[o], g = eData[o + 1], bl = eData[o + 2];
              const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
              const ch = Math.max(r, g, bl) - Math.min(r, g, bl);
              if (lum - rLum > 28 && ch <= rChroma + 14) {
                eData[o + 3] = 0;
              } else {
                break;
              }
            }
          }
        }
      }

      // 3b. Per-column vertical bottom & top semi-transparent AA fringe cleanup (max 2px, never opaque features)
      for (let x = 0; x < cropW; x++) {
        let y = 0;
        while (y < cropH) {
          while (y < cropH && eData[(y * cropW + x) * 4 + 3] < 32) y++;
          if (y >= cropH) break;
          const aY = y;
          while (y < cropH && eData[(y * cropW + x) * 4 + 3] >= 32) y++;
          const bY = y - 1;
          const spanY = bY - aY + 1;
          if (spanY < 16) continue;

          const d0Y = Math.min(2, Math.floor(spanY * 0.05));
          const d1Y = Math.max(d0Y + 2, Math.min(18, Math.floor(spanY * 0.22)));

          let tR = 0, tG = 0, tB = 0, tN = 0;
          for (let cy = aY + d0Y; cy <= Math.min(bY, aY + d1Y); cy++) {
            const o = (cy * cropW + x) * 4;
            if (eData[o + 3] >= 200) {
              tR += eData[o]; tG += eData[o + 1]; tB += eData[o + 2]; tN++;
            }
          }
          let bR = 0, bG = 0, bB = 0, bN = 0;
          for (let cy = Math.max(aY, bY - d1Y); cy <= bY - d0Y; cy++) {
            const o = (cy * cropW + x) * 4;
            if (eData[o + 3] >= 200) {
              bR += eData[o]; bG += eData[o + 1]; bB += eData[o + 2]; bN++;
            }
          }

          if (tN > 0) {
            tR /= tN; tG /= tN; tB /= tN;
            const tLum = 0.299 * tR + 0.587 * tG + 0.114 * tB;
            const tChroma = Math.max(tR, tG, tB) - Math.min(tR, tG, tB);
            for (let cy = aY; cy < aY + d0Y; cy++) {
              const o = (cy * cropW + x) * 4;
              if (eData[o + 3] >= 210) break;
              const r = eData[o], g = eData[o + 1], bl = eData[o + 2];
              const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
              const ch = Math.max(r, g, bl) - Math.min(r, g, bl);
              if (lum - tLum > 26 && ch <= tChroma + 14) {
                eData[o + 3] = 0;
              } else {
                break;
              }
            }
          }

          if (bN > 0) {
            bR /= bN; bG /= bN; bB /= bN;
            const bLum = 0.299 * bR + 0.587 * bG + 0.114 * bB;
            const bChroma = Math.max(bR, bG, bB) - Math.min(bR, bG, bB);
            for (let cy = bY; cy > bY - d0Y; cy--) {
              const o = (cy * cropW + x) * 4;
              if (eData[o + 3] >= 210) break;
              const r = eData[o], g = eData[o + 1], bl = eData[o + 2];
              const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
              const ch = Math.max(r, g, bl) - Math.min(r, g, bl);
              if (lum - bLum > 26 && ch <= bChroma + 14) {
                eData[o + 3] = 0;
              } else {
                break;
              }
            }
          }
        }
      }

      // 3c. Peel 1-5px opaque bright studio border halos & enclosed dark-garment cuff/slit hairlines
      stripOpaqueBrightStudioHalos(eData, cropW, cropH, { borderOnly: false });
    } else {
      // Even on patterned/polka-dot garments (e.g. burgundy velvet skirt with pearl dots),
      // peel 1-5px white-blended studio silhouette rims along the outer cutout boundary only.
      stripOpaqueBrightStudioHalos(eData, cropW, cropH, { borderOnly: true });
    }

    // 4. Tight post-despill bounding box trim so cleared drop-shadow bands never leave empty bottom/side stripes
    cropCtx.putImageData(cleanCropImgData, 0, 0);
    let tightMinX = cropW, tightMaxX = -1, tightMinY = cropH, tightMaxY = -1;
    for (let cy = 0; cy < cropH; cy++) {
      for (let cx = 0; cx < cropW; cx++) {
        if (eData[(cy * cropW + cx) * 4 + 3] >= 120) {
          if (cx < tightMinX) tightMinX = cx;
          if (cx > tightMaxX) tightMaxX = cx;
          if (cy < tightMinY) tightMinY = cy;
          if (cy > tightMaxY) tightMaxY = cy;
        }
      }
    }
    if (
      tightMaxX > tightMinX &&
      tightMaxY > tightMinY &&
      (tightMinX > 0 || tightMinY > 0 || tightMaxX < cropW - 1 || tightMaxY < cropH - 1)
    ) {
      const tw = tightMaxX - tightMinX + 1;
      const th = tightMaxY - tightMinY + 1;
      const tmp = document.createElement('canvas');
      tmp.width = tw;
      tmp.height = th;
      tmp.getContext('2d', { willReadFrequently: true }).drawImage(cropCanvas, tightMinX, tightMinY, tw, th, 0, 0, tw, th);
      cropCanvas.width = tw;
      cropCanvas.height = th;
      cropCtx.drawImage(tmp, 0, 0);
      cleanCropImgData = cropCtx.getImageData(0, 0, tw, th);
    }

    // 5. Auto-level diagonally photographed eyewear/sunglasses frames in 3D just like 2D,
    // and vertically align the dense lens-bar centerline onto v = 0.50 so dangling/folded
    // temple arms in 3/4 product photos never push the lenses up onto the avatar's forehead.
    if ((backSynthOptions?.rawSlot || '').toLowerCase() === 'glasses' && cleanCropImgData?.data) {
      let gw = cropCanvas.width;
      let gh = cropCanvas.height;
      const gAlpha = new Uint8ClampedArray(gw * gh);
      const gd = cleanCropImgData.data;
      for (let pi = 0; pi < gAlpha.length; pi++) gAlpha[pi] = gd[pi * 4 + 3];
      const lvl = computeEyewearLevelTransform(gAlpha, gw, gh);
      let rotAngleRad = lvl?.shouldRotate ? lvl.angleRad : 0;
      // Secondary fallback for cat-eye / folded-arm sunglasses whose overall PCA elongation < 1.30:
      // compare left-third vs right-third opaque vertical centroids to level tilted front frames.
      if (!rotAngleRad && gw >= 16 && gh >= 8) {
        let lSumY = 0, lSumX = 0, lCnt = 0;
        let rSumY = 0, rSumX = 0, rCnt = 0;
        const xLMax = Math.floor(gw * 0.38);
        const xRMin = Math.ceil(gw * 0.62);
        for (let gy = 0; gy < gh; gy++) {
          const rowOff = gy * gw;
          for (let gx = 0; gx < gw; gx++) {
            if (gAlpha[rowOff + gx] <= 40) continue;
            if (gx <= xLMax) { lSumX += gx; lSumY += gy; lCnt++; }
            else if (gx >= xRMin) { rSumX += gx; rSumY += gy; rCnt++; }
          }
        }
        if (lCnt >= 12 && rCnt >= 12) {
          const dxLR = (rSumX / rCnt) - (lSumX / lCnt);
          const dyLR = (rSumY / rCnt) - (lSumY / lCnt);
          if (dxLR > gw * 0.30) {
            const tilt = Math.atan2(dyLR, dxLR);
            if (Math.abs(tilt) >= 0.045 && Math.abs(tilt) <= 0.65) {
              rotAngleRad = tilt;
            }
          }
        }
      }
      if (rotAngleRad) {
        const diag = Math.ceil(Math.hypot(gw, gh)) + 4;
        const rotCanvas = document.createElement('canvas');
        rotCanvas.width = diag;
        rotCanvas.height = diag;
        const rotCtx = rotCanvas.getContext('2d', { willReadFrequently: true });
        if (rotCtx) {
          rotCtx.translate(diag * 0.5, diag * 0.5);
          rotCtx.rotate(-rotAngleRad);
          rotCtx.drawImage(cropCanvas, -gw * 0.5, -gh * 0.5);
          const rotData = rotCtx.getImageData(0, 0, diag, diag).data;
          let rMinX = diag, rMinY = diag, rMaxX = -1, rMaxY = -1;
          for (let ry = 0; ry < diag; ry++) {
            const rowOff = ry * diag;
            for (let rx = 0; rx < diag; rx++) {
              if (rotData[(rowOff + rx) * 4 + 3] > 35) {
                if (rx < rMinX) rMinX = rx;
                if (rx > rMaxX) rMaxX = rx;
                if (ry < rMinY) rMinY = ry;
                if (ry > rMaxY) rMaxY = ry;
              }
            }
          }
          if (rMaxX > rMinX && rMaxY > rMinY) {
            const rw = rMaxX - rMinX + 1;
            const rh = rMaxY - rMinY + 1;
            cropCanvas.width = rw;
            cropCanvas.height = rh;
            cropCtx.clearRect(0, 0, rw, rh);
            cropCtx.drawImage(rotCanvas, rMinX, rMinY, rw, rh, 0, 0, rw, rh);
            cleanCropImgData = cropCtx.getImageData(0, 0, rw, rh);
            gw = rw;
            gh = rh;
          }
        }
      }

      // Trim thin dangling/folded temple-arm tails extending far below/above the main dual-lens bar
      // (rows spanning < 42% of peak lens width while both left & right halves are not populated)
      // so the front lens frame sits centered at v = 0.50 directly over the avatar's eyes.
      if (cleanCropImgData?.data && gw >= 16 && gh >= 12) {
        const ld = cleanCropImgData.data;
        const rowSpan = new Float32Array(gh);
        let maxSpan = 0;
        for (let ry = 0; ry < gh; ry++) {
          const rowOff = ry * gw;
          let lHit = -1, rHit = -1;
          let leftPx = 0, rightPx = 0;
          for (let rx = 0; rx < gw; rx++) {
            if (ld[(rowOff + rx) * 4 + 3] > 40) {
              if (lHit < 0) lHit = rx;
              rHit = rx;
              if (rx < gw * 0.45) leftPx++;
              if (rx > gw * 0.55) rightPx++;
            }
          }
          const hasDualLens = leftPx >= 2 && rightPx >= 2;
          const sp = lHit >= 0 ? (rHit - lHit + 1) : 0;
          rowSpan[ry] = hasDualLens ? sp : sp * 0.45;
          if (rowSpan[ry] > maxSpan) maxSpan = rowSpan[ry];
        }
        if (maxSpan >= gw * 0.55) {
          let lensTop = 0;
          let lensBot = gh - 1;
          const minDualSpan = maxSpan * 0.46;
          while (lensTop < gh - 4 && rowSpan[lensTop] < minDualSpan) lensTop++;
          while (lensBot > lensTop + 4 && rowSpan[lensBot] < minDualSpan) lensBot--;
          const trimmedH = lensBot - lensTop + 1;
          if (trimmedH >= Math.max(8, gh * 0.35) && trimmedH < gh * 0.90) {
            const padY = Math.max(1, Math.round(trimmedH * 0.04));
            const y0 = Math.max(0, lensTop - padY);
            const y1 = Math.min(gh - 1, lensBot + padY);
            const nh = y1 - y0 + 1;
            const trimCanvas = document.createElement('canvas');
            trimCanvas.width = gw;
            trimCanvas.height = nh;
            trimCanvas.getContext('2d', { willReadFrequently: true }).drawImage(cropCanvas, 0, y0, gw, nh, 0, 0, gw, nh);
            cropCanvas.width = gw;
            cropCanvas.height = nh;
            cropCtx.clearRect(0, 0, gw, nh);
            cropCtx.drawImage(trimCanvas, 0, 0);
            cleanCropImgData = cropCtx.getImageData(0, 0, gw, nh);
          }
        }
      }
    }
  } catch {}

  const finalCropW = cropCanvas.width;
  const finalCropH = cropCanvas.height;

  const texture = new THREE.CanvasTexture(cropCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  const aspect = finalCropW / finalCropH;
  const hasSleeves = aspect > 0.80;

  let solidU = 0.5;
  let solidV = 0.5;
  // Footwear & top sleeve photo layouts: locate silhouette wings & shoes before edge padding
  const effW = finalCropW;
  const effH = finalCropH;
  let shoeLayout = { mode: aspect > 1.25 ? 'side' : 'top', toeLeft: true, boxes: null, box: null };
  let bagLayout = null;
  let gloveLayout = null;
  let beltLayout = null;
  let headwearLayout = null;
  let topUvLayout = null;
  let layoutHoleClass = null;
  try {
    const rawSlotLower = String(backSynthOptions?.rawSlot || 'top').toLowerCase();
    const layoutData = cleanCropImgData ? cleanCropImgData.data : cropCtx.getImageData(0, 0, effW, effH).data;
    shoeLayout = extractShoePhotoLayout(layoutData, effW, effH);
    bagLayout = extractBagPhotoLayout(layoutData, effW, effH, dominantColor);
    gloveLayout = extractGlovePhotoLayout(layoutData, effW, effH);
    beltLayout = extractBeltPhotoLayout(layoutData, effW, effH, dominantColor);
    if (rawSlotLower === 'headwear') {
      const N_BINS = 20;
      const binLums = Array.from({ length: N_BINS }, () => []);
      const binMinX = new Float32Array(N_BINS).fill(1);
      const binMaxX = new Float32Array(N_BINS).fill(0);
      const stepY = Math.max(1, Math.floor(effH / 120));
      const stepX = Math.max(1, Math.floor(effW / 120));
      for (let cy = 0; cy < effH; cy += stepY) {
        const vPos = 1.0 - cy / Math.max(1, effH - 1);
        const bi = Math.min(N_BINS - 1, Math.max(0, Math.floor(vPos * N_BINS)));
        for (let cx = 0; cx < effW; cx += stepX) {
          const idx = (cy * effW + cx) * 4;
          if (layoutData[idx + 3] < 40) continue;
          const lum = 0.299 * layoutData[idx] + 0.587 * layoutData[idx + 1] + 0.114 * layoutData[idx + 2];
          binLums[bi].push(lum);
          const uPos = cx / Math.max(1, effW - 1);
          if (uPos < binMinX[bi]) binMinX[bi] = uPos;
          if (uPos > binMaxX[bi]) binMaxX[bi] = uPos;
        }
      }
      const medAt = (arr) => {
        if (!arr.length) return -1;
        const s = arr.slice().sort((a, b) => a - b);
        return s[s.length >> 1];
      };
      const meds = binLums.map(medAt);
      const spans = binLums.map((_, bi) => Math.max(0, binMaxX[bi] - binMinX[bi]));
      // Find brightest cloth band in middle/brim range v in [0.40..0.70] (bins 8..13)
      let peakBin = 10;
      let peakLum = -1;
      for (let bi = 8; bi <= 13; bi++) {
        if (meds[bi] > peakLum && spans[bi] >= 0.30) {
          peakLum = meds[bi];
          peakBin = bi;
        }
      }
      let bLoBin = peakBin;
      let bHiBin = peakBin;
      if (peakLum >= 90) {
        while (bLoBin > 7 && meds[bLoBin - 1] >= peakLum * 0.72) bLoBin--;
        while (bHiBin < 14 && meds[bHiBin + 1] >= peakLum * 0.72) bHiBin++;
      }
      const vBrimLo = Math.max(0.38, bLoBin / N_BINS);
      const vBrimHi = Math.min(0.68, (bHiBin + 1) / N_BINS);
      // Compare lower cape region v in [0.10..0.38] (bins 2..7) against brim cloth brightness
      const botMeds = [];
      for (let bi = 2; bi <= 7; bi++) {
        if (meds[bi] >= 0 && spans[bi] >= 0.25) botMeds.push(meds[bi]);
      }
      const botLum = botMeds.length ? botMeds.reduce((a, b) => a + b, 0) / botMeds.length : -1;
      const hasDarkUnderCapeBottom = peakLum >= 120 && botLum >= 0 && botLum < peakLum * 0.62;
      let vCrownHi = 0.92;
      for (let bi = N_BINS - 1; bi >= 14; bi--) {
        if (meds[bi] >= 0 && spans[bi] >= 0.24) {
          vCrownHi = Math.min(0.95, (bi + 0.85) / N_BINS);
          break;
        }
      }
      const vCrownLo = Math.max(0.56, Math.min(0.68, vBrimHi - 0.03));
      headwearLayout = {
        vBrimLo,
        vBrimHi,
        vCrownLo,
        vCrownHi: Math.max(vCrownLo + 0.16, vCrownHi),
        hasDarkUnderCapeBottom,
      };
    }
    if (aspect > 0.35) {
      let layoutDataForTop = layoutData;
      if (!NON_APPAREL_HOLE_SLOTS.has(rawSlotLower)) {
        layoutHoleClass = classifyInteriorAlphaHoles(
          { data: layoutData, width: effW, height: effH },
          {
            dominantColor,
            rawSlot: rawSlotLower || 'top',
            preserveNeckKeyhole: rawSlotLower !== 'bottom',
          }
        );
        if (layoutHoleClass.inkHoles.length > 0) {
          layoutDataForTop = new Uint8ClampedArray(layoutData);
          const ids = layoutHoleClass.inkHoleIds;
          for (let p = 0; p < ids.length; p++) {
            const id = ids[p];
            if (!id) continue;
            const hole = layoutHoleClass.inkHoles[id - 1];
            if (!hole) continue;
            const o = p * 4;
            layoutDataForTop[o] = hole.fillRgb[0];
            layoutDataForTop[o + 1] = hole.fillRgb[1];
            layoutDataForTop[o + 2] = hole.fillRgb[2];
            layoutDataForTop[o + 3] = 255;
          }
        }
      }
      topUvLayout = extractTopPhotoUvLayout(layoutDataForTop, effW, effH);
    }
  } catch {
    // Keep default layout
  }

  // Detect garment interior opening (inner back lining, hanger loop, dark inner brand label,
  // or recessed rear waistband arc) so worn 3D avatar views hide it cleanly while preserving
  // the original unmodified texture for Standalone ("Garment Only") mode.
  let interiorOpening = null;
  let interiorOpeningMeta = null;
  try {
    const openingSlot = String(backSynthOptions?.rawSlot || '').toLowerCase();
    if (['top', 'outerwear', 'dress', 'bottom'].includes(openingSlot)) {
      const openingSrcData = cleanCropImgData ? cleanCropImgData.data : cropCtx.getImageData(0, 0, effW, effH).data;
      interiorOpening = detectGarmentInteriorOpening(openingSrcData, effW, effH, {
        rawSlot: openingSlot,
        topUvLayout,
        garmentText: backSynthOptions?.garmentText || '',
        collarStyle: backSynthOptions?.collarStyle || undefined,
        allowGeometricFallback: openingSlot !== 'bottom',
      });
      if (interiorOpening?.hasInteriorOpening) {
        interiorOpeningMeta = {
          hasInteriorOpening: true,
          source: interiorOpening.source,
          openingShape: interiorOpening.openingShape,
          bounds: interiorOpening.bounds,
          xCenterPx: interiorOpening.xCenterPx,
          uCenter: Number.isFinite(interiorOpening.uCenter) ? interiorOpening.uCenter : (interiorOpening.xCenterPx / Math.max(1, effW)),
          uHalfTop: Number.isFinite(interiorOpening.uHalfTop)
            ? interiorOpening.uHalfTop
            : (interiorOpening.bounds ? ((interiorOpening.bounds.x1 - interiorOpening.bounds.x0) * 0.5) / Math.max(1, effW) : null),
          vCollarTopRim: interiorOpening.vCollarTopRim,
          vFrontCollarRim: interiorOpening.vFrontCollarRim,
        };
        if (topUvLayout) {
          topUvLayout = { ...topUvLayout, interiorOpening: interiorOpeningMeta };
        }
      }
    }
  } catch {
    interiorOpening = null;
    interiorOpeningMeta = null;
  }

  try {
    const cData = cleanCropImgData ? cleanCropImgData.data : cropCtx.getImageData(0, 0, effW, effH).data;
    let sumOx = 0;
    let sumOy = 0;
    let countO = 0;
    const stride = Math.max(1, Math.floor(Math.min(effW, effH) / 64));
    for (let cy = 0; cy < effH; cy += stride) {
      const row = cy * effW * 4;
      for (let cx = 0; cx < effW; cx += stride) {
        if (cData[row + cx * 4 + 3] > 240) {
          sumOx += cx;
          sumOy += cy;
          countO++;
        }
      }
    }
    if (countO > 0) {
      let bestX = Math.round(sumOx / countO);
      let bestY = Math.round(sumOy / countO);
      const checkIdx = (Math.min(effH - 1, Math.max(0, bestY)) * effW + Math.min(effW - 1, Math.max(0, bestX))) * 4;
      if (cData[checkIdx + 3] <= 240) {
        // Centroid landed in an empty gap (e.g. between a pair of shoes or inside a neckline):
        // snap to the center of the first detected shoe box or nearest genuinely interior opaque pixel.
        if (shoeLayout.boxes?.length) {
          const b0 = shoeLayout.boxes[0];
          bestX = Math.round(((b0.u0 + b0.u1) * 0.5) * effW);
          bestY = Math.round((1.0 - (b0.v0 + b0.v1) * 0.5) * effH);
        } else {
          let bestDist = Infinity;
          for (let cy = 4; cy < effH - 4; cy += stride) {
            const row = cy * effW * 4;
            for (let cx = 4; cx < effW - 4; cx += stride) {
              if (cData[row + cx * 4 + 3] > 245) {
                const d2 = (cx - bestX) * (cx - bestX) + (cy - bestY) * (cy - bestY);
                if (d2 < bestDist) {
                  bestDist = d2;
                  bestX = cx;
                  bestY = cy;
                }
              }
            }
          }
        }
      }
      solidU = Math.max(0.02, Math.min(0.98, bestX / effW));
      solidV = Math.max(0.02, Math.min(0.98, 1.0 - (bestY / effH)));
    }
  } catch {
    solidU = 0.5;
    solidV = 0.5;
  }

  // Seamless repeating interior fabric tile (excludes buttons, pockets, cuffs, and outer edges):
  // powers isotropic 3D sleeve & side-flank pattern continuity AND clean back-sheet detail inpainting.
  let fabricTileResult = null;
  try {
    fabricTileResult = buildFabricTileTexture(cropCanvas, topUvLayout, dominantColor);
  } catch {
    fabricTileResult = null;
  }
  const fabricTile = fabricTileResult?.tile || null;
  const fabricTileTexture = fabricTileResult?.texture || null;
  const fabricTileMeta = fabricTileResult?.meta || null;
  let collarTexture = null;
  try {
    collarTexture = buildCollarTexture(cropCanvas, fabricTileResult, topUvLayout, dominantColor);
  } catch {
    collarTexture = null;
  }
  let hoodTexture = null;
  try {
    const slotLower = String(backSynthOptions?.rawSlot || '').toLowerCase();
    if (slotLower === 'top' || slotLower === 'outerwear' || topUvLayout?.hasProtrudingHood) {
      hoodTexture = buildHoodTexture(cropCanvas, fabricTileResult, topUvLayout, dominantColor, cleanCropImgData);
    }
  } catch {
    hoodTexture = null;
  }

  // Back sheet texture: synthesize FIRST from the pristine un-padded cropCanvas
  // so margins are genuinely transparent and flank analysis never samples filled margin bands!
  let backTexture = null;
  try {
    backTexture = buildBackTexture({
      frontCanvas: cropCanvas,
      backCanvas: null,
      dominantColor,
      backSynthOptions,
      fabricTile,
      topUvLayout,
    });
  } catch {
    backTexture = null;
  }

  // Gap-free variant for clothing shells:
  // Fills interior holes (armhole cutouts, inner wedges) and transparent margins
  // with clean edge fabric color/repeating cloth tile. NEVER mirrors interior graphics into margins!
  let filledTexture = null;
  let fillCanvas = null;
  try {
    fillCanvas = document.createElement('canvas');
    fillCanvas.width = effW;
    fillCanvas.height = effH;
    const fctx = fillCanvas.getContext('2d', { willReadFrequently: true });
    fctx.drawImage(cropCanvas, 0, 0);
    // Restore rembg-erased white chest ink / interior bright logos before margin filling
    // so they remain crisp ink instead of becoming transparent holes or background cloth fills.
    const fillImg = fctx.getImageData(0, 0, effW, effH);
    const holeClass = layoutHoleClass || classifyInteriorAlphaHoles(fillImg, {
      dominantColor,
      rawSlot: backSynthOptions?.rawSlot || 'top',
      preserveNeckKeyhole: backSynthOptions?.rawSlot !== 'bottom',
    });
    if (holeClass.inkHoles.length > 0) {
      const fd = fillImg.data;
      const ids = holeClass.inkHoleIds;
      for (let p = 0; p < ids.length; p++) {
        const id = ids[p];
        if (!id) continue;
        const hole = holeClass.inkHoles[id - 1];
        if (!hole) continue;
        const o = p * 4;
        fd[o] = hole.fillRgb[0];
        fd[o + 1] = hole.fillRgb[1];
        fd[o + 2] = hole.fillRgb[2];
        fd[o + 3] = 255;
      }
      fctx.putImageData(fillImg, 0, 0);
    }
    fillTransparentCanvasMargins(
      fillCanvas,
      dominantColor,
      isMultiTonePattern || Boolean(fabricTile?.isPatterned),
      fabricTile,
      {
        isColorBlockedSleeves: Boolean(topUvLayout?.isColorBlockedSleeves),
        preserveNeckKeyhole: backSynthOptions?.rawSlot !== 'bottom',
      }
    );

    filledTexture = new THREE.CanvasTexture(fillCanvas);
    filledTexture.colorSpace = THREE.SRGBColorSpace;
    filledTexture.wrapS = THREE.ClampToEdgeWrapping;
    filledTexture.wrapT = THREE.ClampToEdgeWrapping;
    filledTexture.generateMipmaps = true;
    filledTexture.minFilter = THREE.LinearMipmapLinearFilter;
    filledTexture.magFilter = THREE.LinearFilter;
    filledTexture.anisotropy = 4;
    filledTexture.needsUpdate = true;
  } catch {
    filledTexture = null;
  }

  // Worn-only gap-free variant (with inner label, hanger loop & interior cavity inpainted
  // cleanly so dark inner labels never bleed onto the avatar's chest or collar rim).
  // Standalone ("Garment Only") mode keeps using original `filledTexture` untouched.
  let wornFilledTexture = null;
  if (interiorOpening?.hasInteriorOpening && !interiorOpening.isFullHeightOpenFront && fillCanvas) {
    try {
      const wornCanvas = document.createElement('canvas');
      wornCanvas.width = effW;
      wornCanvas.height = effH;
      const wctx = wornCanvas.getContext('2d', { willReadFrequently: true });
      if (wctx) {
        wctx.drawImage(fillCanvas, 0, 0);
        const wornImg = wctx.getImageData(0, 0, effW, effH);
        const hexClean = (dominantColor || '#CBD5E1').replace('#', '');
        const fbRgb = [
          parseInt(hexClean.substring(0, 2), 16) || 203,
          parseInt(hexClean.substring(2, 4), 16) || 213,
          parseInt(hexClean.substring(4, 6), 16) || 225,
        ];
        if (inpaintInteriorOpeningPixels(wornImg.data, effW, effH, interiorOpening, fbRgb)) {
          wctx.putImageData(wornImg, 0, 0);
          wornFilledTexture = new THREE.CanvasTexture(wornCanvas);
          wornFilledTexture.colorSpace = THREE.SRGBColorSpace;
          wornFilledTexture.wrapS = THREE.ClampToEdgeWrapping;
          wornFilledTexture.wrapT = THREE.ClampToEdgeWrapping;
          wornFilledTexture.generateMipmaps = true;
          wornFilledTexture.minFilter = THREE.LinearMipmapLinearFilter;
          wornFilledTexture.magFilter = THREE.LinearFilter;
          wornFilledTexture.anisotropy = 4;
          wornFilledTexture.needsUpdate = true;
        }
      }
    } catch {
      wornFilledTexture = null;
    }
  }

  // Opaque variant (transparent pixels filled seamlessly with edge leather/fabric colour)
  const opaqueCanvas = document.createElement('canvas');
  opaqueCanvas.width = effW;
  opaqueCanvas.height = effH;
  const opaqueCtx = opaqueCanvas.getContext('2d', { willReadFrequently: true });
  opaqueCtx.drawImage(cropCanvas, 0, 0);
  fillTransparentCanvasMargins(
    opaqueCanvas,
    dominantColor,
    isMultiTonePattern || Boolean(fabricTile?.isPatterned),
    fabricTile,
    {
      isColorBlockedSleeves: Boolean(topUvLayout?.isColorBlockedSleeves),
      preserveNeckKeyhole: backSynthOptions?.rawSlot !== 'bottom',
    }
  );
  const opaqueTexture = new THREE.CanvasTexture(opaqueCanvas);
  opaqueTexture.colorSpace = THREE.SRGBColorSpace;
  opaqueTexture.wrapS = THREE.ClampToEdgeWrapping;
  opaqueTexture.wrapT = THREE.ClampToEdgeWrapping;
  opaqueTexture.anisotropy = 4;
  opaqueTexture.needsUpdate = true;

  // Silhouette mask (grid resolution) + colour statistics for the silhouette shell builder:
  // Extract from the clean, un-padded cutout BEFORE edge padding so detached shards or
  // padded borders never bloat the 3D silhouette or trigger false leg splits.
  let shellMask = null;
  let canvasStats = null;
  try {
    const sData = cleanCropImgData ? cleanCropImgData.data : cropCtx.getImageData(0, 0, effW, effH).data;
    const alpha = new Uint8Array(effW * effH);
    for (let p = 0; p < alpha.length; p++) alpha[p] = sData[p * 4 + 3];

    const { nx, ny } = chooseGridResolution(aspect);
    shellMask = {
      mask: resampleAlphaMask(alpha, effW, effH, nx, ny),
      runsByRow: extractRowRuns(alpha, effW, effH, nx, ny),
      nx,
      ny,
    };
    canvasStats = computeCanvasStats(cropCanvas);

    // Gently mirror-pad edge RGB outward by a few pixels AFTER mask & backTexture extraction
    // so UV boundary vertices never sample transparent edge pixels.
    mirrorPadEdges(cropCanvas, 4);
    dilateCanvasEdges(cropCanvas, 2);
    texture.needsUpdate = true;
  } catch {
    shellMask = null;
  }

  const res = {
    texture,
    backTexture,
    opaqueTexture,
    filledTexture,
    wornFilledTexture,
    interiorOpening: interiorOpeningMeta,
    fabricTileTexture,
    fabricTileMeta,
    collarTexture,
    hoodTexture,
    dominantColor,
    hasSleeves,
    aspect,
    solidU,
    solidV,
    canvas: cropCanvas,
    cleanCropImgData,
    fillCanvas: fillCanvas || cropCanvas,
    shellMask,
    canvasStats,
    topUvLayout,
    shoeLayout: { ...shoeLayout, solidU, solidV },
    bagLayout,
    gloveLayout,
    beltLayout,
    headwearLayout,
    bounds: {
      uMin: 0,
      uMax: 1,
      vMin: 0,
      vMax: 1,
      hasSleeves,
    },
  };

  setTextureCache(cacheKey, res);
  return res;
}
