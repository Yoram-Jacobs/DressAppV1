"""Tests verifying fixes for Daily Outfit bugs:
1. Absence of bogus trekking calendar events on API failures or missing calendar scopes.
2. Wardrobe rotation and closet asset utilization prioritizing unworn/rarely-worn items.
"""
from datetime import datetime, timezone, timedelta
from unittest.mock import AsyncMock, MagicMock, patch
import pytest

from app.services.calendar_service import CalendarService, calendar_service
from app.services.stylist_scheduler_brain import (
    get_rotation_prioritized_closet,
    generate_scheduled_proposals,
    get_recent_wardrobe_history,
)


# ==========================================
# 1. Bug 1: No Unwanted Trekking Calendar Events
# ==========================================

@pytest.mark.anyio
async def test_calendar_service_returns_empty_when_scope_missing():
    """Users who sign in with Google only have identity scopes. They must not attempt calendar calls."""
    svc = CalendarService()
    svc.client_id = "test_client_id"
    svc.client_secret = "test_client_secret"
    user = {
        "id": "u_google_login",
        "google_calendar_tokens": {
            "access_token": "dummy_access",
            "refresh_token": "dummy_refresh",
            "scope": "openid email profile https://www.googleapis.com/auth/userinfo.profile",
        }
    }
    events = await svc.get_events_for_user(user)
    assert events == []


@pytest.mark.anyio
async def test_calendar_service_returns_empty_on_api_error_never_mock_trekking():
    """If Google Calendar API throws an error (e.g. 403 Forbidden, 401, network), return [] never mock Nepal trekking."""
    svc = CalendarService()
    svc.client_id = "test_client_id"
    svc.client_secret = "test_client_secret"
    user = {
        "id": "u_calendar_user",
        "google_calendar_tokens": {
            "access_token": "dummy_access",
            "refresh_token": "dummy_refresh",
            "scope": "openid email profile https://www.googleapis.com/auth/calendar.events.readonly",
        }
    }
    with patch.object(svc, "_build_service", side_effect=Exception("403 Forbidden: Insufficient scopes")):
        events = await svc.get_events_for_user(user)
        assert events == []
        # Ensure none of the mock trekking titles are present
        titles = [e.get("title", "") for e in events]
        assert not any("טרק" in t or "trekking" in t.lower() for t in titles)


# ==========================================
# 2. Bug 2: Wardrobe Rotation & Asset Utilization
# ==========================================

@pytest.mark.anyio
async def test_rotation_prioritizes_unworn_items_over_worn_items():
    """Unworn garments (wear_count=0) must be prioritized over repeatedly worn items."""
    user_id = "test_user_rot"
    items = [
        {
            "id": "top_worn_often",
            "title": "Frequent Black T-Shirt",
            "category": "top",
            "wear_count": 8,
            "last_worn_at": "2026-11-05",
            "tags": ["casual"],
        },
        {
            "id": "top_unworn",
            "title": "Fresh White Linen Shirt",
            "category": "top",
            "wear_count": 0,
            "last_worn_at": None,
            "tags": ["casual"],
        },
        {
            "id": "bottom_worn",
            "title": "Standard Jeans",
            "category": "bottom",
            "wear_count": 5,
            "last_worn_at": "2026-11-06",
            "tags": ["casual"],
        },
        {
            "id": "bottom_unworn",
            "title": "Crisp Chino Trousers",
            "category": "bottom",
            "wear_count": 0,
            "last_worn_at": None,
            "tags": ["casual"],
        },
        {
            "id": "shoes_1",
            "title": "Casual Sneakers",
            "category": "shoes",
            "wear_count": 0,
            "tags": ["casual"],
        },
    ]

    mock_db = MagicMock()
    # Mock cursor for find
    mock_cursor = MagicMock()
    async def async_iter():
        for it in items:
            yield dict(it)
    mock_cursor.__aiter__ = lambda self: async_iter()
    mock_db.closet_items.find.return_value = mock_cursor

    with patch("app.services.stylist_scheduler_brain.get_db", return_value=mock_db), \
         patch("app.services.stylist_scheduler_brain.get_recent_wardrobe_history", new_callable=AsyncMock, return_value=({}, [])):
        prioritized = await get_rotation_prioritized_closet(
            user_id=user_id,
            limit=10,
            style_dress_for="casual",
            target_date="2026-11-12",
        )

        top_ids = [it["id"] for it in prioritized if it["category"] == "top"]
        bottom_ids = [it["id"] for it in prioritized if it["category"] == "bottom"]

        # Unworn items must precede worn items
        assert top_ids.index("top_unworn") < top_ids.index("top_worn_often")
        assert bottom_ids.index("bottom_unworn") < bottom_ids.index("bottom_worn")


@pytest.mark.anyio
async def test_recently_suggested_items_receive_recency_penalty():
    """Items suggested in recent proposals (last_suggested_at) must receive recency penalty and be pushed back."""
    user_id = "test_user_recency"
    items = [
        {
            "id": "top_just_suggested",
            "title": "Recently Suggested Tee",
            "category": "top",
            "wear_count": 0,
            "last_suggested_at": "2026-11-11",  # yesterday relative to target 2026-11-12
            "tags": ["casual"],
        },
        {
            "id": "top_fresh",
            "title": "Completely Fresh Tee",
            "category": "top",
            "wear_count": 0,
            "last_suggested_at": None,
            "tags": ["casual"],
        },
        {
            "id": "shoes_1",
            "title": "Sneakers",
            "category": "shoes",
            "tags": ["casual"],
        },
    ]

    mock_db = MagicMock()
    mock_cursor = MagicMock()
    async def async_iter():
        for it in items:
            yield dict(it)
    mock_cursor.__aiter__ = lambda self: async_iter()
    mock_db.closet_items.find.return_value = mock_cursor

    with patch("app.services.stylist_scheduler_brain.get_db", return_value=mock_db), \
         patch("app.services.stylist_scheduler_brain.get_recent_wardrobe_history", new_callable=AsyncMock, return_value=({}, [])):
        prioritized = await get_rotation_prioritized_closet(
            user_id=user_id,
            limit=10,
            style_dress_for="casual",
            target_date="2026-11-12",
        )

        top_ids = [it["id"] for it in prioritized if it["category"] == "top"]
        assert top_ids.index("top_fresh") < top_ids.index("top_just_suggested")


