"""OpenWeatherMap client — fetch current conditions and a short forecast.

We use the free `data/2.5/weather` endpoint (current) and `data/2.5/forecast`
(3-hour steps) because the OneCall 3.0 endpoint requires a different plan.
"""
from __future__ import annotations

import logging
from typing import Any

import httpx

from app.config import settings

logger = logging.getLogger(__name__)

OWM_BASE = "https://api.openweathermap.org/data/2.5"


class WeatherService:
    def __init__(self) -> None:
        if not settings.OPENWEATHER_API_KEY:
            raise RuntimeError("OPENWEATHER_API_KEY is not configured.")
        self.api_key = settings.OPENWEATHER_API_KEY

    async def fetch(
        self,
        lat: float,
        lng: float,
        units: str = "metric",
        lang: str | None = None,
    ) -> dict[str, Any]:
        params: dict[str, Any] = {
            "lat": lat,
            "lon": lng,
            "units": units,
            "appid": self.api_key,
        }
        # OpenWeather returns localized `description` strings when `lang` is
        # passed. It accepts BCP-47-style 2-letter codes (en, he, ar, es, …)
        # which is exactly the shape of our `preferred_language`.
        if lang:
            params["lang"] = lang.lower()[:2]
        async with httpx.AsyncClient(timeout=15.0) as client:
            from app.services import provider_activity

            async with provider_activity.Track("openweather", {"lat": lat, "lng": lng}):
                cur_resp = await client.get(f"{OWM_BASE}/weather", params=params)
                fc_resp = await client.get(f"{OWM_BASE}/forecast", params=params)

        cur_resp.raise_for_status()
        fc_resp.raise_for_status()
        current = cur_resp.json()
        forecast = fc_resp.json()
        tz_offset_sec = int(_safe_get(forecast, ["city", "timezone"]) or 0)

        summary = {
            "temp_c": _safe_get(current, ["main", "temp"]),
            "feels_like_c": _safe_get(current, ["main", "feels_like"]),
            "humidity": _safe_get(current, ["main", "humidity"]),
            "condition": _safe_get(current, ["weather", 0, "main"]),
            "description": _safe_get(current, ["weather", 0, "description"]),
            "wind_speed": _safe_get(current, ["wind", "speed"]),
            "city": current.get("name"),
            "country": _safe_get(current, ["sys", "country"]),
            "timezone_offset": tz_offset_sec,
            "forecast_next_24h": _summarize_forecast(forecast.get("list", [])[:8]),
            "tomorrow": _extract_tomorrow_forecast(forecast.get("list", []), tz_offset_sec=tz_offset_sec),
        }
        logger.info(
            "Weather fetched city=%s temp=%s cond=%s tomorrow=%s",
            summary["city"],
            summary["temp_c"],
            summary["condition"],
            summary.get("tomorrow"),
        )
        return summary


def _safe_get(d: Any, path: list[Any]) -> Any:
    cur = d
    for key in path:
        try:
            cur = cur[key]
        except (KeyError, IndexError, TypeError):
            return None
    return cur


