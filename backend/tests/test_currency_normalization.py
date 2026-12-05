"""Regression tests for currency normalization across models, routes, and browse payloads."""

from app.api.v1.closet.common import CreateItemIn, UpdateItemIn
from app.api.v1.listings import CreateListingIn, _sanitize_listing_browse_doc
from app.models.schemas import FinancialMetadata
from app.services.canonical import canonicalize_currency


def test_canonicalize_currency_handles_corrupted_strings():
    assert canonicalize_currency(" دينار USD") == "USD"
    assert canonicalize_currency("usd") == "USD"
    assert canonicalize_currency("€") == "EUR"
    assert canonicalize_currency("₪") == "ILS"
    assert canonicalize_currency("  ") == "USD"
    assert canonicalize_currency("INVALID_TEXT") == "USD"


def test_pydantic_models_normalize_currency():
    item_in = CreateItemIn(title="Jacket", category="Outerwear", currency=" دينار USD", purchase_currency="€")
    assert item_in.currency == "USD"
    assert item_in.purchase_currency == "EUR"

    patch = UpdateItemIn(currency=" دينار ILS")
    assert patch.currency == "ILS"

    listing_in = CreateListingIn(title="Jacket", category="Outerwear", list_price_cents=20000, currency=" دينار USD")
    assert listing_in.currency == "USD"

    fm = FinancialMetadata(list_price_cents=20000, currency=" دينار USD", estimated_seller_net_cents=17905)
    assert fm.currency == "USD"


def test_sanitize_listing_browse_doc_repairs_legacy_currency():
    doc = {
        "id": "df42ea17-6deb-4aa3-a66c-7314c342e286",
        "title": "سترة مبطنة رمادية داكنة بدون أكمام",
        "currency": " دينار USD",
        "financial_metadata": {
            "list_price_cents": 20000,
            "currency": " دينار USD",
            "estimated_seller_net_cents": 17905,
        },
        "images": ["/static/uploads/items/2026/11/27/b61ad80cd38e4c54945fafcb7f5f1c2e.png"],
    }
    sanitized = _sanitize_listing_browse_doc(doc)
    assert sanitized["currency"] == "USD"
    assert sanitized["financial_metadata"]["currency"] == "USD"
