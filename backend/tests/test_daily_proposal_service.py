"""Tests for DailyProposalService (Candidate 5 / ADR-0011)."""
from __future__ import annotations

from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.services.daily_proposal_service import (
    generate_and_save_daily_proposal,
    has_proposal_language_mismatch,
    persist_daily_proposal,
)


class _AsyncIter:
    def __init__(self, items):
        self._items = list(items)

    def sort(self, *args, **kwargs):
        return self

    def allow_disk_use(self, *args, **kwargs):
        return self

    def skip(self, *args, **kwargs):
        return self

    def limit(self, *args, **kwargs):
        return self

    def __aiter__(self):
        self._it = iter(self._items)
        return self

    async def __anext__(self):
        try:
            return next(self._it)
        except StopIteration:
            raise StopAsyncIteration


def _make_mock_db(closet_items=None):
    db = MagicMock()
    db.daily_proposals.find_one = AsyncMock(return_value=None)
    db.daily_proposals.find = MagicMock(return_value=_AsyncIter([]))
    db.daily_proposals.update_many = AsyncMock()
    db.daily_proposals.insert_one = AsyncMock()
    db.closet_items.find = MagicMock(return_value=_AsyncIter(closet_items or []))
    db.closet_items.update_many = AsyncMock()
    return db


def test_has_proposal_language_mismatch():
    assert has_proposal_language_mismatch(None, "en") is False
    assert has_proposal_language_mismatch({"language": "he", "title": "לוק יומי"}, "en") is True
    assert has_proposal_language_mismatch({"language": "he", "title": "לוק יומי"}, "he") is False
    assert has_proposal_language_mismatch({"title": "Daily Look"}, "he") is True
    assert has_proposal_language_mismatch({"title": "לוק יומי"}, "en") is True
    assert has_proposal_language_mismatch({"title": "Daily Look"}, "ar") is True
    assert has_proposal_language_mismatch({"title": "إطلالة اليوم"}, "ar") is False
    assert has_proposal_language_mismatch({"title": "Daily Look"}, "ru") is True
    assert has_proposal_language_mismatch({"title": "Повседневный образ"}, "ru") is False
    assert has_proposal_language_mismatch({"title": "Daily Look"}, "zh") is True
    assert has_proposal_language_mismatch({"title": "今日穿搭"}, "zh") is False
    assert has_proposal_language_mismatch({"title": "Daily Look"}, "en") is False


@pytest.mark.anyio
async def test_generate_skips_second_repair_when_ai_already_evaluated():
    """AI path returning aesthetic_evaluation must NOT trigger a second repair_outfit_aesthetics pass."""
    closet = [
        {"id": "c_top", "category": "top", "title": "White Tee", "color": "white", "image_url": "https://img/top.png"},
        {"id": "c_bot", "category": "bottom", "title": "Blue Jeans", "color": "blue", "image_url": "https://img/bot.png"},
    ]
    user = {"id": "u_ai", "email": "ai@example.com", "preferred_language": "en"}
    db = _make_mock_db(closet)

    ai_eval = {
        "harmony_score": 92,
        "is_aesthetic_pass": True,
        "issues": [],
        "visual_conflicts": [],
    }
    mock_generator = AsyncMock(
        return_value={
            "outfit_recommendations": [
                {
                    "name": "Clean Casual",
                    "why": "Balanced white and blue pairing for today.",
                    "aesthetic_evaluation": ai_eval,
                    "items": [
                        {"closet_item_id": "c_top", "role": "top", "description": "White Tee"},
                        {"closet_item_id": "c_bot", "role": "bottom", "description": "Blue Jeans"},
                    ],
                }
            ]
        }
    )

    with patch("app.services.styling_context.get_db", return_value=db), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock, return_value=True), \
         patch("app.services.stylist_scheduler_brain.get_recent_wardrobe_history", new_callable=AsyncMock, return_value=({}, [])), \
         patch("app.services.outfit_aesthetics.repair_outfit_aesthetics") as mock_repair:

        saved = await generate_and_save_daily_proposal(
            user,
            "2026-12-20",
            force=True,
            db=db,
            generator=mock_generator,
        )

        assert mock_repair.call_count == 0
        assert saved["harmony_score"] == 92
        assert saved["aesthetic_evaluation"] == ai_eval
        assert db.daily_proposals.insert_one.await_count == 1


