"""Unit tests for pure outfit_assembler, garment_scoring, and canonical evaluation metrics."""
from __future__ import annotations

import subprocess
import sys


def test_pure_modules_import_without_db_or_fastapi():
    """garment_scoring, outfit_aesthetics, and outfit_assembler must import without DB/HTTP drivers."""
    probe = """
import sys

BLOCKED = ("motor", "pymongo", "fastapi", "app.db", "app.services.gemini_stylist")

class _BlockFinder:
    def find_spec(self, fullname, path=None, target=None):
        if any(fullname == b or fullname.startswith(b + ".") for b in BLOCKED):
            raise ImportError(f"Blocked forbidden dependency: {fullname}")
        return None

sys.meta_path.insert(0, _BlockFinder())

import app.services.garment_scoring
import app.services.outfit_aesthetics
import app.services.outfit_assembler
print("PURE_IMPORT_OK")
"""
    proc = subprocess.run(
        [sys.executable, "-c", probe],
        capture_output=True,
        text=True,
        check=True,
    )
    assert "PURE_IMPORT_OK" in proc.stdout


def test_is_shorts_garment_does_not_misclassify_short_sleeve_top():
    from app.services.garment_scoring import is_shorts_garment

    short_sleeve_tee = {
        "id": "top_1",
        "title": "Charcoal Cotton Short-Sleeve T-Shirt",
        "category": "Top",
        "sub_category": "T-Shirts",
        "dress_code": "casual",
    }
    denim_shorts = {
        "id": "bot_1",
        "title": "Blue Denim Shorts",
        "category": "Bottom",
        "sub_category": "Shorts",
    }
    assert is_shorts_garment(short_sleeve_tee) is False
    assert is_shorts_garment(denim_shorts) is True


def test_evaluate_outfit_aesthetics_emits_canonical_metrics_and_color_harmony():
    from app.services.outfit_aesthetics import evaluate_outfit_aesthetics

    harmonious_items = [
        {
            "id": "t1",
            "title": "Brown Linen Shirt",
            "category": "Top",
            "color": "brown",
            "pattern": "solid",
            "fit": "regular",
        },
        {
            "id": "b1",
            "title": "Navy Chino Pants",
            "category": "Bottom",
            "color": "navy",
            "pattern": "solid",
            "fit": "regular",
        },
    ]
    res = evaluate_outfit_aesthetics(
        harmonious_items,
        weather={"temp_c": 22, "condition": "Clear"},
        occasion="smart-casual",
        location="Tel Aviv",
    )
    assert set(res["metrics"].keys()) == {"color", "pattern", "fit", "weather", "event", "location", "overall"}
    assert res["color_harmony"]["verdict"] == "harmonious"
    assert res["metrics"]["overall"] == res["harmony_score"]

    mismatched_thermal = [
        {
            "id": "t2",
            "title": "Red Silk Tank Top",
            "category": "Top",
            "color": "red",
            "pattern": "solid",
            "sleeve_length": "sleeveless",
            "fit": "regular",
        },
        {
            "id": "b2",
            "title": "Green Summer Shorts",
            "category": "Bottom",
            "sub_category": "Shorts",
            "color": "green",
            "pattern": "solid",
            "fit": "regular",
        },
    ]
    cold_res = evaluate_outfit_aesthetics(
        mismatched_thermal,
        weather={"temp_c": 5, "condition": "Rain"},
        occasion="daily",
    )
    assert cold_res["metrics"]["weather"] < 90
    assert cold_res["color_harmony"]["verdict"] in ("neutral", "clashing")


def test_sort_outfit_items_anatomically_places_midlayer_before_outer_shell():
    from app.services.outfit_assembler import sort_outfit_items_anatomically

    raw_by_id = {
        "hat1": {"id": "hat1", "category": "Accessory", "sub_category": "Beanie"},
        "coat1": {"id": "coat1", "category": "Outerwear", "sub_category": "Winter Coat", "title": "Heavy Rain Coat"},
        "sweater1": {"id": "sweater1", "category": "Outerwear", "sub_category": "Sweater", "title": "Wool Sweater"},
        "shoes1": {"id": "shoes1", "category": "Footwear", "title": "Leather Boots"},
        "pants1": {"id": "pants1", "category": "Bottom", "title": "Dark Chinos"},
        "top1": {"id": "top1", "category": "Top", "title": "Cotton Tee"},
    }
    shuffled = [
        {"closet_item_id": "hat1", "role": "headwear"},
        {"closet_item_id": "coat1", "role": "outerwear"},
        {"closet_item_id": "shoes1", "role": "shoes"},
        {"closet_item_id": "pants1", "role": "bottom"},
        {"closet_item_id": "sweater1", "role": "outerwear"},
        {"closet_item_id": "top1", "role": "top"},
    ]
    sort_outfit_items_anatomically(shuffled, raw_by_id=raw_by_id)
    assert [x["closet_item_id"] for x in shuffled] == [
        "top1",
        "sweater1",
        "coat1",
        "pants1",
        "shoes1",
        "hat1",
    ]


def test_assemble_deterministic_outfit_rules_and_tie_guardrail():
    from app.services.outfit_assembler import assemble_deterministic_outfit

    closet = [
        {
            "id": "top_casual",
            "title": "Black Cotton Casual T-Shirt",
            "category": "Top",
            "sub_category": "T-Shirts",
            "dress_code": "casual",
            "color": "black",
            "tags": ["casual"],
        },
        {
            "id": "bot_casual",
            "title": "Dark Denim Jeans",
            "category": "Bottom",
            "sub_category": "Jeans",
            "dress_code": "casual",
            "color": "denim",
            "tags": ["casual"],
        },
        {
            "id": "shoe_casual",
            "title": "White Leather Sneakers",
            "category": "Footwear",
            "sub_category": "Sneakers",
            "dress_code": "casual",
            "color": "white",
            "tags": ["casual"],
        },
        {
            "id": "ow_rain",
            "title": "Waterproof Hooded Rain Jacket",
            "category": "Outerwear",
            "sub_category": "Raincoat",
            "dress_code": "casual",
            "color": "navy",
            "tags": ["casual"],
        },
        {
            "id": "acc_tie",
            "title": "Formal Silk Necktie",
            "category": "Accessory",
            "sub_category": "Tie",
            "dress_code": "formal",
            "color": "burgundy",
        },
    ]
    result = assemble_deterministic_outfit(
        closet,
        weather={"temp_c": 12, "condition": "Rain"},
        occasion="casual",
        accessory_probability=1.0,
    )
    chosen_ids = [it["id"] for it in result["items"]]
    assert "top_casual" in chosen_ids
    assert "bot_casual" in chosen_ids
    assert "ow_rain" in chosen_ids
    # Silk tie must NOT be paired with a casual tee + jacket
    assert "acc_tie" not in chosen_ids
    assert result["evaluation"]["metrics"]["overall"] == result["harmony_score"]
