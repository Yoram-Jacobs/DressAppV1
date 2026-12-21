"""Candidate 6 regression & architecture tests for the GarmentTaxonomy leaf module."""
from __future__ import annotations

import ast
from pathlib import Path
import sys

BACKEND_ROOT = Path(__file__).resolve().parents[1]


def _imported_modules(py_path: Path) -> set[str]:
    tree = ast.parse(py_path.read_text(encoding="utf-8"))
    mods: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                mods.add(alias.name)
        elif isinstance(node, ast.ImportFrom) and node.module:
            mods.add(node.module)
    return mods


def test_garment_taxonomy_is_pure_leaf_with_zero_app_imports():
    mods = _imported_modules(BACKEND_ROOT / "app/services/garment_taxonomy.py")
    app_imports = [m for m in mods if m == "app" or m.startswith("app.")]
    assert app_imports == [], f"garment_taxonomy.py must not import app.*: {app_imports}"


def test_canonical_has_no_upward_stylist_brain_import():
    mods = _imported_modules(BACKEND_ROOT / "app/services/canonical.py")
    assert all("stylist_scheduler_brain" not in m for m in mods), mods

    # Calling canonicalize_category must not lazily pull stylist_scheduler_brain into sys.modules
    had_brain = "app.services.stylist_scheduler_brain" in sys.modules
    from app.services.canonical import canonicalize_category

    assert canonicalize_category("שכבה חיצונית / מעטפת") == "Outer Layer / Shell"
    assert canonicalize_category("Внешний слой / Защитная оболочка") == "Outer Layer / Shell"
    assert canonicalize_category("外层 / 防护壳") == "Outer Layer / Shell"
    assert canonicalize_category("Strato esterno / Guscio") == "Outer Layer / Shell"
    assert canonicalize_category("ミドルレイヤー") == "Mid Layer"
    assert canonicalize_category("dresses") == "Full Body"
    assert canonicalize_category("shoes") == "Footwear"
    assert canonicalize_category("חלק עליון") == "Top"
    if not had_brain:
        assert "app.services.stylist_scheduler_brain" not in sys.modules


def test_category_filter_synonyms_supports_title_case_and_three_layer():
    from app.services.garment_taxonomy import category_filter_synonyms

    syns, layer = category_filter_synonyms("Footwear")
    assert "shoes" in syns and "footwear" in syns
    assert layer is None

    syns_fb, layer_fb = category_filter_synonyms("Full Body")
    assert {"dress", "dresses", "full body"}.issubset(set(syns_fb))
    assert layer_fb is None

    syns_base, layer_base = category_filter_synonyms("Base Layer")
    assert "top" in syns_base and "base layer" in syns_base
    assert layer_base == "base_layer"

    syns_mid, layer_mid = category_filter_synonyms("Mid Layer")
    assert "mid layer" in syns_mid and "outerwear" in syns_mid
    assert layer_mid == "mid_layer"

    syns_outer, layer_outer = category_filter_synonyms("Outer Layer / Shell")
    assert "outerwear" in syns_outer and "outer layer / shell" in syns_outer
    assert layer_outer == "outer_layer"


def test_enum_helpers_and_dress_code_slug_normalization():
    from app.services.garment_taxonomy import (
        VALID_DRESS_CODE,
        VALID_GENDER,
        canonical_dress_code_slug,
        clean_opt_enum,
    )

    assert clean_opt_enum("  Smart-Casual ", VALID_DRESS_CODE) == "smart-casual"
    assert clean_opt_enum("invalid", VALID_DRESS_CODE, default="casual") == "casual"
    assert clean_opt_enum("WOMEN", VALID_GENDER) == "women"

    assert canonical_dress_code_slug({"dress_code": "Smart-Casual"}) == "smart_casual"
    assert canonical_dress_code_slug({"dress_code": "loungewear"}) == "casual"
    assert canonical_dress_code_slug("athletic") == "sporty"


