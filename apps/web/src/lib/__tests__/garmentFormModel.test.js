import {
  ALL_CURRENCY_OPTIONS,
  CATEGORY_OPTIONS,
  DRESS_CODE_OPTIONS,
  EDITABLE_FIELDS,
  FIT_OPTIONS,
  GENDER_OPTIONS,
  INTENT_VALUES,
  PATTERN_OPTIONS,
  SEASON_OPTIONS,
  applyFormToOptimisticItem,
  buildGarmentCreatePayload,
  buildGarmentPatch,
  buildReceiptLockedFields,
  createBlankGarmentForm,
  hydrateGarmentFromAnalysis,
  majorUnitsToPriceCents,
  priceCentsToMajorUnits,
  sanitizeArabicBleedInHebrew,
  toGarmentFormState,
  toggleSeasonSelection,
} from '@/lib/garmentFormModel';
import {
  canonicalCategoryForSubCategory,
  canonicalColorKey,
  canonicalSubCategoryKey,
  getTaxonomyMismatches,
  resolveEffectiveCategoryKey,
} from '@/lib/taxonomy';

const mockT = (key, opts) => opts?.defaultValue || key;

describe('Candidate 6 — GarmentFormModel pure state, diff, and payload contract', () => {
  test('exports canonical option arrays once from taxonomy/form model', () => {
    expect(CATEGORY_OPTIONS).toEqual([
      'Base Layer',
      'Mid Layer',
      'Outer Layer / Shell',
      'Bottom',
      'Full Body',
      'Footwear',
      'Accessories',
      'Underwear',
    ]);
    expect(DRESS_CODE_OPTIONS).toContain('traditional');
    expect(DRESS_CODE_OPTIONS).not.toContain('loungewear');
    expect(GENDER_OPTIONS).toEqual(['men', 'women', 'unisex', 'kids']);
    expect(SEASON_OPTIONS).toEqual(['spring', 'summer', 'fall', 'winter', 'all']);
    expect(FIT_OPTIONS).toEqual(['slim', 'regular', 'loose', 'oversized', 'flared']);
    expect(INTENT_VALUES).toEqual(['own', 'for_sale', 'donate', 'swap', 'rent']);
    expect(PATTERN_OPTIONS).toContain('solid');
    expect(ALL_CURRENCY_OPTIONS).toContain('ILS');
    expect(EDITABLE_FIELDS).toEqual(expect.arrayContaining(['footwear_anatomy', 'garment_anatomy']));
  });

  test('createBlankGarmentForm defaults to Base Layer and preserves anatomy keys', () => {
    const blank = createBlankGarmentForm({ currency: 'EUR' });
    expect(blank.category).toBe('Base Layer');
    expect(blank.currency).toBe('EUR');
    expect(blank.price_cents).toBe(0);
    expect(blank.footwear_anatomy).toBeNull();
    expect(blank.garment_anatomy).toBeNull();
  });

  test('hydrateGarmentFromAnalysis applies user size, weighted tags, hijab rules, Hebrew cleanup, and anatomy', () => {
    const user = {
      gender: 'women',
      preferred_language: 'he',
      currency: 'ILS',
      body_measurements: { shirt_size: 'S' },
    };

    const hydrated = hydrateGarmentFromAnalysis(
      {
        title: 'חולצה עם דראפיה درابيه',
        caption: 'חולצה מנוספת בצבע כחול',
        category: 'Top',
        sub_category: 'T-Shirt',
        item_type: 'Short-sleeve T-shirt',
        colors: [{ name: 'Navy', pct: null }],
        fabric_materials: [{ name: 'Cotton', pct: null }, { name: 'Elastane', pct: null }],
        tags: ['cotton', 'Cotton', 'casual'],
        garment_anatomy: { neckline: 'crew', sleeve_length: 'short', hem_landmark: 'hip' },
      },
      user,
      mockT,
      { language: 'he' },
    );

    expect(hydrated.category).toBe('Base Layer');
    expect(hydrated.size).toBe('S');
    expect(hydrated.colors).toEqual([{ name: 'Navy', pct: 100 }]);
    expect(hydrated.fabric_materials.reduce((s, m) => s + m.pct, 0)).toBe(100);
    expect(hydrated.title).toContain('כיווצים');
    expect(hydrated.caption).toContain('מכווצת');
    expect(hydrated.garment_anatomy).toEqual({
      neckline: 'crew',
      sleeve_length: 'short',
      hem_landmark: 'hip',
    });

    const hijab = hydrateGarmentFromAnalysis(
      {
        title: 'Silk Hijab',
        category: 'Accessories',
        sub_category: 'Headwear',
        item_type: 'Hijab',
      },
      { gender: 'men' },
      mockT,
      { language: 'en' },
    );
    expect(hijab.gender).toBe('women');
    expect(hijab.season).toEqual(['all']);
    expect(hijab.dress_code).toBe('traditional');
    expect(hijab.tradition).toBe('Islamic');
  });

  test('toGarmentFormState & buildGarmentPatch preserve footwear_anatomy and garment_anatomy without dropping them', () => {
    const loaded = {
      id: 'item-shoe-1',
      title: 'Strappy Leather Sandals',
      category: 'Footwear',
      price_cents: 12000,
      currency: 'USD',
      season: ['summer'],
      footwear_anatomy: { silhouette: 'ankle_strap', heel_height_cm: 5 },
      garment_anatomy: null,
    };

    const form = toGarmentFormState(loaded, null, mockT);
    expect(form.price_cents).toBe(120);
    expect(form.footwear_anatomy).toEqual({ silhouette: 'ankle_strap', heel_height_cm: 5 });
    expect(buildGarmentPatch(loaded, form, null, mockT)).toEqual({});

    // Simulate /reanalyze returning updated anatomy + new price
    const edited = {
      ...form,
      title: 'Block Heel Sandals',
      price_cents: 145,
      footwear_anatomy: { silhouette: 'ankle_strap', heel_height_cm: 7.5, sole_type: 'block_heel' },
      garment_anatomy: { neckline: 'v_neck' },
    };

    const patch = buildGarmentPatch(loaded, edited, null, mockT);
    expect(patch).toEqual({
      title: 'Block Heel Sandals',
      name: 'Block Heel Sandals',
      price_cents: 14500,
      footwear_anatomy: { silhouette: 'ankle_strap', heel_height_cm: 7.5, sole_type: 'block_heel' },
      garment_anatomy: { neckline: 'v_neck' },
    });
  });

  test('applyFormToOptimisticItem converts whole-unit form price back into wire cents', () => {
    expect(priceCentsToMajorUnits(2900)).toBe(29);
    expect(majorUnitsToPriceCents(29)).toBe(2900);

    const updated = applyFormToOptimisticItem(
      { id: 'it-1', price_cents: 2900 },
      { title: 'Wool Coat', price_cents: 150 },
      { group_role: 'host' },
    );
    expect(updated.price_cents).toBe(15000);
    expect(updated.title).toBe('Wool Coat');
    expect(updated.group_role).toBe('host');
  });

  test('toggleSeasonSelection enforces mutual exclusivity of all vs specific seasons', () => {
    expect(toggleSeasonSelection(['summer', 'spring'], 'all')).toEqual(['all']);
    expect(toggleSeasonSelection(['all'], 'winter')).toEqual(['winter']);
    expect(toggleSeasonSelection(['winter'], 'fall')).toEqual(['winter', 'fall']);
    expect(toggleSeasonSelection(['winter', 'fall'], 'winter')).toEqual(['fall']);
  });

  test('buildGarmentCreatePayload defaults category to Base Layer and forwards anatomy + fingerprints', () => {
    const payload = buildGarmentCreatePayload(
      {
        fields: {
          title: 'Merino Crewneck',
          category: '',
          price_cents: 5500,
          currency: 'ILS',
          marketplace_intent: 'for_sale',
          colors: [{ name: 'Navy', pct: 100 }],
          fabric_materials: [{ name: 'Wool', pct: 100 }],
          garment_anatomy: { neckline: 'crew', sleeve_length: 'long' },
        },
        sourceSha256: 'abc123',
      },
      { inSuitcase: true, language: 'he' },
    );

    expect(payload.category).toBe('Base Layer');
    expect(payload.source).toBe('Shared');
    expect(payload.price_cents).toBe(5500);
    expect(payload.in_suitcase).toBe(true);
    expect(payload.source_sha256).toBe('abc123');
    expect(payload.garment_anatomy).toEqual({ neckline: 'crew', sleeve_length: 'long' });
    expect(buildReceiptLockedFields({ name: 'Tee', price_cents: 0, state: 'new' })).toEqual([
      'title',
      'price_cents',
      'purchase_price_cents',
      'state',
    ]);
    expect(sanitizeArabicBleedInHebrew('חולצה بليسيه')).toBe('חולצה פליסה');
  });
});

