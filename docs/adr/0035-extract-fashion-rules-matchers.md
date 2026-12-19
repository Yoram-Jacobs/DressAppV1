# ADR-0035: Extract Pure Matchers from `fashion_rules_rag.py`

## Status
Accepted (Candidate 3 of Round 5 `architecture-review-20261219-203517.html`)

## Context
- `backend/app/services/fashion_rules_rag.py` (1,434L) mixed pure Unicode keyword matching, mourning/town-name edge-case guards, and profile-signal extraction alongside MongoDB/seed RAG caching.

## Decision
- Extract lines `91–375` verbatim into pure zero-I/O `backend/app/services/fashion_rules_matchers.py` (`302L`): `_FEMALE_GENDERS`, `_MALE_GENDERS`, `_FEMALE_BODY_SHAPE_RULES`, `_MALE_BODY_SHAPE_RULES`, `_WOMEN_TOPIC_RULES`, `_MEN_TOPIC_RULES`, `_CJK_NO_SPACE_RE`, `_HEBREW_RE`, `_ARABIC_RE`, `MOURNING_FUNERAL_TERMS_13L`, `_has_keyword`, `is_mourning_or_funeral_context`, and `_extract_user_profile_signals`.
- Re-import all 13 symbols by reference in `fashion_rules_rag.py` (`1,434 → 1,183` lines).

## Verification
- WSL `pytest`: `backend/tests/test_fashion_rules_matchers.py`.
