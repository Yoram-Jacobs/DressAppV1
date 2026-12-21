"""Deep Size Chart Analysis module behind injectable SizeChartPorts (ADR-0016).

Fixes two live bugs previously embedded in backend/app/api/v1/sizes.py:
1. Vision-first priority & single heuristic pass: when chart_screenshot_b64 is supplied,
   Vision runs BEFORE the deterministic heuristic fallback (no duplicate loop).
2. Accurate credit charging: 1 credit (operation="size_parse") is charged ONLY when
   a Gemini Vision or Gemini Text call actually runs and returns a parsed result
   (both analyze_size_chart and analyze_product_url). Failed calls and free heuristic
   matches never charge credits.

Model policy: Gemini model is developer-fixed to "gemini-3.6-flash" (users cannot switch).
"""
from __future__ import annotations

import asyncio
import base64
from dataclasses import dataclass
import logging
import re
import time
from typing import Any, Callable

from app.config import settings
from app.services import provider_activity
from app.services.size_chart_matcher import (
    _SYSTEM_PROMPT,
    _build_user_prompt,
    _build_user_text_only_prompt,
    _coerce_response,
    _heuristic_match,
    _html_to_text,
)

try:
    from bs4 import BeautifulSoup  # type: ignore
except Exception:
    BeautifulSoup = None  # type: ignore

try:
    from app.services.gemini_client import GeminiClient  # type: ignore
    _HAS_GEMINI_CLIENT = True
except Exception:  # noqa: BLE001
    GeminiClient = None  # type: ignore
    _HAS_GEMINI_CLIENT = False

log = logging.getLogger(__name__)

DEFAULT_SIZE_CHART_MODEL = "gemini-3.6-flash"
_UNSET: Any = object()

_STORE_DOMAINS: dict[str, str] = {
    "zara.com": "Zara",
    "asos.com": "ASOS",
    "hm.com": "H&M",
    "shein.com": "SHEIN",
    "mango.com": "Mango",
    "uniqlo.com": "Uniqlo",
    "amazon": "Amazon",
    "aliexpress": "AliExpress",
    "farfetch.com": "Farfetch",
    "cos.com": "COS",
    "aritzia.com": "Aritzia",
    "nordstrom.com": "Nordstrom",
    "zalando": "Zalando",
    "boohoo.com": "Boohoo",
    "pullandbear.com": "Pull&Bear",
    "bershka.com": "Bershka",
    "stradivarius.com": "Stradivarius",
    "massimodutti.com": "Massimo Dutti",
    "urbanoutfitters.com": "Urban Outfitters",
}


class InsufficientSizeCreditsError(Exception):
    """Raised when credit charging denies a successful Gemini size-chart analysis."""


def _normalise_result(
    parsed: dict[str, Any],
    *,
    source: str,
    elapsed_ms: int,
    has_measurements: bool,
) -> dict[str, Any]:
    matched = parsed.get("matched_columns") or []
    if isinstance(matched, str):
        matched = [matched]
    matched = [str(x).lower() for x in matched if x]

    alternatives = parsed.get("alternatives") or []
    if not isinstance(alternatives, list):
        alternatives = []
    cleaned_alts = [
        {"size": str(alt["size"]), "fit": str(alt.get("fit") or "alt")}
        for alt in alternatives
        if isinstance(alt, dict) and alt.get("size")
    ]

    raw_warnings = parsed.get("warnings") or []
    if isinstance(raw_warnings, str):
        raw_warnings = [raw_warnings]
    if not isinstance(raw_warnings, list):
        raw_warnings = []
    cleaned_warnings: list[str] = []
    for w in raw_warnings:
        if not w:
            continue
        s = str(w).strip()
        if s and s not in cleaned_warnings:
            cleaned_warnings.append(s[:280])
        if len(cleaned_warnings) >= 4:
            break

    try:
        confidence = float(parsed.get("confidence") or 0.0)
    except (TypeError, ValueError):
        confidence = 0.0
    confidence = max(0.0, min(1.0, confidence))

    return {
        "recommended_size": parsed.get("recommended_size") or None,
        "confidence": confidence,
        "garment_type": parsed.get("garment_type"),
        "size_chart_units": parsed.get("size_chart_units"),
        "matched_columns": matched,
        "reasoning": str(parsed.get("reasoning") or "")[:1200],
        "alternatives": cleaned_alts,
        "warnings": cleaned_warnings,
        "source": source,
        "elapsed_ms": elapsed_ms,
        "has_measurements": has_measurements,
    }


