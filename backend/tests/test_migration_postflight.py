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

    async def fake_remove_bg(_b, **_kwargs):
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


@pytest.mark.anyio
async def test_generate_clean_cutout_preserves_source_alpha_without_rembg(monkeypatch):
    raw = _make_asym_image(mode="RGBA", size=(60, 60))
    rembg_called = False

    async def fail_remove_bg(_b, **_kwargs):
        nonlocal rembg_called
        rembg_called = True
        raise AssertionError("rembg should not run on clean already-transparent source alpha")

    monkeypatch.setattr("app.services.garment_visuals.remove_background", fail_remove_bg)
    res = await GarmentVisuals.generate_clean_cutout(
        raw,
        category="Footwear",
        use_segformer=False,
        fit_to_card=False,
        upload=False,
    )
    assert res.clean_image_status == "ready"
    assert res.provider == "source_alpha"
    assert rembg_called is False


@pytest.mark.anyio
async def test_generate_clean_cutout_footwear_ignores_hallucinated_skirt_other_mask(monkeypatch):
    raw = _make_asym_image(mode="RGBA", size=(60, 60))
    apply_called = False

    def fake_apply_alpha(png_bytes, _seg_mask, **_kwargs):
        nonlocal apply_called
        apply_called = True
        return png_bytes

    monkeypatch.setattr("app.services.clothing_parser.apply_alpha_intersection", fake_apply_alpha)

    shoe_mask = np.zeros((60, 60), dtype=np.uint8)
    shoe_mask[30:55, 25:55] = 255
    skirt_mask = np.zeros((60, 60), dtype=np.uint8)
    skirt_mask[10:40, 10:40] = 255

    parsed = [
        {"label": "vest", "category": "top", "mask": skirt_mask, "has_human_head": False, "has_human_skin": True, "_human_mask_full": None},
        {"label": "Shoes", "category": "footwear", "mask": shoe_mask, "has_human_head": False, "has_human_skin": True, "_human_mask_full": None},
    ]

    res = await GarmentVisuals.generate_clean_cutout(
        raw,
        category="Footwear",
        use_segformer=True,
        fit_to_card=False,
        upload=False,
        parsed_garments=parsed,
    )
    assert res.clean_image_status == "ready"
    assert apply_called is False


def test_strip_flatlay_dark_backdrop_ignores_light_blue_jeans():
    im = Image.new("RGBA", (120, 160), (0, 0, 0, 0))
    # Shaded light-blue denim border & washed bright thigh
    for y in range(15, 145):
        for x in range(25, 95):
            im.putpixel((x, y), (125, 140, 162, 255))
    for y in range(30, 120):
        for x in range(35, 85):
            im.putpixel((x, y), (175, 192, 212, 255))
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    raw = buf.getvalue()
    assert GarmentVisuals.strip_flatlay_dark_backdrop(raw, category="Bottom") == raw


def test_strip_flatlay_dark_backdrop_removes_grey_towel_keeps_white_shirt():
    # Outer transparent margin, dark grey towel (90,90,90), bright white shirt center (245,245,245)
    im = Image.new("RGBA", (120, 160), (0, 0, 0, 0))
    for y in range(10, 150):
        for x in range(10, 110):
            im.putpixel((x, y), (90, 90, 90, 255))
    for y in range(35, 115):
        for x in range(30, 90):
            im.putpixel((x, y), (245, 245, 245, 255))
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    out_bytes = GarmentVisuals.strip_flatlay_dark_backdrop(buf.getvalue(), category="Top")
    out = Image.open(io.BytesIO(out_bytes)).convert("RGBA")
    # Towel corner must be transparent; white shirt center must stay opaque.
    assert out.getpixel((15, 15))[3] == 0
    assert out.getpixel((60, 75))[3] == 255


def test_strip_flatlay_dark_backdrop_leaves_black_shirt_alone():
    im = Image.new("RGBA", (120, 160), (0, 0, 0, 0))
    for y in range(15, 145):
        for x in range(15, 105):
            im.putpixel((x, y), (25, 25, 25, 255))
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    raw = buf.getvalue()
    assert GarmentVisuals.strip_flatlay_dark_backdrop(raw, category="Top") == raw


def test_should_split_multi_garment_rejects_standalone_footwear():
    shoe_mask = np.zeros((100, 100), dtype=np.uint8)
    shoe_mask[40:80, 40:90] = 255
    skirt_mask = np.zeros((100, 100), dtype=np.uint8)
    skirt_mask[10:70, 10:60] = 255
    segs = [
        {"label": "skirt", "category": "bottom", "mask": skirt_mask, "has_human_head": False, "has_human_skin": False, "_human_mask_full": None},
        {"label": "Shoes", "category": "footwear", "mask": shoe_mask, "has_human_head": False, "has_human_skin": False, "_human_mask_full": None},
    ]
    assert closet_ingestion._should_split_multi_garment(segs, primary_category="Footwear") is False
    assert closet_ingestion._should_split_multi_garment(segs, primary_category="Top") is False


