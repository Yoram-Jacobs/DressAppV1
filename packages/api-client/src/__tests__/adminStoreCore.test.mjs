import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_CACHE_LIFETIME_MS,
  createInitialAdminState,
  isAdminSliceFresh,
} from '../adminStoreCore.js';

describe('AdminStoreCore (ADR-0042)', () => {
  it('returns fresh independent initial state objects with default campaignsStatus', () => {
    const a = createInitialAdminState();
    const b = createInitialAdminState();
    assert.notEqual(a, b);
    assert.equal(a.campaignsStatus, 'pending_approval');
    assert.equal(a.lastOverviewSync, 0);
    assert.equal(a.loadingOverview, false);
    assert.equal(ADMIN_CACHE_LIFETIME_MS, 5 * 60 * 1000);
  });

  it('evaluates slice freshness accurately', () => {
    const now = 10_000_000;
    assert.equal(isAdminSliceFresh(null, now - 1000, now), false);
    assert.equal(isAdminSliceFresh({}, 0, now), false);
    assert.equal(isAdminSliceFresh({}, now - 60_000, now), true);
    assert.equal(isAdminSliceFresh({}, now - 6 * 60_000, now), false);
  });
});
