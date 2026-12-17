"""llm_gateway.py - Centralized gateway routing DressApp's LLM completions to Google Gemini."""
from __future__ import annotations

import base64
import logging
import re
from typing import Any

from app.config import settings
from app.services.auth import (
    is_paid_tier_user,
    is_tester_user,
    resolve_user_custom_gemini_api_key,
    resolve_user_gemini_model,
)
from app.services.gemini_client import GeminiClient

logger = logging.getLogger(__name__)

# Pattern to strip internal chain-of-thought channel tokens emitted by reasoning models
THOUGHT_PATTERN = re.compile(r"<\|channel\>thought.*?<channel\|>", re.DOTALL)
THINK_TAG_PATTERN = re.compile(r"<think>.*?</think>", re.DOTALL)

DEFAULT_MAIN_MODEL = "gemini-3.5-flash-lite"


def strip_thinking_tokens(text: str) -> str:
    """Removes thinking channel markers and scratchpads from model text."""
    if not text:
        return ""
    cleaned = THOUGHT_PATTERN.sub("", text)
    cleaned = THINK_TAG_PATTERN.sub("", cleaned)
    return cleaned.strip()


async def call_main_llm(
    *,
    user_text: str,
    system_prompt: str | None = None,
    image_b64_jpeg: str | None = None,
    max_tokens: int = 2048,
    temperature: float = 0.2,
    json_schema: dict[str, Any] | None = None,
    response_mime_type: str | None = None,
    think: bool = False,
    api_key: str | None = None,
    model: str | None = None,
    fallback_model: str | None = None,
    force_provider: str | None = None,
    user: dict[str, Any] | None = None,
    skip_translation: bool = False,
    timeout: float | None = None,
) -> str:
    """Invoke Google Gemini (``gemini-3.5-flash-lite``) for text or multimodal completions."""
    target_model = model or fallback_model or DEFAULT_MAIN_MODEL

    if user:
        if not is_tester_user(user) and not is_paid_tier_user(user):
            target_model = (
                getattr(settings, "FREE_STYLIST_MODEL", DEFAULT_MAIN_MODEL)
                or DEFAULT_MAIN_MODEL
            )
        elif not model and not fallback_model:
            custom_gemini_model = resolve_user_gemini_model(user)
            if custom_gemini_model:
                target_model = custom_gemini_model

    if target_model in (
        "gemini-3.5-flash",
        "gemini-3.5-pro",
        "gemini-pro",
        "models/gemini-3.5-pro",
        "gemini-2.5-flash",
        "models/gemini-2.5-flash",
        "gemini-2.5-flash-lite",
        "models/gemini-2.5-flash-lite",
    ):
        target_model = DEFAULT_MAIN_MODEL

    ctx_token = None
    if isinstance(user, dict) and user.get("id"):
        try:
            from app.services.credit_manager import bind_usage_context, reset_usage_context

            ctx_token = bind_usage_context(user.get("id"), "llm_gateway")
        except Exception:  # noqa: BLE001
            ctx_token = None
    try:
        active_key = (
            api_key
            or (resolve_user_custom_gemini_api_key(user) if user else None)
            or settings.gemini_chat_key
        )
        if not active_key:
            raise RuntimeError("No Gemini API key configured for call_main_llm")

        client = GeminiClient(api_key=active_key)
        mime_type = response_mime_type or (
            "application/json" if json_schema else None
        )
        t_budget = int(think) if (isinstance(think, int) and think > 0) else None

        if image_b64_jpeg:
            try:
                img_bytes = base64.b64decode(image_b64_jpeg)
                user_parts: list[Any] = [user_text, (img_bytes, "image/jpeg")]
            except Exception as b64_err:
                logger.warning(
                    "Failed to decode image_b64_jpeg in call_main_llm; proceeding text-only: %s",
                    b64_err,
                )
                user_parts = [user_text]

            logger.info(
                "Executing multimodal LLM completion via Gemini (%s, thinking_budget=%s)",
                target_model,
                t_budget,
            )
            return await client.vision(
                user_parts=user_parts,
                system=system_prompt,
                model=target_model,
                temperature=temperature,
                max_tokens=max_tokens,
                response_mime_type=mime_type,
                response_schema=json_schema,
                thinking_budget=t_budget,
            )

        logger.info(
            "Executing text LLM completion via Gemini (%s, thinking_budget=%s)",
            target_model,
            t_budget,
        )
        return await client.text(
            user_text=user_text,
            system=system_prompt,
            model=target_model,
            temperature=temperature,
            max_tokens=max_tokens,
            response_mime_type=mime_type,
            response_schema=json_schema,
            thinking_budget=t_budget,
        )
    finally:
        if ctx_token is not None:
            reset_usage_context(ctx_token)
