from __future__ import annotations
import logging
logger = logging.getLogger(__name__)
from .geometry import _resolve_bbox_pad_trbl_for_category, _MIN_CROP_AREA_PCT, _resolve_min_short_edge_pct_for_category

from typing import Any
import io
import numpy as np
from PIL import Image, ImageFilter

def _apply_fast_matte(crops: list[tuple[dict[str, Any], bytes, str]]) -> list[tuple[dict[str, Any], bytes, str]]:
    out = []
    for det, cbytes, mime in crops:
        mask_bbox = det.pop("_mask_bbox", None)
        human_bbox = det.pop("_human_mask_bbox", None)
        is_single = det.get("is_single_item", False)
        if is_single:
            # Keep the raw JPEG crop bytes as-is without queueing post-save rembg.
            det["defer_matte"] = False
            out.append((det, cbytes, mime))
            continue

        if mask_bbox is not None and mime == "image/jpeg":
            try:
                im = Image.open(io.BytesIO(cbytes)).convert("RGBA")
                if human_bbox is not None:
                    mask_bbox = np.where(human_bbox > 0, 0, mask_bbox)
                
                alpha = Image.fromarray((mask_bbox * 255).astype(np.uint8), mode="L")
                alpha = alpha.filter(ImageFilter.GaussianBlur(radius=1.2))
                im.putalpha(alpha)
                
                buf = io.BytesIO()
                im.save(buf, format="PNG", optimize=False)
                cbytes = buf.getvalue()
                mime = "image/png"
            except Exception as exc:
                logger.info("fast_matte failed: %s", exc)
        det["defer_matte"] = False
        out.append((det, cbytes, mime))
    return out


def _shrink_for_vision(image_bytes: bytes, *, max_side: int = 384, q: int = 80) -> bytes:
    """Keep the API payload light; 384px yields <= 256 vision projector tokens."""
    try:
        img = Image.open(io.BytesIO(image_bytes))
        has_alpha = (
            img.mode in ("RGBA", "LA")
            or (img.mode == "P" and "transparency" in img.info)
        )
        if has_alpha:
            img = img.convert("RGBA")
            alpha_arr = np.asarray(img.split()[-1])
            solid_frac = float((alpha_arr >= 128).mean())
            if solid_frac < 0.03:
                # Alpha is near-empty or collapsed — do NOT composite over white,
                # as that converts the image into a blank white tile and blinds the vision model!
                # Extract RGB channels directly so the vision model sees the real photograph.
                img = img.convert("RGB")
            else:
                bg = Image.new("RGB", img.size, (255, 255, 255))
                bg.paste(img, mask=img)
                img = bg
        else:
            img = img.convert("RGB")
        img.thumbnail((max_side, max_side))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=q, optimize=True)
        return buf.getvalue()
    except Exception:  # noqa: BLE001
        return image_bytes


