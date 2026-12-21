"""Deep Garment Assistant module behind CreditLedger & injectable ports (ADR-0017).

Consolidates credit-gated closet item AI operations previously embedded in
backend/app/api/v1/closet/ingestion.py:
- reanalyze_item
- chat_analyse_item
- repair_item_image
- edit_item_image

Fixes four live defects:
1. edit_item_image no longer swallows HTTP 402 credit exhaustion into 503.
2. Every failing AI call (missing image, unavailable provider, rejected validation,
   or upstream exception) automatically calls ``await receipt.refund()`` on the
   ADR-0010 ``CreditChargeReceipt``.
3. Removes the manual ``credit_buckets`` loop in ``chat_analyse_item`` in favor of
   ``credit_manager``.
4. Uses the developer-fixed model ``"gemini-3.6-flash"`` (consistent with ADR-0016).
"""
from __future__ import annotations

import base64
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import logging
import re
from typing import Any, Callable

logger = logging.getLogger(__name__)

DEFAULT_ASSISTANT_MODEL = "gemini-3.6-flash"
_UNSET: Any = object()

_ALLOWED_METADATA_FIELDS = frozenset(
    {
        "title", "name", "category", "sub_category", "item_type", "brand",
        "gender", "dress_code", "fit", "season", "tradition", "colors", "color",
        "fabric_materials", "material", "pattern", "state", "condition",
        "quality", "repair_advice", "tags",
    }
)


class AssistantError(Exception):
    """Base typed error mapped to HTTP status codes by the router."""

    def __init__(self, status_code: int, detail: Any, headers: dict[str, str] | None = None):
        super().__init__(str(detail))
        self.status_code = status_code
        self.detail = detail
        self.headers = headers or {}


async def _safe_refund(receipt: Any) -> None:
    if receipt is not None and hasattr(receipt, "refund"):
        try:
            await receipt.refund()
        except Exception as refund_exc:  # noqa: BLE001
            logger.warning("Failed to refund credit receipt: %s", refund_exc)


async def _default_charge(db: Any, user: dict[str, Any], *, operation: str, cost: int = 1) -> Any:
    from app.services.credit_manager import charge_credits

    return await charge_credits(
        db,
        user,
        cost=cost,
        operation=operation,
        raise_on_insufficient=False,
    )


def _default_exhaustion_info(user: dict[str, Any]) -> dict[str, Any]:
    from app.services.credit_manager import get_credit_exhaustion_info

    return get_credit_exhaustion_info(user)


def _default_available_credits(user: dict[str, Any]) -> int:
    from app.services.credit_manager import get_available_reconstruction_credits

    return int(get_available_reconstruction_credits(user))


def _default_user_tier(user: dict[str, Any]) -> str:
    from app.services.credit_manager import get_user_tier

    return get_user_tier(user)


@dataclass
class GarmentAssistantPorts:
    """Explicit dependency seam for GarmentAssistantService."""

    db: Any = None
    charge_fn: Callable[..., Any] | None = None
    exhaustion_info_fn: Callable[[dict[str, Any]], dict[str, Any]] | None = None
    available_credits_fn: Callable[[dict[str, Any]], int] | None = None
    user_tier_fn: Callable[[dict[str, Any]], str] | None = None
    read_image_bytes_fn: Callable[..., Any] | None = None
    reanalyze_fn: Callable[..., Any] | None = None
    llm_call_fn: Callable[..., Any] | None = None
    image_provider_factory: Callable[..., Any] | None = None
    reconstruct_fn: Callable[..., Any] | None = None
    upload_visual_fn: Callable[..., Any] | None = None
    ensure_transparent_cutout_fn: Callable[..., Any] | None = None
    model: str = DEFAULT_ASSISTANT_MODEL


def _build_402_error(
    exhaustion_fn: Callable[[dict[str, Any]], dict[str, Any]],
    user: dict[str, Any],
    *,
    feature: str = "generative_inpainting",
    message_override: str | None = None,
    code_override: str | None = None,
) -> AssistantError:
    info = exhaustion_fn(user) if exhaustion_fn else {"code": "credits_exhausted", "message": "Insufficient AI credits.", "i18n_key": "credits.exhausted"}
    return AssistantError(
        status_code=402,
        detail={
            "code": code_override or "credits_exhausted",
            "message": message_override or info.get("message") or "Insufficient AI credits.",
            "feature": feature,
        },
        headers={
            "X-Credit-Status": info.get("code", "exhausted"),
            "X-Credit-Exhaustion-Key": info.get("i18n_key", "credits.exhausted"),
            "X-I18n-Key": info.get("i18n_key", "credits.exhausted"),
        },
    )


