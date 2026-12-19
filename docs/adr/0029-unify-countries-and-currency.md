# ADR-0029: Unify `Countries` & `Currency` in `@dressapp/api-client`

## Status
Accepted (Candidate 1 of Round 4 `architecture-review-20261219-201613.html`)

## Context
- `apps/web/src/lib/countries.js` (344L) and `apps/web/src/lib/currency.js` (93L) were trapped in `apps/web`.
- `apps/mobile/src/lib/country.ts` (36L) duplicated only a 10-country lookup table (`toCountryCode`) with an `'IL'` default.

## Decision
1. Promote pure `countries.js` (adding `toCountryCode(val, fallback = 'US')` backed by `resolveCountry`) and `currency.js` (`normalizeCurrency`, `formatCurrency`) into `packages/api-client/src/`, exported from `index.js`.
2. Convert `apps/web/src/lib/countries.js`, `apps/web/src/lib/currency.js`, and `apps/mobile/src/lib/country.ts` into thin re-export shims.
3. Default `toCountryCode` fallback to `'US'` per explicit user instruction.

## Verification
- `node --test packages/api-client/src/__tests__/countriesAndCurrency.test.mjs`.
- Mobile TypeScript: `npx --prefix apps/mobile tsc --noEmit -p apps/mobile/tsconfig.json`.
