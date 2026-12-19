"""Unit tests for Suitcase weather/style-aware pool selection, zero-issue curation & multi-day expansion."""
from __future__ import annotations

from datetime import datetime, timezone

from app.services.outfit_aesthetics import evaluate_outfit_aesthetics, repair_outfit_aesthetics
from app.services.suitcase_curator import (
    curate_and_repair_suitcase_outfits,
    expand_suitcase_outfits_for_trip_days,
    infer_suitcase_outfit_occasion,
    rebuild_suitcase_packing_list,
    sanitize_weather_context,
    select_suitcase_closet_pool,
    to_suitcase_item,
)


def _paris_winter_weather() -> dict:
    return {
        "temp_c": 6.0,
        "feels_like_c": 3.0,
        "condition": "rain",
        "description": "light rain",
        "precip_mm": 2.4,
        "wind_kph": 16.0,
        "summary": "6°C, light rain",
    }


def _paris_closet() -> list[dict]:
    """Mirrors the user's Paris winter closet (conflicting pieces + clean winter alternatives)."""
    return [
        # Problematic pieces from the screenshot
        {
            "id": "windbreaker-cycling",
            "title": "WOSAWE Wind Jacket Lightweight",
            "category": "outerwear",
            "sub_category": "windbreaker",
            "color": "black",
            "material": "polyester",
            "fit": "slim",
            "dress_code": "activewear",
            "style": "sport",
            "season": ["spring", "autumn"],
        },
        {
            "id": "blazer-navy",
            "title": "Navy Single-Button Notched Lapel Blazer",
            "category": "outerwear",
            "sub_category": "blazer",
            "color": "navy",
            "material": "wool blend",
            "fit": "tailored",
            "dress_code": "smart_casual",
            "style": "classic",
            "season": ["autumn", "winter", "spring"],
        },
        {
            "id": "hoodie-olive",
            "title": "Olive Pullover Hoodie",
            "category": "top",
            "sub_category": "hoodie",
            "color": "olive",
            "material": "cotton fleece",
            "fit": "relaxed",
            "dress_code": "casual",
            "style": "streetwear",
            "season": ["autumn", "winter"],
        },
        {
            "id": "polo-charcoal",
            "title": "Charcoal Gray Polo Shirt",
            "category": "top",
            "sub_category": "polo",
            "color": "charcoal",
            "material": "cotton",
            "fit": "regular",
            "dress_code": "smart_casual",
            "style": "classic",
            "season": ["spring", "summer"],
        },
        {
            "id": "tee-navy",
            "title": "Navy Crew-Neck T-Shirt",
            "category": "top",
            "sub_category": "t-shirt",
            "color": "navy",
            "material": "cotton",
            "fit": "regular",
            "dress_code": "casual",
            "style": "casual",
            "season": ["summer", "spring"],
        },
        {
            "id": "tee-graphic",
            "title": "Black Graphic Crew-Neck T-Shirt",
            "category": "top",
            "sub_category": "t-shirt",
            "color": "black",
            "material": "cotton",
            "fit": "regular",
            "dress_code": "casual",
            "style": "streetwear",
            "season": ["summer", "spring"],
        },
        {
            "id": "trousers-black-slim",
            "title": "Black Slim-Fit Trousers",
            "category": "bottom",
            "sub_category": "trousers",
            "color": "black",
            "material": "cotton twill",
            "fit": "slim",
            "dress_code": "smart_casual",
            "style": "classic",
            "season": ["all_season"],
        },
        {
            "id": "scarf-charcoal",
            "title": "Charcoal Fuzzy Scarf",
            "category": "accessory",
            "sub_category": "scarf",
            "color": "charcoal",
            "material": "acrylic",
            "dress_code": "casual",
            "season": ["winter"],
        },
        # Clean winter alternatives
        {
            "id": "coat-charcoal-wool",
            "title": "Charcoal Wool Overcoat",
            "category": "outerwear",
            "sub_category": "coat",
            "color": "charcoal",
            "material": "wool",
            "fit": "regular",
            "dress_code": "smart_casual",
            "style": "classic",
            "season": ["winter", "autumn"],
            "warmth": "heavy",
        },
        {
            "id": "shirt-white-oxford",
            "title": "White Long-Sleeve Oxford Button-Down Shirt",
            "category": "top",
            "sub_category": "button_shirt",
            "color": "white",
            "material": "cotton",
            "fit": "regular",
            "dress_code": "smart_casual",
            "style": "classic",
            "season": ["all_season", "winter", "autumn"],
        },
        {
            "id": "shirt-grey-ls",
            "title": "Light Grey Long-Sleeve Crew Shirt",
            "category": "top",
            "sub_category": "long_sleeve_shirt",
            "color": "light grey",
            "material": "cotton",
            "fit": "regular",
            "dress_code": "casual",
            "style": "minimalist",
            "season": ["all_season", "winter", "autumn"],
        },
        {
            "id": "jeans-charcoal",
            "title": "Dark Grey Straight-Leg Jeans",
            "category": "bottom",
            "sub_category": "jeans",
            "color": "grey",
            "material": "denim",
            "fit": "regular",
            "dress_code": "casual",
            "style": "classic",
            "season": ["all_season", "winter", "autumn"],
        },
        {
            "id": "boots-black-leather",
            "title": "Sturdy Black Leather Australian Pull-On Boots",
            "category": "shoes",
            "sub_category": "boots",
            "color": "black",
            "material": "leather",
            "fit": "regular",
            "dress_code": "smart_casual",
            "style": "classic",
            "season": ["winter", "autumn"],
        },
        # Summer items that must be deprioritized for Paris 6C rain
        {
            "id": "shorts-linen",
            "title": "Beige Linen Beach Shorts",
            "category": "bottom",
            "sub_category": "shorts",
            "color": "beige",
            "material": "linen",
            "dress_code": "casual",
            "season": ["summer"],
        },
        {
            "id": "sandals-beach",
            "title": "Open Leather Beach Sandals",
            "category": "shoes",
            "sub_category": "sandals",
            "color": "brown",
            "material": "leather",
            "dress_code": "casual",
            "season": ["summer"],
        },
    ]


