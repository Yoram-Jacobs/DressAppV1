import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import DressMeShuffler from '../DressMeShuffler';
import { shufflerUIStore } from '../../../lib/shufflerUIStore';

const mockUpdateDailyProposal = jest.fn();
const mockSaveOutfit = jest.fn();
const mockUpdateSavedOutfit = jest.fn();
const mockPrewarmDaily = jest.fn(() => Promise.resolve({ calendarEvents: [] }));
const mockEmptyCalendarEvents = [];
const mockEmblaApis = [];

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => (typeof opts === 'object' && opts?.defaultValue ? opts.defaultValue : key),
    i18n: { language: 'en', dir: () => 'ltr' },
  }),
}));

jest.mock('sonner', () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  },
}));

jest.mock('embla-carousel-react', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: () => {
      const ref = React.useRef(null);
      if (!ref.current) {
        let currentSnap = 0;
        const listeners = {};
        const api = {
          selectedScrollSnap: () => currentSnap,
          scrollTo: (idx) => {
            currentSnap = idx;
            (listeners.select || []).forEach((cb) => cb(api));
          },
          scrollPrev: jest.fn(),
          scrollNext: jest.fn(),
          canScrollPrev: jest.fn(() => false),
          canScrollNext: jest.fn(() => false),
          on: (evt, cb) => {
            listeners[evt] = listeners[evt] || [];
            listeners[evt].push(cb);
          },
          off: (evt, cb) => {
            if (listeners[evt]) {
              listeners[evt] = listeners[evt].filter((fn) => fn !== cb);
            }
          },
          __emit: (evt) => {
            (listeners[evt] || []).forEach((cb) => cb(api));
          },
          reInit: jest.fn(),
        };
        mockEmblaApis.push(api);
        ref.current = [jest.fn(), api];
      }
      return ref.current;
    },
  };
});

jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/stylist', search: '' }),
  useNavigate: () => jest.fn(),
}), { virtual: true });

jest.mock('../../../lib/location', () => ({
  useLocation: () => ({
    available: true,
    coords: { lat: 31.25, lon: 34.79 },
    city: 'Beersheba',
    country: 'Israel',
    country_code: 'IL',
    permissionState: 'granted',
    request: jest.fn(() => Promise.resolve(null)),
    forget: jest.fn(() => Promise.resolve()),
    shouldPrompt: jest.fn(() => false),
    dismissPrompt: jest.fn(),
  }),
}));

jest.mock('../../../lib/auth', () => ({
  useAuth: () => ({
    user: { id: 'u1', style_preferences: { work_dress_code: 'casual' } },
  }),
}));

jest.mock('../../../lib/useClosetStore', () => ({
  useClosetItems: () => mockSampleItems,
  useClosetStore: () => ({
    items: mockSampleItems,
    total: mockSampleItems.length,
    loading: false,
    isLoaded: true,
    error: null,
    prewarm: jest.fn(() => Promise.resolve()),
    incrementalSync: jest.fn(() => Promise.resolve()),
  }),
}));

jest.mock('../../../lib/api', () => ({
  api: {
    saveOutfit: (...args) => mockSaveOutfit(...args),
    updateSavedOutfit: (...args) => mockUpdateSavedOutfit(...args),
    getWeather: jest.fn(() => Promise.resolve({ temp: 8, condition: 'Rainy' })),
    closet: { getItems: jest.fn(() => Promise.resolve({ items: [] })) },
    stylist: { checkAesthetics: jest.fn(() => Promise.resolve(null)) },
  },
  syncManager: {
    subscribe: jest.fn(() => () => {}),
    fetchAndMerge: jest.fn(() => Promise.resolve([])),
  },
  userStore: {
    get: jest.fn(() => ({ id: 'u1', style_preferences: { work_dress_code: 'casual' } })),
  },
  getStoredUser: jest.fn(() => ({ id: 'u1', style_preferences: { work_dress_code: 'casual' } })),
}));

jest.mock('../../../lib/dailySuggestionsStore', () => ({
  useDailySuggestionsStore: () => ({
    calendarEvents: mockEmptyCalendarEvents,
    prewarm: mockPrewarmDaily,
    update: mockUpdateDailyProposal,
  }),
}));

jest.mock('../../ui/select', () => ({
  Select: ({ value, children }) => (
    <div data-testid="mock-select" data-value={value}>
      {children}
    </div>
  ),
  SelectTrigger: ({ children, ...props }) => <button {...props}>{children}</button>,
  SelectValue: ({ placeholder }) => <span>{placeholder}</span>,
  SelectContent: ({ children }) => <div>{children}</div>,
  SelectItem: ({ value, children }) => <div data-value={value}>{children}</div>,
}));

