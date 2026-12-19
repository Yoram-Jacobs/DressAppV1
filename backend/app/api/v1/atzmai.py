"""Atzmai Sachir status lookup and authenticated webhook endpoint."""
from __future__ import annotations

import logging
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict

from app.db.database import get_db
from app.services.auth import get_current_user
from app.services.payment_checkout import default_checkout, trigger_success_email

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/atzmai", tags=["atzmai"])

__all__ = ["router", "atzmai_webhook", "trigger_success_email"]


class AtzmaiCallbackPayload(BaseModel):
    model_config = ConfigDict(extra="allow")
    atzmai_payment_id: str
    atzmai_client_id: Optional[str] = None
    status: Optional[str] = None
    transaction_status: Optional[str] = None
    sale_status: Optional[str] = None
    payme_status: Optional[str] = None
    payme_sale_status: Optional[str] = None
    transaction_amount: Optional[str] = None
    price: Optional[str] = None
    error_message: Optional[str] = None
    error_description: Optional[str] = None


@router.get("/topup/{atzmai_payment_id}")
async def get_atzmai_topup_status(
    atzmai_payment_id: str,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    doc = await db.atzmai_topups.find_one(
        {"atzmai_payment_id": atzmai_payment_id, "user_id": user["id"]},
        {"_id": 0},
    )
    if not doc:
        raise HTTPException(404, "Top-up transaction not found")
    return doc


@router.post("/webhook")
async def atzmai_webhook(
    payload: AtzmaiCallbackPayload,
    req: Request,
    token: Optional[str] = None,
) -> dict[str, Any]:
    incoming_token = token or req.headers.get("x-atzmai-webhook-token")
    if not incoming_token and req.headers.get("authorization", "").startswith("Bearer "):
        incoming_token = req.headers.get("authorization")[7:].strip()

    db = get_db()
    return await default_checkout.process_atzmai_webhook(
        db,
        payload.model_dump(),
        incoming_token=incoming_token,
    )
