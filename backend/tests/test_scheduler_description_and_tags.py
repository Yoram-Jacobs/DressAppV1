"""Tests for scheduler Description (free-text rules) and Tags coexistence."""
from unittest.mock import AsyncMock, MagicMock, patch
import pytest

from app.services.stylist_scheduler_brain import (
    calculate_garment_style_score,
    generate_scheduled_proposals,
    resolve_scheduler_preferences,
    violates_description_pairing,
)
from app.services.scheduler import _generate_fallback_advice


def test_resolve_scheduler_preferences_coexists_with_casual():
    user = {
        "scheduler_settings": {
            "enabled": True,
            "style_option": "casual",
            "description": "Always use short-sleeve T-shirts. Never use shorts with long-sleeve shirts.",
            "selected_tags": ["עבודה", "Summer"],
        }
    }
    prefs = resolve_scheduler_preferences(user)
    assert prefs["style_option"] == "casual"
    assert prefs["effective_style"] == "casual"
    assert prefs["description"] == "Always use short-sleeve T-shirts. Never use shorts with long-sleeve shirts."
    assert prefs["filter_tags"] == ["עבודה", "Summer"]
    assert prefs["is_tags_filter"] is True


def test_resolve_scheduler_preferences_legacy_tags_does_not_leak_into_description():
    user = {
        "scheduler_settings": {
            "style_option": "tags",
            "custom_style": "עבודה, קיץ",
            "selected_tags": ["עבודה", "קיץ"],
        }
    }
    prefs = resolve_scheduler_preferences(user)
    assert prefs["is_tags_filter"] is True
    assert prefs["filter_tags"] == ["עבודה", "קיץ"]
    assert prefs["description"] == ""


def test_always_short_sleeve_tshirts_scoring_and_fallback():
    short_tee = {
        "id": "top_short_tee",
        "title": "Blue Short Sleeve T-Shirt",
        "category": "top",
        "tags": ["casual"],
    }
    long_shirt = {
        "id": "top_long",
        "title": "White Long Sleeve Button Shirt",
        "category": "top",
        "tags": ["casual"],
    }
    pants = {"id": "bot_jeans", "title": "Blue Denim Jeans", "category": "bottom", "tags": ["casual"]}
    shoes = {"id": "sh_sneak", "title": "White Sneakers", "category": "shoes", "tags": ["casual"]}

    desc = "Always use short-sleeve T-shirts."
    s_short = calculate_garment_style_score(short_tee, "casual", description=desc)
    s_long = calculate_garment_style_score(long_shirt, "casual", description=desc)
    assert s_short > s_long
    assert s_long < 0

    res = _generate_fallback_advice([long_shirt, short_tee, pants, shoes], style_dress_for="casual", description=desc)
    recs = res.get("outfit_recommendations", [])
    assert len(recs) == 1
    chosen_ids = {it["closet_item_id"] for it in recs[0]["items"]}
    assert "top_short_tee" in chosen_ids
    assert "top_long" not in chosen_ids


def test_never_shorts_with_long_sleeve_pairing_constraint():
    long_sleeve_shirt = {
        "id": "top_ls",
        "title": "Navy Long-Sleeve Oxford Shirt",
        "category": "top",
        "tags": ["casual"],
    }
    short_sleeve_tee = {
        "id": "top_ss",
        "title": "Grey Short-Sleeve T-Shirt",
        "category": "top",
        "tags": ["casual"],
    }
    shorts = {
        "id": "bot_shorts",
        "title": "Khaki Chino Shorts",
        "category": "bottom",
        "tags": ["casual"],
    }
    jeans = {
        "id": "bot_jeans",
        "title": "Slim Blue Jeans",
        "category": "bottom",
        "tags": ["casual"],
    }
    shoes = {"id": "sh_1", "title": "Casual Sneakers", "category": "shoes", "tags": ["casual"]}

    desc = "Never use shorts with long-sleeve shirts."
    assert violates_description_pairing([long_sleeve_shirt, shorts, shoes], desc) is True
    assert violates_description_pairing([short_sleeve_tee, shorts, shoes], desc) is False
    assert violates_description_pairing([long_sleeve_shirt, jeans, shoes], desc) is False

    # Even if long_sleeve_shirt and shorts are top candidates, fallback skips the invalid pairing
    res = _generate_fallback_advice(
        [long_sleeve_shirt, shorts, jeans, shoes],
        style_dress_for="casual",
        description=desc,
    )
    recs = res.get("outfit_recommendations", [])
    assert len(recs) == 1
    assert not violates_description_pairing(recs[0]["items"], desc, {
        "top_ls": long_sleeve_shirt,
        "bot_shorts": shorts,
        "bot_jeans": jeans,
        "sh_1": shoes,
    })


