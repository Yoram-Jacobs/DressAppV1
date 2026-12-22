import {
  normalizeSandboxCategory,
  resolveSandboxSlot,
  getListingSlotFlags,
  getDefaultSandboxTab,
  categorizeClosetForSandbox,
  buildManualPiecesMap,
  buildManualSelectedPieces,
  extractSandboxColors,
  resolveCompletedLookPieces,
  buildCompletedLookPiecesMap,
  extractCompletedLookColors,
  buildCompleteOutfitRequest,
  buildManualLookSavePayload,
  buildCompletedLookSavePayload,
  buildSandbox3DOutfit,
} from '@dressapp/api-client';

const closetItems = [
  { id: 't1', title: 'White Tee', category: 'shirt', color: 'white', image_url: 'https://cdn/t1.png' },
  { id: 'd1', title: 'Midi Dress', category: 'dress', color: 'red', image_url: 'https://cdn/d1.png' },
  { id: 'o1', title: 'Denim Jacket', category: 'jacket', color: 'blue', image_url: 'https://cdn/o1.png' },
  { id: 'b1', title: 'Navy Chinos', category: 'trousers', color: 'navy', image_url: 'https://cdn/b1.png' },
  { id: 's1', title: 'Loafers', category: 'footwear', color: 'black', image_url: 'https://cdn/s1.png' },
];

const listingItem = {
  id: 'lst-1',
  title: 'Grey Wool Blazer',
  category: 'blazer',
  color: 'grey',
  price: 120,
  image_url: 'https://cdn/lst1.png',
};

