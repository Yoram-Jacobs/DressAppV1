"""Pure document/session sanitization helpers for Outfits & Stylist routers (ADR-0033)."""

from __future__ import annotations

from typing import Any

PLACEHOLDER_SESSION_TITLES: frozenset[str] = frozenset({
    "Untitled chat",
    "שיחה ללא שם",
    "New conversation",
    "Style advice",
})

BAD_SESSION_TITLE_TOKENS: tuple[str, ...] = (
    '"action"',
    '"text"',
    'action":',
    'text":',
    '{"',
    '"}',
    "אצ'ו",
    "מדריך אבזרי לבוש",
)


def safe_outfit_doc(doc: dict[str, Any]) -> dict[str, Any]:
    """Strip Mongo ``_id`` to keep an outfit payload JSON-safe."""
    return {k: v for k, v in doc.items() if k != "_id"}


def safe_stylist_session(session: dict[str, Any]) -> dict[str, Any]:
    """Strip Mongo ``_id`` and sanitize placeholder or leaked-JSON session titles."""
    res = {k: v for k, v in session.items() if k != "_id"}
    title = res.get("title")
    snippet = str(res.get("snippet") or "").strip()
    from app.services.session_titles import _fallback_title, clean_title

    if not title or not isinstance(title, str) or title.strip() in PLACEHOLDER_SESSION_TITLES:
        if snippet:
            res["title"] = _fallback_title(snippet)
    elif any(bad in title.lower() for bad in BAD_SESSION_TITLE_TOKENS):
        res["title"] = clean_title(title, fallback_query=snippet or "Style advice")
    return res
