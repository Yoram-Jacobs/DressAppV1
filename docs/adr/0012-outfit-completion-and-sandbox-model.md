# ADR-0012: Extract Style Sandbox Outfit Completion & Shared Sandbox Model

## Status
Accepted (Candidate 6 of `architecture-review-20261219-035141.html`)

## Context
- Backend: `POST /api/v1/closet/complete-outfit` lived as an ~850-line route handler inside `backend/app/api/v1/closet/search_stats.py`, mixing FashionCLIP centroid math, Mongo repository calls, weather lookup, RAG axiom retrieval, Gemini stylist invocation, aesthetic repair, and credit refunds via lazy imports. Unit tests were forced to monkeypatch router internals.
- Frontend: `apps/web/src/components/market/StyleSandbox.jsx` and `apps/mobile/src/components/market/StyleSandboxModal.tsx` duplicated category normalization (`normCat`), 4-slot closet bucketing, manual/completed 2D/3D avatar pieces maps, color extraction, `completeOutfit` / `saveOutfit` payload builders, and 3D dressing-room handoff shaping.

## Decision
1. **Backend Deep Module & Ports Seam — `OutfitCompletionService` (`backend/app/services/outfit_completion_service.py`)**
   - Encapsulates the full completion pipeline behind `complete_outfit_pipeline(payload, user, ports=CompletionPorts)`.
   - `CompletionPorts` defines explicit seams for `db`, `find_one`, `find_many`, `clip_service`, `weather_service`, `stylist_factory`, `charge_credits_fn`, `filter_gender_fn`, `filter_modesty_fn`, `retrieve_axioms_fn`, `format_rules_fn`, `repair_aesthetics_fn`, `slim_item_fn`, and `anchor_summary_fn`.
   - `build_default_completion_ports` uses a `_UNSET` sentinel so explicit `None` overrides (e.g. disabling CLIP in tests) are honored, and dynamically resolves `get_gemini_stylist_service` in `_default_stylist_factory` so existing router/service test patches stay compatible.
   - `backend/app/api/v1/closet/search_stats.py` shrinks from 1,229 lines to ~388 lines; `POST /api/v1/closet/complete-outfit` remains at its exact URL as a thin adapter.

2. **Shared Cross-Platform Model — `sandboxModel.js` (`packages/api-client/src/sandboxModel.js`)**
   - Pure, zero-dependency module re-exported from `@dressapp/api-client` owning `normalizeSandboxCategory`, `getListingSlotFlags`, `getDefaultSandboxTab`, `categorizeClosetForSandbox`, `buildManualPiecesMap`, `buildManualSelectedPieces`, `extractSandboxColors`, `resolveCompletedLookPieces`, `buildCompletedLookPiecesMap`, `extractCompletedLookColors`, `buildCompleteOutfitRequest`, `buildManualLookSavePayload`, `buildCompletedLookSavePayload`, and `buildSandbox3DOutfit`.
   - Parameterizes minor Web/Mobile differences (`pluralKeys`, `includeFullItem`, `getImageUrl`, `resolveUrl`) so both `StyleSandbox.jsx` and `StyleSandboxModal.tsx` consume the exact same model without behavioral drift.

## Verification
- Backend WSL pytest: `tests/test_outfit_completion_service.py`, `tests/test_style_sandbox_complete_outfit.py`, `tests/test_daily_proposal_service.py`, and `tests/test_daily_proposals_tier_lock.py`.
- Frontend Jest: `sandboxModel.test.js` and `outfitComposition.test.js`.
- Production web build: `yarn --cwd apps/web build`.
- Boundary checks: `search_stats.py` < 450 lines with zero inline `repair_outfit_aesthetics`, `retrieve_fashion_axioms`, or `get_gemini_stylist_service`; zero inline `normCat` definitions in `StyleSandbox.jsx` or `StyleSandboxModal.tsx`.