@pytest.mark.anyio
async def test_generate_scheduled_proposals_passes_rotation_metadata_to_llm():
    """Verify that wear_count, last_worn, and rotation_priority are included in closet context for Gemini."""
    user = {
        "id": "u_rot_test",
        "preferred_language": "en",
        "scheduler_settings": {"enabled": True, "style_option": "casual"},
    }

    mock_service = MagicMock()
    mock_service.advise = AsyncMock(return_value={
        "reasoning_summary": "Rotated look prioritizing unworn items.",
        "outfit_recommendations": [{
            "name": "Relaxed Daily Casual",
            "why": "Curated using fresh unworn wardrobe pieces.",
            "items": [
                {"closet_item_id": "top_1", "role": "top", "title": "Linen Shirt"},
                {"closet_item_id": "bot_1", "role": "bottom", "title": "Chinos"},
                {"closet_item_id": "sh_1", "role": "shoes", "title": "Loafers"},
            ]
        }]
    })

    raw_closet = [
        {"id": "top_1", "title": "Linen Shirt", "category": "top", "wear_count": 0, "last_worn_at": None},
        {"id": "bot_1", "title": "Chinos", "category": "bottom", "wear_count": 1, "last_worn_at": "2026-10-01"},
        {"id": "sh_1", "title": "Loafers", "category": "shoes", "wear_count": 4, "last_worn_at": "2026-11-01"},
    ]

    with patch("app.services.stylist_scheduler_brain._get_scheduler_stylist_service", return_value=mock_service), \
         patch("app.services.stylist_scheduler_brain.get_recent_wardrobe_history", new_callable=AsyncMock, return_value=({}, [])), \
         patch("app.services.stylist_scheduler_brain.get_rotation_prioritized_closet", new_callable=AsyncMock, return_value=raw_closet), \
         patch("app.services.stylist_scheduler_brain.update_suggested_timestamps", new_callable=AsyncMock):

        await generate_scheduled_proposals(user, style_dress_for="casual", target_date="2026-11-12")

        call_kwargs = mock_service.advise.call_args.kwargs
        closet_summary = call_kwargs.get("closet_summary", [])
        assert len(closet_summary) == 3

        top_item = next(it for it in closet_summary if it["id"] == "top_1")
        assert top_item["wear_count"] == 0
        assert top_item["rotation_priority"] == "high (unworn)"

        prompt_text = call_kwargs.get("user_text", "")
        assert "STRICT WARDROBE ROTATION & DIVERSITY" in prompt_text
        assert "high (unworn)" in prompt_text


@pytest.mark.anyio
async def test_compact_closet_summary_and_prompt_preserve_rotation_signals():
    """Gemini prompt context must preserve wear_count, last_worn, and rotation_priority (never strip them)."""
    import json as _json
    from app.services.gemini_stylist import _compact_closet_summary, prepare_stylist_prompt

    items = [
        {"id": "unworn_1", "title": "Green Olive Shirt", "category": "Top", "wear_count": 0, "last_worn_at": None},
        {"id": "overworn_1", "title": "Black Staple Tee", "category": "Top", "wear_count": 14, "last_worn_at": "2026-10-01"},
    ]
    compact = _compact_closet_summary(items)
    by_id = {c["id"]: c for c in compact}
    assert by_id["unworn_1"]["wear_count"] == 0
    assert by_id["unworn_1"]["last_worn"] == "never"
    assert by_id["unworn_1"]["rotation_priority"] == "high (unworn)"
    assert by_id["overworn_1"]["wear_count"] == 14
    assert by_id["overworn_1"]["last_worn"] == "2026-10-01"
    assert by_id["overworn_1"]["rotation_priority"] == "low (frequently worn)"

    _, prompt_text = await prepare_stylist_prompt(
        user_text="Suggest a casual work look",
        closet_summary=items,
        user_profile={"preferred_language": "en", "sex": "male"},
    )
    ctx_json = prompt_text.split("CONTEXT:\n", 1)[1].split("\n\nReturn the JSON", 1)[0]
    payload = _json.loads(ctx_json)
    summary_by_id = {it["id"]: it for it in payload["closet_summary"]}
    assert summary_by_id["unworn_1"]["wear_count"] == 0
    assert summary_by_id["unworn_1"]["rotation_priority"] == "high (unworn)"
    assert summary_by_id["overworn_1"]["wear_count"] == 14
    assert summary_by_id["overworn_1"]["rotation_priority"] == "low (frequently worn)"


