# ADR-0034: Extract Pure Static Lexicons from `stylist_qa_engine.py`

## Status
Accepted (Candidate 1 of Round 5 `architecture-review-20261219-203517.html`)

## Context
- `backend/app/services/stylist_qa_engine.py` (4,823L) mixed 7 large pure literal tables/pattern lists inline with QA and narrative logic.

## Decision
- Extract all 7 blocks verbatim (545L) into zero-I/O `backend/app/services/stylist_qa_lexicons.py` (mirroring ADR-0026 `VisionLexicons`).
- Re-import all 7 by reference at the top of `stylist_qa_engine.py` (`4,823 → 4,288` lines).

## Verification
- WSL `pytest`: `backend/tests/test_stylist_qa_lexicons.py`.
