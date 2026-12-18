"""Wearable and accessory keyword taxonomy for vision crop validation & rescue.

Backwards-compatible facade re-exporting all wearable rescue helpers and keyword
constants from the canonical leaf module :mod:`app.services.garment_taxonomy`.
"""
from __future__ import annotations

from app.services.garment_taxonomy import (  # noqa: F401
    _GLOVE_KEYWORDS,
    _LATIN_GLOVE_RE,
    _LATIN_HEADSCARF_HIJAB_RE,
    _NON_CLOTHING_OBJECT_PHRASES,
    _NON_CLOTHING_OBJECT_WORDS,
    _NON_LATIN_GLOVE_KEYWORDS,
    _NON_LATIN_HEADSCARF_HIJAB_KEYWORDS,
    _SCARF_KEYWORDS,
    _WEARABLE_NON_GLOVE_RESCUE_KEYWORDS,
    _WEARABLE_RESCUE_KEYWORDS,
    _has_non_clothing_object,
    _rescue_misflagged_wearable,
    has_glove_keyword,
    has_headscarf_hijab_keyword,
    has_specific_hijab_keyword,
)