@pytest.mark.anyio
async def test_rotation_penalties_scale_past_ten_wears_and_stylist_summary_keeps_wear_fields():
    """Items worn 12 times must beat items worn 25 times (uncapped penalty), and StylingContext preserves wear fields."""
    from app.services.styling_context import (
        InMemoryCalendarAdapter,
        InMemoryClosetAdapter,
        InMemoryRotationAdapter,
        InMemoryWeatherAdapter,
        StylingContext,
        StylingContextPorts,
    )
    from app.services.stylist_scheduler_brain import compute_item_rotation_penalties

    item_0 = {"id": "t0", "wear_count": 0, "last_worn_at": None}
    item_12 = {"id": "t12", "wear_count": 12, "last_worn_at": "2026-09-01"}
    item_25 = {"id": "t25", "wear_count": 25, "last_worn_at": "2026-09-01"}
    p0 = compute_item_rotation_penalties(item_0, {}, "2026-12-15")
    p12 = compute_item_rotation_penalties(item_12, {}, "2026-12-15")
    p25 = compute_item_rotation_penalties(item_25, {}, "2026-12-15")
    assert p0 < p12 < p25

    mock_rows = [{
        "id": "c_1",
        "user_id": "u1",
        "title": "Work Polo",
        "category": "Top",
        "dress_code": "casual",
        "wear_count": 7,
        "last_worn_at": "2026-12-01",
        "last_suggested_at": "2026-12-10",
    }]
    ports = StylingContextPorts(
        closet=InMemoryClosetAdapter(mock_rows),
        rotation=InMemoryRotationAdapter(),
        weather=InMemoryWeatherAdapter(),
        calendar=InMemoryCalendarAdapter(),
    )
    ctx = await StylingContext.build({"id": "u1"}, include_weather=False, ports=ports)
    assert ctx.all_garments[0]["wear_count"] == 7
    assert ctx.all_garments[0]["last_worn_at"] == "2026-12-01"
    assert ctx.all_garments[0]["last_suggested_at"] == "2026-12-10"
    assert ctx.all_garments[0]["dress_code"] == "casual"


def test_repair_aesthetics_and_layer_picker_prefer_unworn_over_ten_wear_staples():
    """Aesthetic repair & complementary layer picker must choose unworn passing pieces ahead of 12-wear staples."""
    from app.services.outfit_aesthetics import repair_outfit_aesthetics
    from app.services.thermal_comfort import pick_complementary_layer, requires_thermal_layering

    hoodie_bad = {"id": "ow-tight", "role": "outerwear", "title": "Fitted Navy Blazer", "category": "Outerwear", "fit": "fitted", "color": "navy", "wear_count": 3}
    top_loose = {"id": "top-loose", "role": "top", "title": "Oversized Fleece Hoodie", "category": "Top", "fit": "oversized", "color": "grey", "wear_count": 0}
    shirt_worn12 = {"id": "top-12", "title": "Fitted White Oxford Shirt", "category": "Top", "fit": "fitted", "color": "white", "wear_count": 12, "last_worn_at": "2026-10-10"}
    shirt_unworn = {"id": "top-0", "title": "Fitted Cream Oxford Shirt", "category": "Top", "fit": "fitted", "color": "cream", "wear_count": 0, "last_worn_at": None}
    chinos = {"id": "bot-1", "role": "bottom", "title": "Khaki Chinos", "category": "Bottom", "fit": "fitted", "color": "khaki", "wear_count": 1}
    boots = {"id": "sh-1", "role": "shoes", "title": "Brown Loafers", "category": "Shoes", "color": "brown", "wear_count": 1}

    repaired, rep_eval = repair_outfit_aesthetics(
        [top_loose, hoodie_bad, chinos, boots],
        [top_loose, shirt_worn12, shirt_unworn, hoodie_bad, chinos, boots],
        user_profile={"sex": "male"},
        weather={"temp_c": 16, "condition": "Clear"},
        occasion="work",
    )
    assert rep_eval["is_aesthetic_pass"] is True
    assert any(it.get("id") == "top-0" for it in repaired)
    assert not any(it.get("id") == "top-12" for it in repaired)

    _, assess = requires_thermal_layering({"temp_c": 11.0, "condition": "Rain"}, month=1)
    worn_shell = {"id": "coat-12", "title": "Waterproof Shell Jacket", "category": "Outerwear", "fit": "regular", "wear_count": 12}
    unworn_shell = {"id": "coat-0", "title": "Raincoat Parka", "category": "Outerwear", "fit": "regular", "wear_count": 0}
    mid = {"id": "mid-1", "title": "Fleece Hoodie", "category": "Outerwear", "wear_count": 0}
    picked = pick_complementary_layer([mid], shirt_unworn, [worn_shell, unworn_shell], assess, is_rain=True)
    assert picked is not None and picked["id"] == "coat-0"


