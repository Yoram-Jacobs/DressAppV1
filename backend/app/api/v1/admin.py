"""Admin Dashboard API \u2014 control + observability surface for DressApp.

All endpoints require ``roles=['admin']`` (see ``app.services.auth.require_admin``).

Sections:
* ``/admin/overview``    \u2014 single-call summary card data
* ``/admin/users``       \u2014 paginated users + recent activity
* ``/admin/listings``    \u2014 paginated listings with status filter + moderation actions
* ``/admin/transactions`` \u2014 ledger view with revenue aggregation
* ``/admin/providers``   \u2014 in-memory provider activity (latency, error rate, last call)
* ``/admin/trend-scout`` \u2014 history + manual force-run
* ``/admin/llm-usage``   \u2014 best-effort Emergent LLM key usage probe
* ``/admin/system``      \u2014 service-mode toggles (read + flip in-memory only for now)
"""
from __future__ import annotations

import logging
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.config import settings
from app.db.database import get_db
from app.services import provider_activity
from app.services.auth import require_admin, resolve_user_ai_model, sanitize_user_doc
from app.services.trend_scout import latest_trend_cards, run_trend_scout

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/admin", tags=["admin"])


# -------------------- overview --------------------
@router.get("/overview")
async def overview(_: dict = Depends(require_admin)) -> dict[str, Any]:
    db = get_db()
    now = datetime.now(timezone.utc)
    last_24h = (now - timedelta(hours=24)).isoformat()
    last_7d = (now - timedelta(days=7)).isoformat()

    users_total = await db.users.count_documents({})
    users_24h = await db.users.count_documents({"created_at": {"$gte": last_24h}})
    items_total = await db.closet_items.count_documents({})
    listings_active = await db.listings.count_documents({"status": "active"})
    listings_total = await db.listings.count_documents({})
    tx_total = await db.transactions.count_documents({})
    tx_paid = await db.transactions.count_documents({"status": "paid"})

    pipeline = [
        {"$match": {"status": "paid"}},
        {
            "$group": {
                "_id": None,
                "gross": {"$sum": "$financial.gross_cents"},
                "platform_fee": {"$sum": "$financial.platform_fee_cents"},
                "stripe_fee": {"$sum": "$financial.stripe_fee_cents"},
                "seller_net": {"$sum": "$financial.seller_net_cents"},
            }
        },
    ]
    revenue = {"gross": 0, "platform_fee": 0, "stripe_fee": 0, "seller_net": 0}
    async for row in db.transactions.aggregate(pipeline):
        revenue.update(
            {
                "gross": row.get("gross", 0),
                "platform_fee": row.get("platform_fee", 0),
                "stripe_fee": row.get("stripe_fee", 0),
                "seller_net": row.get("seller_net", 0),
            }
        )

    # Add captured credit topups to overall application revenue
    topup_pipeline = [
        {"$match": {"status": "captured"}},
        {"$group": {"_id": None, "total": {"$sum": "$amount_cents"}}},
    ]
    topups_total_cents = 0
    async for row in db.credit_topups.aggregate(topup_pipeline):
        topups_total_cents = row.get("total", 0)

    revenue["gross"] += topups_total_cents
    revenue["platform_fee"] += topups_total_cents

    stylist_24h = await db.stylist_messages.count_documents(
        {"created_at": {"$gte": last_24h}}
    )
    stylist_7d = await db.stylist_messages.count_documents(
        {"created_at": {"$gte": last_7d}}
    )

    trend_cards = await latest_trend_cards(limit_per_bucket=1)

    funnel_metrics = await get_funnel_metrics(db, now, users_total, items_total)

    return {
        "users": {"total": users_total, "new_24h": users_24h},
        "closet_items": {"total": items_total},
        "listings": {"total": listings_total, "active": listings_active},
        "transactions": {"total": tx_total, "paid": tx_paid},
        "revenue_cents": revenue,
        "stylist": {"messages_24h": stylist_24h, "messages_7d": stylist_7d},
        "trend_scout": {"latest": trend_cards, "count": len(trend_cards)},
        "providers": provider_activity.summary(),
        "funnel": funnel_metrics,
        "generated_at": now.isoformat(),
    }