class GarmentAssistantService:
    """Deep service owning credit-safe AI garment reanalysis, chat, repair, and image edits."""

    def __init__(self, ports: GarmentAssistantPorts):
        self.ports = ports

    async def _charge_or_raise(
        self,
        user: dict[str, Any],
        *,
        operation: str,
        feature: str = "generative_inpainting",
        message_override: str | None = None,
        code_override: str | None = None,
    ) -> Any:
        charge_fn = self.ports.charge_fn or _default_charge
        receipt = await charge_fn(self.ports.db, user, operation=operation, cost=1)
        if not receipt:
            exhaustion_fn = self.ports.exhaustion_info_fn or _default_exhaustion_info
            raise _build_402_error(
                exhaustion_fn,
                user,
                feature=feature,
                message_override=message_override,
                code_override=code_override,
            )
        return receipt

    def ensure_free_tier_credits(
        self,
        user: dict[str, Any],
        *,
        exhaustion_message: str | None = None,
    ) -> None:
        """Check available credits through credit_manager (replaces manual credit_buckets loop)."""
        tier_fn = self.ports.user_tier_fn or _default_user_tier
        if tier_fn(user) != "free":
            return
        avail_fn = self.ports.available_credits_fn or _default_available_credits
        if avail_fn(user) < 1:
            exhaustion_fn = self.ports.exhaustion_info_fn or _default_exhaustion_info
            raise _build_402_error(
                exhaustion_fn,
                user,
                feature="generative_inpainting",
                message_override=exhaustion_message,
            )

    async def reanalyze_garment(
        self,
        *,
        user: dict[str, Any],
        item: dict[str, Any],
        image_url: str | None,
        vision_service: Any,
        language: str | None = None,
        fill_empty_only: bool = False,
        analyze_lock: Any = None,
    ) -> dict[str, Any]:
        # Validate source image BEFORE charging credits (no wasted charges)
        if not image_url or not str(image_url).strip():
            raise AssistantError(400, "Item has no stored image to re-analyse. Replace the photo first.")
        raw = await self.ports.read_image_bytes_fn(image_url)
        if not raw:
            raise AssistantError(400, "Stored image is empty")

        receipt = await self._charge_or_raise(
            user,
            operation="reanalyze_item",
            feature="moreAiActions",
            code_override="daily_ai_limit_reached",
            message_override="Daily AI operation limit of 10 requests reached. Upgrade your plan to use more AI actions.",
        )

        try:
            update_doc = await self.ports.reanalyze_fn(
                raw,
                vision_service=vision_service,
                user=user,
                language=language,
                existing_doc=item,
                fill_empty_only=fill_empty_only,
                analyze_lock=analyze_lock,
            )
        except Exception as exc:  # noqa: BLE001
            await _safe_refund(receipt)
            logger.warning("Re-analyse failed (refunded): %r", exc)
            raise AssistantError(503, "Garment analyzer is temporarily unavailable. Please try again.") from exc

        if update_doc is None:
            await _safe_refund(receipt)
            raise AssistantError(
                422,
                "We couldn't identify a garment in the stored photo. Try replacing it with a clearer, well-lit shot.",
            )

        return {
            "item": {**item, **update_doc},
            "updated_fields": update_doc if update_doc else None,
        }

    async def edit_garment_image(
        self,
        *,
        user: dict[str, Any],
        item: dict[str, Any],
        source_bytes: bytes,
        prompt: str,
        img_provider: Any,
    ) -> dict[str, Any]:
        if img_provider is None:
            raise AssistantError(503, "Image generation service not configured")

        # Charge OUTSIDE the upstream try/except so HTTP 402 is NEVER swallowed into 503!
        receipt = await self._charge_or_raise(user, operation="edit_item_image")

        try:
            edit_res = await img_provider.edit_image(
                source_bytes,
                prompt,
                garment_metadata={
                    "title": item.get("title"),
                    "category": item.get("category"),
                    "color": item.get("color"),
                    "material": item.get("material"),
                    "pattern": item.get("pattern"),
                    "brand": item.get("brand"),
                },
            )
        except Exception as exc:  # noqa: BLE001
            await _safe_refund(receipt)
            logger.warning("Image edit failed for item %s (refunded): %s", item.get("id"), exc)
            raise AssistantError(
                503,
                "Image generation is temporarily unavailable. Please try again shortly.",
            ) from exc

        res_b64 = base64.b64encode(edit_res.image_bytes).decode("ascii")
        data_url = f"data:{edit_res.mime_type};base64,{res_b64}"
        variant_url = await self.ports.upload_visual_fn(
            data_url,
            fit_to_card=True,
            max_dim=1024,
            quality=75,
        )
        return {
            "variant_url": variant_url,
            "model_used": edit_res.model_name,
            "provider": edit_res.provider,
        }

    async def repair_garment_image(
        self,
        *,
        user: dict[str, Any],
        item: dict[str, Any],
        crop_bytes: bytes,
        analysis: dict[str, Any],
        reasons: list[str],
        validate: bool = True,
        api_key: str | None = None,
    ) -> dict[str, Any]:
        receipt = await self._charge_or_raise(user, operation="repair_item_crop")

        try:
            out = await self.ports.reconstruct_fn(
                crop_bytes,
                analysis,
                reasons=reasons,
                validate=validate,
                api_key=api_key,
                user=user,
            )
        except Exception as exc:  # noqa: BLE001
            await _safe_refund(receipt)
            logger.warning("Repair failed for item %s (refunded): %s", item.get("id"), exc)
            raise AssistantError(502, "Reconstruction service unavailable. Please try again later.") from exc

        if out is None:
            await _safe_refund(receipt)
            raise AssistantError(502, "Reconstruction service unavailable. Please try again later.")

        if not out.get("validated"):
            await _safe_refund(receipt)
            return {
                "applied": False,
                "reconstruction": out,
                "detail": out.get("rejected_reason")
                or "Reconstructor produced an off-category image; keep the existing one.",
            }

        return {"applied": True, "reconstruction": out}

    async def run_chat_image_edit(
        self,
        *,
        user: dict[str, Any],
        item: dict[str, Any],
        raw_bytes: bytes,
        edit_prompt: str,
        user_tier: str,
        user_lang: str,
        custom_gemini_key: str | None,
        localize_msg_fn: Callable[..., str],
    ) -> dict[str, Any]:
        """Credit-safe chat-driven image edit with automatic refund when provider is missing or fails."""
        exhaustion_msg = localize_msg_fn("credits_exhausted_free", user_lang) if user_tier == "free" else None
        receipt = await self._charge_or_raise(
            user,
            operation="chat_image_edit",
            message_override=exhaustion_msg,
        )

        img_provider = None
        if self.ports.image_provider_factory is not None:
            try:
                img_provider = self.ports.image_provider_factory(
                    user_custom_gemini_key=custom_gemini_key,
                    provider_override="gemini",
                )
            except Exception as prov_err:  # noqa: BLE001
                logger.warning("No image generation provider available: %s", prov_err)

        if img_provider is None:
            await _safe_refund(receipt)
            return {
                "ok": False,
                "action": "clarification",
                "reply": "Image editing service temporarily unavailable.",
            }

        try:
            edit_res = await img_provider.edit_image(
                image_bytes=raw_bytes,
                prompt=edit_prompt,
                strength=0.45,
                garment_metadata={
                    "title": item.get("title"),
                    "category": item.get("category"),
                    "color": item.get("color"),
                    "material": item.get("material"),
                    "pattern": item.get("pattern"),
                    "brand": item.get("brand"),
                },
            )
        except Exception as edit_exc:  # noqa: BLE001
            await _safe_refund(receipt)
            logger.warning("Image edit failed in chat_analyse (refunded): %s", edit_exc)
            exc_str = str(edit_exc).lower()
            if "spending cap" in exc_str or "resource_exhausted" in exc_str or "quota" in exc_str or "429" in exc_str:
                reply = localize_msg_fn("image_edit_quota_exceeded", user_lang)
            else:
                reply = localize_msg_fn("image_edit_failed", user_lang, user_msg=edit_prompt)
            return {"ok": False, "action": "clarification", "reply": reply}

        return {"ok": True, "edit_res": edit_res}

    @staticmethod
    def filter_metadata_updates(meta_updates: dict[str, Any] | None) -> dict[str, Any]:
        if not isinstance(meta_updates, dict):
            return {}
        return {k: v for k, v in meta_updates.items() if k in _ALLOWED_METADATA_FIELDS}

    @staticmethod
    def strip_json_fence(raw_text: str) -> dict[str, Any]:
        clean = (raw_text or "").strip()
        if "```" in clean:
            m = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", clean)
            if m:
                clean = m.group(1).strip()
            else:
                clean = re.sub(r"^```(?:json)?\s*", "", clean)
                clean = re.sub(r"\s*```$", "", clean).strip()
        return json.loads(clean)

    @property
    def model(self) -> str:
        return self.ports.model or DEFAULT_ASSISTANT_MODEL

    @staticmethod
    def build_reconstruction_metadata(edit_res: Any, prompt: str) -> dict[str, Any]:
        return {
            "method": f"{edit_res.provider}_chat",
            "prompt": prompt,
            "model": edit_res.model_name,
            "provider": edit_res.provider,
            "latency_ms": edit_res.latency_ms,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