def clean_shared_url(raw_url: str, text: str | None = None) -> str:
    combined = f"{raw_url or ''} {text or ''}".strip()
    match = re.search(r"https?://[^\s\"'<>]+", combined)
    url = match.group(0) if match else (raw_url or "").strip()
    try:
        from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

        parsed = urlparse(url)
        clean_qsl = [
            (k, v)
            for k, v in parse_qsl(parsed.query)
            if not k.lower().startswith("utm_")
            and k.lower() not in ("fbclid", "gclid", "igshid", "ref", "aff_platform")
        ]
        return urlunparse(parsed._replace(query=urlencode(clean_qsl)))
    except Exception:
        return url


def detect_store_name(url: str) -> str:
    from urllib.parse import urlparse

    try:
        host = urlparse(url).netloc.lower()
        for domain, name in _STORE_DOMAINS.items():
            if domain in host:
                return name
        parts = host.replace("www.", "").split(".")
        if parts and parts[0]:
            return parts[0].capitalize()
    except Exception:
        pass
    return "Retailer"


async def default_extract_product_from_url(
    url: str,
    title_hint: str | None = None,
) -> tuple[dict[str, Any], str | None, str | None]:
    """Scrape product metadata, size tables, and chart images from a shared retail URL."""
    from urllib.parse import urljoin, urlparse

    clean_url = clean_shared_url(url)
    store = detect_store_name(clean_url)

    parsed = urlparse(clean_url)
    path_parts = [p for p in parsed.path.split("/") if p and not p.isdigit() and len(p) > 2]
    slug = path_parts[-1] if path_parts else ""
    slug = re.sub(r"\.(html?|php|aspx?)$", "", slug, flags=re.I)
    slug = re.sub(r"[-_]+", " ", slug)
    slug = re.sub(r"\b[pP]?\d+\b", "", slug).strip()
    fallback_title = title_hint or (slug.title() if len(slug) > 3 else f"{store} Item")

    garment_type = None
    slug_lower = (fallback_title + " " + clean_url).lower()
    for kw, gtype in [
        ("shirt", "shirt"), ("t-shirt", "t-shirt"), ("tee", "t-shirt"),
        ("dress", "dress"), ("jacket", "jacket"), ("coat", "coat"),
        ("hoodie", "hoodie"), ("sweater", "sweater"), ("pants", "pants"),
        ("jeans", "jeans"), ("trousers", "pants"), ("shoes", "shoes"),
        ("sneakers", "shoes"), ("boots", "boots"), ("skirt", "skirt"),
        ("shorts", "shorts"), ("blazer", "blazer"),
    ]:
        if kw in slug_lower:
            garment_type = gtype
            break

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) "
            "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1"
        ),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    }

    title = fallback_title
    image_url = None
    price = None
    currency = "$"
    chart_text = None
    chart_image_url = None

    try:
        from app.services.security_validator import safe_fetch_external

        resp = await safe_fetch_external(
            clean_url, timeout=12.0, headers=headers, max_redirects=5, max_bytes=5_000_000
        )
        if resp and resp.status_code < 400 and "text/html" in resp.headers.get("content-type", ""):
            if BeautifulSoup is None:
                raise RuntimeError("beautifulsoup4 unavailable")
            soup = BeautifulSoup(resp.text, "html.parser")

            og_title = soup.find("meta", property="og:title") or soup.find("meta", attrs={"name": "twitter:title"})
            if og_title and og_title.get("content"):
                t_cand = re.sub(r"\s*[\|\-–]\s*.*$", "", og_title["content"].strip()).strip()
                if t_cand:
                    title = t_cand
            elif soup.title and soup.title.string:
                t_cand = re.sub(r"\s*[\|\-–]\s*.*$", "", soup.title.string).strip()
                if t_cand:
                    title = t_cand

            og_img = soup.find("meta", property="og:image") or soup.find("meta", attrs={"name": "twitter:image"})
            if og_img and og_img.get("content"):
                image_url = og_img["content"].strip()
            elif (schema_img := soup.find("link", rel="image_src")):
                image_url = schema_img.get("href")

            og_price = soup.find("meta", property="product:price:amount") or soup.find("meta", property="og:price:amount")
            if og_price and og_price.get("content"):
                price = og_price["content"].strip()
            og_curr = soup.find("meta", property="product:price:currency") or soup.find("meta", property="og:price:currency")
            if og_curr and og_curr.get("content"):
                currency = og_curr["content"].strip()

            size_hints = ["size", "chest", "bust", "waist", "hip", "hips", "length", "insole", "foot"]
            best_table = None
            best_table_score = 0
            for tbl in soup.find_all("table"):
                txt = tbl.get_text(" ", strip=True).lower()
                score = sum(10 for h in size_hints if h in txt)
                if score > best_table_score:
                    best_table_score = score
                    best_table = tbl

            if best_table and best_table_score >= 20:
                rows = [
                    " | ".join(c.get_text(" ", strip=True) for c in tr.find_all(["th", "td"]))
                    for tr in best_table.find_all("tr")
                ]
                chart_text = "\n".join(r for r in rows if r)

            if not chart_text:
                for el in soup.find_all(attrs={"class": re.compile(r"size[-_]?(guide|chart|table|info)", re.I)}):
                    txt = el.get_text("\n", strip=True)
                    if len(txt) > 30 and any(h in txt.lower() for h in size_hints):
                        chart_text = txt[:3000]
                        break

            for img in soup.find_all("img"):
                alt = (img.get("alt") or "").lower()
                src = (img.get("src") or img.get("data-src") or "").lower()
                if ("size" in alt or "size" in src) and ("chart" in alt or "guide" in alt or "chart" in src or "guide" in src):
                    chart_image_url = img.get("src") or img.get("data-src")
                    if chart_image_url and not chart_image_url.startswith("http"):
                        chart_image_url = urljoin(clean_url, chart_image_url)
                    break

            if not garment_type:
                combined_info = f"{title} {soup.find('meta', attrs={'name': 'description'}) or ''}".lower()
                for kw, gtype in [
                    ("shirt", "shirt"), ("t-shirt", "t-shirt"), ("dress", "dress"),
                    ("jacket", "jacket"), ("pants", "pants"), ("jeans", "jeans"),
                    ("shoes", "shoes"), ("boots", "boots"), ("skirt", "skirt"),
                    ("hoodie", "hoodie"), ("coat", "coat"),
                ]:
                    if kw in combined_info:
                        garment_type = gtype
                        break
    except Exception as exc:  # noqa: BLE001
        log.warning("Could not scrape %s: %s", clean_url, exc)

    preview = {
        "url": clean_url,
        "title": title,
        "brand": store,
        "image_url": image_url,
        "price": price,
        "currency": currency,
        "garment_type": garment_type,
        "store": store,
    }
    return preview, chart_text, chart_image_url


