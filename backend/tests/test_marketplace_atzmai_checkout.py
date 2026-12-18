"""Unit tests for Atzmai Sachir marketplace checkout and 7% commission flow."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from app.api.v1 import atzmai as atzmai_api
from app.api.v1 import payments
from app.services import atzmai_client, paypal_client

BACKEND_DIR = Path(__file__).resolve().parent.parent


class _FakeInsertResult:
    def __init__(self, doc_id: str | None = None) -> None:
        self.inserted_id = doc_id


class _FakeUpdateResult:
    def __init__(self, modified_count: int) -> None:
        self.modified_count = modified_count


def _matches(doc: dict, query: dict) -> bool:
    for k, v in query.items():
        if k == "$or":
            if not any(_matches(doc, sub) for sub in v):
                return False
            continue
        # Handle dotted keys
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
        elif cur != v:
            return False
    return True


def _apply_set(doc: dict, updates: dict) -> None:
    for k, v in updates.items():
        parts = k.split(".")
        target = doc
        for part in parts[:-1]:
            if part not in target or not isinstance(target[part], dict):
                target[part] = {}
            target = target[part]
        target[parts[-1]] = v


class _FakeCollection:
    def __init__(self, docs: list[dict] | None = None) -> None:
        self.docs = list(docs or [])

    async def find_one(self, query: dict, proj: dict | None = None) -> dict | None:
        for d in self.docs:
            if _matches(d, query):
                return dict(d)
        return None

    async def insert_one(self, doc: dict) -> _FakeInsertResult:
        self.docs.append(doc)
        return _FakeInsertResult(doc.get("id"))

    async def update_one(self, query: dict, update: dict) -> _FakeUpdateResult:
        for d in self.docs:
            if _matches(d, query):
                if "$set" in update:
                    _apply_set(d, update["$set"])
                return _FakeUpdateResult(1)
        return _FakeUpdateResult(0)


class _FakeDB:
    def __init__(self) -> None:
        self.listings = _FakeCollection()
        self.atzmai_topups = _FakeCollection()
        self.transactions = _FakeCollection()
        self.users = _FakeCollection()
        self.closet_items = _FakeCollection()


def test_atzmai_base_url_defaults_to_co_il() -> None:
    env = dict(os.environ)
    env.pop("ATZMAI_BASE_URL", None)
    out = subprocess.check_output(
        [sys.executable, "-c", "from app.config import Settings; print(Settings.ATZMAI_BASE_URL)"],
        cwd=str(BACKEND_DIR),
        env=env,
        text=True,
    ).strip()
    assert out == "https://externalapi.atzmai.co.il/api"


@pytest.mark.asyncio
async def test_listing_buy_create_uses_atzmai_and_records_7pct_commission() -> None:
    fake_db = _FakeDB()
    fake_db.listings.docs.append(
        {
            "id": "listing-100",
            "seller_id": "seller-1",
            "status": "active",
            "title": "Silk Dress",
            "mode": "sell",
            "shipping_fee_cents": 1500,
            "financial_metadata": {"list_price_cents": 10000, "currency": "USD"},
        }
    )

    mock_gen = AsyncMock(
        return_value={
            "header": {"responseId": "r1"},
            "body": {
                "url": "https://icredit.rivhit.co.il/payment/Test.aspx?Token=abc",
                "atzmai_payment_id": "atz_pay_123456",
            },
        }
    )
    with (
        patch.object(payments, "get_db", return_value=fake_db),
        patch.object(atzmai_client, "generate_payment_link", new=mock_gen),
    ):
        res = await payments.listing_buy_create(
            "listing-100",
            user={"id": "buyer-1", "email": "buyer@example.com", "first_name": "Ada"},
        )

    assert res["provider"] == "atzmai"
    assert res["atzmai_payment_id"] == "atz_pay_123456"
    assert res["order_id"] == "atz_pay_123456"
    assert res["payment_url"].startswith("https://icredit.rivhit.co.il/")
    assert res["approve_url"] == res["payment_url"]
    assert res["amount_cents"] == 11500
    assert res["platform_fee_cents"] == 672
    assert res["seller_net_cents"] == 8930

    assert len(fake_db.atzmai_topups.docs) == 1
    topup = fake_db.atzmai_topups.docs[0]
    assert topup["webhook_token"]
    assert topup["platform_fee_cents"] == 672
    assert topup["seller_net_cents"] == 8930
    assert topup["payment_provider"] == "atzmai"
    assert mock_gen.await_args.kwargs["callback_url"].endswith(topup["webhook_token"])

    assert len(fake_db.transactions.docs) == 1
    tx = fake_db.transactions.docs[0]
    assert tx["payment_provider"] == "atzmai"
    assert tx["atzmai"]["payment_id"] == "atz_pay_123456"
    assert tx["atzmai"]["platform_fee_cents"] == 672


@pytest.mark.asyncio
async def test_listing_buy_create_returns_structured_502_on_atzmai_error() -> None:
    fake_db = _FakeDB()
    fake_db.listings.docs.append(
        {
            "id": "listing-err",
            "seller_id": "seller-1",
            "status": "active",
            "title": "Jacket",
            "mode": "sell",
            "shipping_fee_cents": 0,
            "financial_metadata": {"list_price_cents": 5000, "currency": "ILS"},
        }
    )

    err = atzmai_client.AtzmaiError(500, {"message": "Gateway maintenance"})
    with (
        patch.object(payments, "get_db", return_value=fake_db),
        patch.object(atzmai_client, "generate_payment_link", new=AsyncMock(side_effect=err)),
    ):
        with pytest.raises(HTTPException) as exc_info:
            await payments.listing_buy_create(
                "listing-err", user={"id": "buyer-1", "email": "buyer@example.com"}
            )

    assert exc_info.value.status_code == 502
    assert exc_info.value.detail["code"] == "atzmai_error"
    assert exc_info.value.detail["message"] == "Gateway maintenance"
    assert "atzmai_error" in exc_info.value.detail


@pytest.mark.asyncio
async def test_atzmai_webhook_validates_token_and_falls_back_to_manual_payout() -> None:
    fake_db = _FakeDB()
    fake_db.users.docs.append(
        {"id": "seller-1", "email": "seller@example.com", "paypal_receiver_email": "seller.pp@example.com"}
    )
    fake_db.users.docs.append({"id": "buyer-1", "email": "buyer@example.com"})
    fake_db.listings.docs.append({"id": "listing-1", "title": "Coat", "mode": "sell", "status": "active"})
    fake_db.atzmai_topups.docs.append(
        {
            "id": "tx_1",
            "atzmai_payment_id": "atz_wh_1",
            "webhook_token": "secret-tok-123",
            "payment_provider": "atzmai",
            "user_id": "buyer-1",
            "amount_cents": 10000,
            "currency": "USD",
            "type": "marketplace",
            "listing_id": "listing-1",
            "status": "pending",
        }
    )
    fake_db.transactions.docs.append(
        {
            "id": "tx_1",
            "listing_id": "listing-1",
            "buyer_id": "buyer-1",
            "seller_id": "seller-1",
            "currency": "USD",
            "payment_provider": "atzmai",
            "financial": {"gross_cents": 10000, "seller_net_cents": 8930, "platform_fee_cents": 672},
            "atzmai": {"payment_id": "atz_wh_1", "status": "PENDING"},
            "paypal": {"order_id": "atz_wh_1"},
            "status": "pending",
        }
    )

    class _FakeReq:
        headers = {}

    payload = atzmai_api.AtzmaiCallbackPayload(atzmai_payment_id="atz_wh_1", status="completed")
    with (
        patch.object(atzmai_api, "get_db", return_value=fake_db),
        patch.object(atzmai_client, "is_mock_mode", return_value=False),
        patch.object(paypal_client, "has_real_credentials", return_value=True),
        patch.object(
            paypal_client,
            "create_payout",
            new=AsyncMock(side_effect=paypal_client.PayPalError(401, "invalid_client")),
        ),
    ):
        with pytest.raises(HTTPException) as bad_tok:
            await atzmai_api.atzmai_webhook(payload, req=_FakeReq(), token="wrong-token")
        assert bad_tok.value.status_code == 403

        out = await atzmai_api.atzmai_webhook(payload, req=_FakeReq(), token="secret-tok-123")

    assert out["ok"] is True
    assert out["status"] == "captured"
    tx = fake_db.transactions.docs[0]
    assert tx["status"] == "paid"
    assert tx["commission_recorded_via"] == "atzmai"
    assert tx["paypal"]["payout_status"] == "PENDING_MANUAL"
    assert tx["payout_target_email"] == "seller.pp@example.com"
    assert tx["payout_amount_cents"] == 8930
    assert fake_db.listings.docs[0]["status"] == "sold"


@pytest.mark.asyncio
async def test_listing_buy_capture_fails_closed_until_atzmai_confirmed() -> None:
    fake_db = _FakeDB()
    fake_db.users.docs.append({"id": "seller-1", "email": "seller@example.com"})
    fake_db.listings.docs.append({"id": "listing-2", "title": "Boots", "mode": "sell", "status": "active"})
    fake_db.atzmai_topups.docs.append(
        {
            "id": "tx_2",
            "atzmai_payment_id": "atz_cap_test",
            "payment_provider": "atzmai",
            "user_id": "buyer-1",
            "amount_cents": 5000,
            "currency": "USD",
            "type": "marketplace",
            "listing_id": "listing-2",
            "status": "pending",
        }
    )
    fake_db.transactions.docs.append(
        {
            "id": "tx_2",
            "listing_id": "listing-2",
            "buyer_id": "buyer-1",
            "seller_id": "seller-1",
            "currency": "USD",
            "payment_provider": "atzmai",
            "financial": {"gross_cents": 5000, "seller_net_cents": 4465, "platform_fee_cents": 336},
            "atzmai": {"payment_id": "atz_cap_test", "status": "PENDING"},
            "paypal": {"order_id": "atz_cap_test"},
            "status": "pending",
        }
    )

    with (
        patch.object(payments, "get_db", return_value=fake_db),
        patch.object(atzmai_client, "is_mock_mode", return_value=False),
    ):
        with pytest.raises(HTTPException) as exc:
            await payments.listing_buy_capture("listing-2", "atz_cap_test", user={"id": "buyer-1"})
        assert exc.value.status_code == 402

        fake_db.atzmai_topups.docs[0]["status"] = "captured"
        res = await payments.listing_buy_capture("listing-2", "atz_cap_test", user={"id": "buyer-1"})

    assert res["ok"] is True
    assert res["transaction"]["status"] == "paid"
    assert res["transaction"]["commission_recorded_via"] == "atzmai"
