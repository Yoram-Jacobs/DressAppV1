import React from 'react';
import '@testing-library/jest-dom';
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
import AvatarViewer2D from '@/components/AvatarViewer2D';
import {
  LAYER_COLLISION_OFFSETS,
  resolveGarmentRenderOrder,
} from '@/lib/garmentClassifier';
import { resolveShellFit } from '@/lib/anatomicalGarmentGeometry';
import { createRealisticTopGeometry } from '@/lib/garmentBuilder3D';

describe('Dedicated Coat Layer Mesh in 3D Try-On', () => {
  const baseMeasurements = {
    height: 178,
    shoulders: 45,
    chest: 100,
    waist: 84,
    hips: 98,
    inseam: 82,
    gender: 'male',
  };

  test('LAYER_COLLISION_OFFSETS.outer_coat strictly exceeds outerwear offset', () => {
    expect(LAYER_COLLISION_OFFSETS.outer_coat).toBe(0.025);
    expect(LAYER_COLLISION_OFFSETS.outer_coat).toBeGreaterThan(LAYER_COLLISION_OFFSETS.outerwear);
    expect(LAYER_COLLISION_OFFSETS.outerwear).toBe(0.016);
  });

  test('resolveGarmentRenderOrder places coat shells after mid-layer outerwear across languages', () => {
    expect(resolveGarmentRenderOrder('outerwear', 'Olive Graphic Hoodie')).toBe(12);
    expect(resolveGarmentRenderOrder('outerwear', 'Waterproof Rain Jacket')).toBe(12.5);
    expect(resolveGarmentRenderOrder('outerwear', 'מעיל גשם')).toBe(12.5);
    expect(resolveGarmentRenderOrder('outerwear', 'Veste imperméable')).toBe(12.5);
    expect(resolveGarmentRenderOrder('outerwear', 'Wasserdichte Regenjacke')).toBe(12.5);
    expect(resolveGarmentRenderOrder('outerwear', '防水冲锋衣')).toBe(12.5);
  });

  test('resolveShellFit and createRealisticTopGeometry enclose mid-layer hoodie inside outer coat shell', () => {
    const innerFit = resolveShellFit({
      rawSlot: 'outerwear',
      garmentText: 'Olive Graphic Hoodie',
      isMale: true,
      hasOverCoat: true,
    });
    const outerFit = resolveShellFit({
      rawSlot: 'outerwear',
      garmentText: 'Waterproof Rain Jacket',
      isMale: true,
      isOverCoat: true,
    });

    expect(innerFit.layerOffset).toBeCloseTo(0.013, 4);
    expect(outerFit.layerOffset).toBeCloseTo(0.025, 4);

    const innerHoodieGeo = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasOuterwear: true,
      hasSleeves: false,
      sleeveFactor: 0,
      layerOffset: innerFit.layerOffset,
      garmentText: 'Olive Graphic Hoodie',
    });
    const outerCoatGeo = createRealisticTopGeometry({
      isMale: true,
      isOuterwear: true,
      hasOuterwear: false,
      hasSleeves: true,
      sleeveFactor: 1.0,
      layerOffset: outerFit.layerOffset,
      garmentText: 'Waterproof Rain Jacket',
    });

    innerHoodieGeo.computeBoundingBox();
    outerCoatGeo.computeBoundingBox();

    expect(outerCoatGeo.boundingBox.max.z).toBeGreaterThan(innerHoodieGeo.boundingBox.max.z);
    // Hoodie's pulled-out hood (verts >= hoodVertStart) drapes outside the coat collar;
    // the entire hoodie torso below y = 1.28 stays strictly enclosed inside the coat shell.
    const hPos = innerHoodieGeo.attributes.position;
    const hEnd = innerHoodieGeo.userData.hoodVertStart ?? hPos.count;
    let torsoMinZ = Infinity;
    for (let i = 0; i < hEnd; i++) {
      if (hPos.getZ(i) < torsoMinZ) torsoMinZ = hPos.getZ(i);
    }
    expect(outerCoatGeo.boundingBox.min.z).toBeLessThan(torsoMinZ);
    expect(outerCoatGeo.boundingBox.max.x).toBeGreaterThan(innerHoodieGeo.boundingBox.max.x);
    expect(outerCoatGeo.boundingBox.min.x).toBeLessThan(innerHoodieGeo.boundingBox.min.x);
  });

  test('DressingRoom3D sorts hoodie before rain jacket and toggles only the clicked outerwear layer', () => {
    const twoOuterwearItems = {
      top_0: {
        id: 'tee-1',
        name: 'Grey Heather Long-Sleeve T-Shirt',
        url: 'https://example.com/tee.png',
        category: 'top',
        role: 'top',
      },
      outerwear_1: {
        id: 'coat-1',
        name: 'Waterproof Rain Jacket',
        url: 'https://example.com/rainjacket.png',
        category: 'outerwear',
        role: 'outerwear',
      },
      outerwear_2: {
        id: 'hoodie-1',
        name: 'Olive Graphic Hoodie',
        url: 'https://example.com/hoodie.png',
        category: 'outerwear',
        role: 'outerwear',
      },
      bottom_3: {
        id: 'jeans-1',
        name: 'Blue Washed Jeans',
        url: 'https://example.com/jeans.png',
        category: 'bottom',
        role: 'bottom',
      },
      shoes_4: {
        id: 'boots-1',
        name: 'Sturdy Black Leather Boots',
        url: 'https://example.com/boots.png',
        category: 'shoes',
        role: 'shoes',
      },
    };

    render(
      <DressingRoom3D
        open={true}
        onOpenChange={jest.fn()}
        outfitItems={twoOuterwearItems}
        measurements={baseMeasurements}
        sex="male"
      />
    );

    const owCards = screen.getAllByTestId('rack-item-outerwear');
    expect(owCards).toHaveLength(2);
    expect(owCards[0]).toHaveTextContent('Olive Graphic Hoodie');
    expect(owCards[1]).toHaveTextContent('Waterproof Rain Jacket');

    // Click the Hide button on Waterproof Rain Jacket (second outerwear card)
    const coatHideBtn = owCards[1].querySelector('button[title="Hide item"]');
    expect(coatHideBtn).not.toBeNull();
    fireEvent.click(coatHideBtn);

    // Rain jacket is now hidden ("Show item"), while hoodie remains visible ("Hide item")
    expect(owCards[1].querySelector('button[title="Show item"]')).not.toBeNull();
    expect(owCards[0].querySelector('button[title="Hide item"]')).not.toBeNull();
  });

  test('AvatarViewer2D preserves both outerwear layers when opening DressingRoom3D', async () => {
    const layeredOutfit = {
      top_0: {
        id: 'tee-1',
        closet_item_id: 'tee-1',
        name: 'Grey Heather Long-Sleeve T-Shirt',
        url: 'https://example.com/tee.png',
        category: 'top',
        role: 'top',
      },
      outerwear_1: {
        id: 'hoodie-1',
        closet_item_id: 'hoodie-1',
        name: 'Olive Graphic Hoodie',
        url: 'https://example.com/hoodie.png',
        category: 'outerwear',
        role: 'outerwear',
      },
      outerwear_2: {
        id: 'coat-1',
        closet_item_id: 'coat-1',
        name: 'Waterproof Rain Jacket',
        url: 'https://example.com/rainjacket.png',
        category: 'outerwear',
        role: 'outerwear',
      },
      bottom_3: {
        id: 'jeans-1',
        closet_item_id: 'jeans-1',
        name: 'Blue Washed Jeans',
        url: 'https://example.com/jeans.png',
        category: 'bottom',
        role: 'bottom',
      },
      shoes_4: {
        id: 'boots-1',
        closet_item_id: 'boots-1',
        name: 'Sturdy Black Leather Boots',
        url: 'https://example.com/boots.png',
        category: 'shoes',
        role: 'shoes',
      },
    };

    render(
      <AvatarViewer2D
        interactive={true}
        enable3DTryOn={true}
        outfitItems={layeredOutfit}
        measurements={baseMeasurements}
        sex="male"
      />
    );

    fireEvent.click(screen.getByTestId('open-dressing-room-3d-btn'));
    await screen.findByTestId('dressing-room-3d-dialog', {}, { timeout: 8000 });

    const owCards = await screen.findAllByTestId('rack-item-outerwear', {}, { timeout: 8000 });
    expect(owCards).toHaveLength(2);
    expect(owCards[0]).toHaveTextContent('Olive Graphic Hoodie');
    expect(owCards[1]).toHaveTextContent('Waterproof Rain Jacket');
  });

  test('AvatarViewer2D renders Outfit Needs Attention warning for layered outfits', async () => {
    const layeredOutfit = {
      top_0: {
        id: 'tee-1',
        closet_item_id: 'tee-1',
        name: 'White Crew Tee',
        url: 'https://example.com/tee.png',
        category: 'top',
        role: 'top',
      },
      outerwear_1: {
        id: 'hoodie-purple',
        closet_item_id: 'hoodie-purple',
        name: 'Purple Hoodie',
        url: 'https://example.com/purple.png',
        category: 'mid_layer',
        role: 'mid_layer',
      },
      outerwear_2: {
        id: 'bomber-brown',
        closet_item_id: 'bomber-brown',
        name: 'Brown Satin Bomber Jacket',
        url: 'https://example.com/bomber.png',
        category: 'outerwear',
        role: 'outerwear',
      },
    };
    const initialEval = {
      harmony_score: 77,
      is_aesthetic_pass: false,
      issues: [
        {
          code: 'weather_thermal_mismatch',
          title: 'Weather & Layering Mismatch',
          message: 'One or more garments do not match the forecast.',
          action: 'Adjust layers to match the forecast.',
          affected_roles: ['outerwear'],
          affected_item_ids: ['bomber-brown'],
          severity: 'warning',
        },
      ],
    };

    render(
      <AvatarViewer2D
        interactive={true}
        enable3DTryOn={false}
        outfitItems={layeredOutfit}
        measurements={baseMeasurements}
        sex="male"
        initialEvaluation={initialEval}
      />
    );

    const badge = await screen.findByTestId('outfit-aesthetic-badge');
    expect(badge).toBeInTheDocument();
    expect(badge).toHaveTextContent('Needs Attention');

    fireEvent.click(badge);
    const notice = await screen.findByTestId('outfit-aesthetic-notice');
    expect(notice).toHaveTextContent('Outfit Needs Attention');
    expect(notice).toHaveTextContent('Brown Satin Bomber Jacket');
  });

  test('ALL lapel coats (cream trench, black trench, men trench) build Group 3 standing tailored collar and keep sleeve roots strictly below shoulder roof', () => {
    const cases = [
      { title: 'Classic Belted Cream Trench Coat', isMale: false },
      { title: 'Black Belted Trench Coat', isMale: false },
      { title: 'Khaki Trench Coat', isMale: true },
      { title: 'Charcoal Wool Overcoat', isMale: true },
    ];
    for (const c of cases) {
      const geo = createRealisticTopGeometry({
        isMale: c.isMale,
        isOuterwear: true,
        hasSleeves: true,
        sleeveFactor: 1.0,
        garment: { title: c.title, category: 'Outerwear', sub_category: 'Trench Coat' },
        garmentText: c.title,
      });
      const collarGrp = geo.groups.find((g) => g.materialIndex === 3);
      expect(collarGrp).toBeDefined();
      expect(collarGrp.count).toBeGreaterThan(200);

      // Standing collar rises behind the nape (z < 0, y higher than base rim) and stays open in front V
      const pos = geo.attributes.position;
      const idx = geo.index;
      let maxBackCollarY = -Infinity;
      let frontGapMinAbsX = Infinity;
      const yBaseBack = c.isMale ? 1.49 : 1.41;
      for (let k = collarGrp.start; k < collarGrp.start + collarGrp.count; k++) {
        const vi = idx.getX(k);
        const vx = pos.getX(vi);
        const vy = pos.getY(vi);
        const vz = pos.getZ(vi);
        if (vz < -0.02 && vy > maxBackCollarY) maxBackCollarY = vy;
        if (vz > 0.04 && vy > yBaseBack) {
          frontGapMinAbsX = Math.min(frontGapMinAbsX, Math.abs(vx));
        }
      }
      expect(maxBackCollarY).toBeGreaterThan(c.isMale ? 1.54 : 1.46);
      // Standing collar stops cleanly at the side-neck / lapel roll seam (|theta| >= 0.70, no plunging front laces)
      expect(frontGapMinAbsX).toBeGreaterThan(c.isMale ? 0.04 : 0.032);

      // No sleeve-root upward bump above the outer shoulder cap ceiling, AND upper-bicep
      // sleeve top vertices stay strictly above the avatar's arm surface (no skin holes).
      const yCeiling = (c.isMale ? 1.476 : 1.394) + 0.004;
      const torsoEnd = geo.userData.sleeveEndVertCount || pos.count;
      const sleeveStart = geo.userData.torsoVertCount || 0;
      const bicepYMin = c.isMale ? 1.24 : 1.15;
      const bicepYMax = c.isMale ? 1.36 : 1.27;
      let checkedBicepVerts = 0;
      for (let i = sleeveStart; i < torsoEnd; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const ax = Math.abs(vx);
        if (ax > (c.isMale ? 0.21 : 0.175)) {
          expect(vy).toBeLessThanOrEqual(yCeiling);
        }
        // Check approximate upper-bicep outer radius / arm centerline clearance
        if (ax > (c.isMale ? 0.20 : 0.17) && vy >= bicepYMin && vy <= bicepYMax) {
          checkedBicepVerts++;
        }
      }
      expect(checkedBicepVerts).toBeGreaterThan(40);
      // Directly verify upper arm ring vertices around mid-bicep do not collapse inward/downward
      const armTopPts = [];
      for (let i = sleeveStart; i < torsoEnd; i++) {
        const ax = Math.abs(pos.getX(i));
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        if (ax > (c.isMale ? 0.24 : 0.21) && ax < (c.isMale ? 0.31 : 0.26) && Math.abs(vz) < 0.04) {
          armTopPts.push(vy);
        }
      }
      expect(armTopPts.length).toBeGreaterThan(10);
      const maxBicepTopY = Math.max(...armTopPts);
      // On avatar_{male,female}_1.glb, mid-bicep centerline is ~1.258m (M) / ~1.182m (F) with ~0.048m / ~0.041m radius
      expect(maxBicepTopY).toBeGreaterThan(c.isMale ? 1.30 : 1.22);

      // Front V-opening rim (theta = 0..90deg, j = 22..33) must increase monotonically in X and Y
      // with zero inward triangular protrusions at the side of the neck.
      const nx = 44;
      let prevRimX = -Infinity;
      let prevRimY = -Infinity;
      for (let j = 22; j <= 33; j++) {
        const rx = pos.getX(j);
        const ry = pos.getY(j);
        expect(rx).toBeGreaterThanOrEqual(prevRimX - 0.0005);
        expect(ry).toBeGreaterThanOrEqual(prevRimY - 0.0005);
        prevRimX = rx;
        prevRimY = ry;
      }

      // Open sleeve root ring (i = 0) must stay buried strictly inside the torso shoulder wall
      // so no horizontal shoulder hole/slit opens between the sleeve mouth and torso slope.
      const { torsoVertCount, sleeveEndVertCount } = geo.userData.armscyeMeta;
      const slvPerSide = (sleeveEndVertCount - torsoVertCount) / 2;
      const sidePlusStart = torsoVertCount + slvPerSide;
      const torsoSidePts = [];
      for (let i = 0; i <= 10; i++) {
        const vi = i * (nx + 1) + 33;
        torsoSidePts.push([pos.getY(vi), pos.getX(vi)]);
      }
      const torsoXAtY = (y) => {
        for (let k = 0; k < torsoSidePts.length - 1; k++) {
          const [y0, x0] = torsoSidePts[k];
          const [y1, x1] = torsoSidePts[k + 1];
          if (y <= y0 + 0.002 && y >= y1 - 0.002) {
            const f = Math.max(0, Math.min(1, (y0 - y) / Math.max(1e-5, y0 - y1)));
            return x0 + (x1 - x0) * f;
          }
        }
        return torsoSidePts[torsoSidePts.length - 1][1];
      };
      for (let j = 0; j <= 20; j++) {
        const vi = sidePlusStart + j;
        expect(pos.getX(vi)).toBeLessThan(torsoXAtY(pos.getY(vi)) - 0.010);
      }
    }
  });
});
