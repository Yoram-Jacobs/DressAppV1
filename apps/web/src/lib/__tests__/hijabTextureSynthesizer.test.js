import * as THREE from 'three';
import {
  HIJAB_ATLAS_SIZE,
  HIJAB_MAIN_ZONE_MAX_Y_FRAC,
  isHijabGarment,
  synthesizeHijabTextureData,
  createSynthesizedHijabTexture,
} from '@/lib/hijabTextureSynthesizer';
import { normalizeGarmentRole, resolveGarmentSlot } from '@/components/GarmentMesh3D';
import { retractCoveredAvatarSkin } from '@/components/AvatarMesh3D';

function buildSyntheticHijabCutout({
  width = 160,
  height = 200,
  clothRgb = [128, 32, 48],
  hemRgb = [212, 184, 106],
  skinRgb = [228, 178, 144],
  outerFringeRgb = [248, 248, 248],
  fringeWidth = 3,
  withWeave = true,
  withHole = true,
} = {}) {
  const buf = new Uint8ClampedArray(width * height * 4);
  const padX = 16;
  const padTop = 12;
  const padBot = 12;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBot;
  const holeCx = width * 0.5;
  const holeCy = padTop + innerH * 0.36;
  const holeRx = innerW * 0.20;
  const holeRy = innerH * 0.16;
  const hemStartY = padTop + Math.floor(innerH * 0.82);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const inOuterBox = x >= padX && x < width - padX && y >= padTop && y < height - padBot;
      if (!inOuterBox) {
        buf[o + 3] = 0;
        continue;
      }

      if (withHole) {
        const dx = (x - holeCx) / holeRx;
        const dy = (y - holeCy) / holeRy;
        const ellDist = Math.hypot(dx, dy);
        if (ellDist < 1.0) {
          // Internal transparent face hole
          buf[o + 3] = 0;
          continue;
        }
        // Skin-toned fringe ring (~fringeWidth px) immediately outside the face hole
        const approxPxFromHole = (ellDist - 1.0) * Math.min(holeRx, holeRy);
        if (approxPxFromHole <= fringeWidth) {
          buf[o] = skinRgb[0];
          buf[o + 1] = skinRgb[1];
          buf[o + 2] = skinRgb[2];
          buf[o + 3] = approxPxFromHole < 1.2 ? 160 : 255;
          continue;
        }
      }

      const distOuterEdge = Math.min(
        x - padX,
        width - padX - 1 - x,
        y - padTop,
        height - padBot - 1 - y,
      );
      if (distOuterEdge < fringeWidth) {
        // Outer white studio halo / anti-aliased fringe
        buf[o] = outerFringeRgb[0];
        buf[o + 1] = outerFringeRgb[1];
        buf[o + 2] = outerFringeRgb[2];
        buf[o + 3] = distOuterEdge === 0 ? 170 : 255;
        continue;
      }

      const isHem = y >= hemStartY;
      const base = isHem ? hemRgb : clothRgb;
      const weaveDelta = withWeave ? (((x + y) % 4 === 0) ? 6 : -4) : 0;
      buf[o] = Math.max(0, Math.min(255, base[0] + weaveDelta));
      buf[o + 1] = Math.max(0, Math.min(255, base[1] + weaveDelta));
      buf[o + 2] = Math.max(0, Math.min(255, base[2] + weaveDelta));
      buf[o + 3] = 255;
    }
  }
  return buf;
}

