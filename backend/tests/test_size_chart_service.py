"""Unit tests for SizeChartService port seam & bug fixes (ADR-0016)."""
from __future__ import annotations

import json
import pytest

from app.services.size_chart_service import (
    DEFAULT_SIZE_CHART_MODEL,
    SizeChartPorts,
    SizeChartService,
)

_SAMPLE_CHART = """
Size | Chest (cm) | Waist (cm)
S    | 88-92      | 74-78
M    | 94-98      | 80-84
L    | 100-106    | 86-92
"""
_USER = {"id": "u1", "body_measurements": {"chest": 96, "waist": 82}}


@pytest.mark.anyio
async def test_default_model_is_developer_fixed_gemini_35_flash():
    assert DEFAULT_SIZE_CHART_MODEL == "gemini-3.6-flash"
    seen_models: list[str] = []

    async def _vision(**kwargs):
        seen_models.append(kwargs["model"])
        return json.dumps({"recommended_size": "L", "confidence": 0.9, "matched_columns": ["chest"]})

    svc = SizeChartService(
        ports=SizeChartPorts(
            vision_fn=_vision,
            credit_charger=lambda u: _noop(),
            activity_recorder=lambda *a, **kw: None,
        )
    )
    await svc.analyze_chart(user=_USER, chart_screenshot_b64="ZmFrZQ==", chart_text=_SAMPLE_CHART)
    assert seen_models == ["gemini-3.6-flash"]


@pytest.mark.anyio
async def test_screenshot_prioritizes_vision_over_heuristic_and_charges_successful_vision():
    charged: list[str] = []
    vision_calls = 0

    async def _vision(**kwargs):
        nonlocal vision_calls
        vision_calls += 1
        return json.dumps({
            "recommended_size": "L",
            "confidence": 0.92,
            "matched_columns": ["chest"],
            "reasoning": "Vision read chart directly.",
        })

    async def _charge(user):
        charged.append(user["id"])

    svc = SizeChartService(
        ports=SizeChartPorts(
            vision_fn=_vision,
            credit_charger=_charge,
            activity_recorder=lambda *a, **kw: None,
        )
    )
    res = await svc.analyze_chart(
        user=_USER,
        chart_screenshot_b64="ZmFrZQ==",
        chart_text=_SAMPLE_CHART,
        garment_type="shirt",
    )
    assert vision_calls == 1
    assert res["source"] == "gemini"
    assert res["recommended_size"] == "L"
    assert charged == ["u1"]


@pytest.mark.anyio
async def test_failed_vision_does_not_charge_and_falls_back_to_free_heuristic():
    charged: list[str] = []

    async def _vision_fail(**kwargs):
        raise RuntimeError("upstream 500")

    async def _charge(user):
        charged.append(user["id"])

    svc = SizeChartService(
        ports=SizeChartPorts(
            vision_fn=_vision_fail,
            credit_charger=_charge,
            activity_recorder=lambda *a, **kw: None,
        )
    )
    res = await svc.analyze_chart(
        user=_USER,
        chart_screenshot_b64="ZmFrZQ==",
        chart_text=_SAMPLE_CHART,
        garment_type="shirt",
    )
    assert res["source"] == "heuristic"
    assert res["recommended_size"] == "M"
    assert charged == []


@pytest.mark.anyio
async def test_failed_chart_analysis_never_charges_credits():
    charged: list[str] = []

    async def _vision_bad(**kwargs):
        return "not json at all"

    async def _charge(user):
        charged.append(user["id"])

    svc = SizeChartService(
        ports=SizeChartPorts(
            vision_fn=_vision_bad,
            credit_charger=_charge,
            activity_recorder=lambda *a, **kw: None,
        )
    )
    res = await svc.analyze_chart(user=_USER, chart_screenshot_b64="ZmFrZQ==")
    assert res["source"] == "none"
    assert res["recommended_size"] is None
    assert charged == []


@pytest.mark.anyio
async def test_analyze_url_charges_and_records_activity_on_gemini_text_success():
    charged: list[str] = []
    recorded: list[tuple[str, bool]] = []

    async def _fetch(url, title_hint=None):
        return {"url": url, "title": "Jacket", "brand": "Zara", "store": "Zara", "garment_type": "jacket"}, "weird unstructured chart text", None

    async def _text(**kwargs):
        return json.dumps({"recommended_size": "M", "confidence": 0.85, "matched_columns": ["chest"]})

    async def _charge(user):
        charged.append(user["id"])

    svc = SizeChartService(
        ports=SizeChartPorts(
            fetch_product_fn=_fetch,
            text_fn=_text,
            credit_charger=_charge,
            activity_recorder=lambda op, ok=True, **kw: recorded.append((op, ok)),
        )
    )
    res = await svc.analyze_url(user=_USER, url="https://www.zara.com/jacket")
    assert res["recommendation"]["source"] == "gemini-text"
    assert res["recommendation"]["recommended_size"] == "M"
    assert charged == ["u1"]
    assert recorded == [("garment-text", True)]


async def _noop():
    return None
