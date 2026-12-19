"""Unit tests verifying all DressApp platform billing routes through Atzmai Sachir
and invoice/receipt polling is guarded when Atzmai handles invoicing natively."""
from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

from app.api.v1 import ai_credits, atzmai as atzmai_api, campaigns, payments
from app.services import atzmai_client, email_service, paypal_client


def _matches(doc: dict, query: dict) -> bool:
    for k, v in query.items():
        if k == "$or":
            if not any(_matches(doc, sub) for sub in v):
                return False
            continue
        if k == "$ne":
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
    if "$set" in update:
        for k, v in update["$set"].items():
            parts = k.split(".")
            target = doc
            for p in parts[:-1]:
                if p not in target or not isinstance(target[p], dict):
                    target[p] = {}
                target = target[p]
            target[parts[-1]] = v
    if "$inc" in update:
        for k, v in update["$inc"].items():
            parts = k.split(".")
            target = doc
            for p in parts[:-1]:
                if p not in target or not isinstance(target[p], dict):
                    target[p] = {}
                target = target[p]
            target[parts[-1]] = int(target.get(parts[-1]) or 0) + int(v)
    if "$push" in update:
        for k, v in update["$push"].items():
            parts = k.split(".")
            target = doc
            for p in parts[:-1]:
                if p not in target or not isinstance(target[p], dict):
                    target[p] = {}
                target = target[p]
            lst = target.setdefault(parts[-1], [])
            lst.append(v)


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
            return type("Res", (), {"modified_count": 1, "upserted_id": new_doc.get("id")})()
        return type("Res", (), {"modified_count": 0})()


class _FakeDB:
    def __init__(self) -> None:
        self.atzmai_topups = _FakeCol()
        self.users = _FakeCol()
        self.ai_credit_purchases = _FakeCol()
        self.credit_topups = _FakeCol()
        self.user_credits = _FakeCol()
        self.experts_campaigns = _FakeCol()
        self.closet_items = _FakeCol()


@pytest.mark.asyncio
async def test_fetch_invoice_and_receipt_attachments_guarded_by_default() -> None:
    inv_mock = AsyncMock()
    rec_mock = AsyncMock()
    with (
        patch("app.config.settings.ATZMAI_FETCH_INVOICE_PDFS", False),
        patch.object(atzmai_client, "get_invoices", new=inv_mock),
        patch.object(atzmai_client, "get_receipts", new=rec_mock),
    ):
        result = await email_service.fetch_invoice_and_receipt_attachments(5000)

    assert result == []
    inv_mock.assert_not_awaited()
    rec_mock.assert_not_awaited()


def test_paypal_client_removed_dressapp_subscription_methods() -> None:
    assert not hasattr(paypal_client, "create_subscription")
    assert not hasattr(paypal_client, "get_subscription")
    assert not hasattr(paypal_client, "cancel_subscription")


@pytest.mark.asyncio
async def test_subscription_create_and_webhook_use_atzmai_recurring() -> None:
    fake_db = _FakeDB()
    fake_db.users.docs.append({"id": "u-sub", "email": "sub@dressapp.co", "credit_buckets": []})
    mock_rec = AsyncMock(
        return_value={
            "body": {
                "url": "https://live.payme.io/subscription/generate/SUB-TEST",
                "atzmai_payment_id": "atz_sub_1",
            }
        }
    )
    with (
        patch.object(payments, "get_db", return_value=fake_db),
        patch.object(atzmai_client, "generate_recurring_payment_link", new=mock_rec),
    ):
        res = await payments.create_subscription_order(
            payments.SubscribeIn(plan_type="monthly", tier="manager", return_url="https://dressapp.co/pricing?sub_status=success"),
            user={"id": "u-sub", "email": "sub@dressapp.co", "first_name": "Mia"},
        )

    assert res["provider"] == "atzmai"
    assert res["subscription_id"] == "atz_sub_1"
    assert res["approve_url"].startswith("https://live.payme.io/")
    topup = fake_db.atzmai_topups.docs[0]
    assert f"token={topup['id']}" in mock_rec.await_args.kwargs["redirect_url"]

    class _Req:
        headers = {}

    with (
        patch.object(atzmai_api, "get_db", return_value=fake_db),
        patch.object(atzmai_client, "is_mock_mode", return_value=False),
        patch("app.services.billing_service.restore_plan_demotion_items", new=AsyncMock(return_value=0)),
        patch("app.services.credit_manager.ensure_monthly_subscription_credits", new=AsyncMock(return_value=None)),
        patch("app.services.payment_checkout.trigger_success_email", new=AsyncMock(return_value=None)),
    ):
        wh_res = await atzmai_api.atzmai_webhook(
            atzmai_api.AtzmaiCallbackPayload(atzmai_payment_id="atz_sub_1", status="completed"),
            req=_Req(),
            token=topup["webhook_token"],
        )

    assert wh_res["ok"] is True
    assert fake_db.users.docs[0]["subscription"]["tier"] == "manager"
    assert fake_db.users.docs[0]["subscription"]["atzmai_subscription_id"] == "atz_sub_1"


