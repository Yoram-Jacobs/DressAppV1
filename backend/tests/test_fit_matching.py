"""Tests for privacy-preserving measurement-based Marketplace size matching."""
from __future__ import annotations

import json
import pytest
from httpx import ASGITransport, AsyncClient

from app.services.fit_matching import (
    classify_category_group,
    compare_labels,
    compute_listing_fit_match,
    infer_listing_gender,
    normalize_gender,
    normalize_measurements_to_metric,
)


def _metric_user(uid: str, sex: str = "male", **bm) -> dict:
    return {
        "id": uid,
        "sex": sex,
        "units": {"length": "cm", "weight": "kg"},
        "body_measurements": bm,
    }


def _imperial_user(uid: str, sex: str = "male", **bm) -> dict:
    return {
        "id": uid,
        "sex": sex,
        "units": {"length": "in", "weight": "lb"},
        "body_measurements": bm,
    }


def test_unit_normalization_imperial_to_metric():
    norm = normalize_measurements_to_metric(
        {"height": 69, "weight": 154, "chest": 38, "waist": 32, "foot_length": 10.5},
        {"length": "in", "weight": "lb"},
    )
    assert abs(norm["height"] - 175.26) < 0.2
    assert abs(norm["weight"] - 69.85) < 0.2
    assert abs(norm["chest"] - 96.52) < 0.2
    assert abs(norm["waist"] - 81.28) < 0.2
    assert abs(norm["foot_length"] - 26.67) < 0.2


def test_legacy_unit_sanity_guards():
    # Missing units, but height=68 and foot_length=10 clearly look like inches
    norm = normalize_measurements_to_metric({"height": 68, "foot_length": 10}, None)
    assert abs(norm["height"] - 172.72) < 0.2
    assert abs(norm["foot_length"] - 25.4) < 0.2


def test_imperial_seller_matches_metric_buyer():
    seller = _imperial_user("s1", "male", height=69, weight=154, chest=38, waist=32)
    buyer = _metric_user("b1", "male", height=175, weight=70, chest=96, waist=81)
    listing = {"id": "l1", "seller_id": "s1", "source": "Shared", "category": "Top", "size": "M"}
    res = compute_listing_fit_match(listing, seller, buyer)
    assert res is not None
    assert res["method"] == "body_measurements"
    assert res["status"] == "match"
    assert res["fits_me_eligible"] is True
    assert res["score"] == 100
    assert res["direction"] == "similar"
    # Privacy: no raw seller measurement numbers leaked
    blob = json.dumps(res)
    for forbidden in ("154", "69", "175.26", "96.52", "81.28"):
        assert forbidden not in blob


def test_chinese_m_matches_eu_s_us_xs_by_measurements():
    seller = _metric_user("s1", "male", height=175, weight=70, chest=96, waist=81, shirt_size="M")
    buyer = _metric_user("b1", "male", height=174, weight=69, chest=95, waist=80, shirt_size="XS")
    listing = {
        "id": "l1",
        "seller_id": "s1",
        "source": "Shared",
        "category": "Base Layer",
        "size": "M",
        "gender": "men",
    }
    res = compute_listing_fit_match(listing, seller, buyer)
    assert res["method"] == "body_measurements"
    assert res["status"] == "match"
    assert res["fits_me_eligible"] is True


def test_footwear_foot_length_tolerances():
    listing = {"id": "shoe1", "seller_id": "s1", "source": "Shared", "category": "Shoes", "size": "42"}

    # Match (|Δ| = 0.5 cm <= 0.7)
    r_match = compute_listing_fit_match(
        listing,
        _metric_user("s1", foot_length=26.5),
        _metric_user("b1", foot_length=26.0),
    )
    assert r_match["status"] == "match"
    assert r_match["fits_me_eligible"] is True

    # Close (|Δ| = 1.0 cm <= 1.2)
    r_close = compute_listing_fit_match(
        listing,
        _metric_user("s1", foot_length=27.0),
        _metric_user("b1", foot_length=26.0),
    )
    assert r_close["status"] == "close"
    assert r_close["fits_me_eligible"] is True
    assert r_close["direction"] == "likely_too_large"

    # Mismatch (|Δ| = 1.8 cm > 1.2, seller smaller -> likely too small)
    r_mis = compute_listing_fit_match(
        listing,
        _metric_user("s1", foot_length=24.2),
        _metric_user("b1", foot_length=26.0),
    )
    assert r_mis["status"] == "mismatch"
    assert r_mis["fits_me_eligible"] is False
    assert r_mis["direction"] == "likely_too_small"