@pytest.mark.anyio
async def test_generate_scheduled_proposals_prompt_and_guardrail():
    user = {
        "id": "user_desc_tags_1",
        "preferred_language": "en",
        "scheduler_settings": {
            "enabled": True,
            "style_option": "casual",
            "description": "Always use short-sleeve T-shirts. Never use shorts with long-sleeve shirts.",
            "selected_tags": ["עבודה"],
        },
    }

    closet = [
        {"id": "top_ls", "title": "Long-Sleeve Work Shirt", "category": "top", "tags": ["עבודה"]},
        {"id": "top_ss", "title": "Short-Sleeve Work T-Shirt", "category": "top", "tags": ["עבודה"]},
        {"id": "bot_shorts", "title": "Work Shorts", "category": "bottom", "tags": ["עבודה"]},
        {"id": "bot_pants", "title": "Work Cargo Pants", "category": "bottom", "tags": ["עבודה"]},
        {"id": "sh_1", "title": "Work Boots", "category": "shoes", "tags": ["עבודה"]},
    ]

    # Simulate LLM returning a forbidden pair (long-sleeve + shorts) -> guardrail fixes it!
    mock_service = MagicMock()
    mock_service.advise = AsyncMock(return_value={
        "reasoning_summary": "Work look.",
        "outfit_recommendations": [{
            "name": "Practical Work Outfit",
            "why": "Work pieces.",
            "items": [
                {"closet_item_id": "top_ls", "role": "top", "title": "Long-Sleeve Work Shirt"},
                {"closet_item_id": "bot_shorts", "role": "bottom", "title": "Work Shorts"},
                {"closet_item_id": "sh_1", "role": "shoes", "title": "Work Boots"},
            ],
        }],
    })

    with patch("app.services.stylist_scheduler_brain._get_scheduler_stylist_service", return_value=mock_service), \
         patch("app.services.stylist_scheduler_brain.get_recent_wardrobe_history", new_callable=AsyncMock, return_value=({}, [])), \
         patch("app.services.stylist_scheduler_brain.get_rotation_prioritized_closet", new_callable=AsyncMock, return_value=closet), \
         patch("app.services.stylist_scheduler_brain.update_suggested_timestamps", new_callable=AsyncMock):
        res = await generate_scheduled_proposals(user, target_date="2026-11-29")

    prompt_text = mock_service.advise.call_args.kwargs.get("user_text", "")
    assert "Always use short-sleeve T-shirts. Never use shorts with long-sleeve shirts." in prompt_text
    assert "STRICT TAG FILTER MODE ('עבודה')" in prompt_text
    assert "USER OUTFIT COMBINATION DESCRIPTION & CUSTOM CONSTRAINTS" in prompt_text

    final_items = res["outfit_recommendations"][0]["items"]
    assert not violates_description_pairing(final_items, user["scheduler_settings"]["description"], {x["id"]: x for x in closet})


