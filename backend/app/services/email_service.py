"""Email service — Resend-backed transactional emails for the
DressApp marketplace.

Six template families are exposed at the top level. Each one builds a
fully self-contained HTML email (tables + inline CSS, no external
stylesheets — the way email clients still want it) and dispatches it
asynchronously so we never block the request hot-path:

    * sale_seller(...)        — congratulate seller after a paid sale
    * sale_buyer(...)         — congratulate buyer after a purchase
    * swap_request(...)       — invite lister to accept/deny a swap
    * swap_success(...)       — both parties confirm receipt
    * swap_denied(...)        — lister rejected the swap
    * donation_both(...)      — donor + recipient confirmation

Every template ends with the same green-credentials paragraph so the
contributor message stays consistent across flows. Contact details are
rendered with graceful degradation — missing fields are simply skipped
rather than printed as "None" or empty rows.
"""
from __future__ import annotations

import asyncio
import base64
import html
import io
import logging
import os
from pathlib import Path
from typing import Any
import uuid

import httpx
from PIL import Image
import resend

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Resend client setup. We initialise lazily so unit tests / dev pods
# without a key don't crash on import.
# ---------------------------------------------------------------------------
_RESEND_KEY = os.environ.get("RESEND_API_KEY", "").strip()
_SENDER = os.environ.get("SENDER_EMAIL", "hello@dressapp.co").strip()
_APP_URL = os.environ.get("APP_PUBLIC_URL", "https://dressapp.co").rstrip("/")
_BRAND_NAME = "DressApp"
_BRAND_COLOR = "#1F6F6B"   # primary teal
_ACCENT = "#C2553A"         # warm clay accent for CTAs
_BG = "#F7F4EE"             # cream

if _RESEND_KEY:
    resend.api_key = _RESEND_KEY


def is_configured() -> bool:
    """True iff the env has a usable Resend API key."""
    return bool(_RESEND_KEY)


# ---------------------------------------------------------------------------
# Async send wrapper. The Resend SDK is sync; we run it in a thread so
# FastAPI's event loop stays free. Failures are LOGGED and SWALLOWED —
# we never want a transactional payment to 500 because an SMTP server
# blinked. Callers can inspect the returned dict for a {"id": ...} on
# success or {"error": "..."} on failure.
# ---------------------------------------------------------------------------
async def _send(
    to: str | list[str],
    subject: str,
    html: str,
    *,
    text: str | None = None,
    from_sender: str | None = None,
    reply_to: str | None = None,
    attachments: list | None = None,
) -> dict[str, Any]:
    if not is_configured():
        logger.warning("email skipped — RESEND_API_KEY not set: subj=%r", subject)
        return {"error": "RESEND_API_KEY not configured"}
    recipients = [to] if isinstance(to, str) else list(to)
    if not recipients:
        return {"error": "no recipients"}
    params: dict[str, Any] = {
        "from": from_sender or f"{_BRAND_NAME} <{_SENDER}>",
        "to": recipients,
        "subject": subject,
        "html": html,
    }
    if text:
        params["text"] = text
    if reply_to:
        params["reply_to"] = reply_to
    if attachments:
        params["attachments"] = attachments
    try:
        result = await asyncio.to_thread(resend.Emails.send, params)
        eid = result.get("id") if isinstance(result, dict) else None
        logger.info("email sent id=%s subj=%r to=%s", eid, subject, recipients)
        return {"id": eid}
    except Exception as exc:  # noqa: BLE001
        logger.warning("email send failed subj=%r err=%r", subject, exc)
        return {"error": repr(exc)}


