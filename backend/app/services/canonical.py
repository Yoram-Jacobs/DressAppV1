"""Canonical data normalizers for categories, currencies, and body measurements."""
from __future__ import annotations

import re
from typing import Any

_CURRENCY_SYMBOLS: dict[str, str] = {
    "$": "USD",
    "US$": "USD",
    "€": "EUR",
    "£": "GBP",
    "₪": "ILS",
    "¥": "JPY",
    "₹": "INR",
    "₽": "RUB",
    "₩": "KRW",
    "₺": "TRY",
}

_KNOWN_CURRENCIES: set[str] = {
    "USD", "EUR", "GBP", "ILS", "CAD", "AUD", "JPY", "INR", "RUB", "CNY",
    "BRL", "MXN", "CHF", "AED", "SAR", "ZAR", "SGD", "HKD", "SEK", "NOK",
    "TRY", "NZD", "KRW", "TWD", "ARS", "CLP", "COP", "PEN", "UYU", "MYR",
    "THB", "IDR", "PHP", "EGP", "DKK", "PLN", "JOD", "KWD", "QAR", "BHD",
    "OMR", "LBP", "MAD", "TND", "DZD", "IQD", "CZK", "HUF", "RON", "BGN",
    "HRK", "ISK", "UAH", "NGN", "KES", "GHS", "PKR", "BDT", "LKR", "VND",
}


def canonicalize_currency(raw: Any, default: str | None = "USD") -> str | None:
    """Normalize a currency input into a clean 3-letter ISO-4217 uppercase code."""
    if raw is None:
        return default
    text = str(raw).strip()
    if not text:
        return default
    if text in _CURRENCY_SYMBOLS:
        return _CURRENCY_SYMBOLS[text]
    upper = text.upper()
    if re.fullmatch(r"[A-Z]{3}", upper):
        return upper
    tokens = re.findall(r"\b[A-Z]{3}\b", upper)
    for tok in tokens:
        if tok in _KNOWN_CURRENCIES:
            return tok
    return default

_CANONICAL_CATEGORY_BY_SLOT: dict[str, str] = {
    "top": "Top",
    "bottom": "Bottom",
    "outerwear": "Outerwear",
    "dress": "Full Body",
    "shoes": "Footwear",
    "accessory": "Accessories",
    "underwear": "Underwear",
}


def canonicalize_category(raw: Any, default: str | None = None) -> str | None:
    """Normalize any category string or Hebrew/Arabic/English alias into DressApp's canonical Title Case taxonomy."""
    if raw is None:
        return default
    text = str(raw).strip()
    if not text:
        return default

    low = text.lower().replace("-", "_").replace(" ", "_")
    if low in (
        "base_layer", "baselayer", "first_layer",
        "שכבת_בסיס", "طبقة_أساسية", "basisschicht", "capa_base", "couche_de_base",
        "आधार_परत", "strato_base", "ベースレイヤー", "basislaag", "camada_base",
        "базовый_слой", "基础层",
    ):
        return "Base Layer"
    if low in (
        "mid_layer", "midlayer", "middle_layer", "insulating_layer",
        "שכבת_ביניים", "طبقة_متوسطة", "zwischenschicht", "capa_intermedia",
        "couche_intermédiaire", "couche_intermediaire", "मध्य_परत", "strato_intermedio",
        "ミドルレイヤー", "tussenlaag", "camada_intermediária", "camada_intermediaria",
        "средний_слой", "中间层",
    ):
        return "Mid Layer"
    if low in (
        "outer_layer", "outer_layer_/_shell", "outer_layer_shell", "outer_shell", "shell", "shell_layer",
        "שכבה_חיצונית_/_מעטפת", "שכבה_חיצונית", "מעטפת",
        "طبقة_خارجية_/_واقية", "طبقة_خارجية",
        "außenschicht_/_shell", "aussenschicht_/_shell", "außenschicht",
        "capa_exterior_/_shell", "capa_exterior",
        "couche_externe_/_shell", "couche_externe",
        "बाहरी_परत_/_शेल", "बाहरी_परत",
        "strato_esterno_/_guscio", "strato_esterno",
        "アウターレイヤー／シェル", "アウターレイヤー",
        "buitenlaag_/_shell", "buitenlaag",
        "camada_externa_/_shell", "camada_externa",
        "внешний_слой_/_защитная_оболочка", "внешний_слой",
        "外层_/_防护壳", "外层",
    ):
        return "Outer Layer / Shell"
    if low in ("underwear", "bra", "bras", "bralette", "lingerie", "boxer", "boxers", "הלבשה_תחתונה", "חזייה", "חזיה"):
        return "Underwear"
    if low in ("accessories", "accessory", "bag", "bags", "hat", "hats", "headwear", "belt", "belts", "scarf", "sunglasses", "jewelry", "watch", "אקססוריז", "אביזרים", "תיק", "תיקים", "כובע", "חגורה"):
        return "Accessories"
    if low in ("full_body", "fullbody", "one_piece", "dress", "dresses", "jumpsuit", "jumpsuits", "suit", "suits", "overall", "overalls", "dungaree", "dungarees", "romper", "gown", "שמלה", "שמלות", "גוף_מלא", "אוברול"):
        return "Full Body"
    if low in ("footwear", "shoes", "shoe", "sneaker", "sneakers", "boot", "boots", "sandal", "sandals", "heel", "heels", "loafer", "loafers", "flats", "slippers", "slides", "נעליים", "נעל", "מגפיים", "סנדלים"):
        return "Footwear"

    from app.services.stylist_scheduler_brain import norm_category

    slot = norm_category(text)
    if slot == "accessory" and low not in ("accessory", "accessories"):
        # Preserve unknown custom labels only if not matched by English/Hebrew defaults;
        # wait - norm_category returns "accessory" for anything else, so return "Accessories"
        # for standard accessory tokens and Title Case otherwise when unambiguous.
        return "Accessories"
    return _CANONICAL_CATEGORY_BY_SLOT.get(slot, text.title())


_MEASUREMENT_ALIASES: dict[str, str] = {
    "height_cm": "height",
    "weight_kg": "weight",
    "chest_cm": "chest",
    "bust_cm": "chest",
    "bust": "chest",
    "waist_cm": "waist",
    "hips": "hip",
    "hips_cm": "hip",
    "hip_cm": "hip",
    "shoulders_cm": "shoulders",
    "shoulder_cm": "shoulders",
    "sleeve_cm": "sleeve",
    "arm_length_cm": "sleeve",
    "inseam_cm": "inseam",
    "outseam_cm": "outseam",
    "foot_length_cm": "foot_length",
}


def canonicalize_measurements(meas: dict[str, Any] | None) -> dict[str, Any] | None:
    """Fold legacy `*_cm` / `hips` / `bust` measurement keys into canonical field names."""
    if not isinstance(meas, dict):
        return meas
    cleaned: dict[str, Any] = {}
    for k, v in meas.items():
        if k in _MEASUREMENT_ALIASES:
            canon_k = _MEASUREMENT_ALIASES[k]
            if canon_k not in meas or meas.get(canon_k) in (None, ""):
                cleaned.setdefault(canon_k, v)
        else:
            cleaned[k] = v
    return cleaned
