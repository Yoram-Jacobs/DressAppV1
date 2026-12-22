import * as THREE from 'three';
import {
  analyzeHeadwearContour,
  fitHeadwearForAvatar2D,
} from '../headwearFitter2D';
import { createRealisticHeadwearGeometry } from '../garmentBuilder3D';
import { createAnatomicalAccessoryGeometry } from '../anatomicalGarmentGeometry';
import {
  resolveBagSpec,
  extractBagPhotoLayout,
  createRealisticBagGeometry,
} from '../bagBuilder3D';
import {
  resolveBeltSpec,
  extractBeltPhotoLayout,
  createRealisticBeltGeometry,
} from '../beltBuilder3D';
import {
  resolveGloveSpec,
  extractGlovePhotoLayout,
  createRealisticGlovesGeometry,
} from '../gloveBuilder3D';
import { DEFAULT_TORSO_FEMALE, DEFAULT_TORSO_MALE } from '../garmentBuilder3D';

function getTorsoSlice(y, isMale) {
  const arr = isMale ? DEFAULT_TORSO_MALE : DEFAULT_TORSO_FEMALE;
  for (let i = 0; i < arr.length - 1; i++) {
    const a = arr[i];
    const b = arr[i + 1];
    if ((y <= a.y && y >= b.y) || (y >= a.y && y <= b.y)) {
      const t = (y - a.y) / (b.y - a.y || 1);
      return {
        rx: a.rx + (b.rx - a.rx) * t,
        cz: a.cz + (b.cz - a.cz) * t,
        rz: a.rz + (b.rz - a.rz) * t,
        rzFront: (a.rzFront || a.rz) + ((b.rzFront || b.rz) - (a.rzFront || a.rz)) * t,
        rzBack: (a.rzBack || a.rz) + ((b.rzBack || b.rz) - (a.rzBack || a.rz)) * t,
      };
    }
  }
  return arr[0];
}

function makeHatAlphaMask(w, h, crownW, crownBotFrac, brimW, brimTopFrac, brimBotFrac) {
  const alpha = new Uint8ClampedArray(w * h);
  const cx = w * 0.5;
  for (let y = 0; y < h; y++) {
    const f = y / Math.max(1, h - 1);
    let halfW = 0;
    if (f >= 0.08 && f <= crownBotFrac) {
      halfW = crownW * 0.5;
    } else if (f >= brimTopFrac && f <= brimBotFrac) {
      halfW = brimW * 0.5;
    }
    if (halfW > 0) {
      const x0 = Math.max(0, Math.floor(cx - halfW));
      const x1 = Math.min(w - 1, Math.ceil(cx + halfW));
      for (let x = x0; x <= x1; x++) alpha[y * w + x] = 255;
    }
  }
  return alpha;
}

function makeMockImageFromAlpha(alpha, w, h, src = 'mock://hat') {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = 80;
    rgba[i * 4 + 1] = 65;
    rgba[i * 4 + 2] = 55;
    rgba[i * 4 + 3] = alpha[i];
  }
  return {
    naturalWidth: w,
    naturalHeight: h,
    width: w,
    height: h,
    src,
    currentSrc: src,
    _rgba: rgba,
  };
}

