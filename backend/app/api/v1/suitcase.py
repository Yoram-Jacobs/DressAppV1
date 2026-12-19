"""DressApp Suitcase API Routes — Traveling AI solution."""
from __future__ import annotations

from datetime import datetime, timezone
import json
import logging
import os
import re
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from app.db.database import get_db
from app.services.auth import get_current_user
from app.services.weather_service import weather_service
from app.services.calendar_service import calendar_service
from app.services.push_service import send_push_notification
from app.services.marketplace_search import suggest_for_gaps
from app.services.i18n import LANG_NAMES

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/suitcase", tags=["suitcase"])

KNOWLEDGE_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(__file__))),
    "services",
    "travel_safety_knowledge.md"
)


def get_safety_knowledge(query_text: str | None = None, max_chars: int | None = None) -> str:
    try:
        if not os.path.exists(KNOWLEDGE_PATH):
            return ""
        with open(KNOWLEDGE_PATH, "r", encoding="utf-8") as f:
            full_text = f.read()
    except Exception as e:
        logger.error("Failed to read safety knowledge file: %s", e)
        return ""

    if not query_text and max_chars is None:
        return full_text

    sections = [s.strip() for s in full_text.split("\n---\n") if s.strip()]
    if len(sections) <= 1:
        return full_text[:max_chars] if max_chars else full_text

    # Separate header/baseline from specific regional/religious sections
    baseline_sec = ""
    candidate_sections: list[str] = []
    for sec in sections:
        if sec.startswith("# ") and "\n## " not in sec:
            continue
        if "Global Quick-Reference Guardrails" in sec:
            baseline_sec = re.sub(r"^Keywords:.*$\n?", "", sec, flags=re.MULTILINE).strip()
        else:
            candidate_sections.append(sec)

    q_low = (query_text or "").lower().strip()
    q_tokens = [
        t for t in re.split(r"[^a-zA-Z0-9\u0590-\u05FF\u0600-\u06FF\u0400-\u04FF\u0900-\u097F\u4e00-\u9fff]+", q_low)
        if len(t) >= 3
    ]

    scored: list[tuple[int, str]] = []
    for sec in candidate_sections:
        score = 0
        lines = sec.splitlines()
        title_line = lines[0].lower() if lines else ""
        kw_line = ""
        for ln in lines[:4]:
            if ln.lower().startswith("keywords:"):
                kw_line = ln[9:].lower()
                break

        # Score multi-word and single-word keywords from the Keywords: line
        if kw_line and q_low:
            for kw in [k.strip() for k in kw_line.split(",") if k.strip()]:
                if len(kw) >= 3 and kw in q_low:
                    score += 30 if " " in kw else 18

        # Score tokens against section title and body
        sec_low = sec.lower()
        for tok in q_tokens:
            if tok in title_line:
                score += 15
            elif tok in kw_line:
                score += 12
            elif len(tok) >= 4 and tok in sec_low:
                score += 3

        clean_sec = re.sub(r"^Keywords:.*$\n?", "", sec, flags=re.MULTILINE).strip()
        if score > 0:
            scored.append((score, clean_sec))

    scored.sort(key=lambda x: x[0], reverse=True)
    chosen: list[str] = [s for _, s in scored]
    if baseline_sec and (not chosen or max_chars is None or sum(len(c) for c in chosen) + len(baseline_sec) <= (max_chars or 8000)):
        chosen.append(baseline_sec)

    if not chosen:
        chosen = [re.sub(r"^Keywords:.*$\n?", "", s, flags=re.MULTILINE).strip() for s in candidate_sections[:3]]

    if max_chars is not None and max_chars > 0:
        acc: list[str] = []
        used = 0
        for block in chosen:
            if used + len(block) + 6 <= max_chars:
                acc.append(block)
                used += len(block) + 6
            elif not acc:
                acc.append(block[:max_chars])
                break
            else:
                remaining = max_chars - used
                if remaining > 220:
                    acc.append(block[:remaining].rsplit("\n", 1)[0])
                break
        return "\n\n---\n\n".join(acc)

    return "\n\n---\n\n".join(chosen)



_FOREIGN_SCRIPT_RES: dict[str, re.Pattern[str]] = {
    "he": re.compile(r"[\u0590-\u05FF]"),
    "ar": re.compile(r"[\u0600-\u06FF]"),
    "ru": re.compile(r"[\u0400-\u04FF]"),
    "hi": re.compile(r"[\u0900-\u097F]"),
    "ja": re.compile(r"[\u3040-\u30FF\u4E00-\u9FFF]"),
    "zh": re.compile(r"[\u4E00-\u9FFF]"),
}


def _has_foreign_script(text: str | None, target_lang: str | None) -> bool:
    """Return True when text contains a non-Latin script foreign to target_lang."""
    if not text or not isinstance(text, str):
        return False
    code = (target_lang or "en").lower().split("-")[0]
    if code == "iw":
        code = "he"
    for script_lang, pattern in _FOREIGN_SCRIPT_RES.items():
        if script_lang == code:
            continue
        # Japanese routinely uses Kanji (shared with Chinese)
        if code == "ja" and script_lang == "zh":
            continue
        if pattern.search(text):
            return True
    return False


def get_suitcase_language_directive(code: str | None) -> str:
    code = (code or "en").lower().split("-")[0]
    if code == "iw":
        code = "he"
    name = LANG_NAMES.get(code, "English")
    return (
        f"\n\nCRITICAL LANGUAGE DIRECTIVE: The user's interface language is {name} ('{code}').\n"
        f"You MUST generate ALL human-facing text in natural, idiomatic {name} ('{code}'). This strictly applies to:\n"
        f"- All outfit names ('outfits[].outfit_name')\n"
        f"- All outfit reasoning ('outfits[].reasoning')\n"
        f"- All item descriptions ('outfits[].items[].description')\n"
        f"- All missing item descriptions ('missing_items[].description')\n"
        f"- All missing item reasons ('missing_items[].reason_needed')\n"
        f"- Cultural guidelines ('cultural_guidelines')\n"
        f"- Danger zone warnings ('danger_zones_info')\n"
        f"- Local fashion store recommendations rationale ('local_fashion_stores[].why')\n"
        f"Even if user closet items, calendar events, notes, or destination names are in another language (e.g. Hebrew, Arabic, English, etc.), DO NOT copy foreign-language text into your response — translate and write ALL human-facing text strictly in natural, idiomatic {name} ('{code}').\n"
        f"Keep ONLY technical schema keys and enum values in English ('top', 'bottom', 'outerwear', 'shoes', 'accessory', 'dress', 'morning', 'afternoon', 'evening', 'all_day', 'closet', 'missing')."
    )


GEMINI_SUITCASE_SYSTEM_PROMPT = (
    "You are DressApp’s Traveling AI Stylist. You specialize in building smart packing plans.\n"
    "Your goals are:\n"
    "1. Select appropriate clothing from the user's Closet honoring weather, duration, scheduled calendar events/activities during the trip. You MUST translate and understand calendar event titles if they are in another language (e.g. Hebrew like 'יום טרקים' = trekking day, 'ארוחת ערב חגיגית' = festive/gala dinner) and design outfits specifically for each day's scheduled activities (e.g., activewear/comfortable athletic shoes for active/trekking days, formalwear/dressy clothes for festive dinners/gala events, modest long-sleeved/ankle-length attire for mosque or temple visits, or comfortable travel outfits for flight days), while respecting cultural conventions, and strictly adhering to the user's personal style preferences, aesthetic, and outfit-generation rules.\n"
    "2. Minimize the load: select versatile garments that can be recombined into different outfits (e.g. reuse jeans, shirts, jackets, shoes across multiple days).\n"
    "2b. Strict styling & compatibility rules (inspect each item's fit, formality, dress_code, material, pattern, color, season, and warmth): "
    "never pair athletic/cycling windbreakers or gym wear with tailored trousers or dress boots; "
    "never layer hoodies over collared polo shirts or dress shirts; "
    "never put tight/slim outerwear over bulky/loose tops; "
    "avoid near-miss dark separates (e.g. navy blazer over black trousers) when cleaner pairings exist; "
    "match shoe and accessory formality to the outfit; "
    "and do not add optional scarves/hats/caps that clash in formality or season.\n"
    "3. In 'cultural_guidelines', detail modesty and dress codes (covering shoulders, knees, chest, sacred sites). In 'danger_zones_info', detail safety and security precautions (pickpocketing, night cautions) using the provided Safety Context.\n"
    "4. Alert if crucial items are missing.\n"
    "5. Recommend shopping advisor local store recommendations (recommend top 3 fashion stores in the destination area where the user can buy missing items).\n"
    "6. If 'Current Outfits' and 'Current Packing List' are provided in the input, the user is requesting modifications or refinements to their existing suitcase plan. Execute the requested changes while keeping the rest of the outfits as stable as possible.\n"
    "7. Keep 'reasoning' to 1-2 concise sentences per outfit and item 'description' under 10 words so the JSON response remains compact.\n\n"
    "Output contract: You MUST respond ONLY with a JSON object matching this schema. Do not output markdown code blocks, just raw JSON:\n"
    "{\n"
    '  "cultural_guidelines": string,\n'
    '  "danger_zones_info": string,\n'
    '  "outfits": Array<{\n'
    '    "date": string, // YYYY-MM-DD\n'
    '    "location": string,\n'
    '    "time_to_wear": "morning" | "afternoon" | "evening" | "all_day",\n'
    '    "outfit_name": string,\n'
    '    "items": Array<{\n'
    '      "role": "top" | "bottom" | "outerwear" | "shoes" | "accessory" | "dress",\n'
    '      "description": string,\n'
    '      "closet_item_id": string | null, // exact ID from User Closet Items, or null if missing\n'
    '      "status": "closet" | "missing"\n'
    '    }>,\n'
    '    "reasoning": string\n'
    '  }>,\n'
    '  "missing_items": Array<{\n'
    '    "role": "top" | "bottom" | "outerwear" | "shoes" | "accessory" | "dress",\n'
    '    "description": string,\n'
    '    "reason_needed": string\n'
    '  }>,\n'
    '  "local_fashion_stores": Array<{\n'
    '    "name": string,\n'
    '    "address_or_area": string,\n'
    '    "why": string\n'
    '  }>\n'
    "}"
)


