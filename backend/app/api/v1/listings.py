"""Listings CRUD + fee preview."""
from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.services.canonical import canonicalize_category, canonicalize_currency
from app.services.upload_manager import UploadManager

from app.db.database import get_db
from app.models.schemas import (
    Condition,
    FinancialMetadata,
    Listing,
    ListingMode,
    ListingSource,
    ListingStatus,
)
from app.services import repos
from app.services.auth import get_current_user, get_current_user_optional
from app.services.fashion_clip import fashion_clip_service
from app.services.fashion_synonyms import get_search_needles
from app.services.fees import compute_fees
from app.services.fit_matching import compute_listing_fit_match
import math
import re

from app.services.listing_catalog import (
    CATEGORY_SYNONYMS as _CATEGORY_SYNONYMS,
    build_category_filter as _build_category_filter,
    build_geo_near_opts as _build_geo_near_opts,
    build_listing_browse_query as _build_listing_browse_query,
    calculate_distance_km,
    decorate_listing_doc as _decorate_listing_doc,
    haversine_distance,
    sanitize_listing_browse_doc as _sanitize_listing_browse_doc,
)


logger = logging.getLogger(__name__)
router = APIRouter(prefix="/listings", tags=["listings"])


class CreateListingIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    closet_item_id: str | None = None
    source: ListingSource = "Shared"
    mode: ListingMode = "sell"
    title: str
    description: str | None = None
    notes: str | None = None
    category: str
    gender: str | None = None
    size: str | None = None
    condition: Condition = "good"
    images: list[str] = Field(default_factory=list)
    location: dict[str, Any] | None = None
    ships_to: list[str] = Field(default_factory=list)
    list_price_cents: int = Field(ge=0)
    currency: str = "USD"
    tags: list[str] = Field(default_factory=list)
    cultural_tags: list[str] = Field(default_factory=list)
    # Wave 3 — optional shipping fee attached to this listing. 0 means
    # "free / local pickup only". Capped nowhere on the backend;
    # product copy nudges users toward 0 for donations.
    shipping_fee_cents: int = Field(default=0, ge=0)
    # Whether the garment fits the seller's own body measurements.
    # Sellers can disable this when listing gifts or ill-fitting items.
    fits_seller_body: bool = True

    @field_validator("category", mode="before")
    @classmethod
    def _normalize_category(cls, v: Any) -> str:
        return canonicalize_category(v, default="Top") or "Top"

    @field_validator("currency", mode="before")
    @classmethod
    def _normalize_currency(cls, v: Any) -> str:
        return canonicalize_currency(v, default="USD") or "USD"


class UpdateListingIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source: ListingSource | None = None
    mode: ListingMode | None = None
    title: str | None = None
    description: str | None = None
    notes: str | None = None
    category: str | None = None
    gender: str | None = None
    size: str | None = None
    condition: Condition | None = None
    tags: list[str] | None = None
    cultural_tags: list[str] | None = None
    images: list[str] | None = None
    location: dict[str, Any] | None = None
    ships_to: list[str] | None = None
    list_price_cents: int | None = None
    currency: str | None = None
    shipping_fee_cents: int | None = Field(default=None, ge=0)
    fits_seller_body: bool | None = None
    status: ListingStatus | None = None

    @field_validator("category", mode="before")
    @classmethod
    def _normalize_optional_category(cls, v: Any) -> str | None:
        if v is None:
            return None
        return canonicalize_category(v)

    @field_validator("currency", mode="before")
    @classmethod
    def _normalize_optional_currency(cls, v: Any) -> str | None:
        if v is None:
            return None
        return canonicalize_currency(v)


@router.get("/fee-preview")
async def fee_preview(
    list_price_cents: int = Query(ge=0),
) -> dict[str, Any]:
    return compute_fees(list_price_cents).to_dict()