def test_synchronize_why_narrative_preserves_rich_description_on_hydration_and_partial_swap():
    """Rich multi-sentence outfit descriptions must NOT degrade to 'Curated outfit including ...'."""
    from app.services.stylist_qa_engine import synchronize_outfit_why_narrative
    from app.services.stylist_scheduler_brain import _ensure_complete_outfit

    rich_why = (
        "This layered utility look is suitable for a chilly workday commute and physical tasks. "
        "The dark brown long-sleeve tee sits smoothly under the roomy navy hoodie, while distressed "
        "denim and sturdy pull-on boots anchor the silhouette with rugged earth tones."
    )
    valid_items = [
        {"closet_item_id": "t1", "role": "top", "name": "Dark Brown Long-Sleeve Graphic T-Shirt"},
        {"closet_item_id": "o1", "role": "outerwear", "name": "Dark Navy Oversized Hoodie"},
        {"closet_item_id": "b1", "role": "bottom", "name": "Blue Distressed Denim Jeans"},
        {"closet_item_id": "s1", "role": "shoes", "name": "Sturdy Black Leather Australian Pull-On Boots"},
        {"closet_item_id": "h1", "role": "accessory", "name": "Multicolor Patterned Pom Pom Beanie"},
    ]

    # 1. Pure additive hydration (beanie added): rich narrative must stay intact (not false-positive on "suitable" or "tee")
    rec = {"why": rich_why}
    synchronize_outfit_why_narrative(
        rec,
        valid_items,
        [],
        "casual work",
        lang="en",
        removed_items=[],
        added_items=[valid_items[-1]],
    )
    assert not rec["why"].startswith("Curated outfit including")
    assert "suitable for a chilly workday commute" in rec["why"]
    assert "rugged earth tones" in rec["why"]
    assert "Multicolor Patterned Pom Pom Beanie" in rec["why"]

    # 2. Partial swap (baseball cap replaced by beanie): replaced in-place or stale sentence dropped; rich rationale stays
    rec_swap = {
        "why": (
            "Built for brisk winter mornings, including a dark brown long-sleeve tee layered cleanly under the navy hoodie. "
            "A Black Baseball Cap tops off the street vibe. "
            "Distressed jeans and sturdy leather boots keep the look practical all day."
        )
    }
    synchronize_outfit_why_narrative(
        rec_swap,
        valid_items,
        ["Replaced inappropriate/unwarm outerwear or top"],
        "casual work",
        lang="en",
        removed_items=[{"closet_item_id": "cap1", "role": "accessory", "name": "Black Baseball Cap"}],
        added_items=[valid_items[-1]],
        weather={"temp_c": 12.0, "condition": "Rain", "description": "Light Rain"},
    )
    assert "Black Baseball Cap" not in rec_swap["why"]
    assert "Built for brisk winter mornings" in rec_swap["why"]
    assert "practical all day" in rec_swap["why"]
    assert "Multicolor Patterned Pom Pom Beanie" in rec_swap["why"]

    # 3. Bare listing template ("Curated outfit, including ...") MUST be replaced by a genuine weather/style rationale
    rec_bare = {
        "why": "Curated outfit, including Dark Brown Long-Sleeve Graphic T-Shirt, Dark Navy Oversized Hoodie, and Multicolor Patterned Pom Pom Beanie."
    }
    synchronize_outfit_why_narrative(
        rec_bare,
        valid_items,
        ["Replaced inappropriate/unwarm outerwear or top"],
        "עבודה, Casual, קז׳ואל",
        lang="en",
        weather={"temp_c": 13.0, "morning_temp_c": 9.0, "condition": "Rain", "description": "Light Rain"},
        location="Be'er-Sheva, Israel",
        occupation="electrician",
        filter_tags=["עבודה", "Casual"],
    )
    assert not rec_bare["why"].startswith("Curated outfit")
    assert "including" not in rec_bare["why"].lower()
    assert "13°C" in rec_bare["why"]
    assert "rainy" in rec_bare["why"].lower() or "rain" in rec_bare["why"].lower()
    assert "Be'er-Sheva" in rec_bare["why"]

    # 4. End-to-end _ensure_complete_outfit hydrating a winter beanie preserves rich proposal `why`
    raw_closet = [
        {"id": "t1", "title": "Dark Brown Long-Sleeve Graphic T-Shirt", "category": "Top", "sub_category": "T-Shirt", "season": ["winter", "all"]},
        {"id": "o1", "title": "Dark Navy Oversized Hoodie", "category": "Outerwear", "sub_category": "Hoodie", "season": ["winter"]},
        {"id": "b1", "title": "Blue Distressed Denim Jeans", "category": "Bottom", "sub_category": "Jeans", "season": ["winter", "all"]},
        {"id": "s1", "title": "Sturdy Black Leather Australian Pull-On Boots", "category": "Shoes", "sub_category": "Boots", "season": ["winter", "all"]},
        {"id": "h1", "title": "Multicolor Patterned Pom Pom Beanie", "category": "Accessories", "sub_category": "Beanie", "season": ["winter"]},
    ]
    prop = {
        "title": "Casual Utility Workday Layer",
        "why": rich_why,
        "items": [
            {"closet_item_id": "t1", "role": "top", "name": "Dark Brown Long-Sleeve Graphic T-Shirt"},
            {"closet_item_id": "o1", "role": "outerwear", "name": "Dark Navy Oversized Hoodie"},
            {"closet_item_id": "b1", "role": "bottom", "name": "Blue Distressed Denim Jeans"},
            {"closet_item_id": "s1", "role": "shoes", "name": "Sturdy Black Leather Australian Pull-On Boots"},
        ],
    }
    _ensure_complete_outfit(
        prop,
        raw_closet,
        weather={"temp_c": 10.0, "condition": "Cloudy"},
        style_dress_for="casual",
        lang="en",
        month=12,
    )
    assert any(it.get("closet_item_id") == "h1" for it in prop["items"])
    assert not prop["why"].startswith("Curated outfit")
    assert "suitable for a chilly workday commute" in prop["why"]
    assert "Multicolor Patterned Pom Pom Beanie" in prop["why"]


