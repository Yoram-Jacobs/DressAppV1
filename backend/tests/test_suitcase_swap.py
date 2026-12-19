"""Interface-level tests for SuitcaseService.swap_item via in-memory repo adapter (ADR-0014)."""
from __future__ import annotations

import pytest

from app.services.suitcase_service import (
    SuitcaseNotFoundError,
    SuitcasePorts,
    SuitcaseService,
)


class _InMemorySuitcaseRepo:
    def __init__(self, active_suitcase: dict | None, closet_docs: list[dict]):
        self.active_suitcase = dict(active_suitcase) if active_suitcase else None
        self.closet_docs = [dict(d) for d in closet_docs]
        self.suitcase_updates: list[dict] = []
        self.closet_flag_updates: list[tuple[list[str], bool]] = []

    async def get_active_suitcase(self, user_id: str):
        if self.active_suitcase and self.active_suitcase.get("user_id") == user_id:
            return dict(self.active_suitcase)
        return None

    async def find_closet_item(self, user_id: str, item_id: str):
        return next(
            (dict(d) for d in self.closet_docs if str(d.get("id")) == str(item_id) and d.get("user_id") == user_id),
            None,
        )

    async def update_suitcase_fields(self, suitcase_id: str, user_id: str, fields: dict):
        self.suitcase_updates.append(fields)
        if self.active_suitcase and self.active_suitcase.get("id") == suitcase_id:
            self.active_suitcase.update(fields)

    async def set_closet_items_in_suitcase(self, user_id: str, item_ids: list[str], *, in_suitcase: bool, now_iso: str):
        self.closet_flag_updates.append((list(item_ids), in_suitcase))


def _make_service(active_suitcase: dict | None, closet_docs: list[dict]):
    repo = _InMemorySuitcaseRepo(active_suitcase, closet_docs)
    service = SuitcaseService(ports=SuitcasePorts(repo=repo))
    return service, repo


@pytest.mark.anyio
async def test_swap_suitcase_scope_replaces_all_outfits_and_clears_stale_evaluation():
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
            {
                "outfit_name": "Day 1",
                "aesthetic_evaluation": {"issues": [{"code": "stale_issue"}]},
                "items": [{"closet_item_id": "old-top", "role": "top", "description": "Blue Shirt"}],
            },
            {
                "outfit_name": "Day 2",
                "aesthetic_evaluation": {"issues": [{"code": "stale_issue_2"}]},
                "items": [{"closet_item_id": "old-top", "role": "top", "description": "Blue Shirt"}],
            },
        ],
    }
    service, repo = _make_service(suitcase, closet)

    res = await service.swap_item(
        user, old_item_id="old-top", new_item_id="new-top", scope="suitcase"
    )

    assert res["status"] == "success"
    assert res["removed_old_from_suitcase"] is True
    updated = res["suitcase"]
    assert [p["id"] for p in updated["packing_list"]] == ["new-top", "bot-1"]
    assert updated["packing_list"][0]["checked"] is True
    assert all(o["items"][0]["closet_item_id"] == "new-top" for o in updated["outfits"])
    assert all("aesthetic_evaluation" not in o for o in updated["outfits"])
    assert len(repo.suitcase_updates) == 1
    assert (["new-top"], True) in repo.closet_flag_updates
    assert (["old-top"], False) in repo.closet_flag_updates


@pytest.mark.anyio
async def test_swap_outfit_scope_keeps_shared_item_and_clears_only_modified_outfit_eval():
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
            {
                "outfit_name": "Day 1",
                "aesthetic_evaluation": {"issues": [{"code": "clear_me"}]},
                "items": [{"closet_item_id": "shared-top", "role": "top"}],
            },
            {
                "outfit_name": "Day 2",
                "aesthetic_evaluation": {"issues": [{"code": "keep_me"}]},
                "items": [{"closet_item_id": "shared-top", "role": "top"}],
            },
        ],
    }
    service, repo = _make_service(shared_sc, closet)

    res = await service.swap_item(
        user,
        old_item_id="shared-top",
        new_item_id="new-top",
        scope="outfit",
        outfit_index=0,
        piece_index=0,
    )

    assert res["removed_old_from_suitcase"] is False
    ids = [p["id"] for p in res["suitcase"]["packing_list"]]
    assert ids == ["shared-top", "new-top"]
    assert res["suitcase"]["outfits"][0]["items"][0]["closet_item_id"] == "new-top"
    assert "aesthetic_evaluation" not in res["suitcase"]["outfits"][0]
    assert res["suitcase"]["outfits"][1]["items"][0]["closet_item_id"] == "shared-top"
    assert res["suitcase"]["outfits"][1]["aesthetic_evaluation"] == {"issues": [{"code": "keep_me"}]}
    assert (["shared-top"], False) not in repo.closet_flag_updates


@pytest.mark.anyio
async def test_swap_missing_replacement_raises_not_found():
    service, _ = _make_service({"id": "sc-1", "user_id": "u1"}, [])
    with pytest.raises(SuitcaseNotFoundError):
        await service.swap_item({"id": "u1"}, old_item_id="old-1", new_item_id="nope")
