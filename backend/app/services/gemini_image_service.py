"""Native Google Gemini image service — Nano Banana (gemini-3.1-flash-lite-image).

Why this exists as its own service:

* The Emergent proxy does not route image-generation traffic to Gemini, so
  this module talks to Google's API directly via ``google-genai`` using
  ``settings.GEMINI_API_KEY``.
* Nano Banana is the GA image-gen / edit model optimised for fast,
  photorealistic, character-consistent product shots — used by the
  reconstruction pipeline (``services/reconstruction.py``) and the
  ``POST /api/v1/closet/{id}/edit-image`` endpoint.

History note (May 2026): an older sibling module ``hf_image_service`` ran
HF FLUX.1-schnell as a fallback. That fallback was retired when the user
asked for HF to be removed from the runtime surface — Nano Banana is now
the sole image-generation backend.

Public surface:

* ``generate(prompt) -> {image_b64, mime_type, model_used, text}``
* ``edit(image_bytes, prompt, *, garment_metadata=None) -> {...}``

Both calls are wrapped in ``asyncio.to_thread`` so they're safe inside a
FastAPI request without blocking the event loop.
"""
from __future__ import annotations

import asyncio
import base64
import logging
import time
from typing import Any

from app.config import settings

logger = logging.getLogger(__name__)


# Lazy import of the SDK — keeps the rest of the codebase importable even
# when google-genai is not installed (CI / minimal images).
try:
    from google import genai as _genai  # type: ignore
    from google.genai import types as _genai_types  # type: ignore
except Exception as _exc:  # noqa: BLE001
    _genai = None  # type: ignore[assignment]
    _genai_types = None  # type: ignore[assignment]
    logger.info("google-genai not importable: %s", _exc)


def _coerce_image_part(part: Any) -> bytes | None:
    """Extract image bytes from a Gemini response part."""
    inline = getattr(part, "inline_data", None)
    if inline is None:
        return None
    data = getattr(inline, "data", None)
    if not data:
        return None
    if isinstance(data, (bytes, bytearray)):
        return bytes(data)
    # Some SDK versions return base64-encoded strings.
    if isinstance(data, str):
        try:
            return base64.b64decode(data)
        except Exception:  # noqa: BLE001
            return None
    return None


def _prepare_reference_image(image_bytes: bytes, max_edge: int = 768) -> bytes:
    """Composite RGBA cutouts onto a solid studio background and compress to RGB JPEG.

    Passing large 4-channel RGBA PNGs with transparent backgrounds directly to
    Nano Banana causes slow upstream encoding and occasional 503 deadline stalls.
    Compositing onto a clean studio background and downsizing to <=768px RGB JPEG
    shrinks payloads ~8x (e.g. 470 KB -> 55 KB) and cuts generation time to ~3.5s.
    """
    try:
        import io
        from PIL import Image, ImageOps

        im = Image.open(io.BytesIO(image_bytes))
        im = ImageOps.exif_transpose(im)
        has_alpha = (
            im.mode in ("RGBA", "LA")
            or (im.mode == "P" and "transparency" in im.info)
        )
        if has_alpha:
            rgba = im.convert("RGBA")
            bg = Image.new("RGBA", rgba.size, (245, 242, 235, 255))
            rgb = Image.alpha_composite(bg, rgba).convert("RGB")
        elif im.mode != "RGB":
            rgb = im.convert("RGB")
        else:
            if max(im.size) <= max_edge and image_bytes.startswith(b"\xff\xd8") and len(image_bytes) <= 180_000:
                return image_bytes
            rgb = im

        if max(rgb.size) > max_edge:
            rgb.thumbnail((max_edge, max_edge), Image.LANCZOS)

        buf = io.BytesIO()
        rgb.save(buf, format="JPEG", quality=88, optimize=True)
        return buf.getvalue()
    except Exception:  # noqa: BLE001
        return image_bytes


