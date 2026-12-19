/**
 * apps/mobile/src/__tests__/suitcase.test.mjs
 *
 * Unit tests for mobile Suitcase domain logic (modesty/safety separation,
 * closet item matching, category grouping, missing item gap extraction, and dates).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = path.resolve(__dirname, '../../../../packages/i18n/locales');
const ALL_LOCALES = ['en', 'he', 'ar', 'de', 'es', 'fr', 'hi', 'it', 'ja', 'nl', 'pt', 'ru', 'zh'];

import {
  CATEGORY_ORDER,
  KNOWN_WELCOME_MESSAGES,
  PURPOSE_OPTIONS,
  addDaysIso,
  cleanPrefix,
  computeTripDays,
  deduplicateSentences,
  extractMissingItems as extractMissingItemsPure,
  findClosetMatch,
  getGroupedCategory,
  isValidIsoDate,
  normalizeDateString,
  separateModestyAndSafety,
} from '../../../../packages/api-client/src/suitcaseModel.js';

describe('Suitcase Modesty & Safety Filters', () => {
  it('strips AI section prefixes cleanly', () => {
    assert.equal(cleanPrefix('Modesty & Dress Code: Cover knees.'), 'Cover knees.');
    assert.equal(cleanPrefix('Safety & Security: Avoid borders.'), 'Avoid borders.');
    assert.equal(cleanPrefix('Cultural Guidelines: Modest attire.'), 'Modest attire.');
  });

  it('deduplicates repeated normalized sentences', () => {
    const out = deduplicateSentences(
      'Cover shoulders in churches. Stay hydrated in the heat! Cover shoulders in churches.'
    );
    assert.equal(out, 'Cover shoulders in churches. Stay hydrated in the heat!');
  });

  it('separates mixed modesty and security statements cleanly', () => {
    const res = separateModestyAndSafety(
      'Modesty & Dress Code: Shoulders and knees must be covered inside the Vatican. State Department travel warning due to regional security risk.',
      'Safety & Security: Avoid protests downtown. Wear a headscarf inside a mosque.'
    );
    assert.match(res.cultural, /Vatican/);
    assert.match(res.cultural, /mosque/);
    assert.doesNotMatch(res.cultural, /travel warning/);
    assert.match(res.danger, /travel warning/);
    assert.match(res.danger, /Avoid protests/);
    assert.doesNotMatch(res.danger, /Vatican/);
  });

  it('uses fallback notes and strips None/N/A', () => {
    const res = separateModestyAndSafety('None', 'N/A', 'Please cover knees inside temples.');
    assert.equal(res.cultural, 'Please cover knees inside temples.');
    assert.equal(res.danger, '');
  });

  it('contains all 13 canonical locale suitcase.welcomeChat messages', () => {
    for (const lang of ALL_LOCALES) {
      const json = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${lang}.json`), 'utf8'));
      const welcome = json?.suitcase?.welcomeChat;
      assert.ok(welcome, `Missing suitcase.welcomeChat in ${lang}.json`);
      assert.ok(
        KNOWN_WELCOME_MESSAGES.has(welcome),
        `KNOWN_WELCOME_MESSAGES missing canonical ${lang} welcomeChat: ${welcome}`
      );
    }
  });

  it('defines all 7 3D Studio & aesthetics i18n keys in all 13 locales', () => {
    const required = [
      ['dressing_room_3d', 'fallback_2d'],
      ['dressing_room_3d', 'fallback_2d_full'],
      ['dressing_room_3d', 'errorTitle'],
      ['dressing_room_3d', 'errorDesc'],
      ['aesthetics', 'toggleHighlight'],
      ['aesthetics', 'affectedItems'],
      ['aesthetics', 'quickAdd'],
    ];
    for (const lang of ALL_LOCALES) {
      const json = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${lang}.json`), 'utf8'));
      for (const [sec, key] of required) {
        assert.ok(
          typeof json?.[sec]?.[key] === 'string' && json[sec][key].trim().length > 0,
          `Missing ${sec}.${key} in ${lang}.json`
        );
      }
    }
  });
});

describe('Suitcase Categorization, Date Math, Closet Matching & Gap Extraction', () => {
  it('matches web CATEGORY_ORDER and PURPOSE_OPTIONS', () => {
    assert.deepEqual([...CATEGORY_ORDER], [
      'top',
      'bottom',
      'dress',
      'outerwear',
      'shoes',
      'accessory',
      'other',
    ]);
    assert.deepEqual([...PURPOSE_OPTIONS], [
      'business',
      'pleasure',
      'safari',
      'camping',
      'tracking',
    ]);
  });

  it('groups layered categories cleanly', () => {
    assert.equal(getGroupedCategory('Base Layer'), 'top');
    assert.equal(getGroupedCategory('Mid Layer'), 'top');
    assert.equal(getGroupedCategory('Outer Layer / Shell'), 'outerwear');
    assert.equal(getGroupedCategory('Bottom'), 'bottom');
    assert.equal(getGroupedCategory('Full Body'), 'dress');
    assert.equal(getGroupedCategory('Footwear'), 'shoes');
    assert.equal(getGroupedCategory('Headwear'), 'accessory');
    assert.equal(getGroupedCategory('Unknown'), 'other');
  });

  it('validates and computes ISO dates correctly', () => {
    assert.equal(normalizeDateString('2026-06-20T09:00:00Z'), '2026-06-20');
    assert.equal(isValidIsoDate('2026-06-20'), true);
    assert.equal(isValidIsoDate('2026-02-30'), false);
    assert.equal(addDaysIso('2026-06-20', 5), '2026-06-25');
    assert.equal(computeTripDays('2026-06-20', '2026-06-25'), 5);
  });

  it('matches checklist/outfit items to closet items by id or cleaned title', () => {
    const closet = [
      { id: 'c1', title: 'Navy Wool Blazer' },
      { id: 'c2', title: 'White Cotton Linen Shirt' },
    ];
    assert.equal(findClosetMatch({ closet_item_id: 'c1' }, closet)?.id, 'c1');
    assert.equal(findClosetMatch({ title: 'Missing item: Navy Wool Blazer' }, closet)?.id, 'c1');
    assert.equal(findClosetMatch({ title: 'Cotton Linen Shirt' }, closet)?.id, 'c2');
    assert.equal(findClosetMatch({ title: 'Missing garment' }, closet), null);
  });

  it('extracts missing items from missing_items or falls back to outfits/packing_list', () => {
    const fromOutfits = extractMissingItemsPure({
      outfits: [
        {
          outfit_name: 'Outfit 1',
          items: [
            { status: 'closet', role: 'top', name: 'White Tee' },
            { status: 'missing', role: 'outerwear', name: 'Missing item: Beige Trench Coat' },
          ],
        },
      ],
    });
    assert.equal(fromOutfits.length, 1);
    assert.equal(fromOutfits[0].description, 'Beige Trench Coat');
    assert.equal(fromOutfits[0].reason_needed, 'Required for Outfit 1');

    const fromList = extractMissingItemsPure({
      packing_list: [
        { category: 'shoes', title: 'Hiking Boots', is_missing: true, recommendation_source: 'Local Store: REI' },
      ],
    });
    assert.equal(fromList.length, 1);
    assert.equal(fromList[0].description, 'Hiking Boots');
  });
});
