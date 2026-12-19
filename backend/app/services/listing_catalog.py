"""Pure Marketplace Listing Catalog helpers (ADR-0024).

Centralizes category synonym filters, haversine/geo-distance math,
browse-payload sanitization, MongoDB browse query building, geoNear options,
and listing decoration so ``listings.py`` stays a thin HTTP adapter and tests
run with zero FastAPI/Mongo mocks.
"""

from __future__ import annotations

import math
import re
from typing import Any

from app.services.fashion_synonyms import get_search_needles
from app.services.canonical import canonicalize_currency

CATEGORY_SYNONYMS: dict[str, list[str]] = {
    "top": ["top", "tops", "base layer", "base_layer"],
    "base_layer": ["base layer", "base_layer", "top", "tops"],
    "base layer": ["base layer", "base_layer", "top", "tops"],
    "mid_layer": ["mid layer", "mid_layer", "outerwear", "top", "tops"],
    "mid layer": ["mid layer", "mid_layer", "outerwear", "top", "tops"],
    "outer_layer": ["outer layer / shell", "outer layer", "outer_layer", "shell", "outerwear"],
    "outer layer": ["outer layer / shell", "outer layer", "outer_layer", "shell", "outerwear"],
    "outer layer / shell": ["outer layer / shell", "outer layer", "outer_layer", "shell", "outerwear"],
    "shell": ["outer layer / shell", "outer layer", "outer_layer", "shell", "outerwear"],
    "bottom": ["bottom", "bottoms"],
    "outerwear": ["outerwear", "mid layer", "mid_layer", "outer layer / shell", "outer layer", "outer_layer", "shell"],
    "shoes": ["shoes", "footwear"],
    "footwear": ["shoes", "footwear"],
    "accessory": ["accessory", "accessories", "headwear"],
    "accessories": ["accessory", "accessories", "headwear"],
    "headwear": ["accessory", "accessories", "headwear"],
    "dress": ["dress", "dresses", "full body", "full_body", "fullbody", "full-body", "one-piece"],
    "dresses": ["dress", "dresses", "full body", "full_body", "fullbody", "full-body", "one-piece"],
    "full body": ["dress", "dresses", "full body", "full_body", "fullbody", "full-body", "one-piece"],
    "full_body": ["dress", "dresses", "full body", "full_body", "fullbody", "full-body", "one-piece"],
    "fullbody": ["dress", "dresses", "full body", "full_body", "fullbody", "full-body", "one-piece"],
    "underwear": ["underwear"],
}


def build_category_filter(category: str | None) -> dict[str, Any] | None:
    if not category or category.strip().lower() == "all":
        return None
    raw = category.strip().lower()
    lookup_key = raw.replace("_", " ")
    synonyms = CATEGORY_SYNONYMS.get(raw) or CATEGORY_SYNONYMS.get(lookup_key) or [raw]
    pattern = "^(" + "|".join(re.escape(s) for s in synonyms) + ")$"
    return {"$regex": pattern, "$options": "i"}


def haversine_distance(coord1: list[float], coord2: list[float]) -> float:
    """Great-circle distance in km between two [lng, lat] pairs."""
    lon1, lat1 = coord1
    lon2, lat2 = coord2
    radius_km = 6371.0
    dlon = math.radians(lon2 - lon1)
    dlat = math.radians(lat2 - lat1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(dlon / 2) ** 2
    )
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return radius_km * c


def calculate_distance_km(
    listing_loc: dict[str, Any] | None,
    lat: float | None,
    lng: float | None,
) -> float | None:
    if not listing_loc or lat is None or lng is None:
        return None
    try:
        if isinstance(listing_loc, dict):
            if listing_loc.get("type") == "Point" and isinstance(listing_loc.get("coordinates"), list):
                coords = listing_loc["coordinates"]
                if len(coords) >= 2:
                    l_lng, l_lat = coords[0], coords[1]
                    return round(haversine_distance([l_lng, l_lat], [lng, lat]), 1)
            elif listing_loc.get("lat") is not None and listing_loc.get("lng") is not None:
                l_lat = float(listing_loc["lat"])
                l_lng = float(listing_loc["lng"])
                return round(haversine_distance([l_lng, l_lat], [lng, lat]), 1)
    except Exception:  # noqa: BLE001
        pass
    return None


