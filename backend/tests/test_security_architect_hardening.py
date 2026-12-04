"""Regression tests for Security Architect hardening & Google Trust remediations."""

from __future__ import annotations

import base64
import hashlib
import os
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, PropertyMock, patch
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("APP_ENV", "test")
os.environ.setdefault("JWT_SECRET", "pytest-sec-arch-hardening-secret-987654")

from tests.test_p0_remediations import _FakeCollection, _FakeDB, _matches_filter  # noqa: E402


class _QueryCursor:
    def __init__(self, docs: list[dict]) -> None:
        self._docs = list(docs)

    def limit(self, n: int) -> "_QueryCursor":
        self._docs = self._docs[:n]
        return self

    async def to_list(self, length: int | None = None) -> list[dict]:
        return list(self._docs if length is None else self._docs[:length])


class _FullTestCollection(_FakeCollection):
    def find(self, flt: dict | None = None, projection: dict | None = None) -> _QueryCursor:
        matched = [dict(d) for d in self.docs if _matches_filter(d, flt or {})]
        return _QueryCursor(matched)

    async def delete_one(self, flt: dict) -> SimpleNamespace:
        for idx, d in enumerate(self.docs):
            if _matches_filter(d, flt):
                self.docs.pop(idx)
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)

    async def delete_many(self, flt: dict) -> SimpleNamespace:
        before = len(self.docs)
        self.docs = [d for d in self.docs if not _matches_filter(d, flt)]
        return SimpleNamespace(deleted_count=before - len(self.docs))


# ---------------------------------------------------------------------------
# 1. Google OAuth PKCE, Nonce, Diag Lockout & Error Sanitization
# ---------------------------------------------------------------------------
def test_google_oauth_pkce_nonce_and_diag_requires_admin() -> None:
    from app.api.v1 import google_auth
    from app.config import settings
    from app.services.auth import decrypt_secret, get_current_user
    import jwt

    app = FastAPI()
    app.include_router(google_auth.auth_router, prefix="/api/v1")
    client = TestClient(app)

    # /login/diag must reject unauthenticated callers (401) and non-admin callers (403)
    assert client.get("/api/v1/auth/google/login/diag").status_code == 401
    app.dependency_overrides[get_current_user] = lambda: {"id": "u1", "roles": ["user"]}
    assert client.get("/api/v1/auth/google/login/diag").status_code == 403
    app.dependency_overrides[get_current_user] = lambda: {"id": "a1", "roles": ["user", "admin"]}
    assert client.get("/api/v1/auth/google/login/diag").status_code == 200
    app.dependency_overrides.clear()

    # /login/start emits PKCE S256 challenge + nonce, and encrypted pkce_v in state
    with (
        patch.object(type(google_auth.calendar_service), "enabled", new_callable=PropertyMock, return_value=True),
        patch.object(
            google_auth.calendar_service,
            "resolve_redirect_uri",
            return_value="https://dressapp.co/api/v1/auth/google/callback",
        ),
    ):
        resp = client.get("/api/v1/auth/google/login/start")
        assert resp.status_code == 200
        auth_url = resp.json()["authorization_url"]
        qs = parse_qs(urlparse(auth_url).query)
        assert qs["code_challenge_method"] == ["S256"]
        assert qs["code_challenge"][0]
        assert qs["nonce"][0]

        decoded_state = jwt.decode(
            qs["state"][0],
            settings.JWT_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
            options={"verify_exp": False},
        )
        verifier = decrypt_secret(decoded_state["pkce_v"])
        assert verifier and not verifier.startswith("gAAAAA")
        expected_challenge = (
            base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest())
            .rstrip(b"=")
            .decode("ascii")
        )
        assert expected_challenge == qs["code_challenge"][0]


