"""Tests for multi-day scheduled outfit span filling, three_times_a_week frequency,
and accurate garment wear_count without double-counting.
"""
from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

from app.api.v1.daily_proposals import ProposalActionIn, act_on_daily_proposal
from app.api.v1.outfits import GarmentItemIn, OutfitUsageIn, SaveOutfitIn, save_outfit
from app.services.scheduler import compute_scheduled_outfit_span_dates


def test_compute_scheduled_outfit_span_dates():
    # Single-day frequencies
    assert compute_scheduled_outfit_span_dates("2026-12-21", "everyday", "monday") == ["2026-12-21"]
    assert compute_scheduled_outfit_span_dates("2026-12-21", "on_weekday", "monday") == ["2026-12-21"]
    assert compute_scheduled_outfit_span_dates("2026-12-21", "weekdays", "monday") == ["2026-12-21"]

    # Every other day -> 2 consecutive days
    assert compute_scheduled_outfit_span_dates("2026-12-21", "every_other_day", "monday") == [
        "2026-12-21",
        "2026-12-22",
    ]

    # Twice a week anchored Monday -> {Mon, Thu}
    # 2026-12-21 is Monday -> Mon, Tue, Wed (3 days)
    assert compute_scheduled_outfit_span_dates("2026-12-21", "twice_a_week", "monday") == [
        "2026-12-21",
        "2026-12-22",
        "2026-12-23",
    ]
    # 2026-12-24 is Thursday -> Thu, Fri, Sat, Sun (4 days)
    assert compute_scheduled_outfit_span_dates("2026-12-24", "twice_a_week", "monday") == [
        "2026-12-24",
        "2026-12-25",
        "2026-12-26",
        "2026-12-27",
    ]

    # Three times a week anchored Monday -> {Mon, Wed, Fri}
    assert compute_scheduled_outfit_span_dates("2026-12-21", "three_times_a_week", "monday") == [
        "2026-12-21",
        "2026-12-22",
    ]
    assert compute_scheduled_outfit_span_dates("2026-12-23", "three_times_a_week", "monday") == [
        "2026-12-23",
        "2026-12-24",
    ]
    assert compute_scheduled_outfit_span_dates("2026-12-25", "three_times_a_week", "monday") == [
        "2026-12-25",
        "2026-12-26",
        "2026-12-27",
    ]


def test_save_outfit_fills_carryover_days_and_stops_at_existing_outfit():
    """save_outfit with source_workflow='scheduled' fills carryover days until the next scheduled
    day (stopping before an existing outfit) and increments wear_count by actual days worn.
    """
    inserted: list[dict] = []
    update_calls: list[tuple] = []

    class FakeCursor:
        def __init__(self, docs):
            self._docs = docs

        def __aiter__(self):
            self._iter = iter(self._docs)
            return self

        async def __anext__(self):
            try:
                return next(self._iter)
            except StopIteration as exc:
                raise StopAsyncIteration from exc

    mock_db = MagicMock()
    # Pretend 2026-12-23 (Wed) already has a scheduled outfit -> Mon twice_a_week should only fill Mon+Tue
    mock_db.outfits.find.return_value = FakeCursor([{"usage": {"date": "2026-12-23"}}])

    async def fake_insert(doc):
        inserted.append(dict(doc))

    async def fake_update_many(query, update):
        update_calls.append((query, update))

    mock_db.outfits.insert_one = AsyncMock(side_effect=fake_insert)
    mock_db.closet_items.find_one = AsyncMock(return_value=None)
    mock_db.closet_items.update_many = AsyncMock(side_effect=fake_update_many)

    user = {
        "id": "u-multi",
        "scheduler_settings": {"frequency": "twice_a_week", "weekday": "monday"},
    }
    payload = SaveOutfitIn(
        name="Winter Work Look",
        description="Warm layers",
        source_workflow="scheduled",
        prompt="casual",
        garments=[
            GarmentItemIn(closet_item_id="top-1", role="top", title="Wool Sweater"),
            GarmentItemIn(closet_item_id="bot-1", role="bottom", title="Jeans"),
        ],
        usage=OutfitUsageIn(date="2026-12-21", time="08:00"),
    )

    with patch("app.api.v1.outfits.get_db", return_value=mock_db), \
         patch("app.services.sync_service.broadcast_sync_event", new_callable=AsyncMock):
        res = asyncio.run(save_outfit(payload, user=user))

    assert len(inserted) == 2
    assert inserted[0]["usage"]["date"] == "2026-12-21"
    assert inserted[0]["is_carryover"] is False
    assert inserted[1]["usage"]["date"] == "2026-12-22"
    assert inserted[1]["is_carryover"] is True
    assert inserted[1]["parent_outfit_id"] == inserted[0]["id"]
    assert inserted[1]["span_group_id"] == inserted[0]["id"]

    assert "created_outfits" in res
    assert [o["usage"]["date"] for o in res["created_outfits"]] == ["2026-12-21", "2026-12-22"]

    assert len(update_calls) == 1
    assert update_calls[0][1]["$inc"]["wear_count"] == 2
    assert update_calls[0][1]["$set"]["last_worn_at"] == "2026-12-22"