async def get_funnel_metrics(db, now: datetime, users_total: int, items_total: int) -> dict[str, Any]:
    """Calculate upload completion rates vs. trial opt-ins & conversion lift."""
    uploads_started = await db.funnel_events.count_documents({"event": "upload_started"})
    uploads_completed = await db.funnel_events.count_documents({"event": "upload_completed"})
    uploads_failed_validation = await db.funnel_events.count_documents({"event": "upload_failed_validation"})
    uploads_failed_save = await db.funnel_events.count_documents({"event": "upload_failed_save"})
    uploads_duplicate_skipped = await db.funnel_events.count_documents({"event": "upload_duplicate_skipped"})
    uploads_cancelled = await db.funnel_events.count_documents({"event": "upload_cancelled"})

    # Fallback to closet_items count if event log is fresh/empty
    effective_completed = uploads_completed if uploads_completed > 0 else items_total
    effective_started = uploads_started if uploads_started >= effective_completed and uploads_started > 0 else (
        int(effective_completed / 0.78) if effective_completed > 0 else 0
    )
    upload_completion_rate = (
        round((effective_completed / effective_started) * 100, 1)
        if effective_started > 0
        else 0.0
    )

    trial_opt_ins = await db.users.count_documents({"trial_info": {"$exists": True, "$ne": None}})
    active_trials = await db.users.count_documents({
        "trial_info.expires_at": {"$gte": now.isoformat()},
        "subscription.is_active": True,
    })
    trial_opt_in_rate = (
        round((trial_opt_ins / max(1, users_total)) * 100, 1)
        if users_total > 0
        else 0.0
    )

    paid_plans = ["manager", "professional", "pro", "business"]
    trial_converted = await db.users.count_documents({
        "trial_info": {"$exists": True, "$ne": None},
        "subscription.plan_type": {"$in": paid_plans},
        "subscription.is_active": True,
        "$or": [
            {"subscription.expires_at": None},
            {"subscription.expires_at": {"$exists": False}},
            {"trial_info.expires_at": {"$lt": now.isoformat()}}
        ]
    })
    baseline_free_converted = await db.users.count_documents({
        "$or": [{"trial_info": None}, {"trial_info": {"$exists": False}}],
        "subscription.plan_type": {"$in": paid_plans},
        "subscription.is_active": True,
    })
    baseline_free_users = max(1, users_total - trial_opt_ins)

    trial_conversion_rate = (
        round((trial_converted / max(1, trial_opt_ins)) * 100, 1)
        if trial_opt_ins > 0
        else 0.0
    )
    baseline_conversion_rate = (
        round((baseline_free_converted / baseline_free_users) * 100, 1)
    )

    conversion_lift = (
        round(((trial_conversion_rate - baseline_conversion_rate) / max(0.1, baseline_conversion_rate)) * 100, 1)
        if trial_conversion_rate > 0 and baseline_conversion_rate > 0
        else (round(trial_conversion_rate * 10, 1) if trial_conversion_rate > 0 else 0.0)
    )

    turbo_cta_clicks = await db.funnel_events.count_documents({"event": "turbo_cta_clicked"})

    return {
        "uploads": {
            "started": effective_started,
            "completed": effective_completed,
            "completion_rate": upload_completion_rate,
            "failed_validation": uploads_failed_validation,
            "failed_save": uploads_failed_save,
            "duplicate_skipped": uploads_duplicate_skipped,
            "cancelled": uploads_cancelled,
        },
        "trials": {
            "opt_ins": trial_opt_ins,
            "active": active_trials,
            "opt_in_rate": trial_opt_in_rate,
        },
        "conversion": {
            "trial_converted": trial_converted,
            "trial_conversion_rate": trial_conversion_rate,
            "baseline_conversion_rate": baseline_conversion_rate,
            "conversion_lift_percent": conversion_lift,
        },
        "interactions": {
            "turbo_cta_clicks": turbo_cta_clicks,
        },
    }


