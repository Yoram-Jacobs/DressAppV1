import pytest
from unittest.mock import AsyncMock, patch
from datetime import datetime, timedelta, timezone

from app.services import credit_manager
from app.models.schemas import User, CreditBucket

@pytest.mark.anyio
async def test_token_meter_credits_calculation():
    # Test static rate calculation
    cost = credit_manager.TokenMeter._calculate_credits_static("gemini", "flash", 1000, 2000)
    # Gemini Flash rate: input: 0.000075, output: 0.0003
    # Cost = (1000 * 0.000075 + 2000 * 0.0003) / 1000 = (0.075 + 0.6) / 1000 = 0.000675
    # Credits = 0.000675 / 0.01 = 0.0675 -> max(0.1, round(0.075, 2)) = 0.1
    assert cost == 0.1

    cost_pro = credit_manager.TokenMeter._calculate_credits_static("gemini", "pro", 10000, 20000)
    # Gemini Pro: input: 0.00035, output: 0.0007
    # Cost = (10000 * 0.00035 + 20000 * 0.0007) / 1000 = (3.5 + 14) / 1000 = 0.0175
    # Credits = 0.0175 / 0.01 = 1.75
    assert cost_pro == 1.75


@pytest.mark.anyio
async def test_get_credit_thresholds():
    thresholds = credit_manager.get_credit_thresholds()
    assert thresholds["soft_warning_percent"] == 20.0
    assert thresholds["hard_limit_percent"] == 0.0
    assert "low on AI credits" in thresholds["soft_warning_message"]
    assert "page_link" in thresholds


@pytest.mark.anyio
async def test_quota_status_ok():
    config = credit_manager.CreditThresholdConfig()
    status, message, action = config.get_status(
        available=100,
        total_needed=5,
        monthly_limit=1000,
        daily_limit=100,
        monthly_used=100,
        daily_used=10
    )
    assert status == credit_manager.CreditQuotaStatus.OK
    assert message == "All set"
    assert action is None


@pytest.mark.anyio
async def test_quota_status_exhausted():
    config = credit_manager.CreditThresholdConfig()
    status, message, action = config.get_status(
        available=2,
        total_needed=5,
        monthly_limit=1000,
        daily_limit=100,
        monthly_used=100,
        daily_used=10
    )
    assert status == credit_manager.CreditQuotaStatus.EXHAUSTED
    assert "Insufficient" in message
    assert "Purchase" in action


@pytest.mark.anyio
async def test_pure_credit_domain_bucket_calculations():
    from app.models.credit import (
        CreditBucket,
        get_total_credits,
        get_aging_credit_buckets,
        add_credit_bucket,
        spend_credits
    )

    buckets = []
    # Add paid bucket
    add_credit_bucket(buckets, 50, "paid", now_str="2026-08-01T00:00:00")
    # Add expiring free bucket
    add_credit_bucket(buckets, 20, "free", days_until_expiry=30, now_str="2026-08-01T00:00:00")
    
    # Expiry calculated: 2026-08-31T00:00:00
    assert buckets[1].expires_at == "2026-08-31T00:00:00"
    
    # Verify aging: free expiring goes first, then paid
    aging = get_aging_credit_buckets(buckets, now_str="2026-08-15T00:00:00")
    assert aging[0].amount == 20
    assert aging[0].type == "free"
    assert aging[1].amount == 50
    assert aging[1].type == "paid"

    # Total credits: 50 + 20 = 70
    assert get_total_credits(buckets, now_str="2026-08-15T00:00:00") == 70

    # Test spending: 30 credits spent.
    # FIFO/Aging logic: 20 is consumed from free bucket, 10 from paid bucket.
    success, spent = spend_credits(buckets, 30, operation="stylist_chat", now_str="2026-08-15T00:00:00")
    assert success is True
    assert len(spent) == 2
    # Detail checks
    assert spent[0]["amount_spent"] == 20
    assert spent[0]["type"] == "free"
    assert spent[1]["amount_spent"] == 10
    assert spent[1]["type"] == "paid"

    # Remaining in paid bucket: 40. Expired free bucket deleted.
    assert len(buckets) == 1
    assert buckets[0].amount == 40
    assert buckets[0].type == "paid"



