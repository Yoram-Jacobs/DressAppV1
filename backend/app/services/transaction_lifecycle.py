"""Marketplace Transaction Lifecycle helpers (ADR-0024).

Consolidates URL derivation, listing-item snapshot enrichment, and transaction
transition guards behind injectable parameters so ``transactions.py`` stays a
thin HTTP adapter.
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlencode

_APP_URL_ENV = os.environ.get("APP_PUBLIC_URL", "").strip().rstrip("/") or None
_APP_URL_FALLBACK = "https://dressapp.co"

ALLOWED_DECISIONS_BY_STATUS: dict[str, frozenset[str]] = {
    "pending_seller": frozenset({"accept", "decline"}),
    "pending": frozenset({"accept", "decline"}),
    "swap_proposed": frozenset({"accept", "decline"}),
    "donation_claimed": frozenset({"accept", "decline"}),
    "accepted": frozenset({"confirm_receipt", "cancel"}),
    "shipped": frozenset({"confirm_receipt"}),
}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def derive_app_url(request: Any = None, *, env_override: str | None = None) -> str:
    """Resolve the public origin for outbound email links + redirects."""
    explicit = env_override if env_override is not None else _APP_URL_ENV
    if explicit:
        return explicit.strip().rstrip("/")
    if request is not None:
        headers = getattr(request, "headers", {}) or {}
        url = getattr(request, "url", None)
        proto = (
            headers.get("x-forwarded-proto")
            or getattr(url, "scheme", None)
            or "https"
        ).split(",")[0].strip()
        host = (
            headers.get("x-forwarded-host")
            or headers.get("host")
            or getattr(url, "hostname", None)
            or ""
        ).split(",")[0].strip()
        if host:
            return f"{proto}://{host}".rstrip("/")
    return _APP_URL_FALLBACK


def build_action_url(
    token: str,
    decision: str,
    *,
    request: Any = None,
    env_override: str | None = None,
) -> str:
    base = derive_app_url(request, env_override=env_override)
    qs = urlencode({"token": token, "decision": decision})
    return f"{base}/api/v1/transactions/action?{qs}"


def can_transition_transaction(current_status: str | None, decision: str | None) -> bool:
    """Return True if ``decision`` is valid from ``current_status``."""
    allowed = ALLOWED_DECISIONS_BY_STATUS.get(str(current_status or "").strip().lower())
    if not allowed:
        return False
    return str(decision or "").strip().lower() in allowed


async def load_listing_item_snapshot(db: Any, listing: dict[str, Any]) -> dict[str, Any]:
    """Load the closet-item doc behind a listing for email rendering."""
    item: dict[str, Any] = {}
    if listing.get("closet_item_id"):
        item = await db.closet_items.find_one(
            {"id": listing["closet_item_id"]},
            {
                "_id": 0,
                "title": 1,
                "brand": 1,
                "reconstructed_image_url": 1,
                "reconstruct_image_url": 1,
                "clean_image_url": 1,
                "thumbnail_data_url": 1,
                "image_url": 1,
                "cutout_url": 1,
                "images": 1,
            },
        ) or {}
    item.setdefault("title", listing.get("title"))
    item.setdefault("brand", listing.get("brand"))
    item.setdefault("reconstructed_image_url", listing.get("reconstructed_image_url"))
    item.setdefault("clean_image_url", listing.get("clean_image_url"))
    if listing.get("images"):
        item.setdefault("images", listing.get("images"))
    return item