# ---------------------------------------------------------------------------
# Layout helpers — share a common header/footer so brand voice stays
# consistent without copy-pasting markup into every template.
# ---------------------------------------------------------------------------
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
    return f"""\
<!doctype html>
<html lang="{short_lang}" dir="{dir_attr}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{_BRAND_NAME}</title>
</head>
<body dir="{dir_attr}" style="margin:0;padding:0;background:{_BG};font-family:Helvetica,Arial,sans-serif;color:#222;direction:{dir_attr};">
<span style="display:none!important;font-size:1px;color:{_BG};opacity:0;">{preheader}</span>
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
    return (
        f'<table role="presentation" cellpadding="0" cellspacing="0" '
        f'style="margin:16px 0;"><tr>'
        f'<td bgcolor="{color}" style="border-radius:8px;">'
        f'<a href="{href}" target="_blank" '
        f'style="display:inline-block;padding:12px 24px;color:#ffffff;'
        f'font-weight:600;text-decoration:none;font-size:14px;'
        f'border-radius:8px;">{label}</a>'
        f'</td></tr></table>'
    )


def _pick_best_image_url(item: dict[str, Any]) -> str:
    """Extract best image candidate from an item dictionary in priority order."""
    if not isinstance(item, dict):
        return ""

    # 1. Reconstructed / clean studio cutouts
    for key in (
        "reconstructed_image_url",
        "reconstruct_image_url",
        "clean_image_url",
        "cutout_url",
    ):
        val = item.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()

    # 2. Thumbnail
    thumb = item.get("thumbnail_data_url")
    if isinstance(thumb, str) and thumb.strip():
        return thumb.strip()

    # 3. Listing images array
    images = item.get("images")
    if isinstance(images, list) and images:
        for img in images:
            if isinstance(img, str) and img.strip():
                return img.strip()

    # 4. Generic / legacy fields
    for key in (
        "segmented_image_url",
        "original_image_url",
        "image_url",
        "photo_url",
    ):
        val = item.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()

    return ""


def _bytes_to_cid_attachment(raw_bytes: bytes, attachments: list[dict[str, Any]]) -> str | None:
    """Normalise image bytes with PIL (resize to 240x240, convert alpha to #fafafa background,
    compress to compact JPEG), append to attachments as an inline CID attachment, and return
    the 'cid:<content_id>' reference string.
    """
    try:
        img = Image.open(io.BytesIO(raw_bytes))
        # Handle alpha/transparency gracefully so cutouts blend seamlessly onto card background
        if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
            img = img.convert("RGBA")
            bg = Image.new("RGB", img.size, (250, 250, 250))  # matches #fafafa card bg
            bg.paste(img, mask=img.split()[3])
            img = bg
        elif img.mode != "RGB":
            img = img.convert("RGB")

        # 240x240 is 2x retina for 120x120 display in email clients
        img.thumbnail((240, 240), Image.Resampling.LANCZOS)

        out_io = io.BytesIO()
        img.save(out_io, format="JPEG", quality=82, optimize=True)
        jpeg_bytes = out_io.getvalue()

        b64_content = base64.b64encode(jpeg_bytes).decode("ascii")
        cid = f"item_{uuid.uuid4().hex[:12]}"

        attachments.append({
            "filename": f"{cid}.jpg",
            "content": b64_content,
            "content_type": "image/jpeg",
            "content_id": cid,
            "inline_content_id": cid,
        })
        return f"cid:{cid}"
    except Exception as exc:
        logger.warning("Failed converting image to inline CID attachment: %s", exc)
        return None


async def _resolve_item_image(
    item: dict[str, Any],
    attachments: list[dict[str, Any]] | None,
) -> str:
    """Resolve an item image into an email-safe URL or CID inline attachment.

    Email clients (especially Gmail, Outlook, Yahoo) strictly block or strip
    data: URLs in <img> tags. To guarantee display:
    1. Base64 data: URLs are decoded and converted to JPEG inline CID attachments.
    2. Local static paths (/static/uploads/...) are read directly from disk
       and converted to inline CID attachments.
    3. Remote HTTP/HTTPS URLs are fetched (with 3s timeout) and attached as CID,
       falling back to public absolute URL if fetch fails.
    4. Relative paths without local files are converted to absolute URLs
       prefixed by _APP_URL.

    Returns the string to put in <img src="...">, or empty string if no image available.
    """
    raw_src = _pick_best_image_url(item)
    if not raw_src:
        return ""

    can_attach = attachments is not None

    # Case 1: Data URL (data:image/...;base64,...)
    if raw_src.startswith("data:"):
        if not can_attach:
            # Cannot use data URL directly in email - webmail blocks it
            return ""
        try:
            _, b64_data = raw_src.split(",", 1)
            raw_bytes = base64.b64decode(b64_data)
            cid_src = _bytes_to_cid_attachment(raw_bytes, attachments)
            return cid_src or ""
        except Exception as exc:
            logger.warning("Failed decoding data URL for email: %s", exc)
            return ""

    # Case 2: Local relative path or static upload (/static/... or uploads/...)
    clean_path = raw_src.lstrip("/")
    if clean_path.startswith("static/") or clean_path.startswith("uploads/"):
        rel = clean_path if clean_path.startswith("uploads/") else clean_path[len("static/"):]
        backend_dir = Path(__file__).resolve().parent.parent.parent
        disk_path = backend_dir / "static" / rel
        if disk_path.exists() and can_attach:
            try:
                raw_bytes = disk_path.read_bytes()
                cid_src = _bytes_to_cid_attachment(raw_bytes, attachments)
                if cid_src:
                    return cid_src
            except Exception as exc:
                logger.warning("Failed reading local static file %s: %s", disk_path, exc)
        # Fall back to absolute public URL
        return f"{_APP_URL}/{clean_path}"

    # Case 3: Absolute HTTP/HTTPS URL
    if raw_src.startswith("http://") or raw_src.startswith("https://"):
        # Fix localhost/127.0.0.1 in URLs
        if "localhost" in raw_src or "127.0.0.1" in raw_src:
            for prefix in (
                "http://localhost:8000/", "http://127.0.0.1:8000/",
                "http://localhost:8001/", "http://127.0.0.1:8001/",
                "http://localhost:3000/", "http://127.0.0.1:3000/",
            ):
                if raw_src.startswith(prefix):
                    clean_rel = raw_src[len(prefix):]
                    return await _resolve_item_image({"image_url": f"/{clean_rel}"}, attachments)

        # For remote URLs, try fetching and attaching as CID so image displays
        # without user needing to click 'Load remote images' in Outlook/Gmail
        if can_attach:
            try:
                from app.services.security_validator import safe_fetch_external
                resp = await safe_fetch_external(raw_src, timeout=3.0, max_redirects=5, max_bytes=10_000_000)
                if resp.status_code == 200 and resp.content:
                    cid_src = _bytes_to_cid_attachment(resp.content, attachments)
                    if cid_src:
                        return cid_src
            except Exception as exc:
                logger.debug("Failed fetching remote image %s for CID attachment: %s", raw_src, exc)

        return raw_src

    # Case 4: Other relative path
    if raw_src.startswith("/"):
        return f"{_APP_URL}{raw_src}"

    return raw_src


async def _item_card(
    item: dict[str, Any],
    attachments: list[dict[str, Any]] | None = None,
) -> str:
    """Render a small item preview card (image + title + brand)."""
    title = html.escape(str(item.get("title") or "Untitled item"), quote=True)
    brand = html.escape(str(item.get("brand") or ""), quote=True)

    img_src = await _resolve_item_image(item, attachments)
    if img_src:
        safe_img_src = html.escape(str(img_src), quote=True)
        img_html = (
            f'<img src="{safe_img_src}" alt="{title}" width="120" height="120" '
            f'style="display:block;border:0;border-radius:10px;'
            f'object-fit:cover;background:#fafafa;">'
        )
    else:
        # Elegant fallback placeholder icon when no image exists
        img_html = (
            '<div style="width:120px;height:120px;border-radius:10px;'
            'background:#eef4f3;text-align:center;line-height:120px;'
            'font-size:36px;color:#1F6F6B;">'
            '👗'
            '</div>'
        )

    brand_html = (
        f'<div style="color:#888;font-size:12px;margin-top:4px;">{brand}</div>'
        if brand else ""
    )
    return (
        '<table role="presentation" cellpadding="0" cellspacing="0" '
        'style="border:1px solid #eee;border-radius:10px;padding:12px;'
        'margin:12px 0;background:#fafafa;width:100%;max-width:540px;"><tr>'
        f'<td valign="top" width="130">{img_html}</td>'
        f'<td valign="top" style="padding-left:14px;">'
        f'<div style="font-weight:600;font-size:15px;color:#222;">{title}</div>'
        f'{brand_html}'
        '</td></tr></table>'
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
        # Last-resort fallback so the lister/buyer still has something
        # actionable. Email is always required at signup.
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


# ---------------------------------------------------------------------------
# Template builders — six flavours. Each accepts `to` (string or list) and
# the relevant context dicts, and dispatches via `_send`.
# ---------------------------------------------------------------------------
async def sale_seller(
    *, to: str, seller: dict, buyer: dict, item: dict, gross_cents: int,
    seller_net_cents: int, currency: str, is_rental: bool = False,
    attachments: list | None = None,
) -> dict:
    raw_seller_name = seller.get("display_name") or seller.get("name") or "there"
    seller_name = html.escape(str(raw_seller_name), quote=True)
    safe_item_title = str(item.get("title", "your item")).replace("\r", " ").replace("\n", " ")
    gross = html.escape(f"{currency} {gross_cents/100:.2f}", quote=True)
    net = html.escape(f"{currency} {seller_net_cents/100:.2f}", quote=True)
    attachments_list = list(attachments or [])
    card_html = await _item_card(item, attachments=attachments_list)
    
    if is_rental:
        title_text = f"Congratulations! Your item has been rented, {seller_name}! 🎉"
        intro_text = "Your item just found a temporary home. Here are the details:"
        price_label = f"Rental tariff: <strong>{gross} / day</strong>"
        subject = f"Your item was rented: {safe_item_title}!"
        preheader = "Congrats — please dispatch within 3 days."
    else:
        title_text = f"Congratulations on your sale, {seller_name}! 🎉"
        intro_text = "Your item just found a new home. Here are the details:"
        price_label = f"Sale price: <strong>{gross}</strong>"
        subject = f"You sold {safe_item_title}!"
        preheader = "Congrats — please dispatch within 3 days."

    body = f"""\
