import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi import Request
from app.api.v1.closet.ingestion import AnalyzeIn, analyze_item_image


def _dummy_user():
    return {
        "id": "usr-test-12345",
        "email": "tester@dressapp.co",
        "roles": ["user"],
        "preferred_language": "en",
        "tier": "pro",
    }


@pytest.mark.anyio
async def test_analyze_does_not_save_to_closet_by_default():
    """Verify the integrated rule:
    By default (auto_save=False), analyzing an image does NOT save results to the closet.
    Items remain purely in-memory on the frontend until the user explicitly hits Save.
    """
    user = _dummy_user()
    payload = AnalyzeIn(image_base64="dGVzdGltYWdl", auto_save=False)

    # Mock request headers so wants_ndjson is True
    mock_request = MagicMock(spec=Request)
    mock_request.headers = {"accept": "application/x-ndjson"}

    # Mock vision service
    mock_vision = MagicMock()
    async def mock_streamer(*args, **kwargs):
        yield {"type": "detect", "count": 1, "items_meta": [{"label": "shirt", "crop_base64": "Y3JvcA==", "crop_mime": "image/jpeg"}]}
        yield {
            "type": "item",
            "index": 0,
            "image_index": 0,
            "analysis": {
                "title": "Vintage Striped Linen Shirt",
                "category": "top",
                "sub_category": "shirt",
                "item_type": "button_up",
                "colors": [{"name": "blue"}],
            },
        }
        yield {"type": "done", "count": 1}

    mock_vision.analyze_outfits_stream = mock_streamer

    with patch("app.api.v1.closet.ingestion.get_garment_vision_service", return_value=mock_vision), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock, return_value=True), \
         patch("app.api.v1.closet.ingestion.get_db", return_value=MagicMock()), \
         patch("app.api.v1.closet.ingestion.find_potential_duplicate", new_callable=AsyncMock, return_value=None), \
         patch("app.services.closet_item_lifecycle.save_closet_item_document", new_callable=AsyncMock) as mock_save:

        resp = await analyze_item_image(payload=payload, request=mock_request, user=user)
        # Read the streamed frames
        frames = []
        import json
        async for chunk in resp.body_iterator:
            chunk_str = chunk.decode("utf-8") if isinstance(chunk, bytes) else str(chunk)
            for line in chunk_str.strip().split("\n"):
                if line.strip():
                    try:
                        frames.append(json.loads(line.strip()))
                    except Exception:
                        pass

        # Verify save_closet_item_document was NEVER called!
        assert mock_save.call_count == 0, "save_closet_item_document must NOT be called by default"

        # Verify the item frame has saved=False and item_id=None
        item_frames = [f for f in frames if f.get("type") == "item"]
        assert len(item_frames) == 1
        item_frame = item_frames[0]
        assert item_frame.get("saved") is False
        assert item_frame.get("item_id") is None
        assert item_frame.get("analysis", {}).get("title") == "Vintage Striped Linen Shirt"