def _crop_to_bbox(
    image_bytes: bytes,
    bbox_norm: list[int],
    *,
    category: str | None = None,
    is_single_item: bool = False,
) -> tuple[bytes, tuple[int, int, int, int]] | None:
    """Return (cropped_jpeg_bytes, (x1,y1,x2,y2)) for a 0–1000 bbox.

    ``bbox_norm`` is ``[ymin, xmin, ymax, xmax]`` on a 0–1000 scale.
    Adds a small padding and clamps to the image bounds.

    Patch 12j (May 2026) — ``category`` selects the per-edge padding
    budget from :data:`_BBOX_PAD_TRBL_BY_CATEGORY`. Without a category
    we use the symmetric 4 % default (the Patch 12 budget) for
    backward compat. With a category, tight torso boundaries (top's
    bottom edge = waistline; bottom's top edge = waistline) shrink to
    0.5 % so the adjacent garment never enters the frame.

    If ``is_single_item`` is True, we bypass category asymmetric/negative
    padding and use a flat positive 4% padding all-around to ensure
    no garment edges are cut off.
    """
    try:
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    except Exception:  # noqa: BLE001
        return None
    w, h = img.size
    try:
        ymin, xmin, ymax, xmax = [int(v) for v in bbox_norm]
    except Exception:  # noqa: BLE001
        return None
    # Validate scale — expect 0..1000
    if not (0 <= xmin < xmax <= 1000 and 0 <= ymin < ymax <= 1000):
        return None
    if is_single_item:
        # We always want the full item image without any cropping or clipping.
        # Bypass bbox crop and return the full image coordinates.
        crop = img.copy()
        buf = io.BytesIO()
        crop.save(buf, format="JPEG", quality=88, optimize=True)
        return buf.getvalue(), (0, 0, w, h)

    pad_t, pad_r, pad_b, pad_l = _resolve_bbox_pad_trbl_for_category(category)
    x1 = max(0, int(xmin / 1000.0 * w - w * pad_l))
    y1 = max(0, int(ymin / 1000.0 * h - h * pad_t))
    x2 = min(w, int(xmax / 1000.0 * w + w * pad_r))
    y2 = min(h, int(ymax / 1000.0 * h + h * pad_b))
    if x2 - x1 <= 4 or y2 - y1 <= 4:
        return None
    area_pct = ((x2 - x1) * (y2 - y1)) / float(max(1, w * h))
    if area_pct < _MIN_CROP_AREA_PCT:
        return None
    # Per-category short-edge floor (purely percent-based). The
    # threshold scales with the source's short edge so the floor is
    # aspect-ratio invariant and resolution-invariant: a shoe at
    # 8 % of frame short edge passes whether the upload is 550 px
    # or 4000 px. Each category has its own percent because a
    # legitimate top occupies far more frame than a legitimate
    # accessory — using one global percent either dropped real
    # accessories (when set high enough to filter top phantoms) or
    # let through phantom slivers (when set low enough to keep
    # real accessories).
    cur_short = min(x2 - x1, y2 - y1)
    src_short = min(w, h)
    pct = _resolve_min_short_edge_pct_for_category(category)
    floor_px = int(pct * src_short)
    if cur_short < floor_px:
        logger.info(
            "_crop_to_bbox: dropping tiny crop short_edge=%d px "
            "(floor=%d px = %.1f%% of %d×%d source, "
            "category=%s) — likely SegFormer sliver of an "
            "adjacent garment",
            cur_short, floor_px, pct * 100, w, h, category,
        )
        return None
    crop = img.crop((x1, y1, x2, y2))
    buf = io.BytesIO()
    crop.save(buf, format="JPEG", quality=88, optimize=True)
    return buf.getvalue(), (x1, y1, x2, y2)


# Minimum fraction of the crop that must be "solid" garment pixels
# (alpha >= 128, perceptually opaque) for the matte to ship to the UI.
# Below this threshold the cutout is empirically empty/near-empty —
# rembg failure on tiny crops, SegFormer phantom detections, or a
# crop where rembg only kept the background by mistake. Dropping
# these cards is preferable to shipping a blank white tile.
_PHANTOM_DROP_PCT = 0.05


def _solid_alpha_coverage(png_bytes: bytes) -> float | None:
    """Fraction of an RGBA PNG whose alpha channel is >= 128.

    Returns ``None`` when the bytes can't be decoded or the image
    is not RGBA (so the caller can skip the check without dropping
    the detection). The 128 threshold is the perceptual midpoint —
    pixels below it look translucent, above it look opaque.
    """
    try:
        img = Image.open(io.BytesIO(png_bytes))
        has_alpha = (
            img.mode in ("RGBA", "LA")
            or (img.mode == "P" and "transparency" in img.info)
        )
        if not has_alpha:
            return None
        if img.mode != "RGBA":
            img = img.convert("RGBA")
        import numpy as _np
        arr = _np.asarray(img)
        if arr.ndim != 3 or arr.shape[2] != 4:
            return None
        return float((arr[:, :, 3] >= 128).mean())
    except Exception:  # noqa: BLE001
        return None


# Frontend card window aspect (`aspect-[3/4]` in AddItem.jsx). The
# canvas dimensions below preserve that 3:4 portrait ratio at a
# resolution that's large enough to look crisp on retina displays
# yet small enough to keep the streamed `items_meta` payload light.
_CARD_CANVAS_W = 900
_CARD_CANVAS_H = 1200