function makeMockCanvasEnv(drawHook) {
  const origCreate = document.createElement.bind(document);
  document.createElement = (tag) => {
    if (tag !== 'canvas') return origCreate(tag);
    let cw = 1;
    let ch = 1;
    let buf = new Uint8ClampedArray(4);
    const ensureBuf = () => {
      if (buf.length !== cw * ch * 4) buf = new Uint8ClampedArray(cw * ch * 4);
    };
    const fakeCtx = {
      drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh) {
        ensureBuf();
        if (img && img._rgba) {
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          if (typeof dx === 'number') {
            for (let y = 0; y < Math.min(ch, Math.round(dh)); y++) {
              const syi = Math.min(ih - 1, Math.max(0, Math.round(sy + (y / Math.max(1, dh)) * sh)));
              for (let x = 0; x < Math.min(cw, Math.round(dw)); x++) {
                const sxi = Math.min(iw - 1, Math.max(0, Math.round(sx + (x / Math.max(1, dw)) * sw)));
                const si = (syi * iw + sxi) * 4;
                const di = ((Math.round(dy) + y) * cw + (Math.round(dx) + x)) * 4;
                if (di >= 0 && di + 3 < buf.length) {
                  buf[di] = img._rgba[si];
                  buf[di + 1] = img._rgba[si + 1];
                  buf[di + 2] = img._rgba[si + 2];
                  buf[di + 3] = img._rgba[si + 3];
                }
              }
            }
          } else {
            const tw = Math.min(cw, iw);
            const th = Math.min(ch, ih);
            for (let y = 0; y < th; y++) {
              for (let x = 0; x < tw; x++) {
                const si = (y * iw + x) * 4;
                const di = (y * cw + x) * 4;
                buf[di] = img._rgba[si];
                buf[di + 1] = img._rgba[si + 1];
                buf[di + 2] = img._rgba[si + 2];
                buf[di + 3] = img._rgba[si + 3];
              }
            }
          }
        }
        if (drawHook) drawHook(buf, cw, ch);
      },
      getImageData: () => {
        ensureBuf();
        return { data: new Uint8ClampedArray(buf) };
      },
      putImageData: (imgData) => {
        buf = new Uint8ClampedArray(imgData.data);
      },
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      fillRect: () => {},
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    };
    const canvas = {
      get width() { return cw; },
      set width(v) { cw = Math.max(1, Math.round(v)); ensureBuf(); },
      get height() { return ch; },
      set height(v) { ch = Math.max(1, Math.round(v)); ensureBuf(); },
      get _rgba() { ensureBuf(); return buf; },
      getContext: () => fakeCtx,
      toDataURL: () => 'data:image/png;base64,stub',
    };
    return canvas;
  };
  return () => {
    document.createElement = origCreate;
  };
}

