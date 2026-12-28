import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import DynamicAvatar, {
  computeMorphInfluences,
  resolveHairProperties,
  getDefaultAvatarHair,
  getFullAvatarAnatomy,
} from '@/components/DynamicAvatar';
import {
  classifyHeadwear2D,
  analyzeHeadwearContour,
  fitHeadwearForAvatar2D,
} from '@/lib/closetGarmentFitter';
import { FittedHeadwearOverlay } from '@/components/AvatarViewer2D';
import { useProfileForm } from '@/components/profile/useProfileForm';
import { renderHook, act } from '@testing-library/react';
import AvatarViewer from '@/components/AvatarViewer2D';
import OutfitPiecePreview from '@/components/OutfitPiecePreview';
import OutfitAvatarViewer from '@/components/OutfitAvatarViewer';

// Mock react-i18next
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, options) => (options && options.defaultValue) || key,
    i18n: { changeLanguage: () => new Promise(() => {}) },
  }),
}));

// Mock auth hook
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    user: null,
    loading: false,
  }),
}));

// Mock framer-motion
jest.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }) => <div {...props}>{children}</div>,
  },
}));

// Mock Three.js & @react-three/fiber for JSDOM unit testing
jest.mock('@react-three/fiber', () => ({
  Canvas: ({ children }) => <div data-testid="mock-webgl-canvas">{children}</div>,
  useFrame: jest.fn(),
  useThree: () => ({
    gl: {
      setSize: jest.fn(),
      setClearColor: jest.fn(),
      clear: jest.fn(),
      render: jest.fn(),
      domElement: { toDataURL: () => 'data:image/png;base64,mock' },
    },
    scene: {},
    camera: {
      isOrthographicCamera: true,
      position: { set: jest.fn() },
      lookAt: jest.fn(),
      updateProjectionMatrix: jest.fn(),
    },
  }),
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
                name: 'skin_mat',
                color: { copy: jest.fn(), set: jest.fn() },
                clone: () => ({
                  name: 'skin_mat',
                  color: { copy: jest.fn(), set: jest.fn() },
                }),
              },
              morphTargetDictionary: { tall: 0 },
              morphTargetInfluences: [0],
            });
          },
        }),
      },
    }),
    {
      preload: jest.fn(),
    }
  ),
}));

