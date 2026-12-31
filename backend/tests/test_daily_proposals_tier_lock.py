import pytest
from datetime import datetime, timezone, timedelta
from unittest.mock import AsyncMock, patch, MagicMock
from fastapi import HTTPException
from app.api.v1.daily_proposals import (
    check_scheduler_access,
    get_daily_proposal,
    generate_daily_proposal,
    act_on_daily_proposal,
    _generate_and_save_daily_proposal,
    ProposalGenerateIn,
    ProposalActionIn,
)


def test_free_user_allowed():
    """Free users are now permitted to access daily proposals."""
    free_user = {
        "id": "u_free",
        "email": "free@example.com",
        "subscription": {
            "is_active": False,
            "plan_type": "free",
            "tier": "free",
        },
    }
    # Must not raise
    check_scheduler_access(free_user)


def test_free_user_with_no_subscription_object():
    """Users without an explicit subscription dict are treated as valid free users."""
    user = {"id": "u_none", "email": "none@example.com"}
    check_scheduler_access(user)


def test_unauthenticated_user_rejected():
    """Unauthenticated calls (empty dict or missing id) raise 401."""
    with pytest.raises(HTTPException) as exc_info:
        check_scheduler_access({})
    assert exc_info.value.status_code == 401

    with pytest.raises(HTTPException) as exc_info:
        check_scheduler_access({"email": "no_id@example.com"})
    assert exc_info.value.status_code == 401


def test_active_manager_allowed():
    user = {
        "id": "u_mgr",
        "subscription": {
            "is_active": True,
            "plan_type": "monthly",
            "tier": "manager",
        },
    }
    check_scheduler_access(user)


def test_active_pro_allowed():
    user = {
        "id": "u_pro",
        "subscription": {
            "is_active": True,
            "plan_type": "pro",
            "tier": "pro",
        },
    }
    check_scheduler_access(user)


def test_active_professional_allowed():
    user = {
        "id": "u_prof",
        "subscription": {
            "is_active": True,
            "plan_type": "professional",
            "tier": "professional",
        },
    }
    check_scheduler_access(user)


@pytest.mark.anyio
async def test_generate_daily_proposal_consumes_one_credit():
    """Generating a new daily outfit proposal deducts 1 AI credit."""
    user = {"id": "u_free_1", "email": "free1@example.com"}
    target_date = "2026-11-12"

    mock_db = MagicMock()
    # No existing proposal
    mock_db.daily_proposals.find_one = AsyncMock(return_value=None)
    mock_db.daily_proposals.update_many = AsyncMock()
    mock_db.daily_proposals.insert_one = AsyncMock()

    # Empty cursor for past proposals
    class AsyncIter:
        def __init__(self, items):
            self.items = items
        def sort(self, *args, **kwargs):
            return self
        def allow_disk_use(self, *args, **kwargs):
            return self
        def skip(self, *args, **kwargs):
            return self
        def limit(self, *args, **kwargs):
            return self
        def __aiter__(self):
            self._iter = iter(self.items)
            return self
        async def __anext__(self):
            try:
                return next(self._iter)
            except StopIteration:
                raise StopAsyncIteration

    mock_db.daily_proposals.find = MagicMock(return_value=AsyncIter([]))
    mock_db.closet_items.find = MagicMock(
        return_value=AsyncIter([
            {"id": "c_top_1", "category": "top", "title": "White Tee", "color": "white"},
            {"id": "c_bot_1", "category": "bottom", "title": "Blue Jeans", "color": "navy"},
        ])
    )

    with patch("app.api.v1.daily_proposals.get_db", return_value=mock_db), \
         patch("app.services.styling_context.get_db", return_value=mock_db), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock) as mock_deduct, \
         patch("app.services.stylist_scheduler_brain.get_recent_wardrobe_history", new_callable=AsyncMock, return_value=({}, [])), \
         patch("app.api.v1.daily_proposals.generate_scheduled_proposals", new_callable=AsyncMock, return_value={"outfit_recommendations": []}):

        mock_deduct.return_value = True

        res = await _generate_and_save_daily_proposal(user, target_date, force=True)
        assert mock_deduct.called
        assert mock_deduct.call_args[1]["cost"] == 1
        assert mock_deduct.call_args[1]["operation"] == "daily_proposal"
        assert len(res["items"]) == 2


