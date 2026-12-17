"""Pure in-memory seam tests for StylingContext (ADR-0003)."""
from __future__ import annotations

from typing import Any
from unittest.mock import patch

import pytest

from app.services.styling_context import (
    InMemoryCalendarAdapter,
    InMemoryClosetAdapter,
    InMemoryRotationAdapter,
    InMemoryWeatherAdapter,
    StylingContext,
    StylingContextPorts,
    format_weather_summary,
    hydrate_wardrobe_sets,
    resolve_user_location,
)


def _sample_wardrobe() -> list[dict[str, Any]]:
    return [
        {
            "id": "top-clean-1",
            "user_id": "u-1",
            "title": "Oxford Cotton Shirt",
            "name": "Oxford Cotton Shirt",
            "category": "Top",
            "color": "white",
            "colors": ["white"],
            "fit": "tailored",
            "cut": "classic",
            "silhouette": "structured",
            "sleeve_length": "long",
            "fabric_materials": ["cotton"],
            "toe_style": None,
            "wear_count": 3,
            "cultural_tags": ["modest_friendly"],
            "custom_tags": ["work_staple"],
            "last_worn_at": "2026-12-01",
            "last_suggested_at": "2026-12-10",
            "dress_code": "smart_casual",
            "gender": "unisex",
            "clean_image_url": "/uploads/top1.png",
            "raw_image_url": "data:image/png;base64,HUGE_RAW_PAYLOAD",
            "original_image_base64": "HUGE_ORIGINAL_B64",
        },
        {
            "id": "bot-1",
            "user_id": "u-1",
            "title": "Navy Chino Trousers",
            "category": "Bottom",
            "color": "navy",
            "dress_code": "smart_casual",
            "wear_count": 1,
            "gender": "men",
        },
        {
            "id": "shoe-1",
            "user_id": "u-1",
            "title": "Brown Leather Loafers",
            "category": "Shoes",
            "color": "brown",
            "toe_style": "closed",
            "dress_code": "smart_casual",
            "wear_count": 0,
            "gender": "unisex",
        },
        {
            "id": "women-crop",
            "user_id": "u-1",
            "title": "Cropped Halter Top",
            "category": "Top",
            "color": "pink",
            "dress_code": "party",
            "gender": "women",
            "tags": ["revealing"],
            "wear_count": 0,
        },
        # Multi-category set: host is Top, member is Bottom -> expands with is_set=True
        {
            "id": "set-host",
            "user_id": "u-1",
            "title": "Linen Suit Jacket",
            "category": "Outerwear",
            "color": "beige",
            "group_id": "grp-suit",
            "group_role": "host",
            "gender": "unisex",
        },
        {
            "id": "set-pants",
            "user_id": "u-1",
            "title": "Linen Suit Pants",
            "category": "Bottom",
            "color": "beige",
            "group_id": "grp-suit",
            "group_role": "member",
            "gender": "unisex",
        },
        # Same-category multi-angle group: host is Top, member is Top -> member stays hidden
        {
            "id": "angle-host",
            "user_id": "u-1",
            "title": "Striped Knit Sweater",
            "category": "Top",
            "color": "blue",
            "group_id": "grp-angles",
            "group_role": "host",
            "gender": "unisex",
        },
        {
            "id": "angle-back",
            "user_id": "u-1",
            "title": "Striped Knit Sweater (Back)",
            "category": "Top",
            "color": "blue",
            "group_id": "grp-angles",
            "group_role": "member",
            "gender": "unisex",
        },
        # Explicit duplicate must always be excluded
        {
            "id": "dup-1",
            "user_id": "u-1",
            "title": "Duplicate Shirt",
            "category": "Top",
            "is_duplicate": True,
        },
    ]


