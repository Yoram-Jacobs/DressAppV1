"""Ad Campaigns (Phase U).

Facebook-inspired one-level ads:
- professionals own `ad_campaigns`
- auction-lite ticker selects region-matched, active, in-budget campaigns
  weighted by `bid_cents` * pacing factor
- tracking counters for impressions/clicks/spent (no real billing yet — the
  PayPlus wiring is deferred)
"""
from __future__ import annotations

import hashlib
import logging
import random
from typing import Any

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.config import settings
from app.db.database import get_db
from app.models.schemas import AdCampaign, AdCreative
from app.services.ad_delivery import (
    _AD_EVENT_WINDOW_SECONDS,
    _AD_MAX_EVENTS_PER_WINDOW,
    _AD_TOKEN_TTL_SECONDS,
    _CONSUMED_TOKENS_MAX,
    _ad_rate_buckets,
    _consumed_ad_events,
    build_eligible_campaign_filter as _eligible_filter,
    charge_owner_or_pause as _charge_owner_or_pause,
    check_ad_rate_limit as _check_ad_rate_limit,
    consume_ad_token as _consume_ad_token,
    mint_ad_token as _mint_ad_token,
    now_iso as _now_iso,
    record_ad_event,
    require_funded_credits as _require_funded_credits,
    strip_doc as _strip_doc,
    today_iso_date as _today_iso_date,
    validate_safe_ad_url as _validate_safe_ad_url,
)
from app.services.auth import get_current_user, get_current_user_optional

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/promotions", tags=["promotions"])


class AdTrackIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    token: str | None = None


def _viewer_key(request: Request, user: dict[str, Any] | None) -> str:
    if user and user.get("id"):
        return f"u:{user['id']}"
    from app.services.security_validator import get_client_ip

    raw_ip = get_client_ip(request)
    digest = hashlib.sha256(f"{raw_ip or 'anon'}:{settings.JWT_SECRET}".encode("utf-8")).hexdigest()[:20]
    return f"ip:{digest}"


# ----------------------------- models -----------------------------


class AdCreativeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    headline: str = Field(min_length=1, max_length=120)
    body: str | None = Field(default=None, max_length=280)
    image_url: str | None = None
    cta_label: str | None = Field(default=None, max_length=40)
    cta_url: str | None = None

    @field_validator("image_url")
    @classmethod
    def _check_image_url(cls, v: str | None) -> str | None:
        return _validate_safe_ad_url(v, allow_relative_static=True)

    @field_validator("cta_url")
    @classmethod
    def _check_cta_url(cls, v: str | None) -> str | None:
        return _validate_safe_ad_url(v, allow_relative_static=True)


class CampaignCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)
    profession: str | None = None
    creative: AdCreativeIn
    daily_budget_cents: int = Field(default=0, ge=0)
    bid_cents: int = Field(default=0, ge=0)
    start_date: str | None = None
    end_date: str | None = None
    target_country: str | None = None
    target_region: str | None = None
    currency: str = "USD"
    status: str = "draft"


class CampaignPatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = None
    profession: str | None = None
    creative: AdCreativeIn | None = None
    daily_budget_cents: int | None = Field(default=None, ge=0)
    bid_cents: int | None = Field(default=None, ge=0)
    start_date: str | None = None
    end_date: str | None = None
    target_country: str | None = None
    target_region: str | None = None
    currency: str | None = None
    status: str | None = None


