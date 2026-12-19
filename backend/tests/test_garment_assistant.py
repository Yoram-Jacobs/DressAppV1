"""Regression tests for GarmentAssistantService & ClosetItemLifecycle (ADR-0017)."""
from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
import pytest

from app.services.garment_assistant import (
    DEFAULT_ASSISTANT_MODEL,
    AssistantError,
    GarmentAssistantPorts,
    GarmentAssistantService,
)


class _FakeReceipt:
    def __init__(self):
        self.refunds = 0

    async def refund(self):
        self.refunds += 1
        return 1


@pytest.mark.anyio
async def test_default_model_is_developer_fixed_gemini_35_flash():
    svc = GarmentAssistantService(GarmentAssistantPorts())
    assert DEFAULT_ASSISTANT_MODEL == "gemini-3.5-flash"
    assert svc.model == "gemini-3.5-flash"


@pytest.mark.anyio
async def test_edit_garment_image_propagates_402_instead_of_swallowing_into_503():
    async def _deny(db, user, *, operation, cost=1):
        return None

    def _exhaustion(user):
        return {"code": "credits_exhausted", "message": "Out of credits", "i18n_key": "credits.exhausted"}

    svc = GarmentAssistantService(
        GarmentAssistantPorts(charge_fn=_deny, exhaustion_info_fn=_exhaustion)
    )
    with pytest.raises(AssistantError) as exc:
        await svc.edit_garment_image(
            user={"id": "u1"},
            item={"id": "i1", "title": "Jacket"},
            source_bytes=b"img",
            prompt="remove hanger",
            img_provider=SimpleNamespace(edit_image=lambda *a, **kw: None),
        )
    assert exc.value.status_code == 402
    assert exc.value.detail["code"] == "credits_exhausted"


@pytest.mark.anyio
async def test_edit_garment_image_refunds_on_upstream_error():
    receipt = _FakeReceipt()

    async def _charge(db, user, *, operation, cost=1):
        return receipt

    class _FailingProvider:
        async def edit_image(self, *args, **kwargs):
            raise RuntimeError("boom")

    svc = GarmentAssistantService(GarmentAssistantPorts(charge_fn=_charge))
    with pytest.raises(AssistantError) as exc:
        await svc.edit_garment_image(
            user={"id": "u1"},
            item={"id": "i1", "title": "Jacket"},
            source_bytes=b"img",
            prompt="clean background",
            img_provider=_FailingProvider(),
        )
    assert exc.value.status_code == 503
    assert receipt.refunds == 1


@pytest.mark.anyio
async def test_reanalyze_validates_image_before_charging_and_refunds_on_422():
    charged_calls = 0
    receipt = _FakeReceipt()

    async def _charge(db, user, *, operation, cost=1):
        nonlocal charged_calls
        charged_calls += 1
        return receipt

    async def _read_bytes(url):
        return b"jpeg"

    async def _reanalyze_none(*args, **kwargs):
        return None

    svc = GarmentAssistantService(
        GarmentAssistantPorts(
            charge_fn=_charge,
            read_image_bytes_fn=_read_bytes,
            reanalyze_fn=_reanalyze_none,
        )
    )

    with pytest.raises(AssistantError) as exc_no_img:
        await svc.reanalyze_garment(user={"id": "u1"}, item={"id": "i1"}, image_url=None, vision_service=None)
    assert exc_no_img.value.status_code == 400
    assert charged_calls == 0

    with pytest.raises(AssistantError) as exc_422:
        await svc.reanalyze_garment(user={"id": "u1"}, item={"id": "i1"}, image_url="https://x/y.png", vision_service=object())
    assert exc_422.value.status_code == 422
    assert charged_calls == 1
    assert receipt.refunds == 1


@pytest.mark.anyio
async def test_repair_and_chat_edit_refund_on_missing_or_rejected_provider():
    receipt1 = _FakeReceipt()
    receipt2 = _FakeReceipt()
    receipts = iter([receipt1, receipt2])

    async def _charge(db, user, *, operation, cost=1):
        return next(receipts)

    async def _reconstruct_rejected(*args, **kwargs):
        return {"validated": False, "rejected_reason": "wrong category"}

    svc = GarmentAssistantService(
        GarmentAssistantPorts(
            charge_fn=_charge,
            reconstruct_fn=_reconstruct_rejected,
            image_provider_factory=lambda **kw: None,
        )
    )
    rep = await svc.repair_garment_image(
        user={"id": "u1"},
        item={"id": "i1"},
        crop_bytes=b"img",
        analysis={},
        reasons=["manual_repair"],
    )
    assert rep["applied"] is False
    assert receipt1.refunds == 1

    chat = await svc.run_chat_image_edit(
        user={"id": "u1"},
        item={"id": "i1"},
        raw_bytes=b"img",
        edit_prompt="fix collar",
        user_tier="free",
        user_lang="en",
        custom_gemini_key=None,
        localize_msg_fn=lambda k, lang, **kw: k,
    )
    assert chat["ok"] is False
    assert chat["action"] == "clarification"
    assert receipt2.refunds == 1


def test_no_router_to_router_import_or_manual_credit_bucket_loop():
    root = Path(__file__).resolve().parents[1] / "app" / "api" / "v1" / "closet"
    ingestion_src = (root / "ingestion.py").read_text(encoding="utf-8")
    assert "from app.api.v1.closet.items import save_closet_item_document" not in ingestion_src
    assert "from app.services.closet_item_lifecycle import save_closet_item_document" in ingestion_src
    assert "async def preflight_duplicates" not in ingestion_src
    assert 'user.get("credit_buckets")' not in ingestion_src