def test_rainy_day_prioritizes_explicit_raincoat_over_hoodies_and_generic_jackets():
    """On a rainy day, explicit rainwear must survive closet quotas and beat unworn generic jackets."""
    import asyncio
    from unittest.mock import patch
    from app.services.stylist_scheduler_brain import _ensure_complete_outfit, get_rotation_prioritized_closet
    from app.services.thermal_comfort import is_explicit_rainwear, rainwear_priority_tier
    from app.services.weather_service import _extract_tomorrow_forecast

    raincoat = {
        "id": "rain-1",
        "title": "מעיל גשם שחור עם פסים זוהרים",
        "category": "Outerwear",
        "sub_category": "ז׳קטים",
        "dress_code": "casual",
        "tags": ["קז'ואל", "עבודה"],
        "season": ["spring", "fall", "winter"],
        "fit": "regular",
        "wear_count": 8,
        "last_worn_at": "2026-12-16",
    }
    tactical_jacket = {
        "id": "tac-1",
        "title": "ARCHON.TX Winter Thermal Tactical Jacket",
        "category": "Outerwear",
        "sub_category": "Jacket",
        "dress_code": "casual",
        "tags": ["gray", "outerwear"],
        "season": ["fall", "winter"],
        "fit": "regular",
        "wear_count": 0,
    }
    hoodies = [
        {
            "id": f"hoodie-{i}",
            "title": f"Casual Work Hoodie {i}",
            "category": "Outerwear",
            "sub_category": "Hoodie",
            "dress_code": "casual",
            "tags": ["קז'ואל", "עבודה"],
            "season": ["winter"],
            "wear_count": 0,
        }
        for i in range(14)
    ]
    base_items = [
        {"id": "top-1", "title": "Charcoal Long-Sleeve Tee", "category": "Top", "sub_category": "T-Shirt", "dress_code": "casual", "tags": ["עבודה"], "season": ["winter"]},
        {"id": "bot-1", "title": "Black Cargo Pants", "category": "Bottom", "sub_category": "Pants", "dress_code": "casual", "tags": ["עבודה"], "season": ["winter"]},
        {"id": "sh-1", "title": "Leather Work Boots", "category": "Footwear", "sub_category": "Boots", "dress_code": "casual", "tags": ["עבודה"], "season": ["winter"]},
    ]
    all_closet = [*base_items, tactical_jacket, raincoat, *hoodies]

    assert is_explicit_rainwear(raincoat) is True
    assert is_explicit_rainwear(tactical_jacket) is False
    assert rainwear_priority_tier(raincoat) < rainwear_priority_tier(tactical_jacket)

    # 1. Explicit raincoat survives get_rotation_prioritized_closet(limit=50) despite 14 unworn hoodies and yesterday's wear
    class _FakeCursor:
        def __init__(self, docs):
            self._docs = docs
        def __aiter__(self):
            self._idx = 0
            return self
        async def __anext__(self):
            if self._idx >= len(self._docs):
                raise StopAsyncIteration
            d = self._docs[self._idx]
            self._idx += 1
            return dict(d)

    class _FakeDB:
        def __init__(self, docs):
            self.closet_items = type("Col", (), {"find": lambda _self, *_a, **_kw: _FakeCursor(docs)})()

    with patch("app.services.stylist_scheduler_brain.get_db", return_value=_FakeDB(all_closet)):
        prioritized = asyncio.run(get_rotation_prioritized_closet(
            "u1",
            limit=50,
            style_dress_for="עבודה, קז'ואל",
            weather={"temp_c": 12.5, "condition": "Rain", "description": "Light Rain"},
            filter_tags=["עבודה", "קז'ואל"],
            is_tags_filter=True,
            recent_item_weights={"rain-1": 1},
            target_date="2026-12-17",
        ))
    prioritized_ids = {it["id"] for it in prioritized}
    assert "rain-1" in prioritized_ids

    # 2. _ensure_complete_outfit picks the explicit raincoat (rain-1) over unworn generic jacket (tac-1)
    prop = {
        "title": "Rainy Workday Layer",
        "why": "Built for chilly rainy commutes and hands-on fieldwork while keeping uniform casual dress code.",
        "items": [
            {"closet_item_id": "top-1", "role": "top", "name": "Charcoal Long-Sleeve Tee"},
            {"closet_item_id": "hoodie-0", "role": "outerwear", "name": "Casual Work Hoodie 0"},
            {"closet_item_id": "bot-1", "role": "bottom", "name": "Black Cargo Pants"},
            {"closet_item_id": "sh-1", "role": "shoes", "name": "Leather Work Boots"},
        ],
    }
    _ensure_complete_outfit(
        prop,
        [*base_items, hoodies[0], tactical_jacket, raincoat],
        weather={"temp_c": 12.5, "condition": "Rain", "description": "Light Rain"},
        style_dress_for="עבודה, קז'ואל",
        user_description="לא לשלב פריטים בעלי קוד לבוש שונה.",
        lang="en",
        month=12,
    )
    ow_ids = [it.get("closet_item_id") for it in prop["items"] if it.get("role") == "outerwear"]
    assert "rain-1" in ow_ids
    assert "tac-1" not in ow_ids

    # 3. _extract_tomorrow_forecast surfaces rain even when midday 13:00 is Scattered Clouds
    from datetime import datetime, timedelta, timezone as _tz
    tom_date = (datetime.now(_tz.utc) + timedelta(days=1)).strftime("%Y-%m-%d")
    fc_entries = [
        {"dt_txt": f"{tom_date} 09:00:00", "main": {"temp": 10.5}, "weather": [{"main": "Rain", "description": "light rain", "icon": "10d"}], "pop": 0.65},
        {"dt_txt": f"{tom_date} 12:00:00", "main": {"temp": 14.0}, "weather": [{"main": "Clouds", "description": "scattered clouds", "icon": "03d"}], "pop": 0.1},
    ]
    tom = _extract_tomorrow_forecast(fc_entries, tz_offset_sec=0)
    assert tom is not None
    assert tom["condition"] == "Rain"
    assert tom["has_rain"] is True


