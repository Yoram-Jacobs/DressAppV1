"""Payment HTTP routers: PayPal config/payout webhook, ad credits, marketplace buy, and subscriptions.

All Atzmai Sachir checkout initiation, capture locking, webhook dispatch,
fulfillment, and seller payout orchestration live in `app.services.payment_checkout`.
"""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from app.config import settings
from app.db.database import get_db
from app.models.schemas import (
    CreditTopup,
    TransactionFinancial,
    UserCredits,
)
from app.services import fees, paypal_client
from app.services.auth import get_current_user
from app.services.payment_checkout import default_checkout

logger = logging.getLogger(__name__)

paypal_router = APIRouter(prefix="/paypal", tags=["paypal"])
credits_router = APIRouter(prefix="/credits", tags=["credits"])
# marketplace_buy routes are attached under the existing listings prefix
buy_router = APIRouter(prefix="/listings", tags=["listings"])
# provider-agnostic membership subscriptions prefix
subscriptions_router = APIRouter(prefix="/subscriptions", tags=["subscriptions"])


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ------------------------------------------------------------------
# /paypal/config & /paypal/webhook (seller payouts & fee-exempt donation shipping)
# ------------------------------------------------------------------
@paypal_router.get("/config")
async def paypal_config() -> dict[str, Any]:
    return paypal_client.public_config()


@paypal_router.post("/webhook")
async def paypal_webhook(req: Request) -> dict[str, Any]:
    body = await req.json()
    headers = {k.lower(): v for k, v in req.headers.items()}
    event_id = body.get("id")
    event_type = body.get("event_type", "")
    db = get_db()
    if event_id:
        exists = await db.paypal_events.find_one({"id": event_id}, {"_id": 0, "id": 1})
        if exists:
            return {"ok": True, "duplicate": True}

    verified = await paypal_client.verify_webhook_signature(
        headers=headers, body=body
    )
    doc = {
        "id": event_id or f"evt_{uuid.uuid4()}",
        "event_type": event_type,
        "resource_type": body.get("resource_type"),
        "received_at": _now_iso(),
        "verified": verified,
        "payload": body,
    }
    await db.paypal_events.insert_one(doc)
    if not verified:
        logger.warning("PayPal webhook NOT verified: %s", event_type)
        return {"ok": False, "reason": "signature_not_verified"}

    try:
        if event_type in (
            "PAYMENT.CAPTURE.COMPLETED",
            "PAYMENT.CAPTURE.DENIED",
            "PAYMENT.CAPTURE.REFUNDED",
        ):
            await _handle_capture_event(body)
        elif event_type in (
            "PAYMENTS.PAYOUTS-ITEM.SUCCEEDED",
            "PAYMENTS.PAYOUTS-ITEM.FAILED",
            "PAYMENTS.PAYOUTS-ITEM.BLOCKED",
        ):
            await _handle_payout_item_event(body)
    except Exception as exc:  # noqa: BLE001
        logger.exception("Webhook handler error: %s", exc)
    return {"ok": True}


async def _handle_capture_event(evt: dict[str, Any]) -> None:
    resource = evt.get("resource") or {}
    event_type = evt.get("event_type", "")
    capture_id = resource.get("id")
    supplementary = resource.get("supplementary_data") or {}
    related = supplementary.get("related_ids") or {}
    order_id = related.get("order_id")
    status = resource.get("status")
    db = get_db()
    if order_id:
        updates: dict[str, Any] = {
            "paypal.capture_id": capture_id,
            "paypal.status": status,
            "updated_at": _now_iso(),
        }
        if event_type == "PAYMENT.CAPTURE.REFUNDED":
            updates["status"] = "refunded"
        elif event_type == "PAYMENT.CAPTURE.DENIED":
            updates["status"] = "failed"
        await db.transactions.update_one(
            {"paypal.order_id": order_id},
            {"$set": updates},
        )


async def _handle_payout_item_event(evt: dict[str, Any]) -> None:
    resource = evt.get("resource") or {}
    payout_item_id = resource.get("payout_item_id")
    transaction_status = resource.get("transaction_status")
    db = get_db()
    if payout_item_id:
        await db.transactions.update_one(
            {"paypal.payout_item_id": payout_item_id},
            {
                "$set": {
                    "paypal.payout_status": transaction_status,
                    "updated_at": _now_iso(),
                }
            },
        )


# ------------------------------------------------------------------
# Ad Credits
# ------------------------------------------------------------------
# Dollar amounts aligned with AdsManager.jsx preset buttons ($10 / $25 / $50 / custom).
_AD_TOPUP_PACK_CENTS: dict[str, int] = {
    "10": 1000,
    "25": 2500,
    "50": 5000,
    "100": 10000,
}


class TopupIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pack: Literal["10", "25", "50", "100", "custom"]
    custom_amount_cents: int | None = Field(default=None, ge=0, le=100000)
    currency: str = "USD"


async def _get_or_create_credits(
    db: Any, user_id: str, currency: str
) -> dict[str, Any]:
    currency = currency.upper()
    doc = await db.user_credits.find_one(
        {"user_id": user_id, "currency": currency}, {"_id": 0}
    )
    if doc:
        return doc
    fresh = UserCredits(user_id=user_id, currency=currency).model_dump()
    await db.user_credits.insert_one(fresh)
    return fresh


@credits_router.get("/balance")
async def get_balance(
    currency: str = "USD", user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()
    doc = await _get_or_create_credits(db, user["id"], currency)
    return {
        "currency": doc["currency"],
        "balance_cents": int(doc.get("balance_cents", 0)),
    }


@credits_router.get("/balances")
async def list_balances(
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    cursor = db.user_credits.find({"user_id": user["id"]}, {"_id": 0})
    items = [
        {
            "currency": d["currency"],
            "balance_cents": int(d.get("balance_cents", 0)),
        }
        async for d in cursor
    ]
    return {"items": items}


@credits_router.get("/history")
async def topup_history(
    limit: int = 30, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()
    cursor = (
        db.credit_topups.find({"user_id": user["id"]}, {"_id": 0})
        .sort("created_at", -1)
        .limit(max(1, min(200, limit)))
    )
    items = [d async for d in cursor]
    return {"items": items, "total": len(items)}


async def finalize_ad_credit_topup(
    db: Any,
    topup: dict[str, Any],
    capture_id: str,
    *,
    user: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return await default_checkout.finalize_ad_credit_topup(
        db, topup, capture_id, user=user
    )


@credits_router.post("/topup")
async def create_topup(
    payload: TopupIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    currency = payload.currency.upper()
    if payload.pack == "custom":
        amount_cents = int(payload.custom_amount_cents or 0)
        if amount_cents < 100:
            raise HTTPException(
                400,
                {
                    "code": "amount_too_small",
                    "message": "Custom top-up amount must be at least 1.00.",
                },
            )
    else:
        amount_cents = _AD_TOPUP_PACK_CENTS[payload.pack]
    if amount_cents < 100:
        raise HTTPException(400, "Amount must be at least 1.00")

    db = get_db()
    topup = CreditTopup(
        user_id=user["id"],
        amount_cents=amount_cents,
        currency=currency,
        pack=payload.pack,
    )
    session = await default_checkout.initiate_session(
        db,
        "ad_topup",
        user=user,
        amount_cents=amount_cents,
        currency=currency,
        record_id=topup.id,
        redirect_url=f"{settings.APP_PUBLIC_URL}/ads?topup_status=success&topup_id={topup.id}",
        fail_redirect_url=f"{settings.APP_PUBLIC_URL}/ads?topup_status=failed&topup_id={topup.id}",
        items=[
            {
                "amount": round(amount_cents / 100.0, 2),
                "description": f"DressApp Ad Credit Top-Up ({currency} {amount_cents / 100:.2f})",
            }
        ],
        extra_doc={"topup_id": topup.id},
    )

    doc = topup.model_dump(exclude_none=True)
    doc["atzmai_payment_id"] = session.payment_id
    doc["payment_provider"] = "atzmai"
    doc["payment_url"] = session.payment_url
    await db.credit_topups.insert_one(doc)

    return {
        "provider": "atzmai",
        "topup_id": topup.id,
        "order_id": session.payment_id,
        "atzmai_payment_id": session.payment_id,
        "amount_cents": amount_cents,
        "currency": currency,
        "payment_url": session.payment_url,
        "approve_url": session.payment_url,
    }


@credits_router.post("/topup/{topup_id}/capture")
async def capture_topup(
    topup_id: str, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()
    topup = await db.credit_topups.find_one(
        {"id": topup_id, "user_id": user["id"]}, {"_id": 0}
    )
    if not topup:
        raise HTTPException(404, "Topup not found")
    if topup.get("status") == "captured":
        return {"ok": True, "already_captured": True, "topup": topup}
    order_id = topup.get("atzmai_payment_id") or topup.get("paypal_order_id")
    if not order_id:
        raise HTTPException(400, "Topup has no payment order id")

    # Atomically claim capture lock to prevent concurrent double-crediting
    lock_res = await db.credit_topups.update_one(
        {"id": topup_id, "user_id": user["id"], "status": {"$in": ["pending", "failed"]}},
        {"$set": {"status": "capturing", "updated_at": _now_iso()}},
    )
    if getattr(lock_res, "modified_count", 1) == 0:
        latest = await db.credit_topups.find_one({"id": topup_id, "user_id": user["id"]}, {"_id": 0}) or topup
        if latest.get("status") == "captured":
            return {"ok": True, "already_captured": True, "topup": latest}
        raise HTTPException(409, "Topup capture is already in progress")

    is_confirmed, _ = await default_checkout.confirm_session_capture(
        db,
        lookup_id=order_id,
        user_id=user["id"],
        fallback_record_id=topup_id,
        require_session_doc=False,
        raise_if_unconfirmed=False,
    )

    if not is_confirmed:
        await db.credit_topups.update_one(
            {"id": topup_id},
            {"$set": {"status": "pending", "updated_at": _now_iso()}},
        )
        final = await db.credit_topups.find_one({"id": topup_id}, {"_id": 0})
        balance = await _get_or_create_credits(db, user["id"], topup["currency"])
        return {
            "ok": False,
            "topup": final,
            "balance": {
                "currency": balance["currency"],
                "balance_cents": balance.get("balance_cents", 0),
            },
        }

    final = await default_checkout.finalize_ad_credit_topup(
        db, topup, capture_id=f"atz_cap_{order_id[:12]}", user=user
    )
    balance = await _get_or_create_credits(db, user["id"], topup["currency"])
    return {
        "ok": True,
        "topup": final,
        "balance": {
            "currency": balance["currency"],
            "balance_cents": balance.get("balance_cents", 0),
        },
    }


# ------------------------------------------------------------------
# Marketplace buy/rent (Atzmai Sachir checkout + 7% commission ledger)
# ------------------------------------------------------------------
async def finalize_marketplace_payment(
    db: Any,
    tx: dict[str, Any],
    listing_id: str,
    capture_id: str,
    *,
    provider: str = "atzmai",
) -> dict[str, Any]:
    return await default_checkout.finalize_marketplace_payment(
        db, tx, listing_id, capture_id, provider=provider
    )


@buy_router.post("/{listing_id}/buy")
async def listing_buy_create(
    listing_id: str, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()
    listing = await db.listings.find_one({"id": listing_id}, {"_id": 0})
    if not listing:
        raise HTTPException(404, "Listing not found")
    if listing["seller_id"] == user["id"]:
        raise HTTPException(400, "Cannot buy your own listing")
    if listing.get("status") != "active":
        raise HTTPException(400, "Listing is not active")

    list_price_cents = int(listing["financial_metadata"]["list_price_cents"])
    shipping_cents = int(listing.get("shipping_fee_cents") or 0)
    total_cents = list_price_cents + shipping_cents
    currency = listing["financial_metadata"].get("currency", "USD").upper()

    tx_id = f"tx_{uuid.uuid4().hex[:16]}"
    breakdown = fees.compute_fees(list_price_cents)
    financial = TransactionFinancial(**breakdown.to_dict())
    financial.gross_cents = total_cents  # buyer pays list price + pass-through shipping
    kind = "rent" if listing.get("mode") == "rent" else "buy"

    description = f"{listing.get('title', 'DressApp item')}"[:127]
    items = [{"amount": round(list_price_cents / 100.0, 2), "description": description}]
    if shipping_cents > 0:
        items.append({"amount": round(shipping_cents / 100.0, 2), "description": "Shipping"})

    session = await default_checkout.initiate_session(
        db,
        "marketplace",
        user=user,
        amount_cents=total_cents,
        currency=currency,
        record_id=tx_id,
        redirect_url=f"{settings.APP_PUBLIC_URL}/transactions?payment_status=success&tx_id={tx_id}&listing_id={listing_id}",
        fail_redirect_url=f"{settings.APP_PUBLIC_URL}/transactions?payment_status=failed&tx_id={tx_id}&listing_id={listing_id}",
        items=items,
        extra_doc={
            "platform_fee_cents": financial.platform_fee_cents,
            "seller_net_cents": financial.seller_net_cents,
            "listing_id": listing_id,
        },
    )

    now = _now_iso()
    tx_doc = {
        "id": tx_id,
        "listing_id": listing_id,
        "buyer_id": user["id"],
        "seller_id": listing["seller_id"],
        "kind": kind,
        "currency": currency,
        "payment_provider": "atzmai",
        "financial": financial.model_dump(),
        "atzmai": {
            "payment_id": session.payment_id,
            "payment_url": session.payment_url,
            "platform_fee_cents": financial.platform_fee_cents,
            "status": "PENDING",
        },
        "status": "pending",
        "shipping_fee_cents": shipping_cents,
        "created_at": now,
        "updated_at": now,
    }
    await db.transactions.insert_one(tx_doc)

    return {
        "provider": "atzmai",
        "order_id": session.payment_id,
        "atzmai_payment_id": session.payment_id,
        "transaction_id": tx_id,
        "amount_cents": total_cents,
        "list_price_cents": list_price_cents,
        "shipping_fee_cents": shipping_cents,
        "platform_fee_cents": financial.platform_fee_cents,
        "seller_net_cents": financial.seller_net_cents,
        "currency": currency,
        "payment_url": session.payment_url,
        "approve_url": session.payment_url,
    }


@buy_router.post("/{listing_id}/buy/capture")
async def listing_buy_capture(
    listing_id: str,
    order_id: str,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    tx = await db.transactions.find_one(
        {
            "$or": [{"atzmai.payment_id": order_id}, {"paypal.order_id": order_id}],
            "listing_id": listing_id,
            "buyer_id": user["id"],
        },
        {"_id": 0},
    )
    if not tx:
        raise HTTPException(404, "Transaction not found for that order")
    if tx.get("status") == "paid":
        return {"ok": True, "already_captured": True, "transaction": tx}

    is_atzmai = tx.get("payment_provider") == "atzmai"
    if is_atzmai:
        await default_checkout.confirm_session_capture(
            db,
            lookup_id=order_id,
            user_id=user["id"],
            fallback_record_id=tx["id"],
            require_session_doc=True,
            raise_if_unconfirmed=True,
        )
        final = await default_checkout.finalize_marketplace_payment(
            db,
            tx,
            listing_id,
            capture_id=f"atz_cap_{order_id[:12]}",
            provider="atzmai",
        )
        return {"ok": True, "transaction": final}

    # Check if a legacy session doc marks it as atzmai
    topup = await db.atzmai_topups.find_one({"atzmai_payment_id": order_id, "user_id": user["id"]})
    if not topup:
        raise HTTPException(404, "Payment record not found")
    if topup.get("payment_provider") == "atzmai":
        await default_checkout.confirm_session_capture(
            db,
            lookup_id=order_id,
            user_id=user["id"],
            require_session_doc=True,
            raise_if_unconfirmed=True,
        )
        final = await default_checkout.finalize_marketplace_payment(
            db,
            tx,
            listing_id,
            capture_id=f"atz_cap_{order_id[:12]}",
            provider="atzmai",
        )
        return {"ok": True, "transaction": final}

    # Legacy PayPal Orders v2 capture flow for pre-migration orders.
    lock_res = await db.transactions.update_one(
        {"id": tx["id"], "buyer_id": user["id"], "status": {"$in": ["pending", "failed"]}},
        {"$set": {"status": "capturing", "updated_at": _now_iso()}},
    )
    if getattr(lock_res, "modified_count", 1) == 0:
        latest = await db.transactions.find_one(
            {"id": tx["id"], "buyer_id": user["id"]}, {"_id": 0}
        ) or tx
        if latest.get("status") == "paid":
            return {"ok": True, "already_captured": True, "transaction": latest}
        raise HTTPException(409, "Listing payment capture is already in progress")

    try:
        captured = await paypal_client.capture_order(order_id)
    except paypal_client.PayPalError as exc:
        await db.transactions.update_one(
            {"id": tx["id"]}, {"$set": {"status": "failed", "updated_at": _now_iso()}}
        )
        raise HTTPException(502, paypal_client.format_http_error_detail(exc)) from exc

    is_captured, capture_id, _payer, reason = paypal_client.verify_capture_result(
        captured,
        expected_amount_cents=int(topup.get("amount_cents") or 0),
        expected_currency=str(topup.get("currency") or "USD"),
        allow_mock=settings.allow_mock_payments(),
    )

    if is_captured:
        await db.atzmai_topups.update_one(
            {"atzmai_payment_id": order_id, "user_id": user["id"]},
            {"$set": {"status": "captured", "updated_at": _now_iso()}},
        )

    if not is_captured:
        await db.transactions.update_one(
            {"id": tx["id"]}, {"$set": {"status": "pending", "updated_at": _now_iso()}}
        )
        raise HTTPException(400, f"Listing payment has not been captured yet ({reason})")

    final = await default_checkout.finalize_marketplace_payment(
        db,
        tx,
        listing_id,
        capture_id=capture_id or f"pay_cap_{uuid.uuid4().hex[:12]}",
        provider="paypal",
    )
    return {"ok": True, "transaction": final}


# ------------------------------------------------------------------
# Subscriptions (provider-agnostic /api/v1/subscriptions routes)
# ------------------------------------------------------------------
class SubscribeIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    plan_type: Literal["monthly", "yearly"]
    tier: Optional[Literal["pro", "business", "manager", "professional"]] = "manager"
    return_url: str | None = None
    cancel_url: str | None = None


async def activate_subscription_from_topup(
    db: Any,
    topup: dict[str, Any],
    user_id: str,
) -> tuple[dict[str, Any], int]:
    return await default_checkout.activate_subscription(db, topup, user_id)


@subscriptions_router.post("")
async def create_subscription_order(
    payload: SubscribeIn,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    from app.services.security_validator import validate_app_redirect_url

    tier = payload.tier
    if tier == "pro":
        tier = "manager"
    elif tier == "business":
        tier = "professional"
    if not tier:
        tier = "manager"

    prices = {
        "manager": {"monthly": 1000, "yearly": 10000},
        "professional": {"monthly": 1500, "yearly": 15000},
    }
    amount_cents = prices.get(tier, prices["manager"])[payload.plan_type]

    validated_return = validate_app_redirect_url(
        payload.return_url, "return_url", allow_mobile_schemes=True
    )
    redirect_url = validated_return or f"{settings.APP_PUBLIC_URL}/profile?sub_status=success"

    sub_record_id = f"sub_{uuid.uuid4().hex[:16]}"
    sep = "&" if "?" in redirect_url else "?"
    redirect_with_token = f"{redirect_url}{sep}token={sub_record_id}"

    recurring_period = 4 if payload.plan_type == "yearly" else 3
    payments_count = 12 if payload.plan_type == "yearly" else 999
    start_date = datetime.now(timezone.utc).strftime("%d/%m/%Y")

    db = get_db()
    session = await default_checkout.initiate_session(
        db,
        "subscription",
        user=user,
        amount_cents=amount_cents,
        currency="USD",
        record_id=sub_record_id,
        redirect_url=redirect_with_token,
        recurring={
            "description": f"DressApp {tier.title()} Plan ({payload.plan_type})",
            "recurring_period": recurring_period,
            "payments_count": payments_count,
            "start_date": start_date,
        },
        extra_doc={"tier": tier, "plan_type": payload.plan_type},
    )

    return {
        "provider": "atzmai",
        "subscription_id": session.payment_id,
        "record_id": sub_record_id,
        "status": "APPROVAL_PENDING",
        "approve_url": session.payment_url,
        "payment_url": session.payment_url,
    }


@subscriptions_router.post("/{subscription_id}/capture")
async def capture_subscription(
    subscription_id: str,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    topup = await db.atzmai_topups.find_one(
        {
            "$or": [
                {"atzmai_payment_id": subscription_id},
                {"id": subscription_id},
            ],
            "user_id": user["id"],
        }
    )
    if not topup:
        raise HTTPException(404, "Subscription transaction not found")

    if topup.get("status") == "captured":
        existing_sub = (
            await db.users.find_one({"id": user["id"]}, {"_id": 0, "subscription": 1}) or {}
        ).get("subscription") or {}
        return {"ok": True, "already_captured": True, "subscription": existing_sub}

    lookup_key = topup.get("atzmai_payment_id") or subscription_id
    await default_checkout.confirm_session_capture(
        db,
        lookup_id=lookup_key,
        user_id=user["id"],
        fallback_record_id=topup.get("id"),
        require_session_doc=True,
        raise_if_unconfirmed=True,
        unconfirmed_detail="Subscription payment has not been confirmed by Atzmai Sachir yet.",
        atomic_mock_claim=True,
    )

    sub_doc, restored_count = await default_checkout.activate_subscription(
        db, topup, user["id"]
    )
    user_record = await db.users.find_one({"id": user["id"]})
    if user_record:
        from app.services.payment_checkout import trigger_success_email

        default_checkout._schedule_email(
            trigger_success_email(
                user_record=user_record,
                amount_cents=int(topup["amount_cents"]),
                currency=topup.get("currency", "USD"),
                credits_purchased=0,
                atzmai_payment_id=lookup_key,
            )
        )

    return {
        "ok": True,
        "subscription": sub_doc,
        "restored_closet_items_count": restored_count,
    }


@subscriptions_router.post("/cancel")
async def cancel_subscription_endpoint(
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    return await default_checkout.cancel_subscription(db, user)