@pytest.mark.anyio
async def test_canonical_projection_preserves_metadata_and_strips_raw_blobs() -> None:
    closet_adapter = InMemoryClosetAdapter(_sample_wardrobe())
    ports = StylingContextPorts(
        closet=closet_adapter,
        rotation=InMemoryRotationAdapter(),
        weather=InMemoryWeatherAdapter({"temp_c": 22, "condition": "Clear", "city": "Tel Aviv"}),
        calendar=InMemoryCalendarAdapter(),
    )
    user = {"id": "u-1", "gender": "men", "preferred_language": "en"}

    ctx = await StylingContext.build(user, ports=ports)

    by_id = {item["id"]: item for item in ctx.all_garments}
    top = by_id["top-clean-1"]
    assert top["colors"] == ["white"]
    assert top["fit"] == "tailored"
    assert top["cut"] == "classic"
    assert top["silhouette"] == "structured"
    assert top["sleeve_length"] == "long"
    assert top["fabric_materials"] == ["cotton"]
    assert top["toe_style"] is None
    assert top["wear_count"] == 3
    assert top["cultural_tags"] == ["modest_friendly"]
    assert top["custom_tags"] == ["work_staple"]
    assert top["last_worn_at"] == "2026-12-01"
    assert top["last_suggested_at"] == "2026-12-10"
    assert top["dress_code"] == "smart_casual"
    assert "raw_image_url" not in top
    assert "original_image_base64" not in top
    assert "dup-1" not in by_id


def test_hydrate_wardrobe_sets_expands_sets_only_for_multi_category_groups() -> None:
    hosts = [
        {"id": "h1", "title": "Jacket", "category": "Outerwear", "group_id": "g-set"},
        {"id": "h2", "title": "Tee Front", "category": "Top", "group_id": "g-angle"},
    ]
    members = [
        {"id": "m1", "title": "Trousers", "category": "Bottom", "group_id": "g-set", "group_role": "member"},
        {"id": "m2", "title": "Tee Back", "category": "Top", "group_id": "g-angle", "group_role": "member"},
        {"id": "m3", "title": "Dup Pants", "category": "Bottom", "group_id": "g-set", "group_role": "member", "is_duplicate": True},
    ]

    hydrated = hydrate_wardrobe_sets(hosts, members)
    ids = [item["id"] for item in hydrated]
    assert ids == ["h1", "m1", "h2"]
    by_id = {item["id"]: item for item in hydrated}
    assert by_id["h1"].get("is_set") is True
    assert by_id["m1"].get("is_set") is True
    assert by_id["h2"].get("is_set") is None


@pytest.mark.anyio
async def test_three_wardrobe_views_and_single_closet_fetch() -> None:
    closet_adapter = InMemoryClosetAdapter(_sample_wardrobe())
    ports = StylingContextPorts(
        closet=closet_adapter,
        rotation=InMemoryRotationAdapter(weights={"top-clean-1": 1}),
        weather=InMemoryWeatherAdapter({"temp_c": 20, "condition": "Sunny"}),
        calendar=InMemoryCalendarAdapter(),
    )
    user = {"id": "u-1", "gender": "men", "modesty_level": "modest"}

    ctx = await StylingContext.build(
        user,
        include_rotation=True,
        prioritize=True,
        exclude_item_ids={"top-clean-1"},
        ports=ports,
    )

    assert closet_adapter.fetch_count == 1
    all_ids = {g["id"] for g in ctx.all_garments}
    eligible_ids = {g["id"] for g in ctx.eligible_garments}
    assert "women-crop" in all_ids
    assert "women-crop" not in eligible_ids
    assert "set-pants" in eligible_ids
    assert "angle-back" not in eligible_ids
    # Excluded recent item is demoted to the tail of prioritized_garments
    prioritized_ids = [g["id"] for g in ctx.prioritized_garments]
    assert "top-clean-1" in prioritized_ids
    assert prioritized_ids[-1] == "top-clean-1"


