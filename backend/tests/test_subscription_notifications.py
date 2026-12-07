"""Unit tests for subscription & trial pre-expiry messaging."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock

import pytest

from app.services.subscription_notifications import (
    _PRE_EXPIRY_COPY,
    build_localized_expiry_message,
    detect_expiry_window,
    notify_plan_demoted,
    run_subscription_expiry_notifications,
    send_subscription_expiry_notice,
)


def _iso_after(now: datetime, **delta_kwargs) -> str:
    return (now + timedelta(**delta_kwargs)).isoformat()


def test_detect_expiry_windows_for_trial_monthly_and_yearly():
    now = datetime(2026, 12, 2, 12, 0, tzinfo=timezone.utc)

    # Trial 14d with 2 days left -> trial_3d
    trial_3d_user = {
        "id": "u-t3",
        "subscription": {
            "is_active": True,
            "plan_type": "pro",
            "tier": "manager",
            "expires_at": _iso_after(now, days=2),
        },
        "trial_info": {"trial_type": "pro", "expires_at": _iso_after(now, days=2)},
    }
    res_t3 = detect_expiry_window(trial_3d_user, now=now)
    assert res_t3 is not None and res_t3[0] == "trial_3d" and res_t3[3] is True

    # Trial with 12h left -> trial_24h (urgent beats trial_3d even if trial_3d wasn't sent)
    trial_24h_user = {
        "id": "u-t1",
        "subscription": {
            "is_active": True,
            "plan_type": "pro",
            "tier": "manager",
            "expires_at": _iso_after(now, hours=12),
        },
    }
    res_t1 = detect_expiry_window(trial_24h_user, now=now)
    assert res_t1 is not None and res_t1[0] == "trial_24h"

    # Monthly with 48h left -> monthly_3d; 10 days left -> None
    monthly_due = {
        "id": "u-m1",
        "subscription": {
            "is_active": True,
            "plan_type": "monthly",
            "tier": "manager",
            "expires_at": _iso_after(now, hours=48),
        },
    }
    assert detect_expiry_window(monthly_due, now=now)[0] == "monthly_3d"

    monthly_far = {
        "id": "u-m2",
        "subscription": {
            "is_active": True,
            "plan_type": "monthly",
            "tier": "manager",
            "expires_at": _iso_after(now, days=10),
        },
    }
    assert detect_expiry_window(monthly_far, now=now) is None

    # Yearly tiers: 25d -> yearly_30d, 5d -> yearly_7d, 10h -> yearly_1d
    for days_left, hours_left, expected in [
        (25, 0, "yearly_30d"),
        (5, 0, "yearly_7d"),
        (0, 10, "yearly_1d"),
    ]:
        u = {
            "id": "u-y",
            "subscription": {
                "is_active": True,
                "plan_type": "yearly",
                "tier": "professional",
                "expires_at": _iso_after(now, days=days_left, hours=hours_left),
            },
        }
        detected = detect_expiry_window(u, now=now)
        assert detected is not None and detected[0] == expected and detected[3] is False


def test_detect_skips_already_sent_window():
    now = datetime(2026, 12, 2, 12, 0, tzinfo=timezone.utc)
    exp = _iso_after(now, hours=36)
    user = {
        "id": "u-dup",
        "subscription": {
            "is_active": True,
            "plan_type": "monthly",
            "tier": "manager",
            "expires_at": exp,
        },
        "subscription_alerts_sent": {"monthly_3d": exp},
    }
    assert detect_expiry_window(user, now=now) is None


def test_localized_copy_covers_all_13_locales_and_rtl():
    now = datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc)
    assert set(_PRE_EXPIRY_COPY.keys()) == {
        "en", "he", "ar", "es", "fr", "de", "it", "pt", "ru", "ja", "nl", "zh", "hi"
    }
    for lang in _PRE_EXPIRY_COPY:
        msg = build_localized_expiry_message(
            lang,
            window_key="trial_24h",
            tier="manager",
            expires_at_dt=now,
            at_risk_items=15,
            free_limit=100,
            is_trial=True,
            plan_type="pro",
            display_name="Alex",
        )
        assert msg["lang"] == lang
        assert msg["is_rtl"] is (lang in ("he", "ar"))
        assert msg["warning"] is not None
        assert "15" in msg["warning"]


@pytest.mark.anyio
async def test_send_expiry_notice_is_atomic_and_respects_opt_out():
    now = datetime(2026, 12, 2, 12, 0, tzinfo=timezone.utc)
    exp = _iso_after(now, hours=18)

    mock_db = AsyncMock()
    mock_db.closet_items.count_documents = AsyncMock(return_value=125)
    mock_db.users.update_one = AsyncMock(return_value=type("R", (), {"modified_count": 1})())
    mock_db.subscription_notifications.insert_one = AsyncMock()

    mock_email = AsyncMock()
    mock_email.send_email = AsyncMock(return_value={"id": "msg-1"})
    mock_push = AsyncMock()
    mock_push.send_push = AsyncMock(return_value={"id": "push-1"})

    user = {
        "id": "u-send",
        "email": "u@dressapp.co",
        "preferred_language": "he",
        "closet_capacity_bonus": 0,
        "subscription": {
            "is_active": True,
            "plan_type": "pro",
            "tier": "manager",
            "expires_at": exp,
        },
    }

    res = await send_subscription_expiry_notice(
        mock_db, user, now=now, email_provider=mock_email, push_provider=mock_push
    )
    assert res["status"] == "sent"
    assert res["window"] == "trial_24h"
    assert res["at_risk_items"] == 25
    mock_email.send_email.assert_awaited_once()
    mock_push.send_push.assert_awaited_once()
    mock_db.subscription_notifications.insert_one.assert_awaited_once()

    # Concurrent / duplicate invocation gets modified_count=0 and skips sending
    mock_db.users.update_one = AsyncMock(return_value=type("R", (), {"modified_count": 0})())
    mock_email.send_email.reset_mock()
    res_dup = await send_subscription_expiry_notice(
        mock_db, user, now=now, email_provider=mock_email, push_provider=mock_push
    )
    assert res_dup == {"status": "skipped", "reason": "already_sent"}
    mock_email.send_email.assert_not_awaited()

    # Opt-out skips without touching DB or providers
    opted_out = {**user, "notification_preferences": {"subscription_reminders": False}}
    res_opt = await send_subscription_expiry_notice(
        mock_db, opted_out, now=now, email_provider=mock_email, push_provider=mock_push
    )
    assert res_opt == {"status": "skipped", "reason": "opted_out"}


@pytest.mark.anyio
async def test_notify_plan_demoted_and_batch_runner():
    mock_db = AsyncMock()
    mock_email = AsyncMock()
    mock_email.send_email = AsyncMock(return_value={"id": "msg-dem"})
    mock_push = AsyncMock()
    mock_push.send_push = AsyncMock(return_value={"id": "push-dem"})

    user = {"id": "u-dem", "email": "d@dressapp.co", "preferred_language": "en"}
    res = await notify_plan_demoted(
        mock_db,
        user,
        archived_count=12,
        prior_tier="professional",
        email_provider=mock_email,
        push_provider=mock_push,
    )
    assert res == {"email_sent": True, "push_sent": True}
    mock_email.send_email.assert_awaited_once()
    mock_push.send_push.assert_awaited_once()

    # Ensure batch runner gracefully iterates empty cursor
    class _EmptyCursor:
        def __aiter__(self):
            return self

        async def __anext__(self):
            raise StopAsyncIteration

    from unittest.mock import patch

    mock_db.users.find = lambda *a, **kw: _EmptyCursor()
    with patch("app.services.subscription_notifications.get_db", return_value=mock_db):
        stats = await run_subscription_expiry_notifications()
        assert stats == {"scanned": 0, "notified": 0, "skipped": 0, "failed": 0}
