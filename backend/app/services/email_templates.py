"""Pure, zero-I/O HTML email layout and template builders (ADR-0040).

Extracted from `app.services.email_service` so RTL/LTR layout, escaping, and
template rendering can be tested directly without importing Resend, httpx, or Pillow.
"""
from __future__ import annotations

import html
import os
from typing import Any

_APP_URL = os.environ.get("APP_PUBLIC_URL", "https://dressapp.co").rstrip("/")
_BRAND_NAME = "DressApp"
_BRAND_COLOR = "#1F6F6B"   # primary teal
_ACCENT = "#C2553A"         # warm clay accent for CTAs
_BG = "#F7F4EE"             # cream

_GREEN_PRAISE = (
    "By choosing pre-loved fashion, you helped reduce the textile industry's "
    "carbon footprint, water consumption, and chemical pollution. Every "
    "garment given a second life is one less ending up in a landfill — and "
    "that matters."
)


def _wrap(content_html: str, *, preheader: str = "", lang: str = "en") -> str:
    """Wrap inner content in the standard email skeleton (RTL-aware for he/ar)."""
    short_lang = (lang or "en").lower().split("-")[0]
    dir_attr = "rtl" if short_lang in ("he", "ar") else "ltr"
    safe_preheader = html.escape(str(preheader), quote=True)
    return f"""\
<!doctype html>
<html lang="{short_lang}" dir="{dir_attr}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{_BRAND_NAME}</title>
</head>
<body dir="{dir_attr}" style="margin:0;padding:0;background:{_BG};font-family:Helvetica,Arial,sans-serif;color:#222;direction:{dir_attr};">
<span style="display:none!important;font-size:1px;color:{_BG};opacity:0;">{safe_preheader}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{_BG};padding:24px 0;">
  <tr><td align="center">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0"
           style="max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;
                  box-shadow:0 1px 3px rgba(0,0,0,.06);">
      <tr><td style="padding:28px 32px 12px 32px;border-bottom:1px solid #eee;">
        <table role="presentation" width="100%"><tr>
          <td style="font-family:'Gloock','Times New Roman',serif;font-size:28px;color:{_BRAND_COLOR};">
            DressApp
          </td>
          <td align="right" style="font-size:12px;color:#888;letter-spacing:.06em;text-transform:uppercase;">
            Your circular wardrobe
          </td>
        </tr></table>
      </td></tr>
      <tr><td dir="{dir_attr}" style="padding:28px 32px 12px 32px;font-size:15px;line-height:1.55;text-align:{'right' if dir_attr == 'rtl' else 'left'};">
        {content_html}
      </td></tr>
      <tr><td style="padding:18px 32px 28px 32px;border-top:1px solid #eee;
                     font-size:12px;color:#888;line-height:1.5;">
        <p style="margin:0 0 6px;color:#5a8b87;">{_GREEN_PRAISE}</p>
        <p style="margin:6px 0 0;">
          Sent by {_BRAND_NAME} ·
          <a href="{_APP_URL}" style="color:{_BRAND_COLOR};text-decoration:none;">dressapp.co</a>
        </p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>
"""


def _btn(label: str, href: str, *, color: str = _BRAND_COLOR) -> str:
    """Bullet-proof email button — uses tables for outlook compatibility."""
    raw_href = str(href or "").strip()
    low_href = raw_href.lower()
    if low_href and not low_href.startswith(("https://", "http://", "mailto:")):
        raw_href = "#"
    safe_href = html.escape(raw_href, quote=True)
    safe_label = html.escape(str(label), quote=True)
    safe_color = html.escape(str(color), quote=True)
    return (
        f'<table role="presentation" cellpadding="0" cellspacing="0" '
        f'style="margin:16px 0;"><tr>'
        f'<td bgcolor="{safe_color}" style="border-radius:8px;">'
        f'<a href="{safe_href}" target="_blank" '
        f'style="display:inline-block;padding:12px 24px;color:#ffffff;'
        f'font-weight:600;text-decoration:none;font-size:14px;'
        f'border-radius:8px;">{safe_label}</a>'
        f'</td></tr></table>'
    )


def _contact_block(label: str, person: dict[str, Any]) -> str:
    """Format a contact card with graceful degradation. Skips missing fields."""
    rows: list[str] = []
    name = person.get("display_name") or person.get("full_name") or person.get("name")
    if name:
        rows.append(f"<strong>{html.escape(str(name), quote=True)}</strong>")
    email = person.get("email")
    if email:
        safe_email_text = html.escape(str(email), quote=True)
        safe_email_href = html.escape(str(email).strip().replace("\n", "").replace("\r", ""), quote=True)
        rows.append(f'<a href="mailto:{safe_email_href}" style="color:{_BRAND_COLOR};">{safe_email_text}</a>')
    phone = person.get("phone")
    if phone:
        rows.append(html.escape(str(phone), quote=True))
    addr = person.get("address") or {}
    if isinstance(addr, dict):
        for fld in ("line1", "line2"):
            v = addr.get(fld)
            if v:
                rows.append(html.escape(str(v), quote=True))
        line3 = " ".join(
            str(v) for v in (
                addr.get("city"),
                addr.get("region"),
                addr.get("postal_code"),
            ) if v
        )
        if line3:
            rows.append(html.escape(line3, quote=True))
        country = addr.get("country")
        if country:
            rows.append(html.escape(str(country), quote=True))
    if not rows:
        if email:
            safe_email_text = html.escape(str(email), quote=True)
            safe_email_href = html.escape(str(email).strip().replace("\n", "").replace("\r", ""), quote=True)
            rows.append(f'<a href="mailto:{safe_email_href}">{safe_email_text}</a>')
        else:
            rows.append('<em style="color:#aaa;">No contact details on file</em>')
    safe_label = html.escape(str(label), quote=True)
    return (
        f'<div style="margin:14px 0;padding:14px;border-left:3px solid {_BRAND_COLOR};'
        f'background:#f4f9f8;border-radius:6px;">'
        f'<div style="font-size:12px;color:#5a8b87;letter-spacing:.06em;'
        f'text-transform:uppercase;margin-bottom:6px;">{safe_label}</div>'
        + "<br>".join(rows)
        + "</div>"
    )


def render_subscription_expiry_html(
    *,
    heading: str,
    body_text: str,
    warning_text: str | None = None,
    cta_label: str,
    cta_href: str,
    lang: str = "en",
    preheader: str = "",
) -> str:
    """Render an RTL-aware HTML email for trial and subscription expiry reminders."""
    safe_heading = html.escape(heading)
    safe_body = html.escape(body_text)
    warning_block = ""
    if warning_text:
        safe_warn = html.escape(warning_text)
        warning_block = (
            f'<div style="margin:14px 0;padding:12px 14px;border-radius:10px;'
            f'background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;font-size:14px;">'
            f'{safe_warn}</div>'
        )
    content = (
        f'<h1 style="margin:0 0 14px;font-size:22px;color:{_BRAND_COLOR};">{safe_heading}</h1>'
        f'<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">{safe_body}</p>'
        f'{warning_block}'
        f'{_btn(cta_label, cta_href, color=_ACCENT)}'
    )
    return _wrap(content, preheader=preheader or heading, lang=lang)
