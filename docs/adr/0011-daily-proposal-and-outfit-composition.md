# ADR-0011: Deepen Daily Proposals & Stylist Outfit Composition

## Status
Accepted (Candidate 5 of `architecture-review-20261219-035141.html`)

## Context
Daily proposal orchestration and Stylist outfit composition were split across several shallow, overlapping implementations:
- Backend: `daily_proposals.py` ran a duplicate `repair_outfit_aesthetics(...)` pass after `generate_scheduled_proposals(...)` had already evaluated and repaired the recommendation; `outfits.py` duplicated tomorrow-then-today lookup and Unicode script language checks, then imported the private `_generate_and_save_daily_proposal` helper directly from the `daily_proposals` router; `scheduler.py` bypassed `daily_proposals` entirely and wrote proposal documents without `aesthetic_evaluation`.
- Frontend: `Stylist.jsx`, `DressMeShuffler.jsx`, and `OutfitPlannerPane.jsx` each carried copies of piece hydration, `roleIcon`/`PieceThumbnail`, metrics panel rendering, slot mutation logic, and `saveOutfit` payload builders; `shufflerUIStore.js` had a live key drift (`weatherSummary` vs `'weather'`) and omitted shell/accessory keys from `persistKeys`; and `Stylist.jsx` bridged `OutfitPlannerPane` replacements into `DressMeShuffler` through a mutable `replaceSlotRef` ref tunnel.

## Decision
1. **Backend Deep Module — `DailyProposalService` (`backend/app/services/daily_proposal_service.py`)**
   - Owns `resolve_user_dates`, `has_proposal_language_mismatch`, `maybe_upgrade_bare_proposal_description`, `find_active_daily_proposal`, `persist_daily_proposal`, and `generate_and_save_daily_proposal`.
   - Enforces a **single aesthetic repair/evaluation pass** invariant: when `already_repaired=True` and `precomputed_eval` already carries `harmony_score`, `persist_daily_proposal` reuses it without calling `repair_outfit_aesthetics` again; otherwise it repairs (when `closet_items` is provided) or evaluates once so `aesthetic_evaluation` and `harmony_score` are always persisted canonically.
   - `daily_proposals.py`, `outfits.py`, and `scheduler.py` are thin callers; `outfits.py` has zero cross-router imports from `daily_proposals.py`, and `daily_proposals._generate_and_save_daily_proposal` remains only as a thin adapter preserving existing test monkeypatches on `get_db` and `generate_scheduled_proposals`.

2. **Frontend Pure Module — `outfitComposition.js` (`apps/web/src/lib/outfitComposition.js`)**
   - Framework-free module owning `normalizeOutfitSlotRole`, `findClosetItem`, `isMidLayerGarment`, `hydrateOutfitPieces`, `buildOutfitItemsMap`, `extractOutfitDetailColors`, `proposalToOutfit`, `replaceOutfitPiece`, `filterCompatibleClosetCandidates`, `buildOutfitSavePayload`, and `buildDailyProposalUpdatePayload`.
   - Consumed uniformly by `Stylist.jsx`, `DressMeShuffler.jsx`, and `OutfitPlannerPane.jsx`.

3. **Declarative Store Coordination & Shared Detail UI**
   - Fixed `shufflerUIStore.js` key drift (`weatherSummary` → `weather`), added `outerwearShellFocusIdx`, `outerwearShellSelectedIdx`, `includeOuterwearShell`, and `accessorySubFilter` to `persistKeys`, and replaced the mutable `replaceSlotRef` / `plannerReplaceRef` tunnel with declarative `pendingSlotReplacement` state plus `requestShufflerSlotReplacement` / `clearShufflerSlotReplacement`.
   - Extracted shared `roleIcon`, `PieceThumbnail`, and `OutfitMetricsPanel` into `apps/web/src/components/stylist/OutfitDetailShared.jsx` while keeping `Stylist.jsx`'s daily-proposal action buttons, callbacks, and `data-testid`s intact.

## Verification
- Backend WSL pytest: `tests/test_daily_proposal_service.py`, `tests/test_daily_proposals_tier_lock.py`, and `tests/test_p0_remediations.py` (deselecting pre-existing `test_qa08_calendar_scope_truthfulness_and_preservation`).
- Frontend Jest: `outfitComposition.test.js`, `DressMeShuffler.test.jsx`, and `OutfitPlannerPane.test.jsx`.
- Production web build: `yarn --cwd apps/web build`.
- Boundary checks: zero `daily_proposals` router imports in `outfits.py`, zero `replaceSlotRef`/`plannerReplaceRef` references in `Stylist.jsx`/`DressMeShuffler.jsx`, and zero `weatherSummary` references in `shufflerUIStore.js`.
