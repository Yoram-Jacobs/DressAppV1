# ADR-0019: Collapse Outfit Guardrails & Finish `DailyProposalService`

## Status
Accepted (Candidate 6 of `architecture-review-20261219-172221.html`)

## Context
- Thermal outerwear, waistcoat stripping, slot deduplication, and completeness checks were scattered across `stylist_scheduler_brain.py` (2,654 lines) and `stylist_qa_engine.py` (4,823 lines) with 20+ inline lazy imports.
- `stylist_scheduler_brain.py` called `synchronize_outfit_why_narrative` at **4 separate points** inside a single proposal assembly pipeline (lines 1396, 2174, 2243, 2313).
- `backend/app/api/v1/daily_proposals.py` still held the inline manual update flow (lines 226–419) left over from [ADR-0011](0011-daily-proposal-and-outfit-composition.md).

## Decision
1. **New acyclic leaf module `backend/app/services/outfit_guardrails.py`**:
   - Centralizes `pick_garment_image`, `normalize_slot_role`, `is_waistcoat_garment`, `dedupe_outfit_slots`, `strip_redundant_waistcoats`, `ensure_outfit_completeness`, `apply_thermal_outerwear_guardrail`, and `reconcile_outfit_narrative`.
2. **Finish ADR-0011 router extraction**:
   - Moved `PATCH /daily-proposal/{proposal_id}`'s full update flow into `DailyProposalService.update_daily_proposal_doc(...)` using `outfit_guardrails`.
   - `backend/app/api/v1/daily_proposals.py` shrinks from 436 → ~263 lines as a thin HTTP adapter.
3. **Single-pass narrative reconciliation**:
   - Removed the 3 intermediate `synchronize_outfit_why_narrative` calls in `stylist_scheduler_brain.py` and routed the single end-of-pipeline call through `outfit_guardrails.reconcile_outfit_narrative(...)` (4× → 1×).

## Verification
- WSL `pytest`: `backend/tests/test_outfit_guardrails.py`.
- Router import check for `daily_proposals` and `stylist_scheduler_brain`.
