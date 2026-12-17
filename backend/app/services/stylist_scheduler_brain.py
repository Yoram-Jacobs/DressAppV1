"""AI Stylist Scheduler Brain Service (Phase Scheduler)."""
from __future__ import annotations

import logging
import re
import uuid
from datetime import datetime, timezone, timedelta
from typing import Any

from app.db.database import get_db
from app.services.gemini_stylist import gemini_stylist_service
from app.services.marketplace_search import suggest_for_query
from app.services import repos
from app.services.keyed_prompts import PROMPT_SCHEDULED_OUTFIT, KEY_SCHEDULED_OUTFIT

logger = logging.getLogger(__name__)


SYNONYMS = {
    "עבודה": ["עבודה", "work", "workwear", "בגדי עבודה"],
    "work": ["work", "עבודה", "workwear", "בגדי עבודה"],
    "workwear": ["workwear", "בגדי עבודה", "work", "עבודה"],
    "בגדי עבודה": ["בגדי עבודה", "workwear", "עבודה", "work"],
    "business": ["business", "עסקים", "business-casual", "business casual", "formal", "office", "משרד"],
    "business casual": ["business casual", "business-casual", "smart casual", "smart-casual", "office", "משרד"],
    "business-casual": ["business-casual", "business casual", "smart-casual", "smart casual", "office", "משרד"],
    "smart-casual": ["smart-casual", "smart casual", "business-casual", "business casual", "office", "משרד"],
    "smart casual": ["smart-casual", "smart casual", "business-casual", "business casual", "office", "משרד"],
    "office": ["office", "משרד", "business", "business-casual", "smart-casual", "formal"],
    "משרד": ["משרד", "office", "business", "business-casual", "smart-casual", "formal"],
    "casual": ["casual", "יומיום", "יומיומי", "קז'ואל", "everyday", "everyday wear"],
    "יומיום": ["casual", "יומיום", "יומיומי", "קז'ואל", "everyday", "everyday wear"],
    "יומיומי": ["casual", "יומיום", "יומיומי", "קז'ואל", "everyday", "everyday wear"],
    "קיץ": ["קיץ", "summer", "summer wear", "poolwear", "beachwear"],
    "summer": ["קיץ", "summer", "summer wear", "poolwear", "beachwear"],
    "winter": ["חורף", "winter", "winter wear", "snow", "cold"],
    "חורף": ["חורף", "winter", "winter wear", "snow", "cold"],
}

_PROMPT_CLEAN_PREFIX_RE = re.compile(
    r"^(?:ו|ה)?(?:כולל|הכולל|וכולל|כוללת|הכוללת|וכוללת|עם|ועם|בלי|וגם|גם|בצבע|צבע|של|את|including|with|without|and|also|in|in\s+color)\s+",
    re.IGNORECASE,
)

_STOPWORDS_PROMPT = {
    "לביקור", "משפחה", "ביקור", "המבוסס", "מבוסס", "אופנה", "מודרנית", "משובחת",
    "כולל", "הכולל", "כוללת", "הכוללת", "וכולל", "וכוללת", "עם", "ועם", "בלי", "וגם",
    "גם", "של", "את", "בצבע", "צבע", "לבוש", "בגדי", "בגד", "מתאים", "הולם", "עבור", "בשביל",
    "including", "with", "without", "and", "also", "for", "visit", "family", "based",
    "modern", "fine", "fashion", "outfit", "wearing", "wear", "color", "coloured", "colored",
    "suitable", "appropriate", "look", "style", "the", "a", "an", "of", "in", "to",
}

def _stem_kw(w: str) -> str:
    w = w.lower().strip(".,:;!?\"'()")
    if len(w) >= 5 and w.startswith(("ו", "ה", "ב", "כ", "ל", "מ", "ש")):
        w_sub = w[1:]
        if len(w_sub) >= 3:
            w = w_sub
    if len(w) >= 5 and w.endswith("ות"):
        return w[:-2]
    if len(w) >= 5 and w.endswith("ים"):
        return w[:-2]
    if len(w) >= 4 and w.endswith(("ת", "ה")):
        return w[:-1]
    if len(w) >= 5 and w.endswith("ing"):
        return w[:-3]
    if len(w) >= 4 and w.endswith("ed"):
        return w[:-2]
    if len(w) >= 4 and w.endswith("es"):
        return w[:-2]
    if len(w) >= 4 and w.endswith("s"):
        return w[:-1]
    return w

def norm_category(cat: Any) -> str:
    """Normalize raw clothing categories into standard taxonomy tokens."""
    s = str(cat or "").strip().lower().replace(" ", "_").replace("-", "_")
    if s in (
        "top", "tops", "base_layer", "baselayer", "first_layer", "inner_layer",
        "shirt", "shirts", "t_shirt", "tshirt", "tshirts",
        "polo", "sweater", "sweaters", "blouse", "blouses", "hoodie",
        "hoodies", "tank", "tank_top", "tanktop", "crop_top", "sweatshirt",
        "cardigan", "knitwear", "topwear", "חלק_עליון", "שכבת_בסיס", "חולצה", "חולצות",
        "גופייה", "גופיה", "סוודר", "קפוצ'ון", "עליון", "قميص", "بلوزة", "طبقة_أساسية",
        "basisschicht", "capa_base", "couche_de_base", "आधार_परत", "strato_base",
        "ベースレイヤー", "basislaag", "camada_base", "базовый_слой", "基础层"
    ):
        return "top"
    if s in (
        "bottom", "bottoms", "pants", "shorts", "jeans", "skirt", "skirts",
        "trousers", "joggers", "leggings", "sweatpants", "chinos", "slacks",
        "bottomwear", "חלק_תחתון", "מכנסיים", "מכנס", "ג'ינס", "שורטס",
        "חצאית", "תחתון", "טייץ", "טייטס", "ברמודה", "بنطلون", "سروال", "تنورة"
    ):
        return "bottom"
    if s in (
        "footwear", "shoes", "shoe", "sneakers", "sneaker", "boots", "boot",
        "sandals", "sandal", "heels", "heel", "loafers", "loafer", "slides",
        "slippers", "flats", "נעליים", "נעל", "מגפיים", "סנדלים", "כפכפים",
        "הנעלה", "מוקסינים", "حذاء", "صندل"
    ):
        return "shoes"
    if s in (
        "dress", "dresses", "jumpsuit", "jumpsuits", "suit", "suits", "overall",
        "overalls", "dungaree", "dungarees", "full_body", "full_body_suit",
        "romper", "gown", "tracksuit", "bodysuit", "unitard",
        "שמלה", "שמלות", "אוברול", "סרבל", "فستان"
    ):
        return "dress"
    if s in (
        "outerwear", "mid_layer", "midlayer", "middle_layer", "insulating_layer",
        "outer_layer", "outer_layer_/_shell", "outer_layer_shell", "outer_shell", "shell", "shell_layer",
        "jacket", "jackets", "coat", "coats", "blazer",
        "blazers", "parka", "trench", "vest", "overcoat",
        "עליונית", "שכבת_ביניים", "שכבה_חיצונית_/_מעטפת", "שכבה_חיצונית", "מעטפת",
        "ז'קט", "ג'קט", "מעיל", "בלייזר", "וסט", "מקטורן",
        "جاكيت", "معطف", "طبقة_متوسطة", "طبقة_خارجية_/_واقية", "طبقة_خارجية",
        "zwischenschicht", "capa_intermedia", "couche_intermédiaire", "couche_intermediaire",
        "strato_intermedio", "tussenlaag", "camada_intermediária", "camada_intermediaria",
        "средний_слой", "中间层", "ミドルレイヤー", "मध्य_परत",
        "außenschicht_/_shell", "außenschicht", "capa_exterior_/_shell", "capa_exterior",
        "couche_externe_/_shell", "couche_externe", "strato_esterno_/_guscio", "strato_esterno",
        "buitenlaag_/_shell", "buitenlaag", "camada_externa_/_shell", "camada_externa",
        "внешний_слой_/_защитная_оболочка", "внешний_слой", "外层_/_防护壳", "外层",
        "アウターレイヤー／シェル", "アウターレイヤー", "बाहरी_परत_/_शेल", "बाहरी_परत"
    ):
        return "outerwear"
    return "accessory"


_GARMENT_CONCEPT_PATTERNS: dict[str, tuple[str, ...]] = {
    "short_sleeve": ("short sleeve", "short-sleeve", "short sleeves", "שרוול קצר", "שרוולים קצרים", "חולצה קצרה", "קצרות", "קצרה"),
    "long_sleeve": ("long sleeve", "long-sleeve", "long sleeves", "שרוול ארוך", "שרוולים ארוכים", "חולצה ארוכה", "ארוכות", "ארוכה"),
    "tshirt": ("t-shirt", "t shirt", "tshirt", "tee", "tees", "טי שירט", "טי-שירט", "חולצת טי", "טישירט"),
    "shirt": ("shirt", "shirts", "blouse", "polo", "button-down", "button down", "חולצה", "חולצות"),
    "shorts": ("shorts", "bermuda", "שורטס", "מכנסיים קצרים", "מכנס קצר", "ברמודה"),
    "pants": ("pants", "trousers", "slacks", "chinos", "jeans", "cargo", "מכנסיים", "מכנס", "ג'ינס", "דגמ\"ח"),
    "jeans": ("jeans", "denim", "ג'ינס", "ג׳ינס"),
    "hoodie": ("hoodie", "hoodies", "sweatshirt", "sweatshirts", "קפוצ'ון", "סווטשירט"),
    "sweater": ("sweater", "sweaters", "cardigan", "knit", "סוודר", "קרדיגן"),
    "tank": ("tank top", "tank", "sleeveless", "גופייה", "גופיה", "ללא שרוולים"),
    "blazer": ("blazer", "suit", "jacket", "coat", "בלייזר", "חליפה", "ז'קט", "ג'קט", "מעיל"),
    "sneakers": ("sneaker", "sneakers", "סניקרס", "נעלי ספורט"),
    "boots": ("boot", "boots", "work boots", "safety shoes", "מגפיים", "נעלי בטיחות", "נעלי עבודה"),
    "sandals": ("sandal", "sandals", "flip flop", "flip-flop", "slides", "סנדלים", "כפכפים"),
}


def _extract_item_text(item: dict[str, Any]) -> str:
    parts = [
        item.get("title"),
        item.get("name"),
        item.get("sub_category"),
        item.get("item_type"),
        item.get("category"),
        item.get("dress_code"),
        item.get("material"),
        item.get("description"),
        item.get("sleeve_length"),
        item.get("color"),
    ]
    for k in ("tags", "custom_tags", "cultural_tags"):
        vals = item.get(k) or []
        if isinstance(vals, list):
            parts.extend(str(v) for v in vals if v)
    return " ".join(str(p).lower().strip() for p in parts if p)


def _item_matches_concepts(item: dict[str, Any], concepts: set[str]) -> bool:
    if not concepts:
        return False
    text = _extract_item_text(item)
    cat = norm_category(item.get("category"))
    for c in concepts:
        pats = _GARMENT_CONCEPT_PATTERNS.get(c, ())
        matched = any(p in text for p in pats)
        if c == "short_sleeve":
            # T-shirts / polos are short-sleeve unless explicitly marked long-sleeve or sleeveless
            if "long sleeve" in text or "long-sleeve" in text or "ארוך" in text or "sleeveless" in text or "ללא שרוולים" in text:
                matched = False
            elif not matched and cat == "top" and any(p in text for p in _GARMENT_CONCEPT_PATTERNS["tshirt"]):
                matched = True
        elif c == "long_sleeve":
            if "short sleeve" in text or "short-sleeve" in text or "קצר" in text:
                matched = False
            elif not matched and cat == "top" and any(w in text for w in ("sweater", "hoodie", "sweatshirt", "cardigan", "סוודר", "קפוצ'ון")):
                matched = True
        elif c == "shorts":
            if cat not in ("bottom", "accessory") and cat != "":
                # Only bottoms can be shorts
                if cat in ("top", "shoes", "outerwear"):
                    matched = False
        elif c == "pants":
            if any(sp in text for sp in _GARMENT_CONCEPT_PATTERNS["shorts"]):
                matched = False
        if not matched:
            return False
    return True


def _extract_clause_concepts(text: str) -> set[str]:
    low = f" {text.lower().strip()} "
    found: set[str] = set()
    for concept, pats in _GARMENT_CONCEPT_PATTERNS.items():
        if any(p in low for p in pats):
            found.add(concept)
    # If clause mentions short-sleeve t-shirt, refine "shirt" vs "tshirt" so generic "shirt" isn't required separately
    if "tshirt" in found and "shirt" in found and "t-shirt" in low or "t shirt" in low or "טי" in low:
        found.discard("shirt")
    # If clause mentions shorts, don't treat generic pants tokens as separate requirement
    if "shorts" in found and "pants" in found and not any(w in low for w in ("long pants", "trousers", "jeans", "מכנסיים ארוכים")):
        found.discard("pants")
    return found


_NEG_PREFIX_RE = re.compile(
    r"(?:^|\b)(?:never|don't|do not|avoid|without|no|not)(?:\b|$)|(?:לעולם לא|אף פעם לא|בלי|ללא|אל)",
    re.IGNORECASE,
)
_PAIR_CONN_RE = re.compile(r"\s+(?:with|paired with|alongside|together with|עם|ביחד עם)\s+", re.IGNORECASE)
_MANDATE_RE = re.compile(
    r"(?:^|\b)(?:always|only|must|prefer)(?:\b|$)|(?:תמיד|רק|חובה|העדף)",
    re.IGNORECASE,
)
_NO_MIX_DRESS_CODE_RE = re.compile(
    r"(?:לא|אף\s*פעם\s*לא|לעולם\s*לא|אל|בלי|ללא)\s+(?:לשלב|תשלב|לערבב|תערבב)[^.;!,\n]*?קוד(?:י)?\s*לבוש"
    r"|קוד\s+לבוש\s+אחיד"
    r"|(?:never|don'?t|do\s+not|avoid|no|not)\s+(?:mix|combine|pair|wear)[^.;!,\n]*?(?:different\s+dress\s*codes?|mixed\s+dress\s*codes?|dress\s*codes?)"
    r"|(?:same|uniform|consistent|matching)\s+dress\s*code",
    re.IGNORECASE,
)


def _canonical_dress_code(item: dict[str, Any]) -> str:
    """Normalize an item's explicit dress_code slug (e.g., 'Smart-casual' -> 'smart_casual')."""
    raw = str(item.get("dress_code") or "").strip().lower()
    if not raw:
        return ""
    norm = raw.replace("-", "_").replace(" ", "_")
    aliases = {
        "smart": "smart_casual",
        "business_casual": "smart_casual",
        "casual_wear": "casual",
        "casualwear": "casual",
        "loungewear": "casual",
        "lounge": "casual",
        "sleepwear": "casual",
        "homewear": "casual",
        "sport": "sporty",
        "athletic": "sporty",
        "active": "sporty",
        "יומיומי": "casual",
        "יומיום": "casual",
        "קזואל": "casual",
        "בגדי_בית": "casual",
        "בגדי_פנאי": "casual",
        "סמארט_קזואל": "smart_casual",
        "אלגנטי_יומיומי": "smart_casual",
        "עסקי": "business",
        "רשמי": "formal",
    }
    return aliases.get(norm, norm)


def _description_forbids_dress_code_mixing(description: str | None) -> bool:
    if not description or not description.strip():
        return False
    return bool(_NO_MIX_DRESS_CODE_RE.search(description))


def resolve_scheduler_preferences(
    user: dict[str, Any] | None,
    occasion: str | None = None,
) -> dict[str, Any]:
    """Resolve unified scheduler preferences: base style, free-text description, and filter tags."""
    sched = (user or {}).get("scheduler_settings") or {}
    raw_style_opt = str(sched.get("style_option") or sched.get("style") or "").strip()
    raw_dress_for = str(sched.get("style_dress_for") or "").strip()
    raw_custom = str(sched.get("custom_style") or "").strip()
    raw_desc = sched.get("description")

    selected_tags_raw = sched.get("selected_tags")
    filter_tags: list[str] = []
    if isinstance(selected_tags_raw, list) and selected_tags_raw:
        filter_tags = [str(t).strip() for t in selected_tags_raw if t and str(t).strip()]
    elif raw_style_opt == "tags" and raw_custom:
        filter_tags = [t.strip() for t in raw_custom.replace(";", ",").split(",") if t.strip()]

    is_tags_filter = bool(filter_tags) or (raw_style_opt == "tags")

    if raw_desc is not None and str(raw_desc).strip():
        description = str(raw_desc).strip()
    elif raw_style_opt != "tags" and raw_custom:
        description = raw_custom
    else:
        description = ""

    if raw_style_opt == "custom":
        effective_style = (
            description
            or (raw_dress_for if raw_dress_for not in ("custom", "tags", "daily", "default", "") else "")
            or "casual"
        )
    elif raw_style_opt == "tags":
        effective_style = ", ".join(filter_tags) if filter_tags else (description or "casual")
    elif raw_style_opt and raw_style_opt not in ("daily", "default"):
        effective_style = raw_style_opt
    elif raw_dress_for and raw_dress_for not in ("daily", "default", "custom", "tags"):
        effective_style = raw_dress_for
    elif filter_tags:
        effective_style = ", ".join(filter_tags)
    elif description:
        effective_style = description
    elif occasion and occasion != "daily":
        effective_style = occasion.strip()
    else:
        effective_style = "casual"

    return {
        "style_option": raw_style_opt or "casual",
        "effective_style": effective_style,
        "description": description,
        "filter_tags": filter_tags,
        "is_tags_filter": is_tags_filter,
    }


def _extract_pairing_prohibitions(description: str | None) -> list[tuple[set[str], set[str]]]:
    if not description or not description.strip():
        return []
    pairs: list[tuple[set[str], set[str]]] = []
    for clause in re.split(r"[.;!,\n]+", description):
        cl = clause.strip()
        if not cl or not _NEG_PREFIX_RE.search(cl):
            continue
        m = _PAIR_CONN_RE.search(cl)
        if not m:
            continue
        left = cl[:m.start()]
        right = cl[m.end():]
        lc = _extract_clause_concepts(left)
        rc = _extract_clause_concepts(right)
        if lc and rc:
            pairs.append((lc, rc))
    return pairs


def violates_description_pairing(
    outfit_items: list[dict[str, Any]],
    description: str | None,
    item_lookup: dict[str, dict[str, Any]] | None = None,
) -> bool:
    """Return True if an outfit combination violates pairing or uniform dress-code rules in description."""
    if not description or not outfit_items:
        return False
    resolved_items: list[dict[str, Any]] = []
    for it in outfit_items:
        cid = str(it.get("closet_item_id") or it.get("id") or "")
        base = item_lookup.get(cid, {}) if item_lookup else {}
        resolved_items.append({**base, **it})

    if _description_forbids_dress_code_mixing(description):
        distinct_dcs = {
            dc for dc in (_canonical_dress_code(it) for it in resolved_items) if dc
        }
        if len(distinct_dcs) > 1:
            return True

    pairs = _extract_pairing_prohibitions(description)
    if not pairs:
        return False

    for left_c, right_c in pairs:
        left_hits = [idx for idx, it in enumerate(resolved_items) if _item_matches_concepts(it, left_c)]
        right_hits = [idx for idx, it in enumerate(resolved_items) if _item_matches_concepts(it, right_c)]
        if left_hits and right_hits:
            for li in left_hits:
                for ri in right_hits:
                    if li != ri or len(resolved_items) == 1:
                        return True
    return False


def _score_description_preferences(item: dict[str, Any], description: str | None) -> int:
    """Score a garment against positive mandates and single-item exclusions in user description."""
    if not description or not description.strip():
        return 0
    delta = 0
    cat = norm_category(item.get("category"))
    for clause in re.split(r"[.;!,\n]+", description):
        cl = clause.strip()
        if not cl:
            continue
        is_neg = bool(_NEG_PREFIX_RE.search(cl))
        is_pair = bool(_PAIR_CONN_RE.search(cl))
        concepts = _extract_clause_concepts(cl)
        if is_neg and is_pair:
            # Handled at outfit combination level (do not penalize items individually)
            continue
        if is_neg:
            if concepts and _item_matches_concepts(item, concepts):
                return -150
            continue
        if not concepts:
            continue
        top_concepts = {"short_sleeve", "long_sleeve", "tshirt", "shirt", "hoodie", "sweater", "tank"}
        bottom_concepts = {"shorts", "pants", "jeans"}
        shoe_concepts = {"sneakers", "boots", "sandals"}
        applies_cat = None
        if concepts & top_concepts:
            applies_cat = "top"
        elif concepts & bottom_concepts:
            applies_cat = "bottom"
        elif concepts & shoe_concepts:
            applies_cat = "shoes"

        is_mandate = bool(_MANDATE_RE.search(cl))
        if _item_matches_concepts(item, concepts):
            delta += 120 if is_mandate else 50
        elif is_mandate and applies_cat and cat == applies_cat:
            delta -= 200
    return delta


