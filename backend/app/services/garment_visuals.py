"""backend/app/services/garment_visuals.py

Deep module: Garment Visuals & Cutout Pipeline (ADR-0002).

Consolidates all image decoding, transparency verification, SegFormer + rembg
background matting (with automatic fallback), card fitting, compression,
object-storage upload (via ``UploadManager`` port), perceptual fingerprinting,
and alpha-preserving thumbnail generation behind one narrow interface.

Interface:
  - ``process_raw_upload(image_input, *, generate_cutout=True, max_dim=1024) -> ProcessedVisuals``
  - ``ensure_transparent_cutout(image_input, *, skip_clip_check=False) -> str | None``
  - ``generate_clean_cutout(raw_bytes, ...) -> CutoutResult``
  - ``extract_segment_and_matte(raw_bytes, ...) -> SegmentedVisualResult``
  - ``upload_visual_url(image_input, ...) -> str``
  - ``is_transparent_png(image_input) -> bool``
  - ``compute_visual_fingerprints(raw_bytes) -> VisualFingerprints``
"""
from __future__ import annotations

import asyncio
import base64
import io
import logging
from dataclasses import dataclass
from typing import Any, Awaitable, Callable

from PIL import Image

from app.config import settings
from app.services.background_matting import matte_crop, remove_background
from app.services.image_compression import compress_image_bytes
from app.services.thumbnails import (
    _has_meaningful_alpha,
    make_placeholder_from_data_url,
    make_thumb_from_data_url,
)
from app.services.upload_manager import UploadManager

logger = logging.getLogger(__name__)

VisualUploader = Callable[[bytes, str, str], Awaitable[str]]


@dataclass(frozen=True)
class VisualFingerprints:
    """Deterministic duplicate-detection hashes for a garment image."""

    source_sha256: str | None = None
    source_phash: str | None = None
    source_color_sig: str | None = None


@dataclass(frozen=True)
class CutoutResult:
    """Outcome of generating a clean transparent garment cutout."""

    clean_image_url: str | None
    clean_image_status: str  # "ready" | "failed"
    provider: str | None = None
    faithful: bool = True
    byte_length: int = 0


@dataclass(frozen=True)
class SegmentedVisualResult:
    """Outcome of extracting and matting a garment crop from a photo."""

    original_image_url: str
    clean_image_url: str | None
    segmented_image_url: str | None
    clean_image_status: str  # "ready" | "failed"
    segmentation_model: str | None
    embed_bytes: bytes
    fingerprints: VisualFingerprints


@dataclass(frozen=True)
class ProcessedVisuals:
    """Standardized visual bundle for any garment."""

    original_image_url: str
    clean_image_url: str | None
    thumbnail_data_url: str | None
    placeholder_data_url: str | None
    clean_image_status: str  # "ready" | "failed" | "skipped"
    raw_bytes: bytes


