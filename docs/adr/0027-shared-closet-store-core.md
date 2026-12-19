# ADR-0027: Shared Pure `ClosetStoreCore` in `@dressapp/api-client`

## Status
Accepted (Candidate 5 of Round 3 `architecture-review-20261219-192301.html`)

## Context
- `apps/mobile/src/lib/stores/closetStore.ts` already bridges cleanly to `closetRepository` (**ADR-0004**), which must remain intact.
- Pure SWR freshness constants, descending sort, optimistic CRUD reducers, incremental merge logic, and slot-summary calculations lived inline inside `apps/web/src/lib/closetStore.js` (801L), unavailable to pure Node tests or cross-platform reuse.

## Decision
- Create pure, zero-DOM/RN `packages/api-client/src/closetStoreCore.js` exporting `CLOSET_FRESH_MS`, `CLOSET_MIN_INC_SYNC_MS`, `isClosetStoreFresh`, `sortClosetItemsDesc`, `upsertClosetItem`, `removeClosetItem`, `removeClosetItems`, `mergeIncrementalClosetItems`, and `computeClosetSlotSummary`.
- Export from `packages/api-client/src/index.js`.
- Preserves ADR-0004 `closetRepository` intact.

## Verification
- `node --test packages/api-client/src/__tests__/closetStoreCore.test.mjs`.