@pytest.mark.anyio
async def test_google_callback_passes_pkce_verifier_and_sanitizes_errors() -> None:
    from app.api.v1 import google_auth

    app = FastAPI()
    app.include_router(google_auth.auth_router, prefix="/api/v1")
    client = TestClient(app)

    # Error parameter injection must be URL-encoded
    redir = client.get(
        "/api/v1/auth/google/callback",
        params={"error": "access_denied&evil=1"},
        follow_redirects=False,
    )
    assert redir.status_code in (302, 307)
    loc = redir.headers["location"]
    assert "evil%3D1" in loc or "access_denied%26evil%3D1" in loc

    # Code exchange receives decrypted code_verifier
    fake_exchange = AsyncMock(side_effect=RuntimeError("sensitive-internal-secret-msg"))
    state_tok = google_auth._build_state(
        purpose="google-oauth-login",
        extra={
            "pkce_v": google_auth.encrypt_secret("verifier-xyz-123"),
            "redirect_uri": "https://dressapp.co/api/v1/auth/google/callback",
            "frontend_origin": "https://dressapp.co",
        },
    )
    with patch.object(google_auth.calendar_service, "exchange_code", new=fake_exchange):
        cb_resp = client.get(
            "/api/v1/auth/google/callback",
            params={"code": "auth-code-123", "state": state_tok},
            follow_redirects=False,
        )
    assert fake_exchange.await_count == 1
    assert fake_exchange.await_args.kwargs.get("code_verifier") == "verifier-xyz-123"
    # Raw internal exception detail is NOT leaked in redirect fragment
    assert "sensitive-internal-secret-msg" not in cb_resp.headers["location"]
    assert "token_exchange_failed" in cb_resp.headers["location"]


# ---------------------------------------------------------------------------
# 2. OAuth Token Encryption at Rest & Decryption Compatibility
# ---------------------------------------------------------------------------
@pytest.mark.anyio
async def test_calendar_tokens_encrypted_at_rest_and_legacy_compatible() -> None:
    from app.services.calendar_service import CalendarService

    svc = CalendarService()
    doc = svc._tokens_to_doc(
        {"access_token": "ya29.plain_access", "refresh_token": "1//plain_refresh", "expires_in": 3600},
        "user@dressapp.co",
    )
    assert doc["access_token"].startswith("gAAAAA")
    assert doc["refresh_token"].startswith("gAAAAA")
    assert svc._decrypt_token_field(doc["access_token"]) == "ya29.plain_access"
    assert svc._decrypt_token_field(doc["refresh_token"]) == "1//plain_refresh"
    # Transparent legacy plaintext fallback
    assert svc._decrypt_token_field("1//legacy_plaintext") == "1//legacy_plaintext"

    fake_db = _FakeDB()
    fake_db.users.docs.append({"id": "u-oauth", "email": "user@dressapp.co"})
    with (
        patch("app.services.calendar_service.get_db", return_value=fake_db),
        patch.object(svc, "fetch_userinfo", new=AsyncMock(return_value={"email": "user@dressapp.co"})),
    ):
        stored = await svc.persist_tokens_for_user(
            "u-oauth",
            {"access_token": "ya29.raw", "refresh_token": "1//raw", "expires_in": 3600, "scope": "openid email"},
        )
    assert stored["access_token"].startswith("gAAAAA")
    assert stored["refresh_token"].startswith("gAAAAA")
    db_doc = await fake_db.users.find_one({"id": "u-oauth"})
    assert db_doc["google_calendar_tokens"]["access_token"].startswith("gAAAAA")


# ---------------------------------------------------------------------------
# 3. MultiFernet Key Rotation, JWT Revocation on Logout & Account Deletion
# ---------------------------------------------------------------------------
def test_multifernet_rotation_and_jwt_revocation_on_logout() -> None:
    from cryptography.fernet import Fernet
    from app.api.v1 import auth as auth_api
    from app.services import auth as auth_svc

    # Encrypt under HKDF key (explicit CREDENTIAL_ENCRYPTION_KEY unset), then rotate to explicit key
    with patch.dict(os.environ, {"CREDENTIAL_ENCRYPTION_KEY": ""}):
        enc_hkdf = auth_svc.encrypt_secret("refresh-before-rotation")
    new_key = Fernet.generate_key().decode()
    with patch.dict(os.environ, {"CREDENTIAL_ENCRYPTION_KEY": new_key}):
        assert auth_svc.decrypt_secret(enc_hkdf) == "refresh-before-rotation"
        enc_explicit = auth_svc.encrypt_secret("refresh-after-rotation")
        assert auth_svc.decrypt_secret(enc_explicit) == "refresh-after-rotation"

    # JWT revocation on POST /api/v1/auth/logout
    fake_db = _FakeDB()
    fake_db.revoked_tokens = _FullTestCollection([])
    fake_db.users.docs.append({"id": "u-rev", "email": "rev@dressapp.co", "roles": ["user"]})

    app = FastAPI()
    app.include_router(auth_api.router, prefix="/api/v1")

    @app.get("/api/v1/protected")
    async def protected(u: dict = Depends(auth_svc.get_current_user)):
        return {"id": u["id"]}

    client = TestClient(app)
    tok = auth_svc.create_access_token("u-rev", {"email": "rev@dressapp.co"})

    with (
        patch.object(auth_svc, "get_db", return_value=fake_db),
        patch.object(auth_svc, "_fetch_user", new=AsyncMock(return_value=fake_db.users.docs[0])),
    ):
        assert client.get("/api/v1/protected", headers={"Authorization": f"Bearer {tok}"}).status_code == 200
        logout_resp = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {tok}"})
        assert logout_resp.status_code == 200
        # Reusing revoked token must fail 401
        reused = client.get("/api/v1/protected", headers={"Authorization": f"Bearer {tok}"})
        assert reused.status_code == 401
        assert "revoked" in reused.json()["detail"].lower()


