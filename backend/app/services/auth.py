"""Auth utilities: bcrypt password hashing + JWT encode/decode + FastAPI deps.

Exposes:
  * `hash_password`, `verify_password`
  * `create_access_token`, `decode_token`
  * `get_current_user` (FastAPI dependency) + `get_current_user_optional`
  * `dev_bypass_login()` — enabled only when ALLOW_DEV_BYPASS=true
"""
from __future__ import annotations

import base64
import hashlib
import logging
from datetime import datetime, timedelta, timezone
from typing import Any

import os
import uuid
from cryptography.fernet import Fernet, MultiFernet
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
import jwt
import secrets
from fastapi import Depends, Header, HTTPException, Request, status

SESSION_COOKIE_NAME = "dressapp_session"
CSRF_COOKIE_NAME = "dressapp_csrf"
CSRF_HEADER_NAME = "x-csrf-token"


def _issue_csrf_cookie(response: Any) -> str:
    """Mint and attach the non-HttpOnly double-submit CSRF cookie."""
    csrf_token = secrets.token_urlsafe(32)
    max_age = int(settings.JWT_EXPIRES_MIN) * 60
    secure_cookie = not settings.is_dev_or_test
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_token,
        httponly=False,
        secure=secure_cookie,
        samesite="lax",
        path="/",
        max_age=max_age,
    )
    return csrf_token


def attach_session_cookies(response: Any, jwt_token: str) -> str:
    """Attach HttpOnly session cookie + non-HttpOnly CSRF cookie to a browser response."""
    max_age = int(settings.JWT_EXPIRES_MIN) * 60
    secure_cookie = not settings.is_dev_or_test
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=jwt_token,
        httponly=True,
        secure=secure_cookie,
        samesite="lax",
        path="/",
        max_age=max_age,
    )
    return _issue_csrf_cookie(response)


def ensure_csrf_cookie(request: Request, response: Any) -> str | None:
    """Self-heal missing non-HttpOnly CSRF cookie when a valid HttpOnly session cookie exists."""
    if not request.cookies.get(SESSION_COOKIE_NAME):
        return None
    existing = request.cookies.get(CSRF_COOKIE_NAME)
    if existing:
        return existing
    return _issue_csrf_cookie(response)
from passlib.context import CryptContext

from app.config import settings
from app.db.database import get_db

logger = logging.getLogger(__name__)

# bcrypt is forced to version-compatible rounds=12.
_pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")


def hash_password(plain: str) -> str:
    return _pwd.hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return _pwd.verify(plain, hashed)
    except Exception:  # noqa: BLE001
        return False


def create_access_token(subject: str, extra: dict[str, Any] | None = None) -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": subject,
        "jti": str(uuid.uuid4()),
        "iss": "dressapp",
        "aud": "dressapp-api",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.JWT_EXPIRES_MIN)).timestamp()),
    }
    if extra:
        payload.update(extra)
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def decode_token(token: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
            options={"require": ["exp", "sub"], "verify_aud": False},
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token expired") from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token") from exc

    if "aud" in payload and payload.get("aud") != "dressapp-api":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token audience")
    if "iss" in payload and payload.get("iss") != "dressapp":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token issuer")
    return payload


def create_scoped_token(
    subject: str,
    *,
    scope: str,
    expires_minutes: int = 15,
    extra: dict[str, Any] | None = None,
) -> str:
    """Mint a short-lived, scope-restricted JWT (e.g. 'migration_upload')."""
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": subject,
        "scope": scope,
        "jti": str(uuid.uuid4()),
        "iss": "dressapp",
        "aud": "dressapp-api",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=expires_minutes)).timestamp()),
    }
    if extra:
        payload.update(extra)
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


async def is_token_revoked(jti: str | None) -> bool:
    """Check whether a JWT ID (jti) has been explicitly revoked."""
    if not jti:
        return False
    try:
        db = get_db()
        revoked_col = getattr(db, "revoked_tokens", None)
        if revoked_col is None:
            return False
        doc = await revoked_col.find_one({"jti": jti}, {"_id": 0, "jti": 1})
        return bool(doc)
    except Exception as exc:  # noqa: BLE001
        logger.debug("Token revocation check skipped: %s", exc)
        return False