@pytest.mark.anyio
async def test_generate_daily_proposal_skips_deduction_when_closet_empty():
    """Empty/insufficient closet (<2 items) must raise 400 BEFORE deducting credits."""
    user = {"id": "u_empty_closet", "email": "empty@example.com"}
    target_date = "2026-11-12"

    class AsyncIter:
        def __init__(self, items):
            self.items = items
        def sort(self, *args, **kwargs):
            return self
        def allow_disk_use(self, *args, **kwargs):
            return self
        def skip(self, *args, **kwargs):
            return self
        def limit(self, *args, **kwargs):
            return self
        def __aiter__(self):
            self._iter = iter(self.items)
            return self
        async def __anext__(self):
            try:
                return next(self._iter)
            except StopIteration:
                raise StopAsyncIteration

    mock_db = MagicMock()
    mock_db.daily_proposals.find_one = AsyncMock(return_value=None)
    mock_db.daily_proposals.insert_one = AsyncMock()
    mock_db.closet_items.find = MagicMock(return_value=AsyncIter([]))

    with patch("app.api.v1.daily_proposals.get_db", return_value=mock_db), \
         patch("app.services.styling_context.get_db", return_value=mock_db), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock) as mock_deduct:

        with pytest.raises(HTTPException) as exc_info:
            await _generate_and_save_daily_proposal(user, target_date, force=True)
        assert exc_info.value.status_code == 400
        assert "closet_empty" in exc_info.value.detail
        assert not mock_deduct.called
        assert not mock_db.daily_proposals.insert_one.called


@pytest.mark.anyio
async def test_generate_daily_proposal_fails_when_credits_exhausted():
    """If user has 0 AI credits, generation raises 402 with insufficient credits detail."""
    user = {"id": "u_free_broke", "email": "broke@example.com"}
    target_date = "2026-11-12"

    class AsyncIter:
        def __init__(self, items):
            self.items = items
        def sort(self, *args, **kwargs):
            return self
        def allow_disk_use(self, *args, **kwargs):
            return self
        def skip(self, *args, **kwargs):
            return self
        def limit(self, *args, **kwargs):
            return self
        def __aiter__(self):
            self._iter = iter(self.items)
            return self
        async def __anext__(self):
            try:
                return next(self._iter)
            except StopIteration:
                raise StopAsyncIteration

    mock_db = MagicMock()
    mock_db.daily_proposals.find_one = AsyncMock(return_value=None)
    mock_db.closet_items.find = MagicMock(
        return_value=AsyncIter([
            {"id": "c_1", "category": "top", "title": "Shirt"},
            {"id": "c_2", "category": "bottom", "title": "Pants"},
        ])
    )

    with patch("app.api.v1.daily_proposals.get_db", return_value=mock_db), \
         patch("app.services.styling_context.get_db", return_value=mock_db), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock) as mock_deduct, \
         patch("app.services.credit_manager.make_insufficient_credits_exception") as mock_make_exc:

        mock_deduct.return_value = False
        mock_make_exc.return_value = HTTPException(status_code=402, detail="Insufficient credits")

        with pytest.raises(HTTPException) as exc_info:
            await _generate_and_save_daily_proposal(user, target_date, force=True)
        assert exc_info.value.status_code == 402
        assert "Insufficient credits" in exc_info.value.detail


