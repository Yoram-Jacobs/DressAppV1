import { buildSuitcaseOutfitItemsMap, buildSuitcase3DOutfit } from '@dressapp/api-client';

const closetItems = [
  {
    id: 'coat-1',
    title: 'Olive Trench Coat',
    category: 'outerwear',
    image_url: 'https://cdn/coat.png',
    clean_image_url: 'https://cdn/coat-clean.png',
  },
  {
    id: 'top-1',
    title: 'White Cotton Tee',
    category: 'top',
    image_url: 'https://cdn/top.png',
  },
  {
    id: 'bot-1',
    title: 'Navy Chinos',
    category: 'bottom',
    image_url: 'https://cdn/bot.png',
  },
  {
    id: 'shoe-1',
    title: 'Black Loafers',
    category: 'shoes',
    image_url: 'https://cdn/shoe.png',
  },
  {
    id: 'no-img-1',
    title: 'Placeholder Scarf',
    category: 'accessory',
  },
];

const findMatch = (item, items) => {
  if (!item) return null;
  if (item.closet_item_id) {
    return items.find((c) => c.id === item.closet_item_id) || null;
  }
  const desc = (item.description || item.title || '').toLowerCase().trim();
  return desc ? items.find((c) => (c.title || '').toLowerCase().includes(desc)) || null : null;
};

describe('suitcase3D', () => {
  test('buildSuitcaseOutfitItemsMap matches by ID/description, honors excludeRoles, and skips missing items', () => {
    const outfit = {
      outfit_name: 'Rainy Day Travel',
      items: [
        { closet_item_id: 'coat-1', role: 'outerwear' },
        { description: 'White Cotton Tee', role: 'top' },
        { closet_item_id: 'bot-1', role: 'bottom' },
        { description: 'Missing Umbrella', role: 'accessory', status: 'missing' },
      ],
    };

    const fullMap = buildSuitcaseOutfitItemsMap(outfit, closetItems, { findMatch });
    expect(Object.keys(fullMap)).toEqual(['outerwear_0', 'top_1', 'bottom_2']);
    expect(fullMap.outerwear_0.closet_item_id).toBe('coat-1');
    expect(fullMap.top_1.title).toBe('White Cotton Tee');

    const innerOnly = buildSuitcaseOutfitItemsMap(outfit, closetItems, {
      findMatch,
      excludeRoles: ['outerwear'],
    });
    expect(Object.keys(innerOnly)).toEqual(['top_1', 'bottom_2']);
  });

  test('buildSuitcase3DOutfit preserves layered garments, metadata, and visual flags', () => {
    const outfit = {
      outfit_name: 'City Walk',
      date: '2026-12-22',
      reasoning: 'Warm coat over breathable cotton tee.',
      items: [
        { closet_item_id: 'coat-1', role: 'outerwear' },
        { closet_item_id: 'top-1', role: 'top' },
        { closet_item_id: 'bot-1', role: 'bottom' },
        { closet_item_id: 'shoe-1', role: 'shoes' },
        { closet_item_id: 'no-img-1', role: 'accessory' },
      ],
    };

    const result = buildSuitcase3DOutfit(outfit, closetItems, {
      findMatch,
      bestImage: (it) => it?.clean_image_url || it?.image_url || '',
      fallbackTitle: 'Outfit',
    });

    expect(result.hasVisualItems).toBe(true);
    expect(result.outfit.name).toBe('City Walk');
    expect(result.outfit.description).toBe('Warm coat over breathable cotton tee.');
    expect(result.outfit.garments.map((g) => g.id)).toEqual(['coat-1', 'top-1', 'bot-1', 'shoe-1']);
    expect(result.outfit.garments[0].image_url).toBe('https://cdn/coat-clean.png');

    const missingOnly = buildSuitcase3DOutfit(
      { items: [{ description: 'Unmatched item', role: 'top', status: 'missing' }] },
      closetItems,
      { findMatch, fallbackTitle: 'Fallback Look' }
    );
    expect(missingOnly.hasVisualItems).toBe(false);
    expect(missingOnly.outfit.name).toBe('Fallback Look');
    expect(missingOnly.outfit.garments).toEqual([]);
  });
});
