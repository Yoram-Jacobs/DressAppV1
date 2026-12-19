"""Unit tests for app.services.ad_delivery (ADR-0039)."""
from __future__ import annotations

import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.services import ad_delivery


class _FakeCollection:
    def __init__(self, modified_count: int = 1):
        self.modified_count = modified_count
        self.updates: list[tuple[dict, dict]] = []

    async def update_one(self, query: dict, update: dict, upsert: bool = False):
        self.updates.append((query, update))
        return SimpleNamespace(modified_count=self.modified_count, upserted_id=None, matched_count=0)

    async def find_one(self, query: dict, proj: dict | None = None):
        return None


def test_validate_safe_ad_url():
    assert ad_delivery.validate_safe_ad_url(None) is None
    assert ad_delivery.validate_safe_ad_url("   ") is None
    assert ad_delivery.validate_safe_ad_url("https://example.com/ad") == "https://example.com/ad"
    assert ad_delivery.validate_safe_ad_url("/static/banner.png", allow_relative_static=True) == "/static/banner.png"
    with pytest.raises(ValueError):
        ad_delivery.validate_safe_ad_url("javascript:alert(1)")
    with pytest.raises(ValueError):
        ad_delivery.validate_safe_ad_url("ftp://example.com/file")
    with pytest.raises(ValueError):
        ad_delivery.validate_safe_ad_url("//evil.example/phish", allow_relative_static=True)
    with pytest.raises(ValueError):
        ad_delivery.validate_safe_ad_url("/\\evil.example/phish", allow_relative_static=True)


def test_mint_and_consume_token_prevents_replay():
    ad_delivery._consumed_ad_events.clear()
    db = SimpleNamespace(ad_tracking_events=_FakeCollection(modified_count=0))
    tok = ad_delivery.mint_ad_token("camp-42", "u:123")

    first = asyncio.run(
        ad_delivery.consume_ad_token(db, token=tok, campaign_id="camp-42", event_kind="imp", viewer_key="u:123")
    )
    second = asyncio.run(
        ad_delivery.consume_ad_token(db, token=tok, campaign_id="camp-42", event_kind="imp", viewer_key="u:123")
    )
    assert first == {"ok": True}
    assert second == {"ok": False, "reason": "duplicate"}

    with pytest.raises(HTTPException) as exc:
        asyncio.run(
            ad_delivery.consume_ad_token(db, token=tok, campaign_id="other", event_kind="imp", viewer_key="u:123")
        )
    assert exc.value.status_code == 403


def test_rate_limit_enforces_window():
    ad_delivery._ad_rate_buckets.clear()
    for _ in range(ad_delivery._AD_MAX_EVENTS_PER_WINDOW):
        assert ad_delivery.check_ad_rate_limit("u:rl") is True
    assert ad_delivery.check_ad_rate_limit("u:rl") is False


def test_build_eligible_campaign_filter_escapes_geo_inputs():
    flt = ad_delivery.build_eligible_campaign_filter("IL", "Tel Aviv (Center)")
    assert flt["status"] == "active"
    assert len(flt["$and"]) == 4


def test_charge_owner_or_pause_auto_pauses_when_unfunded():
    credits = _FakeCollection(modified_count=0)
    campaigns = _FakeCollection(modified_count=1)
    db = SimpleNamespace(user_credits=credits, ad_campaigns=campaigns)
    ok = asyncio.run(
        ad_delivery.charge_owner_or_pause(db, {"id": "c1", "owner_id": "u1", "currency": "USD"}, 5)
    )
    assert ok is False
    assert campaigns.updates[0][1]["$set"]["status"] == "paused"
    assert campaigns.updates[0][1]["$set"]["status_reason"] == "insufficient_funds"
