import logging
import secrets
import uuid
from datetime import datetime, timezone
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from app.config import settings
from app.db.database import get_db
from app.services import atzmai_client
from app.services.auth import get_current_user
from app.services.email_service import send_thank_you_payment

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/atzmai", tags=["atzmai"])

class AtzmaiTopupIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pack: Literal["10", "25", "50", "custom"]
    custom_amount_cents: Optional[int] = Field(default=None, ge=0, le=100000)
    currency: str = "ILS"  # Atzmai default currency is ILS
    method: Literal["regular", "bit", "recurring"] = "regular"
    # Recurring parameters
    recurring_period: Optional[int] = 3  # 1 - Daily, 2 - Weekly, 3 - Monthly, 4 - Yearly
    payments_count: Optional[int] = 12
    start_date: Optional[str] = None  # Format DD/MM/YYYY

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

def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def trigger_success_email(
    user_record: dict,
    amount_cents: int,
    currency: str,
    credits_purchased: int,
    atzmai_payment_id: str,
):
    try:
        from app.services.email_service import send_thank_you_payment, fetch_invoice_and_receipt_attachments
        attachments = await fetch_invoice_and_receipt_attachments(amount_cents)
        await send_thank_you_payment(
            to=user_record["email"],
            user=user_record,
            amount_cents=amount_cents,
            currency=currency,
            credits_purchased=credits_purchased,
            transaction_id=atzmai_payment_id,
            attachments=attachments
        )
    except Exception as e:
        logger.error(f"Failed to dispatch thank-you email: {e}")

