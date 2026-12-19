"""Phase 4P — PayPal orders, credits, marketplace buy, payouts, webhooks.

Everything PayPal-related lives here:

- /paypal/config           public SDK config for the frontend
- /paypal/webhook          inbound webhook (signature verified unless dev flag)
- /credits/balance         per-currency ad credit balance
- /credits/history         top-up history
- /credits/topup           create PayPal order for a credit pack
- /credits/topup/.../capture  capture order + credit the balance
- /listings/{id}/buy       create PayPal order for a marketplace listing
- /listings/{id}/buy/capture  capture + Transaction + schedule seller payout
"""
from __future__ import annotations

import logging
import secrets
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
from app.services import atzmai_client, paypal_client
from app.services.auth import get_current_user
from app.services.credit_manager import CREDIT_PACK_PRICES, add_paid_credits, credits_for_amount_cents

logger = logging.getLogger(__name__)

paypal_router = APIRouter(prefix="/paypal", tags=["paypal"])
credits_router = APIRouter(prefix="/credits", tags=["credits"])
# marketplace_buy routes are attached under the existing listings prefix
buy_router = APIRouter(prefix="/listings", tags=["listings"])


# ------------------------------------------------------------------
# Helpers
# ------------------------------------------------------------------
def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _require_configured() -> None:
    if not paypal_client.is_configured():
        raise HTTPException(
            503,
            {
                "code": "paypal_not_configured",
                "message": (
                    "PayPal is not configured on this environment. Add "
                    "PAYPAL_SANDBOX_CLIENT_ID + PAYPAL_SANDBOX_SECRET "
                    "to /app/backend/.env and restart."
                ),
            },
        )


def _platform_fee_math(gross_cents: int) -> TransactionFinancial:
    """Reuse the Phase-2 fee math but parameterise with PayPal percent.

    Policy: platform fee applied AFTER processing fee (keeps sellers net
    stable even as processors tweak their rates). PayPal's standard
    rate for US transactions is 3.49% + $0.49; we use that as a
    placeholder and keep the same `platform_fee_applied_after` key.
    """
    processing_pct = settings.PAYPAL_PROCESSING_FEE_PERCENT
    processing_fixed = settings.PAYPAL_PROCESSING_FEE_FIXED_CENTS if gross_cents > 0 else 0
    processing_fee = round(gross_cents * (processing_pct / 100.0)) + processing_fixed
    net_after_processing = max(0, gross_cents - processing_fee)
    platform_pct = settings.PAYPAL_PLATFORM_FEE_PERCENT
    platform_fee = round(net_after_processing * (platform_pct / 100.0))
    seller_net = max(0, net_after_processing - platform_fee)
    return TransactionFinancial(
        gross_cents=gross_cents,
        stripe_fee_cents=processing_fee,  # backward-compatible field populated with PayPal processing fee
        processing_fee_cents=processing_fee,
        net_after_stripe_cents=net_after_processing,
        platform_fee_percent=platform_pct,
        platform_fee_cents=platform_fee,
        seller_net_cents=seller_net,
        platform_fee_applied_after="paypal_processing_fee",
    )


# ------------------------------------------------------------------
# /paypal/config — public (unauthed) so the SDK can load early
# ------------------------------------------------------------------
@paypal_router.get("/config")
async def paypal_config() -> dict[str, Any]:
    return paypal_client.public_config()


# ------------------------------------------------------------------
# /paypal/webhook — generic inbound
# ------------------------------------------------------------------
@paypal_router.post("/webhook")
async def paypal_webhook(req: Request) -> dict[str, Any]:
    body = await req.json()
    headers = {k.lower(): v for k, v in req.headers.items()}
    event_id = body.get("id")
    event_type = body.get("event_type", "")
    # Idempotency: skip duplicates silently.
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

    # Route supported events.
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
# Credits
# ------------------------------------------------------------------
_PACK_PRICES = {k: v.price_cents for k, v in CREDIT_PACK_PRICES.items()}


class TopupIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pack: Literal["10", "50", "100", "custom"]
    custom_amount_cents: int | None = Field(default=None, ge=0, le=100000)
    currency: str = "USD"