def sanitize_listing_browse_doc(doc: dict[str, Any]) -> dict[str, Any]:
    """Ensure listing payloads are lightweight and memory-safe for mobile and web clients."""
    thumb = doc.get("thumbnail_data_url")
    if isinstance(thumb, str) and len(thumb) > 50000:
        doc["thumbnail_data_url"] = None

    images = doc.get("images")
    if isinstance(images, list):
        safe_images = []
        for img in images:
            if isinstance(img, str) and img.strip():
                if (
                    img.startswith("http://")
                    or img.startswith("https://")
                    or img.startswith("/static/")
                    or img.startswith("/uploads/")
                    or img.startswith("/")
                ):
                    safe_images.append(img)
                elif img.startswith("data:image/") and len(img) <= 5000000:
                    safe_images.append(img)
        doc["images"] = safe_images

    pref = doc.get("preferred_image_view")
    if pref in ("clean", "original"):
        recon_or_clean = (
            doc.get("clean_image_url")
            or doc.get("reconstructed_image_url")
            or doc.get("reconstruct_image_url")
        )
    else:
        recon_or_clean = (
            doc.get("reconstructed_image_url")
            or doc.get("reconstruct_image_url")
            or doc.get("clean_image_url")
        )

    if recon_or_clean:
        doc["thumbnail_data_url"] = recon_or_clean
        images = doc.get("images")
        if not images:
            doc["images"] = [recon_or_clean]
        elif isinstance(images, list) and len(images) > 0 and images[0] != recon_or_clean:
            doc["images"] = [recon_or_clean] + [i for i in images if i != recon_or_clean]
    else:
        best_img = (
            (doc.get("images")[0] if doc.get("images") and len(doc["images"]) > 0 else None)
            or doc.get("thumbnail_data_url")
            or doc.get("image_url")
        )
        if not doc.get("thumbnail_data_url") and best_img:
            doc["thumbnail_data_url"] = best_img
        if not doc.get("images") and best_img:
            doc["images"] = [best_img]

    if isinstance(doc.get("financial_metadata"), dict):
        doc["financial_metadata"]["currency"] = (
            canonicalize_currency(doc["financial_metadata"].get("currency"), default="USD") or "USD"
        )
    if doc.get("currency") is not None:
        doc["currency"] = canonicalize_currency(doc.get("currency"), default="USD") or "USD"

    return doc


def build_listing_browse_query(
    *,
    status: str,
    source: str | None = None,
    category: str | None = None,
    mode: str | None = None,
    seller_id: str | None = None,
    search: str | None = None,
    min_price_cents: int | None = None,
    max_price_cents: int | None = None,
) -> dict[str, Any]:
    """Build the canonical MongoDB filter shared by browse and NDJSON stream routes."""
    query: dict[str, Any] = {"status": status}
    if source:
        query["source"] = source
    cat_filter = build_category_filter(category)
    if cat_filter:
        query["category"] = cat_filter
    if mode:
        query["mode"] = mode
    if seller_id:
        query["seller_id"] = seller_id
    if search:
        needles = get_search_needles(search)
        if needles:
            rgx = "|".join(re.escape(n) for n in needles)
            query["$or"] = [
                {"title": {"$regex": rgx, "$options": "i"}},
                {"description": {"$regex": rgx, "$options": "i"}},
                {"brand": {"$regex": rgx, "$options": "i"}},
                {"category": {"$regex": rgx, "$options": "i"}},
                {"tags": {"$regex": rgx, "$options": "i"}},
                {"cultural_tags": {"$regex": rgx, "$options": "i"}},
            ]
    if min_price_cents is not None:
        query.setdefault("financial_metadata.list_price_cents", {})["$gte"] = min_price_cents
    if max_price_cents is not None:
        query.setdefault("financial_metadata.list_price_cents", {})["$lte"] = max_price_cents
    return query


def build_geo_near_opts(
    query: dict[str, Any],
    lat: float,
    lng: float,
    radius_km: float | None,
) -> dict[str, Any]:
    geo_near_opts: dict[str, Any] = {
        "near": {"type": "Point", "coordinates": [lng, lat]},
        "distanceField": "distance_m",
        "query": query,
        "spherical": True,
    }
    if radius_km:
        geo_near_opts["maxDistance"] = radius_km * 1000
    return geo_near_opts


def decorate_listing_doc(
    doc: dict[str, Any],
    lat: float | None,
    lng: float | None,
    *,
    from_geo_near: bool,
) -> dict[str, Any]:
    """Attach distance_km and sanitize browse fields on a listing doc."""
    if from_geo_near:
        if "distance_m" in doc:
            doc["distance_km"] = round(doc["distance_m"] / 1000, 1)
    elif lat is not None and lng is not None:
        dist = calculate_distance_km(doc.get("location"), lat, lng)
        if dist is not None:
            doc["distance_km"] = dist
    sanitize_listing_browse_doc(doc)
    return doc