@router.post("", status_code=201)
async def create_listing(
    payload: CreateListingIn,
    response: Response,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    sub = user.get("subscription") or {}
    is_active = sub.get("is_active", False)
    plan_type = sub.get("plan_type", "free")
    tier = sub.get("tier", "free")
    
    user_tier = "free"
    if is_active and plan_type != "free":
        if tier in ["pro", "manager"]:
            user_tier = "manager"
        elif tier in ["business", "professional"]:
            user_tier = "professional"
            
    if user_tier == "free" and payload.mode in ["sell", "rent"]:
        raise HTTPException(
            status_code=403,
            detail="Selling or renting items is not allowed on the Free plan. Please upgrade to Manager or Professional to sell or rent."
        )

    db = get_db()
    # If linking to a closet item, ensure ownership and mark it Shared/Retail.
    closet_item = None
    if payload.closet_item_id:
        closet_item = await repos.find_one(
            db.closet_items,
            {"id": payload.closet_item_id, "user_id": user["id"]},
        )
        if not closet_item:
            raise HTTPException(404, "Linked closet item not found")
        item_tags = [str(t).strip().lower() for t in (closet_item.get("tags") or [])]
        if closet_item.get("is_starter_capsule") or "starter_capsule" in item_tags:
            raise HTTPException(
                status_code=400,
                detail="Please replace the Starter Basic catalog photo with your own real photo before listing on the Marketplace.",
            )

    fees = compute_fees(payload.list_price_cents)
    financial = FinancialMetadata(
        list_price_cents=payload.list_price_cents,
        currency=payload.currency,
        platform_fee_percent=fees.platform_fee_percent,
        estimated_seller_net_cents=fees.seller_net_cents,
    )

    # Derive/merge listing images and item-group metadata from the linked closet item.
    # Even when the client sends a single cover image, always preserve group siblings
    # (back/side angles or set members) on the marketplace listing.
    images = list(payload.images or [])
    group_items_snapshot: list[dict[str, Any]] = []
    if closet_item:
        from app.services.marketplace_sync import collect_group_members

        g_imgs, group_items_snapshot = await collect_group_members(db, closet_item, user["id"])
        for url in g_imgs:
            if isinstance(url, str) and url and url not in images:
                images.append(url)


    # Default to seller's home location if not provided
    location = payload.location
    if not location and user.get("home_location"):
        home = user["home_location"]
        lat_coord = home.get("lat")
        lng_coord = home.get("lng")
        if lat_coord is not None and lng_coord is not None:
            location = {
                "type": "Point",
                "coordinates": [float(lng_coord), float(lat_coord)],
                "city": home.get("city"),
                "country": home.get("country"),
                "region": home.get("region"),
            }

    clean_img = (closet_item or {}).get("clean_image_url") if closet_item else None
    reconstructed_img = (closet_item or {}).get("reconstructed_image_url") if closet_item else None
    thumb_img = (closet_item or {}).get("thumbnail_data_url") if closet_item else (images[0] if images else None)

    # Offload any inline data:image/* photos to UploadManager to keep MongoDB listing docs lean.
    offloaded_images: list[str] = []
    for img_val in images:
        if isinstance(img_val, str) and img_val.startswith("data:image/"):
            offloaded_images.append(await UploadManager.upload_data_url(img_val))
        else:
            offloaded_images.append(img_val)
    images = offloaded_images
    if isinstance(clean_img, str) and clean_img.startswith("data:image/"):
        clean_img = await UploadManager.upload_data_url(clean_img)
    if isinstance(reconstructed_img, str) and reconstructed_img.startswith("data:image/"):
        reconstructed_img = await UploadManager.upload_data_url(reconstructed_img)
    if isinstance(thumb_img, str) and thumb_img.startswith("data:image/") and len(thumb_img) > 15_000:
        thumb_img = images[0] if images else await UploadManager.upload_data_url(thumb_img)

    tags = list(payload.tags or [])
    cultural_tags = list(payload.cultural_tags or [])
    brand = None
    color = None
    gender = payload.gender
    if closet_item:
        if not tags and closet_item.get("tags"):
            tags = list(closet_item.get("tags") or [])
        if not cultural_tags and closet_item.get("cultural_tags"):
            cultural_tags = list(closet_item.get("cultural_tags") or [])
        brand = closet_item.get("brand")
        color = closet_item.get("color")
        if not gender:
            gender = closet_item.get("gender")

    listing = Listing(
        closet_item_id=payload.closet_item_id,
        seller_id=user["id"],
        source=payload.source,
        mode=payload.mode,
        title=payload.title,
        description=payload.description,
        notes=payload.notes if "notes" in payload.model_fields_set else (closet_item or {}).get("notes"),
        category=payload.category,
        sub_category=(closet_item or {}).get("sub_category") or (closet_item or {}).get("subcategory"),
        item_type=(closet_item or {}).get("item_type"),
        sleeve_length=(closet_item or {}).get("sleeve_length"),
        footwear_anatomy=(closet_item or {}).get("footwear_anatomy"),
        garment_anatomy=(closet_item or {}).get("garment_anatomy"),
        group_id=(closet_item or {}).get("group_id"),
        group_role=(closet_item or {}).get("group_role"),
        group_items=group_items_snapshot,
        brand=brand,
        color=color,
        gender=gender,
        size=payload.size,
        condition=payload.condition,
        tags=tags,
        cultural_tags=cultural_tags,
        images=images,
        clean_image_url=clean_img,
        reconstructed_image_url=reconstructed_img,
        thumbnail_data_url=thumb_img,
        location=location,
        ships_to=payload.ships_to,
        financial_metadata=financial,
        shipping_fee_cents=payload.shipping_fee_cents,
        fits_seller_body=False if payload.source == "Brand" else payload.fits_seller_body,
    )

    existing_listing = None
    if payload.closet_item_id:
        existing_listing = await repos.find_one(
            db.listings,
            {
                "seller_id": user["id"],
                "closet_item_id": payload.closet_item_id,
                "status": "active",
            },
        )
        if not existing_listing and closet_item and closet_item.get("auto_listing_id"):
            maybe_existing = await repos.find_one(
                db.listings,
                {
                    "id": closet_item["auto_listing_id"],
                    "seller_id": user["id"],
                    "status": "active",
                },
            )
            if maybe_existing:
                existing_listing = maybe_existing

    now_iso = datetime.now(timezone.utc).isoformat()
    if existing_listing:
        update_doc: dict[str, Any] = {
            "source": payload.source,
            "mode": payload.mode,
            "title": payload.title,
            "description": payload.description,
            "notes": payload.notes if "notes" in payload.model_fields_set else existing_listing.get("notes") or (closet_item or {}).get("notes"),
            "category": payload.category,
            "sub_category": (closet_item or {}).get("sub_category") or (closet_item or {}).get("subcategory") or existing_listing.get("sub_category"),
            "item_type": (closet_item or {}).get("item_type") or existing_listing.get("item_type"),
            "brand": brand if brand is not None else existing_listing.get("brand"),
            "color": color if color is not None else existing_listing.get("color"),
            "gender": gender or existing_listing.get("gender"),
            "size": payload.size,
            "condition": payload.condition,
            "tags": tags or existing_listing.get("tags") or [],
            "cultural_tags": cultural_tags or existing_listing.get("cultural_tags") or [],
            "images": images or existing_listing.get("images") or [],
            "clean_image_url": clean_img or existing_listing.get("clean_image_url"),
            "reconstructed_image_url": reconstructed_img or existing_listing.get("reconstructed_image_url"),
            "thumbnail_data_url": thumb_img or existing_listing.get("thumbnail_data_url"),
            "location": location or existing_listing.get("location"),
            "ships_to": payload.ships_to,
            "financial_metadata": financial.model_dump(),
            "shipping_fee_cents": payload.shipping_fee_cents,
            "fits_seller_body": False if payload.source == "Brand" else payload.fits_seller_body,
            "updated_at": now_iso,
        }
        if group_items_snapshot:
            update_doc["group_items"] = group_items_snapshot
        await db.listings.update_one({"id": existing_listing["id"]}, {"$set": update_doc})
        if closet_item:
            item_sync: dict[str, Any] = {"auto_listing_id": existing_listing["id"], "updated_at": now_iso}
            if closet_item.get("source") == "Private":
                item_sync["source"] = payload.source
            if payload.currency and canonicalize_currency(closet_item.get("currency")) != payload.currency:
                item_sync["currency"] = payload.currency
            if "notes" in payload.model_fields_set:
                item_sync["notes"] = payload.notes
            await db.closet_items.update_one({"id": closet_item["id"]}, {"$set": item_sync})
        response.status_code = 200
        return await repos.find_one(db.listings, {"id": existing_listing["id"]}) or existing_listing

    doc = listing.model_dump()
    if closet_item and closet_item.get("preferred_image_view"):
        doc["preferred_image_view"] = closet_item["preferred_image_view"]
    from app.services.fashion_clip import attach_listing_clip_embedding

    await attach_listing_clip_embedding(doc, source_item=closet_item)
    await repos.insert(db.listings, doc)

    # Transition the closet_item's source (Private → Shared/Retail) and keep currency + auto_listing_id synchronized.
    if closet_item:
        item_sync: dict[str, Any] = {"auto_listing_id": doc["id"]}
        if closet_item.get("source") == "Private":
            item_sync["source"] = payload.source
        if payload.currency and canonicalize_currency(closet_item.get("currency")) != payload.currency:
            item_sync["currency"] = payload.currency
        if "notes" in payload.model_fields_set:
            item_sync["notes"] = payload.notes
        item_sync["updated_at"] = now_iso
        await db.closet_items.update_one(
            {"id": closet_item["id"]},
            {"$set": item_sync},
        )

    return doc


_SELLER_FIT_PROJECTION = {
    "_id": 0,
    "id": 1,
    "body_measurements": 1,
    "units": 1,
    "sex": 1,
    "gender": 1,
}


async def _hydrate_fit_matches(
    db: Any, docs: list[dict[str, Any]], viewer: dict[str, Any] | None
) -> None:
    """Batch-fetch seller measurement projections (private, in-memory only) and
    attach privacy-safe ``fit_match`` verdicts onto each listing dict.
    """
    if not viewer or not viewer.get("id") or not docs:
        return
    viewer_id = viewer["id"]
    seller_ids = list(
        {
            str(d.get("seller_id"))
            for d in docs
            if d.get("seller_id") and d.get("seller_id") != viewer_id
        }
    )
    seller_map: dict[str, dict[str, Any]] = {}
    if seller_ids:
        try:
            cursor = db.users.find(
                {"id": {"$in": seller_ids}}, _SELLER_FIT_PROJECTION
            )
            async for sdoc in cursor:
                sid = sdoc.get("id")
                if sid:
                    seller_map[str(sid)] = sdoc
        except Exception as exc:  # noqa: BLE001
            logger.warning("fit_match batch seller fetch failed: %s", exc)
    for d in docs:
        sid = d.get("seller_id")
        if not sid or sid == viewer_id:
            continue
        fit = compute_listing_fit_match(d, seller_map.get(str(sid)), viewer)
        if fit is not None:
            d["fit_match"] = fit


async def _fetch_fits_me_candidates(
    db: Any,
    query: dict[str, Any],
    *,
    user: dict[str, Any],
    seller_id: str | None,
    use_geo: bool,
    lat: float | None,
    lng: float | None,
    radius_km: float | None,
    candidate_cap: int = 500,
    allow_disk_use: bool = False,
) -> list[dict[str, Any]]:
    """Fetch, decorate, fit-hydrate, and filter listings eligible for ``fits_me=true``."""
    scoped_query = dict(query)
    if not seller_id:
        scoped_query["seller_id"] = {"$ne": user["id"]}

    if use_geo and lat is not None and lng is not None:
        pipeline = [
            {"$geoNear": _build_geo_near_opts(scoped_query, lat, lng, radius_km)},
            {"$limit": candidate_cap},
            {"$project": {"_id": 0}},
        ]
        cursor = (
            db.listings.aggregate(pipeline, allowDiskUse=True)
            if allow_disk_use
            else db.listings.aggregate(pipeline)
        )
        candidates: list[dict[str, Any]] = []
        async for doc in cursor:
            candidates.append(_decorate_listing_doc(doc, lat, lng, from_geo_near=True))
    else:
        candidates = await repos.find_many(
            db.listings, scoped_query, sort=[("created_at", -1)], limit=candidate_cap, skip=0
        )
        for doc in candidates:
            _decorate_listing_doc(doc, lat, lng, from_geo_near=False)

    await _hydrate_fit_matches(db, candidates, user)
    return [
        d
        for d in candidates
        if isinstance(d.get("fit_match"), dict)
        and d["fit_match"].get("fits_me_eligible") is True
    ]


@router.get("")
async def browse_listings(
    source: ListingSource | None = Query(default=None),
    category: str | None = Query(default=None),
    mode: ListingMode | None = Query(default=None),
    seller_id: str | None = Query(default=None),
    search: str | None = Query(default=None),
    min_price_cents: int | None = Query(default=None, ge=0),
    max_price_cents: int | None = Query(default=None, ge=0),
    status: ListingStatus = Query(default="active"),
    fits_me: bool = Query(default=False),
    limit: int = Query(default=30, le=100),
    skip: int = Query(default=0, ge=0),
    lat: float | None = Query(default=None, ge=-90, le=90),
    lng: float | None = Query(default=None, ge=-180, le=180),
    radius_km: float | None = Query(default=None, ge=1, le=20037),
    user: dict | None = Depends(get_current_user_optional),
) -> dict[str, Any]:
    db = get_db()
    query = _build_listing_browse_query(
        status=status,
        source=source,
        category=category,
        mode=mode,
        seller_id=seller_id,
        search=search,
        min_price_cents=min_price_cents,
        max_price_cents=max_price_cents,
    )

    # Geo-ranked browse: only run $geoNear if a specific radius filter is requested.
    # Otherwise, run a standard find so that listings with location=None are not excluded.
    use_geo = lat is not None and lng is not None and radius_km is not None
    apply_fits_me = bool(fits_me and user and user.get("id"))

    if apply_fits_me:
        matched = await _fetch_fits_me_candidates(
            db,
            query,
            user=user,
            seller_id=seller_id,
            use_geo=use_geo,
            lat=lat,
            lng=lng,
            radius_km=radius_km,
        )
        return {
            "items": matched[skip : skip + limit],
            "total": len(matched),
            "limit": limit,
            "skip": skip,
        }

    if use_geo and lat is not None and lng is not None:
        pipeline = [
            {"$geoNear": _build_geo_near_opts(query, lat, lng, radius_km)},
            {"$skip": skip},
            {"$limit": limit},
            {"$project": {"_id": 0}},
        ]
        cursor = db.listings.aggregate(pipeline)
        items: list[dict[str, Any]] = []
        async for doc in cursor:
            items.append(_decorate_listing_doc(doc, lat, lng, from_geo_near=True))
    else:
        items = await repos.find_many(
            db.listings, query, sort=[("created_at", -1)], limit=limit, skip=skip
        )
        for doc in items:
            _decorate_listing_doc(doc, lat, lng, from_geo_near=False)

    await _hydrate_fit_matches(db, items, user)
    total = await repos.count(db.listings, query)
    return {"items": items, "total": total, "limit": limit, "skip": skip}


@router.get("/stream")
async def browse_listings_stream(
    source: ListingSource | None = Query(default=None),
    category: str | None = Query(default=None),
    mode: ListingMode | None = Query(default=None),
    seller_id: str | None = Query(default=None),
    search: str | None = Query(default=None),
    min_price_cents: int | None = Query(default=None, ge=0),
    max_price_cents: int | None = Query(default=None, ge=0),
    status: ListingStatus = Query(default="active"),
    fits_me: bool = Query(default=False),
    limit: int = Query(default=30, le=100),
    skip: int = Query(default=0, ge=0),
    lat: float | None = Query(default=None, ge=-90, le=90),
    lng: float | None = Query(default=None, ge=-180, le=180),
    radius_km: float | None = Query(default=None, ge=1, le=20037),
    user: dict | None = Depends(get_current_user_optional),
):
    """**NDJSON-streaming** counterpart to ``GET /listings``.

    Same filters, same ranking (incl. geo ``$geoNear``), same fit matching,
    emitted as newline-delimited JSON objects: ``start``, ``item``, ``done``.
    """
    use_geo = lat is not None and lng is not None and radius_km is not None
    start_geo = lat is not None and lng is not None
    db = get_db()
    query = _build_listing_browse_query(
        status=status,
        source=source,
        category=category,
        mode=mode,
        seller_id=seller_id,
        search=search,
        min_price_cents=min_price_cents,
        max_price_cents=max_price_cents,
    )
    apply_fits_me = bool(fits_me and user and user.get("id"))

    async def gen():
        emitted = 0
        seller_cache: dict[str, dict[str, Any] | None] = {}

        async def _attach_fit_single(doc: dict[str, Any]) -> None:
            if not user or not user.get("id"):
                return
            sid = doc.get("seller_id")
            if not sid or sid == user["id"]:
                return
            sid_key = str(sid)
            if sid_key not in seller_cache:
                try:
                    seller_cache[sid_key] = await db.users.find_one(
                        {"id": sid_key}, _SELLER_FIT_PROJECTION
                    )
                except Exception as exc:  # noqa: BLE001
                    logger.warning("fit_match stream seller fetch failed: %s", exc)
                    seller_cache[sid_key] = None
            fit = compute_listing_fit_match(doc, seller_cache.get(sid_key), user)
            if fit is not None:
                doc["fit_match"] = fit

        try:
            if apply_fits_me:
                matched = await _fetch_fits_me_candidates(
                    db,
                    query,
                    user=user,
                    seller_id=seller_id,
                    use_geo=use_geo,
                    lat=lat,
                    lng=lng,
                    radius_km=radius_km,
                    allow_disk_use=True,
                )
                yield (
                    json.dumps(
                        {"type": "start", "total": len(matched), "geo": start_geo}
                    )
                    + "\n"
                )
                for doc in matched[skip : skip + limit]:
                    yield json.dumps({"type": "item", "data": doc}) + "\n"
                    emitted += 1
                    await asyncio.sleep(0)
                yield json.dumps({"type": "done", "emitted": emitted}) + "\n"
                return

            total = await repos.count(db.listings, query)
            yield (
                json.dumps(
                    {"type": "start", "total": total, "geo": start_geo}
                )
                + "\n"
            )

            if use_geo and lat is not None and lng is not None:
                pipeline = [
                    {"$geoNear": _build_geo_near_opts(query, lat, lng, radius_km)},
                    {"$skip": skip},
                    {"$limit": limit},
                    {"$project": {"_id": 0}},
                ]
                cursor = db.listings.aggregate(pipeline, allowDiskUse=True)
            else:
                cursor = (
                    db.listings.find(query, {"_id": 0})
                    .sort("created_at", -1)
                    .allow_disk_use(True)
                    .skip(skip)
                    .limit(limit)
                )

            async for doc in cursor:
                _decorate_listing_doc(doc, lat, lng, from_geo_near=use_geo)
                await _attach_fit_single(doc)
                yield json.dumps({"type": "item", "data": doc}) + "\n"
                emitted += 1
                await asyncio.sleep(0)

            yield json.dumps({"type": "done", "emitted": emitted}) + "\n"
        except Exception as exc:
            logger.error("Error in browse_listings_stream for query %s: %s", query, exc, exc_info=True)
            yield (
                json.dumps({"type": "done", "emitted": emitted, "error": str(exc)}) + "\n"
            )

    return StreamingResponse(
        gen(),
        media_type="application/x-ndjson",
        headers={
            "X-Accel-Buffering": "no",
            "Cache-Control": "no-cache, no-transform",
        },
    )


@router.get("/{listing_id}")
async def get_listing(
    listing_id: str,
    user: dict | None = Depends(get_current_user_optional),
) -> dict[str, Any]:
    db = get_db()
    listing = await repos.find_one(db.listings, {"id": listing_id})
    if not listing:
        raise HTTPException(404, "Listing not found")
    # bump views (fire-and-forget)
    try:
        await db.listings.update_one(
            {"id": listing_id}, {"$inc": {"views": 1}}
        )
    except Exception:  # noqa: BLE001
        pass

    # Hydrate the seller's public-facing display name + city/country
    # so the listing detail UI can render "From Lisbon, Portugal" without
    # a second round-trip. Order of preference for the name:
    #   1. ``display_name`` — the user's explicit handle.
    #   2. ``company_name`` — for sellers running a brand / boutique.
    #   3. ``first_name``  — friendly fallback before any "anon".
    #   4. (no merchant-name line at all — never an email prefix.)
    # Order of preference for the location:
    #   1. The listing's own ``location`` dict (most specific, e.g. a
    #      pop-up sale at a different address).
    #   2. The seller's ``home_location`` (broader fallback).
    #   3. The seller's ``address`` city/country (last resort).
    # Email/phone/body_measurements are deliberately NOT exposed here —
    # buyers learn contact details after a successful transaction, and
    # raw body measurements are used strictly in-memory for fit_match.
    seller_pub: dict[str, Any] = {}
    seller: dict[str, Any] | None = None
    try:
        seller = await db.users.find_one(
            {"id": listing.get("seller_id")},
            {
                "_id": 0,
                "id": 1,
                "display_name": 1,
                "company_name": 1,
                "first_name": 1,
                "home_location": 1,
                "address": 1,
                "body_measurements": 1,
                "units": 1,
                "sex": 1,
                "gender": 1,
            },
        )
        if seller:
            seller_pub["id"] = seller.get("id")
            seller_pub["display_name"] = (
                seller.get("display_name")
                or seller.get("company_name")
                or seller.get("first_name")
                or None
            )
            loc = (
                listing.get("location")
                or seller.get("home_location")
                or {}
            )
            if not loc and isinstance(seller.get("address"), dict):
                addr = seller["address"]
                loc = {
                    "city": addr.get("city"),
                    "country": addr.get("country"),
                    "region": addr.get("region"),
                }
            seller_pub["location"] = {
                "city": (loc or {}).get("city"),
                "country": (loc or {}).get("country"),
                "region": (loc or {}).get("region"),
            }
    except Exception as exc:  # noqa: BLE001
        logger.warning("seller hydrate failed: %s", exc)
    listing = dict(listing)
    if listing.get("closet_item_id") and (
        not listing.get("gender")
        or not listing.get("size")
        or not listing.get("group_id")
        or not listing.get("group_items")
        or not listing.get("sub_category")
        or not listing.get("item_type")
        or not listing.get("garment_anatomy")
        or not listing.get("footwear_anatomy")
    ):
        try:
            closet_item = await repos.find_one(db.closet_items, {"id": listing["closet_item_id"]})
            if closet_item:
                if not listing.get("gender") and closet_item.get("gender"):
                    listing["gender"] = closet_item.get("gender")
                if not listing.get("size") and closet_item.get("size"):
                    listing["size"] = closet_item.get("size")
                if not listing.get("notes") and closet_item.get("notes"):
                    listing["notes"] = closet_item.get("notes")
                if not listing.get("sub_category") and (closet_item.get("sub_category") or closet_item.get("subcategory")):
                    listing["sub_category"] = closet_item.get("sub_category") or closet_item.get("subcategory")
                if not listing.get("item_type") and closet_item.get("item_type"):
                    listing["item_type"] = closet_item.get("item_type")
                if not listing.get("sleeve_length") and closet_item.get("sleeve_length"):
                    listing["sleeve_length"] = closet_item.get("sleeve_length")
                if not listing.get("garment_anatomy") and closet_item.get("garment_anatomy"):
                    listing["garment_anatomy"] = closet_item.get("garment_anatomy")
                if not listing.get("footwear_anatomy") and closet_item.get("footwear_anatomy"):
                    listing["footwear_anatomy"] = closet_item.get("footwear_anatomy")
                if not listing.get("group_id") and closet_item.get("group_id"):
                    listing["group_id"] = closet_item.get("group_id")
                if not listing.get("group_role") and closet_item.get("group_role"):
                    listing["group_role"] = closet_item.get("group_role")
                if closet_item.get("group_id") and not listing.get("group_items"):
                    from app.services.marketplace_sync import collect_group_members

                    g_imgs, g_members = await collect_group_members(
                        db, closet_item, closet_item.get("user_id") or listing.get("seller_id")
                    )
                    listing["group_items"] = g_members
                    existing_imgs = list(listing.get("images") or [])
                    for u in g_imgs:
                        if u and u not in existing_imgs:
                            existing_imgs.append(u)
                    listing["images"] = existing_imgs
        except Exception:
            pass
    listing["seller_public"] = seller_pub
    fit_match = compute_listing_fit_match(listing, seller, user)
    if fit_match is not None:
        listing["fit_match"] = fit_match
    _sanitize_listing_browse_doc(listing)
    return listing


@router.get("/{listing_id}/similar")
async def get_similar_listings(
    listing_id: str,
    limit: int = Query(default=6, ge=1, le=24),
    min_score: float = Query(default=0.22, ge=0.0, le=1.0),
) -> dict[str, Any]:
    """Return listings whose underlying closet item is visually similar.

    Powered by FashionCLIP embeddings persisted on each closet item.
    Falls back to category-only matching when embeddings are missing so
    the UI can still show something useful on legacy rows.
    """
    db = get_db()
    seed = await repos.find_one(db.listings, {"id": listing_id})
    if not seed:
        raise HTTPException(404, "Listing not found")
    seed_item_id = seed.get("closet_item_id")
    seed_item: dict[str, Any] | None = None
    if seed_item_id:
        seed_item = await repos.find_one(db.closet_items, {"id": seed_item_id})
    seed_vec = (seed_item or {}).get("clip_embedding")

    # Candidates: all active listings in the same marketplace (including
    # other categories) except this listing itself.
    cand_query: dict[str, Any] = {
        "status": "active",
        "id": {"$ne": listing_id},
    }
    candidates = await repos.find_many(
        db.listings, cand_query, sort=[("created_at", -1)], limit=500
    )
    if not candidates:
        return {"items": [], "total": 0, "mode": "none"}

    # Batch-fetch the embeddings for every candidate's underlying item.
    item_ids = [c["closet_item_id"] for c in candidates if c.get("closet_item_id")]
    vec_map: dict[str, list[float]] = {}
    cat_map: dict[str, str | None] = {}
    if item_ids:
        docs = await repos.find_many(
            db.closet_items,
            {"id": {"$in": item_ids}},
            sort=[("created_at", -1)],
            limit=len(item_ids),
        )
        for d in docs:
            ce = d.get("clip_embedding")
            if isinstance(ce, list) and ce:
                vec_map[d["id"]] = ce
            cat_map[d["id"]] = d.get("category")

    mode = "embedding"
    scored: list[dict[str, Any]] = []
    if fashion_clip_service is not None and seed_vec:
        for c in candidates:
            vec = vec_map.get(c.get("closet_item_id") or "")
            if not vec:
                continue
            score = fashion_clip_service.cosine(seed_vec, vec)
            if score < min_score:
                continue
            c2 = dict(c)
            c2["_score"] = round(score, 4)
            _sanitize_listing_browse_doc(c2)
            scored.append(c2)
        scored.sort(key=lambda r: r["_score"], reverse=True)
    else:
        # Embedding fallback: show active listings in the same category,
        # newest first. Marks the response so the UI can render a subtler
        # "popular in this category" label rather than "items like this".
        mode = "category"
        seed_cat = (seed_item or {}).get("category") or seed.get("category")
        for c in candidates:
            cat = cat_map.get(c.get("closet_item_id") or "") or c.get("category")
            if seed_cat and cat and cat != seed_cat:
                continue
            c2 = dict(c)
            _sanitize_listing_browse_doc(c2)
            scored.append(c2)
    return {
        "items": scored[: max(1, limit)],
        "total": len(scored),
        "mode": mode,
        "seed_has_embedding": bool(seed_vec),
    }


@router.patch("/{listing_id}")
async def update_listing(
    listing_id: str,
    payload: UpdateListingIn,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    listing = await repos.find_one(
        db.listings, {"id": listing_id, "seller_id": user["id"]}
    )
    if not listing:
        raise HTTPException(404, "Listing not found")
    patch = payload.model_dump(exclude_none=True)
    notes_provided = "notes" in payload.model_fields_set
    if notes_provided:
        patch["notes"] = payload.notes
    if isinstance(patch.get("images"), list):
        patch["images"] = [
            await UploadManager.upload_data_url(img)
            if isinstance(img, str) and img.startswith("data:image/")
            else img
            for img in patch["images"]
        ]
    if "list_price_cents" in patch:
        fees = compute_fees(patch["list_price_cents"])
        patch["financial_metadata.list_price_cents"] = patch.pop("list_price_cents")
        patch["financial_metadata.estimated_seller_net_cents"] = fees.seller_net_cents
    synced_currency = patch.get("currency")
    if synced_currency:
        patch["financial_metadata.currency"] = synced_currency
    patch["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.listings.update_one({"id": listing_id}, {"$set": patch})
    if synced_currency and listing.get("closet_item_id"):
        item_patch: dict[str, Any] = {"currency": synced_currency, "updated_at": patch["updated_at"]}
        if notes_provided:
            item_patch["notes"] = payload.notes
        await db.closet_items.update_one(
            {"id": listing["closet_item_id"], "user_id": user["id"]},
            {"$set": item_patch},
        )
    elif notes_provided and listing.get("closet_item_id"):
        await db.closet_items.update_one(
            {"id": listing["closet_item_id"], "user_id": user["id"]},
            {"$set": {"notes": payload.notes, "updated_at": patch["updated_at"]}},
        )
    return await repos.find_one(db.listings, {"id": listing_id}) or {}


@router.delete("/{listing_id}")
async def delete_listing(
    listing_id: str, user: dict = Depends(get_current_user)
) -> Response:
    """Hard-delete a listing and reset the linked closet item back to
    private / own.

    Historically this endpoint only removed the row from
    ``listings`` — leaving the linked closet item with a dangling
    ``auto_listing_id`` and a ``marketplace_intent`` like
    ``swap`` / ``donate`` / ``for_sale``. From a user's perspective
    that meant clicking "Remove listing" did *not* take the item off
    the marketplace next time the auto-list pipeline ran (because the
    closet item still indicated marketplace participation).

    We now do a coordinated cleanup:
        1. Remove the listing row.
        2. If the listing was linked to a closet item we own, reset
           ``marketplace_intent`` to ``"own"``, ``source`` to
           ``"Private"``, and clear ``auto_listing_id`` /
           ``auto_listing_needs_completion``. This guarantees the
           closet card flips back to "Private" immediately.
    """
    db = get_db()
    listing = await repos.find_one(
        db.listings, {"id": listing_id, "seller_id": user["id"]}
    )
    if not listing:
        raise HTTPException(404, "Listing not found")

    closet_item_id = listing.get("closet_item_id")

    deleted = await repos.delete(
        db.listings, {"id": listing_id, "seller_id": user["id"]}
    )
    if not deleted:
        # Race condition — somebody else removed it between the
        # find_one and the delete. Treat as 404 so the client can
        # refresh.
        raise HTTPException(404, "Listing not found")

    if closet_item_id:
        try:
            await db.closet_items.update_one(
                {
                    "id": closet_item_id,
                    "user_id": user["id"],
                    # Only reset if the closet item is still pointing
                    # at THIS listing — guards against deleting a
                    # listing that was already de-linked manually.
                    "auto_listing_id": listing_id,
                },
                {
                    "$set": {
                        "marketplace_intent": "own",
                        "source": "Private",
                        "auto_listing_id": None,
                        "auto_listing_needs_completion": False,
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    },
                },
            )
        except Exception as exc:  # noqa: BLE001
            # Non-fatal — the listing IS gone, the closet card may
            # just lag for one render. Surface in logs for triage.
            logger.warning(
                "delete_listing: closet cleanup failed listing=%s "
                "closet_item=%s err=%s",
                listing_id, closet_item_id, exc,
            )

    return Response(status_code=204)
