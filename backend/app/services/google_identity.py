"""Canonical Google Identity and People profile-merge module (ADR-0020).

Consolidates:
- Single non-destructive profile merge rule (`build_profile_merge_patch`)
  reused across Google Sign-In, calendar token persistence, and profile sync.
- Non-blocking async OAuth credential refresh (`refresh_credentials_async`)
  so ``creds.refresh(GoogleAuthRequest())`` never stalls the FastAPI event loop.
- Thin `GoogleIdentityService` behind an injectable `fetch_userinfo_fn` /
  `fetch_people_fn` port seam for fast unit testing without FastAPI/network.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Awaitable, Callable

logger = logging.getLogger(__name__)

_ADDRESS_KEYS = ("line1", "line2", "city", "region", "postal_code", "country")


def build_profile_merge_patch(
    existing_user: dict[str, Any] | None,
    userinfo: dict[str, Any] | None = None,
    extended_profile: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build a non-destructive Mongo ``$set`` patch filling only empty user fields."""
    existing = existing_user or {}
    ui = userinfo or {}
    ext = extended_profile or {}
    patch: dict[str, Any] = {}

    if ui.get("given_name") and not existing.get("first_name"):
        patch["first_name"] = ui["given_name"]
    if ui.get("family_name") and not existing.get("last_name"):
        patch["last_name"] = ui["family_name"]
    if ui.get("name") and not existing.get("display_name"):
        patch["display_name"] = ui["name"]
    if ui.get("picture") and not existing.get("avatar_url"):
        patch["avatar_url"] = ui["picture"]
    if ui.get("locale") and not existing.get("locale"):
        patch["locale"] = ui["locale"]

    if ext.get("date_of_birth") and not existing.get("date_of_birth"):
        patch["date_of_birth"] = ext["date_of_birth"]
    if ext.get("phone") and not existing.get("phone"):
        patch["phone"] = ext["phone"]
    if ext.get("sex") and not existing.get("sex"):
        patch["sex"] = ext["sex"]

    if ext.get("address") and isinstance(ext["address"], dict):
        google_addr = ext["address"]
        existing_addr = existing.get("address") or {}
        if isinstance(existing_addr, dict):
            addr_patch = {
                k: google_addr[k]
                for k in _ADDRESS_KEYS
                if google_addr.get(k) and not existing_addr.get(k)
            }
            if addr_patch:
                merged_addr = dict(existing_addr)
                merged_addr.update(addr_patch)
                patch["address"] = merged_addr

    return patch


async def refresh_credentials_async(creds: Any, request_factory: Callable[[], Any] | None = None) -> Any:
    """Refresh Google OAuth credentials off the event loop via ``asyncio.to_thread``."""
    if request_factory is None:
        from google.auth.transport.requests import Request as GoogleAuthRequest

        request_factory = GoogleAuthRequest

    def _do_refresh() -> None:
        creds.refresh(request_factory())

    await asyncio.to_thread(_do_refresh)
    return creds


class GoogleIdentityService:
    """Single-pass Google Userinfo + People fetcher behind injectable ports."""

    def __init__(
        self,
        *,
        fetch_userinfo_fn: Callable[[str], Awaitable[dict[str, Any]]],
        fetch_people_fn: Callable[[str], Awaitable[dict[str, Any]]] | None = None,
    ) -> None:
        self._fetch_userinfo_fn = fetch_userinfo_fn
        self._fetch_people_fn = fetch_people_fn

    async def fetch_identity(
        self,
        access_token: str,
        *,
        include_people: bool = False,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        """Fetch Userinfo (and optionally People API profile) exactly once."""
        userinfo = await self._fetch_userinfo_fn(access_token) or {}
        extended: dict[str, Any] = {}
        if include_people and self._fetch_people_fn is not None:
            try:
                extended = await self._fetch_people_fn(access_token) or {}
            except Exception as exc:  # noqa: BLE001
                logger.warning("Google People API profile fetch skipped: %s", exc)
        return userinfo, extended
