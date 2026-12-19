# ADR-0023: Unify `DuplicateDetection` & Clean Legacy Image Fields

## Status
Accepted (Candidate 1 of Round 3 `architecture-review-20261219-192301.html`)

## Context
- `apps/web/src/lib/duplicateDetection.js` (292L) and `apps/mobile/src/lib/duplicateDetection.ts` (266L) duplicated perceptual-hash and colour-distance matching.
- Mobile had drifted with two live bugs:
  1. Accepted `colorA`/`colorB` but ignored them (dropping the colour gate and strict no-colour threshold `<= 2`).
  2. Ran lenient pHash matching inside the same upload batch instead of exact SHA-256 matching.
- Production MongoDB audit (`546` closet items): `14` still carried leftover `segmented_image_url`, `23` carried leftover `original_image_url`, and **`0`** items relied on them exclusively (`0` listings carried either).

## Decision
1. **New pure module `packages/api-client/src/duplicateDetection.js`** (exported from `packages/api-client/src/index.js`):
   - Single source of truth matching `backend/app/services/image_hash.py` (`HAMMING_THRESHOLD=10`, `HAMMING_THRESHOLD_STRICT=3`, `COLOR_THRESHOLD=220`).
   - Flags exact SHA-256 duplicates within the upload batch and colour-gated pHash / SHA-256 duplicates against the closet snapshot.
   - Trims thumbnail fallback chain to `thumbnail_data_url || clean_image_url || null` (dropping `segmented_image_url` and `original_image_url`).
2. **Thin shims**: Web `duplicateDetection.js` and Mobile `duplicateDetection.ts` (retaining `computeSha256` via `expo-crypto`).
3. **Production MongoDB cleanup**: `$unset` leftover `segmented_image_url` and `original_image_url` fields on `closet_items`.

## Verification
- `node --test packages/api-client/src/__tests__/duplicateDetection.test.mjs`
- Mobile TypeScript: `npx --prefix apps/mobile tsc --noEmit -p apps/mobile/tsconfig.json`
