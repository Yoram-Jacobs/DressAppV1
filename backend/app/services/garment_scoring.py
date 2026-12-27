"""Pure, I/O-free garment taxonomy, style scoring, rotation math, and item hydration."""
from __future__ import annotations

from datetime import datetime, timezone
import re
from typing import Any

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

from app.services.garment_taxonomy import canonical_dress_code_slug, norm_category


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
    "tailored_jacket": (
        "tailored jacket", "tailored jackets", "suit jacket", "suit jackets",
        "blazer", "blazers", "sport coat", "sportcoat",
        "single-breasted", "single breasted", "double-breasted", "double breasted",
        "ג'קט מחויט", "ג'קטים מחויטים", "ג׳קט מחויט", "ג׳קטים מחויטים",
        "ז'קט מחויט", "ז'קטים מחויטים", "ז׳קט מחויט", "ז׳קטים מחויטים",
        "בלייזר", "בלייזרים", "מעיל חליפה",
    ),
    "workwear": (
        "work clothes", "workwear", "work wear", "work pants", "work shirt",
        "work boots", "safety shoes", "high-vis", "hi-vis", "reflective",
        "בגדי עבודה", "לבוש עבודה", "בגד עבודה", "מכנסי עבודה",
        "חולצת עבודה", "נעלי עבודה", "נעלי בטיחות",
    ),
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
        elif c == "tailored_jacket":
            casual_outer_tokens = (
                "hoodie", "sweatshirt", "windbreaker", "bomber", "denim jacket",
                "raincoat", "rain jacket", "parka", "anorak", "puffer", "fleece",
                "קפוצ'ון", "סווטשירט", "מעיל רוח", "מעיל גשם", "ג'ינס", "בומבר",
            )
            if any(tok in text for tok in casual_outer_tokens) and not any(
                b in text for b in ("blazer", "suit jacket", "sport coat", "sportcoat", "בלייזר", "חליפה")
            ):
                matched = False
            elif not matched and cat == "outerwear":
                dc = canonical_dress_code_slug(item)
                if dc in ("business", "formal", "business_formal") and any(
                    tok in text for tok in ("blazer", "suit", "tailored", "jacket", "בלייזר", "חליפה", "מחויט")
                ):
                    matched = True
        elif c == "workwear":
            if not matched:
                dc = canonical_dress_code_slug(item)
                tag_tokens: set[str] = {dc} if dc else set()
                for tk in ("tags", "custom_tags", "cultural_tags"):
                    vals = item.get(tk) or []
                    if isinstance(vals, list):
                        for v in vals:
                            if v:
                                tag_tokens.add(str(v).strip().lower())
                if tag_tokens & {"work", "workwear", "עבודה", "בגדי עבודה", "בטיחות"}:
                    matched = True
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
    # If clause mentions tailored jacket, discard generic "blazer" so casual outerwear is not excluded
    if "tailored_jacket" in found:
        found.discard("blazer")
    return found