class GeminiImageService:
    """Thin async wrapper around `google-genai` for Nano Banana."""

    def __init__(self, api_key: str | None = None) -> None:
        if _genai is None:
            raise RuntimeError(
                "google-genai is not installed. Add `google-genai` to "
                "requirements.txt and reinstall."
            )
        self.api_key = api_key or settings.GEMINI_API_KEY
        if not self.api_key:
            raise RuntimeError(
                "GEMINI_API_KEY is not configured. Required for Nano Banana."
            )
        self.model = settings.GEMINI_IMAGE_MODEL
        # Bound per-attempt HTTP timeout to 35s and disable internal 5x tenacity
        # retries so _run_generate controls fast retry/fallback without 80s+ stalls.
        http_opts = None
        if _genai_types is not None and hasattr(_genai_types, "HttpOptions"):
            try:
                retry_opts = (
                    _genai_types.HttpRetryOptions(attempts=1)
                    if hasattr(_genai_types, "HttpRetryOptions")
                    else None
                )
                http_opts = _genai_types.HttpOptions(timeout=35000, retry_options=retry_opts)
            except Exception:  # noqa: BLE001
                http_opts = None
        self._client = (
            _genai.Client(api_key=self.api_key, http_options=http_opts)
            if http_opts is not None
            else _genai.Client(api_key=self.api_key)
        )

    # ------------------------------------------------------------------ public
    async def generate(
        self, prompt: str, *, session_id: str | None = None
    ) -> dict[str, Any]:
        """Pure text-to-image. Returns ``{image_b64, mime_type, model_used, text}``."""
        res = await asyncio.to_thread(self._run_generate, prompt, None)
        await self._emit_usage(res)
        return res

    async def edit(
        self,
        image: bytes | str,
        prompt: str,
        *,
        garment_metadata: dict[str, Any] | None = None,
        session_id: str | None = None,
    ) -> dict[str, Any]:
        """Image + text → image (the Wardrobe Reconstructor entry point).

        Composes a rich descriptive prompt out of the user's edit
        instruction + the garment metadata coming from The Eyes, then
        feeds the original crop alongside it so Nano Banana preserves
        fabric texture, pattern, and silhouette while only repairing
        the missing / clipped areas.
        """
        composed = self._build_edit_prompt(prompt, garment_metadata)
        image_bytes = await _to_bytes(image)
        res = await asyncio.to_thread(self._run_generate, composed, image_bytes)
        await self._emit_usage(res)
        return res

    @staticmethod
    async def _emit_usage(res: dict[str, Any]) -> None:
        try:
            from app.services.credit_manager import record_ai_usage

            await record_ai_usage(
                "gemini",
                res.get("model_used"),
                int(res.get("input_tokens") or 0),
                int(res.get("output_tokens") or 0),
            )
        except Exception:  # noqa: BLE001
            pass

    # ------------------------------------------------------------------ internals
    def _run_generate(
        self,
        prompt: str,
        image_bytes: bytes | None,
    ) -> dict[str, Any]:
        from app.services import provider_activity

        prepared_bytes = _prepare_reference_image(image_bytes) if image_bytes else None
        fallback_models = [self.model, "gemini-3.1-flash-lite-image", "gemini-3.1-flash-image"]
        last_exc: Exception | None = None
        for attempt in range(3):
            active_model = fallback_models[min(attempt, len(fallback_models) - 1)]
            t0 = time.time()
            try:
                contents: list[Any] = [prompt]
                if prepared_bytes:
                    # Pass the source image as an inline Part so the model
                    # has the actual pixels to edit / outpaint from.
                    assert _genai_types is not None  # mypy
                    contents.append(
                        _genai_types.Part.from_bytes(
                            data=prepared_bytes,
                            mime_type=_detect_mime_type(prepared_bytes),
                        )
                    )
                with provider_activity.Track(
                    "gemini-image",
                    {"model": active_model, "edit": bool(prepared_bytes)},
                ):
                    resp = self._client.models.generate_content(
                        model=active_model,
                        contents=contents,
                    )
                # Find the first inline image part.
                raw: bytes | None = None
                text_out = ""
                candidates = getattr(resp, "candidates", []) or []
                for cand in candidates:
                    parts = getattr(getattr(cand, "content", None), "parts", []) or []
                    for part in parts:
                        if raw is None:
                            raw = _coerce_image_part(part)
                        if raw is None:
                            txt = getattr(part, "text", None)
                            if txt:
                                text_out += str(txt)
                    if raw:
                        break
                if not raw:
                    cand_details = []
                    for i, cand in enumerate(candidates):
                        fr = getattr(cand, "finish_reason", "unknown")
                        sr = getattr(cand, "safety_ratings", []) or []
                        sr_str = ", ".join(f"{getattr(r, 'category', '')}={getattr(r, 'probability', '')}" for r in sr)
                        cand_details.append(f"Candidate {i} (finish_reason={fr}, safety={sr_str})")
                    details_msg = "; ".join(cand_details)
                    raise RuntimeError(
                        "Gemini image response had no inline_data part "
                        f"(text='{text_out[:160]}', details={details_msg})"
                    )
                from app.services.gemini_client import _extract_usage_tokens

                in_tok, out_tok = _extract_usage_tokens(resp)
                logger.info(
                    "Nano Banana OK (%s, %.1fs, %d bytes, edit=%s, tokens=%d/%d)",
                    active_model,
                    time.time() - t0,
                    len(raw),
                    bool(prepared_bytes),
                    in_tok,
                    out_tok,
                )
                return {
                    "image_b64": base64.b64encode(raw).decode("ascii"),
                    "mime_type": "image/png",
                    "model_used": active_model,
                    "text": text_out,
                    "input_tokens": in_tok,
                    "output_tokens": out_tok,
                }
            except Exception as exc:  # noqa: BLE001
                last_exc = exc
                msg = repr(exc)
                transient = any(
                    tok in msg
                    for tok in ("503", "504", "timeout", "Timeout", "TimeoutException", "RESOURCE_EXHAUSTED")
                )
                if not transient or attempt == 2:
                    logger.warning(
                        "Nano Banana failed (attempt %d, giving up): %s",
                        attempt + 1,
                        msg[:240],
                    )
                    raise
                wait = 1.5 * (2 ** attempt)
                logger.info(
                    "Nano Banana transient error (attempt %d, sleeping %.1fs): %s",
                    attempt + 1,
                    wait,
                    msg[:160],
                )
                time.sleep(wait)
        assert last_exc is not None
        raise last_exc

    @staticmethod
    def _build_edit_prompt(
        user_prompt: str, meta: dict[str, Any] | None
    ) -> str:
        if "High-fidelity editorial product photograph" in user_prompt or "Studio lighting" in user_prompt or "Studio e-commerce flat-lay" in user_prompt:
            return user_prompt[:1000]
        meta = meta or {}
        descriptor_bits: list[str] = []
        for key in ("color", "material", "pattern", "category"):
            v = meta.get(key)
            if v:
                descriptor_bits.append(str(v))
        descriptor = ", ".join(descriptor_bits) if descriptor_bits else "garment"
        composed = (
            f"Commercial catalog product photograph of a complete isolated {descriptor}. {user_prompt}. "
            "Vertical portrait flat-lay, completely unfolded, centered on pure uniform studio background (#F5F2EB) "
            "for clean alpha cutout, diffused softbox lighting, sharp fabric weave and true color fidelity. "
            "Negative: person, mannequin, hanger, rod, shadow, text, watermark."
        )
        return composed[:1000]