@pytest.mark.anyio
async def test_delete_me_revokes_google_tokens_and_cascades() -> None:
    from app.api.v1 import users
    from app.services import auth as auth_svc
    from app.services.calendar_service import calendar_service

    fake_db = _FakeDB()
    fake_db.users = _FullTestCollection([{"id": "u-del", "email": "del@dressapp.co", "roles": ["user"]}])
    fake_db.revoked_tokens = _FullTestCollection([])
    fake_db.shared_outfits = _FullTestCollection([{"id": "so-1", "owner_id": "u-del"}])
    fake_db.funnel_events = _FullTestCollection([{"event": "x", "user_id": "u-del"}])
    fake_db.atzmai_topups = _FullTestCollection([{"id": "tz-1", "user_id": "u-del"}])
    fake_db.ai_credit_purchases = _FullTestCollection([{"id": "cp-1", "user_id": "u-del"}])
    fake_db.closet_items = _FullTestCollection([])
    fake_db.outfits = _FullTestCollection([])
    fake_db.listings = _FullTestCollection([])
    fake_db.suitcases = _FullTestCollection([])
    fake_db.suitcase_archives = _FullTestCollection([])
    fake_db.simulated_notifications = _FullTestCollection([])
    fake_db.user_credits = _FullTestCollection([])
    fake_db.credit_topups = _FullTestCollection([])
    fake_db.stylist_sessions = _FullTestCollection([])
    fake_db.stylist_messages = _FullTestCollection([])
    fake_db.embeddings = _FullTestCollection([])

    app = FastAPI()
    app.include_router(users.router, prefix="/api/v1")
    client = TestClient(app)
    tok = auth_svc.create_access_token("u-del", {"email": "del@dressapp.co"})

    disconnect_mock = AsyncMock(return_value=None)
    with (
        patch.object(users, "get_db", return_value=fake_db),
        patch.object(auth_svc, "get_db", return_value=fake_db),
        patch.object(auth_svc, "_fetch_user", new=AsyncMock(return_value=fake_db.users.docs[0])),
        patch.object(calendar_service, "disconnect_user", new=disconnect_mock),
        patch("app.services.email_service.send_deletion_email", new=AsyncMock(return_value=None)),
    ):
        resp = client.post(
            "/api/v1/users/me/delete",
            json={"oauth_provider": "google"},
            headers={"Authorization": f"Bearer {tok}"},
        )
        assert resp.status_code == 200
        assert resp.json() == {"deleted": True}
        assert disconnect_mock.await_count == 1
        assert len(fake_db.shared_outfits.docs) == 0
        assert len(fake_db.funnel_events.docs) == 0
        assert len(fake_db.atzmai_topups.docs) == 0
        assert len(fake_db.ai_credit_purchases.docs) == 0
        assert len(fake_db.revoked_tokens.docs) == 1


