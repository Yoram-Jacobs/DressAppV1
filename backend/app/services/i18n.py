"""Backend i18n service — single source of truth across web, mobile, and backend.

This module reads the canonical locale JSON files and language metadata from
``packages/i18n/`` (``/app/packages/i18n/`` inside Docker) at process start, so
there is no duplicated dictionary on the server. Anything the user sees in their
chosen language on web or mobile can be rendered the same way on the server
(system emails, stylist prompts, daily proposals, push notifications, …).

Public API
----------
- ``SUPPORTED_LANGUAGES``  – list[dict] loaded from ``packages/i18n/languages.json``.
- ``LANG_NAMES``           – dict[str, str] mapping ISO code -> English name.
- ``RTL_LANGUAGES``        – set[str] of right-to-left language codes.
- ``available_languages()``– list[str] of loaded locale codes.
- ``is_rtl(code)``         – bool
- ``has_language(code)``   – bool, case-insensitive
- ``t(key, lang='en', **vars)`` – translate a dotted key with interpolation
                                  and English fallback.
- ``t_list(key, lang='en')``    – resolve a dotted key to a list[str] with
                                  English fallback.
- ``language_directive(code)``  – build the LLM "OUTPUT LANGUAGE = X" block
                                  that the stylist services prepend to
                                  system prompts.

The module is safe to import multiple times — locale files are loaded once
at first import. Hot-reload during development picks up locale edits on
the next backend restart (supervisor restart).
"""
from __future__ import annotations

import json
import logging
import os
import re
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Locale source — packages/i18n is the canonical store across all platforms.
# ---------------------------------------------------------------------------

_DOCKER_LOCALES_DIR = Path("/app/packages/i18n/locales")
_REPO_I18N_DIR = Path(__file__).resolve().parents[3] / "packages" / "i18n"


def _resolve_locales_dir() -> Path:
    explicit = os.environ.get("DRESSAPP_LOCALES_DIR")
    if explicit:
        return Path(explicit).resolve()
    if _DOCKER_LOCALES_DIR.is_dir():
        return _DOCKER_LOCALES_DIR.resolve()
    repo_dir = _REPO_I18N_DIR / "locales"
    if repo_dir.is_dir():
        return repo_dir.resolve()
    return _DOCKER_LOCALES_DIR


# Allow override via env var, falling back cleanly from Docker path to monorepo path.
LOCALES_DIR = _resolve_locales_dir()


def _load_supported_languages() -> list[dict[str, str]]:
    """Load canonical language metadata from packages/i18n/languages.json."""
    candidates = [
        LOCALES_DIR.parent / "languages.json",
        Path("/app/packages/i18n/languages.json"),
        _REPO_I18N_DIR / "languages.json",
    ]
    for path in candidates:
        if not path.is_file():
            continue
        try:
            raw = json.loads(path.read_text(encoding="utf-8-sig"))
            if isinstance(raw, list) and raw:
                return [
                    {
                        "code": item["code"],
                        "native_name": item["nativeName"],
                        "english_name": item["englishName"],
                        "dir": item["dir"],
                    }
                    for item in raw
                ]
        except (OSError, json.JSONDecodeError, KeyError, TypeError) as exc:
            log.error("i18n: failed to load language metadata from %s: %s", path, exc)
    log.error("i18n: languages.json not found (searched %s)", [str(p) for p in candidates])
    return []


SUPPORTED_LANGUAGES: list[dict[str, str]] = _load_supported_languages()

LANG_NAMES: dict[str, str] = {
    item["code"]: item["english_name"] for item in SUPPORTED_LANGUAGES
}

RTL_LANGUAGES: frozenset[str] = frozenset(
    item["code"] for item in SUPPORTED_LANGUAGES if item["dir"] == "rtl"
)

# ---------------------------------------------------------------------------
# Loader
# ---------------------------------------------------------------------------

def _load_locale(code: str) -> dict[str, Any]:
    path = LOCALES_DIR / f"{code}.json"
    if not path.is_file():
        log.warning("i18n: locale file missing for %r (looked at %s)", code, path)
        return {}
    try:
        # utf-8-sig tolerates a stray BOM, matching the apply script behaviour.
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, json.JSONDecodeError) as exc:
        log.error("i18n: failed to load %s: %s", path, exc)
        return {}


_TRANSLATIONS: dict[str, dict[str, Any]] = {
    item["code"]: _load_locale(item["code"]) for item in SUPPORTED_LANGUAGES
}


