# ADR-0018: Unify Garment Taxonomy and Garment Form Model in `@dressapp/api-client`

## Status
Accepted (Candidate 5 of `architecture-review-20261219-172221.html`)

## Context
- `apps/web/src/lib/taxonomy.js` (1,526 lines) and `apps/web/src/lib/garmentFormModel.js` (843 lines) stayed trapped inside `apps/web`, leaving Mobile with a drifting copy (`apps/mobile/src/lib/taxonomy.ts`, 788 lines) and inline form-mapping code inside `ClosetAddScreen.tsx` and `ItemDetailScreen.tsx`.
- Verified drift and bugs:
  1. **Pattern enum drift**: Web had `herringbone`, `polka`, `paisley`; Mobile had `polka_dot`, `animal_print`, `graphic`, `tie_dye`.
  2. **Currency list drift**: Web defined 23 currencies (`ALL_CURRENCY_OPTIONS`); Mobile `ItemDetailScreen.tsx` hardcoded only 11.
  3. **Hardcoded `'Private'` source**: `ClosetAddScreen.tsx` always sent `source: 'Private'`, even for marketplace intents (`for_sale`, `swap`, `donate`, `rent`).
  4. **Hardcoded `'USD'` currency**: `ClosetAddScreen.tsx` and `ItemDetailScreen.tsx` fell back to `'USD'` instead of `getDefaultCurrency(user)`.
  5. **Legacy `'Top'` category fallback**: `ItemDetailScreen.tsx` defaulted missing categories to `'Top'` instead of `'Base Layer'`.
  6. **Full-document `PATCH`**: `ItemDetailScreen.tsx` sent full payloads on save rather than dirty-diff patches.

## Decision
1. **Shared zero-DOM/RN modules in `packages/api-client/src/`**:
   - `unicodeMatch.js`: Multilingual Unicode word-boundary regex helpers.
   - `taxonomy.js`: Unified Web+Mobile taxonomy with the **merged `PATTERN_OPTIONS` union** (includes `animal_print`, `graphic`, `tie_dye`, and normalizes `polka_dot` → `polka`, `embroidery` → `embroidered`, `print` → `printed`, `camo`/`camouflaged` → `camouflage` via `normalizePatternCode`), safe no-`t` fallback in `fallback()`, pure `labelForFit(value, t, isRtl = false)`, and shared Mobile catalog helpers (`SUBCATEGORY_OPTIONS`, `COLOR_OPTIONS`, `FORMALITY_OPTIONS`, `INTENT_OPTIONS`, `labelForProfession`, `isHijabGarment`).
   - `garmentFormModel.js`: Pure form model (`EDITABLE_FIELDS`, `resolveDefaultGarmentSource`, `getDefaultCurrency`, `hydrateGarmentFromAnalysis`, `toGarmentFormState`, `buildGarmentPatch`, `buildGarmentCreatePayload`, etc.) accepting optional `localizeItem`, `formatter`, and `language` parameters with zero DOM/window reads.
   - Exported from `packages/api-client/src/index.js`.

2. **Thin re-export shims**:
   - `apps/web/src/lib/unicodeMatch.js`, `apps/web/src/lib/taxonomy.js` (injects `document.documentElement?.dir === 'rtl'` fallback for `labelForFit`), `apps/web/src/lib/garmentFormModel.js` (injects Web `formatCurrency`, `localizeStarterItem`, and `window` language fallback), and `apps/mobile/src/lib/taxonomy.ts` (typed shim preserving `TFunction` signatures). Avoids churning 47 existing importers.

3. **Mobile `ClosetAddScreen.tsx` & `ItemDetailScreen.tsx` fixes**:
   - Uses `resolveDefaultGarmentSource(resolvedIntent)` instead of hardcoded `'Private'`.
   - Uses `getDefaultCurrency(currentUser)` / `getDefaultCurrency(user)` instead of hardcoded `'USD'`.
   - Replaces Mobile's 11-item currency array with shared 23-item `ALL_CURRENCY_OPTIONS`.
   - Replaces legacy `'Top'` category fallback with `'Base Layer'`.
   - Normalizes patterns via `normalizePatternCode`.
   - Uses dirty-diff `PATCH` in `ItemDetailScreen.tsx` so untouched attributes are never overwritten.

## Verification
- `node --test packages/api-client/src/__tests__/taxonomyAndFormModel.test.mjs` (8/8 passed).
- Web tests: `garmentFormModel.test.js` & `layerTerminology.test.js`.
- Mobile TypeScript: `npx --prefix apps/mobile tsc --noEmit -p apps/mobile/tsconfig.json`.
