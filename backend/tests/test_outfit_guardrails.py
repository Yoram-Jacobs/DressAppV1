"""Unit tests for OutfitGuardrails and single-pass narrative reconciliation (ADR-0019)."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock

from app.services.outfit_guardrails import (
    apply_thermal_outerwear_guardrail,
    dedupe_outfit_slots,
    ensure_outfit_completeness,
    is_waistcoat_garment,
    normalize_slot_role,
    pick_garment_image,
    reconcile_outfit_narrative,
    strip_redundant_waistcoats,
)


def test_normalize_slot_role_and_pick_garment_image():
    assert normalize_slot_role("footwear", {"category": "Footwear"}) == "shoes"
    assert normalize_slot_role("headwear", {"category": "Accessories"}) == "accessory"
    assert normalize_slot_role("outer_layer", {"category": "Outer Layer / Shell"}) == "outerwear"
    assert normalize_slot_role("full_body", {"category": "Full Body"}) == "dress"
    assert normalize_slot_role(None, {"category": "Base Layer"}) == "top"

    doc = {
        "preferred_image_view": "clean",
        "clean_image_url": "https://cdn/clean.png",
        "reconstructed_image_url": "https://cdn/recon.png",
    }
    assert pick_garment_image(doc) == "https://cdn/clean.png"
    assert pick_garment_image({**doc, "preferred_image_view": "reconstructed"}) == "https://cdn/recon.png"


def test_dedupe_outfit_slots_keeps_first_per_id_and_single_slot():
    items = [
        {"id": "t1", "role": "top", "title": "White Tee"},
        {"id": "t1", "role": "top", "title": "White Tee Duplicate"},
        {"id": "t2", "role": "top", "title": "Blue Shirt"},
        {"id": "b1", "role": "bottom", "title": "Jeans"},
        {"id": "a1", "role": "accessory", "title": "Watch"},
        {"id": "a2", "role": "accessory", "title": "Belt"},
    ]
    deduped = dedupe_outfit_slots(items)
    assert [it["id"] for it in deduped] == ["t1", "b1", "a1", "a2"]


def test_strip_redundant_waistcoats_removes_vest_when_coat_present():
    items = [
        {"id": "t1", "role": "top", "title": "Oxford Shirt"},
        {"id": "v1", "role": "outerwear", "title": "Charcoal Waistcoat Vest"},
        {"id": "c1", "role": "outerwear", "title": "Wool Overcoat"},
    ]
    assert is_waistcoat_garment(items[1]) is True
    cleaned = strip_redundant_waistcoats(items)
    assert [it["id"] for it in cleaned] == ["t1", "c1"]


def test_strip_redundant_waistcoats_keeps_vest_without_full_outerwear():
    items = [
        {"id": "t1", "role": "top", "title": "Oxford Shirt"},
        {"id": "v1", "role": "outerwear", "title": "Charcoal Waistcoat"},
    ]
    cleaned = strip_redundant_waistcoats(items)
    assert [it["id"] for it in cleaned] == ["t1", "v1"]


def test_ensure_outfit_completeness_fills_missing_slots_from_closet():
    items = [{"closet_item_id": "t1", "role": "top", "title": "Tee"}]
    closet = [
        {"id": "t1", "category": "Base Layer", "title": "Tee"},
        {"id": "b1", "category": "Bottom", "title": "Chinos"},
        {"id": "s1", "category": "Footwear", "title": "Sneakers"},
    ]
    filled, missing = ensure_outfit_completeness(items, closet)
    assert missing == []
    assert {it["role"] for it in filled} == {"top", "bottom", "shoes"}


def test_apply_thermal_outerwear_guardrail_adds_coat_in_cold_weather():
    items = [
        {"closet_item_id": "t1", "role": "top", "title": "Tee"},
        {"closet_item_id": "b1", "role": "bottom", "title": "Jeans"},
    ]
    closet = [
        {"id": "c1", "category": "Outer Layer / Shell", "title": "Warm Winter Coat"},
    ]
    updated = apply_thermal_outerwear_guardrail(items, closet, weather={"temp_c": 5})
    assert any(it.get("closet_item_id") == "c1" for it in updated)


def test_reconcile_outfit_narrative_invokes_sync_once():
    sync_mock = MagicMock()
    prop = {"why": "Initial rationale"}
    reconcile_outfit_narrative(
        prop,
        [{"closet_item_id": "t1", "role": "top"}],
        ["Adjusted items"],
        "casual",
        sync_fn=sync_mock,
    )
    sync_mock.assert_called_once()


def test_scheduler_brain_uses_single_pass_narrative_sync_and_daily_proposals_is_thin():
    root = Path(__file__).resolve().parents[1]
    brain_src = (root / "app/services/stylist_scheduler_brain.py").read_text(encoding="utf-8")
    assert brain_src.count("synchronize_outfit_why_narrative(") == 0
    assert brain_src.count("reconcile_outfit_narrative(") == 1

    dp_src = (root / "app/api/v1/daily_proposals.py").read_text(encoding="utf-8")
    assert "update_daily_proposal_doc" in dp_src
    assert len(dp_src.splitlines()) < 300
