# ADR-0037: Unify `FashionSynonyms` in `@dressapp/api-client`

- **Status**: Accepted
- **Date**: 2026-12-19

## Context
`apps/web/src/lib/fashionSynonyms.js` (147L) and `apps/mobile/src/lib/fashionSynonyms.ts` (147L) were byte-for-byte identical except for three TypeScript annotations. Any multilingual synonym update required editing both copies separately.

## Decision
- Create `packages/api-client/src/fashionSynonyms.js` as the single zero-DOM/RN canonical module exporting `FASHION_SYNONYMS` and `getSearchNeedles` (with JSDoc types).
- Re-export both from `packages/api-client/src/index.js`.
- Replace `apps/web/src/lib/fashionSynonyms.js` and `apps/mobile/src/lib/fashionSynonyms.ts` with 1-line re-export shims using bare `'@dressapp/api-client'` imports, leaving all 4 callers untouched.
- Add `packages/api-client/src/__tests__/fashionSynonyms.test.mjs` covering empty/hash-only inputs, EN↔HE symmetry, multi-word expansion, and deduplication.

## Consequences
- Single source of truth for Web and Mobile search synonym expansion (mirroring ADR-0018/0023/0029).
- Zero behavioral change; strictly removes verbatim duplication.