describe('DynamicAvatar & AvatarViewer old avatar removal', () => {
  test('DynamicAvatar mounts and renders 3D avatar container', () => {
    const { container } = render(
      <DynamicAvatar
        height={175}
        shoulders={42}
        chest={92}
        waist={74}
        hip={98}
        gender="female"
        interactive={true}
      />
    );

    const avatarRoot = screen.getByTestId('dynamic-3d-avatar');
    expect(avatarRoot).toBeInTheDocument();
    expect(avatarRoot).toHaveAttribute('data-gender', 'female');

    // Verify the old 2D SVG silhouette paths (bodyPath, armPath, headPath) are completely gone
    const svgPaths = container.querySelectorAll('svg path');
    svgPaths.forEach((path) => {
      const d = path.getAttribute('d') || '';
      expect(d).not.toContain('M 100,');
    });
  });

  test('Modifying properties rerenders smoothly without old avatar flicker or regression', () => {
    const { rerender, container } = render(
      <DynamicAvatar
        height={165}
        waist={68}
        chest={86}
        gender="female"
        interactive={true}
      />
    );

    // Modify height and waist (simulating user dragging sliders)
    rerender(
      <DynamicAvatar
        height={180}
        waist={80}
        chest={98}
        gender="female"
        interactive={true}
      />
    );

    const avatarRoot = screen.getByTestId('dynamic-3d-avatar');
    expect(avatarRoot).toBeInTheDocument();

    // Verify no old mannequin SVG group exists
    const oldMannequinGroup = container.querySelector('g[stroke="rgba(15, 23, 42, 0.18)"]');
    expect(oldMannequinGroup).toBeNull();
  });

  test('AvatarViewer accepts interactive prop and passes through cleanly', async () => {
    render(
      <AvatarViewer
        measurements={{ height: 170, waist: 72, chest: 90, shoulders: 40 }}
        sex="male"
        interactive={true}
      />
    );

    const avatarRoot = await screen.findByTestId('dynamic-3d-avatar');
    expect(avatarRoot).toBeInTheDocument();
    expect(avatarRoot).toHaveAttribute('data-gender', 'male');
  });

  test('AvatarViewer always renders DynamicAvatar unless useBodyPhoto=true is explicitly set', () => {
    const { rerender } = render(
      <AvatarViewer
        measurements={{ height: 170, waist: 72, chest: 90, shoulders: 40 }}
        sex="male"
        bodyPhotoUrl="https://example.com/my-body-photo.jpg"
      />
    );

    expect(screen.getByTestId('dynamic-3d-avatar')).toBeInTheDocument();
    expect(screen.queryByAltText('Full-body photo')).toBeNull();

    rerender(
      <AvatarViewer
        measurements={{ height: 170, waist: 72, chest: 90, shoulders: 40 }}
        sex="male"
        bodyPhotoUrl="https://example.com/my-body-photo.jpg"
        useBodyPhoto={true}
      />
    );

    expect(screen.getByAltText('Full-body photo')).toBeInTheDocument();
  });

  test('DynamicAvatar interactive mode enables touch-zone pointer events for 360 drag and rotate', () => {
    const origWebGL = window.WebGLRenderingContext;
    const origPointerEvent = window.PointerEvent;
    window.WebGLRenderingContext = function () {};
    window.PointerEvent = window.MouseEvent;
    try {
      render(
        <DynamicAvatar
          height={170}
          waist={72}
          gender="female"
          interactive={true}
        />
      );

      const touchZone = screen.getByTestId('interactive-avatar-touch-zone');
      expect(touchZone).toBeInTheDocument();
      expect(touchZone.className).toContain('pointer-events-auto');
      expect(touchZone.className).toContain('cursor-grab');

      // Simulate drag gesture
      fireEvent.pointerDown(touchZone, { clientX: 100, pointerId: 1 });
      fireEvent.pointerMove(touchZone, { clientX: 150, pointerId: 1 });
      fireEvent.pointerUp(touchZone, { pointerId: 1 });

      // Reset rotation button appears when rotated
      const resetBtn = screen.getByTestId('reset-avatar-rotation-btn');
      expect(resetBtn).toBeInTheDocument();

      // Clicking reset rotation clears rotation and hides button
      fireEvent.click(resetBtn);
      expect(screen.queryByTestId('reset-avatar-rotation-btn')).toBeNull();
    } finally {
      if (origWebGL === undefined) delete window.WebGLRenderingContext;
      else window.WebGLRenderingContext = origWebGL;
      if (origPointerEvent === undefined) delete window.PointerEvent;
      else window.PointerEvent = origPointerEvent;
    }
  });

  test('computeMorphInfluences accurately calculates morph weights', () => {
    const morphs = computeMorphInfluences({
      height: 190,
      shoulders: 48,
      chest: 108,
      waist: 90,
      hip: 104,
      armLength: 70,
      inseam: 88,
      isMale: true,
    });

    expect(morphs.tall).toBeGreaterThan(0);
    expect(morphs.short).toBe(0);
    expect(morphs.shoulders_wide).toBeGreaterThan(0);
  });

  test('resolveHairProperties & computeMorphInfluences map hair length, type, style, and color', () => {
    const blondeLongWavy = resolveHairProperties(
      { length: 'long', type: 'wavy', color: 'Golden Blonde', style: 'Layered Waves' },
      false
    );
    expect(blondeLongWavy.color).toBe('#D4AF6A');
    expect(blondeLongWavy.morphs.hair_long).toBe(1);
    expect(blondeLongWavy.morphs.hair_wavy).toBe(1);
    expect(blondeLongWavy.morphs.hair_volume).toBeGreaterThan(0.8);

    const blackShortCurlyBun = resolveHairProperties(
      { length: 'short', type: 'curly', color: 'Jet Black', style: 'High Bun Updo' },
      false
    );
    expect(blackShortCurlyBun.color).toBe('#110E0D');
    expect(blackShortCurlyBun.morphs.hair_curly).toBe(1);
    expect(blackShortCurlyBun.morphs.hair_updo).toBe(1);
    expect(blackShortCurlyBun.morphs.hair_long).toBe(0);
    expect(blackShortCurlyBun.styleAddon).toBe('bun');
    expect(blackShortCurlyBun.lengthBucket).toBe('short');

    const blondeLongPonytail = resolveHairProperties(
      { length: 'long', type: 'straight', color: 'Blonde', style: 'Ponytail' },
      false
    );
    expect(blondeLongPonytail.color).toBe('#D4AF6A');
    expect(blondeLongPonytail.morphs.hair_updo).toBe(1);
    expect(blondeLongPonytail.styleAddon).toBe('ponytail');
    expect(blondeLongPonytail.lengthBucket).toBe('long');
    expect(blondeLongPonytail.textureType).toBe('straight');

    expect(
      resolveHairProperties({ length: 'long', style: 'קוקו' }, false).styleAddon
    ).toBe('ponytail');
    expect(
      resolveHairProperties({ length: 'long', style: 'Braid' }, false).styleAddon
    ).toBe('braid');
    expect(
      resolveHairProperties({ length: 'long', style: 'Long Surfer' }, true).styleAddon
    ).toBe('long_back');

    const maleBuzzCoily = computeMorphInfluences({
      height: 180,
      isMale: true,
      hair: { length: 'short', type: 'coily', color: '#222222', style: 'Buzz Fade' },
    });
    expect(maleBuzzCoily.hair_short).toBeGreaterThanOrEqual(1);
    expect(maleBuzzCoily.hair_coily).toBe(1);
  });

  test('useProfileForm defaults Hair & Grooming properties to the avatar default characteristics', () => {
    const { result } = renderHook(() => useProfileForm({ sex: 'female' }));
    expect(result.current.form.hair).toEqual({
      length: 'medium',
      type: 'straight',
      color: 'Brunette',
      style: 'Karre',
    });

    const femaleResolved = resolveHairProperties(result.current.form.hair, false);
    expect(femaleResolved.color).toBe('#3B2316');
    expect(Object.values(femaleResolved.morphs).every((v) => v === 0)).toBe(true);

    // Switching gender to male updates default hair automatically
    act(() => {
      result.current.setField('sex', 'male');
    });
    expect(result.current.form.hair).toEqual(getDefaultAvatarHair('male'));

    const maleResolved = resolveHairProperties(result.current.form.hair, true);
    expect(maleResolved.color).toBe('#181412');
    expect(Object.values(maleResolved.morphs).every((v) => v === 0)).toBe(true);
  });

  test('DynamicAvatar in non-interactive mode never renders old 2D SVG silhouette mannequin paths', () => {
    const { container } = render(
      <DynamicAvatar
        height={170}
        gender="male"
        interactive={false}
      />
    );

    // Verify no SVG paths with activeSkinColor or bodyPath exist
    const svgPaths = container.querySelectorAll('svg path');
    expect(svgPaths.length).toBe(0);

    const mannequinGroups = container.querySelectorAll('g[fill]');
    expect(mannequinGroups.length).toBe(0);

    // Verify only a single avatar <img> element is rendered (never stacking default + custom avatar)
    const avatarImgs = container.querySelectorAll('img');
    expect(avatarImgs.length).toBe(1);
  });

  test('OutfitPiecePreview renders canonical DynamicAvatar and layered pieces with zero legacy 2D SVG mannequin paths', async () => {
    const mockOutfitItems = {
      top_0: {
        id: 'item-top-1',
        name: 'Classic White Shirt',
        role: 'top',
        clean_image_url: 'https://example.com/top.png',
      },
      bottom_1: {
        id: 'item-bottom-1',
        name: 'Dark Chinos',
        role: 'bottom',
        clean_image_url: 'https://example.com/bottom.png',
      },
      shoes_2: {
        id: 'item-shoes-1',
        name: 'Leather Loafers',
        role: 'shoes',
        clean_image_url: 'https://example.com/shoes.png',
      },
    };

    const { container } = render(
      <OutfitPiecePreview outfitItems={mockOutfitItems} />
    );

    const root = screen.getByTestId('outfit-piece-preview');
    expect(root).toBeInTheDocument();

    // Verify 3 piece images and canonical DynamicAvatar base are rendered with zero legacy SVG mannequin paths
    const avatarRoot = await screen.findByTestId('dynamic-3d-avatar');
    const images = container.querySelectorAll('img');
    expect(images.length).toBeGreaterThanOrEqual(3);
    expect(avatarRoot).toBeInTheDocument();
    expect(container.querySelectorAll('svg path').length).toBe(0);
  });

  test('OutfitAvatarViewer uses OutfitPiecePreview backed by DynamicAvatar when interactive is false', () => {
    const mockOutfitItems = {
      top_0: {
        id: 'top-1',
        role: 'top',
        clean_image_url: 'https://example.com/top.png',
      },
    };

    const { container } = render(
      <OutfitAvatarViewer
        outfitItemsMap={mockOutfitItems}
        interactive={false}
      />
    );

    expect(screen.getByTestId('outfit-piece-preview')).toBeInTheDocument();
    expect(container.querySelector('[data-testid="dynamic-3d-avatar"]')).toBeInTheDocument();
    expect(container.querySelectorAll('svg path').length).toBe(0);
  });

  test('2D headwear fitter proportionally sizes caps to avatar skull, straightens tilt, and foreshortens overhead visors above eyes', () => {
    expect(classifyHeadwear2D({ title: 'Black BE THERE Baseball Cap', sub_category: 'caps' })).toBe('baseball_cap');
    expect(classifyHeadwear2D({ title: 'Straw Panama Fedora Hat' })).toBe('fedora');
    expect(classifyHeadwear2D({ title: 'Knit Winter Beanie' })).toBe('beanie');
    expect(classifyHeadwear2D({ title: 'French Wool Beret' })).toBe('beret');
    expect(
      classifyHeadwear2D({
        title: 'כובע טיולים עם שרוך הידוק',
        sub_category: 'Headwear',
        caption: 'כובע שטח דו-גווני עם כיסוי עורף להגנה מקסימלית מהשמש.',
      })
    ).toBe('legionnaire');

    // Synthetic overhead baseball cap contour tilted +12 deg with downward visor bill
    const w = 100;
    const h = 116;
    const alpha = new Uint8ClampedArray(w * h);
    for (let y = 6; y < h - 4; y++) {
      const f = (y - 6) / (h - 10);
      const tiltShift = (f - 0.5) * 18; // ~12 deg roll tilt
      const halfSpan = f < 0.56
        ? 40 * Math.sin(Math.min(1, f / 0.45) * Math.PI * 0.55 + 0.35)
        : 38 * Math.max(0.18, 1 - ((f - 0.56) / 0.44) * 0.72);
      const cx = 50 + tiltShift;
      const x0 = Math.max(0, Math.round(cx - halfSpan));
      const x1 = Math.min(w - 1, Math.round(cx + halfSpan));
      for (let x = x0; x <= x1; x++) {
        alpha[y * w + x] = 255;
      }
    }
    const analysis = analyzeHeadwearContour(alpha, w, h, 'baseball_cap');
    expect(analysis.isSegmented).toBe(true);
    expect(Math.abs(analysis.rollDeg)).toBeGreaterThan(6);
    expect(analysis.hasDownwardVisor).toBe(true);
    expect(analysis.seamRatio).toBeGreaterThan(0.42);
    expect(analysis.seamRatio).toBeLessThan(0.70);

    // Proportional box over male avatar anatomy (178cm): width <= 21% (skull-fitted), bottom above eyes (~15.33%)
    const maleAnatomy = getFullAvatarAnatomy({ height: 178, gender: 'male' });
    const fitted = fitHeadwearForAvatar2D({ title: 'Black Baseball Cap', url: 'https://example.com/cap.png' }, null, maleAnatomy);
    expect(parseFloat(fitted.box.widthPct)).toBeLessThan(21);
    expect(parseFloat(fitted.box.widthPct)).toBeGreaterThan(15);
    const botPct = parseFloat(fitted.box.topPct) + parseFloat(fitted.box.heightPct);
    expect(botPct).toBeLessThan(15.0);

    // Rendered OutfitPiecePreview headwear overlay must also stay skull-sized (never 32-34%)
    const { container } = render(
      <OutfitPiecePreview
        gender="male"
        outfitItems={{
          headwear_0: {
            id: 'hw-cap-1',
            name: 'BE THERE Black Cap',
            role: 'headwear',
            clean_image_url: 'https://example.com/be-there-cap.png',
          },
        }}
      />
    );
    const hwEl = container.querySelector('[data-testid="fitted-headwear-overlay"]');
    expect(hwEl).toBeTruthy();
    expect(parseFloat(hwEl.style.width)).toBeLessThan(21);
  });

  it('sizes tall pom-pom earflap beanies to the avatar head width instead of shrinking tiny', () => {
    // Synthetic tall pom-pom beanie (100x210): narrow pom-pom at top, wide dense knit crown in middle,
    // and two thin hanging earflap cords below the cuff.
    const w = 100;
    const h = 210;
    const alpha = new Uint8ClampedArray(w * h);
    // Top pom-pom (y: 4..44, narrow circle ~30px wide)
    for (let y = 4; y < 44; y++) {
      const dy = (y - 24) / 20;
      const half = Math.round(15 * Math.sqrt(Math.max(0, 1 - dy * dy)));
      for (let x = 50 - half; x <= 50 + half; x++) alpha[y * w + x] = 255;
    }
    // Dense knit crown (y: 46..122, wide dome 84..94px wide)
    for (let y = 46; y <= 122; y++) {
      const f = (y - 46) / (122 - 46);
      const half = Math.round(32 + 15 * Math.sin(Math.min(1, f * 1.4) * Math.PI * 0.5));
      for (let x = 50 - half; x <= 50 + half; x++) alpha[y * w + x] = 255;
    }
    // Two thin hanging earflap cords (y: 123..206, 6px wide each on left/right with empty gap between)
    for (let y = 123; y <= 206; y++) {
      for (let x = 14; x <= 20; x++) alpha[y * w + x] = 255;
      for (let x = 79; x <= 85; x++) alpha[y * w + x] = 255;
    }

    const analysis = analyzeHeadwearContour(alpha, w, h, 'beanie');
    expect(analysis.isSegmented).toBe(true);
    expect(analysis.crownTopFrac).toBeGreaterThan(0.18);
    expect(analysis.crownTopFrac).toBeLessThan(0.30);
    expect(analysis.crownBotFrac).toBeGreaterThan(0.52);
    expect(analysis.crownBotFrac).toBeLessThan(0.66);
    expect(analysis.crownWidthFrac).toBeGreaterThan(0.85);

    // Tall pom-pom beanie image (naturalWidth=120, naturalHeight=240) must remain full head width
    // across both male and female anatomies (never shrunk tiny by maxBoxH).
    const maleAnatomy = getFullAvatarAnatomy({ height: 178, gender: 'male' });
    const femaleAnatomy = getFullAvatarAnatomy({ height: 162, gender: 'female' });
    const fakeTallImg = { naturalWidth: 120, naturalHeight: 240, width: 120, height: 240 };

    const maleFit = fitHeadwearForAvatar2D(
      { title: 'Multicolor Patterned Pom Pom Beanie', url: 'https://example.com/pom-beanie.png' },
      fakeTallImg,
      maleAnatomy
    );
    const femaleFit = fitHeadwearForAvatar2D(
      { title: 'Multicolor Patterned Pom Pom Beanie', url: 'https://example.com/pom-beanie.png' },
      fakeTallImg,
      femaleAnatomy
    );

    expect(maleFit.meta.kind).toBe('beanie');
    // Head-proportioned width (~17-21% of 200px SVG width), never tiny (< 13%)
    expect(parseFloat(maleFit.box.widthPct)).toBeGreaterThan(16);
    expect(parseFloat(maleFit.box.widthPct)).toBeLessThan(22);
    expect(parseFloat(femaleFit.box.widthPct)).toBeGreaterThan(15);
    expect(parseFloat(femaleFit.box.widthPct)).toBeLessThan(21);
    // Box height accommodates pom-pom + cords instead of crushing the hat flat
    expect(parseFloat(maleFit.box.heightPct)).toBeGreaterThan(8.5);
  });

  it('isolates fittedHeadwear2DCache by loaded image src when two hats share identical natural dimensions', () => {
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.getContext = function getContextMock() {
      const canvas = this;
      return {
        drawImage(srcObj) {
          canvas.__drawnImgSrc = srcObj?.__drawnImgSrc || srcObj?.src || '';
        },
        getImageData(_x, _y, w, h) {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let i = 3; i < data.length; i += 4) data[i] = 255;
          return { data, width: w, height: h };
        },
        putImageData() {},
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        clearRect() {},
      };
    };
    HTMLCanvasElement.prototype.toDataURL = function toDataURLMock() {
      return `data:image/png;base64,${encodeURIComponent(this.__drawnImgSrc || 'empty')}`;
    };

    try {
      const maleAnatomy = getFullAvatarAnatomy({ height: 178, gender: 'male' });
      const trapperGarment = {
        id: 'hat-trapper-1',
        name: 'Olive Green Trapper Hat',
        title: 'Olive Green Trapper Hat',
        item_type: 'Trapper Hat',
        clean_image_url: 'https://example.com/hat-trapper.png',
      };
      const fakePompomImg = {
        src: 'https://example.com/hat-pompom.png',
        naturalWidth: 768,
        naturalHeight: 1024,
        width: 768,
        height: 1024,
      };
      const fakeTrapperImg = {
        src: 'https://example.com/hat-trapper.png',
        naturalWidth: 768,
        naturalHeight: 1024,
        width: 768,
        height: 1024,
      };

      const staleMixed = fitHeadwearForAvatar2D(trapperGarment, fakePompomImg, maleAnatomy);
      const cleanTrapper = fitHeadwearForAvatar2D(trapperGarment, fakeTrapperImg, maleAnatomy);

      expect(staleMixed.canvas).toBeTruthy();
      expect(cleanTrapper.canvas).toBeTruthy();
      expect(cleanTrapper).not.toBe(staleMixed);
      expect(cleanTrapper.canvas.toDataURL()).toContain('hat-trapper.png');
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      HTMLCanvasElement.prototype.toDataURL = origToDataURL;
    }
  });

  it('never passes stale loadedImg across headwear switches of the same 768x1024 size in FittedHeadwearOverlay', () => {
    const OriginalImage = global.Image;
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    const pendingImages = [];
    const drawnSrcs = [];

    class MockImage {
      constructor() {
        this._src = '';
        this.naturalWidth = 768;
        this.naturalHeight = 1024;
        this.width = 768;
        this.height = 1024;
        this.onload = null;
        this.onerror = null;
      }
      set src(val) {
        this._src = val;
        pendingImages.push(this);
      }
      get src() {
        return this._src;
      }
    }

    HTMLCanvasElement.prototype.getContext = function getContextMock() {
      const canvas = this;
      return {
        drawImage(srcObj) {
          const resolvedSrc = srcObj?.__drawnImgSrc || srcObj?.src || '';
          canvas.__drawnImgSrc = resolvedSrc;
          if (srcObj?.src) drawnSrcs.push(resolvedSrc);
        },
        getImageData(_x, _y, w, h) {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let i = 3; i < data.length; i += 4) data[i] = 255;
          return { data, width: w, height: h };
        },
        putImageData() {},
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        clearRect() {},
      };
    };
    HTMLCanvasElement.prototype.toDataURL = function toDataURLMock() {
      return `data:image/png;base64,${encodeURIComponent(this.__drawnImgSrc || 'empty')}`;
    };
    global.Image = MockImage;

    try {
      const maleAnatomy = getFullAvatarAnatomy({ height: 178, gender: 'male' });
      const pompomHat = {
        id: 'ecf6109b-3246-41db-9d0a-f0c3ceea7146',
        name: 'Multicolor Patterned Pom Pom Beanie',
        title: 'Multicolor Patterned Pom Pom Beanie',
        item_type: 'Beanie',
        clean_image_url: '/static/uploads/items/2026/12/08/6d2882f053754fd491fb492b7def80fa.png',
      };
      const trapperHat = {
        id: '80e03574-584e-4b7d-b955-24761dae3726',
        name: 'Olive Green Trapper Hat',
        title: 'Olive Green Trapper Hat',
        item_type: 'Trapper Hat',
        clean_image_url: '/static/uploads/items/2026/12/07/5e0ac7951c634b278aadfe61b1ed1663.png',
      };

      const { rerender, container } = render(
        <FittedHeadwearOverlay garment={pompomHat} liveAnatomy={maleAnatomy} alt="Headwear" />
      );

      expect(pendingImages).toHaveLength(1);
      act(() => {
        pendingImages[0].onload?.();
      });

      const imgElAfterPom = container.querySelector('[data-testid="fitted-headwear-overlay"] img');
      expect(imgElAfterPom?.getAttribute('src')).toContain('6d2882f053754fd491fb492b7def80fa');

      drawnSrcs.length = 0;
      rerender(<FittedHeadwearOverlay garment={trapperHat} liveAnatomy={maleAnatomy} alt="Headwear" />);

      // Before Hat B finishes loading, Hat A's pixels must NEVER be drawn for Hat B
      expect(drawnSrcs).not.toContain(pompomHat.clean_image_url);
      const imgElDuringTransition = container.querySelector('[data-testid="fitted-headwear-overlay"] img');
      expect(imgElDuringTransition?.getAttribute('src')).not.toContain('6d2882f053754fd491fb492b7def80fa');

      // Once Hat B finishes loading, its rendered image must come from Hat B's pixels (not cached Hat A)
      expect(pendingImages).toHaveLength(2);
      act(() => {
        pendingImages[1].onload?.();
      });

      const imgElAfterTrapper = container.querySelector('[data-testid="fitted-headwear-overlay"] img');
      expect(imgElAfterTrapper?.getAttribute('src')).toContain('5e0ac7951c634b278aadfe61b1ed1663');
      expect(imgElAfterTrapper?.getAttribute('src')).not.toContain('6d2882f053754fd491fb492b7def80fa');
    } finally {
      global.Image = OriginalImage;
      HTMLCanvasElement.prototype.getContext = origGetContext;
      HTMLCanvasElement.prototype.toDataURL = origToDataURL;
    }
  });

  test('computeMorphInfluences propagates shoulders, arms, and legs morphs directly from shapeParams', () => {
    const influences = computeMorphInfluences({
      shapeParams: {
        shoulders_wide: 0.65,
        shoulders_narrow: 0.25,
        arms_long: 0.55,
        arms_short: 0.15,
        legs_long: 0.80,
        legs_short: 0.10,
      },
    });
    expect(influences.shoulders_wide).toBeCloseTo(0.65, 5);
    expect(influences.shoulders_narrow).toBeCloseTo(0.25, 5);
    expect(influences.arms_long).toBeCloseTo(0.55, 5);
    expect(influences.arms_short).toBeCloseTo(0.15, 5);
    expect(influences.legs_long).toBeCloseTo(0.80, 5);
    expect(influences.legs_short).toBeCloseTo(0.10, 5);
  });

  test('computeMorphInfluences gives explicit measurements strict precedence over stale opposing shapeParams', () => {
    const influences = computeMorphInfluences({
      height: 192,
      chest: 90,
      waist: 74,
      hip: 88,
      shoulders: 40,
      armLength: 60,
      inseam: 78,
      isMale: true,
      shapeParams: {
        short: 0.8,
        heavy: 0.7,
        waist_thick: 0.9,
        hips_wide: 0.6,
        shoulders_wide: 0.5,
      },
    });
    expect(influences.tall).toBeGreaterThan(0);
    expect(influences.short).toBe(0);
    expect(influences.thin).toBeGreaterThan(0);
    expect(influences.heavy).toBe(0);
    expect(influences.waist_thin).toBeGreaterThan(0);
    expect(influences.waist_thick).toBe(0);
    expect(influences.hips_narrow).toBeGreaterThan(0);
    expect(influences.hips_wide).toBe(0);
    expect(influences.shoulders_narrow).toBeGreaterThan(0);
    expect(influences.shoulders_wide).toBe(0);
  });
});
