"""Size-chart analysis, body measurement prediction, and store request routes (ADR-0016)."""
from __future__ import annotations

from datetime import datetime, timezone
import logging
from typing import Any
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.services.auth import AuthenticatedUser, get_current_user, get_current_user_optional
from app.services.body_sizing import predict_body_measurements
from app.services.size_chart_service import SizeChartService

log = logging.getLogger(__name__)
router = APIRouter(prefix="/sizes", tags=["sizes"])


# ----------------------------- schemas -------------------------------
class AnalyzeChartIn(BaseModel):
    """Request body posted by the Chrome extension content script."""

    chart_html: str | None = Field(default=None, description="(optional, back-compat) HTML of the size table.")
    chart_text: str | None = Field(default=None, description="(optional, back-compat) Plain-text dump of the chart.")
    chart_screenshot_b64: str | None = Field(default=None, description="JPEG screenshot, base64 (no data: prefix).")
    garment_type: str | None = Field(default=None, description="Hint from the page DOM, e.g. 'shirt', 'jeans', 'dress'.")
    store: str | None = None
    page_url: str | None = None
    page_title: str | None = None
    user_preferred_units: str = Field(default="cm", pattern="^(cm|in)$")
    language: str | None = None


class AnalyzeChartOut(BaseModel):
    recommended_size: str | None
    confidence: float
    garment_type: str | None
    size_chart_units: str | None
    matched_columns: list[str]
    reasoning: str
    alternatives: list[dict[str, Any]] = []
    warnings: list[str] = Field(default_factory=list)
    source: str
    elapsed_ms: int
    has_measurements: bool


class AnalyzeUrlIn(BaseModel):
    url: str = Field(..., description="Shared product URL or text containing a URL")
    title: str | None = None
    text: str | None = None
    user_preferred_units: str = Field(default="cm", pattern="^(cm|in)$")
    language: str | None = None


class ProductPreview(BaseModel):
    url: str
    title: str
    brand: str | None = None
    image_url: str | None = None
    price: str | None = None
    currency: str | None = None
    garment_type: str | None = None
    store: str | None = None


class AnalyzeUrlOut(BaseModel):
    product: ProductPreview
    recommendation: AnalyzeChartOut


class PredictMeasurementsIn(BaseModel):
    height: float | None = Field(default=170.0, description="Height in cm")
    weight: float | None = Field(default=70.0, description="Weight in kg")
    waist: float | None = Field(default=80.0, description="Waist circumference in cm")
    foot_length: float | None = Field(default=26.0, description="Foot length in cm")
    gender: str | None = Field(default="female", description="'male' or 'female'")


class PredictMeasurementsOut(BaseModel):
    shoulders: float
    chest: float
    hip: float
    sleeve: float
    inseam: float
    outseam: float
    model_version: str
    units: str = "cm"
    measurements: dict[str, float] | None = None
    recommended_sizes: dict[str, str] | None = None


class StoreRequestIn(BaseModel):
    store_name: str = Field(..., min_length=1, max_length=200, description="Online store name, e.g. Zara")
    store_site: str = Field(..., min_length=1, max_length=500, description="Online store website address")
    user_name: str | None = Field(default=None, max_length=200, description="User name")
    user_email: str | None = Field(default=None, max_length=320, description="User email")


class StoreRequestOut(BaseModel):
    success: bool
    message: str
    request_id: str | None = None


def _get_service() -> SizeChartService:
    return SizeChartService()


# ------------------------------ routes -------------------------------
@router.post("/analyze-chart", response_model=AnalyzeChartOut)
async def analyze_chart(
    payload: AnalyzeChartIn,
    user: dict = Depends(get_current_user),
) -> AnalyzeChartOut:
    res = await _get_service().analyze_chart(
        user=user,
        chart_screenshot_b64=payload.chart_screenshot_b64,
        chart_text=payload.chart_text,
        chart_html=payload.chart_html,
        garment_type=payload.garment_type,
        store=payload.store,
        page_title=payload.page_title,
        user_preferred_units=payload.user_preferred_units,
        language=payload.language,
    )
    return AnalyzeChartOut(**res)


@router.post("/analyze-url", response_model=AnalyzeUrlOut)
async def analyze_url(
    payload: AnalyzeUrlIn,
    user: dict = Depends(get_current_user),
) -> AnalyzeUrlOut:
    res = await _get_service().analyze_url(
        user=user,
        url=payload.url,
        title=payload.title,
        user_preferred_units=payload.user_preferred_units,
        language=payload.language,
    )
    return AnalyzeUrlOut(
        product=ProductPreview(**res["product"]),
        recommendation=AnalyzeChartOut(**res["recommendation"]),
    )


@router.post(
    "/predict-measurements",
    response_model=PredictMeasurementsOut,
    summary="Predict body measurements from core biometrics",
)
@router.post(
    "/predict_measurements",
    response_model=PredictMeasurementsOut,
    include_in_schema=False,
)
async def predict_measurements(payload: PredictMeasurementsIn) -> PredictMeasurementsOut:
    res = predict_body_measurements(
        height_cm=payload.height,
        weight_kg=payload.weight,
        waist_cm=payload.waist,
        foot_length_cm=payload.foot_length,
        gender=payload.gender,
    )
    return PredictMeasurementsOut(**res)


@router.post(
    "/request-store",
    response_model=StoreRequestOut,
    summary="Request a missing online store for the Shopping Assistant Chrome extension",
)
@router.post(
    "/request_store",
    response_model=StoreRequestOut,
    include_in_schema=False,
)
async def request_store(
    payload: StoreRequestIn,
    user: AuthenticatedUser | None = Depends(get_current_user_optional),
) -> StoreRequestOut:
    clean_store_name = payload.store_name.strip()
    clean_store_site = payload.store_site.strip()
    if not clean_store_name or not clean_store_site:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Store name and website address are required",
        )

    if not (clean_store_site.startswith("http://") or clean_store_site.startswith("https://")):
        clean_store_site = f"https://{clean_store_site}"

    resolved_email = (
        (user.email if user else None)
        or (payload.user_email.strip() if payload.user_email else None)
        or "guest@dressapp.co"
    )
    resolved_name = (
        (
            user.display_name
            or getattr(user, "name", None)
            or (user.email.split("@")[0] if user.email else None)
            if user
            else None
        )
        or (payload.user_name.strip() if payload.user_name else None)
        or "A DressApp user"
    )
    user_id = user.id if user else None

    doc_id = str(uuid.uuid4())
    record = {
        "id": doc_id,
        "store_name": clean_store_name,
        "store_site": clean_store_site,
        "user_name": resolved_name,
        "user_email": resolved_email,
        "user_id": user_id,
        "status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    try:
        from app.db.database import get_db

        await get_db().store_requests.insert_one(record)
    except Exception as exc:  # noqa: BLE001
        log.warning("Could not persist store_request to mongo: %s", exc)

    try:
        from app.services.email_service import send_store_request_email

        await send_store_request_email(
            user_name=resolved_name,
            user_email=resolved_email,
            store_name=clean_store_name,
            store_site=clean_store_site,
        )
    except Exception as exc:  # noqa: BLE001
        log.error("Failed to dispatch store request email: %s", exc)

    return StoreRequestOut(
        success=True,
        message="Store request sent successfully",
        request_id=doc_id,
    )