def test_select_pool_ranks_winter_items_and_exposes_metadata():
    closet = _paris_closet()
    weather = _paris_winter_weather()

    pool, alias_map = select_suitcase_closet_pool(
        closet,
        max_items=12,
        weather=weather,
        purpose="vacation",
        preferred_style="smart_casual",
        month=12,
    )

    selected_ids = {alias_map[entry["id"]]["id"] for entry in pool}
    assert "shorts-linen" not in selected_ids
    assert "sandals-beach" not in selected_ids
    assert "coat-charcoal-wool" in selected_ids
    assert "boots-black-leather" in selected_ids

    # Check rich styling metadata is included for Gemini
    coat_entry = next(e for e in pool if alias_map[e["id"]]["id"] == "coat-charcoal-wool")
    assert coat_entry["fit"] == "regular"
    assert coat_entry["dress_code"] == "smart_casual"
    assert coat_entry["pattern"] if "pattern" in coat_entry else True
    assert "winter" in coat_entry["season"]
    assert coat_entry["warmth"] == "heavy"


def test_to_suitcase_item_preserves_outerwear_role_for_midlayers():
    hoodie = {
        "id": "hoodie-olive",
        "title": "Olive Pullover Hoodie",
        "category": "top",
        "sub_category": "hoodie",
        "role": "outerwear",
    }
    item = to_suitcase_item(hoodie, explicit_role="outerwear")
    assert item["role"] == "outerwear"


def test_infer_suitcase_outfit_occasion_multilingual():
    assert (
        infer_suitcase_outfit_occasion(
            {"outfit_name": "ארוחת ערב משפחתית", "time_to_wear": "evening"},
            purpose="vacation",
        )
        == "smart_casual"
    )
    assert (
        infer_suitcase_outfit_occasion(
            {"outfit_name": "יום טרקים", "time_to_wear": "all_day"},
            purpose="vacation",
        )
        == "active"
    )
    assert (
        infer_suitcase_outfit_occasion(
            {"outfit_name": "ארוחת ערב חגיגית", "time_to_wear": "evening"},
            purpose="vacation",
        )
        == "formal"
    )


def test_sanitize_weather_context_keeps_only_compact_json_safe_keys():
    raw = {
        "temp_c": 6.0,
        "condition": "rain",
        "description": "light rain",
        "internal_blob": {"huge": [1, 2, 3]},
        "humidity": None,
    }
    clean = sanitize_weather_context(raw)
    assert clean == {"temp_c": 6.0, "condition": "rain", "description": "light rain"}
    assert sanitize_weather_context(None) is None