@pytest.mark.anyio
async def test_analyze_saves_only_when_explicitly_requested():
    """Verify that auto-saving ONLY happens if auto_save=True is explicitly specified."""
    user = _dummy_user()
    payload = AnalyzeIn(image_base64="dGVzdGltYWdl", auto_save=True)

    mock_request = MagicMock(spec=Request)
    mock_request.headers = {"accept": "application/x-ndjson"}

    mock_vision = MagicMock()
    async def mock_streamer(*args, **kwargs):
        yield {"type": "detect", "count": 1, "items_meta": [{"label": "shirt", "crop_base64": "Y3JvcA==", "crop_mime": "image/jpeg"}]}
        yield {
            "type": "item",
            "index": 0,
            "image_index": 0,
            "analysis": {
                "title": "Vintage Striped Linen Shirt",
                "category": "top",
                "sub_category": "shirt",
                "item_type": "button_up",
                "colors": [{"name": "blue"}],
            },
        }
        yield {"type": "done", "count": 1}

    mock_vision.analyze_outfits_stream = mock_streamer
    saved_doc = {"id": "saved-doc-999", "title": "Vintage Striped Linen Shirt", "category": "top"}

    with patch("app.api.v1.closet.ingestion.get_garment_vision_service", return_value=mock_vision), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock, return_value=True), \
         patch("app.api.v1.closet.ingestion.get_db", return_value=MagicMock()), \
         patch("app.api.v1.closet.ingestion.find_potential_duplicate", new_callable=AsyncMock, return_value=None), \
         patch("app.services.closet_item_lifecycle.save_closet_item_document", new_callable=AsyncMock, return_value=saved_doc) as mock_save:

        resp = await analyze_item_image(payload=payload, request=mock_request, user=user)
        frames = []
        import json
        async for chunk in resp.body_iterator:
            chunk_str = chunk.decode("utf-8") if isinstance(chunk, bytes) else str(chunk)
            for line in chunk_str.strip().split("\n"):
                if line.strip():
                    try:
                        frames.append(json.loads(line.strip()))
                    except Exception:
                        pass

        # Verify save_closet_item_document WAS called because auto_save=True
        assert mock_save.call_count == 1
        item_frames = [f for f in frames if f.get("type") == "item"]
        assert len(item_frames) == 1
        assert item_frames[0].get("saved") is True
        assert item_frames[0].get("item_id") == "saved-doc-999"


@pytest.mark.anyio
async def test_batch_sync_does_not_save_by_default():
    """Verify non-streaming path also adheres to the rule: auto_save=False does not save."""
    user = _dummy_user()
    payload = AnalyzeIn(image_base64="dGVzdGltYWdl", auto_save=False)

    mock_request = MagicMock(spec=Request)
    mock_request.headers = {"accept": "application/json"}

    mock_vision = MagicMock()
    async def mock_streamer(*args, **kwargs):
        yield {"type": "detect", "count": 1, "items_meta": [{"label": "pants", "crop_base64": "cGFudHM=", "crop_mime": "image/jpeg"}]}
        yield {
            "type": "item",
            "index": 0,
            "image_index": 0,
            "analysis": {
                "title": "Black Slim Jeans",
                "category": "bottom",
                "sub_category": "jeans",
                "item_type": "pants",
                "colors": [{"name": "black"}],
            },
        }
        yield {"type": "done", "count": 1}

    mock_vision.analyze_outfits_stream = mock_streamer

    with patch("app.api.v1.closet.ingestion.get_garment_vision_service", return_value=mock_vision), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock, return_value=True), \
         patch("app.api.v1.closet.ingestion.get_db", return_value=MagicMock()), \
         patch("app.api.v1.closet.ingestion.find_potential_duplicate", new_callable=AsyncMock, return_value=None), \
         patch("app.services.closet_item_lifecycle.save_closet_item_document", new_callable=AsyncMock) as mock_save:

        resp = await analyze_item_image(payload=payload, request=mock_request, user=user)
        body_bytes = b"".join([chunk async for chunk in resp.body_iterator])
        import json
        data = json.loads(body_bytes.decode("utf-8").strip())

        assert mock_save.call_count == 0
        assert data.get("count") == 1
        assert data.get("items")[0].get("saved") is False
        assert data.get("items")[0].get("item_id") is None


