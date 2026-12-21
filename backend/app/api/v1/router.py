"""/api/v1 router hub."""
from __future__ import annotations

from fastapi import APIRouter

from app.api.v1 import (
    admin,
    ads,
    ai_credits,  # Updated with bucket-based credits and quota support
    campaigns,
    auth,
    avatar,
    closet,
    google_auth,
    listings,
    outfits,
    payments,
    professionals,
    share,
    sizes,
    stylist,
    suitcase,
    transactions,
    trends,
    users,
    atzmai,  # Atzmai payment gateway
    wiki,
    sync,
    daily_proposals,
    dressing_room,
    weather,
    image_generation,
    internal,
)

api_v1_router = APIRouter(prefix="/v1")


@api_v1_router.api_route("/health", methods=["GET", "HEAD"])
async def health_check():
    return {"status": "ok"}


@api_v1_router.get("/social-links")
async def get_social_links():
    """Return configured official DressApp social media URIs (null until live)."""
    from app.config import settings

    def _clean_url(val: str | None) -> str | None:
        v = str(val or "").strip()
        return v if v.startswith(("http://", "https://")) else None

    return {
        "instagram": _clean_url(getattr(settings, "SOCIAL_INSTAGRAM_URL", "")),
        "tiktok": _clean_url(getattr(settings, "SOCIAL_TIKTOK_URL", "")),
        "pinterest": _clean_url(getattr(settings, "SOCIAL_PINTEREST_URL", "")),
        "facebook": _clean_url(getattr(settings, "SOCIAL_FACEBOOK_URL", "")),
    }


from app.api.v1.internal import verify_internal_token
from fastapi import Depends

@api_v1_router.get("/dataset/distilled")
async def get_distilled_dataset(_: bool = Depends(verify_internal_token)):
    """Protected high-speed endpoint for fine-tuning to download distilled training dataset."""
    from pathlib import Path
    from fastapi.responses import FileResponse
    from fastapi import HTTPException

    candidates = [
        Path("/srv/AI-Stylist/dataset_distilled.tar.gz"),
        Path("/app/backend/dataset_distilled.tar.gz"),
        Path("/app/backend/app/dataset_distilled.tar.gz"),
        Path("dataset_distilled.tar.gz"),
    ]
    for p in candidates:
        if p.exists() and p.stat().st_size > 1000000:
            return FileResponse(
                str(p),
                media_type="application/gzip",
                filename="dataset_distilled.tar.gz",
            )
    raise HTTPException(status_code=404, detail="Distilled dataset archive not found")



api_v1_router.include_router(wiki.router)
api_v1_router.include_router(ai_credits.ai_credits_router)  # AI credits endpoints
api_v1_router.include_router(ai_credits.pricing_router)     # New pricing information endpoints
api_v1_router.include_router(ai_credits.quota_router)            # Quota management endpoints
api_v1_router.include_router(auth.router)
api_v1_router.include_router(users.router)
api_v1_router.include_router(avatar.router)
api_v1_router.include_router(dressing_room.router)
api_v1_router.include_router(closet.router)
api_v1_router.include_router(outfits.router)
api_v1_router.include_router(listings.router)
api_v1_router.include_router(transactions.router)
api_v1_router.include_router(stylist.router)
api_v1_router.include_router(suitcase.router)
api_v1_router.include_router(google_auth.auth_router)
api_v1_router.include_router(google_auth.calendar_router)
api_v1_router.include_router(trends.router)
api_v1_router.include_router(sizes.router)
api_v1_router.include_router(share.router)
api_v1_router.include_router(professionals.router)
api_v1_router.include_router(ads.router)
api_v1_router.include_router(campaigns.router)
api_v1_router.include_router(payments.paypal_router)
api_v1_router.include_router(payments.credits_router)
api_v1_router.include_router(payments.buy_router)
api_v1_router.include_router(payments.subscriptions_router)
api_v1_router.include_router(admin.router)
api_v1_router.include_router(atzmai.router)
api_v1_router.include_router(sync.router)
api_v1_router.include_router(daily_proposals.router)
api_v1_router.include_router(weather.router)
api_v1_router.include_router(image_generation.router)
api_v1_router.include_router(internal.router)

from service import v1_models_router as tryon3d_models_router
api_v1_router.include_router(tryon3d_models_router)
