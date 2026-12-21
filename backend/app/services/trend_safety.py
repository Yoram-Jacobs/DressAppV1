"""Pure TrendScout Heuristic Shield, URL sanitizer, and ranking (ADR-0031).

Zero I/O, zero LLM/HTTP/Mongo imports — testable directly in isolation.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any
import urllib.parse

BUCKET_SLUG_ALIASES: dict[str, str] = {
    "ss26-runway": "runway",
    "second_hand": "vintage",
    "recycling": "maintenance_repairs",
    "news_flash": "local",
}

DISALLOWED_SHOPPING_DOMAINS = (
    "amazon.", "ebay.", "shein.", "aliexpress.", "asos.com", "temu.com",
    "zara.com", "hm.com", "etsy.com", "target.com", "walmart.com",
    "shopify", "myshopify", "shopisrael.com", "poshmark", "depop", "mercari",
    "farfetch.com", "net-a-porter.com", "ssense.com", "mytheresa.com",
    "nordstrom.com", "macys.com", "bloomingdales.com", "revolve.com",
    "boohoo.com", "prettylittlething.com", "urbanoutfitters.com",
    "mango.com", "pullandbear.com", "bershka.com", "stradivarius.com",
    "massimodutti.com", "cos.com", "gap.com", "shop.", "store.", "cart",
    "checkout", "buy-now",
)


DISALLOWED_SEARCH_DOMAINS = (
    "search.yahoo.com",
    "r.search.yahoo.com",
    "yahoo.com",
    "yahoo.co.jp",
    "google.com",
    "news.google.com",
    "vertexaisearch.cloud.google.com",
    "bing.com",
    "duckduckgo.com",
    "search.brave.com",
    "yandex.com",
    "yandex.ru",
    "baidu.com",
    "ecosia.org",
    "startpage.com",
)


_SEARCH_ENGINE_HOST_RE = re.compile(
    r"(^|\.)(google|yahoo|bing|duckduckgo|yandex|baidu)\.(com|org|net|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$"
)


def _is_search_engine_host(host: str) -> bool:
    """Return True if host belongs to a search engine or search redirect wrapper."""
    if not host:
        return False
    return any(
        host == d or host.endswith("." + d) for d in DISALLOWED_SEARCH_DOMAINS
    ) or bool(_SEARCH_ENGINE_HOST_RE.search(host))


DISALLOWED_PAYWALL_DOMAINS = (
    "voguebusiness.com", "wsj.com", "ft.com", "bloomberg.com",
    "nytimes.com", "businessoffashion.com", "wwd.com",
    "facebook.com", "instagram.com", "twitter.com", "x.com", "tiktok.com",
    "linkedin.com", "pinterest.com",
)


DISALLOWED_URL_PATHS = (
    "/cart", "/checkout", "/collections/", "/products/", "/product/",
    "/buy", "/p/", "/dp/", "/gp/product/", "/shop/", "/store/", "/sale/",
    "/login", "/signin", "/sign-in", "/register", "/auth",
    "/table_of_content", "/table-of-content", "/table_of_contents", "/toc/",
)


_BUCKET_AFFINITY: dict[str, dict[str, float]] = {
    "runway": {
        "designer": 2.0, "stylist": 1.5, "fashion": 1.5, "model": 1.5,
        "editor": 1.0, "creative": 1.0, "luxury": 1.0,
    },
    "street": {
        "student": 1.5, "artist": 1.0, "musician": 1.0, "casual": 1.0,
        "skater": 2.0, "athlete": 1.0,
    },
    "sustainability": {
        "engineer": 1.0, "scientist": 1.5, "teacher": 1.0,
        "sustainability": 2.0, "climate": 2.0, "activist": 2.0,
    },
    "influencers": {
        "marketing": 1.5, "social": 1.5, "content": 1.5, "creator": 2.0,
        "influencer": 2.0, "brand": 1.0,
    },
    "vintage": {
        "thrift": 2.0, "vintage": 2.0, "student": 1.5, "budget": 1.0, "archival": 2.0,
    },
    "maintenance_repairs": {
        "designer": 1.0, "engineer": 1.0, "tailor": 1.5, "diy": 1.5, "repair": 2.0, "mending": 2.0,
    },
    "local": {
        "israel": 2.0, "tel aviv": 2.0, "local": 2.0, "boutique": 1.5,
    },
}


def _extract_json(raw: str) -> dict[str, Any]:
    if not raw:
        return {}
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw, flags=re.S)
    if fenced:
        try:
            return json.loads(fenced.group(1))
        except Exception:  # noqa: BLE001
            pass
    first = raw.find("{")
    last = raw.rfind("}")
    if first != -1 and last != -1 and last > first:
        try:
            return json.loads(raw[first : last + 1])
        except Exception:  # noqa: BLE001
            pass
    try:
        return json.loads(raw)
    except Exception:  # noqa: BLE001
        return {}


def _clean_url(value: Any) -> str | None:
    """Keep only https URLs, unwrap search redirects, and strictly reject shopping, paywalled, or login domains."""
    if not value or not isinstance(value, str):
        return None
    v = value.strip()
    if not v.lower().startswith(("http://", "https://")):
        return None

    # Normalize to https
    if v.lower().startswith("http://"):
        v = "https://" + v[len("http://") :]

    lowered = v.lower()
    if any(bad in lowered for bad in ("example.com", "localhost", "placeholder", "dummy", "s12345678", "12345678")):
        return None

    # Unwrap search redirects (e.g. google.com/url?q=... or url=...)
    if "google.com/url" in lowered:
        parsed = urllib.parse.urlparse(v)
        qs = urllib.parse.parse_qs(parsed.query)
        target = qs.get("url", qs.get("q", []))
        if target:
            v = target[0]
            lowered = v.lower()

    if "r.search.yahoo.com" in lowered and "/ru=" in lowered:
        parsed = urllib.parse.urlparse(v)
        for part in parsed.path.split("/"):
            if part.lower().startswith("ru="):
                v = urllib.parse.unquote(part[3:])
                lowered = v.lower()
                break

    parsed = urllib.parse.urlparse(v)
    host = (parsed.netloc or "").lower()
    path = (parsed.path or "").lower()

    # Reject if hostname has no dot
    if not host or "." not in host:
        return None

    # Reject disallowed shopping domains
    if any(shop in host for shop in DISALLOWED_SHOPPING_DOMAINS):
        return None

    # Reject shop/store subdomains or store prefixes (e.g. shopisrael.com, store.xyz.com, shoptelaviv.com)
    if host.startswith("shop") or host.startswith("store.") or host.startswith("stores.") or host.startswith("buy.") or host.startswith("market."):
        return None

    # Reject search engine result pages and un-unwrapped redirect wrappers
    if _is_search_engine_host(host):
        return None

    # Reject paywall and login/social domains
    if any(pw in host for pw in DISALLOWED_PAYWALL_DOMAINS):
        return None

    # Reject e-commerce cart/checkout/product paths or login/auth paths
    if any(p in path for p in DISALLOWED_URL_PATHS):
        return None

    # Reject root/empty paths — must be deep article link
    clean_path = path.strip("/")
    if not clean_path:
        return None

    return v[:300]


_TOKEN_RE = re.compile(r"[a-z0-9]{3,}")


def _tokens(text: str | None) -> set[str]:
    if not text:
        return set()
    return set(_TOKEN_RE.findall(text.lower()))


def _user_keyword_set(user: dict[str, Any]) -> set[str]:
    """Build the user's relevance keyword set from their profile."""
    parts: list[str] = []
    for key in ("occupation", "first_name", "last_name", "display_name"):
        v = user.get(key)
        if isinstance(v, str):
            parts.append(v)
    sex = user.get("sex") or user.get("gender")
    if isinstance(sex, str):
        if sex == "female":
            parts.append("women womens woman")
        elif sex == "male":
            parts.append("men mens man")
    prof = user.get("professional") or {}
    if isinstance(prof, dict):
        if prof.get("profession"):
            parts.append(str(prof["profession"]))
        biz = prof.get("business") or {}
        if isinstance(biz, dict) and biz.get("description"):
            parts.append(str(biz["description"])[:200])
    home = user.get("home_location") or {}
    addr = user.get("address") or {}
    for source in (home, addr):
        if isinstance(source, dict):
            for k in ("city", "region", "country", "country_code"):
                v = source.get(k)
                if isinstance(v, str):
                    parts.append(v)
    return _tokens(" ".join(parts))


