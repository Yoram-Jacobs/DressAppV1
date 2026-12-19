"""Unit tests for GoogleIdentity (ADR-0020)."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.services.calendar_service import CalendarService
from app.services.google_identity import (
    GoogleIdentityService,
    build_profile_merge_patch,
    refresh_credentials_async,
)


def test_build_profile_merge_patch_is_non_destructive():
    existing = {
        "first_name": "ExistingFirst",
        "last_name": "",
        "display_name": "Existing Display",
        "phone": "",
        "address": {"city": "Tel Aviv", "country": ""},
    }
    userinfo = {
        "given_name": "GoogleFirst",
        "family_name": "GoogleLast",
        "name": "Google Display",
        "picture": "https://lh3.googleusercontent.com/a.png",
        "locale": "he",
    }
    extended = {
        "phone": "+972500000000",
        "date_of_birth": "1990-01-01",
        "address": {"city": "Jerusalem", "country": "IL", "postal_code": "61000"},
    }
    patch_doc = build_profile_merge_patch(existing, userinfo, extended)
    assert "first_name" not in patch_doc
    assert "display_name" not in patch_doc
    assert patch_doc["last_name"] == "GoogleLast"
    assert patch_doc["avatar_url"] == "https://lh3.googleusercontent.com/a.png"
    assert patch_doc["locale"] == "he"
    assert patch_doc["phone"] == "+972500000000"
    assert patch_doc["date_of_birth"] == "1990-01-01"
    assert patch_doc["address"]["city"] == "Tel Aviv"
    assert patch_doc["address"]["country"] == "IL"
    assert patch_doc["address"]["postal_code"] == "61000"


@pytest.mark.anyio
async def test_refresh_credentials_async_runs_off_event_loop():
    creds = MagicMock()
    await refresh_credentials_async(creds, request_factory=lambda: "req")
    creds.refresh.assert_called_once_with("req")


@pytest.mark.anyio
async def test_google_identity_service_fetches_once():
    fetch_ui = AsyncMock(return_value={"email": "a@b.com", "given_name": "A"})
    fetch_people = AsyncMock(return_value={"phone": "123"})
    svc = GoogleIdentityService(fetch_userinfo_fn=fetch_ui, fetch_people_fn=fetch_people)
    ui, ext = await svc.fetch_identity("tok", include_people=True)
    assert ui["email"] == "a@b.com"
    assert ext["phone"] == "123"
    fetch_ui.assert_awaited_once_with("tok")
    fetch_people.assert_awaited_once_with("tok")


@pytest.mark.anyio
async def test_persist_tokens_skips_duplicate_google_fetches_when_prefetched():
    svc = CalendarService()
    mock_db = MagicMock()
    mock_db.users.find_one = AsyncMock(return_value={"id": "u1", "first_name": ""})
    mock_db.users.update_one = AsyncMock()

    with patch.object(svc, "fetch_userinfo", new_callable=AsyncMock) as mock_ui, \
         patch.object(svc, "fetch_people_profile", new_callable=AsyncMock) as mock_people, \
         patch("app.services.calendar_service.get_db", return_value=mock_db), \
         patch("app.services.calendar_service.encrypt_secret", side_effect=lambda v: f"enc:{v}"):
        await svc.persist_tokens_for_user(
            "u1",
            {
                "access_token": "tok",
                "scope": "openid email profile https://www.googleapis.com/auth/user.phonenumbers.read",
            },
            userinfo={"email": "u1@example.com", "given_name": "Dana"},
            extended_profile={"phone": "+972501234567"},
        )

    mock_ui.assert_not_awaited()
    mock_people.assert_not_awaited()
    set_doc = mock_db.users.update_one.call_args.args[1]["$set"]
    assert set_doc["first_name"] == "Dana"
    assert set_doc["phone"] == "+972501234567"
    assert set_doc["google_calendar_tokens"]["google_email"] == "u1@example.com"