<h1 style="margin:0 0 14px;font-size:22px;">{title_text}</h1>
<p>{intro_text}</p>
{card_html}
<p>
  {price_label}<br>
  Your payout (after fees): <strong>{net}</strong>
</p>
<p>Please ship the item using the buyer's contact details below. Buyers
expect dispatch within 3 working days.</p>
{_contact_block("Buyer contact", buyer)}
{_btn("View transaction in DressApp", f"{_APP_URL}/transactions")}
"""
    return await _send(to, subject, _wrap(body, preheader=preheader), attachments=attachments_list)


async def sale_buyer(
    *, to: str, buyer: dict, seller: dict, item: dict, gross_cents: int, currency: str,
    is_rental: bool = False, attachments: list | None = None,
) -> dict:
    raw_buyer_name = buyer.get("display_name") or buyer.get("name") or "there"
    buyer_name = html.escape(str(raw_buyer_name), quote=True)
    safe_item_title = str(item.get("title", "your item")).replace("\r", " ").replace("\n", " ")
    gross = html.escape(f"{currency} {gross_cents/100:.2f}", quote=True)
    attachments_list = list(attachments or [])
    card_html = await _item_card(item, attachments=attachments_list)

    if is_rental:
        title_text = f"You rented it, {buyer_name}! 🛍️"
        intro_text = "Your rental is confirmed. Here are the details:"
        price_label = f"You paid: <strong>{gross}</strong> (daily tariff)"
        subject = f"Your rental: {safe_item_title}"
        preheader = "Rental confirmed — owner will dispatch within 3 days."
        contact_label = "Owner contact"
    else:
        title_text = f"You got it, {buyer_name}! 🛍️"
        intro_text = "Your purchase is confirmed. Here are the details:"
        price_label = f"You paid: <strong>{gross}</strong>"
        subject = f"Your purchase: {str(item.get('title', 'your new item')).replace(chr(13), ' ').replace(chr(10), ' ')}"
        preheader = "Sale confirmed — seller will dispatch within 3 days."
        contact_label = "Seller contact"

    body = f"""\
