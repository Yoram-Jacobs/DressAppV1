"""Tests for the canonical packages/i18n backend adapter."""
from __future__ import annotations

import json
from pathlib import Path

from app.services import i18n

REPO_ROOT = Path(__file__).resolve().parents[2]
CANONICAL_I18N_DIR = REPO_ROOT / "packages" / "i18n"
EXPECTED_LANGS = ["en", "he", "ar", "es", "fr", "de", "it", "pt", "nl", "ru", "zh", "ja", "hi"]


def test_locales_dir_points_to_canonical_package() -> None:
    assert i18n.LOCALES_DIR == (CANONICAL_I18N_DIR / "locales").resolve()
    assert not (REPO_ROOT / "apps" / "web" / "src" / "locales").exists()


def test_supported_languages_matches_shared_metadata() -> None:
    raw = json.loads((CANONICAL_I18N_DIR / "languages.json").read_text(encoding="utf-8"))
    assert len(raw) == 13
    assert [item["code"] for item in i18n.SUPPORTED_LANGUAGES] == [item["code"] for item in raw]
    assert [item["native_name"] for item in i18n.SUPPORTED_LANGUAGES] == [
        item["nativeName"] for item in raw
    ]
    assert [item["english_name"] for item in i18n.SUPPORTED_LANGUAGES] == [
        item["englishName"] for item in raw
    ]
    assert [item["dir"] for item in i18n.SUPPORTED_LANGUAGES] == [item["dir"] for item in raw]
    assert i18n.RTL_LANGUAGES == frozenset({"he", "ar"})
    assert i18n.is_rtl("he") is True
    assert i18n.is_rtl("ar") is True
    assert i18n.is_rtl("en") is False


def test_all_13_locales_loaded() -> None:
    avail = i18n.available_languages()
    assert set(avail) == set(EXPECTED_LANGS)
    for code in EXPECTED_LANGS:
        assert i18n.has_language(code) is True
    assert i18n.has_language("xx") is False


def test_t_translation_interpolation_and_fallbacks() -> None:
    # Basic lookup + English fallback for unknown language
    en_default = i18n.t("dailyProposal.fallback.default_desc", "en")
    assert en_default.startswith("Curated based on")
    assert i18n.t("dailyProposal.fallback.default_desc", "zz") == en_default

    # Single-brace interpolation used by daily_proposals.py
    rendered = i18n.t("dailyProposal.fallback.tag", "en", adj="Crisp", tags="linen")
    assert rendered == "Crisp linen Outfit"

    # Double-brace interpolation used by frontend keys
    interpolated = i18n.t("market.netShort", "de", amount="€19,90")
    assert "€19,90" in interpolated

    # Missing key returns raw key string
    assert i18n.t("does.not.exist.anywhere", "fr") == "does.not.exist.anywhere"


def test_t_list_and_daily_proposal_fallbacks_all_locales() -> None:
    required_strings = ["tag", "tag_desc", "occasion", "occasion_desc", "default", "default_desc"]

    for code in EXPECTED_LANGS:
        adjs = i18n.t_list("dailyProposal.fallback.adjs", code)
        assert isinstance(adjs, list) and len(adjs) > 0
        assert all(isinstance(a, str) and a.strip() for a in adjs)
        for key in required_strings:
            val = i18n.t(f"dailyProposal.fallback.{key}", code)
            assert isinstance(val, str) and val.strip()
            assert val != f"dailyProposal.fallback.{key}"

    # Unknown language falls back to English list
    assert i18n.t_list("dailyProposal.fallback.adjs", "zz") == i18n.t_list(
        "dailyProposal.fallback.adjs", "en"
    )
    # Nonexistent key returns empty list
    assert i18n.t_list("dailyProposal.fallback.missing_list", "en") == []
