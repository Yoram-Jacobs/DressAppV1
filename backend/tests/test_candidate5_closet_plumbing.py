"""Comprehensive tests for Candidate 5 deep modules: GarmentVisuals, MarketplaceSync, ClosetIngestion."""
from __future__ import annotations

import io
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from PIL import Image

from app.services.garment_visuals import GarmentVisuals, VisualFingerprints


def _rgb_jpeg_bytes(color=(180, 60, 40), size=(64, 64)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="JPEG")
    return buf.getvalue()


def _transparent_png_bytes(size=(64, 64)) -> bytes:
    img = Image.new("RGBA", size, (0, 0, 0, 0))
    for x in range(16, 48):
        for y in range(16, 48):
            img.putpixel((x, y), (30, 120, 200, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _opaque_png_bytes(size=(64, 64)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", size, (10, 20, 30, 255)).save(buf, format="PNG")
    return buf.getvalue()


# ---------------------------------------------------------------------------
# 1. GarmentVisuals & ADR-0002 invariants
# ---------------------------------------------------------------------------


def test_is_transparent_png_rejects_opaque_and_accepts_alpha_cutout():
    assert GarmentVisuals.is_transparent_png(_rgb_jpeg_bytes()) is False
    assert GarmentVisuals.is_transparent_png(_opaque_png_bytes()) is False
    assert GarmentVisuals.is_transparent_png(_transparent_png_bytes()) is True


def test_compute_visual_fingerprints_emits_all_three_hashes():
    fp = GarmentVisuals.compute_visual_fingerprints(_rgb_jpeg_bytes())
    assert isinstance(fp, VisualFingerprints)
    assert fp.source_sha256 and len(fp.source_sha256) == 64
    assert fp.source_phash and len(fp.source_phash) >= 16
    assert fp.source_color_sig and len(fp.source_color_sig) >= 16


@pytest.mark.anyio
async def test_generate_clean_cutout_enforces_transparency_and_uploads_via_port(monkeypatch):
    transparent = _transparent_png_bytes()
    opaque = _rgb_jpeg_bytes()
    uploaded: list[tuple[str, str]] = []

    async def fake_uploader(data: bytes, mime: str, ext: str) -> str:
        uploaded.append((mime, ext))
        return f"https://cdn.example.com/item.{ext}"

    # Happy path: remove_background returns transparent PNG -> uploaded via port
    async def ok_rembg(_raw: bytes):
        return {"image_png": transparent, "provider": "rembg", "faithful": True}

    monkeypatch.setattr("app.services.garment_visuals.remove_background", ok_rembg)
    res_ok = await GarmentVisuals.generate_clean_cutout(
        opaque,
        use_segformer=False,
        uploader=fake_uploader,
    )
    assert res_ok.clean_image_status == "ready"
    assert res_ok.clean_image_url == "https://cdn.example.com/item.png"
    assert uploaded == [("image/png", "png")]

    # Opaque rejection: rembg returns opaque image without alpha -> MUST fail closed
    async def opaque_rembg(_raw: bytes):
        return {"image_png": _opaque_png_bytes(), "provider": "rembg", "faithful": True}

    monkeypatch.setattr("app.services.garment_visuals.remove_background", opaque_rembg)
    res_opaque = await GarmentVisuals.generate_clean_cutout(
        opaque,
        use_segformer=False,
        uploader=fake_uploader,
    )
    assert res_opaque.clean_image_status == "failed"
    assert res_opaque.clean_image_url is None


@pytest.mark.anyio
async def test_extract_segment_and_matte_never_promotes_raw_jpeg_on_matting_failure(monkeypatch):
    raw_jpg = _rgb_jpeg_bytes()

    async def empty_rembg(_raw: bytes):
        return {}

    async def empty_matte(_raw: bytes):
        return None

    async def fake_uploader(data: bytes, mime: str, ext: str) -> str:
        return f"/static/uploads/test.{ext}"

    monkeypatch.setattr("app.services.garment_visuals.remove_background", empty_rembg)
    monkeypatch.setattr("app.services.garment_visuals.matte_crop", empty_matte)

    seg = await GarmentVisuals.extract_segment_and_matte(
        raw_jpg,
        vision_service=None,
        upload=True,
        uploader=fake_uploader,
    )
    assert seg.original_image_url in ("/static/uploads/test.webp", "/static/uploads/test.jpg")
    assert seg.clean_image_url is None
    assert seg.clean_image_status == "failed"
    assert seg.fingerprints.source_sha256 is not None
    assert seg.fingerprints.source_phash is not None
    assert seg.fingerprints.source_color_sig is not None


@pytest.mark.anyio
async def test_encoder_pipeline_never_overwrites_clean_image_url_with_opaque_jpeg():
    from app.services.encoder_pipeline import process_image_pipeline

    raw_jpg = _rgb_jpeg_bytes()
    mock_db = MagicMock()
    mock_db.closet_items.find_one = AsyncMock(
        return_value={"clean_image_url": None, "clean_image_status": "failed"}
    )
    mock_db.closet_items.update_one = AsyncMock()

    with patch("app.services.encoder_pipeline.get_db", return_value=mock_db), patch(
        "app.services.upload_manager.UploadManager.upload_bytes",
        new_callable=AsyncMock,
        return_value="https://cdn.example.com/item.webp",
    ):
        await process_image_pipeline("item-1", "user-1", raw_jpg, "image/jpeg")

    mock_db.closet_items.update_one.assert_awaited_once()
    update_ops = mock_db.closet_items.update_one.call_args.args[1]
    assert "clean_image_url" not in update_ops["$set"]


# ---------------------------------------------------------------------------
# 2. MarketplaceSync
# ---------------------------------------------------------------------------


class _MiniCursor:
    def __init__(self, rows: list[dict[str, Any]]):
        self._rows = [dict(r) for r in rows]

    async def to_list(self, length=None):
        return list(self._rows)

    def __aiter__(self):
        self._idx = 0
        return self

    async def __anext__(self):
        if self._idx >= len(self._rows):
            raise StopAsyncIteration
        val = self._rows[self._idx]
        self._idx += 1
        return val


class _MiniCollection:
    def __init__(self, docs: list[dict[str, Any]] | None = None):
        self.docs = [dict(d) for d in (docs or [])]

    def _matches(self, doc: dict[str, Any], flt: dict[str, Any]) -> bool:
        for k, v in (flt or {}).items():
            if isinstance(v, dict) and "$in" in v:
                if doc.get(k) not in v["$in"]:
                    return False
            elif doc.get(k) != v:
                return False
        return True

    async def find_one(self, flt=None, proj=None, **kwargs):
        for d in self.docs:
            if self._matches(d, flt or {}):
                return dict(d)
        return None

    def find(self, flt=None, proj=None):
        matched = [dict(d) for d in self.docs if self._matches(d, flt or {})]
        return _MiniCursor(matched)

    async def insert_one(self, doc):
        self.docs.append(dict(doc))

    async def update_one(self, flt, ops):
        for d in self.docs:
            if self._matches(d, flt):
                for k, v in (ops.get("$set") or {}).items():
                    if "." in k:
                        parent, child = k.split(".", 1)
                        d.setdefault(parent, {})[child] = v
                    else:
                        d[k] = v
                return

    async def update_many(self, flt, ops):
        count = 0
        for d in self.docs:
            if self._matches(d, flt):
                for k, v in (ops.get("$set") or {}).items():
                    d[k] = v
                count += 1
        return MagicMock(modified_count=count)


def test_build_listing_projection_computes_fees_currency_conditions_and_location():
    from app.services.marketplace_sync import build_listing_projection

    user = {
        "id": "seller-1",
        "home_location": {"lat": 32.0853, "lng": 34.7818, "city": "Tel Aviv", "country": "IL"},
    }
    item = {
        "id": "item-10",
        "title": "Selvedge Jacket",
        "notes": "Worn twice",
        "category": "Outerwear",
        "marketplace_intent": "for_sale",
        "price_cents": 10000,
        "currency": "ils",
        "condition": "mint",
        "clean_image_url": "https://cdn.example.com/jacket.png",
    }
    proj = build_listing_projection(item, user)
    assert proj["mode"] == "sell"
    assert proj["financial_metadata"]["currency"] == "ILS"
    assert proj["condition"] == "like_new"
    assert proj["financial_metadata"]["platform_fee_percent"] == 7.0
    assert proj["financial_metadata"]["list_price_cents"] == 10000
    assert proj["financial_metadata"]["estimated_seller_net_cents"] > 0
    assert proj["location"]["city"] == "Tel Aviv"
    assert proj["images"] == ["https://cdn.example.com/jacket.png"]


@pytest.mark.anyio
async def test_marketplace_sync_lifecycle_and_backfill_preserve_reserved_and_sold():
    from app.services.marketplace_sync import (
        backfill_user_listings,
        retire_listings_for_deleted_item,
        sync_item_created,
        sync_item_updated,
    )

    user = {
        "id": "u1",
        "home_location": {"lat": 32.0, "lng": 34.8, "city": "Tel Aviv", "country": "IL"},
    }
    fake_db = MagicMock()
    fake_db.closet_items = _MiniCollection([])
    fake_db.listings = _MiniCollection([])

    async def fake_insert(coll, doc):
        await coll.insert_one(doc)
        return doc

    with patch("app.services.marketplace_sync.repos.insert", side_effect=fake_insert), patch(
        "app.services.fashion_clip.attach_listing_clip_embedding", new_callable=AsyncMock
    ) as mock_clip:
        # 1. Create shared item -> creates active listing
        item_doc = {
            "id": "it-1",
            "user_id": "u1",
            "title": "Linen Shirt",
            "category": "Top",
            "marketplace_intent": "for_sale",
            "price_cents": 5000,
            "currency": "EUR",
            "clean_image_url": "https://cdn.example.com/clean1.png",
        }
        fake_db.closet_items.docs.append(dict(item_doc))
        lid = await sync_item_created(fake_db, item_doc, user)
        assert lid is not None
        assert len(fake_db.listings.docs) == 1
        assert fake_db.listings.docs[0]["financial_metadata"]["currency"] == "EUR"
        assert fake_db.listings.docs[0]["financial_metadata"]["platform_fee_percent"] == 7.0
        assert mock_clip.await_count == 1

        # 2. Update price + currency -> syncs without creating duplicate listing
        updated = {**item_doc, "price_cents": 7500, "currency": "USD"}
        await sync_item_updated(
            fake_db,
            "it-1",
            item_doc,
            updated,
            user,
            {"price_cents": 7500, "currency": "USD"},
        )
        assert fake_db.listings.docs[0]["financial_metadata"]["list_price_cents"] == 7500
        assert fake_db.listings.docs[0]["financial_metadata"]["currency"] == "USD"

        # 3. Revert to own/Private -> retires auto-listing
        reverted = {**updated, "marketplace_intent": "own", "source": "Private"}
        fake_db.closet_items.docs[0].update({"marketplace_intent": "own", "source": "Private"})
        await sync_item_updated(
            fake_db,
            "it-1",
            updated,
            reverted,
            user,
            {"marketplace_intent": "own"},
        )
        assert fake_db.listings.docs[0]["status"] == "removed"

        # 4. Retire on delete preserves reserved/sold listings
        fake_db.listings.docs.append(
            {"id": "lst-res", "closet_item_id": "it-res", "seller_id": "u1", "status": "reserved"}
        )
        fake_db.listings.docs.append(
            {"id": "lst-act", "closet_item_id": "it-res", "seller_id": "u1", "status": "active"}
        )
        retired_cnt = await retire_listings_for_deleted_item(fake_db, "it-res", "u1")
        assert retired_cnt == 1
        assert fake_db.listings.docs[1]["status"] == "reserved"
        assert fake_db.listings.docs[2]["status"] == "removed"

        # 5. Backfill creates missing listing with 7% fee, currency, location & progress callback
        fake_db.closet_items.docs.append(
            {
                "id": "it-bf",
                "user_id": "u1",
                "title": "Backfill Boots",
                "category": "Footwear",
                "marketplace_intent": "for_sale",
                "price_cents": 8000,
                "currency": "ILS",
                "clean_image_url": "https://cdn.example.com/boots.png",
            }
        )
        events = []

        async def capture(ev):
            events.append(ev)

        summary = await backfill_user_listings(fake_db, user, on_progress=capture)
        assert summary["created"] == 1
        assert events[0]["type"] == "start"
        assert events[-1]["type"] == "done"
        bf_lst = next(d for d in fake_db.listings.docs if d.get("closet_item_id") == "it-bf")
        assert bf_lst["financial_metadata"]["platform_fee_percent"] == 7.0
        assert bf_lst["financial_metadata"]["currency"] == "ILS"
        assert bf_lst["location"]["city"] == "Tel Aviv"


# ---------------------------------------------------------------------------
# 3. ClosetIngestion (HTTP-free ledger, stream parity, re-analysis)
# ---------------------------------------------------------------------------


@pytest.mark.anyio
async def test_credits_ledger_prevents_double_refund():
    from app.services.closet_ingestion import CreditsLedger

    refunds: list[int] = []

    async def fake_refund(amt: int):
        refunds.append(amt)

    async def fake_deduct(*args, **kwargs):
        return True

    ledger = CreditsLedger(
        db=MagicMock(),
        user={"id": "u1"},
        initial_cost=3,
        refund_fn=fake_refund,
        deduct_fn=fake_deduct,
    )
    assert await ledger.refund_partial(1) == 1
    assert await ledger.refund_all() == 2
    assert await ledger.refund_all() == 0
    assert sum(refunds) == 3
    assert refunds == [1, 2]


@pytest.mark.anyio
async def test_stream_analyze_outfit_unified_billing_and_payload_parity():
    from app.services.closet_ingestion import CreditsLedger, stream_analyze_outfit
    from app.api.v1.closet.ingestion import (
        AnalyzeIn,
        _build_auto_save_item_in,
        _build_dup_payload,
        _get_source_meta,
        _lean_saved_item_doc,
        _safe_analysis,
    )

    user = {"id": "u-pro", "tier": "pro", "preferred_language": "en"}
    fake_db = MagicMock()
    fake_db.users.find_one = AsyncMock(return_value=user)
    payload = AnalyzeIn(image_base64="dGVzdA==", auto_save=False)

    mock_vision = MagicMock()

    async def mock_streamer(*args, **kwargs):
        yield {
            "type": "detect",
            "count": 2,
            "items_meta": [
                {"label": "shirt", "pipeline_mode": "single", "crop_base64": "Y18x", "crop_mime": "image/png"},
                {"label": "pants", "pipeline_mode": "multi", "crop_base64": "Y18y", "crop_mime": "image/png"},
            ],
        }
        yield {
            "type": "item",
            "index": 0,
            "image_index": 0,
            "analysis": {"title": "Blue Shirt", "category": "Top", "sub_category": "Shirt", "item_type": "shirt"},
        }
        yield {
            "type": "item",
            "index": 1,
            "image_index": 0,
            "analysis": {"title": "Black Jeans", "category": "Bottom", "sub_category": "Jeans", "item_type": "jeans"},
        }
        yield {"type": "done", "count": 2}

    mock_vision.analyze_outfits_stream = mock_streamer
    deduct_calls: list[tuple[int, str]] = []

    async def fake_deduct(db, u, *, cost: int, operation: str = "analyze"):
        deduct_calls.append((cost, operation))
        return True

    async def fake_refund(amt: int):
        pass

    ledger = CreditsLedger(
        db=fake_db,
        user=user,
        initial_cost=1,
        refund_fn=fake_refund,
        deduct_fn=fake_deduct,
    )

    frames = [
        f
        async for f in stream_analyze_outfit(
            vision_service=mock_vision,
            raw_list=[b"imgbytes"],
            user=user,
            db=fake_db,
            payload=payload,
            eff_mode="auto",
            nb_remaining=5,
            user_lang="en",
            user_gender="unisex",
            ledger=ledger,
            find_duplicate_fn=AsyncMock(return_value=None),
            save_item_fn=AsyncMock(),
            get_source_meta_fn=_get_source_meta,
            build_dup_payload_fn=_build_dup_payload,
            build_auto_save_item_fn=_build_auto_save_item_in,
            lean_item_doc_fn=_lean_saved_item_doc,
            safe_analysis_fn=_safe_analysis,
        )
    ]

    item_frames = [f for f in frames if f["type"] == "item"]
    assert len(item_frames) == 2
    for key in ("item_doc", "pipeline_mode", "reconstructed", "index", "image_index"):
        assert key in item_frames[0]
    # 2 items detected from 1 credit paid upfront -> exactly 1 extra multi-garment credit billed
    assert deduct_calls == [(1, "analyze_multi_garment")]


@pytest.mark.anyio
async def test_reanalyze_single_and_batch_respect_locks_and_matte_missing_clean(monkeypatch):
    from app.services.closet_ingestion import reanalyze_items_batch, reanalyze_single_item

    mock_vision = MagicMock()
    mock_vision.analyze = AsyncMock(
        return_value={
            "title": "New AI Title",
            "category": "Top",
            "sub_category": "Sweater",
            "item_type": "sweater",
            "color": "navy",
            "colors": [{"name": "navy", "pct": 100}],
            "fabric_materials": [{"name": "wool", "pct": 100}],
        }
    )

    existing = {
        "id": "it-rcpt",
        "title": "Receipt Title",
        "color": "",
        "receipt_locked_fields": ["title"],
    }
    patch_doc = await reanalyze_single_item(
        b"rawbytes",
        vision_service=mock_vision,
        user={"id": "u1", "preferred_language": "en"},
        existing_doc=existing,
        fill_empty_only=True,
    )
    assert patch_doc is not None
    assert "title" not in patch_doc  # locked by receipt
    assert patch_doc["color"] == "Navy"  # empty field gets populated

    # Batch test with matte_missing_clean=True
    fake_db = MagicMock()
    fake_db.closet_items = _MiniCollection(
        [{"id": "mig-1", "user_id": "u1", "original_image_url": "/static/uploads/mig.jpg", "clean_image_url": None}]
    )
    tracker: dict[str, Any] = {}
    transparent = _transparent_png_bytes()

    async def ok_rembg(_raw: bytes):
        return {"image_png": transparent, "provider": "rembg", "faithful": True}

    monkeypatch.setattr("app.services.garment_visuals.remove_background", ok_rembg)

    async def fake_update(coll, flt, upd):
        await coll.update_one(flt, {"$set": upd})

    with patch("app.services.closet_ingestion.repos.update", side_effect=fake_update), patch(
        "app.services.upload_manager.UploadManager.upload_bytes",
        new_callable=AsyncMock,
        return_value="/static/uploads/matted.png",
    ), patch("app.services.sync_service.broadcast_sync_event", new_callable=AsyncMock):
        summary = await reanalyze_items_batch(
            fake_db,
            fake_db.closet_items.docs,
            {"id": "u1", "preferred_language": "en"},
            vision_service=mock_vision,
            job_tracker=tracker,
            job_id="job-1",
            read_bytes_fn=AsyncMock(return_value=_rgb_jpeg_bytes()),
            matte_missing_clean=True,
        )

    assert summary["imported"] == 1
    assert tracker["job-1"]["status"] == "done"
    assert fake_db.closet_items.docs[0]["clean_image_url"] == "/static/uploads/matted.png"
    assert fake_db.closet_items.docs[0]["clean_image_status"] == "ready"