<h1 style="margin:0 0 14px;font-size:22px;">{title_text}</h1>
<p>{intro_text}</p>
{card_html}
<p>{price_label}</p>
<p>The owner has been notified and will dispatch within 3 working days.
Reach out to them directly if you need to coordinate delivery:</p>
{_contact_block(contact_label, seller)}
{_btn("View transaction in DressApp", f"{_APP_URL}/transactions")}
"""
    return await _send(to, subject, _wrap(body, preheader=preheader), attachments=attachments_list)


async def swap_request(
    *, to: str, lister: dict, swapper: dict, listing_item: dict,
    offered_item: dict, accept_url: str, deny_url: str,
    attachments: list | None = None,
) -> dict:
    lister_name = lister.get("display_name") or lister.get("name") or "there"
    swapper_name = swapper.get("display_name") or swapper.get("name") or "Someone"
    attachments_list = list(attachments or [])
    listing_card = await _item_card(listing_item, attachments=attachments_list)
    offered_card = await _item_card(offered_item, attachments=attachments_list)
    body = f"""\
<h1 style="margin:0 0 14px;font-size:22px;">Hi {lister_name}, you have a swap offer 🔄</h1>
<p><strong>{swapper_name}</strong> would like to swap their item for your listing:</p>
<div style="font-size:12px;color:#888;letter-spacing:.06em;text-transform:uppercase;margin-top:18px;">Your listing</div>
{listing_card}
<div style="font-size:12px;color:#888;letter-spacing:.06em;text-transform:uppercase;margin-top:6px;">In exchange for</div>
{offered_card}
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
  <td>{_btn("Accept swap", accept_url)}</td>
  <td style="width:8px;"></td>
  <td>{_btn("Decline", deny_url, color="#aaa")}</td>
</tr></table>
<p style="font-size:12px;color:#888;">No login required — these links expire in 7 days.</p>
"""
    return await _send(to, f"Swap offer for {listing_item.get('title','your item')}", _wrap(body, preheader=f"{swapper_name} wants to swap with you."), attachments=attachments_list)


async def swap_success(
    *, to: str, recipient: dict, counterpart: dict, recipient_item: dict,
    counterpart_item: dict, confirm_url: str, role: str,
    attachments: list | None = None,
) -> dict:
    """Sent to BOTH parties after the swap is accepted. ``role`` is
    "lister" or "swapper" purely to tweak the wording."""
    rec_name = recipient.get("display_name") or recipient.get("name") or "there"
    attachments_list = list(attachments or [])
    counterpart_card = await _item_card(counterpart_item, attachments=attachments_list)
    recipient_card = await _item_card(recipient_item, attachments=attachments_list)
    if role == "lister":
        intro = f"Your swap with <strong>{counterpart.get('display_name') or 'the swapper'}</strong> is on. They will ship you their item below — please ship yours back."
    else:
        intro = f"<strong>{counterpart.get('display_name') or 'The lister'}</strong> accepted your swap. Please ship your offered item; theirs is on the way to you."
    body = f"""\
<h1 style="margin:0 0 14px;font-size:22px;">Swap confirmed, {rec_name}! 🎉</h1>
<p>{intro}</p>
<div style="font-size:12px;color:#888;letter-spacing:.06em;text-transform:uppercase;margin-top:18px;">Item you'll receive</div>
{counterpart_card}
<div style="font-size:12px;color:#888;letter-spacing:.06em;text-transform:uppercase;margin-top:6px;">Item you're sending</div>
{recipient_card}
{_contact_block("Their shipping details", counterpart)}
<p>Please ship within <strong>5 working days</strong>. Once you've received the
incoming item, click below to confirm receipt:</p>
{_btn("Confirm I received the item", confirm_url)}
<p style="font-size:12px;color:#888;">When both parties confirm, the items
will swap in your closets and the listings will close automatically.</p>
"""
    return await _send(to, "Swap confirmed — please ship", _wrap(body, preheader="Both parties accepted; ship your item now."), attachments=attachments_list)


async def swap_denied(
    *, to: str, swapper: dict, lister: dict, listing_item: dict, offered_item: dict,
    attachments: list | None = None,
) -> dict:
    name = swapper.get("display_name") or swapper.get("name") or "there"
    lister_name = lister.get("display_name") or "the lister"
    attachments_list = list(attachments or [])
    listing_card = await _item_card(listing_item, attachments=attachments_list)
    body = f"""\
<h1 style="margin:0 0 14px;font-size:22px;">Hi {name},</h1>
<p>{lister_name} chose not to proceed with the swap this time. No worries —
their item is back on the marketplace and yours is still in your closet.</p>
{listing_card}
<p>Plenty of other listings to explore:</p>
{_btn("Browse the marketplace", f"{_APP_URL}/marketplace")}
"""
    return await _send(to, "Your swap offer was declined", _wrap(body, preheader="The lister declined; explore other listings."), attachments=attachments_list)


async def donation_both(
    *, to: list[str], donor: dict, recipient: dict, item: dict,
    attachments: list | None = None,
) -> dict:
    attachments_list = list(attachments or [])
    card_html = await _item_card(item, attachments=attachments_list)
    body = f"""\
