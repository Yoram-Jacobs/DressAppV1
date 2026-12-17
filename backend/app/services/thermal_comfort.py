"""Unified thermal comfort, garment transition, and layering rules for DressApp.

Implements evidence-based thermoregulation and ASHRAE 55 clo-value transitions
used across both the daily Outfit Scheduler and the AI Stylist chat / QA engine.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime
from typing import Any


_HIGH_EXERTION_KEYWORDS = (
    "run", "running", "jog", "jogging", "marathon", "sprint",
    "hike", "hiking", "trail", "trek", "trekking", "brisk walk",
    "gym", "workout", "exercise", "training", "cardio", "cycling",
    "bike", "biking", "sport", "sports", "athletic", "tennis", "soccer",
    "basketball", "fitness",
    "ריצה", "לרוץ", "אימון", "ספורט", "כושר", "טיול", "הליכה מהירה",
)

_WIND_SHADE_KEYWORDS = (
    "wind", "windy", "breeze", "breezy", "gust", "gusty", "gale",
    "overcast", "shade", "shady", "fog", "mist",
    "rain", "drizzle", "shower", "storm", "thunderstorm",
    "רוח", "מעונן", "גשם", "צל",
)

_SUNNY_KEYWORDS = (
    "clear", "sunny", "sun", "sunshine", "bright",
    "בהיר", "שמש", "שמשי",
)

_HEAVY_COAT_KEYWORDS = (
    "puffer", "parka", "overcoat", "wool coat", "down coat", "down jacket",
    "heavy coat", "winter coat", "winter jacket", "thermal jacket", "insulated jacket",
    "tactical jacket", "ski jacket", "snow jacket",
    "shearling", "fur coat", "trench coat",
    "peacoat", "duffle coat", "anorak",
    "מעיל פוך", "מעיל צמר", "מעיל חורף", "מעיל כבד", "מעיל תרמי", "ג'קט חורף", "ז'קט חורף", "פארקה",
    "معطف شتوي", "معطف صوف", "معطف ثقيل",
    "abrigo de invierno", "abrigo de lana", "plumífero",
    "manteau d'hiver", "manteau en laine", "doudoune",
    "wintermantel", "wollmantel", "daunenjacke", "daunenmantel",
    "cappotto invernale", "cappotto di lana", "piumino",
    "casaco de inverno", "sobretudo", "casaco de lã",
    "winterjas", "wollen jas", "donsjas",
    "зимнее пальто", "пуховик", "шуба", "дубленка",
    "羽绒服", "羊毛大衣", "厚外套", "棉服", "派克大衣",
    "ダウンコート", "ダウンジャケット", "ウールコート", "冬用コート",
    "विंटर कोट", "ऊनी कोट", "पफर जैकेट",
)

_LIGHT_LAYER_KEYWORDS = (
    "hoodie", "cardigan", "light jacket", "denim jacket", "bomber",
    "windbreaker", "blazer", "overshirt", "shacket", "zip-up", "pullover",
    "sweater", "sweatshirt", "knit",
    "קפוצ'ון", "קרדיגן", "ג'קט קל", "בלייזר", "סוודר", "סווטשירט",
)

_VEST_WORD_RE = re.compile(r"\bvests?\b", re.IGNORECASE)

_VEST_WAISTCOAT_KEYWORDS = (
    "waistcoat", "gilet", "ווסט", "וסט", "ג'ילט", "ז'ילט",
    "صدرية", "chaleco", "weste", "colete", "жилет", "ベスト", "马甲", "背心",
)

_INSULATED_VEST_KEYWORDS = (
    "puffer", "padded", "quilted", "down", "fleece", "insulated", "thermal",
    "sherpa", "utility", "work", "fishing", "cargo",
    "פוך", "מרופד", "מרופדת", "פליז", "תרמי",
)

_TAILORED_WAISTCOAT_KEYWORDS = (
    "waistcoat", "suit vest", "dress vest", "three-piece", "three piece", "3-piece",
    "tailored", "notched lapel", "lapel", "tuxedo", "blazer", "suit",
    "חליפה", "מחויט", "מחויטת", "דש", "ווסט מחויט", "וסט מחויט", "וסט חליפה",
)

_RAIN_CONDITION_KEYWORDS = (
    "rain", "drizzle", "shower", "storm", "thunderstorm", "wet",
    "גשם", "גשום", "טפטוף", "סערה", "مطر", "غزير",
    "lluvia", "lluvioso", "llovizna", "tormenta",
    "pluie", "pluvieux", "averse", "orage",
    "regen", "regnerisch", "nieselregen", "sturm",
    "pioggia", "piovoso", "temporale",
    "chuva", "chuvoso", "garoa", "tempestade",
    "regenachtig", "motregen", "onweer",
    "дождь", "дождливо", "ливень", "гроза",
    "雨", "下雨", "暴雨", "毛毛雨",
    "小雨", "大雨", "雷雨",
    "बारिश", "वर्षा", "बूंदाबांदी", "तूफान",
)

_WARM_TOP_KEYWORDS = (
    "sweater", "sweatshirt", "hoodie", "pullover", "cardigan", "fleece",
    "knitwear", "turtleneck", "jumper", "thermal", "flannel",
    "long sleeve", "long-sleeve", "longsleeve",
    "סוודר", "סווטשירט", "קפוצ'ון", "קרדיגן", "פליז", "סריג", "גולף",
    "שרוול ארוך", "שרוולים ארוכים", "חולצה ארוכה",
    "كنزة", "سترة", "هودي", "أكمام طويلة",
    "suéter", "sudadera", "manga larga", "pull", "sweat", "manches longues",
    "pullover", "langarm", "maglione", "felpa", "maniche lunghe",
    "свитер", "толстовка", "худи", "длинный рукав", "毛衣", "卫衣", "长袖",
    "セーター", "パーカー", "長袖", "स्वेटर", "हुडी", "फुल स्लीव",
)

_SWEAT_OR_KNIT_KEYWORDS = (
    "sweater", "sweatshirt", "hoodie", "pullover", "cardigan", "fleece",
    "knitwear", "turtleneck", "jumper",
    "סוודר", "סווטשירט", "קפוצ'ון", "קרדיגן", "פליז", "סריג", "גולף",
    "كنزة", "هودي", "suéter", "sudadera", "pull", "sweat", "maglione", "felpa",
    "свитер", "толстовка", "худи", "毛衣", "卫衣", "セーター", "パーカー", "स्वेटर", "हुडी",
)

_SLEEVELESS_KEYWORDS = (
    "tank top", "tank_top", "sleeveless", "crop top", "crop_top",
    "tube top", "tube_top", "camisole", "bralette", "muscle tee",
    "גופייה", "גופיה", "ללא שרוולים", "חולצת בטן", "بدون أكمام",
)

_SHORT_TEE_KEYWORDS = (
    "short sleeve", "short-sleeve", "shortsleeve", "t-shirt", "t shirt",
    "tshirt", "polo", "tee", "שרוול קצר", "שרוולים קצרים", "חולצה קצרה",
    "חולצת טי", "טי שירט", "טישירט", "פולו", "تي شيرت", "تيشيرت", "بولو",
    "أكمام قصيرة", "كم قصير",
)

_EXPLICIT_RAINWEAR_KEYWORDS = (
    # en
    "raincoat", "rain coat", "rain jacket", "rainproof", "rain shell",
    "waterproof", "water-resistant", "water resistant", "storm shell",
    "gore-tex", "goretex", "hardshell", "hard shell",
    # he
    "מעיל גשם", "עמיד למים", "עמיד בגשם", "דוחה מים",
    # ar
    "معطف مطر", "معطف واق من المطر", "جاكيت مطر", "سترة مطر",
    "مقاوم للماء", "ضد الماء", "واقي من المطر",
    # es
    "impermeable", "chubasquero", "chaqueta de lluvia", "chaqueta impermeable",
    # fr
    "imperméable", "k-way", "ciré", "déperlant", "résistant à l'eau",
    # de
    "regenjacke", "regenmantel", "wasserdicht", "wasserabweisend", "hardshelljacke",
    # it
    "impermeabile", "antipioggia", "giacca antipioggia", "idrorepellente",
    # pt
    "impermeável", "impermeavel", "capa de chuva", "jaqueta impermeável", "resistente à água",
    # nl
    "regenjas", "regenjack", "waterdicht", "waterafstotend", "hardshelljas",
    # ru
    "дождевик", "водонепроницаем", "влагозащит", "непромокаем",
    # zh
    "雨衣", "冲锋衣", "防水", "防雨", "硬壳",
    # ja
    "レインコート", "レインジャケット", "カッパ", "防水", "撥水",
    # hi
    "रेनकोट", "बरसाती", "वॉटरप्रूफ", "वाटरप्रूफ", "जलरोधक",
)

_TECHNICAL_WEATHER_SHELL_KEYWORDS = (
    "trench", "windbreaker", "windcoat", "anorak", "parka", "softshell", "soft shell", "shell",
    "מעיל רוח", "פארקה", "טרנץ'",
    "سترة واقية من الرياح", "باركا", "ترنش",
    "gabardina", "cortavientos", "rompevientos",
    "coupe-vent", "windjacke", "funktionsjacke", "softshelljacke",
    "antivento", "giacca a vento", "corta-vento", "anoraque",
    "windjack", "trenchcoat", "softshelljas",
    "ветровка", "плащ", "парка", "анорак", "софтшелл",
    "风衣", "派克大衣", "软壳",
    "ウインドブレーカー", "ウィンドブレーカー", "シェルジャケット", "トレンチコート", "アノラック",
    "विंडब्रेकर",
)

_RAIN_SHELL_KEYWORDS = _EXPLICIT_RAINWEAR_KEYWORDS + _TECHNICAL_WEATHER_SHELL_KEYWORDS + (
    "coat", "jacket", "puffer",
    "מעיל", "ז'קט", "ג'קט",
    "معطف", "جاكيت", "سترة",
    "abrigo", "chaqueta", "cazadora",
    "manteau", "veste", "blouson", "doudoune",
    "übergangsjacke", "mantel", "jacke", "daunenjacke", "steppjacke",
    "cappotto", "giacca", "giubbotto", "piumino",
    "casaco", "jaqueta", "sobretudo",
    "winterjas", "tussenjas", "zomerjas", "overjas", "donsjas", "spijkerjas",
    "куртка", "пальто", "пуховик",
    "外套", "夹克", "大衣", "羽绒服",
    "コート", "ジャケット", "ダウンジャケット",
    "कोट", "जैकेट", "पफर", "ओवरकोट",
)


@dataclass(frozen=True)
class ThermalAssessment:
    raw_temp_c: float
    effective_temp_c: float
    band: str  # "warm_shorts" | "crossover" | "cool_layered" | "cold_full"
    clo_target: str
    shorts_allowed: bool
    heavy_coat_allowed: bool
    layering_need: str  # "none" | "carryable_light_layer" | "light_outerwear" | "medium_heavy_coat"
    target_season: str  # "summer" | "spring" | "autumn" | "winter"
    activity_level: str  # "high" | "casual"
    acclimatization: str  # "spring" | "autumn" | "winter" | "neutral"
    sun_wind_factor: str  # "sunny_warm" | "wind_shade_cool" | "neutral"
    guidance_summary: str
    prompt_directive: str
    commute_temp_c: float | None = None


def _safe_float(val: Any) -> float | None:
    if val is None:
        return None
    try:
        return float(val)
    except (ValueError, TypeError):
        return None


def _extract_temp_c(weather: dict[str, Any] | None) -> float | None:
    if not weather or not isinstance(weather, dict):
        return None
    temp = weather.get("temp_c")
    if temp is None:
        temp = weather.get("temperature")
    if temp is None and isinstance(weather.get("main"), dict):
        temp = weather["main"].get("temp")
    return _safe_float(temp)


def _extract_commute_temp_c(
    weather: dict[str, Any], raw_temp_c: float
) -> tuple[float | None, float | None, float | None]:
    """Return (commute_temp_c, temp_min_c, temp_max_c) using explicit morning forecast or 30% diurnal estimate."""
    morning_temp = _safe_float(weather.get("morning_temp_c"))
    temp_min = _safe_float(weather.get("temp_min_c"))
    temp_max = _safe_float(weather.get("temp_max_c"))
    if morning_temp is not None:
        return round(morning_temp, 1), temp_min, temp_max
    if temp_min is not None:
        hi = max(raw_temp_c, temp_max) if temp_max is not None else raw_temp_c
        commute = round(temp_min + 0.3 * max(0.0, hi - temp_min), 1)
        return commute, temp_min, temp_max
    return None, None, temp_max


def _detect_activity_level(occasion: str = "", user_text: str = "") -> str:
    corpus = f"{occasion} {user_text}".lower()
    if any(kw in corpus for kw in _HIGH_EXERTION_KEYWORDS):
        return "high"
    return "casual"


def _detect_acclimatization(month: int | None = None) -> str:
    m = month or datetime.now().month
    if m in (3, 4, 5):
        return "spring"
    if m in (9, 10, 11):
        return "autumn"
    if m in (12, 1, 2):
        return "winter"
    return "neutral"


def _detect_sun_wind_factor(weather: dict[str, Any], raw_temp_c: float) -> tuple[str, float]:
    """Return (factor_label, temp_shift_c) for sun vs wind/shade."""
    cond_text = " ".join([
        str(weather.get("condition") or ""),
        str(weather.get("description") or ""),
    ]).lower()

    wind_speed = weather.get("wind_speed")
    has_steady_wind = False
    if wind_speed is not None:
        try:
            # OpenWeatherMap metric wind_speed is m/s; >= 4.5 m/s (~16 km/h) is a steady breeze
            has_steady_wind = float(wind_speed) >= 4.5
        except (ValueError, TypeError):
            has_steady_wind = False

    if has_steady_wind or any(kw in cond_text for kw in _WIND_SHADE_KEYWORDS):
        # Shade or steady breeze lowers perceived temperature by 3°C to 4°C
        shift = -3.5
        feels = weather.get("feels_like_c")
        if feels is not None:
            try:
                feels_val = float(feels)
                if feels_val < raw_temp_c:
                    # Respect real feels_like_c if already colder, capped at -4°C to -3°C band
                    shift = max(-4.5, min(-3.0, feels_val - raw_temp_c))
            except (ValueError, TypeError):
                pass
        return "wind_shade_cool", shift

    if any(kw in cond_text for kw in _SUNNY_KEYWORDS):
        # Direct sunlight makes 18°C feel closer to 21–22°C
        return "sunny_warm", 3.0

    return "neutral", 0.0


def assess_thermal_comfort(
    weather: dict[str, Any] | None,
    *,
    occasion: str = "",
    user_text: str = "",
    month: int | None = None,
) -> ThermalAssessment | None:
    """Compute thermal comfort band, shorts threshold, and layering directive."""
    raw_temp_c = _extract_temp_c(weather)
    if raw_temp_c is None:
        return None

    weather = weather or {}
    activity_level = _detect_activity_level(occasion, user_text)
    acclimatization = _detect_acclimatization(month)
    sun_wind_factor, sun_wind_shift = _detect_sun_wind_factor(weather, raw_temp_c)

    # Seasonal acclimatization shift:
    # Spring tolerates cooler temps better (+1.5°C); Autumn feels brisk after summer (-1.5°C)
    season_shift = 1.5 if acclimatization == "spring" else (-1.5 if acclimatization == "autumn" else 0.0)

    day_effective_c = round(raw_temp_c + sun_wind_shift + season_shift, 1)
    commute_temp_c, temp_min_c, temp_max_c = _extract_commute_temp_c(weather, raw_temp_c)
    morning_effective_c = (
        round(commute_temp_c + min(0.0, sun_wind_shift) + season_shift, 1)
        if commute_temp_c is not None
        else None
    )

    effective_temp_c = day_effective_c
    has_chilly_morning = bool(
        morning_effective_c is not None
        and morning_effective_c <= 17.5
        and morning_effective_c < day_effective_c
    )
    if has_chilly_morning and morning_effective_c is not None:
        if morning_effective_c < 14.0 and raw_temp_c <= 22.0:
            effective_temp_c = min(day_effective_c, morning_effective_c)
        else:
            effective_temp_c = min(day_effective_c, max(14.0, morning_effective_c))

    # Determine band based on effective temperature
    if effective_temp_c > 22.0:
        band = "warm_shorts"
        clo_target = "~0.36 clo"
        layering_need = "none"
        target_season = "summer"
        heavy_coat_allowed = False
    elif effective_temp_c >= 18.0:
        band = "crossover"
        clo_target = "~0.45-0.55 clo"
        layering_need = "carryable_light_layer"
        if acclimatization == "winter" and (morning_effective_c is None or morning_effective_c < 15.0 or raw_temp_c <= 20.0):
            target_season = "winter"
        else:
            target_season = "autumn" if acclimatization == "autumn" else "spring"
        heavy_coat_allowed = False
    elif effective_temp_c >= 14.0:
        band = "cool_layered"
        clo_target = "~0.61 clo"
        layering_need = "light_outerwear"
        if acclimatization == "winter":
            target_season = "winter"
        else:
            target_season = "autumn" if acclimatization == "autumn" else "spring"
        heavy_coat_allowed = False
    else:
        band = "cold_full"
        clo_target = ">=0.61-1.0+ clo"
        layering_need = "medium_heavy_coat"
        target_season = "winter"
        heavy_coat_allowed = True

    # Shorts threshold:
    # - Casual/stationary: switch to long pants near 18-20°C; shorts allowed when effective_temp_c > 20.5°C
    #   (or >= 18°C raw when direct sun pushes perceived temp >= 21°C).
    # - High physical exertion (running/hiking/workout): shorts remain comfortable down to 10-15°C.
    if activity_level == "high":
        shorts_allowed = raw_temp_c >= 10.0 and effective_temp_c >= 10.0
    else:
        shorts_allowed = effective_temp_c >= 21.0

    # Build human-readable summary and LLM prompt directive
    factor_notes: list[str] = []
    if sun_wind_factor == "sunny_warm":
        factor_notes.append("direct sunlight (+3°C perceived warmth)")
    elif sun_wind_factor == "wind_shade_cool":
        factor_notes.append("wind/shade (-3°C to -4°C perceived cooling)")
    if acclimatization == "spring":
        factor_notes.append("spring acclimatization (higher cool tolerance)")
    elif acclimatization == "autumn":
        factor_notes.append("autumn acclimatization (18°C feels brisker after summer)")
    if activity_level == "high":
        factor_notes.append("high physical exertion (metabolic heat lowers shorts threshold to 10-15°C)")
    if has_chilly_morning and commute_temp_c is not None:
        if temp_min_c is not None and temp_max_c is not None:
            factor_notes.append(
                f"chilly morning commute (~{commute_temp_c:.0f}°C; daily range {temp_min_c:.0f}°C–{temp_max_c:.0f}°C)"
            )
        else:
            factor_notes.append(f"chilly morning commute (~{commute_temp_c:.0f}°C)")

    factors_str = "; ".join(factor_notes) if factor_notes else "standard conditions"

    if band == "warm_shorts":
        guidance_summary = (
            f"Above 22°C ({raw_temp_c:.0f}°C, effective {effective_temp_c:.0f}°C): "
            f"Shorts and short sleeves (~0.36 clo minimal insulation for heat dissipation)."
        )
    elif band == "crossover":
        if shorts_allowed:
            guidance_summary = (
                f"Crossover Zone ({raw_temp_c:.0f}°C, effective {effective_temp_c:.0f}°C): "
                f"Shorts remain viable due to {factors_str}, or pair light trousers/jeans with a T-shirt + carryable light layer."
            )
        else:
            guidance_summary = (
                f"Crossover Zone ({raw_temp_c:.0f}°C, effective {effective_temp_c:.0f}°C): "
                f"Replace shorts with light trousers or jeans, paired with a T-shirt and a carryable light layer."
            )
    elif band == "cool_layered":
        if activity_level == "high" and shorts_allowed:
            guidance_summary = (
                f"Cool Band 14-17°C ({raw_temp_c:.0f}°C, effective {effective_temp_c:.0f}°C): "
                f"Active/exertion allows athletic shorts (10-15°C+); otherwise pair long pants with light outerwear (hoodie, cardigan, light jacket)."
            )
        else:
            guidance_summary = (
                f"Cool Band 14-17°C ({raw_temp_c:.0f}°C, effective {effective_temp_c:.0f}°C): "
                f"Long pants + light outerwear (hoodie, cardigan, or light jacket; ~0.61 clo). Avoid shorts."
            )
    else:
        guidance_summary = (
            f"Cold Band <=13°C ({raw_temp_c:.0f}°C, effective {effective_temp_c:.0f}°C): "
            f"Full long outfit required: long trousers, long-sleeve shirt, and medium-to-heavy coat ({clo_target})."
        )

    is_rain = is_rainy_weather(weather)
    extra_directives: list[str] = []
    if (
        layering_need in ("light_outerwear", "medium_heavy_coat")
        or raw_temp_c <= 17.5
        or (is_rain and raw_temp_c <= 22.0)
    ):
        extra_directives.append(
            "- Outerwear / Warm Layer REQUIRED: NEVER recommend a bare short-sleeve T-shirt or "
            "sleeveless top alone — pair it with removable sleeved outerwear (coat, jacket, blazer, raincoat, windcoat, sweater, hoodie, or cardigan). "
            "ALL outerwear (including coats, sweaters, hoodies, raincoats, windcoats, jackets, formal/tailored jackets, leather/motorcycle jackets) MUST have a base shirt ('top') underneath. "
            "Full-body garments (abaya, galabiya, kurta dress, etc.) also require a shirt or warm thermal layer ('top') underneath unless made from wool or an insulating thermal material. "
            "Even if the user prefers short-sleeve shirts (worn indoors in heated/AC workspaces), ALWAYS pair the short-sleeve base top with removable outerwear for the morning commute and stepping outside. "
            "NEVER treat a sleeveless suit vest/waistcoat (ווסט/waistcoat) as warm outerwear or rain protection."
        )
    if has_chilly_morning and commute_temp_c is not None:
        extra_directives.append(
            f"- Morning commute layering: morning commute temperature is ~{commute_temp_c:.0f}°C; "
            f"dress in removable layers for the chilly morning commute even though afternoon warms to ~{raw_temp_c:.0f}°C."
        )
    if is_rain:
        extra_directives.append(
            "- Rain protection REQUIRED: prioritize rain-resistant outerwear (jacket, coat, raincoat, windbreaker) "
            "and closed weather-resistant footwear."
        )
    extra_block = ("\n" + "\n".join(extra_directives)) if extra_directives else ""

    prompt_directive = (
        f"THERMAL COMFORT & LAYERING ({clo_target} | {factors_str}):\n"
        f"- {guidance_summary}\n"
        f"- Shorts allowed: {'YES' if shorts_allowed else 'NO (use long trousers/jeans)'}. "
        f"Heavy winter coats allowed: {'YES' if heavy_coat_allowed else 'NO'}."
        f"{extra_block}"
    )

    return ThermalAssessment(
        raw_temp_c=raw_temp_c,
        effective_temp_c=effective_temp_c,
        band=band,
        clo_target=clo_target,
        shorts_allowed=shorts_allowed,
        heavy_coat_allowed=heavy_coat_allowed,
        layering_need=layering_need,
        target_season=target_season,
        activity_level=activity_level,
        acclimatization=acclimatization,
        sun_wind_factor=sun_wind_factor,
        guidance_summary=guidance_summary,
        prompt_directive=prompt_directive,
        commute_temp_c=commute_temp_c,
    )


def format_thermal_guidance(
    weather: dict[str, Any] | None,
    *,
    occasion: str = "",
    user_text: str = "",
    month: int | None = None,
) -> str:
    """Return formatted thermal comfort & layering guidance for LLM prompts, or ''."""
    assessment = assess_thermal_comfort(
        weather, occasion=occasion, user_text=user_text, month=month
    )
    return assessment.prompt_directive if assessment else ""


def _garment_blob(item: dict[str, Any]) -> str:
    fabrics = item.get("fabric_materials") or []
    fab_str = " ".join(
        str(m.get("name") if isinstance(m, dict) else m)
        for m in fabrics
        if m
    )
    return " ".join([
        str(item.get("title") or ""),
        str(item.get("name") or ""),
        str(item.get("description") or ""),
        str(item.get("category") or ""),
        str(item.get("sub_category") or ""),
        str(item.get("item_type") or ""),
        str(item.get("material") or ""),
        fab_str,
        " ".join(str(t) for t in (item.get("tags") or [])),
    ]).lower()


def is_rainy_weather(weather: dict[str, Any] | None) -> bool:
    """Return True if weather summary/condition indicates rain, drizzle, storm, or wet conditions."""
    if not weather or not isinstance(weather, dict):
        return False
    if weather.get("has_rain"):
        return True
    blob = " ".join([
        str(weather.get("condition") or ""),
        str(weather.get("description") or ""),
        str(weather.get("weather_summary") or ""),
    ]).lower()
    return any(kw in blob for kw in _RAIN_CONDITION_KEYWORDS)


def requires_thermal_layering(
    weather: dict[str, Any] | None,
    *,
    occasion: str = "",
    user_text: str = "",
    month: int | None = None,
) -> tuple[bool, ThermalAssessment | None]:
    """Return (needs_layering, assessment) when temp or rain demands outerwear or a warm mid-layer."""
    assessment = assess_thermal_comfort(
        weather, occasion=occasion, user_text=user_text, month=month
    )
    if assessment is None:
        return False, None
    needs = (
        assessment.layering_need in ("light_outerwear", "medium_heavy_coat")
        or assessment.raw_temp_c <= 17.5
        or (is_rainy_weather(weather) and assessment.raw_temp_c <= 22.0)
    )
    return needs, assessment


def is_heavy_coat_garment(item: dict[str, Any]) -> bool:
    """Detect medium-to-heavy winter coats/puffers/parkas unsuitable for warm weather."""
    text = _garment_blob(item)
    if any(kw in text for kw in _HEAVY_COAT_KEYWORDS):
        return True
    if "blazer" in text or "בלייזר" in text:
        return False
    if "coat" in text and not any(lt in text for lt in ("raincoat", "light", "linen", "waistcoat")):
        return True
    return False


_TURTLENECK_BASE_KEYWORDS = (
    "turtleneck", "turtle neck", "turtle-neck", "mock neck", "mock-neck", "mockneck",
    "roll neck", "roll-neck", "גולף", "חולצת גולף", "צווארון גולף",
    "هاي كول", "ياقة عالية", "cuello alto", "col roulé", "rollkragen", "dolcevita",
    "водолазка", "高领", "タートルネック",
)

_CHUNKY_OUTER_KNIT_MARKERS = (
    "chunky", "cable", "cable-knit", "oversized", "heavyweight", "heavy knit",
    "thick sweater", "cardigan", "hoodie", "sweatshirt", "coat", "jacket", "vest",
    "אוברסייז", "סוודר עבה", "קרדיגן", "קפוצ'ון",
)

_EXPLICIT_OVERSHIRT_KEYWORDS = (
    "overshirt", "over-shirt", "shacket", "shirt jacket", "shirt-jacket", "chore shirt",
    "חולצה עליונית", "שאקט", "قميص خارجي", "surchemise", "sobrecamisa", "hemdjacke",
)

_OPEN_MIDLAYER_SHIRT_KEYWORDS = _EXPLICIT_OVERSHIRT_KEYWORDS + (
    "flannel", "denim shirt", "chambray", "corduroy shirt", "corduroy",
    "canvas shirt", "utility shirt", "work shirt",
    "פלנל", "חולצת ג'ינס", "קורדרוי", "חולצת קורדרוי",
)


def is_fitted_turtleneck_base(item: dict[str, Any]) -> bool:
    """Return True when garment is a fitted turtleneck/mock-neck suitable as a cold-weather base layer."""
    cat_norm = str(item.get("category") or "").strip().lower().replace("-", "_").replace(" ", "_")
    if cat_norm in (
        "mid_layer", "midlayer", "middle_layer", "outer_layer", "outer_layer_/_shell",
        "outer_layer_shell", "outerwear", "שכבת_ביניים", "שכבה_חיצונית_/_מעטפת",
        "שכבה_חיצונית", "מעטפת", "עליונית", "طبقة_متوسطة", "طبقة_خارجية_/_واقية",
    ):
        return False
    blob = _garment_blob(item)
    if not any(kw in blob for kw in _TURTLENECK_BASE_KEYWORDS):
        return False
    if any(m in blob for m in _CHUNKY_OUTER_KNIT_MARKERS):
        return False
    fit_norm = str(item.get("fit") or item.get("cut") or "").strip().lower()
    if any(k in blob for k in ("sweater", "סוודר", "pullover")) and fit_norm not in (
        "fitted", "slim", "tight", "slim-fit", "slim fit"
    ) and cat_norm not in ("base_layer", "שכבת_בסיס", "طبقة_أساسية"):
        return False
    return True


def is_explicit_overshirt(item: dict[str, Any]) -> bool:
    """Return True for overshirts, shackets, shirt-jackets, and chore shirts."""
    return any(kw in _garment_blob(item) for kw in _EXPLICIT_OVERSHIRT_KEYWORDS)


def is_open_overshirt_midlayer_candidate(item: dict[str, Any]) -> bool:
    """Return True for unbuttoned flannel, denim, chambray, corduroy shirts, or overshirts eligible as open Mid Layers."""
    cat_raw = str(item.get("category") or "").strip().lower()
    if cat_raw in (
        "bottom", "bottoms", "pants", "shorts", "skirt", "footwear", "shoes",
        "accessories", "accessory", "headwear", "full body", "full_body", "dress", "dresses",
    ):
        return False
    if is_explicit_overshirt(item):
        return True
    if not any(kw in _garment_blob(item) for kw in _OPEN_MIDLAYER_SHIRT_KEYWORDS):
        return False
    return not is_sleeveless_or_short_tee(item)


def is_sweat_or_knit_layer(item: dict[str, Any]) -> bool:
    """Return True for insulating mid-layer tops: sweaters, sweatshirts, hoodies, fleeces, cardigans, knits."""
    if is_fitted_turtleneck_base(item):
        return False
    text = _garment_blob(item)
    return any(kw in text for kw in _SWEAT_OR_KNIT_KEYWORDS)


def is_warm_or_long_sleeve_top(item: dict[str, Any]) -> bool:
    """Return True if top provides arm coverage or thermal insulation (sweater/sweatshirt/hoodie/long-sleeve)."""
    if is_sweat_or_knit_layer(item):
        return True
    sub_cat = str(item.get("sub_category") or "").lower().strip()
    if sub_cat in ("t-shirt", "tshirt", "tee", "polo", "tank_top", "tank", "crop_top", "camisole", "tube_top", "sleeveless"):
        return False
    sleeve_len = str(item.get("sleeve_length") or "").lower().strip()
    if sleeve_len in ("long", "long-sleeve", "long_sleeve", "full"):
        return True
    if sleeve_len in ("short", "short-sleeve", "short_sleeve", "sleeveless", "cap"):
        return False
    text = _garment_blob(item)
    if any(kw in text for kw in _SLEEVELESS_KEYWORDS):
        return False
    return any(kw in text for kw in _WARM_TOP_KEYWORDS)


def is_sleeveless_garment(item: dict[str, Any]) -> bool:
    """Return True for sleeveless tops, tank tops, camisoles, and crop tops."""
    if is_sweat_or_knit_layer(item):
        return False
    sleeve_len = str(item.get("sleeve_length") or "").lower().strip()
    if sleeve_len == "sleeveless":
        return True
    text = _garment_blob(item)
    return any(kw in text for kw in _SLEEVELESS_KEYWORDS)


def is_sleeveless_or_short_tee(item: dict[str, Any]) -> bool:
    """Return True for bare short-sleeve tees, polos, or sleeveless tops (not sweaters/sweatshirts/long-sleeve)."""
    if is_warm_or_long_sleeve_top(item):
        return False
    sleeve_len = str(item.get("sleeve_length") or "").lower().strip()
    if sleeve_len in ("short", "short-sleeve", "short_sleeve", "sleeveless", "cap", "elbow"):
        return True
    text = _garment_blob(item)
    if any(kw in text for kw in _SLEEVELESS_KEYWORDS):
        return True
    return any(kw in text for kw in _SHORT_TEE_KEYWORDS)


def is_vest_or_waistcoat(item: dict[str, Any]) -> bool:
    """Return True if garment is a sleeveless vest, gilet, or suit waistcoat."""
    text = _garment_blob(item)
    return bool(_VEST_WORD_RE.search(text)) or any(kw in text for kw in _VEST_WAISTCOAT_KEYWORDS)


def is_insulated_puffer_vest(item: dict[str, Any]) -> bool:
    """Return True only for insulated outdoor puffer/fleece/utility vests (not suit waistcoats)."""
    if not is_vest_or_waistcoat(item):
        return False
    text = _garment_blob(item)
    dc = str(item.get("dress_code") or "").lower().strip()
    if dc in ("business", "formal", "black_tie", "black tie", "cocktail"):
        return False
    if any(kw in text for kw in _TAILORED_WAISTCOAT_KEYWORDS):
        return False
    return any(kw in text for kw in _INSULATED_VEST_KEYWORDS)


def collect_suit_group_ids(closet_items: list[dict[str, Any]] | None) -> set[str]:
    """Return all ``group_id`` values belonging to suit/blazer/formal sets."""
    suit_gids: set[str] = set()
    if not closet_items:
        return suit_gids
    for sib in closet_items:
        gid = sib.get("group_id")
        if not gid:
            continue
        sib_dc = str(sib.get("dress_code") or "").lower().strip()
        sib_txt = _garment_blob(sib)
        if sib_dc in ("business", "formal", "black_tie", "black tie") or any(
            w in sib_txt for w in ("suit", "blazer", "tuxedo", "three-piece", "three piece", "חליפה", "בלייזר", "מחויט")
        ):
            suit_gids.add(str(gid))
    return suit_gids


def is_suit_waistcoat(
    item: dict[str, Any],
    closet_items: list[dict[str, Any]] | None = None,
    suit_group_ids: set[str] | None = None,
) -> bool:
    """Return True for formal/tailored waistcoats or any non-insulated dress vest from a suit set."""
    if not is_vest_or_waistcoat(item):
        return False
    if is_insulated_puffer_vest(item):
        return False
    text = _garment_blob(item)
    dc = str(item.get("dress_code") or "").lower().strip()
    if dc in ("business", "formal", "black_tie", "black tie", "cocktail"):
        return True
    if any(kw in text for kw in _TAILORED_WAISTCOAT_KEYWORDS):
        return True
    gid = item.get("group_id")
    if gid:
        if suit_group_ids and str(gid) in suit_group_ids:
            return True
        if closet_items:
            for sib in closet_items:
                if sib.get("group_id") != gid or sib.get("id") == item.get("id"):
                    continue
                sib_dc = str(sib.get("dress_code") or "").lower().strip()
                sib_txt = _garment_blob(sib)
                if sib_dc in ("business", "formal", "black_tie", "black tie") or any(
                    w in sib_txt for w in ("suit", "blazer", "tuxedo", "חליפה", "בלייזר", "מחויט")
                ):
                    return True
    # Any plain vest/waistcoat lacking insulated puffer/fleece/utility markers provides no winter/rain shell
    return True


def is_protective_sleeved_outerwear(item: dict[str, Any]) -> bool:
    """Return True if outerwear has full sleeves/shell coverage (excludes sleeveless vests/waistcoats)."""
    return not is_vest_or_waistcoat(item)


def is_explicit_rainwear(item: dict[str, Any]) -> bool:
    """Return True for dedicated raincoats, rain jackets, waterproof/water-resistant shells."""
    if is_vest_or_waistcoat(item):
        return False
    # Do not mistake a mid-layer hoodie that happens to contain a word like jacket unless rain-specific terms appear
    text = _garment_blob(item)
    return any(kw in text for kw in _EXPLICIT_RAINWEAR_KEYWORDS)


def rainwear_priority_tier(item: dict[str, Any]) -> int:
    """Rank outerwear rain suitability: 0=explicit raincoat/waterproof, 1=wind/trench/parka/shell, 2=generic jacket/coat, 3=other."""
    if is_vest_or_waistcoat(item) or is_sweat_or_knit_layer(item):
        return 3
    if is_explicit_rainwear(item):
        return 0
    text = _garment_blob(item)
    if any(kw in text for kw in _TECHNICAL_WEATHER_SHELL_KEYWORDS):
        return 1
    if is_rain_appropriate_outerwear(item):
        return 2
    return 3


def is_rain_appropriate_outerwear(item: dict[str, Any]) -> bool:
    """Return True if garment is a protective outer shell/jacket/coat suited for rain."""
    if is_vest_or_waistcoat(item):
        return False
    text = _garment_blob(item)
    return any(kw in text for kw in _RAIN_SHELL_KEYWORDS)


_WARM_HEADWEAR_KEYWORDS = (
    "beanie", "knit hat", "knitted hat", "knit cap", "wool hat", "wool cap",
    "winter hat", "toque", "tuque", "trapper", "ushanka", "earflap", "ear flap",
    "balaclava", "bobble hat", "pom-pom", "pompom", "pom pom", "fleece hat",
    "thermal hat", "watch cap",
    "כובע גרב", "כובע צמר", "כובע חורף", "כובע סרוג", "ביני",
    "قبعة صوف", "قبعة شتوية", "بيني",
    "gorro de lana", "gorro de punto", "gorro de invierno",
    "bonnet", "bonnet en laine", "chapka",
    "mütze", "strickmütze", "wollmütze", "wintermütze", "bommelmütze",
    "berretto di lana", "berretto invernale", "zuccotto",
    "gorro", "touca", "gorro de lã",
    "muts", "wintermuts", "gebreide muts",
    "шапка", "вязаная шапка", "зимняя шапка", "ушанка", "бини",
    "毛线帽", "针织帽", "冷帽", "雷锋帽", "冬帽",
    "ニット帽", "ビーニー", "ウール帽", "冬用帽子",
    "ऊनी टोपी", "बीनी", "सर्दियों की टोपी",
)

_HEADWEAR_RE = re.compile(
    r"\b(?:hat|hats|cap|caps|flat ?cap|newsboy(?: ?cap)?|ivy ?cap|baker ?boy|gatsby|driver ?cap|peaked ?cap"
    r"|beanie|beanies|headwear|toque|tuque|balaclava|visor|snapback|fedora|beret"
    r"|bandana|bandanas|headscarf|kerchief|durag|do-rag|boonie|legionnaire"
    r"|gorro|gorros|gorra|gorras|sombrero|sombreros|bonnet|bonnets|casquette|casquettes|chapeau|chapeaux"
    r"|[\wäöüß]*mützen?|[\wäöüß]*kappen?|schiebermütze|schlägermütze|ballonmütze|hut|hüte|sonnenhut|strohhut"
    r"|cappello|cappelli|berretto|berretti|cappellino|cappellini|coppola|boina"
    r"|boné|bonés|touca|toucas|chapéu|chapéus|[\w]*muts(?:en)?|petje|baseballpet|(?<!recycled )pet|hoed|hoeden"
    r"|шапка|шапки|кепка|кепки|бейсболка|бейсболки|восьмиклинка|шляпа|шляпы|панама|бини|ушанка)\b"
    r"|כובע|כובע קסקט|קסקט|כובע בייסבול|כובע טיולים|כובע לגיונר|כובע טמבל|ביני|בנדנה|מצחיי?ה|قبعة|كاب|بيني"
    r"|帽|帽子|平顶帽|报童帽|キャップ|ハット|ハンチング|キャスケット|ニット帽|ビーニー|टोपी|कैप",
    re.IGNORECASE,
)

_SUMMER_HEADWEAR_RE = re.compile(
    r"\b(?:baseball|snapback|trucker|visor|sun ?hat|straw hat|panama|bucket hat|cap|caps"
    r"|bandana|bandanas|headscarf|kerchief|durag|do-rag|boonie|safari hat|hiking hat|legionnaire|sun-protection|sun protection"
    r"|gorra(?: de béisbol| de beisbol)?|sombrero de sol|casquette|chapeau de soleil|chapeau de paille"
    r"|baseballkappe|basecap|sonnenhut|schildmütze|cappellino|cappello de?i? paglia"
    r"|boné|chapéu de sol|baseballpet|zonnehoed|бейсболка|кепка|панама)\b"
    r"|מצחיי?ה|כובע שמש|כובע קש|כובע טיולים|הגנה משמש|כובע לגיונר|כובע טמבל|בנדנה|كاب|قبعة بيسبول|قبعة شمس"
    r"|棒球帽|鸭舌帽|遮阳帽|草帽|ベースボールキャップ|キャップ|サンバイザー|麦わら帽子|बेसबॉल कैप|धूप की टोपी",
    re.IGNORECASE,
)

_STYLE_WINTER_CAP_RE = re.compile(
    r"\b(?:baseball(?: ?cap)?|dad ?cap|snapback|flat ?cap|newsboy(?: ?cap)?|ivy ?cap|baker ?boy|gatsby|driver ?cap|peaked ?cap"
    r"|cap|caps|gorra(?: de b[eé]isbol)?|casquette(?: plate)?|boina"
    r"|baseballkappe|basecap|schildmütze|schiebermütze|schlägermütze|ballonmütze"
    r"|cappellino|coppola|boné|baseballpet|petje|бейсболка|кепка|восьмиклинка)\b"
    r"|כובע מצחייה|מצחיי?ה|כובע בייסבול|כובע קסקט|קסקט|كاب|قبعة بيسبول"
    r"|棒球帽|鸭舌帽|报童帽|平顶帽|ベースボールキャップ|ハンチング|キャスケット|बेसबॉल कैप",
    re.IGNORECASE,
)

_SUMMER_ONLY_CAP_MARKERS = (
    "mesh", "sun hat", "sun-protection", "sun protection", "straw", "trucker",
    "visor", "legionnaire", "boonie", "safari hat", "hiking hat", "bucket hat",
    "panama", "bandana", "headscarf", "kerchief", "durag", "do-rag",
    "שמש", "קש", "טיולים", "הגנה משמש", "לגיונר", "טמבל", "בנדנה",
)


def is_headwear(item: dict[str, Any]) -> bool:
    """Return True if accessory item is headwear (cap, beanie, hat, visor)."""
    return bool(_HEADWEAR_RE.search(_garment_blob(item)))


def is_warm_headwear(item: dict[str, Any]) -> bool:
    """Return True for cold-weather insulating hats (beanie, wool/knit hat, trapper, wool newsboy/flat cap)."""
    if not is_headwear(item):
        return False
    blob = _garment_blob(item)
    if any(k in blob for k in _WARM_HEADWEAR_KEYWORDS):
        return True
    if _is_winter_season_item(item) and any(
        m in blob for m in ("wool", "cashmere", "fleece", "merino", "alpaca", "צמר", "פליז", "קשמיר", "صوف", "lana", "laine", "wolle", "шерсть", "羊毛", "ウール", "ऊन")
    ) and not any(s in blob for s in ("mesh", "sun hat", "sun-protection", "straw", "trucker", "visor", "legionnaire")):
        return True
    return False


def is_winter_style_cap(item: dict[str, Any]) -> bool:
    """Return True for baseball caps, flat caps, or newsboy caps with 'winter' listed in ItemDetails seasons."""
    if not is_headwear(item) or not _is_winter_season_item(item):
        return False
    blob = _garment_blob(item)
    if any(s in blob for s in _SUMMER_ONLY_CAP_MARKERS):
        return False
    return bool(_STYLE_WINTER_CAP_RE.search(blob))


def is_winter_eligible_headwear(item: dict[str, Any]) -> bool:
    """Return True for cold-weather insulating hats OR style caps (baseball/flat/newsboy) tagged with 'winter'."""
    return is_warm_headwear(item) or is_winter_style_cap(item)


def is_summer_headwear(item: dict[str, Any]) -> bool:
    """Return True for warm-weather caps/hats (baseball cap, snapback, sun hat, visor)."""
    return is_headwear(item) and not is_warm_headwear(item) and bool(_SUMMER_HEADWEAR_RE.search(_garment_blob(item)))


def is_non_warm_headwear(item: dict[str, Any]) -> bool:
    """Return True for headwear disallowed in cold weather (excludes insulating hats and winter-season baseball/flat/newsboy caps)."""
    return is_headwear(item) and not is_winter_eligible_headwear(item)


def needs_warm_headwear(assessment: ThermalAssessment | None, *, is_rain: bool = False) -> bool:
    """Return True when cold/winter or cool-rain weather calls for a warm hat instead of a baseball/sun cap."""
    if assessment is None:
        return False
    return (
        assessment.band == "cold_full"
        or (assessment.target_season == "winter" and assessment.effective_temp_c < 17.5)
        or (assessment.commute_temp_c is not None and assessment.commute_temp_c < 14.0)
        or (is_rain and assessment.effective_temp_c <= 16.0)
    )


def is_midlayer_outerwear(item: dict[str, Any]) -> bool:
    """Return True for insulating mid-layers (hoodie, sweatshirt, sweater, cardigan, insulated vest, overshirt)."""
    cat_norm = str(item.get("category") or "").strip().lower().replace("-", "_").replace(" ", "_")
    if cat_norm in ("mid_layer", "midlayer", "middle_layer", "שכבת_ביניים", "طبقة_متوسطة"):
        return True
    return is_sweat_or_knit_layer(item) or is_insulated_puffer_vest(item) or is_explicit_overshirt(item)


def is_weather_shell_outerwear(item: dict[str, Any]) -> bool:
    """Return True for sleeved protective outer shells (rain jacket, coat, windbreaker, jacket)."""
    return (
        is_protective_sleeved_outerwear(item)
        and not is_sweat_or_knit_layer(item)
        and (is_rain_appropriate_outerwear(item) or is_heavy_coat_garment(item))
    )


def needs_outer_shell(assessment: ThermalAssessment | None, *, is_rain: bool) -> bool:
    """Return True when weather requires an outer weather shell (rain or cold_full)."""
    return assessment is not None and (is_rain or assessment.band == "cold_full")


def _is_slim_outer_fit(item: dict[str, Any]) -> bool:
    fit_val = str(item.get("fit") or "").lower().strip()
    if fit_val in ("slim", "tight", "fitted", "skinny"):
        return True
    return "slim fit" in _garment_blob(item)


_SEASON_TOKEN_MAP: dict[str, str] = {
    "spring": "spring", "אביב": "spring", "ربيع": "spring", "primavera": "spring", "printemps": "spring",
    "frühling": "spring", "lente": "spring", "весна": "spring", "春": "spring", "春季": "spring", "वसंत": "spring",
    "summer": "summer", "קיץ": "summer", "صيف": "summer", "verano": "summer", "été": "summer",
    "sommer": "summer", "estate": "summer", "verão": "summer", "zomer": "summer", "лето": "summer",
    "夏": "summer", "夏季": "summer", "गर्मी": "summer",
    "fall": "fall", "autumn": "fall", "סתיו": "fall", "خريف": "fall", "otoño": "fall", "automne": "fall",
    "herbst": "fall", "autunno": "fall", "outono": "fall", "herfst": "fall", "осень": "fall",
    "秋": "fall", "秋季": "fall", "शरद": "fall",
    "winter": "winter", "חורף": "winter", "شتاء": "winter", "invierno": "winter", "hiver": "winter",
    "inverno": "winter", "зима": "winter", "冬": "winter", "冬季": "winter", "सर्दी": "winter", "सर्दियों": "winter",
    "all": "all", "all-season": "all", "all_season": "all", "כל העונות": "all", "كل الفصول": "all",
}

_OUTERWEAR_GARMENT_KEYWORDS = (
    "coat", "raincoat", "windcoat", "windbreaker", "jacket", "blazer", "parka", "trench", "overcoat",
    "anorak", "puffer", "biker jacket", "moto jacket", "motorcycle jacket", "leather jacket", "denim jacket",
    "bomber", "poncho", "cape", "sherwani", "achkan", "bandhgala", "nehru jacket", "bisht",
    "מעיל", "ז'קט", "ג'קט", "בלייזר", "מקטורן", "עליונית", "שכמייה", "פונצ'ו",
    "معطف", "جاكيت", "سترة", "بليزر",
    "abrigo", "chaqueta", "cazadora", "chamarra", "impermeable", "cortavientos",
    "manteau", "veste", "blouson", "imperméable", "coupe-vent",
    "mantel", "jacke", "regenmantel", "windjacke", "lederjacke",
    "cappotto", "giacca", "impermeabile", "giubbotto",
    "casaco", "jaqueta", "corta-vento",
    "jas", "regenjas", "windjack",
    "пальто", "куртка", "плащ", "ветровка", "пиджак",
    "大衣", "外套", "夹克", "风衣", "雨衣", "西装外套",
    "コート", "ジャケット", "ウインドブレーカー", "レインコート", "ブレザー",
    "कोट", "जैकेट", "ब्लेज़र", "रेनकोट",
)

_OPEN_SUMMER_FOOTWEAR_KEYWORDS = (
    "sandal", "sandals", "flip-flop", "flip flop", "slides", "slide sandal", "thong sandal", "espadrille",
    "סנדל", "סנדלים", "כפכף", "כפכפים",
    "صندل", "شبشب",
    "sandalia", "chancla",
    "sandale", "tong",
    "sandalen", "badelatschen",
    "sandalo", "sandali", "ciabatte",
    "sandália", "chinelo",
    "sandaal",
    "сандалии", "шлепанцы", "сланцы",
    "凉鞋", "拖鞋",
    "サンダル", "ビーチサンダル",
    "सैंडल", "चप्पल",
)

_THERMAL_INSULATING_MATERIALS = (
    "wool", "merino", "cashmere", "alpaca", "mohair", "angora", "fleece", "sherpa", "boiled wool", "thermal", "heavy knit",
    "צמר", "מרינו", "קשמיר", "אלפקה", "פליז", "תרמי",
    "صوف", "كشمير", "ميرينو",
    "lana", "cachemira", "polar",
    "laine", "cachemire", "polaire",
    "wolle", "kaschmir", "schurwolle",
    "шерсть", "кашемир", "флис",
    "羊毛", "羊绒", "美利奴", "抓绒",
    "ウール", "カシミヤ", "フリース",
    "ऊन", "कश्मीरी",
)

_TRADITIONAL_FULLBODY_KEYWORDS = (
    "abaya", "galabiya", "jalabiya", "galabeya", "djellaba", "kaftan", "caftan",
    "thobe", "thawb", "kandura", "dishdasha", "kurta dress", "kurta", "kimono", "hanbok", "agbada",
    "עבאיה", "גלבייה", "ג'לביה", "ג'לאביה", "כפתן", "קפטן", "ת'וב", "דשדאשה", "קורטה", "קימונו",
    "عباية", "عبايه", "جلابية", "جلابيه", "جلابة", "قفطان", "ثوب", "كندورة", "دشداشة",
    "अबाया", "काफ्तान", "कुर्ता",
)


def normalize_item_seasons(item: dict[str, Any]) -> set[str]:
    """Normalize an item's season list across all 13 DressApp languages to {'spring','summer','fall','winter','all'}."""
    seasons = item.get("season") if item.get("season") is not None else item.get("seasons")
    if isinstance(seasons, str):
        seasons = [seasons]
    out: set[str] = set()
    for raw_s in (seasons or []):
        tok = str(raw_s or "").lower().strip()
        if not tok:
            continue
        mapped = _SEASON_TOKEN_MAP.get(tok)
        if mapped:
            out.add(mapped)
    return out


