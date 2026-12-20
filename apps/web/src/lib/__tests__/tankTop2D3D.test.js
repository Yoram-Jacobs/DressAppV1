import * as THREE from 'three';
import { createRealisticTopGeometry } from '../garmentBuilder3D';
import { classifyInteriorAlphaHoles } from '../garmentTextureLoader';
import { extractTopPhotoUvLayout } from '../fabricPixelSynth';
import {
  estimateTargetSleeveArmFrac,
  fitClosetGarmentToDefaultAvatar,
} from '../closetGarmentFitter';
import { buildSandbox3DOutfit } from '@dressapp/api-client';

function makeTankTopRgba(w = 120, h = 150, { withChestHole = true } = {}) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      // Wide-strap tank top silhouette spanning x in [0.06..0.94], y in [0.04..0.96]
      let opaque = false;
      if (ny >= 0.04 && ny <= 0.96 && nx >= 0.06 && nx <= 0.94) {
        opaque = true;
        // Curved neck scoop at top center (ny < 0.16, nx in [0.30..0.70])
        if (ny < 0.16) {
          const dx = (nx - 0.5) / 0.20;
          const scoopDepth = 0.04 + 0.12 * Math.max(0, 1 - dx * dx);
          if (ny < scoopDepth) opaque = false;
        }
        // Slight armhole cutaway on upper flanks (ny in [0.04..0.34])
        if (ny >= 0.04 && ny < 0.34) {
          const t = (ny - 0.04) / 0.30;
          const inset = 0.10 * (1 - t);
          if (nx < 0.06 + inset || nx > 0.94 - inset) opaque = false;
        }
        // Erased white "STAGE" lettering hole on right chest (ny in [0.22..0.34], nx in [0.52..0.74])
        if (withChestHole && ny >= 0.22 && ny <= 0.34 && nx >= 0.52 && nx <= 0.74) {
          opaque = false;
        }
      }
      if (opaque) {
        const o = (y * w + x) * 4;
        data[o] = 198;     // orange tank
        data[o + 1] = 68;
        data[o + 2] = 14;
        data[o + 3] = 255;
      }
    }
  }
  return data;
}