<h1 style="margin:0 0 14px;font-size:22px;">A donation made it home 💚</h1>
<p>Thank you both for participating in this donation!</p>
{card_html}
{_contact_block("Donor", donor)}
{_contact_block("Recipient", recipient)}
{_btn("View in DressApp", f"{_APP_URL}/transactions")}
"""
    return await _send(to, f"Donation confirmed: {item.get('title','your item')}", _wrap(body, preheader="Donation completed — thank you both."), attachments=attachments_list)


async def send_thank_you_payment(
    *, to: str, user: dict, amount_cents: int, currency: str, credits_purchased: int, transaction_id: str,
    attachments: list | None = None,
) -> dict:
    lang = (user.get("preferred_language") or "en").lower().split("-")[0]
    
    matrix = {
        "en": {
            "subject": "Thank you for your payment!",
            "header": "Thank you for your payment! ❤️",
            "body": f"We received your payment of {currency} {amount_cents/100:.2f} and credited {credits_purchased} credits to your account. Your monthly App Fee has been successfully reset.",
            "details": "Transaction Details",
            "txn_id": "Transaction ID",
            "amount": "Amount Paid",
            "credits": "Credits Added",
            "status": "Status",
            "completed": "Completed"
        },
        "zh": {
            "subject": "感谢您的付款！",
            "header": "感谢您的付款！ ❤️",
            "body": f"我们已收到您 {currency} {amount_cents/100:.2f} 的付款，并已将 {credits_purchased} 额度存入您的账户。您的每月应用服务费已成功重置。",
            "details": "交易详情",
            "txn_id": "交易 ID",
            "amount": "付款金额",
            "credits": "存入额度",
            "status": "状态",
            "completed": "已完成"
        },
        "he": {
            "subject": "תודה רבה על התשלום!",
            "header": "תודה רבה על התשלום! ❤️",
            "body": f"קיבלנו את התשלום שלך בסך {currency} {amount_cents/100:.2f} והוספנו {credits_purchased} קרדיטים לחשבונך. עמלת הפלטפורמה החודשית שלך אופסה בהצלחה.",
            "details": "פרטי העסקה",
            "txn_id": "מזהה עסקה",
            "amount": "סכום ששולם",
            "credits": "קרדיטים שנוספו",
            "status": "סטטוס",
            "completed": "הושלם"
        },
        "ar": {
            "subject": "شكراً لك على الدفع!",
            "header": "شكراً لك على الدفع! ❤️",
            "body": f"لقد استلمنا دفعتك بقيمة {currency} {amount_cents/100:.2f} وتمت إضافة {credits_purchased} نقطة إلى حسابك. تم إعادة تعيين رسوم التطبيق الشهرية بنجاح.",
            "details": "تفاصيل المعاملة",
            "txn_id": "رقم العملية",
            "amount": "المبلغ المدفوع",
            "credits": "النقاط المضافة",
            "status": "الحالة",
            "completed": "مكتمل"
        },
        "de": {
            "subject": "Vielen Dank für Ihre Zahlung!",
            "header": "Vielen Dank für Ihre Zahlung! ❤️",
            "body": f"Wir haben Ihre Zahlung in Höhe von {currency} {amount_cents/100:.2f} erhalten und {credits_purchased} Credits gutgeschrieben. Ihre monatliche App-Gebühr wurde erfolgreich zurückgesetzt.",
            "details": "Transaktionsdetails",
            "txn_id": "Transaktions-ID",
            "amount": "Bezahlter Betrag",
            "credits": "Hinzugefügte Credits",
            "status": "Status",
            "completed": "Abgeschlossen"
        },
        "es": {
            "subject": "¡Gracias por su pago!",
            "header": "¡Gracias por su pago! ❤️",
            "body": f"Hemos recibido su pago de {currency} {amount_cents/100:.2f} y hemos abonado {credits_purchased} créditos a su cuenta. Su tarifa mensual de la aplicación se ha restablecido correctamente.",
            "details": "Detalles de la Transacción",
            "txn_id": "ID de Transacción",
            "amount": "Monto Pagado",
            "credits": "Créditos Añadidos",
            "status": "Estado",
            "completed": "Completado"
        },
        "fr": {
            "subject": "Merci pour votre paiement !",
            "header": "Merci pour votre paiement ! ❤️",
            "body": f"Nous avons bien reçu votre paiement de {currency} {amount_cents/100:.2f} et crédité {credits_purchased} crédits sur votre compte. Vos frais d'application mensuels ont été réinitialisés avec succès.",
            "details": "Détails de la transaction",
            "txn_id": "ID de transaction",
            "amount": "Montant payé",
            "credits": "Crédits ajoutés",
            "status": "Statut",
            "completed": "Terminé"
        },
        "it": {
            "subject": "Grazie per il pagamento!",
            "header": "Grazie per il pagamento! ❤️",
            "body": f"Abbiamo ricevuto il pagamento di {currency} {amount_cents/100:.2f} e accreditato {credits_purchased} credits sul tuo account. La tua tariffa mensile dell'app è stata azzerata con successo.",
            "details": "Dettagli della transazione",
            "txn_id": "ID transazione",
            "amount": "Importo pagato",
            "credits": "Crediti aggiunti",
            "status": "Stato",
            "completed": "Completado"
        },
        "ja": {
            "subject": "お支払いが完了しました！",
            "header": "お支払いありがとうございます！ ❤️",
            "body": f"{currency} {amount_cents/100:.2f} のお支払いを受領し、アカウントに {credits_purchased} クレジットを追加しました。月額アプリ利用手数料が正常にリセットされました。",
            "details": "取引詳細",
            "txn_id": "取引ID",
            "amount": "支払金額",
            "credits": "追加クレジット",
            "status": "ステータス",
            "completed": "完了"
        },
        "pt": {
            "subject": "Obrigado pelo seu pagamento!",
            "header": "Obrigado pelo seu pagamento! ❤️",
            "body": f"Recebemos o seu pagamento de {currency} {amount_cents/100:.2f} e creditamos {credits_purchased} créditos na sua conta. A taxa mensal do seu aplicativo foi redefinida com sucesso.",
            "details": "Detalhes da Transação",
            "txn_id": "ID da Transação",
            "amount": "Valor Pago",
            "credits": "Créditos Adicionados",
            "status": "Status",
            "completed": "Concluído"
        },
        "ru": {
            "subject": "Спасибо за ваш платеж!",
            "header": "Спасибо за ваш платеж! ❤️",
            "body": f"Мы получили ваш платеж в размере {currency} {amount_cents/100:.2f} и зачислили {credits_purchased} кредитов на ваш счет. Ваша ежемесячная плата за приложение была успешно сброшена.",
            "details": "Детали транзакции",
            "txn_id": "ID транзакции",
            "amount": "Оплаченная сумма",
            "credits": "Добавлено кредитов",
            "status": "Статус",
            "completed": "Завершено"
        },
        "hi": {
            "subject": "आपके भुगतान के लिए धन्यवाद!",
            "header": "आपके भुगतान के लिए धन्यवाद! ❤️",
            "body": f"हमें आपका {currency} {amount_cents/100:.2f} का भुगतान प्राप्त हो गया है और आपके खाते में {credits_purchased} क्रेडिट जोड़ दिए गए हैं। आपका मासिक ऐप शुल्क सफलतापूर्वक रीसेट कर दिया गया है।",
            "details": "लेन-देन का विवरण",
            "txn_id": "लेन-देन आईडी",
            "amount": "भुगतान की गई राशि",
            "credits": "क्रेडिट जोड़े गए",
            "status": "स्थिति",
            "completed": "पूरा हुआ"
        }
    }
    
    t_data = matrix.get(lang) or matrix["en"]
    
    body_html = f"""\