def _extract_garment_mask(img: Image.Image) -> np.ndarray:
    """Extract binary mask of garment (255 for garment, 0 for background).

    Works for both RGBA cutouts and RGB photos with neutral/solid backgrounds.
    """
    import numpy as np

    has_alpha = (
        img.mode in ("RGBA", "LA")
        or (img.mode == "P" and "transparency" in img.info)
    )
    if has_alpha:
        img_rgba = img.convert("RGBA")
        alpha = np.array(img_rgba.split()[-1])
        num_solid = int(np.sum(alpha > 30))
        coverage = float(np.mean(alpha > 30))
        if num_solid > 25 and coverage < 0.99:
            return alpha

    # RGB fallback: segment by color contrast against corners/borders
    rgb = np.array(img.convert("RGB"))
    h, w = rgb.shape[:2]
    if h < 10 or w < 10:
        return np.ones((h, w), dtype=np.uint8) * 255

    border_pixels = np.concatenate([
        rgb[0, :],
        rgb[h - 1, :],
        rgb[:, 0],
        rgb[:, w - 1],
    ], axis=0).astype(np.float32)

    bg_color = np.median(border_pixels, axis=0)
    diff = rgb.astype(np.float32) - bg_color
    dist = np.sqrt(np.sum(diff ** 2, axis=2))
    mask = (dist > 22).astype(np.uint8) * 255

    try:
        import cv2
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)

        num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
        if num_labels > 1:
            min_area = (h * w) * 0.01
            clean_mask = np.zeros_like(mask)
            for i in range(1, num_labels):
                if stats[i, cv2.CC_STAT_AREA] >= min_area:
                    clean_mask[labels == i] = 255
            if np.any(clean_mask):
                mask = clean_mask
    except Exception:
        pass

    return mask


def rotate_image_bytes(raw_bytes: bytes, degrees: int) -> bytes:
    """Apply EXIF transpose and rotate image clockwise by 90/180/270 degrees.

    Returns ``raw_bytes`` unchanged when ``degrees`` is 0 / invalid.
    Preserves PNG alpha when present; otherwise outputs high-quality JPEG.
    """
    if not raw_bytes:
        return raw_bytes
    try:
        deg = int(round(float(degrees or 0))) % 360
    except (TypeError, ValueError):
        return raw_bytes
    # Snap near-right angles only when explicit 90/180/270 is requested.
    if deg not in (90, 180, 270):
        return raw_bytes
    try:
        from PIL import ImageOps

        img = Image.open(io.BytesIO(raw_bytes))
        img = ImageOps.exif_transpose(img)
        has_alpha = img.mode in ("RGBA", "LA") or (
            img.mode == "P" and "transparency" in img.info
        )
        # PIL rotate() is counter-clockwise, so clockwise `deg` is `-deg`.
        rotated = img.rotate(-deg, expand=True)
        buf = io.BytesIO()
        if has_alpha:
            rotated.convert("RGBA").save(buf, format="PNG")
        else:
            rotated.convert("RGB").save(buf, format="JPEG", quality=92)
        return buf.getvalue()
    except Exception as exc:  # noqa: BLE001
        logger.debug("rotate_image_bytes(%s) failed: %s", degrees, exc)
        return raw_bytes


def _orient_and_deskew_garment(img: Image.Image, mask: np.ndarray | None = None) -> Image.Image:
    """Keep garment naturally upright.

    Outfits and garments cropped from photos or flat lays are already
    oriented upright by the camera. Artificial mirror-symmetry rotation
    causes asymmetric folds and human poses to tilt unnaturally (e.g.
    rotating sweaters or skirts by 20°-30°). We maintain the original
    upright orientation.
    """
    return img


