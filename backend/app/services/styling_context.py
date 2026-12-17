"""backend/app/services/styling_context.py

Deep module: AI Stylist Context Synthesis Engine (ADR-0003).

Consolidates canonical wardrobe retrieval, group-set hydration, gender and
modesty filtering, rotation prioritization, weather/calendar resolution, and
user profile/location normalization behind explicit ports and adapters so all
stylist workflows share one context assembly seam.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
import logging
from typing import Any, Protocol

from app.config import settings
from app.db.database import get_db
from app.services import repos
from app.services.fashion_rules_rag import (
    filter_gender_closet_items,
    filter_modesty_closet_items,
)
from app.services.user_preferences import render_user_preferences

logger = logging.getLogger(__name__)

# Canonical lean projection excluding raw base64 blobs while preserving all
# metadata required by LLM prompts, QA validation, thermal comfort, and
# aesthetic evaluation.
STYLING_CLOSET_PROJECTION: dict[str, int] = {
    "_id": 0,
    "id": 1,
    "title": 1,
    "name": 1,
    "brand": 1,
    "category": 1,
    "sub_category": 1,
    "item_type": 1,
    "color": 1,
    "colors": 1,
    "material": 1,
    "fabric_materials": 1,
    "pattern": 1,
    "fit": 1,
    "cut": 1,
    "silhouette": 1,
    "sleeve_length": 1,
    "toe_style": 1,
    "formality": 1,
    "dress_code": 1,
    "season": 1,
    "description": 1,
    "tags": 1,
    "custom_tags": 1,
    "cultural_tags": 1,
    "gender": 1,
    "target_gender": 1,
    "wear_count": 1,
    "last_worn_at": 1,
    "last_suggested_at": 1,
    "group_id": 1,
    "group_role": 1,
    "preferred_image_view": 1,
    "clean_image_url": 1,
    "reconstructed_image_url": 1,
    "thumbnail_url": 1,
    "thumbnail_data_url": 1,
    "photo_url": 1,
    "image_url": 1,
    "source": 1,
    "is_duplicate": 1,
}


# ---------------------------------------------------------------------------
# Pure helpers
# ---------------------------------------------------------------------------
def resolve_best_item_image(item: dict[str, Any]) -> str | None:
    """Resolve preferred image URL for a garment without leaking base64 rules."""
    pref = item.get("preferred_image_view")
    if pref in ("clean", "original"):
        return (
            item.get("clean_image_url")
            or item.get("reconstructed_image_url")
            or item.get("image_url")
            or item.get("thumbnail_url")
            or item.get("thumbnail_data_url")
            or item.get("photo_url")
        )
    return (
        item.get("reconstructed_image_url")
        or item.get("clean_image_url")
        or item.get("image_url")
        or item.get("thumbnail_url")
        or item.get("thumbnail_data_url")
        or item.get("photo_url")
    )


def resolve_user_location(user: dict[str, Any] | None) -> str | None:
    """Build canonical deduplicated location string from user profile fields."""
    if not isinstance(user, dict):
        return None
    loc_parts: list[str] = []
    for loc_obj in (user.get("address"), user.get("home_location"), user.get("location")):
        if isinstance(loc_obj, dict):
            for key in ("city", "region", "country", "name"):
                val = loc_obj.get(key)
                if val and str(val) not in loc_parts:
                    loc_parts.append(str(val))
    cc = user.get("cultural_context")
    if isinstance(cc, dict) and cc.get("region") and str(cc["region"]) not in loc_parts:
        loc_parts.append(str(cc["region"]))
    return ", ".join(loc_parts) or None


def format_weather_summary(weather: dict[str, Any] | None) -> str | None:
    """Format weather context into a compact localized summary string."""
    if not isinstance(weather, dict):
        return None
    localized_cond = weather.get("description") or weather.get("condition") or ""
    temp = weather.get("temp_c")
    temp_part = f"{temp}°C" if temp is not None else ""
    parts = [temp_part, str(localized_cond).strip(), str(weather.get("city") or "").strip()]
    summary = " · ".join(p for p in parts if p)
    return summary or None


def format_calendar_summary(events: list[dict[str, Any]] | None) -> str | None:
    """Format upcoming calendar events into a concise text line."""
    if not events:
        return None
    parts = []
    for ev in events:
        if not isinstance(ev, dict):
            continue
        title = ev.get("title") or ev.get("summary") or "Event"
        hint = ev.get("formality_hint")
        parts.append(f"{title} [{hint}]" if hint else str(title))
    return ", ".join(parts) if parts else None


def _normalize_hydrated_item(raw: dict[str, Any], *, is_set: bool) -> dict[str, Any]:
    doc = {k: v for k, v in raw.items() if k != "_id"}
    title = doc.get("title") or doc.get("name")
    name = doc.get("name") or doc.get("title")
    doc["title"] = title
    doc["name"] = name
    doc["wear_count"] = int(doc.get("wear_count") or 0)
    doc["image_url"] = resolve_best_item_image(doc)
    if is_set:
        doc["is_set"] = True
    return doc


def hydrate_wardrobe_sets(
    hosts: list[dict[str, Any]],
    members: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Expand multi-category grouped outfits (``is_set=True``) while hiding same-item multi-angles."""
    from app.services.stylist_scheduler_brain import norm_category

    members_by_group: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for m in members:
        if m.get("is_duplicate") is True:
            continue
        gid = m.get("group_id")
        if gid:
            members_by_group[str(gid)].append(m)

    hydrated: list[dict[str, Any]] = []
    for host in hosts:
        if host.get("is_duplicate") is True:
            continue
        gid = host.get("group_id")
        is_set = False
        g_members: list[dict[str, Any]] = []
        if gid and str(gid) in members_by_group:
            g_members = members_by_group[str(gid)]
            all_cats = {
                norm_category(host.get("category")),
                *(norm_category(m.get("category")) for m in g_members),
            }
            is_set = len(all_cats) > 1

        hydrated.append(_normalize_hydrated_item(host, is_set=is_set))
        if is_set:
            for m in g_members:
                hydrated.append(_normalize_hydrated_item(m, is_set=True))

    return hydrated