def _is_winter_season_item(item: dict[str, Any]) -> bool:
    return "winter" in normalize_item_seasons(item)


def is_outer_or_midlayer_garment(item: dict[str, Any]) -> bool:
    """Return True for ANY outerwear or sweater/hoodie layer (coats, sweaters, hoodies, raincoats, windcoats, jackets, blazers, vests).

    All such garments belong in role='outerwear' and strictly require a base shirt ('top') underneath,
    even if a legacy DB record stored category='Top'.
    """
    cat_raw = str(item.get("category") or "").lower().strip()
    if cat_raw in ("bottom", "bottoms", "pants", "shorts", "skirt", "footwear", "shoes", "accessories", "accessory", "headwear", "full body", "full_body", "dress", "dresses"):
        return False
    sub_raw = str(item.get("sub_category") or "").lower().strip()
    itype_raw = str(item.get("item_type") or "").lower().strip()
    if any(b in f"{sub_raw} {itype_raw}" for b in ("sweatpant", "jogger", "track pant", "טרנינג", "מכנס")):
        return False
    if cat_raw in (
        "outerwear",
        "mid layer", "mid_layer", "mid-layer",
        "outer layer", "outer_layer", "outer-layer",
        "outer layer / shell", "outer_layer_/_shell", "shell", "shell layer",
        "שכבת ביניים", "שכבה חיצונית / מעטפת", "שכבה חיצונית", "מעטפת",
        "طبقة متوسطة", "طبقة خارجية / واقية",
    ):
        return True
    if is_sweat_or_knit_layer(item) or is_vest_or_waistcoat(item) or is_explicit_overshirt(item):
        return True
    text = " ".join([
        str(item.get("title") or ""),
        str(item.get("name") or ""),
        sub_raw,
        itype_raw,
    ]).lower()
    if any(t in text for t in ("t-shirt", "tshirt", "חולצת טי", "טי-שירט", "polo", "פולו", "kurta", "קורטה", "tunic", "טוניקה")):
        return False
    return any(kw in text for kw in _OUTERWEAR_GARMENT_KEYWORDS)