def _summarize_forecast(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for e in entries:
        out.append(
            {
                "at": e.get("dt_txt"),
                "temp_c": _safe_get(e, ["main", "temp"]),
                "condition": _safe_get(e, ["weather", 0, "main"]),
                "pop": e.get("pop"),
            }
        )
    return out


def _entry_local_dt(entry: dict[str, Any], local_tz: timezone) -> datetime | None:
    """Convert an OpenWeatherMap 3h forecast entry into a timezone-aware local datetime."""
    from datetime import datetime, timezone as _tz

    dt_val = entry.get("dt")
    if dt_val is not None:
        try:
            return datetime.fromtimestamp(float(dt_val), tz=_tz.utc).astimezone(local_tz)
        except (ValueError, TypeError, OSError):
            pass
    dt_txt = str(entry.get("dt_txt") or "").strip()
    if dt_txt:
        try:
            return datetime.strptime(dt_txt, "%Y-%m-%d %H:%M:%S").replace(tzinfo=_tz.utc).astimezone(local_tz)
        except ValueError:
            pass
    return None


def _extract_tomorrow_forecast(entries: list[dict[str, Any]], tz_offset_sec: int = 0) -> dict[str, Any] | None:
    if not entries:
        return None
    from datetime import datetime, timedelta, timezone as _tz

    local_tz = _tz(timedelta(seconds=tz_offset_sec))
    tomorrow_date_str = (datetime.now(local_tz) + timedelta(days=1)).strftime("%Y-%m-%d")

    tomorrow_entries: list[dict[str, Any]] = []
    for e in entries:
        ldt = _entry_local_dt(e, local_tz)
        if ldt is not None and ldt.strftime("%Y-%m-%d") == tomorrow_date_str:
            tomorrow_entries.append(e)
    if not tomorrow_entries:
        tomorrow_entries = [e for e in entries if str(e.get("dt_txt", "")).startswith(tomorrow_date_str)]
    if not tomorrow_entries:
        tomorrow_entries = entries[8:16] if len(entries) >= 16 else entries[4:]

    if not tomorrow_entries:
        return None

    def _local_hour(e: dict[str, Any]) -> int | None:
        ldt = _entry_local_dt(e, local_tz)
        return ldt.hour if ldt is not None else None

    with_hours = [(e, _local_hour(e)) for e in tomorrow_entries]
    valid_hours = [(e, h) for e, h in with_hours if h is not None]
    if valid_hours:
        midday_entry = min(valid_hours, key=lambda eh: abs(eh[1] - 13))[0]
    else:
        midday_entry = next(
            (e for e in tomorrow_entries if "12:00" in str(e.get("dt_txt", "")) or "15:00" in str(e.get("dt_txt", ""))),
            tomorrow_entries[len(tomorrow_entries) // 2],
        )

    morning_candidates = [(e, h) for e, h in valid_hours if h in range(6, 11)]
    morning_entry = min(morning_candidates, key=lambda eh: abs(eh[1] - 8))[0] if morning_candidates else None
    raw_morning_temp = _safe_get(morning_entry, ["main", "temp"]) if morning_entry is not None else None
    morning_temp_c = round(float(raw_morning_temp)) if raw_morning_temp is not None else None

    temps = [float(e.get("main", {}).get("temp")) for e in tomorrow_entries if _safe_get(e, ["main", "temp"]) is not None]
    max_temp = round(max(temps)) if temps else round(float(_safe_get(midday_entry, ["main", "temp"]) or 20))
    min_temp = round(min(temps)) if temps else round(float(_safe_get(midday_entry, ["main", "temp"]) or 15))
    avg_temp = round(sum(temps) / len(temps)) if temps else round(float(_safe_get(midday_entry, ["main", "temp"]) or 18))

    weather_obj = _safe_get(midday_entry, ["weather", 0]) or {}
    condition = weather_obj.get("main") or "Clear"
    description = weather_obj.get("description") or condition
    icon = weather_obj.get("icon") or "01d"

    # Preserve wet/rainy forecast if ANY daytime tomorrow slot (06:00-21:00) forecasts Rain/Drizzle/Thunderstorm
    # so a midday "Scattered Clouds" slot at 13:00 never hides morning/afternoon rain from the stylist.
    _WET_MAINS = {"rain", "drizzle", "thunderstorm", "squall"}
    daytime_entries = [e for e, h in valid_hours if 6 <= h <= 21] or tomorrow_entries
    wet_entries = []
    for e in daytime_entries:
        w_obj = _safe_get(e, ["weather", 0]) or {}
        w_main = str(w_obj.get("main") or "").lower().strip()
        w_desc = str(w_obj.get("description") or "").lower().strip()
        try:
            rain_mm = float(_safe_get(e, ["rain", "3h"]) or 0.0)
        except (TypeError, ValueError):
            rain_mm = 0.0
        try:
            pop_val = float(e.get("pop") or 0.0)
        except (TypeError, ValueError):
            pop_val = 0.0
        if (
            w_main in _WET_MAINS
            or any(k in w_desc for k in ("rain", "drizzle", "shower", "storm", "גשם", "ממטרים", "סופ"))
            or (rain_mm > 0.1 and pop_val >= 0.30)
        ):
            wet_entries.append((pop_val, e, w_obj))

    if wet_entries and str(condition).lower().strip() not in _WET_MAINS:
        wet_entries.sort(key=lambda tup: tup[0], reverse=True)
        _, top_wet_e, top_wet_obj = wet_entries[0]
        condition = top_wet_obj.get("main") or "Rain"
        description = top_wet_obj.get("description") or condition
        icon = top_wet_obj.get("icon") or icon

    return {
        "temp_c": round(float(_safe_get(midday_entry, ["main", "temp"]) or avg_temp)),
        "temp_max_c": max_temp,
        "temp_min_c": min_temp,
        "morning_temp_c": morning_temp_c,
        "condition": condition,
        "description": description.title() if description else "Clear Sky",
        "icon": icon,
        "has_rain": bool(wet_entries or str(condition).lower().strip() in _WET_MAINS),
        "date": tomorrow_date_str,
    }


def get_target_weather(weather_summary: dict[str, Any] | None, is_next_day: bool = True) -> dict[str, Any] | None:
    """Resolve target weather, extracting tomorrow's forecast when is_next_day=True."""
    if not weather_summary:
        return None
    if not is_next_day:
        return weather_summary

    tom = weather_summary.get("tomorrow")
    if isinstance(tom, dict) and tom.get("temp_c") is not None:
        return {
            "temp_c": tom.get("temp_c"),
            "feels_like_c": tom.get("temp_c"),
            "humidity": weather_summary.get("humidity"),
            "condition": tom.get("condition"),
            "description": tom.get("description") or f"Forecasted {tom.get('condition')}",
            "temp_min_c": tom.get("temp_min_c"),
            "temp_max_c": tom.get("temp_max_c"),
            "morning_temp_c": tom.get("morning_temp_c"),
            "has_rain": tom.get("has_rain"),
            "wind_speed": weather_summary.get("wind_speed"),
            "city": weather_summary.get("city"),
            "country": weather_summary.get("country"),
        }

    forecasts = weather_summary.get("forecast_next_24h") or []
    if not forecasts:
        return weather_summary

    target_entry = None
    for f in forecasts:
        at_str = f.get("at") or ""
        if "12:00:00" in at_str or "09:00:00" in at_str or "15:00:00" in at_str:
            target_entry = f
            break

    if not target_entry and forecasts:
        target_entry = forecasts[-1]

    if target_entry:
        return {
            "temp_c": target_entry.get("temp_c"),
            "feels_like_c": target_entry.get("temp_c"),
            "humidity": weather_summary.get("humidity"),
            "condition": target_entry.get("condition"),
            "description": f"Forecasted {target_entry.get('condition')}",
            "wind_speed": weather_summary.get("wind_speed"),
            "city": weather_summary.get("city"),
            "country": weather_summary.get("country"),
        }

    return weather_summary


weather_service = WeatherService() if settings.OPENWEATHER_API_KEY else None

