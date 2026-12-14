"""Wearable and accessory keyword taxonomy for vision crop validation & rescue."""
from __future__ import annotations

import re
from typing import Any

_GLOVE_KEYWORDS: tuple[str, ...] = (
    "glove", "gloves", "mitten", "mittens", "gauntlet", "gauntlets",
    "כפפה", "כפפות",
    "قفاز", "قفازات",
    "handschuh", "handschuhe", "fäustling",
    "guante", "guantes", "manopla",
    "gant", "gants", "moufle",
    "guanto", "guanti", "manopola",
    "luva", "luvas",
    "handschoen", "handschoenen", "wanten",
    "перчатк", "варежк", "рукавиц",
    "दस्ताने", "दस्ताना",
    "手袋", "ミトン",
    "手套", "连指手套",
)

_SCARF_KEYWORDS: tuple[str, ...] = (
    "scarf", "scarves", "shawl", "wraps",
    "צעיף", "צעיפים", "שאל",
    "وشاح", "شال",
    "schal", "halstuch",
    "bufanda", "chal",
    "écharpe", "echarpe", "foulard",
    "sciarpa", "scialle",
    "cachecol", "lenço",
    "sjaal",
    "шарф", "платок",
    "स्कार्फ", "शॉल", "दुपट्टा",
    "スカーフ", "マフラー", "ストール",
    "围巾", "披肩",
)

_LATIN_GLOVE_RE = re.compile(
    r"(?<![a-zA-Z\u00C0-\u024F])(?:"
    r"gloves?|mittens?|gauntlets?|handschuhe?|fäustling|"
    r"guant[ei]s?|guanto|manopla|manopola|gants?|moufle|luvas?|handschoen(?:en)?|wanten"
    r")(?![a-zA-Z\u00C0-\u024F])",
    re.IGNORECASE,
)

_NON_LATIN_GLOVE_KEYWORDS: tuple[str, ...] = (
    "כפפה", "כפפות",
    "قفاز", "قفازات",
    "перчатк", "варежк", "рукавиц",
    "दस्ताने", "दस्ताना",
    "手袋", "ミトン",
    "手套", "连指手套",
)

_LATIN_HEADSCARF_HIJAB_RE = re.compile(
    r"(?<![a-zA-Z\u00C0-\u024F])(?:"
    r"hijabs?|shaylas?|khimars?|niqabs?|hiyabs?|burqas?|burkas?|"
    r"headscar(?:f|ves)|head\s*wraps?|headwrap|head\s*covering|"
    r"tichels?|mitpach[ao]t|turbans?|keffiyehs?|kuffiyehs?|shemaghs?|ghutras?|"
    r"kopftuch|hoofddoek(?:en)?"
    r")(?![a-zA-Z\u00C0-\u024F])",
    re.IGNORECASE,
)

_NON_LATIN_HEADSCARF_HIJAB_KEYWORDS: tuple[str, ...] = (
    "חיג'אב", "חיגאב", "חג'אב", "חגאב", "טיכל", "מטפחת ראש", "כאפייה", "שמאג", "טורבן",
    "حجاب", "شيلة", "خمار", "طرحة", "نقاب", "كوفية", "عمامة",
    "хиджаб", "тюрбан",
    "ヒジャブ", "ターバン",
    "हिजाब",
    "头巾", "包头巾",
)


def has_headscarf_hijab_keyword(text: str | None) -> bool:
    """Return True when ``text`` clearly identifies a hijab, headscarf, or wrapped headwear."""
    if not text:
        return False
    low = str(text).lower()
    if _LATIN_HEADSCARF_HIJAB_RE.search(low):
        return True
    return any(kw in low for kw in _NON_LATIN_HEADSCARF_HIJAB_KEYWORDS)


def has_specific_hijab_keyword(text: str | None) -> bool:
    """Return True when ``text`` specifically names a hijab / shayla / sheila / khimar."""
    if not text:
        return False
    low = str(text).lower()
    if re.search(
        r"\b(hijabs?|shaylas?|sheilas?|khimars?|niqabs?|hiyabs?|al-?amiras?|jilbabs?|chadors?|burqas?|burkas?)\b",
        low,
        re.IGNORECASE,
    ):
        return True
    return any(
        kw in low
        for kw in (
            "חיג'אב", "חיגאב", "חג'אב", "חגאב", "ניקאב", "ג'ילבאב", "שילה",
            "حجاب", "شيلة", "خمار", "طرحة", "نقاب", "جلباب",
            "хиджаб", "ヒジャブ", "हिजाब",
        )
    )


def has_glove_keyword(text: str | None) -> bool:
    """Return True when ``text`` contains a genuine glove/mitten keyword (avoiding substring hits like 'gant' in 'élégant')."""
    if not text:
        return False
    low = str(text).lower()
    if _LATIN_GLOVE_RE.search(low):
        return True
    return any(kw in low for kw in _NON_LATIN_GLOVE_KEYWORDS)


_WEARABLE_NON_GLOVE_RESCUE_KEYWORDS: tuple[str, ...] = _SCARF_KEYWORDS + (
    "belt", "sunglasses", "glasses", "eyewear", "hat", "cap", "beanie", "beret",
    "bag", "handbag", "tote", "purse", "backpack", "shoe", "shoes", "sneaker",
    "sneakers", "boot", "boots", "sandal", "sandals", "jewelry", "watch",
    "necklace", "bracelet",
    "חגורה", "משקפיים", "משקפי", "כובע", "תיק", "נעל", "נעליים", "סנדל",
    "סנדלים", "מגף", "מגפיים", "סניקרס", "שעון", "שרשרת", "צמיד",
)
_WEARABLE_RESCUE_KEYWORDS: tuple[str, ...] = _GLOVE_KEYWORDS + _WEARABLE_NON_GLOVE_RESCUE_KEYWORDS