@pytest.mark.anyio
async def test_analyze_auto_save_persists_after_client_disconnect():
    """Regression test: when client disconnects mid-stream during auto_save=True
    (e.g., user leaves page or mobile browser drops connection), the background
    pipeline continues running and still persists every analyzed item to the closet
    with client source_metas and in_suitcase preserved.
    """
    import asyncio
    import json
    from app.api.v1.closet import common as closet_common

    user = _dummy_user()
    payload = AnalyzeIn(
        images_base64=["aW1nMQ==", "aW1nMg=="],
        auto_save=True,
        in_suitcase=True,
        source_metas=[
            {
                "source_sha256": "sha-photo-0",
                "source_phash": "0011223344556677",
                "source_color_sig": "aabbccddeeff",
                "source_filename": "shirt.jpg",
                "source_size_bytes": 12345,
            },
            {
                "source_sha256": "sha-photo-1",
                "source_phash": "8899aabbccddeeff",
                "source_color_sig": "112233445566",
                "source_filename": "pants.jpg",
                "source_size_bytes": 23456,
            },
        ],
    )

    mock_request = MagicMock(spec=Request)
    mock_request.headers = {"accept": "application/x-ndjson"}

    continue_after_detect = asyncio.Event()
    pipeline_finished = asyncio.Event()
    mock_vision = MagicMock()

    async def mock_streamer(*args, **kwargs):
        yield {
            "type": "detect",
            "count": 2,
            "items_meta": [
                {"label": "shirt", "crop_base64": "Y3JvcDE=", "crop_mime": "image/png"},
                {"label": "pants", "crop_base64": "Y3JvcDI=", "crop_mime": "image/png"},
            ],
        }
        await continue_after_detect.wait()
        yield {
            "type": "item",
            "index": 0,
            "image_index": 0,
            "analysis": {
                "title": "Black Graphic Tee",
                "category": "top",
                "sub_category": "t-shirt",
                "gender": "",
                "dress_code": "",
                "fit": "invalid_fit_value",
                "colors": [{"name": "black"}],
            },
        }
        yield {
            "type": "item",
            "index": 1,
            "image_index": 1,
            "analysis": {
                "title": "Olive Cargo Pants",
                "category": "bottom",
                "sub_category": "cargo pants",
                "price_cents": "3900",
                "colors": [{"name": "olive"}],
            },
        }
        yield {"type": "done", "count": 2}
        pipeline_finished.set()

    mock_vision.analyze_outfits_stream = mock_streamer

    saved_calls = []

    async def fake_save(u, item_in):
        saved_calls.append(item_in)
        return {
            "id": f"saved-{len(saved_calls)}",
            "title": item_in.title,
            "category": item_in.category,
            "clip_embedding": [0.1] * 10,
        }

    # Item 1 returns None; item 2 returns a soft metadata lookalike while client is disconnected
    dup_side_effect = [
        None,
        {"id": "existing-1", "title": "Old Cargo Pants", "match_reason": "metadata_match"},
    ]

    with patch("app.api.v1.closet.ingestion.get_garment_vision_service", return_value=mock_vision), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock, return_value=True), \
         patch("app.api.v1.closet.ingestion.get_db", return_value=MagicMock()), \
         patch("app.api.v1.closet.ingestion.find_potential_duplicate", new_callable=AsyncMock, side_effect=dup_side_effect), \
         patch("app.services.closet_item_lifecycle.save_closet_item_document", side_effect=fake_save):

        resp = await analyze_item_image(payload=payload, request=mock_request, user=user)
        gen = resp.body_iterator
        first_chunk = await gen.__anext__()
        first_frame = json.loads(first_chunk.decode("utf-8").strip())
        assert first_frame["type"] == "detect"

        # Simulate browser/Firefox dropping the HTTP stream mid-flight
        await gen.aclose()
        # Allow the background pipeline task to proceed after disconnect
        await asyncio.sleep(0)
        continue_after_detect.set()
        await asyncio.wait_for(pipeline_finished.wait(), timeout=2.0)
        # Drain any active tracked tasks
        for t in list(closet_common._active_background_tasks):
            if not t.done():
                await asyncio.wait_for(t, timeout=2.0)

        assert len(saved_calls) == 2
        assert saved_calls[0].title == "Black Graphic Tee"
        assert saved_calls[0].gender is None
        assert saved_calls[0].fit is None
        assert saved_calls[0].source_sha256 == "sha-photo-0"
        assert saved_calls[0].source_filename == "shirt.jpg"
        assert saved_calls[0].in_suitcase is True
        assert saved_calls[0].is_duplicate is False

        assert saved_calls[1].title == "Olive Cargo Pants"
        assert saved_calls[1].price_cents == 3900
        assert saved_calls[1].source_sha256 == "sha-photo-1"
        assert saved_calls[1].in_suitcase is True
        assert saved_calls[1].is_duplicate is True