# ---------------------------------------------------------------------------
# Ports & Adapters
# ---------------------------------------------------------------------------
class ClosetPort(Protocol):
    async def fetch_wardrobe(
        self,
        user_id: str,
        *,
        limit: int = 500,
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        ...


class RotationPort(Protocol):
    async def fetch_recent_weights(
        self,
        user_id: str,
        *,
        target_date: str | None = None,
        lookback_days: int = 14,
    ) -> tuple[dict[str, int], list[dict[str, Any]]]:
        ...


class WeatherPort(Protocol):
    async def resolve_weather(
        self,
        user: dict[str, Any],
        *,
        lat: float | None = None,
        lng: float | None = None,
        target_date: str | None = None,
        language: str = "en",
    ) -> dict[str, Any] | None:
        ...


class CalendarPort(Protocol):
    async def fetch_events(
        self,
        user: dict[str, Any],
        *,
        target_date: str | None = None,
        hours_ahead: int = 24,
    ) -> list[dict[str, Any]]:
        ...


class MongoClosetAdapter:
    async def fetch_wardrobe(
        self,
        user_id: str,
        *,
        limit: int = 500,
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        db = get_db()
        hosts = await repos.find_many(
            db.closet_items,
            {
                "user_id": user_id,
                "is_duplicate": {"$ne": True},
                "group_role": {"$ne": "member"},
            },
            sort=[("updated_at", -1)],
            limit=limit,
            projection=STYLING_CLOSET_PROJECTION,
        )
        group_ids = [r["group_id"] for r in hosts if r.get("group_id")]
        members: list[dict[str, Any]] = []
        if group_ids:
            cursor = db.closet_items.find(
                {
                    "group_id": {"$in": group_ids},
                    "group_role": "member",
                    "is_duplicate": {"$ne": True},
                },
                STYLING_CLOSET_PROJECTION,
            )
            members = [doc async for doc in cursor]
        return hosts, members


class MongoRotationAdapter:
    async def fetch_recent_weights(
        self,
        user_id: str,
        *,
        target_date: str | None = None,
        lookback_days: int = 14,
    ) -> tuple[dict[str, int], list[dict[str, Any]]]:
        from app.services.stylist_scheduler_brain import get_recent_wardrobe_history

        try:
            return await get_recent_wardrobe_history(
                user_id,
                target_date_str=target_date,
                lookback_days=lookback_days,
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("Rotation history lookup skipped for user %s: %s", user_id, exc)
            return {}, []


class LiveWeatherAdapter:
    async def resolve_weather(
        self,
        user: dict[str, Any],
        *,
        lat: float | None = None,
        lng: float | None = None,
        target_date: str | None = None,
        language: str = "en",
    ) -> dict[str, Any] | None:
        try:
            if lat is not None and lng is not None:
                from app.services.weather_service import weather_service

                if weather_service is None:
                    return None
                return await weather_service.fetch(float(lat), float(lng), lang=language)

            date_str = (
                str(target_date)[:10]
                if target_date
                else datetime.now(timezone.utc).strftime("%Y-%m-%d")
            )
            from app.services.stylist_scheduler_brain import resolve_user_target_weather

            return await resolve_user_target_weather(user, date_str)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Weather resolution skipped for user %s: %s", user.get("id"), exc)
            return None


class LiveCalendarAdapter:
    async def fetch_events(
        self,
        user: dict[str, Any],
        *,
        target_date: str | None = None,
        hours_ahead: int = 24,
    ) -> list[dict[str, Any]]:
        try:
            from app.services.calendar_service import calendar_service

            if target_date:
                sched_settings = user.get("scheduler_settings") or {}
                user_tz = sched_settings.get("timezone") or "UTC"
                try:
                    from zoneinfo import ZoneInfo

                    tz_obj = ZoneInfo(user_tz)
                except Exception:
                    tz_obj = timezone.utc
                dt = datetime.strptime(str(target_date)[:10], "%Y-%m-%d")
                local_start = datetime(dt.year, dt.month, dt.day, 0, 0, 0, tzinfo=tz_obj)
                local_end = datetime(dt.year, dt.month, dt.day, 23, 59, 59, tzinfo=tz_obj)
                return await calendar_service.get_events_for_user(
                    user,
                    time_min=local_start.astimezone(timezone.utc),
                    time_max=local_end.astimezone(timezone.utc),
                )
            return await calendar_service.get_events_for_user(user, hours_ahead=hours_ahead)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Calendar lookup skipped for user %s: %s", user.get("id"), exc)
            return []


class InMemoryClosetAdapter:
    """In-memory ClosetPort adapter for seam-level unit tests."""

    def __init__(self, items: list[dict[str, Any]] | None = None) -> None:
        self.items = [dict(i) for i in (items or [])]
        self.fetch_count = 0

    async def fetch_wardrobe(
        self,
        user_id: str,
        *,
        limit: int = 500,
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        self.fetch_count += 1
        allowed_keys = set(STYLING_CLOSET_PROJECTION.keys()) - {"_id"}

        def _project(doc: dict[str, Any]) -> dict[str, Any]:
            return {k: v for k, v in doc.items() if k in allowed_keys}

        hosts: list[dict[str, Any]] = []
        for doc in self.items:
            if doc.get("user_id") not in (None, user_id):
                continue
            if doc.get("is_duplicate") is True:
                continue
            if doc.get("group_role") == "member":
                continue
            hosts.append(_project(doc))
            if len(hosts) >= limit:
                break

        group_ids = {str(h["group_id"]) for h in hosts if h.get("group_id")}
        members: list[dict[str, Any]] = []
        if group_ids:
            for doc in self.items:
                if (
                    str(doc.get("group_id") or "") in group_ids
                    and doc.get("group_role") == "member"
                    and doc.get("is_duplicate") is not True
                ):
                    members.append(_project(doc))
        return hosts, members


class InMemoryRotationAdapter:
    def __init__(
        self,
        weights: dict[str, int] | None = None,
        summary: list[dict[str, Any]] | None = None,
    ) -> None:
        self.weights = dict(weights or {})
        self.summary = list(summary or [])

    async def fetch_recent_weights(
        self,
        user_id: str,
        *,
        target_date: str | None = None,
        lookback_days: int = 14,
    ) -> tuple[dict[str, int], list[dict[str, Any]]]:
        return dict(self.weights), list(self.summary)


class InMemoryWeatherAdapter:
    def __init__(self, weather: dict[str, Any] | None = None) -> None:
        self.weather = dict(weather) if isinstance(weather, dict) else weather

    async def resolve_weather(
        self,
        user: dict[str, Any],
        *,
        lat: float | None = None,
        lng: float | None = None,
        target_date: str | None = None,
        language: str = "en",
    ) -> dict[str, Any] | None:
        return dict(self.weather) if isinstance(self.weather, dict) else None


class InMemoryCalendarAdapter:
    def __init__(self, events: list[dict[str, Any]] | None = None) -> None:
        self.events = [dict(e) for e in (events or [])]

    async def fetch_events(
        self,
        user: dict[str, Any],
        *,
        target_date: str | None = None,
        hours_ahead: int = 24,
    ) -> list[dict[str, Any]]:
        return [dict(e) for e in self.events]


@dataclass(frozen=True)
class StylingContextPorts:
    closet: ClosetPort
    rotation: RotationPort
    weather: WeatherPort
    calendar: CalendarPort

    @classmethod
    def default(cls) -> StylingContextPorts:
        return cls(
            closet=MongoClosetAdapter(),
            rotation=MongoRotationAdapter(),
            weather=LiveWeatherAdapter(),
            calendar=LiveCalendarAdapter(),
        )


@dataclass(frozen=True)
class GroundedStylingContext:
    """Grounded domain snapshot synthesized once for any AI Stylist workflow."""

    user_id: str
    user: dict[str, Any]
    user_profile: dict[str, Any]
    language: str
    user_gender: str | None
    location: str | None
    preferences_block: str
    applied_preferences: list[str]
    all_garments: list[dict[str, Any]]
    eligible_garments: list[dict[str, Any]]
    prioritized_garments: list[dict[str, Any]]
    recent_item_weights: dict[str, int]
    recent_items_summary: list[dict[str, Any]]
    weather: dict[str, Any] | None
    weather_summary: str | None
    calendar_events: list[dict[str, Any]]
    calendar_summary: str | None
    target_date: str | None
    occasion: str | None
    intent: str = "chat"


class StylingContext:
    """Single-seam deep module synthesizing styling domain context across all callers."""

    @classmethod
    async def build(
        cls,
        user: dict[str, Any],
        *,
        intent: str = "chat",
        user_text: str | None = None,
        occasion: str | None = None,
        target_date: str | None = None,
        lat: float | None = None,
        lng: float | None = None,
        language: str | None = None,
        voice_id: str | None = None,
        closet_limit: int = 500,
        include_weather: bool = True,
        include_calendar: bool = False,
        calendar_hours_ahead: int = 24,
        include_rotation: bool = False,
        lookback_days: int = 14,
        prioritize: bool = False,
        prioritize_limit: int = 40,
        exclude_item_ids: set[str] | list[str] | None = None,
        filter_tags: list[str] | None = None,
        is_tags_filter: bool = False,
        description: str | None = None,
        respect_occupation: bool = True,
        occupation: str | None = None,
        conversation_history: list[dict[str, Any]] | None = None,
        weather_override: dict[str, Any] | None = None,
        calendar_override: list[dict[str, Any]] | None = None,
        ports: StylingContextPorts | None = None,
    ) -> GroundedStylingContext:
        active_ports = ports or StylingContextPorts.default()
        clean_user = {k: v for k, v in user.items() if k != "_id"}
        user_id = str(clean_user["id"])
        user_gender = clean_user.get("sex") or clean_user.get("gender")
        modesty_level = clean_user.get("modesty_level") or (
            clean_user.get("cultural_context") or {}
        ).get("dress_conservativeness")
        lang = (
            str(language or clean_user.get("preferred_language") or "en")
            .lower()
            .split("-")[0]
            .strip()
            or "en"
        )
        location_str = resolve_user_location(clean_user)
        prefs_block, applied_prefs = render_user_preferences(clean_user)

        user_profile: dict[str, Any] = {
            "sex": user_gender,
            "gender": user_gender,
            "display_name": (
                clean_user.get("display_name")
                or clean_user.get("name")
                or clean_user.get("first_name")
            ),
            "body_measurements": clean_user.get("body_measurements"),
            "modesty_level": modesty_level,
            "preferred_language": lang,
            "preferred_voice_id": (
                clean_user.get("preferred_voice_id")
                or voice_id
                or settings.DEFAULT_TTS_MODEL
            ),
            "style_profile": clean_user.get("style_profile"),
            "cultural_context": clean_user.get("cultural_context"),
        }
        if conversation_history is not None:
            user_profile["conversation_history"] = conversation_history

        # 1. Single wardrobe read + canonical set hydration + eligibility filtering
        hosts, members = await active_ports.closet.fetch_wardrobe(user_id, limit=closet_limit)
        all_garments = hydrate_wardrobe_sets(hosts, members)
        eligible_garments = filter_modesty_closet_items(
            filter_gender_closet_items(all_garments, user_gender),
            modesty_level,
        )

        # 2. Target-date / coordinate weather resolution
        resolved_lat, resolved_lng = lat, lng
        if target_date is None and (resolved_lat is None or resolved_lng is None):
            home = clean_user.get("home_location") or {}
            if resolved_lat is None:
                resolved_lat = home.get("lat")
            if resolved_lng is None:
                resolved_lng = home.get("lng")

        resolved_weather: dict[str, Any] | None = weather_override
        if resolved_weather is None and include_weather:
            resolved_weather = await active_ports.weather.resolve_weather(
                clean_user,
                lat=resolved_lat,
                lng=resolved_lng,
                target_date=target_date,
                language=lang,
            )
        weather_summary = format_weather_summary(resolved_weather)

        # 3. Calendar resolution
        resolved_events: list[dict[str, Any]] = []
        if calendar_override is not None:
            resolved_events = list(calendar_override)
        elif include_calendar:
            resolved_events = await active_ports.calendar.fetch_events(
                clean_user,
                target_date=target_date,
                hours_ahead=calendar_hours_ahead,
            )
        calendar_summary = format_calendar_summary(resolved_events)

        # 4. Wardrobe rotation history + optional prioritized subset (zero extra DB query)
        recent_weights: dict[str, int] = {}
        recent_summary: list[dict[str, Any]] = []
        if include_rotation or prioritize:
            recent_weights, recent_summary = await active_ports.rotation.fetch_recent_weights(
                user_id,
                target_date=target_date,
                lookback_days=lookback_days,
            )
            recent_weights = dict(recent_weights or {})
        if exclude_item_ids:
            for eid in exclude_item_ids:
                recent_weights[str(eid)] = 0

        if prioritize:
            from app.services.stylist_scheduler_brain import get_rotation_prioritized_closet

            prioritized_garments = await get_rotation_prioritized_closet(
                user_id,
                limit=prioritize_limit,
                style_dress_for=user_text or occasion,
                weather=resolved_weather,
                filter_tags=filter_tags,
                is_tags_filter=is_tags_filter,
                occupation=occupation,
                respect_occupation=respect_occupation,
                user_gender=user_gender,
                recent_item_ids=exclude_item_ids,
                recent_item_weights=recent_weights,
                target_date=target_date,
                description=description,
                preloaded_items=eligible_garments,
            )
            if exclude_item_ids:
                ex_set = {str(e) for e in exclude_item_ids}
                prioritized_garments = [
                    x for x in prioritized_garments if str(x.get("id")) not in ex_set
                ] + [
                    x for x in prioritized_garments if str(x.get("id")) in ex_set
                ]
        else:
            prioritized_garments = list(eligible_garments)

        return GroundedStylingContext(
            user_id=user_id,
            user=clean_user,
            user_profile=user_profile,
            language=lang,
            user_gender=user_gender,
            location=location_str,
            preferences_block=prefs_block,
            applied_preferences=applied_prefs,
            all_garments=all_garments,
            eligible_garments=eligible_garments,
            prioritized_garments=prioritized_garments,
            recent_item_weights=recent_weights,
            recent_items_summary=recent_summary,
            weather=resolved_weather,
            weather_summary=weather_summary,
            calendar_events=resolved_events,
            calendar_summary=calendar_summary,
            target_date=target_date,
            occasion=occasion,
            intent=intent,
        )