describe('sandboxModel (@dressapp/api-client)', () => {
  test('normalizeSandboxCategory, slot flags, and platform default tabs', () => {
    expect(normalizeSandboxCategory('T-Shirt')).toBe('top');
    expect(normalizeSandboxCategory('trousers')).toBe('bottom');
    expect(normalizeSandboxCategory('footwear')).toBe('shoes');
    expect(normalizeSandboxCategory('blazer')).toBe('outerwear');
    expect(normalizeSandboxCategory('beanie')).toBe('headwear');
    expect(normalizeSandboxCategory('tote bag')).toBe('accessory');

    expect(getListingSlotFlags(listingItem)).toEqual({
      listingNormCat: 'outerwear',
      isListingBaseTop: false,
      isListingOuterwear: true,
      isListingBottom: false,
      isListingShoe: false,
    });
    expect(getDefaultSandboxTab(listingItem, { pluralKeys: true })).toBe('tops');
    expect(getDefaultSandboxTab(listingItem, { pluralKeys: false })).toBe('top');
    expect(getDefaultSandboxTab({ category: 'shirt' }, { pluralKeys: true })).toBe('bottoms');
    expect(getDefaultSandboxTab({ category: 'shirt' }, { pluralKeys: false })).toBe('bottom');
  });

  test('categorizeClosetForSandbox splits into 4 distinct slots with dress under tops', () => {
    const slots = categorizeClosetForSandbox(closetItems);
    expect(slots.tops.map((i) => i.id)).toEqual(['t1', 'd1']);
    expect(slots.outerwear.map((i) => i.id)).toEqual(['o1']);
    expect(slots.bottoms.map((i) => i.id)).toEqual(['b1']);
    expect(slots.shoes.map((i) => i.id)).toEqual(['s1']);
  });

  test('manual pieces map, selection array, and deduplicated colors', () => {
    const leanMap = buildManualPiecesMap({
      listingItem,
      selectedTop: closetItems[0],
      selectedBottom: closetItems[3],
      includeFullItem: false,
    });
    expect(leanMap.outerwear.is_listing).toBe(true);
    expect(leanMap.outerwear.image_url).toBeUndefined();
    expect(leanMap.top.id).toBe('t1');

    const fullMap = buildManualPiecesMap({
      listingItem,
      selectedTop: closetItems[0],
      includeFullItem: true,
    });
    expect(fullMap.outerwear.image_url).toBe('https://cdn/lst1.png');
    expect(fullMap.top.color).toBe('white');

    const selected = buildManualSelectedPieces({
      listingItem,
      selectedTop: closetItems[0],
      selectedBottom: closetItems[3],
      onClearTop: () => {},
    });
    expect(selected.map((s) => s.isListing)).toEqual([true, false, false]);
    expect(extractSandboxColors(selected)).toEqual([
      { name: 'grey' },
      { name: 'white' },
      { name: 'navy' },
    ]);
  });

  test('completed look resolution, avatar map, and colors always keep listing in slot', () => {
    const look = {
      name: 'Smart Layered',
      why: 'Balanced tones.',
      color_palette: ['#111111'],
      items: [
        { closet_item_id: 't1', role: 'top', title: 'White Tee' },
        { closet_item_id: 'b1', role: 'bottom', title: 'Navy Chinos' },
      ],
    };
    const resolved = resolveCompletedLookPieces(look, closetItems, listingItem);
    expect(resolved.map((r) => r.id)).toEqual(['lst-1', 't1', 'b1']);
    expect(resolved[0].is_listing).toBe(true);

    const map = buildCompletedLookPiecesMap(look, closetItems, listingItem, {
      includeFullItem: true,
    });
    expect(map.outerwear.id).toBe('lst-1');
    expect(map.outerwear.is_listing).toBe(true);
    expect(map.top.image_url).toBe('https://cdn/t1.png');

    expect(extractCompletedLookColors(look, resolved, closetItems, listingItem)).toEqual([
      { name: '#111111' },
      { name: 'grey' },
      { name: 'white' },
      { name: 'navy' },
    ]);
  });

  test('request, save payloads, and 3D outfit handoff builders', () => {
    expect(
      buildCompleteOutfitRequest({
        listingItem,
        selectedTop: closetItems[0],
        selectedBottom: closetItems[3],
        limit: 3,
      })
    ).toEqual({ listingId: 'lst-1', itemIds: ['t1', 'b1'], limit: 3 });

    const manualPieces = buildManualSelectedPieces({ listingItem, selectedTop: closetItems[0] });
    const manualSave = buildManualLookSavePayload({
      listingItem,
      manualSelectedPieces: manualPieces,
      description: 'Free canvas',
      date: '2026-12-20',
    });
    expect(manualSave.source_workflow).toBe('outfit_canvas');
    expect(manualSave.garments[0].closet_item_id).toBeNull();
    expect(manualSave.garments[1].closet_item_id).toBe('t1');

    const look = { name: 'Boardroom Chic', why: 'Clean tailoring.' };
    const resolved = resolveCompletedLookPieces(
      { items: [{ closet_item_id: 't1', role: 'top' }] },
      closetItems,
      listingItem
    );
    const completedSave = buildCompletedLookSavePayload({
      look,
      listingItem,
      resolvedItemsList: resolved,
      date: '2026-12-20',
    });
    expect(completedSave.source_workflow).toBe('complete_outfit');
    expect(completedSave.name).toBe('Boardroom Chic');

    const sandbox3D = buildSandbox3DOutfit({
      source: 'sandbox',
      listingItem,
      manualSelectedPieces: manualPieces,
    });
    expect(sandbox3D.name).toBe('Grey Wool Blazer');
    expect(sandbox3D.garments[0].is_listing).toBe(true);

    const results3D = buildSandbox3DOutfit({
      source: 'results',
      currentLook: look,
      resolvedItemsList: resolved,
    });
    expect(results3D.name).toBe('Boardroom Chic');
    expect(results3D.garments).toBe(resolved);
  });

  test('preserves mid_layer role without overwriting outerwear in completed, saved, and 3D payloads', () => {
    const hoodie = { id: 'm1', title: 'Grey Hoodie', category: 'mid_layer', color: 'grey', image_url: 'https://cdn/m1.png' };
    const coat = { id: 'o2', title: 'Rain Jacket', category: 'outer_layer', color: 'black', image_url: 'https://cdn/o2.png' };
    const withLayers = [...closetItems, hoodie, coat];

    const slots = categorizeClosetForSandbox(withLayers);
    expect(slots.midLayers.map((i) => i.id)).toEqual(['m1']);
    expect(slots.outerwear.map((i) => i.id)).toEqual(['o1', 'o2']);

    const manualSelected = buildManualSelectedPieces({
      listingItem: coat,
      selectedMidLayer: hoodie,
      selectedTop: closetItems[0],
    });
    const manualSave = buildManualLookSavePayload({
      listingItem: coat,
      manualSelectedPieces: manualSelected,
      date: '2026-12-22',
    });
    expect(manualSave.garments.find((g) => g.title === 'Grey Hoodie')?.role).toBe('mid_layer');
    expect(manualSave.garments.find((g) => g.title === 'Rain Jacket')?.role).toBe('outerwear');

    const sandbox3D = buildSandbox3DOutfit({
      source: 'sandbox',
      listingItem: coat,
      manualSelectedPieces: manualSelected,
    });
    expect(sandbox3D.garments.find((g) => g.id === 'm1')?.role).toBe('mid_layer');

    const look = {
      name: 'Layered Rain Look',
      items: [
        { closet_item_id: 'm1', role: 'outerwear', title: 'Grey Hoodie' },
        { closet_item_id: 'o2', role: 'outerwear', title: 'Rain Jacket', is_listing: true },
      ],
    };
    const resolved = resolveCompletedLookPieces(look, withLayers, coat);
    expect(resolved.find((r) => r.id === 'm1')?.role).toBe('mid_layer');
    const map = buildCompletedLookPiecesMap(look, withLayers, coat);
    expect(map.mid_layer?.id).toBe('m1');
    expect(map.outerwear?.id).toBe('o2');

    // Listing itself is a mid_layer hoodie: must stay under mid_layer without duplicating into outerwear
    expect(resolveSandboxSlot(hoodie)).toBe('mid_layer');
    const hoodieLook = {
      name: 'Hoodie Listing Look',
      items: [
        { closet_item_id: 'm1', role: 'outerwear', title: 'Grey Hoodie', is_listing: true },
        { closet_item_id: 'o2', role: 'outerwear', title: 'Rain Jacket' },
      ],
    };
    const hoodieResolved = resolveCompletedLookPieces(hoodieLook, withLayers, hoodie);
    expect(hoodieResolved.find((r) => r.id === 'm1')?.role).toBe('mid_layer');
    const hoodieMap = buildCompletedLookPiecesMap(hoodieLook, withLayers, hoodie);
    expect(hoodieMap.mid_layer?.id).toBe('m1');
    expect(hoodieMap.mid_layer?.is_listing).toBe(true);
    expect(hoodieMap.outerwear?.id).toBe('o2');
    expect(hoodieMap.outerwear?.is_listing).toBe(false);
  });
});
