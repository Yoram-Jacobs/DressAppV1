"""Clothing parser — per-class semantic segmentation for garments.

Phase V (Fix round 2 — April 2026):
HF serverless `api-inference.huggingface.co` has been retired and the new
`router.huggingface.co/hf-inference` provider does not support custom
community models like `sayeed99/segformer_b3_clothes`. We now run the
model locally via `transformers` on CPU — one-time ~180 MB download,
cached in-process. First call warms the model (≈5 s on this pod),
subsequent calls are ≈2-4 s per image.

Execution order (first hit wins):
  1. Self-hosted endpoint (`CLOTHING_PARSER_ENDPOINT_URL`) — future
     `dressapp.co` GPU box; contract: POST multipart `image` → JSON
     `{segments: [{label, mask (PNG b64), bbox[y,x,y,x 0-1000]?}, ...]}`.
  2. Local transformers + torch CPU (primary).

The function never raises on bad inputs — returns `[]` so the caller
(garment_vision) can fall back to the Gemini detector.

Bounding-box convention: `[ymin, xmin, ymax, xmax]` on a 0..1000 scale
(matches the rest of the pipeline / `_crop_to_bbox`). A `mask` field
(full-size numpy uint8 binary) is also returned so callers can build
alpha-cutout crops rather than raw bbox crops.
"""
from __future__ import annotations

import asyncio
import base64
import io
import json
import logging
import threading
import time
from typing import Any

import httpx
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from app.config import settings
from app.services import provider_activity

logger = logging.getLogger(__name__)

# Clean canonical labels for output to client & downstream pipeline
_CANONICAL_LABEL: dict[str, str] = {
    # sayeed99/segformer-b3-fashion (47 classes)
    "shirt, blouse": "shirt",
    "top, t-shirt, sweatshirt": "t-shirt",
    "sweater": "sweater",
    "cardigan": "cardigan",
    "jacket": "jacket",
    "vest": "vest",
    "pants": "pants",
    "shorts": "shorts",
    "skirt": "skirt",
    "coat": "coat",
    "dress": "dress",
    "jumpsuit": "jumpsuit",
    "cape": "cape",
    "glasses": "sunglasses",
    "hat": "hat",
    "Hat": "hat",
    "headband, head covering, hair accessory": "headwear",
    "Headwear": "headwear",
    "headwear": "headwear",
    "hijab": "hijab",
    "Hijab": "hijab",
    "tie": "tie",
    "glove": "gloves",
    "watch": "watch",
    "belt": "belt",
    "leg warmer": "leg warmers",
    "tights, stockings": "tights",
    "sock": "socks",
    "shoe": "shoes",
    "bag, wallet": "bag",
    "scarf": "scarf",
    # Legacy ATR (sayeed99/segformer_b3_clothes)
    "Upper-clothes": "upper_clothes",
    "Left-shoe": "shoes",
    "Right-shoe": "shoes",
}

# Sub-parts that belong to a parent garment and should be absorbed into adjacent garments:
_SUBPART_CLASSES = frozenset({
    "sleeve", "collar", "lapel", "epaulette", "pocket", "neckline",
    "buckle", "zipper", "applique", "bead", "bow", "flower", "fringe",
    "ribbon", "rivet", "ruffle", "sequin", "tassel", "hood",
})
_UPPER_SUBPART_CLASSES = frozenset({
    "sleeve", "collar", "lapel", "epaulette", "neckline", "hood",
})
_UPPER_GARMENT_CATEGORIES = frozenset({"top", "outerwear", "dress", "suit", "fullbody"})


# Class label → internal category mapping.
# Handles both ATR dataset (18 classes) and Fashion dataset (47 classes).
_LABEL_MAP: dict[str, str | None] = {
    # ATR dataset classes (sayeed99/segformer_b3_clothes)
    "Background": None,
    "background": None,
    "Hat": "headwear",
    "hat": "headwear",
    "Hair": None,
    "hair": None,
    "Sunglasses": "accessory",
    "sunglasses": "accessory",
    "Upper-clothes": "top",
    "upper-clothes": "top",
    "Skirt": "bottom",
    "skirt": "bottom",
    "Pants": "bottom",
    "pants": "bottom",
    "Dress": "dress",
    "dress": "dress",
    "Belt": "accessory",
    "belt": "accessory",
    "Left-shoe": "footwear",
    "left-shoe": "footwear",
    "Right-shoe": "footwear",
    "right-shoe": "footwear",
    "Face": None,
    "face": None,
    "Left-leg": None,
    "left-leg": None,
    "Right-leg": None,
    "right-leg": None,
    "Left-arm": None,
    "left-arm": None,
    "Right-arm": None,
    "right-arm": None,
    "Bag": "accessory",
    "bag": "accessory",
    "Scarf": "accessory",
    "scarf": "accessory",

    # sayeed99/segformer-b3-fashion (47 classes with layering)
    "unlabelled": None,
    "shirt, blouse": "top",
    "top, t-shirt, sweatshirt": "top",
    "sweater": "outerwear",
    "cardigan": "outerwear",
    "jacket": "outerwear",
    "vest": "top",
    "shorts": "bottom",
    "coat": "outerwear",
    "jumpsuit": "dress",
    "cape": "outerwear",
    "glasses": "accessory",
    "headband, head covering, hair accessory": "headwear",
    "hijab": "headwear",
    "tie": "accessory",
    "glove": "accessory",
    "watch": "accessory",
    "leg warmer": "accessory",
    "tights, stockings": "bottom",
    "sock": "footwear",
    "shoe": "footwear",
    "bag, wallet": "accessory",
    "umbrella": None,
    "hood": None,
    "collar": None,
    "lapel": None,
    "epaulette": None,
    "sleeve": None,
    "pocket": None,
    "neckline": None,
    "buckle": None,
    "zipper": None,
    "applique": None,
    "bead": None,
    "bow": None,
    "flower": None,
    "fringe": None,
    "ribbon": None,
    "rivet": None,
    "ruffle": None,
    "sequin": None,
    "tassel": None,
}


def _get_label_category(label_name: str | None) -> str | None:
    """Return the internal category for a class label in a case-tolerant manner."""
    if not label_name:
        return None
    return _LABEL_MAP.get(label_name) or _LABEL_MAP.get(label_name.strip().lower())

# SegFormer ATR classes that represent the WEARER'S BODY (not clothing).
_HUMAN_CLASS_NAMES = (
    "Face", "Hair",
    "Left-arm", "Right-arm",
    "Left-leg", "Right-leg",
)
# Minimum mask area (as fraction of total image) to consider a detection.
_MIN_AREA_FRAC_DEFAULT = 0.010       # tops, bottoms, dresses, outerwear
_MIN_AREA_FRAC_PER_CATEGORY: dict[str, float] = {
    "outerwear": 0.010,
    "top":       0.010,
    "bottom":    0.010,
    "dress":     0.010,
    "accessory": 0.0015,            # belts, bags, scarves (drops specks)
    "footwear":  0.0008,            # individual shoes/socks at full-body
    "headwear":  0.0010,            # hats in wide shots
}


def _min_area_frac_for(category: str | None, label: str | None = None) -> float:
    """Return the minimum-area fraction threshold for this internal category."""
    if label and any(w in str(label).lower() for w in ("glass", "sunglass", "eyewear")):
        return 0.0005  # sunglasses in full-body shots are legitimately small
    if category is None:
        return _MIN_AREA_FRAC_DEFAULT
    return _MIN_AREA_FRAC_PER_CATEGORY.get(category, _MIN_AREA_FRAC_DEFAULT)



# Max edge of the input fed to the model — 512 matches SegFormer's native resolution
# and keeps CPU memory under 300MB (1024 explodes quadratic attention to multiple GBs).
_MAX_INPUT_EDGE = 512

_HTTP_TIMEOUT = httpx.Timeout(60.0, connect=15.0)

# --- lazy singleton SegFormer model -------------------------------------
_model_lock = threading.Lock()
_model: Any = None
_processor: Any = None
_id2label: dict[int, str] = {}


def _load_model() -> None:
    global _model, _processor, _id2label
    if _model is not None:
        return
    with _model_lock:
        if _model is not None:
            return
        try:
            import torch  # noqa: F401
            from transformers import (
                SegformerForSemanticSegmentation,
                SegformerImageProcessor,
            )
        except (ImportError, Exception) as err:
            logger.warning(
                "clothing_parser: SegFormer / PyTorch dependencies unavailable (%s). "
                "Local inference will be skipped.",
                err,
            )
            raise RuntimeError(f"SegFormer dependencies unavailable: {err}") from err

        model_id = settings.CLOTHING_PARSER_MODEL
        t0 = time.time()
        logger.info(
            "clothing_parser: loading SegFormer %s locally (first call, ~180MB download on first warm-up)",
            model_id,
        )
        _processor = SegformerImageProcessor.from_pretrained(model_id)
        _model = SegformerForSemanticSegmentation.from_pretrained(model_id)
        # NOTE: ``.eval()`` here is PyTorch's nn.Module method that
        # puts the SegFormer into inference mode (disables dropout /
        # freezes batchnorm). It is NOT the Python builtin ``eval()``
        # — static analysers that grep for ``.eval(`` will
        # false-positive on this line. Do NOT "fix" by swapping in
        # ``ast.literal_eval`` (would break the entire clothing-parser
        # pipeline).
        _model.eval()
        _id2label = {int(k): v for k, v in _model.config.id2label.items()}
        logger.info(
            "clothing_parser: SegFormer ready in %.1fs (%d classes)",
            time.time() - t0,
            len(_id2label),
        )


def _resize_for_inference(pil: Image.Image) -> Image.Image:
    """Cap the longest side for faster CPU inference. Original-size masks
    are reconstructed by upsampling so we never lose fidelity at crop time."""
    w, h = pil.size
    m = max(w, h)
    if m <= _MAX_INPUT_EDGE:
        return pil
    scale = _MAX_INPUT_EDGE / float(m)
    return pil.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.BILINEAR)


def _promote_headwear_hood_in_mask(
    small_pred: np.ndarray,
    id2label: dict[int, str],
) -> np.ndarray:
    """Promote ``hood`` predictions that represent a worn hijab/headscarf into
    headwear instead of letting upper-subpart absorption fuse/delete the crown.

    On hooded jackets/sweatshirts worn up or down, ``hood`` either has no
    co-occurring headwear class or lies within ``max_reach`` of the torso
    garment. On hijabs/headscarves, SegFormer routinely splits the head wrap
    across ``hood`` and ``headband, head covering, hair accessory`` or leaves
    a tall face-framing hood extending above a distant chest/top garment.
    """
    from scipy import ndimage

    hood_cids = [cid for cid, name in id2label.items() if (name or "").lower() == "hood"]
    hw_cids = [cid for cid, name in id2label.items() if _get_label_category(name) == "headwear"]
    if not hood_cids or not hw_cids:
        return small_pred

    hood_m = np.isin(small_pred, hood_cids)
    total = max(1, small_pred.size)
    hood_px = int(hood_m.sum())
    if hood_px < max(64, int(0.01 * total)):
        return small_pred

    H, W = small_pred.shape
    hw_m = np.isin(small_pred, hw_cids)
    should_promote = int(hw_m.sum()) >= max(16, int(0.002 * total))
    if not should_promote:
        ys_h = np.where(hood_m)[0]
        if len(ys_h) and int(ys_h.min()) <= int(0.32 * H):
            upper_garment_cids = {
                cid for cid, name in id2label.items()
                if _get_label_category(name) in _UPPER_GARMENT_CATEGORIES
            }
            upper_mask = np.isin(small_pred, list(upper_garment_cids))
            max_reach = int(0.25 * min(H, W))
            if not np.any(upper_mask):
                far_frac = 1.0
            else:
                dist = ndimage.distance_transform_edt(~upper_mask)
                far_frac = float((dist[hood_m] > max_reach).mean())
            if far_frac >= 0.25:
                occ = small_pred > 0
                filled = ndimage.binary_fill_holes(ndimage.binary_closing(occ, structure=np.ones((5, 5), dtype=bool)))
                holes = (filled if filled is not None else occ) & (~occ)
                if int(holes[:int(0.65 * H), :].sum()) >= max(60, int(0.004 * total)):
                    should_promote = True

    if should_promote:
        out = small_pred.copy()
        out[hood_m] = hw_cids[0]
        return out
    return small_pred


def _run_inference(pil_full: Image.Image) -> np.ndarray:
    """Return a class-id mask at the FULL original resolution with minimal memory usage."""
    _load_model()
    import gc
    import torch
    pil_small = _resize_for_inference(pil_full)
    inputs = _processor(images=pil_small, return_tensors="pt")
    with torch.no_grad():
        outputs = _model(**inputs)
    logits = outputs.logits
    import torch.nn.functional as F
    # Bilinear interpolation of logits up to model input resolution (<= 512x512)
    # before argmax eliminates blocky 128px nearest-neighbor sawtooth staircases.
    logits_up = F.interpolate(
        logits, size=(pil_small.size[1], pil_small.size[0]), mode="bilinear", align_corners=False
    )
    small_pred = logits_up.argmax(dim=1).squeeze(0).cpu().numpy().astype(np.uint8)  # (H', W')
    del inputs, outputs, logits, logits_up

    small_pred = _promote_headwear_hood_in_mask(small_pred, _id2label)

    # Absorb fine-grained sub-parts (sleeves, collars, lapels, pockets, zippers, ruffles, etc.)
    # Upper-body subparts (sleeves, collars, lapels, hoods) must ONLY be absorbed into upper garments
    # (top, outerwear, dress, suit). They must NEVER be absorbed into pants, skirts, or shoes!
    upper_subpart_cids = {
        cid for cid, name in _id2label.items()
        if (name or "").lower() in _UPPER_SUBPART_CLASSES
    }
    other_subpart_cids = {
        cid for cid, name in _id2label.items()
        if (name or "").lower() in _SUBPART_CLASSES and (name or "").lower() not in _UPPER_SUBPART_CLASSES
    }
    all_subpart_cids = upper_subpart_cids | other_subpart_cids
    if all_subpart_cids and np.any(np.isin(small_pred, list(all_subpart_cids))):
        try:
            from scipy import ndimage
            # 1. Upper garment subparts (sleeve, collar, lapel, hood) -> upper garments only!
            if upper_subpart_cids and np.any(np.isin(small_pred, list(upper_subpart_cids))):
                upper_garment_cids = {
                    cid for cid, name in _id2label.items()
                    if _get_label_category(name) in _UPPER_GARMENT_CATEGORIES
                }
                upper_mask = np.isin(small_pred, list(upper_garment_cids))
                upper_sub_mask = np.isin(small_pred, list(upper_subpart_cids))
                if np.any(upper_mask):
                    dist, (ny, nx) = ndimage.distance_transform_edt(~upper_mask, return_indices=True)
                    max_reach = int(0.25 * min(small_pred.shape))
                    valid_dist = dist[upper_sub_mask] <= max_reach
                    sub_coords = np.where(upper_sub_mask)
                    sub_y, sub_x = sub_coords[0][valid_dist], sub_coords[1][valid_dist]
                    small_pred[sub_y, sub_x] = small_pred[ny[sub_y, sub_x], nx[sub_y, sub_x]]
                    unreach_y, unreach_x = sub_coords[0][~valid_dist], sub_coords[1][~valid_dist]
                    if len(unreach_y) > 0:
                        small_pred[unreach_y, unreach_x] = 0
                else:
                    small_pred[upper_sub_mask] = 0

            # 2. Universal subparts (pockets, zippers, ruffles) -> nearest adjacent garment
            if other_subpart_cids and np.any(np.isin(small_pred, list(other_subpart_cids))):
                garment_mask = (small_pred > 0) & (~np.isin(small_pred, list(all_subpart_cids)))
                if np.any(garment_mask):
                    dist, (ny, nx) = ndimage.distance_transform_edt(~garment_mask, return_indices=True)
                    other_sub_mask = np.isin(small_pred, list(other_subpart_cids))
                    small_pred[other_sub_mask] = small_pred[ny[other_sub_mask], nx[other_sub_mask]]
        except Exception as _sub_exc:  # noqa: BLE001
            logger.debug("clothing_parser: sub-part absorption skipped: %s", _sub_exc)

    # Scale single-channel integer mask to original image size with nearest-neighbor
    mask_img = Image.fromarray(small_pred)
    full_mask_img = mask_img.resize((pil_full.size[0], pil_full.size[1]), Image.NEAREST)
    pred = np.array(full_mask_img, dtype=np.uint8)
    del mask_img, full_mask_img, small_pred
    if pil_small is not pil_full:
        del pil_small
    gc.collect()
    return pred


# Patch 12e (May 2026) — pair-recovery thresholds for footwear.
#   * ``_PAIR_ASYMMETRY_THRESHOLD`` — if smaller_half_mass / larger_half_mass
#     is below this, the first-pass mask is suspect for a missing partner.
#   * ``_PAIR_OVERLAP_PCT`` — when re-cropping the source image to the
#     missing half, include this much of the *dominant* side so the
#     SegFormer model has anatomical context for the half it's parsing
#     (a lone leg-only crop often produces a 0-shoe result; a leg + a
#     glimpse of the other shoe usually fires correctly).
_PAIR_ASYMMETRY_THRESHOLD: float = 0.30
_PAIR_OVERLAP_PCT: float = 0.15


def _recover_paired_footwear(
    full_image: Image.Image,
    shoes_mask: np.ndarray,
) -> np.ndarray:
    """Patch 12e (May 2026) — Option B2 second-pass pair recovery.

    Detects whether a unified ``Shoes`` mask is anatomically asymmetric
    (one half of the frame carries < 30 % the mass of the other), and
    if so re-runs SegFormer on the *missing* half of the source image
    to look for the partner boot the first pass missed.

    Fidelity rule
    -------------
    If the second pass also returns nothing in the missing half (e.g.
    the photo is a profile shot, or the partner shoe is occluded by an
    object or the model's pose), the function returns the original
    mask unchanged. We never fabricate a partner the source photo
    doesn't show — staying loyal to the user's upload is explicitly
    required by product spec.

    Why a second SegFormer pass is needed
    -------------------------------------
    SegFormer's per-pixel argmax has a strong global prior: if one
    boot dominates the lower-frame footwear region, the model can
    under-confidently classify the partner boot as "Right-leg" /
    "Skin" / background. Cropping to a half-frame removes that prior
    and forces the model to reconsider; on a clean photo with two
    boots, the second pass routinely recovers the missed partner.

    Cost
    ----
    ~2-4 s of CPU inference per asymmetric footwear detection. Fires
    on a small fraction of uploads (only when symmetry is broken).
    No-op on photos where both boots were detected cleanly.
    """
    if shoes_mask is None or shoes_mask.size == 0:
        return shoes_mask
    H, W = shoes_mask.shape
    if H <= 0 or W <= 0:
        return shoes_mask
    mid = W // 2
    left_mass = int(shoes_mask[:, :mid].sum())
    right_mass = int(shoes_mask[:, mid:].sum())
    total_mass = left_mass + right_mass
    if total_mass == 0:
        return shoes_mask
    smaller = min(left_mass, right_mass)
    larger = max(left_mass, right_mass)
    if larger == 0 or (smaller / larger) >= _PAIR_ASYMMETRY_THRESHOLD:
        # Already balanced — both halves carry comparable mass.
        return shoes_mask

    missing_left = left_mass < right_mass
    overlap_px = int(W * _PAIR_OVERLAP_PCT)
    if missing_left:
        crop_x1, crop_x2 = 0, min(W, mid + overlap_px)
    else:
        crop_x1, crop_x2 = max(0, mid - overlap_px), W
    if crop_x2 - crop_x1 <= 4:
        return shoes_mask

    half_img = full_image.crop((crop_x1, 0, crop_x2, H))
    try:
        half_class_mask = _run_inference(half_img)
    except Exception as exc:  # noqa: BLE001
        logger.info(
            "_recover_paired_footwear: second-pass inference failed: %s",
            repr(exc)[:120],
        )
        return shoes_mask

    # Find every class id whose label looks like a shoe in this model.
    shoes_labels = {"Left-shoe", "Right-shoe", "Shoes"}
    shoes_class_ids = [
        cid for cid, label in _id2label.items() if label in shoes_labels
    ]
    if not shoes_class_ids:
        return shoes_mask
    half_shoes = np.zeros_like(half_class_mask, dtype=np.uint8)
    for cid in shoes_class_ids:
        half_shoes |= (half_class_mask == cid).astype(np.uint8)

    # Translate the half-image mask back to full-image coordinates and
    # restrict the union to the *missing* half only — the overlap zone
    # on the dominant side is already covered by the original mask.
    full_shoes_new = np.zeros_like(shoes_mask)
    full_shoes_new[:, crop_x1:crop_x2] = half_shoes
    if missing_left:
        full_shoes_new[:, mid:] = 0
    else:
        full_shoes_new[:, :mid] = 0

    new_mass = int(full_shoes_new.sum())
    if new_mass < max(64, int(0.0005 * H * W)):
        # Found nothing meaningful on the missing half → faithful to source.
        logger.info(
            "_recover_paired_footwear: second pass found no partner on the "
            "%s half (mass=%d px, threshold=%d px) — keeping single-boot mask "
            "faithful to the original photo",
            "left" if missing_left else "right",
            new_mass, max(64, int(0.0005 * H * W)),
        )
        return shoes_mask

    merged = np.maximum(shoes_mask, full_shoes_new).astype(np.uint8)
    logger.info(
        "_recover_paired_footwear: recovered missing partner on %s half "
        "(added %d px, mass %d → %d on %dx%d frame)",
        "left" if missing_left else "right",
        new_mass, int(shoes_mask.sum()), int(merged.sum()), W, H,
    )
    return merged


# Classes whose mask should be passed through ``_split_into_spatial_groups``:
# nearby fragments of a single object get merged, but two genuinely-
# separate items of the same class still ship as two cards.
#
# Upper-clothes / Dress / Skirt / Pants — anatomically the wearer can
# only have ONE per outfit, but SegFormer fragments their masks at
# high-contrast prints, belts, sashes, etc. (a graphic-print t-shirt
# can split into 2-5 disconnected components). Merging keeps the
# garment whole.
#
# Hat / Sunglasses / Belt / Bag / Scarf — usually ONE per outfit. The
# fragmentation pattern is different (a shoulder-bag strap fragments
# from the bag body because they cross the torso at different
# argmax-favoured colours; a long scarf can split where it drapes
# over the shoulder). Same merge-then-split logic surfaces the
# accessory as one card. Two genuinely-separate accessories (tote
# + handbag, hat + bandana) still ship as two — they're > 5 % of
# the frame's short edge apart and the spatial-groups splitter
# breaks them.
#
# Left-shoe / Right-shoe are intentionally NOT here — they are
# literally two-instance and need to stay split so the post-pass
# pair-collapser can union them into a single "Shoes" card.
_SINGLE_INSTANCE_CLASSES = {
    # ATR classes
    "Upper-clothes",
    "upper-clothes",
    "Dress",
    "dress",
    "Skirt",
    "skirt",
    "Pants",
    "pants",
    # Fashion dataset classes
    "shirt, blouse",
    "top, t-shirt, sweatshirt",
    "sweater",
    "cardigan",
    "jacket",
    "vest",
    "shorts",
    "coat",
    "jumpsuit",
    "cape",
    "tights, stockings",
}


def _bbox_gap(
    a: tuple[int, int, int, int], b: tuple[int, int, int, int]
) -> int:
    """Minimum L-infinity distance between two ``(ymin, xmin, ymax, xmax)``
    bboxes. Returns 0 if they overlap or touch."""
    ay1, ax1, ay2, ax2 = a
    by1, bx1, by2, bx2 = b
    dx = max(0, max(bx1 - ax2, ax1 - bx2))
    dy = max(0, max(by1 - ay2, ay1 - by2))
    return max(dx, dy)


def _is_same_garment_component(
    a: tuple[int, int, int, int],
    b: tuple[int, int, int, int],
    frame_short: int,
) -> bool:
    """Check if two bounding boxes are parts of the same garment.
    
    Handles pants legs (vertical overlap + moderate horizontal gap),
    sleeves/torso, and waistband/legs connections.
    """
    ay1, ax1, ay2, ax2 = a
    by1, bx1, by2, bx2 = b
    dx = max(0, max(bx1 - ax2, ax1 - bx2))
    dy = max(0, max(by1 - ay2, ay1 - by2))

    # General proximity (within 20% of frame short edge)
    if max(dx, dy) <= max(16, int(0.20 * frame_short)):
        return True

    # Vertical overlap (e.g. two legs of pants side-by-side, or sleeves of a top)
    y_overlap = max(0, min(ay2, by2) - max(ay1, by1))
    min_h = min(max(1, ay2 - ay1), max(1, by2 - by1))
    if (y_overlap / float(min_h)) >= 0.20 and dx <= int(0.35 * frame_short):
        return True

    # Horizontal overlap (e.g. waistband and legs, collar and torso)
    x_overlap = max(0, min(ax2, bx2) - max(ax1, bx1))
    min_w = min(max(1, ax2 - ax1), max(1, bx2 - bx1))
    if (x_overlap / float(min_w)) >= 0.20 and dy <= int(0.35 * frame_short):
        return True

    return False