def calculate_garment_style_score(
    item: dict, 
    style_dress_for: str | None, 
    is_tags_mode: bool = False,
    occupation: str | None = None,
    respect_occupation: bool = False,
    user_gender: str | None = None,
    description: str | None = None,
    suit_group_ids: set[str] | None = None,
) -> int:
    brand = str(item.get("brand") or "").lower()
    title = str(item.get("title") or item.get("name") or "").lower()
    sub_cat = str(item.get("sub_category") or item.get("item_type") or "").lower()
    cat = norm_category(item.get("category"))
    dress_code = str(item.get("dress_code") or "").lower()
    material = str(item.get("material") or "").lower()
    item_desc = str(item.get("description") or "").lower()
    tags = [str(t).lower().strip() for t in (item.get("tags") or []) if t]
    custom_tags = [str(t).lower().strip() for t in (item.get("custom_tags") or []) if t]
    cultural_tags = [str(t).lower().strip() for t in (item.get("cultural_tags") or []) if t]
    all_text = f"{title} {brand} {sub_cat} {cat} {dress_code} {material} {item_desc} {' '.join(tags)} {' '.join(custom_tags)} {' '.join(cultural_tags)}"

    # Immediate gender sanity constraint
    user_gender_norm = str(user_gender or "").lower().strip()
    if user_gender_norm in ("male", "man", "men", "גבר"):
        g = str(item.get("gender") or "").lower()
        if g in ("female", "women"):
            return -100
        if cat in ("dress", "skirt") or sub_cat in ("dress", "skirt", "שמלה", "חצאית", "טייץ", "טייטס", "leggings", "tights", "jeggings"):
            return -100
        from app.services.fashion_rules_rag import FEMALE_GARMENT_RE
        if FEMALE_GARMENT_RE.search(all_text):
            if not ("men" in title or "גברים" in title or g in ("male", "men")):
                return -100
        if any(w in all_text for w in ("ladies", "נשים", "גופיית כתפיות", "בולרו", "bolero", "heels", "עקבים", "stiletto")):
            if not ("men" in title or "גברים" in title or g in ("male", "men")):
                return -100

    elif user_gender_norm in ("female", "woman", "women", "אישה"):
        g = str(item.get("gender") or item.get("target_gender") or "").lower()
        if g in ("male", "men", "גבר", "גברים"):
            if any(w in all_text for w in ("men's", "mens", "גברים", "גבר", "boxers", "בוקסר", "תחתונים לגבר", "trunks")):
                return -100


    if not style_dress_for and not (respect_occupation and occupation) and not (description and description.strip()):
        return 0
        
    prompt_lower = (style_dress_for or "").strip().lower()
    score = 0

    # 0. Apply explicit user free-text Description mandates & exclusions
    if description and description.strip():
        desc_score = _score_description_preferences(item, description)
        if desc_score <= -100:
            return desc_score
        score += desc_score
    
    # 1. Expand synonyms for prompt_lower and individual tag tokens
    # When user provides multiple tags (e.g. "Work, Summer, Solid" or "עבודה, קיץ"),
    # split by commas and evaluate each tag token as well as the full prompt.
    if prompt_lower:
        tokens = [t.strip() for t in prompt_lower.replace(";", ",").split(",") if t.strip()]
        if not tokens:
            tokens = [prompt_lower]

        syns = set()
        for tok in tokens:
            syns.add(tok)
            syns.update(SYNONYMS.get(tok, []))
        syns.add(prompt_lower)
        syns.update(SYNONYMS.get(prompt_lower, []))
        
        # Direct tag or custom tag match (Massive priority boost per matched tag)
        for tok in tokens:
            tok_syns = set(SYNONYMS.get(tok, [tok]))
            tok_syns.add(tok)
            for t in tags + custom_tags + cultural_tags:
                if t in tok_syns or any(s in t for s in tok_syns if len(s) >= 2) or tok in t:
                    score += 100 if is_tags_mode else 60
                    break  # count boost once per user token
                
        # Text / Title / Description match
        for s in syns:
            if len(s) >= 2 and s in all_text:
                score += 25

        # Multi-word content matching for explicit garment requests in prompt
        # E.g. "כולל חולצה כחולה עם פסים" -> matches item with ["חולצה", "כחולה", "פסים"]
        garment_words = {_stem_kw(gw) for gw in re.findall(r"\w+", all_text) if len(gw) >= 2}
        for tok in tokens:
            clean_tok = _PROMPT_CLEAN_PREFIX_RE.sub("", tok).strip()
            if clean_tok.startswith("ו") and len(clean_tok) >= 3 and "\u0590" <= clean_tok[1] <= "\u05fe":
                clean_tok = clean_tok[1:].strip()
            # Direct clean clause in all_text
            if len(clean_tok) >= 4 and clean_tok in all_text:
                score += 80
            # Token word overlap
            tok_words = [_stem_kw(w) for w in re.findall(r"\w+", clean_tok) if len(w) >= 2 and w not in _STOPWORDS_PROMPT]
            if len(tok_words) >= 2:
                matched_count = sum(1 for tw in tok_words if tw in garment_words or any(tw in gw or gw in tw for gw in garment_words if len(tw) >= 3))
                if matched_count >= 3:
                    score += 100
                elif matched_count == 2:
                    score += 60

    # 2. Occupational adjustment if respect_occupation is enabled and occupation is specified
    is_trade_or_physical = False
    is_legal_or_corporate = False
    if respect_occupation and occupation:
        occ_str = str(occupation).strip().lower()

        # Group 1: Corporate, Legal, Finance, Executive
        is_legal_or_corporate = any(w in occ_str for w in (
            "office_corporate", "corporate", "office", "lawyer", "attorney", "judge", "advocate", "solicitor", "barrister",
            "legal", "accountant", "auditor", "banker", "banking", "finance",
            "financial", "consultant", "consulting", "executive", "ceo", "cfo",
            "c-level", "director", "manager", "notary",
            "עורך דין", "עורכת דין", "משפטן", "משפטנית", "שופט", "שופטת",
            "רואה חשבון", "יועץ", "יועצת", "בנקאי", "בנקאית", "מנהל", "מנהלת",
            "הנהלה", "עו\"ד", "נוטריון"
        ))

        # Group 2: Trades, Construction, Physical, Field Work, Active / On-the-Go Manual
        is_trade_or_physical = any(w in occ_str for w in (
            "active_onthego", "onthego", "on-the-go", "on the go", "active_work", "physical", "manual",
            "electrician", "construction", "builder", "plumber", "contractor",
            "carpenter", "technician", "mechanic", "welder", "handyman",
            "painter", "roofing", "mason", "farmer", "landscaper", "warehouse",
            "field worker", "field engineer", "driver", "installer", "machinist",
            "laborer", "craftsman", "electric",
            "בנאי", "חשמלאי", "אינסטלטור", "שרברב", "טכנאי", "קבלן", "נגר",
            "מכונאי", "רתך", "הנדימן", "צבע", "פועל", "שיפוצים", "חקלאי",
            "מחסנאי", "נהג", "מתקין", "עבודה פיזית", "פעילות בשטח"
        ))

        # Group 3: Medical & Healthcare
        is_medical = any(w in occ_str for w in (
            "doctor", "physician", "surgeon", "nurse", "dentist", "veterinarian",
            "vet", "therapist", "pharmacist", "paramedic", "hygienist",
            "רופא", "רופאה", "אח", "אחות", "רוקח", "רוקחת", "מטפל", "מטפלת", "פרמדיק"
        ))

        # Group 4: Tech & Creative
        is_tech_creative = any(w in occ_str for w in (
            "tech_creative", "creative", "studio", "software", "developer", "programmer", "coder", "engineer", "designer",
            "architect", "artist", "photographer", "writer", "product manager",
            "מתכנת", "מתכנתת", "מפתח", "מפתחת", "מעצב", "מעצבת", "מהנדס תוכנה"
        ))

        if is_legal_or_corporate:
            if any(w in all_text for w in ("suit", "blazer", "dress shirt", "button", "collared", "oxford", "derby", "loafer", "slacks", "trouser", "tailored", "חליפה", "בלייזר", "מכופתרת", "מחויט", "מוקסין")):
                score += 45
            if any(w in all_text for w in ("sweatpants", "tank top", "flip flop", "slides", "cargo shorts", "טרנינג", "גופייה", "כפכף", "joggers")):
                score -= 200

        elif is_trade_or_physical:
            from app.services.thermal_comfort import is_suit_waistcoat

            is_explicit_smart_or_formal = any(
                w in prompt_lower
                for w in (
                    "smart casual", "smart-casual", "smart_casual",
                    "business casual", "business-casual", "business", "formal",
                    "office", "meeting", "wedding", "dinner", "restaurant",
                    "סמארט", "אלגנטי", "עסקי", "פגישה", "חתונה", "משרד",
                )
            )
            requests_formal = any(
                w in prompt_lower
                for w in ("formal", "business", "wedding", "cocktail", "עסקי", "חתונה")
            )
            if is_explicit_smart_or_formal:
                # Honor explicit smart-casual/business preference for blazers while still banning
                # 3-piece suit waistcoats, tuxedos, neckties, fragile silks, and overly formal suits.
                if (
                    is_suit_waistcoat(item, suit_group_ids=suit_group_ids)
                    or any(w in all_text for w in ("tuxedo", "waistcoat", "necktie", "silk", "טוקסידו", "עניבה", "משי"))
                    or (not requests_formal and dress_code in ("formal", "black_tie", "black tie", "cocktail"))
                ):
                    return -100
            else:
                # Hard-disqualify formal business tailoring, 3-piece suit waistcoats, blazers, ties & fragile silks
                if (
                    dress_code in ("business", "formal", "black_tie", "black tie", "cocktail")
                    or is_suit_waistcoat(item, suit_group_ids=suit_group_ids)
                    or any(w in all_text for w in ("blazer", "suit", "tuxedo", "waistcoat", "dress shirt", "silk", "necktie", "tie", "חליפה", "בלייזר", "עניבה", "טוקסידו", "מחויט", "מחויטת"))
                ):
                    return -100
                # Penalize smart-casual / tailored shirts in physical/field/active_onthego work
                dc_norm_occ = dress_code.replace("-", "_").replace(" ", "_")
                if dc_norm_occ == "smart_casual" or "tailored shirts" in sub_cat:
                    score -= 70
                # Boost utility pants, work boots, safety footwear, durable t-shirts/hoodies/jackets
                if any(w in all_text for w in ("cargo", "utility", "work", "boot", "boots", "safety", "durable", "sturdy", "hoodie", "fleece", "denim", "t-shirt", "tee", "jacket", "windbreaker", "raincoat", "מגפיים", "נעלי עבודה", "נעלי בטיחות", "בגדי עבודה", "דגמ\"ח", "דגמח", "עבודה", "מעיל", "ז'קט")):
                    score += 45

        elif is_medical:
            if any(w in all_text for w in ("sneaker", "comfortable", "scrubs", "polo", "clean", "נעלי ספורט", "נוחות")):
                score += 30

        elif is_tech_creative:
            if any(w in all_text for w in ("chino", "polo", "sweater", "sneaker", "clean", "cardigan", "צ'ינו", "סוודר")):
                score += 25

    # Explicit casual intent filter (applies even in Tags mode when user selects 'Casual'/'קז'ואל'
    # without requesting smart-casual, business, formal, or office dress codes):
    # prevent smart-casual tailored shirts or business pieces from outranking true casual items.
    tokens_list = [t.strip().lower() for t in prompt_lower.replace(";", ",").split(",") if t.strip()]
    has_casual_request = (
        any(tok in ("casual", "daily", "casual/daily dress", "everyday", "יומיומי", "קז'ואל", "יומיום") for tok in tokens_list)
        or prompt_lower in ("casual", "daily", "casual/daily dress", "everyday", "יומיומי", "קז'ואל", "יומיום")
    )
    allows_smart_or_formal = any(
        w in prompt_lower
        for w in ("smart casual", "smart-casual", "smart_casual", "business", "formal", "office", "משרד", "אלגנטי", "wedding", "חתונה", "party", "מסיבה")
    )
    if has_casual_request and not allows_smart_or_formal:
        dc_norm = dress_code.replace("-", "_").replace(" ", "_")
        if dc_norm in ("business", "formal", "black_tie", "cocktail", "smart_casual") or "tailored shirts" in sub_cat:
            return -100

    # If in tags mode, direct tag match + occupation & explicit casual dress-code guardrails apply!
    if is_tags_mode:
        return score
            
    # Formality / Occasion analysis (used only for custom/style modes, not raw tag filtering)
    is_formal_or_smart = any(w in prompt_lower for w in (
        "elegant", "smart casual", "smart-casual", "business", "formal", "party", "birthday", 
        "dinner", "restaurant", "wedding", "cocktail", "celebration", "date night", "asian food",
        "meeting", "meetings", "appointment", "consultation", "interview", "job interview",
        "city hall", "municipality", "council", "court", "courtroom", "hearing", "conference", "embassy", "consulate",
        "אלגנטי", "ערב", "מסיבה", "מסעדה", "חתונה", "אירוע", "חגיגי", "יומולדת", "יום הולדת",
        "office", "משרד", "business-casual", "business casual",
        "פגישה", "פגישות", "פגישת", "עירייה", "עיריה", "עיריית", "ראיון", "עבודה",
        "בית משפט", "כנס", "ועידה", "דיון", "שגרירות", "קונסוליה", "משרדי ממשלה"
    ))
    
    is_swim_beach = bool(re.search(
        r"\b(?:beach|pool|swimming|resort|בריכה|שחייה|חוף|(?:ל|ב|ה|מ)?ים)\b|(?<![a-z])swim(?![a-z])|(?<![a-z])sea(?![a-z])",
        prompt_lower,
    ))
    
    is_sport_gym = bool(re.search(
        r"\b(?:gym|workout|running|sport|fitness|yoga|אימון|כושר|ריצה|ספורט)\b",
        prompt_lower,
    ))
    
    # Dedicated Wedding & Ceremony Rules
    is_wedding = any(w in prompt_lower for w in (
        "wedding", "חתונה", "נישואין", "חופה", "vivaha", "boda", "mariage", "hochzeit", "casamento", "matrimonio", "свадьба", "शादी", "婚礼"
    ))
    if is_wedding:
        # Severe disqualifications (-100)
        if any(w in all_text for w in ("flip flop", "flip-flop", "slide", "slides", "כפכף", "כפכפים", "נעלי בית", "slippers")):
            return -100
        if any(w in all_text for w in ("sweatpants", "joggers", "טרנינג", "מכנסי טרנינג", "baggy")):
            return -100
        if any(w in all_text for w in ("shorts", "שורטס", "מכנסיים קצרים")):
            return -100
        if any(w in all_text for w in ("cargo", "cargos", "דגמ\"ח", "דגמח", "utility pocket", "cargo pants")):
            return -100
        if any(w in all_text for w in ("bomber", "windbreaker", "בומבר", "puffer", "פוף", "hoodie", "מעיל בומבר")):
            return -100
        if any(w in all_text for w in ("graphic", "graphic accent", "גרפיקה", "slogan", "band tee")):
            return -80
        if any(w in all_text for w in ("tall boot", "tall boots", "combat boot", "combat boots", "work boot", "מגפי עבודה")):
            return -70
        if any(w in all_text for w in ("graffiti", "distressed", "ripped", "קרוע", "שפשופים")):
            return -100
        if any(w in all_text for w in ("tank top", "tank", "sleeveless", "גופייה", "גופיה")):
            return -100
        if "hindu" in prompt_lower or "vivaha" in prompt_lower:
            from app.services.stylist_qa_engine import _item_has_color
            if _item_has_color(item, "black") and not any(_item_has_color(item, c) for c in ("gold", "red", "yellow", "orange", "maroon", "green")):
                return -100
        # Boosts for traditional / ethnic wedding wear (+60)
        if any(w in all_text for w in ("kurta", "churidar", "sherwani", "nehru", "sari", "lehenga", "קורטה", "צ'ורידר", "שרוואני", "סארי")):
            score += 60
        # Boosts for elegant / formal wedding attire (+50)
        if any(w in all_text for w in ("button", "collared", "dress shirt", "oxford", "linen", "חולצה מכופתרת", "מכופתרת")):
            score += 50
        if any(w in all_text for w in ("trouser", "slacks", "dress pants", "tailored", "chino", "מכנסיים מחויטים", "אלגנט", "מחויט", "trousers")):
            score += 50
        if any(w in all_text for w in ("blazer", "suit", "jacket", "בלייזר", "חליפה")):
            score += 40
        if any(w in all_text for w in ("loafer", "derby", "oxford", "chelsea", "נעלי עור", "מוקסין", "mojari", "jutti")):
            score += 45

    if is_formal_or_smart and not is_swim_beach and not is_sport_gym:
        # Severe penalties for clashing casual/beach/gym/sleeveless wear
        if any(w in all_text for w in ("swim", "swimwear", "trunks", "בגד ים")):
            return -100
        if any(w in all_text for w in ("tank top", "tank", "sleeveless", "גופייה", "גופיה")):
            return -80
        if any(w in all_text for w in ("shorts", "שורטס", "מכנסיים קצרים", "bermuda", "ברמודה")):
            return -100
        if any(w in all_text for w in ("sweatpants", "pajama", "sleepwear", "פיג'מה", "טרנינג", "joggers")):
            return -80
        if any(w in all_text for w in ("flip flop", "slide", "slides", "כפכף", "כפכפים", "sandals", "סנדלים", "slippers")):
            return -80
        if any(w in all_text for w in ("running sneaker", "athletic sneaker", "running shoe", "running shoes", "נעלי ריצה", "נעלי ספורט", "gym shoes")):
            return -80
            
        # Boosts for elegant / smart casual / work pieces
        if any(w in all_text for w in ("button", "dress shirt", "collared", "polo", "oxford", "linen shirt", "חולצה מכופתרת", "פולו", "מכופתרת")):
            score += 40
        if any(w in all_text for w in ("blazer", "suit", "jacket", "בלייזר", "חליפה", "ג'קט")):
            score += 35
        if any(w in all_text for w in ("chino", "trouser", "slacks", "dress pants", "tailored", "מכנסיים", "צ'ינו", "אלגנט", "מחויט")):
            score += 35
        if any(w in all_text for w in ("leather", "derby", "loafer", "chelsea", "boot", "smart", "מוקסין", "נעלי עור", "מגפיים")):
            score += 30
        if any(w in all_text for w in ("dress", "one-piece", "jumpsuit", "שמלה")):
            score += 35
        if dress_code in ("business", "formal", "cocktail", "smart_casual", "smart casual", "work"):
            score += 25
            
    elif is_swim_beach:
        if any(w in all_text for w in ("swim", "swimwear", "trunks", "בגד ים", "beach")):
            score += 40
        if any(w in all_text for w in ("flip flop", "slide", "sandals", "כפכף")):
            score += 25
        if any(w in all_text for w in ("suit", "blazer", "formal", "חליפה")):
            return -50
            
    elif is_sport_gym:
        if any(w in all_text for w in ("athletic", "gym", "running", "sport", "אימון", "ספורט")):
            score += 35
        if any(w in all_text for w in ("suit", "blazer", "dress shirt", "leather", "חליפה", "נעלי עור")):
            return -50

    # Pure casual / daily mode (when not asking for business/formal/wedding):
    # Disqualify formal 3-piece suit waistcoats/vests and penalize formal business tailoring
    # so formal suit vests do not leak into casual everyday looks.
    is_casual_or_daily = (
        not is_formal_or_smart
        and not is_wedding
        and (
            not prompt_lower
            or prompt_lower in ("casual", "daily", "casual/daily dress", "everyday", "יומיומי", "קז'ואל")
            or any(tok in ("casual", "everyday", "יומיומי", "קז'ואל") for tok in prompt_lower.replace(";", ",").split(","))
        )
    )
    if is_casual_or_daily:
        from app.services.thermal_comfort import is_suit_waistcoat

        if is_suit_waistcoat(item, suit_group_ids=suit_group_ids):
            return -100
        if dress_code in ("business", "formal", "black_tie", "black tie", "cocktail") or any(
            w in all_text for w in ("three-piece", "three piece", "3-piece", "waistcoat", "tuxedo", "וסט מחויט", "וסט חליפה")
        ):
            score -= 80

    is_diy_work_chore = any(w in prompt_lower for w in (
        "להחליף", "תאורה", "אדניות", "גינה", "חצר", "שיפוץ", "שיפוצים", "לתקן", "תיקון", "ניקיון", "לנקות", "צביעה", "לצבוע", "הרכבה", "להרכיב",
        "עבודה פיזית", "עבודת כפיים", "עבודה בחוץ", "עבודות בית",
        "diy", "chore", "chores", "gardening", "yard", "repair", "maintenance", "cleaning", "physical work", "outdoor work", "install", "replace"
    ))
    if is_diy_work_chore:
        if any(w in all_text for w in ("suit", "blazer", "silk", "bolero", "dress", "skirt", "tie", "stiletto", "heels", "jewelry", "חליפה", "בלייזר", "שמלה", "חצאית", "עקבים", "משי", "בולרו", "תכשיטים")):
            return -100
        if any(w in all_text for w in ("cargo", "denim", "jeans", "t-shirt", "tee", "sneaker", "sneakers", "boots", "hoodie", "shorts", "חולצת טי", "מכנסיים", "שורטס", "סניקרס", "נעלי ספורט", "מגפיים")):
            score += 45

    from app.services.fashion_rules_rag import is_mourning_or_funeral_context
    is_mourning_or_shiva = is_mourning_or_funeral_context(prompt_lower)
    if is_mourning_or_shiva:
        # Severe disqualifications (-100):
        # 1. Shorts / Bermuda / Swim / Leggings / Tights / Cargo
        if cat == "bottom" and any(w in all_text for w in (
            "shorts", "שורטס", "קצרים", "מכנסיים קצרים", "bermuda", "swim", "trunks",
            "טייץ", "טייטס", "leggings", "tights", "cargo", "דגמ\"ח", "דגמח",
        )):
            return -100
        # 2. Graphic prints, florals, botanical, eagles, slogans, cartoons, loud logos, mesh, geometric, optical, psychedelic, rave
        pattern_norm = str(item.get("pattern") or "").lower()
        if pattern_norm in (
            "floral", "botanical", "flower", "hawaiian", "tropical", "graphic", "print",
            "geometric", "mesh", "psychedelic", "optical", "checkerboard", "checkered", "abstract",
        ) or any(w in all_text for w in (
            "graphic", "print", "printed", "eagle", "slogan", "logo", "cartoon", "floral", "botanical", "flower",
            "פרחוני", "פרחים", "הדפס", "נשר", "ציור", "כיתוב", "party", "מסיבה", "קומדיה",
            "mesh", "sheer", "geometric", "optical", "psychedelic", "vortex", "checkerboard", "checkered",
            "net", "see-through", "transparent", "lace", "sequin", "sequins", "glitter", "rave", "trippy",
            "רשת", "שקוף", "שקופה", "משובץ", "גיאומטרי", "פסיכדלי", "شبكة", "شفاف", "هندسي",
        )):
            return -100
        # 2b. Sheer / mesh materials
        material_norm = str(item.get("material") or "").lower()
        if any(w in material_norm for w in ("mesh", "sheer", "net", "lace", "sequin", "רשת", "שקוף")):
            return -100
        # 3. Revealing / beach / gym / sleep wear
        if any(w in all_text for w in ("tank top", "tank", "sleeveless", "גופייה", "גופיה", "flip flop", "slide", "slides", "כפכף", "כפכפים", "crop top", "bikini", "swimwear", "pajama", "פיג'מה")):
            return -100
        # 4. Loud vibrant neon colors
        if any(w in all_text for w in ("bright red", "neon", "yellow", "orange", "hot pink", "זוהר", "ניאון", "אדום בוהק", "צהוב", "כתום", "ורוד")):
            return -100
        # 5. Distressed / ripped / faded / acid wash clothing
        if any(w in all_text for w in ("ripped", "distressed", "torn", "faded", "acid wash", "bleached", "קרוע", "שפשופים", "משופשף")):
            return -100

        # Subdued mourning boosts (+30 to +50):
        # Dark solid pants / slacks / dark clean jeans / tailored
        if any(w in all_text for w in ("black", "dark", "charcoal", "navy", "grey", "gray", "שחור", "כהה", "כחול כהה", "אפור")) and any(w in all_text for w in ("pant", "trouser", "chino", "slacks", "jeans", "tailored", "מכנסיים", "צ'ינו", "ג'ינס", "מחויט", "מחויטים")):
            score += 50
        # Solid plain dark/white collared shirt or neat tee
        if any(w in all_text for w in ("button", "collared", "polo", "oxford", "shirt", "חולצה מכופתרת", "פולו", "מכופתרת", "חולצה")) and not any(w in all_text for w in ("print", "graphic", "הדפס")):
            score += 40
        # Dark subdued footwear
        if any(w in all_text for w in ("loafer", "derby", "oxford", "boot", "black sneaker", "dark sneaker", "נעליים", "מוקסין", "מגפיים")):
            score += 30

    is_sigd_holiday = any(w in prompt_lower for w in (
        "sigd", "חג הסיגד", "חג סיגד", "סיגד", "ביתא ישראל", "beta israel"
    ))
    if is_sigd_holiday:
        # Strictly forbid black, charcoal, or dark mourning colors (-100)
        from app.services.stylist_qa_engine import _item_has_color, is_predominantly_white_garment
        if _item_has_color(item, "black") or _item_has_color(item, "charcoal"):
            return -100
        # Strictly forbid graphic prints, eagle, animal prints, slogans (-100)
        if any(w in all_text for w in ("graphic", "eagle", "animal print", "נשר", "הדפס", "slogan", "tribal")):
            return -100
        # Strictly forbid shorts, mini skirts, distressed/ripped jeans, gym wear (-100)
        if any(w in all_text for w in ("shorts", "שורטס", "מכנסיים קצרים", "mini skirt", "חצאית מיני", "tank", "גופייה", "ripped", "קרוע", "distressed")):
            return -100
        # Forbid socks as main category / shoe (-100)
        if any(w in all_text for w in ("sock", "socks", "גרביים", "גרב")):
            return -100
        # Major positive boost for predominantly pure white, cream, off-white garments (+120)
        is_white_item = is_predominantly_white_garment(item)
        if is_white_item:
            score += 120
            # White button-downs, polos, and clean white tops get an additional +50
            if any(w in all_text for w in ("button", "collared", "polo", "oxford", "shirt", "tee", "חולצה", "פולו", "מכופתרת")):
                score += 50
        else:
            # Non-white tops/dresses or dark jackets get penalized on Sigd
            if cat in ("top", "dress"):
                score -= 80
            if cat == "outerwear" and any(w in all_text for w in ("rust", "terracotta", "orange", "red", "כתום", "אדום")):
                score -= 60

    return score