def find_closet_match(
    item: dict,
    closet_items: list[dict],
    alias_map: dict[str, dict] | None = None,
) -> dict | None:
    if not item or not closet_items:
        return None
    # 1. Try matching by short alias ID or full UUID first
    cid = item.get("closet_item_id") or item.get("id")
    if cid is not None:
        cid_str = str(cid).strip()
        if alias_map and cid_str in alias_map:
            return alias_map[cid_str]
        match = next((i for i in closet_items if str(i.get("id") or "") == cid_str), None)
        if match:
            return match
    # 2. Fallback: Try matching by description/title/name
    desc = (item.get("description") or item.get("title") or "").lower().strip()
    if desc:
        for i in closet_items:
            title = (i.get("title") or "").lower().strip()
            name = (i.get("name") or "").lower().strip()
            if (title and (title in desc or desc in title)) or (name and (name in desc or desc in name)):
                return i
    return None


def _normalize_suitcase_item_role(raw_role: str | None) -> str:
    """Normalize arbitrary model-emitted role synonyms into canonical taxonomy roles."""
    r = (raw_role or "").lower().strip()
    if r in ("top", "tops", "shirt", "blouse", "t-shirt", "tee", "sweater", "hoodie", "tunic", "polo", "tank", "knitwear"):
        return "top"
    if r in ("bottom", "bottoms", "pants", "trousers", "jeans", "shorts", "skirt", "chinos", "slacks", "leggings"):
        return "bottom"
    if r in ("dress", "dresses", "one-piece", "jumpsuit", "robe", "gown"):
        return "dress"
    if r in ("outerwear", "jacket", "coat", "blazer", "cardigan", "trench", "vest", "waistcoat", "parka"):
        return "outerwear"
    if r in ("shoes", "footwear", "sneakers", "boots", "loafers", "sandals", "heels", "shoe", "slippers"):
        return "shoes"
    if r in ("accessory", "accessories", "belt", "hat", "cap", "bag", "handbag", "scarf", "jewelry", "glasses", "sunglasses", "headwear"):
        return "accessory"
    return r or "accessory"


def _get_default_missing_desc_for_role(role: str, destination: str = "") -> str:
    """Provide a helpful, context-specific description for a missing garment role instead of generic 'Missing garment'."""
    dest_low = (destination or "").lower()
    is_modest_dest = any(k in dest_low for k in ("morocco", "marrakech", "egypt", "cairo", "dubai", "uae", "jordan", "מרקש", "מרוקו", "דובאי", "קהיר"))
    norm_r = _normalize_suitcase_item_role(role)
    if norm_r == "accessory":
        return "Light scarf for sacred sites and souqs" if is_modest_dest else "Versatile travel accessory"
    if norm_r == "shoes":
        return "Comfortable walking shoes for city tours"
    if norm_r == "outerwear":
        return "Light evening jacket or layer"
    if norm_r == "top":
        return "Breathable modest top" if is_modest_dest else "Casual breathable top"
    if norm_r == "bottom":
        return "Full-length comfortable trousers" if is_modest_dest else "Versatile travel trousers"
    if norm_r == "dress":
        return "Modest midi or maxi dress" if is_modest_dest else "Comfortable travel dress"
    return "Essential travel garment"


_MODESTY_KEYWORDS = (
    "modesty", "modest", "cover", "shoulder", "knee", "cleavage", "chest",
    "dress code", "sacred", "holy", "mosque", "temple", "church", "shrine",
    "religious", "sleeve", "scarf", "hijab", "abaya", "swimwear", "swimsuit",
    "shorts", "revealing", "attire", "צניעות", "צנוע", "כיסוי", "ברכיים",
    "כתפיים", "מחשוף", "חזה", "שמלה", "חצאית", "מסגד", "מסגדים", "מקדש",
    "כנסייה", "אתרי קודש", "קוד לבוש", "שרוולים", "בגד ים", "בגדי ים",
    "כיסוי ראש", "רעלה", "חיג'אב", "עבאיה", "גלביה", "לבוש מכבד"
)

_SAFETY_KEYWORDS = (
    "safety", "security", "warning", "caution", "pickpocket", "pickpocketing",
    "theft", "thief", "thieves", "steal", "valuables", "wallet", "alley",
    "alleys", "unlit", "dark", "nighttime", "evening", "scam", "danger",
    "dangerous", "crime", "police", "בטיחות", "ביטחון", "אזהרה", "אזהרות",
    "כיוס", "כייס", "כייסים", "גניבה", "גנבים", "חפצי ערך", "ארנק", "סמטאות",
    "סמטה", "חשוך", "חשוכות", "מוארות", "שעות הערב", "לילה", "תרמית",
    "הונאה", "סכנה", "אזור מסוכן", "זהירות", "שמירה", "שוד", "משטרה"
)

_PREFIX_CLEAN_RE = re.compile(
    r"^(?:הנחיות\s*צניעות(?:\s*וקוד\s*לבוש)?|אזהרות\s*בטיחות(?:\s*וביטחון)?|"
    r"modesty\s*(?:&|and)?\s*dress\s*code|safety\s*(?:&|and)?\s*security|"
    r"modesty\s*notes|safety\s*notes|[\*\-\#\>\s\:\•])+\s*:\s*",
    re.IGNORECASE
)


def _clean_prefix(text: str) -> str:
    s = (text or "").strip()
    while True:
        m = _PREFIX_CLEAN_RE.match(s)
        if m:
            s = s[m.end():].strip()
        else:
            break
    s = re.sub(r"^[\*\-\#\>\s\:\•]+", "", s).strip()
    return s


def _deduplicate_sentences(text: str | None) -> str:
    """Removes duplicate sentences, paragraphs, or prefixes while preserving order."""
    if not text:
        return ""
    
    raw_lines = [l.strip() for l in str(text).splitlines() if l.strip()]
    cleaned_sentences: list[str] = []
    seen_normalized: set[str] = set()

    for line in raw_lines:
        line_clean = _clean_prefix(line)
        if not line_clean:
            continue
        parts = [p.strip() for p in re.split(r"(?<=[.!?。])\s+", line_clean) if p.strip()]
        if not parts:
            parts = [line_clean]

        for part in parts:
            s = _clean_prefix(part)
            if not s:
                continue
            norm = re.sub(r"[^\w\u0590-\u05FF\u0600-\u06FF\u4e00-\u9fff]", "", s).lower().strip()
            norm = " ".join(norm.split())
            if not norm or len(norm) < 3:
                continue
            if norm not in seen_normalized:
                seen_normalized.add(norm)
                cleaned_sentences.append(s)

    return " ".join(cleaned_sentences)


