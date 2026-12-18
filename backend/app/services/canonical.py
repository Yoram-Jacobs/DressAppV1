"""Canonical data normalizers for categories, currencies, and body measurements."""
from __future__ import annotations

import re
from typing import Any

from app.services.garment_taxonomy import (
    CANONICAL_CATEGORY_BY_SLOT as _CANONICAL_CATEGORY_BY_SLOT,
    canonicalize_category,
)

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
