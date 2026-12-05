import { synthesizeBackFabricData } from '../garmentSilhouette';

function makeRgbaCanvas(w, h, bg = [220, 212, 200, 0]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    data[p * 4] = bg[0];
    data[p * 4 + 1] = bg[1];
    data[p * 4 + 2] = bg[2];
    data[p * 4 + 3] = bg[3];
  }
  return data;
}

describe('synthesizeBackFabricData pattern preservation & detail removal', () => {
  test('preserves low-contrast repeating monogram pattern while removing front hangtag', () => {
    const w = 120;
    const h = 100;
    const data = makeRgbaCanvas(w, h);

    // Fill foreground [10..110] x [10..90] with repeating beige Guess-like monogram
    // Base #d6cdc0 (214,205,192), monogram tile #9b8e7d (155,142,125)
    for (let y = 10; y < 90; y++) {
      for (let x = 10; x < 110; x++) {
        const idx = (y * w + x) * 4;
        const isMotif = (x % 8 < 3 && y % 8 < 3) || ((x + 4) % 8 < 2 && (y + 4) % 8 < 2);
        data[idx] = isMotif ? 155 : 214;
        data[idx + 1] = isMotif ? 142 : 205;
        data[idx + 2] = isMotif ? 125 : 192;
        data[idx + 3] = 255;
      }
    }

    // Stamp a dark leather front hangtag (outlier front detail) on left-front [24..34] x [20..50]
    for (let y = 20; y < 50; y++) {
      for (let x = 24; x < 34; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = 36;
        data[idx + 1] = 28;
        data[idx + 2] = 24;
        data[idx + 3] = 255;
      }
    }

    synthesizeBackFabricData(data, w, h);

    // 1. Dark hangtag at (x=29, y=35) must be eliminated and restored to beige monogram range
    const tagPx = (35 * w + 29) * 4;
    expect(data[tagPx]).toBeGreaterThan(120);

    // 2. Repeating monogram contrast across back interior must be preserved (both light & dark motif pixels exist)
    let motifCount = 0;
    let baseCount = 0;
    for (let y = 25; y < 75; y++) {
      for (let x = 40; x < 95; x++) {
        const r = data[(y * w + x) * 4];
        if (r < 175) motifCount++;
        if (r > 198) baseCount++;
      }
    }
    expect(motifCount).toBeGreaterThan(100);
    expect(baseCount).toBeGreaterThan(500);
  });

  test('removes chest graphic print and center zipper on solid garment without smearing print to back', () => {
    const w = 120;
    const h = 100;
    const data = makeRgbaCanvas(w, h);

    // Solid navy garment [12..108] x [10..90]
    for (let y = 10; y < 90; y++) {
      for (let x = 12; x < 108; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = 28;
        data[idx + 1] = 42;
        data[idx + 2] = 74;
        data[idx + 3] = 255;
      }
    }

    // Bright white chest logo [45..75] x [25..45] + silver zipper track x=59..60
    for (let y = 12; y < 88; y++) {
      for (let x = 59; x <= 60; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = 205; data[idx + 1] = 208; data[idx + 2] = 212; data[idx + 3] = 255;
      }
    }
    for (let y = 25; y < 45; y++) {
      for (let x = 45; x < 75; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = 245; data[idx + 1] = 245; data[idx + 2] = 245; data[idx + 3] = 255;
      }
    }

    synthesizeBackFabricData(data, w, h);

    // Both chest logo (60,35) and zipper (60,70) must be replaced cleanly with solid navy
    const logoPx = (35 * w + 60) * 4;
    const zipPx = (70 * w + 60) * 4;
    expect(data[logoPx]).toBeLessThan(60);
    expect(data[logoPx + 2]).toBeGreaterThan(45);
    expect(data[zipPx]).toBeLessThan(60);
    expect(data[zipPx + 2]).toBeGreaterThan(45);
  });

  test('never paints a black square on the upper back of a color-blocked raglan sweatshirt even without topUvLayout', () => {
    const w = 160;
    const h = 120;
    const data = makeRgbaCanvas(w, h, [0, 0, 0, 0]);
    const setPx = (x, y, r, g, b) => {
      if (x < 0 || x >= w || y < 0 || y >= h) return;
      const o = (y * w + x) * 4;
      data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
    };

    // Grey torso [44..116] x [10..110]
    for (let y = 10; y <= 110; y++) {
      for (let x = 44; x <= 116; x++) setPx(x, y, 86, 84, 82);
    }
    // Jet-black raglan sleeves merged in upper half (y=12..52) and separated below (y=53..105)
    for (let y = 12; y <= 105; y++) {
      const t = (y - 12) / 93;
      const lx0 = Math.round(32 - t * 24);
      const lx1 = y <= 52 ? Math.round(58 - ((y - 12) / 40) * 14) : Math.round(lx0 + 18);
      for (let x = lx0; x <= lx1; x++) setPx(x, y, 12, 12, 14);
      const rx1 = Math.round(128 + t * 24);
      const rx0 = y <= 52 ? Math.round(102 + ((y - 12) / 40) * 14) : Math.round(rx1 - 18);
      for (let x = rx0; x <= rx1; x++) setPx(x, y, 12, 12, 14);
    }
    // White sleeve stripe at y=26..28 on left sleeve
    for (let y = 26; y <= 28; y++) {
      for (let x = 24; x <= 48; x++) setPx(x, y, 248, 248, 250);
    }
    // Dark center zipper + red chest V-piping + bottom-right red/white logo
    for (let y = 12; y <= 108; y++) setPx(80, y, 20, 20, 22);
    for (let x = 52; x <= 108; x++) setPx(x, 38, 175, 24, 32);
    for (let y = 92; y <= 99; y++) {
      for (let x = 104; x <= 112; x++) setPx(x, y, 210, 34, 46);
    }

    synthesizeBackFabricData(data, w, h);

    // Upper back center (80, 30) & upper-mid chest (70, 38) stay charcoal grey (NO pitch-black square!)
    expect(data[(30 * w + 80) * 4]).toBeGreaterThan(64);
    expect(data[(38 * w + 70) * 4]).toBeGreaterThan(64);
    // Red chest piping removed
    expect(data[(38 * w + 70) * 4] - data[(38 * w + 70) * 4 + 1]).toBeLessThan(18);
    // Bottom-right corner logo removed on back
    expect(data[(95 * w + 108) * 4] - data[(95 * w + 108) * 4 + 1]).toBeLessThan(18);
    // White sleeve stripe & black lower sleeve remain intact
    expect(data[(27 * w + 34) * 4]).toBeGreaterThan(220);
    expect(data[(80 * w + 18) * 4]).toBeLessThan(28);
  });
});
