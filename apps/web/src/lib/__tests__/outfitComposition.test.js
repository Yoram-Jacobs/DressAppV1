import {
  normalizeOutfitSlotRole,
  hydrateOutfitPieces,
  buildOutfitItemsMap,
  proposalToOutfit,
  replaceOutfitPiece,
  filterCompatibleClosetCandidates,
  buildOutfitSavePayload,
  buildDailyProposalUpdatePayload,
  extractOutfitDetailColors,
} from '../outfitComposition';
import {
  shufflerUIStore,
  requestShufflerSlotReplacement,
  clearShufflerSlotReplacement,
} from '../shufflerUIStore';

const closetItems = [
  {
    id: 'top-1',
    title: 'White Tee',
    category: 'top',
    color: 'white',
    image_url: 'https://cdn/top.png',
  },
  {
    id: 'hoodie-1',
    title: 'Navy Hoodie',
    category: 'top',
    sub_category: 'hoodie',
    color: 'navy',
    image_url: 'https://cdn/hoodie.png',
  },
  {
    id: 'bot-1',
    title: 'Blue Jeans',
    category: 'bottom',
    color: 'blue',
    image_url: 'https://cdn/jeans.png',
  },
  {
    id: 'hat-1',
    title: 'Wool Beanie',
    category: 'accessory',
    sub_category: 'beanie',
    color: 'charcoal',
    image_url: 'https://cdn/beanie.png',
  },
  {
    id: 'hat-2',
    title: 'Cotton Cap',
    category: 'accessory',
    sub_category: 'baseball cap',
    color: 'beige',
    image_url: 'https://cdn/cap.png',
  },
  {
    id: 'watch-1',
    title: 'Silver Watch',
    category: 'accessory',
    sub_category: 'watch',
    color: 'silver',
    image_url: 'https://cdn/watch.png',
  },
];