def test_wearable_taxonomy_shim_reexports_from_leaf():
    from app.services import garment_taxonomy
    from app.services.vision import wearable_taxonomy

    assert wearable_taxonomy.has_glove_keyword is garment_taxonomy.has_glove_keyword
    assert wearable_taxonomy.has_specific_hijab_keyword is garment_taxonomy.has_specific_hijab_keyword
    assert wearable_taxonomy._rescue_misflagged_wearable is garment_taxonomy._rescue_misflagged_wearable
    assert wearable_taxonomy.has_glove_keyword("Black Leather Gloves") is True
    assert wearable_taxonomy.has_glove_keyword("Robe élégante") is False


def test_validation_emits_canonical_full_body_and_canonical_women_gender():
    from app.services.vision.validation import _coerce_single_garment, _enforce_segformer_category

    # Missing-category dress must coerce to canonical "Full Body", never "Dress"
    coerced = _coerce_single_garment(
        {
            "title": "Black Evening Gown",
            "category": "",
            "sub_category": "",
            "item_type": "evening dress",
            "colors": [{"name": "Black", "pct": 100}],
            "fabric_materials": [{"name": "Silk", "pct": 100}],
        },
        language="en",
    )
    assert coerced["category"] == "Full Body"

    # Hebrew SegFormer skirt override must emit canonical "women", never localized "נשים"
    he_skirt = _enforce_segformer_category(
        {
            "title": "חצאית פליסה שחורה",
            "name": "חצאית פליסה שחורה",
            "category": "Top",
            "sub_category": "Shirt",
            "item_type": "Shirt",
            "gender": "unisex",
            "caption": "חצאית פליסה שחורה",
        },
        segformer_kind="bottom",
        label="skirt",
        language="he",
    )
    assert he_skirt["gender"] == "women"


def test_retail_two_piece_sets_and_unknown_category_mapping():
    from app.services.garment_taxonomy import canonicalize_category

    assert canonicalize_category("set") == "Full Body"
    assert canonicalize_category("two-piece") == "Full Body"
    assert canonicalize_category("2 piece") == "Full Body"
    assert canonicalize_category("tracksuit") == "Full Body"
    assert canonicalize_category("חליפה") == "Full Body"
    assert canonicalize_category("unknown", default="Top") == "Top"
    assert canonicalize_category("item", default="Top") == "Top"


def test_create_item_in_preserves_image_url_alias():
    from app.api.v1.closet.common import CreateItemIn

    payload = CreateItemIn(
        title="SHEIN Grey Pants",
        category="pants",
        source="Retail",
        image_url="https://img.ltwebstatic.com/images3_pi/2025/01/01/item.webp",
    )
    assert payload.image_url == "https://img.ltwebstatic.com/images3_pi/2025/01/01/item.webp"
    assert payload.category == "Bottom"


def test_hebrew_lettering_word_never_triggers_islamic_tradition():
    from app.services.vision.validation import _infer_cultural_tradition, _is_islamic_attire_item

    tracksuit = {
        "title": "Hot Sales Mens Tracksuit Print Casual Sweatshirts Sportswear",
        "caption": "חליפת טרנינג ספורטיבית בצבע שחור ולבן עם כיתוב.",
        "sub_category": "Tracksuit",
        "item_type": "חליפת טרנינג",
        "tags": ["aliexpress", "חליפת טרנינג", "ספורט"],
    }
    assert _is_islamic_attire_item(tracksuit) is False
    assert _infer_cultural_tradition(tracksuit, language="he") is None

    # Genuine Islamic garments must still be recognized
    assert _is_islamic_attire_item({"title": "עבאיה שחורה", "caption": "שמלת עבאיה צנועה"}) is True
    assert _is_islamic_attire_item({"title": "White Cotton Thobe"}) is True
    assert _is_islamic_attire_item({"title": "חיג'אב משי"}) is True