def _fit_crop_to_card(
    crop_bytes: bytes,
    *,
    crop_mime: str = "image/jpeg",
    canvas_w: int = _CARD_CANVAS_W,
    canvas_h: int = _CARD_CANVAS_H,
) -> tuple[bytes, str]:
    """Rescale a per-item crop, keep upright, extend to 90% canvas, and center.

    1. Preserves garment cutout with anti-aliased alpha.
    2. Ensures solid interior opacity so white/light items never appear faint or X-ray-like.
    3. Crops tight to non-background garment boundaries.
    4. Dynamically scales with a 0.90 safety margin, reaching up to 1080px height.
    5. Centers on fixed 900x1200 portrait canvas.
    """
    try:
        img = Image.open(io.BytesIO(crop_bytes))
        img.load()
    except Exception:  # noqa: BLE001
        return crop_bytes, crop_mime

    try:
        import numpy as np
        has_alpha = (
            img.mode in ("RGBA", "LA")
            or (img.mode == "P" and "transparency" in img.info)
        )
        if has_alpha:
            rgba = img.convert("RGBA")
            alpha_arr = np.array(rgba.split()[-1])
            num_solid = int(np.sum(alpha_arr > 30))
            coverage = num_solid / float(max(1, alpha_arr.size))
            if num_solid > 25 and (coverage >= 0.005 or num_solid >= 100):
                # Heal tiny interior matte pinholes and boost core opacity (>= 250) so light
                # garments do not appear faint, while keeping large enclosed cutouts
                # (hijab face openings, bag handles, keyholes, arm-waist gaps) transparent.
                try:
                    from scipy import ndimage
                    alpha_bin = alpha_arr > 30
                    filled_holes = ndimage.binary_fill_holes(alpha_bin)
                    enclosed_holes = filled_holes & (~alpha_bin)
                    pinhole_mask = np.zeros_like(alpha_bin, dtype=bool)
                    if enclosed_holes.any():
                        fg_ys, fg_xs = np.where(alpha_bin)
                        fg_h = max(1, int(fg_ys.max() - fg_ys.min() + 1))
                        fg_w = max(1, int(fg_xs.max() - fg_xs.min() + 1))
                        max_pinhole_area = min(250, max(16, int(0.002 * num_solid)))
                        max_pinhole_w = max(12, int(0.05 * fg_w))
                        max_pinhole_h = max(12, int(0.05 * fg_h))
                        hole_labels, _num_holes = ndimage.label(enclosed_holes)
                        for hole_idx, sl in enumerate(ndimage.find_objects(hole_labels), start=1):
                            if sl is None:
                                continue
                            comp_h = sl[0].stop - sl[0].start
                            comp_w = sl[1].stop - sl[1].start
                            if comp_h > max_pinhole_h or comp_w > max_pinhole_w:
                                continue
                            comp = hole_labels[sl] == hole_idx
                            if int(comp.sum()) <= max_pinhole_area:
                                pinhole_mask[sl] |= comp
                        if pinhole_mask.any():
                            alpha_arr = np.where(pinhole_mask, np.uint8(250), alpha_arr)

                    healed_bin = alpha_bin | pinhole_mask
                    core_mask = ndimage.binary_erosion(healed_bin, iterations=1)
                    if core_mask.any():
                        alpha_arr = np.where(core_mask & (alpha_arr > 0) & (alpha_arr < 250), np.maximum(alpha_arr, np.uint8(250)), alpha_arr)
                    r_ch, g_ch, b_ch, _ = rgba.split()
                    rgba = Image.merge("RGBA", (r_ch, g_ch, b_ch, Image.fromarray(alpha_arr)))
                except Exception:
                    pass

                bbox = rgba.getbbox()
                if bbox and (bbox[2] - bbox[0] > 10) and (bbox[3] - bbox[1] > 10):
                    img = rgba.crop(bbox)
                else:
                    img = rgba
            else:
                img = rgba
        else:
            # RGB photo: deskew upright without synthesizing a chewing binary mask
            mask = _extract_garment_mask(img)
            pts = np.column_stack(np.where(mask > 0))
            if len(pts) > 100:
                img = _orient_and_deskew_garment(img, mask=mask)
            else:
                img = img.convert("RGB")
    except Exception as exc:  # noqa: BLE001
        logger.debug("_fit_crop_to_card extraction failed: %s", exc)

    iw, ih = img.size
    if iw <= 0 or ih <= 0:
        return crop_bytes, crop_mime

    # Scale-to-fit with a safety margin (0.90) so the item always has breathing room
    # and is never zoomed/stretched to touch the canvas edges, keeping it 100% visible.
    scale = min(canvas_w * 0.90 / float(iw), canvas_h * 0.90 / float(ih))
    # Cap upscale factor on small accessories so tiny crops (e.g. 40x18 sunglasses,
    # 30px watches) are not blown up 20x into giant pixelated mosaic blocks.
    if max(iw, ih) < 160:
        scale = min(scale, 4.0)
    elif max(iw, ih) < 260:
        scale = min(scale, 5.0)

    new_w = max(1, int(round(iw * scale)))
    new_h = max(1, int(round(ih * scale)))
    if (new_w, new_h) != (iw, ih):
        try:
            img = img.resize((new_w, new_h), Image.LANCZOS)
        except Exception:  # noqa: BLE001
            return crop_bytes, crop_mime

    ox = (canvas_w - new_w) // 2
    oy = (canvas_h - new_h) // 2

    try:
        canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
        if img.mode != "RGBA":
            img = img.convert("RGBA")
        canvas.paste(img, (ox, oy), mask=img)
        buf = io.BytesIO()
        canvas.save(buf, format="PNG", optimize=True)
        return buf.getvalue(), "image/png"
    except Exception:  # noqa: BLE001
        return crop_bytes, crop_mime


