import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import {
  BOOT_ATLAS_Q_LACE,
  bootAtlasUV,
  resolveBootAtlasSpec,
  synthesizeBootSurfaceAtlas,
} from '@/lib/bootSurfaceAtlas';
import {
  extractShoePhotoLayout,
  createRealisticFootwearGeometry,
  getFootAnatomy,
} from '@/lib/footwearBuilder3D';

function makeSyntheticBootPhoto(layout, width = 200, height = 300) {
  const spec = resolveBootAtlasSpec(layout);
  const { u0, u1, v0, v1 } = spec.box;
  const centerU = (u0 + u1) * 0.5;
  const halfBoxW = (u1 - u0) * 0.5;
  const stripeHalfW = halfBoxW * 0.30; // central 30% of box width

  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const v = 1 - (y + 0.5) / height;
    const p = spec.toeUp
      ? (v1 - v) / Math.max(1e-4, v1 - v0)
      : (v - v0) / Math.max(1e-4, v1 - v0);
    const inLaceRows = p >= 0.36 && p <= 0.78;
    const stripeVal = Math.floor(y / 4) % 2 === 0 ? 30 : 220;

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const o = (y * width + x) * 4;
      if (u >= u0 && u <= u1 && v >= v0 && v <= v1) {
        const inLaceCols = Math.abs(u - centerU) <= stripeHalfW;
        const lum = inLaceRows && inLaceCols ? stripeVal : 128;
        buf[o] = lum;
        buf[o + 1] = lum;
        buf[o + 2] = lum;
        buf[o + 3] = 255;
      } else {
        buf[o] = 0;
        buf[o + 1] = 0;
        buf[o + 2] = 0;
        buf[o + 3] = 0;
      }
    }
  }
  return buf;
}

function computeStats(values) {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((acc, val) => acc + (val - mean) * (val - mean), 0) / n;
  return { mean, std: Math.sqrt(variance) };
}

