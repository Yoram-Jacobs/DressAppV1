import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  buildUnicodeTermRegex,
  hasUnicodeTerm,
  unicodeBoundaryRegex,
} from '../unicodeMatch';
import {
  detectNecklineStyleFromText,
  isCollaredShirtText,
  isNonCollaredTopText,
} from '../necklineClassifier';
import {
  COLLAR_LAPEL_KINDS,
  COLLAR_LAPEL_CACHE_KEY,
  resolveCollarLapelShaderConfig,
  patchCollarLapelShaderSource,
  attachCollarLapelShader,
  updateCollarLapelUniforms,
} from '../collarLapelShader';
import {
  HEM_LANDMARKS,
  resolveGarmentLength,
  resolveHemLandmarkY,
  extractApparelSilhouetteProfile,
  createRealisticDressGeometry,
  createRealisticBottomGeometry,
  createRealisticTopGeometry,
  createRealisticHeadwearGeometry,
  resolveSleeveVSpan,
  sampleOpaqueUSpan,
  sampleAnatomicalNeckRing,
  resolveCollarPreset,
  DEFAULT_TORSO_FEMALE,
} from '../garmentBuilder3D';
import {
  buildAvatarMorphField,
  applyAvatarMorphsToGeometry,
} from '../avatarMorphField';
import { resolveBottomLength } from '../garmentSilhouette';
import { resolveGarmentMetadataText } from '../garmentClassifier';
import {
  MODERN_UNDERWEAR_CACHE_KEY,
  patchModernUnderwearShaderSource,
} from '../avatarUnderwearShader';
import { retractCoveredAvatarSkin } from '../avatarAnatomyMath';

function makeSyntheticMask({ nx = 40, ny = 80, runsAtFrac }) {
  const runsByRow = [];
  for (let j = 0; j <= ny; j++) {
    const frac = j / ny;
    runsByRow.push(runsAtFrac(frac, nx));
  }
  return { runsByRow, nx, ny };
}

function measureWidthAtYBand(geo, yCenter, halfBand = 0.04) {
  const pos = geo.attributes.position;
  let minX = Infinity;
  let maxX = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (Math.abs(y - yCenter) <= halfBand) {
      const x = pos.getX(i);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
  }
  return maxX - minX;
}

describe('Unicode Word Boundaries Across All 13 Languages', () => {
  test('matches non-ASCII, Hebrew, Arabic, Cyrillic, CJK, Hangul, and accented Latin boundaries accurately', () => {
    const skirtCases = [
      { lang: 'en', text: 'Burgundy Pencil Maxi Skirt', exp: 'maxi_skirt' },
      { lang: 'he', text: 'חצאית מקסי קטיפה בורדו', exp: 'maxi_skirt' },
      { lang: 'he_mini', text: 'חצאית מיני גינס קצרה', exp: 'mini_skirt' },
      { lang: 'ar', text: 'تنورة ماكسي مخملية طويلة', exp: 'maxi_skirt' },
      { lang: 'es', text: 'Falda larga lápiz de terciopelo', exp: 'maxi_skirt' },
      { lang: 'fr', text: 'Jupe longue droite noire', exp: 'maxi_skirt' },
      { lang: 'de', text: 'Langer Maxirock aus Samt', exp: 'maxi_skirt' },
      { lang: 'it', text: 'Gonna lunga a tubino', exp: 'maxi_skirt' },
      { lang: 'pt', text: 'Saia longa justa preta', exp: 'maxi_skirt' },
      { lang: 'nl', text: 'Lange kokerrok bordeaux', exp: 'maxi_skirt' },
      { lang: 'ru', text: 'Юбка макси карандаш бордовая', exp: 'maxi_skirt' },
      { lang: 'zh', text: '黑色铅笔长裙半身裙', exp: 'maxi_skirt' },
      { lang: 'ja', text: 'ロングペンシルスカート', exp: 'maxi_skirt' },
      { lang: 'ko', text: '버건디 롱스커트 펜슬', exp: 'maxi_skirt' },
    ];

    for (const c of skirtCases) {
      const res = resolveBottomLength({ garmentText: c.text, isSkirt: true, isMale: false });
      expect({ lang: c.lang, lengthType: res.lengthType }).toEqual({ lang: c.lang, lengthType: c.exp });
    }
  });

  test('unicodeMatch avoids partial false positives while supporting accented & CJK tokens', () => {
    const re = buildUnicodeTermRegex(['mini', 'jupe', 'עיפרון', '铅笔裙']);
    expect(hasUnicodeTerm('minimalist sweater', re)).toBe(false);
    expect(hasUnicodeTerm('mini-dress', re)).toBe(true);
    expect(hasUnicodeTerm('שמלת עיפרון שחורה', re)).toBe(true);
    expect(hasUnicodeTerm('黑色铅笔裙修身', re)).toBe(true);
    expect(unicodeBoundaryRegex('cinturón|décolleté').test('vestido décolleté negro')).toBe(true);
  });
});