def _split_into_spatial_groups(class_binary: np.ndarray) -> list[np.ndarray]:
    """Split a single-instance class mask into spatially-distinct groups.

    Used for the ``_SINGLE_INSTANCE_CLASSES`` (top, dress, skirt, pants)
    where two truly separate garments of the same class can appear in
    one photo — e.g. a flat-lay with two skirts side by side, two
    models in one frame, or a layered outfit where an open jacket and
    the t-shirt underneath each have visible non-overlapping regions.
    Without this split the previous "treat the whole class as one
    blob" logic merged the two garments and the downstream
    ``_postprocess_mask`` largest-component step silently discarded
    one of them.

    Returns one mask per detected garment group. Small print-fragments
    (high-contrast graphic break-ups of a single garment's mask) are
    absorbed into the nearest surviving group, so a graphic-print
    t-shirt still ships ONE card not many.

    Heuristics:
      * A component is a "major" garment if its area is at least 20 %
        of the largest component's area AND at least 0.1 % of the
        frame.
      * Two major components belong to the same garment if they are
        spatially cohesive via ``_is_same_garment_component`` or their
        gap is within 15 % of the frame short edge.
      * "Minor" components (< 20 % of largest) are absorbed into the
        nearest major group if within 20 % of the short edge; else
        dropped as noise.

    On single-component input returns ``[class_binary]`` unchanged
    (the common case). Empty input returns ``[]``.
    """
    from scipy import ndimage

    if class_binary.sum() < 128:
        return []

    labeled, n = ndimage.label(class_binary)
    if n <= 1:
        return [class_binary.astype(np.uint8)]

    H, W = class_binary.shape
    frame_short = max(1, min(H, W))

    # Per-component area + bbox.
    comps: list[dict[str, Any]] = []
    for inst in range(1, n + 1):
        mask = (labeled == inst).astype(np.uint8)
        area = int(mask.sum())
        if area < 128:
            continue  # speck noise
        ys, xs = np.where(mask)
        bbox = (int(ys.min()), int(xs.min()), int(ys.max()), int(xs.max()))
        comps.append({"mask": mask, "area": area, "bbox": bbox})
    if not comps:
        return []
    if len(comps) == 1:
        return [comps[0]["mask"]]

    comps.sort(key=lambda c: c["area"], reverse=True)
    largest_area = comps[0]["area"]
    min_major_frac = 0.20
    min_major_frame_frac = 0.001  # 0.1 % of frame area
    frame_area = H * W
    min_major_area = max(
        int(min_major_frac * largest_area),
        int(min_major_frame_frac * frame_area),
    )
    majors: list[dict[str, Any]] = []
    minors: list[dict[str, Any]] = []
    for c in comps:
        if c["area"] >= min_major_area:
            majors.append(c)
        else:
            minors.append(c)

    # If only one major survives, everything else is noise / fragment.
    if len(majors) == 1:
        merge_gap = max(8, min(32, int(0.05 * frame_short)))
        main = majors[0]
        for frag in minors:
            if _is_same_garment_component(frag["bbox"], main["bbox"], frame_short) or _bbox_gap(frag["bbox"], main["bbox"]) <= merge_gap:
                main["mask"] = np.maximum(main["mask"], frag["mask"])
        # Bridge disconnected fragments into the main blob
        try:
            from scipy import ndimage as _ndi
            k = max(5, min(25, (merge_gap * 2 + 1) | 1))
            structure = np.ones((k, k), dtype=bool)
            bridged = _ndi.binary_closing(
                main["mask"] > 0, structure=structure, iterations=1,
            )
            return [bridged.astype(np.uint8)]
        except Exception:  # noqa: BLE001
            return [main["mask"]]

    # Multiple majors — group by spatial proximity and garment structure
    merge_gap = max(8, min(32, int(0.05 * frame_short)))
    groups: list[dict[str, Any]] = []
    for major in majors:
        joined = False
        for g in groups:
            if _is_same_garment_component(major["bbox"], g["bbox"], frame_short) or _bbox_gap(major["bbox"], g["bbox"]) <= merge_gap:
                g["mask"] = np.maximum(g["mask"], major["mask"])
                gy1, gx1, gy2, gx2 = g["bbox"]
                my1, mx1, my2, mx2 = major["bbox"]
                g["bbox"] = (
                    min(gy1, my1), min(gx1, mx1),
                    max(gy2, my2), max(gx2, mx2),
                )
                joined = True
                break
        if not joined:
            groups.append({
                "mask": major["mask"].copy(),
                "bbox": major["bbox"],
            })

    # Absorb minor fragments into the nearest group (within 20 % of
    # short edge or garment structure); else drop as noise.
    absorb_gap = max(16, min(48, int(0.08 * frame_short)))
    for frag in minors:
        best = None
        best_gap = None
        for g in groups:
            if _is_same_garment_component(frag["bbox"], g["bbox"], frame_short):
                best = g
                best_gap = 0
                break
            gap = _bbox_gap(frag["bbox"], g["bbox"])
            if best is None or gap < (best_gap or 0):
                best = g
                best_gap = gap
        if best is not None and (best_gap is None or best_gap <= absorb_gap):
            best["mask"] = np.maximum(best["mask"], frag["mask"])

    # Bridge disconnected components within each group
    for g in groups:
        try:
            from scipy import ndimage as _ndi
            k = max(5, min(25, (merge_gap * 2 + 1) | 1))
            structure = np.ones((k, k), dtype=bool)
            bridged = _ndi.binary_closing(
                g["mask"] > 0, structure=structure, iterations=1,
            )
            g["mask"] = bridged.astype(np.uint8)
        except Exception:  # noqa: BLE001
            pass

    return [g["mask"] for g in groups]


def _split_instances(class_mask: np.ndarray) -> list[tuple[str, np.ndarray]]:
    """Split per-class mask into connected-component instances.

    Returns [(label_name, binary_mask_u8), ...]. Mask is same H×W as input.
    Small specks are dropped.

    Classes in ``_SINGLE_INSTANCE_CLASSES`` use
    ``_split_into_spatial_groups`` so two genuinely-separate garments
    of the same class (flat-lay with two skirts, layered outfits with
    visible non-overlapping regions) ship as two cards, while
    print-fragments of a single garment stay merged into one mask.

    Multi-instance classes (Left-shoe / Right-shoe / Hat / Bag /
    Belt / Scarf / Sunglasses) keep the legacy connected-component
    split so a wearer's two distinct shoes or a hat + scarf each
    surface as their own detection.
    """
    from scipy import ndimage

    out: list[tuple[str, np.ndarray]] = []
    unique = np.unique(class_mask)
    for cid in unique:
        cid_i = int(cid)
        if cid_i == 0:
            continue  # background in this model
        label_name = _id2label.get(cid_i)
        if not label_name:
            continue
        if _get_label_category(label_name) is None:
            continue
        class_binary = (class_mask == cid_i).astype(np.uint8)

        if label_name in _SINGLE_INSTANCE_CLASSES:
            for sub in _split_into_spatial_groups(class_binary):
                if int(sub.sum()) >= 128:
                    out.append((label_name, sub))
            continue

        # Multi-instance-allowed classes (shoes, accessories, …):
        # keep the legacy connected-component split so a user wearing
        # two distinct shoes / a hat + a scarf gets one detection
        # per item.
        labeled, n = ndimage.label(class_binary)
        for inst in range(1, n + 1):
            mask = (labeled == inst).astype(np.uint8)
            if mask.sum() >= 128:  # drop tiny noise
                out.append((label_name, mask))
    return out


def _mask_bbox(mask: np.ndarray) -> tuple[int, int, int, int] | None:
    """Return (ymin, xmin, ymax, xmax) of a binary mask in pixel coords."""
    ys, xs = np.where(mask)
    if not len(ys):
        return None
    return int(ys.min()), int(xs.min()), int(ys.max()), int(xs.max())


def _compute_skin_rgb_mask(arr: np.ndarray) -> np.ndarray:
    """Return boolean YCbCr+RGB skin mask for an HxWx3+ uint8 image array."""
    r = arr[:, :, 0].astype(float)
    g = arr[:, :, 1].astype(float)
    b = arr[:, :, 2].astype(float)
    cr = 128.0 + 0.5 * r - 0.418688 * g - 0.081312 * b
    cb = 128.0 - 0.168736 * r - 0.331264 * g + 0.5 * b
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    return (
        (cr >= 133.0) & (cr <= 173.0) &
        (cb >= 77.0) & (cb <= 127.0) &
        (r > g) & (g > b) &
        ((r - g) >= 12.0) &
        (r >= 75.0) & (g >= 40.0) & (b >= 20.0) & (luma >= 60.0)
    )


def _detect_framed_face_skin_mask(
    skin_outside_garments: np.ndarray,
    class_mask: np.ndarray,
    frame_shape: tuple[int, int],
    img_arr: np.ndarray | None = None,
) -> np.ndarray:
    """Detect an interior human face skin blob framed by upper headwear/garments.

    Used on 47-class fashion SegFormer models (which lack explicit Face/Hair
    classes) so portraits with headwear/hijabs or warm-tinted studio edges
    still recognize the wearer's face and preserve the face cutout hole.
    Uniform background show-through inside flat-lay cloth loops (matching the
    outer border backdrop in CIE Lab with low lightness variance) is rejected
    so unworn flat-lays never get a face hole punched into them.
    """
    from scipy import ndimage

    H, W = frame_shape
    total = max(1, H * W)
    face_mask = np.zeros((H, W), dtype=bool)
    if skin_outside_garments is None or not skin_outside_garments.any():
        return face_mask

    garment_occ = class_mask > 0
    enclosed_holes = ndimage.binary_fill_holes(garment_occ)
    enclosed_holes = (enclosed_holes & (~garment_occ)) if enclosed_holes is not None else np.zeros((H, W), dtype=bool)
    hole_labeled, hole_n = ndimage.label(enclosed_holes)
    labeled, n = ndimage.label(skin_outside_garments)
    if n == 0:
        return face_mask

    lab_arr: np.ndarray | None = None
    bg_lab_med: np.ndarray | None = None
    if img_arr is not None and img_arr.ndim >= 3 and img_arr.shape[:2] == (H, W):
        lab_arr = _rgb_to_lab(img_arr)
        border_w = max(1, int(0.06 * W))
        border_h = max(1, int(0.06 * H))
        border_bg = np.zeros((H, W), dtype=bool)
        border_bg[:, :border_w] = True
        border_bg[:, W - border_w:] = True
        border_bg[:border_h, :] = True
        border_bg &= (~garment_occ)
        if int(border_bg.sum()) >= 30:
            bg_lab_med = np.median(lab_arr[border_bg], axis=0)

    min_area = max(150, int(0.004 * total))
    sizes = ndimage.sum(skin_outside_garments, labeled, range(1, n + 1))
    for idx_0, sz in enumerate(sizes):
        if int(sz) < min_area:
            continue
        comp = labeled == (idx_0 + 1)
        ys, xs = np.where(comp)
        if not len(ys):
            continue
        cy1, cy2 = int(ys.min()), int(ys.max())
        cx1, cx2 = int(xs.min()), int(xs.max())
        cw = max(1, cx2 - cx1)
        ch = max(1, cy2 - cy1)
        # Must sit well inside the upper half away from outer backdrop borders
        if cx1 < int(0.08 * W) or cx2 > int(0.92 * W):
            continue
        if cy1 < int(0.015 * H) or cy2 > int(0.65 * H):
            continue
        if cw > int(0.55 * W) or not (0.35 <= (ch / float(cw)) <= 2.8):
            continue

        # Must be framed on left, right, AND above by detected garment/headwear pixels
        ax1 = max(0, cx1 - int(0.08 * W))
        ax2 = min(W, cx2 + int(0.08 * W) + 1)
        ay1 = max(0, cy1 - int(0.14 * H))
        has_above = int(garment_occ[ay1:max(ay1 + 1, cy1 + 4), ax1:ax2].sum()) >= 30
        lx1 = max(0, cx1 - int(0.25 * W))
        rx2 = min(W, cx2 + int(0.25 * W) + 1)
        has_left = int(garment_occ[cy1:cy2 + 1, lx1:cx1 + 1].sum()) >= 30
        has_right = int(garment_occ[cy1:cy2 + 1, cx2:rx2].sum()) >= 30
        if has_above and has_left and has_right:
            if lab_arr is not None and bg_lab_med is not None:
                comp_lab = lab_arr[comp]
                comp_lab_med = np.median(comp_lab, axis=0)
                bg_delta_e = float(np.linalg.norm(comp_lab_med - bg_lab_med))
                comp_l_std = float(np.std(comp_lab[:, 0]))
                if bg_delta_e < 14.0 and comp_l_std < 11.0:
                    continue
            closed_comp = ndimage.binary_closing(comp, structure=np.ones((5, 5), dtype=bool))
            filled_comp = ndimage.binary_fill_holes(closed_comp)
            face_mask |= (filled_comp if filled_comp is not None else closed_comp)
            if hole_n > 0:
                overlap_hole_ids = np.unique(hole_labeled[comp])
                for hid in overlap_hole_ids:
                    if hid <= 0:
                        continue
                    hcomp = hole_labeled == hid
                    h_area = int(hcomp.sum())
                    if h_area > 0 and (int((hcomp & skin_outside_garments).sum()) / float(h_area)) >= 0.45:
                        face_mask |= hcomp

    return face_mask


def _recover_hijab_crown_mask(
    hijab_mask: np.ndarray,
    face_mask: np.ndarray,
    img_arr: np.ndarray,
    class_mask: np.ndarray,
) -> np.ndarray:
    """Recover smooth unlabelled hijab fabric curving over the crown/sides of a framed face."""
    from scipy import ndimage

    if hijab_mask is None or face_mask is None or not (hijab_mask > 0).any() or not (face_mask > 0).any():
        return hijab_mask
    H, W = hijab_mask.shape[:2]
    if img_arr.shape[:2] != (H, W) or class_mask.shape[:2] != (H, W):
        return hijab_mask

    face_bin = face_mask > 0
    f_ys, f_xs = np.where(face_bin)
    if not len(f_ys):
        return hijab_mask
    fy1, fx1, fy2, fx2 = int(f_ys.min()), int(f_xs.min()), int(f_ys.max()), int(f_xs.max())
    face_h = max(1, fy2 - fy1)
    face_w = max(1, fx2 - fx1)

    roi_y1 = max(0, fy1 - int(0.60 * face_h))
    roi_y2 = min(H, fy2 + int(0.15 * face_h))
    roi_x1 = max(0, fx1 - int(0.55 * face_w))
    roi_x2 = min(W, fx2 + int(0.55 * face_w))
    roi_mask = np.zeros((H, W), dtype=bool)
    roi_mask[roi_y1:roi_y2, roi_x1:roi_x2] = True

    skin_rgb = _compute_skin_rgb_mask(img_arr)
    cand = roi_mask & (class_mask == 0) & (~face_bin) & (~skin_rgb)
    if not cand.any():
        return hijab_mask

    hijab_bin = hijab_mask > 0
    h_pixels = img_arr[hijab_bin].astype(float)
    if not len(h_pixels):
        return hijab_mask
    h_p15 = np.percentile(h_pixels, 15, axis=0)
    h_p50 = np.percentile(h_pixels, 50, axis=0)
    h_p85 = np.percentile(h_pixels, 85, axis=0)

    rgb_f = img_arr.astype(float)
    dist_h = np.minimum(
        np.minimum(
            np.linalg.norm(rgb_f - h_p15, axis=2),
            np.linalg.norm(rgb_f - h_p50, axis=2),
        ),
        np.linalg.norm(rgb_f - h_p85, axis=2),
    )

    border_w = max(1, int(0.08 * W))
    bg_zone = class_mask == 0
    top_mask = np.zeros((H, W), dtype=bool)
    top_mask[:roi_y2, :border_w] = True
    top_mask[:roi_y2, W - border_w:] = True
    bg_pixels = img_arr[bg_zone & top_mask].astype(float)
    if len(bg_pixels) >= 30:
        bg_med = np.median(bg_pixels, axis=0)
        dist_bg = np.linalg.norm(rgb_f - bg_med, axis=2)
        color_match = (dist_h <= 65.0) & (dist_h <= 0.55 * dist_bg)
        if float(bg_med.mean()) >= 150.0 and float(h_p50.mean()) <= 80.0:
            color_match &= rgb_f.mean(axis=2) <= max(115.0, float(h_p85.mean()) + 35.0)
    else:
        color_match = dist_h <= 45.0

    grow = cand & color_match
    if not grow.any():
        return hijab_mask

    union = hijab_bin | grow
    labeled, _ = ndimage.label(union, structure=np.ones((3, 3), dtype=bool))
    seed_labels = np.unique(labeled[hijab_bin])
    seed_labels = seed_labels[seed_labels > 0]
    if not len(seed_labels):
        return hijab_mask
    recovered = np.isin(labeled, seed_labels) & (~face_bin)
    return recovered.astype(np.uint8)


def _rgb_to_lab(rgb_arr: np.ndarray) -> np.ndarray:
    """Convert an HxWx3+ uint8 sRGB array to float32 CIE L*a*b* (D65)."""
    srgb = rgb_arr[..., :3].astype(np.float32) / 255.0
    linear = np.where(
        srgb <= 0.04045,
        srgb / 12.92,
        ((srgb + 0.055) / 1.055) ** 2.4,
    )
    r, g, b = linear[..., 0], linear[..., 1], linear[..., 2]
    x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047
    y = (0.2126729 * r + 0.7151522 * g + 0.0721750 * b) / 1.00000
    z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883
    eps = 0.008856
    kappa = 903.3
    fx = np.where(x > eps, np.cbrt(x), (kappa * x + 16.0) / 116.0)
    fy = np.where(y > eps, np.cbrt(y), (kappa * y + 16.0) / 116.0)
    fz = np.where(z > eps, np.cbrt(z), (kappa * z + 16.0) / 116.0)
    L = 116.0 * fy - 16.0
    a = 500.0 * (fx - fy)
    b_ch = 200.0 * (fy - fz)
    return np.stack([L, a, b_ch], axis=-1)


def _is_spurious_hijab_upper_remnant(
    rem_mask: np.ndarray,
    hijab_mask: np.ndarray,
    face_bbox: tuple[int, int, int, int],
    category: str,
    label: str | None,
    subtracted_px: int,
) -> bool:
    """Return True when remaining upper-garment pixels beside/under a hijab are
    only fragmented shoulder slivers or tiny corner scraps, not a real garment.
    """
    from scipy import ndimage

    H, W = rem_mask.shape[:2]
    total = max(1, H * W)
    rem_bin = rem_mask > 0
    rem_area = int(rem_bin.sum())
    if rem_area == 0:
        return True

    rem_frac = rem_area / float(total)
    if rem_frac < _min_area_frac_for(category, label=label):
        return True

    labeled_r, n_r = ndimage.label(rem_bin, structure=np.ones((3, 3), dtype=bool))
    comp_areas: list[int] = []
    comp_edt_max: list[float] = []
    for cid in range(1, n_r + 1):
        comp = labeled_r == cid
        c_area = int(comp.sum())
        if c_area < 16:
            continue
        comp_areas.append(c_area)
        comp_edt_max.append(float(ndimage.distance_transform_edt(comp).max()))

    if not comp_areas:
        return True

    max_comp_area = max(comp_areas)
    max_comp_frac = max_comp_area / float(total)
    max_edt_ratio = max(comp_edt_max) / float(max(1, min(H, W)))
    hijab_area = max(1, int((hijab_mask > 0).sum()))

    fy1, fx1, fy2, fx2 = face_bbox
    face_w = max(1, fx2 - fx1)
    cx = 0.5 * (fx1 + fx2)
    half_corridor = max(int(0.10 * W), int(0.45 * face_w))
    c_x1 = max(0, int(cx - half_corridor))
    c_x2 = min(W, int(cx + half_corridor) + 1)
    chin_y = min(H - 1, max(0, fy2 - int(0.10 * max(1, fy2 - fy1))))
    center_px = int(rem_bin[chin_y:, c_x1:c_x2].sum())
    center_frac = center_px / float(max(1, rem_area))

    if subtracted_px <= 0:
        # Without any color-matched hijack subtraction, only drop extreme micro-scraps
        # sitting strictly on the outer shoulder corners with no central torso body.
        return (
            rem_frac < 0.030
            and max_comp_frac < 0.020
            and center_frac < 0.10
        )

    if max_comp_frac < 0.025:
        return True
    if rem_area < int(0.12 * hijab_area) and max_comp_frac < 0.045:
        return True
    if center_frac < 0.15 and max_comp_frac < 0.060 and rem_frac < 0.090:
        return True
    if max_edt_ratio < 0.055 and rem_frac < 0.060:
        return True
    return False