function rgbLum(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('bootSurfaceAtlas', () => {
  const baseLayout = {
    mode: 'top',
    hasOverheadCavity: true,
    box: {
      u0: 0.2,
      u1: 0.8,
      v0: 0.05,
      v1: 0.95,
      toeUp: false,
      isOverheadTopDown: true,
      laceFrontFrac: 0.72,
      tongueBackFrac: 0.36,
      cavityFrontFrac: 0.34,
    },
  };

  it('produces faithful front laces and stripe-free uniform leather on real gray lace boots photo', () => {
    const fixturePath = path.join(__dirname, 'fixtures', 'gray_lace_boots_overhead.png');
    const png = PNG.sync.read(fs.readFileSync(fixturePath));
    const layout = extractShoePhotoLayout(png.data, png.width, png.height);
    const result = synthesizeBootSurfaceAtlas({
      rgbaData: png.data,
      width: png.width,
      height: png.height,
      shoeLayout: layout,
      dominantColor: '#555555',
    });
    expect(result).not.toBeNull();

    const { data, width, height, zones, leatherHex } = result;
    expect(zones.pToeEdge).toBeGreaterThanOrEqual(0.15);
    expect(zones.pToeEdge).toBeLessThanOrEqual(0.21);
    expect(zones.pLace).toBeGreaterThanOrEqual(0.41);
    expect(zones.pLace).toBeLessThanOrEqual(0.48);
    expect(zones.pTop).toBeGreaterThanOrEqual(0.76);
    expect(zones.pTop).toBeLessThanOrEqual(0.87);

    // Laces + shadows preserved on u = 0.5 column over q in [0.45, 0.95]
    const centerLums = [];
    const txMid = Math.floor(width * 0.5);
    for (let ty = 0; ty < height; ty++) {
      const v = 1 - (ty + 0.5) / height;
      const q = (v - 0.03) / 0.94;
      if (q >= 0.45 && q <= 0.95) {
        const o = (ty * width + txMid) * 4;
        centerLums.push(rgbLum(data[o], data[o + 1], data[o + 2]));
      }
    }
    const centerStats = computeStats(centerLums);
    expect(centerStats.std).toBeGreaterThan(25);
    expect(Math.min(...centerLums)).toBeLessThan(45);
    expect(Math.max(...centerLums)).toBeGreaterThan(85);

    // Sides & back leather must be uniform and stripe-free
    const outerLums = [];
    const outerRowMeans = [];
    for (let ty = 0; ty < height; ty++) {
      let rowSum = 0;
      let rowCnt = 0;
      for (let tx = 0; tx < width; tx++) {
        const u = (tx + 0.5) / width;
        if (u < 0.35 || u > 0.65) {
          const o = (ty * width + tx) * 4;
          const lum = rgbLum(data[o], data[o + 1], data[o + 2]);
          outerLums.push(lum);
          rowSum += lum;
          rowCnt++;
        }
      }
      outerRowMeans.push(rowSum / rowCnt);
    }
    expect(computeStats(outerLums).std).toBeLessThan(7);
    expect(computeStats(outerRowMeans).std).toBeLessThan(3);

    // Clean gray toe at q < 0.10 inside panel (no black sole dog-nose)
    const lr = parseInt(leatherHex.slice(1, 3), 16);
    const lg = parseInt(leatherHex.slice(3, 5), 16);
    const lb = parseInt(leatherHex.slice(5, 7), 16);
    const leatherLum = rgbLum(lr, lg, lb);
    const toePanelLums = [];
    for (let ty = 0; ty < height; ty++) {
      const v = 1 - (ty + 0.5) / height;
      const q = (v - 0.03) / 0.94;
      if (q >= 0 && q < 0.10) {
        for (let tx = 0; tx < width; tx++) {
          const u = (tx + 0.5) / width;
          if (u >= 0.44 && u <= 0.56) {
            const o = (ty * width + tx) * 4;
            toePanelLums.push(rgbLum(data[o], data[o + 1], data[o + 2]));
          }
        }
      }
    }
    const toeMean = computeStats(toePanelLums).mean;
    expect(Math.abs(toeMean - leatherLum)).toBeLessThanOrEqual(20);
  });

  it('keeps side/back regions uniform leather and preserves front lace panel contrast (toeUp: false)', () => {
    const rgbaData = makeSyntheticBootPhoto(baseLayout, 200, 300);
    const result = synthesizeBootSurfaceAtlas({
      rgbaData,
      width: 200,
      height: 300,
      shoeLayout: baseLayout,
    });
    expect(result).not.toBeNull();
    expect(result.width).toBe(1024);
    expect(result.height).toBe(1024);

    const { data, width, height } = result;
    const outerLums = [];
    for (let ty = 0; ty < height; ty++) {
      for (let tx = 0; tx < width; tx++) {
        const u = (tx + 0.5) / width;
        if (u < 0.35 || u > 0.65) {
          const o = (ty * width + tx) * 4;
          outerLums.push(rgbLum(data[o], data[o + 1], data[o + 2]));
        }
      }
    }
    const outerStats = computeStats(outerLums);
    expect(outerStats.mean).toBeGreaterThanOrEqual(116);
    expect(outerStats.mean).toBeLessThanOrEqual(140);
    expect(outerStats.std).toBeLessThan(6);

    const centerColLums = [];
    const txMid = Math.floor(width * 0.5);
    for (let ty = 0; ty < height; ty++) {
      const v = 1 - (ty + 0.5) / height;
      const q = (v - 0.03) / 0.94;
      if (q >= BOOT_ATLAS_Q_LACE + 0.02 && q <= 0.95) {
        const o = (ty * width + txMid) * 4;
        centerColLums.push(rgbLum(data[o], data[o + 1], data[o + 2]));
      }
    }
    expect(centerColLums.length).toBeGreaterThan(20);
    expect(computeStats(centerColLums).std).toBeGreaterThan(30);
  });

  it('handles toeUp: true without throwing and keeps side/back regions uniform', () => {
    const toeUpLayout = {
      ...baseLayout,
      box: { ...baseLayout.box, toeUp: true },
    };
    const rgbaData = makeSyntheticBootPhoto(toeUpLayout, 200, 300);
    const result = synthesizeBootSurfaceAtlas({
      rgbaData,
      width: 200,
      height: 300,
      shoeLayout: toeUpLayout,
    });
    expect(result).not.toBeNull();

    const { data, width, height } = result;
    const outerLums = [];
    for (let ty = 0; ty < height; ty++) {
      for (let tx = 0; tx < width; tx++) {
        const u = (tx + 0.5) / width;
        if (u < 0.35 || u > 0.65) {
          const o = (ty * width + tx) * 4;
          outerLums.push(rgbLum(data[o], data[o + 1], data[o + 2]));
        }
      }
    }
    const outerStats = computeStats(outerLums);
    expect(outerStats.mean).toBeGreaterThanOrEqual(116);
    expect(outerStats.mean).toBeLessThanOrEqual(140);
    expect(outerStats.std).toBeLessThan(6);
  });

  it('excludes outsole toe rim (dog-nose) and dark collar cavity while preserving lace stripes', () => {
    const spec = resolveBootAtlasSpec(baseLayout);
    const width = 200;
    const height = 300;
    const { u0, u1, v0, v1 } = spec.box;
    const centerU = (u0 + u1) * 0.5;
    const stripeHalfW = (u1 - u0) * 0.5 * 0.30;
    const buf = new Uint8ClampedArray(width * height * 4);

    for (let y = 0; y < height; y++) {
      const v = 1 - (y + 0.5) / height;
      const p = (v - v0) / Math.max(1e-4, v1 - v0);
      const stripeVal = Math.floor(y / 4) % 2 === 0 ? 30 : 220;
      for (let x = 0; x < width; x++) {
        const u = (x + 0.5) / width;
        const o = (y * width + x) * 4;
        if (u >= u0 && u <= u1 && v >= v0 && v <= v1) {
          const inCenter = Math.abs(u - centerU) <= stripeHalfW;
          let lum = 128;
          if (p <= 0.12) {
            lum = 18; // black outsole rim at toe tip
          } else if (p >= 0.78 && inCenter) {
            lum = 20; // dark collar cavity at top
          } else if (p >= 0.38 && p <= 0.75 && inCenter) {
            lum = stripeVal; // real laces
          }
          buf[o] = lum;
          buf[o + 1] = lum;
          buf[o + 2] = lum;
          buf[o + 3] = 255;
        }
      }
    }

    const result = synthesizeBootSurfaceAtlas({
      rgbaData: buf,
      width,
      height,
      shoeLayout: { ...baseLayout, soleColor: '#121212' },
    });
    expect(result).not.toBeNull();
    expect(result.zones.pToeEdge).toBeGreaterThan(0.12);
    expect(result.zones.pLace).toBeGreaterThanOrEqual(0.34);
    expect(result.zones.pTop).toBeLessThanOrEqual(0.79);

    const { data, width: aw, height: ah } = result;
    const toePanelLums = [];
    const topPanelLums = [];
    const laceColLums = [];
    const txMid = Math.floor(aw * 0.5);

    for (let ty = 0; ty < ah; ty++) {
      const v = 1 - (ty + 0.5) / ah;
      const q = (v - 0.03) / 0.94;
      for (let tx = 0; tx < aw; tx++) {
        const u = (tx + 0.5) / aw;
        if (u >= 0.40 && u <= 0.60) {
          const o = (ty * aw + tx) * 4;
          const lum = rgbLum(data[o], data[o + 1], data[o + 2]);
          if (q >= 0 && q < 0.10) toePanelLums.push(lum);
          if (v >= 0.85 && v <= 0.97) topPanelLums.push(lum);
        }
      }
      if (q >= BOOT_ATLAS_Q_LACE + 0.02 && q <= 0.95) {
        const o = (ty * aw + txMid) * 4;
        laceColLums.push(rgbLum(data[o], data[o + 1], data[o + 2]));
      }
    }

    const toeStats = computeStats(toePanelLums);
    expect(toeStats.mean).toBeGreaterThanOrEqual(116);
    expect(toeStats.mean).toBeLessThanOrEqual(140);
    expect(toeStats.std).toBeLessThan(6);

    const topStats = computeStats(topPanelLums);
    expect(topStats.mean).toBeGreaterThan(50);

    expect(computeStats(laceColLums).std).toBeGreaterThan(30);
  });

  it('bootAtlasUV maps theta and q cleanly into [0, 1]', () => {
    const [u0, v0] = bootAtlasUV(0, 0);
    const [u1, v1] = bootAtlasUV(Math.PI, 1);
    expect(u0).toBeCloseTo(0.5, 4);
    expect(v0).toBeCloseTo(0.03, 4);
    expect(u1).toBeCloseTo(0.998, 4);
    expect(v1).toBeCloseTo(0.97, 4);
  });

  it('routes ankle_boot geometry with hasBootAtlas: true so panel UVs stay strictly on front shaft', () => {
    const geo = createRealisticFootwearGeometry({
      spec: { kind: 'ankle_boot' },
      layout: { ...baseLayout, hasBootAtlas: true },
    });
    expect(geo).toBeTruthy();

    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    const idx = geo.getIndex();
    expect(pos).toBeTruthy();
    expect(uv).toBeTruthy();
    expect(idx).toBeTruthy();

    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      expect(Number.isFinite(u)).toBe(true);
      expect(Number.isFinite(v)).toBe(true);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }

    const group0List = geo.groups.filter((g) => g.materialIndex === 0);
    expect(group0List.length).toBeGreaterThan(0);

    const group0Verts = new Set();
    for (const g of group0List) {
      for (let k = g.start; k < g.start + g.count; k++) {
        group0Verts.add(idx.getX(k));
      }
    }

    const ankleY = getFootAnatomy(false).ankleY;
    const perFoot = { left: [], right: [] };
    for (const vi of group0Verts) {
      const x = pos.getX(vi);
      const y = pos.getY(vi);
      const z = pos.getZ(vi);
      const u = uv.getX(vi);
      if (y > ankleY + 0.02) {
        if (x < 0) perFoot.right.push({ x, y, z, u });
        else perFoot.left.push({ x, y, z, u });
      }
    }

    for (const sideVerts of [perFoot.right, perFoot.left]) {
      expect(sideVerts.length).toBeGreaterThan(10);
      const sortedZ = sideVerts.map((v) => v.z).sort((a, b) => a - b);
      const midZ = (sortedZ[0] + sortedZ[sortedZ.length - 1]) * 0.5;
      const panelVerts = sideVerts.filter((v) => Math.abs(v.u - 0.5) <= 0.0987);
      expect(panelVerts.length).toBeGreaterThan(0);
      for (const pv of panelVerts) {
        expect(pv.z).toBeGreaterThanOrEqual(midZ);
      }
    }
  });

  it('still builds ankle_boot geometry cleanly when hasBootAtlas is false', () => {
    const geo = createRealisticFootwearGeometry({
      spec: { kind: 'ankle_boot' },
      layout: { ...baseLayout, hasBootAtlas: false },
    });
    expect(geo).toBeTruthy();
    const uv = geo.getAttribute('uv');
    expect(uv.count).toBeGreaterThan(0);
  });

  it('routes flat and heel court shoes through bootAtlasUV without wrapping front panel to back', () => {
    for (const kind of ['flat', 'heel']) {
      const geo = createRealisticFootwearGeometry({
        spec: { kind, heelHeight: kind === 'heel' ? 0.06 : 0 },
        layout: { ...baseLayout, hasBootAtlas: true },
      });
      expect(geo).toBeTruthy();
      const pos = geo.getAttribute('position');
      const uv = geo.getAttribute('uv');
      const idx = geo.getIndex();
      for (let i = 0; i < uv.count; i++) {
        expect(Number.isFinite(uv.getX(i))).toBe(true);
        expect(Number.isFinite(uv.getY(i))).toBe(true);
        expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
        expect(uv.getX(i)).toBeLessThanOrEqual(1);
        expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
        expect(uv.getY(i)).toBeLessThanOrEqual(1);
      }
      const group0List = geo.groups.filter((g) => g.materialIndex === 0);
      const group0Verts = new Set();
      for (const g of group0List) {
        for (let k = g.start; k < g.start + g.count; k++) {
          group0Verts.add(idx.getX(k));
        }
      }
      const ankleZ = getFootAnatomy(false).ankleZ;
      for (const vi of group0Verts) {
        if (pos.getZ(vi) < ankleZ) {
          expect(Math.abs(uv.getX(vi) - 0.5)).toBeGreaterThan(0.0987);
        }
      }
    }
  });
});