@pytest.mark.anyio
async def test_generate_fallback_runs_repair_once_and_persists_canonical_eval():
    """When AI returns no proposals, fallback runs repair_outfit_aesthetics exactly once and persists evaluation."""
    closet = [
        {"id": "c_top", "category": "top", "title": "White Tee", "color": "white"},
        {"id": "c_bot", "category": "bottom", "title": "Navy Chinos", "color": "navy"},
    ]
    user = {"id": "u_fb", "email": "fb@example.com", "preferred_language": "en"}
    db = _make_mock_db(closet)

    repaired_eval = {
        "harmony_score": 88,
        "is_aesthetic_pass": True,
        "issues": [],
        "visual_conflicts": [],
    }

    with patch("app.services.styling_context.get_db", return_value=db), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock, return_value=True), \
         patch("app.services.stylist_scheduler_brain.get_recent_wardrobe_history", new_callable=AsyncMock, return_value=({}, [])), \
         patch("app.services.outfit_aesthetics.repair_outfit_aesthetics", return_value=(closet, repaired_eval)) as mock_repair:

        saved = await generate_and_save_daily_proposal(
            user,
            "2026-12-20",
            force=True,
            db=db,
            generator=AsyncMock(return_value={"outfit_recommendations": []}),
        )

        assert mock_repair.call_count == 1
        assert saved["harmony_score"] == 88
        assert saved["aesthetic_evaluation"] == repaired_eval
        assert len(saved["items"]) == 2


@pytest.mark.anyio
async def test_persist_daily_proposal_scheduler_parity():
    """Scheduler persistence path always includes aesthetic_evaluation, replaces prior docs, and tracks rotation."""
    user = {"id": "u_sched", "preferred_language": "en"}
    db = _make_mock_db()
    items = [
        {"closet_item_id": "c_top", "role": "top", "title": "Black Shirt", "category": "top", "color": "black"},
        {"closet_item_id": "c_bot", "role": "bottom", "title": "Gray Pants", "category": "bottom", "color": "gray"},
    ]
    weather = {"temp_c": 18.6, "description": "Clear sky"}

    saved = await persist_daily_proposal(
        db,
        user=user,
        date_str="2026-12-21",
        items=items,
        title="Tomorrow Look",
        description="Crisp monochrome layering for mild weather.",
        weather=weather,
        occasion="casual",
        ai_generated=True,
        replace_existing=True,
        unwear_existing=False,
    )

    assert saved["id"].startswith("prop_")
    assert saved["weather_summary"] == "Clear sky"
    assert saved["temperature"] == 19
    assert isinstance(saved["aesthetic_evaluation"], dict)
    assert "harmony_score" in saved["aesthetic_evaluation"]
    assert saved["harmony_score"] == int(saved["aesthetic_evaluation"]["harmony_score"])
    assert db.daily_proposals.update_many.await_count == 1
    replace_args = db.daily_proposals.update_many.call_args.args
    assert replace_args[1]["$set"] == {"replaced": True, "dismissed": True}
    assert db.daily_proposals.insert_one.await_count == 1
    assert db.closet_items.update_many.await_count == 1


def test_outfits_router_has_no_daily_proposals_router_import():
    outfits_path = Path(__file__).resolve().parents[1] / "app" / "api" / "v1" / "outfits.py"
    source = outfits_path.read_text(encoding="utf-8")
    assert "app.api.v1.daily_proposals" not in source
