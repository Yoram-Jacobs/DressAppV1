import * as THREE from 'three';
import {
  createRealisticTopGeometry,
  createRealisticDressGeometry,
  createRealisticJumpsuitGeometry,
  createRealisticSwimwearGeometry,
} from '../garmentBuilder3D';
import { classifyInteriorAlphaHoles } from '../garmentTextureLoader';
import { detectGarmentInteriorOpening, buildOpenFrontBackPanelCanvas } from '../fabricPixelSynth';
import { DEFAULT_TORSO_FEMALE, bakeAvatarMorphTargets } from '../avatarAnatomyMath';
import { patchModernUnderwearShaderSource, MODERN_UNDERWEAR_CACHE_KEY } from '../avatarUnderwearShader';
import { buildAvatarMorphField, applyAvatarMorphsToGeometry } from '../avatarMorphField';
import { ONBOARDING_STATIC_DATASET } from '../onboardingDataset';
import { resolveEffectiveCategoryKey } from '@dressapp/api-client';
import { normalizeAvatarViewerGarments } from '../garmentStageNormalizer';

function sampleFemaleTorso(y) {
  if (y >= DEFAULT_TORSO_FEMALE[0].y) return { ...DEFAULT_TORSO_FEMALE[0] };
  const last = DEFAULT_TORSO_FEMALE[DEFAULT_TORSO_FEMALE.length - 1];
  if (y <= last.y) return { ...last };
  for (let i = 0; i < DEFAULT_TORSO_FEMALE.length - 1; i++) {
    const p1 = DEFAULT_TORSO_FEMALE[i];
    const p2 = DEFAULT_TORSO_FEMALE[i + 1];
    if (y <= p1.y && y >= p2.y) {
      const t = (p1.y - y) / Math.max(1e-5, p1.y - p2.y);
      return {
        y,
        rx: p1.rx * (1 - t) + p2.rx * t,
        cz: p1.cz * (1 - t) + p2.cz * t,
        rzFront: p1.rzFront * (1 - t) + p2.rzFront * t,
        rzBack: p1.rzBack * (1 - t) + p2.rzBack * t,
      };
    }
  }
  return { ...last };
}

function countFrontCenterTriangles(geo, { yMin, yMax, halfX = 0.04, minZ = 0.03 }) {
  const pos = geo.attributes.position;
  const idx = geo.index;
  if (!idx) return 0;
  let count = 0;
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i);
    const b = idx.getX(i + 1);
    const c = idx.getX(i + 2);
    const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    if (cz > minZ && Math.abs(cx) < halfX && cy >= yMin && cy <= yMax) {
      count++;
    }
  }
  return count;
}

function makeTestRgba(w, h, fill = [0, 0, 0, 0]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = fill[0];
    data[i * 4 + 1] = fill[1];
    data[i * 4 + 2] = fill[2];
    data[i * 4 + 3] = fill[3];
  }
  return { data, width: w, height: h };
}

function fillRect(img, x0, y0, x1, y1, rgba) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const o = (y * img.width + x) * 4;
      img.data[o] = rgba[0];
      img.data[o + 1] = rgba[1];
      img.data[o + 2] = rgba[2];
      img.data[o + 3] = rgba[3];
    }
  }
}

