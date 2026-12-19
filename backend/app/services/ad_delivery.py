"""Ad delivery, tracking security, eligibility filtering, and billing rules (ADR-0039).

Extracted from `app.api.v1.ads` so URL validation, JWT ad-token minting/consumption,
sliding-window rate limiting, geo-eligibility filters, and atomic credit debit-or-pause
transitions can be tested directly without spinning up FastAPI routes.
"""
from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
import re
import time
from typing import Any
import uuid

from fastapi import HTTPException
import jwt

from app.config import settings

_AD_TOKEN_TTL_SECONDS = 900
_AD_EVENT_WINDOW_SECONDS = 60
_AD_MAX_EVENTS_PER_WINDOW = 30
_CONSUMED_TOKENS_MAX = 10000
_consumed_ad_events: dict[str, float] = {}
_ad_rate_buckets: dict[str, deque[float]] = {}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def today_iso_date() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def strip_doc(doc: dict[str, Any]) -> dict[str, Any]:
    out = dict(doc)
    out.pop("_id", None)
    return out


def validate_safe_ad_url(value: str | None, *, allow_relative_static: bool = False) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    low = cleaned.lower()
    if low.startswith(("javascript:", "data:", "vbscript:", "file:")):
        raise ValueError("Unsupported or unsafe URL scheme")
    if allow_relative_static and cleaned.startswith("/"):
        if cleaned.startswith(("//", "/\\")):
            raise ValueError("Protocol-relative URLs are not allowed")
        return cleaned
    if not low.startswith(("https://", "http://")):
        raise ValueError("URL must start with https:// or http://")
    return cleaned