# ============================================================================
# Deep Credit Ledger (`charge_credits` / `CreditChargeReceipt`) Tests
# ============================================================================

class _LedgerFakeCollection:
    def __init__(self, docs=None):
        self.docs = [dict(d) for d in (docs or [])]

    def _match(self, doc, query):
        for k, v in query.items():
            if k == "$or":
                if not any(self._match(doc, c) for c in v):
                    return False
                continue
            parts = k.split(".")
            cur = doc
            for p in parts:
                cur = cur.get(p) if isinstance(cur, dict) else None
            if isinstance(v, dict):
                if "$ne" in v and cur == v["$ne"]:
                    return False
                if "$in" in v and cur not in v["$in"]:
                    return False
                if "$lt" in v and not (cur is not None and cur < v["$lt"]):
                    return False
                if "$lte" in v and not (cur is not None and cur <= v["$lte"]):
                    return False
            elif cur != v:
                return False
        return True

    def _set_path(self, doc, path, val):
        parts = path.split(".")
        cur = doc
        for p in parts[:-1]:
            cur = cur.setdefault(p, {})
        cur[parts[-1]] = val

    async def find_one(self, query, proj=None, sort=None):
        for d in self.docs:
            if self._match(d, query):
                return dict(d)
        return None

    async def insert_one(self, doc):
        self.docs.append(dict(doc))

    async def update_one(self, query, update, upsert=False):
        for d in self.docs:
            if self._match(d, query):
                for k, v in update.get("$set", {}).items():
                    self._set_path(d, k, v)
                for k, v in update.get("$inc", {}).items():
                    parts = k.split(".")
                    cur = d
                    for p in parts[:-1]:
                        cur = cur.setdefault(p, {})
                    cur[parts[-1]] = (cur.get(parts[-1]) or 0) + v
                for k in update.get("$unset", {}).keys():
                    parts = k.split(".")
                    cur = d
                    for p in parts[:-1]:
                        cur = cur.get(p) if isinstance(cur, dict) else None
                    if isinstance(cur, dict):
                        cur.pop(parts[-1], None)
                return type("R", (), {"modified_count": 1})()
        return type("R", (), {"modified_count": 0})()

    async def update_many(self, query, update):
        count = 0
        for d in self.docs:
            if self._match(d, query):
                for k, v in update.get("$set", {}).items():
                    self._set_path(d, k, v)
                for k in update.get("$unset", {}).keys():
                    d.pop(k, None)
                count += 1
        return type("R", (), {"modified_count": count})()

    def find(self, query, proj=None):
        docs = [dict(d) for d in self.docs if self._match(d, query)]
        class _Cur:
            def sort(self, *a, **kw):
                return self
            async def to_list(self, length=None):
                return docs
        return _Cur()


class _LedgerFakeDB:
    def __init__(self, users=None, closet_items=None):
        self.users = _LedgerFakeCollection(users)
        self.closet_items = _LedgerFakeCollection(closet_items)
        self.token_usage = _LedgerFakeCollection([])


@pytest.mark.anyio
async def test_charge_credits_free_analytical_partial_refund_and_clamp():
    from fastapi import HTTPException
    today = datetime.now(timezone.utc).date().isoformat()
    fake_db = _LedgerFakeDB(users=[{
        "id": "u-free",
        "subscription": {"plan_type": "free", "is_active": False},
        "ai_configuration": {
            "onprem_cycle_start": today,
            "onprem_credits_used": 0,
            "onprem_credits_balance": 10,
        },
        "credit_buckets": [],
    }])

    receipt = await credit_manager.charge_credits(
        fake_db, fake_db.users.docs[0], cost=3, operation="complete_outfit"
    )
    assert receipt is not None
    assert receipt.pool == "free_daily_quota"
    assert receipt.amount_charged == 3
    assert fake_db.users.docs[0]["ai_configuration"]["onprem_credits_used"] == 3

    # Partial refund of 2
    assert await receipt.refund(2) == 2
    assert fake_db.users.docs[0]["ai_configuration"]["onprem_credits_used"] == 1
    assert receipt.remaining_refundable == 1

    # Over-refund clamps strictly to remaining 1
    assert await receipt.refund(5) == 1
    assert fake_db.users.docs[0]["ai_configuration"]["onprem_credits_used"] == 0
    assert await receipt.refund(1) == 0

    # Exhaustion raises HTTP 402
    state_now = credit_manager.compute_onprem_credit_state(fake_db.users.docs[0])
    fake_db.users.docs[0]["ai_configuration"]["onprem_credits_used"] = state_now["onprem_credits_accrued"]
    with pytest.raises(HTTPException) as exc:
        await credit_manager.charge_credits(fake_db, fake_db.users.docs[0], cost=1, operation="stylist_chat")
    assert exc.value.status_code == 402


