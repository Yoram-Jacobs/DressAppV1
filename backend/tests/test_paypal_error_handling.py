"""Unit tests for PayPal env cleanup and structured HTTP error formatting."""
from __future__ import annotations

import os
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from app.api.v1 import transactions
from app.config import Settings, _clean_env_secret
from app.services import paypal_client


def test_clean_env_secret_strips_whitespace_and_matching_quotes() -> None:
    assert _clean_env_secret("  abc123  ") == "abc123"
    assert _clean_env_secret('  "abc123"  ') == "abc123"
    assert _clean_env_secret("  'abc123'  ") == "abc123"
    assert _clean_env_secret("   ") is None
    assert _clean_env_secret('""') is None
    assert _clean_env_secret(None) is None


def test_settings_paypal_properties_strip_whitespace_and_quotes() -> None:
    s = Settings()
    with (
        patch.object(s, "PAYPAL_ENV", "live"),
        patch.object(s, "PAYPAL_LIVE_CLIENT_ID", '  "LIVE_CID_123"  '),
        patch.object(s, "PAYPAL_LIVE_SECRET", "  'LIVE_SEC_456'  "),
        patch.object(s, "PAYPAL_LIVE_WEBHOOK_ID", "  WH_789 \n"),
    ):
        assert s.paypal_client_id == "LIVE_CID_123"
        assert s.paypal_secret == "LIVE_SEC_456"
        assert s.paypal_webhook_id == "WH_789"

    with (
        patch.object(s, "PAYPAL_ENV", "sandbox"),
        patch.object(s, "PAYPAL_SANDBOX_CLIENT_ID", None),
        patch.object(s, "PAYPAL_SANDBOX_SECRET", None),
        patch.object(s, "PAYPAL_SANDBOX_WEBHOOK_ID", None),
        patch.dict(
            os.environ,
            {
                "PAYPAL_CLIENT_ID": ' "FALLBACK_CID" ',
                "PAYPAL_CLIENT_SECRET": " 'FALLBACK_SEC' ",
                "PAYPAL_WEBHOOK_ID": " FALLBACK_WH ",
            },
            clear=False,
        ),
    ):
        assert s.paypal_client_id == "FALLBACK_CID"
        assert s.paypal_secret == "FALLBACK_SEC"
        assert s.paypal_webhook_id == "FALLBACK_WH"


def test_format_http_error_detail_auth_failed_json_string() -> None:
    exc = paypal_client.PayPalError(
        401,
        '{"error":"invalid_client","error_description":"Client Authentication failed"}',
    )
    detail = paypal_client.format_http_error_detail(exc)
    assert detail["code"] == "paypal_auth_failed"
    assert isinstance(detail["message"], str) and len(detail["message"]) > 10
    assert "invalid_client" in detail["paypal_error"]


def test_format_http_error_detail_surfaces_dict_message() -> None:
    exc = paypal_client.PayPalError(422, {"message": "Currency not supported"})
    detail = paypal_client.format_http_error_detail(exc)
    assert detail["code"] == "paypal_error"
    assert detail["message"] == "Currency not supported"
    assert "Currency not supported" in detail["paypal_error"]


def test_format_http_error_detail_not_configured() -> None:
    exc = paypal_client.PayPalError(503, "PayPal credentials missing")
    detail = paypal_client.format_http_error_detail(exc)
    assert detail["code"] == "paypal_not_configured"
    assert isinstance(detail["message"], str) and detail["message"]


@pytest.mark.asyncio
async def test_donation_shipping_returns_structured_502_on_paypal_401() -> None:
    class _FakeDB:
        listings = object()

    listing = {
        "id": "listing-don-1",
        "seller_id": "donor-1",
        "status": "active",
        "mode": "donate",
        "title": "Free Scarf",
        "shipping_fee_cents": 1000,
        "financial_metadata": {"currency": "USD"},
    }
    err = paypal_client.PayPalError(
        401,
        '{"error":"invalid_client","error_description":"Client Authentication failed"}',
    )
    payload = transactions.DonateClaimIn(listing_id="listing-don-1", handling_fee_cents=1000)
    with (
        patch.object(transactions, "get_db", return_value=_FakeDB()),
        patch.object(transactions.repos, "find_one", new=AsyncMock(return_value=listing)),
        patch.object(paypal_client, "is_configured", return_value=True),
        patch.object(paypal_client, "create_order", new=AsyncMock(side_effect=err)),
    ):
        with pytest.raises(HTTPException) as exc_info:
            await transactions.claim_donation(payload, request=object(), user={"id": "recipient-1"})

    assert exc_info.value.status_code == 502
    assert isinstance(exc_info.value.detail, dict)
    assert exc_info.value.detail["code"] == "paypal_auth_failed"
    assert isinstance(exc_info.value.detail["message"], str)
    assert len(exc_info.value.detail["message"]) > 10
    assert "paypal_error" in exc_info.value.detail