def fit_image_data_url_to_card(
    data_url: str | None,
    canvas_w: int = _CARD_CANVAS_W,
    canvas_h: int = _CARD_CANVAS_H,
) -> str | None:
    """Normalize a base64 data URL image to fit within a 900x1200 canvas with 0.90 safety margin."""
    if not data_url or not isinstance(data_url, str) or not data_url.startswith("data:image/"):
        return data_url
    try:
        header, encoded = data_url.split(",", 1)
        mime = "image/png" if "png" in header.lower() else "image/jpeg"
        import base64
        raw_bytes = base64.b64decode(encoded.strip())
        fitted_bytes, fitted_mime = _fit_crop_to_card(raw_bytes, crop_mime=mime, canvas_w=canvas_w, canvas_h=canvas_h)
        fitted_b64 = base64.b64encode(fitted_bytes).decode("ascii")
        return f"data:{fitted_mime};base64,{fitted_b64}"
    except Exception:
        return data_url


def _strip_solid_studio_bg_to_rgba(img: Image.Image) -> Image.Image:
    """Guarantee a pure transparent RGBA cutout (alpha=0 on background, never white/off-white).

    If `img` already has a valid transparent alpha channel (transparent borders and solid garment core),
    returns it after clearing any residual border-connected studio background pixels.
    If `img` is RGB or has an opaque background, strips the border-connected uniform studio
    background to pure transparent RGBA (0, 0, 0, 0) while preserving interior garment pixels.
    """
    rgba = img.convert("RGBA")
    arr = np.array(rgba)
    h, w = arr.shape[:2]
    if h < 8 or w < 8:
        return rgba

    alpha = arr[:, :, 3]
    border_alpha = np.concatenate([
        alpha[0, :],
        alpha[h - 1, :],
        alpha[:, 0],
        alpha[:, w - 1],
    ])
    coverage = float(np.mean(alpha >= 128))
    if float(np.mean(border_alpha)) < 20.0 and 0.01 <= coverage <= 0.94:
        return rgba

    rgb = arr[:, :, :3].astype(np.float32)
    border_rgb = np.concatenate([
        rgb[0, :],
        rgb[h - 1, :],
        rgb[:, 0],
        rgb[:, w - 1],
    ], axis=0)
    bg_color = np.median(border_rgb, axis=0)
    dist = np.sqrt(np.sum((rgb - bg_color) ** 2, axis=2))

    # Candidate background pixels matching the studio background color
    bg_candidate = dist < 30.0
    try:
        from scipy import ndimage

        labeled, num_features = ndimage.label(bg_candidate)
        if num_features > 0:
            border_labels = np.unique(
                np.concatenate([
                    labeled[0, :],
                    labeled[h - 1, :],
                    labeled[:, 0],
                    labeled[:, w - 1],
                ])
            )
            border_labels = border_labels[border_labels > 0]
            exterior_bg = np.isin(labeled, border_labels)
        else:
            exterior_bg = bg_candidate

        # Smooth feather along the 1-2px boundary between exterior background and garment
        dilated_bg = ndimage.binary_dilation(exterior_bg, iterations=2)
        edge_band = dilated_bg & (~exterior_bg)
        new_alpha = np.where(exterior_bg, 0, 255).astype(np.float32)
        if edge_band.any():
            ramp = np.clip((dist - 16.0) / 22.0, 0.0, 1.0) * 255.0
            new_alpha = np.where(edge_band, ramp, new_alpha)

        # Combine with any pre-existing transparency
        final_alpha = np.minimum(alpha.astype(np.float32), new_alpha).astype(np.uint8)
        arr[:, :, 3] = final_alpha
        out_rgba = Image.fromarray(arr, mode="RGBA")
        try:
            from app.services.background_matting import drop_disconnected_islands
            out_rgba = drop_disconnected_islands(out_rgba)
        except Exception:
            pass
        return out_rgba
    except Exception as exc:
        logger.debug("_strip_solid_studio_bg_to_rgba fallback: %s", exc)
        new_alpha = np.clip((dist - 18.0) / 16.0, 0.0, 1.0) * 255.0
        arr[:, :, 3] = np.minimum(alpha.astype(np.float32), new_alpha).astype(np.uint8)
        return Image.fromarray(arr, mode="RGBA")


