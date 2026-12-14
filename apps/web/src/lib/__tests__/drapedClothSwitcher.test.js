import {
  DRAPED_CLOTH_TYPES,
  isDrapedClothCandidate,
  detectDrapedClothType,
  buildDrapedClothPatch,
} from '../drapedClothSwitcher';
import { isHijabGarment } from '../hijabTextureSynthesizer';
import {
  inferRoleFromName,
  normalizeGarmentRole,
  resolveGarmentSlot,
} from '../../components/GarmentMesh3D';

describe('drapedClothSwitcher', () => {
  test('exports canonical types', () => {
    expect(DRAPED_CLOTH_TYPES).toEqual(['hijab', 'scarf', 'shawl']);
  });

  test('isDrapedClothCandidate accepts hijabs, scarves, shawls, and multilingual variants', () => {
    expect(
      isDrapedClothCandidate({
        category: 'Accessories',
        sub_category: 'Headwear',
        item_type: 'Hijab',
        name: 'Black Jersey Hijab',
      }),
    ).toBe(true);

    expect(
      isDrapedClothCandidate({
        category: 'Accessories',
        sub_category: 'Scarves & Wraps',
        item_type: 'Scarf',
        name: 'Beige Chiffon Wrap',
      }),
    ).toBe(true);

    expect(
      isDrapedClothCandidate({
        category: 'Accessories',
        sub_category: 'Scarves & Wraps',
        item_type: 'Shawl',
        name: 'Pashmina Shawl',
      }),
    ).toBe(true);

    expect(
      isDrapedClothCandidate({
        category: 'אביזרים',
        sub_category: 'כיסויי ראש',
        item_type: "חיג'אב",
        name: "חיג'אב כותנה שחור",
      }),
    ).toBe(true);

    expect(
      isDrapedClothCandidate({
        category: 'Accessories',
        sub_category: 'אביזרים',
        name: 'צעיף משי',
      }),
    ).toBe(true);

    expect(
      isDrapedClothCandidate({
        category: 'Accessories',
        name: 'حجاب شيفون وردي',
      }),
    ).toBe(true);

    expect(
      isDrapedClothCandidate({
        category: 'Accessories',
        name: 'وشاح صوف',
      }),
    ).toBe(true);
  });

  test('isDrapedClothCandidate rejects shawl collars, core apparel, and structured hats/ties', () => {
    expect(
      isDrapedClothCandidate({
        category: 'Top',
        sub_category: 'Sweaters',
        item_type: 'Sweater',
        name: 'Fine-Knit Shawl-Collar Pullover Sweater',
      }),
    ).toBe(false);

    expect(
      isDrapedClothCandidate({
        category: 'Outerwear',
        sub_category: 'Blazers',
        item_type: 'Blazer',
        name: 'Black Shawl Lapel Tuxedo Blazer',
      }),
    ).toBe(false);

    expect(
      isDrapedClothCandidate({
        category: 'Dress',
        sub_category: 'Dresses',
        name: 'Scarf Print Midi Dress',
      }),
    ).toBe(false);

    expect(
      isDrapedClothCandidate({
        category: 'Accessories',
        sub_category: 'Headwear',
        item_type: 'Baseball Cap',
        name: 'Navy Baseball Cap',
      }),
    ).toBe(false);

    expect(
      isDrapedClothCandidate({
        category: 'Accessories',
        sub_category: 'Headwear',
        item_type: 'Beanie',
        name: 'Ribbed Wool Beanie',
      }),
    ).toBe(false);

    expect(
      isDrapedClothCandidate({
        category: 'Accessories',
        sub_category: 'Ties',
        item_type: 'Necktie',
        name: 'Silk Necktie',
      }),
    ).toBe(false);
  });

  test('detectDrapedClothType prioritizes item_type and sub_category over title', () => {
    expect(
      detectDrapedClothType({
        item_type: 'Scarf',
        sub_category: 'Scarves & Wraps',
        name: 'Burgundy Chiffon Hijab',
      }),
    ).toBe('scarf');

    expect(
      detectDrapedClothType({
        item_type: 'Shawl',
        sub_category: 'Scarves & Wraps',
        name: 'Silk Scarf',
      }),
    ).toBe('shawl');

    expect(
      detectDrapedClothType({
        item_type: 'Hijab',
        sub_category: 'Headwear',
        name: 'Burgundy Chiffon Scarf',
      }),
    ).toBe('hijab');
  });

  test('buildDrapedClothPatch switches Hijab -> Scarf -> Shawl -> Hijab while preserving cloth modifiers', () => {
    const start = {
      category: 'Accessories',
      sub_category: 'Headwear',
      item_type: 'Hijab',
      name: 'Burgundy Chiffon Hijab',
      caption: 'An elegant burgundy chiffon hijab with delicate lace trim.',
    };

    const scarfPatch = buildDrapedClothPatch(start, 'scarf');
    expect(scarfPatch).toEqual({
      category: 'Accessories',
      sub_category: 'Scarves & Wraps',
      item_type: 'Scarf',
      name: 'Burgundy Chiffon Scarf',
    });

    const afterScarf = { ...start, ...scarfPatch };
    const shawlPatch = buildDrapedClothPatch(afterScarf, 'shawl');
    expect(shawlPatch).toEqual({
      category: 'Accessories',
      sub_category: 'Scarves & Wraps',
      item_type: 'Shawl',
      name: 'Burgundy Chiffon Shawl',
    });

    const afterShawl = { ...afterScarf, ...shawlPatch };
    const hijabPatch = buildDrapedClothPatch(afterShawl, 'hijab');
    expect(hijabPatch).toEqual({
      category: 'Accessories',
      sub_category: 'Headwear',
      item_type: 'Hijab',
      name: 'Burgundy Chiffon Hijab',
    });
  });

  test('3D slot and isHijabGarment respect user switcher even when stale caption mentions hijab', () => {
    const initialCard = {
      category: 'Accessories',
      sub_category: 'Headwear',
      item_type: 'Hijab',
      name: 'Burgundy Chiffon Hijab',
      caption: 'An elegant burgundy chiffon hijab with lace trim.',
    };

    expect(resolveGarmentSlot(initialCard, initialCard.category)).toBe('headwear');
    expect(isHijabGarment(initialCard)).toBe(true);

    const switchedToScarf = {
      ...initialCard,
      ...buildDrapedClothPatch(initialCard, 'scarf'),
    };
    expect(resolveGarmentSlot(switchedToScarf, switchedToScarf.category)).toBe('necktie');
    expect(isHijabGarment(switchedToScarf)).toBe(false);

    const switchedToShawl = {
      ...switchedToScarf,
      ...buildDrapedClothPatch(switchedToScarf, 'shawl'),
    };
    expect(resolveGarmentSlot(switchedToShawl, switchedToShawl.category)).toBe('necktie');
    expect(isHijabGarment(switchedToShawl)).toBe(false);

    const switchedBackToHijab = {
      ...switchedToShawl,
      ...buildDrapedClothPatch(switchedToShawl, 'hijab'),
    };
    expect(resolveGarmentSlot(switchedBackToHijab, switchedBackToHijab.category)).toBe('headwear');
    expect(isHijabGarment(switchedBackToHijab)).toBe(true);
  });

  test('jersey fabric modifier does not override headwear, scarf, or glove 3D slot inference', () => {
    expect(
      resolveGarmentSlot(
        {
          category: 'Accessories',
          sub_category: 'Headwear',
          item_type: 'Hijab',
          name: 'Black Jersey Hijab',
          title: 'Black Jersey Hijab',
        },
        'Accessories',
      ),
    ).toBe('headwear');

    expect(
      normalizeGarmentRole('Accessories', 'Accessories', 'Headwear Hijab Black Jersey Hijab'),
    ).toBe('headwear');

    expect(inferRoleFromName('Black Jersey Hijab')).toBe('headwear');
    expect(inferRoleFromName('Black Jersey Beanie')).toBe('headwear');
    expect(inferRoleFromName('Soft Jersey Scarf')).toBe('necktie');
    expect(inferRoleFromName('Black Jersey Gloves')).toBe('gloves');
    expect(inferRoleFromName('Red Basketball Jersey')).toBe('top');

    expect(normalizeGarmentRole('Accessories', 'Accessories', 'Cotton Jersey Beanie')).toBe('headwear');
    expect(normalizeGarmentRole('', '', 'Red Basketball Jersey')).toBe('top');
  });
});
