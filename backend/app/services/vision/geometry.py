from __future__ import annotations
import logging
logger = logging.getLogger(__name__)

from typing import Any



_BBOX_PADDING_PCT = 0.04  # relative padding around each detected bbox
# Patch 12j (May 2026) — per-category asymmetric bbox padding. The
# flat 4 % budget above is now the BACKWARD-COMPAT default for callers
# that don't pass a category. When category is known we use a
# per-edge ``(top, right, bottom, left)`` tuple so:
#
#   * The torso boundary (waistline = top's bottom edge + bottom's top
#     edge) gets 0.5 % padding — just enough to avoid Pillow rounding
#     glitches but tight enough that the adjacent garment never makes
#     it into the crop frame.
#   * The ankle boundary (bottom's bottom edge + footwear's top edge)
#     gets the same 0.5 % treatment.
#   * "Free" edges (top's collar/face, dress's neckline, footwear's
#     ground side, hat's free top) keep a generous 3-4 % so puffy
#     cuffs / boot heels / floppy brims aren't clipped.
#
# This is the second half of the "tighten the margin" fix. Patch 12i
# tightened the SegFormer alpha dilation per-category; this patch
# tightens the BBOX CROP itself per-category, which is the more
# important defence because the dilation can only work with pixels
# that survived the bbox crop. On the May 2026 outfit screenshot
# (blouse + skirt + thigh-high boots) the previous 4 % bottom padding
# on the blouse bbox dragged 4 % × ~1500 px = 60 px of skirt into the
# blouse crop; SegFormer flagged those pixels as "not Upper-clothes"
# and the dilated intersection still admitted them because rembg
# kept them as foreground (it was after all part of the original
# matte). Tightening the bottom edge to 0.5 % (≈ 7 px) makes the
# bbox stop AT the waistline; the skirt never enters the frame.
_BBOX_PAD_TRBL_BY_CATEGORY: dict[str, tuple[float, float, float, float]] = {
    # Top / Outerwear-like upper garment: face-side loose, waistline
    # tight. Sides slightly tight too (avoid pulling in adjacent
    # hands / bags).
    #
    # Patch 12k (May 2026, "one more twink") — bottom edge bumped
    # from +0.5 % to **-1.5 %**, i.e. the crop now ends 1.5 % INSIDE
    # the SegFormer-derived bbox at the waistline. The 0.5 % positive
    # margin from Patch 12j wasn't enough on the May 2026 test photo:
    # the SegFormer mask itself was over-claiming a few percent of
    # waistband/skirt-top pixels as "Upper-clothes", so the bbox was
    # already too tall before any padding was added. Negative padding
    # bites INTO the bbox and trims that over-claim. The real blouse
    # body still survives because morphological closing in
    # ``_postprocess_mask`` is uniform — the outer 1.5 % of mask
    # pixels are the noisy/uncertain ones; the dominant garment body
    # is well inside.
    #
    # Patch 12l (May 2026, "delicate borderline") — bottom edge
    # dialled another 1.0 pp to **-2.5 %**. The 12k value left a
    # faint dark rim of skirt-waistband on the blouse card in the
    # May 2026 test photo because the SegFormer over-claim there
    # was ~2 % of frame height (turtleneck blouse with a fitted
    # bottom hem worn over a high-waisted skirt — the
    # blouse-skirt transition was a single high-contrast pixel
    # line that SegFormer happily classified either way). Going
    # from -1.5 % to -2.5 % erases the rim without cropping into
    # the actual blouse hem (the garment body has another ~5 %+
    # of vertical breathing room below before the SegFormer
    # confidence drops). Skirt + footwear cards untouched —
    # they were already clean per the user screenshot.
    # Safe, positive bounding-box margins (GarmentVision spec):
    # Never use negative padding that clips waistbands, hems, collars, or footwear.
    "top":        (0.04, 0.04, 0.03, 0.04),
    "bottom":     (0.01, 0.04, 0.005, 0.04),
    "dress":      (0.04, 0.04, 0.03, 0.04),
    "fullbody":   (0.04, 0.04, 0.03, 0.04),
    "full body":  (0.04, 0.04, 0.03, 0.04),
    "outerwear":  (0.04, 0.04, 0.03, 0.04),
    "footwear":   (0.12, 0.06, 0.04, 0.06),
    "headwear":   (0.04, 0.04, 0.03, 0.04),
    "accessory":  (0.03, 0.04, 0.03, 0.04),
    "accessories": (0.03, 0.04, 0.03, 0.04),
    "sunglasses": (0.04, 0.04, 0.04, 0.04),
    "glasses":    (0.04, 0.04, 0.04, 0.04),
    "eyewear":    (0.04, 0.04, 0.04, 0.04),
    "underwear":  (0.03, 0.03, 0.03, 0.03),
}
_BBOX_PAD_TRBL_DEFAULT = (
    _BBOX_PADDING_PCT, _BBOX_PADDING_PCT,
    _BBOX_PADDING_PCT, _BBOX_PADDING_PCT,
)


