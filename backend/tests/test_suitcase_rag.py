"""Interface-level tests for SuitcaseService.pack via SuitcasePorts (ADR-0014)."""
from __future__ import annotations

import json
import pytest

from app.services.fashion_rules_rag import format_rules_for_prompt, retrieve_fashion_axioms
from app.services.suitcase_service import (
    InsufficientCreditsError,
    SuitcasePorts,
    SuitcaseService,
)


def _casual_closet() -> list[dict]:
    return [
        {
            "id": "tee-white",
            "title": "White Cotton Crewneck T-Shirt",
            "category": "Base Layer",
            "color": "white",
            "style": "casual",
            "formality": "casual",
            "tags": ["casual", "basic"],
        },
        {
            "id": "jeans-blue",
            "title": "Classic Blue Straight Jeans",
            "category": "Bottom",
            "color": "blue",
            "style": "casual",
            "formality": "casual",
            "tags": ["casual", "denim"],
        },
        {
            "id": "heels-red-patent",
            "title": "Red Patent Leather Stiletto Heels",
            "category": "Shoes",
            "color": "red",
            "style": "formal",
            "formality": "formal",
            "material": "patent leather",
            "tags": ["formal", "evening"],
        },
        {
            "id": "sneakers-white",
            "title": "White Everyday Casual Sneakers",
            "category": "Shoes",
            "color": "white",
            "style": "casual",
            "formality": "casual",
            "tags": ["casual", "walking", "everyday"],
        },
    ]


class _FakeClosetRepo:
    def __init__(self, closet: list[dict]):
        self._closet = [dict(d) for d in closet]

    async def list_closet_items(self, user_id: str) -> list[dict]:
        return [dict(d) for d in self._closet]


class _FakeWeather:
    async def fetch(self, lat: float, lng: float):
        return {"temp_c": 21, "condition": "sunny", "advice": "Light layers"}


class _FakeCalendar:
    async def get_events_for_user(self, *args, **kwargs):
        return []


def _ordered_pool(items, max_items=48, **_kwargs):
    pool = []
    alias_map = {}
    for idx, it in enumerate(items[:max_items], start=1):
        alias = str(idx)
        alias_map[alias] = it
        pool.append({"id": alias, "t": it.get("title"), "c": it.get("category")})
    return pool, alias_map


async def _fake_llm(**kwargs):
    return json.dumps({
        "cultural_guidelines": "Dress modestly when visiting religious sites.",
        "danger_zones_info": "Watch belongings in crowded transit.",
        "missing_items": [],
        "outfits": [
            {
                "day": 1,
                "title": "Casual City Stroll",
                "occasion": "casual sightseeing",
                "items": [
                    {"role": "top", "closet_item_id": "1", "description": "White Cotton Crewneck T-Shirt"},
                    {"role": "bottom", "closet_item_id": "2", "description": "Classic Blue Straight Jeans"},
                    {"role": "shoes", "closet_item_id": "3", "description": "Red Patent Leather Stiletto Heels"},
                ],
            }
        ],
    })


@pytest.mark.asyncio
async def test_suitcase_pack_applies_rag_and_repairs_formal_shoes():
    captured_rag_kwargs: dict = {}
    charged_costs: list[int] = []

    def _spy_retrieve(**kwargs):
        captured_rag_kwargs.update(kwargs)
        axioms = retrieve_fashion_axioms(**kwargs)
        return axioms, format_rules_for_prompt(axioms, max_chars_per_rule=280)

    async def _charge_ok(db, user, cost: int) -> bool:
        charged_costs.append(cost)
        return True

    ports = SuitcasePorts(
        repo=_FakeClosetRepo(_casual_closet()),
        llm_call=_fake_llm,
        geocoder=lambda dest: _async_tuple(48.8566, 2.3522),
        weather=_FakeWeather(),
        calendar=_FakeCalendar(),
        credit_charger=_charge_ok,
        closet_pool_selector=_ordered_pool,
        fashion_axioms_retriever=_spy_retrieve,
        user_llm_resolver=lambda user: (None, "gemini-3.5-flash-lite"),
    )
    service = SuitcaseService(ports=ports)

    user = {
        "id": "u-test",
        "sex": "female",
        "preferred_language": "en",
        "body_measurements": {"height": 166, "weight": 60},
    }
    res = await service.pack(
        user=user,
        destinations="Paris, France",
        purpose="vacation",
        preferred_style="casual",
        duration_days=1,
    )

    assert captured_rag_kwargs.get("top_k") == 6
    assert len(charged_costs) == 1 and charged_costs[0] == res["credits_consumed"]
    outfits = res.get("outfits") or []
    assert len(outfits) >= 1
    first = outfits[0]
    assert "aesthetic_evaluation" in first
    shoe_ids = {
        it.get("closet_item_id")
        for it in (first.get("items") or [])
        if it.get("role") == "shoes"
    }
    assert "heels-red-patent" not in shoe_ids
    assert "sneakers-white" in shoe_ids
    packed_ids = {p.get("id") for p in (res.get("packing_list") or [])}
    assert "heels-red-patent" not in packed_ids
    assert "sneakers-white" in packed_ids


@pytest.mark.asyncio
async def test_suitcase_pack_raises_insufficient_credits_error():
    async def _charge_denied(db, user, cost: int) -> bool:
        return False

    ports = SuitcasePorts(
        repo=_FakeClosetRepo(_casual_closet()),
        llm_call=_fake_llm,
        geocoder=lambda dest: _async_tuple(48.8566, 2.3522),
        weather=_FakeWeather(),
        calendar=_FakeCalendar(),
        credit_charger=_charge_denied,
        closet_pool_selector=_ordered_pool,
        fashion_axioms_retriever=lambda **kwargs: ([], ""),
        user_llm_resolver=lambda user: (None, "gemini-3.5-flash-lite"),
    )
    service = SuitcaseService(ports=ports)

    with pytest.raises(InsufficientCreditsError):
        await service.pack(
            user={"id": "u-test", "sex": "female", "preferred_language": "en"},
            destinations="Paris, France",
            purpose="vacation",
            preferred_style="casual",
            duration_days=1,
        )


async def _async_tuple(lat: float, lng: float):
    return lat, lng
