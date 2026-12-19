"""Unit tests for CampaignBilling and AdminMetrics (ADR-0028)."""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.services.admin_metrics import (
    compute_upload_completion_rate,
    get_funnel_metrics,
    normalize_user_demographics,
)
from app.services.campaign_billing import (
    calc_campaign_fee_cents,
    check_paypal_connected,
    is_approved_expert,
    is_fashion_category,
)


def test_campaign_billing_helpers():
    assert is_fashion_category("Vintage Boutique") is True
    assert is_fashion_category("car repair") is False
    assert is_fashion_category("") is False

    assert is_approved_expert({"professional": {"is_professional": True, "approval_status": "approved"}}) is True
    assert is_approved_expert({"professional": {"is_professional": True, "approval_status": "pending"}}) is False

    assert calc_campaign_fee_cents("2026-12-01", "2026-12-08") == 700
    assert calc_campaign_fee_cents("2026-12-01", "2026-12-01") == 100
    assert calc_campaign_fee_cents(None, None) == 100
    assert calc_campaign_fee_cents("bad", "dates") == 100


@pytest.mark.anyio
async def test_check_paypal_connected():
    db = MagicMock()
    db.credit_topups.find_one = AsyncMock(return_value=None)
    assert await check_paypal_connected({"id": "u1", "paypal_receiver_email": "pay@example.com"}, db) is True
    assert await check_paypal_connected({"id": "u2"}, db) is False
    db.credit_topups.find_one = AsyncMock(return_value={"id": "t1"})
    assert await check_paypal_connected({"id": "u3"}, db) is True


def test_admin_demographics_and_completion_rate():
    doc = {"address": {"country": " IL "}, "preferred_language": "he", "sex": "Female"}
    normalize_user_demographics(doc)
    assert doc["country"] == "IL"
    assert doc["language"] == "he"
    assert doc["gender"] == "female"

    assert compute_upload_completion_rate(10, 8, 100) == (10, 8, 80.0)
    assert compute_upload_completion_rate(0, 0, 0) == (0, 0, 0.0)


@pytest.mark.anyio
async def test_get_funnel_metrics_returns_expected_shape():
    db = MagicMock()
    db.funnel_events.count_documents = AsyncMock(return_value=5)
    db.users.count_documents = AsyncMock(return_value=2)
    res = await get_funnel_metrics(db, datetime.now(timezone.utc), users_total=10, items_total=20)
    assert set(res.keys()) == {"uploads", "trials", "conversion", "interactions"}
    assert res["uploads"]["completed"] == 5
