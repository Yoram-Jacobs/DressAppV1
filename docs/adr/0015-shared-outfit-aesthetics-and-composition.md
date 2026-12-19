# ADR-0015: Shared Outfit Aesthetics & Cross-Platform Outfit Composition

## Status
Accepted (Candidate 2 of `architecture-review-20261219-172221.html`)

## Context
- `OutfitComposition` (`apps/web/src/lib/outfitComposition.js`, ADR-0011) and LRU-cached outfit evaluation (`apps/web/src/lib/outfitAesthetics.js`) lived inside `apps/web/src/lib/`, forcing Mobile and Marketplace Style Sandbox to duplicate the logic with active drift:
  - Mobile `DailySuggestionView.tsx` and `VirtualTryOnView.tsx` called `api.evaluateOutfit(...)` directly with no LRU cache, no in-flight deduplication, and 7 omitted fields (`cut`, `silhouette`, `sleeve_length`, `colors`, `avatar_fit.fit_level`, `location`, `event_name`).
  - Web `OutfitAestheticNotice.jsx` and Mobile `OutfitAestheticNotice.tsx` duplicated ~230 lines of issue key tables, translation, deduplication, culprit pill resolution, replacement merging, and gap-note localization.
  - Piece replacement was copy-pasted across 6 callers (`DailySuggestionView`, `VirtualTryOnView`, `OutfitPlannerView`, `StyleSandbox`, `StyleSandboxModal`, and `Suitcase`) with drifted mid-layer regexes and missing deduplication.
  - Mobile `DailySuggestionView.tsx` and `VirtualTryOnView.tsx` each carried an identical 94-line `resolveSlot` function.

## Decision
1. **Promote `outfitComposition.js` to `@dressapp/api-client` (`packages/api-client/src/outfitComposition.js`)**
   - Leaves `apps/web/src/lib/outfitComposition.js` as a thin compatibility re-export shim so all existing Web imports keep working untouched.
   - Absorbs the canonical multilingual `resolveGarmentSlot` (English/Hebrew/Arabic) and adds `resolveOutfitPieceIndex` plus `lockedItemIds` to `replaceOutfitPiece` so Style Sandbox never replaces its marketplace listing anchor.
   - Rewires `DailySuggestionView.tsx`, `VirtualTryOnView.tsx`, `OutfitPlannerView.tsx`, `StyleSandbox.jsx`, `StyleSandboxModal.tsx`, and `Suitcase.jsx` onto the shared module.

2. **Create Shared `outfitAesthetics.js` (`packages/api-client/src/outfitAesthetics.js`)**
   - Centralizes `AESTHETIC_ISSUE_*_KEYS`, `normalizeEvaluationPayloadItems`, `extractTightOverLooseConflict`, `enrichOutfitEvaluation`, `buildEvaluationItemSignature`, `buildEvaluationCacheKey`, `hasReplacementSuggestions`, `createOutfitEvaluationClient({ evaluateFn, maxEntries = 48 })` (LRU cache + in-flight dedupe), and `presentOutfitAestheticNotice(evaluation, { t, labelForRole, outfitItems, closetItems })`.
   - Web `apps/web/src/lib/outfitAesthetics.js` and Mobile `apps/mobile/src/hooks/useOutfitEvaluation.ts` become thin React hook adapters over `createOutfitEvaluationClient`.
   - Both `OutfitAestheticNotice.jsx` and `OutfitAestheticNotice.tsx` become thin renderers over `presentOutfitAestheticNotice` (~438 duplicated lines removed).

## Verification
- Web Jest: `sharedOutfitAesthetics.test.js`, `outfitComposition.test.js`, `outfitAesthetics.test.jsx`, `sandboxModel.test.js` — **4/4 suites, 31/31 tests passed**.
- Mobile TypeScript (`tsc --noEmit`) and Web production build (`yarn --cwd apps/web build`).
