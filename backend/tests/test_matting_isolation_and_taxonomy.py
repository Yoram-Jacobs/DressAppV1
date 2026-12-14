import io
import numpy as np
from PIL import Image
import pytest

from app.services.background_matting import drop_disconnected_islands, strip_hanger_hook
from app.services.clothing_parser import apply_alpha_intersection
from app.services.vision.validation import (
    _enforce_segformer_category,
    _sanitize_cross_category_contamination,
)


def test_strip_hanger_hook():
    """Verify strip_hanger_hook zeroes out the narrow hanger hook stalk above shoulders."""
    arr = np.zeros((300, 300, 4), dtype=np.uint8)
    # 12px wide hanger hook from y=20 to y=70 (x=144..156)
    arr[20:70, 144:156] = [200, 200, 200, 255]
    # Garment shoulders 180px wide from y=70 to y=250 (x=60..240)
    arr[70:250, 60:240] = [220, 180, 140, 255]

    im = Image.fromarray(arr, "RGBA")
    cleaned = strip_hanger_hook(im)
    out_arr = np.array(cleaned)

    # Hook must be wiped out
    assert (out_arr[20:65, 144:156, 3] == 0).all()
    # Garment body must be intact
    assert (out_arr[75:240, 65:235, 3] == 255).all()


def test_drop_disconnected_islands_plant_leaf():
    """Verify drop_disconnected_islands drops secondary plant leaf clutter near garment."""
    arr = np.zeros((400, 400, 4), dtype=np.uint8)
    # Dominant garment: 200x200 = 40,000 px
    arr[100:300, 100:300] = [100, 150, 200, 255]
    # Plant leaf on left: 30x30 = 900 px (2.25% of dominant mass), 30px away from garment
    arr[180:210, 40:70] = [50, 180, 50, 255]

    im = Image.fromarray(arr, "RGBA")
    cleaned = drop_disconnected_islands(im, min_area_ratio=0.05)
    out_arr = np.array(cleaned)

    # Plant leaf must be zeroed out
    assert (out_arr[180:210, 40:70, 3] == 0).all()
    # Garment must be 100% preserved
    assert (out_arr[100:300, 100:300, 3] == 255).all()


def test_apply_alpha_intersection_isolates_single_item():
    """Verify apply_alpha_intersection on single items trims apex hanger and outside plants."""
    # rembg output: garment + plant leaf on left + hanger hook on top
    rembg_arr = np.zeros((400, 400, 4), dtype=np.uint8)
    rembg_arr[100:300, 100:300] = [240, 230, 210, 255] # Garment
    rembg_arr[180:220, 20:60] = [30, 150, 40, 255]     # Plant
    rembg_arr[30:100, 195:205] = [180, 180, 180, 255]  # Hanger hook

    buf = io.BytesIO()
    Image.fromarray(rembg_arr, "RGBA").save(buf, format="PNG")
    matted_bytes = buf.getvalue()

    # SegFormer mask: strictly sees the garment (100:300, 100:300)
    seg_mask = np.zeros((400, 400), dtype=np.uint8)
    seg_mask[100:300, 100:300] = 255

    res = apply_alpha_intersection(
        matted_bytes,
        seg_mask,
        category="top",
        label="sweater",
        is_single_item=True,
    )
    assert res is not None
    res_im = Image.open(io.BytesIO(res)).convert("RGBA")
    res_arr = np.array(res_im)

    # Outside plant leaf must be eliminated
    assert (res_arr[180:220, 20:60, 3] == 0).all()
    # Hanger hook above apex must be eliminated
    assert (res_arr[30:95, 195:205, 3] == 0).all()
    # Garment interior must be preserved
    assert (res_arr[120:280, 120:280, 3] > 0).all()


def test_hanger_induced_polo_misclassification_auto_correction():
    """Verify hanger-induced polo misclassification is corrected to knit fringe poncho."""
    analysis = {
        "category": "Accessories",
        "sub_category": "חולצת פולו",
        "item_type": "חולצת פולו קלאסי",
        "name": "חולצת פולו שמנת",
        "title": "חולצת פולו שמנת",
        "caption": "חולצת פולו אלגנטית סרוגה עם פרנזים.",
        "colors": [{"name": "שמנת", "pct": 100}],
        "tags": ["סריג", "פרנזים", "פולו"],
    }
    _sanitize_cross_category_contamination(analysis, language="he")

    assert analysis["category"] == "Outerwear"
    assert "פונצ" in analysis["sub_category"] or "שכמי" in analysis["sub_category"]
    assert "פונצ'ו סרוג" in analysis["name"]
    assert analysis["_category_overridden_by"] == "hanger-polo-to-poncho"