def _resolve_bbox_pad_trbl_for_category(
    category: str | None,
) -> tuple[float, float, float, float]:
    """Look up the per-category bbox padding as ``(top, right, bottom, left)``.

    Case-insensitive, whitespace-insensitive. Falls back to
    ``_BBOX_PAD_TRBL_DEFAULT`` (4 % all-around — the original Patch 12
    budget) when the category is missing or not in the table.
    """
    if not category:
        return _BBOX_PAD_TRBL_DEFAULT
    key = str(category).strip().lower()
    if not key:
        return _BBOX_PAD_TRBL_DEFAULT
    if any(w in key for w in ("sunglass", "glasses", "eyewear")):
        return (0.02, 0.03, 0.02, 0.03)
    if key in _BBOX_PAD_TRBL_BY_CATEGORY:
        return _BBOX_PAD_TRBL_BY_CATEGORY[key]
    key_collapsed = key.replace(" ", "")
    return _BBOX_PAD_TRBL_BY_CATEGORY.get(key_collapsed, _BBOX_PAD_TRBL_DEFAULT)


_MIN_CROP_AREA_PCT = 0.008  # ignore detections smaller than ~1% of the frame
# Short-edge floor for crop output, expressed as a PER-CATEGORY
# percentage of the source image's short edge. Pixel-based floors
# (the old 96 px hard minimum) silently dropped legitimate small
# garments on low-resolution phone uploads (footwear on a 550 px
# photo has a short edge of ~50-80 px, well below 96 px), AND were
# blind to aspect ratio. Percent-only thresholds adapt cleanly to
# any source resolution and orientation.
#
# Calibration: on a typical full-body editorial photo at 550-832 px
# short edge, the natural in-frame short edge of each category is:
#   * top / bottom / outerwear / dress / fullbody : 30-50 % (huge)
#   * footwear                                     :  8-12 % (shoe height)
#   * headwear                                     :  8-12 % (hat height)
#   * accessory (sunglasses, belt, scarf, bag)    :  3-10 % (varies)
# The thresholds below sit comfortably below those natural sizes so
# real garments pass and only hallucinated slivers (1-2 % short
# edges with no spatial structure) get dropped.
_MIN_CROP_SHORT_EDGE_PCT_DEFAULT = 0.03
_MIN_CROP_SHORT_EDGE_PCT_BY_CATEGORY: dict[str, float] = {
    "top":        0.04,
    "bottom":     0.04,
    "dress":      0.04,
    "fullbody":   0.04,
    "full body":  0.04,
    "outerwear":  0.04,
    "footwear":   0.03,
    "headwear":   0.03,
    "accessory":  0.02,
}


def _resolve_min_short_edge_pct_for_category(
    category: str | None,
) -> float:
    """Look up the per-category short-edge percent floor.

    Defaults to ``_MIN_CROP_SHORT_EDGE_PCT_DEFAULT`` when the
    category is unknown / empty. Category strings are case-folded
    and stripped before lookup.
    """
    if not category:
        return _MIN_CROP_SHORT_EDGE_PCT_DEFAULT
    key = str(category).strip().lower()
    return _MIN_CROP_SHORT_EDGE_PCT_BY_CATEGORY.get(
        key, _MIN_CROP_SHORT_EDGE_PCT_DEFAULT,
    )


_NMS_IOU_THRESHOLD = 0.35  # two boxes with IoU above this are considered duplicates
# A single bbox covering at least this fraction of the frame means the
# user uploaded an already-tight garment shot; cropping further would
# chop the item in half. We skip the crop step in that case.
# 0.45 captures the common "single garment on clean background with
# surrounding whitespace" product-shot pattern.
_SINGLE_ITEM_AREA_FRAC = 0.45
# When multiple detections all have the same "kind" AND their combined
# union bbox covers less than this fraction of the frame, they are
# almost certainly sub-parts of one already-cropped garment (collar,
# sleeve, hem, etc.). We collapse them into one whole-frame item.
_SUBPART_UNION_FRAC = 0.55