async def _default_vision_call(
    *,
    system_prompt: str,
    user_text: str,
    image_b64: str,
    timeout_s: float = 30.0,
    api_key: str | None = None,
    model: str = DEFAULT_SIZE_CHART_MODEL,
) -> str:
    if not _HAS_GEMINI_CLIENT or GeminiClient is None:
        raise RuntimeError("Gemini vision unavailable: google-genai not installed.")
    key = api_key or settings.GEMINI_API_KEY
    if not key:
        raise RuntimeError("Gemini vision unavailable: no GEMINI_API_KEY.")
    client = GeminiClient(api_key=key)
    try:
        image_bytes = base64.b64decode(image_b64)
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(f"size-chart screenshot is not valid base64: {exc}") from exc
    raw = await asyncio.wait_for(
        client.vision(system=system_prompt, user_parts=[user_text, image_bytes], model=model),
        timeout=timeout_s,
    )
    return raw or ""


async def _default_text_call(
    *,
    system_prompt: str,
    user_text: str,
    timeout_s: float = 30.0,
    api_key: str | None = None,
    model: str = DEFAULT_SIZE_CHART_MODEL,
) -> str:
    if not _HAS_GEMINI_CLIENT or GeminiClient is None:
        raise RuntimeError("Gemini text unavailable: google-genai not installed.")
    key = api_key or settings.GEMINI_API_KEY
    if not key:
        raise RuntimeError("Gemini text unavailable: no GEMINI_API_KEY.")
    client = GeminiClient(api_key=key)
    raw = await asyncio.wait_for(
        client.text(
            user_text=user_text,
            system=system_prompt,
            model=model,
            response_mime_type="application/json",
        ),
        timeout=timeout_s,
    )
    return raw or ""


