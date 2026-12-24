"""REST API Routes for User Saved Outfits & Scheduler Triggers (Phase Scheduler)."""
from __future__ import annotations

import logging
import re
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Body, Response
from pydantic import BaseModel

from app.db.database import get_db
from app.services.auth import get_current_user
from app.services.stylist_scheduler_brain import (
    generate_scheduled_proposals,
    generate_event_proposals,
    reject_garment,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/outfits", tags=["outfits"])


class GarmentItemIn(BaseModel):
    closet_item_id: str | None = None
    role: str
    title: str | None = None
    image_url: str | None = None


class OutfitUsageIn(BaseModel):
    date: str | None = None
    time: str | None = None
    location: str | None = None
    event_name: str | None = None


class SaveOutfitIn(BaseModel):
    name: str
    description: str | None = None
    source_workflow: str = "custom"  # "scheduled" | "event" | "complete_outfit" | "outfit_canvas"
    prompt: str | None = None
    garments: list[GarmentItemIn]
    usage: OutfitUsageIn | None = None
    weather: dict[str, Any] | None = None
    occasion: str | None = None
    aesthetic_evaluation: dict[str, Any] | None = None
    is_fallback: bool | None = None
    write_to_calendar: bool = False


class EventProposalIn(BaseModel):
    prompt: str
    date: str | None = None
    time: str | None = None
    location: str | None = None
    event_name: str | None = None
    session_id: str | None = None


class ScheduledProposalIn(BaseModel):
    session_id: str | None = None


from app.services.outfit_router_helpers import safe_outfit_doc as _safe_doc


@router.get("")
async def list_saved_outfits(
    user: dict = Depends(get_current_user),
    limit: int = 500,
) -> dict[str, Any]:
    """Get all saved outfits for the user."""
    db = get_db()
    uid = user["id"]
    u_obj_id = str(user.get("_id", ""))
    user_filter = {"$or": [{"user_id": uid}, {"user_id": u_obj_id}]} if u_obj_id else {"user_id": uid}
    cursor = db.outfits.find(user_filter).sort([("created_at", -1)]).limit(limit)
    rows = [doc async for doc in cursor]

    for r in rows:
        if not r.get("garments") and r.get("items"):
            r["garments"] = r.get("items")
        elif not r.get("items") and r.get("garments"):
            r["items"] = r.get("garments")

    # Collect all closet_item_ids from the returned outfits to verify existence
    item_ids = set()
    for r in rows:
        for g in r.get("garments", []):
            cid = g.get("closet_item_id")
            if cid:
                item_ids.add(cid)

    if item_ids:
        existing_items = await db.closet_items.find(
            {"id": {"$in": list(item_ids)}},
            {"id": 1}
        ).to_list(length=None)
        existing_id_set = {it["id"] for it in existing_items}

        for r in rows:
            if "garments" in r:
                r["garments"] = [
                    g for g in r["garments"]
                    if not g.get("closet_item_id") or g.get("closet_item_id") in existing_id_set
                ]
            if "items" in r:
                r["items"] = [
                    g for g in r["items"]
                    if not g.get("closet_item_id") or g.get("closet_item_id") in existing_id_set
                ]

        # Only retain outfits that still have valid garments
        rows = [r for r in rows if len(r.get("garments", [])) > 0 or len(r.get("items", [])) > 0]

    return {"outfits": [_safe_doc(r) for r in rows]}


@router.get("/search")
async def search_saved_outfits(
    q: str,
    user: dict = Depends(get_current_user),
    limit: int = 500,
) -> dict[str, Any]:
    """Vibe search over user's saved outfits by query (occasion, vibe, garment, color, or notes)."""
    db = get_db()
    if not q or not q.strip():
        cursor = db.outfits.find({"user_id": user["id"]}).sort([("created_at", -1)]).limit(limit)
        rows = [doc async for doc in cursor]
        return {"outfits": [_safe_doc(r) for r in rows], "query": ""}

    query_str = q.strip()
    words = [w for w in re.split(r"[\s,]+", query_str) if len(w) > 1]
    regex_pattern = "|".join(re.escape(w) for w in words) if words else re.escape(query_str)

    mongo_filter = {
        "user_id": user["id"],
        "$or": [
            {"name": {"$regex": regex_pattern, "$options": "i"}},
            {"description": {"$regex": regex_pattern, "$options": "i"}},
            {"prompt": {"$regex": regex_pattern, "$options": "i"}},
            {"garments.title": {"$regex": regex_pattern, "$options": "i"}},
            {"garments.role": {"$regex": regex_pattern, "$options": "i"}},
            {"usage.event_name": {"$regex": regex_pattern, "$options": "i"}},
            {"usage.location": {"$regex": regex_pattern, "$options": "i"}},
        ],
    }
    cursor = db.outfits.find(mongo_filter).sort([("created_at", -1)]).limit(limit)
    rows = [doc async for doc in cursor]
    return {"outfits": [_safe_doc(r) for r in rows], "query": query_str}


@router.post("", status_code=201)
async def save_outfit(
    payload: SaveOutfitIn,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Save an outfit to the user's closet diary, updating worn stats for closet items."""
    db = get_db()
    import uuid

    outfit_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()

    # Automatically resolve closet item details if missing
    garments = []
    for g in payload.garments:
        g_dict = g.model_dump()
        cid = g.closet_item_id or g_dict.get("id")
        item = None
        if cid:
            item = await db.closet_items.find_one({"id": cid, "user_id": user["id"]})

        # If not found by ID, attempt to resolve by title in user's closet
        title_val = g_dict.get("title")
        if not item and title_val and title_val != "Garment":
            item = await db.closet_items.find_one({
                "user_id": user["id"],
                "title": {"$regex": f"^{re.escape(title_val)}$", "$options": "i"}
            })
            if not item:
                item = await db.closet_items.find_one({
                    "user_id": user["id"],
                    "title": {"$regex": re.escape(title_val), "$options": "i"}
                })

        # Fallback to an available item matching the role for this user
        if not item and g.role:
            role_cat = "Footwear" if g.role.lower() in ("shoes", "footwear") else g.role.title()
            item = await db.closet_items.find_one({"user_id": user["id"], "category": role_cat})

        if item:
            g_dict["closet_item_id"] = item["id"]
            g_dict["id"] = item["id"]
            if not g_dict.get("title") or g_dict.get("title") == "Garment":
                g_dict["title"] = item.get("title") or item.get("name")
            variants = item.get("image_variants") or {}
            webp_large = (variants.get("webp") or {}).get("large") if isinstance(variants, dict) else None
            pref = item.get("preferred_image_view") or item.get("preferred_view")
            if pref in ("clean", "original"):
                primary_img = item.get("clean_image_url") or item.get("reconstructed_image_url")
            else:
                primary_img = item.get("reconstructed_image_url") or item.get("clean_image_url")

            best_img = (
                primary_img
                or g_dict.get("image_url")
                or item.get("cutout_url")
                or webp_large
                or item.get("thumbnail_data_url")
                or item.get("image_url")
                or item.get("segmented_image_url")
                or item.get("original_image_url")
            )
            if isinstance(best_img, str) and best_img.startswith("data:image/") and len(best_img) > 15_000:
                from app.services.upload_manager import UploadManager

                best_img = await UploadManager.upload_data_url(best_img)
            g_dict["image_url"] = best_img
            g_dict["clean_image_url"] = best_img
        elif isinstance(g_dict.get("image_url"), str) and g_dict["image_url"].startswith("data:image/") and len(g_dict["image_url"]) > 15_000:
            from app.services.upload_manager import UploadManager

            uploaded = await UploadManager.upload_data_url(g_dict["image_url"])
            g_dict["image_url"] = uploaded
            if isinstance(g_dict.get("clean_image_url"), str) and g_dict["clean_image_url"].startswith("data:image/"):
                g_dict["clean_image_url"] = uploaded
        garments.append(g_dict)

    worn_date = (payload.usage.date if payload.usage and payload.usage.date else now.split("T")[0])
    usage_dict = payload.usage.model_dump() if payload.usage else {
        "date": worn_date,
        "time": "12:00",
        "location": None,
        "event_name": payload.name,
    }
    use_count = 1 if (payload.usage and payload.usage.date) else 0
    doc = {
        "id": outfit_id,
        "user_id": user["id"],
        "name": payload.name,
        "description": payload.description,
        "source_workflow": payload.source_workflow or "custom",
        "prompt": payload.prompt,
        "garments": garments,
        "items": garments,
        "usage": usage_dict,
        "use_count": use_count,
        "created_at": now,
        "updated_at": now,
        "is_fallback": payload.is_fallback or False,
    }
    if payload.weather is not None:
        doc["weather"] = payload.weather
    if payload.occasion is not None:
        doc["occasion"] = payload.occasion
    if payload.aesthetic_evaluation is not None:
        doc["aesthetic_evaluation"] = payload.aesthetic_evaluation

    # Determine multi-day carryover dates for scheduled outfits (e.g., twice / three times a week, every other day)
    carryover_dates: list[str] = []
    if (payload.source_workflow or "custom") == "scheduled" and payload.usage and payload.usage.date:
        from app.services.scheduler import compute_scheduled_outfit_span_dates

        sched = user.get("scheduler_settings") or {}
        span_dates = compute_scheduled_outfit_span_dates(
            worn_date,
            sched.get("frequency"),
            sched.get("weekday"),
        )
        if len(span_dates) > 1:
            future_dates = span_dates[1:]
            existing_dates: set[str] = set()
            try:
                cur = db.outfits.find(
                    {"user_id": user["id"], "usage.date": {"$in": future_dates}},
                    {"usage.date": 1, "_id": 0},
                )
                if hasattr(cur, "__aiter__"):
                    async for existing in cur:
                        ex_date = (existing.get("usage") or {}).get("date")
                        if ex_date:
                            existing_dates.add(str(ex_date))
                elif hasattr(cur, "to_list"):
                    res_list = cur.to_list(length=len(future_dates))
                    if hasattr(res_list, "__await__"):
                        res_list = await res_list
                    for existing in (res_list or []):
                        ex_date = (existing.get("usage") or {}).get("date")
                        if ex_date:
                            existing_dates.add(str(ex_date))
            except Exception as ex_err:
                logger.debug("Could not check existing future outfits for span fill: %s", ex_err)
            for cand_date in future_dates:
                if cand_date in existing_dates:
                    break
                carryover_dates.append(cand_date)

    actual_dates = [worn_date, *carryover_dates]
    carryover_docs: list[dict[str, Any]] = []
    if carryover_dates:
        doc["span_group_id"] = outfit_id
        doc["span_dates"] = actual_dates
        doc["is_carryover"] = False
        for carry_date in carryover_dates:
            c_doc = {
                **doc,
                "id": str(uuid.uuid4()),
                "usage": {**usage_dict, "date": carry_date},
                "span_group_id": outfit_id,
                "parent_outfit_id": outfit_id,
                "span_dates": actual_dates,
                "is_carryover": True,
                "use_count": 1,
            }
            carryover_docs.append(c_doc)

    # Insert Saved Outfit (and linked carryover days, if any)
    await db.outfits.insert_one(doc)
    for c_doc in carryover_docs:
        await db.outfits.insert_one(c_doc)

    # Update Closet Items: increment wear count by the actual number of days worn and set last_worn_at
    closet_item_ids = [g.closet_item_id for g in payload.garments if g.closet_item_id]
    if closet_item_ids:
        await db.closet_items.update_many(
            {"id": {"$in": closet_item_ids}, "user_id": user["id"]},
            {
                "$inc": {"wear_count": len(actual_dates)},
                "$set": {
                    "last_worn_at": actual_dates[-1],
                    "updated_at": now,
                },
            },
        )

    logger.info(
        "Saved outfit id=%s user_id=%s days=%d (%s)",
        outfit_id,
        user["id"],
        len(actual_dates),
        ",".join(actual_dates),
    )
    from app.services.sync_service import broadcast_sync_event
    await broadcast_sync_event(user["id"], "lookbook_updated", {"action": "create", "outfit_id": outfit_id})
    result = _safe_doc(doc)
    if carryover_docs:
        result["created_outfits"] = [_safe_doc(d) for d in [doc, *carryover_docs]]
    return result


@router.delete("/{outfit_id}")
async def delete_saved_outfit(
    outfit_id: str,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Delete a saved outfit."""
    db = get_db()
    existing = await db.outfits.find_one({"id": outfit_id, "user_id": user["id"]})
    if not existing:
        raise HTTPException(status_code=404, detail="Outfit not found")
        
    res = await db.outfits.delete_one({"id": outfit_id, "user_id": user["id"]})
    from app.services.sync_service import broadcast_sync_event
    await broadcast_sync_event(user["id"], "lookbook_updated", {"action": "delete", "outfit_id": outfit_id})
    return {"deleted": True, "id": outfit_id}


@router.post("/proposal/scheduled")
async def trigger_scheduled_proposal(
    payload: ScheduledProposalIn | None = None,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Generate 3 scheduled outfit suggestions based on user settings and persist as a stylist chat session."""
    from app.services.stylist_memory import (
        get_session,
        create_session,
        append_message,
        update_session,
    )
    s_set = user.get("scheduler_settings") or {}
    style_preference = s_set.get("style_dress_for") or "casual/daily dress"
    
    try:
        advice = await generate_scheduled_proposals(user, style_preference)
    except Exception as exc:
        logger.warning("Scheduled proposal generation failed, falling back: %s", exc)
        try:
            from app.services.scheduler import _generate_fallback_advice
            from app.services.styling_context import StylingContext
            ctx = await StylingContext.build(
                user,
                intent="scheduled_proposal",
                occasion=style_preference,
                prioritize=True,
                prioritize_limit=20,
            )
            advice = _generate_fallback_advice(ctx.prioritized_garments or ctx.eligible_garments, style_preference, weather_ctx=ctx.weather)
        except Exception as inner_exc:
            logger.error("Failed to generate fallback proposals: %s", inner_exc)
            raise HTTPException(status_code=500, detail=str(exc))

    session = None
    session_title = f"Daily suggestion: {style_preference}"[:80]
    req_session_id = payload.session_id if payload else None
    if req_session_id:
        session = await get_session(req_session_id, user["id"])
    
    if not session:
        session = await create_session(user["id"], title=session_title)
    elif not session.get("title") or session.get("title") in ("Untitled chat", "שיחה ללא שם", "New conversation", "Style advice"):
        await update_session(session["id"], user["id"], title=session_title)
        session["title"] = session_title

    user_text = f"Get tomorrow's scheduled outfit proposals for: {style_preference}"
    user_msg_doc = await append_message(
        session_id=session["id"],
        role="user",
        input_modality="text",
        transcript=user_text,
        context={"source_workflow": "scheduled"},
    )

    asst_msg_doc = await append_message(
        session_id=session["id"],
        role="assistant",
        input_modality="text",
        transcript=advice.get("reasoning_summary") or "",
        assistant_payload={
            **advice,
            "source_workflow": "scheduled",
        },
    )

    session = await get_session(session["id"], user["id"]) or session

    return {
        "advice": advice,
        "session": _safe_doc(session),
        "user_message_id": user_msg_doc.get("id"),
        "assistant_message_id": asst_msg_doc.get("id"),
    }


@router.post("/proposal/event")
async def trigger_event_proposal(
    payload: EventProposalIn,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Generate 3 event outfit suggestions based on user prompt and persist as a stylist chat session."""
    from app.services.stylist_memory import (
        get_session,
        create_session,
        append_message,
        update_session,
    )

    full_event_prompt = (
        f"{payload.event_name}: {payload.prompt}".strip().strip(":")
        if payload.event_name and payload.prompt
        else (payload.event_name or payload.prompt or "")
    )

    try:
        advice = await generate_event_proposals(
            user=user,
            event_prompt=full_event_prompt,
            location=payload.location,
            event_name=payload.event_name,
        )
    except Exception as exc:
        logger.exception("Event proposal generation failed, falling back to deterministic advice: %s", exc)
        try:
            from app.services.scheduler import _generate_fallback_advice
            from app.services.styling_context import StylingContext
            ctx = await StylingContext.build(
                user,
                intent="event_proposal",
                occasion=full_event_prompt,
                prioritize=True,
                prioritize_limit=40,
            )
            advice = _generate_fallback_advice(ctx.prioritized_garments or ctx.eligible_garments, style_dress_for=full_event_prompt, weather_ctx=ctx.weather)
        except Exception as inner_exc:
            logger.error("Failed to generate fallback event proposals: %s", inner_exc)
            raise HTTPException(status_code=500, detail=str(exc))

    session = None
    session_title = (payload.event_name or payload.prompt or "Event Outfit").strip()[:80]
    if payload.session_id:
        session = await get_session(payload.session_id, user["id"])
    
    if not session:
        session = await create_session(user["id"], title=session_title)
    elif not session.get("title") or session.get("title") in ("Untitled chat", "שיחה ללא שם", "New conversation", "Style advice"):
        await update_session(session["id"], user["id"], title=session_title)
        session["title"] = session_title

    # Build human-readable user text matching what the UI displays
    event_label = payload.event_name or "Special Event"
    loc_part = f" at {payload.location}" if payload.location else ""
    date_part = f" on {payload.date}" if payload.date else ""
    time_part = f" at {payload.time}" if payload.time else ""
    user_text = f'Suggest event outfits for "{event_label}"{loc_part}{date_part}{time_part}. Details: "{payload.prompt}".'

    user_msg_doc = await append_message(
        session_id=session["id"],
        role="user",
        input_modality="text",
        transcript=user_text,
        context={
            "source_workflow": "event",
            "event_name": payload.event_name,
            "location": payload.location,
            "date": payload.date,
            "time": payload.time,
        },
    )

    asst_msg_doc = await append_message(
        session_id=session["id"],
        role="assistant",
        input_modality="text",
        transcript=advice.get("reasoning_summary") or "",
        assistant_payload={
            **advice,
            "source_workflow": "event",
            "event_details": {
                "event_name": payload.event_name,
                "location": payload.location,
                "date": payload.date,
                "time": payload.time,
                "prompt": payload.prompt,
            },
        },
    )

    session = await get_session(session["id"], user["id"]) or session

    return {
        "advice": advice,
        "session": _safe_doc(session),
        "user_message_id": user_msg_doc.get("id"),
        "assistant_message_id": asst_msg_doc.get("id"),
    }


@router.post("/reject-item")
async def reject_item_suggestion(
    item_id: str = Body(..., embed=True),
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Record a suggestion rejection for a garment, returning if user should share it."""
    try:
        res = await reject_garment(user["id"], item_id)
        return res
    except ValueError as val_err:
        raise HTTPException(status_code=404, detail=str(val_err))
    except Exception as exc:
        logger.exception("Item rejection tracking failed")
        raise HTTPException(status_code=500, detail=str(exc))


@router.get("/notifications")
async def list_simulated_notifications(
    user: dict = Depends(get_current_user),
    limit: int = 50,
) -> dict[str, Any]:
    """List mock notifications sent to the user."""
    db = get_db()
    cursor = db.simulated_notifications.find({"user_id": user["id"]}).sort([("created_at", -1)]).limit(limit)
    rows = [doc async for doc in cursor]
    return {"notifications": [_safe_doc(r) for r in rows]}


@router.post("/notifications/clear")
async def clear_simulated_notifications(
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Clear all mock notifications for testing."""
    db = get_db()
    await db.simulated_notifications.delete_many({"user_id": user["id"]})
    return {"cleared": True}


class WebPushSubscriptionIn(BaseModel):
    # Web Push (VAPID) fields — required for browser push, optional for mobile
    endpoint: str | None = None
    expirationTime: int | None = None
    keys: dict[str, str] | None = None
    # Expo Push Token — supplied by mobile app instead of VAPID fields
    expo_push_token: str | None = None

@router.post("/webpush/subscribe")
async def webpush_subscribe(
    payload: WebPushSubscriptionIn,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Register a Web Push (VAPID) or Expo push token for the current user.

    Mobile clients send only ``expo_push_token``.
    Browser clients send ``endpoint`` + ``keys`` (VAPID).
    Both paths co-exist; one user document can hold both.
    """
    db = get_db()

    # ── Expo push token path (mobile) ──────────────────────────────────────
    if payload.expo_push_token:
        token = payload.expo_push_token
        # Store/update the token atomically (upsert-style: pull then push)
        await db.users.update_one(
            {"id": user["id"]},
            {"$pull": {"expo_push_tokens": token}},
        )
        await db.users.update_one(
            {"id": user["id"]},
            {"$push": {"expo_push_tokens": token}},
        )
        logger.info("Registered Expo push token for user_id=%s", user["id"])
        return {"subscribed": True, "provider": "expo"}

    # ── VAPID / Web Push path (browser) ────────────────────────────────────
    if not payload.endpoint or not payload.keys:
        from fastapi import HTTPException
        raise HTTPException(
            status_code=422,
            detail="Either expo_push_token or (endpoint + keys) must be provided.",
        )

    sub_dict = payload.model_dump(exclude={"expo_push_token"})

    # Deduplicate existing subscriptions by endpoint and append the current one
    existing_subs = (user.get("web_push_subscriptions") or [])
    deduped_subs = []
    seen_eps = set()
    for s in existing_subs:
        ep = s.get("endpoint")
        if ep and ep != payload.endpoint and ep not in seen_eps:
            seen_eps.add(ep)
            deduped_subs.append(s)
    deduped_subs.append(sub_dict)

    update_doc: dict[str, Any] = {"web_push_subscriptions": deduped_subs}
    if isinstance(user.get("scheduler_settings"), dict):
        update_doc["scheduler_settings.push_enabled"] = True
    else:
        update_doc["scheduler_settings"] = {"push_enabled": True}

    await db.users.update_one(
        {"id": user["id"]},
        {"$set": update_doc},
    )
    logger.info("Registered web push subscription for user_id=%s", user["id"])
    return {"subscribed": True, "provider": "vapid"}


@router.post("/webpush/unsubscribe")
async def webpush_unsubscribe(
    endpoint: str = Body(..., embed=True),
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Remove a Web Push subscription for the current user."""
    db = get_db()
    await db.users.update_one(
        {"id": user["id"]},
        {"$pull": {"web_push_subscriptions": {"endpoint": endpoint}}}
    )
    logger.info("Unsubscribed web push endpoint for user_id=%s", user["id"])
    return {"unsubscribed": True}


@router.get("/webpush/vapid-key")
async def get_vapid_key(
    user: dict = Depends(get_current_user),
) -> dict[str, str]:
    """Get the VAPID public key for frontend push registration."""
    from app.config import settings
    return {"public_key": settings.VAPID_PUBLIC_KEY}


@router.post("/webpush/test")
async def webpush_test(
    payload_in: dict[str, Any] = Body(default={}),
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Send an immediate test push notification with the user's active daily proposal to all registered devices."""
    from app.services.push_service import send_push_notification
    from app.services.scheduler import get_localized_scheduler_notification

    db = get_db()
    req_lang = payload_in.get("language") if isinstance(payload_in, dict) else None
    user_lang = (req_lang or user.get("preferred_language") or "en").lower().split("-")[0]
    if req_lang and req_lang != user.get("preferred_language"):
        await db.users.update_one({"id": user["id"]}, {"$set": {"preferred_language": user_lang}})
        user["preferred_language"] = user_lang

    force_gen = bool(payload_in.get("force")) if isinstance(payload_in, dict) else False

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

    from app.services.daily_proposal_service import (
        find_active_daily_proposal,
        generate_and_save_daily_proposal,
        has_proposal_language_mismatch,
    )

    # Find the active daily proposal (tomorrow first, then today)
    prop = None
    if not force_gen:
        lookup = await find_active_daily_proposal(db, user, upgrade_bare_description=False)
        prop = lookup["proposal"]
        target_date_str = lookup["target_date"]
        is_next_day = lookup["is_next_day"]
    else:
        target_date_str = tomorrow_str
        is_next_day = True

    # If still no proposal or language mismatch, regenerate
    has_lang_mismatch = has_proposal_language_mismatch(prop, user_lang)
    if force_gen or not prop or not prop.get("items") or has_lang_mismatch:
        prop = await generate_and_save_daily_proposal(user, tomorrow_str, force=True, db=db)
        target_date_str = tomorrow_str
        is_next_day = True
    outfit_name = prop.get("outfit_name") or prop.get("title") or "Daily Look"
    items = prop.get("items", [])
    item_names = [it.get("title") or it.get("name") or it.get("role", "") for it in items[:3]]
    sched_style_option = sched.get("style_option") or sched.get("style")
    if sched_style_option == "tags":
        selected_tags = sched.get("selected_tags")
        if isinstance(selected_tags, list) and selected_tags:
            style_option = ", ".join(str(t) for t in selected_tags if t).strip()
        elif sched.get("custom_style"):
            style_option = sched.get("custom_style").strip()
        else:
            style_option = "casual"
    elif sched_style_option == "custom":
        style_option = (sched.get("custom_style") or sched.get("style_dress_for") or "casual").strip()
    else:
        style_option = (sched.get("style_dress_for") or sched_style_option or "casual").strip()

    if not style_option or style_option in ("custom", "tags"):
        style_option = "casual"

    title, body = get_localized_scheduler_notification(
        lang=user_lang,
        style_option=style_option,
        is_next_day=is_next_day,
        outfit_name=outfit_name,
        item_names=item_names,
    )

    lightweight_proposals = [
        {
            "id": prop.get("id"),
            "name": outfit_name,
            "title": outfit_name,
            "items": [
                {
                    "id": it.get("closet_item_id") or it.get("id"),
                    "closet_item_id": it.get("closet_item_id") or it.get("id"),
                    "title": it.get("title") or it.get("name") or it.get("description"),
                    "name": it.get("name") or it.get("title") or it.get("description"),
                    "role": it.get("role") or it.get("category"),
                    "category": it.get("category") or it.get("role"),
                    "clean_image_url": it.get("clean_image_url") if (isinstance(it.get("clean_image_url"), str) and not it.get("clean_image_url", "").startswith("data:")) else None,
                    "image_url": it.get("image_url") if (isinstance(it.get("image_url"), str) and not it.get("image_url", "").startswith("data:")) else None,
                    "color": it.get("color"),
                }
                for it in items
            ]
        }
    ]

    payload = {
        "url": f"/stylist?tab=match&date={target_date_str}&view=proposal",
        "target_date": target_date_str,
        "tag": f"daily-suggestions-{target_date_str}",
        "proposals": lightweight_proposals,
    }

    res = await send_push_notification(
        user_id=user["id"],
        title=title,
        body=body,
        payload=payload,
    )
    try:
        from app.services.sync_service import broadcast_sync_event
        await broadcast_sync_event(
            user["id"],
            "daily_suggestions_updated",
            {"proposal_id": prop.get("id"), "date": target_date_str},
        )
    except Exception:
        pass
    return {"success": True, "result": res, "title": title, "body": body, "target_date": target_date_str}


class UpdateOutfitUsageIn(BaseModel):
    date: str | None = None
    time: str | None = None
    location: str | None = None
    event_name: str | None = None


class UpdateOutfitIn(BaseModel):
    name: str | None = None
    description: str | None = None
    garments: list[GarmentItemIn] | None = None
    aesthetic_evaluation: dict[str, Any] | None = None
    usage: UpdateOutfitUsageIn | None = None
    write_to_calendar: bool | None = None


@router.patch("/{outfit_id}")
async def update_saved_outfit(
    outfit_id: str,
    payload: UpdateOutfitIn,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Update a saved outfit's metadata or garments (re-evaluating aesthetics & replacements)."""
    db = get_db()
    existing = await db.outfits.find_one({"id": outfit_id, "user_id": user["id"]})
    if not existing:
        raise HTTPException(status_code=404, detail="Outfit not found")

    update_doc: dict[str, Any] = {}
    if payload.name is not None:
        update_doc["name"] = payload.name

    if payload.description is not None:
        update_doc["description"] = payload.description

    if payload.usage is not None:
        usage = existing.get("usage") or {}
        old_date = usage.get("date")
        usage_payload = payload.usage.model_dump(exclude_unset=True)
        new_date = usage_payload.get("date")

        # If rescheduled/scheduled to a new date, increment wear count
        if new_date and new_date != old_date:
            update_doc["use_count"] = existing.get("use_count", 0) + 1

        usage.update(usage_payload)
        update_doc["usage"] = usage

    if payload.garments is not None:
        old_garments = list(existing.get("garments") or existing.get("items") or [])
        hydrated_garments: list[dict[str, Any]] = []
        eval_inputs: list[dict[str, Any]] = []
        for g in payload.garments:
            g_dict = g.model_dump()
            cid = g.closet_item_id or g_dict.get("id")
            item = None
            if cid:
                item = await db.closet_items.find_one({"id": cid, "user_id": user["id"]}, {"_id": 0})
            title_val = g_dict.get("title")
            if not item and title_val and title_val != "Garment":
                item = await db.closet_items.find_one(
                    {"user_id": user["id"], "title": {"$regex": f"^{re.escape(title_val)}$", "$options": "i"}},
                    {"_id": 0},
                )
            if item:
                g_dict["closet_item_id"] = item["id"]
                g_dict["id"] = item["id"]
                if not g_dict.get("title") or g_dict.get("title") == "Garment":
                    g_dict["title"] = item.get("title") or item.get("name")
                variants = item.get("image_variants") or {}
                webp_large = (variants.get("webp") or {}).get("large") if isinstance(variants, dict) else None
                pref = item.get("preferred_image_view") or item.get("preferred_view")
                if pref in ("clean", "original"):
                    primary_img = item.get("clean_image_url") or item.get("reconstructed_image_url")
                else:
                    primary_img = item.get("reconstructed_image_url") or item.get("clean_image_url")
                best_img = (
                    primary_img
                    or g_dict.get("image_url")
                    or item.get("cutout_url")
                    or webp_large
                    or item.get("thumbnail_data_url")
                    or item.get("image_url")
                    or item.get("segmented_image_url")
                    or item.get("original_image_url")
                )
                if isinstance(best_img, str) and best_img.startswith("data:image/") and len(best_img) > 15_000:
                    from app.services.upload_manager import UploadManager

                    best_img = await UploadManager.upload_data_url(best_img)
                g_dict["image_url"] = best_img
                g_dict["clean_image_url"] = best_img
                eval_inputs.append({**item, "role": g_dict.get("role") or item.get("category"), "closet_item_id": item["id"]})
            else:
                eval_inputs.append(dict(g_dict))
            hydrated_garments.append(g_dict)

        update_doc["garments"] = hydrated_garments
        update_doc["items"] = hydrated_garments

        usage_ctx = update_doc.get("usage") or existing.get("usage") or {}
        all_closet: list[dict[str, Any]] = []
        # Re-evaluate against the user's closet so returned outfit has fresh scores & replacement chips
        try:
            from app.services.outfit_aesthetics import evaluate_outfit_aesthetics

            all_closet = await db.closet_items.find({"user_id": user["id"]}, {"_id": 0}).to_list(length=500)
            event_name = usage_ctx.get("event_name")
            events = [{"title": event_name}] if event_name else None
            fresh_eval = evaluate_outfit_aesthetics(
                eval_inputs,
                user_profile=user,
                weather=existing.get("weather"),
                location=usage_ctx.get("location"),
                occasion=existing.get("occasion") or existing.get("prompt") or "daily",
                calendar_events=events,
                closet_items=all_closet,
            )
            update_doc["aesthetic_evaluation"] = fresh_eval
        except Exception as eval_exc:
            logger.warning("Failed to re-evaluate updated outfit %s: %s", outfit_id, eval_exc)
            if payload.aesthetic_evaluation is not None:
                update_doc["aesthetic_evaluation"] = payload.aesthetic_evaluation

        # Reconcile outfit caption/description whenever garments were swapped, added, or removed
        try:
            old_by_id = {
                str(it.get("closet_item_id") or it.get("id") or ""): dict(it)
                for it in old_garments
                if isinstance(it, dict) and (it.get("closet_item_id") or it.get("id"))
            }
            new_ids = {
                str(it.get("closet_item_id") or it.get("id") or "")
                for it in hydrated_garments
                if isinstance(it, dict) and (it.get("closet_item_id") or it.get("id"))
            }
            closet_by_id = {str(d.get("id")): d for d in all_closet if isinstance(d, dict) and d.get("id")}
            removed_items = [
                {**closet_by_id.get(cid, {}), **it}
                for cid, it in old_by_id.items()
                if cid not in new_ids
            ]
            added_items = [
                it
                for it in eval_inputs
                if str(it.get("closet_item_id") or it.get("id") or "") not in old_by_id
            ]
            if removed_items or added_items:
                from app.services.outfit_guardrails import reconcile_outfit_narrative

                user_lang = str(
                    existing.get("language") or user.get("preferred_language") or "en"
                ).lower().split("-")[0]
                sync_rec = {
                    "why": (
                        payload.description
                        if payload.description is not None
                        else existing.get("description")
                    )
                    or ""
                }
                reconcile_outfit_narrative(
                    sync_rec,
                    eval_inputs,
                    ["User replaced items in Outfit Planner"] if removed_items else [],
                    str(existing.get("occasion") or existing.get("prompt") or ""),
                    lang=user_lang,
                    removed_items=removed_items,
                    added_items=added_items,
                    weather=existing.get("weather"),
                    location=usage_ctx.get("location"),
                )
                if sync_rec.get("why"):
                    update_doc["description"] = sync_rec["why"]
        except Exception as nar_exc:
            logger.warning("Failed to reconcile description for updated outfit %s: %s", outfit_id, nar_exc)
    elif payload.aesthetic_evaluation is not None:
        update_doc["aesthetic_evaluation"] = payload.aesthetic_evaluation

    if update_doc:
        update_doc["updated_at"] = datetime.now(timezone.utc).isoformat()
        await db.outfits.update_one(
            {"id": outfit_id, "user_id": user["id"]},
            {"$set": update_doc},
        )
        if payload.garments is not None:
            from app.services.sync_service import broadcast_sync_event
            await broadcast_sync_event(user["id"], "lookbook_updated", {"action": "update", "outfit_id": outfit_id})

    res_doc = await db.outfits.find_one({"id": outfit_id, "user_id": user["id"]})
    return _safe_doc(res_doc)


from app.services.security_validator import decode_share_card_image, validate_share_card_b64


@router.post("/{outfit_id}/share-card")
async def save_outfit_share_card(
    outfit_id: str,
    image_b64: str = Body(..., embed=True),
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Store the base64-encoded share card for an outfit owned by the caller."""
    validated_b64 = validate_share_card_b64(image_b64)
    db = get_db()
    existing = await db.outfits.find_one({"id": outfit_id, "user_id": user["id"]})
    if not existing:
        # Fallback to shared_outfits collection if shared, enforcing strict ownership
        existing_shared = await db.shared_outfits.find_one({"id": outfit_id})
        if not existing_shared:
            raise HTTPException(status_code=404, detail="Outfit not found")
        owner_uid = existing_shared.get("owner_id") or existing_shared.get("user_id")
        if not owner_uid or owner_uid != user["id"]:
            raise HTTPException(status_code=403, detail="Not authorized to modify this shared outfit")
        await db.shared_outfits.update_one(
            {
                "id": outfit_id,
                "$or": [{"owner_id": user["id"]}, {"user_id": user["id"]}],
            },
            {"$set": {"share_card_b64": validated_b64, "updated_at": datetime.now(timezone.utc).isoformat()}},
        )
        return {
            "share_card_url": f"/api/v1/outfits/{outfit_id}/share-card/image",
            "share_url": f"/shared/{outfit_id}",
        }
    
    await db.outfits.update_one(
        {"id": outfit_id, "user_id": user["id"]},
        {"$set": {"share_card_b64": validated_b64, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    return {
        "share_card_url": f"/api/v1/outfits/{outfit_id}/share-card/image",
        "share_url": f"/shared/{outfit_id}",
    }


class EvaluateOutfitItemIn(BaseModel):
    id: str | None = None
    closet_item_id: str | None = None
    role: str | None = None
    category: str | None = None
    sub_category: str | None = None
    item_type: str | None = None
    formality: str | None = None
    title: str | None = None
    name: str | None = None
    color: str | None = None
    colors: list[Any] | None = None
    pattern: str | None = None
    material: str | None = None
    fit: str | None = None
    cut: str | None = None
    silhouette: str | None = None
    sleeve_length: str | None = None
    dress_code: str | None = None
    tags: list[str] | None = None


class EvaluateOutfitIn(BaseModel):
    items: list[EvaluateOutfitItemIn] = []
    weather: dict[str, Any] | None = None
    location: str | None = None
    occasion: str | None = "daily"
    event_name: str | None = None
    target_date: str | None = None
    include_replacements: bool = True


@router.post("/evaluate")
async def evaluate_outfit_endpoint(
    payload: EvaluateOutfitIn,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Evaluate a user-assembled or previewed outfit against all RAG aesthetic, layering, weather, location, and event rules."""
    from app.services.outfit_aesthetics import evaluate_outfit_aesthetics
    from app.services.styling_context import StylingContext

    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    raw_target = (payload.target_date or "").strip()[:10]
    is_past_date = bool(raw_target and len(raw_target) == 10 and raw_target < today_str)
    effective_target_date = raw_target if (raw_target and len(raw_target) == 10) else today_str
    # Never evaluate past/historical outfits (e.g. a summer look viewed in winter) against today's live weather.
    should_fetch_weather = payload.weather is None and not is_past_date
    ctx = await StylingContext.build(
        user,
        intent="evaluate",
        occasion=payload.occasion or "daily",
        target_date=effective_target_date,
        include_weather=should_fetch_weather,
        weather_override=payload.weather,
        include_calendar=False,
    )
    closet_by_id = {str(it.get("id")): it for it in ctx.all_garments if it.get("id")}

    hydrated_items: list[dict[str, Any]] = []
    for raw_it in payload.items:
        it_dict = raw_it.model_dump(exclude_none=True)
        cid = str(it_dict.get("closet_item_id") or it_dict.get("id") or "")
        if cid and cid in closet_by_id:
            merged = {**closet_by_id[cid], **it_dict}
            hydrated_items.append(merged)
        else:
            hydrated_items.append(it_dict)

    events = [{"title": payload.event_name}] if payload.event_name else None
    result = evaluate_outfit_aesthetics(
        hydrated_items,
        user_profile=user,
        weather=ctx.weather,
        location=payload.location or ctx.location,
        occasion=payload.occasion or "daily",
        calendar_events=events,
        closet_items=ctx.eligible_garments if payload.include_replacements else None,
    )
    return result


@router.get("/{outfit_id}/share-card/image")
async def get_outfit_share_card_image(outfit_id: str) -> Response:
    """Serve the verified raster image of the outfit's share card."""
    db = get_db()
    doc = await db.outfits.find_one({"id": outfit_id})
    if not doc or not doc.get("share_card_b64"):
        # Check shared_outfits
        doc = await db.shared_outfits.find_one({"id": outfit_id})
        if not doc or not doc.get("share_card_b64"):
            raise HTTPException(status_code=404, detail="Share card image not found")

    img_bytes, safe_media_type = decode_share_card_image(doc["share_card_b64"])
    return Response(
        content=img_bytes,
        media_type=safe_media_type,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; script-src 'none'; style-src 'none'; sandbox",
        },
    )




