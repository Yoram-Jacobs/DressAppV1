"""Regression tests for daily suggestion RAG pre-filtering, multi-item dress-code unification,
and repair_outfit_aesthetics non-deadlock on out-of-season garments.
"""
from __future__ import annotations

import asyncio

from app.services.outfit_aesthetics import repair_outfit_aesthetics
from app.services.stylist_scheduler_brain import (
    _enforce_description_pairing_guardrail,
    get_rotation_prioritized_closet,
)


def test_get_rotation_prioritized_closet_applies_rag_negative_constraints_and_season_gate():
    """Calendar mourning event triggers RAG negative_constraint filtering (singular field)
    and excludes summer-only / bright non-mourning garments before LLM curation.
    """
    closet = [
        {
            "id": "top-bright-red",
            "title": "Bright Red Party Shirt",
            "category": "Top",
            "sub_category": "Shirt",
            "dress_code": "casual",
            "color": "red",
            "season": ["winter"],
            "tags": ["casual", "work", "party", "red"],
            "wear_count": 0,
        },
        {
            "id": "top-summer-tank",
            "title": "Black Sleeveless Tank Top",
            "category": "Top",
            "sub_category": "Tank Top",
            "dress_code": "casual",
            "color": "black",
            "season": ["summer"],
            "tags": ["casual", "work", "summer"],
            "wear_count": 0,
        },
        {
            "id": "top-black-winter",
            "title": "Black Long-Sleeve Crewneck Tee",
            "category": "Top",
            "sub_category": "Shirt",
            "dress_code": "casual",
            "color": "black",
            "season": ["winter"],
            "tags": ["casual", "work", "long sleeve", "black"],
            "wear_count": 1,
        },
        {
            "id": "bottom-black-pants",
            "title": "Black Straight Cotton Pants",
            "category": "Bottom",
            "sub_category": "Pants",
            "dress_code": "casual",
            "color": "black",
            "season": ["winter"],
            "tags": ["casual", "work", "black"],
            "wear_count": 0,
        },
        {
            "id": "shoes-black-boots",
            "title": "Black Leather Boots",
            "category": "Footwear",
            "sub_category": "Boots",
            "dress_code": "casual",
            "color": "black",
            "season": ["winter"],
            "tags": ["casual", "work", "black"],
            "wear_count": 0,
        },
    ]

    result = asyncio.run(
        get_rotation_prioritized_closet(
            user_id="test-user",
            limit=20,
            style_dress_for="Casual, work",
            weather={"temp_c": 10, "condition": "Clear Sky"},
            filter_tags=["casual", "work"],
            is_tags_filter=True,
            user_gender="male",
            target_date="2026-12-21",
            description="לא לשלב פריטים בעלי קוד לבוש שונה.",
            preloaded_items=closet,
            calendar_events=[{"summary": "Memorial Service"}],
            user_profile={"id": "test-user", "sex": "male"},
        )
    )
    ids = {it["id"] for it in result}
    assert "top-black-winter" in ids
    assert "top-summer-tank" not in ids
    assert "top-bright-red" not in ids


def test_enforce_description_guardrail_unifies_multiple_non_dominant_items():
    """When 2+ items differ from the dominant dress code, both must be replaced in one call."""
    raw_closet = [
        {"id": "top-cas", "title": "Black Cotton Tee", "category": "Top", "dress_code": "casual", "season": ["winter"]},
        {"id": "ow-cas", "title": "Black Zip Hoodie", "category": "Outerwear", "dress_code": "casual", "season": ["winter"]},
        {"id": "hat-cas", "title": "Black Beanie", "category": "Accessories", "sub_category": "Headwear", "dress_code": "casual", "season": ["winter"]},
        {"id": "bot-ath", "title": "Grey Fleece Joggers", "category": "Bottom", "dress_code": "athletic", "season": ["winter"]},
        {"id": "bot-cas", "title": "Black Cargo Pants", "category": "Bottom", "dress_code": "casual", "season": ["winter"]},
        {"id": "shoe-ath", "title": "Mesh Athletic Sneakers", "category": "Footwear", "dress_code": "athletic", "season": ["all"]},
        {"id": "shoe-cas", "title": "Black Leather Boots", "category": "Footwear", "dress_code": "casual", "season": ["winter"]},
    ]
    prop = {
        "items": [
            {"id": "top-cas", "closet_item_id": "top-cas", "role": "top", "title": "Black Cotton Tee", "dress_code": "casual"},
            {"id": "ow-cas", "closet_item_id": "ow-cas", "role": "outerwear", "title": "Black Zip Hoodie", "dress_code": "casual"},
            {"id": "hat-cas", "closet_item_id": "hat-cas", "role": "accessory", "title": "Black Beanie", "dress_code": "casual"},
            {"id": "bot-ath", "closet_item_id": "bot-ath", "role": "bottom", "title": "Grey Fleece Joggers", "dress_code": "athletic"},
            {"id": "shoe-ath", "closet_item_id": "shoe-ath", "role": "shoes", "title": "Mesh Athletic Sneakers", "dress_code": "athletic"},
        ]
    }

    changed = _enforce_description_pairing_guardrail(
        prop,
        raw_closet,
        "לא לשלב פריטים בעלי קוד לבוש שונה.",
        style_dress_for="Casual",
        weather={"temp_c": 10, "condition": "Clear Sky"},
        month=12,
    )
    assert changed is True
    result_ids = {it["closet_item_id"] for it in prop["items"]}
    assert "bot-cas" in result_ids
    assert "shoe-cas" in result_ids
    assert "bot-ath" not in result_ids
    assert "shoe-ath" not in result_ids