async def _default_charge_credit(user: dict[str, Any]) -> None:
    from app.db.database import get_db
    from app.services.credit_manager import charge_credits

    await charge_credits(get_db(), user, cost=1, operation="size_parse")


def _default_resolve_api_key(user: dict[str, Any]) -> str | None:
    from app.services.auth import resolve_user_gemini_api_key

    return resolve_user_gemini_api_key(user)


@dataclass
class SizeChartPorts:
    """Explicit dependency seam for SizeChartService (mirrors ADR-0012/0014)."""

    vision_fn: Callable[..., Any] | None = None
    text_fn: Callable[..., Any] | None = None
    fetch_product_fn: Callable[..., Any] | None = None
    credit_charger: Callable[..., Any] | None = None
    activity_recorder: Callable[..., Any] | None = None
    api_key_resolver: Callable[[dict[str, Any]], str | None] | None = None
    model: str = DEFAULT_SIZE_CHART_MODEL


def build_default_size_chart_ports(
    *,
    vision_fn: Any = _UNSET,
    text_fn: Any = _UNSET,
    fetch_product_fn: Any = _UNSET,
    credit_charger: Any = _UNSET,
    activity_recorder: Any = _UNSET,
    api_key_resolver: Any = _UNSET,
    model: str = DEFAULT_SIZE_CHART_MODEL,
) -> SizeChartPorts:
    return SizeChartPorts(
        vision_fn=_default_vision_call if vision_fn is _UNSET else vision_fn,
        text_fn=_default_text_call if text_fn is _UNSET else text_fn,
        fetch_product_fn=default_extract_product_from_url if fetch_product_fn is _UNSET else fetch_product_fn,
        credit_charger=_default_charge_credit if credit_charger is _UNSET else credit_charger,
        activity_recorder=provider_activity.record if activity_recorder is _UNSET else activity_recorder,
        api_key_resolver=_default_resolve_api_key if api_key_resolver is _UNSET else api_key_resolver,
        model=model,
    )


