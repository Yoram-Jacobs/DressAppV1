"""Sliding-window per-IP rate limiting middleware for DressApp API."""
from __future__ import annotations

from collections import deque
import math
import sys
import time
from typing import Callable

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.config import settings
from app.services.security_validator import get_client_ip

_WINDOW_SECONDS = 60.0
_MAX_IP_BUCKETS = 10_000

_EXEMPT_PATHS = frozenset({
    "/health",
    "/api/health",
    "/api/v1/health",
    "/api/v1/sync/stream",
    "/_health",
})


def _resolve_limit(path: str) -> tuple[str, int] | None:
    if path in _EXEMPT_PATHS or not path.startswith("/api"):
        return None
    if path.startswith("/api/v1/auth/"):
        return ("auth", 30)
    if path == "/api/v1/users/funnel-event":
        return ("funnel", 20)
    if path in ("/api/v1/sizes/predict-measurements", "/api/v1/sizes/predict_measurements"):
        return ("predict", 60)
    return ("api", 240)


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Memory-bounded per-IP sliding-window rate limiter using trusted proxy IP headers."""

    def __init__(self, app) -> None:  # noqa: ANN001
        super().__init__(app)
        self._buckets: dict[tuple[str, str], deque[float]] = {}

    def _prune_buckets(self, now: float) -> None:
        cutoff = now - _WINDOW_SECONDS
        stale = [k for k, dq in self._buckets.items() if not dq or dq[-1] < cutoff]
        for k in stale:
            self._buckets.pop(k, None)
        if len(self._buckets) > _MAX_IP_BUCKETS:
            excess = len(self._buckets) - _MAX_IP_BUCKETS
            for k in list(self._buckets.keys())[:excess]:
                self._buckets.pop(k, None)

    async def dispatch(self, request: Request, call_next: Callable):
        force = bool(getattr(request.app.state, "force_rate_limit", False))
        if not force and (settings.APP_ENV == "test" or "pytest" in sys.modules):
            return await call_next(request)

        spec = _resolve_limit(request.url.path)
        if spec is None or request.method.upper() == "OPTIONS":
            return await call_next(request)

        tier, max_requests = spec
        client_ip = get_client_ip(request)
        key = (tier, client_ip)
        now = time.monotonic()
        cutoff = now - _WINDOW_SECONDS

        dq = self._buckets.get(key)
        if dq is None:
            if len(self._buckets) >= _MAX_IP_BUCKETS:
                self._prune_buckets(now)
            dq = deque()
            self._buckets[key] = dq

        while dq and dq[0] <= cutoff:
            dq.popleft()

        if len(dq) >= max_requests:
            retry_after = max(1, math.ceil(_WINDOW_SECONDS - (now - dq[0])))
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please try again shortly."},
                headers={"Retry-After": str(retry_after)},
            )

        dq.append(now)
        return await call_next(request)