@pytest.mark.anyio
async def test_weather_location_helpers_and_override() -> None:
    class _SpyWeather(InMemoryWeatherAdapter):
        def __init__(self, weather: dict[str, Any] | None = None) -> None:
            super().__init__(weather)
            self.calls: list[dict[str, Any]] = []

        async def resolve_weather(self, user, *, lat=None, lng=None, target_date=None, language="en"):
            self.calls.append({"lat": lat, "lng": lng, "target_date": target_date, "language": language})
            return await super().resolve_weather(user, lat=lat, lng=lng, target_date=target_date, language=language)

    weather_spy = _SpyWeather({"temp_c": 18, "description": "Light Rain", "city": "Haifa"})
    ports = StylingContextPorts(
        closet=InMemoryClosetAdapter([]),
        rotation=InMemoryRotationAdapter(),
        weather=weather_spy,
        calendar=InMemoryCalendarAdapter(),
    )
    user = {
        "id": "u-loc",
        "home_location": {"city": "Haifa", "country": "Israel", "lat": 32.79, "lng": 34.99},
        "cultural_context": {"region": "Middle East"},
    }

    ctx = await StylingContext.build(user, ports=ports)
    assert resolve_user_location(user) == "Haifa, Israel, Middle East"
    assert ctx.location == "Haifa, Israel, Middle East"
    assert ctx.weather_summary == "18°C · Light Rain · Haifa"
    assert weather_spy.calls == [{"lat": 32.79, "lng": 34.99, "target_date": None, "language": "en"}]

    override_ctx = await StylingContext.build(
        user,
        weather_override={"temp_c": 5, "condition": "Snow", "city": "Zurich"},
        ports=ports,
    )
    assert override_ctx.weather_summary == format_weather_summary({"temp_c": 5, "condition": "Snow", "city": "Zurich"})
    assert len(weather_spy.calls) == 1


@pytest.mark.anyio
async def test_generate_scheduled_proposals_reuses_styling_context_without_extra_closet_fetch() -> None:
    from app.services.stylist_scheduler_brain import generate_scheduled_proposals

    closet_adapter = InMemoryClosetAdapter(_sample_wardrobe())
    ports = StylingContextPorts(
        closet=closet_adapter,
        rotation=InMemoryRotationAdapter(
            weights={"angle-host": 2},
            summary=[{"id": "angle-host", "name": "Striped Knit Sweater", "role": "top", "days_ago": 2}],
        ),
        weather=InMemoryWeatherAdapter({"temp_c": 21, "condition": "Clear", "city": "Tel Aviv"}),
        calendar=InMemoryCalendarAdapter([{"title": "Client Lunch", "formality_hint": "smart_casual"}]),
    )
    user = {"id": "u-1", "gender": "men", "preferred_language": "en"}

    ctx = await StylingContext.build(
        user,
        intent="scheduler",
        target_date="2026-12-20",
        include_calendar=True,
        include_rotation=True,
        ports=ports,
    )
    assert closet_adapter.fetch_count == 1

    class _FakeSchedulerBrain:
        async def advise(self, **kwargs):
            return {
                "reasoning_summary": "Balanced breathable smart-casual look for mild Tel Aviv weather.",
                "outfit_recommendations": [
                    {
                        "name": "Crisp Chino Look",
                        "why": "Combines the cotton shirt with navy chinos and loafers for your client lunch.",
                        "confidence": 0.92,
                        "items": [
                            {"closet_item_id": "top-clean-1", "role": "top", "description": "Oxford Cotton Shirt"},
                            {"closet_item_id": "bot-1", "role": "bottom", "description": "Navy Chino Trousers"},
                            {"closet_item_id": "shoe-1", "role": "shoes", "description": "Brown Leather Loafers"},
                        ],
                    }
                ],
            }

    with patch(
        "app.services.stylist_scheduler_brain._get_scheduler_stylist_service",
        return_value=_FakeSchedulerBrain(),
    ):
        proposals = await generate_scheduled_proposals(
            user,
            style_dress_for="smart_casual",
            target_date="2026-12-20",
            styling_context=ctx,
        )

    assert closet_adapter.fetch_count == 1
    assert proposals.get("outfit_recommendations")
    chosen_ids = {itm["closet_item_id"] for itm in proposals["outfit_recommendations"][0]["items"]}
    assert chosen_ids == {"top-clean-1", "bot-1", "shoe-1"}