def test_category_integrity_polo_cannot_be_accessories():
    """Verify category integrity guard prevents polo shirt / tops from having category='Accessories'."""
    analysis = {
        "category": "Accessories",
        "sub_category": "חולצת פולו",
        "item_type": "חולצת פולו קלאסי",
        "name": "חולצת פולו",
        "title": "חולצת פולו",
        "caption": "חולצת פולו איכותית.",
    }
    _sanitize_cross_category_contamination(analysis, language="he")

    assert analysis["category"] == "Top"


def test_enforce_segformer_category_preserves_upper_apparel():
    """Verify SegFormer accessory kind does not override LLM top/polo/poncho to Accessories."""
    analysis = {
        "category": "Top",
        "sub_category": "חולצת פולו",
        "item_type": "חולצת פולו קלאסי",
        "name": "חולצת פולו",
        "title": "חולצת פולו",
    }
    # SegFormer predicted scarf (kind="accessory")
    res = _enforce_segformer_category(
        analysis,
        segformer_kind="accessory",
        label="scarf",
        is_single_item=True,
        language="he",
    )
    assert res is not None
    # Category must remain Top, NEVER overridden to Accessories
    assert res["category"] == "Top"


def test_wearable_taxonomy_rescues_gloves_and_rejects_bottles():
    """Shared wearable_taxonomy helper rescues misflagged gloves/scarves but never non-clothing objects."""
    from app.services.vision.wearable_taxonomy import (
        _has_non_clothing_object,
        _rescue_misflagged_wearable,
    )

    glove_doc = {
        "title": "כפפות ספורט אפורות",
        "name": "כפפות ספורט",
        "sub_category": "gloves",
        "item_type": "winter gloves",
        "is_clothing": False,
        "category": "non-clothing",
    }
    assert _rescue_misflagged_wearable(glove_doc, language="he") is True
    assert glove_doc["is_clothing"] is True
    assert glove_doc["category"] == "Accessories"

    bottle_doc = {
        "title": "Water Bottle",
        "name": "Stainless Water Flask",
        "is_clothing": False,
        "category": "non-clothing",
    }
    assert _has_non_clothing_object("water bottle") is True
    assert _rescue_misflagged_wearable(bottle_doc, language="en") is False
    assert bottle_doc["is_clothing"] is False


def test_strip_hanger_hook_preserves_headwear_and_offcenter_loop():
    """Verify off-center hat hanging loops and headwear items are not clipped by strip_hanger_hook."""
    arr = np.zeros((300, 300, 4), dtype=np.uint8)
    # Hat body: x=50..250, y=90..260 (bbox_w=200 -> center 35%..65% is x=120..180)
    arr[90:260, 50:250] = [190, 175, 155, 255]
    # Off-center hanging loop on left crown: x=75..85, y=45..90
    arr[45:90, 75:85] = [180, 165, 145, 255]

    im = Image.fromarray(arr, "RGBA")

    out_default = np.array(strip_hanger_hook(im))
    assert (out_default[50:88, 75:85, 3] == 255).all(), "Off-center hanging loop must be preserved"

    out_headwear = np.array(strip_hanger_hook(im, category="headwear"))
    assert (out_headwear[50:88, 75:85, 3] == 255).all(), "Headwear category must bypass strip_hanger_hook"


def test_apply_alpha_intersection_preserves_hat_top_crown_strap():
    """Verify vertical dark-taupe crown straps and wide tops are preserved on single items."""
    H, W = 200, 200
    arr = np.zeros((H, W, 4), dtype=np.uint8)
    # Wide crown / top strap extending above SegFormer's coarse apex (rows 20..40, cols 60..140)
    arr[20:170, 45:155] = [210, 195, 175, 255]
    # Vertical dark-taupe crown strap inside upper zone (rows 45..70, cols 95..105)
    arr[45:70, 95:105] = [68, 59, 50, 255]

    buf = io.BytesIO()
    Image.fromarray(arr, "RGBA").save(buf, format="PNG")
    matted_bytes = buf.getvalue()

    # SegFormer misclassified back view as dress with coarse apex at y=42 and low confidence on strap
    seg_mask = np.zeros((H, W), dtype=np.uint8)
    seg_mask[42:170, 45:155] = 220
    seg_mask[42:75, 92:108] = 50

    res = apply_alpha_intersection(
        matted_bytes,
        seg_mask,
        category="dress",
        label="dress",
        is_single_item=True,
    )
    assert res is not None
    out_alpha = np.array(Image.open(io.BytesIO(res)).convert("RGBA"))[:, :, 3]
    assert (out_alpha[22:38, 65:135] == 255).all(), "Wide crown above coarse apex must be preserved"
    assert (out_alpha[48:68, 97:103] == 255).all(), "Vertical dark-taupe strap must not be excised as wood hanger"


