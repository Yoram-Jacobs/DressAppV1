"""Unit tests for post-flight migration orientation, human/multi-garment stripping, and splitting."""
import io
import numpy as np
import pytest
from PIL import Image

from app.services.vision.image import rotate_image_bytes
from app.services.garment_visuals import GarmentVisuals, CutoutResult
from app.services import closet_ingestion


def _make_asym_image(mode="RGB", size=(40, 60)):
    """Create an asymmetric test image (top half red, bottom half blue)."""
    img = Image.new(mode, size, (0, 0, 255, 255) if mode == "RGBA" else (0, 0, 255))
    for y in range(size[1] // 2):
        for x in range(size[0]):
            img.putpixel((x, y), (255, 0, 0, 255) if mode == "RGBA" else (255, 0, 0))
    if mode == "RGBA":
        # Give RGBA mock images a real transparent margin so is_transparent_png() passes.
        for x in range(size[0]):
            img.putpixel((x, 0), (0, 0, 0, 0))
            img.putpixel((x, size[1] - 1), (0, 0, 0, 0))
    buf = io.BytesIO()
    img.save(buf, format="PNG" if mode == "RGBA" else "JPEG", quality=95)
    return buf.getvalue()


def test_rotate_image_bytes_180_flips_top_and_bottom():
    raw = _make_asym_image(mode="RGB", size=(40, 60))
    rotated = rotate_image_bytes(raw, 180)
    im = Image.open(io.BytesIO(rotated))
    top_px = im.getpixel((20, 5))
    bot_px = im.getpixel((20, 55))
    # After 180° rotation, originally bottom blue is on top, red on bottom.
    assert top_px[2] > 200 and top_px[0] < 60
    assert bot_px[0] > 200 and bot_px[2] < 60


def test_rotate_image_bytes_90_swaps_dimensions_and_preserves_alpha():
    raw = _make_asym_image(mode="RGBA", size=(40, 60))
    rotated = rotate_image_bytes(raw, 90)
    im = Image.open(io.BytesIO(rotated))
    assert im.mode == "RGBA"
    assert im.size == (60, 40)


def test_rotate_image_bytes_0_returns_unchanged():
    raw = _make_asym_image()
    assert rotate_image_bytes(raw, 0) == raw
    assert rotate_image_bytes(raw, 45) == raw


@pytest.mark.anyio
async def test_generate_clean_cutout_disables_single_item_when_human_or_other_present(monkeypatch):
    raw = _make_asym_image(mode="RGBA", size=(60, 60))
    seen_calls = {}

    async def fake_remove_bg(_b):
        return {"image_png": raw, "provider": "mock", "faithful": True}

    def fake_apply_alpha(png_bytes, seg_mask, **kwargs):
        seen_calls["is_single_item"] = kwargs.get("is_single_item")
        seen_calls["has_human"] = kwargs.get("human_mask") is not None
        seen_calls["has_other"] = kwargs.get("other_mask") is not None
        return png_bytes

    monkeypatch.setattr("app.services.garment_visuals.remove_background", fake_remove_bg)
    monkeypatch.setattr("app.services.clothing_parser.apply_alpha_intersection", fake_apply_alpha)

    top_mask = np.zeros((60, 60), dtype=np.uint8)
    top_mask[10:35, 10:50] = 255
    bot_mask = np.zeros((60, 60), dtype=np.uint8)
    bot_mask[35:55, 15:45] = 255
    human_mask = np.zeros((60, 60), dtype=np.uint8)
    human_mask[0:10, 20:40] = 255

    parsed = [
        {"label": "upper-clothes", "category": "top", "mask": top_mask, "_human_mask_full": human_mask},
        {"label": "pants", "category": "bottom", "mask": bot_mask, "_human_mask_full": None},
    ]

    res = await GarmentVisuals.generate_clean_cutout(
        raw,
        category="Top",
        use_segformer=True,
        fit_to_card=False,
        upload=False,
        parsed_garments=parsed,
    )
    assert res.clean_image_status == "ready"
    assert seen_calls["is_single_item"] is False
    assert seen_calls["has_human"] is True
    assert seen_calls["has_other"] is True


@pytest.mark.anyio
async def test_reanalyze_analyzes_first_rotates_and_splits_secondary_idempotently(monkeypatch):
    raw = _make_asym_image(mode="RGB", size=(40, 60))
    inserted = []
    updated = []
    cutout_categories = []

    class FakeCollection:
        pass

    class FakeDB:
        closet_items = FakeCollection()

    async def fake_find_one(_col, query):
        parent_sha = query.get("parent_image_sha256")
        if parent_sha:
            for d in inserted:
                if d.get("parent_image_sha256") == parent_sha:
                    return d
        return None

    async def fake_insert(_col, doc):
        inserted.append(doc)

    async def fake_update(_col, flt, doc):
        updated.append((flt, doc))

    async def fake_reader(_url):
        return raw

    async def fake_parse_garments(_b):
        top_mask = np.zeros((60, 40), dtype=np.uint8)
        top_mask[10:35, 5:35] = 255
        bot_mask = np.zeros((60, 40), dtype=np.uint8)
        bot_mask[35:55, 8:32] = 255
        human_mask = np.zeros((60, 40), dtype=np.uint8)
        human_mask[0:10, 12:28] = 255
        return [
            {"label": "upper-clothes", "category": "top", "mask": top_mask, "_human_mask_full": human_mask},
            {"label": "shorts", "category": "bottom", "mask": bot_mask, "_human_mask_full": None},
        ]

    async def fake_cutout(*_args, **kwargs):
        cutout_categories.append(kwargs.get("category"))
        return CutoutResult(clean_image_url="https://example.com/cutout.png", clean_image_status="ready")

    async def fake_upload(*_args, **_kwargs):
        return "https://example.com/rotated_orig.jpg"

    class FakeVision:
        async def analyze(self, img_bytes, **_kwargs):
            if len(cutout_categories) == 0:
                return {
                    "name": "Red Graphic T-Shirt",
                    "title": "Red Graphic T-Shirt",
                    "category": "Top",
                    "sub_category": "T-Shirt",
                    "item_type": "T-Shirt",
                    "rotation_degrees": 180,
                    "is_clothing": True,
                }
            return {
                "name": "Grey Chino Shorts",
                "title": "Grey Chino Shorts",
                "category": "Bottom",
                "sub_category": "Shorts",
                "item_type": "Shorts",
                "rotation_degrees": 0,
                "is_clothing": True,
            }

    monkeypatch.setattr(closet_ingestion.repos, "find_one", fake_find_one)
    monkeypatch.setattr(closet_ingestion.repos, "insert", fake_insert)
    monkeypatch.setattr(closet_ingestion.repos, "update", fake_update)
    monkeypatch.setattr("app.services.clothing_parser.parse_garments", fake_parse_garments)
    monkeypatch.setattr(GarmentVisuals, "generate_clean_cutout", fake_cutout)
    monkeypatch.setattr(GarmentVisuals, "upload_visual_url", fake_upload)

    item = {
        "id": "item-1",
        "user_id": "u-1",
        "brand": "Whering",
        "category": "Top",
        "original_image_url": "https://example.com/whering-1.jpg",
        "clean_image_url": None,
    }
    user = {"id": "u-1", "preferred_language": "en"}

    # First pass: rotates 180°, updates primary, splits secondary shorts
    res1 = await closet_ingestion.reanalyze_items_batch(
        FakeDB(),
        [item],
        user,
        vision_service=FakeVision(),
        read_bytes_fn=fake_reader,
        matte_missing_clean=True,
        split_multi_garments=True,
    )
    assert res1["imported"] == 2
    assert len(updated) == 1
    assert updated[0][1]["original_image_url"] == "https://example.com/rotated_orig.jpg"
    assert updated[0][1]["clean_image_url"] == "https://example.com/cutout.png"
    assert len(inserted) == 1
    assert inserted[0]["category"] == "Bottom"
    assert inserted[0]["parent_image_sha256"]

    # Second pass: idempotent, does NOT insert duplicate secondary shorts
    cutout_categories.clear()
    await closet_ingestion.reanalyze_items_batch(
        FakeDB(),
        [item],
        user,
        vision_service=FakeVision(),
        read_bytes_fn=fake_reader,
        matte_missing_clean=True,
        force_rematte=True,
        split_multi_garments=True,
    )
    assert len(inserted) == 1
