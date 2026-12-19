"""Verify Suitcase /pack and /chat use the same RAG rules & aesthetic auto-repair as Stylist & Marketplace."""
from __future__ import annotations

import json
import pytest

from app.api.v1 import suitcase as suitcase_mod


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


@pytest.mark.asyncio
async def test_suitcase_pack_applies_rag_and_repairs_formal_shoes(monkeypatch):
    closet = _casual_closet()

    class _Cursor:
        def __init__(self, docs):
            self._docs = list(docs)
            self._idx = 0

        def __aiter__(self):
            self._idx = 0
            return self

        async def __anext__(self):
            if self._idx >= len(self._docs):
                raise StopAsyncIteration
            doc = self._docs[self._idx]
            self._idx += 1
            return dict(doc)

    class _ClosetCol:
        def find(self, *args, **kwargs):
            return _Cursor(closet)

    class _EmptyCol:
        def find(self, *args, **kwargs):
            return _Cursor([])

    class _FakeDB:
        closet_items = _ClosetCol()
        suitcases = _EmptyCol()

    monkeypatch.setattr(suitcase_mod, "get_db", lambda: _FakeDB())

    captured_rag_kwargs: dict = {}
    orig_retrieve = __import__(
        "app.services.fashion_rules_rag", fromlist=["retrieve_fashion_axioms"]
    ).retrieve_fashion_axioms

    def _spy_retrieve(**kwargs):
        captured_rag_kwargs.update(kwargs)
        return orig_retrieve(**kwargs)

    import app.services.fashion_rules_rag as rag_mod

    monkeypatch.setattr(rag_mod, "retrieve_fashion_axioms", _spy_retrieve)

    async def _fake_generate_text(**kwargs):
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

    # Return aliases mapped reliably by forcing deterministic alias order:
    # We intercept _select_suitcase_closet_pool to preserve closet order.
    def _ordered_pool(items, max_items=48, **_kwargs):
        pool = []
        alias_map = {}
        for idx, it in enumerate(items[:max_items], start=1):
            a = str(idx)
            alias_map[a] = it
            pool.append({"id": a, "t": it.get("title"), "c": it.get("category")})
        return pool, alias_map

    monkeypatch.setattr(suitcase_mod, "_select_suitcase_closet_pool", _ordered_pool)

    monkeypatch.setattr(suitcase_mod, "generate_text", _fake_generate_text)

    async def _fake_weather(*args, **kwargs):
        return {"temp_c": 21, "condition": "sunny", "advice": "Light layers"}

    monkeypatch.setattr(suitcase_mod.weather_service, "get_current_weather", _fake_weather, raising=False)
    monkeypatch.setattr(suitcase_mod.weather_service, "get_forecast_for_location", _fake_weather, raising=False)

    async def _fake_cal(*args, **kwargs):
        return []

    monkeypatch.setattr(suitcase_mod.calendar_service, "get_events_between", _fake_cal, raising=False)
    monkeypatch.setattr(suitcase_mod.calendar_service, "get_events_for_range", _fake_cal, raising=False)

    import app.services.credit_manager as billing_mod

    async def _fake_deduct(*args, **kwargs):
        return True

    monkeypatch.setattr(billing_mod, "deduct_user_credits", _fake_deduct)

    user = {
        "id": "u-test",
        "sex": "female",
        "preferred_language": "en",
        "body_measurements": {"height": 166, "weight": 60},
    }
    body = suitcase_mod.SuitcasePackIn(
        destinations="Paris, France",
        purpose="vacation",
        preferred_style="casual",
        duration_days=1,
    )

    # Check source directly for parity with Stylist/Marketplace if generate_text patched at module level
    import inspect

    src = inspect.getsource(suitcase_mod.pack_suitcase)
    assert "curate_and_repair_suitcase_outfits" in src or "repair_outfit_aesthetics" in src
    assert "find_closet_match(item, clean_closet" in src
    assert "top_k=6" in src

    res = await suitcase_mod.pack_suitcase(body=body, user=user)
    assert captured_rag_kwargs.get("top_k") == 6
    outfits = res.get("outfits") or []
    assert len(outfits) >= 1
    first = outfits[0]
    assert "aesthetic_evaluation" in first
    shoe_ids = {
        it.get("closet_item_id")
        for it in (first.get("items") or [])
        if it.get("role") == "shoes"
    }
    # Red patent heels must be repaired/replaced with casual white sneakers
    assert "heels-red-patent" not in shoe_ids
    assert "sneakers-white" in shoe_ids
    # Packing list must reflect the repaired sneakers, NOT the formal heels
    packed_ids = {p.get("id") for p in (res.get("packing_list") or [])}
    assert "heels-red-patent" not in packed_ids
    assert "sneakers-white" in packed_ids
