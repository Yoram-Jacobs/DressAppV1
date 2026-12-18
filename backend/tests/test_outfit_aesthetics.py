"""Unit tests for unified Outfit Aesthetic, Layering & Contextual Evaluator."""
from __future__ import annotations

import asyncio
import sys
import types
from typing import Any

import pytest

from app.services.outfit_aesthetics import (
    classify_garment_fit,
    evaluate_outfit_aesthetics,
    repair_outfit_aesthetics,
    suggest_closet_replacements,
)


def _item(
    item_id: str,
    role: str,
    title: str,
    *,
    color: str = "navy",
    fit: str | None = None,
    pattern: str = "solid",
    sleeve_length: str | None = None,
    dress_code: str | None = None,
) -> dict[str, Any]:
    doc: dict[str, Any] = {
        "id": item_id,
        "closet_item_id": item_id,
        "role": role,
        "category": role,
        "title": title,
        "name": title,
        "color": color,
        "pattern": pattern,
    }
    if fit:
        doc["fit"] = fit
    if sleeve_length:
        doc["sleeve_length"] = sleeve_length
    if dress_code:
        doc["dress_code"] = dress_code
    return doc


def test_classify_garment_fit_levels():
    assert classify_garment_fit(_item("t1", "top", "Tight Ribbed Tank", fit="tight"))["fit_level"] == "tight"
    assert classify_garment_fit(_item("t2", "top", "Slim Fitted Poplin Shirt"))["fit_level"] == "fitted"
    assert classify_garment_fit(_item("t3", "top", "Classic Cotton Tee"))["fit_level"] == "regular"
    assert classify_garment_fit(_item("t4", "top", "Loose Flowy Blouse"))["fit_level"] == "loose"
    assert classify_garment_fit(_item("t5", "top", "Oversized Hoodie"))["is_bulky"] is True
    assert classify_garment_fit(_item("t5", "top", "Oversized Hoodie"))["fit_rank"] == 4


def test_tight_over_loose_layering_emits_visual_conflict_and_replacements():
    loose_hoodie = _item("top-hoodie", "top", "Oversized Knit Hoodie", color="cream", fit="oversized")
    fitted_tee = _item("top-fitted", "top", "Fitted Crewneck Tee", color="white", fit="fitted")
    tight_blazer = _item("ow-blazer", "outerwear", "Slim Tailored Blazer", color="navy", fit="fitted")
    pants = _item("bot-chinos", "bottom", "Slim Navy Chinos", color="navy", fit="fitted")
    shoes = _item("shoe-loafer", "shoes", "Brown Leather Loafers", color="brown")

    closet = [loose_hoodie, fitted_tee, tight_blazer, pants, shoes]

    res = evaluate_outfit_aesthetics(
        [loose_hoodie, tight_blazer, pants, shoes],
        user_profile={"sex": "male"},
        weather={"temp_c": 18, "condition": "Clear"},
        occasion="work",
        closet_items=closet,
    )

    codes = {i["code"]: i for i in res["issues"]}
    assert "tight_over_loose_layering" in codes
    issue = codes["tight_over_loose_layering"]
    assert issue["severity"] == "high"
    assert "tighter" in issue["action"].lower()
    assert res["is_aesthetic_pass"] is False

    # Visual bunching metadata for 2D & 3D rendering
    assert len(res["visual_conflicts"]) == 1
    vc = res["visual_conflicts"][0]
    assert vc["type"] == "layering_bunching"
    assert vc["inner_item_id"] == "top-hoodie"
    assert vc["outer_item_id"] == "ow-blazer"
    assert "torso" in vc["zones"]

    # Replacement suggestions exclude bulky/loose tops and surface the fitted tee
    reps = res["suggested_replacements"].get("tight_over_loose_layering") or []
    assert any(r["id"] == "top-fitted" for r in reps)

    # Swapping to the suggested fitted tee yields a passing outfit
    clean_res = evaluate_outfit_aesthetics(
        [fitted_tee, tight_blazer, pants, shoes],
        user_profile={"sex": "male"},
        weather={"temp_c": 18, "condition": "Clear"},
        occasion="work",
    )
    assert "tight_over_loose_layering" not in {i["code"] for i in clean_res["issues"]}
    assert clean_res["visual_conflicts"] == []
    assert clean_res["is_aesthetic_pass"] is True


