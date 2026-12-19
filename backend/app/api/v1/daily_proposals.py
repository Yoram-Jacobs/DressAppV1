"""Unified Daily Suggestions & Scheduled Proposals across all interfaces."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.db.database import get_db
from app.services.auth import get_current_user
from app.services.daily_proposal_service import (
    find_active_daily_proposal,
    generate_and_save_daily_proposal,
    maybe_upgrade_bare_proposal_description,
    resolve_user_dates,
)
from app.services.styling_context import resolve_user_location
from app.services.sync_service import broadcast_sync_event
from app.services.stylist_scheduler_brain import (
    generate_scheduled_proposals,
    norm_category,
    resolve_scheduler_preferences,
    resolve_user_target_weather,
)


logger = logging.getLogger("dressapp.daily_proposals")

router = APIRouter(prefix="/stylist", tags=["stylist"])


class ProposalActionIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    action: str  # "wear" | "like" | "dismiss" | "unlike" | "unwear"
    proposal_id: str | None = None
    date: str | None = None


class ProposalGenerateIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    occasion: str = "daily"
    force: bool = False
    date: str | None = None


class ProposalUpdateItemIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    closet_item_id: str | None = None
    id: str | None = None
    role: str | None = None


class ProposalUpdateIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    items: list[ProposalUpdateItemIn] = Field(default_factory=list)
    title: str | None = None
    description: str | None = None


def _resolve_effective_style(user: dict, occasion: str | None = None) -> str:
    return resolve_scheduler_preferences(user, occasion=occasion)["effective_style"]


def check_scheduler_access(user: dict) -> None:
    """Validate user access to daily outfit proposals.
    
    Free users are fully permitted to use daily outfit suggestions.
    Each newly generated daily suggestion consumes 1 AI credit.
    """
    if not user or not user.get("id"):
        raise HTTPException(
            status_code=401,
            detail="Authentication required."
        )
    return


_maybe_upgrade_bare_proposal_description = maybe_upgrade_bare_proposal_description


@router.get("/daily-proposal")
async def get_daily_proposal(
    date: str | None = None,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Get the active scheduled daily outfit proposal for the user across all devices.

    If date is explicitly requested, returns the proposal for that date.
    Otherwise checks tomorrow's proposal first (the upcoming scheduled look to prepare for),
    then today's proposal, or generates for tomorrow.
    """
    check_scheduler_access(user)
    db = get_db()
    lookup = await find_active_daily_proposal(db, user, date=date, upgrade_bare_description=True)
    doc = lookup["proposal"]
    if date:
        if doc:
            return doc
        return await _generate_and_save_daily_proposal(user, date, force=False)

    if doc:
        res = dict(doc)
        res["all_proposals"] = lookup["all_proposals"]
        return res

    gen_res = await _generate_and_save_daily_proposal(user, lookup["tomorrow_str"], force=False)
    if gen_res and isinstance(gen_res, dict):
        gen_res["all_proposals"] = [gen_res]
    return gen_res


