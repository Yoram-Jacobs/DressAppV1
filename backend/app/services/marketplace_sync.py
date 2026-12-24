"""backend/app/services/marketplace_sync.py

Deep module owning Closet -> Marketplace Listing projections, fee calculation,
lifecycle state transitions, image synchronization, and idempotent backfills.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

from app.models.schemas import FinancialMetadata, Listing
from app.services import repos
from app.services.canonical import canonicalize_currency
from app.services.fees import compute_fees

logger = logging.getLogger(__name__)

MARKETPLACE_INTENTS = frozenset({"for_sale", "donate", "swap", "rent"})
INTENT_TO_MODE: dict[str, str] = {
    "for_sale": "sell",
    "donate": "donate",
    "swap": "swap",
    "rent": "rent",
}
CONDITION_MAP: dict[str, str] = {
    "new": "new",
    "like_new": "like_new",
    "excellent": "like_new",
    "mint": "like_new",
    "good": "good",
    "fair": "fair",
    "bad": "fair",
    "worn": "fair",
}

_IMAGE_FIELD_PRIORITY = (
    "clean_image_url",
    "reconstructed_image_url",
    "cutout_url",
    "thumbnail_data_url",
    "image_url",
    "segmented_image_url",
    "original_image_url",
)

ProgressCallback = Callable[[dict[str, Any]], Awaitable[None]]


def _resolve_location(item_doc: dict[str, Any], user: dict[str, Any]) -> dict[str, Any] | None:
    """Resolve GeoJSON Point location from item or seller home_location."""
    loc = item_doc.get("location")
    if isinstance(loc, dict):
        return loc
    home = (user or {}).get("home_location")
    if not isinstance(home, dict):
        return None
    lat_coord = home.get("lat")
    lng_coord = home.get("lng")
    if lat_coord is not None and lng_coord is not None:
        return {
            "type": "Point",
            "coordinates": [float(lng_coord), float(lat_coord)],
            "city": home.get("city"),
            "country": home.get("country"),
            "region": home.get("region"),
        }
    return None


def _pick_primary_image(item_doc: dict[str, Any]) -> str | None:
    for fld in _IMAGE_FIELD_PRIORITY:
        val = item_doc.get(fld)
        if isinstance(val, str) and val:
            return val
    return None


async def collect_group_members(
    db: Any, item_doc: dict[str, Any], user_id: str
) -> tuple[list[str], list[dict[str, Any]]]:
    """Collect deduplicated listing images and lightweight member snapshots across a garment's group (host-first)."""
    images: list[str] = []
    members: list[dict[str, Any]] = []
    group_id = item_doc.get("group_id")
    group_docs: list[dict[str, Any]] = []
    if group_id:
        group_docs = await repos.find_many(
            db.closet_items,
            {"group_id": group_id, "user_id": user_id},
        )
        group_docs.sort(key=lambda x: 0 if x.get("group_role") == "host" else 1)
    if not group_docs:
        group_docs = [item_doc]

    for g_item in group_docs:
        url = _pick_primary_image(g_item)
        if url and url not in images:
            images.append(url)
        members.append(
            {
                "id": g_item.get("id"),
                "group_role": g_item.get("group_role") or ("host" if g_item.get("id") == item_doc.get("id") else "member"),
                "category": g_item.get("category"),
                "sub_category": g_item.get("sub_category") or g_item.get("subcategory"),
                "item_type": g_item.get("item_type"),
                "title": g_item.get("title") or g_item.get("name"),
                "image_url": url,
                "clean_image_url": g_item.get("clean_image_url"),
            }
        )

    primary = _pick_primary_image(item_doc)
    if primary and primary not in images:
        images.insert(0, primary)
    return images, members


async def collect_group_images(db: Any, item_doc: dict[str, Any], user_id: str) -> list[str]:
    """Collect deduplicated active listing images across a garment's group (host-first)."""
    images, _ = await collect_group_members(db, item_doc, user_id)
    return images


