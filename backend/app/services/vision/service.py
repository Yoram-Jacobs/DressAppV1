from __future__ import annotations
from .llm import (
    EYES_JSON_SCHEMA,
    MASS_CATALOG_JSON_SCHEMA,
    _GARMENT_OBJECT_SCHEMA,
    _call_gemma_space,
    _build_system_prompt,
    _language_directive,
    _user_prompt,
    _extract_json,
    DETECT_SYSTEM_PROMPT,
    _scan_complete_json_objects,
    _build_batch_prompts,
    _build_mass_catalog_prompts,
    GROUP_ANALYZE_SYSTEM_PROMPT,
    _LANG_NAMES,
    call_gemma_space_stream_attributes,
)
from .image import (
    _shrink_for_vision,
    _crop_to_bbox,
    _PHANTOM_DROP_PCT,
    _solid_alpha_coverage,
    _fit_crop_to_card,
    ensure_transparent_vertical_card,
    _apply_fast_matte,
    _create_batch_collage,
)
from .geometry import (
    _nms_detections,
    _is_unidentifiable,
    is_cluster_or_rack_analysis,
    _looks_already_cropped,
    _iou_norm,
    _containment,
    _detect_human_presence,
)
from .validation import (
    _coerce_single_garment,
    _coerce_enums,
    _enforce_segformer_category,
    harmonize_traditional_islamic_outfit,
    _is_islamic_attire_item,
    resolve_garment_gender,
    is_distinctly_feminine_garment,
    is_distinctly_masculine_garment,
)

import asyncio
import base64
import logging
logger = logging.getLogger(__name__)
import time
from typing import Any, AsyncIterator
from app.config import settings
from app.services import provider_activity
from app.services.gemini_client import GeminiClient

"""The Eyes — multimodal garment analyzer.

Production architecture (Phase O.3+)
------------------------------------
* Primary analyser: self-hosted **Gemma 4 E2B** GGUF served by the
  ``dressapp-eyes`` container (llama.cpp/llama-server). The backend
  reaches it via ``EYES_GEMMA_SPACE_URL`` — on Hetzner production
  this is ``http://eyes:7860`` (internal Docker network).
* Bounding-box detector for the multi-item pipeline:
  **SegFormer-b3** (sayeed99/segformer_b3_clothes) running LOCALLY
  in-process via ``app.services.clothing_parser``. No external call.
* Safety fallback when the Gemma container is unreachable:
  **Gemini 2.5 Flash** via Emergent / direct Google chat key. Tagged
  in the response with ``provider_fallback`` so the UI can surface
  the degraded state.
* Enum sanitiser, NMS, "already cropped" short-circuit, multi-item
  orchestration are all provider-agnostic and wrap either path.

Deprecated paths (removed in May 2026)
--------------------------------------
* Qwen-VL-Plus Eyes via HuggingFace Inference Providers
  (``_hf_chat_json`` + ``_hf_client`` + ``QWEN_EYES_MODEL`` setting).
  Never enabled in production; deleted along with the rest of the
  DashScope / Qwen integration. The DB-backed override layer
  (``eyes_override``) already rejects ``"qwen"`` at ``_VALID_PROVIDERS``
  so any stale persisted override falls through to env-default.
* DashScope Qwen-VL stylist brain (``QwenStylistBrain`` +
  ``qwen_client``). Removed alongside the Eyes path — see
  ``docs/WASTED_WORK_REPORT.md §2.2``.
"""

def _map_detection_category(raw_cat: str | None) -> str:
    """Map internal/SegFormer detection category to a canonical DressApp category."""
    c = (raw_cat or "top").strip().lower()
    if c in ("headwear", "bag", "accessory", "accessories"):
        return "Accessories"
    if c in ("footwear", "shoes"):
        return "Footwear"
    if c == "outerwear":
        return "Outerwear"
    if c == "bottom":
        return "Bottom"
    if c in (
        "dress", "full body", "fullbody", "full_body",
        "abaya", "kaftan", "caftan", "jalabiya", "galabiya",
        "djellaba", "jumpsuit", "romper", "one-piece", "one_piece",
    ):
        return "Full Body"
    return "Top"


def _prepare_vlm_crop_and_color_stats(
    crop_bytes: bytes,
    det: dict[str, Any] | None = None,
) -> bytes:
    """Return a VLM-clean JPEG crop with adjacent-garment bleed removed and
    populate ``det['_vlm_bytes']``, ``det['_interior_color_stats']``, and
    ``det['_dominant_color_hint']`` from interior garment pixels.

    Why this matters:
    - ``_crop_to_bbox`` adds 4% top padding on ``bottom`` crops, which pulls
      ~8-10% of an upper garment's hem (e.g. a bright mustard-yellow kurta hem)
      into the top rows of the unmatted rectangular crop sent to ``_vlm_worker``.
    - Additionally, wavy scalloped hems can dip into the top rows of a skirt crop.
    - Masking out ``_other_mask_bbox`` and top-edge chromatic bleed before VLM
      encoding, plus computing ground-truth interior pixel color statistics,
      prevents a small bright border strip from hijacking the VLM's color/title/caption.
    """
    if det is not None and det.get("_vlm_bytes") is not None and det.get("_interior_color_stats") is not None:
        return det["_vlm_bytes"]

    try:
        import io as _io
        import numpy as _np
        from PIL import Image as _PILImage
        from scipy.ndimage import binary_dilation as _bd, binary_erosion as _be

        pil_img = _PILImage.open(_io.BytesIO(crop_bytes)).convert("RGB")
        rgb = _np.asarray(pil_img, dtype=_np.uint8).copy()
        hc, wc = rgb.shape[:2]
        if hc < 16 or wc < 16:
            return crop_bytes

        mask_bbox = det.get("_mask_bbox") if isinstance(det, dict) else None
        other_bbox = det.get("_other_mask_bbox") if isinstance(det, dict) else None
        cat_low = ((det.get("kind") or det.get("category") or det.get("label") or "") if isinstance(det, dict) else "").lower()
        is_bottom_crop = cat_low in ("bottom", "skirt", "pants", "jeans", "shorts") or "skirt" in cat_low or "pant" in cat_low
        modified = False

        # 1) Mask out pixels belonging to OTHER detected garments (e.g. upper Kurta/Top inside Skirt bbox pad)
        if other_bbox is not None and other_bbox.shape[:2] == (hc, wc):
            other_bin = _bd(other_bbox > 40, iterations=3)
            if mask_bbox is not None and mask_bbox.shape[:2] == (hc, wc):
                own_core = _be(mask_bbox > 127, iterations=2)
                bleed_mask = other_bin & (~own_core)
            else:
                bleed_mask = other_bin
            if bool(bleed_mask.any()):
                rgb[bleed_mask] = _np.array([240, 240, 240], dtype=_np.uint8)
                modified = True

        # 2) Compute core interior garment color profile (rows 25%..82%, cols 18%..82%)
        cy1, cy2 = max(1, int(hc * 0.25)), max(2, int(hc * 0.82))
        cx1, cx2 = max(1, int(wc * 0.18)), max(2, int(wc * 0.82))
        core_rgb = rgb[cy1:cy2, cx1:cx2].astype(_np.float32)
        if mask_bbox is not None and mask_bbox.shape[:2] == (hc, wc):
            core_m = mask_bbox[cy1:cy2, cx1:cx2] > 127
            core_pts = core_rgb[core_m] if int(core_m.sum()) >= 40 else core_rgb.reshape(-1, 3)
        else:
            core_pts = core_rgb.reshape(-1, 3)

        if len(core_pts) >= 20:
            b_med = _np.median(core_pts, axis=0)
            b_r, b_g, b_b = float(b_med[0]), float(b_med[1]), float(b_med[2])
            b_rb = b_r - b_b  # R - B chroma indicator (high for yellow/orange/gold, low for white/ivory)
            b_chroma = float(max(b_r, b_g, b_b) - min(b_r, b_g, b_b))

            # 3) Non-destructively recolor top-edge upper-garment chromatic bleed in the VLM RGB copy ONLY
            #    (NEVER mutate mask_bbox so rembg/SegFormer alpha matting silhouettes remain 100% untouched!)
            if is_bottom_crop and b_chroma <= 35.0 and b_rb <= 32.0:
                top_band_h = max(4, int(hc * 0.16))
                top_rgb = rgb[:top_band_h, :].astype(_np.float32)
                px_rb = top_rgb[:, :, 0] - top_rgb[:, :, 2]
                top_bleed = px_rb >= max(36.0, b_rb + 12.0)
                if bool(top_bleed.any()):
                    top_bleed_dil = _bd(top_bleed, structure=_np.ones((5, 5), dtype=bool))
                    ref_y1, ref_y2 = top_band_h, min(hc, int(0.35 * hc))
                    for x in range(wc):
                        bx = _np.where(top_bleed_dil[:, x])[0]
                        if len(bx) > 0:
                            ref_col = rgb[ref_y1:ref_y2, x, :3].astype(_np.float32)
                            ref_ok = (ref_col[:, 0] - ref_col[:, 2]) <= (b_rb + 10.0)
                            if mask_bbox is not None and mask_bbox.shape[:2] == (hc, wc):
                                ref_ok = ref_ok & (mask_bbox[ref_y1:ref_y2, x] > 127)
                            ok_idx = _np.where(ref_ok)[0]
                            if len(ok_idx) >= 3:
                                rep_rgb = _np.median(rgb[ref_y1 + ok_idx[:8], x, :3], axis=0).astype(_np.uint8)
                            else:
                                rep_rgb = _np.array([int(round(b_r)), int(round(b_g)), int(round(b_b))], dtype=_np.uint8)
                            rgb[bx, x, :3] = rep_rgb
                    modified = True

            # Re-evaluate interior garment color percentages after top-edge bleed removal
            r_ch = core_pts[:, 0]
            g_ch = core_pts[:, 1]
            b_ch = core_pts[:, 2]
            c_max = _np.maximum(_np.maximum(r_ch, g_ch), b_ch)
            c_min = _np.minimum(_np.minimum(r_ch, g_ch), b_ch)
            chroma = c_max - c_min
            luma = 0.299 * r_ch + 0.587 * g_ch + 0.114 * b_ch

            # Ivory / White / Off-White: high brightness, low chroma (not strongly yellow/saturated)
            is_ivory_white = (luma >= 165.0) & (chroma <= 42.0) & ((r_ch - b_ch) <= 36.0)
            # Yellow / Mustard / Gold: warm R & G high, B significantly lower
            is_yellow = (r_ch >= 140.0) & (g_ch >= 110.0) & ((r_ch - b_ch) > 42.0) & (chroma > 38.0)

            ivory_white_pct = float(is_ivory_white.mean() * 100.0)
            yellow_pct = float(is_yellow.mean() * 100.0)
            warm_bias = float(_np.median(r_ch - b_ch))

            if isinstance(det, dict):
                det["_interior_color_stats"] = {
                    "ivory_white_pct": round(ivory_white_pct, 1),
                    "yellow_pct": round(yellow_pct, 1),
                    "warm_bias": round(warm_bias, 1),
                    "med_rgb": [int(round(x)) for x in b_med],
                }
                if ivory_white_pct >= 68.0 and yellow_pct <= 8.0:
                    dom_name = "Ivory" if warm_bias >= 6.0 else "White"
                    det["_dominant_color_hint"] = (
                        f"GROUND-TRUTH PIXEL COLOR: Over {int(round(ivory_white_pct))}% of this garment's fabric is "
                        f"{dom_name} (off-white/ivory/white), with <{max(1, int(round(yellow_pct)))}% yellow. "
                        f"Set primary color to '{dom_name}' (>=90%), include '{dom_name}' in name/title/caption, "
                        f"and NEVER describe this garment as Yellow."
                    )

        if modified:
            buf = _io.BytesIO()
            _PILImage.fromarray(rgb, mode="RGB").save(buf, format="JPEG", quality=92)
            vlm_bytes = buf.getvalue()
        else:
            vlm_bytes = crop_bytes

        if isinstance(det, dict):
            det["_vlm_bytes"] = vlm_bytes
        return vlm_bytes
    except Exception as _exc:  # noqa: BLE001
        return crop_bytes


def _enforce_pixel_grounded_colors(
    analysis: dict[str, Any] | None,
    det: dict[str, Any] | None = None,
    crop_bytes: bytes | None = None,
) -> None:
    """Ensure VLM color breakdown, title, name, and caption cannot hallucinate
    Yellow/Mustard from a top-edge hem bleed when the garment's interior pixels
    are predominantly (>65%) Ivory/White and <8% Yellow.
    """
    if not isinstance(analysis, dict):
        return
    if det is None:
        det = {}
    if det.get("_interior_color_stats") is None and crop_bytes:
        _prepare_vlm_crop_and_color_stats(crop_bytes, det)

    stats = det.get("_interior_color_stats")
    if not isinstance(stats, dict):
        return

    ivory_white_pct = float(stats.get("ivory_white_pct", 0.0))
    yellow_pct = float(stats.get("yellow_pct", 100.0))
    warm_bias = float(stats.get("warm_bias", 10.0))

    if ivory_white_pct >= 65.0 and yellow_pct <= 8.0:
        import re as _re
        dom_color = "Ivory" if warm_bias >= 5.0 else "White"
        colors = analysis.get("colors")
        has_false_yellow = False
        if isinstance(colors, list):
            for c in colors:
                if isinstance(c, dict):
                    cname = str(c.get("name") or "").lower()
                    cpct = float(c.get("pct") or 0)
                    if any(w in cname for w in ("yellow", "mustard", "gold", "lemon", "ochre", "amber")) and cpct >= 15:
                        has_false_yellow = True
                        break
                elif isinstance(c, str) and any(w in c.lower() for w in ("yellow", "mustard", "gold")):
                    has_false_yellow = True
                    break

        for fld in ("name", "title", "caption", "color", "primary_color"):
            val = str(analysis.get(fld) or "")
            if _re.search(r"\b(mustard\s+yellow|bright\s+yellow|light\s+yellow|pale\s+yellow|golden\s+yellow|yellow|mustard)\b", val, flags=_re.I):
                has_false_yellow = True
                break

        if has_false_yellow:
            analysis["colors"] = [{"name": dom_color, "pct": 100}]
            if "color" in analysis:
                analysis["color"] = dom_color
            if "primary_color" in analysis:
                analysis["primary_color"] = dom_color

            def _replace_yellow_token(text: str) -> str:
                def _sub_fn(m: "_re.Match[str]") -> str:
                    word = m.group(0)
                    if word.isupper():
                        return dom_color.upper()
                    if word[0].isupper():
                        return dom_color
                    return dom_color.lower()

                out = _re.sub(
                    r"\b(mustard\s+yellow|bright\s+yellow|light\s+yellow|pale\s+yellow|golden\s+yellow|yellow|mustard)\b",
                    _sub_fn,
                    text,
                    flags=_re.I,
                )
                # Also clean up "with white waistband" when the skirt itself is ivory/white
                out = _re.sub(
                    r"\bwith\s+(a\s+)?white\s+waistband\b",
                    "with a fitted waistband",
                    out,
                    flags=_re.I,
                )
                return out

            for text_fld in ("name", "title", "caption"):
                val = analysis.get(text_fld)
                if isinstance(val, str) and val:
                    analysis[text_fld] = _replace_yellow_token(val)


def _align_analyses_to_crops(
    slot_crop_list: list[tuple[int, tuple[int, dict[str, Any], bytes, str]]],
    parsed_items: list[dict[str, Any]],
) -> list[tuple[int, tuple[int, dict[str, Any], bytes, str], dict[str, Any] | None]]:
    """Align LLM-generated parsed_items to crops via semantic affinity bipartite matching.
    
    Prevents category swapping (e.g. Shoes receiving Belt metadata or vice versa)
    when the model outputs items in a different order than SegFormer detected them.
    """
    import numpy as np
    n_crops = len(slot_crop_list)
    n_items = len(parsed_items)
    if n_crops == 0:
        return []
    if n_items == 0:
        return [(slot_idx, crop_info, None) for slot_idx, crop_info in slot_crop_list]
    
    # Pre-extract normalized info for crops
    crop_data = []
    for sub_i, (slot_idx, (image_idx, det, c_bytes, c_mime)) in enumerate(slot_crop_list):
        cat = (det.get("category") or det.get("kind") or "").lower().strip()
        lbl = (det.get("label") or "").lower().strip()
        crop_data.append({
            "sub_i": sub_i,
            "slot_idx": slot_idx,
            "crop_info": (image_idx, det, c_bytes, c_mime),
            "category": cat,
            "label": lbl,
            "bbox": det.get("bbox") or [0, 0, 1000, 1000],
        })
    
    # Pre-extract normalized info for parsed items
    item_data = []
    for item_idx, item in enumerate(parsed_items):
        if not isinstance(item, dict):
            continue
        cat = (item.get("category") or "").lower().strip()
        sub = (item.get("sub_category") or "").lower().strip()
        itype = (item.get("item_type") or "").lower().strip()
        title = (item.get("title") or item.get("name") or "").lower().strip()
        caption = (item.get("caption") or "").lower().strip()
        all_text = f"{cat} {sub} {itype} {title} {caption}"
        slot_idx_hint = item.get("slot_index")
        if slot_idx_hint is None:
            slot_idx_hint = item.get("index") or item.get("item_index")
        item_data.append({
            "orig_idx": item_idx,
            "item": item,
            "category": cat,
            "sub_category": sub,
            "item_type": itype,
            "all_text": all_text,
            "slot_hint": slot_idx_hint,
        })
    
    if not item_data:
        return [(slot_idx, crop_info, None) for slot_idx, crop_info in slot_crop_list]

    scores = np.zeros((n_crops, len(item_data)), dtype=float)
    
    def _is_footwear(cat: str, lbl: str, all_text: str) -> bool:
        return (
            cat in ("footwear", "shoes", "shoe", "הנעלה", "נעליים") or
            "shoe" in lbl or "boot" in lbl or "sneaker" in lbl or "sandal" in lbl or "נעלי" in lbl or
            any(w in all_text for w in (
                "shoe", "sneaker", "boot", "sandal", "loafer", "heel", "oxford", "clog", "slide", "footwear",
                "נעלי", "נעליים", "מגפ", "מגפיים", "סנדל", "סנדלים", "סניקרס", "עקב", "לופר", "מוקסין", "כפכף", "כפכפים"
            ))
        )
    
    def _is_belt(cat: str, lbl: str, all_text: str) -> bool:
        return "belt" in lbl or "חגור" in lbl or any(w in all_text for w in ("belt", "חגור", "חגורה"))
    
    def _is_bag(cat: str, lbl: str, all_text: str) -> bool:
        return "bag" in lbl or "תיק" in lbl or any(w in all_text for w in (
            "bag", "tote", "purse", "backpack", "clutch", "handbag", "crossbody",
            "תיק", "תרמיל", "ארנק", "קלאץ"
        ))
    
    def _is_glasses(cat: str, lbl: str, all_text: str) -> bool:
        return "sunglass" in lbl or "glass" in lbl or "משקפ" in lbl or any(w in all_text for w in (
            "sunglass", "glasses", "shades", "eyewear", "משקפ", "משקפיים", "משקפי שמש"
        ))
    
    def _is_accessory(cat: str, lbl: str, all_text: str) -> bool:
        return cat in ("accessory", "accessories", "אקססוריז", "אביזרים") or _is_belt(cat, lbl, all_text) or _is_bag(cat, lbl, all_text) or _is_glasses(cat, lbl, all_text)
    
    def _is_top(cat: str, lbl: str, all_text: str) -> bool:
        return (
            cat in ("top", "outerwear", "חלק עליון", "עליוניות", "הלבשה עליונה") or
            any(w in lbl for w in ("upper", "top", "shirt", "jacket", "coat", "sweater", "blouse", "hoodie", "cardigan", "חולצ", "סוודר", "מעיל", "ז'קט", "בלוז")) or
            any(w in all_text for w in (
                "shirt", "t-shirt", "top", "jacket", "coat", "sweater", "cardigan", "blouse", "hoodie", "polo", "tank",
                "חולצה", "חולצת", "טישירט", "סוודר", "סריג", "ז'קט", "מעיל", "בלוזה", "גופיה", "גופייה", "קפוצ'ון", "קרדיגן", "פולו"
            ))
        )
    
    def _is_bottom(cat: str, lbl: str, all_text: str) -> bool:
        return (
            cat in ("bottom", "pants", "skirt", "חלק תחתון", "מכנסיים", "חצאית") or
            any(w in lbl for w in ("pant", "skirt", "trouser", "jean", "short", "bottom", "מכנס", "חצאית", "גינס", "טייץ")) or
            any(w in all_text for w in (
                "pant", "pants", "chinos", "trousers", "jeans", "shorts", "skirt", "leggings", "bottom", "culottes",
                "מכנסי", "מכנסיים", "מכנס", "חצאית", "ג'ינס", "גינס", "טייץ", "שורט", "ברמודה", "דגמ\"ח", "דגמח", "צ'ינו", "פליסה"
            ))
        )
    
    def _is_headwear(cat: str, lbl: str, all_text: str) -> bool:
        import re as _re
        return (
            cat in ("headwear", "hat", "כובעים", "כובע") or
            lbl in ("hat", "cap", "caps", "beanie", "headwear") or
            "hat" in lbl or "כובע" in lbl or
            bool(_re.search(r"\b(hats?|caps?|beanies?|berets?|fedora)\b", f"{lbl} {all_text}")) or
            any(w in all_text for w in ("כובע", "ברט", "קסקט"))
        )

    for i, c in enumerate(crop_data):
        c_cat, c_lbl = c["category"], c["label"]
        c_is_fw = _is_footwear(c_cat, c_lbl, "")
        c_is_belt = _is_belt(c_cat, c_lbl, "")
        c_is_bag = _is_bag(c_cat, c_lbl, "")
        c_is_glasses = _is_glasses(c_cat, c_lbl, "")
        c_is_acc = _is_accessory(c_cat, c_lbl, "")
        c_is_top = _is_top(c_cat, c_lbl, "")
        c_is_bot = _is_bottom(c_cat, c_lbl, "")
        c_is_head = _is_headwear(c_cat, c_lbl, "")
        
        for j, it in enumerate(item_data):
            i_text = it["all_text"]
            i_cat = it["category"]
            i_is_fw = _is_footwear(i_cat, "", i_text)
            i_is_belt = _is_belt(i_cat, "", i_text)
            i_is_bag = _is_bag(i_cat, "", i_text)
            i_is_glasses = _is_glasses(i_cat, "", i_text)
            i_is_acc = _is_accessory(i_cat, "", i_text)
            i_is_top = _is_top(i_cat, "", i_text)
            i_is_bot = _is_bottom(i_cat, "", i_text)
            i_is_head = _is_headwear(i_cat, "", i_text)
            
            score = 0.0
            # Strong specific accessory separation
            if c_is_belt and i_is_belt:
                score += 150.0
            elif c_is_belt and not i_is_belt:
                score -= 150.0
            elif not c_is_belt and i_is_belt:
                score -= 150.0

            if c_is_fw and i_is_fw:
                score += 150.0
            elif c_is_fw and not i_is_fw:
                score -= 150.0
            elif not c_is_fw and i_is_fw:
                score -= 150.0

            if c_is_bag and i_is_bag:
                score += 150.0
            elif c_is_bag and not i_is_bag:
                score -= 150.0

            if c_is_glasses and i_is_glasses:
                score += 150.0
            elif c_is_glasses and not i_is_glasses:
                score -= 150.0

            if c_is_top and i_is_top:
                score += 120.0
            elif c_is_top and (i_is_bot or i_is_fw):
                score -= 120.0

            if c_is_bot and i_is_bot:
                score += 120.0
            elif c_is_bot and (i_is_top or i_is_fw):
                score -= 120.0

            if c_is_head and i_is_head:
                score += 120.0

            # General category match
            if c_cat and i_cat and (c_cat in i_cat or i_cat in c_cat):
                score += 40.0

            # Model slot hint
            if it["slot_hint"] is not None:
                try:
                    if int(it["slot_hint"]) == i:
                        score += 35.0
                except (ValueError, TypeError):
                    pass

            # Same order tie-breaker
            if i == j:
                score += 10.0

            scores[i, j] = score

    matched_assignment: dict[int, int] = {}
    try:
        from scipy.optimize import linear_sum_assignment
        row_ind, col_ind = linear_sum_assignment(-scores)
        for r, c in zip(row_ind, col_ind):
            if scores[r, c] >= 0:
                matched_assignment[r] = c
    except Exception as assign_err:
        logger.warning("_align_analyses_to_crops linear_sum_assignment failed: %s", assign_err)
        used_cols = set()
        for r in range(n_crops):
            best_c = None
            best_val = -float("inf")
            for c in range(len(item_data)):
                if c not in used_cols and scores[r, c] > best_val:
                    best_val = scores[r, c]
                    best_c = c
            if best_c is not None and best_val >= 0:
                matched_assignment[r] = best_c
                used_cols.add(best_c)

    out = []
    for i, c in enumerate(crop_data):
        item_raw = None
        if i in matched_assignment:
            col = matched_assignment[i]
            item_raw = item_data[col]["item"]
            logger.info(
                "_align_analyses_to_crops: Crop %d (slot %d, label='%s', cat='%s') matched item %d ('%s', cat='%s', score=%.1f)",
                i, c["slot_idx"], c["label"], c["category"], col,
                item_raw.get("title") or item_raw.get("name"), item_raw.get("category"), scores[i, col]
            )
        else:
            logger.warning(
                "_align_analyses_to_crops: Crop %d (slot %d, label='%s', cat='%s') had no positive semantic match",
                i, c["slot_idx"], c["label"], c["category"]
            )
        out.append((c["slot_idx"], c["crop_info"], item_raw))
    return out