@router.post("/topup")
async def create_atzmai_topup(
    payload: AtzmaiTopupIn,
    req: Request,
    user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    raise HTTPException(
        status_code=400,
        detail="Prepaid credit packs are no longer supported. Please upgrade to Manager or Professional tier for unlimited operations."
    )

@router.get("/topup/{atzmai_payment_id}")
async def get_atzmai_topup_status(
    atzmai_payment_id: str,
    user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()
    doc = await db.atzmai_topups.find_one(
        {"atzmai_payment_id": atzmai_payment_id, "user_id": user["id"]},
        {"_id": 0}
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
    db = get_db()
    atzmai_payment_id = payload.atzmai_payment_id
    logger.info(f"Atzmai webhook received for payment ID {atzmai_payment_id}, payload: {payload.model_dump()}")
    
    # 1. Immediate token/signature check upfront
    incoming_token = token or req.headers.get("x-atzmai-webhook-token")
    if not incoming_token and req.headers.get("authorization", "").startswith("Bearer "):
        incoming_token = req.headers.get("authorization")[7:].strip()

    global_secret = settings.ATZMAI_WEBHOOK_SECRET

    # If incoming token is completely absent or empty, reject immediately unless mock mode
    if not incoming_token and not atzmai_client.is_mock_mode():
        logger.warning(f"Unauthorized Atzmai webhook call rejected (no token provided) for payment ID: {atzmai_payment_id}")
        raise HTTPException(403, "Invalid or missing webhook verification token")

    topup = await db.atzmai_topups.find_one({"atzmai_payment_id": atzmai_payment_id})
    if not topup:
        logger.warning(f"Atzmai webhook matching top-up not found for payment ID: {atzmai_payment_id}")
        return {"ok": False, "reason": "topup_not_found"}

    # Authenticate webhook: verify cryptographically matching token or global secret
    expected_token = topup.get("webhook_token")

    token_valid = False
    if expected_token and incoming_token and secrets.compare_digest(incoming_token, expected_token):
        token_valid = True
    elif global_secret and incoming_token and secrets.compare_digest(incoming_token, global_secret):
        token_valid = True
    elif atzmai_client.is_mock_mode():
        token_valid = True

    if not token_valid:
        logger.warning(f"Unauthorized Atzmai webhook call rejected for payment ID: {atzmai_payment_id}")
        raise HTTPException(403, "Invalid or missing webhook verification token")

    if topup.get("status") in ("captured", "capturing"):
        logger.info(f"Atzmai payment {atzmai_payment_id} already marked as captured/capturing. Skipping.")
        return {"ok": True, "duplicate": True}

    # Determine success status across different payment methods' callback schemas
    status_values = [
        (payload.status or "").lower(),
        (payload.transaction_status or "").lower(),
        (payload.sale_status or "").lower(),
        (payload.payme_status or "").lower(),
        (payload.payme_sale_status or "").lower()
    ]
    
    is_success = any(
        s in ["completed", "success", "paid", "approved", "authorized"]
        for s in status_values
    )

    # In mock mode, we accept anything as success or allow manual simulation
    if atzmai_client.is_mock_mode():
        is_success = True

    new_status = "captured" if is_success else "failed"

    # Atomically claim state transition before any downstream provisioning
    lock_res = await db.atzmai_topups.update_one(
        {"atzmai_payment_id": atzmai_payment_id, "status": {"$nin": ["captured", "capturing"]}},
        {
            "$set": {
                "status": new_status,
                "webhook_payload": payload.model_dump(),
                "captured_at": _now_iso() if new_status == "captured" else None,
                "updated_at": _now_iso(),
            }
        },
    )
    if getattr(lock_res, "modified_count", 1) == 0:
        logger.info(f"Concurrent or duplicate Atzmai webhook skipped for payment {atzmai_payment_id}")
        return {"ok": True, "duplicate": True}

    if new_status == "captured":
        user_id = topup["user_id"]
        currency = topup["currency"]
        amount_cents = int(topup["amount_cents"])
        tx_type = topup.get("type", "topup")

        if tx_type == "topup":
            logger.warning(
                "Retired Atzmai webhook tx_type=%s for payment %s; skipping legacy crediting",
                tx_type,
                atzmai_payment_id,
            )
            return {"ok": True, "status": new_status, "retired": True}

        user_record = await db.users.find_one({"id": user_id})

        if tx_type == "ai_credits":
            from app.api.v1.ai_credits import finalize_ai_credit_purchase

            purchase = await db.ai_credit_purchases.find_one(
                {
                    "$or": [
                        {"id": topup.get("purchase_id") or topup.get("id")},
                        {"atzmai_payment_id": atzmai_payment_id},
                        {"paypal_order_id": atzmai_payment_id},
                    ]
                }
            )
            if purchase:
                await finalize_ai_credit_purchase(db, purchase)
                if user_record:
                    import asyncio

                    asyncio.create_task(
                        trigger_success_email(
                            user_record=user_record,
                            amount_cents=amount_cents,
                            currency=currency,
                            credits_purchased=int(purchase.get("credits") or 0),
                            atzmai_payment_id=atzmai_payment_id,
                        )
                    )

        elif tx_type == "ad_topup":
            from app.api.v1.payments import finalize_ad_credit_topup

            topup_rec = await db.credit_topups.find_one(
                {
                    "$or": [
                        {"id": topup.get("topup_id") or topup.get("id")},
                        {"atzmai_payment_id": atzmai_payment_id},
                        {"paypal_order_id": atzmai_payment_id},
                    ]
                },
                {"_id": 0},
            )
            if topup_rec:
                await finalize_ad_credit_topup(
                    db,
                    topup_rec,
                    capture_id=f"atz_cap_{atzmai_payment_id[:12]}",
                    user=user_record,
                )

        elif tx_type == "campaign_submit":
            from app.api.v1.campaigns import finalize_campaign_submission

            campaign_id = topup.get("campaign_id")
            if campaign_id:
                await finalize_campaign_submission(
                    db,
                    campaign_id,
                    atzmai_payment_id,
                    payer_email=(user_record or {}).get("email") or "",
                )

        elif tx_type == "campaign_extend":
            from app.api.v1.campaigns import finalize_campaign_extension

            campaign_id = topup.get("campaign_id")
            if campaign_id:
                await finalize_campaign_extension(
                    db,
                    campaign_id,
                    atzmai_payment_id,
                    new_end_date=topup.get("new_end_date"),
                )

        elif tx_type == "campaign_daily":
            # Campaign daily running payment capture
            campaign_id = topup.get("campaign_id")
            today = datetime.now(timezone.utc).date().isoformat()
            await db.experts_campaigns.update_one(
                {"id": campaign_id},
                {"$set": {
                    "billing.last_daily_payment_date": today,
                    "billing.payment_status": "paid",
                    "updated_at": _now_iso()
                }}
            )
            if user_record:
                import asyncio
                asyncio.create_task(
                    trigger_success_email(
                        user_record=user_record,
                        amount_cents=amount_cents,
                        currency=currency,
                        credits_purchased=0,
                        atzmai_payment_id=atzmai_payment_id
                    )
                )

        elif tx_type == "subscription":
            from app.api.v1.payments import activate_subscription_from_topup

            await activate_subscription_from_topup(db, topup, user_id)
            refreshed_user = await db.users.find_one({"id": user_id}) or user_record
            if refreshed_user:
                import asyncio

                asyncio.create_task(
                    trigger_success_email(
                        user_record=refreshed_user,
                        amount_cents=amount_cents,
                        currency=currency,
                        credits_purchased=0,
                        atzmai_payment_id=atzmai_payment_id,
                    )
                )

        elif tx_type == "marketplace":
            # Marketplace listing purchase — share atomic finalization + payout/email logic.
            tx = await db.transactions.find_one(
                {
                    "$or": [
                        {"atzmai.payment_id": atzmai_payment_id},
                        {"paypal.order_id": atzmai_payment_id},
                    ]
                },
                {"_id": 0},
            )
            if tx:
                from app.api.v1.payments import finalize_marketplace_payment

                listing_id = topup.get("listing_id") or tx.get("listing_id", "")
                await finalize_marketplace_payment(
                    db,
                    tx,
                    listing_id,
                    capture_id=f"atz_cap_{atzmai_payment_id[:12]}",
                    provider="atzmai",
                )

    return {"ok": True, "status": new_status}
