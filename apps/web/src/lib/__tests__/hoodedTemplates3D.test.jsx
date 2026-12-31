import React from 'react';
import '@testing-library/jest-dom';
import * as THREE from 'three';
import { render, screen, fireEvent } from '@testing-library/react';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, options) => (options && options.defaultValue) || key,
    i18n: { dir: () => 'ltr', changeLanguage: () => new Promise(() => {}) },
  }),
  Translation: ({ children }) => children((key, options) => (options && options.defaultValue) || key),
}));

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: '/stylist' }),
}));

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    user: null,
    loading: false,
  }),
}));

jest.mock('@/lib/api', () => ({
  userStore: {
    get: () => null,
    subscribe: () => () => {},
  },
  closet: {
    list: jest.fn().mockResolvedValue([]),
  },
}));

jest.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }) => <div {...props}>{children}</div>,
  },
}));

jest.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children, open }) => (open ? <div>{children}</div> : null),
  DialogContent: ({ children, ...props }) => <div {...props}>{children}</div>,
  DialogTitle: ({ children }) => <div>{children}</div>,
  DialogDescription: ({ children }) => <div>{children}</div>,
  DialogHeader: ({ children }) => <div>{children}</div>,
  DialogFooter: ({ children }) => <div>{children}</div>,
}));

jest.mock('@/lib/footwearFitting', () => ({
  poseAvatarGeometry: (g) => g,
  resolveFootwearSpec: () => null,
  resolveNormalizedFootwearSpec: () => null,
  computeFootPose: () => ({ active: false }),
  createHeelGeometry: () => null,
  createFootwearHardwareGeometry: () => null,
  poseGeometry: (g) => g,
}));

jest.mock('@/lib/avatarMorphField', () => ({
  buildAvatarMorphField: () => null,
  applyAvatarMorphsToGeometry: (g) => g,
}));

jest.mock('@/lib/garmentSilhouette', () => ({
  analyzeGarmentFit: () => ({ fit: 'regular' }),
  chooseGridResolution: () => 32,
  resampleAlphaMask: () => null,
  extractRowRuns: () => [],
  isConsistentView: () => true,
  classifyGroupView: () => 'front',
  resolveBottomLength: () => null,
}));

jest.mock('@react-three/fiber', () => ({
  Canvas: ({ children }) => <div data-testid="mock-three-canvas">{children}</div>,
  useThree: () => ({
    camera: {
      position: { set: jest.fn(), lerp: jest.fn(), distanceTo: () => 0.01 },
    },
  }),
  useFrame: () => {},
}));

jest.mock('@react-three/drei', () => ({
  useGLTF: Object.assign(
    () => ({
      scene: {
        clone: () => ({
          traverse: (cb) => {
            cb({
              isMesh: true,
              material: {
                name: 'skin',
                color: { copy: jest.fn(), set: jest.fn() },
                needsUpdate: false,
                clone: jest.fn().mockReturnThis(),
              },
              morphTargetDictionary: { tall: 0 },
              morphTargetInfluences: [0],
            });
          },
        }),
      },
    }),
    { preload: jest.fn() }
  ),
  OrbitControls: () => <div data-testid="mock-orbit-controls" />,
  ContactShadows: () => <div data-testid="mock-contact-shadows" />,
}));

import DressingRoom3D, { GARMENT_CAMERA_TARGETS } from '@/components/DressingRoom3D';
import { extractTopPhotoUvLayout, extractHoodBandColorsFromRgba } from '@/lib/fabricPixelSynth';
import { buildHoodTexture } from '@/lib/garmentTextureLoader';
import { retractCoveredAvatarSkin } from '@/lib/avatarAnatomyMath';
import { isHoodedGarment } from '@/lib/garmentClassifier';
import {
  createRealisticTopGeometry,
  createRealisticHeadwearGeometry,
  resolveGarmentLength,
} from '@/lib/garmentBuilder3D';

