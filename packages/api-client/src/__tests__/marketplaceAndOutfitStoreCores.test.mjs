import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MARKETPLACE_BROWSE_STALE_MS,
  normalizeBrowseFilterKey,
  isMarketplaceSlotFresh,
  upsertListingItem,
  removeListingItem,
  filterActiveListings,
  OUTFIT_FRESH_MS,
  isOutfitStoreFresh,
  upsertOutfitItem,
  removeOutfitItem,
  mergeIncrementalOutfits,
} from '../index.js';

test('marketplaceStoreCore handles filter keys, freshness, and listing CRUD', () => {
  assert.equal(normalizeBrowseFilterKey({ b: '2', a: '1', empty: '' }), '{"a":"1","b":"2"}');
  assert.equal(isMarketplaceSlotFresh(1000, MARKETPLACE_BROWSE_STALE_MS, 1000 + 1000), true);
  assert.equal(isMarketplaceSlotFresh(0), false);

  const l1 = upsertListingItem([], { id: 'l1', title: 'Coat', status: 'active' });
  const l2 = upsertListingItem(l1, { id: 'l2', title: 'Sold Hat', status: 'sold' });
  assert.equal(filterActiveListings(l2).length, 1);
  assert.deepEqual(removeListingItem(l2, 'l1').map((x) => x.id), ['l2']);
});

test('outfitStoreCore handles freshness, sorting, and incremental merge', () => {
  assert.equal(OUTFIT_FRESH_MS, 5 * 60 * 1000);
  assert.equal(isOutfitStoreFresh(1000, 2000), true);
  assert.equal(isOutfitStoreFresh(1000, 1000 + OUTFIT_FRESH_MS), false);

  const initial = [
    { id: 'o1', title: 'Old', date: '2026-01-01' },
    { id: 'o2', title: 'Drop', date: '2026-01-02' },
  ];
  const merged = mergeIncrementalOutfits(
    initial,
    [{ id: 'o1', title: 'Updated' }, { id: 'o3', title: 'New', date: '2026-01-03' }],
    ['o2']
  );
  assert.deepEqual(merged.map((x) => x.id), ['o3', 'o1']);
  assert.equal(merged[1].title, 'Updated');
  assert.deepEqual(removeOutfitItem(upsertOutfitItem(merged, { id: 'o4', date: '2026-01-04' }), 'o3').map((x) => x.id), ['o4', 'o1']);
});
