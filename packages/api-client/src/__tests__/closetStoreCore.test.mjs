import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CLOSET_FRESH_MS,
  CLOSET_MIN_INC_SYNC_MS,
  isClosetStoreFresh,
  upsertClosetItem,
  removeClosetItem,
  removeClosetItems,
  mergeIncrementalClosetItems,
  computeClosetSlotSummary,
} from '../index.js';

test('freshness constants and predicate match canonical SWR windows', () => {
  assert.equal(CLOSET_FRESH_MS, 5 * 60 * 1000);
  assert.equal(CLOSET_MIN_INC_SYNC_MS, 30 * 1000);
  assert.equal(isClosetStoreFresh(0, 1000), false);
  assert.equal(isClosetStoreFresh(1000, 1000 + CLOSET_FRESH_MS - 1), true);
  assert.equal(isClosetStoreFresh(1000, 1000 + CLOSET_FRESH_MS), false);
});

test('optimistic reducers upsert, patch, and remove without mutating input', () => {
  const initial = [
    { id: 'b', title: 'Boots', category: 'Footwear', created_at: '2026-01-02T00:00:00Z' },
    { id: 'a', title: 'Tee', category: 'Base Layer', created_at: '2026-01-01T00:00:00Z' },
  ];
  const added = upsertClosetItem(initial, { id: 'c', title: 'Coat', category: 'Outer Layer / Shell', created_at: '2026-01-03T00:00:00Z' });
  assert.deepEqual(added.map((x) => x.id), ['c', 'b', 'a']);
  assert.equal(initial.length, 2);

  const patched = upsertClosetItem(added, { id: 'a', title: 'Navy Tee' });
  assert.equal(patched.find((x) => x.id === 'a').title, 'Navy Tee');
  assert.equal(patched.find((x) => x.id === 'a').category, 'Base Layer');

  assert.deepEqual(removeClosetItem(patched, 'b').map((x) => x.id), ['c', 'a']);
  assert.deepEqual(removeClosetItems(patched, ['c', 'a']).map((x) => x.id), ['b']);
});

test('mergeIncrementalClosetItems and computeClosetSlotSummary handle updates and deletes', () => {
  const existing = [
    { id: '1', title: 'Old', category: 'Base Layer', created_at: '2026-01-01T00:00:00Z' },
    { id: '2', title: 'Remove Me', category: 'Bottom', created_at: '2026-01-02T00:00:00Z' },
  ];
  const merged = mergeIncrementalClosetItems(
    existing,
    [
      { id: '1', title: 'Updated' },
      { id: '3', title: 'New Hat', category: 'Accessories', created_at: '2026-01-03T00:00:00Z' },
    ],
    ['2']
  );
  assert.deepEqual(merged.map((x) => x.id), ['3', '1']);
  assert.equal(merged.find((x) => x.id === '1').title, 'Updated');

  const summary = computeClosetSlotSummary(merged);
  assert.equal(summary.total, 2);
  assert.deepEqual(summary.byCategory, { Accessories: 1, 'Base Layer': 1 });
});