def test_no_mix_dress_codes_and_casual_work_tags_reject_smart_casual_shirt():
    """Never mix Smart-casual shirt with Casual items or select Smart-casual for Casual+Work tags."""
    from app.services.stylist_scheduler_brain import _enforce_description_pairing_guardrail

    smart_shirt = {
        "id": "top_smart",
        "title": "Light Blue Cotton Striped Shirt",
        "category": "Top",
        "sub_category": "Tailored Shirts",
        "dress_code": "Smart-casual",
        "tags": ["עבודה", "Casual"],
    }
    casual_tee = {
        "id": "top_casual",
        "title": "Charcoal Cotton Short-Sleeve T-Shirt",
        "category": "Top",
        "sub_category": "T-Shirts",
        "dress_code": "casual",
        "tags": ["עבודה", "Casual", "קז'ואל"],
    }
    casual_jacket = {
        "id": "ow_casual",
        "title": "Athletic Color Block Full Zip Jacket",
        "category": "Outerwear",
        "dress_code": "casual",
        "tags": ["Casual"],
    }
    casual_pants = {
        "id": "bot_casual",
        "title": "Black Cotton Pants",
        "category": "Bottom",
        "dress_code": "casual",
        "tags": ["עבודה", "Casual"],
    }
    casual_boots = {
        "id": "sh_casual",
        "title": "Sturdy Black Leather Work Boots",
        "category": "Footwear",
        "dress_code": "casual",
        "tags": ["עבודה"],
    }

    desc = "אף פעם לא לשלב מכנסיים קצרים עם חולצה ארוכה. לא לשלב פריטים בעלי קוד לבוש שונה."
    closet = [smart_shirt, casual_tee, casual_jacket, casual_pants, casual_boots]
    lookup = {it["id"]: it for it in closet}

    # 1. Mixing Smart-casual + Casual violates the uniform dress-code rule
    assert violates_description_pairing([smart_shirt, casual_jacket, casual_pants, casual_boots], desc, lookup) is True
    assert violates_description_pairing([casual_tee, casual_jacket, casual_pants, casual_boots], desc, lookup) is False

    # 2. Scoring with Casual + Work tags & active_onthego occupation disqualifies Smart-casual tailored shirt
    score_smart = calculate_garment_style_score(
        smart_shirt,
        "עבודה, Casual, קז'ואל",
        is_tags_mode=True,
        occupation="active_onthego",
        respect_occupation=True,
        description=desc,
    )
    score_casual = calculate_garment_style_score(
        casual_tee,
        "עבודה, Casual, קז'ואל",
        is_tags_mode=True,
        occupation="active_onthego",
        respect_occupation=True,
        description=desc,
    )
    assert score_smart <= -50
    assert score_casual > 0

    # 3. Guardrail swaps out the Smart-casual outlier in favor of matching Casual top
    prop = {
        "name": "Casual Look",
        "why": "Work look.",
        "items": [
            {"closet_item_id": "top_smart", "role": "top", "title": smart_shirt["title"]},
            {"closet_item_id": "ow_casual", "role": "outerwear", "title": casual_jacket["title"]},
            {"closet_item_id": "bot_casual", "role": "bottom", "title": casual_pants["title"]},
            {"closet_item_id": "sh_casual", "role": "shoes", "title": casual_boots["title"]},
        ],
    }
    mutated = _enforce_description_pairing_guardrail(
        prop,
        closet,
        desc,
        style_dress_for="עבודה, Casual, קז'ואל",
        is_tags_mode=True,
        occupation="active_onthego",
        respect_occupation=True,
    )
    assert mutated is True
    chosen_ids = {it["closet_item_id"] for it in prop["items"]}
    assert "top_casual" in chosen_ids
    assert "top_smart" not in chosen_ids

    # 4. Deterministic fallback obeys uniform dress-code rule as well
    res = _generate_fallback_advice(
        closet,
        style_dress_for="עבודה, Casual, קז'ואל",
        weather_ctx={"temp_c": 12, "condition": "Rain"},
        filter_tags=["עבודה", "Casual", "קז'ואל"],
        is_tags_filter=True,
        occupation="active_onthego",
        respect_occupation=True,
        description=desc,
    )
    fb_ids = {it["closet_item_id"] for it in res["outfit_recommendations"][0]["items"]}
    assert "top_smart" not in fb_ids
    assert "top_casual" in fb_ids
