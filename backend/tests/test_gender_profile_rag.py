"""Unit tests for Women's & Men's Dressing Rules Seed Ingestion and Gender/Profile RAG Routing."""
from __future__ import annotations

import pytest

from app.models.fashion_rule import FashionRule
from app.services import fashion_rules_rag
from app.services.fashion_rules_rag import (
    format_rules_for_prompt,
    get_all_rules,
    initialize_rules_cache,
    retrieve_fashion_axioms,
)


@pytest.fixture(autouse=True)
def ensure_fresh_rules_cache():
    """Reload fashion rules cache from seed JSON before each test."""
    fashion_rules_rag._RULES_CACHE.clear()
    fashion_rules_rag._RULES_BY_ID.clear()
    initialize_rules_cache()


# -----------------------------------------------------------------------------
# 1. Seed Integrity & Budget Tests
# -----------------------------------------------------------------------------


def test_seed_contains_all_168_validated_rules():
    rules = get_all_rules()
    assert len(rules) == 168

    ids = [r.id for r in rules]
    assert len(ids) == len(set(ids))

    women_rules = [r for r in rules if r.id.startswith("rule_women_")]
    men_rules = [r for r in rules if r.id.startswith("rule_men_")]
    assert len(women_rules) == 33
    assert len(men_rules) == 36

    for rule in women_rules + men_rules:
        assert isinstance(rule, FashionRule)
        assert len(rule.rule_statement) <= 240, f"{rule.id} exceeds 240 chars"
        expected_tag = "target_gender:female" if rule.id.startswith("rule_women_") else "target_gender:male"
        assert expected_tag in rule.criteria.tags


def test_qa_negative_constraint_substring_safety():
    """Ensure non-gala/non-wedding rules do not accidentally trip QA black-tie or wedding filters."""
    rules_by_id = {r.id: r for r in get_all_rules()}

    wrong_shoe_neg = (rules_by_id["rule_women_style_wrong_shoe_theory"].negative_constraint or "").lower()
    assert "black tie" not in wrong_shoe_neg
    assert "tuxedo" not in wrong_shoe_neg

    watch_neg = (rules_by_id["rule_men_accessories_watch_scale_formality"].negative_constraint or "").lower()
    assert "black tie" not in watch_neg
    assert "tuxedo" not in watch_neg

    gala_neg = (rules_by_id["rule_women_dresscode_gala_and_etiquette"].negative_constraint or "").lower()
    assert "wedding" not in gala_neg


# -----------------------------------------------------------------------------
# 2. Strict Gender Isolation
# -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    "query",
    [
        "business formal interview outfit",
        "smart casual dinner look",
        "black tie gala event",
        "summer hot weather weekend outfit",
        "what watch, hat, and shoes should I wear?",
    ],
)
def test_strict_gender_isolation(query: str):
    female_rules = retrieve_fashion_axioms(user_profile={"sex": "female"}, user_text=query, top_k=6)
    assert all(not r.id.startswith("rule_men_") for r in female_rules)

    male_rules = retrieve_fashion_axioms(user_profile={"sex": "male"}, user_text=query, top_k=6)
    assert all(not r.id.startswith("rule_women_") for r in male_rules)


