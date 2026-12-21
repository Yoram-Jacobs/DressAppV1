import pytest
import numpy as np
from app.services import closet_service

def test_bytes_from_data_url():
    # Valid data URL
    data_url = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    res = closet_service.bytes_from_data_url(data_url)
    assert res is not None
    assert isinstance(res, bytes)

    # Invalid URL
    assert closet_service.bytes_from_data_url("invalid-url") is None


def test_pick_segformer_mask_for_category():
    # Mock mask
    mock_mask = np.ones((10, 10), dtype=np.uint8)
    garments = [
        {"category": "top", "mask": mock_mask, "_human_mask_full": mock_mask},
        {"category": "bottom", "mask": np.zeros((10, 10), dtype=np.uint8), "_human_mask_full": None}
    ]

    # Matching category
    mask, human_mask = closet_service.pick_segformer_mask_for_category(garments, "top")
    assert mask is not None
    assert np.array_equal(mask, mock_mask)

    # Fallback to largest mask
    mask, human_mask = closet_service.pick_segformer_mask_for_category(garments, "invalid_category")
    assert mask is not None
    assert np.array_equal(mask, mock_mask)

    # Accessories and headwear must return (None, None) to prevent SegFormer fragmentation
    for acc_cat in ("Accessories", "accessory", "belt", "bag", "headwear"):
        acc_mask, acc_human = closet_service.pick_segformer_mask_for_category(garments, acc_cat)
        assert acc_mask is None, f"{acc_cat} must not return a SegFormer mask"
        assert acc_human is None, f"{acc_cat} must not return a human mask"

def test_safe_analysis():
    # Valid fields
    parsed = {"title": "Red Dress", "category": "Full Body"}
    res = closet_service.safe_analysis(parsed)
    assert res["title"] == "Red Dress"
    assert res["category"] == "Full Body"
    # Verify defaults are set
    assert res["pattern"] == "solid"
    assert res["gender"] == "unisex"

    # Invalid fields fallback (trigger validation error with incorrect type for colors)
    res_fail = closet_service.safe_analysis({"title": "Test Title", "colors": "not-a-list"})
    assert res_fail["title"] == "Test Title"

    res_fail_no_title = closet_service.safe_analysis({"colors": "not-a-list"})
    assert res_fail_no_title["title"] == "Unnamed garment"


@pytest.mark.anyio
async def test_run_background_retail_matte_and_analyze_downloads_and_delegates(monkeypatch):
    from unittest.mock import AsyncMock

    calls = {}

    async def fake_read(url: str):
        calls["url"] = url
        return b"raw-img-bytes"

    async def fake_matte_and_analyze(item_id, raw_bytes, category, locked_fields, language=None, user_gender=None):
        calls["args"] = (item_id, raw_bytes, category, locked_fields, language, user_gender)

    monkeypatch.setattr(closet_service, "read_image_bytes_from_url", fake_read)
    monkeypatch.setattr(closet_service, "run_background_matte_and_analyze", fake_matte_and_analyze)

    await closet_service.run_background_retail_matte_and_analyze(
        "item-1",
        "https://example.com/jacket.jpg",
        "Outerwear",
        ["brand", "size"],
        language="he",
        user_gender="men",
    )

    assert calls["url"] == "https://example.com/jacket.jpg"
    assert calls["args"] == ("item-1", b"raw-img-bytes", "Outerwear", ["brand", "size"], "he", "men")


@pytest.mark.anyio
async def test_run_background_retail_matte_and_analyze_marks_failed_on_download_error(monkeypatch):
    from unittest.mock import AsyncMock, MagicMock

    fake_coll = MagicMock()
    fake_coll.update_one = AsyncMock()
    fake_db = MagicMock()
    fake_db.closet_items = fake_coll

    monkeypatch.setattr(closet_service, "read_image_bytes_from_url", AsyncMock(return_value=None))
    monkeypatch.setattr(closet_service, "get_db", lambda: fake_db)

    await closet_service.run_background_retail_matte_and_analyze(
        "item-2",
        "https://example.com/missing.jpg",
        "Top",
        ["brand"],
    )

    fake_coll.update_one.assert_awaited_once()
    args = fake_coll.update_one.call_args.args
    assert args[0] == {"id": "item-2"}
    assert args[1]["$set"]["clean_image_status"] == "failed"
