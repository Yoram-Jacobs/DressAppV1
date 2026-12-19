"""Smoke tests for pure vision lexicons extraction (ADR-0026)."""

from __future__ import annotations

from app.services.vision import lexicons, validation


def test_lexicons_are_non_empty_and_reexported_by_validation():
    names = (
        "_GENDER_ALIASES",
        "_CAPTION_TEMPLATES",
        "_CANONICAL_MATERIAL_MAP",
        "_PATTERN_ALIASES",
        "_DRESS_CODE_ALIASES",
        "_LOCALIZED_BAG_ATTRS",
    )
    for name in names:
        lex_obj = getattr(lexicons, name)
        val_obj = getattr(validation, name)
        assert lex_obj is val_obj, f"{name} should be re-exported by reference"
        assert isinstance(lex_obj, dict) and len(lex_obj) > 0