describe('outfitComposition', () => {
  test('normalizeOutfitSlotRole maps aliases canonically', () => {
    expect(normalizeOutfitSlotRole('footwear')).toBe('shoes');
    expect(normalizeOutfitSlotRole('Shoe')).toBe('shoes');
    expect(normalizeOutfitSlotRole('full-body')).toBe('dress');
    expect(normalizeOutfitSlotRole('one piece')).toBe('dress');
    expect(normalizeOutfitSlotRole('outer_layer')).toBe('outerwear');
    expect(normalizeOutfitSlotRole('Jacket')).toBe('outerwear');
    expect(normalizeOutfitSlotRole('top')).toBe('top');
  });

  test('hydrateOutfitPieces and buildOutfitItemsMap support indexed and role keys', () => {
    const raw = [
      { closet_item_id: 'top-1', role: 'top' },
      { closet_item_id: 'bot-1', role: 'bottom' },
    ];
    const hydrated = hydrateOutfitPieces(raw, closetItems);
    expect(hydrated[0].title).toBe('White Tee');
    expect(hydrated[0].image_url).toBe('https://cdn/top.png');

    const indexed = buildOutfitItemsMap(raw, closetItems, { indexedKeys: true });
    expect(Object.keys(indexed)).toEqual(['top_0', 'bottom_1']);

    const keyedByRole = buildOutfitItemsMap(raw, closetItems, { indexedKeys: false });
    expect(Object.keys(keyedByRole)).toEqual(['top', 'bottom']);
  });

  test('extractOutfitDetailColors pulls colors from garment or closet fallback', () => {
    const colors = extractOutfitDetailColors(
      [{ closet_item_id: 'top-1' }, { closet_item_id: 'bot-1', color: 'indigo' }],
      closetItems
    );
    expect(colors).toEqual([{ name: 'white' }, { name: 'indigo' }]);
  });

  test('proposalToOutfit shapes daily proposal with aesthetic_evaluation', () => {
    const evalObj = { harmony_score: 91, is_aesthetic_pass: true, issues: [] };
    const outfit = proposalToOutfit(
      {
        id: 'prop-99',
        title: 'Crisp Look',
        description: 'Great pairing.',
        date: '2026-12-20',
        harmony_score: 91,
        aesthetic_evaluation: evalObj,
        items: [{ closet_item_id: 'top-1', role: 'top' }],
      },
      closetItems
    );
    expect(outfit.isDailyProposal).toBe(true);
    expect(outfit.harmony_score).toBe(91);
    expect(outfit.aesthetic_evaluation).toBe(evalObj);
    expect(outfit.garments[0].title).toBe('White Tee');
  });

  test('replaceOutfitPiece handles regular swap, replaces_item_id, base layer addition, and accessory sub-role', () => {
    // 1. Regular slot swap
    const base = [
      { closet_item_id: 'hoodie-1', role: 'top', title: 'Navy Hoodie' },
      { closet_item_id: 'bot-1', role: 'bottom', title: 'Blue Jeans' },
    ];
    const regular = replaceOutfitPiece(base, 'top', { id: 'top-1' }, { closetItems });
    expect(regular.isBaseLayerAddition).toBe(false);
    expect(regular.nextGarments.map((g) => g.closet_item_id)).toEqual(['top-1', 'bot-1']);

    // 2. Missing base layer demotes mid-layer hoodie to outerwear and adds tee as top
    const layered = replaceOutfitPiece(
      base,
      'top',
      { id: 'top-1', action_type: 'add' },
      { issue: { code: 'missing_base_layer' }, closetItems }
    );
    expect(layered.isBaseLayerAddition).toBe(true);
    const hoodie = layered.nextGarments.find((g) => g.closet_item_id === 'hoodie-1');
    const tee = layered.nextGarments.find((g) => g.closet_item_id === 'top-1');
    expect(hoodie.role).toBe('outerwear');
    expect(tee.role).toBe('top');

    // 3. Accessory sub-role swap only replaces matching sub-role
    const detectSub = (doc) => {
      const txt = `${doc.sub_category || ''} ${doc.title || ''}`.toLowerCase();
      if (txt.includes('watch')) return 'watch';
      if (txt.includes('beanie') || txt.includes('cap')) return 'headwear';
      return 'accessory';
    };
    const withAccs = [
      { closet_item_id: 'hat-1', role: 'accessory' },
      { closet_item_id: 'watch-1', role: 'accessory' },
    ];
    const accSwap = replaceOutfitPiece(
      withAccs,
      'headwear',
      { id: 'hat-2' },
      { closetItems, detectAccessoryRoleFn: detectSub }
    );
    expect(accSwap.nextGarments.map((g) => g.closet_item_id)).toEqual(['hat-2', 'watch-1']);

    // 4. Explicit replaces_item_id
    const explicit = replaceOutfitPiece(
      withAccs,
      'accessory',
      { id: 'hat-2', replaces_item_id: 'watch-1' },
      { closetItems }
    );
    expect(explicit.nextGarments.map((g) => g.closet_item_id)).toEqual(['hat-1', 'hat-2']);
  });

  test('filterCompatibleClosetCandidates filters by role/sub-role and exclusions', () => {
    const detectSub = (doc) => {
      if (doc.sub_category === 'watch') return 'watch';
      if (doc.sub_category === 'beanie' || doc.sub_category === 'baseball cap') return 'headwear';
      return 'accessory';
    };
    const cands = filterCompatibleClosetCandidates(closetItems, 'headwear', {
      excludeIds: ['hat-1'],
      detectAccessoryRoleFn: detectSub,
    });
    expect(cands.map((c) => c.id)).toEqual(['hat-2']);
  });

  test('buildOutfitSavePayload and buildDailyProposalUpdatePayload normalize payloads', () => {
    const savePayload = buildOutfitSavePayload({
      name: 'Morning Look',
      description: 'Easy everyday set.',
      sourceWorkflow: 'scheduled',
      prompt: 'casual',
      items: [{ item: closetItems[0], role: 'top' }],
      closetItems,
      date: '2026-12-20',
      time: '08:00',
    });
    expect(savePayload.garments[0]).toEqual({
      closet_item_id: 'top-1',
      role: 'top',
      title: 'White Tee',
      image_url: 'https://cdn/top.png',
    });
    expect(savePayload.usage.date).toBe('2026-12-20');

    const updatePayload = buildDailyProposalUpdatePayload(
      [
        { closet_item_id: 'top-1', role: 'top' },
        { closet_item_id: 'hat-1', role: 'headwear' },
        { closet_item_id: 'bot-1', role: 'bottom' },
      ],
      { title: 'Updated Look' }
    );
    expect(updatePayload).toEqual({
      items: [
        { id: 'top-1', closet_item_id: 'top-1', role: 'top' },
        { id: 'hat-1', closet_item_id: 'hat-1', role: 'accessory' },
        { id: 'bot-1', closet_item_id: 'bot-1', role: 'bottom' },
      ],
      title: 'Updated Look',
    });
  });

  test('shufflerUIStore fixes weather key drift, persists shell/accessory keys, and manages declarative slot replacement', () => {
    shufflerUIStore.reset();
    expect(shufflerUIStore.getSnapshot()).toHaveProperty('weather', '');
    expect(shufflerUIStore.getSnapshot()).not.toHaveProperty('weatherSummary');
    expect(shufflerUIStore.getSnapshot()).toHaveProperty('pendingSlotReplacement', null);

    shufflerUIStore.set({
      weather: 'Rainy, 12°C',
      outerwearShellFocusIdx: 2,
      outerwearShellSelectedIdx: 1,
      includeOuterwearShell: true,
      accessorySubFilter: 'headwear',
    });
    const raw = JSON.parse(localStorage.getItem('dressapp_shuffler_store'));
    expect(raw.weather).toBe('Rainy, 12°C');
    expect(raw.outerwearShellFocusIdx).toBe(2);
    expect(raw.outerwearShellSelectedIdx).toBe(1);
    expect(raw.includeOuterwearShell).toBe(true);
    expect(raw.accessorySubFilter).toBe('headwear');

    requestShufflerSlotReplacement('top', { id: 'top-1' });
    const pending = shufflerUIStore.getSnapshot().pendingSlotReplacement;
    expect(pending.role).toBe('top');
    expect(pending.item).toEqual({ id: 'top-1' });
    expect(typeof pending.token).toBe('number');

    clearShufflerSlotReplacement();
    expect(shufflerUIStore.getSnapshot().pendingSlotReplacement).toBeNull();
  });
});
