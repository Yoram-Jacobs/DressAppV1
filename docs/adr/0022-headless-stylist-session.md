# ADR-0022: Headless `StylistSession` Store in `@dressapp/api-client`

## Status
Accepted (Candidate 9 of `architecture-review-20261219-172221.html`)

## Context
- `apps/web/src/lib/stylistStore.js` (214 lines) kept Stylist session caching and in-flight deduplication trapped inside `apps/web`.
- `apps/mobile/src/components/stylist/StylistChatView.tsx` duplicated fallback detection and turn error handling inline, introducing:
  1. A mixed Hebrew/Arabic typo (`'משكلة في إعداد التوصية'` instead of `'مشكلة في إعداد التوصية'`) at line 881.
  2. Missing HTTP `402` quota classification and missing optimistic turn rollback in the voice message error handler.

## Decision
1. **New pure module `packages/api-client/src/stylistSession.js`** (exported from `packages/api-client/src/index.js`):
   - `createStylistSessionStore({ api, freshMs })` — cached sessions, in-flight deduplication, `replaceMessage`, `rollbackMessage`.
   - `isFallbackStylistReply(rawText)` — canonical EN/HE/AR fallback matcher (fixes the Arabic typo).
   - `classifyStylistError(err)` — distinguishes HTTP `402` / quota errors from generic failures.
   - `hydrateStylistHistoryMessages(messages)`.
2. **Thin Web adapter**: `apps/web/src/lib/stylistStore.js` wraps `createStylistSessionStore({ api })` via `useSyncExternalStore`.
3. **Mobile fixes**: `apps/mobile/src/components/stylist/StylistChatView.tsx` uses `isFallbackStylistReply`, `classifyStylistError`, and rolls back the optimistic voice message on API failure.

## Verification
- `node --test packages/api-client/src/__tests__/stylistSession.test.mjs`
- Mobile TypeScript: `npx --prefix apps/mobile tsc --noEmit -p apps/mobile/tsconfig.json`
