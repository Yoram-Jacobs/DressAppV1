import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, options) => {
      if (options && typeof options.defaultValue === 'string') {
        return Object.entries(options).reduce(
          (acc, [k, v]) => (k === 'defaultValue' ? acc : acc.replaceAll(`{{${k}}}`, String(v))),
          options.defaultValue
        );
      }
      return key;
    },
    i18n: { dir: () => 'ltr', changeLanguage: () => Promise.resolve() },
  }),
}));

jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
  useLocation: () => ({ pathname: '/stylist' }),
}));

jest.mock('@/lib/useModalBack', () => ({
  useModalBack: () => {},
}));

jest.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children, open }) => (open ? <div>{children}</div> : null),
  DialogContent: ({ children, ...props }) => <div {...props}>{children}</div>,
  DialogTitle: ({ children }) => <div>{children}</div>,
  DialogDescription: ({ children }) => <div>{children}</div>,
}));

jest.mock('@react-three/fiber', () => ({
  Canvas: ({ children }) => <div data-testid="mock-three-canvas">{children}</div>,
  useThree: () => ({ camera: { position: { set: jest.fn(), lerp: jest.fn(), distanceTo: () => 0.01 } } }),
  useFrame: () => {},
}));

jest.mock('@react-three/drei', () => ({
  OrbitControls: () => null,
  ContactShadows: () => null,
  useGLTF: Object.assign(() => ({ scene: { clone: () => ({ traverse: () => {} }) } }), { preload: jest.fn() }),
}));

jest.mock('@/lib/footwearFitting', () => ({
  resolveFootwearSpec: () => ({ kind: 'sneaker', heelHeight: 0.02, soleThickness: 0.02, collar: 0.08 }),
  computeFootPose: () => ({ heelHeight: 0, angle: 0 }),
  poseAvatarGeometry: (g) => g,
}));

jest.mock('@/components/AvatarMesh3D', () => ({
  __esModule: true,
  default: () => <div data-testid="mock-avatar-mesh-3d" />,
  getAvatarMetricTransform: () => ({ scale: [1, 1, 1], positionY: 0 }),
}));

const capturedGarmentMeshProps = [];
jest.mock('@/components/GarmentMesh3D', () => {
  const MockGarmentMesh = (props) => {
    capturedGarmentMeshProps.push(props);
    return (
      <div
        data-testid={`mock-garment-mesh-${props.slot}`}
        data-conflict={props.layeringConflict ? props.layeringConflict.type : 'none'}
        data-highlight={String(Boolean(props.showConflictHighlight))}
      />
    );
  };
  return {
    __esModule: true,
    default: MockGarmentMesh,
    normalizeGarmentRole: (r) => String(r || '').toLowerCase(),
    resolveGarmentRenderOrder: (slot) => (slot === 'outerwear' ? 12 : 8),
    resolveGarmentMetadataText: (g) => `${g?.title || g?.name || ''} ${g?.fit || ''}`.toLowerCase(),
    resolveGarmentSlot: (g, fallback) => String(g?.category || g?.slot || fallback || 'top').toLowerCase(),
    normalizeSlipOnFootwearSpec: (s) => s,
    useShoePhotoLayout: () => null,
    preloadGarmentTextures: () => Promise.resolve(),
  };
});

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    user: { id: 'u1', sex: 'male' },
    loading: false,
  }),
}));

jest.mock('@/lib/api', () => ({
  userStore: {
    get: () => ({ sex: 'male' }),
    subscribe: () => () => {},
  },
  closet: {
    list: jest.fn().mockResolvedValue([]),
  },
}));

jest.mock('@/lib/closetStore', () => ({
  closetStore: {
    getSnapshot: () => ({ items: [] }),
    subscribe: () => () => {},
  },
}));

jest.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }) => <div {...props}>{children}</div>,
  },
}));

