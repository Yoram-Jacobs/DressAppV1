"""Tests for atomic POST /suitcase/items/swap endpoint."""
from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

from app.api.v1.suitcase import SwapSuitcaseItemIn, swap_suitcase_item


def _make_mock_db(active_suitcase: dict | None, closet_docs: list[dict]):
    closet_updates: list[tuple[dict, dict]] = []
    suitcase_updates: list[tuple[dict, dict]] = []

    async def find_closet(query, proj=None):
        ids = query.get("id", {}).get("$in", [])
        uid = query.get("user_id")
        return next(
            (dict(d) for d in closet_docs if d.get("id") in ids and d.get("user_id") == uid),
            None,
        )

    async def update_closet(query, update):
        closet_updates.append((query, update))

    async def find_suitcase(query):
        if active_suitcase and active_suitcase.get("user_id") == query.get("user_id"):
            return dict(active_suitcase)
        return None

    async def update_suitcase(query, update):
        suitcase_updates.append((query, update))

    db = MagicMock()
    db.closet_items.find_one = AsyncMock(side_effect=find_closet)
    db.closet_items.update_one = AsyncMock(side_effect=update_closet)
    db.suitcases.find_one = AsyncMock(side_effect=find_suitcase)
    db.suitcases.update_one = AsyncMock(side_effect=update_suitcase)
    return db, closet_updates, suitcase_updates


@pytest.mark.anyio
async def test_swap_suitcase_scope_replaces_checklist_and_all_outfits():
    user = {"id": "u1"}
    closet = [
        {"id": "old-top", "user_id": "u1", "title": "Blue Shirt", "category": "top"},
        {"id": "new-top", "user_id": "u1", "title": "White Linen Shirt", "category": "top", "image_url": "https://img/new.png"},
    ]
    suitcase = {
        "id": "sc-1",
        "user_id": "u1",
        "status": "active",
        "packing_list": [
            {"id": "old-top", "title": "Blue Shirt", "category": "top", "checked": True},
            {"id": "bot-1", "title": "Navy Chinos", "category": "bottom", "checked": False},
        ],
        "outfits": [
            {"outfit_name": "Day 1", "items": [{"closet_item_id": "old-top", "role": "top", "description": "Blue Shirt"}]},
            {"outfit_name": "Day 2", "items": [{"closet_item_id": "old-top", "role": "top", "description": "Blue Shirt"}]},
        ],
    }
    db, closet_updates, suitcase_updates = _make_mock_db(suitcase, closet)

    with patch("app.api.v1.suitcase.get_db", return_value=db):
        res = await swap_suitcase_item(
            SwapSuitcaseItemIn(old_item_id="old-top", new_item_id="new-top", scope="suitcase"),
            user=user,
        )

    assert res["status"] == "success"
    assert res["removed_old_from_suitcase"] is True
    updated = res["suitcase"]
    assert [p["id"] for p in updated["packing_list"]] == ["new-top", "bot-1"]
    assert updated["packing_list"][0]["checked"] is True
    assert all(o["items"][0]["closet_item_id"] == "new-top" for o in updated["outfits"])
    assert len(suitcase_updates) == 1
    assert any(u[1]["$set"].get("in_suitcase") is True and "new-top" in u[0]["id"]["$in"] for u in closet_updates)
    assert any(u[1]["$set"].get("in_suitcase") is False and "old-top" in u[0]["id"]["$in"] for u in closet_updates)


@pytest.mark.anyio
async def test_swap_outfit_scope_keeps_shared_item_and_removes_unshared_item():
    user = {"id": "u1"}
    closet = [
        {"id": "shared-top", "user_id": "u1", "title": "Grey Tee", "category": "top"},
        {"id": "new-top", "user_id": "u1", "title": "Black Polo", "category": "top"},
    ]
    shared_sc = {
        "id": "sc-1",
        "user_id": "u1",
        "status": "active",
        "packing_list": [
            {"id": "shared-top", "title": "Grey Tee", "category": "top", "checked": True},
        ],
        "outfits": [
            {"outfit_name": "Day 1", "items": [{"closet_item_id": "shared-top", "role": "top"}]},
            {"outfit_name": "Day 2", "items": [{"closet_item_id": "shared-top", "role": "top"}]},
        ],
    }
    db, closet_updates, _ = _make_mock_db(shared_sc, closet)

    with patch("app.api.v1.suitcase.get_db", return_value=db):
        res = await swap_suitcase_item(
            SwapSuitcaseItemIn(
                old_item_id="shared-top",
                new_item_id="new-top",
                scope="outfit",
                outfit_index=0,
                piece_index=0,
            ),
            user=user,
        )

    assert res["removed_old_from_suitcase"] is False
    ids = [p["id"] for p in res["suitcase"]["packing_list"]]
    assert ids == ["shared-top", "new-top"]
    assert res["suitcase"]["outfits"][0]["items"][0]["closet_item_id"] == "new-top"
    assert res["suitcase"]["outfits"][1]["items"][0]["closet_item_id"] == "shared-top"
    assert not any(u[1]["$set"].get("in_suitcase") is False and "shared-top" in u[0]["id"]["$in"] for u in closet_updates)


@pytest.mark.anyio
async def test_swap_missing_replacement_raises_404():
    db, _, _ = _make_mock_db({"id": "sc-1", "user_id": "u1"}, [])
    with patch("app.api.v1.suitcase.get_db", return_value=db):
        with pytest.raises(HTTPException) as exc:
            await swap_suitcase_item(
                SwapSuitcaseItemIn(old_item_id="old-1", new_item_id="nope"),
                user={"id": "u1"},
            )
    assert exc.value.status_code == 404
