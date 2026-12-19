# ADR-0025: Extract `ReceiptIngestion` & `ClosetRepairRunner`

## Status
Accepted (Candidate 3 of Round 3 `architecture-review-20261219-192301.html`)

## Context
- `backend/app/api/v1/closet/dpp_receipts.py` (764L) embedded Gemini Vision invocation (still reading `resolve_user_gemini_model(user)` instead of the developer-fixed `gemini-3.5-flash` policy from ADR-0016/0017), tracking-parameter URL sanitization, and retail `Referer` selection inside the FastAPI router.
- `backend/app/api/v1/closet/repairs.py` (693L) embedded hash-repair projection, NDJSON line serialization, and summary framing inline.

## Decision
1. **New `backend/app/services/receipt_ingestion.py`**:
   - Locks `DEFAULT_RECEIPT_MODEL = "gemini-3.5-flash"`.
   - Centralizes `is_invalid_api_key_error`, `sanitize_product_url`, `resolve_retail_referer`, and port-injected `call_gemini_vision_with_fallback`.
   - Preserves `app.api.v1.closet.dpp_receipts.get_garment_vision_service` for `test_receipt_parsing.py`.
2. **New `backend/app/services/closet_repair_runner.py`**:
   - Centralizes `ndjson_line`, `build_repair_hash_projection`, and `build_repair_summary`.

## Verification
- WSL `pytest`: `tests/test_receipt_and_repair_modules.py` + `tests/test_receipt_parsing.py`.
