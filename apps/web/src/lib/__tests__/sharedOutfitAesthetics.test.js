import {
  createOutfitEvaluationClient,
  normalizeEvaluationPayloadItems,
  presentOutfitAestheticNotice,
  replaceOutfitPiece,
  resolveGarmentSlot,
} from '@dressapp/api-client';

describe('shared outfitAesthetics & outfitComposition (ADR-0015)', () => {
  test('normalizeEvaluationPayloadItems preserves all garment metadata fields', () => {
    const items = normalizeEvaluationPayloadItems(
      [{ id: 'g1', role: 'footwear' }],
      [
        {
          id: 'g1',
          title: 'White Sneakers',
          category: 'Footwear',
          colors: ['white', 'navy'],
          cut: 'low-top',
          silhouette: 'streamlined',
          sleeve_length: 'none',
          avatar_fit: { fit_level: 'regular' },
        },
      ]
    );
    expect(items).toHaveLength(1);
    expect(items[0].role).toBe('shoes');
    expect(items[0].colors).toEqual(['white', 'navy']);
    expect(items[0].cut).toBe('low-top');
    expect(items[0].silhouette).toBe('streamlined');
    expect(items[0].sleeve_length).toBe('none');
    expect(items[0].fit).toBe('regular');
  });

  test('createOutfitEvaluationClient caches, evicts LRU, and deduplicates in-flight calls', async () => {
    let calls = 0;
    const client = createOutfitEvaluationClient({
      maxEntries: 2,
      evaluateFn: async (payload) => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return { harmony_score: 90, itemsCount: payload.items.length, issues: [] };
      },
    });

    const a = [{ id: '1', role: 'top', title: 'Tee A' }];
    const b = [{ id: '2', role: 'top', title: 'Tee B' }];
    const c = [{ id: '3', role: 'top', title: 'Tee C' }];

    const [r1, r2] = await Promise.all([client.evaluate(a), client.evaluate(a)]);
    expect(calls).toBe(1);
    expect(r1).toEqual(r2);

    await client.evaluate(a);
    expect(calls).toBe(1);

    await client.evaluate(b);
    await client.evaluate(a); // refresh a as MRU
    await client.evaluate(c); // evicts b, keeps a & c
    expect(client.size()).toBe(2);

    await client.evaluate(a);
    expect(calls).toBe(3); // a stayed cached
    await client.evaluate(b);
    expect(calls).toBe(4); // b was evicted
  });

  test('presentOutfitAestheticNotice dedupes issues, resolves culprit pills, and localizes gap note', () => {
    const t = (key, opts) => {
      if (key === 'aesthetics.wardrobeGapAuto') return `GAP:${opts.title}:${opts.action}`;
      return opts?.defaultValue || key;
    };
    const vm = presentOutfitAestheticNotice(
      {
        issues: [
          {
            code: 'color_clash',
            title: 'Color Clash',
            message: 'Clashes',
            action: 'Swap',
            severity: 'warning',
            affected_item_ids: ['top-1'],
            affected_roles: ['top'],
          },
          {
            code: 'color_clash',
            title: 'Color Clash',
            message: 'Clashes',
            action: 'Swap',
            severity: 'critical',
            affected_item_ids: ['bot-1'],
            affected_roles: ['bottom'],
          },
        ],
        wardrobe_gap_note: 'Limited closet match (Color Clash): Swap',
      },
      {
        t,
        labelForRole: (r) => r.toUpperCase(),
        outfitItems: [
          { id: 'top-1', title: 'Neon Shirt' },
          { id: 'bot-1', title: 'Orange Pants' },
        ],
      }
    );

    expect(vm.issues).toHaveLength(1);
    expect(vm.hasCritical).toBe(true);
    expect(vm.issues[0].affectedItems.map((i) => i.label)).toEqual(['Neon Shirt', 'Orange Pants']);
    expect(vm.localizedGapNote).toBe('GAP:Color Clash:Swap');
  });

  test('replaceOutfitPiece respects lockedItemIds for Style Sandbox listing anchors', () => {
    const garments = [
      { id: 'listing-1', closet_item_id: 'listing-1', role: 'outerwear', is_listing: true },
      { id: 'coat-2', closet_item_id: 'coat-2', role: 'outerwear' },
    ];
    const { nextGarments } = replaceOutfitPiece(
      garments,
      'outerwear',
      { id: 'coat-3', closet_item_id: 'coat-3', name: 'Camel Coat', replaces_item_id: 'listing-1' },
      { lockedItemIds: ['listing-1'] }
    );
    expect(nextGarments.some((g) => g.id === 'listing-1')).toBe(true);
    expect(nextGarments.some((g) => g.id === 'coat-3')).toBe(true);
    expect(nextGarments.some((g) => g.id === 'coat-2')).toBe(false);
  });

  test('resolveGarmentSlot handles English, Hebrew, and Arabic garments', () => {
    expect(resolveGarmentSlot('item', '', 'נעליים לבנות')).toBe('shoes');
    expect(resolveGarmentSlot('accessory', '', 'כובע צמר')).toBe('headwear');
    expect(resolveGarmentSlot('item', '', 'معطف شتوي')).toBe('outerwear');
    expect(resolveGarmentSlot('item', '', 'חולצת פולו')).toBe('top');
  });
});
