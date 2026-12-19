"""Pure, I/O-free Suitcase Closet Pool Selection, Outfit Curation & Multi-Day Expansion.

Unifies the deterministic Suitcase styling pipeline so curated and expanded outfits
respect destination weather, occasion, style preferences, layering rules, and aesthetic
harmony without conflicts or avoidable `Needs Attention` warnings.

Imports zero database (`motor`/`pymongo`/`app.db`), HTTP (`fastapi`), or LLM modules
so unit tests run cleanly in isolation.
"""
from __future__ import annotations

import copy
from datetime import datetime, timedelta
from typing import Any

from app.services.garment_scoring import (
    _effective_garment_role,
    calculate_garment_style_score,
    is_shorts_garment,
    norm_category,
)
from app.services.outfit_aesthetics import (
    evaluate_outfit_aesthetics,
    is_outer_or_midlayer_garment,
    is_true_base_top,
    repair_outfit_aesthetics,
)
from app.services.outfit_assembler import (
    assemble_deterministic_outfit,
    sort_outfit_items_anatomically,
)
from app.services.thermal_comfort import (
    is_item_seasonally_allowed,
    is_rainy_weather,
    requires_thermal_layering,
    score_item_thermal_preference,
)

_WEATHER_CONTEXT_KEYS = (
    "temp_c",
    "feels_like_c",
    "condition",
    "description",
    "humidity",
    "wind_kph",
    "precip_mm",
    "summary",
    "forecast_next_24h",
)

_FORMAL_CUES = (
    "gala",
    "wedding",
    "black tie",
    "festive dinner",
    "formal",
    "cocktail",
    "ceremony",
    "חתונה",
    "גאלה",
    "חגיגית",
    "פורמלי",
)
_SMART_CASUAL_CUES = (
    "dinner",
    "restaurant",
    "date",
    "theater",
    "theatre",
    "opera",
    "concert",
    "family dinner",
    "ארוחת ערב",
    "מסעדה",
    "דייט",
    "תיאטרון",
    "קונצרט",
)
_BUSINESS_CUES = (
    "business",
    "meeting",
    "conference",
    "office",
    "summit",
    "presentation",
    "interview",
    "עסקים",
    "פגישה",
    "כנס",
    "משרד",
)
_ACTIVE_CUES = (
    "hike",
    "hiking",
    "trek",
    "trekking",
    "gym",
    "sport",
    "cycling",
    "running",
    "workout",
    "trail",
    "טיול שטח",
    "טרק",
    "טרקים",
    "ספורט",
    "ריצה",
    "רכיבה",
)
_BEACH_CUES = ("beach", "pool", "swim", "seaside", "resort", "חוף", "ים", "בריכה")

_POOL_METADATA_FIELDS = (
    ("sub_category", 32),
    ("item_type", 28),
    ("material", 25),
    ("pattern", 24),
    ("fit", 20),
    ("formality", 20),
    ("dress_code", 20),
    ("style", 24),
    ("warmth", 16),
)


def normalize_suitcase_item_role(raw_role: str | None) -> str:
    """Normalize arbitrary role synonyms into canonical Suitcase taxonomy roles."""
    r = (raw_role or "").lower().strip()
    if r in (
        "top",
        "tops",
        "shirt",
        "blouse",
        "t-shirt",
        "tee",
        "sweater",
        "hoodie",
        "tunic",
        "polo",
        "tank",
        "knitwear",
    ):
        return "top"
    if r in (
        "bottom",
        "bottoms",
        "pants",
        "trousers",
        "jeans",
        "shorts",
        "skirt",
        "chinos",
        "slacks",
        "leggings",
    ):
        return "bottom"
    if r in ("dress", "dresses", "one-piece", "jumpsuit", "robe", "gown"):
        return "dress"
    if r in (
        "outerwear",
        "jacket",
        "coat",
        "blazer",
        "cardigan",
        "trench",
        "vest",
        "waistcoat",
        "parka",
        "midlayer",
        "mid_layer",
    ):
        return "outerwear"
    if r in (
        "shoes",
        "footwear",
        "sneakers",
        "boots",
        "loafers",
        "sandals",
        "heels",
        "shoe",
        "slippers",
    ):
        return "shoes"
    if r in (
        "accessory",
        "accessories",
        "belt",
        "hat",
        "cap",
        "bag",
        "handbag",
        "scarf",
        "jewelry",
        "glasses",
        "sunglasses",
        "headwear",
    ):
        return "accessory"
    return r or "accessory"


