import {
  isConsistentView,
  classifyGroupView,
  classifySideOrientation,
  resolveGroupViews,
} from '../garmentSilhouette';
import {
  synthesizeHeadwearSurfaceAtlas,
  synthesizeApparelMultiViewBuffers,
  synthesizeBagMultiViewBuffers,
  synthesizeBeltMultiViewStrapBuffer,
  synthesizeGloveMultiViewBuffer,
  buildMultiViewGarmentTextures,
} from '../multiViewTextureCompositor';
import { createRealisticHeadwearGeometry } from '../garmentBuilder3D';

function makeSolidBuffer(width, height, fillFn) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let py = 0; py < height; py++) {
    const v = 1 - py / Math.max(1, height - 1);
    for (let px = 0; px < width; px++) {
      const u = px / Math.max(1, width - 1);
      const [r, g, b, a = 255] = fillFn(u, v, px, py);
      const i = (py * width + px) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
  return { data, width, height };
}

function readPixelAtUv(buf, u, v) {
  const px = Math.min(buf.width - 1, Math.max(0, Math.round(u * (buf.width - 1))));
  const py = Math.min(buf.height - 1, Math.max(0, Math.round((1 - v) * (buf.height - 1))));
  const i = (py * buf.width + px) * 4;
  return [buf.data[i], buf.data[i + 1], buf.data[i + 2], buf.data[i + 3]];
}

describe('multi-view classification & group angle resolution', () => {
  test('accepts brightly lit back/side hat photos against dark-cavity front shot and Hebrew hints', () => {
    const frontStats = { mean: [62, 49, 40], area: 0.42, aspect: 1.05 };
    const brightBackStats = { mean: [181, 171, 162], area: 0.46, aspect: 0.96 };
    const brightSideStats = { mean: [198, 190, 184], area: 0.44, aspect: 1.02 };

    expect(isConsistentView(frontStats, brightBackStats)).toBe(false);
    expect(isConsistentView(frontStats, brightBackStats, 'כובע מאחור')).toBe(true);
    expect(classifyGroupView(frontStats, brightBackStats, 'כובע מאחור')).toBe('back');
    expect(classifyGroupView(frontStats, brightSideStats, 'מבט צד')).toBe('side');
    expect(classifyGroupView(frontStats, brightSideStats, 'overhead view')).toBe('top');
    expect(classifyGroupView(frontStats, brightBackStats, '', { inItemGroup: true })).toBe('back');
  });

  test('detects left vs right side orientation from caption hint and asymmetric brim protrusion', () => {
    expect(classifySideOrientation(null, 'Left profile view')).toBe('left');
    expect(classifySideOrientation(null, 'מבט צד ימין')).toBe('right');

    // Crown centered at x=60, visor protruding left at rows 0.40..0.68 down to x=10
    const rows = Array.from({ length: 100 }, (_, r) => {
      const ny = r / 99;
      if (ny < 0.35) return { valid: true, left: 45, right: 75 };
      if (ny <= 0.68) return { valid: true, left: 10, right: 75 };
      return { valid: true, left: 40, right: 80 };
    });
    expect(classifySideOrientation({ rows, width: 100, height: 100 }, '')).toBe('left');
  });

  test('resolveGroupViews distributes unique back, leftSide, rightSide, top candidates', () => {
    const frontStats = { mean: [62, 49, 40], area: 0.42, aspect: 1.05 };
    const candidates = [
      { id: 'f_dup', stats: { mean: [181, 171, 162], area: 0.46, aspect: 0.96 }, hintText: 'חזית' },
      { id: 'b', stats: { mean: [181, 171, 162], area: 0.46, aspect: 0.96 }, hintText: 'מאחור' },
      { id: 'l', stats: { mean: [198, 190, 184], area: 0.44, aspect: 1.02 }, hintText: 'left side' },
      { id: 'r', stats: { mean: [163, 150, 138], area: 0.41, aspect: 1.08 }, hintText: 'right side' },
      { id: 't', stats: { mean: [190, 182, 172], area: 0.45, aspect: 1.00 }, hintText: 'top' },
    ];
    const resolved = resolveGroupViews(frontStats, candidates);
    expect(resolved.back?.id).toBe('b');
    expect(resolved.leftSide?.id).toBe('l');
    expect(resolved.rightSide?.id).toBe('r');
    expect(resolved.top?.id).toBe('t');
  });

  test('supports classifyGroupView, isConsistentView, and classifySideOrientation across all DressApp languages', () => {
    const frontStats = { mean: [62, 49, 40], area: 0.42, aspect: 1.05 };
    const brightStats = { mean: [185, 175, 166], area: 0.45, aspect: 0.98 };

    const localeCases = [
      // [lang, front, back, side, top, left, right]
      ['en', 'Front view', 'Back view', 'Side profile', 'Top view', 'Left side', 'Right side'],
      ['he', 'חזית', 'מבט מאחור', 'מבט מהצד', 'מבט מלמעלה', 'צד שמאל', 'צד ימין'],
      ['ar', 'الأمام', 'عرض خلفي', 'عرض جانبي', 'من الأعلى', 'الجانب الأيسر', 'الجانب الأيمن'],
      ['de', 'Vorderseite', 'Rückansicht', 'Seitenansicht', 'Draufsicht', 'Linke Seite', 'Rechte Seite'],
      ['es', 'Frente', 'Vista trasera', 'Vista lateral', 'Vista superior', 'Lado izquierdo', 'Lado derecho'],
      ['fr', 'Vue de devant', 'Vue de dos', 'Vue de côté', 'Vue de dessus', 'Côté gauche', 'Côté droit'],
      ['hi', 'सामने', 'बैक व्यू', 'साइड व्यू', 'ऊपर से', 'बाएँ', 'दाएँ'],
      ['it', 'Fronte', 'Vista posteriore', 'Vista laterale', "Vista dall'alto", 'Sinistra', 'Destra'],
      ['ja', '正面', '背面', '側面', '上から', '左', '右'],
      ['nl', 'Voorkant', 'Achteraanzicht', 'Zijaanzicht', 'Bovenaanzicht', 'Links', 'Rechts'],
      ['pt', 'Frente', 'Vista traseira', 'Vista lateral', 'Vista superior', 'Lado esquerdo', 'Lado direito'],
      ['ru', 'Спереди', 'Вид сзади', 'Вид сбоку', 'Вид сверху', 'Слева', 'Справа'],
      ['zh', '正面', '背面', '侧面', '俯视', '左侧', '右侧'],
      ['ko', '정면', '뒷면', '측면', '위에서', '왼쪽', '오른쪽'],
    ];

    for (const [, frontLbl, backLbl, sideLbl, topLbl, leftLbl, rightLbl] of localeCases) {
      expect(isConsistentView(frontStats, brightStats, frontLbl)).toBe(true);
      expect(isConsistentView(frontStats, brightStats, backLbl)).toBe(true);
      expect(isConsistentView(frontStats, brightStats, sideLbl)).toBe(true);
      expect(isConsistentView(frontStats, brightStats, topLbl)).toBe(true);

      expect(classifyGroupView(frontStats, brightStats, frontLbl)).toBe('front');
      expect(classifyGroupView(frontStats, brightStats, backLbl)).toBe('back');
      expect(classifyGroupView(frontStats, brightStats, sideLbl)).toBe('side');
      expect(classifyGroupView(frontStats, brightStats, topLbl)).toBe('top');

      expect(classifySideOrientation(null, leftLbl)).toBe('left');
      expect(classifySideOrientation(null, rightLbl)).toBe('right');
    }

    // Garment category terms like English "Top" or Japanese "上着" must not misclassify back photos as overhead 'top'
    expect(classifyGroupView(frontStats, brightStats, 'Black Cotton Tank Top', { inItemGroup: true })).toBe('back');
    expect(classifyGroupView(frontStats, brightStats, '黒の上着', { inItemGroup: true })).toBe('back');
  });
});

describe('multiViewTextureCompositor pure RGBA synthesizers', () => {
  test('synthesizeHeadwearSurfaceAtlas maps front, left, right, back, and crown apex accurately with seamless back edge', () => {
    const frontRgba = makeSolidBuffer(64, 64, (_u, v) => (v < 0.4 ? [20, 20, 20] : [30, 60, 220])); // dark bottom, blue front
    const backRgba = makeSolidBuffer(64, 64, () => [220, 45, 45]); // red rear cape & crown
    const leftSideRgba = makeSolidBuffer(64, 64, () => [35, 190, 65]); // green +X side
    const rightSideRgba = makeSolidBuffer(64, 64, () => [225, 200, 35]); // yellow -X side
    const topRgba = makeSolidBuffer(64, 64, () => [210, 200, 185]); // beige roof

    const out = synthesizeHeadwearSurfaceAtlas({
      frontRgba,
      backRgba,
      leftSideRgba,
      rightSideRgba,
      topRgba,
      width: 256,
      height: 128,
    });

    expect(out.headwearAtlasMeta.hasMultiViewAtlas).toBe(true);
    const buf = { data: out.atlasData, width: out.atlasWidth, height: out.atlasHeight };

    // Front center (u=0.50, mid-height) -> predominantly blue
    const pxFront = readPixelAtUv(buf, 0.5, 0.45);
    expect(pxFront[2]).toBeGreaterThan(pxFront[0] + 80);

    // +X Left side center (u=0.75) -> predominantly green
    const pxLeft = readPixelAtUv(buf, 0.75, 0.45);
    expect(pxLeft[1]).toBeGreaterThan(pxLeft[0] + 60);

    // -X Right side center (u=0.25) -> predominantly yellow (high R+G, low B)
    const pxRight = readPixelAtUv(buf, 0.25, 0.45);
    expect(pxRight[0]).toBeGreaterThan(150);
    expect(pxRight[1]).toBeGreaterThan(140);
    expect(pxRight[2]).toBeLessThan(90);

    // Back center (u=0.00 and u=1.00) -> predominantly red AND identical across wrap seam
    const pxBack0 = readPixelAtUv(buf, 0.0, 0.35);
    const pxBack1 = readPixelAtUv(buf, 1.0, 0.35);
    expect(pxBack0[0]).toBeGreaterThan(pxBack0[1] + 80);
    expect(Math.abs(pxBack0[0] - pxBack1[0])).toBeLessThanOrEqual(2);
    expect(Math.abs(pxBack0[1] - pxBack1[1])).toBeLessThanOrEqual(2);

    // Crown apex zone (v=0.96) -> warm beige from topRgba even above front blue channel
    const pxApex = readPixelAtUv(buf, 0.5, 0.96);
    expect(pxApex[0]).toBeGreaterThan(165);
    expect(pxApex[1]).toBeGreaterThan(155);
  });

  test('synthesizeApparelMultiViewBuffers blends real side flanks and emits Group 2 sideTileData', () => {
    const frontRgba = makeSolidBuffer(64, 64, () => [200, 200, 200]);
    const backRgba = makeSolidBuffer(64, 64, () => [40, 80, 200]);
    const leftSideRgba = makeSolidBuffer(64, 64, () => [220, 60, 40]);

    const res = synthesizeApparelMultiViewBuffers({
      frontRgba,
      backRgba,
      leftSideRgba,
      width: 64,
      height: 64,
    });

    expect(res.usedRealBackPhoto).toBe(true);
    expect(res.usedRealSidePhoto).toBe(true);
    const backBuf = { data: res.backData, width: res.backWidth, height: res.backHeight };
    const center = readPixelAtUv(backBuf, 0.5, 0.5);
    const leftEdge = readPixelAtUv(backBuf, 0.02, 0.5);
    expect(center[2]).toBeGreaterThan(center[0] + 80); // blue center
    expect(leftEdge[0]).toBeGreaterThan(leftEdge[2]); // red flank blend

    const tileBuf = { data: res.sideTileData, width: res.sideTileWidth, height: res.sideTileHeight };
    const tilePx = readPixelAtUv(tileBuf, 0.5, 0.5);
    expect(tilePx[0]).toBeGreaterThan(180);
  });

  test('synthesizeBagMultiViewBuffers, belt strap, and glove compositors produce valid multi-view buffers', () => {
    const front = makeSolidBuffer(48, 48, () => [50, 50, 50]);
    const back = makeSolidBuffer(48, 48, () => [60, 140, 220]);
    const leftSide = makeSolidBuffer(48, 48, () => [230, 150, 40]);

    const bagRes = synthesizeBagMultiViewBuffers({
      frontRgba: front,
      backRgba: back,
      leftSideRgba: leftSide,
      width: 48,
      height: 48,
    });
    const bagBuf = { data: bagRes.backData, width: bagRes.backWidth, height: bagRes.backHeight };
    expect(readPixelAtUv(bagBuf, 0.5, 0.5)[2]).toBeGreaterThan(170);
    expect(readPixelAtUv(bagBuf, 0.03, 0.5)[0]).toBeGreaterThan(180);

    const beltRes = synthesizeBeltMultiViewStrapBuffer({ frontRgba: front, backRgba: back });
    expect(beltRes.strapData.length).toBe(512 * 128 * 4);

    const gloveRes = synthesizeGloveMultiViewBuffer({ frontRgba: front, backRgba: back });
    expect(gloveRes.backData.length).toBe(48 * 48 * 4);

    const builtHeadwear = buildMultiViewGarmentTextures({
      slot: 'headwear',
      frontSource: front,
      backSource: back,
      leftSideSource: leftSide,
    });
    expect(builtHeadwear.headwearAtlasMeta.hasMultiViewAtlas).toBe(true);
    expect(builtHeadwear.headwearAtlasTexture).toBeTruthy();
  });
});

describe('createRealisticHeadwearGeometry 360 multi-view UV mapping', () => {
  test('maps legionnaire neck cape exterior to rear/side atlas azimuth without adding Group 1', () => {
    const geo = createRealisticHeadwearGeometry({
      garmentText: 'wide brim hiking sun hat neck flap',
      headwearLayout: {
        hasMultiViewAtlas: true,
        panoramaVMin: 0.02,
        panoramaVMax: 0.76,
        crownTopVMax: 0.98,
      },
    });

    expect(geo.groups[0].count).toBeGreaterThan(0);
    expect(geo.groups[1].count).toBe(0);

    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    let rearCapeChecked = 0;
    let apexChecked = 0;
    const maxY = geo.boundingBox.max.y;
    const minZBack = geo.boundingBox.min.z;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const u = uv.getX(i);
      const v = uv.getY(i);

      // Exterior back cape vertices sit on the outermost rear envelope (more negative Z than inner lining)
      if (z < minZBack + 0.002 && y < maxY - 0.14 && Math.abs(x) < 0.025) {
        const wrappedU = ((u % 1) + 1) % 1;
        const distToBackCenter = Math.min(wrappedU, 1 - wrappedU);
        expect(distToBackCenter).toBeLessThan(0.18);
        expect(v).toBeLessThan(0.42);
        rearCapeChecked++;
      }
      if (y > maxY - 0.004) {
        expect(v).toBeGreaterThan(0.85);
        apexChecked++;
      }
    }
    expect(rearCapeChecked).toBeGreaterThan(0);
    expect(apexChecked).toBeGreaterThan(0);
  });

  test('maps generic fedora crown & brim across full 360 azimuth when hasMultiViewAtlas is enabled', () => {
    const geo = createRealisticHeadwearGeometry({
      garmentText: 'classic wool fedora hat',
      headwearLayout: {
        hasMultiViewAtlas: true,
        panoramaVMin: 0.02,
        panoramaVMax: 0.76,
        crownTopVMax: 0.98,
      },
    });
    const uv = geo.getAttribute('uv');
    let minU = 1;
    let maxU = 0;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
    }
    expect(maxU - minU).toBeGreaterThan(0.9);
  });
});
