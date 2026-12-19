"""Deep backend Suitcase Packing module behind injectable SuitcasePorts (ADR-0014)."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import json
import logging
import re
from typing import Any, Callable
import uuid

from app.services.i18n import LANG_NAMES
from app.services.suitcase_curator import (
    curate_and_repair_suitcase_outfits,
    expand_suitcase_outfits_for_trip_days,
    normalize_suitcase_item_role,
    rebuild_suitcase_packing_list,
    sanitize_weather_context,
    select_suitcase_closet_pool,
)
from app.services.suitcase_safety import (
    GEMINI_SUITCASE_SYSTEM_PROMPT,
    KNOWN_DESTINATIONS_GEO,
    MODESTY_KEYWORDS,
    SAFETY_KEYWORDS,
    extract_safety_fallback_line,
    find_closet_match,
    get_default_missing_desc_for_role,
    get_safety_knowledge,
    get_suitcase_language_directive,
    has_foreign_script,
    parse_suitcase_json,
    separate_modesty_and_safety,
    strip_base64_images,
)

logger = logging.getLogger(__name__)

_UNSET: Any = object()


class SuitcaseNotFoundError(Exception):
    """Raised when an active suitcase or replacement closet item is missing."""


class InsufficientCreditsError(Exception):
    """Raised when the user lacks credits to curate the packed suitcase."""


def _mixed_ids(ids: list[str]) -> list[Any]:
    out: list[Any] = []
    for raw in ids:
        s = str(raw)
        out.append(s)
        if s.isdigit():
            out.append(int(s))
    return out


def _strip_mongo_id(doc: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in doc.items() if k != "_id"}


def _matches_suitcase_entry(entry: dict[str, Any] | None, old_id: str | None, old_title: str | None) -> bool:
    if not isinstance(entry, dict):
        return False
    entry_id = entry.get("closet_item_id") or entry.get("id")
    if old_id and entry_id is not None and str(entry_id) == str(old_id):
        return True
    if old_title:
        norm_old = old_title.strip().lower()
        norm_entry = str(entry.get("title") or entry.get("name") or entry.get("description") or "").strip().lower()
        if norm_old and norm_entry == norm_old:
            entry_cid = str(entry.get("closet_item_id")) if entry.get("closet_item_id") else ""
            if not entry_cid or not old_id or entry_cid == str(old_id):
                return True
    return False


def _build_checklist_swap_entry(closet_doc: dict[str, Any], *, checked: bool) -> dict[str, Any]:
    return {
        "id": str(closet_doc["id"]),
        "title": closet_doc.get("title") or closet_doc.get("name") or "Closet item",
        "category": closet_doc.get("category") or "other",
        "checked": bool(checked),
        "is_missing": False,
        "recommendation_source": None,
        "recommendation_url": None,
        "thumbnail_data_url": closet_doc.get("thumbnail_data_url"),
        "reconstructed_image_url": closet_doc.get("reconstructed_image_url"),
        "clean_image_url": closet_doc.get("clean_image_url"),
        "segmented_image_url": closet_doc.get("segmented_image_url"),
        "original_image_url": closet_doc.get("original_image_url"),
    }


def _build_outfit_swap_piece(closet_doc: dict[str, Any], *, fallback_role: str = "item") -> dict[str, Any]:
    cid = str(closet_doc["id"])
    title = closet_doc.get("title") or closet_doc.get("name") or "Garment"
    img = (
        closet_doc.get("reconstructed_image_url")
        or closet_doc.get("clean_image_url")
        or closet_doc.get("image_url")
        or closet_doc.get("thumbnail_data_url")
    )
    return {
        "closet_item_id": cid,
        "id": cid,
        "role": fallback_role or closet_doc.get("category") or "item",
        "name": title,
        "title": title,
        "description": title,
        "category": closet_doc.get("category") or fallback_role or "item",
        "status": "closet",
        "is_missing": False,
        "image_url": img,
        "clean_image_url": closet_doc.get("clean_image_url") or img,
        "reconstructed_image_url": closet_doc.get("reconstructed_image_url"),
        "thumbnail_data_url": closet_doc.get("thumbnail_data_url"),
    }


def _apply_suitcase_swap_state(
    active_s: dict[str, Any],
    new_doc: dict[str, Any],
    *,
    old_item_id: str | None = None,
    old_item_title: str | None = None,
    scope: str = "suitcase",
    outfit_index: int | None = None,
    piece_index: int | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], bool, str | None]:
    """Pure swap transition for checklist & outfits. Clears stale aesthetic_evaluation on modified outfits."""
    new_id_str = str(new_doc["id"])
    old_id_str = str(old_item_id) if old_item_id else None
    old_title = old_item_title

    packing_list = [dict(p) for p in (active_s.get("packing_list") or []) if isinstance(p, dict)]
    outfits = [dict(o) for o in (active_s.get("outfits") or []) if isinstance(o, dict)]
    removed_old = True

    is_outfit_scope = (
        scope == "outfit"
        and outfit_index is not None
        and piece_index is not None
        and 0 <= outfit_index < len(outfits)
    )

    if is_outfit_scope:
        target_outfit = dict(outfits[outfit_index])  # type: ignore[index]
        target_pieces = [dict(p) for p in (target_outfit.get("items") or [])]
        if 0 <= piece_index < len(target_pieces):  # type: ignore[operator]
            old_piece = target_pieces[piece_index]  # type: ignore[index]
            if not old_id_str:
                old_id_str = str(old_piece.get("closet_item_id") or old_piece.get("id") or "") or None
            if not old_title:
                old_title = old_piece.get("title") or old_piece.get("name") or old_piece.get("description")
            target_pieces[piece_index] = _build_outfit_swap_piece(  # type: ignore[index]
                new_doc,
                fallback_role=str(old_piece.get("role") or old_piece.get("category") or "item"),
            )
            target_outfit["items"] = target_pieces
            target_outfit.pop("aesthetic_evaluation", None)
            outfits[outfit_index] = target_outfit  # type: ignore[index]

        still_used = any(
            _matches_suitcase_entry(p, old_id_str, old_title)
            for o in outfits
            for p in (o.get("items") or o.get("garments") or [])
        )
        removed_old = not still_used

        next_packing_list: list[dict[str, Any]] = []
        replaced = False
        has_new = False
        if not still_used:
            for p in packing_list:
                p_id = str(p.get("id") or p.get("closet_item_id") or "")
                if _matches_suitcase_entry(p, old_id_str, old_title):
                    if not replaced and not has_new:
                        next_packing_list.append(_build_checklist_swap_entry(new_doc, checked=bool(p.get("checked", True))))
                        replaced = True
                        has_new = True
                    continue
                if p_id == new_id_str:
                    if has_new:
                        continue
                    has_new = True
                next_packing_list.append(p)
            if not replaced and not has_new:
                next_packing_list.append(_build_checklist_swap_entry(new_doc, checked=True))
        else:
            for p in packing_list:
                if str(p.get("id") or p.get("closet_item_id") or "") == new_id_str:
                    has_new = True
                next_packing_list.append(p)
            if not has_new:
                next_packing_list.append(_build_checklist_swap_entry(new_doc, checked=True))
        packing_list = next_packing_list
    else:
        was_checked = False
        for p in packing_list:
            if _matches_suitcase_entry(p, old_id_str, old_title):
                was_checked = bool(p.get("checked", False))
                break

        next_packing_list = []
        replaced = False
        has_new = False
        for p in packing_list:
            p_id = str(p.get("id") or p.get("closet_item_id") or "")
            if _matches_suitcase_entry(p, old_id_str, old_title):
                if not replaced and not has_new:
                    next_packing_list.append(_build_checklist_swap_entry(new_doc, checked=was_checked))
                    replaced = True
                    has_new = True
                continue
            if p_id == new_id_str:
                if has_new:
                    continue
                has_new = True
                next_packing_list.append({**p, "checked": True} if was_checked else p)
                continue
            next_packing_list.append(p)
        if not replaced and not has_new:
            next_packing_list.append(_build_checklist_swap_entry(new_doc, checked=was_checked))
        packing_list = next_packing_list

        updated_outfits: list[dict[str, Any]] = []
        for o in outfits:
            o_copy = dict(o)
            modified = False
            if isinstance(o.get("items"), list):
                next_items = []
                for p in o["items"]:
                    if _matches_suitcase_entry(p, old_id_str, old_title):
                        modified = True
                        next_items.append(
                            _build_outfit_swap_piece(new_doc, fallback_role=str(p.get("role") or p.get("category") or "item"))
                        )
                    else:
                        next_items.append(p)
                o_copy["items"] = next_items
            if isinstance(o.get("garments"), list):
                next_garments = []
                for p in o["garments"]:
                    if _matches_suitcase_entry(p, old_id_str, old_title):
                        modified = True
                        next_garments.append(
                            _build_outfit_swap_piece(new_doc, fallback_role=str(p.get("role") or p.get("category") or "item"))
                        )
                    else:
                        next_garments.append(p)
                o_copy["garments"] = next_garments
            if modified:
                o_copy.pop("aesthetic_evaluation", None)
            updated_outfits.append(o_copy)
        outfits = updated_outfits

    return packing_list, outfits, removed_old, old_id_str


class MongoSuitcaseRepo:
    """Production MongoDB adapter for Suitcase Packing persistence."""

    def __init__(self, db: Any):
        self.db = db

    async def get_active_suitcase(self, user_id: str) -> dict[str, Any] | None:
        return await self.db.suitcases.find_one({"user_id": user_id, "status": {"$ne": "completed"}})

    async def replace_active_suitcase(self, user_id: str, doc: dict[str, Any]) -> dict[str, Any]:
        cleaned = strip_base64_images(doc)
        await self.db.suitcases.delete_many({"user_id": user_id, "status": {"$ne": "completed"}})
        await self.db.suitcases.insert_one(cleaned)
        return _strip_mongo_id(cleaned)

    async def save_active_suitcase(self, user_id: str, doc: dict[str, Any]) -> dict[str, Any]:
        cleaned = strip_base64_images(doc)
        if not cleaned.get("id"):
            cleaned["id"] = str(uuid.uuid4())
            cleaned["created_at"] = cleaned["updated_at"]
            await self.db.suitcases.insert_one(cleaned)
        else:
            await self.db.suitcases.update_one(
                {"id": cleaned["id"], "user_id": user_id},
                {"$set": cleaned},
                upsert=True,
            )
        return _strip_mongo_id(cleaned)

    async def update_suitcase_fields(self, suitcase_id: str, user_id: str, fields: dict[str, Any]) -> None:
        await self.db.suitcases.update_one(
            {"id": suitcase_id, "user_id": user_id},
            {"$set": fields},
        )

    async def archive_and_complete_suitcase(
        self, user_id: str, suitcase_id: str, archive_doc: dict[str, Any], now_iso: str
    ) -> None:
        await self.db.suitcase_archives.insert_one(archive_doc)
        await self.db.suitcases.update_one(
            {"id": suitcase_id, "user_id": user_id},
            {"$set": {"status": "completed", "updated_at": now_iso}},
        )
        await self.db.closet_items.update_many(
            {"user_id": user_id, "in_suitcase": True},
            {"$set": {"in_suitcase": False, "updated_at": now_iso}},
        )

    async def list_closet_items(self, user_id: str) -> list[dict[str, Any]]:
        cursor = self.db.closet_items.find(
            {"user_id": user_id, "group_role": {"$ne": "member"}},
            {"_id": 0},
        )
        return [doc async for doc in cursor]

    async def find_closet_item(self, user_id: str, item_id: str) -> dict[str, Any] | None:
        return await self.db.closet_items.find_one(
            {"id": {"$in": _mixed_ids([item_id])}, "user_id": user_id},
            {"_id": 0},
        )

    async def insert_closet_item(self, doc: dict[str, Any]) -> dict[str, Any]:
        await self.db.closet_items.insert_one(doc)
        return _strip_mongo_id(doc)

    async def set_closet_items_in_suitcase(
        self, user_id: str, item_ids: list[str], *, in_suitcase: bool, now_iso: str
    ) -> None:
        if not item_ids:
            return
        await self.db.closet_items.update_many(
            {"id": {"$in": _mixed_ids(item_ids)}, "user_id": user_id},
            {"$set": {"in_suitcase": in_suitcase, "updated_at": now_iso}},
        )

    async def list_archives(self, user_id: str) -> list[dict[str, Any]]:
        cursor = self.db.suitcase_archives.find({"user_id": user_id}).sort([("created_at", -1)])
        return [_strip_mongo_id(doc) async for doc in cursor]

    async def delete_archives(self, user_id: str, archive_ids: list[str]) -> int:
        result = await self.db.suitcase_archives.delete_many(
            {"id": {"$in": archive_ids}, "user_id": user_id}
        )
        return int(getattr(result, "deleted_count", 0))


async def default_geocode_destination(destinations: str) -> tuple[float | None, float | None]:
    """Resolve destination coordinates via known city table or Open-Meteo Geocoding API."""
    if not destinations:
        return None, None
    dest_low = destinations.lower().strip()
    for key, coords in KNOWN_DESTINATIONS_GEO.items():
        if key in dest_low:
            return coords

    first_part = re.split(r"[,;/\-]", destinations)[0].strip(" .")
    if first_part:
        try:
            import httpx

            async with httpx.AsyncClient(timeout=2.5) as cli:
                resp = await cli.get(
                    "https://geocoding-api.open-meteo.com/v1/search",
                    params={"name": first_part, "count": 1, "format": "json"},
                )
                if resp.status_code == 200:
                    results = (resp.json() or {}).get("results") or []
                    if results:
                        return float(results[0]["latitude"]), float(results[0]["longitude"])
        except Exception as exc:
            logger.debug("Open-Meteo geocoding lookup skipped: %s", exc)
    return None, None


async def _default_llm_call(
    *,
    user_text: str,
    system: str | None = None,
    response_mime_type: str | None = None,
    response_schema: dict[str, Any] | None = None,
    max_tokens: int | None = None,
    temperature: float | None = None,
    api_key: str | None = None,
    model: str = "gemini-3.5-flash-lite",
    user: dict[str, Any] | None = None,
    skip_translation: bool = False,
    timeout: float | None = None,
) -> str:
    from app.services.llm_gateway import call_main_llm

    return await call_main_llm(
        user_text=user_text,
        system_prompt=system,
        json_schema=response_schema,
        response_mime_type=response_mime_type,
        max_tokens=max_tokens or 4096,
        temperature=temperature or 0.1,
        model=model,
        fallback_model=model,
        api_key=api_key,
        user=user,
        skip_translation=skip_translation,
        timeout=timeout,
    )


async def _default_charge_credits(db: Any, user: dict[str, Any], cost: int) -> bool:
    from app.services.credit_manager import charge_credits

    return bool(
        await charge_credits(
            db,
            user,
            cost=cost,
            operation="suitcase_pack",
            raise_on_insufficient=False,
        )
    )


def _default_retrieve_axioms(**kwargs: Any) -> tuple[list[dict[str, Any]], str]:
    from app.services.fashion_rules_rag import format_rules_for_prompt, retrieve_fashion_axioms

    axioms = retrieve_fashion_axioms(**kwargs)
    max_chars = 280 if kwargs.get("top_k", 6) >= 6 else 260
    return axioms, format_rules_for_prompt(axioms, max_chars_per_rule=max_chars)


def _default_filter_closet(closet_items: list[dict[str, Any]], user: dict[str, Any]) -> list[dict[str, Any]]:
    from app.services.fashion_rules_rag import filter_gender_closet_items, filter_modesty_closet_items

    user_gender = user.get("sex") or user.get("gender")
    filtered = filter_modesty_closet_items(closet_items, user.get("modesty_level"))
    return filter_gender_closet_items(filtered, user_gender)


def _default_render_prefs(user: dict[str, Any]) -> str:
    from app.services.user_preferences import render_user_preferences

    prefs_block, _ = render_user_preferences(user)
    return prefs_block or ""


def _default_resolve_user_llm(user: dict[str, Any]) -> tuple[str | None, str]:
    from app.services.auth import resolve_user_gemini_api_key, resolve_user_gemini_model

    return resolve_user_gemini_api_key(user), resolve_user_gemini_model(user)


@dataclass
class SuitcasePorts:
    """Explicit dependency seam for SuitcaseService (mirrors ADR-0012 CompletionPorts)."""

    repo: Any = None
    db: Any = None
    llm_call: Callable[..., Any] | None = None
    geocoder: Callable[..., Any] | None = None
    weather: Any = None
    calendar: Any = None
    marketplace_gaps: Callable[..., Any] | None = None
    push_notifier: Callable[..., Any] | None = None
    credit_charger: Callable[..., Any] | None = None
    safety_knowledge_loader: Callable[..., str] | None = None
    closet_pool_selector: Callable[..., Any] | None = None
    fashion_axioms_retriever: Callable[..., Any] | None = None
    closet_filter: Callable[..., list[dict[str, Any]]] | None = None
    user_prefs_renderer: Callable[[dict[str, Any]], str] | None = None
    user_llm_resolver: Callable[[dict[str, Any]], tuple[str | None, str]] | None = None
    repair_outfits_fn: Callable[..., Any] | None = None
    expand_outfits_fn: Callable[..., Any] | None = None
    rebuild_packing_list_fn: Callable[..., Any] | None = None
    sanitize_weather_fn: Callable[[Any], Any] | None = None
    now_fn: Callable[[], datetime] | None = None


def build_default_suitcase_ports(
    *,
    repo: Any = _UNSET,
    db: Any = _UNSET,
    llm_call: Any = _UNSET,
    geocoder: Any = _UNSET,
    weather: Any = _UNSET,
    calendar: Any = _UNSET,
    marketplace_gaps: Any = _UNSET,
    push_notifier: Any = _UNSET,
    credit_charger: Any = _UNSET,
    safety_knowledge_loader: Any = _UNSET,
    closet_pool_selector: Any = _UNSET,
    fashion_axioms_retriever: Any = _UNSET,
    closet_filter: Any = _UNSET,
    user_prefs_renderer: Any = _UNSET,
    user_llm_resolver: Any = _UNSET,
    repair_outfits_fn: Any = _UNSET,
    expand_outfits_fn: Any = _UNSET,
    rebuild_packing_list_fn: Any = _UNSET,
    sanitize_weather_fn: Any = _UNSET,
    now_fn: Any = _UNSET,
) -> SuitcasePorts:
    from app.db.database import get_db
    from app.services.calendar_service import calendar_service
    from app.services.marketplace_search import suggest_for_gaps
    from app.services.push_service import send_push_notification
    from app.services.weather_service import weather_service

    resolved_db = get_db() if db is _UNSET else db
    resolved_repo = MongoSuitcaseRepo(resolved_db) if repo is _UNSET else repo
    return SuitcasePorts(
        repo=resolved_repo,
        db=resolved_db,
        llm_call=_default_llm_call if llm_call is _UNSET else llm_call,
        geocoder=default_geocode_destination if geocoder is _UNSET else geocoder,
        weather=weather_service if weather is _UNSET else weather,
        calendar=calendar_service if calendar is _UNSET else calendar,
        marketplace_gaps=suggest_for_gaps if marketplace_gaps is _UNSET else marketplace_gaps,
        push_notifier=send_push_notification if push_notifier is _UNSET else push_notifier,
        credit_charger=_default_charge_credits if credit_charger is _UNSET else credit_charger,
        safety_knowledge_loader=get_safety_knowledge if safety_knowledge_loader is _UNSET else safety_knowledge_loader,
        closet_pool_selector=select_suitcase_closet_pool if closet_pool_selector is _UNSET else closet_pool_selector,
        fashion_axioms_retriever=_default_retrieve_axioms if fashion_axioms_retriever is _UNSET else fashion_axioms_retriever,
        closet_filter=_default_filter_closet if closet_filter is _UNSET else closet_filter,
        user_prefs_renderer=_default_render_prefs if user_prefs_renderer is _UNSET else user_prefs_renderer,
        user_llm_resolver=_default_resolve_user_llm if user_llm_resolver is _UNSET else user_llm_resolver,
        repair_outfits_fn=curate_and_repair_suitcase_outfits if repair_outfits_fn is _UNSET else repair_outfits_fn,
        expand_outfits_fn=expand_suitcase_outfits_for_trip_days if expand_outfits_fn is _UNSET else expand_outfits_fn,
        rebuild_packing_list_fn=rebuild_suitcase_packing_list if rebuild_packing_list_fn is _UNSET else rebuild_packing_list_fn,
        sanitize_weather_fn=sanitize_weather_context if sanitize_weather_fn is _UNSET else sanitize_weather_fn,
        now_fn=(lambda: datetime.now(timezone.utc)) if now_fn is _UNSET else now_fn,
    )


class SuitcaseService:
    """Deep module owning Suitcase Packing orchestration, safety separation, swaps, and persistence."""

    def __init__(self, ports: SuitcasePorts | None = None):
        self.ports = ports if ports is not None else build_default_suitcase_ports()

    def _now_iso(self) -> str:
        now = self.ports.now_fn() if self.ports.now_fn else datetime.now(timezone.utc)
        return now.isoformat()

    def _now_dt(self) -> datetime:
        return self.ports.now_fn() if self.ports.now_fn else datetime.now(timezone.utc)

    async def chat(
        self,
        *,
        user: dict[str, Any],
        destinations: str | None = None,
        purpose: str | None = None,
        preferred_style: str | None = None,
        departure_time: str | None = None,
        return_time: str | None = None,
        notes: str | None = None,
        message: str | None = None,
        query: str | None = None,
        language: str | None = None,
    ) -> dict[str, Any]:
        user_msg = (message or query or "").strip()
        events: list[Any] = []
        if departure_time and return_time and self.ports.calendar:
            try:
                dep_dt = datetime.fromisoformat(departure_time.replace("Z", "+00:00"))
                ret_dt = datetime.fromisoformat(return_time.replace("Z", "+00:00"))
                duration_hours = int((ret_dt - dep_dt).total_seconds() / 3600)
                events = await self.ports.calendar.get_events_for_user(
                    user,
                    hours_ahead=max(24, duration_hours),
                    time_min=dep_dt,
                    time_max=ret_dt,
                )
            except Exception as exc:
                logger.warning("Failed to retrieve calendar events in chat: %s", exc)

        target_lang = (language or user.get("preferred_language") or "en").lower().split("-")[0]
        lang_name = LANG_NAMES.get(target_lang, "English")
        chat_corpus = f"{destinations or ''} {purpose or ''} {preferred_style or ''} {notes or ''} {user_msg}"
        chat_axioms_text = ""
        if self.ports.fashion_axioms_retriever:
            _, chat_axioms_text = self.ports.fashion_axioms_retriever(
                user_profile=user,
                user_text=chat_corpus,
                top_k=5,
            )
        safety_loader = self.ports.safety_knowledge_loader or get_safety_knowledge
        safety_chat_snippet = safety_loader(query_text=chat_corpus, max_chars=1400)
        rag_parts = [p for p in (chat_axioms_text, safety_chat_snippet) if p]
        rag_section = (
            "\nDestination Dress Code & Cultural Axioms (RAG):\n" + "\n\n".join(rag_parts) + "\n\n"
            if rag_parts
            else ""
        )

        prompt = (
            "You are DressApp's Suitcase Chat Assistant. The user is planning a trip and gathering details.\n"
            f"Language Instruction: The user's interface language is '{target_lang}' ({lang_name}). Your 'reply' message MUST be written in natural, idiomatic {lang_name} ('{target_lang}').\n"
            "Your task is to analyze the user's message, extract updates to the travel fields, and output a friendly response.\n"
            "You also have visibility into the user's scheduled calendar events/activities during their trip. Use this information to reply intelligently if the user asks about outfits, planning, activities, or the calendar.\n\n"
            f"{rag_section}"
            "Current fields:\n"
            f"Destinations: {destinations or 'None'}\n"
            f"Purpose: {purpose or 'None'}\n"
            f"Preferred Style: {preferred_style or 'None'}\n"
            f"Departure: {departure_time or 'None'}\n"
            f"Return: {return_time or 'None'}\n"
            f"Notes: {notes or 'None'}\n"
            f"Scheduled Calendar Events: {json.dumps(events) if events else 'None'}\n\n"
            "User message:\n"
            f"'{user_msg}'\n\n"
            "Respond ONLY with a JSON object in this format (no markdown formatting, no prose outside JSON):\n"
            "{\n"
            '  "destinations": string | null,\n'
            '  "purpose": string | null,\n'
            '  "preferred_style": string | null,\n'
            '  "departure_time": string | null,\n'
            '  "return_time": string | null,\n'
            '  "notes": string | null,\n'
            '  "should_regenerate": boolean,\n'
            '  "reply": string\n'
            "}"
        )

        user_api_key, user_model = (
            self.ports.user_llm_resolver(user) if self.ports.user_llm_resolver else (None, "gemini-3.5-flash-lite")
        )
        llm_call = self.ports.llm_call or _default_llm_call
        resp_str = await llm_call(
            user_text=prompt,
            response_mime_type="application/json",
            max_tokens=1024,
            api_key=user_api_key,
            model=user_model,
            user=user,
        )
        parsed_chat = parse_suitcase_json(resp_str)
        parsed_chat.setdefault("reply", "")
        parsed_chat.setdefault("should_regenerate", False)
        return parsed_chat

    async def get_active(self, user: dict[str, Any]) -> dict[str, Any]:
        suitcase = await self.ports.repo.get_active_suitcase(user["id"])
        if not suitcase:
            return {"active": False}

        suitcase_dict = _strip_mongo_id(suitcase)
        for list_field in ("packing_list", "outfits", "local_fashion_stores", "missing_items"):
            if not isinstance(suitcase_dict.get(list_field), list):
                suitcase_dict[list_field] = []

        for outfit in suitcase_dict["outfits"]:
            if not isinstance(outfit, dict):
                continue
            for str_field in ("date", "location", "time_to_wear", "outfit_name", "reasoning"):
                if str_field in outfit and not isinstance(outfit[str_field], str):
                    outfit[str_field] = str(outfit[str_field])
            if not isinstance(outfit.get("items"), list):
                outfit["items"] = []
            else:
                for item in outfit["items"]:
                    if not isinstance(item, dict):
                        continue
                    for str_field in ("role", "description"):
                        if str_field in item and not isinstance(item[str_field], str):
                            item[str_field] = str(item[str_field])

        for store in suitcase_dict["local_fashion_stores"]:
            if not isinstance(store, dict):
                continue
            for str_field in ("name", "address_or_area", "why"):
                if str_field in store and not isinstance(store[str_field], str):
                    store[str_field] = str(store[str_field])

        for m in suitcase_dict["missing_items"]:
            if not isinstance(m, dict):
                continue
            for str_field in ("role", "description", "reason_needed"):
                if str_field in m and not isinstance(m[str_field], str):
                    m[str_field] = str(m[str_field])

        cult, dang = separate_modesty_and_safety(
            suitcase_dict.get("cultural_guidelines"),
            suitcase_dict.get("danger_zones_info"),
            suitcase_dict.get("missing_notes"),
        )
        suitcase_dict["cultural_guidelines"] = cult
        suitcase_dict["danger_zones_info"] = dang
        suitcase_dict["missing_notes"] = "\n\n".join(filter(None, [cult, dang]))

        for top_level_str in ("destinations", "purpose", "preferred_style", "departure_time", "return_time", "notes"):
            if top_level_str in suitcase_dict and not isinstance(suitcase_dict[top_level_str], str):
                suitcase_dict[top_level_str] = "" if suitcase_dict[top_level_str] is None else str(suitcase_dict[top_level_str])

        return {"active": True, "suitcase": suitcase_dict}

    async def save_active(self, user: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        doc = dict(payload)
        doc["user_id"] = user["id"]
        doc["updated_at"] = self._now_iso()
        cult, dang = separate_modesty_and_safety(
            doc.get("cultural_guidelines"),
            doc.get("danger_zones_info"),
            doc.get("missing_notes"),
        )
        doc["cultural_guidelines"] = cult
        doc["danger_zones_info"] = dang
        doc["missing_notes"] = "\n\n".join(filter(None, [cult, dang]))
        saved = await self.ports.repo.save_active_suitcase(user["id"], doc)
        return {"status": "success", "suitcase": saved}

    async def delete_active(self, user: dict[str, Any], *, is_unpack: bool = False) -> dict[str, Any]:
        suitcase = await self.ports.repo.get_active_suitcase(user["id"])
        if not suitcase:
            return {"status": "error", "message": "No active suitcase found"}
        now_iso = self._now_iso()
        archive_doc = {
            "id": str(uuid.uuid4()),
            "user_id": user["id"],
            "destination": suitcase.get("destinations") or suitcase.get("destination") or "",
            "departure_time": suitcase.get("departure_time"),
            "return_time": suitcase.get("return_time"),
            "purpose": suitcase.get("purpose"),
            "preferred_style": suitcase.get("preferred_style"),
            "notes": suitcase.get("notes"),
            "packing_list": suitcase.get("packing_list"),
            "outfits": suitcase.get("outfits"),
            "local_fashion_stores": suitcase.get("local_fashion_stores") or [],
            "missing_items": suitcase.get("missing_items") or [],
            "push_notification_sent": not is_unpack,
            "created_at": suitcase.get("created_at") or now_iso,
            "updated_at": now_iso,
        }
        await self.ports.repo.archive_and_complete_suitcase(user["id"], suitcase["id"], archive_doc, now_iso)
        return {"status": "success", "message": "Suitcase unpacked/reset and all items returned to Closet"}

    async def pack(
        self,
        *,
        user: dict[str, Any],
        destinations: str,
        purpose: str = "vacation",
        preferred_style: str = "casual chic",
        departure_time: str | None = None,
        return_time: str | None = None,
        duration_days: int | None = None,
        notes: str | None = None,
        current_outfits: list[dict[str, Any]] | None = None,
        current_packing_list: list[dict[str, Any]] | None = None,
        language: str | None = None,
    ) -> dict[str, Any]:
        now_utc = self._now_dt()
        eff_dep = departure_time or now_utc.isoformat()
        eff_ret = return_time or (now_utc + timedelta(days=duration_days or 5)).isoformat()

        try:
            dep_dt = datetime.fromisoformat(eff_dep.replace("Z", "+00:00"))
            ret_dt = datetime.fromisoformat(eff_ret.replace("Z", "+00:00"))
            duration_hours = max(24, int((ret_dt - dep_dt).total_seconds() / 3600))
            trip_days = max(1, min(14, (ret_dt.date() - dep_dt.date()).days + 1))
        except Exception:
            dep_dt = now_utc
            ret_dt = now_utc + timedelta(days=3)
            duration_hours = 72
            trip_days = 3

        events: list[Any] = []
        if self.ports.calendar:
            try:
                events = await self.ports.calendar.get_events_for_user(
                    user,
                    hours_ahead=max(24, duration_hours),
                    time_min=dep_dt,
                    time_max=ret_dt,
                )
            except Exception as exc:
                logger.warning("Failed to retrieve user calendar events: %s", exc)

        user_api_key, user_model = (
            self.ports.user_llm_resolver(user) if self.ports.user_llm_resolver else (None, "gemini-3.5-flash-lite")
        )
        llm_call = self.ports.llm_call or _default_llm_call

        weather_ctx = None
        weather_summary = "Weather information unavailable."
        try:
            lat, lng = await self.ports.geocoder(destinations) if self.ports.geocoder else (None, None)
            if lat is None or lng is None:
                geo_prompt = (
                    f"Provide the approximate latitude, longitude, and Olson timezone name for "
                    f"the travel destination: '{destinations}'. "
                    f"Respond ONLY with a JSON object in this format: "
                    f'{{"lat": float, "lng": float, "timezone": string}}'
                )
                geo_str = await llm_call(
                    user_text=geo_prompt,
                    response_mime_type="application/json",
                    max_tokens=96,
                    api_key=user_api_key,
                    model=user_model,
                    user=user,
                    skip_translation=True,
                    timeout=12.0,
                )
                geo_data = parse_suitcase_json(geo_str)
                lat = geo_data.get("lat")
                lng = geo_data.get("lng")

            if lat is not None and lng is not None and self.ports.weather:
                try:
                    weather_ctx = await self.ports.weather.fetch(float(lat), float(lng))
                    if weather_ctx:
                        weather_summary = (
                            f"Current weather at destination: {weather_ctx.get('temp_c')}°C, "
                            f"{weather_ctx.get('description') or weather_ctx.get('condition')}. "
                            f"24h Forecast: {weather_ctx.get('forecast_next_24h') or 'N/A'}"
                        )
                except Exception as w_exc:
                    logger.warning("Failed to fetch weather: %s", w_exc)
        except Exception as exc:
            logger.warning("Geocoding/Weather setup failed: %s", exc)

        closet_items = await self.ports.repo.list_closet_items(user["id"])
        clean_closet = (
            self.ports.closet_filter(closet_items, user) if self.ports.closet_filter else list(closet_items)
        )

        trip_corpus = (
            f"{destinations or ''} {purpose or ''} {preferred_style or ''} {notes or ''} "
            f"{' '.join(e.get('title', '') for e in events if isinstance(e, dict))}"
        )
        first_evt = events[0].get("title") if (events and isinstance(events[0], dict)) else None
        rag_axioms_text = ""
        if self.ports.fashion_axioms_retriever:
            _, rag_axioms_text = self.ports.fashion_axioms_retriever(
                user_profile=user,
                weather=weather_ctx if isinstance(weather_ctx, dict) else None,
                occasion=purpose or first_evt,
                user_text=trip_corpus,
                closet_summary=clean_closet,
                top_k=6,
            )

        prefs_block = self.ports.user_prefs_renderer(user) if self.ports.user_prefs_renderer else ""
        target_lang = (language or user.get("preferred_language") or "en").lower().split("-")[0]
        pool_selector = self.ports.closet_pool_selector or select_suitcase_closet_pool
        compact_pool, alias_map = pool_selector(
            clean_closet,
            max_items=48,
            weather=weather_ctx if isinstance(weather_ctx, dict) else None,
            purpose=purpose,
            preferred_style=preferred_style,
            user_profile=user,
            month=dep_dt.month,
        )

        lang_directive = get_suitcase_language_directive(target_lang)
        eff_destinations = destinations or ""
        eff_purpose = purpose or "vacation"
        eff_notes = notes or "None"

        system_prompt = f"{GEMINI_SUITCASE_SYSTEM_PROMPT}\n{lang_directive}\n"
        if rag_axioms_text:
            system_prompt += f"\n{rag_axioms_text}\n"
        if prefs_block:
            system_prompt += f"\nUser's Personal Style & Closet Preferences:\n{prefs_block}\n\n"

        safety_loader = self.ports.safety_knowledge_loader or get_safety_knowledge
        safety_query = f"{destinations or ''} {eff_destinations} {purpose or ''} {eff_purpose} {notes or ''} {eff_notes} {trip_corpus}"
        eff_safety_context = safety_loader(query_text=safety_query, max_chars=8000)

        user_brief_parts = [
            f"Destinations: {eff_destinations}",
            f"Trip Purpose: {eff_purpose}",
            f"Preferred Style: {preferred_style}",
            f"Departure: {eff_dep}",
            f"Return: {eff_ret}",
            f"User Notes: {eff_notes}",
            f"Weather Info: {weather_summary}",
            f"Calendar Events during trip: {json.dumps(events[:6], ensure_ascii=False)}",
            f"Safety Context (RAG): {eff_safety_context}",
        ]
        if rag_axioms_text:
            user_brief_parts.append(f"Destination & Activity Fashion Axioms (RAG):\n{rag_axioms_text}")
        if current_outfits:
            user_brief_parts.append(
                f"Current Outfits (to be refined/modified based on user feedback): {json.dumps(current_outfits, ensure_ascii=False)}"
            )
        if current_packing_list:
            user_brief_parts.append(
                f"Current Packing List: {json.dumps(current_packing_list, ensure_ascii=False)}"
            )
        user_brief_parts.append(
            f"User's Closet Items:\n{json.dumps(compact_pool, ensure_ascii=False, separators=(',', ':'))}"
        )
        user_brief_parts.append(lang_directive)

        analysis_str = await llm_call(
            user_text="\n".join(user_brief_parts),
            system=system_prompt,
            response_mime_type="application/json",
            max_tokens=8192,
            api_key=user_api_key,
            model=user_model,
            user=user,
            skip_translation=True,
            timeout=None,
        )
        analysis = parse_suitcase_json(analysis_str)

        cult, dang = separate_modesty_and_safety(
            analysis.get("cultural_guidelines"),
            analysis.get("danger_zones_info"),
        )
        analysis["cultural_guidelines"] = cult or extract_safety_fallback_line(eff_safety_context, MODESTY_KEYWORDS)
        analysis["danger_zones_info"] = dang or extract_safety_fallback_line(eff_safety_context, SAFETY_KEYWORDS)

        outfits = [o for o in (analysis.get("outfits") or []) if isinstance(o, dict)]
        missing_items = [m for m in (analysis.get("missing_items") or []) if isinstance(m, dict)]
        packing_list: list[dict[str, Any]] = []
        packed_closet_ids: set[str] = set()

        for outfit in outfits:
            for item in outfit.get("items") or []:
                if not isinstance(item, dict):
                    continue
                role = normalize_suitcase_item_role(item.get("role"))
                item["role"] = role
                match = find_closet_match(item, clean_closet, alias_map=alias_map)
                if match:
                    ai_desc = (item.get("description") or "").strip()
                    raw_match_title = (match.get("title") or "").strip()
                    if (
                        raw_match_title
                        and has_foreign_script(raw_match_title, target_lang)
                        and ai_desc
                        and not has_foreign_script(ai_desc, target_lang)
                    ):
                        display_title = ai_desc
                    else:
                        display_title = raw_match_title or ai_desc or "Closet item"
                    item["closet_item_id"] = match["id"]
                    item["status"] = "closet"
                    item["description"] = display_title
                    for img_key in (
                        "thumbnail_data_url",
                        "reconstructed_image_url",
                        "clean_image_url",
                        "segmented_image_url",
                        "original_image_url",
                    ):
                        item[img_key] = match.get(img_key)
                    if match["id"] not in packed_closet_ids:
                        packed_closet_ids.add(match["id"])
                        entry = _build_checklist_swap_entry(match, checked=False)
                        entry["title"] = display_title
                        packing_list.append(entry)
                else:
                    item["closet_item_id"] = None
                    item["status"] = "missing"
                    cur_desc = (item.get("description") or "").strip()
                    if not cur_desc or cur_desc.lower() in ("missing garment", "missing", "item", "garment", "null"):
                        item["description"] = get_default_missing_desc_for_role(role, destinations)

        if not packed_closet_ids and clean_closet:
            logger.info("Suitcase fallback: Zero closet items matched by model; auto-grounding outfits with user's wardrobe.")
            from app.services.stylist_scheduler_brain import norm_category

            closet_by_cat: dict[str, list[dict[str, Any]]] = {}
            for c_item in clean_closet:
                closet_by_cat.setdefault(norm_category(c_item.get("category")), []).append(c_item)
            for o_idx, outfit in enumerate(outfits):
                has_closet = any(it.get("status") == "closet" for it in outfit.get("items") or [])
                if not has_closet:
                    new_items: list[dict[str, Any]] = []
                    for chosen_role in ("top", "bottom", "shoes"):
                        bucket = closet_by_cat.get(chosen_role, [])
                        chosen = bucket[o_idx % len(bucket)] if bucket else None
                        if chosen:
                            c_id = chosen["id"]
                            new_items.append(
                                {
                                    "role": chosen_role,
                                    "description": chosen.get("title") or chosen.get("name") or chosen_role,
                                    "closet_item_id": c_id,
                                    "status": "closet",
                                    "thumbnail_data_url": chosen.get("thumbnail_data_url"),
                                    "reconstructed_image_url": chosen.get("reconstructed_image_url"),
                                    "clean_image_url": chosen.get("clean_image_url"),
                                    "segmented_image_url": chosen.get("segmented_image_url"),
                                    "original_image_url": chosen.get("original_image_url"),
                                }
                            )
                            if c_id not in packed_closet_ids:
                                packed_closet_ids.add(c_id)
                                packing_list.append(_build_checklist_swap_entry(chosen, checked=False))
                    for orig_it in outfit.get("items") or []:
                        if orig_it.get("role") in ("accessory", "outerwear"):
                            new_items.append(orig_it)
                    outfit["items"] = new_items

        clean_closet_by_id = {str(c["id"]): c for c in clean_closet if c.get("id")}
        repaired_out_ids: set[str] = set()
        repair_fn = self.ports.repair_outfits_fn or curate_and_repair_suitcase_outfits
        rebuild_fn = self.ports.rebuild_packing_list_fn or rebuild_suitcase_packing_list
        if outfits and clean_closet:
            try:
                outfits, repaired_out_ids = repair_fn(
                    outfits,
                    clean_closet,
                    user_profile=user,
                    weather=weather_ctx if isinstance(weather_ctx, dict) else None,
                    location=eff_destinations,
                    purpose=eff_purpose,
                    preferred_style=preferred_style,
                    events=events,
                    month=dep_dt.month,
                )
                packing_list = rebuild_fn(outfits, clean_closet_by_id, packing_list)
                packed_closet_ids = {
                    str(p["id"]) for p in packing_list if isinstance(p, dict) and not p.get("is_missing") and p.get("id")
                }
                repaired_out_ids -= packed_closet_ids
            except Exception as repair_exc:
                logger.warning("Suitcase RAG aesthetic repair skipped: %s", repair_exc)

        if clean_closet and len(packing_list) < 4:
            for c_item in clean_closet[:8]:
                c_id = c_item.get("id")
                if c_id and c_id not in packed_closet_ids and str(c_id) not in repaired_out_ids:
                    packed_closet_ids.add(c_id)
                    packing_list.append(_build_checklist_swap_entry(c_item, checked=False))

        expand_fn = self.ports.expand_outfits_fn or expand_suitcase_outfits_for_trip_days
        if outfits and trip_days > len(outfits):
            outfits = expand_fn(
                outfits,
                clean_closet,
                trip_days=trip_days,
                dep_dt=dep_dt,
                user_profile=user,
                weather=weather_ctx if isinstance(weather_ctx, dict) else None,
                location=eff_destinations,
                purpose=eff_purpose,
                preferred_style=preferred_style,
                events=events,
                repaired_out_ids=repaired_out_ids,
                language=target_lang,
            )
            analysis["outfits"] = outfits
            if clean_closet_by_id:
                packing_list = rebuild_fn(outfits, clean_closet_by_id, packing_list)
                packed_closet_ids = {
                    str(p["id"]) for p in packing_list if isinstance(p, dict) and not p.get("is_missing") and p.get("id")
                }

        seen_missing_keys = {(m.get("description") or m.get("role") or "").lower().strip() for m in missing_items}
        for outfit in outfits:
            for item in outfit.get("items") or []:
                if not isinstance(item, dict) or item.get("status") != "missing":
                    continue
                role_norm = normalize_suitcase_item_role(item.get("role"))
                item["role"] = role_norm
                desc = (item.get("description") or "").strip()
                if not desc or desc.lower() in ("missing garment", "missing", "item", "garment", "null"):
                    desc = get_default_missing_desc_for_role(role_norm, destinations)
                    item["description"] = desc
                key = desc.lower()
                if key and key not in seen_missing_keys:
                    seen_missing_keys.add(key)
                    outfit_title = outfit.get("outfit_name") or "Outfit"
                    date_info = f" ({outfit.get('date')})" if outfit.get("date") else ""
                    missing_items.append(
                        {
                            "role": role_norm,
                            "description": desc,
                            "reason_needed": f"{outfit_title}{date_info}",
                            "reason": f"{outfit_title}{date_info}",
                        }
                    )

        for m in missing_items:
            role_norm = normalize_suitcase_item_role(m.get("role"))
            m["role"] = role_norm
            cur_desc = (m.get("description") or "").strip()
            if not cur_desc or cur_desc.lower() in ("missing garment", "missing", "item", "garment", "null"):
                m["description"] = get_default_missing_desc_for_role(role_norm, destinations)

        if missing_items:
            gaps = [{"role": m.get("role") or "accessory"} for m in missing_items]
            suggestions: list[dict[str, Any]] = []
            if self.ports.marketplace_gaps:
                try:
                    suggestions = await self.ports.marketplace_gaps(
                        user=user,
                        gaps=gaps,
                        brief=f"{purpose} in {destinations} style {preferred_style}",
                    )
                except Exception:
                    suggestions = []

            stores = analysis.get("local_fashion_stores") or []
            for m in missing_items:
                role = m.get("role") or "accessory"
                matching_sugs = [s for s in suggestions if s.get("fills_slot") == role]
                rec_source = "Local Shopping Advice"
                rec_url = None
                if matching_sugs:
                    rec_source = "Marketplace Suggestion"
                    rec_url = f"/market/{matching_sugs[0]['listing_id']}"
                elif stores and isinstance(stores[0], dict) and stores[0].get("name"):
                    rec_source = f"Local Store: {stores[0].get('name')}"

                clean_desc = (m.get("description") or get_default_missing_desc_for_role(role, destinations)).strip()
                clean_desc = re.sub(r"^(?:missing\s*item\s*:\s*|פריט\s*חסר\s*:\s*)", "", clean_desc, flags=re.IGNORECASE).strip()
                if clean_desc.lower() in ("missing garment", "missing", "garment", "item"):
                    clean_desc = get_default_missing_desc_for_role(role, destinations)

                packing_list.append(
                    {
                        "id": f"missing-{role}-{str(uuid.uuid4())[:8]}",
                        "title": clean_desc,
                        "category": role,
                        "checked": False,
                        "is_missing": True,
                        "recommendation_source": rec_source,
                        "recommendation_url": rec_url,
                    }
                )

        clean_cult, clean_dang = separate_modesty_and_safety(
            analysis.get("cultural_guidelines"),
            analysis.get("danger_zones_info"),
        )

        curated_garment_count = max(
            1,
            len([p for p in packing_list if isinstance(p, dict) and not p.get("is_missing")])
            or len(packing_list),
        )
        if self.ports.credit_charger:
            charged = await self.ports.credit_charger(self.ports.db, user, curated_garment_count)
            if not charged:
                raise InsufficientCreditsError(
                    f"Insufficient On-Premises AI credits ({curated_garment_count} credits required to curate {curated_garment_count} suitcase garments)."
                )

        sanitize_fn = self.ports.sanitize_weather_fn or sanitize_weather_context
        return {
            "status": "success",
            "cultural_guidelines": clean_cult,
            "danger_zones_info": clean_dang,
            "outfits": outfits,
            "packing_list": packing_list,
            "local_fashion_stores": analysis.get("local_fashion_stores") or [],
            "missing_items": missing_items,
            "weather_context": sanitize_fn(weather_ctx),
            "credits_consumed": curated_garment_count,
        }

    async def approve(self, user: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        now_iso = self._now_iso()
        clean_cult, clean_dang = separate_modesty_and_safety(
            payload.get("cultural_guidelines"),
            payload.get("danger_zones_info"),
            payload.get("missing_notes"),
        )
        suitcase_doc = {
            "id": str(uuid.uuid4()),
            "user_id": user["id"],
            "destinations": payload["destinations"],
            "purpose": payload["purpose"],
            "preferred_style": payload["preferred_style"],
            "departure_time": payload["departure_time"],
            "return_time": payload["return_time"],
            "notes": payload.get("notes"),
            "status": "active",
            "outfits": payload["outfits"],
            "packing_list": payload["packing_list"],
            "cultural_guidelines": clean_cult,
            "danger_zones_info": clean_dang,
            "missing_notes": "\n\n".join(filter(None, [clean_cult, clean_dang])),
            "local_fashion_stores": payload.get("local_fashion_stores") or [],
            "missing_items": payload.get("missing_items") or [],
            "weather_context": payload.get("weather_context"),
            "created_at": now_iso,
            "updated_at": now_iso,
        }
        saved = await self.ports.repo.replace_active_suitcase(user["id"], suitcase_doc)
        return {"status": "success", "suitcase": saved}

    async def update_pack_status(
        self, user: dict[str, Any], *, packed_ids: list[str], unpacked_ids: list[str]
    ) -> dict[str, Any]:
        now_iso = self._now_iso()
        await self.ports.repo.set_closet_items_in_suitcase(user["id"], packed_ids, in_suitcase=True, now_iso=now_iso)
        await self.ports.repo.set_closet_items_in_suitcase(user["id"], unpacked_ids, in_suitcase=False, now_iso=now_iso)

        active_s = await self.ports.repo.get_active_suitcase(user["id"])
        if active_s:
            packed_set = {str(x) for x in packed_ids}
            unpacked_set = {str(x) for x in unpacked_ids}
            updated_packing_list = []
            for p in active_s.get("packing_list") or []:
                p_copy = dict(p)
                p_id = str(p_copy.get("id") or p_copy.get("closet_item_id") or "")
                if p_id in packed_set:
                    p_copy["checked"] = True
                elif p_id in unpacked_set:
                    p_copy["checked"] = False
                updated_packing_list.append(p_copy)
            await self.ports.repo.update_suitcase_fields(
                active_s["id"],
                user["id"],
                {"packing_list": updated_packing_list, "updated_at": now_iso},
            )
        return {"status": "success"}

    async def add_item(self, user: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        now_iso = self._now_iso()
        item_id = str(uuid.uuid4())
        doc = {
            "id": item_id,
            "user_id": user["id"],
            "source": "Private",
            "title": payload["title"],
            "name": payload["title"],
            "category": str(payload["category"]).lower(),
            "color": payload.get("color"),
            "brand": payload.get("brand"),
            "price_cents": payload.get("price_cents"),
            "currency": payload.get("currency", "USD"),
            "notes": payload.get("notes"),
            "size": payload.get("size"),
            "in_suitcase": True,
            "created_at": now_iso,
            "updated_at": now_iso,
        }
        clean_item = await self.ports.repo.insert_closet_item(doc)

        active_s = await self.ports.repo.get_active_suitcase(user["id"])
        if active_s:
            p_list = list(active_s.get("packing_list") or [])
            p_list.append(
                {
                    "id": item_id,
                    "title": payload["title"],
                    "category": str(payload["category"]).lower(),
                    "checked": True,
                    "is_missing": False,
                    "recommendation_source": None,
                    "recommendation_url": None,
                }
            )
            await self.ports.repo.update_suitcase_fields(
                active_s["id"],
                user["id"],
                {"packing_list": p_list, "updated_at": now_iso},
            )
        return {"status": "success", "item": clean_item}

    async def delete_item(self, user: dict[str, Any], item_id: str) -> dict[str, Any]:
        now_iso = self._now_iso()
        await self.ports.repo.set_closet_items_in_suitcase(user["id"], [item_id], in_suitcase=False, now_iso=now_iso)
        active_s = await self.ports.repo.get_active_suitcase(user["id"])
        if active_s:
            filtered = [p for p in (active_s.get("packing_list") or []) if str(p.get("id") or "") != str(item_id)]
            await self.ports.repo.update_suitcase_fields(
                active_s["id"],
                user["id"],
                {"packing_list": filtered, "updated_at": now_iso},
            )
        return {"status": "success"}

    async def swap_item(
        self,
        user: dict[str, Any],
        *,
        new_item_id: str,
        old_item_id: str | None = None,
        old_item_title: str | None = None,
        scope: str = "suitcase",
        outfit_index: int | None = None,
        piece_index: int | None = None,
    ) -> dict[str, Any]:
        now_iso = self._now_iso()
        new_doc = await self.ports.repo.find_closet_item(user["id"], new_item_id)
        if not new_doc:
            raise SuitcaseNotFoundError("Replacement closet item not found")

        active_s = await self.ports.repo.get_active_suitcase(user["id"])
        if not active_s:
            raise SuitcaseNotFoundError("No active suitcase found")

        packing_list, outfits, removed_old, old_id_str = _apply_suitcase_swap_state(
            active_s,
            new_doc,
            old_item_id=old_item_id,
            old_item_title=old_item_title,
            scope=scope,
            outfit_index=outfit_index,
            piece_index=piece_index,
        )
        cleaned_packing = strip_base64_images(packing_list)
        cleaned_outfits = strip_base64_images(outfits)

        await self.ports.repo.update_suitcase_fields(
            active_s["id"],
            user["id"],
            {"packing_list": cleaned_packing, "outfits": cleaned_outfits, "updated_at": now_iso},
        )

        new_id_str = str(new_doc["id"])
        new_entry = next((p for p in cleaned_packing if str(p.get("id") or "") == new_id_str), None)
        if new_entry and new_entry.get("checked"):
            await self.ports.repo.set_closet_items_in_suitcase(
                user["id"], [new_item_id], in_suitcase=True, now_iso=now_iso
            )

        if old_id_str and old_id_str != new_id_str:
            old_still_packed = any(str(p.get("id") or "") == old_id_str for p in cleaned_packing)
            if not old_still_packed:
                await self.ports.repo.set_closet_items_in_suitcase(
                    user["id"], [old_id_str], in_suitcase=False, now_iso=now_iso
                )

        clean_suitcase = {
            **_strip_mongo_id(active_s),
            "packing_list": cleaned_packing,
            "outfits": cleaned_outfits,
            "updated_at": now_iso,
        }
        return {
            "status": "success",
            "suitcase": clean_suitcase,
            "removed_old_from_suitcase": removed_old,
        }

    async def enter_location(
        self, user: dict[str, Any], location: str, *, language: str | None = None
    ) -> dict[str, Any]:
        safety_loader = self.ports.safety_knowledge_loader or get_safety_knowledge
        safety_context = safety_loader(query_text=location, max_chars=2500)
        target_lang = (language or user.get("preferred_language") or "en").lower().split("-")[0]
        if target_lang == "iw":
            target_lang = "he"
        lang_name = LANG_NAMES.get(target_lang, "English")
        prompt = (
            f"You are a travel modesty and safety advisor. Given the user's location '{location}', "
            f"determine if it is a danger modesty zone (where inappropriate outfit can lead to court-martial/death, like Iran) "
            f"or a holy/cultural place (e.g. temples, churches, mosques) that requires specific modest outfits.\n"
            f"Use the attached guidelines:\n{safety_context}\n\n"
            f"CRITICAL LANGUAGE REQUIREMENT: Write 'alert_title' and 'alert_body' strictly in natural, idiomatic {lang_name} ('{target_lang}').\n\n"
            f"Respond ONLY with a JSON object in this format:\n"
            f'{{"is_danger_zone": boolean, "is_holy_place": boolean, "alert_title": string, "alert_body": string}}'
        )
        user_api_key, user_model = (
            self.ports.user_llm_resolver(user) if self.ports.user_llm_resolver else (None, "gemini-3.5-flash-lite")
        )
        llm_call = self.ports.llm_call or _default_llm_call
        resp_str = await llm_call(
            user_text=prompt,
            response_mime_type="application/json",
            max_tokens=512,
            api_key=user_api_key,
            model=user_model,
            user=user,
            skip_translation=True,
        )
        res = parse_suitcase_json(resp_str)
        if (res.get("is_danger_zone") or res.get("is_holy_place")) and self.ports.push_notifier:
            await self.ports.push_notifier(
                user_id=user["id"],
                title=res.get("alert_title") or "Modesty Warning! ⚠️",
                body=res.get("alert_body") or "Modest dress code required in this area.",
            )
        return {"status": "success", "analysis": res}

    async def list_archives(self, user: dict[str, Any]) -> list[dict[str, Any]]:
        return await self.ports.repo.list_archives(user["id"])

    async def delete_archives(self, user: dict[str, Any], ids_csv: str) -> dict[str, Any]:
        id_list = [i.strip() for i in ids_csv.split(",") if i.strip()]
        if not id_list:
            return {"status": "error", "message": "No IDs provided"}
        deleted_count = await self.ports.repo.delete_archives(user["id"], id_list)
        return {"status": "success", "deleted_count": deleted_count}
