# ADR-0040: Extract `EmailTemplates` from `email_service.py`

- **Status**: Accepted
- **Date**: 2026-12-19

## Context
`backend/app/services/email_service.py` (1,090L) mixed Resend transport, image CID downloading/conversion, and invoice PDF fetching with pure, zero-I/O HTML layout builders (`_wrap`, `_btn`, `_contact_block`, `render_subscription_expiry_html`) and brand styling constants.

## Decision
- Create `backend/app/services/email_templates.py` holding the pure brand constants (`_APP_URL`, `_BRAND_NAME`, `_BRAND_COLOR`, `_ACCENT`, `_BG`, `_GREEN_PRAISE`) and HTML builders (`_wrap`, `_btn`, `_contact_block`, `render_subscription_expiry_html`).
- Re-import all symbols by reference inside `backend/app/services/email_service.py` so existing callers remain unchanged.
- Add `backend/tests/test_email_templates.py` covering RTL/LTR layout, button markup, contact-block HTML escaping, and subscription-expiry warning rendering.

## Consequences
- `email_service.py` drops by ~145 lines.
- Email HTML/RTL/escaping behavior is unit-testable with zero Resend, httpx, or Pillow imports.
