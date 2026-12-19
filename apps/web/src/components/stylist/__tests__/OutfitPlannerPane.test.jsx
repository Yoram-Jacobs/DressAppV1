import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import OutfitPlannerPane from '../OutfitPlannerPane';
import { clearOutfitEvaluationCache } from '@/lib/outfitAesthetics';

const mockEvaluateOutfit = jest.fn(() => Promise.resolve(null));
jest.mock('@/lib/api', () => ({
  api: {
    evaluateOutfit: (...args) => mockEvaluateOutfit(...args),
  },
}));

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, options) => {
      if (options && typeof options.defaultValue === 'string') {
        if (options.val !== undefined) {
          return options.defaultValue.replace('{{val}}', String(options.val));
        }
        return options.defaultValue;
      }
      return key;
    },
    i18n: { language: 'en', dir: () => 'ltr' },
  }),
}));

const mockAvatarViewerProps = [];
jest.mock('@/components/AvatarViewer2D', () => (props) => {
  mockAvatarViewerProps.push(props);
  return (
    <div
      data-testid="mock-avatar-viewer"
      data-interactive={String(props.interactive)}
      data-enable-3d={String(props.enable3DTryOn)}
      data-show-aesthetic-notice={String(props.showAestheticNotice)}
      data-slots={Object.keys(props.outfitItems || {}).join(',')}
    />
  );
});

const mockShareModalCalls = [];
jest.mock('@/components/stylist/ShareOutfitModal', () => (props) => {
  mockShareModalCalls.push(props);
  return props.open ? (
    <div data-testid="mock-share-modal" data-outfit-name={props.outfit?.name} />
  ) : null;
});

jest.mock('@/components/DressingRoom3D', () => (props) => {
  return props.open ? (
    <div
      data-testid="mock-dressing-room-3d"
      data-slots={Object.keys(props.outfitItems || {}).join(',')}
    />
  ) : null;
});

jest.mock('@/components/ui/tabs', () => {
  const React = require('react');
  const TabsCtx = React.createContext({ value: '', setValue: () => {} });
  return {
    Tabs: ({ defaultValue = '', children, className }) => {
      const [value, setValue] = React.useState(defaultValue);
      return (
        <TabsCtx.Provider value={{ value, setValue }}>
          <div className={className}>{children}</div>
        </TabsCtx.Provider>
      );
    },
    TabsList: ({ children, className }) => (
      <div role="tablist" className={className}>{children}</div>
    ),
    TabsTrigger: ({ value, children, className }) => {
      const ctx = React.useContext(TabsCtx);
      const isActive = ctx.value === value;
      return (
        <button
          type="button"
          role="tab"
          aria-selected={isActive}
          data-state={isActive ? 'active' : 'inactive'}
          className={className}
          onClick={() => ctx.setValue(value)}
        >
          {children}
        </button>
      );
    },
    TabsContent: ({ value, children, className }) => {
      const ctx = React.useContext(TabsCtx);
      if (ctx.value !== value) return null;
      return <div role="tabpanel" className={className}>{children}</div>;
    },
  };
});

jest.mock('@/components/stylist/HarmonyBadge', () => ({ colors, evaluation }) => (
  <div data-testid="mock-harmony-badge" data-verdict={evaluation?.color_harmony?.verdict || ''}>
    {(colors || []).map((c) => c.name).join(',')}
  </div>
));

