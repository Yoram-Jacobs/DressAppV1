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

    # Update closet items wear_count and last_worn_at on wear/unwear.
    # If a scheduled outfit already exists for this date (created by save_outfit, which
    # already incremented wear_count for single/multi-day spans), skip duplicate +1 here.
    if body.action == "wear":
        existing_scheduled = None
        try:
            existing_scheduled = await db.outfits.find_one(
                {"user_id": user["id"], "usage.date": today_str, "source_workflow": "scheduled"},
                {"id": 1},
            )
        except Exception as chk_err:
            logger.debug("Could not check existing scheduled outfit for wear dedupe: %s", chk_err)
        if not existing_scheduled:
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
    """Update an existing daily outfit proposal's items in place (thin adapter over DailyProposalService)."""
    check_scheduler_access(user)
    from app.services.daily_proposal_service import update_daily_proposal_doc

    return await update_daily_proposal_doc(
        proposal_id,
        user,
        body.items or [],
        title=body.title,
        description=body.description,
        db=get_db(),
        weather_resolver=resolve_user_target_weather,
        location_resolver=resolve_user_location,
        sync_broadcaster=broadcast_sync_event,
    )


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