async def revoke_token(token: str | None) -> None:
    """Persist a JWT's jti into revoked_tokens with its expiration for TTL cleanup."""
    if not token:
        return
    try:
        payload = decode_token(token.strip())
    except HTTPException:
        return
    jti = payload.get("jti")
    if not jti:
        return
    exp_ts = payload.get("exp")
    if isinstance(exp_ts, (int, float)):
        expires_at = datetime.fromtimestamp(float(exp_ts), tz=timezone.utc)
    else:
        expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.JWT_EXPIRES_MIN)
    try:
        db = get_db()
        revoked_col = getattr(db, "revoked_tokens", None)
        if revoked_col is None:
            return
        await revoked_col.update_one(
            {"jti": jti},
            {
                "$set": {
                    "jti": jti,
                    "sub": payload.get("sub"),
                    "expires_at": expires_at,
                    "revoked_at": datetime.now(timezone.utc).isoformat(),
                }
            },
            upsert=True,
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to record revoked token jti=%s: %s", jti, exc)


def sanitize_user_doc(user: dict[str, Any] | None) -> dict[str, Any]:
    """Strip sensitive tokens, password hashes, and migration secrets before serializing."""
    if not user or not isinstance(user, dict):
        return {}
    stripped_keys = {"_id", "password_hash", "google_oauth", "google_calendar_tokens"}
    out = {k: v for k, v in user.items() if k not in stripped_keys}
    mig = out.get("migration_details")
    if isinstance(mig, dict):
        mig_clean = {k: v for k, v in mig.items() if k != "credentials"}
        mig_clean["has_credentials"] = bool(mig.get("credentials"))
        out["migration_details"] = mig_clean
    return out


class AuthenticatedUser(dict):
    """Pydantic-backed dict wrapper for authenticated user documents.

    Provides full backward compatibility as a standard Python dictionary
    (allowing `user["id"]`, `user.get("roles")`, `isinstance(user, dict)`,
    and dictionary test mock overrides) while simultaneously providing typed
    attribute access (`user.id`, `user.email`, `user.roles`) and direct access
    to the validated Pydantic model via `user.model`.
    """

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._user_model: User | None = None

    @classmethod
    def from_doc(cls, doc: dict[str, Any] | None) -> AuthenticatedUser | None:
        if doc is None:
            return None
        instance = cls(doc)
        try:
            from app.models.schemas import User
            instance._user_model = User.model_validate(doc)
        except Exception as exc:
            logger.debug("Failed to validate User pydantic model in AuthenticatedUser: %s", exc)
        return instance

    @property
    def model(self) -> User | None:
        return self._user_model

    def __getattr__(self, name: str) -> Any:
        if name in self:
            return self[name]
        if self._user_model is not None and hasattr(self._user_model, name):
            return getattr(self._user_model, name)
        raise AttributeError(f"{type(self).__name__!r} object has no attribute {name!r}")


async def _fetch_user(user_id: str) -> dict[str, Any] | None:
    db = get_db()
    user = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not user:
        return None

    patch: dict[str, Any] = {}
    email = user.get("email")

    # Sync admin role if allowlisted
    admin_roles = apply_admin_role(user.get("roles"), email)
    if set(admin_roles) != set(user.get("roles") or []):
        patch["roles"] = admin_roles
        user["roles"] = admin_roles

    # Sync tester group if allowlisted or flagged
    new_roles, new_sub, tester_mod = apply_tester_group(
        user.get("roles"), email, user.get("subscription")
    )
    if tester_mod:
        patch["roles"] = new_roles
        patch["subscription"] = new_sub
        user["roles"] = new_roles
        user["subscription"] = new_sub

    if patch:
        patch["updated_at"] = datetime.now(timezone.utc).isoformat()
        try:
            await db.users.update_one({"id": user_id}, {"$set": patch})
        except Exception as exc:
            logger.warning("Failed to auto-sync user roles/subscription in _fetch_user: %s", exc)

    return user


async def _authenticate_request(
    request: Request,
    authorization: str | None = None,
    *,
    allowed_scopes: tuple[str, ...] | None = None,
) -> AuthenticatedUser:
    token: str | None = None
    via_cookie = False
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
    elif request is not None:
        cookie_tok = request.cookies.get(SESSION_COOKIE_NAME)
        if cookie_tok:
            token = cookie_tok.strip()
            via_cookie = True

    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing authentication credentials")

    if via_cookie and request is not None and request.method.upper() not in ("GET", "HEAD", "OPTIONS"):
        csrf_cookie = request.cookies.get(CSRF_COOKIE_NAME) or ""
        csrf_header = request.headers.get(CSRF_HEADER_NAME) or ""
        if not csrf_cookie or not csrf_header or not secrets.compare_digest(csrf_cookie, csrf_header):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Missing or invalid CSRF token")

    payload = decode_token(token)
    jti = payload.get("jti")
    if jti and await is_token_revoked(jti):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token has been revoked")
    scope = payload.get("scope")
    if allowed_scopes is None:
        if scope:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "Restricted token scope is not permitted for this endpoint",
            )
    else:
        if scope is not None and scope not in allowed_scopes:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Invalid token scope for endpoint")

    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Malformed token")
    user = await _fetch_user(user_id)
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User not found")
    return AuthenticatedUser.from_doc(user)


