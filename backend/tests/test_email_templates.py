"""Pure unit tests for app.services.email_templates (ADR-0040)."""
from __future__ import annotations

from app.services.email_templates import (
    _btn,
    _contact_block,
    _wrap,
    render_subscription_expiry_html,
)


def test_wrap_handles_ltr_and_rtl_locales():
    en = _wrap("<p>Hi</p>", preheader="Hello", lang="en-US")
    assert 'lang="en" dir="ltr"' in en
    assert "text-align:left;" in en

    he = _wrap("<p>שלום</p>", lang="he")
    assert 'lang="he" dir="rtl"' in he
    assert "text-align:right;" in he

    ar = _wrap("<p>مرحبا</p>", lang="ar-SA")
    assert 'lang="ar" dir="rtl"' in ar


def test_btn_renders_table_based_cta():
    html_out = _btn("Open & Go", "https://dressapp.co/closet", color="#123456")
    assert 'bgcolor="#123456"' in html_out
    assert 'href="https://dressapp.co/closet"' in html_out
    assert ">Open &amp; Go</a>" in html_out

    unsafe_btn = _btn('<script>x</script>', "javascript:alert(1)", color='red" onclick="x')
    assert "&lt;script&gt;x&lt;/script&gt;" in unsafe_btn
    assert 'href="#"' in unsafe_btn
    assert 'onclick="' not in unsafe_btn
    assert "&quot;" in unsafe_btn

    wrapped = _wrap("<p>Hi</p>", preheader='Hello "<script>alert(1)</script>"')
    assert "<script>" not in wrapped
    assert "&lt;script&gt;" in wrapped


def test_contact_block_escapes_html_and_degrades_gracefully():
    out = _contact_block(
        "Seller <tag>",
        {
            "display_name": 'Alice "A" <script>',
            "email": "alice@example.com",
            "phone": "555-0100",
            "address": {"city": "Tel Aviv", "country": "IL"},
        },
    )
    assert "&lt;script&gt;" in out
    assert "&lt;tag&gt;" in out
    assert "mailto:alice@example.com" in out
    assert "Tel Aviv" in out

    empty = _contact_block("Buyer", {})
    assert "No contact details on file" in empty


def test_render_subscription_expiry_html_escapes_and_includes_warning():
    out = render_subscription_expiry_html(
        heading="Trial <ending>",
        body_text="Renew soon.",
        warning_text="Expires in 2 days",
        cta_label="Renew",
        cta_href="https://dressapp.co/billing",
        lang="he",
    )
    assert 'dir="rtl"' in out
    assert "Trial &lt;ending&gt;" in out
    assert "Expires in 2 days" in out
    assert "https://dressapp.co/billing" in out
