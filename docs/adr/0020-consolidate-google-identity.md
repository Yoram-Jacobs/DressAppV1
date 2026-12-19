# ADR-0020: Consolidate Google Identity & People Sync

## Status
Accepted (Candidate 7 of `architecture-review-20261219-172221.html`)

## Context
- On Google sign-in, `google_auth.py` fetched Userinfo + People profile, merged fields inline, and then called `calendar_service.persist_tokens_for_user(user_id, tokens)`, which **re-fetched both Userinfo and People profile** and duplicated the same merge logic into MongoDB.
- Both `google_auth.py:1141` (`sync_profile_from_google`) and `calendar_service.py:608` called synchronous `creds.refresh(GoogleAuthRequest())` directly inside `async def` handlers, blocking the FastAPI event loop.
- Production MongoDB audit confirmed 0 duplicate `email` or `google_email` accounts across 44 users, and identified a dead `google_oauth: null` field on all 44 user documents.

## Decision
1. **New module `backend/app/services/google_identity.py`**:
   - `build_profile_merge_patch(existing_user, userinfo, extended_profile)`: single canonical non-destructive merge rule.
   - `refresh_credentials_async(creds, request_factory)`: runs blocking `creds.refresh(...)` inside `asyncio.to_thread`.
   - `GoogleIdentityService`: injectable port wrapper (`fetch_userinfo_fn`, `fetch_people_fn`).
2. **Single-pass token persistence**:
   - `calendar_service.persist_tokens_for_user(..., userinfo=..., extended_profile=...)` reuses pre-fetched identity data from `google_auth.py` instead of making 2 redundant Google API calls per login.
3. **Production MongoDB cleanup**:
   - Unset the dead `google_oauth: null` field across all 44 user documents (`REMAINING_GOOGLE_OAUTH_FIELD: 0`). Verified `google_calendar_tokens.scope` had 0 duplicate entries and `users` had 0 duplicate emails / `google_email` values.

## Verification
- WSL `pytest`: `backend/tests/test_google_identity.py`.
- Import check for `google_auth`, `calendar_service`, and `google_identity`.
