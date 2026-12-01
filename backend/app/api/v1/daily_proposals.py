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
            return doc
        return await _generate_and_save_daily_proposal(user, date, force=False)

    # 2. Check tomorrow's proposal (pushed the day before for advance prep)
    tom_doc = await db.daily_proposals.find_one(
        {"user_id": user["id"], "date": tomorrow_str, "dismissed": {"$ne": True}},
        {"_id": 0},
        sort=[("worn", -1), ("created_at", -1)],
    )

    # 3. Check today's proposal (e.g. prepared yesterday for today)
    today_doc = await db.daily_proposals.find_one(
        {"user_id": user["id"], "date": today_str, "dismissed": {"$ne": True}},
        {"_id": 0},
        sort=[("worn", -1), ("created_at", -1)],
    )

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
        "color": 1,
        "colors": 1,
        "material": 1,
        "pattern": 1,
        "season": 1,
        "dress_code": 1,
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
    from app.services.stylist_scheduler_brain import get_recent_wardrobe_history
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

    prefs = resolve_scheduler_preferences(user, occasion=occasion)
    is_tags_mode = prefs["is_tags_filter"]
    filter_tags = prefs["filter_tags"]
    user_description = prefs["description"]
    user_lang = ((user or {}).get("preferred_language") or "en").lower().split("-")[0]

    # 1. Try AI-powered recommendation first (curates 1 daily outfit)
    selected_items: list[dict[str, Any]] = []
    proposal_title = "Look of the Day"
    proposal_desc = "Curated based on your style profile, weather conditions, and closet harmony."
    proposal_harmony = 94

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
            is_heavy_coat_garment,
            is_rain_appropriate_outerwear,
            is_rainy_weather,
            is_sleeveless_garment,
            is_sleeveless_or_short_tee,
            is_sweat_or_knit_layer,
            is_warm_or_long_sleeve_top,
            requires_thermal_layering,
        )
        from app.services.stylist_scheduler_brain import _description_mandates_short_sleeve
        from app.services.stylist_qa_engine import is_shorts_garment

        needs_layering, thermal_assessment = requires_thermal_layering(
            target_weather, occasion=effective_occasion
        )
        is_rain = is_rainy_weather(target_weather)

        selected_items = []
        # Categorize items into buckets
        tops = [i for i in items if _cat(i) == "top"]
        bottoms = [i for i in items if _cat(i) == "bottom"]
        shoes = [i for i in items if _cat(i) == "shoes"]
        dresses = [i for i in items if _cat(i) == "dress"]
        outerwear = [i for i in items if _cat(i) == "outerwear"]
        accessories = [i for i in items if _cat(i) == "accessory"]

        if is_tags_mode and filter_tags:
            tagged_tops = [i for i in tops if item_has_any_tag(i, filter_tags)]
            if tagged_tops:
                if needs_layering and not outerwear and not any(is_warm_or_long_sleeve_top(i) for i in tagged_tops):
                    tagged_ids = {i.get("id") for i in tagged_tops}
                    tagged_tops = tagged_tops + [i for i in tops if i.get("id") not in tagged_ids and is_warm_or_long_sleeve_top(i)]
                tops = tagged_tops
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
                outerwear = tagged_outerwear
            tagged_accessories = [i for i in accessories if item_has_any_tag(i, filter_tags)]
            accessories = tagged_accessories

        # Sort each bucket: heavily penalize recent items, prioritize unworn/fewer wears, matching custom style tag, with date-salted jitter
        def _fallback_sort_key(item: dict) -> tuple:
            iid = str(item.get("id") or "")
            days_ago = recent_item_weights.get(iid)
            recent_penalty = 0
            if days_ago is not None:
                if days_ago <= 0:
                    recent_penalty = 1000
                elif days_ago == 1:
                    recent_penalty = 600
                elif days_ago == 2:
                    recent_penalty = 400
                elif days_ago == 3:
                    recent_penalty = 250
                elif days_ago <= 7:
                    recent_penalty = max(80, 180 - days_ago * 15)
                elif days_ago <= 14:
                    recent_penalty = 50
                else:
                    recent_penalty = 20
            elif iid in past_item_ids:
                recent_penalty = 600

            last_worn = str(item.get("last_worn_at") or "")
            if last_worn:
                try:
                    lw_date = datetime.strptime(last_worn[:10], "%Y-%m-%d").date()
                    tgt_date = datetime.strptime(str(date_str)[:10], "%Y-%m-%d").date()
                    diff_days = (tgt_date - lw_date).days
                    if diff_days <= 0:
                        recent_penalty = max(recent_penalty, 1000)
                    elif diff_days == 1:
                        recent_penalty = max(recent_penalty, 600)
                    elif diff_days == 2:
                        recent_penalty = max(recent_penalty, 400)
                    elif diff_days == 3:
                        recent_penalty = max(recent_penalty, 250)
                    elif diff_days <= 7:
                        recent_penalty = max(recent_penalty, 100)
                    elif diff_days <= 14:
                        recent_penalty = max(recent_penalty, 40)
                except Exception:
                    pass

            last_suggested = str(item.get("last_suggested_at") or "")
            if last_suggested:
                try:
                    ls_date = datetime.strptime(last_suggested[:10], "%Y-%m-%d").date()
                    tgt_date = datetime.strptime(str(date_str)[:10], "%Y-%m-%d").date()
                    diff_days = (tgt_date - ls_date).days
                    if diff_days <= 0:
                        recent_penalty = max(recent_penalty, 800)
                    elif diff_days == 1:
                        recent_penalty = max(recent_penalty, 450)
                    elif diff_days == 2:
                        recent_penalty = max(recent_penalty, 250)
                    elif diff_days <= 7:
                        recent_penalty = max(recent_penalty, 80)
                except Exception:
                    pass

            wear_count = item.get("wear_count") or 0
            wear_penalty = min(wear_count * 20, 200)
            unworn_bonus = -50 if (wear_count == 0 and not last_worn) else 0

            sched_ctx = user.get("scheduler_settings") or {}
            style_score = calculate_garment_style_score(
                item,
                effective_occasion,
                is_tags_mode=is_tags_mode,
                occupation=user.get("occupation"),
                respect_occupation=sched_ctx.get("respect_occupation", True),
                user_gender=user.get("gender"),
                description=user_description,
            )
            is_general_casual = (
                not is_tags_mode
                and not user_description
                and (not effective_occasion or effective_occasion.lower() in ("casual", "daily", "everyday", "יומיומי"))
            )
            normalized_style = min(style_score, 20) if is_general_casual else style_score

            thermal_penalty = 0
            thermal_fit_bonus = 0
            item_cat = _cat(item)
            if thermal_assessment is not None:
                if not thermal_assessment.shorts_allowed and is_shorts_garment(item):
                    thermal_penalty = 800
                elif not thermal_assessment.heavy_coat_allowed and is_heavy_coat_garment(item):
                    thermal_penalty = 800
                elif needs_layering:
                    if item_cat == "top":
                        if is_sleeveless_garment(item) and thermal_assessment.activity_level != "high":
                            thermal_penalty = 600
                        elif is_sweat_or_knit_layer(item):
                            thermal_fit_bonus = 40
                        elif is_warm_or_long_sleeve_top(item):
                            thermal_fit_bonus = 25
                    elif item_cat == "outerwear":
                        thermal_fit_bonus = 35 if (is_rain and is_rain_appropriate_outerwear(item)) else 15

            date_seed = f"{date_str}_{iid}"
            jitter = (abs(hash(date_seed)) % 1000) / 1000.0
            return (thermal_penalty, recent_penalty, wear_penalty + unworn_bonus, -thermal_fit_bonus, -normalized_style, jitter)

        tops.sort(key=_fallback_sort_key)
        bottoms.sort(key=_fallback_sort_key)
        shoes.sort(key=_fallback_sort_key)
        dresses.sort(key=_fallback_sort_key)
        outerwear.sort(key=_fallback_sort_key)
        accessories.sort(key=_fallback_sort_key)

        # Decide whether dress or top+bottom
        use_dress = bool(dresses and (not tops or not bottoms or random.random() < 0.25))

        if use_dress and dresses:
            d0 = dresses[0]
            selected_items.append({
                "id": d0.get("id"),
                "closet_item_id": d0.get("id"),
                "role": "dress",
                "name": d0.get("title") or d0.get("name") or "Dress",
                "category": d0.get("category"),
                "image_url": _best_img(d0),
            })
        else:
            if tops:
                t0 = tops[0]
                if needs_layering and not outerwear and is_sleeveless_or_short_tee(t0):
                    short_mandated = _description_mandates_short_sleeve(user_description) and not is_sleeveless_garment(t0)
                    if not short_mandated:
                        warm_cand = next((tc for tc in tops if is_warm_or_long_sleeve_top(tc)), None)
                        if warm_cand:
                            t0 = warm_cand
                selected_items.append({
                    "id": t0.get("id"),
                    "closet_item_id": t0.get("id"),
                    "role": "top",
                    "name": t0.get("title") or t0.get("name") or "Top",
                    "category": t0.get("category"),
                    "image_url": _best_img(t0),
                })
            if bottoms:
                b0 = bottoms[0]
                if user_description and tops:
                    for b_cand in bottoms:
                        if not violates_description_pairing([tops[0], b_cand], user_description):
                            b0 = b_cand
                            break
                selected_items.append({
                    "id": b0.get("id"),
                    "closet_item_id": b0.get("id"),
                    "role": "bottom",
                    "name": b0.get("title") or b0.get("name") or "Bottom",
                    "category": b0.get("category"),
                    "image_url": _best_img(b0),
                })

        if shoes:
            s0 = shoes[0]
            selected_items.append({
                "id": s0.get("id"),
                "closet_item_id": s0.get("id"),
                "role": "shoes",
                "name": s0.get("title") or s0.get("name") or "Shoes",
                "category": s0.get("category"),
                "image_url": _best_img(s0),
            })

        # Always include outerwear when thermal comfort / rain requires it; optional otherwise
        if outerwear and (needs_layering or random.random() < 0.5):
            ow_pool = list(outerwear)
            if thermal_assessment is not None and not thermal_assessment.heavy_coat_allowed:
                light_ow = [o for o in ow_pool if not is_heavy_coat_garment(o)]
                if light_ow or not is_rain:
                    ow_pool = light_ow
            if ow_pool:
                ow0 = ow_pool[0]
                if user_description:
                    ow0 = next(
                        (o for o in ow_pool if not violates_description_pairing(selected_items + [o], user_description)),
                        ow_pool[0],
                    )
                selected_items.append({
                    "id": ow0.get("id"),
                    "closet_item_id": ow0.get("id"),
                    "role": "outerwear",
                    "name": ow0.get("title") or ow0.get("name") or "Outerwear",
                    "category": ow0.get("category"),
                    "image_url": _best_img(ow0),
                })

        # Optionally add accessory
        if accessories and random.random() < 0.4:
            acc0 = accessories[0]
            selected_items.append({
                "id": acc0.get("id"),
                "closet_item_id": acc0.get("id"),
                "role": "accessory",
                "name": acc0.get("title") or acc0.get("name") or "Accessory",
                "category": acc0.get("category"),
                "image_url": _best_img(acc0),
            })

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
        selected_items.sort(key=lambda it: _ROLE_ORDER.get(str(it.get("role") or "").lower(), 99))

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
    proposal_harmony = compute_outfit_harmony_score(
        score_inputs,
        weather=target_weather,
        occasion=effective_occasion,
    )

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
