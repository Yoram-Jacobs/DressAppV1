import pytest
from unittest.mock import AsyncMock, patch
from fastapi.testclient import TestClient

from app.services import atzmai_client
from app.services.auth import get_current_user
from server import app

client = TestClient(app)

@pytest.fixture(autouse=True)
def mock_is_mock_mode():
    with patch("app.services.atzmai_client.is_mock_mode", return_value=True):
        yield

@pytest.mark.anyio
async def test_atzmai_client_mock_methods():
    # Verify that mock mode generates correctly structured responses
    res = await atzmai_client.generate_payment_link(
        items=[{"amount": 10.0, "description": "Test"}],
        customer_name="Test User",
        email="test@user.com",
    )
    assert res["body"]["atzmai_payment_id"].startswith("mock_atz_")
    assert "url" in res["body"]

    res_rec = await atzmai_client.generate_recurring_payment_link(
        amount=10.0,
        description="Recur test",
        email="test@user.com",
        phone="0500000000",
        customer_name="Test User",
        recurring_period=3,
        payments_count=12,
        start_date="01/01/2027",
    )
    assert res_rec["body"]["atzmai_payment_id"].startswith("mock_atz_rec_")

    res_bit = await atzmai_client.generate_bit_payment_link(
        amount=10.0,
        description="Bit test",
        customer_name="Test User",
        phone="0500000000",
        email="test@user.com",
    )
    assert res_bit["body"]["atzmai_payment_id"].startswith("mock_atz_bit_")

    res_cancel = await atzmai_client.cancel_subscription("some_id")
    assert res_cancel["body"]["result"] == 0


@pytest.mark.anyio
async def test_create_topup_endpoint():
    # Test POST /api/v1/atzmai/topup
    mock_user = {"id": "test_user_id", "email": "test@user.com", "first_name": "Test"}
    app.dependency_overrides[get_current_user] = lambda: mock_user

    mock_db = AsyncMock()
    mock_db.atzmai_topups = AsyncMock()
    mock_db.atzmai_topups.insert_one = AsyncMock()

    try:
        with patch("app.api.v1.atzmai.get_db", return_value=mock_db):
            response = client.post(
                "/api/v1/atzmai/topup",
                json={
                    "pack": "10",
                    "method": "regular"
                }
            )
            assert response.status_code == 400
            data = response.json()
            assert "detail" in data
    finally:
        app.dependency_overrides.clear()


@pytest.mark.anyio
async def test_get_topup_status_endpoint():
    # Test GET /api/v1/atzmai/topup/{atzmai_payment_id}
    mock_user = {"id": "test_user_id", "email": "test@user.com"}
    app.dependency_overrides[get_current_user] = lambda: mock_user

    mock_db = AsyncMock()
    mock_db.atzmai_topups.find_one = AsyncMock(return_value={
        "id": "atz_123",
        "atzmai_payment_id": "payment_123",
        "user_id": "test_user_id",
        "status": "pending",
        "amount_cents": 1000
    })

    try:
        with patch("app.api.v1.atzmai.get_db", return_value=mock_db):
            response = client.get("/api/v1/atzmai/topup/payment_123")
            assert response.status_code == 200
            data = response.json()
            assert data["atzmai_payment_id"] == "payment_123"
            assert data["status"] == "pending"
    finally:
        app.dependency_overrides.clear()


@pytest.mark.anyio
async def test_webhook_endpoint_retires_legacy_topup():
    # Test POST /api/v1/atzmai/webhook skips legacy crediting for retired topup type
    mock_db = AsyncMock()
    mock_db.atzmai_topups.find_one = AsyncMock(return_value={
        "id": "atz_123",
        "atzmai_payment_id": "payment_123",
        "user_id": "test_user_id",
        "status": "pending",
        "amount_cents": 1000,
        "currency": "ILS",
        "type": "topup",
    })
    mock_db.atzmai_topups.update_one = AsyncMock(return_value=type("R", (), {"modified_count": 1})())
    mock_db.user_credits.update_one = AsyncMock()
    mock_db.users.update_one = AsyncMock()

    with patch("app.api.v1.atzmai.get_db", return_value=mock_db):
        response = client.post(
            "/api/v1/atzmai/webhook",
            json={
                "atzmai_payment_id": "payment_123",
                "status": "completed",
                "transaction_amount": "10.0"
            }
        )
        assert response.status_code == 200
        data = response.json()
        assert data["ok"] is True
        assert data["status"] == "captured"
        assert data["retired"] is True

        # Status transitioned atomically, no legacy credits or ad-wallet balances minted
        mock_db.atzmai_topups.update_one.assert_called_once()
        mock_db.user_credits.update_one.assert_not_called()
        mock_db.users.update_one.assert_not_called()


