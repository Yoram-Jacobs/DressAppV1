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
  computeFootPose: () => ({ active: false }),
  createFittedFootwearGeometry: () => null,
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
  buildSilhouetteShell: () => null,
  chooseGridResolution: () => 32,
  resampleAlphaMask: () => null,
  extractRowRuns: () => [],
  isConsistentView: () => true,
  classifyGroupView: () => 'front',
  extractSideProfile: () => null,
  synthesizeBackFabricData: () => null,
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

import DressingRoom3D from '@/components/DressingRoom3D';
import { extractTopPhotoUvLayout, extractHoodBandColorsFromRgba } from '@/components/GarmentMesh3D';
import { retractCoveredAvatarSkin } from '@/components/AvatarMesh3D';
import * as catalog from '@/lib/garmentTemplatesCatalog';
import * as templates from '@/lib/garmentTemplates';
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

  test('Catalog and template routers detect hooded garments while retiring GLB template paths', () => {
    for (const mod of [catalog, templates]) {
      expect(mod.TEMPLATE_CACHE_VERSION).toBe('clean21');
      expect(mod.isHoodedGarment({ rawSlot: 'top', garmentText: 'Black Zip-Up Hoodie' })).toBe(true);
      expect(mod.isHoodedGarment({ rawSlot: 'top', garmentText: 'קפוצ׳ון פליז שחור' })).toBe(true);
      expect(mod.isHoodedGarment({ rawSlot: 'outerwear', garmentText: 'Olive Winter Parka Hooded Coat' })).toBe(true);
      expect(mod.isHoodedGarment({ rawSlot: 'top', garmentText: 'Classic Crewneck Sweatshirt' })).toBe(false);

      expect(mod.resolveGarmentArchetype({ rawSlot: 'top', garmentText: 'Black Zip-Up Hoodie', hoodMode: 'off' })).toBe('hoodie');
      expect(mod.resolveGarmentArchetype({ rawSlot: 'top', garmentText: 'Black Zip-Up Hoodie', hoodMode: 'on' })).toBe('hoodie_hood_on');
      expect(mod.resolveGarmentArchetype({ rawSlot: 'outerwear', garmentText: 'Olive Winter Parka Hooded Coat', hoodMode: 'off' })).toBe('hooded_coat');
      expect(mod.resolveGarmentArchetype({ rawSlot: 'outerwear', garmentText: 'Olive Winter Parka Hooded Coat', hoodMode: 'on' })).toBe('hooded_coat_hood_on');
      expect(mod.resolveGarmentArchetype({ rawSlot: 'top', garmentText: 'Classic Crewneck Sweatshirt', hoodMode: 'on' })).toBe('top_longsleeve');

      // Static Blender GLBs are retired; resolveGarmentTemplate & getTemplateGlbUrl return null
      expect(mod.resolveGarmentTemplate({ rawSlot: 'top', garmentText: 'Black Zip-Up Hoodie', hoodMode: 'off' })).toBeNull();
      expect(mod.resolveGarmentTemplate({ rawSlot: 'outerwear', garmentText: 'Olive Winter Parka Hooded Coat', hoodMode: 'on' })).toBeNull();
      expect(mod.getTemplateGlbUrl('hoodie_hood_on', true)).toBeNull();
      expect(mod.getTemplateGlbUrl('hooded_coat_hood_on', false)).toBeNull();
    }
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

  test('retractCoveredAvatarSkin retracts hair crown, sides, and occiput under hasHoodOn without deforming non-hair skin', () => {
    const hairGeo = new THREE.BufferGeometry();
    hairGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          0.0, 1.80, 0.042,
          0.09, 1.66, 0.05,
          0.0, 1.66, -0.05,
          0.0, 1.74, 0.095,
          0.055, 1.72, 0.085,
        ]),
        3
      )
    );
    retractCoveredAvatarSkin(hairGeo, { hasHoodOn: true }, true, 'MBLab_hair', 'hair_brown');
    const hp = hairGeo.attributes.position.array;
    expect(hp[1]).toBeLessThan(1.80);
    expect(hp[3]).toBeCloseTo(0.09 * 0.76, 4);
    expect(hp[8]).toBeGreaterThan(-0.05);
    // Front forehead & temple hairline stay untouched so avatar never looks bald
    expect(hp[9]).toBeCloseTo(0.0, 5);
    expect(hp[10]).toBeCloseTo(1.74, 5);
    expect(hp[11]).toBeCloseTo(0.095, 5);
    expect(hp[12]).toBeCloseTo(0.055, 5);
    expect(hp[13]).toBeCloseTo(1.72, 5);
    expect(hp[14]).toBeCloseTo(0.085, 5);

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

  test('All 13 locale files in web and i18n package define dressing_room_3d.hood_on and hood_off', () => {
    const fs = require('fs');
    const path = require('path');
    const langs = ['ar', 'de', 'en', 'es', 'fr', 'he', 'hi', 'it', 'ja', 'nl', 'pt', 'ru', 'zh'];

    for (const baseDir of [
      path.resolve(__dirname, '../../locales'),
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
});
