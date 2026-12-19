"""Unified payment checkout, capture locking, webhook dispatch, and payouts.

`PaymentCheckout` is the single deep module coordinating all Atzmai Sachir
hosted checkout flows (subscriptions, AI credit packs, ad credit top-ups,
marketplace buy/rent, expert campaign submit/extend) behind explicit
`PaymentGateway` and `PayoutGateway` ports.

PayPal remains strictly for seller payouts (`PayPalPayoutsAdapter`) and the
legacy fee-exempt donation shipping flow in `transactions.py`.
"""
from __future__ import annotations

import asyncio
import logging
import secrets
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Protocol

from fastapi import HTTPException

from app.config import settings
from app.services import atzmai_client, paypal_client

logger = logging.getLogger(__name__)

_SUCCESS_STATUS_VALUES = frozenset(
    {"completed", "success", "paid", "approved", "authorized"}
)
_MOCK_ID_PREFIXES = ("MOCK-", "mock_", "ncp_")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _resolve_customer_name(user: dict[str, Any], fallback: str = "DressApp User") -> str:
    full = f"{user.get('first_name', '')} {user.get('last_name', '')}".strip()
    if full:
        return full
    if user.get("display_name"):
        return str(user["display_name"]).strip()
    email = user.get("email") or ""
    if "@" in email:
        return email.split("@", 1)[0]
    return fallback


def _resolve_checkout_language(user: dict[str, Any]) -> str:
    raw = str(user.get("preferred_language") or user.get("locale") or "").strip().lower()
    if raw.startswith("he"):
        return "he"
    return "en"


def _is_mock_payment_id(payment_id: str | None) -> bool:
    pid = str(payment_id or "")
    return any(pid.startswith(prefix) for prefix in _MOCK_ID_PREFIXES)


def assert_mock_allowed(payment_id: str | None) -> None:
    """Reject synthetic mock payment tokens outside dev/test environments."""
    if _is_mock_payment_id(payment_id) and not settings.allow_mock_payments():
        raise HTTPException(
            403,
            "Unverified or mock payment order IDs are disabled outside dev/test",
        )


def _extract_gateway_link(resp: Any, gateway_label: str) -> GatewayLink:
    body_data = resp.get("body") if isinstance(resp, dict) else {}
    if not isinstance(body_data, dict):
        body_data = {}
    payment_id = body_data.get("atzmai_payment_id")
    payment_url = body_data.get("url")
    if not payment_id or not payment_url:
        raise CheckoutGatewayError(
            502,
            {
                "code": "atzmai_error",
                "message": f"Invalid response from {gateway_label}.",
                "atzmai_error": str(resp)[:300],
            },
        )
    return GatewayLink(
        payment_id=str(payment_id),
        payment_url=str(payment_url),
        raw=resp if isinstance(resp, dict) else None,
    )


async def trigger_success_email(
    user_record: dict[str, Any],
    amount_cents: int,
    currency: str,
    credits_purchased: int,
    atzmai_payment_id: str,
) -> None:
    """Best-effort payment confirmation email with optional invoice attachments."""
    try:
        from app.services.email_service import (
            fetch_invoice_and_receipt_attachments,
            send_thank_you_payment,
        )

        attachments = await fetch_invoice_and_receipt_attachments(amount_cents)
        await send_thank_you_payment(
            to=user_record["email"],
            user=user_record,
            amount_cents=amount_cents,
            currency=currency,
            credits_purchased=credits_purchased,
            transaction_id=atzmai_payment_id,
            attachments=attachments,
        )
    except Exception as exc:  # noqa: BLE001
        logger.error("Failed to dispatch thank-you email: %s", exc)


# ------------------------------------------------------------------
# Data contracts & Exceptions
# ------------------------------------------------------------------
@dataclass
class GatewayLink:
    payment_id: str
    payment_url: str
    raw: dict[str, Any] | None = None


@dataclass
class CheckoutSession:
    record_id: str
    payment_id: str
    payment_url: str
    webhook_token: str
    amount_cents: int
    currency: str
    kind: str
    is_mock: bool


class CheckoutGatewayError(Exception):
    def __init__(self, status_code: int, detail: Any):
        self.status_code = status_code
        self.detail = detail
        super().__init__(str(detail))


