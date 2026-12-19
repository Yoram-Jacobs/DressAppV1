"""Unit tests for OutfitRouterHelpers (ADR-0033)."""

from __future__ import annotations

from app.services.outfit_router_helpers import (
    safe_outfit_doc,
    safe_stylist_session,
)


def test_safe_outfit_doc_strips_mongo_id():
    out = safe_outfit_doc({"_id": "oid", "id": "o1", "title": "Casual Look"})
    assert "_id" not in out
    assert out == {"id": "o1", "title": "Casual Look"}


def test_safe_stylist_session_sanitizes_placeholders_and_json_leaks():
    s1 = safe_stylist_session({"_id": "oid", "title": "Untitled chat", "snippet": "Navy blazer dinner"})
    assert "_id" not in s1
    assert s1["title"] != "Untitled chat" and len(s1["title"]) > 0

    s2 = safe_stylist_session({"_id": "oid", "title": '{"action":"reply","text":"hi"}', "snippet": "Summer wedding"})
    assert "{" not in s2["title"]
    assert "action" not in s2["title"].lower()

    s3 = safe_stylist_session({"_id": "oid", "title": "Paris Trip", "snippet": "ignored"})
    assert s3["title"] == "Paris Trip"