def sanitize_weather_context(weather_ctx: dict[str, Any] | None) -> dict[str, Any] | None:
    """Return a compact, JSON-safe subset of weather data for API persistence & UI sync."""
    if not isinstance(weather_ctx, dict) or not weather_ctx:
        return None
    sanitized: dict[str, Any] = {}
    for key in _WEATHER_CONTEXT_KEYS:
        val = weather_ctx.get(key)
        if val is not None and val != "":
            sanitized[key] = val
    return sanitized or None


def infer_suitcase_outfit_occasion(
    outfit: dict[str, Any],
    *,
    purpose: str | None = None,
    preferred_style: str | None = None,
    events: list[dict[str, Any]] | None = None,
) -> str:
    """Infer the best evaluation occasion for a single Suitcase outfit."""
    explicit = str(outfit.get("occasion") or "").strip().lower()
    if explicit and explicit not in ("daily", "travel", "vacation", "trip"):
        return explicit

    outfit_date = str(outfit.get("date") or "").strip()[:10]
    event_titles: list[str] = []
    if events and isinstance(events, list):
        for ev in events:
            if not isinstance(ev, dict):
                continue
            ev_start = str(ev.get("start") or ev.get("date") or "").strip()[:10]
            if not outfit_date or not ev_start or ev_start == outfit_date:
                title = str(ev.get("title") or ev.get("summary") or "").strip()
                if title:
                    event_titles.append(title)

    corpus = " ".join(
        [
            str(outfit.get("outfit_name") or ""),
            str(outfit.get("reasoning") or ""),
            " ".join(event_titles),
        ]
    ).lower()

    if any(cue in corpus for cue in _FORMAL_CUES):
        return "formal"
    if any(cue in corpus for cue in _BUSINESS_CUES):
        return "business"
    if any(cue in corpus for cue in _ACTIVE_CUES):
        return "active"
    if any(cue in corpus for cue in _BEACH_CUES):
        return "beach"

    time_to_wear = str(outfit.get("time_to_wear") or "").lower().strip()
    if any(cue in corpus for cue in _SMART_CASUAL_CUES) or time_to_wear == "evening":
        return "smart_casual"

    pref_low = str(preferred_style or "").strip().lower()
    if pref_low:
        if any(cue in pref_low for cue in _FORMAL_CUES):
            return "formal"
        if any(cue in pref_low for cue in _BUSINESS_CUES):
            return "business"
        if any(cue in pref_low for cue in _ACTIVE_CUES):
            return "active"
        if "smart" in pref_low:
            return "smart_casual"
        return pref_low

    purp_low = str(purpose or "").strip().lower()
    if purp_low:
        if any(cue in purp_low for cue in _BUSINESS_CUES):
            return "business"
        if any(cue in purp_low for cue in _FORMAL_CUES):
            return "formal"
        if any(cue in purp_low for cue in _ACTIVE_CUES):
            return "active"
        if any(cue in purp_low for cue in _BEACH_CUES):
            return "beach"
        if purp_low in ("vacation", "travel", "trip", "holiday", "city break", "sightseeing"):
            return "casual"
        return purp_low

    return "casual"


def resolve_suitcase_item_role(
    c_item: dict[str, Any],
    explicit_role: str | None = None,
    fallback_role: str = "top",
) -> str:
    """Resolve canonical Suitcase piece role, honoring explicit/repaired outerwear roles."""
    exp_raw = str(explicit_role or c_item.get("role") or "").strip().lower()
    exp_norm = normalize_suitcase_item_role(exp_raw) if exp_raw else ""

    # Preserve repaired/explicit outerwear placement so mid-layer hoodies/cardigans
    # are never demoted back to 'top' alongside a base shirt.
    if exp_norm == "outerwear":
        return "outerwear"

    eff_role = _effective_garment_role(c_item)
    if eff_role:
        eff_norm = normalize_suitcase_item_role(eff_role)
        if exp_norm == "top" and eff_norm == "outerwear":
            return "outerwear"
        if eff_norm in ("top", "bottom", "outerwear", "shoes", "dress", "accessory"):
            return eff_norm

    if exp_norm:
        return exp_norm

    cat_norm = norm_category(c_item.get("category"))
    if cat_norm:
        return normalize_suitcase_item_role(cat_norm)

    return normalize_suitcase_item_role(fallback_role)