def test_compute_onprem_credit_state_resets_on_first_of_month():
    from app.models.schemas import default_ai_configuration

    assert default_ai_configuration()["current_credits"] == 0

    today = datetime.now(timezone.utc).date()
    prev_month_date = (today.replace(day=1) - timedelta(days=1)).isoformat()
    state = credit_manager.compute_onprem_credit_state({
        "ai_configuration": {
            "onprem_cycle_start": prev_month_date,
            "onprem_credits_used": 99,
        }
    })
    assert state["needs_cycle_reset"] is True
    assert state["onprem_cycle_start"] == today.replace(day=1).isoformat()
    assert state["onprem_credits_used"] == 0
    assert state["onprem_days_in_cycle"] == today.day
    assert state["onprem_credits_accrued"] == min(300, today.day * 10)
    assert state["onprem_credits_balance"] == state["onprem_credits_accrued"]


def test_compute_onprem_credit_state_respects_user_local_midnight():
    # 2026-12-31 22:30 UTC == 2027-01-01 00:30 in Asia/Jerusalem (UTC+2)
    # and 2026-12-31 17:30 in America/New_York (UTC-5)
    now_utc = datetime(2026, 12, 31, 22, 30, tzinfo=timezone.utc)
    base_doc = {
        "ai_configuration": {
            "onprem_cycle_start": "2026-12-01",
            "onprem_credits_used": 40,
        }
    }

    il_state = credit_manager.compute_onprem_credit_state(
        {**base_doc, "timezone": "Asia/Jerusalem"}, now_utc=now_utc
    )
    assert il_state["onprem_timezone"] == "Asia/Jerusalem"
    assert il_state["needs_cycle_reset"] is True
    assert il_state["onprem_cycle_start"] == "2027-01-01"
    assert il_state["onprem_days_in_cycle"] == 1
    assert il_state["onprem_credits_accrued"] == 10
    assert il_state["onprem_credits_used"] == 0
    assert il_state["onprem_credits_balance"] == 10

    ny_state = credit_manager.compute_onprem_credit_state(
        {**base_doc, "timezone": "America/New_York"}, now_utc=now_utc
    )
    assert ny_state["onprem_timezone"] == "America/New_York"
    assert ny_state["needs_cycle_reset"] is False
    assert ny_state["onprem_cycle_start"] == "2026-12-01"
    assert ny_state["onprem_days_in_cycle"] == 31
    assert ny_state["onprem_credits_accrued"] == 300
    assert ny_state["onprem_credits_used"] == 40
    assert ny_state["onprem_credits_balance"] == 260

    fallback_state = credit_manager.compute_onprem_credit_state(
        {**base_doc, "timezone": "Invalid/NotAZone"}, now_utc=now_utc
    )
    assert fallback_state["onprem_timezone"] == "UTC"
    assert fallback_state["onprem_cycle_start"] == "2026-12-01"
    assert fallback_state["onprem_days_in_cycle"] == 31


@pytest.mark.anyio
async def test_charge_credits_subscription_unlimited_and_refund_noop():
    fake_db = _LedgerFakeDB(users=[{
        "id": "u-pro",
        "subscription": {"plan_type": "professional", "tier": "professional", "is_active": True},
        "ai_configuration": {},
        "credit_buckets": [],
    }])
    receipt = await credit_manager.charge_credits(
        fake_db, fake_db.users.docs[0], cost=2, operation="daily_proposal"
    )
    assert receipt.pool == "subscription"
    assert await receipt.refund() == 0
    assert len(fake_db.token_usage.docs) == 1