# -----------------------------------------------------------------------------
# 3. Female Profile & Occasion Routing
# -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    "profile_patch,expected_id",
    [
        ({"body_shape": "hourglass"}, "rule_women_shape_hourglass_waist"),
        ({"body_measurements": {"body_shape": "pear"}}, "rule_women_shape_pear_triangle_balance"),
        ({"body_measurements": {"body_type": "inverted triangle"}}, "rule_women_shape_inverted_triangle_balance"),
        ({"style_profile": {"body_notes": "apple shape midsection"}}, "rule_women_shape_apple_vertical_elongation"),
        ({"body_type": "rectangle"}, "rule_women_shape_rectangle_dimension"),
        ({"body_measurements": {"height_cm": 158}}, "rule_women_proportion_petite_tall_hemlines"),
        ({"body_measurements": {"height_cm": 158}}, "rule_women_footwear_leg_elongation"),
        ({"body_measurements": {"height_cm": 178}}, "rule_women_proportion_petite_tall_hemlines"),
        ({"undertone": "warm"}, "rule_women_color_undertone_near_face"),
        ({"contrast_level": "low"}, "rule_women_color_personal_contrast"),
        ({"style_words": ["relaxed", "polished", "romantic"]}, "rule_women_style_three_word_method"),
    ],
)
def test_female_profile_routing(profile_patch: dict, expected_id: str):
    profile = {"sex": "female", **profile_patch}
    rules = retrieve_fashion_axioms(user_profile=profile, user_text="everyday outfit", top_k=5)
    rule_ids = [r.id for r in rules]
    assert expected_id in rule_ids


def test_female_occasion_and_topic_routing():
    biz = [r.id for r in retrieve_fashion_axioms(user_profile={"gender": "female"}, user_text="law office interview", top_k=4)]
    assert "rule_women_dresscode_business_tiers" in biz

    cocktail = [r.id for r in retrieve_fashion_axioms(user_profile={"sex": "female"}, user_text="black tie optional wedding reception", top_k=4)]
    assert "rule_women_dresscode_cocktail_black_tie_opt" in cocktail
    assert "rule_cultural_western_black_tie" not in cocktail

    gala = [r.id for r in retrieve_fashion_axioms(user_profile={"sex": "female"}, user_text="black tie gala", top_k=4)]
    assert "rule_women_dresscode_gala_and_etiquette" in gala

    smart = [r.id for r in retrieve_fashion_axioms(user_profile={"sex": "female"}, user_text="smart casual brunch", top_k=4)]
    assert "rule_women_dresscode_casual_smart_casual" in smart
    assert "rule_women_style_third_piece_rule" in smart

    transitional = [
        r.id
        for r in retrieve_fashion_axioms(
            user_profile={"sex": "female"},
            weather={"temp_c": 14.0, "condition": "Cloudy"},
            closet_summary=[{"id": "d1", "category": "dress", "title": "Satin Slip Midi Dress"}],
            user_text="what should I wear today?",
            top_k=4,
        )
    ]
    assert "rule_women_layering_transitional_dresses" in transitional

    undergarments = [
        r.id
        for r in retrieve_fashion_axioms(
            user_profile={"sex": "female"},
            user_text="styling a sheer white blouse without VPL",
            top_k=4,
        )
    ]
    assert "rule_women_fit_undergarment_foundation" in undergarments


# -----------------------------------------------------------------------------
# 4. Male Profile & Occasion Routing
# -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    "profile_patch,expected_id",
    [
        ({"body_shape": "trapezoid"}, "rule_men_shape_trapezoid_athletic"),
        ({"body_measurements": {"body_shape": "inverted_triangle"}}, "rule_men_shape_inverted_triangle_muscular"),
        ({"body_measurements": {"body_type": "rectangle"}}, "rule_men_shape_rectangle_slim"),
        ({"style_profile": {"body_notes": "triangle build wider hips"}}, "rule_men_shape_triangle_wider_hips"),
        ({"body_type": "oval"}, "rule_men_shape_oval_stocky"),
        ({"body_measurements": {"height_cm": 168}}, "rule_men_proportion_short_tall_verticality"),
        ({"body_measurements": {"height_cm": 194}}, "rule_men_proportion_short_tall_verticality"),
        ({"contrast_level": "low"}, "rule_men_color_complexion_contrast"),
        ({"face_shape": "round"}, "rule_men_proportion_face_collar_eyewear_hats"),
    ],
)
def test_male_profile_routing(profile_patch: dict, expected_id: str):
    profile = {"sex": "male", **profile_patch}
    rules = retrieve_fashion_axioms(user_profile=profile, user_text="everyday outfit", top_k=5)
    rule_ids = [r.id for r in rules]
    assert expected_id in rule_ids