def test_repair_zero_issues_drops_conflicting_optional_accessory():
    # A clean winter outfit paired with a conflicting beach/sport cap
    closet = _paris_closet() + [
        {
            "id": "cap-sport-neon",
            "title": "Neon Running Sports Cap",
            "category": "accessory",
            "sub_category": "cap",
            "color": "neon green",
            "dress_code": "activewear",
            "style": "sport",
            "season": ["summer"],
        }
    ]
    by_id = {c["id"]: c for c in closet}
    outfit = [
        by_id["shirt-white-oxford"],
        by_id["coat-charcoal-wool"],
        by_id["jeans-charcoal"],
        by_id["boots-black-leather"],
        by_id["cap-sport-neon"],
    ]
    weather = _paris_winter_weather()
    repaired, ev = repair_outfit_aesthetics(
        outfit,
        closet,
        user_profile={"sex": "male"},
        weather=weather,
        location="Paris, France",
        occasion="smart_casual",
        require_zero_issues=True,
        max_passes=6,
    )
    assert ev["is_aesthetic_pass"] is True
    assert len(ev["issues"]) == 0
    assert all(it.get("id") != "cap-sport-neon" for it in repaired)


def test_curate_and_expand_paris_winter_suitcase_zero_issues():
    closet = _paris_closet()
    weather = _paris_winter_weather()
    by_id = {c["id"]: c for c in closet}

    # Seed the exact problematic outfits from the screenshot
    outfits = [
        {
            "date": "2026-12-19",
            "location": "Paris, France",
            "time_to_wear": "morning",
            "outfit_name": "הגעת טיסה וסיור עירוני גשום",
            "items": [
                {"role": "top", "closet_item_id": "polo-charcoal", "status": "closet", "description": "Charcoal Gray Polo Shirt"},
                {"role": "bottom", "closet_item_id": "trousers-black-slim", "status": "closet", "description": "Black Slim-Fit Trousers"},
                {"role": "outerwear", "closet_item_id": "windbreaker-cycling", "status": "closet", "description": "WOSAWE Wind Jacket Lightweight"},
                {"role": "shoes", "closet_item_id": "boots-black-leather", "status": "closet", "description": "Boots"},
                {"role": "accessory", "closet_item_id": "scarf-charcoal", "status": "closet", "description": "Charcoal Fuzzy Scarf"},
            ],
        },
        {
            "date": "2026-12-19",
            "location": "Paris, France",
            "time_to_wear": "evening",
            "outfit_name": "ארוחת ערב משפחתית",
            "items": [
                {"role": "top", "closet_item_id": "tee-navy", "status": "closet", "description": "Navy Crew-Neck T-Shirt"},
                {"role": "bottom", "closet_item_id": "trousers-black-slim", "status": "closet", "description": "Black Slim-Fit Trousers"},
                {"role": "outerwear", "closet_item_id": "blazer-navy", "status": "closet", "description": "Navy Blazer"},
                {"role": "shoes", "closet_item_id": "boots-black-leather", "status": "closet", "description": "Boots"},
            ],
        },
    ]

    curated, repaired_out_ids = curate_and_repair_suitcase_outfits(
        outfits,
        closet,
        user_profile={"sex": "male"},
        weather=weather,
        location="Paris, France",
        purpose="vacation",
        preferred_style="smart_casual",
        month=12,
    )

    for outfit in curated:
        ev = outfit["aesthetic_evaluation"]
        assert ev["is_aesthetic_pass"] is True, f"{outfit['outfit_name']} failed: {ev['issues']}"
        assert len(ev["issues"]) == 0, f"{outfit['outfit_name']} still has issues: {ev['issues']}"

    expanded = expand_suitcase_outfits_for_trip_days(
        curated,
        closet,
        trip_days=4,
        dep_dt=datetime(2026, 12, 19, tzinfo=timezone.utc),
        user_profile={"sex": "male"},
        weather=weather,
        location="Paris, France",
        purpose="vacation",
        preferred_style="smart_casual",
        repaired_out_ids=repaired_out_ids,
    )

    assert len(expanded) == 4
    for outfit in expanded:
        # Ensure hoodie is never placed into a base top slot during expansion
        for piece in outfit["items"]:
            if piece.get("closet_item_id") == "hoodie-olive":
                assert piece["role"] != "top"
        # Fresh evaluation matches real engine with zero issues
        ev = outfit["aesthetic_evaluation"]
        assert ev["is_aesthetic_pass"] is True, f"{outfit['outfit_name']} failed: {ev['issues']}"
        assert len(ev["issues"]) == 0, f"{outfit['outfit_name']} still has issues: {ev['issues']}"

    packing_list = rebuild_suitcase_packing_list(expanded, by_id, [])
    packed_ids = {p["id"] for p in packing_list}
    used_ids = {
        itm["closet_item_id"]
        for o in expanded
        for itm in o["items"]
        if itm.get("closet_item_id")
    }
    assert packed_ids == used_ids
    # Conflicting cycling windbreaker should not remain in the rebuilt packing list
    assert "windbreaker-cycling" not in packed_ids
