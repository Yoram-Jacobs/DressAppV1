"""Stylist Session Turn orchestrator — deepened HTTP-free turn pipeline.

Executes a single Stylist Session turn in one place:
STT -> StylingContext -> StylistBrain -> single QA pass -> widen enrichment
-> payload sanitization -> TTS synthesis -> suggested timestamp bookkeeping.
"""
from __future__ import annotations

import base64
import logging
import time
from typing import Any

from app.config import settings
from app.services.gemini_stylist import image_bytes_to_base64, sanitize_stylist_payload
from app.services.stt_service import stt_service
from app.services.stylist_brain import StylistBrain, stylist_brain_service
from app.services.styling_context import GroundedStylingContext, StylingContext, StylingContextPorts
from app.services.tts_service import tts_service

logger = logging.getLogger(__name__)


async def fetch_image_bytes(url_or_bytes: str | bytes) -> bytes:
    if isinstance(url_or_bytes, bytes):
        return url_or_bytes
    from app.services.security_validator import safe_fetch_external

    resp = await safe_fetch_external(url_or_bytes, timeout=30.0, max_redirects=5, max_bytes=15_000_000)
    resp.raise_for_status()
    return resp.content


def _localized_soft_error_summary(exc: Exception, lang: str) -> str:
    err_msg = str(exc)
    req_lang = (lang or "en").lower().split("-")[0]
    if "API_KEY_SERVICE_BLOCKED" in err_msg or "blocked" in err_msg.lower():
        return (
            "מפתח ה-API של Google חסום לגישה ל-Gemini (שגיאת API_KEY_SERVICE_BLOCKED). "
            "נא לוודא ש-Generative Language API מופעל ב-Google Cloud Console, או לייצר מפתח מ-Google AI Studio (aistudio.google.com) ולהזינו בפרופיל."
            if req_lang == "he"
            else "Your Google API key is blocked for Generative Language API (API_KEY_SERVICE_BLOCKED). "
            "Please enable 'Generative Language API' in Google Cloud Console or generate a key from Google AI Studio (aistudio.google.com)."
        )
    if "RESOURCE_EXHAUSTED" in err_msg or "429" in err_msg or "spending cap" in err_msg.lower():
        return (
            "מכסת השימוש ב-Gemini הסתיימה (429 Resource Exhausted / Spending Cap). "
            "נא לבדוק את מגבלות התקציב ב-Google AI Studio או להזין מפתח פעיל בהגדרות הפרופיל."
            if req_lang == "he"
            else "Google Gemini quota exceeded (429 Resource Exhausted). Please check your spend cap in Google AI Studio or update your API key in profile settings."
        )
    if "API_KEY_INVALID" in err_msg:
        return (
            "מפתח ה-API של Google Gemini אינו תקין. נא לעדכן את המפתח בהגדרות הפרופיל."
            if req_lang == "he"
            else "Google Gemini API key is invalid. Please update your API key in profile settings."
        )
    fallbacks = {
        "he": "מצטער — התקשיתי בהרכבת ההמלצה. נסה לנסח מחדש או לבחור פריטים אחרים מהארון.",
        "ar": "عذرًا — واجهت مشكلة في إعداد التوصية. حاول إعادة الصياغة أو إرفاق صورة.",
        "es": "Lo siento, tuve problemas para armar esa recomendación. Intenta reformular o adjuntar una foto.",
        "fr": "Désolé, j'ai eu du mal à élaborer cette recommandation. Essayez de reformuler votre demande.",
        "de": "Entschuldigung, ich hatte Schwierigkeiten, diese Empfehlung zusammenzustellen. Bitte versuche es erneut.",
        "it": "Spiacente, ho avuto problemi a creare questa raccomandazione. Prova a riformulare la richiesta.",
        "ru": "Извините, не удалось составить эту рекомендацию. Попробуйте переформулировать запрос.",
    }
    return fallbacks.get(
        req_lang,
        "Sorry — I had trouble putting that recommendation together. "
        "Try rephrasing, or attach a photo so I can see what you're working with.",
    )


