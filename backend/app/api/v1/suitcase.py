"""DressApp Suitcase API Routes — thin HTTP adapter over SuitcaseService (ADR-0014)."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from app.services.auth import get_current_user
from app.services.suitcase_service import (
    InsufficientCreditsError,
    SuitcaseNotFoundError,
    SuitcaseService,
)

router = APIRouter(prefix="/suitcase", tags=["suitcase"])


class SuitcasePackIn(BaseModel):
    destinations: str
    purpose: str = "vacation"
    preferred_style: str = "casual chic"
    departure_time: str | None = None
    return_time: str | None = None
    duration_days: int | None = None
    notes: str | None = None
    current_outfits: list[dict[str, Any]] | None = None
    current_packing_list: list[dict[str, Any]] | None = None
    language: str | None = None


class SuitcaseApproveIn(BaseModel):
    destinations: str
    purpose: str
    preferred_style: str
    departure_time: str
    return_time: str
    notes: str | None = None
    outfits: list[dict[str, Any]]
    packing_list: list[dict[str, Any]]
    missing_notes: str | None = None
    cultural_guidelines: str | None = None
    danger_zones_info: str | None = None
    local_fashion_stores: list[dict[str, Any]] | None = None
    missing_items: list[dict[str, Any]] | None = None
    weather_context: dict[str, Any] | None = None


class PackStatusIn(BaseModel):
    packed_ids: list[str]
    unpacked_ids: list[str]


class AddSuitcaseItemIn(BaseModel):
    title: str
    category: str
    color: str | None = None
    brand: str | None = None
    price_cents: int | None = None
    currency: str = "USD"
    notes: str | None = None
    size: str | None = None


class EnterLocationIn(BaseModel):
    location: str
    language: str | None = None


class SuitcaseChatIn(BaseModel):
    destinations: str | None = None
    purpose: str | None = None
    preferred_style: str | None = None
    departure_time: str | None = None
    return_time: str | None = None
    notes: str | None = None
    message: str | None = None
    query: str | None = None
    language: str | None = None


class SwapSuitcaseItemIn(BaseModel):
    old_item_id: str | None = None
    old_item_title: str | None = None
    new_item_id: str
    scope: str = "suitcase"
    outfit_index: int | None = None
    piece_index: int | None = None


def _get_service() -> SuitcaseService:
    return SuitcaseService()


@router.post("/chat")
async def suitcase_chat(
    body: SuitcaseChatIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    return await _get_service().chat(user=user, **body.model_dump())


@router.get("/active")
async def get_active_suitcase(user: dict = Depends(get_current_user)) -> dict[str, Any]:
    return await _get_service().get_active(user)


@router.post("/active")
async def save_active_suitcase(
    body: dict[str, Any], user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    return await _get_service().save_active(user, body)


@router.delete("/active")
async def delete_active_suitcase(
    is_unpack: bool = Query(False), user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    return await _get_service().delete_active(user, is_unpack=is_unpack)


@router.post("/pack")
async def pack_suitcase(
    body: SuitcasePackIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    try:
        return await _get_service().pack(user=user, **body.model_dump())
    except InsufficientCreditsError as exc:
        raise HTTPException(status_code=402, detail=str(exc)) from exc


@router.post("/approve")
async def approve_suitcase(
    body: SuitcaseApproveIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    return await _get_service().approve(user, body.model_dump())


@router.post("/items/pack-status")
async def update_items_pack_status(
    body: PackStatusIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    return await _get_service().update_pack_status(
        user, packed_ids=body.packed_ids, unpacked_ids=body.unpacked_ids
    )


@router.post("/items")
async def add_suitcase_item(
    body: AddSuitcaseItemIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    return await _get_service().add_item(user, body.model_dump())


@router.delete("/items/{item_id}")
async def delete_suitcase_item(
    item_id: str, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    return await _get_service().delete_item(user, item_id)


@router.post("/items/swap")
async def swap_suitcase_item(
    body: SwapSuitcaseItemIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    try:
        return await _get_service().swap_item(user, **body.model_dump())
    except SuitcaseNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/enter-location")
async def enter_suitcase_location(
    body: EnterLocationIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    return await _get_service().enter_location(user, body.location, language=body.language)


@router.get("/archive")
async def get_suitcase_archives(user: dict = Depends(get_current_user)) -> list[dict[str, Any]]:
    return await _get_service().list_archives(user)


@router.delete("/archive")
async def delete_suitcase_archives(
    ids: str = Query(..., description="Comma separated list of archive IDs to delete"),
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    return await _get_service().delete_archives(user, ids)