def build_mass_reconstruction_prompt(item_analysis: dict[str, Any]) -> str:
    """Build a studio-quality reconstruction prompt for Nano Banana that preserves the original camera angle."""
    custom_prompt = (item_analysis.get("reconstruction_prompt") or "").strip()
    colors = item_analysis.get("colors") or []
    color_str = ", ".join(str(c) for c in colors if c) or str(item_analysis.get("color") or "")
    materials = item_analysis.get("fabric_materials") or []
    mat_str = ", ".join(str(m) for m in materials if m) or str(item_analysis.get("material") or "")
    pattern = str(item_analysis.get("pattern") or "")
    sub_cat = str(item_analysis.get("sub_category") or item_analysis.get("item_type") or item_analysis.get("category") or "garment")
    title = str(item_analysis.get("title") or item_analysis.get("name") or sub_cat)
    caption = str(item_analysis.get("caption") or "")

    spec_parts = [p for p in (color_str, mat_str, pattern, sub_cat) if p and p.lower() != "unknown"]
    spec_desc = " ".join(spec_parts) if spec_parts else title
    detail_clause = f" Details: {custom_prompt or caption}." if (custom_prompt or caption) else ""
    from app.services.fashion_rules_rag import get_brand_reconstruction_axioms
    brand_clause = get_brand_reconstruction_axioms(item_analysis)

    prompt = (
        f"Studio e-commerce product photograph of an isolated {title} ({spec_desc})."
        f"{detail_clause}{brand_clause} "
        "Preserve the original camera viewing angle from the input photo "
        "(keep side profile as side profile, back as back, top-down as top-down, 3/4 as 3/4; only use front-facing if the input is front-facing). "
        "Deskew, straighten, level, and align the garment upright relative to its own viewpoint "
        "(e.g. collar/waist at top and hem at bottom for front/back views; soles flat, level, and horizontal for side-profile footwear), "
        "completely unfolded, cleanly centered on pure solid white (#FFFFFF) with zero shadows. "
        "Even studio lighting preserving exact weave, elastic panels, stitching, and color. "
        "Negative: changing or rotating to a different viewpoint (e.g. side-to-front), tilted/skewed orientation, hanger, rod, shelf, mannequin, body, adjacent clothes, tags, shadows."
    )
    return prompt[:1000]



