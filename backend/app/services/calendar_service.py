"""Google Calendar integration — real OAuth 2.0 + Events API (Phase 4).

Flow summary
------------
1. ``GET  /api/v1/auth/google/start`` — logged-in user requests to connect
   Calendar. We generate a signed JWT state token carrying the DressApp
   ``user_id`` and return the Google authorization URL.
2. ``GET  /api/v1/auth/google/callback`` — Google redirects back with
   ``code`` and our ``state``. We verify state, exchange the code for
   tokens, and persist ``google_calendar_tokens`` on the user document.
3. ``POST /api/v1/auth/google/disconnect`` — clears tokens.
4. ``GET  /api/v1/calendar/upcoming`` — lists upcoming events; refreshes
   the access token transparently when expired.

Stylist integration: ``calendar_service.get_events_for_user`` is used by
``/api/v1/stylist`` so real events replace the previous mock when a user
is connected.
"""
from __future__ import annotations

import base64
import hashlib
import logging
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build

from app.config import settings
from app.db.database import get_db
from app.services.auth import decrypt_secret, encrypt_secret

logger = logging.getLogger(__name__)

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo"
GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke"

SCOPES = [
    "openid",
    "email",
    "profile",
    "https://www.googleapis.com/auth/calendar.events.readonly",
]

# Minimal identity scopes for Sign In / Sign Up with Google.
# Adheres to Google's principle of least privilege and incremental authorization.
LOGIN_SCOPES = [
    "openid",
    "email",
    "profile",
]

# Optional extended demographics scopes (requested incrementally only if user syncs Google profile)
PEOPLE_SCOPES = [
    "https://www.googleapis.com/auth/user.birthday.read",
    "https://www.googleapis.com/auth/user.phonenumbers.read",
    "https://www.googleapis.com/auth/user.addresses.read",
    "https://www.googleapis.com/auth/user.gender.read",
]


def _public_base_url(request: Any) -> str | None:
    """Return the public origin the browser sees (scheme + host).

    Respects standard reverse-proxy headers (``X-Forwarded-Proto`` /
    ``X-Forwarded-Host``) so the same code works on localhost, the
    Emergent preview domain, staging, production and any custom
    domain (e.g. dressapp.co) — without any .env edits.

    Hardening: if we receive a host that looks like a real public
    domain (``dressapp.co``, ``*.preview.emergentagent.com``, anything
    that isn't ``localhost`` / ``127.0.0.1``) we *force* ``https``.
    This protects against misconfigured nginx that doesn't forward
    ``X-Forwarded-Proto`` — without that header FastAPI sees the
    upstream HTTP hop as ``http`` and we'd hand Google a redirect_uri
    that fails to match the ``https`` URI registered in the OAuth
    console (the most common cause of ``token_exchange_failed``).
    """
    try:
        headers = getattr(request, "headers", {}) or {}
        scheme = (headers.get("x-forwarded-proto") or "").split(",")[0].strip()
        if not scheme:
            scheme = getattr(getattr(request, "url", None), "scheme", None) or "https"
        host = (
            headers.get("x-forwarded-host")
            or headers.get("host")
            or getattr(getattr(request, "url", None), "netloc", None)
        )
        if not host:
            return None
        # Header values can carry a port/comma-separated list — take the first.
        host = host.split(",")[0].strip()
        # Force https for anything that isn't an explicit localhost/loopback.
        host_lower = host.split(":")[0].lower()
        is_local = host_lower in {"localhost", "127.0.0.1", "0.0.0.0", "::1"}
        if not is_local and scheme != "https":
            scheme = "https"
        return f"{scheme}://{host}"
    except Exception:  # noqa: BLE001
        return None


