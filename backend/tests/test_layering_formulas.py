"""Unit tests for the 3 Reliable Layered Outfit Formulas & Universal Quick Rules."""
from __future__ import annotations

from app.services.fashion_rules_rag import (
    format_rules_for_prompt,
    get_all_rules,
    initialize_rules_cache,
    retrieve_fashion_axioms,
)
from app.services.gemini_stylist import GEMINI_SYSTEM_PROMPT
from app.services.keyed_prompts import (
    PROMPT_SCHEDULED_OUTFIT,
    PROMPT_STYLIST_CHAT,
    PROMPT_SUITCASE,
)
from app.services.outfit_aesthetics import (
    classify_fabric_weight,
    evaluate_outfit_aesthetics,
)
from app.services.stylist_qa_engine import check_garment_role_mismatch
from app.services.thermal_comfort import (
    is_explicit_overshirt,
    is_fitted_turtleneck_base,
    is_midlayer_outerwear,
    is_open_overshirt_midlayer_candidate,
    is_sweat_or_knit_layer,
    is_true_base_top,
)


def _garment(
    item_id: str,
    role: str,
    title: str,
    *,
    category: str | None = None,
    color: str = "navy",
    fit: str | None = None,
    material: str | None = None,
    pattern: str = "solid",
    dress_code: str = "casual",
) -> dict:
    doc = {
        "id": item_id,
        "closet_item_id": item_id,
        "role": role,
        "category": category or role,
        "title": title,
        "name": title,
        "color": color,
        "pattern": pattern,
        "dress_code": dress_code,
    }
    if fit:
        doc["fit"] = fit
    if material:
        doc["material"] = material
    return doc


def test_layering_formula_rag_rules_seeded_and_retrieved_cleanly():
    """All 4 layering formula/quick-rule axioms load cleanly, stay compact, and retrieve properly."""
    initialize_rules_cache()
    by_id = {r.id: r for r in get_all_rules()}

    expected_ids = (
        "rule_layering_formula_everyday_casual",
        "rule_layering_formula_smart_casual",
        "rule_layering_formula_cold_weather",
        "rule_layering_universal_quick_rules",
    )
    for rid in expected_ids:
        assert rid in by_id, f"Missing seed rule {rid}"
        assert len(by_id[rid].rule_statement) <= 220

    casual_axioms = retrieve_fashion_axioms(
        weather={"temp_c": 16.0, "condition": "Clear"},
        user_text="Build a layered everyday casual outfit with an overshirt",
        top_k=5,
    )
    assert any(r.id == "rule_layering_formula_everyday_casual" for r in casual_axioms)
    assert any(r.id == "rule_layering_universal_quick_rules" for r in casual_axioms)

    smart_axioms = retrieve_fashion_axioms(
        weather={"temp_c": 17.0, "condition": "Clear"},
        occasion="smart-casual",
        user_text="OCBD button-down knit and unstructured blazer",
        top_k=5,
    )
    assert any(r.id == "rule_layering_formula_smart_casual" for r in smart_axioms)

    cold_axioms = retrieve_fashion_axioms(
        weather={"temp_c": 6.0, "condition": "Cloudy"},
        user_text="cold weather turtleneck overcoat layered outfit",
        top_k=5,
    )
    assert any(r.id == "rule_layering_formula_cold_weather" for r in cold_axioms)

    formatted_formulas = format_rules_for_prompt([by_id[rid] for rid in expected_ids])
    assert not any(line.endswith("...") for line in formatted_formulas.splitlines())


def test_formula_1_everyday_casual_tee_overshirt_light_jacket():
    """Formula 1: Crewneck Tee + Open Flannel/Denim/Corduroy Overshirt + Bomber/Field Jacket passes QA & aesthetics."""
    tee = _garment("base-tee", "top", "White Cotton Crewneck Tee", category="Base Layer", color="white", fit="fitted")
    overshirt_top_cat = _garment(
        "mid-flannel",
        "outerwear",
        "Olive Flannel Corduroy Overshirt",
        category="Top",
        color="olive",
        fit="regular",
    )
    denim_shirt_base = _garment(
        "mid-denim",
        "outerwear",
        "Indigo Denim Work Shirt",
        category="Base Layer",
        color="indigo",
        fit="regular",
    )
    field_jacket = _garment(
        "outer-field",
        "outerwear",
        "Tan Canvas Field Jacket",
        category="Outer Layer / Shell",
        color="tan",
        fit="regular",
    )
    jeans = _garment("bot-jeans", "bottom", "Dark Indigo Straight Jeans", category="Bottom", color="navy", fit="regular")
    sneakers = _garment("sh-sneakers", "shoes", "White Leather Minimalist Sneakers", category="Footwear", color="white")

    assert is_explicit_overshirt(overshirt_top_cat) is True
    assert is_open_overshirt_midlayer_candidate(denim_shirt_base) is True
    assert check_garment_role_mismatch(overshirt_top_cat, "outerwear") is None
    assert check_garment_role_mismatch(denim_shirt_base, "outerwear") is None

    res_full = evaluate_outfit_aesthetics(
        [tee, overshirt_top_cat, field_jacket, jeans, sneakers],
        user_profile={"sex": "male"},
        weather={"temp_c": 16, "condition": "Clear"},
        occasion="casual",
    )
    assert res_full["is_aesthetic_pass"] is True
    assert not any(i["code"] == "fabric_weight_clash" for i in res_full["issues"])

    # Mild weather variant skipping the outer jacket (Tee + Open Overshirt only)
    res_mild = evaluate_outfit_aesthetics(
        [tee, denim_shirt_base, jeans, sneakers],
        user_profile={"sex": "male"},
        weather={"temp_c": 19, "condition": "Clear"},
        occasion="casual",
    )
    assert res_mild["is_aesthetic_pass"] is True