@pytest.mark.anyio
async def test_charge_credits_generative_pools_and_refunds():
    today = datetime.now(timezone.utc).date().isoformat()
    # Paid tier generative -> nano_banana_monthly
    pro_db = _LedgerFakeDB(users=[{
        "id": "u-pro-gen",
        "subscription": {"plan_type": "manager", "tier": "manager", "is_active": True},
        "ai_configuration": {"nano_banana_cycle_start": today, "nano_banana_monthly_used": 2},
        "credit_buckets": [],
    }])
    pro_rec = await credit_manager.charge_credits(
        pro_db, pro_db.users.docs[0], cost=1, operation="polish_crop"
    )
    assert pro_rec.pool == "nano_banana_monthly"
    assert pro_db.users.docs[0]["ai_configuration"]["nano_banana_monthly_used"] == 3
    assert await pro_rec.refund() == 1
    assert pro_db.users.docs[0]["ai_configuration"]["nano_banana_monthly_used"] == 2

    # Free tier generative -> paid/free FIFO bucket + nano_banana_monthly
    free_db = _LedgerFakeDB(users=[{
        "id": "u-free-gen",
        "email": "free-gen@example.com",
        "subscription": {"plan_type": "free", "is_active": False},
        "ai_configuration": {"nano_banana_cycle_start": today, "nano_banana_monthly_used": 0},
        "credit_buckets": [{"amount": 5, "type": "paid", "created_at": datetime.now(timezone.utc).isoformat()}],
    }])
    free_rec = await credit_manager.charge_credits(
        free_db, free_db.users.docs[0], cost=2, operation="repair_item_crop"
    )
    assert free_rec.pool == "paid"
    assert free_rec.also_decrement_nano_banana is True
    assert free_db.users.docs[0]["ai_configuration"]["nano_banana_monthly_used"] == 2
    assert await free_rec.refund(1) == 1
    assert free_db.users.docs[0]["ai_configuration"]["nano_banana_monthly_used"] == 1


@pytest.mark.anyio
async def test_absorbed_helpers_and_ai_credits_bug_fixes():
    from pathlib import Path
    import app.api.v1.ai_credits as ai_credits_api

    # 1. Shallow forwarding modules are deleted
    services_dir = Path(__file__).resolve().parents[1] / "app" / "services"
    for deleted in ("quota_manager.py", "token_meter.py", "pricing.py", "billing_service.py"):
        assert not (services_dir / deleted).exists(), f"{deleted} should be deleted"

    # 2. Missing trial imports in ai_credits.py are fixed (no NameError)
    assert callable(ai_credits_api.start_pro_trial)
    assert callable(ai_credits_api.start_business_trial)
    assert callable(ai_credits_api.check_trial_expiration)

    # 3. spend_user_credit_buckets handles /ai-credits/use cleanly inside ledger
    fake_db = _LedgerFakeDB(users=[{
        "id": "u-spend",
        "email": "spend@example.com",
        "credit_buckets": [{"amount": 4, "type": "paid", "created_at": datetime.now(timezone.utc).isoformat()}],
    }])
    res = await credit_manager.spend_user_credit_buckets(fake_db, "u-spend", 3, "custom_op")
    assert res["success"] is True
    assert res["credits_used"] == 3
    assert fake_db.users.docs[0]["credit_buckets"][0]["amount"] == 1

    # 4. apply_credit_rollover accepts user_id string and allocates 10 free credits
    with patch.object(credit_manager, "get_db", return_value=fake_db):
        roll = await credit_manager.apply_credit_rollover("u-spend")
    assert roll["success"] is True
    assert roll["credits_allocated"] == 10

    # 5. Demote & restore live directly on credit_manager
    fake_db.users.docs[0]["subscription"] = {"plan_type": "manager", "is_active": True}
    fake_db.closet_items.docs = [{"id": f"it-{i}", "user_id": "u-spend", "archived": False, "created_at": f"2026-01-{i+1:02d}"} for i in range(2)]
    dem = await credit_manager.demote_user_to_free_plan(fake_db, fake_db.users.docs[0])
    assert dem["ok"] is True
    assert await credit_manager.restore_plan_demotion_items(fake_db, "u-spend") == 0
