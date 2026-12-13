import fs from 'fs';
import path from 'path';

jest.mock('@react-three/drei', () => ({
  useGLTF: Object.assign(() => ({ scene: { clone: () => ({ traverse: () => {} }) } }), { preload: jest.fn() }),
}));

jest.mock('@/components/AvatarMesh3D', () => ({
  __esModule: true,
  default: () => null,
  MALE_GLB_URL: '/models/male.glb',
  FEMALE_GLB_URL: '/models/female.glb',
}));

import {
  resolveEffectiveCategoryKey,
  resolveCanonicalCategoryValue,
  labelForCategory,
  labelForItemCategory,
  labelForRole,
  canonicalCategoryForSubCategory,
} from '@/lib/taxonomy';
import { normalizeGarmentRole } from '@/components/GarmentMesh3D';

const SUPPORTED_LANGS = ['en', 'he', 'ar', 'de', 'es', 'fr', 'hi', 'it', 'ja', 'nl', 'pt', 'ru', 'zh'];

const mockEnT = (key, opts) => {
  const map = {
    'taxonomy.categories.base_layer': 'Base Layer',
    'taxonomy.categories.mid_layer': 'Mid Layer',
    'taxonomy.categories.outer_layer': 'Outer Layer / Shell',
    'taxonomy.categories.top': 'Base Layer',
    'taxonomy.categories.outerwear': 'Outer Layer / Shell',
    'taxonomy.categories.bottom': 'Bottom',
    'taxonomy.categories.shoes': 'Shoes',
    'taxonomy.categories.dress': 'Full Body',
    'taxonomy.categories.accessory': 'Accessory',
    'taxonomy.role.base_layer': 'Base Layer',
    'taxonomy.role.mid_layer': 'Mid Layer',
    'taxonomy.role.outer_layer': 'Outer Layer / Shell',
    'taxonomy.role.top': 'Base Layer',
    'taxonomy.role.outerwear': 'Outer Layer / Shell',
    'taxonomy.role.bottom': 'Bottom',
    'taxonomy.role.shoes': 'Shoes',
    'taxonomy.role.dress': 'Full Body',
    'taxonomy.role.accessory': 'Accessory',
  };
  return map[key] || (opts && opts.defaultValue) || key;
};

