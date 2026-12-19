"""Pure in-process safety RAG, prompt normalization, parsing, and matching helpers for Suitcase Packing."""
from __future__ import annotations

import json
import logging
import os
import re
from typing import Any

from app.services.i18n import LANG_NAMES
from app.services.suitcase_curator import normalize_suitcase_item_role

logger = logging.getLogger(__name__)

KNOWLEDGE_PATH = os.path.join(os.path.dirname(__file__), "travel_safety_knowledge.md")

_KNOWLEDGE_CACHE: dict[str, tuple[float, str]] = {}


def _read_safety_knowledge_file(path: str = KNOWLEDGE_PATH) -> str:
    try:
        if not os.path.exists(path):
            return ""
        mtime = os.path.getmtime(path)
        cached = _KNOWLEDGE_CACHE.get(path)
        if cached and cached[0] == mtime:
            return cached[1]
        with open(path, "r", encoding="utf-8") as f:
            text = f.read()
        _KNOWLEDGE_CACHE[path] = (mtime, text)
        return text
    except Exception as exc:
        logger.error("Failed to read safety knowledge file: %s", exc)
        return ""


def get_safety_knowledge(
    query_text: str | None = None,
    max_chars: int | None = None,
    *,
    raw_text: str | None = None,
) -> str:
    """Return full or relevance-scored sections from travel_safety_knowledge.md (cached by mtime)."""
    full_text = _read_safety_knowledge_file() if raw_text is None else raw_text
    if not full_text:
        return ""

    if not query_text and max_chars is None:
        return full_text

    sections = [s.strip() for s in full_text.split("\n---\n") if s.strip()]
    if len(sections) <= 1:
        return full_text[:max_chars] if max_chars else full_text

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
        t
        for t in re.split(
            r"[^a-zA-Z0-9\u0590-\u05FF\u0600-\u06FF\u0400-\u04FF\u0900-\u097F\u4e00-\u9fff]+",
            q_low,
        )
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

        if kw_line and q_low:
            for kw in [k.strip() for k in kw_line.split(",") if k.strip()]:
                if len(kw) >= 3 and kw in q_low:
                    score += 30 if " " in kw else 18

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
    if baseline_sec and (
        not chosen
        or max_chars is None
        or sum(len(c) for c in chosen) + len(baseline_sec) <= (max_chars or 8000)
    ):
        chosen.append(baseline_sec)

    if not chosen:
        chosen = [
            re.sub(r"^Keywords:.*$\n?", "", s, flags=re.MULTILINE).strip()
            for s in candidate_sections[:3]
        ]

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


def has_foreign_script(text: str | None, target_lang: str | None) -> bool:
    """Return True when text contains a non-Latin script foreign to target_lang."""
    if not text or not isinstance(text, str):
        return False
    code = (target_lang or "en").lower().split("-")[0]
    if code == "iw":
        code = "he"
    for script_lang, pattern in _FOREIGN_SCRIPT_RES.items():
        if script_lang == code:
            continue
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
    cid = item.get("closet_item_id") or item.get("id")
    if cid is not None:
        cid_str = str(cid).strip()
        if alias_map and cid_str in alias_map:
            return alias_map[cid_str]
        match = next((i for i in closet_items if str(i.get("id") or "") == cid_str), None)
        if match:
            return match
    desc = (item.get("description") or item.get("title") or "").lower().strip()
    if desc:
        for i in closet_items:
            title = (i.get("title") or "").lower().strip()
            name = (i.get("name") or "").lower().strip()
            if (title and (title in desc or desc in title)) or (name and (name in desc or desc in name)):
                return i
    return None


def get_default_missing_desc_for_role(role: str, destination: str = "") -> str:
    """Provide a helpful, context-specific description for a missing garment role."""
    dest_low = (destination or "").lower()
    is_modest_dest = any(
        k in dest_low
        for k in ("morocco", "marrakech", "egypt", "cairo", "dubai", "uae", "jordan", "מרקש", "מרוקו", "דובאי", "קהיר")
    )
    norm_r = normalize_suitcase_item_role(role)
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


MODESTY_KEYWORDS = (
    "modesty", "modest", "cover", "shoulder", "knee", "cleavage", "chest",
    "dress code", "sacred", "holy", "mosque", "temple", "church", "shrine",
    "religious", "sleeve", "scarf", "hijab", "abaya", "swimwear", "swimsuit",
    "shorts", "revealing", "attire", "צניעות", "צנוע", "כיסוי", "ברכיים",
    "כתפיים", "מחשוף", "חזה", "שמלה", "חצאית", "מסגד", "מסגדים", "מקדש",
    "כנסייה", "אתרי קודש", "קוד לבוש", "שרוולים", "בגד ים", "בגדי ים",
    "כיסוי ראש", "רעלה", "חיג'אב", "עבאיה", "גלביה", "לבוש מכבד",
)

SAFETY_KEYWORDS = (
    "safety", "security", "warning", "caution", "pickpocket", "pickpocketing",
    "theft", "thief", "thieves", "steal", "valuables", "wallet", "alley",
    "alleys", "unlit", "dark", "nighttime", "evening", "scam", "danger",
    "dangerous", "crime", "police", "בטיחות", "ביטחון", "אזהרה", "אזהרות",
    "כיוס", "כייס", "כייסים", "גניבה", "גנבים", "חפצי ערך", "ארנק", "סמטאות",
    "סמטה", "חשוך", "חשוכות", "מוארות", "שעות הערב", "לילה", "תרמית",
    "הונאה", "סכנה", "אזור מסוכן", "זהירות", "שמירה", "שוד", "משטרה",
)