describe('Longline open-front cardigan 3D & 2D rendering + starter capsule integrity', () => {
  const cardiganCases = [
    {
      label: 'legacy DB doc (no garment_anatomy)',
      garment: {
        id: 'w_cardigan_long_black',
        title: 'Longline Open-Front Modest Cardigan',
        name: 'Longline Open-Front Modest Cardigan',
        caption: 'Soft black longline open-front knit cardigan for relaxed modest layering.',
        category: 'Outerwear',
        sub_category: 'Cardigan',
        item_type: 'Longline Open Cardigan',
      },
    },
    {
      label: 'updated starter doc (with garment_anatomy)',
      garment: {
        id: 'w_cardigan_long_black',
        title: 'Longline Open-Front Modest Cardigan',
        name: 'Longline Open-Front Modest Cardigan',
        caption: 'Soft black longline open-front knit cardigan for relaxed modest layering.',
        category: 'Outerwear',
        sub_category: 'Cardigan',
        item_type: 'Longline Open Cardigan',
        fit: 'relaxed',
        garment_anatomy: {
          closure_style: 'open_front',
          has_front_opening: true,
          sleeve_length: 'long',
          hem_landmark: 'above_knee',
          silhouette_shape: 'straight',
        },
      },
    },
  ];

  test.each(cardiganCases)(
    '3D open-front cardigan ($label) has open front, natural shoulders, smooth rim, and lower-body clearance',
    ({ garment }) => {
      const garmentText = `${garment.title} ${garment.caption} ${garment.sub_category} ${garment.item_type}`;
      const geo = createRealisticTopGeometry({
        isMale: false,
        isOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        garmentText,
        garment,
        closureStyle: garment.garment_anatomy?.closure_style || null,
      });

      expect(geo.userData.isOpenFront).toBe(true);
      expect(geo.userData.hasFrontOpening).toBe(true);
      expect(geo.userData.isSoftKnitOuter).toBe(true);

      const pos = geo.attributes.position;
      const nx = 44;

      // 1. Zero triangles cross the center-front opening channel
      const blockingTris = countFrontCenterTriangles(geo, {
        yMin: geo.userData.yBottom + 0.04,
        yMax: 1.38,
        halfX: 0.04,
        minZ: 0.03,
      });
      expect(blockingTris).toBe(0);

      // 2. Seamless fitted round collar hugging the neck base 360° (zero shoulder holes / hunchback)
      const neckCz = 0.019;
      let rearCollarMaxY = -Infinity;
      let maxTopRingAbsX = 0;
      let maxTopRingRadius = 0;
      let maxShoulderSlopeY = -Infinity;
      for (let j = 0; j <= nx; j++) {
        const x = pos.getX(j);
        const absX = Math.abs(x);
        const y = pos.getY(j);
        const z = pos.getZ(j);
        if (z < 0 && absX < 0.08 && y > rearCollarMaxY) rearCollarMaxY = y;
        maxTopRingAbsX = Math.max(maxTopRingAbsX, absX);
        maxTopRingRadius = Math.max(maxTopRingRadius, Math.hypot(x, z - neckCz));
      }
      const torsoCount = geo.userData.armscyeMeta?.torsoVertCount || pos.count;
      for (let i = 0; i < torsoCount; i++) {
        const absX = Math.abs(pos.getX(i));
        if (absX >= 0.145 && absX <= 0.195) {
          maxShoulderSlopeY = Math.max(maxShoulderSlopeY, pos.getY(i));
        }
      }
      expect(rearCollarMaxY).toBeLessThanOrEqual(1.445);
      expect(maxTopRingAbsX).toBeLessThanOrEqual(0.105);
      expect(maxTopRingRadius).toBeLessThanOrEqual(0.115);
      expect(maxShoulderSlopeY).toBeLessThanOrEqual(1.415);
      expect(rearCollarMaxY - maxShoulderSlopeY).toBeGreaterThanOrEqual(0.022);

      // 3. Zero pointed collar-to-front corner flap along unbroken top rim
      let maxTopStepY = 0;
      for (let j = 0; j < nx; j++) {
        const dy = Math.abs(pos.getY(j + 1) - pos.getY(j));
        if (dy > maxTopStepY) maxTopStepY = dy;
      }
      expect(maxTopStepY).toBeLessThanOrEqual(0.015);

      // 4. Lower back/hip clearance avoids jeans poke-through below y = 0.90
      let minHipSideClear = Infinity;
      for (let i = 0; i < (geo.userData.armscyeMeta?.torsoVertCount || pos.count); i++) {
        const y = pos.getY(i);
        if (y >= 0.72 && y <= 0.90) {
          const torso = sampleFemaleTorso(y);
          const x = pos.getX(i);
          const z = pos.getZ(i);
          if (Math.abs(z - torso.cz) < 0.025 && Math.abs(x) > 0.05) {
            minHipSideClear = Math.min(minHipSideClear, Math.abs(x) - torso.rx);
          }
          if (Math.abs(x) < torso.rx * 0.45 && z < torso.cz - torso.rzBack * 0.8) {
            expect(torso.cz - z - torso.rzBack).toBeGreaterThanOrEqual(0.012);
          }
        }
      }
      expect(minHipSideClear).toBeGreaterThanOrEqual(0.018);
    }
  );

  test('closed outerwear (zipped jacket, buttoned blazer, pullover hoodie) stays closed with smooth lapel rim', () => {
    const zipped = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      garmentText: 'Black Zip-Up Bomber Jacket',
      closureStyle: 'zip_up',
    });
    const blazer = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      garmentText: 'Navy Tailored Blazer',
      closureStyle: 'button_up',
    });
    const hoodie = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      isHooded: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      garmentText: 'Olive Pullover Hoodie',
      closureStyle: 'pullover',
    });

    for (const geo of [zipped, blazer, hoodie]) {
      expect(geo.userData.isOpenFront).toBe(false);
      expect(
        countFrontCenterTriangles(geo, { yMin: 1.02, yMax: 1.24, halfX: 0.04, minZ: 0.03 })
      ).toBeGreaterThan(0);
    }

    // Structured blazer collar-to-lapel rim stays smooth across shoulder crest (no vertical cliff flap)
    const bPos = blazer.attributes.position;
    let maxBlazerStepY = 0;
    let maxBlazerShoulderCrestStepY = 0;
    for (let j = 0; j < 44; j++) {
      const dy = Math.abs(bPos.getY(j + 1) - bPos.getY(j));
      maxBlazerStepY = Math.max(maxBlazerStepY, dy);
      const thetaMid = -Math.PI + ((j + 0.5) / 44) * 2 * Math.PI;
      if (Math.abs(Math.cos(thetaMid)) <= 0.50) {
        maxBlazerShoulderCrestStepY = Math.max(maxBlazerShoulderCrestStepY, dy);
      }
    }
    expect(maxBlazerShoulderCrestStepY).toBeLessThanOrEqual(0.015);
    expect(maxBlazerStepY).toBeLessThanOrEqual(0.052);
  });

  test('classifyInteriorAlphaHoles leaves enclosed dark armpit triangles transparent (no white slashes)', () => {
    const img = makeTestRgba(120, 160, [0, 0, 0, 0]);
    // Dark cardigan body + arms enclosing two triangular-like armpit gaps
    fillRect(img, 14, 18, 106, 152, [32, 33, 37, 255]);
    // Left armpit gap centered around nx ≈ 0.21, ny ≈ 0.40 (~0.5% area, bh/bw ≈ 1.4, no bright fringe)
    fillRect(img, 22, 57, 29, 69, [0, 0, 0, 0]);
    // Right armpit gap centered around nx ≈ 0.79, ny ≈ 0.40
    fillRect(img, 90, 57, 97, 69, [0, 0, 0, 0]);

    const res = classifyInteriorAlphaHoles(img, {
      dominantColor: '#24262B',
      rawSlot: 'outerwear',
      preserveNeckKeyhole: true,
    });
    expect(res.inkHoles.length).toBe(0);
    const lateral = res.cutoutHoles.filter((h) => h.reason === 'lateral_sleeve_gap');
    expect(lateral.length).toBe(2);
  });

  test('detectGarmentInteriorOpening carves full-height open-front channel while preserving front placket panels', () => {
    const W = 120;
    const H = 160;
    const img = makeTestRgba(W, H, [0, 0, 0, 0]);
    // Cardigan trunk + darker inner back wall
    fillRect(img, 24, 10, 96, 156, [34, 36, 40, 255]);
    fillRect(img, 50, 14, 70, 144, [24, 24, 26, 255]);
    // Transparent bottom-center open-front hem notch
    fillRect(img, 52, 145, 68, 159, [0, 0, 0, 0]);

    const opening = detectGarmentInteriorOpening(img.data, W, H, {
      rawSlot: 'outerwear',
      garmentText: 'Longline Open-Front Modest Cardigan',
      allowGeometricFallback: true,
    });

    expect(opening.hasInteriorOpening).toBe(true);
    expect(opening.isFullHeightOpenFront).toBe(true);
    expect(opening.openingShape).toBe('open_front');
    expect(opening.source).toBe('detected_open_front_notch');
    expect(opening.vFrontCollarRim).toBeNull();

    // Center opening masked from collar to hem
    for (const fracY of [0.15, 0.50, 0.85]) {
      const y = Math.floor(H * fracY);
      expect(opening.cavityMask[y * W + 60]).toBe(1);
    }
    // Left and right front placket panels stay opaque (unmasked)
    const midY = Math.floor(H * 0.50);
    expect(opening.cavityMask[midY * W + Math.floor(W * 0.35)]).toBe(0);
    expect(opening.cavityMask[midY * W + Math.floor(W * 0.65)]).toBe(0);
  });

  test('all starter capsule outerwear and dress items build valid finite 3D geometry', () => {
    const starterItems = ONBOARDING_STATIC_DATASET.filter(
      (it) =>
        it.is_starter_capsule &&
        ['outerwear', 'full_body'].includes(String(it.silhouette_group || '').toLowerCase())
    );
    expect(starterItems.length).toBeGreaterThanOrEqual(4);

    for (const item of starterItems) {
      const isMale = item.sex === 'male';
      const isDress = String(item.silhouette_group || '').toLowerCase() === 'full_body';
      const text = `${item.title || ''} ${item.name || ''} ${item.caption || ''} ${item.sub_category || ''} ${item.item_type || ''}`;
      const geo = isDress
        ? createRealisticDressGeometry({
            isMale,
            hasSleeves: true,
            sleeveFactor: 0.25,
            garmentText: text,
            garment: item,
          })
        : createRealisticTopGeometry({
            isMale,
            isOuterwear: true,
            hasSleeves: true,
            sleeveFactor: 1.0,
            garmentText: text,
            garment: item,
            closureStyle: item.garment_anatomy?.closure_style || null,
          });

      const pos = geo.attributes.position;
      expect(pos.count).toBeGreaterThan(100);
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
      }

      if (!isMale && !isDress) {
        let rearMaxY = -Infinity;
        for (let i = 0; i < 45; i++) {
          if (pos.getZ(i) < 0 && Math.abs(pos.getX(i)) < 0.08) {
            rearMaxY = Math.max(rearMaxY, pos.getY(i));
          }
        }
        expect(rearMaxY).toBeLessThanOrEqual(1.453);
      }

      if (/open[-\s]?front/i.test(text) && !isDress) {
        expect(geo.userData.isOpenFront).toBe(true);
      }
    }
  });

  test('buildOpenFrontBackPanelCanvas extracts shaded interior back panel below 0.24*h only', () => {
    const W = 40;
    const H = 60;
    const rgba = new Uint8ClampedArray(W * H * 4);
    const cavityMask = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        rgba[o] = 100;
        rgba[o + 1] = 100;
        rgba[o + 2] = 100;
        rgba[o + 3] = 255;
        if (x >= 14 && x <= 25) {
          cavityMask[y * W + x] = 1;
        }
      }
    }

    const origCreateElement = document.createElement.bind(document);
    let writtenPx = null;
    const spy = jest.spyOn(document, 'createElement').mockImplementation((tag) => {
      if (tag === 'canvas') {
        return {
          width: W,
          height: H,
          getContext: () => ({
            drawImage: () => {},
            getImageData: () => ({ data: new Uint8ClampedArray(rgba) }),
            putImageData: (imgData) => {
              writtenPx = new Uint8ClampedArray(imgData.data);
            },
          }),
        };
      }
      return origCreateElement(tag);
    });

    try {
      const res = buildOpenFrontBackPanelCanvas(
        { width: W, height: H },
        { isFullHeightOpenFront: true, cavityMask, width: W, height: H }
      );
      expect(res).not.toBeNull();
      expect(writtenPx).not.toBeNull();
      // Above 0.20*H is cleared so nothing peeks above collar/neck
      const topIdx = (Math.floor(H * 0.15) * W + 20) * 4;
      expect(writtenPx[topIdx + 3]).toBe(0);
      // Outside center channel (far left sleeve/panel) is cleared
      const sideIdx = (Math.floor(H * 0.65) * W + 2) * 4;
      expect(writtenPx[sideIdx + 3]).toBe(0);
      // Inside center channel below 0.24*H is kept opaque and slightly darkened
      const midIdx = (Math.floor(H * 0.65) * W + 20) * 4;
      expect(writtenPx[midIdx + 3]).toBe(255);
      expect(writtenPx[midIdx]).toBeLessThanOrEqual(85);
    } finally {
      spy.mockRestore();
    }
  });

  test('bakeAvatarMorphTargets preserves unmorphed aRestPosition so bra stays glued to breasts', () => {
    const baseGeo = new THREE.BufferGeometry();
    baseGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([0.05, 1.24, 0.11, -0.05, 1.24, 0.11]), 3)
    );
    const tallDelta = new THREE.BufferAttribute(new Float32Array([0.0, 0.35, 0.0, 0.0, 0.35, 0.0]), 3);
    baseGeo.morphAttributes = { position: [tallDelta] };
    baseGeo.morphTargetsRelative = true;

    const baked = bakeAvatarMorphTargets(baseGeo, { tall: 0 }, { tall: 1.0 });
    expect(baked).not.toBeNull();
    expect(baked.attributes.position.getY(0)).toBeCloseTo(1.59, 5);
    expect(baked.attributes.aRestPosition).toBeDefined();
    expect(baked.attributes.aRestPosition.getY(0)).toBeCloseTo(1.24, 5);
    expect(baked.attributes.aRestPosition.getY(1)).toBeCloseTo(1.24, 5);

    const mockShader = {
      vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>',
    };
    expect(MODERN_UNDERWEAR_CACHE_KEY).toBe('dressapp-modern-bikini-v5');
    expect(patchModernUnderwearShaderSource(mockShader)).toBe(true);
    expect(mockShader.vertexShader).toContain('attribute vec3 aRestPosition;');
    expect(mockShader.vertexShader).toContain('vAvatarRestPos = (dot(aRestPosition, aRestPosition) > 1e-6) ? aRestPosition : position;');
  });

  test('taxonomy ignores styling captions so tees stay base_layer and 2D normalizer preserves mid_layer + outerwear', () => {
    const blackTee = {
      id: 'w_tee_black',
      title: 'Essential Black Fitted Cotton T-Shirt',
      name: 'Essential Black Fitted Cotton T-Shirt',
      category: 'Top',
      sub_category: 'T-Shirt',
      item_type: 'Fitted Crew-Neck T-Shirt',
      caption: 'Sleek black fitted short-sleeve cotton t-shirt that pairs cleanly with jeans, skirts, or blazers.',
      image_url: 'https://example.com/tee.png',
    };
    const cardigan = {
      id: 'w_cardigan_long_black',
      title: 'Longline Open-Front Modest Cardigan',
      name: 'Longline Open-Front Modest Cardigan',
      category: 'Outerwear',
      sub_category: 'Cardigan',
      item_type: 'Longline Open-Front Cardigan',
      image_url: 'https://example.com/cardigan.png',
    };
    const trenchCoat = {
      id: 'w_coat_beige',
      title: 'Classic Beige Trench Coat',
      name: 'Classic Beige Trench Coat',
      category: 'Outerwear',
      sub_category: 'Coat',
      item_type: 'Trench Coat',
      image_url: 'https://example.com/coat.png',
    };

    expect(resolveEffectiveCategoryKey(blackTee)).toBe('base_layer');
    expect(resolveEffectiveCategoryKey(cardigan)).toBe('mid_layer');

    // Even a legacy draft storing the tee with role='outerwear' heals to 'top' and keeps the cardigan
    const healed = normalizeAvatarViewerGarments(
      [
        { ...blackTee, role: 'outerwear' },
        { ...cardigan, role: 'outerwear' },
      ],
      [blackTee, cardigan]
    );
    expect(healed.garments.top?.id).toBe('w_tee_black');
    expect(healed.garments.outerwear?.id).toBe('w_cardigan_long_black');

    // When both a mid-layer cardigan and an outer-shell coat are worn, neither is dropped
    const layered = normalizeAvatarViewerGarments(
      [
        { ...cardigan, role: 'outerwear' },
        { ...trenchCoat, role: 'outerwear' },
      ],
      [cardigan, trenchCoat]
    );
    expect(layered.garments.mid_layer?.id).toBe('w_cardigan_long_black');
    expect(layered.garments.outerwear?.id).toBe('w_coat_beige');
  });

  test('3D open-front placket stays straight up to the neck sides, inner tee collar stays unchanged under outerwear, and fitted tee shows clean waist/tuck silhouette', () => {
    const cardigan = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      garmentText: 'Longline Open-Front Modest Cardigan',
      closureStyle: 'open_front',
    });
    // At collar/upper-chest height, the front center opening stays unobstructed across ±0.045m
    expect(
      countFrontCenterTriangles(cardigan, {
        yMin: 1.38,
        yMax: 1.44,
        halfX: 0.045,
        minZ: 0.02,
      })
    ).toBe(0);

    // Inner T-shirt collar shape is preserved under outerwear (front/side Y within 0.005m)
    const teeStandalone = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: false,
      hasOuterwear: false,
      hasSleeves: true,
      sleeveFactor: 0.25,
      garmentText: 'Essential Black Fitted Cotton T-Shirt',
      fit: 'slim',
    });
    const teeUnderOuter = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: false,
      hasOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 0.25,
      garmentText: 'Essential Black Fitted Cotton T-Shirt',
      fit: 'slim',
    });
    const sampleCollar = (geo) => {
      const pos = geo.attributes.position;
      let frontY = -Infinity;
      let sideY = -Infinity;
      for (let j = 0; j <= 44; j++) {
        const x = pos.getX(j);
        const y = pos.getY(j);
        const z = pos.getZ(j);
        if (z > 0.04 && Math.abs(x) < 0.02) frontY = Math.max(frontY, y);
        if (Math.abs(x) > 0.045 && Math.abs(z - 0.019) < 0.02) sideY = Math.max(sideY, y);
      }
      return { frontY, sideY };
    };
    const cStandalone = sampleCollar(teeStandalone);
    const cUnderOuter = sampleCollar(teeUnderOuter);
    expect(Math.abs(cStandalone.frontY - cUnderOuter.frontY)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(cStandalone.sideY - cUnderOuter.sideY)).toBeLessThanOrEqual(0.005);

    // Slim fitted tee narrows cleanly at ribcage/waist (y = 1.15..1.20) for armpit air gap
    const sPos = teeStandalone.attributes.position;
    const sTorsoCount = teeStandalone.userData.armscyeMeta?.torsoVertCount || sPos.count;
    let maxRibX = 0;
    for (let i = 0; i < sTorsoCount; i++) {
      const y = sPos.getY(i);
      if (y >= 1.15 && y <= 1.20) {
        maxRibX = Math.max(maxRibX, Math.abs(sPos.getX(i)));
      }
    }
    expect(maxRibX).toBeLessThanOrEqual(0.152);

    // Tucked tee lower hem stays tucked radially inside jeans waistband at y <= 1.03
    const teeTucked = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: false,
      hasBottom: true,
      isTucked: true,
      hasSleeves: true,
      sleeveFactor: 0.25,
      garmentText: 'Essential Black Fitted Cotton T-Shirt',
      fit: 'slim',
    });
    const tPos = teeTucked.attributes.position;
    const tTorsoCount = teeTucked.userData.armscyeMeta?.torsoVertCount || tPos.count;
    for (let i = 0; i < tTorsoCount; i++) {
      const y = tPos.getY(i);
      const x = tPos.getX(i);
      const z = tPos.getZ(i);
      if (y <= 1.03 && Math.abs(x) < 0.06 && z < 0) {
        const torso = sampleFemaleTorso(y);
        expect(torso.cz - z).toBeLessThanOrEqual(torso.rzBack + 0.002);
      }
    }
  });

  test('continuous open-front placket has zero stepped midriff notches, and inverted-triangle morphed tee has smooth chest & buried sleeve roots', () => {
    const nx = 44;
    const ny = 28;
    const cardigan = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      garmentText: 'Longline Open-Front Modest Cardigan',
      closureStyle: 'open_front',
    });
    const cPos = cardigan.attributes.position;
    // j=0 is continuous right placket (x > 0), j=nx is continuous left placket (x < 0)
    for (let i = 0; i < ny; i++) {
      const xR0 = cPos.getX(i * (nx + 1));
      const xR1 = cPos.getX((i + 1) * (nx + 1));
      const xL0 = cPos.getX(i * (nx + 1) + nx);
      const xL1 = cPos.getX((i + 1) * (nx + 1) + nx);
      expect(xR0).toBeGreaterThan(0.03);
      expect(xL0).toBeLessThan(-0.03);
      expect(Math.abs(xR1 - xR0)).toBeLessThanOrEqual(0.012);
      expect(Math.abs(xL1 - xL0)).toBeLessThanOrEqual(0.012);
    }

    // Build synthetic female body mesh with inverted-triangle morph targets (shoulders_wide, waist_thin, busty)
    const bodyGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.65, 24, 24);
    bodyGeo.translate(0, 1.15, 0.025);
    const bp = bodyGeo.attributes.position;
    const makeDelta = (fn) => {
      const arr = new Float32Array(bp.count * 3);
      for (let i = 0; i < bp.count; i++) {
        const [dx, dy, dz] = fn(bp.getX(i), bp.getY(i), bp.getZ(i));
        arr[i * 3] = dx;
        arr[i * 3 + 1] = dy;
        arr[i * 3 + 2] = dz;
      }
      return new THREE.BufferAttribute(arr, 3);
    };
    bodyGeo.morphAttributes = {
      position: [
        makeDelta((x, y) => {
          const w = Math.max(0, Math.min(1, (y - 1.26) / 0.16));
          return [Math.sign(x) * 0.035 * w, 0, 0];
        }),
        makeDelta((x, y, z) => {
          const w = Math.exp(-Math.pow((y - 1.06) / 0.10, 2));
          return [-x * 0.18 * w, 0, -(z - 0.025) * 0.15 * w];
        }),
        makeDelta((x, y, z) => {
          const w = Math.exp(-Math.pow((y - 1.24) / 0.07, 2)) * (z > 0.025 ? 1 : 0);
          return [0, 0, 0.03 * w];
        }),
      ],
    };
    bodyGeo.morphTargetsRelative = true;
    const bodyMesh = new THREE.Mesh(bodyGeo, new THREE.MeshStandardMaterial({ name: 'MBLab_skin3' }));
    bodyMesh.morphTargetDictionary = { shoulders_wide: 0, waist_thin: 1, busty: 2 };
    const scene = new THREE.Group();
    scene.add(bodyMesh);
    const field = buildAvatarMorphField(scene, { isMale: false });

    const teeBase = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: false,
      hasBottom: true,
      isTucked: true,
      hasSleeves: true,
      sleeveFactor: 0.25,
      garmentText: 'Essential Black Fitted Cotton T-Shirt',
      fit: 'slim',
    });
    expect(teeBase.userData.isSlimFit).toBe(true);
    const morphed = applyAvatarMorphsToGeometry(teeBase, field, {
      shoulders_wide: 0.8,
      waist_thin: 0.8,
      busty: 0.5,
    });
    const mPos = morphed.attributes.position;
    // Front center chest smoothness (no staircase steps introduced by morph transfer)
    const tbPos = teeBase.attributes.position;
    let maxBaseStepDz = 0;
    let maxStepDz = 0;
    for (let i = 0; i < ny; i++) {
      const y0 = mPos.getY(i * (nx + 1) + nx / 2);
      const y1 = mPos.getY((i + 1) * (nx + 1) + nx / 2);
      if (y0 <= 1.35 && y1 >= 1.08) {
        const bz0 = tbPos.getZ(i * (nx + 1) + nx / 2);
        const bz1 = tbPos.getZ((i + 1) * (nx + 1) + nx / 2);
        const z0 = mPos.getZ(i * (nx + 1) + nx / 2);
        const z1 = mPos.getZ((i + 1) * (nx + 1) + nx / 2);
        maxBaseStepDz = Math.max(maxBaseStepDz, Math.abs(bz1 - bz0));
        maxStepDz = Math.max(maxStepDz, Math.abs(z1 - z0));
      }
    }
    expect(maxStepDz).toBeLessThanOrEqual(maxBaseStepDz + 0.004);
    // Tucked lower hem stays tucked tightly inside waist skin envelope (<= skinR + 0.002)
    for (let i = 0; i < (morphed.userData.armscyeMeta?.torsoVertCount || mPos.count); i++) {
      const y = mPos.getY(i);
      if (y <= 1.04) {
        const r = Math.hypot(mPos.getX(i), mPos.getZ(i) - 0.025);
        expect(r).toBeLessThanOrEqual(0.145);
      }
    }
  });

  test('open-front cardigan with fabricTileInfo enabled has zero side slits across torso columns', () => {
    const cardigan = {
      id: 'w_cardigan_long_black',
      title: 'Longline Open-Front Modest Cardigan',
      name: 'Longline Open-Front Modest Cardigan',
      category: 'Outerwear',
      sub_category: 'Cardigan',
      item_type: 'Longline Open Cardigan',
      fit: 'relaxed',
      garment_anatomy: {
        closure_style: 'open_front',
        has_front_opening: true,
        sleeve_length: 'long',
        hem_landmark: 'above_knee',
        silhouette_shape: 'straight',
      },
    };
    const geo = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      layerOffset: 0.016,
      shoulderOffset: 0.004,
      garmentText: 'Longline Open-Front Modest Cardigan Cotton Knit',
      garment: cardigan,
      fabricTileInfo: {
        enabled: true,
        applyToSides: true,
        applyToSleeves: true,
        tileWidthM: 0.14,
        tileHeightM: 0.14,
      },
    });
    const ny = 28;
    const nx = 44;
    const pos = geo.attributes.position;
    const idx = geo.index;

    // Count how many times each quad (i, j) in the main torso grid is covered by ANY triangle group.
    // Every single column j=0..nx-1 must be emitted exactly once (zero skipped side slits, zero double-emitted flaps).
    const coveredCells = new Set();
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t);
      const b = idx.getX(t + 1);
      const c = idx.getX(t + 2);
      const minX = Math.min(pos.getX(a), pos.getX(b), pos.getX(c));
      const maxX = Math.max(pos.getX(a), pos.getX(b), pos.getX(c));
      const minY = Math.min(pos.getY(a), pos.getY(b), pos.getY(c));
      const maxY = Math.max(pos.getY(a), pos.getY(b), pos.getY(c));
      const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
      const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
      const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
      if (cy >= geo.userData.yBottom + 0.02 && cy <= 1.38 && maxX - minX < 0.06 && maxY - minY < 0.06) {
        const theta = Math.atan2(cx, cz - 0.02);
        const aBin = Math.floor(((theta + Math.PI) / (2 * Math.PI)) * 16);
        const yBin = Math.floor(cy / 0.05);
        coveredCells.add(`${yBin}:${aBin}`);
      }
    }
    // Check both lateral flanks (x = ±rx, z ≈ cz) at mid-torso and thigh have zero open vertical slit
    for (const yCheck of [1.15, 1.00, 0.85, 0.72]) {
      const yBin = Math.floor(yCheck / 0.05);
      // Side sectors around theta = +pi/2 (aBin ~11..12) and -pi/2 (aBin ~3..4) must be populated
      const hasRightSide = [11, 12].some((ab) => coveredCells.has(`${yBin}:${ab}`));
      const hasLeftSide = [3, 4].some((ab) => coveredCells.has(`${yBin}:${ab}`));
      expect(hasRightSide).toBe(true);
      expect(hasLeftSide).toBe(true);
    }
    // Also verify Group 2 (tileIndices) is actually populated (side flanks + sleeves)
    expect(geo.groups.length).toBeGreaterThanOrEqual(3);
    expect(geo.groups[2].count).toBeGreaterThan(ny * 4);
  });

  test('upper-body garments hug anatomical shoulder curve & gravity layering rule across tees, cardigans, dresses, jumpsuits, and swimwear', () => {
    // 1. Base Female T-shirt sits snug on real female trapezius/shoulder without robot box or front throat gap
    const tee = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: false,
      hasSleeves: true,
      sleeveFactor: 0.5,
      layerOffset: 0.003,
      shoulderOffset: 0.003,
      garmentText: 'Essential Black Fitted Cotton T-Shirt',
    });
    const tPos = tee.attributes.position;
    const nx = 44;
    // Row 0..2 side shoulders follow sloped anatomical curve (~1.439 -> ~1.421 -> ~1.402), no high square shelf
    const xRow1 = Math.abs(tPos.getX(1 * (nx + 1) + Math.round(nx * 0.75)));
    const yRow1 = tPos.getY(1 * (nx + 1) + Math.round(nx * 0.75));
    expect(xRow1).toBeLessThan(0.115); // NOT 0.158 robot box
    expect(yRow1).toBeLessThan(1.425);
    // Front throat rim stays snug against neck (no +3cm forward chest/neck gap)
    const zCollarFront = tPos.getZ(nx / 2);
    expect(zCollarFront).toBeGreaterThanOrEqual(0.065);
    expect(zCollarFront).toBeLessThanOrEqual(0.080);

    // 2. Gravity layering: solo outerwear sits snugly on skin shoulders; layered outerwear sits directly on base layer
    const cardiganSolo = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      layerOffset: 0.016,
      shoulderOffset: 0.004,
      garmentText: 'Longline Open-Front Modest Cardigan',
      closureStyle: 'open_front',
      hasFrontOpening: true,
    });
    const cardiganOverTee = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      layerOffset: 0.016,
      shoulderOffset: 0.0078,
      garmentText: 'Longline Open-Front Modest Cardigan',
      closureStyle: 'open_front',
      hasFrontOpening: true,
    });
    const soloPos = cardiganSolo.attributes.position;
    const overPos = cardiganOverTee.attributes.position;
    const shoulderIdx = 2 * (nx + 1) + Math.round(nx * 0.75);
    expect(Math.abs(overPos.getX(shoulderIdx))).toBeGreaterThan(Math.abs(soloPos.getX(shoulderIdx)) + 0.002);
    expect(Math.abs(soloPos.getX(shoulderIdx))).toBeGreaterThan(Math.abs(tPos.getX(shoulderIdx)));

    // 3. Dress, Jumpsuit & Swimsuit upper bodies use calibrated anatomical female shoulder height (no float)
    const dress = createRealisticDressGeometry({
      isMale: false,
      hasSleeves: true,
      sleeveFactor: 0.5,
      layerOffset: 0.004,
      garmentText: 'Midi Crewneck Fitted Dress',
    });
    const jump = createRealisticJumpsuitGeometry({
      isMale: false,
      hasSleeves: true,
      sleeveFactor: 0.5,
      layerOffset: 0.004,
      garmentText: 'Fitted Crewneck Jumpsuit',
    });
    const swim = createRealisticSwimwearGeometry({
      isMale: false,
      hasSleeves: true,
      sleeveFactor: 0.5,
      layerOffset: 0.004,
      garmentText: 'One-Piece Long-Sleeve Surf Swimsuit',
    });
    expect(dress.userData.armscyeMeta?.yShoulder ?? dress.userData.yTop).toBeLessThanOrEqual(1.44);
    expect(jump.userData.yTop).toBeLessThanOrEqual(1.44);
    expect(swim.userData.yTop).toBeLessThanOrEqual(1.43);
  });

  test('Longline open-front cardigan cleanly covers white base-layer top shoulders & neck without jagged poke-through', () => {
    const cardigan = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      garmentText: 'Longline Open-Front Modest Cardigan',
      garment: {
        garment_anatomy: {
          closure_style: 'open_front',
          has_front_opening: true,
          sleeve_length: 'long',
          hem_landmark: 'above_knee',
          silhouette_shape: 'straight',
        },
      },
      layerOffset: 0.014,
    });
    const baseTop = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: false,
      hasOuterwear: true,
      garmentText: 'Essential Crisp White Long-Sleeve Top',
      layerOffset: 0.006,
    });
    const cp = cardigan.attributes.position.array;
    const sp = baseTop.attributes.position.array;
    const czF = 0.019;
    const evalCardRAtRow = (ci, angS) => {
      let bestJ = 0;
      let bestD = Infinity;
      for (let cj = 0; cj <= 44; cj++) {
        const cvi = ci * 45 + cj;
        const angC = Math.atan2(cp[cvi * 3], cp[cvi * 3 + 2] - czF);
        const dAng = Math.abs(Math.atan2(Math.sin(angS - angC), Math.cos(angS - angC)));
        if (dAng < bestD) {
          bestD = dAng;
          bestJ = cj;
        }
      }
      const cvi = ci * 45 + bestJ;
      return { y: cp[cvi * 3 + 1], r: Math.hypot(cp[cvi * 3], cp[cvi * 3 + 2] - czF), dAng: bestD };
    };

    let pokeCount = 0;
    for (let i = 0; i <= 5; i++) {
      for (let j = 0; j <= 44; j++) {
        const vi = i * 45 + j;
        const sx = sp[vi * 3];
        const sy = sp[vi * 3 + 1];
        const sz = sp[vi * 3 + 2];
        if (Math.abs(sx) < 0.056 && sz > 0.04) continue;
        const angS = Math.atan2(sx, sz - czF);
        const rS = Math.hypot(sx, sz - czF);
        const topSample = evalCardRAtRow(0, angS);
        if (topSample.dAng < 0.25 && sy > topSample.y + 0.001) {
          pokeCount++;
          continue;
        }
        for (let ci = 0; ci < 12; ci++) {
          const s0 = evalCardRAtRow(ci, angS);
          const s1 = evalCardRAtRow(ci + 1, angS);
          if (s0.dAng > 0.25 || s1.dAng > 0.25) continue;
          if (sy <= s0.y + 1e-4 && sy >= s1.y - 1e-4) {
            const t = Math.max(0, Math.min(1, (s0.y - sy) / Math.max(1e-5, s0.y - s1.y)));
            const rC = s0.r * (1 - t) + s1.r * t;
            if (rS > rC + 0.0005) pokeCount++;
            break;
          }
        }
      }
    }
    expect(pokeCount).toBe(0);
  });
});
