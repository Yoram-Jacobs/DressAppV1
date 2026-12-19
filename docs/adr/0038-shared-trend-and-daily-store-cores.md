# ADR-0038: Shared `TrendScoutStoreCore` and `DailySuggestionsStoreCore`

- **Status**: Accepted
- **Date**: 2026-12-19

## Context
Web and Mobile duplicated Trend Scout cache-key construction, freshness checks, and card deduplication across `apps/web/src/lib/trendScoutStore.js` and `apps/mobile/src/lib/stores/trendScoutStore.ts`, and had already drifted on country normalization (Web used raw uppercase country strings; Mobile used `toCountryCode`). `dailySuggestionsStore` similarly duplicated freshness and proposal-access helpers across Web and Mobile.

## Decision
- Create `packages/api-client/src/trendScoutStoreCore.js` exporting `TREND_SCOUT_FRESH_MS`, `TREND_SCOUT_ERROR_COOLDOWN_MS`, `buildTrendCacheKey` (using `toCountryCode`), `isTrendCacheFresh`, and `collectTrendCardsForContext`.
- Create `packages/api-client/src/dailySuggestionsStoreCore.js` exporting `DAILY_SUGGESTIONS_FRESH_MS`, `hasDailyProposalAccess`, `isDailySuggestionsFresh`, and `extractProposalList`.
- Re-export both from `packages/api-client/src/index.js` and wire Web and Mobile store adapters to import from bare `'@dressapp/api-client'`.
- Preserve Mobile's existing `30m` (Trend Scout) and `60m` (Daily Suggestions) TTL overrides.
- Add `packages/api-client/src/__tests__/trendAndDailyStoreCores.test.mjs`.

## Consequences
- Completes the shared store-core family alongside ADR-0027 (`ClosetStoreCore`), ADR-0030 (`MarketplaceStoreCore`/`OutfitStoreCore`), and ADR-0036 (`WorkStoreCore`).
- Eliminates Web/Mobile country-code cache-key drift while keeping AsyncStorage and React subscriptions platform-local.