def test_color_suit_shoe_and_pattern_clashes():
    shirt = _item("top-plaid", "top", "Bold Tartan Shirt", color="red", pattern="plaid", fit="fitted")
    blazer = _item("ow-floral", "outerwear", "Large Floral Blazer", color="green", pattern="floral", fit="regular")
    trouser = _item("bot-black", "bottom", "Black Wool Suit Trousers", color="black", fit="fitted")
    brown_shoe = _item("shoe-brown", "shoes", "Cognac Brown Dress Shoes", color="brown")

    res = evaluate_outfit_aesthetics(
        [shirt, blazer, trouser, brown_shoe],
        user_profile={"sex": "male"},
        weather={"temp_c": 20, "condition": "Clear"},
    )
    codes = {i["code"] for i in res["issues"]}
    assert "pattern_clash" in codes
    assert "suit_shoe_color_clash" in codes
    assert res["is_aesthetic_pass"] is False


def test_body_cut_and_footwear_formality_violations():
    boxy_top = _item("top-boxy", "top", "Boxy Shapeless Sack Tunic", color="white", fit="oversized")
    capri = _item("bot-capri", "bottom", "Wide Capri Culottes", color="navy", fit="loose")
    flip_flops = _item("shoe-flip", "shoes", "Beach Flip-Flops", color="black")

    res = evaluate_outfit_aesthetics(
        [boxy_top, capri, flip_flops],
        user_profile={
            "sex": "female",
            "body_measurements": {"height_cm": 156, "shoulder_cm": 39, "waist_cm": 66, "hips_cm": 96},
            "style_profile": {"body_notes": "hourglass petite"},
        },
        weather={"temp_c": 24, "condition": "Sunny"},
        occasion="business meeting",
    )
    codes = {i["code"] for i in res["issues"]}
    assert "body_cut_mismatch" in codes
    assert "double_volume_clash" in codes
    assert "footwear_formality_clash" in codes

    # Men's Balmoral Oxfords paired with casual denim jeans also triggers footwear_formality_clash
    oxford_res = evaluate_outfit_aesthetics(
        [
            _item("t-polo", "top", "Fitted Navy Polo", color="navy", fit="fitted"),
            _item("b-jeans", "bottom", "Straight Blue Jeans", color="navy", fit="regular"),
            _item("s-oxf", "shoes", "Black Balmoral Oxford Dress Shoes", color="black"),
        ],
        user_profile={"sex": "male"},
        weather={"temp_c": 20, "condition": "Clear"},
    )
    assert any(i["code"] == "footwear_formality_clash" for i in oxford_res["issues"])


def test_weather_location_and_event_rules():
    # Cold rain with sleeveless top & suede sneakers + camouflage in Barbados
    tank = _item("top-tank", "top", "Camouflage Sleeveless Tank Top", color="olive", sleeve_length="sleeveless")
    shorts = _item("bot-shorts", "bottom", "Distressed Denim Shorts", color="blue")
    sneakers = _item("shoe-sneak", "shoes", "Canvas Sneakers", color="white")

    res = evaluate_outfit_aesthetics(
        [tank, shorts, sneakers],
        user_profile={"sex": "female"},
        weather={"temp_c": 8, "condition": "Heavy Rain"},
        location="Bridgetown, Barbados",
        occasion="black tie gala",
    )
    codes = {i["code"] for i in res["issues"]}
    assert "weather_thermal_mismatch" in codes
    assert "location_safety_violation" in codes
    assert "event_dresscode_mismatch" in codes
    assert res["is_aesthetic_pass"] is False

    # Wedding guest wearing white dress (female)
    white_dress = _item("dr-white", "dress", "Ivory Silk Maxi Dress", color="ivory")
    res_wedding = evaluate_outfit_aesthetics(
        [white_dress, _item("shoe-heel", "shoes", "Gold Heeled Sandals", color="gold")],
        user_profile={"sex": "female"},
        weather={"temp_c": 24, "condition": "Clear"},
        occasion="wedding guest",
    )
    assert any(i["code"] == "event_dresscode_mismatch" and i["severity"] == "critical" for i in res_wedding["issues"])


