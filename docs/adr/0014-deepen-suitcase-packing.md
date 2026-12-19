# ADR-0014: Deepen Suitcase Packing Behind `SuitcasePorts` & Shared `SuitcaseModel`

## Status
Accepted (Candidate 1 of `architecture-review-20261219-172221.html`)

## Context
- Backend: `backend/app/api/v1/suitcase.py` (1,923 lines) bundled HTTP routing with geocoding (`_KNOWN_DESTINATIONS_GEO` + Open-Meteo), uncached disk reads of `travel_safety_knowledge.md`, RAG prompt assembly, JSON repair, modesty/safety separation, direct Mongo queries, mixed `str|int` ID lookups, credit charging, and atomic swap logic. It also carried a drifted copy of `_normalize_suitcase_item_role`, shallow pass-through wrappers (`_select_suitcase_closet_pool`, `generate_text`), and a live swap bug where modified outfits retained stale `aesthetic_evaluation` results.
- Frontend: Suitcase client logic was split across `Suitcase.jsx`, `apps/web/src/lib/suitcaseStore.js`, `apps/web/src/lib/suitcase3D.js`, `apps/mobile/src/lib/suitcasePure.ts`, `apps/mobile/src/lib/suitcaseHelpers.ts`, and `SuitcaseScreen.tsx`, causing seven live drift bugs (Mobile `active_context` chat payload dropped by Pydantic, missing `current_outfits`/`current_packing_list` on refine/active chat regeneration, 3-way drifting modesty/safety separation, Web missing canonical closet taxonomy categories, Mobile ignoring `piece.description` for missing items, Mobile missing exact `'Marketplace Suggestion'`, and diverging welcome-message sets).

## Decision
1. **Pure Safety & Matching Leaf — `suitcase_safety.py` (`backend/app/services/suitcase_safety.py`)**
   - Centralizes `get_safety_knowledge` (cached by file `mtime`), `get_suitcase_language_directive`, `GEMINI_SUITCASE_SYSTEM_PROMPT`, `find_closet_match`, `get_default_missing_desc_for_role`, `clean_prefix`, `deduplicate_sentences`, `separate_modesty_and_safety`, `extract_safety_fallback_line`, `parse_suitcase_json`, `strip_base64_images`, and `KNOWN_DESTINATIONS_GEO`.
   - Reuses `suitcase_curator.normalize_suitcase_item_role` directly (deleting the drifted copy from `suitcase.py`).

2. **Backend Deep Module & Ports Seam — `SuitcaseService` (`backend/app/services/suitcase_service.py`)**
   - Encapsulates all Suitcase Packing operations (`chat`, `get_active`, `save_active`, `delete_active`, `pack`, `approve`, `update_pack_status`, `add_item`, `delete_item`, `swap_item`, `enter_location`, `list_archives`, `delete_archives`) behind `SuitcasePorts` (`repo`, `llm_call`, `geocoder`, `weather`, `calendar`, `marketplace_gaps`, `push_notifier`, `credit_charger`, `safety_knowledge_loader`, `closet_pool_selector`, `fashion_axioms_retriever`, `closet_filter`, `user_prefs_renderer`, `user_llm_resolver`, curator hooks, and `now_fn`) using the `_UNSET` sentinel pattern from ADR-0012.
   - `MongoSuitcaseRepo` encapsulates MongoDB persistence, mixed `str|int` ID queries, `_id` stripping, and base64 image stripping.
   - `swap_item` clears stale `aesthetic_evaluation` on every modified outfit, matching `packages/api-client/src/suitcaseSwap.js`.
   - `backend/app/api/v1/suitcase.py` shrinks from 1,923 lines to ~188 lines of thin FastAPI routes and Pydantic schemas preserving every existing URL.

3. **Shared Cross-Platform Model — `suitcaseModel.js` (`packages/api-client/src/suitcaseModel.js`)**
   - Pure, zero-dependency module re-exported from `@dressapp/api-client` (folding in all `suitcaseSwap.js` exports) owning `CATEGORY_ORDER`, `PURPOSE_OPTIONS`, `KNOWN_WELCOME_MESSAGES` (including both Dutch and Korean), `cleanPrefix`, `deduplicateSentences`, `separateModestyAndSafety`, date helpers, `getGroupedCategory`, `groupPackingListByCategory`, `findClosetMatch`, `extractMissingItems`, `buildSuitcaseOutfitItemsMap`, `buildSuitcase3DOutfit`, `formatRecommendationSource`, `formatTimeToWear`, `normalizePackingChecklistItem`, `buildSuitcaseChatPayload`, and `buildSuitcasePackPayload`.
   - Deleted shallow files `apps/mobile/src/lib/suitcasePure.ts` and `apps/web/src/lib/suitcase3D.js`.
   - Deferred `createSuitcaseWorkflow` (optimistic rollback/chat-regen state machine) and Web `Suitcase.jsx` reviewing/active JSX extraction as a separate follow-up.

## Verification
- Backend WSL pytest: `tests/test_suitcase_rag.py`, `tests/test_suitcase_swap.py`, `tests/test_suitcase_safety_rules.py`, `tests/test_suitcase_curation.py` — **18 passed**.
- Web Jest: `src/lib/__tests__/suitcaseModel.test.js`, `src/lib/__tests__/suitcase3D.test.js` — **2/2 suites, 9/9 tests passed**.
- Mobile Node test runner: `node --test apps/mobile/src/__tests__/suitcase.test.mjs` — **10/10 passed**.
- Production web build & mobile TypeScript check run alongside this ADR.