# ------------------------------------------------------------------
# Ports (Protocols)
# ------------------------------------------------------------------
class PaymentGateway(Protocol):
    def is_mock_mode(self) -> bool: ...

    async def create_one_time_link(
        self,
        *,
        items: list[dict[str, Any]],
        customer_name: str,
        email: str,
        phone: str,
        language: str,
        redirect_url: str,
        fail_redirect_url: str,
        callback_url: str,
        client_id: str,
        currency: str,
    ) -> GatewayLink: ...

    async def create_recurring_link(
        self,
        *,
        amount: float,
        description: str,
        customer_name: str,
        email: str,
        phone: str,
        language: str,
        recurring_period: int,
        payments_count: int,
        start_date: str,
        redirect_url: str,
        callback_url: str,
        client_id: str,
        currency: str,
    ) -> GatewayLink: ...

    async def cancel_subscription(self, subscription_id: str) -> Any: ...


class PayoutGateway(Protocol):
    def can_payout(self) -> bool: ...

    async def create_payout(
        self,
        *,
        sender_batch_id: str,
        receiver_email: str,
        amount_cents: int,
        currency: str,
        note: str,
        sender_item_id: str,
    ) -> dict[str, Any]: ...


# ------------------------------------------------------------------
# Production Adapters
# ------------------------------------------------------------------
class AtzmaiGatewayAdapter:
    """Production PaymentGateway adapter backed by Atzmai Sachir REST client."""

    def is_mock_mode(self) -> bool:
        return atzmai_client.is_mock_mode()

    async def create_one_time_link(
        self,
        *,
        items: list[dict[str, Any]],
        customer_name: str,
        email: str,
        phone: str,
        language: str,
        redirect_url: str,
        fail_redirect_url: str,
        callback_url: str,
        client_id: str,
        currency: str,
    ) -> GatewayLink:
        try:
            resp = await atzmai_client.generate_payment_link(
                items=items,
                customer_name=customer_name,
                email=email,
                phone=phone,
                language=language,
                redirect_url=redirect_url,
                fail_redirect_url=fail_redirect_url,
                callback_url=callback_url,
                atzmai_client_id=client_id,
                currency=currency,
            )
        except atzmai_client.AtzmaiError as exc:
            raise CheckoutGatewayError(
                502, atzmai_client.format_http_error_detail(exc)
            ) from exc
        return _extract_gateway_link(resp, "Atzmai Sachir payment gateway")

    async def create_recurring_link(
        self,
        *,
        amount: float,
        description: str,
        customer_name: str,
        email: str,
        phone: str,
        language: str,
        recurring_period: int,
        payments_count: int,
        start_date: str,
        redirect_url: str,
        callback_url: str,
        client_id: str,
        currency: str,
    ) -> GatewayLink:
        try:
            resp = await atzmai_client.generate_recurring_payment_link(
                amount=amount,
                description=description,
                email=email,
                phone=phone,
                customer_name=customer_name,
                recurring_period=recurring_period,
                payments_count=payments_count,
                start_date=start_date,
                language=language,
                redirect_url=redirect_url,
                callback_url=callback_url,
                atzmai_client_id=client_id,
                currency=currency,
            )
        except atzmai_client.AtzmaiError as exc:
            raise CheckoutGatewayError(
                502, atzmai_client.format_http_error_detail(exc)
            ) from exc
        return _extract_gateway_link(
            resp, "Atzmai Sachir recurring payment gateway"
        )

    async def cancel_subscription(self, subscription_id: str) -> Any:
        return await atzmai_client.cancel_subscription(subscription_id)


class PayPalPayoutsAdapter:
    """Production PayoutGateway adapter backed by PayPal Payouts REST v2."""

    def can_payout(self) -> bool:
        return bool(paypal_client.has_real_credentials() or settings.allow_mock_payments())

    async def create_payout(
        self,
        *,
        sender_batch_id: str,
        receiver_email: str,
        amount_cents: int,
        currency: str,
        note: str,
        sender_item_id: str,
    ) -> dict[str, Any]:
        return await paypal_client.create_payout(
            sender_batch_id=sender_batch_id,
            receiver_email=receiver_email,
            amount_cents=amount_cents,
            currency=currency,
            note=note,
            sender_item_id=sender_item_id,
        )