def build_listing_projection(
    item_doc: dict[str, Any],
    user: dict[str, Any],
    *,
    group_images: list[str] | None = None,
    group_items: list[dict[str, Any]] | None = None,
    notes_override: str | None = None,
    mode_override: str | None = None,
    price_override: int | None = None,
    currency_override: str | None = None,
) -> dict[str, Any]:
    """Build canonical serialized Listing document from a closet item and seller."""
    intent = item_doc.get("marketplace_intent")
    mode = mode_override or INTENT_TO_MODE.get(intent or "", "swap")
    if price_override is not None:
        list_price = int(price_override or 0) if mode in ("sell", "rent") else 0
    else:
        list_price = int(item_doc.get("price_cents") or 0) if mode in ("sell", "rent") else 0

    currency = (
        canonicalize_currency(currency_override or item_doc.get("currency"), default="USD")
        or "USD"
    )
    fees = compute_fees(list_price)
    financial = FinancialMetadata(
        list_price_cents=list_price,
        currency=currency,
        platform_fee_percent=7.0,
        estimated_seller_net_cents=fees.seller_net_cents,
    )

    raw_cond = str(item_doc.get("condition") or item_doc.get("state") or "good").lower().strip()
    listing_condition = CONDITION_MAP.get(raw_cond, "good")

    images = list(group_images) if group_images is not None else []
    if not images:
        primary = _pick_primary_image(item_doc)
        if primary:
            images = [primary]

    clean_img = item_doc.get("clean_image_url")
    recon_img = item_doc.get("reconstructed_image_url") or item_doc.get("reconstruct_image_url")
    thumb_img = item_doc.get("thumbnail_data_url") or (images[0] if images else None)
    description = (
        notes_override
        if notes_override is not None
        else (item_doc.get("notes") or item_doc.get("caption") or item_doc.get("description"))
    )

    listing = Listing(
        closet_item_id=item_doc["id"],
        seller_id=user["id"],
        source="Shared",
        mode=mode,
        title=item_doc.get("name") or item_doc.get("title") or "Untitled",
        description=description,
        category=item_doc.get("category") or "Top",
        sub_category=item_doc.get("sub_category") or item_doc.get("subcategory"),
        item_type=item_doc.get("item_type"),
        sleeve_length=item_doc.get("sleeve_length"),
        footwear_anatomy=item_doc.get("footwear_anatomy"),
        garment_anatomy=item_doc.get("garment_anatomy"),
        group_id=item_doc.get("group_id"),
        group_role=item_doc.get("group_role"),
        group_items=list(group_items) if group_items else [],
        brand=item_doc.get("brand"),
        color=item_doc.get("color"),
        size=item_doc.get("size"),
        condition=listing_condition,
        tags=list(item_doc.get("tags") or []),
        cultural_tags=list(item_doc.get("cultural_tags") or []),
        images=images,
        clean_image_url=clean_img,
        reconstructed_image_url=recon_img,
        thumbnail_data_url=thumb_img,
        location=_resolve_location(item_doc, user),
        currency=currency,
        financial_metadata=financial,
        status="active",
        auto_created=True,
    )
    return listing.model_dump()


async def sync_item_created(
    db: Any,
    item_doc: dict[str, Any],
    user: dict[str, Any],
    *,
    notes_override: str | None = None,
) -> str | None:
    """Create and link an initial Listing if the new closet item has marketplace intent."""
    intent = item_doc.get("marketplace_intent")
    if intent not in MARKETPLACE_INTENTS:
        return None

    group_images, group_items = await collect_group_members(db, item_doc, user["id"])
    listing_doc = build_listing_projection(
        item_doc,
        user,
        group_images=group_images,
        group_items=group_items,
        notes_override=notes_override,
    )
    from app.services.fashion_clip import attach_listing_clip_embedding

    await attach_listing_clip_embedding(listing_doc, source_item=item_doc)
    await repos.insert(db.listings, listing_doc)
    listing_id = listing_doc["id"]
    item_doc["auto_listing_id"] = listing_id
    item_doc["auto_listing_needs_completion"] = True
    item_doc["source"] = "Shared"
    return listing_id