def _recover_hijab_drape_continuity(
    by_label: dict[str, dict[str, Any]],
    img_arr: np.ndarray,
    face_mask: np.ndarray | None,
    *,
    has_human: bool = False,
) -> dict[str, dict[str, Any]]:
    """Recover hijab chest-drape pixels mislabelled into upper-body garments
    (e.g. ``top, t-shirt, sweatshirt``, ``shirt, blouse``, ``Upper-clothes``)
    and prune any leftover fragmented shoulder/corner scraps.

    Matching uses CIE L*a*b* + RGB + luminance similarity against the hijab mask
    within the anatomical chest-drape corridor below the head/chin, with
    spatial contiguity from the hijab mask so contrasting garments underneath
    and matching-color full coats/abayas are never absorbed.
    """
    from scipy import ndimage

    if not has_human or "hijab" not in by_label:
        return by_label
    hijab_item = by_label["hijab"]
    hijab_mask = hijab_item.get("mask")
    if hijab_mask is None or not (hijab_mask > 0).any():
        return by_label
    if img_arr is None or img_arr.ndim < 3:
        return by_label

    H, W = hijab_mask.shape[:2]
    if img_arr.shape[:2] != (H, W):
        return by_label

    hijab_bin = hijab_mask > 0
    face_bin = (
        (face_mask > 0)
        if (face_mask is not None and face_mask.shape == (H, W) and (face_mask > 0).any())
        else None
    )
    face_bb = _mask_bbox(face_bin) if face_bin is not None else None
    if face_bb is None:
        filled_h = ndimage.binary_fill_holes(hijab_bin)
        enclosed = (filled_h & (~hijab_bin)) if filled_h is not None else np.zeros((H, W), dtype=bool)
        if int(enclosed.sum()) >= 40:
            face_bb = _mask_bbox(enclosed)
        if face_bb is None:
            h_bb = _mask_bbox(hijab_bin)
            if h_bb is None:
                return by_label
            hy1, hx1, hy2, hx2 = h_bb
            hh = max(1, hy2 - hy1)
            hw = max(1, hx2 - hx1)
            face_bb = (
                hy1 + int(0.12 * hh),
                hx1 + int(0.20 * hw),
                hy1 + int(0.55 * hh),
                hx2 - int(0.20 * hw),
            )
        face_bin = np.zeros((H, W), dtype=bool)

    fy1, fx1, fy2, fx2 = face_bb
    face_h = max(1, fy2 - fy1)
    drape_y_min = max(0, fy1 + int(0.45 * face_h))
    drape_y_max = min(H, fy2 + int(2.0 * face_h))
    if drape_y_min >= drape_y_max:
        return by_label

    skin_rgb = _compute_skin_rgb_mask(img_arr)
    sample_mask = hijab_bin & (~face_bin) & (~skin_rgb)
    if int(sample_mask.sum()) < 20:
        sample_mask = hijab_bin & (~face_bin)
    if not sample_mask.any():
        return by_label
    eroded_sample = ndimage.binary_erosion(sample_mask)
    if int(eroded_sample.sum()) >= 40:
        sample_mask = eroded_sample

    lab_arr = _rgb_to_lab(img_arr)
    rgb_f = img_arr[..., :3].astype(np.float32)
    h_lab = lab_arr[sample_mask]
    h_rgb = rgb_f[sample_mask]

    lab_p15, lab_p50, lab_p85 = np.percentile(h_lab, [15, 50, 85], axis=0)
    rgb_p15, rgb_p50, rgb_p85 = np.percentile(h_rgb, [15, 50, 85], axis=0)
    l_spread = max(6.0, float(lab_p85[0] - lab_p15[0]))

    dist_lab = np.minimum(
        np.minimum(
            np.linalg.norm(lab_arr - lab_p15, axis=2),
            np.linalg.norm(lab_arr - lab_p50, axis=2),
        ),
        np.linalg.norm(lab_arr - lab_p85, axis=2),
    )
    L_arr = lab_arr[..., 0]
    dist_l = np.minimum(
        np.minimum(
            np.abs(L_arr - lab_p15[0]),
            np.abs(L_arr - lab_p50[0]),
        ),
        np.abs(L_arr - lab_p85[0]),
    )
    dist_rgb = np.minimum(
        np.minimum(
            np.linalg.norm(rgb_f - rgb_p15, axis=2),
            np.linalg.norm(rgb_f - rgb_p50, axis=2),
        ),
        np.linalg.norm(rgb_f - rgb_p85, axis=2),
    )

    max_lab_dist = max(20.0, min(30.0, 14.0 + 0.8 * l_spread))
    max_l_dist = max(16.0, min(26.0, 12.0 + 0.6 * l_spread))
    max_rgb_dist = 62.0
    color_match = (
        (dist_lab <= max_lab_dist)
        & (dist_l <= max_l_dist)
        & (dist_rgb <= max_rgb_dist)
        & (~face_bin)
        & (~skin_rgb)
    )
    if float(lab_p50[0]) <= 32.0:
        color_match &= L_arr <= max(42.0, float(lab_p85[0]) + 18.0)
    elif float(lab_p50[0]) >= 75.0:
        color_match &= L_arr >= min(60.0, float(lab_p15[0]) - 18.0)

    in_drape_band = np.zeros((H, W), dtype=bool)
    in_drape_band[drape_y_min:drape_y_max, :] = True

    bridge_px = max(4, min(14, int(round(0.025 * min(H, W)))))
    hijab_reach = ndimage.binary_dilation(hijab_bin, iterations=bridge_px)
    hijab_area = max(1, int(hijab_bin.sum()))
    hijab_bb = _mask_bbox(hijab_bin)
    if hijab_bb is None:
        return by_label
    _, hx1, _, hx2 = hijab_bb
    hw = max(1, hx2 - hx1)

    for key in list(by_label.keys()):
        if key == "hijab":
            continue
        item = by_label.get(key)
        if not item:
            continue
        cat = (item.get("category") or "").lower()
        lbl_l = str(item.get("label") or key).lower()
        if cat == "headwear" or "hijab" in lbl_l:
            continue
        is_upper = cat in ("top", "outerwear", "dress", "suit", "fullbody") or any(
            w in lbl_l
            for w in (
                "top", "t-shirt", "shirt", "blouse", "upper",
                "sweater", "cardigan", "vest", "jacket", "coat", "cape", "dress", "abaya",
            )
        )
        if not is_upper:
            continue

        u_mask_raw = item.get("mask")
        if u_mask_raw is None:
            continue
        u_mask = u_mask_raw > 0
        if not u_mask.any():
            continue

        subtracted_px = 0
        cand_pixels = u_mask & in_drape_band & color_match
        if cand_pixels.any():
            cand_closed = ndimage.binary_closing(cand_pixels, structure=np.ones((5, 5), dtype=bool))
            labeled_c, _ = ndimage.label(cand_closed, structure=np.ones((3, 3), dtype=bool))
            touching_ids = np.unique(labeled_c[hijab_reach & cand_closed])
            touching_ids = touching_ids[touching_ids > 0]
            contiguous_match = np.isin(labeled_c, touching_ids) & cand_pixels
            match_area = int(contiguous_match.sum())

            if match_area >= 30:
                rem_mask = u_mask & (~contiguous_match)
                rem_area = int(rem_mask.sum())
                contrasting_rem_px = int((rem_mask & (~color_match)).sum())
                contrasting_frac = contrasting_rem_px / float(max(1, rem_area))
                u_bb = _mask_bbox(u_mask)
                u_area = int(u_mask.sum())
                within_drape_corridor = (
                    u_bb is not None
                    and u_bb[2] <= drape_y_max
                    and u_bb[1] >= max(0, hx1 - int(0.35 * hw))
                    and u_bb[3] <= min(W - 1, hx2 + int(0.35 * hw))
                    and u_area <= int(1.5 * hijab_area)
                )
                is_protected_layer = cat in ("outerwear", "dress", "suit", "fullbody")
                if is_protected_layer:
                    allow_merge = (
                        (contrasting_rem_px >= 80 and contrasting_frac >= 0.45)
                        or (cat != "dress" and within_drape_corridor and rem_area <= int(0.35 * u_area))
                    )
                else:
                    allow_merge = (
                        (contrasting_rem_px >= 40 and contrasting_frac >= 0.35)
                        or within_drape_corridor
                        or rem_area <= int(0.30 * u_area)
                    )

                if allow_merge:
                    hijab_bin = hijab_bin | contiguous_match
                    # Bridge any small gap between hijab crown/neck and recovered drape
                    # so _postprocess_mask(keep_top_k=1) keeps the full continuous hijab.
                    if ndimage.label(hijab_bin, structure=np.ones((3, 3), dtype=bool))[1] > 1:
                        k_b = max(3, min(11, bridge_px | 1))
                        bridged = ndimage.binary_closing(hijab_bin, structure=np.ones((k_b, k_b), dtype=bool))
                        safe_bridge = (~face_bin) & (~skin_rgb) & ((~u_mask) | color_match)
                        hijab_bin = hijab_bin | (bridged & safe_bridge)
                    by_label["hijab"]["mask"] = hijab_bin.astype(np.uint8)
                    hijab_reach = ndimage.binary_dilation(hijab_bin, iterations=bridge_px)
                    hijab_area = max(1, int(hijab_bin.sum()))
                    h_bb_new = _mask_bbox(hijab_bin)
                    if h_bb_new is not None:
                        _, hx1, _, hx2 = h_bb_new
                        hw = max(1, hx2 - hx1)

                    u_mask = rem_mask
                    item["mask"] = u_mask.astype(np.uint8)
                    subtracted_px = match_area
                    logger.info(
                        "clothing_parser: merged %d color-matched hijab drape px from '%s' into 'hijab'",
                        match_area,
                        key,
                    )

        if cat == "top" or subtracted_px > 0:
            if _is_spurious_hijab_upper_remnant(
                u_mask,
                hijab_bin,
                face_bb,
                cat,
                item.get("label"),
                subtracted_px,
            ):
                logger.info(
                    "clothing_parser: pruned spurious remnant '%s' after hijab continuity recovery (remaining_px=%d, subtracted_px=%d)",
                    key,
                    int(u_mask.sum()),
                    subtracted_px,
                )
                del by_label[key]

    return by_label


def _resolve_hijab_face_context(
    hijab_bin: np.ndarray,
    img_arr: np.ndarray,
    face_mask: np.ndarray | None,
) -> tuple[np.ndarray, tuple[int, int, int, int] | None, np.ndarray, int, int]:
    """Build normalized face mask/bbox, skin mask, and drape corridor bounds."""
    from scipy import ndimage

    H, W = hijab_bin.shape[:2]
    face_bin = (
        (face_mask > 0)
        if (face_mask is not None and face_mask.shape == (H, W) and (face_mask > 0).any())
        else None
    )
    face_bb = _mask_bbox(face_bin) if face_bin is not None else None
    if face_bb is None:
        filled_h = ndimage.binary_fill_holes(hijab_bin)
        enclosed = (filled_h & (~hijab_bin)) if filled_h is not None else np.zeros((H, W), dtype=bool)
        if int(enclosed.sum()) >= 40:
            face_bb = _mask_bbox(enclosed)
        if face_bb is None:
            h_bb = _mask_bbox(hijab_bin)
            if h_bb is not None:
                hy1, hx1, hy2, hx2 = h_bb
                hh = max(1, hy2 - hy1)
                hw = max(1, hx2 - hx1)
                face_bb = (
                    hy1 + int(0.12 * hh),
                    hx1 + int(0.20 * hw),
                    hy1 + int(0.55 * hh),
                    hx2 - int(0.20 * hw),
                )
        face_bin = np.zeros((H, W), dtype=bool)
    assert face_bin is not None

    skin_rgb = _compute_skin_rgb_mask(img_arr)
    if face_bb is None:
        return face_bin, None, skin_rgb, 0, H
    fy1, _fx1, fy2, _fx2 = face_bb
    face_h = max(1, fy2 - fy1)
    drape_y_min = max(0, fy1 + int(0.45 * face_h))
    drape_y_max = min(H, fy2 + int(2.0 * face_h))
    return face_bin, face_bb, skin_rgb, drape_y_min, drape_y_max


def _find_monochrome_hijab_targets(
    by_label: dict[str, dict[str, Any]],
    img_arr: np.ndarray,
    face_mask: np.ndarray | None,
    *,
    has_human: bool = False,
) -> list[str]:
    """Identify upper/full garments whose touching chest region matches the hijab color."""
    from scipy import ndimage

    if not has_human or "hijab" not in by_label:
        return []
    hijab_mask = by_label["hijab"].get("mask")
    if hijab_mask is None or not (hijab_mask > 0).any():
        return []
    if img_arr is None or img_arr.ndim < 3:
        return []

    H, W = hijab_mask.shape[:2]
    if img_arr.shape[:2] != (H, W):
        return []

    hijab_bin = hijab_mask > 0
    hijab_area = max(1, int(hijab_bin.sum()))
    face_bin, face_bb, skin_rgb, drape_y_min, drape_y_max = _resolve_hijab_face_context(
        hijab_bin, img_arr, face_mask,
    )
    if face_bb is None or drape_y_min >= drape_y_max:
        return []

    sample_mask = hijab_bin & (~face_bin) & (~skin_rgb)
    if int(sample_mask.sum()) < 20:
        sample_mask = hijab_bin & (~face_bin)
    if not sample_mask.any():
        return []

    lab_arr = _rgb_to_lab(img_arr)
    hijab_lab_med = np.median(lab_arr[sample_mask], axis=0)

    bridge_px = max(4, min(14, int(round(0.025 * min(H, W)))))
    hijab_reach = ndimage.binary_dilation(hijab_bin, iterations=bridge_px)
    in_drape_band = np.zeros((H, W), dtype=bool)
    in_drape_band[drape_y_min:drape_y_max, :] = True

    targets: list[str] = []
    for key, item in by_label.items():
        if key == "hijab" or not item:
            continue
        cat = (item.get("category") or "").lower()
        lbl_l = str(item.get("label") or key).lower()
        if cat == "headwear" or "hijab" in lbl_l:
            continue
        is_upper = cat in ("top", "outerwear", "dress", "suit", "fullbody") or any(
            w in lbl_l
            for w in (
                "top", "t-shirt", "shirt", "blouse", "upper",
                "sweater", "cardigan", "vest", "jacket", "coat", "cape", "dress", "abaya",
            )
        )
        if not is_upper:
            continue

        u_raw = item.get("mask")
        if u_raw is None:
            continue
        u_mask = u_raw > 0
        u_area = int(u_mask.sum())
        if u_area < max(200, int(0.6 * hijab_area)):
            continue
        u_bb = _mask_bbox(u_mask)
        if u_bb is None or u_bb[2] <= drape_y_min:
            continue
        if not (u_mask & hijab_reach).any():
            continue

        corridor_u = u_mask & in_drape_band & (~face_bin) & (~skin_rgb)
        if int(corridor_u.sum()) < 25:
            corridor_u = u_mask & (~face_bin) & (~skin_rgb)
        if int(corridor_u.sum()) < 20:
            continue

        upper_lab_med = np.median(lab_arr[corridor_u], axis=0)
        lab_dist = float(np.linalg.norm(hijab_lab_med - upper_lab_med))
        l_dist = abs(float(hijab_lab_med[0]) - float(upper_lab_med[0]))
        if lab_dist <= 20.0 and l_dist <= 18.0:
            targets.append(key)

    return targets


def _rasterize_normalized_polygon(
    polygon_pts: Any,
    width: int,
    height: int,
) -> np.ndarray | None:
    """Rasterize a ``[[y, x], ...]`` polygon on a 0..1000 grid into a ``(H, W)`` bool mask."""
    if not isinstance(polygon_pts, list) or len(polygon_pts) < 4 or width <= 0 or height <= 0:
        return None
    xy_pts: list[tuple[int, int]] = []
    for pt in polygon_pts:
        if not isinstance(pt, (list, tuple)) or len(pt) < 2:
            continue
        try:
            yn = float(pt[0])
            xn = float(pt[1])
        except (TypeError, ValueError):
            continue
        if not (np.isfinite(yn) and np.isfinite(xn)):
            continue
        px = int(round(max(0.0, min(1000.0, xn)) / 1000.0 * max(0, width - 1)))
        py = int(round(max(0.0, min(1000.0, yn)) / 1000.0 * max(0, height - 1)))
        xy_pts.append((px, py))

    if len(xy_pts) < 4:
        return None
    canvas = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(canvas)
    draw.polygon(xy_pts, fill=1, outline=1)
    mask = np.array(canvas, dtype=np.uint8) > 0
    return mask if mask.any() else None