def _walk_leaves(tree: Any):
    if isinstance(tree, dict):
        for v in tree.values():
            yield from _walk_leaves(v)
    elif isinstance(tree, list):
        for v in tree:
            yield from _walk_leaves(v)
    else:
        yield tree


_LEAF_COUNTS = {code: sum(1 for _ in _walk_leaves(tree)) for code, tree in _TRANSLATIONS.items()}

log.info(
    "i18n: loaded %d locales from %s — %s",
    sum(1 for v in _TRANSLATIONS.values() if v),
    LOCALES_DIR,
    ", ".join(f"{c}={_LEAF_COUNTS[c]}" for c in _TRANSLATIONS),
)


# ---------------------------------------------------------------------------
# Lookups
# ---------------------------------------------------------------------------

def available_languages() -> list[str]:
    """Locale codes that loaded successfully (non-empty dict)."""
    return [code for code, tree in _TRANSLATIONS.items() if tree]


def has_language(code: str | None) -> bool:
    if not code:
        return False
    return code.lower() in _TRANSLATIONS


def is_rtl(code: str | None) -> bool:
    return bool(code) and code.lower() in RTL_LANGUAGES


def _resolve(tree: dict[str, Any], dotted_key: str) -> Any:
    """Walk a dotted/bracketed path through a nested dict."""
    cur: Any = tree
    for part in dotted_key.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


# Matches {{var}}, {var}, %(var)s — the same shapes the frontend handles.
_PLACEHOLDER_RE = re.compile(r"\{\{(\w+)\}\}|\{(\w+)\}|%\((\w+)\)s")


def _interpolate(template: str, variables: dict[str, Any]) -> str:
    if not variables or not isinstance(template, str):
        return template

    def _sub(m: re.Match[str]) -> str:
        name = m.group(1) or m.group(2) or m.group(3)
        if name in variables:
            return str(variables[name])
        return m.group(0)  # leave untouched if not provided

    return _PLACEHOLDER_RE.sub(_sub, template)


def t(key: str, lang: str | None = "en", /, **variables: Any) -> str:
    """Translate a dotted i18n key into the requested language.

    Resolution order:
        1. Exact ``lang`` (or its lower-cased form).
        2. English (``en``) — falls back automatically when the key is
           missing or empty in ``lang``.
        3. The raw ``key`` itself, so the caller always gets a string back.

    Placeholders ``{{var}}``, ``{var}``, ``%(var)s`` are interpolated with
    ``variables`` if provided.

    >>> t("nav.experts", "fr")
    'Experts'
    >>> t("market.netShort", "de", amount="€19,90")
    'netto €19,90'
    """
    code = (lang or "en").lower()
    tree = _TRANSLATIONS.get(code) or _TRANSLATIONS.get("en") or {}
    value = _resolve(tree, key)

    if not isinstance(value, str) or not value.strip():
        # Fall back to English if missing/empty in the requested locale.
        en_tree = _TRANSLATIONS.get("en") or {}
        value = _resolve(en_tree, key)

    if not isinstance(value, str):
        return key  # last-resort: give the caller something printable

    return _interpolate(value, variables)


def t_list(key: str, lang: str | None = "en", /) -> list[str]:
    """Resolve a dotted i18n key to a list of non-empty strings.

    Falls back to English when the key is missing, not a list, or empty in
    the requested language. Returns ``[]`` if missing from both.
    """
    code = (lang or "en").lower()
    for candidate in (code, "en"):
        tree = _TRANSLATIONS.get(candidate) or {}
        value = _resolve(tree, key)
        if isinstance(value, list):
            items = [str(x) for x in value if isinstance(x, str) and x.strip()]
            if items:
                return items
        if candidate == "en":
            break
    return []


# ---------------------------------------------------------------------------
# LLM-facing helpers (used by the stylist services)
# ---------------------------------------------------------------------------

def language_directive(code: str | None) -> str:
    """Return the ``LANGUAGE DIRECTIVE`` block appended to LLM system prompts.

    For ``en`` (the default UI language) it returns an empty string so we
    don't waste tokens telling the model to write in English.
    """
    code = (code or "en").lower()
    if code == "en":
        return ""
    name = LANG_NAMES.get(code, "English")
    return (
        f"\n\nLANGUAGE DIRECTIVE: Output all user-facing strings (`reasoning_summary`, "
        f"`name`, `description`, `why`, `do_dont`, `shopping_suggestions`, `spoken_reply`) "
        f"in natural {name} ({code}). Keep JSON keys and `role` enums in English."
    )