<h1 style="margin:0 0 14px;font-size:22px;">{t_data['header']}</h1>
<p>{t_data['body']}</p>
<div style="font-size:12px;color:#888;letter-spacing:.06em;text-transform:uppercase;margin-top:18px;margin-bottom:8px;font-weight:bold;">
  {t_data['details']}
</div>
<table role="presentation" cellpadding="0" cellspacing="0" style="border:1px solid #eee;border-radius:10px;padding:16px;width:100%;background:#fafafa;font-size:14px;line-height:1.6;">
  <tr>
    <td style="padding-bottom:8px;color:#666;width:140px;">{t_data['txn_id']}:</td>
    <td style="padding-bottom:8px;font-weight:600;font-family:monospace;">{transaction_id}</td>
  </tr>
  <tr>
    <td style="padding-bottom:8px;color:#666;">{t_data['amount']}:</td>
    <td style="padding-bottom:8px;font-weight:600;">{currency} {amount_cents/100:.2f}</td>
  </tr>
  <tr>
    <td style="padding-bottom:8px;color:#666;">{t_data['credits']}:</td>
    <td style="padding-bottom:8px;font-weight:600;">{credits_purchased}</td>
  </tr>
  <tr>
    <td>{t_data['status']}:</td>
    <td style="color:#1F6F6B;font-weight:600;">{t_data['completed']}</td>
  </tr>
</table>
"""
    return await _send(to, t_data["subject"], _wrap(body_html, preheader=t_data["subject"]), attachments=attachments)


async def send_deletion_email(*, to: str, display_name: str) -> dict:
    subject = "We're sorry to see you leave DressApp"
    body = f"""\
<h1 style="margin:0 0 14px;font-size:22px;">We're sorry to see you go, {display_name} 😢</h1>
<p>DressApp is very sorry to see {display_name} leaving.</p>
<p>Your account, closet items, outfits, and all associated personal data have been permanently deleted from our servers.</p>
<p>If you ever change your mind and want to start a new circular fashion journey, you can always sign up again to start a new experience!</p>
{_btn("Sign in to start a new experience", f"{_APP_URL}/login", color=_ACCENT)}
"""
    return await _send(to, subject, _wrap(body, preheader="Your DressApp account has been successfully deleted."))



async def campaign_submission_alert(
    *,
    campaign: dict,
    expert_name: str,
    expert_email: str,
    fee_cents: int,
) -> dict:
    """Admin alert sent to dev@dressapp.co whenever an Expert submits a campaign for approval."""
    cid = campaign.get("id", "")
    title = campaign.get("title", "").replace("<", "&lt;")
    business = campaign.get("business_name", "").replace("<", "&lt;")
    category = campaign.get("category", "").replace("<", "&lt;")
    loc = campaign.get("location") or {}
    city = loc.get("city") or ""
    country = loc.get("country") or ""
    location_str = ", ".join(filter(None, [city, country])) or "—"
    start_date = campaign.get("start_date") or "—"
    end_date = campaign.get("end_date") or "—"
    fee_usd = f"${fee_cents / 100:.2f}"
    discount = campaign.get("discount_pct")
    discount_str = f"{discount}% OFF" if discount else "—"
    short_desc = (campaign.get("short_description") or "").replace("<", "&lt;")[:280]
    admin_url = f"{_APP_URL}/admin?tab=campaigns"
    review_url = f"{_APP_URL}/campaigns/{cid}"

    body = f"""\
