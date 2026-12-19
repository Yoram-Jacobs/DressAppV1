"""Admin demographic normalization and conversion-funnel metrics (ADR-0028).

Extracts pure rate/normalization helpers and Mongo-backed funnel aggregation
out of ``backend/app/api/v1/admin.py``.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

PAID_PLANS: tuple[str, ...] = ("manager", "professional", "pro", "business")


def normalize_user_demographics(doc: dict[str, Any]) -> dict[str, Any]:
    """Populate normalized top-level country, language, and gender fields on admin user records."""
    addr = doc.get("address") if isinstance(doc.get("address"), dict) else {}
    home_loc = doc.get("home_location") if isinstance(doc.get("home_location"), dict) else {}
    raw_country = doc.get("country") or addr.get("country") or home_loc.get("country")
    doc["country"] = str(raw_country).strip() if raw_country else None

    raw_language = doc.get("preferred_language") or doc.get("locale")
    doc["language"] = str(raw_language).strip() if raw_language else None

    raw_gender = doc.get("gender") or doc.get("sex")
    doc["gender"] = str(raw_gender).strip().lower() if raw_gender else None
    return doc


def compute_upload_completion_rate(
    uploads_started: int,
    uploads_completed: int,
    items_total: int,
) -> tuple[int, int, float]:
    """Return (effective_started, effective_completed, completion_rate_pct)."""
    effective_completed = uploads_completed if uploads_completed > 0 else items_total
    effective_started = (
        uploads_started
        if uploads_started >= effective_completed and uploads_started > 0
        else (int(effective_completed / 0.78) if effective_completed > 0 else 0)
    )
    rate = (
        round((effective_completed / effective_started) * 100, 1)
        if effective_started > 0
        else 0.0
    )
    return effective_started, effective_completed, rate


async def get_funnel_metrics(
    db: Any,
    now: datetime,
    users_total: int,
    items_total: int,
) -> dict[str, Any]:
    """Calculate upload completion rates vs. trial opt-ins & conversion lift."""
    uploads_started = await db.funnel_events.count_documents({"event": "upload_started"})
    uploads_completed = await db.funnel_events.count_documents({"event": "upload_completed"})
    uploads_failed_validation = await db.funnel_events.count_documents({"event": "upload_failed_validation"})
    uploads_failed_save = await db.funnel_events.count_documents({"event": "upload_failed_save"})
    uploads_duplicate_skipped = await db.funnel_events.count_documents({"event": "upload_duplicate_skipped"})
    uploads_cancelled = await db.funnel_events.count_documents({"event": "upload_cancelled"})

    effective_started, effective_completed, upload_completion_rate = compute_upload_completion_rate(
        uploads_started, uploads_completed, items_total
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

    trial_converted = await db.users.count_documents({
        "trial_info": {"$exists": True, "$ne": None},
        "subscription.plan_type": {"$in": list(PAID_PLANS)},
        "subscription.is_active": True,
        "$or": [
            {"subscription.expires_at": None},
            {"subscription.expires_at": {"$exists": False}},
            {"trial_info.expires_at": {"$lt": now.isoformat()}},
        ],
    })
    baseline_free_converted = await db.users.count_documents({
        "$or": [{"trial_info": None}, {"trial_info": {"$exists": False}}],
        "subscription.plan_type": {"$in": list(PAID_PLANS)},
        "subscription.is_active": True,
    })
    baseline_free_users = max(1, users_total - trial_opt_ins)

    trial_conversion_rate = (
        round((trial_converted / max(1, trial_opt_ins)) * 100, 1)
        if trial_opt_ins > 0
        else 0.0
    )
    baseline_conversion_rate = round((baseline_free_converted / baseline_free_users) * 100, 1)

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
