"""Pure, acyclic Outfit Guardrails module.

Consolidates shared garment-role normalization, image selection, slot
deduplication, redundant-waistcoat stripping, outfit completeness checks,
weather-aware outerwear layering, and single-pass narrative reconciliation
so ``DailyProposalService``, ``stylist_scheduler_brain``, and
``stylist_qa_engine`` share one source of truth without circular lazy imports.
"""

from __future__ import annotations

import logging
import re
from typing import Any, Callable

from app.services.thermal_comfort import (
    is_heavy_coat_garment,
    is_midlayer_outerwear,
    is_rainy_weather,
    requires_thermal_layering,
)

logger = logging.getLogger(__name__)

_WAISTCOAT_RE = re.compile(
    r"\b(waistcoat|gilet|vest|sweater\s*vest)\b|וסטים?|אפודה|פוסט|صديرية|жилет",
    re.IGNORECASE,
)

_ACCESSORY_ROLES = frozenset({
    "headwear",
    "hat",
    "watch",
    "glasses",
    "belt",
    "bag",
    "scarf",
    "gloves",
    "earrings",
    "jewelry",
    "accessory",
    "accessories",
})

_OUTERWEAR_ROLES = frozenset({
    "outer_layer",
    "mid_layer",
    "jacket",
    "coat",
    "outerwear",
})

_FULL_BODY_ROLES = frozenset({
    "full_body",
    "dress",
    "one_piece",
    "jumpsuit",
})

_CORE_SINGLE_SLOTS = frozenset({"top", "bottom", "dress", "shoes"})


def pick_garment_image(doc: dict[str, Any]) -> str | None:
    """Choose the preferred display image URL for a closet document."""
    pref = doc.get("preferred_image_view")
    if pref in ("clean", "original"):
        return (
            doc.get("clean_image_url")
            or doc.get("reconstructed_image_url")
            or doc.get("image_url")
            or doc.get("thumbnail_url")
            or doc.get("thumbnail_data_url")
        )
    return (
        doc.get("reconstructed_image_url")
        or doc.get("clean_image_url")
        or doc.get("image_url")
        or doc.get("thumbnail_url")
        or doc.get("thumbnail_data_url")
    )


def normalize_slot_role(
    raw_role: str | None,
    doc: dict[str, Any],
    *,
    fallback_role_fn: Callable[[dict[str, Any]], str | None] | None = None,
) -> str:
    """Normalize a client-supplied or inferred garment slot role to canonical keys."""
    r = str(raw_role or "").strip().lower().replace("-", "_").replace(" ", "_")
    if r in ("footwear", "shoes", "shoe"):
        return "shoes"
    if r in _ACCESSORY_ROLES:
        return "accessory"
    if r in _OUTERWEAR_ROLES:
        return "outerwear"
    if r in _FULL_BODY_ROLES:
        return "dress"
    if r in ("top", "bottom"):
        return r
    if fallback_role_fn is not None:
        inferred = fallback_role_fn(doc)
        if inferred:
            return inferred
    cat = str(doc.get("category") or "").strip().lower().replace("-", "_").replace(" ", "_")
    if cat in ("footwear", "shoes"):
        return "shoes"
    if cat in ("bottom", "bottoms", "pants", "jeans", "skirts"):
        return "bottom"
    if cat in ("full_body", "dress", "dresses", "jumpsuit"):
        return "dress"
    if cat in ("outerwear", "outer_layer", "outer_layer_/_shell", "mid_layer", "jacket", "coat"):
        return "outerwear"
    if cat in ("accessory", "accessories"):
        return "accessory"
    if cat in ("base_layer", "top", "tops", "shirt"):
        return "top"
    return cat or "item"


def _item_text(item: dict[str, Any]) -> str:
    return " ".join(
        str(item.get(k) or "")
        for k in ("title", "name", "description", "sub_category", "item_type")
    )


def is_waistcoat_garment(item: dict[str, Any]) -> bool:
    """True if the garment represents a waistcoat / gilet / vest."""
    return bool(_WAISTCOAT_RE.search(_item_text(item)))