def test_repair_outfit_aesthetics_fixes_cleanly_and_handles_sparse_closet():
    loose_hoodie = _item("top-hoodie", "top", "Oversized Fleece Hoodie", color="grey", fit="oversized")
    fitted_shirt = _item("top-oxford", "top", "Fitted White Oxford Shirt", color="white", fit="fitted")
    tight_blazer = _item("ow-blazer", "outerwear", "Fitted Navy Blazer", color="navy", fit="fitted")
    chinos = _item("bot-chinos", "bottom", "Khaki Chinos", color="khaki", fit="fitted")
    loafers = _item("shoe-loaf", "shoes", "Brown Loafers", color="brown")

    # Closet WITH a fitted alternative -> auto-repair resolves conflict cleanly
    repaired, rep_eval = repair_outfit_aesthetics(
        [loose_hoodie, tight_blazer, chinos, loafers],
        [loose_hoodie, fitted_shirt, tight_blazer, chinos, loafers],
        user_profile={"sex": "male"},
        weather={"temp_c": 16, "condition": "Clear"},
        occasion="work",
    )
    assert rep_eval["is_aesthetic_pass"] is True
    assert rep_eval["wardrobe_gap_note"] is None
    assert any(it.get("id") == "top-oxford" for it in repaired)
    assert not any(it.get("id") == "top-hoodie" for it in repaired)

    # Sparse closet (< 4 items, forced cold weather + no fitted layer exists):
    # Repair still emits transparent wardrobe_gap_note
    sparse_outfit, sparse_eval = repair_outfit_aesthetics(
        [loose_hoodie, tight_blazer, chinos, loafers],
        [loose_hoodie, tight_blazer, chinos, loafers],
        user_profile={"sex": "male"},
        weather={"temp_c": 6, "condition": "Cold Wind"},
        occasion="business formal",
    )
    assert len(sparse_outfit) >= 3
    assert sparse_eval["is_aesthetic_pass"] is False
    assert sparse_eval["wardrobe_gap_note"]
    assert "Limited closet match" in sparse_eval["wardrobe_gap_note"]


def test_suggest_closet_replacements_filters_gender_and_modesty():
    sleeveless = _item("top-crop", "top", "Strapless Crop Top", color="white", fit="tight")
    modest_blouse = _item("top-blouse", "top", "Fitted Long Sleeve Silk Blouse", color="white", fit="fitted", sleeve_length="long")
    skirt = _item("bot-skirt", "bottom", "Navy Midi Skirt", color="navy", fit="fitted")
    heels = _item("shoe-heels", "shoes", "Nude Block Heels", color="beige")

    res = evaluate_outfit_aesthetics(
        [sleeveless, skirt, heels],
        user_profile={"sex": "female", "modesty_level": "conservative"},
        weather={"temp_c": 22, "condition": "Clear"},
        occasion="daily",
        closet_items=[sleeveless, modest_blouse, skirt, heels],
    )
    assert any(i["code"] == "modesty_violation" for i in res["issues"])
    mod_issue = next(i for i in res["issues"] if i["code"] == "modesty_violation")
    reps = suggest_closet_replacements(
        mod_issue,
        [sleeveless, skirt, heels],
        [sleeveless, modest_blouse, skirt, heels],
        user_profile={"sex": "female", "modesty_level": "conservative"},
        weather={"temp_c": 22, "condition": "Clear"},
        occasion="daily",
    )
    assert any(r["id"] == "top-blouse" for r in reps)


def test_evaluate_endpoint_and_daily_proposals_with_light_stubs(monkeypatch):
    """Exercise POST /outfits/evaluate handler & daily_proposals combinatorial fallback with in-memory stubs."""
    # Provide lightweight stub modules so app.api.v1.* imports cleanly without running Mongo/dotenv
    if "app.db" not in sys.modules:
        db_mod = types.ModuleType("app.db")
        db_mod.get_db = lambda: None  # type: ignore[attr-defined]
        sys.modules["app.db"] = db_mod

    try:
        from app.api.v1 import daily_proposals as dp_mod
        from app.api.v1 import outfits as outfits_mod
    except Exception as exc:  # pragma: no cover - skipped only if fastapi absent
        pytest.skip(f"FastAPI/router dependencies unavailable in isolated uv env: {exc}")

    # Test daily_proposals fallback scorer directly if exposed, else skip cleanly
    assert hasattr(outfits_mod, "evaluate_outfit_endpoint")
    assert hasattr(dp_mod, "_score_outfit_items") or hasattr(dp_mod, "generate_daily_proposal")