_TRUE_BASE_TOP_CATEGORIES = frozenset({
    "top", "tops", "base layer", "base_layer", "base-layer", "shirt", "shirts", "blouse", "blouses",
    "t-shirt", "t-shirts", "polo", "underwear", "kurta", "tunic",
    "חולצה", "חולצות", "חלק עליון", "שכבת בסיס", "قميص", "بلوزة", "طبقة أساسية",
})

_TRUE_BASE_TOP_HINT_KEYWORDS = (
    "shirt", "t-shirt", "tshirt", "tee", "blouse", "polo", "camisole", "tank",
    "button-down", "button down", "oxford", "henley", "undershirt", "thermal top", "base layer",
    "turtleneck", "mock neck", "mock-neck", "roll neck",
    "kurta", "kurti", "tunic", "guayabera",
    "חולצה", "חולצת", "טי-שירט", "פולו", "גופייה", "גופיה", "מכופתרת", "טוניקה", "קורטה", "גולף", "חולצת גולף",
    "قميص", "بلوزة", "تي شيرت", "بولو", "تونيك",
    "camisa", "camiseta", "blusa", "chemise", "t-shirt", "hemd",
    "camicia", "maglietta", "overhemd", "рубашка", "футболка", "блузка", "водолазка",
    "衬衫", "T恤", "恤", "シャツ", "ブラウス", "शर्ट", "टी-शर्ट", "कुर्ता",
)