@pytest.mark.anyio
async def test_analyze_auto_save_skips_exact_duplicate_even_after_disconnect():
    """Exact byte/hash duplicates remain skipped after client disconnect."""
    import asyncio
    import json
    from app.api.v1.closet import common as closet_common

    user = _dummy_user()
    payload = AnalyzeIn(images_base64=["aW1nMQ=="], auto_save=True)
    mock_request = MagicMock(spec=Request)
    mock_request.headers = {"accept": "application/x-ndjson"}

    continue_after_detect = asyncio.Event()
    pipeline_finished = asyncio.Event()
    mock_vision = MagicMock()

    async def mock_streamer(*args, **kwargs):
        yield {"type": "detect", "count": 1, "items_meta": [{"label": "shirt", "crop_base64": "Y3JvcA==", "crop_mime": "image/png"}]}
        await continue_after_detect.wait()
        yield {"type": "item", "index": 0, "image_index": 0, "analysis": {"title": "Exact Dup Tee", "category": "top"}}
        yield {"type": "done", "count": 1}
        pipeline_finished.set()

    mock_vision.analyze_outfits_stream = mock_streamer

    with patch("app.api.v1.closet.ingestion.get_garment_vision_service", return_value=mock_vision), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock, return_value=True), \
         patch("app.api.v1.closet.ingestion.get_db", return_value=MagicMock()), \
         patch("app.api.v1.closet.ingestion.find_potential_duplicate", new_callable=AsyncMock, return_value={"id": "existing-1", "title": "Exact Dup Tee", "match_reason": "visual_hash_exact"}), \
         patch("app.services.closet_item_lifecycle.save_closet_item_document", new_callable=AsyncMock) as mock_save:

        resp = await analyze_item_image(payload=payload, request=mock_request, user=user)
        gen = resp.body_iterator
        first_chunk = await gen.__anext__()
        assert json.loads(first_chunk.decode("utf-8").strip())["type"] == "detect"
        await gen.aclose()
        await asyncio.sleep(0)
        continue_after_detect.set()
        await asyncio.wait_for(pipeline_finished.wait(), timeout=2.0)
        for t in list(closet_common._active_background_tasks):
            if not t.done():
                await asyncio.wait_for(t, timeout=2.0)

        assert mock_save.call_count == 0


@pytest.mark.anyio
async def test_analyze_passes_wait_for_matte_and_defer_matte_frame_flag():
    """Verify ingestion passes wait_for_matte=True when auto_save=True and
    propagates frame-level defer_matte into CreateItemIn so un-matted crops still
    get background matting queued post-save.
    """
    user = _dummy_user()
    payload = AnalyzeIn(image_base64="dGVzdGltYWdl", auto_save=True)
    mock_request = MagicMock(spec=Request)
    mock_request.headers = {"accept": "application/x-ndjson"}

    seen_kwargs = {}
    mock_vision = MagicMock()

    async def mock_streamer(*args, **kwargs):
        seen_kwargs.update(kwargs)
        yield {"type": "detect", "count": 1, "items_meta": [{"label": "hat", "crop_base64": "Y3JvcA==", "crop_mime": "image/png", "defer_matte": False}]}
        yield {
            "type": "item",
            "index": 0,
            "image_index": 0,
            "crop_base64": "cmF3anBlZw==",
            "crop_mime": "image/jpeg",
            "matted": False,
            "defer_matte": True,
            "analysis": {"title": "Black Beanie", "category": "accessories", "sub_category": "headwear"},
        }
        yield {"type": "done", "count": 1}

    mock_vision.analyze_outfits_stream = mock_streamer
    saved_calls = []

    async def fake_save(u, item_in):
        saved_calls.append(item_in)
        return {"id": "saved-hat-1", "title": item_in.title, "category": item_in.category}

    with patch("app.api.v1.closet.ingestion.get_garment_vision_service", return_value=mock_vision), \
         patch("app.services.credit_manager.deduct_user_credits", new_callable=AsyncMock, return_value=True), \
         patch("app.api.v1.closet.ingestion.get_db", return_value=MagicMock()), \
         patch("app.api.v1.closet.ingestion.find_potential_duplicate", new_callable=AsyncMock, return_value=None), \
         patch("app.services.closet_item_lifecycle.save_closet_item_document", side_effect=fake_save):

        resp = await analyze_item_image(payload=payload, request=mock_request, user=user)
        async for _ in resp.body_iterator:
            pass

    assert seen_kwargs.get("wait_for_matte") is True
    assert len(saved_calls) == 1
    assert saved_calls[0].defer_matte is True
    assert saved_calls[0].image_mime == "image/jpeg"