def test_repair_outfit_aesthetics_does_not_deadlock_on_existing_dress_code_mismatch():
    """Replacing an out-of-season casual top with a winter casual top must NOT be blocked
    solely because untouched bottom/shoes currently have a different dress code.
    """
    summer_top = {
        "id": "top-summer",
        "title": "Summer Sleeveless Tank",
        "category": "Top",
        "sub_category": "Tank Top",
        "dress_code": "casual",
        "color": "black",
        "season": ["summer"],
        "tags": ["casual", "work"],
    }
    winter_top = {
        "id": "top-winter",
        "title": "Black Long-Sleeve Crewneck Tee",
        "category": "Top",
        "sub_category": "Shirt",
        "dress_code": "casual",
        "color": "black",
        "season": ["winter"],
        "tags": ["casual", "work", "long sleeve"],
    }
    graphic_winter_top = {
        "id": "top-winter-graphic",
        "title": "Black Long-Sleeve Graphic Print Tee",
        "category": "Top",
        "sub_category": "Shirt",
        "dress_code": "casual",
        "color": "black",
        "season": ["winter"],
        "tags": ["casual", "work", "long sleeve", "graphic"],
    }
    hoodie = {
        "id": "ow-hoodie",
        "title": "Black Zip Hoodie",
        "category": "Outerwear",
        "sub_category": "Hoodie",
        "dress_code": "casual",
        "color": "black",
        "season": ["winter"],
        "tags": ["casual", "work"],
    }
    joggers = {
        "id": "bot-joggers",
        "title": "Dark Grey Fleece Joggers",
        "category": "Bottom",
        "sub_category": "Pants",
        "dress_code": "athletic",
        "color": "grey",
        "season": ["winter"],
        "tags": ["casual", "work"],
    }
    shoes = {
        "id": "shoe-ath",
        "title": "Black Athletic Sneakers",
        "category": "Footwear",
        "sub_category": "Sneakers",
        "dress_code": "athletic",
        "color": "black",
        "season": ["all"],
        "tags": ["casual", "work"],
    }
    beanie = {
        "id": "hat-beanie",
        "title": "Black Cuffed Beanie",
        "category": "Accessories",
        "sub_category": "Headwear",
        "dress_code": "casual",
        "color": "black",
        "season": ["winter"],
        "tags": ["casual", "work", "beanie"],
    }

    outfit = [
        {**summer_top, "role": "top", "closet_item_id": "top-summer"},
        {**hoodie, "role": "outerwear", "closet_item_id": "ow-hoodie"},
        {**joggers, "role": "bottom", "closet_item_id": "bot-joggers"},
        {**shoes, "role": "shoes", "closet_item_id": "shoe-ath"},
        {**beanie, "role": "accessory", "closet_item_id": "hat-beanie"},
    ]
    closet = [summer_top, graphic_winter_top, winter_top, hoodie, joggers, shoes, beanie]

    repaired, eval_res = repair_outfit_aesthetics(
        outfit,
        closet,
        user_profile={"id": "u1", "sex": "male"},
        weather={"temp_c": 10, "condition": "Clear Sky"},
        occasion="casual",
        calendar_events=[{"summary": "Memorial Service"}],
        filter_tags=["casual", "work"],
        is_tags_filter=True,
        user_description="לא לשלב פריטים בעלי קוד לבוש שונה.",
        month=12,
    )

    repaired_ids = {str(it.get("closet_item_id") or it.get("id")) for it in repaired}
    assert "top-winter" in repaired_ids
    assert "top-winter-graphic" not in repaired_ids
    assert "top-summer" not in repaired_ids
    out_of_season_issues = [
        iss for iss in (eval_res.get("issues") or [])
        if iss.get("title") == "Out-of-Season Garment"
    ]
    assert not out_of_season_issues


def test_formality_ladder_rule_does_not_purge_casual_jeans_or_sneakers():
    """rule_occasion_formality_ladder_1_to_5 mentions 'black tie' in prose and must NOT
    trigger the Black Tie gala ban against casual jeans or sneakers.
    """
    from app.services.stylist_qa_engine import validate_garment_against_negative_constraints

    ladder_rule = {
        "id": "rule_occasion_formality_ladder_1_to_5",
        "negative_constraint": "Never wear casual items to a Black Tie gala.",
    }
    jeans = {"id": "b1", "title": "Standard Jeans", "category": "bottom", "tags": ["casual"]}
    sneakers = {"id": "s1", "title": "Casual Sneakers", "category": "shoes", "tags": ["casual"]}

    assert validate_garment_against_negative_constraints(jeans, ladder_rule, user_gender="male") == (True, None)
    assert validate_garment_against_negative_constraints(sneakers, ladder_rule, user_gender="male") == (True, None)
