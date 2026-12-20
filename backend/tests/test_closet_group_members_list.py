"""Unit tests confirming GET /closet attaches compact group_members to host items."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.api.v1.closet import items as closet_items_mod


class _FakeCollection:
    pass


class _FakeDB:
    def __init__(self) -> None:
        self.closet_items = _FakeCollection()


def test_list_items_attaches_compact_group_members_and_excludes_members_from_top_level():
    fake_db = _FakeDB()
    host_doc = {
        "id": "host-1",
        "user_id": "user-1",
        "group_id": "host-1",
        "group_role": "host",
        "category": "Top",
        "sub_category": "Tank Top",
        "clean_image_url": "/static/uploads/items/front.png",
        "image_url": "/static/uploads/items/front.png",
    }
    standalone_doc = {
        "id": "solo-1",
        "user_id": "user-1",
        "category": "Bottom",
        "clean_image_url": "/static/uploads/items/pants.png",
        "image_url": "/static/uploads/items/pants.png",
    }
    huge_data_url = "data:image/png;base64," + ("A" * 210_000)
    member_doc = {
        "id": "member-back-1",
        "name": "Orange Backstage Pass Tank Top",
        "title": "Orange Backstage Pass Tank Top",
        "group_id": "host-1",
        "group_role": "member",
        "category": "Top",
        "sub_category": "T-shirt",
        "item_type": "Tank top",
        "color": "Orange",
        "view_angle": "back",
        "caption": "Back view of orange tank top",
        "clean_image_url": "/static/uploads/items/back.png",
        "reconstructed_image_url": None,
        "image_url": huge_data_url,
        "thumbnail_data_url": "/static/uploads/items/back_thumb.png",
    }

    find_calls = []

    async def fake_find_many(col, query, **kwargs):
        find_calls.append((query, kwargs.get("projection")))
        if query.get("group_role") == "member":
            assert query["group_id"] == {"$in": ["host-1"]}
            assert query["user_id"] == "user-1"
            return [dict(member_doc)]
        # Top-level list query excludes group_role == "member"
        assert query.get("group_role") == {"$ne": "member"}
        return [dict(host_doc), dict(standalone_doc)]

    async def _run():
        with (
            patch.object(closet_items_mod, "get_db", return_value=fake_db),
            patch.object(closet_items_mod.repos, "find_many", side_effect=fake_find_many),
            patch.object(closet_items_mod.repos, "count", new=AsyncMock(return_value=2)),
            patch.object(closet_items_mod, "_track_task", side_effect=lambda task: task.cancel()),
        ):
            return await closet_items_mod.list_items(
                user={"id": "user-1"},
                source=None,
                category=None,
                search=None,
                marketplace_intent=None,
                updated_after=None,
                ids_only=False,
                limit=2000,
                skip=0,
            )

    result = asyncio.run(_run())
    returned_items = result["items"]
    assert [it["id"] for it in returned_items] == ["host-1", "solo-1"]

    host = returned_items[0]
    assert len(host["group_members"]) == 1
    gm = host["group_members"][0]
    assert gm["id"] == "member-back-1"
    assert gm["name"] == "Orange Backstage Pass Tank Top"
    assert gm["title"] == "Orange Backstage Pass Tank Top"
    assert gm["clean_image_url"] == "/static/uploads/items/back.png"
    assert gm["view_angle"] == "back"
    assert gm["caption"] == "Back view of orange tank top"
    # Huge inline data URL stripped when thumbnail_data_url is available
    assert "image_url" not in gm
    assert gm["thumbnail_data_url"] == "/static/uploads/items/back_thumb.png"

    # Standalone item has no group_members injected
    assert "group_members" not in returned_items[1]
    assert len(find_calls) == 2