describe('accessoryProportions2D3D', () => {
  const femaleAnatomy = {
    isMale: false,
    viewBoxHeight: 450,
    yHeadTop: 52,
    yChin: 99,
    X0: 100,
    wShoulders: 37.6,
    wWaist: 26,
    yWaist: 182,
    yHip: 226,
    wWristIn: 47.2,
    wWristOut: 56.0,
    yWrist: 231,
    yHandTip: 258,
  };

  test('2D headwear contour analysis & fitting differentiates wide-brim vs narrow hats, tall vs low beanies, and safely handles null image/anatomy', () => {
    // Acyclic null-anatomy fallback must never throw
    const fallbackNoAnat = fitHeadwearForAvatar2D({ title: 'Baseball Cap' }, null, null);
    expect(fallbackNoAnat.box.width).toBeGreaterThan(20);
    expect(fallbackNoAnat.meta.headW).toBeGreaterThan(20);

    // Contour analysis checks
    const narrowAlpha = makeHatAlphaMask(100, 100, 52, 0.65, 64, 0.65, 0.88);
    const wideAlpha = makeHatAlphaMask(140, 70, 44, 0.62, 132, 0.62, 0.88);
    const narrowContour = analyzeHeadwearContour(narrowAlpha, 100, 100, 'fedora');
    const wideContour = analyzeHeadwearContour(wideAlpha, 140, 70, 'fedora');
    expect(wideContour.brimToCrownRatio).toBeGreaterThan(narrowContour.brimToCrownRatio * 1.6);

    const lowBeanieAlpha = makeHatAlphaMask(100, 60, 64, 0.90, 64, 0.90, 0.95);
    const tallBeanieAlpha = makeHatAlphaMask(80, 110, 46, 0.90, 46, 0.90, 0.95);
    const lowBeanieContour = analyzeHeadwearContour(lowBeanieAlpha, 100, 60, 'beanie');
    const tallBeanieContour = analyzeHeadwearContour(tallBeanieAlpha, 80, 110, 'beanie');
    expect(tallBeanieContour.crownHeightToWidthRatio).toBeGreaterThan(lowBeanieContour.crownHeightToWidthRatio * 1.5);

    const restore = makeMockCanvasEnv();
    try {
      const narrowFit = fitHeadwearForAvatar2D(
        { title: 'Fedora Hat', image_url: 'mock://narrow_fedora.png' },
        makeMockImageFromAlpha(narrowAlpha, 100, 100, 'mock://narrow_fedora.png'),
        femaleAnatomy
      );
      const wideFit = fitHeadwearForAvatar2D(
        { title: 'Sun Hat', image_url: 'mock://wide_sunhat.png' },
        makeMockImageFromAlpha(wideAlpha, 140, 70, 'mock://wide_sunhat.png'),
        femaleAnatomy
      );
      const nullFallbackFit = fitHeadwearForAvatar2D(
        { title: 'Sun Hat', image_url: 'mock://fallback_sunhat.png' },
        null,
        femaleAnatomy
      );
      expect(wideFit.meta.effectiveWFactor).toBeGreaterThan(narrowFit.meta.effectiveWFactor);
      expect(wideFit.box.width).toBeGreaterThan(narrowFit.box.width);
      expect(wideFit.meta.brimToCrownRatio).toBeGreaterThan(nullFallbackFit.meta.brimToCrownRatio);

      // Tall beanie gets taller effectiveTopFrac & higher box height than low beanie while hugging skull width
      const lowBeanieFit = fitHeadwearForAvatar2D(
        { title: 'Beanie', image_url: 'mock://low_beanie.png' },
        makeMockImageFromAlpha(lowBeanieAlpha, 100, 60, 'mock://low_beanie.png'),
        femaleAnatomy
      );
      const tallBeanieFit = fitHeadwearForAvatar2D(
        { title: 'Beanie', image_url: 'mock://tall_beanie.png' },
        makeMockImageFromAlpha(tallBeanieAlpha, 80, 110, 'mock://tall_beanie.png'),
        femaleAnatomy
      );
      expect(tallBeanieFit.meta.effectiveTopFrac).toBeLessThan(lowBeanieFit.meta.effectiveTopFrac);
      expect(tallBeanieFit.box.height).toBeGreaterThan(lowBeanieFit.box.height);
      expect(lowBeanieFit.meta.effectiveWFactor).toBeLessThanOrEqual(1.22);
      expect(tallBeanieFit.meta.effectiveWFactor).toBeLessThanOrEqual(1.22);
    } finally {
      restore();
    }
  });

  test('3D headwear scales crown height and brim width from shellMask/aspect while preserving skull fit and deformWeight=0', () => {
    const nx = 32;
    const ny = 32;
    const buildMask = (midHalf, botHalf, topPad = 2) => {
      const runsByRow = [];
      for (let j = 0; j < ny; j++) {
        if (j < topPad || j > ny - 2) runsByRow.push([]);
        else if (j < Math.floor(ny * 0.62)) runsByRow.push([[16 - midHalf, 16 + midHalf]]);
        else runsByRow.push([[16 - botHalf, 16 + botHalf]]);
      }
      return { nx, ny, runsByRow };
    };

    const narrowFedora = createRealisticHeadwearGeometry({
      isMale: false,
      garmentText: 'Fedora Hat',
      shellMask: buildMask(9, 10, 2),
      aspect: 1.0,
    });
    const wideSunHat = createRealisticHeadwearGeometry({
      isMale: false,
      garmentText: 'Sun Hat',
      shellMask: buildMask(6, 15, 3),
      aspect: 1.55,
    });

    expect(wideSunHat.userData.brimRadiusScale).toBeGreaterThan(narrowFedora.userData.brimRadiusScale);
    const wideSpanX = wideSunHat.boundingBox.max.x - wideSunHat.boundingBox.min.x;
    const narrowSpanX = narrowFedora.boundingBox.max.x - narrowFedora.boundingBox.min.x;
    expect(wideSpanX).toBeGreaterThan(narrowSpanX * 1.15);

    const lowBeanie = createRealisticHeadwearGeometry({
      isMale: true,
      garmentText: 'Knit Beanie',
      shellMask: buildMask(12, 12, 8),
      aspect: 1.35,
    });
    const tallBeanie = createRealisticHeadwearGeometry({
      isMale: true,
      garmentText: 'Knit Beanie',
      shellMask: buildMask(9, 9, 1),
      aspect: 0.72,
    });
    expect(tallBeanie.userData.crownHeightScale).toBeGreaterThan(lowBeanie.userData.crownHeightScale);
    expect(tallBeanie.userData.yTop).toBeGreaterThan(lowBeanie.userData.yTop);

    // Every headwear vertex remains rigid (deformWeight = 0.0)
    for (const geo of [narrowFedora, wideSunHat, lowBeanie, tallBeanie]) {
      const dw = geo.attributes.deformWeight;
      for (let i = 0; i < dw.count; i++) {
        expect(dw.getX(i)).toBe(0.0);
      }
    }
  });

  test('3D glasses scale lens height from 1/aspect (clamped 0.014..0.028m halfH) while locking width and ear-temple endpoints', () => {
    for (const isMale of [false, true]) {
      const slim = createAnatomicalAccessoryGeometry('glasses', { isMale, aspect: 5.5 });
      const mid = createAnatomicalAccessoryGeometry('glasses', { isMale, aspect: 3.0 });
      const aviator = createAnatomicalAccessoryGeometry('glasses', { isMale, aspect: 1.8 });

      expect(slim.userData.frameHalfH).toBeCloseTo(0.014, 4);
      expect(mid.userData.frameHalfH).toBeGreaterThan(0.019);
      expect(mid.userData.frameHalfH).toBeLessThan(0.026);
      expect(aviator.userData.frameHalfH).toBeCloseTo(0.028, 4);

      // Lateral frame width stays strictly identical across lens heights
      expect(slim.userData.frameW).toBe(mid.userData.frameW);
      expect(mid.userData.frameW).toBe(aviator.userData.frameW);

      // Rear ear-temple tips stay locked at identical coordinates (resting on ears!)
      const minZ = (g) => {
        g.computeBoundingBox();
        return g.boundingBox.min.z;
      };
      const maxAbsX = (g) => {
        g.computeBoundingBox();
        return Math.max(Math.abs(g.boundingBox.min.x), Math.abs(g.boundingBox.max.x));
      };
      expect(Math.abs(minZ(slim) - minZ(aviator))).toBeLessThan(0.002);
      expect(Math.abs(maxAbsX(slim) - maxAbsX(aviator))).toBeLessThan(0.002);
    }
  });

  test('3D bag extractBagPhotoLayout separates thin top handles from dense body and sizes clutch smaller than tote', () => {
    const w = 60;
    const h = 60;
    const makeBagRgba = (fillFn) => {
      const rgba = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (fillFn(x, y)) {
            const i = (y * w + x) * 4;
            rgba[i] = 110;
            rgba[i + 1] = 80;
            rgba[i + 2] = 60;
            rgba[i + 3] = 255;
          }
        }
      }
      return rgba;
    };

    // Tote with thin split top handles (y=2..18) + large dense body (y=19..56, x=6..54)
    const toteRgba = makeBagRgba((x, y) => {
      if (y >= 2 && y <= 18) return (x >= 16 && x <= 19) || (x >= 41 && x <= 44);
      return y >= 19 && y <= 56 && x >= 6 && x <= 54;
    });
    // Small compact wide clutch (y=22..38, x=14..46)
    const clutchRgba = makeBagRgba((x, y) => y >= 22 && y <= 38 && x >= 14 && x <= 46);

    const toteLayout = extractBagPhotoLayout(toteRgba, w, h);
    const clutchLayout = extractBagPhotoLayout(clutchRgba, w, h);

    expect(toteLayout.bodyScale).toBeGreaterThan(clutchLayout.bodyScale);
    expect(clutchLayout.bodyAspect).toBeGreaterThan(toteLayout.bodyAspect);

    const toteGeo = createRealisticBagGeometry({
      isMale: false,
      spec: resolveBagSpec({ title: 'Tote Bag' }, toteLayout.bodyAspect),
      bagLayout: toteLayout,
      standalone: false,
    });
    const clutchGeo = createRealisticBagGeometry({
      isMale: false,
      spec: resolveBagSpec({ title: 'Clutch' }, clutchLayout.bodyAspect),
      bagLayout: clutchLayout,
      standalone: false,
    });
    expect(toteGeo.userData.bagWidth).toBeGreaterThan(clutchGeo.userData.bagWidth * 1.25);
    expect(toteGeo.userData.bagHeight).toBeGreaterThan(clutchGeo.userData.bagHeight * 1.8);

    // Fallback bag in anatomicalGarmentGeometry also scales proportionally
    const fallbackClutch = createAnatomicalAccessoryGeometry('bag', {
      isMale: false,
      garmentText: 'Evening Clutch',
      bagLayout: clutchLayout,
    });
    const fallbackTote = createAnatomicalAccessoryGeometry('bag', {
      isMale: false,
      garmentText: 'Beach Tote Bag',
      bagLayout: toteLayout,
    });
    expect(fallbackTote.userData.bagHalfH).toBeGreaterThan(fallbackClutch.userData.bagHalfH * 1.5);
  });

  test('3D belt measures strap ratio continuously when no slim/wide keyword overrides it', () => {
    const makeFlatBeltRgba = (w, h, thicknessPx) => {
      const rgba = new Uint8ClampedArray(w * h * 4);
      const y0 = Math.floor((h - thicknessPx) * 0.5);
      const y1 = y0 + thicknessPx - 1;
      for (let y = y0; y <= y1; y++) {
        for (let x = 8; x < w - 8; x++) {
          const i = (y * w + x) * 4;
          rgba[i] = 35;
          rgba[i + 1] = 28;
          rgba[i + 2] = 24;
          rgba[i + 3] = 255;
        }
      }
      return rgba;
    };

    const thinLayout = extractBeltPhotoLayout(makeFlatBeltRgba(200, 40, 4), 200, 40, '#231c18', 'Leather Belt');
    const thickLayout = extractBeltPhotoLayout(makeFlatBeltRgba(200, 40, 18), 200, 40, '#231c18', 'Leather Belt');
    expect(thickLayout.measuredStrapRatio).toBeGreaterThan(thinLayout.measuredStrapRatio * 3);

    const thinGeo = createRealisticBeltGeometry({
      isMale: false,
      getTorsoSlice,
      garmentText: 'Leather Belt',
      beltSpec: resolveBeltSpec(null, 'Leather Belt'),
      beltLayout: thinLayout,
    });
    const thickGeo = createRealisticBeltGeometry({
      isMale: false,
      getTorsoSlice,
      garmentText: 'Leather Belt',
      beltSpec: resolveBeltSpec(null, 'Leather Belt'),
      beltLayout: thickLayout,
    });
    expect(thinGeo.userData.beltHalfH).toBeGreaterThanOrEqual(0.011);
    expect(thickGeo.userData.beltHalfH).toBeLessThanOrEqual(0.027);
    expect(thickGeo.userData.beltHalfH).toBeGreaterThan(thinGeo.userData.beltHalfH * 1.6);

    // Explicit slim/wide keyword still overrides photo ratio
    const slimOverride = resolveBeltSpec(null, 'Slim Leather Belt', thickLayout);
    expect(slimOverride.halfH).toBeCloseTo(0.013, 4);
    const wideOverride = resolveBeltSpec(null, 'Wide Corset Belt', thinLayout);
    expect(wideOverride.halfH).toBeCloseTo(0.023, 4);
  });

  test('3D gloves scale cuffLengthM continuously (0.035..0.24m) from box aspect (h / palmW)', () => {
    const makeSingleGloveRgba = (w, h, palmHalfW, totalHFrac) => {
      const rgba = new Uint8ClampedArray(w * h * 4);
      const cx = Math.floor(w * 0.5);
      const topR = Math.floor(h * (1 - totalHFrac) * 0.5);
      const botR = topR + Math.floor(h * totalHFrac);
      for (let y = topR; y < Math.min(h, botR); y++) {
        for (let x = cx - palmHalfW; x <= cx + palmHalfW; x++) {
          const i = (y * w + x) * 4;
          rgba[i] = 45;
          rgba[i + 1] = 48;
          rgba[i + 2] = 56;
          rgba[i + 3] = 255;
        }
      }
      return rgba;
    };

    const wristLayout = extractGlovePhotoLayout(makeSingleGloveRgba(100, 120, 26, 0.78), 100, 120);
    const gauntletLayout = extractGlovePhotoLayout(makeSingleGloveRgba(100, 180, 22, 0.85), 100, 180);
    const operaLayout = extractGlovePhotoLayout(makeSingleGloveRgba(100, 280, 20, 0.92), 100, 280);

    expect(gauntletLayout.boxAspect).toBeGreaterThan(wristLayout.boxAspect);
    expect(operaLayout.boxAspect).toBeGreaterThan(gauntletLayout.boxAspect);

    const wristSpec = resolveGloveSpec({ title: 'Gloves' }, wristLayout);
    const gauntletSpec = resolveGloveSpec({ title: 'Gloves' }, gauntletLayout);
    const operaSpec = resolveGloveSpec({ title: 'Gloves' }, operaLayout);

    expect(wristSpec.cuffLengthM).toBeGreaterThanOrEqual(0.035);
    expect(gauntletSpec.cuffLengthM).toBeGreaterThan(wristSpec.cuffLengthM + 0.04);
    expect(operaSpec.cuffLengthM).toBeGreaterThan(gauntletSpec.cuffLengthM + 0.04);
    expect(operaSpec.cuffLengthM).toBeLessThanOrEqual(0.24);

    const wristGeo = createRealisticGlovesGeometry({ isMale: false, layout: wristLayout, garment: { title: 'Gloves' } });
    const operaGeo = createRealisticGlovesGeometry({ isMale: false, layout: operaLayout, garment: { title: 'Gloves' } });
    expect(operaGeo.userData.gloveCuffLengthM).toBeGreaterThan(wristGeo.userData.gloveCuffLengthM + 0.10);
    expect(operaGeo.userData.gloveCuffTopY).toBeGreaterThan(wristGeo.userData.gloveCuffTopY + 0.10);
  });
});
