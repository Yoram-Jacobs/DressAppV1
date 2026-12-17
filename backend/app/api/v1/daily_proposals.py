"""Unified Daily Suggestions & Scheduled Proposals across all interfaces."""
from __future__ import annotations

import logging
import random
import uuid
from datetime import datetime, timezone
from typing import Any, List

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.db.database import get_db
from app.services.auth import get_current_user
from app.services.sync_service import broadcast_sync_event
from app.services.stylist_scheduler_brain import (
    calculate_garment_style_score,
    compute_outfit_harmony_score,
    generate_scheduled_proposals,
    item_has_any_tag,
    norm_category,
    resolve_scheduler_preferences,
    resolve_user_target_weather,
    violates_description_pairing,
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


def _is_tags_style(user: dict) -> tuple[bool, list[str]]:
    prefs = resolve_scheduler_preferences(user)
    return prefs["is_tags_filter"], prefs["filter_tags"]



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


async def _maybe_upgrade_bare_proposal_description(
    db: Any, doc: dict[str, Any] | None, user: dict[str, Any]
) -> dict[str, Any] | None:
    """Replace legacy bare item-list descriptions (e.g. 'Curated outfit, including ...') with rich curated rationale."""
    if not doc or not isinstance(doc, dict) or not doc.get("items"):
        return doc
    desc = str(doc.get("description") or "").strip()
    try:
        from app.services.stylist_qa_engine import _BARE_LIST_PREFIX_RE, _build_curated_rationale

        if desc and not _BARE_LIST_PREFIX_RE.match(desc):
            return doc
        user_lang = ((user or {}).get("preferred_language") or "en").lower().split("-")[0]
        sched_ctx = (user or {}).get("scheduler_settings") or {}
        home_loc = (user or {}).get("home_location") or {}
        loc_str = home_loc.get("city") or home_loc.get("address") if isinstance(home_loc, dict) else None
        weather_ctx = (
            {
                "temp_c": doc.get("temperature"),
                "condition": doc.get("weather_summary") or "",
                "description": doc.get("weather_summary") or "",
            }
            if (doc.get("temperature") is not None or doc.get("weather_summary"))
            else None
        )
        built = _build_curated_rationale(
            doc.get("items") or [],
            doc.get("occasion") or doc.get("title") or "",
            lang=user_lang,
            weather=weather_ctx,
            location=loc_str,
            occupation=user.get("occupation") if sched_ctx.get("respect_occupation", True) else None,
            filter_tags=sched_ctx.get("filter_tags") if sched_ctx.get("tags_mode") else None,
        )
        if built and built != desc:
            doc["description"] = built
            if doc.get("id"):
                await db.daily_proposals.update_one(
                    {"id": doc["id"], "user_id": user["id"]},
                    {"$set": {"description": built}},
                )
    except Exception as exc:  # noqa: BLE001
        logger.debug("Upgrade bare proposal description skipped: %s", exc)
    return doc


@router.get("/daily-proposal")
async def get_daily_proposal(
    date: str | None = None,
    user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    """Get the active scheduled daily outfit proposal for the user across all devices.
    
    If date is explicitly requested, returns the proposal for that date.
    Otherwise checks tomorrow's proposal first (the upcoming scheduled look to prepare for),
    then today's proposal, or generates for tomorrow.
    """
    check_scheduler_access(user)
    db = get_db()
    sched = user.get("scheduler_settings") or {}
    user_tz = sched.get("timezone") or "UTC"
    try:
        from zoneinfo import ZoneInfo
        from datetime import timedelta
        local_now = datetime.now(timezone.utc).astimezone(ZoneInfo(user_tz))
    except Exception:
        from datetime import timedelta
        local_now = datetime.now(timezone.utc)

    today_str = local_now.strftime("%Y-%m-%d")
    tomorrow_str = (local_now + timedelta(days=1)).strftime("%Y-%m-%d")

    user_lang = ((user or {}).get("preferred_language") or "en").lower().split("-")[0]

    # 1. If explicit date passed, return proposal for that date
    if date:
        doc = await db.daily_proposals.find_one(
            {"user_id": user["id"], "date": date, "dismissed": {"$ne": True}},
            {"_id": 0},
            sort=[("worn", -1), ("created_at", -1)],
        )
        if doc and len(doc.get("items") or []) > 0:
            doc = await _maybe_upgrade_bare_proposal_description(db, doc, user)
            return doc
        return await _generate_and_save_daily_proposal(user, date, force=False)

    # 2. Check tomorrow's proposal (pushed the day before for advance prep)
    tom_doc = await db.daily_proposals.find_one(
        {"user_id": user["id"], "date": tomorrow_str, "dismissed": {"$ne": True}},
        {"_id": 0},
        sort=[("worn", -1), ("created_at", -1)],
    )
    if tom_doc and len(tom_doc.get("items") or []) > 0:
        tom_doc = await _maybe_upgrade_bare_proposal_description(db, tom_doc, user)

    # 3. Check today's proposal (e.g. prepared yesterday for today)
    today_doc = await db.daily_proposals.find_one(
        {"user_id": user["id"], "date": today_str, "dismissed": {"$ne": True}},
        {"_id": 0},
        sort=[("worn", -1), ("created_at", -1)],
    )
    if today_doc and len(today_doc.get("items") or []) > 0:
        today_doc = await _maybe_upgrade_bare_proposal_description(db, today_doc, user)

    all_proposals = [p for p in [today_doc, tom_doc] if p and len(p.get("items") or []) > 0]

    if tom_doc and len(tom_doc.get("items") or []) > 0:
        res = dict(tom_doc)
        res["all_proposals"] = all_proposals
        return res

    if today_doc and len(today_doc.get("items") or []) > 0:
        res = dict(today_doc)
        res["all_proposals"] = all_proposals
        return res

    # 4. If neither exists, generate for tomorrow
    gen_res = await _generate_and_save_daily_proposal(user, tomorrow_str, force=False)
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
    sched = user.get("scheduler_settings") or {}
    user_tz = sched.get("timezone") or "UTC"
    try:
        from zoneinfo import ZoneInfo
        from datetime import timedelta
        local_now = datetime.now(timezone.utc).astimezone(ZoneInfo(user_tz))
    except Exception:
        from datetime import timedelta
        local_now = datetime.now(timezone.utc)

    tomorrow_str = (local_now + timedelta(days=1)).strftime("%Y-%m-%d")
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

    _ROLE_ORDER = {"top": 1, "dress": 2, "outerwear": 3, "bottom": 4, "shoes": 5, "footwear": 5, "accessory": 6}

    def _sort_key(it: dict[str, Any]) -> tuple[int, int]:
        r = str(it.get("role") or "").lower()
        doc = docs_by_id.get(str(it.get("closet_item_id") or ""))
        sub = 0 if r != "outerwear" else (0 if (doc and is_midlayer_outerwear(doc)) else 1)
        return (_ROLE_ORDER.get(r, 99), sub)

    updated_items.sort(key=_sort_key)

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

    loc_parts = []
    for loc_obj in (user.get("address"), user.get("home_location"), user.get("location")):
        if isinstance(loc_obj, dict):
            for lk in ("city", "region", "country", "name"):
                if loc_obj.get(lk) and str(loc_obj[lk]) not in loc_parts:
                    loc_parts.append(str(loc_obj[lk]))
    location_str = ", ".join(loc_parts) or None

    prefs = resolve_scheduler_preferences(user, occasion="daily")
    user_lang = str(existing.get("language") or user.get("preferred_language") or "en").lower().split("-")[0]
    sched_ctx = user.get("scheduler_settings") or {}

    eval_res = evaluate_outfit_aesthetics(
        eval_inputs,
        user_profile=user,
        weather=target_weather,
        location=location_str,
        occasion=prefs["effective_style"] or "daily",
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
    """Helper to pick or generate a smart, diverse outfit from closet and store it in daily_proposals."""
    db = get_db()
    effective_occasion = _resolve_effective_style(user, occasion)
    
    # Check if valid existing exists unless force=True
    if not force:
        existing = await db.daily_proposals.find_one(
            {"user_id": user["id"], "date": date_str, "dismissed": {"$ne": True}},
            {"_id": 0},
            sort=[("created_at", -1)],
        )
        if existing and len(existing.get("items") or []) > 0:
            return existing

    # Check eligible closet items BEFORE charging any AI credit
    _CLOSET_ITEM_PROJECTION = {
        "_id": 0,
        "id": 1,
        "name": 1,
        "title": 1,
        "category": 1,
        "sub_category": 1,
        "item_type": 1,
        "fabric_materials": 1,
        "group_id": 1,
        "toe_style": 1,
        "color": 1,
        "colors": 1,
        "material": 1,
        "pattern": 1,
        "fit": 1,
        "cut": 1,
        "silhouette": 1,
        "sleeve_length": 1,
        "season": 1,
        "dress_code": 1,
        "gender": 1,
        "target_gender": 1,
        "wear_count": 1,
        "last_worn_at": 1,
        "last_suggested_at": 1,
        "preferred_image_view": 1,
        "clean_image_url": 1,
        "reconstructed_image_url": 1,
        "image_url": 1,
        "thumbnail_url": 1,
        "thumbnail_data_url": 1,
        "tags": 1,
        "is_duplicate": 1,
        "group_role": 1,
    }
    cursor = db.closet_items.find(
        {"user_id": user["id"], "is_duplicate": {"$ne": True}},
        _CLOSET_ITEM_PROJECTION,
    )
    items = [doc async for doc in cursor]
    if len(items) < 2:
        raise HTTPException(
            status_code=400,
            detail="closet_empty: At least 2 closet items are required to generate a daily proposal.",
        )

    # Deduct 1 AI credit only after confirming eligible closet inventory
    from app.services.billing_service import deduct_user_credits, refund_user_credits
    from app.services.credit_manager import make_insufficient_credits_exception

    if not await deduct_user_credits(db, user, cost=1, operation="daily_proposal"):
        raise make_insufficient_credits_exception(user, cost=1)

    target_weather = await resolve_user_target_weather(user, date_str)

    if force:
        # On 'New Look', mark previous proposals for today as replaced and unwear them
        await db.daily_proposals.update_many(
            {"user_id": user["id"], "date": date_str},
            {"$set": {"worn": False, "replaced": True, "dismissed": True}},
        )

    # Gather items already used in recent proposals (up to 14 days back) to enforce genuine multi-day rotation
    from app.services.stylist_scheduler_brain import (
        compute_item_rotation_penalties,
        get_recent_wardrobe_history,
    )
    recent_item_weights, recent_items_summary = await get_recent_wardrobe_history(
        user["id"], target_date_str=date_str, lookback_days=14
    )
    past_item_ids: set[str] = set(recent_item_weights.keys())

    # Also include any items from proposals for today's date
    past_proposals_cursor = db.daily_proposals.find({"user_id": user["id"], "date": date_str})
    past_proposals = [doc async for doc in past_proposals_cursor]
    for pdp in past_proposals:
        for it in (pdp.get("items") or []):
            if it.get("id"):
                past_item_ids.add(str(it["id"]))
                recent_item_weights[str(it["id"])] = 0
            if it.get("closet_item_id"):
                past_item_ids.add(str(it["closet_item_id"]))
                recent_item_weights[str(it["closet_item_id"])] = 0

    def _cat(i: dict) -> str:
        return norm_category(i.get("category"))

    def _best_img(i: dict) -> str | None:
        pref = i.get("preferred_image_view")
        if pref in ("clean", "original"):
            return (
                i.get("clean_image_url")
                or i.get("reconstructed_image_url")
                or i.get("image_url")
                or i.get("thumbnail_url")
                or i.get("thumbnail_data_url")
            )
        return (
            i.get("reconstructed_image_url")
            or i.get("clean_image_url")
            or i.get("image_url")
            or i.get("thumbnail_url")
            or i.get("thumbnail_data_url")
        )

    from app.services.fashion_rules_rag import filter_gender_closet_items, filter_modesty_closet_items
    from app.services.outfit_aesthetics import evaluate_outfit_aesthetics, repair_outfit_aesthetics

    user_gender = user.get("sex") or user.get("gender")
    items = filter_modesty_closet_items(
        filter_gender_closet_items(items, user_gender),
        user.get("modesty_level"),
    )

    prefs = resolve_scheduler_preferences(user, occasion=occasion)
    is_tags_mode = prefs["is_tags_filter"]
    filter_tags = prefs["filter_tags"]
    user_description = prefs["description"]
    user_lang = ((user or {}).get("preferred_language") or "en").lower().split("-")[0]

    loc_parts = []
    for loc_obj in (user.get("address"), user.get("home_location"), user.get("location")):
        if isinstance(loc_obj, dict):
            for lk in ("city", "region", "country", "name"):
                if loc_obj.get(lk) and str(loc_obj[lk]) not in loc_parts:
                    loc_parts.append(str(loc_obj[lk]))
    cc = user.get("cultural_context")
    if isinstance(cc, dict) and cc.get("region") and str(cc["region"]) not in loc_parts:
        loc_parts.append(str(cc["region"]))
    location_str = ", ".join(loc_parts) or None

    # 1. Try AI-powered recommendation first (curates 1 daily outfit)
    selected_items: list[dict[str, Any]] = []
    proposal_title = "Look of the Day"
    proposal_desc = "Curated based on your style profile, weather conditions, and closet harmony."
    proposal_harmony = 94
    proposal_eval: dict[str, Any] | None = None

    ai_generated = False
    try:
        scheduler_res = await generate_scheduled_proposals(
            user,
            style_dress_for=effective_occasion,
            weather=target_weather,
            exclude_item_ids=past_item_ids,
            target_date=date_str,
            filter_tags=filter_tags,
            is_tags_filter=is_tags_mode,
            description=user_description,
        )
        recs = scheduler_res.get("outfit_recommendations") or []
        if recs:
            chosen_rec = recs[0]
            proposal_title = chosen_rec.get("name") or proposal_title
            proposal_desc = chosen_rec.get("why") or proposal_desc
            proposal_eval = chosen_rec.get("aesthetic_evaluation")
            confidence = chosen_rec.get("confidence")
            if confidence:
                proposal_harmony = min(99, max(80, int(confidence * 100)))

            item_map = {item["id"]: item for item in items}
            cids = [it.get("closet_item_id") for it in chosen_rec.get("items", []) if it.get("closet_item_id")]
            missing_cids = [c for c in cids if c not in item_map]
            if missing_cids:
                missing_docs = [d async for d in db.closet_items.find({"id": {"$in": missing_cids}})]
                for d in missing_docs:
                    item_map[d["id"]] = d

            for it in chosen_rec.get("items", []):
                cid = it.get("closet_item_id") or it.get("id")
                closet_doc = item_map.get(cid)
                if closet_doc:
                    selected_items.append({
                        "id": closet_doc.get("id"),
                        "closet_item_id": closet_doc.get("id"),
                        "role": it.get("role") or _cat(closet_doc) or "item",
                        "name": closet_doc.get("title") or closet_doc.get("name") or it.get("description") or "Garment",
                        "category": closet_doc.get("category"),
                        "image_url": _best_img(closet_doc),
                    })
                elif it.get("image_url") or it.get("clean_image_url"):
                    selected_items.append({
                        "id": cid,
                        "closet_item_id": cid,
                        "role": it.get("role") or "item",
                        "name": it.get("title") or it.get("name") or it.get("description") or "Garment",
                        "category": it.get("category") or "Item",
                        "image_url": it.get("clean_image_url") or it.get("image_url"),
                    })
            if len(selected_items) >= 2:
                ai_generated = True
    except Exception as ai_exc:
        logger.warning("AI scheduled proposals generation fallback: %s", ai_exc)

    # 2. Smart Diversified Closet Fallback if AI didn't return full outfit
    if not ai_generated or len(selected_items) < 2:
        from app.services.thermal_comfort import (
            augment_accessories_for_weather,
            augment_tagged_outerwear_for_weather,
            augment_tagged_tops_for_layering,
            is_explicit_rainwear,
            is_heavy_coat_garment,
            is_midlayer_outerwear,
            is_non_warm_headwear,
            is_rainy_weather,
            is_sleeveless_garment,
            is_sleeveless_or_short_tee,
            is_suit_waistcoat,
            is_summer_headwear,
            is_warm_headwear,
            is_warm_or_long_sleeve_top,
            is_winter_eligible_headwear,
            needs_warm_headwear,
            pick_complementary_layer,
            rainwear_priority_tier,
            requires_thermal_layering,
            score_item_thermal_preference,
        )
        from app.services.stylist_scheduler_brain import (
            _description_mandates_short_sleeve,
            _effective_garment_role,
        )
        from app.services.stylist_qa_engine import is_shorts_garment
        from app.services.thermal_comfort import is_item_seasonally_allowed, is_open_summer_footwear

        try:
            target_month = datetime.strptime(str(date_str)[:10], "%Y-%m-%d").month
        except Exception:
            target_month = None

        needs_layering, thermal_assessment = requires_thermal_layering(
            target_weather, occasion=effective_occasion, month=target_month
        )
        is_rain = is_rainy_weather(target_weather)
        target_season = thermal_assessment.target_season if thermal_assessment else None
        is_winter_or_cold = (
            str(target_season or "").lower() == "winter"
            or (thermal_assessment is not None and not thermal_assessment.shorts_allowed)
        )

        selected_items = []
        # Categorize items into effective anatomical buckets (hoodies/sweaters/coats -> outerwear)
        tops = [i for i in items if _effective_garment_role(i) == "top"]
        bottoms = [i for i in items if _effective_garment_role(i) == "bottom"]
        shoes = [i for i in items if _effective_garment_role(i) == "shoes"]
        dresses = [i for i in items if _effective_garment_role(i) == "dress"]
        outerwear = [i for i in items if _effective_garment_role(i) == "outerwear"]
        accessories = [i for i in items if _effective_garment_role(i) == "accessory"]

        def _filter_season(pool: list[dict[str, Any]], role_name: str, *, essential: bool) -> list[dict[str, Any]]:
            if thermal_assessment is None:
                return pool
            clean = [
                it for it in pool
                if is_item_seasonally_allowed(
                    it,
                    target_season,
                    thermal_assessment,
                    is_rain=is_rain,
                    is_shorts=is_shorts_garment(it, role=role_name),
                )
            ]
            if not essential or clean:
                return clean
            return [
                it for it in pool
                if not (is_winter_or_cold and is_shorts_garment(it, role=role_name))
                and not ((is_winter_or_cold or is_rain) and is_open_summer_footwear(it))
            ]

        tops = _filter_season(tops, "top", essential=True)
        bottoms = _filter_season(bottoms, "bottom", essential=True)
        shoes = _filter_season(shoes, "shoes", essential=True)
        dresses = _filter_season(dresses, "dress", essential=False)
        outerwear = _filter_season(outerwear, "outerwear", essential=False)
        accessories = _filter_season(accessories, "accessory", essential=False)

        all_outerwear = list(outerwear)
        all_accessories = list(accessories)

        if is_tags_mode and filter_tags:
            tagged_tops = [i for i in tops if item_has_any_tag(i, filter_tags)]
            if tagged_tops:
                tops = augment_tagged_tops_for_layering(
                    tagged_tops, tops, has_outerwear=bool(outerwear), needs_layering=needs_layering
                )
            tagged_bottoms = [i for i in bottoms if item_has_any_tag(i, filter_tags)]
            if tagged_bottoms:
                bottoms = tagged_bottoms
            tagged_shoes = [i for i in shoes if item_has_any_tag(i, filter_tags)]
            if tagged_shoes:
                shoes = tagged_shoes
            tagged_dresses = [i for i in dresses if item_has_any_tag(i, filter_tags)]
            dresses = tagged_dresses
            tagged_outerwear = [i for i in outerwear if item_has_any_tag(i, filter_tags)]
            if tagged_outerwear or not needs_layering:
                outerwear = augment_tagged_outerwear_for_weather(
                    tagged_outerwear, all_outerwear, thermal_assessment, is_rain=is_rain
                )
            tagged_accessories = [i for i in accessories if item_has_any_tag(i, filter_tags)]
            accessories = augment_accessories_for_weather(
                tagged_accessories, all_accessories, thermal_assessment, is_rain=is_rain
            )

        # Sort each bucket: heavily penalize recent items, prioritize unworn/fewer wears, matching custom style tag, with date-salted jitter
        def _fallback_sort_key(item: dict) -> tuple:
            iid = str(item.get("id") or "")
            recent_penalty, net_wear_penalty = compute_item_rotation_penalties(
                item,
                recent_item_weights,
                date_str,
                past_item_ids=past_item_ids,
            )

            sched_ctx = user.get("scheduler_settings") or {}
            style_score = calculate_garment_style_score(
                item,
                effective_occasion,
                is_tags_mode=is_tags_mode,
                occupation=user.get("occupation"),
                respect_occupation=sched_ctx.get("respect_occupation", True),
                user_gender=user_gender,
                description=user_description,
            )
            is_general_casual = (
                not is_tags_mode
                and not user_description
                and (not effective_occasion or effective_occasion.lower() in ("casual", "daily", "everyday", "יומיומי"))
            )
            normalized_style = min(style_score, 20) if is_general_casual else style_score

            thermal_penalty, thermal_fit_bonus = score_item_thermal_preference(
                item,
                _cat(item),
                thermal_assessment,
                needs_layering=needs_layering,
                is_rain=is_rain,
                is_shorts=is_shorts_garment(item),
            )

            date_seed = f"{date_str}_{iid}"
            jitter = (abs(hash(date_seed)) % 1000) / 1000.0
            return (thermal_penalty, recent_penalty, net_wear_penalty, -thermal_fit_bonus, -normalized_style, jitter)

        tops.sort(key=_fallback_sort_key)
        bottoms.sort(key=_fallback_sort_key)
        shoes.sort(key=_fallback_sort_key)
        dresses.sort(key=_fallback_sort_key)
        outerwear.sort(key=_fallback_sort_key)
        accessories.sort(key=_fallback_sort_key)

        if is_rain and outerwear:
            outerwear.sort(key=lambda c: (rainwear_priority_tier(c), _fallback_sort_key(c)))
            # Reserve top explicit raincoats at front of ow_pool so fallback beam search always sees them
            explicit_rains = [o for o in outerwear if is_explicit_rainwear(o)]
        else:
            explicit_rains = []

        # Combinatorial Aesthetic Beam Search over top rotation-sorted candidates
        # Guarantees zero critical/high aesthetic/weather/location/event violations whenever any clean combo exists.
        ow_pool = list(outerwear)
        if thermal_assessment is not None and not thermal_assessment.heavy_coat_allowed:
            light_ow = [o for o in ow_pool if not is_heavy_coat_garment(o)]
            chilly_morning_coat_ok = bool(
                thermal_assessment.commute_temp_c is not None
                and thermal_assessment.commute_temp_c <= 13.0
            )
            if user_description and chilly_morning_coat_ok:
                heavy_ow = [o for o in ow_pool if is_heavy_coat_garment(o)]
                ow_pool = light_ow + heavy_ow
            elif light_ow or (not is_rain and not chilly_morning_coat_ok):
                ow_pool = light_ow
        if explicit_rains:
            exp_ids = {o.get("id") for o in explicit_rains}
            ow_pool = [*explicit_rains, *[o for o in ow_pool if o.get("id") not in exp_ids]]

        top_cands = tops[:8]
        bot_cands = bottoms[:8]
        shoe_cands = shoes[:6] if shoes else [None]
        ow_cands: list[dict | None] = ow_pool[:6] if needs_layering and ow_pool else ([None] + ow_pool[:4])
        dress_cands = dresses[:5]

        candidate_combos: list[list[dict]] = []
        for t in top_cands:
            for b in bot_cands:
                for s in shoe_cands:
                    for ow in ow_cands:
                        combo = [t, b]
                        if s is not None:
                            combo.append(s)
                        if ow is not None:
                            combo.append(ow)
                        candidate_combos.append(combo)
        for d in dress_cands:
            for s in shoe_cands:
                for ow in ow_cands:
                    combo = [d]
                    if s is not None:
                        combo.append(s)
                    if ow is not None:
                        combo.append(ow)
                    candidate_combos.append(combo)

        best_combo: list[dict] | None = None
        best_eval: dict[str, Any] | None = None
        best_rank: tuple = (-1,)

        for combo in candidate_combos:
            if user_description and violates_description_pairing(combo, user_description):
                continue
            c_eval = evaluate_outfit_aesthetics(
                combo,
                user_profile=user,
                weather=target_weather,
                location=location_str,
                occasion=effective_occasion,
            )
            rec_hits = sum(1 for it in combo if str(it.get("id") or "") in past_item_ids)
            total_wears = sum(max(0, int(it.get("wear_count") or 0)) for it in combo)
            unworn_count = sum(
                1 for it in combo
                if max(0, int(it.get("wear_count") or 0)) == 0 and not it.get("last_worn_at")
            )
            is_pass = 1 if c_eval["is_aesthetic_pass"] else 0
            if is_pass:
                combo_rank = (
                    1,
                    -rec_hits,
                    unworn_count,
                    -total_wears,
                    c_eval["harmony_score"],
                    -len(c_eval["issues"]),
                    1 if len(combo) >= 3 else 0,
                )
            else:
                combo_rank = (
                    0,
                    c_eval["harmony_score"] - rec_hits * 15 - min(total_wears * 4, 80),
                    unworn_count,
                    -total_wears,
                    -len(c_eval["issues"]),
                    1 if len(combo) >= 3 else 0,
                    0,
                )
            if combo_rank > best_rank:
                best_rank = combo_rank
                best_combo = combo
                best_eval = c_eval

        if best_combo:
            for it in best_combo:
                role = _cat(it) or "item"
                selected_items.append({
                    "id": it.get("id"),
                    "closet_item_id": it.get("id"),
                    "role": role,
                    "name": it.get("title") or it.get("name") or role.title(),
                    "category": it.get("category"),
                    "image_url": _best_img(it),
                })
            if best_eval is not None:
                if not best_eval["is_aesthetic_pass"] and best_eval["issues"] and not best_eval.get("wardrobe_gap_note"):
                    top_iss = best_eval["issues"][0]
                    best_eval["wardrobe_gap_note"] = f"Limited closet match ({top_iss['title']}): {top_iss['action']}"
                proposal_eval = best_eval

            combo_ids = {it.get("id") for it in best_combo if it.get("id")}
            combo_ow = [it for it in best_combo if _cat(it) == "outerwear"]
            combo_top = next((it for it in best_combo if _cat(it) == "top"), None)
            comp_cands = [
                o for o in outerwear
                if o.get("id") and o.get("id") not in combo_ids
                and not is_suit_waistcoat(o, items)
                and calculate_garment_style_score(
                    o,
                    effective_occasion,
                    is_tags_mode=is_tags_mode,
                    occupation=user.get("occupation"),
                    respect_occupation=sched_ctx.get("respect_occupation", True),
                    user_gender=user_gender,
                    description=user_description,
                ) > -50
                and not (user_description and violates_description_pairing(best_combo + [o], user_description))
            ]
            extra_ow = pick_complementary_layer(
                combo_ow, combo_top, comp_cands, thermal_assessment, is_rain=is_rain
            )
            if extra_ow:
                best_combo = [*best_combo, extra_ow]
                selected_items.append({
                    "id": extra_ow.get("id"),
                    "closet_item_id": extra_ow.get("id"),
                    "role": "outerwear",
                    "name": extra_ow.get("title") or extra_ow.get("name") or "Outerwear",
                    "category": extra_ow.get("category"),
                    "image_url": _best_img(extra_ow),
                })

        if accessories:
            warm_hat = needs_warm_headwear(thermal_assessment, is_rain=is_rain)
            acc_candidates = [a for a in accessories if not (warm_hat and is_non_warm_headwear(a))]
            if warm_hat:
                acc_candidates.sort(key=lambda a: 0 if is_winter_eligible_headwear(a) else 1)
            for cand in acc_candidates:
                if user_description and violates_description_pairing((best_combo or []) + [cand], user_description):
                    continue
                force_hat = warm_hat and is_winter_eligible_headwear(cand)
                if not best_combo or force_hat or random.random() < 0.35:
                    acc_trial = (best_combo or []) + [cand]
                    acc_eval = evaluate_outfit_aesthetics(
                        acc_trial,
                        user_profile=user,
                        weather=target_weather,
                        location=location_str,
                        occasion=effective_occasion,
                    )
                    if not best_eval or acc_eval["harmony_score"] >= best_eval["harmony_score"]:
                        selected_items.append({
                            "id": cand.get("id"),
                            "closet_item_id": cand.get("id"),
                            "role": "accessory",
                            "name": cand.get("title") or cand.get("name") or "Accessory",
                            "category": cand.get("category"),
                            "image_url": _best_img(cand),
                        })
                        proposal_eval = acc_eval
                        break

        # Ensure a complete at-least-2-item fallback before persisting (e.g. two tops or outerwear+top)
        if len(selected_items) < 2 and len(items) >= 2:
            chosen_ids = {str(it.get("id") or it.get("closet_item_id")) for it in selected_items}
            remaining_sorted = sorted(
                (i for i in items if str(i.get("id")) not in chosen_ids),
                key=_fallback_sort_key,
            )
            for extra in remaining_sorted:
                if len(selected_items) >= 2:
                    break
                selected_items.append({
                    "id": extra.get("id"),
                    "closet_item_id": extra.get("id"),
                    "role": _cat(extra) or "item",
                    "name": extra.get("title") or extra.get("name") or "Garment",
                    "category": extra.get("category"),
                    "image_url": _best_img(extra),
                })

        _ROLE_ORDER = {"top": 1, "dress": 1, "outerwear": 2, "bottom": 3, "shoes": 4, "footwear": 4, "accessory": 5}
        _raw_by_id = {str(i.get("id")): i for i in items if i.get("id")}

        def _fallback_role_key(it: dict) -> tuple[int, int]:
            role = str(it.get("role") or "").lower()
            doc = _raw_by_id.get(str(it.get("closet_item_id") or it.get("id") or ""))
            ow_sub = 0 if role != "outerwear" else (0 if (doc and is_midlayer_outerwear(doc)) else 1)
            return (_ROLE_ORDER.get(role, 99), ow_sub)

        selected_items.sort(key=_fallback_role_key)

        # Generate vibrant title based on selected items & occasion
        user_lang = ((user or {}).get("preferred_language") or "en").lower().split("-")[0]

        LOCALIZED_FALLBACKS = {
            "en": {
                "tag": "{adj} {tags} Outfit",
                "tag_desc": "Curated strictly from your closet items tagged '{tags}'.",
                "occasion": "{adj} {occasion} Look",
                "occasion_desc": "Curated based on your '{occasion}' preference, weather conditions, and closet harmony.",
                "default": "{adj} Everyday Look",
                "default_desc": "Curated based on your style profile, weather conditions, and closet harmony.",
                "adjs": ["Effortless", "Crisp", "Polished", "Modern", "Refined", "Relaxed", "Vibrant", "Chic", "Smart"],
            },
            "he": {
                "tag": "{adj} {tags}",
                "tag_desc": "נבחר בקפידה מתוך הפריטים שלך בארון עם התגית '{tags}'.",
                "occasion": "{adj} {occasion}",
                "occasion_desc": "נבחר בהתאמה להעדפת '{occasion}', תנאי מזג האוויר והרמוניה בארון.",
                "default": "מראה יומיומי מושלם",
                "default_desc": "נבחר בהתאמה לפרופיל הסגנון שלך, תנאי מזג האוויר והרמוניה בארון.",
                "adjs": ["מראה מושלם ל", "מראה מוקפד ל", "שילוב נוח ל", "מראה רענן ל", "סטיילינג מדויק ל"],
            },
            "ar": {
                "tag": "إطلالة {tags} أنيقة",
                "tag_desc": "مختارة بعناية من خزانة ملابسك الموسومة بـ '{tags}'.",
                "occasion": "إطلالة {occasion} متميزة",
                "occasion_desc": "مختارة وفقاً لتفضيل '{occasion}' وحالة الطقس وتناسق الخزانة.",
                "default": "إطلالة يومية مميزة",
                "default_desc": "مختارة وفقاً لأسلوبك وحالة الطقس وتناسق خزانة ملابسك.",
                "adjs": ["أنيقة", "عصرية", "مريحة", "متناسقة"],
            },
            "es": {
                "tag": "Look {tags} {adj}",
                "tag_desc": "Seleccionado estrictamente de tus prendas etiquetadas como '{tags}'.",
                "occasion": "Look {occasion} {adj}",
                "occasion_desc": "Seleccionado según tu preferencia '{occasion}', el clima y la armonía del armario.",
                "default": "Look Diario Estilizado",
                "default_desc": "Seleccionado según tu perfil de estilo, el clima y la armonía del armario.",
                "adjs": ["Elegante", "Moderno", "Impecable", "Chic", "Cómodo"],
            },
            "fr": {
                "tag": "Tenue {tags} {adj}",
                "tag_desc": "Sélectionnée avec soin parmi vos pièces étiquetées '{tags}'.",
                "occasion": "Look {occasion} {adj}",
                "occasion_desc": "Sélectionné selon votre préférence '{occasion}', la météo et l'harmonie du dressing.",
                "default": "Look Quotidien Soigné",
                "default_desc": "Sélectionné selon votre profil de style, la météo et l'harmonie du dressing.",
                "adjs": ["Élégant", "Moderne", "Chic", "Raffiné", "Confortable"],
            },
            "de": {
                "tag": "{adj} {tags}-Outfit",
                "tag_desc": "Sorgfältig ausgewählt aus deinen Kleidungsstücken mit dem Tag '{tags}'.",
                "occasion": "{adj} {occasion}-Look",
                "occasion_desc": "Ausgewählt basierend auf deiner Vorliebe '{occasion}', dem Wetter und deiner Garderobe.",
                "default": "Stilvoller Alltagslook",
                "default_desc": "Ausgewählt basierend auf deinem Stilprofil, dem Wetter und deiner Garderobe.",
                "adjs": ["Stilvolles", "Modernes", "Elegantes", "Lässiges", "Klassisches"],
            },
            "it": {
                "tag": "Outfit {tags} {adj}",
                "tag_desc": "Selezionato attentamente dai tuoi capi contrassegnati come '{tags}'.",
                "occasion": "Look {occasion} {adj}",
                "occasion_desc": "Selezionato in base alla tua preferenza '{occasion}', al meteo e all'armonia del guardaroba.",
                "default": "Look Quotidiano Impeccabile",
                "default_desc": "Selezionato in base al tuo profilo di stile, al meteo e all'armonia del guardaroba.",
                "adjs": ["Elegante", "Raffinato", "Moderno", "Chic", "Impeccabile"],
            },
            "pt": {
                "tag": "Look {tags} {adj}",
                "tag_desc": "Selecionado estritamente das suas peças etiquetadas como '{tags}'.",
                "occasion": "Look {occasion} {adj}",
                "occasion_desc": "Selecionado com base na sua preferência '{occasion}', clima e harmonia do closet.",
                "default": "Look Diário Elegante",
                "default_desc": "Selecionado com base no seu perfil de estilo, clima e harmonia do closet.",
                "adjs": ["Elegante", "Moderno", "Sofisticado", "Confortável", "Chic"],
            },
            "ru": {
                "tag": "{adj} образ для {tags}",
                "tag_desc": "Тщательно подобран из ваших вещей с тегом '{tags}'.",
                "occasion": "{adj} образ для {occasion}",
                "occasion_desc": "Подобран с учётом предпочтения '{occasion}', погоды и гармонии гардероба.",
                "default": "Стильный повседневный образ",
                "default_desc": "Подобран на основе вашего стиля, погоды и гармонии гардероба.",
                "adjs": ["Элегантный", "Стильный", "Современный", "Удобный", "Изысканный"],
            },
            "zh": {
                "tag": "精选{tags}穿搭",
                "tag_desc": "严格精选自带有标签“{tags}”的衣橱单品。",
                "occasion": "精选{occasion}穿搭",
                "occasion_desc": "根据您的“{occasion}”偏好、天气状况和衣橱协调度精选。",
                "default": "优雅日常穿搭",
                "default_desc": "根据您的风格档案、天气状况和衣橱协调度精选。",
                "adjs": ["优雅", "利落", "时尚", "舒适"],
            },
            "ja": {
                "tag": "洗練された{tags}スタイル",
                "tag_desc": "「{tags}」タグの付いたクローゼットのアイテムから厳選しました。",
                "occasion": "洗練された{occasion}スタイル",
                "occasion_desc": "「{occasion}」のお好み、天候、クローゼットの調和に合わせて厳選しました。",
                "default": "上質なデイリースタイル",
                "default_desc": "スタイルプロファイル、天候、クローゼットの調和に合わせて厳選しました。",
                "adjs": ["洗練された", "爽やかな", "上品な", "快適な"],
            },
            "hi": {
                "tag": "आकर्षक {tags} आउटफिट",
                "tag_desc": "आपके '{tags}' टैग वाले कपड़ों से सावधानीपूर्वक चुना गया।",
                "occasion": "आकर्षक {occasion} लुक",
                "occasion_desc": "आपकी '{occasion}' पसंद, मौसम और अलमारी के सामंजस्य पर आधारित।",
                "default": "शानदार दैनिक लुक",
                "default_desc": "आपकी स्टाइल प्रोफ़ाइल, मौसम और अलमारी के सामंजस्य पर आधारित।",
                "adjs": ["आकर्षक", "स्टाइलिश", "आरामदायक", "आधुनिक"],
            },
            "nl": {
                "tag": "{adj} {tags} Outfit",
                "tag_desc": "Zorgvuldig geselecteerd uit je kledingstukken met de tag '{tags}'.",
                "occasion": "{adj} {occasion} Look",
                "occasion_desc": "Geselecteerd op basis van je voorkeur voor '{occasion}', het weer en kastbalans.",
                "default": "Stijlvolle Dagelijkse Look",
                "default_desc": "Geselecteerd op basis van je stijlprofiel, het weer en kastbalans.",
                "adjs": ["Stijlvolle", "Moderne", "Elegante", "Frisse", "Vlotte"],
            },
        }

        loc_fb = LOCALIZED_FALLBACKS.get(user_lang) or LOCALIZED_FALLBACKS["en"]
        adj = random.choice(loc_fb["adjs"])
        if is_tags_mode and filter_tags:
            tag_label = ", ".join(filter_tags)
            proposal_title = loc_fb["tag"].format(adj=adj, tags=tag_label)
            proposal_desc = loc_fb["tag_desc"].format(tags=tag_label)
        elif effective_occasion and effective_occasion not in ("casual", "daily", "default"):
            proposal_title = loc_fb["occasion"].format(adj=adj, occasion=effective_occasion.title())
            proposal_desc = loc_fb["occasion_desc"].format(occasion=effective_occasion)
        else:
            proposal_title = loc_fb["default"].format(adj=adj)
            proposal_desc = loc_fb["default_desc"]

    if len(selected_items) < 2:
        try:
            await refund_user_credits(db, user["id"], 1)
        except Exception as ref_err:
            logger.warning("Failed to refund credit after empty proposal selection: %s", ref_err)
        raise HTTPException(
            status_code=400,
            detail="closet_empty: Not enough compatible closet items to assemble an outfit.",
        )

    docs_by_id = {str(it.get("id")): it for it in items if it.get("id")}
    score_inputs = [
        {**docs_by_id.get(str(sel.get("id") or sel.get("closet_item_id") or ""), {}), **sel}
        for sel in selected_items
    ]
    repaired_inputs, proposal_eval = repair_outfit_aesthetics(
        score_inputs,
        items,
        user_profile=user,
        weather=target_weather,
        location=location_str,
        occasion=effective_occasion,
        recent_item_weights=recent_item_weights,
        filter_tags=filter_tags,
        is_tags_filter=is_tags_mode,
        user_description=user_description,
    )
    selected_items = [
        {
            "id": it.get("id") or it.get("closet_item_id"),
            "closet_item_id": it.get("closet_item_id") or it.get("id"),
            "role": it.get("role") or _cat(it) or "item",
            "name": it.get("title") or it.get("name") or "Garment",
            "category": it.get("category"),
            "image_url": it.get("image_url") or _best_img(it),
        }
        for it in repaired_inputs
    ]
    _ROLE_ORDER = {"top": 1, "dress": 1, "outerwear": 2, "bottom": 3, "shoes": 4, "footwear": 4, "accessory": 5}
    selected_items.sort(key=lambda it: _ROLE_ORDER.get(str(it.get("role") or "").lower(), 99))
    proposal_harmony = int(proposal_eval.get("harmony_score", 85))
    from app.services.stylist_qa_engine import _BARE_LIST_PREFIX_RE, _build_curated_rationale
    if not ai_generated or not proposal_desc or _BARE_LIST_PREFIX_RE.match(proposal_desc.strip()):
        try:
            sched_ctx = user.get("scheduler_settings") or {}
            built_desc = _build_curated_rationale(
                selected_items,
                effective_occasion or "",
                lang=user_lang,
                weather=target_weather,
                location=location_str,
                occupation=user.get("occupation") if sched_ctx.get("respect_occupation", True) else None,
                filter_tags=filter_tags if is_tags_mode else None,
            )
            if built_desc:
                proposal_desc = built_desc
        except Exception as desc_exc:  # noqa: BLE001
            logger.debug("Fallback curated rationale build skipped: %s", desc_exc)
    if proposal_eval.get("wardrobe_gap_note"):
        proposal_desc = f"{proposal_desc} {proposal_eval['wardrobe_gap_note']}".strip()

    weather_summary_val: str | None = None
    temp_val: int | None = None
    if isinstance(target_weather, dict):
        raw_desc = target_weather.get("description") or target_weather.get("condition")
        if raw_desc:
            weather_summary_val = str(raw_desc).strip()
        if target_weather.get("temp_c") is not None:
            try:
                temp_val = round(float(target_weather["temp_c"]))
            except (TypeError, ValueError):
                temp_val = None

    proposal = {
        "id": f"prop_{uuid.uuid4().hex[:12]}",
        "user_id": user["id"],
        "date": date_str,
        "language": user_lang,
        "title": proposal_title,
        "description": proposal_desc,
        "weather_summary": weather_summary_val,
        "temperature": temp_val,
        "items": selected_items,
        "harmony_score": proposal_harmony,
        "aesthetic_evaluation": proposal_eval,
        "worn": False,
        "liked": False,
        "dismissed": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    
    await db.daily_proposals.insert_one(proposal)

    suggested_cids = [it.get("id") or it.get("closet_item_id") for it in selected_items if it.get("id") or it.get("closet_item_id")]
    if suggested_cids:
        try:
            await db.closet_items.update_many(
                {"id": {"$in": suggested_cids}, "user_id": user["id"]},
                {"$set": {"last_suggested_at": date_str, "updated_at": datetime.now(timezone.utc).isoformat()}}
            )
        except Exception as sug_err:
            logger.warning("Failed to update last_suggested_at on closet items: %s", sug_err)

    return {k: v for k, v in proposal.items() if k != "_id"}