def test_patch_daily_proposal_updates_items_in_place_preserving_rationale_and_evaluating_warnings():
    """PATCH /stylist/daily-proposal/{id} swaps 1-2 items in place, allows manual choices with warnings, and preserves rich rationale."""
    import asyncio
    from unittest.mock import AsyncMock, patch
    import mongomock
    from app.api.v1.daily_proposals import ProposalUpdateIn, ProposalUpdateItemIn, update_daily_proposal

    mongo_client = mongomock.MongoClient()
    sync_db = mongo_client["dressapp_test"]

    class _AsyncCursor:
        def __init__(self, docs):
            self._docs = docs
        def __aiter__(self):
            self._i = 0
            return self
        async def __anext__(self):
            if self._i >= len(self._docs):
                raise StopAsyncIteration
            d = self._docs[self._i]
            self._i += 1
            return d

    class _AsyncCol:
        def __init__(self, col):
            self._col = col
        async def find_one(self, query, projection=None, **_kwargs):
            return self._col.find_one(query, projection)
        def find(self, query, projection=None, **_kwargs):
            return _AsyncCursor(list(self._col.find(query, projection)))
        async def find_one_and_update(self, query, update, return_document=True, projection=None):
            from pymongo import ReturnDocument
            return self._col.find_one_and_update(
                query,
                update,
                return_document=ReturnDocument.AFTER if return_document else ReturnDocument.BEFORE,
                projection=projection,
            )
        async def update_many(self, query, update):
            return self._col.update_many(query, update)

    class _AsyncDB:
        def __init__(self, db):
            self.daily_proposals = _AsyncCol(db.daily_proposals)
            self.closet_items = _AsyncCol(db.closet_items)

    user = {
        "id": "u_patch_1",
        "sex": "male",
        "preferred_language": "en",
        "scheduler_settings": {"style_dress_for": "casual", "respect_occupation": True},
        "occupation": "electrician",
    }
    closet_docs = [
        {"id": "top-1", "user_id": "u_patch_1", "title": "Dark Brown Long-Sleeve T-Shirt", "category": "Top", "dress_code": "casual", "season": ["winter"]},
        {"id": "ow-1", "user_id": "u_patch_1", "title": "Navy Oversized Hoodie", "category": "Outerwear", "sub_category": "Hoodie", "dress_code": "casual", "season": ["winter"]},
        {"id": "bot-1", "user_id": "u_patch_1", "title": "Blue Distressed Denim Jeans", "category": "Bottom", "dress_code": "casual", "season": ["winter"]},
        {"id": "sh-1", "user_id": "u_patch_1", "title": "Sturdy Black Leather Boots", "category": "Footwear", "dress_code": "casual", "season": ["winter"]},
        {"id": "hat-old", "user_id": "u_patch_1", "title": "Multicolor Patterned Pom Pom Beanie", "category": "Accessories", "dress_code": "casual", "season": ["winter"]},
        {"id": "hat-new", "user_id": "u_patch_1", "title": "Black Ribbed Cuffed Beanie", "category": "Accessories", "dress_code": "casual", "season": ["winter"]},
    ]
    sync_db.closet_items.insert_many(closet_docs)
    sync_db.daily_proposals.insert_one({
        "id": "prop_patch_1",
        "user_id": "u_patch_1",
        "date": "2026-12-18",
        "language": "en",
        "title": "Casual Utility Workday Layer",
        "description": (
            "Designed for cold 10°C mornings and electrician fieldwork. "
            "The Multicolor Patterned Pom Pom Beanie adds extra insulation while sturdy boots protect your feet."
        ),
        "weather_summary": "Scattered Clouds",
        "temperature": 11,
        "items": [
            {"id": "top-1", "closet_item_id": "top-1", "role": "top", "name": "Dark Brown Long-Sleeve T-Shirt"},
            {"id": "ow-1", "closet_item_id": "ow-1", "role": "outerwear", "name": "Navy Oversized Hoodie"},
            {"id": "bot-1", "closet_item_id": "bot-1", "role": "bottom", "name": "Blue Distressed Denim Jeans"},
            {"id": "sh-1", "closet_item_id": "sh-1", "role": "shoes", "name": "Sturdy Black Leather Boots"},
            {"id": "hat-old", "closet_item_id": "hat-old", "role": "accessory", "name": "Multicolor Patterned Pom Pom Beanie"},
        ],
    })

    async_db = _AsyncDB(sync_db)
    body = ProposalUpdateIn(
        items=[
            ProposalUpdateItemIn(closet_item_id="top-1", role="top"),
            ProposalUpdateItemIn(closet_item_id="ow-1", role="outerwear"),
            ProposalUpdateItemIn(closet_item_id="bot-1", role="bottom"),
            ProposalUpdateItemIn(closet_item_id="sh-1", role="shoes"),
            ProposalUpdateItemIn(closet_item_id="hat-new", role="accessory"),
        ]
    )

    with patch("app.api.v1.daily_proposals.get_db", return_value=async_db), \
         patch("app.api.v1.daily_proposals.resolve_user_target_weather", new_callable=AsyncMock, return_value={"temp_c": 11, "condition": "Clouds", "description": "Scattered Clouds"}), \
         patch("app.api.v1.daily_proposals.broadcast_sync_event", new_callable=AsyncMock):
        updated = asyncio.run(update_daily_proposal("prop_patch_1", body, user=user))

    assert updated["id"] == "prop_patch_1"
    updated_ids = [it["closet_item_id"] for it in updated["items"]]
    assert "hat-new" in updated_ids
    assert "hat-old" not in updated_ids
    assert "top-1" in updated_ids and "ow-1" in updated_ids and "bot-1" in updated_ids and "sh-1" in updated_ids
    assert "Black Ribbed Cuffed Beanie" in updated["description"]
    assert "Multicolor Patterned Pom Pom Beanie" not in updated["description"]
    assert "electrician fieldwork" in updated["description"]
    assert "aesthetic_evaluation" in updated and isinstance(updated["harmony_score"], int)