def test_outerwear_ease_bonus_when_seller_larger():
    # Seller chest is +6.5 cm larger than buyer (would be "close" for Top, but "match" for Outer Layer thanks to +2 cm ease bonus!)
    seller = _metric_user("s1", chest=102.5, waist=85, height=176, weight=73)
    buyer = _metric_user("b1", chest=96.0, waist=81, height=175, weight=70)

    top_res = compute_listing_fit_match(
        {"id": "t1", "seller_id": "s1", "source": "Shared", "category": "Base Layer"},
        seller,
        buyer,
    )
    assert top_res["status"] == "close"

    outer_res = compute_listing_fit_match(
        {"id": "o1", "seller_id": "s1", "source": "Shared", "category": "Outer Layer / Shell"},
        seller,
        buyer,
    )
    assert outer_res["status"] == "match"


def test_auto_guards_trigger_label_fallback():
    seller = _metric_user("s1", "male", height=175, weight=70, chest=96, waist=81)
    buyer = _metric_user("b1", "male", height=175, weight=70, chest=96, waist=81, shirt_size="M")

    # Brand listing
    r_brand = compute_listing_fit_match(
        {"id": "l1", "seller_id": "s1", "source": "Brand", "category": "Top", "size": "M"},
        seller,
        buyer,
    )
    assert r_brand["method"] == "label_fallback"
    assert r_brand["fallback_reason"] == "brand_listing"
    assert r_brand["fits_me_eligible"] is True

    # Seller opted out
    r_optout = compute_listing_fit_match(
        {
            "id": "l2",
            "seller_id": "s1",
            "source": "Shared",
            "category": "Top",
            "size": "M",
            "fits_seller_body": False,
        },
        seller,
        buyer,
    )
    assert r_optout["method"] == "label_fallback"
    assert r_optout["fallback_reason"] == "seller_opted_out"

    # Male seller listing Women's dress
    r_gender = compute_listing_fit_match(
        {
            "id": "l3",
            "seller_id": "s1",
            "source": "Shared",
            "category": "Dress",
            "gender": "women",
            "size": "S",
        },
        seller,
        _metric_user("b2", "female", height=165, weight=58, chest=86, waist=68, dress_size="S"),
    )
    assert r_gender["method"] == "label_fallback"
    assert r_gender["fallback_reason"] == "seller_gender_mismatch"


def test_missing_measurements_and_accessory_exempt():
    seller = _metric_user("s1", height=175, weight=70, chest=96, waist=81)
    buyer_empty = _metric_user("b1")

    r_miss = compute_listing_fit_match(
        {"id": "l1", "seller_id": "s1", "source": "Shared", "category": "Top", "size": "M"},
        seller,
        buyer_empty,
    )
    assert r_miss["method"] == "label_fallback"
    assert r_miss["fallback_reason"] == "missing_buyer_measurements"
    assert "chest" in r_miss["missing_buyer_fields"]
    assert "waist" in r_miss["missing_buyer_fields"]

    r_acc = compute_listing_fit_match(
        {"id": "a1", "seller_id": "s1", "source": "Shared", "category": "Accessory"},
        seller,
        buyer_empty,
    )
    assert r_acc["method"] == "accessory_exempt"
    assert r_acc["status"] == "match"
    assert r_acc["fits_me_eligible"] is True

    # Self-owned listing returns None
    assert (
        compute_listing_fit_match(
            {"id": "own1", "seller_id": "s1", "source": "Shared", "category": "Top"},
            seller,
            seller,
        )
        is None
    )