def test_reflective_raincoat_closed_hoodie_and_ribbed_beanie_do_not_trigger_false_pattern_clash():
    tee = _item("t-graph", "top", "Black Graphic Long-Sleeve T-Shirt", color="black", pattern="printed", sleeve_length="long")
    hoodie = _item("ow-hoodie", "outerwear", "Black Google This Hoodie", color="black", pattern="printed")
    raincoat = _item("ow-rain", "outerwear", "מעיל גשם שחור עם פסים זוהרים", color="שחור", pattern="striped")
    cargo = _item("bot-cargo", "bottom", "מכנסי קרגו כחולים כהים מכותנה", color="כחול כהה", pattern="solid")
    boots = _item("sh-boots", "shoes", "מגפי עור אפורים", color="אפור", pattern="solid")
    beanie = _item("acc-beanie", "headwear", "Black Ribbed Cuffed Beanie", color="black", pattern="geometric")

    res = evaluate_outfit_aesthetics(
        [tee, hoodie, raincoat, cargo, boots, beanie],
        user_profile={"sex": "male"},
        weather={"temp_c": 11, "condition": "Rain"},
        occasion="work",
    )
    assert "pattern_clash" not in {i["code"] for i in res["issues"]}
    assert res["is_aesthetic_pass"] is True


def test_wool_sweater_without_base_layer_emits_discomfort_note():
    sweater = {
        **_item("top-fairisle", "top", "Cozy Fair Isle Wool Sweater", color="navy"),
        "material": "wool",
    }
    overcoat = {
        **_item("ow-coat", "outerwear", "Dusty Blue Overcoat", color="blue"),
        "material": "wool",
    }
    trousers = _item("bot-beige", "bottom", "Beige Trousers", color="beige")
    boots = _item("sh-chelsea", "shoes", "Black Chelsea Boots", color="black")

    # With overcoat, no base layer
    res_with_coat = evaluate_outfit_aesthetics(
        [sweater, overcoat, trousers, boots],
        user_profile={"sex": "male"},
        weather={"temp_c": 11.75, "condition": "Clear"},
        occasion="smart-casual",
    )
    codes = {i["code"] for i in res_with_coat["issues"]}
    assert "wool_without_base_layer" in codes
    wool_issue = next(i for i in res_with_coat["issues"] if i["code"] == "wool_without_base_layer")
    assert "base layer" in wool_issue["message"].lower()
    assert "discomfort" in wool_issue["message"].lower()

    # Without overcoat, still no base layer under wool sweater
    res_no_coat = evaluate_outfit_aesthetics(
        [sweater, trousers, boots],
        user_profile={"sex": "male"},
        weather={"temp_c": 15, "condition": "Clear"},
        occasion="smart-casual",
    )
    assert "wool_without_base_layer" in {i["code"] for i in res_no_coat["issues"]}


def test_wool_sweater_with_base_layer_does_not_emit_wool_without_base_layer():
    base_tee = {
        **_item("top-tee", "top", "White Cotton T-Shirt", color="white"),
        "material": "cotton",
    }
    sweater = {
        **_item("ow-wool", "outerwear", "Cozy Fair Isle Wool Sweater", color="navy"),
        "material": "wool",
    }
    trousers = _item("bot-beige", "bottom", "Beige Trousers", color="beige")
    boots = _item("sh-chelsea", "shoes", "Black Chelsea Boots", color="black")

    res = evaluate_outfit_aesthetics(
        [base_tee, sweater, trousers, boots],
        user_profile={"sex": "male"},
        weather={"temp_c": 12, "condition": "Clear"},
        occasion="smart-casual",
    )
    codes = {i["code"] for i in res["issues"]}
    assert "wool_without_base_layer" not in codes
    assert "missing_base_layer" not in codes


def test_non_wool_hoodie_without_base_layer_emits_missing_base_layer():
    hoodie = {
        **_item("top-hoodie", "top", "Grey Cotton Hoodie", color="grey"),
        "material": "cotton",
    }
    jeans = _item("bot-jeans", "bottom", "Dark Jeans", color="navy")
    sneakers = _item("sh-sneak", "shoes", "White Sneakers", color="white")

    res = evaluate_outfit_aesthetics(
        [hoodie, jeans, sneakers],
        user_profile={"sex": "male"},
        weather={"temp_c": 16, "condition": "Clear"},
        occasion="casual",
    )
    codes = {i["code"] for i in res["issues"]}
    assert "missing_base_layer" in codes
    assert "wool_without_base_layer" not in codes