_NEG_PREFIX_RE = re.compile(
    r"(?:^|[\s,.;:!?\-])(?:never|don't|do not|avoid|without|no|not|לעולם לא|אף פעם לא|ולא|לא|בלי|ללא|אל)(?=$|[\s,.;:!?\-])",
    re.IGNORECASE,
)
_NEG_CONJ_SPLIT_RE = re.compile(
    r"(?=(?:^|\s)(?:ולא|או לא|and\s+no|or\s+no|nor|without|בלי|ללא)(?=$|\s))",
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
    return canonical_dress_code_slug(item)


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


def _split_negated_subclauses(text: str) -> list[str]:
    """Split user text into clauses and further split negated conjunctions preserving prefixes."""
    subclauses: list[str] = []
    for raw_clause in re.split(r"[.;!,\n]+", text):
        cl = raw_clause.strip()
        if not cl:
            continue
        parts = [p.strip() for p in _NEG_CONJ_SPLIT_RE.split(cl) if p and p.strip()]
        subclauses.extend(parts or [cl])
    return subclauses


def extract_excluded_concepts(text: str | None) -> set[str]:
    """Extract single-item concepts explicitly excluded by the user (e.g. 'no tailored jackets')."""
    if not text or not text.strip():
        return set()
    excluded: set[str] = set()
    for cl in _split_negated_subclauses(text):
        if not _NEG_PREFIX_RE.search(cl):
            continue
        if _PAIR_CONN_RE.search(cl):
            # Handled at outfit combination level (violates_description_pairing)
            continue
        excluded.update(_extract_clause_concepts(cl))
    return excluded


def filter_items_by_user_exclusions(
    items: list[dict[str, Any]],
    user_text: str | None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Filter out garments matching any explicit single-item exclusion in user_text."""
    if not items or not user_text or not user_text.strip():
        return list(items or []), []
    excluded_concepts = extract_excluded_concepts(user_text)
    if not excluded_concepts:
        return list(items), []
    kept: list[dict[str, Any]] = []
    removed: list[dict[str, Any]] = []
    for it in items:
        if any(_item_matches_concepts(it, {c}) for c in excluded_concepts):
            removed.append(it)
        else:
            kept.append(it)
    return kept, removed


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
        any(tok in ("casual", "daily", "casual/daily dress", "everyday", "hangout", "daily hangout", "casual hangout", "יומיומי", "קז'ואל", "יומיום") for tok in tokens_list)
        or prompt_lower in ("casual", "daily", "casual/daily dress", "everyday", "hangout", "daily hangout", "casual hangout", "יומיומי", "קז'ואל", "יומיום")
        or "hangout" in prompt_lower
    )
    allows_smart_or_formal = any(
        w in prompt_lower
        for w in ("smart casual", "smart-casual", "smart_casual", "business", "formal", "office", "משרד", "אלגנטי", "wedding", "חתונה", "party", "מסיבה")
    )
    _gala_gown_keywords = (
        "ball gown", "ballgown", "ball dress", "ball dresses",
        "evening gown", "evening dress", "wedding dress", "bridal",
        "prom gown", "prom dress", "tuxedo",
        "שמלת נשף", "שמלת ערב", "שמלת כלה",
    )
    all_text_norm = all_text.replace("\u00a0", " ")
    if has_casual_request and not allows_smart_or_formal:
        dc_norm = dress_code.replace("-", "_").replace(" ", "_")
        if (
            dc_norm in ("business", "formal", "black_tie", "cocktail", "smart_casual")
            or "tailored shirts" in sub_cat
            or any(k in all_text_norm for k in _gala_gown_keywords)
        ):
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
    if not is_formal_or_smart and not allows_smart_or_formal:
        dc_norm_def = dress_code.replace("-", "_").replace(" ", "_")
        if any(k in all_text_norm for k in _gala_gown_keywords) or dc_norm_def in ("formal", "black_tie"):
            return -100
    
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

def resolve_best_item_image(item: dict[str, Any] | None) -> str | None:
    """Resolve the highest-priority background-free or preview image URL for a garment."""
    if not isinstance(item, dict):
        return None
    return (
        item.get("clean_image_url")
        or item.get("reconstructed_image_url")
        or item.get("cutout_url")
        or item.get("thumbnail_url")
        or item.get("thumbnail_data_url")
        or item.get("image_url")
    )

COLOR_SYNONYMS: dict[str, set[str]] = {
    "black": {"black", "שחור", "أسود", "काला", "черный", "黒", "preto", "noir", "schwarz", "nero"},
    "white": {"white", "לבן", "أبيض", "सफेद", "белый", "白", "branco", "blanc", "weiß", "weiss", "bianco", "ivory", "cream", "שמנת"},
    "red": {"red", "אדום", "أحمر", "लाल", "красный", "红", "赤", "vermelho", "rouge", "rot", "rosso", "crimson", "scarlet", "burgundy", "בורדו"},
    "gold": {"gold", "זהב", "ذهب", "सुनहरा", "золотой", "金", "dourado", "or", "oro"},
    "yellow": {"yellow", "צהוב", "أصفر", "पीला", "желтый", "黄", "amarelo", "jaune", "gelb", "giallo"},
    "pink": {"pink", "ורוד", "ورדי", "गुलाबी", "розовый", "粉", "rosa", "rose", "fuchsia", "פוקסיה"},
    "orange": {"orange", "כתום", "ברتقالي", "नारंगी", "оранжевый", "橙", "laranja", "arancione"},
    "green": {"green", "ירוק", "أخضر", "हरा", "зеленый", "绿", "緑", "verde", "vert", "grün"},
}


def _item_has_color(it: dict[str, Any], target_color_family: str) -> bool:
    """Check if garment has a color belonging to target family."""
    syns = COLOR_SYNONYMS.get(target_color_family, {target_color_family})
    raw_colors = it.get("colors") or it.get("color") or it.get("colour") or []
    if isinstance(raw_colors, str):
        raw_colors = [raw_colors]
    for c in raw_colors:
        c_name = c.get("name") if isinstance(c, dict) else c
        c_str = str(c_name or "").lower().strip()
        if c_str in syns or any(s in c_str for s in syns):
            return True
    title_desc = f"{it.get('title') or ''} {it.get('name') or ''} {it.get('description') or ''}".lower()
    for s in syns:
        if re.search(rf"\b{re.escape(s)}\b", title_desc):
            return True
    return False


def is_predominantly_white_garment(item: dict[str, Any]) -> bool:
    """Return True only if garment is predominantly/solidly white, cream, or off-white.

    Strictly rejects items whose primary color is dark or vibrant (e.g. blue striped shirts,
    navy polo shirts, grey tops, red shirts, black shirts) even if they contain secondary white trim.
    """
    primary_col = str(item.get("color") or item.get("colour") or "").lower().strip()
    title = str(item.get("title") or item.get("name") or "").lower()

    # If primary color is explicitly non-white / colored, it is NOT white
    non_white_colors = (
        "blue", "navy", "black", "red", "green", "brown", "dark", "charcoal", "burgundy", "yellow", "orange", "rust",
        "כחול", "שחור", "אדום", "ירוק", "חום", "כהה", "בורדו", "צהוב", "כתום", "חלודה",
    )
    if any(c in primary_col for c in non_white_colors):
        return False

    # If title explicitly highlights a non-white color
    if any(re.search(rf"\b{re.escape(c)}\b", title) for c in (
        "blue", "navy", "black", "red", "green", "brown", "dark", "grey", "gray",
        "כחול", "כחולה", "שחור", "שחורה", "אדום", "אדומה", "ירוק", "ירוקה", "חום", "חומה", "אפור", "אפורה",
    )):
        return False

    # Check color breakdown percentages if present
    cols = item.get("colors") or []
    if isinstance(cols, list) and len(cols) > 0 and isinstance(cols[0], dict):
        white_pct = 0
        max_other_pct = 0
        for c in cols:
            cname = str(c.get("name") or "").lower()
            cpct = c.get("pct") or 0
            if any(w in cname for w in ("white", "off-white", "cream", "ivory", "לבן", "שמנת", "קרם")):
                white_pct += cpct
            else:
                max_other_pct = max(max_other_pct, cpct)
        if white_pct > 0 and white_pct >= 60 and white_pct >= max_other_pct:
            return True
        if white_pct < max_other_pct or white_pct < 50:
            return False

    # Fallback to _item_has_color
    return _item_has_color(item, "white")


RE_SHORTS_TERMS = re.compile(
    r"\b("
    # English (including capris / 3/4-length / pedal pushers / cropped cargo pants)
    r"shorts\b|short\s+pants|shorts?(?![\s\-_]*(?:sleeves?|sleeved|arm|curt[ao]s?))|bermuda|bermudas|swim\s+trunks|trunks|boardshorts|cut-?offs?|hot\s+pants|"
    r"capris?|pedal\s+pushers?|3/4[\s\-]*(?:length|pants?|trousers?)|cropped\s+(?:cargo\s+)?(?:pants?|trousers?)|"
    # Spanish
    r"pantalones?\s+cortos?|pantal[oó]n\s+corto|pantalones?\s+capri|piratas?|bermudas?|ba[ñn]ador|"
    # French
    r"shorts?|pantacourts?|corsaires?|bermudas?|culottes?\s+courtes?|cale[cç]on\s+de\s+bain|"
    # German
    r"kurze\s+hosen?|caprihosen?|3/4[\s\-]*hosen?|shorts?|bermudas?|badehosen?|"
    # Italian
    r"pantaloncini|pantaloni\s+corti|pinocchietti|pinocchietto|pantaloni\s+capri|shorts|bermuda|costume\s+da\s+bagno|"
    # Portuguese
    r"cal[cç][oõ]es|cal[cç][aã]o|cal[cç]as?\s+capri|cors[aá]rios?|bermudas?|shorts|"
    # Dutch
    r"korte\s+broek|capribroek(?:en)?|driekwartsbroek(?:en)?|shorts|bermudas?|zwembroek|"
    # Russian
    r"шорты|короткие\s+штаны|бермуды|плавки|капри|бриджи|"
    # Chinese
    r"短裤|五分裤|七分裤|热裤|沙滩裤|"
    # Japanese
    r"ショートパンツ|短パン|ハーフパンツ|カプリパンツ|カプリ|七分丈パンツ|水着|"
    # Hindi
    r"शॉर्ट्स|निक्कर|हाफ\s+पैंट|कैपरी"
    r")\b|"
    # Hebrew
    r"(?:מכנסיים\s+קצרים|מכנס\s+קצר|שורטס|ברמודה|מכנסי\s+קצרים|בגד\s+ים|בגדי\s+ים|קפרי|מכנסי\s+קפרי|מכנסי\s+שלושת\s+רבעי|שלושת\s+רבעי)|"
    # Arabic
    r"(?:شورت|سروال\s+قصير|بنطال\s+قصير|سراويل\s+قصيرة|برمודה|برمودا|مايوه|ملابس\s+سباحة|كابري|بنطلون\s+كابري|برمودا)",
    re.IGNORECASE | re.UNICODE,
)

def is_shorts_garment(it: dict[str, Any], all_text: str = "", role: str | None = None) -> bool:
    """Return True if garment is shorts, capris/3/4-length pants, short pants, trunks, or beach swimwear."""
    cat = norm_category(it.get("category"))
    sub_cat = str(it.get("sub_category") or "").lower().strip()
    item_type = str(it.get("item_type") or "").lower().strip()
    cut = str(it.get("cut") or "").lower().strip()
    if sub_cat in {
        "shorts", "short_pants", "bermuda", "swimwear", "beachwear", "trunks", "swim_trunks",
        "boardshorts", "bikini", "hot_pants", "capri", "capris", "cargo capris", "cropped pants", "3/4 pants",
    } or item_type in {
        "shorts", "bermuda", "capri", "capris", "cargo capris", "3/4 pants", "pedal pushers",
    }:
        return True
    if role in ("top", "outerwear", "shoes") or cat in ("top", "outerwear", "shoes"):
        return False
    if cut in {"short", "mini", "capri", "3/4"} and (role == "bottom" or cat == "bottom"):
        return True
    if not all_text:
        all_text = " ".join([
            str(it.get("title") or ""),
            str(it.get("name") or ""),
            str(it.get("description") or ""),
            str(it.get("category") or ""),
            str(it.get("sub_category") or ""),
            str(it.get("item_type") or ""),
            " ".join(str(t) for t in (it.get("tags") or [])),
        ]).lower()
    return bool(RE_SHORTS_TERMS.search(all_text))
