import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TREND_SCOUT_FRESH_MS,
  TREND_SCOUT_ERROR_COOLDOWN_MS,
  buildTrendCacheKey,
  isTrendCacheFresh,
  collectTrendCardsForContext,
} from '../trendScoutStoreCore.js';
import {
  DAILY_SUGGESTIONS_FRESH_MS,
  hasDailyProposalAccess,
  isDailySuggestionsFresh,
  extractProposalList,
} from '../dailySuggestionsStoreCore.js';

describe('TrendScoutStoreCore (ADR-0038)', () => {
  it('normalizes cache keys consistently across Web and Mobile', () => {
    assert.equal(buildTrendCacheKey('en-US', 'Israel', 'Women'), 'en:IL:women');
    assert.equal(buildTrendCacheKey('HE', 'il', null), 'he:IL:all');
    assert.equal(buildTrendCacheKey(undefined, '', undefined), 'en::all');
  });

  it('evaluates freshness for both Web (lastSync/lastDate) and Mobile (lastFetch/cachedDate) shapes', () => {
    const now = 10_000_000;
    assert.equal(TREND_SCOUT_FRESH_MS, 15 * 60 * 1000);
    assert.equal(TREND_SCOUT_ERROR_COOLDOWN_MS, 15 * 1000);

    assert.equal(isTrendCacheFresh({ lastDate: '2026-12-19', lastSync: now - 1000 }, '2026-12-19', now), true);
    assert.equal(isTrendCacheFresh({ cachedDate: '2026-12-19', lastFetch: now - 1000 }, '2026-12-19', now), true);
    assert.equal(isTrendCacheFresh({ lastDate: '2026-12-18', lastSync: now - 1000 }, '2026-12-19', now), false);
    assert.equal(
      isTrendCacheFresh({ lastDate: '2026-12-19', lastSync: now - 20 * 60 * 1000 }, '2026-12-19', now),
      false
    );
    assert.equal(
      isTrendCacheFresh({ cachedDate: '2026-12-19', lastFetch: now - 20 * 60 * 1000 }, '2026-12-19', now, 30 * 60 * 1000),
      true
    );
  });

  it('merges matching context entries, backfills gender, and deduplicates cards', () => {
    const entries = [
      ['en:IL:women', { gender: 'women', cards: [{ id: '1', headline: 'A' }, { id: '2', headline: 'B' }] }],
      ['en:IL:men', { gender: 'men', cards: [{ id: '2', headline: 'B' }, { source_url: 'https://x', headline: 'C' }] }],
      ['he:IL:women', { gender: 'women', cards: [{ id: '99', headline: 'Wrong lang' }] }],
    ];
    const merged = collectTrendCardsForContext(entries, 'en-GB', 'Israel');
    assert.equal(merged.length, 3);
    assert.equal(merged[0].gender, 'women');
    assert.equal(merged[2].gender, 'men');
    assert.deepEqual(merged.map((c) => c.id || c.headline), ['1', '2', 'C']);
  });
});

describe('DailySuggestionsStoreCore (ADR-0038)', () => {
  it('evaluates access and freshness', () => {
    assert.equal(DAILY_SUGGESTIONS_FRESH_MS, 15 * 60 * 1000);
    assert.equal(hasDailyProposalAccess(null), false);
    assert.equal(hasDailyProposalAccess({}), false);
    assert.equal(hasDailyProposalAccess({ id: 'u1' }), true);

    const now = 5_000_000;
    assert.equal(isDailySuggestionsFresh(0, now), false);
    assert.equal(isDailySuggestionsFresh(now - 60_000, now), true);
    assert.equal(isDailySuggestionsFresh(now - 20 * 60_000, now), false);
    assert.equal(isDailySuggestionsFresh(now - 20 * 60_000, now, 60 * 60_000), true);
  });

  it('extracts proposal lists from API payloads', () => {
    assert.deepEqual(extractProposalList(null), []);
    assert.deepEqual(extractProposalList({ id: 'p1' }), [{ id: 'p1' }]);
    assert.deepEqual(extractProposalList({ all_proposals: [{ id: 'p1' }, { id: 'p2' }] }), [
      { id: 'p1' },
      { id: 'p2' },
    ]);
  });
});
