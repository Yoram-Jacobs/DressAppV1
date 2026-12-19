# ADR-0039: Extract `AdDelivery` from `api/v1/ads.py`

- **Status**: Accepted
- **Date**: 2026-12-19

## Context
`backend/app/api/v1/ads.py` (589L) interleaved FastAPI route handlers with JWT ad-token minting/consumption, sliding-window rate limiting, safe URL validation, geo-eligibility Mongo filter construction, funded-credit checks, atomic charge-or-pause transitions, and event tracking.

## Decision
- Create `backend/app/services/ad_delivery.py` owning all ad delivery, tracking security, geo filter, and billing-or-pause logic with explicit `db` injection on async helpers.
- Slim `backend/app/api/v1/ads.py` to a thin HTTP adapter while re-importing `_consumed_ad_events` and `_ad_rate_buckets` by reference and keeping `get_db()` inside the router so existing monkeypatches (`test_p0_remediations.py`) keep working unchanged.
- Add `backend/tests/test_ad_delivery.py` covering URL validation, token mint/replay protection, rate limiting, geo-filter escaping, and auto-pause on insufficient funds.

## Consequences
- `api/v1/ads.py` drops by ~232 lines to a thin HTTP adapter.
- Ad security and billing rules are directly unit-testable without spinning up FastAPI routes.
