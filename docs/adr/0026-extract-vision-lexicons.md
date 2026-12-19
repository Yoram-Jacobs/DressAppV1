# ADR-0026: Extract Pure Static Lexicons from `vision/validation.py`

## Status
Accepted (Candidate 4 Phase 1 of Round 3 `architecture-review-20261219-192301.html`)

## Context
- `backend/app/services/vision/validation.py` had grown to **6,043 lines**, mixing static multilingual dictionaries inline between attribute-coercion functions.

## Decision
- Extracted 6 pure zero-I/O static dictionaries verbatim (~657L) into `backend/app/services/vision/lexicons.py`:
  - `_GENDER_ALIASES` (74L)
  - `_CAPTION_TEMPLATES` (93L)
  - `_CANONICAL_MATERIAL_MAP` (57L)
  - `_PATTERN_ALIASES` (169L)
  - `_DRESS_CODE_ALIASES` (132L)
  - `_LOCALIZED_BAG_ATTRS` (132L)
- Re-imported all 6 by reference at the top of `validation.py` (`6,043 → 5,395` lines) for zero caller breakage.

## Verification
- WSL `pytest`: `backend/tests/test_vision_lexicons.py`.