async def get_current_user(
    request: Request,
    authorization: str | None = Header(default=None),
) -> AuthenticatedUser:
    return await _authenticate_request(request, authorization, allowed_scopes=None)


async def get_migration_user(
    request: Request,
    authorization: str | None = Header(default=None),
) -> AuthenticatedUser:
    """Authenticate either full session JWT (Bearer or cookie+CSRF) or 'migration_upload'-scoped JWT."""
    return await _authenticate_request(
        request, authorization, allowed_scopes=("migration_upload",)
    )


async def get_current_user_optional(
    request: Request,
    authorization: str | None = Header(default=None),
) -> AuthenticatedUser | None:
    if not authorization and not (request and request.cookies.get(SESSION_COOKIE_NAME)):
        return None
    try:
        return await get_current_user(request, authorization)
    except HTTPException:
        return None


async def require_admin(user: dict = Depends(get_current_user)) -> AuthenticatedUser:
    if "admin" not in (user.get("roles") or []):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admin role required")
    return user if isinstance(user, AuthenticatedUser) else AuthenticatedUser.from_doc(user)


def apply_admin_role(roles: list[str] | None, email: str | None) -> list[str]:
    """Return a roles list with ``admin`` added/removed based on the
    ``ADMIN_EMAILS`` allow-list. Idempotent and safe to call on every
    register / login / Google sign-in.

    * If ``email`` is in ``settings.admin_emails_set`` → ensures ``admin``.
    * Otherwise → preserves the user's other roles untouched. We deliberately
      DO NOT auto-demote here: explicit demotion goes through
      ``scripts/grant_admin.py --revoke`` so a typo in ``.env`` cannot wipe
      out an existing admin.
    """
    base = list(roles or ["user"])
    if "user" not in base:
        base.append("user")
    if email and email.lower() in settings.admin_emails_set and "admin" not in base:
        base.append("admin")
    return base


def apply_tester_group(
    roles: list[str] | None,
    email: str | None,
    subscription: dict[str, Any] | None = None,
) -> tuple[list[str], dict[str, Any], bool]:
    """Ensures users in the tester group (settings.tester_emails_set or with 'tester' role)
    receive the 'tester' role and an active Professional subscription.

    Returns:
        tuple of (updated_roles, updated_subscription, was_modified)
    """
    base_roles = list(roles or ["user"])
    if "user" not in base_roles:
        base_roles.append("user")
    email_clean = (email or "").strip().lower()
    is_tester = email_clean in settings.tester_emails_set or "tester" in base_roles

    if not is_tester:
        return base_roles, subscription or {}, False

    modified = False
    if "tester" not in base_roles:
        base_roles.append("tester")
        modified = True

    sub = dict(subscription or {})
    if not sub.get("is_active") or sub.get("tier") != "professional" or not sub.get("is_tester"):
        sub["is_active"] = True
        sub["tier"] = "professional"
        sub["plan_type"] = sub.get("plan_type") if sub.get("plan_type") in ["monthly", "yearly"] else "tester"
        sub["is_tester"] = True
        modified = True

    return base_roles, sub, modified


