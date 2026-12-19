import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FASHION_SYNONYMS, getSearchNeedles } from '../fashionSynonyms.js';

describe('FashionSynonyms (ADR-0037)', () => {
  it('returns empty array for empty/null/hash-only queries', () => {
    assert.deepEqual(getSearchNeedles(''), []);
    assert.deepEqual(getSearchNeedles(null), []);
    assert.deepEqual(getSearchNeedles(undefined), []);
    assert.deepEqual(getSearchNeedles('  #  '), []);
  });

  it('expands English and Hebrew synonyms symmetrically and strips leading #', () => {
    const en = getSearchNeedles('#Work');
    assert.ok(en.includes('work'));
    assert.ok(en.includes('office'));
    assert.ok(en.includes('עבודה'));

    const he = getSearchNeedles('מגפיים');
    assert.ok(he.includes('boots'));
    assert.ok(he.includes('מגף'));
  });

  it('expands multi-word queries across separators and deduplicates', () => {
    const needles = getSearchNeedles('black, jeans+winter');
    assert.ok(needles.includes('black'));
    assert.ok(needles.includes('שחור'));
    assert.ok(needles.includes('denim'));
    assert.ok(needles.includes('חורף'));
    assert.equal(needles.length, new Set(needles).size);
  });

  it('keeps FASHION_SYNONYMS populated', () => {
    assert.ok(Object.keys(FASHION_SYNONYMS).length >= 70);
  });
});