def mint_ad_token(campaign_id: str, viewer_key: str) -> str:
    now = int(time.time())
    payload = {
        "purpose": "ad_track",
        "cid": campaign_id,
        "vk": viewer_key,
        "jti": uuid.uuid4().hex,
        "iat": now,
        "exp": now + _AD_TOKEN_TTL_SECONDS,
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def check_ad_rate_limit(viewer_key: str) -> bool:
    now = time.time()
    q = _ad_rate_buckets.get(viewer_key)
    if q is None:
        q = deque()
        _ad_rate_buckets[viewer_key] = q
    cutoff = now - _AD_EVENT_WINDOW_SECONDS
    while q and q[0] < cutoff:
        q.popleft()
    if len(q) >= _AD_MAX_EVENTS_PER_WINDOW:
        return False
    q.append(now)
    if len(_ad_rate_buckets) > 5000:
        stale = [k for k, dq in _ad_rate_buckets.items() if not dq or dq[-1] < cutoff]
        for k in stale:
            _ad_rate_buckets.pop(k, None)
    return True


async def consume_ad_token(
    db: Any,
    *,
    token: str | None,
    campaign_id: str,
    event_kind: str,
    viewer_key: str,
) -> dict[str, Any]:
    if not token or not isinstance(token, str):
        raise HTTPException(403, "Valid ad tracking token is required")
    try:
        claims = jwt.decode(token.strip(), settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(403, "Ad tracking token expired") from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(403, "Invalid ad tracking token") from exc

    if claims.get("purpose") != "ad_track" or claims.get("cid") != campaign_id:
        raise HTTPException(403, "Ad tracking token mismatch")
    if claims.get("vk") and claims.get("vk") != viewer_key:
        raise HTTPException(403, "Ad tracking token viewer mismatch")

    jti = claims.get("jti")
    if not jti:
        raise HTTPException(403, "Malformed ad tracking token")

    now = time.time()
    event_key = f"{jti}:{event_kind}"
    expired = [k for k, exp in _consumed_ad_events.items() if exp <= now]
    for k in expired:
        _consumed_ad_events.pop(k, None)
    if event_key in _consumed_ad_events:
        return {"ok": False, "reason": "duplicate"}

    # Atomic single-use marker in MongoDB across workers
    try:
        res = await db.ad_tracking_events.update_one(
            {"key": event_key},
            {
                "$setOnInsert": {
                    "key": event_key,
                    "campaign_id": campaign_id,
                    "event_kind": event_kind,
                    "created_at_dt": datetime.now(timezone.utc),
                }
            },
            upsert=True,
        )
        if getattr(res, "upserted_id", None) is None and getattr(res, "matched_count", 0) > 0:
            return {"ok": False, "reason": "duplicate"}
    except Exception:
        # Mock DB fallback stays protected by the bounded in-memory set
        pass

    if len(_consumed_ad_events) >= _CONSUMED_TOKENS_MAX:
        for k in list(_consumed_ad_events.keys())[: _CONSUMED_TOKENS_MAX // 2]:
            _consumed_ad_events.pop(k, None)
    _consumed_ad_events[event_key] = float(claims.get("exp") or (now + _AD_TOKEN_TTL_SECONDS))
    return {"ok": True}


def build_eligible_campaign_filter(country: str | None, region: str | None) -> dict[str, Any]:
    today = today_iso_date()
    flt: dict[str, Any] = {
        "status": "active",
        "$and": [
            {
                "$or": [
                    {"start_date": {"$exists": False}},
                    {"start_date": None},
                    {"start_date": {"$lte": today}},
                ]
            },
            {
                "$or": [
                    {"end_date": {"$exists": False}},
                    {"end_date": None},
                    {"end_date": {"$gte": today}},
                ]
            },
        ],
    }
    if country:
        safe_country = re.escape(country.strip())
        flt["$and"].append(
            {
                "$or": [
                    {"target_country": None},
                    {"target_country": {"$exists": False}},
                    {"target_country": {"$regex": f"^{safe_country}$", "$options": "i"}},
                ]
            }
        )
    if region:
        safe_region = re.escape(region.strip())
        flt["$and"].append(
            {
                "$or": [
                    {"target_region": None},
                    {"target_region": {"$exists": False}},
                    {"target_region": {"$regex": safe_region, "$options": "i"}},
                ]
            }
        )
    return flt


async def require_funded_credits(db: Any, owner_id: str, currency: str) -> None:
    """Require a positive ad credit balance in the campaign currency before activation."""
    credit_doc = await db.user_credits.find_one(
        {"user_id": owner_id, "currency": (currency or "USD").upper()},
        {"_id": 0, "balance_cents": 1},
    )
    if not credit_doc or int(credit_doc.get("balance_cents") or 0) <= 0:
        raise HTTPException(
            status_code=402,
            detail="Insufficient ad credits to activate campaign. Please top up your balance first.",
        )


async def charge_owner_or_pause(
    db: Any, campaign: dict[str, Any], amount_cents: int
) -> bool:
    """Atomically deduct `amount_cents` from campaign owner's credit balance.

    If insufficient funds, auto-pause the campaign. Returns True if charge succeeded.
    """
    owner_id = campaign["owner_id"]
    currency = (campaign.get("currency") or "USD").upper()
    res = await db.user_credits.update_one(
        {
            "user_id": owner_id,
            "currency": currency,
            "balance_cents": {"$gte": amount_cents},
        },
        {"$inc": {"balance_cents": -amount_cents}, "$set": {"updated_at": now_iso()}},
    )
    if res.modified_count:
        return True
    await db.ad_campaigns.update_one(
        {"id": campaign["id"], "status": "active"},
        {
            "$set": {
                "status": "paused",
                "status_reason": "insufficient_funds",
                "updated_at": now_iso(),
            }
        },
    )
    return False


async def record_ad_event(
    db: Any,
    *,
    viewer_key: str,
    supplied_token: str | None,
    campaign_id: str,
    event_kind: str,
    amount_cents: int,
    counter_field: str,
    viewer_user_id: str | None = None,
) -> dict[str, Any]:
    if not check_ad_rate_limit(viewer_key):
        raise HTTPException(429, "Ad tracking rate limit exceeded")

    token_check = await consume_ad_token(
        db,
        token=supplied_token,
        campaign_id=campaign_id,
        event_kind=event_kind,
        viewer_key=viewer_key,
    )
    if not token_check.get("ok"):
        return token_check

    campaign = await db.ad_campaigns.find_one(
        {"id": campaign_id, "status": "active"}, {"_id": 0}
    )
    if not campaign:
        return {"ok": False, "reason": "not_active"}
    if viewer_user_id and viewer_user_id == campaign.get("owner_id"):
        return {"ok": False, "reason": "owner_self_view"}

    charged = await charge_owner_or_pause(db, campaign, amount_cents)
    if not charged:
        return {"ok": False, "reason": "insufficient_funds"}
    await db.ad_campaigns.update_one(
        {"id": campaign_id},
        {
            "$inc": {counter_field: 1, "spent_cents": amount_cents},
            "$set": {"updated_at": now_iso()},
        },
    )
    return {"ok": True}