def matches_style_func(item: dict, style_dress_for: str | None, has_exact_tag_match: bool = False) -> bool:
    if not style_dress_for:
        return True
    score = calculate_garment_style_score(item, style_dress_for)
    return score >= 0

def _effective_garment_role(item: dict[str, Any]) -> str:
    """Resolve canonical outfit role, routing all sweaters/hoodies/coats/jackets (even legacy category='Top') to 'outerwear'."""
    from app.services.thermal_comfort import is_outer_or_midlayer_garment, is_true_base_top

    cat_key = norm_category(item.get("category"))
    if cat_key in ("footwear", "shoes"):
        return "shoes"
    if is_outer_or_midlayer_garment(item):
        return "outerwear"
    if cat_key == "top" and not is_true_base_top(item):
        return "outerwear"
    return cat_key


def matches_season_func(item: dict, target_season: str | None) -> bool:
    if not target_season:
        return True
    from app.services.thermal_comfort import _SEASON_TOKEN_MAP, normalize_item_seasons

    norm_target = _SEASON_TOKEN_MAP.get(target_season.lower().strip(), target_season.lower().strip())
    item_seasons = normalize_item_seasons(item)
    if "all" in item_seasons:
        return True
    if norm_target in item_seasons:
        return True

    tags = [t.lower() for t in (item.get("tags") or [])]
    season_syns = SYNONYMS.get(target_season, [target_season])
    for s in season_syns:
        if s in tags:
            return True

    return False

def _norm_tag_token(val: str) -> str:
    return val.strip().lower().replace("\u05f3", "'").replace("\u2019", "'").replace("\u2018", "'")


def _item_has_any_tag(item: dict, target_tags: list[str]) -> bool:
    if not target_tags:
        return True
    it_tags = [_norm_tag_token(str(t)) for t in (item.get("tags") or []) if t]
    it_custom = [_norm_tag_token(str(t)) for t in (item.get("custom_tags") or []) if t]
    it_cultural = [_norm_tag_token(str(t)) for t in (item.get("cultural_tags") or []) if t]
    combined = it_tags + it_custom + it_cultural
    for tgt in target_tags:
        tgt_clean = _norm_tag_token(tgt)
        if not tgt_clean:
            continue
        if any(tgt_clean == t or tgt_clean in t or t in tgt_clean for t in combined):
            return True
        tgt_syns = [_norm_tag_token(s) for s in SYNONYMS.get(tgt_clean, [])]
        if any(s in combined for s in tgt_syns):
            return True
    return False

item_has_any_tag = _item_has_any_tag


def rotation_priority_label(item: dict[str, Any]) -> str:
    """Return human/LLM-readable wardrobe rotation tier from wear count and history."""
    wear_count = max(0, int(item.get("wear_count") or 0))
    last_worn = item.get("last_worn") or item.get("last_worn_at")
    if wear_count == 0 and not last_worn:
        return "high (unworn)"
    if wear_count <= 2:
        return "medium"
    return "low (frequently worn)"


def compute_item_rotation_penalties(
    item: dict[str, Any],
    recent_item_weights: dict[str, int] | None = None,
    ref_date: Any = None,
    *,
    past_item_ids: set[str] | None = None,
) -> tuple[int, int]:
    """Return `(recent_penalty, net_wear_penalty)` so unworn/least-worn items stay prioritized."""
    cid = str(item.get("id") or item.get("closet_item_id") or item.get("_id") or "")
    if ref_date is None:
        ref_date_obj = datetime.now(timezone.utc).date()
    elif isinstance(ref_date, datetime):
        ref_date_obj = ref_date.date()
    elif isinstance(ref_date, str):
        try:
            ref_date_obj = datetime.strptime(ref_date[:10], "%Y-%m-%d").date()
        except Exception:
            ref_date_obj = datetime.now(timezone.utc).date()
    else:
        ref_date_obj = ref_date

    days_ago = (recent_item_weights or {}).get(cid)
    recent_penalty = 0
    if days_ago is not None:
        if days_ago <= 0:
            recent_penalty = 1000
        elif days_ago == 1:
            recent_penalty = 600
        elif days_ago == 2:
            recent_penalty = 400
        elif days_ago == 3:
            recent_penalty = 250
        elif days_ago <= 7:
            recent_penalty = max(80, 180 - days_ago * 15)
        elif days_ago <= 14:
            recent_penalty = 50
        else:
            recent_penalty = 20
    elif past_item_ids and cid in past_item_ids:
        recent_penalty = 600

    last_worn = str(item.get("last_worn_at") or "")
    if last_worn:
        try:
            lw_date = datetime.strptime(last_worn[:10], "%Y-%m-%d").date()
            diff_days = (ref_date_obj - lw_date).days
            if diff_days <= 0:
                recent_penalty = max(recent_penalty, 1000)
            elif diff_days == 1:
                recent_penalty = max(recent_penalty, 600)
            elif diff_days == 2:
                recent_penalty = max(recent_penalty, 400)
            elif diff_days <= 3:
                recent_penalty = max(recent_penalty, 250)
            elif diff_days <= 7:
                recent_penalty = max(recent_penalty, 100)
            elif diff_days <= 14:
                recent_penalty = max(recent_penalty, 40)
        except Exception:
            pass

    last_suggested = str(item.get("last_suggested_at") or "")
    if last_suggested:
        try:
            ls_date = datetime.strptime(last_suggested[:10], "%Y-%m-%d").date()
            diff_days = (ref_date_obj - ls_date).days
            if diff_days <= 0:
                recent_penalty = max(recent_penalty, 800)
            elif diff_days == 1:
                recent_penalty = max(recent_penalty, 450)
            elif diff_days == 2:
                recent_penalty = max(recent_penalty, 250)
            elif diff_days <= 7:
                recent_penalty = max(recent_penalty, 80)
            elif diff_days <= 14:
                recent_penalty = max(recent_penalty, 35)
        except Exception:
            pass

    wear_count = max(0, int(item.get("wear_count") or 0))
    wear_penalty = min(wear_count * 40, 2000)
    unworn_bonus = -100 if (wear_count == 0 and not last_worn) else 0
    return recent_penalty, wear_penalty + unworn_bonus


async def get_recent_wardrobe_history(
    user_id: str,
    target_date_str: str | None = None,
    lookback_days: int = 14,
) -> tuple[dict[str, int], list[dict[str, Any]]]:
    """Retrieve items worn or scheduled in recent days to enforce genuine wardrobe rotation across multiple weeks.
    
    Returns:
        recency_map: dict of garment_id -> days_ago (0 = today/target date, 1 = yesterday, etc.)
        summary: list of recent item descriptors for LLM prompt context
    """
    db = get_db()
    if not target_date_str:
        target_date_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    try:
        ref_dt = datetime.strptime(str(target_date_str)[:10], "%Y-%m-%d").date()
    except Exception:
        ref_dt = datetime.now(timezone.utc).date()

    start_dt = ref_dt - timedelta(days=lookback_days)
    start_str = start_dt.strftime("%Y-%m-%d")

    recency_map: dict[str, int] = {}
    summary: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    # 1. Query daily proposals in the lookback window
    try:
        cursor = db.daily_proposals.find({
            "user_id": user_id,
            "date": {"$gte": start_str, "$lte": target_date_str},
        })
        if hasattr(cursor, "sort"):
            cursor = cursor.sort("date", -1)

        if hasattr(cursor, "__aiter__"):
            async for prop in cursor:
                p_date_str = prop.get("date") or ""
                try:
                    p_dt = datetime.strptime(str(p_date_str)[:10], "%Y-%m-%d").date()
                    days_ago = (ref_dt - p_dt).days
                except Exception:
                    days_ago = 1

                for it in (prop.get("items") or []):
                    cid = str(it.get("closet_item_id") or it.get("id") or "")
                    if not cid:
                        continue
                    if cid not in recency_map or days_ago < recency_map[cid]:
                        recency_map[cid] = days_ago
                    if cid not in seen_ids:
                        seen_ids.add(cid)
                        summary.append({
                            "id": cid,
                            "name": it.get("name") or it.get("title") or "Garment",
                            "role": it.get("role") or it.get("category") or "garment",
                            "days_ago": days_ago,
                            "date": p_date_str,
                        })
    except Exception as exc:
        logger.warning("Error fetching recent daily proposals history: %s", exc)

    # 2. Query logged outfits in recent days
    try:
        outfits_cursor = db.outfits.find({
            "user_id": user_id,
            "created_at": {"$gte": (datetime.now(timezone.utc) - timedelta(days=lookback_days)).isoformat()},
        })
        if hasattr(outfits_cursor, "sort"):
            outfits_cursor = outfits_cursor.sort("created_at", -1)

        if hasattr(outfits_cursor, "__aiter__"):
            async for outfit in outfits_cursor:
                o_date_str = (outfit.get("usage") or {}).get("date") or outfit.get("date_worn") or (outfit.get("created_at") or "")[:10]
                try:
                    o_dt = datetime.strptime(str(o_date_str)[:10], "%Y-%m-%d").date()
                    days_ago = (ref_dt - o_dt).days
                except Exception:
                    days_ago = 1

                for it in (outfit.get("garments") or outfit.get("items") or []):
                    cid = str(it.get("closet_item_id") or it.get("id") or "")
                    if not cid:
                        continue
                    if cid not in recency_map or days_ago < recency_map[cid]:
                        recency_map[cid] = days_ago
                    if cid not in seen_ids:
                        seen_ids.add(cid)
                        summary.append({
                            "id": cid,
                            "name": it.get("name") or it.get("title") or "Garment",
                            "role": it.get("role") or it.get("category") or "garment",
                            "days_ago": days_ago,
                            "date": o_date_str,
                        })
    except Exception as exc:
        logger.warning("Error fetching recent logged outfits history: %s", exc)

    # 3. Query closet items with last_worn_at or last_suggested_at in the lookback window
    try:
        items_cursor = db.closet_items.find({
            "user_id": user_id,
            "$or": [
                {"last_worn_at": {"$gte": start_str}},
                {"last_suggested_at": {"$gte": start_str}},
            ]
        }, {"id": 1, "title": 1, "name": 1, "category": 1, "last_worn_at": 1, "last_suggested_at": 1})
        if hasattr(items_cursor, "__aiter__"):
            async for c_item in items_cursor:
                cid = str(c_item.get("id") or "")
                if not cid:
                    continue
                latest_ts = c_item.get("last_worn_at") or c_item.get("last_suggested_at") or ""
                try:
                    c_dt = datetime.strptime(str(latest_ts)[:10], "%Y-%m-%d").date()
                    days_ago = (ref_dt - c_dt).days
                    if days_ago >= 0:
                        if cid not in recency_map or days_ago < recency_map[cid]:
                            recency_map[cid] = days_ago
                        if cid not in seen_ids:
                            seen_ids.add(cid)
                            summary.append({
                                "id": cid,
                                "name": c_item.get("title") or c_item.get("name") or "Garment",
                                "role": c_item.get("category") or "garment",
                                "days_ago": days_ago,
                                "date": str(latest_ts)[:10],
                            })
                except Exception:
                    pass
    except Exception as exc:
        logger.warning("Error checking closet item timestamps: %s", exc)

    return recency_map, summary


