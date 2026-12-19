import {
  KNOWN_WELCOME_MESSAGES,
  buildSuitcaseChatPayload,
  buildSuitcasePackPayload,
  extractMissingItems,
  formatRecommendationSource,
  getGroupedCategory,
  groupPackingListByCategory,
  separateModestyAndSafety,
} from '@dressapp/api-client';

describe('suitcaseModel (ADR-0014)', () => {
  test('getGroupedCategory maps canonical closet taxonomy slots on both Web and Mobile', () => {
    expect(getGroupedCategory('Base Layer')).toBe('top');
    expect(getGroupedCategory('Mid Layer')).toBe('top');
    expect(getGroupedCategory('Outer Layer / Shell')).toBe('outerwear');
    expect(getGroupedCategory('Full Body')).toBe('dress');
    expect(getGroupedCategory('Footwear')).toBe('shoes');
    expect(getGroupedCategory('Headwear')).toBe('accessory');

    const grouped = groupPackingListByCategory([
      { id: '1', category: 'Base Layer' },
      { id: '2', category: 'Outer Layer / Shell' },
      { id: '3', category: 'Headwear' },
    ]);
    expect(grouped.top).toHaveLength(1);
    expect(grouped.outerwear).toHaveLength(1);
    expect(grouped.accessory).toHaveLength(1);
  });

  test('separateModestyAndSafety handles pickpocket/alley warnings and Hebrew prefixes', () => {
    const raw =
      'הנחיות צניעות וקוד לבוש: יש לכסות כתפיים וברכיים במסגדים.\n' +
      'אזהרות בטיחות וביטחון: היזהרו מכייסים ומסמטאות חשוכות בלילה.';
    const { cultural, danger } = separateModestyAndSafety(null, null, raw);
    expect(cultural).toContain('כתפיים');
    expect(cultural).not.toContain('כייסים');
    expect(cultural).not.toContain('הנחיות צניעות');
    expect(danger).toContain('כייסים');
    expect(danger).not.toContain('כתפיים');
    expect(danger).not.toContain('אזהרות בטיחות');

    const street = separateModestyAndSafety(
      'Watch for pickpockets and scams in crowded alleys.',
      ''
    );
    expect(street.danger).toContain('pickpockets');
    expect(street.cultural).toBe('');
  });

  test('KNOWN_WELCOME_MESSAGES includes both Dutch and Korean', () => {
    const all = Array.from(KNOWN_WELCOME_MESSAGES);
    expect(all.some((s) => s.includes('Kofferassistent'))).toBe(true);
    expect(all.some((s) => s.includes('여행 가방 도우미'))).toBe(true);
  });

  test('extractMissingItems reads piece.description on missing outfit items', () => {
    const missing = extractMissingItems({
      missing_items: [],
      outfits: [
        {
          outfit_name: 'Rainy Walk',
          items: [{ role: 'outerwear', status: 'missing', description: 'Waterproof trench coat' }],
        },
      ],
    });
    expect(missing).toEqual([
      {
        role: 'outerwear',
        description: 'Waterproof trench coat',
        reason_needed: 'Required for Rainy Walk',
      },
    ]);
  });

  test('formatRecommendationSource matches exact Marketplace Suggestion string', () => {
    const t = (key, opts) => (key === 'suitcase.marketplaceSuggestion' ? 'הצעה מהשוק' : opts?.defaultValue || key);
    expect(formatRecommendationSource('Marketplace Suggestion', t)).toBe('הצעה מהשוק');
    expect(formatRecommendationSource('Marketplace Suggestion: Navy Hat', t)).toBe('הצעה מהשוק: Navy Hat');
  });

  test('buildSuitcaseChatPayload emits flat Pydantic schema without active_context nesting', () => {
    const payload = buildSuitcaseChatPayload({
      destinations: 'Paris, France',
      purpose: 'business',
      preferredStyle: 'smart casual',
      departureTime: '2026-12-20T09:00:00Z',
      returnTime: '2026-12-24T20:00:00Z',
      notes: 'Evening gala',
      message: 'Swap blazer',
      language: 'en',
    });
    expect(payload).toEqual({
      destinations: 'Paris, France',
      purpose: 'business',
      preferred_style: 'smart casual',
      departure_time: '2026-12-20T09:00:00Z',
      return_time: '2026-12-24T20:00:00Z',
      notes: 'Evening gala',
      message: 'Swap blazer',
      language: 'en',
    });
    expect(payload.active_context).toBeUndefined();
  });

  test('buildSuitcasePackPayload preserves current_outfits and current_packing_list', () => {
    const outfits = [{ outfit_name: 'Day 1', items: [] }];
    const packingList = [{ id: 'c1', title: 'Tee' }];
    const payload = buildSuitcasePackPayload({
      destinations: 'Rome',
      current_outfits: outfits,
      current_packing_list: packingList,
      language: 'en',
    });
    expect(payload.current_outfits).toEqual(outfits);
    expect(payload.current_packing_list).toEqual(packingList);
  });
});