def _match_batch_entry_to_slot(
    entry: dict[str, Any],
    kind_hints: list[str | None] | None,
    available_slots: set[int],
    default_idx: int,
) -> int:
    """Map a parsed batch entry to its best-matching crop slot using slot hints & semantic affinity."""
    if not available_slots:
        return default_idx

    slot_hint = entry.get("slot_index")
    if slot_hint is None:
        slot_hint = entry.get("index")

    # If slot_hint is valid int and directly in available_slots
    if isinstance(slot_hint, int) and slot_hint in available_slots:
        hint = (kind_hints[slot_hint] if (kind_hints and slot_hint < len(kind_hints) and kind_hints[slot_hint]) else "").lower()
        sub = (entry.get("sub_category") or entry.get("item_type") or entry.get("name") or "").lower()
        cat = (entry.get("category") or "").lower()
        nm = (entry.get("name") or entry.get("title") or "").lower()
        all_text = f"{cat} {sub} {nm}"

        is_fw = any(w in all_text for w in (
            "shoe", "boot", "sneaker", "footwear", "sandal", "heel", "loafer", "clog", "slide",
            "נעלי", "נעליים", "מגפ", "סנדל", "סניקרס", "עקב", "לופר", "מוקסין", "כפכף"
        ))
        is_belt = "belt" in all_text or "חגור" in all_text
        is_sunglasses = any(w in all_text for w in (
            "sunglass", "glasses", "shades", "eyewear", "משקפ", "משקפיים", "משקפי שמש"
        ))
        is_bag = any(w in all_text for w in (
            "bag", "tote", "purse", "backpack", "clutch", "handbag", "תיק", "תרמיל", "ארנק", "קלאץ"
        ))

        conflict = False
        if is_fw and any(w in hint for w in ("belt", "bag", "top", "upper", "bottom", "pants", "skirt", "חגור", "תיק", "חולצ", "מכנס", "חצאית")):
            conflict = True
        elif is_belt and any(w in hint for w in ("shoe", "footwear", "top", "upper", "bottom", "pants", "skirt", "נעלי", "חולצ", "מכנס", "חצאית")):
            conflict = True
        elif is_sunglasses and any(w in hint for w in ("shoe", "footwear", "top", "upper", "bottom", "pants", "skirt", "נעלי", "חולצ", "מכנס", "חצאית")):
            conflict = True
        elif is_bag and any(w in hint for w in ("shoe", "footwear", "top", "upper", "bottom", "pants", "skirt", "נעלי", "חולצ", "מכנס", "חצאית")):
            conflict = True

        if not conflict:
            return slot_hint

    # Otherwise, score all available slots
    sub = (entry.get("sub_category") or entry.get("item_type") or entry.get("name") or "").lower()
    cat = (entry.get("category") or "").lower()
    nm = (entry.get("name") or entry.get("title") or "").lower()
    all_text = f"{cat} {sub} {nm}"

    best_slot = min(available_slots)
    best_score = -999.0

    for s in sorted(available_slots):
        score = 0.0
        hint = (kind_hints[s] if (kind_hints and s < len(kind_hints) and kind_hints[s]) else "").lower()

        # Category/hint alignment
        if any(w in all_text for w in ("shoe", "boot", "sneaker", "footwear", "sandal", "heel", "loafer", "נעלי", "מגפ", "סנדל", "סניקרס", "עקב", "מוקסין")) and any(w in hint for w in ("shoe", "boot", "footwear", "sneaker", "נעלי")):
            score += 120.0
        elif ("belt" in all_text or "חגור" in all_text) and ("belt" in hint or "acc" in hint or "חגור" in hint):
            score += 120.0
        elif any(w in all_text for w in ("sunglass", "glasses", "shades", "משקפ")) and ("sunglass" in hint or "acc" in hint or "משקפ" in hint):
            score += 120.0
        elif any(w in all_text for w in ("bag", "tote", "purse", "backpack", "handbag", "תיק", "תרמיל")) and ("bag" in hint or "acc" in hint or "תיק" in hint):
            score += 120.0
        elif any(w in all_text for w in ("top", "shirt", "blouse", "sweater", "jacket", "coat", "hoodie", "cardigan", "חולצ", "סוודר", "ז'קט", "מעיל", "בלוז", "גופיי")) and any(w in hint for w in ("top", "upper", "חולצ")):
            score += 100.0
        elif any(w in all_text for w in ("bottom", "pants", "skirt", "jeans", "shorts", "trousers", "מכנס", "חצאית", "גינס", "דגמח", "טייץ", "פליסה")) and any(w in hint for w in ("bottom", "pants", "skirt", "מכנס", "חצאית")):
            score += 100.0

        if isinstance(slot_hint, int) and s == slot_hint:
            score += 30.0

        if s == default_idx:
            score += 5.0

        if score > best_score:
            best_score = score
            best_slot = s

    return best_slot


