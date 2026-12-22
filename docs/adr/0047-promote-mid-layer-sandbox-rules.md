# ADR-0047: Preserve `mid_layer` Slot Rules in `sandboxModel.js`

- **Status**: Accepted
- **Date**: 2026-12-22
- **Scope**: `packages/api-client/src/sandboxModel.js`, `apps/web/src/lib/__tests__/sandboxModel.test.js`

## Context
`sandboxModel.js` already categorized `mid_layer` items into `midLayers` and kept `mid_layer` distinct in `buildManualPiecesMap` when `outerwear` was occupied. However, `resolveCompletedLookPieces`, `buildCompletedLookPiecesMap`, `buildManualLookSavePayload`, and `buildSandbox3DOutfit` still passed `item.category` through `normalizeSandboxCategory`, flattening `mid_layer` hoodies/sweaters/vests into `'outerwear'` and allowing them to collide with or overwrite an outer shell.

## Decision
Add `resolveSandboxSlot(item, fallbackRole)` to `packages/api-client/src/sandboxModel.js`:
- Calls `normalizeSandboxCategory`, and when the result is `'top'` or `'outerwear'`, checks `resolveEffectiveCategoryKey(item)` and preserves `'mid_layer'`.
- Wire `resolveSandboxSlot` into `resolveCompletedLookPieces`, `buildCompletedLookPiecesMap`, `buildManualLookSavePayload`, and `buildSandbox3DOutfit`.

## Consequences
- Both Web (`StyleSandbox.jsx`) and Mobile (`StyleSandboxModal.tsx`) preserve distinct `mid_layer` and `outerwear` slots through completion, avatar maps, saved outfits, and 3D try-on handoffs.
- Zero breaking changes for existing callers or 4-slot looks.
