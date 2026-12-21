import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURATED_PLATFORMS,
  DEFAULT_SAVED_STORE_IDS,
  isUrlString,
  normalizeShoppingUrl,
  extractUrlFromText,
  isProductUrl,
  matchCuratedPlatform,
  buildCustomStoreFromUrl,
  getBrandFitTipKey,
  calculateBrandSizes,
} from '../shoppingCatalog.js';
import { mapRouteToTopic } from '../helpCatalog.js';

test('CURATED_PLATFORMS includes all DEFAULT_SAVED_STORE_IDS', () => {
  for (const id of DEFAULT_SAVED_STORE_IDS) {
    assert.ok(CURATED_PLATFORMS.some((p) => p.id === id), `missing default store ${id}`);
  }
});

test('URL helpers parse, normalize, extract, and classify URLs', () => {
  assert.equal(isUrlString('zara.com'), true);
  assert.equal(isUrlString('https://www.asos.com/item/123'), true);
  assert.equal(isUrlString('just text'), false);
  assert.equal(normalizeShoppingUrl('zara.com/il'), 'https://zara.com/il');
  assert.equal(
    extractUrlFromText('', 'Check this out https://www.hm.com/en/productpage.123.html thanks!'),
    'https://www.hm.com/en/productpage.123.html',
  );
  assert.equal(isProductUrl('https://www.zara.com/us/en/shirt-p0123.html'), true);
  assert.equal(isProductUrl('https://www.zara.com'), false);
});

test('matchCuratedPlatform and buildCustomStoreFromUrl work for known and custom hosts', () => {
  assert.equal(matchCuratedPlatform('https://www2.hm.com/en_gb/index.html')?.id, 'hm');
  assert.equal(matchCuratedPlatform('https://shop.mango.com/il')?.id, 'mango');
  assert.equal(matchCuratedPlatform('https://example-boutique.shop/item'), null);

  const custom = buildCustomStoreFromUrl('example-boutique.shop/item');
  assert.equal(custom.url, 'https://example-boutique.shop/item');
  assert.equal(custom.domain, 'example-boutique.shop');
  assert.equal(custom.category, 'custom');
});

test('getBrandFitTipKey resolves known tips and falls back to default', () => {
  assert.equal(getBrandFitTipKey('zara'), 'shoppingHub.tips.zara');
  assert.equal(getBrandFitTipKey('unknown_brand'), 'shoppingHub.tips.default');
});

test('calculateBrandSizes derives sizes from chest/waist/foot_length and honors explicit sizes', () => {
  const male = calculateBrandSizes('zara', {
    sex: 'male',
    body_measurements: { chest: 100, waist: 86, foot_length: 26.5 },
  });
  assert.equal(male.hasCustomMeasurements, true);
  assert.equal(male.topSize, 'M (50)');
  assert.equal(male.bottomSize, '32-33 (M)');
  assert.equal(male.shoeSize, '42 EU');

  const femaleExplicit = calculateBrandSizes('asos', {
    sex: 'female',
    body_measurements: { shirt_size: 'S', pants_size: '36', shoe_size: '39 EU' },
  });
  assert.equal(femaleExplicit.topSize, 'S');
  assert.equal(femaleExplicit.bottomSize, '36');
  assert.equal(femaleExplicit.shoeSize, '39 EU');

  const empty = calculateBrandSizes('hm', { body_measurements: {} });
  assert.equal(empty.hasCustomMeasurements, false);
  assert.equal(empty.topSize, 'M');
  assert.equal(empty.bottomSize, '38');
  assert.equal(empty.shoeSize, '41 EU');
});

test('mapRouteToTopic maps ShoppingHub and ShoppingAssistant routes', () => {
  assert.equal(mapRouteToTopic('ShoppingHub'), 'shopping-assistant');
  assert.equal(mapRouteToTopic('ShoppingAssistant'), 'shopping-assistant');
  assert.equal(mapRouteToTopic('ShareTarget'), 'shopping-assistant');
});
