"""Smoke tests for stylist_qa_lexicons extraction (ADR-0034)."""

from __future__ import annotations

from app.services import stylist_qa_engine, stylist_qa_lexicons


def test_qa_lexicons_reexported_by_reference():
    names = (
        "LOCALIZED_ESSENCE_VIBE_TITLES",
        "SHOPPING_GARMENT_FAMILIES",
        "TRADITIONAL_ETHNIC_KEYWORDS",
        "_EXPLICIT_OUTFIT_REQUEST_PATTERNS",
        "_PHANTOM_GARMENT_SYNONYMS",
        "_SHORT_FOLLOWUP_PATTERNS",
        "_TEXT_ONLY_QUERY_PATTERNS",
    )
    for name in names:
        lex_obj = getattr(stylist_qa_lexicons, name)
        eng_obj = getattr(stylist_qa_engine, name)
        assert lex_obj is eng_obj, f"{name} should be re-exported by reference"
        assert len(lex_obj) > 0
