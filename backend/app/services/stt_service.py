"""Speech-to-Text service using Google Gemini multimodal transcription."""
from __future__ import annotations

import logging
import time
from typing import Any

from app.services import provider_activity
from app.services.gemini_client import get_default_client

logger = logging.getLogger(__name__)


class GeminiSTTService:
    async def transcribe(
        self,
        audio_bytes: bytes,
        filename: str = "audio.webm",
        content_type: str = "audio/webm",
        language: str | None = None,
        provider: str | None = None,
    ) -> dict[str, Any]:
        """Transcribe audio using native Gemini multimodal capability."""
        t0 = time.perf_counter()
        client = await get_default_client()

        lang_hint = language or "en"
        prompt = (
            "Transcribe this audio precisely. Output ONLY the raw transcription text in the language "
            "it was spoken. Do not add any introductory or concluding text, formatting, or commentary."
        )
        if lang_hint and lang_hint != "auto":
            prompt += f" The audio is expected to be in {lang_hint}."

        logger.info("Gemini STT transcribe bytes=%d language=%s", len(audio_bytes), lang_hint)

        ok = False
        last_err: str | None = None
        text = ""
        try:
            text = await client.vision(
                user_parts=[prompt, (audio_bytes, content_type)],
                temperature=0.0,
            )
            text = text.strip()
            ok = True
        except Exception as exc:
            last_err = repr(exc)
            logger.exception("Gemini STT transcription failed")
            raise
        finally:
            provider_activity.record(
                "gemini-stt",
                ok=ok,
                latency_ms=int((time.perf_counter() - t0) * 1000),
                error=last_err,
                extra={"bytes": len(audio_bytes), "language": lang_hint},
            )

        return {"text": text, "language": lang_hint, "raw": {"text": text}}


stt_service = GeminiSTTService()