describe('OutfitPlannerPane', () => {
  const closetItems = [
    {
      id: 'top-1',
      title: 'Ivory Silk Shirt',
      category: 'top',
      color: 'white',
      pattern: 'solid',
      size: 'M',
      dress_code: 'smart-casual',
      purchase_price_cents: 9000,
      image_url: 'https://example.com/top.png',
    },
    {
      id: 'bottom-1',
      title: 'Charcoal Trousers',
      category: 'bottom',
      color: 'charcoal',
      pattern: 'solid',
      size: 'M',
      dress_code: 'smart-casual',
      purchase_price_cents: 11000,
      image_url: 'https://example.com/bottom.png',
    },
  ];

  const basePlannerOutfit = {
    name: 'Classic Ivory & Charcoal Look',
    description: 'Clean monochrome layers for today.',
    garments: [
      { closet_item_id: 'top-1', role: 'top', title: 'Ivory Silk Shirt', color: 'white' },
      { closet_item_id: 'bottom-1', role: 'bottom', title: 'Charcoal Trousers', color: 'charcoal' },
    ],
    outfitItems: {
      top: { id: 'top-1', role: 'top', title: 'Ivory Silk Shirt', image_url: 'https://example.com/top.png' },
      bottom: { id: 'bottom-1', role: 'bottom', title: 'Charcoal Trousers', image_url: 'https://example.com/bottom.png' },
    },
    weather: 'Sunny, 22°C',
    occasion: 'smart-casual',
    usage: { date: '2026-12-15' },
    aesthetic_evaluation: {
      harmony_score: 89,
      is_aesthetic_pass: true,
      issues: [],
      visual_conflicts: [],
      metrics: {
        color: 98,
        pattern: 95,
        fit: 98,
        weather: 85,
        event: 75,
        location: 80,
        overall: 89,
      },
      color_harmony: {
        verdict: 'harmonious',
        reason: 'stylist.harmonyScore.reason.allNeutral',
      },
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    clearOutfitEvaluationCache();
    mockAvatarViewerProps.length = 0;
    mockShareModalCalls.length = 0;
  });

  test('renders clean empty state with Share and 3D Try-On disabled when there are 0 garments', () => {
    render(<OutfitPlannerPane plannerOutfit={{ garments: [] }} closetItems={closetItems} />);

    expect(screen.getByTestId('planner-empty-state')).toBeInTheDocument();
    expect(screen.getByTestId('planner-share-btn')).toBeDisabled();
    expect(screen.getByTestId('planner-open-dressing-room-3d-btn')).toBeDisabled();
    expect(screen.queryByTestId('mock-avatar-viewer')).not.toBeInTheDocument();
  });

  test('renders live 2D canvas, pieces, Share & 3D Try-On buttons only (no Back/Wear Tomorrow/New Look/Refresh/Edit/Delete)', () => {
    const onReplaceItem = jest.fn();
    render(
      <OutfitPlannerPane
        plannerOutfit={basePlannerOutfit}
        closetItems={closetItems}
        user={{ gender: 'female', skin_tone: '#e8c4a0' }}
        onReplaceItem={onReplaceItem}
      />
    );

    // Header actions: Share + 3D Try-On present and enabled
    expect(screen.getByTestId('planner-share-btn')).toBeEnabled();
    expect(screen.getByTestId('planner-open-dressing-room-3d-btn')).toBeEnabled();

    // Forbidden buttons must be absent
    expect(screen.queryByText(/^Back$/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Wear Tomorrow/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Wear Today/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/New Look/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Refresh$/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Edit$/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Delete$/i)).not.toBeInTheDocument();

    // Live 2D AvatarViewer with expected flags and slots
    const avatar = screen.getByTestId('mock-avatar-viewer');
    expect(avatar).toHaveAttribute('data-interactive', 'true');
    expect(avatar).toHaveAttribute('data-enable-3d', 'false');
    expect(avatar).toHaveAttribute('data-show-aesthetic-notice', 'false');
    expect(avatar).toHaveAttribute('data-slots', 'top,bottom');
    expect(mockAvatarViewerProps[mockAvatarViewerProps.length - 1].onReplaceItem).toBe(onReplaceItem);

    // Outfit metadata & pieces
    expect(screen.getByText('Classic Ivory & Charcoal Look')).toBeInTheDocument();
    expect(screen.getByText('Clean monochrome layers for today.')).toBeInTheDocument();
    expect(screen.getByText('Sunny, 22°C')).toBeInTheDocument();
    expect(screen.getByText('Ivory Silk Shirt')).toBeInTheDocument();
    expect(screen.getByText('Charcoal Trousers')).toBeInTheDocument();

    // Clicking a piece navigates to /closet/:cid
    fireEvent.click(screen.getByText('Ivory Silk Shirt'));
    expect(mockNavigate).toHaveBeenCalledWith('/closet/top-1', { state: { fromOutfits: true } });
  });

  test('computes live metrics tab values and opens Share & 3D Try-On modals', () => {
    render(
      <OutfitPlannerPane
        plannerOutfit={basePlannerOutfit}
        closetItems={closetItems}
      />
    );

    // Overall grade for white + charcoal, solid, same size (M): (98+95+98+85+75+80)/6 = 88.5 -> 89%
    expect(screen.getByText('=89%')).toBeInTheDocument();

    // Switch to Metrics tab (Radix Tabs responds to mouseDown + click)
    const metricsTab = screen.getByRole('tab', { name: /Metrics/i });
    fireEvent.mouseDown(metricsTab);
    fireEvent.click(metricsTab);

    expect(screen.getByText('$200.00')).toBeInTheDocument();
    expect(screen.getAllByText('98%')).toHaveLength(2);

    // Open Share modal
    fireEvent.click(screen.getByTestId('planner-share-btn'));
    expect(screen.getByTestId('mock-share-modal')).toBeInTheDocument();

    // Open 3D Try-On modal
    fireEvent.click(screen.getByTestId('planner-open-dressing-room-3d-btn'));
    expect(screen.getByTestId('mock-dressing-room-3d')).toHaveAttribute('data-slots', 'top,bottom');
  });

  test('updates live when plannerOutfit prop changes and preserves Share outfit identity on unrelated re-renders', () => {
    const { rerender } = render(
      <OutfitPlannerPane
        plannerOutfit={basePlannerOutfit}
        closetItems={closetItems}
        className="first"
      />
    );

    const firstShareOutfitRef = mockShareModalCalls[mockShareModalCalls.length - 1].outfit;

    // Unrelated re-render with cloned object having same garment IDs, name, description
    rerender(
      <OutfitPlannerPane
        plannerOutfit={{
          ...basePlannerOutfit,
          garments: basePlannerOutfit.garments.map((g) => ({ ...g })),
        }}
        closetItems={closetItems}
        className="second"
      />
    );

    const secondShareOutfitRef = mockShareModalCalls[mockShareModalCalls.length - 1].outfit;
    expect(secondShareOutfitRef).toBe(firstShareOutfitRef);

    // Meaningful update with a new garment
    const updatedCloset = [
      ...closetItems,
      {
        id: 'shoes-1',
        title: 'White Leather Sneakers',
        category: 'shoes',
        color: 'white',
        pattern: 'solid',
        size: 'M',
        dress_code: 'casual',
        purchase_price_cents: 10000,
      },
    ];
    const updatedOutfit = {
      ...basePlannerOutfit,
      name: 'Updated Look With Sneakers',
      garments: [
        ...basePlannerOutfit.garments,
        { closet_item_id: 'shoes-1', role: 'shoes', title: 'White Leather Sneakers', color: 'white' },
      ],
      outfitItems: {
        ...basePlannerOutfit.outfitItems,
        shoes: { id: 'shoes-1', role: 'shoes', title: 'White Leather Sneakers' },
      },
    };

    rerender(
      <OutfitPlannerPane
        plannerOutfit={updatedOutfit}
        closetItems={updatedCloset}
      />
    );

    expect(screen.getByText('Updated Look With Sneakers')).toBeInTheDocument();
    expect(screen.getByText('White Leather Sneakers')).toBeInTheDocument();
    expect(screen.getByTestId('mock-avatar-viewer')).toHaveAttribute('data-slots', 'top,bottom,shoes');
  });
});