def test_formula_2_smart_casual_ocbd_fine_knit_unstructured_blazer():
    """Formula 2: OCBD/Poplin + Fine-Gauge Knit/Cardigan + Unstructured Blazer/Chore Coat/Suede Jacket passes aesthetics."""
    poplin = _garment("base-poplin", "top", "Crisp White Poplin Button-Down Shirt", category="Base Layer", color="white", fit="fitted", dress_code="smart-casual")
    fine_knit = _garment("mid-knit", "outerwear", "Fine-Gauge Navy Merino V-Neck Knit", category="Mid Layer", color="navy", fit="regular", dress_code="smart-casual")
    blazer = _garment("outer-blazer", "outerwear", "Unstructured Charcoal Jacket", category="Outer Layer / Shell", color="charcoal", fit="fitted", dress_code="smart-casual")
    chinos = _garment("bot-chinos", "bottom", "Khaki Slim Chinos", category="Bottom", color="khaki", fit="fitted", dress_code="smart-casual")
    loafers = _garment("sh-loafers", "shoes", "Espresso Suede Loafers", category="Footwear", color="espresso", dress_code="smart-casual")

    assert classify_fabric_weight(poplin) == 1
    assert classify_fabric_weight(fine_knit) == 2
    assert classify_fabric_weight(blazer) == 4

    res = evaluate_outfit_aesthetics(
        [poplin, fine_knit, blazer, chinos, loafers],
        user_profile={"sex": "male"},
        weather={"temp_c": 16, "condition": "Clear"},
        occasion="smart-casual",
    )
    assert res["is_aesthetic_pass"] is True
    assert not any(i["code"] == "fabric_weight_clash" for i in res["issues"])


def test_formula_3_cold_weather_fitted_turtleneck_mid_knit_overcoat():
    """Formula 3: Fitted merino/cotton turtleneck counts as a cold base top while chunky knit sweater remains mid-layer."""
    fitted_turtleneck = _garment(
        "base-turtle",
        "top",
        "Fitted Merino Wool Turtleneck",
        category="Top",
        color="black",
        fit="fitted",
    )
    mock_neck = _garment(
        "base-mock",
        "top",
        "Cotton-Blend Mock Neck",
        category="Base Layer",
        color="cream",
        fit="fitted",
    )
    chunky_turtleneck = _garment(
        "mid-chunky-turtle",
        "outerwear",
        "Chunky Cable-Knit Turtleneck Sweater",
        category="Mid Layer",
        color="camel",
        fit="oversized",
    )
    cardigan = _garment(
        "mid-cardigan",
        "outerwear",
        "Relaxed Charcoal Chunky Cardigan",
        category="Mid Layer",
        color="charcoal",
        fit="relaxed",
    )
    overcoat = _garment(
        "outer-overcoat",
        "outerwear",
        "Tailored Navy Wool Overcoat",
        category="Outer Layer / Shell",
        color="navy",
        fit="regular",
    )
    trousers = _garment("bot-wool", "bottom", "Grey Wool Flannel Trousers", category="Bottom", color="grey", fit="fitted")
    boots = _garment("sh-boots", "shoes", "Black Leather Chelsea Boots", category="Footwear", color="black")

    assert is_fitted_turtleneck_base(fitted_turtleneck) is True
    assert is_fitted_turtleneck_base(mock_neck) is True
    assert is_sweat_or_knit_layer(fitted_turtleneck) is False
    assert is_true_base_top(fitted_turtleneck) is True
    assert is_fitted_turtleneck_base(chunky_turtleneck) is False
    assert is_midlayer_outerwear(chunky_turtleneck) is True

    res = evaluate_outfit_aesthetics(
        [fitted_turtleneck, cardigan, overcoat, trousers, boots],
        user_profile={"sex": "male"},
        weather={"temp_c": 6, "condition": "Overcast"},
        occasion="smart-casual",
    )
    assert res["is_aesthetic_pass"] is True
    assert not any(i["code"] in ("missing_base_layer", "fabric_weight_clash", "color_clash") for i in res["issues"])