@pytest.mark.anyio
async def test_get_daily_proposal_returns_existing_without_credit_deduction():
    """Fetching an already existing daily proposal does not consume an AI credit."""
    user = {"id": "u_free_cached", "email": "cached@example.com"}
    existing_prop = {
        "id": "prop_123",
        "user_id": "u_free_cached",
        "date": "2026-11-12",
        "items": [{"id": "item_1", "name": "Shirt"}],
    }

    mock_db = MagicMock()
    mock_db.daily_proposals.find_one = AsyncMock(return_value=existing_prop)

    with patch("app.api.v1.daily_proposals.get_db", return_value=mock_db), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock) as mock_deduct:

        res = await get_daily_proposal(date="2026-11-12", user=user)
        assert res["id"] == "prop_123"
        # deduct_user_credits must NOT have been called
        assert not mock_deduct.called


@pytest.mark.anyio
async def test_free_user_can_toggle_scheduler_settings_on_and_off():
    """PATCH /users/me allows free users to enable and disable scheduler_settings & respect_occupation."""
    from app.api.v1.users import update_me, UpdateUserIn

    stored_user = {
        "id": "u_free_toggle",
        "email": "freetoggle@example.com",
        "subscription": {"is_active": False, "plan_type": "free", "tier": "free"},
        "scheduler_settings": {"enabled": True, "respect_occupation": True, "push_enabled": True},
    }

    async def fake_update_one(query, update_doc):
        set_fields = update_doc.get("$set") or {}
        for k, v in set_fields.items():
            if k.startswith("scheduler_settings."):
                sub_k = k.split(".", 1)[1]
                stored_user["scheduler_settings"][sub_k] = v
            else:
                stored_user[k] = v

    mock_db = MagicMock()
    mock_db.users.update_one = AsyncMock(side_effect=fake_update_one)
    mock_db.users.find_one = AsyncMock(side_effect=lambda q, proj=None: dict(stored_user))

    with patch("app.api.v1.users.get_db", return_value=mock_db), \
         patch("app.services.sync_service.broadcast_sync_event", new_callable=AsyncMock):

        # Toggle respect_occupation OFF and push_enabled OFF while enabled is True
        res1 = await update_me(
            UpdateUserIn(scheduler_settings={"enabled": True, "respect_occupation": False, "push_enabled": False}),
            user=dict(stored_user),
        )
        assert res1["scheduler_settings"]["enabled"] is True
        assert res1["scheduler_settings"]["respect_occupation"] is False
        assert res1["scheduler_settings"]["push_enabled"] is False

        # Toggle enabled OFF
        res2 = await update_me(
            UpdateUserIn(scheduler_settings={"enabled": False, "respect_occupation": False, "push_enabled": False}),
            user=dict(stored_user),
        )
        assert res2["scheduler_settings"]["enabled"] is False
        assert res2["scheduler_settings"]["respect_occupation"] is False
        assert res2["scheduler_settings"]["push_enabled"] is False