async def get_rotation_prioritized_closet(
    user_id: str,
    limit: int = 40,
    style_dress_for: str | None = None,
    weather: dict[str, Any] | None = None,
    filter_tags: list[str] | None = None,
    is_tags_filter: bool = False,
    occupation: str | None = None,
    respect_occupation: bool = False,
    user_gender: str | None = None,
    recent_item_ids: list[str] | set[str] | None = None,
    recent_item_weights: dict[str, int] | None = None,
    target_date: str | None = None,
    description: str | None = None,
) -> list[dict[str, Any]]:
    """Fetch closet items prioritized for rotation, matching tag restrictions and weather/season.

    Filters out duplicates (`is_duplicate=True`) and partitions items into category buckets.
    When is_tags_filter=True, strictly filters items possessing filter_tags for categories where
    tagged items exist, using untagged items only for missing essential categories (e.g. shoes).
    """
    db = get_db()
    cursor = db.closet_items.find(
        {
            "user_id": user_id,
            "is_duplicate": {"$ne": True},
            "group_role": {"$ne": "member"},
        }
    )
    items = [doc async for doc in cursor]

    # Clean Mongo ObjectId
    for item in items:
        if "_id" in item:
            item.pop("_id")

    # Hydrate group members if they are part of a set
    group_ids = [r["group_id"] for r in items if r.get("group_id")]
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
            if "_id" in m:
                m.pop("_id")
            members_by_group[m["group_id"]].append(m)
            
        final_items = []
        for item in items:
            final_items.append(item)
            g_id = item.get("group_id")
            if g_id and g_id in members_by_group:
                g_members = members_by_group[g_id]
                all_cats = {norm_category(item.get("category")), *(norm_category(m.get("category")) for m in g_members)}
                if len(all_cats) > 1:
                    final_items.extend(g_members)
        items = final_items

    # Auto-fetch recent wardrobe history if not explicitly provided
    if recent_item_weights is None and recent_item_ids is None:
        try:
            recent_item_weights, _ = await get_recent_wardrobe_history(
                user_id, target_date_str=target_date, lookback_days=5
            )
        except Exception as rh_err:
            logger.warning("Failed to auto-fetch recent wardrobe history: %s", rh_err)
            recent_item_weights = {}

    item_recency_map: dict[str, int] = dict(recent_item_weights or {})
    if recent_item_ids:
        for rid in recent_item_ids:
            s_rid = str(rid)
            if s_rid not in item_recency_map:
                item_recency_map[s_rid] = 0

    try:
        ref_date = datetime.strptime(str(target_date)[:10], "%Y-%m-%d").date() if target_date else datetime.now(timezone.utc).date()
    except Exception:
        ref_date = datetime.now(timezone.utc).date()

    # If is_tags_filter and filter_tags not passed, derive from style_dress_for
    if is_tags_filter and not filter_tags and style_dress_for:
        filter_tags = [t.strip() for t in style_dress_for.replace(";", ",").split(",") if t.strip()]

    # Check if there is at least one exact case-insensitive tag or synonym match in the user's closet
    has_exact_tag_match = False
    if style_dress_for:
        tokens = [t.strip().lower() for t in style_dress_for.replace(";", ",").split(",") if t.strip()]
        if not tokens:
            tokens = [style_dress_for.strip().lower()]
        syns = set()
        for tok in tokens:
            syns.add(tok)
            syns.update(SYNONYMS.get(tok, []))
        syns.add(style_dress_for.strip().lower())
        syns.update(SYNONYMS.get(style_dress_for.strip().lower(), []))
        for it in items:
            it_tags = [str(t).lower().strip() for t in (it.get("tags") or []) if t]
            it_custom = [str(t).lower().strip() for t in (it.get("custom_tags") or []) if t]
            if any(s in it_tags or s in it_custom or any(s in t for t in it_tags + it_custom) for s in syns):
                has_exact_tag_match = True
                break

    # Determine target season & thermal comfort assessment
    from app.services.thermal_comfort import (
        augment_accessories_for_weather,
        augment_tagged_outerwear_for_weather,
        augment_tagged_tops_for_layering,
        collect_suit_group_ids,
        is_explicit_rainwear,
        is_item_seasonally_allowed,
        is_open_summer_footwear,
        is_rainy_weather,
        is_weather_shell_outerwear,
        needs_warm_headwear,
        rainwear_priority_tier,
        requires_thermal_layering,
        score_item_thermal_preference,
    )
    from app.services.stylist_qa_engine import is_shorts_garment

    suit_group_ids = collect_suit_group_ids(items)

    ref_month = ref_date.month if "ref_date" in locals() and ref_date else datetime.now().month
    needs_layering, thermal_assessment = requires_thermal_layering(
        weather,
        occasion=style_dress_for or "",
        month=ref_month,
    )
    is_rain = is_rainy_weather(weather)
    target_season = thermal_assessment.target_season if thermal_assessment else None

    if not target_season:
        # Fallback to current calendar month
        now_month = ref_month
        if now_month in [6, 7, 8]:
            target_season = "summer"
        elif now_month in [9, 10, 11]:
            target_season = "autumn"
        elif now_month in [12, 1, 2]:
            target_season = "winter"
        else:
            target_season = "spring"

    from app.services.fashion_rules_rag import filter_gender_closet_items
    items = filter_gender_closet_items(items, user_gender)

    is_male = str(user_gender or "").lower().strip() in ("male", "man", "men", "גבר")

    # Rotation sort key: heavily penalize recent items, prioritize unworn/fewer wears, highest style & season score, date-salted rotation
    def sort_key(item: dict[str, Any]) -> tuple:
        cid = str(item.get("id") or item.get("_id") or "")

        recent_penalty, net_wear_penalty = compute_item_rotation_penalties(
            item,
            item_recency_map,
            ref_date,
        )

        style_score = calculate_garment_style_score(
            item, 
            style_dress_for, 
            is_tags_mode=is_tags_filter,
            occupation=occupation,
            respect_occupation=respect_occupation,
            user_gender=user_gender,
            description=description,
            suit_group_ids=suit_group_ids,
        )
        matches_season = matches_season_func(item, target_season)
        season_score = 15 if matches_season else 0

        thermal_penalty, thermal_fit_bonus = score_item_thermal_preference(
            item,
            _effective_garment_role(item),
            thermal_assessment,
            needs_layering=needs_layering,
            is_rain=is_rain,
            is_shorts=is_shorts_garment(item),
        )

        # Tiered style score for casual / everyday outfits:
        # In casual/daily mode without custom description rules, compress style score so rotation runs freely.
        is_general_casual = (
            not is_tags_filter
            and not (description and description.strip())
            and (not style_dress_for or style_dress_for.lower() in ("casual", "daily", "casual/daily dress", "everyday", "יומיומי"))
        )
        normalized_style = min(style_score, 20) if is_general_casual else style_score

        # Dynamic daily rotation hash (changes every single day to rotate ties across days)
        date_seed = str(target_date or ref_date.strftime("%Y-%m-%d"))
        rot_hash = abs(hash(f"{user_id}_{cid}_{style_dress_for or ''}_{date_seed}")) % 1000

        # Sort order:
        # 1. thermal_penalty: push thermally inappropriate garments (shorts in cool/cold, heavy coats in warm, sleeveless in cold) last
        # 2. recent_penalty: 0 for fresh items (FIRST!), 35-1000 for recent items (LAST!)
        # 3. net_wear_penalty: items with fewer/zero wears come first (scales past 10 wears)
        # 4. -(season_score + thermal_fit_bonus): season & thermal layering suitability bonus
        # 5. -normalized_style: style suitability
        # 6. rot_hash: deterministic daily pseudo-random rotation to rotate different items each day
        return (thermal_penalty, recent_penalty, net_wear_penalty, -season_score - thermal_fit_bonus, -normalized_style, rot_hash)

    # Partition items into anatomical role buckets using _effective_garment_role
    # so all coats, sweaters, hoodies, jackets, blazers, raincoats, windcoats go into 'outerwear'
    # and 'top' holds strictly true base shirts.
    buckets: dict[str, list[dict[str, Any]]] = {
        "top": [],
        "bottom": [],
        "shoes": [],
        "dress": [],
        "outerwear": [],
        "accessory": [],
    }

    for item in items:
        cat_key = _effective_garment_role(item)
        if cat_key not in buckets:
            cat_key = "accessory"
        buckets[cat_key].append(item)

    if is_male:
        buckets["dress"] = []

    # Zero-Exception Seasonal & Thermal Pre-Filtering (applied BEFORE tag filtering so out-of-season
    # tagged items like spring/summer capris or summer baseball caps never crowd out valid winter items!)
    is_winter_or_cold = (
        str(target_season or "").lower() == "winter"
        or (thermal_assessment is not None and not thermal_assessment.shorts_allowed)
    )
    for cat_key in list(buckets.keys()):
        season_clean = [
            it for it in buckets[cat_key]
            if is_item_seasonally_allowed(
                it,
                target_season,
                thermal_assessment,
                is_rain=is_rain,
                is_shorts=is_shorts_garment(it),
            )
        ]
        if cat_key in ("outerwear", "accessory", "dress") or season_clean:
            buckets[cat_key] = season_clean
        else:
            # Essential slot fallback ONLY if closet has zero season-matching items,
            # while STILL strictly forbidding shorts/capris or open sandals in winter/cold/rain.
            buckets[cat_key] = [
                it for it in buckets[cat_key]
                if not (is_winter_or_cold and is_shorts_garment(it))
                and not ((is_winter_or_cold or is_rain) and is_open_summer_footwear(it))
            ]

    seasonally_valid_tops = list(buckets["top"])

    # When in strict tag filtering mode:
    # 1. For categories where the user HAS tagged items, restrict strictly to tagged items!
    # 2. For outerwear with NO tagged items, preserve compatible outerwear when weather demands
    #    thermal layering or rain protection so users are never left in a bare T-shirt in cold/rain.
    # 3. For other non-essential categories (dress, accessory, or outerwear in warm dry weather) with NO
    #    tagged items, clear the bucket so unrequested pieces are NOT injected.
    # 4. For essential categories (top, bottom, shoes) with NO tagged items, allow untagged items as
    #    neutral full-body outfit complements.
    if is_tags_filter and filter_tags:
        for cat_key in list(buckets.keys()):
            cat_items = buckets[cat_key]
            tagged_items = [it for it in cat_items if _item_has_any_tag(it, filter_tags)]
            if tagged_items:
                if cat_key == "outerwear":
                    tagged_items = augment_tagged_outerwear_for_weather(
                        tagged_items, cat_items, thermal_assessment, is_rain=is_rain
                    )
                elif cat_key == "accessory":
                    tagged_items = augment_accessories_for_weather(
                        tagged_items, cat_items, thermal_assessment, is_rain=is_rain
                    )
                buckets[cat_key] = tagged_items
            else:
                if cat_key == "outerwear" and needs_layering:
                    buckets[cat_key] = cat_items
                elif cat_key == "accessory":
                    buckets[cat_key] = augment_accessories_for_weather(
                        [], cat_items, thermal_assessment, is_rain=is_rain
                    )
                elif cat_key in ("outerwear", "dress"):
                    buckets[cat_key] = []
                else:
                    buckets[cat_key] = cat_items
        if seasonally_valid_tops:
            buckets["top"] = augment_tagged_tops_for_layering(
                buckets["top"],
                seasonally_valid_tops,
                has_outerwear=bool(buckets["outerwear"]),
                needs_layering=needs_layering,
            )

    # Zero-exception 13-language ritual & cultural axiom filtering (without location strings!)
    from app.services.fashion_rules_rag import is_mourning_or_funeral_context, retrieve_fashion_axioms
    from app.services.stylist_qa_engine import filter_candidate_closet_by_axioms

    ritual_context_text = f"{style_dress_for or ''} {description or ''}".strip()
    is_mourning_prompt = is_mourning_or_funeral_context(ritual_context_text)
    if ritual_context_text:
        cand_axioms = retrieve_fashion_axioms(
            weather=weather,
            occasion=style_dress_for or "",
            user_text=description,
            top_k=6,
        )
        neg_axioms = [ax for ax in cand_axioms if getattr(ax, "negative_constraints", None)]
        if neg_axioms:
            for cat_key in list(buckets.keys()):
                if buckets[cat_key]:
                    buckets[cat_key] = filter_candidate_closet_by_axioms(
                        buckets[cat_key],
                        neg_axioms,
                        user_text=ritual_context_text,
                        user_gender=user_gender,
                    )

    # Disqualify incompatible garments (style_score <= -50) when context/gender/occasion is specified
    for cat_key in list(buckets.keys()):
        valid_items = [
            it for it in buckets[cat_key]
            if calculate_garment_style_score(
                it,
                style_dress_for,
                is_tags_mode=is_tags_filter,
                occupation=occupation,
                respect_occupation=respect_occupation,
                user_gender=user_gender,
                description=description,
                suit_group_ids=suit_group_ids,
            ) > -50
        ]
        if valid_items:
            buckets[cat_key] = valid_items
        elif is_mourning_prompt or is_male:
            # Strictly do not pass forbidden garments (e.g. shorts/graphic tees to Shiva, dresses to men)
            buckets[cat_key] = []

    # Sort each bucket by rotation key
    rainwear_pool_count = sum(1 for it in buckets.get("outerwear", []) if is_explicit_rainwear(it))

    def sort_key_bucket(item: dict[str, Any]) -> tuple:
        k = sort_key(item)
        if is_rain and rainwear_pool_count <= 2 and is_explicit_rainwear(item) and _effective_garment_role(item) == "outerwear":
            # When the user only has 1-2 explicit raincoats and it is raining, do not bury
            # them behind hoodies just because they were worn/suggested in the last couple days.
            capped_recent = 0 if k[1] <= 600 else min(k[1], 400)
            return (k[0], capped_recent, min(k[2], 160), k[3], k[4], k[5])
        return k

    for cat_key in buckets:
        buckets[cat_key].sort(key=sort_key_bucket)

    # Ensure weather shells / explicit raincoats are NEVER crowded out of the outerwear bucket by 9+ hoodies
    if buckets["outerwear"] and (needs_layering or is_rain):
        shell_items = [it for it in buckets["outerwear"] if is_weather_shell_outerwear(it)]
        if is_rain:
            shell_items.sort(key=lambda it: (rainwear_priority_tier(it), sort_key_bucket(it)))
        reserved_shells = shell_items[:3]
        reserved_ids = {it["id"] for it in reserved_shells if it.get("id")}
        other_ow = [it for it in buckets["outerwear"] if it.get("id") not in reserved_ids]
        # Interleave reserved shells at front of outerwear bucket after top unworn mid-layers (or right at front in rain)
        if is_rain:
            buckets["outerwear"] = reserved_shells + other_ow
        else:
            buckets["outerwear"] = other_ow[:4] + reserved_shells + other_ow[4:]

    # Target distribution ratios (summing <= 1.0) & guaranteed minimum quotas
    need_outer_quota = bool(needs_layering and buckets["outerwear"])
    need_acc_quota = bool(buckets["accessory"])
    if is_tags_filter:
        acc_r = 0.08 if need_acc_quota else 0.0
        ow_r = 0.18 if need_outer_quota else (0.0 if not buckets["outerwear"] else 0.08)
        top_r = round(max(0.25, (1.0 - acc_r - ow_r - 0.18) * 0.5), 2)
        bot_r = round(max(0.25, 1.0 - acc_r - ow_r - 0.18 - top_r), 2)
        target_ratios = {
            "top": top_r,
            "bottom": bot_r,
            "shoes": 0.18,
            "dress": 0.0,
            "outerwear": ow_r,
            "accessory": acc_r,
        }
        min_quotas = {
            "top": 6 if buckets["top"] else 0,
            "bottom": 6 if buckets["bottom"] else 0,
            "shoes": 3 if buckets["shoes"] else 0,
            "dress": 0 if is_male else (1 if buckets["dress"] else 0),
            "outerwear": (min(len(buckets["outerwear"]), 5) if need_outer_quota else (1 if buckets["outerwear"] else 0)),
            "accessory": (
                (min(len(buckets["accessory"]), 4) if needs_warm_headwear(thermal_assessment, is_rain=is_rain) else 1)
                if buckets["accessory"] else 0
            ),
        }
    else:
        target_ratios = {
            "top": (0.28 if need_outer_quota else 0.36) if is_male else (0.26 if need_outer_quota else 0.32),
            "bottom": (0.28 if need_outer_quota else 0.36) if is_male else (0.26 if need_outer_quota else 0.32),
            "shoes": 0.18,
            "dress": 0.0 if is_male else 0.04,
            "outerwear": 0.18 if need_outer_quota else 0.04,
            "accessory": 0.08,
        }
        min_quotas = {
            "top": 4,
            "bottom": 4,
            "shoes": 4,
            "dress": 0 if is_male else 1,
            "outerwear": min(len(buckets["outerwear"]), 5) if need_outer_quota else 1,
            "accessory": (min(len(buckets["accessory"]), 4) if needs_warm_headwear(thermal_assessment, is_rain=is_rain) else 1) if buckets["accessory"] else 0,
        }

    # Selected items list
    selected_ids = set()
    result_items = []

    if limit is None:
        for cat_key in ["top", "bottom", "shoes", "outerwear", "accessory", "dress"]:
            for item in buckets[cat_key]:
                if item["id"] not in selected_ids:
                    selected_ids.add(item["id"])
                    result_items.append(item)
        return result_items

    quotas = {cat: max(min_quotas.get(cat, 0), int(limit * ratio)) for cat, ratio in target_ratios.items()}

    # First pass: guarantee essential minimum quotas across EVERY category (including outerwear & warm accessories)
    # before expanding flexible top/bottom counts so [:limit] never truncates accessories or outerwear!
    for cat_key in ["accessory", "outerwear", "shoes", "dress", "top", "bottom"]:
        mq = min(min_quotas.get(cat_key, 0), len(buckets[cat_key]))
        for item in buckets[cat_key][:mq]:
            if len(result_items) >= limit:
                break
            if item["id"] not in selected_ids:
                selected_ids.add(item["id"])
                result_items.append(item)

    # Second pass: fill up to full category quotas
    for cat_key, bucket in buckets.items():
        q = quotas[cat_key]
        for item in bucket[:q]:
            if len(result_items) >= limit:
                break
            if item["id"] not in selected_ids:
                selected_ids.add(item["id"])
                result_items.append(item)

    # Third pass: redistribute any remaining budget up to limit
    if len(result_items) < limit:
        for cat_key in ["top", "bottom", "shoes", "dress", "outerwear", "accessory"]:
            for item in buckets[cat_key]:
                if len(result_items) >= limit:
                    break
                if item["id"] not in selected_ids:
                    selected_ids.add(item["id"])
                    result_items.append(item)

    return result_items[:limit]



async def update_suggested_timestamps(closet_item_ids: list[str]) -> None:
    """Update last_suggested_at timestamp for list of closet item IDs."""
    if not closet_item_ids:
        return
    try:
        import inspect
        db = get_db()
        now = datetime.now(timezone.utc).isoformat()
        res = db.closet_items.update_many(
            {"id": {"$in": closet_item_ids}},
            {"$set": {"last_suggested_at": now}}
        )
        if inspect.isawaitable(res):
            await res
    except Exception as exc:
        logger.warning("Failed to update last_suggested_at timestamps: %s", exc)


async def check_event_similarities(
    user_id: str,
    proposals: list[dict[str, Any]],
    current_location: str | None,
    current_event: str | None
) -> None:
    """Check for similar outfits worn in previous event/location.

    If an outfit uses the same items as a previous outfit for a similar event type or location,
    appends the warning note:
    'This outfit was in use on @date and place @place for @Event'.
    """
    if not proposals:
        return
    db = get_db()
    cursor = db.outfits.find({"user_id": user_id})
    past_outfits = [doc async for doc in cursor]
    if not past_outfits:
        return

    # Normalize inputs for keyword matching
    loc_norm = (current_location or "").lower().strip()
    evt_norm = (current_event or "").lower().strip()

    for prop in proposals:
        prop_item_ids = {
            str(item["closet_item_id"]).strip()
            for item in prop.get("items", [])
            if item.get("closet_item_id") and isinstance(item.get("closet_item_id"), (str, int))
        }
        if not prop_item_ids:
            continue

        for past in past_outfits:
            past_item_ids = {
                str(item["closet_item_id"]).strip()
                for item in past.get("garments", [])
                if item.get("closet_item_id") and isinstance(item.get("closet_item_id"), (str, int))
            }
            # Overlap threshold: if they share 80%+ of their garments
            shared = prop_item_ids & past_item_ids
            total_unique = prop_item_ids | past_item_ids
            if not total_unique:
                continue

            similarity = len(shared) / len(total_unique)
            if similarity >= 0.8:
                # Check if it was for a similar location or event type
                past_usage = past.get("usage") or {}
                past_loc = (past_usage.get("location") or "").lower().strip()
                past_evt = (past.get("prompt") or past_usage.get("event_name") or "").lower().strip()

                is_similar = False
                if loc_norm and past_loc and (loc_norm in past_loc or past_loc in loc_norm):
                    is_similar = True
                if evt_norm and past_evt and (evt_norm in past_evt or past_evt in evt_norm):
                    is_similar = True

                if is_similar:
                    p_date = past_usage.get("date") or "unknown date"
                    p_place = past_usage.get("location") or "unknown place"
                    p_evt = past_usage.get("event_name") or past.get("prompt") or "Event"
                    note = f"This outfit was in use on {p_date} and place {p_place} for {p_evt}."
                    # Append note to the proposal why / rationale
                    why = prop.get("why") or ""
                    if note not in why:
                        prop["why"] = (why + f" Note: {note}").strip()


def _description_mandates_short_sleeve(description: str | None) -> bool:
    if not description or not description.strip():
        return False
    for clause in re.split(r"[.;!,\n]+", description):
        cl = clause.strip()
        if not cl or _NEG_PREFIX_RE.search(cl):
            continue
        if _MANDATE_RE.search(cl):
            concepts = _extract_clause_concepts(cl)
            if "short_sleeve" in concepts or ("tshirt" in concepts and "long_sleeve" not in concepts):
                return True
    return False


def _build_hydrated_item(c_item: dict[str, Any], role: str) -> dict[str, Any]:
    clean_img = (
        c_item.get("clean_image_url")
        or c_item.get("reconstructed_image_url")
        or c_item.get("cutout_url")
        or c_item.get("thumbnail_data_url")
        or c_item.get("image_url")
    )
    fallback_label = "Shoes" if role == "shoes" else role.title()
    return {
        "id": c_item["id"],
        "closet_item_id": c_item["id"],
        "role": role,
        "category": c_item.get("category") or fallback_label,
        "sub_category": c_item.get("sub_category") or c_item.get("item_type") or "",
        "description": c_item.get("title") or c_item.get("name") or fallback_label,
        "title": c_item.get("title") or c_item.get("name") or fallback_label,
        "name": c_item.get("name") or c_item.get("title") or fallback_label,
        "color": c_item.get("color") or (
            c_item.get("colors")
            and c_item.get("colors")[0]
            and (c_item["colors"][0].get("name") if isinstance(c_item["colors"][0], dict) else c_item["colors"][0])
        ) or "",
        "clean_image_url": clean_img,
        "image_url": clean_img,
        "thumbnail_data_url": c_item.get("thumbnail_data_url") or clean_img,
    }