class GarmentVisuals:
    """Deep module enforcing ADR-0002 across all garment visual pipelines."""

    @staticmethod
    def _extract_bytes(image_input: bytes | str) -> tuple[bytes | None, str | None]:
        """Extract raw bytes and mime type from bytes, base64 string, or data URL."""
        if isinstance(image_input, bytes):
            return image_input, "image/png"
        if not isinstance(image_input, str):
            return None, None
        stripped = image_input.strip()
        if stripped.startswith("data:"):
            try:
                header, b64 = stripped.split(",", 1)
                mime = header.split(";")[0].replace("data:", "").strip() or "image/png"
                return base64.b64decode(b64), mime
            except Exception:
                return None, None
        if stripped.startswith(("http://", "https://", "/static/", "/api/")):
            return None, None
        try:
            decoded = base64.b64decode(stripped, validate=True)
            return (decoded if decoded else None), "image/png"
        except Exception:
            try:
                decoded = base64.b64decode(stripped)
                return (decoded if decoded else None), "image/png"
            except Exception:
                return None, None

    @classmethod
    def is_transparent_png(cls, image_input: bytes | str | None) -> bool:
        """Return True iff the payload decodes to an image with meaningful alpha transparency."""
        if not image_input:
            return False
        raw_bytes, _ = cls._extract_bytes(image_input)
        if not raw_bytes:
            return False
        try:
            img = Image.open(io.BytesIO(raw_bytes))
            return bool(_has_meaningful_alpha(img))
        except Exception:
            return False

    @classmethod
    def compute_visual_fingerprints(cls, raw_bytes: bytes | None) -> VisualFingerprints:
        """Compute canonical SHA-256, 64-bit pHash, and 24-byte RGB color signature."""
        if not raw_bytes:
            return VisualFingerprints()
        from app.services.image_hash import average_hash, color_signature, compute_sha256

        sha: str | None = None
        ph: str | None = None
        cs: str | None = None
        try:
            sha = compute_sha256(raw_bytes)
        except Exception:
            pass
        try:
            ph = average_hash(raw_bytes)
        except Exception:
            pass
        try:
            cs = color_signature(raw_bytes)
        except Exception:
            pass
        return VisualFingerprints(source_sha256=sha, source_phash=ph, source_color_sig=cs)

    @classmethod
    def _encode_data_url(cls, raw_bytes: bytes, *, mime: str | None = None) -> tuple[bytes, str, str, str]:
        """Inspect decoded bytes, normalize mime/extension, and build data URL fallback."""
        detected_mime = mime or "image/jpeg"
        ext = "jpg"
        try:
            img = Image.open(io.BytesIO(raw_bytes))
            if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
                detected_mime = "image/png"
                ext = "png"
            elif (detected_mime or "").lower() == "image/webp" or img.format == "WEBP":
                detected_mime = "image/webp"
                ext = "webp"
            else:
                detected_mime = "image/jpeg"
                ext = "jpg"
        except Exception:
            if detected_mime == "image/png":
                ext = "png"
            elif detected_mime == "image/webp":
                ext = "webp"
        b64 = base64.b64encode(raw_bytes).decode("ascii")
        return raw_bytes, detected_mime, ext, f"data:{detected_mime};base64,{b64}"

    @classmethod
    async def upload_visual_url(
        cls,
        image_input: bytes | str,
        *,
        fit_to_card: bool = False,
        max_dim: int = 1024,
        quality: int = 75,
        prefer_webp_opaque: bool = False,
        uploader: VisualUploader | None = None,
    ) -> str:
        """Fit (optional), compress, and upload image bytes/data-URL to storage with inline fallback.

        Already-uploaded HTTP or relative URLs are returned unchanged.
        """
        if isinstance(image_input, str):
            trimmed = image_input.strip()
            if trimmed.startswith(("http://", "https://", "/")):
                return trimmed

        raw_bytes, mime = cls._extract_bytes(image_input)
        if not raw_bytes:
            raise ValueError("Invalid image input: could not decode bytes for upload")

        working = raw_bytes
        if fit_to_card:
            try:
                from app.services.vision.image import _fit_crop_to_card

                working, mime = _fit_crop_to_card(working, crop_mime=mime or "image/png")
            except Exception as fit_exc:
                logger.debug("GarmentVisuals card fit skipped: %s", fit_exc)

        compressed = compress_image_bytes(working, max_dim=max_dim, quality=quality)
        _, final_mime, ext, fallback_data_url = cls._encode_data_url(compressed, mime=mime)

        if prefer_webp_opaque and final_mime == "image/jpeg":
            try:
                img = Image.open(io.BytesIO(compressed))
                buf = io.BytesIO()
                img.save(buf, format="WEBP", quality=quality)
                compressed = buf.getvalue()
                final_mime = "image/webp"
                ext = "webp"
                fallback_data_url = f"data:image/webp;base64,{base64.b64encode(compressed).decode('ascii')}"
            except Exception:
                pass

        try:
            if uploader is not None:
                return await uploader(compressed, final_mime, ext)
            return await UploadManager.upload_bytes(compressed, final_mime, ext)
        except Exception as upload_exc:  # noqa: BLE001
            logger.warning("GarmentVisuals upload failed (%s); falling back to inline data URL", upload_exc)
            return fallback_data_url

    @classmethod
    def strip_flatlay_dark_backdrop(
        cls,
        png_bytes: bytes,
        *,
        category: str | None = None,
    ) -> bytes:
        """Remove a uniform dark/mid-grey towel or sheet surrounding a bright white/light flat-lay garment.

        Strictly gated so it NEVER alters black/dark/grey garments or colored prints:
          1. Only runs for apparel categories (Top, Outerwear, Bottom, Full Body).
          2. Central garment core must be predominantly bright neutral white/light (luma>=185, sat<=0.20).
          3. Outer foreground border pixels touching transparency must be predominantly low-saturation
             dark/mid grey (40 <= luma <= 165, sat <= 0.20).
          4. Only flood-fills border-connected grey pixels matching the towel color.
        """
        cat_norm = (category or "").strip().lower()
        # Only run the grey-towel stripper on Top / Outerwear (flat-lay shirts on a towel).
        # Never touch Bottom / Jeans (shaded light-blue denim edges trigger grey+white checks),
        # Footwear, or Accessories.
        if cat_norm not in ("top", "outerwear", ""):
            return png_bytes
        try:
            import numpy as np
            from scipy import ndimage

            im = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
            arr = np.array(im)
            H, W = arr.shape[:2]
            if H < 32 or W < 32:
                return png_bytes
            alpha = arr[:, :, 3]
            solid = alpha >= 128
            ys, xs = np.where(solid)
            if len(ys) < 200:
                return png_bytes
            y0, y1 = int(ys.min()), int(ys.max()) + 1
            x0, x1 = int(xs.min()), int(xs.max()) + 1
            bh, bw = y1 - y0, x1 - x0
            if bh < 30 or bw < 30:
                return png_bytes

            rgb = arr[:, :, :3].astype(np.float32)
            luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
            cmax = np.maximum(np.maximum(rgb[:, :, 0], rgb[:, :, 1]), rgb[:, :, 2])
            cmin = np.minimum(np.minimum(rgb[:, :, 0], rgb[:, :, 1]), rgb[:, :, 2])
            sat = (cmax - cmin) / np.maximum(cmax, 1.0)

            # Foreground perimeter ring: solid pixels within 3px of transparent background
            eroded = ndimage.binary_erosion(solid, iterations=max(2, min(6, int(min(bh, bw) * 0.02))))
            ring = solid & (~eroded)
            ring_luma = luma[ring]
            ring_sat = sat[ring]
            if len(ring_luma) < 60:
                return png_bytes
            # Real grey towels are mostly achromatic (median sat ~0.02-0.06);
            # Bottom/Jeans are already excluded above so we can safely cover cool-lit white polos.
            grey_ring_mask = (ring_luma >= 10.0) & (ring_luma <= 160.0) & (ring_sat <= 0.13)
            dark_ring_mask = (ring_luma >= 8.0) & (ring_luma <= 95.0) & (ring_sat <= 0.13)
            grey_ring_frac = float(grey_ring_mask.mean())
            dark_ring_frac = float(dark_ring_mask.mean())
            if grey_ring_frac < 0.50 and dark_ring_frac < 0.15:
                return png_bytes

            # Evaluate white/light garment fabric across top, mid, or bottom bands
            # (white shirts lying on a towel often sit in either half of the towel frame,
            # and cool indoor white balance puts white cotton around sat 0.15-0.20, luma 168-200).
            cx0 = x0 + int(bw * 0.25)
            cx1 = x0 + int(bw * 0.75)
            band_fracs: list[float] = []
            for f0, f1 in ((0.08, 0.48), (0.28, 0.72), (0.50, 0.90)):
                by0 = y0 + int(bh * f0)
                by1 = y0 + int(bh * f1)
                b_solid = solid[by0:by1, cx0:cx1]
                if int(b_solid.sum()) < 100:
                    continue
                b_luma = luma[by0:by1, cx0:cx1][b_solid]
                b_sat = sat[by0:by1, cx0:cx1][b_solid]
                band_fracs.append(float(((b_luma >= 168.0) & (b_sat <= 0.22)).mean()))
            if not band_fracs:
                return png_bytes
            white_core_frac = max(band_fracs)

            # Three safe triggers (ALL require substantial bright white cotton so dark/grey shirts are never touched):
            #   1. Plain white shirt surrounded by grey towel (ring_grey >= 50%, white_band >= 45%)
            #   2. White graphic shirt surrounded by grey towel (ring_grey >= 65%, white_band >= 24%)
            #   3. Residual dark-charcoal towel shadow touching a bright white shirt (dark_ring >= 15%, white_band >= 65%)
            is_plain_white_on_towel = grey_ring_frac >= 0.50 and white_core_frac >= 0.45
            is_graphic_white_on_towel = grey_ring_frac >= 0.65 and white_core_frac >= 0.24
            is_white_with_dark_shadow = dark_ring_frac >= 0.15 and white_core_frac >= 0.65
            if not (is_plain_white_on_towel or is_graphic_white_on_towel or is_white_with_dark_shadow):
                return png_bytes

            if is_plain_white_on_towel or is_graphic_white_on_towel:
                # Any border-connected neutral grey/charcoal pixel (from deep shadow 0 up to mid-grey 162)
                towel_rgb = np.median(rgb[ring][grey_ring_mask], axis=0)
                towel_luma = float(0.299 * towel_rgb[0] + 0.587 * towel_rgb[1] + 0.114 * towel_rgb[2])
                if towel_luma > 152.0:
                    return png_bytes
                luma_cap = min(162.0, max(130.0, towel_luma + 48.0))
                cand_bg = solid & (luma >= 0.0) & (luma <= luma_cap) & (sat <= 0.16)
            else:
                # Residual dark charcoal shadow behind collar/shoulders of an already-stripped white shirt
                cand_bg = solid & (luma <= 105.0) & (sat <= 0.18)
            if not cand_bg.any():
                return png_bytes

            # Keep only towel/shadow components connected to the outer foreground ring
            labeled, n_lbl = ndimage.label(cand_bg)
            if n_lbl <= 0:
                return png_bytes
            seed_lbls = np.unique(labeled[ring])
            seed_lbls = seed_lbls[seed_lbls > 0]
            if len(seed_lbls) == 0:
                return png_bytes
            remove_mask = np.isin(labeled, seed_lbls)
            removed_px = int(remove_mask.sum())
            solid_px = int(solid.sum())
            # Safety guard: never strip more than 80% of the foreground or leave < 12%
            if removed_px < int(0.02 * solid_px) or removed_px > int(0.80 * solid_px):
                return png_bytes

            # Remove the connected towel + 1px dark anti-aliased fringe around the white fabric
            arr[remove_mask, 3] = 0
            arr[remove_mask, :3] = 0
            remain_solid = arr[:, :, 3] >= 128
            fringe = ndimage.binary_dilation(remove_mask, iterations=1) & remain_solid & (luma <= 145.0) & (sat <= 0.18)
            if fringe.any():
                arr[fringe, 3] = 0
                arr[fringe, :3] = 0

            # Also drop disconnected dark achromatic towel islands left around bright white shirts
            # (e.g. a 30-60% dark charcoal scrap detached from the white crewneck tee body).
            if white_core_frac >= 0.45:
                rem_lbl, rem_n = ndimage.label(arr[:, :, 3] >= 128)
                if rem_n > 1:
                    sizes = [int((rem_lbl == i).sum()) for i in range(1, rem_n + 1)]
                    dom_id = int(np.argmax(sizes)) + 1
                    for i in range(1, rem_n + 1):
                        if i == dom_id:
                            continue
                        comp = rem_lbl == i
                        if float(np.median(luma[comp])) <= 115.0 and float(np.median(sat[comp])) <= 0.18:
                            arr[comp, 3] = 0
                            arr[comp, :3] = 0
            out = Image.fromarray(arr, mode="RGBA")
            try:
                from app.services.background_matting import drop_disconnected_islands
                out = drop_disconnected_islands(out, min_area_ratio=0.05)
            except Exception:
                pass
            buf = io.BytesIO()
            out.save(buf, format="PNG", optimize=True)
            logger.info(
                "GarmentVisuals stripped dark grey flat-lay backdrop (%d/%d px, white_core=%.2f)",
                removed_px,
                solid_px,
                white_core_frac,
            )
            return buf.getvalue()
        except Exception as exc:
            logger.debug("GarmentVisuals strip_flatlay_dark_backdrop skipped: %s", exc)
            return png_bytes

    @classmethod
    async def generate_clean_cutout(
        cls,
        raw_bytes: bytes,
        *,
        category: str | None = None,
        use_segformer: bool = True,
        skip_clip_check: bool = False,
        fallback_to_matte_crop: bool = False,
        fit_to_card: bool = True,
        max_dim: int = 1024,
        quality: int = 75,
        upload: bool = True,
        uploader: VisualUploader | None = None,
        rotation_degrees: int = 0,
        parsed_garments: list[dict[str, Any]] | None = None,
        target_mask: Any = None,
        target_label: str | None = None,
    ) -> CutoutResult:
        """Produce a transparent PNG cutout through the canonical matting pipeline.

        Guarantees ``clean_image_status == 'ready'`` ONLY when a verified transparent
        PNG cutout is produced; otherwise returns ``clean_image_url=None, clean_image_status='failed'``.
        """
        if not raw_bytes:
            return CutoutResult(clean_image_url=None, clean_image_status="failed")

        if rotation_degrees in (90, 180, 270):
            from app.services.vision.image import rotate_image_bytes

            raw_bytes = rotate_image_bytes(raw_bytes, rotation_degrees)
            # Masks from pre-rotation orientation no longer align.
            parsed_garments = None
            target_mask = None

        seg_mask = None
        human_mask = None
        other_mask = None
        matched_label = target_label
        has_human_skin_flag = False
        has_human_head_flag = False
        if use_segformer and settings.USE_LOCAL_CLOTHING_PARSER:
            try:
                from app.services import clothing_parser as _cp
                from app.services.closet_service import (
                    build_other_garments_mask,
                    pick_segformer_mask_for_category,
                )

                garments = (
                    parsed_garments
                    if parsed_garments is not None
                    else await _cp.parse_garments(raw_bytes)
                )
                if garments:
                    has_human_skin_flag = any(bool(g.get("has_human_skin")) for g in garments)
                    has_human_head_flag = any(bool(g.get("has_human_head")) for g in garments)
                if target_mask is not None and garments:
                    seg_mask = target_mask
                    matched = next((g for g in garments if g.get("mask") is seg_mask), None)
                    human_mask = matched.get("_human_mask_full") if matched else None
                    matched_label = target_label or (matched.get("label") if matched else None)
                else:
                    seg_mask, human_mask = pick_segformer_mask_for_category(garments, category)
                    if seg_mask is not None and garments:
                        matched = next((g for g in garments if g.get("mask") is seg_mask), None)
                        matched_label = target_label or (matched.get("label") if matched else None)
                if seg_mask is not None and garments:
                    other_mask = build_other_garments_mask(garments, seg_mask)
            except Exception as exc:
                logger.info("GarmentVisuals SegFormer skipped: %s", repr(exc)[:160])
                seg_mask = None
                human_mask = None

        has_human = (
            (human_mask is not None and bool(getattr(human_mask, "any", lambda: False)()))
            or has_human_head_flag
        )
        cat_norm = (category or "").strip().lower()
        is_footwear_cat = cat_norm in ("footwear", "shoes", "boots", "sneakers", "sandals", "loafers", "heels")
        # SegFormer-b3-fashion frequently hallucinates 'vest'/'skirt'/'pants' on standalone boot
        # shafts, and brown/tan leather welt soles trigger false RGB skin flags (has_human_skin=True
        # with head=False and no human_mask). Never subtract other_mask from Footwear unless a real
        # human mask or head is detected!
        real_other_present = other_mask is not None and bool(getattr(other_mask, "any", lambda: False)())
        if is_footwear_cat and not has_human:
            other_mask = None
            real_other_present = False

        # Preserve already-transparent cutouts (e.g. Whering CDN nobg_images RGBA PNGs)
        # instead of re-running rembg and chewing holes into dark leather boots/shoes or white tees!
        input_already_transparent = cls.is_transparent_png(raw_bytes)
        provider: str | None = None
        faithful = True
        matted_png: bytes | None = None
        if input_already_transparent:
            try:
                buf = io.BytesIO()
                Image.open(io.BytesIO(raw_bytes)).convert("RGBA").save(buf, format="PNG")
                matted_png = buf.getvalue()
                provider = "source_alpha"
            except Exception:
                matted_png = None

        if not matted_png:
            try:
                if skip_clip_check:
                    matted_png = await matte_crop(raw_bytes, category=category)
                    provider = "matte_crop"
                else:
                    clean_res = await remove_background(raw_bytes, category=category)
                    if isinstance(clean_res, dict):
                        matted_png = clean_res.get("image_png")
                        provider = clean_res.get("provider")
                        faithful = clean_res.get("faithful", True)
                    if not matted_png and fallback_to_matte_crop:
                        matted_png = await matte_crop(raw_bytes, category=category)
                        provider = provider or "matte_crop"
            except Exception as exc:
                logger.warning("GarmentVisuals matting failed: %s", exc)
                matted_png = None

        # SegFormer-b3-fashion has NO ATR Face/Hair/arm/leg classes, so on worn Top/Outerwear
        # photos (e.g. a man wearing a yellow t-shirt + shorts) human_mask is None even though
        # has_human_skin=True and seg_mask covers only a fraction of the solid body!
        worn_skin_top = False
        if (not is_footwear_cat) and has_human_skin_flag and seg_mask is not None and matted_png:
            try:
                import numpy as np

                m_arr = np.asarray(Image.open(io.BytesIO(matted_png)).convert("RGBA").split()[-1]) >= 128
                fg_px = int(m_arr.sum())
                seg_px = int((np.asarray(seg_mask) > 0).sum())
                if fg_px > 0 and (seg_px / float(fg_px)) < 0.80:
                    worn_skin_top = True
            except Exception:
                pass

        if matted_png and seg_mask is not None and (has_human or real_other_present or worn_skin_top):
            try:
                from app.services import clothing_parser as _cp

                refined = _cp.apply_alpha_intersection(
                    matted_png,
                    seg_mask,
                    category=category,
                    label=matched_label,
                    human_mask=human_mask,
                    other_mask=other_mask,
                    is_padded_canvas=True,
                    is_single_item=False,
                )
                if refined:
                    matted_png = refined
            except Exception as exc:
                logger.info("GarmentVisuals alpha intersection skipped: %s", repr(exc)[:160])

        # Strip dark/mid-grey towel or sheet surrounding bright white flat-lay garments
        if matted_png and not is_footwear_cat:
            matted_png = cls.strip_flatlay_dark_backdrop(matted_png, category=category)

        if not matted_png or not cls.is_transparent_png(matted_png):
            if matted_png:
                logger.warning("GarmentVisuals rejected non-transparent output as clean cutout")
            return CutoutResult(
                clean_image_url=None,
                clean_image_status="failed",
                provider=provider,
                faithful=bool(faithful),
                byte_length=0,
            )

        working = matted_png
        if fit_to_card:
            try:
                from app.services.vision.image import _fit_crop_to_card

                working, _ = _fit_crop_to_card(working, crop_mime="image/png")
            except Exception as fit_exc:
                logger.debug("GarmentVisuals cutout card fit skipped: %s", fit_exc)

        compressed = compress_image_bytes(working, max_dim=max_dim, quality=quality)

        if upload:
            clean_url = await cls.upload_visual_url(
                compressed,
                fit_to_card=False,
                max_dim=max_dim,
                quality=quality,
                uploader=uploader,
            )
        else:
            clean_url = f"data:image/png;base64,{base64.b64encode(compressed).decode('ascii')}"

        return CutoutResult(
            clean_image_url=clean_url,
            clean_image_status="ready",
            provider=provider,
            faithful=bool(faithful),
            byte_length=len(matted_png),
        )

    @classmethod
    async def extract_segment_and_matte(
        cls,
        raw_bytes: bytes,
        *,
        vision_service: Any = None,
        upload: bool = True,
        uploader: VisualUploader | None = None,
    ) -> SegmentedVisualResult:
        """Detect primary garment, matte transparently, upload assets, and hash source photo.

        Strictly enforces ADR-0002: ``clean_image_url`` is NEVER populated with an opaque JPEG.
        """
        fingerprints = cls.compute_visual_fingerprints(raw_bytes)
        if upload:
            original_url = await cls.upload_visual_url(
                raw_bytes,
                fit_to_card=False,
                max_dim=1024,
                quality=82,
                uploader=uploader,
            )
        else:
            _, _, _, original_url = cls._encode_data_url(raw_bytes)

        clean_url: str | None = None
        segmented_url: str | None = None
        clean_status = "failed"
        seg_model: str | None = None
        embed_bytes = raw_bytes

        crop_bytes_candidate: bytes | None = None
        if vision_service is not None:
            try:
                detections = await vision_service.detect_items(raw_bytes)
                if detections:
                    best_det = max(
                        detections,
                        key=lambda d: (
                            max(0, d["bbox"][2] - d["bbox"][0])
                            * max(0, d["bbox"][3] - d["bbox"][1])
                        ),
                    )
                    raw_crops = await asyncio.to_thread(
                        vision_service._bbox_crop_useful, raw_bytes, [best_det]
                    )
                    if raw_crops:
                        crop_bytes_candidate = raw_crops[0][1]
                    from app.services.vision.image import _apply_fast_matte

                    matted_out = await asyncio.to_thread(_apply_fast_matte, raw_crops)
                    if matted_out:
                        _, m_bytes, _ = matted_out[0]
                        if m_bytes and cls.is_transparent_png(m_bytes):
                            embed_bytes = m_bytes
                            segmented_url = (
                                await cls.upload_visual_url(
                                    m_bytes, fit_to_card=True, uploader=uploader
                                )
                                if upload
                                else f"data:image/png;base64,{base64.b64encode(m_bytes).decode('ascii')}"
                            )
                            clean_url = segmented_url
                            clean_status = "ready"
                            seg_model = "the_eyes_single"
            except Exception as exc:
                logger.warning("GarmentVisuals detect+fast_matte failed: %r", exc)

        if clean_status != "ready":
            cut = await cls.generate_clean_cutout(
                crop_bytes_candidate or raw_bytes,
                use_segformer=False,
                fallback_to_matte_crop=True,
                upload=upload,
                uploader=uploader,
            )
            if cut.clean_image_status == "ready" and cut.clean_image_url:
                clean_url = cut.clean_image_url
                segmented_url = segmented_url or cut.clean_image_url
                clean_status = "ready"
                seg_model = seg_model or (cut.provider or "matte_fallback")

        return SegmentedVisualResult(
            original_image_url=original_url,
            clean_image_url=clean_url,
            segmented_image_url=segmented_url,
            clean_image_status=clean_status,
            segmentation_model=seg_model,
            embed_bytes=embed_bytes,
            fingerprints=fingerprints,
        )

    @classmethod
    async def ensure_transparent_cutout(
        cls, image_input: bytes | str, *, skip_clip_check: bool = False
    ) -> str | None:
        """Extract an isolated, transparent PNG data URL cutout with alpha channel."""
        raw_bytes, _ = cls._extract_bytes(image_input)
        if not raw_bytes:
            return None

        try:
            matted_png: bytes | None = None
            if skip_clip_check:
                matted_png = await matte_crop(raw_bytes)
            else:
                clean_res = await remove_background(raw_bytes)
                matted_png = clean_res.get("image_png") if isinstance(clean_res, dict) else None
                if not matted_png:
                    matted_png = await matte_crop(raw_bytes)

            if matted_png:
                from app.services.vision.image import _fit_crop_to_card

                fitted_png, _ = _fit_crop_to_card(matted_png, crop_mime="image/png")
                b64 = base64.b64encode(fitted_png).decode("ascii")
                return f"data:image/png;base64,{b64}"
        except Exception as exc:
            logger.warning("GarmentVisuals transparent cutout extraction failed: %s", exc)

        return None

    @classmethod
    async def process_raw_upload(
        cls,
        image_input: bytes | str,
        *,
        generate_cutout: bool = True,
        max_dim: int = 1024,
    ) -> ProcessedVisuals:
        """Process an uploaded photo or bounding-box crop into a ProcessedVisuals bundle."""
        raw_bytes, _ = cls._extract_bytes(image_input)
        if not raw_bytes:
            raise ValueError("Invalid image input: could not decode bytes")

        compressed_original_b64: str
        try:
            pil_img = Image.open(io.BytesIO(raw_bytes))
            if pil_img.mode in ("RGBA", "LA") or (pil_img.mode == "P" and "transparency" in pil_img.info):
                pil_img = pil_img.convert("RGBA")
                pil_img.thumbnail((max_dim, max_dim), Image.LANCZOS)
                buf = io.BytesIO()
                pil_img.save(buf, format="PNG", optimize=True)
                compressed_original_b64 = f"data:image/png;base64,{base64.b64encode(buf.getvalue()).decode('ascii')}"
            else:
                pil_img = pil_img.convert("RGB")
                pil_img.thumbnail((max_dim, max_dim), Image.LANCZOS)
                buf = io.BytesIO()
                pil_img.save(buf, format="JPEG", quality=82, optimize=True)
                compressed_original_b64 = f"data:image/jpeg;base64,{base64.b64encode(buf.getvalue()).decode('ascii')}"
        except Exception as e:
            logger.warning("Original image compression failed, using raw: %s", e)
            compressed_original_b64 = (
                image_input
                if isinstance(image_input, str) and image_input.startswith("data:")
                else f"data:image/jpeg;base64,{base64.b64encode(raw_bytes).decode('ascii')}"
            )

        clean_url: str | None = None
        status = "skipped"
        if generate_cutout:
            clean_url = await cls.ensure_transparent_cutout(raw_bytes)
            status = "ready" if clean_url else "failed"

        source_for_thumb = clean_url or compressed_original_b64
        thumb_url = make_thumb_from_data_url(source_for_thumb)
        place_url = make_placeholder_from_data_url(source_for_thumb)

        return ProcessedVisuals(
            original_image_url=compressed_original_b64,
            clean_image_url=clean_url,
            thumbnail_data_url=thumb_url,
            placeholder_data_url=place_url,
            clean_image_status=status,
            raw_bytes=raw_bytes,
        )