async def run_stylist_session_turn(
    *,
    session_id: str,
    user: dict[str, Any],
    image_bytes: bytes | None = None,
    image_mime: str = "image/jpeg",
    user_text: str | None = None,
    voice_audio: bytes | None = None,
    voice_filename: str = "audio.webm",
    voice_mime: str = "audio/webm",
    lat: float | None = None,
    lng: float | None = None,
    language: str | None = None,
    voice_id: str | None = None,
    occasion: str | None = None,
    include_calendar: bool = False,
    conversation_history: list[dict[str, Any]] | None = None,
    recent_item_ids: set[str] | None = None,
    widen_search: bool = False,
    synthesize_tts: bool = True,
    api_key: str | None = None,
    model: str | None = None,
    styling_context: GroundedStylingContext | None = None,
    ports: StylingContextPorts | None = None,
    brain: StylistBrain | None = None,
    persist_suggested_timestamps: bool = True,
) -> dict[str, Any]:
    """Run one complete Stylist Session turn behind a single HTTP-free seam."""
    if not (user_text or voice_audio):
        raise ValueError("user_text or voice_audio is required")

    try:
        active_brain = brain or stylist_brain_service(api_key=api_key, model=model, user=user)
    except RuntimeError as exc:
        raise RuntimeError(f"Stylist brain is not configured: {exc}") from exc

    latency: dict[str, int] = {}
    req_lang = (language or user.get("preferred_language") or "en").lower().split("-")[0]

    # 1. Transcribe voice input when supplied
    transcript = user_text
    if voice_audio:
        t0 = time.perf_counter()
        tx = await stt_service.transcribe(
            voice_audio,
            filename=voice_filename,
            content_type=voice_mime,
            language=req_lang if req_lang != "auto" else None,
        )
        latency["whisper_ms"] = int((time.perf_counter() - t0) * 1000)
        transcript = tx["text"]

    final_user_text = (transcript or user_text or "").strip()
    if not final_user_text:
        raise ValueError("No user text available after transcription")

    # 2. Build unified StylingContext (single closet read + weather + calendar + rotation)
    from app.services.stylist_qa_engine import (
        evaluate_and_authorize_outfit,
        is_text_only_stylist_query,
    )

    is_audit_query = is_text_only_stylist_query(final_user_text, conversation_history)
    if styling_context is not None:
        ctx = styling_context
    else:
        t0 = time.perf_counter()
        ctx = await StylingContext.build(
            user,
            intent="chat",
            user_text=final_user_text,
            occasion=occasion,
            lat=lat,
            lng=lng,
            language=req_lang,
            voice_id=voice_id or settings.DEFAULT_TTS_MODEL,
            include_weather=True,
            include_calendar=include_calendar,
            include_rotation=not is_audit_query,
            prioritize=not is_audit_query,
            prioritize_limit=40,
            exclude_item_ids=recent_item_ids,
            conversation_history=conversation_history,
            ports=ports,
        )
        latency["context_ms"] = int((time.perf_counter() - t0) * 1000)

    result: dict[str, Any] = {
        "transcript": final_user_text if voice_audio else user_text,
        "segmented_image_url": None,
        "infilled_image_url": None,
        "weather_summary": ctx.weather_summary,
        "calendar_summary": ctx.calendar_summary,
        "outfit_recommendations": [],
        "reasoning_summary": "",
        "shopping_suggestions": [],
        "do_dont": [],
        "spoken_reply": "",
        "tts_audio_base64": None,
        "applied_preferences": ctx.applied_preferences,
        "latency_ms": latency,
    }

    closet_for_prompt = (
        ctx.all_garments
        if is_audit_query
        else (ctx.prioritized_garments or ctx.all_garments)
    )

    # 3. Invoke Stylist Brain (soft-degrades on unexpected LLM transport/quota errors)
    image_b64 = image_bytes_to_base64(image_bytes) if image_bytes else None
    t0 = time.perf_counter()
    try:
        advice = await active_brain.advise(
            session_id=session_id,
            user_text=final_user_text,
            image_base64=image_b64,
            image_mime=image_mime,
            weather=ctx.weather,
            calendar_events=ctx.calendar_events or None,
            cultural_rules=user.get("cultural_context"),
            user_profile=ctx.user_profile,
            closet_summary=closet_for_prompt,
            user_preferences_block=ctx.preferences_block,
        )
        latency["gemini_ms"] = int((time.perf_counter() - t0) * 1000)
        advice.setdefault("_meta", {})["stylist_brain"] = getattr(
            active_brain, "provider_name", "gemini"
        )
        result["outfit_recommendations"] = advice.get("outfit_recommendations", [])
        result["reasoning_summary"] = advice.get("reasoning_summary", "")
        result["shopping_suggestions"] = advice.get("shopping_suggestions", [])
        result["do_dont"] = advice.get("do_dont", [])
        result["spoken_reply"] = advice.get("spoken_reply") or advice.get("reasoning_summary", "")
    except Exception as exc:  # noqa: BLE001
        logger.exception("Stylist pipeline failed: %s", exc)
        fallback_msg = _localized_soft_error_summary(exc, ctx.language)
        result["reasoning_summary"] = fallback_msg
        result["spoken_reply"] = fallback_msg
        result["_soft_error"] = str(exc)[:200]

    # 4. Single authoritative QA pass (complete metadata: weather + recent_item_ids)
    if not result.get("_soft_error"):
        try:
            t0 = time.perf_counter()
            result = await evaluate_and_authorize_outfit(
                user_text=final_user_text or occasion or "",
                advice_payload=result,
                all_closet_items=ctx.all_garments,
                user_profile=ctx.user_profile,
                weather=ctx.weather,
                recent_item_ids=recent_item_ids,
                calendar_events=ctx.calendar_events,
                occasion=occasion,
            )
            latency["qa_ms"] = int((time.perf_counter() - t0) * 1000)
        except Exception as exc:  # noqa: BLE001
            logger.exception("Stylist QA evaluation failed: %s", exc)

    # 5. Marketplace / Trend Scout / Nano Banana widening (soft-fail)
    try:
        from app.services.stylist_widen import widen_stylist_response

        enrichment = await widen_stylist_response(
            user=ctx.user,
            user_text=final_user_text,
            advice=result,
            closet_summary={"items": closet_for_prompt} if closet_for_prompt else None,
            user_requested_widen=widen_search,
        )
        result["marketplace_suggestions"] = enrichment.get("marketplace_suggestions", [])
        result["fashion_scout_picks"] = enrichment.get("fashion_scout_picks", [])
        result["generated_examples"] = enrichment.get("generated_examples", [])
        result["widened_for"] = enrichment.get("widened_for", [])
    except Exception as exc:  # noqa: BLE001
        logger.warning("widen-stylist soft-failed: %s", repr(exc)[:200])
        result.setdefault("marketplace_suggestions", [])
        result.setdefault("fashion_scout_picks", [])
        result.setdefault("generated_examples", [])
        result.setdefault("widened_for", [])

    result["applied_preferences"] = ctx.applied_preferences

    # 6. Sanitize payload BEFORE synthesizing TTS
    result = sanitize_stylist_payload(result, lang=ctx.language)

    # 7. Gemini Native TTS from final post-QA / sanitized spoken reply
    target_voice = ctx.user_profile.get("preferred_voice_id") or settings.DEFAULT_TTS_MODEL
    if synthesize_tts and result.get("spoken_reply"):
        t0 = time.perf_counter()
        try:
            audio = await tts_service.speak_to_bytes(
                result["spoken_reply"], voice=target_voice, encoding="mp3"
            )
            result["tts_audio_base64"] = base64.b64encode(audio).decode("ascii")
        except Exception as exc:  # noqa: BLE001
            logger.warning("TTS synthesis failed: %s", exc)
        latency["tts_ms"] = int((time.perf_counter() - t0) * 1000)

    # 8. Persist suggested timestamps for wardrobe rotation
    if persist_suggested_timestamps and result.get("outfit_recommendations"):
        try:
            from app.services.stylist_scheduler_brain import update_suggested_timestamps

            suggested_cids = [
                str(itm.get("closet_item_id"))
                for rec in (result.get("outfit_recommendations") or [])
                for itm in (rec.get("items") or [])
                if itm.get("closet_item_id")
            ]
            if suggested_cids:
                await update_suggested_timestamps(suggested_cids)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Failed to update suggested timestamps: %s", exc)

    return result