# ---------------------------------------------------------------------------
# 4. Endpoint Auth Lockout, Input Validation, Rate Limiting & FallbackStaticFiles
# ---------------------------------------------------------------------------
def test_analyze_version_requires_admin_and_funnel_event_bounded() -> None:
    from app.api.v1.closet import ingestion
    from app.api.v1 import users
    from app.services.auth import get_current_user

    app = FastAPI()
    app.include_router(ingestion.router, prefix="/api/v1/closet")
    app.include_router(users.router, prefix="/api/v1")
    client = TestClient(app)

    assert client.get("/api/v1/closet/analyze/version").status_code == 401
    app.dependency_overrides[get_current_user] = lambda: {"id": "u1", "roles": ["user"]}
    assert client.get("/api/v1/closet/analyze/version").status_code == 403
    app.dependency_overrides.clear()

    # Funnel event invalid name & oversized metadata
    assert client.post("/api/v1/users/funnel-event", json={"event": "bad event!"}).status_code == 422
    assert (
        client.post(
            "/api/v1/users/funnel-event",
            json={"event": "upload_started", "metadata": {"blob": "A" * 5000}},
        ).status_code
        == 422
    )


def test_rate_limiter_enforces_limits_via_trusted_ip() -> None:
    from app.middleware.rate_limit import RateLimitMiddleware

    app = FastAPI()
    app.state.force_rate_limit = True
    app.add_middleware(RateLimitMiddleware)

    @app.post("/api/v1/users/funnel-event")
    async def funnel():
        return {"ok": True}

    client = TestClient(app)
    # Spoofed leftmost X-Forwarded-For changes must not bypass X-Real-IP quota (20 req/min)
    for i in range(20):
        resp = client.post(
            "/api/v1/users/funnel-event",
            headers={"X-Real-IP": "198.51.100.42", "X-Forwarded-For": f"10.0.0.{i}, 198.51.100.42"},
        )
        assert resp.status_code == 200

    blocked = client.post(
        "/api/v1/users/funnel-event",
        headers={"X-Real-IP": "198.51.100.42", "X-Forwarded-For": "203.0.113.99, 198.51.100.42"},
    )
    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) >= 1


def test_fallback_static_files_does_not_redirect_in_prod(tmp_path: Path) -> None:
    import server as backend_server

    app = FastAPI()
    app.mount("/static", backend_server.FallbackStaticFiles(directory=str(tmp_path)), name="static")
    client = TestClient(app)

    with patch.object(backend_server.settings, "APP_ENV", "production"):
        resp = client.get("/static/uploads/missing.png", follow_redirects=False)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# 5. Static Security & Google Trust Surface Verification
# ---------------------------------------------------------------------------
@pytest.mark.skipif(
    not (ROOT / "deploy" / "Caddyfile").exists(),
    reason="Repo-root deploy/ and apps/web/public/ are outside backend container context",
)
def test_static_trust_and_security_files() -> None:
    caddy = (ROOT / "deploy" / "Caddyfile").read_text(encoding="utf-8")
    assert "upgrade-insecure-requests" in caddy
    assert "script-src 'self' 'unsafe-inline'" not in caddy
    assert "style-src 'self' 'unsafe-inline'" not in caddy
    assert "@blocked_probes" in caddy
    assert "Cross-Origin-Opener-Policy" in caddy

    idx = (ROOT / "apps" / "web" / "public" / "index.html").read_text(encoding="utf-8")
    assert "integrity=\"sha384-" in idx
    assert "https://dressapp.co/privacy" in idx
    assert "<noscript>" in idx

    sec_txt = (ROOT / "apps" / "web" / "public" / ".well-known" / "security.txt").read_text(encoding="utf-8")
    assert "Contact: mailto:dev@dressapp.co" in sec_txt
    assert "Canonical: https://dressapp.co/.well-known/security.txt" in sec_txt

    priv = (ROOT / "apps" / "web" / "public" / "privacy.html").read_text(encoding="utf-8")
    assert "MongoDB Atlas" not in priv
    assert "Hetzner" in priv
    assert "<style>" not in priv
    assert "/legal/legal.css" in priv

    terms = (ROOT / "apps" / "web" / "public" / "terms.html").read_text(encoding="utf-8")
    assert "DressApp Terms of Service" in terms
    assert "/legal/legal.css" in terms

    ext_conn = (ROOT / "apps" / "web" / "src" / "pages" / "ExtensionConnect.jsx").read_text(encoding="utf-8")
    assert "window.opener.postMessage" not in ext_conn

    app_js = (ROOT / "apps" / "web" / "src" / "App.js").read_text(encoding="utf-8")
    assert "event.origin !== window.location.origin" in app_js
