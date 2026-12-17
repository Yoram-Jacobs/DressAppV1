import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';

// Mock react-i18next
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, options) => (options && options.defaultValue) || key,
    i18n: { dir: () => 'ltr', changeLanguage: () => new Promise(() => {}) },
  }),
  Translation: ({ children }) => children((key, options) => (options && options.defaultValue) || key),
}));

// Mock react-router-dom
const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: '/stylist' }),
}));

// Mock auth hook
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    user: null,
    loading: false,
  }),
}));

// Mock api client store
jest.mock('@/lib/api', () => ({
  userStore: {
    get: () => null,
    subscribe: () => () => {},
  },
  closet: {
    list: jest.fn().mockResolvedValue([]),
  },
}));

// Mock framer-motion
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

import DressingRoom3D from '@/components/DressingRoom3D';
import AvatarViewer2D from '@/components/AvatarViewer2D';

// Mock Three.js Canvas and WebGL contexts for testing environment
jest.mock('@react-three/fiber', () => ({
  Canvas: ({ children }) => <div data-testid="mock-three-canvas">{children}</div>,
  useThree: () => ({
    camera: {
      position: { set: jest.fn(), lerp: jest.fn(), distanceTo: () => 0.01 },
    },
  }),
  useFrame: () => {
    // optional frame runner
  },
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

describe('3D Try-On Dressing Room Unit Tests', () => {
  const sampleOutfitItems = {
    top: {
      id: 'top-101',
      name: 'Classic White Linen Shirt',
      url: 'https://example.com/shirt.png',
      category: 'top',
      sub_category: 'shirt',
    },
    bottom: {
      id: 'bottom-202',
      name: 'Indigo Slim-Fit Jeans',
      url: 'https://example.com/jeans.png',
      category: 'bottom',
      sub_category: 'jeans',
    },
    shoes: {
      id: 'shoe-303',
      name: 'Minimalist White Sneakers',
      url: 'https://example.com/sneakers.png',
      category: 'shoes',
      sub_category: 'sneakers',
    },
  };

  const sampleMeasurements = {
    height: 172,
    shoulders: 41,
    chest: 92,
    waist: 74,
    hip: 98,
    inseam: 79,
    gender: 'female',
  };

  test('DressingRoom3D mounts dialog with 3D studio, camera presets, and active garment rack', () => {
    render(
      <DressingRoom3D
        open={true}
        onOpenChange={jest.fn()}
        outfit={{ name: 'Summer Chic Riviera' }}
        outfitItems={sampleOutfitItems}
        measurements={sampleMeasurements}
        sex="female"
        skinColor="#E0AC69"
        hair={{ length: 'medium', type: 'straight', color: 'Brunette', style: 'Karre' }}
      />
    );

    expect(screen.getByTestId('dressing-room-3d-dialog')).toBeInTheDocument();
    expect(screen.getByTestId('mock-three-canvas')).toBeInTheDocument();
    expect(screen.getByText('Summer Chic Riviera')).toBeInTheDocument();

    // Verify garment rack items
    expect(screen.getByText('Classic White Linen Shirt')).toBeInTheDocument();
    expect(screen.getByText('Indigo Slim-Fit Jeans')).toBeInTheDocument();
    expect(screen.getByText('Minimalist White Sneakers')).toBeInTheDocument();
  });

  test('DressingRoom3D camera controls trigger view presets, side/back views, and auto-rotate turnaround', () => {
    render(
      <DressingRoom3D
        open={true}
        onOpenChange={jest.fn()}
        outfitItems={sampleOutfitItems}
        measurements={sampleMeasurements}
      />
    );

    const fullBtn = screen.getByTitle('Full Body');
    const upperBtn = screen.getByTitle('Upper Body');
    const lowerBtn = screen.getByTitle('Lower Body');
    const sideBtn = screen.getByTestId('camera-side-btn');
    const backBtn = screen.getByTestId('camera-back-btn');
    const rotateBtn = screen.getByTitle('360° Rotate');
    const resetBtn = screen.getByTitle('Reset View');

    expect(fullBtn).toBeInTheDocument();
    expect(upperBtn).toBeInTheDocument();
    expect(lowerBtn).toBeInTheDocument();
    expect(sideBtn).toBeInTheDocument();
    expect(backBtn).toBeInTheDocument();
    expect(rotateBtn).toBeInTheDocument();
    expect(resetBtn).toBeInTheDocument();

    fireEvent.click(upperBtn);
    fireEvent.click(sideBtn);
    fireEvent.click(backBtn);
    fireEvent.click(lowerBtn);
    fireEvent.click(rotateBtn);
    fireEvent.click(resetBtn);

    // Canvas pointer interaction releases camera preset so dragging rotates 360 smoothly
    const canvas = screen.getByTestId('mock-three-canvas');
    fireEvent.pointerDown(canvas);
  });

  test('Garment layer visibility toggling in DressingRoom3D hides and shows items', () => {
    render(
      <DressingRoom3D
        open={true}
        onOpenChange={jest.fn()}
        outfitItems={sampleOutfitItems}
        measurements={sampleMeasurements}
      />
    );

    const hideButtons = screen.getAllByTitle('Hide item');
    expect(hideButtons.length).toBeGreaterThanOrEqual(1);

    // Toggle off the first item
    fireEvent.click(hideButtons[0]);
    expect(screen.getByTitle('Show item')).toBeInTheDocument();
  });

  test('Clicking an item card in Outfit Layers triggers navigation or custom onItemClick', () => {
    mockNavigate.mockClear();
    const handleItemClickMock = jest.fn();
    const onOpenChangeMock = jest.fn();

    // Render with custom onItemClick
    const { rerender } = render(
      <DressingRoom3D
        open={true}
        onOpenChange={onOpenChangeMock}
        outfitItems={sampleOutfitItems}
        measurements={sampleMeasurements}
        onItemClick={handleItemClickMock}
      />
    );

    const topItemCard = screen.getByTestId('rack-item-top');
    expect(topItemCard).toBeInTheDocument();
    fireEvent.click(topItemCard);
    expect(handleItemClickMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'top-101', name: 'Classic White Linen Shirt' })
    );

    // Rerender without onItemClick -> verifies fallback to navigate('/closet/:id')
    rerender(
      <DressingRoom3D
        open={true}
        onOpenChange={onOpenChangeMock}
        outfitItems={sampleOutfitItems}
        measurements={sampleMeasurements}
      />
    );

    const bottomItemCard = screen.getByTestId('rack-item-bottom');
    fireEvent.click(bottomItemCard);
    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
    expect(mockNavigate).toHaveBeenCalledWith('/closet/bottom-202');
  });

  test('DressingRoom3D hooks mobile back button to close dialog gracefully without route divergence', () => {
    const onOpenChangeMock = jest.fn();
    render(
      <DressingRoom3D
        open={true}
        onOpenChange={onOpenChangeMock}
        outfitItems={sampleOutfitItems}
        measurements={sampleMeasurements}
      />
    );

    // Simulate mobile hardware Back button press (popstate event)
    fireEvent(window, new PopStateEvent('popstate'));
    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
  });

  test('GarmentMesh3D anatomical geometry builders generate valid non-empty geometry', () => {
    const { getTorsoSlice, getLegSlice } = require('@/lib/avatarAnatomyMath');
    const {
      createAnatomicalTorsoGeometry,
      createAnatomicalBottomGeometry,
      createAnatomicalFootwearGeometry,
    } = require('@/lib/anatomicalGarmentGeometry');

    // 1. Torso slice interpolation at bust and waist
    const femaleBust = getTorsoSlice(1.22, false);
    expect(femaleBust.rx).toBeGreaterThan(0.18);
    expect(femaleBust.cz).toBeGreaterThan(0.04); // bust reaches forward

    const maleChest = getTorsoSlice(1.30, true);
    expect(maleChest.rx).toBeGreaterThan(0.21);

    // 2. Leg slice interpolation at crotch and ankle
    const legCrotch = getLegSlice(0.80, false);
    const legAnkle = getLegSlice(0.08, false);
    expect(legAnkle.cx).toBeGreaterThan(legCrotch.cx); // A-stance widening

    // 3. Torso geometry (top / outerwear / dress)
    const torsoGeo = createAnatomicalTorsoGeometry({ isMale: false, yTop: 1.38, yBottom: 0.96 });
    expect(torsoGeo.getAttribute('position').count).toBeGreaterThan(100);
    expect(torsoGeo.getAttribute('uv').count).toBeGreaterThan(100);
    expect(torsoGeo.getIndex().count).toBeGreaterThan(200);

    // 4. Pants bottom geometry
    const pantsGeo = createAnatomicalBottomGeometry({ isMale: false, isSkirt: false });
    expect(pantsGeo.getAttribute('position').count).toBeGreaterThan(150);

    // 5. Skirt bottom geometry
    const skirtGeo = createAnatomicalBottomGeometry({ isMale: false, isSkirt: true });
    expect(skirtGeo.getAttribute('position').count).toBeGreaterThan(150);

    // 6. Footwear geometry
    const footGeo = createAnatomicalFootwearGeometry({ isMale: false });
    expect(footGeo.getAttribute('position').count).toBeGreaterThan(80);
  });

  test('AvatarViewer2D renders 3D Try-On button when interactive is true and opens modal', async () => {
    render(
      <AvatarViewer2D
        interactive={true}
        enable3DTryOn={true}
        outfitItems={sampleOutfitItems}
        measurements={sampleMeasurements}
      />
    );

    const openBtn = screen.getByTestId('open-dressing-room-3d-btn');
    expect(openBtn).toBeInTheDocument();

    fireEvent.click(openBtn);
    expect(await screen.findByTestId('dressing-room-3d-dialog', {}, { timeout: 8000 })).toBeInTheDocument();
  });

  test('Locale JSON files all contain required dressing_room_3d keys', () => {
    const fs = require('fs');
    const path = require('path');
    const localesDir = path.resolve(__dirname, '../../locales');
    const langCodes = ['en', 'he', 'ar', 'de', 'es', 'fr', 'hi', 'it', 'ja', 'nl', 'pt', 'ru', 'zh'];

    const requiredKeys = [
      'title',
      'subtitle',
      'open_button',
      'default_outfit',
      'full_body',
      'upper_body',
      'lower_body',
      'auto_rotate',
      'reset_view',
      'drag_hint',
      'garments',
      'view_item_details',
      'hide_item',
      'show_item',
      'fullscreen',
      'exit_fullscreen',
    ];

    langCodes.forEach((lang) => {
      const file = path.join(localesDir, `${lang}.json`);
      expect(fs.existsSync(file)).toBe(true);
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(data.dressing_room_3d).toBeDefined();
      requiredKeys.forEach((key) => {
        expect(data.dressing_room_3d[key]).toBeTruthy();
      });

      // Verify dressingRoom namespace for 3D switches in closet, add-item, and item-detail
      expect(data.dressingRoom).toBeDefined();
      expect(data.dressingRoom.title).toBeTruthy();
      expect(data.dressingRoom.tryOn3D).toBeTruthy();
      expect(data.dressingRoom.badge3D).toBeTruthy();
    });
  });

  test('normalizeGarmentRole accurately maps localized categories and cultural garments across languages', () => {
    const { normalizeGarmentRole } = require('@/lib/garmentClassifier');
    const { TORSO_PROFILE_FEMALE, TORSO_PROFILE_MALE } = require('@/lib/avatarAnatomyMath');

    // 1. Hebrew canonical taxonomy
    expect(normalizeGarmentRole('item_0', 'חלק עליון', '')).toBe('top');
    expect(normalizeGarmentRole('item_1', 'חלק תחתון', '')).toBe('bottom');
    expect(normalizeGarmentRole('item_2', 'מעיל', '')).toBe('outerwear');
    expect(normalizeGarmentRole('item_2', 'בלייזר', '')).toBe('outerwear');
    expect(normalizeGarmentRole('item_3', 'חלק שלם', '')).toBe('dress');
    expect(normalizeGarmentRole('item_3', 'שמלה', '')).toBe('dress');
    expect(normalizeGarmentRole('item_4', 'הנעלה', '')).toBe('shoes');
    expect(normalizeGarmentRole('item_4', 'נעליים', '')).toBe('shoes');

    // 2. Arabic canonical taxonomy
    expect(normalizeGarmentRole('item_0', 'قطعة علوية', '')).toBe('top');
    expect(normalizeGarmentRole('item_1', 'قطعة سفلية', '')).toBe('bottom');
    expect(normalizeGarmentRole('item_2', 'ملابس خارجية', '')).toBe('outerwear');
    expect(normalizeGarmentRole('item_3', 'قطعة كاملة', '')).toBe('dress');
    expect(normalizeGarmentRole('item_3', 'فستان', '')).toBe('dress');
    expect(normalizeGarmentRole('item_4', 'أحذية', '')).toBe('shoes');

    // 3. German, French, Russian, Chinese canonical taxonomies
    expect(normalizeGarmentRole('item_0', 'Oberteil', '')).toBe('top');
    expect(normalizeGarmentRole('item_0', 'Haut', '')).toBe('top');
    expect(normalizeGarmentRole('item_0', 'Верх', '')).toBe('top');
    expect(normalizeGarmentRole('item_0', '上装', '')).toBe('top');

    expect(normalizeGarmentRole('item_1', 'Unterteil', '')).toBe('bottom');
    expect(normalizeGarmentRole('item_1', 'Bas', '')).toBe('bottom');
    expect(normalizeGarmentRole('item_1', 'Низ', '')).toBe('bottom');
    expect(normalizeGarmentRole('item_1', '下装', '')).toBe('bottom');

    // 4. Cultural attire
    expect(normalizeGarmentRole('item_0', 'cultural', 'Abaya')).toBe('dress');
    expect(normalizeGarmentRole('item_0', 'cultural', 'Kaftan')).toBe('dress');
    expect(normalizeGarmentRole('item_0', 'cultural', 'Saree')).toBe('dress');
    expect(normalizeGarmentRole('item_0', 'cultural', 'Thobe')).toBe('dress');
    expect(normalizeGarmentRole('item_0', 'cultural', 'Kurta')).toBe('top');

    // 4b. Core garments with belt detail MUST normalize to the garment, never to belt
    expect(normalizeGarmentRole('item_0', 'מעיל', "מעיל טרנץ' קלאסי בגוון שמנת עם חגורה")).toBe('outerwear');
    expect(normalizeGarmentRole('item_0', 'outerwear', 'Classic belted trench coat with belt')).toBe('outerwear');
    expect(normalizeGarmentRole('item_0', 'dress', 'שמלה פרחונית עם חגורת מותן')).toBe('dress');
    expect(normalizeGarmentRole('item_0', 'dress', 'Belted wrap midi dress')).toBe('dress');
    expect(normalizeGarmentRole('item_0', 'bottom', 'High-waisted trousers with leather belt')).toBe('bottom');
    // Standalone belts normalize to belt
    expect(normalizeGarmentRole('item_0', 'accessories', 'חגורת עור קלאסית בצבע שחור')).toBe('belt');
    expect(normalizeGarmentRole('item_0', 'accessories', 'Classic Brown Leather Belt')).toBe('belt');
    // Flat cap must normalize to headwear (never shoes via "flat")
    expect(normalizeGarmentRole('accessory', 'accessories', 'Black Tweed Flat Cap')).toBe('headwear');

    // 5. Profile calibration checks: shoulders & collar heights (aligned to torso acromion, not wrapping arms)
    const collarFemale = TORSO_PROFILE_FEMALE.find((p) => p.y >= 1.45);
    expect(collarFemale.y).toBeCloseTo(1.46, 2);
    const shoulderFemale = TORSO_PROFILE_FEMALE.find((p) => p.y === 1.36);
    expect(shoulderFemale.rx).toBeGreaterThanOrEqual(0.165);
    expect(shoulderFemale.rx).toBeLessThanOrEqual(0.185);

    const collarMale = TORSO_PROFILE_MALE.find((p) => p.y >= 1.50);
    expect(collarMale.y).toBeCloseTo(1.52, 2);
    const shoulderMale = TORSO_PROFILE_MALE.find((p) => p.y === 1.44);
    expect(shoulderMale.rx).toBeGreaterThanOrEqual(0.205);
    expect(shoulderMale.rx).toBeLessThanOrEqual(0.225);
  });

  test('resolveEffectiveGarmentUrl resolves clean avatar overlay url for starter items', () => {
    const { resolveEffectiveGarmentUrl } = require('@/lib/itemImage');

    const starterItem = {
      id: 'w_blazer_suit_black',
      category: 'outerwear',
      image_url: '/assets/onboarding/w_blazer_suit_black_cutout.png',
    };
    expect(resolveEffectiveGarmentUrl(starterItem)).toBe('/assets/onboarding/w_blazer_suit_black.png');

    const itemWithOverlay = {
      id: 'item-custom-1',
      avatar_overlay_url: 'https://example.com/clean.png',
      image_url: 'https://example.com/raw.png',
    };
    expect(resolveEffectiveGarmentUrl(itemWithOverlay)).toBe('https://example.com/clean.png');
  });

  test('detectSleeveStyle accurately distinguishes T-shirts, long sleeves, and sleeveless items', () => {
    const { detectSleeveStyle } = require('@/lib/garmentClassifier');
    const { createAnatomicalTopGeometry } = require('@/lib/anatomicalGarmentGeometry');

    // 1. T-shirts & short sleeves in Hebrew and English
    const hebrewTShirt = detectSleeveStyle({ garmentText: 'חולצת טריקו שחורה מחוייטת מכונת ריצה', rawSlot: 'top' });
    expect(hebrewTShirt.type).toBe('short');
    expect(hebrewTShirt.factor).toBeCloseTo(0.50, 2);

    const englishTShirt = detectSleeveStyle({ garmentText: 'Nike Dri-FIT Running T-Shirt', rawSlot: 'top' });
    expect(englishTShirt.type).toBe('short');
    expect(englishTShirt.factor).toBeCloseTo(0.50, 2);

    const poloShirt = detectSleeveStyle({ garmentText: 'Classic Pique Polo Shirt', rawSlot: 'top' });
    expect(poloShirt.type).toBe('short');

    // 2. Sleeveless items
    const tankTop = detectSleeveStyle({ garmentText: 'Ribbed Tank Top', rawSlot: 'top' });
    expect(tankTop.type).toBe('sleeveless');
    expect(tankTop.factor).toBe(0.0);

    const hebrewTank = detectSleeveStyle({ garmentText: 'גופיית סבא מכותנה', rawSlot: 'top' });
    expect(hebrewTank.type).toBe('sleeveless');
    expect(hebrewTank.factor).toBe(0.0);

    // 3. Long sleeves & outerwear
    const blazer = detectSleeveStyle({ garmentText: 'Tailored Wool Blazer', rawSlot: 'outerwear' });
    expect(blazer.type).toBe('long');
    expect(blazer.factor).toBe(1.0);

    const hebrewSweater = detectSleeveStyle({ garmentText: 'סוודר קשמיר שחור', rawSlot: 'top' });
    expect(hebrewSweater.type).toBe('long');
    expect(hebrewSweater.factor).toBe(1.0);

    // 4. Geometry creation test: short sleeve vs long sleeve arm boundary
    const shortSleeveGeo = createAnatomicalTopGeometry({ isMale: false, hasSleeves: true, sleeveFactor: 0.36 });
    const longSleeveGeo = createAnatomicalTopGeometry({ isMale: false, hasSleeves: true, sleeveFactor: 1.0 });
    const sleevelessGeo = createAnatomicalTopGeometry({ isMale: false, hasSleeves: false, sleeveFactor: 0.0 });

    expect(shortSleeveGeo.getAttribute('position').count).toBeGreaterThan(sleevelessGeo.getAttribute('position').count);

    // Find the minimum y position in the sleeve geometry (vertices after torso shell)
    const getMinArmY = (geo) => {
      const pos = geo.getAttribute('position').array;
      // Torso mesh has (20 + 1) * (28 + 1) = 609 vertices = 1827 floats
      const sleeveStartIdx = 21 * 29 * 3;
      let minY = 999;
      for (let i = sleeveStartIdx; i < pos.length; i += 3) {
        const y = pos[i + 1];
        if (y < minY) {
          minY = y;
        }
      }
      return minY;
    };

    const minShortY = getMinArmY(shortSleeveGeo);
    const minLongY = getMinArmY(longSleeveGeo);

    // Short sleeve ends around mid-bicep (y ~ 1.23m) well above elbow (1.16m)
    expect(minShortY).toBeGreaterThan(1.20);
    expect(minShortY).toBeLessThan(1.26);

    // Long sleeve extends all the way down to wrist (y ~ 0.956m)
    expect(minLongY).toBeCloseTo(0.956, 2);
  });

  test('DressingRoom3D standalone garment mode (Zara 3D style) allows viewing garment without avatar and toggling', () => {
    const singleShoe = {
      shoes: {
        id: 'boot-999',
        name: 'Zara Leather Ankle Boots',
        url: 'https://static.zara.net/boot.jpg',
        category: 'shoes',
        sub_category: 'ankle boots',
      },
    };

    render(
      <DressingRoom3D
        open={true}
        onOpenChange={jest.fn()}
        garments={singleShoe}
        initialShowAvatar={false}
        standaloneMode={true}
        focusedSlot="shoes"
      />
    );

    // Should display 3D Garment View badge
    expect(screen.getByText('3D Garment View')).toBeInTheDocument();

    // Toggle avatar button should be visible with "Show Avatar"
    const toggleAvatarBtn = screen.getByTestId('toggle-avatar-btn');
    expect(toggleAvatarBtn).toBeInTheDocument();
    expect(screen.getByText('Show Avatar')).toBeInTheDocument();

    // Click to toggle avatar on
    fireEvent.click(toggleAvatarBtn);

    // Badge should switch to 360° Avatar Studio and button to Garment Only
    expect(screen.getByText('360° Avatar Studio')).toBeInTheDocument();
    expect(screen.getByText('Garment Only')).toBeInTheDocument();
  });

  test('Footwear encloses the sole and foot completely and elevates the avatar for platforms and high heels', () => {
    const {
      resolveFootwearSpec,
      computeFootPose,
      createFittedFootwearGeometry,
      FOOT_PROFILE_FEMALE,
    } = require('@/lib/footwearFitting');

    // 1. Platform shoes elevate the avatar even with a flat heel drop
    const platformSpec = resolveFootwearSpec({
      name: 'Chunky Platform Creeper Sneakers',
      sub_category: 'platform sneakers',
      caption: 'Thick platform sole',
    });
    expect(platformSpec.isPlatform).toBe(true);
    expect(platformSpec.soleThickness).toBeGreaterThanOrEqual(0.035);
    const platformPose = computeFootPose(false, platformSpec.heelHeight, platformSpec.soleThickness);
    expect(platformPose.elevated).toBe(true);
    expect(platformPose.groupLift).toBeGreaterThanOrEqual(0.035);

    // 2. High-heeled shoes elevate and pitch the avatar foot
    const stilettoSpec = resolveFootwearSpec({
      name: 'Patent Stiletto Pumps',
      sub_category: 'stiletto heels',
    });
    expect(stilettoSpec.heelHeight).toBeGreaterThanOrEqual(0.08);
    const stilettoPose = computeFootPose(false, stilettoSpec.heelHeight, stilettoSpec.soleThickness);
    expect(stilettoPose.active).toBe(true);
    expect(stilettoPose.elevated).toBe(true);
    expect(stilettoPose.groupLift).toBeGreaterThan(0.07);

    // 3. Shoe geometry encloses the avatar sole (yMin <= -0.008m < avatar sole -0.0061m)
    //    and covers the entire dorsal instep (top y > p.top at every station)
    const shoeGeo = createFittedFootwearGeometry({ isMale: false, spec: platformSpec });
    shoeGeo.computeBoundingBox();
    expect(shoeGeo.boundingBox.min.y).toBeLessThanOrEqual(-0.0075);
    expect(shoeGeo.boundingBox.max.y).toBeGreaterThan(FOOT_PROFILE_FEMALE[0].top);
  });

  test('Accessories map to exact anatomical anchors: watch on left hand (+X), necktie from neckline down, belt on waistline', () => {
    const { normalizeGarmentRole, resolveGarmentRenderOrder } = require('@/lib/garmentClassifier');
    const { createAnatomicalAccessoryGeometry, resolveShellFit } = require('@/lib/anatomicalGarmentGeometry');

    // 1. Role classification from metadata/caption
    expect(normalizeGarmentRole('accessory', 'Accessories', 'Leather Strap Chronograph Wristwatch')).toBe('watch');
    expect(normalizeGarmentRole('accessory', 'Accessories', 'Silk Repp Striped Necktie')).toBe('necktie');
    expect(normalizeGarmentRole('accessory', 'Accessories', 'Italian Leather Waist Belt')).toBe('belt');

    // 2. Watch geometry is anchored on the avatar's true A-pose LEFT wrist (+X side, perpendicular to 42° forearm axis)
    const watchGeo = createAnatomicalAccessoryGeometry('watch', { isMale: false });
    watchGeo.computeBoundingBox();
    expect(watchGeo.boundingBox.min.x).toBeGreaterThan(0.30);
    expect(watchGeo.boundingBox.max.x).toBeLessThan(0.42);
    expect(watchGeo.boundingBox.min.y).toBeGreaterThan(0.91);
    expect(watchGeo.boundingBox.max.y).toBeLessThan(1.03);

    const maleWatchGeo = createAnatomicalAccessoryGeometry('watch', { isMale: true });
    maleWatchGeo.computeBoundingBox();
    expect(maleWatchGeo.boundingBox.min.x).toBeGreaterThan(0.35);
    expect(maleWatchGeo.boundingBox.max.x).toBeLessThan(0.48);
    expect(maleWatchGeo.boundingBox.min.y).toBeGreaterThan(0.99);
    expect(maleWatchGeo.boundingBox.max.y).toBeLessThan(1.11);

    // 3. Necktie geometry hangs from the neckline (yTop ~ 1.44..1.50) down to the waistline (yTip ~ 1.04..1.06)
    const tieGeo = createAnatomicalAccessoryGeometry('necktie', { isMale: true, layerOffset: 0.029 });
    tieGeo.computeBoundingBox();
    expect(tieGeo.boundingBox.max.y).toBeCloseTo(1.50, 2);
    expect(tieGeo.boundingBox.min.y).toBeCloseTo(1.06, 2);

    // 4. Belt geometry wraps 360° around the waistline (y ~ 1.05..1.08)
    const beltGeo = createAnatomicalAccessoryGeometry('belt', { isMale: false, layerOffset: 0.026 });
    beltGeo.computeBoundingBox();
    expect((beltGeo.boundingBox.min.y + beltGeo.boundingBox.max.y) / 2).toBeCloseTo(1.05, 2);
    expect(beltGeo.boundingBox.max.z - beltGeo.boundingBox.min.z).toBeGreaterThan(0.20);

    // 4b. Glasses geometry aligns front frame Y strictly to measured GLB pupils (1.6705 M / 1.569 F),
    // clears nasal bridge Z, and includes sculpted Group 1 temple handles extending back onto the ears
    const maleGlassesGeo = createAnatomicalAccessoryGeometry('glasses', { isMale: true, aspect: 3.0 });
    maleGlassesGeo.computeBoundingBox();
    expect(maleGlassesGeo.groups.length).toBe(2);
    expect(maleGlassesGeo.boundingBox.max.y).toBeCloseTo(1.6935, 3);
    expect(maleGlassesGeo.boundingBox.max.z).toBeGreaterThan(0.143);
    expect(maleGlassesGeo.boundingBox.min.z).toBeLessThan(-0.012); // temples hook behind male ears
    expect(maleGlassesGeo.boundingBox.max.x - maleGlassesGeo.boundingBox.min.x).toBeGreaterThan(0.145);

    const femaleGlassesGeo = createAnatomicalAccessoryGeometry('glasses', { isMale: false, aspect: 3.0 });
    femaleGlassesGeo.computeBoundingBox();
    expect(femaleGlassesGeo.groups.length).toBe(2);
    expect(femaleGlassesGeo.boundingBox.max.y).toBeCloseTo(1.591, 3);
    expect(femaleGlassesGeo.boundingBox.max.z).toBeGreaterThan(0.158);
    expect(femaleGlassesGeo.boundingBox.min.z).toBeLessThan(0.005); // temples hook behind female ears
    expect(femaleGlassesGeo.boundingBox.max.x - femaleGlassesGeo.boundingBox.min.x).toBeGreaterThan(0.140);

    // 5. 9-Layer Collision Protocol physical overlay order:
    // base_top (0.003) < bottom (0.007) < mid_layer (0.010) < belt (0.011) < outerwear (0.016) < outer_accessory (0.019)
    const baseTopFit = resolveShellFit({ rawSlot: 'top', garmentText: 'fitted t-shirt', isMale: true, hasOuterwear: true });
    const bottomFit = resolveShellFit({ rawSlot: 'bottom', garmentText: 'dress pants', isMale: true });
    const midLayerFit = resolveShellFit({ rawSlot: 'top', garmentText: 'untucked shirt', isMale: true, hasOuterwear: false });
    const jacketFit = resolveShellFit({ rawSlot: 'outerwear', garmentText: 'suit blazer jacket', isMale: true });

    expect(baseTopFit.layerOffset).toBeCloseTo(0.003, 4);
    expect(bottomFit.layerOffset).toBeCloseTo(0.007, 4);
    expect(midLayerFit.layerOffset).toBeCloseTo(0.010, 4);
    expect(jacketFit.layerOffset).toBeCloseTo(0.016, 4);

    expect(baseTopFit.layerOffset).toBeLessThan(bottomFit.layerOffset);
    expect(bottomFit.layerOffset).toBeLessThan(midLayerFit.layerOffset);
    expect(midLayerFit.layerOffset).toBeLessThan(0.011); // belt layerOffset
    expect(0.011).toBeLessThan(jacketFit.layerOffset);
    expect(jacketFit.layerOffset).toBeLessThan(0.019); // outer scarf/strap layerOffset

    // Non-tuckable tops stay outside bottoms even when paired with bottoms
    for (const label of ['fleece pullover hoodie', 'velvet corset top', 'lace bustier', 'tailored vest', 'embroidered tunic']) {
      const fit = resolveShellFit({ rawSlot: 'top', garmentText: label, isMale: false, hasBottom: true, hasOuterwear: false });
      expect(fit.isTucked).toBe(false);
      expect(fit.layerOffset).toBeCloseTo(0.010, 4);
    }

    // Strict SKILL.md layer order: tucked top < bottom < untucked top < dress < necktie < belt < outerwear < shoes < outer accessory
    expect(resolveGarmentRenderOrder('top', 't-shirt', true)).toBeLessThan(resolveGarmentRenderOrder('bottom'));
    expect(resolveGarmentRenderOrder('bottom')).toBeLessThan(resolveGarmentRenderOrder('top', 'sweater', false));
    expect(resolveGarmentRenderOrder('top', 'sweater', false)).toBeLessThan(resolveGarmentRenderOrder('dress'));
    expect(resolveGarmentRenderOrder('dress')).toBeLessThan(resolveGarmentRenderOrder('necktie'));
    expect(resolveGarmentRenderOrder('necktie')).toBeLessThan(resolveGarmentRenderOrder('belt'));
    expect(resolveGarmentRenderOrder('belt')).toBeLessThan(resolveGarmentRenderOrder('outerwear'));
    expect(resolveGarmentRenderOrder('outerwear')).toBeLessThan(resolveGarmentRenderOrder('shoes', 'low sneakers'));
    expect(resolveGarmentRenderOrder('shoes', 'low sneakers')).toBeLessThan(resolveGarmentRenderOrder('shoes', 'chelsea boots'));
    expect(resolveGarmentRenderOrder('shoes', 'chelsea boots')).toBeLessThan(resolveGarmentRenderOrder('necktie', 'cashmere scarf'));
    expect(resolveGarmentRenderOrder('shoes', 'chelsea boots')).toBeLessThan(resolveGarmentRenderOrder('bag', 'crossbody bag'));

    // Dead GarmentTemplateMesh branch and frontMap back-texture fallbacks stay removed
    const fs = require('fs');
    const path = require('path');
    const garmentMeshSrc = fs.readFileSync(path.resolve(__dirname, '../../components/GarmentMesh3D.jsx'), 'utf8');
    expect(garmentMeshSrc).not.toMatch(/GarmentTemplateMesh/);
    expect(garmentMeshSrc).not.toMatch(/backTexture\s*\|\|\s*frontMap|resolvedBackMap\s*=\s*backTexture\s*\|\|\s*frontMap/);
  });

  test('retractCoveredAvatarSkin preserves chest and pelvis/hip skin under tops and bottoms while tucking foot skin inside shoes', () => {
    const THREE = require('three');
    const { retractCoveredAvatarSkin } = require('@/lib/avatarAnatomyMath');

    const geo = new THREE.BufferGeometry();
    // Three test vertices: (1) chest skin at y=1.20, (2) hip skin at y=0.90, (3) foot skin at y=0.04
    const verts = new Float32Array([
      0.12, 1.20, 0.14,
      0.15, 0.90, 0.13,
      0.17, 0.04, 0.18,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));

    retractCoveredAvatarSkin(
      geo,
      { hasTop: true, hasBottom: true, hasShoes: true },
      false
    );

    const pos = geo.getAttribute('position');
    // Chest skin under a top keeps its exact anatomy (garment maps to body, not the other way around)
    expect(pos.getX(0)).toBeCloseTo(0.12, 6);
    expect(pos.getY(0)).toBeCloseTo(1.20, 6);
    expect(pos.getZ(0)).toBeCloseTo(0.14, 6);
    // Pelvis and hip skin under a bottom keep their exact un-shrunk anatomy
    expect(pos.getX(1)).toBeCloseTo(0.15, 6);
    expect(pos.getY(1)).toBeCloseTo(0.90, 6);
    expect(pos.getZ(1)).toBeCloseTo(0.13, 6);
    // Default closed low shoes leave the anatomical foot vertices intact
    expect(pos.getZ(2)).toBeCloseTo(0.18, 6);

    // A T-shirt alone must not shrink the neck, upper arm, pelvis or thighs (male avatar)
    const bodyVerts = [
      [0.062, 1.46, 0.050],  // neck column (previously stepped at |x| = 0.060)
      [-0.050, 1.45, -0.030], // posterior neck / cervical spine
      [0.26, 1.30, 0.010],   // upper arm under short sleeve
      [0.34, 1.10, 0.020],   // forearm below short sleeve
      [0.16, 1.25, 0.020],   // armpit
      [0.14, 0.95, 0.090],   // pelvis below T-shirt hem
      [0.11, 0.72, 0.070],   // thigh
    ];
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bodyVerts.flat()), 3));
    retractCoveredAvatarSkin(tGeo, { hasTop: true }, true, 'MBLab_human_male', 'skin');
    const tPos = tGeo.getAttribute('position');
    bodyVerts.forEach(([x, y, z], i) => {
      expect(tPos.getX(i)).toBeCloseTo(x, 6);
      expect(tPos.getY(i)).toBeCloseTo(y, 6);
      expect(tPos.getZ(i)).toBeCloseTo(z, 6);
    });
  });

  test('Garment slicing aligns bottom top-hem with waist circumference (<= 2mm thick) and top collar/shoulders with neck/shoulder circumference', () => {
    const { resolveShellFit } = require('@/lib/anatomicalGarmentGeometry');
    const { resolveFabricThickness } = require('@/lib/garmentClassifier');
    const { getTorsoSlice, getLegSlice } = require('@/lib/avatarAnatomyMath');
    const { buildSilhouetteShell } = require('@/lib/garmentSilhouette');

    // 1. Fabric thickness ranges from 0.2 mm to 3.0 mm (0.0002m to 0.0030m),
    //    and overlaid tops (sweaters, sweatshirts, jackets, coats) are thicker than thin shirts/skirts
    const silkBlouseThickness = resolveFabricThickness('silk chiffon blouse', 'top', false);
    const tshirtThickness = resolveFabricThickness('cotton fitted t-shirt', 'top', false);
    const skirtThickness = resolveFabricThickness('grey a-line skirt', 'bottom', true);
    const sweaterThickness = resolveFabricThickness('heavy knit wool sweater sweatshirt', 'top', false);
    const coatThickness = resolveFabricThickness('heavy winter wool overcoat jacket', 'outerwear', false);

    expect(silkBlouseThickness).toBeGreaterThanOrEqual(0.0002);
    expect(silkBlouseThickness).toBeLessThan(tshirtThickness);
    expect(skirtThickness).toBeLessThanOrEqual(0.0020); // <= 2 mm thick on waistline
    expect(sweaterThickness).toBeGreaterThan(tshirtThickness);
    expect(coatThickness).toBeGreaterThan(sweaterThickness);
    expect(coatThickness).toBeLessThanOrEqual(0.0030);

    // 2. Skirt slicing: top-hem slice aligns & scales with avatar waist circumference with <= 2mm thickness
    const nx = 40;
    const ny = 60;
    const skirtRuns = [];
    for (let j = 0; j <= ny; j++) {
      // A-line skirt cutout widening from waist (cols 12..28) to hem (cols 6..34)
      const t = j / ny;
      const halfCols = 8 + t * 6;
      skirtRuns.push([[20 - halfCols, 20 + halfCols]]);
    }
    const skirtFit = resolveShellFit({ rawSlot: 'bottom', garmentText: 'grey a-line midi skirt', isMale: false });
    const skirtShell = buildSilhouetteShell({
      runsByRow: skirtRuns,
      nx,
      ny,
      aspect: 0.65,
      slot: 'bottom',
      isMale: false,
      isSkirt: true,
      yTop: skirtFit.yTop,
      yBottom: skirtFit.yBottom,
      layerOffset: skirtFit.layerOffset,
      fabricThickness: skirtFit.fabricThickness,
      getTorsoSlice,
      getLegSlice,
    });
    expect(skirtShell.ok).toBe(true);
    const waistSlice = getTorsoSlice(1.05, false);
    const frontPos = skirtShell.front.getAttribute('position');
    // Center of top-hem waist row (j=0, i=20) has front Z within 2mm of avatar waist front Z (cz + rzFront)
    const centerWaistZ = frontPos.getZ(20);
    const avatarWaistFrontZ = waistSlice.cz + waistSlice.rzFront;
    expect(centerWaistZ - avatarWaistFrontZ).toBeGreaterThanOrEqual(0.0002);
    expect(centerWaistZ - avatarWaistFrontZ).toBeLessThanOrEqual(0.0025);

    // 3. Top slicing: collar aligns to neck center (x = 0) and shoulder slice scales to avatar shoulder circumference
    const topRuns = [];
    for (let j = 0; j <= ny; j++) {
      const t = j / ny;
      // Sloped shoulders from collar (t=0, cols 14..26) to acromion (t=0.14, cols 8..32) and fitted torso (cols 10..30)
      const halfCols = t < 0.14 ? 6 + (t / 0.14) * 6 : 10;
      topRuns.push([[20 - halfCols, 20 + halfCols]]);
    }
    const topFit = resolveShellFit({ rawSlot: 'top', garmentText: 'black fitted t-shirt', isMale: false });
    const topShell = buildSilhouetteShell({
      runsByRow: topRuns,
      nx,
      ny,
      aspect: 0.75,
      slot: 'top',
      isMale: false,
      isSkirt: false,
      yTop: topFit.yTop,
      yBottom: topFit.yBottom,
      layerOffset: topFit.layerOffset,
      fabricThickness: topFit.fabricThickness,
      getTorsoSlice,
      getLegSlice,
    });
    expect(topShell.ok).toBe(true);
    const topFrontPos = topShell.front.getAttribute('position');
    // Collar center (j=0, i=20) is aligned with avatar neck center (x = 0)
    expect(Math.abs(topFrontPos.getX(20))).toBeLessThan(0.005);
  });

  test('Outerwear / Cardigan preserves authentic width and does not distort lower hem or vertical sleeves', () => {
    const { resolveShellFit } = require('@/lib/anatomicalGarmentGeometry');
    const { getTorsoSlice, getLegSlice } = require('@/lib/avatarAnatomyMath');
    const { buildSilhouetteShell, retargetSleeves } = require('@/lib/garmentSilhouette');

    const fit = resolveShellFit({
      rawSlot: 'outerwear',
      garmentText: 'long black open cardigan coat',
      isMale: false,
    });
    expect(fit.isWideOrLoose).toBe(true);
    expect(fit.yBottom).toBeLessThanOrEqual(0.50); // Mid-thigh length

    // Long cardigan silhouette (40 cols x 60 rows) with hanging sleeves / drape
    const nx = 40;
    const ny = 60;
    const cardiganRuns = [];
    for (let j = 0; j <= ny; j++) {
      cardiganRuns.push([[10, 30]]); // Wide torso & drape
    }
    const shell = buildSilhouetteShell({
      runsByRow: cardiganRuns,
      nx,
      ny,
      aspect: 0.70,
      slot: 'outerwear',
      isMale: false,
      isSkirt: false,
      isWideOrLoose: true,
      isStandalone: false,
      yTop: fit.yTop,
      yBottom: fit.yBottom,
      layerOffset: fit.layerOffset,
      fabricThickness: fit.fabricThickness,
      poseSleeves: false, // Outerwear bypasses sleeve rotation
      getTorsoSlice,
      getLegSlice,
    });
    expect(shell.ok).toBe(true);
    expect(shell.info.sCorr).toBeGreaterThanOrEqual(0.95); // Width is never shrunk narrower than 1:1

    // Verify retargetSleeves skips rotation when sleeve in photo is already hanging down
    const vw = nx + 1;
    const vh = ny + 1;
    const xs = new Float32Array(vw * vh);
    const ys = new Float32Array(vw * vh);
    const inside = new Uint8Array(vw * vh).fill(1);
    for (let j = 0; j < vh; j++) {
      for (let i = 0; i < vw; i++) {
        xs[j * vw + i] = (i - 20) * 0.012;
        ys[j * vw + i] = 1.45 - (j / ny) * 0.95;
      }
    }
    const applied = retargetSleeves({
      xs,
      ys,
      inside,
      vw,
      vh,
      isMale: false,
      layerOffset: 0.035,
      getTorsoSlice,
    });
    // Already-downward / vertical drape sleeves are not forcibly rotated
    expect(applied.length).toBe(0);
  });

  test('Outerwear drapes OVER skirts/pants (never tucked in), inner top sleeves never stick out of outerwear, and 9-Layer Accessory Protocol is enforced', () => {
    const THREE = require('three');
    const { LAYER_COLLISION_OFFSETS } = require('@/lib/garmentClassifier');
    const { createAnatomicalAccessoryGeometry, resolveShellFit } = require('@/lib/anatomicalGarmentGeometry');
    const { getTorsoSlice, getLegSlice, retractCoveredAvatarSkin } = require('@/lib/avatarAnatomyMath');
    const { buildSilhouetteShell } = require('@/lib/garmentSilhouette');

    // 1. Verify exact 9-Layer Collision Protocol radial offsets
    expect(LAYER_COLLISION_OFFSETS).toMatchObject({
      avatar_body: 0.000,
      undergarment: 0.003,
      base_top: 0.003,
      socks: 0.003,
      low_shoes: 0.004,
      bottom: 0.007,
      mid_layer: 0.010,
      belt: 0.011,
      belt_over_bottom: 0.002,
      boots: 0.013,
      outerwear: 0.016,
      outer_accessory: 0.019,
      bag_strap_delta: 0.003,
    });

    // 2. Outerwear (long black cardigan) vs pleated denim skirt below the waist:
    //    Cardigan front Z must strictly exceed skirt front Z at hip/thigh so cardigan is NEVER tucked into skirt.
    const nx = 40;
    const ny = 60;
    const runs = [];
    for (let j = 0; j <= ny; j++) {
      runs.push([[8, 32]]);
    }
    const skirtFit = resolveShellFit({
      rawSlot: 'bottom',
      garmentText: 'חצאית ג׳ינס פליסה באינדיגו כהה pleated denim skirt',
      isMale: false,
      hasOuterwear: true,
    });
    const cardiganFit = resolveShellFit({
      rawSlot: 'outerwear',
      garmentText: 'קרדיגן שחור ארוך וצנוע בגזרה פתוחה long black cardigan',
      isMale: false,
      hasOuterwear: true,
    });

    const skirtShell = buildSilhouetteShell({
      runsByRow: runs,
      nx,
      ny,
      aspect: 0.70,
      slot: 'bottom',
      isMale: false,
      isSkirt: true,
      hasOuterwear: true,
      yTop: skirtFit.yTop,
      yBottom: skirtFit.yBottom,
      layerOffset: skirtFit.layerOffset,
      fabricThickness: skirtFit.fabricThickness,
      getTorsoSlice,
      getLegSlice,
    });
    const cardiganShell = buildSilhouetteShell({
      runsByRow: runs,
      nx,
      ny,
      aspect: 0.70,
      slot: 'outerwear',
      isMale: false,
      isSkirt: false,
      isWideOrLoose: true,
      hasOuterwear: true,
      yTop: cardiganFit.yTop,
      yBottom: cardiganFit.yBottom,
      layerOffset: cardiganFit.layerOffset,
      fabricThickness: cardiganFit.fabricThickness,
      poseSleeves: false,
      getTorsoSlice,
      getLegSlice,
    });

    expect(skirtShell.ok).toBe(true);
    expect(cardiganShell.ok).toBe(true);

    // Compare front Z at hip height (y ~ 0.85m) near center column (i = 20)
    const vw = nx + 1;
    const skirtPos = skirtShell.front.getAttribute('position');
    const cardiganPos = cardiganShell.front.getAttribute('position');
    // Find row closest to y = 0.85 in each shell
    let skirtRow = 0;
    let cardiganRow = 0;
    for (let j = 0; j <= ny; j++) {
      if (Math.abs(skirtPos.getY(j * vw + 20) - 0.85) < Math.abs(skirtPos.getY(skirtRow * vw + 20) - 0.85)) {
        skirtRow = j;
      }
      if (Math.abs(cardiganPos.getY(j * vw + 20) - 0.85) < Math.abs(cardiganPos.getY(cardiganRow * vw + 20) - 0.85)) {
        cardiganRow = j;
      }
    }
    const skirtHipZ = skirtPos.getZ(skirtRow * vw + 20);
    const cardiganHipZ = cardiganPos.getZ(cardiganRow * vw + 20);
    expect(cardiganHipZ).toBeGreaterThan(skirtHipZ + 0.008);

    // 3. Inner top under outerwear (`hasOuterwear: true`):
    //    Cap/short sleeves are clipped to the central torso corridor so they never stick out past the cardigan shoulders
    const wideSleeveTopRuns = [];
    for (let j = 0; j <= ny; j++) {
      wideSleeveTopRuns.push([[2, 38]]); // Wide cap sleeves in photo
    }
    const innerTopFit = resolveShellFit({
      rawSlot: 'top',
      garmentText: 'חולצת טריקו שחורה מחוייטת במבנה צמודה fitted black t-shirt',
      isMale: false,
      hasOuterwear: true,
    });
    const innerTopShell = buildSilhouetteShell({
      runsByRow: wideSleeveTopRuns,
      nx,
      ny,
      aspect: 0.75,
      slot: 'top',
      isMale: false,
      isSkirt: false,
      hasOuterwear: true,
      yTop: innerTopFit.yTop,
      yBottom: innerTopFit.yBottom,
      layerOffset: innerTopFit.layerOffset,
      fabricThickness: innerTopFit.fabricThickness,
      getTorsoSlice,
      getLegSlice,
    });
    expect(innerTopShell.ok).toBe(true);
    innerTopShell.front.computeBoundingBox();
    // Max X extent of inner top is strictly inside the torso chest corridor (< 0.14m), never sticking out at shoulder (0.20m+)
    expect(innerTopShell.front.boundingBox.max.x).toBeLessThan(0.145);
    expect(innerTopShell.front.boundingBox.min.x).toBeGreaterThan(-0.145);

    // 4. Belt buckle protection (`deformWeight = 0.0` at center front, `1.0` on strap) & dynamic parent target
    const beltOverBottom = createAnatomicalAccessoryGeometry('belt', { isMale: false, hasBottom: true });
    const beltWeights = beltOverBottom.getAttribute('deformWeight');
    expect(beltWeights).toBeDefined();
    let hasRigidBuckle = false;
    let hasDeformableStrap = false;
    for (let i = 0; i < beltWeights.count; i++) {
      if (beltWeights.getX(i) === 0.0) hasRigidBuckle = true;
      if (beltWeights.getX(i) === 1.0) hasDeformableStrap = true;
    }
    expect(hasRigidBuckle).toBe(true);
    expect(hasDeformableStrap).toBe(true);

    // 5. Crossbody bag includes rigid Bag_Body (`0.0`) + conforming Strap (`1.0`)
    const crossbodyGeo = createAnatomicalAccessoryGeometry('bag', {
      isMale: false,
      hasOuterwear: true,
      garmentText: 'leather crossbody shoulder bag',
    });
    const bagWeights = crossbodyGeo.getAttribute('deformWeight');
    let bagRigidCount = 0;
    let bagStrapCount = 0;
    for (let i = 0; i < bagWeights.count; i++) {
      if (bagWeights.getX(i) === 0.0) bagRigidCount++;
      if (bagWeights.getX(i) === 1.0) bagStrapCount++;
    }
    expect(bagRigidCount).toBeGreaterThan(0);
    expect(bagStrapCount).toBeGreaterThan(0);

    // 6. Hat crown downward hair collision mask (`hasHeadwear: true`)
    const hairGeo = new THREE.BufferGeometry();
    hairGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0.08, 1.68, 0.06]), 3));
    retractCoveredAvatarSkin(hairGeo, { hasHeadwear: true }, false);
    const hairPos = hairGeo.getAttribute('position');
    expect(hairPos.getY(0)).toBeLessThan(1.68);
    expect(hairPos.getX(0)).toBeLessThan(0.08);
  });

  test('Trench coat and long outerwear maintain knee-length coverage and do not shrink into a mini dress', () => {
    const { resolveShellFit } = require('@/lib/anatomicalGarmentGeometry');
    const { getTorsoSlice, getLegSlice } = require('@/lib/avatarAnatomyMath');
    const { buildSilhouetteShell } = require('@/lib/garmentSilhouette');

    // 1. Belted cream trench coat in Hebrew: "מעיל טרנץ' קלאסי בגוון שמנת עם חגורה"
    const trenchFit = resolveShellFit({
      rawSlot: 'outerwear',
      garmentText: "מעיל טרנץ' קלאסי בגוון שמנת עם חגורה",
      isMale: false,
      aspect: 0.72,
    });
    expect(trenchFit.yBottom).toBeCloseTo(0.48, 2); // Knee/mid-thigh length (NOT shrunk to 0.84 crotch level)
    expect(trenchFit.yTop - trenchFit.yBottom).toBeGreaterThanOrEqual(0.95); // Full ~0.97m vertical span

    // 2. Multilingual coat & long outerwear keywords
    const hebrewCoatFit = resolveShellFit({
      rawSlot: 'outerwear',
      garmentText: 'מעיל צמר איכותי',
      isMale: true,
      aspect: 0.85,
    });
    expect(hebrewCoatFit.yBottom).toBeCloseTo(0.52, 2); // Male knee level

    const frenchCoatFit = resolveShellFit({
      rawSlot: 'outerwear',
      garmentText: 'manteau long beige',
      isMale: false,
      aspect: 0.78,
    });
    expect(frenchCoatFit.yBottom).toBeCloseTo(0.48, 2);

    // 3. Cutout with aspect <= 0.88 without keywords is automatically detected as long outerwear
    const aspectCoatFit = resolveShellFit({
      rawSlot: 'outerwear',
      garmentText: 'casual outerwear',
      isMale: false,
      aspect: 0.74,
    });
    expect(aspectCoatFit.yBottom).toBeCloseTo(0.48, 2);

    // 4. Explicit cropped jacket stops high (yBottom >= 1.10)
    const cropJacketFit = resolveShellFit({
      rawSlot: 'outerwear',
      garmentText: 'ג\'קט ג\'ינס קרופ קצר cropped denim jacket',
      isMale: false,
      aspect: 1.05,
    });
    expect(cropJacketFit.yBottom).toBeGreaterThanOrEqual(1.10);

    // 5. Build trench coat shell geometry and verify knee-level bottom boundary and authentic width
    const nx = 40;
    const ny = 60;
    const trenchRuns = [];
    for (let j = 0; j <= ny; j++) {
      // Silhouette flares gently below waist
      const flare = j > 30 ? (j - 30) * 0.2 : 0;
      trenchRuns.push([[12 - flare, 28 + flare]]);
    }
    const trenchShell = buildSilhouetteShell({
      runsByRow: trenchRuns,
      nx,
      ny,
      aspect: 0.72,
      slot: 'outerwear',
      isMale: false,
      isSkirt: false,
      isWideOrLoose: true,
      yTop: trenchFit.yTop,
      yBottom: trenchFit.yBottom,
      layerOffset: trenchFit.layerOffset,
      fabricThickness: trenchFit.fabricThickness,
      poseSleeves: false,
      getTorsoSlice,
      getLegSlice,
    });
    expect(trenchShell.ok).toBe(true);
    trenchShell.front.computeBoundingBox();
    const box = trenchShell.front.boundingBox;
    // Bottom edge reaches knee level (~0.48m)
    expect(box.min.y).toBeCloseTo(0.48, 1);
    // Vertical span is at least 0.95m
    expect(box.max.y - box.min.y).toBeGreaterThanOrEqual(0.95);
    // Authentic horizontal width is preserved (at least 0.58m wide at flared hem, not compressed to < 0.42m)
    expect(box.max.x - box.min.x).toBeGreaterThan(0.58);

    // 6. Monotonic A-Line Expansion: Coat gets strictly wider from the waist down
    const vw = nx + 1;
    const trenchPos = trenchShell.front.getAttribute('position');
    const getRowWidth = (targetY) => {
      let bestRow = 0;
      for (let j = 0; j <= ny; j++) {
        if (Math.abs(trenchPos.getY(j * vw + 20) - targetY) < Math.abs(trenchPos.getY(bestRow * vw + 20) - targetY)) {
          bestRow = j;
        }
      }
      let minX = Infinity;
      let maxX = -Infinity;
      for (let i = 0; i < vw; i++) {
        const xVal = trenchPos.getX(bestRow * vw + i);
        if (xVal < minX) minX = xVal;
        if (xVal > maxX) maxX = xVal;
      }
      return maxX - minX;
    };
    const widthAtWaist = getRowWidth(1.05);
    const widthAtHips = getRowWidth(0.90);
    const widthAtHem = getRowWidth(0.48);

    // Hem must be strictly wider than hips, which must be strictly wider than waist
    expect(widthAtHem).toBeGreaterThan(widthAtHips);
    expect(widthAtHips).toBeGreaterThan(widthAtWaist);

    // 7. Depth profile does not balloon into an oversized sphere
    expect(box.max.z - box.min.z).toBeLessThan(0.38);
  });

  test('Category-smart parametric router retires static GLBs across all slots and preserves distinct clothing archetypes', () => {
    const { resolveGarmentTemplate, resolveGarmentArchetype, getTemplateGlbUrl } = require('@/lib/garmentTemplatesCatalog');

    // All clothing, footwear, headwear, and accessories bypass static GLB templates (`null` -> parametric builders)
    expect(resolveGarmentTemplate({ rawSlot: 'shoes', garmentText: 'White Block Heel Ankle Boots' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'shoes', garmentText: 'Brown Chelsea Boots' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'watch', garmentText: 'שעון יד עור חום' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'belt', garmentText: 'Classic Leather Belt' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'glasses', garmentText: 'Aviator Sunglasses' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'bag', garmentText: 'Leather Crossbody Bag' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'necktie', garmentText: 'Silk Necktie' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'headwear', garmentText: 'Wool Fedora Hat' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'bottom', garmentText: 'Mini Skirt Straight Cut' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'bottom', garmentText: 'Pleated A-Line Midi Skirt' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'dress', garmentText: 'Pencil Maxi Dress' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'top', garmentText: 'חולצת קורסט קטיפה בורדו' })).toBeNull();
    expect(resolveGarmentTemplate({ rawSlot: 'outerwear', garmentText: 'Charcoal Suit Blazer' })).toBeNull();

    // Metadata archetype classifier still identifies fine subtypes accurately
    expect(resolveGarmentArchetype({ rawSlot: 'top', garmentText: 'Light Grey Suit Vest Waistcoat' })).toBe('vest');
    expect(resolveGarmentArchetype({ rawSlot: 'top', garmentText: 'Cotton Ribbed Tank Top' })).toBe('tank');
    expect(resolveGarmentArchetype({ rawSlot: 'top', garmentText: 'Athletic Singlet' })).toBe('singlet');
    expect(resolveGarmentArchetype({ rawSlot: 'top', garmentText: 'Silk Strapless Bustier Top' })).toBe('bustier');
    expect(resolveGarmentArchetype({ rawSlot: 'outerwear', garmentText: 'Charcoal Suit Blazer' })).toBe('jacket_blazer');
    expect(resolveGarmentArchetype({ rawSlot: 'outerwear', garmentText: 'Belted Cream Trench Coat' })).toBe('trench_coat');

    expect(getTemplateGlbUrl('vest', true)).toBeNull();
    expect(getTemplateGlbUrl('skirt_pencil', false)).toBeNull();
  });

  test('Suit blazers and untucked T-shirts resolve proper anatomical hem lengths, and multi-item per-ID layer toggling works cleanly', () => {
    const { resolveShellFit } = require('@/lib/anatomicalGarmentGeometry');

    // Charcoal suit blazer with portrait cutout aspect (0.83) stays at tailored hip length (~0.89m), NOT knee-length coat (0.52m)
    const blazerFit = resolveShellFit({
      rawSlot: 'outerwear',
      garmentText: 'בלייזר חליפה מחויט פחם charcoal suit blazer',
      isMale: true,
      aspect: 0.83,
    });
    expect(blazerFit.yBottom).toBeCloseTo(0.89, 2);

    // Untucked crew-neck T-shirt stops cleanly at hip-bone (~0.96m M / ~0.92m F), NOT mid-thigh
    const untuckedTeeMale = resolveShellFit({
      rawSlot: 'top',
      garmentText: 'black crew neck cotton t-shirt',
      isMale: true,
      hasBottom: false,
    });
    expect(untuckedTeeMale.yBottom).toBeCloseTo(0.96, 2);

    // Verify Photo Fit / 3D Tailored switcher is removed and test multi-item per-ID layer toggling
    const multiTopItems = {
      inner_top: {
        id: 'top-base-1',
        name: 'White Crew T-Shirt',
        url: '/assets/onboarding/m_tshirt_crew_white.png',
        category: 'top',
      },
      overshirt: {
        id: 'top-over-2',
        name: 'Navy Oxford Overshirt',
        url: '/assets/onboarding/m_shirt_oxford_blue.png',
        category: 'top',
      },
      shoes: {
        id: 'm_boots_chelsea_brown',
        name: 'Brown Chelsea Boots',
        url: '/assets/onboarding/m_boots_chelsea_brown.png',
        category: 'shoes',
      },
    };

    render(
      <DressingRoom3D
        open={true}
        onOpenChange={jest.fn()}
        outfitItems={multiTopItems}
        measurements={sampleMeasurements}
        sex="male"
      />
    );

    expect(screen.queryByTestId('toggle-mesh-mode-btn')).not.toBeInTheDocument();

    // Onboarding shoe uses full _cutout.png in 3D rack/mesh
    const bootImg = screen.getByAltText('Brown Chelsea Boots');
    expect(bootImg.getAttribute('src')).toBe('/assets/onboarding/m_boots_chelsea_brown_cutout.png');

    // Toggling one top hides only that top ID while keeping the second top visible
    const hideBtns = screen.getAllByTitle('Hide item');
    expect(hideBtns.length).toBe(3);
    fireEvent.click(hideBtns[0]);
    expect(screen.getAllByTitle('Hide item').length).toBe(2);
    expect(screen.getAllByTitle('Show item').length).toBe(1);
  });

  test('Parametric top & blazer geometries are bilateral and wrist-trimmed, template GLBs are deleted, and locales include hood & watch keys', () => {
    const fs = require('fs');
    const path = require('path');
    const { createRealisticTopGeometry } = require('@/lib/garmentBuilder3D');

    expect(fs.existsSync(path.resolve(__dirname, '../../../public/models/templates'))).toBe(false);

    const maleVest = createRealisticTopGeometry({ isMale: true, isOuterwear: false, garmentText: 'Grey Suit Vest' });
    expect(maleVest.boundingBox.min.x).toBeLessThan(-0.16);
    expect(maleVest.boundingBox.max.x).toBeGreaterThan(0.16);

    const femaleSinglet = createRealisticTopGeometry({ isMale: false, isOuterwear: false, garmentText: 'Camisole Singlet Top' });
    expect(femaleSinglet.boundingBox.min.x).toBeLessThan(-0.16);
    expect(femaleSinglet.boundingBox.max.x).toBeGreaterThan(0.16);

    const femaleStrapless = createRealisticTopGeometry({ isMale: false, isOuterwear: false, garmentText: 'Strapless Corset Top' });
    expect(femaleStrapless.boundingBox.min.x).toBeLessThan(-0.16);
    expect(femaleStrapless.boundingBox.max.x).toBeGreaterThan(0.16);

    // Long-sleeve blazer stops near wrist cuff (max |x| <= 0.47m)
    const maleBlazer = createRealisticTopGeometry({ isMale: true, isOuterwear: true, hasSleeves: true, sleeveFactor: 1.0, garmentText: 'Charcoal Suit Blazer' });
    expect(maleBlazer.boundingBox.max.x).toBeLessThanOrEqual(0.47);
    expect(maleBlazer.boundingBox.min.x).toBeGreaterThanOrEqual(-0.47);

    // Locale files include hood & watch keys and no longer include removed mesh_tailored/mesh_photo keys
    const heLocale = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../locales/he.json'), 'utf8'));
    const enLocale = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../locales/en.json'), 'utf8'));
    expect(heLocale.dressing_room_3d.mesh_tailored).toBeUndefined();
    expect(heLocale.dressing_room_3d.mesh_photo).toBeUndefined();
    expect(heLocale.dressing_room_3d.hood_on).toBe('כובע חבוש');
    expect(heLocale.dressing_room_3d.hood_off).toBe('כובע מקופל');
    expect(enLocale.dressing_room_3d.hood_on).toBe('Hood On');
    expect(enLocale.dressing_room_3d.hood_off).toBe('Hood Off');
    expect(heLocale.taxonomy.categories.watch).toBe('שעון');
  });

  test('Hooded garments build distinct Hood-Off drape and Hood-On crown geometry with toggle button', () => {
    const {
      isHoodedGarment,
      resolveGarmentTemplate,
      resolveGarmentArchetype,
    } = require('@/lib/garmentTemplatesCatalog');
    const { createRealisticTopGeometry } = require('@/lib/garmentBuilder3D');

    expect(isHoodedGarment({ rawSlot: 'top', garmentText: 'Black Zip-Up Hoodie' })).toBe(true);
    expect(isHoodedGarment({ rawSlot: 'top', garmentText: 'קפוצ׳ון פליז שחור' })).toBe(true);
    expect(isHoodedGarment({ rawSlot: 'outerwear', garmentText: 'Olive Winter Parka Hooded Coat' })).toBe(true);
    expect(isHoodedGarment({ rawSlot: 'top', garmentText: 'Classic Crewneck Sweatshirt' })).toBe(false);

    expect(resolveGarmentTemplate({ rawSlot: 'top', garmentText: 'Black Zip-Up Hoodie', hoodMode: 'off' })).toBeNull();
    expect(resolveGarmentArchetype({ rawSlot: 'top', garmentText: 'Black Zip-Up Hoodie', hoodMode: 'off' })).toBe('hoodie');
    expect(resolveGarmentArchetype({ rawSlot: 'top', garmentText: 'Black Zip-Up Hoodie', hoodMode: 'on' })).toBe('hoodie_hood_on');
    expect(resolveGarmentArchetype({ rawSlot: 'outerwear', garmentText: 'Olive Winter Parka Hooded Coat', hoodMode: 'off' })).toBe('hooded_coat');
    expect(resolveGarmentArchetype({ rawSlot: 'outerwear', garmentText: 'Olive Winter Parka Hooded Coat', hoodMode: 'on' })).toBe('hooded_coat_hood_on');
    expect(resolveGarmentArchetype({ rawSlot: 'top', garmentText: 'Classic Crewneck Sweatshirt', hoodMode: 'on' })).toBe('top_longsleeve');

    for (const isMale of [true, false]) {
      for (const isOuterwear of [false, true]) {
        const offGeo = createRealisticTopGeometry({ isMale, isOuterwear, hasSleeves: true, sleeveFactor: 1.0, isHooded: true, hoodMode: 'off', garmentText: 'Hoodie' });
        const onGeo = createRealisticTopGeometry({ isMale, isOuterwear, hasSleeves: true, sleeveFactor: 1.0, isHooded: true, hoodMode: 'on', garmentText: 'Hoodie' });
        expect(offGeo.boundingBox.min.z).toBeLessThan(-0.11);
        expect(onGeo.boundingBox.max.y).toBeGreaterThan(offGeo.boundingBox.max.y + 0.18);
      }
    }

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

  test('Hood toggle button stays hidden when no hooded garment is active', () => {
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

  test('Regression: baseball caps, bandanas, belts, pants, tees, and pull-on boots classify without substring or caption collisions', () => {
    const { normalizeGarmentRole, resolveGarmentSlot } = require('@/lib/garmentClassifier');

    // Baseball cap must NOT match French "bas" -> bottom, and headwear override must succeed
    expect(normalizeGarmentRole('Accessories', 'Accessories', 'Black Embroidered Baseball Cap')).toBe('headwear');
    expect(normalizeGarmentRole('bottom', 'Accessories', 'Black Embroidered Baseball Cap')).toBe('headwear');
    expect(
      resolveGarmentSlot({
        category: 'Accessories',
        sub_category: 'Headwear',
        item_type: 'Baseball Cap',
        title: 'Black Embroidered Baseball Cap',
        caption: 'This black baseball cap offers a classic, casual look.',
      })
    ).toBe('headwear');

    // Hebrew belt with "דקורטיבית" in caption must NOT match "קורטי" -> top
    expect(
      normalizeGarmentRole('Accessories', 'Accessories', 'חגורת עור חומה כהה עם תפירה דקורטיבית')
    ).toBe('belt');
    expect(
      resolveGarmentSlot({
        category: 'Accessories',
        sub_category: 'חגורה',
        item_type: 'חגורת עור קלאסית',
        title: 'חגורת עור חומה כהה',
        caption: 'כוללת תפירה דקורטיבית עדינה',
      })
    ).toBe('belt');

    // Styling suggestions or print text in captions must never override explicit apparel slots
    expect(
      resolveGarmentSlot({
        category: 'Bottom',
        sub_category: 'מכנסיים',
        title: 'מכנסי דנים לבנים קלאסיים',
        caption: "קל לשילוב עם חולצות טי או ז'קטים מחויטים",
      })
    ).toBe('bottom');
    expect(
      resolveGarmentSlot({
        category: 'Top',
        sub_category: 'Shirt',
        title: 'Grey Graphic T-shirt',
        caption: "Features 'ORIGINAL JEANS' graphic print; easily paired with a jacket.",
      })
    ).toBe('top');
    expect(
      resolveGarmentSlot({
        category: 'Accessories',
        sub_category: 'Headwear',
        item_type: 'Bandana',
        title: 'Black Paisley Bandana',
        caption: 'Can be worn as a head covering, necktie, wristband, or on a bag.',
      })
    ).toBe('headwear');

    // Pull-on boots must never match French "pull" -> top; fallback caption-only items still work
    expect(normalizeGarmentRole('item_0', 'Footwear', 'Sturdy Black Leather Australian Pull-On Boots')).toBe('shoes');
    expect(resolveGarmentSlot({ category: 'Accessories', caption: 'Italian Leather Waist Belt' })).toBe('belt');
  });

  test('washed navy jeans preserve washed thigh/knee pattern on back while removing center fly & rivets', () => {
    const { resolveGarmentMetadataText, resolveBackSynthesisProfile } = require('@/lib/garmentClassifier');
    const { detectSmoothWashPattern, synthesizeWashedBackData } = require('@/lib/fabricPixelSynth');

    // Pattern, color, and material attributes flow into metadata text & back synth profile
    const jeansMeta = resolveGarmentMetadataText({
      title: "ג'ינס אינדיגו כהה בגזרה ישרה",
      material: 'Denim',
      pattern: 'Washed',
      color: 'Navy Blue',
    });
    expect(jeansMeta).toContain('washed');
    expect(jeansMeta).toContain('denim');
    expect(jeansMeta).toContain('navy blue');

    const jeansProf = resolveBackSynthesisProfile({
      garmentText: jeansMeta,
      rawSlot: 'bottom',
      patternLabel: 'Washed',
    });
    expect(jeansProf.mode).toBe('wash_bottom');
    expect(jeansProf.preserveSurface).toBe(true);

    const blazerProf = resolveBackSynthesisProfile({
      garmentText: "ז'קט חליפה באפור פחם כהה tweed textured",
      rawSlot: 'outerwear',
      patternLabel: 'Textured',
    });
    expect(blazerProf.mode).toBe('auto');
    expect(blazerProf.preserveSurface).toBe(false);

    // Charcoal blazer in A-pose with medium-gray sleeves, dark shadow body, V-lapels, buttons & pockets
    // must keep back torso & sleeves consistent charcoal gray (never turning black) while stripping front details
    const bw = 120;
    const bh = 120;
    const bPx = new Uint8ClampedArray(bw * bh * 4);
    for (let y = 10; y < 110; y++) {
      // Top [10..42]: joined shoulders + sleeves [6..113]; below y=42: separate left sleeve [6..26], torso [32..87], right sleeve [93..113]
      const runs = y <= 42
        ? [[6, 113]]
        : [[6, 26], [32, 87], [93, 113]];
      for (const [rx0, rx1] of runs) {
        for (let x = rx0; x <= rx1; x++) {
          const o = (y * bw + x) * 4;
          const isSleeve = x < 30 || x > 89;
          let r = isSleeve ? 68 : 42;
          let g = isSleeve ? 70 : 44;
          let b = isSleeve ? 74 : 48;
          if (y < 62 && Math.abs(x - 60) < Math.round((62 - y) * 0.25)) {
            r = 16; g = 17; b = 20; // dark V-neck cavity & lapel shadow biasing inner median dark
          }
          if ((y >= 58 && y <= 63) && Math.abs(x - 60) <= 3) {
            r = 10; g = 10; b = 12; // front button
          }
          if (y >= 78 && y <= 84 && ((x >= 38 && x <= 50) || (x >= 70 && x <= 82))) {
            r = 22; g = 23; b = 26; // hip pocket flaps
          }
          bPx[o] = r; bPx[o + 1] = g; bPx[o + 2] = b; bPx[o + 3] = 255;
        }
      }
    }
    const { synthesizeBackFabricCanvas } = require('@/lib/fabricPixelSynth');
    const makeCanvasMock = (buf, w, h) => {
      const store = new Uint8ClampedArray(buf);
      return {
        width: w,
        height: h,
        getContext: () => ({
          drawImage: () => {},
          getImageData: () => ({ data: store }),
          putImageData: (img) => store.set(img.data),
          _store: store,
        }),
      };
    };
    const origCreate = document.createElement.bind(document);
    let outBuf = null;
    document.createElement = (tag) => {
      if (tag === 'canvas') {
        const store = new Uint8ClampedArray(bPx);
        outBuf = store;
        return {
          width: bw,
          height: bh,
          getContext: () => ({
            drawImage: () => {},
            getImageData: () => ({ data: store }),
            putImageData: (img) => store.set(img.data),
          }),
        };
      }
      return origCreate(tag);
    };
    const frontMock = makeCanvasMock(bPx, bw, bh);
    try {
      synthesizeBackFabricCanvas(frontMock, '#44464a', blazerProf);
    } finally {
      document.createElement = origCreate;
    }

    // Lapel (x=54,y=36), button (x=60,y=60), and hip pocket (x=44,y=80) must converge to clean charcoal cloth
    const lapelO = (36 * bw + 54) * 4;
    const buttonO = (60 * bw + 60) * 4;
    const pocketO = (80 * bw + 44) * 4;
    const cleanO = (50 * bw + 44) * 4;
    const sleeveO = (65 * bw + 16) * 4;
    expect(Math.abs(outBuf[lapelO] - outBuf[cleanO])).toBeLessThan(12);
    expect(Math.abs(outBuf[buttonO] - outBuf[cleanO])).toBeLessThan(12);
    expect(Math.abs(outBuf[pocketO] - outBuf[cleanO])).toBeLessThan(12);
    // Sleeve preserves authentic front gray [68,70,74] and back torso stays matched charcoal gray (not black < 35)
    expect(outBuf[sleeveO]).toBe(68);
    expect(outBuf[cleanO]).toBeGreaterThanOrEqual(52);

    // 1px opaque bright white studio border rim along dark cuff is peeled while genuine 5px white stripe survives
    const { healCutoutDetailNotches } = require('@/lib/fabricPixelSynth');
    const hw = 40;
    const hh = 40;
    const hRgba = new Uint8ClampedArray(hw * hh * 4);
    for (let y = 6; y <= 30; y++) {
      for (let x = 6; x <= 34; x++) {
        const o = (y * hw + x) * 4;
        hRgba[o] = 36; hRgba[o + 1] = 38; hRgba[o + 2] = 42; hRgba[o + 3] = 255;
      }
    }
    // 1px bright white studio halo at bottom cuff row y=30
    for (let x = 6; x <= 34; x++) {
      const o = (30 * hw + x) * 4;
      hRgba[o] = 240; hRgba[o + 1] = 240; hRgba[o + 2] = 240; hRgba[o + 3] = 235;
    }
    // 5px genuine white design stripe inside top shoulder y=6..10
    for (let y = 6; y <= 10; y++) {
      for (let x = 14; x <= 26; x++) {
        const o = (y * hw + x) * 4;
        hRgba[o] = 245; hRgba[o + 1] = 245; hRgba[o + 2] = 245; hRgba[o + 3] = 255;
      }
    }
    healCutoutDetailNotches(hRgba, hw, hh);
    expect(hRgba[(30 * hw + 20) * 4 + 3]).toBe(0); // 1px white cuff studio rim peeled
    expect(hRgba[(6 * hw + 20) * 4 + 3]).toBe(255); // genuine 5px white stripe preserved

    // Post-crop stripOpaqueBrightStudioHalos peels 2px opaque bright rims AND heals 2px horizontal cuff/slit hairlines
    const { stripOpaqueBrightStudioHalos } = require('@/lib/fabricPixelSynth');
    const sw = 60;
    const sh = 60;
    const sRgba = new Uint8ClampedArray(sw * sh * 4);
    for (let y = 6; y <= 52; y++) {
      for (let x = 6; x <= 54; x++) {
        const o = (y * sw + x) * 4;
        sRgba[o] = 36; sRgba[o + 1] = 38; sRgba[o + 2] = 42; sRgba[o + 3] = 255;
      }
    }
    // 2px opaque bright white studio border on bottom sleeve cuff y=51..52
    for (let y = 51; y <= 52; y++) {
      for (let x = 6; x <= 54; x++) {
        const o = (y * sw + x) * 4;
        sRgba[o] = 232; sRgba[o + 1] = 232; sRgba[o + 2] = 232; sRgba[o + 3] = 255;
      }
    }
    // 2px enclosed horizontal white hairline on right sleeve wing (x=42..52, y=42..43)
    for (let y = 42; y <= 43; y++) {
      for (let x = 42; x <= 52; x++) {
        const o = (y * sw + x) * 4;
        sRgba[o] = 235; sRgba[o + 1] = 235; sRgba[o + 2] = 235; sRgba[o + 3] = 255;
      }
    }
    // 2px enclosed vertical white slit hairline (x=18..19, y=20..45)
    for (let y = 20; y <= 45; y++) {
      for (let x = 18; x <= 19; x++) {
        const o = (y * sw + x) * 4;
        sRgba[o] = 228; sRgba[o + 1] = 228; sRgba[o + 2] = 228; sRgba[o + 3] = 255;
      }
    }
    // 5px genuine white design stripe on top shoulder (y=8..12, x=44..52)
    for (let y = 8; y <= 12; y++) {
      for (let x = 44; x <= 52; x++) {
        const o = (y * sw + x) * 4;
        sRgba[o] = 245; sRgba[o + 1] = 245; sRgba[o + 2] = 245; sRgba[o + 3] = 255;
      }
    }
    stripOpaqueBrightStudioHalos(sRgba, sw, sh);
    expect(sRgba[(52 * sw + 30) * 4 + 3]).toBe(0); // outer 2px opaque rim peeled
    expect(sRgba[(42 * sw + 47) * 4]).toBeLessThan(70); // horizontal cuff hairline healed to dark charcoal
    expect(sRgba[(30 * sw + 18) * 4]).toBeLessThan(70); // vertical slit hairline healed to dark charcoal
    expect(sRgba[(10 * sw + 48) * 4]).toBeGreaterThan(220); // genuine 5px white design stripe untouched

    // Build synthetic 120x160 washed navy jeans cutout RGBA buffer
    const w = 120;
    const h = 160;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 10; y < 150; y++) {
      const f = (y - 10) / 140;
      const runs = f < 0.35
        ? [[22, 97]]
        : [[22, 52], [67, 97]];
      for (const [x0, x1] of runs) {
        for (let x = x0; x <= x1; x++) {
          const o = (y * w + x) * 4;
          let r = 16, g = 24, b = 38; // dark indigo base
          if (f >= 0.28 && f <= 0.84) {
            // Stonewashed thigh & knee fade centered on each leg
            const uLeg = f < 0.35
              ? (x < 60 ? (x - 22) / 34 : (x - 63) / 34)
              : (x - x0) / Math.max(1, x1 - x0);
            const thighBump = Math.exp(-Math.pow((uLeg - 0.5) / 0.26, 2)) * Math.sin(((f - 0.25) / 0.62) * Math.PI);
            const kFade = Math.max(0, thighBump);
            r = Math.round(16 + kFade * 26);
            g = Math.round(24 + kFade * 40);
            b = Math.round(38 + kFade * 58);
          }
          data[o] = r;
          data[o + 1] = g;
          data[o + 2] = b;
          data[o + 3] = 255;
        }
      }
    }

    // Add front silver button + dark zipper fly in upper pelvis [x=56..63, y=12..54]
    for (let y = 14; y <= 52; y++) {
      for (let x = 58; x <= 61; x++) {
        const o = (y * w + x) * 4;
        const isButton = y >= 14 && y <= 19;
        data[o] = isButton ? 205 : 8;
        data[o + 1] = isButton ? 200 : 10;
        data[o + 2] = isButton ? 185 : 15;
      }
    }
    // Add bright copper pocket rivet on front hip [x=30, y=24]
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const o = ((24 + dy) * w + (30 + dx)) * 4;
        data[o] = 225;
        data[o + 1] = 175;
        data[o + 2] = 120;
      }
    }

    expect(detectSmoothWashPattern(data, w, h)).toBe(true);
    synthesizeWashedBackData(data, w, h, 'bottom');

    // 1. Silver front button (y=16, x=60) and fly (y=36, x=60) must be replaced with dark indigo denim
    const btnO = (16 * w + 60) * 4;
    expect(data[btnO]).toBeLessThan(65);
    expect(data[btnO + 2]).toBeLessThan(85);

    // 2. Pocket copper rivet (y=24, x=30) must be suppressed to dark indigo
    const rivetO = (24 * w + 30) * 4;
    expect(data[rivetO]).toBeLessThan(65);

    // 3. Washed thigh highlight (left leg center x=37, y=90 vs dark outer edge x=24, y=90) MUST be preserved!
    const washedCenterO = (90 * w + 37) * 4;
    const darkEdgeO = (90 * w + 24) * 4;
    expect(data[washedCenterO + 2] - data[darkEdgeO + 2]).toBeGreaterThan(28);
    expect(data[washedCenterO] - data[darkEdgeO]).toBeGreaterThan(12);
  });
});