def _detect_mime_type(data: bytes) -> str:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8"):
        return "image/jpeg"
    if data.startswith(b"RIFF") and len(data) > 12 and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"GIF8"):
        return "image/gif"
    return "image/jpeg"  # default fallback


# ----------------------------------------------------------------- helpers
async def _to_bytes(image: bytes | str) -> bytes:
    if isinstance(image, bytes):
        return image
    if image.startswith("data:"):
        return base64.b64decode(image.split(",", 1)[1])
    from app.services.security_validator import safe_fetch_external

    resp = await safe_fetch_external(image, timeout=30.0, max_redirects=5, max_bytes=15_000_000)
    resp.raise_for_status()
    return resp.content


# Module-level singleton — None when the direct Gemini key is absent. The
# legacy HF FLUX fallback was retired in May 2026, so callers must handle
# the None case (typically a 503 surfaced to the user).
gemini_image_service = (
    GeminiImageService() if (settings.has_native_gemini and _genai is not None) else None
)


def get_gemini_image_service(
    user: dict[str, Any] | None = None,
    api_key: str | None = None,
) -> GeminiImageService | None:
    """Return a GeminiImageService initialized with the resolved user or system API key."""
    if not api_key and user:
        from app.services.auth import resolve_user_gemini_api_key
        api_key = resolve_user_gemini_api_key(user)
    if not api_key:
        api_key = settings.GEMINI_API_KEY
    if not api_key or _genai is None:
        return gemini_image_service
    if api_key == settings.GEMINI_API_KEY:
        return gemini_image_service
    try:
        return GeminiImageService(api_key=api_key)
    except Exception as exc:
        logger.warning("Failed to initialize user-specific GeminiImageService: %s", exc)
        return gemini_image_service


if gemini_image_service is None:
    logger.info(
        "Nano Banana disabled (no GEMINI_API_KEY or google-genai missing). "
        "Image edit / reconstruction endpoints will return 503 until a "
        "direct GEMINI_API_KEY is configured."
    )
else:
    logger.info(
        "Nano Banana enabled — model=%s", gemini_image_service.model
    )

