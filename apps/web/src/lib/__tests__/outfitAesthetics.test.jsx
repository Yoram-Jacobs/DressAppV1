import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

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
  resolveNormalizedFootwearSpec: () => ({ kind: 'sneaker', heelHeight: 0.02, soleThickness: 0.02, collar: 0.08 }),
  computeFootPose: () => ({ heelHeight: 0, angle: 0 }),
  poseAvatarGeometry: (g) => g,
}));

jest.mock('@/components/AvatarMesh3D', () => ({
  __esModule: true,
  default: () => <div data-testid="mock-avatar-mesh-3d" />,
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
    useShoePhotoLayout: () => null,
  };
});

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    user: { id: 'u1', sex: 'male' },
    loading: false,
  }),
}));

const mockEvaluateOutfit = jest.fn();
jest.mock('@/lib/api', () => ({
  api: {
    evaluateOutfit: (...args) => mockEvaluateOutfit(...args),
  },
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

import {
  clearOutfitEvaluationCache,
  evaluateOutfitRemote,
  extractTightOverLooseConflict,
  normalizeEvaluationPayloadItems,
  useOutfitEvaluation,
} from '@/lib/outfitAesthetics';
import OutfitAestheticNotice from '@/components/stylist/OutfitAestheticNotice';
import OutfitPiecePreview from '@/components/OutfitPiecePreview';
import DressingRoom3D from '@/components/DressingRoom3D';

function HookHarness({ items, options }) {
  const result = useOutfitEvaluation(items, options);
  return (
    <div
      data-testid="hook-harness"
      data-score={result ? String(result.harmony_score ?? '') : 'null'}
      data-conflict={result?.tightOverLooseConflict?.type || 'none'}
    />
  );
}

describe('outfitAesthetics HTTP adapter, cache, and UI conflict rendering', () => {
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

  const mockConflictEvaluation = {
    harmony_score: 66,
    is_aesthetic_pass: false,
    visual_conflicts: [
      {
        type: 'layering_bunching',
        inner_item_id: 'top-hoodie',
        outer_item_id: 'ow-jacket',
        inner_role: 'top',
        outer_role: 'outerwear',
        inner_fit: 'oversized',
        outer_fit: 'tight',
        zones: ['torso', 'sleeves', 'hem'],
      },
    ],
    issues: [
      {
        code: 'tight_over_loose_layering',
        severity: 'high',
        title: 'Tight Layer Over Loose Garment',
        message: "'Slim Zipped Moto Jacket' is worn over loose/bulky 'Oversized Knit Hoodie'.",
        action: 'Replace the loose garment with a tighter one that fits cleanly underneath.',
        affected_roles: ['top', 'outerwear'],
        affected_item_ids: ['top-hoodie', 'ow-jacket'],
      },
    ],
    suggested_replacements: {
      tight_over_loose_layering: [fittedTee],
    },
    wardrobe_gap_note: null,
    metrics: {
      color: 95,
      pattern: 95,
      fit: 62,
      weather: 92,
      event: 88,
      location: 90,
      overall: 66,
    },
    color_harmony: {
      verdict: 'harmonious',
      reason: 'stylist.harmonyScore.reason.allNeutral',
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    clearOutfitEvaluationCache();
    mockEvaluateOutfit.mockResolvedValue(mockConflictEvaluation);
  });

  test('normalizeEvaluationPayloadItems handles arrays, 2D slot maps, and closet metadata enrichment', () => {
    const normalized = normalizeEvaluationPayloadItems(
      {
        top: { closet_item_id: 'top-hoodie', role: 'top' },
        bottom: null,
        footwear: { id: 'shoe-loafer' },
      },
      [looseHoodie, leatherLoafers]
    );
    expect(normalized).toHaveLength(2);
    expect(normalized[0]).toMatchObject({
      closet_item_id: 'top-hoodie',
      role: 'top',
      fit: 'oversized',
      color: 'cream',
    });
    expect(normalized[1]).toMatchObject({
      id: 'shoe-loafer',
      role: 'shoes',
      color: 'brown',
    });
  });

  test('extractTightOverLooseConflict extracts layering_bunching metadata from visual_conflicts or issue', () => {
    const fromVisual = extractTightOverLooseConflict(mockConflictEvaluation);
    expect(fromVisual?.type).toBe('layering_bunching');
    expect(fromVisual?.inner_item_id).toBe('top-hoodie');

    const fromIssue = extractTightOverLooseConflict({
      issues: [
        {
          code: 'tight_over_loose_layering',
          visual_effect: { type: 'layering_bunching', inner_item_id: 't1', outer_item_id: 'o1' },
        },
      ],
    });
    expect(fromIssue?.inner_item_id).toBe('t1');
    expect(extractTightOverLooseConflict({})).toBeNull();
  });

  test('evaluateOutfitRemote caches results, deduplicates concurrent calls, and handles errors safely', async () => {
    const items = [looseHoodie, slimClosedJacket, slimChinos, leatherLoafers];
    const [r1, r2] = await Promise.all([
      evaluateOutfitRemote(items, { occasion: 'casual', weather: { temp_c: 18, condition: 'Clear' } }),
      evaluateOutfitRemote(items, { occasion: 'casual', weather: { temp_c: 18, condition: 'Clear' } }),
    ]);

    expect(mockEvaluateOutfit).toHaveBeenCalledTimes(1);
    expect(r1.tightOverLooseConflict?.type).toBe('layering_bunching');
    expect(r2).toBe(r1);

    const r3 = await evaluateOutfitRemote(items, { occasion: 'casual', weather: { temp_c: 18, condition: 'Clear' } });
    expect(mockEvaluateOutfit).toHaveBeenCalledTimes(1);
    expect(r3).toBe(r1);

    clearOutfitEvaluationCache();
    mockEvaluateOutfit.mockRejectedValueOnce(new Error('network error'));
    const failed = await evaluateOutfitRemote(items, { occasion: 'casual' });
    expect(failed).toBeNull();
  });

  test('useOutfitEvaluation skips HTTP when initialEvaluation matches and fetches on mutation', async () => {
    const items = [looseHoodie, slimClosedJacket];
    const { rerender } = render(
      <HookHarness
        items={items}
        options={{
          initialEvaluation: mockConflictEvaluation,
          debounceMs: 10,
        }}
      />
    );

    expect(screen.getByTestId('hook-harness')).toHaveAttribute('data-score', '66');
    expect(screen.getByTestId('hook-harness')).toHaveAttribute('data-conflict', 'layering_bunching');
    expect(mockEvaluateOutfit).not.toHaveBeenCalled();

    // Mutate outfit items -> diverges from initialEvaluation -> invokes backend evaluate
    const nextEval = { ...mockConflictEvaluation, harmony_score: 94, visual_conflicts: [], issues: [] };
    mockEvaluateOutfit.mockResolvedValueOnce(nextEval);

    rerender(
      <HookHarness
        items={[fittedTee, slimClosedJacket]}
        options={{
          initialEvaluation: mockConflictEvaluation,
          debounceMs: 10,
        }}
      />
    );

    await waitFor(() => {
      expect(mockEvaluateOutfit).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('hook-harness')).toHaveAttribute('data-score', '94');
    });
  });

  test('OutfitAestheticNotice renders Needs Attention banner, replacement chips, and wardrobe_gap_note', () => {
    const evalData = {
      ...mockConflictEvaluation,
      wardrobe_gap_note: 'Limited closet match (Cold Weather): Add a warmer coat.',
    };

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
    expect(screen.getAllByText(/Replace the loose garment with a tighter one/i).length).toBeGreaterThan(0);
    expect(screen.getByTestId('wardrobe-gap-note')).toHaveTextContent('Limited closet match');

    const swapBtn = screen.getAllByTestId('swap-suggestion-top-fitted')[0];
    fireEvent.click(swapBtn);
    expect(onReplaceItem).toHaveBeenCalledTimes(1);
    expect(onReplaceItem.mock.calls[0][0]).toBe('top');
    expect(onReplaceItem.mock.calls[0][1].id).toBe('top-fitted');
  });

  test('OutfitPiecePreview keeps loose inner garment visible under closed tight outerwear and renders 2D conflict overlay', async () => {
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

    await waitFor(() => {
      expect(screen.getByTestId('layering-conflict-overlay-2d')).toBeInTheDocument();
      expect(screen.getByTestId('outfit-aesthetic-badge')).toBeInTheDocument();
    });
  });

  test('DressingRoom3D passes layeringConflict + highlight state to GarmentMesh3D and renders rack conflict badges', async () => {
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

    await waitFor(() => {
      expect(screen.getByTestId('toggle-conflict-highlight-btn')).toBeInTheDocument();
      expect(screen.getByTestId('rack-warning-top')).toBeInTheDocument();
      expect(screen.getByTestId('rack-warning-outerwear')).toBeInTheDocument();
      expect(screen.getByTestId('outfit-aesthetic-badge')).toBeInTheDocument();
    });

    const topMesh = screen.getByTestId('mock-garment-mesh-top');
    const owMesh = screen.getByTestId('mock-garment-mesh-outerwear');
    expect(topMesh).toHaveAttribute('data-conflict', 'layering_bunching');
    expect(owMesh).toHaveAttribute('data-highlight', 'true');

    fireEvent.click(screen.getByTestId('toggle-conflict-highlight-btn'));
    expect(screen.getByTestId('mock-garment-mesh-outerwear')).toHaveAttribute('data-highlight', 'false');
  });

  test('OutfitAestheticNotice deduplicates identical localized weather_thermal_mismatch warnings', () => {
    const duplicateWeatherEval = {
      harmony_score: 30,
      is_aesthetic_pass: false,
      issues: [
        {
          code: 'weather_thermal_mismatch',
          severity: 'high',
          title: 'Weather Mismatch',
          message: 'One or more items do not match the forecast temperature or rain.',
          action: 'Adjust warm layers, hat, or waterproof shoes to match the forecast.',
          affected_roles: ['top'],
        },
        {
          code: 'weather_thermal_mismatch',
          severity: 'high',
          title: 'Weather Mismatch',
          message: 'One or more items do not match the forecast temperature or rain.',
          action: 'Adjust warm layers, hat, or waterproof shoes to match the forecast.',
          affected_roles: ['headwear'],
        },
      ],
      suggested_replacements: {},
      wardrobe_gap_note: null,
    };

    const { rerender } = render(
      <OutfitAestheticNotice evaluation={duplicateWeatherEval} compact={true} />
    );

    expect(screen.getByTestId('outfit-aesthetic-badge')).toHaveTextContent('Needs Attention (1)');

    rerender(
      <OutfitAestheticNotice
        evaluation={duplicateWeatherEval}
        compact={false}
        defaultExpanded={true}
      />
    );

    expect(screen.getByTestId('outfit-aesthetic-notice')).toBeInTheDocument();
    expect(screen.getAllByText('Weather Mismatch')).toHaveLength(1);
    expect(
      screen.getAllByText('One or more items do not match the forecast temperature or rain.')
    ).toHaveLength(1);
  });

  test('useOutfitEvaluation fetches replacements when initialEvaluation has issues but empty suggested_replacements', async () => {
    const bareEval = {
      ...mockConflictEvaluation,
      suggested_replacements: {},
      issues: mockConflictEvaluation.issues.map(({ ...rest }) => ({ ...rest })),
    };
    mockEvaluateOutfit.mockResolvedValueOnce(mockConflictEvaluation);

    render(
      <HookHarness
        items={[looseHoodie, slimClosedJacket]}
        options={{
          initialEvaluation: bareEval,
          debounceMs: 10,
        }}
      />
    );

    await waitFor(() => {
      expect(mockEvaluateOutfit).toHaveBeenCalledTimes(1);
    });
  });

  test('OutfitAestheticNotice merges per-issue suggested_replacements across deduplicated warnings and dispatches rep.role', () => {
    const multiWeatherEval = {
      harmony_score: 19,
      is_aesthetic_pass: false,
      issues: [
        {
          code: 'weather_thermal_mismatch',
          severity: 'high',
          title: 'Shorts / Capris Too Cold',
          message: 'One or more items do not match the forecast temperature or rain.',
          action: 'Replace with full-length trousers.',
          affected_roles: ['bottom'],
          affected_item_ids: ['bot-capri'],
          suggested_replacements: [
            { id: 'bot-jeans', closet_item_id: 'bot-jeans', role: 'bottom', name: 'Dark Indigo Jeans', action_type: 'swap' },
          ],
        },
        {
          code: 'weather_thermal_mismatch',
          severity: 'high',
          title: 'Summer Hat Unsuitable',
          message: 'One or more items do not match the forecast temperature or rain.',
          action: 'Swap to a warm knit beanie.',
          affected_roles: ['headwear'],
          affected_item_ids: ['hw-cap'],
          suggested_replacements: [
            { id: 'hw-beanie', closet_item_id: 'hw-beanie', role: 'headwear', name: 'Charcoal Knit Beanie', action_type: 'swap' },
          ],
        },
      ],
      suggested_replacements: {},
      wardrobe_gap_note: null,
    };

    const onReplaceItem = jest.fn();
    render(
      <OutfitAestheticNotice
        evaluation={multiWeatherEval}
        defaultExpanded={true}
        onReplaceItem={onReplaceItem}
      />
    );

    expect(screen.getByTestId('swap-suggestion-bot-jeans')).toBeInTheDocument();
    expect(screen.getByTestId('swap-suggestion-hw-beanie')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('swap-suggestion-hw-beanie'));
    expect(onReplaceItem).toHaveBeenCalledTimes(1);
    expect(onReplaceItem.mock.calls[0][0]).toBe('headwear');
    expect(onReplaceItem.mock.calls[0][1].id).toBe('hw-beanie');
  });

  test('DressingRoom3D skips outfit evaluation and warnings in standalone single-item mode', async () => {
    const singleHijab = {
      id: 'hijab-1',
      category: 'Headwear',
      sub_category: 'hijab',
      title: 'Black Jersey Hijab',
      image_url: 'https://example.com/hijab.png',
    };

    const { rerender } = render(
      <DressingRoom3D
        open={true}
        onOpenChange={() => {}}
        outfitItems={{ headwear: singleHijab }}
        standaloneMode={true}
        initialShowAvatar={false}
        focusedSlot="headwear"
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('dressing-room-3d-dialog')).toBeInTheDocument();
    });
    await new Promise((r) => setTimeout(r, 250));
    expect(mockEvaluateOutfit).not.toHaveBeenCalled();
    expect(screen.queryByTestId('outfit-aesthetic-badge')).toBeNull();
    expect(screen.queryByTestId('outfit-aesthetic-notice')).toBeNull();

    // Even without explicit standaloneMode flag, a single garment with no outfit skips evaluation
    rerender(
      <DressingRoom3D
        open={true}
        onOpenChange={() => {}}
        outfitItems={{ headwear: singleHijab }}
      />
    );

    await new Promise((r) => setTimeout(r, 250));
    expect(mockEvaluateOutfit).not.toHaveBeenCalled();
    expect(screen.queryByTestId('outfit-aesthetic-badge')).toBeNull();
    expect(screen.queryByTestId('outfit-aesthetic-notice')).toBeNull();
  });

  test('DressingRoom3D preserves complete-outfit evaluation and shows no warnings when hiding outer layers', async () => {
    mockEvaluateOutfit.mockClear();
    const trapperHat = {
      id: 'hat-trapper',
      category: 'Headwear',
      sub_category: 'trapper_hat',
      title: 'Olive Green Trapper Hat',
      image_url: 'https://example.com/trapper.png',
    };
    const rainCoat = {
      id: 'coat-rain',
      category: 'Outerwear',
      sub_category: 'raincoat',
      title: 'Black Waterproof Raincoat',
      image_url: 'https://example.com/raincoat.png',
    };
    const cleanEval = {
      harmony_score: 94,
      is_aesthetic_pass: true,
      issues: [],
      suggested_replacements: {},
      wardrobe_gap_note: null,
    };

    const { container } = render(
      <DressingRoom3D
        open={true}
        onOpenChange={() => {}}
        outfit={{
          id: 'daily-curated-1',
          name: 'Casual Utility & Graphic Tech Vibe',
          weather: { temp_c: 8, is_rainy: true },
          aesthetic_evaluation: cleanEval,
        }}
        outfitItems={{
          top: fittedTee,
          outerwear: rainCoat,
          bottom: slimChinos,
          shoes: leatherLoafers,
          headwear: trapperHat,
        }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('rack-item-outerwear')).toBeInTheDocument();
    });

    const hideOuterBtn = container.querySelector('[data-testid="rack-item-outerwear"] button');
    const hideHatBtn = container.querySelector('[data-testid="rack-item-headwear"] button');
    expect(hideOuterBtn).not.toBeNull();
    expect(hideHatBtn).not.toBeNull();
    fireEvent.click(hideOuterBtn);
    fireEvent.click(hideHatBtn);

    await new Promise((r) => setTimeout(r, 250));
    expect(mockEvaluateOutfit).not.toHaveBeenCalled();
    expect(screen.queryByTestId('outfit-aesthetic-badge')).toBeNull();
    expect(screen.queryByTestId('outfit-aesthetic-notice')).toBeNull();
    expect(screen.queryByTestId('rack-warning-top')).toBeNull();
  });

  test('OutfitAestheticNotice Details expands without bubbling and shows affected offending item names', () => {
    const parentCardClick = jest.fn();
    const evaluation = {
      harmony_score: 62,
      is_aesthetic_pass: false,
      issues: [
        {
          code: 'color_clash',
          severity: 'medium',
          title: 'Dark near-miss separates',
          message: 'Navy blazer over black trousers can look mismatched.',
          action: 'Swap the navy blazer or black trousers.',
          affected_roles: ['outerwear', 'bottom'],
          affected_item_ids: ['blazer-navy', 'trousers-black'],
        },
      ],
      suggested_replacements: {},
      wardrobe_gap_note: null,
    };

    render(
      <div onClick={parentCardClick} data-testid="parent-card">
        <OutfitAestheticNotice
          evaluation={evaluation}
          compact={true}
          outfitItems={[
            { closet_item_id: 'blazer-navy', role: 'outerwear', title: 'Navy Single-Button Blazer' },
            { closet_item_id: 'trousers-black', role: 'bottom', title: 'Black Slim-Fit Trousers' },
          ]}
        />
      </div>
    );

    fireEvent.click(screen.getByText('Details'));
    expect(parentCardClick).not.toHaveBeenCalled();
    expect(screen.getByTestId('outfit-aesthetic-notice')).toBeInTheDocument();
    const pills = screen.getAllByTestId('affected-item-pill').map((el) => el.textContent);
    expect(pills).toEqual(['Navy Single-Button Blazer', 'Black Slim-Fit Trousers']);
    expect(screen.queryByTestId('outfit-aesthetic-badge')).toBeNull();
  });
});
