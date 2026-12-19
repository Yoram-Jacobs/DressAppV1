# ADR-0033: Extract `OutfitRouterHelpers` (`outfit_router_helpers.py`)

## Status
Accepted (Candidate 5 of Round 4 `architecture-review-20261219-201613.html`)

## Context
- `backend/app/api/v1/stylist.py:37–66` embedded Mongo `_id` stripping, multilingual placeholder title detection, and leaked-JSON title sanitization inside the router.
- `backend/app/api/v1/outfits.py:66–67` embedded `_safe_doc` inline.

## Decision
- Create pure `backend/app/services/outfit_router_helpers.py` exporting `PLACEHOLDER_SESSION_TITLES`, `BAD_SESSION_TITLE_TOKENS`, `safe_outfit_doc`, and `safe_stylist_session`.
- Rewire `outfits.py` and `stylist.py` preserving `_safe_doc` / `_safe_session` aliases.

## Verification
- WSL `pytest`: `backend/tests/test_outfit_router_helpers.py`.
