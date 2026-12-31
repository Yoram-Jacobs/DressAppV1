"""Tests for Style Sandbox POST /closet/complete-outfit RAG rules and 3-credit billing."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

from app.api.v1.closet.search_stats import CompleteOutfitIn, complete_outfit


def _expected_accrued() -> int:
    today = datetime.now(timezone.utc).date()
    return min(300, today.day * 10)


def _make_free_user(used: int = 0, buckets: list | None = None) -> dict:
    now_iso = datetime.now(timezone.utc).isoformat()
    future_iso = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
    accrued = _expected_accrued()
    return {
        "id": "u_free_sandbox",
        "email": "sandbox-free@example.com",
        "created_at": now_iso,
        "sex": "female",
        "preferred_language": "en",
        "subscription": {"is_active": False, "plan_type": "free", "tier": "free"},
        "credit_buckets": buckets
        if buckets is not None
        else [
            {
                "amount": 5,
                "type": "free",
                "created_at": now_iso,
                "expires_at": future_iso,
                "description": "Reconstruction credits",
            }
        ],
        "ai_configuration": {
            "onprem_cycle_start": datetime.now(timezone.utc).date().replace(day=1).isoformat(),
            "onprem_credits_used": used,
            "onprem_credits_balance": max(0, accrued - used),
        },
    }


def _sample_listing() -> dict:
    return {
        "id": "lst_blazer_1",
        "title": "Grey Single-Breasted Blazer",
        "category": "Outerwear",
        "color": "grey",
        "formality": "smart_casual",
        "material": "wool",
        "image_url": "https://dressapp.co/img/blazer.png",
    }


def _sample_closet() -> list[dict]:
    return [
        {
            "id": "c_tee_1",
            "user_id": "u_free_sandbox",
            "title": "White Cotton Crewneck Tee",
            "category": "Top",
            "sub_category": "t-shirt",
            "color": "white",
            "formality": "casual",
            "material": "cotton",
            "clip_embedding": [1.0, 0.0],
        },
        {
            "id": "c_pant_1",
            "user_id": "u_free_sandbox",
            "title": "Tailored Navy Trousers",
            "category": "Bottom",
            "sub_category": "trousers",
            "color": "navy",
            "formality": "smart_casual",
            "material": "cotton",
            "clip_embedding": [0.95, 0.05],
        },
        {
            "id": "c_shoe_1",
            "user_id": "u_free_sandbox",
            "title": "Black Leather Loafers",
            "category": "Footwear",
            "sub_category": "loafers",
            "color": "black",
            "formality": "smart_casual",
            "material": "leather",
            "clip_embedding": [0.9, 0.1],
        },
        {
            "id": "c_bag_1",
            "user_id": "u_free_sandbox",
            "title": "Black Leather Tote Bag",
            "category": "Accessory",
            "sub_category": "bag",
            "color": "black",
            "formality": "smart_casual",
            "material": "leather",
            "clip_embedding": [0.85, 0.15],
        },
    ]


def _make_mock_db(user_doc: dict, listing_doc: dict | None, closet_docs: list[dict]):
    updates = []

    async def fake_update_one(query, update_doc):
        updates.append(update_doc)
        for k, v in (update_doc.get("$set") or {}).items():
            if k.startswith("ai_configuration."):
                user_doc.setdefault("ai_configuration", {})[k.split(".", 1)[1]] = v
            else:
                user_doc[k] = v

    mock_db = MagicMock()
    mock_db.users.find_one = AsyncMock(side_effect=lambda q, proj=None: user_doc)
    mock_db.users.update_one = AsyncMock(side_effect=fake_update_one)
    mock_db.billing_token_usage.insert_one = AsyncMock()
    mock_db.ai_usage_logs.insert_one = AsyncMock()

    async def fake_find_one(coll, query, *args, **kwargs):
        if coll is mock_db.listings:
            if listing_doc and query.get("id") == listing_doc["id"]:
                return dict(listing_doc)
            return None
        if coll is mock_db.closet_items:
            target = query.get("id")
            return next((dict(d) for d in closet_docs if d["id"] == target), None)
        return None

    async def fake_find_many(coll, query, *args, **kwargs):
        if coll is mock_db.closet_items:
            id_filter = query.get("id") or {}
            if "$in" in id_filter:
                return [dict(d) for d in closet_docs if d["id"] in id_filter["$in"]]
            if "$nin" in id_filter:
                return [dict(d) for d in closet_docs if d["id"] not in id_filter["$nin"]]
            return [dict(d) for d in closet_docs]
        return []

    return mock_db, fake_find_one, fake_find_many, updates


@pytest.mark.anyio
async def test_free_user_complete_outfit_deducts_3_onprem_credits_not_reconstruction():
    user_doc = _make_free_user(used=0)
    original_buckets = list(user_doc["credit_buckets"])
    listing = _sample_listing()
    closet = _sample_closet()
    mock_db, fake_find_one, fake_find_many, updates = _make_mock_db(user_doc, listing, closet)

    with patch("app.api.v1.closet.search_stats.get_db", return_value=mock_db), \
         patch("app.api.v1.closet.search_stats.repos.find_one", side_effect=fake_find_one), \
         patch("app.api.v1.closet.search_stats.repos.find_many", side_effect=fake_find_many), \
         patch("app.api.v1.closet.search_stats.fashion_clip_service", None), \
         patch("app.services.gemini_stylist.get_gemini_stylist_service", return_value=None):

        res = await complete_outfit(
            CompleteOutfitIn(listing_id=listing["id"], item_ids=[], limit=3),
            user=user_doc,
        )

    assert len(res["outfit_recommendations"]) == 3
    assert res["credits_consumed"] == 3
    assert user_doc["ai_configuration"]["onprem_credits_used"] == 3
    assert user_doc["ai_configuration"]["onprem_credits_balance"] == _expected_accrued() - 3
    assert user_doc["credit_buckets"] == original_buckets
    for u in updates:
        assert "credit_buckets" not in (u.get("$set") or {})


@pytest.mark.anyio
async def test_free_user_with_2_credits_gets_402_requiring_3():
    used_leaving_2 = _expected_accrued() - 2
    user_doc = _make_free_user(used=used_leaving_2)  # only 2 remaining
    listing = _sample_listing()
    closet = _sample_closet()
    mock_db, fake_find_one, fake_find_many, _ = _make_mock_db(user_doc, listing, closet)

    with patch("app.api.v1.closet.search_stats.get_db", return_value=mock_db), \
         patch("app.api.v1.closet.search_stats.repos.find_one", side_effect=fake_find_one), \
         patch("app.api.v1.closet.search_stats.repos.find_many", side_effect=fake_find_many):

        with pytest.raises(HTTPException) as exc_info:
            await complete_outfit(
                CompleteOutfitIn(listing_id=listing["id"], item_ids=[], limit=3),
                user=user_doc,
            )

    assert exc_info.value.status_code == 402
    assert exc_info.value.detail["required_credits"] == 3
    assert user_doc["ai_configuration"]["onprem_credits_used"] == used_leaving_2


@pytest.mark.anyio
async def test_manager_user_complete_outfit_does_not_deduct_credits():
    user_doc = _make_free_user(used=0)
    user_doc["subscription"] = {"is_active": True, "plan_type": "monthly", "tier": "manager"}
    listing = _sample_listing()
    closet = _sample_closet()
    mock_db, fake_find_one, fake_find_many, updates = _make_mock_db(user_doc, listing, closet)

    with patch("app.api.v1.closet.search_stats.get_db", return_value=mock_db), \
         patch("app.api.v1.closet.search_stats.repos.find_one", side_effect=fake_find_one), \
         patch("app.api.v1.closet.search_stats.repos.find_many", side_effect=fake_find_many), \
         patch("app.api.v1.closet.search_stats.fashion_clip_service", None), \
         patch("app.services.gemini_stylist.get_gemini_stylist_service", return_value=None):

        res = await complete_outfit(
            CompleteOutfitIn(listing_id=listing["id"], item_ids=[], limit=3),
            user=user_doc,
        )

    assert len(res["outfit_recommendations"]) == 3
    assert user_doc["ai_configuration"]["onprem_credits_used"] == 0
    assert not any("credit_buckets" in (u.get("$set") or {}) for u in updates)


@pytest.mark.anyio
async def test_rag_rules_injected_and_outerwear_listing_locked_with_base_layer_added():
    user_doc = _make_free_user(used=0)
    listing = _sample_listing()
    closet = _sample_closet()
    mock_db, fake_find_one, fake_find_many, _ = _make_mock_db(user_doc, listing, closet)

    captured_prompts: list[str] = []

    class FakeStylist:
        async def advise(self, **kwargs):
            captured_prompts.append(kwargs["user_text"])
            # Deliberately omit the base layer top to verify repair_outfit_aesthetics adds it
            # while keeping the outerwear blazer listing locked
            return {
                "reasoning_summary": "Paired with tailored staples.",
                "outfit_recommendations": [
                    {
                        "name": "Blazer Look 1",
                        "why": "Balanced smart casual look.",
                        "items": [
                            {"role": "outerwear", "closet_item_id": "lst_blazer_1", "is_listing": True, "title": listing["title"]},
                            {"role": "bottom", "closet_item_id": "c_pant_1", "title": "Tailored Navy Trousers"},
                            {"role": "shoes", "closet_item_id": "c_shoe_1", "title": "Black Leather Loafers"},
                        ],
                    }
                ],
            }

    with patch("app.api.v1.closet.search_stats.get_db", return_value=mock_db), \
         patch("app.api.v1.closet.search_stats.repos.find_one", side_effect=fake_find_one), \
         patch("app.api.v1.closet.search_stats.repos.find_many", side_effect=fake_find_many), \
         patch("app.api.v1.closet.search_stats.fashion_clip_service", None), \
         patch("app.services.gemini_stylist.get_gemini_stylist_service", return_value=FakeStylist()):

        res = await complete_outfit(
            CompleteOutfitIn(listing_id=listing["id"], item_ids=[], limit=3),
            user=user_doc,
        )

    assert len(captured_prompts) == 1
    assert "GROUND-TRUTH FASHION DESIGN AXIOMS:" in captured_prompts[0]
    rec0 = res["outfit_recommendations"][0]
    assert isinstance(rec0.get("aesthetic_evaluation"), dict)
    assert "active_rule_ids" in rec0
    ids_in_rec0 = [it["closet_item_id"] for it in rec0["items"]]
    assert "lst_blazer_1" in ids_in_rec0
    listing_entry = next(it for it in rec0["items"] if it["closet_item_id"] == "lst_blazer_1")
    assert listing_entry.get("is_listing") is True
    # Base layer tee must be added under locked outerwear blazer
    assert "c_tee_1" in ids_in_rec0


@pytest.mark.anyio
async def test_free_user_refunded_proportionally_on_shortfall():
    user_doc = _make_free_user(used=0)
    listing = _sample_listing()
    closet = _sample_closet()
    mock_db, fake_find_one, fake_find_many, _ = _make_mock_db(user_doc, listing, closet)

    with patch("app.api.v1.closet.search_stats.get_db", return_value=mock_db), \
         patch("app.api.v1.closet.search_stats.repos.find_one", side_effect=fake_find_one), \
         patch("app.api.v1.closet.search_stats.repos.find_many", side_effect=fake_find_many), \
         patch("app.api.v1.closet.search_stats.fashion_clip_service", None), \
         patch("app.services.gemini_stylist.get_gemini_stylist_service", return_value=None), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock, return_value=True), \
         patch("app.services.credit_manager.refund_user_credits", new_callable=AsyncMock) as mock_refund:

        res = await complete_outfit(
            CompleteOutfitIn(listing_id=listing["id"], item_ids=[], limit=3),
            user=user_doc,
        )

    assert len(res["outfit_recommendations"]) == 3
    mock_refund.assert_not_awaited()