async def _get_or_create_credits(
    db, user_id: str, currency: str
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
    """Atomically finalize an Atzmai-confirmed ad credit top-up and increment balances."""
    topup_id = topup["id"]
    now = _now_iso()
    claim = await db.credit_topups.update_one(
        {"id": topup_id, "status": {"$in": ["pending", "capturing", "failed"]}},
        {
            "$set": {
                "status": "captured",
                "atzmai_capture_id": capture_id,
                "captured_at": now,
                "updated_at": now,
            }
        },
    )
    if getattr(claim, "modified_count", 1) == 0:
        return await db.credit_topups.find_one({"id": topup_id}, {"_id": 0}) or topup

    user_id = topup["user_id"]
    currency = topup.get("currency", "USD")
    amount_cents = int(topup.get("amount_cents") or 0)

    await db.user_credits.update_one(
        {"user_id": user_id, "currency": currency},
        {
            "$inc": {"balance_cents": amount_cents},
            "$setOnInsert": {
                "id": str(uuid.uuid4()),
                "user_id": user_id,
                "currency": currency,
                "created_at": now,
            },
            "$set": {"updated_at": now},
        },
        upsert=True,
    )

    pack_key = topup.get("pack")
    credits_purchased = credits_for_amount_cents(amount_cents, pack_key)
    await add_paid_credits(user_id, credits_purchased)

    user_record = user or await db.users.find_one({"id": user_id}, {"_id": 0}) or {}
    ai_config = (user_record.get("ai_configuration") or {})
    await db.users.update_one(
        {"id": user_id},
        {
            "$inc": {"ai_configuration.current_credits": credits_purchased},
            "$set": {
                "ai_configuration.credits_used_this_month": 0,
                "ai_configuration.provider_mode": ai_config.get("provider_mode") or "standard",
                "ai_configuration.selected_provider": ai_config.get("selected_provider") or "google_ai",
                "ai_configuration.selected_model": ai_config.get("selected_model") or settings.DEFAULT_STYLIST_MODEL,
            },
        },
    )

    if user_record.get("email"):
        import asyncio
        from app.services.email_service import send_thank_you_payment, fetch_invoice_and_receipt_attachments

        async def _send_receipt() -> None:
            attachments = await fetch_invoice_and_receipt_attachments(amount_cents)
            await send_thank_you_payment(
                to=user_record["email"],
                user=user_record,
                amount_cents=amount_cents,
                currency=currency,
                credits_purchased=credits_purchased,
                transaction_id=capture_id or topup_id,
                attachments=attachments,
            )

        asyncio.create_task(_send_receipt())

    return await db.credit_topups.find_one({"id": topup_id}, {"_id": 0}) or topup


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
        amount_cents = _PACK_PRICES[payload.pack]
    if amount_cents < 100:
        raise HTTPException(400, "Amount must be at least 1.00")

    db = get_db()
    topup = CreditTopup(
        user_id=user["id"],
        amount_cents=amount_cents,
        currency=currency,
        pack=payload.pack,
    )
    doc = topup.model_dump()
    webhook_token = secrets.token_urlsafe(24)
    redirect_url = f"{settings.APP_PUBLIC_URL}/ads?topup_status=success&topup_id={topup.id}"
    fail_redirect_url = f"{settings.APP_PUBLIC_URL}/ads?topup_status=failed&topup_id={topup.id}"
    callback_url = f"{settings.APP_PUBLIC_URL}/api/v1/atzmai/webhook?token={webhook_token}"
    customer_name = (
        f"{user.get('first_name', '')} {user.get('last_name', '')}".strip()
        or user.get("display_name")
        or (user.get("email") or "DressApp User").split("@")[0]
    )

    try:
        resp = await atzmai_client.generate_payment_link(
            items=[
                {
                    "amount": round(amount_cents / 100.0, 2),
                    "description": f"DressApp Ad Credit Top-Up ({currency} {amount_cents/100:.2f})",
                }
            ],
            customer_name=customer_name,
            email=user.get("email") or "customer@dressapp.co",
            phone=user.get("phone") or "0500000000",
            language="he",
            redirect_url=redirect_url,
            fail_redirect_url=fail_redirect_url,
            callback_url=callback_url,
            atzmai_client_id=user["id"],
            currency=currency,
        )
    except atzmai_client.AtzmaiError as exc:
        raise HTTPException(502, atzmai_client.format_http_error_detail(exc)) from exc

    body_data = resp.get("body") if isinstance(resp, dict) else {}
    if not isinstance(body_data, dict):
        body_data = {}
    atzmai_payment_id = body_data.get("atzmai_payment_id")
    payment_url = body_data.get("url")
    if not atzmai_payment_id or not payment_url:
        raise HTTPException(
            502,
            {
                "code": "atzmai_error",
                "message": "Invalid response from Atzmai Sachir payment gateway.",
                "atzmai_error": str(resp)[:300],
            },
        )

    now = _now_iso()
    doc["atzmai_payment_id"] = atzmai_payment_id
    doc["paypal_order_id"] = atzmai_payment_id  # backward-compatible lookup field
    doc["payment_provider"] = "atzmai"
    doc["payment_url"] = payment_url
    await db.credit_topups.insert_one(doc)

    await db.atzmai_topups.insert_one(
        {
            "id": topup.id,
            "atzmai_payment_id": atzmai_payment_id,
            "webhook_token": webhook_token,
            "payment_provider": "atzmai",
            "user_id": user["id"],
            "amount_cents": amount_cents,
            "currency": currency,
            "type": "ad_topup",
            "topup_id": topup.id,
            "status": "pending",
            "payment_url": payment_url,
            "created_at": now,
            "updated_at": now,
        }
    )

    return {
        "provider": "atzmai",
        "topup_id": topup.id,
        "order_id": atzmai_payment_id,
        "atzmai_payment_id": atzmai_payment_id,
        "amount_cents": amount_cents,
        "currency": currency,
        "payment_url": payment_url,
        "approve_url": payment_url,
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

    atzmai_doc = await db.atzmai_topups.find_one(
        {"atzmai_payment_id": order_id, "user_id": user["id"]}
    )
    is_confirmed = bool(atzmai_doc and atzmai_doc.get("status") == "captured") or atzmai_client.is_mock_mode()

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

    if atzmai_doc and atzmai_doc.get("status") != "captured" and atzmai_client.is_mock_mode():
        await db.atzmai_topups.update_one(
            {"atzmai_payment_id": order_id, "user_id": user["id"]},
            {"$set": {"status": "captured", "updated_at": _now_iso()}},
        )

    final = await finalize_ad_credit_topup(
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
# Marketplace buy (Atzmai Sachir checkout + 7% commission ledger)
# ------------------------------------------------------------------
async def finalize_marketplace_payment(
    db: Any,
    tx: dict[str, Any],
    listing_id: str,
    capture_id: str,
    *,
    provider: str = "atzmai",
) -> dict[str, Any]:
    """Atomically finalize a confirmed marketplace purchase and schedule seller payout."""
    now = _now_iso()
    claim = await db.transactions.update_one(
        {"id": tx["id"], "status": {"$in": ["pending", "capturing", "failed"]}},
        {
            "$set": {
                "status": "paid",
                "paid_at": now,
                "commission_recorded_via": provider,
                "atzmai.status": "COMPLETED",
                "atzmai.captured_at": now,
                "paypal.capture_id": capture_id,
                "paypal.status": "COMPLETED",
                "paypal.captured_at": now,
                "updated_at": now,
            }
        },
    )
    if getattr(claim, "modified_count", 1) == 0:
        return await db.transactions.find_one({"id": tx["id"]}, {"_id": 0}) or tx

    resolved_listing_id = listing_id or tx.get("listing_id", "")
    if resolved_listing_id:
        await db.listings.update_one(
            {"id": resolved_listing_id},
            {"$set": {"status": "sold", "updated_at": now}},
        )

    # Try to schedule seller net payout. If PayPal Payouts credentials are absent
    # or rejected, record PENDING_MANUAL for reconciliation without failing capture.
    seller = await db.users.find_one(
        {"id": tx["seller_id"]}, {"_id": 0, "paypal_receiver_email": 1}
    )
    seller_email = (seller or {}).get("paypal_receiver_email")
    seller_net = int((tx.get("financial") or {}).get("seller_net_cents") or 0)
    if seller_email and seller_net > 0:
        if paypal_client.has_real_credentials() or settings.allow_mock_payments():
            sender_batch_id = f"payout_{tx['id']}"[:30]
            try:
                payout = await paypal_client.create_payout(
                    sender_batch_id=sender_batch_id,
                    receiver_email=seller_email,
                    amount_cents=seller_net,
                    currency=tx["currency"],
                    note=f"DressApp payout for listing {resolved_listing_id[:8]}",
                    sender_item_id=tx["id"][:30],
                )
                batch = (payout.get("batch_header") or {}).get("payout_batch_id")
                await db.transactions.update_one(
                    {"id": tx["id"]},
                    {
                        "$set": {
                            "paypal.payout_batch_id": batch,
                            "paypal.payout_item_id": tx["id"][:30],
                            "paypal.payout_status": "PENDING",
                            "updated_at": _now_iso(),
                        }
                    },
                )
            except paypal_client.PayPalError as exc:
                logger.warning("Payout failed for %s: %s", tx["id"], exc.body)
                await db.transactions.update_one(
                    {"id": tx["id"]},
                    {
                        "$set": {
                            "paypal.payout_status": "PENDING_MANUAL",
                            "payout_target_email": seller_email,
                            "payout_amount_cents": seller_net,
                            "updated_at": _now_iso(),
                        }
                    },
                )
        else:
            await db.transactions.update_one(
                {"id": tx["id"]},
                {
                    "$set": {
                        "paypal.payout_status": "PENDING_MANUAL",
                        "payout_target_email": seller_email,
                        "payout_amount_cents": seller_net,
                        "updated_at": _now_iso(),
                    }
                },
            )
    elif seller_net > 0:
        await db.transactions.update_one(
            {"id": tx["id"]},
            {
                "$set": {
                    "paypal.payout_status": "AWAITING_SELLER_EMAIL",
                    "payout_amount_cents": seller_net,
                    "updated_at": _now_iso(),
                }
            },
        )

    final = await db.transactions.find_one({"id": tx["id"]}, {"_id": 0}) or tx

    # Marketplace celebration emails — fire AFTER the transaction is
    # safely persisted as paid. Best-effort: never roll back a capture.
    try:
        from app.services import email_service as es

        seller_full = await db.users.find_one({"id": tx["seller_id"]}, {"_id": 0})
        buyer_full = await db.users.find_one({"id": tx["buyer_id"]}, {"_id": 0})
        listing_doc = await db.listings.find_one({"id": resolved_listing_id}, {"_id": 0})
        item_doc: dict[str, Any] = {}
        if listing_doc and listing_doc.get("closet_item_id"):
            item_doc = (
                await db.closet_items.find_one(
                    {"id": listing_doc["closet_item_id"]},
                    {
                        "_id": 0,
                        "title": 1, "brand": 1,
                        "reconstructed_image_url": 1,
                        "reconstruct_image_url": 1,
                        "clean_image_url": 1,
                        "thumbnail_data_url": 1,
                        "image_url": 1,
                        "cutout_url": 1,
                        "segmented_image_url": 1,
                        "original_image_url": 1,
                        "images": 1,
                    },
                )
                or {}
            )
        item_doc.setdefault("title", (listing_doc or {}).get("title"))
        item_doc.setdefault("brand", (listing_doc or {}).get("brand"))
        item_doc.setdefault("reconstructed_image_url", (listing_doc or {}).get("reconstructed_image_url"))
        item_doc.setdefault("clean_image_url", (listing_doc or {}).get("clean_image_url"))
        if (listing_doc or {}).get("images"):
            item_doc.setdefault("images", listing_doc["images"])

        gross = int((tx.get("financial") or {}).get("gross_cents") or 0)
        net = int((tx.get("financial") or {}).get("seller_net_cents") or 0)
        currency = tx.get("currency", "USD")
        is_rental = (listing_doc or {}).get("mode") == "rent"

        if seller_full and seller_full.get("email"):
            await es.sale_seller(
                to=seller_full["email"],
                seller=seller_full, buyer=buyer_full or {}, item=item_doc,
                gross_cents=gross, seller_net_cents=net, currency=currency,
                is_rental=is_rental,
            )
        if buyer_full and buyer_full.get("email"):
            attachments = await es.fetch_invoice_and_receipt_attachments(gross)
            await es.sale_buyer(
                to=buyer_full["email"],
                buyer=buyer_full, seller=seller_full or {}, item=item_doc,
                gross_cents=gross, currency=currency,
                is_rental=is_rental,
                attachments=attachments,
            )
    except Exception as exc:  # noqa: BLE001
        logger.warning("post-sale email dispatch failed for %s: %s", tx["id"], exc)

    return final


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

    # Wave 3: buyer pays list price PLUS any optional shipping fee on
    # the listing. Shipping is kept as a separate display line in the
    # transaction ledger so post-sale analytics stay clean (fees math
    # is computed on the list price only; shipping is pass-through).
    list_price_cents = int(listing["financial_metadata"]["list_price_cents"])
    shipping_cents = int(listing.get("shipping_fee_cents") or 0)
    total_cents = list_price_cents + shipping_cents
    currency = listing["financial_metadata"].get("currency", "USD").upper()

    from app.services import atzmai_client

    tx_id = f"tx_{uuid.uuid4().hex[:16]}"
    webhook_token = secrets.token_urlsafe(24)
    financial = _platform_fee_math(list_price_cents)
    financial.gross_cents = total_cents  # bookkeeping: total charged to buyer
    kind = "rent" if listing.get("mode") == "rent" else "buy"

    description = f"{listing.get('title', 'DressApp item')}"[:127]
    items = [{"amount": round(list_price_cents / 100.0, 2), "description": description}]
    if shipping_cents > 0:
        items.append({"amount": round(shipping_cents / 100.0, 2), "description": "Shipping"})

    redirect_url = f"{settings.APP_PUBLIC_URL}/transactions?payment_status=success&tx_id={tx_id}&listing_id={listing_id}"
    fail_redirect_url = f"{settings.APP_PUBLIC_URL}/transactions?payment_status=failed&tx_id={tx_id}&listing_id={listing_id}"
    callback_url = f"{settings.APP_PUBLIC_URL}/api/v1/atzmai/webhook?token={webhook_token}"
    customer_name = (
        f"{user.get('first_name', '')} {user.get('last_name', '')}".strip()
        or user.get("display_name")
        or user.get("email", "DressApp User").split("@")[0]
    )
    phone = user.get("phone") or "0500000000"

    try:
        resp = await atzmai_client.generate_payment_link(
            items=items,
            customer_name=customer_name,
            email=user["email"],
            phone=phone,
            language="he",
            redirect_url=redirect_url,
            fail_redirect_url=fail_redirect_url,
            callback_url=callback_url,
            atzmai_client_id=user["id"],
            currency=currency,
        )
    except atzmai_client.AtzmaiError as exc:
        raise HTTPException(502, atzmai_client.format_http_error_detail(exc)) from exc

    body_data = resp.get("body") if isinstance(resp, dict) else {}
    if not isinstance(body_data, dict):
        body_data = {}
    atzmai_payment_id = body_data.get("atzmai_payment_id")
    payment_url = body_data.get("url")
    if not atzmai_payment_id or not payment_url:
        raise HTTPException(
            502,
            {
                "code": "atzmai_error",
                "message": "Invalid response from Atzmai Sachir payment gateway.",
                "atzmai_error": str(resp)[:300],
            },
        )

    now = _now_iso()
    topup_doc = {
        "id": tx_id,
        "atzmai_payment_id": atzmai_payment_id,
        "webhook_token": webhook_token,
        "payment_provider": "atzmai",
        "user_id": user["id"],
        "amount_cents": total_cents,
        "platform_fee_cents": financial.platform_fee_cents,
        "seller_net_cents": financial.seller_net_cents,
        "currency": currency,
        "type": "marketplace",
        "listing_id": listing_id,
        "status": "pending",
        "payment_url": payment_url,
        "created_at": now,
        "updated_at": now,
    }
    await db.atzmai_topups.insert_one(topup_doc)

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
            "payment_id": atzmai_payment_id,
            "payment_url": payment_url,
            "platform_fee_cents": financial.platform_fee_cents,
            "status": "PENDING",
        },
        "paypal": {"order_id": atzmai_payment_id},
        "status": "pending",
        "shipping_fee_cents": shipping_cents,
        "created_at": now,
        "updated_at": now,
    }
    await db.transactions.insert_one(tx_doc)

    return {
        "provider": "atzmai",
        "order_id": atzmai_payment_id,
        "atzmai_payment_id": atzmai_payment_id,
        "transaction_id": tx_id,
        "amount_cents": total_cents,
        "list_price_cents": list_price_cents,
        "shipping_fee_cents": shipping_cents,
        "platform_fee_cents": financial.platform_fee_cents,
        "seller_net_cents": financial.seller_net_cents,
        "currency": currency,
        "payment_url": payment_url,
        "approve_url": payment_url,
    }


@buy_router.post("/{listing_id}/buy/capture")
async def listing_buy_capture(
    listing_id: str,
    order_id: str,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    from app.services import atzmai_client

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

    topup = await db.atzmai_topups.find_one({"atzmai_payment_id": order_id, "user_id": user["id"]})
    if not topup:
        raise HTTPException(404, "Payment record not found")

    is_atzmai = tx.get("payment_provider") == "atzmai" or topup.get("payment_provider") == "atzmai"
    if is_atzmai:
        if topup.get("status") != "captured" and not atzmai_client.is_mock_mode():
            raise HTTPException(402, "Payment has not been confirmed by Atzmai Sachir yet.")
        if atzmai_client.is_mock_mode() and topup.get("status") != "captured":
            await db.atzmai_topups.update_one(
                {"atzmai_payment_id": order_id, "user_id": user["id"]},
                {"$set": {"status": "captured", "updated_at": _now_iso()}},
            )
        final = await finalize_marketplace_payment(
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

    final = await finalize_marketplace_payment(
        db,
        tx,
        listing_id,
        capture_id=capture_id or f"pay_cap_{uuid.uuid4().hex[:12]}",
        provider="paypal",
    )
    return {"ok": True, "transaction": final}


# ------------------------------------------------------------------
# Subscriptions (Phase 4P Subscription Gating Additions)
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
    """Activate a user's membership subscription from a confirmed Atzmai payment."""
    from datetime import timedelta

    plan_type = topup.get("plan_type") or "monthly"
    duration_days = 365 if plan_type == "yearly" else 30
    now_iso = _now_iso()
    expires_at = (datetime.now(timezone.utc) + timedelta(days=duration_days)).isoformat()

    tier = topup.get("tier", "manager")
    if tier == "pro":
        tier = "manager"
    elif tier == "business":
        tier = "professional"
    if not tier:
        tier = "manager"

    atzmai_sub_id = topup.get("atzmai_payment_id") or topup.get("id")
    sub_doc = {
        "is_active": True,
        "plan_type": plan_type,
        "tier": tier,
        "stripe_subscription_id": None,
        "paypal_subscription_id": None,
        "atzmai_subscription_id": atzmai_sub_id,
        "expires_at": expires_at,
        "last_credit_cycle_start": now_iso,
        "cancelled_at": None,
    }

    await db.users.update_one(
        {"id": user_id},
        {"$set": {"subscription": sub_doc, "updated_at": now_iso}},
    )

    from app.services.billing_service import restore_plan_demotion_items
    from app.services.credit_manager import ensure_monthly_subscription_credits

    restored_count = await restore_plan_demotion_items(db, user_id)
    user_record = await db.users.find_one({"id": user_id})
    if user_record:
        await ensure_monthly_subscription_credits(user_record, db)
    return sub_doc, restored_count


@paypal_router.post("/subscribe")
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

    # Pricing setup ($10/mo & $100/yr for Manager, $15/mo & $150/yr for Professional)
    prices = {
        "manager": {"monthly": 10.00, "yearly": 100.00},
        "professional": {"monthly": 15.00, "yearly": 150.00},
    }
    amount = prices.get(tier, prices["manager"])[payload.plan_type]
    amount_cents = int(round(amount * 100))

    validated_return = validate_app_redirect_url(
        payload.return_url, "return_url", allow_mobile_schemes=True
    )
    redirect_url = validated_return or f"{settings.APP_PUBLIC_URL}/profile?sub_status=success"

    sub_record_id = f"sub_{uuid.uuid4().hex[:16]}"
    webhook_token = secrets.token_urlsafe(24)
    sep = "&" if "?" in redirect_url else "?"
    redirect_with_token = f"{redirect_url}{sep}token={sub_record_id}"
    callback_url = f"{settings.APP_PUBLIC_URL}/api/v1/atzmai/webhook?token={webhook_token}"
    customer_name = (
        f"{user.get('first_name', '')} {user.get('last_name', '')}".strip()
        or user.get("display_name")
        or (user.get("email") or "DressApp User").split("@")[0]
    )
    recurring_period = 4 if payload.plan_type == "yearly" else 3
    payments_count = 12 if payload.plan_type == "yearly" else 999
    start_date = datetime.now(timezone.utc).strftime("%d/%m/%Y")

    try:
        resp = await atzmai_client.generate_recurring_payment_link(
            amount=amount,
            description=f"DressApp {tier.title()} Plan ({payload.plan_type})",
            email=user.get("email") or "customer@dressapp.co",
            phone=user.get("phone") or "0500000000",
            customer_name=customer_name,
            recurring_period=recurring_period,
            payments_count=payments_count,
            start_date=start_date,
            redirect_url=redirect_with_token,
            callback_url=callback_url,
            atzmai_client_id=user["id"],
            currency="USD",
        )
    except atzmai_client.AtzmaiError as exc:
        raise HTTPException(502, atzmai_client.format_http_error_detail(exc)) from exc

    body_data = resp.get("body") if isinstance(resp, dict) else {}
    if not isinstance(body_data, dict):
        body_data = {}
    atzmai_payment_id = body_data.get("atzmai_payment_id")
    payment_url = body_data.get("url")
    if not atzmai_payment_id or not payment_url:
        raise HTTPException(
            502,
            {
                "code": "atzmai_error",
                "message": "Invalid response from Atzmai Sachir recurring payment gateway.",
                "atzmai_error": str(resp)[:300],
            },
        )

    db = get_db()
    now = _now_iso()
    topup_doc = {
        "id": sub_record_id,
        "atzmai_payment_id": atzmai_payment_id,
        "webhook_token": webhook_token,
        "payment_provider": "atzmai",
        "user_id": user["id"],
        "amount_cents": amount_cents,
        "currency": "USD",
        "type": "subscription",
        "tier": tier,
        "plan_type": payload.plan_type,
        "status": "pending",
        "payment_url": payment_url,
        "created_at": now,
        "updated_at": now,
    }
    await db.atzmai_topups.insert_one(topup_doc)

    return {
        "provider": "atzmai",
        "subscription_id": atzmai_payment_id,
        "record_id": sub_record_id,
        "status": "APPROVAL_PENDING",
        "approve_url": payment_url,
        "payment_url": payment_url,
    }


@paypal_router.post("/subscribe/capture/{subscription_id}")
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
        existing_sub = (await db.users.find_one({"id": user["id"]}, {"_id": 0, "subscription": 1}) or {}).get("subscription") or {}
        return {"ok": True, "already_captured": True, "subscription": existing_sub}

    is_mock_order = (
        subscription_id.startswith("MOCK-")
        or subscription_id.startswith("mock_")
        or subscription_id.startswith("ncp_")
    )
    if is_mock_order and not settings.allow_mock_payments():
        raise HTTPException(403, "Unverified or mock subscription tokens are disabled outside dev/test")

    if not atzmai_client.is_mock_mode():
        raise HTTPException(
            402,
            "Subscription payment has not been confirmed by Atzmai Sachir yet.",
        )

    lookup_key = topup.get("atzmai_payment_id") or subscription_id
    lock_res = await db.atzmai_topups.update_one(
        {"atzmai_payment_id": lookup_key, "user_id": user["id"], "status": {"$in": ["pending", "failed"]}},
        {"$set": {"status": "captured", "captured_at": _now_iso(), "updated_at": _now_iso()}},
    )
    if getattr(lock_res, "modified_count", 1) == 0:
        raise HTTPException(409, "Subscription capture is already in progress")

    sub_doc, restored_count = await activate_subscription_from_topup(db, topup, user["id"])
    user_record = await db.users.find_one({"id": user["id"]})
    if user_record:
        try:
            from app.api.v1.atzmai import trigger_success_email
            import asyncio

            asyncio.create_task(
                trigger_success_email(
                    user_record=user_record,
                    amount_cents=int(topup["amount_cents"]),
                    currency=topup.get("currency", "USD"),
                    credits_purchased=0,
                    atzmai_payment_id=lookup_key,
                )
            )
        except Exception as e:
            logger.error(f"Failed to dispatch thank-you email: {e}")

    return {"ok": True, "subscription": sub_doc, "restored_closet_items_count": restored_count}


@paypal_router.post("/subscribe/cancel")
async def cancel_subscription_endpoint(
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    from app.services.billing_service import demote_user_to_free_plan

    sub_info = user.get("subscription") or {}
    sub_id = sub_info.get("atzmai_subscription_id")
    if sub_id:
        try:
            await atzmai_client.cancel_subscription(sub_id)
        except Exception as exc:
            logger.warning("External subscription cancellation warning for %s: %s", sub_id, exc)

    db = get_db()
    result = await demote_user_to_free_plan(db, user)
    return result