describe('Tank top 2D & 3D rendering regressions', () => {
  const hebrewTank = {
    id: 'tank-orange-backstage',
    title: 'גופיית כתף רחבה כתום',
    sub_category: 'Tank Top',
    category: 'Top',
    color: 'Orange',
  };

  test('estimateTargetSleeveArmFrac recognizes Hebrew construct form גופיית and multilingual sleeveless terms', () => {
    expect(estimateTargetSleeveArmFrac(hebrewTank)).toBe(0);
    expect(estimateTargetSleeveArmFrac({ title: 'גופיות כותנה' })).toBe(0);
    expect(estimateTargetSleeveArmFrac({ title: 'Camiseta sin mangas' })).toBe(0);
    expect(estimateTargetSleeveArmFrac({ title: 'Débardeur sans manches' })).toBe(0);
    expect(estimateTargetSleeveArmFrac({ title: 'Ärmelloses Top' })).toBe(0);
    expect(estimateTargetSleeveArmFrac({ title: 'قميص بدون أكمام' })).toBe(0);
    expect(estimateTargetSleeveArmFrac({ title: 'Shirt', garment_anatomy: { sleeve_length: 'sleeveless' } })).toBe(0);
  });

  test('classifyInteriorAlphaHoles restores upper-chest white STAGE lettering hole instead of treating it as neck_keyhole', () => {
    const w = 120;
    const h = 150;
    const data = makeTankTopRgba(w, h, { withChestHole: true });
    // Put bright anti-aliased fringe pixels along the hole border (mimicking rembg residual white ink)
    const fringeY = Math.floor(h * 0.22);
    for (let x = Math.floor(w * 0.54); x <= Math.floor(w * 0.70); x++) {
      const o = (fringeY * w + x) * 4;
      data[o] = 242;
      data[o + 1] = 242;
      data[o + 2] = 245;
      data[o + 3] = 80;
    }

    const res = classifyInteriorAlphaHoles(
      { data, width: w, height: h },
      { dominantColor: '#C6440E', rawSlot: 'top', preserveNeckKeyhole: true }
    );
    expect(res.inkHoles.length).toBeGreaterThanOrEqual(1);
    const chestHole = res.inkHoles.find(
      (hole) => hole.centroid.y / h >= 0.20 && hole.centroid.x / w >= 0.50
    );
    expect(chestHole).toBeDefined();
    expect(chestHole.fillRgb[0]).toBeGreaterThan(200);
    expect(res.cutoutHoles.some((c) => c.reason === 'neck_keyhole')).toBe(false);
  });

  test('extractTopPhotoUvLayout ignores interior chest holes and keeps tank top centered & full-width', () => {
    const w = 120;
    const h = 150;
    const data = makeTankTopRgba(w, h, { withChestHole: true });
    const layout = extractTopPhotoUvLayout(data, w, h);
    expect(layout).not.toBeNull();
    expect(layout.uTorsoCenter).toBeGreaterThanOrEqual(0.45);
    expect(layout.uTorsoCenter).toBeLessThanOrEqual(0.55);
    expect(layout.uTorsoR - layout.uTorsoL).toBeGreaterThanOrEqual(0.78);
  });

  test('createRealisticTopGeometry centers front chest UVs for sleeveless tank even with skewed/narrow layout', () => {
    const skewedLayout = {
      uTorsoL: 0.08,
      uTorsoR: 0.50,
      uTorsoCenter: 0.29,
      uTorsoHalf: 0.19,
      hasHangingSleeves: true,
      placketDetected: false,
    };
    const geo = createRealisticTopGeometry({
      isMale: true,
      hasSleeves: false,
      sleeveFactor: 0,
      topUvLayout: skewedLayout,
      garmentText: 'גופיית כתף רחבה כתום Tank Top',
      aspect: 0.80,
    });
    expect(geo).toBeInstanceOf(THREE.BufferGeometry);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    let centerU = null;
    let minFrontU = Infinity;
    let maxFrontU = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (z > 0.05 && y >= 1.15 && y <= 1.32) {
        const u = uv.getX(i);
        if (u < minFrontU) minFrontU = u;
        if (u > maxFrontU) maxFrontU = u;
        if (Math.abs(x) < 0.01) centerU = u;
      }
    }
    expect(centerU).not.toBeNull();
    expect(Math.abs(centerU - 0.50)).toBeLessThan(0.05);
    expect(minFrontU).toBeLessThanOrEqual(0.20);
    expect(maxFrontU).toBeGreaterThanOrEqual(0.80);
  });

  test('fitClosetGarmentToDefaultAvatar sizes Hebrew tank top snugly to torso (not inflated)', () => {
    const w = 120;
    const h = 150;
    const tankPixels = makeTankTopRgba(w, h, { withChestHole: true });

    // Lightweight RGBA canvas mock so jsdom executes the real photo-contour fitter path
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const pixelStore = new WeakMap();
    const ensureBuf = (c) => {
      const cw = Math.max(1, c.width | 0);
      const ch = Math.max(1, c.height | 0);
      let entry = pixelStore.get(c);
      if (!entry || entry.w !== cw || entry.h !== ch) {
        entry = { w: cw, h: ch, data: new Uint8ClampedArray(cw * ch * 4) };
        pixelStore.set(c, entry);
      }
      return entry;
    };
    const drawImageNearest = (dst, src, sx, sy, sw, sh, dx, dy, dw, dh) => {
      const sEntry = pixelStore.get(src);
      if (!sEntry) return;
      const dW = dst.w;
      const dH = dst.h;
      const ix0 = Math.max(0, Math.floor(dx));
      const iy0 = Math.max(0, Math.floor(dy));
      const ix1 = Math.min(dW - 1, Math.ceil(dx + dw));
      const iy1 = Math.min(dH - 1, Math.ceil(dy + dh));
      for (let y = iy0; y <= iy1; y++) {
        const v = (y - dy) / Math.max(1e-5, dh);
        const srcY = Math.max(0, Math.min(sEntry.h - 1, Math.floor(sy + v * sh)));
        for (let x = ix0; x <= ix1; x++) {
          const u = (x - dx) / Math.max(1e-5, dw);
          const srcX = Math.max(0, Math.min(sEntry.w - 1, Math.floor(sx + u * sw)));
          const sOff = (srcY * sEntry.w + srcX) * 4;
          const a = sEntry.data[sOff + 3];
          if (a === 0) continue;
          const dOff = (y * dW + x) * 4;
          dst.data[dOff] = sEntry.data[sOff];
          dst.data[dOff + 1] = sEntry.data[sOff + 1];
          dst.data[dOff + 2] = sEntry.data[sOff + 2];
          dst.data[dOff + 3] = a;
        }
      }
    };

    HTMLCanvasElement.prototype.getContext = function mockCtx() {
      const c = this;
      return {
        save() {},
        restore() {},
        beginPath() {},
        ellipse() {},
        fill() {},
        rect() {},
        clip() {},
        clearRect() {
          ensureBuf(c).data.fill(0);
        },
        drawImage(src, a, b, d, e, f, g, i, j) {
          const dst = ensureBuf(c);
          if (arguments.length === 3) {
            const sEntry = pixelStore.get(src);
            if (sEntry) drawImageNearest(dst, src, 0, 0, sEntry.w, sEntry.h, a, b, sEntry.w, sEntry.h);
          } else if (arguments.length === 5) {
            const sEntry = pixelStore.get(src);
            if (sEntry) drawImageNearest(dst, src, 0, 0, sEntry.w, sEntry.h, a, b, d, e);
          } else if (arguments.length === 9) {
            drawImageNearest(dst, src, a, b, d, e, f, g, i, j);
          }
        },
        getImageData(sx, sy, sw, sh) {
          const buf = ensureBuf(c);
          const out = new Uint8ClampedArray(sw * sh * 4);
          for (let y = 0; y < sh; y++) {
            const srcY = sy + y;
            if (srcY < 0 || srcY >= buf.h) continue;
            for (let x = 0; x < sw; x++) {
              const srcX = sx + x;
              if (srcX < 0 || srcX >= buf.w) continue;
              const sOff = (srcY * buf.w + srcX) * 4;
              const dOff = (y * sw + x) * 4;
              out[dOff] = buf.data[sOff];
              out[dOff + 1] = buf.data[sOff + 1];
              out[dOff + 2] = buf.data[sOff + 2];
              out[dOff + 3] = buf.data[sOff + 3];
            }
          }
          return { data: out, width: sw, height: sh };
        },
        putImageData(imgData, dx = 0, dy = 0) {
          const buf = ensureBuf(c);
          for (let y = 0; y < imgData.height; y++) {
            const dstY = dy + y;
            if (dstY < 0 || dstY >= buf.h) continue;
            for (let x = 0; x < imgData.width; x++) {
              const dstX = dx + x;
              if (dstX < 0 || dstX >= buf.w) continue;
              const sOff = (y * imgData.width + x) * 4;
              const dOff = (dstY * buf.w + dstX) * 4;
              buf.data[dOff] = imgData.data[sOff];
              buf.data[dOff + 1] = imgData.data[sOff + 1];
              buf.data[dOff + 2] = imgData.data[sOff + 2];
              buf.data[dOff + 3] = imgData.data[sOff + 3];
            }
          }
        },
      };
    };

    try {
      const imgCanvas = document.createElement('canvas');
      imgCanvas.width = w;
      imgCanvas.height = h;
      imgCanvas.naturalWidth = w;
      imgCanvas.naturalHeight = h;
      imgCanvas.currentSrc = 'mock://tank-top-backstage';
      ensureBuf(imgCanvas).data.set(tankPixels);

      const fitted = fitClosetGarmentToDefaultAvatar(hebrewTank, imgCanvas, 'top', 'male');
      expect(fitted).not.toBeNull();
      expect(fitted.avatarFit.fit_mode).toBe('photo_contour');
      expect(fitted.avatarFit.default_viewbox.width).toBeLessThanOrEqual(80);
      expect(fitted.avatarFit.default_viewbox.width).toBeGreaterThanOrEqual(35);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  test('straight tank top with mask-inferred aline profile does not flare into trapezoid skirting, while explicit a_line still flares', () => {
    const measureHalfWidth = (geo, yMin, yMax) => {
      const pos = geo.attributes.position;
      let maxAbsX = 0;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y >= yMin && y <= yMax) {
          const ax = Math.abs(pos.getX(i));
          if (ax > maxAbsX) maxAbsX = ax;
        }
      }
      return maxAbsX;
    };

    const straightGeo = createRealisticTopGeometry({
      isMale: true,
      hasSleeves: false,
      sleeveFactor: 0,
      garmentText: 'גופיית כתף רחבה כתום Tank Top',
      silhouetteProfile: { skirtShape: 'aline', hemToHip: 1.15 },
      aspect: 0.80,
    });
    const straightChestW = measureHalfWidth(straightGeo, 1.24, 1.36);
    const straightHemW = measureHalfWidth(straightGeo, 0.90, 1.00);
    expect(straightHemW).toBeLessThanOrEqual(straightChestW + 0.015);

    const flaredGeo = createRealisticTopGeometry({
      isMale: true,
      hasSleeves: false,
      sleeveFactor: 0,
      garmentText: 'גופיית כתף רחבה כתום Tank Top',
      silhouetteShape: 'a_line',
      aspect: 0.80,
    });
    const flaredHemW = measureHalfWidth(flaredGeo, 0.90, 1.00);
    expect(flaredHemW).toBeGreaterThan(straightHemW + 0.01);
  });

  test('buildSandbox3DOutfit preserves group_items, images, view_urls, garment_anatomy, and sub_category', () => {
    const listingWithGroup = {
      id: 'listing-tank-1',
      closet_item_id: 'f1e9cdb1-c9f9-4423-a017-23473a1f42b8',
      title: 'גופיית כתף רחבה כתום',
      category: 'Top',
      sub_category: 'Tank Top',
      image_url: 'https://cdn.example/front.png',
      images: ['https://cdn.example/front.png', 'https://cdn.example/back.png'],
      view_urls: ['https://cdn.example/back.png'],
      group_items: [
        { id: 'sibling-back', url: 'https://cdn.example/back.png', view_angle: 'back' },
      ],
      garment_anatomy: { sleeve_length: 'sleeveless', silhouette_shape: 'straight' },
    };

    const outfit = buildSandbox3DOutfit({
      source: 'sandbox',
      listingItem: listingWithGroup,
      manualSelectedPieces: [{ item: listingWithGroup, isListing: true }],
    });
    expect(outfit.garments).toHaveLength(1);
    const g = outfit.garments[0];
    expect(g.group_items).toEqual(listingWithGroup.group_items);
    expect(g.images).toEqual(listingWithGroup.images);
    expect(g.view_urls).toEqual(listingWithGroup.view_urls);
    expect(g.garment_anatomy).toEqual(listingWithGroup.garment_anatomy);
    expect(g.sub_category).toBe('Tank Top');
  });
});
