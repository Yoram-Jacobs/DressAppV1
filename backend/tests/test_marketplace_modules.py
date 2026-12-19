"""Unit tests for ListingCatalog and TransactionLifecycle (ADR-0024)."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest

from app.services.listing_catalog import (
    build_category_filter,
    build_geo_near_opts,
    build_listing_browse_query,
    calculate_distance_km,
    decorate_listing_doc,
    haversine_distance,
    sanitize_listing_browse_doc,
)
from app.services.transaction_lifecycle import (
    build_action_url,
    can_transition_transaction,
    derive_app_url,
    load_listing_item_snapshot,
)


def test_category_filter_and_browse_query():
    assert build_category_filter("all") is None
    filt = build_category_filter("base_layer")
    assert "$regex" in filt
    assert "top" in filt["$regex"]

    q = build_listing_browse_query(
        status="active",
        category="shoes",
        mode="sell",
        min_price_cents=1000,
        max_price_cents=5000,
    )
    assert q["status"] == "active"
    assert q["mode"] == "sell"
    assert q["financial_metadata.list_price_cents"] == {"$gte": 1000, "$lte": 5000}


def test_haversine_distance_and_geo_near_opts():
    # Tel Aviv -> Jerusalem ~54 km
    d = haversine_distance([34.7818, 32.0853], [35.2137, 31.7683])
    assert 50 < d < 60
    assert calculate_distance_km({"type": "Point", "coordinates": [34.7818, 32.0853]}, 31.7683, 35.2137) is not None
    assert calculate_distance_km(None, 31.7683, 35.2137) is None

    opts = build_geo_near_opts({"status": "active"}, 32.0, 34.8, 10.0)
    assert opts["maxDistance"] == 10000.0
    assert opts["spherical"] is True


def test_sanitize_and_decorate_listing_doc():
    doc = {
        "thumbnail_data_url": "x" * 60000,
        "images": ["https://cdn/a.png", "javascript:alert(1)", "/static/b.png"],
        "clean_image_url": "https://cdn/clean.png",
        "preferred_image_view": "clean",
        "currency": "ils",
        "distance_m": 2500,
    }
    out = decorate_listing_doc(doc, None, None, from_geo_near=True)
    assert out["distance_km"] == 2.5
    assert out["thumbnail_data_url"] == "https://cdn/clean.png"
    assert out["images"][0] == "https://cdn/clean.png"
    assert all("javascript:" not in img for img in out["images"])
    assert out["currency"] == "ILS"


def test_transaction_url_and_transition_guards():
    assert derive_app_url(None, env_override="https://app.dressapp.co/") == "https://app.dressapp.co"
    url = build_action_url("tok-1", "accept", env_override="https://app.dressapp.co")
    assert url == "https://app.dressapp.co/api/v1/transactions/action?token=tok-1&decision=accept"

    assert can_transition_transaction("pending_seller", "accept") is True
    assert can_transition_transaction("pending_seller", "confirm_receipt") is False
    assert can_transition_transaction("shipped", "confirm_receipt") is True
    assert can_transition_transaction("completed", "accept") is False


@pytest.mark.anyio
async def test_load_listing_item_snapshot_falls_back_to_listing():
    db = MagicMock()
    db.closet_items.find_one = AsyncMock(return_value=None)
    snap = await load_listing_item_snapshot(
        db,
        {"closet_item_id": "c1", "title": "Denim Jacket", "brand": "Levi's", "clean_image_url": "https://cdn/j.png"},
    )
    assert snap["title"] == "Denim Jacket"
    assert snap["brand"] == "Levi's"
    assert snap["clean_image_url"] == "https://cdn/j.png"