<h1 style="margin:0 0 14px;font-size:22px;">🏷️ New Campaign Awaiting Approval</h1>
<p>A verified Expert has submitted a campaign for review.</p>
<table role="presentation" cellpadding="0" cellspacing="0"
       style="border:1px solid #eee;border-radius:10px;padding:16px;width:100%;
              background:#fafafa;font-size:14px;line-height:1.7;">
  <tr><td style="color:#666;width:160px;padding-bottom:6px;">Campaign Title:</td>
      <td style="font-weight:600;padding-bottom:6px;">{title}</td></tr>
  <tr><td style="color:#666;padding-bottom:6px;">Business:</td>
      <td style="padding-bottom:6px;">{business}</td></tr>
  <tr><td style="color:#666;padding-bottom:6px;">Category:</td>
      <td style="padding-bottom:6px;">{category}</td></tr>
  <tr><td style="color:#666;padding-bottom:6px;">Location:</td>
      <td style="padding-bottom:6px;">{location_str}</td></tr>
  <tr><td style="color:#666;padding-bottom:6px;">Expert:</td>
      <td style="padding-bottom:6px;">{expert_name} &lt;{expert_email}&gt;</td></tr>
  <tr><td style="color:#666;padding-bottom:6px;">Run Dates:</td>
      <td style="padding-bottom:6px;">{start_date} → {end_date}</td></tr>
  <tr><td style="color:#666;padding-bottom:6px;">Discount:</td>
      <td style="padding-bottom:6px;">{discount_str}</td></tr>
  <tr><td style="color:#666;padding-bottom:6px;">Campaign Fee:</td>
      <td style="font-weight:700;color:#1F6F6B;padding-bottom:6px;">{fee_usd} USD</td></tr>
</table>
<p style="margin-top:14px;font-size:13px;color:#555;">{short_desc}</p>
{_btn("Review Campaign in Admin Panel", admin_url)}
{_btn("Preview Campaign", review_url, color="#888")}
"""
    subject = f"[DressApp Admin] Campaign pending approval: {title}"
    return await _send(
        "dev@dressapp.co",
        subject,
        _wrap(body, preheader=f"New campaign from {expert_name} — {category} · {location_str}"),
    )


async def fetch_invoice_and_receipt_attachments(amount_cents: int) -> list:
    """Fetch invoice and receipt PDF attachment paths from Atzmai Sachir API for the given transaction amount."""
    from app.services import atzmai_client
    from app.config import settings

    if not settings.ATZMAI_FETCH_INVOICE_PDFS:
        return []

    agent_id = settings.ATZMAI_AGENT_ID
    attachments = []
    try:
        # Fetch latest invoices
        inv_resp = await atzmai_client.get_invoices(agent_id, size=5)
        inv_list = inv_resp.get("body", {}).get("list", [])
        if inv_list:
            latest_inv = inv_list[0]
            # Match by amount if possible
            for inv in inv_list:
                if abs(inv.get("totalAmount", 0) * 100 - amount_cents) < 5:
                    latest_inv = inv
                    break
            
            invoice_num = latest_inv.get("number")
            if invoice_num:
                pdf_resp = await atzmai_client.get_invoice_pdf(agent_id, invoice_num)
                pdf_url = pdf_resp.get("body", {}).get("url")
                if pdf_url:
                    attachments.append({
                        "path": pdf_url,
                        "filename": f"invoice_{invoice_num}.pdf"
                    })
                    
        # Fetch latest receipts
        rec_resp = await atzmai_client.get_receipts(agent_id, size=5)
        rec_list = rec_resp.get("body", {}).get("list", [])
        if rec_list:
            latest_rec = rec_list[0]
            # Match by amount if possible
            for rec in rec_list:
                if abs(rec.get("totalAmount", 0) * 100 - amount_cents) < 5:
                    latest_rec = rec
                    break
            
            receipt_num = latest_rec.get("number")
            if receipt_num:
                pdf_resp = await atzmai_client.get_receipt_pdf(agent_id, receipt_num)
                pdf_url = pdf_resp.get("body", {}).get("url")
                if pdf_url:
                    attachments.append({
                        "path": pdf_url,
                        "filename": f"receipt_{receipt_num}.pdf"
                    })
    except Exception as e:
        logger.error(f"Failed to fetch invoice/receipt PDFs from Atzmai: {e}")
        
    return attachments


async def send_campaign_billing_invoice(
    *,
    to: str,
    user: dict,
    campaign: dict,
    amount_cents: int,
    currency: str,
    active_days: int,
    transaction_id: str,
    attachments: list | None = None,
) -> dict:
    """Send a billing email with invoice to the expert when their campaign ends."""
    lang = (user.get("preferred_language") or "en").lower().split("-")[0]
    campaign_title = campaign.get("title", "Fashion Campaign")
    
    matrix = {
        "en": {
            "subject": f"Invoice for your fashion campaign - {campaign_title}",
            "header": "Fashion Campaign Invoice",
            "body": f"We have compiled the final billing for your campaign '{campaign_title}' which has now ended. Your campaign was active for {active_days} days. We have successfully processed your payment of {currency} {amount_cents/100:.2f} via Atzmai.",
            "details": "Invoice Details",
            "txn_id": "Transaction ID",
            "campaign": "Campaign Title",
            "days": "Active Days",
            "amount": "Total Charged",
            "status": "Payment Status",
            "completed": "Paid & Settled"
        },
        "he": {
            "subject": f"חשבונית עבור קמפיין האופנה שלך - {campaign_title}",
            "header": "חשבונית קמפיין אופנה",
            "body": f"הפקנו את החיוב הסופי עבור הקמפיין שלך '{campaign_title}' שהסתיים כעת. הקמפיין היה פעיל במשך {active_days} ימים. עיבדנו בהצלחה את התשלום שלך בסך {currency} {amount_cents/100:.2f} באמצעות Atzmai.",
            "details": "פרטי החשבונית",
            "txn_id": "מזהה עסקה",
            "campaign": "שם הקמפיין",
            "days": "ימים פעילים",
            "amount": "סה\"כ לתשלום",
            "status": "סטטוס תשלום",
            "completed": "שולם בהצלחה"
        }
    }
    
    t_data = matrix.get(lang) or matrix["en"]
    
    body_html = f"""\
