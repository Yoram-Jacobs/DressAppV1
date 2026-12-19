"""Unit tests for Suitcase backend i18n enforcement and localized multi-day expansion."""
from __future__ import annotations

from datetime import datetime, timezone
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.suitcase_safety import (
    get_suitcase_language_directive,
    has_foreign_script as _has_foreign_script,
)
from app.services.suitcase_curator import (
    expand_suitcase_outfits_for_trip_days,
    rebuild_suitcase_packing_list,
)


def test_language_directive_has_no_english_contradiction():
    directive = get_suitcase_language_directive("en")
    assert "DO NOT write explanations, reasons, or descriptions in English" not in directive
    assert "translate and write ALL human-facing text strictly in natural, idiomatic English" in directive


def test_has_foreign_script_detects_cross_script_text():
    assert _has_foreign_script("טי-שירט שחורה עם הדפס גב", "en") is True
    assert _has_foreign_script("טי-שירט שחורה עם הדפס גב", "he") is False
    assert _has_foreign_script("Black graphic t-shirt", "en") is False
    assert _has_foreign_script("مرحباً", "en") is True
    assert _has_foreign_script("مرحباً", "ar") is False
    assert _has_foreign_script("日本語テスト", "ja") is False
    assert _has_foreign_script("日本語テスト", "en") is True


def test_rebuild_packing_list_preserves_localized_title():
    closet_by_id = {
        "item-1": {
            "id": "item-1",
            "title": "טי-שירט שחורה עם הדפס גב",
            "category": "Base Layer",
        },
        "item-2": {
            "id": "item-2",
            "title": "מגפי עור אפורים",
            "category": "Footwear",
        },
    }
    outfits = [
        {
            "items": [
                {"closet_item_id": "item-1", "description": "Black Back-Print T-Shirt", "status": "closet"},
                {"closet_item_id": "item-2", "description": "Gray Leather Boots", "status": "closet"},
            ]
        }
    ]
    existing = [
        {"id": "item-1", "title": "Black Graphic Tee", "is_missing": False},
    ]

    rebuilt = rebuild_suitcase_packing_list(outfits, closet_by_id, existing)
    by_id = {p["id"]: p["title"] for p in rebuilt}
    assert by_id["item-1"] == "Black Graphic Tee"
    assert by_id["item-2"] == "Gray Leather Boots"


def test_expand_suitcase_outfits_localizes_day_titles_and_reasoning():
    base_outfit = [
        {
            "date": "2026-06-01",
            "location": "Paris",
            "time_to_wear": "morning",
            "outfit_name": "Arrival",
            "reasoning": "Comfortable arrival look.",
            "items": [
                {"closet_item_id": "t1", "role": "top", "description": "White Shirt", "status": "closet"},
            ],
        }
    ]
    closet = [{"id": "t1", "title": "White Shirt", "category": "Base Layer", "sub_category": "Shirt"}]
    dep = datetime(2026, 6, 1, tzinfo=timezone.utc)

    en_out = expand_suitcase_outfits_for_trip_days(
        [dict(base_outfit[0])], closet, trip_days=2, dep_dt=dep, language="en"
    )
    assert en_out[1]["outfit_name"].startswith("Day 2:")
    assert "Day 2" in en_out[1]["reasoning"]

    he_out = expand_suitcase_outfits_for_trip_days(
        [dict(base_outfit[0])], closet, trip_days=2, dep_dt=dep, language="he"
    )
    assert he_out[1]["outfit_name"].startswith("יום 2:")
    assert "יום 2" in he_out[1]["reasoning"]