def is_true_base_top(item: dict[str, Any]) -> bool:
    """Return True ONLY for next-to-skin base tops (shirts, T-shirts, polos, blouses, thermal undershirts, kurtas/tunics) — never outerwear, sweaters, hoodies, bottoms, shoes, dresses, or accessories."""
    cat_raw = str(item.get("category") or "").lower().strip()
    if cat_raw:
        if cat_raw not in _TRUE_BASE_TOP_CATEGORIES:
            return False
    else:
        text = " ".join([
            str(item.get("title") or ""),
            str(item.get("name") or ""),
            str(item.get("sub_category") or ""),
            str(item.get("item_type") or ""),
        ]).lower()
        if not any(kw in text for kw in _TRUE_BASE_TOP_HINT_KEYWORDS):
            return False
    return not is_outer_or_midlayer_garment(item)


def is_thermally_self_insulating_fullbody(item: dict[str, Any]) -> bool:
    """Return True when a full-body garment is made of wool, cashmere, fleece, or similar thermal fabric."""
    blob = _garment_blob(item)
    return any(mat in blob for mat in _THERMAL_INSULATING_MATERIALS)


def is_traditional_fullbody_garment(item: dict[str, Any]) -> bool:
    """Return True for abaya, galabiya, kurta dress, kaftan, thobe, djellaba, kimono, etc."""
    blob = _garment_blob(item)
    return any(kw in blob for kw in _TRADITIONAL_FULLBODY_KEYWORDS)


