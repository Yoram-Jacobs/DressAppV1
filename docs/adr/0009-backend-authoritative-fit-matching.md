# ADR-0009: Backend-Authoritative Fit Matching & Shared Thin Presenter

* **Status:** Accepted
* **Date:** 2026-12-19
* **Context:** [CONTEXT.md](../../CONTEXT.md), [ADR-0001](0001-domain-driven-restructuring.md)

## Context

Size parsing, gender inference, category classification, and tolerance rules were previously triplicated across Python (`backend/app/services/fit_matching.py`, 682 L), Web JS (`apps/web/src/lib/fitCompatibility.js`, 666 L + `size_preferences.js`, 109 L), and Mobile TS (`apps/mobile/src/lib/fitCompatibility.ts`, 776 L + `size_preferences.ts`, 84 L) — over 2,300 lines with live drift: the backend accepted numeric apparel size differences up to `<= 1.0` (`fits_me_eligible: true`), while Web and Mobile flagged a Size Mismatch above `0.5`. Additionally, `GET /api/v1/listings` and `GET /api/v1/listings/stream` duplicated query construction, `$geoNear` pipeline setup, and `fits_me` hydration/filtering.

## Decision

1. **One Backend Authority (`backend/app/services/fit_matching.py`):**
   - Enrich `FitMatchResult` (`backend/app/models/schemas.py`) so `listing.fit_match` carries the complete, privacy-safe verdict across all three methods (`body_measurements`, `label_fallback`, `accessory_exempt`), adding `listing_gender`, `buyer_gender`, `size_match`, `size_difference`, and `buyer_size` while keeping the strict privacy invariant (zero raw seller measurements exposed).
   - Add Hebrew/localized category keywords to `classify_category_group`.
   - Standardize label comparison in `compare_labels()` with **Option A strict `<= 0.5` numeric tolerance** for both footwear and apparel (eliminating the `1.0` vs `0.5` drift).

2. **One Listing Query Implementation (`backend/app/api/v1/listings.py`):**
   - Extract `_build_listing_browse_query`, `_build_geo_near_opts`, `_decorate_listing_doc`, and `_fetch_fits_me_candidates` so `GET /api/v1/listings` and `GET /api/v1/listings/stream` execute the exact same filter, geo, decoration, and `fits_me` logic.

3. **One Shared Thin Presenter & Size Helper (`@dressapp/api-client`):**
   - Add `packages/api-client/src/fitPresenter.js` (`presentListingFit`, `checkListingFit`, `getCardFitBadge`) strictly formatting `listing.fit_match` into localized badges, titles, reasoning points, and dimension rows — zero client-side size parsing, unit conversion, or gender regexes. When `listing.fit_match` is absent (logged-out visitors, seller viewing own listing, or unhydrated cache), return a neutral compatible verdict.
   - Add `packages/api-client/src/sizePreferences.js` (`deriveSizeFromPreferences`) combining web and mobile aliases.
   - Replace `apps/web/src/lib/fitCompatibility.js`, `apps/web/src/lib/size_preferences.js`, `apps/mobile/src/lib/fitCompatibility.ts`, and `apps/mobile/src/lib/size_preferences.ts` with thin re-export wrappers.

## Consequences

- **Positive:** Deletes ~1,400+ lines of duplicated client size math and eliminates tolerance drift across Backend, Web, and Mobile.
- **Positive:** `GET /api/v1/listings` and `GET /api/v1/listings/stream` stay guaranteed in parity through one shared query path.
- **Positive:** Server privacy invariant holds on every endpoint (raw seller measurements never leave the backend).
- **Trade-off:** Offline cached listings without `fit_match` show no client-computed mismatch banner until re-fetched online.