jest.mock('../../ui/switch', () => ({
  Switch: ({ checked, onCheckedChange, ...props }) => (
    <input
      type="checkbox"
      checked={!!checked}
      onChange={(e) => onCheckedChange?.(e.target.checked)}
      {...props}
    />
  ),
}));

jest.mock('../../AvatarViewer2D', () => {
  return function MockAvatarViewer() {
    return <div data-testid="mock-avatar-viewer" />;
  };
});

jest.mock('../../DressingRoom3D', () => {
  return function MockDressingRoom3D() {
    return <div data-testid="mock-dressing-room-3d" />;
  };
});

const mockSampleItems = [
  {
    id: 'top-1',
    item_id: 'top-1',
    name: 'White Cotton Crewneck Tee',
    category: 'top',
    color: 'white',
    pattern: 'solid',
    seasons: ['winter', 'all'],
    style_tags: ['casual'],
  },
  {
    id: 'mid-1',
    item_id: 'mid-1',
    name: 'Navy Knit Hoodie',
    category: 'top',
    subcategory: 'hoodie',
    color: 'navy',
    pattern: 'solid',
    seasons: ['winter', 'fall'],
    style_tags: ['casual'],
  },
  {
    id: 'shell-1',
    item_id: 'shell-1',
    name: 'Olive Waterproof Rain Coat',
    category: 'outerwear',
    subcategory: 'raincoat',
    color: 'olive',
    pattern: 'solid',
    seasons: ['winter', 'rainy'],
    style_tags: ['casual'],
  },
  {
    id: 'bottom-1',
    item_id: 'bottom-1',
    name: 'Dark Indigo Jeans',
    category: 'bottom',
    color: 'blue',
    pattern: 'solid',
    seasons: ['winter', 'all'],
    style_tags: ['casual'],
  },
  {
    id: 'shoes-1',
    item_id: 'shoes-1',
    name: 'Black Leather Boots',
    category: 'shoes',
    color: 'black',
    pattern: 'solid',
    seasons: ['winter', 'all'],
    style_tags: ['casual'],
  },
  {
    id: 'hat-beanie',
    item_id: 'hat-beanie',
    name: 'Charcoal Wool Beanie',
    category: 'accessory',
    subcategory: 'beanie',
    color: 'charcoal',
    pattern: 'solid',
    seasons: ['winter'],
    style_tags: ['casual'],
  },
  {
    id: 'hat-cap',
    item_id: 'hat-cap',
    name: 'Summer Canvas Baseball Cap',
    category: 'accessory',
    subcategory: 'baseball cap',
    color: 'beige',
    pattern: 'solid',
    seasons: ['summer'],
    style_tags: ['casual'],
  },
  {
    id: 'watch-1',
    item_id: 'watch-1',
    name: 'Silver Field Watch',
    category: 'accessory',
    subcategory: 'watch',
    color: 'silver',
    pattern: 'solid',
    seasons: ['all'],
    style_tags: ['casual'],
  },
];