def _ensure_complete_outfit(
    prop: dict[str, Any],
    raw_closet: list[dict[str, Any]],
    *,
    weather: dict[str, Any] | None = None,
    style_dress_for: str | None = None,
    user_description: str | None = None,
    lang: str = "en",
    occupation: str | None = None,
    respect_occupation: bool = False,
    month: int | None = None,
    location: str | None = None,
    filter_tags: list[str] | None = None,
) -> None:
    """Ensure proposal contains valid, non-duplicated items with correct roles, thermal protection, and anatomical order."""
    raw_by_id = {c["id"]: c for c in raw_closet if c.get("id")}
    items = prop.get("items") or []
    original_items_by_id: dict[str, dict[str, Any]] = {
        str(it.get("closet_item_id") or "").strip(): dict(it)
        for it in items
        if isinstance(it, dict) and str(it.get("closet_item_id") or "").strip()
    }

    # 1. Sanitize and correct roles of LLM-returned items based on actual closet category.
    #    Enforce BOTH ID-level deduplication AND role-level deduplication (max one item per
    #    anatomical role). This prevents the LLM from slipping two footwear items into the
    #    proposal instead of a shoe + a bottom.
    from app.services.stylist_qa_engine import is_shorts_garment
    from app.services.thermal_comfort import (
        fullbody_requires_base_layer as _early_fb_needs_base,
        is_item_seasonally_allowed as _early_seasonally_ok,
        is_midlayer_outerwear as _early_is_midlayer,
        is_rainy_weather as _early_is_rainy,
        needs_outer_shell as _early_needs_shell,
        requires_thermal_layering as _early_req_layering,
    )

    _early_needs, _early_assess = _early_req_layering(weather, occasion=style_dress_for or "", month=month)
    _early_rain = _early_is_rainy(weather)
    _early_target_season = _early_assess.target_season if _early_assess else None
    max_outerwear = 2 if (_early_needs and _early_needs_shell(_early_assess, is_rain=_early_rain)) else 1
    accepted_ow: list[dict[str, Any]] = []
    early_dropped_seasonal = False

    sanitized_items = []
    seen_ids: set[str] = set()
    seen_roles: set[str] = set()  # Enforce one item per anatomical role
    SINGLETON_ROLES = {"top", "bottom", "shoes", "dress"}  # roles limited to 1

    for it in items:
        cid = it.get("closet_item_id")
        if isinstance(cid, list):
            cid = cid[0] if cid else None
        if isinstance(cid, dict):
            cid = cid.get("id") or cid.get("closet_item_id")
        if not isinstance(cid, str):
            continue
        cid = cid.strip()
        if not cid:
            continue
        if cid not in raw_by_id and len(cid) >= 4:
            prefix_match = next((k for k in raw_by_id if k.startswith(cid)), None)
            if prefix_match:
                cid = prefix_match
        it["closet_item_id"] = cid
        if cid not in raw_by_id:
            continue
        if cid in seen_ids:
            continue

        c_item = raw_by_id[cid]
        true_role = _effective_garment_role(c_item)

        if _early_assess is not None and not _early_seasonally_ok(
            c_item,
            _early_target_season,
            _early_assess,
            is_rain=_early_rain,
            is_shorts=is_shorts_garment(c_item, role=true_role),
        ):
            logger.info(
                "Dropping seasonally/thermally disallowed item %s (%s) from role '%s' (target_season=%s)",
                cid,
                c_item.get("title"),
                true_role,
                _early_target_season,
            )
            early_dropped_seasonal = True
            continue

        if true_role == "outerwear":
            if len(accepted_ow) >= max_outerwear or (
                accepted_ow and _early_is_midlayer(accepted_ow[0]) == _early_is_midlayer(c_item)
            ):
                logger.info(
                    "Dropping redundant outerwear (item %s) — max_outerwear=%d or duplicate layer kind",
                    cid,
                    max_outerwear,
                )
                continue
            accepted_ow.append(c_item)

        # Drop duplicate role for singleton roles (e.g. second pair of shoes when
        # a shoe is already present — the hydration step will supply the missing bottom)
        if true_role in SINGLETON_ROLES and true_role in seen_roles:
            logger.info(
                "Dropping duplicate role '%s' (item %s) from outfit — role already filled",
                true_role, cid
            )
            continue
        seen_ids.add(cid)
        seen_roles.add(true_role)

        # Background-free image selection: clean_image_url > reconstructed > cutout > thumbnail > image_url
        clean_img = (
            c_item.get("clean_image_url")
            or c_item.get("reconstructed_image_url")
            or c_item.get("cutout_url")
            or c_item.get("segmented_image_url")
            or c_item.get("image_url")
            or c_item.get("thumbnail_data_url")
        )

        sanitized_items.append({
            "id": cid,
            "closet_item_id": cid,
            "role": true_role,
            "category": c_item.get("category") or true_role.title(),
            "sub_category": c_item.get("sub_category") or c_item.get("item_type") or "",
            "description": it.get("description") or c_item.get("title") or c_item.get("name") or true_role.title(),
            "title": c_item.get("title") or c_item.get("name") or it.get("description") or true_role.title(),
            "name": c_item.get("name") or c_item.get("title") or it.get("description") or true_role.title(),
            "color": c_item.get("color") or (c_item.get("colors") and c_item.get("colors")[0] and (c_item["colors"][0].get("name") if isinstance(c_item["colors"][0], dict) else c_item["colors"][0])) or "",
            "clean_image_url": clean_img,
            "image_url": clean_img,
            "thumbnail_data_url": c_item.get("thumbnail_data_url") or clean_img,
        })

    # 1b. Check for clashing accessories (e.g. formal necktie / bowtie on casual T-shirt, tank top, shorts, etc.)
    final_sanitized = []
    outfit_has_formal_shirt = any(
        it["role"] in ("top", "outerwear", "dress") and (
            any(w in str(it.get("title", "")).lower() for w in ("button", "dress shirt", "collared", "blazer", "suit", "חולצה מכופתרת", "בלייזר", "חליפה"))
            or str(raw_by_id.get(it.get("closet_item_id", ""), {}).get("dress_code", "")).lower() in ("business", "formal")
        )
        for it in sanitized_items
    )
    for it in sanitized_items:
        if it["role"] == "accessory":
            desc = (str(it.get("title", "")) + " " + str(it.get("description", "")) + " " + str(it.get("sub_category", ""))).lower()
            is_formal_neckwear = any(w in desc for w in ("necktie", "silk tie", "polka dot", "עניבה", "עניבת")) or desc.strip() == "tie"
            if is_formal_neckwear and not outfit_has_formal_shirt:
                logger.info("Dropping formal neckwear %s from casual outfit lacking formal collared shirt / blazer", it.get("closet_item_id"))
                continue
        final_sanitized.append(it)
    sanitized_items = final_sanitized

    # 2. Check roles present:
    # - ALL outerwear (coats, sweaters, hoodies, raincoats, windcoats, jackets, blazers, leather/moto jackets)
    #   has role='outerwear' and strictly requires a true base shirt (role='top') underneath.
    # - Full-body garments (abaya, galabiya, kurta dress, kaftan, thobe, or winter/cool non-wool dresses)
    #   also require a base shirt / thermal layer (role='top') underneath unless made from wool/insulating fabric.
    roles_present = {it["role"] for it in sanitized_items}
    has_dress = "dress" in roles_present
    dress_docs = [
        raw_by_id[it["closet_item_id"]]
        for it in sanitized_items
        if it["role"] == "dress" and it.get("closet_item_id") in raw_by_id
    ]
    dress_needs_base = any(
        _early_fb_needs_base(d_doc, _early_assess, is_rain=_early_rain)
        for d_doc in dress_docs
    )
    needs_base_top = (not has_dress) or ("outerwear" in roles_present) or dress_needs_base
    has_top = ("top" in roles_present) or (not needs_base_top)
    has_bottom = "bottom" in roles_present or has_dress
    has_shoes = "shoes" in roles_present

    # Group available closet items by effective anatomical role (routing sweaters/hoodies to 'outerwear')
    closet_by_role: dict[str, list[dict[str, Any]]] = {}
    for c_item in raw_closet:
        role = _effective_garment_role(c_item)
        closet_by_role.setdefault(role, []).append(c_item)

    def _filter_hydration_pool(pool: list[dict[str, Any]], role_name: str) -> list[dict[str, Any]]:
        avail = [c for c in pool if c.get("id") and c["id"] not in seen_ids]
        if _early_assess is not None:
            avail = [
                c for c in avail
                if _early_seasonally_ok(
                    c,
                    _early_target_season,
                    _early_assess,
                    is_rain=_early_rain,
                    is_shorts=is_shorts_garment(c, role=role_name),
                )
            ]
        scored = [
            c for c in avail
            if calculate_garment_style_score(
                c,
                style_dress_for,
                occupation=occupation,
                respect_occupation=respect_occupation,
                description=user_description,
            ) > -50
        ]
        if scored:
            avail = scored
        if user_description and avail:
            compat = [
                c for c in avail
                if not violates_description_pairing(sanitized_items + [c], user_description, raw_by_id)
            ]
            if compat:
                avail = compat
        return avail

    missing_notes = []

    # Hydrate Base Top ('top') whenever required (separates, any outerwear, or non-wool abaya/galabiya/kurta/winter dress)
    if not has_top:
        available_tops = _filter_hydration_pool(closet_by_role.get("top", []), "top")
        if available_tops:
            t_item = available_tops[0]
            seen_ids.add(t_item["id"])
            sanitized_items.append(_build_hydrated_item(t_item, "top"))
            roles_present.add("top")
            logger.info("Hydrated missing base top %s (%s) into proposal", t_item["id"], t_item.get("title"))
            has_top = True
            early_dropped_seasonal = True
        else:
            missing_notes.append("top/shirt")

    # Hydrate Bottom if missing (and no dress)
    if not has_bottom:
        available_bottoms = _filter_hydration_pool(closet_by_role.get("bottom", []), "bottom")
        if available_bottoms:
            b_item = available_bottoms[0]
            seen_ids.add(b_item["id"])
            sanitized_items.append(_build_hydrated_item(b_item, "bottom"))
            roles_present.add("bottom")
            logger.info("Hydrated missing bottom %s (%s) into proposal", b_item["id"], b_item.get("title"))
            has_bottom = True
            early_dropped_seasonal = True
        else:
            missing_notes.append("pants/shorts")

    # Hydrate Shoes if missing
    if not has_shoes:
        available_shoes = _filter_hydration_pool(closet_by_role.get("shoes", []), "shoes")
        if available_shoes:
            sh_item = available_shoes[0]
            seen_ids.add(sh_item["id"])
            sanitized_items.append(_build_hydrated_item(sh_item, "shoes"))
            roles_present.add("shoes")
            logger.info("Hydrated missing shoes %s (%s) into proposal", sh_item["id"], sh_item.get("title"))
            has_shoes = True
            early_dropped_seasonal = True
        else:
            missing_notes.append("shoes")

    # 2b. Formality, Occupation & Thermal Layering / Rain Protection Guardrail:
    # - In casual / physical / active_onthego modes, strip formal 3-piece suit waistcoats or tailored suit items
    #   mistakenly picked as casual outerwear.
    # - In cool/cold (effective <= 17.9°C) or rainy weather, never accept a sleeveless vest/waistcoat as
    #   warm or rain-protective outerwear, and never leave a bare short-sleeve T-shirt without sleeved outerwear
    #   or a warm sweater/sweatshirt layer.
    from app.services.thermal_comfort import (
        collect_suit_group_ids,
        is_explicit_rainwear,
        is_headwear,
        is_heavy_coat_garment,
        is_midlayer_outerwear,
        is_non_warm_headwear,
        is_protective_sleeved_outerwear,
        is_rain_appropriate_outerwear,
        is_rainy_weather,
        is_sleeveless_garment,
        is_sleeveless_or_short_tee,
        is_suit_waistcoat,
        is_summer_headwear,
        is_sweat_or_knit_layer,
        is_vest_or_waistcoat,
        is_warm_headwear,
        is_warm_or_long_sleeve_top,
        is_weather_shell_outerwear,
        is_winter_eligible_headwear,
        needs_outer_shell,
        needs_warm_headwear,
        pick_complementary_layer,
        rainwear_priority_tier,
        requires_thermal_layering,
    )

    suit_group_ids = collect_suit_group_ids(raw_closet)
    occ_low = str(occupation or "").strip().lower()
    is_physical_occ = bool(
        respect_occupation
        and occ_low
        and any(
            w in occ_low
            for w in (
                "active_onthego", "onthego", "on-the-go", "active_work", "physical", "manual",
                "electrician", "construction", "builder", "plumber", "contractor",
                "carpenter", "technician", "mechanic", "welder", "handyman",
                "חשמלאי", "בנאי", "טכנאי", "קבלן", "נגר", "עבודה פיזית",
            )
        )
    )
    style_low = (style_dress_for or "").strip().lower()
    is_formal_style = any(
        w in style_low
        for w in (
            "business", "formal", "suit", "wedding", "cocktail", "black tie",
            "executive", "corporate", "lawyer", "אלגנט", "חליפה", "עסקי", "חתונה",
        )
    )

    needs_layering, thermal_assessment = requires_thermal_layering(
        weather, occasion=style_dress_for or "", month=month
    )
    is_rain = is_rainy_weather(weather)
    items_mutated = early_dropped_seasonal

    # Validate any existing outerwear item(s) first
    top_idx = next((idx for idx, it in enumerate(sanitized_items) if it.get("role") == "top"), None)
    top_doc = raw_by_id.get(sanitized_items[top_idx].get("closet_item_id")) if top_idx is not None else None
    top_is_bare_short = bool(top_doc and is_sleeveless_or_short_tee(top_doc))

    filtered_sanitized: list[dict[str, Any]] = []
    for it in sanitized_items:
        if it.get("role") == "outerwear":
            ow_doc = raw_by_id.get(it.get("closet_item_id"))
            if ow_doc:
                score_ok = calculate_garment_style_score(
                    ow_doc,
                    style_dress_for,
                    occupation=occupation,
                    respect_occupation=respect_occupation,
                    suit_group_ids=suit_group_ids,
                )
                is_suit_v = is_suit_waistcoat(ow_doc, raw_closet, suit_group_ids=suit_group_ids)
                is_vest = is_vest_or_waistcoat(ow_doc)
                if score_ok <= -50 or (is_suit_v and (not is_formal_style or is_physical_occ)):
                    logger.info("Stripping inappropriate formal/suit outerwear %s (%s)", ow_doc.get("id"), ow_doc.get("title"))
                    seen_ids.discard(ow_doc["id"])
                    roles_present.discard("outerwear")
                    items_mutated = True
                    continue
                if needs_layering and (is_rain or top_is_bare_short or is_suit_v) and is_vest:
                    logger.info("Stripping non-warming/sleeveless vest %s (%s) in cool/rainy outfit", ow_doc.get("id"), ow_doc.get("title"))
                    seen_ids.discard(ow_doc["id"])
                    roles_present.discard("outerwear")
                    items_mutated = True
                    continue
        filtered_sanitized.append(it)
    sanitized_items = filtered_sanitized
    roles_present = {it["role"] for it in sanitized_items}
    top_idx = next((idx for idx, it in enumerate(sanitized_items) if it.get("role") == "top"), None)
    top_doc = raw_by_id.get(sanitized_items[top_idx].get("closet_item_id")) if top_idx is not None else None
    top_is_bare_short = bool(top_doc and is_sleeveless_or_short_tee(top_doc))

    if needs_layering and thermal_assessment is not None:
        has_outerwear = "outerwear" in roles_present
        top_is_sweater_or_knit = bool(top_doc and is_sweat_or_knit_layer(top_doc))

        need_outerwear_slot = not has_outerwear and (
            is_rain
            or thermal_assessment.band == "cold_full"
            or has_dress
            or top_is_bare_short
            or not top_is_sweater_or_knit
        )
        if need_outerwear_slot:
            ow_candidates = [
                c for c in closet_by_role.get("outerwear", [])
                if c.get("id") and c["id"] not in seen_ids
                and _early_seasonally_ok(
                    c,
                    _early_target_season,
                    thermal_assessment,
                    is_rain=is_rain,
                    is_shorts=False,
                )
                and calculate_garment_style_score(
                    c,
                    style_dress_for,
                    occupation=occupation,
                    respect_occupation=respect_occupation,
                    suit_group_ids=suit_group_ids,
                ) > -50
                and not is_suit_waistcoat(c, raw_closet, suit_group_ids=suit_group_ids)
                and (not (is_rain or top_is_bare_short) or is_protective_sleeved_outerwear(c))
            ]
            if user_description:
                compat_ow = [
                    c for c in ow_candidates
                    if not violates_description_pairing(sanitized_items + [c], user_description, raw_by_id)
                ]
                if compat_ow:
                    ow_candidates = compat_ow
                elif _description_forbids_dress_code_mixing(user_description):
                    from collections import Counter

                    existing_dcs = [
                        _canonical_dress_code({**raw_by_id.get(str(it.get("closet_item_id") or ""), {}), **it})
                        for it in sanitized_items
                    ]
                    dc_counts = Counter(dc for dc in existing_dcs if dc)
                    dom_dc = dc_counts.most_common(1)[0][0] if dc_counts else ""
                    if dom_dc:
                        dom_ow = [c for c in ow_candidates if _canonical_dress_code(c) == dom_dc]
                        if dom_ow:
                            ow_candidates = dom_ow
            if not thermal_assessment.heavy_coat_allowed:
                light_ow = [c for c in ow_candidates if not is_heavy_coat_garment(c)]
                chilly_morning_coat_ok = bool(
                    thermal_assessment.commute_temp_c is not None
                    and thermal_assessment.commute_temp_c <= 13.0
                )
                if light_ow or (not is_rain and not chilly_morning_coat_ok):
                    ow_candidates = light_ow
            if ow_candidates:
                ow_candidates.sort(
                    key=lambda c: (
                        rainwear_priority_tier(c) if is_rain else 0,
                        0 if is_protective_sleeved_outerwear(c) else 1,
                        *compute_item_rotation_penalties(c),
                        -calculate_garment_style_score(
                            c,
                            style_dress_for,
                            occupation=occupation,
                            respect_occupation=respect_occupation,
                            description=user_description,
                            suit_group_ids=suit_group_ids,
                        ),
                    )
                )

            if ow_candidates:
                ow_item = ow_candidates[0]
                seen_ids.add(ow_item["id"])
                sanitized_items.append(_build_hydrated_item(ow_item, "outerwear"))
                roles_present.add("outerwear")
                has_outerwear = True
                items_mutated = True
                logger.info("Hydrated weather-required outerwear %s (%s) into proposal", ow_item["id"], ow_item.get("title"))

        # If no outerwear exists in closet and chosen top is still a bare short-sleeve/sleeveless tee,
        # upgrade to a warm sweater/sweatshirt/hoodie/long-sleeve top (unless short sleeves are explicitly mandated).
        if not has_outerwear and top_idx is not None and top_doc is not None and top_is_bare_short:
            short_mandated = _description_mandates_short_sleeve(user_description) and not is_sleeveless_garment(top_doc)
            if not short_mandated:
                warm_tops = [
                    c for c in closet_by_role.get("top", [])
                    if c.get("id") and c["id"] not in seen_ids and is_warm_or_long_sleeve_top(c)
                    and calculate_garment_style_score(
                        c,
                        style_dress_for,
                        occupation=occupation,
                        respect_occupation=respect_occupation,
                        suit_group_ids=suit_group_ids,
                    ) > -50
                ]
                if user_description:
                    compat_warm = []
                    for wt in warm_tops:
                        trial = list(sanitized_items)
                        trial[top_idx] = wt
                        if not violates_description_pairing(trial, user_description, raw_by_id):
                            compat_warm.append(wt)
                    if compat_warm:
                        warm_tops = compat_warm
                warm_tops.sort(key=lambda c: (0 if is_sweat_or_knit_layer(c) else 1, *compute_item_rotation_penalties(c)))
                if warm_tops:
                    warm_item = warm_tops[0]
                    seen_ids.add(warm_item["id"])
                    sanitized_items[top_idx] = _build_hydrated_item(warm_item, "top")
                    items_mutated = True
                    logger.info(
                        "Upgraded bare short-sleeve top %s to warm top %s (%s) for cool/rainy weather",
                        top_doc.get("id"), warm_item["id"], warm_item.get("title"),
                    )

        # Second outerwear layer hydration (mid-layer + outer shell in rain / cold)
        cur_top_idx = next((idx for idx, it in enumerate(sanitized_items) if it.get("role") == "top"), None)
        cur_top_doc = raw_by_id.get(sanitized_items[cur_top_idx].get("closet_item_id")) if cur_top_idx is not None else None
        ow_docs = [
            raw_by_id[it["closet_item_id"]]
            for it in sanitized_items
            if it.get("role") == "outerwear" and it.get("closet_item_id") in raw_by_id
        ]
        layer_cands = [
            c for c in closet_by_role.get("outerwear", [])
            if c.get("id") and c["id"] not in seen_ids
            and _early_seasonally_ok(
                c,
                _early_target_season,
                thermal_assessment,
                is_rain=is_rain,
                is_shorts=False,
            )
            and calculate_garment_style_score(
                c,
                style_dress_for,
                occupation=occupation,
                respect_occupation=respect_occupation,
                suit_group_ids=suit_group_ids,
            ) > -50
            and not is_suit_waistcoat(c, raw_closet, suit_group_ids=suit_group_ids)
        ]
        if user_description:
            layer_cands = [
                c for c in layer_cands
                if not violates_description_pairing(sanitized_items + [c], user_description, raw_by_id)
            ]

        # On a rainy day, if the sole selected outerwear is a generic non-rain outer shell (not a mid-layer
        # and not an explicit raincoat), upgrade it to an explicit raincoat when one is eligible.
        if is_rain and len(ow_docs) == 1 and not is_midlayer_outerwear(ow_docs[0]) and not is_explicit_rainwear(ow_docs[0]):
            ow_item_idx = next((idx for idx, it in enumerate(sanitized_items) if it.get("role") == "outerwear"), None)
            base_sans_ow = [it for idx, it in enumerate(sanitized_items) if idx != ow_item_idx]
            explicit_rains = [
                c for c in closet_by_role.get("outerwear", [])
                if c.get("id") and c["id"] not in seen_ids
                and is_explicit_rainwear(c)
                and _early_seasonally_ok(c, _early_target_season, thermal_assessment, is_rain=True, is_shorts=False)
                and calculate_garment_style_score(
                    c, style_dress_for, occupation=occupation, respect_occupation=respect_occupation, suit_group_ids=suit_group_ids
                ) > -50
                and (not user_description or not violates_description_pairing(base_sans_ow + [c], user_description, raw_by_id))
            ]
            if explicit_rains and ow_item_idx is not None:
                explicit_rains.sort(key=lambda c: compute_item_rotation_penalties(c))
                chosen_rain = explicit_rains[0]
                old_ow_id = sanitized_items[ow_item_idx].get("closet_item_id")
                if old_ow_id:
                    seen_ids.discard(old_ow_id)
                seen_ids.add(chosen_rain["id"])
                sanitized_items[ow_item_idx] = _build_hydrated_item(chosen_rain, "outerwear")
                ow_docs = [chosen_rain]
                layer_cands = [c for c in layer_cands if c.get("id") != chosen_rain["id"]]
                items_mutated = True
                logger.info("Upgraded non-rain shell %s to explicit raincoat %s (%s)", old_ow_id, chosen_rain["id"], chosen_rain.get("title"))

        extra = pick_complementary_layer(
            ow_docs, cur_top_doc, layer_cands, thermal_assessment, is_rain=is_rain
        )
        if extra:
            seen_ids.add(extra["id"])
            sanitized_items.append(_build_hydrated_item(extra, "outerwear"))
            items_mutated = True
            logger.info("Hydrated complementary outerwear layer %s (%s)", extra["id"], extra.get("title"))

    # Seasonal headwear guardrail: prefer warm hats in cold/rain, drop warm hats on hot summer days
    if thermal_assessment is not None:
        if needs_warm_headwear(thermal_assessment, is_rain=is_rain):
            base_for_hat = [
                it for it in sanitized_items
                if not (
                    it.get("role") in ("accessory", "headwear")
                    and raw_by_id.get(it.get("closet_item_id"))
                    and is_non_warm_headwear(raw_by_id[it["closet_item_id"]])
                )
            ]
            warm_cands = [
                c for c in closet_by_role.get("accessory", [])
                if c.get("id") and c["id"] not in seen_ids
                and is_winter_eligible_headwear(c)
                and calculate_garment_style_score(
                    c,
                    style_dress_for,
                    occupation=occupation,
                    respect_occupation=respect_occupation,
                    suit_group_ids=suit_group_ids,
                ) > -50
                and not (user_description and violates_description_pairing(base_for_hat + [c], user_description, raw_by_id))
            ]
            has_patterned_piece = any(
                str((raw_by_id.get(it.get("closet_item_id")) or {}).get("pattern") or it.get("pattern") or "").lower().strip()
                not in ("", "solid", "none")
                for it in base_for_hat
            )
            if warm_cands:
                warm_cands.sort(
                    key=lambda c: (
                        0 if (not has_patterned_piece or str(c.get("pattern") or "").lower().strip() in ("", "solid", "none")) else 1,
                        *compute_item_rotation_penalties(c),
                    )
                )
            replaced_cap = False
            rebuilt_items: list[dict[str, Any]] = []
            for it in sanitized_items:
                if not replaced_cap and it.get("role") in ("accessory", "headwear") and warm_cands:
                    acc_doc = raw_by_id.get(it.get("closet_item_id"))
                    if acc_doc and is_non_warm_headwear(acc_doc):
                        seen_ids.discard(acc_doc["id"])
                        chosen_warm = warm_cands[0]
                        seen_ids.add(chosen_warm["id"])
                        rebuilt_items.append(_build_hydrated_item(chosen_warm, "accessory"))
                        replaced_cap = True
                        items_mutated = True
                        continue
                rebuilt_items.append(it)
            sanitized_items = rebuilt_items

            # Strict cold-weather rule: NEVER leave any non-warm summer hat/baseball cap/bandana in the outfit,
            # even if the user has zero warm hats in their closet.
            kept_items: list[dict[str, Any]] = []
            for it in sanitized_items:
                acc_doc = raw_by_id.get(it.get("closet_item_id"))
                if it.get("role") in ("accessory", "headwear") and acc_doc and is_non_warm_headwear(acc_doc):
                    seen_ids.discard(acc_doc["id"])
                    items_mutated = True
                    continue
                kept_items.append(it)
            sanitized_items = kept_items

            has_warm_hw = any(
                it.get("role") in ("accessory", "headwear")
                and raw_by_id.get(it.get("closet_item_id"))
                and is_winter_eligible_headwear(raw_by_id[it["closet_item_id"]])
                for it in sanitized_items
            )
            if not has_warm_hw and warm_cands:
                chosen_warm = warm_cands[0]
                seen_ids.add(chosen_warm["id"])
                sanitized_items.append(_build_hydrated_item(chosen_warm, "accessory"))
                items_mutated = True
        elif thermal_assessment.band == "warm_shorts":
            cool_items: list[dict[str, Any]] = []
            for it in sanitized_items:
                acc_doc = raw_by_id.get(it.get("closet_item_id"))
                if it.get("role") in ("accessory", "headwear") and acc_doc and is_warm_headwear(acc_doc):
                    seen_ids.discard(acc_doc["id"])
                    items_mutated = True
                    continue
                cool_items.append(it)
            sanitized_items = cool_items

    # 3. CRITICAL: Strict Anatomical Layer Sort Order
    # Base Top (1) -> Dress (2) -> Outerwear (3: mid-layer before shell) -> Bottom (4) -> Shoes/Footwear (5) -> Accessories (6+)
    ROLE_SORT_ORDER = {
        "top": 1,
        "dress": 2,
        "outerwear": 3,
        "bottom": 4,
        "shoes": 5,
        "footwear": 5,
        "belt": 6,
        "headwear": 7,
        "glasses": 8,
        "bag": 9,
        "accessory": 10,
    }
    def _sort_role_key(it: dict[str, Any]) -> tuple[int, int]:
        role = it.get("role", "")
        doc = raw_by_id.get(it.get("closet_item_id"))
        layer_sub = 0 if role != "outerwear" else (0 if doc and is_midlayer_outerwear(doc) else 1)
        return (ROLE_SORT_ORDER.get(role, 99), layer_sub)

    sanitized_items.sort(key=_sort_role_key)

    prop["items"] = sanitized_items

    if missing_notes:
        note_str = f"Note: Please add {' and '.join(missing_notes)} to your closet for a complete outfit suggestion."
        why = prop.get("why") or ""
        if note_str not in why:
            prop["why"] = (why + f" {note_str}").strip()

    if items_mutated:
        try:
            from app.services.stylist_qa_engine import synchronize_outfit_why_narrative

            final_ids = {
                str(it.get("closet_item_id") or "").strip()
                for it in sanitized_items
                if isinstance(it, dict) and str(it.get("closet_item_id") or "").strip()
            }
            removed_items = [
                it for cid, it in original_items_by_id.items() if cid not in final_ids
            ]
            added_items = [
                it for it in sanitized_items
                if isinstance(it, dict)
                and str(it.get("closet_item_id") or "").strip()
                and str(it.get("closet_item_id") or "").strip() not in original_items_by_id
            ]
            synchronize_outfit_why_narrative(
                prop,
                sanitized_items,
                ["Replaced inappropriate/unwarm outerwear or top"] if removed_items else [],
                style_dress_for or "",
                lang=lang,
                removed_items=removed_items,
                added_items=added_items,
                weather=weather,
                location=location,
                occupation=occupation if respect_occupation else None,
                filter_tags=filter_tags,
            )
        except Exception as sync_exc:  # noqa: BLE001
            logger.debug("Why narrative sync skipped in _ensure_complete_outfit: %s", sync_exc)