async def sync_item_updated(
    db: Any,
    item_id: str,
    prior: dict[str, Any] | None,
    updated: dict[str, Any],
    user: dict[str, Any],
    patch: dict[str, Any],
) -> None:
    """Synchronize marketplace listings and item surface flags after a closet item PATCH."""
    new_source = patch.get("source")
    prior_source = (prior or {}).get("source")
    new_intent = patch.get("marketplace_intent")
    prior_intent = (prior or {}).get("marketplace_intent") or "own"

    target_intent = new_intent if new_intent is not None else updated.get("marketplace_intent")
    target_source = new_source if new_source is not None else updated.get("source")

    chosen_currency = canonicalize_currency(
        patch.get("currency") or updated.get("currency") or (prior or {}).get("currency"),
        default="USD",
    ) or "USD"

    open_listing = False
    chosen_mode = "swap"
    chosen_price_cents = 0
    if target_intent in MARKETPLACE_INTENTS or target_source == "Shared":
        open_listing = True
        chosen_mode = INTENT_TO_MODE.get(target_intent or "", "swap")
        if chosen_mode in ("sell", "rent"):
            chosen_price_cents = int(patch.get("price_cents") or updated.get("price_cents") or 0)

    close_listing = False
    if not open_listing:
        if (new_source == "Private" and prior_source == "Shared") or (
            new_intent is not None
            and new_intent not in MARKETPLACE_INTENTS
            and prior_intent in MARKETPLACE_INTENTS
        ):
            close_listing = True

    updated_listing_id: str | None = None

    if open_listing:
        try:
            existing = await db.listings.find_one(
                {"closet_item_id": item_id, "seller_id": user["id"]},
            )
            if existing and existing.get("status") in ("draft", "active", "reserved"):
                fees = compute_fees(chosen_price_cents)
                set_fields: dict[str, Any] = {
                    "mode": chosen_mode,
                    "currency": chosen_currency,
                    "financial_metadata.list_price_cents": chosen_price_cents,
                    "financial_metadata.currency": chosen_currency,
                    "financial_metadata.platform_fee_percent": 7.0,
                    "financial_metadata.estimated_seller_net_cents": fees.seller_net_cents,
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
                recon = updated.get("reconstructed_image_url") or updated.get("reconstruct_image_url")
                clean = updated.get("clean_image_url")
                best = recon or clean
                if best:
                    set_fields["reconstructed_image_url"] = recon
                    set_fields["clean_image_url"] = clean
                    set_fields["thumbnail_data_url"] = best
                    imgs = existing.get("images") or []
                    if not imgs or (isinstance(imgs, list) and imgs[0] != best):
                        set_fields["images"] = [best] + [i for i in imgs if i != best]

                if existing.get("status") != "active":
                    set_fields["status"] = "active"
                if "garment_anatomy" in patch or (
                    updated.get("garment_anatomy") is not None
                    and not existing.get("garment_anatomy")
                ):
                    set_fields["garment_anatomy"] = updated.get("garment_anatomy")
                if "footwear_anatomy" in patch or (
                    updated.get("footwear_anatomy") is not None
                    and not existing.get("footwear_anatomy")
                ):
                    set_fields["footwear_anatomy"] = updated.get("footwear_anatomy")
                await db.listings.update_one({"id": existing["id"]}, {"$set": set_fields})
                updated_listing_id = existing["id"]
                if updated.get("source") != "Shared" or not updated.get("auto_listing_id"):
                    await db.closet_items.update_one(
                        {"id": item_id, "user_id": user["id"]},
                        {
                            "$set": {
                                "source": "Shared",
                                "auto_listing_id": existing["id"],
                                "auto_listing_needs_completion": False,
                            }
                        },
                    )
                    updated["source"] = "Shared"
                updated["auto_listing_id"] = existing["id"]
            else:
                group_images, group_items = await collect_group_members(db, updated, user["id"])
                listing_doc = build_listing_projection(
                    updated,
                    user,
                    group_images=group_images,
                    group_items=group_items,
                    mode_override=chosen_mode,
                    price_override=chosen_price_cents,
                    currency_override=chosen_currency,
                )
                from app.services.fashion_clip import attach_listing_clip_embedding

                await attach_listing_clip_embedding(listing_doc, source_item=updated)
                await repos.insert(db.listings, listing_doc)
                updated_listing_id = listing_doc["id"]
                source_patch: dict[str, Any] = {
                    "auto_listing_id": listing_doc["id"],
                    "auto_listing_needs_completion": True,
                }
                if updated.get("source") != "Shared":
                    source_patch["source"] = "Shared"
                await db.closet_items.update_one(
                    {"id": item_id, "user_id": user["id"]},
                    {"$set": source_patch},
                )
                updated["auto_listing_id"] = listing_doc["id"]
                updated["auto_listing_needs_completion"] = True
                if "source" in source_patch:
                    updated["source"] = "Shared"
                logger.info(
                    "auto-listed closet item %s as listing %s mode=%s trigger=%s",
                    item_id,
                    listing_doc["id"],
                    chosen_mode,
                    target_intent,
                )
        except Exception as exc:  # noqa: BLE001
            logger.warning("auto-list failed for %s: %s", item_id, exc)

    elif close_listing:
        try:
            retire_res = await db.listings.update_many(
                {
                    "closet_item_id": item_id,
                    "seller_id": user["id"],
                    "auto_created": True,
                    "status": {"$in": ["draft", "active", "reserved"]},
                },
                {
                    "$set": {
                        "status": "removed",
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                },
            )
            if retire_res.modified_count:
                logger.info(
                    "auto-retired %d listing(s) for closet item %s (intent reverted to %s)",
                    retire_res.modified_count,
                    item_id,
                    new_intent or "private",
                )
            revert_patch: dict[str, Any] = {
                "auto_listing_id": None,
                "auto_listing_needs_completion": False,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
            if new_source is None:
                revert_patch["source"] = "Private"
            await db.closet_items.update_one(
                {"id": item_id, "user_id": user["id"]},
                {"$set": revert_patch},
            )
            updated.update(revert_patch)
        except Exception as exc:  # noqa: BLE001
            logger.warning("auto-retire failed for closet item %s: %s", item_id, exc)

    else:
        price_or_currency_changed = "price_cents" in patch or "currency" in patch
        was_listed = (
            (prior or {}).get("source") == "Shared"
            or ((prior or {}).get("marketplace_intent") or "own") in MARKETPLACE_INTENTS
        )
        if price_or_currency_changed and was_listed:
            try:
                existing = await db.listings.find_one(
                    {
                        "closet_item_id": item_id,
                        "seller_id": user["id"],
                        "auto_created": True,
                        "status": {"$in": ["draft", "active"]},
                    },
                    {"_id": 0, "id": 1, "mode": 1, "description": 1},
                )
                if existing:
                    if existing.get("mode") in ("sell", "rent"):
                        synced_price = int(
                            patch.get("price_cents") or updated.get("price_cents") or 0
                        )
                    else:
                        synced_price = 0
                    fees = compute_fees(synced_price)
                    await db.listings.update_one(
                        {"id": existing["id"]},
                        {
                            "$set": {
                                "currency": chosen_currency,
                                "notes": updated.get("notes"),
                                "description": updated.get("notes")
                                or updated.get("caption")
                                or existing.get("description"),
                                "financial_metadata.list_price_cents": synced_price,
                                "financial_metadata.currency": chosen_currency,
                                "financial_metadata.platform_fee_percent": 7.0,
                                "financial_metadata.estimated_seller_net_cents": fees.seller_net_cents,
                                "updated_at": datetime.now(timezone.utc).isoformat(),
                            }
                        },
                    )
            except Exception as exc:  # noqa: BLE001
                logger.warning("listing sync failed for closet item %s: %s", item_id, exc)
        elif "notes" in patch and was_listed:
            try:
                await db.listings.update_many(
                    {
                        "closet_item_id": item_id,
                        "seller_id": user["id"],
                        "status": {"$in": ["draft", "active"]},
                    },
                    {
                        "$set": {
                            "notes": updated.get("notes"),
                            "updated_at": datetime.now(timezone.utc).isoformat(),
                        }
                    },
                )
            except Exception as exc:  # noqa: BLE001
                logger.warning("listing notes sync failed for closet item %s: %s", item_id, exc)

    # Sync updated visuals to active/draft/reserved linked listings (sparing sold/removed)
    recon_img = updated.get("reconstructed_image_url") or updated.get("reconstruct_image_url")
    clean_img = updated.get("clean_image_url")
    best_img = recon_img or clean_img
    if best_img:
        try:
            async for lst in db.listings.find(
                {
                    "closet_item_id": item_id,
                    "status": {"$in": ["draft", "active", "reserved"]},
                }
            ):
                if updated_listing_id and lst.get("id") == updated_listing_id:
                    continue
                l_fields: dict[str, Any] = {
                    "reconstructed_image_url": recon_img,
                    "clean_image_url": clean_img,
                    "thumbnail_data_url": best_img,
                }
                imgs = lst.get("images") or []
                if not imgs or (isinstance(imgs, list) and imgs[0] != best_img):
                    l_fields["images"] = [best_img] + [i for i in imgs if i != best_img]
                await db.listings.update_one({"id": lst["id"]}, {"$set": l_fields})
        except Exception as exc:  # noqa: BLE001
            logger.warning("listing image sync failed for closet item %s: %s", item_id, exc)


async def retire_listings_for_deleted_item(db: Any, item_id: str, user_id: str) -> int:
    """Retire draft/active listings linked to a deleted closet item (spares reserved/sold)."""
    try:
        retire_res = await db.listings.update_many(
            {
                "closet_item_id": item_id,
                "seller_id": user_id,
                "status": {"$in": ["draft", "active"]},
            },
            {
                "$set": {
                    "status": "removed",
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            },
        )
        if retire_res.modified_count:
            logger.info(
                "closet delete: retired %d listing(s) linked to %s",
                retire_res.modified_count,
                item_id,
            )
        return int(retire_res.modified_count)
    except Exception as exc:  # noqa: BLE001
        logger.warning("listing retire failed for closet item %s: %s", item_id, exc)
        return 0


async def backfill_user_listings(
    db: Any,
    user: dict[str, Any],
    *,
    on_progress: ProgressCallback | None = None,
) -> dict[str, Any]:
    """Idempotently create missing marketplace listings for a user's shared-intent items."""
    candidates_cursor = db.closet_items.find(
        {
            "user_id": user["id"],
            "marketplace_intent": {"$in": list(MARKETPLACE_INTENTS)},
        },
        {
            "_id": 0,
            "id": 1,
            "title": 1,
            "name": 1,
            "notes": 1,
            "caption": 1,
            "description": 1,
            "category": 1,
            "brand": 1,
            "color": 1,
            "size": 1,
            "condition": 1,
            "state": 1,
            "location": 1,
            "currency": 1,
            "tags": 1,
            "cultural_tags": 1,
            "marketplace_intent": 1,
            "price_cents": 1,
            "thumbnail_data_url": 1,
            "clean_image_url": 1,
            "reconstructed_image_url": 1,
            "cutout_url": 1,
            "segmented_image_url": 1,
            "original_image_url": 1,
            "image_url": 1,
            "image_variants": 1,
            "group_id": 1,
            "group_role": 1,
            "footwear_anatomy": 1,
            "garment_anatomy": 1,
            "auto_listing_id": 1,
            "source": 1,
        },
    )
    candidates = await candidates_cursor.to_list(length=None)
    if on_progress:
        await on_progress({"type": "start", "total": len(candidates)})

    from app.services.fashion_clip import attach_listing_clip_embedding

    created = 0
    updated_source = 0
    skipped_existing = 0
    failed = 0

    for item in candidates:
        cid = item["id"]
        title = item.get("name") or item.get("title") or "Untitled"
        existing = await db.listings.find_one(
            {
                "closet_item_id": cid,
                "seller_id": user["id"],
                "status": {"$in": ["draft", "active", "reserved"]},
            },
            {"_id": 0, "id": 1},
        )
        if existing:
            skipped_existing += 1
            if item.get("source") != "Shared":
                await db.closet_items.update_one(
                    {"id": cid, "user_id": user["id"]},
                    {"$set": {"source": "Shared", "auto_listing_id": existing["id"]}},
                )
                updated_source += 1
            if on_progress:
                await on_progress(
                    {
                        "type": "item",
                        "closet_item_id": cid,
                        "status": "skipped",
                        "listing_id": existing["id"],
                        "title": title,
                        "error": None,
                    }
                )
            await asyncio.sleep(0)
            continue

        try:
            group_images = await collect_group_images(db, item, user["id"])
            listing_doc = build_listing_projection(
                item,
                user,
                group_images=group_images,
            )
            await attach_listing_clip_embedding(listing_doc, source_item=item)
            await repos.insert(db.listings, listing_doc)
            await db.closet_items.update_one(
                {"id": cid, "user_id": user["id"]},
                {
                    "$set": {
                        "source": "Shared",
                        "auto_listing_id": listing_doc["id"],
                        "auto_listing_needs_completion": True,
                    }
                },
            )
            created += 1
            if on_progress:
                await on_progress(
                    {
                        "type": "item",
                        "closet_item_id": cid,
                        "status": "created",
                        "listing_id": listing_doc["id"],
                        "title": title,
                        "error": None,
                    }
                )
        except Exception as exc:  # noqa: BLE001
            failed += 1
            logger.warning("backfill: listing creation failed for closet %s: %s", cid, exc)
            if on_progress:
                await on_progress(
                    {
                        "type": "item",
                        "closet_item_id": cid,
                        "status": "failed",
                        "listing_id": None,
                        "title": title,
                        "error": exc.__class__.__name__,
                    }
                )
        await asyncio.sleep(0)

    summary = {
        "candidates": len(candidates),
        "created": created,
        "skipped_existing": skipped_existing,
        "source_synced": updated_source,
        "failed": failed,
    }
    if on_progress:
        await on_progress(
            {
                "type": "done",
                "candidates": len(candidates),
                "created": created,
                "skipped": skipped_existing,
                "source_synced": updated_source,
                "failed": failed,
            }
        )
    return summary