# ----------------------------- CRUD -----------------------------
@router.post("/campaigns")
async def create_campaign(
    payload: CampaignCreateIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    prof = (user.get("professional") or {})
    if not prof.get("is_professional"):
        raise HTTPException(403, "Only professionals can create ad campaigns")
    db = get_db()
    currency = (payload.currency or "USD").upper()
    if not re.fullmatch(r"[A-Z]{3}", currency):
        raise HTTPException(400, "Invalid currency code")
    desired_status = payload.status if payload.status in {"draft", "active", "paused"} else "draft"
    if desired_status == "active":
        await _require_funded_credits(db, user["id"], currency)
    campaign = AdCampaign(
        owner_id=user["id"],
        name=payload.name,
        profession=payload.profession or prof.get("profession"),
        creative=AdCreative(**payload.creative.model_dump()),
        daily_budget_cents=payload.daily_budget_cents,
        bid_cents=payload.bid_cents,
        start_date=payload.start_date,
        end_date=payload.end_date,
        target_country=payload.target_country,
        target_region=payload.target_region,
        currency=currency,
        status=desired_status,
    )
    doc = campaign.model_dump()
    await db.ad_campaigns.insert_one(doc)
    return _strip_doc(doc)


@router.get("/campaigns")
async def list_my_campaigns(user: dict = Depends(get_current_user)) -> dict[str, Any]:
    db = get_db()
    cursor = (
        db.ad_campaigns.find({"owner_id": user["id"]}, {"_id": 0})
        .sort("created_at", -1)
        .limit(200)
    )
    items = [doc async for doc in cursor]
    return {"items": items, "total": len(items)}


@router.get("/campaigns/{campaign_id}")
async def get_campaign(
    campaign_id: str, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()
    doc = await db.ad_campaigns.find_one({"id": campaign_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Campaign not found")
    if doc["owner_id"] != user["id"] and "admin" not in (user.get("roles") or []):
        raise HTTPException(403, "Not allowed")
    return doc


@router.patch("/campaigns/{campaign_id}")
async def patch_campaign(
    campaign_id: str,
    payload: CampaignPatchIn,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    existing = await db.ad_campaigns.find_one({"id": campaign_id}, {"_id": 0})
    if not existing:
        raise HTTPException(404, "Campaign not found")
    if existing["owner_id"] != user["id"]:
        raise HTTPException(403, "Not allowed")
    patch = payload.model_dump(exclude_none=True)
    if "currency" in patch:
        patch["currency"] = str(patch["currency"]).upper()
        if not re.fullmatch(r"[A-Z]{3}", patch["currency"]):
            raise HTTPException(400, "Invalid currency code")
    if existing.get("status") in {"disabled", "rejected", "suspended"}:
        if "status" in patch and patch["status"] != existing.get("status"):
            raise HTTPException(403, "Admin-disabled campaigns cannot be reactivated by the owner")
    # Only permit owners to transition between owner-managed states (admin uses /admin/promotions/campaigns/...).
    if "status" in patch:
        if patch["status"] not in {"draft", "active", "paused", "ended"}:
            patch.pop("status")
        elif patch["status"] == "active" and existing.get("status") != "active":
            eff_currency = (patch.get("currency") or existing.get("currency") or "USD").upper()
            await _require_funded_credits(db, user["id"], eff_currency)
    if "creative" in patch:
        patch["creative"] = AdCreative(**patch["creative"]).model_dump()
    patch["updated_at"] = _now_iso()
    await db.ad_campaigns.update_one({"id": campaign_id}, {"$set": patch})
    doc = await db.ad_campaigns.find_one({"id": campaign_id}, {"_id": 0})
    return doc or {}


@router.delete("/campaigns/{campaign_id}")
async def delete_campaign(
    campaign_id: str, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()
    existing = await db.ad_campaigns.find_one({"id": campaign_id}, {"_id": 0})
    if not existing:
        raise HTTPException(404, "Campaign not found")
    if existing["owner_id"] != user["id"]:
        raise HTTPException(403, "Not allowed")
    await db.ad_campaigns.delete_one({"id": campaign_id})
    return {"status": "ok", "id": campaign_id}


# ----------------------------- ticker (public) -----------------------------
@router.get("/ticker")
async def ticker(
    request: Request,
    country: str | None = Query(None),
    region: str | None = Query(None),
    limit: int = Query(5, ge=1, le=20),
    user: dict | None = Depends(get_current_user_optional),
) -> dict[str, Any]:
    """Return region-matched ads using bid-weighted random selection.

    MVP selection strategy: eligible campaigns are weighted by
    `max(bid_cents, 1) * max(1, daily_budget_cents - spent_today)`. We then
    sample without replacement up to `limit` items. Keeps higher-bidders and
    budget-healthy campaigns at the top.
    """
    db = get_db()
    flt = _eligible_filter(country, region)
    candidates = [doc async for doc in db.ad_campaigns.find(flt, {"_id": 0}).limit(200)]
    if not candidates:
        return {"items": [], "country": country, "region": region}

    def weight(c: dict[str, Any]) -> float:
        bid = max(1, int(c.get("bid_cents") or 0))
        # crude pacing: if over daily_budget, halve weight but don't zero out
        spent = int(c.get("spent_cents") or 0)
        budget = int(c.get("daily_budget_cents") or 0)
        pacing = 1.0
        if budget > 0 and spent >= budget:
            pacing = 0.25
        return bid * pacing

    weights = [weight(c) for c in candidates]
    # bias-weighted sampling without replacement
    chosen: list[dict[str, Any]] = []
    pool = list(zip(candidates, weights))
    k = min(limit, len(pool))
    for _ in range(k):
        total = sum(w for _, w in pool) or 1.0
        r = random.random() * total
        acc = 0.0
        pick_idx = 0
        for i, (_c, w) in enumerate(pool):
            acc += w
            if acc >= r:
                pick_idx = i
                break
        chosen.append(pool[pick_idx][0])
        pool.pop(pick_idx)

    # Public view for ticker — include single-use signed tracking tokens
    viewer_key = _viewer_key(request, user)
    items = []
    for c in chosen:
        items.append(
            {
                "id": c["id"],
                "owner_id": c["owner_id"],
                "profession": c.get("profession"),
                "creative": c.get("creative") or {},
                "target_country": c.get("target_country"),
                "target_region": c.get("target_region"),
                "tracking_token": _mint_ad_token(c["id"], viewer_key),
            }
        )
    return {"items": items, "country": country, "region": region}


# ----------------------------- tracking -----------------------------
async def _track_ad_event(
    *,
    request: Request,
    campaign_id: str,
    event_kind: str,
    amount_cents: int,
    counter_field: str,
    payload: AdTrackIn | None,
    token_q: str | None,
    token_h: str | None,
    user: dict | None,
) -> dict[str, Any]:
    return await record_ad_event(
        get_db(),
        viewer_key=_viewer_key(request, user),
        supplied_token=(payload.token if payload else None) or token_q or token_h,
        campaign_id=campaign_id,
        event_kind=event_kind,
        amount_cents=amount_cents,
        counter_field=counter_field,
        viewer_user_id=user.get("id") if user else None,
    )


@router.post("/impression/{campaign_id}")
async def track_impression(
    campaign_id: str,
    request: Request,
    payload: AdTrackIn | None = Body(default=None),
    token: str | None = Query(default=None),
    x_ad_token: str | None = Header(default=None),
    user: dict | None = Depends(get_current_user_optional),
) -> dict[str, Any]:
    return await _track_ad_event(
        request=request,
        campaign_id=campaign_id,
        event_kind="imp",
        amount_cents=1,
        counter_field="impressions",
        payload=payload,
        token_q=token,
        token_h=x_ad_token,
        user=user,
    )


@router.post("/click/{campaign_id}")
async def track_click(
    campaign_id: str,
    request: Request,
    payload: AdTrackIn | None = Body(default=None),
    token: str | None = Query(default=None),
    x_ad_token: str | None = Header(default=None),
    user: dict | None = Depends(get_current_user_optional),
) -> dict[str, Any]:
    return await _track_ad_event(
        request=request,
        campaign_id=campaign_id,
        event_kind="click",
        amount_cents=5,
        counter_field="clicks",
        payload=payload,
        token_q=token,
        token_h=x_ad_token,
        user=user,
    )