def fullbody_requires_base_layer(
    item: dict[str, Any],
    assessment: ThermalAssessment | None = None,
    *,
    is_rain: bool = False,
) -> bool:
    """Return True when a full-body garment requires a base shirt / warm thermal layer underneath.

    Abayas, galabiyas, kurta dresses, kaftans, and thobes require a shirt/thermal base layer unless
    made from wool or an insulating thermal material; other non-wool dresses also require a thermal
    base layer in cool/cold/winter/rainy conditions.
    """
    if is_thermally_self_insulating_fullbody(item):
        return False
    if is_traditional_fullbody_garment(item):
        return True
    if assessment is not None and (
        assessment.band in ("cold_full", "cool_layered")
        or assessment.target_season == "winter"
        or is_rain
    ):
        return True
    return False


def is_open_summer_footwear(item: dict[str, Any]) -> bool:
    """Return True for sandals, slides, flip-flops, and open summer shoes unsuitable for cold/rain/winter."""
    text = _garment_blob(item)
    return any(kw in text for kw in _OPEN_SUMMER_FOOTWEAR_KEYWORDS)


def is_item_seasonally_allowed(
    item: dict[str, Any],
    target_season: str | None,
    assessment: ThermalAssessment | None,
    *,
    is_rain: bool = False,
    is_shorts: bool = False,
) -> bool:
    """Strict zero-exception seasonal & thermal gate for candidate selection and post-LLM guardrails."""
    t_season = _SEASON_TOKEN_MAP.get(str(target_season or "").lower().strip(), str(target_season or "").lower().strip())
    is_winter_ctx = t_season == "winter" or (assessment is not None and assessment.band == "cold_full")
    is_hot_ctx = (assessment is not None and assessment.band == "warm_shorts") or (
        t_season == "summer" and (assessment is None or assessment.effective_temp_c > 20.0)
    )

    # 1. Shorts & Capris / 3/4 pants: strictly banned when shorts_allowed is False or in winter
    if is_shorts and (is_winter_ctx or (assessment is not None and not assessment.shorts_allowed)):
        return False

    # 2. Open sandals / flip-flops / slides: strictly banned in winter, rain, or < 18°C
    if is_open_summer_footwear(item) and (
        is_winter_ctx or is_rain or (assessment is not None and assessment.effective_temp_c < 18.0)
    ):
        return False

    # 3. Summer / non-warm hats (baseball caps, trucker caps, sun hats, visors, bandanas): strictly banned in cold/winter/cool-rain
    if is_headwear(item):
        if (is_winter_ctx or needs_warm_headwear(assessment, is_rain=is_rain)) and is_non_warm_headwear(item):
            return False
        if is_hot_ctx and is_warm_headwear(item):
            return False

    # 4. Heavy winter coats & sweaters/hoodies: strictly banned in hot summer weather (>22°C)
    if is_hot_ctx and (is_heavy_coat_garment(item) or is_sweat_or_knit_layer(item)):
        return False

    # 5. Sleeveless / tank tops: banned in cold/winter (unless high-exertion sport)
    if is_sleeveless_garment(item) and is_winter_ctx and (assessment is None or assessment.activity_level != "high"):
        return False

    # 6. Explicit Item Details season metadata: if item explicitly lists seasons (without 'all'), target_season MUST match!
    norm_seasons = normalize_item_seasons(item)
    if norm_seasons and "all" not in norm_seasons and t_season in ("spring", "summer", "fall", "winter"):
        if t_season not in norm_seasons:
            return False

    return True