@pytest.mark.asyncio
async def test_listings_api_privacy_and_fits_me_filter(monkeypatch):
    from fastapi import FastAPI
    from app.api.v1 import listings as listings_mod
    from app.services.auth import get_current_user_optional

    class FakeCursor:
        def __init__(self, docs):
            self._docs = list(docs)
            self._idx = 0

        def sort(self, *args, **kwargs):
            return self

        def allow_disk_use(self, *args, **kwargs):
            return self

        def skip(self, n):
            self._docs = self._docs[n:]
            return self

        def limit(self, n):
            self._docs = self._docs[:n]
            return self

        def __aiter__(self):
            self._idx = 0
            return self

        async def __anext__(self):
            if self._idx >= len(self._docs):
                raise StopAsyncIteration
            val = self._docs[self._idx]
            self._idx += 1
            return dict(val)

    class FakeCollection:
        def __init__(self, docs):
            self.docs = docs

        async def find_one(self, query, proj=None):
            for d in self.docs:
                if d.get("id") == query.get("id"):
                    if proj:
                        return {k: v for k, v in d.items() if proj.get(k) == 1}
                    return dict(d)
            return None

        def find(self, query, proj=None):
            res = []
            for d in self.docs:
                if "id" in query and isinstance(query["id"], dict) and "$in" in query["id"]:
                    if d.get("id") not in query["id"]["$in"]:
                        continue
                if "status" in query and d.get("status") != query["status"]:
                    continue
                if "seller_id" in query and isinstance(query["seller_id"], dict) and "$ne" in query["seller_id"]:
                    if d.get("seller_id") == query["seller_id"]["$ne"]:
                        continue
                row = {k: v for k, v in d.items() if proj.get(k) == 1} if proj else dict(d)
                res.append(row)
            return FakeCursor(res)

        async def update_one(self, *args, **kwargs):
            return None

    class FakeDB:
        def __init__(self, users, items):
            self.users = FakeCollection(users)
            self.listings = FakeCollection(items)
            self.closet_items = FakeCollection([])

    users = [
        {
            "id": "seller-match",
            "display_name": "Alex",
            "sex": "male",
            "units": {"length": "cm", "weight": "kg"},
            "body_measurements": {"height": 175, "weight": 70, "chest": 96, "waist": 81},
        },
        {
            "id": "seller-big",
            "display_name": "Pat",
            "sex": "male",
            "units": {"length": "cm", "weight": "kg"},
            "body_measurements": {"height": 195, "weight": 105, "chest": 122, "waist": 108},
        },
    ]
    buyer = {
        "id": "buyer-1",
        "sex": "male",
        "units": {"length": "cm", "weight": "kg"},
        "body_measurements": {"height": 174, "weight": 69, "chest": 95, "waist": 80, "shirt_size": "S"},
    }
    items = [
        {
            "id": "lst-match",
            "seller_id": "seller-match",
            "source": "Shared",
            "mode": "sell",
            "status": "active",
            "title": "CN M Shirt",
            "category": "Top",
            "size": "M",
            "gender": "men",
            "financial_metadata": {"list_price_cents": 2500, "currency": "USD"},
        },
        {
            "id": "lst-big",
            "seller_id": "seller-big",
            "source": "Shared",
            "mode": "sell",
            "status": "active",
            "title": "XXL Jacket",
            "category": "Top",
            "size": "XXL",
            "gender": "men",
            "financial_metadata": {"list_price_cents": 5000, "currency": "USD"},
        },
    ]

    fake_db = FakeDB(users, items)
    monkeypatch.setattr(listings_mod, "get_db", lambda: fake_db)

    async def _fake_find_one(col, query):
        return await col.find_one(query)

    async def _fake_find_many(col, query, sort=None, limit=50, skip=0):
        cur = col.find(query)
        out = []
        async for doc in cur:
            out.append(doc)
        return out[skip : skip + limit]

    async def _fake_count(col, query):
        return len(await _fake_find_many(col, query, limit=1000))

    monkeypatch.setattr(listings_mod.repos, "find_one", _fake_find_one)
    monkeypatch.setattr(listings_mod.repos, "find_many", _fake_find_many)
    monkeypatch.setattr(listings_mod.repos, "count", _fake_count)

    app = FastAPI()
    app.include_router(listings_mod.router, prefix="/api/v1")
    app.dependency_overrides[get_current_user_optional] = lambda: buyer

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        # 1. Detail view: privacy check + fit_match attached
        r_det = await ac.get("/api/v1/listings/lst-match")
        assert r_det.status_code == 200
        body = r_det.json()
        assert body["fit_match"]["method"] == "body_measurements"
        assert body["fit_match"]["status"] == "match"
        assert "body_measurements" not in body.get("seller_public", {})
        assert "units" not in body.get("seller_public", {})
        assert "sex" not in body.get("seller_public", {})
        raw_str = json.dumps(body)
        assert '"height": 175' not in raw_str
        assert '"weight": 70' not in raw_str
        assert '"chest": 96' not in raw_str
        assert '"waist": 81' not in raw_str

        # 2. Browse with fits_me=true filters out mismatched listing
        r_browse = await ac.get("/api/v1/listings?fits_me=true")
        assert r_browse.status_code == 200
        bdata = r_browse.json()
        assert bdata["total"] == 1
        assert [x["id"] for x in bdata["items"]] == ["lst-match"]

        # 3. Stream with fits_me=true emits accurate start.total and identical fit_match verdicts
        r_stream = await ac.get("/api/v1/listings/stream?fits_me=true")
        assert r_stream.status_code == 200
        events = [json.loads(ln) for ln in r_stream.text.strip().splitlines() if ln.strip()]
        assert events[0]["type"] == "start"
        assert events[0]["total"] == bdata["total"] == 1
        stream_items = [ev["data"] for ev in events if ev["type"] == "item"]
        assert [x["id"] for x in stream_items] == [x["id"] for x in bdata["items"]] == ["lst-match"]
        assert stream_items[0]["fit_match"] == bdata["items"][0]["fit_match"]
        assert events[-1]["type"] == "done"
        assert events[-1]["emitted"] == 1