@pytest.mark.anyio
async def test_webhook_subscription_provisions_credits_and_restores_items():
    mock_db = AsyncMock()
    mock_db.atzmai_topups.find_one = AsyncMock(return_value={
        "id": "atz_sub_1",
        "atzmai_payment_id": "sub_pay_1",
        "user_id": "u_sub_1",
        "status": "pending",
        "amount_cents": 1000,
        "currency": "USD",
        "type": "subscription",
        "tier": "manager",
        "plan_type": "monthly",
    })
    mock_db.atzmai_topups.update_one = AsyncMock(return_value=type("R", (), {"modified_count": 1})())
    mock_user = {"id": "u_sub_1", "email": "sub@user.com"}
    mock_db.users.find_one = AsyncMock(return_value=mock_user)
    mock_db.users.update_one = AsyncMock()

    with patch("app.api.v1.atzmai.get_db", return_value=mock_db), \
         patch("app.services.billing_service.restore_plan_demotion_items", new_callable=AsyncMock) as mock_restore, \
         patch("app.services.credit_manager.ensure_monthly_subscription_credits", new_callable=AsyncMock) as mock_credits, \
         patch("app.api.v1.atzmai.trigger_success_email", new_callable=AsyncMock):
        response = client.post(
            "/api/v1/atzmai/webhook",
            json={"atzmai_payment_id": "sub_pay_1", "status": "completed"},
        )
        assert response.status_code == 200
        data = response.json()
        assert data == {"ok": True, "status": "captured"}
        sub_set = mock_db.users.update_one.call_args[0][1]["$set"]["subscription"]
        assert sub_set["last_credit_cycle_start"] is not None
        mock_restore.assert_awaited_once_with(mock_db, "u_sub_1")
        mock_credits.assert_awaited_once()


@pytest.mark.anyio
async def test_atzmai_client_invoices_receipts():
    # Verify mock responses for invoicing and receipting endpoints
    inv = await atzmai_client.get_invoices(123, size=2)
    assert "list" in inv["body"]
    assert len(inv["body"]["list"]) > 0
    assert inv["body"]["list"][0]["number"] == 100001
    
    inv_pdf = await atzmai_client.get_invoice_pdf(123, 100001)
    assert inv_pdf["body"]["url"] == "https://example.com/mock-invoice.pdf"

    rec = await atzmai_client.get_receipts(123, size=2)
    assert "list" in rec["body"]
    assert len(rec["body"]["list"]) > 0
    assert rec["body"]["list"][0]["number"] == 200001

    rec_pdf = await atzmai_client.get_receipt_pdf(123, 200001)
    assert rec_pdf["body"]["url"] == "https://example.com/mock-receipt.pdf"


@pytest.mark.anyio
async def test_fetch_invoice_and_receipt_attachments():
    from app.services.email_service import fetch_invoice_and_receipt_attachments
    # Test fetch_invoice_and_receipt_attachments under mock conditions (amount: $10.00 / 1000 cents)
    attachments = await fetch_invoice_and_receipt_attachments(1000)
    assert len(attachments) == 2
    assert attachments[0]["filename"] == "invoice_100001.pdf"
    assert attachments[0]["path"] == "https://example.com/mock-invoice.pdf"
    assert attachments[1]["filename"] == "receipt_200001.pdf"
    assert attachments[1]["path"] == "https://example.com/mock-receipt.pdf"
