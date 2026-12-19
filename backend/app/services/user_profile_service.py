"""Pure User Profile normalization and funnel-event helpers (ADR-0032)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any


def is_google_connected(user: dict[str, Any] | None) -> bool:
    """True when the user has active Google tokens (fixing ADR-0020 google_oauth unset)."""
    if not isinstance(user, dict):
        return False
    return bool(user.get("google_calendar_tokens") or user.get("google_oauth"))


def normalize_user_profile_aliases(safe: dict[str, Any]) -> dict[str, Any]:
    """Ensure legacy/canonical profile alias pairs and subscription_tier are populated."""
    if "date_of_birth" in safe and "birthday" not in safe:
        safe["birthday"] = safe["date_of_birth"]
    if "birthday" in safe and "date_of_birth" not in safe:
        safe["date_of_birth"] = safe["birthday"]
    if "sex" in safe and "gender" not in safe:
        safe["gender"] = safe["sex"]
    if "gender" in safe and "sex" not in safe:
        safe["sex"] = safe["gender"]
    if "personal_status" in safe and "marital_status" not in safe:
        safe["marital_status"] = safe["personal_status"]
    if "marital_status" in safe and "personal_status" not in safe:
        safe["personal_status"] = safe["marital_status"]

    addr = safe.get("address") or safe.get("home_location") or {}
    if isinstance(addr, dict):
        if "city" not in safe and addr.get("city"):
            safe["city"] = addr.get("city")
        if "country" not in safe and addr.get("country"):
            safe["country"] = addr.get("country")

    if "body_measurements" in safe and "measurements" not in safe:
        safe["measurements"] = safe["body_measurements"]
    if "measurements" in safe and "body_measurements" not in safe:
        safe["body_measurements"] = safe["measurements"]

    sub = safe.get("subscription") or {}
    if isinstance(sub, dict) and sub.get("is_active") and sub.get("tier"):
        safe["subscription_tier"] = sub.get("tier")
    else:
        safe["subscription_tier"] = "free"

    return safe


def build_funnel_event_doc(
    event: str,
    metadata: dict[str, Any] | None,
    user_id: str | None,
) -> dict[str, Any]:
    return {
        "event": event,
        "metadata": metadata or {},
        "user_id": user_id,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