def to_suitcase_item(
    c_item: dict[str, Any],
    *,
    explicit_role: str | None = None,
    fallback_role: str = "top",
) -> dict[str, Any]:
    """Convert a closet/repaired garment dict into the canonical Suitcase outfit piece shape."""
    role = resolve_suitcase_item_role(c_item, explicit_role=explicit_role, fallback_role=fallback_role)
    return {
        "role": role,
        "description": c_item.get("title") or c_item.get("name") or role,
        "closet_item_id": c_item["id"],
        "status": "closet",
        "thumbnail_data_url": c_item.get("thumbnail_data_url"),
        "reconstructed_image_url": c_item.get("reconstructed_image_url"),
        "clean_image_url": c_item.get("clean_image_url"),
        "segmented_image_url": c_item.get("segmented_image_url"),
        "original_image_url": c_item.get("original_image_url"),
    }


def _to_packing_entry(c_item: dict[str, Any], *, checked: bool = False) -> dict[str, Any]:
    return {
        "id": c_item["id"],
        "title": c_item.get("title") or c_item.get("name") or "Closet item",
        "category": c_item.get("category"),
        "checked": bool(checked),
        "is_missing": False,
        "recommendation_source": None,
        "recommendation_url": None,
        "thumbnail_data_url": c_item.get("thumbnail_data_url"),
        "reconstructed_image_url": c_item.get("reconstructed_image_url"),
        "clean_image_url": c_item.get("clean_image_url"),
        "segmented_image_url": c_item.get("segmented_image_url"),
        "original_image_url": c_item.get("original_image_url"),
    }