describe('hijabTextureSynthesizer', () => {
  test('synthesizes 512x512 opaque atlas with zero hole/skin/fringe leakage and accurate cloth & hem zones', () => {
    const clothRgb = [128, 32, 48];
    const hemRgb = [32, 138, 120];
    const skinRgb = [228, 178, 144];
    const outerFringeRgb = [248, 248, 248];
    const width = 160;
    const height = 200;

    const cutout = buildSyntheticHijabCutout({
      width,
      height,
      clothRgb,
      hemRgb,
      skinRgb,
      outerFringeRgb,
      fringeWidth: 3,
    });

    const result = synthesizeHijabTextureData(cutout, width, height, HIJAB_ATLAS_SIZE);

    expect(result.width).toBe(512);
    expect(result.height).toBe(512);
    expect(result.data.length).toBe(512 * 512 * 4);
    expect(result.usedSolidFallback).toBe(false);
    expect(result.mainSafeCount).toBeGreaterThan(100);
    expect(result.hemSafeCount).toBeGreaterThan(50);

    const splitY = Math.ceil(HIJAB_MAIN_ZONE_MAX_Y_FRAC * 512);
    let nonOpaqueCount = 0;
    let skinLeakCount = 0;
    let fringeLeakCount = 0;
    let hemLeakInMainCount = 0;

    let mainSumR = 0;
    let mainSumG = 0;
    let mainSumB = 0;
    let mainCount = 0;

    let hemSumR = 0;
    let hemSumG = 0;
    let hemSumB = 0;
    let hemCount = 0;

    for (let y = 0; y < 512; y++) {
      for (let x = 0; x < 512; x++) {
        const o = (y * 512 + x) * 4;
        const r = result.data[o];
        const g = result.data[o + 1];
        const b = result.data[o + 2];
        const a = result.data[o + 3];

        if (a !== 255) nonOpaqueCount++;

        const skinDist = Math.hypot(r - skinRgb[0], g - skinRgb[1], b - skinRgb[2]);
        const fringeDist = Math.hypot(r - outerFringeRgb[0], g - outerFringeRgb[1], b - outerFringeRgb[2]);
        if (skinDist <= 40) skinLeakCount++;
        if (fringeDist <= 40) fringeLeakCount++;

        if (y < splitY) {
          const hemDist = Math.hypot(r - hemRgb[0], g - hemRgb[1], b - hemRgb[2]);
          if (hemDist <= 40) hemLeakInMainCount++;
          mainSumR += r;
          mainSumG += g;
          mainSumB += b;
          mainCount++;
        } else {
          hemSumR += r;
          hemSumG += g;
          hemSumB += b;
          hemCount++;
        }
      }
    }

    // 100% opaque everywhere and zero skin/fringe/hem leakage in main zone
    expect(nonOpaqueCount).toBe(0);
    expect(skinLeakCount).toBe(0);
    expect(fringeLeakCount).toBe(0);
    expect(hemLeakInMainCount).toBe(0);

    // Verify accurate average cloth color in main zone (v in [0.18, 0.95])
    expect(Math.abs(mainSumR / mainCount - clothRgb[0])).toBeLessThan(8);
    expect(Math.abs(mainSumG / mainCount - clothRgb[1])).toBeLessThan(8);
    expect(Math.abs(mainSumB / mainCount - clothRgb[2])).toBeLessThan(8);

    // Verify lower band (y >= 0.84 * outSize, v in [0.02, 0.16]) samples distinct teal hem trim
    expect(Math.abs(hemSumR / hemCount - hemRgb[0])).toBeLessThan(12);
    expect(Math.abs(hemSumG / hemCount - hemRgb[1])).toBeLessThan(12);
    expect(Math.abs(hemSumB / hemCount - hemRgb[2])).toBeLessThan(12);

    // Verify seamless horizontal wrap continuity (x = 0 matches x = width - 1)
    let maxSeamDiff = 0;
    for (let y = 0; y < splitY; y += 16) {
      const oL = (y * 512) * 4;
      const oR = (y * 512 + 511) * 4;
      const seamDiff = Math.hypot(
        result.data[oL] - result.data[oR],
        result.data[oL + 1] - result.data[oR + 1],
        result.data[oL + 2] - result.data[oR + 2],
      );
      if (seamDiff > maxSeamDiff) maxSeamDiff = seamDiff;
    }
    expect(maxSeamDiff).toBeLessThan(12);
  });

  test('triggers deterministic median-color solid fallback when very few eroded interior pixels exist', () => {
    const w = 40;
    const h = 40;
    const buf = new Uint8ClampedArray(w * h * 4);
    // Thin 5px hollow ring: after 3-4px erosion from outer & inner transparent edges, almost zero interior survives
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 20, y - 20);
        if (d >= 11 && d <= 16) {
          const o = (y * w + x) * 4;
          buf[o] = 36;
          buf[o + 1] = 94;
          buf[o + 2] = 82;
          buf[o + 3] = 255;
        }
      }
    }

    const resA = synthesizeHijabTextureData(buf, w, h, 128);
    const resB = synthesizeHijabTextureData(buf, w, h, 128);

    expect(resA.usedSolidFallback).toBe(true);
    expect(resA.data).toEqual(resB.data);
    let mismatchCount = 0;
    for (let p = 0; p < 128 * 128; p++) {
      const o = p * 4;
      if (resA.data[o] !== 36 || resA.data[o + 1] !== 94 || resA.data[o + 2] !== 82 || resA.data[o + 3] !== 255) {
        mismatchCount++;
      }
    }
    expect(mismatchCount).toBe(0);
  });

  test('createSynthesizedHijabTexture produces a Three.js texture with flipY=true and RepeatWrapping on U', () => {
    const cutout = buildSyntheticHijabCutout({ width: 96, height: 120, withWeave: false });
    const tex = createSynthesizedHijabTexture({
      rgbaPixels: cutout,
      width: 96,
      height: 120,
      outSize: 256,
    });

    expect(tex).toBeInstanceOf(THREE.Texture);
    expect(tex.flipY).toBe(true);
    expect(tex.wrapS).toBe(THREE.RepeatWrapping);
    expect(tex.wrapT).toBe(THREE.ClampToEdgeWrapping);
    expect(tex.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(tex.image.width).toBe(256);
    expect(tex.image.height).toBe(256);
    tex.dispose();
  });

  test('detects hijab garments across item types/names/subcategories without disturbing caps or hats', () => {
    expect(isHijabGarment('Emerald Chiffon Hijab')).toBe(true);
    expect(isHijabGarment('', { sub_category: 'hijab', category: 'accessory' })).toBe(true);
    expect(isHijabGarment('', { item_type: 'khimar', name: 'Navy Wrap' })).toBe(true);
    expect(isHijabGarment('חיג׳אב משי')).toBe(true);
    expect(isHijabGarment('حجاب قطن')).toBe(true);

    expect(isHijabGarment('Classic Baseball Cap')).toBe(false);
    expect(isHijabGarment('Wool Fedora Hat')).toBe(false);
    expect(isHijabGarment('Ribbed Knit Beanie')).toBe(false);
    expect(isHijabGarment('Paisley Bandana')).toBe(false);

    expect(normalizeGarmentRole('accessory', 'scarf', 'Burgundy Silk Hijab')).toBe('headwear');
    expect(resolveGarmentSlot({ category: 'accessory', item_type: 'hijab', name: 'Chiffon Wrap' })).toBe('headwear');
  });

  test('retractCoveredAvatarSkin gently tucks only excessive hair protruding outside the hijab wrap while keeping base hair and face skin untouched', () => {
    const hairGeo = new THREE.BufferGeometry();
    // Excessive crown hair (x=0.11, y=1.74, z=0.04) and stray back hair (x=-0.08, y=1.42, z=-0.09)
    // plus base straight hair well inside the hijab wrap (x=0.075, y=1.58, z=-0.055)
    hairGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      0.11, 1.74, 0.04,
      -0.08, 1.42, -0.09,
      0.075, 1.58, -0.055,
    ], 3));

    const faceGeo = new THREE.BufferGeometry();
    // Face skin vertex below capCrownBaseY (y=1.55, z=0.11)
    faceGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      0.02, 1.55, 0.11,
    ], 3));

    const coveredZones = { hasHeadwear: true, hasHijab: true };
    retractCoveredAvatarSkin(hairGeo, coveredZones, false, 'HairMesh', 'hair_mat');
    retractCoveredAvatarSkin(faceGeo, coveredZones, false, 'BodyMesh', 'skin_mat');

    const hPos = hairGeo.attributes.position.array;
    // Excessive crown/back hair is pulled gently inward toward the hijab envelope
    expect(Math.abs(hPos[0])).toBeLessThan(0.10);
    expect(hPos[1]).toBeLessThan(1.71);
    expect(hPos[4]).toBeGreaterThan(1.435);
    expect(hPos[5]).toBeGreaterThan(-0.08);
    // Base straight hair inside the hijab stays intact (not crushed to zero)
    expect(hPos[6]).toBeCloseTo(0.075, 5);
    expect(hPos[7]).toBeCloseTo(1.58, 5);
    expect(hPos[8]).toBeCloseTo(-0.055, 5);

    const fPos = faceGeo.attributes.position.array;
    // Face skin remains completely untouched
    expect(fPos[0]).toBeCloseTo(0.02, 5);
    expect(fPos[1]).toBeCloseTo(1.55, 5);
    expect(fPos[2]).toBeCloseTo(0.11, 5);

    hairGeo.dispose();
    faceGeo.dispose();
  });
});