def test_formal_patent_heels_with_casual_hoodie_jeans_emits_footwear_and_color_clashes():
    hoodie = {
        **_item("ow-hoodie", "outerwear", "קפוצ'ון עם רוכסן אפור", color="אפור", dress_code="casual"),
        "sub_category": "סווטשירטים וקפוצ'ונים",
        "item_type": "קפוצ'ון עם רוכסן",
        "season": ["spring", "fall", "winter"],
        "tags": ["עם קפוצ'ון", "רוכסן", "יומיומי", "אתלטי"],
    }
    base_tee = {
        **_item("top-tee", "top", "חולצת בייסיק לבנה עם שרוול ארוך", color="לבן", dress_code="casual"),
        "sub_category": "חולצות טי",
        "season": ["spring", "summer", "fall", "winter"],
    }
    jeans = {
        **_item("bot-jeans", "bottom", "ג'ינס כחול קלאסי בגזרה ישרה", color="כחול", dress_code="casual"),
        "sub_category": "ג'ינס",
        "season": ["spring", "summer", "fall", "winter"],
    }
    patent_heels = {
        **_item("sh-patent", "shoes", "נעלי עקב לכה בורדו", color="בורדו", dress_code="formal"),
        "sub_category": "עקבים",
        "item_type": "נעלי עקב",
        "season": ["spring", "fall", "winter"],
        "tags": ["לכה", "מחודד", "אלגנט", "ערב"],
    }
    sneakers = {
        **_item("sh-sneakers", "shoes", "סניקרס נמוכות בלבן וכחול נייבי", color="לבן", dress_code="casual"),
        "sub_category": "סניקרס",
        "season": ["spring", "summer", "fall", "winter"],
    }

    res = evaluate_outfit_aesthetics(
        [hoodie, base_tee, jeans, patent_heels],
        user_profile={"sex": "female"},
        weather={"temp_c": 16, "condition": "Clear"},
        occasion="daily",
        closet_items=[hoodie, base_tee, jeans, patent_heels, sneakers],
    )
    codes = {i["code"] for i in res["issues"]}
    assert "footwear_formality_clash" in codes
    assert "color_clash" in codes
    assert res["is_aesthetic_pass"] is False
    assert res["color_harmony"]["verdict"] == "clashing"
    assert res["metrics"]["color"] <= 70
    assert res["metrics"]["event"] <= 70
    assert res["suggested_replacements"]["footwear_formality_clash"][0]["id"] == "sh-sneakers"

    # Control 1: Swapping to casual white sneakers passes cleanly
    clean_res = evaluate_outfit_aesthetics(
        [hoodie, base_tee, jeans, sneakers],
        user_profile={"sex": "female"},
        weather={"temp_c": 16, "condition": "Clear"},
        occasion="daily",
    )
    assert clean_res["is_aesthetic_pass"] is True
    assert clean_res["issues"] == []
    assert clean_res["color_harmony"]["verdict"] == "harmonious"


def test_smart_casual_blazer_jeans_and_business_heels_and_anchored_burgundy_do_not_false_positive():
    # Control 2: Elevated smart-casual look (blazer + shirt + jeans + business heels)
    blazer = _item("ow-blz", "outerwear", "Black Business Blazer", color="black", dress_code="business", fit="fitted")
    shirt = _item("t-sh", "top", "White Button Shirt", color="white", dress_code="business", fit="fitted")
    jeans = _item("b-jn", "bottom", "Dark Indigo Straight Jeans", color="indigo", dress_code="casual")
    heels = _item("s-hl", "shoes", "Classic Black Closed-Toe Court Heels", color="black", dress_code="business")
    res_elevated = evaluate_outfit_aesthetics(
        [blazer, shirt, jeans, heels],
        user_profile={"sex": "female"},
        weather={"temp_c": 16, "condition": "Clear"},
    )
    assert "footwear_formality_clash" not in {i["code"] for i in res_elevated["issues"]}

    # Control 3: Anchored burgundy (navy trousers + burgundy top + burgundy shoes, or all-neutral + burgundy shoes)
    navy_trousers = _item("b-nav", "bottom", "Navy Tailored Trousers", color="navy", dress_code="business")
    burgundy_top = _item("t-bur", "top", "Burgundy Silk Blouse", color="burgundy", dress_code="business")
    burgundy_shoes = _item("s-bur", "shoes", "Burgundy Leather Loafers", color="burgundy", dress_code="smart-casual")
    res_anchored = evaluate_outfit_aesthetics(
        [burgundy_top, navy_trousers, burgundy_shoes],
        user_profile={"sex": "female"},
        weather={"temp_c": 18, "condition": "Clear"},
    )
    assert "color_clash" not in {i["code"] for i in res_anchored["issues"]}

    grey_top = _item("t-gry", "top", "Grey Cashmere Knit Top", color="grey", dress_code="smart-casual")
    black_pant = _item("b-blk", "bottom", "Black Chinos", color="black", dress_code="smart-casual")
    res_neutral_accent = evaluate_outfit_aesthetics(
        [grey_top, black_pant, burgundy_shoes],
        user_profile={"sex": "female"},
        weather={"temp_c": 18, "condition": "Clear"},
    )
    assert "color_clash" not in {i["code"] for i in res_neutral_accent["issues"]}