def test_detect_human_presence_rejects_overlapping_single_item_split():
    """Verify _detect_human_presence does not treat a single item split into overlapping top+shorts as a human."""
    from app.services.vision.geometry import _detect_human_presence

    overlapping_hat_split = [
        {"category": "top", "label": "Upper-clothes", "bbox": [120, 150, 860, 840]},
        {"category": "bottom", "label": "Pants", "bbox": [140, 160, 880, 830]},
    ]
    assert _detect_human_presence(overlapping_hat_split) is False

    real_outfit_stack = [
        {"category": "top", "label": "Upper-clothes", "bbox": [120, 300, 480, 700]},
        {"category": "bottom", "label": "Pants", "bbox": [460, 310, 900, 690]},
    ]
    assert _detect_human_presence(real_outfit_stack) is True


def test_hijab_reclassified_from_scarf_to_headwear_and_abaya_preserved():
    """Hijab cues in caption/title normalize Scarves -> Headwear/Hijab without hijacking an Abaya dress or plain scarf."""
    from app.services.vision.validation import _coerce_single_garment

    raw_hijab = {
        "is_clothing": True,
        "name": "Burgundy Lace Trimmed Chiffon Scarf",
        "title": "Burgundy Lace Trimmed Chiffon Scarf",
        "caption": "A elegant burgundy chiffon hijab featuring delicate lace trim.",
        "category": "Accessories",
        "sub_category": "Scarves & Wraps",
        "item_type": "Scarves",
        "colors": [{"name": "Burgundy", "pct": 100}],
        "tags": ["chiffon", "lace", "modest"],
    }
    coerced = _coerce_single_garment(dict(raw_hijab))
    assert coerced["category"] == "Accessories"
    assert coerced["sub_category"] == "Headwear"
    assert coerced["item_type"] == "Hijab"
    assert coerced["name"] == "Burgundy Lace Trimmed Chiffon Hijab"
    assert coerced["title"] == "Burgundy Lace Trimmed Chiffon Hijab"
    assert coerced.get("dress_code") == "traditional"
    assert coerced.get("tradition") == "Islamic"

    enforced = _enforce_segformer_category(
        dict(raw_hijab),
        segformer_kind="headwear",
        label="hijab",
        is_single_item=False,
        language="en",
    )
    assert enforced is not None
    assert enforced["category"] == "Accessories"
    assert enforced["sub_category"] == "Headwear"
    assert enforced["item_type"] == "Hijab"
    assert "Hijab" in enforced["name"]
    assert enforced.get("dress_code") == "traditional"
    assert enforced.get("tradition") == "Islamic"

    sheila_hijab = _coerce_single_garment({
        "is_clothing": True,
        "name": "Black Jersey Hijab",
        "title": "Black Jersey Hijab",
        "caption": "A sleek black jersey instant hijab for everyday wear.",
        "category": "Accessories",
        "sub_category": "Headwear",
        "item_type": "Hijab / Sheila",
        "colors": [{"name": "Black", "pct": 100}],
    })
    assert sheila_hijab.get("dress_code") == "traditional"
    assert sheila_hijab.get("tradition") == "Islamic"

    # Plain neck scarf without hijab/headscarf keywords stays Scarves & Wraps
    plain_scarf = _coerce_single_garment({
        "is_clothing": True,
        "name": "Burgundy Wool Knit Scarf",
        "title": "Burgundy Wool Knit Scarf",
        "caption": "Soft burgundy wool winter scarf with fringed ends.",
        "category": "Accessories",
        "sub_category": "Scarves & Wraps",
        "item_type": "Scarf",
        "colors": [{"name": "Burgundy", "pct": 100}],
        "tags": ["wool", "winter"],
    })
    assert plain_scarf["sub_category"] == "Scarves & Wraps"
    assert plain_scarf["item_type"] == "Scarf"

    # Full-body Abaya whose styling note mentions a hijab stays Full Body (dress)
    abaya = _enforce_segformer_category(
        {
            "is_clothing": True,
            "name": "Black Ribbed Abaya",
            "title": "Black Ribbed Abaya",
            "caption": "Long black ribbed abaya styled with a matching hijab.",
            "category": "Full Body",
            "sub_category": "Abaya",
            "item_type": "Abaya",
        },
        segformer_kind="dress",
        label="dress",
        is_single_item=False,
        language="en",
    )
    assert abaya is not None
    assert abaya["category"] == "Full Body"
    assert abaya["item_type"] == "Abaya"