def test_quick_rules_thin_to_thick_hemline_and_color_anchoring():
    """Enforces thin-to-thick, hemline discipline, and 2-neutral+1-accent / tonal color anchoring."""
    # 1. Thin-to-thick violation: heavy corduroy/leather underneath crisp poplin shirt
    heavy_inner = _garment("t-cord", "top", "Heavy Corduroy Shirt", category="Base Layer", color="tan", fit="fitted")
    light_outer = _garment("ow-poplin", "outerwear", "Crisp Poplin Wind Shirt", category="Outerwear", color="white", fit="regular")
    jeans = _garment("b-jeans", "bottom", "Black Chinos", category="Bottom", color="black")
    boots = _garment("s-boots", "shoes", "Black Boots", category="Footwear", color="black")
    w_res = evaluate_outfit_aesthetics(
        [heavy_inner, light_outer, jeans, boots],
        user_profile={"sex": "male"},
        weather={"temp_c": 18, "condition": "Clear"},
    )
    assert any(i["code"] == "fabric_weight_clash" for i in w_res["issues"])

    # 2. Hemline discipline: longline untucked tunic under cropped bomber jacket
    long_inner = _garment("t-long", "top", "Longline Untucked Knit Tunic", category="Base Layer", color="white", fit="fitted")
    cropped_outer = _garment("ow-crop", "outerwear", "Cropped Navy Bomber Jacket", category="Outer Layer / Shell", color="navy", fit="regular")
    h_res = evaluate_outfit_aesthetics(
        [long_inner, cropped_outer, jeans, boots],
        user_profile={"sex": "male"},
        weather={"temp_c": 18, "condition": "Clear"},
    )
    assert any(i["code"] == "hemline_discipline_clash" for i in h_res["issues"])

    # Cropped bolero over a full-body dress must NOT trigger hemline_discipline_clash
    dress = _garment("dr-silk", "dress", "Longline Navy Evening Dress", category="Full Body", color="navy", fit="fitted")
    d_res = evaluate_outfit_aesthetics(
        [dress, cropped_outer, boots],
        user_profile={"sex": "female"},
        weather={"temp_c": 18, "condition": "Clear"},
    )
    assert not any(i["code"] == "hemline_discipline_clash" for i in d_res["issues"])

    # 3. Color anchoring: tonal shades pass, multi-layer 2+ accents with <2 neutrals clash
    tonal_res = evaluate_outfit_aesthetics(
        [
            _garment("t-sky", "top", "Sky Blue Crewneck Tee", category="Base Layer", color="sky blue", fit="fitted"),
            _garment("ow-cobalt", "outerwear", "Cobalt Cardigan", category="Mid Layer", color="cobalt", fit="regular"),
            _garment("b-navy", "bottom", "Royal Blue Trousers", category="Bottom", color="royal blue", fit="fitted"),
            _garment("s-white", "shoes", "White Sneakers", category="Footwear", color="white"),
        ],
        user_profile={"sex": "male"},
        weather={"temp_c": 18, "condition": "Clear"},
    )
    assert not any(i["code"] == "color_clash" for i in tonal_res["issues"])

    busy_res = evaluate_outfit_aesthetics(
        [
            _garment("t-red", "top", "Red Crewneck Tee", category="Base Layer", color="red", fit="fitted"),
            _garment("ow-emerald", "outerwear", "Emerald Cardigan", category="Mid Layer", color="emerald", fit="regular"),
            _garment("b-mustard", "bottom", "Mustard Chinos", category="Bottom", color="mustard", fit="fitted"),
            _garment("s-black", "shoes", "Black Sneakers", category="Footwear", color="black"),
        ],
        user_profile={"sex": "male"},
        weather={"temp_c": 18, "condition": "Clear"},
    )
    assert any(i["code"] == "color_clash" for i in busy_res["issues"])


def test_prompts_embed_layering_formulas_and_quick_rules():
    """System prompts include all 3 formulas and the 3 quick rules."""
    for prompt_text in (GEMINI_SYSTEM_PROMPT, PROMPT_STYLIST_CHAT):
        assert "Everyday Casual" in prompt_text
        assert "Smart Casual" in prompt_text
        assert "Cold Weather" in prompt_text
        assert "thin-to-thick" in prompt_text.lower()
        assert "hemline discipline" in prompt_text.lower()
        assert "tonal shades" in prompt_text.lower()

    assert "thin-to-thick" in PROMPT_SCHEDULED_OUTFIT.lower()
    assert "hemline discipline" in PROMPT_SCHEDULED_OUTFIT.lower()
    assert "3-layer discipline" in PROMPT_SUITCASE.lower()
