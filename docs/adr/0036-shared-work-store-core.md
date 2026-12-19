# ADR-0036: Shared Pure `WorkStoreCore` in `@dressapp/api-client`

## Status
Accepted (Candidate 4 of Round 5 `architecture-review-20261219-203517.html`)

## Context
- `apps/web/src/lib/workStore.js` (377L) held polling thresholds and `isItemWorkPending` inline.
- `apps/mobile/src/lib/stores/workStore.ts` (103L) held background job counting and pruning inline.

## Decision
- Create pure, zero-DOM/RN `packages/api-client/src/workStoreCore.js` exporting `WORK_POLL_INTERVAL_MS`, `WORK_MIN_POLL_GAP_MS`, `WORK_ITEM_POLL_TIMEOUT_MS`, `isItemWorkPending`, `summarizeWorkJobs`, and `pruneCompletedWorkJobs`.
- Export from `packages/api-client/src/index.js`.

## Verification
- `node --test packages/api-client/src/__tests__/workStoreCore.test.mjs`.
