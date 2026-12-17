"""Provider abstraction for the DressApp Stylist Brain.

The runtime Stylist executes on Google Gemini (``gemini-3.5-flash-lite``).
The ``StylistBrain`` Protocol provides a narrow seam between production Gemini
adapters and in-memory test fakes.
"""
from __future__ import annotations

from typing import Any, Protocol

from app.services.gemini_stylist import gemini_stylist_service


class StylistBrain(Protocol):
    """Structural contract satisfied by production Gemini and test adapters."""

    provider_name: str

    async def advise(
        self,
        *,
        session_id: str,
        user_text: str,
        image_base64: str | None,
        image_mime: str = "image/jpeg",
        weather: dict[str, Any] | None = None,
        calendar_events: list[dict[str, Any]] | None = None,
        cultural_rules: list[dict[str, Any]] | None = None,
        user_profile: dict[str, Any] | None = None,
        closet_summary: list[dict[str, Any]] | None = None,
        user_preferences_block: str | None = None,
    ) -> dict[str, Any]:
        ...


class GeminiStylistBrain:
    """Adapter around ``gemini_stylist_service``."""

    provider_name = "gemini"

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        if api_key or model:
            from app.services.gemini_stylist import GeminiStylistService

            self._svc = GeminiStylistService(api_key=api_key, model=model)
        else:
            if gemini_stylist_service is None:
                raise RuntimeError(
                    "Gemini stylist service unavailable. Set GEMINI_API_KEY to enable it."
                )
            self._svc = gemini_stylist_service

    async def advise(self, **kwargs: Any) -> dict[str, Any]:
        return await self._svc.advise(**kwargs)


_service: StylistBrain | None = None


def stylist_brain_service(
    api_key: str | None = None,
    model: str | None = None,
    user: dict[str, Any] | None = None,
) -> StylistBrain:
    from app.services.auth import (
        is_tester_user,
        resolve_user_custom_gemini_api_key,
        resolve_user_gemini_model,
    )

    if user and isinstance(user, dict):
        custom_key = api_key or (
            resolve_user_custom_gemini_api_key(user) if is_tester_user(user) else None
        )
        gemini_model = model or resolve_user_gemini_model(user)
        return GeminiStylistBrain(api_key=custom_key, model=gemini_model)

    if api_key or model:
        return GeminiStylistBrain(api_key=api_key, model=model)

    global _service
    if _service is None:
        _service = GeminiStylistBrain()
    return _service


def reset_stylist_brain_service() -> None:
    """Clear the cached singleton. Exposed for tests."""
    global _service
    _service = None