def normalize_country_code(val: str | None) -> str | None:
    """Robustly normalize any country name or code string to a standard 2-letter uppercase ISO code."""
    if not val:
        return None
    cleaned = str(val).strip().upper().rstrip("+")
    if not cleaned:
        return None
    mapping = {
        "ISRAEL": "IL",
        "ישראל": "IL",
        "UNITED STATES": "US",
        "USA": "US",
        "UNITED KINGDOM": "GB",
        "UK": "GB",
        "FRANCE": "FR",
        "GERMANY": "DE",
        "ITALY": "IT",
        "SPAIN": "ES",
        "CANADA": "CA",
        "AUSTRALIA": "AU",
    }
    if cleaned in mapping:
        return mapping[cleaned]
    if len(cleaned) == 2:
        return cleaned
    if "ISRAEL" in cleaned or "ישראל" in cleaned:
        return "IL"
    return cleaned[:2]


def _country_codes(user: dict[str, Any]) -> set[str]:
    """Best-effort country code set for the viewer (upper-case, 2-letter)."""
    out: set[str] = set()
    for source_key in ("home_location", "address"):
        source = user.get(source_key) or {}
        if isinstance(source, dict):
            for k in ("country_code", "country"):
                v = source.get(k)
                if isinstance(v, str) and v.strip():
                    norm = normalize_country_code(v)
                    if norm:
                        out.add(norm)
    return out