def test_male_occasion_weather_and_topic_routing():
    biz = [
        r.id
        for r in retrieve_fashion_axioms(
            user_profile={"gender": "male"},
            user_text="job interview suit",
            top_k=4,
        )
    ]
    assert "rule_men_dresscode_business_formal_interview" in biz
    assert "rule_men_color_suit_to_shoe_darkness" in biz

    bt = [r.id for r in retrieve_fashion_axioms(user_profile={"sex": "male"}, user_text="black tie tuxedo gala", top_k=4)]
    assert "rule_men_dresscode_black_white_tie" in bt
    assert "rule_men_accessories_belt_leather_metal_sync" in bt

    smart = [r.id for r in retrieve_fashion_axioms(user_profile={"sex": "male"}, user_text="business casual dinner", top_k=4)]
    assert "rule_men_dresscode_smart_business_casual" in smart
    assert "rule_men_style_odd_jacket_separates_contrast" in smart

    hot = [
        r.id
        for r in retrieve_fashion_axioms(
            user_profile={"sex": "male"},
            weather={"temp_c": 31.0, "condition": "Sunny"},
            user_text="summer office outfit",
            top_k=4,
        )
    ]
    assert "rule_weather_summer_breathability" in hot
    assert "rule_men_weather_hot_breathable_tailoring" in hot

    topics = [
        ("dress shirt collar and cuff fit", "rule_men_fit_dress_shirt_checklist"),
        ("pairing loafers or oxfords with dark jeans", "rule_men_footwear_formality_ladder"),
        ("leather shoe care with cedar shoe trees and road salt", "rule_men_maintenance_garment_shoe_care"),
        ("corporate haircut and beard neckline grooming", "rule_men_grooming_hair_beard_skin_finish"),
    ]
    for query, expected in topics:
        ids = [r.id for r in retrieve_fashion_axioms(user_profile={"sex": "male"}, user_text=query, top_k=4)]
        assert expected in ids, f"Query {query!r} missed {expected}: {ids}"


# -----------------------------------------------------------------------------
# 5. Cultural Supremacy & Prompt Budget
# -----------------------------------------------------------------------------


def test_cultural_modesty_priority_supremacy_for_gendered_profiles():
    modest_woman = [
        r.id
        for r in retrieve_fashion_axioms(
            user_profile={"sex": "female", "modesty_level": "conservative", "body_shape": "hourglass"},
            user_text="smart casual dinner",
            top_k=4,
        )
    ]
    assert modest_woman[0] == "rule_cultural_modesty_conservative"
    assert "rule_cultural_jewish_tzniut" in modest_woman

    synagogue_man = [
        r.id
        for r in retrieve_fashion_axioms(
            user_profile={"sex": "male", "body_shape": "trapezoid"},
            user_text="business suit for synagogue shabbat service",
            top_k=4,
        )
    ]
    assert "rule_cultural_jewish_shabbat" in synagogue_man
    assert "rule_cultural_jewish_synagogue_prayer" in synagogue_man


def test_gendered_prompt_budget_stays_compact():
    female_axioms = retrieve_fashion_axioms(
        user_profile={"sex": "female", "body_shape": "pear", "height_cm": 158},
        user_text="business formal interview",
        top_k=4,
    )
    female_prompt = format_rules_for_prompt(female_axioms)
    assert len(female_prompt) < 1300
    assert not any(line.endswith("...") for line in female_prompt.splitlines())

    male_axioms = retrieve_fashion_axioms(
        user_profile={"sex": "male", "body_shape": "oval", "height_cm": 168},
        user_text="job interview suit",
        top_k=4,
    )
    male_prompt = format_rules_for_prompt(male_axioms)
    assert len(male_prompt) < 1300
    assert not any(line.endswith("...") for line in male_prompt.splitlines())
