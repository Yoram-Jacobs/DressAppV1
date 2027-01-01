import {
  detectGarmentInteriorOpening,
  applyInteriorOpeningAlphaMask,
  buildCollarBackPanelCanvas,
  inpaintInteriorOpeningPixels,
} from '../fabricPixelSynth';
import {
  createRealisticTopGeometry,
  createRealisticDressGeometry,
  createRealisticJumpsuitGeometry,
} from '../garmentBuilder3D';

function makeRgba(w, h, fillFn) {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = fillFn(x, y, w, h);
      const o = (y * w + x) * 4;
      buf[o] = r;
      buf[o + 1] = g;
      buf[o + 2] = b;
      buf[o + 3] = a;
    }
  }
  return buf;
}

describe('Garment Interior Opening Detection & 2D/3D Collar Alignment', () => {
  test('detects bomber jacket collar cavity with dark inner brand label while protecting outer collar, shoulders, and center zipper', () => {
    const W = 120;
    const H = 140;
    // Synthetic Brown Satin Bomber Jacket mirroring user screenshot:
    // - Warm brown satin body rgb(176, 108, 86)
    // - Ribbed collar frame around upper-center opening
    // - Transparent hanger gap at top center + dark navy inner brand label inside opening
    // - Silver zipper starting right below front collar rim
    const rgba = makeRgba(W, H, (x, y) => {
      const cx = W * 0.5;
      const dx = Math.abs(x - cx);
      if (y < 6 || y > 132 || dx > 48) return [0, 0, 0, 0];
      // Sloped outer shoulders
      if (y < 22 && dx > 22 + y * 1.15) return [0, 0, 0, 0];
      // Top transparent hanger gap right inside collar top
      if (y >= 6 && y <= 12 && dx <= 10) return [0, 0, 0, 0];
      // Dark navy inner brand label inside collar opening (y: 16..28, dx <= 9)
      if (y >= 16 && y <= 28 && dx <= 9) return [24, 34, 52, 255];
      // Recessed warm brown inner back lining inside collar opening (y: 12..32, dx <= 12)
      if (y >= 12 && y <= 32 && dx <= 12) return [150, 90, 72, 255];
      // Ribbed collar walls framing the opening
      if (y >= 6 && y <= 36 && dx > 12 && dx <= 17) return [162, 98, 78, 255];
      // Center silver zipper track starting right below front collar rim (y >= 36)
      if (y >= 36 && dx <= 1) return [192, 196, 204, 255];
      // Main brown satin body
      return [176, 108, 86, 255];
    });

    const opening = detectGarmentInteriorOpening(rgba, W, H, {
      rawSlot: 'outerwear',
      garmentText: 'Brown Satin Bomber Jacket',
      topUvLayout: { uTorsoL: 0.16, uTorsoR: 0.84, uTorsoCenter: 0.50 },
    });

    expect(opening.hasInteriorOpening).toBe(true);
    expect(opening.source).toBe('detected_collar_cavity');
    expect(opening.openingShape).toBe('zip_crew');
    expect(opening.vFrontCollarRim).toBeGreaterThan(0.68);
    expect(opening.vFrontCollarRim).toBeLessThan(0.84);

    // 100% of dark navy inner brand label pixels must be marked inside cavityMask
    for (let y = 17; y <= 27; y++) {
      for (let x = 52; x <= 68; x++) {
        expect(opening.cavityMask[y * W + x]).toBe(1);
      }
    }
    // Chest fabric & lower zipper well below collar rim must NEVER be masked
    expect(opening.cavityMask[70 * W + 60]).toBe(0);
    expect(opening.cavityMask[70 * W + 35]).toBe(0);
    expect(opening.cavityMask[110 * W + 60]).toBe(0);
    // Outer shoulders must NEVER be masked
    expect(opening.cavityMask[20 * W + 25]).toBe(0);
    expect(opening.cavityMask[20 * W + 95]).toBe(0);

    // Inpainting removes the dark navy inner label completely for worn 3D textures
    const inpainted = new Uint8ClampedArray(rgba);
    const didInpaint = inpaintInteriorOpeningPixels(inpainted, W, H, opening, [176, 108, 86]);
    expect(didInpaint).toBe(true);
    const labelCenterO = (22 * W + 60) * 4;
    expect(inpainted[labelCenterO]).toBeGreaterThan(120);
    expect(inpainted[labelCenterO + 3]).toBe(255);
  });

  test('falls back to conservative collar-style geometric curve for solid low-contrast tops matching crew vs V-neck vs lapels', () => {
    const W = 120;
    const H = 140;
    // Completely uniform solid white tee (zero inner label, zero shadow, zero alpha keyhole)
    const solidTee = makeRgba(W, H, (x, y) => {
      const dx = Math.abs(x - 60);
      if (y < 8 || y > 130 || dx > 42) return [0, 0, 0, 0];
      return [240, 240, 240, 255];
    });

    const crewOpening = detectGarmentInteriorOpening(solidTee, W, H, {
      rawSlot: 'top',
      garmentText: 'Solid White Crewneck Tee',
      allowGeometricFallback: true,
    });
    const vOpening = detectGarmentInteriorOpening(solidTee, W, H, {
      rawSlot: 'top',
      garmentText: 'Solid White V-Neck Tee',
      allowGeometricFallback: true,
    });
    const lapelOpening = detectGarmentInteriorOpening(solidTee, W, H, {
      rawSlot: 'outerwear',
      garmentText: 'Tailored White Blazer',
      allowGeometricFallback: true,
    });
    const highNeckOpening = detectGarmentInteriorOpening(solidTee, W, H, {
      rawSlot: 'top',
      garmentText: 'White Turtleneck Sweater',
      allowGeometricFallback: true,
    });

    expect(crewOpening.hasInteriorOpening).toBe(true);
    expect(crewOpening.source).toBe('geometric_fallback');
    expect(crewOpening.openingShape).toBe('round');

    expect(vOpening.hasInteriorOpening).toBe(true);
    expect(vOpening.source).toBe('geometric_fallback');
    expect(vOpening.openingShape).toBe('v_neck');
    // V-neck geometric opening dips deeper than crew neck opening
    expect(vOpening.bounds.y1).toBeGreaterThan(crewOpening.bounds.y1);

    expect(lapelOpening.hasInteriorOpening).toBe(true);
    expect(lapelOpening.openingShape).toBe('v_neck');
    expect(lapelOpening.bounds.y1).toBeGreaterThan(crewOpening.bounds.y1);

    // High-neck / turtleneck must NEVER be carved
    expect(highNeckOpening.hasInteriorOpening).toBe(false);
  });

  test('never masks chest graphic logos below the collar zone', () => {
    const W = 120;
    const H = 140;
    const rgba = makeRgba(W, H, (x, y) => {
      const dx = Math.abs(x - 60);
      if (y < 8 || y > 130 || dx > 42) return [0, 0, 0, 0];
      // Bold dark graphic print on mid-chest (y: 52..84)
      if (y >= 52 && y <= 84 && dx <= 20) return [20, 20, 25, 255];
      return [238, 238, 238, 255];
    });

    const opening = detectGarmentInteriorOpening(rgba, W, H, {
      rawSlot: 'top',
      garmentText: 'White Graphic Crew Tee',
    });
    expect(opening.bounds.y1).toBeLessThan(48);
    expect(opening.cavityMask[65 * W + 60]).toBe(0);
  });

  test('detects recessed inner rear waistband arc on pants without masking front button or legs', () => {
    const W = 100;
    const H = 160;
    const pants = makeRgba(W, H, (x, y) => {
      const dx = Math.abs(x - 50);
      if (y < 6 || y > 152 || dx > 34) return [0, 0, 0, 0];
      if (y > 46 && dx < 6) return [0, 0, 0, 0]; // leg gap
      // Dark recessed inner rear waistband arc visible above front waistband (y: 6..15)
      if (y >= 6 && y <= 15 && dx <= 24) return [42, 52, 72, 255];
      // Front denim body
      return [96, 128, 168, 255];
    });

    const opening = detectGarmentInteriorOpening(pants, W, H, { rawSlot: 'bottom' });
    expect(opening.hasInteriorOpening).toBe(true);
    expect(opening.openingShape).toBe('waist_arc');
    expect(opening.cavityMask[10 * W + 50]).toBe(1);
    expect(opening.cavityMask[24 * W + 50]).toBe(0); // front fly/button untouched
    expect(opening.cavityMask[90 * W + 30]).toBe(0); // leg untouched
  });

  test('3D Brown Satin Bomber Jacket carves anatomical neck opening and excludes inner label UVs from chest (worn vs standalone)', () => {
    const layoutWithInterior = {
      uTorsoL: 0.16,
      uTorsoR: 0.84,
      uTorsoCenter: 0.50,
      vTorsoTop: 0.96,
      vTorsoBot: 0.04,
      interiorOpening: {
        hasInteriorOpening: true,
        source: 'detected_collar_cavity',
        openingShape: 'zip_crew',
        vCollarTopRim: 0.95,
        vFrontCollarRim: 0.74,
      },
    };

    for (const isMale of [false, true]) {
      const geo = createRealisticTopGeometry({
        isMale,
        isOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        garmentText: 'Brown Satin Bomber Jacket',
        topUvLayout: layoutWithInterior,
      });

      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      const nx = 44;
      const midFrontIdx = nx / 2; // theta = 0 (dead-center front neckline)
      const sideIdx = Math.round(nx * 0.75); // shoulder/side neckline

      // 1. Front center neckline dips cleanly BELOW the side/shoulder line (no flat red-ellipse slit!)
      expect(pos.getY(midFrontIdx)).toBeLessThan(pos.getY(sideIdx) - 0.025);

      // 2. Front chest torso UVs stay strictly BELOW vFrontCollarRim (0.74) so neither inner label
      //    nor the flat U-shaped collar band from the photo is painted onto the chest!
      const frontGroup = geo.groups[0];
      const idxArr = geo.index.array;
      const torsoVertCount = geo.userData?.armscyeMeta?.torsoVertCount ?? (29 * 45);
      let maxFrontUvY = -Infinity;
      for (let k = frontGroup.start; k < frontGroup.start + frontGroup.count; k++) {
        const vi = idxArr[k];
        if (vi >= torsoVertCount) continue;
        const v = uv.getY(vi);
        if (v > maxFrontUvY) maxFrontUvY = v;
      }
      expect(maxFrontUvY).toBeLessThanOrEqual(0.68);

      // 3. Bomber jacket uses a true 3D ribbed collar encircling the neck (Group 3), NOT flat lapels
      expect(geo.userData.hasLapelOuterwear).toBe(false);
      expect(geo.userData.hasRibbedCollar).toBe(true);
      expect(geo.groups.length).toBeGreaterThanOrEqual(3);
    }
  });

  test('3D tailored blazer carves front V-neck dip instead of flat top edge', () => {
    const geo = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      garmentText: 'Charcoal Tailored Blazer',
      topUvLayout: {
        uTorsoL: 0.18,
        uTorsoR: 0.82,
        uTorsoCenter: 0.50,
        vTorsoTop: 0.96,
        vTorsoBot: 0.04,
        interiorOpening: {
          hasInteriorOpening: true,
          openingShape: 'v_neck',
          vFrontCollarRim: 0.80,
        },
      },
    });
    const pos = geo.attributes.position;
    const nx = 44;
    expect(pos.getY(nx / 2)).toBeLessThan(pos.getY(Math.round(nx * 0.75)) - 0.10);
  });

  test('applyInteriorOpeningAlphaMask sets cavity pixels transparent on mock 2D canvas', () => {
    const W = 20;
    const H = 20;
    const buf = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      buf[i * 4] = 100;
      buf[i * 4 + 1] = 100;
      buf[i * 4 + 2] = 100;
      buf[i * 4 + 3] = 255;
    }
    const mask = new Uint8Array(W * H);
    mask[5 * W + 10] = 1;
    mask[6 * W + 10] = 1;
    mask[5 * W + 11] = 1;
    mask[6 * W + 11] = 1;
    const mockCanvas = {
      width: W,
      height: H,
      getContext: () => ({
        getImageData: () => ({ data: buf, width: W, height: H }),
        putImageData: () => {},
      }),
    };
    const ok = applyInteriorOpeningAlphaMask(mockCanvas, {
      hasInteriorOpening: true,
      bounds: { x0: 10, y0: 5, x1: 11, y1: 6 },
      cavityMask: mask,
    }, 0);
    expect(ok).toBe(true);
    expect(buf[(5 * W + 10) * 4 + 3]).toBe(0);
    expect(buf[(10 * W + 10) * 4 + 3]).toBe(255);

    // Also clears cavity pixels ABOVE bounds.y0 (top back-collar bridge on frontCanvas)
    mask[1 * W + 10] = 1;
    buf[(1 * W + 10) * 4 + 3] = 255;
    applyInteriorOpeningAlphaMask(mockCanvas, {
      hasInteriorOpening: true,
      bounds: { x0: 10, y0: 5, x1: 11, y1: 6 },
      cavityMask: mask,
    }, 0);
    expect(buf[(1 * W + 10) * 4 + 3]).toBe(0);
  });

  test('clears thin top back-collar rim bridge above detected blazer interior opening without touching outer shoulders', () => {
    const W = 120;
    const H = 140;
    const blazer = makeRgba(W, H, (x, y) => {
      const dx = Math.abs(x - 60);
      if (y < 2 || y > 132 || dx > 48) return [0, 0, 0, 0];
      // Sloped shoulders start lower than the raised back-collar top rim (y = 2..4)
      if (y < 20 && dx > 18 + y * 1.4) return [0, 0, 0, 0];
      // Thin grey top back-collar rim spanning the top rows y = 2..4
      if (y >= 2 && y <= 4) return [145, 148, 152, 255];
      // White inner lining + black brand label inside V opening
      if (y >= 5 && y <= 24 && dx <= 10) return [24, 26, 30, 255];
      if (y >= 5 && y <= 46 && dx <= Math.max(0, 14 - (y - 5) * 0.34)) return [230, 232, 236, 255];
      return [145, 148, 152, 255];
    });

    const opening = detectGarmentInteriorOpening(blazer, W, H, {
      rawSlot: 'outerwear',
      garmentText: 'Grey Single-Breasted Blazer',
      topUvLayout: { uTorsoL: 0.14, uTorsoR: 0.86, uTorsoCenter: 0.50 },
    });

    expect(opening.hasInteriorOpening).toBe(true);
    // Top center horizontal back-collar bridge AND upper corner tabs (y = 2..4) must be cleared
    expect(opening.cavityMask[3 * W + 60]).toBe(1);
    expect(opening.cavityMask[3 * W + (opening.bounds.x0 + 1)]).toBe(1);
    expect(opening.cavityMask[3 * W + (opening.bounds.x1 - 1)]).toBe(1);
    // Outer shoulders and chest below opening must remain untouched
    expect(opening.cavityMask[22 * W + 24]).toBe(0);
    expect(opening.cavityMask[22 * W + 96]).toBe(0);
    expect(opening.cavityMask[80 * W + 60]).toBe(0);

    // Back-collar panel extractor keeps top collar pixels for rendering behind the avatar's neck
    // while leaving chest/torso below the collar completely transparent (alpha = 0).
    const origCreateElement = document.createElement.bind(document);
    const makeMockCanvas = (initialBuf = null) => {
      const store = initialBuf ? new Uint8ClampedArray(initialBuf) : new Uint8ClampedArray(W * H * 4);
      const canvas = {
        width: W,
        height: H,
        _buf: store,
        getContext: () => ({
          drawImage: (src) => {
            if (src && src._buf) store.set(src._buf);
          },
          getImageData: () => ({ data: store, width: W, height: H }),
          putImageData: (imgData) => {
            if (imgData?.data && imgData.data !== store) store.set(imgData.data);
          },
        }),
      };
      return canvas;
    };
    const srcCanvas = makeMockCanvas(blazer);
    document.createElement = (tag) => (tag === 'canvas' ? makeMockCanvas() : origCreateElement(tag));
    try {
      const backPanel = buildCollarBackPanelCanvas(srcCanvas, { ...opening, width: W, height: H });
      expect(backPanel).not.toBeNull();
      const bPx = backPanel._buf;
      expect(bPx[(3 * W + 60) * 4 + 3]).toBeGreaterThan(200);
      expect(bPx[(80 * W + 60) * 4 + 3]).toBe(0);
      expect(bPx[(22 * W + 24) * 4 + 3]).toBe(0);
    } finally {
      document.createElement = origCreateElement;
    }
  });

  test('does not erase a full-width dark navy horizontal Fair Isle stripe across a cream sweater', () => {
    const W = 120;
    const H = 120;
    const rgba = makeRgba(W, H, (x, y) => {
      if (x < 14 || x >= W - 14) return [0, 0, 0, 0];
      const isDarkStripe = y >= 14 && y <= 34;
      return isDarkStripe ? [18, 24, 46, 255] : [242, 238, 226, 255];
    });
    const res = detectGarmentInteriorOpening(rgba, W, H, {
      rawSlot: 'top',
      garmentText: 'Cream Fair Isle Knit Sweater',
      allowGeometricFallback: false,
    });
    expect(res.hasInteriorOpening).toBe(false);
  });

  test('clears top stand-collar bridge on geometric_fallback dark raincoat so no black ribbon floats across the neck', () => {
    const W = 180;
    const H = 120;
    // Mirrors black cycling raincoat cutout: solid dark collar rising above sloped shoulders,
    // zero transparent keyhole or bright inner label -> triggers geometric_fallback.
    const coat = makeRgba(W, H, (x, y) => {
      const dx = Math.abs(x - W * 0.5);
      if (y < 2 || y > 116) return [0, 0, 0, 0];
      if (y < 20 && dx > 10 + y * 1.45) return [0, 0, 0, 0];
      if (dx > 78) return [0, 0, 0, 0];
      return [28, 30, 32, 255];
    });
    const opening = detectGarmentInteriorOpening(coat, W, H, {
      rawSlot: 'outerwear',
      garmentText: 'Black reflective raincoat',
      collarStyle: 'collar',
      allowGeometricFallback: true,
    });
    expect(opening.hasInteriorOpening).toBe(true);
    expect(opening.source).toBe('geometric_fallback');
    expect(opening.bounds.y0).toBeGreaterThan(0);
    // Every center row from y = 2 down into the opening must be masked (no floating black ribbon!)
    for (let y = 2; y <= opening.bounds.y0; y++) {
      expect(opening.cavityMask[y * W + Math.floor(W * 0.5)]).toBe(1);
    }
    // Outer chest and shoulders stay untouched
    expect(opening.cavityMask[60 * W + Math.floor(W * 0.5)]).toBe(0);
    expect(opening.cavityMask[30 * W + 30]).toBe(0);
    expect(opening.cavityMask[30 * W + 150]).toBe(0);
  });

  test('detects full deep lapel V-opening on dark navy suit jacket and excludes inner back lining from 3D front chest', () => {
    const W = 160;
    const H = 180;
    const cx = W * 0.5;
    // Synthetic two-button dark navy suit jacket mirroring ghost-mannequin photos:
    // - Matte dark navy wool outer shell rgb(32, 38, 59)
    // - Subtle glossy dark navy inner back lining rgb(46, 54, 78) inside V from y=6 to top button y=88 (~49% H)
    // - Crisp rolled lapel bevel along diagonal edges
    const navyBlazer = makeRgba(W, H, (x, y) => {
      const dx = Math.abs(x - cx);
      if (y < 4 || y > 172 || dx > 62) return [0, 0, 0, 0];
      if (y < 24 && dx > 22 + y * 1.7) return [0, 0, 0, 0];
      if (y >= 4 && y <= 88) {
        const halfV = Math.max(0, 20 * (1 - (y - 4) / 84));
        if (dx < halfV) {
          // Subtle inner satin lining (slightly brighter near top, shadowed lower down)
          const boost = y < 44 ? 18 : 8;
          return [32 + boost, 38 + boost, 59 + boost, 255];
        }
        if (Math.abs(dx - halfV) <= 2) {
          // Lapel fold highlight ridge
          return [52, 60, 86, 255];
        }
      }
      return [32, 38, 59, 255];
    });

    const opening = detectGarmentInteriorOpening(navyBlazer, W, H, {
      rawSlot: 'outerwear',
      garmentText: 'tailored navy + suit jacket with notch lapels and two-button front closure',
      topUvLayout: { uTorsoL: 0.18, uTorsoR: 0.82, uTorsoCenter: 0.50 },
    });

    expect(opening.hasInteriorOpening).toBe(true);
    expect(opening.openingShape).toBe('v_neck');
    expect(opening.vFrontCollarRim).toBeLessThanOrEqual(0.56);
    expect(opening.uCenter).toBeCloseTo(0.50, 2);
    expect(opening.uHalfTop).toBeGreaterThan(0.08);

    const geo = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      garmentText: 'tailored navy + suit jacket with notch lapels and two-button front closure',
      topUvLayout: {
        uTorsoL: 0.18,
        uTorsoR: 0.82,
        uTorsoCenter: 0.50,
        uTorsoHalf: 0.32,
        vTorsoTop: 0.96,
        vTorsoBot: 0.04,
        interiorOpening: {
          hasInteriorOpening: true,
          source: opening.source,
          openingShape: opening.openingShape,
          bounds: opening.bounds,
          xCenterPx: opening.xCenterPx,
          uCenter: opening.uCenter,
          uHalfTop: opening.uHalfTop,
          vCollarTopRim: opening.vCollarTopRim,
          vFrontCollarRim: opening.vFrontCollarRim,
        },
      },
    });

    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const frontGrp = geo.groups[0];
    const idx = geo.index.array;
    const torsoVertCount = 29 * 45;
    let centerTopY = -Infinity;
    let sideTopY = -Infinity;
    let vertsInsideInnerBackLining = 0;
    for (let k = frontGrp.start; k < frontGrp.start + frontGrp.count; k++) {
      const vi = idx[k];
      if (vi >= torsoVertCount) continue;
      const x = pos.getX(vi);
      const y = pos.getY(vi);
      const z = pos.getZ(vi);
      if (Math.abs(x) < 0.008 && z > 0.05 && y > centerTopY) centerTopY = y;
      if (Math.abs(x) > 0.07 && Math.abs(x) < 0.13 && y > sideTopY) sideTopY = y;
      const u = uv.getX(vi);
      const v = uv.getY(vi);
      // Interior V-lining triangle above vFrontCollarRim + 0.02 must NEVER be sampled by front chest
      if (v > opening.vFrontCollarRim + 0.02) {
        const t = (v - opening.vFrontCollarRim) / Math.max(0.05, opening.vCollarTopRim - opening.vFrontCollarRim);
        const liningHalfU = opening.uHalfTop * t;
        if (Math.abs(u - opening.uCenter) < liningHalfU * 0.90) {
          vertsInsideInnerBackLining++;
        }
      }
    }
    // Physically carved deep V down to top button (>= 26 cm dip below shoulders)
    expect(sideTopY - centerTopY).toBeGreaterThanOrEqual(0.26);
    expect(vertsInsideInnerBackLining).toBe(0);
  });

  test('buttoned V-neck cardigan, shawl/V-neck sweater, V-neck dress, and V-neck jumpsuit exclude inner back cavities from 3D front UVs', () => {
    const vOpeningMeta = {
      hasInteriorOpening: true,
      source: 'detected_collar_cavity',
      openingShape: 'v_neck',
      uCenter: 0.50,
      uHalfTop: 0.11,
      vCollarTopRim: 0.96,
      vFrontCollarRim: 0.68,
    };
    const uvLayout = {
      uTorsoL: 0.22,
      uTorsoR: 0.78,
      uTorsoCenter: 0.50,
      uTorsoHalf: 0.28,
      vTorsoTop: 0.96,
      vTorsoBot: 0.04,
      interiorOpening: vOpeningMeta,
    };

    const countInCavity = (geo, torsoVertLimit) => {
      const uv = geo.attributes.uv;
      const frontGrp = geo.groups[0];
      const idx = geo.index.array;
      let hits = 0;
      for (let k = frontGrp.start; k < frontGrp.start + frontGrp.count; k++) {
        const vi = idx[k];
        if (vi >= torsoVertLimit) continue;
        const u = uv.getX(vi);
        const v = uv.getY(vi);
        if (v > vOpeningMeta.vFrontCollarRim + 0.02) {
          const t = (v - vOpeningMeta.vFrontCollarRim) / (vOpeningMeta.vCollarTopRim - vOpeningMeta.vFrontCollarRim);
          if (Math.abs(u - 0.50) < vOpeningMeta.uHalfTop * t * 0.90) hits++;
        }
      }
      return hits;
    };

    // 1. Buttoned cardigan opens into a deep V (not a closed crew wall) with 0 inner-back UVs
    const buttonedCardigan = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      closureStyle: 'button_up',
      garmentText: 'Buttoned V-Neck Knit Cardigan',
      topUvLayout: uvLayout,
    });
    const cPos = buttonedCardigan.attributes.position;
    expect(cPos.getY(22)).toBeLessThan(cPos.getY(33) - 0.14);
    expect(countInCavity(buttonedCardigan, 29 * 45)).toBe(0);

    // 2. Shawl-collar pullover sweater carves V-neck with 0 inner-back UVs
    const shawlSweater = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: false,
      hasSleeves: true,
      sleeveFactor: 1.0,
      garmentText: 'Fine-Knit Shawl-Collar Pullover Sweater',
      topUvLayout: uvLayout,
    });
    expect(countInCavity(shawlSweater, 29 * 45)).toBe(0);

    // 3. V-neck wrap dress excludes inner-back cavity UVs
    const vDress = createRealisticDressGeometry({
      isMale: false,
      hasSleeves: false,
      garmentText: 'Deep V-Neck Wrap Midi Dress',
      topUvLayout: uvLayout,
    });
    expect(countInCavity(vDress, 45 * 45)).toBe(0);

    // 4. V-neck jumpsuit excludes inner-back cavity UVs
    const vJumpsuit = createRealisticJumpsuitGeometry({
      isMale: false,
      hasSleeves: false,
      garmentText: 'Deep V-Neck Tailored Jumpsuit',
      topUvLayout: uvLayout,
    });
    expect(countInCavity(vJumpsuit, 31 * 45)).toBe(0);
  });

  test('detects wide deep V-neck inner back and vertical tag on white-on-white ribbed racerback bralette while preserving shoulder straps and underbust band', () => {
    const W = 120;
    const H = 114;
    const rgba = makeRgba(W, H, (x, y) => {
      const nx = x / W;
      const ny = y / H;
      const dx = Math.abs(nx - 0.5);
      if (ny < 0.16) {
        if ((nx >= 0.10 && nx <= 0.22) || (nx >= 0.78 && nx <= 0.90)) return [242, 239, 232, 255];
        return [0, 0, 0, 0];
      }
      if (ny > 0.98) return [0, 0, 0, 0];
      const outerHalf = ny < 0.48 ? 0.42 : (ny < 0.74 ? 0.48 : 0.44);
      if (dx > outerHalf) return [0, 0, 0, 0];
      const vHalf = ny < 0.68 ? 0.30 * (1 - ny / 0.68) : 0;
      if (dx < vHalf) {
        if (ny >= 0.18 && ny <= 0.34 && dx <= 0.02) return [196, 190, 180, 255]; // vertical label
        if (ny >= 0.20 && ny <= 0.44 && dx > vHalf * 0.48 && dx < vHalf * 0.92) return [0, 0, 0, 0]; // racerback cutout
        return [232, 229, 222, 255]; // inner back wall
      }
      if (Math.abs(dx - vHalf) <= 0.02 && ny < 0.68) return [212, 208, 198, 255]; // wrap V-seam
      return [242, 239, 232, 255];
    });

    const opening = detectGarmentInteriorOpening(rgba, W, H, {
      rawSlot: 'top',
      garmentText: 'White Ribbed V-Neck Bralette with wide racerback straps',
      allowGeometricFallback: true,
    });

    expect(opening.hasInteriorOpening).toBe(true);
    expect(opening.openingShape).toBe('v_neck');
    expect(opening.vFrontCollarRim).toBeLessThanOrEqual(0.42);
    // Inner back + vertical brand tag inside deep V-neck must be masked out
    expect(opening.cavityMask[Math.floor(H * 0.26) * W + Math.floor(W * 0.50)]).toBe(1);
    expect(opening.cavityMask[Math.floor(H * 0.45) * W + Math.floor(W * 0.50)]).toBe(1);
    // Outer shoulder straps and lower underbust band must NEVER be masked
    expect(opening.cavityMask[Math.floor(H * 0.08) * W + Math.floor(W * 0.15)]).toBe(0);
    expect(opening.cavityMask[Math.floor(H * 0.08) * W + Math.floor(W * 0.85)]).toBe(0);
    expect(opening.cavityMask[Math.floor(H * 0.86) * W + Math.floor(W * 0.50)]).toBe(0);
  });
});
