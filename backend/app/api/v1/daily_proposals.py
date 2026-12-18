"""Unified Daily Suggestions & Scheduled Proposals across all interfaces."""
from __future__ import annotations

import logging
import random
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.db.database import get_db
from app.services.auth import get_current_user
from app.services.styling_context import StylingContext, resolve_user_location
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

    prefs = resolve_scheduler_preferences(user, occasion=occasion)
    is_tags_mode = prefs["is_tags_filter"]
    filter_tags = prefs["filter_tags"]
    user_description = prefs["description"]

    # Gather items already used in today's proposals to enforce multi-day / Same-day rotation
    past_item_ids: set[str] = set()
    past_proposals_cursor = db.daily_proposals.find({"user_id": user["id"], "date": date_str})
    past_proposals = [doc async for doc in past_proposals_cursor]
    for pdp in past_proposals:
        for it in (pdp.get("items") or []):
            if it.get("id"):
                past_item_ids.add(str(it["id"]))
            if it.get("closet_item_id"):
                past_item_ids.add(str(it["closet_item_id"]))

    # Build unified context ONCE (single projected closet read, set-hydration, weather, calendar, rotation)
    ctx = await StylingContext.build(
        user,
        intent="daily_proposal",
        occasion=effective_occasion,
        target_date=date_str,
        include_weather=True,
        include_calendar=True,
        include_rotation=True,
        lookback_days=14,
        exclude_item_ids=past_item_ids,
        filter_tags=filter_tags,
        is_tags_filter=is_tags_mode,
        description=user_description,
    )
    if len(ctx.all_garments) < 2:
        raise HTTPException(
            status_code=400,
            detail="closet_empty: At least 2 closet items are required to generate a daily proposal.",
        )

    # Deduct 1 AI credit only after confirming eligible closet inventory
    from app.services.billing_service import deduct_user_credits, refund_user_credits, get_user_tier
    from app.services.credit_manager import make_insufficient_credits_exception

    if not await deduct_user_credits(db, user, cost=1, operation="daily_proposal"):
        raise make_insufficient_credits_exception(user, cost=1)

    target_weather = ctx.weather

    if force:
        # On 'New Look', mark previous proposals for today as replaced and unwear them
        await db.daily_proposals.update_many(
            {"user_id": user["id"], "date": date_str},
            {"$set": {"worn": False, "replaced": True, "dismissed": True}},
        )

    recent_item_weights = dict(ctx.recent_item_weights)
    past_item_ids.update(recent_item_weights.keys())
    items = list(ctx.eligible_garments)

    def _cat(i: dict) -> str:
        return norm_category(i.get("category"))

    def _best_img(i: dict) -> str | None:
        from app.services.styling_context import resolve_best_item_image
        return resolve_best_item_image(i)

    from app.services.outfit_aesthetics import evaluate_outfit_aesthetics, repair_outfit_aesthetics

    user_lang = ctx.language
    user_gender = ctx.user_gender
    location_str = ctx.location
    sched_ctx = user.get("scheduler_settings") or {}

    # 1. Try AI-powered recommendation first (curates 1 daily outfit; reuses preloaded StylingContext)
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
            calendar_events=ctx.calendar_events,
            exclude_item_ids=past_item_ids,
            target_date=date_str,
            filter_tags=filter_tags,
            is_tags_filter=is_tags_mode,
            description=user_description,
            styling_context=ctx,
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

    # 2. Smart Diversified Closet Fallback via pure Outfit Assembler
    if not ai_generated or len(selected_items) < 2:
        from app.services.outfit_assembler import assemble_deterministic_outfit

        try:
            target_month = datetime.strptime(str(date_str)[:10], "%Y-%m-%d").month
        except Exception:
            target_month = None

        assembled = assemble_deterministic_outfit(
            items,
            user_profile=user,
            weather=target_weather,
            occasion=effective_occasion,
            location=location_str,
            date_str=date_str,
            filter_tags=filter_tags,
            is_tags_filter=is_tags_mode,
            occupation=user.get("occupation"),
            respect_occupation=sched_ctx.get("respect_occupation", True),
            user_gender=user_gender,
            user_description=user_description,
            recent_item_weights=recent_item_weights,
            past_item_ids=past_item_ids,
            month=target_month,
            accessory_probability=0.35,
        )
        selected_items = assembled["hydrated_items"]
        proposal_eval = assembled["evaluation"]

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
            if get_user_tier(user) == "free":
                await refund_user_credits(db, user["id"], 1, credit_type="free_daily_quota")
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
    from app.services.outfit_assembler import sort_outfit_items_anatomically
    sort_outfit_items_anatomically(selected_items, raw_by_id=docs_by_id)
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