def _extract_user_measurements(user: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    raw_bm = user.get("body_measurements") or {}
    measurements: dict[str, Any] = {
        k: v for k, v in raw_bm.items() if v not in (None, "", 0)
    } if isinstance(raw_bm, dict) else {}
    for size_key in ("shirt_size", "pants_size", "shoe_size"):
        if user.get(size_key) and not measurements.get(size_key):
            measurements[size_key] = user[size_key]
    return measurements, bool(measurements)


class SizeChartService:
    """Deep module owning Vision-first size-chart analysis, URL scraping, and accurate billing."""

    def __init__(self, ports: SizeChartPorts | None = None):
        self.ports = ports if ports is not None else build_default_size_chart_ports()

    def _record_activity(self, op_name: str, *, ok: bool, latency_ms: int, error: str | None = None, extra: dict[str, Any] | None = None) -> None:
        if self.ports.activity_recorder is None:
            return
        try:
            self.ports.activity_recorder(op_name, ok=ok, latency_ms=latency_ms, error=error, extra=extra or {})
        except Exception:  # noqa: BLE001
            pass

    def _run_heuristic(
        self,
        candidate_texts: list[str],
        measurements: dict[str, Any],
        garment_type: str | None,
    ) -> dict[str, Any] | None:
        for cand in candidate_texts:
            decided = _heuristic_match(
                chart_text=cand,
                measurements=measurements,
                garment_type=garment_type,
            )
            if decided is not None:
                return decided
        return None

    async def analyze_chart(
        self,
        *,
        user: dict[str, Any],
        chart_screenshot_b64: str | None = None,
        chart_text: str | None = None,
        chart_html: str | None = None,
        garment_type: str | None = None,
        store: str | None = None,
        page_title: str | None = None,
        user_preferred_units: str = "cm",
        language: str | None = None,
    ) -> dict[str, Any]:
        t0 = time.time()
        eff_lang = language or (user or {}).get("preferred_language") or "en"
        measurements, has_measurements = _extract_user_measurements(user)
        user_api_key = self.ports.api_key_resolver(user) if self.ports.api_key_resolver else None
        model = self.ports.model or DEFAULT_SIZE_CHART_MODEL

        text_plain = (chart_text or "").strip()
        text_html = _html_to_text(chart_html or "") if chart_html else ""
        candidate_texts: list[str] = []
        for t in (text_plain, text_html):
            if t and t not in candidate_texts:
                candidate_texts.append(t)

        parsed: dict[str, Any] | None = None
        source = "fallback"
        last_error: str | None = None

        # Priority Rule (ADR-0016):
        # - Screenshot provided -> Vision FIRST, then single heuristic fallback, then text LLM.
        # - No screenshot -> single heuristic pass FIRST, then text LLM.
        if chart_screenshot_b64 and self.ports.vision_fn is not None:
            user_prompt = _build_user_prompt(
                measurements=measurements,
                garment_type=garment_type,
                store=store,
                page_title=page_title,
                user_preferred_units=user_preferred_units,
                chart_text=text_plain or None,
                language=eff_lang,
            )
            t_vision = time.time()
            try:
                raw = await self.ports.vision_fn(
                    system_prompt=_SYSTEM_PROMPT,
                    user_text=user_prompt,
                    image_b64=chart_screenshot_b64,
                    timeout_s=30.0,
                    api_key=user_api_key,
                    model=model,
                )
                parsed = _coerce_response(raw)
                if parsed:
                    source = "gemini"
                else:
                    last_error = "Gemini returned a non-JSON or empty reply; raw preview: " + (raw or "")[:200]
                self._record_activity(
                    "garment-vision",
                    ok=parsed is not None,
                    latency_ms=int((time.time() - t_vision) * 1000),
                    error=None if parsed else "non-JSON or empty Gemini reply",
                    extra={"provider": "gemini", "model": model, "op": "size-chart"},
                )
            except asyncio.TimeoutError:
                last_error = "Gemini vision call timed out (>30 s)."
                self._record_activity(
                    "garment-vision",
                    ok=False,
                    error="timeout",
                    latency_ms=int((time.time() - t_vision) * 1000),
                    extra={"provider": "gemini", "model": model, "op": "size-chart"},
                )
            except Exception as exc:  # noqa: BLE001
                last_error = f"Gemini vision: {str(exc)[:240]}"
                self._record_activity(
                    "garment-vision",
                    ok=False,
                    error=repr(exc)[:240],
                    latency_ms=int((time.time() - t_vision) * 1000),
                    extra={"provider": "gemini", "model": model, "op": "size-chart"},
                )

        # Single deterministic heuristic pass (free)
        if parsed is None and candidate_texts:
            decided = self._run_heuristic(candidate_texts, measurements, garment_type)
            if decided is not None:
                parsed = decided
                source = "heuristic"

        # Text-only Gemini fallback if still unresolved
        if parsed is None and candidate_texts and self.ports.text_fn is not None:
            combined_text = "\n".join(candidate_texts)
            if len(combined_text.strip()) > 5:
                user_prompt = _build_user_text_only_prompt(
                    measurements=measurements,
                    garment_type=garment_type,
                    store=store,
                    page_title=page_title,
                    user_preferred_units=user_preferred_units,
                    chart_text=combined_text,
                    language=eff_lang,
                )
                t_text = time.time()
                try:
                    raw = await self.ports.text_fn(
                        system_prompt=_SYSTEM_PROMPT,
                        user_text=user_prompt,
                        timeout_s=30.0,
                        api_key=user_api_key,
                        model=model,
                    )
                    parsed = _coerce_response(raw)
                    if parsed:
                        source = "gemini-text"
                    self._record_activity(
                        "garment-text",
                        ok=parsed is not None,
                        latency_ms=int((time.time() - t_text) * 1000),
                        extra={"provider": "gemini", "model": model, "op": "size-chart-text"},
                    )
                except Exception as exc:  # noqa: BLE001
                    log.warning("Gemini text-only fallback failed: %r", exc)

        # Accurate credit charging: charge ONLY when a Gemini call succeeded!
        if parsed is not None and source in ("gemini", "gemini-text") and self.ports.credit_charger is not None:
            await self.ports.credit_charger(user)

        if parsed is None:
            reasoning = (
                f"DressApp couldn't read this chart ({last_error}). Please try cropping tightly around the size table."
                if last_error
                else "DressApp couldn't detect a usable size chart. Please upload or crop a clear screenshot of the size table."
            )
            return {
                "recommended_size": None,
                "confidence": 0.0,
                "garment_type": garment_type,
                "size_chart_units": user_preferred_units,
                "matched_columns": [],
                "reasoning": reasoning[:1200],
                "alternatives": [],
                "warnings": [],
                "source": "none",
                "elapsed_ms": int((time.time() - t0) * 1000),
                "has_measurements": has_measurements,
            }

        return _normalise_result(
            parsed,
            source=source,
            elapsed_ms=int((time.time() - t0) * 1000),
            has_measurements=has_measurements,
        )

    async def analyze_url(
        self,
        *,
        user: dict[str, Any],
        url: str,
        title: str | None = None,
        user_preferred_units: str = "cm",
        language: str | None = None,
    ) -> dict[str, Any]:
        t0 = time.time()
        eff_lang = language or (user or {}).get("preferred_language") or "en"
        measurements, has_measurements = _extract_user_measurements(user)
        user_api_key = self.ports.api_key_resolver(user) if self.ports.api_key_resolver else None
        model = self.ports.model or DEFAULT_SIZE_CHART_MODEL

        fetch_fn = self.ports.fetch_product_fn or default_extract_product_from_url
        product, chart_text, _chart_image_url = await fetch_fn(url, title_hint=title)
        if not isinstance(product, dict):
            product = product.model_dump() if hasattr(product, "model_dump") else dict(product)

        parsed: dict[str, Any] | None = None
        source = "none"

        if chart_text:
            parsed = _heuristic_match(
                chart_text=chart_text,
                measurements=measurements,
                garment_type=product.get("garment_type"),
            )
            if parsed:
                source = "heuristic"

        if parsed is None and chart_text and self.ports.text_fn is not None:
            t_text = time.time()
            try:
                user_prompt = _build_user_text_only_prompt(
                    measurements=measurements,
                    garment_type=product.get("garment_type"),
                    store=product.get("store"),
                    page_title=product.get("title"),
                    user_preferred_units=user_preferred_units,
                    chart_text=chart_text,
                    language=eff_lang,
                )
                raw = await self.ports.text_fn(
                    system_prompt=_SYSTEM_PROMPT,
                    user_text=user_prompt,
                    timeout_s=25.0,
                    api_key=user_api_key,
                    model=model,
                )
                parsed = _coerce_response(raw)
                if parsed:
                    source = "gemini-text"
                self._record_activity(
                    "garment-text",
                    ok=parsed is not None,
                    latency_ms=int((time.time() - t_text) * 1000),
                    error=None if parsed else "non-JSON or empty Gemini reply",
                    extra={"provider": "gemini", "model": model, "op": "size-chart-url"},
                )
            except Exception as exc:  # noqa: BLE001
                self._record_activity(
                    "garment-text",
                    ok=False,
                    error=repr(exc)[:240],
                    latency_ms=int((time.time() - t_text) * 1000),
                    extra={"provider": "gemini", "model": model, "op": "size-chart-url"},
                )
                log.warning("Gemini text analysis of URL chart failed: %s", exc)

        # Accurate credit charging: charge ONLY when Gemini Text succeeded
        if parsed is not None and source == "gemini-text" and self.ports.credit_charger is not None:
            await self.ports.credit_charger(user)

        if parsed is not None:
            rec = _normalise_result(
                parsed,
                source=source,
                elapsed_ms=int((time.time() - t0) * 1000),
                has_measurements=has_measurements,
            )
        else:
            rec = {
                "recommended_size": None,
                "confidence": 0.0,
                "garment_type": product.get("garment_type"),
                "size_chart_units": user_preferred_units,
                "matched_columns": [],
                "reasoning": (
                    f"{product.get('brand') or 'Retailer'} size chart was not directly detected in public page markup. "
                    "Snap or upload a screenshot of the size guide below for an exact fit recommendation!"
                ),
                "alternatives": [],
                "warnings": ["Size chart requires manual screenshot or text paste."],
                "source": "none",
                "elapsed_ms": int((time.time() - t0) * 1000),
                "has_measurements": has_measurements,
            }

        return {"product": product, "recommendation": rec}
