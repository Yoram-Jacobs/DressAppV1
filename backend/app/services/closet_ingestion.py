"""backend/app/services/closet_ingestion.py

Deep, HTTP-free orchestrator for Closet garment analysis streams, idempotent credit
ledger settlement, single-item re-analysis, and batch re-analysis workflows.

Contains zero FastAPI ``Request`` / ``StreamingResponse`` imports so ingestion and
re-analysis business rules can be tested cleanly in isolation.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, AsyncIterator, Awaitable, Callable

from app.services import closet_service, repos
from app.services.credit_manager import (
    MIN_CLUSTER_RECONSTRUCTION_CREDITS,
    can_use_cluster_pipeline,
    compute_nano_banana_monthly_state,
    get_available_reconstruction_credits,
)
from app.services.translation_service import normalize_lang
from app.services.vision import (
    _is_unidentifiable,
    is_cluster_or_rack_analysis,
    resolve_garment_gender,
)

logger = logging.getLogger(__name__)

ANALYSIS_OVERWRITE_KEYS = (
    "title",
    "name",
    "caption",
    "category",
    "sub_category",
    "item_type",
    "brand",
    "gender",
    "dress_code",
    "fit",
    "season",
    "tradition",
    "colors",
    "fabric_materials",
    "pattern",
    "state",
    "condition",
    "quality",
    "repair_advice",
    "tags",
    "footwear_anatomy",
    "garment_anatomy",
)

BATCH_ANALYSIS_KEYS = (
    "title",
    "name",
    "caption",
    "category",
    "sub_category",
    "item_type",
    "brand",
    "gender",
    "dress_code",
    "season",
    "tradition",
    "colors",
    "fabric_materials",
    "pattern",
    "state",
    "condition",
    "quality",
    "repair_advice",
    "tags",
)


class CreditsLedger:
    """Idempotent credit deduction/refund ledger preventing double refunds across HTTP adapters."""

    def __init__(
        self,
        *,
        db: Any,
        user: dict[str, Any],
        initial_cost: int,
        refund_fn: Callable[[int], Awaitable[None]],
        deduct_fn: Callable[..., Awaitable[Any]],
    ) -> None:
        self.db = db
        self.user = user
        self.initial_cost = max(0, int(initial_cost or 0))
        self._refund_fn = refund_fn
        self._deduct_fn = deduct_fn
        self.refunded_amount = 0

    @property
    def remaining_refundable(self) -> int:
        return max(0, self.initial_cost - self.refunded_amount)

    async def refund_partial(self, amount: int) -> int:
        to_refund = min(max(0, int(amount or 0)), self.remaining_refundable)
        if to_refund <= 0:
            return 0
        self.refunded_amount += to_refund
        await self._refund_fn(to_refund)
        return to_refund

    async def refund_all(self) -> int:
        return await self.refund_partial(self.remaining_refundable)

    async def settle_completion(
        self,
        *,
        eff_mode: str,
        cutout_only: bool,
        analyzed_items_count: int,
        reconstructed_count: int,
        mass_restricted_count: int,
    ) -> dict[str, Any] | None:
        """Apply final partial refunds and post-analysis charges identically across NDJSON/JSON."""
        if mass_restricted_count > 0:
            await self.refund_partial(mass_restricted_count)

        recon_count = int(
            reconstructed_count or (analyzed_items_count if eff_mode == "mass" else 0) or 0
        )
        nano_banana_monthly: dict[str, Any] | None = None
        if recon_count > 0 and not cutout_only:
            try:
                await self._deduct_fn(
                    self.db, self.user, cost=recon_count, operation="mass_reconstruct"
                )
            except Exception as mass_err:
                logger.warning("Failed to record mass_reconstruct monthly usage: %s", mass_err)
            try:
                fresh_u = await self.db.users.find_one({"id": self.user["id"]}) or self.user
                nano_banana_monthly = compute_nano_banana_monthly_state(fresh_u)
            except Exception:
                pass

        non_mass_items = max(0, analyzed_items_count - recon_count)
        effective_paid_cost = max(0, self.initial_cost - mass_restricted_count)
        if (
            not cutout_only
            and eff_mode != "mass"
            and non_mass_items > effective_paid_cost
        ):
            extra_garments = non_mass_items - effective_paid_cost
            try:
                await self._deduct_fn(
                    self.db,
                    self.user,
                    cost=extra_garments,
                    operation="analyze_multi_garment",
                )
            except Exception as extra_err:
                logger.warning("Failed to deduct extra multi-garment credits: %s", extra_err)

        return nano_banana_monthly


def _mass_restricted_payload(frame: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    return {
        "type": "mass_restricted",
        "image_index": frame.get("image_index", 0),
        "code": "mass_pipeline_tier_restricted",
        "i18n_key": "addItem.pipeline.massClusterFreeBlocked",
        "required_credits": MIN_CLUSTER_RECONSTRUCTION_CREDITS,
        "available_credits": get_available_reconstruction_credits(user),
        "message": (
            "Cluster garment uploading (garments hanging in a closet, on hangers, on a shoe rack, or in a pile) "
            "uses Nano Banana AI studio reconstruction and requires a Manager or Professional plan, or at least "
            f"{MIN_CLUSTER_RECONSTRUCTION_CREDITS} AI reconstruction credits on the Free plan."
        ),
    }


async def stream_analyze_outfit(
    *,
    vision_service: Any,
    raw_list: list[bytes],
    user: dict[str, Any],
    db: Any,
    payload: Any,
    eff_mode: str,
    nb_remaining: int,
    user_lang: str,
    user_gender: str | None,
    ledger: CreditsLedger,
    find_duplicate_fn: Callable[[str, dict[str, Any]], Awaitable[dict[str, Any] | None]],
    save_item_fn: Callable[[dict[str, Any], Any], Awaitable[Any]],
    get_source_meta_fn: Callable[[Any, int], dict[str, Any]],
    build_dup_payload_fn: Callable[..., dict[str, Any]],
    build_auto_save_item_fn: Callable[..., Any],
    lean_item_doc_fn: Callable[[Any], Any],
    is_disconnected_fn: Callable[[], bool] | None = None,
    safe_analysis_fn: Callable[[dict[str, Any]], dict[str, Any]] = closet_service.safe_analysis,
) -> AsyncIterator[dict[str, Any]]:
    """Single canonical garment-ingestion stream yielding normalized protocol frames."""
    analyzed_items_count = 0
    auto_saved_count = 0
    mass_restricted_count = 0
    items_meta: list[dict[str, Any]] = []
    cutout_items: list[dict[str, Any]] = []

    auto_save_enabled = bool(getattr(payload, "auto_save", False))
    cutout_only = bool(getattr(payload, "cutout_only", False))

    try:
        streamer = vision_service.analyze_outfits_stream(
            raw_list,
            language=user_lang,
            cutout_only=cutout_only,
            user_gender=user_gender,
            mode=eff_mode,
            max_reconstructions=nb_remaining,
            user=user,
            wait_for_matte=auto_save_enabled,
        )

        async for frame in streamer:
            ftype = frame.get("type")
            if ftype == "detect":
                items_meta = frame.get("items_meta") or []
                if cutout_only:
                    cutout_items = [
                        {
                            "label": meta.get("label"),
                            "kind": meta.get("kind"),
                            "bbox": meta.get("bbox"),
                            "crop_base64": meta.get("crop_base64"),
                            "crop_mime": meta.get("crop_mime", "image/png"),
                            "analysis": {},
                            "potential_duplicate": None,
                            "reconstruction_advised": False,
                            "one_pass": False,
                            "defer_matte": frame.get("defer_matte", meta.get("defer_matte", False)),
                            "needs_reconstruction": False,
                            "reconstruction_reasons": [],
                        }
                        for meta in items_meta
                    ]
                    yield {**frame, "_cutout_items": cutout_items}
                else:
                    yield frame

            elif ftype in ("progress", "field", "item_skip"):
                yield frame

            elif ftype == "matte":
                idx = frame.get("index", -1)
                if 0 <= idx < len(items_meta):
                    items_meta[idx]["crop_base64"] = frame.get("crop_base64")
                    items_meta[idx]["crop_mime"] = frame.get("crop_mime", "image/png")
                if cutout_only and 0 <= idx < len(cutout_items):
                    cutout_items[idx]["crop_base64"] = frame.get("crop_base64")
                    cutout_items[idx]["crop_mime"] = frame.get("crop_mime", "image/png")
                yield frame

            elif ftype == "mass_restricted":
                mass_restricted_count += 1
                yield frame

            elif ftype == "item":
                idx = frame.get("index", -1)
                meta = items_meta[idx] if 0 <= idx < len(items_meta) else {}
                analysis = safe_analysis_fn(frame.get("analysis") or {})

                if is_cluster_or_rack_analysis(analysis) and not can_use_cluster_pipeline(user):
                    logger.info(
                        "ingestion stream: blocking cluster upload for free user on item %d (%s)",
                        idx,
                        analysis.get("title"),
                    )
                    mass_restricted_count += 1
                    yield _mass_restricted_payload(frame, user)
                    continue

                if _is_unidentifiable(analysis):
                    yield {
                        "type": "item_skip",
                        "index": idx,
                        "image_index": frame.get("image_index"),
                        "reason": "unidentifiable",
                    }
                    continue

                img_idx = frame.get("image_index", 0) or 0
                src_meta = get_source_meta_fn(payload, img_idx)
                parent_img_bytes = (
                    raw_list[img_idx]
                    if (
                        (eff_mode == "single" or meta.get("pipeline_mode") == "single")
                        and len(items_meta) <= 1
                        and 0 <= img_idx < len(raw_list)
                    )
                    else None
                )
                eff_crop_b64 = frame.get("crop_base64") or meta.get("crop_base64")
                eff_crop_mime = frame.get("crop_mime") or meta.get(
                    "crop_mime",
                    "image/png" if str(eff_crop_b64).startswith("iVBORw") else "image/jpeg",
                )
                dup_payload = build_dup_payload_fn(
                    analysis=analysis,
                    eff_crop_b64=eff_crop_b64,
                    eff_crop_mime=eff_crop_mime,
                    parent_img_bytes=parent_img_bytes,
                    source_meta=src_meta,
                )
                dup = None
                try:
                    dup = await find_duplicate_fn(user["id"], dup_payload)
                except Exception as dup_err:
                    logger.warning("Duplicate check failed: %s", dup_err)

                disconnected = bool(is_disconnected_fn()) if is_disconnected_fn else False
                dup_reason = str((dup or {}).get("match_reason") or "")
                is_exact_dup = dup_reason in ("visual_hash_exact", "parent_photo_exact_match")
                should_auto_save = auto_save_enabled and (
                    not dup or (disconnected and not is_exact_dup)
                )

                saved_doc = None
                if dup and not should_auto_save:
                    logger.info(
                        "Duplicate gatekeeper flagged item '%s' as duplicate of '%s' (id=%s, reason=%s) for user %s",
                        analysis.get("name") or analysis.get("title"),
                        dup.get("title"),
                        dup.get("id"),
                        dup_reason,
                        user["id"],
                    )
                elif should_auto_save:
                    try:
                        item_in = build_auto_save_item_fn(
                            analysis=analysis,
                            eff_crop_b64=eff_crop_b64,
                            eff_crop_mime=eff_crop_mime,
                            meta=meta,
                            frame=frame,
                            payload=payload,
                            source_meta=src_meta,
                            user_lang=user_lang,
                            is_duplicate=bool(dup),
                        )
                        res = await save_item_fn(user, item_in)
                        raw_saved = (
                            res
                            if (isinstance(res, dict) and "id" in res)
                            else (res.get("item") if isinstance(res, dict) else res)
                        )
                        saved_doc = lean_item_doc_fn(raw_saved)
                        if isinstance(saved_doc, dict):
                            auto_saved_count += 1
                            logger.info(
                                "Auto-saved analyzed item %s (%s - %s) to closet for user %s (disconnected=%s)",
                                saved_doc.get("id"),
                                saved_doc.get("category"),
                                saved_doc.get("sub_category"),
                                user["id"],
                                disconnected,
                            )
                    except Exception as save_err:
                        logger.exception(
                            "Failed to auto-save item to closet for user %s: %s",
                            user["id"],
                            save_err,
                        )

                analyzed_items_count += 1
                thumb_url = (
                    saved_doc.get("thumbnail_data_url")
                    if (saved_doc and saved_doc.get("thumbnail_data_url"))
                    else (f"data:{eff_crop_mime};base64,{eff_crop_b64}" if eff_crop_b64 else None)
                )
                yield {
                    "type": "item",
                    "index": idx,
                    "image_index": frame.get("image_index"),
                    "item_id": saved_doc.get("id") if saved_doc else None,
                    "saved": bool(saved_doc),
                    "item_doc": saved_doc,
                    "label": meta.get("label"),
                    "kind": meta.get("kind"),
                    "bbox": meta.get("bbox"),
                    "pipeline_mode": meta.get("pipeline_mode"),
                    "reconstructed": bool(frame.get("reconstructed", False)),
                    "crop_base64": eff_crop_b64,
                    "crop_mime": eff_crop_mime,
                    "clean_image_url": saved_doc.get("clean_image_url") if saved_doc else None,
                    "original_image_url": saved_doc.get("original_image_url") if saved_doc else None,
                    "thumbnail_data_url": thumb_url,
                    "analysis": analysis,
                    "potential_duplicate": dup,
                    "reconstruction_advised": False,
                    "one_pass": False,
                    "defer_matte": frame.get("defer_matte", meta.get("defer_matte", False)),
                    "needs_reconstruction": frame.get("needs_reconstruction", False),
                    "reconstruction_reasons": frame.get("reconstruction_reasons", []),
                }

            elif ftype == "done":
                recon_count = int(
                    frame.get("reconstructed_count")
                    or (analyzed_items_count if eff_mode == "mass" else 0)
                    or 0
                )
                nb_state = await ledger.settle_completion(
                    eff_mode=eff_mode,
                    cutout_only=cutout_only,
                    analyzed_items_count=analyzed_items_count,
                    reconstructed_count=recon_count,
                    mass_restricted_count=mass_restricted_count,
                )
                done_frame = dict(frame)
                if nb_state is not None:
                    done_frame["nano_banana_monthly"] = nb_state
                disconnected = bool(is_disconnected_fn()) if is_disconnected_fn else False
                logger.info(
                    "/analyze pipeline completed for user %s (disconnected=%s): analyzed=%d auto_saved=%d",
                    user["id"],
                    disconnected,
                    analyzed_items_count,
                    auto_saved_count,
                )
                yield done_frame

            elif ftype == "error":
                if analyzed_items_count == 0:
                    await ledger.refund_all()
                yield frame
                return

    except Exception as exc:  # noqa: BLE001
        logger.exception("Analyze pipeline error: %s", exc)
        if analyzed_items_count == 0:
            await ledger.refund_all()
        yield {
            "type": "error",
            "status": 503,
            "message": "Garment analyzer hit an unexpected error. Please try again.",
        }


async def reanalyze_single_item(
    raw_bytes: bytes,
    *,
    vision_service: Any,
    user: dict[str, Any],
    language: str | None = None,
    locked_fields: list[str] | tuple[str, ...] | None = None,
    existing_doc: dict[str, Any] | None = None,
    fill_empty_only: bool = False,
    analyze_lock: Any = None,
) -> dict[str, Any] | None:
    """Re-analyze a single garment image and compute the filtered field-update patch."""
    raw_lang = language.strip() if isinstance(language, str) else ""
    user_lang = normalize_lang(raw_lang or (user or {}).get("preferred_language") or "en")

    if analyze_lock is not None:
        async with analyze_lock:
            parsed = await vision_service.analyze(raw_bytes, language=user_lang)
    else:
        parsed = await vision_service.analyze(raw_bytes, language=user_lang)

    analysis = closet_service.safe_analysis(parsed, language=user_lang)
    if _is_unidentifiable(analysis):
        return None

    locked = set(locked_fields or (existing_doc or {}).get("receipt_locked_fields") or [])
    current_doc = existing_doc or {}
    update_doc: dict[str, Any] = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }

    for key in ANALYSIS_OVERWRITE_KEYS:
        if key not in analysis:
            continue
        if fill_empty_only:
            if key in locked:
                continue
            current_val = current_doc.get(key)
            if current_val or current_val == 0:
                continue
        update_doc[key] = analysis[key]

    colors_list = analysis.get("colors") or []
    if colors_list and isinstance(colors_list, list) and isinstance(colors_list[0], dict):
        first_colour = colors_list[0].get("name")
        if first_colour and (
            not fill_empty_only or ("color" not in locked and not current_doc.get("color"))
        ):
            update_doc["color"] = first_colour

    materials_list = analysis.get("fabric_materials") or []
    if materials_list and isinstance(materials_list, list) and isinstance(materials_list[0], dict):
        first_mat = materials_list[0].get("name")
        if first_mat and (
            not fill_empty_only or ("material" not in locked and not current_doc.get("material"))
        ):
            update_doc["material"] = first_mat

    return update_doc


def _normalize_rotation_degrees(value: Any) -> int:
    try:
        deg = int(round(float(value or 0))) % 360
    except (TypeError, ValueError):
        return 0
    return deg if deg in (90, 180, 270) else 0


def _is_upside_down_top_silhouette(raw_bytes: bytes, category: str | None) -> bool:
    """Geometric safety check for upside-down short-sleeve tops/polos (RGBA cutouts).

    Upright tops have their widest horizontal span (shoulders + sleeves) in the UPPER
    half. Upside-down tops place the narrow flat hem at the top and wide sleeves below.
    """
    cat_l = (category or "").strip().lower()
    if cat_l not in ("top", ""):
        return False
    try:
        import io
        import numpy as np
        from PIL import Image

        im = Image.open(io.BytesIO(raw_bytes)).convert("RGBA")
        alpha = np.array(im.split()[-1]) >= 128
        if float(alpha.mean()) > 0.90 or not alpha.any():
            return False
        ys, xs = np.where(alpha)
        y0, y1 = int(ys.min()), int(ys.max()) + 1
        bh = y1 - y0
        if bh < 40:
            return False
        # Compute per-row foreground span across top 40% vs bottom 40% (skip extreme 6% hem/collar tip).
        t_start = y0 + int(bh * 0.08)
        t_end = y0 + int(bh * 0.42)
        b_start = y0 + int(bh * 0.56)
        b_end = y0 + int(bh * 0.88)
        row_widths = []
        for y in range(y0, y1):
            rxs = np.where(alpha[y])[0]
            row_widths.append(int(rxs[-1] - rxs[0] + 1) if len(rxs) else 0)
        top_w = max(row_widths[t_start - y0 : t_end - y0] or [0])
        bot_w = max(row_widths[b_start - y0 : b_end - y0] or [0])
        widest_y = int(np.argmax(row_widths))
        if top_w > 0 and widest_y >= int(bh * 0.52) and bot_w >= top_w * 1.28:
            return True
    except Exception:
        pass
    return False


async def detect_garment_orientation(
    raw_bytes: bytes,
    *,
    vision_service: Any = None,
) -> int | None:
    """Dedicated lightweight orientation check (0/90/180/270 clockwise).

    Returns ``None`` when the Gemini check is unavailable or fails so callers can
    safely fall back to geometric heuristics without letting those heuristics
    override an explicit ``0`` (upright) verdict.
    """
    if not raw_bytes:
        return None
    gem = None
    if vision_service is not None and hasattr(vision_service, "_get_gemini"):
        try:
            gem = vision_service._get_gemini()
        except Exception:
            gem = None
    if gem is None:
        try:
            from app.services.gemini_client import GeminiClient

            gem = GeminiClient()
        except Exception:
            return None
    try:
        from app.services.vision.image import _shrink_for_vision
        from app.services.vision.llm import _extract_json

        # Always composite transparent RGBA cutouts over white before sending to Gemini
        # so dark garments (e.g. black polo shirts) are never black-on-black!
        orient_bytes = _shrink_for_vision(raw_bytes, max_side=512, q=88)
        prompt = (
            "Look ONLY at the orientation of this garment or shoe photo. "
            "Where is the TOP of the item (collar/neckline/shoulders for tops, "
            "waistband/belt loops for bottoms, ankle opening/laces/shaft for shoes/boots) "
            "and where is the BOTTOM (hem for tops, leg cuffs for bottoms, sole for shoes/boots)? "
            "If the collar/placket/waistband is at the BOTTOM and the flat hem/cuffs/sole is at the TOP, "
            "top_is_at='bottom' and rotation_degrees=180. "
            'Return ONLY JSON: {"top_is_at": "top"|"bottom"|"left"|"right", "rotation_degrees": 0|90|180|270}'
        )
        for attempt in range(2):
            try:
                res_text = await gem.vision(
                    user_parts=[prompt, (orient_bytes, "image/jpeg")],
                    response_mime_type="application/json",
                    temperature=0.0,
                    max_tokens=128,
                )
                parsed = _extract_json(res_text or "")
                logger.info("detect_garment_orientation parsed=%s", parsed)
                if isinstance(parsed, dict):
                    deg = _normalize_rotation_degrees(parsed.get("rotation_degrees"))
                    if deg in (90, 180, 270):
                        return deg
                    top_at = str(parsed.get("top_is_at") or "").strip().lower()
                    if top_at == "bottom":
                        return 180
                    if top_at == "left":
                        return 90
                    if top_at == "right":
                        return 270
                    return 0
            except Exception as inner_exc:
                if attempt == 0:
                    import asyncio as _asyncio

                    await _asyncio.sleep(0.5)
                    continue
                logger.warning("detect_garment_orientation failed after retry: %s", inner_exc)
    except Exception as exc:
        logger.warning("detect_garment_orientation skipped: %s", exc)
    return None


_SEG_KIND_TO_CATEGORY: dict[str, str] = {
    "top": "Top",
    "bottom": "Bottom",
    "outerwear": "Outerwear",
    "dress": "Full Body",
    "full_body": "Full Body",
    "footwear": "Footwear",
    "shoes": "Footwear",
    "accessory": "Accessories",
    "headwear": "Accessories",
    "bag": "Accessories",
}


def _should_split_multi_garment(
    parsed_garments: list[dict[str, Any]],
    *,
    primary_category: str | None,
) -> bool:
    """Only split secondary items when a real multi-garment / worn outfit is present.

    Prevents standalone studio boots/shoes (where SegFormer hallucinates ``skirt``
    or ``pants`` on the boot shaft) from splitting into shredded duplicate items.
    """
    if len(parsed_garments) < 2:
        return False
    has_human = any(
        bool(g.get("has_human_head"))
        or bool(g.get("has_human_skin"))
        or (
            g.get("_human_mask_full") is not None
            and bool(getattr(g.get("_human_mask_full"), "any", lambda: False)())
        )
        for g in parsed_garments
    )
    prim_norm = (primary_category or "").strip().lower()
    if prim_norm in ("footwear", "shoes") and not has_human:
        return False
    if has_human:
        return True
    # Without a detected person, require >=2 meaningful, distinct coarse categories
    # and never split if one of them is just Footwear + hallucinated bottom fragment.
    sig_kinds = set()
    for g in parsed_garments:
        m = g.get("mask")
        if m is None:
            continue
        try:
            if int(m.size) > 0 and (int(m.sum()) / float(m.size)) >= 0.04:
                sig_kinds.add(str(g.get("category") or "").strip().lower())
        except Exception:
            continue
    return len(sig_kinds) >= 2 and not (sig_kinds <= {"footwear", "bottom"})


def _is_truncated_split_mask(mask: Any, category: str) -> bool:
    """Reject secondary masks cut off at the frame border or collapsed into thin strips.

    Prevents cropped full-body outfit photos from spawning cut-off cargo shorts
    (only top 22% of shorts at bottom edge) or horizontal collar/hem strips
    misclassified as a "White Leather Belt".
    """
    try:
        import numpy as np

        arr = np.asarray(mask) > 0
        if arr.ndim != 2 or not arr.any():
            return True
        H, W = arr.shape
        ys, xs = np.where(arr)
        y0, y1 = int(ys.min()), int(ys.max())
        x0, x1 = int(xs.min()), int(xs.max())
        bh = y1 - y0 + 1
        bw = x1 - x0 + 1
        cat_l = (category or "").strip().lower()
        if cat_l in ("bottom", "pants", "shorts", "skirt", "top", "outerwear", "full body", "dress"):
            if bh < 0.30 * H:
                return True
            if bw > bh * 2.8:
                return True
        if cat_l in ("bottom", "pants", "shorts", "skirt") and y1 >= H - 5 and bh < 0.38 * H:
            return True
        if cat_l in ("top", "outerwear") and y0 <= 5 and bh < 0.30 * H:
            return True
        return False
    except Exception:
        return False


async def _split_secondary_garments(
    *,
    db: Any,
    user: dict[str, Any],
    source_item: dict[str, Any],
    upright_raw: bytes,
    parent_sha: str | None,
    primary_mask: Any,
    parsed_garments: list[dict[str, Any]],
    vision_service: Any,
    analyze_lock: Any,
    reader: Callable[[str], Awaitable[bytes | None]],
    user_lang: str,
    user_gender: str | None,
) -> list[dict[str, Any]]:
    """Create isolated closet_items for secondary garments in a full-body / multi-item photo."""
    if not parent_sha or not parsed_garments or primary_mask is None:
        return []
    if not _should_split_multi_garment(
        parsed_garments, primary_category=source_item.get("category")
    ):
        return []
    # Idempotency guard: never double-split the same parent photo.
    existing_child = await repos.find_one(
        db.closet_items,
        {"user_id": user["id"], "parent_image_sha256": parent_sha},
    )
    if existing_child:
        return []

    from app.models.schemas import ClosetItem
    from app.services.garment_visuals import GarmentVisuals

    created: list[dict[str, Any]] = []
    primary_cat_norm = (source_item.get("category") or "").strip().lower()

    for g in parsed_garments:
        mask = g.get("mask")
        if mask is None or mask is primary_mask:
            continue
        try:
            area = int(mask.sum())
            total = int(mask.size)
        except Exception:
            continue
        # Require meaningful garment area (>= 4% of image) to avoid noisy slivers.
        if total <= 0 or (area / float(total)) < 0.04:
            continue

        sec_kind = str(g.get("category") or "").strip().lower()
        sec_cat = _SEG_KIND_TO_CATEGORY.get(sec_kind, "Top")
        if _is_truncated_split_mask(mask, sec_cat):
            logger.info(
                "Skipping truncated secondary split mask (kind=%s, source=%s)",
                sec_kind,
                source_item.get("id"),
            )
            continue
        cutout = await GarmentVisuals.generate_clean_cutout(
            upright_raw,
            category=sec_cat,
            use_segformer=True,
            fallback_to_matte_crop=True,
            fit_to_card=True,
            upload=True,
            parsed_garments=parsed_garments,
            target_mask=mask,
            target_label=g.get("label"),
        )
        if not cutout.clean_image_url:
            continue

        sec_raw = await reader(cutout.clean_image_url) or upright_raw
        # Guard against shredded / empty split cutouts (< 10% solid alpha for apparel).
        try:
            from app.services.vision.image import _solid_alpha_coverage

            cov = _solid_alpha_coverage(sec_raw)
            min_cov = 0.10 if sec_cat in ("Top", "Bottom", "Outerwear", "Full Body") else 0.04
            if cov is not None and cov < min_cov:
                continue
        except Exception:
            pass

        if analyze_lock is not None:
            async with analyze_lock:
                sec_parsed = await vision_service.analyze(
                    sec_raw, language=user_lang, user_gender=user_gender
                )
        else:
            sec_parsed = await vision_service.analyze(
                sec_raw, language=user_lang, user_gender=user_gender
            )
        sec_analysis = closet_service.safe_analysis(sec_parsed, language=user_lang)
        if _is_unidentifiable(sec_analysis):
            continue
        # Prevent duplicate-category split of the same single studio item (e.g. two Dr. Martens boots).
        sec_resolved_cat = (sec_analysis.get("category") or sec_cat).strip().lower()
        if sec_resolved_cat == primary_cat_norm:
            continue

        sec_item = ClosetItem(
            user_id=user["id"],
            source=source_item.get("source") or "Private",
            title=sec_analysis.get("title") or g.get("label") or "Imported garment",
            category=sec_analysis.get("category") or sec_cat,
            brand=source_item.get("brand"),
            clean_image_status=cutout.clean_image_status,
        )
        doc = sec_item.model_dump()
        doc["original_image_url"] = source_item.get("original_image_url")
        doc["clean_image_url"] = cutout.clean_image_url
        doc["clean_image_status"] = cutout.clean_image_status
        doc["parent_image_sha256"] = parent_sha
        for key in BATCH_ANALYSIS_KEYS:
            val = sec_analysis.get(key)
            if val is not None:
                doc[key] = val
        c_list = sec_analysis.get("colors") or []
        if c_list and isinstance(c_list, list) and isinstance(c_list[0], dict) and c_list[0].get("name"):
            doc["color"] = c_list[0]["name"]
        m_list = sec_analysis.get("fabric_materials") or []
        if m_list and isinstance(m_list, list) and isinstance(m_list[0], dict) and m_list[0].get("name"):
            doc["material"] = m_list[0]["name"]

        await repos.insert(db.closet_items, doc)
        created.append({"id": doc["id"], "title": doc.get("title"), "split_from": source_item.get("id")})
    return created


async def reanalyze_items_batch(
    db: Any,
    items: list[dict[str, Any]],
    user: dict[str, Any],
    *,
    vision_service: Any,
    job_tracker: dict[str, dict[str, Any]] | None = None,
    job_id: str | None = None,
    analyze_lock: Any = None,
    read_bytes_fn: Callable[[str], Awaitable[bytes | None]] | None = None,
    is_group: bool = False,
    group_id: str | None = None,
    matte_missing_clean: bool = False,
    force_rematte: bool = False,
    split_multi_garments: bool = False,
) -> dict[str, Any]:
    """Unified background re-analysis loop shared across migration and group edits."""
    reader = read_bytes_fn or closet_service.read_image_bytes_from_url
    user_lang = (user or {}).get("preferred_language") or "en"
    user_gender = resolve_garment_gender(user)

    imported = 0
    skipped = 0
    processed_items: list[dict[str, Any]] = []

    try:
        for item_doc in items:
            item_id = item_doc.get("id")
            if not item_id:
                skipped += 1
                continue
            try:
                variants = item_doc.get("image_variants") or {}
                # When force-rematting (e.g. fixing full-body or upside-down imports),
                # start from original_image_url so prior bad cutouts don't compound.
                if force_rematte:
                    image_url = (
                        item_doc.get("original_image_url")
                        or item_doc.get("clean_image_url")
                        or item_doc.get("cutout_url")
                        or (variants.get("webp") or {}).get("large")
                        or (variants.get("webp") or {}).get("medium")
                        or item_doc.get("reconstructed_image_url")
                        or variants.get("original")
                        or item_doc.get("image_url")
                    )
                else:
                    image_url = (
                        item_doc.get("clean_image_url")
                        or item_doc.get("original_image_url")
                        or item_doc.get("cutout_url")
                        or (variants.get("webp") or {}).get("large")
                        or (variants.get("webp") or {}).get("medium")
                        or item_doc.get("reconstructed_image_url")
                        or variants.get("original")
                        or item_doc.get("image_url")
                    )
                if not image_url:
                    skipped += 1
                    continue

                raw = await reader(image_url)
                if not raw:
                    skipped += 1
                    continue

                # 1. Analyze FIRST so matting gets the true category and upright rotation_degrees.
                if analyze_lock is not None:
                    async with analyze_lock:
                        parsed = await vision_service.analyze(
                            raw, language=user_lang, user_gender=user_gender
                        )
                else:
                    parsed = await vision_service.analyze(
                        raw, language=user_lang, user_gender=user_gender
                    )

                rotation_deg = _normalize_rotation_degrees(
                    parsed.get("rotation_degrees") if isinstance(parsed, dict) else 0
                )
                analysis = closet_service.safe_analysis(parsed, language=user_lang)
                true_category = analysis.get("category") or item_doc.get("category")

                needs_matte = (
                    force_rematte
                    or (matte_missing_clean and not item_doc.get("clean_image_url"))
                    or (matte_missing_clean and rotation_deg in (90, 180, 270))
                )
                # Dedicated lightweight orientation check when the 17-field pass returned 0.
                # Guarded by analyze_lock so concurrent save-crops batches never 429 each other.
                if needs_matte and rotation_deg == 0:
                    try:
                        if analyze_lock is not None:
                            async with analyze_lock:
                                orient_deg = await detect_garment_orientation(
                                    raw, vision_service=vision_service
                                )
                        else:
                            orient_deg = await detect_garment_orientation(
                                raw, vision_service=vision_service
                            )
                        if orient_deg in (90, 180, 270):
                            rotation_deg = orient_deg
                            logger.info(
                                "Batch reanalyze orientation check rotated item %s by %d deg",
                                item_id,
                                rotation_deg,
                            )
                        elif orient_deg is None and _is_upside_down_top_silhouette(raw, true_category):
                            rotation_deg = 180
                            logger.info(
                                "Batch reanalyze geometric silhouette fallback rotated top %s by 180 deg",
                                item_id,
                            )
                    except Exception as o_exc:
                        logger.warning("Batch reanalyze orientation check failed for %s: %s", item_id, o_exc)

                cutout_patch: dict[str, Any] = {}
                upright_raw = raw
                parsed_garments: list[dict[str, Any]] = []
                primary_mask = None
                parent_sha: str | None = None

                if needs_matte:
                    from app.config import settings
                    from app.services.garment_visuals import GarmentVisuals
                    from app.services.vision.image import rotate_image_bytes

                    if rotation_deg in (90, 180, 270):
                        upright_raw = rotate_image_bytes(raw, rotation_deg)
                        try:
                            new_orig = await GarmentVisuals.upload_visual_url(
                                upright_raw, fit_to_card=False, max_dim=1024, quality=85
                            )
                            if new_orig:
                                cutout_patch["original_image_url"] = new_orig
                        except Exception as up_exc:
                            logger.debug("Rotation original upload skipped: %s", up_exc)
                        new_fp = GarmentVisuals.compute_visual_fingerprints(upright_raw)
                        parent_sha = new_fp.source_sha256
                        if new_fp.source_phash:
                            cutout_patch["source_phash"] = new_fp.source_phash
                        if new_fp.source_color_sig:
                            cutout_patch["source_color_sig"] = new_fp.source_color_sig
                        if new_fp.source_sha256:
                            cutout_patch["source_sha256"] = new_fp.source_sha256
                    else:
                        parent_sha = GarmentVisuals.compute_visual_fingerprints(raw).source_sha256

                    if settings.USE_LOCAL_CLOTHING_PARSER:
                        try:
                            from app.services import clothing_parser as _cp
                            from app.services.closet_service import pick_segformer_mask_for_category

                            parsed_garments = await _cp.parse_garments(upright_raw) or []
                            # If Gemini flagged a busy full-body/scene photo as Unidentifiable/Accessories,
                            # rescue the largest real apparel garment detected by SegFormer!
                            if _is_unidentifiable(analysis) and parsed_garments:
                                apparel_segs = [
                                    g for g in parsed_garments
                                    if str(g.get("category") or "").strip().lower() in ("top", "outerwear", "bottom", "dress", "footwear")
                                    and g.get("mask") is not None
                                ]
                                if apparel_segs:
                                    best_seg = max(apparel_segs, key=lambda g: int(g["mask"].sum()))
                                    true_category = _SEG_KIND_TO_CATEGORY.get(
                                        str(best_seg.get("category") or "").strip().lower(),
                                        "Top",
                                    )
                                    primary_mask = best_seg.get("mask")
                            if primary_mask is None:
                                primary_mask, _ = pick_segformer_mask_for_category(
                                    parsed_garments, true_category
                                )
                        except Exception as seg_exc:
                            logger.info("Batch reanalyze SegFormer skipped: %s", repr(seg_exc)[:160])
                            parsed_garments = []
                            primary_mask = None

                    cutout = await GarmentVisuals.generate_clean_cutout(
                        upright_raw,
                        category=true_category,
                        use_segformer=True,
                        fallback_to_matte_crop=True,
                        fit_to_card=True,
                        upload=True,
                        parsed_garments=parsed_garments or None,
                        target_mask=primary_mask,
                    )
                    cutout_patch["clean_image_status"] = cutout.clean_image_status
                    if cutout.clean_image_url:
                        cutout_patch["clean_image_url"] = cutout.clean_image_url

                # If initial analysis was unidentifiable (e.g. busy background / man + drawers),
                # re-analyze the freshly stripped cutout so we recover the true garment title/category!
                if _is_unidentifiable(analysis) and cutout_patch.get("clean_image_url"):
                    try:
                        stripped_bytes = await reader(cutout_patch["clean_image_url"])
                        if stripped_bytes:
                            if analyze_lock is not None:
                                async with analyze_lock:
                                    retry_parsed = await vision_service.analyze(
                                        stripped_bytes, language=user_lang, user_gender=user_gender
                                    )
                            else:
                                retry_parsed = await vision_service.analyze(
                                    stripped_bytes, language=user_lang, user_gender=user_gender
                                )
                            retry_analysis = closet_service.safe_analysis(retry_parsed, language=user_lang)
                            if not _is_unidentifiable(retry_analysis):
                                analysis = retry_analysis
                    except Exception as retry_exc:
                        logger.debug("Unidentifiable retry analyze skipped: %s", retry_exc)

                if _is_unidentifiable(analysis):
                    skipped += 1
                    continue

                update_doc: dict[str, Any] = {
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                    **cutout_patch,
                }
                for key in BATCH_ANALYSIS_KEYS:
                    val = analysis.get(key)
                    if val is not None:
                        update_doc[key] = val

                colours_list = analysis.get("colors") or []
                if colours_list and isinstance(colours_list, list) and isinstance(colours_list[0], dict):
                    if colours_list[0].get("name"):
                        update_doc["color"] = colours_list[0]["name"]

                materials_list = analysis.get("fabric_materials") or []
                if materials_list and isinstance(materials_list, list) and isinstance(materials_list[0], dict):
                    if materials_list[0].get("name"):
                        update_doc["material"] = materials_list[0]["name"]

                if is_group:
                    update_doc["group_analysis_status"] = "ready"
                    if isinstance(update_doc.get("tags"), list):
                        update_doc["tags"] = list(set(update_doc["tags"]))

                await repos.update(
                    db.closet_items,
                    {"id": item_id, "user_id": user["id"]},
                    update_doc,
                )
                imported += 1
                processed_items.append({"id": item_id, "title": update_doc.get("title")})

                # 2. If this was a full-body / multi-garment photo, split secondary worn items.
                if (
                    split_multi_garments
                    and len(parsed_garments) >= 2
                    and primary_mask is not None
                    and parent_sha
                ):
                    try:
                        created_secondary = await _split_secondary_garments(
                            db=db,
                            user=user,
                            source_item={**item_doc, **update_doc},
                            upright_raw=upright_raw,
                            parent_sha=parent_sha,
                            primary_mask=primary_mask,
                            parsed_garments=parsed_garments,
                            vision_service=vision_service,
                            analyze_lock=analyze_lock,
                            reader=reader,
                            user_lang=user_lang,
                            user_gender=user_gender,
                        )
                        imported += len(created_secondary)
                        processed_items.extend(created_secondary)
                    except Exception as split_exc:
                        logger.warning("Secondary garment split failed for %s: %s", item_id, split_exc)
            except Exception as exc:
                logger.warning("Batch reanalyze error for %s: %s", item_id, exc)
                skipped += 1

            if job_tracker is not None and job_id:
                job_tracker[job_id] = {
                    "status": "processing",
                    "imported": imported,
                    "skipped": skipped,
                    "total": len(items),
                    "items": processed_items,
                }
    finally:
        if is_group and group_id:
            try:
                await db.closet_items.update_many(
                    {
                        "user_id": user["id"],
                        "group_id": group_id,
                        "group_analysis_status": "pending",
                    },
                    {
                        "$set": {
                            "group_analysis_status": "ready",
                            "updated_at": datetime.now(timezone.utc).isoformat(),
                        }
                    },
                )
            except Exception as exc:
                logger.warning("Failed to finalize group_analysis_status: %s", exc)

    if job_tracker is not None and job_id:
        job_tracker[job_id] = {
            "status": "done",
            "imported": imported,
            "skipped": skipped,
            "total": len(items),
            "items": processed_items,
        }

    if imported > 0 and user.get("id"):
        try:
            from app.services.sync_service import broadcast_sync_event

            await broadcast_sync_event(
                user["id"],
                "closet_updated",
                {"reanalyzed": imported, "total": len(items)},
            )
        except Exception:
            pass

    return {"imported": imported, "skipped": skipped, "total": len(items), "items": processed_items}