describe('Candidate 6 — taxonomy.js multilingual alignment & bug fixes', () => {
  test('matches RU/ZH/IT/JA 3-layer locale strings identically to backend GarmentTaxonomy', () => {
    expect(resolveEffectiveCategoryKey({ category: 'Внешний слой / Защитная оболочка' })).toBe('outer_layer');
    expect(resolveEffectiveCategoryKey({ category: '外层 / 防护壳' })).toBe('outer_layer');
    expect(resolveEffectiveCategoryKey({ category: 'Strato esterno / Guscio' })).toBe('outer_layer');
    expect(resolveEffectiveCategoryKey({ category: 'ミドルレイヤー' })).toBe('mid_layer');
  });

  test('canonicalColorKey preserves Arabic, Hindi, Japanese, Chinese, and Hebrew mustard', () => {
    expect(canonicalColorKey('أحمر')).toBe('red');
    expect(canonicalColorKey('लाल')).toBe('red');
    expect(canonicalColorKey('赤')).toBe('red');
    expect(canonicalColorKey('红色')).toBe('red');
    expect(canonicalColorKey('חרדל')).toBe('mustard');
  });

  test('fixes Russian jumpsuit typo, cultural subcategory mapping, and legacy category mismatching', () => {
    expect(canonicalSubCategoryKey('комбинезон')).toBe('jumpsuits_and_rompers');
    expect(canonicalCategoryForSubCategory('Basket Bag')).toBe('Accessories');
    expect(canonicalCategoryForSubCategory('Abaya')).toBe('Full Body');
    expect(canonicalCategoryForSubCategory('Kurta')).toBe('Base Layer');
    expect(canonicalCategoryForSubCategory('Hijab')).toBe('Accessories');

    const mismatches = getTaxonomyMismatches(
      { category: 'Top', sub_category: 'T-Shirt', brand: 'Zara', gender: 'women', dress_code: 'casual', season: ['summer'] },
      { category: 'Base Layer', sub_category: 'T-Shirt', brand: 'Zara', gender: 'women', dress_code: 'casual', season: ['summer'] },
    );
    expect(mismatches).toEqual([]);
  });
});
