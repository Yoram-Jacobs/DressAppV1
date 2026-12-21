"""Unit tests for ReceiptIngestion and ClosetRepairRunner (ADR-0025)."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest

from app.services.closet_repair_runner import (
    build_repair_hash_projection,
    build_repair_summary,
    ndjson_line,
)
from app.services.receipt_ingestion import (
    DEFAULT_RECEIPT_MODEL,
    call_gemini_vision_with_fallback,
    is_invalid_api_key_error,
    resolve_retail_referer,
    sanitize_product_url,
)


def test_receipt_model_and_url_helpers():
    assert DEFAULT_RECEIPT_MODEL == "gemini-3.6-flash"
    assert sanitize_product_url("https://shop.example.com/item?id=42&utm_source=ig&fbclid=xyz") == "https://shop.example.com/item?id=42"
    # Preserves retail image macros when no tracking params exist
    raw_macro = "https://images.asos-media.com/p?$n_640w$&wid=513"
    assert sanitize_product_url(raw_macro) == raw_macro

    assert resolve_retail_referer("images.asos-media.com") == "https://www.asos.com/"
    assert resolve_retail_referer("static.zara.net") == "https://www.zara.com/"
    assert resolve_retail_referer("shop.example.com", "https") == "https://shop.example.com/"
    assert is_invalid_api_key_error(RuntimeError("API_KEY_INVALID")) is True


@pytest.mark.anyio
async def test_call_gemini_vision_retries_with_platform_key_on_invalid_custom_key():
    custom_client = MagicMock()
    custom_client.vision = AsyncMock(side_effect=RuntimeError("API key not valid"))
    platform_client = MagicMock()
    platform_client.vision = AsyncMock(return_value='{"items": []}')

    def factory(*, user=None, api_key=None):
        return custom_client if api_key == "bad-key" else platform_client

    out = await call_gemini_vision_with_fallback(
        {"id": "u1"},
        user_parts=["img"],
        api_key_resolver=lambda _: "bad-key",
        server_key="good-platform-key",
        client_factory=factory,
    )
    assert out == '{"items": []}'
    assert custom_client.vision.call_args.kwargs["model"] == "gemini-3.6-flash"
    assert platform_client.vision.call_args.kwargs["model"] == "gemini-3.6-flash"


def test_repair_runner_helpers():
    proj = build_repair_hash_projection()
    assert proj["_id"] == 0
    assert "thumbnail_data_url" not in proj
    summary = build_repair_summary(
        scanned=10, repaired=2, cleared=1, unchanged=7, skipped=0, failed=0, wrote_db=True
    )
    assert summary["type"] == "done"
    assert ndjson_line(summary).endswith("\n")
