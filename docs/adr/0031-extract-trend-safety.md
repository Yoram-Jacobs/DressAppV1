# ADR-0031: Extract `TrendScout` Heuristic Shield & Ranking (`trend_safety.py`)

## Status
Accepted (Candidate 3 of Round 4 `architecture-review-20261219-201613.html`)

## Context
- `backend/app/services/trend_scout.py` (2,193L) mixed pure JSON extraction, URL safety checks, country normalization, and demographic ranking inline alongside HTTP browsing and 13-language Gemini localization.

## Decision
- Extract pure zero-I/O helpers verbatim into `backend/app/services/trend_safety.py` (`267L`): `_extract_json`, `_clean_url`, `_TOKEN_RE`, `_tokens`, `_user_keyword_set`, `normalize_country_code`, `_country_codes`, and `rank_cards_for_user`.
- Re-import by reference in `trend_scout.py` (`2,193 → 1,965` lines).

## Verification
- WSL `pytest`: `backend/tests/test_trend_safety.py`.
