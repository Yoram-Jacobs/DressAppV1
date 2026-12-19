"""Receipt, DPP, and product-URL ingestion helpers (ADR-0025).

Centralizes the developer-fixed Gemini model (`gemini-3.5-flash`), invalid-key
fallback retry logic, tracking-parameter URL stripping, and retail Referer
resolution behind injectable ports so ``dpp_receipts.py`` stays focused on HTTP.
"""

from __future__ import annotations

import logging
from typing import Any, Callable
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

logger = logging.getLogger(__name__)

DEFAULT_RECEIPT_MODEL = "gemini-3.5-flash"

_TRACKING_PARAMS = frozenset({"cto_pld", "fbclid", "gclid"})

_RETAIL_REFERERS: tuple[tuple[str, str], ...] = (
    ("asos", "https://www.asos.com/"),
    ("zara", "https://www.zara.com/"),
    ("hm.com", "https://www2.hm.com/"),
    ("mango", "https://shop.mango.com/"),
)


def is_invalid_api_key_error(exc: Exception) -> bool:
    msg = str(exc)
    return "API_KEY_INVALID" in msg or "API key not valid" in msg


def sanitize_product_url(raw_url: str) -> str:
    """Strip common tracking query parameters while preserving retail image macros."""
    clean_url = str(raw_url or "").strip()
    try:
        parsed = urlparse(clean_url)
        qsl = parse_qsl(parsed.query, keep_blank_values=True)
        clean_qsl = [
            (k, v)
            for k, v in qsl
            if not k.lower().startswith("utm_") and k.lower() not in _TRACKING_PARAMS
        ]
        if len(clean_qsl) < len(qsl):
            return urlunparse(parsed._replace(query=urlencode(clean_qsl)))
    except Exception:  # noqa: BLE001
        pass
    return clean_url


def resolve_retail_referer(domain: str, scheme: str = "https") -> str:
    """Return a friendly Referer header for known retail CDNs."""
    d = str(domain or "").lower()
    for needle, referer in _RETAIL_REFERERS:
        if needle in d:
            return referer
    return f"{scheme or 'https'}://{domain}/" if domain else ""


async def call_gemini_vision_with_fallback(
    user: dict[str, Any],
    *,
    user_parts: list[Any],
    system: str | None = None,
    response_mime_type: str | None = None,
    temperature: float | None = None,
    model: str = DEFAULT_RECEIPT_MODEL,
    api_key_resolver: Callable[[dict[str, Any]], str | None] | None = None,
    server_key: str | None = None,
    client_factory: Callable[..., Any] | None = None,
) -> str:
    """Invoke Gemini vision with developer-fixed model and platform-key fallback."""
    if api_key_resolver is None:
        from app.services.auth import resolve_user_gemini_api_key

        api_key_resolver = resolve_user_gemini_api_key
    if server_key is None:
        from app.config import settings

        server_key = settings.GEMINI_API_KEY
    if client_factory is None:
        from app.services.gemini_client import get_gemini_client

        client_factory = get_gemini_client

    user_api_key = api_key_resolver(user)
    gemini = client_factory(user=user, api_key=user_api_key)
    try:
        return await gemini.vision(
            user_parts=user_parts,
            system=system,
            response_mime_type=response_mime_type,
            temperature=temperature,
            model=model,
        )
    except Exception as exc:
        if server_key and user_api_key != server_key and is_invalid_api_key_error(exc):
            logger.warning(
                "Custom Gemini API key rejected during receipt processing; retrying with platform GEMINI_API_KEY."
            )
            fallback_gemini = client_factory(api_key=server_key)
            return await fallback_gemini.vision(
                user_parts=user_parts,
                system=system,
                response_mime_type=response_mime_type,
                temperature=temperature,
                model=model,
            )
        raise
