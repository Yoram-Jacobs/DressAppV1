"""Interface-level tests for PaymentCheckout, gateway/payout adapters,
/api/v1/subscriptions routes, FX caching, and prepaid campaign summaries."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api.v1 import payments
from app.services import atzmai_client, fees
from app.services.auth import get_current_user
from app.services.campaign_service import bill_ended_campaign
from app.services.payment_checkout import (
    InMemoryGatewayAdapter,
    InMemoryPayoutAdapter,
    PaymentCheckout,
)
from server import app


def _matches(doc: dict, query: dict) -> bool:
    for k, v in query.items():
        if k == "$or":
            if not any(_matches(doc, sub) for sub in v):
                return False
            continue
        cur = doc
        for part in k.split("."):
            if isinstance(cur, dict) and part in cur:
                cur = cur[part]
            else:
                cur = None
                break
        if isinstance(v, dict):
            if "$in" in v and cur not in v["$in"]:
                return False
            if "$nin" in v and cur in v["$nin"]:
                return False
            if "$ne" in v and cur == v["$ne"]:
                return False
        elif cur != v:
            return False
    return True


def _apply_update(doc: dict, update: dict) -> None:
    for op in ("$set", "$inc", "$push"):
        if op not in update:
            continue
        for k, v in update[op].items():
            parts = k.split(".")
            target = doc
            for p in parts[:-1]:
                if p not in target or not isinstance(target[p], dict):
                    target[p] = {}
                target = target[p]
            if op == "$set":
                target[parts[-1]] = v
            elif op == "$inc":
                target[parts[-1]] = int(target.get(parts[-1]) or 0) + int(v)
            elif op == "$push":
                target.setdefault(parts[-1], []).append(v)


class _FakeCol:
    def __init__(self, docs: list[dict] | None = None) -> None:
        self.docs = list(docs or [])

    async def find_one(self, query: dict, proj: dict | None = None) -> dict | None:
        for d in self.docs:
            if _matches(d, query):
                return dict(d)
        return None

    async def insert_one(self, doc: dict):
        self.docs.append(doc)
        return type("Res", (), {"inserted_id": doc.get("id")})()

    async def update_one(self, query: dict, update: dict, upsert: bool = False):
        for d in self.docs:
            if _matches(d, query):
                _apply_update(d, update)
                return type("Res", (), {"modified_count": 1})()
        if upsert:
            new_doc = {k: v for k, v in query.items() if not isinstance(v, dict)}
            if "$setOnInsert" in update:
                new_doc.update(update["$setOnInsert"])
            _apply_update(new_doc, update)
            self.docs.append(new_doc)
            return type("Res", (), {"modified_count": 1})()
        return type("Res", (), {"modified_count": 0})()


class _FakeDB:
    def __init__(self) -> None:
        self.atzmai_topups = _FakeCol()
        self.users = _FakeCol()
        self.ai_credit_purchases = _FakeCol()
        self.credit_topups = _FakeCol()
        self.user_credits = _FakeCol()
        self.experts_campaigns = _FakeCol()
        self.transactions = _FakeCol()
        self.listings = _FakeCol()
        self.closet_items = _FakeCol()


@pytest.mark.asyncio
async def test_initiate_session_uses_user_locale_and_omits_paypal_order_id() -> None:
    db = _FakeDB()
    gw = InMemoryGatewayAdapter(mock_mode=False)
    checkout = PaymentCheckout(gateway=gw, payouts=InMemoryPayoutAdapter())

    en_session = await checkout.initiate_session(
        db,
        "ad_topup",
        user={"id": "u-en", "email": "en@dressapp.co", "preferred_language": "en"},
        amount_cents=2500,
        currency="USD",
        record_id="topup_en",
        redirect_url="https://dressapp.co/ads?topup_status=success",
        items=[{"amount": 25.0, "description": "Ad Credits"}],
    )
    he_session = await checkout.initiate_session(
        db,
        "subscription",
        user={"id": "u-he", "email": "he@dressapp.co", "locale": "he-IL"},
        amount_cents=1000,
        currency="USD",
        record_id="sub_he",
        redirect_url="https://dressapp.co/pricing?sub_status=success",
        recurring={
            "description": "Manager Plan",
            "recurring_period": 3,
            "payments_count": 999,
            "start_date": "19/12/2026",
        },
    )

    assert gw.one_time_calls[0]["language"] == "en"
    assert gw.recurring_calls[0]["language"] == "he"
    assert en_session.payment_id.startswith("atz_pay_")
    assert he_session.payment_id.startswith("atz_sub_")
    for doc in db.atzmai_topups.docs:
        assert "paypal_order_id" not in doc
        assert doc["payment_provider"] == "atzmai"
        assert doc["atzmai_payment_id"]


@pytest.mark.asyncio
async def test_webhook_auth_dedup_and_retired_topup_noop() -> None:
    db = _FakeDB()
    gw = InMemoryGatewayAdapter(mock_mode=False)
    checkout = PaymentCheckout(gateway=gw, payouts=InMemoryPayoutAdapter())

    session = await checkout.initiate_session(
        db,
        "topup",
        user={"id": "u-1", "email": "u1@dressapp.co"},
        amount_cents=1000,
        currency="USD",
        record_id="legacy_1",
        redirect_url="https://dressapp.co/pricing",
        items=[{"amount": 10.0, "description": "Legacy"}],
    )

    # Missing token rejected
    with pytest.raises(HTTPException) as exc_missing:
        await checkout.process_atzmai_webhook(
            db, {"atzmai_payment_id": session.payment_id, "status": "completed"}, incoming_token=None
        )
    assert exc_missing.value.status_code == 403

    # Wrong token rejected
    with pytest.raises(HTTPException) as exc_bad:
        await checkout.process_atzmai_webhook(
            db, {"atzmai_payment_id": session.payment_id, "status": "completed"}, incoming_token="wrong"
        )
    assert exc_bad.value.status_code == 403

    # Valid session token retires legacy topup cleanly
    res = await checkout.process_atzmai_webhook(
        db,
        {"atzmai_payment_id": session.payment_id, "status": "completed"},
        incoming_token=session.webhook_token,
    )
    assert res == {"ok": True, "status": "captured", "retired": True}

    # Replay skipped idempotently
    dup = await checkout.process_atzmai_webhook(
        db,
        {"atzmai_payment_id": session.payment_id, "status": "completed"},
        incoming_token=session.webhook_token,
    )
    assert dup == {"ok": True, "duplicate": True}


@pytest.mark.asyncio
async def test_confirm_session_capture_guards_mock_tokens_and_unconfirmed() -> None:
    db = _FakeDB()
    gw = InMemoryGatewayAdapter(mock_mode=False)
    checkout = PaymentCheckout(gateway=gw, payouts=InMemoryPayoutAdapter())

    with patch("app.config.settings.allow_mock_payments", return_value=False):
        with pytest.raises(HTTPException) as exc_mock:
            await checkout.confirm_session_capture(db, lookup_id="mock_atz_123", user_id="u-1")
        assert exc_mock.value.status_code == 403

    session = await checkout.initiate_session(
        db,
        "ai_credits",
        user={"id": "u-1", "email": "u1@dressapp.co"},
        amount_cents=300,
        currency="USD",
        record_id="ai_1",
        redirect_url="https://dressapp.co/pricing",
        items=[{"amount": 3.0, "description": "Pack"}],
    )
    with pytest.raises(HTTPException) as exc_unconf:
        await checkout.confirm_session_capture(db, lookup_id=session.payment_id, user_id="u-1")
    assert exc_unconf.value.status_code == 402


@pytest.mark.asyncio
async def test_marketplace_payout_adapter_states() -> None:
    db = _FakeDB()
    db.listings.docs.append({"id": "lst-1", "status": "active", "mode": "sell", "title": "Coat"})
    breakdown = fees.compute_fees(10000)

    # 1. Successful payout -> PENDING
    db.users.docs.append({"id": "seller-ok", "email": "s@dressapp.co", "paypal_receiver_email": "s@paypal.me"})
    db.transactions.docs.append(
        {
            "id": "tx-ok",
            "listing_id": "lst-1",
            "buyer_id": "buyer-1",
            "seller_id": "seller-ok",
            "currency": "USD",
            "financial": breakdown.to_dict(),
            "status": "pending",
        }
    )
    payouts_ok = InMemoryPayoutAdapter(enabled=True)
    co_ok = PaymentCheckout(gateway=InMemoryGatewayAdapter(), payouts=payouts_ok)
    with patch("app.services.email_service.sale_seller", new=AsyncMock()), \
         patch("app.services.email_service.sale_buyer", new=AsyncMock()):
        final_ok = await co_ok.finalize_marketplace_payment(db, db.transactions.docs[0], "lst-1", "cap_1")
    assert final_ok["paypal"]["payout_status"] == "PENDING"
    assert len(payouts_ok.calls) == 1
    assert payouts_ok.calls[0]["amount_cents"] == breakdown.seller_net_cents

    # 2. Payout error -> PENDING_MANUAL (never rolls back capture)
    db.transactions.docs.append(
        {
            "id": "tx-fail",
            "listing_id": "lst-1",
            "buyer_id": "buyer-1",
            "seller_id": "seller-ok",
            "currency": "USD",
            "financial": breakdown.to_dict(),
            "status": "pending",
        }
    )
    payouts_fail = InMemoryPayoutAdapter(enabled=True, fail_with=RuntimeError("boom"))
    co_fail = PaymentCheckout(gateway=InMemoryGatewayAdapter(), payouts=payouts_fail)
    with patch("app.services.email_service.sale_seller", new=AsyncMock()), \
         patch("app.services.email_service.sale_buyer", new=AsyncMock()):
        final_fail = await co_fail.finalize_marketplace_payment(db, db.transactions.docs[1], "lst-1", "cap_2")
    assert final_fail["status"] == "paid"
    assert final_fail["paypal"]["payout_status"] == "PENDING_MANUAL"

    # 3. Missing seller PayPal email -> AWAITING_SELLER_EMAIL
    db.users.docs.append({"id": "seller-no-pp", "email": "nopp@dressapp.co"})
    db.transactions.docs.append(
        {
            "id": "tx-nopp",
            "listing_id": "lst-1",
            "buyer_id": "buyer-1",
            "seller_id": "seller-no-pp",
            "currency": "USD",
            "financial": breakdown.to_dict(),
            "status": "pending",
        }
    )
    final_nopp = await co_ok.finalize_marketplace_payment(db, db.transactions.docs[2], "lst-1", "cap_3")
    assert final_nopp["paypal"]["payout_status"] == "AWAITING_SELLER_EMAIL"


@pytest.mark.asyncio
async def test_ad_topup_accepts_25_dollar_pack_and_uses_dollar_cents() -> None:
    db = _FakeDB()
    gw = InMemoryGatewayAdapter(mock_mode=True)
    co = PaymentCheckout(gateway=gw, payouts=InMemoryPayoutAdapter())
    with patch.object(payments, "get_db", return_value=db), \
         patch.object(payments, "default_checkout", co):
        res = await payments.create_topup(
            payments.TopupIn(pack="25", currency="USD"),
            user={"id": "u-ads", "email": "ads@dressapp.co", "preferred_language": "en"},
        )
    assert res["amount_cents"] == 2500
    assert "paypal_order_id" not in db.credit_topups.docs[0]
    assert db.credit_topups.docs[0]["atzmai_payment_id"] == res["atzmai_payment_id"]


def test_subscriptions_routes_replace_legacy_paypal_subscribe() -> None:
    tc = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: {"id": "u-sub", "email": "sub@dressapp.co"}
    db = _FakeDB()
    gw = InMemoryGatewayAdapter(mock_mode=True)
    co = PaymentCheckout(gateway=gw, payouts=InMemoryPayoutAdapter())
    try:
        with patch.object(payments, "get_db", return_value=db), \
             patch.object(payments, "default_checkout", co):
            legacy = tc.post("/api/v1/paypal/subscribe", json={"plan_type": "monthly", "tier": "manager"})
            assert legacy.status_code == 404

            created = tc.post("/api/v1/subscriptions", json={"plan_type": "monthly", "tier": "manager"})
            assert created.status_code == 200
            data = created.json()
            assert data["provider"] == "atzmai"
            assert data["subscription_id"].startswith("mock_atz_rec_")
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_fx_ttl_cache_and_non_usd_conversion() -> None:
    atzmai_client.clear_fx_cache()
    mock_resp = type("Resp", (), {"status_code": 200, "json": lambda self: {"rates": {"ILS": 4.25}}})()
    mock_get = AsyncMock(return_value=mock_resp)

    class _FakeHttp:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url, timeout=5.0):
            return await mock_get(url, timeout=timeout)

    with patch("app.services.atzmai_client.httpx.AsyncClient", return_value=_FakeHttp()), \
         patch.object(atzmai_client, "is_mock_mode", return_value=True):
        r1 = await atzmai_client.get_currency_to_ils_rate("EUR")
        r2 = await atzmai_client.get_currency_to_ils_rate("EUR")
        assert r1 == 4.25 and r2 == 4.25
        assert mock_get.await_count == 1

        # Recurring & Bit links convert EUR -> ILS using cached rate
        rec = await atzmai_client.generate_recurring_payment_link(
            amount=10.0,
            description="Plan",
            email="e@dressapp.co",
            phone="0500000000",
            customer_name="Eli",
            recurring_period=3,
            payments_count=12,
            start_date="19/12/2026",
            language="en",
            currency="EUR",
        )
        bit = await atzmai_client.generate_bit_payment_link(
            amount=10.0,
            description="Bit",
            customer_name="Eli",
            phone="0500000000",
            email="e@dressapp.co",
            currency="EUR",
        )
        assert "amount=42.50" in rec["body"]["url"]
        assert "amount=42.50" in bit["body"]["url"]
        assert mock_get.await_count == 1
    atzmai_client.clear_fx_cache()


@pytest.mark.asyncio
async def test_bill_ended_campaign_reuses_prepaid_fee_without_fake_capture() -> None:
    db = _FakeDB()
    db.users.docs.append({"id": "exp-1", "email": "exp@dressapp.co"})
    campaign = {
        "id": "camp-prepaid",
        "expert_id": "exp-1",
        "activated_at": (datetime.now(timezone.utc) - timedelta(days=3)).isoformat(),
        "billing": {"total_fee_cents": 700, "atzmai_payment_id": "atz_real_99", "total_paused_days": 0},
    }
    db.experts_campaigns.docs.append(campaign)
    send_mock = AsyncMock()
    with patch("app.services.email_service.fetch_invoice_and_receipt_attachments", new=AsyncMock(return_value=[])), \
         patch("app.services.email_service.send_campaign_billing_invoice", new=send_mock):
        await bill_ended_campaign(campaign, db)

    assert len(db.atzmai_topups.docs) == 0
    assert send_mock.await_args.kwargs["amount_cents"] == 700
    assert send_mock.await_args.kwargs["transaction_id"] == "atz_real_99"