describe('Parametric Photo-Silhouette Dress & Bottom 3D Builders', () => {
  test('deskewed pencil maxi skirt photo keeps narrow column cut & ankle length even when tilted', () => {
    // Tilted pencil skirt spanning 92% height, narrow ~35% width drifting diagonally by 14%
    const tiltedPencilMask = makeSyntheticMask({
      nx: 40,
      ny: 80,
      runsAtFrac: (f, nx) => {
        if (f < 0.04 || f > 0.96) return [];
        const cx = nx * (0.42 + f * 0.16);
        const hw = nx * (0.165 + f * 0.01);
        return [[cx - hw, cx + hw]];
      },
    });

    const profile = extractApparelSilhouetteProfile({
      shellMask: tiltedPencilMask,
      aspect: 0.72,
      rawSlot: 'bottom',
      isSkirt: true,
      garmentText: 'חצאית מקסי קטיפה בורדו',
    });

    expect(profile).not.toBeNull();
    expect(profile.cosTilt).toBeLessThan(1.0);
    expect(profile.skirtShape).toBe('pencil');

    // Unlabeled tilted cutout still infers maxi length via calibrated height/waist ratio
    const unlabeledLen = resolveGarmentLength({
      garmentText: '',
      slot: 'bottom',
      isSkirt: true,
      shellMask: tiltedPencilMask,
      aspect: 0.55,
      isMale: false,
    });
    expect(unlabeledLen.yBottom).toBeLessThanOrEqual(0.24);

    const pencilGeo = createRealisticBottomGeometry({
      isMale: false,
      isSkirt: true,
      garmentText: 'חצאית מקסי קטיפה בורדו',
      shellMask: tiltedPencilMask,
      aspect: 0.55,
    });
    pencilGeo.computeBoundingBox();

    expect(pencilGeo.boundingBox.max.y).toBeCloseTo(1.05, 2);
    expect(pencilGeo.boundingBox.min.y).toBeCloseTo(0.12, 2);
    // Clears female calves at y=0.34 (|x| >= 0.205m -> width >= 0.41m) without flaring into A-line
    const calfWidth = measureWidthAtYBand(pencilGeo, 0.34);
    expect(calfWidth).toBeGreaterThanOrEqual(0.40);
    expect(calfWidth).toBeLessThanOrEqual(0.46);
    expect(pencilGeo.groups.length).toBe(2); // front + back for 360° pattern wrapping
  });

  test('pencil maxi dress stays sleek & ankle-length while A-line dress flares clearly wider at hem', () => {
    const pencilDressMask = makeSyntheticMask({
      nx: 40,
      ny: 80,
      runsAtFrac: (f, nx) => {
        if (f < 0.04 || f > 0.96) return [];
        const cx = nx * 0.5;
        const hw = f < 0.35 ? nx * (0.19 - f * 0.08) : nx * (0.16 + Math.sin(Math.min(1, (f - 0.35) / 0.25) * 1.5) * 0.02);
        return [[cx - hw, cx + hw]];
      },
    });
    const alineDressMask = makeSyntheticMask({
      nx: 40,
      ny: 80,
      runsAtFrac: (f, nx) => {
        if (f < 0.04 || f > 0.96) return [];
        const cx = nx * 0.5;
        const hw = f < 0.35 ? nx * (0.19 - f * 0.08) : nx * (0.16 + (f - 0.35) * 0.24);
        return [[cx - hw, cx + hw]];
      },
    });

    const pencilDress = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Pencil Maxi Dress',
      shellMask: pencilDressMask,
      aspect: 0.38,
    });
    const alineDress = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'A-Line Maxi Dress',
      shellMask: alineDressMask,
      aspect: 0.58,
    });

    expect(pencilDress.userData.silhouetteShape).toBe('pencil');
    expect(alineDress.userData.silhouetteShape).toBe('aline');
    expect(pencilDress.boundingBox.min.y).toBeCloseTo(0.12, 2);
    expect(alineDress.boundingBox.min.y).toBeCloseTo(0.12, 2);

    const pencilHemW = measureWidthAtYBand(pencilDress, 0.16);
    const alineHemW = measureWidthAtYBand(alineDress, 0.16);
    expect(alineHemW - pencilHemW).toBeGreaterThan(0.14);
  });

  test('mermaid dress tapers at knee and flares out at hem; strapless & V-neck respect neckline cuts', () => {
    const mermaidMask = makeSyntheticMask({
      nx: 40,
      ny: 80,
      runsAtFrac: (f, nx) => {
        if (f < 0.04 || f > 0.96) return [];
        const cx = nx * 0.5;
        let hw = nx * 0.20;
        if (f > 0.45 && f <= 0.72) {
          hw = nx * (0.20 - ((f - 0.45) / 0.27) * 0.055);
        } else if (f > 0.72) {
          hw = nx * (0.145 + ((f - 0.72) / 0.24) * 0.20);
        }
        return [[cx - hw, cx + hw]];
      },
    });

    const mermaidGeo = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'שמלת מקסי בת ים סטרפלס',
      shellMask: mermaidMask,
      aspect: 0.48,
    });

    expect(mermaidGeo.userData.silhouetteShape).toBe('mermaid');
    expect(mermaidGeo.userData.neckline).toBe('strapless');
    expect(mermaidGeo.boundingBox.max.y).toBeLessThanOrEqual(1.31); // strapless chest top
    const kneeW = measureWidthAtYBand(mermaidGeo, 0.50);
    const hemW = measureWidthAtYBand(mermaidGeo, 0.15);
    expect(hemW).toBeGreaterThan(kneeW + 0.08);
  });

  test('trousers preserve bifurcated legs and distinguish palazzo wide-leg from slim fit', () => {
    const slimJeans = createRealisticBottomGeometry({
      isMale: false,
      isSkirt: false,
      garmentText: 'Skinny Denim Jeans',
      fitProfile: { fit: 'slim' },
    });
    const palazzoPants = createRealisticBottomGeometry({
      isMale: false,
      isSkirt: false,
      garmentText: 'Wide Leg Palazzo Trousers',
      fitProfile: { fit: 'loose' },
    });

    const slimCalfW = measureWidthAtYBand(slimJeans, 0.28);
    const palazzoCalfW = measureWidthAtYBand(palazzoPants, 0.28);
    expect(palazzoCalfW).toBeGreaterThan(slimCalfW + 0.04);
  });

  test('sweetheart corset top covers full bust width 360°, dips at center plunge, and closes smoothly around waist', () => {
    const corsetGeo = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: false,
      hasSleeves: false,
      garmentText: 'חולצת קורסט קטיפה בורדו חולצת קורסט סטרפלס מעוטרת בפנינים',
    });

    corsetGeo.computeBoundingBox();
    expect(corsetGeo.userData.isStrapless).toBe(true);
    expect(corsetGeo.userData.isSweetheart).toBe(true);
    // Covers left & right female bust peaks (~1.29-1.30m) and wraps completely around back (zMin < -0.05)
    expect(corsetGeo.boundingBox.max.y).toBeGreaterThanOrEqual(1.29);
    expect(corsetGeo.boundingBox.min.z).toBeLessThan(-0.05);
    expect(corsetGeo.boundingBox.max.z).toBeGreaterThan(0.175);

    const pos = corsetGeo.attributes.position;
    let centerTopY = -Infinity;
    let cupTopY = -Infinity;
    let maxBustAbsX = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (z > 0.05 && Math.abs(x) < 0.03 && y > centerTopY) centerTopY = y;
      if (z > 0.05 && Math.abs(x) >= 0.055 && Math.abs(x) <= 0.13 && y > cupTopY) cupTopY = y;
      if (y >= 1.22 && y <= 1.28 && Math.abs(x) > maxBustAbsX) maxBustAbsX = Math.abs(x);
    }
    expect(cupTopY).toBeGreaterThan(centerTopY + 0.03);
    expect(maxBustAbsX).toBeGreaterThanOrEqual(0.168);
  });

  test('hooded parametric top builds draped posterior cowl for Hood Off and full skull dome for Hood On', () => {
    const offGeo = createRealisticTopGeometry({
      isMale: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      isHooded: true,
      hoodMode: 'off',
      garmentText: 'Black Zip-Up Hoodie קפוצון',
    });
    const onGeo = createRealisticTopGeometry({
      isMale: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      isHooded: true,
      hoodMode: 'on',
      garmentText: 'Black Zip-Up Hoodie קפוצון',
    });

    expect(offGeo.boundingBox.min.z).toBeLessThan(-0.11);
    expect(onGeo.boundingBox.max.y).toBeGreaterThan(offGeo.boundingBox.max.y + 0.20);
    expect(onGeo.boundingBox.max.y).toBeLessThan(1.85);
    expect(onGeo.boundingBox.min.x).toBeLessThan(-0.32);
    expect(onGeo.boundingBox.max.x).toBeGreaterThan(0.32);
  });

  test('parametric headwear builder fits skull above eyes and distinguishes baseball cap visor, fedora brim, cowboy roll, beret, and beanie', () => {
    const cap = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Navy Baseball Cap מצחייה' });
    const fedora = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Straw Fedora Sun Hat כובע שמש' });
    const cowboy = createRealisticHeadwearGeometry({ isMale: true, garmentText: 'Brown Cowboy Hat קאובוי' });
    const beret = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'French Beret ברט' });
    const beanie = createRealisticHeadwearGeometry({ isMale: true, garmentText: 'Knit Beanie כובע צמר' });

    expect(cap.userData.hatKind).toBe('baseball_cap');
    expect(cap.boundingBox.max.z).toBeGreaterThan(0.20); // anterior visor projects clear forward
    expect(cap.boundingBox.min.y).toBeGreaterThan(1.57); // sits strictly above female eyes (~1.568)
    const maleOverheadCapMask = makeSyntheticMask({
      nx: 60,
      ny: 68,
      runsAtFrac: (f, nx) => {
        if (f < 0.06 || f > 0.94) return [];
        if (f < 0.56) {
          const r = 0.38 * Math.sin(Math.min(1, (f - 0.06) / 0.45) * Math.PI * 0.55 + 0.35);
          return [[nx * (0.5 - r), nx * (0.5 + r)]];
        }
        // Downward U-shaped tapered visor bill
        const taper = 1 - ((f - 0.56) / 0.38) * 0.72;
        const r = 0.34 * taper;
        return [[nx * (0.5 - r), nx * (0.5 + r)]];
      },
    });
    const maleCap = createRealisticHeadwearGeometry({
      isMale: true,
      garmentText: 'Black Baseball Cap',
      shellMask: maleOverheadCapMask,
      aspect: 60 / 68,
    });
    expect(maleCap.boundingBox.max.x - maleCap.boundingBox.min.x).toBeLessThan(0.175); // snug skull width (not sphere-ballooned)
    expect(maleCap.boundingBox.min.y).toBeGreaterThan(1.665); // keeps brow & temples free of drooping side flaps
    // Temple seam check: lateral brim ends taper to zero drop without vertical cliff
    const capPos = maleCap.getAttribute('position');
    for (let i = 0; i < capPos.count; i++) {
      if (Math.abs(capPos.getX(i)) > 0.068 && capPos.getZ(i) > 0.04) {
        expect(capPos.getY(i)).toBeGreaterThan(1.678);
      }
    }
    expect(maleCap.groups[0].count).toBeGreaterThan(0);
    expect(maleCap.groups[1].count).toBe(0); // continuous 360° crown UVs without harsh ear cut
    const uvAttr = maleCap.getAttribute('uv');
    expect(uvAttr.getY(0)).toBeGreaterThan(0.32); // overhead flat-lay cap lifts crown UV root past visor bill

    expect(fedora.userData.hatKind).toBe('fedora');
    expect(fedora.boundingBox.max.x - fedora.boundingBox.min.x).toBeGreaterThan(0.32); // wide sun brim

    expect(cowboy.userData.hatKind).toBe('cowboy');
    expect(beret.userData.hatKind).toBe('beret');
    expect(beret.boundingBox.max.y).toBeGreaterThan(1.69); // clears female hair crown (1.690)
    expect(beanie.userData.hatKind).toBe('beanie');
    expect(beanie.boundingBox.max.y).toBeGreaterThan(1.785); // clears retracted male skull/hair cleanly
    expect(beanie.boundingBox.min.y).toBeGreaterThan(1.665); // hugs occiput cleanly while staying above brow/eyes
    expect(beanie.boundingBox.max.x - beanie.boundingBox.min.x).toBeLessThan(0.185); // snug tailored knit fit
    expect(beanie.groups[0].count).toBeGreaterThan(0);
    expect(beanie.groups[1].count).toBe(0); // continuous Group 0 texture without side seams
    const beanieUvs = beanie.getAttribute('uv');
    const beanieApexIdx = 16 * 33;
    expect(beanieUvs.getY(beanieApexIdx)).toBeLessThanOrEqual(0.76); // never reaches upper white/grey background corners
    expect(beanieUvs.getX(beanieApexIdx)).toBeGreaterThan(0.45);
    expect(beanieUvs.getX(beanieApexIdx)).toBeLessThan(0.55);

    const pomBeanieItem = {
      name: 'Multicolor Patterned Pom Pom Beanie',
      title: 'Multicolor Patterned Pom Pom Beanie',
      caption: 'A playful winter beanie with a pom-pom, ear flaps, and Nordic patterns.',
      category: 'Accessories',
      sub_category: 'Headwear',
      item_type: 'Beanie',
      tags: ['beanie', 'pom-pom', 'winter', 'nordic', 'accessories'],
    };
    const pomBeanie = createRealisticHeadwearGeometry({
      isMale: true,
      garmentText: resolveGarmentMetadataText(pomBeanieItem),
      garment: pomBeanieItem,
    });
    expect(pomBeanie.userData.hatKind).toBe('beanie');
    // Top pom-pom extends cleanly above a plain cuffless beanie crown
    expect(pomBeanie.boundingBox.max.y).toBeGreaterThan(beanie.boundingBox.max.y + 0.025);

    const flatCap = createRealisticHeadwearGeometry({ isMale: true, garmentText: 'Black Tweed Flat Cap' });
    expect(flatCap.userData.hatKind).toBe('flat_cap');
    expect(flatCap.boundingBox.max.z).toBeGreaterThan(0.16); // subtle integrated curved peak attached at normalized male forehead
    expect(flatCap.boundingBox.max.z).toBeLessThan(0.18); // shorter & tucked beneath crown (not a baseball visor)
    expect(flatCap.boundingBox.max.x - flatCap.boundingBox.min.x).toBeLessThan(0.185); // snug tailored fit
    expect(flatCap.boundingBox.min.y).toBeGreaterThan(1.65); // hugs occiput while staying above male eyes
    expect(flatCap.boundingBox.max.y).toBeGreaterThan(1.778); // clears retracted male skull/hair without poke-through
    expect(flatCap.boundingBox.max.y).toBeLessThan(1.800); // sleek low-profile ivy wedge (not a tall bowl)
    // Seamless 360° tweed texture: all triangles live in Group 0 (no harsh vertical ear seam)
    expect(flatCap.groups[0].count).toBeGreaterThan(0);
    expect(flatCap.groups[1].count).toBe(0);
    // Elevated-front planar UVs stay strictly inside solid cap cloth so herringbone chevrons run seamlessly across apex
    const fcUvAttr = flatCap.getAttribute('uv');
    let fcMinU = Infinity, fcMaxU = -Infinity, fcMinV = Infinity, fcMaxV = -Infinity;
    for (let i = 0; i < fcUvAttr.count; i++) {
      fcMinU = Math.min(fcMinU, fcUvAttr.getX(i));
      fcMaxU = Math.max(fcMaxU, fcUvAttr.getX(i));
      fcMinV = Math.min(fcMinV, fcUvAttr.getY(i));
      fcMaxV = Math.max(fcMaxV, fcUvAttr.getY(i));
    }
    expect(fcMinU).toBeGreaterThan(0.10);
    expect(fcMaxU).toBeLessThan(0.90);
    expect(fcMinV).toBeGreaterThanOrEqual(0.14);
    expect(fcMaxV).toBeLessThanOrEqual(0.78);
    const apexIdx = 18 * 33; // row v=1 center vertex
    expect(fcUvAttr.getY(apexIdx)).toBeGreaterThan(0.42);
    expect(fcUvAttr.getY(apexIdx)).toBeLessThan(0.68);

    const trapper = createRealisticHeadwearGeometry({ isMale: true, garmentText: 'Olive Green Trapper Hat' });
    expect(trapper.userData.hatKind).toBe('trapper');
    expect(trapper.boundingBox.max.y).toBeGreaterThan(1.780); // clears retracted male skull/hair cleanly
    expect(trapper.boundingBox.min.y).toBeLessThan(1.600); // earflaps descend alongside lower cheeks/jawline
    expect(trapper.boundingBox.max.x - trapper.boundingBox.min.x).toBeGreaterThan(0.180); // earflaps clear male ear helix (|x| <= 0.0873 m)
    expect(trapper.boundingBox.max.z).toBeLessThan(0.175); // compact padded front cuff/peak (not a long baseball visor)
    expect(trapper.groups[0].count).toBeGreaterThan(0);
    expect(trapper.groups[1].count).toBe(0);

    // Multilingual trapper / ushanka / aviator hat classification (HE, RU, DE, JA)
    expect(createRealisticHeadwearGeometry({ isMale: false, garmentText: 'כובע טייס פרווה' }).userData.hatKind).toBe('trapper');
    expect(createRealisticHeadwearGeometry({ isMale: true, garmentText: 'шапка-ушанка' }).userData.hatKind).toBe('trapper');
    expect(createRealisticHeadwearGeometry({ isMale: true, garmentText: 'Winter Fliegermütze' }).userData.hatKind).toBe('trapper');
    expect(createRealisticHeadwearGeometry({ isMale: false, garmentText: 'フライトキャップ' }).userData.hatKind).toBe('trapper');

    // Legionnaire / Sahara neck-cape sun hat classification & dedicated 3D cape geometry
    const legionSideMask = makeSyntheticMask({
      nx: 64,
      ny: 64,
      runsAtFrac: (f) => {
        if (f < 0.06 || f > 0.94) return [];
        if (f < 0.42) return [[22, 54]]; // crown shifted toward cape side
        if (f < 0.56) return [[4, 56]];  // wide band with visor protruding left
        return [[30, 56]];               // asymmetric hanging neck cape on right
      },
    });
    const legionnaire = createRealisticHeadwearGeometry({
      isMale: true,
      garmentText: 'Legionnaire Hat',
      garment: { title: 'Navy Legionnaire Hat', caption: 'outdoor sun cap with curved visor and long neck flap' },
      aspect: 0.85,
      shellMask: legionSideMask,
    });
    expect(legionnaire.userData.hatKind).toBe('legionnaire');
    expect(legionnaire.boundingBox.min.y).toBeLessThan(1.56); // long neck-shielding sun cape descends behind nape
    expect(legionnaire.boundingBox.max.y).toBeGreaterThan(1.780); // clears retracted male skull/hair
    expect(legionnaire.boundingBox.max.z).toBeGreaterThan(0.185); // full front curved sun visor
    expect(legionnaire.groups[0].count).toBeGreaterThan(0);
    expect(legionnaire.groups[1].count).toBe(0);

    // Side-profile neck-cape mask rescues even generic "Outdoor Sun Cap" titles from collapsing to baseball_cap
    expect(createRealisticHeadwearGeometry({
      isMale: true,
      garmentText: 'Outdoor Sun Cap',
      aspect: 0.85,
      shellMask: legionSideMask,
    }).userData.hatKind).toBe('legionnaire');

    // Multilingual legionnaire classification & caption immunity for distinct hat archetypes
    expect(createRealisticHeadwearGeometry({ isMale: false, garmentText: 'כובע לגיונר כחול' }).userData.hatKind).toBe('legionnaire');
    expect(createRealisticHeadwearGeometry({ isMale: true, garmentText: 'Casquette saharienne' }).userData.hatKind).toBe('legionnaire');
    expect(createRealisticHeadwearGeometry({ isMale: false, garmentText: '防晒护颈帽' }).userData.hatKind).toBe('legionnaire');
    expect(createRealisticHeadwearGeometry({
      isMale: false,
      garment: { title: 'Camel Bucket Hat', caption: 'woven cotton cap with rounded visor-like brim' },
    }).userData.hatKind).toBe('bucket');
    expect(createRealisticHeadwearGeometry({
      isMale: true,
      garment: { title: 'Olive Panama Hat', caption: 'structured crown cap with curled visor' },
    }).userData.hatKind).toBe('fedora');

    // Wide-brimmed hiking/safari hat with neck flap ("כיסוי עורף" / "neck shield" / "back flap")
    // must classify as 'legionnaire' (never 'fedora'), render a wide front+side brim + hanging cape,
    // and map exterior cape UVs out of dark under-brim interior shadows when headwearLayout flags them.
    const hikingNeckCapeGeo = createRealisticHeadwearGeometry({
      isMale: true,
      garment: {
        title: 'כובע טיולים עם שרוך הידוק',
        item_type: 'Classic Hat',
        sub_category: 'Headwear',
        caption: 'כובע שטח דו-גווני עם כיסוי עורף להגנה מקסימלית מהשמש.',
      },
      aspect: 1.18,
      headwearLayout: {
        vBrimLo: 0.45,
        vBrimHi: 0.65,
        vCrownLo: 0.62,
        vCrownHi: 0.92,
        hasDarkUnderCapeBottom: true,
      },
    });
    expect(hikingNeckCapeGeo.userData.hatKind).toBe('legionnaire');
    expect(hikingNeckCapeGeo.boundingBox.min.y).toBeLessThan(1.56);
    expect(hikingNeckCapeGeo.boundingBox.max.x - hikingNeckCapeGeo.boundingBox.min.x).toBeGreaterThan(0.28);
    expect(hikingNeckCapeGeo.groups[0].count).toBeGreaterThan(0);
    expect(hikingNeckCapeGeo.groups[1].count).toBe(0);

    // Side-profile wide-aspect hiking neck-flap cutout with cape narrowing at v=0.14
    const wideSideCapeMask = makeSyntheticMask({
      nx: 64,
      ny: 64,
      runsAtFrac: (f) => {
        if (f < 0.05 || f > 0.95) return [];
        if (f < 0.38) return [[14, 48]]; // crown
        if (f < 0.68) return [[2, 60]];  // wide front+side brim
        if (f < 0.82) return [[6, 56]];  // flared cape body
        return [[42, 60]];               // trailing neck-cape tail on right (v ~ 0.14)
      },
    });
    expect(createRealisticHeadwearGeometry({
      isMale: false,
      garment: { title: 'Sun Hat', item_type: 'Classic Hat' },
      aspect: 1.18,
      shellMask: wideSideCapeMask,
    }).userData.hatKind).toBe('legionnaire');
    expect(createRealisticHeadwearGeometry({
      isMale: true,
      garment: { title: 'Wide Brim Hiking Hat', caption: 'khaki safari sun hat with breathable mesh crown and neck protection flap' },
      aspect: 1.16,
    }).userData.hatKind).toBe('legionnaire');

    // Newsboy / Baker Boy / Gatsby cap classification (multilingual) + bloused 8-panel crown & top button
    for (const nbTitle of ['Newsboy Cap', 'Baker Boy Hat', 'Gatsby Tweed Cap', 'כובע גטסבי', 'キャスケット', '报童帽']) {
      expect(createRealisticHeadwearGeometry({ isMale: true, garmentText: nbTitle }).userData.hatKind).toBe('newsboy');
    }
    const newsboySideMask = makeSyntheticMask({
      nx: 64,
      ny: 64,
      runsAtFrac: (f) => {
        // runsAtFrac: f=0 is top row (v=1), f=1 is bottom row (v=0)
        if (f < 0.24 || f > 0.76) return [];
        if (f < 0.30) return [[28, 36]]; // top button knob
        return [[10, 56]];               // dense tweed crown + front peak
      },
    });
    const newsboy = createRealisticHeadwearGeometry({
      isMale: true,
      garmentText: 'Dark Charcoal Newsboy Cap',
      shellMask: newsboySideMask,
    });
    expect(newsboy.userData.hatKind).toBe('newsboy');
    expect(newsboy.boundingBox.max.y).toBeGreaterThan(flatCap.boundingBox.max.y + 0.008); // fuller crown + 3D top button
    expect(newsboy.boundingBox.max.x - newsboy.boundingBox.min.x).toBeGreaterThan(flatCap.boundingBox.max.x - flatCap.boundingBox.min.x);
    expect(newsboy.groups[0].count).toBeGreaterThan(0);
    expect(newsboy.groups[1].count).toBe(0);
    // All Newsboy crown, peak & button UVs stay strictly inside solid tweed cloth [0.24..0.76] -> v in [0.24..0.76]
    const nbUv = newsboy.getAttribute('uv');
    for (let i = 0; i < nbUv.count; i++) {
      expect(nbUv.getY(i)).toBeGreaterThanOrEqual(0.24);
      expect(nbUv.getY(i)).toBeLessThanOrEqual(0.76);
      expect(nbUv.getX(i)).toBeGreaterThan(0.16);
      expect(nbUv.getX(i)).toBeLessThan(0.86);
    }
    // Check 3D top button vertices sit directly above crown apex near x=0, z=0.019
    const nbPos = newsboy.getAttribute('position');
    let maxBtnY = -Infinity;
    for (let i = 0; i < nbPos.count; i++) {
      if (Math.hypot(nbPos.getX(i), nbPos.getZ(i) - 0.019) < 0.013) {
        maxBtnY = Math.max(maxBtnY, nbPos.getY(i));
      }
    }
    expect(maxBtnY).toBeGreaterThan(1.797);

    // Peruvian / Chullo pom-pom beanie with split lower braids: crown UVs skip inter-braid gap & build 3D pom + braids
    const chulloMask = makeSyntheticMask({
      nx: 64,
      ny: 64,
      runsAtFrac: (f) => {
        if (f < 0.08 || f > 0.94) return [];
        if (f < 0.20) return [[26, 38]];          // centered top pom-pom knob (v ~ 0.80..0.92)
        if (f < 0.54) return [[14, 50]];          // contiguous patterned knit crown (v ~ 0.46..0.80)
        return [[14, 21], [43, 50]];              // split left & right hanging braids with wide empty center gap
      },
    });
    const chulloBeanie = createRealisticHeadwearGeometry({
      isMale: true,
      garmentText: 'Patterned Pom Pom Beanie',
      shellMask: chulloMask,
    });
    expect(chulloBeanie.userData.hatKind).toBe('beanie');
    expect(chulloBeanie.boundingBox.max.y).toBeGreaterThan(1.82); // 3D pom-pom perched on crown apex
    expect(chulloBeanie.boundingBox.min.y).toBeLessThan(1.57);    // 3D hanging earflap braids descend cleanly
    expect(chulloBeanie.boundingBox.max.x - chulloBeanie.boundingBox.min.x).toBeGreaterThan(0.18); // braids flare clear of male ears
    expect(chulloBeanie.groups[0].count).toBeGreaterThan(0);
    expect(chulloBeanie.groups[1].count).toBe(0);
    // Crown vertices (rows 0..16, first 17*33=561 vertices) never sample the bottom inter-braid gap (v < 0.46)
    const chUv = chulloBeanie.getAttribute('uv');
    for (let i = 0; i < 17 * 33; i++) {
      expect(chUv.getY(i)).toBeGreaterThan(0.45);
      expect(chUv.getY(i)).toBeLessThan(0.81);
    }
  });

  test('tucked male crew tee stays inside jeans waistband without false v-neck or scapula exposure', () => {
    const crewMask = makeSyntheticMask({
      nx: 60,
      ny: 60,
      runsAtFrac: (f, nx) => {
        if (f < 0.08 || f > 0.92) return [];
        if (f < 0.16) {
          // Shallow rounded crew neck gap (~0.08 depth)
          const gap = Math.max(0, (0.16 - f) / 0.08) * nx * 0.14;
          return [[nx * 0.15, nx * 0.5 - gap], [nx * 0.5 + gap, nx * 0.85]];
        }
        return [[nx * 0.22, nx * 0.78]];
      },
    });
    const prof = extractApparelSilhouetteProfile({
      shellMask: crewMask,
      aspect: 0.95,
      rawSlot: 'top',
      garmentText: 'beige short sleeve crew tshirt',
    });
    expect(prof.detectedNeckline).not.toBe('v_neck');

    const topGeo = createRealisticTopGeometry({
      isMale: true,
      hasSleeves: true,
      sleeveFactor: 0.45,
      hasBottom: true,
      isTucked: true,
      layerOffset: 0.009,
      garmentText: 'beige short sleeve crew tshirt',
      shellMask: crewMask,
    });
    const botGeo = createRealisticBottomGeometry({
      isMale: true,
      isSkirt: false,
      isShorts: false,
      yTop: 1.08,
      yHem: 0.11,
      layerOffset: 0.009,
      hasBootShoe: true,
      bootCollarY: 0.40,
      garmentText: 'black straight jeans',
    });

    const maxExtentAtY = (geo, yMin, yMax) => {
      const p = geo.attributes.position;
      let maxX = 0; let minZ = Infinity; let maxZ = -Infinity;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        if (y >= yMin && y <= yMax) {
          maxX = Math.max(maxX, Math.abs(p.getX(i)));
          minZ = Math.min(minZ, p.getZ(i));
          maxZ = Math.max(maxZ, p.getZ(i));
        }
      }
      return { maxX, minZ, maxZ };
    };

    const topWaist = maxExtentAtY(topGeo, 1.06, 1.08);
    const botWaist = maxExtentAtY(botGeo, 1.055, 1.082);
    expect(topWaist.maxX).toBeLessThan(botWaist.maxX);
    expect(topWaist.maxZ).toBeLessThan(botWaist.maxZ);
    expect(topWaist.minZ).toBeGreaterThan(botWaist.minZ);

    // Back scapula clearance (y = 1.32..1.44): clears normalized upright male back depth (< -0.105)
    const backScap = maxExtentAtY(topGeo, 1.32, 1.44);
    expect(backScap.minZ).toBeLessThan(-0.105);
  });

  test('jeans overlap pelvis-to-thigh cleanly and tuck inside tall boots while wide trousers drape outside', () => {
    const straightJeans = createRealisticBottomGeometry({
      isMale: true,
      isSkirt: false,
      isShorts: false,
      yTop: 1.08,
      yHem: 0.11,
      layerOffset: 0.009,
      hasBootShoe: true,
      bootCollarY: 0.40,
      garmentText: 'black straight jeans',
    });
    const widePants = createRealisticBottomGeometry({
      isMale: false,
      isSkirt: false,
      isShorts: false,
      yTop: 1.05,
      yHem: 0.10,
      layerOffset: 0.010,
      hasBootShoe: true,
      bootCollarY: 0.40,
      garmentText: 'wide palazzo trousers',
      fitProfile: { fit: 'loose' },
    });

    // Crotch saddle bridge closes perineum below y=0.84 (no vertical open gap)
    const pS = straightJeans.attributes.position;
    let hasCrotchBridge = false;
    for (let i = 0; i < pS.count; i++) {
      const x = Math.abs(pS.getX(i)); const y = pS.getY(i);
      if (x < 0.04 && y >= 0.805 && y <= 0.845) hasCrotchBridge = true;
    }
    expect(hasCrotchBridge).toBe(true);
    // Straight jeans end/tuck inside tall boot collar instead of poking outside calf at y=0.32
    expect(straightJeans.boundingBox.min.y).toBeGreaterThanOrEqual(0.28);

    const wideCalfW = measureWidthAtYBand(widePants, 0.32);
    const straightCalfW = measureWidthAtYBand(straightJeans, 0.32);
    expect(wideCalfW).toBeGreaterThan(straightCalfW + 0.06);
  });

  test('non-high-neck tops/outerwear default shoulder anchor stays within torso profile & dress neckline presets build cleanly', () => {
    const maleTee = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: false,
      yHem: 0.92,
      garmentText: 'cotton v-neck t-shirt',
    });
    maleTee.computeBoundingBox();
    expect(maleTee.boundingBox.max.y).toBeLessThanOrEqual(1.525);

    const femaleBlazer = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      yHem: 0.88,
      garmentText: 'tailored blazer jacket',
    });
    femaleBlazer.computeBoundingBox();
    // Standing lapel collar band (lapStandH 0.038 female; measured 1.482) raises the max.y anchor above 1.465.
    expect(femaleBlazer.boundingBox.max.y).toBeLessThanOrEqual(1.50);

    for (const label of [
      'strapless evening gown',
      'halter silk midi dress',
      'deep v-neck wrap dress',
      'square neck linen dress',
      'turtleneck knit dress',
    ]) {
      const geo = createRealisticDressGeometry({
        isMale: false,
        yTop: 1.45,
        yHem: 0.55,
        garmentText: label,
      });
      geo.computeBoundingBox();
      expect(geo.attributes.position.count).toBeGreaterThan(100);
    }
  });

  test('straight-cut jeans keep leg UVs inside opaque fabric and avoid skin-tight leggings silhouette', () => {
    const jeansMask = makeSyntheticMask({
      nx: 40,
      ny: 80,
      runsAtFrac: (f, nx) => {
        if (f < 0.04 || f > 0.96) return [];
        if (f < 0.34) return [[Math.round(nx * 0.20), Math.round(nx * 0.80)]];
        return [
          [Math.round(nx * 0.18), Math.round(nx * 0.42)],
          [Math.round(nx * 0.58), Math.round(nx * 0.82)],
        ];
      },
    });
    const straightGeo = createRealisticBottomGeometry({
      isMale: true,
      isSkirt: false,
      isShorts: false,
      shellMask: jeansMask,
      garmentText: "ג'ינס אינדיגו כהה בגזרה ישרה",
    });
    const slimGeo = createRealisticBottomGeometry({
      isMale: true,
      isSkirt: false,
      isShorts: false,
      shellMask: jeansMask,
      garmentText: 'skinny slim fit jeans',
      fitProfile: { fit: 'slim' },
    });
    expect(measureWidthAtYBand(straightGeo, 0.35)).toBeGreaterThan(measureWidthAtYBand(slimGeo, 0.35) + 0.015);
    const uv = straightGeo.attributes.uv;
    const pos = straightGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < 0.78) {
        const u = uv.getX(i);
        // Must never sample inside the empty inter-leg gap (0.43..0.57) or outer margin (<0.18 / >0.82)
        expect(u < 0.43 || u > 0.57).toBe(true);
        expect(u).toBeGreaterThanOrEqual(0.18);
        expect(u).toBeLessThanOrEqual(0.82);
      }
    }
  });

  test('trousers pelvis bottom matches twin-leg cross-section at yCrotch with zero radial/depth step', () => {
    for (const isMale of [true, false]) {
      const yCrotch = isMale ? 0.86 : 0.82;
      const geo = createRealisticBottomGeometry({
        isMale,
        isSkirt: false,
        isShorts: false,
        layerOffset: 0.009,
        garmentText: isMale ? "ג'ינס אינדיגו כהה בגזרה ישרה" : 'straight leg denim jeans',
      });
      const pos = geo.attributes.position;
      // Pelvis has (16 + 1) * (48 + 1) = 833 vertices; bottom row is i = 16
      const nxPelvis = 48;
      const pelvisRowStart = 16 * (nxPelvis + 1);
      const pelvisRowEnd = pelvisRowStart + nxPelvis + 1;

      let pelMaxX = 0; let pelMaxZ = -Infinity; let pelMinZ = Infinity;
      for (let i = pelvisRowStart; i < pelvisRowEnd; i++) {
        expect(Math.abs(pos.getY(i) - yCrotch)).toBeLessThan(1e-4);
        pelMaxX = Math.max(pelMaxX, Math.abs(pos.getX(i)));
        pelMaxZ = Math.max(pelMaxZ, pos.getZ(i));
        pelMinZ = Math.min(pelMinZ, pos.getZ(i));
      }

      // First leg tube starts right after pelvis; its seam row is i = 3 (nyOverlap = 3, nxLeg = 28)
      const legStart = 17 * (nxPelvis + 1);
      const nxLeg = 28;
      const legSeamStart = legStart + 3 * (nxLeg + 1);
      const legSeamEnd = legSeamStart + nxLeg + 1;
      let legMaxX = 0; let legMaxZ = -Infinity; let legMinZ = Infinity;
      for (let i = legSeamStart; i < legSeamEnd; i++) {
        expect(Math.abs(pos.getY(i) - yCrotch)).toBeLessThan(1e-4);
        legMaxX = Math.max(legMaxX, Math.abs(pos.getX(i)));
        legMaxZ = Math.max(legMaxZ, pos.getZ(i));
        legMinZ = Math.min(legMinZ, pos.getZ(i));
      }

      // Zero horizontal shelf/step: pelvis bottom and leg seam row match within 4 mm
      expect(Math.abs(pelMaxX - legMaxX)).toBeLessThan(0.004);
      expect(Math.abs(pelMaxZ - legMaxZ)).toBeLessThan(0.004);
      expect(Math.abs(pelMinZ - legMinZ)).toBeLessThan(0.004);

      // Leg overlap top row (i = 0, y = yCrotch + 0.042) must stay tucked strictly inside pelvis outer width
      let overMaxX = 0;
      for (let i = legStart; i < legStart + nxLeg + 1; i++) {
        overMaxX = Math.max(overMaxX, Math.abs(pos.getX(i)));
      }
      expect(overMaxX).toBeLessThan(pelMaxX - 0.010);
    }
  });

  test('blazer sleeve UVs stay strictly inside actual sleeve cuff bounds without hitting bottom cuff edge halo', () => {
    // Jacket photo where right sleeve ends at fracFromTop=0.58 (v=0.42), above vCuff=0.336
    const jacketMask = makeSyntheticMask({
      nx: 60,
      ny: 60,
      runsAtFrac: (f, nx) => {
        if (f < 0.06 || f > 0.94) return [];
        if (f <= 0.34) return [[Math.round(nx * 0.08), Math.round(nx * 0.92)]];
        if (f <= 0.58) {
          return [
            [Math.round(nx * 0.08), Math.round(nx * 0.24)],
            [Math.round(nx * 0.28), Math.round(nx * 0.72)],
            [Math.round(nx * 0.76), Math.round(nx * 0.92)],
          ];
        }
        return [
          [Math.round(nx * 0.08), Math.round(nx * 0.24)],
          [Math.round(nx * 0.28), Math.round(nx * 0.72)],
        ];
      },
    });
    const [vBotR, vTopR] = resolveSleeveVSpan(jacketMask, 1, 0.84, 0.336);
    expect(vTopR).toBe(0.84);
    expect(vBotR).toBeGreaterThanOrEqual(0.45); // Safely inset above v=0.42 cuff rim

    const blazerGeo = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 0.92,
      yHem: 0.90,
      shellMask: jacketMask,
      garmentText: "ז'קט חליפה באפור פחם כהה",
    });
    const pos = blazerGeo.attributes.position;
    const uv = blazerGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      // Right sleeve vertices (x > 0.24) must have v >= 0.45 and u >= 0.75 (never crossing cuff edge or hitting torso)
      if (pos.getX(i) > 0.24) {
        expect(uv.getY(i)).toBeGreaterThanOrEqual(0.45);
        expect(uv.getX(i)).toBeGreaterThanOrEqual(0.75);
      }
    }
  });

  test('Light Grey Slim Fit Blazer stays hip-length (not knee-length coat/robe) and opens in a tailored V-lapel front', () => {
    const blazerGeo = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 0.92,
      garment: {
        title: 'Light Grey Slim Fit Blazer',
        category: 'מעיל',
        sub_category: 'Outerwear',
        caption: 'Slim fit tailored blazer ideal over a white tee or wool coat layer',
      },
      garmentText: 'Light Grey Slim Fit Blazer מעיל',
    });

    // Must terminate at tailored male hip hem (~0.89m), NEVER stretch down to knee coat level (0.52m)
    expect(blazerGeo.userData.yBottom).toBeCloseTo(0.89, 2);
    expect(blazerGeo.boundingBox.min.y).toBeGreaterThan(0.82);

    // Center-front neckline (|x| <= 0.025, z > 0.06) dips into an open V-lapel below the inner tee collar (y < 1.38)
    const pos = blazerGeo.attributes.position;
    const uv = blazerGeo.attributes.uv;
    let centerFrontMaxY = -Infinity;
    let centerFrontTopV = 1.0;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getX(i)) <= 0.025 && pos.getZ(i) > 0.06) {
        if (pos.getY(i) > centerFrontMaxY) {
          centerFrontMaxY = pos.getY(i);
          centerFrontTopV = uv.getY(i);
        }
      }
    }
    expect(centerFrontMaxY).toBeLessThan(1.38);
    // V-plunge apex UV drops below top collar cutout hole (< 0.80) so chest fabric is sampled cleanly
    expect(centerFrontTopV).toBeLessThan(0.80);
  });

  test('sleeve roots tuck cleanly into torso shoulder armscye and torso UVs never bleed into underarm bays', () => {
    const nx = 40;
    const ny = 40;
    const runsByRow = [];
    for (let r = 0; r <= ny; r++) {
      const f = r / ny;
      if (f < 0.14) runsByRow.push([[12, 30]]);
      else if (f < 0.34) runsByRow.push([[Math.max(2, Math.round(14 - f * 30)), 34]]);
      else if (f < 0.72) runsByRow.push([[2, 10], [15, 30], [32, 38]]); // Underarm gaps on both sides
      else runsByRow.push([[15, 30]]);
    }
    const blazerMask = { nx, ny, runsByRow };

    for (const isMale of [true, false]) {
      const geo = createRealisticTopGeometry({
        isMale,
        isOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        shellMask: blazerMask,
        topUvLayout: { uTorsoL: 0.375, uTorsoR: 0.75 },
        garment: { title: 'Navy Tailored Blazer', category: 'outerwear' },
        garmentText: 'Navy Tailored Blazer jacket',
      });
      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      const nTorso = 29 * 45;

      // 1. Collect upper torso roof points and verify no sleeve vertex pokes above torso shoulder
      const torsoUpperPts = [];
      for (let i = 0; i < 12 * 45; i++) {
        torsoUpperPts.push([pos.getX(i), pos.getY(i), pos.getZ(i)]);
      }
      const nSleeveEnd = geo.userData?.armscyeMeta?.sleeveEndVertCount || pos.count;
      for (let i = nTorso; i < nSleeveEnd; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        let roofY = -Infinity;
        for (const [tx, ty, tz] of torsoUpperPts) {
          if (Math.hypot(tx - vx, tz - vz) < 0.028 && ty > roofY) roofY = ty;
        }
        if (roofY > -Infinity) {
          expect(vy).toBeLessThanOrEqual(roofY + 0.001);
        }
      }

      // 2. Torso vertices below the upper shoulder stay cleanly inside trunk U span [0.36..0.74]
      for (let i = 0; i < nTorso; i++) {
        const vUv = uv.getY(i);
        if (vUv < 0.76) {
          const uUv = uv.getX(i);
          expect(uUv).toBeGreaterThanOrEqual(0.36);
          expect(uUv).toBeLessThanOrEqual(0.74);
        }
      }
    }
  });

  test('unifies hem lengths via anatomical landmarks, garment_anatomy, and cultural archetypes (Kurta knee-length with sleeves & side slits, Robe below-knee, Dresses by length)', () => {
    // 1. Legacy Kurta item (narrow portrait aspect=0.52, slot='top', no garment_anatomy yet):
    //    must reach knee height (~0.50 M / 0.46 F), keep long sleeves, and form lateral side slits.
    const kurtaGeo = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: false,
      hasSleeves: false, // Even if aspect <= 0.80 reported false, kurta archetype restores long sleeves
      sleeveFactor: 0,
      hasBottom: true,
      aspect: 0.52,
      garment: { title: 'Navy Blue Embroidered Kurta', category: 'Top', sub_category: 'Kurta' },
      garmentText: 'Navy Blue Embroidered Kurta',
    });
    expect(kurtaGeo.userData.yBottom).toBeCloseTo(0.50, 2);
    expect(kurtaGeo.boundingBox.min.y).toBeCloseTo(0.50, 1);
    const kPos = kurtaGeo.attributes.position;
    let maxArmReachX = 0;
    for (let i = 0; i < kPos.count; i++) {
      const ax = Math.abs(kPos.getX(i));
      if (ax > maxArmReachX) maxArmReachX = ax;
    }
    expect(maxArmReachX).toBeGreaterThan(0.34); // Long sleeves generated cleanly

    // 2. Robe archetype -> below-knee (~0.40 M / 0.36 F), below knee kurta
    const robeResM = resolveGarmentLength({
      garment: { title: 'Navy Waffle Bathrobe', category: 'Outerwear', sub_category: 'Coat' },
      slot: 'outerwear',
      aspect: 0.55,
      isMale: true,
    });
    expect(robeResM.yBottom).toBeCloseTo(0.40, 2);

    // 3. Structured Vision garment_anatomy controls dress lengths across the full anatomical scale
    const lengths = [
      ['mini', null, 0.74],
      [null, 'above_knee', 0.54],
      [null, 'knee', 0.46],
      [null, 'below_knee', 0.36],
      [null, 'mid_calf', 0.28],
      [null, 'ankle', 0.12],
      [null, 'floor', 0.018],
    ];
    for (const [kw, landmark, expectedY] of lengths) {
      const res = resolveGarmentLength({
        garment: {
          title: kw ? `${kw} summer dress` : 'Summer Silk Dress',
          garment_anatomy: landmark ? { hem_landmark: landmark } : null,
        },
        slot: 'dress',
        isMale: false,
      });
      expect(res.yBottom).toBeCloseTo(expectedY, 2);
    }
    expect(resolveHemLandmarkY('below_knee', true)).toBeCloseTo(HEM_LANDMARKS.below_knee.M, 2);
  });

  test('DRESS-slot Hebrew Sherwani (שרוואני כחול) generates full long sleeves, clamps torso UVs inside trunk, avoids mermaid flare, and keeps knee length + side slits', () => {
    const nx = 40;
    const ny = 80;
    const runsByRow = [];
    for (let r = 0; r <= ny; r++) {
      const f = r / ny;
      if (f < 0.08) runsByRow.push([[12, 28]]); // Collar/shoulders
      else if (f < 0.22) runsByRow.push([[3, 37]]); // Sleeves flush at upper armscye
      else if (f < 0.62) runsByRow.push([[2, 9], [11, 29], [31, 38]]); // Hanging sleeves separated from straight trunk
      else runsByRow.push([[11, 29]]); // Straight knee-to-below-hip hem
    }
    const sherwaniMask = { nx, ny, runsByRow };

    const sherwaniGeo = createRealisticDressGeometry({
      isMale: true,
      hasSleeves: false,
      sleeveFactor: 0,
      aspect: 0.48,
      shellMask: sherwaniMask,
      topUvLayout: { uTorsoL: 0.275, uTorsoR: 0.725 },
      garment: { title: 'שרוואני כחול', category: 'Dress', garment_anatomy: null },
      garmentText: 'שרוואני כחול',
    });

    expect(sherwaniGeo.userData.silhouetteShape).not.toBe('mermaid');
    expect(sherwaniGeo.userData.yBottom).toBeCloseTo(0.50, 2);
    expect(sherwaniGeo.boundingBox.min.y).toBeCloseTo(0.50, 1);
    expect(sherwaniGeo.userData.hasSleeves).toBe(true);
    expect(sherwaniGeo.userData.armscyeMeta).toBeTruthy();

    const pos = sherwaniGeo.attributes.position;
    const uv = sherwaniGeo.attributes.uv;
    let maxAbsX = 0;
    for (let i = 0; i < pos.count; i++) {
      const ax = Math.abs(pos.getX(i));
      if (ax > maxAbsX) maxAbsX = ax;
    }
    expect(maxAbsX).toBeGreaterThanOrEqual(0.40);

    // Body grid vertices below shoulder stay cleanly inside trunk UVs [0.20..0.80]
    const nBody = 35 * 41;
    for (let i = 0; i < nBody; i++) {
      const y = pos.getY(i);
      if (y < 1.44 && y > 0.56) {
        const u = uv.getX(i);
        expect(u).toBeGreaterThanOrEqual(0.20);
        expect(u).toBeLessThanOrEqual(0.80);
      }
    }

    // Verify 100% watertight 360° wrap: no missing side-slit holes along lateral seams down to the hem
    const idx = sherwaniGeo.index.array;
    const lateralSeamVerts = new Set();
    for (let ring = 0; ring <= 34; ring++) {
      lateralSeamVerts.add(ring * 41 + 10);
      lateralSeamVerts.add(ring * 41 + 30);
    }
    let lowestSlitSeamTriY = Infinity;
    for (let t = 0; t < idx.length; t += 3) {
      const i0 = idx[t];
      const i1 = idx[t + 1];
      const i2 = idx[t + 2];
      if (lateralSeamVerts.has(i0) || lateralSeamVerts.has(i1) || lateralSeamVerts.has(i2)) {
        const ym = (pos.getY(i0) + pos.getY(i1) + pos.getY(i2)) / 3;
        if (ym < lowestSlitSeamTriY) lowestSlitSeamTriY = ym;
      }
    }
    expect(lowestSlitSeamTriY).toBeLessThanOrEqual(0.54);
  });

  test('unlabeled hanging-sleeve dress detects long sleeves from mask, stops sleeve V-span at split cuff, and isolates asymmetric merged sleeve run', () => {
    const nx = 40;
    const ny = 80;
    const runsByRow = [];
    for (let r = 0; r <= ny; r++) {
      const f = r / ny;
      if (f < 0.10) runsByRow.push([[12, 28]]);
      else if (f < 0.24) runsByRow.push([[3, 37]]);
      else if (f < 0.58) runsByRow.push([[2, 9], [11, 29], [31, 38]]); // Hanging sleeves down to 58%
      else if (f < 0.72) runsByRow.push([[11, 29]]); // Narrow waist below sleeves
      else runsByRow.push([[8, 32]]); // Wide skirt hem lower down
    }
    const dressMask = { nx, ny, runsByRow };

    const prof = extractApparelSilhouetteProfile({
      shellMask: dressMask,
      aspect: 0.50,
      rawSlot: 'dress',
      garment: { title: 'Navy Evening Dress', category: 'Dress', garment_anatomy: null },
      garmentText: 'Navy Evening Dress',
    });
    expect(prof.sleeveFromMask).not.toBeNull();
    expect(prof.sleeveFromMask.type).toBe('long');
    expect(prof.sleeveFromMask.factor).toBeCloseTo(1.0, 2);

    const [vBotSafe, vTopSafe] = resolveSleeveVSpan(dressMask, -1, 0.84, 0.28);
    expect(vTopSafe).toBeCloseTo(0.84, 2);
    // Split wing stops at f=0.575 (v=0.425) -> vBotSafe stops safely above skirt hem (~0.47), not walking down to 0.28
    expect(vBotSafe).toBeGreaterThanOrEqual(0.44);

    // Asymmetric merged cutout: left sleeve is merged into trunk [0.05..0.72], right sleeve separate [0.80..0.95]
    const asymMask = {
      nx: 100,
      ny: 10,
      runsByRow: Array.from({ length: 11 }, () => [[5, 72], [80, 95]]),
    };
    const [, uLMax] = sampleOpaqueUSpan(asymMask, 0.5, 'left_sleeve');
    // Left sleeve must be trimmed to the outer 24% sleeve edge of [0.05..0.72] -> stays <= 0.22, never bleeding into chest
    expect(uLMax).toBeLessThanOrEqual(0.22);
    const [uRMin, uRMax] = sampleOpaqueUSpan(asymMask, 0.5, 'right_sleeve');
    expect(uRMin).toBeGreaterThanOrEqual(0.81);
    expect(uRMax).toBeLessThanOrEqual(0.94);
  });

  test('DRESS-slot Sherwani stitches sleeves seamlessly into shoulder roof with smooth normals and keeps single-run sleeve UVs clear of underarm slit', () => {
    const sherwaniGeo = createRealisticDressGeometry({
      isMale: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      aspect: 0.48,
      garment: { title: 'שרוואני כחול', category: 'Dress', garment_anatomy: null },
      garmentText: 'שרוואני כחול',
    });

    const pos = sherwaniGeo.attributes.position;
    const norm = sherwaniGeo.attributes.normal;
    const nBody = 35 * 41;
    const shoulderAcromionRx = 0.20875 + 0.010;
    const yShoulder = 1.475;

    const torsoUpper = [];
    for (let i = 0; i < nBody; i++) {
      const y = pos.getY(i);
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (y >= 1.25 && Math.abs(x) >= 0.09) {
        torsoUpper.push({ i, x, y, z });
      }
      if (y >= 1.25 && Math.abs(x) >= shoulderAcromionRx * 0.72) {
        expect(Math.abs(norm.getX(i))).toBeLessThanOrEqual(0.85);
      }
    }

    for (let k = nBody; k < pos.count; k++) {
      const vx = pos.getX(k);
      const vy = pos.getY(k);
      const vz = pos.getZ(k);
      const absVx = Math.abs(vx);

      if (absVx < shoulderAcromionRx && vy > 1.39) {
        let roofY = -Infinity;
        for (const t of torsoUpper) {
          if (Math.hypot(t.x - vx, t.z - vz) < 0.028 && t.y > roofY) roofY = t.y;
        }
        if (roofY > -Infinity) {
          expect(vy).toBeLessThanOrEqual(roofY + 0.001);
        }
      } else if (absVx <= shoulderAcromionRx + 0.04 && vy > 1.39) {
        expect(vy).toBeLessThanOrEqual(yShoulder + 0.004);
      }

      if (vy >= 1.26 && absVx >= 0.14 && absVx <= shoulderAcromionRx + 0.015) {
        let bestIdx = -1;
        let bestD2 = Infinity;
        for (const t of torsoUpper) {
          if (t.x * vx < 0) continue;
          const d2 = (t.x - vx) ** 2 + (t.y - vy) ** 2 + (t.z - vz) ** 2;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestIdx = t.i;
          }
        }
        expect(bestIdx).toBeGreaterThanOrEqual(0);
        const dot =
          norm.getX(k) * norm.getX(bestIdx) +
          norm.getY(k) * norm.getY(bestIdx) +
          norm.getZ(k) * norm.getZ(bestIdx);
        expect(dot).toBeGreaterThan(0.65);
      }
    }

    // Single-run hanging-sleeve cutout [[2, 98]] must isolate outer 16% edges, clear of slits near 0.19..0.21 / 0.78..0.81
    const singleRunMask = {
      nx: 100,
      ny: 10,
      runsByRow: Array.from({ length: 11 }, () => [[2, 98]]),
    };
    const [, uLeftMax] = sampleOpaqueUSpan(singleRunMask, 0.5, 'left_sleeve');
    const [uRightMin] = sampleOpaqueUSpan(singleRunMask, 0.5, 'right_sleeve');
    expect(uLeftMax).toBeLessThanOrEqual(0.18);
    expect(uRightMin).toBeGreaterThanOrEqual(0.82);
  });

  test('full-length sleeves reach real male & female wrist joints with flush deltoid shoulder cap (Issues #1 & #2)', () => {
    const maleSherwani = createRealisticDressGeometry({
      isMale: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      aspect: 0.48,
      garment: { title: 'שרוואני כחול', category: 'Dress' },
      garmentText: 'שרוואני כחול',
    });
    const mPos = maleSherwani.attributes.position;
    const { torsoVertCount: mTorsoEnd, sleeveEndVertCount: mSleeveEnd } = maleSherwani.userData.armscyeMeta;
    const mPerSide = Math.floor((mSleeveEnd - mTorsoEnd) / 2);
    const nxRing = 21;
    // Measure right sleeve cuff centerline (last ring of 2nd sleeve)
    const mCuffStart = mTorsoEnd + mPerSide + (mPerSide - nxRing);
    let mCx = 0, mCy = 0;
    for (let j = 0; j < nxRing; j++) {
      mCx += mPos.getX(mCuffStart + j);
      mCy += mPos.getY(mCuffStart + j);
    }
    mCx /= nxRing;
    mCy /= nxRing;
    // Real male wrist crease in avatar_male_1.glb sits at x≈0.445, y≈0.996..1.00
    expect(mCx).toBeGreaterThanOrEqual(0.438);
    expect(mCy).toBeGreaterThanOrEqual(0.985);
    expect(mCy).toBeLessThanOrEqual(1.015);

    const femaleLongDress = createRealisticDressGeometry({
      isMale: false,
      hasSleeves: true,
      sleeveFactor: 1.0,
      aspect: 0.52,
      garment: { title: 'Long Sleeve Straight Midi Dress', category: 'Dress' },
      garmentText: 'Long Sleeve Straight Midi Dress',
    });
    const fPos = femaleLongDress.attributes.position;
    const { torsoVertCount: fTorsoEnd, sleeveEndVertCount: fSleeveEnd } = femaleLongDress.userData.armscyeMeta;
    const fPerSide = Math.floor((fSleeveEnd - fTorsoEnd) / 2);
    const fCuffStart = fTorsoEnd + fPerSide + (fPerSide - nxRing);
    let fCx = 0, fCy = 0;
    for (let j = 0; j < nxRing; j++) {
      fCx += fPos.getX(fCuffStart + j);
      fCy += fPos.getY(fCuffStart + j);
    }
    fCx /= nxRing;
    fCy /= nxRing;
    // Real female wrist crease in avatar_female_1.glb sits at x≈0.409, y≈0.902
    expect(fCx).toBeGreaterThanOrEqual(0.400);
    expect(fCy).toBeGreaterThanOrEqual(0.890);
    expect(fCy).toBeLessThanOrEqual(0.920);
  });

  test('straight-cut Sherwani drapes smoothly without hip shelf, avoids pencil pinch, and clears male calves 360° (Issues #5, #6, #7)', () => {
    const sherwaniGeo = createRealisticDressGeometry({
      isMale: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      aspect: 0.48,
      garment: { title: 'שרוואני כחול', category: 'Dress' },
      garmentText: 'שרוואני כחול',
    });
    const pos = sherwaniGeo.attributes.position;
    const nx = 40;
    const ny = 34;

    // Inspect each torso ring i=0..ny for hip shelf smoothness, straight gravity drape, and calf clearance
    const ringStats = [];
    for (let i = 0; i <= ny; i++) {
      let maxAbsX = 0;
      let minBackZ = Infinity;
      let yAvg = 0;
      let calfCornerBackZ = Infinity;
      for (let j = 0; j <= nx; j++) {
        const idx = i * (nx + 1) + j;
        const x = pos.getX(idx);
        const y = pos.getY(idx);
        const z = pos.getZ(idx);
        yAvg += y;
        if (Math.abs(x) > maxAbsX) maxAbsX = Math.abs(x);
        if (z < minBackZ) minBackZ = z;
        // Posterolateral calf corner zone (|x| in [0.14..0.185], z < 0)
        if (z < 0 && Math.abs(x) >= 0.14 && Math.abs(x) <= 0.185 && z < calfCornerBackZ) {
          calfCornerBackZ = z;
        }
      }
      ringStats.push({ y: yAvg / (nx + 1), maxAbsX, minBackZ, calfCornerBackZ });
    }

    // 1. No abrupt hip shelf discontinuity across y in [0.80, 1.10]
    for (let i = 1; i < ringStats.length; i++) {
      const a = ringStats[i - 1];
      const b = ringStats[i];
      if (a.y <= 1.12 && b.y >= 0.78) {
        expect(Math.abs(b.maxAbsX - a.maxAbsX)).toBeLessThan(0.015);
        expect(Math.abs(b.minBackZ - a.minBackZ)).toBeLessThan(0.016);
      }
    }

    // 2. Straight gravity drape: hem width (y≈0.50) must NOT pinch narrower than hip width (y≈0.90)
    const hipRing = ringStats.reduce((best, r) => (Math.abs(r.y - 0.90) < Math.abs(best.y - 0.90) ? r : best), ringStats[0]);
    const hemRing = ringStats[ringStats.length - 1];
    expect(hemRing.maxAbsX).toBeGreaterThanOrEqual(hipRing.maxAbsX - 0.002);

    // 3. Zero bottom hem hole: posterolateral calf corner clears male calf skin (z=-0.077 at y=0.48..0.52) with margin
    expect(hemRing.calfCornerBackZ).toBeLessThanOrEqual(-0.088);
    expect(hemRing.maxAbsX).toBeGreaterThanOrEqual(0.205);
  });

  test('fabricTileInfo emits Group 2 isotropic side-flank & sleeve UVs with welded seam normals and dead-center placket UVs (Issues #3, #4, #8, #9)', () => {
    const fabricTileInfo = {
      enabled: true,
      tileU: 0.22,
      tileV: 0.11,
      tileWidthM: 0.18,
      tileHeightM: 0.12,
      applyToSides: true,
      applyToSleeves: true,
    };
    const asymLayout = {
      uTorsoL: 0.24,
      uTorsoR: 0.78,
      uTorsoCenter: 0.545,
      uTorsoHalf: 0.20,
      placketDetected: true,
    };

    for (const geo of [
      createRealisticDressGeometry({
        isMale: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        aspect: 0.48,
        topUvLayout: asymLayout,
        fabricTileInfo,
        garment: { title: 'שרוואני כחול', category: 'Dress' },
        garmentText: 'שרוואני כחול',
      }),
      createRealisticTopGeometry({
        isMale: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        aspect: 0.52,
        topUvLayout: asymLayout,
        fabricTileInfo,
        garment: { title: 'Navy Blue Embroidered Kurta', category: 'Top', sub_category: 'Kurta' },
        garmentText: 'Navy Blue Embroidered Kurta',
      }),
    ]) {
      // 1. 3 material groups: 0=Front, 1=Back, 2=Side Flanks + Sleeves
      expect(geo.groups.length).toBe(3);
      expect(geo.groups.map((g) => g.materialIndex)).toEqual([0, 1, 2]);
      expect(geo.groups[2].count).toBeGreaterThan(200);
      expect(geo.userData.hasFabricTileGroup).toBe(true);

      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      const norm = geo.attributes.normal;
      const { torsoVertCount, sleeveEndVertCount } = geo.userData.armscyeMeta;

      // 2. Issue #9: Front center midline (|x| < 1e-4, z > 0) maps strictly to uTorsoCenter (0.545)
      //    and Issue #8: Front/Back UVs honor explicit uTorsoHalf without exceeding it (no outer cuff sliver)
      let centerFrontChecked = 0;
      let maxFrontUDist = 0;
      for (let i = 0; i < torsoVertCount; i++) {
        if (Math.abs(pos.getX(i)) < 1e-4 && pos.getZ(i) > 0.04) {
          expect(uv.getX(i)).toBeCloseTo(0.545, 3);
          centerFrontChecked++;
        }
        const du = Math.abs(uv.getX(i) - 0.545);
        if (du > maxFrontUDist) maxFrontUDist = du;
      }
      expect(centerFrontChecked).toBeGreaterThan(15);
      expect(maxFrontUDist).toBeLessThanOrEqual(asymLayout.uTorsoHalf + 1e-4);

      // 3. Issue #3: Sleeve UVs wrap an exact integer count around circumference (zero underarm seam jump)
      const nxRing = 21;
      const uStart = uv.getX(torsoVertCount);
      const uEnd = uv.getX(torsoVertCount + nxRing - 1);
      expect(uStart).toBeCloseTo(0, 5);
      expect(uEnd).toBeGreaterThanOrEqual(1);
      expect(Math.abs(uEnd - Math.round(uEnd))).toBeLessThan(1e-5);

      // 4. Issue #4: Side-flank vertices (after sleeveEndVertCount) span > 0.5 tile horizontally (zero 0-width smearing)
      let flankMaxU = 0;
      let flankMinV = Infinity;
      let flankMaxV = -Infinity;
      for (let i = sleeveEndVertCount; i < pos.count; i++) {
        flankMaxU = Math.max(flankMaxU, uv.getX(i));
        flankMinV = Math.min(flankMinV, uv.getY(i));
        flankMaxV = Math.max(flankMaxV, uv.getY(i));
      }
      expect(flankMaxU).toBeGreaterThan(0.5);
      expect(flankMaxV - flankMinV).toBeGreaterThan(2.0);

      // 5. Welded seam normals: boundary pairs share identical unit normals (0° lighting crease)
      const pairs = geo.userData.seamWeldPairs;
      expect(pairs).toBeTruthy();
      expect(pairs.length).toBeGreaterThan(20);
      for (let p = 0; p < pairs.length; p += 2) {
        const a = pairs[p];
        const b = pairs[p + 1];
        const dot =
          norm.getX(a) * norm.getX(b) +
          norm.getY(a) * norm.getY(b) +
          norm.getZ(a) * norm.getZ(b);
        expect(dot).toBeGreaterThan(0.999);
      }
    }

    // 6. Sleeve-stripe protection: when topUvLayout.left.hasBand is true, sleeves keep photo UVs (not Group 2 tile)
    const stripedTee = createRealisticTopGeometry({
      isMale: true,
      hasSleeves: true,
      sleeveFactor: 0.48,
      topUvLayout: { ...asymLayout, left: { hasBand: true } },
      fabricTileInfo,
      garmentText: 'Navy Striped Short Sleeve T-Shirt',
    });
    const { torsoVertCount: sTorso, sleeveEndVertCount: sSleeve } = stripedTee.userData.armscyeMeta;
    const sUv = stripedTee.attributes.uv;
    for (let i = sTorso; i < sSleeve; i++) {
      // Photo wing UVs stay inside [0.02..0.98], not integer-wrapped tile UVs >= 1.0
      expect(sUv.getX(i)).toBeLessThanOrEqual(0.98);
      expect(sUv.getY(i)).toBeGreaterThanOrEqual(0.04);
    }

    // 7. Sleek anatomical shoulder cap on male tops & blazers (no boxy/puffy deltoid shelf at |x| >= 0.24)
    for (const topGeo of [
      createRealisticTopGeometry({
        isMale: true,
        isOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 0.92,
        garmentText: 'Navy Tailored Suit Blazer',
      }),
      stripedTee,
    ]) {
      const p = topGeo.attributes.position;
      let maxShoulderCapYAt24 = -Infinity;
      for (let i = 0; i < p.count; i++) {
        if (Math.abs(p.getX(i)) >= 0.245) {
          if (p.getY(i) > maxShoulderCapYAt24) maxShoulderCapYAt24 = p.getY(i);
        }
      }
      expect(maxShoulderCapYAt24).toBeLessThanOrEqual(1.452);
    }
  });

  test('color-blocked raglan sweatshirt maps wing.trace sleeve UVs cleanly onto upper-arm stripes, preserves bottom-right logo, and keeps seamless shoulders on male & female tops', () => {
    const N = 33;
    const makeDiagonalTrace = (side) => {
      const u = [];
      const v = [];
      const perpU = [];
      const perpV = [];
      for (let k = 0; k < N; k++) {
        const t = k / (N - 1);
        // Diagonal A-pose raglan wing: shoulder (u≈0.28/0.78, v≈0.82) -> cuff (u≈0.07/0.93, v≈0.12)
        const uc = side < 0 ? (0.28 - t * 0.21) : (0.78 + t * 0.15);
        const vc = 0.82 - t * 0.70;
        u.push(uc);
        v.push(vc);
        // (-dv, +du) normalized * 0.035 half-width
        perpU.push(0.032);
        perpV.push(side < 0 ? -0.012 : 0.012);
      }
      return { u, v, perpU, perpV };
    };

    const sweatshirtMask = makeSyntheticMask({
      nx: 100,
      ny: 100,
      runsAtFrac: (f, nx) => {
        if (f < 0.03 || f > 0.97) return [];
        if (f < 0.15) return [[Math.round(nx * 0.38), Math.round(nx * 0.62)]];
        if (f < 0.34) return [[Math.round(nx * (0.28 - (f - 0.15) * 0.5)), Math.round(nx * (0.78 + (f - 0.15) * 0.5))]];
        if (f < 0.90) {
          const sl = Math.max(2, Math.round(nx * (0.22 - (f - 0.34) * 0.28)));
          const sr = Math.min(98, Math.round(nx * (0.80 + (f - 0.34) * 0.28)));
          return [[sl, Math.min(24, sl + 11)], [26, 83], [Math.max(85, sr - 11), sr]];
        }
        return [[26, 83]];
      },
    });

    const layout = {
      uTorsoL: 0.26,
      uTorsoR: 0.83,
      uTorsoCenter: 0.53,
      uTorsoHalf: 0.258,
      placketDetected: true,
      hasHangingSleeves: false,
      isColorBlockedSleeves: true,
      hasSleeveDetail: true,
      left: { hasBand: false, hasDetail: true, trace: makeDiagonalTrace(-1) },
      right: { hasBand: false, hasDetail: true, trace: makeDiagonalTrace(1) },
    };
    const solidTileInfo = {
      enabled: true,
      tileU: 0.18,
      tileV: 0.18,
      tileWidthM: 0.12,
      tileHeightM: 0.12,
      isPatterned: false,
      applyToSides: true,
      applyToSleeves: false,
    };

    for (const isMale of [true, false]) {
      const geo = createRealisticTopGeometry({
        isMale,
        isOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        aspect: 1.45,
        shellMask: sweatshirtMask,
        topUvLayout: layout,
        fabricTileInfo: solidTileInfo,
        garment: { title: 'Zip-Up Track Sweatshirt', category: 'Outerwear' },
        garmentText: 'Zip-Up Track Sweatshirt',
      });

      // 1. Color-blocked non-patterned spread-sleeve sweatshirt disables Group 2 tile on BOTH sleeves AND sides
      //    so raglan black shoulders & black ribbed bottom hem wrap seamlessly with zero grey divider strip!
      //    (Group 3 ribbed collar detail group may be emitted when hasRibbedCollar is true.)
      expect(geo.groups.some((g) => g.materialIndex === 2)).toBe(false);
      expect(geo.groups.length).toBe(geo.userData.hasRibbedCollar ? 3 : 2);
      expect(geo.userData.hasFabricTileGroup).toBe(false);
      expect(geo.userData.hasMappedSleeveUvs).toBe(true);

      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      const norm = geo.attributes.normal;
      const { torsoVertCount, sleeveEndVertCount, shoulderAcromionRx } = geo.userData.armscyeMeta;

      // 2. Front torso preserves bottom-right logo region (u >= 0.76 at lower front v <= 0.22),
      //    stand collar top (v >= 0.94), and dead-center zipper (u ≈ 0.53 at x = 0)
      let logoRegionVerts = 0;
      let maxFrontV = 0;
      let minFrontV = 1;
      for (let i = 0; i < torsoVertCount; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const uVal = uv.getX(i);
        const vVal = uv.getY(i);
        if (z > 0.02) {
          if (vVal > maxFrontV) maxFrontV = vVal;
          if (vVal < minFrontV) minFrontV = vVal;
          if (Math.abs(x) < 1e-4) {
            expect(uVal).toBeCloseTo(0.53, 2);
          }
          if (x > 0.08 && uVal >= 0.75 && vVal >= 0.10 && vVal <= 0.24) {
            logoRegionVerts++;
          }
        }
      }
      expect(logoRegionVerts).toBeGreaterThanOrEqual(4);
      // Ribbed/crew-neck jackets intentionally drop topVTop <= 0.79 so the 3D ribbed collar (Group 3)
      // replaces the flat photo collar band on the chest (commit 2d1667f9).
      if (geo.userData.hasRibbedCollar) {
        expect(maxFrontV).toBeGreaterThanOrEqual(0.70);
        expect(maxFrontV).toBeLessThanOrEqual(0.79);
      } else {
        expect(maxFrontV).toBeGreaterThanOrEqual(0.94);
      }
      expect(minFrontV).toBeLessThanOrEqual(0.06);

      // 3. Wing-trace sleeve UVs sample upper-arm stripe zone (v in [0.64..0.82]) OUTSIDE the torso shoulder
      //    and stay strictly inside the real sleeve wing (never sampling central grey torso u in [0.34..0.72])
      let leftUpperStripeVerts = 0;
      let rightUpperStripeVerts = 0;
      for (let k = torsoVertCount; k < sleeveEndVertCount; k++) {
        const vx = pos.getX(k);
        const uVal = uv.getX(k);
        const vVal = uv.getY(k);
        expect(uVal < 0.34 || uVal > 0.72).toBe(true);
        if (vx < -(shoulderAcromionRx + 0.005) && vx > -(shoulderAcromionRx + 0.12) && vVal >= 0.62 && vVal <= 0.84) {
          leftUpperStripeVerts++;
        }
        if (vx > (shoulderAcromionRx + 0.005) && vx < (shoulderAcromionRx + 0.12) && vVal >= 0.62 && vVal <= 0.84) {
          rightUpperStripeVerts++;
        }
      }
      expect(leftUpperStripeVerts).toBeGreaterThanOrEqual(15);
      expect(rightUpperStripeVerts).toBeGreaterThanOrEqual(15);

      // 4. Fitted wrist cuff (no bogus 1.35x bell-sleeve flare) & smooth C1 shoulder transition (zero 9mm step)
      const perSide = Math.floor((sleeveEndVertCount - torsoVertCount) / 2);
      const nxRing = 21;
      const cuffStart = torsoVertCount + perSide + (perSide - nxRing);
      let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j < nxRing; j++) {
        cx += pos.getX(cuffStart + j);
        cy += pos.getY(cuffStart + j);
        cz += pos.getZ(cuffStart + j);
      }
      cx /= nxRing; cy /= nxRing; cz /= nxRing;
      let cuffMaxR = 0;
      for (let j = 0; j < nxRing; j++) {
        cuffMaxR = Math.max(cuffMaxR, Math.hypot(pos.getX(cuffStart + j) - cx, pos.getY(cuffStart + j) - cy, pos.getZ(cuffStart + j) - cz));
      }
      expect(cuffMaxR).toBeLessThanOrEqual(isMale ? 0.068 : 0.058);

      // Check smooth shoulder-to-chest torso rx continuity across upper rings (no abrupt step at yShoulder)
      const nxTop = 44;
      const upperRingRx = [];
      for (let i = 1; i <= 10; i++) {
        let rxMax = 0;
        for (let j = 0; j <= nxTop; j++) {
          rxMax = Math.max(rxMax, Math.abs(pos.getX(i * (nxTop + 1) + j)));
        }
        upperRingRx.push(rxMax);
      }
      for (let i = 2; i < upperRingRx.length; i++) {
        expect(Math.abs(upperRingRx[i] - upperRingRx[i - 1])).toBeLessThan(0.022);
      }

      // Check stitched armscye normal continuity on both male & female tops
      const torsoUpper = [];
      for (let i = 0; i < torsoVertCount; i++) {
        if (pos.getY(i) >= (isMale ? 1.25 : 1.20) && Math.abs(pos.getX(i)) >= 0.09) torsoUpper.push(i);
      }
      let checkedArmscye = 0;
      for (let k = torsoVertCount; k < sleeveEndVertCount; k++) {
        const vx = pos.getX(k);
        const vy = pos.getY(k);
        const vz = pos.getZ(k);
        const absVx = Math.abs(vx);
        if (vy >= (isMale ? 1.28 : 1.22) && absVx >= 0.14 && absVx <= shoulderAcromionRx + 0.015) {
          let bestIdx = -1;
          let bestD2 = Infinity;
          for (const ti of torsoUpper) {
            if (pos.getX(ti) * vx < 0) continue;
            const d2 = (pos.getX(ti) - vx) ** 2 + (pos.getY(ti) - vy) ** 2 + (pos.getZ(ti) - vz) ** 2;
            if (d2 < bestD2) { bestD2 = d2; bestIdx = ti; }
          }
          if (bestIdx >= 0) {
            const dot = norm.getX(k) * norm.getX(bestIdx) + norm.getY(k) * norm.getY(bestIdx) + norm.getZ(k) * norm.getZ(bestIdx);
            expect(dot).toBeGreaterThan(0.65);
            checkedArmscye++;
          }
        }
      }
      expect(checkedArmscye).toBeGreaterThan(20);
    }

    // 5. Explicit short-sleeve raglan tee stays short-sleeved (never inflated to long wrist sleeves)
    const shortTeeMask = makeSyntheticMask({
      nx: 100,
      ny: 100,
      runsAtFrac: (f, nx) => {
        if (f < 0.04 || f > 0.96) return [];
        if (f < 0.48) return [[Math.round(nx * 0.08), Math.round(nx * 0.92)]];
        return [[Math.round(nx * 0.24), Math.round(nx * 0.76)]];
      },
    });
    const shortTeeGeo = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: false,
      hasSleeves: true,
      sleeveFactor: 0.36,
      aspect: 1.0,
      shellMask: shortTeeMask,
      topUvLayout: layout,
      garment: { title: 'Varsity Raglan T-Shirt', category: 'Top' },
      garmentText: 'Varsity Raglan T-Shirt',
    });
    const stPos = shortTeeGeo.attributes.position;
    let stMaxAbsX = 0;
    for (let i = 0; i < stPos.count; i++) {
      stMaxAbsX = Math.max(stMaxAbsX, Math.abs(stPos.getX(i)));
    }
    expect(stMaxAbsX).toBeGreaterThan(0.24);
    expect(stMaxAbsX).toBeLessThan(0.36); // Short sleeve ends around mid-bicep, NOT wrist (>0.44m)
  });

  test('long-sleeve T-shirts, polo shirts, and sweatshirts stay hip-length (never ankle dresses) across all languages', () => {
    const lsTops = [
      'Black Graphic Long-Sleeve T-Shirt',
      'Olive Green Long Sleeve Tee',
      'חולצת טריקו שרוול ארוך בצבע ירוק זית',
      'חולצה ארוכה שחורה עם הדפס',
      'Camiseta manga larga negra',
      'T-shirt manche longue noir',
      'Langarmshirt Olivgrün',
      'Maglia manica lunga nera',
      'Long-Sleeve Sweatshirt',
      'Long Sleeve Hoodie',
    ];
    for (const title of lsTops) {
      const slot = /sweatshirt|hoodie/i.test(title) ? 'outerwear' : 'top';
      const len = resolveGarmentLength({
        garment: { title, sub_category: slot === 'outerwear' ? 'Sweatshirt' : 'T-Shirt' },
        garmentText: title,
        slot,
        isMale: true,
        aspect: 1.05,
      });
      expect(len.yBottom).toBeGreaterThanOrEqual(0.84);
      expect(len.lengthType).not.toBe('ankle_top');
      expect(len.lengthType).not.toBe('maxi_outerwear');
    }

    // Even when passed to createRealisticTopGeometry with full long sleeves, tee stops at hip (not ankles)
    const teeMask = makeSyntheticMask({
      runsAtFrac: (frac, nx) => {
        if (frac < 0.04 || frac > 0.96) return [];
        if (frac >= 0.25 && frac <= 0.80) return [[2, 10], [13, 27], [30, 38]];
        return [[4, nx - 4]];
      },
    });
    const lsTeeGeo = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: false,
      hasSleeves: true,
      sleeveFactor: 1.0,
      aspect: 0.95,
      shellMask: teeMask,
      garment: { title: 'Black Graphic Long-Sleeve T-Shirt', category: 'Top' },
      garmentText: 'Black Graphic Long-Sleeve T-Shirt',
    });
    expect(lsTeeGeo.boundingBox.min.y).toBeGreaterThanOrEqual(0.92);
    expect(lsTeeGeo.userData.hasSleeves).toBe(true);

    // Genuine maxi dresses / coats remain ankle-length / knee-length even with sleeve modifiers
    const shortSleeveMaxi = resolveGarmentLength({
      garment: { title: 'Short-Sleeve Maxi Dress', category: 'Dress' },
      garmentText: 'Short-Sleeve Maxi Dress',
      slot: 'dress',
      isMale: false,
    });
    expect(shortSleeveMaxi.lengthType).toBe('maxi_dress');
    expect(shortSleeveMaxi.yBottom).toBeLessThanOrEqual(0.20);

    const longCoat = resolveGarmentLength({
      garment: { title: 'מעיל ארוך צמר שחור', category: 'Outerwear' },
      garmentText: 'מעיל ארוך צמר שחור',
      slot: 'outerwear',
      isMale: true,
    });
    expect(longCoat.lengthType).toBe('knee_coat');
    expect(longCoat.yBottom).toBeCloseTo(0.52, 2);
  });

  test('collared button-down shirts build a 3D standing & folded collar around the neck and hang smoothly under gravity when untucked (vs. tucked waistband fit)', () => {
    const shirtMask = makeSyntheticMask({
      runsAtFrac: (frac, nx) => {
        if (frac < 0.03 || frac > 0.97) return [];
        if (frac < 0.14) return [[Math.round(nx * 0.36), Math.round(nx * 0.64)]];
        if (frac < 0.28) return [[Math.round(nx * 0.12), Math.round(nx * 0.88)]];
        if (frac < 0.86) return [[2, 10], [13, 27], [30, 38]];
        return [[13, 27]];
      },
    });

    for (const isMale of [true, false]) {
      // 1. Standalone untucked collared shirt -> standing 3D collar + smooth gravity drape
      const untuckedShirt = createRealisticTopGeometry({
        isMale,
        isOuterwear: false,
        isTucked: false,
        hasSleeves: true,
        sleeveFactor: 1.0,
        aspect: 0.96,
        shellMask: shirtMask,
        garment: { title: isMale ? 'Lavender Button-Down Dress Shirt' : 'חולצה מכופתרת מפוספסת', category: 'Top' },
        garmentText: isMale ? 'Lavender Button-Down Dress Shirt' : 'חולצה מכופתרת מפוספסת',
      });

      expect(untuckedShirt.userData.hasStandingCollar).toBe(true);
      expect(untuckedShirt.userData.hasCollarLapels).toBe(true);
      expect(untuckedShirt.userData.isTucked).toBe(false);
      // Open-front 2-piece collar hugs the neck below the jaw cleanly without torso-hole stretching
      expect(untuckedShirt.boundingBox.max.y).toBeGreaterThanOrEqual(isMale ? 1.540 : 1.450);
      expect(untuckedShirt.boundingBox.max.y).toBeLessThanOrEqual(isMale ? 1.558 : 1.472);

      // Verify genuine open front V-neck (center-front torso midline dips below yTop - 0.025, never a closed turtleneck)
      const pos = untuckedShirt.attributes.position;
      let maxFrontCenterY = -Infinity;
      for (let i = 0; i < 29 * 45; i++) {
        if (Math.abs(pos.getX(i)) < 0.012 && pos.getZ(i) > 0.04) {
          maxFrontCenterY = Math.max(maxFrontCenterY, pos.getY(i));
        }
      }
      expect(maxFrontCenterY).toBeLessThanOrEqual((isMale ? 1.520 : 1.460) - 0.025);

      // Verify smooth untucked gravity drape across waist & pelvis (no inward pinch or step notch)
      const nx = 44;
      const ny = 28;
      const rings = [];
      for (let i = 0; i <= ny; i++) {
        let maxAbsX = 0;
        let yAvg = 0;
        for (let j = 0; j <= nx; j++) {
          const idx = i * (nx + 1) + j;
          maxAbsX = Math.max(maxAbsX, Math.abs(pos.getX(idx)));
          yAvg += pos.getY(idx);
        }
        rings.push({ y: yAvg / (nx + 1), maxAbsX });
      }
      const ringAt = (targetY) => rings.reduce((best, r) => (Math.abs(r.y - targetY) < Math.abs(best.y - targetY) ? r : best), rings[0]);
      const chestRing = ringAt(isMale ? 1.30 : 1.24);
      const waistRing = ringAt(isMale ? 1.12 : 1.08);
      const pelvisRing = ringAt(isMale ? 0.98 : 0.94);

      expect(waistRing.maxAbsX).toBeGreaterThanOrEqual(chestRing.maxAbsX * 0.92);
      expect(pelvisRing.maxAbsX).toBeGreaterThanOrEqual(chestRing.maxAbsX * 0.92);

      // No discontinuous inward notch between adjacent rings below the chest
      for (let i = 1; i < rings.length; i++) {
        if (rings[i - 1].y <= (isMale ? 1.24 : 1.18) && rings[i].y >= (isMale ? 0.94 : 0.90)) {
          expect(Math.abs(rings[i].maxAbsX - rings[i - 1].maxAbsX)).toBeLessThan(0.015);
        }
      }

      // 2. Tucked collared shirt (full outfit) keeps tucked waist trim
      const tuckedShirt = createRealisticTopGeometry({
        isMale,
        isOuterwear: false,
        isTucked: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        aspect: 0.96,
        shellMask: shirtMask,
        garment: { title: 'Lavender Button-Down Dress Shirt', category: 'Top' },
        garmentText: 'Lavender Button-Down Dress Shirt',
      });
      expect(tuckedShirt.userData.hasStandingCollar).toBe(true);
      expect(tuckedShirt.userData.isTucked).toBe(true);
      expect(tuckedShirt.userData.yBottom).toBeGreaterThanOrEqual(isMale ? 1.05 : 1.02);
    }

    // 3. Polo shirt builds open-front collar without turtleneck, while tailored suit blazer uses flush V-lapels without floating V-parts
    const whitePolo = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: false,
      hasSleeves: true,
      sleeveFactor: 0.42,
      aspect: 1.05,
      garment: { title: 'White Navy-Trim Polo Shirt', category: 'Top' },
      garmentText: 'White Navy-Trim Polo Shirt',
    });
    expect(whitePolo.userData.hasStandingCollar).toBe(true);
    expect(whitePolo.userData.hasCollarLapels).toBe(true);
    expect(whitePolo.boundingBox.max.y).toBeGreaterThanOrEqual(1.535);
    expect(whitePolo.boundingBox.max.y).toBeLessThanOrEqual(1.555);

    const suitBlazer = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      aspect: 0.92,
      garment: { title: 'Light Grey Slim Fit Tailored Blazer', category: 'Outerwear' },
      garmentText: 'Light Grey Slim Fit Tailored Blazer',
    });
    // Tailored blazers now carry the trench-coat-style standing lapel collar band (Group 3, lapStandH 0.042 male; measured 1.560)
    // while still keeping the shirt preset collar system off.
    expect(suitBlazer.userData.hasStandingCollar).toBe(false);
    expect(suitBlazer.userData.hasCollarLapels).toBe(false);
    expect(suitBlazer.boundingBox.max.y).toBeLessThanOrEqual(1.58);

    // 4. Crew-neck T-shirt must NOT generate a standing shirt collar or lapels
    const crewTee = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: false,
      hasSleeves: true,
      sleeveFactor: 0.45,
      aspect: 1.0,
      garment: { title: 'Black Crew Neck T-Shirt', category: 'Top' },
      garmentText: 'Black Crew Neck T-Shirt',
    });
    expect(crewTee.userData.hasStandingCollar).toBe(false);
    expect(crewTee.userData.hasCollarLapels).toBe(false);
    expect(crewTee.boundingBox.max.y).toBeLessThanOrEqual(1.535);
  });

  test('2-piece tailored collars support presets, Open vs Buttoned/Tie modes, Group 3 collar group, snug anatomical neck fit, and under-blazer nesting', () => {
    // 1. Preset resolution & dedicated Group 3 collar geometry
    expect(resolveCollarPreset({ cutText: 'white navy-trim polo shirt', isPoloShirt: true })).toBe('polo_knit');
    expect(resolveCollarPreset({ cutText: 'striped oxford button-down shirt' })).toBe('oxford_button_down');
    expect(resolveCollarPreset({ cutText: 'lavender dress shirt' })).toBe('dress_spread');

    const oxfordOpen = createRealisticTopGeometry({
      isMale: true,
      garment: { title: 'Striped Oxford Button-Down Shirt', category: 'Top' },
      garmentText: 'Striped Oxford Button-Down Shirt',
      collarMode: 'auto',
      hasNecktie: false,
    });
    expect(oxfordOpen.userData.collarPreset).toBe('oxford_button_down');
    expect(oxfordOpen.userData.collarOpen).toBe(true);
    expect(oxfordOpen.userData.hasCollarButtons).toBe(true);
    const collarGroupOpen = oxfordOpen.groups.find((g) => g.materialIndex === 3);
    expect(collarGroupOpen).toBeTruthy();
    expect(collarGroupOpen.count).toBeGreaterThan(200);

    // 2. Equipping a necktie auto-buttons the collar (`collarOpen: false`) unless manually overridden to 'open'
    const oxfordWithTie = createRealisticTopGeometry({
      isMale: true,
      garment: { title: 'Striped Oxford Button-Down Shirt', category: 'Top' },
      garmentText: 'Striped Oxford Button-Down Shirt',
      collarMode: 'auto',
      hasNecktie: true,
    });
    expect(oxfordWithTie.userData.collarOpen).toBe(false);

    const manualOpenWithTie = createRealisticTopGeometry({
      isMale: true,
      garment: { title: 'Striped Oxford Button-Down Shirt', category: 'Top' },
      garmentText: 'Striped Oxford Button-Down Shirt',
      collarMode: 'open',
      hasNecktie: true,
    });
    expect(manualOpenWithTie.userData.collarOpen).toBe(true);

    // 3. Snug anatomical neck ring hugs GLB neck tightly (+3.6mm clearance, zero side/nape gap)
    const maleCrest = sampleAnatomicalNeckRing(1.540, Math.PI * 0.5, true, 0.0036);
    const femaleCrest = sampleAnatomicalNeckRing(1.450, Math.PI * 0.5, false, 0.0036);
    expect(maleCrest.rx).toBeLessThanOrEqual(0.082);
    expect(femaleCrest.rx).toBeLessThanOrEqual(0.064);

    // 4. Inner collared shirt under blazer stays marked isInnerLayer and strictly narrower than outerwear blazer
    const underShirt = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: false,
      hasOuterwear: true,
      hasSleeves: false,
      hasNecktie: true,
      collarMode: 'buttoned',
      layerOffset: 0.0045,
      garment: { title: 'Lavender Dress Shirt', category: 'Top' },
      garmentText: 'Lavender Dress Shirt',
    });
    const outerBlazer = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasSleeves: true,
      layerOffset: 0.016,
      garment: { title: 'Light Grey Slim Fit Tailored Blazer', category: 'Outerwear' },
      garmentText: 'Light Grey Slim Fit Tailored Blazer',
    });
    expect(underShirt.userData.isInnerLayer).toBe(true);
    // Blazers now carry the trench-coat-style standing lapel collar band as their Group 3 geometry.
    const blazerCollarGroup = outerBlazer.groups.find((g) => g.materialIndex === 3);
    expect(blazerCollarGroup).toBeTruthy();
    expect(blazerCollarGroup.count).toBeGreaterThan(200);
    expect(measureWidthAtYBand(underShirt, 1.32)).toBeLessThan(measureWidthAtYBand(outerBlazer, 1.32));
  });

  test('onBeforeCompile collar/lapel fold & contour morph pass emits watertight aLapelProfile attributes and patches THREE.ShaderLib.standard for shirts, blazers, and jackets', () => {
    const countActiveLapel = (geo) => {
      const attr = geo.attributes.aLapelProfile;
      expect(attr).toBeTruthy();
      expect(attr.itemSize).toBe(4);
      expect(attr.count).toBe(geo.attributes.position.count);
      let active = 0;
      let wing = 0;
      let stand = 0;
      let blazerLapel = 0;
      for (let i = 0; i < attr.count; i++) {
        const k = attr.getX(i);
        if (k > 0.20) active++;
        if (k >= 0.95) wing++;
        if (k > 0.35 && k < 0.55) stand++;
        if (Math.abs(k - 0.85) < 0.02) blazerLapel++;
      }
      return { active, wing, stand, blazerLapel };
    };

    // 1. Collared shirt (open vs buttoned): emits both stand (0.40) and wing (1.0) vertices in aLapelProfile
    const oxOpen = createRealisticTopGeometry({
      isMale: true,
      garment: { title: 'Striped Oxford Button-Down Shirt', category: 'Top' },
      garmentText: 'Striped Oxford Button-Down Shirt',
      collarMode: 'open',
    });
    const oxCounts = countActiveLapel(oxOpen);
    expect(oxCounts.stand).toBeGreaterThan(150);
    expect(oxCounts.wing).toBeGreaterThan(250);

    // Verify weld-seam displacement formula matches identically at stand(foldT=1.0) and wing(foldT=0.0)
    const testSpread = 0.0024;
    const testTipW = 0.85;
    const standCreaseX = testSpread * (0.35 * 1.0) * testTipW * 0.75;
    const wingCreaseX = testSpread * (0.35 + 0.65 * 0.0) * testTipW * 0.75;
    expect(Math.abs(standCreaseX - wingCreaseX)).toBeLessThan(1e-9);
    const wingCamberAtCrease = Math.sin(0.0 * Math.PI) * 0.0044;
    expect(Math.abs(wingCamberAtCrease)).toBeLessThan(1e-9);

    // 2. Tailored Blazer & Collared Jacket emit chest lapel (0.85) + back neck collar (0.45) vertices without extra Group 3
    const blazer = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasSleeves: true,
      garment: { title: 'Light Grey Slim Fit Tailored Blazer', category: 'Outerwear' },
      garmentText: 'Light Grey Slim Fit Tailored Blazer',
    });
    expect(blazer.userData.hasLapelOuterwear).toBe(true);
    const blazerCounts = countActiveLapel(blazer);
    expect(blazerCounts.blazerLapel).toBeGreaterThan(20);
    expect(blazerCounts.stand).toBeGreaterThan(10);

    const denimJacket = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasSleeves: true,
      garment: { title: 'Classic Indigo Denim Jacket', category: 'Outerwear' },
      garmentText: 'Classic Indigo Denim Jacket',
    });
    expect(denimJacket.userData.hasLapelOuterwear).toBe(true);
    expect(countActiveLapel(denimJacket).blazerLapel).toBeGreaterThan(20);

    // 3. Crew-neck T-shirt stays free of active collar/lapel shader vertices
    const crew = createRealisticTopGeometry({
      isMale: true,
      garment: { title: 'Black Crew Neck T-Shirt', category: 'Top' },
      garmentText: 'Black Crew Neck T-Shirt',
    });
    expect(crew.userData.hasLapelOuterwear).toBe(false);
    expect(countActiveLapel(crew).active).toBe(0);

    // 4. Config resolver & THREE.ShaderLib.standard GLSL chunk patching + uniform updates
    const shirtOpenCfg = resolveCollarLapelShaderConfig({ rawSlot: 'top', garmentText: 'Oxford Shirt', collarOpen: true });
    const shirtTieCfg = resolveCollarLapelShaderConfig({ rawSlot: 'top', garmentText: 'Oxford Shirt', collarOpen: false });
    const blazerCfg = resolveCollarLapelShaderConfig({ rawSlot: 'outerwear', garmentText: 'Tailored Blazer' });
    const hoodieCfg = resolveCollarLapelShaderConfig({ rawSlot: 'outerwear', garmentText: 'Plaid Hoodie', isHooded: true, hoodMode: 'on' });
    expect(shirtOpenCfg.kind).toBe(COLLAR_LAPEL_KINDS.SHIRT);
    expect(shirtOpenCfg.isOpen).toBe(1);
    expect(shirtTieCfg.isOpen).toBe(0);
    expect(blazerCfg.kind).toBe(COLLAR_LAPEL_KINDS.OUTERWEAR_LAPEL);
    expect(blazerCfg.lapelRoll).toBeGreaterThan(shirtOpenCfg.lapelRoll);
    expect(hoodieCfg.kind).toBe(COLLAR_LAPEL_KINDS.NONE);

    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff' });
    attachCollarLapelShader(mat, shirtOpenCfg);
    expect(mat.customProgramCacheKey()).toBe(COLLAR_LAPEL_CACHE_KEY);
    expect(typeof mat.onBeforeCompile).toBe('function');

    const mockShader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    mat.onBeforeCompile(mockShader, null);
    expect(mockShader.vertexShader).toContain('attribute vec4 aLapelProfile;');
    expect(mockShader.vertexShader).toContain('attribute vec2 aClothArc;');
    expect(mockShader.vertexShader).toContain('transformed += objectNormal');
    expect(mockShader.fragmentShader).toContain('vLapelViewNormal');
    expect(mockShader.fragmentShader).toContain('vClothMetres');
    expect(mockShader.fragmentShader).toContain('fwidth(vClothMetres');
    expect(mockShader.fragmentShader).toContain('reflectedLight.indirectDiffuse *= clAO;');
    expect(mockShader.uniforms.uCollarKind.value).toBe(COLLAR_LAPEL_KINDS.SHIRT);
    expect(mockShader.uniforms.uWeaveFreq.value).toBeGreaterThan(100);
    expect(patchCollarLapelShaderSource(mockShader)).toBe(true); // idempotent double-patch guard

    // Live uniform update without touching onBeforeCompile callback reference
    const hookRef = mat.onBeforeCompile;
    expect(updateCollarLapelUniforms(mat, shirtTieCfg)).toBe(true);
    expect(mat.onBeforeCompile).toBe(hookRef);
    expect(mockShader.uniforms.uIsOpen.value).toBe(0);
    expect(mockShader.uniforms.uCollarSpread.value).toBeLessThan(0);

    // 5. Metric arc-length weave attribute (aClothArc) & turned-under hem/collar thickness
    const arcAttr = oxOpen.attributes.aClothArc;
    expect(arcAttr).toBeTruthy();
    expect(arcAttr.itemSize).toBe(2);
    expect(arcAttr.count).toBe(oxOpen.attributes.position.count);
    expect(oxOpen.userData.hasTurnedUnderHem).toBe(true);
    expect(oxOpen.userData.hasCollarEdgeThickness).toBe(true);
    expect(blazer.userData.hasTurnedUnderHem).toBe(true);
    let hemReturnVerts = 0;
    const lpOx = oxOpen.attributes.aLapelProfile;
    for (let i = 0; i < lpOx.count; i++) {
      if (Math.abs(lpOx.getX(i) + 1.0) < 0.01 && lpOx.getY(i) >= 0.95) hemReturnVerts++;
    }
    expect(hemReturnVerts).toBeGreaterThan(30);
    // Vertical meridian arc distance advances monotonically from shoulder (0) to waist/hem (>0.4m)
    expect(arcAttr.getY(0)).toBe(0);
    expect(arcAttr.getY(26 * 41)).toBeGreaterThan(0.35);
    // Tucked shirt omits unnecessary turned-under bottom hem while keeping collar edge thickness
    const tuckedOx = createRealisticTopGeometry({
      isMale: true,
      isTucked: true,
      garment: { title: 'Striped Oxford Button-Down Shirt', category: 'Top' },
      garmentText: 'Striped Oxford Button-Down Shirt',
    });
    expect(tuckedOx.userData.hasTurnedUnderHem).toBe(false);
    expect(tuckedOx.userData.hasCollarEdgeThickness).toBe(true);
  });

  it('keeps Hebrew crewneck & V-neck tees non-collared, preserves banded short-sleeve UV remap, and avoids torso ballooning', () => {
    const crewText = 'חולצת טריקו שחורה קלאסית מכותנה עם צווארון עגול';
    const vNeckText = 'חולצת טריקו עם צווארון וי';
    const poloText = 'חולצת פולו עם צווארון קלאסי';

    expect(resolveCollarLapelShaderConfig({ rawSlot: 'top', garmentText: crewText })?.kind).toBe(
      COLLAR_LAPEL_KINDS.NONE
    );
    expect(resolveCollarLapelShaderConfig({ rawSlot: 'top', garmentText: vNeckText })?.kind).toBe(
      COLLAR_LAPEL_KINDS.NONE
    );
    expect(resolveCollarLapelShaderConfig({ rawSlot: 'top', garmentText: poloText })?.kind).toBe(
      COLLAR_LAPEL_KINDS.SHIRT
    );

    const traceStub = {
      u: [0.22, 0.20, 0.18, 0.16],
      v: [0.80, 0.72, 0.64, 0.56],
      perpU: [0.05, 0.05, 0.05, 0.05],
      perpV: [0.02, 0.02, 0.02, 0.02],
    };
    const teeGeo = createRealisticTopGeometry({
      isMale: true,
      hasSleeves: true,
      sleeveFactor: 0.42,
      garment: { title: crewText, category: 'Top' },
      garmentText: crewText,
      topUvLayout: {
        placketDetected: false,
        vTop: 0.88,
        vBot: 0.12,
        left: { hasBand: true, trace: traceStub },
        right: { hasBand: true, trace: traceStub },
      },
    });
    expect(teeGeo.userData.hasStandingCollar).toBe(false);
    expect(teeGeo.userData.hasCollarLapels).toBe(false);
    expect(teeGeo.userData.hasMappedSleeveUvs).toBe(false);

    // Snug male crewneck waist & front depth without 0.197m hip-floor balloon
    const waistWidth = measureWidthAtYBand(teeGeo, 1.14, 0.03);
    expect(waistWidth).toBeLessThan(0.360);
    const pos = teeGeo.attributes.position;
    let maxWaistZ = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (Math.abs(y - 1.14) <= 0.03) {
        maxWaistZ = Math.max(maxWaistZ, pos.getZ(i));
      }
    }
    expect(maxWaistZ).toBeLessThan(0.175);

    const poloGeo = createRealisticTopGeometry({
      isMale: true,
      hasSleeves: true,
      sleeveFactor: 0.42,
      garment: { title: poloText, category: 'Top' },
      garmentText: poloText,
    });
    expect(poloGeo.userData.hasStandingCollar).toBe(true);
    expect(poloGeo.userData.hasCollarLapels).toBe(true);
  });

  it('classifies crewnecks, V-necks, sweaters, stand-collar blouses, and collared shirts across all 14 languages', () => {
    const localesDir = path.resolve(process.cwd(), 'packages/i18n/locales');
    const altLocalesDir = path.resolve(process.cwd(), '../../packages/i18n/locales');
    const activeLocalesDir = fs.existsSync(localesDir) ? localesDir : altLocalesDir;
    const localeFiles = fs.readdirSync(activeLocalesDir).filter((f) => f.endsWith('.json')).sort();
    expect(localeFiles.length).toBe(13);

    const findKeys = (obj, wanted, out = {}) => {
      if (!obj || typeof obj !== 'object') return out;
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === 'string' && wanted.includes(k)) out[k] = v;
        else if (v && typeof v === 'object') findKeys(v, wanted, out);
      }
      return out;
    };

    const crewKeys = ['m_tshirt_black_crew', 'm_tshirt_white_crew', 'w_tshirt_white_crew', 'm_tshirt_navy', 'm_top_tee_black'];
    const nonCollaredKeys = ['m_sweater_shawl_knit', 'w_blouse_stand_collar'];
    const collaredKeys = ['m_top_oxford_white', 'w_shirt_buttondown_striped', 'm_shirt_dress_grey', 'm_polo_white', 'm_top_polo_navy'];

    for (const file of localeFiles) {
      const json = JSON.parse(fs.readFileSync(path.join(activeLocalesDir, file), 'utf8'));
      const found = findKeys(json, [...crewKeys, ...nonCollaredKeys, ...collaredKeys]);

      for (const key of crewKeys) {
        const title = found[key];
        expect(title).toBeTruthy();
        expect(isCollaredShirtText(title)).toBe(false);
        expect(isNonCollaredTopText(title)).toBe(true);
        expect(detectNecklineStyleFromText(title)).toBe('crew_neck');
        expect(resolveCollarLapelShaderConfig({ rawSlot: 'top', garmentText: title })?.kind).toBe(
          COLLAR_LAPEL_KINDS.NONE
        );
      }

      // Representative 3D build for m_tshirt_black_crew in every single locale
      const crewTitle = found.m_tshirt_black_crew;
      const crewGeo = createRealisticTopGeometry({
        isMale: true,
        hasSleeves: true,
        sleeveFactor: 0.42,
        garment: { title: crewTitle, category: 'Top' },
        garmentText: crewTitle,
      });
      expect(crewGeo.userData.hasStandingCollar).toBe(false);
      expect(crewGeo.userData.hasCollarLapels).toBe(false);

      for (const key of nonCollaredKeys) {
        const title = found[key];
        expect(title).toBeTruthy();
        expect(isCollaredShirtText(title)).toBe(false);
        expect(isNonCollaredTopText(title)).toBe(true);
        expect(resolveCollarLapelShaderConfig({ rawSlot: 'top', garmentText: title })?.kind).toBe(
          COLLAR_LAPEL_KINDS.NONE
        );
      }

      for (const key of collaredKeys) {
        const title = found[key];
        expect(title).toBeTruthy();
        expect(isCollaredShirtText(title)).toBe(true);
        expect(detectNecklineStyleFromText(title)).toBe('collared');
        expect(resolveCollarLapelShaderConfig({ rawSlot: 'top', garmentText: title })?.kind).toBe(
          COLLAR_LAPEL_KINDS.SHIRT
        );
      }
    }

    // V-neck tees across all 14 languages (13 locales + Korean)
    const vNeckSamples = [
      'Black V-Neck Cotton T-Shirt',
      'חולצת טריקו עם צווארון וי',
      'تي شيرت قطني بياقة V',
      'Schwarzes V-Ausschnitt T-Shirt',
      'Camiseta de algodón con cuello en V',
      'T-shirt en coton à col en V',
      'वी-नेक कॉटन टी-शर्ट',
      'T-shirt giro in cotone scollo a V',
      'コットンのVネックTシャツ',
      '브이넥 코튼 티셔츠',
      'Katoenen T-shirt met V-hals',
      'Camiseta de algodão gola V',
      'Хлопковая футболка с V-образным вырезом',
      '纯棉V领T恤',
    ];
    for (const vTitle of vNeckSamples) {
      expect(detectNecklineStyleFromText(vTitle)).toBe('v_neck');
      expect(isCollaredShirtText(vTitle)).toBe(false);
      expect(isNonCollaredTopText(vTitle)).toBe(true);
      const geo = createRealisticTopGeometry({
        isMale: true,
        hasSleeves: true,
        sleeveFactor: 0.42,
        necklineStyle: detectNecklineStyleFromText(vTitle),
        garment: { title: vTitle, category: 'Top' },
        garmentText: vTitle,
      });
      expect(geo.userData.hasStandingCollar).toBe(false);
      expect(geo.userData.hasCollarLapels).toBe(false);
    }

    // Korean (ko) crewneck & collared shirts + cross-language precedence edge cases
    expect(detectNecklineStyleFromText('크루넥 티셔츠')).toBe('crew_neck');
    expect(isCollaredShirtText('크루넥 티셔츠')).toBe(false);
    expect(isCollaredShirtText('옥스포드 셔츠')).toBe(true);
    expect(isCollaredShirtText('폴로 셔츠')).toBe(true);
    expect(isCollaredShirtText('قميص قطني بياقة دائرية')).toBe(false);
    expect(detectNecklineStyleFromText('قميص قطني بياقة دائرية')).toBe('crew_neck');
    expect(isCollaredShirtText('पोलो टी-शर्ट')).toBe(true);
    expect(detectNecklineStyleFromText('पोलो टी-शर्ट')).toBe('collared');
    expect(isCollaredShirtText('Mouwloos hemd')).toBe(false);
    expect(isCollaredShirtText('クルーネックTシャツ')).toBe(false);
    expect(isCollaredShirtText('ボタンダウンシャツ')).toBe(true);
    expect(isCollaredShirtText('圆领T恤')).toBe(false);
    expect(isCollaredShirtText('牛津衬衫')).toBe(true);
  });

  test('crew-neck T-shirt builds a round, snug neckband covering trapezius & collarbone and maps 3-stripe sleeves along the upper arm ridge', () => {
    const samples = 33;
    const makeBandWing = (u0, u1) => ({
      u: Array.from({ length: samples }, (_, k) => u0 + (u1 - u0) * (k / (samples - 1))),
      vTop: Array.from({ length: samples }, (_, k) => 0.82 - 0.12 * (k / (samples - 1))),
      vBandTop: Array.from({ length: samples }, (_, k) => 0.81 - 0.12 * (k / (samples - 1))),
      vBandBot: Array.from({ length: samples }, (_, k) => 0.76 - 0.12 * (k / (samples - 1))),
      vBot: Array.from({ length: samples }, (_, k) => 0.62 - 0.10 * (k / (samples - 1))),
      hasBand: true,
      hasDetail: true,
    });
    const adidasLayout = {
      uTorsoL: 0.18,
      uTorsoR: 0.81,
      uTorsoCenter: 0.495,
      uTorsoHalf: 0.296,
      vTorsoTop: 0.96,
      vTorsoBot: 0.03,
      hasHangingSleeves: false,
      isColorBlockedSleeves: false,
      hasSleeveDetail: true,
      placketDetected: false,
      left: makeBandWing(0.18, 0.06),
      right: makeBandWing(0.81, 0.94),
    };

    for (const isMale of [true, false]) {
      const geo = createRealisticTopGeometry({
        isMale,
        isOuterwear: false,
        hasSleeves: true,
        sleeveFactor: 0.42,
        aspect: 1.02,
        topUvLayout: adidasLayout,
        garment: { title: 'חולצת טריקו שחורה קלאסית מכותנה עם צווארון עגול', category: 'Top' },
        garmentText: 'חולצת טריקו שחורה קלאסית מכותנה עם צווארון עגול',
      });

      expect(geo.userData.hasStandingCollar).toBe(false);
      expect(geo.userData.hasCollarLapels).toBe(false);
      expect(geo.userData.hasCollarEdgeThickness).toBe(true);
      expect(geo.userData.hasMappedSleeveUvs).toBe(true);

      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      // Top collar rim row i = 0 (j = 0..44)
      const yBack = pos.getY(0);
      const zBack = pos.getZ(0);
      const xSideR = pos.getX(33); // theta = +pi/2
      const ySideR = pos.getY(33);
      const yFront = pos.getY(22); // theta = 0
      const zFront = pos.getZ(22);

      // 1. Snug at back & sides of neck (covering 100% of trapezius), comfortable scoop over collarbone in front
      expect(yBack).toBeGreaterThanOrEqual(isMale ? 1.531 : 1.444);
      expect(zBack).toBeLessThanOrEqual(isMale ? -0.071 : -0.029);
      expect(xSideR).toBeLessThan(isMale ? 0.100 : 0.072);
      expect(ySideR).toBeGreaterThan(yFront + (isMale ? 0.040 : 0.024));
      expect(yBack - yFront).toBeGreaterThanOrEqual(isMale ? 0.050 : 0.028);
      expect(zFront).toBeGreaterThanOrEqual(isMale ? 0.072 : 0.065);
      expect(zFront).toBeLessThanOrEqual(isMale ? 0.090 : 0.082);

      // 2. True round/elliptical collar opening at ±45° (j = 16 & j = 28), not a square superellipse
      const czMid = isMale ? 0.0 : 0.019;
      for (const jDiag of [16, 28]) {
        const xd = pos.getX(jDiag);
        const zd = pos.getZ(jDiag) - czMid;
        const ellNorm = (xd / xSideR) ** 2 + (zd / (zFront - czMid)) ** 2;
        expect(ellNorm).toBeGreaterThan(0.72);
        expect(ellNorm).toBeLessThan(1.16);
      }

      // 3. Left-chest Adidas logo zone (x ≈ +0.08m, y ≈ 1.38m on male) maps onto u ∈ [0.58, 0.65], v ∈ [0.68, 0.77]
      if (isMale) {
        let foundLogoZone = false;
        for (let i = 0; i < geo.userData.armscyeMeta.torsoVertCount; i++) {
          if (pos.getZ(i) > 0.06 && Math.abs(pos.getX(i) - 0.08) < 0.022 && Math.abs(pos.getY(i) - 1.39) < 0.025) {
            const u = uv.getX(i);
            const v = uv.getY(i);
            if (u >= 0.57 && u <= 0.66 && v >= 0.68 && v <= 0.77) {
              foundLogoZone = true;
              break;
            }
          }
        }
        expect(foundLogoZone).toBe(true);
      }

      // 4. Native banded short-sleeve UVs: upper ridge samples [vBandBot..vBandTop], underarm samples < vBandBot,
      //    and 100% of sleeve triangles belong to Group 0 (frontIndices) so backMat never overwrites stripes
      const { torsoVertCount, sleeveEndVertCount } = geo.userData.armscyeMeta;
      const stride = 24;
      const nySlv = (sleeveEndVertCount - torsoVertCount) / (2 * stride) - 1;
      expect(Number.isInteger(nySlv)).toBe(true);
      const midRing = Math.floor(nySlv * 0.6);
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const base = torsoVertCount + sideIdx * (nySlv + 1) * stride + midRing * stride;
        const vRidgeTop = uv.getY(base + 9); // start of 3-stripe band
        const vRidgeMid = uv.getY(base + 12); // exact upper ridge center (alpha = 0)
        const vRidgeBot = uv.getY(base + 15); // bottom of 3-stripe band
        const vArmpit = uv.getY(base + 0); // hidden underarm seam
        expect(vRidgeTop).toBeGreaterThan(vRidgeMid);
        expect(vRidgeMid).toBeGreaterThan(vRidgeBot);
        expect(vArmpit).toBeLessThan(vRidgeBot);
      }

      const idxArr = geo.index.array;
      const group0End = geo.groups[0].start + geo.groups[0].count;
      for (let t = group0End; t < idxArr.length; t++) {
        const vIdx = idxArr[t];
        expect(vIdx < torsoVertCount || vIdx >= sleeveEndVertCount).toBe(true);
      }
    }
  });

  test('bandana builds a snug full-crown wrap with rear knot/flap/tails and clamped opaque UVs, headband stays open-crown, and headscarf clears skull', () => {
    // 1. Multilingual classification checks
    const bandanaTitles = ['Black Paisley Bandana', 'Do-Rag', 'בנדנה שחורה', 'バンダナ'];
    for (const title of bandanaTitles) {
      const geo = createRealisticHeadwearGeometry({
        isMale: true,
        aspect: 1.0,
        garment: { title, category: 'Accessories', sub_category: 'Scarves & Wraps' },
        garmentText: title,
      });
      expect(geo.userData.hatKind).toBe('bandana');
    }

    const headbandTitles = ['Athletic Headband', 'Cotton Sweatband', 'סרט ראש', 'ヘアバンド'];
    for (const title of headbandTitles) {
      const geo = createRealisticHeadwearGeometry({
        isMale: true,
        aspect: 1.0,
        garment: { title, category: 'Headwear' },
        garmentText: title,
      });
      expect(geo.userData.hatKind).toBe('headband');
    }

    for (const title of ['Silk Headscarf', 'מטפחת ראש']) {
      const geo = createRealisticHeadwearGeometry({
        isMale: true,
        aspect: 1.0,
        garment: { title, category: 'Headwear' },
        garmentText: title,
      });
      expect(geo.userData.hatKind).toBe('headscarf');
      expect(geo.boundingBox.max.y).toBeGreaterThan(1.785);
    }

    // 2. Triangular paisley bandana mask (wide near top v=1, narrow V-tip near bottom v=0)
    const triMask = makeSyntheticMask({
      nx: 40,
      ny: 80,
      runsAtFrac: (frac, nx) => {
        // Note in runsByRow row 0 is v=1 (top); frac increases from top (0) to bottom (1)
        const v = 1 - frac;
        if (v > 0.90 || v < 0.14) return [];
        const halfFrac = 0.44 * clamp((v - 0.14) / 0.76, 0.08, 1.0);
        const l = Math.max(0, Math.floor((0.5 - halfFrac) * nx));
        const r = Math.min(nx, Math.ceil((0.5 + halfFrac) * nx));
        return r - l >= 2 ? [[l, r]] : [];
      },
    });
    function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

    const bandanaGeo = createRealisticHeadwearGeometry({
      isMale: true,
      aspect: 1.05,
      shellMask: triMask,
      garment: { title: 'Black Paisley Bandana', category: 'Accessory' },
      garmentText: 'Black Paisley Bandana',
    });
    const bdBox = bandanaGeo.boundingBox;
    const bdWidth = bdBox.max.x - bdBox.min.x;
    expect(bdBox.max.y).toBeGreaterThan(1.782); // Clears retracted male skull top (1.7736) cleanly
    expect(bdBox.min.y).toBeLessThan(1.64); // Includes rear hanging tails & nape drape flap
    expect(bdBox.min.z).toBeLessThan(-0.10); // Rear knot + tails extend past occiput (-0.089)
    expect(bdWidth).toBeLessThan(0.185); // Snug to skull (NOT a >0.24m tire)
    // All front brow vertices stay strictly above eyes (y > 1.682)
    const bdPos = bandanaGeo.attributes.position;
    const bdUv = bandanaGeo.attributes.uv;
    for (let i = 0; i < bdPos.count; i++) {
      if (bdPos.getZ(i) > 0.09) {
        expect(bdPos.getY(i)).toBeGreaterThan(1.682);
      }
      // Every UV lies strictly inside opaque triangular rows of triMask
      const u = bdUv.getX(i);
      const v = bdUv.getY(i);
      const [uMin, uMax] = sampleOpaqueUSpan(triMask, v, 'full');
      expect(u).toBeGreaterThanOrEqual(uMin);
      expect(u).toBeLessThanOrEqual(uMax);
    }

    // 3. Open-crown headband keeps crown apex hair (y > 1.745) open & uncovered
    const headbandGeo = createRealisticHeadwearGeometry({
      isMale: true,
      aspect: 1.0,
      shellMask: triMask,
      garment: { title: 'Black Paisley Headband', category: 'Headwear' },
      garmentText: 'Black Paisley Headband',
    });
    const hbBox = headbandGeo.boundingBox;
    const hbWidth = hbBox.max.x - hbBox.min.x;
    expect(hbBox.max.y).toBeLessThan(1.745); // Leaves top avatar hair completely uncovered!
    expect(hbBox.min.z).toBeLessThan(-0.10); // Rear knot & tails present
    expect(hbWidth).toBeLessThan(0.185); // Snug forehead & hair wrap
    const hbPos = headbandGeo.attributes.position;
    for (let i = 0; i < hbPos.count; i++) {
      if (hbPos.getZ(i) > 0.08) {
        expect(hbPos.getY(i)).toBeGreaterThan(1.680);
        expect(hbPos.getY(i)).toBeLessThan(1.735);
      }
    }

    // 4. Explicit bandanaStyle override switches any bandana/headband cleanly between folded and full-crown
    const foldedOverride = createRealisticHeadwearGeometry({
      isMale: true,
      aspect: 1.05,
      shellMask: triMask,
      garment: { title: 'Black Paisley Bandana', category: 'Accessory' },
      garmentText: 'Black Paisley Bandana',
      bandanaStyle: 'folded',
    });
    expect(foldedOverride.userData.hatKind).toBe('headband');
    expect(foldedOverride.boundingBox.max.y).toBeLessThan(1.745);

    const fullOverride = createRealisticHeadwearGeometry({
      isMale: true,
      aspect: 1.0,
      shellMask: triMask,
      garment: { title: 'Cotton Headband', category: 'Headwear' },
      garmentText: 'Cotton Headband',
      bandanaStyle: 'full',
    });
    expect(fullOverride.userData.hatKind).toBe('bandana');
    expect(fullOverride.boundingBox.max.y).toBeGreaterThan(1.782);
  });

  test('hijab classifies distinctly from headscarf/bandana/cap, builds anatomical cranial+neck+shoulder+chest shell with open face frame, and satisfies strict shared UV contract', () => {
    // 1. Multilingual hijab classification
    const hijabTitles = [
      'Black Chiffon Hijab',
      'Silk Hijab Headscarf',
      'Navy Khimar',
      'Emerald Shayla',
      'Modest Niqab',
      'Black Chador',
      "חיג'אב משי שחור",
      'حجاب شيفون',
      'хиджаб шелковый',
      '히잡 스카프',
      'ヒジャブ',
    ];
    for (const title of hijabTitles) {
      const geo = createRealisticHeadwearGeometry({
        isMale: false,
        garment: { title, category: 'Headwear' },
        garmentText: title,
      });
      expect(geo.userData.hatKind).toBe('hijab');
    }

    // Sub-category classification & caption neck-cover immunity against legionnaire override
    expect(
      createRealisticHeadwearGeometry({
        isMale: false,
        garment: { title: 'Headwear', sub_category: 'Hijab', caption: 'modest wrap with full neck cover' },
      }).userData.hatKind
    ).toBe('hijab');

    // Non-regression of non-hijab headwear kinds
    expect(createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Silk Headscarf' }).userData.hatKind).toBe('headscarf');
    expect(createRealisticHeadwearGeometry({ isMale: false, garmentText: 'מטפחת ראש' }).userData.hatKind).toBe('headscarf');
    expect(createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Velvet Turban' }).userData.hatKind).toBe('headscarf');
    expect(createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Black Paisley Bandana' }).userData.hatKind).toBe('bandana');
    expect(createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Knit Beanie' }).userData.hatKind).toBe('beanie');
    expect(createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Navy Baseball Cap' }).userData.hatKind).toBe('baseball_cap');

    // 2. Anatomical geometry, open face frame, finite attributes, outward normals & strict UV contract
    for (const isMale of [false, true]) {
      const geo = createRealisticHeadwearGeometry({
        isMale,
        garment: { title: 'Floral Chiffon Hijab', sub_category: 'Hijab' },
        garmentText: 'Floral Chiffon Hijab',
      });
      expect(geo.userData.hatKind).toBe('hijab');
      expect(geo.groups[0].count).toBeGreaterThan(0);
      expect(geo.groups[1].count).toBe(0);

      const pos = geo.getAttribute('position');
      const norm = geo.getAttribute('normal');
      const uv = geo.getAttribute('uv');
      expect(pos.count).toBeGreaterThan(600);
      expect(norm.count).toBe(pos.count);
      expect(uv.count).toBe(pos.count);

      const box = geo.boundingBox;
      const minY = box.min.y;
      const maxY = box.max.y;
      const widthX = box.max.x - box.min.x;
      // Full head/neck/chest vertical span
      expect(maxY).toBeGreaterThan(isMale ? 1.805 : 1.705);
      expect(minY).toBeLessThan(isMale ? 1.36 : 1.28);
      // Shoulder-covering natural silhouette (covers GLB deltoids) & smooth rounded back
      expect(widthX).toBeGreaterThanOrEqual(isMale ? 0.50 : 0.44);
      expect(widthX).toBeLessThanOrEqual(isMale ? 0.62 : 0.54);
      let headMinZ = Infinity;
      const headYThresh = isMale ? 1.58 : 1.48;
      for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) >= headYThresh) {
          headMinZ = Math.min(headMinZ, pos.getZ(i));
        }
      }
      expect(headMinZ).toBeLessThan(isMale ? -0.068 : -0.072);
      expect(headMinZ).toBeGreaterThan(-0.095);
      expect(box.max.z).toBeGreaterThan(isMale ? 0.160 : 0.145);

      const eyeMidY = isMale ? 1.665 : 1.568;
      const noseMouthLoY = isMale ? 1.585 : 1.495;
      const hemStart = geo.userData.hijabHemVertStart;
      expect(Number.isFinite(hemStart)).toBe(true);
      let faceApertureMinX = Infinity;
      let hemVertCount = 0;
      let bodyVertCount = 0;
      let crownUpNormalSum = 0;
      let chestFrontNormalSum = 0;
      let backNormalSum = 0;
      let rearBandMinX = Infinity;
      let rearBandMaxX = -Infinity;

      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const nx = norm.getX(i);
        const ny = norm.getY(i);
        const nz = norm.getZ(i);
        const u = uv.getX(i);
        const v = uv.getY(i);

        expect(Number.isFinite(x)).toBe(true);
        expect(Number.isFinite(y)).toBe(true);
        expect(Number.isFinite(z)).toBe(true);
        expect(Number.isFinite(nx)).toBe(true);
        expect(Number.isFinite(ny)).toBe(true);
        expect(Number.isFinite(nz)).toBe(true);
        expect(Number.isFinite(u)).toBe(true);
        expect(Number.isFinite(v)).toBe(true);
        expect(Math.hypot(nx, ny, nz)).toBeGreaterThan(0.9);

        // Open anterior face aperture: zero vertices occluding eyes/nose/mouth center
        if (y >= noseMouthLoY && y <= eyeMidY + 0.025 && z > 0.09) {
          expect(Math.abs(x)).toBeGreaterThan(0.042);
          faceApertureMinX = Math.min(faceApertureMinX, Math.abs(x));
        }

        // Strict shared UV contract
        expect(u).toBeGreaterThanOrEqual(0.05);
        expect(u).toBeLessThanOrEqual(0.95);
        if (i >= hemStart) {
          // Bottom-most hem / lace-trim edge band ONLY
          expect(v).toBeGreaterThanOrEqual(0.02);
          expect(v).toBeLessThanOrEqual(0.16);
          hemVertCount++;
        } else {
          // ALL primary cloth vertices (crown, back, sides, face-frame rim, neck, shoulders, chest)
          expect(v).toBeGreaterThanOrEqual(0.18);
          expect(v).toBeLessThanOrEqual(0.95);
          bodyVertCount++;
        }

        if (y > maxY - 0.012) crownUpNormalSum += ny;
        if (z > 0.12 && y < minY + 0.12) chestFrontNormalSum += nz;
        if (z < headMinZ + 0.015 && y >= headYThresh) backNormalSum += nz;
        if (z <= headMinZ + 0.025 && y >= headYThresh) {
          rearBandMinX = Math.min(rearBandMinX, x);
          rearBandMaxX = Math.max(rearBandMaxX, x);
        }
      }

      expect(faceApertureMinX).toBeLessThan(0.085);
      expect(hemVertCount).toBeGreaterThan(20);
      expect(bodyVertCount).toBeGreaterThan(500);
      expect(crownUpNormalSum).toBeGreaterThan(0);
      expect(chestFrontNormalSum).toBeGreaterThan(0);
      expect(backNormalSum).toBeLessThan(0);
      // Rounded occiput (smooth lateral width near the back dome, never pinched to a corner fin)
      expect(rearBandMaxX - rearBandMinX).toBeGreaterThan(0.09);

      // GLB-backed anatomical verification: clear avatar skull + hair cleanly above brow hairline and behind occiput
      const glbFile = isMale ? 'avatar_male_1.glb' : 'avatar_female_1.glb';
      const glbPath = path.resolve(__dirname, '../../../public/models', glbFile);
      const glbBuf = fs.readFileSync(glbPath);
      const jl = glbBuf.readUInt32LE(12);
      const gltf = JSON.parse(glbBuf.toString('utf8', 20, 20 + jl));
      const bin = glbBuf.subarray(20 + jl + 8);
      let glbHairMaxY = -Infinity;
      let glbHairMinZ = Infinity;
      let glbCrownMaxZ = -Infinity;
      const yHairline = isMale ? 1.715 : 1.615;
      for (const m of gltf.meshes || []) {
        for (const pr of m.primitives || []) {
          const mat = pr.material != null ? gltf.materials[pr.material]?.name || '' : '';
          if (!/skin3|hair/i.test(mat)) continue;
          const acc = gltf.accessors[pr.attributes.POSITION];
          const bv = gltf.bufferViews[acc.bufferView];
          const offB = (bv.byteOffset || 0) + (acc.byteOffset || 0);
          const arr = new Float32Array(bin.buffer, bin.byteOffset + offB, acc.count * 3);
          const isHair = /hair/i.test(mat);
          for (let i = 0; i < arr.length; i += 3) {
            const x = arr[i], y = arr[i + 1], z = arr[i + 2];
            if (isHair) {
              if (y > glbHairMaxY) glbHairMaxY = y;
              if (z < glbHairMinZ) glbHairMinZ = z;
            }
            if (y >= yHairline && Math.abs(x) < 0.09) {
              if (z > glbCrownMaxZ) glbCrownMaxZ = z;
            }
          }
        }
      }
      expect(maxY).toBeGreaterThan(glbHairMaxY + 0.008);
      expect(headMinZ).toBeLessThan(glbHairMinZ - 0.008);
      let hijabUpperFrontZ = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) >= yHairline && Math.abs(pos.getX(i)) < 0.06) {
          hijabUpperFrontZ = Math.max(hijabUpperFrontZ, pos.getZ(i));
        }
      }
      expect(hijabUpperFrontZ).toBeGreaterThan(glbCrownMaxZ + 0.005);

      // Shoulder-to-shoulder arch drape (no vertical skirting) & watertight cranial morph tracking
      const jBack = 0;
      const jFront = 24;
      const jRight = 36;
      const yHemFront = pos.getY(hemStart + jFront);
      const yHemBack = pos.getY(hemStart + jBack);
      const yHemSide = pos.getY(hemStart + jRight);
      expect(yHemSide).toBeGreaterThan(yHemFront + 0.075);
      expect(yHemSide).toBeGreaterThan(yHemBack + 0.055);

      const p1Verts = 25 * 49;
      const xRing12 = pos.getX(p1Verts + 12 * 49 + jRight);
      const xRing15 = pos.getX(p1Verts + 15 * 49 + jRight);
      const xRing18 = pos.getX(p1Verts + 18 * 49 + jRight);
      expect(xRing18).toBeGreaterThan(xRing15 + 0.012);
      expect(xRing15).toBeGreaterThan(xRing12 + 0.020);

      // Watertight back pole + cranial morph weight=1 so skull tall/short morphs never open crown hole
      const backPoleStart = 24 * 49;
      const dWt = geo.attributes.deformWeight;
      for (let j = 0; j <= 48; j++) {
        const idxPole = backPoleStart + j;
        expect(Math.hypot(pos.getX(idxPole), pos.getY(idxPole) - (isMale ? 1.676 : 1.576))).toBeLessThan(1e-4);
        expect(dWt.getX(idxPole)).toBe(1.0);
      }
      for (let k = 0; k < pos.count; k++) {
        expect(dWt.getX(k)).toBe(1.0);
      }

      // Hood-to-drape weld: back seam closed identically across Part 2 & collar overlaps Part 1 around 360° neck/nape
      for (let row = 0; row <= 18; row++) {
        const ia = p1Verts + row * 49;
        const ib = ia + 48;
        expect(Math.hypot(pos.getX(ia) - pos.getX(ib), pos.getY(ia) - pos.getY(ib), pos.getZ(ia) - pos.getZ(ib))).toBeLessThan(1e-5);
      }
      for (let j = 0; j <= 48; j++) {
        const idx = p1Verts + j;
        const cx = pos.getX(idx);
        const cy = pos.getY(idx);
        const cz = pos.getZ(idx);
        const yCenter = isMale ? 1.676 : 1.576;
        const zCenter = isMale ? 0.046 : 0.040;
        const rxH = (isMale ? 0.102 : 0.098) + 0.004;
        const ryB = isMale ? 0.126 : 0.123;
        const rzH = cz >= zCenter ? ((isMale ? 0.125 : 0.122) + 0.004) : ((isMale ? 0.128 : 0.120) + 0.004);
        const r2 = (cx / rxH) ** 2 + ((cz - zCenter) / rzH) ** 2;
        const yEllip = yCenter - ryB * Math.sqrt(Math.max(0, 1 - r2));
        expect(cy).toBeGreaterThanOrEqual(yEllip + 0.015);
      }
    }
  });

  test('armpit bralette SDF stays inside torso bounds and retractCoveredAvatarSkin preserves straight hair under hijab', () => {
    expect(MODERN_UNDERWEAR_CACHE_KEY).toBe('dressapp-modern-bikini-v5');
    const mockShader = {
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>',
    };
    expect(patchModernUnderwearShaderSource(mockShader)).toBe(true);
    expect(mockShader.fragmentShader).toContain('float braMaxX = mix(0.148, 0.156, frontW);');
    expect(mockShader.fragmentShader).not.toContain('ax - 0.180');

    // Mathematical verification of SDF at female armpit (inner arm ax=0.168) vs bust (ax=0.12)
    const evalBraAxDiff = (ax, frontW) => ax - (0.148 * (1 - frontW) + 0.156 * frontW);
    expect(evalBraAxDiff(0.168, 0.5)).toBeGreaterThan(0.014); // Zero bralette spill on inner arm
    expect(evalBraAxDiff(0.120, 1.0)).toBeLessThan(-0.03); // Full bust coverage on torso

    // Hair retraction & skull preservation in retractCoveredAvatarSkin when wearing hijab
    const hairGeo = new THREE.BufferGeometry();
    hairGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          0.084, 1.60, -0.064, // Hair vertex retracted inward toward skull center
          0.000, 1.68, 0.050,
        ],
        3,
      ),
    );
    retractCoveredAvatarSkin(
      hairGeo,
      { hasHijab: true, hasHeadwear: true },
      false,
      'MBLab_human_female',
      'MBLab_hair',
    );
    const hp = hairGeo.attributes.position;
    expect(Math.abs(hp.getX(0))).toBeLessThan(0.05);
    expect(hp.getZ(0)).toBeGreaterThan(-0.02);

    const skullGeo = new THREE.BufferGeometry();
    skullGeo.setAttribute('position', new THREE.Float32BufferAttribute([0.065, 1.65, 0.120], 3));
    retractCoveredAvatarSkin(
      skullGeo,
      { hasHijab: true, hasHeadwear: true },
      false,
      'MBLab_human_female',
      'MBLab_skin3',
    );
    const sp = skullGeo.attributes.position;
    expect(sp.getX(0)).toBeCloseTo(0.065, 5);
    expect(sp.getY(0)).toBeCloseTo(1.65, 5);
    expect(sp.getZ(0)).toBeCloseTo(0.120, 5);
  });

  test('trousers crotch saddle UVs resolve to unified pelvis rows on high-split photo masks and maintain front-to-back perineal bridge', () => {
    const highSplitMask = makeSyntheticMask({
      nx: 40,
      ny: 80,
      runsAtFrac: (f, nx) => {
        if (f < 0.05 || f > 0.96) return [];
        // High split at f = 0.24 (v = 0.76): lower rows have central transparent leg gap
        if (f <= 0.24) return [[Math.round(nx * 0.20), Math.round(nx * 0.80)]];
        return [
          [Math.round(nx * 0.16), Math.round(nx * 0.41)],
          [Math.round(nx * 0.59), Math.round(nx * 0.84)],
        ];
      },
    });

    for (const isMale of [true, false]) {
      const yCrotch = isMale ? 0.86 : 0.82;
      const geo = createRealisticBottomGeometry({
        isMale,
        isSkirt: false,
        isShorts: false,
        shellMask: highSplitMask,
        garmentText: 'straight regular denim trousers',
      });
      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      // Saddle vertices sit immediately after pelvis (17*49=833) and both leg tubes (2*26*29=1508)
      const saddleStart = 17 * 49 + 2 * 26 * 29;
      expect(pos.count).toBeGreaterThan(saddleStart + 80);

      let minSaddleY = Infinity;
      let minSaddleZ = Infinity;
      let maxSaddleZ = -Infinity;
      for (let i = saddleStart; i < pos.count; i++) {
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const u = uv.getX(i);
        const v = uv.getY(i);
        minSaddleY = Math.min(minSaddleY, y);
        minSaddleZ = Math.min(minSaddleZ, z);
        maxSaddleZ = Math.max(maxSaddleZ, z);
        // Must resolve v into unified pre-split pelvis rows (f <= 0.24 => v >= 0.76) so u is valid fabric
        expect(v).toBeGreaterThanOrEqual(0.755);
        expect(u).toBeGreaterThanOrEqual(0.20);
        expect(u).toBeLessThanOrEqual(0.80);
      }
      expect(minSaddleY).toBeLessThan(yCrotch - 0.025);
      expect(maxSaddleZ).toBeGreaterThan(0.10);
      expect(minSaddleZ).toBeLessThan(-0.085);
    }
  });

  test('female hips_wide (0.8) and regular/wide trousers avoid lateral hip spikes and excessive side bulges', () => {
    const regularFemale = createRealisticBottomGeometry({
      isMale: false,
      isSkirt: false,
      isShorts: false,
      fitProfile: { fit: 'regular' },
      garmentText: 'regular straight pants',
    });
    // Base female pelvis side half-width at y = 0.88..0.92 stays compact vs ~0.180 skin radius
    const regularHipWidth = measureWidthAtYBand(regularFemale, 0.90);
    expect(regularHipWidth).toBeLessThan(0.402);

    const glbPath = path.resolve(__dirname, '../../../public/models/avatar_female_1.glb');
    const buf = fs.readFileSync(glbPath);
    const jl = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jl));
    const bin = buf.subarray(20 + jl + 8);
    const readVec3 = (accIdx) => {
      const acc = gltf.accessors[accIdx];
      const out = new Float32Array(acc.count * 3);
      if (acc.bufferView != null) {
        const bv = gltf.bufferViews[acc.bufferView];
        const off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
        const st = bv.byteStride || 12;
        for (let i = 0; i < acc.count; i++) {
          out[i * 3] = bin.readFloatLE(off + i * st);
          out[i * 3 + 1] = bin.readFloatLE(off + i * st + 4);
          out[i * 3 + 2] = bin.readFloatLE(off + i * st + 8);
        }
      }
      if (acc.sparse) {
        const sp = acc.sparse;
        const ibv = gltf.bufferViews[sp.indices.bufferView];
        const ioff = (ibv.byteOffset || 0) + (sp.indices.byteOffset || 0);
        const csz = sp.indices.componentType === 5125 ? 4 : sp.indices.componentType === 5123 ? 2 : 1;
        const vbv = gltf.bufferViews[sp.values.bufferView];
        const voff = (vbv.byteOffset || 0) + (sp.values.byteOffset || 0);
        for (let i = 0; i < sp.count; i++) {
          const idx = csz === 4 ? bin.readUInt32LE(ioff + i * 4) : csz === 2 ? bin.readUInt16LE(ioff + i * 2) : bin.readUInt8(ioff + i);
          out[idx * 3] = bin.readFloatLE(voff + i * 12);
          out[idx * 3 + 1] = bin.readFloatLE(voff + i * 12 + 4);
          out[idx * 3 + 2] = bin.readFloatLE(voff + i * 12 + 8);
        }
      }
      return out;
    };

    const scene = new THREE.Group();
    const inf = { hips_wide: 0.8 };
    const morphedSkinPts = [];
    for (const m of gltf.meshes || []) {
      for (const pr of m.primitives || []) {
        const baseArr = readVec3(pr.attributes.POSITION);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(baseArr, 3));
        geo.morphTargetsRelative = true;
        const dict = {};
        const mPos = [];
        const names = m.extras?.targetNames || pr.extras?.targetNames || [];
        (pr.targets || []).forEach((tgt, ti) => {
          if (tgt.POSITION == null) return;
          const tName = names[ti] || `t_${ti}`;
          dict[tName] = ti;
          mPos.push(new THREE.BufferAttribute(readVec3(tgt.POSITION), 3));
        });
        geo.morphAttributes = { position: mPos };
        const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
        mesh.morphTargetDictionary = dict;
        scene.add(mesh);

        const tiHips = dict.hips_wide;
        const dHips = tiHips != null ? mPos[tiHips].array : null;
        for (let i = 0; i < baseArr.length; i += 3) {
          const mx = baseArr[i] + (dHips ? inf.hips_wide * dHips[i] : 0);
          const my = baseArr[i + 1] + (dHips ? inf.hips_wide * dHips[i + 1] : 0);
          if (my >= 0.78 && my <= 0.96 && Math.abs(mx) < 0.28) {
            morphedSkinPts.push([Math.abs(mx), my]);
          }
        }
      }
    }

    const femaleField = buildAvatarMorphField(scene, { isMale: false });
    const morphedPants = applyAvatarMorphsToGeometry(regularFemale, femaleField, inf, {
      exactLowerBody: true,
    });
    const mPosAttr = morphedPants.attributes.position;
    let prevPantOx = null;
    for (const y of [0.82, 0.84, 0.86, 0.88, 0.90, 0.92, 0.94]) {
      let pantOx = 0;
      for (let i = 0; i < mPosAttr.count; i++) {
        if (Math.abs(mPosAttr.getY(i) - y) <= 0.015) {
          pantOx = Math.max(pantOx, Math.abs(mPosAttr.getX(i)));
        }
      }
      let skinOx = 0;
      for (const [ax, ay] of morphedSkinPts) {
        if (Math.abs(ay - y) <= 0.012) skinOx = Math.max(skinOx, ax);
      }
      const sideClear = pantOx - skinOx;
      expect(sideClear).toBeGreaterThanOrEqual(0.005);
      expect(sideClear).toBeLessThanOrEqual(0.024);
      if (prevPantOx != null) {
        expect(Math.abs(pantOx - prevPantOx)).toBeLessThanOrEqual(0.016);
      }
      prevPantOx = pantOx;
    }
    expect(DEFAULT_TORSO_FEMALE.length).toBeGreaterThan(0);
  });
});