def test_migration_dedup_and_alpha_preservation():
    from app.api.v1.closet.migration import _is_migration_duplicate, _normalize_crop_bytes

    known = [{"sha": "sha1", "phash": "0000000000000000", "color_sig": "101010101010101010101010", "remote_url": "https://cdn.example/a.png"}]
    # Exact remote URL matches
    assert _is_migration_duplicate(sha="sha2", phash="ffffffffffffffff", color_sig=None, remote_url="https://cdn.example/a.png", known_fps=known) is True
    # Hamming 4 (previously falsely skipped at threshold=5!) must NOT collide
    assert _is_migration_duplicate(sha="sha2", phash="000000000000000f", color_sig="101010101010101010101010", remote_url="https://cdn.example/b.png", known_fps=known) is False
    # Alpha preservation on RGBA PNG normalization
    rgba_raw = _make_asym_image(mode="RGBA", size=(60, 60))
    norm_bytes, _ = _normalize_crop_bytes(rgba_raw)
    assert Image.open(io.BytesIO(norm_bytes)).mode == "RGBA"


def test_is_truncated_split_mask_rejects_edge_slivers():
    # Bottom-truncated cargo shorts (24% height at bottom edge)
    m_shorts = np.zeros((1000, 1000), dtype=np.uint8)
    m_shorts[759:998, 307:705] = 255
    assert closet_ingestion._is_truncated_split_mask(m_shorts, "Bottom") is True

    # Thin horizontal hem/collar strip ("White Leather Belt")
    m_strip = np.zeros((1000, 1000), dtype=np.uint8)
    m_strip[19:109, 73:917] = 255
    assert closet_ingestion._is_truncated_split_mask(m_strip, "Top") is True

    # Full-height pants mask should be kept
    m_full = np.zeros((1000, 1000), dtype=np.uint8)
    m_full[40:820, 160:820] = 255
    assert closet_ingestion._is_truncated_split_mask(m_full, "Bottom") is False


def test_strip_flatlay_dark_backdrop_removes_collar_shadow_and_graphic_towel():
    # 1. White polo with dark charcoal shadow rectangle behind top collar
    im1 = Image.new("RGBA", (120, 160), (0, 0, 0, 0))
    for y in range(15, 60):
        for x in range(20, 100):
            im1.putpixel((x, y), (45, 45, 45, 255))
    for y in range(35, 145):
        for x in range(20, 100):
            im1.putpixel((x, y), (195, 195, 195, 255))
    b1 = io.BytesIO()
    im1.save(b1, format="PNG")
    out1 = Image.open(io.BytesIO(GarmentVisuals.strip_flatlay_dark_backdrop(b1.getvalue(), category="Top"))).convert("RGBA")
    assert out1.getpixel((25, 20))[3] == 0
    assert out1.getpixel((60, 100))[3] == 255

    # 2. White graphic tee (red/black card graphic in center) on dark grey towel
    im2 = Image.new("RGBA", (120, 160), (0, 0, 0, 0))
    for y in range(10, 150):
        for x in range(10, 110):
            im2.putpixel((x, y), (70, 70, 70, 255))
    for y in range(60, 140):
        for x in range(25, 95):
            im2.putpixel((x, y), (190, 190, 190, 255))
    for y in range(80, 125):
        for x in range(42, 78):
            im2.putpixel((x, y), (180, 30, 30, 255))
    b2 = io.BytesIO()
    im2.save(b2, format="PNG")
    out2 = Image.open(io.BytesIO(GarmentVisuals.strip_flatlay_dark_backdrop(b2.getvalue(), category="Top"))).convert("RGBA")
    assert out2.getpixel((20, 20))[3] == 0
    assert out2.getpixel((60, 100))[3] == 255


def test_is_upside_down_top_silhouette():
    # Upside-down shirt: narrow hem on top, wide sleeves on bottom
    im_down = Image.new("RGBA", (120, 140), (0, 0, 0, 0))
    for y in range(15, 75):
        for x in range(35, 85):
            im_down.putpixel((x, y), (20, 20, 20, 255))
    for y in range(75, 118):
        for x in range(10, 110):
            im_down.putpixel((x, y), (20, 20, 20, 255))
    bd = io.BytesIO()
    im_down.save(bd, format="PNG")
    assert closet_ingestion._is_upside_down_top_silhouette(bd.getvalue(), "Top") is True

    # Upright shirt: wide sleeves on top, narrow hem on bottom
    im_up = im_down.rotate(180)
    bu = io.BytesIO()
    im_up.save(bu, format="PNG")
    assert closet_ingestion._is_upside_down_top_silhouette(bu.getvalue(), "Top") is False


def test_strip_flatlay_dark_backdrop_drops_disconnected_dark_towel_island():
    im = Image.new("RGBA", (140, 160), (0, 0, 0, 0))
    # Bright white crewneck tee on right
    for y in range(25, 135):
        for x in range(55, 125):
            im.putpixel((x, y), (190, 190, 190, 255))
    # Large disconnected dark charcoal towel scrap on left
    for y in range(20, 140):
        for x in range(10, 42):
            im.putpixel((x, y), (25, 25, 25, 255))
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    out = Image.open(io.BytesIO(GarmentVisuals.strip_flatlay_dark_backdrop(buf.getvalue(), category="Top"))).convert("RGBA")
    assert out.getpixel((25, 80))[3] == 0
    assert out.getpixel((90, 80))[3] == 255