def _get_scheduler_stylist_service(user: dict[str, Any]):
    from app.services.auth import resolve_user_custom_gemini_api_key
    from app.services.stylist_brain import stylist_brain_service

    api_key_resolved = resolve_user_custom_gemini_api_key(user)
    return stylist_brain_service(api_key=api_key_resolved, user=user)

def _enforce_description_pairing_guardrail(
    prop: dict[str, Any],
    raw_closet: list[dict[str, Any]],
    description: str | None,
    *,
    style_dress_for: str | None = None,
    is_tags_mode: bool = False,
    occupation: str | None = None,
    respect_occupation: bool = False,
    weather: dict[str, Any] | None = None,
    month: int | None = None,
) -> bool:
    """Replace conflicting garments if an outfit violates pairing or uniform dress-code rules, strictly respecting seasonal/thermal rules."""
    if not description or not description.strip():
        return False
    raw_by_id = {c["id"]: c for c in raw_closet if c.get("id")}
    items = prop.get("items") or []
    original_items_by_id: dict[str, dict[str, Any]] = {
        str(it.get("closet_item_id") or "").strip(): dict(it)
        for it in items
        if isinstance(it, dict) and str(it.get("closet_item_id") or "").strip()
    }
    if not violates_description_pairing(items, description, raw_by_id):
        return False

    from collections import Counter
    from app.services.stylist_qa_engine import is_shorts_garment
    from app.services.thermal_comfort import (
        collect_suit_group_ids,
        is_item_seasonally_allowed,
        is_rainy_weather,
        requires_thermal_layering,
    )

    _, assessment = requires_thermal_layering(weather, occasion=style_dress_for or "", month=month)
    target_season = assessment.target_season if assessment else None
    is_rain = is_rainy_weather(weather)
    suit_group_ids = collect_suit_group_ids(raw_closet)

    item_dcs = [
        _canonical_dress_code({**raw_by_id.get(str(it.get("closet_item_id") or it.get("id") or ""), {}), **it})
        for it in items
    ]
    dc_counts = Counter(dc for dc in item_dcs if dc)
    dominant_dc = dc_counts.most_common(1)[0][0] if dc_counts else ""
    indices_ordered = sorted(
        range(len(items)),
        key=lambda i: (0 if (item_dcs[i] and dominant_dc and item_dcs[i] != dominant_dc) else 1, i),
    )
    used_ids = {str(it.get("closet_item_id") or it.get("id") or "") for it in items}

    for idx in indices_ordered:
        it = items[idx]
        cid = it.get("closet_item_id") or it.get("id")
        c_item = raw_by_id.get(cid)
        if not c_item:
            continue
        c_role = _effective_garment_role(c_item)
        candidates = [
            x for x in raw_closet
            if x.get("id") != cid
            and str(x.get("id") or "") not in used_ids
            and _effective_garment_role(x) == c_role
            and (
                assessment is None
                or is_item_seasonally_allowed(
                    x,
                    target_season,
                    assessment,
                    is_rain=is_rain,
                    is_shorts=is_shorts_garment(x, role=c_role),
                )
            )
            and calculate_garment_style_score(
                x,
                style_dress_for,
                is_tags_mode=is_tags_mode,
                occupation=occupation,
                respect_occupation=respect_occupation,
                description=description,
                suit_group_ids=suit_group_ids,
            ) > -50
        ]
        candidates.sort(
            key=lambda cand: (
                *compute_item_rotation_penalties(cand),
                -calculate_garment_style_score(
                    cand,
                    style_dress_for,
                    is_tags_mode=is_tags_mode,
                    occupation=occupation,
                    respect_occupation=respect_occupation,
                    description=description,
                    suit_group_ids=suit_group_ids,
                ),
            ),
        )
        for cand in candidates:
            trial = list(items)
            cand_img = (
                cand.get("clean_image_url")
                or cand.get("reconstructed_image_url")
                or cand.get("cutout_url")
                or cand.get("image_url")
                or it.get("image_url")
            )
            trial[idx] = {
                **it,
                "id": cand["id"],
                "closet_item_id": cand["id"],
                "dress_code": cand.get("dress_code"),
                "title": cand.get("title") or cand.get("name") or it.get("title"),
                "name": cand.get("name") or cand.get("title") or it.get("name"),
                "description": cand.get("title") or cand.get("name") or it.get("description"),
                "clean_image_url": cand_img,
                "image_url": cand_img,
                "thumbnail_data_url": cand.get("thumbnail_data_url") or cand_img,
            }
            if not violates_description_pairing(trial, description, raw_by_id):
                prop["items"] = trial
                logger.info(
                    "Enforced description pairing guardrail: replaced %s (%s) with %s (%s)",
                    cid,
                    c_item.get("title"),
                    cand["id"],
                    cand.get("title"),
                )
                return True
    return False