jest.mock('@/components/DynamicAvatar', () => {
  const MockAvatar = ({ children }) => <div data-testid="mock-dynamic-avatar">{children}</div>;
  return {
    __esModule: true,
    default: MockAvatar,
    getFullAvatarAnatomy: () => ({
      cx: 100,
      shoulderHalf: 22,
      chestHalf: 20,
      waistHalf: 16,
      hipHalf: 20,
      yNeck: 58,
      yShoulder: 76,
      yChest: 112,
      yWaist: 168,
      yHip: 205,
      yKnee: 315,
      yAnkle: 410,
      yFoot: 435,
    }),
    getDefaultAvatarAnatomy: () => ({
      cx: 100,
      shoulderHalf: 22,
      chestHalf: 20,
      waistHalf: 16,
      hipHalf: 20,
      yNeck: 58,
      yShoulder: 76,
      yChest: 112,
      yWaist: 168,
      yHip: 205,
      yKnee: 315,
      yAnkle: 410,
      yFoot: 435,
    }),
    warpDefaultAvatarPoint: (x, y) => ({ x, y }),
    computeMorphInfluences: () => ({}),
    resolveHairProperties: () => ({}),
  };
});

import { classifyGarmentFitClient, evaluateOutfitAestheticsClient } from '@/lib/outfitAesthetics';
import OutfitAestheticNotice from '@/components/stylist/OutfitAestheticNotice';
import OutfitPiecePreview from '@/components/OutfitPiecePreview';
import DressingRoom3D from '@/components/DressingRoom3D';