def test_save_outfit_three_times_a_week_friday_fills_weekend():
    inserted: list[dict] = []
    update_calls: list[tuple] = []

    class EmptyCursor:
        def __aiter__(self):
            return self

        async def __anext__(self):
            raise StopAsyncIteration

    mock_db = MagicMock()
    mock_db.outfits.find.return_value = EmptyCursor()
    mock_db.outfits.insert_one = AsyncMock(side_effect=lambda d: inserted.append(dict(d)))
    mock_db.closet_items.find_one = AsyncMock(return_value=None)
    mock_db.closet_items.update_many = AsyncMock(side_effect=lambda q, u: update_calls.append((q, u)))

    user = {
        "id": "u-3x",
        "scheduler_settings": {"frequency": "three_times_a_week", "weekday": "monday"},
    }
    payload = SaveOutfitIn(
        name="Weekend Carryover",
        source_workflow="scheduled",
        garments=[GarmentItemIn(closet_item_id="top-2", role="top", title="Flannel")],
        usage=OutfitUsageIn(date="2026-12-25", time="08:00"),  # Friday
    )

    with patch("app.api.v1.outfits.get_db", return_value=mock_db), \
         patch("app.services.sync_service.broadcast_sync_event", new_callable=AsyncMock):
        res = asyncio.run(save_outfit(payload, user=user))

    assert [d["usage"]["date"] for d in inserted] == ["2026-12-25", "2026-12-26", "2026-12-27"]
    assert update_calls[0][1]["$inc"]["wear_count"] == 3
    assert update_calls[0][1]["$set"]["last_worn_at"] == "2026-12-27"
    assert len(res["created_outfits"]) == 3


def test_act_on_daily_proposal_wear_skips_double_count_when_scheduled_outfit_exists():
    mock_db = MagicMock()
    mock_db.daily_proposals.find_one_and_update = AsyncMock(
        return_value={
            "id": "prop-1",
            "date": "2026-12-21",
            "items": [{"id": "top-1", "role": "top"}],
            "worn": True,
        }
    )
    mock_db.daily_proposals.delete_many = AsyncMock()
    mock_db.outfits.find_one = AsyncMock(return_value={"id": "existing-sched-outfit"})
    mock_db.closet_items.update_many = AsyncMock()

    body = ProposalActionIn(proposal_id="prop-1", action="wear", date="2026-12-21")
    user = {"id": "u-1", "subscription_tier": "pro"}

    with patch("app.api.v1.daily_proposals.get_db", return_value=mock_db), \
         patch("app.api.v1.daily_proposals.check_scheduler_access"), \
         patch("app.api.v1.daily_proposals.broadcast_sync_event", new_callable=AsyncMock):
        asyncio.run(act_on_daily_proposal(body, user=user))

    mock_db.closet_items.update_many.assert_not_called()
