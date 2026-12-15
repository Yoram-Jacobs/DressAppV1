"""/api/v1/stylist — authenticated multimodal stylist route (Phase 2 + R).

Phase R adds multi-session support:
  * accepts an optional ``session_id`` form field on POST /stylist
  * sessions CRUD under /stylist/sessions
  * history is per-session
"""
from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from app.config import settings
from app.services.auth import get_current_user
from app.services.calendar_service import calendar_service
from app.services.logic import get_styling_advice
from app.services.session_titles import generate_session_title
from app.services.stylist_memory import (
    append_message,
    closet_summary_for,
    create_session,
    delete_session,
    full_history,
    get_or_create_active_session,
    get_session,
    list_sessions,
    recent_messages,
    update_session,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/stylist", tags=["stylist"])


def _safe_session(session: dict) -> dict:
    """Strip Mongo _id to keep the payload JSON-safe and sanitize titles."""
    res = {k: v for k, v in session.items() if k != "_id"}
    title = res.get("title")
    snippet = str(res.get("snippet") or "").strip()
    from app.services.session_titles import _fallback_title, clean_title

    if not title or not isinstance(title, str) or title.strip() in (
        "Untitled chat",
        "שיחה ללא שם",
        "New conversation",
        "Style advice",
    ):
        if snippet:
            res["title"] = _fallback_title(snippet)
    elif any(
        bad in title.lower()
        for bad in (
            '"action"',
            '"text"',
            'action":',
            'text":',
            '{"',
            '"}',
            "אצ'ו",
            "מדריך אבזרי לבוש",
        )
    ):
        res["title"] = clean_title(title, fallback_query=snippet or "Style advice")
    return res


# ---------------------------------------------------------------------------
# Sessions CRUD
# ---------------------------------------------------------------------------
@router.get("/sessions")
async def stylist_sessions(
    user: dict = Depends(get_current_user),
    limit: int = 50,
) -> dict[str, Any]:
    """Newest-first list of the user's conversation sessions."""
    sessions = await list_sessions(user["id"], limit=limit)
    return {"sessions": [_safe_session(s) for s in sessions]}


@router.post("/sessions")
async def stylist_create_session(
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Create a fresh session. The title will be filled on the first turn."""
    session = await create_session(user["id"])
    from app.services.sync_service import broadcast_sync_event
    await broadcast_sync_event(user["id"], "stylist_updated", {"action": "create_session", "session_id": session.get("id")})
    return _safe_session(session)


@router.delete("/sessions/{session_id}")
async def stylist_delete_session(
    session_id: str,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    ok = await delete_session(session_id, user["id"])
    if not ok:
        raise HTTPException(404, "Session not found")
    from app.services.sync_service import broadcast_sync_event
    await broadcast_sync_event(user["id"], "stylist_updated", {"action": "delete_session", "session_id": session_id})
    return {"deleted": True, "session_id": session_id}


# ---------------------------------------------------------------------------
# POST /stylist/transcribe — standalone Speech-to-Text transcription
# ---------------------------------------------------------------------------
@router.post("/transcribe")
async def stylist_transcribe(
    file: UploadFile = File(..., description="Audio file to transcribe"),
    language: str = Form("auto"),
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Transcribe user voice audio via Gemini/Eyes multimodal STT."""
    from app.services.upload_manager import read_upload_bounded

    audio_bytes = await read_upload_bounded(file, 20 * 1024 * 1024)
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Empty audio file provided.")

    from app.services.stt_service import stt_service

    content_type = file.content_type or "audio/webm"
    if content_type == "application/octet-stream" and file.filename:
        if file.filename.endswith(".wav"):
            content_type = "audio/wav"
        elif file.filename.endswith(".mp3"):
            content_type = "audio/mp3"
        elif file.filename.endswith(".ogg"):
            content_type = "audio/ogg"
        else:
            content_type = "audio/webm"

    ai_cfg = (user.get("ai_configuration") if isinstance(user, dict) else getattr(user, "ai_configuration", None)) or {}
    selected_model = ai_cfg.get("selected_model") or ""
    selected_provider = ai_cfg.get("selected_provider") or ""
    provider = "gemma" if (selected_provider == "dressapp" or selected_model in ("Eyes v1", "gemma", "gemma-4-E4B-it-Q3_K_M.gguf")) else None

    try:
        res = await stt_service.transcribe(
            audio_bytes=audio_bytes,
            filename=file.filename or "audio.webm",
            content_type=content_type,
            language=language if language != "auto" else None,
            provider=provider,
        )
        return {
            "text": res.get("text", "").strip(),
            "language": res.get("language") or language,
        }
    except Exception as exc:
        logger.exception("STT transcribe endpoint failed: %s", exc)
        raise HTTPException(status_code=500, detail=f"Audio transcription failed: {exc}") from exc


# ---------------------------------------------------------------------------
# POST /stylist — primary conversational endpoint
# ---------------------------------------------------------------------------
@router.post("")
async def stylist_endpoint(
    text: str | None = Form(default=None),
    voice_audio: UploadFile | None = File(default=None),
    image: UploadFile | None = File(default=None),
    do_infill: bool = Form(default=False),
    infill_prompt: str | None = Form(default=None),
    lat: float | None = Form(default=None),
    lng: float | None = Form(default=None),
    include_calendar: bool = Form(default=False),
    language: str | None = Form(default=None),
    voice_id: str | None = Form(default=None),
    occasion: str | None = Form(default=None),
    skip_tts: bool = Form(default=False),
    session_id: str | None = Form(default=None),
    widen_search: bool = Form(default=False),
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    if not text and not voice_audio:
        raise HTTPException(400, "Provide `text` or `voice_audio`.")

    from app.services.upload_manager import read_upload_bounded

    image_bytes: bytes | None = None
    image_mime = "image/jpeg"
    if image is not None:
        image_bytes = await read_upload_bounded(image, 15 * 1024 * 1024)
        image_mime = image.content_type or "image/jpeg"

    audio_bytes: bytes | None = None
    audio_filename = "audio.webm"
    audio_mime = "audio/webm"
    if voice_audio is not None:
        audio_bytes = await read_upload_bounded(voice_audio, 20 * 1024 * 1024)
        audio_filename = voice_audio.filename or audio_filename
        audio_mime = voice_audio.content_type or audio_mime

    calendar_events: list[dict[str, Any]] | None = None
    if include_calendar:
        calendar_events = await calendar_service.get_events_for_user(user)

    if lat is None or lng is None:
        home = user.get("home_location") or {}
        lat = lat if lat is not None else home.get("lat")
        lng = lng if lng is not None else home.get("lng")

    # Resolve target session: explicit id > last active > create fresh.
    session: dict | None = None
    if session_id:
        session = await get_session(session_id, user["id"])
    if not session:
        session = await get_or_create_active_session(user["id"])

    is_first_turn = (session.get("turns") or 0) == 0

    history = await recent_messages(session["id"], limit=10)
    
    # Extract closet item IDs suggested in recent turns of this session to enforce wardrobe rotation
    recent_item_ids: set[str] = set()
    for m in history:
        payload = m.get("assistant_payload") or {}
        for rec in payload.get("outfit_recommendations") or []:
            for itm in rec.get("items") or []:
                cid = itm.get("closet_item_id")
                if cid:
                    recent_item_ids.add(str(cid))

    from app.services.stylist_scheduler_brain import (
        get_recent_wardrobe_history,
        get_rotation_prioritized_closet,
    )
    from app.services.stylist_qa_engine import is_text_only_stylist_query
    user_gender = user.get("sex") or user.get("gender")
    all_user_closet = await closet_summary_for(user["id"], limit=500)
    conv_history_list = [
        {
            "role": m.get("role"),
            "transcript": m.get("transcript"),
            "payload": m.get("assistant_payload"),
        }
        for m in history
    ]
    if is_text_only_stylist_query(text, conv_history_list):
        # Provide the complete wardrobe inventory when the user asks to explore/audit/compare their closet
        closet = all_user_closet
    else:
        try:
            recent_item_weights, _ = await get_recent_wardrobe_history(user["id"], lookback_days=14)
        except Exception:
            recent_item_weights = {}
        for rid in recent_item_ids:
            recent_item_weights.setdefault(rid, 0)
        prioritized_closet = await get_rotation_prioritized_closet(
            user["id"],
            limit=40,
            style_dress_for=text,
            user_gender=user_gender,
            recent_item_ids=recent_item_ids,
            recent_item_weights=recent_item_weights,
        )
        closet = prioritized_closet if prioritized_closet else all_user_closet


    user_profile = {
        "sex": user_gender,
        "gender": user_gender,
        "display_name": user.get("display_name") or user.get("name") or user.get("first_name"),
        "body_measurements": user.get("body_measurements"),
        "modesty_level": user.get("modesty_level") or (user.get("cultural_context") or {}).get("dress_conservativeness"),
        "preferred_language": (language or user.get("preferred_language") or "en").lower(),
        "preferred_voice_id": user.get("preferred_voice_id") or voice_id or settings.DEFAULT_TTS_MODEL,
        "style_profile": user.get("style_profile"),
        "cultural_context": user.get("cultural_context"),
        "conversation_history": conv_history_list,
    }

    # Pre-check and reserve 1 AI credit BEFORE running LLM/Vision/TTS calls
    from app.db.database import get_db
    from app.services.billing_service import deduct_user_credits, get_user_tier, refund_user_credits
    from app.services.credit_manager import make_insufficient_credits_exception

    db = get_db()
    if not await deduct_user_credits(db, user, cost=1, operation="stylist_chat"):
        raise make_insufficient_credits_exception(user, cost=1)

    user_msg_doc = await append_message(
        session_id=session["id"],
        role="user",
        input_modality=(
            "image+voice"
            if image_bytes and audio_bytes
            else "image+text"
            if image_bytes
            else "voice"
            if audio_bytes
            else "text"
        ),
        transcript=text,
        image_refs=[],
        context={"lat": lat, "lng": lng, "include_calendar": include_calendar},
    )

    # Resolve user's API key and model if a custom key was configured
    from app.services.auth import resolve_user_custom_gemini_api_key, resolve_user_gemini_model
    api_key_resolved = resolve_user_custom_gemini_api_key(user)
    user_model = resolve_user_gemini_model(user)

    # Phase S — render user preferences once (cheap, ~1ms) so we can
    # both inject them into the LLM prompt AND echo the applied keys.
    from app.services.user_preferences import render_user_preferences
    prefs_block, applied_prefs = render_user_preferences(user)

    async def _refund_reserved_credit() -> None:
        if get_user_tier(user) == "free":
            try:
                await refund_user_credits(db, user["id"], 1, credit_type="free_daily_quota")
            except Exception as ref_exc:  # noqa: BLE001
                logger.warning("Failed to refund stylist credit for user %s: %s", user.get("id"), ref_exc)

    try:
        advice = await get_styling_advice(
            session_id=session["id"],
            image_bytes=image_bytes,
            image_mime=image_mime,
            user_text=text,
            voice_audio=audio_bytes,
            voice_filename=audio_filename,
            voice_mime=audio_mime,
            do_infill=do_infill,
            infill_prompt=infill_prompt,
            lat=lat,
            lng=lng,
            language=user_profile["preferred_language"],
            voice_id=user_profile["preferred_voice_id"],
            calendar_events=calendar_events,
            cultural_rules=user.get("cultural_context"),
            user_profile=user_profile,
            closet_summary=closet,
            all_closet_items=all_user_closet,
            user_preferences_block=prefs_block,
            synthesize_tts=not skip_tts,
            api_key=api_key_resolved,
            model=user_model,
        )
    except HTTPException:
        raise
    except ValueError as exc:
        await _refund_reserved_credit()
        raise HTTPException(400, str(exc)) from exc
    except RuntimeError as exc:
        await _refund_reserved_credit()
        logger.exception("Stylist misconfiguration")
        raise HTTPException(503, str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        # Phase S: never 500 the chat — degrade gracefully so the user
        # gets a soft apology instead of a hard error. Especially
        # important when the user asks about something not in the closet.
        err_msg = str(exc)
        logger.exception("Stylist pipeline failed: %s", err_msg)
        _req_lang = (user_profile.get("preferred_language") or "en").lower()
        if "API_KEY_SERVICE_BLOCKED" in err_msg or "blocked" in err_msg.lower():
            _fallback_summary = (
                "מפתח ה-API של Google חסום לגישה ל-Gemini (שגיאת API_KEY_SERVICE_BLOCKED). "
                "נא לוודא ש-Generative Language API מופעל ב-Google Cloud Console, או לייצר מפתח מ-Google AI Studio (aistudio.google.com) ולהזינו בפרופיל."
                if _req_lang == "he" else
                "Your Google API key is blocked for Generative Language API (API_KEY_SERVICE_BLOCKED). "
                "Please enable 'Generative Language API' in Google Cloud Console or generate a key from Google AI Studio (aistudio.google.com)."
            )
        elif "RESOURCE_EXHAUSTED" in err_msg or "429" in err_msg or "spending cap" in err_msg.lower():
            _fallback_summary = (
                "מכסת השימוש ב-Gemini הסתיימה (429 Resource Exhausted / Spending Cap). "
                "נא לבדוק את מגבלות התקציב ב-Google AI Studio או להזין מפתח פעיל בהגדרות הפרופיל."
                if _req_lang == "he" else
                "Google Gemini quota exceeded (429 Resource Exhausted). Please check your spend cap in Google AI Studio or update your API key in profile settings."
            )
        elif "API_KEY_INVALID" in err_msg:
            _fallback_summary = (
                "מפתח ה-API של Google Gemini אינו תקין. נא לעדכן את המפתח בהגדרות הפרופיל."
                if _req_lang == "he" else
                "Google Gemini API key is invalid. Please update your API key in profile settings."
            )
        elif _req_lang == "he":
            _fallback_summary = "מצטער — התקשיתי בהרכבת ההמלצה. נסה לנסח מחדש או לבחור פריטים אחרים מהארון."
        elif _req_lang == "ar":
            _fallback_summary = "عذرًا — واجهت مشكلة في إعداد التوصية. حاول إعادة الصياغة أو إرفاق صورة."
        elif _req_lang == "es":
            _fallback_summary = "Lo siento, tuve problemas para armar esa recomendación. Intenta reformular o adjuntar una foto."
        elif _req_lang == "fr":
            _fallback_summary = "Désolé, j'ai eu du mal à élaborer cette recommandation. Essayez de reformuler votre demande."
        elif _req_lang == "de":
            _fallback_summary = "Entschuldigung, ich hatte Schwierigkeiten, diese Empfehlung zusammenzustellen. Bitte versuche es erneut."
        elif _req_lang == "it":
            _fallback_summary = "Spiacente, ho avuto problemi a creare questa raccomandazione. Prova a riformulare la richiesta."
        elif _req_lang == "ru":
            _fallback_summary = "Извините, не удалось составить эту рекомендацию. Попробуйте переформулировать запрос."
        else:
            _fallback_summary = (
                "Sorry — I had trouble putting that recommendation together. "
                "Try rephrasing, or attach a photo so I can see what you're working with."
            )

        advice = {
            "reasoning_summary": _fallback_summary,
            "spoken_reply": _fallback_summary,
            "outfit_recommendations": [],
            "shopping_suggestions": [],
            "do_dont": [],
            "latency_ms": {},
            "_soft_error": str(exc)[:200],
        }

    # Phase S — horizon expansion: marketplace + fashion-scout + Nano Banana
    # visualisation, all soft-failing so this branch can't 500.
    try:
        from app.services.stylist_widen import widen_stylist_response
        enrichment = await widen_stylist_response(
            user=user,
            user_text=text or "",
            advice=advice,
            closet_summary={"items": closet} if closet else None,
            user_requested_widen=widen_search,
        )
        advice["marketplace_suggestions"] = enrichment.get("marketplace_suggestions", [])
        advice["fashion_scout_picks"] = enrichment.get("fashion_scout_picks", [])
        advice["generated_examples"] = enrichment.get("generated_examples", [])
        advice["widened_for"] = enrichment.get("widened_for", [])
    except Exception as exc:  # noqa: BLE001
        logger.warning("widen-stylist soft-failed: %s", repr(exc)[:200])
    advice["applied_preferences"] = applied_prefs

    # Quality Assurance Test: Analyze overall look against user prompt, replace invalid/missing garments, and authorize
    try:
        from app.services.stylist_qa_engine import evaluate_and_authorize_outfit
        advice = await evaluate_and_authorize_outfit(
            user_text=text or occasion or "",
            advice_payload=advice,
            all_closet_items=all_user_closet,
            user_profile=user_profile,
            recent_item_ids=recent_item_ids,
        )
    except Exception as exc:  # noqa: BLE001
        logger.exception("Stylist QA evaluation failed in stylist_endpoint: %s", exc)

    # Final pass: sanitize all text fields (scrub CJK bleed, drop fake URLs, polish Do/Don't prefixes)
    from app.services.gemini_stylist import sanitize_stylist_payload
    advice = sanitize_stylist_payload(advice, lang=user_profile.get("preferred_language") or "en")

    # Update last_suggested_at for recommended garments so wardrobe rotation stays fresh across turns
    try:
        from app.services.stylist_scheduler_brain import update_suggested_timestamps
        suggested_cids = [
            str(itm.get("closet_item_id"))
            for rec in (advice.get("outfit_recommendations") or [])
            for itm in (rec.get("items") or [])
            if itm.get("closet_item_id")
        ]
        if suggested_cids:
            await update_suggested_timestamps(suggested_cids)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to update suggested timestamps: %s", exc)

    await append_message(
        session_id=session["id"],
        role="assistant",
        input_modality="text",
        transcript=advice.get("reasoning_summary") or "",
        assistant_payload={
            k: advice.get(k)
            for k in (
                "outfit_recommendations",
                "shopping_suggestions",
                "do_dont",
                "weather_summary",
                "calendar_summary",
                "segmented_image_url",
                "infilled_image_url",
                "spoken_reply",
                "provider_fallback",
                "fallback_from_quota",
                # Phase S enrichment
                "marketplace_suggestions",
                "fashion_scout_picks",
                "generated_examples",
                "widened_for",
                "applied_preferences",
                "qa_authorized",
            )
        },

        latency_ms=advice.get("latency_ms") or {},
    )

    # If audio was transcribed inside get_styling_advice, persist transcript to user message
    voice_transcript = advice.get("transcript")
    if not text and voice_transcript:
        try:
            from app.db.database import get_db
            db = get_db()
            await db.stylist_messages.update_one(
                {"id": user_msg_doc["id"]},
                {"$set": {"transcript": voice_transcript}},
            )
            await db.stylist_sessions.update_one(
                {"id": session["id"]},
                {"$set": {"snippet": str(voice_transcript)[:140]}},
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("Failed to update user message transcript: %s", exc)

    # Generate session title if it doesn't have a descriptive one and we have user text/transcript
    final_text = (text or advice.get("transcript") or "").strip()
    current_title = session.get("title")
    is_untitled = not current_title or current_title in ("Untitled chat", "שיחה ללא שם", "New conversation", "Style advice")
    is_corrupted = bool(
        current_title
        and any(
            bad in str(current_title).lower()
            for bad in ('"action"', '"text"', 'action":', 'text":', '{"', '"}', "אצ'ו", "מדריך אבזרי לבוש")
        )
    )
    if (is_untitled or is_corrupted) and final_text:
        from app.services.session_titles import _fallback_title

        title = None
        try:
            title = await asyncio.wait_for(
                generate_session_title(
                    final_text,
                    language=user_profile.get("preferred_language") or "en",
                    api_key=api_key_resolved,
                    user=user,
                ),
                timeout=8.0,
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("Title generation failed for %s: %s", session["id"], exc)
        if not title:
            title = _fallback_title(final_text)
        if title:
            await update_session(session["id"], user["id"], title=title)
            session["title"] = title

    from app.services.sync_service import broadcast_sync_event
    await broadcast_sync_event(user["id"], "stylist_updated", {"action": "message", "session_id": session["id"]})

    return {
        "session_id": session["id"],
        "session": _safe_session(
            await get_session(session["id"], user["id"]) or session
        ),
        "advice": advice,
    }


# ---------------------------------------------------------------------------
# GET /stylist/history
# ---------------------------------------------------------------------------
@router.get("/history")
async def stylist_history(
    session_id: str | None = None,
    limit: int = 200,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Return full message history for a specific session (defaults to the
    user's most recent active session)."""
    session: dict | None = None
    if session_id:
        session = await get_session(session_id, user["id"])
    if not session:
        session = await get_or_create_active_session(user["id"])
    msgs = await full_history(session["id"], limit=limit)
    return {
        "session_id": session["id"],
        "session": _safe_session(session),
        "messages": [{k: v for k, v in m.items() if k != "_id"} for m in msgs],
    }



# ─── Phase R: Outfit Composer ───────────────────────────────
@router.post("/compose-outfit")
async def compose_outfit_endpoint(
    text: str = Form(""),
    language: str = Form("en"),
    session_id: str | None = Form(None),
    images: list[UploadFile] = File(default_factory=list),
    budget_cents: int | None = Form(None),
    currency: str | None = Form(None),
    dress_code: str | None = Form(None),
    season: str | None = Form(None),
    must_include: str | None = Form(None),  # comma-separated
    avoid: str | None = Form(None),  # comma-separated
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Multi-image outfit composer.

    Accepts up to ~8 images + a brief and returns a structured
    ``OutfitCanvas`` containing selected slots, rejected duplicates,
    marketplace gap suggestions, and an optional pro referral.

    The result is persisted as an assistant ``StylistMessage`` so the
    canvas survives chat history and can be re-rendered later.
    """
    from app.services import outfit_composer
    from app.services.upload_manager import read_upload_bounded

    # Read all upload bytes up front (bounded to prevent memory exhaustion).
    image_bytes_list: list[bytes] = []
    total_batch_bytes = 0
    _MAX_TOTAL_BATCH_BYTES = 50 * 1024 * 1024
    for f in (images or [])[:10]:
        if not f or not f.filename:
            continue
        raw = await read_upload_bounded(f, 15 * 1024 * 1024)
        total_batch_bytes += len(raw)
        if total_batch_bytes > _MAX_TOTAL_BATCH_BYTES:
            raise HTTPException(status_code=413, detail="Total uploaded images exceed 50 MB limit.")
        if raw:
            image_bytes_list.append(raw)
    if not image_bytes_list and not (text or "").strip():
        raise HTTPException(
            status_code=400,
            detail="Send at least one image OR a text brief.",
        )

    constraints: dict[str, Any] = {}
    if budget_cents:
        constraints["budget_cents"] = int(budget_cents)
        constraints["currency"] = currency or "USD"
    if dress_code:
        constraints["dress_code"] = dress_code
    if season:
        constraints["season"] = season
    if must_include:
        constraints["must_include"] = [
            s.strip() for s in must_include.split(",") if s.strip()
        ]
    if avoid:
        constraints["avoid"] = [s.strip() for s in avoid.split(",") if s.strip()]

    # Phase S — render preferences once for the composer too.
    from app.services.user_preferences import render_user_preferences
    prefs_block, applied_prefs = render_user_preferences(user)

    # Resolve user's API key if custom key is configured
    from app.services.auth import resolve_user_custom_gemini_api_key
    api_key_resolved = resolve_user_custom_gemini_api_key(user)

    try:
        canvas = await outfit_composer.compose_outfit(
            user=user,
            brief=text or "",
            image_bytes_list=image_bytes_list,
            language=language,
            constraints=constraints,
            user_preferences_block=prefs_block,
            api_key=api_key_resolved,
        )
        # Echo applied preferences for transparency in the canvas UI.
        canvas["applied_preferences"] = applied_prefs
    except Exception as exc:  # noqa: BLE001
        # Never 500 the composer — return a clear empty canvas + reason.
        logger.exception("compose-outfit failed: %s", exc)
        return {
            "canvas": {
                "canvas_id": "",
                "schema_version": 1,
                "brief": text or "",
                "language": language,
                "summary": (
                    "Sorry — couldn't compose an outfit just now. Please try again."
                ),
                "slots": [],
                "candidates": [],
                "rejected": [],
                "marketplace_suggestions": [],
                "professional_suggestion": None,
                "model_used": None,
                "latency_ms": {},
            },
            "error": str(exc)[:200],
        }

    # Persist as an assistant message inside the user's stylist session.
    try:
        if session_id:
            session = await get_session(session_id, user_id=user["id"])
            if not session:
                session = await get_or_create_active_session(user["id"])
        else:
            session = await get_or_create_active_session(user["id"])
        await append_message(
            session_id=session["id"],
            role="user",
            input_modality="image+text" if image_bytes_list else "text",
            transcript=text or "(compose outfit)",
            image_refs=[],
            context={"compose": True, "image_count": len(image_bytes_list)},
        )
        await append_message(
            session_id=session["id"],
            role="assistant",
            input_modality="tool_result",
            transcript=canvas.get("summary"),
            image_refs=[],
            context={},
            assistant_payload={"outfit_canvas": canvas},
        )
        # Generate session title if it doesn't have one
        if session and not session.get("title") and (text or "").strip():
            try:
                title = await generate_session_title(
                    text.strip(),
                    language=language,
                    api_key=api_key_resolved,
                    user=user,
                )
                if title:
                    await update_session(session["id"], user["id"], title=title)
                    session["title"] = title
            except Exception as exc:  # noqa: BLE001
                logger.warning("Title generation failed for composer session %s: %s", session["id"], exc)

        canvas_session_id = session["id"]
    except Exception as exc:  # noqa: BLE001
        logger.warning("compose-outfit persistence skipped: %s", repr(exc)[:200])
        canvas_session_id = None

    return {"canvas": canvas, "session_id": canvas_session_id}


from pydantic import BaseModel
import uuid

class PlannerScoutPayload(BaseModel):
    lat: float | None = None
    lng: float | None = None
    dress_code: str | None = None
    tag: str | None = None
    include_calendar: bool = False

@router.post("/planner-scout")
async def planner_scout_endpoint(
    payload: PlannerScoutPayload,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    from app.db.database import get_db
    db = get_db()
    
    # 1. Billing check & deduction
    from app.services.billing_service import deduct_user_credits
    if not await deduct_user_credits(db, user, cost=1):
        from app.services.credit_manager import make_insufficient_credits_exception
        raise make_insufficient_credits_exception(user, cost=1)

    # 2. Weather fetching (soft-fail)
    from app.services.weather_service import weather_service
    weather_summary = "Weather information unavailable."
    weather_ctx = None
    lat = payload.lat
    lng = payload.lng
    if lat is None or lng is None:
        home = user.get("home_location") or {}
        lat = home.get("lat")
        lng = home.get("lng")
    
    if lat is not None and lng is not None and weather_service is not None:
        try:
            weather_ctx = await weather_service.fetch(
                float(lat),
                float(lng),
                lang=(user.get("preferred_language") or "en"),
            )
            if weather_ctx:
                parts = [
                    f"{weather_ctx.get('temp_c')}°C",
                    weather_ctx.get("description") or weather_ctx.get("condition") or "",
                    weather_ctx.get("city") or "",
                ]
                weather_summary = " · ".join(p for p in parts if p)
        except Exception as exc:
            logger.warning("Planner weather fetch failed: %s", exc)

    # 3. Calendar events (soft-fail)
    calendar_events = []
    if payload.include_calendar:
        try:
            from app.services.calendar_service import calendar_service
            calendar_events = await calendar_service.get_events_for_user(user, hours_ahead=24)
        except Exception as exc:
            logger.warning("Planner calendar fetch failed: %s", exc)

    # 4. Retrieve closet items
    cursor = db.closet_items.find({
        "user_id": user["id"],
        "group_role": {"$ne": "member"},  # only host garments
    })
    garments = []
    async for doc in cursor:
        garments.append(doc)

    def norm_category(cat, item_text=""):
        s = str(cat or "").strip().lower().replace(" ", "_")
        txt = f"{s} {str(item_text or '').lower()}"
        if any(k in txt for k in ("sari", "saree", "dress", "gown", "jumpsuit", "kaftan", "abaya", "galabiya", "thobe", "full_body", "one_piece", "romper")):
            return "full_body"
        if any(k in txt for k in ("outerwear", "jacket", "coat", "blazer", "cardigan", "parka", "trench", "overcoat", "puffer", "vest", "achkan")):
            return "outerwear"
        if any(k in txt for k in ("watch", "hat", "cap", "belt", "glasses", "sunglasses", "scarf", "earring", "glove", "bag", "accessory", "accessories")):
            return "accessories"
        if any(k in txt for k in ("top", "shirt", "t-shirt", "t_shirt", "polo", "sweater", "blouse", "hoodie", "tank", "tee", "crop", "poncho", "knit")):
            return "top"
        if any(k in txt for k in ("bottom", "pants", "shorts", "jeans", "skirt", "trousers", "joggers", "slacks")):
            return "bottom"
        if any(k in txt for k in ("footwear", "shoes", "sneakers", "boots", "sandals", "shoe", "heels", "loafers")):
            return "footwear"
        return s

    # Hydrate group members if they are part of a set
    group_ids = [r["group_id"] for r in garments if r.get("group_id")]
    if group_ids:
        members_cursor = db.closet_items.find({
            "group_id": {"$in": group_ids},
            "group_role": "member",
            "is_duplicate": {"$ne": True},
        })
        members = [doc async for doc in members_cursor]
        
        from collections import defaultdict
        members_by_group = defaultdict(list)
        for m in members:
            members_by_group[m["group_id"]].append(m)
            
        final_garments = []
        for g in garments:
            final_garments.append(g)
            g_id = g.get("group_id")
            if g_id and g_id in members_by_group:
                g_members = members_by_group[g_id]
                all_cats = {norm_category(g.get("category"), g.get("title")), *(norm_category(m.get("category"), m.get("title")) for m in g_members)}
                if len(all_cats) > 1:
                    final_garments.extend(g_members)
        garments = final_garments

    filtered = []
    for g in garments:
        if payload.dress_code and payload.dress_code != "all":
            if g.get("dress_code") != payload.dress_code:
                continue
        if payload.tag:
            g_tags = g.get("tags") or []
            if payload.tag not in g_tags:
                continue
        filtered.append(g)

    if not filtered:
        raise HTTPException(status_code=400, detail="No matching garments found in your closet for these filters.")

    def get_cat(item):
        return norm_category(item.get("category"), item.get("title") or item.get("name"))

    outerwears = [g for g in filtered if get_cat(g) == "outerwear"]
    full_bodies = [g for g in filtered if get_cat(g) == "full_body"]
    tops = [g for g in filtered if get_cat(g) == "top"]
    bottoms = [g for g in filtered if get_cat(g) == "bottom"]
    shoes = [g for g in filtered if get_cat(g) == "footwear"]
    accessories = [g for g in filtered if get_cat(g) == "accessories"]

    if not shoes:
        shoes = [g for g in garments if get_cat(g) == "footwear"]
    if not tops:
        tops = [g for g in garments if get_cat(g) == "top"]
    if not bottoms:
        bottoms = [g for g in garments if get_cat(g) == "bottom"]
    if not full_bodies:
        full_bodies = [g for g in garments if get_cat(g) == "full_body"]
    if not outerwears:
        outerwears = [g for g in garments if get_cat(g) == "outerwear"]
    if not accessories:
        accessories = [g for g in garments if get_cat(g) == "accessories"]

    has_full_body = len(full_bodies) > 0
    has_separates = len(tops) > 0 and len(bottoms) > 0

    if not shoes or (not has_full_body and not has_separates):
        raise HTTPException(status_code=400, detail="Ensure your closet has either a Full-Body item (dress/sari) or a Top + Bottom combination, plus shoes.")

    def slim(lst):
        return [
            {
                "id": g["id"],
                "title": g.get("title") or g.get("name") or "Garment",
                "category": g.get("category"),
                "sub_category": g.get("sub_category"),
                "material": g.get("material"),
                "fabric_materials": g.get("fabric_materials"),
                "color": g.get("color"),
                "colors": g.get("colors"),
                "pattern": g.get("pattern"),
                "brand": g.get("brand"),
                "dress_code": g.get("dress_code"),
            }
            for g in lst
        ]

    # Resolve user's API key and model if a custom key was configured
    from app.services.auth import resolve_user_custom_gemini_api_key, resolve_user_gemini_model
    from app.services.stylist_brain import stylist_brain_service
    api_key_resolved = resolve_user_custom_gemini_api_key(user)
    user_model = resolve_user_gemini_model(user) if api_key_resolved else None

    prompt = (
        f"You are the AI Stylist for DressApp.\n"
        f"Compose a perfectly coordinated look for the user.\n"
        f"RULES FOR OUTFIT COORDINATION:\n"
        f"1. Choose EITHER a Full-Body outfit piece (dress/sari/jumpsuit) OR a Top + Bottom combination.\n"
        f"   - When choosing a Full-Body item, set 'full_body_id' and leave 'bottom_id' and 'top_id' as null. NEVER layer a full-body dress with a separate skirt/pants.\n"
        f"   - When choosing Top + Bottom separates, set 'top_id' and 'bottom_id' and leave 'full_body_id' as null.\n"
        f"2. Always pick one pair of Footwear (shoes_id).\n"
        f"3. Optionally pick an Outerwear piece (outerwear_id) if suitable for weather or style (to overlay over top/dress).\n"
        f"4. Optionally pick an Accessory (accessory_id) such as a watch, hat, bag, or belt.\n"
        f"5. Base-Layer Comfort Note: If the chosen outfit does NOT include a next-to-skin base layer (such as a T-shirt, shirt, polo, or undershirt) — especially when a wool sweater or heavy knit is selected as the top — explicitly note in 'why' that the outfit does not contain a base layer and that wearing a wool sweater directly against the body might cause discomfort.\n\n"
        f"Current Weather: {weather_summary}\n"
        f"Today's Calendar Events: {calendar_events}\n"
        f"Constraints:\n"
        f"- Target Style/Dress Code: {payload.dress_code or 'any'}\n"
        f"- Target Tag: {payload.tag or 'any'}\n"
        f"- Honor the weather, calendar events, cultural conventions, and modest/religious appropriateness where applicable.\n\n"
        f"Full-Body Candidates:\n{slim(full_bodies)[:25]}\n\n"
        f"Top Candidates:\n{slim(tops)[:25]}\n\n"
        f"Bottom Candidates:\n{slim(bottoms)[:25]}\n\n"
        f"Footwear Candidates:\n{slim(shoes)[:25]}\n\n"
        f"Outerwear Candidates:\n{slim(outerwears)[:15]}\n\n"
        f"Accessory Candidates:\n{slim(accessories)[:15]}\n\n"
        f"Output MUST be in JSON matching this schema:\n"
        f"{{\n"
        f"  \"full_body_id\": string or null,\n"
        f"  \"top_id\": string or null,\n"
        f"  \"bottom_id\": string or null,\n"
        f"  \"shoes_id\": string,\n"
        f"  \"outerwear_id\": string or null,\n"
        f"  \"accessory_id\": string or null,\n"
        f"  \"why\": string // styling advice and rationale in 1-2 sentences\n"
        f"}}"
    )

    from app.services.llm_gateway import call_main_llm
    from app.services.gemini_stylist import _parse_json
    planner_schema = {
        "type": "object",
        "properties": {
            "full_body_id": {"type": "string", "nullable": True},
            "top_id": {"type": "string", "nullable": True},
            "bottom_id": {"type": "string", "nullable": True},
            "shoes_id": {"type": "string"},
            "outerwear_id": {"type": "string", "nullable": True},
            "accessory_id": {"type": "string", "nullable": True},
            "why": {"type": "string"},
        },
        "required": ["shoes_id", "why"],
    }
    raw_planner = await call_main_llm(
        user_text=prompt,
        system_prompt="You are the AI Stylist for DressApp. Return ONLY a JSON object matching the requested schema.",
        json_schema=planner_schema,
        response_mime_type="application/json",
        api_key=api_key_resolved,
        model=user_model,
        user=user,
    )
    res_json = _parse_json(raw_planner) if isinstance(raw_planner, str) else (raw_planner or {})
    if not isinstance(res_json, dict):
        res_json = {}
    if not res_json.get("shoes_id") and shoes:
        res_json["shoes_id"] = shoes[0]["id"]
    if not res_json.get("full_body_id") and not res_json.get("top_id"):
        if has_separates:
            res_json["top_id"] = tops[0]["id"]
            res_json["bottom_id"] = bottoms[0]["id"]
        elif has_full_body:
            res_json["full_body_id"] = full_bodies[0]["id"]

    # Deterministic base-layer & wool-comfort rationale check
    by_id = {g["id"]: g for g in garments if g.get("id")}
    selected_top = by_id.get(res_json.get("top_id"))
    selected_outer = by_id.get(res_json.get("outerwear_id"))
    selected_full = by_id.get(res_json.get("full_body_id"))
    why_text = str(res_json.get("why") or "").strip()
    if not selected_full and (selected_top or selected_outer):
        from app.services.thermal_comfort import is_true_base_top
        from app.services.outfit_aesthetics import is_wool_sweater_garment

        has_base = bool(selected_top and is_true_base_top(selected_top))
        if not has_base:
            why_lower = why_text.lower()
            already_noted = any(
                k in why_lower
                for k in ("base layer", "undershirt", "next to skin", "against the body", "שכבת בסיס", "طبقة أساسية")
            )
            if not already_noted:
                is_wool_sweater = bool(
                    (selected_top and is_wool_sweater_garment(selected_top))
                    or (selected_outer and is_wool_sweater_garment(selected_outer))
                )
                if is_wool_sweater:
                    note = (
                        "Note: This outfit does not include a base layer — wearing a wool sweater "
                        "directly against the body might cause discomfort; consider wearing a light "
                        "T-shirt or undershirt underneath."
                    )
                else:
                    note = (
                        "Note: This outfit does not include a base layer — consider adding a light "
                        "T-shirt, shirt, or undershirt underneath."
                    )
                why_text = f"{why_text} {note}".strip() if why_text else note
                res_json["why"] = why_text

    updated_user = await db.users.find_one({"id": user["id"]})
    current_credits = (updated_user.get("ai_configuration") or {}).get("current_credits", 0)

    return {
        "full_body_id": res_json.get("full_body_id"),
        "top_id": res_json.get("top_id"),
        "bottom_id": res_json.get("bottom_id"),
        "shoes_id": res_json.get("shoes_id"),
        "outerwear_id": res_json.get("outerwear_id"),
        "accessory_id": res_json.get("accessory_id"),
        "why": res_json.get("why"),
        "weather": weather_ctx,
        "weather_summary": weather_summary,
        "events": calendar_events,
        "credits_left": current_credits,
    }


class StylistSpeakRequest(BaseModel):
    text: str
    voice_id: str | None = None
    language: str | None = None


@router.post("/speak")
async def stylist_speak(
    payload: StylistSpeakRequest,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Synthesize speech bytes for stylist reply using Gemini TTS (gemini-3.8-flash-tts)."""
    import base64
    from app.services.tts_service import tts_service
    try:
        audio = await tts_service.speak_to_bytes(payload.text, voice=payload.voice_id)
        b64 = base64.b64encode(audio).decode("ascii")
        return {"audio_base64": b64, "mime_type": "audio/wav"}
    except Exception as exc:
        logger.warning("Stylist /speak failed: %s", exc)
        raise HTTPException(status_code=500, detail=str(exc))