def dedupe_outfit_slots(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Deduplicate duplicate closet_item_ids and duplicate single-slot garments."""
    seen_ids: set[str] = set()
    seen_slots: set[str] = set()
    result: list[dict[str, Any]] = []
    for it in items:
        if not isinstance(it, dict):
            continue
        cid = str(it.get("closet_item_id") or it.get("id") or "").strip()
        if cid:
            if cid in seen_ids:
                continue
            seen_ids.add(cid)
        role = normalize_slot_role(it.get("role"), it)
        if role in _CORE_SINGLE_SLOTS:
            if role in seen_slots:
                continue
            seen_slots.add(role)
        result.append(it)
    return result


def strip_redundant_waistcoats(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Remove redundant waistcoats/vests when a coat or full jacket is already present."""
    has_full_outerwear = any(
        (
            normalize_slot_role(it.get("role"), it) == "outerwear"
            and not is_waistcoat_garment(it)
        )
        or is_heavy_coat_garment(it)
        for it in items
        if isinstance(it, dict)
    )
    if not has_full_outerwear:
        return list(items)
    return [
        it
        for it in items
        if isinstance(it, dict) and not is_waistcoat_garment(it)
    ]


def ensure_outfit_completeness(
    items: list[dict[str, Any]],
    closet_items: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[str]]:
    """Ensure the outfit has Top+Bottom+Shoes (or Dress+Shoes), filling from closet if needed."""
    result = dedupe_outfit_slots(items)
    used_ids = {
        str(it.get("closet_item_id") or it.get("id") or "").strip()
        for it in result
        if isinstance(it, dict)
    }
    roles = {normalize_slot_role(it.get("role"), it) for it in result if isinstance(it, dict)}
    missing: list[str] = []

    def _find_candidate(target_role: str) -> dict[str, Any] | None:
        for doc in closet_items:
            if not isinstance(doc, dict):
                continue
            cid = str(doc.get("id") or doc.get("closet_item_id") or "").strip()
            if cid and cid in used_ids:
                continue
            if normalize_slot_role(doc.get("role"), doc) == target_role:
                return doc
        return None

    has_dress = "dress" in roles
    if not has_dress:
        for req in ("top", "bottom"):
            if req not in roles:
                cand = _find_candidate(req)
                if cand:
                    cid = str(cand.get("id") or cand.get("closet_item_id") or "")
                    used_ids.add(cid)
                    roles.add(req)
                    result.append({**cand, "role": req, "closet_item_id": cid})
                else:
                    missing.append(req)
    if "shoes" not in roles:
        cand = _find_candidate("shoes")
        if cand:
            cid = str(cand.get("id") or cand.get("closet_item_id") or "")
            used_ids.add(cid)
            roles.add("shoes")
            result.append({**cand, "role": "shoes", "closet_item_id": cid})
        else:
            missing.append("shoes")

    return result, missing


def apply_thermal_outerwear_guardrail(
    items: list[dict[str, Any]],
    closet_items: list[dict[str, Any]],
    *,
    weather: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Add an outerwear layer when cold/rainy weather requires thermal layering."""
    result = strip_redundant_waistcoats(items)
    if not weather:
        return result
    needs_layer = requires_thermal_layering(weather) or is_rainy_weather(weather)
    if not needs_layer:
        return result
    has_outer = any(
        normalize_slot_role(it.get("role"), it) == "outerwear"
        or is_heavy_coat_garment(it)
        or is_midlayer_outerwear(it)
        for it in result
        if isinstance(it, dict)
    )
    if has_outer:
        return result
    used_ids = {
        str(it.get("closet_item_id") or it.get("id") or "").strip()
        for it in result
        if isinstance(it, dict)
    }
    for doc in closet_items:
        if not isinstance(doc, dict):
            continue
        cid = str(doc.get("id") or doc.get("closet_item_id") or "").strip()
        if cid and cid in used_ids:
            continue
        if (
            normalize_slot_role(doc.get("role"), doc) == "outerwear"
            or is_heavy_coat_garment(doc)
        ):
            result.append({**doc, "role": "outerwear", "closet_item_id": cid})
            break
    return result


def reconcile_outfit_narrative(
    proposal: dict[str, Any],
    items: list[dict[str, Any]],
    reasons: list[str],
    occasion: str = "",
    *,
    lang: str = "en",
    removed_items: list[dict[str, Any]] | None = None,
    added_items: list[dict[str, Any]] | None = None,
    weather: dict[str, Any] | None = None,
    location: str | None = None,
    occupation: str | None = None,
    filter_tags: list[str] | None = None,
    sync_fn: Callable[..., Any] | None = None,
) -> dict[str, Any]:
    """Run narrative reconciliation exactly once for a finalized outfit."""
    try:
        fn = sync_fn
        if fn is None:
            from app.services.stylist_qa_engine import synchronize_outfit_why_narrative

            fn = synchronize_outfit_why_narrative
        fn(
            proposal,
            items,
            reasons,
            occasion,
            lang=lang,
            removed_items=removed_items or [],
            added_items=added_items or [],
            weather=weather,
            location=location,
            occupation=occupation,
            filter_tags=filter_tags,
        )
    except Exception as exc:  # noqa: BLE001
        logger.debug("Single-pass narrative reconciliation skipped: %s", exc)
    return proposal
