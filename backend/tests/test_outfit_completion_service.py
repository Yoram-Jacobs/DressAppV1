"""Pure port-injected unit tests for OutfitCompletionService (Candidate 6 / ADR-0012)."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import HTTPException

from app.services.outfit_completion_service import (
    CompletionPorts,
    _build_anchor_centroid,
    complete_outfit_pipeline,
)


@dataclass
class _FakeReceipt:
    charged: int
    refund_calls: list[int]

    async def refund(self, amount: int | None = None) -> None:
        self.refund_calls.append(self.charged if amount is None else amount)


class _FakeClip:
    async def embed_text(self, text: str) -> list[float]:
        return [1.0, 0.0]

    def cosine(self, a: list[float], b: list[float]) -> float:
        return sum(x * y for x, y in zip(a, b))


class _FakeStylist:
    def __init__(self, recs: list[dict[str, Any]], *, rationale: str = "Styled"):
        self._recs = recs
        self._rationale = rationale
        self.prompts: list[str] = []

    async def advise(self, **kwargs: Any) -> dict[str, Any]:
        self.prompts.append(kwargs["user_text"])
        return {
            "reasoning_summary": self._rationale,
            "outfit_recommendations": self._recs,
        }


class _FailingWeather:
    async def fetch(self, lat: float, lng: float, lang: str = "en") -> dict[str, Any]:
        raise RuntimeError("weather outage")


def _make_payload(**overrides: Any) -> SimpleNamespace:
    defaults = {
        "item_ids": [],
        "listing_id": None,
        "include_marketplace": False,
        "occasion": "smart casual",
        "limit": 3,
        "min_score": 0.1,
        "provider": None,
        "weighted": True,
        "lat": 32.0,
        "lng": 34.8,
    }
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


def _make_fake_ports(
    *,
    listings: dict[str, dict[str, Any]] | None = None,
    closet: list[dict[str, Any]] | None = None,
    clip_service: Any | None = None,
    weather_service: Any | None = None,
    stylist: Any | None = None,
    repair_fn: Any | None = None,
) -> tuple[CompletionPorts, list[tuple[int, str]], list[_FakeReceipt]]:
    db = SimpleNamespace(listings="listings", closet_items="closet_items")
    listings_map = listings or {}
    closet_list = closet or []
    charges: list[tuple[int, str]] = []
    receipts: list[_FakeReceipt] = []

    async def fake_find_one(coll: Any, query: dict[str, Any], *args: Any, **kwargs: Any):
        if coll == "listings":
            return dict(listings_map[query["id"]]) if query.get("id") in listings_map else None
        if coll == "closet_items":
            target = query.get("id")
            return next((dict(d) for d in closet_list if d.get("id") == target), None)
        return None

    async def fake_find_many(coll: Any, query: dict[str, Any], *args: Any, **kwargs: Any):
        if coll == "closet_items":
            id_filter = query.get("id") or {}
            if "$in" in id_filter:
                return [dict(d) for d in closet_list if d.get("id") in id_filter["$in"]]
            if "$nin" in id_filter:
                return [dict(d) for d in closet_list if d.get("id") not in id_filter["$nin"]]
            return [dict(d) for d in closet_list]
        return []

    async def fake_charge(_db: Any, _user: dict[str, Any], *, cost: int, operation: str):
        charges.append((cost, operation))
        r = _FakeReceipt(charged=cost, refund_calls=[])
        receipts.append(r)
        return r

    def default_repair(items: list[dict[str, Any]], _closet: list[dict[str, Any]], **kwargs: Any):
        return items, {
            "harmony_score": 90,
            "is_aesthetic_pass": True,
            "issues": [],
            "active_rule_ids": ["rule_test"],
        }

    ports = CompletionPorts(
        db=db,
        find_one=fake_find_one,
        find_many=fake_find_many,
        clip_service=clip_service,
        weather_service=weather_service,
        stylist_factory=(lambda user=None: stylist),
        charge_credits_fn=fake_charge,
        filter_gender_fn=lambda docs, _pref: docs,
        filter_modesty_fn=lambda docs, _pref: docs,
        retrieve_axioms_fn=lambda **kwargs: [{"id": "ax1", "title": "Base Layer Rule"}],
        format_rules_fn=lambda axioms: "GROUND-TRUTH AXIOMS:\n- Base Layer Rule" if axioms else "",
        repair_aesthetics_fn=repair_fn or default_repair,
    )
    return ports, charges, receipts


@pytest.mark.anyio
async def test_no_anchors_raises_404_before_charging():
    ports, charges, _ = _make_fake_ports()
    with pytest.raises(HTTPException) as exc:
        await complete_outfit_pipeline(_make_payload(item_ids=["missing"]), {"id": "u1"}, ports=ports)
    assert exc.value.status_code == 404
    assert charges == []


@pytest.mark.anyio
async def test_order_weighted_centroid_and_diversity_filter():
    centroid_w = await _build_anchor_centroid(
        [{"clip_embedding": [1.0, 0.0]}, {"clip_embedding": [0.0, 1.0]}],
        weighted=True,
        clip_service=_FakeClip(),
    )
    assert centroid_w is not None
    # First anchor has weight 2 vs second anchor weight 1
    assert centroid_w[0] > centroid_w[1]

    closet = [
        {"id": "t_anchor", "category": "Top", "title": "Anchor Top", "clip_embedding": [1.0, 0.0]},
        {"id": "t_same", "category": "Top", "title": "Same Cat Top", "clip_embedding": [0.99, 0.01]},
        {"id": "b_1", "category": "Bottom", "title": "Navy Chinos", "clip_embedding": [0.95, 0.05]},
        {"id": "s_1", "category": "Shoes", "title": "White Sneakers", "clip_embedding": [0.9, 0.1]},
        {"id": "a_1", "category": "Accessory", "title": "Leather Belt", "clip_embedding": [0.8, 0.2]},
    ]
    ports, charges, _ = _make_fake_ports(closet=closet, clip_service=_FakeClip())
    res = await complete_outfit_pipeline(_make_payload(item_ids=["t_anchor"]), {"id": "u1"}, ports=ports)

    assert charges == [(1, "complete_outfit")]
    suggested_ids = [it["id"] for it in res["closet_suggestions"]]
    assert "t_same" not in suggested_ids
    assert "b_1" in suggested_ids
    assert "s_1" in suggested_ids
    assert "a_1" in suggested_ids


@pytest.mark.anyio
async def test_outerwear_listing_locked_and_base_layer_added_with_weather_soft_fail():
    listing = {
        "id": "lst_1",
        "title": "Grey Blazer",
        "category": "Outerwear",
        "color": "grey",
        "image_url": "https://img/blazer.png",
    }
    closet = [
        {"id": "c_top", "category": "Top", "title": "White Tee", "color": "white"},
        {"id": "c_bot", "category": "Bottom", "title": "Navy Trousers", "color": "navy"},
        {"id": "c_shoe", "category": "Shoes", "title": "Loafers", "color": "black"},
        {"id": "c_acc", "category": "Accessory", "title": "Tote Bag", "color": "black"},
    ]
    captured_locked: list[set[str]] = []

    def fake_repair(items, pool, **kwargs):
        captured_locked.append(set(kwargs.get("locked_item_ids") or set()))
        has_top = any(it.get("id") == "c_top" or it.get("closet_item_id") == "c_top" for it in items)
        if not has_top:
            items = [*items, {"id": "c_top", "closet_item_id": "c_top", "role": "top", "title": "White Tee"}]
        return items, {"harmony_score": 93, "is_aesthetic_pass": True, "active_rule_ids": ["base_layer"]}

    stylist = _FakeStylist(
        recs=[
            {
                "name": "Blazer Look",
                "why": "Sharp layering.",
                "items": [
                    {"role": "outerwear", "closet_item_id": "lst_1", "is_listing": True, "title": "Grey Blazer"},
                    {"role": "bottom", "closet_item_id": "c_bot", "title": "Navy Trousers"},
                    {"role": "shoes", "closet_item_id": "c_shoe", "title": "Loafers"},
                ],
            }
        ]
    )
    ports, charges, receipts = _make_fake_ports(
        listings={"lst_1": listing},
        closet=closet,
        weather_service=_FailingWeather(),
        stylist=stylist,
        repair_fn=fake_repair,
    )

    res = await complete_outfit_pipeline(_make_payload(listing_id="lst_1", limit=3), {"id": "u1"}, ports=ports)
    assert charges == [(3, "complete_outfit")]
    assert receipts[0].refund_calls == []
    assert len(res["outfit_recommendations"]) == 3
    assert "lst_1" in captured_locked[0]
    rec0_ids = [it["closet_item_id"] for it in res["outfit_recommendations"][0]["items"]]
    assert "lst_1" in rec0_ids
    assert "c_top" in rec0_ids
    assert res["weather_summary"] is None


@pytest.mark.anyio
async def test_proportional_refund_on_shortfall_without_listing():
    closet = [
        {"id": "t_1", "category": "Top", "title": "Black Tee"},
        {"id": "b_1", "category": "Bottom", "title": "Blue Jeans"},
    ]
    ports, charges, receipts = _make_fake_ports(closet=closet, stylist=None)
    res = await complete_outfit_pipeline(_make_payload(item_ids=["t_1"], limit=3), {"id": "u1"}, ports=ports)

    assert charges == [(1, "complete_outfit")]
    assert len(res["outfit_recommendations"]) == 0
    assert receipts[0].refund_calls == [1]
    assert res["credits_consumed"] == 0


def test_search_stats_router_is_thin_and_delegates():
    path = Path(__file__).resolve().parents[1] / "app" / "api" / "v1" / "closet" / "search_stats.py"
    source = path.read_text(encoding="utf-8")
    assert len(source.splitlines()) < 450
    assert "complete_outfit_pipeline" in source
    assert "repair_outfit_aesthetics" not in source
    assert "retrieve_fashion_axioms" not in source
    assert "get_gemini_stylist_service" not in source