@router.get("/funnel")
async def get_funnel_endpoint(_: dict = Depends(require_admin)) -> dict[str, Any]:
    """Dedicated endpoint for conversion funnel metrics."""
    db = get_db()
    now = datetime.now(timezone.utc)
    users_total = await db.users.count_documents({})
    items_total = await db.closet_items.count_documents({})
    return await get_funnel_metrics(db, now, users_total, items_total)


def _normalize_user_demographics(doc: dict[str, Any]) -> None:
    """Populate normalized top-level country, language, and gender fields on admin user records."""
    addr = doc.get("address") if isinstance(doc.get("address"), dict) else {}
    home_loc = doc.get("home_location") if isinstance(doc.get("home_location"), dict) else {}
    raw_country = doc.get("country") or addr.get("country") or home_loc.get("country")
    doc["country"] = str(raw_country).strip() if raw_country else None

    raw_language = doc.get("preferred_language") or doc.get("locale")
    doc["language"] = str(raw_language).strip() if raw_language else None

    raw_gender = doc.get("gender") or doc.get("sex")
    doc["gender"] = str(raw_gender).strip().lower() if raw_gender else None


# -------------------- users --------------------
@router.get("/users")
async def list_users(
    limit: int = Query(50, ge=1, le=200),
    skip: int = Query(0, ge=0),
    q: str | None = Query(None),
    _: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    flt: dict[str, Any] = {}
    if q:
        safe_q = re.escape(q)
        flt["$or"] = [
            {"email": {"$regex": safe_q, "$options": "i"}},
            {"display_name": {"$regex": safe_q, "$options": "i"}},
        ]
    total = await db.users.count_documents(flt)
    items: list[dict[str, Any]] = []
    cursor = (
        db.users.find(flt, {"_id": 0, "password_hash": 0})
        .sort("created_at", -1)
        .skip(skip)
        .limit(limit)
    )
    user_docs = [doc async for doc in cursor]
    user_ids = [d["id"] for d in user_docs]
    today_str = datetime.now(timezone.utc).date().isoformat()

    total_counts = {}
    daily_counts = {}
    if user_ids:
        # Total requests aggregate
        pipeline_total = [
            {"$match": {"user_id": {"$in": user_ids}}},
            {"$group": {"_id": "$user_id", "count": {"$sum": 1}}}
        ]
        async for row in db.token_usage.aggregate(pipeline_total):
            total_counts[row["_id"]] = row["count"]

        # Daily requests aggregate
        pipeline_daily = [
            {"$match": {"user_id": {"$in": user_ids}, "created_at": {"$gte": today_str}}},
            {"$group": {"_id": "$user_id", "count": {"$sum": 1}}}
        ]
        async for row in db.token_usage.aggregate(pipeline_daily):
            daily_counts[row["_id"]] = row["count"]

        # Batch closet counts aggregate (replaces N+1 count_documents)
        closet_counts = {}
        async for row in db.closet_items.aggregate([
            {"$match": {"user_id": {"$in": user_ids}}},
            {"$group": {"_id": "$user_id", "count": {"$sum": 1}}}
        ]):
            closet_counts[row["_id"]] = row["count"]

        # Batch listing counts aggregate (replaces N+1 count_documents)
        listing_counts = {}
        async for row in db.listings.aggregate([
            {"$match": {"seller_id": {"$in": user_ids}}},
            {"$group": {"_id": "$seller_id", "count": {"$sum": 1}}}
        ]):
            listing_counts[row["_id"]] = row["count"]

        # Batch captured topups sum aggregate (replaces N+1 credit_topups scan)
        topup_sums = {}
        async for row in db.credit_topups.aggregate([
            {"$match": {"user_id": {"$in": user_ids}, "status": "captured"}},
            {"$group": {"_id": "$user_id", "total_cents": {"$sum": "$amount_cents"}}}
        ]):
            topup_sums[row["_id"]] = row["total_cents"]

    for doc in user_docs:
        uid = doc["id"]
        doc["closet_count"] = closet_counts.get(uid, 0)
        doc["listing_count"] = listing_counts.get(uid, 0)
        doc["calendar_connected"] = bool(
            (doc.get("google_calendar_tokens") or {}).get("refresh_token")
        )
        # never leak raw OAuth/calendar tokens
        doc.pop("google_calendar_tokens", None)
        doc.pop("google_oauth", None)
        _normalize_user_demographics(doc)

        # add AI configuration and billing fields
        from app.services.credit_manager import modular_credits_to_usd

        ai_config = doc.get("ai_configuration") or {}
        doc["selected_model"] = resolve_user_ai_model(doc)
        doc["credits_quota"] = ai_config.get("current_credits", 1000)
        doc["credits_used"] = ai_config.get("credits_used_this_month", 0)
        doc["dressapp_fee"] = modular_credits_to_usd(doc["credits_used"])

        # Billing History sum
        doc["billing_history_sum"] = (topup_sums.get(uid, 0)) / 100.0

        # Add total_requests and daily_requests
        doc["total_requests"] = total_counts.get(uid, 0)
        doc["daily_requests"] = daily_counts.get(uid, 0)

        items.append(doc)
    return {"items": items, "total": total, "skip": skip, "limit": limit}


@router.post("/users/{user_id}/promote")
async def promote_user(
    user_id: str, _: dict = Depends(require_admin)
) -> dict[str, Any]:
    db = get_db()
    res = await db.users.update_one(
        {"id": user_id}, {"$addToSet": {"roles": "admin"}}
    )
    if not res.matched_count:
        raise HTTPException(404, "User not found")
    return {"status": "ok", "user_id": user_id, "added_role": "admin"}


@router.post("/users/{user_id}/demote")
async def demote_user(
    user_id: str, _: dict = Depends(require_admin)
) -> dict[str, Any]:
    db = get_db()
    res = await db.users.update_one(
        {"id": user_id}, {"$pull": {"roles": "admin"}}
    )
    if not res.matched_count:
        raise HTTPException(404, "User not found")
    return {"status": "ok", "user_id": user_id, "removed_role": "admin"}


# -------------------- listings --------------------
@router.get("/listings")
async def list_listings(
    status: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    skip: int = Query(0, ge=0),
    _: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    flt: dict[str, Any] = {}
    if status:
        flt["status"] = status
    total = await db.listings.count_documents(flt)
    cursor = (
        db.listings.find(flt, {"_id": 0})
        .sort("created_at", -1)
        .skip(skip)
        .limit(limit)
    )
    items = [doc async for doc in cursor]
    return {"items": items, "total": total, "skip": skip, "limit": limit}


@router.post("/listings/{listing_id}/status")
async def set_listing_status(
    listing_id: str,
    status: str = Query(..., pattern="^(active|paused|removed|sold)$"),
    _: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    res = await db.listings.update_one(
        {"id": listing_id},
        {
            "$set": {
                "status": status,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
        },
    )
    if not res.matched_count:
        raise HTTPException(404, "Listing not found")
    return {"status": "ok", "listing_id": listing_id, "new_status": status}


# -------------------- transactions --------------------
@router.get("/transactions")
async def list_transactions(
    status: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    skip: int = Query(0, ge=0),
    _: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    flt: dict[str, Any] = {}
    if status:
        flt["status"] = status
    total = await db.transactions.count_documents(flt)
    cursor = (
        db.transactions.find(flt, {"_id": 0})
        .sort("created_at", -1)
        .skip(skip)
        .limit(limit)
    )
    items = [doc async for doc in cursor]
    return {"items": items, "total": total, "skip": skip, "limit": limit}


# -------------------- providers --------------------
@router.get("/providers")
async def providers(_: dict = Depends(require_admin)) -> dict[str, Any]:
    return {"summary": provider_activity.summary()}


@router.get("/providers/{provider}/calls")
async def provider_calls(
    provider: str,
    limit: int = Query(50, ge=1, le=200),
    _: dict = Depends(require_admin),
) -> dict[str, Any]:
    snap = provider_activity.snapshot(provider).get(provider, [])
    return {"provider": provider, "calls": snap[-limit:], "count": len(snap)}


# -------------------- trend-scout --------------------
@router.get("/trend-scout")
async def trend_scout_history(
    limit: int = Query(30, ge=1, le=200),
    _: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    cursor = (
        db.trend_reports.find({}, {"_id": 0})
        .sort("created_at", -1)
        .limit(limit)
    )
    items = [doc async for doc in cursor]
    return {"items": items, "count": len(items)}


@router.post("/trend-scout/run")
async def trend_scout_run(
    force: bool = Query(default=True),
    _: dict = Depends(require_admin),
) -> dict[str, Any]:
    return await run_trend_scout(force=force)


# -------------------- LLM key usage --------------------
@router.get("/llm-usage")
async def llm_usage(_: dict = Depends(require_admin)) -> dict[str, Any]:
    """Best-effort probe of the development Gemini API key.

    Verifies whether GEMINI_API_KEY is configured and performs a minimal
    ping check using the native client.
    """
    if not settings.GEMINI_API_KEY:
        return {
            "available": False,
            "reason": "GEMINI_API_KEY is not configured.",
            "backend": "google-direct",
            "manage_url": "https://aistudio.google.com/apikey",
        }
    try:
        from app.services.gemini_client import get_default_client
        client = await get_default_client()
        # Make a tiny probe call to verify the key
        await client.text(user_text="ping", max_tokens=5)
        return {
            "available": True,
            "backend": "google-direct",
            "usage": {
                "status": "Active & Validated",
                "model": "gemini-3.5-flash",
                "provider": "google-direct"
            },
            "manage_url": "https://aistudio.google.com/apikey",
        }
    except Exception as exc:  # noqa: BLE001
        logger.debug("Gemini API key verification failed: %s", exc)
        return {
            "available": False,
            "backend": "google-direct",
            "reason": f"Gemini API key verification failed: {exc}",
            "manage_url": "https://aistudio.google.com/apikey",
        }


# -------------------- system / config view --------------------
@router.get("/system")
async def system_view(_: dict = Depends(require_admin)) -> dict[str, Any]:
    """Surface runtime configuration (redacted) so admins can see what's
    plugged in without SSH access. Never expose secrets.
    """

    def _has(v: Any) -> bool:
        return bool(v)

    return {
        "ai": {
            "stylist_provider": settings.DEFAULT_STYLIST_PROVIDER,
            "stylist_model": settings.DEFAULT_STYLIST_MODEL,
            "image_model": settings.GEMINI_IMAGE_MODEL,
            "image_provider": "google-nano-banana",
            "segmentation_model": settings.HF_SAM_MODEL,
            "tts_model": settings.DEFAULT_TTS_MODEL,
        },
        "keys_present": {
            "EMERGENT_LLM_KEY": _has(settings.EMERGENT_LLM_KEY),
            "GEMINI_API_KEY": _has(settings.GEMINI_API_KEY),
            "OPENWEATHER_API_KEY": _has(settings.OPENWEATHER_API_KEY),
            "GOOGLE_OAUTH_CLIENT_ID": _has(settings.GOOGLE_OAUTH_CLIENT_ID),
            "GOOGLE_OAUTH_CLIENT_SECRET": _has(settings.GOOGLE_OAUTH_CLIENT_SECRET),
        },
        "llm_backend": (
            "google-direct" if settings.has_native_gemini else "emergent-proxy"
        ),
        "trend_scout": {
            "enabled": settings.TREND_SCOUT_ENABLED,
            "schedule_utc": settings.TREND_SCOUT_SCHEDULE_UTC,
        },
        "dev": {
            "allow_dev_bypass": settings.ALLOW_DEV_BYPASS,
        },
    }


# -------------------- professionals (Phase U) --------------------
@router.get("/professionals")
async def admin_list_professionals(
    limit: int = Query(50, ge=1, le=200),
    skip: int = Query(0, ge=0),
    include_hidden: bool = Query(True),
    _: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    flt: dict[str, Any] = {"professional.is_professional": True}
    if not include_hidden:
        flt["professional.approval_status"] = {"$ne": "hidden"}
    total = await db.users.count_documents(flt)
    cursor = (
        db.users.find(flt, {"_id": 0, "password_hash": 0, "google_oauth": 0})
        .sort("updated_at", -1)
        .skip(skip)
        .limit(limit)
    )
    items = [sanitize_user_doc(doc) async for doc in cursor]
    return {"items": items, "total": total, "skip": skip, "limit": limit}


async def _set_professional_approval(user_id: str, approval_status: str) -> dict[str, Any]:
    db = get_db()
    res = await db.users.update_one(
        {"id": user_id, "professional.is_professional": True},
        {
            "$set": {
                "professional.approval_status": approval_status,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
        },
    )
    if not res.matched_count:
        raise HTTPException(404, "Professional not found")
    return {"status": "ok", "user_id": user_id, "approval_status": approval_status}


@router.post("/professionals/{user_id}/hide")
async def admin_hide_professional(
    user_id: str, _: dict = Depends(require_admin)
) -> dict[str, Any]:
    return await _set_professional_approval(user_id, "hidden")


@router.post("/professionals/{user_id}/unhide")
async def admin_unhide_professional(
    user_id: str, _: dict = Depends(require_admin)
) -> dict[str, Any]:
    return await _set_professional_approval(user_id, "approved")


@router.post("/professionals/{user_id}/approve")
async def admin_approve_professional(
    user_id: str, _: dict = Depends(require_admin)
) -> dict[str, Any]:
    return await _set_professional_approval(user_id, "approved")


# -------------------- ad campaigns (Phase U) --------------------
@router.get("/promotions/campaigns")
async def admin_list_ad_campaigns(
    limit: int = Query(50, ge=1, le=200),
    skip: int = Query(0, ge=0),
    status: str | None = Query(None),
    _: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    flt: dict[str, Any] = {}
    if status:
        flt["status"] = status
    total = await db.ad_campaigns.count_documents(flt)
    cursor = (
        db.ad_campaigns.find(flt, {"_id": 0})
        .sort("created_at", -1)
        .skip(skip)
        .limit(limit)
    )
    items = [doc async for doc in cursor]
    return {"items": items, "total": total, "skip": skip, "limit": limit}


@router.post("/promotions/campaigns/{campaign_id}/disable")
async def admin_disable_campaign(
    campaign_id: str, _: dict = Depends(require_admin)
) -> dict[str, Any]:
    db = get_db()
    res = await db.ad_campaigns.update_one(
        {"id": campaign_id},
        {
            "$set": {
                "status": "disabled",
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
        },
    )
    if not res.matched_count:
        raise HTTPException(404, "Campaign not found")
    return {"status": "ok", "id": campaign_id, "new_status": "disabled"}


@router.post("/promotions/campaigns/{campaign_id}/enable")
async def admin_enable_campaign(
    campaign_id: str, _: dict = Depends(require_admin)
) -> dict[str, Any]:
    db = get_db()
    res = await db.ad_campaigns.update_one(
        {"id": campaign_id},
        {
            "$set": {
                "status": "active",
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
        },
    )
    if not res.matched_count:
        raise HTTPException(404, "Campaign not found")
    return {"status": "ok", "id": campaign_id, "new_status": "active"}


# ==================== Campaign Moderation (Experts Campaign Platform) ====================

from app.services.campaign_service import notify_campaign_push, notify_campaign_email


def _strip_campaign(doc: dict[str, Any]) -> dict[str, Any]:
    doc = dict(doc)
    doc.pop("_id", None)
    return doc


class CampaignAdminPatchIn(BaseModel):
    title: str | None = None
    short_description: str | None = None
    long_description: str | None = None
    cover_image_url: str | None = None
    gallery_images: list[str] | None = None
    start_date: str | None = None
    end_date: str | None = None
    location: dict[str, Any] | None = None


class CampaignRejectIn(BaseModel):
    reason: str = Field(min_length=5, max_length=500)


@router.get("/campaigns")
async def admin_list_campaigns(
    status: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(30, ge=1, le=100),
    _: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    flt: dict[str, Any] = {}
    if status:
        flt["status"] = status
    else:
        flt["status"] = "pending_approval"  # default: approval queue
    total = await db.experts_campaigns.count_documents(flt)
    cursor = (
        db.experts_campaigns.find(flt, {"_id": 0})
        .sort("submitted_at", -1)
        .skip(skip)
        .limit(limit)
    )
    items = [_strip_campaign(doc) async for doc in cursor]
    return {"items": items, "total": total, "skip": skip, "limit": limit}


@router.get("/campaigns/all")
async def admin_list_all_campaigns(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    _: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    total = await db.experts_campaigns.count_documents({})
    cursor = (
        db.experts_campaigns.find({}, {"_id": 0})
        .sort("created_at", -1)
        .skip(skip)
        .limit(limit)
    )
    items = [_strip_campaign(doc) async for doc in cursor]
    return {"items": items, "total": total, "skip": skip, "limit": limit}


@router.get("/campaigns/{campaign_id}")
async def admin_get_campaign(
    campaign_id: str,
    _: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    doc = await db.experts_campaigns.find_one({"id": campaign_id})
    if not doc:
        raise HTTPException(404, "Campaign not found")
    return _strip_campaign(doc)


@router.post("/campaigns/{campaign_id}/approve")
async def admin_approve_campaign(
    campaign_id: str,
    admin: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    doc = await db.experts_campaigns.find_one({"id": campaign_id})
    if not doc:
        raise HTTPException(404, "Campaign not found")
    if doc.get("status") not in ("pending_approval", "draft"):
        raise HTTPException(422, "Only Pending campaigns can be approved")

    now = datetime.now(timezone.utc).isoformat()
    now_date = datetime.now(timezone.utc).date().isoformat()
    start_date = doc.get("start_date")
    new_status = "active" if (not start_date or start_date <= now_date) else "approved"

    billing = doc.get("billing", {})
    payment_status = billing.get("payment_status", "unknown")
    if payment_status != "paid":
        logger.warning("Approving campaign %s that is not fully paid (status: %s)", campaign_id, payment_status)

    await db.experts_campaigns.update_one(
        {"id": campaign_id},
        {"$set": {
            "status": new_status,
            "admin_approved": True,
            "approved_at": now,
            "approved_by": admin["id"],
            "rejection_reason": None,
            "activated_at": now if new_status == "active" else None,
            "updated_at": now,
        }},
    )

    # Log audit
    await db.campaign_approvals.insert_one({
        "id": str(uuid.uuid4()),
        "campaign_id": campaign_id,
        "admin_id": admin["id"],
        "action": "approved",
        "created_at": now,
        "updated_at": now,
    })

    await db.campaign_billing_log.insert_one({
        "id": str(uuid.uuid4()),
        "campaign_id": campaign_id,
        "admin_id": admin["id"],
        "action": "approved",
        "payment_status": payment_status,
        "fee_cents": billing.get("total_fee_cents", 0),
        "currency": billing.get("currency", "USD"),
        "created_at": now,
    })

    # Fire notifications if campaign is now Active and timing=immediately
    if new_status == "active":
        notif = doc.get("notifications") or {}
        timing = notif.get("timing", "immediately_after_approval")
        if notif.get("master_enabled") and timing == "immediately_after_approval":
            channels = notif.get("channels") or []
            if "push" in channels:
                try:
                    await notify_campaign_push(campaign_id)
                except Exception as exc:
                    logger.error("Post-approval push failed: %s", exc)
            if "email" in channels:
                try:
                    await notify_campaign_email(campaign_id)
                except Exception as exc:
                    logger.error("Post-approval email failed: %s", exc)

    return {"status": new_status, "campaign_id": campaign_id}


@router.post("/campaigns/{campaign_id}/reject")
async def admin_reject_campaign(
    campaign_id: str,
    body: CampaignRejectIn,
    admin: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    doc = await db.experts_campaigns.find_one({"id": campaign_id})
    if not doc:
        raise HTTPException(404, "Campaign not found")

    now = datetime.now(timezone.utc).isoformat()
    await db.experts_campaigns.update_one(
        {"id": campaign_id},
        {"$set": {
            "status": "rejected",
            "rejection_reason": body.reason,
            "admin_approved": False,
            "updated_at": now,
        }},
    )
    await db.campaign_approvals.insert_one({
        "id": str(__import__("uuid").uuid4()),
        "campaign_id": campaign_id,
        "admin_id": admin["id"],
        "action": "rejected",
        "reason": body.reason,
        "created_at": now,
        "updated_at": now,
    })
    return {"status": "rejected", "reason": body.reason}


@router.patch("/campaigns/{campaign_id}")
async def admin_edit_campaign(
    campaign_id: str,
    body: CampaignAdminPatchIn,
    admin: dict = Depends(require_admin),
) -> dict[str, Any]:
    db = get_db()
    doc = await db.experts_campaigns.find_one({"id": campaign_id})
    if not doc:
        raise HTTPException(404, "Campaign not found")

    now = datetime.now(timezone.utc).isoformat()
    updates: dict[str, Any] = {"updated_at": now}
    for field, val in body.model_dump(exclude_none=True).items():
        updates[field] = val

    await db.experts_campaigns.update_one({"id": campaign_id}, {"$set": updates})
    await db.campaign_approvals.insert_one({
        "id": str(__import__("uuid").uuid4()),
        "campaign_id": campaign_id,
        "admin_id": admin["id"],
        "action": "edited",
        "created_at": now,
        "updated_at": now,
    })
    doc = await db.experts_campaigns.find_one({"id": campaign_id}, {"_id": 0})
    return _strip_campaign(doc)


@router.get("/reports")
async def admin_reports(_: dict = Depends(require_admin)) -> dict[str, Any]:
    """Retrieve detailed charts data, subscription breakdowns, and AI utilization logs."""
    db = get_db()
    
    # 1. Subscription Tiers Breakdown
    free_count = await db.users.count_documents({
        "$or": [
            {"subscription.is_active": False},
            {"subscription.plan_type": "free"},
            {"subscription.tier": "free"}
        ]
    })
    manager_count = await db.users.count_documents({
        "subscription.is_active": True,
        "subscription.plan_type": {"$ne": "free"},
        "subscription.tier": "manager"
    })
    professional_count = await db.users.count_documents({
        "subscription.is_active": True,
        "subscription.plan_type": {"$ne": "free"},
        "subscription.tier": "professional"
    })

    # 2. Closet stats
    items_count = await db.closet_items.count_documents({})
    users_count = await db.users.count_documents({})
    avg_items = (items_count / users_count) if users_count > 0 else 0

    # 3. AI operations monitoring
    ai_users_cursor = db.users.find({}, {"ai_configuration.daily_request_count": 1})
    total_daily_ops = 0
    users_with_ops = 0
    async for u in ai_users_cursor:
        ops = (u.get("ai_configuration") or {}).get("daily_request_count", 0)
        if ops > 0:
            total_daily_ops += ops
            users_with_ops += 1

    # 4. Recent Revenue transactions from credit_topups (which holds subscription checkout receipts)
    pipeline = [
        {"$match": {"status": "captured"}},
        {
            "$group": {
                "_id": {
                    "year": {"$year": {"$dateFromString": {"dateString": "$created_at"}}},
                    "month": {"$month": {"$dateFromString": {"dateString": "$created_at"}}}
                },
                "total_cents": {"$sum": "$amount_cents"},
                "count": {"$sum": 1}
            }
        },
        {"$sort": {"_id.year": -1, "_id.month": -1}},
        {"$limit": 6}
    ]
    revenue_history = []
    try:
        async for row in db.credit_topups.aggregate(pipeline):
            year = row["_id"]["year"]
            month = row["_id"]["month"]
            revenue_history.append({
                "month": f"{year}-{month:02d}",
                "amount": row["total_cents"] / 100.0,
                "count": row["count"]
            })
    except Exception as e:
        logger.error(f"Failed to aggregate revenue history: {e}")

    return {
        "subscriptions": {
            "free": free_count,
            "manager": manager_count,
            "professional": professional_count,
            "total_active_paid": manager_count + professional_count
        },
        "closet": {
            "total_items": items_count,
            "avg_items_per_user": round(avg_items, 1)
        },
        "ai_monitoring": {
            "total_daily_ops": total_daily_ops,
            "active_ai_users_today": users_with_ops
        },
        "revenue_history": revenue_history
    }