def _separate_modesty_and_safety(
    cultural: str | None,
    danger: str | None,
    fallback_notes: str | None = None
) -> tuple[str, str]:
    """Ensures cultural_guidelines only contains modesty/dress code rules,
    and danger_zones_info only contains safety/security precautions.
    Prevents cross-contamination and exponential duplication."""
    candidates: list[str] = []
    for src in (cultural, danger, fallback_notes):
        if src and isinstance(src, str):
            for line in src.splitlines():
                line_clean = _clean_prefix(line)
                if not line_clean:
                    continue
                parts = [p.strip() for p in re.split(r"(?<=[.!?。])\s+", line_clean) if p.strip()]
                candidates.extend(parts or [line_clean])

    modesty_sentences: list[str] = []
    safety_sentences: list[str] = []
    seen_modesty: set[str] = set()
    seen_safety: set[str] = set()

    for c in candidates:
        s = _clean_prefix(c)
        if not s:
            continue
        s_low = s.lower()
        norm = re.sub(r"[^\w\u0590-\u05FF\u0600-\u06FF\u4e00-\u9fff]", "", s).lower().strip()
        norm = " ".join(norm.split())
        if not norm or len(norm) < 3:
            continue

        is_modesty = any(k in s_low for k in _MODESTY_KEYWORDS)
        is_safety = any(k in s_low for k in _SAFETY_KEYWORDS)

        if is_modesty and not is_safety:
            if norm not in seen_modesty:
                seen_modesty.add(norm)
                modesty_sentences.append(s)
        elif is_safety and not is_modesty:
            if norm not in seen_safety:
                seen_safety.add(norm)
                safety_sentences.append(s)
        elif is_modesty and is_safety:
            # Contains both: if modesty dominant, modesty; if safety dominant, safety
            modesty_hits = sum(1 for k in _MODESTY_KEYWORDS if k in s_low)
            safety_hits = sum(1 for k in _SAFETY_KEYWORDS if k in s_low)
            if modesty_hits >= safety_hits:
                if norm not in seen_modesty:
                    seen_modesty.add(norm)
                    modesty_sentences.append(s)
            else:
                if norm not in seen_safety:
                    seen_safety.add(norm)
                    safety_sentences.append(s)
        else:
            # Neither matched explicitly
            if cultural and s in cultural and norm not in seen_modesty:
                seen_modesty.add(norm)
                modesty_sentences.append(s)
            elif danger and s in danger and norm not in seen_safety:
                seen_safety.add(norm)
                safety_sentences.append(s)

    clean_cultural = _deduplicate_sentences(" ".join(modesty_sentences))
    clean_danger = _deduplicate_sentences(" ".join(safety_sentences))

    return clean_cultural, clean_danger


_KNOWN_DESTINATIONS_GEO: dict[str, tuple[float, float]] = {
    "marrakech": (31.6295, -7.9811),
    "marrakesh": (31.6295, -7.9811),
    "מרקש": (31.6295, -7.9811),
    "morocco": (31.6295, -7.9811),
    "מרוקו": (31.6295, -7.9811),
    "casablanca": (33.5731, -7.5898),
    "קזבלנקה": (33.5731, -7.5898),
    "fes": (34.0181, -5.0078),
    "פאס": (34.0181, -5.0078),
    "paris": (48.8566, 2.3522),
    "פריז": (48.8566, 2.3522),
    "london": (51.5074, -0.1278),
    "לונדון": (51.5074, -0.1278),
    "rome": (41.9028, 12.4964),
    "רומא": (41.9028, 12.4964),
    "milan": (45.4642, 9.1900),
    "מילאנו": (45.4642, 9.1900),
    "barcelona": (41.3874, 2.1686),
    "ברצלונה": (41.3874, 2.1686),
    "madrid": (40.4168, -3.7038),
    "מדריד": (40.4168, -3.7038),
    "berlin": (52.5200, 13.4050),
    "ברלין": (52.5200, 13.4050),
    "amsterdam": (52.3676, 4.9041),
    "אמסטרדם": (52.3676, 4.9041),
    "athens": (37.9838, 23.7275),
    "אתונה": (37.9838, 23.7275),
    "istanbul": (41.0082, 28.9784),
    "איסטנבול": (41.0082, 28.9784),
    "dubai": (25.2048, 55.2708),
    "דובאי": (25.2048, 55.2708),
    "tokyo": (35.6762, 139.6503),
    "טוקיו": (35.6762, 139.6503),
    "kyoto": (35.0116, 135.7681),
    "קיוטו": (35.0116, 135.7681),
    "bangkok": (13.7563, 100.5018),
    "בנגקוק": (13.7563, 100.5018),
    "thailand": (13.7563, 100.5018),
    "תאילנד": (13.7563, 100.5018),
    "new york": (40.7128, -74.0060),
    "ניו יורק": (40.7128, -74.0060),
    "tel aviv": (32.0853, 34.7818),
    "תל אביב": (32.0853, 34.7818),
    "jerusalem": (31.7683, 35.2137),
    "ירושלים": (31.7683, 35.2137),
    "eilat": (29.5577, 34.9519),
    "אילת": (29.5577, 34.9519),
    "vienna": (48.2082, 16.3738),
    "וינה": (48.2082, 16.3738),
    "prague": (50.0755, 14.4378),
    "פראג": (50.0755, 14.4378),
    "budapest": (47.4979, 19.0402),
    "בודפשט": (47.4979, 19.0402),
    "lisbon": (38.7223, -9.1393),
    "ליסבון": (38.7223, -9.1393),
    "cairo": (30.0444, 31.2357),
    "קהיר": (30.0444, 31.2357),
    "mumbai": (19.0760, 72.8777),
    "מומבאי": (19.0760, 72.8777),
    "delhi": (28.6139, 77.2090),
    "דלהי": (28.6139, 77.2090),
    "india": (28.6139, 77.2090),
    "הודו": (28.6139, 77.2090),
}


async def _fast_geocode_destination(destinations: str) -> tuple[float | None, float | None]:
    """Resolve destination coordinates in <200ms via known city table or Open-Meteo Geocoding API."""
    if not destinations:
        return None, None
    dest_low = destinations.lower().strip()
    for key, coords in _KNOWN_DESTINATIONS_GEO.items():
        if key in dest_low:
            return coords

    # Try Open-Meteo free geocoding API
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


def _select_suitcase_closet_pool(
    clean_closet: list[dict[str, Any]],
    max_items: int = 45,
    *,
    weather: dict[str, Any] | None = None,
    purpose: str | None = None,
    preferred_style: str | None = None,
    user_profile: dict[str, Any] | None = None,
    month: int | None = None,
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    """Select a weather/style-ranked, category-balanced closet subset with compact alias IDs."""
    from app.services.suitcase_curator import select_suitcase_closet_pool

    return select_suitcase_closet_pool(
        clean_closet,
        max_items=max_items,
        weather=weather,
        purpose=purpose,
        preferred_style=preferred_style,
        user_profile=user_profile,
        month=month,
    )


def _parse_suitcase_json(raw: str) -> dict[str, Any]:
    """Resiliently parse and repair JSON emitted by Gemini for Suitcase endpoints."""
    if isinstance(raw, dict):
        return raw
    text = (raw or "").strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip())

    parsed: dict[str, Any] | None = None
    try:
        cand = json.loads(text)
        if isinstance(cand, dict):
            parsed = cand
    except Exception:
        pass

    if parsed is None:
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if match:
            try:
                cand = json.loads(match.group(0))
                if isinstance(cand, dict):
                    parsed = cand
            except Exception:
                pass

    if parsed is None:
        from app.services.gemini_stylist import _repair_truncated_json
        repaired = _repair_truncated_json(text)
        if isinstance(repaired, dict):
            parsed = repaired

    if not isinstance(parsed, dict):
        logger.error("Suitcase JSON parser could not decode output (len=%d): %s", len(text), text[:250])
        parsed = {
            "cultural_guidelines": "",
            "danger_zones_info": "",
            "outfits": [],
            "missing_items": [],
            "local_fashion_stores": [],
        }

    # Normalize schema variations from GEMINI_SUITCASE_SYSTEM_PROMPT
    if not isinstance(parsed.get("outfits"), list):
        parsed["outfits"] = []
    if not isinstance(parsed.get("missing_items"), list):
        parsed["missing_items"] = []
    if not isinstance(parsed.get("local_fashion_stores"), list):
        parsed["local_fashion_stores"] = []

    for m in parsed["missing_items"]:
        if isinstance(m, dict):
            reason_val = m.get("reason_needed") or m.get("reason") or ""
            m["reason_needed"] = reason_val
            m["reason"] = reason_val

    for s in parsed["local_fashion_stores"]:
        if isinstance(s, dict):
            why_val = s.get("why") or s.get("reason") or ""
            s["why"] = why_val
            s["reason"] = why_val

    return parsed


class SuitcasePackIn(BaseModel):
    destinations: str
    purpose: str = "vacation"
    preferred_style: str = "casual chic"
    departure_time: str | None = None  # ISO8601
    return_time: str | None = None     # ISO8601
    duration_days: int | None = None
    notes: str | None = None
    current_outfits: list[dict[str, Any]] | None = None
    current_packing_list: list[dict[str, Any]] | None = None
    language: str | None = None


class SuitcaseApproveIn(BaseModel):
    destinations: str
    purpose: str
    preferred_style: str
    departure_time: str
    return_time: str
    notes: str | None = None
    outfits: list[dict[str, Any]]
    packing_list: list[dict[str, Any]]
    missing_notes: str | None = None
    cultural_guidelines: str | None = None
    danger_zones_info: str | None = None
    local_fashion_stores: list[dict[str, Any]] | None = None
    missing_items: list[dict[str, Any]] | None = None
    weather_context: dict[str, Any] | None = None


class PackStatusIn(BaseModel):
    packed_ids: list[str]
    unpacked_ids: list[str]


