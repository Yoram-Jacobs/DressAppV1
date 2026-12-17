"""Unit tests for the deepened run_stylist_session_turn pipeline (ADR-0003)."""
from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.services.logic import run_stylist_session_turn
from app.services.styling_context import (
    InMemoryCalendarAdapter,
    InMemoryClosetAdapter,
    InMemoryRotationAdapter,
    InMemoryWeatherAdapter,
    StylingContextPorts,
)


def _sample_ports() -> StylingContextPorts:
    items = [
        {
            "id": "top-1",
            "user_id": "u-turn",
            "title": "White Oxford Shirt",
            "category": "Top",
            "color": "white",
            "colors": ["white"],
            "fit": "tailored",
            "dress_code": "smart_casual",
        },
        {
            "id": "bot-1",
            "user_id": "u-turn",
            "title": "Dark Jeans",
            "category": "Bottom",
            "color": "indigo",
            "colors": ["indigo"],
            "fit": "slim",
            "dress_code": "smart_casual",
        },
        {
            "id": "shoe-1",
            "user_id": "u-turn",
            "title": "Leather Sneakers",
            "category": "Shoes",
            "color": "white",
            "colors": ["white"],
            "dress_code": "smart_casual",
        },
    ]
    return StylingContextPorts(
        closet=InMemoryClosetAdapter(items),
        rotation=InMemoryRotationAdapter(),
        weather=InMemoryWeatherAdapter({"temp_c": 19, "condition": "Clear", "city": "Haifa"}),
        calendar=InMemoryCalendarAdapter(),
    )


class _RecordingBrain:
    provider_name = "gemini"

    def __init__(self, trace: list[str], reply: str = "Wear the white shirt with dark jeans.") -> None:
        self.trace = trace
        self.reply = reply
        self.calls: list[dict[str, Any]] = []

    async def advise(self, **kwargs: Any) -> dict[str, Any]:
        self.trace.append("brain.advise")
        self.calls.append(kwargs)
        return {
            "reasoning_summary": self.reply,
            "spoken_reply": self.reply,
            "outfit_recommendations": [
                {
                    "name": "Smart Casual",
                    "why": "Balanced proportions.",
                    "items": [
                        {"closet_item_id": "top-1", "role": "top", "title": "White Oxford Shirt"},
                        {"closet_item_id": "bot-1", "role": "bottom", "title": "Dark Jeans"},
                        {"closet_item_id": "shoe-1", "role": "shoes", "title": "Leather Sneakers"},
                    ],
                }
            ],
            "shopping_suggestions": [],
            "do_dont": [],
        }


@pytest.mark.anyio
async def test_session_turn_runs_single_qa_pass_in_order_before_tts() -> None:
    trace: list[str] = []
    qa_captured: dict[str, Any] = {}
    tts_inputs: list[str] = []
    brain = _RecordingBrain(trace, reply="Pre-QA reply")
    user = {"id": "u-turn", "preferred_language": "en", "gender": "men"}

    async def _fake_qa(**kwargs: Any) -> dict[str, Any]:
        trace.append("qa.evaluate")
        qa_captured.update(kwargs)
        payload = dict(kwargs["advice_payload"])
        payload["spoken_reply"] = "Post-QA sanitized reply"
        payload["qa_authorized"] = True
        return payload

    def _fake_sanitize(payload: dict[str, Any], lang: str = "en") -> dict[str, Any]:
        trace.append("sanitize")
        out = dict(payload)
        out["spoken_reply"] = f"{out.get('spoken_reply', '')}!"
        return out

    async def _fake_speak(text: str, *, voice: str, encoding: str = "mp3") -> bytes:
        trace.append("tts.speak")
        tts_inputs.append(text)
        return b"FAKE_MP3"

    with (
        patch("app.services.stylist_qa_engine.evaluate_and_authorize_outfit", side_effect=_fake_qa),
        patch("app.services.logic.sanitize_stylist_payload", side_effect=_fake_sanitize),
        patch("app.services.stylist_widen.widen_stylist_response", AsyncMock(return_value={})),
        patch("app.services.logic.tts_service.speak_to_bytes", side_effect=_fake_speak),
    ):
        result = await run_stylist_session_turn(
            session_id="sess-1",
            user=user,
            user_text="What should I wear to dinner?",
            recent_item_ids={"old-1"},
            synthesize_tts=True,
            ports=_sample_ports(),
            brain=brain,
            persist_suggested_timestamps=False,
        )

    assert trace == ["brain.advise", "qa.evaluate", "sanitize", "tts.speak"]
    assert qa_captured["weather"] == {"temp_c": 19, "condition": "Clear", "city": "Haifa"}
    assert qa_captured["recent_item_ids"] == {"old-1"}
    assert {g["id"] for g in qa_captured["all_closet_items"]} == {"top-1", "bot-1", "shoe-1"}
    assert tts_inputs == ["Post-QA sanitized reply!"]
    assert result["qa_authorized"] is True
    assert result["tts_audio_base64"] is not None


@pytest.mark.anyio
async def test_session_turn_forwards_user_to_stylist_brain_service() -> None:
    trace: list[str] = []
    brain = _RecordingBrain(trace)
    user = {"id": "u-forward", "preferred_language": "en", "custom_flag": "yes"}
    factory_mock = MagicMock(return_value=brain)

    with (
        patch("app.services.logic.stylist_brain_service", factory_mock),
        patch(
            "app.services.stylist_qa_engine.evaluate_and_authorize_outfit",
            AsyncMock(side_effect=lambda **kw: kw["advice_payload"]),
        ),
        patch("app.services.stylist_widen.widen_stylist_response", AsyncMock(return_value={})),
    ):
        await run_stylist_session_turn(
            session_id="sess-2",
            user=user,
            user_text="Help me pick a casual outfit",
            synthesize_tts=False,
            api_key="AIzaDummyTestKey1234567890",
            model="gemini-2.5-flash",
            ports=_sample_ports(),
            persist_suggested_timestamps=False,
        )

    factory_mock.assert_called_once_with(
        api_key="AIzaDummyTestKey1234567890",
        model="gemini-2.5-flash",
        user=user,
    )


@pytest.mark.anyio
async def test_session_turn_error_handling_and_soft_degradation() -> None:
    user = {"id": "u-err", "preferred_language": "en"}

    with pytest.raises(ValueError, match="user_text or voice_audio"):
        await run_stylist_session_turn(session_id="s0", user=user)

    with patch("app.services.logic.stylist_brain_service", side_effect=RuntimeError("No key")):
        with pytest.raises(RuntimeError, match="Stylist brain is not configured"):
            await run_stylist_session_turn(session_id="s0", user=user, user_text="Hi")

    class _BoomBrain:
        async def advise(self, **kwargs: Any) -> dict[str, Any]:
            raise ConnectionError("Transient upstream outage")

    qa_mock = AsyncMock()
    with (
        patch("app.services.stylist_qa_engine.evaluate_and_authorize_outfit", qa_mock),
        patch("app.services.stylist_widen.widen_stylist_response", AsyncMock(return_value={})),
    ):
        degraded = await run_stylist_session_turn(
            session_id="s-soft",
            user=user,
            user_text="Outfit for rain",
            synthesize_tts=False,
            ports=_sample_ports(),
            brain=_BoomBrain(),
            persist_suggested_timestamps=False,
        )

    assert degraded["_soft_error"] == "Transient upstream outage"
    assert "trouble putting that recommendation together" in degraded["reasoning_summary"]
    qa_mock.assert_not_awaited()
