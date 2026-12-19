# ADR-0032: Deepen `Users` Router (`user_profile_service.py`)

## Status
Accepted (Candidate 4 of Round 4 `architecture-review-20261219-201613.html`)

## Context
- `backend/app/api/v1/users.py:113` set `safe["google_connected"] = bool(user.get("google_oauth"))`. After **ADR-0020** unset dead `google_oauth: null` from all 44 MongoDB user documents, `GET /users/me` returned `google_connected: False` even for the 26 users with active `google_calendar_tokens`.
- Profile alias normalization (`date_of_birth`/`birthday`, `sex`/`gender`, `personal_status`/`marital_status`, `city`/`country`, `body_measurements`/`measurements`, `subscription_tier`) and funnel-event shaping lived inline inside the router.

## Decision
- Create pure `backend/app/services/user_profile_service.py` exporting `is_google_connected`, `normalize_user_profile_aliases`, and `build_funnel_event_doc`.
- Rewire `users.py` onto it (fixing `google_connected` immediately).

## Verification
- WSL `pytest`: `backend/tests/test_user_profile_service.py`.