def _hkdf_fernet() -> Fernet:
    derived = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=b"dressapp-field-enc-v1",
        info=b"dressapp-api-keys",
    ).derive(settings.JWT_SECRET.encode())
    return Fernet(base64.urlsafe_b64encode(derived))


def _primary_fernet() -> Fernet:
    explicit = (os.environ.get("CREDENTIAL_ENCRYPTION_KEY") or "").strip()
    if explicit:
        return Fernet(explicit.encode())
    return _hkdf_fernet()


def _legacy_fernet() -> Fernet:
    key = hashlib.sha256(settings.JWT_SECRET.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def _get_api_key_cipher() -> MultiFernet:
    explicit = (os.environ.get("CREDENTIAL_ENCRYPTION_KEY") or "").strip()
    if explicit:
        return MultiFernet([Fernet(explicit.encode()), _hkdf_fernet(), _legacy_fernet()])
    return MultiFernet([_hkdf_fernet(), _legacy_fernet()])


def encrypt_api_key(plain_key: str) -> str:
    return _primary_fernet().encrypt(plain_key.encode()).decode()


def decrypt_api_key(encrypted_key: str) -> str | None:
    if not encrypted_key:
        return None
    cleaned = encrypted_key.strip()
    # If the key is already a plain API key (e.g. standard Google 'AIza...' or not Fernet formatted)
    if not cleaned.startswith("gAAAAA"):
        return cleaned
    try:
        cipher = _get_api_key_cipher()
        res = cipher.decrypt(cleaned.encode()).decode()
        # Handle cases where key was accidentally encrypted multiple times
        while res and res.startswith("gAAAAA"):
            try:
                res = cipher.decrypt(res.encode()).decode()
            except Exception:
                return None
        return res
    except Exception as exc:
        logger.warning("Failed to decrypt API key via Fernet: %s", exc)
        # Never return raw Fernet ciphertext as a usable API key.
        return None


def encrypt_secret(plain: str) -> str:
    """Encrypt an OAuth token or secret credential at rest."""
    return encrypt_api_key(plain)


def decrypt_secret(value: str | None) -> str | None:
    """Decrypt an OAuth token or secret credential (transparently handles legacy plaintext)."""
    if not value or not isinstance(value, str):
        return None
    return decrypt_api_key(value)


def resolve_user_gemini_api_key(user: dict[str, Any] | None = None) -> str | None:
    """Resolve the active Google Gemini API key for a request.

    Priority:
    1. Tester user's explicit custom key (via ``resolve_user_custom_gemini_api_key``)
    2. Server environment fallback: ``settings.GEMINI_API_KEY`` or ``settings.GOOGLE_API_KEY``
    """
    custom_key = resolve_user_custom_gemini_api_key(user)
    if custom_key:
        return custom_key

    # Fallback to server environment key
    return (
        settings.GEMINI_API_KEY
        or os.environ.get("GEMINI_API_KEY")
        or os.environ.get("GOOGLE_API_KEY")
        or None
    )


def resolve_user_gemini_model(user: dict[str, Any] | None = None) -> str:
    """Resolve the active Gemini multimodal model for a user based on subscription tier.
    - Tester group: respects user.ai_configuration.selected_model (normalizing deprecated 3.5-flash/pro).
    - Manager / Professional: defaults to settings.DEFAULT_STYLIST_MODEL ('gemini-3.5-flash-lite').
    - Free tier: defaults to settings.FREE_STYLIST_MODEL ('gemini-2.5-flash-lite').
    """
    default_model = getattr(settings, "DEFAULT_STYLIST_MODEL", "gemini-3.5-flash-lite") or "gemini-3.5-flash-lite"
    free_model = getattr(settings, "FREE_STYLIST_MODEL", "gemini-3.5-flash-lite") or "gemini-3.5-flash-lite"
    if user and isinstance(user, dict):
        if is_tester_user(user):
            ai_config = user.get("ai_configuration") or {}
            selected = ai_config.get("selected_model")
            if selected and isinstance(selected, str) and selected.strip():
                selected = selected.strip()
                if selected in (
                    "gemini-3.5-flash", "gemini-3.5-pro", "gemini-pro", "models/gemini-3.5-pro",
                    "gemini-2.5-flash", "models/gemini-2.5-flash", "gemini-2.5-flash-lite", "models/gemini-2.5-flash-lite",
                ):
                    return "gemini-3.5-flash-lite"
                if selected in ("Eyes v1", "gemma", "dressapp", "gemma-4-E4B-it-Q3_K_M.gguf"):
                    return default_model
                return selected
            return default_model
        if is_paid_tier_user(user):
            return default_model
        return free_model
    return default_model


def is_tester_user(user: Any) -> bool:
    """Return True if user has tester status via email, roles, or subscription."""
    if not user:
        return False
    u = user.model_dump() if hasattr(user, "model_dump") else user
    if not isinstance(u, dict):
        return False
    email = (u.get("email") or "").strip().lower()
    if email and email in settings.tester_emails_set:
        return True
    roles = u.get("roles") or []
    if "tester" in roles:
        return True
    sub = u.get("subscription") or {}
    if sub.get("is_tester") or sub.get("plan_type") == "tester":
        return True
    return False


def is_paid_tier_user(user: Any) -> bool:
    """Return True if user has an active Manager or Professional subscription (or admin role)."""
    if not user:
        return False
    u = user.model_dump() if hasattr(user, "model_dump") else user
    if not isinstance(u, dict):
        return False
    roles = u.get("roles") or []
    if "admin" in roles:
        return True
    sub = u.get("subscription") or {}
    if isinstance(sub, dict):
        is_active = bool(sub.get("is_active"))
        tier = str(sub.get("tier") or "").strip().lower()
        plan_type = str(sub.get("plan_type") or "").strip().lower()
        if is_active and plan_type != "free" and tier in ("manager", "pro", "professional", "business"):
            return True
    sub_tier = str(u.get("subscription_tier") or "").strip().lower()
    if sub_tier in ("manager", "pro", "professional", "business"):
        return True
    return False


def resolve_user_custom_key(user: dict[str, Any] | None, provider: str) -> str | None:
    """Resolve a custom decrypted API key for a given provider (Tester group only), or None."""
    if not user or not isinstance(user, dict) or not is_tester_user(user):
        return None
    ai_config = user.get("ai_configuration") or {}
    custom_keys = ai_config.get("custom_keys") or {}
    candidate = custom_keys.get(provider)
    if candidate and isinstance(candidate, str) and candidate.strip():
        return decrypt_api_key(candidate)
    return None


def resolve_user_ai_provider(user: dict[str, Any] | None) -> str:
    """Resolve the AI provider for a user.
    - Tester group: respects user.ai_configuration.selected_provider (defaults to 'dressapp').
    - Manager / Professional: defaults to 'gemini' (Hybrid Gemini 3.5 Flash-Lite + 2.5 Flash).
    - Free: defaults to 'gemini' (Gemini 2.5 Flash-Lite primary with on-premises Eyes quota fallback).
    """
    if user and isinstance(user, dict):
        if is_tester_user(user):
            ai_config = user.get("ai_configuration") or {}
            provider = ai_config.get("selected_provider")
            if provider and isinstance(provider, str) and provider.strip():
                return provider.strip().lower()
            return "dressapp"
        return "gemini"
    return "gemini"


def resolve_user_ai_model(user: dict[str, Any] | None) -> str:
    """Resolve the active AI model for a user.
    - Tester group: respects user.ai_configuration.selected_model (defaults to 'Eyes v1').
    - Manager / Professional: defaults to 'gemini-3.5-flash-lite'.
    - Free: defaults to 'gemini-2.5-flash-lite'.
    """
    if user and isinstance(user, dict):
        if is_tester_user(user):
            ai_config = user.get("ai_configuration") or {}
            selected = ai_config.get("selected_model")
            if selected and isinstance(selected, str) and selected.strip():
                return selected.strip()
            return "Eyes v1"
        if is_paid_tier_user(user):
            return getattr(settings, "DEFAULT_STYLIST_MODEL", "gemini-3.5-flash-lite") or "gemini-3.5-flash-lite"
        return getattr(settings, "FREE_STYLIST_MODEL", "gemini-3.5-flash-lite") or "gemini-3.5-flash-lite"
    return getattr(settings, "FREE_STYLIST_MODEL", "gemini-3.5-flash-lite") or "gemini-3.5-flash-lite"


def resolve_user_custom_gemini_api_key(user: dict[str, Any] | None = None) -> str | None:
    """Resolve ONLY tester-provided Google Gemini custom key (without server fallback)."""
    if user and isinstance(user, dict) and is_tester_user(user):
        ai_config = user.get("ai_configuration") or {}
        custom_keys = ai_config.get("custom_keys") or {}
        api_keys = ai_config.get("api_keys") or {}
        candidate = (
            custom_keys.get("google_ai")
            or custom_keys.get("gemini")
            or api_keys.get("google_ai")
            or api_keys.get("gemini")
            or ai_config.get("google_ai_key")
            or ai_config.get("api_key")
        )
        if candidate and isinstance(candidate, str) and candidate.strip():
            decrypted = decrypt_api_key(candidate)
            if decrypted:
                return decrypted
    return None


def user_has_custom_api_key(user: dict[str, Any] | None = None) -> bool:
    """Return True if a tester user has configured any active custom third-party API key."""
    if not user or not isinstance(user, dict) or not is_tester_user(user):
        return False
    ai_config = user.get("ai_configuration") or {}
    custom_keys = ai_config.get("custom_keys") or {}
    api_keys = ai_config.get("api_keys") or {}
    merged = {**custom_keys, **api_keys}
    for val in merged.values():
        if isinstance(val, str) and val.strip():
            return True
    if ai_config.get("google_ai_key") or ai_config.get("api_key"):
        return True
    return False


def resolve_effective_provider(
    user: Any = None,
    force_provider: str | None = None,
) -> str:
    """Resolve the effective AI provider for a workflow.

    Priority:
    1. Explicit `force_provider` parameter (e.g. 'gemma' or 'gemini').
    2. Tester group user setting: if a tester member selects DressApp / Eyes v1 ('dressapp',
       'eyes', 'gemma'), force switching to 'gemma' so they test the on-prem Gemma-4-E4B model.
       If they select 'google_ai' / 'gemini', route to 'gemini'.
    3. Manager / Professional user: defaults to DressApp's cloud Eyes ('gemini').
    4. Free user: defaults to DressApp's on-premises Eyes model ('gemma').
    5. Unauthenticated background task (user=None): returns empty string so caller
       falls back to the global platform provider.
    """
    if force_provider:
        return force_provider.lower().strip()

    if user:
        if is_tester_user(user):
            u = user.model_dump() if hasattr(user, "model_dump") else user
            if isinstance(u, dict):
                ai_config = u.get("ai_configuration") or {}
                sel_provider = (ai_config.get("selected_provider") or "").strip().lower()
                sel_model = (ai_config.get("selected_model") or "").strip()

                if sel_provider in ("dressapp", "eyes", "gemma") or sel_model in (
                    "Eyes v1",
                    "gemma",
                    "gemma-4-E4B-it-Q3_K_M.gguf",
                ):
                    return "gemma"
                if sel_provider in ("google_ai", "gemini"):
                    return "gemini"
                if sel_provider:
                    return sel_provider
            return ""

        if is_paid_tier_user(user):
            return "gemini"

        return "gemini"

    return ""