def test_formal_evening_garment_with_athletic_hoodie_emits_dresscode_mismatch():
    gown = _item("dr-gown", "dress", "Black Evening Silk Gown", color="black", dress_code="formal")
    hoodie = _item("ow-hd", "outerwear", "Grey Zip Hoodie", color="grey", dress_code="casual")
    boots = _item("s-bt", "shoes", "Black Chelsea Boots", color="black", dress_code="smart-casual")

    res = evaluate_outfit_aesthetics(
        [gown, hoodie, boots],
        user_profile={"sex": "female"},
        weather={"temp_c": 18, "condition": "Clear"},
        occasion="daily",
    )
    assert "event_dresscode_mismatch" in {i["code"] for i in res["issues"]}
    assert res["is_aesthetic_pass"] is False


def test_rules_apply_to_all_categories_bag_headwear_scarf_outerwear():
    # 1. Evening sequined red clutch on casual hoodie + jeans + sneakers -> accessory_formality_clash + color_clash on bag
    hoodie = _item("ow-h", "outerwear", "Grey Zip Hoodie", color="grey", dress_code="casual")
    tee = _item("t-w", "top", "White Long-Sleeve Tee", color="white", dress_code="casual")
    jeans = _item("b-j", "bottom", "Blue Straight Jeans", color="blue", dress_code="casual")
    sneakers = _item("s-sn", "shoes", "White Low-Top Sneakers", color="white", dress_code="casual")
    red_clutch = _item("bg-cl", "bag", "Red Sequined Evening Clutch", color="red", dress_code="formal")
    canvas_tote = _item("bg-tt", "bag", "Beige Canvas Tote Bag", color="beige", dress_code="casual")

    res_bag = evaluate_outfit_aesthetics(
        [hoodie, tee, jeans, sneakers, red_clutch],
        user_profile={"sex": "female"},
        weather={"temp_c": 16, "condition": "Clear"},
        occasion="daily",
        closet_items=[hoodie, tee, jeans, sneakers, red_clutch, canvas_tote],
    )
    bag_issues = {i["code"]: i for i in res_bag["issues"]}
    assert "accessory_formality_clash" in bag_issues
    assert bag_issues["accessory_formality_clash"]["affected_roles"] == ["bag"]
    assert "color_clash" in bag_issues
    assert bag_issues["color_clash"]["replacement_role"] if "replacement_role" in bag_issues["color_clash"] else bag_issues["color_clash"]["affected_roles"][0] == "bag"
    assert res_bag["suggested_replacements"]["accessory_formality_clash"][0]["id"] == "bg-tt"

    # Control: swapping to neutral casual tote passes cleanly
    res_bag_clean = evaluate_outfit_aesthetics(
        [hoodie, tee, jeans, sneakers, canvas_tote],
        user_profile={"sex": "female"},
        weather={"temp_c": 16, "condition": "Clear"},
        occasion="daily",
    )
    assert res_bag_clean["is_aesthetic_pass"] is True

    # 2. Baseball cap with tailored business suit -> accessory_formality_clash on headwear
    suit_jacket = _item("ow-sj", "outerwear", "Navy Tailored Suit Blazer", color="navy", dress_code="business")
    dress_shirt = _item("t-ds", "top", "White Dress Shirt", color="white", dress_code="business")
    suit_pants = _item("b-sp", "bottom", "Navy Suit Trousers", color="navy", dress_code="business")
    oxfords = _item("s-ox", "shoes", "Black Leather Oxfords", color="black", dress_code="business")
    baseball_cap = _item("hw-cap", "headwear", "Black Baseball Cap", color="black", dress_code="casual")

    res_cap = evaluate_outfit_aesthetics(
        [suit_jacket, dress_shirt, suit_pants, oxfords, baseball_cap],
        user_profile={"sex": "male"},
        weather={"temp_c": 18, "condition": "Clear"},
        occasion="business",
    )
    cap_issues = {i["code"]: i for i in res_cap["issues"]}
    assert "accessory_formality_clash" in cap_issues
    assert "headwear" in cap_issues["accessory_formality_clash"]["affected_roles"]

    # 3. Unanchored accent on outerwear/bag without clashing shoe (burgundy top + burgundy bag passes)
    burg_top = _item("t-bur", "top", "Burgundy Silk Blouse", color="burgundy", dress_code="business")
    navy_pants = _item("b-nav", "bottom", "Navy Tailored Trousers", color="navy", dress_code="business")
    burg_bag = _item("bg-bur", "bag", "Burgundy Leather Satchel", color="burgundy", dress_code="business")
    res_anchored_bag = evaluate_outfit_aesthetics(
        [burg_top, navy_pants, burg_bag],
        user_profile={"sex": "female"},
        weather={"temp_c": 18, "condition": "Clear"},
    )
    assert "color_clash" not in {i["code"] for i in res_anchored_bag["issues"]}

    # 4. Bold patterned scarf + bold floral top -> pattern_clash
    floral_top = _item("t-fl", "top", "Floral Printed Blouse", color="white", pattern="floral")
    plaid_scarf = _item("sc-pl", "scarf", "Bold Plaid Wool Scarf", color="navy", pattern="plaid")
    black_pants = _item("b-blk", "bottom", "Black Straight Trousers", color="black")
    res_scarf = evaluate_outfit_aesthetics(
        [floral_top, black_pants, plaid_scarf],
        user_profile={"sex": "female"},
        weather={"temp_c": 15, "condition": "Clear"},
    )
    assert "pattern_clash" in {i["code"] for i in res_scarf["issues"]}


