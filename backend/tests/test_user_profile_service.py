"""Unit tests for UserProfileService (ADR-0032)."""

from __future__ import annotations

from app.services.user_profile_service import (
    build_funnel_event_doc,
    is_google_connected,
    normalize_user_profile_aliases,
)


def test_is_google_connected_detects_calendar_tokens_without_google_oauth():
    assert is_google_connected({"google_calendar_tokens": {"access_token": "enc"}}) is True
    assert is_google_connected({"google_oauth": {"access_token": "legacy"}}) is True
    assert is_google_connected({}) is False
    assert is_google_connected(None) is False


def test_normalize_user_profile_aliases_and_subscription_tier():
    doc = {
        "date_of_birth": "1990-05-05",
        "sex": "female",
        "personal_status": "single",
        "address": {"city": "Tel Aviv", "country": "IL"},
        "body_measurements": {"height_cm": 168},
        "subscription": {"is_active": True, "tier": "pro"},
    }
    normalize_user_profile_aliases(doc)
    assert doc["birthday"] == "1990-05-05"
    assert doc["gender"] == "female"
    assert doc["marital_status"] == "single"
    assert doc["city"] == "Tel Aviv"
    assert doc["country"] == "IL"
    assert doc["measurements"] == {"height_cm": 168}
    assert doc["subscription_tier"] == "pro"

    inactive = {"subscription": {"is_active": False, "tier": "pro"}}
    assert normalize_user_profile_aliases(inactive)["subscription_tier"] == "free"


def test_build_funnel_event_doc():
    ev = build_funnel_event_doc("upload_started", {"count": 2}, "u1")
    assert ev["event"] == "upload_started"
    assert ev["metadata"] == {"count": 2}
    assert ev["user_id"] == "u1"
    assert isinstance(ev["created_at"], str)