def pick_complementary_layer(
    existing_outerwear: list[dict[str, Any]],
    top_doc: dict[str, Any] | None,
    candidates: list[dict[str, Any]],
    assessment: ThermalAssessment | None,
    *,
    is_rain: bool,
) -> dict[str, Any] | None:
    """Pick a second outerwear layer (mid-layer + outer shell) when rain/cold needs it and 1 outerwear exists."""
    if not needs_outer_shell(assessment, is_rain=is_rain) or len(existing_outerwear) != 1:
        return None
    assert assessment is not None
    cur = existing_outerwear[0]
    pool = [
        c for c in candidates
        if c.get("id") and c.get("id") != cur.get("id")
        and (not is_vest_or_waistcoat(c) or is_insulated_puffer_vest(c))
    ]
    if is_midlayer_outerwear(cur):
        shells = [c for c in pool if is_weather_shell_outerwear(c)]
        if not assessment.heavy_coat_allowed:
            light = [c for c in shells if not is_heavy_coat_garment(c)]
            if light:
                shells = light
        shells.sort(
            key=lambda c: (
                rainwear_priority_tier(c) if is_rain else 0,
                1 if _is_slim_outer_fit(c) else 0,
                0 if (assessment.band == "cold_full" and (is_heavy_coat_garment(c) or _is_winter_season_item(c))) else 1,
                max(0, int(c.get("wear_count") or 0)),
            )
        )
        return shells[0] if shells else None
    if assessment.band == "cold_full" and is_weather_shell_outerwear(cur) and not (top_doc and is_sweat_or_knit_layer(top_doc)):
        mids = [c for c in pool if is_midlayer_outerwear(c)]
        mids.sort(key=lambda c: max(0, int(c.get("wear_count") or 0)))
        return mids[0] if mids else None
    return None