# ------------------------------------------------------------------
# In-Memory Test Adapters
# ------------------------------------------------------------------
@dataclass
class InMemoryGatewayAdapter:
    mock_mode: bool = False
    one_time_calls: list[dict[str, Any]] = field(default_factory=list)
    recurring_calls: list[dict[str, Any]] = field(default_factory=list)
    cancel_calls: list[str] = field(default_factory=list)
    fail_with: CheckoutGatewayError | None = None
    _seq: int = 0

    def is_mock_mode(self) -> bool:
        return self.mock_mode

    def _next_id(self, prefix: str) -> str:
        self._seq += 1
        return f"{prefix}_{self._seq:04d}"

    async def create_one_time_link(
        self,
        *,
        items: list[dict[str, Any]],
        customer_name: str,
        email: str,
        phone: str,
        language: str,
        redirect_url: str,
        fail_redirect_url: str,
        callback_url: str,
        client_id: str,
        currency: str,
    ) -> GatewayLink:
        self.one_time_calls.append(
            {
                "items": items,
                "customer_name": customer_name,
                "email": email,
                "phone": phone,
                "language": language,
                "redirect_url": redirect_url,
                "fail_redirect_url": fail_redirect_url,
                "callback_url": callback_url,
                "client_id": client_id,
                "currency": currency,
            }
        )
        if self.fail_with:
            raise self.fail_with
        prefix = "mock_atz" if self.mock_mode else "atz_pay"
        pid = self._next_id(prefix)
        return GatewayLink(
            payment_id=pid,
            payment_url=f"https://pay.test/{pid}",
            raw={"body": {"atzmai_payment_id": pid, "url": f"https://pay.test/{pid}"}},
        )

    async def create_recurring_link(
        self,
        *,
        amount: float,
        description: str,
        customer_name: str,
        email: str,
        phone: str,
        language: str,
        recurring_period: int,
        payments_count: int,
        start_date: str,
        redirect_url: str,
        callback_url: str,
        client_id: str,
        currency: str,
    ) -> GatewayLink:
        self.recurring_calls.append(
            {
                "amount": amount,
                "description": description,
                "customer_name": customer_name,
                "email": email,
                "phone": phone,
                "language": language,
                "recurring_period": recurring_period,
                "payments_count": payments_count,
                "start_date": start_date,
                "redirect_url": redirect_url,
                "callback_url": callback_url,
                "client_id": client_id,
                "currency": currency,
            }
        )
        if self.fail_with:
            raise self.fail_with
        prefix = "mock_atz_rec" if self.mock_mode else "atz_sub"
        pid = self._next_id(prefix)
        return GatewayLink(
            payment_id=pid,
            payment_url=f"https://pay.test/{pid}",
            raw={"body": {"atzmai_payment_id": pid, "url": f"https://pay.test/{pid}"}},
        )

    async def cancel_subscription(self, subscription_id: str) -> Any:
        self.cancel_calls.append(subscription_id)
        return {"body": {"result": 0}}


@dataclass
class InMemoryPayoutAdapter:
    enabled: bool = True
    calls: list[dict[str, Any]] = field(default_factory=list)
    fail_with: Exception | None = None
    _seq: int = 0

    def can_payout(self) -> bool:
        return self.enabled

    async def create_payout(
        self,
        *,
        sender_batch_id: str,
        receiver_email: str,
        amount_cents: int,
        currency: str,
        note: str,
        sender_item_id: str,
    ) -> dict[str, Any]:
        self.calls.append(
            {
                "sender_batch_id": sender_batch_id,
                "receiver_email": receiver_email,
                "amount_cents": amount_cents,
                "currency": currency,
                "note": note,
                "sender_item_id": sender_item_id,
            }
        )
        if self.fail_with:
            raise self.fail_with
        self._seq += 1
        return {"batch_header": {"payout_batch_id": f"BATCH-{self._seq:04d}"}}


