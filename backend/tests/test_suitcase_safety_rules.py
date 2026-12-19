"""Tests for suitcase_safety pure in-process module (ADR-0014)."""
from __future__ import annotations

from app.services.keyed_prompts import PROMPT_SUITCASE
from app.services.suitcase_curator import normalize_suitcase_item_role
from app.services.suitcase_safety import (
    deduplicate_sentences,
    find_closet_match,
    get_default_missing_desc_for_role,
    get_safety_knowledge,
    separate_modesty_and_safety,
)


def test_safety_knowledge_retrieval_morocco_marrakech():
    sec = get_safety_knowledge(query_text="טיול למרקש מרוקו", max_chars=1800)
    assert sec, "Safety knowledge for Marrakech must not be empty"
    sec_low = sec.lower()
    assert any(
        k in sec_low
        for k in ("shoulders", "knees", "cleavage", "scarf", "mosque", "modesty", "צניעות", "כתפיים", "ברכיים")
    )
    assert any(
        k in sec_low
        for k in ("pickpocket", "safety", "security", "alleys", "theft", "caution", "כיוס", "זהירות", "סמטאות")
    )


def test_prompt_suitcase_rules():
    assert "cultural_guidelines" in PROMPT_SUITCASE
    assert "danger_zones_info" in PROMPT_SUITCASE
    assert "modesty" in PROMPT_SUITCASE.lower()
    assert "safety" in PROMPT_SUITCASE.lower()


def test_find_closet_match():
    closet = [
        {"id": "item-101", "title": "חולצת כפתורים לבנה", "category": "top"},
        {"id": "item-102", "title": "מכנסיים מחויטים בז'", "category": "bottom"},
    ]
    m1 = find_closet_match({"closet_item_id": "item-101"}, closet)
    assert m1 and m1["id"] == "item-101"

    alias_map = {"c1": closet[0], "c2": closet[1]}
    m2 = find_closet_match({"closet_item_id": "c2"}, closet, alias_map=alias_map)
    assert m2 and m2["id"] == "item-102"

    m3 = find_closet_match({"description": "חולצת כפתורים לבנה ארוכה"}, closet)
    assert m3 and m3["id"] == "item-101"


def test_normalize_suitcase_item_role_canonical():
    assert normalize_suitcase_item_role("tunic") == "top"
    assert normalize_suitcase_item_role("tops") == "top"
    assert normalize_suitcase_item_role("shirt") == "top"
    assert normalize_suitcase_item_role("bottoms") == "bottom"
    assert normalize_suitcase_item_role("pants") == "bottom"
    assert normalize_suitcase_item_role("belt") == "accessory"
    assert normalize_suitcase_item_role("accessories") == "accessory"
    assert normalize_suitcase_item_role("boots") == "shoes"
    assert normalize_suitcase_item_role("jacket") == "outerwear"
    assert normalize_suitcase_item_role("midlayer") == "outerwear"
    assert normalize_suitcase_item_role("dress") == "dress"


def test_default_missing_desc_for_role():
    desc_acc = get_default_missing_desc_for_role("accessory", "Marrakech, Morocco")
    assert "scarf" in desc_acc.lower() or "accessory" in desc_acc.lower()
    assert "missing garment" not in desc_acc.lower()

    desc_shoes = get_default_missing_desc_for_role("shoes", "Marrakech, Morocco")
    assert "walking shoes" in desc_shoes.lower()

    desc_top = get_default_missing_desc_for_role("top", "Marrakech, Morocco")
    assert "top" in desc_top.lower()


def test_deduplicate_sentences():
    raw = (
        "הנחיות צניעות וקוד לבוש: הנחיות צניעות וקוד לבוש: מומלץ ללבוש בגדים צנועים ומכובדים במקומות ציבוריים.\n\n"
        "הנחיות צניעות וקוד לבוש: מומלץ ללבוש בגדים צנועים ומכובדים במקומות ציבוריים.\n\n"
        "אזהרות בטיחות וביטחון: יש להיזהר מכייסים בשווקים."
    )
    cleaned = deduplicate_sentences(raw)
    assert "מומלץ ללבוש בגדים צנועים ומכובדים במקומות ציבוריים." in cleaned
    assert "יש להיזהר מכייסים בשווקים." in cleaned
    assert cleaned.count("מומלץ ללבוש בגדים צנועים") == 1
    assert cleaned.count("הנחיות צניעות") == 0


def test_separate_modesty_and_safety():
    combined = (
        "הנחיות צניעות וקוד לבוש: מומלץ ללבוש בגדים צנועים ומכובדים במקומות ציבוריים, במסגדים ובאתרי קודש.\n\n"
        "אזהרות בטיחות וביטחון: יש לנקוט במשנה זהירות מפני כייסים בשווקים ולהימנע מסמטאות חשוכות בלילה.\n\n"
        "הנחיות צניעות וקוד לבוש: מומלץ ללבוש בגדים צנועים ומכובדים במקומות ציבוריים, במסגדים ובאתרי קודש."
    )
    cult, dang = separate_modesty_and_safety(None, None, fallback_notes=combined)
    assert "בגדים צנועים" in cult
    assert "מסגדים" in cult
    assert "כייסים" not in cult
    assert "סמטאות" not in cult
    assert cult.count("בגדים צנועים") == 1

    assert "כייסים" in dang
    assert "סמטאות" in dang
    assert "בגדים צנועים" not in dang
    assert "מסגדים" not in dang
    assert dang.count("כייסים") == 1

    cult2, dang2 = separate_modesty_and_safety(cult, dang)
    assert cult2 == cult
    assert dang2 == dang
