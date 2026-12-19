"""Campaign validation, expert guards, and daily fee calculation (ADR-0028).

Pure helpers plus a repo-backed PayPal-connected check so ``campaigns.py`` stays
focused on HTTP orchestration and billing math is unit-testable with zero mocks.
"""

from __future__ import annotations

from datetime import date
from typing import Any

FASHION_CATEGORIES: frozenset[str] = frozenset({
    "boutique", "tailor", "stylist", "designer", "personal shopper",
    "clothing repair", "alterations", "shoe repair", "fashion consultant",
    "accessories", "jewellery", "jewelry", "vintage", "secondhand",
    "consignment", "luxury fashion", "streetwear", "activewear",
    "sustainable fashion", "denim", "knitwear", "leather goods",
    "bridal", "swimwear", "lingerie", "menswear", "womenswear",
    "kidswear", "childrenswear", "hats", "scarves", "bags", "belts",
})


def is_fashion_category(cat: str) -> bool:
    c = str(cat or "").lower().strip()
    if not c:
        return False
    return any(allowed in c or c in allowed for allowed in FASHION_CATEGORIES)


def is_approved_expert(user: dict[str, Any] | None) -> bool:
    prof = (user or {}).get("professional") or {}
    return bool(
        prof.get("is_professional")
        and prof.get("approval_status") == "approved"
    )


def calc_campaign_fee_cents(start_date: str | None, end_date: str | None) -> int:
    """$1.00 USD per day. Minimum 1 day. Returns cents."""
    if not start_date or not end_date:
        return 100
    try:
        s = date.fromisoformat(start_date)
        e = date.fromisoformat(end_date)
        days = max(1, (e - s).days)
        return days * 100
    except Exception:  # noqa: BLE001
        return 100


async def check_paypal_connected(user: dict[str, Any], db: Any) -> bool:
    """True iff the expert has paypal_receiver_email set OR a prior captured PayPal credit topup."""
    if user.get("paypal_receiver_email"):
        return True
    prior = await db.credit_topups.find_one(
        {"user_id": user["id"], "status": "captured"},
        {"_id": 0, "id": 1},
    )
    return prior is not None