def test_gender_and_hebrew_category_classification():
    assert normalize_gender("men's") == "men"
    assert normalize_gender("MALE") == "men"
    assert normalize_gender("female") == "women"
    assert normalize_gender("Women") == "women"
    assert normalize_gender("Unisex") == "unisex"
    assert normalize_gender("kids") == "kids"
    assert normalize_gender("unknown") is None

    assert infer_listing_gender({"title": "Vintage Men's Leather Jacket"}) == "men"
    assert infer_listing_gender({"title": "Elegant Floral Summer Dress for Women"}) == "women"
    assert infer_listing_gender({"tags": ["unisex", "cotton"]}) == "unisex"
    assert infer_listing_gender({"title": "Toddler Denim Overalls"}) == "kids"

    assert classify_category_group("חלק עליון") == "top"
    assert classify_category_group("מכנסיים") == "bottom"
    assert classify_category_group("נעליים") == "footwear"
    assert classify_category_group("שמלה") == "full_body"
    assert classify_category_group("עליונית") == "outer_layer"
    assert classify_category_group("כובע") == "accessory"


def test_compare_labels_option_a_strict_tolerance():
    # Exact / letter ranges / composite / one size
    assert compare_labels("M", "M") == {"match": True, "difference": "exact"}
    assert compare_labels("xl", "XL") == {"match": True, "difference": "exact"}
    assert compare_labels("XXL", "2XL") == {"match": True, "difference": "exact"}
    assert compare_labels("L", "M") == {"match": False, "difference": "too_large"}
    assert compare_labels("S", "XL") == {"match": False, "difference": "too_small"}
    assert compare_labels("M/L", "M", "top") == {"match": True, "difference": "exact"}
    assert compare_labels("M/L", "XS", "top") == {"match": False, "difference": "too_large"}
    assert compare_labels("M", "6 / M", "full_body") == {"match": True, "difference": "exact"}
    assert compare_labels("One Size", "M") == {"match": True, "difference": "one_size"}
    assert compare_labels("OS", "32") == {"match": True, "difference": "one_size"}

    # Footwear EU/US conversion (<= 0.5)
    assert compare_labels("EU 42", "US 9", "footwear") == {"match": True, "difference": "exact"}
    assert compare_labels("42", "9", "footwear") == {"match": True, "difference": "exact"}
    assert compare_labels("EU 44", "US 9", "footwear") == {"match": False, "difference": "too_large"}

    # Option A strict <= 0.5 tolerance for apparel numeric sizes
    assert compare_labels("32", "32", "bottom") == {"match": True, "difference": "exact"}
    assert compare_labels("34", "32", "bottom") == {"match": False, "difference": "too_large"}
    assert compare_labels("US 9", "US 8", "bottom") == {"match": False, "difference": "too_large"}
    assert compare_labels("EU 38", "EU 39", "bottom") == {"match": False, "difference": "too_small"}
    assert compare_labels("9.5", "10", "footwear") == {"match": True, "difference": "exact"}
    assert compare_labels("9", "10", "footwear") == {"match": False, "difference": "too_small"}

    # Missing inputs
    assert compare_labels("", "M") == {"match": None, "difference": "missing_listing"}
    assert compare_labels("M", "") == {"match": None, "difference": "missing_user"}


def test_enriched_label_fallback_verdict_fields():
    # Gender + size mismatch on fallback listing
    res_both = compute_listing_fit_match(
        {"id": "l1", "seller_id": "s1", "source": "Brand", "category": "Bottom", "gender": "men", "size": "36"},
        seller=None,
        buyer={"id": "b1", "sex": "female", "body_measurements": {"pants_size": "30"}},
    )
    assert res_both["method"] == "label_fallback"
    assert res_both["status"] == "mismatch"
    assert res_both["gender_match"] is False
    assert res_both["gender_reason"] == "men_on_women"
    assert res_both["listing_gender"] == "men"
    assert res_both["buyer_gender"] == "women"
    assert res_both["size_match"] is False
    assert res_both["size_difference"] == "too_large"
    assert res_both["buyer_size"] == "30"
    assert res_both["fits_me_eligible"] is False

    # Hebrew category + matching range label
    res_he = compute_listing_fit_match(
        {"id": "l2", "seller_id": "s1", "source": "Brand", "category": "חלק עליון", "gender": "men", "size": "M/L"},
        seller=None,
        buyer={"id": "b2", "sex": "male", "body_measurements": {"shirt_size": "M"}},
    )
    assert res_he["size_match"] is True
    assert res_he["size_difference"] == "exact"
    assert res_he["gender_match"] is True
    assert res_he["fits_me_eligible"] is True
