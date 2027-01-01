import {
  canonicalSubCategoryKey,
  canonicalCategoryForSubCategory,
  labelForSubCategory,
} from '@dressapp/api-client';
import { resolveStageGarmentSlot } from '../garmentStageNormalizer';
import {
  FITTED_AVATAR_SLOTS,
  getTopTopography,
  getBottomTopography,
} from '../avatarViewer2DMath';
import {
  getGarmentAnatomicalEnvelope,
  estimateTargetSleeveArmFrac,
  fitClosetGarmentToDefaultAvatar,
} from '../closetGarmentFitter';
import { classifyHeadwear2D } from '../headwearFitter2D';
import {
  createRealisticGarterGeometry,
  createRealisticSocksGeometry,
  createRealisticTopGeometry,
  createRealisticBottomGeometry,
  createRealisticHeadwearGeometry,
} from '../garmentBuilder3D';
import { getDefaultAvatarAnatomy } from '../../components/DynamicAvatar';

describe("Missing women's apparel: taxonomy, 2D routing & 3D rendering", () => {
  test('taxonomy classifies intimates, garters, legwear, bottoms, footwear & women hats distinctly', () => {
    expect(canonicalSubCategoryKey('Bralette')).toBe('bralettes');
    expect(canonicalSubCategoryKey('Crop Top')).toBe('crop_tops');
    expect(canonicalSubCategoryKey('Corset')).toBe('corsets_and_bustiers');
    expect(canonicalSubCategoryKey('Camisole')).toBe('camisoles');
    expect(canonicalSubCategoryKey('Tube Top')).toBe('tube_tops');
    expect(canonicalSubCategoryKey('Bodysuit')).toBe('bodysuits');
    expect(canonicalSubCategoryKey('Garter Belt')).toBe('garter_belts');
    expect(canonicalSubCategoryKey('Thigh Garter')).toBe('garter_belts');
    expect(canonicalSubCategoryKey('Stockings')).toBe('stockings');
    expect(canonicalSubCategoryKey('Fishnet Tights')).toBe('fishnet_tights');
    expect(canonicalSubCategoryKey('Leg Warmers')).toBe('leg_warmers');
    expect(canonicalSubCategoryKey('Skort')).toBe('skorts');
    expect(canonicalSubCategoryKey('Culottes')).toBe('culottes');
    expect(canonicalSubCategoryKey('Palazzo Pants')).toBe('palazzo_pants');
    expect(canonicalSubCategoryKey('Biker Shorts')).toBe('biker_shorts');
    expect(canonicalSubCategoryKey('Fascinator')).toBe('fascinators');
    expect(canonicalSubCategoryKey('Pillbox Hat')).toBe('pillbox_hats');
    expect(canonicalSubCategoryKey('Cloche Hat')).toBe('cloche_hats');
    expect(canonicalSubCategoryKey('Boater Hat')).toBe('boater_hats');
    expect(canonicalSubCategoryKey('Sun Hat')).toBe('sun_hats');
    expect(canonicalSubCategoryKey('Sun Visor')).toBe('visors');
    expect(canonicalSubCategoryKey('Bucket Hat')).toBe('bucket_hats');
    expect(canonicalSubCategoryKey('Ballet Flats')).toBe('ballet_flats');
    expect(canonicalSubCategoryKey('Mary Janes')).toBe('mary_janes');
    expect(canonicalSubCategoryKey('Mules')).toBe('mules');
    expect(canonicalSubCategoryKey('Slingbacks')).toBe('slingbacks');
    expect(canonicalSubCategoryKey('Wedges')).toBe('wedges');
    expect(canonicalSubCategoryKey('Espadrilles')).toBe('espadrilles');

    expect(canonicalCategoryForSubCategory('Bralette')).toBe('Base Layer');
    expect(canonicalCategoryForSubCategory('Crop Top')).toBe('Base Layer');
    expect(canonicalCategoryForSubCategory('Garter Belt')).toBe('Accessories');
    expect(canonicalCategoryForSubCategory('Lingerie')).toBe('Underwear');
    expect(canonicalCategoryForSubCategory('Skort')).toBe('Bottom');
    expect(canonicalCategoryForSubCategory('Fascinator')).toBe('Accessories');
    expect(canonicalCategoryForSubCategory('Ballet Flats')).toBe('Footwear');

    const mockT = (k, opts) => opts?.defaultValue || k;
    expect(labelForSubCategory('garter_belts', mockT)).toBe('Garter Belts');
    expect(labelForSubCategory('fascinators', mockT)).toBe('Fascinators');
    expect(labelForSubCategory('bralettes', mockT)).toBe('Bralettes');
  });

  test('2D stage routing distinguishes garter belts, legwear & women hats without collisions', () => {
    expect(FITTED_AVATAR_SLOTS.has('garter')).toBe(true);
    expect(FITTED_AVATAR_SLOTS.has('socks')).toBe(true);

    expect(resolveStageGarmentSlot('accessory', { name: 'Black Lace Garter Belt', category: 'Accessories' })).toBe('garter');
    expect(resolveStageGarmentSlot('belt', { name: 'Bridal Garter Belt', category: 'Accessories' })).toBe('garter');
    expect(resolveStageGarmentSlot('accessory', { name: 'Sheer Thigh-High Stockings', category: 'Accessories' })).toBe('socks');
    expect(resolveStageGarmentSlot('accessory', { name: 'Ribbed Leg Warmers', category: 'Accessories' })).toBe('socks');
    expect(resolveStageGarmentSlot('accessory', { name: 'Feather Fascinator', category: 'Accessories' })).toBe('headwear');
    expect(resolveStageGarmentSlot('accessory', { name: '1920s Cloche Hat', category: 'Accessories' })).toBe('headwear');
    expect(resolveStageGarmentSlot('accessory', { name: 'Wool Pillbox Hat', category: 'Accessories' })).toBe('headwear');
    expect(resolveStageGarmentSlot('accessory', { name: 'Floppy Straw Sun Hat', category: 'Accessories' })).toBe('headwear');

    expect(getTopTopography({ name: 'Lace Bralette' }).classes).toContain('h-[18%]');
    expect(getBottomTopography({ name: 'Pleated Skort' }).classes).toContain('h-[20%]');
    expect(getBottomTopography({ name: 'Wide Palazzo Pants' }).classes).toContain('h-[55%]');
  });

  test('2D anatomical envelopes cover bralette, crop top, garter belt, thigh garter, stockings & leg warmers', () => {
    const g = getDefaultAvatarAnatomy('female');

    const braletteEnv = getGarmentAnatomicalEnvelope({ title: 'Black Lace Bralette' }, 'top', 'female');
    const cropEnv = getGarmentAnatomicalEnvelope({ title: 'White Crop Top' }, 'top', 'female');
    const garterBeltEnv = getGarmentAnatomicalEnvelope({ title: 'Black Garter Belt' }, 'garter', 'female');
    const thighGarterEnv = getGarmentAnatomicalEnvelope({ title: 'Bridal Thigh Garter' }, 'garter', 'female');
    const stockingsEnv = getGarmentAnatomicalEnvelope({ title: 'Sheer Stockings' }, 'socks', 'female');
    const warmersEnv = getGarmentAnatomicalEnvelope({ title: 'Knit Leg Warmers' }, 'socks', 'female');

    expect(braletteEnv.yBot0).toBeLessThan(cropEnv.yBot0);
    expect(cropEnv.yBot0).toBeLessThan(g.yWaist);
    // Strapped bralette sits flush on the avatar's shoulder crest (factoring in 3D shoulder depth)
    expect(braletteEnv.yTop0).toBeLessThan(g.yShoulders - 10.5);
    expect(braletteEnv.yTop0).toBeGreaterThan(g.yChin);
    // Strapless bralette remains anchored lower at the bust line
    const straplessBraletteEnv = getGarmentAnatomicalEnvelope({ title: 'Strapless Lace Bralette' }, 'top', 'female');
    expect(straplessBraletteEnv.yTop0).toBeGreaterThan(g.yShoulders + 15);
    expect(estimateTargetSleeveArmFrac({ title: 'White Ribbed V-Neck Bralette' })).toBe(0);
    expect(estimateTargetSleeveArmFrac({ title: 'Black Sports Bra' })).toBe(0);
    expect(estimateTargetSleeveArmFrac({ title: 'ברלט תחרה לבן' })).toBe(0);
    expect(garterBeltEnv.yTop0).toBeLessThan(thighGarterEnv.yTop0);
    expect(stockingsEnv.yTop0).toBeLessThan(warmersEnv.yTop0);
    expect(warmersEnv.yBot0).toBeLessThan(stockingsEnv.yBot0);
  });

  test('2D photo fitter anchors strapped V-neck bralette directly on female shoulders, covers bust width, and removes inner back/tag', () => {
    const W = 120;
    const H = 114;
    const pixels = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      const ny = y / H;
      for (let x = 0; x < W; x++) {
        const nx = x / W;
        const dx = Math.abs(nx - 0.5);
        // Outer bralette silhouette: two straps at top [0.10..0.22] & [0.78..0.90], bust cups [0.02..0.98], underbust [0.06..0.94]
        let opaque = false;
        let rgb = [242, 239, 232];
        if (ny < 0.16) {
          if ((nx >= 0.10 && nx <= 0.22) || (nx >= 0.78 && nx <= 0.90)) opaque = true;
        } else if (ny <= 0.98) {
          const outerHalf = ny < 0.48 ? 0.42 : (ny < 0.74 ? 0.48 : 0.44);
          if (dx <= outerHalf) {
            opaque = true;
            // Inside front V-neck: subtle shadowed inner back + vertical brand tag + side racerback holes
            const vHalf = ny < 0.68 ? 0.30 * (1 - ny / 0.68) : 0;
            if (dx < vHalf) {
              if (ny >= 0.18 && ny <= 0.34 && dx <= 0.02) {
                rgb = [196, 190, 180]; // inner vertical tag
              } else if (ny >= 0.20 && ny <= 0.44 && dx > vHalf * 0.48 && dx < vHalf * 0.92) {
                opaque = false; // racerback armhole transparent cutout
              } else {
                rgb = [232, 229, 222]; // off-white inner racerback panel
              }
            } else if (Math.abs(dx - vHalf) <= 0.02 && ny < 0.68) {
              rgb = [212, 208, 198]; // V-neck wrap fold seam
            }
          }
        }
        if (opaque) {
          const o = (y * W + x) * 4;
          pixels[o] = rgb[0];
          pixels[o + 1] = rgb[1];
          pixels[o + 2] = rgb[2];
          pixels[o + 3] = 255;
        }
      }
    }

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
      const ix0 = Math.max(0, Math.floor(dx));
      const iy0 = Math.max(0, Math.floor(dy));
      const ix1 = Math.min(dst.w - 1, Math.ceil(dx + dw));
      const iy1 = Math.min(dst.h - 1, Math.ceil(dy + dh));
      for (let y = iy0; y <= iy1; y++) {
        const v = (y - dy) / Math.max(1e-5, dh);
        const srcY = Math.max(0, Math.min(sEntry.h - 1, Math.floor(sy + v * sh)));
        for (let x = ix0; x <= ix1; x++) {
          const u = (x - dx) / Math.max(1e-5, dw);
          const srcX = Math.max(0, Math.min(sEntry.w - 1, Math.floor(sx + u * sw)));
          const sOff = (srcY * sEntry.w + srcX) * 4;
          const a = sEntry.data[sOff + 3];
          if (a === 0) continue;
          const dOff = (y * dst.w + x) * 4;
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
        drawImage(src, ...args) {
          const dst = ensureBuf(c);
          if (src && src._mockRgba) {
            pixelStore.set(src, { w: src.width, h: src.height, data: src._mockRgba });
          }
          if (args.length === 2) {
            drawImageNearest(dst, src, 0, 0, src.width, src.height, args[0], args[1], src.width, src.height);
          } else if (args.length === 4) {
            drawImageNearest(dst, src, 0, 0, src.width, src.height, args[0], args[1], args[2], args[3]);
          } else if (args.length === 8) {
            drawImageNearest(dst, src, args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7]);
          }
        },
        getImageData(x, y, sw, sh) {
          const entry = ensureBuf(c);
          const out = new Uint8ClampedArray(sw * sh * 4);
          for (let ry = 0; ry < sh; ry++) {
            const sy = y + ry;
            if (sy < 0 || sy >= entry.h) continue;
            for (let rx = 0; rx < sw; rx++) {
              const sx = x + rx;
              if (sx < 0 || sx >= entry.w) continue;
              const so = (sy * entry.w + sx) * 4;
              const doff = (ry * sw + rx) * 4;
              out[doff] = entry.data[so];
              out[doff + 1] = entry.data[so + 1];
              out[doff + 2] = entry.data[so + 2];
              out[doff + 3] = entry.data[so + 3];
            }
          }
          return { data: out, width: sw, height: sh };
        },
        putImageData(imgData, dx = 0, dy = 0) {
          const entry = ensureBuf(c);
          for (let ry = 0; ry < imgData.height; ry++) {
            const ty = dy + ry;
            if (ty < 0 || ty >= entry.h) continue;
            for (let rx = 0; rx < imgData.width; rx++) {
              const tx = dx + rx;
              if (tx < 0 || tx >= entry.w) continue;
              const so = (ry * imgData.width + rx) * 4;
              const doff = (ty * entry.w + tx) * 4;
              entry.data[doff] = imgData.data[so];
              entry.data[doff + 1] = imgData.data[so + 1];
              entry.data[doff + 2] = imgData.data[so + 2];
              entry.data[doff + 3] = imgData.data[so + 3];
            }
          }
        },
      };
    };

    try {
      const mockImg = { width: W, height: H, naturalWidth: W, naturalHeight: H, _mockRgba: pixels, src: 'mock://white-bralette.png' };
      const garment = {
        id: 'bralette-white-ribbed-2d',
        title: 'White Ribbed V-Neck Bralette',
        caption: 'A white ribbed bralette featuring a V-neckline and wide racerback straps.',
        sub_category: 'Bralettes',
        category: 'Base Layer',
        color: 'White',
      };
      const fitted = fitClosetGarmentToDefaultAvatar(garment, mockImg, 'top', 'female');
      expect(fitted).not.toBeNull();
      expect(fitted.avatarFit.fit_mode).toBe('photo_contour');
      const vb = fitted.avatarFit.default_viewbox;
      // Straps sit directly on top of female shoulder crest (~107.1 SVG units), factoring in 3D shoulder depth
      expect(vb.y).toBeGreaterThanOrEqual(105.0);
      expect(vb.y).toBeLessThanOrEqual(110.5);
      // Hem sits cleanly right at underbust (~162..165.5 SVG units), raised to match 3D Try-On pose
      expect(vb.y + vb.height).toBeGreaterThanOrEqual(161.0);
      expect(vb.y + vb.height).toBeLessThanOrEqual(166.5);
      // Width comfortably covers the female avatar's bust/bandeau bra (~56.4 SVG units wide)
      expect(vb.width).toBeGreaterThanOrEqual(59.0);
      expect(vb.width).toBeLessThanOrEqual(70.0);

      // Center of the V-neck (inner back + tag region) must be transparent so avatar skin shows through
      const outBuf = pixelStore.get(fitted.imageSource);
      expect(outBuf).toBeDefined();
      const midX = Math.floor(outBuf.w * 0.5);
      const upperCenterY = Math.floor(outBuf.h * 0.34);
      expect(outBuf.data[(upperCenterY * outBuf.w + midX) * 4 + 3]).toBe(0);
      // Outer left & right shoulder straps at top and lower underbust band must remain opaque
      const strapY = Math.floor(outBuf.h * 0.10);
      expect(outBuf.data[(strapY * outBuf.w + Math.floor(outBuf.w * 0.16)) * 4 + 3]).toBeGreaterThan(200);
      expect(outBuf.data[(strapY * outBuf.w + Math.floor(outBuf.w * 0.84)) * 4 + 3]).toBeGreaterThan(200);
      const bandY = Math.floor(outBuf.h * 0.86);
      expect(outBuf.data[(bandY * outBuf.w + midX) * 4 + 3]).toBeGreaterThan(200);
      // Shoulder-slope conformance: inner strap edge rises slightly higher than outer strap edge
      const findTopY = (px) => {
        for (let y = 0; y < outBuf.h; y++) {
          if (outBuf.data[(y * outBuf.w + px) * 4 + 3] > 120) return y;
        }
        return outBuf.h;
      };
      const innerLeftStrapTopY = findTopY(Math.floor(outBuf.w * 0.18));
      const outerLeftStrapTopY = findTopY(Math.floor(outBuf.w * 0.12));
      expect(innerLeftStrapTopY).toBeLessThanOrEqual(outerLeftStrapTopY);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  test('classifyHeadwear2D accurately separates all 7 women hat styles', () => {
    expect(classifyHeadwear2D('Burgundy Feather Fascinator')).toBe('fascinator');
    expect(classifyHeadwear2D('Black Wool Pillbox Hat')).toBe('pillbox');
    expect(classifyHeadwear2D('1920s Felt Cloche Hat')).toBe('cloche');
    expect(classifyHeadwear2D('Straw Boater Hat')).toBe('boater');
    expect(classifyHeadwear2D('Floppy Wide-Brim Sun Hat')).toBe('sun_hat');
    expect(classifyHeadwear2D('White Tennis Sun Visor')).toBe('visor');
    expect(classifyHeadwear2D('Canvas Bucket Hat')).toBe('bucket');
  });

  test('3D createRealisticGarterGeometry & createRealisticSocksGeometry build distinct valid meshes', () => {
    const garterBelt = createRealisticGarterGeometry({
      isMale: false,
      garmentText: 'Black Lace Garter Belt with 4 straps',
    });
    expect(garterBelt.userData.archetype).toBe('garter_belt');
    expect(garterBelt.attributes.position.count).toBeGreaterThan(200);
    expect(garterBelt.boundingBox.max.y).toBeGreaterThan(0.98);
    expect(garterBelt.boundingBox.min.y).toBeLessThan(0.75);

    const thighGarter = createRealisticGarterGeometry({
      isMale: false,
      garmentText: 'White Bridal Thigh Garter',
    });
    expect(thighGarter.userData.archetype).toBe('thigh_garter');
    expect(thighGarter.boundingBox.max.y).toBeLessThan(0.76);
    expect(thighGarter.boundingBox.min.y).toBeGreaterThan(0.65);

    const stockings = createRealisticSocksGeometry({
      isMale: false,
      subtype: 'stockings',
      garmentText: 'Black Thigh-High Stockings',
    });
    const legWarmers = createRealisticSocksGeometry({
      isMale: false,
      subtype: 'leg_warmers',
      garmentText: 'Ribbed Knit Leg Warmers',
    });
    expect(stockings.userData.subtype).toBe('stockings');
    expect(stockings.boundingBox.max.y).toBeGreaterThan(0.68);
    expect(legWarmers.userData.subtype).toBe('leg_warmers');
    expect(legWarmers.boundingBox.min.y).toBeGreaterThan(0.06); // open-foot tube!
  });

  test('3D tops & bottoms build cropped bralette/crop top and wide palazzo/culottes', () => {
    const bralette = createRealisticTopGeometry({
      isMale: false,
      garmentText: 'Black Lace Bralette',
      hasSleeves: false,
      sleeveFactor: 0,
    });
    const cropTop = createRealisticTopGeometry({
      isMale: false,
      garmentText: 'White Cotton Crop Top',
    });
    const tee = createRealisticTopGeometry({
      isMale: false,
      garmentText: 'Classic T-Shirt',
    });
    expect(bralette.userData.yBottom).toBeGreaterThan(cropTop.userData.yBottom);
    expect(cropTop.userData.yBottom).toBeGreaterThan(tee.userData.yBottom);

    const palazzo = createRealisticBottomGeometry({
      isMale: false,
      isSkirt: false,
      garmentText: 'Wide Palazzo Pants',
      yHem: 0.08,
    });
    const biker = createRealisticBottomGeometry({
      isMale: false,
      isSkirt: false,
      isShorts: true,
      garmentText: 'Black Biker Shorts',
      yHem: 0.62,
    });
    expect(palazzo.userData.silhouetteShape).toBe('wide');
    expect(biker.userData.silhouetteShape).toBe('slim');
  });

  test('3D createRealisticHeadwearGeometry builds distinct geometry for all 7 women hat styles', () => {
    const sunHat = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Floppy Wide-Brim Straw Sun Hat' });
    const pillbox = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Red Wool Pillbox Hat' });
    const fascinator = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Burgundy Feather Fascinator' });
    const cloche = createRealisticHeadwearGeometry({ isMale: false, garmentText: '1920s Felt Cloche Hat' });
    const boater = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Classic Straw Boater Hat' });
    const visor = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'White Tennis Sun Visor' });
    const bucket = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Cotton Bucket Hat' });

    expect(sunHat.userData.hatKind).toBe('sun_hat');
    expect(pillbox.userData.hatKind).toBe('pillbox');
    expect(fascinator.userData.hatKind).toBe('fascinator');
    expect(cloche.userData.hatKind).toBe('cloche');
    expect(boater.userData.hatKind).toBe('boater');
    expect(visor.userData.hatKind).toBe('visor');
    expect(bucket.userData.hatKind).toBe('bucket');

    const width = (geo) => geo.boundingBox.max.x - geo.boundingBox.min.x;
    expect(width(sunHat)).toBeGreaterThan(width(boater));
    expect(width(boater)).toBeGreaterThan(width(bucket));
    expect(width(bucket)).toBeGreaterThan(width(pillbox));
    // Fascinator perches asymmetrically on the right crown (+X)
    expect(fascinator.boundingBox.max.x).toBeGreaterThan(Math.abs(fascinator.boundingBox.min.x));
    // Open-top visor is low-height (no crown dome covering hair)
    expect(visor.boundingBox.max.y - visor.boundingBox.min.y).toBeLessThan(0.08);
  });
});