<h1 style="margin:0 0 14px;font-size:22px;">{t_data['header']}</h1>
<p>{t_data['body']}</p>
<div style="font-size:12px;color:#888;letter-spacing:.06em;text-transform:uppercase;margin-top:18px;margin-bottom:8px;font-weight:bold;">
  {t_data['details']}
</div>
<table role="presentation" cellpadding="0" cellspacing="0" style="border:1px solid #eee;border-radius:10px;padding:16px;width:100%;background:#fafafa;font-size:14px;line-height:1.6;">
  <tr>
    <td style="padding-bottom:8px;color:#666;width:140px;">{t_data['campaign']}:</td>
    <td style="padding-bottom:8px;font-weight:600;">{campaign_title}</td>
  </tr>
  <tr>
    <td style="padding-bottom:8px;color:#666;">{t_data['days']}:</td>
    <td style="padding-bottom:8px;font-weight:600;">{active_days} days</td>
  </tr>
  <tr>
    <td style="padding-bottom:8px;color:#666;">{t_data['txn_id']}:</td>
    <td style="padding-bottom:8px;font-weight:600;font-family:monospace;">{transaction_id}</td>
  </tr>
  <tr>
    <td style="padding-bottom:8px;color:#666;">{t_data['amount']}:</td>
    <td style="padding-bottom:8px;font-weight:600;">{currency} {amount_cents/100:.2f}</td>
  </tr>
  <tr>
    <td>{t_data['status']}:</td>
    <td style="color:#1F6F6B;font-weight:600;">{t_data['completed']}</td>
  </tr>
</table>
"""
    return await _send(to, t_data["subject"], _wrap(body_html, preheader=t_data["subject"]), attachments=attachments)


async def send_store_request_email(
    *,
    user_name: str,
    user_email: str,
    store_name: str,
    store_site: str,
) -> dict[str, Any]:
    """Admin alert sent to dev@dressapp.co when a user suggests a store for the Shopping Assistant."""
    clean_store_name = store_name.strip()
    clean_store_site = store_site.strip()
    clean_user_name = user_name.strip() or "A DressApp user"
    clean_user_email = user_email.strip() or "dev@dressapp.co"

    subject = "Add my store"
    plain_text = (
        f"{clean_user_name} suggests adding {clean_store_name} to the Shopping Assistant Chrome extension.\n"
        f"{clean_store_site}  \n"
        f"---\n"
    )

    escaped_user_name = clean_user_name.replace("<", "&lt;").replace(">", "&gt;")
    escaped_user_email = clean_user_email.replace("<", "&lt;").replace(">", "&gt;")
    escaped_store_name = clean_store_name.replace("<", "&lt;").replace(">", "&gt;")
    escaped_store_site = clean_store_site.replace("<", "&lt;").replace(">", "&gt;")

    body_html = f"""\
<h1 style="margin:0 0 14px;font-size:22px;color:#1F6F6B;">🛍️ Add my store request</h1>
<p style="font-size:15px;line-height:1.6;margin-bottom:16px;">
  <strong>{escaped_user_name}</strong> suggests adding <strong>{escaped_store_name}</strong> to the Shopping Assistant Chrome extension.
</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="border:1px solid #eee;border-radius:10px;padding:16px;width:100%;background:#fafafa;font-size:14px;line-height:1.6;margin-bottom:16px;">
  <tr>
    <td style="color:#666;width:120px;padding-bottom:6px;">Store Name:</td>
    <td style="font-weight:600;padding-bottom:6px;">{escaped_store_name}</td>
  </tr>
  <tr>
    <td style="color:#666;padding-bottom:6px;">Website:</td>
    <td style="padding-bottom:6px;"><a href="{clean_store_site}" style="color:#1F6F6B;text-decoration:underline;" target="_blank">{escaped_store_site}</a></td>
  </tr>
  <tr>
    <td style="color:#666;">Suggested by:</td>
    <td>{escaped_user_name} &lt;<a href="mailto:{clean_user_email}" style="color:#1F6F6B;">{escaped_user_email}</a>&gt;</td>
  </tr>
</table>
<hr style="border:none;border-top:1px solid #eee;margin:18px 0;" />
<p style="font-size:12px;color:#888;margin:0;">
  Sent automatically from DressApp Shopping Assistant. Reply directly to this email to contact the user.
</p>
"""
    return await _send(
        to="dev@dressapp.co",
        subject=subject,
        html=_wrap(body_html, preheader=f"New store suggestion: {clean_store_name} by {clean_user_name}"),
        text=plain_text,
        from_sender=f"{clean_user_name} via DressApp <{_SENDER}>",
        reply_to=clean_user_email,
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
    import html as _html

    safe_heading = _html.escape(heading)
    safe_body = _html.escape(body_text)
    safe_cta = _html.escape(cta_label)
    warning_block = ""
    if warning_text:
        safe_warn = _html.escape(warning_text)
        warning_block = (
            f'<div style="margin:14px 0;padding:12px 14px;border-radius:10px;'
            f'background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;font-size:14px;">'
            f'{safe_warn}</div>'
        )
    content = (
        f'<h1 style="margin:0 0 14px;font-size:22px;color:{_BRAND_COLOR};">{safe_heading}</h1>'
        f'<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">{safe_body}</p>'
        f'{warning_block}'
        f'{_btn(safe_cta, cta_href, color=_ACCENT)}'
    )
    return _wrap(content, preheader=preheader or heading, lang=lang)