def _iou_norm(a: list[int], b: list[int]) -> float:
    """Intersection-over-union of two ``[ymin, xmin, ymax, xmax]`` boxes."""
    ay1, ax1, ay2, ax2 = a
    by1, bx1, by2, bx2 = b
    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    iw = max(0, ix2 - ix1)
    ih = max(0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0:
        return 0.0
    area_a = max(0, (ax2 - ax1)) * max(0, (ay2 - ay1))
    area_b = max(0, (bx2 - bx1)) * max(0, (by2 - by1))
    union = area_a + area_b - inter
    return float(inter) / float(union) if union > 0 else 0.0


def _containment(a: list[int], b: list[int]) -> float:
    """Fraction of the smaller box contained inside the other.

    Catches the case where the detector returns a fine-grained part box
    (e.g. a sleeve) nested inside a full-item box (e.g. the shirt).
    """
    ay1, ax1, ay2, ax2 = a
    by1, bx1, by2, bx2 = b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    iw, ih = max(0, ix2 - ix1), max(0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0:
        return 0.0
    area_a = max(1, (ax2 - ax1) * (ay2 - ay1))
    area_b = max(1, (bx2 - bx1) * (by2 - by1))
    smaller = min(area_a, area_b)
    return inter / float(smaller)


# Kind affinities so NMS still collapses near-duplicates even when the
# detector hands back slightly different labels (e.g. "shirt" + "top").
_SIMILAR_KINDS = {
    "garment": {"garment", "outerwear"},
    "outerwear": {"outerwear", "garment"},
    "footwear": {"footwear", "shoes", "boots", "sneakers"},
    "bag": {"bag"},
    "accessory": {"accessory", "jewelry"},
    "jewelry": {"jewelry", "accessory"},
}

_ACCESSORY_KINDS = {
    "accessory", "accessories", "jewelry", "bag", "belt", "scarf", "sunglasses",
    "footwear", "shoes", "sneakers", "boots", "headwear", "hat",
}


def _detect_human_presence(items: list[dict[str, Any]]) -> bool:
    """Return True if a human wearer or model is detected in the image."""
    for d in items:
        if d.get("has_human_head") or d.get("has_human_skin"):
            return True
        lbl = (d.get("label") or "").lower()
        if any(h in lbl for h in ("person", "model", "woman", "man", "human", "face", "hair", "head", "skin", "body")):
            return True

    # If any item is explicitly marked as an unworn cluster/rack, it is never a human model
    if any(d.get("_unworn_cluster_hint") for d in items):
        return False

    # Vertical anatomical arrangement of garments on a standing human model:
    # A human wearer has top strictly above bottom/shoes spanning significant vertical frame.
    tops = [d for d in items if (d.get("category") or d.get("kind") or "").lower() in ("top", "outerwear", "dress") and d.get("bbox")]
    bottoms = [d for d in items if (d.get("category") or d.get("kind") or "").lower() in ("bottom", "pants", "skirt") and d.get("bbox")]
    shoes = [d for d in items if (d.get("category") or d.get("kind") or "").lower() in ("footwear", "shoes") and d.get("bbox")]

    # Multiple side-by-side tops or bottoms or 3+ shoes indicates a rack/pile cluster, not a human wearer
    if len(tops) >= 2:
        top_xs = [(d["bbox"][1] + d["bbox"][3]) / 2.0 for d in tops]
        top_ws = [max(1, d["bbox"][3] - d["bbox"][1]) for d in tops]
        for i_a in range(len(tops)):
            for i_b in range(i_a + 1, len(tops)):
                if abs(top_xs[i_a] - top_xs[i_b]) > 0.25 * min(top_ws[i_a], top_ws[i_b]):
                    return False
    if len(bottoms) >= 2:
        bot_xs = [(d["bbox"][1] + d["bbox"][3]) / 2.0 for d in bottoms]
        bot_ws = [max(1, d["bbox"][3] - d["bbox"][1]) for d in bottoms]
        for i_a in range(len(bottoms)):
            for i_b in range(i_a + 1, len(bottoms)):
                if abs(bot_xs[i_a] - bot_xs[i_b]) > 0.25 * min(bot_ws[i_a], bot_ws[i_b]):
                    return False
    if len(shoes) >= 3:
        return False

    if tops and bottoms:
        min_top_y = min(d["bbox"][0] for d in tops)
        min_bot_y = min(d["bbox"][0] for d in bottoms)
        max_bot_y = max(d["bbox"][2] for d in bottoms)
        top_cx = (min(d["bbox"][1] for d in tops) + max(d["bbox"][3] for d in tops)) / 2.0
        bot_cx = (min(d["bbox"][1] for d in bottoms) + max(d["bbox"][3] for d in bottoms)) / 2.0
        if min_top_y < min_bot_y and (max_bot_y - min_top_y) >= 250 and abs(top_cx - bot_cx) <= 250:
            return True
    if tops and shoes:
        # Tops without bottoms and shoes separated by empty air is a rack with shoes on floor,
        # unless a long dress/jumpsuit spans down towards footwear along the body column
        dresses = [d for d in tops if (d.get("category") or d.get("kind") or "").lower() == "dress"]
        if dresses:
            min_top_y = min(d["bbox"][0] for d in dresses)
            min_shoe_y = min(d["bbox"][0] for d in shoes)
            max_shoe_y = max(d["bbox"][2] for d in shoes)
            dress_cx = (min(d["bbox"][1] for d in dresses) + max(d["bbox"][3] for d in dresses)) / 2.0
            shoe_cx = (min(d["bbox"][1] for d in shoes) + max(d["bbox"][3] for d in shoes)) / 2.0
            if min_top_y < min_shoe_y and (max_shoe_y - min_top_y) >= 350 and abs(dress_cx - shoe_cx) <= 250:
                return True
    if bottoms and shoes:
        min_bot_y = min(d["bbox"][0] for d in bottoms)
        bot_h = max(d["bbox"][2] - d["bbox"][0] for d in bottoms)
        min_shoe_y = min(d["bbox"][0] for d in shoes)
        max_shoe_y = max(d["bbox"][2] for d in shoes)
        bot_cx = (min(d["bbox"][1] for d in bottoms) + max(d["bbox"][3] for d in bottoms)) / 2.0
        shoe_cx = (min(d["bbox"][1] for d in shoes) + max(d["bbox"][3] for d in shoes)) / 2.0
        if min_bot_y <= 400 and bot_h >= 350 and min_bot_y < min_shoe_y and (max_shoe_y - min_bot_y) >= 450 and abs(bot_cx - shoe_cx) <= 250:
            return True
    return False


def _same_thing(a: dict[str, Any], b: dict[str, Any], has_human: bool = False) -> bool:
    """Heuristic — are two detections the same physical item?"""
    bbox_a, bbox_b = a.get("bbox"), b.get("bbox")
    if not (isinstance(bbox_a, list) and isinstance(bbox_b, list)):
        return False
    kind_a = (a.get("kind") or "garment").lower()
    kind_b = (b.get("kind") or "garment").lower()
    lbl_a = (a.get("label") or "").lower()
    lbl_b = (b.get("label") or "").lower()

    # Never collapse an accessory / footwear / headwear into a garment (or vice-versa).
    # Belts, bags, scarves, shoes legitimately overlap or sit inside garments.
    is_acc_a = kind_a in _ACCESSORY_KINDS or lbl_a in _ACCESSORY_KINDS
    is_acc_b = kind_b in _ACCESSORY_KINDS or lbl_b in _ACCESSORY_KINDS
    if has_human and is_acc_a != is_acc_b:
        return False

    # Layered garments: never collapse outerwear over tops (jacket over sweater/tee),
    # or skirts over tights/pants/stockings.
    is_layering = (
        (kind_a in ("outerwear", "coat", "jacket") and kind_b in ("top", "sweater", "shirt", "t-shirt", "vest"))
        or (kind_b in ("outerwear", "coat", "jacket") and kind_a in ("top", "sweater", "shirt", "t-shirt", "vest"))
        or (lbl_a in ("skirt", "dress") and any(t in lbl_b for t in ("tight", "legging", "pant", "stocking")))
        or (lbl_b in ("skirt", "dress") and any(t in lbl_a for t in ("tight", "legging", "pant", "stocking")))
    )
    if is_layering:
        return False

    iou = _iou_norm(bbox_a, bbox_b)
    contain = _containment(bbox_a, bbox_b)
    compatible_kind = kind_b in _SIMILAR_KINDS.get(kind_a, {kind_a})
    # Strong overlap -> duplicate, regardless of kind.
    if iou >= _NMS_IOU_THRESHOLD:
        return True
    # One clearly nested inside the other -> duplicate.
    if contain >= 0.8:
        if compatible_kind or not has_human:
            return True
    return False


def _nms_detections(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Non-max-suppression over detector output.

    Keeps the larger bbox when two detections describe the same item,
    so one physical garment can only ever yield a single card.
    """
    def _area(it: dict[str, Any]) -> int:
        y1, x1, y2, x2 = it["bbox"]
        return max(0, (x2 - x1)) * max(0, (y2 - y1))

    has_human = _detect_human_presence(items)

    # Sort by area DESC so the dominant (larger) box wins.
    sorted_items = sorted(items, key=_area, reverse=True)
    kept: list[dict[str, Any]] = []
    for it in sorted_items:
        if any(_same_thing(it, k, has_human) for k in kept):
            continue
        kept.append(it)
    return kept


_GLOVE_KEYWORDS: tuple[str, ...] = (
    "glove", "gloves", "mitten", "mittens", "gauntlet", "gauntlets",
    "כפפה", "כפפות",
    "قفاز", "قفازات",
    "handschuh", "handschuhe", "fäustling",
    "guante", "guantes", "manopla",
    "gant", "gants", "moufle",
    "guanto", "guanti", "manopola",
    "luva", "luvas",
    "handschoen", "handschoenen", "wanten",
    "перчатк", "варежк", "рукавиц",
    "दस्ताने", "दस्ताना",
    "手袋", "ミトン",
    "手套", "连指手套",
)

_SCARF_KEYWORDS: tuple[str, ...] = (
    "scarf", "scarves", "shawl", "wraps",
    "צעיף", "צעיפים", "שאל",
    "وشاح", "شال",
    "schal", "halstuch",
    "bufanda", "chal",
    "écharpe", "echarpe", "foulard",
    "sciarpa", "scialle",
    "cachecol", "lenço",
    "sjaal",
    "шарф", "платок",
    "स्कार्फ", "शॉल", "दुपट्टा",
    "スカーフ", "マフラー", "ストール",
    "围巾", "披肩",
)

_WEARABLE_RESCUE_KEYWORDS: tuple[str, ...] = _GLOVE_KEYWORDS + _SCARF_KEYWORDS + (
    "belt", "sunglasses", "glasses", "eyewear", "hat", "cap", "beanie", "beret",
    "bag", "handbag", "tote", "purse", "backpack", "shoe", "shoes", "sneaker",
    "sneakers", "boot", "boots", "sandal", "sandals", "jewelry", "watch",
    "necklace", "bracelet",
    "חגורה", "משקפיים", "משקפי", "כובע", "תיק", "נעל", "נעליים", "סנדל",
    "סנדלים", "מגף", "מגפיים", "סניקרס", "שעון", "שרשרת", "צמיד",
)

_NON_CLOTHING_OBJECT_PHRASES: tuple[str, ...] = (
    "water bottle", "plastic bottle", "disposable bottle", "water flask",
    "tumbler", "drink cup", "beverage", "thermos", "drinking glass",
    "coffee mug", "coffee cup", "tea cup", "soda can", "aluminum can",
    "smartphone", "cell phone", "mobile phone", "telephone", "iphone", "android phone",
    "laptop", "tablet", "electronics", "keychain", "car keys",
    "handheld object", "bare skin", "furniture", "umbrella stand",
)

_NON_CLOTHING_OBJECT_WORDS: tuple[str, ...] = (
    "bottle", "flask", "phone", "keys", "book", "mug", "cup",
)


def _has_non_clothing_object(combined_text: str) -> bool:
    """Return True when text clearly names a non-wearable physical object."""
    import re as _re
    if any(p in combined_text for p in _NON_CLOTHING_OBJECT_PHRASES):
        return True
    return any(_re.search(rf"\b{_re.escape(w)}\b", combined_text) for w in _NON_CLOTHING_OBJECT_WORDS)


def _rescue_misflagged_wearable(
    analysis: dict[str, Any] | None,
    *,
    language: str | None = None,
) -> bool:
    """Rescue genuine wearable items/accessories (especially gloves/scarves) that
    an LLM mistakenly flagged ``is_clothing: false`` or ``non-clothing`` because
    accessories are colloquially contrasted with core garments.

    Mutates ``analysis`` in place and returns True if rescued.
    """
    if not isinstance(analysis, dict):
        return False

    title = str(analysis.get("title") or "").strip()
    name = str(analysis.get("name") or "").strip()
    sub_category = str(analysis.get("sub_category") or "").strip()
    item_type = str(analysis.get("item_type") or "").strip()
    caption = str(analysis.get("caption") or "").strip()
    tags = analysis.get("tags") if isinstance(analysis.get("tags"), list) else []
    tags_text = " ".join(str(t) for t in tags if t)

    rescue_blob = f"{title} {name} {caption} {tags_text}".lower()
    full_blob = f"{rescue_blob} {sub_category.lower()} {item_type.lower()}"
    if _has_non_clothing_object(full_blob):
        return False

    if not any(kw in rescue_blob for kw in _WEARABLE_RESCUE_KEYWORDS):
        return False

    is_flagged = (
        analysis.get("is_clothing") is False
        or sub_category.lower().startswith(("non-clothing", "non_clothing"))
        or item_type.lower().startswith(("non-clothing", "non_clothing"))
        or title.lower() in ("unidentifiable", "לא מזוהה", "non-clothing", "non clothing", "non-clothing item")
    )
    if not is_flagged:
        return False

    analysis["is_clothing"] = True
    is_he = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in full_blob)
    is_glove = any(kw in full_blob for kw in _GLOVE_KEYWORDS)
    is_scarf = any(kw in full_blob for kw in _SCARF_KEYWORDS)

    if is_glove:
        analysis["category"] = "Accessories"
        analysis["sub_category"] = "כפפות" if is_he else "Gloves"
        if not item_type or item_type.lower().startswith(("non-clothing", "non_clothing")) or item_type.lower() in ("headwear", "bags", "belts", "unknown"):
            analysis["item_type"] = "כפפות" if is_he else "Gloves"
    elif is_scarf:
        analysis["category"] = "Accessories"
        analysis["sub_category"] = "צעיפים" if is_he else "Scarves & Wraps"
        if not item_type or item_type.lower().startswith(("non-clothing", "non_clothing")):
            analysis["item_type"] = "צעיף" if is_he else "Scarf"
    else:
        if sub_category.lower().startswith(("non-clothing", "non_clothing")):
            analysis["sub_category"] = ""
        if item_type.lower().startswith(("non-clothing", "non_clothing")):
            analysis["item_type"] = ""
        if not analysis.get("category"):
            analysis["category"] = "Accessories"

    bad_titles = ("unidentifiable", "לא מזוהה", "non-clothing", "non clothing", "non-clothing item")
    if (not title or title.lower() in bad_titles) and name and name.lower() not in bad_titles:
        analysis["title"] = name
    elif not name and title and title.lower() not in bad_titles:
        analysis["name"] = title
    elif not title or title.lower() in bad_titles:
        analysis["title"] = ("כפפות" if is_he else "Gloves") if is_glove else "Accessory"

    if any(p in caption.lower() for p in ("לא לביש", "אינו בגד", "non-wearable", "not wearable", "non-clothing")):
        analysis["caption"] = analysis["title"]

    return True


def _is_unidentifiable(analysis: dict[str, Any] | None) -> bool:
    """Return True when the LLM analysis indicates it couldn't make sense
    of the crop or when the crop is a discarded non-clothing object (water bottles,
    cups, phones, electronics, bare skin) — used to drop noise crops from the closet
    rather than save useless non-garment cards.
    """
    if not analysis:
        return True
    _rescue_misflagged_wearable(analysis)
    title = (analysis.get("title") or "").lower().strip()
    name = (analysis.get("name") or "").lower().strip()
    sub_category = (analysis.get("sub_category") or "").lower().strip()
    item_type = (analysis.get("item_type") or "").lower().strip()
    caption = (analysis.get("caption") or "").lower().strip()
    tags = analysis.get("tags") if isinstance(analysis.get("tags"), list) else []
    tags_text = " ".join(str(t) for t in tags if t).lower()

    combined_text = f"{title} {name} {sub_category} {item_type} {caption} {tags_text}".lower()

    if _has_non_clothing_object(combined_text):
        return True

    if any(s.startswith(p) for s in (sub_category, item_type) for p in ("non-clothing", "non_clothing")):
        return True

    if any(t.startswith(p) for t in (title, name) for p in ("non-clothing", "non clothing")):
        return True

    GIVE_UP_PHRASES = (
        "unidentifiable",
        "לא מזוהה",
        "obscured",
        "cannot identify",
        "can't identify",
        "not clearly visible",
        "not identifiable",
        "unable to identify",
        "no garment",
        "no clothing",
        "non-clothing",
        "non_clothing",
        "unknown garment",
        "unknown item",
        "bare body",
        "only skin",
    )
    if any(p in combined_text for p in GIVE_UP_PHRASES):
        return True

    if analysis.get("is_clothing") is False:
        if any(w in combined_text for w in _WEARABLE_RESCUE_KEYWORDS):
            analysis["is_clothing"] = True
        else:
            return True

    if not item_type and not sub_category:
        return True
    return False


def _looks_already_cropped(
    detections: list[dict[str, Any]],
    *,
    count_hint: int | None = None,
) -> bool:
    """Return True when the photo is already a tight single-item shot.

    This includes single-item product shots, standalone footwear/accessory
    photos with no human present, or any photo containing only one category
    of garment.
    """
    if not detections:
        return True  # nothing detectable — safer to analyse whole frame

    # If a human wearer/model is present, this is an on-model outfit photo
    # and must NEVER be treated as an already-cropped single-item flat lay.
    if _detect_human_presence(detections):
        return False

    # Check if multiple distinct body zones exist in anatomical arrangement
    # (e.g. top + bottom, or bottom + footwear, or top + footwear)
    top_dets = [
        d for d in detections
        if any(k in f"{d.get('category') or ''} {d.get('kind') or ''} {d.get('label') or ''}".lower()
               for k in ("top", "upper", "shirt", "jacket", "blazer", "coat", "sweater", "dress", "hoodie", "cardigan", "blouse", "suit", "vest", "t-shirt", "tee"))
    ]
    bottom_dets = [
        d for d in detections
        if any(k in f"{d.get('category') or ''} {d.get('kind') or ''} {d.get('label') or ''}".lower()
               for k in ("bottom", "pant", "trousers", "skirt", "jean", "short", "legging", "chinos", "trouser", "sweatpant", "jogger", "slack"))
    ]
    shoe_dets = [
        d for d in detections
        if any(k in f"{d.get('category') or ''} {d.get('kind') or ''} {d.get('label') or ''}".lower()
               for k in ("footwear", "shoe", "sandal", "sneaker", "boot", "loafer", "heel", "clog", "slide", "flopper", "flip-flop", "mule", "pump", "oxford", "derby", "monk"))
    ]

    if (top_dets and bottom_dets and min(d["bbox"][0] for d in top_dets) < min(d["bbox"][0] for d in bottom_dets)) or \
       (bottom_dets and shoe_dets and min(d["bbox"][0] for d in bottom_dets) < min(d["bbox"][0] for d in shoe_dets)) or \
       (top_dets and shoe_dets and min(d["bbox"][0] for d in top_dets) < min(d["bbox"][0] for d in shoe_dets)):
        return False

    # Signal 0: Gatekeeper or caller explicitly verified count <= 1 on an image without human model
    if count_hint is not None and count_hint <= 1:
        return True

    frame_area = 1000 * 1000

    def _area(bbox: list[int]) -> int:
        y1, x1, y2, x2 = bbox
        return max(0, (x2 - x1)) * max(0, (y2 - y1))

    areas = [_area(d["bbox"]) for d in detections]
    largest_area = max(areas) if areas else 0
    kinds = {(d.get("category") or d.get("kind") or "garment").lower() for d in detections}

    # Signal 0b: Footwear pair detection without a human model (e.g. pair of slides/sandals/sneakers/clogs)
    if kinds and all(any(k in kind for k in ("footwear", "shoe", "sandal", "sneaker", "boot", "flopper", "clog", "slide")) for kind in kinds):
        return True

    # 3 or more non-footwear detections is definitely a multi-item scene, never an already-cropped single item
    if len(detections) >= 3:
        return False

    # Signal 1: exactly one detection
    if len(detections) == 1:
        if largest_area >= frame_area * _SINGLE_ITEM_AREA_FRAC:
            return True
        if largest_area <= frame_area * 0.25:
            return True
        return False

    ymins = [d["bbox"][0] for d in detections]
    xmins = [d["bbox"][1] for d in detections]
    ymaxs = [d["bbox"][2] for d in detections]
    xmaxs = [d["bbox"][3] for d in detections]
    union = max(1, (max(ymaxs) - min(ymins)) * (max(xmaxs) - min(xmins)))

    # Signal 2: touching or heavily-overlapping detections imply one garment with
    # conflicting class labels (e.g. top + bottom split on a two-tone T-shirt or dress).
    if len(detections) == 2:
        sum_areas = sum(areas)
        overlap_ratio = sum_areas / float(union)
        if overlap_ratio >= 1.25:
            return True

    # Signal 3: Two detections in a flat lay that touch vertically (gap <= 2.5% frame height)
    # and span a common width (horizontal overlap >= 50%), forming a single contiguous silhouette.
    if len(detections) == 2:
        d0, d1 = (detections[0], detections[1]) if detections[0]["bbox"][0] <= detections[1]["bbox"][0] else (detections[1], detections[0])
        # d0 is above d1
        vert_gap = max(0, d1["bbox"][0] - d0["bbox"][2])
        horiz_inter = max(0, min(d0["bbox"][3], d1["bbox"][3]) - max(d0["bbox"][1], d1["bbox"][1]))
        min_width = min(d0["bbox"][3] - d0["bbox"][1], d1["bbox"][3] - d1["bbox"][1])
        if vert_gap <= 25 and min_width > 0 and (horiz_inter / float(min_width)) >= 0.50:
            if union >= frame_area * 0.20:
                return True

    # If multiple distinct garment/accessory items exist, it's a multi-item flat lay.
    if len(detections) > 1 and len(kinds) > 1:
        return False

    significant = [d for d in detections if _area(d["bbox"]) >= frame_area * 0.01]
    if len(significant) > 1:
        return False

    # Signal 4: single category detection covering >= single-item threshold
    if len(kinds) <= 1 and largest_area >= frame_area * _SINGLE_ITEM_AREA_FRAC:
        return True

    # Signal 5: several detections of the same kind, all clustered inside
    # a small area (collar / sleeve / hem hallucinations).
    return union <= frame_area * _SUBPART_UNION_FRAC


def is_cluster_or_rack_analysis(analysis: dict[str, Any] | None) -> bool:
    """Return True if the LLM analysis description, title, or item type indicates that
    the image is an unworn cluster of multiple garments (e.g. a clothes rack, hanging rod,
    garment pile, shoe rack, or wardrobe closet shot).
    """
    if not analysis or not isinstance(analysis, dict):
        return False
    title = str(analysis.get("title") or "").lower().strip()
    name = str(analysis.get("name") or "").lower().strip()
    sub_category = str(analysis.get("sub_category") or "").lower().strip()
    item_type = str(analysis.get("item_type") or "").lower().strip()
    category = str(analysis.get("category") or "").lower().strip()
    caption = str(analysis.get("caption") or "").lower().strip()
    summary = str(analysis.get("summary") or "").lower().strip()

    combined_text = f"{title} {name} {category} {sub_category} {item_type} {caption} {summary}".lower()

    CLUSTER_PATTERNS = (
        "clothes rack", "clothing rack", "garment rack", "hanger rack", "hanging rack",
        "hangers on a rack", "coat rack", "closet rack", "wardrobe rack", "closet rod",
        "hanging rod", "rack of clothes", "rack of garments", "clothes on a rack",
        "garments on a rack", "variety of clothes", "assortment of clothes", "multiple clothes",
        "multiple garments", "collection of clothes", "cluster of clothes", "pile of clothes",
        "stack of clothes", "pile of garments", "shoe rack", "shelf of shoes", "rack of shoes",
        "shoe shelf", "shoe shelves", "shoes on a rack", "shoes on a shelf",
        "hanging on a rack", "hanging on a hanger rack", "hanging on a clothes rack",
        "hanging on hangers", "hung on a rack", "hanging in a closet",
        # Multilingual
        "מתלה בגדים", "קולב בגדים", "ערימת בגדים", "מתלה",
        "perchero", "estante de ropa", "pila de ropa",
        "kleiderständer", "kleiderstange",
        "portant à vêtements", "porte-manteau", "pile de vêtements",
        "شماعة ملابس", "رف ملابس", "كومة ملابس",
    )
    return any(p in combined_text for p in CLUSTER_PATTERNS)