def _consolidate_hijab_detections(detections: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Collapse a split scarf/wrap/cape detection into an adjoining headwear/hijab detection."""
    if len(detections) < 2:
        return detections
    headwear_items = [
        d for d in detections
        if (str(d.get("kind") or d.get("category") or "").strip().lower() == "headwear")
        and isinstance(d.get("bbox"), list) and len(d["bbox"]) == 4
    ]
    if not headwear_items:
        return detections
    drop_ids: set[int] = set()
    for d in detections:
        lbl = str(d.get("label") or "").lower()
        cat = str(d.get("kind") or d.get("category") or "").lower()
        if cat == "headwear" or not any(w in lbl for w in ("scarf", "shawl", "wrap", "hijab", "cape")):
            continue
        bb = d.get("bbox")
        if not isinstance(bb, list) or len(bb) != 4:
            continue
        sy1, sx1, sy2, sx2 = bb
        if sy2 > 680:
            continue
        for hw in headwear_items:
            hy1, hx1, hy2, hx2 = hw["bbox"]
            v_gap = max(0, max(sy1 - hy2, hy1 - sy2))
            h_gap = max(0, max(sx1 - hx2, hx1 - sx2))
            if v_gap <= 60 and h_gap <= 60 and (hy2 - hy1 >= 140 or sy1 <= hy2 + 40):
                hw["bbox"] = [min(hy1, sy1), min(hx1, sx1), max(hy2, sy2), max(hx2, sx2)]
                if hw.get("mask") is not None and d.get("mask") is not None:
                    import numpy as np
                    hw["mask"] = np.maximum(hw["mask"], d["mask"])
                drop_ids.add(id(d))
                break
    return [d for d in detections if id(d) not in drop_ids]


def _has_draped_headwear_dress_outfit(detections: list[dict[str, Any]] | None) -> bool:
    """Return True when detections show a draped head covering extending onto the chest alongside a full-length dress."""
    if not detections or len(detections) < 2:
        return False
    has_draped_hw = False
    has_full_dress = False
    dress_ymins: list[int] = []
    for d in detections:
        if not isinstance(d, dict):
            continue
        bb = d.get("bbox")
        if not isinstance(bb, list) or len(bb) != 4:
            continue
        k = str(d.get("kind") or d.get("category") or "").strip().lower()
        lbl = str(d.get("label") or "").strip().lower()
        if k == "dress" or lbl == "dress":
            if (bb[2] - bb[0]) >= 450:
                has_full_dress = True
                dress_ymins.append(int(bb[0]))
    if not has_full_dress:
        return False
    min_dress_y = min(dress_ymins) if dress_ymins else 200
    for d in detections:
        if not isinstance(d, dict):
            continue
        bb = d.get("bbox")
        if not isinstance(bb, list) or len(bb) != 4:
            continue
        k = str(d.get("kind") or d.get("category") or "").strip().lower()
        lbl = str(d.get("label") or "").strip().lower()
        if k == "headwear" or any(w in lbl for w in ("hat", "headwear", "head covering", "hijab")):
            if (bb[2] - bb[0]) >= 160 and bb[2] >= min_dress_y - 30:
                has_draped_hw = True
                break
    return has_draped_hw


class GarmentVisionService:
    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        provider: str | None = None,
        user_gender: str | None = None,
        crop_model: str | None = None,
        detect_model: str | None = None,
    ) -> None:
        self.user_gender = resolve_garment_gender(user_gender)
        # We tolerate a missing EMERGENT_LLM_KEY if HF is configured for
        # both analysis AND detection. In practice we keep Gemini Flash
        # for detection, so both keys are typically required.
        # If provider is not explicitly passed, provider=None enables dynamic
        # DB-backed runtime resolution via eyes_override.get_active_provider().
        self.provider = provider
        if self.provider == "gemini":
            self.model = model if (model and model.lower().startswith("gemini")) else (settings.GARMENT_VISION_MODEL or "gemini-3.5-flash-lite")
        elif self.provider:
            self.model = model or settings.GARMENT_VISION_MODEL or "Eyes v1"
        else:
            self.model = model or settings.GARMENT_VISION_MODEL or "gemini-3.5-flash-lite"
        # Detection stays on Gemini Flash until we upgrade to a fine-tuned vision model.
        self.detect_provider = settings.GARMENT_VISION_DETECT_PROVIDER
        self.detect_model = (
            detect_model
            or (settings.GARMENT_VISION_DETECT_MODEL or "gemini-3.5-flash-lite")
        )
        # Per-crop analyser (multi-item pipeline).
        self.crop_model = (
            crop_model
            or (model if (model and model.lower().startswith("gemini")) else None)
            or (settings.GARMENT_VISION_CROP_MODEL or "gemini-3.5-flash-lite")
        )
        self.max_items = settings.GARMENT_VISION_MAX_ITEMS
        # Gemini chat key — explicit parameter, else direct GEMINI_API_KEY from .env.
        self.api_key = api_key or settings.gemini_chat_key
        # Native google-genai client (single SDK touchpoint). Lazily
        # created on first use so a missing key only blows up on the
        # gemini-needing branch — Gemma-only deployments stay green.
        self._gemini: GeminiClient | None = None
        # Fail fast when the service cannot actually run anything.
        if self.provider == "gemini" and not self.api_key:
            raise RuntimeError(
                "GARMENT_VISION_PROVIDER=gemini but GEMINI_API_KEY is not set."
            )
        if self.provider == "hf" and not settings.GARMENT_VISION_ENDPOINT_KEY:
            raise RuntimeError(
                "GARMENT_VISION_PROVIDER=hf but "
                "GARMENT_VISION_ENDPOINT_KEY is unset. "
                "(Note: ``HF_TOKEN`` is intentionally not used as an "
                "auth surface — see "
                "quarantine/2026-05-sabotage/READ_THIS_FIRST.md.)"
            )
        if self.detect_provider == "gemini" and not self.api_key:
            logger.warning(
                "Detection requires a Gemini chat key; multi-item pipeline will "
                "degrade to single-item analysis."
            )

    # -------------------- public API --------------------
    def _get_gemini(self) -> GeminiClient:
        """Lazy accessor for the native google-genai client.

        Created on first use so a missing GEMINI_API_KEY only raises
        when the gemini path is actually exercised — Gemma-only
        deployments stay green even with an empty Gemini key.
        """
        if self._gemini is None:
            if not self.api_key:
                raise RuntimeError(
                    "Gemini path requires GEMINI_API_KEY in /app/backend/.env."
                )
            self._gemini = GeminiClient(api_key=self.api_key)
        return self._gemini

    async def _detect_via_clothing_parser(
        self, image_bytes: bytes, *, count_hint: int | None = None,
    ) -> list[dict[str, Any]] | None:
        """Try the local SegFormer-based parser. Returns the normalised
        detection list on success, or ``None`` to let the caller fall
        back to Gemini. A parser exception is logged and treated as a
        soft miss — we don't want a SegFormer hiccup to mask bad photos.
        """
        if not settings.USE_CLOTHING_PARSER:
            return None
        try:
            from app.services import clothing_parser

            parser_items = await clothing_parser.parse_garments(image_bytes, count_hint=count_hint)
        except Exception as exc:  # noqa: BLE001
            logger.info(
                "detect_items: clothing_parser path failed (%s), falling back",
                exc,
            )
            return None
        if not parser_items:
            return None
        logger.info(
            "detect_items: clothing_parser succeeded with %d items",
            len(parser_items),
        )
        return [
            {
                "label": p["label"].lower().replace("-", "_"),
                "kind": p["category"],
                "category": p["category"],
                "bbox": p["bbox"],
                "score": p["score"],
                # Preserve full-res mask so analyze_outfit can build
                # semantic PNG cutouts instead of bbox rectangles. Not
                # serialised to JSON anywhere.
                "mask": p.get("mask"),
                # Full-res union of Face / Hair / limb pixels. Sliced
                # to bbox by ``_bbox_crop_useful`` and subtracted from
                # the dilated garment soft-mask inside
                # ``apply_alpha_intersection`` so face / hair / arms /
                # legs can't leak into the final matte. May be None
                # if the parser couldn't build the human mask.
                "_human_mask_full": p.get("_human_mask_full"),
                "_global_human_mask": p.get("_global_human_mask"),
                "has_human_head": p.get("has_human_head", False),
                "has_human_skin": p.get("has_human_skin", False),
                "source": "clothing_parser",
            }
            for p in parser_items
        ]


    async def _detect_via_gemini(
        self, image_bytes: bytes,
    ) -> list[dict[str, Any]]:
        """Gemini bbox-detection fallback. Returns a pre-NMS list of
        ``{label, kind, bbox}`` dicts (the caller applies NMS +
        validation)."""
        if self.detect_provider != "gemini":
            logger.warning(
                "Unsupported detect provider %s; returning empty detections.",
                self.detect_provider,
            )
            return []
        if not self.api_key:
            logger.warning("No Gemini chat key; skipping detection.")
            return []

        shrunk = _shrink_for_vision(image_bytes, max_side=1024, q=80)
        gem = self._get_gemini() if self.api_key else GeminiClient(api_key=settings.GEMINI_API_KEY)
        t0 = time.perf_counter()
        ok = False
        last_err: str | None = None
        try:
            raw = await gem.vision(
                system=DETECT_SYSTEM_PROMPT,
                user_parts=[
                    (
                        "List every fashion item visible in this photograph. "
                        "Return the JSON object only."
                    ),
                    shrunk,
                ],
                model=self.detect_model,
                temperature=0.1,
                response_mime_type="application/json",
            )
            ok = True
        except Exception as exc:  # noqa: BLE001
            last_err = repr(exc)
            raise
        finally:
            provider_activity.record(
                "garment-vision-detect",
                ok=ok,
                latency_ms=int((time.perf_counter() - t0) * 1000),
                error=last_err,
                extra={"model": self.detect_model},
            )
        parsed = _extract_json(raw or "")
        if isinstance(parsed, list):
            # Bbox detector schema is {"items": [...]} — a top-level list
            # means the model misformatted; treat as no detections.
            parsed = {}
        items = parsed.get("items") or []
        if not isinstance(items, list):
            items = []

        _NON_FASHION_KEYWORDS = frozenset({
            "bottle", "water bottle", "cup", "mug", "flask", "tumbler", "can",
            "phone", "smartphone", "iphone", "cellphone", "camera", "food",
            "drink", "coffee", "beverage", "laptop", "tablet", "book", "keys",
            "wallet", "furniture", "chair", "table", "umbrella", "groceries",
            "pet", "dog", "cat",
        })

        clean: list[dict[str, Any]] = []
        for it in items:
            if not isinstance(it, dict):
                continue
            bbox = it.get("bbox")
            label = (it.get("label") or "garment").strip().lower()
            kind = (it.get("kind") or "garment").strip().lower()
            if any(k in label or k in kind for k in _NON_FASHION_KEYWORDS):
                logger.info("detect_items: ignoring non-fashion item '%s' (kind=%s)", label, kind)
                continue
            if (
                not isinstance(bbox, list)
                or len(bbox) != 4
                or not all(isinstance(v, (int, float)) for v in bbox)
            ):
                continue
            clean.append(
                {"label": label, "kind": kind, "bbox": [int(v) for v in bbox]}
            )
        return clean

    async def detect_items(
        self, image_bytes: bytes, *, count_hint: int | None = None,
    ) -> list[dict[str, Any]]:
        """Return a list of ``{label, kind, bbox}`` entries.

        Tries the commercial-safe clothing parser first (sayeed99/segformer_b3_clothes).
        If SegFormer returns detections, we keep its pixel-accurate per-class masks.
        When Gatekeeper or detection hints at missed garments/accessories (e.g. bags,
        sunglasses, jewelry that SegFormer's 18 classes miss or under-detect), we query
        the Gemini bbox detector and merge any non-overlapping candidate items.
        """
        parser_hits = await self._detect_via_clothing_parser(image_bytes, count_hint=count_hint)
        gemini_hits: list[dict[str, Any]] = []

        should_query_gemini = (not parser_hits) or (
            count_hint is not None and count_hint > len(parser_hits)
        )
        if should_query_gemini:
            try:
                gemini_hits = await self._detect_via_gemini(image_bytes)
            except Exception as exc:  # noqa: BLE001
                logger.info("detect_items: Gemini detection fallback skipped: %s", exc)

        if parser_hits and gemini_hits:
            merged: list[dict[str, Any]] = list(parser_hits)
            _NON_FASHION_KEYWORDS = frozenset({
                "bottle", "water bottle", "cup", "mug", "flask", "tumbler", "can",
                "phone", "smartphone", "iphone", "cellphone", "camera", "food",
                "drink", "coffee", "beverage", "laptop", "tablet", "book", "keys",
                "wallet", "furniture", "chair", "table", "umbrella", "groceries",
                "pet", "dog", "cat",
            })
            global_human = next(
                (p.get("_global_human_mask") or p.get("_human_mask_full") for p in parser_hits if (p.get("_global_human_mask") is not None or p.get("_human_mask_full") is not None)),
                None,
            )
            has_head = any(p.get("has_human_head", False) for p in parser_hits)
            for gd in gemini_hits:
                g_bbox = gd.get("bbox")
                g_label = (gd.get("label") or "garment").lower()
                g_kind = (gd.get("kind") or "garment").lower()
                if any(k in g_label or k in g_kind for k in _NON_FASHION_KEYWORDS):
                    continue
                covered = False
                for sh in parser_hits:
                    s_bbox = sh.get("bbox")
                    s_kind = (sh.get("kind") or "garment").lower()
                    iou = _iou_norm(g_bbox, s_bbox)
                    contain = _containment(g_bbox, s_bbox)
                    # If high IoU or high containment with matching garment kind, it's already covered
                    if iou >= 0.40 or (
                        contain >= 0.70
                        and (
                            s_kind == g_kind
                            or (
                                s_kind in {"dress", "top", "bottom"}
                                and g_kind in {"dress", "top", "bottom"}
                            )
                        )
                    ):
                        covered = True
                        break
                if not covered:
                    merged.append({
                        "label": gd.get("label") or "garment",
                        "kind": gd.get("kind") or "garment",
                        "category": gd.get("kind") or "garment",
                        "bbox": g_bbox,
                        "score": 0.90,
                        "mask": None,
                        "_human_mask_full": global_human,
                        "_global_human_mask": global_human,
                        "has_human_head": has_head,
                        "source": "gemini",
                    })
            before = len(merged)
            clean = _consolidate_hijab_detections(_nms_detections(merged))
            logger.info(
                "detect_items OK model=segformer+gemini count=%d (nms removed %d) labels=%s",
                len(clean),
                before - len(clean),
                [c["label"] for c in clean][:8],
            )
            return clean

        if parser_hits:
            before = len(parser_hits)
            clean = _consolidate_hijab_detections(_nms_detections(parser_hits))
            logger.info(
                "detect_items OK model=segformer count=%d (nms removed %d) labels=%s",
                len(clean),
                before - len(clean),
                [c["label"] for c in clean][:8],
            )
            return clean

        if not gemini_hits:
            gemini_hits = await self._detect_via_gemini(image_bytes)
        before = len(gemini_hits)
        clean = _consolidate_hijab_detections(_nms_detections(gemini_hits))
        logger.info(
            "detect_items OK model=%s count=%d (nms removed %d) labels=%s",
            self.detect_model,
            len(clean),
            before - len(clean),
            [c["label"] for c in clean][:8],
        )
        return clean


    async def analyze(
        self,
        image_bytes: bytes | list[bytes],
        *,
        model: str | None = None,
        provider: str | None = None,
        language: str | None = None,
        think: bool = False,
        one_pass: bool = False,
        user_gender: str | None = None,
    ) -> dict[str, Any]:
        """Run the 17-field analyser on a single image or a list of images.

        Phase O.4 routing — the **DB-backed Eyes toggle**
        (``eyes_override.get_active_provider()``) is the authoritative
        source for which model serves the request:

        * ``gemma`` -> POST to the self-hosted Gemma-4 E2B HF Space
          (``EYES_GEMMA_SPACE_URL``). Any failure (5xx, timeout,
          network error) automatically falls back to Gemini so the
          UX stays alive while the Space is sleeping/crashed; we
          tag the response with ``provider_fallback`` so the
          frontend can surface "served from Gemini fallback".
        * ``gemini`` -> direct Gemini 2.5 Flash via Emergent / Google
          chat key.

        Explicit ``provider=`` argument still wins (used by the new
        diagnostics endpoint and tests). The ``GARMENT_VISION_PROVIDER``
        env var is now only a *seed* used by ``eyes_override`` when no
        DB override has been written yet.

        ``think`` — pass through to ``_call_gemma_space``. Defaults to
        False so the closet AddItem flow stays fast & non-reasoning.
        Brain experiments / stylist callers can flip it on.

        ``one_pass`` — Phase O.6 single-pass mode. When True we append
        ``SYSTEM_PROMPT_ONE_PASS_SUFFIX`` so Eyes additionally returns
        a ``region.bbox`` per garment. The schema includes ``region``
        as optional either way; this flag is what makes the model
        actually populate it. Defaults to False so every legacy caller
        (per-crop analysis, reconstruction re-validate, direct callers
        in the closet endpoint) keeps the original prompt bit-for-bit.
        """
        from app.services import eyes_override

        eff_gender = resolve_garment_gender(user_gender) or self.user_gender

        # Support multiple images by shrinking all of them
        if isinstance(image_bytes, list):
            shrunk_list = [_shrink_for_vision(img) for img in image_bytes]
            # Since Gemma/Space expects one image, use the first one as fallback
            first_shrunk = shrunk_list[0] if shrunk_list else b""
            b64 = base64.b64encode(first_shrunk).decode("ascii")
        else:
            shrunk = _shrink_for_vision(image_bytes)
            shrunk_list = [shrunk]
            b64 = base64.b64encode(shrunk).decode("ascii")

        multi_view_suffix = ""
        if isinstance(image_bytes, list) and len(image_bytes) > 1:
            multi_view_suffix = (
                "\n\nNOTE: The provided images show different views (e.g., front, back, details) "
                "of the SAME single garment. Please analyze all views to extract a complete, unified "
                "description of the garment (e.g. if the back view reveals it is sexy/exposed, incorporate "
                "that into the tags, dress code, and caption, even if the front view looks modest)."
            )

        # 1) Resolve the routing target.
        if provider:
            resolved = provider.strip().lower()
            routing_source = "explicit"
        elif self.provider:
            resolved = self.provider.strip().lower()
            routing_source = "instance"
        else:
            resolved = (await eyes_override.get_active_provider()).lower()
            routing_source = "toggle"

        raw: str | None = None
        used_provider: str = resolved
        gemma_model = model if (model and "gemini" not in model.lower()) else "garment_vision"
        used_model: str = gemma_model if resolved in ("gemma", "dressapp") else (model or self.model)
        used_fallback: bool = False
        fallback_reason: str | None = None

        # 2) Gemma path (toggle says gemma AND a Space URL is configured).
        if resolved in ("gemma", "dressapp") and settings.EYES_GEMMA_SPACE_URL:
            gemma_sys = _build_system_prompt(provider="gemma", one_pass=one_pass, user_gender=eff_gender)
            gemma_u = _user_prompt(language, user_gender=eff_gender) + multi_view_suffix
            t0 = time.perf_counter()
            try:
                raw = await _call_gemma_space(
                    system_prompt=gemma_sys,
                    user_text=gemma_u,
                    image_b64_jpeg=b64,
                    # Thinking is explicitly disabled in the prompt and proxy,
                    # so garment JSON is cleanly produced in ~350 tokens.
                    # 500 tokens guarantees fast CPU execution (<25s).
                    max_tokens=500,
                    timeout=settings.EYES_GEMMA_TIMEOUT_S,
                    json_schema=EYES_JSON_SCHEMA,
                    think=think,
                    model=gemma_model,
                )
                provider_activity.record(
                    "garment-vision",
                    ok=True,
                    latency_ms=int((time.perf_counter() - t0) * 1000),
                    extra={
                        "provider": "gemma",
                        "model": gemma_model,
                        "routing_source": routing_source,
                    },
                )
                used_provider = "gemma"
                used_model = gemma_model
            except Exception as exc:  # noqa: BLE001
                provider_activity.record(
                    "garment-vision",
                    ok=False,
                    latency_ms=int((time.perf_counter() - t0) * 1000),
                    error=repr(exc),
                    extra={
                        "provider": "gemma",
                        "fallback": "gemini",
                        "routing_source": routing_source,
                    },
                )
                logger.warning(
                    "Gemma Space unavailable (%s) — falling back to Gemini.",
                    repr(exc)[:200],
                )
                used_fallback = True
                fallback_reason = repr(exc)[:200]
                resolved = "gemini"
                raw = None  # cascade into the Gemini branch below

        # 3) Gemini path (toggle says gemini, OR Gemma path failed and
        #    cascaded down here, OR gemma was selected but no Space URL
        #    is configured on this pod).
        if raw is None:
            from app.services.vision.llm import _gemini_user_prompt
            gemini_sys = _build_system_prompt(provider="gemini", one_pass=one_pass, user_gender=eff_gender)
            gemini_u = _gemini_user_prompt(language, user_gender=eff_gender) + multi_view_suffix

            if not self.api_key:
                if settings.EYES_GEMMA_SPACE_URL and used_provider != "gemma":
                    logger.info("No Gemini API key provided; falling back to platform Gemma Eyes")
                    gemma_sys = _build_system_prompt(provider="gemma", one_pass=one_pass, user_gender=eff_gender)
                    gemma_u = _user_prompt(language, user_gender=eff_gender) + multi_view_suffix
                    raw = await _call_gemma_space(
                        system_prompt=gemma_sys,
                        user_text=gemma_u,
                        image_b64_jpeg=b64,
                        max_tokens=500,
                        timeout=settings.EYES_GEMMA_TIMEOUT_S,
                        json_schema=EYES_JSON_SCHEMA,
                        think=think,
                        model=model or self.model or "garment_vision",
                    )
                    used_provider = "gemma"
                    used_model = model or self.model or "garment_vision"
                else:
                    raise RuntimeError(
                        "Gemini Eyes path requires GEMINI_API_KEY to be set "
                        "(see /app/backend/.env)."
                    )
            else:
                gemini_model = model or self.model
                gem = self._get_gemini() if self.api_key else GeminiClient(api_key=settings.GEMINI_API_KEY)
                t0 = time.perf_counter()
                ok = False
                last_err: str | None = None
                try:
                    raw = await gem.vision(
                        system=gemini_sys,
                        user_parts=[gemini_u] + shrunk_list,
                        model=gemini_model,
                        temperature=0.1,
                        response_mime_type="application/json",
                    )
                    ok = True
                except Exception as exc:  # noqa: BLE001
                    last_err = repr(exc)
                    exc_str = str(exc).lower()
                    is_quota = (
                        "resource_exhausted" in exc_str
                        or "429" in exc_str
                        or "quota" in exc_str
                        or "spending cap" in exc_str
                    )
                    if is_quota and settings.EYES_GEMMA_SPACE_URL:
                        logger.warning(
                            "Custom provider hit quota / 429 (%s); falling back to platform Gemma Eyes",
                            repr(exc)[:200],
                        )
                        gemma_sys = _build_system_prompt(provider="gemma", one_pass=one_pass, user_gender=eff_gender)
                        gemma_u = _user_prompt(language, user_gender=eff_gender) + multi_view_suffix
                        raw = await _call_gemma_space(
                            system_prompt=gemma_sys,
                            user_text=gemma_u,
                            image_b64_jpeg=b64,
                            max_tokens=500,
                            timeout=settings.EYES_GEMMA_TIMEOUT_S,
                            json_schema=EYES_JSON_SCHEMA,
                            think=think,
                            model=model or self.model or "garment_vision",
                        )
                        used_provider = "gemma"
                        used_model = model or self.model or "garment_vision"
                        used_fallback = True
                        fallback_reason = repr(exc)[:200]
                        ok = True
                    else:
                        raise
                finally:
                    extra: dict[str, Any] = {
                        "provider": used_provider,
                        "model": used_model,
                        "routing_source": routing_source,
                    }
                    if used_fallback:
                        extra["fallback_from"] = "gemini" if used_provider == "gemma" else "gemma"
                        extra["fallback_reason"] = fallback_reason
                    provider_activity.record(
                        "garment-vision",
                        ok=ok,
                        latency_ms=int((time.perf_counter() - t0) * 1000),
                        error=last_err if not ok else None,
                        extra=extra,
                    )
                if not used_fallback:
                    used_provider = "gemini"
                    used_model = gemini_model

        # 4) Parse + sanitise. Eyes v3 (Gemma 4) may return a JSON array
        #    when the crop contains multiple garments; collapse to first.
        parsed = _coerce_single_garment(_extract_json(raw or ""), user_gender=eff_gender, language=language)
        if not parsed.get("title") and parsed.get("name"):
            parsed["title"] = parsed["name"]
        if not parsed.get("title"):
            parsed["title"] = "Unnamed garment"
        parsed = _coerce_enums(parsed, user_gender=eff_gender, language=language)
        if isinstance(image_bytes, (bytes, bytearray)):
            _enforce_pixel_grounded_colors(parsed, crop_bytes=bytes(image_bytes))
        elif shrunk_list:
            _enforce_pixel_grounded_colors(parsed, crop_bytes=shrunk_list[0])

        # Google Translate integration: Translate Eyes canonical English attributes to target user language
        if used_provider in ("gemma", "eyes", "dressapp") and language and language.lower().strip() != "en":
            try:
                from app.services.translation_service import translate_garment_attributes
                parsed = await translate_garment_attributes(parsed, target_lang=language)
            except Exception as trans_err:
                logger.warning("Failed to translate Eyes garment attributes to %s: %s", language, trans_err)

        parsed["provider_used"] = used_provider
        parsed["model_used"] = used_model
        if used_fallback:
            is_quota_fb = bool(
                fallback_reason and any(q in fallback_reason.lower() for q in ("429", "quota", "resource_exhausted", "spending cap"))
            )
            parsed["provider_fallback"] = {
                "from": "gemini" if used_provider == "gemma" else "gemma",
                "to": used_provider,
                "reason": fallback_reason,
                "quota_exhausted": is_quota_fb,
            }
            parsed["fallback_from_quota"] = is_quota_fb
        parsed["raw"] = {"preview": (raw or "")[:500]}
        logger.info(
            "The Eyes OK provider=%s model=%s routing=%s fallback=%s "
            "category=%s sub=%s item_type=%s",
            used_provider,
            used_model,
            routing_source,
            used_fallback,
            parsed.get("category"),
            parsed.get("sub_category"),
            parsed.get("item_type"),
        )
        return parsed

    async def analyze_group(
        self,
        images_bytes: list[bytes],
        group_items: list[dict[str, Any]],
        *,
        language: str | None = None,
    ) -> dict[str, Any]:
        """Compare and enhance metadata across items in a group.
        
        This method uses Gemini 2.5 Flash to analyze multiple images and their current
        metadata. It identifies the Front, Back, and Profile views, refines taxonomy
        properties, and adds appropriate view tags ('Front' / 'Back' / 'Profile') to
        each item's tags.
        """
        if not self.api_key:
            raise RuntimeError(
                "Gemini path requires GEMINI_API_KEY to be set."
            )
            
        shrunk_list = [_shrink_for_vision(img) for img in images_bytes]
        
        from PIL import Image
        import io
        
        user_text = (
            f"We have a group of {len(group_items)} items representing different views of the SAME single garment.\n\n"
            f"Please analyze all views and their current metadata. One item is the primary/frontal view (the host/master), "
            f"and the others are secondary views (members, providing details like back or profile views).\n\n"
        )
        
        for i, item in enumerate(group_items):
            aspect_str = "unknown aspect ratio"
            if i < len(images_bytes):
                try:
                    img = Image.open(io.BytesIO(images_bytes[i]))
                    w, h = img.size
                    if h > 0:
                        aspect_str = f"aspect ratio {w/h:.2f} ({w}x{h})"
                except Exception:
                    pass
            
            user_text += (
                f"Image {i+1} (ID: {item['id']}):\n"
                f"  Role: {item.get('group_role')}\n"
                f"  Aspect ratio: {aspect_str}\n"
                f"  Current Title: {item.get('title')}\n"
                f"  Current Category: {item.get('category')}\n"
                f"  Current Sub-Category: {item.get('sub_category')}\n"
                f"  Current Item Type: {item.get('item_type')}\n"
                f"  Current Colors: {item.get('color')} / {item.get('colors')}\n"
                f"  Current Tags: {item.get('tags')}\n\n"
            )
            
        code = (language or "en").lower()
        lang_name = _LANG_NAMES.get(code, code)
        language_prefix = ""
        if code != "en":
            language_prefix = (
                f"**OUTPUT LANGUAGE = {lang_name} ({code}).** Every free-text "
                f"field (`name`, `title`, `caption`, `tags`, `repair_advice`, "
                f"`sub_category`, `item_type`, `colors[*].name`, "
                f"`fabric_materials[*].name`) MUST be written in fluent, "
                f"idiomatic {lang_name}. JSON keys and enum tokens stay in English.\n\n"
            )

        system_prompt = (
            GROUP_ANALYZE_SYSTEM_PROMPT
            if code == "en"
            else language_prefix + GROUP_ANALYZE_SYSTEM_PROMPT
        )
        
        gem = self._get_gemini() if self.api_key else GeminiClient(api_key=settings.GEMINI_API_KEY)
        t0 = time.perf_counter()
        ok = False
        last_err: str | None = None
        
        group_model = getattr(self, "model", "gemini-3.5-flash-lite")
        try:
            raw = await gem.vision(
                system=system_prompt,
                user_parts=[user_text] + shrunk_list,
                model=group_model,
                temperature=0.1,
                response_mime_type="application/json",
            )
            ok = True
        except Exception as exc:
            last_err = repr(exc)
            raise
        finally:
            provider_activity.record(
                "garment-vision-group",
                ok=ok,
                latency_ms=int((time.perf_counter() - t0) * 1000),
                error=last_err,
                extra={"provider": "gemini", "model": group_model},
            )
            
        parsed = _extract_json(raw or "")
        return parsed

    # -------------------- multi-item outfit pipeline --------------------
    # -----------------------------------------------------------------
    # analyze_outfit helpers — extracted during Wave O.2 prep to drop
    # the parent function's cyclomatic complexity from 34 down to ~6.
    # Every helper is a thin, testable slice of a single lifecycle
    # phase (detect → short-circuit → filter → crop → matte → analyse).
    # -----------------------------------------------------------------
    @staticmethod
    def _build_fullframe_item(
        analysis: dict[str, Any],
        crop_bytes: bytes,
        *,
        label_hint: str | None = None,
        kind_hint: str | None = None,
        crop_mime: str = "image/jpeg",
        defer_matte: bool = False,
    ) -> dict[str, Any]:
        """Shape a single-item result dict covering the whole frame.

        Used by every fallback branch in :meth:`analyze_outfit` (photo
        looks already-cropped, no useful detections, every crop was
        rejected, every per-crop analysis failed) so the response
        contract stays identical no matter which path we took.
        """
        label = (
            label_hint
            or analysis.get("sub_category")
            or analysis.get("item_type")
            or "garment"
        )
        fitted_bytes, fitted_mime = _fit_crop_to_card(
            crop_bytes, crop_mime=crop_mime,
        )
        return {
            "label": label,
            "kind": kind_hint or "garment",
            "bbox": [0, 0, 1000, 1000],
            "crop_base64": base64.b64encode(fitted_bytes).decode("ascii"),
            "crop_mime": fitted_mime,
            "analysis": analysis,
            "defer_matte": defer_matte,
        }

    async def _whole_image_matte(
        self,
        image_bytes: bytes,
        detections: list[dict[str, Any]] | None = None,
    ) -> bytes | None:
        """rembg the full frame so already-cropped product photos save
        with a clean alpha channel instead of the raw upload.

        Returns ``None`` when ``AUTO_MATTE_CROPS`` is disabled or rembg
        errors out; callers fall back to the original JPEG bytes in
        that case.
        """
        if not settings.AUTO_MATTE_CROPS:
            logger.info("already-cropped matte: AUTO_MATTE_CROPS=False, skipping")
            return None
        try:
            from app.services import background_matting
            import time as _t

            t0 = _t.time()
            logger.info(
                "already-cropped matte: starting rembg on %d-byte image",
                len(image_bytes),
            )
            primary_cat: str | None = None
            if detections:
                best_det_for_cat = max(
                    detections,
                    key=lambda d: (
                        max(0, d.get("bbox", [0, 0, 0, 0])[2] - d.get("bbox", [0, 0, 0, 0])[0])
                        * max(0, d.get("bbox", [0, 0, 0, 0])[3] - d.get("bbox", [0, 0, 0, 0])[1])
                    ),
                )
                primary_cat = best_det_for_cat.get("category") or best_det_for_cat.get("kind")

            result = await background_matting.matte_crop(image_bytes, category=primary_cat)
            dt = _t.time() - t0
            if result:
                logger.info(
                    "already-cropped matte: SUCCESS in %.1fs (output %d bytes)",
                    dt,
                    len(result),
                )
                def _postprocess_whole_matte(res_b: bytes) -> bytes:
                    try:
                        from app.services.background_matting import drop_disconnected_islands, strip_hanger_hook
                        res_b = drop_disconnected_islands(res_b, min_area_ratio=0.05)

                        should_strip_hook = True
                        if detections:
                            garment_top_y = None
                            for d in detections:
                                bb = d.get("bbox")
                                if bb and len(bb) >= 4:
                                    garment_top_y = bb[0] if garment_top_y is None else min(garment_top_y, bb[0])
                            if garment_top_y is not None:
                                arr_chk = np.array(Image.open(io.BytesIO(res_b) if isinstance(res_b, (bytes, bytearray)) else res_b))
                                solid_ys = np.where(arr_chk[:, :, 3] >= 32)[0]
                                h_px = max(1, arr_chk.shape[0])
                                garment_top_y_px = int((float(garment_top_y) / 1000.0) * h_px)
                                if len(solid_ys) > 0 and int(solid_ys.min()) > garment_top_y_px + 25:
                                    should_strip_hook = False
                                    logger.info(
                                        "already-cropped matte: rembg y_min=%d is below SegFormer top_y_px=%d (upper dropout), skipping strip_hanger_hook",
                                        int(solid_ys.min()), garment_top_y_px,
                                    )

                        if should_strip_hook:
                            res_b = strip_hanger_hook(res_b, category=primary_cat)
                    except Exception as exc:
                        logger.debug("_whole_image_matte island filter failed: %s", exc)

                    if detections:
                        try:
                            best_det = max(
                                detections,
                                key=lambda d: (
                                    max(0, d.get("bbox", [0, 0, 0, 0])[2] - d.get("bbox", [0, 0, 0, 0])[0])
                                    * max(0, d.get("bbox", [0, 0, 0, 0])[3] - d.get("bbox", [0, 0, 0, 0])[1])
                                ),
                            )
                            best_cat = (best_det.get("category") or best_det.get("kind") or "").lower()
                            best_lbl = (best_det.get("label") or "").lower()
                            is_footwear_det = (
                                best_cat in {"footwear", "shoes"}
                                or any(w in best_lbl for w in ("shoe", "sandal", "heel", "boot", "sneaker", "slipper", "clog"))
                            )
                            seg_mask = best_det.get("mask") if best_det.get("mask") is not None else best_det.get("_mask_bbox")
                            if len(detections) > 1:
                                union_mask = None
                                for d in detections:
                                    dm = d.get("mask") if d.get("mask") is not None else d.get("_mask_bbox")
                                    if dm is not None and bool(dm.any()):
                                        if union_mask is None:
                                            union_mask = dm.copy()
                                        elif dm.shape == union_mask.shape:
                                            union_mask = np.maximum(union_mask, dm)
                                if union_mask is not None:
                                    seg_mask = union_mask
                            if not is_footwear_det and seg_mask is not None and bool(seg_mask.any()):
                                from app.services import clothing_parser as _cp
                                h_mask = best_det.get("_human_mask_full") if best_det.get("_human_mask_full") is not None else (best_det.get("_human_mask_bbox") if best_det.get("_human_mask_bbox") is not None else best_det.get("_global_human_mask"))
                                refined = _cp.apply_alpha_intersection(
                                    res_b,
                                    seg_mask,
                                    category=best_det.get("category") or best_det.get("kind"),
                                    label=best_det.get("label"),
                                    human_mask=h_mask,
                                    is_single_item=True,
                                )
                                if refined:
                                    res_b = refined
                                    logger.info(
                                        "already-cropped matte: SegFormer healed interior dropouts for %s",
                                        best_det.get("label"),
                                    )
                        except Exception as exc:
                            logger.debug("_whole_image_matte SegFormer heal failed: %s", exc)
                    return res_b

                result = await asyncio.to_thread(_postprocess_whole_matte, result)
            else:
                logger.warning(
                    "already-cropped matte: rembg returned None after %.1fs "
                    "(input %d bytes) — keeping original",
                    dt,
                    len(image_bytes),
                )
            return result
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "already-cropped matte: rembg raised %s — keeping original",
                repr(exc)[:200],
            )
            return None

    async def _handle_already_cropped(
        self,
        image_bytes: bytes,
        detections: list[dict[str, Any]],
        language: str | None,
        *,
        think: bool = False,
        user_gender: str | None = None,
    ) -> list[dict[str, Any]]:
        """Short-circuit for photos that are already tightly cropped.

        Runs matting and the single-image analyser SERIALLY (not
        ``asyncio.gather``) — concurrent rembg + Gemini on the
        3GB-container prod box has been observed silently OOM-killing
        the onnxruntime session. Latency cost is minimal; correctness
        matters more.
        """
        logger.info(
            "analyze_outfit: photo looks already-cropped "
            "(detections=%d); skipping crop pipeline",
            len(detections),
        )
        crop_bytes = image_bytes
        crop_mime = "image/jpeg"
        defer_matte = False

        if settings.AUTO_MATTE_CROPS:
            matted = await self._whole_image_matte(image_bytes, detections=detections)
            if matted:
                crop_bytes = matted
                crop_mime = "image/png"

        eff_gender = resolve_garment_gender(user_gender) or self.user_gender
        single = await self.analyze(
            image_bytes, language=language, think=think, user_gender=eff_gender,
        )

        # Pick the LLM's classification first (most reliable on novelty
        # patterns / unusual fabrics). Fall back to the dominant
        # SegFormer detection if the analysis didn't yield a label.
        best_det: dict[str, Any] | None = None
        if detections:
            best_det = max(
                detections,
                key=lambda d: (
                    max(0, d["bbox"][2] - d["bbox"][0])
                    * max(0, d["bbox"][3] - d["bbox"][1])
                ),
            )
        label = (
            single.get("sub_category")
            or single.get("item_type")
            or (best_det.get("label") if best_det else None)
            or "garment"
        )
        kind = (best_det.get("kind") if best_det else None) or "garment"
        return [
            self._build_fullframe_item(
                single, crop_bytes,
                label_hint=label, kind_hint=kind, crop_mime=crop_mime,
                defer_matte=defer_matte,
            )
        ]

    @staticmethod
    def _filter_useful_detections(
        detections: list[dict[str, Any]], cap: int,
    ) -> list[dict[str, Any]]:
        """Drop near-full-frame detections and cap to ``max_items``.

        A single detection that covers ≥90% of the frame is treated as
        "analyse the whole photo" so we don't pay for an identical LLM
        call on a bbox-cropped copy.

        Cap ordering is **category-aware**: when more useful
        detections exist than ``cap`` slots, the rule is "keep one of
        each kind first, then fill remaining slots by frame area
        descending". The previous plain ``useful[:cap]`` slice
        accepted whatever order the parser emitted (ATR class-id
        ascending: Hat → Sunglasses → Upper-clothes → Skirt → Pants →
        Belt → Shoes → Bag → Scarf) — a busy outfit with hat +
        sunglasses + top + skirt + pants + belt + shoes + bag = 8
        detections would lose Shoes + Bag every time because they sit
        at the tail of the class-id order. Category-aware ordering
        guarantees that at least one of (top, bottom, outerwear,
        dress, footwear, headwear, accessory) wins a slot before any
        category gets a second one.
        """
        useful: list[dict[str, Any]] = []
        for det in detections:
            bbox = det.get("bbox")
            if not isinstance(bbox, list) or len(bbox) != 4:
                continue
            ymin, xmin, ymax, xmax = bbox
            area = max(0, (ymax - ymin)) * max(0, (xmax - xmin))
            if area >= 1000 * 1000 * 0.9:
                continue
            useful.append(det)

        if len(useful) <= cap:
            return useful

        # Group by ``kind`` and sort each group by bbox area
        # descending so the bigger garment of each kind wins its slot.
        from collections import defaultdict

        by_kind: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for d in useful:
            kind = (d.get("kind") or "garment").strip().lower()
            by_kind[kind].append(d)
        for kind in by_kind:
            by_kind[kind].sort(
                key=lambda d: (
                    max(0, d["bbox"][2] - d["bbox"][0])
                    * max(0, d["bbox"][3] - d["bbox"][1])
                ),
                reverse=True,
            )

        # Round-robin pick one per kind, then fill remaining slots
        # by largest-area-first across whatever's left.
        out: list[dict[str, Any]] = []
        kinds = list(by_kind.keys())
        while len(out) < cap:
            picked_this_round = False
            for kind in kinds:
                if by_kind[kind] and len(out) < cap:
                    out.append(by_kind[kind].pop(0))
                    picked_this_round = True
            if not picked_this_round:
                break
        return out

    @staticmethod
    def _bbox_crop_useful(
        image_bytes: bytes,
        useful: list[dict[str, Any]],
        *,
        is_single_item: bool = False,
    ) -> list[tuple[dict[str, Any], bytes, str]]:
        """CPU-bound JPEG crop pass. Runs on a thread via
        :func:`asyncio.to_thread` from the caller.

        Also slices any SegFormer mask to the bbox and stashes it on
        the detection dict (``_mask_bbox``) so the matting step can
        intersect rembg's alpha with the per-class mask for cleaner
        garment separation.
        """
        from app.services import clothing_parser

        out: list[tuple[dict[str, Any], bytes, str]] = []
        try:
            from PIL import Image as _PILImage
            import io as _io

            _img = _PILImage.open(_io.BytesIO(image_bytes))
            img_size = _img.size  # (W, H)
        except Exception:  # noqa: BLE001
            img_size = None

        import numpy as _np

        # Multi-item outfit consistency: if both an upper garment (top/dress/outerwear)
        # and a bottom garment (bottom/skirt/pants) are present:
        # 1. Any 'dress' is an upper garment (tunic/kurta/top) worn with bottoms.
        # 2. Subtract overlapping bottom mask pixels from upper garment masks so the upper
        #    alpha envelope does not claim the bottom garment.
        if not is_single_item and len(useful) > 1 and img_size is not None:
            bottom_dets = [
                d for d in useful
                if ((d.get("kind") or d.get("category") or "").lower() == "bottom"
                    or any(p in (d.get("label") or "").lower() for p in ("skirt", "pant", "trouser", "jean", "short", "chino", "legging")))
                and d.get("mask") is not None
            ]
            if bottom_dets:
                combined_bot = _np.maximum.reduce([bd["mask"] for bd in bottom_dets])
                for d in useful:
                    k = (d.get("kind") or d.get("category") or "").lower()
                    l = (d.get("label") or "").lower()
                    if (k in ("dress", "top", "outerwear") or "dress" in l) and d.get("mask") is not None:
                        if k == "dress" or "dress" in l:
                            d["kind"] = "top"
                            d["category"] = "top"
                            if "dress" in l:
                                d["label"] = "Top"
                        d["mask"] = _np.where(combined_bot > 0, _np.uint8(0), d["mask"])
                        new_bb = clothing_parser._mask_bbox(d["mask"])
                        if new_bb is not None:
                            m_h, m_w = d["mask"].shape[:2]
                            d["bbox"] = [
                                int(new_bb[0] / m_h * 1000),
                                int(new_bb[1] / m_w * 1000),
                                int(new_bb[2] / m_h * 1000),
                                int(new_bb[3] / m_w * 1000),
                            ]

        for det in useful:
            # Cut the per-bbox crop using the per-category asymmetric
            # padding from _BBOX_PAD_TRBL_BY_CATEGORY. The returned
            # `box_px` is the EXACT rectangle the JPEG was cut at —
            # we MUST slice the SegFormer mask from this same box so
            # the mask aligns pixel-for-pixel with the crop. Slicing
            # from a separately-computed `bbox_to_pixels(...)` (which
            # uses the legacy 4 % flat padding) leaves the mask
            # shifted by up to ~5 % of the crop dimensions for any
            # category with asymmetric padding (top, bottom, dress,
            # outerwear, footwear), corrupting every downstream alpha
            # intersection.
            result = _crop_to_bbox(
                image_bytes, det["bbox"], category=det.get("kind") or det.get("category"),
                is_single_item=is_single_item,
            )
            if not result:
                continue
            crop_bytes, box_px = result
            mask = det.get("mask")
            if mask is not None and img_size is not None:
                mask_bbox = clothing_parser.slice_mask_to_bbox(
                    mask, img_size, box_px
                )
                if mask_bbox is not None:
                    det["_mask_bbox"] = mask_bbox
            
            human_full = det.get("_human_mask_full") if det.get("_human_mask_full") is not None else det.get("_global_human_mask")
            if human_full is not None and img_size is not None:
                human_bbox = clothing_parser.slice_mask_to_bbox(
                    human_full, img_size, box_px
                )
                if human_bbox is not None:
                    det["_human_mask_bbox"] = human_bbox

            # Sliced union of all OTHER garments' masks in multi-item photos
            if not is_single_item and len(useful) > 1 and img_size is not None:
                other_masks = [d["mask"] for d in useful if d is not det and d.get("mask") is not None]
                if other_masks:
                    try:
                        other_full = _np.maximum.reduce(other_masks)
                        other_bbox = clothing_parser.slice_mask_to_bbox(
                            other_full, img_size, box_px
                        )
                        if other_bbox is not None and bool(other_bbox.any()):
                            det["_other_mask_bbox"] = other_bbox
                    except Exception as _exc:  # noqa: BLE001
                        pass

            if is_single_item:
                det["is_single_item"] = True
            _prepare_vlm_crop_and_color_stats(crop_bytes, det)
            out.append((det, crop_bytes, "image/jpeg"))

        # Release full-res references
        for d in useful:
            d["mask"] = None
            d["_human_mask_full"] = None

        return out

    async def _matte_crops(
        self, raw_crops: list[tuple[dict[str, Any], bytes, str]],
    ) -> list[tuple[dict[str, Any], bytes, str]]:
        """Pipe each JPEG crop through rembg, optionally intersecting
        with the SegFormer per-class mask for sharper edges.

        Serialised because each rembg call holds the onnxruntime
        session — parallel invocations have been seen causing silent
        OOM kills in 3GB containers.

        Phantom guard: after matting (with or without intersection),
        measure the solid-alpha coverage of the final RGBA. If it's
        below ``_PHANTOM_DROP_PCT`` (perceptually empty), drop the
        detection entirely rather than ship a blank/near-blank card
        to the UI.
        """
        from app.services import background_matting
        from app.services import clothing_parser as _cp
        import numpy as _np

        matted_crops: list[tuple[dict[str, Any], bytes, str]] = []
        for det, cbytes, mime in raw_crops:
            try:
                matted = await background_matting.matte_crop(
                    cbytes,
                    category=det.get("category") or det.get("kind"),
                )
            except Exception as exc:  # noqa: BLE001
                logger.info(
                    "auto-matte failed for %s: %s — checking mask fallback",
                    det.get("label"),
                    repr(exc)[:120],
                )
                matted = None

            seg_mask_bbox = det.get("_mask_bbox")
            human_mask_bbox = det.get("_human_mask_bbox")
            other_mask_bbox = det.get("_other_mask_bbox")
            is_single = det.get("is_single_item", False)

            m_cov = _solid_alpha_coverage(matted) if matted else None
            norm_seg_u8 = _cp._normalize_mask_to_u8(seg_mask_bbox) if seg_mask_bbox is not None else None
            seg_mask_pixels = 0
            seg_mask_cov = 0.0
            if norm_seg_u8 is not None and bool(norm_seg_u8.any()):
                seg_mask_pixels = int(_np.sum(norm_seg_u8 > 50))
                seg_mask_cov = float(_np.mean(norm_seg_u8 > 50))

            # Detect rembg collapse:
            # Rembg collapsed if it returned None, OR if SegFormer found a confident garment (>= 20 px)
            # but rembg returned < 2% solid alpha or lost > 70% of SegFormer's garment mass.
            rembg_collapsed = bool(
                not matted
                or (
                    seg_mask_pixels >= 20
                    and (
                        m_cov is None
                        or m_cov < 0.02
                        or (m_cov < 0.30 * seg_mask_cov)
                    )
                )
            )

            if rembg_collapsed:
                if norm_seg_u8 is not None and seg_mask_pixels >= 20:
                    # Use SegFormer semantic mask directly to produce an alpha cutout!
                    # Smooth with anti-aliasing Gaussian blur so edges are clean and not blocky.
                    try:
                        from PIL import Image, ImageFilter
                        from scipy import ndimage
                        import io
                        im = Image.open(io.BytesIO(cbytes)).convert("RGBA")
                        Hc, Wc = im.size[1], im.size[0]
                        if norm_seg_u8.shape != (Hc, Wc):
                            mask_res = _np.array(Image.fromarray(norm_seg_u8, mode="L").resize((Wc, Hc), Image.BILINEAR))
                        else:
                            mask_res = norm_seg_u8
                        # Fill enclosed holes in the garment body so white/light fabric folds don't create empty voids
                        mask_bin = mask_res > 60
                        mask_filled = ndimage.binary_fill_holes(mask_bin)
                        mask_res = _np.where(mask_filled, _np.uint8(255), mask_res)

                        if human_mask_bbox is not None and bool(human_mask_bbox.any()):
                            norm_human = _cp._normalize_mask_to_u8(human_mask_bbox)
                            if norm_human.shape != (Hc, Wc):
                                human_res = _np.array(Image.fromarray(norm_human, mode="L").resize((Wc, Hc), Image.BILINEAR))
                            else:
                                human_res = norm_human
                            mask_res = _np.where(human_res > 120, _np.uint8(0), mask_res)
                        if other_mask_bbox is not None and bool(other_mask_bbox.any()):
                            norm_other = _cp._normalize_mask_to_u8(other_mask_bbox)
                            if norm_other.shape != (Hc, Wc):
                                other_res = _np.array(Image.fromarray(norm_other, mode="L").resize((Wc, Hc), Image.BILINEAR))
                            else:
                                other_res = norm_other
                            mask_res = _np.where(other_res > 120, _np.uint8(0), mask_res)
                        alpha_im = Image.fromarray(mask_res, mode="L").filter(ImageFilter.GaussianBlur(radius=1.8))
                        im_arr = _np.array(im, dtype=_np.uint8)
                        alpha_arr = _np.array(alpha_im, dtype=_np.uint8)
                        im_arr[:, :, 3] = alpha_arr
                        im = Image.fromarray(im_arr, mode="RGBA")
                        buf = io.BytesIO()
                        im.save(buf, format="PNG", optimize=True)
                        matted = buf.getvalue()
                        mime = "image/png"
                        logger.info(
                            "reconstructed alpha cutout from SegFormer mask for %s (pixels=%d, cov=%.3f)",
                            det.get("label"), seg_mask_pixels, seg_mask_cov,
                        )
                    except Exception as exc:  # noqa: BLE001
                        logger.warning("SegFormer alpha synthesis failed for %s: %s", det.get("label"), exc)
                        matted = None

                if not matted:
                    det.pop("_mask_bbox", None)
                    det.pop("_human_mask_bbox", None)
                    det.pop("_other_mask_bbox", None)
                    matted_crops.append((det, cbytes, mime))
                    continue

            if not rembg_collapsed and (
                seg_mask_bbox is not None
                or human_mask_bbox is not None
                or other_mask_bbox is not None
            ):
                try:
                    refined = _cp.apply_alpha_intersection(
                        matted,
                        seg_mask_bbox,
                        category=det.get("kind") or det.get("category"),
                        label=det.get("label"),
                        human_mask=human_mask_bbox,
                        other_mask=other_mask_bbox,
                        is_single_item=is_single,
                    )
                    if refined:
                        matted = refined

                except Exception as exc:  # noqa: BLE001
                    logger.info(
                        "alpha intersection skipped for %s: %s",
                        det.get("label"),
                        repr(exc)[:120],
                    )
            det.pop("_mask_bbox", None)
            det.pop("_human_mask_bbox", None)
            det.pop("_other_mask_bbox", None)

            # Phantom guard — verify that the matte has solid garment pixels.
            # Small items (sunglasses, belts, footwear) legitimately occupy < 5% of their crop box.
            # Drop near-empty phantom masks to prevent 50x scaled ghost artifacts.
            cov = _solid_alpha_coverage(matted)
            cat_kind = (det.get("kind") or det.get("category") or "").lower()
            lbl_kind = (det.get("label") or "").lower()
            if "sunglass" in lbl_kind or "glass" in lbl_kind or "eyewear" in cat_kind or cat_kind == "accessory":
                effective_phantom_pct = 0.001  # 0.1%
            elif cat_kind == "footwear" or "shoe" in lbl_kind:
                effective_phantom_pct = 0.002  # 0.2%
            else:
                effective_phantom_pct = 0.005  # 0.5%

            if cov is not None and cov < effective_phantom_pct:
                logger.info(
                    "_matte_crops: dropping phantom item %s (coverage %.3f%% < %.3f%%)",
                    det.get("label"),
                    cov * 100.0,
                    effective_phantom_pct * 100.0,
                )
                continue

            if matted:
                try:
                    from app.services.background_matting import drop_disconnected_islands
                    matted = drop_disconnected_islands(matted, min_area_ratio=0.01)
                except Exception as exc:
                    logger.debug("_matte_crops island filter failed: %s", exc)

            matted_crops.append((det, matted, "image/png"))
        return matted_crops

    async def _analyse_one_crop(
        self,
        det: dict[str, Any],
        crop_bytes: bytes,
        crop_mime: str,
        language: str | None,
        sem: asyncio.Semaphore,
        *,
        think: bool = False,
        user_gender: str | None = None,
        model_gender: str | None = None,
    ) -> dict[str, Any] | None:
        """Analyse a single crop + (optionally) reconstruct.

        Returns ``None`` when the per-crop analyse call fails so the
        caller can drop it silently — one bad crop shouldn't kill the
        whole outfit response.
        """
        eff_gender = resolve_garment_gender(user_gender) or self.user_gender
        norm_mg = resolve_garment_gender(model_gender)
        async with sem:
            try:
                vlm_crop_bytes = _prepare_vlm_crop_and_color_stats(crop_bytes, det)
                analysis = await self.analyze(
                    vlm_crop_bytes,
                    model=self.crop_model,
                    language=language,
                    think=think,
                    user_gender=norm_mg or eff_gender,
                )
                # Patch M21 — Apply SegFormer-anchored category
                # enforcement on the per-crop path too, so any caller
                # of ``_analyse_one_crop`` (per-crop loop, batched-
                # failure fallback, single-item analyze) gets the same
                # category sanity check as the batched paths.
                _enforce_segformer_category(
                    analysis,
                    segformer_kind=det.get("kind"),
                    label=det.get("label"),
                    is_single_item=det.get("is_single_item", False),
                    language=language,
                )
                _enforce_pixel_grounded_colors(analysis, det, crop_bytes)
                if norm_mg in ("men", "women"):
                    analysis["gender"] = norm_mg
                    _coerce_enums(analysis, user_gender=eff_gender, model_gender=norm_mg)
            except Exception as exc:  # noqa: BLE001
                logger.warning(
                    "crop analyze failed for label=%s: %s",
                    det.get("label"),
                    repr(exc)[:1500],
                )
                return None

            reconstruction_payload: dict[str, Any] | None = None
            needs_reconstruction = False
            reconstruction_reasons: list[str] = []
            try:
                from app.services.reconstruction import (
                    reconstruct,
                    should_reconstruct,
                )
                from app.config import settings as _settings

                needs, reasons = should_reconstruct(analysis, det.get("bbox"))
                if needs:
                    if _settings.DEFER_RECONSTRUCTION_ON_ANALYZE:
                        # Patch M14 (May 2026) — Defer Nano Banana off
                        # the analyze hot path. We surface the
                        # reconstruction intent + reasons so the
                        # ``/closet`` save endpoint can queue the actual
                        # generation as a BackgroundTask; the response
                        # leaves the inner loop with
                        # ``reconstruction=None`` and ``needs_reconstruction=True``.
                        # Skipping a 20-40s Gemini image call per crop is
                        # the dominant /analyze latency win on full-body
                        # outfits (where every crop touches a frame edge
                        # → every crop normally triggers reconstruction).
                        needs_reconstruction = True
                        reconstruction_reasons = list(reasons)
                        logger.info(
                            "reconstruction DEFERRED for label=%s reasons=%s",
                            det.get("label"), reasons,
                        )
                    else:
                        reconstruction_payload = await reconstruct(
                            crop_bytes, analysis, reasons=reasons,
                        )
            except Exception as exc:  # noqa: BLE001
                logger.warning(
                    "reconstruction pipeline failed for label=%s: %s",
                    det.get("label"),
                    repr(exc)[:160],
                )
            fitted_bytes, fitted_mime = _fit_crop_to_card(
                crop_bytes, crop_mime=crop_mime,
            )
            return {
                "label": det.get("label") or "garment",
                "kind": det.get("kind") or "garment",
                "bbox": det.get("bbox"),
                "crop_base64": base64.b64encode(fitted_bytes).decode("ascii"),
                "crop_mime": fitted_mime,
                "analysis": analysis,
                "reconstruction": reconstruction_payload,
                # Patch M14 — Marker fields used by the ``/closet`` save
                # endpoint to decide whether to queue a post-save
                # reconstruction BackgroundTask. ``False`` / empty list
                # when reconstruction either wasn't needed, ran inline
                # (DEFER_RECONSTRUCTION_ON_ANALYZE=false), or failed.
                "needs_reconstruction": needs_reconstruction,
                "reconstruction_reasons": reconstruction_reasons,
            }

    async def _analyse_crops(
        self,
        crops: list[tuple[dict[str, Any], bytes, str]],
        language: str | None,
        *,
        think: bool = False,
        user_gender: str | None = None,
        model_gender: str | None = None,
    ) -> list[dict[str, Any]]:
        """Run :meth:`_analyse_one_crop` over every crop with bounded
        concurrency, then strip unidentifiable results.

        Patch M18 (May 2026) — Batched-first execution.
        --------------------------------------------------------------
        On the live preview pod we measured single Gemini-2.5-Flash
        analyze() ≈ 16 s and 3-parallel ≈ 53 s — the Emergent LLM-key
        tier serialises concurrent calls down to ~1 in flight. So a
        4-item outfit's per-crop loop with ``Semaphore(6)`` was
        effectively sequential and took 60+ s wall (which then needed
        the M17 keepalive trick to survive the ingress 60 s ceiling).

        ``analyze_batch`` packs all N crops into ONE multi-modal Gemini
        request and parses an N-element JSON array back. That bypasses
        the concurrency-1 throttle entirely and on a 4-item outfit
        drops the wall time to ~20-30 s — the model is doing the same
        amount of vision work but only paying network / prompt-prefix
        / response-prefix overhead once instead of N times.

        On any batch-level failure (rate limit, malformed array,
        wrong-length response, validation error from
        ``_coerce_single_garment``) we log and fall back to the legacy
        per-crop loop. That preserves the "one bad crop shouldn't kill
        the whole outfit" invariant from the per-crop path because the
        per-crop ``_analyse_one_crop`` already handles that case.
        """
        if not crops:
            return []

        eff_gender = resolve_garment_gender(user_gender) or self.user_gender
        norm_mg = resolve_garment_gender(model_gender)
        islamic_outfit_hint = _has_draped_headwear_dress_outfit([d for d, _b, _m in crops if isinstance(d, dict)])

        # M18 — try batched single-call first. ``think`` is intentionally
        # not threaded into the batched path: the closet AddItem flow
        # never sets it, and the batched prompt is tuned for the
        # non-reasoning Gemini pass.
        batched_analyses: list[dict[str, Any]] | None = None
        if not think:
            try:
                t0 = time.perf_counter()
                crop_bytes_list = [_prepare_vlm_crop_and_color_stats(b, d) for d, b, _ in crops]
                # Patch M21 — Thread the per-crop SegFormer kind into
                # the batched Gemini call. Layer 1 of the category
                # enforcement: Gemini sees a "CROP CATEGORY HINTS"
                # block in the system prompt naming each crop's
                # pre-classified category, which steers it away from
                # the "coat tails leaking into pants crop → Overcoat"
                # failure mode. Layer 2 (the override in
                # ``_enforce_segformer_category``) fires inside
                # ``analyze_batch`` on the parsed result.
                kind_hints = [
                    (d.get("kind") if isinstance(d, dict) else None)
                    for d, _b, _m in crops
                ]
                batched_analyses = await self.analyze_batch(
                    crop_bytes_list, language=language, kind_hints=kind_hints, user_gender=eff_gender, model_gender=norm_mg,
                    islamic_outfit_hint=islamic_outfit_hint,
                )
                if batched_analyses and len(batched_analyses) == len(crops):
                    for (d, b, _), ana in zip(crops, batched_analyses):
                        _enforce_pixel_grounded_colors(ana, d, b)
                logger.info(
                    "_analyse_crops batched OK: %d crops in %.1fs (one Gemini call)",
                    len(crops), time.perf_counter() - t0,
                )
            except Exception as exc:  # noqa: BLE001
                logger.warning(
                    "_analyse_crops batched FAILED, falling back to "
                    "per-crop loop: %s",
                    repr(exc)[:240],
                )
                batched_analyses = None

        if batched_analyses is not None and len(batched_analyses) == len(crops):
            results = await self._build_batched_results(crops, batched_analyses, model_gender=norm_mg)
        else:
            sem = asyncio.Semaphore(6)
            results = await asyncio.gather(
                *[
                    self._analyse_one_crop(d, b, m, language, sem, think=think, user_gender=eff_gender, model_gender=norm_mg)
                    for d, b, m in crops
                ]
            )

        items = [r for r in results if r]
        before_drop = len(items)
        items = [r for r in items if not _is_unidentifiable(r.get("analysis"))]
        if len(items) < before_drop:
            logger.info(
                "analyze_outfit: dropped %d unidentifiable item(s)",
                before_drop - len(items),
            )
        harmonize_traditional_islamic_outfit(
            [it["analysis"] for it in items if isinstance(it.get("analysis"), dict)],
            language=language,
            islamic_outfit_hint=islamic_outfit_hint,
        )
        return items

    async def _build_batched_results(
        self,
        crops: list[tuple[dict[str, Any], bytes, str]],
        analyses: list[dict[str, Any]],
        *,
        model_gender: str | None = None,
    ) -> list[dict[str, Any] | None]:
        """Materialise the per-crop result dicts from a batched analyze.

        Mirrors the trailing portion of :meth:`_analyse_one_crop`
        (reconstruction gating, dict shape, base64 crop encoding) so
        downstream callers (the ``/closet/analyze`` endpoint and the
        save flow) see an identical structure regardless of which
        execution path produced it.
        """
        from app.config import settings as _settings

        try:
            from app.services.reconstruction import should_reconstruct
        except Exception:  # noqa: BLE001
            should_reconstruct = None  # type: ignore[assignment]

        norm_mg = resolve_garment_gender(model_gender)
        out: list[dict[str, Any] | None] = []
        for (det, crop_bytes, crop_mime), analysis in zip(crops, analyses):
            if not isinstance(analysis, dict):
                # Defensive: batched parser may have returned a non-dict
                # for one slot — treat as if that slot failed and skip.
                out.append(None)
                continue
            if norm_mg in ("men", "women"):
                analysis["gender"] = norm_mg
            needs_reconstruction = False
            reconstruction_reasons: list[str] = []
            if should_reconstruct is not None:
                try:
                    needs, reasons = should_reconstruct(
                        analysis, det.get("bbox"),
                    )
                    if needs and _settings.DEFER_RECONSTRUCTION_ON_ANALYZE:
                        needs_reconstruction = True
                        reconstruction_reasons = list(reasons)
                except Exception as exc:  # noqa: BLE001
                    logger.warning(
                        "reconstruction gate failed for batched crop "
                        "label=%s: %s",
                        det.get("label"), repr(exc)[:160],
                    )
            fitted_bytes, fitted_mime = _fit_crop_to_card(
                crop_bytes, crop_mime=crop_mime,
            )
            out.append(
                {
                    "label": det.get("label") or "garment",
                    "kind": det.get("kind") or "garment",
                    "bbox": det.get("bbox"),
                    "crop_base64": base64.b64encode(fitted_bytes).decode("ascii"),
                    "crop_mime": fitted_mime,
                    "analysis": analysis,
                    "reconstruction": None,
                    "needs_reconstruction": needs_reconstruction,
                    "reconstruction_reasons": reconstruction_reasons,
                }
            )
        return out

    async def analyze_batch(
        self,
        crops_bytes: list[bytes],
        *,
        language: str | None = None,
        kind_hints: list[str | None] | None = None,
        user_gender: str | None = None,
        model_gender: str | None = None,
        islamic_outfit_hint: bool = False,
    ) -> list[dict[str, Any]]:
        """Patch M18 — Single Gemini call analysing N crops at once.

        Builds one multi-modal request with all N crops attached and
        asks the model to return an N-element JSON array of
        GarmentAnalysis objects, in the same order. Bypasses the
        Emergent LLM-key concurrency-1 throttle that made the per-crop
        loop effectively sequential.

        Raises on any condition where the result can't be trusted
        (network error, missing key, model returned the wrong number
        of items, response wasn't a parseable array). The caller
        (``_analyse_crops``) catches and falls back to the per-crop
        loop, so a batch-level failure never breaks the analyze
        endpoint.

        Notes
        -----
        * Gemma is intentionally not supported here — the Gemma-4
        * fine-tune is single-image only and the Eyes toggle never
          routes batches to it. We always go straight to Gemini.
        * Per-image base64 ``_shrink_for_vision`` keeps the
          request payload bounded; with the default ``max_side=1280``
          a 4-crop request lands at <250 KB pre-base64.
        """
        n = len(crops_bytes)
        if n == 0:
            return []
        if not self.api_key:
            raise RuntimeError(
                "analyze_batch: requires GEMINI_API_KEY"
            )

        eff_gender = resolve_garment_gender(user_gender) or self.user_gender
        norm_mg = resolve_garment_gender(model_gender)

        # streaming paths emit equivalent prompts.
        system_prompt, user_text = _build_batch_prompts(
            n=n, language=language, kind_hints=kind_hints, user_gender=eff_gender, model_gender=norm_mg,
            islamic_outfit_hint=islamic_outfit_hint,
        )

        # Build native google-genai user parts: text first, then each
        # crop as image bytes. Order matches the legacy ImageContent
        # sequence so prompt + numbering semantics stay identical.
        user_parts: list[Any] = [user_text]
        for b in crops_bytes:
            user_parts.append(_shrink_for_vision(b))

        gem = self._get_gemini() if self.api_key else GeminiClient(api_key=settings.GEMINI_API_KEY)
        t0 = time.perf_counter()
        ok = False
        last_err: str | None = None
        try:
            raw = await gem.vision(
                system=system_prompt,
                user_parts=user_parts,
                model=self.crop_model,
                temperature=0.1,
                response_mime_type="application/json",
            )
            ok = True
        except Exception as exc:  # noqa: BLE001
            last_err = repr(exc)
            raise
        finally:
            provider_activity.record(
                "garment-vision-batch",
                ok=ok,
                latency_ms=int((time.perf_counter() - t0) * 1000),
                error=last_err,
                extra={
                    "provider": "gemini",
                    "model": self.crop_model,
                    "batch_size": n,
                },
            )

        parsed = _extract_json(raw or "")
        # Some models wrap arrays in {"items": [...]} or {"results": [...]}.
        if isinstance(parsed, dict):
            for key in ("items", "results", "garments", "analyses"):
                if isinstance(parsed.get(key), list):
                    parsed = parsed[key]
                    break
        if not isinstance(parsed, list):
            raise ValueError(
                f"analyze_batch: expected JSON array of {n}, got "
                f"{type(parsed).__name__}"
            )
        if len(parsed) != n:
            raise ValueError(
                f"analyze_batch: model returned {len(parsed)} items, "
                f"expected exactly {n}"
            )

        # Coerce each entry through the same single-garment normaliser
        # the per-crop path uses so dress_code enums, title fallbacks,
        # provider tags etc. all line up.
        results: list[dict[str, Any]] = []
        for slot_idx, entry in enumerate(parsed):
            try:
                norm = _coerce_single_garment(entry, user_gender=eff_gender, model_gender=norm_mg, language=language)
                if not norm.get("title") and norm.get("name"):
                    norm["title"] = norm["name"]
                if not norm.get("title"):
                    norm["title"] = "Unnamed garment"
                norm = _coerce_enums(norm, user_gender=eff_gender, model_gender=norm_mg)
                if norm_mg in ("men", "women"):
                    norm["gender"] = norm_mg
                # Patch M21 — Layer 2 SegFormer-anchored category
                # enforcement. Applied AFTER ``_coerce_enums`` so we
                # only override values that survived enum coercion.
                if kind_hints and slot_idx < len(kind_hints):
                    _enforce_segformer_category(
                        norm,
                        segformer_kind=kind_hints[slot_idx],
                        label=norm.get("name") or norm.get("title"),
                        language=language,
                    )
                norm["provider_used"] = "gemini"
                norm["model_used"] = self.crop_model
                norm["_batched"] = True
                results.append(norm)
            except Exception as exc:  # noqa: BLE001
                # One bad slot — push a sentinel so the caller's
                # ``_build_batched_results`` can drop it; we don't
                # raise here because that would discard the rest of
                # the (good) batch.
                logger.warning(
                    "analyze_batch: bad entry coerced to empty: %s",
                    repr(exc)[:160],
                )
                results.append({})
        harmonize_traditional_islamic_outfit(
            results,
            language=language,
            islamic_outfit_hint=islamic_outfit_hint,
        )
        return results

    async def analyze_batch_stream(
        self,
        crops_bytes: list[bytes],
        *,
        language: str | None = None,
        kind_hints: list[str | None] | None = None,
        user_gender: str | None = None,
        model_gender: str | None = None,
        islamic_outfit_hint: bool = False,
    ) -> "AsyncIterator[tuple[int, dict[str, Any]]]":
        """Patch M19 — Streaming variant of :meth:`analyze_batch`.

        Yields ``(index, normalised_analysis)`` tuples as Gemini emits
        each complete object in the JSON array, so the caller can push
        per-item results to the frontend as they arrive instead of
        waiting for the full N-element response.
        """
        n = len(crops_bytes)
        if n == 0:
            return
        if not self.api_key:
            raise RuntimeError(
                "analyze_batch_stream: requires GEMINI_API_KEY"
            )

        eff_gender = resolve_garment_gender(user_gender) or self.user_gender
        norm_mg = resolve_garment_gender(model_gender)

        # Native google-genai streaming. Builds the same system prompt /
        # user-text payload that ``analyze_batch`` uses (delegating to
        # :func:`_build_batch_prompts` keeps both batched paths in
        # lock-step), then drives ``client.stream_vision`` for
        # incremental JSON deltas.
        system_prompt, user_text = _build_batch_prompts(
            n=n, language=language, kind_hints=kind_hints, user_gender=eff_gender, model_gender=norm_mg,
            islamic_outfit_hint=islamic_outfit_hint,
        )

        user_parts: list[Any] = [user_text]
        for i, b in enumerate(crops_bytes):
            hint_txt = f" (hint: {kind_hints[i]})" if (kind_hints and i < len(kind_hints) and kind_hints[i]) else ""
            user_parts.append(f"Image {i + 1} of {n} (index [{i}]{hint_txt}):")
            user_parts.append(_shrink_for_vision(b))

        gem = self._get_gemini() if self.api_key else GeminiClient(api_key=settings.GEMINI_API_KEY)

        t0 = time.perf_counter()
        emitted = 0
        ok = False
        last_err: str | None = None
        stream_has_islamic = bool(islamic_outfit_hint)
        try:
            text_buf = ""
            scan_pos = 0
            available_slots = set(range(n))
            incoming_idx = 0
            async for delta in gem.stream_vision(
                system=system_prompt,
                user_parts=user_parts,
                model=self.crop_model,
                temperature=0.2,
                response_mime_type="application/json",
            ):
                if not delta:
                    continue
                text_buf += delta
                new_objs, scan_pos = _scan_complete_json_objects(
                    text_buf, scan_pos,
                )
                for raw_entry in new_objs:
                    slot = _match_batch_entry_to_slot(
                        raw_entry, kind_hints, available_slots, default_idx=incoming_idx
                    )
                    available_slots.discard(slot)
                    incoming_idx += 1
                    try:
                        norm = _coerce_single_garment(raw_entry, user_gender=eff_gender, model_gender=norm_mg, language=language)
                        if not norm.get("title") and norm.get("name"):
                            norm["title"] = norm["name"]
                        if not norm.get("title"):
                            norm["title"] = "Unnamed garment"
                        norm = _coerce_enums(norm, user_gender=eff_gender, model_gender=norm_mg, language=language)
                        if norm_mg in ("men", "women"):
                            norm["gender"] = norm_mg
                        elif not eff_gender and norm.get("gender") in ("men", "women"):
                            eff_gender = norm.get("gender")

                        if kind_hints and slot < len(kind_hints):
                            _enforce_segformer_category(
                                norm,
                                segformer_kind=kind_hints[slot],
                                label=norm.get("name") or norm.get("title"),
                                language=language,
                            )
                        if _is_islamic_attire_item(norm):
                            stream_has_islamic = True
                        if stream_has_islamic:
                            harmonize_traditional_islamic_outfit(
                                [norm],
                                language=language,
                                islamic_outfit_hint=True,
                            )
                        norm["provider_used"] = "gemini"
                        norm["model_used"] = self.crop_model
                        norm["_batched"] = True
                        norm["_streamed"] = True
                    except Exception as exc:  # noqa: BLE001
                        logger.warning(
                            "analyze_batch_stream: dropping bad entry for slot %d: %s",
                            slot, repr(exc)[:160],
                        )
                        norm = {}
                    yield (slot, norm)
                    emitted += 1
            ok = True
        except Exception as exc:  # noqa: BLE001
            last_err = repr(exc)
            raise
        finally:
            provider_activity.record(
                "garment-vision-batch-stream",
                ok=ok,
                latency_ms=int((time.perf_counter() - t0) * 1000),
                error=last_err,
                extra={
                    "provider": "gemini",
                    "model": self.crop_model,
                    "batch_size": n,
                    "emitted": emitted,
                },
            )
        # Emit empty dict for any missing/unassigned slots so caller can run fallback
        for s in sorted(available_slots):
            yield (s, {})
            emitted += 1

    async def analyze_outfit(
        self, image_bytes: bytes, *, max_items: int | None = None,
        language: str | None = None,
        think: bool = False,
        user_gender: str | None = None,
    ) -> list[dict[str, Any]]:
        """End-to-end multi-item pipeline.

        1. Gemini detects bounding boxes for every garment / accessory /
           jewelry piece.
        2. Each bbox is cropped server-side.
        3. Each crop is re-analysed in parallel by Gemini for the rich
           17-field form payload.
        4. Returned entries include the crop (as base64 JPEG) so the
           frontend can render a preview card per item and, when the
           user saves, persist the crop rather than the full outfit
           photo.

        Returns a list of dicts with shape::

            {
              "label": "oxford shirt",
              "kind": "garment",
              "bbox": [ymin, xmin, ymax, xmax],
              "crop_base64": "<base64 jpeg>",
              "crop_mime": "image/jpeg",
              "analysis": { ...GarmentAnalysis fields... }
            }

        When detection fails or yields nothing usable, we gracefully
        degrade to a single-item analysis of the original image.
        """
        eff_gender = resolve_garment_gender(user_gender) or self.user_gender
        # 1) Detect. Soft-fail to single-image analysis on error.
        try:
            detections = await self.detect_items(image_bytes)
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "detect_items failed (%s); falling back to single analysis",
                repr(exc)[:160],
            )
            detections = []

        has_human_wearer = _detect_human_presence(detections)
        photo_model_gender = None
        if has_human_wearer:
            photo_model_gender = await self.detect_model_gender(image_bytes, detections=detections)

        # 2) Fast-path: already-cropped product photo.
        is_single = (
            (not has_human_wearer and len(detections) <= 1)
            or _looks_already_cropped(detections)
        )
        if is_single:
            res = await self._handle_already_cropped(
                image_bytes, detections, language, think=think, user_gender=photo_model_gender or eff_gender,
            )
            if photo_model_gender in ("men", "women"):
                for it in res:
                    if isinstance(it, dict) and "analysis" in it and isinstance(it["analysis"], dict):
                        it["analysis"]["gender"] = photo_model_gender
                        _coerce_enums(it["analysis"], user_gender=eff_gender, model_gender=photo_model_gender)
            return res

        # 3) Filter + cap detections.
        cap = max_items if max_items is not None else self.max_items
        useful = self._filter_useful_detections(detections, cap)
        if not useful:
            single = await self.analyze(
                image_bytes, language=language, think=think, user_gender=photo_model_gender or eff_gender,
            )
            if photo_model_gender in ("men", "women") and isinstance(single, dict):
                single["gender"] = photo_model_gender
                _coerce_enums(single, user_gender=eff_gender, model_gender=photo_model_gender)
            return [
                self._build_fullframe_item(
                    single, image_bytes, defer_matte=settings.AUTO_MATTE_CROPS
                )
            ]

        # 4) Crop (CPU-bound; run on a worker thread).
        raw_crops = await asyncio.to_thread(
            self._bbox_crop_useful, image_bytes, useful,
        )

        # 5) Matte if enabled. Patch 8 (May 2026): when
        # ``settings.DEFER_REMBG_ON_ANALYZE`` is True (default), we
        # skip the synchronous serial rembg pass entirely and return
        # raw JPEG bbox crops. The /closet save endpoint queues the
        # matte as a BackgroundTask per item, identical to the
        # Phase-O.6 single-pass path. This is the dominant win for
        # the analyze latency budget (saves ~10-30s per crop, serial).
        defer_matte = False
        if settings.AUTO_MATTE_CROPS and raw_crops:
            fast_crops = await asyncio.to_thread(_apply_fast_matte, raw_crops)
            crops = []
            for det, cbytes, mime in fast_crops:
                det["defer_matte"] = False
                if mime != "image/png":
                    try:
                        from app.services import background_matting
                        matted = await background_matting.matte_crop(
                            cbytes,
                            category=det.get("category") or det.get("kind"),
                        )
                        if matted:
                            cbytes = matted
                            mime = "image/png"
                    except Exception as exc:
                        logger.info("rembg crop matte failed: %s", exc)
                crops.append((det, cbytes, mime))
        else:
            for det, _, _ in raw_crops:
                det["defer_matte"] = False
            crops = raw_crops

        if not crops:
            # Every crop was rejected (tiny / invalid bbox).
            single = await self.analyze(
                image_bytes, language=language, think=think, user_gender=eff_gender,
            )
            return [
                self._build_fullframe_item(
                    single, image_bytes, defer_matte=settings.AUTO_MATTE_CROPS
                )
            ]

        # 6) Analyse each crop in parallel.
        items = await self._analyse_crops(crops, language, think=think, user_gender=eff_gender, model_gender=photo_model_gender)

        # 7) If every parallel call failed, fall back once.
        if not items:
            single = await self.analyze(image_bytes, think=think, user_gender=photo_model_gender or eff_gender)
            if photo_model_gender in ("men", "women") and isinstance(single, dict):
                single["gender"] = photo_model_gender
                _coerce_enums(single, user_gender=eff_gender, model_gender=photo_model_gender)
            return [
                self._build_fullframe_item(
                    single, image_bytes, defer_matte=settings.AUTO_MATTE_CROPS
                )
            ]

        # Patch 8 marker: flag every item so the /closet save endpoint
        # knows it must queue a rembg BackgroundTask for this crop
        # (the matte was intentionally skipped here to keep the
        # /analyze response under the 30s UX budget).
        if defer_matte:
            for it in items:
                it["defer_matte"] = True

        logger.info(
            "analyze_outfit OK detected=%d analysed=%d labels=%s",
            len(useful),
            len(items),
            [i["label"] for i in items][:8],
        )
        return items

    async def analyze_outfit_stream(
        self,
        image_bytes: bytes,
        *,
        max_items: int | None = None,
        language: str | None = None,
        cutout_only: bool = False,
        user_gender: str | None = None,
        **kwargs: Any,
    ) -> "AsyncIterator[dict[str, Any]]":
        """Streaming end-to-end multi-garment ingestion for a single image.

        Enforces GarmentVision Rule 1 (Multi-Item Single-Prompt Ingestion)
        and Rule 3 (single system prompt sequence) by delegating directly
        to analyze_outfits_stream with a single-image list.
        """
        async for frame in self.analyze_outfits_stream(
            [image_bytes],
            max_items=max_items,
            language=language,
            cutout_only=cutout_only,
            user_gender=user_gender,
            **kwargs,
        ):
            yield frame

    async def _is_single_item(self, image_bytes: bytes) -> bool:
        """Fast pre-check to bypass Owl-ViT for single-item photos."""
        try:
            client = self._get_gemini()
            prompt = (
                "Does this image contain ONLY ONE MAIN GARMENT taking up most of the frame (like a product photo of a single t-shirt or pants), "
                "or does it contain a person wearing MULTIPLE GARMENTS (a full outfit, e.g. a shirt AND pants)? "
                "Reply with exactly one word: 'SINGLE' or 'MULTIPLE'."
            )
            model = getattr(self, "flash_model", "gemini-3.5-flash-lite")
            resp = await client.vision(
                user_parts=[prompt, image_bytes],
                model=model,
                temperature=0.0,
                max_tokens=10,
            )
            return "single" in resp.lower()
        except Exception as exc:
            logger.warning("_is_single_item check failed: %s", repr(exc)[:160])
            return False

    async def _gatekeep_image(self, image_bytes: bytes) -> tuple[int | None, str | None]:
        """Fast pre-check to count garments and determine human model presence and gender.

        Local SegFormer handles detection, segmentation, and human presence in ~100ms.
        Returns (None, None) so downstream relies on local SegFormer and executes
        one unified system prompt for the entire photo batch.
        """
        return None, None

    async def detect_model_gender(
        self,
        image_bytes: bytes,
        detections: list[dict[str, Any]] | None = None,
    ) -> str | None:
        """Determine the apparent gender ('men' or 'women') of the human model in a photo.

        Returns 'men', 'women', or None if no human model is present.
        """
        from .validation import resolve_garment_gender
        if detections is not None and len(detections) <= 1 and not _detect_human_presence(detections):
            return None

        import io
        import asyncio
        from PIL import Image, ImageOps
        small_bytes = None
        try:
            with Image.open(io.BytesIO(image_bytes)) as img:
                img = ImageOps.exif_transpose(img)
                img.thumbnail((512, 512))
                if img.mode != "RGB":
                    img = img.convert("RGB")
                out = io.BytesIO()
                img.save(out, format="JPEG", quality=80)
                small_bytes = out.getvalue()
        except Exception as prep_exc:
            logger.info("detect_model_gender: image prep failed: %s", repr(prep_exc)[:120])

        if self.api_key and small_bytes:
            try:
                client = self._get_gemini()
                system_prompt = (
                    "You are a fashion analyst. Analyze whether a human model or person is visible wearing the outfit in this photo.\n"
                    "If a human model is present, determine their apparent gender ('men' or 'women').\n"
                    "If no human person/model is wearing the clothes (e.g. flat lay, hanger, product-only photo), respond with 'none'."
                )
                schema = {
                    "type": "object",
                    "properties": {
                        "has_human_model": {"type": "boolean"},
                        "model_gender": {"type": "string", "enum": ["men", "women", "none"]},
                    },
                    "required": ["has_human_model", "model_gender"],
                }
                resp = await asyncio.wait_for(
                    client.vision(
                        system=system_prompt,
                        user_parts=["Analyze the wearer's gender.", small_bytes],
                        model=self.detect_model,
                        response_mime_type="application/json",
                        response_schema=schema,
                    ),
                    timeout=10.0,
                )
                parsed = _extract_json(resp or "")
                if isinstance(parsed, dict) and parsed.get("has_human_model"):
                    mg = resolve_garment_gender(parsed.get("model_gender"))
                    if mg in ("men", "women"):
                        logger.info("detect_model_gender (Gemini): detected model_gender=%s", mg)
                        return mg
            except Exception as exc:
                logger.info("detect_model_gender: Gemini check failed: %s", repr(exc)[:120])


        if detections:
            cat_labels = {
                (d.get("label") or d.get("category") or "").lower()
                for d in detections
            }
            if "pants" not in cat_labels and any(k in cat_labels for k in ("skirt",)):
                return "women"

        return None

    async def _detect_unworn_pipeline_mode(
        self,
        image_bytes: bytes,
        detections: list[dict[str, Any]] | None = None,
    ) -> str:
        """Classify an unworn photo (no human wearer detected by SegFormer) into:
        - ``"single"``: ONE standalone garment, ONE pair of shoes, or ONE accessory.
        - ``"multi"``: A human model, person, or dressed mannequin wearing multiple garments.
        - ``"mass"``: TWO OR MORE unworn garments/accessories in the same photo without a human
          wearer (e.g. two pairs of pants and a belt on wall-mounted hooks, clothes hanging on a
          closet rack/rod, a pile of clothes on a bed/floor, or a multi-item unworn cluster).
        """
        if detections and any(d.get("has_human_head") for d in detections):
            return "multi"
        if detections and any(d.get("_unworn_cluster_hint") for d in detections):
            return "mass"

        router_api_key = self.api_key or settings.GEMINI_API_KEY
        if router_api_key:
            try:
                import io
                from PIL import Image, ImageOps

                with Image.open(io.BytesIO(image_bytes)) as img:
                    img = ImageOps.exif_transpose(img)
                    img.thumbnail((512, 512))
                    if img.mode != "RGB":
                        img = img.convert("RGB")
                    out = io.BytesIO()
                    img.save(out, format="JPEG", quality=80)
                    small_bytes = out.getvalue()

                client = self._get_gemini() if self.api_key else GeminiClient(api_key=router_api_key)
                system_prompt = (
                    "You are a fashion vision router. Classify this clothing photo into one of three pipelines:\n"
                    "- 'single': Exactly ONE standalone garment, ONE pair of shoes/boots, ONE pair of gloves/mittens, or ONE accessory (e.g. 1 hoodie, 1 shirt on a hanger, 1 pair of pants laid flat, 1 dress, 1 jacket, 1 pair of boots, or 1 pair of gloves) with no human wearer.\n"
                    "- 'multi': A human model, person, or dressed full-body mannequin wearing an outfit of 2 or more garments.\n"
                    "- 'mass': A cluster of TWO OR MORE unworn garments, shoe pairs, or accessories in the same photo WITHOUT a human wearer — including garments hanging in a closet or on hangers/wall hooks, a rack or shelf of shoes (2+ pairs of shoes), a pile/stack of shirts or clothes, or multiple separate unworn garments arranged on a bed/floor/surface."
                )
                schema = {
                    "type": "object",
                    "properties": {
                        "pipeline": {"type": "string", "enum": ["single", "multi", "mass"]},
                        "garment_count": {"type": "integer"},
                        "has_human_wearer": {"type": "boolean"},
                    },
                    "required": ["pipeline", "garment_count", "has_human_wearer"],
                }
                resp = await asyncio.wait_for(
                    client.vision(
                        system=system_prompt,
                        user_parts=["Classify the capture pipeline for this photo.", small_bytes],
                        model=self.detect_model,
                        response_mime_type="application/json",
                        response_schema=schema,
                    ),
                    timeout=8.0,
                )
                parsed = _extract_json(resp or "")
                if isinstance(parsed, dict):
                    pipe = str(parsed.get("pipeline") or "").strip().lower()
                    g_count = int(parsed.get("garment_count") or 1)
                    has_human = bool(parsed.get("has_human_wearer"))
                    if has_human:
                        return "multi" if g_count >= 2 else "single"
                    if pipe == "mass" or (not has_human and g_count >= 2):
                        logger.info(
                            "_detect_unworn_pipeline_mode: routed unworn multi-item photo to 'mass' (garment_count=%d)",
                            g_count,
                        )
                        return "mass"
                    if pipe in ("single", "multi"):
                        return pipe
            except Exception as exc:
                logger.info("_detect_unworn_pipeline_mode fallback after check: %s", repr(exc)[:140])

        if detections and _detect_human_presence(detections):
            return "multi"
        return "single"

    async def analyze_outfits_stream(
        self,
        images_bytes_list: list[bytes],
        *,
        max_items: int | None = None,
        language: str | None = None,
        cutout_only: bool = False,
        user_gender: str | None = None,
        mode: str | None = None,
        max_reconstructions: int = 100,
        user: dict[str, Any] | None = None,
        wait_for_matte: bool = False,
        **kwargs: Any,
    ) -> "AsyncIterator[dict[str, Any]]":
        """Streaming end-to-end variant that accepts multiple photos with mixed characteristics.
        
        Automatically routes each photo in a batch to one of 3 pipelines:
        - ``"single"``: Single garment flat-lay / hanger analysis (1 garment per photo).
        - ``"multi"``: Multi-garment worn outfit segmentation & analysis (human model / mannequin).
        - ``"mass"``: Cluster of unworn garments (wall hooks, hanging closet rack, floor/bed pile)
          cataloged by Gemini 3.5 Flash + reconstructed into clear studio flat-lays by Nano Banana.
        """
        if not images_bytes_list:
            yield {"type": "done", "count": 0}
            return

        eff_mode = (mode or "auto").strip().lower()
        if eff_mode not in ("auto", "single", "multi", "mass"):
            eff_mode = "auto"
        eff_gender = resolve_garment_gender(user_gender) or self.user_gender

        if eff_mode == "mass" and not cutout_only:
            async for frame in self.analyze_mass_stream(
                images_bytes_list,
                language=language,
                user_gender=eff_gender,
                max_reconstructions=max_reconstructions,
                user=user,
            ):
                yield frame
            return

        logger.info(
            "analyze_outfits_stream: starting stream for %d photo(s), provider=%s, mode=%s",
            len(images_bytes_list),
            self.provider,
            eff_mode,
        )

        cap = 1 if eff_mode == "single" else (max_items if max_items is not None else self.max_items)
        remaining_mass_budget = max(0, int(max_reconstructions or 0)) if not cutout_only else 0
        from app.services.credit_manager import (
            MIN_CLUSTER_RECONSTRUCTION_CREDITS,
            can_use_cluster_pipeline,
            get_available_reconstruction_credits,
            get_user_tier,
        )
        user_tier = get_user_tier(user) if user else ("manager" if remaining_mass_budget > 0 else "free")
        can_use_cluster = (
            can_use_cluster_pipeline(user)
            if user
            else (user_tier in ("manager", "professional") or remaining_mass_budget >= MIN_CLUSTER_RECONSTRUCTION_CREDITS)
        )
        avail_recon_credits = get_available_reconstruction_credits(user) if user else remaining_mass_budget

        # 1. Detect and route each photo sequentially to avoid OOM on large batches
        async def _detect_and_crop(idx: int, img_bytes: bytes) -> tuple[int, list[tuple[dict[str, Any], bytes, str]]]:
            nonlocal remaining_mass_budget
            count = 1 if eff_mode == "single" else None
            photo_model_gender = None
            if eff_mode == "single":
                return idx, [({"bbox": [0, 0, 1000, 1000], "kind": "garment", "label": "garment", "is_single_item": True, "pipeline_mode": "single", "_photo_model_gender": None}, img_bytes, "image/jpeg")]
            try:
                detections = await self.detect_items(img_bytes)
                if not detections:
                    detections = [{"bbox": [0, 0, 1000, 1000], "kind": "garment", "label": "garment"}]
            except Exception as exc:
                logger.warning("analyze_outfits_stream: detect_items failed for idx %d: %s", idx, repr(exc)[:160])
                return idx, [({"bbox": [0, 0, 1000, 1000], "kind": "garment", "label": "garment", "is_single_item": True, "pipeline_mode": "single", "_photo_model_gender": photo_model_gender}, img_bytes, "image/jpeg")]

            try:
                has_human_wearer = _detect_human_presence(detections)
                has_explicit_head = any(bool(d.get("has_human_head")) for d in (detections or []))
                if detections:
                    cat_labels = {
                        (d.get("label") or d.get("category") or "").lower()
                        for d in detections
                    }
                    has_pants = any("pant" in k or "trouser" in k for k in cat_labels)
                    has_fem_cue = any(
                        is_distinctly_feminine_garment(d.get("category"), d.get("label"), d.get("label"))
                        for d in detections
                    ) or (
                        not has_pants and any(k in cat_labels for k in (
                            "skirt", "blouse", "heels", "crop", "halter",
                            "camisole", "slip dress", "peplum", "ruffle",
                            "handbag", "purse", "clutch", "tights", "stockings",
                        ))
                    )
                    has_masc_cue = any(
                        is_distinctly_masculine_garment(d.get("category"), d.get("label"), d.get("label"), name=d.get("label"), full_text=d.get("label"))
                        for d in detections
                    ) or any(k in cat_labels for k in ("boxers", "tuxedo", "kurta", "sherwani", "thobe", "dishdasha")) or any(
                        w in str(d.get("label", "")).lower() for d in detections for w in ("kurta", "sherwani", "thobe", "dishdasha", "tuxedo", "boxer")
                    )
                    if has_human_wearer or len(detections) > 1:
                        if has_masc_cue and not has_fem_cue:
                            photo_model_gender = "men"
                        elif has_fem_cue and not has_masc_cue:
                            photo_model_gender = "women"

                is_footwear_only = bool(
                    detections
                    and not has_human_wearer
                    and all(
                        (d.get("category") or d.get("kind") or "").lower() in ("footwear", "shoes", "sandals", "sneakers", "boots", "floppers", "clogs", "slides")
                        for d in detections
                    )
                )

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

                total_span = (
                    max(d["bbox"][2] for d in detections) - min(d["bbox"][0] for d in detections)
                    if detections else 0
                )
                max_bottom_h = (
                    max((d["bbox"][2] - d["bbox"][0]) for d in bottom_dets)
                    if bottom_dets else 0
                )
                has_multi_body_zones = bool(
                    (total_span >= 550 or has_human_wearer)
                    and (max_bottom_h >= 260 or not bottom_dets or has_human_wearer)
                    and (
                        (top_dets and bottom_dets and min(d["bbox"][0] for d in top_dets) < min(d["bbox"][0] for d in bottom_dets))
                        or (bottom_dets and shoe_dets and min(d["bbox"][0] for d in bottom_dets) < min(d["bbox"][0] for d in shoe_dets))
                        or (top_dets and shoe_dets and min(d["bbox"][0] for d in top_dets) < min(d["bbox"][0] for d in shoe_dets))
                    )
                )

                # Auto-route unworn clusters (wall hooks, closet racks, shoe racks, garment piles) to the Mass pipeline
                unworn_cluster_hint = bool(
                    not has_explicit_head
                    and any(d.get("_unworn_cluster_hint") for d in (detections or []))
                )
                force_multi_from_router = False
                force_single_from_router = False
                if (
                    (not has_human_wearer or not has_explicit_head)
                    and not has_multi_body_zones
                    and not unworn_cluster_hint
                    and eff_mode == "auto"
                    and not cutout_only
                ):
                    routed_pipe = await self._detect_unworn_pipeline_mode(img_bytes, detections=detections)
                    if routed_pipe == "mass":
                        unworn_cluster_hint = True
                        has_human_wearer = False
                        is_footwear_only = False
                    elif routed_pipe == "multi":
                        force_multi_from_router = True
                        has_human_wearer = True
                    elif routed_pipe == "single":
                        if has_human_wearer and len(detections or []) >= 2:
                            force_multi_from_router = True
                        else:
                            force_single_from_router = True
                            has_human_wearer = False
                            has_multi_body_zones = False

                if unworn_cluster_hint and not cutout_only and not can_use_cluster:
                    logger.info(
                        "analyze_outfits_stream: blocking cluster upload for free user (<15 recon credits) on photo idx=%d",
                        idx,
                    )
                    return idx, [(
                        {
                            "_mass_restricted": True,
                            "image_index": idx,
                            "pipeline_mode": "mass",
                            "bbox": [0, 0, 1000, 1000],
                            "kind": "garment",
                            "label": "cluster",
                        },
                        img_bytes,
                        "image/jpeg",
                    )]

                if unworn_cluster_hint and remaining_mass_budget > 0 and not cutout_only:
                    try:
                        per_image_cap = min(15, remaining_mass_budget)
                        mass_entries = await self.analyze_mass_catalog(
                            img_bytes,
                            language=language,
                            user_gender=eff_gender,
                            max_items=per_image_cap,
                        )
                        if mass_entries:
                            mass_crops: list[tuple[dict[str, Any], bytes, str]] = []
                            for entry in mass_entries:
                                if remaining_mass_budget <= 0:
                                    break
                                ref_fitted_bytes, ref_fitted_mime = ensure_transparent_vertical_card(
                                    entry["ref_crop_bytes"],
                                    category=entry["analysis"].get("category"),
                                )
                                entry["initial_crop_b64"] = base64.b64encode(ref_fitted_bytes).decode("ascii")
                                entry["initial_crop_mime"] = ref_fitted_mime
                                mass_det: dict[str, Any] = {
                                    "label": entry["label"],
                                    "kind": entry["kind"],
                                    "category": entry["analysis"].get("category") or "garment",
                                    "bbox": entry["bbox"],
                                    "defer_matte": False,
                                    "is_single_item": False,
                                    "pipeline_mode": "mass",
                                    "_is_mass_slot": True,
                                    "_mass_entry": entry,
                                    "_photo_model_gender": photo_model_gender,
                                }
                                mass_crops.append((mass_det, ref_fitted_bytes, ref_fitted_mime))
                                remaining_mass_budget -= 1
                            if mass_crops:
                                logger.info(
                                    "analyze_outfits_stream: auto-routed photo idx=%d to 'mass' pipeline (%d items cataloged)",
                                    idx, len(mass_crops),
                                )
                                return idx, mass_crops
                    except Exception as mass_exc:
                        logger.warning(
                            "analyze_outfits_stream: auto-routed mass catalog failed for idx=%d (%s); falling back to standard pipeline",
                            idx, repr(mass_exc)[:180],
                        )

                same_zone_or_category = False
                if not has_human_wearer and not has_multi_body_zones and detections and len(detections) <= 4:
                    det_cats = {
                        (d.get("category") or d.get("kind") or "garment").lower()
                        for d in detections
                    }
                    clothing_cats = det_cats & {"top", "bottom", "dress", "outerwear", "footwear"}
                    if len(clothing_cats) <= 1:
                        same_zone_or_category = True
                    elif (bool(top_dets) + bool(bottom_dets) + bool(shoe_dets)) <= 1:
                        same_zone_or_category = True

                is_single = (
                    not has_human_wearer
                    and not has_multi_body_zones
                    and not force_multi_from_router
                    and (
                        (count is not None and count <= 1)
                        or force_single_from_router
                        or is_footwear_only
                        or same_zone_or_category
                        or _looks_already_cropped(detections, count_hint=count)
                    )
                )
                if (count is None or count <= 1 or is_footwear_only) and is_single:
                    if detections:
                        ymin = min(d["bbox"][0] for d in detections)
                        xmin = min(d["bbox"][1] for d in detections)
                        ymax = max(d["bbox"][2] for d in detections)
                        xmax = max(d["bbox"][3] for d in detections)
                        union_bbox = [ymin, xmin, ymax, xmax]
                        best_det = max(
                            detections,
                            key=lambda d: (
                                max(0, d["bbox"][2] - d["bbox"][0])
                                * max(0, d["bbox"][3] - d["bbox"][1])
                            ),
                        )
                    else:
                        union_bbox = [0, 0, 1000, 1000]
                        best_det = {"bbox": union_bbox, "kind": "garment", "label": "garment"}

                    det = {
                        "label": "Shoes" if is_footwear_only else (best_det.get("label") or "garment"),
                        "kind": "footwear" if is_footwear_only else (best_det.get("kind") or "garment"),
                        "category": "footwear" if is_footwear_only else (best_det.get("category") or best_det.get("kind") or "garment"),
                        "bbox": union_bbox,
                        "defer_matte": False,
                        "is_single_item": True,
                        "pipeline_mode": "single",
                        "_photo_model_gender": photo_model_gender,
                        "_raw_image_bytes": img_bytes,
                        "_raw_image_mime": "image/jpeg",
                        "_detections": detections,
                    }
                    return idx, [(det, img_bytes, "image/jpeg")]

                useful = self._filter_useful_detections(detections, cap)
                if not useful:
                    best_det = {"bbox": [0, 0, 1000, 1000], "kind": "garment", "label": "garment"}
                    det = {
                        "label": "garment",
                        "kind": "garment",
                        "category": "garment",
                        "bbox": [0, 0, 1000, 1000],
                        "defer_matte": False,
                        "is_single_item": True,
                        "pipeline_mode": "single",
                        "_photo_model_gender": photo_model_gender,
                        "_raw_image_bytes": img_bytes,
                        "_raw_image_mime": "image/jpeg",
                        "_detections": detections,
                    }
                    return idx, [(det, img_bytes, "image/jpeg")]

                has_human = _detect_human_presence(detections)
                is_single = (count is None or count <= 1) and len(useful) <= 1 and not has_human
                for d in useful:
                    d["is_single_item"] = is_single
                    d["pipeline_mode"] = "single" if is_single else "multi"
                    d["_photo_model_gender"] = photo_model_gender

                raw_crops = await asyncio.to_thread(
                    self._bbox_crop_useful, img_bytes, useful, is_single_item=is_single
                )

                for i_c, (det, cbytes, mime) in enumerate(raw_crops):
                    det["defer_matte"] = False
                    det["is_single_item"] = is_single
                    det["pipeline_mode"] = "single" if is_single else "multi"
                    det["_photo_model_gender"] = photo_model_gender
                    det["_raw_image_bytes"] = cbytes
                    det["_raw_image_mime"] = "image/jpeg"
                    det["_detections"] = detections
                return idx, raw_crops

            except Exception as exc:
                logger.warning("analyze_outfits_stream: crop/matte failed for idx %d: %s", idx, repr(exc)[:160])
                return idx, [({"bbox": [0, 0, 1000, 1000], "kind": "garment", "label": "garment", "is_single_item": True, "pipeline_mode": "single", "_photo_model_gender": photo_model_gender, "_detections": None}, img_bytes, "image/jpeg")]

        # 1. Detect on all photos sequentially to avoid OOM on large batches
        import gc
        results = []
        for i, b in enumerate(images_bytes_list):
            res = await _detect_and_crop(i, b)
            results.append(res)
            gc.collect()

        # Flatten crops and keep track of image indices
        flat_crops: list[tuple[int, dict[str, Any], bytes, str]] = []
        mass_restricted_indices: list[int] = []
        for idx, crops in results:
            for det, c_bytes, c_mime in crops:
                if det.get("_mass_restricted"):
                    mass_restricted_indices.append(idx)
                else:
                    flat_crops.append((idx, det, c_bytes, c_mime))
        if (
            len(flat_crops) == 1
            and not flat_crops[0][1].get("_is_mass_slot")
            and not flat_crops[0][1].get("has_human_head")
            and flat_crops[0][1].get("is_single_item") is not False
        ):
            flat_crops[0][1]["is_single_item"] = True
            flat_crops[0][1]["pipeline_mode"] = "single"
        del results
        gc.collect()

        for r_idx in mass_restricted_indices:
            yield {
                "type": "mass_restricted",
                "image_index": r_idx,
                "code": "mass_pipeline_tier_restricted",
                "i18n_key": "addItem.pipeline.massClusterFreeBlocked",
                "required_credits": MIN_CLUSTER_RECONSTRUCTION_CREDITS,
                "available_credits": avail_recon_credits,
                "message": (
                    f"Cluster garment uploading (garments hanging in a closet, on hangers, on a shoe rack, or in a pile) "
                    f"uses Nano Banana AI studio reconstruction and requires a Manager or Professional plan, or at least "
                    f"{MIN_CLUSTER_RECONSTRUCTION_CREDITS} AI reconstruction credits on the Free plan. "
                    f"Purchase an AI credit pack or upgrade your plan to unlock Cluster Upload."
                ),
            }

        if not flat_crops:
            if mass_restricted_indices:
                yield {
                    "type": "done",
                    "count": 0,
                    "reconstructed_count": 0,
                    "mass_restricted_count": len(mass_restricted_indices),
                }
                return
            yield {
                "type": "error",
                "status": 422,
                "message": (
                    "We couldn't identify any garments in the provided photos. "
                    "Please try clearer, well-lit shots."
                ),
            }
            return

        # Emit the unified detect frame FIRST across all routed pipelines (single, multi, mass)
        items_meta = []
        for slot_i, (idx, d, crop_b, crop_m) in enumerate(flat_crops):
            if d.get("_is_mass_slot") and d.get("_mass_entry"):
                entry = d["_mass_entry"]
                items_meta.append({
                    "index": slot_i,
                    "image_index": idx,
                    "label": d.get("label") or "garment",
                    "kind": d.get("kind") or "garment",
                    "bbox": d.get("bbox"),
                    "crop_base64": entry.get("initial_crop_b64") or base64.b64encode(crop_b).decode("ascii"),
                    "crop_mime": entry.get("initial_crop_mime") or crop_m,
                    "defer_matte": False,
                    "pipeline_mode": "mass",
                })
            else:
                fitted_b, fitted_m = _fit_crop_to_card(crop_b, crop_mime=crop_m)
                items_meta.append({
                    "index": slot_i,
                    "image_index": idx,
                    "label": d.get("label") or "garment",
                    "kind": d.get("kind") or "garment",
                    "bbox": d.get("bbox"),
                    "crop_base64": base64.b64encode(fitted_b).decode("ascii"),
                    "crop_mime": fitted_m,
                    "defer_matte": d.get("defer_matte", False),
                    "pipeline_mode": d.get("pipeline_mode") or ("single" if d.get("is_single_item") else "multi"),
                })
        yield {"type": "detect", "count": len(flat_crops), "items_meta": items_meta}

        standard_slots: list[tuple[int, int, dict[str, Any], bytes, str]] = []
        mass_slots: list[tuple[int, int, dict[str, Any], bytes, str]] = []
        for slot_idx, (image_idx, det, c_bytes, c_mime) in enumerate(flat_crops):
            if det.get("_is_mass_slot"):
                mass_slots.append((slot_idx, image_idx, det, c_bytes, c_mime))
            else:
                standard_slots.append((slot_idx, image_idx, det, c_bytes, c_mime))

        frame_queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        matted_events = [asyncio.Event() for _ in range(len(flat_crops))]
        for slot_idx, _, _, _, _ in mass_slots:
            matted_events[slot_idx].set()
        matted_cutouts: dict[int, tuple[bytes, str]] = {}
        matte_wait_timeout = 45.0 if wait_for_matte else 4.0

        async def _resolve_slot_crop(
            slot_idx: int,
            raw_bytes: bytes,
            raw_mime: str,
        ) -> tuple[str, str, bool, bool]:
            """Wait for slot matting and return (crop_b64, crop_mime, is_matted, defer_matte).

            Never falls back to pre-fitted PNGs when matting timed out or failed;
            uses the raw JPEG with defer_matte=True so downstream save paths run
            post-save background matting instead of mistaking a padded JPEG for a cutout.
            """
            if settings.AUTO_MATTE_CROPS and not matted_events[slot_idx].is_set():
                try:
                    await asyncio.wait_for(
                        matted_events[slot_idx].wait(),
                        timeout=matte_wait_timeout,
                    )
                except (asyncio.TimeoutError, Exception):
                    pass

            m_res = matted_cutouts.get(slot_idx)
            if m_res:
                return (
                    base64.b64encode(m_res[0]).decode("ascii"),
                    m_res[1],
                    True,
                    False,
                )
            return (
                base64.b64encode(raw_bytes).decode("ascii"),
                raw_mime or "image/jpeg",
                False,
                bool(settings.AUTO_MATTE_CROPS),
            )

        async def _matte_worker() -> None:
            try:
                if not settings.AUTO_MATTE_CROPS or not standard_slots:
                    for slot_idx, _, _, _, _ in standard_slots:
                        matted_events[slot_idx].set()
                    return

                for slot_idx, image_idx, det, c_bytes, c_mime in standard_slots:
                    try:
                        matted = None
                        if det.get("is_single_item"):
                            matted = await self._whole_image_matte(
                                c_bytes, detections=det.get("_detections")
                            )
                        else:
                            mc = await self._matte_crops([(det, c_bytes, c_mime)])
                            if mc and mc[0][1] and mc[0][2] == "image/png":
                                matted = mc[0][1]

                        if matted:
                            fitted_b, fitted_m = _fit_crop_to_card(matted, crop_mime="image/png")
                            matted_cutouts[slot_idx] = (fitted_b, fitted_m)
                            await frame_queue.put({
                                "type": "matte",
                                "index": slot_idx,
                                "image_index": image_idx,
                                "crop_base64": base64.b64encode(fitted_b).decode("ascii"),
                                "crop_mime": fitted_m,
                            })
                    except Exception as m_exc:
                        logger.warning(
                            "analyze_outfits_stream: matting failed for slot %d: %s",
                            slot_idx, repr(m_exc)[:160],
                        )
                    finally:
                        matted_events[slot_idx].set()
            except Exception as fatal_m_exc:
                logger.error("analyze_outfits_stream: _matte_worker fatal error: %s", fatal_m_exc)
                for slot_idx, _, _, _, _ in standard_slots:
                    matted_events[slot_idx].set()

        async def _vlm_worker() -> None:
            if not standard_slots:
                return
            try:
                from app.config import settings as _settings
                try:
                    from app.services import eyes_override as _eyes_override
                    active_provider = (
                        self.provider if self.provider in ("gemma", "gemini")
                        else await _eyes_override.get_active_provider()
                    ).lower()
                except Exception:
                    active_provider = (self.provider or "gemini").lower()

                try:
                    from app.services.reconstruction import should_reconstruct
                except Exception:
                    should_reconstruct = None  # type: ignore[assignment]

                photo_model_genders: dict[int, str] = {}
                from collections import defaultdict
                photo_fem_cues: dict[int, list[str]] = defaultdict(list)
                photo_masc_cues: dict[int, list[str]] = defaultdict(list)
                photo_has_model: dict[int, bool] = defaultdict(bool)
                photo_has_pants: dict[int, bool] = defaultdict(bool)

                for slot_idx, image_idx, det, c_bytes, c_mime in standard_slots:
                    lbl = (det.get("label") or "").lower()
                    cat = (det.get("category") or det.get("kind") or "").lower()
                    if "pant" in lbl or "pant" in cat or "trouser" in lbl:
                        photo_has_pants[image_idx] = True

                for slot_idx, image_idx, det, c_bytes, c_mime in standard_slots:
                    has_human = bool(
                        det.get("has_human_head")
                        or det.get("has_human_skin")
                        or det.get("_photo_model_gender") in ("women", "men")
                    )
                    if has_human:
                        photo_has_model[image_idx] = True

                    if det.get("_photo_model_gender") == "women":
                        photo_fem_cues[image_idx].append("det_women")
                    elif det.get("_photo_model_gender") == "men":
                        photo_masc_cues[image_idx].append("det_men")

                    lbl = (det.get("label") or "").lower()
                    cat = (det.get("category") or det.get("kind") or "").lower()
                    has_pants = photo_has_pants.get(image_idx, False)
                    if is_distinctly_feminine_garment(cat, lbl, lbl) or (not has_pants and any(w in f"{cat} {lbl}" for w in ("skirt", "heels", "blouse", "tights", "stockings"))):
                        photo_fem_cues[image_idx].append("fem_garment")
                    elif is_distinctly_masculine_garment(cat, lbl, lbl) or any(w in f"{cat} {lbl}" for w in ("boxers", "tuxedo", "sherwani", "thobe")):
                        photo_masc_cues[image_idx].append("masc_garment")

                all_img_indices = set(image_idx for _, image_idx, _, _, _ in standard_slots)
                for img_i in all_img_indices:
                    if photo_has_model.get(img_i) or len([c for c in standard_slots if c[1] == img_i]) > 1:
                        if photo_masc_cues.get(img_i) and not photo_fem_cues.get(img_i):
                            photo_model_genders[img_i] = "men"
                        elif photo_fem_cues.get(img_i) and not photo_masc_cues.get(img_i):
                            photo_model_genders[img_i] = "women"

                if active_provider in ("gemma", "dressapp") and settings.EYES_GEMMA_SPACE_URL:
                    batch_system_prompt = _build_system_prompt(one_pass=False, provider="gemma", user_gender=eff_gender)

                    for slot_idx, image_idx, det, c_bytes, c_mime in standard_slots:
                        item_mg = photo_model_genders.get(image_idx) or det.get("_photo_model_gender")
                        vlm_crop_bytes = _prepare_vlm_crop_and_color_stats(c_bytes, det)
                        shrunk = _shrink_for_vision(vlm_crop_bytes)
                        b64 = base64.b64encode(shrunk).decode("ascii")
                        assembled: dict[str, Any] = {}
                        import uuid
                        request_id = str(uuid.uuid4())
                        gemma_failed = False
                        try:
                            async for grp_name, grp_fields, partial in call_gemma_space_stream_attributes(
                                image_b64_jpeg=b64,
                                language=language,
                                segformer_label=det.get("label"),
                                segformer_category=det.get("category"),
                                request_id=request_id,
                                id_slot=slot_idx,
                                is_single_item=det.get("is_single_item", False),
                                user_gender=item_mg or eff_gender,
                                model_gender=item_mg,
                                system_prompt=batch_system_prompt,
                                dominant_color_hint=det.get("_dominant_color_hint"),
                            ):
                                if "fabric_materials" in partial:
                                    from .validation import sanitize_fabric_materials
                                    partial["fabric_materials"] = sanitize_fabric_materials(
                                        partial["fabric_materials"],
                                        category=assembled.get("category") or det.get("category"),
                                        sub_category=assembled.get("sub_category") or det.get("label"),
                                        item_type=assembled.get("item_type"),
                                        full_text=f"{assembled.get('name', '')} {assembled.get('title', '')} {det.get('label', '')}",
                                    )
                                _enforce_pixel_grounded_colors(partial, det, c_bytes)
                                assembled.update(partial)
                                if partial:
                                    await frame_queue.put({
                                        "type": "field",
                                        "index": slot_idx,
                                        "image_index": image_idx,
                                        "group": grp_name,
                                        "fields": partial,
                                    })
                        except Exception as gemma_exc:
                            logger.warning(
                                "Gemma stream attributes failed for slot %d: %s; falling back to Gemini",
                                slot_idx, repr(gemma_exc)[:160],
                            )
                            gemma_failed = True

                        if gemma_failed or not assembled or len(assembled) < 2:
                            try:
                                gem_analysis = await self.analyze(
                                    vlm_crop_bytes, language=language, think=False, provider="gemini", user_gender=item_mg or eff_gender,
                                )
                                if isinstance(gem_analysis, dict) and gem_analysis:
                                    assembled = gem_analysis
                            except Exception as gem_exc:
                                logger.error("Gemini fallback also failed for slot %d: %s", slot_idx, gem_exc)

                        if not assembled.get("category"):
                            assembled["category"] = _map_detection_category(det.get("category") or det.get("kind"))
                        if not assembled.get("sub_category") and not assembled.get("item_type"):
                            fallback_type = (det.get("label") or det.get("kind") or "garment").lower()
                            assembled["item_type"] = fallback_type
                            assembled["sub_category"] = fallback_type.capitalize()
                        if not assembled.get("title") and (det.get("label") or det.get("kind")):
                            assembled["title"] = (det.get("label") or det.get("kind")).capitalize()

                        llm_mg = resolve_garment_gender(assembled.get("model_gender"))
                        llm_g = resolve_garment_gender(assembled.get("gender"))
                        item_display_name = assembled.get("title") or assembled.get("name")
                        full_txt = f"{item_display_name or ''} {assembled.get('caption', '')}"
                        is_masc = is_distinctly_masculine_garment(
                            assembled.get("category"), assembled.get("sub_category"), assembled.get("item_type"),
                            name=item_display_name, full_text=full_txt,
                        )
                        is_fem = is_distinctly_feminine_garment(
                            assembled.get("category"), assembled.get("sub_category"), assembled.get("item_type"),
                            name=item_display_name, full_text=full_txt,
                            pattern=assembled.get("pattern"),
                        )
                        if llm_mg in ("men", "women"):
                            model_g = llm_mg
                            photo_model_genders[image_idx] = llm_mg
                        elif is_masc or (llm_g == "men" and not is_fem):
                            model_g = "men"
                            photo_model_genders[image_idx] = "men"
                        elif is_fem or (llm_g == "women" and not is_masc):
                            model_g = "women"
                            photo_model_genders[image_idx] = "women"
                        elif photo_model_genders.get(image_idx):
                            model_g = photo_model_genders[image_idx]
                        else:
                            model_g = item_mg

                        if model_g in ("men", "women"):
                            assembled["model_gender"] = model_g
                            assembled["gender"] = model_g
                            photo_model_genders[image_idx] = model_g

                        assembled.setdefault("condition", "used")
                        assembled.setdefault("quality_tier", "good")
                        assembled.setdefault("price_tier", "mid")
                        assembled.setdefault("fit_style", "regular")
                        from .validation import sanitize_fabric_materials
                        assembled["fabric_materials"] = sanitize_fabric_materials(
                            assembled.get("fabric_materials"),
                            category=assembled.get("category") or det.get("category"),
                            sub_category=assembled.get("sub_category") or det.get("label"),
                            item_type=assembled.get("item_type"),
                            full_text=f"{assembled.get('name', '')} {assembled.get('title', '')} {assembled.get('caption', '')} {det.get('label', '')}",
                        )
                        if not assembled.get("care_instructions"):
                            assembled["care_instructions"] = ["Machine wash cold", "Line dry"]

                        analysis = _coerce_single_garment(assembled, user_gender=eff_gender, model_gender=model_g, language=language)
                        if not analysis.get("title") and analysis.get("name"):
                            analysis["title"] = analysis["name"]
                        if not analysis.get("title"):
                            analysis["title"] = "Unnamed garment"
                        analysis = _coerce_enums(analysis, user_gender=eff_gender, model_gender=model_g)
                        if model_g in ("men", "women"):
                            analysis["gender"] = model_g
                        _enforce_segformer_category(
                            analysis,
                            segformer_kind=det.get("kind") or det.get("category"),
                            label=det.get("label"),
                            is_single_item=det.get("is_single_item", False),
                            language=language,
                        )
                        _enforce_pixel_grounded_colors(analysis, det, c_bytes)
                        analysis["provider_used"] = assembled.get("provider_used", "gemma")
                        analysis["model_used"] = assembled.get("model_used", "gemma-4-e2b-q4_k_m")

                        if is_cluster_or_rack_analysis(analysis):
                            if not can_use_cluster:
                                logger.info("analyze_outfits_stream: blocking cluster/rack upload for free user at slot %d (%s)", slot_idx, analysis.get("title"))
                                await frame_queue.put({
                                    "type": "mass_restricted",
                                    "image_index": image_idx,
                                    "code": "mass_pipeline_tier_restricted",
                                    "i18n_key": "addItem.pipeline.massClusterFreeBlocked",
                                    "required_credits": MIN_CLUSTER_RECONSTRUCTION_CREDITS,
                                    "available_credits": avail_recon_credits,
                                    "message": (
                                        f"Cluster garment uploading (garments hanging in a closet, on hangers, on a shoe rack, or in a pile) "
                                        f"uses Nano Banana AI studio reconstruction and requires a Manager or Professional plan, or at least "
                                        f"{MIN_CLUSTER_RECONSTRUCTION_CREDITS} AI reconstruction credits on the Free plan."
                                    ),
                                })
                                continue
                            else:
                                logger.info("analyze_outfits_stream: skipping clothes rack fixture at slot %d (%s)", slot_idx, analysis.get("title"))
                                await frame_queue.put({
                                    "type": "item_skip",
                                    "index": slot_idx,
                                    "image_index": image_idx,
                                    "reason": "non_clothing",
                                })
                                continue

                        if _is_unidentifiable(analysis):
                            logger.info("analyze_outfits_stream: skipping unidentifiable/non-clothing item at slot %d (%s)", slot_idx, analysis.get("title"))
                            await frame_queue.put({
                                "type": "item_skip",
                                "index": slot_idx,
                                "image_index": image_idx,
                                "reason": "non_clothing",
                            })
                            continue

                        needs_reconstruction = False
                        reasons: list[str] = []
                        if should_reconstruct is not None:
                            try:
                                needs, raw_reasons = should_reconstruct(analysis, det.get("bbox"))
                                if needs and _settings.DEFER_RECONSTRUCTION_ON_ANALYZE:
                                    needs_reconstruction = True
                                    reasons = list(raw_reasons)
                            except Exception:
                                pass

                        await frame_queue.put({
                            "type": "field",
                            "index": slot_idx,
                            "image_index": image_idx,
                            "group": "category",
                            "fields": {
                                "category": analysis.get("category"),
                                "sub_category": analysis.get("sub_category"),
                                "item_type": analysis.get("item_type"),
                                "title": analysis.get("title"),
                            },
                        })

                        crop_b64, crop_mime, is_matted, defer_matte = await _resolve_slot_crop(
                            slot_idx, c_bytes, c_mime,
                        )

                        await frame_queue.put({
                            "type": "item",
                            "index": slot_idx,
                            "image_index": image_idx,
                            "analysis": analysis,
                            "crop_base64": crop_b64,
                            "crop_mime": crop_mime,
                            "matted": is_matted,
                            "defer_matte": defer_matte,
                            "label": analysis.get("sub_category") or analysis.get("item_type"),
                            "needs_reconstruction": needs_reconstruction,
                            "reconstruction_reasons": reasons,
                        })

                else:
                    # ── Gemini batched path (single system prompt for whole batch) ──
                    if len(standard_slots) == 1:
                        slot_idx, image_idx, det, c_bytes, c_mime = standard_slots[0]
                        item_mg = det.get("_photo_model_gender")
                        raw_for_vision = _prepare_vlm_crop_and_color_stats(c_bytes, det)
                        try:
                            analysis = await self.analyze(
                                raw_for_vision, language=language, think=False, user_gender=item_mg or eff_gender
                            )
                            if isinstance(analysis, dict):
                                _enforce_segformer_category(
                                    analysis,
                                    segformer_kind=det.get("kind") or det.get("category"),
                                    label=det.get("label"),
                                    is_single_item=det.get("is_single_item", False),
                                    language=language,
                                )
                                _enforce_pixel_grounded_colors(analysis, det, c_bytes)
                                if not analysis.get("title") and analysis.get("name"):
                                    analysis["title"] = analysis["name"]
                                if not analysis.get("title") and (det.get("label") or det.get("kind")):
                                    analysis["title"] = (det.get("label") or det.get("kind")).capitalize()
                                if not analysis.get("item_type") and not analysis.get("sub_category"):
                                    fallback_type = (det.get("label") or det.get("kind") or "garment").lower()
                                    analysis["item_type"] = fallback_type
                                    analysis["sub_category"] = fallback_type.capitalize()
                                llm_mg = resolve_garment_gender(analysis.get("model_gender"))
                                llm_g = resolve_garment_gender(analysis.get("gender"))
                                item_display_name = analysis.get("title") or analysis.get("name")
                                full_txt = f"{item_display_name or ''} {analysis.get('caption', '')}"
                                is_masc = is_distinctly_masculine_garment(
                                    analysis.get("category"), analysis.get("sub_category"), analysis.get("item_type"),
                                    name=item_display_name, full_text=full_txt,
                                )
                                is_fem = is_distinctly_feminine_garment(
                                    analysis.get("category"), analysis.get("sub_category"), analysis.get("item_type"),
                                    name=item_display_name, full_text=full_txt,
                                    pattern=analysis.get("pattern"),
                                )
                                if llm_mg in ("men", "women"):
                                    item_mg = llm_mg
                                    photo_model_genders[image_idx] = llm_mg
                                elif is_masc or (llm_g == "men" and not is_fem):
                                    item_mg = "men"
                                    photo_model_genders[image_idx] = "men"
                                elif is_fem or (llm_g == "women" and not is_masc):
                                    item_mg = "women"
                                    photo_model_genders[image_idx] = "women"
                                elif photo_model_genders.get(image_idx):
                                    item_mg = photo_model_genders[image_idx]

                                if item_mg in ("men", "women"):
                                    analysis["gender"] = item_mg
                                    analysis["model_gender"] = item_mg
                                analysis = _coerce_single_garment(analysis, user_gender=eff_gender, model_gender=item_mg, language=language)
                                analysis = _coerce_enums(analysis, user_gender=eff_gender, model_gender=item_mg)
                                _enforce_pixel_grounded_colors(analysis, det, c_bytes)
                                if item_mg in ("men", "women"):
                                    analysis["gender"] = item_mg
                        except Exception as exc:
                            err_str = str(exc)
                            is_quota = (
                                "RESOURCE_EXHAUSTED" in err_str
                                or "429" in err_str
                                or "quota" in err_str.lower()
                                or "spending cap" in err_str.lower()
                            )
                            analysis = None
                            if is_quota and settings.EYES_GEMMA_SPACE_URL:
                                logger.warning(
                                    "Stream crop analysis hit quota on slot %d (%s); falling back to Gemma Eyes",
                                    slot_idx, repr(exc)[:160],
                                )
                                try:
                                    analysis = await self.analyze(
                                        raw_for_vision, language=language, think=False, provider="gemma", user_gender=item_mg or eff_gender
                                    )
                                    if isinstance(analysis, dict):
                                        _enforce_pixel_grounded_colors(analysis, det, c_bytes)
                                except Exception as fallback_exc:
                                    logger.error("Gemma fallback also failed for slot %d: %s", slot_idx, fallback_exc)
                            if not analysis:
                                if (
                                    "API_KEY_SERVICE_BLOCKED" in err_str
                                    or "PERMISSION_DENIED" in err_str
                                    or "API_KEY_INVALID" in err_str
                                ):
                                    raise
                                analysis = {
                                    "category": _map_detection_category(det.get("category") or det.get("kind")),
                                    "sub_category": (det.get("label") or det.get("kind") or "T-Shirt").capitalize(),
                                    "item_type": (det.get("label") or det.get("kind") or "T-Shirt").capitalize(),
                                    "title": (det.get("label") or det.get("kind") or "Garment").capitalize(),
                                    "caption": "Garment detected from photo upload.",
                                    "gender": item_mg or eff_gender or "unisex",
                                }

                        needs_reconstruction = False
                        reasons: list[str] = []
                        if should_reconstruct is not None:
                            try:
                                needs, raw_reasons = should_reconstruct(
                                    analysis, det.get("bbox")
                                )
                                if needs and _settings.DEFER_RECONSTRUCTION_ON_ANALYZE:
                                    needs_reconstruction = True
                                    reasons = list(raw_reasons)
                            except Exception as exc:  # noqa: BLE001
                                logger.warning(
                                    "reconstruction gate failed slot=%d: %s",
                                    slot_idx, repr(exc)[:160],
                                )

                        if is_cluster_or_rack_analysis(analysis):
                            if not can_use_cluster:
                                logger.info("analyze_outfits_stream: blocking cluster/rack upload for free user at slot %d (%s)", slot_idx, analysis.get("title"))
                                await frame_queue.put({
                                    "type": "mass_restricted",
                                    "image_index": image_idx,
                                    "code": "mass_pipeline_tier_restricted",
                                    "i18n_key": "addItem.pipeline.massClusterFreeBlocked",
                                    "required_credits": MIN_CLUSTER_RECONSTRUCTION_CREDITS,
                                    "available_credits": avail_recon_credits,
                                    "message": (
                                        f"Cluster garment uploading (garments hanging in a closet, on hangers, on a shoe rack, or in a pile) "
                                        f"uses Nano Banana AI studio reconstruction and requires a Manager or Professional plan, or at least "
                                        f"{MIN_CLUSTER_RECONSTRUCTION_CREDITS} AI reconstruction credits on the Free plan."
                                    ),
                                })
                                return
                            else:
                                logger.info("analyze_outfits_stream: skipping clothes rack fixture at slot %d (%s)", slot_idx, analysis.get("title"))
                                await frame_queue.put({
                                    "type": "item_skip",
                                    "index": slot_idx,
                                    "image_index": image_idx,
                                    "reason": "non_clothing",
                                })
                                return

                        if _is_unidentifiable(analysis):
                            logger.info("analyze_outfits_stream: skipping unidentifiable/non-clothing item at slot %d (%s)", slot_idx, analysis.get("title"))
                            await frame_queue.put({
                                "type": "item_skip",
                                "index": slot_idx,
                                "image_index": image_idx,
                                "reason": "non_clothing",
                            })
                            return

                        crop_b64, crop_mime, is_matted, defer_matte = await _resolve_slot_crop(
                            slot_idx, c_bytes, c_mime,
                        )

                        await frame_queue.put({
                            "type": "item",
                            "index": slot_idx,
                            "image_index": image_idx,
                            "analysis": analysis,
                            "crop_base64": crop_b64,
                            "crop_mime": crop_mime,
                            "matted": is_matted,
                            "defer_matte": defer_matte,
                            "label": analysis.get("sub_category") or analysis.get("item_type"),
                            "needs_reconstruction": needs_reconstruction,
                            "reconstruction_reasons": reasons,
                        })

                    else:
                        CHUNK_SIZE = max(30, len(standard_slots))
                        for chunk_start in range(0, len(standard_slots), CHUNK_SIZE):
                            chunk_crops = standard_slots[chunk_start : chunk_start + CHUNK_SIZE]
                            chunk_bytes = [_prepare_vlm_crop_and_color_stats(c[3], c[2]) for c in chunk_crops]
                            chunk_hints = [
                                None if c[2].get("is_single_item") else (c[2].get("kind") or c[2].get("category") or c[2].get("label"))
                                for c in chunk_crops
                            ]
                            photo_ids = {c[1] for c in chunk_crops}
                            chunk_mgs = {photo_model_genders.get(c[1]) or c[2].get("_photo_model_gender") for c in chunk_crops if (photo_model_genders.get(c[1]) or c[2].get("_photo_model_gender"))}
                            if len(photo_ids) == 1 and len(chunk_mgs) == 1:
                                chunk_mg = next(iter(chunk_mgs))
                            else:
                                chunk_mg = None

                            chunk_emitted: set[int] = set()
                            try:
                                logger.info(
                                    "analyze_outfits_stream: running unified batch Gemini stream for %d crops (chunk [%d..%d]) with 1 system prompt, chunk_mg=%s",
                                    len(chunk_crops), chunk_start, chunk_start + len(chunk_crops), chunk_mg,
                                )
                                batch_kwargs: dict[str, Any] = {
                                    "language": language,
                                    "kind_hints": chunk_hints,
                                    "user_gender": eff_gender,
                                    "islamic_outfit_hint": _has_draped_headwear_dress_outfit(
                                        [c[2] for c in chunk_crops if isinstance(c[2], dict)]
                                    ),
                                }
                                if chunk_mg is not None:
                                    batch_kwargs["model_gender"] = chunk_mg
                                async for local_idx, analysis in self.analyze_batch_stream(
                                    chunk_bytes,
                                    **batch_kwargs,
                                ):
                                    if local_idx < 0 or local_idx >= len(chunk_crops):
                                        continue
                                    slot_idx, image_idx, det, c_bytes, c_mime = chunk_crops[local_idx]
                                    chunk_emitted.add(local_idx)
                                    item_mg = photo_model_genders.get(image_idx) or det.get("_photo_model_gender") or chunk_mg

                                    if not analysis or not isinstance(analysis, dict) or not (
                                        analysis.get("category") or analysis.get("sub_category") or analysis.get("item_type")
                                    ):
                                        try:
                                            raw_fb = _prepare_vlm_crop_and_color_stats(c_bytes, det)
                                            fb = await self.analyze(
                                                raw_fb, language=language, think=False, user_gender=item_mg or eff_gender
                                            )
                                            if isinstance(fb, dict) and fb:
                                                analysis = fb
                                        except Exception:
                                            analysis = {
                                                "category": _map_detection_category(det.get("category") or det.get("kind")),
                                                "sub_category": (det.get("label") or det.get("kind") or "T-Shirt").capitalize(),
                                                "item_type": (det.get("label") or det.get("kind") or "T-Shirt").capitalize(),
                                                "title": (det.get("label") or det.get("kind") or "Garment").capitalize(),
                                                "caption": "Garment detected from photo upload.",
                                                "gender": item_mg or eff_gender or "unisex",
                                            }

                                    _enforce_segformer_category(
                                        analysis,
                                        segformer_kind=det.get("kind") or det.get("category"),
                                        label=det.get("label"),
                                        is_single_item=det.get("is_single_item", False),
                                        language=language,
                                    )
                                    _enforce_pixel_grounded_colors(analysis, det, c_bytes)
                                    if not analysis.get("title") and analysis.get("name"):
                                        analysis["title"] = analysis["name"]
                                    if not analysis.get("title") and (det.get("label") or det.get("kind")):
                                        analysis["title"] = (det.get("label") or det.get("kind")).capitalize()
                                    if not analysis.get("item_type") and not analysis.get("sub_category"):
                                        fallback_type = (det.get("label") or det.get("kind") or "garment").lower()
                                        analysis["item_type"] = fallback_type
                                        analysis["sub_category"] = fallback_type.capitalize()

                                    llm_mg = resolve_garment_gender(analysis.get("model_gender"))
                                    llm_g = resolve_garment_gender(analysis.get("gender"))
                                    item_display_name = analysis.get("title") or analysis.get("name")
                                    full_txt = f"{item_display_name or ''} {analysis.get('caption', '')}"
                                    is_masc = is_distinctly_masculine_garment(
                                        analysis.get("category"), analysis.get("sub_category"), analysis.get("item_type"),
                                        name=item_display_name, full_text=full_txt,
                                    )
                                    is_fem = is_distinctly_feminine_garment(
                                        analysis.get("category"), analysis.get("sub_category"), analysis.get("item_type"),
                                        name=item_display_name, full_text=full_txt,
                                        pattern=analysis.get("pattern"),
                                    )
                                    if llm_mg in ("men", "women"):
                                        item_mg = llm_mg
                                        photo_model_genders[image_idx] = llm_mg
                                    elif is_masc or (llm_g == "men" and not is_fem):
                                        item_mg = "men"
                                        photo_model_genders[image_idx] = "men"
                                    elif is_fem or (llm_g == "women" and not is_masc):
                                        item_mg = "women"
                                        photo_model_genders[image_idx] = "women"
                                    elif photo_model_genders.get(image_idx):
                                        item_mg = photo_model_genders[image_idx]

                                    if item_mg in ("men", "women"):
                                        analysis["gender"] = item_mg
                                        analysis["model_gender"] = item_mg
                                    analysis = _coerce_single_garment(analysis, user_gender=eff_gender, model_gender=item_mg, language=language)
                                    analysis = _coerce_enums(analysis, user_gender=eff_gender, model_gender=item_mg)
                                    if item_mg in ("men", "women"):
                                        analysis["gender"] = item_mg

                                    if is_cluster_or_rack_analysis(analysis):
                                        if not can_use_cluster:
                                            logger.info("analyze_outfits_stream: blocking cluster/rack upload for free user at slot %d (%s)", slot_idx, analysis.get("title"))
                                            await frame_queue.put({
                                                "type": "mass_restricted",
                                                "image_index": image_idx,
                                                "code": "mass_pipeline_tier_restricted",
                                                "i18n_key": "addItem.pipeline.massClusterFreeBlocked",
                                                "required_credits": MIN_CLUSTER_RECONSTRUCTION_CREDITS,
                                                "available_credits": avail_recon_credits,
                                                "message": (
                                                    f"Cluster garment uploading (garments hanging in a closet, on hangers, on a shoe rack, or in a pile) "
                                                    f"uses Nano Banana AI studio reconstruction and requires a Manager or Professional plan, or at least "
                                                    f"{MIN_CLUSTER_RECONSTRUCTION_CREDITS} AI reconstruction credits on the Free plan."
                                                ),
                                            })
                                            continue
                                        else:
                                            logger.info("analyze_outfits_stream: skipping clothes rack fixture at slot %d (%s)", slot_idx, analysis.get("title"))
                                            await frame_queue.put({
                                                "type": "item_skip",
                                                "index": slot_idx,
                                                "image_index": image_idx,
                                                "reason": "non_clothing",
                                            })
                                            continue

                                    if _is_unidentifiable(analysis):
                                        logger.info("analyze_outfits_stream: skipping unidentifiable/non-clothing item at slot %d (%s)", slot_idx, analysis.get("title"))
                                        await frame_queue.put({
                                            "type": "item_skip",
                                            "index": slot_idx,
                                            "image_index": image_idx,
                                            "reason": "non_clothing",
                                        })
                                        continue

                                    needs_reconstruction = False
                                    reasons: list[str] = []
                                    if should_reconstruct is not None:
                                        try:
                                            needs, raw_reasons = should_reconstruct(
                                                analysis, det.get("bbox")
                                            )
                                            if needs and _settings.DEFER_RECONSTRUCTION_ON_ANALYZE:
                                                needs_reconstruction = True
                                                reasons = list(raw_reasons)
                                        except Exception as exc:  # noqa: BLE001
                                            logger.warning(
                                                "reconstruction gate failed slot=%d: %s",
                                                slot_idx, repr(exc)[:160],
                                            )

                                    crop_b64, crop_mime, is_matted, defer_matte = await _resolve_slot_crop(
                                        slot_idx, c_bytes, c_mime,
                                    )

                                    await frame_queue.put({
                                        "type": "item",
                                        "index": slot_idx,
                                        "image_index": image_idx,
                                        "analysis": analysis,
                                        "crop_base64": crop_b64,
                                        "crop_mime": crop_mime,
                                        "matted": is_matted,
                                        "defer_matte": defer_matte,
                                        "label": analysis.get("sub_category") or analysis.get("item_type"),
                                        "needs_reconstruction": needs_reconstruction,
                                        "reconstruction_reasons": reasons,
                                    })

                            except Exception as batch_exc:
                                logger.warning(
                                    "analyze_outfits_stream: batch stream failed for chunk [%d..%d]: %s — falling back to per-crop",
                                    chunk_start, chunk_start + len(chunk_crops), repr(batch_exc)[:200],
                                )
                                err_str = str(batch_exc)
                                is_quota = (
                                    "RESOURCE_EXHAUSTED" in err_str
                                    or "429" in err_str
                                    or "quota" in err_str.lower()
                                    or "spending cap" in err_str.lower()
                                )
                                for local_i, (slot_idx, image_idx, det, c_bytes, c_mime) in enumerate(chunk_crops):
                                    if local_i in chunk_emitted:
                                        continue
                                    item_mg = photo_model_genders.get(image_idx) or det.get("_photo_model_gender")
                                    fallback_analysis = None
                                    raw_fb = c_bytes
                                    if is_quota and settings.EYES_GEMMA_SPACE_URL:
                                        try:
                                            fallback_analysis = await self.analyze(
                                                raw_fb, language=language, think=False, provider="gemma", user_gender=item_mg or eff_gender
                                            )
                                        except Exception:
                                            fallback_analysis = None
                                    if not fallback_analysis:
                                        try:
                                            fallback_analysis = await self.analyze(
                                                raw_fb, language=language, think=False, user_gender=item_mg or eff_gender
                                            )
                                        except Exception:
                                            fallback_analysis = {
                                                "category": _map_detection_category(det.get("category") or det.get("kind")),
                                                "sub_category": (det.get("label") or det.get("kind") or "T-Shirt").capitalize(),
                                                "item_type": (det.get("label") or det.get("kind") or "T-Shirt").capitalize(),
                                                "title": (det.get("label") or det.get("kind") or "Garment").capitalize(),
                                                "caption": "Garment detected from photo upload.",
                                                "gender": item_mg or eff_gender or "unisex",
                                            }

                                    _enforce_segformer_category(
                                        fallback_analysis,
                                        segformer_kind=det.get("kind") or det.get("category"),
                                        label=det.get("label"),
                                        is_single_item=det.get("is_single_item", False),
                                        language=language,
                                    )
                                    if not fallback_analysis.get("title") and fallback_analysis.get("name"):
                                        fallback_analysis["title"] = fallback_analysis["name"]
                                    if not fallback_analysis.get("title") and (det.get("label") or det.get("kind")):
                                        fallback_analysis["title"] = (det.get("label") or det.get("kind")).capitalize()
                                    if not fallback_analysis.get("item_type") and not fallback_analysis.get("sub_category"):
                                        fallback_type = (det.get("label") or det.get("kind") or "garment").lower()
                                        fallback_analysis["item_type"] = fallback_type
                                        fallback_analysis["sub_category"] = fallback_type.capitalize()

                                    if item_mg in ("men", "women"):
                                        fallback_analysis["gender"] = item_mg
                                    fallback_analysis = _coerce_single_garment(fallback_analysis, user_gender=eff_gender, model_gender=item_mg, language=language)
                                    fallback_analysis = _coerce_enums(fallback_analysis, user_gender=eff_gender, model_gender=item_mg)
                                    if item_mg in ("men", "women"):
                                        fallback_analysis["gender"] = item_mg

                                    if is_cluster_or_rack_analysis(fallback_analysis):
                                        if not can_use_cluster:
                                            logger.info("analyze_outfits_stream: blocking cluster/rack upload for free user at slot %d (%s)", slot_idx, fallback_analysis.get("title"))
                                            await frame_queue.put({
                                                "type": "mass_restricted",
                                                "image_index": image_idx,
                                                "code": "mass_pipeline_tier_restricted",
                                                "i18n_key": "addItem.pipeline.massClusterFreeBlocked",
                                                "required_credits": MIN_CLUSTER_RECONSTRUCTION_CREDITS,
                                                "available_credits": avail_recon_credits,
                                                "message": (
                                                    f"Cluster garment uploading (garments hanging in a closet, on hangers, on a shoe rack, or in a pile) "
                                                    f"uses Nano Banana AI studio reconstruction and requires a Manager or Professional plan, or at least "
                                                    f"{MIN_CLUSTER_RECONSTRUCTION_CREDITS} AI reconstruction credits on the Free plan."
                                                ),
                                            })
                                            continue
                                        else:
                                            logger.info("analyze_outfits_stream: skipping clothes rack fixture at slot %d (%s)", slot_idx, fallback_analysis.get("title"))
                                            await frame_queue.put({
                                                "type": "item_skip",
                                                "index": slot_idx,
                                                "image_index": image_idx,
                                                "reason": "non_clothing",
                                            })
                                            continue

                                    if _is_unidentifiable(fallback_analysis):
                                        logger.info("analyze_outfits_stream: skipping unidentifiable/non-clothing item at slot %d (%s)", slot_idx, fallback_analysis.get("title"))
                                        await frame_queue.put({
                                            "type": "item_skip",
                                            "index": slot_idx,
                                            "image_index": image_idx,
                                            "reason": "non_clothing",
                                        })
                                        continue

                                    crop_b64, crop_mime, is_matted, defer_matte = await _resolve_slot_crop(
                                        slot_idx, c_bytes, c_mime,
                                    )

                                    await frame_queue.put({
                                        "type": "item",
                                        "index": slot_idx,
                                        "image_index": image_idx,
                                        "analysis": fallback_analysis,
                                        "crop_base64": crop_b64,
                                        "crop_mime": crop_mime,
                                        "matted": is_matted,
                                        "defer_matte": defer_matte,
                                        "label": fallback_analysis.get("sub_category") or fallback_analysis.get("item_type"),
                                        "needs_reconstruction": False,
                                        "reconstruction_reasons": [],
                                    })

            except Exception as exc:
                err_text = repr(exc)
                logger.error(
                    "analyze_outfits_stream: VLM worker FAILED: %s",
                    err_text[:400],
                )
                low = err_text.lower()
                if "api_key_service_blocked" in low or "blocked" in low:
                    msg = (
                        "Your Google API key is blocked for Generative Language API (API_KEY_SERVICE_BLOCKED). "
                        "Please enable 'Generative Language API' in Google Cloud Console or generate a key from Google AI Studio (aistudio.google.com)."
                    )
                    status = 403
                elif "permission_denied" in low or " 403" in low or "permission denied" in low:
                    msg = "Garment analyzer: API rejected the request (403). Check your Gemini API key permissions."
                    status = 403
                elif "unauthenticated" in low or " 401" in low:
                    msg = "Garment analyzer: API rejected the key (401)."
                    status = 401
                elif "resource_exhausted" in low or " 429" in low or "quota" in low or "spending cap" in low:
                    msg = "Garment analyzer: Gemini quota or spend cap exhausted (429). Please check spend cap in Google AI Studio."
                    status = 429
                elif "not_found" in low or " 404" in low or "model not found" in low:
                    msg = "Garment analyzer: requested model is not available (404)."
                    status = 404
                elif "deadline" in low or "timeout" in low or "timed out" in low:
                    msg = "Garment analyzer: request timed out. Retry in a moment."
                    status = 504
                elif " 500" in low or " 502" in low or " 503" in low or "internal" in low:
                    msg = "Garment analyzer: server error. Retry in a moment."
                    status = 503
                else:
                    msg = "Garment analyzer hit a transient error. (debug: " + err_text[:160].replace("\n", " ") + ")"
                    status = 503
                await frame_queue.put({"type": "error", "status": status, "message": msg})

        async def _mass_worker() -> None:
            if not mass_slots or cutout_only:
                return
            try:
                from app.services.reconstruction import reconstruct
            except Exception:
                reconstruct = None  # type: ignore[assignment]

            total_mass = len(mass_slots)
            t_mass_start = time.perf_counter()
            await frame_queue.put({
                "type": "progress",
                "elapsed_s": 0.0,
                "stage": "mass_reconstructing",
                "completed": 0,
                "total": total_mass,
                "mode": "mass",
            })

            sem = asyncio.Semaphore(3)
            completed_mass = 0

            async def _reconstruct_one(slot_idx: int, image_idx: int, det: dict[str, Any], c_bytes: bytes) -> None:
                nonlocal completed_mass
                mass_entry = det.get("_mass_entry") or {}
                analysis = dict(mass_entry.get("analysis") or {})
                meta_crop = items_meta[slot_idx] if slot_idx < len(items_meta) else {}
                final_b64 = (
                    mass_entry.get("initial_crop_b64")
                    or meta_crop.get("crop_base64")
                    or base64.b64encode(c_bytes).decode("ascii")
                )
                final_mime = "image/png"
                did_reconstruct = False

                if reconstruct is not None:
                    async with sem:
                        try:
                            recon = await reconstruct(
                                mass_entry.get("ref_crop_bytes") or c_bytes,
                                analysis,
                                reasons=["mass_pipeline"],
                                validate=False,
                                preserve_catalog_metadata=True,
                                api_key=self.api_key,
                                user=user,
                            )
                            if recon and (recon.get("clean_image_b64") or recon.get("image_b64")):
                                final_b64 = recon.get("clean_image_b64") or recon["image_b64"]
                                final_mime = recon.get("mime_type") or "image/png"
                                did_reconstruct = True
                                analysis["reconstructed"] = True
                                analysis["reconstruction_model"] = recon.get("model")
                        except Exception as exc:
                            logger.warning(
                                "analyze_outfits_stream: Nano Banana reconstruction failed for mass slot %d (%s); keeping reference card",
                                slot_idx,
                                repr(exc)[:200],
                            )

                await frame_queue.put({
                    "type": "matte",
                    "index": slot_idx,
                    "image_index": image_idx,
                    "crop_base64": final_b64,
                    "crop_mime": final_mime,
                })
                await frame_queue.put({
                    "type": "item",
                    "index": slot_idx,
                    "image_index": image_idx,
                    "label": mass_entry.get("label") or det.get("label") or analysis.get("sub_category"),
                    "kind": mass_entry.get("kind") or det.get("kind"),
                    "bbox": mass_entry.get("bbox") or det.get("bbox"),
                    "crop_base64": final_b64,
                    "crop_mime": final_mime,
                    "analysis": analysis,
                    "reconstructed": did_reconstruct,
                    "needs_reconstruction": False,
                    "reconstruction_reasons": [],
                })
                completed_mass += 1
                await frame_queue.put({
                    "type": "progress",
                    "elapsed_s": round(time.perf_counter() - t_mass_start, 1),
                    "stage": "mass_reconstructing",
                    "completed": completed_mass,
                    "total": total_mass,
                    "mode": "mass",
                })

            await asyncio.gather(
                *(
                    _reconstruct_one(slot_idx, image_idx, det, c_bytes)
                    for slot_idx, image_idx, det, c_bytes, _ in mass_slots
                ),
                return_exceptions=True,
            )

        emitted = 0
        reconstructed_count = 0
        matte_task = asyncio.create_task(_matte_worker())
        tasks = [matte_task]
        if not cutout_only:
            if standard_slots:
                tasks.append(asyncio.create_task(_vlm_worker()))
            if mass_slots:
                tasks.append(asyncio.create_task(_mass_worker()))

        try:
            while True:
                try:
                    frame = await asyncio.wait_for(frame_queue.get(), timeout=0.05)
                    ftype = frame.get("type")
                    if ftype == "item":
                        emitted += 1
                        if frame.get("reconstructed"):
                            reconstructed_count += 1
                    yield frame
                    if ftype == "error":
                        return
                except asyncio.TimeoutError:
                    if all(t.done() for t in tasks) and frame_queue.empty():
                        break
        finally:
            for t in tasks:
                if not t.done():
                    t.cancel()

        for t in tasks:
            if t.done() and not t.cancelled():
                exc = t.exception()
                if exc:
                    logger.error("analyze_outfits_stream task failed: %s", repr(exc)[:200])

        if cutout_only:
            emitted = len(flat_crops)

        yield {"type": "done", "count": emitted, "reconstructed_count": reconstructed_count}


    # ──────────────────────────────────────────────────────────────────
    # Phase O.6 — single-pass pipeline
    # ──────────────────────────────────────────────────────────────────
    async def analyze_outfit_one_pass(
        self,
        image_bytes: bytes,
        *,
        max_items: int | None = None,
        language: str | None = None,
        think: bool = False,
    ) -> list[dict[str, Any]]:
        """End-to-end multi-item pipeline in a SINGLE Eyes call.

        **RETIRED (May 2026) — benchmark / experimentation use only.**
        The CCP-Ninja benchmark (``/app/scripts/run_eyes_benchmark.py``)
        showed Gemini-2.5-Flash will not emit multi-garment arrays
        reliably: on all 30 test images it returned exactly one garment
        per call, collapsing recall to ~10%. Three prompt rewrites did
        not move the dial. The function is kept here so the benchmark
        script and any future fine-tuned-Eyes experiments can still
        invoke it, but production now always calls :meth:`analyze_outfit`
        (SegFormer + per-crop Eyes), which scores ~0.71 mean IoU and
        ~0.41 recall on the same dataset. The closet ``/analyze`` route
        no longer reads ``EYES_ONE_PASS``.

        Sends the original photo straight to ``analyze(one_pass=True)``,
        which returns either a single garment object (already-cropped
        product photo) or an array of garment objects (multi-item
        outfit). Each garment carries a ``region.bbox`` on a 0..1000
        normalised grid; we crop the original image to each bbox to
        produce per-garment JPEGs that the frontend can render
        immediately.

        Output shape matches :meth:`analyze_outfit` exactly so the
        ``/closet/analyze`` endpoint can swap implementations without
        any contract change visible to the frontend::

            {
              "label": "Oxford shirt",
              "kind": "garment",
              "bbox": [ymin, xmin, ymax, xmax],   # 0..1000 normalised
              "crop_base64": "<base64 jpeg>",
              "crop_mime": "image/jpeg",
              "analysis": { ...GarmentAnalysis fields, region stripped... },
              "reconstruction_advised": bool,     # NEW — frontend CTA hint
              "one_pass": True,                   # NEW — debug breadcrumb
            }
        """
        t0 = time.perf_counter()
        try:
            parsed = await self.analyze(
                image_bytes,
                language=language,
                think=think,
                one_pass=True,
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "one_pass analyze() failed (%s) \u2014 falling back to legacy "
                "analyze_outfit so the user still gets a result.",
                repr(exc)[:200],
            )
            return await self.analyze_outfit(
                image_bytes,
                max_items=max_items,
                language=language,
                think=think,
            )

        # Eyes is allowed to return either a single object (already-cropped
        # shot) or an array of objects (multi-item outfit). Normalise.
        if isinstance(parsed, list):
            garments = parsed
        elif isinstance(parsed, dict):
            garments = [parsed]
        else:
            logger.warning(
                "one_pass got %s (expected dict or list) \u2014 falling back",
                type(parsed).__name__,
            )
            return await self.analyze_outfit(
                image_bytes,
                max_items=max_items,
                language=language,
                think=think,
            )

        # Cap at ``max_items`` (matches legacy contract).
        cap = max_items if max_items is not None else self.max_items
        if cap and len(garments) > cap:
            logger.info(
                "one_pass: trimming %d garments down to max_items=%d",
                len(garments), cap,
            )
            garments = garments[:cap]

        items: list[dict[str, Any]] = []
        for g in garments:
            region = g.get("region") if isinstance(g, dict) else None
            bbox: list[int]
            is_full_frame = False
            if isinstance(region, dict) and isinstance(region.get("bbox"), list):
                bbox_in = region["bbox"]
                # Defensive clamp: schema enforces 0..1000 but a fallback
                # provider (Gemini direct) may emit slightly out-of-range.
                try:
                    ymin, xmin, ymax, xmax = [
                        max(0, min(1000, int(v))) for v in bbox_in
                    ]
                    if ymax <= ymin:
                        ymax = min(1000, ymin + 1)
                    if xmax <= xmin:
                        xmax = min(1000, xmin + 1)
                    bbox = [ymin, xmin, ymax, xmax]
                except Exception:
                    bbox = [0, 0, 1000, 1000]
                is_full_frame = bool(region.get("is_full_frame"))
            else:
                # Model omitted region — treat the whole frame as the bbox.
                bbox = [0, 0, 1000, 1000]
                is_full_frame = True

            # Crop. Reuse the same helper the legacy pipeline uses so the
            # padding/area-floor rules stay consistent across both paths.
            crop_bytes: bytes
            if is_full_frame or bbox == [0, 0, 1000, 1000]:
                crop_bytes = image_bytes
            else:
                # Patch 12j — pass the Gemini-assigned category so the
                # one-pass single-call path also benefits from the
                # per-edge padding budget. ``g.get("category")``
                # holds the Gemini answer (Top / Bottom / Outerwear /
                # Full Body / Footwear / Accessories) and
                # :func:`_resolve_bbox_pad_trbl_for_category` accepts
                # both that vocabulary and the SegFormer-kind
                # vocabulary case-insensitively.
                cropped = _crop_to_bbox(
                    image_bytes, bbox, category=g.get("category"),
                )
                # ``_crop_to_bbox`` returns None when the bbox is degenerate
                # or below the min-area floor. In those cases we still want
                # an item record \u2014 just fall back to the full frame so
                # the user sees the original photo as the thumbnail.
                crop_bytes = cropped[0] if cropped else image_bytes

            # Strip ``region`` from the analysis dict so the persisted
            # closet item card doesn't carry coordinates the rest of the
            # app doesn't know about. Bbox lives on the item, not in
            # ``analysis``.
            analysis = {k: v for k, v in g.items() if k != "region"}

            label = (
                analysis.get("item_type")
                or analysis.get("sub_category")
                or analysis.get("title")
                or "garment"
            )

            fitted_bytes, fitted_mime = _fit_crop_to_card(
                crop_bytes, crop_mime="image/jpeg",
            )
            items.append({
                "label": label,
                "kind": "garment",
                "bbox": bbox,
                "crop_base64": base64.b64encode(fitted_bytes).decode("ascii"),
                "crop_mime": fitted_mime,
                "analysis": analysis,
                # NEW \u2014 frontend reads this to decide whether to render
                # the opt-in "Repair photo" CTA (Phase 2 wires the actual
                # endpoint). Computed cheaply from existing analysis hints.
                "reconstruction_advised": _should_advise_reconstruction(
                    analysis, is_full_frame=is_full_frame,
                ),
                # Debug breadcrumb \u2014 dropped from prod responses by the
                # API layer if we want it hidden, but useful for the
                # diagnostic notebook and during the rollout.
                "one_pass": True,
            })

        dt_ms = int((time.perf_counter() - t0) * 1000)
        logger.info(
            "analyze_outfit_one_pass OK garments=%d full_frame=%s elapsed_ms=%d "
            "labels=%s",
            len(items),
            any(i["bbox"] == [0, 0, 1000, 1000] for i in items),
            dt_ms,
            [i["label"] for i in items][:8],
        )
        return items

    async def analyze_mass_catalog(
        self,
        image_bytes: bytes,
        *,
        language: str | None = None,
        user_gender: str | None = None,
        max_items: int = 12,
    ) -> list[dict[str, Any]]:
        """Stage 1 of the Mass Closet & Pile Pipeline:
        Uses Gemini 3.5 Flash (`gemini-3.5-flash`, fallback `gemini-3.5-flash-lite`) with
        `MASS_CATALOG_JSON_SCHEMA` to catalog every distinct garment hanging on a closet
        rod/shelf or lying in a pile on the floor/bed.

        Locks ground-truth `state`, `condition`, `quality`, and `repair_advice` strictly
        from the uploaded mass photograph so they are never overwritten by Nano Banana's
        reconstructed studio images.
        """
        eff_gender = resolve_garment_gender(user_gender) or self.user_gender
        shrunk = _shrink_for_vision(image_bytes, max_side=1280, q=85)
        mass_sys, mass_user = _build_mass_catalog_prompts(
            language=language,
            user_gender=eff_gender,
            max_items=max_items,
        )

        gem = self._get_gemini() if self.api_key else GeminiClient(api_key=settings.GEMINI_API_KEY)
        t0 = time.perf_counter()
        raw: str | None = None
        used_model = "gemini-3.5-flash"
        raw_items: list[Any] = []
        scene_type = "hanging_closet"

        def _parse_or_salvage_mass_catalog(text: str) -> tuple[list[Any], str]:
            parsed = _extract_json(text or "")
            if isinstance(parsed, dict):
                items_out = parsed.get("items") or []
                scene_out = parsed.get("scene_type") or "hanging_closet"
                if items_out:
                    return items_out, scene_out
            elif isinstance(parsed, list) and parsed:
                return parsed, "hanging_closet"

            # Salvage complete item dicts if response was truncated mid-JSON array
            salvaged: list[Any] = []
            scene_salvaged = "hanging_closet"
            if text:
                m_scene = re.search(r'"scene_type"\s*:\s*"([^"]+)"', text)
                if m_scene:
                    scene_salvaged = m_scene.group(1)
                m_items = re.search(r'"items"\s*:\s*\[', text)
                if m_items:
                    idx_scan = m_items.end()
                    decoder = json.JSONDecoder()
                    n_len = len(text)
                    while idx_scan < n_len:
                        while idx_scan < n_len and text[idx_scan] in " \t\r\n,":
                            idx_scan += 1
                        if idx_scan >= n_len or text[idx_scan] == "]":
                            break
                        try:
                            obj, next_idx = decoder.raw_decode(text, idx_scan)
                            if isinstance(obj, dict):
                                salvaged.append(obj)
                            idx_scan = next_idx
                        except Exception:
                            break
            return salvaged, scene_salvaged

        for candidate_model in ("gemini-3.5-flash", "gemini-3.5-flash-lite"):
            try:
                raw = await gem.vision(
                    system=mass_sys,
                    user_parts=[mass_user, shrunk],
                    model=candidate_model,
                    temperature=0.1,
                    max_tokens=8192,
                    thinking_budget=0,
                    response_mime_type="application/json",
                    response_schema=MASS_CATALOG_JSON_SCHEMA,
                )
                used_model = candidate_model
                raw_items, scene_type = _parse_or_salvage_mass_catalog(raw or "")
                if raw_items:
                    break
                logger.warning(
                    "analyze_mass_catalog: model=%s returned 0 items (raw_len=%d), trying fallback if available",
                    candidate_model,
                    len(raw or ""),
                )
            except Exception as exc:
                logger.warning(
                    "analyze_mass_catalog: model=%s failed (%s), trying fallback if available",
                    candidate_model,
                    repr(exc)[:200],
                )
                if candidate_model == "gemini-3.5-flash-lite":
                    raise

        catalog_entries: list[dict[str, Any]] = []
        for idx, raw_item in enumerate(raw_items[:max_items]):
            if not isinstance(raw_item, dict):
                continue
            if raw_item.get("is_clothing") is False:
                continue

            # Preserve ground-truth condition/quality/state from the original mass photo
            orig_state = str(raw_item.get("state") or "used").strip().lower()
            if orig_state not in ("new", "used"):
                orig_state = "used"
            orig_condition = str(raw_item.get("condition") or "good").strip().lower()
            if orig_condition not in ("bad", "fair", "good", "excellent"):
                orig_condition = "good"
            orig_quality = str(raw_item.get("quality") or "mid").strip().lower()
            if orig_quality not in ("budget", "mid", "premium", "luxury"):
                orig_quality = "mid"
            orig_repair_advice = raw_item.get("repair_advice")
            orig_recon_prompt = raw_item.get("reconstruction_prompt")

            coerced = _coerce_single_garment(
                dict(raw_item),
                user_gender=eff_gender,
                language=language,
            )
            coerced = _coerce_enums(coerced, user_gender=eff_gender)

            # Gender rule for mass upload: default to the user's gender if set
            if eff_gender in ("men", "women"):
                g_cat = str(coerced.get("category") or "").lower()
                g_sub = str(coerced.get("sub_category") or "").lower()
                g_it = str(coerced.get("item_type") or "").lower()
                g_name = str(coerced.get("name") or coerced.get("title") or "").lower()
                from app.services.vision.validation import is_distinctly_feminine_garment, is_distinctly_masculine_garment
                if eff_gender == "men":
                    if not is_distinctly_feminine_garment(g_cat, g_sub, g_it, name=g_name):
                        coerced["gender"] = "men"
                elif eff_gender == "women":
                    if not is_distinctly_masculine_garment(g_cat, g_sub, g_it, name=g_name):
                        coerced["gender"] = "women"

            # Hoodie check: guarantee hoodies are Top / Hoodie / Zip Hoodie or Hoodie
            g_combined = f"{coerced.get('name', '')} {coerced.get('title', '')} {coerced.get('caption', '')} {coerced.get('sub_category', '')} {coerced.get('item_type', '')}".lower()
            if any(w in g_combined for w in ("hoodie", "hooded", "קפוצ'ון", "קפוצון", "קפוצ", "סווטשירט", "סווטשרט", "sweatshirt")):
                coerced["category"] = "Top"
                is_he_lang = (language or "").lower() in ("he", "iw")
                coerced["sub_category"] = "סווטשירטים וקפוצ'ונים" if is_he_lang else "Hoodie"
                is_zip = any(w in g_combined for w in ("zip", "zipper", "רוכסן"))
                if is_he_lang:
                    coerced["item_type"] = "קפוצ'ון עם רוכסן" if is_zip else "קפוצ'ון"
                else:
                    coerced["item_type"] = "Zip Hoodie" if is_zip else "Hoodie"

            # Re-lock ground-truth physical fields from the original uploaded mass photo
            coerced["state"] = orig_state
            coerced["condition"] = orig_condition
            coerced["quality"] = orig_quality
            coerced["repair_advice"] = orig_repair_advice
            coerced["reconstruction_prompt"] = orig_recon_prompt
            coerced["is_mass_pipeline"] = True
            coerced["mass_scene_type"] = scene_type
            coerced["provider_used"] = "gemini"
            coerced["model_used"] = used_model
            if not coerced.get("title") and coerced.get("name"):
                coerced["title"] = coerced["name"]
            if not coerced.get("name") and coerced.get("title"):
                coerced["name"] = coerced["title"]

            raw_bbox = raw_item.get("bbox")
            if (
                isinstance(raw_bbox, list)
                and len(raw_bbox) == 4
                and all(isinstance(v, (int, float)) for v in raw_bbox)
            ):
                bbox = [max(0, min(1000, int(v))) for v in raw_bbox]
                if bbox[2] <= bbox[0] or bbox[3] <= bbox[1]:
                    bbox = [0, 0, 1000, 1000]
            else:
                bbox = [0, 0, 1000, 1000]

            ref_crop_bytes = image_bytes
            if bbox != [0, 0, 1000, 1000]:
                cropped = _crop_to_bbox(
                    image_bytes,
                    bbox,
                    category=coerced.get("category"),
                    is_single_item=False,
                )
                if cropped:
                    ref_crop_bytes = cropped[0]

            label = (
                coerced.get("title")
                or coerced.get("name")
                or coerced.get("item_type")
                or coerced.get("sub_category")
                or f"Garment {idx + 1}"
            )
            catalog_entries.append({
                "slot_index": idx,
                "label": label,
                "kind": "garment",
                "bbox": bbox,
                "ref_crop_bytes": ref_crop_bytes,
                "analysis": coerced,
            })

        logger.info(
            "analyze_mass_catalog OK model=%s scene=%s items=%d elapsed_ms=%d",
            used_model,
            scene_type,
            len(catalog_entries),
            int((time.perf_counter() - t0) * 1000),
        )
        return catalog_entries

    async def analyze_mass_stream(
        self,
        images_bytes_list: list[bytes],
        *,
        language: str | None = None,
        user_gender: str | None = None,
        max_reconstructions: int = 100,
        user: dict[str, Any] | None = None,
    ) -> AsyncIterator[dict[str, Any]]:
        """Two-stage streaming Mass Closet & Pile pipeline:
        Stage 1: Gemini 3.5 Flash catalogs all hanging/piled garments with DressApp's structured
                 17-field JSON schema and ground-truth `state`, `condition`, `quality`.
        Stage 2: Nano Banana (`gemini-3.1-flash-lite-image`) reconstructs each cataloged garment
                 into a vertical, unfolded, front-facing studio image with a 100% clear
                 (transparent RGBA) background fitted to the 900x1200 closet card canvas.
        """
        from app.services.reconstruction import reconstruct

        t_start = time.perf_counter()
        n_images = len(images_bytes_list)
        yield {
            "type": "progress",
            "elapsed_s": 0.1,
            "stage": "mass_cataloging",
            "completed": 0,
            "total": max(1, n_images),
            "mode": "mass",
        }

        all_catalog_items: list[dict[str, Any]] = []
        remaining_budget = max(1, int(max_reconstructions))

        for img_idx, img_bytes in enumerate(images_bytes_list):
            if remaining_budget <= 0:
                break
            per_image_cap = min(15, remaining_budget)
            entries = await self.analyze_mass_catalog(
                img_bytes,
                language=language,
                user_gender=user_gender,
                max_items=per_image_cap,
            )
            for entry in entries:
                slot_idx = len(all_catalog_items)
                ref_fitted_bytes, ref_fitted_mime = ensure_transparent_vertical_card(
                    entry["ref_crop_bytes"],
                    category=entry["analysis"].get("category"),
                )
                entry["global_index"] = slot_idx
                entry["image_index"] = img_idx
                entry["initial_crop_b64"] = base64.b64encode(ref_fitted_bytes).decode("ascii")
                entry["initial_crop_mime"] = ref_fitted_mime
                all_catalog_items.append(entry)
                remaining_budget -= 1
                if remaining_budget <= 0:
                    break

        total_items = len(all_catalog_items)
        items_meta = [
            {
                "index": item["global_index"],
                "image_index": item["image_index"],
                "label": item["label"],
                "kind": item["kind"],
                "bbox": item["bbox"],
                "crop_base64": item["initial_crop_b64"],
                "crop_mime": item["initial_crop_mime"],
            }
            for item in all_catalog_items
        ]
        yield {
            "type": "detect",
            "count": total_items,
            "items_meta": items_meta,
            "mode": "mass",
        }

        if total_items == 0:
            yield {
                "type": "done",
                "count": 0,
                "reconstructed_count": 0,
                "mode": "mass",
            }
            return

        yield {
            "type": "progress",
            "elapsed_s": round(time.perf_counter() - t_start, 1),
            "stage": "mass_reconstructing",
            "completed": 0,
            "total": total_items,
            "mode": "mass",
        }

        sem = asyncio.Semaphore(3)
        result_queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()

        async def _reconstruct_worker(entry: dict[str, Any]) -> None:
            slot_idx = entry["global_index"]
            img_idx = entry["image_index"]
            analysis = dict(entry["analysis"])
            final_b64 = entry["initial_crop_b64"]
            final_mime = "image/png"
            did_reconstruct = False

            async with sem:
                try:
                    recon = await reconstruct(
                        entry["ref_crop_bytes"],
                        analysis,
                        reasons=["mass_pipeline"],
                        validate=False,
                        preserve_catalog_metadata=True,
                        api_key=self.api_key,
                        user=user,
                    )
                    if recon and (recon.get("clean_image_b64") or recon.get("image_b64")):
                        final_b64 = recon.get("clean_image_b64") or recon["image_b64"]
                        final_mime = recon.get("mime_type") or "image/png"
                        did_reconstruct = True
                        analysis["reconstructed"] = True
                        analysis["reconstruction_model"] = recon.get("model")
                except Exception as exc:
                    logger.warning(
                        "analyze_mass_stream: Nano Banana reconstruction failed for slot %d (%s); keeping transparent reference card",
                        slot_idx,
                        repr(exc)[:200],
                    )

            await result_queue.put({
                "slot_idx": slot_idx,
                "image_index": img_idx,
                "label": entry["label"],
                "kind": entry["kind"],
                "bbox": entry["bbox"],
                "crop_base64": final_b64,
                "crop_mime": final_mime,
                "analysis": analysis,
                "reconstructed": did_reconstruct,
            })

        workers = [
            asyncio.create_task(_reconstruct_worker(entry))
            for entry in all_catalog_items
        ]

        completed_count = 0
        reconstructed_count = 0
        while completed_count < total_items:
            res = await result_queue.get()
            completed_count += 1
            if res["reconstructed"]:
                reconstructed_count += 1

            yield {
                "type": "matte",
                "index": res["slot_idx"],
                "image_index": res["image_index"],
                "crop_base64": res["crop_base64"],
                "crop_mime": res["crop_mime"],
            }
            yield {
                "type": "item",
                "index": res["slot_idx"],
                "image_index": res["image_index"],
                "label": res["label"],
                "kind": res["kind"],
                "bbox": res["bbox"],
                "crop_base64": res["crop_base64"],
                "crop_mime": res["crop_mime"],
                "analysis": res["analysis"],
                "reconstructed": res["reconstructed"],
            }
            yield {
                "type": "progress",
                "elapsed_s": round(time.perf_counter() - t_start, 1),
                "stage": "mass_reconstructing",
                "completed": completed_count,
                "total": total_items,
                "mode": "mass",
            }

        await asyncio.gather(*workers, return_exceptions=True)

        yield {
            "type": "done",
            "count": completed_count,
            "reconstructed_count": reconstructed_count,
            "mode": "mass",
        }


def _should_advise_reconstruction(
    analysis: dict[str, Any], *, is_full_frame: bool,
) -> bool:
    """Cheap heuristic for the opt-in "Repair photo" CTA.

    Mirrors the existing ``should_reconstruct`` logic in
    ``services/reconstruction.py`` but works off ONLY the data the
    one-pass result carries (no SegFormer mask, no bbox-edge analysis),
    so the answer is a hint to the user, not an authoritative
    "this needs reconstruction" verdict.

    Returns True when the analysed garment is reported as ``used`` and
    the condition is below ``good``, OR when the photo wasn't already
    a clean single-frame shot \u2014 i.e. exactly the cases where users
    historically benefited from the Nano-Banana studio reshoot.
    """
    state = (analysis.get("state") or "").lower()
    condition = (analysis.get("condition") or "").lower()
    if state == "used" and condition in {"bad", "fair"}:
        return True
    # If we cropped out of a busy multi-item photo, the user might prefer
    # a clean studio version for the closet thumbnail.
    if not is_full_frame:
        return True
    return False


def _build_vision_service() -> GarmentVisionService | None:
    """Instantiate the default service (defaults to self-hosted Eyes Gemma 4 container if enabled, else Gemini)."""
    want_gemma = (
        settings.EYES_PROVIDER in ("gemma", "dressapp")
        and settings.GARMENT_VISION_PROVIDER in ("gemma", "dressapp")
    )
    if want_gemma:
        try:
            return GarmentVisionService(provider="gemma", model="Eyes v1")
        except Exception as exc:  # noqa: BLE001
            logger.warning("Garment vision default gemma init note: %s", exc)

    from app.services import eyes_override
    active_server_provider = eyes_override.get_cached_active_provider()
    want_hf = active_server_provider == "hf"
    want_gemini_analyze = active_server_provider == "gemini"
    has_hf_endpoint = bool(settings.GARMENT_VISION_ENDPOINT_KEY)
    has_gemini_chat = bool(settings.gemini_chat_key)
    if want_hf and not has_hf_endpoint:
        logger.warning(
            "Garment vision disabled: provider=hf but "
            "GARMENT_VISION_ENDPOINT_KEY missing."
        )
        return None
    if want_gemini_analyze and not has_gemini_chat:
        logger.warning(
            "Garment vision disabled: provider=gemini but no Gemini chat key set "
            "(GEMINI_API_KEY)."
        )
        return None
    try:
        return GarmentVisionService(provider=active_server_provider)
    except Exception as exc:  # noqa: BLE001
        logger.exception("Garment vision init failed: %s", exc)
        return None


garment_vision_service = _build_vision_service()


def get_garment_vision_service(
    user: dict[str, Any] | None = None,
    api_key: str | None = None,
) -> GarmentVisionService | None:
    """Return a GarmentVisionService instance scoped to the user's provider / API key if available,
    falling back to the server-configured Eyes provider (respecting DB runtime override)."""
    from app.services.auth import (
        is_paid_tier_user,
        is_tester_user,
        resolve_effective_provider,
        resolve_user_custom_gemini_api_key,
        resolve_user_custom_key,
        resolve_user_ai_provider,
        resolve_user_ai_model,
        resolve_user_gemini_model,
    )
    from app.services import eyes_override

    user_gender = resolve_garment_gender(user) if user and isinstance(user, dict) else None

    if user and isinstance(user, dict):
        if is_tester_user(user):
            provider = resolve_user_ai_provider(user)
            model = resolve_user_ai_model(user)

            # 1) Tester selected Google Gemini explicitly
            if provider in ("google_ai", "gemini"):
                user_gemini_key = api_key or resolve_user_custom_gemini_api_key(user)
                gemini_model = resolve_user_gemini_model(user)
                if user_gemini_key:
                    try:
                        return GarmentVisionService(api_key=user_gemini_key, model=gemini_model, crop_model=gemini_model, detect_model=gemini_model, provider="gemini", user_gender=user_gender)
                    except Exception as exc:
                        logger.warning("Failed to build tester custom-key Gemini GarmentVisionService: %s", exc)
                try:
                    return GarmentVisionService(model=gemini_model or "gemini-3.5-flash-lite", crop_model=gemini_model or "gemini-3.5-flash-lite", detect_model=gemini_model or "gemini-3.5-flash-lite", provider="gemini", user_gender=user_gender)
                except Exception as exc:
                    logger.warning("Failed to build tester Gemini GarmentVisionService: %s", exc)

            # 2) Tester selected another supplier and entered a custom API key
            elif provider not in ("dressapp", "gemma", "eyes"):
                custom_key = api_key or resolve_user_custom_key(user, provider)
                if custom_key:
                    try:
                        return GarmentVisionService(api_key=custom_key, model=model, provider=provider, user_gender=user_gender)
                    except Exception as exc:
                        logger.warning("Failed to build tester %s GarmentVisionService: %s", provider, exc)

            # 3) Tester explicitly selected Gemma / DressApp Eyes
            if provider in ("gemma", "eyes"):
                try:
                    return GarmentVisionService(provider="gemma", model=model or "Eyes v1", user_gender=user_gender)
                except Exception as exc:
                    logger.warning("Failed to build DressApp Eyes GarmentVisionService: %s", exc)

        # 4) Effective provider resolution:
        # - Tester with DressApp Eyes -> "gemma"
        # - Free user -> "gemini" with gemini-2.5-flash-lite (and on-premises Eyes as emergency quota fallback)
        # - Manager / Professional user -> "gemini" with Hybrid Setup (gemini-2.5-flash crop/single + gemini-3.5-flash-lite detect)
        eff_provider = resolve_effective_provider(user)
        if eff_provider == "gemma":
            try:
                return GarmentVisionService(provider="gemma", model="Eyes v1", user_gender=user_gender)
            except Exception as exc:
                logger.warning("Failed to build DressApp Eyes Gemma GarmentVisionService: %s", exc)
        elif eff_provider == "gemini":
            if is_paid_tier_user(user):
                try:
                    return GarmentVisionService(
                        provider="gemini",
                        model=settings.GARMENT_VISION_MODEL or "gemini-3.5-flash-lite",
                        crop_model=settings.GARMENT_VISION_CROP_MODEL or "gemini-3.5-flash-lite",
                        detect_model=settings.GARMENT_VISION_DETECT_MODEL or "gemini-3.5-flash-lite",
                        user_gender=user_gender,
                    )
                except Exception as exc:
                    logger.warning("Failed to build Paid Hybrid Gemini GarmentVisionService: %s", exc)
            else:
                free_vision_model = getattr(settings, "FREE_VISION_MODEL", "gemini-3.5-flash-lite") or "gemini-3.5-flash-lite"
                try:
                    return GarmentVisionService(
                        provider="gemini",
                        model=free_vision_model,
                        crop_model=free_vision_model,
                        detect_model=free_vision_model,
                        user_gender=user_gender,
                    )
                except Exception as exc:
                    logger.warning("Failed to build Free Gemini GarmentVisionService; falling back to on-prem Eyes: %s", exc)
                    try:
                        return GarmentVisionService(provider="gemma", model="Eyes v1", user_gender=user_gender)
                    except Exception:
                        pass

        # 5) Platform default fallback (e.g., tester user with no explicit ai_configuration):
        active_server_provider = eyes_override.get_cached_active_provider()
        try:
            default_m = "gemini-3.5-flash-lite" if active_server_provider == "gemini" else "Eyes v1"
            return GarmentVisionService(provider=active_server_provider, model=default_m, user_gender=user_gender)
        except Exception as exc:
            logger.warning("Failed to build DressApp platform GarmentVisionService: %s", exc)

    if api_key:
        try:
            return GarmentVisionService(api_key=api_key, model="gemini-3.5-flash-lite", provider="gemini", user_gender=user_gender)
        except Exception as exc:
            logger.warning("Failed to build explicit key GarmentVisionService: %s", exc)

    if user_gender:
        try:
            from app.services import eyes_override
            active_server_provider = eyes_override.get_cached_active_provider()
            return GarmentVisionService(
                provider=active_server_provider,
                user_gender=user_gender,
            )
        except Exception as exc:
            logger.warning("Failed to build gender-scoped fallback GarmentVisionService: %s", exc)

    return garment_vision_service