@pytest.mark.anyio
async def test_defer_matte_prevents_pseudo_png_promotion_and_queues_bg_matte():
    """Verify save_closet_item_document does NOT mark clean_image_status='ready'
    or skip _run_background_matte when defer_matte=True, even if the payload
    arrives wrapped as image/png, and encoder_pipeline respects clean_image_status='pending'.
    """
    import base64
    import io
    from PIL import Image
    from app.api.v1.closet.common import CreateItemIn
    from app.services.closet_item_lifecycle import save_closet_item_document
    from app.services.encoder_pipeline import process_image_pipeline

    buf = io.BytesIO()
    Image.new("RGBA", (32, 32), (200, 180, 160, 255)).save(buf, format="PNG")
    png_b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    user = _dummy_user()
    item_in = CreateItemIn(
        title="Padded Hat Crop",
        category="Accessories",
        sub_category="Headwear",
        crop_base64=png_b64,
        image_mime="image/png",
        from_one_pass=True,
        defer_matte=True,
    )

    inserted_docs = []
    mock_db = MagicMock()
    mock_db.closet_items = MagicMock()
    mock_db.closet_items.count_documents = AsyncMock(return_value=0)
    mock_db.closet_items.update_one = AsyncMock()

    async def fake_insert(coll, doc):
        inserted_docs.append(dict(doc))
        return dict(doc)

    scheduled_bg = []

    class DummyBg:
        def add_task(self, fn, *args):
            scheduled_bg.append((fn.__name__, args))

    with patch("app.services.closet_item_lifecycle.get_db", return_value=mock_db), \
         patch("app.services.closet_item_lifecycle.repos.insert", side_effect=fake_insert), \
         patch("app.services.closet_item_lifecycle.fashion_clip_service", None), \
         patch("app.services.upload_manager.UploadManager.upload_data_url", new_callable=AsyncMock, return_value="/static/uploads/raw.png"), \
         patch("app.services.thumbnails.ensure_thumbnail_and_placeholder", new_callable=AsyncMock, return_value=("thumb", "ph")), \
         patch("app.services.sync_service.broadcast_sync_event", new_callable=AsyncMock):

        doc = await save_closet_item_document(user, item_in, background_tasks=DummyBg())

    assert doc.get("clean_image_url") is None
    assert doc.get("clean_image_status") == "pending"
    assert any(name == "_run_background_matte" for name, _ in scheduled_bg)

    # Now verify encoder_pipeline refuses to promote webp into clean_image_url while pending
    mock_db_enc = MagicMock()
    mock_db_enc.closet_items.find_one = AsyncMock(
        return_value={"clean_image_url": None, "clean_image_status": "pending"}
    )
    mock_db_enc.closet_items.update_one = AsyncMock()

    with patch("app.services.encoder_pipeline.get_db", return_value=mock_db_enc), \
         patch("app.services.upload_manager.UploadManager.upload_bytes", new_callable=AsyncMock, return_value="/static/uploads/var.webp"):
        await process_image_pipeline(doc["id"], user["id"], buf.getvalue(), "image/png", buf.getvalue())

    mock_db_enc.closet_items.update_one.assert_awaited_once()
    update_ops = mock_db_enc.closet_items.update_one.call_args.args[1]
    assert "clean_image_url" not in update_ops["$set"]