@pytest.mark.anyio
async def test_daily_proposal_deducts_onprem_ai_credit_not_reconstruction_credit():
    """For a Free user, operation='daily_proposal' deducts 1 On-Premises AI credit and never touches credit_buckets."""
    from app.services.credit_manager import compute_onprem_credit_state, deduct_user_credits

    now_iso = datetime.now(timezone.utc).isoformat()
    future_iso = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
    original_buckets = [
        {"amount": 5, "type": "free", "created_at": now_iso, "expires_at": future_iso, "description": "Reconstruction credits"}
    ]
    month_start = datetime.now(timezone.utc).date().replace(day=1).isoformat()
    user_doc = {
        "id": "u_free_onprem_check",
        "email": "freeonprem@example.com",
        "created_at": now_iso,
        "subscription": {"is_active": False, "plan_type": "free", "tier": "free"},
        "credit_buckets": list(original_buckets),
        "ai_configuration": {
            "onprem_cycle_start": month_start,
            "onprem_credits_used": 0,
            "onprem_credits_balance": 10,
        },
    }
    expected_accrued = compute_onprem_credit_state(user_doc)["onprem_credits_accrued"]
    user_doc["ai_configuration"]["onprem_credits_balance"] = expected_accrued
    updates = []

    async def fake_update_one(query, update_doc):
        updates.append(update_doc)
        for k, v in (update_doc.get("$set") or {}).items():
            if k.startswith("ai_configuration."):
                user_doc["ai_configuration"][k.split(".", 1)[1]] = v
            else:
                user_doc[k] = v

    mock_db = MagicMock()
    mock_db.users.find_one = AsyncMock(side_effect=lambda q, proj=None: user_doc)
    mock_db.users.update_one = AsyncMock(side_effect=fake_update_one)
    mock_db.billing_token_usage.insert_one = AsyncMock()
    mock_db.ai_usage_logs.insert_one = AsyncMock()

    ok = await deduct_user_credits(mock_db, user_doc, cost=1, operation="daily_proposal")
    assert ok is True
    assert user_doc["ai_configuration"]["onprem_credits_used"] == 1
    assert user_doc["ai_configuration"]["onprem_credits_balance"] == expected_accrued - 1
    # Reconstruction credit_buckets MUST NEVER be touched
    assert user_doc["credit_buckets"] == original_buckets
    for u in updates:
        assert "credit_buckets" not in (u.get("$set") or {})


@pytest.mark.anyio
async def test_daily_proposal_empty_selection_refunds_free_daily_quota():
    """When assembled outfit has <2 items for a Free user, refund goes to free_daily_quota (never credit_buckets)."""
    user = {
        "id": "u_free_refund",
        "email": "freerefund@example.com",
        "subscription": {"is_active": False, "plan_type": "free", "tier": "free"},
    }
    target_date = "2026-11-12"

    class AsyncIter:
        def __init__(self, items):
            self.items = items
        def sort(self, *args, **kwargs):
            return self
        def allow_disk_use(self, *args, **kwargs):
            return self
        def skip(self, *args, **kwargs):
            return self
        def limit(self, *args, **kwargs):
            return self
        def __aiter__(self):
            self._iter = iter(self.items)
            return self
        async def __anext__(self):
            try:
                return next(self._iter)
            except StopIteration:
                raise StopAsyncIteration

    mock_db = MagicMock()
    mock_db.daily_proposals.find_one = AsyncMock(return_value=None)
    mock_db.daily_proposals.update_many = AsyncMock()
    mock_db.daily_proposals.insert_one = AsyncMock()
    mock_db.daily_proposals.find = MagicMock(return_value=AsyncIter([]))
    mock_db.closet_items.find = MagicMock(
        return_value=AsyncIter([
            {"id": "c_top_1", "category": "top", "title": "White Tee", "color": "white"},
            {"id": "c_bot_1", "category": "bottom", "title": "Blue Jeans", "color": "navy"},
        ])
    )

    with patch("app.api.v1.daily_proposals.get_db", return_value=mock_db), \
         patch("app.services.styling_context.get_db", return_value=mock_db), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock, return_value=True), \
         patch("app.services.credit_manager.refund_user_credits", new_callable=AsyncMock) as mock_refund, \
         patch("app.services.stylist_scheduler_brain.get_recent_wardrobe_history", new_callable=AsyncMock, return_value=({}, [])), \
         patch("app.api.v1.daily_proposals.generate_scheduled_proposals", new_callable=AsyncMock, return_value={"outfit_recommendations": []}), \
         patch("app.services.outfit_assembler.assemble_deterministic_outfit", return_value={"hydrated_items": [{"id": "c_top_1"}], "evaluation": {}}):

        with pytest.raises(HTTPException) as exc_info:
            await _generate_and_save_daily_proposal(user, target_date, force=True)
        assert exc_info.value.status_code == 400
        mock_refund.assert_awaited_once_with(mock_db, "u_free_refund", 1, credit_type="free_daily_quota")