def _extract_contrasting_hijab_underlay(
    fg_mask: np.ndarray,
    img_arr: np.ndarray,
    face_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Identify thick contrasting underlying garments (e.g. a black top under a
    white jersey hijab) that leaked into the lower hijab foreground mask.

    Samples fabric color strictly from the upper head/crown wrap above the chin,
    aborts if the crown itself spans high contrast (multi-color / striped prints),
    and only selects compact, thick components below the chin/jawline so thin
    decorative lace trims and fold shadows are never removed.
    """
    from scipy import ndimage

    if fg_mask is None or img_arr is None or img_arr.ndim < 3:
        return np.zeros((0, 0), dtype=bool)
    H, W = fg_mask.shape[:2]
    if img_arr.shape[:2] != (H, W):
        return np.zeros((H, W), dtype=bool)

    fg_bin = fg_mask > 0
    fg_area = int(fg_bin.sum())
    if fg_area < 100:
        return np.zeros((H, W), dtype=bool)

    fg_bb = _mask_bbox(fg_bin)
    if fg_bb is None:
        return np.zeros((H, W), dtype=bool)
    hy1, _hx1, hy2, _hx2 = fg_bb
    hh = max(1, hy2 - hy1)

    head_only_mask = None
    if face_mask is not None and face_mask.shape == (H, W) and (face_mask > 0).any():
        # Clamp human_mask to the upper head/face zone so lower bare arms/hands
        # never pull face_bb down over the chest or black underlying shirt.
        head_cap = np.zeros((H, W), dtype=bool)
        head_cap[: min(H, hy1 + int(0.65 * hh) + 1), :] = True
        head_cand = (face_mask > 0) & head_cap
        if head_cand.any():
            head_only_mask = head_cand.astype(np.uint8)

    face_bin, face_bb, skin_rgb, _dy1, _dy2 = _resolve_hijab_face_context(
        fg_bin, img_arr, head_only_mask,
    )
    if face_mask is not None and face_mask.shape == (H, W):
        face_bin = face_bin | (face_mask > 0)

    if face_bb is not None:
        fy1, _fx1, fy2, _fx2 = face_bb
        face_h = max(1, fy2 - fy1)
        crown_y_max = min(H - 1, fy2, hy1 + int(0.45 * hh))
        prune_y_min = min(H - 1, max(0, fy2 - int(0.08 * face_h)), hy1 + int(0.58 * hh))
    else:
        crown_y_max = min(H - 1, hy1 + int(0.42 * hh))
        prune_y_min = min(H - 1, hy1 + int(0.45 * hh))

    crown_band = np.zeros((H, W), dtype=bool)
    crown_band[: crown_y_max + 1, :] = True
    sample_mask = fg_bin & crown_band & (~face_bin) & (~skin_rgb)
    if int(sample_mask.sum()) < 30 and face_bb is not None:
        crown_band[: min(H, fy2 + int(0.15 * max(1, fy2 - fy1)) + 1), :] = True
        sample_mask = fg_bin & crown_band & (~face_bin) & (~skin_rgb)
    if int(sample_mask.sum()) < 30:
        sample_mask = fg_bin & crown_band & (~face_bin)
    if int(sample_mask.sum()) < 25:
        return np.zeros((H, W), dtype=bool)

    eroded_sample = ndimage.binary_erosion(sample_mask, iterations=2)
    if int(eroded_sample.sum()) >= 35:
        sample_mask = eroded_sample

    lab_arr = _rgb_to_lab(img_arr)
    rgb_f = img_arr[..., :3].astype(np.float32)
    h_lab = lab_arr[sample_mask]
    h_rgb = rgb_f[sample_mask]

    l_p05, l_p15, l_p50, l_p85, l_p95 = np.percentile(h_lab[:, 0], [5, 15, 50, 85, 95])
    # Printed / multi-tone hijabs carry broad lightness variation right across the crown;
    # leave them untouched so contrasting stripes or patterns on the chest are never pruned.
    if float(l_p85 - l_p15) > 32.0:
        return np.zeros((H, W), dtype=bool)

    lab_p15, lab_p50, lab_p85 = np.percentile(h_lab, [15, 50, 85], axis=0)
    rgb_p15, rgb_p50, rgb_p85 = np.percentile(h_rgb, [15, 50, 85], axis=0)

    dist_lab = np.minimum(
        np.minimum(
            np.linalg.norm(lab_arr - lab_p15, axis=2),
            np.linalg.norm(lab_arr - lab_p50, axis=2),
        ),
        np.linalg.norm(lab_arr - lab_p85, axis=2),
    )
    dist_rgb = np.minimum(
        np.minimum(
            np.linalg.norm(rgb_f - rgb_p15, axis=2),
            np.linalg.norm(rgb_f - rgb_p50, axis=2),
        ),
        np.linalg.norm(rgb_f - rgb_p85, axis=2),
    )
    ab_dist = np.linalg.norm(lab_arr[..., 1:] - lab_p50[1:], axis=2)
    L_arr = lab_arr[..., 0]
    l_outside = np.maximum(0.0, np.maximum(float(l_p05) - L_arr, L_arr - float(l_p95)))

    l_spread = max(6.0, float(l_p85 - l_p15))
    min_lab_jump = max(36.0, 22.0 + 1.0 * l_spread)
    contrasting = (
        (dist_lab >= min_lab_jump)
        & (dist_rgb >= 85.0)
        & ((l_outside >= 20.0) | (ab_dist >= 32.0))
    )
    if float(l_p50) >= 72.0:
        # Light/white hijab over a darker garment (black/navy/charcoal top)
        contrasting |= (L_arr <= min(42.0, float(l_p05) - 24.0)) & (dist_rgb >= 85.0)
    elif float(l_p50) <= 32.0:
        # Black/dark hijab over a white/cream tee
        contrasting |= (L_arr >= max(64.0, float(l_p95) + 24.0)) & (dist_rgb >= 85.0)

    below_jaw = np.zeros((H, W), dtype=bool)
    below_jaw[prune_y_min:, :] = True
    raw_cand = fg_bin & below_jaw & contrasting & (~face_bin) & (~skin_rgb)
    if int(raw_cand.sum()) < 40:
        return np.zeros((H, W), dtype=bool)

    cand_closed = ndimage.binary_closing(raw_cand, structure=np.ones((3, 3), dtype=bool)) & fg_bin & below_jaw
    labeled_u, n_u = ndimage.label(cand_closed, structure=np.ones((3, 3), dtype=bool))
    underlay = np.zeros((H, W), dtype=bool)
    min_comp_area = max(60, int(0.032 * fg_area))
    min_edt = max(3.5, 0.030 * min(H, W))
    y_idx = np.arange(H)[:, None]

    for cid in range(1, n_u + 1):
        comp = labeled_u == cid
        c_area = int(comp.sum())
        if c_area < min_comp_area:
            continue
        c_edt = float(ndimage.distance_transform_edt(comp).max())
        c_ys = np.where(comp)[0]
        touches_low = len(c_ys) > 0 and int(c_ys.max()) >= (hy2 - max(4, int(0.08 * hh)))
        # Reject slender borders/lace trims unless they form a thick torso block at the very bottom
        if c_edt < min_edt and not (touches_low and c_area >= int(0.06 * fg_area)):
            continue
        # Must sit below the main white/primary cloth centroid
        primary_fg = fg_bin & (~comp) & (~face_bin)
        p_ys = np.where(primary_fg)[0]
        if len(p_ys) and int(c_ys.mean()) < int(np.percentile(p_ys, 45)):
            continue
        underlay |= (comp & raw_cand) | comp

    if not underlay.any():
        return np.zeros((H, W), dtype=bool)

    # Expand 2 px only into soft contrasting boundary anti-aliasing so no dark fringe remains
    border_halo = ndimage.binary_dilation(underlay, iterations=2) & fg_bin & below_jaw & (dist_lab >= 24.0)
    underlay = (underlay | border_halo) & (~face_bin) & (~skin_rgb)

    # Absorb any orphaned anti-aliased outer rim slivers isolated below the removed underlay
    kept_after = fg_bin & (~underlay)
    if kept_after.any():
        k_lbl, k_num = ndimage.label(kept_after, structure=np.ones((3, 3), dtype=bool))
        if k_num > 1:
            crown_ids = set(np.unique(k_lbl[kept_after & crown_band])) - {0}
            if crown_ids:
                underlay |= kept_after & (~np.isin(k_lbl, list(crown_ids)))

    # Never wipe out almost the entire mask
    if int((fg_bin & (~underlay)).sum()) < max(80, int(0.25 * fg_area)):
        return np.zeros((H, W), dtype=bool)
    return underlay


async def _call_gemini_hijab_boundary(img: Image.Image) -> dict[str, Any] | None:
    """Prompt Gemini Vision for a polygon boundary around the worn hijab drape."""
    api_key = (getattr(settings, "GEMINI_API_KEY", None) or "").strip()
    if not api_key or api_key.lower() in ("dummy", "test", "none", "placeholder"):
        return None

    try:
        from app.services.gemini_client import GeminiClient

        im_rgb = img.convert("RGB")
        im_rgb.thumbnail((768, 768), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im_rgb.save(buf, format="JPEG", quality=85)
        img_bytes = buf.getvalue()

        prompt = (
            "Locate ONLY the worn hijab/headscarf in this image (covering the head crown, sides, neck, "
            "and chest/shoulder drape hem) and exclude any underlying shirt, sweater, coat, or abaya below "
            "the hijab hem.\n"
            "Return ONLY raw JSON matching:\n"
            '{"hijab_polygon": [[y, x], ...], "drape_bottom_y": int, "separate_under_garment": bool}\n'
            "Coordinates use a 0..1000 normalized grid (y=top..bottom, x=left..right) with at least 8 vertices "
            "tracing the outer hijab silhouette."
        )
        raw = await GeminiClient().vision(
            user_parts=[prompt, (img_bytes, "image/jpeg")],
            response_mime_type="application/json",
            thinking_budget=0,
            max_tokens=512,
        )
        if not raw:
            return None
        cleaned = str(raw).strip()
        if cleaned.startswith("```"):
            lines = [ln for ln in cleaned.splitlines() if not ln.strip().startswith("```")]
            cleaned = "\n".join(lines).strip()
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except Exception as exc:  # noqa: BLE001
        logger.debug("clothing_parser: Gemini hijab boundary call skipped: %s", repr(exc)[:160])
        return None


async def _refine_monochrome_hijab_with_gemini(
    by_label: dict[str, dict[str, Any]],
    img: Image.Image,
    face_mask: np.ndarray | None,
    *,
    has_human: bool = False,
    call_boundary_fn: Any = None,
) -> dict[str, dict[str, Any]]:
    """Fallback boundary separation when a worn hijab matches an underlying garment's color."""
    from scipy import ndimage

    if not has_human or "hijab" not in by_label or img is None:
        return by_label
    hijab_item = by_label.get("hijab") or {}
    hijab_mask = hijab_item.get("mask")
    if hijab_mask is None or not (hijab_mask > 0).any():
        return by_label

    img_arr = np.array(img)
    if img_arr.ndim < 3:
        return by_label
    H, W = hijab_mask.shape[:2]
    if img_arr.shape[:2] != (H, W):
        return by_label

    monochrome_targets = _find_monochrome_hijab_targets(
        by_label, img_arr, face_mask, has_human=has_human,
    )
    if not monochrome_targets:
        return by_label

    fn = call_boundary_fn or _call_gemini_hijab_boundary
    try:
        boundary = await asyncio.wait_for(fn(img), timeout=8.0)
    except Exception as exc:  # noqa: BLE001
        logger.debug("clothing_parser: monochrome hijab boundary timeout/error: %s", repr(exc)[:140])
        return by_label
    if not isinstance(boundary, dict):
        return by_label

    hijab_bin = hijab_mask > 0
    hijab_area = max(1, int(hijab_bin.sum()))
    face_bin, face_bb, skin_rgb, _dy1, _dy2 = _resolve_hijab_face_context(
        hijab_bin, img_arr, face_mask,
    )
    if face_bb is not None:
        fy1, fx1, fy2, fx2 = face_bb
        face_box_skin = np.zeros((H, W), dtype=bool)
        face_box_skin[max(0, fy1):min(H, fy2 + 1), max(0, fx1):min(W, fx2 + 1)] = True
        face_excl = face_bin | (skin_rgb & face_box_skin)
    else:
        face_excl = face_bin

    union_targets = np.zeros((H, W), dtype=bool)
    for k in monochrome_targets:
        t_mask = by_label.get(k, {}).get("mask")
        if t_mask is not None:
            union_targets |= (t_mask > 0)

    cand_mask = _rasterize_normalized_polygon(boundary.get("hijab_polygon"), W, H)
    if cand_mask is None:
        drape_bottom_y = boundary.get("drape_bottom_y")
        if isinstance(drape_bottom_y, (int, float)) and np.isfinite(drape_bottom_y):
            y_lim = int(round(max(0.0, min(1000.0, float(drape_bottom_y))) / 1000.0 * H))
            env_bb = _mask_bbox(hijab_bin | union_targets)
            if env_bb is not None and y_lim > env_bb[0]:
                cand_mask = np.zeros((H, W), dtype=bool)
                cand_mask[env_bb[0]:min(H, y_lim + 1), env_bb[1]:env_bb[3] + 1] = True

    if cand_mask is None:
        return by_label

    overlap_existing = int((hijab_bin & cand_mask).sum())
    if (overlap_existing / float(hijab_area)) < 0.50:
        return by_label

    cand_clean = cand_mask & (~face_excl) & (hijab_bin | union_targets)
    separate_under = bool(boundary.get("separate_under_garment", True))
    bridge_px = max(4, min(14, int(round(0.025 * min(H, W)))))

    for key in monochrome_targets:
        item = by_label.get(key)
        if not item or item.get("mask") is None:
            continue
        u_mask = item["mask"] > 0
        u_area = max(1, int(u_mask.sum()))
        cat = (item.get("category") or "").lower()
        claimed = u_mask & cand_clean
        claimed_px = int(claimed.sum())
        if claimed_px < 30:
            continue
        if separate_under and cat in ("dress", "outerwear", "fullbody", "suit") and claimed_px > int(0.75 * u_area):
            logger.info(
                "clothing_parser: rejected over-broad monochrome transfer (%d/%d px) from '%s' into 'hijab'",
                claimed_px,
                u_area,
                key,
            )
            continue

        hijab_bin = hijab_bin | claimed
        if ndimage.label(hijab_bin, structure=np.ones((3, 3), dtype=bool))[1] > 1:
            k_b = max(3, min(11, bridge_px | 1))
            bridged = ndimage.binary_closing(hijab_bin, structure=np.ones((k_b, k_b), dtype=bool))
            hijab_bin = hijab_bin | (bridged & (~face_excl) & (hijab_bin | claimed))

        by_label["hijab"]["mask"] = hijab_bin.astype(np.uint8)
        rem_mask = u_mask & (~claimed)
        item["mask"] = rem_mask.astype(np.uint8)
        logger.info(
            "clothing_parser: monochrome fallback moved %d px from '%s' into 'hijab'",
            claimed_px,
            key,
        )

        if _is_spurious_hijab_upper_remnant(
            rem_mask,
            hijab_bin,
            face_bb,
            cat,
            item.get("label"),
            claimed_px,
        ):
            logger.info(
                "clothing_parser: pruned remnant '%s' after monochrome hijab fallback (remaining_px=%d)",
                key,
                int(rem_mask.sum()),
            )
            del by_label[key]

    return by_label


def _postprocess_mask(
    mask: np.ndarray,
    keep_top_k: int = 1,
    *,
    exclude_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Clean up a noisy SegFormer binary mask into a clean garment cutout.

    Raw SegFormer output is per-pixel argmax with no spatial regularisation,
    which produces three artefacts that show up as "colour stains" when the
    mask is used as an alpha channel:

    1. **Holes inside the garment** — shadows / dark folds get misclassified
       as background, leaving see-through pockets in the middle of a shirt.
    2. **Jagged stair-step edges** — neighbouring pixels flip class along
       boundaries, giving a noisy outline.
    3. **Floating specks** — far-from-garment pixels misclassified as the
       same class, scattered around the image.

    Fix:
      * morphological **closing** (dilate→erode) smooths edges and bridges
        thin gaps where the mask broke around belts, straps, etc.
      * `binary_fill_holes` fills any enclosed background blob inside the
        garment — eliminating the see-through "stains".
      * keep only the **top K connected components** so floating specks
        don't drag random crops of the user's couch into the cutout.

    Kernel size scales with image dimensions so it works equally well on
    a 600 px portrait and a 4000 px DSLR shot.
    """
    from scipy import ndimage

    if mask.dtype != np.bool_ and mask.max() > 1:
        # Allow callers to pass uint8 0/1 OR 0/255 — both are common.
        binary = mask > 0
    else:
        binary = mask.astype(bool)
    if not binary.any():
        return mask.astype(np.uint8)

    H, W = binary.shape
    # Kernel size: ~0.4% of the shorter edge, clamped to a sensible range.
    # On a 1024 px image this is ~4 px; on 4000 px ~16 px. Small enough
    # that we don't dissolve thin straps, large enough to smooth noise.
    k = max(3, min(15, int(round(min(H, W) * 0.004)) | 1))  # force odd

    # 1) Closing: dilate then erode → smooths edges, bridges hairline gaps.
    structure = np.ones((k, k), dtype=bool)
    closed = ndimage.binary_closing(binary, structure=structure, iterations=1)

    # 2) Fill enclosed holes (shadows misclassified as background),
    #    never filling over an explicitly detected human face/skin region.
    filled = ndimage.binary_fill_holes(closed)
    if filled is None:  # type: ignore[truthy-bool]
        filled = closed
    if exclude_mask is not None and exclude_mask.shape == filled.shape and exclude_mask.any():
        filled = filled & (~exclude_mask.astype(bool))

    # 3) Keep only significant connected components. Drops floating specks
    #    far from the main garment which would otherwise pollute the
    #    cutout with random scenery, while preserving both sides of an open jacket,
    #    both sleeves, or both shoes.
    if keep_top_k > 0:
        labeled, n = ndimage.label(filled)
        if n > 1:
            sizes = np.array(ndimage.sum(filled, labeled, range(1, n + 1)))
            max_size = float(sizes.max()) if len(sizes) else 1.0
            # Always keep major components (e.g. >= 15% of the largest component)
            sig_labels = np.where(sizes >= 0.15 * max_size)[0] + 1
            top_k_labels = np.argsort(sizes)[-keep_top_k:] + 1
            keep_labels = np.union1d(sig_labels, top_k_labels)
            filled = np.isin(labeled, keep_labels)

    # 4) Curvature anti-aliasing: smooth out the 8-16px staircase steps from low-res SegFormer
    if filled.any():
        smooth_sigma = max(1.5, min(5.0, float(min(H, W)) * 0.003))
        blurred = ndimage.gaussian_filter(filled.astype(float), sigma=smooth_sigma)
        filled = blurred >= 0.5

    return filled.astype(np.uint8)


async def _call_self_hosted(
    image_bytes: bytes, endpoint_url: str, img_size: tuple[int, int]
) -> list[dict[str, Any]] | None:
    """Self-hosted contract: POST multipart `image` →
    `{segments: [{label, mask_png_b64, score?}, ...]}`.
    Returns normalised entries in the same shape as parse_garments.
    """
    W, H = img_size
    started = time.time()
    try:
        async with httpx.AsyncClient(timeout=_HTTP_TIMEOUT) as c:
            resp = await c.post(
                endpoint_url.rstrip("/") + "/segment-clothes",
                files={"image": ("input.jpg", image_bytes, "image/jpeg")},
            )
    except Exception as exc:  # noqa: BLE001
        logger.info("clothing_parser self-hosted exception: %s", exc)
        return None
    provider_activity.record(
        "clothing_parser",
        ok=resp.status_code == 200,
        latency_ms=int((time.time() - started) * 1000),
        extra={"provider": "self_hosted", "url": endpoint_url},
    )
    if resp.status_code != 200:
        logger.info("clothing_parser self-hosted non-200: %s", resp.status_code)
        return None
    try:
        body = resp.json()
    except Exception:  # noqa: BLE001
        return None
    segments = body.get("segments") or []
    out: list[dict[str, Any]] = []
    total = max(1, W * H)
    for seg in segments:
        label = seg.get("label") or ""
        category = _get_label_category(label)
        if not category:
            continue
        mask_b64 = seg.get("mask") or seg.get("mask_png_b64")
        if not mask_b64:
            continue
        try:
            data = base64.b64decode(mask_b64.split(",", 1)[-1])
            im = Image.open(io.BytesIO(data)).convert("L")
            if im.size != (W, H):
                im = im.resize((W, H), Image.NEAREST)
            mask = (np.array(im) > 127).astype(np.uint8)
        except Exception:  # noqa: BLE001
            continue
        area = int(mask.sum())
        if area / total < _min_area_frac_for(category):
            continue
        bb = _mask_bbox(mask)
        if bb is None:
            continue
        ymin, xmin, ymax, xmax = bb
        out.append(
            {
                "label": label,
                "category": category,
                "score": float(seg.get("score") or 0.9),
                "bbox": [
                    int(ymin / H * 1000),
                    int(xmin / W * 1000),
                    int(ymax / H * 1000),
                    int(xmax / W * 1000),
                ],
                "mask": mask,
            }
        )
    return out


# Categories that participate in cross-label NMS. Accessories /
# footwear / headwear are deliberately excluded — a belt on pants, a
# bag in front of a dress, shoes overlapping the hem of trousers are
# all legitimate overlaps that the user expects to see as separate
# cards in their closet.
_NMS_CATEGORIES: frozenset[str] = frozenset({"top", "bottom", "dress", "outerwear", "footwear", "accessory", "headwear"})

_NMS_CONTAINMENT_THRESHOLD: float = 0.65
_NMS_IOU_THRESHOLD: float = 0.45


def _suppress_overlapping_garments(
    by_label: dict[str, dict[str, Any]],
    *,
    has_human: bool = False,
    count_hint: int | None = None,
) -> dict[str, dict[str, Any]]:
    """Patch 12h (Aug 2026) — Dilated pixel & Bounding Box NMS.

    Fixes SegFormer per-pixel argmax 0-intersection bug. Because raw SegFormer
    argmax masks are mutually exclusive, raw ``inter`` is always 0. By computing
    bounding box containment + dilated mask intersection, we detect sub-part
    fragments (like phantom Hat/Bag on shoes or split garments) and merge them.
    """
    if not by_label:
        return by_label

    from scipy import ndimage

    nms_items: list[tuple[str, dict[str, Any], int]] = []
    passthrough: dict[str, dict[str, Any]] = {}
    for lbl, item in by_label.items():
        try:
            area = int(item["mask"].sum())
        except Exception:  # noqa: BLE001
            area = 0
        if area > 0:
            nms_items.append((lbl, item, area))
        else:
            passthrough[lbl] = item

    if len(nms_items) < 2:
        for lbl, item, _ in nms_items:
            passthrough[lbl] = item
        return passthrough

    # Sort largest → smallest so we compare candidates against dominant items
    nms_items.sort(key=lambda t: t[2], reverse=True)

    def _bbox(m: np.ndarray) -> tuple[int, int, int, int] | None:
        ys, xs = np.where(m)
        if not len(ys):
            return None
        return int(ys.min()), int(xs.min()), int(ys.max()), int(xs.max())

    first_mask = nms_items[0][1]["mask"]
    H, W = first_mask.shape

    has_torso_upper = any(
        it.get("category") in ("top", "outerwear", "dress")
        and _bbox(it["mask"]) is not None
        and _bbox(it["mask"])[0] < int(0.40 * H)
        for _, it, _ in nms_items
    )

    kept: list[tuple[str, dict[str, Any], int]] = []
    suppressed: list[tuple[str, str, str, float, float]] = []
    for lbl, item, area in nms_items:
        merged = False
        dropped = False
        item_cat = item.get("category")
        bb_item = _bbox(item["mask"])
        dilated_item = ndimage.binary_dilation(item["mask"], iterations=10)

        for kept_idx, (kept_lbl, kept_item, kept_area) in enumerate(kept):
            kept_cat = kept_item.get("category")
            bb_kept = _bbox(kept_item["mask"])

            # Layering protection: NEVER merge outerwear (jacket/coat/cardigan) with tops (sweater/shirt/t-shirt),
            # or dresses with tights/pants/stockings, or skirts with tights/stockings, or footwear with tights/socks/pants!
            # NOTE: Two bottom garments (e.g., SegFormer splitting a maxi skirt into 'pants' and 'skirt') are NOT layering!
            kept_lbl_l = str(kept_lbl).lower()
            item_lbl_l = str(lbl).lower()
            is_dress_bottom_layer = (
                any("dress" in l for l in (kept_lbl_l, item_lbl_l))
                and any(any(t in l for t in ("tight", "stocking", "pant", "legging")) for l in (kept_lbl_l, item_lbl_l))
            )
            is_skirt_tight_layer = (
                any("skirt" in l for l in (kept_lbl_l, item_lbl_l))
                and any(any(t in l for t in ("tight", "stocking")) for l in (kept_lbl_l, item_lbl_l))
            )
            is_layering = (
                ({kept_cat, item_cat} == {"top", "outerwear"})
                or (has_human and kept_cat == "top" and item_cat == "top" and kept_lbl_l != item_lbl_l)
                or is_dress_bottom_layer
                or is_skirt_tight_layer
                or (has_human and any(any(k in l for k in ("shoe", "boot", "footwear")) for l in (kept_lbl_l, item_lbl_l)) and any(any(t in l for t in ("tight", "stocking", "sock", "pant", "legging")) for l in (kept_lbl_l, item_lbl_l)))
            )
            # Top / vest / collar sub-part on outerwear:
            # SegFormer often slices a fur collar, lapel, or throat sliver as 'vest', 'top, t-shirt, sweatshirt',
            # 'shirt, blouse', or 'sweater'. If a top/vest is inside or overlapping outerwear (jacket/coat/blazer/hoodie)
            # and is a fragment (< 18% of outerwear area, or < 25% of width/height, or ends within upper 35% of coat height),
            # it is a collar, lapel, or inner neckline fragment, NOT a separate wearable garment!
            is_top_outer_pair = (
                ({"top", "outerwear"} == {kept_cat, item_cat})
                or (
                    any(k in (kept_lbl_l, item_lbl_l) for k in ("jacket", "coat", "suit", "blazer", "hoodie", "cardigan", "cape"))
                    and any(t in (kept_lbl_l, item_lbl_l) for t in ("vest", "top", "t-shirt", "shirt", "blouse", "sweater"))
                )
            )
            if is_top_outer_pair and bb_item and bb_kept:
                outer_lbl = kept_lbl_l if kept_cat == "outerwear" else item_lbl_l
                top_lbl = item_lbl_l if kept_cat == "outerwear" else kept_lbl_l
                outer_area = kept_area if kept_cat == "outerwear" else area
                top_area = area if kept_cat == "outerwear" else kept_area
                outer_bb = bb_kept if kept_cat == "outerwear" else bb_item
                top_bb = bb_item if kept_cat == "outerwear" else bb_kept
                outer_w = max(1, outer_bb[3] - outer_bb[1])
                outer_h = max(1, outer_bb[2] - outer_bb[0])
                top_w = max(1, top_bb[3] - top_bb[1])
                top_h = max(1, top_bb[2] - top_bb[0])

                is_subpart_fragment = (
                    top_area < 0.18 * max(1, outer_area)
                    or (not has_human and outer_area < 0.25 * max(1, top_area))
                    or top_w < 0.25 * outer_w
                    or top_h < 0.25 * outer_h
                    or (not has_human and outer_w < 0.25 * top_w)
                    or (not has_human and outer_h < 0.25 * top_h)
                    or (top_bb[2] <= outer_bb[0] + int(0.35 * outer_h))
                )
                if is_subpart_fragment:
                    if outer_area >= top_area:
                        if kept_cat == "outerwear":
                            kept_item["mask"] = np.maximum(kept_item["mask"], item["mask"])
                            kept[kept_idx] = (kept_lbl, kept_item, int(kept_item["mask"].sum()))
                            merged = True
                            suppressed.append((lbl, kept_lbl, item_cat or "?", 1.0, 1.0))
                            break
                        else:
                            item["mask"] = np.maximum(item["mask"], kept_item["mask"])
                            kept[kept_idx] = (lbl, item, int(item["mask"].sum()))
                            merged = True
                            suppressed.append((kept_lbl, lbl, kept_cat or "?", 1.0, 1.0))
                            break
                    else:
                        if kept_cat == "top":
                            kept_item["mask"] = np.maximum(kept_item["mask"], item["mask"])
                            kept[kept_idx] = (kept_lbl, kept_item, int(kept_item["mask"].sum()))
                            merged = True
                            suppressed.append((lbl, kept_lbl, item_cat or "?", 1.0, 1.0))
                            break
                        else:
                            item["mask"] = np.maximum(item["mask"], kept_item["mask"])
                            kept[kept_idx] = (lbl, item, int(item["mask"].sum()))
                            merged = True
                            suppressed.append((kept_lbl, lbl, kept_cat or "?", 1.0, 1.0))
                            break

            # Multiple outerwear on a human model: a single person never wears two coats/jackets!
            # If two outerwear detections overlap spatially or share the vertical torso corridor, merge into dominant outerwear.
            if has_human and kept_cat == "outerwear" and item_cat == "outerwear" and bb_item and bb_kept:
                y1, x1, y2, x2 = bb_item
                Y1, X1, Y2, X2 = bb_kept
                x_overlap = max(0, min(x2, X2) - max(x1, X1))
                min_w = min(max(1, x2 - x1), max(1, X2 - X1))
                if (x_overlap / float(min_w)) >= 0.25 or _is_same_garment_component(bb_item, bb_kept, min(H, W)):
                    kept_item["mask"] = np.maximum(kept_item["mask"], item["mask"])
                    kept[kept_idx] = (kept_lbl, kept_item, int(kept_item["mask"].sum()))
                    merged = True
                    suppressed.append((lbl, kept_lbl, item_cat or "?", 1.0, 1.0))
                    break

            # Footwear shaft fragments (leg warmer, sock) on boots/shoes:
            # SegFormer often detects the shaft of tall/thigh-high boots as 'leg warmer' or 'sock'.
            # If a leg warmer or sock touches or overlaps footwear, merge it into the footwear!
            is_footwear_shaft = (
                any(any(k in l for k in ("shoe", "boot", "footwear")) for l in (kept_lbl_l, item_lbl_l))
                and any(any(t in l for t in ("leg warmer", "leg warmers", "sock")) for l in (kept_lbl_l, item_lbl_l))
            )
            if is_footwear_shaft and bb_item and bb_kept:
                dil_i = ndimage.binary_dilation(item["mask"], iterations=10)
                dil_k = ndimage.binary_dilation(kept_item["mask"], iterations=10)
                touches_footwear = np.logical_and(dil_i, dil_k).any()
                if touches_footwear:
                    if kept_cat == "footwear" or any(k in kept_lbl_l for k in ("shoe", "boot", "footwear")):
                        kept_item["mask"] = np.maximum(kept_item["mask"], item["mask"])
                        kept[kept_idx] = (kept_lbl, kept_item, int(kept_item["mask"].sum()))
                        merged = True
                        suppressed.append((lbl, kept_lbl, item_cat or "?", 1.0, 1.0))
                        break
                    else:
                        item["mask"] = np.maximum(item["mask"], kept_item["mask"])
                        kept[kept_idx] = (lbl, item, int(item["mask"].sum()))
                        merged = True
                        suppressed.append((kept_lbl, lbl, kept_cat or "?", 1.0, 1.0))
                        break

            if is_layering:
                continue

            # Distinct fashion categories (e.g. headwear vs top, top vs bottom, bottom vs footwear, accessory vs garment)
            # must stay separate and not be merged, UNLESS one is footwear and the other is a sub-part fragment of that footwear.
            # Real clothing categories (top, bottom, dress, outerwear, headwear) can NEVER merge with footwear!
            clothing_cats = {"top", "bottom", "dress", "outerwear", "headwear"}
            has_clothing = bool(clothing_cats & {kept_cat, item_cat})
            has_footwear = "footwear" in {kept_cat, item_cat}

            if (has_human or has_torso_upper) and has_footwear and has_clothing:
                continue

            is_flatlay_top_bottom = False
            # Only consolidate overlapping fragments into footwear when footwear itself
            # is the larger (kept) item; a smaller Shoes detection or speck must NEVER
            # hijack and rename a larger real apparel garment (e.g. flat-lay pants).
            is_footwear_candidate = (not has_human) and (not has_torso_upper) and (kept_cat == "footwear")
            if kept_cat != item_cat:
                garment_set = {"top", "dress", "outerwear"} if not has_human else {"top", "outerwear"}
                is_garment_pair = kept_cat in garment_set and item_cat in garment_set
                has_shoes_in_scene = any(it.get("category") == "footwear" for _, it, _ in nms_items)
                is_flatlay_top_bottom = (not has_human) and (not has_shoes_in_scene) and (count_hint is None or count_hint <= 1) and (
                    {kept_cat, item_cat} == {"top", "bottom"}
                    or {kept_cat, item_cat} == {"top", "dress"}
                    or {kept_cat, item_cat} == {"bottom", "dress"}
                    or {kept_cat, item_cat} == {"outerwear", "bottom"}
                )
                if not (is_garment_pair or is_flatlay_top_bottom or is_footwear_candidate):
                    # Attached hood / collar rule (flat-lay/hanger only): if headwear or scarf meets
                    # the upper border/neckline of top/outerwear, it is an attached hood or collar.
                    # Never merge a worn hijab/headwear on a human wearer into underlying top/outerwear!
                    is_attached_hood = (
                        (not has_human)
                        and kept_cat in {"top", "outerwear"}
                        and item_cat in {"headwear", "scarf"}
                        and "hijab" not in item_lbl_l
                        and bb_item and bb_kept
                    )
                    if is_attached_hood:
                        y1, x1, y2, x2 = bb_item
                        Y1, X1, Y2, X2 = bb_kept
                        vert_gap = max(0, Y1 - y2)
                        horiz_inter = max(0, min(x2, X2) - max(x1, X1))
                        item_w = max(1, x2 - x1)
                        if (vert_gap <= 30 or y2 >= Y1 - 10) and (horiz_inter / float(item_w) >= 0.35):
                            kept_item["mask"] = np.maximum(kept_item["mask"], item["mask"])
                            kept[kept_idx] = (
                                kept_lbl,
                                kept_item,
                                int(kept_item["mask"].sum()),
                            )
                            merged = True
                            suppressed.append((lbl, kept_lbl, item_cat or "?", 1.0, 1.0))
                            break

                    # Suppress phantom accessory / shoe speck on a flat-lay garment or footwear
                    if (
                        not has_human
                        and kept_cat in {"top", "bottom", "dress", "outerwear", "footwear"}
                        and item_cat in {"accessory", "bag", "belt", "scarf", "headwear", "footwear"}
                    ):
                        if (kept_cat == "bottom" or kept_lbl == "skirt") and (item_cat in {"bag", "accessory"} or "bag" in lbl.lower() or "wallet" in lbl.lower()):
                            # SegFormer often hallucinates trapezoidal/A-line bags as skirts.
                            # Never discard bag detection in favor of skirt! Re-label kept_item as bag.
                            kept_lbl = "bag, wallet"
                            kept_item["label"] = "bag, wallet"
                            kept_item["category"] = "accessory"
                            kept_item["mask"] = np.maximum(kept_item["mask"], item["mask"])
                            kept[kept_idx] = (
                                kept_lbl,
                                kept_item,
                                int(kept_item["mask"].sum()),
                            )
                            merged = True
                            suppressed.append((lbl, kept_lbl, item_cat or "?", 0.0, 0.0))
                            break
                        # A speck on a flat-lay garment must actually overlap or be contained in that garment!
                        speck_containment = 0.0
                        if bb_item and bb_kept:
                            iy = max(0, min(bb_item[2], bb_kept[2]) - max(bb_item[0], bb_kept[0]))
                            ix = max(0, min(bb_item[3], bb_kept[3]) - max(bb_item[1], bb_kept[1]))
                            if iy > 0 and ix > 0:
                                item_bb_area = max(1, (bb_item[2] - bb_item[0]) * (bb_item[3] - bb_item[1]))
                                speck_containment = (iy * ix) / float(item_bb_area)

                        if speck_containment >= 0.35 and area <= 0.25 * kept_area:
                            merged = True
                            suppressed.append((lbl, kept_lbl, item_cat or "?", 0.0, 0.0))
                            break
                    continue
            else:
                # Same category (e.g. SegFormer splitting a maxi skirt into 'pants' + 'skirt', or two pieces of pants/top)
                is_skirt_pants_overlap = (
                    ("skirt" in kept_lbl_l and any(p in item_lbl_l for p in ("pant", "trouser", "jean")))
                    or ("skirt" in item_lbl_l and any(p in kept_lbl_l for p in ("pant", "trouser", "jean")))
                )
                if is_skirt_pants_overlap and bb_item and bb_kept:
                    # When SegFormer detects both skirt and pants on a model wearing a skirt:
                    # The user is wearing a skirt (e.g. mini skirt), but SegFormer hallucinated 'pants' on the legs/boots.
                    skirt_idx = kept_idx if "skirt" in kept_lbl_l else None
                    skirt_item_obj = kept_item if "skirt" in kept_lbl_l else item
                    skirt_bb = bb_kept if "skirt" in kept_lbl_l else bb_item
                    pants_item_obj = item if "skirt" in kept_lbl_l else kept_item
                    pants_bb = bb_item if "skirt" in kept_lbl_l else bb_kept
                    pants_lbl = lbl if "skirt" in kept_lbl_l else kept_lbl

                    skirt_bot = skirt_bb[2]
                    pants_bot = pants_bb[2]

                    y_coords = np.arange(H)[:, None]
                    if pants_bot > skirt_bot + int(0.08 * H):
                        # Pants extends down into the leg/boot zone below the skirt hem.
                        # 1. The skirt must NEVER absorb the leg pixels below its bottom hem!
                        skirt_only_mask = np.logical_and(
                            np.maximum(skirt_item_obj["mask"], pants_item_obj["mask"]),
                            y_coords <= skirt_bot
                        ).astype(np.uint8)

                        # 2. The pixels below the skirt hem are the leg/boot shaft!
                        leg_shaft_mask = np.logical_and(
                            pants_item_obj["mask"],
                            y_coords > skirt_bot
                        ).astype(np.uint8)

                        # Route the leg/boot shaft to Shoes if Shoes exists in the scene
                        shoes_routed = False
                        for k_i, (k_l, k_it, _) in enumerate(kept):
                            if k_it.get("category") == "footwear" or "shoe" in str(k_l).lower():
                                k_it["mask"] = np.maximum(k_it["mask"], leg_shaft_mask)
                                kept[k_i] = (k_l, k_it, int(k_it["mask"].sum()))
                                shoes_routed = True
                                break
                        if not shoes_routed:
                            for n_i, (n_l, n_it, _) in enumerate(nms_items):
                                if n_it.get("category") == "footwear" or "shoe" in str(n_l).lower():
                                    n_it["mask"] = np.maximum(n_it["mask"], leg_shaft_mask)
                                    nms_items[n_i] = (n_l, n_it, int(n_it["mask"].sum()))
                                    shoes_routed = True
                                    break

                        # Update the kept skirt
                        if skirt_idx is not None:
                            kept_item["mask"] = skirt_only_mask
                            kept[kept_idx] = ("skirt", kept_item, int(skirt_only_mask.sum()))
                        else:
                            item["mask"] = skirt_only_mask
                            kept[kept_idx] = ("skirt", item, int(skirt_only_mask.sum()))

                        merged = True
                        suppressed.append((pants_lbl, "skirt", "bottom", 1.0, 1.0))
                        break
                    else:
                        # Normal skirt+pants merge where both span the skirt area
                        if skirt_idx is not None:
                            kept_item["mask"] = np.maximum(kept_item["mask"], item["mask"])
                            kept[kept_idx] = ("skirt", kept_item, int(kept_item["mask"].sum()))
                        else:
                            item["mask"] = np.maximum(item["mask"], kept_item["mask"])
                            kept[kept_idx] = ("skirt", item, int(item["mask"].sum()))
                        merged = True
                        suppressed.append((pants_lbl, "skirt", "bottom", 1.0, 1.0))
                        break

                if bb_item and bb_kept and (not has_human or kept_cat == "bottom"):
                    if _is_same_garment_component(bb_item, bb_kept, min(H, W)):
                        kept_item["mask"] = np.maximum(kept_item["mask"], item["mask"])
                        kept[kept_idx] = (
                            kept_lbl,
                            kept_item,
                            int(kept_item["mask"].sum()),
                        )
                        merged = True
                        suppressed.append((lbl, kept_lbl, item_cat or "?", 1.0, 1.0))
                        break

            # 1. Dilated pixel intersection & containment
            dilated_kept = ndimage.binary_dilation(kept_item["mask"], iterations=10)
            pixel_inter = int(np.logical_and(dilated_item, dilated_kept).sum())
            pixel_containment = pixel_inter / float(area) if area > 0 else 0.0

            # 2. Bounding box containment & IoU
            bbox_containment = 0.0
            bbox_iou = 0.0
            if bb_item and bb_kept:
                y1, x1, y2, x2 = bb_item
                Y1, X1, Y2, X2 = bb_kept
                iy = max(0, min(y2, Y2) - max(y1, Y1))
                ix = max(0, min(x2, X2) - max(x1, X1))
                i_area = iy * ix
                a_item = max(1, (y2 - y1) * (x2 - x1))
                a_kept = max(1, (Y2 - Y1) * (X2 - X1))
                bbox_containment = i_area / float(a_item)
                bbox_iou = i_area / float(a_item + a_kept - i_area)

            # Footwear rule: genuine fragments with containment/overlap or spatial connectivity merge
            is_footwear_overlap = is_footwear_candidate and (
                pixel_containment >= 0.20
                or bbox_containment >= 0.30
                or bbox_iou >= 0.15
                or (bb_item and bb_kept and _is_same_garment_component(bb_item, bb_kept, min(H, W)))
            )

            is_general_overlap = (
                pixel_containment >= 0.40 or bbox_containment >= 0.60 or bbox_iou >= 0.45
                or (kept_cat == "bottom" and item_cat == "bottom" and (pixel_containment >= 0.15 or bbox_containment >= 0.25))
            )

            is_flatlay_touch = False
            if is_flatlay_top_bottom and bb_item and bb_kept:
                y1, x1, y2, x2 = bb_item
                Y1, X1, Y2, X2 = bb_kept
                vert_gap = max(0, max(y1 - Y2, Y1 - y2))
                horiz_inter = max(0, min(x2, X2) - max(x1, X1))
                min_w = min(max(1, x2 - x1), max(1, X2 - X1))
                if vert_gap <= 25 and min_w > 0 and (horiz_inter / float(min_w)) >= 0.45:
                    is_flatlay_touch = True
                elif _is_same_garment_component(bb_item, bb_kept, min(H, W)):
                    is_flatlay_touch = True

            if not (is_footwear_overlap or is_general_overlap or is_flatlay_touch):
                continue

            # Merge smaller into kept_item
            kept_item["mask"] = np.maximum(kept_item["mask"], item["mask"])
            if kept_cat == "footwear":
                kept_lbl = "Shoes"
                kept_item["label"] = "Shoes"
                kept_item["category"] = "footwear"
            elif is_flatlay_top_bottom:
                comb_bb = _bbox(kept_item["mask"])
                comb_h = (comb_bb[2] - comb_bb[0]) if comb_bb else 0
                if comb_h >= int(0.45 * H) or "dress" in {kept_cat, item_cat}:
                    kept_lbl = "Dress"
                    kept_item["label"] = "Dress"
                    kept_item["category"] = "dress"
                else:
                    kept_lbl = "Upper-clothes"
                    kept_item["label"] = "Upper-clothes"
                    kept_item["category"] = "top"
            elif (kept_lbl == "Dress" and lbl == "Upper-clothes") or (kept_lbl == "Pants" and lbl == "Upper-clothes"):
                kept_lbl = "Upper-clothes"
                kept_item["label"] = "Upper-clothes"
                kept_item["category"] = "top"
            elif kept_cat == "bottom" and item_cat == "top":
                kept_lbl = "Upper-clothes"
                kept_item["label"] = "Upper-clothes"
                kept_item["category"] = "top"
            elif (kept_cat == "bottom" or kept_lbl == "skirt") and (item_cat in {"bag", "accessory"} or "bag" in lbl.lower() or "wallet" in lbl.lower()):
                kept_lbl = "bag, wallet"
                kept_item["label"] = "bag, wallet"
                kept_item["category"] = "accessory"
            elif (item_cat == "bottom" or lbl == "skirt") and (kept_cat in {"bag", "accessory"} or "bag" in kept_lbl.lower() or "wallet" in kept_lbl.lower()):
                kept_lbl = "bag, wallet"
                kept_item["label"] = "bag, wallet"
                kept_item["category"] = "accessory"
            kept[kept_idx] = (
                kept_lbl,
                kept_item,
                int(kept_item["mask"].sum()),
            )
            merged = True

            suppressed.append(
                (lbl, kept_lbl, item_cat or "?", bbox_iou, bbox_containment)
            )
            dropped = True
            break

        if not (merged or dropped):
            kept.append((lbl, item, area))

    if suppressed:
        logger.info(
            "clothing_parser: NMS suppressed %d overlap(s): %s",
            len(suppressed),
            [
                f"{lbl}(\u2192{tgt}, iou={iou:.2f}, cont={cont:.2f})"
                for lbl, tgt, _cat, iou, cont in suppressed
            ],
        )

    for lbl, item, _ in kept:
        passthrough[lbl] = item
    return passthrough




async def parse_garments(
    image_bytes: bytes,
    *,
    count_hint: int | None = None,
) -> list[dict[str, Any]]:
    """Return [{label, category, score, bbox, mask}] for each garment.

    * `bbox` → `[ymin, xmin, ymax, xmax]` on a 0..1000 scale (matches
      `garment_vision._crop_to_bbox`).
    * `mask` → full-resolution numpy uint8 (1=garment) aligned with the
      original image. Callers use it with `crop_with_mask` to produce
      semantic cutouts instead of bbox squares.

    Empty list means "parser unavailable or found nothing useful"; the
    caller should fall back to the legacy Gemini detector.
    """
    try:
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    except Exception as exc:  # noqa: BLE001
        logger.warning("clothing_parser: bad image bytes: %s", exc)
        return []
    orig_W, orig_H = img.size
    if max(orig_W, orig_H) > 512:
        scale = 512.0 / max(orig_W, orig_H)
        img = img.resize((max(1, int(orig_W * scale)), max(1, int(orig_H * scale))), Image.BILINEAR)
    W, H = img.size

    # 1. Self-hosted takes precedence (user's future dressapp.co box).
    if settings.CLOTHING_PARSER_ENDPOINT_URL:
        remote = await _call_self_hosted(
            image_bytes, settings.CLOTHING_PARSER_ENDPOINT_URL, (W, H)
        )
        if remote:
            logger.info(
                "clothing_parser: self-hosted produced %d garment(s)", len(remote)
            )
            return remote

    # 2. Local CPU inference — DISABLED by default because the SegFormer
    #    model peaks at ~2 GB RAM during the first forward pass, which
    #    OOM-kills the backend pod on small memory budgets. Enable by
    #    setting USE_LOCAL_CLOTHING_PARSER=true after confirming your
    #    pod has at least 4 GB of headroom.
    if not settings.USE_LOCAL_CLOTHING_PARSER:
        logger.debug(
            "clothing_parser: local inference disabled (USE_LOCAL_CLOTHING_PARSER=false); "
            "returning empty so caller falls back to Gemini detector."
        )
        return []

    t0 = time.time()
    ok = False
    try:
        class_mask = await asyncio.to_thread(_run_inference, img)
        ok = True
    except RuntimeError as exc:
        logger.info("clothing_parser: local inference skipped: %s", exc)
        return []
    except Exception as exc:  # noqa: BLE001
        logger.warning("clothing_parser: local inference failed: %s", exc)
        provider_activity.record(
            "clothing_parser",
            ok=False,
            latency_ms=int((time.time() - t0) * 1000),
            extra={"provider": "local", "err": repr(exc)[:120]},
        )
        return []
    provider_activity.record(
        "clothing_parser",
        ok=ok,
        latency_ms=int((time.time() - t0) * 1000),
        extra={"provider": "local", "model": settings.CLOTHING_PARSER_MODEL},
    )

    instances = await asyncio.to_thread(_split_instances, class_mask)
    total = max(1, W * H)

    # Build a binary "human body" mask from the same class_mask — the
    # union of Face / Hair / Left-arm / Right-arm / Left-leg /
    # Right-leg pixels. Consumers (`apply_alpha_intersection`)
    # subtract this from the per-garment soft mask AFTER dilation
    # so face / hair / limb pixels can't leak into the final matte
    # even when SegFormer mis-labelled a few skin pixels as garment
    # OR when dilation grew the garment mask outward into adjacent
    # skin. Returned only once; sliced per-bbox downstream.
    human_class_ids = {
        cid for cid, name in _id2label.items()
        if name in _HUMAN_CLASS_NAMES
    }
    head_class_ids = {
        cid for cid, name in _id2label.items()
        if name in {"Face", "Hair", "Neck"}
    }
    arm_class_ids = {
        cid for cid, name in _id2label.items()
        if name in {"Left-arm", "Right-arm"}
    }
    leg_class_ids = {
        cid for cid, name in _id2label.items()
        if name in {"Left-leg", "Right-leg"}
    }
    has_head = bool(np.isin(class_mask, list(head_class_ids)).sum() >= 30) if head_class_ids else False
    has_any_human = bool(np.isin(class_mask, list(human_class_ids)).sum() >= 80) if human_class_ids else False

    # Pre-scan raw instances for anatomical outfit stacking vs side-by-side unworn clusters
    raw_upper_bbs: list[tuple[int, int, int, int]] = []
    raw_bottom_bbs: list[tuple[int, int, int, int]] = []
    raw_shoe_bbs: list[tuple[int, int, int, int]] = []
    raw_major_bbs: list[tuple[str, tuple[int, int, int, int]]] = []
    has_vertical_belt = False
    for lbl_inst, m_inst in instances:
        cat_inst = _get_label_category(lbl_inst)
        if not cat_inst:
            continue
        area_frac = int(m_inst.sum()) / float(total)
        bb_inst = _mask_bbox(m_inst)
        if not bb_inst:
            continue
        iy1, ix1, iy2, ix2 = bb_inst
        ih = max(1, iy2 - iy1)
        iw = max(1, ix2 - ix1)
        if str(lbl_inst).lower().startswith("belt") and ih >= int(1.25 * iw) and ih >= int(0.18 * H):
            has_vertical_belt = True
        if cat_inst in ("top", "outerwear", "dress") and area_frac >= 0.015:
            raw_upper_bbs.append(bb_inst)
        elif cat_inst == "bottom" and area_frac >= 0.015:
            raw_bottom_bbs.append(bb_inst)
        elif cat_inst == "footwear" and area_frac >= 0.002:
            raw_shoe_bbs.append(bb_inst)
        if cat_inst in ("top", "bottom", "dress", "outerwear") and area_frac >= 0.025 and ih >= int(0.22 * H) and iw >= int(0.12 * W):
            raw_major_bbs.append((cat_inst, bb_inst))

    is_side_by_side_unworn_cluster = has_vertical_belt
    if not is_side_by_side_unworn_cluster:
        # Multiple tops or multiple bottoms or 3+ shoes indicates a multi-garment cluster
        if len(raw_upper_bbs) >= 2:
            for i_a in range(len(raw_upper_bbs)):
                ay1, ax1, ay2, ax2 = raw_upper_bbs[i_a]
                aw = max(1, ax2 - ax1)
                acx = (ax1 + ax2) / 2.0
                for i_b in range(i_a + 1, len(raw_upper_bbs)):
                    by1, bx1, by2, bx2 = raw_upper_bbs[i_b]
                    bw = max(1, bx2 - bx1)
                    bcx = (bx1 + bx2) / 2.0
                    x_ov = max(0, min(ax2, bx2) - max(ax1, bx1))
                    # Layered upper garments (e.g. asymmetrically draped hijab/shawl over abaya/top)
                    # share high horizontal containment (>= 65% of narrower item's width).
                    if (x_ov / float(min(aw, bw))) >= 0.65:
                        continue
                    if abs(acx - bcx) > 0.25 * min(aw, bw):
                        is_side_by_side_unworn_cluster = True
                        break
                if is_side_by_side_unworn_cluster:
                    break
        if not is_side_by_side_unworn_cluster and len(raw_bottom_bbs) >= 2 and not raw_upper_bbs:
            bot_xs = [(b[1] + b[3]) / 2.0 for b in raw_bottom_bbs]
            bot_ws = [max(1, b[3] - b[1]) for b in raw_bottom_bbs]
            for i_a in range(len(raw_bottom_bbs)):
                for i_b in range(i_a + 1, len(raw_bottom_bbs)):
                    b_a = raw_bottom_bbs[i_a]
                    b_b = raw_bottom_bbs[i_b]
                    y_inter = max(0, min(b_a[2], b_b[2]) - max(b_a[0], b_b[0]))
                    min_h = max(1, min(b_a[2] - b_a[0], b_b[2] - b_b[0]))
                    if (y_inter / float(min_h)) >= 0.50 and abs(bot_xs[i_a] - bot_xs[i_b]) > 0.60 * min(bot_ws[i_a], bot_ws[i_b]):
                        is_side_by_side_unworn_cluster = True
                        break
                if is_side_by_side_unworn_cluster:
                    break
        if not is_side_by_side_unworn_cluster and len(raw_shoe_bbs) >= 3:
            is_side_by_side_unworn_cluster = True

    if not is_side_by_side_unworn_cluster and not raw_shoe_bbs:
        for i_a in range(len(raw_major_bbs)):
            _ca, (ay1, ax1, ay2, ax2) = raw_major_bbs[i_a]
            aw = max(1, ax2 - ax1)
            for i_b in range(i_a + 1, len(raw_major_bbs)):
                _cb, (by1, bx1, by2, bx2) = raw_major_bbs[i_b]
                if _ca != _cb:
                    continue
                bw = max(1, bx2 - bx1)
                x_ov = max(0, min(ax2, bx2) - max(ax1, bx1))
                y_ov = max(0, min(ay2, by2) - max(ay1, by1))
                min_h = max(1, min(ay2 - ay1, by2 - by1))
                if (y_ov / float(min_h)) >= 0.40 and (x_ov / float(min(aw, bw))) < 0.35:
                    is_side_by_side_unworn_cluster = True
                    break
            if is_side_by_side_unworn_cluster:
                break

    has_anatomical_outfit_stack = False
    if not is_side_by_side_unworn_cluster:
        # 1. Standing outfit with footwear at bottom and pants/skirt/dress/top directly above them
        if raw_shoe_bbs and (raw_bottom_bbs or raw_upper_bbs or any(c == "dress" for c, _ in raw_major_bbs)):
            max_shoe_y2 = max(b[2] for b in raw_shoe_bbs)
            min_shoe_y1 = min(b[0] for b in raw_shoe_bbs)
            all_cloth = raw_upper_bbs + raw_bottom_bbs
            min_cloth_y1 = min(b[0] for b in all_cloth) if all_cloth else 0
            # Footwear reaches the lower region (y2 >= 70% H) and clothing starts above it (y1 <= 60% H)
            # spanning at least 40% of the image height. Accommodates tall boots (knee-high / thigh-high).
            if max_shoe_y2 >= int(0.70 * H) and min_cloth_y1 <= int(0.60 * H) and (max_shoe_y2 - min_cloth_y1) >= int(0.40 * H):
                has_anatomical_outfit_stack = True
        # 2. Upper garment stacked vertically above lower garment along the same body axis
        if not has_anatomical_outfit_stack and raw_upper_bbs and raw_bottom_bbs:
            for uy1, ux1, uy2, ux2 in raw_upper_bbs:
                uw = max(1, ux2 - ux1)
                for by1, bx1, by2, bx2 in raw_bottom_bbs:
                    bw = max(1, bx2 - bx1)
                    x_ov = max(0, min(ux2, bx2) - max(ux1, bx1))
                    max_lower_y2 = by2
                    if raw_shoe_bbs:
                        max_lower_y2 = max(max_lower_y2, max(b[2] for b in raw_shoe_bbs))
                    if (
                        uy1 < by1
                        and (x_ov / float(min(uw, bw))) >= 0.35
                        and ((by2 - uy1) >= int(0.25 * H) or (max_lower_y2 - uy1) >= int(0.40 * H))
                    ):
                        if not raw_shoe_bbs:
                            y_ov = max(0, min(uy2, by2) - max(uy1, by1))
                            min_seg_h = max(1, min(uy2 - uy1, by2 - by1))
                            u_h = max(1, uy2 - uy1)
                            # Without shoes, require genuine vertical separation (not two overlapping masks on one item)
                            if (y_ov / float(min_seg_h)) >= 0.55 or by1 < uy1 + int(0.18 * u_h):
                                continue
                        has_anatomical_outfit_stack = True
                        break
                if has_anatomical_outfit_stack:
                    break

    raw_face_skin_mask: np.ndarray | None = None
    if human_class_ids and (has_head or has_any_human):
        human_mask_full = np.isin(class_mask, list(human_class_ids)).astype(np.uint8)
    else:
        # Fashion dataset has no explicit human classes: detect human wearer via anatomical outfit stack
        # combined with skin chrominance outside garment masks (rejecting warm walls/backgrounds).
        try:
            arr = np.array(img)
            is_skin = _compute_skin_rgb_mask(arr)
            garment_occupied = class_mask > 0
            skin_outside_garments = is_skin & (~garment_occupied)
            skin_px = int(skin_outside_garments.sum())
            skin_frac = skin_px / float(total)

            # Check image border (outer 6% left/right) to reject warm walls, wood doors, or beige backdrops
            border_w = max(1, int(0.06 * W))
            border_mask = np.zeros_like(is_skin, dtype=bool)
            border_mask[:, :border_w] = True
            border_mask[:, W - border_w:] = True
            border_skin_frac = float((skin_outside_garments & border_mask).sum()) / float(max(1, int(border_mask.sum())))
            is_warm_wall_bg = border_skin_frac >= 0.06 or (border_skin_frac > 0.02 and skin_frac < 2.2 * border_skin_frac)

            framed_face = _detect_framed_face_skin_mask(
                skin_outside_garments,
                class_mask,
                (H, W),
                img_arr=arr,
            )
            if framed_face.any():
                raw_face_skin_mask = framed_face
                has_head = True
                has_any_human = True
                if not has_vertical_belt:
                    is_side_by_side_unworn_cluster = False

            if is_side_by_side_unworn_cluster:
                human_mask_full = None
                has_any_human = False
            elif framed_face.any():
                human_mask_full = (
                    skin_outside_garments.astype(np.uint8)
                    if (not is_warm_wall_bg and skin_frac <= 0.25)
                    else framed_face.astype(np.uint8)
                )
            elif has_anatomical_outfit_stack and raw_shoe_bbs and not is_side_by_side_unworn_cluster:
                # Full-body standing person wearing clothes + shoes
                if not is_warm_wall_bg:
                    human_mask_full = skin_outside_garments.astype(np.uint8)
                    has_any_human = True
                else:
                    human_mask_full = None
                    has_any_human = False
            elif has_anatomical_outfit_stack and (0.003 <= skin_frac <= 0.25) and not is_warm_wall_bg:
                human_mask_full = skin_outside_garments.astype(np.uint8)
                has_any_human = True
            elif raw_upper_bbs and (0.015 <= skin_frac <= 0.22) and not is_warm_wall_bg:
                human_mask_full = skin_outside_garments.astype(np.uint8)
                has_any_human = True
            else:
                human_mask_full = None
        except Exception:
            human_mask_full = None

    if human_mask_full is not None:
        if not human_mask_full.any() or int(human_mask_full.sum()) < 40:
            human_mask_full = None
        else:
            from scipy import ndimage
            h_h, h_w = human_mask_full.shape
            smooth_sigma = max(1.5, min(5.0, float(min(h_h, h_w)) * 0.003))
            human_blurred = ndimage.gaussian_filter(human_mask_full.astype(float), sigma=smooth_sigma)
            human_mask_full = (human_blurred >= 0.3).astype(np.uint8)

    has_human = bool(has_head or has_any_human or has_anatomical_outfit_stack or (human_mask_full is not None and int(human_mask_full.sum()) >= 150))

    # 1) First pass: keep only sufficiently-large instances; index by label.
    by_label: dict[str, dict[str, Any]] = {}
    for label_name, mask in instances:
        # Patch 10a: category-dependent area threshold. Accessories
        # and footwear get a smaller minimum so we don't filter out
        # sunglasses, belts, shoes, etc. in a full-body shot.
        category = _get_label_category(label_name)
        if not category:
            continue
        if int(mask.sum()) / total < _min_area_frac_for(category, label=label_name):
            continue
        if label_name in _SINGLE_INSTANCE_CLASSES or str(label_name).lower() in _SINGLE_INSTANCE_CLASSES:
            key = label_name
            suffix = 0
            while key in by_label:
                suffix += 1
                key = f"{label_name}#{suffix}"
            by_label[key] = {
                "label": label_name,
                "category": category,
                "score": 0.95,
                "mask": mask,
            }
            continue
        if label_name in by_label:
            # Merge disconnected components of the same label into one
            # mask — e.g. a shirt split by a belt, or hair overlapping a
            # sweater — so the UI shows one card per garment.
            # BUT for accessories (bags, belts, scarves, sunglasses, hats),
            # never merge components that are far apart (> 8% of frame short edge)!
            # Disconnected accessory specks on opposite sides of the body are noise (except for belts which span the waist).
            if category in ("accessory", "headwear") and not label_name.lower().startswith("belt"):
                prev_bb = _mask_bbox(by_label[label_name]["mask"])
                cur_bb = _mask_bbox(mask)
                if prev_bb and cur_bb and _bbox_gap(prev_bb, cur_bb) > int(0.08 * min(H, W)):
                    prev_area = int(by_label[label_name]["mask"].sum())
                    cur_area = int(mask.sum())
                    if cur_area > prev_area:
                        by_label[label_name]["mask"] = mask
                    continue
            by_label[label_name]["mask"] = np.maximum(
                by_label[label_name]["mask"], mask
            )
        else:
            by_label[label_name] = {
                "label": label_name,
                "category": category,
                "score": 0.95,
                "mask": mask,
            }

    # 2) Collapse Left-shoe + Right-shoe / shoe into a single "Shoes" item —
    #    users think of them as one pair, and `_looks_already_cropped`
    #    handles single-item footwear photos more cleanly this way.
    shoe_keys = [k for k in list(by_label.keys()) if k.startswith(("Left-shoe", "Right-shoe", "Shoes", "shoe")) and not k.startswith("sock")]
    if shoe_keys:
        pair_items = [by_label.pop(k) for k in shoe_keys]
        pair_masks = [x["mask"] for x in pair_items if x and x.get("mask") is not None]
        if pair_masks:
            combined = pair_masks[0]
            for m in pair_masks[1:]:
                combined = np.maximum(combined, m)
            by_label["Shoes"] = {
                "label": "Shoes",
                "category": "footwear",
                "score": 0.95,
                "mask": combined,
            }

    has_torso_upper_scene = any(
        it.get("category") in ("top", "outerwear", "dress")
        and _mask_bbox(it["mask"]) is not None
        and _mask_bbox(it["mask"])[0] < int(0.40 * H)
        for it in by_label.values() if it.get("mask") is not None
    )
    # 2a) Footwear Consolidation (when SegFormer fragments footwear into multiple pieces or mislabels shoe parts on footwear-focused photos)
    if "Shoes" in by_label and not has_torso_upper_scene and not has_human:
        from scipy import ndimage
        while True:
            shoes_mask = by_label["Shoes"]["mask"]
            shoes_bb = _mask_bbox(shoes_mask)
            if not shoes_bb:
                break
            sy1, sx1, sy2, sx2 = shoes_bb
            merged_any = False
            for other_key, other_it in list(by_label.items()):
                if other_key == "Shoes" or other_it.get("mask") is None:
                    continue
                obb = _mask_bbox(other_it["mask"])
                if not obb:
                    continue
                oy1, ox1, oy2, ox2 = obb
                o_cat = (other_it.get("category") or "").lower()

                # REAL APPAREL (top, bottom, skirt, pants, dress, outerwear) CAN NEVER BE FOOTWEAR!
                # Shoes must NEVER absorb real clothing garments under any circumstances.
                o_lbl = str(other_it.get("label") or other_key).lower()
                is_real_apparel = (
                    o_cat in ("top", "bottom", "dress", "outerwear")
                    or any(k in o_lbl for k in ("skirt", "pant", "trouser", "jean", "short", "shirt", "blouse", "top", "sweater", "jacket", "coat", "dress", "suit", "blazer", "hoodie", "cardigan", "vest"))
                )
                if is_real_apparel:
                    continue

                x_inter = max(0, min(sx2, ox2) - max(sx1, ox1))
                y_inter = max(0, min(sy2, oy2) - max(sy1, oy1))
                o_area = max(1, (ox2 - ox1) * (oy2 - oy1))
                inter_area = x_inter * y_inter
                box_containment = inter_area / float(o_area)

                dil_other = ndimage.binary_dilation(other_it["mask"], iterations=15)
                dil_shoes = ndimage.binary_dilation(by_label["Shoes"]["mask"], iterations=15)
                touches = np.logical_and(dil_other, dil_shoes).any()
                is_proximate = _is_same_garment_component(shoes_bb, obb, min(H, W))
                vert_center_diff = abs(((sy1 + sy2) / 2.0) - ((oy1 + oy2) / 2.0))
                is_side_by_side = (vert_center_diff <= int(0.25 * H)) and (oy1 >= int(0.20 * H))

                if touches or is_proximate or box_containment >= 0.20 or is_side_by_side:
                    logger.info("clothing_parser: consolidating footwear fragment '%s' into Shoes", other_key)
                    by_label["Shoes"]["mask"] = np.maximum(by_label["Shoes"]["mask"], other_it["mask"])
                    del by_label[other_key]
                    merged_any = True
                    break
            if not merged_any:
                break

    # 2a-2) Collapse all Belt pieces into a single "Belt" item
    belt_keys = [k for k in list(by_label.keys()) if k.lower().startswith("belt")]
    if belt_keys:
        belt_items = [by_label.pop(k) for k in belt_keys]
        belt_masks = [x["mask"] for x in belt_items if x and x.get("mask") is not None]
        if belt_masks:
            combined = belt_masks[0]
            for m in belt_masks[1:]:
                combined = np.maximum(combined, m)
            by_label["Belt"] = {
                "label": "Belt",
                "category": "accessory",
                "score": 0.95,
                "mask": combined,
            }

    # 2a-3) Belt Consolidation (when SegFormer fragments a belt into buckle and strap pieces mislabeled as skirt/pants/accessory)
    if "Belt" in by_label and not is_side_by_side_unworn_cluster:
        from scipy import ndimage
        while True:
            belt_mask = by_label["Belt"]["mask"]
            belt_bb = _mask_bbox(belt_mask)
            if not belt_bb:
                break
            by1, bx1, by2, bx2 = belt_bb
            belt_h = max(1, by2 - by1)
            belt_y_center = (by1 + by2) / 2.0
            merged_any = False
            for other_key, other_it in list(by_label.items()):
                if other_key == "Belt" or other_it.get("mask") is None:
                    continue
                obb = _mask_bbox(other_it["mask"])
                if not obb:
                    continue
                oy1, ox1, oy2, ox2 = obb
                o_h = max(1, oy2 - oy1)
                o_cat = (other_it.get("category") or "").lower()
                o_lbl = (other_it.get("label") or "").lower()

                # If there is a genuine tall upper body garment or full-length pants, do not absorb it
                is_genuine_tall_top = o_cat in ("top", "dress", "outerwear") and (has_human or (oy1 < int(0.35 * H) and o_h >= int(0.25 * H)))
                is_genuine_tall_bottom = o_cat in ("bottom", "dress") and (has_human or (oy1 < int(0.55 * H) and o_h >= int(0.25 * H)))
                if is_genuine_tall_top or is_genuine_tall_bottom:
                    continue

                # Shoes/footwear should never be absorbed into a belt
                if o_cat == "footwear" or "shoe" in o_lbl:
                    continue

                x_inter = max(0, min(bx2, ox2) - max(bx1, ox1))
                y_inter = max(0, min(by2, oy2) - max(by1, oy1))
                o_area = max(1, (ox2 - ox1) * (oy2 - oy1))
                inter_area = x_inter * y_inter
                box_containment = inter_area / float(o_area)

                dil_other = ndimage.binary_dilation(other_it["mask"], iterations=15)
                dil_belt = ndimage.binary_dilation(by_label["Belt"]["mask"], iterations=15)
                touches = np.logical_and(dil_other, dil_belt).any()
                is_proximate = _is_same_garment_component(belt_bb, obb, min(H, W))
                vert_center_diff = abs(belt_y_center - ((oy1 + oy2) / 2.0))
                # For belts, strap pieces share the same horizontal band and are relatively thin (height <= 35% frame)
                is_belt_band = ((vert_center_diff <= int(0.20 * H)) or (y_inter > 0)) and (o_h <= int(0.35 * H))

                if touches or is_proximate or box_containment >= 0.20 or is_belt_band:
                    logger.info("clothing_parser: consolidating belt fragment '%s' into Belt", other_key)
                    by_label["Belt"]["mask"] = np.maximum(by_label["Belt"]["mask"], other_it["mask"])
                    del by_label[other_key]
                    merged_any = True
                    break
            if not merged_any:
                break

    # 2a-3b) Detect and synthesize Hat ONLY on standalone headwear close-ups when SegFormer (Fashion 47-class)
    # fragments a baseball cap into crown (vest/top/hood) and brim/visor (shorts/skirt).
    # NEVER run on full outfits, when Shoes or Belt are present, or when >= 3 distinct garment labels exist.
    def _is_headwear_label_key(k: str) -> bool:
        kl = (k or "").strip().lower()
        if kl in ("cape", "capes", "capri", "capris") or kl.startswith("cape"):
            return False
        return kl in ("hat", "headwear", "cap", "caps", "beanie") or kl.startswith(("hat", "headwear", "beanie"))

    if (
        not any(_is_headwear_label_key(k) or (v and v.get("category") == "headwear") for k, v in by_label.items())
        and not has_human
        and not has_anatomical_outfit_stack
        and not is_side_by_side_unworn_cluster
        and "Shoes" not in by_label
        and "Belt" not in by_label
        and len(by_label) <= 2
    ):
        from scipy import ndimage
        dome_candidates = []
        brim_candidates = []
        for k, it in list(by_label.items()):
            m = it.get("mask")
            if m is None:
                continue
            bb = _mask_bbox(m)
            if not bb:
                continue
            y1, x1, y2, x2 = bb
            h = max(1, y2 - y1)
            w = max(1, x2 - x1)
            cat = (it.get("category") or "").lower()
            lbl = (it.get("label") or "").lower()

            # Visor/brim candidates: wide, short bottom piece (shorts, skirt, scarf - never belt or full pants)
            is_brim_candidate = (
                any(b in lbl for b in ("short", "skirt", "scarf"))
            ) and (h <= int(0.45 * H)) and (float(w) / float(h) >= 1.1)

            # Dome candidates: compact upper piece (vest, hood, head covering)
            is_dome_candidate = (
                cat == "headwear"
                or any(d in lbl for d in ("vest", "hood", "cover"))
            ) and (h <= int(0.65 * H))

            if is_brim_candidate:
                brim_candidates.append((k, bb, it))
            elif is_dome_candidate:
                dome_candidates.append((k, bb, it))

        hat_pair_found = False
        for d_k, d_bb, d_it in dome_candidates:
            if hat_pair_found:
                break
            dy1, dx1, dy2, dx2 = d_bb
            d_w = max(1, dx2 - dx1)
            d_h = max(1, dy2 - dy1)
            for b_k, b_bb, b_it in brim_candidates:
                by1, bx1, by2, bx2 = b_bb
                b_w = max(1, bx2 - bx1)
                b_h = max(1, by2 - by1)

                vert_gap = max(0, by1 - dy2) if by1 >= dy2 else 0
                horiz_overlap = max(0, min(dx2, bx2) - max(dx1, bx1))
                total_h = max(dy2, by2) - min(dy1, by1)
                total_w = max(dx2, bx2) - min(dx1, bx1)

                is_cap_geometry = (
                    (by1 >= dy1 + int(0.20 * d_h))
                    and (vert_gap <= int(0.10 * H))
                    and (horiz_overlap >= int(0.35 * min(d_w, b_w)))
                    and (total_h <= int(0.85 * H))
                    and (float(total_w) / float(total_h) >= 0.75)
                )
                if is_cap_geometry:
                    logger.info("clothing_parser: synthesized Hat from dome '%s' and brim '%s'", d_k, b_k)
                    combined_mask = np.maximum(d_it["mask"], b_it["mask"])
                    by_label["Hat"] = {
                        "label": "Hat",
                        "category": "headwear",
                        "score": 0.95,
                        "mask": combined_mask,
                    }
                    del by_label[d_k]
                    del by_label[b_k]
                    hat_pair_found = True
                    break

    # 2a-4) Collapse all Hat/Headwear pieces into a single "Hat" item
    hat_keys = [
        k for k, v in list(by_label.items())
        if _is_headwear_label_key(k)
        or (v and v.get("category") == "headwear")
        or "head covering" in k.lower()
    ]
    if hat_keys:
        hat_items = [by_label.pop(k) for k in hat_keys]
        hat_masks = [x["mask"] for x in hat_items if x and x.get("mask") is not None]
        if hat_masks:
            combined = hat_masks[0]
            for m in hat_masks[1:]:
                combined = np.maximum(combined, m)
            by_label["Hat"] = {
                "label": "Hat",
                "category": "headwear",
                "score": 0.95,
                "mask": combined,
            }

    # 2a-5) Headwear Consolidation (when SegFormer fragments a standalone hat/cap into crown, visor/brim, and embroidery patches)
    if "Hat" in by_label and not has_human and not has_anatomical_outfit_stack and "Shoes" not in by_label and "Belt" not in by_label:
        from scipy import ndimage
        while True:
            hat_mask = by_label["Hat"]["mask"]
            hat_bb = _mask_bbox(hat_mask)
            if not hat_bb:
                break
            hy1, hx1, hy2, hx2 = hat_bb
            hat_h = max(1, hy2 - hy1)
            hat_w = max(1, hx2 - hx1)
            merged_any = False
            for other_key, other_it in list(by_label.items()):
                if other_key == "Hat" or other_it.get("mask") is None:
                    continue
                obb = _mask_bbox(other_it["mask"])
                if not obb:
                    continue
                oy1, ox1, oy2, ox2 = obb
                o_h = max(1, oy2 - oy1)
                o_w = max(1, ox2 - ox1)
                o_cat = (other_it.get("category") or "").lower()
                o_lbl = (other_it.get("label") or "").lower()

                # Never absorb genuine tall garments, footwear, or belts into a hat
                if o_cat in ("top", "dress", "outerwear", "bottom") and o_h >= int(0.35 * H):
                    continue
                if o_cat == "footwear" or "shoe" in o_lbl or "boot" in o_lbl or "belt" in o_lbl:
                    continue

                x_inter = max(0, min(hx2, ox2) - max(hx1, ox1))
                y_inter = max(0, min(hy2, oy2) - max(hy1, oy1))
                o_box_area = max(1, (ox2 - ox1) * (oy2 - oy1))
                inter_area = x_inter * y_inter
                box_containment = inter_area / float(o_box_area)

                dil_other = ndimage.binary_dilation(other_it["mask"], iterations=15)
                dil_hat = ndimage.binary_dilation(by_label["Hat"]["mask"], iterations=15)
                touches = np.logical_and(dil_other, dil_hat).any()
                is_proximate = _is_same_garment_component(hat_bb, obb, min(H, W))

                # Visor / brim check:
                vert_gap = max(0, oy1 - hy2) if oy1 >= hy2 else max(0, hy1 - oy2)
                horiz_overlap = max(0, min(hx2, ox2) - max(hx1, ox1))
                total_comb_h = max(hy2, oy2) - min(hy1, oy1)
                is_adjacent_brim = (
                    (vert_gap <= int(0.10 * H))
                    and (horiz_overlap >= int(0.30 * min(hat_w, o_w)))
                    and (o_h <= int(0.45 * H))
                    and (total_comb_h <= int(0.85 * H))
                )

                if touches or is_proximate or box_containment >= 0.20 or is_adjacent_brim:
                    logger.info("clothing_parser: consolidating headwear fragment '%s' into Hat", other_key)
                    by_label["Hat"]["mask"] = np.maximum(by_label["Hat"]["mask"], other_it["mask"])
                    del by_label[other_key]
                    merged_any = True
                    break
            if not merged_any:
                break

    distinct_cats = {it.get("category") for it in by_label.values()}
    has_torso_clothing = bool(distinct_cats & {"top", "dress", "outerwear"})
    has_human = bool(has_human or has_head or has_any_human or has_anatomical_outfit_stack or (has_torso_clothing and human_mask_full is not None and int(human_mask_full.sum()) >= 150))

    # 2a-6) Worn Hijab / Headscarf consolidation:
    # SegFormer splits a worn hijab/headscarf into a crown ("Hat") plus draped
    # fabric ("cape") framed tightly around a detected human face opening.
    # Merge crown + drape as "hijab" (category="headwear") instead of merging
    # Hat into an outerwear cape or swallowing underlying abaya/dress pieces.
    cape_keys = [k for k in list(by_label.keys()) if k.lower() == "cape" or k.lower().startswith("cape#")]
    if has_human and cape_keys and (human_mask_full is not None and human_mask_full.any()):
        face_ref = raw_face_skin_mask if (raw_face_skin_mask is not None and raw_face_skin_mask.any()) else (human_mask_full > 0)
        cape_masks = [by_label[ck]["mask"] for ck in cape_keys if by_label[ck].get("mask") is not None]
        if cape_masks:
            cape_union = np.maximum.reduce(cape_masks)
            cape_bb = _mask_bbox(cape_union)
            hat_entry = by_label.get("Hat")
            hat_bb = _mask_bbox(hat_entry["mask"]) if (hat_entry and hat_entry.get("mask") is not None) else None
            is_hijab_drape = False
            if cape_bb is not None:
                cy1, cx1, cy2, cx2 = cape_bb
                if hat_bb is not None:
                    hy1, hx1, hy2, hx2 = hat_bb
                    hw = max(1, hx2 - hx1)
                    horiz_ov = max(0, min(hx2, cx2) - max(hx1, cx1))
                    if hy1 <= int(0.35 * H) and hy2 >= cy1 - int(0.05 * H) and horiz_ov >= int(0.30 * hw):
                        by1, by2 = min(hy1, cy1), max(hy2, cy1 + int(0.35 * H))
                        bx1, bx2 = min(hx1, cx1), max(hx2, cx2)
                        if int(face_ref[by1:min(H, by2 + 1), bx1:min(W, bx2 + 1)].sum()) >= 50:
                            is_hijab_drape = True
                elif cy1 <= int(0.22 * H):
                    # Pure-cape prediction curving above and on both sides of face hole
                    fy_xs = np.where(face_ref)
                    if len(fy_xs[0]):
                        fy1, fy2 = int(fy_xs[0].min()), int(fy_xs[0].max())
                        fx1, fx2 = int(fy_xs[1].min()), int(fy_xs[1].max())
                        if cy1 < fy1 and cx1 < fx1 and cx2 > fx2 and fy2 <= int(0.60 * H):
                            is_hijab_drape = True
            if is_hijab_drape:
                combined_hijab = cape_union.copy()
                if "Hat" in by_label:
                    h_it = by_label.pop("Hat")
                    if h_it.get("mask") is not None:
                        combined_hijab = np.maximum(combined_hijab, h_it["mask"])
                for ck in cape_keys:
                    by_label.pop(ck, None)
                by_label["hijab"] = {
                    "label": "hijab",
                    "category": "headwear",
                    "score": 0.95,
                    "mask": combined_hijab,
                }
                logger.info("clothing_parser: consolidated worn crown/drape around face into 'hijab' (headwear)")

    # Direct Hat/Headwear framing a human face (even without a 'cape' drape region) is a worn hijab/headscarf.
    if (
        "hijab" not in by_label
        and has_human
        and raw_face_skin_mask is not None
        and raw_face_skin_mask.any()
        and "Hat" in by_label
        and by_label["Hat"].get("mask") is not None
    ):
        hat_bb = _mask_bbox(by_label["Hat"]["mask"])
        face_bb = _mask_bbox(raw_face_skin_mask)
        if hat_bb is not None and face_bb is not None:
            hy1, hx1, hy2, hx2 = hat_bb
            fy1, fx1, fy2, fx2 = face_bb
            face_h = max(1, fy2 - fy1)
            if hy1 < fy1 + int(0.15 * face_h) and hy2 >= fy2 - int(0.05 * face_h) and min(hx2, fx2) > max(hx1, fx1):
                h_it = by_label.pop("Hat")
                by_label["hijab"] = {
                    "label": "hijab",
                    "category": "headwear",
                    "score": 0.95,
                    "mask": h_it["mask"],
                }
                logger.info("clothing_parser: promoted face-framing headwear to 'hijab'")

    if (
        "hijab" in by_label
        and by_label["hijab"].get("mask") is not None
        and raw_face_skin_mask is not None
        and raw_face_skin_mask.any()
    ):
        try:
            by_label["hijab"]["mask"] = _recover_hijab_crown_mask(
                by_label["hijab"]["mask"],
                raw_face_skin_mask,
                np.array(img),
                class_mask,
            )
        except Exception as _crown_exc:  # noqa: BLE001
            logger.debug("clothing_parser: hijab crown recovery skipped: %s", _crown_exc)

    if "hijab" in by_label and by_label["hijab"].get("mask") is not None and has_human:
        face_ref_drape = (
            raw_face_skin_mask
            if (raw_face_skin_mask is not None and raw_face_skin_mask.any())
            else human_mask_full
        )
        try:
            by_label = _recover_hijab_drape_continuity(
                by_label,
                np.array(img),
                face_ref_drape,
                has_human=has_human,
            )
        except Exception as _drape_exc:  # noqa: BLE001
            logger.debug("clothing_parser: hijab drape continuity skipped: %s", _drape_exc)

        if "hijab" in by_label and by_label["hijab"].get("mask") is not None:
            try:
                by_label = await _refine_monochrome_hijab_with_gemini(
                    by_label,
                    img,
                    face_ref_drape,
                    has_human=has_human,
                )
            except Exception as _mono_exc:  # noqa: BLE001
                logger.debug("clothing_parser: monochrome hijab fallback skipped: %s", _mono_exc)

        if "hijab" in by_label and by_label["hijab"].get("mask") is not None:
            try:
                hijab_cur = by_label["hijab"]["mask"] > 0
                underlay = _extract_contrasting_hijab_underlay(
                    hijab_cur,
                    np.array(img),
                    face_ref_drape,
                )
                if underlay.any():
                    hijab_pruned = hijab_cur & (~underlay)
                    if int(hijab_pruned.sum()) >= max(80, int(0.25 * int(hijab_cur.sum()))):
                        by_label["hijab"]["mask"] = hijab_pruned.astype(np.uint8)
                        logger.info(
                            "clothing_parser: pruned %d contrasting underlay px from 'hijab'",
                            int(underlay.sum()),
                        )
                        if int(underlay.sum()) >= 120:
                            merged_into_existing = False
                            for uk, uit in by_label.items():
                                if (
                                    uk != "hijab"
                                    and (uit.get("category") or "").lower() in ("top", "outerwear", "dress", "suit")
                                    and uit.get("mask") is not None
                                ):
                                    uit["mask"] = np.maximum(uit["mask"] > 0, underlay).astype(np.uint8)
                                    merged_into_existing = True
                                    break
                            if not merged_into_existing:
                                by_label["top_underlay"] = {
                                    "label": "top, t-shirt, sweatshirt",
                                    "category": "top",
                                    "score": 0.85,
                                    "mask": underlay.astype(np.uint8),
                                }
            except Exception as _under_exc:  # noqa: BLE001
                logger.debug("clothing_parser: contrasting hijab underlay prune skipped: %s", _under_exc)

    # 2b) Patch 12e (May 2026) — Option B2 pair recovery for footwear.
    #     When the unified Shoes mask is anatomically lopsided (one
    #     half of the frame carries < 30% the mass of the other), the
    #     first SegFormer pass almost certainly missed a partner boot
    #     due to a strong global prior on the dominant side. Re-run
    #     SegFormer on the missing half to give the model a focused
    #     second look. If nothing turns up on the missing half, the
    #     photo genuinely only shows one boot (profile shot / occluded
    #     partner) — leave the mask alone so the saved card stays
    #     faithful to the original photo. See ``_recover_paired_footwear``.
    if "Shoes" in by_label:
        try:
            by_label["Shoes"]["mask"] = await asyncio.to_thread(
                _recover_paired_footwear, img, by_label["Shoes"]["mask"],
            )
        except Exception as exc:  # noqa: BLE001
            logger.info(
                "clothing_parser: pair recovery skipped after error: %s",
                repr(exc)[:120],
            )

    # 2c) Clean up every merged mask: fill shadow-holes, smooth jagged
    #     edges, drop floating specks. Without this step the alpha
    #     channel on cropped PNGs looks like swiss cheese.
    for item in by_label.values():
        cat_cur = (item.get("category") or "").lower()
        lbl_cur = (item.get("label") or "").lower()
        face_excl = (
            raw_face_skin_mask
            if (has_human and raw_face_skin_mask is not None and raw_face_skin_mask.any() and (cat_cur in ("headwear", "accessory") or lbl_cur in ("hijab", "cape", "scarf")))
            else None
        )
        item["mask"] = _postprocess_mask(
            item["mask"],
            keep_top_k=2 if item["label"] in ("Shoes", "Belt", "belt", "Hat", "hat", "Headwear", "headwear") else 1,
            exclude_mask=face_excl,
        )

    # 2d) Patch 12 (May 2026) — inter-label overlap suppression.
    by_label = _suppress_overlapping_garments(
        by_label,
        has_human=has_human,
        count_hint=count_hint,
    )

    # 2e) Footwear Partner Recovery after suppression:
    # If a footwear item survived alongside another side-by-side item at the footwear height tier
    # (e.g. left shoe predicted as Shoes and right shoe mislabeled as pants/cardigan),
    # merge them into a single Shoes pair. Strictly for isolated shoe photos (no torso apparel, no outfit).
    if "Shoes" in by_label and not has_human and not has_torso_clothing and not has_torso_upper_scene and len(by_label) >= 2:
        shoes_mask = by_label["Shoes"]["mask"]
        shoes_bb = _mask_bbox(shoes_mask)
        if shoes_bb:
            y1, x1, y2, x2 = shoes_bb
            h_shoe = max(1, y2 - y1)
            area_shoe = max(1, int(shoes_mask.sum()))
            keys_to_merge = []
            for other_key, other_it in list(by_label.items()):
                if other_key == "Shoes":
                    continue
                other_mask = other_it.get("mask")
                if other_mask is None:
                    continue
                obb = _mask_bbox(other_mask)
                if not obb:
                    continue
                oy1, ox1, oy2, ox2 = obb
                o_cat = (other_it.get("category") or "").lower()
                o_lbl = str(other_it.get("label") or other_key).lower()
                is_real_apparel = (
                    o_cat in ("top", "bottom", "dress", "outerwear", "headwear")
                    or any(k in o_lbl for k in ("skirt", "pant", "trouser", "jean", "short", "shirt", "blouse", "top", "sweater", "jacket", "coat", "dress", "suit", "blazer", "hoodie", "cardigan", "vest"))
                )
                if is_real_apparel:
                    continue

                # Shoes pair recovery is strictly for side-by-side shoes at the bottom tier of the frame
                x_center_diff = abs(((x1 + x2) / 2.0) - ((ox1 + ox2) / 2.0))
                if x_center_diff < int(0.10 * W):
                    continue

                h_other = max(1, oy2 - oy1)
                area_other = max(1, int(other_mask.sum()))
                vert_center_diff = abs(((y1 + y2) / 2.0) - ((oy1 + oy2) / 2.0))
                ratio_h = float(h_other) / float(h_shoe)
                ratio_area = float(area_other) / float(area_shoe)
                if (
                    vert_center_diff <= int(0.20 * H)
                    and 0.35 <= ratio_h <= 2.8
                    and 0.20 <= ratio_area <= 5.0
                ):
                    logger.info("clothing_parser: merging side-by-side partner shoe detection '%s' into Shoes pair", other_key)
                    by_label["Shoes"]["mask"] = np.maximum(by_label["Shoes"]["mask"], other_mask)
                    shoes_bb = _mask_bbox(by_label["Shoes"]["mask"])
                    if shoes_bb:
                        y1, x1, y2, x2 = shoes_bb
                        h_shoe = max(1, y2 - y1)
                        area_shoe = max(1, int(by_label["Shoes"]["mask"].sum()))
                    keys_to_merge.append(other_key)
            for k in keys_to_merge:
                del by_label[k]

    distinct_categories = {it.get("category") for it in by_label.values()}
    has_top = bool(distinct_categories & {"top", "dress", "outerwear"})
    has_bottom = "bottom" in distinct_categories
    has_shoes = "footwear" in distinct_categories
    is_multi_category_outfit = (has_top and has_bottom) or (has_top and has_shoes) or (has_bottom and has_shoes)

    # Read-only cluster hint for auto-routing unworn multi-garment scenes (wall hooks, racks, piles)
    # to the Mass pipeline without altering single/multi garment segmentation masks.
    unworn_cluster_hint = bool(not has_human and is_side_by_side_unworn_cluster)
    if not has_human and not unworn_cluster_hint and len(by_label) >= 2:
        if "Belt" in by_label and any(it.get("category") in ("bottom", "top", "outerwear") for k, it in by_label.items() if k != "Belt"):
            belt_bb = _mask_bbox(by_label["Belt"]["mask"])
            if belt_bb:
                by1, bx1, by2, bx2 = belt_bb
                bw = max(1, bx2 - bx1)
                bh = max(1, by2 - by1)
                if bh >= bw:
                    unworn_cluster_hint = True
                else:
                    for k_other, it_other in by_label.items():
                        if k_other == "Belt" or it_other.get("mask") is None:
                            continue
                        obb = _mask_bbox(it_other["mask"])
                        if obb:
                            x_in = max(0, min(bx2, obb[3]) - max(bx1, obb[1]))
                            if (x_in / float(bw)) < 0.65:
                                unworn_cluster_hint = True
                                break
        elif len(by_label) >= 3:
            unworn_cluster_hint = True
        elif len(by_label) >= 2 and any(k in by_label for k in ("Shoes", "footwear")) and any(it.get("category") in ("top", "outerwear", "dress") for it in by_label.values()) and not has_head:
            unworn_cluster_hint = True

    if (count_hint is None or count_hint <= 1) and not has_human and not unworn_cluster_hint and not is_multi_category_outfit and len(by_label) > 1:
        # Flat-lay or hanger photo of a single garment: any multiple detections are
        # sub-parts or two-tone splits of that single garment.
        items_list = list(by_label.values())
        def _garment_sort_key(it: dict[str, Any]) -> tuple[int, int]:
            cat = it.get("category", "")
            if cat in ("top", "dress", "outerwear"):
                cat_priority = 0
            elif cat == "bottom":
                cat_priority = 1
            elif cat == "footwear":
                cat_priority = 2
            else:
                cat_priority = 3
            area = int(it["mask"].sum()) if it.get("mask") is not None else 0
            return (cat_priority, -area)
        items_list.sort(key=_garment_sort_key)
        primary = items_list[0]
        for other in items_list[1:]:
            if other.get("mask") is not None:
                primary["mask"] = np.maximum(primary["mask"], other["mask"])
        by_label = {primary["label"]: primary}

    # 3) Finalise: compute bboxes from merged masks, emit canonical dict.
    out: list[dict[str, Any]] = []
    for item in by_label.values():
        bb = _mask_bbox(item["mask"])
        if bb is None:
            continue
        ymin, xmin, ymax, xmax = bb
        
        cat = (item.get("category") or "").lower()
        lbl = (item.get("label") or "").lower()

        # Category-appropriate human mask:
        # 1. Accessories and footwear:
        # For sunglasses/eyewear: wearer's face, hair, neck, and arms are NOT the sunglasses and must be subtracted!
        is_eyewear_item = lbl in ("sunglasses", "glasses", "eyewear") or "sunglass" in lbl or cat in ("sunglasses", "glasses", "eyewear")
        is_footwear_item = cat == "footwear" or lbl in ("shoes", "sandals", "sneakers", "boots", "floppers", "clogs", "slides") or "shoe" in lbl
        
        if is_eyewear_item:
            # For sunglasses/eyewear: wearer's face, hair, neck, and arms are NOT the sunglasses and must be subtracted!
            garment_human_mask = human_mask_full
        elif is_footwear_item:
            # For footwear: subtract legs (Left-leg, Right-leg), arms, and head/face!
            footwear_human_ids = leg_class_ids | arm_class_ids | head_class_ids
            garment_human_mask = (
                np.isin(class_mask, list(footwear_human_ids)).astype(np.uint8)
                if footwear_human_ids and np.isin(class_mask, list(footwear_human_ids)).any()
                else None
            )
        elif cat in ("accessory", "headwear") or lbl in ("belt", "bag", "scarf", "hat", "cap", "beanie"):
            # Wearer's arms, legs, face, hair, and torso are NOT the accessory!
            # Subtract human body so hands, fingers, skin, and limbs don't cling to the accessory.
            garment_human_mask = human_mask_full
        # 2. Bottoms (pants, skirt, shorts, chinos): NEVER subtract legs! Pants cover legs. Subtract arms and head/torso.
        elif cat in ("bottom", "pants", "skirt") or lbl in ("pants", "skirt"):
            upper_human_ids = arm_class_ids | head_class_ids
            if upper_human_ids and np.isin(class_mask, list(upper_human_ids)).any():
                arm_m = np.isin(class_mask, list(upper_human_ids)).astype(np.uint8)
                if arm_m.any() and int(arm_m.sum()) >= 80:
                    from scipy import ndimage
                    h_h, h_w = arm_m.shape
                    smooth_sigma = max(1.5, min(5.0, float(min(h_h, h_w)) * 0.003))
                    arm_m = (ndimage.gaussian_filter(arm_m.astype(float), sigma=smooth_sigma) >= 0.5).astype(np.uint8)
                    garment_human_mask = arm_m
                else:
                    garment_human_mask = None
            else:
                garment_human_mask = None
        # 3. Tops, outerwear, dresses: head + arms (never legs)
        elif cat in ("top", "outerwear", "dress") or lbl in ("upper-clothes", "coat", "dress"):
            upper_human_ids = head_class_ids | arm_class_ids
            if upper_human_ids and np.isin(class_mask, list(upper_human_ids)).any():
                up_m = np.isin(class_mask, list(upper_human_ids)).astype(np.uint8)
                if up_m.any() and int(up_m.sum()) >= 80:
                    from scipy import ndimage
                    h_h, h_w = up_m.shape
                    smooth_sigma = max(1.5, min(5.0, float(min(h_h, h_w)) * 0.003))
                    up_m = (ndimage.gaussian_filter(up_m.astype(float), sigma=smooth_sigma) >= 0.5).astype(np.uint8)
                    garment_human_mask = up_m
                else:
                    garment_human_mask = None
            else:
                garment_human_mask = None
        else:
            garment_human_mask = human_mask_full

        raw_lbl = item["label"]
        canonical_lbl = _CANONICAL_LABEL.get(raw_lbl) or _CANONICAL_LABEL.get(str(raw_lbl).strip().lower(), raw_lbl)
        out.append(
            {
                "label": canonical_lbl,
                "category": item["category"],
                "score": float(item["score"]),
                "bbox": [
                    int(ymin / H * 1000),
                    int(xmin / W * 1000),
                    int(ymax / H * 1000),
                    int(xmax / W * 1000),
                ],
                "mask": item["mask"],
                "_human_mask_full": garment_human_mask,
                "_global_human_mask": human_mask_full,
                "has_human_head": bool(has_head),
                "has_human_skin": bool(has_any_human),
                "_unworn_cluster_hint": bool(unworn_cluster_hint),
            }
        )
    logger.info(
        "clothing_parser: produced %d garment(s) labels=%s",
        len(out),
        [o["label"] for o in out],
    )
    return out


# ---------------------------------------------------------------------
# Helpers used by garment_vision.analyze_outfit to build cutout crops.
# ---------------------------------------------------------------------
def crop_with_mask(
    image_bytes: bytes,
    bbox_norm: list[int] | tuple[int, ...],
    mask: np.ndarray | None,
    *,
    padding_pct: float = 0.04,
) -> tuple[bytes, tuple[int, int, int, int]] | None:
    """Crop image to bbox+padding, optionally apply mask as alpha channel.

    * `bbox_norm` is `[ymin, xmin, ymax, xmax]` on 0..1000 scale.
    * `mask` is full-resolution binary uint8. When `None`, returns a
      plain JPEG crop (compatible with the legacy bbox path).
    * Returns `(image_bytes, (x1, y1, x2, y2))` or `None` on failure.
      Bytes are PNG when a mask is applied (preserves transparency),
      JPEG otherwise.
    """
    try:
        img = Image.open(io.BytesIO(image_bytes))
    except Exception:  # noqa: BLE001
        return None
    W, H = img.size
    try:
        ymin, xmin, ymax, xmax = [int(v) for v in bbox_norm]
    except Exception:  # noqa: BLE001
        return None
    if not (0 <= xmin < xmax <= 1000 and 0 <= ymin < ymax <= 1000):
        return None
    x1 = max(0, int(xmin / 1000.0 * W - W * padding_pct))
    y1 = max(0, int(ymin / 1000.0 * H - H * padding_pct))
    x2 = min(W, int(xmax / 1000.0 * W + W * padding_pct))
    y2 = min(H, int(ymax / 1000.0 * H + H * padding_pct))
    if x2 - x1 <= 4 or y2 - y1 <= 4:
        return None

    if mask is None:
        out = img.convert("RGB").crop((x1, y1, x2, y2))
        buf = io.BytesIO()
        out.save(buf, format="JPEG", quality=88, optimize=True)
        return buf.getvalue(), (x1, y1, x2, y2)

    # Apply semantic mask as alpha
    rgba = img.convert("RGBA")
    cropped = rgba.crop((x1, y1, x2, y2))
    if mask.shape != (H, W):
        m_resized = np.array(
            Image.fromarray((mask * 255).astype(np.uint8), mode="L").resize(
                (W, H), Image.BILINEAR
            )
        )
    else:
        m_resized = (mask * 255).astype(np.uint8)
    mask_crop = m_resized[y1:y2, x1:x2]

    # Feather the alpha edge so the cutout doesn't look stair-stepped.
    # A 1.2 px gaussian blur softens binary edges into a clean anti-
    # aliased boundary without dissolving thin straps. Skip when Pillow
    # is not available with the filter (extremely rare).
    try:
        alpha_im = Image.fromarray(mask_crop, mode="L").filter(
            ImageFilter.GaussianBlur(radius=1.2)
        )
        # Re-clip to 0/255 range — the blur leaves us in 0..255 already.
        feathered = np.array(alpha_im)
    except Exception:  # noqa: BLE001
        feathered = mask_crop

    # Combine existing alpha with semantic mask (min = union-of-opaque).
    alpha = np.array(cropped.split()[-1])
    new_alpha = np.minimum(alpha, feathered).astype(np.uint8)
    cropped.putalpha(Image.fromarray(new_alpha, mode="L"))
    buf = io.BytesIO()
    cropped.save(buf, format="PNG", optimize=True)
    return buf.getvalue(), (x1, y1, x2, y2)


def bbox_to_pixels(
    image_bytes: bytes,
    bbox_norm: list[int] | tuple[int, ...],
    *,
    padding_pct: float = 0.04,
) -> tuple[int, int, int, int] | None:
    """Translate a 0..1000 bbox into pixel coords for the given image,
    applying the same padding the crop pipeline uses. Returns
    ``(x1, y1, x2, y2)`` or ``None`` if the bbox is degenerate.

    Useful when callers want a JPEG bbox crop AND a matching slice of a
    full-resolution mask (no second image decode needed).
    """
    try:
        img = Image.open(io.BytesIO(image_bytes))
    except Exception:  # noqa: BLE001
        return None
    W, H = img.size
    try:
        ymin, xmin, ymax, xmax = [int(v) for v in bbox_norm]
    except Exception:  # noqa: BLE001
        return None
    if not (0 <= xmin < xmax <= 1000 and 0 <= ymin < ymax <= 1000):
        return None
    x1 = max(0, int(xmin / 1000.0 * W - W * padding_pct))
    y1 = max(0, int(ymin / 1000.0 * H - H * padding_pct))
    x2 = min(W, int(xmax / 1000.0 * W + W * padding_pct))
    y2 = min(H, int(ymax / 1000.0 * H + H * padding_pct))
    if x2 - x1 <= 4 or y2 - y1 <= 4:
        return None
    return x1, y1, x2, y2


def _normalize_mask_to_u8(m: np.ndarray) -> np.ndarray:
    """Normalize any mask (bool, 0/1 int, 0.0-1.0 float, or 0/255 u8) to uint8 0/255."""
    if m is None or m.size == 0:
        return np.zeros((0, 0), dtype=np.uint8)
    if m.dtype == bool:
        return (m.astype(np.uint8) * 255)
    max_val = float(m.max())
    if max_val <= 1.0:
        return (m.astype(float) * 255.0).clip(0, 255).astype(np.uint8)
    return np.clip(m, 0, 255).astype(np.uint8)


def slice_mask_to_bbox(
    mask: np.ndarray, image_size: tuple[int, int], box_xyxy: tuple[int, int, int, int]
) -> np.ndarray | None:
    """Return the portion of ``mask`` covering the pixel-coord ``box_xyxy``.

    * ``mask`` is a full-resolution binary uint8 (0/1 or 0/255) array.
    * ``image_size`` is ``(W, H)`` — the original image's dimensions.
    * ``box_xyxy`` is ``(x1, y1, x2, y2)`` in pixel coords (already padded).

    Returns a uint8 binary mask sized ``(y2-y1, x2-x1)`` aligned to the
    bbox crop, or ``None`` on shape mismatch.
    """
    W, H = image_size
    x1, y1, x2, y2 = box_xyxy
    norm_mask = _normalize_mask_to_u8(mask)
    if norm_mask.shape != (H, W):
        # Resize to full resolution with smooth bilinear interpolation
        try:
            norm_mask = np.array(
                Image.fromarray(norm_mask, mode="L").resize(
                    (W, H), Image.BILINEAR
                )
            )
        except Exception:  # noqa: BLE001
            return None
    sliced = (norm_mask[y1:y2, x1:x2] > 127).astype(np.uint8)
    return sliced


def apply_alpha_intersection(
    matted_png_bytes: bytes,
    seg_mask_bbox: np.ndarray | None = None,
    *,
    category: str | None = None,
    label: str | None = None,
    human_mask: np.ndarray | None = None,
    is_padded_canvas: bool = False,
    other_mask: np.ndarray | None = None,
    is_single_item: bool = False,
) -> bytes | None:
    """Refine a rembg-matted PNG by AND-ing its alpha with a SegFormer mask.
    
    If is_single_item is True, returns matted_png_bytes immediately without
    modifying rembg's studio-grade alpha boundary.
    If seg_mask_bbox is None, still subtracts human_mask and other_mask to
    isolate non-SegFormer detections (e.g. Gemini-detected bags/accessories).
    """
    try:
        im = Image.open(io.BytesIO(matted_png_bytes)).convert("RGBA")
    except Exception:  # noqa: BLE001
        if is_single_item:
            return matted_png_bytes
        return None
    arr = np.array(im)
    Hc, Wc = arr.shape[:2]

    # GarmentVision spec: calibrated safety margins (4-16px)
    # SegFormer acts as a coarse semantic envelope; rembg provides studio-grade alpha boundaries.
    norm_cat = (category or "").lower().replace(" ", "").replace("-", "")
    norm_lbl = (label or "").lower().replace(" ", "").replace("-", "")
    is_eyewear = bool(
        norm_cat in {"sunglasses", "glasses", "eyewear"}
        or norm_lbl in {"sunglasses", "glasses", "eyewear"}
        or any(w in str(category).lower() for w in ("sunglass", "glasses", "eyewear", "משקפ"))
        or any(w in str(label).lower() for w in ("sunglass", "glasses", "eyewear", "משקפ"))
    )
    is_footwear = bool(
        norm_cat in {"footwear", "shoes"}
        or any(w in norm_lbl for w in ("shoe", "boot", "sneaker", "sandal", "slipper", "clog", "heel", "flopper", "slides"))
    )
    _dilate_pct = _resolve_dilate_pct_for_category(category, label=label)
    if is_eyewear:
        _dilate_pct = min(_dilate_pct, 0.015)
    _DILATE_MIN_PX = 2 if is_eyewear else 4
    _DILATE_MAX_PX = 4 if is_eyewear else 16
    dilate_px = max(_DILATE_MIN_PX, min(_DILATE_MAX_PX, int(round(_dilate_pct * min(Hc, Wc) * 0.5))))

    # Initialize new_alpha with rembg's studio-grade alpha
    new_alpha = arr[:, :, 3].copy()
    has_human = human_mask is not None and bool(human_mask.any())
    has_other = other_mask is not None and bool(other_mask.any())
    if is_footwear and (is_single_item or (not has_human and not has_other)):
        return matted_png_bytes

    human_resized: np.ndarray | None = None
    if has_human:
        try:
            norm_human = _normalize_mask_to_u8(human_mask)
            if norm_human.shape != (Hc, Wc):
                human_resized = np.array(
                    Image.fromarray(norm_human, mode="L").resize((Wc, Hc), Image.BILINEAR)
                )
            else:
                human_resized = norm_human
        except Exception:  # noqa: BLE001
            human_resized = None

    mask_resized = None
    garment_core = None
    if seg_mask_bbox is not None:
        norm_seg = _normalize_mask_to_u8(seg_mask_bbox)
        # Resize mask with bilinear interpolation so contours remain continuous (never jagged NEAREST blocks)
        if norm_seg.shape != (Hc, Wc):
            try:
                mask_resized = np.array(
                    Image.fromarray(norm_seg, mode="L").resize((Wc, Hc), Image.BILINEAR)
                )
            except Exception:  # noqa: BLE001
                return None
        else:
            mask_resized = norm_seg

        # Patch 12g (May 2026) — SegFormer mask confidence check.
        # Small items (sunglasses, footwear, accessories) legitimately have small pixel counts.
        mask_pixels = int((mask_resized > 64).sum())
        if mask_pixels < 10 and not is_padded_canvas:
            logger.info(
                "apply_alpha_intersection: SegFormer mask empty (%d px) — keeping rembg-only output (crop %dx%d).",
                mask_pixels, Wc, Hc,
            )
            return matted_png_bytes if is_single_item else None

        is_bottom = norm_cat in {"bottom", "pants", "skirt"} or any(w in norm_lbl for w in ("short", "skirt", "pant", "trouser", "jean"))
        is_multi_segment = is_footwear or is_eyewear
        # Build solid garment core and protection region to protect fabric from false chewing
        try:
            from scipy import ndimage
            mask_bin_core = mask_resized > 64
            closed_core = ndimage.binary_closing(mask_bin_core, structure=np.ones((3 if is_multi_segment else 5, 3 if is_multi_segment else 5), dtype=bool), iterations=1)
            # Fill enclosed holes inside garment body (protects fabric from shadow-dropout chewing),
            # but never fill over enclosed human face/skin holes in headwear/hijabs.
            filled_core = closed_core if is_multi_segment else ndimage.binary_fill_holes(closed_core)
            is_head_or_acc = norm_cat in ("headwear", "accessory") or any(k in norm_lbl for k in ("hijab", "hat", "scarf", "cape"))
            if human_resized is not None and is_head_or_acc:
                filled_core = filled_core & (human_resized <= 80)
            garment_protect = filled_core | (mask_resized > 50)
            if human_resized is not None and is_head_or_acc:
                garment_protect = garment_protect & (human_resized <= 90)
            core_iter = max(1, min(2, int(round(min(Hc, Wc) * 0.005))))
            garment_core = ndimage.binary_erosion(filled_core, iterations=core_iter)
        except Exception:  # noqa: BLE001
            garment_protect = mask_resized > 50 if mask_resized is not None else None
            garment_core = None

        garment_weight = np.clip((mask_resized.astype(float) - 20.0) / 80.0, 0.0, 1.0)
    else:
        is_bottom = norm_cat in {"bottom", "pants", "skirt"} or any(w in norm_lbl for w in ("short", "skirt", "pant", "trouser", "jean"))
        is_multi_segment = is_footwear or is_eyewear
        garment_weight = None
        garment_protect = None

    is_acc = (
        norm_cat in {"accessory", "headwear", "bag", "belt", "jewelry"}
        or norm_lbl in {"hat", "cap", "caps", "beanie", "hijab", "bag", "belt", "necklace", "watch", "bracelet", "glove", "gloves", "mitten", "mittens"}
        or (
            norm_lbl not in ("scarf", "shawl", "poncho", "cape")
            and not norm_lbl.startswith("cape")
            and any(w in norm_lbl for w in ("hat", "beanie", "hijab", "bag", "belt", "necklace", "watch", "bracelet", "glove", "mitten", "כפפ"))
        )
    )
    if is_acc and not is_eyewear and not has_human and not has_other and norm_lbl not in ("scarf", "shawl", "poncho", "cape") and not norm_lbl.startswith("cape"):
        return matted_png_bytes

    # Single-item safety check: when SegFormer only captures part of rembg's solid foreground
    # (e.g. misclassifying a pair of gloves or textured accessory as a partial 'vest'/'shorts' box),
    # never clip or truncate rembg's studio-grade cutout against a partial SegFormer mask, while
    # still allowing small hanger-hook / yoke-dropout cleanups.
    partial_single_seg = False
    if is_single_item and mask_resized is not None and not has_human and not has_other:
        rembg_solid = new_alpha >= 32
        rembg_cnt = int(rembg_solid.sum())
        if rembg_cnt >= 100:
            try:
                from scipy import ndimage as _ndi
                seg_loose = _ndi.binary_dilation(mask_resized > 40, iterations=8)
                seg_cov = float((rembg_solid & seg_loose).sum()) / float(rembg_cnt)
                if seg_cov < 0.85:
                    logger.info(
                        "apply_alpha_intersection: partial SegFormer coverage (%.2f < 0.85) on single item — skipping envelope clip",
                        seg_cov,
                    )
                    partial_single_seg = True
            except Exception:  # noqa: BLE001
                pass

    # 1. Smooth, anti-aliased human mask subtraction (face, hair, skin, arms, legs)
    if has_human and human_resized is not None:
        try:

            # Zero out human mask over the target garment interior so garment fabric is NEVER chewed
            if garment_protect is not None and garment_protect.any():
                human_clean = np.where(garment_protect, np.uint8(0), human_resized)
            elif garment_weight is not None:
                human_clean = (human_resized.astype(float) * (1.0 - garment_weight)).round().astype(np.uint8)
            else:
                human_clean = human_resized

            # Anti-aliased Gaussian blur on subtraction mask
            human_blur = Image.fromarray(human_clean, mode="L").filter(ImageFilter.GaussianBlur(radius=1.5))
            human_factor = np.array(human_blur, dtype=float) / 255.0

            # Outside garment_protect, subtract human parts smoothly
            sub_human = np.clip(1.0 - human_factor, 0.0, 1.0)
            if garment_protect is not None and garment_protect.any():
                # Smooth the transition with Gaussian anti-aliasing to eliminate staircase-like edges on shoes and collars
                from scipy import ndimage
                protect_smooth = ndimage.gaussian_filter(garment_protect.astype(float), sigma=1.2)
                sub_human = np.clip(sub_human * (1.0 - protect_smooth) + 1.0 * protect_smooth, 0.0, 1.0)
            new_alpha = (new_alpha.astype(float) * sub_human).round().astype(np.uint8)
        except Exception as exc:  # noqa: BLE001
            logger.info(
                "apply_alpha_intersection: human-mask subtraction failed: %s",
                repr(exc)[:120],
            )

    # 2. Human skin chrominance filter outside confident garment body
    # (Excises bare neck skin, hanging hands next to jacket hems, fingers on waistbands, bare legs)
    skin_excised = None
    if ((not is_single_item) or is_eyewear or is_acc or (mask_resized is not None)) and not partial_single_seg:
        try:
            is_skin = _compute_skin_rgb_mask(arr) & (new_alpha > 30)
            skin_protect = garment_protect
            is_nude_garment = False
            if mask_resized is not None:
                confident_body = (mask_resized >= 180) & (new_alpha > 30)
                if not confident_body.any() and garment_protect is not None:
                    confident_body = garment_protect & (new_alpha > 30)
                body_count = int(confident_body.sum())
                if body_count > 0:
                    skin_body_ratio = float((is_skin & confident_body).sum()) / float(body_count)
                    is_nude_garment = skin_body_ratio >= 0.35

            skip_single_nude = is_single_item and is_nude_garment and not (is_eyewear or is_acc)
            if not skip_single_nude:
                if mask_resized is not None:
                    if is_bottom:
                        # Hands/wrists resting on the waistband (top 28% of pants crop)
                        y_coords = np.arange(Hc)[:, None]
                        is_waist_zone = y_coords <= (0.28 * Hc)
                        is_skin = is_skin & (
                            (mask_resized <= 40)
                            | (mask_resized < 180 if not is_nude_garment else is_waist_zone)
                        )
                    elif norm_cat in {"top", "outerwear", "suit", "fullbody", "dress", "headwear", "accessory"} or any(w in norm_lbl for w in ("hijab", "hat", "scarf")):
                        if is_nude_garment:
                            # Hands hanging next to jacket hems (bottom 25% of jacket crop)
                            y_coords = np.arange(Hc)[:, None]
                            is_hem_zone = y_coords >= (0.75 * Hc)
                            is_skin = is_skin & ((mask_resized <= 40) | (is_hem_zone & (mask_resized < 180)))
                        else:
                            # Non-nude garment: excise neck/cuff/face skin even where SegFormer bled moderate weights (<180)
                            is_skin = is_skin & (mask_resized < 180)

                    if not is_nude_garment:
                        skin_protect = mask_resized >= 180

                if is_skin.any():
                    skin_u8 = (is_skin * 255).astype(np.uint8)
                    if skin_protect is not None and skin_protect.any():
                        skin_clean = np.where(skin_protect, np.uint8(0), skin_u8)
                    elif garment_weight is not None:
                        skin_clean = (skin_u8.astype(float) * (1.0 - garment_weight)).round().astype(np.uint8)
                    else:
                        skin_clean = skin_u8

                    skin_excised = skin_clean > 0
                    if skin_excised.any():
                        skin_blur = Image.fromarray(skin_clean, mode="L").filter(ImageFilter.GaussianBlur(radius=1.5))
                        skin_factor = np.array(skin_blur, dtype=float) / 255.0
                        sub_skin = np.clip(1.0 - skin_factor, 0.0, 1.0)
                        if skin_protect is not None and skin_protect.any():
                            from scipy import ndimage
                            protect_smooth = ndimage.gaussian_filter(skin_protect.astype(float), sigma=1.2)
                            sub_skin = np.clip(sub_skin * (1.0 - protect_smooth) + 1.0 * protect_smooth, 0.0, 1.0)
                        new_alpha = (new_alpha.astype(float) * sub_skin).round().astype(np.uint8)
        except Exception as exc:  # noqa: BLE001
            logger.info(
                "apply_alpha_intersection: skin-chrominance subtraction failed: %s",
                repr(exc)[:120],
            )

    # 2b. Upper garment neck/head trimming & hanger hook/triangle excision:
    # A human head, neck, chin, throat, or hanger hook/triangle must NEVER float above collars or in neck openings!
    is_upper_wear = (
        norm_cat in {"top", "outerwear", "suit", "dress", "fullbody"}
        or norm_lbl in ("scarf", "shawl", "poncho", "cape")
    )
    if is_upper_wear and mask_resized is not None:
        try:
            garment_pts = np.where(mask_resized > 40)
            if len(garment_pts[0]) > 0:
                ys, xs = garment_pts
                apex_y = int(ys.min())

                if not is_single_item:
                    # Anything above the garment apex on multi-item / human wearer is head / neck / hanger hook
                    if apex_y > 2:
                        new_alpha[:max(0, apex_y - 2), :] = 0
                    # Column-wise contour trimming along the central neckline/collar notch for human wearers
                    col_min_y = np.full(Wc, Hc, dtype=int)
                    np.minimum.at(col_min_y, xs, ys)
                    # Bounding: a neckline / V-neck curve never dips deeper than 28% of crop height from apex.
                    # Deeper dips are occlusions (hair, jewelry, scarves, hands) and must NOT slice the garment!
                    max_neck_dip = min(Hc - 1, apex_y + max(16, int(0.28 * Hc)))
                    col_min_y = np.minimum(col_min_y, max_neck_dip)

                    # Restrict column trimming to the central neck/throat corridor (18% to 82% of width)
                    # so shoulders, lapels, and fur collars on either side are never truncated.
                    neck_cols = np.zeros(Wc, dtype=bool)
                    neck_cols[int(0.18 * Wc):int(0.82 * Wc)] = True
                    valid_cols = (col_min_y < Hc) & neck_cols
                    if valid_cols.any():
                        y_indices = np.arange(Hc)[:, None]
                        # Pixels above the collar in the central neck zone are neck/face/background/hanger hook
                        above_collar = (y_indices < (col_min_y[None, :] - 3)) & valid_cols[None, :]
                        new_alpha = np.where(above_collar, np.uint8(0), new_alpha)

                        # Smoothly attenuate alpha inside the collar opening between shoulders
                        in_neck_box = (y_indices <= max_neck_dip) & valid_cols[None, :]
                        neck_weight = np.clip((mask_resized.astype(float) - 45.0) / 45.0, 0.0, 1.0)
                        new_alpha = np.where(
                            in_neck_box & (mask_resized < 90),
                            (new_alpha.astype(float) * neck_weight).round().astype(np.uint8),
                            new_alpha,
                        )
                else:
                    # Single items (flat lay or hanger): NO human throat/neck exists!
                    # Preserve wide garment tops (hat crowns/straps, two-tone yokes) above SegFormer's coarse apex_y,
                    # and only strip narrow centered hanger hooks above apex_y.
                    if apex_y > 2:
                        solid_fg = new_alpha >= 32
                        if solid_fg.any():
                            fg_xs = np.where(solid_fg)[1]
                            fg_x_min, fg_x_max = int(fg_xs.min()), int(fg_xs.max())
                            fg_bbox_w = max(1, fg_x_max - fg_x_min + 1)
                            narrow_hook_w = min(35, max(15, int(Wc * 0.08)))
                            for hy in range(0, max(0, apex_y - 2)):
                                hxs = np.where(solid_fg[hy, :])[0]
                                if len(hxs) == 0:
                                    continue
                                hw = int(hxs[-1] - hxs[0] + 1)
                                hxc = float(hxs[-1] + hxs[0]) / 2.0
                                if hw <= narrow_hook_w and (fg_x_min + 0.35 * fg_bbox_w) <= hxc <= (fg_x_min + 0.65 * fg_bbox_w):
                                    new_alpha[hy, max(0, int(hxs[0]) - 2):min(Wc, int(hxs[-1]) + 3)] = 0

                    # Excise narrow horizontal wooden/plastic hanger crossbars inside the upper collar opening
                    # without cutting vertical straps or dark-taupe garment fabric.
                    g_h_span = max(1, int(ys.max()) - apex_y + 1)
                    max_neck_dip = min(Hc - 1, apex_y + max(12, int(0.14 * g_h_span)))
                    neck_cols = np.zeros(Wc, dtype=bool)
                    neck_cols[int(0.28 * Wc):int(0.72 * Wc)] = True
                    in_neck_zone = (np.arange(Hc)[:, None] <= max_neck_dip) & neck_cols[None, :]

                    r = arr[:, :, 0].astype(float)
                    g = arr[:, :, 1].astype(float)
                    b = arr[:, :, 2].astype(float)
                    # Wood chrominance: warm brownish tones, excluding dark-taupe fabric (e.g. RGB ~ 68,59,50)
                    is_wood = (
                        (r > g) & (g > b) &
                        (r >= 100.0) & (r < 185.0) &
                        (g >= 65.0) & (g < 150.0) &
                        (b >= 30.0) & (b < 115.0) &
                        ((r - b) >= 22.0)
                    )
                    # Dark plastic/wire: very low luminance
                    is_dark_hanger = (r < 45.0) & (g < 45.0) & (b < 45.0)
                    is_hanger_material = is_wood | is_dark_hanger

                    # Only excise confirmed horizontal crossbar components where SegFormer has low confidence,
                    # and limit to <= 4% of foreground area so dark fabric or vertical straps are never bitten out.
                    raw_hanger = in_neck_zone & is_hanger_material & (mask_resized < 80) & (new_alpha >= 32)
                    if raw_hanger.any():
                        from scipy import ndimage as _ndi
                        h_lbl, h_num = _ndi.label(raw_hanger)
                        hanger_to_remove = np.zeros_like(raw_hanger, dtype=bool)
                        for h_idx in range(1, h_num + 1):
                            c_mask = h_lbl == h_idx
                            c_ys, c_xs = np.where(c_mask)
                            comp_h = int(c_ys.max() - c_ys.min() + 1)
                            comp_w = int(c_xs.max() - c_xs.min() + 1)
                            if comp_w >= comp_h * 1.1 and comp_w >= 8:
                                hanger_to_remove |= c_mask
                        fg_cnt = max(1, int((new_alpha >= 32).sum()))
                        if hanger_to_remove.any() and int(hanger_to_remove.sum()) <= int(0.04 * fg_cnt):
                            new_alpha = np.where(hanger_to_remove, np.uint8(0), new_alpha)
        except Exception as _neck_exc:
            logger.debug("apply_alpha_intersection collar neck trim: %s", _neck_exc)

    # 3. Soft envelope boundary containment (multi-garment separation handled by dilated soft envelope below)
    pass

    # 3b. Suppress adjacent garments (pants over shoes, shirts under jackets, abayas under hijabs) using other_mask
    other_resized: np.ndarray | None = None
    if other_mask is not None and bool(other_mask.any()) and (not is_single_item or has_human):
        try:
            norm_other = _normalize_mask_to_u8(other_mask)
            if norm_other.shape != (Hc, Wc):
                other_resized = np.array(
                    Image.fromarray(norm_other, mode="L").resize((Wc, Hc), Image.BILINEAR)
                )
            else:
                other_resized = norm_other

            # Protect garment body so adjacent items never bite into or chew the target garment's fabric
            protect_zone = garment_protect if (garment_protect is not None and garment_protect.any()) else garment_core
            if protect_zone is not None and protect_zone.any():
                other_clean = np.where(protect_zone, np.uint8(0), other_resized)
            elif garment_weight is not None:
                other_clean = (other_resized.astype(float) * (1.0 - garment_weight)).round().astype(np.uint8)
            else:
                other_clean = other_resized

            other_blur = Image.fromarray(other_clean, mode="L").filter(ImageFilter.GaussianBlur(radius=1.5))
            other_factor = np.array(other_blur, dtype=float) / 255.0
            sub_other = np.clip(1.0 - other_factor, 0.0, 1.0)
            if protect_zone is not None and protect_zone.any():
                from scipy import ndimage
                protect_smooth = ndimage.gaussian_filter(protect_zone.astype(float), sigma=1.2)
                sub_other = np.clip(sub_other * (1.0 - protect_smooth) + 1.0 * protect_smooth, 0.0, 1.0)
            new_alpha = (new_alpha.astype(float) * sub_other).round().astype(np.uint8)
        except Exception as exc:  # noqa: BLE001
            logger.info(
                "apply_alpha_intersection: other_mask subtraction failed: %s",
                repr(exc)[:120],
            )

    # 4. Intersect with the smooth, dilated soft envelope of the target garment.
    # Excludes far-away background debris, detached plants, and hooks outside the garment envelope.
    if mask_resized is not None and not partial_single_seg:
        try:
            from scipy import ndimage
            mask_bin = mask_resized > 50
            closed = ndimage.binary_closing(
                mask_bin,
                structure=np.ones((3 if (is_eyewear or is_footwear or is_acc) else 5, 3 if (is_eyewear or is_footwear or is_acc) else 5), dtype=bool),
                iterations=1
            )
            filled = closed if is_multi_segment else ndimage.binary_fill_holes(closed)
            if filled is None:  # type: ignore[truthy-bool]
                filled = closed
            if human_resized is not None and (norm_cat in ("headwear", "accessory") or any(k in norm_lbl for k in ("hijab", "hat", "scarf", "cape"))):
                filled = filled & (human_resized <= 80)

            if (norm_lbl == "hijab" or "hijab" in norm_lbl) and human_resized is not None and (human_resized > 80).any():
                try:
                    face_ys = np.where(human_resized > 80)[0]
                    if len(face_ys) > 0:
                        f_h = max(1, int(face_ys.max()) - int(face_ys.min()) + 1)
                        crown_limit_y = min(Hc, int(face_ys.max()) + max(6, int(0.08 * f_h)))
                        rembg_crown = (
                            (new_alpha > 40)
                            & (np.arange(Hc)[:, None] <= crown_limit_y)
                            & (human_resized <= 80)
                        )
                        if skin_excised is not None and skin_excised.shape == (Hc, Wc):
                            rembg_crown &= (~skin_excised)
                        if other_resized is not None and other_resized.shape == (Hc, Wc):
                            rembg_crown &= (other_resized <= 80)
                        if rembg_crown.any() and filled.any():
                            cand_crown = filled | rembg_crown
                            lab_c, _ = ndimage.label(cand_crown, structure=np.ones((3, 3), dtype=bool))
                            seed_c = np.unique(lab_c[filled])
                            seed_c = seed_c[seed_c > 0]
                            if len(seed_c):
                                filled = np.isin(lab_c, seed_c) & (human_resized <= 80)
                except Exception:  # noqa: BLE001
                    pass
            
            if is_footwear:
                # Footwear parsing models (ATR / LIP / DeepFashion) omit ankle straps, buckles,
                # wrap laces, and boot shafts above the vamp. The footwear envelope must extend
                # all the way upward across the shoe columns so ankle straps and ties are never amputated!
                footwear_ys = np.where(filled)[0]
                if len(footwear_ys) > 0:
                    footwear_cols = filled.any(axis=0)
                    footwear_cols_dil = ndimage.binary_dilation(footwear_cols, structure=np.ones(9, dtype=bool))
                    filled[:int(footwear_ys.max()), footwear_cols_dil] = True

            is_hijab_target = norm_lbl == "hijab" or "hijab" in norm_lbl
            if is_single_item and not (is_hijab_target and has_human):
                env_dilate = max(14, int(0.06 * min(Hc, Wc)))
            else:
                env_dilate = 2 if (is_eyewear or is_acc or is_hijab_target) else dilate_px

            if env_dilate > 0:
                max_dim = max(Hc, Wc)
                if max_dim > 320:
                    scale = 256.0 / max_dim
                    sw, sh = max(1, int(Wc * scale)), max(1, int(Hc * scale))
                    small_im = Image.fromarray((filled * 255).astype(np.uint8), mode="L").resize(
                        (sw, sh), Image.Resampling.NEAREST
                    )
                    sd = max(1, int(round(env_dilate * scale)))
                    small_dilated = small_im.filter(ImageFilter.MaxFilter(2 * sd + 1))
                    filled_im = small_dilated.resize((Wc, Hc), Image.Resampling.BILINEAR)
                else:
                    filled_im = Image.fromarray((filled * 255).astype(np.uint8), mode="L").filter(
                        ImageFilter.MaxFilter(2 * env_dilate + 1)
                    )
            else:
                filled_im = Image.fromarray((filled * 255).astype(np.uint8), mode="L")

            blur_r = 1.5 if (is_eyewear or is_footwear or is_acc) else 3.0
            filled_im = filled_im.filter(ImageFilter.GaussianBlur(radius=blur_r))
            soft_envelope = np.array(filled_im).astype(float) / 255.0
            
            # RULE: SegFormer envelope must ONLY exclude far-away background debris (where envelope <= 0.01).
            # It must NEVER multiply or truncate rembg's anti-aliased alpha boundary inside the garment!
            new_alpha = np.where(soft_envelope <= 0.01, np.uint8(0), new_alpha)

            # Footwear pavement smear cleanup: outside the two shoes (where mask_resized < 25), wipe any pavement/asphalt smear left by rembg.
            # Pavement smear is strictly at the BOTTOM under/around the sole contact plane, NEVER above the vamp or ankle where straps and laces live!
            if is_footwear:
                footwear_ys = np.where(mask_resized > 30)[0]
                if len(footwear_ys) > 0:
                    sole_y = int(footwear_ys.min() + 0.80 * (footwear_ys.max() - footwear_ys.min()))
                    is_sole_zone = np.arange(Hc)[:, None] >= sole_y
                    pavement_smear = is_sole_zone & (mask_resized < 25) & (soft_envelope < 0.25)
                    new_alpha = np.where(pavement_smear, np.uint8(0), new_alpha)
        except Exception as exc:  # noqa: BLE001
            logger.info(
                "apply_alpha_intersection: soft-mask intersection failed: %s",
                repr(exc)[:120],
            )

    if (norm_lbl == "hijab" or "hijab" in norm_lbl) and (new_alpha >= 32).any():
        try:
            underlay_cut = _extract_contrasting_hijab_underlay(
                new_alpha >= 32,
                arr,
                human_resized,
            )
            if underlay_cut.any():
                from scipy import ndimage as _ndi_u
                u_blur = Image.fromarray((underlay_cut * 255).astype(np.uint8), mode="L").filter(
                    ImageFilter.GaussianBlur(radius=1.0)
                )
                u_sub = 1.0 - np.clip(np.array(u_blur, dtype=float) / 255.0, 0.0, 1.0)
                new_alpha = (new_alpha.astype(float) * u_sub).round().astype(np.uint8)
                new_alpha = np.where(underlay_cut, np.uint8(0), new_alpha)
                if garment_core is not None and garment_core.shape == underlay_cut.shape:
                    garment_core = garment_core & (~_ndi_u.binary_dilation(underlay_cut, iterations=1))
        except Exception as _hijab_cut_exc:  # noqa: BLE001
            logger.debug("apply_alpha_intersection: hijab underlay strip skipped: %s", _hijab_cut_exc)

    # Enforce solid fabric interior: garments are opaque. White/light garments must never become
    # semi-transparent (X-ray-like) against the card background, and light fabric folds or sleeves
    # must never be bitten away by background matting salience dropouts!
    # To prevent staircases and sharp cliffs, we smoothly feather the interior core mask with Gaussian blur.
    if garment_core is not None and garment_core.any():
        from scipy import ndimage
        if is_single_item:
            filled_alpha = ndimage.binary_fill_holes(new_alpha > 20)
            effective_core = garment_core & filled_alpha

            # Check for upper dropout where rembg missed the top of the garment
            # (e.g. light Fair-Isle sweater yoke / white collar on beige bedding)
            seg_rows = np.where(garment_core)[0]
            alpha_rows = np.where(new_alpha > 20)[0]
            if len(seg_rows) > 0 and len(alpha_rows) > 0:
                seg_top = int(seg_rows.min())
                alpha_top = int(alpha_rows.min())
                g_h = max(1, int(seg_rows.max()) - seg_top)
                if alpha_top > seg_top + max(25, int(0.06 * g_h)):
                    # In tops, outerwear, and dresses, dark sleeves may register in rembg higher than a light
                    # chest/yoke band. Check where the central torso/chest actually starts in rembg so the entire
                    # light chest band is restored along with the collar/yoke:
                    dropout_end_y = alpha_top
                    if norm_cat in {"top", "outerwear", "dress"}:
                        seg_cols = np.where(garment_core)[1]
                        c_x = float(seg_cols.mean()) if len(seg_cols) > 0 else (Wc / 2.0)
                        g_w = max(1, int(seg_cols.max()) - int(seg_cols.min())) if len(seg_cols) > 0 else Wc
                        center_torso = np.abs(np.arange(Wc) - c_x) <= (0.20 * g_w)
                        torso_rembg_ys = np.where((new_alpha > 20) & center_torso[None, :])[0]
                        if len(torso_rembg_ys) > 0:
                            torso_alpha_top = int(torso_rembg_ys.min())
                            dropout_end_y = max(alpha_top, torso_alpha_top)

                    upper_dropout = garment_core & (np.arange(Hc)[:, None] < dropout_end_y)
                    effective_core = effective_core | upper_dropout
                    logger.info(
                        "apply_alpha_intersection: restored %d px of upper garment dropout (y=%d..%d)",
                        int(upper_dropout.sum()), seg_top, dropout_end_y,
                    )
        else:
            effective_core = garment_core

        if skin_excised is not None and skin_excised.any():
            effective_core = effective_core & (~skin_excised)

        core_u8 = (effective_core * 255).astype(np.uint8)
        if norm_cat in {"top", "outerwear", "dress"}:
            # Preserve crew-neck collar opening at top-center of tops if transparent in input
            non_zero_rows = np.where(mask_resized > 50)[0]
            non_zero_cols = np.where(mask_resized > 50)[1]
            if len(non_zero_rows) > 0 and len(non_zero_cols) > 0:
                t_y, b_y = int(non_zero_rows.min()), int(non_zero_rows.max())
                l_x, r_x = int(non_zero_cols.min()), int(non_zero_cols.max())
                g_h = max(1, b_y - t_y)
                g_w = max(1, r_x - l_x)
                c_x = (l_x + r_x) / 2.0

                # A true collar opening must be flanked by solid fabric on both shoulders.
                # If a row has no alpha on either side, it is an upper dropout, NOT a collar opening!
                row_has_both_sides = (
                    (new_alpha[:, :int(c_x)] > 20).any(axis=1) &
                    (new_alpha[:, int(c_x):] > 20).any(axis=1)
                )
                y_idx, x_idx = np.indices((Hc, Wc))
                is_collar_zone = (
                    (y_idx >= t_y) & (y_idx <= t_y + int(0.35 * g_h)) &
                    (np.abs(x_idx - c_x) <= 0.25 * g_w) &
                    row_has_both_sides[:, None]
                )
                core_u8 = np.where(is_collar_zone & (new_alpha == 0), np.uint8(0), core_u8)

        feather_im = Image.fromarray(core_u8, mode="L").filter(ImageFilter.GaussianBlur(radius=2.0))
        feather_factor = np.array(feather_im, dtype=float) / 255.0
        target_core_alpha = 250.0 if (norm_cat in {"bottom", "pants", "skirt", "fullbody", "suit"} or not is_multi_segment) else 235.0
        healed_alpha = np.maximum(new_alpha.astype(float), feather_factor * target_core_alpha)
        if skin_excised is not None and skin_excised.any():
            healed_alpha = np.where(skin_excised, new_alpha.astype(float), healed_alpha)
        new_alpha = np.clip(healed_alpha, 0, 255).astype(np.uint8)

    # Note: SegFormer's coarse mask must NEVER force transparent background pixels (alpha < 128)
    # to 255. Rembg provides studio-grade alpha boundaries; forcing opaque holes creates
    # jagged staircases, sawtooth edges, and opaque blocks between legs or in necklines.

    # Phantom guard: if subtraction wiped out solid alpha, recover from SegFormer mask or preserve rembg.
    # For small items (sunglasses, footwear, accessories), keep isolated cutouts even if pixel count is small.
    # NEVER revert to un-matted face/head or feet on asphalt when valid item pixels exist!
    solid_count = int((new_alpha >= 128).sum())
    if is_eyewear or is_acc or is_footwear:
        if solid_count < 20:
            if mask_resized is not None and int((mask_resized > 50).sum()) >= 10:
                logger.info("apply_alpha_intersection: small item recovering alpha from SegFormer mask")
                seg_alpha = mask_resized.copy()
                if has_human and 'human_resized' in locals() and human_resized is not None:
                    seg_alpha = np.where(human_resized > 120, np.uint8(0), seg_alpha)
                new_alpha = np.where(seg_alpha > 50, np.uint8(255), np.uint8(0))
                alpha_im = Image.fromarray(new_alpha, mode="L").filter(ImageFilter.GaussianBlur(radius=1.2))
                new_alpha = np.array(alpha_im)
            elif solid_count < 5:
                logger.info(
                    "apply_alpha_intersection: small item empty (count=%d) — returning None.",
                    solid_count,
                )
                return None
    else:
        if solid_count < 40:
            if mask_resized is not None and int((mask_resized > 50).sum()) >= 40:
                logger.info(
                    "apply_alpha_intersection: solid_count=%d < 40, recovering alpha from SegFormer mask (mask_pixels=%d)",
                    solid_count, int((mask_resized > 50).sum()),
                )
                seg_alpha = mask_resized.copy()
                if has_human and 'human_resized' in locals() and human_resized is not None:
                    seg_alpha = np.where(human_resized > 120, np.uint8(0), seg_alpha)
                new_alpha = np.where(seg_alpha > 50, np.uint8(255), np.uint8(0))
                alpha_im = Image.fromarray(new_alpha, mode="L").filter(ImageFilter.GaussianBlur(radius=1.2))
                new_alpha = np.array(alpha_im)
            elif float((new_alpha >= 128).mean()) < 0.003:
                logger.info(
                    "apply_alpha_intersection: intersection wiped out solid "
                    "alpha (count=%d) — returning None to preserve rembg-only output.",
                    solid_count,
                )
                return None

    arr[:, :, 3] = new_alpha
    # Purge concealed RGB data on fully transparent pixels so downstream steps cannot resurrect it.
    arr[new_alpha == 0, :3] = 0
    out = Image.fromarray(arr, mode="RGBA")
    try:
        from app.services.background_matting import drop_disconnected_islands, strip_hanger_hook
        out = drop_disconnected_islands(out, min_area_ratio=0.05)
        out = strip_hanger_hook(out)
    except Exception as _filter_exc:
        logger.debug("apply_alpha_intersection post-cleanup filter error: %s", _filter_exc)
    buf = io.BytesIO()
    out.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Per-category dilation budget table (GarmentVision spec).
# ---------------------------------------------------------------------------
# Keyed by normalized category string (lowercase, spaces removed).
# Provides safe 4-6% dilation margins so SegFormer envelopes encapsulate
# the garment without clipping rembg's smooth subpixel edges.
_DILATE_PCT_BY_CATEGORY: dict[str, float] = {
    "top": 0.04,
    "bottom": 0.04,
    "dress": 0.04,
    "fullbody": 0.04,
    "full body": 0.04,
    "accessory": 0.04,
    "accessories": 0.04,
    "sunglasses": 0.02,
    "glasses": 0.02,
    "eyewear": 0.02,
    "underwear": 0.04,
    "outerwear": 0.04,
    "footwear": 0.06,
    "shoes": 0.06,
    "sneakers": 0.06,
    "boots": 0.06,
    "headwear": 0.05,
    "hat": 0.05,
    "unknown": 0.04,
}
_DILATE_PCT_DEFAULT = 0.04


def _resolve_dilate_pct_for_category(category: str | None, label: str | None = None) -> float:
    """Look up the per-category dilation budget.

    Case-insensitive, whitespace-insensitive. Falls back to
    ``_DILATE_PCT_DEFAULT`` (4.0 %) when the category is missing or not in table.
    """
    for candidate in (label, category):
        if not candidate:
            continue
        key = str(candidate).strip().lower()
        if not key:
            continue
        if key in _DILATE_PCT_BY_CATEGORY:
            return _DILATE_PCT_BY_CATEGORY[key]
        key_collapsed = key.replace(" ", "")
        if key_collapsed in _DILATE_PCT_BY_CATEGORY:
            return _DILATE_PCT_BY_CATEGORY[key_collapsed]
        if any(w in key for w in ("sunglass", "glasses", "eyewear", "משקפ")):
            return 0.015
    return _DILATE_PCT_DEFAULT