def select_suitcase_closet_pool(
    clean_closet: list[dict[str, Any]],
    max_items: int = 48,
    *,
    weather: dict[str, Any] | None = None,
    purpose: str | None = None,
    preferred_style: str | None = None,
    user_profile: dict[str, Any] | None = None,
    month: int | None = None,
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    """Select a weather/style-ranked, category-balanced closet pool with rich metadata.

    Assigns compact integer alias IDs ('1', '2', ...) to keep Gemini prompts concise
    while exposing fit, formality, dress_code, pattern, style, season, and warmth.
    """
    eff_occasion = infer_suitcase_outfit_occasion(
        {},
        purpose=purpose,
        preferred_style=preferred_style,
    )
    needs_layering, thermal_assessment = requires_thermal_layering(weather, occasion=eff_occasion, month=month)
    is_rain = is_rainy_weather(weather)
    target_season = thermal_assessment.target_season if thermal_assessment else None
    profile = user_profile or {}

    buckets: dict[str, list[tuple[tuple[int, float], dict[str, Any]]]] = {
        "top": [],
        "bottom": [],
        "shoes": [],
        "outerwear": [],
        "dress": [],
        "accessory": [],
        "other": [],
    }
    for it in clean_closet:
        if not isinstance(it, dict):
            continue
        eff_role = _effective_garment_role(it) or norm_category(it.get("category"))
        c = normalize_suitcase_item_role(eff_role) if eff_role else "other"
        if c not in buckets:
            c = "other"

        item_is_shorts = is_shorts_garment(it, role=c)
        allowed = True
        if thermal_assessment is not None:
            allowed = is_item_seasonally_allowed(
                it,
                target_season,
                thermal_assessment,
                is_rain=is_rain,
                is_shorts=item_is_shorts,
            )

        thermal_score = 0.0
        if thermal_assessment is not None:
            thermal_penalty, thermal_bonus = score_item_thermal_preference(
                it,
                c,
                thermal_assessment,
                needs_layering=needs_layering,
                is_rain=is_rain,
                is_shorts=item_is_shorts,
            )
            thermal_score = float(thermal_bonus - thermal_penalty)
        style_score = 0.0
        try:
            style_score = float(
                calculate_garment_style_score(
                    it,
                    occasion=eff_occasion,
                    user_profile=profile,
                )
            )
        except TypeError:
            try:
                style_score = float(calculate_garment_style_score(it, eff_occasion))
            except Exception:  # noqa: BLE001
                style_score = 0.0
        except Exception:  # noqa: BLE001
            style_score = 0.0

        buckets[c].append(((1 if allowed else 0, thermal_score + style_score), it))

    # Rank each bucket: keep only seasonally allowed items when any exist in that bucket,
    # falling back to disallowed items only if the bucket would otherwise be empty.
    sorted_buckets: dict[str, list[dict[str, Any]]] = {}
    for b_name, scored_items in buckets.items():
        scored_items.sort(key=lambda pair: pair[0], reverse=True)
        allowed_only = [it for (flag, _), it in scored_items if flag == 1]
        disallowed = [it for (flag, _), it in scored_items if flag == 0]
        sorted_buckets[b_name] = allowed_only if allowed_only else disallowed

    selected: list[dict[str, Any]] = []
    bucket_order = ["top", "bottom", "shoes", "outerwear", "dress", "accessory", "other"]
    idx = 0
    while len(selected) < max_items:
        added_in_round = False
        for b_name in bucket_order:
            b_list = sorted_buckets[b_name]
            if idx < len(b_list) and len(selected) < max_items:
                selected.append(b_list[idx])
                added_in_round = True
        if not added_in_round:
            break
        idx += 1

    compact_pool: list[dict[str, Any]] = []
    alias_map: dict[str, dict[str, Any]] = {}
    for i, it in enumerate(selected, start=1):
        alias_id = str(i)
        alias_map[alias_id] = it
        real_id = str(it.get("id") or "")
        if real_id:
            alias_map[real_id] = it
        entry: dict[str, Any] = {
            "id": alias_id,
            "title": (it.get("title") or it.get("name") or "Item")[:60],
            "category": it.get("category") or "",
        }
        col = it.get("color")
        if col:
            entry["color"] = col if isinstance(col, str) else str(col)[:30]
        colors = it.get("colors")
        if isinstance(colors, list) and colors:
            entry["colors"] = [str(x)[:20] for x in colors[:4] if x]
        season = it.get("season")
        if isinstance(season, list) and season:
            entry["season"] = [str(x)[:16] for x in season[:4] if x]
        elif isinstance(season, str) and season.strip():
            entry["season"] = season.strip()[:24]

        for field_name, max_len in _POOL_METADATA_FIELDS:
            val = it.get(field_name)
            if val is not None and str(val).strip():
                entry[field_name] = str(val).strip()[:max_len]

        compact_pool.append(entry)

    return compact_pool, alias_map


def _eval_quality_key(eval_res: dict[str, Any] | None) -> tuple[int, int, int, int]:
    if not isinstance(eval_res, dict):
        return (0, 0, -99, 0)
    issues = eval_res.get("issues") or []
    return (
        1 if len(issues) == 0 else 0,
        1 if eval_res.get("is_aesthetic_pass") else 0,
        -len(issues),
        int(eval_res.get("harmony_score") or 0),
    )


def _extract_closet_objs_with_roles(
    outfit: dict[str, Any],
    clean_closet_by_id: dict[str, dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Extract closet objects while preserving/promoting mid-layer outerwear roles."""
    closet_objs: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    non_closet_items: list[dict[str, Any]] = []

    raw_items = [it for it in (outfit.get("items") or []) if isinstance(it, dict)]
    has_base_top_in_outfit = any(
        it.get("closet_item_id")
        and str(it["closet_item_id"]) in clean_closet_by_id
        and is_true_base_top(clean_closet_by_id[str(it["closet_item_id"])])
        for it in raw_items
    )

    for it in raw_items:
        cid = it.get("closet_item_id")
        if cid and str(cid) in clean_closet_by_id:
            scid = str(cid)
            if scid in seen_ids:
                continue
            seen_ids.add(scid)
            base_doc = dict(clean_closet_by_id[scid])
            raw_role = str(it.get("role") or "").strip().lower()
            if raw_role == "outerwear" or (
                has_base_top_in_outfit
                and is_outer_or_midlayer_garment(base_doc)
                and not is_true_base_top(base_doc)
            ):
                base_doc["role"] = "outerwear"
            elif raw_role:
                base_doc["role"] = normalize_suitcase_item_role(raw_role)
            closet_objs.append(base_doc)
        else:
            non_closet_items.append(it)

    return closet_objs, non_closet_items


def _normalize_assembled_items(
    assembled: dict[str, Any],
    clean_closet_by_id: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    seen: set[str] = set()
    for it in assembled.get("items") or []:
        if not isinstance(it, dict):
            continue
        cid = str(it.get("closet_item_id") or it.get("id") or "")
        if not cid or cid in seen:
            continue
        seen.add(cid)
        doc = dict(clean_closet_by_id.get(cid, it))
        if it.get("role"):
            doc["role"] = it["role"]
        result.append(doc)
    return result


def curate_and_repair_suitcase_outfits(
    outfits: list[dict[str, Any]],
    clean_closet: list[dict[str, Any]],
    *,
    user_profile: dict[str, Any] | None = None,
    weather: dict[str, Any] | None = None,
    location: str | None = None,
    purpose: str | None = None,
    preferred_style: str | None = None,
    events: list[dict[str, Any]] | None = None,
    month: int | None = None,
) -> tuple[list[dict[str, Any]], set[str]]:
    """Repair Suitcase outfits to zero issues, falling back to deterministic assembly if needed."""
    profile = user_profile or {}
    clean_closet_by_id = {str(c["id"]): c for c in clean_closet if c.get("id")}
    repaired_out_ids: set[str] = set()
    packed_capsule_ids: set[str] = set()

    for outfit in outfits:
        if not isinstance(outfit, dict):
            continue
        outfit_occasion = infer_suitcase_outfit_occasion(
            outfit,
            purpose=purpose,
            preferred_style=preferred_style,
            events=events,
        )
        closet_objs, non_closet_items = _extract_closet_objs_with_roles(outfit, clean_closet_by_id)
        if not closet_objs and not clean_closet:
            continue

        before_ids = {str(c["id"]) for c in closet_objs if c.get("id")}
        best_objs: list[dict[str, Any]] = closet_objs
        best_eval: dict[str, Any] | None = None

        if closet_objs:
            best_objs, best_eval = repair_outfit_aesthetics(
                closet_objs,
                clean_closet,
                user_profile=profile,
                weather=weather,
                location=location,
                occasion=outfit_occasion,
                calendar_events=events,
                max_passes=6,
                require_zero_issues=True,
            )

        # Deterministic fallback if iterative repair still leaves any issue or fails.
        if best_eval is None or len(best_eval.get("issues") or []) > 0 or not best_eval.get("is_aesthetic_pass"):
            candidate_pools: list[list[dict[str, Any]]] = []
            capsule_pool = [clean_closet_by_id[cid] for cid in packed_capsule_ids if cid in clean_closet_by_id]
            if len(capsule_pool) >= 4:
                candidate_pools.append(capsule_pool)
            candidate_pools.append(clean_closet)

            for pool in candidate_pools:
                assembled = assemble_deterministic_outfit(
                    pool,
                    user_profile=profile,
                    weather=weather,
                    occasion=outfit_occasion,
                    location=location,
                    month=month,
                    accessory_probability=0.0,
                )
                cand_objs = _normalize_assembled_items(assembled, clean_closet_by_id)
                if not cand_objs:
                    continue
                cand_repaired, cand_eval = repair_outfit_aesthetics(
                    cand_objs,
                    clean_closet,
                    user_profile=profile,
                    weather=weather,
                    location=location,
                    occasion=outfit_occasion,
                    calendar_events=events,
                    max_passes=6,
                    require_zero_issues=True,
                )
                if _eval_quality_key(cand_eval) > _eval_quality_key(best_eval):
                    best_objs = cand_repaired
                    best_eval = cand_eval
                if best_eval and len(best_eval.get("issues") or []) == 0 and best_eval.get("is_aesthetic_pass"):
                    break

        sort_outfit_items_anatomically(best_objs, raw_by_id=clean_closet_by_id)
        after_ids = {str(c["id"]) for c in best_objs if c.get("id")}
        repaired_out_ids.update(before_ids - after_ids)
        packed_capsule_ids.update(after_ids)

        outfit["occasion"] = outfit_occasion
        outfit["items"] = [
            to_suitcase_item(c, explicit_role=c.get("role"))
            for c in best_objs
        ] + non_closet_items
        if best_eval is not None:
            outfit["aesthetic_evaluation"] = best_eval

    repaired_out_ids -= packed_capsule_ids
    return outfits, repaired_out_ids


_LOCALIZED_EXPANSION_COPY: dict[str, dict[str, Any]] = {
    "en": {
        "day": "Day {n}: {vibe}",
        "reasoning": "Versatile capsule combination adapted for Day {n}.",
        "vibes": [
            "City Exploration & Sightseeing",
            "Casual City Stroll",
            "Cultural Afternoon Tour",
            "Evening Dinner & Leisure",
            "Relaxed Day Outfit",
            "Travel & Departure Capsule",
        ],
    },
    "he": {
        "day": "יום {n}: {vibe}",
        "reasoning": "שילוב קפסולה רב-תכליתי המותאם ליום {n}.",
        "vibes": [
            "סיור וגילוי העיר",
            "טיול עירוני נינוח",
            "סיור תרבות אחר הצהריים",
            "ארוחת ערב ובילוי",
            "לוק יומי נינוח",
            "קפסולת נסיעה ועזיבה",
        ],
    },
    "ar": {
        "day": "اليوم {n}: {vibe}",
        "reasoning": "تنسيق عملي متعدد الاستخدامات مخصص لليوم {n}.",
        "vibes": [
            "استكشاف المدينة والمعالم",
            "نزهة يومية مريحة",
            "جولة ثقافية بعد الظهر",
            "عشاء وأمسية هادئة",
            "إطلالة نهارية مريحة",
            "إطلالة السفر والمغادرة",
        ],
    },
    "es": {
        "day": "Día {n}: {vibe}",
        "reasoning": "Combinación cápsula versátil adaptada para el Día {n}.",
        "vibes": [
            "Exploración Urbana",
            "Paseo Casual por la Ciudad",
            "Visita Cultural de Tarde",
            "Cena y Ocio Nocturno",
            "Look Relajado de Día",
            "Cápsula de Viaje y Salida",
        ],
    },
    "fr": {
        "day": "Jour {n} : {vibe}",
        "reasoning": "Combinaison capsule polyvalente adaptée au Jour {n}.",
        "vibes": [
            "Exploration Urbaine",
            "Balade Décontractée",
            "Visite Culturelle l'Après-midi",
            "Dîner et Soirée",
            "Tenue Décontractée de Jour",
            "Capsule Voyage et Départ",
        ],
    },
    "de": {
        "day": "Tag {n}: {vibe}",
        "reasoning": "Vielseitige Kapsel-Kombination für Tag {n}.",
        "vibes": [
            "Stadtentdeckung & Sightseeing",
            "Lässiger Stadtbummel",
            "Kulturtour am Nachmittag",
            "Abendessen & Freizeit",
            "Entspanntes Tagesoutfit",
            "Reise- & Abreise-Kapsel",
        ],
    },
    "it": {
        "day": "Giorno {n}: {vibe}",
        "reasoning": "Combinazione capsule versatile adattata per il Giorno {n}.",
        "vibes": [
            "Esplorazione della Città",
            "Passeggiata Casual",
            "Tour Culturale Pomeridiano",
            "Cena e Tempo Libero",
            "Outfit Giornaliero Rilassato",
            "Capsule Viaggio e Partenza",
        ],
    },
    "pt": {
        "day": "Dia {n}: {vibe}",
        "reasoning": "Combinação cápsula versátil adaptada para o Dia {n}.",
        "vibes": [
            "Exploração Urbana",
            "Passeio Casual pela Cidade",
            "Tour Cultural à Tarde",
            "Jantar e Lazer Noturno",
            "Look Diurno Descontraído",
            "Cápsula de Viagem e Partida",
        ],
    },
    "ru": {
        "day": "День {n}: {vibe}",
        "reasoning": "Универсальная капсульная комбинация на День {n}.",
        "vibes": [
            "Прогулка и осмотр города",
            "Повседневная городская прогулка",
            "Дневная культурная программа",
            "Ужин и вечерний отдых",
            "Расслабленный дневной образ",
            "Капсула для дороги и отъезда",
        ],
    },
    "nl": {
        "day": "Dag {n}: {vibe}",
        "reasoning": "Veelzijdige capsule-combinatie aangepast voor Dag {n}.",
        "vibes": [
            "Stadsverkenning & Sightseeing",
            "Ontspannen Stadswandeling",
            "Culturele Middagtour",
            "Diner & Avondprogramma",
            "Ontspannen Dagoutfit",
            "Reis- & Vertrekcapsule",
        ],
    },
    "hi": {
        "day": "दिन {n}: {vibe}",
        "reasoning": "दिन {n} के लिए अनुकूलित बहुमुखी कैप्सूल संयोजन।",
        "vibes": [
            "शहर की सैर और दर्शनीय स्थल",
            "आरामदायक शहर भ्रमण",
            "दोपहर का सांस्कृतिक दौरा",
            "रात्रिभोज और अवकाश",
            "आरामदायक दिन का पहनावा",
            "यात्रा और प्रस्थान कैप्सूल",
        ],
    },
    "ja": {
        "day": "{n}日目：{vibe}",
        "reasoning": "{n}日目に合わせた着回ししやすいカプセルコーデ。",
        "vibes": [
            "街歩き・観光",
            "カジュアルな街散策",
            "午後の文化ツアー",
            "ディナー・夜の時間",
            "リラックスデイコーデ",
            "移動・出発用カプセル",
        ],
    },
    "zh": {
        "day": "第{n}天：{vibe}",
        "reasoning": "专为第{n}天搭配的百搭胶囊造型。",
        "vibes": [
            "城市探索与观光",
            "轻松城市漫步",
            "午后文化之旅",
            "晚餐与休闲时光",
            "轻松日常穿搭",
            "出行与返程胶囊",
        ],
    },
}


def expand_suitcase_outfits_for_trip_days(
    outfits: list[dict[str, Any]],
    clean_closet: list[dict[str, Any]],
    *,
    trip_days: int,
    dep_dt: datetime,
    user_profile: dict[str, Any] | None = None,
    weather: dict[str, Any] | None = None,
    location: str | None = None,
    purpose: str | None = None,
    preferred_style: str | None = None,
    events: list[dict[str, Any]] | None = None,
    repaired_out_ids: set[str] | None = None,
    language: str | None = "en",
) -> list[dict[str, Any]]:
    """Expand base outfits across all trip days without introducing aesthetic conflicts."""
    if not outfits:
        return outfits

    profile = user_profile or {}
    clean_closet_by_id = {str(c["id"]): c for c in clean_closet if c.get("id")}
    excluded_ids = set(repaired_out_ids or set())

    lang_code = (language or "en").lower().split("-")[0]
    if lang_code == "iw":
        lang_code = "he"
    copy_bundle = _LOCALIZED_EXPANSION_COPY.get(lang_code) or _LOCALIZED_EXPANSION_COPY["en"]
    vibe_titles = copy_bundle["vibes"]

    base_count = len(outfits)
    time_cycle = ["morning", "afternoon", "evening", "all_day"]

    _, thermal_assessment = requires_thermal_layering(weather, occasion=purpose or "casual", month=dep_dt.month)
    is_rain = is_rainy_weather(weather)
    target_season = thermal_assessment.target_season if thermal_assessment else None

    already_packed_ids = {
        str(itm["closet_item_id"])
        for o in outfits
        for itm in (o.get("items") or [])
        if isinstance(itm, dict) and itm.get("closet_item_id")
    }

    # Only true base tops (never hoodies/mid-layers/sweaters classified as outerwear) that fit weather
    candidate_tops: list[dict[str, Any]] = []
    for it in clean_closet:
        if not isinstance(it, dict) or not it.get("id"):
            continue
        cid = str(it["id"])
        if cid in excluded_ids:
            continue
        if not is_true_base_top(it):
            continue
        if is_outer_or_midlayer_garment(it):
            continue
        if thermal_assessment is not None and not is_item_seasonally_allowed(
            it,
            target_season,
            thermal_assessment,
            is_rain=is_rain,
            is_shorts=is_shorts_garment(it, role="top"),
        ):
            continue
        candidate_tops.append(it)

    # Prefer already-packed tops first to keep the suitcase compact.
    candidate_tops.sort(key=lambda t: (0 if str(t.get("id")) in already_packed_ids else 1))

    for day_idx in range(trip_days):
        day_date = (dep_dt + timedelta(days=day_idx)).strftime("%Y-%m-%d")
        if day_idx < base_count:
            outfits[day_idx]["date"] = day_date
            continue

        cloned = copy.deepcopy(outfits[day_idx % base_count])
        cloned["date"] = day_date
        cloned["time_to_wear"] = time_cycle[day_idx % len(time_cycle)]
        day_num = day_idx + 1
        cloned["outfit_name"] = copy_bundle["day"].format(
            n=day_num,
            vibe=vibe_titles[day_idx % len(vibe_titles)],
        )
        cloned["reasoning"] = copy_bundle["reasoning"].format(n=day_num)
        cloned.pop("occasion", None)

        outfit_occasion = infer_suitcase_outfit_occasion(
            cloned,
            purpose=purpose,
            preferred_style=preferred_style,
            events=events,
        )
        cloned["occasion"] = outfit_occasion

        base_objs, non_closet_items = _extract_closet_objs_with_roles(cloned, clean_closet_by_id)
        if not base_objs:
            outfits.append(cloned)
            continue

        base_top_idx = next((idx for idx, obj in enumerate(base_objs) if obj.get("role") == "top" or (not obj.get("role") and is_true_base_top(obj))), None)
        current_top_id = str(base_objs[base_top_idx]["id"]) if base_top_idx is not None else ""

        chosen_objs: list[dict[str, Any]] | None = None
        chosen_eval: dict[str, Any] | None = None

        # Try swapping to a rotated clean base top that keeps zero issues.
        if base_top_idx is not None and len(candidate_tops) > 1:
            rotated = [
                candidate_tops[(day_idx + offset) % len(candidate_tops)]
                for offset in range(len(candidate_tops))
            ]
            for alt_top in rotated:
                alt_id = str(alt_top["id"])
                if alt_id == current_top_id:
                    continue
                if any(str(x.get("id")) == alt_id for x in base_objs):
                    continue
                trial = [
                    {**alt_top, "role": "top"} if idx == base_top_idx else dict(x)
                    for idx, x in enumerate(base_objs)
                ]
                trial_eval = evaluate_outfit_aesthetics(
                    trial,
                    user_profile=profile,
                    weather=weather,
                    location=location,
                    occasion=outfit_occasion,
                    calendar_events=events,
                )
                if len(trial_eval.get("issues") or []) == 0 and trial_eval.get("is_aesthetic_pass"):
                    chosen_objs = trial
                    chosen_eval = trial_eval
                    break

                repaired_trial, repaired_eval = repair_outfit_aesthetics(
                    trial,
                    clean_closet,
                    user_profile=profile,
                    weather=weather,
                    location=location,
                    occasion=outfit_occasion,
                    calendar_events=events,
                    max_passes=3,
                    require_zero_issues=True,
                )
                if len(repaired_eval.get("issues") or []) == 0 and repaired_eval.get("is_aesthetic_pass"):
                    chosen_objs = repaired_trial
                    chosen_eval = repaired_eval
                    break

        if chosen_objs is None or chosen_eval is None:
            base_eval = evaluate_outfit_aesthetics(
                base_objs,
                user_profile=profile,
                weather=weather,
                location=location,
                occasion=outfit_occasion,
                calendar_events=events,
            )
            if len(base_eval.get("issues") or []) > 0 or not base_eval.get("is_aesthetic_pass"):
                chosen_objs, chosen_eval = repair_outfit_aesthetics(
                    base_objs,
                    clean_closet,
                    user_profile=profile,
                    weather=weather,
                    location=location,
                    occasion=outfit_occasion,
                    calendar_events=events,
                    max_passes=4,
                    require_zero_issues=True,
                )
            else:
                chosen_objs, chosen_eval = base_objs, base_eval

        sort_outfit_items_anatomically(chosen_objs, raw_by_id=clean_closet_by_id)
        cloned["items"] = [
            to_suitcase_item(c, explicit_role=c.get("role"))
            for c in chosen_objs
        ] + non_closet_items
        cloned["aesthetic_evaluation"] = chosen_eval
        outfits.append(cloned)

    return outfits


def rebuild_suitcase_packing_list(
    outfits: list[dict[str, Any]],
    clean_closet_by_id: dict[str, dict[str, Any]],
    existing_packing_list: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Rebuild the packing checklist from final curated + expanded outfits, preserving missing items and localized titles."""
    missing_entries = [
        p for p in (existing_packing_list or [])
        if isinstance(p, dict) and p.get("is_missing")
    ]
    existing_titles_by_id: dict[str, str] = {}
    for p in existing_packing_list or []:
        if isinstance(p, dict) and not p.get("is_missing") and p.get("id") and p.get("title"):
            existing_titles_by_id[str(p["id"])] = str(p["title"]).strip()

    rebuilt: list[dict[str, Any]] = []
    packed_ids: set[str] = set()
    for outfit in outfits:
        if not isinstance(outfit, dict):
            continue
        for it in outfit.get("items") or []:
            if not isinstance(it, dict):
                continue
            cid = it.get("closet_item_id")
            if cid and str(cid) in clean_closet_by_id and str(cid) not in packed_ids:
                scid = str(cid)
                packed_ids.add(scid)
                entry = _to_packing_entry(clean_closet_by_id[scid], checked=False)
                preferred_title = existing_titles_by_id.get(scid) or str(it.get("description") or "").strip()
                if preferred_title:
                    entry["title"] = preferred_title
                rebuilt.append(entry)
    return rebuilt + missing_entries