@router.post("/daily-proposal/generate")
async def generate_daily_proposal(
    body: ProposalGenerateIn,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Generate or regenerate daily proposal for tomorrow (or specified date)."""
    check_scheduler_access(user)
    _, tomorrow_str = resolve_user_dates(user)
    target_date = body.date or tomorrow_str

    res = await _generate_and_save_daily_proposal(user, target_date, force=body.force, occasion=body.occasion)
    await broadcast_sync_event(user["id"], "daily_suggestions_updated", {"proposal_id": res.get("id")})
    return res


@router.post("/daily-proposal/action")
async def act_on_daily_proposal(
    body: ProposalActionIn,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Record an action on today's proposal (worn, liked, dismissed) and sync across all devices."""
    check_scheduler_access(user)
    db = get_db()
    today_str = body.date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    query: dict[str, Any] = {"user_id": user["id"]}
    if body.proposal_id:
        query["id"] = body.proposal_id
    else:
        query["date"] = today_str
        
    update_data: dict[str, Any] = {"updated_at": datetime.now(timezone.utc).isoformat()}
    if body.action == "wear":
        update_data["worn"] = True
    elif body.action == "unwear":
        update_data["worn"] = False
    elif body.action == "like":
        update_data["liked"] = True
    elif body.action == "unlike":
        update_data["liked"] = False
    elif body.action == "dismiss":
        update_data["dismissed"] = True
        
    res = await db.daily_proposals.find_one_and_update(
        query,
        {"$set": update_data},
        return_document=True,
        projection={"_id": 0},
    )
    
    if not res:
        # Fallback to date query if proposal_id wasn't found
        res = await db.daily_proposals.find_one_and_update(
            {"user_id": user["id"], "date": today_str},
            {"$set": update_data},
            return_document=True,
            projection={"_id": 0},
        )
        if not res:
            raise HTTPException(status_code=404, detail="Proposal not found")

    # Update closet items wear_count and last_worn_at on wear/unwear
    if body.action == "wear":
        worn_item_ids = [it.get("id") or it.get("closet_item_id") for it in (res.get("items") or []) if it.get("id") or it.get("closet_item_id")]
        if worn_item_ids:
            try:
                await db.closet_items.update_many(
                    {"id": {"$in": worn_item_ids}, "user_id": user["id"]},
                    {
                        "$inc": {"wear_count": 1},
                        "$set": {
                            "last_worn_at": today_str,
                            "updated_at": datetime.now(timezone.utc).isoformat(),
                        }
                    }
                )
            except Exception as w_err:
                logger.warning("Failed to increment wear count for items: %s", w_err)
    elif body.action == "unwear":
        unworn_item_ids = [it.get("id") or it.get("closet_item_id") for it in (res.get("items") or []) if it.get("id") or it.get("closet_item_id")]
        if unworn_item_ids:
            try:
                await db.closet_items.update_many(
                    {"id": {"$in": unworn_item_ids}, "user_id": user["id"], "wear_count": {"$gt": 0}},
                    {
                        "$inc": {"wear_count": -1},
                        "$set": {"updated_at": datetime.now(timezone.utc).isoformat()},
                    }
                )
            except Exception as uw_err:
                logger.warning("Failed to decrement wear count for items: %s", uw_err)

    # If worn, purge unselected intermediate daily proposals for this user & date
    if body.action == "wear":
        try:
            await db.daily_proposals.delete_many({
                "user_id": user["id"],
                "date": today_str,
                "id": {"$ne": res.get("id")},
                "worn": {"$ne": True},
            })
        except Exception as p_err:
            logger.warning("Failed to purge intermediate proposals: %s", p_err)
        
    await broadcast_sync_event(
        user["id"],
        "daily_suggestions_updated",
        {"proposal_id": res.get("id"), "action": body.action},
    )
    return res


@router.patch("/daily-proposal/{proposal_id}")
async def update_daily_proposal(
    proposal_id: str,
    body: ProposalUpdateIn,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Update an existing daily outfit proposal's items in place (preserving manual choices & re-evaluating harmony)."""
    check_scheduler_access(user)
    db = get_db()

    existing = await db.daily_proposals.find_one(
        {"id": proposal_id, "user_id": user["id"]},
        {"_id": 0},
    )
    if not existing:
        raise HTTPException(status_code=404, detail="Proposal not found")

    requested_refs: list[tuple[str, str | None]] = []
    seen_cids: set[str] = set()
    for entry in body.items or []:
        cid = str(entry.closet_item_id or entry.id or "").strip()
        if not cid or cid in seen_cids:
            continue
        seen_cids.add(cid)
        requested_refs.append((cid, entry.role))

    if not requested_refs:
        raise HTTPException(status_code=400, detail="At least one closet item is required to update a proposal.")

    cids_to_fetch = [cid for cid, _ in requested_refs]
    cursor = db.closet_items.find(
        {"user_id": user["id"], "id": {"$in": cids_to_fetch}},
        {"_id": 0},
    )
    closet_docs = [doc async for doc in cursor]
    docs_by_id = {str(d.get("id")): d for d in closet_docs if d.get("id")}

    from app.services.stylist_scheduler_brain import _effective_garment_role
    from app.services.thermal_comfort import is_midlayer_outerwear
    from app.services.outfit_aesthetics import evaluate_outfit_aesthetics
    from app.services.stylist_qa_engine import synchronize_outfit_why_narrative

    def _pick_img(doc: dict[str, Any]) -> str | None:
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

    def _normalize_slot_role(raw_role: str | None, doc: dict[str, Any]) -> str:
        r = str(raw_role or "").strip().lower().replace("-", "_").replace(" ", "_")
        if r in ("footwear", "shoes", "shoe"):
            return "shoes"
        if r in ("headwear", "hat", "watch", "glasses", "belt", "bag", "scarf", "gloves", "earrings", "jewelry", "accessory", "accessories"):
            return "accessory"
        if r in ("outer_layer", "mid_layer", "jacket", "coat", "outerwear"):
            return "outerwear"
        if r in ("full_body", "dress", "one_piece", "jumpsuit"):
            return "dress"
        if r in ("top", "bottom"):
            return r
        return _effective_garment_role(doc) or norm_category(doc.get("category")) or "item"

    updated_items: list[dict[str, Any]] = []
    eval_inputs: list[dict[str, Any]] = []
    for cid, raw_role in requested_refs:
        doc = docs_by_id.get(cid)
        if not doc:
            continue
        role = _normalize_slot_role(raw_role, doc)
        updated_items.append({
            "id": doc["id"],
            "closet_item_id": doc["id"],
            "role": role,
            "name": doc.get("title") or doc.get("name") or "Garment",
            "category": doc.get("category"),
            "image_url": _pick_img(doc),
        })
        eval_inputs.append({**doc, "role": role, "closet_item_id": doc["id"]})

    if not updated_items:
        raise HTTPException(status_code=400, detail="No valid closet items found for update.")

    from app.services.outfit_assembler import sort_outfit_items_anatomically

    sort_outfit_items_anatomically(updated_items, raw_by_id=docs_by_id)

    date_str = str(existing.get("date") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    target_weather: dict[str, Any] | None = None
    try:
        target_weather = await resolve_user_target_weather(user, date_str)
    except Exception:
        target_weather = None
    if not target_weather and (existing.get("weather_summary") or existing.get("temperature") is not None):
        target_weather = {
            "condition": existing.get("weather_summary"),
            "description": existing.get("weather_summary"),
            "temp_c": existing.get("temperature"),
        }

    location_str = resolve_user_location(user)

    prefs = resolve_scheduler_preferences(user, occasion="daily")
    user_lang = str(existing.get("language") or user.get("preferred_language") or "en").lower().split("-")[0]
    sched_ctx = user.get("scheduler_settings") or {}

    all_closet_cursor = db.closet_items.find(
        {"user_id": user["id"]},
        {"_id": 0},
    )
    all_user_closet = [doc async for doc in all_closet_cursor][:500]

    eval_res = evaluate_outfit_aesthetics(
        eval_inputs,
        user_profile=user,
        weather=target_weather,
        location=location_str,
        occasion=prefs["effective_style"] or "daily",
        closet_items=all_user_closet,
    )

    old_items = existing.get("items") or []
    old_by_id = {
        str(it.get("closet_item_id") or it.get("id") or ""): dict(it)
        for it in old_items
        if isinstance(it, dict) and (it.get("closet_item_id") or it.get("id"))
    }
    new_ids = {str(it["closet_item_id"]) for it in updated_items}
    removed_items = [it for cid, it in old_by_id.items() if cid not in new_ids]
    added_items = [it for it in updated_items if str(it["closet_item_id"]) not in old_by_id]

    sync_rec = {"why": (body.description if body.description is not None else existing.get("description")) or ""}
    synchronize_outfit_why_narrative(
        sync_rec,
        updated_items,
        ["User replaced items in Outfit Planner"] if removed_items else [],
        prefs["effective_style"] or "",
        lang=user_lang,
        removed_items=removed_items,
        added_items=added_items,
        weather=target_weather,
        location=location_str,
        occupation=user.get("occupation") if sched_ctx.get("respect_occupation", True) else None,
        filter_tags=prefs["filter_tags"] if prefs["is_tags_filter"] else None,
    )

    now_iso = datetime.now(timezone.utc).isoformat()
    update_fields: dict[str, Any] = {
        "items": updated_items,
        "description": sync_rec["why"],
        "harmony_score": int(eval_res.get("harmony_score", 85)),
        "aesthetic_evaluation": eval_res,
        "updated_at": now_iso,
    }
    if body.title and body.title.strip():
        update_fields["title"] = body.title.strip()

    updated_doc = await db.daily_proposals.find_one_and_update(
        {"id": proposal_id, "user_id": user["id"]},
        {"$set": update_fields},
        return_document=True,
        projection={"_id": 0},
    )
    if not updated_doc:
        raise HTTPException(status_code=404, detail="Proposal not found")

    # Mark newly added items as suggested for today/tomorrow rotation tracking
    added_cids = [str(it["closet_item_id"]) for it in added_items if it.get("closet_item_id")]
    if added_cids:
        try:
            await db.closet_items.update_many(
                {"id": {"$in": added_cids}, "user_id": user["id"]},
                {"$set": {"last_suggested_at": date_str, "updated_at": now_iso}},
            )
        except Exception as sug_err:
            logger.debug("Failed to update last_suggested_at on proposal update: %s", sug_err)

    await broadcast_sync_event(
        user["id"],
        "daily_suggestions_updated",
        {"proposal_id": proposal_id, "action": "update"},
    )
    return updated_doc


async def _generate_and_save_daily_proposal(
    user: dict,
    date_str: str,
    force: bool = False,
    occasion: str = "daily",
) -> dict[str, Any]:
    """Thin wrapper forwarding router-level db/generator references to DailyProposalService."""
    return await generate_and_save_daily_proposal(
        user,
        date_str,
        force=force,
        occasion=occasion,
        db=get_db(),
        generator=generate_scheduled_proposals,
    )
