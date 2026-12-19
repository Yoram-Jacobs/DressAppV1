import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PATTERN_OPTIONS,
  ALL_CURRENCY_OPTIONS,
  normalizePatternCode,
  labelForFit,
  labelForPattern,
  labelForProfession,
  isHijabGarment,
  resolveDefaultGarmentSource,
  getDefaultCurrency,
  hydrateGarmentFromAnalysis,
  buildGarmentPatch,
  EDITABLE_FIELDS,
} from '../index.js';

test('PATTERN_OPTIONS contains the merged Web+Mobile union without polka_dot duplicate', () => {
  for (const p of ['herringbone', 'polka', 'paisley', 'animal_print', 'graphic', 'tie_dye']) {
    assert.ok(PATTERN_OPTIONS.includes(p), `Missing pattern option: ${p}`);
  }
  assert.ok(!PATTERN_OPTIONS.includes('polka_dot'), 'polka_dot should be normalized to polka');
});

test('normalizePatternCode maps polka_dot and embroidery aliases', () => {
  assert.equal(normalizePatternCode('polka_dot'), 'polka');
  assert.equal(normalizePatternCode('polka-dot'), 'polka');
  assert.equal(normalizePatternCode('embroidery'), 'embroidered');
  assert.equal(normalizePatternCode('animal_print'), 'animal_print');
  assert.equal(normalizePatternCode('tie_dye'), 'tie_dye');
  assert.equal(labelForPattern('polka_dot'), 'Polka');
});

test('ALL_CURRENCY_OPTIONS includes all 23 canonical currencies', () => {
  assert.equal(ALL_CURRENCY_OPTIONS.length, 23);
  for (const code of ['USD', 'EUR', 'GBP', 'ILS', 'JPY', 'BRL', 'KRW']) {
    assert.ok(ALL_CURRENCY_OPTIONS.includes(code), `Missing currency: ${code}`);
  }
});

test('labelForFit works purely without DOM using explicit isRtl flag', () => {
  assert.equal(labelForFit('slim', null, false), 'Slim Fit');
  assert.equal(labelForFit('slim', null, true), 'גזרה צמודה (Slim)');
});

test('resolveDefaultGarmentSource returns Shared for marketplace intents and Private for own', () => {
  assert.equal(resolveDefaultGarmentSource('own'), 'Private');
  assert.equal(resolveDefaultGarmentSource(''), 'Private');
  assert.equal(resolveDefaultGarmentSource('for_sale'), 'Shared');
  assert.equal(resolveDefaultGarmentSource('swap'), 'Shared');
  assert.equal(resolveDefaultGarmentSource('donate'), 'Shared');
  assert.equal(resolveDefaultGarmentSource('rent'), 'Shared');
});

test('hydrateGarmentFromAnalysis normalizes pattern and respects user currency', () => {
  const form = hydrateGarmentFromAnalysis(
    { title: 'Dot Dress', category: 'Full Body', pattern: 'polka_dot' },
    { currency: 'ILS', preferred_language: 'en' }
  );
  assert.equal(form.pattern, 'polka');
  assert.equal(form.currency, 'ILS');
  assert.equal(getDefaultCurrency({ currency: 'ils' }), 'ILS');
});

test('buildGarmentPatch returns only changed fields', () => {
  const loaded = {
    title: 'Navy Tee',
    category: 'Base Layer',
    pattern: 'solid',
    currency: 'USD',
    price_cents: 2500,
    marketplace_intent: 'own',
  };
  const unchanged = buildGarmentPatch(loaded, { ...loaded, price_cents: 25 });
  assert.deepEqual(Object.keys(unchanged), []);

  const changed = buildGarmentPatch(loaded, { ...loaded, price_cents: 25, title: 'Navy Crew Tee' });
  assert.equal(changed.title, 'Navy Crew Tee');
  assert.equal(changed.category, undefined);
});

test('shared Mobile helpers are exported cleanly', () => {
  assert.equal(isHijabGarment({ sub_category: 'hijab' }), true);
  assert.equal(isHijabGarment({ title: 'חולצת טי' }), false);
  assert.equal(labelForProfession('tailor'), 'tailor');
  assert.ok(EDITABLE_FIELDS.includes('garment_anatomy'));
});