def ensure_transparent_vertical_card(
    image_bytes: bytes,
    *,
    category: str | None = None,
    canvas_w: int = _CARD_CANVAS_W,
    canvas_h: int = _CARD_CANVAS_H,
) -> tuple[bytes, str]:
    """Ensure a reconstructed garment has a 100% clear (transparent) background and fits the vertical 900x1200 card."""
    try:
        img = Image.open(io.BytesIO(image_bytes))
        img.load()
    except Exception:
        return _fit_crop_to_card(image_bytes, crop_mime="image/png", canvas_w=canvas_w, canvas_h=canvas_h)

    rgba = _strip_solid_studio_bg_to_rgba(img)

    # Check tight garment bounding box for vertical orientation
    bbox = rgba.getbbox()
    if bbox and (bbox[2] - bbox[0] > 16) and (bbox[3] - bbox[1] > 16):
        bw = bbox[2] - bbox[0]
        bh = bbox[3] - bbox[1]
        cat_norm = (category or "").strip().lower()
        vertical_cats = {"top", "bottom", "outerwear", "full body", "dress", ""}
        if cat_norm in vertical_cats and bw > bh * 1.35:
            rgba = rgba.transpose(Image.ROTATE_90)

    buf = io.BytesIO()
    rgba.save(buf, format="PNG")
    return _fit_crop_to_card(
        buf.getvalue(),
        crop_mime="image/png",
        canvas_w=canvas_w,
        canvas_h=canvas_h,
    )



def _create_batch_collage(
    images_bytes_list: list[bytes],
    *,
    max_side: int = 768,  # Sized for Gemini single-tile boundary (258 tokens)
    cell_padding: int = 6,
) -> bytes:
    """Compose multiple uploaded photos into a single contact-sheet collage image
    so Gemini ingests the full batch in a single pass.
    """
    if not images_bytes_list:
        return b""
    if len(images_bytes_list) == 1:
        return images_bytes_list[0]

    imgs: list[Image.Image] = []
    for b in images_bytes_list:
        try:
            im = Image.open(io.BytesIO(b)).convert("RGB")
            imgs.append(im)
        except Exception:
            continue

    if not imgs:
        return images_bytes_list[0]
    if len(imgs) == 1:
        return images_bytes_list[0]

    n = len(imgs)
    if n == 2:
        cols, rows = 2, 1
    elif n <= 4:
        cols, rows = 2, 2
    elif n <= 6:
        cols, rows = 3, 2
    elif n <= 9:
        cols, rows = 3, 3
    else:
        cols = 4
        rows = (n + cols - 1) // cols

    cell_w = max_side // cols
    cell_h = max_side // rows

    canvas = Image.new("RGB", (cols * cell_w, rows * cell_h), (255, 255, 255))

    for idx, img in enumerate(imgs):
        r = idx // cols
        c = idx % cols
        x_offset = c * cell_w + cell_padding
        y_offset = r * cell_h + cell_padding
        avail_w = max(1, cell_w - 2 * cell_padding)
        avail_h = max(1, cell_h - 2 * cell_padding)

        iw, ih = img.size
        if iw > 0 and ih > 0:
            scale = min(avail_w / float(iw), avail_h / float(ih))
            nw = max(1, int(round(iw * scale)))
            nh = max(1, int(round(ih * scale)))
            resized = img.resize((nw, nh), Image.LANCZOS)
            cx = x_offset + (avail_w - nw) // 2
            cy = y_offset + (avail_h - nh) // 2
            canvas.paste(resized, (cx, cy))

    buf = io.BytesIO()
    canvas.save(buf, format="JPEG", quality=85, optimize=True)
    return buf.getvalue()