# ------------------------------------------------------------------
# Deep Module: PaymentCheckout
# ------------------------------------------------------------------
class PaymentCheckout:
    """Single deep module managing hosted checkout sessions, capture locks,
    authenticated webhook dispatch, idempotent fulfillment, and payouts.
    """

    def __init__(
        self,
        gateway: PaymentGateway | None = None,
        payouts: PayoutGateway | None = None,
    ) -> None:
        self.gateway: PaymentGateway = gateway or AtzmaiGatewayAdapter()
        self.payouts: PayoutGateway = payouts or PayPalPayoutsAdapter()

    # ── Session Initiation ──────────────────────────────────────────
    async def initiate_session(
        self,
        db: Any,
        kind: str,
        *,
        user: dict[str, Any],
        amount_cents: int,
        currency: str,
        record_id: str,
        redirect_url: str,
        fail_redirect_url: str | None = None,
        items: list[dict[str, Any]] | None = None,
        recurring: dict[str, Any] | None = None,
        extra_doc: dict[str, Any] | None = None,
        customer_fallback: str = "DressApp User",
        email_fallback: str = "customer@dressapp.co",
    ) -> CheckoutSession:
        """Create a hosted gateway link and persist its pending CheckoutSession.

        Writes `atzmai_payment_id` and `payment_provider="atzmai"` only —
        never writes `paypal_order_id`.
        """
        webhook_token = secrets.token_urlsafe(24)
        callback_url = f"{settings.APP_PUBLIC_URL}/api/v1/atzmai/webhook?token={webhook_token}"
        customer_name = _resolve_customer_name(user, fallback=customer_fallback)
        email = user.get("email") or email_fallback
        phone = user.get("phone") or "0500000000"
        language = _resolve_checkout_language(user)
        cur = (currency or "USD").upper()

        try:
            if recurring is not None:
                link = await self.gateway.create_recurring_link(
                    amount=round(amount_cents / 100.0, 2),
                    description=recurring["description"],
                    customer_name=customer_name,
                    email=email,
                    phone=phone,
                    language=language,
                    recurring_period=int(recurring["recurring_period"]),
                    payments_count=int(recurring["payments_count"]),
                    start_date=recurring["start_date"],
                    redirect_url=redirect_url,
                    callback_url=callback_url,
                    client_id=user["id"],
                    currency=cur,
                )
            else:
                link = await self.gateway.create_one_time_link(
                    items=items or [],
                    customer_name=customer_name,
                    email=email,
                    phone=phone,
                    language=language,
                    redirect_url=redirect_url,
                    fail_redirect_url=fail_redirect_url or redirect_url,
                    callback_url=callback_url,
                    client_id=user["id"],
                    currency=cur,
                )
        except CheckoutGatewayError as exc:
            raise HTTPException(exc.status_code, exc.detail) from exc

        now = _now_iso()
        session_doc: dict[str, Any] = {
            "id": record_id,
            "atzmai_payment_id": link.payment_id,
            "webhook_token": webhook_token,
            "payment_provider": "atzmai",
            "user_id": user["id"],
            "amount_cents": int(amount_cents),
            "currency": cur,
            "type": kind,
            "status": "pending",
            "payment_url": link.payment_url,
            "created_at": now,
            "updated_at": now,
        }
        if extra_doc:
            session_doc.update(extra_doc)

        await db.atzmai_topups.insert_one(session_doc)

        return CheckoutSession(
            record_id=record_id,
            payment_id=link.payment_id,
            payment_url=link.payment_url,
            webhook_token=webhook_token,
            amount_cents=int(amount_cents),
            currency=cur,
            kind=kind,
            is_mock=self.gateway.is_mock_mode(),
        )

    # ── Capture Confirmation & Locking ──────────────────────────────
    async def confirm_session_capture(
        self,
        db: Any,
        *,
        lookup_id: str,
        user_id: str,
        fallback_record_id: str | None = None,
        require_session_doc: bool = True,
        raise_if_unconfirmed: bool = True,
        unconfirmed_detail: str = "Payment has not been confirmed by Atzmai Sachir yet.",
        not_found_detail: str = "Payment record not found",
        atomic_mock_claim: bool = False,
    ) -> tuple[bool, dict[str, Any] | None]:
        """Verify that a CheckoutSession is captured (or atomically capture in mock mode)."""
        assert_mock_allowed(lookup_id)

        or_clauses: list[dict[str, Any]] = [
            {"atzmai_payment_id": lookup_id},
            {"id": lookup_id},
        ]
        if fallback_record_id and fallback_record_id != lookup_id:
            or_clauses.append({"id": fallback_record_id})

        atzmai_doc = await db.atzmai_topups.find_one(
            {"$or": or_clauses, "user_id": user_id}
        )
        if not atzmai_doc and require_session_doc:
            raise HTTPException(404, not_found_detail)

        if atzmai_doc and atzmai_doc.get("status") == "captured":
            return True, atzmai_doc

        if not self.gateway.is_mock_mode():
            if raise_if_unconfirmed:
                raise HTTPException(402, unconfirmed_detail)
            return False, atzmai_doc

        if atzmai_doc and atzmai_doc.get("status") != "captured":
            now = _now_iso()
            key_filter: dict[str, Any] = (
                {"atzmai_payment_id": atzmai_doc["atzmai_payment_id"], "user_id": user_id}
                if atzmai_doc.get("atzmai_payment_id")
                else {"id": atzmai_doc["id"], "user_id": user_id}
            )
            if atomic_mock_claim:
                key_filter["status"] = {"$in": ["pending", "failed"]}
            lock_res = await db.atzmai_topups.update_one(
                key_filter,
                {"$set": {"status": "captured", "captured_at": now, "updated_at": now}},
            )
            if atomic_mock_claim and getattr(lock_res, "modified_count", 1) == 0:
                raise HTTPException(409, "Payment capture is already in progress")
            atzmai_doc = {**atzmai_doc, "status": "captured", "captured_at": now, "updated_at": now}

        return True, atzmai_doc

    # ── Authenticated Webhook Dispatch ──────────────────────────────
    async def process_atzmai_webhook(
        self,
        db: Any,
        payload: dict[str, Any],
        *,
        incoming_token: str | None = None,
    ) -> dict[str, Any]:
        """Authenticate, deduplicate, lock, and fulfill an Atzmai webhook."""
        atzmai_payment_id = str(payload.get("atzmai_payment_id") or "")
        logger.info(
            "Atzmai webhook received for payment ID %s, payload: %s",
            atzmai_payment_id,
            payload,
        )

        global_secret = settings.ATZMAI_WEBHOOK_SECRET
        if not incoming_token and not self.gateway.is_mock_mode():
            logger.warning(
                "Unauthorized Atzmai webhook call rejected (no token provided) for payment ID: %s",
                atzmai_payment_id,
            )
            raise HTTPException(403, "Invalid or missing webhook verification token")

        topup = await db.atzmai_topups.find_one({"atzmai_payment_id": atzmai_payment_id})
        if not topup:
            logger.warning(
                "Atzmai webhook matching top-up not found for payment ID: %s",
                atzmai_payment_id,
            )
            return {"ok": False, "reason": "topup_not_found"}

        expected_token = topup.get("webhook_token")
        token_valid = False
        if expected_token and incoming_token and secrets.compare_digest(incoming_token, expected_token):
            token_valid = True
        elif global_secret and incoming_token and secrets.compare_digest(incoming_token, global_secret):
            token_valid = True
        elif self.gateway.is_mock_mode():
            token_valid = True

        if not token_valid:
            logger.warning(
                "Unauthorized Atzmai webhook call rejected for payment ID: %s",
                atzmai_payment_id,
            )
            raise HTTPException(403, "Invalid or missing webhook verification token")

        if topup.get("status") in ("captured", "capturing"):
            logger.info(
                "Atzmai payment %s already marked as captured/capturing. Skipping.",
                atzmai_payment_id,
            )
            return {"ok": True, "duplicate": True}

        status_values = [
            str(payload.get(k) or "").lower()
            for k in (
                "status",
                "transaction_status",
                "sale_status",
                "payme_status",
                "payme_sale_status",
            )
        ]
        is_success = any(s in _SUCCESS_STATUS_VALUES for s in status_values)
        if self.gateway.is_mock_mode():
            is_success = True

        new_status = "captured" if is_success else "failed"
        now = _now_iso()

        lock_res = await db.atzmai_topups.update_one(
            {
                "atzmai_payment_id": atzmai_payment_id,
                "status": {"$nin": ["captured", "capturing"]},
            },
            {
                "$set": {
                    "status": new_status,
                    "webhook_payload": payload,
                    "captured_at": now if new_status == "captured" else None,
                    "updated_at": now,
                }
            },
        )
        if getattr(lock_res, "modified_count", 1) == 0:
            logger.info(
                "Concurrent or duplicate Atzmai webhook skipped for payment %s",
                atzmai_payment_id,
            )
            return {"ok": True, "duplicate": True}

        if new_status != "captured":
            return {"ok": True, "status": new_status}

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
                await self.finalize_ai_credit_purchase(db, purchase)
                if user_record:
                    self._schedule_email(
                        trigger_success_email(
                            user_record=user_record,
                            amount_cents=amount_cents,
                            currency=currency,
                            credits_purchased=int(purchase.get("credits") or 0),
                            atzmai_payment_id=atzmai_payment_id,
                        )
                    )

        elif tx_type == "ad_topup":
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
                await self.finalize_ad_credit_topup(
                    db,
                    topup_rec,
                    capture_id=f"atz_cap_{atzmai_payment_id[:12]}",
                    user=user_record,
                )

        elif tx_type == "campaign_submit":
            campaign_id = topup.get("campaign_id")
            if campaign_id:
                await self.finalize_campaign_submission(
                    db,
                    campaign_id,
                    atzmai_payment_id,
                    payer_email=(user_record or {}).get("email") or "",
                )

        elif tx_type == "campaign_extend":
            campaign_id = topup.get("campaign_id")
            if campaign_id:
                await self.finalize_campaign_extension(
                    db,
                    campaign_id,
                    atzmai_payment_id,
                    new_end_date=topup.get("new_end_date"),
                )

        elif tx_type == "campaign_daily":
            campaign_id = topup.get("campaign_id")
            today = datetime.now(timezone.utc).date().isoformat()
            await db.experts_campaigns.update_one(
                {"id": campaign_id},
                {
                    "$set": {
                        "billing.last_daily_payment_date": today,
                        "billing.payment_status": "paid",
                        "updated_at": _now_iso(),
                    }
                },
            )
            if user_record:
                self._schedule_email(
                    trigger_success_email(
                        user_record=user_record,
                        amount_cents=amount_cents,
                        currency=currency,
                        credits_purchased=0,
                        atzmai_payment_id=atzmai_payment_id,
                    )
                )

        elif tx_type == "subscription":
            await self.activate_subscription(db, topup, user_id)
            refreshed_user = await db.users.find_one({"id": user_id}) or user_record
            if refreshed_user:
                self._schedule_email(
                    trigger_success_email(
                        user_record=refreshed_user,
                        amount_cents=amount_cents,
                        currency=currency,
                        credits_purchased=0,
                        atzmai_payment_id=atzmai_payment_id,
                    )
                )

        elif tx_type == "marketplace":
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
                listing_id = topup.get("listing_id") or tx.get("listing_id", "")
                await self.finalize_marketplace_payment(
                    db,
                    tx,
                    listing_id,
                    capture_id=f"atz_cap_{atzmai_payment_id[:12]}",
                    provider="atzmai",
                )

        return {"ok": True, "status": new_status}

    @staticmethod
    def _schedule_email(coro: Any) -> None:
        try:
            asyncio.create_task(coro)
        except RuntimeError:
            pass

    # ── Idempotent Fulfillment Methods ──────────────────────────────
    async def finalize_ai_credit_purchase(
        self,
        db: Any,
        purchase: dict[str, Any],
    ) -> dict[str, Any]:
        """Atomically provision paid AI credits from a confirmed Atzmai payment."""
        purchase_id = purchase["id"]
        user_id = purchase["user_id"]
        credits_to_add = int(purchase["credits"])

        lock_res = await db.ai_credit_purchases.update_one(
            {"id": purchase_id, "user_id": user_id, "status": {"$in": ["pending", "failed"]}},
            {"$set": {"status": "capturing", "updated_at": _now_iso()}},
        )
        if getattr(lock_res, "modified_count", 1) == 0:
            latest = (
                await db.ai_credit_purchases.find_one({"id": purchase_id, "user_id": user_id})
                or {}
            )
            if latest.get("status") == "captured":
                return {
                    "success": True,
                    "already_captured": True,
                    "credits_added": latest.get("credits", credits_to_add),
                }
            raise HTTPException(409, detail="Purchase capture is already in progress")

        from app.services.credit_manager import add_paid_credits

        credited = await add_paid_credits(user_id, credits_to_add)
        if not credited:
            await db.ai_credit_purchases.update_one(
                {"id": purchase_id},
                {"$set": {"status": "failed", "updated_at": _now_iso()}},
            )
            raise HTTPException(500, detail="Failed to provision paid credits")

        now = _now_iso()
        await db.ai_credit_purchases.update_one(
            {"id": purchase_id},
            {"$set": {"status": "captured", "captured_at": now, "updated_at": now}},
        )

        return {
            "success": True,
            "purchase_id": purchase_id,
            "credits_added": credits_to_add,
            "message": f"Successfully added {credits_to_add} AI credits to your account!",
        }

    async def finalize_ad_credit_topup(
        self,
        db: Any,
        topup: dict[str, Any],
        capture_id: str,
        *,
        user: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Atomically finalize an Atzmai-confirmed ad credit top-up and increment balances."""
        from app.services.credit_manager import add_paid_credits, credits_for_amount_cents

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
        ai_config = user_record.get("ai_configuration") or {}
        await db.users.update_one(
            {"id": user_id},
            {
                "$inc": {"ai_configuration.current_credits": credits_purchased},
                "$set": {
                    "ai_configuration.credits_used_this_month": 0,
                    "ai_configuration.provider_mode": ai_config.get("provider_mode") or "standard",
                    "ai_configuration.selected_provider": ai_config.get("selected_provider") or "google_ai",
                    "ai_configuration.selected_model": ai_config.get("selected_model")
                    or settings.DEFAULT_STYLIST_MODEL,
                },
            },
        )

        if user_record.get("email"):
            self._schedule_email(
                trigger_success_email(
                    user_record=user_record,
                    amount_cents=amount_cents,
                    currency=currency,
                    credits_purchased=credits_purchased,
                    atzmai_payment_id=capture_id or topup_id,
                )
            )

        return await db.credit_topups.find_one({"id": topup_id}, {"_id": 0}) or topup

    async def activate_subscription(
        self,
        db: Any,
        topup: dict[str, Any],
        user_id: str,
    ) -> tuple[dict[str, Any], int]:
        """Activate a user's membership subscription from a confirmed Atzmai payment."""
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

    async def cancel_subscription(
        self,
        db: Any,
        user: dict[str, Any],
    ) -> dict[str, Any]:
        """Cancel external recurring billing (best-effort) and demote user to Free plan."""
        from app.services.billing_service import demote_user_to_free_plan

        sub_info = user.get("subscription") or {}
        sub_id = sub_info.get("atzmai_subscription_id")
        if sub_id:
            try:
                await self.gateway.cancel_subscription(sub_id)
            except Exception as exc:  # noqa: BLE001
                logger.warning("External subscription cancellation warning for %s: %s", sub_id, exc)

        return await demote_user_to_free_plan(db, user)

    async def finalize_marketplace_payment(
        self,
        db: Any,
        tx: dict[str, Any],
        listing_id: str,
        capture_id: str,
        *,
        provider: str = "atzmai",
    ) -> dict[str, Any]:
        """Atomically finalize a confirmed marketplace purchase and schedule seller payout."""
        now = _now_iso()
        update_fields: dict[str, Any] = {
            "status": "paid",
            "paid_at": now,
            "commission_recorded_via": provider,
            "atzmai.status": "COMPLETED",
            "atzmai.capture_id": capture_id,
            "atzmai.captured_at": now,
            "updated_at": now,
        }
        if provider == "paypal":
            update_fields["paypal.capture_id"] = capture_id
            update_fields["paypal.status"] = "COMPLETED"
            update_fields["paypal.captured_at"] = now

        claim = await db.transactions.update_one(
            {"id": tx["id"], "status": {"$in": ["pending", "capturing", "failed"]}},
            {"$set": update_fields},
        )
        if getattr(claim, "modified_count", 1) == 0:
            return await db.transactions.find_one({"id": tx["id"]}, {"_id": 0}) or tx

        resolved_listing_id = listing_id or tx.get("listing_id", "")
        if resolved_listing_id:
            await db.listings.update_one(
                {"id": resolved_listing_id},
                {"$set": {"status": "sold", "updated_at": now}},
            )

        # Schedule seller net payout via PayoutGateway (PayPal Payouts in prod).
        # If credentials are absent or payout fails, record PENDING_MANUAL without failing capture.
        seller = await db.users.find_one(
            {"id": tx["seller_id"]}, {"_id": 0, "paypal_receiver_email": 1}
        )
        seller_email = (seller or {}).get("paypal_receiver_email")
        seller_net = int((tx.get("financial") or {}).get("seller_net_cents") or 0)
        if seller_email and seller_net > 0:
            if self.payouts.can_payout():
                sender_batch_id = f"payout_{tx['id']}"[:30]
                try:
                    payout = await self.payouts.create_payout(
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
                except Exception as exc:  # noqa: BLE001
                    logger.warning("Payout failed for %s: %s", tx["id"], getattr(exc, "body", exc))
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

        # Best-effort celebration emails AFTER transaction is safely persisted as paid.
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
                            "title": 1,
                            "brand": 1,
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
                    seller=seller_full,
                    buyer=buyer_full or {},
                    item=item_doc,
                    gross_cents=gross,
                    seller_net_cents=net,
                    currency=currency,
                    is_rental=is_rental,
                )
            if buyer_full and buyer_full.get("email"):
                attachments = await es.fetch_invoice_and_receipt_attachments(gross)
                await es.sale_buyer(
                    to=buyer_full["email"],
                    buyer=buyer_full,
                    seller=seller_full or {},
                    item=item_doc,
                    gross_cents=gross,
                    currency=currency,
                    is_rental=is_rental,
                    attachments=attachments,
                )
        except Exception as exc:  # noqa: BLE001
            logger.warning("post-sale email dispatch failed for %s: %s", tx["id"], exc)

        return final

    async def finalize_campaign_submission(
        self,
        db: Any,
        campaign_id: str,
        order_id: str,
        payer_email: str = "",
    ) -> dict[str, Any]:
        """Atomically transition a paid campaign draft/rejected into pending_approval."""
        campaign = await db.experts_campaigns.find_one({"id": campaign_id})
        if not campaign:
            return {"status": "missing"}
        if campaign.get("status") not in ("draft", "rejected"):
            return {"status": campaign.get("status"), "already_submitted": True}

        now = _now_iso()
        capture_id = f"atz_cap_{order_id[:12]}"
        lock_res = await db.experts_campaigns.update_one(
            {
                "id": campaign_id,
                "status": {"$in": ["draft", "rejected"]},
                "$or": [
                    {"billing.atzmai_payment_id": order_id},
                    {"billing.paypal_order_id": order_id},
                ],
            },
            {
                "$set": {
                    "status": "pending_approval",
                    "submitted_at": now,
                    "rejection_reason": None,
                    "billing.atzmai_capture_id": capture_id,
                    "billing.payer_email": payer_email,
                    "billing.paid_at": now,
                    "billing.payment_status": "paid",
                    "updated_at": now,
                }
            },
        )
        if getattr(lock_res, "modified_count", 1) == 0:
            raise HTTPException(409, "Campaign was already submitted or modified concurrently")

        try:
            from app.services.email_service import campaign_submission_alert

            owner = await db.users.find_one({"id": campaign.get("expert_id")}, {"_id": 0}) or {}
            expert_name = owner.get("display_name") or payer_email or owner.get("email") or "Expert"
            expert_email = owner.get("email") or payer_email
            fee_cents = campaign.get("billing", {}).get("total_fee_cents", 0)
            updated_campaign = await db.experts_campaigns.find_one({"id": campaign_id}, {"_id": 0}) or {}
            updated_campaign.pop("_id", None)
            self._schedule_email(
                campaign_submission_alert(
                    campaign=updated_campaign,
                    expert_name=expert_name,
                    expert_email=expert_email,
                    fee_cents=fee_cents,
                )
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("campaign_submission_alert failed for %s: %s", campaign_id, exc)

        return {"status": "pending_approval", "submitted_at": now, "capture_id": capture_id}

    async def finalize_campaign_extension(
        self,
        db: Any,
        campaign_id: str,
        order_id: str,
        new_end_date: str | None = None,
    ) -> dict[str, Any]:
        """Atomically apply a confirmed campaign extension payment."""
        campaign = await db.experts_campaigns.find_one({"id": campaign_id})
        if not campaign:
            return {"ok": False, "reason": "missing"}
        pending = campaign.get("_pending_extension") or {}
        if pending.get("atzmai_payment_id") != order_id and pending.get("paypal_order_id") != order_id:
            return {"ok": True, "already_applied": True}

        extra_days = int(pending.get("extra_days") or 1)
        extra_fee = int(pending.get("extra_fee_cents") or 100)
        effective_end_date = pending.get("new_end_date") or new_end_date or campaign.get("end_date")
        capture_id = f"atz_cap_ext_{order_id[:12]}"
        now = _now_iso()

        extension_record = {
            "new_end_date": effective_end_date,
            "extra_days": extra_days,
            "extra_fee_cents": extra_fee,
            "atzmai_payment_id": order_id,
            "atzmai_capture_id": capture_id,
            "captured_at": now,
        }

        lock_res = await db.experts_campaigns.update_one(
            {
                "id": campaign_id,
                "$or": [
                    {"_pending_extension.atzmai_payment_id": order_id},
                    {"_pending_extension.paypal_order_id": order_id},
                ],
            },
            {
                "$set": {
                    "end_date": effective_end_date,
                    "_pending_extension": None,
                    "updated_at": now,
                },
                "$inc": {
                    "billing.total_days": extra_days,
                    "billing.total_fee_cents": extra_fee,
                },
                "$push": {"billing.extension_history": extension_record},
            },
        )
        if getattr(lock_res, "modified_count", 1) == 0:
            raise HTTPException(409, "Extension order already captured")

        return {
            "ok": True,
            "new_end_date": effective_end_date,
            "extra_days": extra_days,
            "capture_id": capture_id,
        }


# Default production singleton
default_checkout = PaymentCheckout()