async def generate_scheduled_proposals(
    user: dict[str, Any],
    style_dress_for: str | None = None,
    weather: dict[str, Any] | None = None,
    calendar_events: list[dict[str, Any]] | None = None,
    exclude_item_ids: set[str] | list[str] | None = None,
    target_date: datetime | str | None = None,
    filter_tags: list[str] | None = None,
    is_tags_filter: bool = False,
    description: str | None = None,
) -> dict[str, Any]:
    """Generate 1 scheduled outfit proposal using the rotation prioritized items."""
    user = dict(user)
    user.pop("_id", None)
    user_id = user["id"]

    # Determine unified preferences (base style, description, tags) from user scheduler settings
    sched_settings = user.get("scheduler_settings") or {}
    respect_occupation = sched_settings.get("respect_occupation", True)
    user_occupation = (user.get("occupation") or "").strip()

    prefs = resolve_scheduler_preferences(user)
    if not is_tags_filter and prefs["is_tags_filter"]:
        is_tags_filter = True
    if is_tags_filter and not filter_tags:
        if prefs["filter_tags"]:
            filter_tags = list(prefs["filter_tags"])
        elif style_dress_for and sched_settings.get("style_option") == "tags":
            filter_tags = [t.strip() for t in style_dress_for.replace(";", ",").split(",") if t.strip()]

    user_description = (description if description is not None else prefs["description"]).strip()
    if style_dress_for is None:
        style_dress_for = prefs["effective_style"]

    # Determine target day and date for the outfit selection
    user_timezone = sched_settings.get("timezone") or "UTC"
    try:
        from zoneinfo import ZoneInfo
        local_now = datetime.now(timezone.utc).astimezone(ZoneInfo(user_timezone))
    except Exception:
        local_now = datetime.now(timezone.utc)

    # By default, scheduled daily outfit suggestions are ALWAYS for tomorrow, giving users time
    # to prepare, change, iron, or mend their garments in advance.
    if isinstance(target_date, str):
        try:
            target_date_obj = datetime.strptime(target_date, "%Y-%m-%d")
        except Exception:
            target_date_obj = local_now + timedelta(days=1)
    elif isinstance(target_date, datetime):
        target_date_obj = target_date
    else:
        target_date_obj = local_now + timedelta(days=1)

    target_day_name = target_date_obj.strftime("%A")
    target_date_str = target_date_obj.strftime("%Y-%m-%d")
    is_tomorrow = target_date_str > local_now.strftime("%Y-%m-%d")

    # If weather was not passed in, attempt to fetch it directly for the target day
    if not weather:
        try:
            from app.services.weather_service import weather_service, get_target_weather
            loc = user.get("location") or user.get("home_location") or {}
            lat = loc.get("latitude") or loc.get("lat")
            lng = loc.get("longitude") or loc.get("lng") or loc.get("lon")
            lang = user.get("preferred_language") or "en"
            if lat is not None and lng is not None and weather_service is not None:
                raw_weather = await weather_service.fetch(float(lat), float(lng), lang=lang)
                weather = get_target_weather(raw_weather, is_next_day=is_tomorrow)
        except Exception as w_exc:
            logger.warning("Failed to fetch weather inside scheduler brain for user %s: %s", user_id, w_exc)

    # If calendar events were not passed in, attempt to fetch for the target day
    if calendar_events is None:
        try:
            from app.services.calendar_service import calendar_service
            from zoneinfo import ZoneInfo
            local_start = datetime(target_date_obj.year, target_date_obj.month, target_date_obj.day, 0, 0, 0, tzinfo=ZoneInfo(user_timezone))
            local_end = datetime(target_date_obj.year, target_date_obj.month, target_date_obj.day, 23, 59, 59, tzinfo=ZoneInfo(user_timezone))
            calendar_events = await calendar_service.get_events_for_user(
                user,
                time_min=local_start.astimezone(timezone.utc),
                time_max=local_end.astimezone(timezone.utc)
            )
        except Exception as cal_exc:
            logger.warning("Failed to fetch calendar events in scheduler brain: %s", cal_exc)

    # Fetch recent wardrobe history for genuine rotation across days
    recent_item_weights, recent_items_summary = await get_recent_wardrobe_history(
        user_id,
        target_date_str=target_date_str,
        lookback_days=14,
    )
    if exclude_item_ids:
        for eid in exclude_item_ids:
            recent_item_weights[str(eid)] = 0

    user_gender = user.get("sex") or user.get("gender")
    # Fetch closet items prioritized by tag restriction, description rules, rotation, and weather/season matching
    raw_closet = await get_rotation_prioritized_closet(
        user_id,
        limit=50,
        style_dress_for=style_dress_for,
        weather=weather,
        filter_tags=filter_tags,
        is_tags_filter=is_tags_filter,
        occupation=user_occupation if respect_occupation else None,
        respect_occupation=respect_occupation,
        user_gender=user_gender,
        recent_item_weights=recent_item_weights,
        target_date=target_date_str,
        description=user_description,
    )
    from app.services.fashion_rules_rag import (
        filter_gender_closet_items,
        filter_modesty_closet_items,
        format_rules_for_prompt,
        retrieve_fashion_axioms,
    )
    raw_closet = filter_modesty_closet_items(
        filter_gender_closet_items(raw_closet, user_gender),
        user.get("modesty_level"),
    )

    # If exclude_item_ids passed (e.g. from previous daily proposals today), prioritize fresh items
    if exclude_item_ids:
        exclude_set = set(exclude_item_ids)
        fresh_closet = [x for x in raw_closet if x["id"] not in exclude_set]
        used_closet = [x for x in raw_closet if x["id"] in exclude_set]
        raw_closet = fresh_closet + used_closet

    # Slim down closet items to prevent sending massive base64 image strings and embeddings to the LLM,
    # but include fit/cut/color/rotation metadata so LLM enforces aesthetic & layering harmony
    prioritized_closet = [
        {
            "id": item["id"],
            "title": item.get("title") or item.get("name") or "Garment",
            "category": item.get("category"),
            "sub_category": item.get("sub_category"),
            "item_type": item.get("item_type"),
            "fabric_materials": item.get("fabric_materials"),
            "color": item.get("color"),
            "colors": item.get("colors"),
            "brand": item.get("brand"),
            "pattern": item.get("pattern"),
            "material": item.get("material"),
            "fit": item.get("fit"),
            "cut": item.get("cut"),
            "silhouette": item.get("silhouette"),
            "sleeve_length": item.get("sleeve_length"),
            "dress_code": item.get("dress_code"),
            "season": item.get("season"),
            "tags": item.get("tags") or [],
            "wear_count": max(0, int(item.get("wear_count") or 0)),
            "last_worn": item.get("last_worn_at") or "never",
            "rotation_priority": rotation_priority_label(item),
        }
        for item in raw_closet
    ]

    style_prompt = style_dress_for or "casual/daily dress"
    tokens = [t.strip() for t in style_prompt.replace(";", ",").split(",") if t.strip()]
    if not tokens:
        tokens = [style_prompt.strip()]

    all_syns = set()
    for tok in tokens:
        all_syns.add(tok)
        all_syns.update(SYNONYMS.get(tok.lower(), []))
    all_syns.update(SYNONYMS.get(style_prompt.strip().lower(), []))
    syns_list = sorted([s for s in all_syns if s.lower() not in [t.lower() for t in tokens]])
    if syns_list:
        syns_hint = f" (Keywords/Tags/Synonyms: {', '.join(syns_list[:10])})"
    else:
        syns_hint = ""
    style_display = f"{style_prompt}{syns_hint}"

    active_tag_tokens = filter_tags if (is_tags_filter and filter_tags) else tokens
    is_multi_tag = len(active_tag_tokens) > 1
    tag_list_str = ", ".join(f"'{t}'" for t in active_tag_tokens)
    syns_hint_str = f" or matching synonyms ({', '.join(syns_list[:8])})" if syns_list else ""

    if is_tags_filter:
        tag_vibe_rule = (
            f"   - STRICT TAG FILTER MODE ({tag_list_str}):\n"
            f"     • The user has chosen the 'Tags' style option and strictly filtered their wardrobe by tag(s): {tag_list_str}.\n"
            f"     • CURATE EXCLUSIVELY FROM THE USER'S TAGGED GARMENTS: Select the outfit strictly from the items listed below that possess the tag(s) {tag_list_str}.\n"
            f"     • DO NOT assume or project office, corporate meeting, or formal workwear requirements onto the user just because a tag is named 'work' or 'עבודה'. The user's work garments reflect their actual profession (e.g. electrician, technician, tradesperson, active work, or everyday functional wear).\n"
            f"     • Respect the real nature and functional cut of the tagged pieces (e.g., utility trousers, cargo pants, work t-shirts, practical workwear).\n"
            f"     • Do NOT inject formal dress shirts, blazers, or suits unless such garments are explicitly among the user's tagged items for this tag.\n"
            f"     • In the outfit 'name' and 'why' explanation, describe the authentic look and practical utility of these tagged items rather than inventing office/corporate scenarios.\n"
        )
    elif is_multi_tag:
        tag_vibe_rule = (
            f"   - MULTI-TAG VIBE SYNTHESIS & HARMONY:\n"
            f"     • The user explicitly specified multiple style tags: {tag_list_str}.\n"
            f"     • Your recommendation's overall aesthetic vibe, harmony, and title MUST synthesize ALL requested tags together (e.g., if tags are 'Work', 'Summer', 'Solid', the style vibe is 'Solid summer work outfit').\n"
            f"     • Strongly prioritize closet items matching {tag_list_str}{syns_hint_str}. An item matching multiple requested tags has the highest priority.\n"
            f"     • Directly reflect this combined vibe in the outfit 'name' and explain how each selected garment embodies this combined aesthetic in the 'why' rationale.\n"
        )
    else:
        tag_vibe_rule = (
            f"   - STYLE VIBE & TAG PRIORITY:\n"
            f"     • Target style tag/preference: '{style_prompt}'.\n"
            f"     • If the closet items list below contains garments with the tag '{style_prompt}'{syns_hint_str}, strongly prioritize selecting those items.\n"
            f"     • Ensure the outfit's aesthetic vibe, title ('name'), and 'why' rationale directly embody and reflect this style preference.\n"
        )
    
    day_prefix = "tomorrow, " if is_tomorrow else ""
    day_label = f"tomorrow ({target_day_name})" if is_tomorrow else target_day_name
    weather_info = ""
    if weather:
        temp = weather.get("temp_c")
        feels = weather.get("feels_like_c")
        wind = weather.get("wind_speed")
        morning_temp = weather.get("morning_temp_c")
        t_min = weather.get("temp_min_c")
        t_max = weather.get("temp_max_c")
        cond = weather.get("condition") or weather.get("description")
        extra_bits = []
        if feels is not None and temp is not None and feels != temp:
            extra_bits.append(f"feels like {feels}°C")
        if morning_temp is not None:
            extra_bits.append(f"morning commute ~{morning_temp}°C")
        if t_min is not None and t_max is not None:
            extra_bits.append(f"daily range {t_min}°C–{t_max}°C")
        elif t_min is not None:
            extra_bits.append(f"low {t_min}°C")
        if wind is not None:
            extra_bits.append(f"wind {wind} m/s")
        extra_str = f" ({', '.join(extra_bits)})" if extra_bits else ""
        weather_info = f"Weather forecast for {day_label}: {temp}°C{extra_str}, {cond}." if temp is not None else f"Weather condition for {day_label}: {cond}."

    calendar_info = ""
    if calendar_events:
        event_titles = [f"'{e.get('summary') or e.get('title') or 'Event'}'" for e in calendar_events if (e.get('summary') or e.get('title'))]
        if event_titles:
            calendar_info = f"Scheduled calendar events for {day_label}: {', '.join(event_titles)}."

    from app.services.thermal_comfort import format_thermal_guidance
    thermal_directive = format_thermal_guidance(
        weather,
        occasion=f"{style_display} {calendar_info}",
        month=target_date_obj.month,
    )
    thermal_line = f"- {thermal_directive}\n" if thermal_directive else ""

    weather_line = f"- {weather_info}\n" if weather_info else ""
    calendar_line = f"- {calendar_info}\n" if calendar_info else ""

    loc_parts = []
    for loc_obj in (user.get("address"), user.get("home_location"), user.get("location")):
        if isinstance(loc_obj, dict):
            for lk in ("city", "region", "country", "name"):
                if loc_obj.get(lk) and str(loc_obj[lk]) not in loc_parts:
                    loc_parts.append(str(loc_obj[lk]))
    cc = user.get("cultural_context")
    if isinstance(cc, dict) and cc.get("region") and str(cc["region"]) not in loc_parts:
        loc_parts.append(str(cc["region"]))
    location_info = ", ".join(loc_parts)
    location_line = f"- User Location / Cultural Region: {location_info}\n" if location_info else ""

    active_axioms = retrieve_fashion_axioms(
        user_profile=user,
        weather=weather,
        occasion=f"{style_display} {calendar_info}".strip(),
        user_text=user_description,
        closet_summary=raw_closet,
        top_k=6,
    )
    axioms_block = format_rules_for_prompt(active_axioms)
    axioms_section = f"{axioms_block}\n\n" if axioms_block else ""
    occupation_line = f"- User Occupation: '{user_occupation}' (Match to Occupation: ACTIVE)\n" if (respect_occupation and user_occupation) else ""
    description_line = f"- User Outfit Combination Description & Rules: \"{user_description}\" (STRICT MANDATE)\n" if user_description else ""
    if is_tags_filter and filter_tags:
        tag_filter_display = ", ".join(filter_tags)
        base_style_part = (
            f"- Target Style Preference: '{style_display}'\n"
            if style_dress_for and style_dress_for.strip().lower() not in ("tags", tag_filter_display.lower())
            else ""
        )
        context_style_line = (
            f"{base_style_part}"
            f"- Target Wardrobe Tag Filter: '{tag_filter_display}' (Strict Tag Mode: curate outfit from garments tagged {tag_list_str})\n"
        )
    else:
        context_style_line = f"- Target Occasion / Style Preference: '{style_display}'\n"

    description_rule = ""
    if user_description:
        no_mix_line = (
            "   - CRITICAL UNIFORM DRESS-CODE MANDATE: The user forbade mixing dress codes. ALL items in the outfit (top, outerwear, bottom, shoes) MUST share the SAME 'dress_code' (for example, all 'casual' — NEVER combine 'smart-casual' or 'business' with 'casual' or 'athletic').\n"
            if _description_forbids_dress_code_mixing(user_description)
            else ""
        )
        short_sleeve_outerwear_line = (
            "   - INDOOR SHORT-SLEEVE BASE + COMMUTE OUTERWEAR: Even though the user prefers short-sleeve shirts (worn indoors in heated/AC spaces), NEVER send them out in cool/cold morning commutes or outdoor weather without removable sleeved outerwear (jacket, blazer, cardigan, hoodie, or coat) on top.\n"
            if _description_mandates_short_sleeve(user_description)
            else ""
        )
        description_rule = (
            f"2b. USER OUTFIT COMBINATION DESCRIPTION & CUSTOM CONSTRAINTS (HIGHEST PRIORITY):\n"
            f"   - The user explicitly wrote this custom rule/description: \"{user_description}\".\n"
            f"   - Strictly obey EVERY positive instruction (e.g. 'Always use short-sleeve T-shirts') AND EVERY negative or pairing prohibition (e.g. 'Never use shorts with long-sleeve shirts').\n"
            f"{no_mix_line}"
            f"{short_sleeve_outerwear_line}"
            f"   - Double-check your complete outfit combination against \"{user_description}\" before finalizing to ensure zero rule violations.\n"
        )

    occupation_rule = ""
    if respect_occupation and user_occupation:
        occupation_rule = (
            f"3. USER OCCUPATION & PROFESSIONAL DRESS CODE DEMANDS:\n"
            f"   - Stated Occupation: '{user_occupation}'. The outfit recommendation MUST authentically suit the physical, social, and functional demands of this profession:\n"
            f"     • Legal, Corporate, Finance & Executive (e.g. lawyer, attorney, judge, banker, corporate executive, accountant): "
            f"Prefer formal or sharp business/smart-casual dress codes. Prioritize tailored suits, blazers, dress shirts, dress trousers, and polished dress shoes / oxfords / heels.\n"
            f"     • Skilled Trades, Construction, Active / On-the-Go & Physical Work (e.g. active_onthego, electrician, construction builder, plumber, contractor, technician, mechanic, carpenter, field technician): "
            f"Prefer casual, durable, and practical workwear. Curate outfits comfortable for physical labor and movement, including rugged utility/cargo pants, durable work t-shirts/hoodies, weather-protective jackets/coats, and safety shoes / work boots. Strictly NEVER curate 3-piece suit waistcoats/vests, blazers, suits, or dress shoes.\n"
            f"     • Medical & Healthcare (e.g. doctor, nurse): Prioritize clean, functional, comfortable attire with supportive footwear and ease of movement.\n"
            f"     • Tech, Creative & Startup: Prioritize relaxed smart-casual, modern clean staples, and comfortable sneakers.\n"
            f"     • Other Occupations: Adapt functionally and stylistically to the day-to-day work environment of '{user_occupation}'.\n"
            f"   - Highlight this occupational context in the outfit title ('name') and 'why' explanation.\n"
        )

    user_lang = ((user or {}).get("preferred_language") or "en").lower().split("-")[0]
    from app.services.i18n import LANG_NAMES
    lang_name = LANG_NAMES.get(user_lang, "English")
    lang_rule = (
        f"MANDATORY OUTPUT LANGUAGE ({lang_name}):\n"
        f"- The user's preferred language is {lang_name} (code: '{user_lang}').\n"
        f"- ALL free-text fields in your JSON response ('reasoning_summary', outfit 'name', and 'why') MUST be written entirely in fluent, natural {lang_name}.\n"
        f"- NEVER use a different language when the user language is {lang_name}!\n"
        f"- Give the outfit an authentic, stylish {lang_name} name suited to the occasion, style, and context.\n\n"
    )

    recent_items_prompt_section = ""
    # Combine recent_items_summary with exclude_item_ids if provided
    combined_recent_summary = list(recent_items_summary or [])
    if exclude_item_ids:
        raw_by_id = {x["id"]: x for x in raw_closet if x.get("id")}
        existing_cids = {str(ri.get("id")) for ri in combined_recent_summary}
        for eid in exclude_item_ids:
            s_eid = str(eid)
            if s_eid not in existing_cids:
                matching_item = raw_by_id.get(s_eid)
                combined_recent_summary.append({
                    "id": s_eid,
                    "name": (matching_item.get("title") or matching_item.get("name") or "Recently suggested item") if matching_item else "Recently suggested item",
                    "role": matching_item.get("category") or "garment" if matching_item else "garment",
                    "days_ago": 0,
                })
                existing_cids.add(s_eid)

    if combined_recent_summary:
        lines = []
        for ri in combined_recent_summary[:25]:
            role = ri.get("role", "garment")
            name = ri.get("name", "Item")
            days_ago = ri.get("days_ago", 1)
            day_str = "today" if days_ago == 0 else ("yesterday" if days_ago == 1 else f"{days_ago} days ago")
            lines.append(f"     • {name} ({role}) - worn/scheduled {day_str}")
        recent_items_prompt_section = (
            f"   - RECENTLY WORN / SCHEDULED ITEMS (STRICTLY DO NOT REPEAT):\n"
            + "\n".join(lines) + "\n"
            f"     • ROTATION MANDATE: The user explicitly requires diverse daily wardrobe rotation to fully utilize all closet assets.\n"
            f"     • You MUST NOT select any garment listed above unless there are literally no other garments available in that category in the closet inventory below.\n"
            f"     • Prioritize garments marked with rotation_priority: 'high (unworn)' and low wear_count to ensure the entire closet is rotated through across days.\n"
            f"     • Pick fresh, unworn pieces from the closet items below to create an exciting, new combination!\n"
        )

    prompt = (
        f"PERSONA & EXPERTISE:\n"
        f"You are a senior fashion stylist and dresser with 30 years of experience in multi-nationality and cultural fashion and trends. "
        f"You have deep fashion knowledge, and rules like color matching, material matching, body fitting, pattern matching, and cultural and religious restrictions are natural to you; "
        f"you constantly keep up with current local fashion and social trends. Your ability to tailor a perfect outfit for an event and weather from the customer's own garments, "
        f"following the customer's restrictions and orders, is well known and admired.\n\n"
        f"{lang_rule}"
        f"GOAL:\n"
        f"Generate EXACTLY 1 complete, distinct, and coordinated full-body outfit recommendation for {day_prefix}{target_day_name} ({target_date_str}) from the user's Closet items below, "
        f"following Fashion and Social Rules and Restrictions.\n\n"
        f"CONTEXT & APPLIED FILTERS:\n"
        f"{context_style_line}"
        f"{description_line}"
        f"{occupation_line}"
        f"{weather_line}"
        f"{calendar_line}"
        f"{location_line}\n"
        f"{axioms_section}"
        f"STRICT STYLING RULES & RESTRICTIONS:\n"
        f"1. FASHION, AESTHETIC & SOCIAL/RELIGIOUS RESTRICTIONS (MANDATORY):\n"
        f"   - Always obey the Ground-Truth Fashion Design Axioms above: color harmony (60-30-10, suit-to-shoe darkness, no competing bright colors), pattern scale separation (never stack competing bold patterns), body-shape & height cut suitability, and local social/modest/geopolitical rules.\n"
        f"   - STRICT FIT & LAYERING ORDER: NEVER layer a tight/fitted outer garment (slim blazer, vest, corset, cropped jacket) over a loose/oversized/chunky inner garment (oversized hoodie, baggy tunic, chunky sweater), and NEVER pair loose/baggy tops with wide/baggy bottoms without waist definition.\n"
        f"   - UNIVERSAL 3-LAYER DISCIPLINE (FOR EVERY LAYERED OUTFIT):\n"
        f"     • Core Formula: Combine a fitted Base Layer (`top`), a textured or insulating Mid Layer (`outerwear`), and a structured Outer Layer / Shell (`outerwear`) so the outfit adapts to changing temperatures without losing shape.\n"
        f"     • Thin to thick: Keep the lightest, smoothest fabrics closest to your skin and heavier, stiffer fabrics on the outside.\n"
        f"     • Hemline discipline: Either tuck in your base layer or ensure your outer layer is slightly longer so the inner hem doesn't poke out awkwardly.\n"
        f"     • Color anchoring: Stick to two neutral tones and one accent color (or tonal shades of the same color) so multiple layers look cohesive rather than busy.\n"
        f"   - PROVEN LAYERED OUTFIT FORMULAS (PREFER MATCHING CLOSET ITEMS WHEN AVAILABLE):\n"
        f"     1) Everyday Casual: Crewneck tee or lightweight long-sleeve shirt (`top`) + unbuttoned flannel, denim shirt, or corduroy overshirt (`outerwear` Mid Layer) + bomber jacket, field jacket, or utility coat (`outerwear` Outer Layer; skip outer jacket in mild weather). Smooth cotton under textured flannel/canvas adds visual interest while staying relaxed.\n"
        f"     2) Smart Casual: Oxford cloth button-down (OCBD) or crisp poplin shirt (`top`) + fine-gauge crewneck sweater, V-neck knit, or cardigan (`outerwear` Mid Layer) + unstructured blazer, chore coat, or suede jacket (`outerwear` Outer Layer) to elevate casual trousers or dark denim cleanly without sleeve bunching.\n"
        f"     3) Cold Weather: Fitted merino wool or cotton-blend turtleneck / mock neck (`top`) + chunky cardigan, quilted vest, or relaxed wool sweater (`outerwear` Mid Layer, optional depending on chill) + tailored wool overcoat, trench coat, or parka (`outerwear` Outer Layer) for a face-framing clean vertical line.\n"
        f"2. APPLIED TAG FILTERS & STYLE VIBE:\n"
        f"{tag_vibe_rule}"
        f"   - Only when no matching tags are found for an essential category or to complete the full-body outfit (e.g. if there are no shoes with the tag), select neutral complementary items from the closet inventory below to complete the full-body outfit.\n"
        f"{description_rule}"
        f"{occupation_rule}"
        f"4. STRICT WARDROBE ROTATION & DIVERSITY (MANDATORY):\n"
        f"{recent_items_prompt_section}"
        f"   - Rotate items within categories: make every item in the closet count and get used. Strongly favor unworn garments (rotation_priority: 'high (unworn)') and items with wear_count: 0.\n"
        f"   - NEVER repeatedly select the same tops, bottoms, or shoes day after day.\n"
        f"   - Select a fresh, cohesive combination suited for {day_label}.\n"
        f"5. NEVER MIX CATEGORIES (STRICT ANATOMICAL & 3-LAYER ROLES):\n"
        f"   - A garment's JSON 'role' MUST strictly match its layer and anatomical role (3-Layer System: Base Layer -> Mid Layer -> Outer Layer / Shell):\n"
        f"     • Base Layer (shirts, T-shirts, polos, blouses, tank tops, thermal undershirts, fitted turtlenecks/mock necks) MUST use role: 'top'.\n"
        f"     • Category 'Bottom' / 'Bottoms' / 'Pants' / 'Jeans' / 'Shorts' / 'Skirts' MUST use role: 'bottom'.\n"
        f"     • Category 'Footwear' / 'Shoes' / 'Sneakers' / 'Boots' / 'Sandals' MUST use role: 'shoes'. NEVER label shoes or footwear as a 'top' or 'bottom'!\n"
        f"     • Mid Layers (sweaters, fine-gauge knits, cardigans, hoodies, sweatshirts, fleeces, quilted vests, and unbuttoned flannel/denim/corduroy overshirts or shackets worn over a tee) AND Outer Layers / Shells (coats, overcoats, trench coats, parkas, raincoats, windbreakers, bomber/field/utility/chore/suede jackets, unstructured or tailored blazers, leather jackets) MUST BOTH use JSON role: 'outerwear', and MUST ALWAYS be paired with a true Base Layer ('top') underneath!\n"
        f"     • Category 'Dress' / 'Full Body' (including abaya, galabiya, kurta dress, kaftan, thobe) MUST use role: 'dress'. Non-wool full-body garments (abaya, galabiya, kurta dress, or winter/cool dresses) MUST also include a Base Layer shirt or warm thermal layer (role: 'top') underneath.\n"
        f"     • Category 'Accessories' / 'Bags' / 'Belts' / 'Hats' MUST use role: 'accessory'.\n"
        f"   - Never duplicate top, bottom, shoes, or dress. EXCEPTION — MULTI-LAYER OUTERWEAR: in rain or below 14°C effective/morning-commute temperature, include TWO 'outerwear' items when the closet allows: an insulating Mid Layer (hoodie, fleece, sweater, cardigan, insulated vest) worn OVER a Base Layer ('top') and UNDER a protective Outer Layer / Shell (rain jacket, waterproof or insulated jacket, coat). A Mid Layer hoodie or sweatshirt is NOT rain protection!\n"
        f"6. WEATHER AWARE & THERMAL LAYERING:\n"
        f"   - Above 22°C: Shorts & short-sleeve Base Layer (~0.36 clo minimal insulation).\n"
        f"   - 18°C–20°C (Crossover Zone): Light trousers or jeans replace shorts/capris for casual wear, paired with a Base Layer T-shirt and a carryable light Mid Layer. Direct sun can keep shorts viable, while wind/shade (-3°C to -4°C) or autumn/winter acclimatization triggers an immediate switch to full-length long pants.\n"
        f"   - 14°C–17°C: Full-length long pants (NEVER shorts or capris/3/4 pants) + Base Layer ('top') + light Mid Layer or light Outer Layer (hoodies, sweaters, cardigans, light jackets; ~0.61 clo).\n"
        f"   - Below 14°C effective or morning-commute temperature: Full winter outfits — Base Layer ('top'), full-length long trousers (NEVER capris or shorts), warm Mid Layer / Outer Layer / Shell, closed shoes/boots, and winter-appropriate headwear (beanie/wool hat, or baseball/flat/newsboy cap ONLY if 'winter' is in its seasons list — NEVER non-winter caps or summer sun hats).\n"
        f"{thermal_line}"
        f"7. CALENDAR AWARE:\n"
        f"   - When calendar events are scheduled for the day, tailor the outfits to appropriately suit those event descriptions (e.g., formal/business for meetings, smart-casual for lunches, functional for active/outdoor events).\n"
        f"8. COMPLETE FULL-BODY OUTFIT (MANDATORY BASE LAYER + BOTTOM + SHOES + WEATHER LAYERS):\n"
        f"   - Every outfit recommendation MUST be a COMPLETE full-body outfit consisting of: 1) Either (a Base Layer 'top' AND a 'bottom') OR a 'dress' (with a Base Layer/thermal 'top' underneath unless the dress is wool/thermal), and 2) 'shoes' (footwear). Whenever ANY Mid Layer or Outer Layer / Shell (role: 'outerwear', including sweaters, hoodies, jackets, coats) is worn, a true Base Layer ('top') MUST be worn underneath! If an outfit cannot include a base layer (especially with a wool sweater), explicitly note in the rationale that the outfit does not contain a base layer and that wearing a wool sweater directly against the body might cause discomfort.\n"
        f"   - MANDATORY THERMAL & RAIN RULE: When temperature is <= 17.5°C, morning commute temperature is chilly (< 14°C), effective temp <= 17.5°C, or conditions are rainy, you MUST include a Base Layer ('top') PLUS sleeved Mid Layer / Outer Layer / Shell ('outerwear': jacket, blazer, coat, raincoat, sweater, cardigan, hoodie). NEVER recommend a bare short-sleeve T-shirt alone, NEVER wear Mid Layer hoodies or Outer Layers without a Base Layer underneath, and NEVER count a sleeveless suit vest / waistcoat (ווסט) as warm Mid/Outer protection or rain protection!\n"
        f"   - Shoes/footwear are MANDATORY for every single outfit recommendation.\n"
        f"   - List items inside the 'items' array strictly in inside-out, top-to-bottom anatomical order:\n"
        f"     1st: 'top' (Base Layer shirt / thermal undershirt)\n"
        f"     2nd: 'dress' (if wearing a full-body garment)\n"
        f"     3rd: 'outerwear' (Mid Layer first, then Outer Layer / Shell)\n"
        f"     4th: 'bottom' (if not wearing a dress)\n"
        f"     5th: 'shoes' (footwear)\n"
        f"     6th: 'accessory' (if any)\n"
        f"9. APPROPRIATE ACCESSORIES (NO FASHION CLASH):\n"
        f"   - ONLY add an accessory if it harmonizes with the dress code, season, and clothing items.\n"
        f"   - SEASONAL HEADWEAR: In winter, below 14°C effective/morning-commute temperature, or in rain <= 16°C, choose a warm hat (beanie, knit/wool hat, trapper hat) or a baseball cap / flat cap / newsboy cap ONLY when 'winter' appears in its `season` metadata — NEVER suggest a non-winter cap, trucker cap, bandana, visor, or sun hat! Above 22°C, NEVER choose a beanie or wool hat.\n"
        f"   - NEVER pair a formal necktie or bowtie with a casual graphic T-shirt, tank top, sportswear, shorts, or swim trunks! Formal ties belong ONLY with formal collared dress shirts, blazers, and suits.\n"
        f"10. STRICT CLOSET INVENTORY CONSTRAINT:\n"
        f"   - You MUST select items ONLY from the user's closet_summary provided in the context. Under no circumstances should you recommend items that the user does not own or that have a null closet_item_id. Every recommended item must map to a valid closet item ID from the context.\n\n"
        f"Output MUST be in JSON matching this TypeScript type:\n"
        f"{{\n"
        f"  \"reasoning_summary\": string,\n"
        f"  \"outfit_recommendations\": Array<{{\n"
        f"    \"name\": string, // 3-6 words. A short descriptive title capturing the outfit's essence and vibe (e.g., 'Casual Blue & White Summer Hangout', 'Classic Charcoal Sophistication', 'Refined Warm Elegance', 'אלגנטיות חגיגית לחתונה'). NEVER use a single garment name or the bottom item name as the outfit title! Avoid generic titles like 'The Look' or 'Outfit 1'.\n"
        f"    \"items\": Array<{{\n"
        f"      \"role\": \"top\"|\"bottom\"|\"outerwear\"|\"shoes\"|\"accessory\"|\"dress\",\n"
        f"      \"description\": string, // Use the item's title/description from the list.\n"
        f"      \"closet_item_id\": string // MUST be a valid ID from the closet list above. Cannot be null.\n"
        f"    }}>,\n"
        f"    \"why\": string, // Rich 2-3 sentence explanation of WHY this outfit was curated: specifically explain how the weather/rain/morning temperature, requested {('tag(s) ' + tag_list_str) if is_tags_filter else ('tags/style (' + style_prompt + ')')}, dress code, occupation/calendar fit, layering function, and color harmony work together. Explain the reasoning — NEVER merely list garment names like 'Curated outfit, including ...'.\n"
        f"    \"confidence\": number\n"
        f"  }}> // Curate exactly 1 outfit recommendation\n"
        f"}}"
    )

    from app.services.user_preferences import render_user_preferences
    prefs_block, _ = render_user_preferences(user)

    # Trigger Gemini Stylist with resolved API key
    svc = _get_scheduler_stylist_service(user)
    res_json = await svc.advise(
        session_id=f"scheduled-scheduler-{uuid.uuid4().hex[:8]}",
        user_text=prompt,
        image_base64=None,
        weather=weather,
        calendar_events=calendar_events,
        user_profile=user,
        closet_summary=prioritized_closet,
        user_preferences_block=prefs_block,
    )

    # Extract proposals and limit to 1 daily outfit
    proposals = (res_json.get("outfit_recommendations") or [])[:1]
    
    valid_ids = {x["id"] for x in raw_closet if x.get("id")}
    for prop in proposals:
        for item in prop.get("items", []):
            cid = item.get("closet_item_id")
            if isinstance(cid, list):
                cid = cid[0] if cid else None
            if isinstance(cid, dict):
                cid = cid.get("id") or cid.get("closet_item_id")
            if isinstance(cid, str):
                cid = cid.strip()
                item["closet_item_id"] = cid
            else:
                item["closet_item_id"] = None
                cid = None

            if cid and len(cid) < 36:
                match = next((x["id"] for x in raw_closet if x.get("id", "").startswith(cid)), None)
                if match:
                    item["closet_item_id"] = match
                    logger.info("Resolved truncated ID %s to full UUID %s", cid, match)
            
            # Validate that the item matches an actual item in the closet list
            if not item.get("closet_item_id") or item["closet_item_id"] not in valid_ids:
                desc = (item.get("description") or item.get("title") or "").lower().strip()
                role = norm_category(item.get("role") or item.get("category"))
                if role in ("footwear", "shoes"):
                    role = "shoes"
                found_match = None
                if desc:
                    found_match = next((x for x in raw_closet if x.get("title", "").lower() in desc or desc in x.get("title", "").lower()), None)
                if not found_match and role:
                    found_match = next((x for x in raw_closet if norm_category(x.get("category")) == role), None)
                if found_match:
                    item["closet_item_id"] = found_match["id"]
                    logger.info("Recovered unmapped LLM item '%s' to closet item %s (%s)", desc, found_match["id"], found_match.get("title"))
                else:
                    logger.warning("Dropping unmapped LLM item not in closet list: %s", item)
                    item["closet_item_id"] = None
        
        # Strict Tag Guardrail: Ensure every category with seasonally-valid tagged items uses ONLY tagged items
        # (preserving thermally required outerwear/warm hats/base shirts when no tagged equivalent exists)
        if is_tags_filter and filter_tags:
            from app.services.stylist_qa_engine import is_shorts_garment
            from app.services.thermal_comfort import (
                is_explicit_rainwear,
                is_item_seasonally_allowed,
                is_rainy_weather,
                is_warm_headwear,
                is_warm_or_long_sleeve_top,
                is_weather_shell_outerwear,
                is_winter_eligible_headwear,
                needs_outer_shell,
                needs_warm_headwear,
                requires_thermal_layering,
            )
            needs_layering_guard, guard_assess = requires_thermal_layering(weather, occasion=style_dress_for or "", month=target_date_obj.month)
            guard_target_season = guard_assess.target_season if guard_assess else None
            guard_rain = is_rainy_weather(weather)
            has_any_outerwear = any(_effective_garment_role(x) == "outerwear" for x in raw_closet)
            raw_by_id = {c["id"]: c for c in raw_closet if c.get("id")}
            used_ids = {item.get("closet_item_id") for item in prop.get("items", []) if item.get("closet_item_id")}
            tag_removed_items: list[dict[str, Any]] = []
            tag_added_items: list[dict[str, Any]] = []
            for item in prop.get("items", []):
                cid = item.get("closet_item_id")
                c_item = raw_by_id.get(cid)
                if c_item:
                    c_role = _effective_garment_role(c_item)
                    cat_tagged = [
                        x for x in raw_closet
                        if _effective_garment_role(x) == c_role
                        and _item_has_any_tag(x, filter_tags)
                        and (
                            guard_assess is None
                            or is_item_seasonally_allowed(
                                x,
                                guard_target_season,
                                guard_assess,
                                is_rain=guard_rain,
                                is_shorts=is_shorts_garment(x, role=c_role),
                            )
                        )
                    ]
                    if cat_tagged and not _item_has_any_tag(c_item, filter_tags):
                        if (
                            c_role == "outerwear"
                            and needs_outer_shell(guard_assess, is_rain=guard_rain)
                            and is_weather_shell_outerwear(c_item)
                        ):
                            shell_fn = is_explicit_rainwear if (guard_rain and is_explicit_rainwear(c_item)) else is_weather_shell_outerwear
                            if _description_forbids_dress_code_mixing(user_description):
                                c_dc = _canonical_dress_code(c_item)
                                has_matching_tagged_shell = any(
                                    shell_fn(x) and (not c_dc or _canonical_dress_code(x) == c_dc)
                                    for x in cat_tagged
                                )
                            else:
                                has_matching_tagged_shell = any(shell_fn(x) for x in cat_tagged)
                            if not has_matching_tagged_shell:
                                continue
                        if (
                            c_role == "accessory"
                            and is_winter_eligible_headwear(c_item)
                            and needs_warm_headwear(guard_assess, is_rain=guard_rain)
                            and not any(is_winter_eligible_headwear(x) for x in cat_tagged)
                        ):
                            continue
                        if c_role == "top" and needs_layering_guard and not has_any_outerwear and is_warm_or_long_sleeve_top(c_item):
                            warm_tagged = [x for x in cat_tagged if is_warm_or_long_sleeve_top(x)]
                            if not warm_tagged:
                                continue
                            cat_tagged = warm_tagged
                        replacement = next((x for x in cat_tagged if x["id"] not in used_ids), None)
                        if not replacement:
                            continue
                        tag_removed_items.append(dict(item))
                        used_ids.discard(cid)
                        used_ids.add(replacement["id"])
                        logger.info("Enforcing strict tag filter: replacing non-tagged %s (%s) with tagged item %s (%s)", cid, c_item.get("title"), replacement["id"], replacement.get("title"))
                        item["closet_item_id"] = replacement["id"]
                        item["id"] = replacement["id"]
                        item["description"] = replacement.get("title") or replacement.get("name")
                        item["title"] = replacement.get("title") or replacement.get("name")
                        item["name"] = replacement.get("name") or replacement.get("title")
                        tag_added_items.append(dict(item))
            if tag_removed_items:
                try:
                    from app.services.stylist_qa_engine import synchronize_outfit_why_narrative

                    synchronize_outfit_why_narrative(
                        prop,
                        prop.get("items") or [],
                        ["Enforced strict tag filter"],
                        style_dress_for or "",
                        lang=user_lang,
                        removed_items=tag_removed_items,
                        added_items=tag_added_items,
                        weather=weather,
                        location=location_info or None,
                        occupation=user_occupation if respect_occupation else None,
                        filter_tags=filter_tags,
                    )
                except Exception as sync_exc:  # noqa: BLE001
                    logger.debug("Tag guardrail narrative sync skipped: %s", sync_exc)

        # Enforce free-text Description pairing & uniform dress-code prohibitions
        desc_mutated = False
        if user_description:
            desc_mutated = _enforce_description_pairing_guardrail(
                prop,
                raw_closet,
                user_description,
                style_dress_for=style_dress_for,
                is_tags_mode=is_tags_filter,
                occupation=user_occupation,
                respect_occupation=respect_occupation,
                weather=weather,
                month=target_date_obj.month,
            )

        # Guarantee complete outfit (Top + Bottom + Shoes or Dress + Shoes, plus outerwear/warm layer in cool/rainy weather)
        _ensure_complete_outfit(
            prop,
            raw_closet,
            weather=weather,
            style_dress_for=style_dress_for,
            user_description=user_description,
            lang=user_lang,
            occupation=user_occupation,
            respect_occupation=respect_occupation,
            month=target_date_obj.month,
            location=location_info or None,
            filter_tags=filter_tags,
        )

        # Re-verify pairing / uniform dress code after hydration in case thermal outerwear introduced a clash
        before_desc_items_by_id: dict[str, dict[str, Any]] = {
            str(it.get("closet_item_id") or "").strip(): dict(it)
            for it in (prop.get("items") or [])
            if isinstance(it, dict) and str(it.get("closet_item_id") or "").strip()
        }
        if user_description:
            if _enforce_description_pairing_guardrail(
                prop,
                raw_closet,
                user_description,
                style_dress_for=style_dress_for,
                is_tags_mode=is_tags_filter,
                occupation=user_occupation,
                respect_occupation=respect_occupation,
                weather=weather,
                month=target_date_obj.month,
            ):
                desc_mutated = True
        if desc_mutated:
            try:
                from app.services.stylist_qa_engine import synchronize_outfit_why_narrative

                after_desc_items = prop.get("items") or []
                after_desc_ids = {
                    str(it.get("closet_item_id") or "").strip()
                    for it in after_desc_items
                    if isinstance(it, dict) and str(it.get("closet_item_id") or "").strip()
                }
                desc_removed = [
                    it for cid, it in before_desc_items_by_id.items() if cid not in after_desc_ids
                ]
                desc_added = [
                    it for it in after_desc_items
                    if isinstance(it, dict)
                    and str(it.get("closet_item_id") or "").strip()
                    and str(it.get("closet_item_id") or "").strip() not in before_desc_items_by_id
                ]
                synchronize_outfit_why_narrative(
                    prop,
                    after_desc_items,
                    ["Enforced description dress-code and pairing constraints"] if desc_removed else [],
                    style_dress_for or "",
                    lang=user_lang,
                    removed_items=desc_removed,
                    added_items=desc_added,
                    weather=weather,
                    location=location_info or None,
                    occupation=user_occupation if respect_occupation else None,
                    filter_tags=filter_tags,
                )
            except Exception as sync_exc:  # noqa: BLE001
                logger.debug("Description narrative sync skipped: %s", sync_exc)

        # Deterministic Aesthetic & Contextual Gate + Auto-Repair
        from app.services.outfit_aesthetics import repair_outfit_aesthetics

        raw_by_id = {c["id"]: c for c in raw_closet if c.get("id")}
        hydrated_prop_items = [
            {**raw_by_id.get(str(it.get("closet_item_id") or it.get("id") or ""), {}), **it}
            for it in (prop.get("items") or [])
        ]
        before_rep_by_id = {
            str(it.get("closet_item_id") or it.get("id") or "").strip(): dict(it)
            for it in hydrated_prop_items
            if str(it.get("closet_item_id") or it.get("id") or "").strip()
        }
        repaired_items, eval_res = repair_outfit_aesthetics(
            hydrated_prop_items,
            raw_closet,
            user_profile=user,
            weather=weather,
            location=location_info or None,
            occasion=style_dress_for or "daily",
            calendar_events=calendar_events,
            recent_item_weights=recent_item_weights,
            filter_tags=filter_tags,
            is_tags_filter=is_tags_filter,
            user_description=user_description,
        )
        prop["items"] = [
            {
                "role": it.get("role") or norm_category(it.get("category")),
                "description": it.get("description") or it.get("title") or it.get("name") or "Garment",
                "title": it.get("title") or it.get("name") or it.get("description") or "Garment",
                "name": it.get("name") or it.get("title") or it.get("description") or "Garment",
                "closet_item_id": it.get("closet_item_id") or it.get("id"),
            }
            for it in repaired_items
        ]
        try:
            from app.services.stylist_qa_engine import synchronize_outfit_why_narrative

            after_rep_ids = {
                str(it.get("closet_item_id") or "").strip()
                for it in prop["items"]
                if str(it.get("closet_item_id") or "").strip()
            }
            rep_removed = [it for cid, it in before_rep_by_id.items() if cid not in after_rep_ids]
            rep_added = [
                it for it in prop["items"]
                if str(it.get("closet_item_id") or "").strip()
                and str(it.get("closet_item_id") or "").strip() not in before_rep_by_id
            ]
            # Always run narrative sync on final items so bare templates or aesthetic swaps become rich rationales
            synchronize_outfit_why_narrative(
                prop,
                prop["items"],
                ["Adjusted items during aesthetic repair"] if rep_removed else [],
                style_dress_for or "",
                lang=user_lang,
                removed_items=rep_removed,
                added_items=rep_added,
                weather=weather,
                location=location_info or None,
                occupation=user_occupation if respect_occupation else None,
                filter_tags=filter_tags,
            )
        except Exception as rep_sync_exc:  # noqa: BLE001
            logger.debug("Post-repair narrative sync skipped: %s", rep_sync_exc)
        prop["aesthetic_evaluation"] = eval_res
        prop["confidence"] = round(max(0.55, min(0.99, eval_res["harmony_score"] / 100.0)), 2)
    
    # Enforce exactly 1 curated proposal in return payload
    res_json["outfit_recommendations"] = proposals[:1]

    # Track suggested items to update last_suggested_at
    suggested_ids = []
    for prop in proposals[:1]:
        for item in prop.get("items", []):
            cid = item.get("closet_item_id")
            if cid:
                suggested_ids.append(cid)
    await update_suggested_timestamps(suggested_ids)

    return res_json