describe('outfitAesthetics client evaluator and UI conflict rendering', () => {
  const looseHoodie = {
    id: 'top-hoodie',
    category: 'Top',
    title: 'Oversized Knit Hoodie',
    fit: 'oversized',
    color: 'cream',
    pattern: 'solid',
    image_url: 'https://example.com/hoodie.png',
  };

  const fittedTee = {
    id: 'top-fitted',
    category: 'Top',
    title: 'Fitted Crewneck Tee',
    fit: 'fitted',
    color: 'white',
    pattern: 'solid',
    image_url: 'https://example.com/tee.png',
  };

  const slimClosedJacket = {
    id: 'ow-jacket',
    category: 'Outerwear',
    title: 'Slim Zipped Moto Jacket',
    fit: 'tight',
    color: 'black',
    pattern: 'solid',
    description: 'closed zipped slim-fit leather jacket',
    image_url: 'https://example.com/jacket.png',
  };

  const slimChinos = {
    id: 'bot-chinos',
    category: 'Bottom',
    title: 'Slim Navy Chinos',
    fit: 'fitted',
    color: 'navy',
    pattern: 'solid',
    image_url: 'https://example.com/chinos.png',
  };

  const leatherLoafers = {
    id: 'shoe-loafer',
    category: 'Shoes',
    title: 'Brown Leather Loafers',
    color: 'brown',
    image_url: 'https://example.com/loafers.png',
  };

  test('detects tight-over-loose layering conflict, emits layering_bunching metadata, and recommends fitted swaps', () => {
    expect(classifyGarmentFitClient(looseHoodie).is_bulky).toBe(true);
    expect(classifyGarmentFitClient(fittedTee).fit_rank).toBeLessThanOrEqual(1);

    const res = evaluateOutfitAestheticsClient(
      [looseHoodie, slimClosedJacket, slimChinos, leatherLoafers],
      {
        userProfile: { sex: 'male' },
        weather: { temp_c: 18, condition: 'Clear' },
        occasion: 'casual',
        closetItems: [looseHoodie, fittedTee, slimClosedJacket, slimChinos, leatherLoafers],
      }
    );

    expect(res.is_aesthetic_pass).toBe(false);
    expect(res.tightOverLooseConflict).toBeTruthy();
    expect(res.tightOverLooseConflict.type).toBe('layering_bunching');
    expect(res.tightOverLooseConflict.inner_item_id).toBe('top-hoodie');
    expect(res.tightOverLooseConflict.outer_item_id).toBe('ow-jacket');
    expect(res.issues.some((i) => i.code === 'tight_over_loose_layering')).toBe(true);
    const reps = res.suggested_replacements.tight_over_loose_layering || [];
    expect(reps.some((r) => r.id === 'top-fitted')).toBe(true);
  });

  test('evaluates color, pattern, suit-shoe, footwear, weather, location, and event rules', () => {
    const res = evaluateOutfitAestheticsClient(
      [
        { id: 't1', category: 'Top', title: 'Camo Plaid Shirt', color: 'red', pattern: 'plaid', fit: 'oversized' },
        { id: 'b1', category: 'Bottom', title: 'Black Suit Wool Trousers', color: 'black', fit: 'wide' },
        { id: 's1', category: 'Shoes', title: 'Cognac Brown Dress Shoes', color: 'brown' },
      ],
      {
        userProfile: { sex: 'male' },
        weather: { temp_c: 8, condition: 'Heavy Rain' },
        location: 'Barbados',
        occasion: 'black tie gala',
      }
    );

    const codes = new Set(res.issues.map((i) => i.code));
    expect(codes.has('suit_shoe_color_clash')).toBe(true);
    expect(codes.has('double_volume_clash')).toBe(true);
    expect(codes.has('weather_thermal_mismatch')).toBe(true);
    expect(codes.has('location_safety_violation')).toBe(true);
  });

  test('OutfitAestheticNotice renders Needs Attention banner, replacement chips, and wardrobe_gap_note', () => {
    const evalData = evaluateOutfitAestheticsClient(
      [looseHoodie, slimClosedJacket, slimChinos, leatherLoafers],
      {
        closetItems: [looseHoodie, fittedTee, slimClosedJacket, slimChinos, leatherLoafers],
      }
    );
    evalData.wardrobe_gap_note = 'Limited closet match (Cold Weather): Add a warmer coat.';

    const onReplaceItem = jest.fn();
    render(
      <OutfitAestheticNotice
        evaluation={evalData}
        defaultExpanded={true}
        onReplaceItem={onReplaceItem}
      />
    );

    expect(screen.getByTestId('outfit-aesthetic-notice')).toBeInTheDocument();
    expect(screen.getByText(/Outfit Needs Attention/i)).toBeInTheDocument();
    expect(screen.getByText(/Replace the loose garment with a tighter one/i)).toBeInTheDocument();
    expect(screen.getByTestId('wardrobe-gap-note')).toHaveTextContent('Limited closet match');

    const swapBtn = screen.getAllByTestId('swap-suggestion-top-fitted')[0];
    fireEvent.click(swapBtn);
    expect(onReplaceItem).toHaveBeenCalledTimes(1);
    expect(onReplaceItem.mock.calls[0][0]).toBe('top');
    expect(onReplaceItem.mock.calls[0][1].id).toBe('top-fitted');
  });

  test('OutfitPiecePreview keeps loose inner garment visible under closed tight outerwear and renders 2D conflict overlay', () => {
    render(
      <OutfitPiecePreview
        outfitItems={{
          top: looseHoodie,
          outerwear: slimClosedJacket,
          bottom: slimChinos,
          shoes: leatherLoafers,
        }}
        closetItems={[looseHoodie, fittedTee, slimClosedJacket, slimChinos, leatherLoafers]}
      />
    );

    expect(screen.getByTestId('fitted-garment-layer-top')).toBeInTheDocument();
    expect(screen.getByTestId('fitted-garment-layer-outerwear')).toBeInTheDocument();
    expect(screen.getByTestId('layering-conflict-overlay-2d')).toBeInTheDocument();
    expect(screen.getByTestId('outfit-aesthetic-badge')).toBeInTheDocument();
  });

  test('DressingRoom3D passes layeringConflict + highlight state to GarmentMesh3D and renders rack conflict badges', () => {
    capturedGarmentMeshProps.length = 0;
    render(
      <DressingRoom3D
        open={true}
        onOpenChange={() => {}}
        outfitItems={{
          top: looseHoodie,
          outerwear: slimClosedJacket,
          bottom: slimChinos,
          shoes: leatherLoafers,
        }}
        closetItems={[looseHoodie, fittedTee, slimClosedJacket, slimChinos, leatherLoafers]}
      />
    );

    expect(screen.getByTestId('toggle-conflict-highlight-btn')).toBeInTheDocument();
    expect(screen.getByTestId('rack-warning-top')).toBeInTheDocument();
    expect(screen.getByTestId('rack-warning-outerwear')).toBeInTheDocument();
    expect(screen.getByTestId('outfit-aesthetic-badge')).toBeInTheDocument();

    const topMesh = screen.getByTestId('mock-garment-mesh-top');
    const owMesh = screen.getByTestId('mock-garment-mesh-outerwear');
    expect(topMesh).toHaveAttribute('data-conflict', 'layering_bunching');
    expect(owMesh).toHaveAttribute('data-highlight', 'true');

    fireEvent.click(screen.getByTestId('toggle-conflict-highlight-btn'));
    expect(screen.getByTestId('mock-garment-mesh-outerwear')).toHaveAttribute('data-highlight', 'false');
  });

  test('does not false-positive pattern_clash on reflective raincoat trim, closed pullover hoodies, or ribbed beanies, while catching true open-front clashes', () => {
    const cleanWorkRainOutfit = evaluateOutfitAestheticsClient([
      { id: 't-graph', category: 'Top', title: 'Black Graphic Long-Sleeve T-Shirt', color: 'black', pattern: 'printed' },
      { id: 'ow-hoodie', category: 'Outerwear', title: 'Black Google This Hoodie', item_type: 'Hoodie', color: 'black', pattern: 'printed' },
      { id: 'ow-rain', category: 'Outerwear', title: 'מעיל גשם שחור עם פסים זוהרים', item_type: 'מעיל גשם', color: 'שחור', pattern: 'striped' },
      { id: 'bot-cargo', category: 'Bottom', title: 'מכנסי קרגו כחולים כהים מכותנה', color: 'כחול נייבי', pattern: 'solid' },
      { id: 'sh-boots', category: 'Footwear', title: 'מגפי עור אפורים', color: 'אפור', pattern: 'solid' },
      { id: 'acc-beanie', category: 'Headwear', title: 'Black Ribbed Cuffed Beanie', color: 'black', pattern: 'geometric' },
    ]);
    expect(cleanWorkRainOutfit.issues.some((i) => i.code === 'pattern_clash')).toBe(false);
    expect(cleanWorkRainOutfit.is_aesthetic_pass).toBe(true);

    const realOpenClash = evaluateOutfitAestheticsClient([
      { id: 't-plaid', category: 'Top', title: 'Bold Tartan Shirt', color: 'red', pattern: 'plaid' },
      { id: 'ow-blazer', category: 'Outerwear', title: 'Floral Open Blazer', color: 'navy', pattern: 'floral' },
      { id: 'bot-solid', category: 'Bottom', title: 'Black Chinos', color: 'black', pattern: 'solid' },
      { id: 'sh-solid', category: 'Shoes', title: 'Black Derbies', color: 'black', pattern: 'solid' },
    ]);
    expect(realOpenClash.issues.some((i) => i.code === 'pattern_clash')).toBe(true);
  });

  test('validates Everyday Casual, Smart Casual, Cold Weather formulas & thin-to-thick/hemline/tonal quick rules', () => {
    const everydayRes = evaluateOutfitAestheticsClient([
      { id: 'b1', role: 'top', category: 'Base Layer', title: 'White Cotton Crewneck Tee', color: 'white', fit: 'fitted' },
      { id: 'm1', role: 'outerwear', category: 'Mid Layer', title: 'Olive Corduroy Overshirt', color: 'olive', fit: 'regular' },
      { id: 'o1', role: 'outerwear', category: 'Outer Layer / Shell', title: 'Navy Bomber Jacket', color: 'navy', fit: 'regular' },
      { id: 'bt1', role: 'bottom', category: 'Bottom', title: 'Dark Indigo Jeans', color: 'indigo', fit: 'regular' },
      { id: 'sh1', role: 'shoes', category: 'Footwear', title: 'White Leather Sneakers', color: 'white' },
    ]);
    expect(everydayRes.is_aesthetic_pass).toBe(true);

    const smartCasualRes = evaluateOutfitAestheticsClient([
      { id: 'b2', role: 'top', category: 'Base Layer', title: 'Crisp White Poplin Button-Down', color: 'white', fit: 'fitted' },
      { id: 'm2', role: 'outerwear', category: 'Mid Layer', title: 'Fine-Gauge Navy Knit Sweater', color: 'navy', fit: 'regular' },
      { id: 'o2', role: 'outerwear', category: 'Outer Layer / Shell', title: 'Unstructured Charcoal Blazer', color: 'charcoal', fit: 'fitted' },
      { id: 'bt2', role: 'bottom', category: 'Bottom', title: 'Beige Chinos', color: 'beige', fit: 'fitted' },
      { id: 'sh2', role: 'shoes', category: 'Footwear', title: 'Brown Loafers', color: 'brown' },
    ]);
    expect(smartCasualRes.is_aesthetic_pass).toBe(true);

    const reversedWeightRes = evaluateOutfitAestheticsClient([
      { id: 't-cord', role: 'top', category: 'Base Layer', title: 'Heavy Corduroy Overshirt', color: 'tan', fit: 'fitted' },
      { id: 'o-pop', role: 'outerwear', category: 'Outer Layer / Shell', title: 'Crisp Poplin Shirt Jacket', color: 'white', fit: 'regular' },
      { id: 'b-blk', role: 'bottom', category: 'Bottom', title: 'Black Jeans', color: 'black' },
      { id: 's-blk', role: 'shoes', category: 'Footwear', title: 'Black Boots', color: 'black' },
    ]);
    expect(reversedWeightRes.issues.some((i) => i.code === 'fabric_weight_clash')).toBe(true);

    const hemlineRes = evaluateOutfitAestheticsClient([
      { id: 't-long', role: 'top', category: 'Base Layer', title: 'Longline Untucked Knit Tunic', color: 'white', fit: 'fitted' },
      { id: 'o-crop', role: 'outerwear', category: 'Outer Layer / Shell', title: 'Cropped Navy Bomber Jacket', color: 'navy', fit: 'regular' },
      { id: 'b-blk2', role: 'bottom', category: 'Bottom', title: 'Black Jeans', color: 'black' },
      { id: 's-blk2', role: 'shoes', category: 'Footwear', title: 'Black Boots', color: 'black' },
    ]);
    expect(hemlineRes.issues.some((i) => i.code === 'hemline_discipline_clash')).toBe(true);

    const tonalRes = evaluateOutfitAestheticsClient([
      { id: 't-sky', role: 'top', category: 'Base Layer', title: 'Sky Blue Tee', color: 'sky blue', fit: 'fitted' },
      { id: 'm-cob', role: 'outerwear', category: 'Mid Layer', title: 'Cobalt Cardigan', color: 'cobalt', fit: 'regular' },
      { id: 'b-roy', role: 'bottom', category: 'Bottom', title: 'Royal Blue Trousers', color: 'royal blue', fit: 'fitted' },
      { id: 's-wht', role: 'shoes', category: 'Footwear', title: 'White Sneakers', color: 'white' },
    ]);
    expect(tonalRes.issues.some((i) => i.code === 'color_clash')).toBe(false);

    render(<OutfitAestheticNotice evaluation={reversedWeightRes} defaultExpanded={true} />);
    expect(screen.getByText(/Thin-to-Thick Fabric Order Reversed/i)).toBeInTheDocument();
  });

  test('flags wool sweater without a base layer and notes direct-on-skin discomfort', () => {
    const fairIsleSweater = {
      id: 'top-fairisle',
      role: 'top',
      category: 'Top',
      title: 'Cozy Fair Isle Sweater',
      material: 'wool',
      color: 'navy',
    };
    const overcoat = {
      id: 'ow-coat',
      role: 'outerwear',
      category: 'Outerwear',
      title: 'Dusty Blue Overcoat',
      color: 'blue',
    };
    const beigeTrousers = {
      id: 'bot-beige',
      role: 'bottom',
      category: 'Bottom',
      title: 'Beige Trousers',
      color: 'beige',
    };
    const chelseaBoots = {
      id: 'sh-chelsea',
      role: 'shoes',
      category: 'Footwear',
      title: 'Black Chelsea Boots',
      color: 'black',
    };

    const res = evaluateOutfitAestheticsClient([fairIsleSweater, overcoat, beigeTrousers, chelseaBoots], {
      weather: { temp_c: 11.75, condition: 'Clear' },
      occasion: 'smart-casual',
    });

    const woolIssue = res.issues.find((i) => i.code === 'wool_without_base_layer');
    expect(woolIssue).toBeTruthy();
    expect(woolIssue.message).toMatch(/does not include a base layer/i);
    expect(woolIssue.message).toMatch(/wearing a wool sweater directly against the body might cause discomfort/i);

    const resWithBase = evaluateOutfitAestheticsClient(
      [
        { id: 'top-base', role: 'top', category: 'Base Layer', title: 'White Cotton T-Shirt', color: 'white', material: 'cotton' },
        { ...fairIsleSweater, role: 'outerwear', category: 'Mid Layer' },
        beigeTrousers,
        chelseaBoots,
      ],
      { weather: { temp_c: 12, condition: 'Clear' }, occasion: 'smart-casual' }
    );
    expect(resWithBase.issues.some((i) => i.code === 'wool_without_base_layer')).toBe(false);
    expect(resWithBase.issues.some((i) => i.code === 'missing_base_layer')).toBe(false);

    render(<OutfitAestheticNotice evaluation={res} defaultExpanded={true} />);
    expect(screen.getByText(/wearing a wool sweater directly against the body might cause discomfort/i)).toBeInTheDocument();
  });

  test('flags shorts and unlayered T-shirt in cool weather (including weather summary string)', () => {
    const tee = { id: 't-cat', role: 'top', category: 'Base Layer', title: 'Yin-Yang Cat Graphic T-shirt', color: 'black' };
    const shorts = { id: 'b-shorts', role: 'bottom', category: 'Bottom', title: "Men's Black Chino Shorts", color: 'black' };
    const sneakers = { id: 's-run', role: 'shoes', category: 'Footwear', title: 'Grey Sneakers', color: 'grey' };

    const resFromObj = evaluateOutfitAestheticsClient([tee, shorts, sneakers], {
      weather: { temp_c: 13, condition: 'Clear' },
    });
    const weatherIssuesObj = resFromObj.issues.filter((i) => i.code === 'weather_thermal_mismatch');
    expect(weatherIssuesObj.length).toBeGreaterThanOrEqual(2);
    expect(weatherIssuesObj.some((i) => /shorts are unsuitable/i.test(i.message))).toBe(true);
    expect(weatherIssuesObj.some((i) => /without outerwear/i.test(i.message))).toBe(true);

    const resFromStr = evaluateOutfitAestheticsClient([tee, shorts, sneakers], {
      weather: '11.75°C · Clear · Tel Aviv',
    });
    expect(resFromStr.issues.some((i) => i.code === 'weather_thermal_mismatch' && /shorts/i.test(i.message))).toBe(true);
  });
});