@pytest.mark.asyncio
async def test_ai_credit_pack_create_and_webhook_use_atzmai() -> None:
    fake_db = _FakeDB()
    fake_db.users.docs.append({"id": "u-cred", "email": "cred@dressapp.co", "credit_buckets": []})
    mock_pay = AsyncMock(
        return_value={
            "body": {
                "url": "https://icredit.rivhit.co.il/payment/Pack.aspx",
                "atzmai_payment_id": "atz_pack_1",
            }
        }
    )
    with (
        patch.object(ai_credits, "get_db", return_value=fake_db),
        patch.object(atzmai_client, "generate_payment_link", new=mock_pay),
    ):
        res = await ai_credits.create_purchase(
            ai_credits.AiCreditPurchaseIn(pack="50", currency="USD", return_url="https://dressapp.co/pricing?credit_status=success"),
            user={"id": "u-cred", "email": "cred@dressapp.co"},
        )

    assert res["provider"] == "atzmai"
    assert res["order_id"] == "atz_pack_1"
    topup = fake_db.atzmai_topups.docs[0]
    assert topup["type"] == "ai_credits"

    class _Req:
        headers = {}

    add_paid = AsyncMock(return_value=True)
    with (
        patch.object(atzmai_api, "get_db", return_value=fake_db),
        patch.object(atzmai_client, "is_mock_mode", return_value=False),
        patch("app.services.credit_manager.add_paid_credits", new=add_paid),
        patch("app.services.payment_checkout.trigger_success_email", new=AsyncMock(return_value=None)),
    ):
        wh_res = await atzmai_api.atzmai_webhook(
            atzmai_api.AtzmaiCallbackPayload(atzmai_payment_id="atz_pack_1", status="completed"),
            req=_Req(),
            token=topup["webhook_token"],
        )

    assert wh_res["ok"] is True
    assert fake_db.ai_credit_purchases.docs[0]["status"] == "captured"
    add_paid.assert_awaited_once_with("u-cred", 50)


@pytest.mark.asyncio
async def test_ad_credit_topup_create_and_webhook_use_atzmai() -> None:
    fake_db = _FakeDB()
    fake_db.users.docs.append({"id": "u-ads", "email": "ads@dressapp.co", "credit_buckets": []})
    mock_pay = AsyncMock(
        return_value={
            "body": {
                "url": "https://icredit.rivhit.co.il/payment/Ads.aspx",
                "atzmai_payment_id": "atz_ads_1",
            }
        }
    )
    with (
        patch.object(payments, "get_db", return_value=fake_db),
        patch.object(atzmai_client, "generate_payment_link", new=mock_pay),
    ):
        res = await payments.create_topup(
            payments.TopupIn(pack="10", currency="USD"),
            user={"id": "u-ads", "email": "ads@dressapp.co"},
        )

    assert res["provider"] == "atzmai"
    assert res["order_id"] == "atz_ads_1"
    topup = fake_db.atzmai_topups.docs[0]
    assert topup["type"] == "ad_topup"

    class _Req:
        headers = {}

    with (
        patch.object(atzmai_api, "get_db", return_value=fake_db),
        patch.object(atzmai_client, "is_mock_mode", return_value=False),
        patch("app.services.credit_manager.add_paid_credits", new=AsyncMock(return_value=True)),
        patch("app.services.email_service.send_thank_you_payment", new=AsyncMock(return_value=None)),
    ):
        wh_res = await atzmai_api.atzmai_webhook(
            atzmai_api.AtzmaiCallbackPayload(atzmai_payment_id="atz_ads_1", status="completed"),
            req=_Req(),
            token=topup["webhook_token"],
        )

    assert wh_res["ok"] is True
    assert fake_db.credit_topups.docs[0]["status"] == "captured"
    assert "paypal_order_id" not in fake_db.credit_topups.docs[0]
    assert fake_db.user_credits.docs[0]["balance_cents"] == 1000


@pytest.mark.asyncio
async def test_campaign_submit_and_extend_use_atzmai() -> None:
    fake_db = _FakeDB()
    fake_db.users.docs.append({"id": "exp-1", "email": "exp@dressapp.co"})
    fake_db.experts_campaigns.docs.append(
        {
            "id": "camp-1",
            "expert_id": "exp-1",
            "status": "draft",
            "start_date": "2026-12-20",
            "end_date": "2026-12-25",
            "billing": {},
        }
    )
    mock_pay = AsyncMock(
        side_effect=[
            {"body": {"url": "https://icredit.rivhit.co.il/sub", "atzmai_payment_id": "atz_camp_sub"}},
            {"body": {"url": "https://icredit.rivhit.co.il/ext", "atzmai_payment_id": "atz_camp_ext"}},
        ]
    )
    with (
        patch.object(campaigns, "get_db", return_value=fake_db),
        patch.object(atzmai_client, "generate_payment_link", new=mock_pay),
    ):
        sub_res = await campaigns.submit_campaign("camp-1", user={"id": "exp-1", "email": "exp@dressapp.co"})
        assert sub_res["provider"] == "atzmai"
        assert sub_res["order_id"] == "atz_camp_sub"

        fake_db.experts_campaigns.docs[0]["status"] = "active"
        ext_res = await campaigns.extend_campaign(
            "camp-1",
            campaigns.ExtendIn(new_end_date="2026-12-28"),
            user={"id": "exp-1", "email": "exp@dressapp.co"},
        )
        assert ext_res["provider"] == "atzmai"
        assert ext_res["order_id"] == "atz_camp_ext"