_PREFIX_CLEAN_RE = re.compile(
    r"^(?:הנחיות\s*צניעות(?:\s*וקוד\s*לבוש)?|אזהרות\s*בטיחות(?:\s*וביטחון)?|"
    r"modesty\s*(?:&|and)?\s*dress\s*code|safety\s*(?:&|and)?\s*security|"
    r"modesty\s*notes|safety\s*notes|[\*\-\#\>\s\:\•])+\s*:\s*",
    re.IGNORECASE,
)


def clean_prefix(text: str) -> str:
    s = (text or "").strip()
    while True:
        m = _PREFIX_CLEAN_RE.match(s)
        if m:
            s = s[m.end() :].strip()
        else:
            break
    return re.sub(r"^[\*\-\#\>\s\:\•]+", "", s).strip()


def deduplicate_sentences(text: str | None) -> str:
    """Remove duplicate sentences, paragraphs, or prefixes while preserving order."""
    if not text:
        return ""

    raw_lines = [line.strip() for line in str(text).splitlines() if line.strip()]
    cleaned_sentences: list[str] = []
    seen_normalized: set[str] = set()

    for line in raw_lines:
        line_clean = clean_prefix(line)
        if not line_clean:
            continue
        parts = [p.strip() for p in re.split(r"(?<=[.!?。])\s+", line_clean) if p.strip()]
        if not parts:
            parts = [line_clean]

        for part in parts:
            s = clean_prefix(part)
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


def separate_modesty_and_safety(
    cultural: str | None,
    danger: str | None,
    fallback_notes: str | None = None,
) -> tuple[str, str]:
    """Ensure cultural_guidelines holds modesty rules and danger_zones_info holds safety alerts."""
    candidates: list[str] = []
    for src in (cultural, danger, fallback_notes):
        if src and isinstance(src, str):
            for line in src.splitlines():
                line_clean = clean_prefix(line)
                if not line_clean:
                    continue
                parts = [p.strip() for p in re.split(r"(?<=[.!?。])\s+", line_clean) if p.strip()]
                candidates.extend(parts or [line_clean])

    modesty_sentences: list[str] = []
    safety_sentences: list[str] = []
    seen_modesty: set[str] = set()
    seen_safety: set[str] = set()

    for c in candidates:
        s = clean_prefix(c)
        if not s:
            continue
        s_low = s.lower()
        norm = re.sub(r"[^\w\u0590-\u05FF\u0600-\u06FF\u4e00-\u9fff]", "", s).lower().strip()
        norm = " ".join(norm.split())
        if not norm or len(norm) < 3:
            continue

        is_modesty = any(k in s_low for k in MODESTY_KEYWORDS)
        is_safety = any(k in s_low for k in SAFETY_KEYWORDS)

        if is_modesty and not is_safety:
            if norm not in seen_modesty:
                seen_modesty.add(norm)
                modesty_sentences.append(s)
        elif is_safety and not is_modesty:
            if norm not in seen_safety:
                seen_safety.add(norm)
                safety_sentences.append(s)
        elif is_modesty and is_safety:
            modesty_hits = sum(1 for k in MODESTY_KEYWORDS if k in s_low)
            safety_hits = sum(1 for k in SAFETY_KEYWORDS if k in s_low)
            if modesty_hits >= safety_hits:
                if norm not in seen_modesty:
                    seen_modesty.add(norm)
                    modesty_sentences.append(s)
            else:
                if norm not in seen_safety:
                    seen_safety.add(norm)
                    safety_sentences.append(s)
        else:
            if cultural and s in cultural and norm not in seen_modesty:
                seen_modesty.add(norm)
                modesty_sentences.append(s)
            elif danger and s in danger and norm not in seen_safety:
                seen_safety.add(norm)
                safety_sentences.append(s)

    return (
        deduplicate_sentences(" ".join(modesty_sentences)),
        deduplicate_sentences(" ".join(safety_sentences)),
    )


def extract_safety_fallback_line(safety_context: str, keywords: tuple[str, ...]) -> str:
    """Return the first meaningful sentence matching keywords from safety RAG text."""
    if not safety_context:
        return ""
    for line in safety_context.splitlines():
        line_clean = clean_prefix(line)
        line_low = line_clean.lower()
        if any(k in line_low for k in keywords):
            if len(line_clean) > 20 and not line_clean.startswith("##") and "keywords:" not in line_low:
                return line_clean
    return ""


KNOWN_DESTINATIONS_GEO: dict[str, tuple[float, float]] = {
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


def parse_suitcase_json(raw: Any) -> dict[str, Any]:
    """Resiliently parse and repair JSON emitted by Gemini for Suitcase endpoints."""
    if isinstance(raw, dict):
        parsed: dict[str, Any] | None = raw
    else:
        text = (raw or "").strip()
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip())
        parsed = None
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


_IMAGE_URL_KEYS = frozenset(
    {
        "thumbnail_data_url",
        "reconstructed_image_url",
        "clean_image_url",
        "segmented_image_url",
        "original_image_url",
    }
)


def strip_base64_images(val: Any) -> Any:
    if isinstance(val, dict):
        return {k: strip_base64_images(v) for k, v in val.items() if k not in _IMAGE_URL_KEYS}
    if isinstance(val, list):
        return [strip_base64_images(item) for item in val]
    return val
