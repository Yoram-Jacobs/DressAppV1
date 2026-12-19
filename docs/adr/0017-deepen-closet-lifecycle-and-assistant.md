# ADR-0017: Deepen Closet Item Lifecycle and Garment Assistant behind `CreditLedger`

## Status
Accepted (Candidate 4 of `architecture-review-20261219-172221.html`)

## Context
- `backend/app/api/v1/closet/ingestion.py` (~2,494 lines) and `backend/app/api/v1/closet/items.py` (~1,160 lines) had accumulated coupled persistence, credit-ledger, and AI-orchestration logic inside FastAPI routers:
  1. **Router-to-router import**: `ingestion.py` imported `save_closet_item_document` directly from `items.py`.
  2. **Manual `credit_buckets` loop & unrefunded failure paths**: `ingestion.py` bypassed `CreditLedger` ([ADR-0010](0010-deep-credit-ledger.md)) with an inline `credit_buckets` check/loop, failed to refund on 4 downstream error paths, and swallowed HTTP `402` responses into `503`.
  3. **Stale model hardcoding**: `chat_analyse_item` hardcoded `"gemini-3.5-flash-lite"`, diverging from the developer-fixed `"gemini-3.5-flash"` policy established in [ADR-0016](0016-extract-size-chart-and-body-sizing.md).
  4. **Deprecated duplicate-detection endpoint**: Web (`duplicateDetection.js`) had already migrated to local-first `findDuplicatesInCloset`, while Mobile (`ClosetAddScreen.tsx`) still invoked the deprecated `POST /closet/preflight` endpoint via `packages/api-client/src/closet.js`.

## Decision
1. **Extract `closet_item_lifecycle.py` (`backend/app/services/closet_item_lifecycle.py`)**
   - Moves `save_closet_item_document` verbatim into a dedicated service module, breaking the `ingestion.py -> items.py` router-to-router import.
   - Both `ingestion.py` and `items.py` (`1,160 → 627` lines) now import from `app.services.closet_item_lifecycle`.

2. **Deep Service & Ports Seam — `GarmentAssistantService` (`backend/app/services/garment_assistant.py`)**
   - Encapsulates `ensure_free_tier_credits`, `reanalyze_garment`, `edit_garment_image`, `repair_garment_image`, `run_chat_image_edit`, `filter_metadata_updates`, `strip_json_fence`, and `build_reconstruction_metadata` behind `GarmentAssistantPorts`.
   - Uses atomic ADR-0010 `CreditChargeReceipt.refund()` (`_safe_refund`) on every failure path, removes the manual `credit_buckets` loop, and propagates HTTP `402` cleanly instead of swallowing it into `503`.
   - **Developer-fixed model policy**: `DEFAULT_ASSISTANT_MODEL = "gemini-3.5-flash"` (users cannot switch models; updated by the developer when a better cost-competitive model ships).

3. **Align Mobile with Web Duplicate Detection**
   - Removes the deprecated `api.preflightDuplicates(...)` call from `apps/mobile/src/screens/closet/ClosetAddScreen.tsx` so Mobile relies solely on local-first `findDuplicatesInCloset`, matching Web.
   - Deletes the dead `preflightDuplicates` method from `packages/api-client/src/closet.js`.
   - Removes the deprecated `PreflightPhotoIn` / `PreflightIn` / `POST /closet/preflight` endpoint from `backend/app/api/v1/closet/ingestion.py` (`2,494 → 2,078` lines).

## Verification
- Backend WSL `pytest`: `tests/test_garment_assistant.py`, `tests/test_analysis_save_rule.py`, `tests/test_receipt_parsing.py`.
- Router import check: `INGESTION_ROUTES: 10`, `ITEMS_ROUTES: 35`, `ASSISTANT_MODEL: gemini-3.5-flash`.
- Mobile TypeScript check: `npx --prefix apps/mobile tsc --noEmit -p apps/mobile/tsconfig.json` (exit 0).
