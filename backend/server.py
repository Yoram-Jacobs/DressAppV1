"""DressApp FastAPI entrypoint.

Backend scaffold is split across `/app/backend/app/*`. This file only wires
the top-level FastAPI instance, CORS, MongoDB startup/shutdown, and the
`/api/v1` router. Business logic lives in `app/services/*` and route
handlers in `app/api/v1/*`.
"""
from __future__ import annotations

import logging
import os
import sys
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import mimetypes
from pathlib import Path
from typing import List

from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI
from fastapi.staticfiles import StaticFiles
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.cors import CORSMiddleware

# Ensure accurate MIME types for StaticFiles (critical for mobile WebP/AVIF decoding)
mimetypes.init()
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/avif", ".avif")
mimetypes.add_type("image/png", ".png")
mimetypes.add_type("image/jpeg", ".jpg")
mimetypes.add_type("image/jpeg", ".jpeg")

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

# Make `app` package importable regardless of launch directory
sys.path.insert(0, str(ROOT_DIR))

from app.api.v1.router import api_v1_router  # noqa: E402
from app.config import settings  # noqa: E402
from app.db.database import close as close_db, ensure_indexes, get_client, get_db  # noqa: E402
from app.middleware.rate_limit import RateLimitMiddleware  # noqa: E402
from app.services.auth import require_admin  # noqa: E402
from app.services.scheduler import shutdown_scheduler, start_scheduler  # noqa: E402
from app.services.warmup import warmup_models  # noqa: E402

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("dressapp")

@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        # Use Motor client from app.db so indexes live on the shared client
        _ = get_client()
        await ensure_indexes()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Index bootstrap skipped: %s", exc)
    try:
        start_scheduler()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Scheduler start skipped: %s", exc)
    try:
        from app.services.eyes_override import get_active_provider
        await get_active_provider()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Eyes override warmup skipped: %s", exc)
    try:
        from app.services.fashion_rules_rag import sync_rules_to_db
        await sync_rules_to_db(get_db())
    except Exception as exc:  # noqa: BLE001
        logger.warning("Fashion rules sync skipped: %s", exc)
    # Patch M13 (May 2026) — Fire-and-forget warmup of SegFormer + rembg
    # + FashionCLIP so the FIRST user upload doesn't pay the cumulative
    # cold-init tax. NEVER awaited inline so readiness probes return fast.
    try:
        import asyncio as _asyncio
        _asyncio.create_task(warmup_models())
    except Exception as exc:  # noqa: BLE001
        logger.warning("Model warmup task not scheduled: %s", exc)
    try:
        yield
    finally:
        try:
            shutdown_scheduler()
        except Exception:  # noqa: BLE001
            pass
        await close_db()


_docs_enabled = not settings.is_prod_like
app = FastAPI(
    title="DressApp API",
    version="0.1.0",
    lifespan=lifespan,
    docs_url="/docs" if _docs_enabled else None,
    redoc_url="/redoc" if _docs_enabled else None,
    openapi_url="/openapi.json" if _docs_enabled else None,
)
api_router = APIRouter(prefix="/api")


class StatusCheck(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_name: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class StatusCheckCreate(BaseModel):
    client_name: str = Field(..., min_length=1, max_length=120)


@api_router.get("/")
async def root() -> dict:
    payload: dict = {"message": "DressApp API is live"}
    if not settings.is_prod_like:
        payload["docs"] = "/docs"
    return payload


@app.api_route("/health", methods=["GET", "HEAD"])
@api_router.api_route("/health", methods=["GET", "HEAD"])
async def health_check() -> dict:
    """Fast health probe checking database connectivity and API status."""
    db_ok = False
    try:
        await get_db().command("ping")
        db_ok = True
    except Exception as exc:  # noqa: BLE001
        logger.warning("Health ping failed: %s", exc)

    return {
        "status": "ok" if db_ok else "degraded",
        "database": "connected" if db_ok else "disconnected",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "service": "dressapp-api",
    }


@api_router.post("/status", response_model=StatusCheck)
async def create_status_check(
    input: StatusCheckCreate,
    _admin: dict = Depends(require_admin),
) -> StatusCheck:
    status_obj = StatusCheck(**input.model_dump())
    doc = status_obj.model_dump()
    doc["timestamp"] = doc["timestamp"].isoformat()
    await get_db().status_checks.insert_one(doc)
    return status_obj


@api_router.get("/status", response_model=List[StatusCheck])
async def get_status_checks(
    _admin: dict = Depends(require_admin),
) -> List[StatusCheck]:
    checks = await get_db().status_checks.find({}, {"_id": 0}).to_list(100)
    for check in checks:
        if isinstance(check.get("timestamp"), str):
            check["timestamp"] = datetime.fromisoformat(check["timestamp"])
    return checks


# Mount the v1 router under /api/v1
api_router.include_router(api_v1_router)
app.include_router(api_router)

# Mount /static to serve static uploads (with automatic cloud fallback in development)
static_dir = ROOT_DIR / "static"
static_dir.mkdir(parents=True, exist_ok=True)

from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.responses import RedirectResponse

class FallbackStaticFiles(StaticFiles):
    async def get_response(self, path: str, scope):
        norm_path = path.replace("\\", "/").lstrip("/")
        try:
            resp = await super().get_response(path, scope)
            if (
                settings.is_dev_or_test
                and resp.status_code == 404
                and (norm_path.startswith("uploads/") or norm_path.startswith("items/"))
            ):
                clean_path = norm_path if norm_path.startswith("uploads/") else f"uploads/{norm_path}"
                return RedirectResponse(f"https://dressapp.co/static/{clean_path}", status_code=307)
            return resp
        except (StarletteHTTPException, Exception) as exc:
            status = getattr(exc, "status_code", 404)
            if (
                settings.is_dev_or_test
                and status == 404
                and (norm_path.startswith("uploads/") or norm_path.startswith("items/"))
            ):
                clean_path = norm_path if norm_path.startswith("uploads/") else f"uploads/{norm_path}"
                return RedirectResponse(f"https://dressapp.co/static/{clean_path}", status_code=307)
            raise

app.mount("/static", FallbackStaticFiles(directory=str(static_dir)), name="static")

# Mount /wiki to serve documentation
wiki_dir = ROOT_DIR.parent / "wiki"
if wiki_dir.exists():
    app.mount("/wiki", StaticFiles(directory=str(wiki_dir)), name="wiki")

# Production & development CORS origins (unified with settings.CORS_ORIGINS, no wildcard)
_allowed_origins = [
    o.strip()
    for o in (settings.CORS_ORIGINS or "").split(",")
    if o.strip() and o.strip() != "*"
]
if settings.is_dev_or_test:
    for dev_origin in ("http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:8081"):
        if dev_origin not in _allowed_origins:
            _allowed_origins.append(dev_origin)

app.add_middleware(RateLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=_allowed_origins,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-Requested-With", "Origin", "X-CSRF-Token"],
)

