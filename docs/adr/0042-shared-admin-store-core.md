# ADR-0042: Shared `AdminStoreCore` in `@dressapp/api-client`

- **Status**: Accepted
- **Date**: 2026-12-19

## Context
`apps/web/src/lib/adminStore.js` (270L) and `apps/mobile/src/lib/stores/adminStore.ts` (310L) duplicated the exact 25-field initial admin console state, 5-minute TTL constant, and slice freshness checks.

## Decision
- Create `packages/api-client/src/adminStoreCore.js` exporting `ADMIN_CACHE_LIFETIME_MS`, `createInitialAdminState()`, and `isAdminSliceFresh()`.
- Re-export all three from `packages/api-client/src/index.js`.
- Wire both Web and Mobile `adminStore` adapters via bare `'@dressapp/api-client'` imports.
- Add `packages/api-client/src/__tests__/adminStoreCore.test.mjs`.

## Consequences
- Single source of truth for admin store state shape and freshness across Web and Mobile (matching ADR-0027/0030/0036/0038).