def rank_cards_for_user(
    cards: list[dict[str, Any]],
    user: dict[str, Any],
    closet_profile: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Sort cards for the user based on gender match, locality, keywords, closet style, and recency."""
    if not cards:
        return cards
    user_keywords = _user_keyword_set(user)
    user_countries = _country_codes(user)
    raw_sex = user.get("sex") or user.get("gender")
    target_gender = "male" if raw_sex == "male" else "female"

    latest_date = max(((c.get("date") or "") for c in cards), default="")

    def _score(card: dict[str, Any]) -> float:
        score = 0.0

        # Gender ecosystem match (+15 for direct match, -10 for opposite gender)
        card_gender = card.get("gender")
        if card_gender:
            if card_gender == target_gender:
                score += 15.0
            else:
                score -= 10.0

        # Recency boost
        if latest_date and card.get("date") == latest_date:
            score += 10.0

        # Keyword overlap
        text_tokens = _tokens(
            " ".join(
                str(card.get(k, "") or "")
                for k in ("headline", "body", "tag", "source_name")
            )
        )
        overlap = user_keywords & text_tokens
        score += 2.0 * len(overlap)

        # Bucket affinity
        canonical_bucket = BUCKET_SLUG_ALIASES.get(card.get("bucket", ""), card.get("bucket", ""))
        affinity = _BUCKET_AFFINITY.get(canonical_bucket, {})
        for kw, weight in affinity.items():
            if kw in user_keywords:
                score += weight

        # Closet dress code & style matching (+6.0 each)
        if closet_profile:
            dc = (closet_profile.get("lead_dress_code") or "").lower()
            st = (closet_profile.get("effective_style") or "").lower()
            blob_lower = f"{card.get('body', '')} {card.get('headline', '')} {card.get('tag', '')} {card.get('dress_code', '')} {card.get('style', '')}".lower()
            if dc and dc in blob_lower:
                score += 6.0
            if st and st in blob_lower:
                score += 6.0
            for sp in closet_profile.get("social_platforms") or []:
                if str(sp).lower() in blob_lower:
                    score += 3.0

        # Country match
        if user_countries:
            card_country = card.get("country_code")
            if card_country and card_country.upper() in user_countries:
                score += 8.0
            blob = f"{card.get('body', '')} {card.get('headline', '')}".upper()
            if any(cc and cc in blob for cc in user_countries):
                score += 3.0

        return score

    def _sort_key(card: dict[str, Any]) -> tuple:
        d_str = card.get("date") or "0000-00-00"
        d_val = 0
        try:
            d_val = int(d_str.replace("-", ""))
        except ValueError:
            pass
        return (-_score(card), -d_val)

    return sorted(cards, key=_sort_key)