class CalendarService:
    """Thin facade over Google's OAuth + Calendar v3 API."""

    def __init__(self) -> None:
        self.client_id = settings.GOOGLE_OAUTH_CLIENT_ID
        self.client_secret = settings.GOOGLE_OAUTH_CLIENT_SECRET
        # Env-configured overrides are optional — when unset, we compute
        # the redirect URLs dynamically from the incoming request host so
        # the same code works on preview, staging, prod and any custom
        # domain (e.g. dressapp.co) without .env edits.
        self.redirect_uri = settings.GOOGLE_OAUTH_REDIRECT_URI
        self.post_login_redirect = (
            settings.GOOGLE_OAUTH_POST_LOGIN_REDIRECT or None
        )

    @property
    def enabled(self) -> bool:
        """OAuth is usable as soon as a client id + secret are configured.
        The redirect URI is computed per-request (or env-overridden)."""
        return bool(self.client_id and self.client_secret)

    def resolve_redirect_uri(
        self, request: Any = None, callback_path: str | None = None
    ) -> str | None:
        """Return the OAuth redirect URI. Prefers the explicit env override
        (stable across restarts — best for keeping a single entry in the
        Google Cloud console), otherwise falls back to the incoming
        request's public-facing origin + the callback path.

        ``callback_path`` lets callers pick which backend route Google
        redirects to (calendar-connect vs sign-in-login). When ``None`` we
        keep the original calendar-connect path for backwards compatibility.
        """
        if self.redirect_uri:
            # If callback_path is not specified or matches the default unified callback path,
            # return self.redirect_uri verbatim.
            if callback_path is None or callback_path == "/api/v1/auth/google/callback":
                return self.redirect_uri
            # If a custom callback path was requested (e.g. legacy), extract base origin and append path.
            from urllib.parse import urlparse

            parsed = urlparse(self.redirect_uri)
            base = f"{parsed.scheme}://{parsed.netloc}"
            return f"{base}{callback_path}"
        if request is None:
            return None
        base = _public_base_url(request)
        if not base:
            return None
        path = callback_path or "/api/v1/auth/google/callback"
        return f"{base}{path}"

    def resolve_post_login_redirect(self, request: Any = None) -> str:
        """Absolute URL where the browser is sent after a successful OAuth
        handshake. Env override wins; otherwise we build `<origin>/me`
        from the incoming request so the user lands on the frontend
        Profile page on whichever domain they're using."""
        if self.post_login_redirect:
            return self.post_login_redirect
        if request is not None:
            base = _public_base_url(request)
            if base:
                if "localhost:8001" in base or "127.0.0.1:8001" in base:
                    return "http://localhost:3000/me"
                return f"{base}/me"
        return "/me"

    # -------------------- OAuth URL --------------------
    @staticmethod
    def generate_pkce_pair() -> tuple[str, str]:
        """Generate an RFC 7636 PKCE (code_verifier, S256 code_challenge) pair."""
        code_verifier = secrets.token_urlsafe(48)
        digest = hashlib.sha256(code_verifier.encode("ascii")).digest()
        code_challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
        return code_verifier, code_challenge

    def build_authorization_url(
        self,
        state: str,
        request: Any = None,
        scopes: list[str] | None = None,
        callback_path: str | None = None,
        prompt: str | None = "consent",
        include_granted_scopes: bool = False,
        access_type: str = "offline",
        code_challenge: str | None = None,
        nonce: str | None = None,
    ) -> str:
        redirect_uri = self.resolve_redirect_uri(request, callback_path=callback_path)
        if not redirect_uri:
            raise RuntimeError(
                "Google OAuth redirect URI is not configured "
                "(set GOOGLE_OAUTH_REDIRECT_URI or call from within an HTTP request)"
            )
        params = {
            "client_id": self.client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": " ".join(scopes if scopes is not None else SCOPES),
            "access_type": access_type,
            "state": state,
        }
        if prompt:
            params["prompt"] = prompt
        if include_granted_scopes:
            params["include_granted_scopes"] = "true"
        if code_challenge:
            params["code_challenge"] = code_challenge
            params["code_challenge_method"] = "S256"
        if nonce:
            params["nonce"] = nonce

        from urllib.parse import urlencode

        return f"{GOOGLE_AUTH_URL}?{urlencode(params)}"

    # -------------------- token exchange --------------------
    async def exchange_code(
        self,
        code: str,
        request: Any = None,
        callback_path: str | None = None,
        redirect_uri: str | None = None,
        code_verifier: str | None = None,
    ) -> dict[str, Any]:
        """Swap an auth code for access+refresh tokens. Raises on failure.

        The ``redirect_uri`` MUST match the one used on authorization —
        when ``redirect_uri`` is explicitly provided (e.g. from the signed
        state JWT), we use it directly to guarantee byte-for-byte fidelity.
        Otherwise we resolve it the standard way.
        """
        if not redirect_uri:
            redirect_uri = self.resolve_redirect_uri(
                request, callback_path=callback_path
            )
        logger.info(
            "Google OAuth token exchange: redirect_uri=%s callback_path=%s",
            redirect_uri,
            callback_path,
        )
        form_data: dict[str, Any] = {
            "code": code,
            "client_id": self.client_id,
            "client_secret": self.client_secret,
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code",
        }
        if code_verifier:
            form_data["code_verifier"] = code_verifier
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                GOOGLE_TOKEN_URL,
                data=form_data,
                headers={"Accept": "application/json"},
            )
        if resp.status_code != 200:
            logger.error(
                "Google token exchange failed status=%s redirect_uri=%s body=%s",
                resp.status_code,
                redirect_uri,
                resp.text[:500],
            )
            raise RuntimeError(
                f"Google token exchange failed ({resp.status_code}): {resp.text[:200]}"
            )
        return resp.json()

    async def fetch_userinfo(self, access_token: str) -> dict[str, Any]:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                GOOGLE_USERINFO_URL,
                headers={"Authorization": f"Bearer {access_token}"},
            )
        resp.raise_for_status()
        return resp.json()

    async def fetch_people_profile(self, access_token: str) -> dict[str, Any]:
        """Fetch extended profile details (birthday, phone, address, gender) from Google People API."""
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                "https://people.googleapis.com/v1/people/me?personFields=birthdays,phoneNumbers,addresses,genders",
                headers={"Authorization": f"Bearer {access_token}"},
            )
        if resp.status_code != 200:
            logger.warning("Google People API request failed status=%d body=%s", resp.status_code, resp.text[:200])
            return {}
        
        data = resp.json()
        profile = {}
        
        # 1. Parse Birthday (yyyy-MM-dd)
        birthdays = data.get("birthdays", [])
        if birthdays:
            b_date = birthdays[0].get("date", {})
            year = b_date.get("year") or 1990
            month = b_date.get("month")
            day = b_date.get("day")
            if month and day:
                profile["date_of_birth"] = f"{year:04d}-{month:02d}-{day:02d}"
        
        # 2. Parse Phone Number
        phones = data.get("phoneNumbers", [])
        if phones:
            profile["phone"] = phones[0].get("value")
            
        # 3. Parse Address
        addresses = data.get("addresses", [])
        if addresses:
            addr = addresses[0]
            profile["address"] = {
                "line1": addr.get("streetAddress") or "",
                "line2": addr.get("extendedAddress") or "",
                "city": addr.get("city") or addr.get("locality") or "",
                "region": addr.get("region") or "",
                "postal_code": addr.get("postalCode") or "",
                "country": addr.get("country") or "",
            }

        # 4. Parse Gender ("male" or "female")
        genders = data.get("genders", [])
        if genders:
            val = (genders[0].get("value") or "").lower()
            if val in {"male", "female"}:
                profile["sex"] = val
            
        return profile

    CALENDAR_READ_SCOPES = {
        "https://www.googleapis.com/auth/calendar.events.readonly",
        "https://www.googleapis.com/auth/calendar.readonly",
        "https://www.googleapis.com/auth/calendar",
    }

    @classmethod
    def has_calendar_scope(cls, tokens: dict[str, Any] | None) -> bool:
        """Return True only when the persisted OAuth token includes a Calendar scope."""
        if not isinstance(tokens, dict):
            return False
        raw_scopes = tokens.get("scope") or tokens.get("scopes") or ""
        if isinstance(raw_scopes, (list, tuple, set)):
            granted = {str(s).strip() for s in raw_scopes if str(s).strip()}
        else:
            granted = {s.strip() for s in str(raw_scopes).split() if s.strip()}
        return bool(granted & cls.CALENDAR_READ_SCOPES)

    # -------------------- persistence helpers --------------------
    @staticmethod
    def _decrypt_token_field(val: str | None) -> str | None:
        return decrypt_secret(val)

    @staticmethod
    def _tokens_to_doc(tokens: dict[str, Any], email: str | None) -> dict[str, Any]:
        expires_at = None
        if tokens.get("expires_in"):
            expires_at = (
                datetime.now(timezone.utc)
                + timedelta(seconds=int(tokens["expires_in"]) - 30)
            ).isoformat()
        raw_access = tokens.get("access_token")
        raw_refresh = tokens.get("refresh_token")
        return {
            "access_token": encrypt_secret(raw_access) if raw_access else None,
            "refresh_token": encrypt_secret(raw_refresh) if raw_refresh else None,
            "token_type": tokens.get("token_type", "Bearer"),
            "scope": tokens.get("scope"),
            "expires_at": expires_at,
            "google_email": email,
            "connected_at": datetime.now(timezone.utc).isoformat(),
        }

    async def persist_tokens_for_user(
        self, user_id: str, tokens: dict[str, Any]
    ) -> dict[str, Any]:
        userinfo: dict[str, Any] = {}
        if tokens.get("access_token"):
            try:
                userinfo = await self.fetch_userinfo(tokens["access_token"])
            except Exception as exc:  # noqa: BLE001
                logger.warning("Failed to fetch Google userinfo: %s", exc)
        doc = self._tokens_to_doc(tokens, userinfo.get("email"))

        # Log granted scopes at DEBUG for normal sign-ins unless People API scopes were granted.
        granted_scopes = (doc.get("scope") or "").split()
        if any(s in granted_scopes for s in PEOPLE_SCOPES):
            logger.info(
                "persist_tokens_for_user: People API scopes granted for user %s — scopes=%s",
                user_id,
                granted_scopes,
            )
        else:
            logger.debug(
                "persist_tokens_for_user: scopes for user %s — granted=%s",
                user_id,
                granted_scopes,
            )

        db = get_db()
        # Preserve the previously stored refresh_token AND granted Calendar scopes if a
        # subsequent Google Sign-In flow omitted Calendar scopes.
        existing = await db.users.find_one({"id": user_id}) or {}
        prev = (existing.get("google_calendar_tokens") or {}) if existing else {}
        if self.has_calendar_scope(prev) and not self.has_calendar_scope(doc):
            prev_refresh = self._decrypt_token_field(prev.get("refresh_token"))
            if prev_refresh:
                doc["refresh_token"] = encrypt_secret(prev_refresh)
            prev_access = self._decrypt_token_field(prev.get("access_token"))
            if prev_access and not prev.get("calendar_scope_error"):
                doc["access_token"] = encrypt_secret(prev_access)
                doc["expires_at"] = prev.get("expires_at")
            if prev.get("scope"):
                merged_scopes = list(dict.fromkeys(
                    (doc.get("scope") or "").split() + str(prev["scope"]).split()
                ))
                doc["scope"] = " ".join(merged_scopes)
            if prev.get("calendar_scope_error"):
                doc["calendar_scope_error"] = prev["calendar_scope_error"]
        elif not doc.get("refresh_token") and prev.get("refresh_token"):
            prev_refresh = self._decrypt_token_field(prev.get("refresh_token"))
            if prev_refresh:
                doc["refresh_token"] = encrypt_secret(prev_refresh)

        # Autofill profile fields that are still empty. This gives users a
        # populated Profile page on first Google connect without silently
        # overwriting anything they already set.
        profile_patch: dict[str, Any] = {}
        if userinfo.get("given_name") and not existing.get("first_name"):
            profile_patch["first_name"] = userinfo["given_name"]
        if userinfo.get("family_name") and not existing.get("last_name"):
            profile_patch["last_name"] = userinfo["family_name"]
        if userinfo.get("name") and not existing.get("display_name"):
            profile_patch["display_name"] = userinfo["name"]
        if userinfo.get("picture") and not existing.get("avatar_url"):
            profile_patch["avatar_url"] = userinfo["picture"]
        if userinfo.get("locale") and not existing.get("locale"):
            profile_patch["locale"] = userinfo["locale"]

        # If People API scopes were granted, auto-fill demographics as well
        if any(s in granted_scopes for s in PEOPLE_SCOPES):
            try:
                extended = await self.fetch_people_profile(tokens["access_token"])
                if extended:
                    if extended.get("date_of_birth") and not existing.get("date_of_birth"):
                        profile_patch["date_of_birth"] = extended["date_of_birth"]
                    if extended.get("phone") and not existing.get("phone"):
                        profile_patch["phone"] = extended["phone"]
                    if extended.get("sex") and not existing.get("sex"):
                        profile_patch["sex"] = extended["sex"]
                    if extended.get("address"):
                        existing_addr = existing.get("address") or {}
                        g_addr = extended["address"]
                        merged = {
                            k: g_addr.get(k) or existing_addr.get(k) or ""
                            for k in ["line1", "line2", "city", "region", "postal_code", "country"]
                        }
                        profile_patch["address"] = merged
            except Exception as e:
                logger.warning("Failed to auto-fetch People profile in persist_tokens: %s", e)

        update_doc: dict[str, Any] = {"google_calendar_tokens": doc, **profile_patch}
        await db.users.update_one({"id": user_id}, {"$set": update_doc})
        return doc

    async def disconnect_user(self, user_id: str) -> None:
        db = get_db()
        user = await db.users.find_one({"id": user_id}) or {}
        tokens = user.get("google_calendar_tokens") or {}
        token = (
            self._decrypt_token_field(tokens.get("refresh_token"))
            or self._decrypt_token_field(tokens.get("access_token"))
        )
        if token:
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    await client.post(
                        GOOGLE_REVOKE_URL,
                        data={"token": token},
                        headers={
                            "Content-Type": "application/x-www-form-urlencoded"
                        },
                    )
            except Exception as exc:  # noqa: BLE001
                logger.warning("Google token revoke call failed: %s", exc)
        await db.users.update_one(
            {"id": user_id}, {"$unset": {"google_calendar_tokens": ""}}
        )

    # -------------------- events --------------------
    async def get_events_for_user(
        self,
        user: dict[str, Any] | None,
        hours_ahead: int = 48,
        *args: Any,
        time_min: datetime | None = None,
        time_max: datetime | None = None,
        **kwargs: Any,
    ) -> list[dict[str, Any]]:
        """Return a compact list of upcoming events for the stylist context.

        Each event is simplified to ``{title, start, formality_hint}`` so the
        LLM prompt stays compact.
        """
        if not self.enabled or not user:
            return []
        tokens = user.get("google_calendar_tokens")
        if not tokens or not tokens.get("refresh_token"):
            return []

        if not self.has_calendar_scope(tokens):
            # User authenticated via Google Sign-In but hasn't connected Google Calendar
            return []

        if tokens.get("calendar_scope_error"):
            return []

        try:
            service = await self._build_service(user["id"], tokens)
            if time_min:
                # Ensure we have timezone info or default to UTC
                if time_min.tzinfo is None:
                    time_min = time_min.replace(tzinfo=timezone.utc)
                time_min_str = time_min.isoformat().replace("+00:00", "Z")
            else:
                time_min_str = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

            if time_max:
                if time_max.tzinfo is None:
                    time_max = time_max.replace(tzinfo=timezone.utc)
                time_max_str = time_max.isoformat().replace("+00:00", "Z")
            else:
                now = datetime.now(timezone.utc)
                time_max_str = (now + timedelta(hours=hours_ahead)).isoformat().replace("+00:00", "Z")

            events_resp = service.events().list(
                calendarId="primary",
                timeMin=time_min_str,
                timeMax=time_max_str,
                singleEvents=True,
                orderBy="startTime",
                maxResults=15,
            ).execute()
        except Exception as exc:  # noqa: BLE001
            err_lower = str(exc).lower()
            if "insufficientpermissions" in err_lower or "insufficient authentication scopes" in err_lower:
                logger.warning("Google Calendar missing permissions for user %s — marking re-consent required", user.get("id"))
                try:
                    if isinstance(tokens, dict):
                        tokens["calendar_scope_error"] = "insufficientPermissions"
                    db = get_db()
                    await db.users.update_one(
                        {"id": user["id"]},
                        {"$set": {"google_calendar_tokens.calendar_scope_error": "insufficientPermissions"}},
                    )
                except Exception:
                    pass
            else:
                logger.warning("Calendar events fetch failed: %s", exc)
            return []

        simplified: list[dict[str, Any]] = []
        for ev in events_resp.get("items", []) or []:
            title = ev.get("summary") or "(untitled)"
            start = (
                (ev.get("start") or {}).get("dateTime")
                or (ev.get("start") or {}).get("date")
            )
            simplified.append(
                {
                    "title": title,
                    "start": start,
                    "formality_hint": self.infer_formality(title),
                    "location": ev.get("location"),
                }
            )
        return simplified

    async def _build_service(
        self, user_id: str, tokens: dict[str, Any]
    ) -> Any:
        """Build an authenticated googleapiclient service; refresh if needed."""
        scope_val = tokens.get("scope")
        if isinstance(scope_val, str):
            token_scopes = scope_val.split(" ")
        else:
            token_scopes = tokens.get("scopes") or SCOPES
            
        access_tok = self._decrypt_token_field(tokens.get("access_token"))
        refresh_tok = self._decrypt_token_field(tokens.get("refresh_token"))

        creds = Credentials(
            token=access_tok,
            refresh_token=refresh_tok,
            token_uri=GOOGLE_TOKEN_URL,
            client_id=self.client_id,
            client_secret=self.client_secret,
            scopes=token_scopes,
        )
        if not creds.valid and creds.refresh_token:
            # The library does a sync HTTP call; this is acceptable here.
            creds.refresh(GoogleAuthRequest())
            # Persist encrypted refreshed token for subsequent calls.
            db = get_db()
            await db.users.update_one(
                {"id": user_id},
                {
                    "$set": {
                        "google_calendar_tokens.access_token": (
                            encrypt_secret(creds.token) if creds.token else None
                        ),
                        "google_calendar_tokens.expires_at": (
                            datetime.now(timezone.utc) + timedelta(minutes=50)
                        ).isoformat(),
                    }
                },
            )
        return build("calendar", "v3", credentials=creds, cache_discovery=False)

    # -------------------- helpers --------------------
    @staticmethod
    def infer_formality(event_title: str) -> str:
        title = (event_title or "").lower()
        if any(k in title for k in ["client", "pitch", "board", "interview", "gala", "wedding"]):
            return "formal"
        if any(k in title for k in ["standup", "1:1", "sync", "coffee", "lunch"]):
            return "casual"
        if any(k in title for k in ["demo", "presentation", "review", "meeting"]):
            return "business"
        return "smart-casual"

    def get_mock_trip_events(self, time_min: datetime | None, time_max: datetime | None) -> list[dict[str, Any]]:
        if not time_min:
            time_min = datetime.now(timezone.utc)
        if not time_max:
            time_max = time_min + timedelta(days=3)
            
        events = []
        start_date = time_min.date()
        end_date = time_max.date()
        
        mock_titles = [
            "יום טרקים קל",
            "יום טרקים מלא",
            "יום טרקים בנוף ההררי",
            "סיור בעיר קטמנדו",
            "ארוחת ערב חגיגית",
            "יום מנוחה וקניות"
        ]
        
        curr = start_date
        idx = 0
        while curr <= end_date:
            title = mock_titles[idx % len(mock_titles)]
            formality = "casual"
            if "חגיגית" in title:
                formality = "formal"
            elif "סיור" in title:
                formality = "smart-casual"
                
            events.append({
                "title": title,
                "start": curr.isoformat(),
                "formality_hint": formality,
                "location": "נפאל"
            })
            curr += timedelta(days=1)
            idx += 1
            
        return events

    @staticmethod
    def mock_event(title: str, formality: str | None = None) -> dict[str, Any]:
        """Used by the POC/stylist when no real events are available."""
        start = (datetime.now(timezone.utc) + timedelta(hours=16)).isoformat()
        return {
            "title": title,
            "start": start,
            "formality_hint": formality or CalendarService.infer_formality(title),
        }

    async def create_calendar_event(
        self, user: dict, summary: str, description: str, date_str: str, time_str: str | None
    ) -> dict[str, Any] | None:
        """No-op: Google Calendar integration is strictly read-only."""
        logger.debug("create_calendar_event skipped: Google Calendar scope is read-only")
        return None

    async def update_calendar_event(
        self, user: dict, event_id: str, summary: str, description: str, date_str: str, time_str: str | None
    ) -> dict[str, Any] | None:
        """No-op: Google Calendar integration is strictly read-only."""
        logger.debug("update_calendar_event skipped: Google Calendar scope is read-only")
        return None

    async def delete_calendar_event(
        self, user: dict, event_id: str
    ) -> bool:
        """No-op: Google Calendar integration is strictly read-only."""
        logger.debug("delete_calendar_event skipped: Google Calendar scope is read-only")
        return False


calendar_service = CalendarService()