async def generate_event_proposals(
    user: dict[str, Any],
    event_prompt: str,
    location: str | None = None,
    event_name: str | None = None
) -> dict[str, Any]:
    """Generate 3 outfit proposals for a special event, incorporating marketplace search if closet matches are poor."""
    user = dict(user)
    user.pop("_id", None)
    user_id = user["id"]
    user_gender = user.get("sex") or user.get("gender")

    from app.services.fashion_rules_rag import (
        filter_gender_closet_items,
        retrieve_fashion_axioms,
    )
    from app.services.stylist_qa_engine import (
        evaluate_and_authorize_outfit,
        filter_candidate_closet_by_axioms,
    )
    from app.services.gemini_stylist import sanitize_stylist_payload

    event_context_parts = []
    if event_name and event_name.strip():
        event_context_parts.append(event_name.strip())
    if location and location.strip():
        event_context_parts.append(f"at {location.strip()}")
    if event_prompt and event_prompt.strip():
        clean_prompt = event_prompt.strip()
        if event_name and clean_prompt.startswith(f"{event_name}:"):
            clean_prompt = clean_prompt[len(event_name) + 1:].strip()
        if clean_prompt and clean_prompt != event_name:
            event_context_parts.append(f"Details: \"{clean_prompt}\"")
    full_event_context = " - ".join(event_context_parts) if event_context_parts else (event_prompt or "Special Event")

    # Fetch full candidate closet (up to 100 items), prioritizing by style and gender
    raw_closet = await get_rotation_prioritized_closet(
        user_id,
        limit=100,
        style_dress_for=full_event_context,
        user_gender=user_gender,
    )
    all_user_closet = filter_gender_closet_items(raw_closet, user_gender)

    # Retrieve fashion axioms for this event
    axioms = []
    try:
        axioms = retrieve_fashion_axioms(
            user_profile=user,
            user_text=full_event_context,
            closet_summary=all_user_closet,
            top_k=4,
        )
    except Exception as exc:
        logger.warning("Could not retrieve fashion axioms for event proposal: %s", exc)

    # Pre-filter candidate closet by active axiom negative constraints
    prioritized_closet, _ = filter_candidate_closet_by_axioms(
        all_user_closet,
        axioms,
        user_gender=user_gender,
    )
    if not prioritized_closet:
        prioritized_closet = all_user_closet

    # Slim down closet items for Gemini prompt
    slim_closet = [
        {
            "id": item["id"],
            "title": item.get("title") or item.get("name") or "Garment",
            "category": item.get("category"),
            "sub_category": item.get("sub_category"),
            "color": item.get("color") or item.get("colors"),
            "brand": item.get("brand"),
            "pattern": item.get("pattern"),
            "material": item.get("material"),
            "dress_code": item.get("dress_code"),
            "tags": item.get("tags") or [],
            "wear_count": max(0, int(item.get("wear_count") or 0)),
            "last_worn": item.get("last_worn_at") or "never",
            "rotation_priority": rotation_priority_label(item),
        }
        for item in prioritized_closet
    ]

    # 1. Search marketplace listings in parallel to broaden results
    mkt_suggestions = []
    try:
        mkt_suggestions = await suggest_for_query(
            user=user,
            query=full_event_context,
            categories=["top", "bottom", "dress", "outerwear", "shoes"],
            per_category=2
        )
    except Exception as exc:
        logger.warning("Event marketplace pre-search failed: %s", exc)

    mkt_summary_str = ""
    if mkt_suggestions:
        mkt_summary_str = "\n".join(
            f"- Marketplace Item ID: {m['listing_id']} | Title: {m.get('title')} | Price: {m.get('price_cents')} cents | Fits: {m.get('fills_slot')}"
            for m in mkt_suggestions
        )

    gender_label = f"User Gender: {user_gender} (STRICT: recommend ONLY garments appropriate for this gender).\n" if user_gender else ""

    prompt = (
        f"Generate EXACTLY 3 distinct, complete, and coordinated outfit recommendations for this special event: \"{full_event_context}\".\n"
        f"Key Requirements:\n"
        f"- {gender_label}"
        f"- Curate 3 DISTINCT looks with different tops, bottoms, and footwear across Outfit 1, 2, and 3. DO NOT repeat the same pieces across outfits unless the closet has no alternatives.\n"
        f"- Every outfit MUST be complete: either (top + bottom) or a dress, plus mandatory footwear (shoes).\n"
        f"- Strictly respect the dress code, cultural solemnity, and etiquette of \"{full_event_context}\". For weddings and formal events, NEVER recommend casual loungewear, sweatpants, beach slides, flip-flops, shorts, or distressed graphics. Prioritize dress trousers, chinos, button-down shirts, blazers, and dress shoes/loafers.\n"
        f"- Select garments EXCLUSIVELY from the provided closet_summary in context. You MUST NOT invent or select garments that do not exist in closet_summary.\n"
        f"- The outfit 'name' and 'why' MUST accurately describe ONLY the garments selected from closet_summary. NEVER include garments, colors, or materials in 'name' or 'why' that are not in 'items'.\n"
        f"- GRACEFUL DEGRADATION & SHOPPING SUGGESTIONS:\n"
        f"  If the user's closet lacks traditional, ceremonial, or formal garments required for this event (e.g., Kurta, Churidar, Sherwani for Hindu weddings; Hanbok for Korean events; Kimono for Japanese events; Tuxedo for Black Tie; Galabiya/Abaya for regional events):\n"
        f"  1. Curate the most formal, respectful combination possible from their available closet (degrading gracefully: formal -> semi-formal -> smart-casual).\n"
        f"  2. Add the ideal missing traditional and ceremonial pieces to 'shopping_suggestions' (e.g., 'Festive Silk Kurta', 'Churidar Trousers').\n"
        f"  3. In 'reasoning_summary' and 'spoken_reply', explain that you curated the best available formal look from their current wardrobe and suggested the authentic traditional garments in their shopping recommendations to complete the look. DO NOT claim the curated outfit contains or features garments that are not in 'items'.\n"
    )
    if mkt_summary_str:
        prompt += (
            f"\nAvailable Marketplace Items to purchase (use if closet matches are missing):\n"
            f"{mkt_summary_str}\n"
            f"If utilizing a marketplace item, set closet_item_id = null and describe the garment in description.\n"
        )

    from app.services.user_preferences import render_user_preferences
    prefs_block, _ = render_user_preferences(user)

    try:
        svc = _get_scheduler_stylist_service(user)
        res_json = await svc.advise(
            session_id=f"event-scheduler-{uuid.uuid4().hex[:8]}",
            user_text=prompt,
            image_base64=None,
            user_profile=user,
            closet_summary=slim_closet,
            user_preferences_block=prefs_block,
        )
    except Exception as exc:
        logger.warning("Event proposals AI generation failed (%s), using deterministic fallback", exc)
        from app.services.scheduler import _generate_fallback_advice
        res_json = _generate_fallback_advice(prioritized_closet, style_dress_for=full_event_context)

    # Run through Stylist QA Engine to validate completeness, enforce role assignments,
    # prevent gender conflicts, enforce negative constraints, and synchronize 'why' narratives.
    try:
        res_json = await evaluate_and_authorize_outfit(
            user_text=full_event_context,
            advice_payload=res_json,
            all_closet_items=all_user_closet,
            user_profile=user,
            axioms=axioms,
        )
    except Exception as qa_exc:
        logger.warning("Stylist QA Engine failed in generate_event_proposals: %s", qa_exc)

    # Sanitize payload
    lang = user.get("preferred_language") or "en"
    res_json = sanitize_stylist_payload(res_json, lang=lang)

    # Hydrate image_url and metadata for each item in each proposal
    closet_by_id = {str(x["id"]): x for x in all_user_closet if x.get("id")}
    proposals = res_json.get("outfit_recommendations") or []
    for prop in proposals:
        for item in prop.get("items", []):
            cid = str(item.get("closet_item_id") or "")
            c_item = closet_by_id.get(cid)
            if c_item:
                clean_img = c_item.get("clean_image_url") or c_item.get("image_url") or ""
                item["clean_image_url"] = clean_img
                item["image_url"] = clean_img
                item["thumbnail_data_url"] = c_item.get("thumbnail_data_url") or clean_img
                if not item.get("name"):
                    item["name"] = c_item.get("title") or c_item.get("name")
                if not item.get("description"):
                    item["description"] = c_item.get("title") or c_item.get("name")

    # 2. Check similar event similarities and location warnings
    try:
        await check_event_similarities(user_id, proposals, location, event_name or event_prompt)
    except Exception as sim_exc:
        logger.warning("Check event similarities failed: %s", sim_exc)

    # 3. Update suggested timestamps
    suggested_ids = []
    for prop in proposals:
        for item in prop.get("items", []):
            cid = item.get("closet_item_id")
            if cid and isinstance(cid, str):
                suggested_ids.append(cid)
    await update_suggested_timestamps(suggested_ids)

    # Map marketplace items if any matched
    res_json["marketplace_matches"] = mkt_suggestions
    return res_json


async def reject_garment(user_id: str, garment_id: str) -> dict[str, Any]:
    """Record a rejection for a garment.

    Increments the rejection count of a closet item. If it reaches 3,
    toggles the offer to list it on the marketplace.
    """
    db = get_db()
    item = await db.closet_items.find_one({"id": garment_id, "user_id": user_id})
    if not item:
        raise ValueError("Garment not found")

    new_count = (item.get("rejection_count") or 0) + 1
    await db.closet_items.update_one(
        {"id": garment_id, "user_id": user_id},
        {"$set": {"rejection_count": new_count}}
    )

    return {
        "item_id": garment_id,
        "title": item.get("title") or "Garment",
        "rejection_count": new_count,
        "offer_marketplace": new_count >= 3
    }


_NEUTRAL_COLOR_WORDS = frozenset({
    "black", "white", "grey", "gray", "navy", "beige", "cream", "ivory",
    "tan", "brown", "camel", "khaki", "denim", "charcoal", "taupe", "olive",
    "שחור", "לבן", "אפור", "כחול כהה", "בז'", "שמנת", "חום", "זית",
})


async def resolve_user_target_weather(
    user: dict[str, Any] | None,
    target_date_str: str,
) -> dict[str, Any] | None:
    """Fetch normalized target-date weather for a user's saved coordinates, or None."""
    if not isinstance(user, dict):
        return None
    loc = user.get("home_location") or user.get("location") or {}
    if not isinstance(loc, dict):
        return None
    lat = loc.get("lat") if loc.get("lat") is not None else loc.get("latitude")
    lng = (
        loc.get("lng")
        if loc.get("lng") is not None
        else (loc.get("lon") if loc.get("lon") is not None else loc.get("longitude"))
    )
    if lat is None or lng is None:
        return None
    try:
        from app.services.weather_service import get_target_weather, weather_service

        if weather_service is None:
            return None
        lang = (user.get("preferred_language") or "en").lower().split("-")[0]
        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        is_next_day = bool(target_date_str and str(target_date_str)[:10] > today_str)
        raw_weather = await weather_service.fetch(float(lat), float(lng), lang=lang)
        return get_target_weather(raw_weather, is_next_day=is_next_day)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Weather lookup failed for user %s: %s", user.get("id"), exc)
        return None


def compute_outfit_harmony_score(
    items: list[dict[str, Any]],
    *,
    weather: dict[str, Any] | None = None,
    occasion: str = "daily",
    user_profile: dict[str, Any] | None = None,
    location: str | None = None,
    calendar_events: list[dict[str, Any]] | None = None,
) -> int:
    """Deterministically score outfit coherence (0-100) using the unified RAG aesthetic evaluator."""
    if not items:
        return 55

    from app.services.outfit_aesthetics import evaluate_outfit_aesthetics

    res = evaluate_outfit_aesthetics(
        items,
        user_profile=user_profile,
        weather=weather,
        location=location,
        occasion=occasion,
        calendar_events=calendar_events,
    )
    return int(res.get("harmony_score", 55))
