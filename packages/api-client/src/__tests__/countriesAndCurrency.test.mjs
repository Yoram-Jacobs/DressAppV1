import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COUNTRIES,
  resolveCountry,
  toCountryCode,
  flagEmoji,
  normalizeCurrency,
  formatCurrency,
} from '../index.js';

test('COUNTRIES and toCountryCode resolve names/codes with US fallback', () => {
  assert.ok(COUNTRIES.length > 100);
  assert.equal(resolveCountry('IL')?.code, 'IL');
  assert.equal(toCountryCode('Israel'), 'IL');
  assert.equal(toCountryCode('ישראל'), 'IL');
  assert.equal(toCountryCode('United Kingdom'), 'GB');
  assert.equal(toCountryCode('de'), 'DE');
  assert.equal(toCountryCode(''), 'US');
  assert.equal(toCountryCode(null), 'US');
  assert.equal(toCountryCode('totally-unknown-place'), 'US');
  assert.equal(flagEmoji('IL').length > 0, true);
});

test('normalizeCurrency and formatCurrency safely degrade malformed values', () => {
  assert.equal(normalizeCurrency('€'), 'EUR');
  assert.equal(normalizeCurrency('₪'), 'ILS');
  assert.equal(normalizeCurrency(' دينار USD'), 'USD');
  assert.equal(normalizeCurrency('invalid', 'EUR'), 'EUR');
  assert.match(formatCurrency(2500, 'USD'), /25/);
  assert.match(formatCurrency(1000, 'not-a-currency'), /10/);
});