describe('Parametric Hooded 3D Garments (Hood-On / Hood-Off)', () => {
  const sampleMeasurements = {
    height_cm: 175,
    weight_kg: 72,
    chest_cm: 98,
    waist_cm: 82,
    hips_cm: 96,
  };

  test('isHoodedGarment detects hooded garments across tops and outerwear', () => {
    expect(isHoodedGarment({ rawSlot: 'top', garmentText: 'Black Zip-Up Hoodie' })).toBe(true);
    expect(isHoodedGarment({ rawSlot: 'top', garmentText: 'קפוצ׳ון פליז שחור' })).toBe(true);
    expect(isHoodedGarment({ rawSlot: 'outerwear', garmentText: 'Olive Winter Parka Hooded Coat' })).toBe(true);
    expect(isHoodedGarment({ rawSlot: 'top', garmentText: 'Classic Crewneck Sweatshirt' })).toBe(false);
  });

  test('Parametric hooded garments produce bilateral X symmetry, Hood-On crown clearance, and Hood-Off posterior drape', () => {
    for (const isMale of [false, true]) {
      for (const isOuterwear of [false, true]) {
        const off = createRealisticTopGeometry({
          isMale,
          isOuterwear,
          hasSleeves: true,
          sleeveFactor: 1.0,
          isHooded: true,
          hoodMode: 'off',
          garmentText: isOuterwear ? 'Olive Winter Parka Hooded Coat' : 'Black Zip-Up Hoodie',
        });
        const on = createRealisticTopGeometry({
          isMale,
          isOuterwear,
          hasSleeves: true,
          sleeveFactor: 1.0,
          isHooded: true,
          hoodMode: 'on',
          garmentText: isOuterwear ? 'Olive Winter Parka Hooded Coat' : 'Black Zip-Up Hoodie',
        });

        expect(off.boundingBox.min.x).toBeLessThan(-0.30);
        expect(off.boundingBox.max.x).toBeGreaterThan(0.30);
        expect(Math.abs(off.boundingBox.max.x + off.boundingBox.min.x)).toBeLessThan(0.03);
        expect(off.boundingBox.min.z).toBeLessThan(-0.11);

        expect(on.boundingBox.max.y).toBeGreaterThan(off.boundingBox.max.y + 0.18);
        expect(on.boundingBox.max.y).toBeLessThan(isMale ? 1.845 : 1.745);

        const pos = on.attributes.position;
        const yHeadMin = isMale ? 1.54 : 1.44;
        let hoodMaxZ = -Infinity;
        for (let i = 0; i < pos.count; i++) {
          if (pos.getY(i) > yHeadMin && pos.getZ(i) > hoodMaxZ) {
            hoodMaxZ = pos.getZ(i);
          }
        }
        expect(hoodMaxZ).toBeLessThan(isMale ? 0.172 : 0.160);
      }
    }
  });

  test('retractCoveredAvatarSkin preserves base hair above skull skin under hasHoodOn while soft-compressing excess hair without deforming non-hair skin', () => {
    // 1. Male base hair stays strictly above/outside skull skin (yMax=1.7816, minZ=-0.0546)
    const maleBaseGeo = new THREE.BufferGeometry();
    maleBaseGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          0.0, 1.796, 0.042,   // base crown
          0.080, 1.70, 0.05,   // base side
          0.0, 1.70, -0.059,   // base rear occiput
          0.0, 1.74, 0.095,    // front forehead hairline
          0.055, 1.72, 0.085,  // front temple hairline
        ]),
        3
      )
    );
    retractCoveredAvatarSkin(maleBaseGeo, { hasHoodOn: true }, true, 'MBLab_hair', 'hair_brown');
    const mb = maleBaseGeo.attributes.position.array;
    expect(mb[1]).toBeCloseTo(1.796, 5);
    expect(mb[3]).toBeCloseTo(0.080, 5);
    expect(mb[8]).toBeCloseTo(-0.059, 5);
    expect(mb[9]).toBeCloseTo(0.0, 5);
    expect(mb[10]).toBeCloseTo(1.74, 5);
    expect(mb[11]).toBeCloseTo(0.095, 5);
    expect(mb[12]).toBeCloseTo(0.055, 5);
    expect(mb[13]).toBeCloseTo(1.72, 5);
    expect(mb[14]).toBeCloseTo(0.085, 5);

    // 2. Male excess morphed hair soft-compresses cleanly inside hood without entering skull
    const maleExcessGeo = new THREE.BufferGeometry();
    maleExcessGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          0.0, 1.82, 0.042,   // excess crown
          0.10, 1.66, 0.05,   // wide side
          0.0, 1.66, -0.09,   // deep occiput
        ]),
        3
      )
    );
    retractCoveredAvatarSkin(maleExcessGeo, { hasHoodOn: true }, true, 'MBLab_hair', 'hair_brown');
    const me = maleExcessGeo.attributes.position.array;
    expect(me[1]).toBeLessThan(1.82);
    expect(me[1]).toBeGreaterThanOrEqual(1.797);
    expect(me[3]).toBeLessThan(0.10);
    expect(me[3]).toBeGreaterThanOrEqual(0.085);
    expect(me[8]).toBeGreaterThan(-0.09);
    expect(me[8]).toBeLessThanOrEqual(-0.064);

    // 3. Female base hair stays above skull (yMax=1.6811, minZ=-0.0524) while excess crown/lower nape compress
    const femaleGeo = new THREE.BufferGeometry();
    femaleGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          0.0, 1.690, 0.042,  // female base crown
          0.0, 1.60, -0.067,  // female base rear occiput
          0.0, 1.71, 0.042,   // female excess crown
          0.0, 1.45, -0.070,  // female lower-nape long hair
        ]),
        3
      )
    );
    retractCoveredAvatarSkin(femaleGeo, { hasHoodOn: true }, false, 'MBLab_hair', 'hair_brown');
    const fe = femaleGeo.attributes.position.array;
    expect(fe[1]).toBeCloseTo(1.690, 5);
    expect(fe[5]).toBeCloseTo(-0.067, 5);
    expect(fe[7]).toBeLessThan(1.71);
    expect(fe[7]).toBeGreaterThanOrEqual(1.691);
    expect(fe[11]).toBeGreaterThan(-0.070);
    expect(fe[11]).toBeLessThan(-0.040);

    // 4. Non-hair skin stays 100% untouched
    const skinGeo = new THREE.BufferGeometry();
    skinGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([0.0, 1.80, 0.042]), 3)
    );
    retractCoveredAvatarSkin(skinGeo, { hasHoodOn: true }, true, 'MBLab_human_male', 'skin');
    const sp = skinGeo.attributes.position.array;
    expect(sp[0]).toBeCloseTo(0.0, 5);
    expect(sp[1]).toBeCloseTo(1.80, 5);
    expect(sp[2]).toBeCloseTo(0.042, 5);
  });

  test('DressingRoom3D renders toggle-hood-mode-btn for hooded outfits and toggles between Hood Off and Hood On', () => {
    render(
      <DressingRoom3D
        open={true}
        onOpenChange={jest.fn()}
        outfitItems={{
          top: {
            id: 'hoodie-test-1',
            name: 'Black Zip-Up Hoodie',
            url: '/assets/onboarding/m_tshirt_crew_white.png',
            category: 'top',
          },
          bottom: {
            id: 'pants-test-1',
            name: 'Black Twill Chinos',
            url: '/assets/onboarding/m_pants_chinos_black.png',
            category: 'bottom',
          },
        }}
        measurements={sampleMeasurements}
        sex="male"
      />
    );

    const hoodBtn = screen.getByTestId('toggle-hood-mode-btn');
    expect(hoodBtn).toBeInTheDocument();
    expect(screen.getByText('Hood Off')).toBeInTheDocument();
    fireEvent.click(hoodBtn);
    expect(screen.getByText('Hood On')).toBeInTheDocument();
    fireEvent.click(hoodBtn);
    expect(screen.getByText('Hood Off')).toBeInTheDocument();
  });

  test('DressingRoom3D hides toggle-hood-mode-btn when no hooded garment is active', () => {
    render(
      <DressingRoom3D
        open={true}
        onOpenChange={jest.fn()}
        outfitItems={{
          top: {
            id: 'crew-test-1',
            name: 'White Crew T-Shirt',
            url: '/assets/onboarding/m_tshirt_crew_white.png',
            category: 'top',
          },
        }}
        measurements={sampleMeasurements}
        sex="male"
      />
    );

    expect(screen.queryByTestId('toggle-hood-mode-btn')).toBeNull();
  });

  test('All 13 canonical locale files in packages/i18n define dressing_room_3d.hood_on and hood_off', () => {
    const fs = require('fs');
    const path = require('path');
    const langs = ['ar', 'de', 'en', 'es', 'fr', 'he', 'hi', 'it', 'ja', 'nl', 'pt', 'ru', 'zh'];

    for (const baseDir of [
      path.resolve(__dirname, '../../../../../packages/i18n/locales'),
    ]) {
      for (const lang of langs) {
        const data = JSON.parse(fs.readFileSync(path.join(baseDir, `${lang}.json`), 'utf8'));
        expect(typeof data.dressing_room_3d?.hood_on).toBe('string');
        expect(data.dressing_room_3d.hood_on.length).toBeGreaterThan(0);
        expect(typeof data.dressing_room_3d?.hood_off).toBe('string');
        expect(data.dressing_room_3d.hood_off.length).toBeGreaterThan(0);
      }
      const en = JSON.parse(fs.readFileSync(path.join(baseDir, 'en.json'), 'utf8'));
      const he = JSON.parse(fs.readFileSync(path.join(baseDir, 'he.json'), 'utf8'));
      expect(en.dressing_room_3d.hood_on).toBe('Hood On');
      expect(en.dressing_room_3d.hood_off).toBe('Hood Off');
      expect(he.dressing_room_3d.hood_on).toBe('כובע חבוש');
      expect(he.dressing_room_3d.hood_off).toBe('כובע מקופל');
    }
  });

  test('Outerwear hoodies keep hip length and straight cut instead of rendering as full-body dresses', () => {
    const grayHoodie = {
      name: 'Grey and Black Zip Hoodie',
      category: 'Outerwear',
      garment_anatomy: { hem_landmark: 'ankle' },
    };
    const hoodieLen = resolveGarmentLength({
      garment: grayHoodie,
      garmentText: 'Grey and Black Zip Hoodie',
      slot: 'outerwear',
      aspect: 0.62,
      isMale: true,
    });
    expect(hoodieLen.lengthType).toBe('hip_hoodie');
    expect(hoodieLen.yBottom).toBeGreaterThanOrEqual(0.85);

    const hoodieGeo = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      isHooded: true,
      hoodMode: 'off',
      aspect: 0.62,
      garment: grayHoodie,
      garmentText: 'Grey and Black Zip Hoodie',
      silhouetteProfile: { skirtShape: 'aline', heightToTorsoRatio: 3.2 },
    });
    expect(hoodieGeo.userData.yBottom).toBeGreaterThanOrEqual(0.85);
    expect(hoodieGeo.userData.silhouetteShape).toBe('straight');

    // Actual hooded coats / parkas must still resolve to knee/below-knee coat length
    const parkaLen = resolveGarmentLength({
      garment: { name: 'Olive Winter Parka Hooded Coat', category: 'Outerwear' },
      garmentText: 'Olive Winter Parka Hooded Coat',
      slot: 'outerwear',
      aspect: 0.62,
      isMale: true,
    });
    expect(parkaLen.yBottom).toBeLessThanOrEqual(0.56);
  });

  test('Hood-Off hides posterior hood behind front neckline and excludes flat-lay hood pixels from front UVs', () => {
    for (const isMale of [false, true]) {
      const geo = createRealisticTopGeometry({
        isMale,
        isOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        isHooded: true,
        hoodMode: 'off',
        garmentText: 'Grey and Black Zip Hoodie',
        topUvLayout: {
          uTorsoL: 0.25,
          uTorsoR: 0.75,
          uTorsoCenter: 0.5,
          uTorsoHalf: 0.22,
          vTorsoTop: 0.96,
          vTorsoBot: 0.04,
          vHoodCollarTop: 0.64,
          hasProtrudingHood: true,
        },
      });

      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      const idx = geo.index.array;

      // Group 0 torso front shell: every front torso vertex UV v must stay at or below vHoodCollarTop
      const gFront = geo.groups[0];
      const torsoVertCount = geo.userData?.armscyeMeta?.torsoVertCount ?? (29 * 45);
      let maxFrontTorsoUvY = -Infinity;
      for (let i = gFront.start; i < gFront.start + gFront.count; i++) {
        const vi = idx[i];
        if (vi < torsoVertCount && uv.getY(vi) > maxFrontTorsoUvY) {
          maxFrontTorsoUvY = uv.getY(vi);
        }
      }
      expect(maxFrontTorsoUvY).toBeLessThanOrEqual(0.645);

      // Posterior cowl vertices sit at the end of back group (Group 1, 11 * 17 = 187 vertices):
      // all must lie strictly below the front neckline & shoulder height and behind the upper back.
      const hoodVertCount = 11 * 17;
      const startHoodV = pos.count - hoodVertCount;
      let maxHoodY = -Infinity;
      let minHoodZ = Infinity;
      for (let vi = startHoodV; vi < pos.count; vi++) {
        const y = pos.getY(vi);
        const z = pos.getZ(vi);
        if (y > maxHoodY) maxHoodY = y;
        if (z < minHoodZ) minHoodZ = z;
      }
      expect(maxHoodY).toBeLessThanOrEqual(isMale ? 1.470 : 1.408);
      expect(minHoodZ).toBeLessThan(-0.11);
    }

    // Verify extractTopPhotoUvLayout detects protruding hood dome & contrasting striped interior
    const W = 120;
    const H = 140;
    const rgba = new Uint8ClampedArray(W * H * 4);
    const setPx = (x, y, r, g, b) => {
      if (x < 0 || x >= W || y < 0 || y >= H) return;
      const o = (y * W + x) * 4;
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = 255;
    };
    for (let y = 6; y < 134; y++) {
      const v = y / H;
      if (v < 0.25) {
        // Protruding hood dome with black/white striped interior
        const x0 = Math.round(W * 0.40);
        const x1 = Math.round(W * 0.60);
        for (let x = x0; x <= x1; x++) {
          const isStripe = (y % 4) < 2;
          setPx(x, y, isStripe ? 25 : 230, isStripe ? 25 : 230, isStripe ? 28 : 235);
        }
      } else {
        // Light grey hoodie torso + sleeves, with striped interior dipping down to v = 0.34
        const torL = Math.round(W * 0.26);
        const torR = Math.round(W * 0.74);
        const wingL = v < 0.72 ? Math.round(W * 0.08) : torL;
        const wingR = v < 0.72 ? Math.round(W * 0.92) : torR;
        for (let x = wingL; x <= wingR; x++) {
          if (v < 0.34 && x >= Math.round(W * 0.42) && x <= Math.round(W * 0.58)) {
            const isStripe = (y % 4) < 2;
            setPx(x, y, isStripe ? 25 : 230, isStripe ? 25 : 230, isStripe ? 28 : 235);
          } else if (x <= torR && x >= torL) {
            setPx(x, y, 210, 212, 216);
          } else if (x < torL - 6 || x > torR + 6) {
            setPx(x, y, 210, 212, 216);
          }
        }
      }
    }

    const layout = extractTopPhotoUvLayout(rgba, W, H);
    expect(layout).not.toBeNull();
    expect(layout.hasProtrudingHood).toBe(true);
    expect(layout.vHoodCollarTop).toBeLessThanOrEqual(0.72);
  });

  test('extractHoodBandColorsFromRgba separates navy outer hood crown from striped inner hood lining on grey hoodies', () => {
    const W = 140;
    const H = 180;
    const rgba = new Uint8ClampedArray(W * H * 4);
    const setPx = (x, y, r, g, b) => {
      if (x < 0 || x >= W || y < 0 || y >= H) return;
      const o = (y * W + x) * 4;
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = 255;
    };

    for (let y = 8; y < 172; y++) {
      const v = y / H;
      if (v < 0.30) {
        const x0 = Math.round(W * 0.34);
        const x1 = Math.round(W * 0.66);
        for (let x = x0; x <= x1; x++) {
          const isOuterWall = v < 0.14 || x < x0 + Math.round((x1 - x0) * 0.20) || x > x1 - Math.round((x1 - x0) * 0.20);
          if (isOuterWall) {
            setPx(x, y, 40, 44, 58); // Dark navy outer hood
          } else {
            const isStripe = (y % 6) < 3;
            setPx(x, y, isStripe ? 42 : 205, isStripe ? 46 : 208, isStripe ? 60 : 212);
          }
        }
      } else {
        const x0 = Math.round(W * 0.20);
        const x1 = Math.round(W * 0.80);
        for (let x = x0; x <= x1; x++) {
          setPx(x, y, 212, 214, 216); // Light grey hoodie torso
        }
      }
    }

    const hoodBands = extractHoodBandColorsFromRgba(rgba, W, H, { vHoodCollarTop: 0.70 });
    expect(hoodBands).not.toBeNull();
    expect(hoodBands.outerRgb).not.toBeNull();
    const outerLum = 0.299 * hoodBands.outerRgb[0] + 0.587 * hoodBands.outerRgb[1] + 0.114 * hoodBands.outerRgb[2];
    expect(outerLum).toBeLessThan(80);
    expect(hoodBands.hasDistinctLining).toBe(true);
    expect(hoodBands.innerLumaRange).toBeGreaterThanOrEqual(50);
  });

  test('Hood-On builds natural double-walled rounded hood in Group 3 with outer/inner UVs and rounded front brow', () => {
    for (const isMale of [false, true]) {
      const geo = createRealisticTopGeometry({
        isMale,
        isOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        isHooded: true,
        hoodMode: 'on',
        garmentText: 'Grey and Navy Zip Hoodie',
      });

      expect(geo.userData.hasHoodGroup).toBe(true);
      const hoodGroup = geo.groups.find((g) => g.materialIndex === 3);
      expect(hoodGroup).toBeDefined();
      expect(hoodGroup.count).toBeGreaterThan(0);

      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      const idx = geo.index.array;
      let hasOuterBandUv = false;
      let hasLiningBandUv = false;
      let browCenterMaxZ = -Infinity;
      let hoodMaxZ = -Infinity;

      for (let i = hoodGroup.start; i < hoodGroup.start + hoodGroup.count; i++) {
        const vi = idx[i];
        const x = pos.getX(vi);
        const y = pos.getY(vi);
        const z = pos.getZ(vi);
        const uvY = uv.getY(vi);
        if (uvY >= 0.52) hasOuterBandUv = true;
        if (uvY <= 0.48) hasLiningBandUv = true;
        if (z > hoodMaxZ) hoodMaxZ = z;
        if (Math.abs(x) < 0.025 && y > (isMale ? 1.79 : 1.69) && z > browCenterMaxZ) {
          browCenterMaxZ = z;
        }
      }

      expect(hasOuterBandUv).toBe(true);
      expect(hasLiningBandUv).toBe(true);
      expect(browCenterMaxZ).toBeGreaterThanOrEqual(isMale ? 0.105 : 0.120);
      expect(hoodMaxZ).toBeLessThan(isMale ? 0.172 : 0.160);
      expect(geo.boundingBox.max.y).toBeLessThan(isMale ? 1.845 : 1.745);
    }
  });

  test('Bandana worn under Hood-On keeps front band visible while tucking rear crown and suppressing rear knot/tails inside hood', () => {
    const bandanaOff = createRealisticHeadwearGeometry({
      isMale: true,
      garmentText: 'Black Paisley Bandana',
      bandanaStyle: 'full',
      hasHoodOn: false,
    });
    const bandanaUnderHood = createRealisticHeadwearGeometry({
      isMale: true,
      garmentText: 'Black Paisley Bandana',
      bandanaStyle: 'full',
      hasHoodOn: true,
    });
    const hoodOn = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      isHooded: true,
      hoodMode: 'on',
      garmentText: 'Navy Zip Hoodie',
    });

    bandanaOff.computeBoundingBox();
    bandanaUnderHood.computeBoundingBox();
    hoodOn.computeBoundingBox();

    // Rear of tucked bandana sits strictly inside hood back with > 1.5cm margin (no rear knot/tails bleeding through)
    expect(bandanaUnderHood.boundingBox.min.z).toBeGreaterThan(hoodOn.boundingBox.min.z + 0.015);
    expect(bandanaUnderHood.boundingBox.min.z).toBeGreaterThan(bandanaOff.boundingBox.min.z + 0.015);

    // Front forehead band stays visible under the hood brow
    expect(bandanaUnderHood.boundingBox.max.z).toBeGreaterThanOrEqual(0.12);
    expect(Math.abs(bandanaUnderHood.boundingBox.max.z - bandanaOff.boundingBox.max.z)).toBeLessThanOrEqual(0.002);

    // Verify rear parietal crown half-width stays strictly inside hood outer wall in the rear skull zone
    const bdPos = bandanaUnderHood.attributes.position;
    let bdRearMaxAbsX = 0;
    for (let i = 0; i < bdPos.count; i++) {
      const y = bdPos.getY(i);
      const z = bdPos.getZ(i);
      if (y >= 1.70 && y <= 1.77 && z <= -0.04 && z >= -0.09) {
        const ax = Math.abs(bdPos.getX(i));
        if (ax > bdRearMaxAbsX) bdRearMaxAbsX = ax;
      }
    }

    const hoodGroup = hoodOn.groups.find((g) => g.materialIndex === 3);
    const hPos = hoodOn.attributes.position;
    const hUv = hoodOn.attributes.uv;
    const hIdx = hoodOn.index.array;
    let hoodRearMinAbsXAtWall = 0;
    for (let i = hoodGroup.start; i < hoodGroup.start + hoodGroup.count; i++) {
      const vi = hIdx[i];
      if (hUv.getY(vi) < 0.52) continue;
      const y = hPos.getY(vi);
      const z = hPos.getZ(vi);
      if (y >= 1.70 && y <= 1.77 && z <= -0.04 && z >= -0.09) {
        const ax = Math.abs(hPos.getX(vi));
        if (ax > hoodRearMinAbsXAtWall) hoodRearMinAbsXAtWall = ax;
      }
    }

    expect(hoodRearMinAbsXAtWall).toBeGreaterThan(bdRearMaxAbsX);
  });

  test('ALL headwear archetypes stay strictly inside the raised hood outer shell on both male and female avatars without bleeding through', () => {
    // Independent Möller–Trumbore ray-triangle hit test against the REAL rendered Group-3 outer hood triangles
    const collectOuterHoodTriangles = (hoodGeo, origin) => {
      const hoodGroup = hoodGeo.groups.find((g) => g.materialIndex === 3);
      expect(hoodGroup).toBeDefined();
      const pos = hoodGeo.attributes.position;
      const uv = hoodGeo.attributes.uv;
      const idx = hoodGeo.index.array;
      const tris = [];
      for (let i = hoodGroup.start; i < hoodGroup.start + hoodGroup.count; i += 3) {
        const i0 = idx[i];
        const i1 = idx[i + 1];
        const i2 = idx[i + 2];
        // Outer hood shell lives in top UV band [0.52..0.98]
        if (uv.getY(i0) < 0.52 || uv.getY(i1) < 0.52 || uv.getY(i2) < 0.52) continue;
        const ax = pos.getX(i0) - origin[0];
        const ay = pos.getY(i0) - origin[1];
        const az = pos.getZ(i0) - origin[2];
        const bx = pos.getX(i1) - origin[0];
        const by = pos.getY(i1) - origin[1];
        const bz = pos.getZ(i1) - origin[2];
        const cx = pos.getX(i2) - origin[0];
        const cy = pos.getY(i2) - origin[1];
        const cz = pos.getZ(i2) - origin[2];
        tris.push({
          ax, ay, az,
          e1x: bx - ax, e1y: by - ay, e1z: bz - az,
          e2x: cx - ax, e2y: cy - ay, e2z: cz - az,
        });
      }
      expect(tris.length).toBeGreaterThan(100);
      return tris;
    };

    const rayHitOuterHood = (tris, ux, uy, uz) => {
      let bestT = Infinity;
      const EPS = 1e-5;
      for (let k = 0; k < tris.length; k++) {
        const tr = tris[k];
        const px = uy * tr.e2z - uz * tr.e2y;
        const py = uz * tr.e2x - ux * tr.e2z;
        const pz = ux * tr.e2y - uy * tr.e2x;
        const det = tr.e1x * px + tr.e1y * py + tr.e1z * pz;
        if (Math.abs(det) < 1e-9) continue;
        const invDet = 1 / det;
        const tx = -tr.ax;
        const ty = -tr.ay;
        const tz = -tr.az;
        const u = (tx * px + ty * py + tz * pz) * invDet;
        if (u < -EPS || u > 1 + EPS) continue;
        const qx = ty * tr.e1z - tz * tr.e1y;
        const qy = tz * tr.e1x - tx * tr.e1z;
        const qz = tx * tr.e1y - ty * tr.e1x;
        const v = (ux * qx + uy * qy + uz * qz) * invDet;
        if (v < -EPS || u + v > 1 + EPS) continue;
        const hitT = (tr.e2x * qx + tr.e2y * qy + tr.e2z * qz) * invDet;
        if (hitT > 0.02 && hitT < bestT) bestT = hitT;
      }
      return Number.isFinite(bestT) ? bestT : null;
    };

    const headwearCases = [
      { label: 'cuffed beanie', garmentText: 'Black Flecked Cuffed Beanie', expectFrontVisible: true },
      { label: 'pom-pom beanie', garmentText: 'Grey Knit Pom-Pom Beanie', expectFrontVisible: true },
      { label: 'kippah', garmentText: 'Knitted Wool Kippah Yarmulke' },
      { label: 'baseball cap', garmentText: 'Black Embroidered Baseball Cap', expectVisorVisible: true },
      { label: 'flat cap', garmentText: 'Charcoal Wool Flat Cap', expectVisorVisible: true },
      { label: 'newsboy cap', garmentText: 'Tweed Newsboy Baker Boy Cap', expectVisorVisible: true },
      { label: 'trapper hat', garmentText: 'Winter Quilted Trapper Ushanka Hat', expectFrontVisible: true },
      { label: 'legionnaire cap', garmentText: 'Khaki Legionnaire Neck-Flap Cap', expectVisorVisible: true },
      { label: 'wide-brim legionnaire', garmentText: 'Wide Brim Hiking Safari Neck-Flap Hat', expectVisorVisible: true },
      { label: 'beret', garmentText: 'French Wool Beret', expectFrontVisible: true },
      { label: 'fedora', garmentText: 'Classic Felt Fedora Hat', expectFrontVisible: true },
      { label: 'cowboy hat', garmentText: 'Brown Leather Cowboy Hat', expectFrontVisible: true },
      { label: 'bucket hat', garmentText: 'Beige Cotton Bucket Hat', expectFrontVisible: true },
      { label: 'sun hat', garmentText: 'Wide Brim Straw Sun Hat', expectFrontVisible: true },
      { label: 'headscarf hijab', garmentText: 'Black Jersey Hijab Headscarf', expectFrontVisible: true },
      { label: 'full bandana', garmentText: 'Black Paisley Bandana', bandanaStyle: 'full', expectFrontVisible: true },
      { label: 'headband bandana', garmentText: 'Black Paisley Bandana', bandanaStyle: 'headband', expectFrontVisible: true },
    ];

    for (const isMale of [true, false]) {
      const origin = [0, isMale ? 1.635 : 1.545, isMale ? 0.019 : 0.045];
      // Test against the tightest possible hood (`isOuterwear: false`, effLayerOffset = 0)
      const hoodGeo = createRealisticTopGeometry({
        isMale,
        isOuterwear: false,
        hasSleeves: true,
        sleeveFactor: 1.0,
        isHooded: true,
        hoodMode: 'on',
        garmentText: 'Olive Graphic Hoodie',
      });
      const outerHoodTris = collectOuterHoodTriangles(hoodGeo, origin);

      // Non-vacuous control: without hasHoodOn containment, a standard cuffed beanie genuinely bleeds outside the raised hood
      const beanieUncontained = createRealisticHeadwearGeometry({
        isMale,
        garmentText: 'Black Flecked Cuffed Beanie',
        hasHoodOn: false,
      });
      const uPos = beanieUncontained.attributes.position;
      let uncontainedWorstPen = -Infinity;
      for (let i = 0; i < uPos.count; i++) {
        const dx = uPos.getX(i) - origin[0];
        const dy = uPos.getY(i) - origin[1];
        const dz = uPos.getZ(i) - origin[2];
        const r = Math.hypot(dx, dy, dz);
        if (r < 1e-4) continue;
        const rOuter = rayHitOuterHood(outerHoodTris, dx / r, dy / r, dz / r);
        if (rOuter !== null && r - rOuter > uncontainedWorstPen) {
          uncontainedWorstPen = r - rOuter;
        }
      }
      expect(uncontainedWorstPen).toBeGreaterThan(0.005);

      for (const tc of headwearCases) {
        const hatGeo = createRealisticHeadwearGeometry({
          isMale,
          garmentText: tc.garmentText,
          bandanaStyle: tc.bandanaStyle || null,
          hasHoodOn: true,
        });
        hatGeo.computeBoundingBox();

        const pos = hatGeo.attributes.position;
        const idx = hatGeo.index.array;
        expect(pos.count).toBeGreaterThan(20);

        let worstPenetration = -Infinity;
        const checkPoint = (x, y, z) => {
          expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
          const dx = x - origin[0];
          const dy = y - origin[1];
          const dz = z - origin[2];
          const r = Math.hypot(dx, dy, dz);
          if (r < 1e-4) return;
          const rOuter = rayHitOuterHood(outerHoodTris, dx / r, dy / r, dz / r);
          if (rOuter !== null) {
            const pen = r - rOuter; // positive means bleeding OUTSIDE the outer hood wall
            if (pen > worstPenetration) worstPenetration = pen;
          }
        };

        for (let i = 0; i < pos.count; i++) {
          checkPoint(pos.getX(i), pos.getY(i), pos.getZ(i));
        }
        // Also verify triangle centroids to rule out chord bleed across curved panels
        for (let i = 0; i < idx.length; i += 3) {
          const i0 = idx[i];
          const i1 = idx[i + 1];
          const i2 = idx[i + 2];
          checkPoint(
            (pos.getX(i0) + pos.getX(i1) + pos.getX(i2)) / 3,
            (pos.getY(i0) + pos.getY(i1) + pos.getY(i2)) / 3,
            (pos.getZ(i0) + pos.getZ(i1) + pos.getZ(i2)) / 3
          );
        }

        // Every point behind/covered by the raised hood must stay at least 4 mm strictly INSIDE the outer hood shell
        expect({
          gender: isMale ? 'M' : 'F',
          hat: tc.label,
          worstPenetrationMm: Number((worstPenetration * 1000).toFixed(2)),
        }).toEqual(
          expect.objectContaining({
            worstPenetrationMm: expect.any(Number),
          })
        );
        if (Number.isFinite(worstPenetration)) {
          expect(worstPenetration).toBeLessThan(-0.004);
        }

        // Front visibility checks: front brow bands & visors remain naturally visible through the hood opening
        if (tc.expectVisorVisible) {
          expect(hatGeo.boundingBox.max.z).toBeGreaterThanOrEqual(isMale ? 0.160 : 0.170);
        } else if (tc.expectFrontVisible) {
          expect(hatGeo.boundingBox.max.z).toBeGreaterThanOrEqual(isMale ? 0.110 : 0.120);
        }
      }
    }
  });

  test('buildHoodTexture produces CPU-backed DataTexture preserving olive hood color while keeping genuinely black/two-tone hoods intact', () => {
    const makeSyntheticHoodieRgba = ({ outerRgb, innerStripeRgb = null, torsoRgb, addTransparentCrownGap = false }) => {
      const W = 140;
      const H = 180;
      const data = new Uint8ClampedArray(W * H * 4);
      const setPx = (x, y, r, g, b, a = 255) => {
        if (x < 0 || x >= W || y < 0 || y >= H) return;
        const o = (y * W + x) * 4;
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = b;
        data[o + 3] = a;
      };
      for (let y = 8; y < 172; y++) {
        const v = y / H;
        if (v < 0.30) {
          const x0 = Math.round(W * 0.34);
          const x1 = Math.round(W * 0.66);
          for (let x = x0; x <= x1; x++) {
            if (addTransparentCrownGap && v >= 0.09 && v <= 0.12 && x >= x0 + 6 && x <= x0 + 10) {
              setPx(x, y, 0, 0, 0, 0);
              continue;
            }
            const isOuterWall =
              v < 0.14 ||
              x < x0 + Math.round((x1 - x0) * 0.22) ||
              x > x1 - Math.round((x1 - x0) * 0.22);
            if (isOuterWall || !innerStripeRgb) {
              setPx(x, y, outerRgb[0], outerRgb[1], outerRgb[2], 255);
            } else {
              const isStripe = (y % 6) < 3;
              const c = isStripe ? innerStripeRgb[0] : innerStripeRgb[1];
              setPx(x, y, c[0], c[1], c[2], 255);
            }
          }
        } else {
          const x0 = Math.round(W * 0.20);
          const x1 = Math.round(W * 0.80);
          for (let x = x0; x <= x1; x++) {
            setPx(x, y, torsoRgb[0], torsoRgb[1], torsoRgb[2], 255);
          }
        }
      }
      return { width: W, height: H, data };
    };

    const sampleBandStats = (tex, rowStart, rowEnd) => {
      const { data, width } = tex.image;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let minA = 255;
      let minL = 255;
      let maxL = 0;
      let n = 0;
      for (let row = rowStart; row < rowEnd; row++) {
        for (let col = 0; col < width; col++) {
          const o = (row * width + col) * 4;
          const r = data[o];
          const g = data[o + 1];
          const b = data[o + 2];
          const a = data[o + 3];
          if (a < minA) minA = a;
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum < minL) minL = lum;
          if (lum > maxL) maxL = lum;
          rSum += r;
          gSum += g;
          bSum += b;
          n++;
        }
      }
      return {
        mean: [rSum / n, gSum / n, bSum / n],
        minA,
        minL,
        maxL,
      };
    };

    // 1. Olive hoodie with fold-shadowed olive hood (matching dark olive Nonstop hoodie 8707c88e)
    const oliveImg = makeSyntheticHoodieRgba({
      outerRgb: [47, 41, 25],
      torsoRgb: [56, 50, 34],
      addTransparentCrownGap: true,
    });
    const oliveTex = buildHoodTexture(null, null, { vHoodCollarTop: 0.70, torsoRgb: [56, 50, 34] }, '#383222', oliveImg);
    expect(oliveTex).not.toBeNull();
    expect(oliveTex.isDataTexture).toBe(true);
    expect(oliveTex.flipY).toBe(false);
    expect(oliveTex.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(oliveTex.image.width).toBe(512);
    expect(oliveTex.image.height).toBe(512);

    // Outer hood band lives in GL rows 256..512 (WebGL v in [0.50..1.00])
    const oliveOuter = sampleBandStats(oliveTex, 256, 512);
    expect(oliveOuter.minA).toBe(255);
    // Calibrated to unshadowed olive cloth tone (never muddied by flat-lay fold shadow)
    expect(oliveOuter.mean[0]).toBeGreaterThanOrEqual(52);
    expect(oliveOuter.mean[1]).toBeGreaterThanOrEqual(46);
    expect(oliveOuter.mean[2]).toBeLessThan(oliveOuter.mean[1] - 10); // Warm olive hue preserved
    expect(oliveOuter.minL).toBeGreaterThan(34); // Transparent crown gap never bleeds black
    expect(oliveOuter.maxL - oliveOuter.minL).toBeGreaterThanOrEqual(6); // Center seam & front hem casing stitch detail present

    // 2. Olive torso with a GENUINELY BLACK contrast hood stays genuinely black (never forced olive!)
    const oliveWithBlackHoodImg = makeSyntheticHoodieRgba({
      outerRgb: [18, 18, 20],
      torsoRgb: [56, 50, 34],
    });
    const oliveWithBlackHoodTex = buildHoodTexture(
      null,
      null,
      { vHoodCollarTop: 0.70, torsoRgb: [56, 50, 34] },
      '#383222',
      oliveWithBlackHoodImg
    );
    expect(oliveWithBlackHoodTex).not.toBeNull();
    const contrastBlackOuter = sampleBandStats(oliveWithBlackHoodTex, 256, 512);
    expect(contrastBlackOuter.mean[0]).toBeLessThan(26);
    expect(contrastBlackOuter.mean[1]).toBeLessThan(26);
    expect(contrastBlackOuter.mean[2]).toBeLessThan(28);

    // 3. Two-tone hoodie with genuinely black/navy hood + striped inner lining on grey torso
    const twoToneImg = makeSyntheticHoodieRgba({
      outerRgb: [18, 20, 26],
      innerStripeRgb: [[32, 36, 48], [210, 212, 218]],
      torsoRgb: [208, 210, 214],
    });
    const twoToneTex = buildHoodTexture(null, null, { vHoodCollarTop: 0.70, torsoRgb: [208, 210, 214] }, '#d0d2d6', twoToneImg);
    expect(twoToneTex).not.toBeNull();
    expect(twoToneTex.isDataTexture).toBe(true);
    const twoToneOuter = sampleBandStats(twoToneTex, 256, 512);
    const twoToneInner = sampleBandStats(twoToneTex, 0, 220);
    expect(twoToneOuter.minA).toBe(255);
    // Genuine black/dark navy outer hood stays dark (never overwritten by light grey torso)
    expect(twoToneOuter.mean[0]).toBeLessThan(35);
    expect(twoToneOuter.mean[1]).toBeLessThan(35);
    expect(twoToneOuter.mean[2]).toBeLessThan(40);
    // Striped inner lining retains high light/dark contrast in bottom band (v in [0..0.5])
    expect(twoToneInner.maxL - twoToneInner.minL).toBeGreaterThanOrEqual(80);

    // 4. All-black hoodie with black hood stays genuinely black
    const blackImg = makeSyntheticHoodieRgba({
      outerRgb: [16, 16, 18],
      torsoRgb: [18, 18, 20],
    });
    const blackTex = buildHoodTexture(null, null, { vHoodCollarTop: 0.70, torsoRgb: [18, 18, 20] }, '#121214', blackImg);
    expect(blackTex).not.toBeNull();
    const blackOuter = sampleBandStats(blackTex, 256, 512);
    expect(blackOuter.minA).toBe(255);
    expect(blackOuter.mean[0]).toBeLessThan(25);
    expect(blackOuter.mean[1]).toBeLessThan(25);
    expect(blackOuter.mean[2]).toBeLessThan(25);

    oliveTex.dispose();
    oliveWithBlackHoodTex.dispose();
    twoToneTex.dispose();
    blackTex.dispose();
  });

  test('Raised hood welds rear spine normals seamlessly and keeps inner lining strictly inside outer collar & ridge', () => {
    for (const isMale of [false, true]) {
      const geo = createRealisticTopGeometry({
        isMale,
        isOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        isHooded: true,
        hoodMode: 'on',
        garmentText: 'Dark Olive Hoodie',
      });
      const hoodGroup = geo.groups.find((g) => g.materialIndex === 3);
      expect(hoodGroup).toBeDefined();
      const pos = geo.attributes.position;
      const nrm = geo.attributes.normal;
      const uv = geo.attributes.uv;
      const idx = geo.index.array;

      const rearSpineVerts = [];
      let innerMinZ = Infinity;
      let outerMinZ = Infinity;
      for (let k = hoodGroup.start; k < hoodGroup.start + hoodGroup.count; k++) {
        const vi = idx[k];
        const x = pos.getX(vi);
        const y = pos.getY(vi);
        const z = pos.getZ(vi);
        const vTex = uv.getY(vi);
        if (vTex >= 0.52) {
          if (z < outerMinZ) outerMinZ = z;
          if (Math.abs(vTex - 0.58) < 0.002 && Math.abs(x) < 1e-4) {
            rearSpineVerts.push({
              vi,
              y,
              nx: nrm.getX(vi),
              ny: nrm.getY(vi),
              nz: nrm.getZ(vi),
            });
          }
        } else if (vTex <= 0.44) {
          if (z < innerMinZ) innerMinZ = z;
        }
      }

      // Inner lining terminates cleanly ahead of the rear outer spine (no z-fighting slits along back ridge)
      expect(innerMinZ).toBeGreaterThan(outerMinZ + 0.010);

      // Co-located left/right rear-spine vertices share welded normals (zero seam crack)
      expect(rearSpineVerts.length).toBeGreaterThan(10);
      for (let a = 0; a < rearSpineVerts.length; a++) {
        for (let b = a + 1; b < rearSpineVerts.length; b++) {
          if (Math.abs(rearSpineVerts[a].y - rearSpineVerts[b].y) < 1e-5) {
            expect(Math.abs(rearSpineVerts[a].nx - rearSpineVerts[b].nx)).toBeLessThan(1e-4);
            expect(Math.abs(rearSpineVerts[a].ny - rearSpineVerts[b].ny)).toBeLessThan(1e-4);
            expect(Math.abs(rearSpineVerts[a].nz - rearSpineVerts[b].nz)).toBeLessThan(1e-4);
          }
        }
      }
    }
  });

  test('welds raised-hood outer collar ring 1:1 onto the 360-deg hoodie torso neckline with zero gap (male & female)', () => {
    const nx = 44;
    const nxHalf = nx / 2;
    const ns = 36;
    const nt = nxHalf;

    for (const isMale of [false, true]) {
      const geo = createRealisticTopGeometry({
        isMale,
        isOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        isHooded: true,
        hoodMode: 'on',
        layerOffset: 0.015,
        garmentText: 'Dark Olive Hoodie',
      });
      const pos = geo.attributes.position;
      const nrm = geo.attributes.normal;
      const dWt = geo.attributes.deformWeight;
      const outerGridStart = geo.userData.hoodVertStart;
      expect(Number.isFinite(outerGridStart)).toBe(true);

      let maxCollarGap = 0;
      let maxAbsX = 0;
      let minCollarNormalDot = 1;
      for (let i = 0; i <= nt; i++) {
        const torsoL = nxHalf - i;
        const torsoR = nxHalf + i;
        const hoodL = outerGridStart + i * (ns + 1);
        const hoodR = hoodL + ns;

        for (const [ti, hi] of [[torsoL, hoodL], [torsoR, hoodR]]) {
          const dx = pos.getX(ti) - pos.getX(hi);
          const dy = pos.getY(ti) - pos.getY(hi);
          const dz = pos.getZ(ti) - pos.getZ(hi);
          const gap = Math.hypot(dx, dy, dz);
          if (gap > maxCollarGap) maxCollarGap = gap;
          if (Math.abs(pos.getX(hi)) > maxAbsX) maxAbsX = Math.abs(pos.getX(hi));

          const dot =
            nrm.getX(ti) * nrm.getX(hi) +
            nrm.getY(ti) * nrm.getY(hi) +
            nrm.getZ(ti) * nrm.getZ(hi);
          if (dot < minCollarNormalDot) minCollarNormalDot = dot;
          expect(dWt.getX(hi)).toBeCloseTo(1.0, 4);
        }

        // Upper cranial center ridge stays rigidly anchored to head morph rather than neck stretch
        const hoodCrown = outerGridStart + i * (ns + 1) + ns / 2;
        expect(dWt.getX(hoodCrown)).toBeCloseTo(0.0, 4);
      }

      expect(maxCollarGap).toBeLessThan(1e-5);
      expect(minCollarNormalDot).toBeGreaterThan(0.98);
      expect(maxAbsX).toBeGreaterThan(isMale ? 0.080 : 0.064);
    }
  });

  test('completely encloses inner crew-neck T-shirt collar underneath a raised-hood outerwear hoodie with zero exposed holes', () => {
    const nx = 44;
    for (const isMale of [false, true]) {
      const innerGeo = createRealisticTopGeometry({
        isMale,
        isOuterwear: false,
        hasOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 0.44,
        layerOffset: 0.004,
        garmentText: 'Optical Illusion Long-Sleeve T-Shirt',
      });
      const outerGeo = createRealisticTopGeometry({
        isMale,
        isOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        isHooded: true,
        hoodMode: 'on',
        layerOffset: 0.015,
        garmentText: 'Dark Olive Hoodie',
      });

      const inPos = innerGeo.attributes.position;
      const outPos = outerGeo.attributes.position;
      const neckCz = isMale ? 0.0 : 0.019;

      for (let j = 0; j <= nx; j++) {
        const yIn = inPos.getY(j);
        const yOut = outPos.getY(j);
        const rIn = Math.hypot(inPos.getX(j), inPos.getZ(j) - neckCz);

        // Find outer hoodie radius at the exact same height `yIn` along torso column `j`
        let rOutAtSameY = Math.hypot(outPos.getX(j), outPos.getZ(j) - neckCz);
        for (let row = 0; row < 6; row++) {
          const idxHi = row * (nx + 1) + j;
          const idxLo = (row + 1) * (nx + 1) + j;
          const yHi = outPos.getY(idxHi);
          const yLo = outPos.getY(idxLo);
          if (yIn <= yHi + 1e-5 && yIn >= yLo - 1e-5 && yHi > yLo + 1e-5) {
            const w = Math.max(0, Math.min(1, (yHi - yIn) / (yHi - yLo)));
            const rx = outPos.getX(idxHi) * (1 - w) + outPos.getX(idxLo) * w;
            const rz = outPos.getZ(idxHi) * (1 - w) + outPos.getZ(idxLo) * w;
            rOutAtSameY = Math.hypot(rx, rz - neckCz);
            break;
          }
        }

        // Outer hoodie sewn neckline sits strictly higher around every angle AND completely encloses
        // the inner tee collar at `yIn` by >= 8 mm radially so zero underlayer is visible from any angle.
        expect(yOut).toBeGreaterThanOrEqual(yIn + 0.005);
        expect(rOutAtSameY).toBeGreaterThanOrEqual(rIn + 0.008);
      }
    }
  });

  test('centers standalone hijab camera target in the studio display and ignores avatar height scaling when avatar is hidden', () => {
    expect(GARMENT_CAMERA_TARGETS.hijab).toBeDefined();
    // Mid-chest/head arch midpoint (~1.466m) shifted slightly down to 1.435m so rendered hijab clears bottom toolbar cleanly
    expect(GARMENT_CAMERA_TARGETS.hijab.target[1]).toBeGreaterThanOrEqual(1.40);
    expect(GARMENT_CAMERA_TARGETS.hijab.target[1]).toBeLessThanOrEqual(1.46);
    expect(GARMENT_CAMERA_TARGETS.hijab.pos[2]).toBeGreaterThanOrEqual(1.18);

    const { container } = render(
      <DressingRoom3D
        open={true}
        initialShowAvatar={false}
        standaloneMode={true}
        focusedSlot="headwear"
        outfit={{
          id: 'hijab-studio-test',
          name: 'Black Jersey Hijab',
          items: [
            {
              id: 'hijab-1',
              slot: 'headwear',
              name: 'Black Jersey Hijab',
              sub_category: 'Hijab',
              category: 'Accessories',
              image_url: '/placeholder.png',
            },
          ],
        }}
        userMeasurements={{ height: 155, body_type: 'tall', tall: 1.0 }}
      />
    );
    expect(container.querySelector('[data-testid="mock-three-canvas"]')).toBeInTheDocument();
  });

  test('Hoodie layered under outerwear pulls Hood-Off cowl completely outside jacket back while keeping inner torso inside jacket', () => {
    for (const isMale of [false, true]) {
      const innerHoodie = createRealisticTopGeometry({
        isMale,
        isOuterwear: false,
        hasSleeves: false,
        sleeveFactor: 0,
        hasOuterwear: true,
        isHooded: true,
        hoodMode: 'off',
        pullHoodOverOuterwear: true,
        outerLayerClearance: 0.026,
        layerOffset: 0.007,
        garmentText: 'Grey Zip-Up Hoodie',
      });
      const outerBomber = createRealisticTopGeometry({
        isMale,
        isOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        isHooded: false,
        layerOffset: 0.016,
        garmentText: 'Brown Satin Bomber Jacket',
      });

      const hPos = innerHoodie.attributes.position;
      const bPos = outerBomber.attributes.position;
      const nyTorso = 28;
      const nxTorso = 44;
      const torsoVertCount = (nyTorso + 1) * (nxTorso + 1);
      const nyHood = 16;
      const nxHood = 24;
      const hoodVertCount = (nyHood + 1) * (nxHood + 1);
      const startHoodV = hPos.count - hoodVertCount;

      // 1. Every draped back-cowl vertex (after collar exit, i >= 5) must sit strictly BEHIND
      //    the bomber jacket's back surface interpolated at the exact same (x, y).
      for (let i = 5; i <= nyHood; i++) {
        for (let j = 1; j < nxHood; j++) {
          const vi = startHoodV + i * (nxHood + 1) + j;
          const hx = hPos.getX(vi);
          const hy = hPos.getY(vi);
          const hz = hPos.getZ(vi);
          let outerZAtY = null;
          let bestDx = Infinity;
          for (let r = 0; r < nyTorso; r++) {
            const yHi = bPos.getY(r * (nxTorso + 1));
            const yLo = bPos.getY((r + 1) * (nxTorso + 1));
            if (hy <= yHi + 1e-5 && hy >= yLo - 1e-5 && yHi > yLo + 1e-5) {
              const w = Math.max(0, Math.min(1, (yHi - hy) / (yHi - yLo)));
              for (let col = 0; col <= nxTorso; col++) {
                const idxHi = r * (nxTorso + 1) + col;
                const idxLo = (r + 1) * (nxTorso + 1) + col;
                const bx = bPos.getX(idxHi) * (1 - w) + bPos.getX(idxLo) * w;
                const bz = bPos.getZ(idxHi) * (1 - w) + bPos.getZ(idxLo) * w;
                if (bz >= 0) continue;
                const dx = Math.abs(bx - hx);
                if (dx < bestDx) {
                  bestDx = dx;
                  outerZAtY = bz;
                }
              }
              break;
            }
          }
          if (outerZAtY !== null && bestDx < 0.025) {
            expect(hz).toBeLessThan(outerZAtY - 0.001);
          }
        }
      }

      // 2. Inner hoodie torso shell must stay strictly inside the outer bomber jacket torso shell
      const hRowMid = Math.round(nyTorso * 0.45);
      const bRowMid = Math.round(nyTorso * 0.45);
      let hMaxRx = 0;
      let bMaxRx = 0;
      for (let j = 0; j <= nxTorso; j++) {
        hMaxRx = Math.max(hMaxRx, Math.abs(hPos.getX(hRowMid * (nxTorso + 1) + j)));
        bMaxRx = Math.max(bMaxRx, Math.abs(bPos.getX(bRowMid * (nxTorso + 1) + j)));
      }
      expect(hMaxRx).toBeLessThan(bMaxRx - 0.010);
    }
  });

  test('enforceHairScalpClearance closes female GLB back-midline hair cleft outside occipital & crown skull skin', () => {
    const fs = require('fs');
    const path = require('path');
    const { enforceHairScalpClearance } = require('../avatarAnatomyMath');

    const glbPath = path.resolve(__dirname, '../../../public/models/avatar_female_1.glb');
    const buf = fs.readFileSync(glbPath);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
    const binStart = 20 + jsonLen + 8;

    const readPrimPts = (matKey) => {
      for (const mesh of gltf.meshes || []) {
        for (const prim of mesh.primitives || []) {
          const mat = prim.material !== undefined ? (gltf.materials?.[prim.material]?.name || '') : '';
          if (!mat.toLowerCase().includes(matKey)) continue;
          const acc = gltf.accessors[prim.attributes.POSITION];
          const bv = gltf.bufferViews[acc.bufferView];
          const byteOff = binStart + (bv.byteOffset || 0) + (acc.byteOffset || 0);
          const stride = bv.byteStride || 12;
          const arr = new Float32Array(acc.count * 3);
          for (let i = 0; i < acc.count; i++) {
            const o = byteOff + i * stride;
            arr[i * 3] = buf.readFloatLE(o);
            arr[i * 3 + 1] = buf.readFloatLE(o + 4);
            arr[i * 3 + 2] = buf.readFloatLE(o + 8);
          }
          return arr;
        }
      }
      return null;
    };

    const skinArr = readPrimPts('skin');
    const hairArr = readPrimPts('hair');
    expect(skinArr).toBeTruthy();
    expect(hairArr).toBeTruthy();

    const hairGeo = new THREE.BufferGeometry();
    hairGeo.setAttribute('position', new THREE.BufferAttribute(hairArr, 3));
    enforceHairScalpClearance(hairGeo, false, 'MBLab_hair', 'MBLab_hair');

    const out = hairGeo.attributes.position.array;
    const toPts = (arr) => {
      const pts = [];
      for (let i = 0; i < arr.length; i += 3) pts.push([arr[i], arr[i + 1], arr[i + 2]]);
      return pts;
    };
    const skinPts = toPts(skinArr);
    const hairPts = toPts(out);

    for (const y of [1.58, 1.60, 1.62, 1.64, 1.66]) {
      const sSlice = skinPts.filter((v) => Math.abs(v[1] - y) < 0.008 && Math.abs(v[0]) < 0.010 && v[2] < 0.03);
      const hSlice = hairPts.filter((v) => Math.abs(v[1] - y) < 0.008 && Math.abs(v[0]) < 0.006 && v[2] < 0.03);
      expect(sSlice.length).toBeGreaterThan(0);
      expect(hSlice.length).toBeGreaterThan(0);
      const skinMinZ = Math.min(...sSlice.map((v) => v[2]));
      const hairMinZ = Math.min(...hSlice.map((v) => v[2]));
      expect(hairMinZ).toBeLessThan(skinMinZ - 0.003);
    }

    for (const z of [-0.04, -0.02]) {
      const sTop = skinPts.filter((v) => Math.abs(v[2] - z) < 0.010 && Math.abs(v[0]) < 0.010 && v[1] > 1.60);
      const hTop = hairPts.filter((v) => Math.abs(v[2] - z) < 0.010 && Math.abs(v[0]) < 0.006 && v[1] > 1.60);
      expect(sTop.length).toBeGreaterThan(0);
      expect(hTop.length).toBeGreaterThan(0);
      const skinMaxY = Math.max(...sTop.map((v) => v[1]));
      const hairMaxY = Math.max(...hTop.map((v) => v[1]));
      expect(hairMaxY).toBeGreaterThan(skinMaxY + 0.005);
    }
  });

  test('Hoodie and top shoulder seams transition smoothly without angular craters or axial shoulder steps', () => {
    const cases = [
      { isMale: false, isOuterwear: true, isHooded: true, hoodMode: 'off', garmentText: "קפוצ'ון עם רוכסן אפור" },
      { isMale: false, isOuterwear: true, isHooded: true, hoodMode: 'on', garmentText: "קפוצ'ון עם רוכסן אפור" },
      { isMale: false, isOuterwear: false, isHooded: false, hoodMode: 'off', garmentText: 'Long Sleeve T-Shirt' },
      { isMale: true, isOuterwear: true, isHooded: true, hoodMode: 'off', garmentText: 'Grey Zip Hoodie' },
      { isMale: true, isOuterwear: false, isHooded: false, hoodMode: 'off', garmentText: 'Long Sleeve T-Shirt' },
    ];

    for (const c of cases) {
      const geo = createRealisticTopGeometry({
        ...c,
        hasSleeves: true,
        sleeveFactor: 1.0,
      });
      const pos = geo.attributes.position;
      const { torsoVertCount, sleeveEndVertCount } = geo.userData.armscyeMeta;
      const slvPerSide = (sleeveEndVertCount - torsoVertCount) / 2;
      const sidePlusStart = torsoVertCount + slvPerSide;
      const nySlv = Math.round(slvPerSide / 21) - 1;

      let maxAng2nd = 0;
      let maxAx2nd = 0;
      for (let i = 0; i <= Math.min(10, nySlv); i++) {
        for (let j = 1; j < 20; j++) {
          const a = sidePlusStart + i * 21 + j;
          const angDiff = Math.abs(pos.getY(a) - 0.5 * (pos.getY(a - 1) + pos.getY(a + 1)));
          if (angDiff > maxAng2nd) maxAng2nd = angDiff;
          if (i > 0 && i < Math.min(10, nySlv)) {
            const p = sidePlusStart + (i - 1) * 21 + j;
            const n = sidePlusStart + (i + 1) * 21 + j;
            const axDiff = Math.abs(pos.getY(a) - 0.5 * (pos.getY(p) + pos.getY(n)));
            if (axDiff > maxAx2nd) maxAx2nd = axDiff;
          }
        }
      }
      expect(maxAng2nd).toBeLessThan(0.014);
      expect(maxAx2nd).toBeLessThan(0.012);
    }
  });

  test('Zip-up hoodie jackets keep Hood-Off inverted triangle, Female Hood-On clears GLB hair, and Male mid-layer hoodie stays strictly inside outer slim jacket', () => {
    const { stripOpaqueBrightStudioHalos } = require('../fabricPixelSynth');

    // 1. Zip-up hoodie jacket must render inverted-triangle Hood-Off (never clobbered by ribbed collar)
    const femZipHoodie = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      isHooded: true,
      hoodMode: 'off',
      layerOffset: 0.015,
      garmentText: 'Grey Zip-Up Hoodie Jacket',
    });
    expect(femZipHoodie.userData.hasHoodGroup).toBe(true);
    expect(femZipHoodie.userData.hasRibbedCollar).toBe(false);
    expect(femZipHoodie.userData.hoodVertEnd - femZipHoodie.userData.hoodVertStart).toBe(17 * 25);

    // 2. Female Hood-On rear/lateral back shell stays strictly behind avatar_female_1.glb hair (-0.0671)
    const femHoodOn = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      isHooded: true,
      hoodMode: 'on',
      layerOffset: 0.015,
      garmentText: 'Grey Zip-Up Hoodie Jacket',
    });
    const fp = femHoodOn.attributes.position;
    const hS = femHoodOn.userData.hoodVertStart;
    let shallowestBackZ = -Infinity;
    for (let i = 16; i <= 22; i++) {
      for (let j = 3; j <= 33; j++) {
        const vi = hS + i * 37 + j;
        if (Math.abs(fp.getX(vi)) < 0.045 && fp.getY(vi) >= 1.50 && fp.getY(vi) <= 1.66 && fp.getZ(vi) < 0) {
          if (fp.getZ(vi) > shallowestBackZ) shallowestBackZ = fp.getZ(vi);
        }
      }
    }
    expect(shallowestBackZ).toBeLessThan(-0.072);

    // 3. Male mid-layer hoodie under outer slim-fit jacket: torso stays inside, Hood-Off triangle stays outside
    const innerHoodie = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasSleeves: false,
      sleeveFactor: 0,
      hasOuterwear: true,
      hasSleevedOuterwear: true,
      isHooded: true,
      hoodMode: 'off',
      pullHoodOverOuterwear: true,
      outerLayerClearance: 0.040,
      layerOffset: 0.013,
      garmentText: "קפוצ'ון רוכסן שחור עם הדפס",
    });
    const outerJacket = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      isOverCoat: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      isHooded: false,
      hoodMode: 'off',
      layerOffset: 0.029,
      garmentText: "Fashionable slim fit men's jacket",
    });
    expect(innerHoodie.userData.isInnerLayer).toBe(true);
    expect(innerHoodie.userData.pullHoodOverOuterwear).toBe(true);
    expect(outerJacket.userData.isSlimFit).toBe(false);

    const hp = innerHoodie.attributes.position;
    const jp = outerJacket.attributes.position;
    for (let i = 0; i < 29 * 45; i++) {
      const hx = hp.getX(i);
      const hy = hp.getY(i);
      const hz = hp.getZ(i);
      if (hz >= -0.02 || hy < 1.05 || hy > 1.48) continue;
      let bestD = Infinity;
      let bestZ = 0;
      for (let k = 0; k < 29 * 45; k++) {
        if (jp.getZ(k) >= 0) continue;
        const d = Math.hypot(jp.getX(k) - hx, jp.getY(k) - hy);
        if (d < bestD) {
          bestD = d;
          bestZ = jp.getZ(k);
        }
      }
      if (bestD < 0.025) {
        expect(hz).toBeGreaterThan(bestZ + 0.005);
      }
    }

    // 4. stripOpaqueBrightStudioHalos peels horizontal shoulder white halos on medium-grey garments
    const W = 40;
    const H = 40;
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let y = 8; y < 34; y++) {
      for (let x = 6; x < 34; x++) {
        const o = (y * W + x) * 4;
        const isTopHalo = y <= 9;
        rgba[o] = isTopHalo ? 248 : 158;
        rgba[o + 1] = isTopHalo ? 248 : 160;
        rgba[o + 2] = isTopHalo ? 248 : 162;
        rgba[o + 3] = 255;
      }
    }
    stripOpaqueBrightStudioHalos(rgba, W, H);
    expect(rgba[(8 * W + 20) * 4 + 3]).toBe(0);
    expect(rgba[(16 * W + 20) * 4 + 3]).toBe(255);
  });

  test('female Hood-On encloses lower-lateral bob hair, male zip hoodie forms smooth monotonic V-collar, and curved chromatic halos peel cleanly', () => {
    const fs = require('fs');
    const path = require('path');
    const { retractCoveredAvatarSkin } = require('../avatarAnatomyMath');
    const { stripOpaqueBrightStudioHalos } = require('../fabricPixelSynth');

    // 1. Female Hood-On encloses ALL MBLab_hair vertices including lower-lateral cheek/ear zone (y=1.46..1.55)
    const glbPath = path.resolve(__dirname, '../../../public/models/avatar_female_1.glb');
    const buf = fs.readFileSync(glbPath);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
    const binStart = 20 + jsonLen + 8;
    const hairVerts = [];
    for (const mesh of gltf.meshes || []) {
      for (const prim of mesh.primitives || []) {
        const mat = prim.material !== undefined ? (gltf.materials?.[prim.material]?.name || '') : '';
        if (mat !== 'MBLab_hair') continue;
        const acc = gltf.accessors[prim.attributes.POSITION];
        const bv = gltf.bufferViews[acc.bufferView];
        const off = binStart + (bv.byteOffset || 0) + (acc.byteOffset || 0);
        const st = bv.byteStride || 12;
        for (let i = 0; i < acc.count; i++) {
          hairVerts.push(buf.readFloatLE(off + i * st), buf.readFloatLE(off + i * st + 4), buf.readFloatLE(off + i * st + 8));
        }
      }
    }
    const hairGeo = new THREE.BufferGeometry();
    hairGeo.setAttribute('position', new THREE.Float32BufferAttribute(hairVerts, 3));
    retractCoveredAvatarSkin(hairGeo, { hasHoodOn: true }, false, 'MBLab_human_female.001', 'MBLab_hair');
    const hp = hairGeo.attributes.position.array;

    const fHoodGeo = createRealisticTopGeometry({
      isMale: false,
      isOuterwear: true,
      isHooded: true,
      hoodMode: 'on',
      garmentText: 'gray zip hoodie',
      layerOffset: 0.015,
    });
    const hoodGrp = fHoodGeo.groups.find((g) => g.materialIndex === 3);
    const idxArr = fHoodGeo.index.array;
    const posArr = fHoodGeo.attributes.position.array;
    const hoodVertSet = new Set();
    for (let k = hoodGrp.start; k < hoodGrp.start + hoodGrp.count; k++) hoodVertSet.add(idxArr[k]);
    const hoodPts = [...hoodVertSet].map((vi) => [posArr[vi * 3], posArr[vi * 3 + 1], posArr[vi * 3 + 2]]);
    let pokeCount = 0;
    for (let i = 0; i < hp.length; i += 3) {
      const x = hp[i], y = hp[i + 1], z = hp[i + 2];
      if (z > 0.095) continue;
      const side = x >= 0 ? 1 : -1;
      let hoodMaxAbsX = 0;
      for (const [hx, hy, hz] of hoodPts) {
        if (hx * side < -0.005) continue;
        if (Math.abs(hy - y) < 0.014 && Math.abs(hz - z) < 0.016 && Math.abs(hx) > hoodMaxAbsX) {
          hoodMaxAbsX = Math.abs(hx);
        }
      }
      if (hoodMaxAbsX > 0 && Math.abs(x) - hoodMaxAbsX > 0.001) pokeCount++;
    }
    expect(pokeCount).toBe(0);

    // 2. Closed male zip hoodie (Hood Off) keeps a snug, high collar at throat base (no unwanted U/V dip),
    // while an explicitly v_neck hoodie forms a smooth, strictly monotonic V-collar with zero zigzag steps.
    const mClosedZipHoodie = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      isHooded: true,
      hoodMode: 'off',
      garmentText: 'קפוצ׳ון רוכסן שחור עם הדפס',
      layerOffset: 0.015,
    });
    const mcp = mClosedZipHoodie.attributes.position;
    expect(mcp.getY(22)).toBeGreaterThanOrEqual(1.494);
    expect(mcp.getY(18) - mcp.getY(22)).toBeLessThan(0.012);

    const mOpenVHoodie = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      isHooded: true,
      hoodMode: 'off',
      necklineStyle: 'v_neck',
      garmentText: 'קפוצ׳ון רוכסן שחור עם הדפס',
      layerOffset: 0.015,
    });
    const mp = mOpenVHoodie.attributes.position;
    for (let j = 16; j < 22; j++) {
      expect(mp.getX(j + 1)).toBeGreaterThan(mp.getX(j));
      expect(mp.getY(j + 1)).toBeLessThanOrEqual(mp.getY(j) + 1e-4);
    }
    expect(Math.abs(mp.getX(22))).toBeLessThan(1e-4);
    expect(mp.getY(16) - mp.getY(22)).toBeGreaterThan(0.05);

    // 2b. Hood-On layered under outer jacket: raised hood welds 1:1 onto hoodie collar (0mm detachment)
    // and inner hoodie back/shoulders stay strictly inside the outer jacket shell.
    const innerHoodOn = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasOuterwear: true,
      hasSleeves: false,
      hasSleevedOuterwear: true,
      isHooded: true,
      hoodMode: 'on',
      pullHoodOverOuterwear: true,
      outerLayerClearance: 0.040,
      layerOffset: 0.014,
      shoulderOffset: 0.011,
      garmentText: 'קפוצ׳ון רוכסן שחור עם הדפס',
    });
    const outerSlimJacket = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      isOverCoat: true,
      hasSleeves: true,
      sleeveFactor: 1.0,
      isHooded: false,
      hoodMode: 'off',
      layerOffset: 0.029,
      shoulderOffset: 0.016,
      garmentText: "Fashionable slim fit men's jacket",
    });
    const ip = innerHoodOn.attributes.position;
    const op = outerSlimJacket.attributes.position;
    const iHoodGrp = innerHoodOn.groups.find((g) => g.materialIndex === 3);
    const iHoodStart = innerHoodOn.index.array[iHoodGrp.start];
    let maxDetach = 0;
    for (let i = 0; i <= 22; i++) {
      const tIdx = i === 22 ? 0 : (22 - i);
      const hIdx = iHoodStart + i * 37;
      const d = Math.hypot(
        ip.getX(tIdx) - ip.getX(hIdx),
        ip.getY(tIdx) - ip.getY(hIdx),
        ip.getZ(tIdx) - ip.getZ(hIdx)
      );
      if (d > maxDetach) maxDetach = d;
    }
    expect(maxDetach).toBeLessThan(1e-4);
    for (const colJ of [0, 6, 11]) {
      for (let r = 0; r <= 4; r++) {
        const vi = r * 45 + colJ;
        const rIn = Math.hypot(ip.getX(vi), ip.getZ(vi));
        const rOut = Math.hypot(op.getX(vi), op.getZ(vi));
        expect(rIn).toBeLessThan(rOut - 0.004);
      }
    }

    // 2c. All-over printed hoodie routes sleeves to Group 2 fabricTile even if hasBand is true,
    // and buildHoodTexture preserves full-color graphic contrast instead of clamping to ±7 greyscale.
    const printedTile = {
      width: 32,
      height: 32,
      tileU: 0.16,
      tileV: 0.20,
      isPatterned: true,
      hasUniformFabric: true,
      meanRgb: [45, 45, 46],
      data: new Uint8ClampedArray(32 * 32 * 4),
    };
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const o = (y * 32 + x) * 4;
        const isLetter = ((x + y) % 8) < 3;
        printedTile.data[o] = isLetter ? 210 : 32;
        printedTile.data[o + 1] = isLetter ? 96 : 33;
        printedTile.data[o + 2] = isLetter ? 40 : 36;
        printedTile.data[o + 3] = 255;
      }
    }
    const printedCrop = new Uint8ClampedArray(64 * 64 * 4);
    for (let y = 2; y < 62; y++) {
      for (let x = 6; x < 58; x++) {
        const o = (y * 64 + x) * 4;
        const isLetter = ((x + y) % 8) < 3;
        printedCrop[o] = isLetter ? 210 : 32;
        printedCrop[o + 1] = isLetter ? 96 : 33;
        printedCrop[o + 2] = isLetter ? 40 : 36;
        printedCrop[o + 3] = 255;
      }
    }
    const printedHoodTex = buildHoodTexture(
      null,
      { tile: printedTile, meta: { isPatterned: true, meanRgb: [45, 45, 46] } },
      { uTorsoL: 0.15, uTorsoR: 0.85, torsoRgb: [45, 45, 46] },
      '#2d2d2e',
      { data: printedCrop, width: 64, height: 64 }
    );
    let maxHoodChroma = 0;
    const hPx = printedHoodTex.image.data;
    for (let y = 300; y < 480; y += 4) {
      for (let x = 20; x < 490; x += 4) {
        const o = (y * 512 + x) * 4;
        const ch = Math.max(hPx[o], hPx[o + 1], hPx[o + 2]) - Math.min(hPx[o], hPx[o + 1], hPx[o + 2]);
        if (ch > maxHoodChroma) maxHoodChroma = ch;
      }
    }
    expect(maxHoodChroma).toBeGreaterThan(60);

    const printedHoodieGeo = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      isHooded: true,
      hoodMode: 'off',
      hasSleeves: true,
      sleeveFactor: 1.0,
      topUvLayout: {
        uTorsoL: 0.10,
        uTorsoR: 0.78,
        uTorsoCenter: 0.44,
        uTorsoHalf: 0.31,
        isColorBlockedSleeves: false,
        left: { hasBand: true },
        right: { hasBand: true },
      },
      fabricTileInfo: {
        enabled: true,
        isPatterned: true,
        hasUniformFabric: true,
        tileU: 0.16,
        tileV: 0.20,
        tileWidthM: 0.10,
        tileHeightM: 0.15,
        applyToSides: true,
        applyToSleeves: true,
      },
      garmentText: 'קפוצ׳ון רוכסן שחור עם הדפס',
    });
    const grp2 = printedHoodieGeo.groups.find((g) => g.materialIndex === 2);
    expect(grp2?.count || 0).toBeGreaterThan(4000);

    // 3. Curved chromatic burgundy skirt pink/white studio halos peel cleanly even with borderOnly: true,
    // while genuine >= 8px white cuffs and interior white pearl dots are preserved.
    const W = 80;
    const H = 80;
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let y = 10; y < 70; y++) {
      const xL = 20 + Math.round(Math.sin(y * 0.12) * 4);
      const xR = 60 - Math.round(Math.sin(y * 0.12) * 4);
      for (let x = xL; x <= xR; x++) {
        const o = (y * W + x) * 4;
        const dEdge = Math.min(x - xL, xR - x, y - 10, 69 - y);
        if (dEdge <= 2) {
          const t = 1 - dEdge * 0.25;
          rgba[o] = Math.round(100 + (255 - 100) * t);
          rgba[o + 1] = Math.round(18 + (255 - 18) * t);
          rgba[o + 2] = Math.round(32 + (255 - 32) * t);
          rgba[o + 3] = 255;
        } else if (y >= 62) {
          rgba[o] = 248; rgba[o + 1] = 248; rgba[o + 2] = 248; rgba[o + 3] = 255;
        } else {
          rgba[o] = 100; rgba[o + 1] = 18; rgba[o + 2] = 32; rgba[o + 3] = 255;
        }
      }
    }
    rgba[(35 * W + 40) * 4] = 252;
    rgba[(35 * W + 40) * 4 + 1] = 250;
    rgba[(35 * W + 40) * 4 + 2] = 250;
    rgba[(35 * W + 40) * 4 + 3] = 255;

    stripOpaqueBrightStudioHalos(rgba, W, H, { borderOnly: true });
    let clearedRim = 0;
    let totalRim = 0;
    for (let y = 14; y < 56; y++) {
      const xL = 20 + Math.round(Math.sin(y * 0.12) * 4);
      for (let d = 0; d <= 2; d++) {
        totalRim++;
        if (rgba[(y * W + xL + d) * 4 + 3] === 0) clearedRim++;
      }
    }
    expect(clearedRim).toBeGreaterThanOrEqual(totalRim - 1);
    expect(rgba[(65 * W + 40) * 4 + 3]).toBe(255); // thick cuff preserved
    expect(rgba[(35 * W + 40) * 4 + 3]).toBe(255); // interior pearl dot preserved
  });
});
