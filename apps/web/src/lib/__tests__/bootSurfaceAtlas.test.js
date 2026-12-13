import {
  resolveBootAtlasSpec,
  synthesizeBootSurfaceAtlas,
} from '@/lib/bootSurfaceAtlas';
import {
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
    const inLaceRows = p >= spec.pLace && p <= spec.pTop;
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

    const { data, width, height, spec } = result;
    const outerLums = [];
    for (let ty = 0; ty < height; ty++) {
      for (let tx = 0; tx < width; tx++) {
        const u = (tx + 0.5) / width;
        if (u < 0.35 || u > 0.65) {
          const o = (ty * width + tx) * 4;
          const lum = 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
          outerLums.push(lum);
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
      const p = spec.pToe + ((v - 0.03) / 0.94) * (spec.pTop - spec.pToe);
      if (p >= spec.pLace + 0.02 && p <= spec.pTop - 0.02) {
        const o = (ty * width + txMid) * 4;
        const lum = 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
        centerColLums.push(lum);
      }
    }
    expect(centerColLums.length).toBeGreaterThan(20);
    const centerStats = computeStats(centerColLums);
    expect(centerStats.std).toBeGreaterThan(30);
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
          const lum = 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
          outerLums.push(lum);
        }
      }
    }
    const outerStats = computeStats(outerLums);
    expect(outerStats.mean).toBeGreaterThanOrEqual(116);
    expect(outerStats.mean).toBeLessThanOrEqual(140);
    expect(outerStats.std).toBeLessThan(6);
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

  it('suppresses black outsole toe rim (dog-nose) and dark collar cavity on the front panel', () => {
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
          if (p <= 0.08) {
            lum = 18; // black outsole rim at toe tip
          } else if (p >= 0.56 && inCenter) {
            lum = 20; // dark collar cavity at top
          } else if (p >= spec.pLace && p <= 0.52 && inCenter) {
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

    const { data, width: aw, height: ah } = result;
    const toePanelLums = [];
    const topPanelLums = [];
    const laceColLums = [];
    const txMid = Math.floor(aw * 0.5);

    for (let ty = 0; ty < ah; ty++) {
      const v = 1 - (ty + 0.5) / ah;
      const p = spec.pToe + ((v - 0.03) / 0.94) * (spec.pTop - spec.pToe);
      for (let tx = 0; tx < aw; tx++) {
        const u = (tx + 0.5) / aw;
        if (u >= 0.40 && u <= 0.60) {
          const o = (ty * aw + tx) * 4;
          const lum = 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
          if (v >= 0.03 && v <= 0.10) toePanelLums.push(lum);
          if (v >= 0.85 && v <= 0.97) topPanelLums.push(lum);
        }
      }
      if (p >= spec.pLace + 0.02 && p <= 0.50) {
        const o = (ty * aw + txMid) * 4;
        laceColLums.push(0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]);
      }
    }

    const toeStats = computeStats(toePanelLums);
    expect(toeStats.mean).toBeGreaterThanOrEqual(116);
    expect(toeStats.mean).toBeLessThanOrEqual(140);
    expect(toeStats.std).toBeLessThan(6);

    const topStats = computeStats(topPanelLums);
    expect(topStats.mean).toBeGreaterThanOrEqual(116);
    expect(topStats.mean).toBeLessThanOrEqual(140);

    const laceStats = computeStats(laceColLums);
    expect(laceStats.std).toBeGreaterThan(30);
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