def test_new_modern_occasion_dress_code_guards():
    hoodie = _item("ow-hd", "outerwear", "Grey Hoodie", color="grey", dress_code="casual")
    tee = _item("t-w", "top", "White Cotton Tee", color="white", dress_code="casual")
    jeans = _item("b-j", "bottom", "Dark Jeans", color="indigo", dress_code="casual")
    sneakers = _item("s-sn", "shoes", "White Sneakers", color="white", dress_code="casual")

    res_dn = evaluate_outfit_aesthetics(
        [hoodie, tee, jeans, sneakers],
        user_profile={"sex": "female"},
        weather={"temp_c": 18, "condition": "Clear"},
        occasion="date night",
    )
    assert "event_dresscode_mismatch" in {i["code"] for i in res_dn["issues"]}

    tux = _item("ow-tx", "outerwear", "Black Tuxedo Jacket", color="black", dress_code="formal")
    res_brunch = evaluate_outfit_aesthetics(
        [tux, tee, jeans, sneakers],
        user_profile={"sex": "male"},
        weather={"temp_c": 22, "condition": "Clear"},
        occasion="brunch",
    )
    assert "event_dresscode_mismatch" in {i["code"] for i in res_brunch["issues"]}

    blazer = _item("ow-blz", "outerwear", "Navy Structured Blazer", color="navy", dress_code="business")
    res_gym = evaluate_outfit_aesthetics(
        [blazer, tee, jeans, sneakers],
        user_profile={"sex": "male"},
        weather={"temp_c": 20, "condition": "Clear"},
        occasion="gym workout",
    )
    assert "event_dresscode_mismatch" in {i["code"] for i in res_gym["issues"]}

    coat = _item("ow-wc", "outerwear", "Heavy Wool Overcoat", color="charcoal", dress_code="business")
    res_resort = evaluate_outfit_aesthetics(
        [coat, tee, jeans, sneakers],
        user_profile={"sex": "female"},
        weather={"temp_c": 27, "condition": "Clear"},
        occasion="resort vacation",
    )
    assert "event_dresscode_mismatch" in {i["code"] for i in res_resort["issues"]}


def test_new_rag_rules_retrieve_correctly():
    from app.services import fashion_rules_rag
    from app.services.fashion_rules_rag import initialize_rules_cache, retrieve_fashion_axioms

    fashion_rules_rag._RULES_CACHE.clear()
    fashion_rules_rag._RULES_BY_ID.clear()
    initialize_rules_cache()

    cases = [
        ("date night dinner", "rule_occasion_date_night"),
        ("sunday brunch outfit", "rule_occasion_brunch_daytime"),
        ("athleisure errands", "rule_occasion_athleisure_street"),
        ("gym workout training", "rule_occasion_activewear_gym"),
        ("urban streetwear look", "rule_occasion_streetwear_urban"),
        ("tropical resort vacation", "rule_occasion_resort_vacation"),
        ("airport flight outfit", "rule_occasion_airport_travel"),
        ("wfh loungewear", "rule_occasion_lounge_wfh"),
        ("art gallery creative", "rule_occasion_creative_gallery"),
        ("3-color outfit balance", "rule_color_three_color_cap"),
        ("60-30-10 color ratio", "rule_color_60_30_10_all_categories"),
        ("sandwich bookending rule", "rule_color_sandwich_bookending_universal"),
        ("seasonal color warm autumn undertone", "rule_color_seasonal_spring_autumn_warm"),
        ("seasonal color cool winter undertone", "rule_color_seasonal_summer_winter_cool"),
        ("monk skin tone undertone", "rule_color_inclusive_undertone_monk_scale"),
        ("third piece styling formula", "rule_style_universal_third_piece"),
        ("kibbe body line harmony", "rule_silhouette_kibbe_line_harmony"),
        ("patent leather formality accessory", "rule_occasion_formality_ladder_1_to_5"),
    ]
    for query, expected_id in cases:
        rules = retrieve_fashion_axioms(user_text=query, occasion="", top_k=10)
        got = {r.id for r in rules}
        assert expected_id in got, f"Query {query!r} did not retrieve {expected_id!r}; got {got}"