def test_maybe_upgrade_bare_hebrew_proposal_description_with_comma():
    """Legacy Hebrew bare-list descriptions like 'מראה מותאם אישית, הכולל ...' must be upgraded to rich multi-aspect rationale."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock
    from app.api.v1.daily_proposals import _maybe_upgrade_bare_proposal_description

    fake_col = MagicMock()
    fake_col.update_one = AsyncMock()
    fake_db = MagicMock()
    fake_db.daily_proposals = fake_col

    doc = {
        "id": "prop_he_bare",
        "title": "סמארט קז'ואל שחור לבן פעיל",
        "occasion": "casual",
        "description": "מראה מותאם אישית, הכולל חולצת טי קצרה לבנה בסיסית, Studded Moto Jacket, ג'ינס אינדיגו כהה.",
        "weather_summary": "Scattered Clouds",
        "temperature": 14,
        "items": [
            {"id": "t1", "closet_item_id": "t1", "role": "top", "name": "חולצת טי קצרה לבנה בסיסית"},
            {"id": "o1", "closet_item_id": "o1", "role": "outerwear", "name": "Studded Moto Jacket"},
            {"id": "b1", "closet_item_id": "b1", "role": "bottom", "name": "ג'ינס אינדיגו כהה"},
        ],
    }
    user = {
        "id": "u_he",
        "preferred_language": "he",
        "home_location": {"city": "Beersheba"},
        "scheduler_settings": {"style_dress_for": "casual"},
    }

    upgraded = asyncio.run(_maybe_upgrade_bare_proposal_description(fake_db, doc, user))
    assert not upgraded["description"].startswith("מראה מותאם אישית, הכולל")
    assert "מראה מותאם אישית הכולל" not in upgraded["description"]
    fake_col.update_one.assert_awaited_once()


def test_save_outfit_in_accepts_optional_weather_occasion_and_evaluation():
    """SaveOutfitIn must accept optional weather, occasion, and aesthetic_evaluation and default them to None."""
    from app.api.v1.outfits import GarmentItemIn, SaveOutfitIn

    bare = SaveOutfitIn(
        name="Minimal Look",
        garments=[GarmentItemIn(closet_item_id="i1", role="top", title="White Shirt")],
    )
    assert bare.weather is None
    assert bare.occasion is None
    assert bare.aesthetic_evaluation is None

    enriched = SaveOutfitIn(
        name="My First AI Look",
        prompt="onboarding_starter_capsule",
        garments=[GarmentItemIn(closet_item_id="i1", role="top", title="White Shirt")],
        weather={"temp_c": 14, "condition": "Clear", "city": "Tel Aviv"},
        occasion="daily",
        aesthetic_evaluation={"harmony_score": 94, "is_aesthetic_pass": True, "issues": []},
    )
    assert enriched.weather == {"temp_c": 14, "condition": "Clear", "city": "Tel Aviv"}
    assert enriched.occasion == "daily"
    assert enriched.aesthetic_evaluation["harmony_score"] == 94


def test_synchronize_why_narrative_rebuilds_carefully_styled_template_on_swap():
    """Swapping a mid-layer hoodie must rebuild 'A carefully styled combination featuring ...' without stale items."""
    from app.services.stylist_qa_engine import synchronize_outfit_why_narrative

    rec = {
        "why": (
            "A carefully styled combination featuring קפוצ'ון עם רוכסן אפור, Brown Satin Bomber Jacket, "
            "ג'ינס כחול קלאסי בגזרה ישרה, סניקרס נמוכות בלבן וכחול נייבי, חולצת טריקו לבנה קלאסית מכותנה עם צווארון עגול. "
            "Perfect for a coordinated and comfortable look."
        )
    }
    valid_items = [
        {"closet_item_id": "mid-purple", "role": "outerwear", "title": "קפוצ'ון סגול"},
        {"closet_item_id": "shell-brown", "role": "outerwear", "title": "Brown Satin Bomber Jacket"},
        {"closet_item_id": "bot-1", "role": "bottom", "title": "ג'ינס כחול קלאסי בגזרה ישרה"},
        {"closet_item_id": "shoe-1", "role": "shoes", "title": "סניקרס נמוכות בלבן וכחול נייבי"},
        {"closet_item_id": "top-1", "role": "top", "title": "חולצת טריקו לבנה קלאסית מכותנה עם צווארון עגול"},
    ]
    synchronize_outfit_why_narrative(
        rec,
        valid_items,
        ["User replaced items in Outfit Planner"],
        "casual",
        lang="en",
        removed_items=[{"closet_item_id": "mid-gray", "role": "mid_layer", "title": "קפוצ'ון עם רוכסן אפור"}],
        added_items=[valid_items[0]],
    )
    assert "קפוצ'ון עם רוכסן אפור" not in rec["why"]
    assert "קפוצ'ון סגול" in rec["why"]
    assert "Brown Satin Bomber Jacket" in rec["why"]
    assert rec["why"].startswith("A carefully styled combination featuring ")


def test_update_saved_outfit_reconciles_stale_caption_on_garment_swap(monkeypatch):
    """PATCH /outfits/{id} must reassess the caption when garments change even if caller sends the old description."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    import app.api.v1.outfits as outfits_mod
    from app.api.v1.outfits import GarmentItemIn, UpdateOutfitIn, update_saved_outfit

    old_desc = (
        "A carefully styled combination featuring קפוצ'ון עם רוכסן אפור, Brown Satin Bomber Jacket. "
        "Perfect for a coordinated and comfortable look."
    )
    existing_doc = {
        "id": "out-1",
        "user_id": "u-1",
        "name": "Classic Daily Hangout",
        "description": old_desc,
        "occasion": "casual",
        "garments": [
            {"closet_item_id": "mid-gray", "id": "mid-gray", "role": "mid_layer", "title": "קפוצ'ון עם רוכסן אפור"},
            {"closet_item_id": "shell-brown", "id": "shell-brown", "role": "outerwear", "title": "Brown Satin Bomber Jacket"},
        ],
    }
    closet_map = {
        "mid-gray": {"id": "mid-gray", "title": "קפוצ'ון עם רוכסן אפור", "category": "Mid Layer", "sub_category": "hoodie"},
        "mid-purple": {"id": "mid-purple", "title": "קפוצ'ון סגול", "category": "Mid Layer", "sub_category": "hoodie"},
        "shell-brown": {"id": "shell-brown", "title": "Brown Satin Bomber Jacket", "category": "Outerwear", "sub_category": "bomber"},
    }
    captured_set: dict = {}

    async def fake_find_one_outfit(query, *_args, **_kwargs):
        return {**existing_doc, **captured_set}

    async def fake_update_one(_query, update_doc):
        captured_set.update(update_doc.get("$set") or {})

    async def fake_find_one_closet(query, *_args, **_kwargs):
        return closet_map.get(query.get("id"))

    fake_cursor = MagicMock()
    fake_cursor.to_list = AsyncMock(return_value=list(closet_map.values()))

    fake_db = MagicMock()
    fake_db.outfits.find_one = AsyncMock(side_effect=fake_find_one_outfit)
    fake_db.outfits.update_one = AsyncMock(side_effect=fake_update_one)
    fake_db.closet_items.find_one = AsyncMock(side_effect=fake_find_one_closet)
    fake_db.closet_items.find = MagicMock(return_value=fake_cursor)

    monkeypatch.setattr(outfits_mod, "get_db", lambda: fake_db)
    monkeypatch.setattr("app.services.sync_service.broadcast_sync_event", AsyncMock())

    payload = UpdateOutfitIn(
        name="Classic Daily Hangout",
        description=old_desc,
        garments=[
            GarmentItemIn(closet_item_id="mid-purple", role="outerwear", title="קפוצ'ון סגול"),
            GarmentItemIn(closet_item_id="shell-brown", role="outerwear", title="Brown Satin Bomber Jacket"),
        ],
    )
    res = asyncio.run(update_saved_outfit("out-1", payload, user={"id": "u-1", "preferred_language": "en"}))
    assert "קפוצ'ון עם רוכסן אפור" not in res["description"]
    assert "קפוצ'ון סגול" in res["description"]
    assert "Brown Satin Bomber Jacket" in res["description"]