class AddSuitcaseItemIn(BaseModel):
    title: str
    category: str
    color: str | None = None
    brand: str | None = None
    price_cents: int | None = None
    currency: str = "USD"
    notes: str | None = None
    size: str | None = None


class EnterLocationIn(BaseModel):
    location: str
    language: str | None = None


class SuitcaseChatIn(BaseModel):
    destinations: str | None = None
    purpose: str | None = None
    preferred_style: str | None = None
    departure_time: str | None = None
    return_time: str | None = None
    notes: str | None = None
    message: str | None = None
    query: str | None = None
    language: str | None = None


def strip_base64_images(val: Any) -> Any:
    if isinstance(val, dict):
        keys_to_remove = {
            "thumbnail_data_url",
            "reconstructed_image_url",
            "clean_image_url",
            "segmented_image_url",
            "original_image_url"
        }
        return {k: strip_base64_images(v) for k, v in val.items() if k not in keys_to_remove}
    elif isinstance(val, list):
        return [strip_base64_images(item) for item in val]
    return val


async def generate_text(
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


# ─── endpoints ──────────────────────────────────────────────

@router.post("/chat")
async def suitcase_chat(
    body: SuitcaseChatIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    user_msg = (body.message or body.query or "").strip()
    events = []
    if body.departure_time and body.return_time:
        try:
            dep_dt = datetime.fromisoformat(body.departure_time.replace("Z", "+00:00"))
            ret_dt = datetime.fromisoformat(body.return_time.replace("Z", "+00:00"))
            duration_hours = int((ret_dt - dep_dt).total_seconds() / 3600)
            from app.services.calendar_service import calendar_service
            events = await calendar_service.get_events_for_user(
                user,
                hours_ahead=max(24, duration_hours),
                time_min=dep_dt,
                time_max=ret_dt
            )
        except Exception as e:
            logger.warning("Failed to retrieve calendar events in chat: %s", e)

    target_lang = (body.language or user.get("preferred_language") or "en").lower().split("-")[0]
    lang_name = LANG_NAMES.get(target_lang, "English")
    from app.services.fashion_rules_rag import retrieve_fashion_axioms, format_rules_for_prompt
    chat_corpus = f"{body.destinations or ''} {body.purpose or ''} {body.preferred_style or ''} {body.notes or ''} {user_msg}"
    chat_axioms = retrieve_fashion_axioms(
        user_profile=user,
        user_text=chat_corpus,
        top_k=5,
    )
    chat_axioms_text = format_rules_for_prompt(chat_axioms, max_chars_per_rule=260)
    safety_chat_snippet = get_safety_knowledge(query_text=chat_corpus, max_chars=1400)
    rag_parts = [p for p in (chat_axioms_text, safety_chat_snippet) if p]
    rag_section = f"\nDestination Dress Code & Cultural Axioms (RAG):\n" + "\n\n".join(rag_parts) + "\n\n" if rag_parts else ""

    prompt = (
        "You are DressApp's Suitcase Chat Assistant. The user is planning a trip and gathering details.\n"
        f"Language Instruction: The user's interface language is '{target_lang}' ({lang_name}). Your 'reply' message MUST be written in natural, idiomatic {lang_name} ('{target_lang}').\n"
        "Your task is to analyze the user's message, extract updates to the travel fields, and output a friendly response.\n"
        "You also have visibility into the user's scheduled calendar events/activities during their trip. Use this information to reply intelligently if the user asks about outfits, planning, activities, or the calendar.\n\n"
        f"{rag_section}"
        "Current fields:\n"
        f"Destinations: {body.destinations or 'None'}\n"
        f"Purpose: {body.purpose or 'None'}\n"
        f"Preferred Style: {body.preferred_style or 'None'}\n"
        f"Departure: {body.departure_time or 'None'}\n"
        f"Return: {body.return_time or 'None'}\n"
        f"Notes: {body.notes or 'None'}\n"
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
        '  "should_regenerate": boolean, // set to true if user asks to generate, coordinate, construct, conduit, regenerate, pack, replan, update, adapt, or recreate outfits or the packing list, or suit them to calendar activities/weather. Otherwise false\n'
        '  "reply": string\n'
        "}"
    )

    from app.services.auth import resolve_user_gemini_api_key, resolve_user_gemini_model
    user_api_key = resolve_user_gemini_api_key(user)
    user_model = resolve_user_gemini_model(user)

    resp_str = await generate_text(
        user_text=prompt,
        response_mime_type="application/json",
        max_tokens=1024,
        api_key=user_api_key,
        model=user_model,
        user=user,
    )
    parsed_chat = _parse_suitcase_json(resp_str)
    if "reply" not in parsed_chat:
        parsed_chat["reply"] = ""
    if "should_regenerate" not in parsed_chat:
        parsed_chat["should_regenerate"] = False
    return parsed_chat


@router.get("/active")
async def get_active_suitcase(user: dict = Depends(get_current_user)) -> dict[str, Any]:
    db = get_db()
    suitcase = await db.suitcases.find_one(
        {"user_id": user["id"], "status": {"$ne": "completed"}}
    )
    if not suitcase:
        return {"active": False}
    
    # Clean Mongo _id for JSON output
    suitcase_dict = {k: v for k, v in suitcase.items() if k != "_id"}
    
    # Strictly enforce lists for array fields to prevent frontend React map/filter crashes
    for list_field in ["packing_list", "outfits", "local_fashion_stores", "missing_items"]:
        val = suitcase_dict.get(list_field)
        if not isinstance(val, list):
            suitcase_dict[list_field] = []
            
    # Strictly enforce string fields for outfits to prevent React 'Objects are not valid' errors
    for outfit in suitcase_dict["outfits"]:
        if not isinstance(outfit, dict):
            continue
        for str_field in ["date", "location", "time_to_wear", "outfit_name", "reasoning"]:
            if str_field in outfit and not isinstance(outfit[str_field], str):
                outfit[str_field] = str(outfit[str_field])
        
        items = outfit.get("items")
        if not isinstance(items, list):
            outfit["items"] = []
        else:
            for item in outfit["items"]:
                if not isinstance(item, dict):
                    continue
                for str_field in ["role", "description"]:
                    if str_field in item and not isinstance(item[str_field], str):
                        item[str_field] = str(item[str_field])

    for store in suitcase_dict["local_fashion_stores"]:
        if not isinstance(store, dict): continue
        for str_field in ["name", "address_or_area", "why"]:
            if str_field in store and not isinstance(store[str_field], str):
                store[str_field] = str(store[str_field])
                
    for m in suitcase_dict["missing_items"]:
        if not isinstance(m, dict): continue
        for str_field in ["role", "description", "reason_needed"]:
            if str_field in m and not isinstance(m[str_field], str):
                m[str_field] = str(m[str_field])

    # Separate and sanitize modesty vs safety warnings to prevent duplicate accumulation
    cult, dang = _separate_modesty_and_safety(
        suitcase_dict.get("cultural_guidelines"),
        suitcase_dict.get("danger_zones_info"),
        suitcase_dict.get("missing_notes"),
    )
    suitcase_dict["cultural_guidelines"] = cult
    suitcase_dict["danger_zones_info"] = dang
    suitcase_dict["missing_notes"] = "\n\n".join(filter(None, [cult, dang]))

    for top_level_str in ["destinations", "purpose", "preferred_style", "departure_time", "return_time", "notes"]:
        if top_level_str in suitcase_dict and not isinstance(suitcase_dict[top_level_str], str):
            if suitcase_dict[top_level_str] is None:
                suitcase_dict[top_level_str] = ""
            else:
                suitcase_dict[top_level_str] = str(suitcase_dict[top_level_str])

    return {"active": True, "suitcase": suitcase_dict}


@router.post("/active")
async def save_active_suitcase(
    body: dict[str, Any], user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()
    body["user_id"] = user["id"]
    body["updated_at"] = datetime.now(timezone.utc).isoformat()
    
    cleaned_body = strip_base64_images(body)

    # Separate and sanitize modesty vs safety warnings before saving
    cult, dang = _separate_modesty_and_safety(
        cleaned_body.get("cultural_guidelines"),
        cleaned_body.get("danger_zones_info"),
        cleaned_body.get("missing_notes"),
    )
    cleaned_body["cultural_guidelines"] = cult
    cleaned_body["danger_zones_info"] = dang
    cleaned_body["missing_notes"] = "\n\n".join(filter(None, [cult, dang]))
    
    if "id" not in cleaned_body or not cleaned_body["id"]:
        cleaned_body["id"] = str(uuid.uuid4())
        cleaned_body["created_at"] = cleaned_body["updated_at"]
        await db.suitcases.insert_one(cleaned_body)
    else:
        await db.suitcases.update_one(
            {"id": cleaned_body["id"], "user_id": user["id"]},
            {"$set": cleaned_body},
            upsert=True
        )
        
    # Clean Mongo _id for JSON output
    clean_suitcase = {k: v for k, v in cleaned_body.items() if k != "_id"}
    return {"status": "success", "suitcase": clean_suitcase}


@router.delete("/active")
async def delete_active_suitcase(
    is_unpack: bool = Query(False), user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    """Unpacking/Resetting the suitcase: moves all items back to closet, optionally schedules laundry push alert."""
    db = get_db()
    suitcase = await db.suitcases.find_one(
        {"user_id": user["id"], "status": {"$ne": "completed"}}
    )
    if not suitcase:
        return {"status": "error", "message": "No active suitcase found"}

    # Archive the completed trip
    now_iso = datetime.now(timezone.utc).isoformat()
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
        "push_notification_sent": not is_unpack, # True if resetting, False if unpacking
        "created_at": suitcase.get("created_at") or now_iso,
        "updated_at": now_iso
    }
    await db.suitcase_archives.insert_one(archive_doc)

    # Set status to completed
    await db.suitcases.update_one(
        {"id": suitcase["id"], "user_id": user["id"]},
        {"$set": {"status": "completed", "updated_at": now_iso}}
    )

    # Move all items back to closet (in_suitcase = False)
    await db.closet_items.update_many(
        {"user_id": user["id"], "in_suitcase": True},
        {"$set": {"in_suitcase": False, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )

    return {"status": "success", "message": "Suitcase unpacked/reset and all items returned to Closet"}


@router.post("/pack")
async def pack_suitcase(
    body: SuitcasePackIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()
    
    # 1. Gather travel duration details
    now_utc = datetime.now(timezone.utc)
    from datetime import timedelta
    if not body.departure_time:
        body.departure_time = now_utc.isoformat()
    if not body.return_time:
        days = body.duration_days or 5
        body.return_time = (now_utc + timedelta(days=days)).isoformat()

    try:
        dep_dt = datetime.fromisoformat(body.departure_time.replace("Z", "+00:00"))
        ret_dt = datetime.fromisoformat(body.return_time.replace("Z", "+00:00"))
        duration_hours = max(24, int((ret_dt - dep_dt).total_seconds() / 3600))
        trip_days = max(1, min(14, (ret_dt.date() - dep_dt.date()).days + 1))
    except Exception:
        dep_dt = now_utc
        ret_dt = now_utc + timedelta(days=3)
        duration_hours = 72  # fallback 3 days
        trip_days = 3

    # 2. Get user calendar events
    events = []
    try:
        from app.services.calendar_service import calendar_service
        events = await calendar_service.get_events_for_user(
            user,
            hours_ahead=max(24, duration_hours),
            time_min=dep_dt,
            time_max=ret_dt
        )
    except Exception as e:
        logger.warning("Failed to retrieve user calendar events: %s", e)

    from app.services.auth import resolve_user_gemini_api_key, resolve_user_gemini_model
    user_api_key = resolve_user_gemini_api_key(user)
    user_model = resolve_user_gemini_model(user)

    # 3. Get destination coordinates & weather (fast lookup / Open-Meteo geocoding first)
    weather_ctx = None
    weather_summary = "Weather information unavailable."
    try:
        lat, lng = await _fast_geocode_destination(body.destinations)
        if lat is None or lng is None:
            geo_prompt = (
                f"Provide the approximate latitude, longitude, and Olson timezone name for "
                f"the travel destination: '{body.destinations}'. "
                f"Respond ONLY with a JSON object in this format: "
                f'{{"lat": float, "lng": float, "timezone": string}}'
            )
            geo_str = await generate_text(
                user_text=geo_prompt,
                response_mime_type="application/json",
                max_tokens=96,
                api_key=user_api_key,
                model=user_model,
                user=user,
                skip_translation=True,
                timeout=12.0,
            )
            geo_data = _parse_suitcase_json(geo_str)
            lat = geo_data.get("lat")
            lng = geo_data.get("lng")

        if lat is not None and lng is not None:
            try:
                from app.services.weather_service import weather_service
                if weather_service:
                    weather_ctx = await weather_service.fetch(float(lat), float(lng))
                    if weather_ctx:
                        weather_summary = (
                            f"Current weather at destination: {weather_ctx.get('temp_c')}°C, "
                            f"{weather_ctx.get('description') or weather_ctx.get('condition')}. "
                            f"24h Forecast: {weather_ctx.get('forecast_next_24h') or 'N/A'}"
                        )
            except Exception as w_exc:
                logger.warning("Failed to fetch weather: %s", w_exc)
    except Exception as e:
        logger.warning("Geocoding/Weather setup failed: %s", e)

    # 4. Fetch user's closet items
    cursor = db.closet_items.find(
        {"user_id": user["id"], "group_role": {"$ne": "member"}},
        {"_id": 0}
    )
    closet_items = [doc async for doc in cursor]

    # 5. Load Ground-Truth Fashion Rules RAG and travel safety context
    from app.services.fashion_rules_rag import (
        retrieve_fashion_axioms,
        format_rules_for_prompt,
        filter_modesty_closet_items,
        filter_gender_closet_items,
    )
    user_gender = user.get("sex") or user.get("gender")
    clean_closet = filter_modesty_closet_items(closet_items, user.get("modesty_level"))
    clean_closet = filter_gender_closet_items(clean_closet, user_gender)

    trip_corpus = f"{body.destinations or ''} {body.purpose or ''} {body.preferred_style or ''} {body.notes or ''} {' '.join(e.get('title', '') for e in events if isinstance(e, dict))}"
    first_evt = events[0].get("title") if (events and isinstance(events, list) and isinstance(events[0], dict)) else None
    suitcase_axioms = retrieve_fashion_axioms(
        user_profile=user,
        weather=weather_ctx if isinstance(weather_ctx, dict) else None,
        occasion=body.purpose or first_evt,
        user_text=trip_corpus,
        closet_summary=clean_closet,
        top_k=6,
    )
    rag_axioms_text = format_rules_for_prompt(suitcase_axioms, max_chars_per_rule=280)

    # 6. Select compact, balanced closet pool with short alias IDs ('1', '2', ...)
    from app.services.user_preferences import render_user_preferences
    prefs_block, _ = render_user_preferences(user)

    target_lang = (body.language or user.get("preferred_language") or "en").lower().split("-")[0]
    max_closet_pool = 48
    compact_pool, alias_map = _select_suitcase_closet_pool(
        clean_closet,
        max_items=max_closet_pool,
        weather=weather_ctx if isinstance(weather_ctx, dict) else None,
        purpose=body.purpose,
        preferred_style=body.preferred_style,
        user_profile=user,
        month=dep_dt.month,
    )

    lang_directive = get_suitcase_language_directive(target_lang)
    base_suitcase_prompt = GEMINI_SUITCASE_SYSTEM_PROMPT

    eff_destinations = body.destinations or ""
    eff_purpose = body.purpose or "vacation"
    eff_notes = body.notes or "None"

    system_prompt = f"{base_suitcase_prompt}\n{lang_directive}\n"
    if rag_axioms_text:
        system_prompt += f"\n{rag_axioms_text}\n"
    if prefs_block:
        system_prompt += f"\nUser's Personal Style & Closet Preferences:\n{prefs_block}\n\n"

    # Retrieve targeted destination & religious institution safety sections
    safety_query = f"{body.destinations or ''} {eff_destinations} {body.purpose or ''} {eff_purpose} {body.notes or ''} {eff_notes} {trip_corpus}"
    eff_safety_context = get_safety_knowledge(
        query_text=safety_query,
        max_chars=8000,
    )

    user_brief_parts = [
        f"Destinations: {eff_destinations}",
        f"Trip Purpose: {eff_purpose}",
        f"Preferred Style: {body.preferred_style}",
        f"Departure: {body.departure_time}",
        f"Return: {body.return_time}",
        f"User Notes: {eff_notes}",
        f"Weather Info: {weather_summary}",
        f"Calendar Events during trip: {json.dumps(events[:6], ensure_ascii=False)}",
        f"Safety Context (RAG): {eff_safety_context}",
    ]
    if rag_axioms_text:
        user_brief_parts.append(f"Destination & Activity Fashion Axioms (RAG):\n{rag_axioms_text}")
    if body.current_outfits:
        user_brief_parts.append(f"Current Outfits (to be refined/modified based on user feedback): {json.dumps(body.current_outfits, ensure_ascii=False)}")
    if body.current_packing_list:
        user_brief_parts.append(f"Current Packing List: {json.dumps(body.current_packing_list, ensure_ascii=False)}")

    user_brief_parts.append(
        f"User's Closet Items:\n"
        f"{json.dumps(compact_pool, ensure_ascii=False, separators=(',', ':'))}"
    )
    user_brief_parts.append(lang_directive)
    user_brief = "\n".join(user_brief_parts)

    analysis_str = await generate_text(
        user_text=user_brief,
        system=system_prompt,
        response_mime_type="application/json",
        max_tokens=8192,
        api_key=user_api_key,
        model=user_model,
        user=user,
        skip_translation=True,
        timeout=None,
    )
    analysis = _parse_suitcase_json(analysis_str)

    # Ensure modesty & safety separation on parsed analysis
    cult, dang = _separate_modesty_and_safety(
        analysis.get("cultural_guidelines"),
        analysis.get("danger_zones_info"),
    )
    analysis["cultural_guidelines"] = cult
    analysis["danger_zones_info"] = dang

    # Safety net: ensure cultural_guidelines has modesty details if model omitted them but context has them
    if not analysis.get("cultural_guidelines") and eff_safety_context:
        for line in eff_safety_context.splitlines():
            line_clean = _clean_prefix(line)
            line_low = line_clean.lower()
            if any(k in line_low for k in _MODESTY_KEYWORDS):
                if len(line_clean) > 20 and not line_clean.startswith("##") and "keywords:" not in line_low:
                    analysis["cultural_guidelines"] = line_clean
                    break

    # Safety net: ensure danger_zones_info has security details if model omitted them but context has them
    if not analysis.get("danger_zones_info") and eff_safety_context:
        for line in eff_safety_context.splitlines():
            line_clean = _clean_prefix(line)
            line_low = line_clean.lower()
            if any(k in line_low for k in _SAFETY_KEYWORDS):
                if len(line_clean) > 20 and not line_clean.startswith("##") and "keywords:" not in line_low:
                    analysis["danger_zones_info"] = line_clean
                    break

    outfits = [o for o in (analysis.get("outfits") or []) if isinstance(o, dict)]
    missing_items = [m for m in (analysis.get("missing_items") or []) if isinstance(m, dict)]
    packing_list = []
    packed_closet_ids: set[str] = set()

    # 7a. Map closet items onto the base outfits and normalize roles
    for outfit in outfits:
        for item in outfit.get("items") or []:
            if not isinstance(item, dict):
                continue
            role = _normalize_suitcase_item_role(item.get("role"))
            item["role"] = role
            match = find_closet_match(item, clean_closet, alias_map=alias_map)

            if match:
                ai_desc = (item.get("description") or "").strip()
                raw_match_title = (match.get("title") or "").strip()
                if (
                    raw_match_title
                    and _has_foreign_script(raw_match_title, target_lang)
                    and ai_desc
                    and not _has_foreign_script(ai_desc, target_lang)
                ):
                    display_title = ai_desc
                else:
                    display_title = raw_match_title or ai_desc or "Closet item"

                item["closet_item_id"] = match["id"]
                item["status"] = "closet"
                item["description"] = display_title

                item["thumbnail_data_url"] = match.get("thumbnail_data_url")
                item["reconstructed_image_url"] = match.get("reconstructed_image_url")
                item["clean_image_url"] = match.get("clean_image_url")
                item["segmented_image_url"] = match.get("segmented_image_url")
                item["original_image_url"] = match.get("original_image_url")

                if match["id"] not in packed_closet_ids:
                    packed_closet_ids.add(match["id"])
                    packing_list.append({
                        "id": match["id"],
                        "title": display_title,
                        "category": match.get("category"),
                        "checked": False,
                        "is_missing": False,
                        "recommendation_source": None,
                        "recommendation_url": None,
                        "thumbnail_data_url": match.get("thumbnail_data_url"),
                        "reconstructed_image_url": match.get("reconstructed_image_url"),
                        "clean_image_url": match.get("clean_image_url"),
                        "segmented_image_url": match.get("segmented_image_url"),
                        "original_image_url": match.get("original_image_url"),
                    })
            else:
                item["closet_item_id"] = None
                item["status"] = "missing"
                cur_desc = (item.get("description") or "").strip()
                if not cur_desc or cur_desc.lower() in ("missing garment", "missing", "item", "garment", "null"):
                    item["description"] = _get_default_missing_desc_for_role(role, body.destinations)

    # 7b. Safety net: If no closet items were matched but user has closet items, ground outfits with user's wardrobe!
    if not packed_closet_ids and clean_closet:
        logger.info("Suitcase fallback: Zero closet items matched by model; auto-grounding outfits with user's wardrobe.")
        from app.services.stylist_scheduler_brain import norm_category
        closet_by_cat: dict[str, list[dict[str, Any]]] = {}
        for c_item in clean_closet:
            c_cat = norm_category(c_item.get("category"))
            closet_by_cat.setdefault(c_cat, []).append(c_item)

        for o_idx, outfit in enumerate(outfits):
            has_closet = any(it.get("status") == "closet" for it in outfit.get("items") or [])
            if not has_closet:
                new_items: list[dict[str, Any]] = []
                tops = closet_by_cat.get("top", [])
                chosen_top = tops[o_idx % len(tops)] if tops else None
                bottoms = closet_by_cat.get("bottom", [])
                chosen_bottom = bottoms[o_idx % len(bottoms)] if bottoms else None
                shoes = closet_by_cat.get("shoes", [])
                chosen_shoes = shoes[o_idx % len(shoes)] if shoes else None

                for chosen, chosen_role in [(chosen_top, "top"), (chosen_bottom, "bottom"), (chosen_shoes, "shoes")]:
                    if chosen:
                        c_id = chosen["id"]
                        new_items.append({
                            "role": chosen_role,
                            "description": chosen.get("title") or chosen.get("name") or chosen_role,
                            "closet_item_id": c_id,
                            "status": "closet",
                            "thumbnail_data_url": chosen.get("thumbnail_data_url"),
                            "reconstructed_image_url": chosen.get("reconstructed_image_url"),
                            "clean_image_url": chosen.get("clean_image_url"),
                            "segmented_image_url": chosen.get("segmented_image_url"),
                            "original_image_url": chosen.get("original_image_url"),
                        })
                        if c_id not in packed_closet_ids:
                            packed_closet_ids.add(c_id)
                            packing_list.append({
                                "id": c_id,
                                "title": chosen.get("title") or "Closet item",
                                "category": chosen.get("category") or chosen_role,
                                "checked": False,
                                "is_missing": False,
                                "recommendation_source": None,
                                "recommendation_url": None,
                                "thumbnail_data_url": chosen.get("thumbnail_data_url"),
                                "reconstructed_image_url": chosen.get("reconstructed_image_url"),
                                "clean_image_url": chosen.get("clean_image_url"),
                                "segmented_image_url": chosen.get("segmented_image_url"),
                                "original_image_url": chosen.get("original_image_url"),
                            })
                for orig_it in outfit.get("items") or []:
                    if orig_it.get("role") in ("accessory", "outerwear"):
                        new_items.append(orig_it)
                outfit["items"] = new_items

    # 7b-2. Post-generation deterministic RAG aesthetic validation, zero-issue repair & fallback
    # (uses the same outfit_aesthetics & outfit_assembler engines as Stylist and Marketplace).
    from app.services.suitcase_curator import (
        curate_and_repair_suitcase_outfits,
        expand_suitcase_outfits_for_trip_days,
        rebuild_suitcase_packing_list,
        sanitize_weather_context,
    )

    clean_closet_by_id = {
        str(c["id"]): c for c in clean_closet if c.get("id")
    }
    repaired_out_ids: set[str] = set()
    if outfits and clean_closet:
        try:
            outfits, repaired_out_ids = curate_and_repair_suitcase_outfits(
                outfits,
                clean_closet,
                user_profile=user,
                weather=weather_ctx if isinstance(weather_ctx, dict) else None,
                location=eff_destinations,
                purpose=eff_purpose,
                preferred_style=body.preferred_style,
                events=events,
                month=dep_dt.month,
            )
            packing_list = rebuild_suitcase_packing_list(outfits, clean_closet_by_id, packing_list)
            packed_closet_ids = {
                str(p["id"]) for p in packing_list if isinstance(p, dict) and not p.get("is_missing") and p.get("id")
            }
            repaired_out_ids -= packed_closet_ids
        except Exception as repair_exc:  # noqa: BLE001
            logger.warning("Suitcase RAG aesthetic repair skipped: %s", repair_exc)

    # Ensure packing list contains essential closet pieces if still sparse
    if clean_closet and len(packing_list) < 4:
        for c_item in clean_closet[:8]:
            c_id = c_item.get("id")
            if c_id and c_id not in packed_closet_ids and str(c_id) not in repaired_out_ids:
                packed_closet_ids.add(c_id)
                packing_list.append({
                    "id": c_id,
                    "title": c_item.get("title") or "Closet item",
                    "category": c_item.get("category"),
                    "checked": False,
                    "is_missing": False,
                    "recommendation_source": None,
                    "recommendation_url": None,
                    "thumbnail_data_url": c_item.get("thumbnail_data_url"),
                    "reconstructed_image_url": c_item.get("reconstructed_image_url"),
                    "clean_image_url": c_item.get("clean_image_url"),
                    "segmented_image_url": c_item.get("segmented_image_url"),
                    "original_image_url": c_item.get("original_image_url"),
                })

    # 7c. Multi-day expansion & diversification (conflict-checked, zero stale evaluations)
    if outfits and trip_days > len(outfits):
        outfits = expand_suitcase_outfits_for_trip_days(
            outfits,
            clean_closet,
            trip_days=trip_days,
            dep_dt=dep_dt,
            user_profile=user,
            weather=weather_ctx if isinstance(weather_ctx, dict) else None,
            location=eff_destinations,
            purpose=eff_purpose,
            preferred_style=body.preferred_style,
            events=events,
            repaired_out_ids=repaired_out_ids,
            language=target_lang,
        )
        analysis["outfits"] = outfits
        if clean_closet_by_id:
            packing_list = rebuild_suitcase_packing_list(outfits, clean_closet_by_id, packing_list)
            packed_closet_ids = {
                str(p["id"]) for p in packing_list if isinstance(p, dict) and not p.get("is_missing") and p.get("id")
            }

    # 7d. Extract missing items with concrete garment descriptions and fetch marketplace suggestions
    seen_missing_keys = {
        (m.get("description") or m.get("role") or "").lower().strip()
        for m in missing_items
    }
    for outfit in outfits:
        for item in outfit.get("items") or []:
            if not isinstance(item, dict):
                continue
            if item.get("status") == "missing":
                role_norm = _normalize_suitcase_item_role(item.get("role"))
                item["role"] = role_norm
                desc = (item.get("description") or "").strip()
                if not desc or desc.lower() in ("missing garment", "missing", "item", "garment", "null"):
                    desc = _get_default_missing_desc_for_role(role_norm, body.destinations)
                    item["description"] = desc
                key = desc.lower()
                if key and key not in seen_missing_keys:
                    seen_missing_keys.add(key)
                    outfit_title = outfit.get("outfit_name") or "Outfit"
                    date_info = f" ({outfit.get('date')})" if outfit.get("date") else ""
                    missing_items.append({
                        "role": role_norm,
                        "description": desc,
                        "reason_needed": f"{outfit_title}{date_info}",
                        "reason": f"{outfit_title}{date_info}",
                    })

    for m in missing_items:
        role_norm = _normalize_suitcase_item_role(m.get("role"))
        m["role"] = role_norm
        cur_desc = (m.get("description") or "").strip()
        if not cur_desc or cur_desc.lower() in ("missing garment", "missing", "item", "garment", "null"):
            m["description"] = _get_default_missing_desc_for_role(role_norm, body.destinations)

    # Fetch Marketplace recommendations for missing slots
    if missing_items:
        gaps = [{"role": m.get("role") or "accessory"} for m in missing_items]
        try:
            suggestions = await suggest_for_gaps(
                user=user,
                gaps=gaps,
                brief=f"{body.purpose} in {body.destinations} style {body.preferred_style}"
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

            clean_desc = (m.get("description") or _get_default_missing_desc_for_role(role, body.destinations)).strip()
            clean_desc = re.sub(r'^(?:missing\s*item\s*:\s*|פריט\s*חסר\s*:\s*)', '', clean_desc, flags=re.IGNORECASE).strip()
            if clean_desc.lower() in ("missing garment", "missing", "garment", "item"):
                clean_desc = _get_default_missing_desc_for_role(role, body.destinations)

            packing_list.append({
                "id": f"missing-{role}-{str(uuid.uuid4())[:8]}",
                "title": clean_desc,
                "category": role,
                "checked": False,
                "is_missing": True,
                "recommendation_source": rec_source,
                "recommendation_url": rec_url
            })

    # Clean and separate modesty vs safety text before returning
    clean_cult, clean_dang = _separate_modesty_and_safety(
        analysis.get("cultural_guidelines"),
        analysis.get("danger_zones_info"),
    )

    # Deduct 1 AI credit per garment curated in the suitcase
    curated_garment_count = max(
        1,
        len([p for p in packing_list if isinstance(p, dict) and not p.get("is_missing")])
        or len(packing_list),
    )
    try:
        from app.services.credit_manager import charge_credits
        if not await charge_credits(db, user, cost=curated_garment_count, operation="suitcase_pack", raise_on_insufficient=False):
            raise HTTPException(
                status_code=402,
                detail=f"Insufficient On-Premises AI credits ({curated_garment_count} credits required to curate {curated_garment_count} suitcase garments).",
            )
    except HTTPException:
        raise
    except Exception as bill_exc:
        logger.warning("Suitcase credit deduction check soft-failed: %s", bill_exc)

    # Build response structure
    return {
        "status": "success",
        "cultural_guidelines": clean_cult,
        "danger_zones_info": clean_dang,
        "outfits": outfits,
        "packing_list": packing_list,
        "local_fashion_stores": analysis.get("local_fashion_stores") or [],
        "missing_items": missing_items,
        "weather_context": sanitize_weather_context(weather_ctx),
        "credits_consumed": curated_garment_count,
    }


@router.post("/approve")
async def approve_suitcase(
    body: SuitcaseApproveIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()

    # Separate and clean modesty and safety warnings
    clean_cult, clean_dang = _separate_modesty_and_safety(
        body.cultural_guidelines,
        body.danger_zones_info,
        body.missing_notes,
    )
    clean_missing_notes = "\n\n".join(filter(None, [clean_cult, clean_dang]))

    # 2. Save/Update active suitcase state
    suitcase_doc = {
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "destinations": body.destinations,
        "purpose": body.purpose,
        "preferred_style": body.preferred_style,
        "departure_time": body.departure_time,
        "return_time": body.return_time,
        "notes": body.notes,
        "status": "active",
        "outfits": body.outfits,
        "packing_list": body.packing_list,
        "cultural_guidelines": clean_cult,
        "danger_zones_info": clean_dang,
        "missing_notes": clean_missing_notes,
        "local_fashion_stores": body.local_fashion_stores or [],
        "missing_items": body.missing_items or [],
        "weather_context": body.weather_context,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat()
    }
    
    cleaned_doc = strip_base64_images(suitcase_doc)
    
    # Replace any existing active suitcase
    await db.suitcases.delete_many({"user_id": user["id"], "status": {"$ne": "completed"}})
    await db.suitcases.insert_one(cleaned_doc)

    # Clean Mongo _id for JSON output
    suitcase_clean = {k: v for k, v in cleaned_doc.items() if k != "_id"}
    return {"status": "success", "suitcase": suitcase_clean}


@router.post("/items/pack-status")
async def update_items_pack_status(
    body: PackStatusIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    
    # Helper to build mixed ID queries
    def get_mixed_ids(ids: list[str]) -> list[Any]:
        return ids + [int(x) for x in ids if x.isdigit()]

    # Packed items move to suitcase (in_suitcase = True)
    if body.packed_ids:
        await db.closet_items.update_many(
            {"id": {"$in": get_mixed_ids(body.packed_ids)}, "user_id": user["id"]},
            {"$set": {"in_suitcase": True, "updated_at": now_iso}}
        )
    # Unpacked items move back to closet (in_suitcase = False)
    if body.unpacked_ids:
        await db.closet_items.update_many(
            {"id": {"$in": get_mixed_ids(body.unpacked_ids)}, "user_id": user["id"]},
            {"$set": {"in_suitcase": False, "updated_at": now_iso}}
        )

    # Sync Suitcase packing list state in the DB
    active_s = await db.suitcases.find_one({"user_id": user["id"], "status": {"$ne": "completed"}})
    if active_s:
        updated_packing_list = []
        packed_str = [str(x) for x in body.packed_ids]
        unpacked_str = [str(x) for x in body.unpacked_ids]
        for p in active_s.get("packing_list") or []:
            p_id = str(p.get("id") or p.get("closet_item_id") or "")
            if p_id in packed_str:
                p["checked"] = True
            elif p_id in unpacked_str:
                p["checked"] = False
            updated_packing_list.append(p)

        await db.suitcases.update_one(
            {"id": active_s["id"]},
            {"$set": {"packing_list": updated_packing_list, "updated_at": now_iso}}
        )

    return {"status": "success"}


@router.post("/items")
async def add_suitcase_item(
    body: AddSuitcaseItemIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    """Adds a new purchased item directly to the Suitcase (and Closet)."""
    db = get_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    
    item_id = str(uuid.uuid4())
    doc = {
        "id": item_id,
        "user_id": user["id"],
        "source": "Private",
        "title": body.title,
        "name": body.title,
        "category": body.category.lower(),
        "color": body.color,
        "brand": body.brand,
        "price_cents": body.price_cents,
        "currency": body.currency,
        "notes": body.notes,
        "size": body.size,
        "in_suitcase": True,  # added while traveling -> immediately in suitcase
        "created_at": now_iso,
        "updated_at": now_iso
    }
    
    # Save garment in database
    await db.closet_items.insert_one(doc)

    # Append to suitcase packing list
    active_s = await db.suitcases.find_one({"user_id": user["id"], "status": {"$ne": "completed"}})
    if active_s:
        p_list = active_s.get("packing_list") or []
        p_list.append({
            "id": item_id,
            "title": body.title,
            "category": body.category.lower(),
            "checked": True,  # immediately checked/packed
            "is_missing": False,
            "recommendation_source": None,
            "recommendation_url": None
        })
        await db.suitcases.update_one(
            {"id": active_s["id"]},
            {"$set": {"packing_list": p_list, "updated_at": now_iso}}
        )

    # Clean Mongo _id for JSON output
    clean_item = {k: v for k, v in doc.items() if k != "_id"}
    return {"status": "success", "item": clean_item}


@router.delete("/items/{item_id}")
async def delete_suitcase_item(
    item_id: str, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    
    # 1. Return the "deleted" Suitcase item to the Closet (set in_suitcase = False)
    item_id_query = int(item_id) if item_id.isdigit() else item_id
    await db.closet_items.update_one(
        {"id": {"$in": [item_id, item_id_query]}, "user_id": user["id"]},
        {"$set": {"in_suitcase": False, "updated_at": now_iso}}
    )

    # 2. Remove from active suitcase packing list
    active_s = await db.suitcases.find_one({"user_id": user["id"], "status": {"$ne": "completed"}})
    if active_s:
        p_list = active_s.get("packing_list") or []
        filtered_p_list = [p for p in p_list if str(p.get("id") or "") != str(item_id)]
        await db.suitcases.update_one(
            {"id": active_s["id"]},
            {"$set": {"packing_list": filtered_p_list, "updated_at": now_iso}}
        )

    return {"status": "success"}


class SwapSuitcaseItemIn(BaseModel):
    old_item_id: str | None = None
    old_item_title: str | None = None
    new_item_id: str
    scope: str = "suitcase"  # "suitcase" | "outfit"
    outfit_index: int | None = None
    piece_index: int | None = None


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


@router.post("/items/swap")
async def swap_suitcase_item(
    body: SwapSuitcaseItemIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    """Atomically swap an item in the active suitcase (checklist + outfits) and sync closet in_suitcase flags."""
    db = get_db()
    now_iso = datetime.now(timezone.utc).isoformat()

    new_id_query: list[Any] = [body.new_item_id]
    if str(body.new_item_id).isdigit():
        new_id_query.append(int(body.new_item_id))
    new_doc = await db.closet_items.find_one(
        {"id": {"$in": new_id_query}, "user_id": user["id"]},
        {"_id": 0},
    )
    if not new_doc:
        raise HTTPException(status_code=404, detail="Replacement closet item not found")

    active_s = await db.suitcases.find_one({"user_id": user["id"], "status": {"$ne": "completed"}})
    if not active_s:
        raise HTTPException(status_code=404, detail="No active suitcase found")

    new_id_str = str(new_doc["id"])
    old_id_str = str(body.old_item_id) if body.old_item_id else None
    old_title = body.old_item_title

    packing_list: list[dict[str, Any]] = [dict(p) for p in (active_s.get("packing_list") or []) if isinstance(p, dict)]
    outfits: list[dict[str, Any]] = [dict(o) for o in (active_s.get("outfits") or []) if isinstance(o, dict)]

    removed_old = True
    is_outfit_scope = (
        body.scope == "outfit"
        and body.outfit_index is not None
        and body.piece_index is not None
        and 0 <= body.outfit_index < len(outfits)
    )

    if is_outfit_scope:
        target_outfit = dict(outfits[body.outfit_index])  # type: ignore[index]
        target_pieces = [dict(p) for p in (target_outfit.get("items") or [])]
        if 0 <= body.piece_index < len(target_pieces):  # type: ignore[operator]
            old_piece = target_pieces[body.piece_index]  # type: ignore[index]
            if not old_id_str:
                old_id_str = str(old_piece.get("closet_item_id") or old_piece.get("id") or "") or None
            if not old_title:
                old_title = old_piece.get("title") or old_piece.get("name") or old_piece.get("description")
            target_pieces[body.piece_index] = _build_outfit_swap_piece(  # type: ignore[index]
                new_doc,
                fallback_role=str(old_piece.get("role") or old_piece.get("category") or "item"),
            )
            target_outfit["items"] = target_pieces
            outfits[body.outfit_index] = target_outfit  # type: ignore[index]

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
            if isinstance(o.get("items"), list):
                o_copy["items"] = [
                    _build_outfit_swap_piece(new_doc, fallback_role=str(p.get("role") or p.get("category") or "item"))
                    if _matches_suitcase_entry(p, old_id_str, old_title)
                    else p
                    for p in o["items"]
                ]
            if isinstance(o.get("garments"), list):
                o_copy["garments"] = [
                    _build_outfit_swap_piece(new_doc, fallback_role=str(p.get("role") or p.get("category") or "item"))
                    if _matches_suitcase_entry(p, old_id_str, old_title)
                    else p
                    for p in o["garments"]
                ]
            updated_outfits.append(o_copy)
        outfits = updated_outfits

    cleaned_packing = strip_base64_images(packing_list)
    cleaned_outfits = strip_base64_images(outfits)

    await db.suitcases.update_one(
        {"id": active_s["id"], "user_id": user["id"]},
        {"$set": {"packing_list": cleaned_packing, "outfits": cleaned_outfits, "updated_at": now_iso}},
    )

    # Sync closet in_suitcase flags
    new_entry = next((p for p in cleaned_packing if str(p.get("id") or "") == new_id_str), None)
    if new_entry and new_entry.get("checked"):
        await db.closet_items.update_one(
            {"id": {"$in": new_id_query}, "user_id": user["id"]},
            {"$set": {"in_suitcase": True, "updated_at": now_iso}},
        )

    if old_id_str and old_id_str != new_id_str:
        old_still_packed = any(str(p.get("id") or "") == old_id_str for p in cleaned_packing)
        if not old_still_packed:
            old_id_query: list[Any] = [old_id_str]
            if old_id_str.isdigit():
                old_id_query.append(int(old_id_str))
            await db.closet_items.update_one(
                {"id": {"$in": old_id_query}, "user_id": user["id"]},
                {"$set": {"in_suitcase": False, "updated_at": now_iso}},
            )

    clean_suitcase = {
        **{k: v for k, v in active_s.items() if k != "_id"},
        "packing_list": cleaned_packing,
        "outfits": cleaned_outfits,
        "updated_at": now_iso,
    }
    return {
        "status": "success",
        "suitcase": clean_suitcase,
        "removed_old_from_suitcase": removed_old,
    }


@router.post("/enter-location")
async def enter_suitcase_location(
    body: EnterLocationIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    """Triggered when user enters a location (danger zone/holy place). Sends appropriate outfit advice push alerts."""
    db = get_db()
    safety_context = get_safety_knowledge(query_text=body.location, max_chars=2500)
    target_lang = (body.language or user.get("preferred_language") or "en").lower().split("-")[0]
    if target_lang == "iw":
        target_lang = "he"
    lang_name = LANG_NAMES.get(target_lang, "English")

    prompt = (
        f"You are a travel modesty and safety advisor. Given the user's location '{body.location}', "
        f"determine if it is a danger modesty zone (where inappropriate outfit can lead to court-martial/death, like Iran) "
        f"or a holy/cultural place (e.g. temples, churches, mosques) that requires specific modest outfits.\n"
        f"Use the attached guidelines:\n{safety_context}\n\n"
        f"CRITICAL LANGUAGE REQUIREMENT: Write 'alert_title' and 'alert_body' strictly in natural, idiomatic {lang_name} ('{target_lang}').\n\n"
        f"Respond ONLY with a JSON object in this format:\n"
        f'{{"is_danger_zone": boolean, "is_holy_place": boolean, "alert_title": string, "alert_body": string}}'
    )

    from app.services.auth import resolve_user_gemini_api_key, resolve_user_gemini_model
    user_api_key = resolve_user_gemini_api_key(user)
    user_model = resolve_user_gemini_model(user)

    resp_str = await generate_text(
        user_text=prompt,
        response_mime_type="application/json",
        max_tokens=512,
        api_key=user_api_key,
        model=user_model,
        user=user,
        skip_translation=True,
    )
    res = _parse_suitcase_json(resp_str)

    if res.get("is_danger_zone") or res.get("is_holy_place"):
        # Send push notification immediately
        await send_push_notification(
            user_id=user["id"],
            title=res.get("alert_title") or "Modesty Warning! ⚠️",
            body=res.get("alert_body") or f"Modest dress code required in this area."
        )

    return {"status": "success", "analysis": res}


@router.get("/archive")
async def get_suitcase_archives(user: dict = Depends(get_current_user)) -> list[dict[str, Any]]:
    db = get_db()
    cursor = db.suitcase_archives.find({"user_id": user["id"]}).sort([("created_at", -1)])
    return [{k: v for k, v in doc.items() if k != "_id"} async for doc in cursor]

@router.delete("/archive")
async def delete_suitcase_archives(
    ids: str = Query(..., description="Comma separated list of archive IDs to delete"),
    user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    db = get_db()
    id_list = [i.strip() for i in ids.split(",") if i.strip()]
    if not id_list:
        return {"status": "error", "message": "No IDs provided"}
    
    result = await db.suitcase_archives.delete_many(
        {"id": {"$in": id_list}, "user_id": user["id"]}
    )
    return {"status": "success", "deleted_count": result.deleted_count}