_NON_CLOTHING_OBJECT_PHRASES: tuple[str, ...] = (
    "water bottle", "plastic bottle", "disposable bottle", "water flask",
    "tumbler", "drink cup", "beverage", "thermos", "drinking glass",
    "coffee mug", "coffee cup", "tea cup", "soda can", "aluminum can",
    "smartphone", "cell phone", "mobile phone", "telephone", "iphone", "android phone",
    "laptop", "tablet", "electronics", "keychain", "car keys",
    "handheld object", "bare skin", "furniture", "umbrella stand",
)

_NON_CLOTHING_OBJECT_WORDS: tuple[str, ...] = (
    "bottle", "flask", "phone", "keys", "book", "mug", "cup",
)


def _has_non_clothing_object(combined_text: str) -> bool:
    """Return True when text clearly names a non-wearable physical object."""
    if any(p in combined_text for p in _NON_CLOTHING_OBJECT_PHRASES):
        return True
    return any(re.search(rf"\b{re.escape(w)}\b", combined_text) for w in _NON_CLOTHING_OBJECT_WORDS)


def _rescue_misflagged_wearable(
    analysis: dict[str, Any] | None,
    *,
    language: str | None = None,
) -> bool:
    """Rescue genuine wearable items/accessories (especially gloves/scarves) that
    an LLM mistakenly flagged ``is_clothing: false`` or ``non-clothing`` because
    accessories are colloquially contrasted with core garments.

    Mutates ``analysis`` in place and returns True if rescued.
    """
    if not isinstance(analysis, dict):
        return False

    title = str(analysis.get("title") or "").strip()
    name = str(analysis.get("name") or "").strip()
    sub_category = str(analysis.get("sub_category") or "").strip()
    item_type = str(analysis.get("item_type") or "").strip()
    caption = str(analysis.get("caption") or "").strip()
    tags = analysis.get("tags") if isinstance(analysis.get("tags"), list) else []
    tags_text = " ".join(str(t) for t in tags if t)

    rescue_blob = f"{title} {name} {caption} {tags_text}".lower()
    full_blob = f"{rescue_blob} {sub_category.lower()} {item_type.lower()}"
    if _has_non_clothing_object(full_blob):
        return False

    if not (has_glove_keyword(rescue_blob) or any(kw in rescue_blob for kw in _WEARABLE_NON_GLOVE_RESCUE_KEYWORDS)):
        return False

    is_flagged = (
        analysis.get("is_clothing") is False
        or sub_category.lower().startswith(("non-clothing", "non_clothing"))
        or item_type.lower().startswith(("non-clothing", "non_clothing"))
        or title.lower() in ("unidentifiable", "לא מזוהה", "non-clothing", "non clothing", "non-clothing item")
    )
    if not is_flagged:
        return False

    analysis["is_clothing"] = True
    is_he = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in full_blob)
    is_glove = has_glove_keyword(full_blob)
    is_headscarf = has_headscarf_hijab_keyword(full_blob)
    is_scarf = (not is_headscarf) and any(kw in full_blob for kw in _SCARF_KEYWORDS)

    if is_glove:
        analysis["category"] = "Accessories"
        analysis["sub_category"] = "כפפות" if is_he else "Gloves"
        if not item_type or item_type.lower().startswith(("non-clothing", "non_clothing")) or item_type.lower() in ("headwear", "bags", "belts", "unknown"):
            analysis["item_type"] = "כפפות" if is_he else "Gloves"
    elif is_headscarf:
        analysis["category"] = "Accessories"
        analysis["sub_category"] = "כובעים" if is_he else "Headwear"
        if not item_type or item_type.lower().startswith(("non-clothing", "non_clothing")) or "scarf" in item_type.lower():
            if has_specific_hijab_keyword(full_blob):
                analysis["item_type"] = "חיג'אב" if is_he else "Hijab"
            else:
                analysis["item_type"] = "כיסוי ראש" if is_he else "Headscarf"
    elif is_scarf:
        analysis["category"] = "Accessories"
        analysis["sub_category"] = "צעיפים" if is_he else "Scarves & Wraps"
        if not item_type or item_type.lower().startswith(("non-clothing", "non_clothing")):
            analysis["item_type"] = "צעיף" if is_he else "Scarf"
    else:
        if sub_category.lower().startswith(("non-clothing", "non_clothing")):
            analysis["sub_category"] = ""
        if item_type.lower().startswith(("non-clothing", "non_clothing")):
            analysis["item_type"] = ""
        if not analysis.get("category"):
            analysis["category"] = "Accessories"

    bad_titles = ("unidentifiable", "לא מזוהה", "non-clothing", "non clothing", "non-clothing item")
    if (not title or title.lower() in bad_titles) and name and name.lower() not in bad_titles:
        analysis["title"] = name
    elif not name and title and title.lower() not in bad_titles:
        analysis["name"] = title
    elif not title or title.lower() in bad_titles:
        analysis["title"] = ("כפפות" if is_he else "Gloves") if is_glove else "Accessory"

    if any(p in caption.lower() for p in ("לא לביש", "אינו בגד", "non-wearable", "not wearable", "non-clothing")):
        analysis["caption"] = analysis["title"]

    return True