describe('3-Layer Clothing Terminology (Base Layer, Mid Layer, Outer Layer / Shell)', () => {
  test('resolves new 3-layer canonical categories across 13-language labels', () => {
    expect(resolveEffectiveCategoryKey({ category: 'Base Layer', title: 'White Cotton T-Shirt' })).toBe('base_layer');
    expect(resolveEffectiveCategoryKey({ category: 'Mid Layer', title: 'Grey Merino Crewneck' })).toBe('mid_layer');
    expect(resolveEffectiveCategoryKey({ category: 'Outer Layer / Shell', title: 'Waterproof Raincoat' })).toBe('outer_layer');

    expect(resolveEffectiveCategoryKey({ category: 'שכבת בסיס' })).toBe('base_layer');
    expect(resolveEffectiveCategoryKey({ category: 'שכבת ביניים' })).toBe('mid_layer');
    expect(resolveEffectiveCategoryKey({ category: 'שכבה חיצונית / מעטפת' })).toBe('outer_layer');
    expect(resolveEffectiveCategoryKey({ category: 'طبقة أساسية' })).toBe('base_layer');
    expect(resolveEffectiveCategoryKey({ category: 'Zwischenschicht' })).toBe('mid_layer');
    expect(resolveEffectiveCategoryKey({ category: 'アウターレイヤー／シェル' })).toBe('outer_layer');

    expect(resolveCanonicalCategoryValue('base_layer')).toBe('Base Layer');
    expect(resolveCanonicalCategoryValue('mid_layer')).toBe('Mid Layer');
    expect(resolveCanonicalCategoryValue('outer_layer')).toBe('Outer Layer / Shell');
    expect(canonicalCategoryForSubCategory('Hoodie')).toBe('Mid Layer');
    expect(canonicalCategoryForSubCategory('Rain Jacket')).toBe('Outer Layer / Shell');
    expect(canonicalCategoryForSubCategory('T-Shirt')).toBe('Base Layer');
  });

  test('resolves legacy Top and Outerwear DB items accurately at runtime without mutating DB docs', () => {
    const legacyShirt = { id: 'l1', category: 'Top', title: 'Navy Long-Sleeve T-Shirt' };
    const legacyHoodieInTop = { id: 'l2', category: 'Top', title: 'Grey Pullover Hoodie', sub_category: 'Hoodie' };
    const legacySweaterInTop = { id: 'l3', category: 'Top', title: 'Merino Knit Sweater', item_type: 'Sweater' };
    const legacyJacketInOuterwear = { id: 'l4', category: 'Outerwear', title: 'Waterproof Trench Raincoat' };
    const legacyHoodieInOuterwear = { id: 'l5', category: 'Outerwear', title: 'Olive Zip Hoodie', sub_category: 'Hoodie' };

    expect(resolveEffectiveCategoryKey(legacyShirt)).toBe('base_layer');
    expect(resolveEffectiveCategoryKey(legacyHoodieInTop)).toBe('mid_layer');
    expect(resolveEffectiveCategoryKey(legacySweaterInTop)).toBe('mid_layer');
    expect(resolveEffectiveCategoryKey(legacyJacketInOuterwear)).toBe('outer_layer');
    expect(resolveEffectiveCategoryKey(legacyHoodieInOuterwear)).toBe('mid_layer');

    expect(labelForItemCategory(legacyShirt, mockEnT)).toBe('Base Layer');
    expect(labelForItemCategory(legacyHoodieInTop, mockEnT)).toBe('Mid Layer');
    expect(labelForItemCategory(legacyJacketInOuterwear, mockEnT)).toBe('Outer Layer / Shell');

    expect(labelForRole('top', mockEnT, legacyShirt)).toBe('Base Layer');
    expect(labelForRole('outerwear', mockEnT, legacyHoodieInOuterwear)).toBe('Mid Layer');
    expect(labelForRole('outerwear', mockEnT, legacyJacketInOuterwear)).toBe('Outer Layer / Shell');
    expect(labelForCategory('Mid Layer', mockEnT)).toBe('Mid Layer');
  });

  test('GarmentMesh3D.normalizeGarmentRole preserves internal 3D mesh slots (top vs outerwear)', () => {
    expect(normalizeGarmentRole('Base Layer')).toBe('top');
    expect(normalizeGarmentRole('base_layer')).toBe('top');
    expect(normalizeGarmentRole('Mid Layer')).toBe('outerwear');
    expect(normalizeGarmentRole('mid_layer')).toBe('outerwear');
    expect(normalizeGarmentRole('Outer Layer / Shell')).toBe('outerwear');
    expect(normalizeGarmentRole('outer_layer')).toBe('outerwear');
    expect(normalizeGarmentRole('שכבת ביניים')).toBe('outerwear');
    expect(normalizeGarmentRole('שכבה חיצונית / מעטפת')).toBe('outerwear');
  });

  test('all 13 supported locale JSONs define Base Layer, Mid Layer, and Outer Layer / Shell keys', () => {
    const repoRoot = path.resolve(__dirname, '../../../../..');
    for (const dirRel of ['packages/i18n/locales', 'apps/web/src/locales']) {
      for (const lang of SUPPORTED_LANGS) {
        const jsonPath = path.join(repoRoot, dirRel, `${lang}.json`);
        const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        expect(typeof data.taxonomy?.categories?.base_layer).toBe('string');
        expect(data.taxonomy.categories.base_layer.length).toBeGreaterThan(1);
        expect(typeof data.taxonomy?.categories?.mid_layer).toBe('string');
        expect(data.taxonomy.categories.mid_layer.length).toBeGreaterThan(1);
        expect(typeof data.taxonomy?.categories?.outer_layer).toBe('string');
        expect(data.taxonomy.categories.outer_layer.length).toBeGreaterThan(1);
        expect(typeof data.taxonomy?.role?.base_layer).toBe('string');
        expect(typeof data.taxonomy?.role?.mid_layer).toBe('string');
        expect(typeof data.taxonomy?.role?.outer_layer).toBe('string');
      }
    }
  });
});