def augment_tagged_outerwear_for_weather(
    tagged: list[dict[str, Any]],
    all_outerwear: list[dict[str, Any]],
    assessment: ThermalAssessment | None,
    *,
    is_rain: bool,
) -> list[dict[str, Any]]:
    """Preserve weather-shell outerwear under strict tag filters when rain/cold lacks a tagged shell for a dress code."""
    if not tagged or not needs_outer_shell(assessment, is_rain=is_rain):
        return tagged
    tagged_shell_dcs = {
        str(i.get("dress_code") or "").strip().lower().replace("-", "_")
        for i in tagged
        if is_weather_shell_outerwear(i)
    }
    tagged_rain_dcs = {
        str(i.get("dress_code") or "").strip().lower().replace("-", "_")
        for i in tagged
        if is_explicit_rainwear(i)
    }
    ids = {i.get("id") for i in tagged}
    extra_shells = []
    for i in all_outerwear:
        if i.get("id") in ids:
            continue
        dc = str(i.get("dress_code") or "").strip().lower().replace("-", "_")
        if is_rain and is_explicit_rainwear(i) and (not tagged_rain_dcs or dc not in tagged_rain_dcs):
            extra_shells.append(i)
        elif is_weather_shell_outerwear(i) and (not tagged_shell_dcs or dc not in tagged_shell_dcs):
            extra_shells.append(i)
    return [*tagged, *extra_shells] if extra_shells else tagged