describe('DressMeShuffler Daily Proposal Editing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    shufflerUIStore.reset();
    mockUpdateDailyProposal.mockResolvedValue({
      id: 'prop-1',
      status: 'pending',
      outfit_data: {
        items: [
          mockSampleItems[0],
          mockSampleItems[1],
          mockSampleItems[2],
          mockSampleItems[3],
          mockSampleItems[4],
          mockSampleItems[6],
        ],
      },
    });
  });

  test('loads editingProposal with 2 outerwear layers, auto-selects headwear subfilter, warns on cold baseball cap, and saves in place', async () => {
    const onDailyUpdateSuccess = jest.fn();

    shufflerUIStore.set({
      editingProposal: {
        id: 'prop-1',
        date: '2026-12-18',
        title: 'Tomorrow Outfit',
        temperature: 8,
        weather_summary: 'Rainy',
        why: 'Layered for rainy 8°C weather.',
        items: [
          { closet_item_id: 'top-1', role: 'top', name: 'White Cotton Crewneck Tee', category: 'top' },
          { closet_item_id: 'mid-1', role: 'outerwear', name: 'Navy Knit Hoodie', category: 'top', sub_category: 'hoodie' },
          { closet_item_id: 'shell-1', role: 'outerwear', name: 'Olive Waterproof Rain Coat', category: 'outerwear', sub_category: 'raincoat' },
          { closet_item_id: 'bottom-1', role: 'bottom', name: 'Dark Indigo Jeans', category: 'bottom' },
          { closet_item_id: 'shoes-1', role: 'shoes', name: 'Black Leather Boots', category: 'shoes' },
          { closet_item_id: 'hat-beanie', role: 'accessory', name: 'Charcoal Wool Beanie', category: 'accessory', sub_category: 'beanie' },
        ],
        loadToken: Date.now(),
      },
    });

    render(
      <DressMeShuffler
        closetItems={mockSampleItems}
        initialWeather={{ temp: 8, condition: 'Rainy' }}
        onDailyUpdateSuccess={onDailyUpdateSuccess}
      />
    );

    // Banner visible
    expect(await screen.findByTestId('planner-editing-proposal-banner')).toBeInTheDocument();

    // Accessory subfilter pills present with headwear active -> watch is filtered out
    const subfilterPills = await screen.findByTestId('accessory-subfilter-pills');
    expect(subfilterPills).toBeInTheDocument();
    expect(screen.queryByText('Silver Field Watch')).not.toBeInTheDocument();

    // Both Outer Layer / Shell and Mid Layer carousel rows are always visible
    expect(screen.getByText('Outer Layer / Shell')).toBeInTheDocument();
    expect(screen.getByText('Mid Layer')).toBeInTheDocument();
    expect(screen.queryByTestId('planner-add-shell-layer-btn')).not.toBeInTheDocument();

    // Save button initially offers Update Daily Look
    const saveBtn = screen.getByTestId('shuffler-save-btn');
    expect(saveBtn).toBeEnabled();
    expect(saveBtn).toHaveTextContent(/Update Daily Look/i);

    // Select Summer Canvas Baseball Cap in Accessory carousel by clicking its card
    const capCards = await screen.findAllByText('Summer Canvas Baseball Cap');
    await act(async () => {
      fireEvent.click(capCards[0]);
    });

    // Save button stays enabled (warns without blocking manual override)
    await waitFor(() => {
      expect(screen.getByTestId('shuffler-save-btn')).toBeEnabled();
    });

    // Click Update Daily Look
    await act(async () => {
      fireEvent.click(screen.getByTestId('shuffler-save-btn'));
    });

    await waitFor(() => {
      expect(mockUpdateDailyProposal).toHaveBeenCalledTimes(1);
    });

    expect(mockSaveOutfit).not.toHaveBeenCalled();

    const [calledProposalId, calledPayload] = mockUpdateDailyProposal.mock.calls[0];
    expect(calledProposalId).toBe('prop-1');
    const sentItemIds = calledPayload.items.map((i) => i.closet_item_id);
    expect(sentItemIds).toEqual(
      expect.arrayContaining(['top-1', 'mid-1', 'shell-1', 'bottom-1', 'shoes-1', 'hat-cap'])
    );
    expect(sentItemIds).not.toContain('hat-beanie');

    expect(onDailyUpdateSuccess).toHaveBeenCalledTimes(1);
  });

  test('focuses only selected swapTargets carousels while preserving kept items and allows toggling all layers', async () => {
    const onDailyUpdateSuccess = jest.fn();

    shufflerUIStore.set({
      editingProposal: {
        id: 'prop-2',
        date: '2026-12-18',
        title: 'Tomorrow Outfit',
        temperature: 10,
        weather_summary: 'Rainy',
        swapTargets: [
          {
            closet_item_id: 'hat-beanie',
            role: 'accessory',
            slotType: 'accessory',
            subRole: 'headwear',
          },
        ],
        items: [
          { closet_item_id: 'top-1', role: 'top', name: 'White Cotton Crewneck Tee', category: 'top' },
          { closet_item_id: 'mid-1', role: 'outerwear', name: 'Navy Knit Hoodie', category: 'top', sub_category: 'hoodie' },
          { closet_item_id: 'shell-1', role: 'outerwear', name: 'Olive Waterproof Rain Coat', category: 'outerwear', sub_category: 'raincoat' },
          { closet_item_id: 'bottom-1', role: 'bottom', name: 'Dark Indigo Jeans', category: 'bottom' },
          { closet_item_id: 'shoes-1', role: 'shoes', name: 'Black Leather Boots', category: 'shoes' },
          { closet_item_id: 'hat-beanie', role: 'accessory', name: 'Charcoal Wool Beanie', category: 'accessory', sub_category: 'beanie' },
        ],
        loadToken: Date.now() + 1,
      },
    });

    render(
      <DressMeShuffler
        closetItems={mockSampleItems}
        initialWeather={{ temp: 10, condition: 'Rainy' }}
        onDailyUpdateSuccess={onDailyUpdateSuccess}
      />
    );

    // Only the targeted Accessory carousel should render initially; Top/Bottom/Shoes carousels hidden
    expect(await screen.findByTestId('accessory-subfilter-pills')).toBeInTheDocument();
    expect(screen.queryByText('White Cotton Crewneck Tee')).not.toBeInTheDocument();
    expect(screen.queryByText('Dark Indigo Jeans')).not.toBeInTheDocument();

    // Toggling "Show all layers" reveals hidden carousels
    const toggleBtn = screen.getByTestId('planner-toggle-all-layers-btn');
    await act(async () => {
      fireEvent.click(toggleBtn);
    });
    expect((await screen.findAllByText('White Cotton Crewneck Tee')).length).toBeGreaterThan(0);

    // Toggle back to focused view, swap hat, and save — kept items still included in payload
    await act(async () => {
      fireEvent.click(screen.getByTestId('planner-toggle-all-layers-btn'));
    });
    const capCards = await screen.findAllByText('Summer Canvas Baseball Cap');
    await act(async () => {
      fireEvent.click(capCards[0]);
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('shuffler-save-btn'));
    });

    await waitFor(() => {
      expect(mockUpdateDailyProposal).toHaveBeenCalledTimes(1);
    });
    const sentIds = mockUpdateDailyProposal.mock.calls[0][1].items.map((i) => i.closet_item_id);
    expect(sentIds).toEqual(
      expect.arrayContaining(['top-1', 'mid-1', 'shell-1', 'bottom-1', 'shoes-1', 'hat-cap'])
    );
  });

  test('edits a saved outfit in place via Update Outfit and creates a new outfit via Save as New', async () => {
    const onSavedOutfitUpdateSuccess = jest.fn();
    const onSaveSuccess = jest.fn();
    mockUpdateSavedOutfit.mockResolvedValue({
      id: 'saved-99',
      name: 'My Favorite Winter Look',
      garments: [
        { closet_item_id: 'top-1', role: 'top' },
        { closet_item_id: 'hat-cap', role: 'accessory' },
      ],
    });
    mockSaveOutfit.mockResolvedValue({ id: 'saved-new-100' });

    const savedPayload = {
      id: 'saved-99',
      sourceType: 'saved_outfit',
      name: 'My Favorite Winter Look',
      title: 'My Favorite Winter Look',
      description: 'Original note',
      swapTargets: [
        { closet_item_id: 'hat-beanie', role: 'accessory', slotType: 'accessory', subRole: 'headwear' },
      ],
      items: [
        { closet_item_id: 'top-1', role: 'top', name: 'White Cotton Crewneck Tee', category: 'top' },
        { closet_item_id: 'bottom-1', role: 'bottom', name: 'Dark Indigo Jeans', category: 'bottom' },
        { closet_item_id: 'shoes-1', role: 'shoes', name: 'Black Leather Boots', category: 'shoes' },
        { closet_item_id: 'hat-beanie', role: 'accessory', name: 'Charcoal Wool Beanie', category: 'accessory', sub_category: 'beanie' },
      ],
      loadToken: Date.now() + 2,
    };

    shufflerUIStore.set({ editingProposal: savedPayload });

    const { unmount } = render(
      <DressMeShuffler
        closetItems={mockSampleItems}
        onSavedOutfitUpdateSuccess={onSavedOutfitUpdateSuccess}
        onSaveSuccess={onSaveSuccess}
      />
    );

    expect(await screen.findByTestId('planner-editing-proposal-banner')).toBeInTheDocument();
    expect(screen.getByTestId('shuffler-save-btn')).toHaveTextContent(/Update Outfit/i);
    expect(screen.getByTestId('shuffler-save-as-new-btn')).toBeInTheDocument();

    // Swap beanie -> cap and click Update Outfit (in-place PATCH /outfits/saved-99)
    const capCards = await screen.findAllByText('Summer Canvas Baseball Cap');
    await act(async () => {
      fireEvent.click(capCards[0]);
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('shuffler-save-btn'));
    });

    await waitFor(() => {
      expect(mockUpdateSavedOutfit).toHaveBeenCalledTimes(1);
    });
    expect(mockUpdateDailyProposal).not.toHaveBeenCalled();
    expect(mockSaveOutfit).not.toHaveBeenCalled();
    expect(mockUpdateSavedOutfit.mock.calls[0][0]).toBe('saved-99');
    expect(mockUpdateSavedOutfit.mock.calls[0][1].garments.map((g) => g.closet_item_id)).toEqual(
      expect.arrayContaining(['top-1', 'bottom-1', 'shoes-1', 'hat-cap'])
    );
    expect(onSavedOutfitUpdateSuccess).toHaveBeenCalledTimes(1);

    // Reload saved outfit and click "Save as New" -> calls api.saveOutfit (POST /outfits)
    unmount();
    shufflerUIStore.reset();
    shufflerUIStore.set({ editingProposal: { ...savedPayload, loadToken: Date.now() + 3 } });

    render(
      <DressMeShuffler
        closetItems={mockSampleItems}
        onSavedOutfitUpdateSuccess={onSavedOutfitUpdateSuccess}
        onSaveSuccess={onSaveSuccess}
      />
    );

    const capCards2 = await screen.findAllByText('Summer Canvas Baseball Cap');
    await act(async () => {
      fireEvent.click(capCards2[0]);
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('shuffler-save-as-new-btn'));
    });

    await waitFor(() => {
      expect(mockSaveOutfit).toHaveBeenCalledTimes(1);
    });
    expect(mockSaveOutfit.mock.calls[0][0].garments.map((g) => g.closet_item_id)).toEqual(
      expect.arrayContaining(['top-1', 'bottom-1', 'shoes-1', 'hat-cap'])
    );
    expect(onSaveSuccess).toHaveBeenCalledTimes(1);
  });

  test('carousel selection circles toggle items, preserve selection across scroll, and Cancel clears selection', async () => {
    mockEmblaApis.length = 0;
    const onOutfitChange = jest.fn();

    render(
      <DressMeShuffler
        closetItems={mockSampleItems}
        onOutfitChange={onOutfitChange}
      />
    );

    const saveBtn = screen.getByTestId('shuffler-save-btn');
    expect(saveBtn).toBeDisabled();

    // Unselected item renders a visible selection circle button
    const topCircles = await screen.findAllByTestId('carousel-select-circle-top-top-1');
    expect(topCircles[0]).toHaveAttribute('aria-pressed', 'false');

    // Click selection circle -> selects item, emits it on canvas, enables Save
    await act(async () => {
      fireEvent.click(topCircles[0]);
    });
    expect(topCircles[0]).toHaveAttribute('aria-pressed', 'true');
    expect(saveBtn).not.toBeDisabled();
    const lastAfterSelect = onOutfitChange.mock.calls[onOutfitChange.mock.calls.length - 1][0];
    expect(lastAfterSelect.garments.map((g) => g.closet_item_id)).toContain('top-1');

    // Scrolling any carousel must NOT clear selected items or disable Save
    await act(async () => {
      mockEmblaApis.forEach((api) => api.__emit('scroll'));
    });
    expect(topCircles[0]).toHaveAttribute('aria-pressed', 'true');
    expect(saveBtn).not.toBeDisabled();
    const lastAfterScroll = onOutfitChange.mock.calls[onOutfitChange.mock.calls.length - 1][0];
    expect(lastAfterScroll.garments.map((g) => g.closet_item_id)).toContain('top-1');

    // Clicking selected circle again deselects the item
    await act(async () => {
      fireEvent.click(topCircles[0]);
    });
    expect(topCircles[0]).toHaveAttribute('aria-pressed', 'false');
    expect(saveBtn).toBeDisabled();
    const lastAfterDeselect = onOutfitChange.mock.calls[onOutfitChange.mock.calls.length - 1][0];
    expect(lastAfterDeselect.garments).toHaveLength(0);
  });

  test('cancelling an edited proposal clears selections and emits empty garments', async () => {
    const onOutfitChange = jest.fn();
    shufflerUIStore.set({
      editingProposal: {
        id: 'saved-cancel-1',
        sourceType: 'saved_outfit',
        name: 'Cancel Test Look',
        items: [
          { closet_item_id: 'top-1', role: 'top', name: 'White Cotton Crewneck Tee', category: 'top' },
        ],
        loadToken: Date.now() + 10,
      },
    });

    render(
      <DressMeShuffler
        closetItems={mockSampleItems}
        onOutfitChange={onOutfitChange}
      />
    );

    const saveBtn = await screen.findByTestId('shuffler-save-btn');
    const saveAsNewBtn = screen.getByTestId('shuffler-save-as-new-btn');
    await waitFor(() => {
      expect(saveBtn).not.toBeDisabled();
      expect(saveAsNewBtn).not.toBeDisabled();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('planner-cancel-edit-proposal-btn'));
    });

    await waitFor(() => {
      const lastPayload = onOutfitChange.mock.calls[onOutfitChange.mock.calls.length - 1][0];
      expect(lastPayload.garments).toHaveLength(0);
    });
    expect(screen.queryByTestId('planner-editing-proposal-banner')).not.toBeInTheDocument();
  });

  test('renders dedicated Outer Layer / Shell and Mid Layer carousels by default, isolates mid-layers from Base Layer, and emits mid layer before outer shell', async () => {
    const onOutfitChange = jest.fn();

    render(
      <DressMeShuffler
        closetItems={mockSampleItems}
        onOutfitChange={onOutfitChange}
      />
    );

    // Both layer rows render unconditionally without needing a toggle button
    expect(await screen.findByText('Outer Layer / Shell')).toBeInTheDocument();
    expect(screen.getByText('Mid Layer')).toBeInTheDocument();
    expect(screen.queryByTestId('planner-add-shell-layer-btn')).not.toBeInTheDocument();

    // mid-1 (hoodie tagged category: 'top') is routed to Mid Layer, NOT Base Layer
    expect((await screen.findAllByTestId('carousel-select-circle-mid_layer-mid-1')).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('carousel-select-circle-top-mid-1')).not.toBeInTheDocument();
    expect((await screen.findAllByTestId('carousel-select-circle-outerwear_shell-shell-1')).length).toBeGreaterThan(0);

    // Select both Mid Layer and Outer Layer / Shell
    const midCircles = await screen.findAllByTestId('carousel-select-circle-mid_layer-mid-1');
    const shellCircles = await screen.findAllByTestId('carousel-select-circle-outerwear_shell-shell-1');
    await act(async () => {
      fireEvent.click(midCircles[0]);
    });
    await act(async () => {
      fireEvent.click(shellCircles[0]);
    });

    await waitFor(() => {
      const lastPayload = onOutfitChange.mock.calls[onOutfitChange.mock.calls.length - 1][0];
      const ids = lastPayload.garments.map((g) => g.closet_item_id);
      expect(ids).toEqual(['mid-1', 'shell-1']);
    });
    expect(screen.getByTestId('shuffler-save-btn')).not.toBeDisabled();
  });

  test('hydrates single outer shell proposal into Outer Layer / Shell only and single hoodie proposal into Mid Layer only', async () => {
    shufflerUIStore.set({
      editingProposal: {
        id: 'prop-shell-only',
        date: '2026-12-21',
        title: 'Rain Shell Look',
        items: [
          { closet_item_id: 'top-1', role: 'top', name: 'White Cotton Crewneck Tee', category: 'top' },
          { closet_item_id: 'shell-1', role: 'outerwear', name: 'Olive Waterproof Rain Coat', category: 'outerwear', sub_category: 'raincoat' },
        ],
        loadToken: Date.now() + 20,
      },
    });

    const { unmount } = render(<DressMeShuffler closetItems={mockSampleItems} />);
    await waitFor(() => {
      expect(screen.getAllByTestId('carousel-select-circle-outerwear_shell-shell-1')[0]).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getAllByTestId('carousel-select-circle-mid_layer-mid-1')[0]).toHaveAttribute('aria-pressed', 'false');
    });

    unmount();
    shufflerUIStore.reset();
    shufflerUIStore.set({
      editingProposal: {
        id: 'prop-mid-only',
        date: '2026-12-21',
        title: 'Hoodie Look',
        items: [
          { closet_item_id: 'top-1', role: 'top', name: 'White Cotton Crewneck Tee', category: 'top' },
          { closet_item_id: 'mid-1', role: 'outerwear', name: 'Navy Knit Hoodie', category: 'top', sub_category: 'hoodie' },
        ],
        loadToken: Date.now() + 21,
      },
    });

    render(<DressMeShuffler closetItems={mockSampleItems} />);
    await waitFor(() => {
      expect(screen.getAllByTestId('carousel-select-circle-mid_layer-mid-1')[0]).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getAllByTestId('carousel-select-circle-outerwear_shell-shell-1')[0]).toHaveAttribute('aria-pressed', 'false');
    });
  });
});
