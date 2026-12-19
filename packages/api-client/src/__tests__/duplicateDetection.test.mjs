import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HAMMING_THRESHOLD,
  HAMMING_THRESHOLD_STRICT,
  COLOR_THRESHOLD,
  hammingDistance,
  colorDistance,
  isDuplicateMatch,
  findDuplicatesInCloset,
} from '../index.js';

test('thresholds match backend image_hash.py defaults', () => {
  assert.equal(HAMMING_THRESHOLD, 10);
  assert.equal(HAMMING_THRESHOLD_STRICT, 3);
  assert.equal(COLOR_THRESHOLD, 220);
});

test('isDuplicateMatch enforces colour gate and strict no-colour fallback', () => {
  assert.equal(isDuplicateMatch({ shaA: 'abc', shaB: 'abc' }), true);

  // Same silhouette (Hamming 0) with very different colours -> NOT duplicate
  assert.equal(
    isDuplicateMatch({
      phashA: '0000000000000000',
      phashB: '0000000000000000',
      colorA: '000000000000000000000000',
      colorB: 'ffffffffffffffffffffffff',
    }),
    false
  );

  // Similar silhouette + similar colour -> duplicate
  assert.equal(
    isDuplicateMatch({
      phashA: '0000000000000000',
      phashB: '000000000000000f',
      colorA: '101010101010101010101010',
      colorB: '121212121212121212121212',
    }),
    true
  );

  // Missing colour signature uses strict threshold (<= 2)
  assert.equal(
    isDuplicateMatch({
      phashA: '0000000000000000',
      phashB: '0000000000000007', // Hamming = 3
    }),
    false
  );
  assert.equal(
    isDuplicateMatch({
      phashA: '0000000000000000',
      phashB: '0000000000000003', // Hamming = 2
    }),
    true
  );

  assert.equal(hammingDistance('00', 'ff'), 8);
  assert.equal(colorDistance('0000', '0a0a'), 20);
});

test('findDuplicatesInCloset flags intra-batch SHA duplicates and closet duplicates without legacy URLs', () => {
  const { matches } = findDuplicatesInCloset(
    [
      { sha256: 'same-sha', phash: '0000000000000000', filename: 'a.jpg' },
      { sha256: 'same-sha', phash: '0000000000000000', filename: 'a-copy.jpg' },
      { sha256: 'closet-sha', phash: '1111111111111111', filename: 'b.jpg' },
    ],
    [
      {
        id: 'item-1',
        title: 'Blue Tee',
        source_sha256: 'closet-sha',
        clean_image_url: 'https://cdn/clean.png',
        segmented_image_url: 'https://cdn/seg.png',
        original_image_url: 'https://cdn/orig.png',
      },
    ]
  );

  assert.equal(matches.length, 2);
  assert.equal(matches[0].existing.item_type, 'Batch Photo');
  assert.equal(matches[1].existing.id, 'item-1');
  assert.equal(matches[1].existing.thumbnail_data_url, 'https://cdn/clean.png');

  // If neither thumbnail_data_url nor clean_image_url exists, returns null (never segmented/original)
  const legacyOnly = findDuplicatesInCloset(
    [{ sha256: 'leg-sha', filename: 'leg.jpg' }],
    [{ id: 'item-2', source_sha256: 'leg-sha', segmented_image_url: 'https://cdn/seg.png', original_image_url: 'https://cdn/orig.png' }]
  );
  assert.equal(legacyOnly.matches[0].existing.thumbnail_data_url, null);
});