def augment_accessories_for_weather(
    tagged: list[dict[str, Any]],
    all_accessories: list[dict[str, Any]],
    assessment: ThermalAssessment | None,
    *,
    is_rain: bool,
) -> list[dict[str, Any]]:
    """Include untagged winter-eligible headwear when cold/rain needs headwear and none is tagged."""
    if not needs_warm_headwear(assessment, is_rain=is_rain) or any(is_winter_eligible_headwear(i) for i in tagged):
        return list(tagged)
    ids = {i.get("id") for i in tagged}
    return [*tagged, *[i for i in all_accessories if i.get("id") not in ids and is_winter_eligible_headwear(i)]]


def score_item_thermal_preference(
    item: dict[str, Any],
    item_cat: str,
    thermal_assessment: ThermalAssessment | None,
    *,
    needs_layering: bool,
    is_rain: bool,
    is_shorts: bool = False,
) -> tuple[int, int]:
    """Return ``(thermal_penalty, thermal_fit_bonus)`` for ranking closet candidates."""
    if thermal_assessment is None:
        return 0, 0
    if item_cat in ("accessory", "headwear") and is_headwear(item):
        if needs_warm_headwear(thermal_assessment, is_rain=is_rain):
            if is_non_warm_headwear(item):
                return 500, 0
            if is_winter_eligible_headwear(item):
                return 0, 40
        elif thermal_assessment.band == "warm_shorts" and is_warm_headwear(item):
            return 500, 0
        return 0, 0
    if not thermal_assessment.shorts_allowed and is_shorts:
        return 800, 0
    if not thermal_assessment.heavy_coat_allowed and is_heavy_coat_garment(item):
        return 800, 0
    if needs_layering:
        if item_cat == "top":
            if is_sleeveless_garment(item) and thermal_assessment.activity_level != "high":
                return 600, 0
            if is_sweat_or_knit_layer(item):
                return 0, 40
            if is_warm_or_long_sleeve_top(item):
                return 0, 25
        elif item_cat == "outerwear":
            if is_suit_waistcoat(item) or (is_rain and is_vest_or_waistcoat(item)):
                return 750, 0
            if is_vest_or_waistcoat(item):
                return 250, 0
            return 0, (35 if (is_rain and is_rain_appropriate_outerwear(item)) else 15)
    return 0, 0


def augment_tagged_tops_for_layering(
    tagged_tops: list[dict[str, Any]],
    all_tops: list[dict[str, Any]],
    *,
    has_outerwear: bool,
    needs_layering: bool,
) -> list[dict[str, Any]]:
    """Preserve base shirts (or warm long-sleeve tops when outerwear is absent) under strict tag filters."""
    base_tagged = [it for it in tagged_tops if is_true_base_top(it)]
    if not base_tagged:
        untagged_base = [it for it in all_tops if is_true_base_top(it)]
        if untagged_base:
            return untagged_base
    if not (needs_layering and not has_outerwear and tagged_tops):
        return tagged_tops
    if any(is_warm_or_long_sleeve_top(it) and is_true_base_top(it) for it in tagged_tops):
        return tagged_tops
    tagged_ids = {it.get("id") for it in tagged_tops}
    untagged_warm = [
        it for it in all_tops
        if it.get("id") not in tagged_ids and is_true_base_top(it) and is_warm_or_long_sleeve_top(it)
    ]
    return [*tagged_tops, *untagged_warm] if untagged_warm else tagged_tops

