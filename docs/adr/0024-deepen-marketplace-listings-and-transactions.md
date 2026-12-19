# ADR-0024: Deepen Marketplace `Listings` & `Transactions`

## Status
Accepted (Candidate 2 of Round 3 `architecture-review-20261219-192301.html`)

## Context
- `backend/app/api/v1/listings.py` (1,116L) embedded pure category-synonym filters, haversine/geo-distance math, browse-payload sanitization, MongoDB query builders, and `geoNear` options inside the FastAPI router.
- `backend/app/api/v1/transactions.py` (859L) embedded URL resolution, listing-item snapshot enrichment (still projecting deleted `segmented_image_url`/`original_image_url`), and transaction transition logic inside the router.

## Decision
1. **New pure module `backend/app/services/listing_catalog.py`**:
   - Centralizes `CATEGORY_SYNONYMS`, `build_category_filter`, `haversine_distance`, `calculate_distance_km`, `sanitize_listing_browse_doc`, `build_listing_browse_query`, `build_geo_near_opts`, and `decorate_listing_doc`.
   - Re-exported in `listings.py` for zero caller breakage (`-205` lines in router).
2. **New module `backend/app/services/transaction_lifecycle.py`**:
   - Centralizes `derive_app_url`, `build_action_url`, `can_transition_transaction`, `now_iso`, and `load_listing_item_snapshot` (without legacy `segmented_image_url`/`original_image_url` projection keys).
   - Rewired in `transactions.py` (`-62` lines in router).

## Verification
- WSL `pytest`: `backend/tests/test_marketplace_modules.py`.
- Import check for `listings` and `transactions` routers.