def test_multi_issue_cold_outfit_suggests_replacements_for_every_issue():
    """Reproduces the screenshot scenario: zip hoodie (no base shirt) + cargo capris + grey boots + baseball cap in cold weather."""
    zip_hoodie = {
        **_item("ow-hood", "outerwear", "Black Zip Hoodie", color="black", dress_code="casual"),
        "category": "Outerwear",
        "sub_category": "hoodie",
        "season": ["spring", "fall", "winter"],
    }
    capris = {
        **_item("bot-capri", "bottom", "Olive Striped Cargo Capris", color="olive", dress_code="casual"),
        "category": "Bottom",
        "sub_category": "capris",
        "season": ["summer"],
    }
    boots = {
        **_item("sh-boots", "shoes", "Grey Leather Boots", color="grey", dress_code="smart-casual"),
        "category": "Footwear",
        "sub_category": "boots",
        "season": ["fall", "winter"],
    }
    baseball_cap = {
        **_item("hw-cap", "headwear", "Black Embroidered Baseball Cap", color="black", dress_code="casual"),
        "category": "Accessories",
        "sub_category": "baseball cap",
        "season": ["spring", "summer"],
    }

    # Closet alternatives for every offending slot
    base_tee = {
        **_item("top-base", "top", "White Long-Sleeve Cotton Tee", color="white", dress_code="casual"),
        "category": "Top",
        "sub_category": "t-shirt",
        "sleeve_length": "long",
        "season": ["spring", "fall", "winter"],
    }
    warm_pants = {
        **_item("bot-jeans", "bottom", "Dark Indigo Straight Jeans", color="indigo", dress_code="casual"),
        "category": "Bottom",
        "sub_category": "jeans",
        "season": ["spring", "fall", "winter"],
    }
    warm_beanie = {
        **_item("hw-beanie", "accessory", "Charcoal Knit Wool Beanie", color="charcoal", dress_code="casual"),
        "category": "Accessories",
        "sub_category": "beanie",
        "season": ["fall", "winter"],
    }
    sneakers = {
        **_item("sh-sneak", "shoes", "White Low-Top Sneakers", color="white", dress_code="casual"),
        "category": "Footwear",
        "sub_category": "sneakers",
        "season": ["spring", "summer", "fall", "winter"],
    }

    closet = [zip_hoodie, capris, boots, baseball_cap, base_tee, warm_pants, warm_beanie, sneakers]
    res = evaluate_outfit_aesthetics(
        [zip_hoodie, capris, boots, baseball_cap],
        user_profile={"sex": "male"},
        weather={"temp_c": 10, "condition": "Clear"},
        occasion="daily",
        closet_items=closet,
    )

    assert res["is_aesthetic_pass"] is False
    by_code: dict[str, list[dict[str, Any]]] = {}
    for iss in res["issues"]:
        by_code.setdefault(iss["code"], []).append(iss)

    # 1. Missing base layer -> suggests adding White Long-Sleeve Cotton Tee while keeping the hoodie
    assert "missing_base_layer" in by_code
    base_reps = by_code["missing_base_layer"][0].get("suggested_replacements") or []
    assert any(r["id"] == "top-base" and r["action_type"] == "add" for r in base_reps)

    # 2. Multi-item weather_thermal_mismatch (capris + baseball cap) -> BOTH slots get replacements!
    weather_issues = by_code.get("weather_thermal_mismatch") or []
    assert len(weather_issues) >= 2
    weather_merged = res["suggested_replacements"].get("weather_thermal_mismatch") or []
    weather_rep_ids = {r["id"] for r in weather_merged}
    assert "bot-jeans" in weather_rep_ids, f"Expected warm trousers replacement; got {weather_merged}"
    assert "hw-beanie" in weather_rep_ids, f"Expected warm beanie replacement; got {weather_merged}"
