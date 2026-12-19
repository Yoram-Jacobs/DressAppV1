# ADR-0030: Shared `MarketplaceStoreCore` & `OutfitStoreCore`

## Status
Accepted (Candidate 2 of Round 4 `architecture-review-20261219-201613.html`)

## Context
- Web and Mobile maintained separate SWR cache windows, browse-filter keying, optimistic upsert/remove reducers, and incremental sync merges across `marketplaceStore` (385L / 334L) and `outfitStore` (247L / 258L).

## Decision
- Mirror **ADR-0027** (`ClosetStoreCore`) by adding pure, zero-DOM/RN cores in `packages/api-client/src/`:
  - `marketplaceStoreCore.js`: canonical SWR windows (`90s` / `60s` / `60s`), `normalizeBrowseFilterKey`, `isMarketplaceSlotFresh`, `upsertListingItem`, `removeListingItem`, `filterActiveListings`.
  - `outfitStoreCore.js`: canonical SWR windows (`5m` / `30s`), `isOutfitStoreFresh`, `sortOutfitsDesc`, `upsertOutfitItem`, `removeOutfitItem`, `mergeIncrementalOutfits`.
- Exported from `packages/api-client/src/index.js`.

## Verification
- `node --test packages/api-client/src/__tests__/marketplaceAndOutfitStoreCores.test.mjs`.
