import {
  buildUnicodeTermRegex,
  hasUnicodeTerm,
  unicodeBoundaryRegex,
} from '../unicodeMatch';
import {
  resolveGarmentLength,
  extractApparelSilhouetteProfile,
  createRealisticDressGeometry,
  createRealisticBottomGeometry,
} from '../garmentBuilder3D';
import { resolveBottomLength } from '../garmentSilhouette';
import { resolveGarmentTemplate } from '../garmentTemplatesCatalog';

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

  test('routes dress and bottom slots to parametric builders in resolveGarmentTemplate', () => {
    expect(resolveGarmentTemplate({ rawSlot: 'dress', garmentText: 'Pencil Maxi Dress' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'bottom', garmentText: 'חצאית מקסי קטיפה בורדו' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'bottom', garmentText: 'Denim Jeans Pants' })).toBeNull();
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
});