def test_short_sleeve_polo_not_flagged_as_winter_shorts_and_hebrew_verb_agreement():
    """All-season 'short sleeve' polo must never trigger Out-of-Season Garment shorts check."""
    from app.services.outfit_aesthetics import evaluate_outfit_aesthetics
    from app.services.stylist_qa_engine import _format_added_pieces_sentence

    items = [
        {
            "id": "polo-1",
            "closet_item_id": "polo-1",
            "role": "top",
            "title": "Dark Grey Contrast Collar Polo",
            "category": "Top",
            "sub_category": "Shirt",
            "dress_code": "smart-casual",
            "season": ["all"],
            "tags": ["polo", "short sleeve", "collared", "dark grey"],
        },
        {
            "id": "blazer-1",
            "closet_item_id": "blazer-1",
            "role": "outerwear",
            "title": "Black Single-Breasted Tailored Blazer",
            "category": "Outerwear",
            "sub_category": "Blazer",
            "dress_code": "smart-casual",
            "season": ["all"],
            "color": "black",
        },
        {
            "id": "chino-1",
            "closet_item_id": "chino-1",
            "role": "bottom",
            "title": "Burgundy Chino Pants",
            "category": "Bottom",
            "sub_category": "Chinos",
            "dress_code": "smart-casual",
            "season": ["all"],
            "color": "burgundy",
        },
        {
            "id": "boot-1",
            "closet_item_id": "boot-1",
            "role": "shoes",
            "title": "Rich Brown Leather Chelsea Boots",
            "category": "Shoes",
            "sub_category": "Boots",
            "dress_code": "smart-casual",
            "season": ["all"],
            "color": "brown",
        },
    ]
    ev = evaluate_outfit_aesthetics(
        items,
        weather={"temp_c": 16, "morning_temp_c": 10, "condition": "Clear"},
        occasion="smart-casual",
    )
    assert not any(
        iss.get("rule_id") == "rule_weather_seasonal_compliance"
        and "polo-1" in (iss.get("affected_item_ids") or [])
        for iss in ev.get("issues", [])
    )

    # Actual shorts MUST still be flagged in cold weather
    shorts_items = [
        *items[:2],
        {
            "id": "shorts-1",
            "closet_item_id": "shorts-1",
            "role": "bottom",
            "title": "Beige Chino Shorts",
            "category": "Bottom",
            "sub_category": "Shorts",
            "dress_code": "smart-casual",
            "season": ["all"],
        },
        items[3],
    ]
    ev_shorts = evaluate_outfit_aesthetics(
        shorts_items,
        weather={"temp_c": 16, "morning_temp_c": 10, "condition": "Clear"},
        occasion="smart-casual",
    )
    assert any(iss.get("code") == "weather_thermal_mismatch" for iss in ev_shorts.get("issues", []))

    # Masculine Hebrew noun 'פריט משלים' takes 'נוסף', feminine 'שכבת בסיס' takes 'נוספה'
    he_blazer = _format_added_pieces_sentence([items[1]], lang="he")
    assert "נוסף פריט משלים" in he_blazer
    assert "נוספה פריט" not in he_blazer
    he_top = _format_added_pieces_sentence([items[0]], lang="he")
    assert "נוספה שכבת בסיס" in he_top
