from __future__ import annotations

import asyncio
import base64
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response
from pymongo import ReturnDocument

from app.db.database import get_db
from app.models.schemas import (
    ClosetItem,
    FinancialMetadata,
    Listing,
    MarketplaceIntent,
    Source,
)
from app.services import repos
from app.services.auth import get_current_user
from app.services.fees import compute_fees
from app.services.fashion_clip import fashion_clip_service
from app.services.image_compression import (
    compress_b64_image,
    compress_image_url_or_b64,
)
from app.services import closet_service
from app.api.v1.closet.common import (
    _track_task,
    _bytes_from_data_url,
    _maybe_retry_stale_matte,
    _run_background_matte,
    _run_background_matte_and_analyze,
    _run_background_reconstruction,
    CreateItemIn,
    UpdateItemIn,
    logger,
)

reanalyze_group_helper = closet_service.reanalyze_group_helper

from app.services.closet_item_lifecycle import save_closet_item_document

router = APIRouter(prefix="/closet", tags=["closet"])

@router.post("", status_code=201)
async def create_item(
    payload: CreateItemIn,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    return await save_closet_item_document(user, payload, background_tasks)


# ---------------------------------------------------------------------------
# Phase Z2 — photo-fingerprint pre-flight duplicate check
# ---------------------------------------------------------------------------
# The Eyes' very first job is to refuse to spend a Gemini token on a JPEG
# the user has already saved. The frontend hashes each selected file
# in-browser (``crypto.subtle.digest('SHA-256', bytes)`` is built into
# every modern browser, so this is free, instant and local) and POSTs
# the resulting list of {filename, size, sha256} tuples here. We answer
# with whichever entries collide with an existing closet row's
# ``source_sha256``. The frontend then either:
#
#   * shows a scrollable confirm dialog (interactive  \u2264 5 photos)
#     where the user picks Skip / "Add anyway \u2b50" per match;
#   * silently skips them and surfaces a count in the final toast
#     (background batch upload, > 5 photos).
#
# Approved duplicates are saved with ``is_duplicate=True`` so the closet
# card paints a red star and the Stylist Brain leaves them out of
# outfit composition (preventing "wear the same polo twice" style

@router.get("")
async def list_items(
    user: dict = Depends(get_current_user),
    source: Source | None = Query(default=None),
    category: str | None = Query(default=None),
    search: str | None = Query(default=None),
    # Optional filter by the item's ``marketplace_intent``. Powers the
    # closet "For sale / Swap / Donate" filter chips that replaced the
    # generic "Shared" filter — surfacing the user's actual marketplace
    # decision instead of the catch-all source flag.
    marketplace_intent: MarketplaceIntent | None = Query(default=None),
    # Phase Z3 — incremental sync. When the frontend already has a
    # snapshot from a prior call it sends ``updated_after`` (ISO8601)
    # to fetch ONLY items whose ``updated_at`` (or ``created_at`` for
    # rows that pre-date the field) is greater than the supplied
    # timestamp. Lets the closet store stay fresh after a focus event
    # without re-shipping the full 25 MB grid each time. Combine with
    # ``?ids_only=1`` to stream just the IDs of currently-existing
    # items so the client can prune anything deleted.
    updated_after: str | None = Query(default=None, max_length=40),
    ids_only: bool = Query(default=False),
    # Default raised from 100 → 500 → 2000 because mid/large closets
    # (300+ items) would silently truncate to the previous default
    # whenever an older frontend bundle was served from cache without
    # an explicit ``limit`` query param. ``le=2000`` is the absolute
    # cap to bound payload size — closets bigger than that should
    # paginate via ``skip``.
    limit: int = Query(default=2000, le=2000),
    skip: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    db = get_db()
    query: dict[str, Any] = {"user_id": user["id"], "archived": {"$ne": True}}
    if not ids_only:
        query["group_role"] = {"$ne": "member"}
        
    if source:
        query["source"] = source
    if marketplace_intent:
        query["marketplace_intent"] = marketplace_intent
    if updated_after:
        # Match either ``updated_at`` (preferred) or ``created_at``
        # (fallback for legacy rows that never received an
        # ``updated_at`` write). $or so we don't miss either flavour.
        query["$or"] = [
            {"updated_at": {"$gt": updated_after}},
            {
                "updated_at": {"$exists": False},
                "created_at": {"$gt": updated_after},
            },
        ]
    if category:
        # Category filter — case-insensitive + synonym aware. Legacy
        # rows in the DB have a mix of Title Case ("Top"), lowercase
        # ("top"/"tops"), and older canonical labels ("Footwear",
        # "Accessories", "Full Body") while the frontend sends the
        # lowercase short form from CATEGORIES. Without this map, a
        # user with 113 items can filter by "Shoes" and see zero,
        # because the DB rows are stored as "Footwear".
        from app.services.garment_taxonomy import category_filter_synonyms

        synonyms, layer_filter_key = category_filter_synonyms(category)
        # Build a case-insensitive regex that matches any of the
        # accepted variants. Anchored + escaped so partial matches
        # (e.g. "top" matching "topcoat") can't leak through.
        import re as _re
        pattern = "^(" + "|".join(_re.escape(s) for s in synonyms) + ")$"
        query["category"] = {"$regex": pattern, "$options": "i"}
    else:
        layer_filter_key = None
    if search:
        query["$text"] = {"$search": search}

    # ``ids_only`` short-circuit. We just need the IDs of currently
    # existing items so the client store can prune anything deleted
    # remotely. ~50 KB instead of 25 MB for a 300-item closet.
    if ids_only:
        cur = db.closet_items.find(
            query, {"_id": 0, "id": 1, "updated_at": 1}
        ).sort("created_at", -1).limit(limit).skip(skip)
        ids = []
        async for row in cur:
            ids.append(row.get("id"))
        total = await repos.count(db.closet_items, query)
        return {
            "items": [],
            "ids": ids,
            "total": total,
            "limit": limit,
            "skip": skip,
            "ids_only": True,
        }

    _EXCLUDE_LIST_FIELDS = {
        "crop_base64": 0,
        "crop_mime": 0,
        "clip_embedding": 0,
        "variants": 0,
        "reconstruction": 0,
        "raw": 0,
        "dpp_data": 0,
    }
    if layer_filter_key:
        from app.services.thermal_comfort import (
            is_midlayer_outerwear,
            is_outer_or_midlayer_garment,
        )

        raw_candidates = await repos.find_many(
            db.closet_items,
            query,
            sort=[("created_at", -1)],
            limit=max(limit + skip, 2000),
            skip=0,
            projection=_EXCLUDE_LIST_FIELDS,
        )

        def _matches_upper_layer(it: dict[str, Any]) -> bool:
            raw_cat = str(it.get("category") or "").strip().lower()
            is_mid = is_midlayer_outerwear(it)
            is_out_or_mid = is_outer_or_midlayer_garment(it)
            if layer_filter_key == "mid_layer":
                return raw_cat in ("mid layer", "mid_layer", "mid-layer") or is_mid
            if layer_filter_key == "outer_layer":
                return (
                    raw_cat in ("outer layer / shell", "outer layer", "outer_layer", "shell")
                    or (is_out_or_mid and not is_mid)
                )
            # base_layer
            return raw_cat in ("base layer", "base_layer", "base-layer") or (not is_mid and not is_out_or_mid)

        filtered_items = [it for it in raw_candidates if _matches_upper_layer(it)]
        layer_filtered_total = len(filtered_items)
        items = filtered_items[skip : skip + limit]
    else:
        layer_filtered_total = None
        items = await repos.find_many(
            db.closet_items,
            query,
            sort=[("created_at", -1)],
            limit=limit,
            skip=skip,
            projection=_EXCLUDE_LIST_FIELDS,
        )

    # --- thumbnail backfill + heavy-field strip ---
    # The raw docs carry *_image_url fields that are full-resolution
    # base64 data URLs (~0.8-1.5 MB each). Returning them verbatim makes
    # the list response balloon to 20-60 MB for a modest closet. We:
    #   1. Lazy-generate a ~15 KB thumbnail_data_url on first read and
    #      persist it back to Mongo so subsequent calls skip the work.
    #   2. Strip the heavy fields from the wire response. The detail
    #      endpoint GET /closet/{id} still returns them in full.
    from app.services import thumbnails as _thumbs

    async def _async_backfill():
        try:
            updates = await _thumbs.backfill_thumbnails(items)
            if updates:
                from pymongo import UpdateOne
                ops = []
                for (_id, _t, _p) in updates:
                    up = {}
                    if _t:
                        up["thumbnail_data_url"] = _t
                    if _p:
                        up["placeholder_data_url"] = _p
                    if up:
                        ops.append(UpdateOne({"id": _id}, {"$set": up}))
                if ops:
                    await db.closet_items.bulk_write(ops, ordered=False)
        except Exception as exc:
            logger.debug("Background thumbnail backfill skipped: %s", exc)

    import asyncio as _asyncio
    _track_task(_asyncio.create_task(_async_backfill()))

    _HEAVY_FIELDS = (
        "clip_embedding",
        "crop_base64",
        "crop_mime",
        "variants",
        "reconstruction_metadata",
        "retail_metadata",
        "dpp_data",
    )
    from app.services.vision.validation import normalize_dress_taxonomy

    for it in items:
        normalize_dress_taxonomy(it)
        # Normalize fallback image URLs so frontends always find a valid photo
        fallback_photo = it.get("image_url") or it.get("photo_url") or it.get("cutout_url") or it.get("clean_image_url")
        if fallback_photo and not it.get("original_image_url"):
            it["original_image_url"] = fallback_photo
        if fallback_photo and not it.get("image_url"):
            it["image_url"] = fallback_photo

        for k in _HEAVY_FIELDS:
            it.pop(k, None)
        recon = it.get("reconstruction")
        if isinstance(recon, dict):
            recon.pop("image_b64", None)
        raw = it.get("raw")
        if isinstance(raw, dict):
            raw.pop("preview", None)
        pref = it.get("preferred_image_view") or it.get("preferred_view")
        if pref in ("clean", "original"):
            best_display_img = (
                it.get("clean_image_url")
                or it.get("reconstructed_image_url")
                or it.get("reconstruct_image_url")
            )
        else:
            best_display_img = (
                it.get("reconstructed_image_url")
                or it.get("reconstruct_image_url")
                or it.get("clean_image_url")
            )
        if best_display_img:
            if isinstance(best_display_img, str):
                if not best_display_img.startswith("data:") or len(best_display_img) <= 15000:
                    it["thumbnail_data_url"] = best_display_img
                elif not it.get("thumbnail_data_url") or len(str(it.get("thumbnail_data_url"))) > 15000:
                    # Strip huge data-URL from list response
                    it.pop("thumbnail_data_url", None)
            if isinstance(it.get("reconstructed_image_url"), str) and len(it["reconstructed_image_url"]) > 15000 and it["reconstructed_image_url"].startswith("data:"):
                # If we must strip a huge data URL from list response, ensure thumbnail_data_url retains it if it's the chosen display image
                if not it.get("thumbnail_data_url") and best_display_img == it.get("reconstructed_image_url"):
                    it["thumbnail_data_url"] = it["reconstructed_image_url"]
                it.pop("reconstructed_image_url", None)
            if isinstance(it.get("clean_image_url"), str) and len(it["clean_image_url"]) > 15000 and it["clean_image_url"].startswith("data:"):
                it.pop("clean_image_url", None)
        elif isinstance(it.get("thumbnail_data_url"), str) and it.get("thumbnail_data_url"):
            for img_key in ("original_image_url", "segmented_image_url", "cutout_url"):
                val = it.get(img_key)
                if isinstance(val, str) and val.startswith("data:"):
                    it.pop(img_key, None)
            if isinstance(it.get("image_url"), str) and it["image_url"].startswith("data:"):
                it["image_url"] = it["thumbnail_data_url"]

    # Attach compact ``group_members`` summaries to grouped host items so the
    # 3D Dressing Room receives real back/side view photos straight from the
    # closet list snapshot without extra per-item round trips.
    host_group_ids = list({it["group_id"] for it in items if it.get("group_id")})
    if host_group_ids:
        member_docs = await repos.find_many(
            db.closet_items,
            {
                "user_id": user["id"],
                "archived": {"$ne": True},
                "group_id": {"$in": host_group_ids},
                "group_role": "member",
            },
            sort=[("created_at", 1)],
            limit=2000,
            projection={
                "_id": 0,
                "id": 1,
                "name": 1,
                "title": 1,
                "group_id": 1,
                "group_role": 1,
                "group_name": 1,
                "is_group_set": 1,
                "category": 1,
                "sub_category": 1,
                "item_type": 1,
                "color": 1,
                "colors": 1,
                "dress_code": 1,
                "view_angle": 1,
                "caption": 1,
                "clean_image_url": 1,
                "reconstructed_image_url": 1,
                "image_url": 1,
                "thumbnail_data_url": 1,
                "garment_anatomy": 1,
                "footwear_anatomy": 1,
            },
        )
        members_by_group: dict[str, list[dict[str, Any]]] = {}
        for m in member_docs:
            gid = m.get("group_id")
            if not gid:
                continue
            thumb = m.get("thumbnail_data_url")
            if isinstance(thumb, str) and thumb:
                for img_key in ("clean_image_url", "reconstructed_image_url", "image_url"):
                    val = m.get(img_key)
                    if isinstance(val, str) and val.startswith("data:") and len(val) > 200_000:
                        m.pop(img_key, None)
            members_by_group.setdefault(gid, []).append(m)
        for it in items:
            gid = it.get("group_id")
            if gid:
                host_id = it.get("id")
                members = [
                    m for m in members_by_group.get(gid, []) if m.get("id") != host_id
                ]
                it["group_members"] = members
                if members:
                    from app.services.group_set_naming import derive_group_set_name, is_multi_piece_group

                    all_group_docs = [it, *members]
                    if is_multi_piece_group(all_group_docs):
                        it["is_group_set"] = True
                        if not it.get("group_name"):
                            it["group_name"] = derive_group_set_name(all_group_docs)

    if layer_filtered_total is not None:
        total = layer_filtered_total
    elif not (source or category or search or marketplace_intent or updated_after):
        total = await repos.count(db.closet_items, {"user_id": user["id"]})
    else:
        total = await repos.count(db.closet_items, query)
    total_all = await repos.count(db.closet_items, {"user_id": user["id"]})
    # Surface the response shape in logs so deployment/cache issues are
    # immediately diagnosable. If a user reports "I have 311 items but
    # see only 100", we can grep this line to confirm whether the
    # backend ACTUALLY returned 100 (cap somewhere upstream) vs
    # returned 311 (frontend / browser cache problem).
    logger.info(
        "GET /closet user=%s returning items=%d total=%d total_all=%d limit=%d skip=%d "
        "filters={source=%s category=%s search=%s}",
        user["id"], len(items), total, total_all, limit, skip,
        source or "-", category or "-", search or "-",
    )
    return {"items": items, "total": total, "total_all": total_all, "limit": limit, "skip": skip}


# ─────────────────────────────────────────────────────────────────────
# Phase Z2.3 — server → client streaming hash-repair
# ─────────────────────────────────────────────────────────────────────

@router.get("/{item_id}")
async def get_item(
    item_id: str,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    item = await repos.find_one(
        db.closet_items, {"id": item_id, "user_id": user["id"]}
    )
    if not item:
        raise HTTPException(404, "Item not found")
    await _maybe_retry_stale_matte(item, background_tasks)

    # Hydrate group members
    group_id = item.get("group_id")
    members = []
    if group_id:
        cursor = db.closet_items.find({
            "group_id": group_id,
            "id": {"$ne": item_id},
            "user_id": user["id"]
        })
        members = [doc async for doc in cursor]
        for m in members:
            if "_id" in m:
                m.pop("_id")
    item["group_members"] = members
    if members:
        from app.services.group_set_naming import derive_group_set_name, is_multi_piece_group

        all_group_docs = [item, *members]
        if is_multi_piece_group(all_group_docs):
            item["is_group_set"] = True
            if not item.get("group_name"):
                item["group_name"] = derive_group_set_name(all_group_docs)
    from app.services.vision.validation import normalize_dress_taxonomy

    normalize_dress_taxonomy(item)
    return item



@router.patch("/{item_id}")
async def update_item(
    item_id: str, payload: UpdateItemIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    from app.services.garment_visuals import GarmentVisuals

    patch = payload.model_dump(exclude_none=True)
    if "reconstructed_image_url" in patch:
        if patch["reconstructed_image_url"] in ("None", "null", "undefined", ""):
            patch["reconstructed_image_url"] = None
        elif patch["reconstructed_image_url"]:
            patch["reconstructed_image_url"] = await GarmentVisuals.upload_visual_url(
                patch["reconstructed_image_url"], fit_to_card=True, max_dim=1024, quality=75
            )
    if "clean_image_url" in patch and patch["clean_image_url"]:
        raw_clean = patch["clean_image_url"]
        if (
            isinstance(raw_clean, str)
            and not raw_clean.startswith(("http://", "https://", "/"))
            and not GarmentVisuals.is_transparent_png(raw_clean)
        ):
            patch.pop("clean_image_url", None)
        else:
            patch["clean_image_url"] = await GarmentVisuals.upload_visual_url(
                raw_clean, fit_to_card=True, max_dim=1024, quality=75
            )
    # The `clear_reconstruction` flag is a command, not a value we persist.
    # Pop it + translate into explicit null-sets on the related columns.
    if patch.pop("clear_reconstruction", False):
        patch["reconstructed_image_url"] = None
        patch["reconstruction_metadata"] = None
    patch["updated_at"] = datetime.now(timezone.utc).isoformat()
    db = get_db()
    # Snapshot prior values so we can detect transitions AFTER the update
    # commits. We snapshot both ``source`` AND ``marketplace_intent`` —
    # the marketplace pipeline can be triggered by either flipping (the
    # closet card "Share" toggle hits ``source``; the item-detail
    # marketplace dropdown hits ``marketplace_intent``), and we need to
    # honour both entry points.
    prior = await db.closet_items.find_one(
        {"id": item_id, "user_id": user["id"]},
        {"_id": 0, "source": 1, "marketplace_intent": 1, "preferred_image_view": 1, "is_starter_capsule": 1, "tags": 1},
    )
    if prior:
        prior_tags = [str(t).strip().lower() for t in (prior.get("tags") or [])]
        is_starter = bool(prior.get("is_starter_capsule") or "starter_capsule" in prior_tags)
        if is_starter and not (patch.get("is_starter_capsule") is False):
            if patch.get("source") == "Shared" or patch.get("marketplace_intent") in {"for_sale", "swap", "donate", "rent"}:
                raise HTTPException(
                    status_code=400,
                    detail={
                        "code": "starter_capsule_photo_required",
                        "message": "Please replace the Starter Basic catalog photo with your own real photo before listing on the Marketplace.",
                    },
                )

    # If the patch explicitly provides a new reconstructed_image_url or changes
    # preferred_image_view, we must invalidate the thumbnail so it doesn't mask it.
    unset_doc = {}
    if ("reconstructed_image_url" in patch and patch["reconstructed_image_url"]) or ("preferred_image_view" in patch):
        unset_doc = {"thumbnail_data_url": ""}

    if unset_doc:
        updated = await db.closet_items.find_one_and_update(
            {"id": item_id, "user_id": user["id"]},
            {"$set": patch, "$unset": unset_doc},
            return_document=ReturnDocument.AFTER,
        )
    else:
        updated = await repos.update(
            db.closet_items, {"id": item_id, "user_id": user["id"]}, patch
        )
        
    if not updated:
        raise HTTPException(404, "Item not found")

    # ---------------------------------------------------------------
    # Marketplace auto-list / auto-retire pipeline.
    #
    # Two trigger paths land here:
    #
    #   1. ``source`` flips Private → Shared (the closet card "Share"
    #      toggle). Mode defaults to ``swap`` because the toggle has
    #      no other signal — the user can refine via the listing's
    #      "Complete listing" CTA.
    #
    #   2. ``marketplace_intent`` flips ``own`` → one of
    #      ``for_sale`` / ``swap`` / ``donate`` (the item-detail page
    #      dropdown). This is the path users actually take, and the
    #      previous code missed it because it gated on ``source``
    #      alone — leaving items stuck as Private despite the user
    #      explicitly asking to sell/swap/donate.
    #
    # When the user reverses either flip (Shared → Private, OR
    # marketplace_intent → ``own``) we retire the auto-created listing
    # so the item disappears from the marketplace.
    # ---------------------------------------------------------------
    from app.services import marketplace_sync

    await marketplace_sync.sync_item_updated(db, item_id, prior, updated, user, patch)

    if updated and "_id" in updated:
        updated.pop("_id")

    from app.services.sync_service import broadcast_sync_event
    await broadcast_sync_event(user["id"], "closet_updated", {"action": "update", "item_id": item_id})

    return updated



@router.delete("/{item_id}")
async def delete_item(
    item_id: str,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user)
) -> Response:
    db = get_db()
    # Fetch first so we have the item's fingerprint (sha256 / phash)
    # BEFORE it's gone. We need them to find any siblings still
    # carrying a red ⭐ that would become orphaned by this delete.
    item = await db.closet_items.find_one(
        {"id": item_id, "user_id": user["id"]},
        {"_id": 0, "id": 1, "source_sha256": 1, "source_phash": 1, "is_duplicate": 1, "group_id": 1, "group_role": 1},
    )
    if not item:
        raise HTTPException(404, "Item not found")

    deleted = await repos.delete(
        db.closet_items, {"id": item_id, "user_id": user["id"]}
    )
    if not deleted:
        raise HTTPException(404, "Item not found")

    # Phase Grouping: Group cleanup and dissolution
    group_id = item.get("group_id")
    group_role = item.get("group_role")
    if group_id:
        if group_role == "host":
            # Dissolve the group: ungroup all members since host is deleted
            await db.closet_items.update_many(
                {"group_id": group_id, "user_id": user["id"]},
                {"$set": {"group_id": None, "group_role": None, "updated_at": datetime.now(timezone.utc).isoformat()}}
            )
        elif group_role == "member":
            # Check remaining items in the group
            remaining = await db.closet_items.find(
                {"group_id": group_id, "user_id": user["id"]}
            ).to_list(None)
            if len(remaining) <= 1:
                # Only 1 item left -> dissolve group
                await db.closet_items.update_many(
                    {"group_id": group_id, "user_id": user["id"]},
                    {"$set": {"group_id": None, "group_role": None, "updated_at": datetime.now(timezone.utc).isoformat()}}
                )
            else:
                # Re-run group analysis on remaining members in background
                background_tasks.add_task(reanalyze_group_helper, group_id, user["id"])

    # Phase Outfits cleanup — remove deleted garment references from outfits
    try:
        await db.outfits.update_many(
            {"user_id": user["id"], "garments.closet_item_id": item_id},
            {"$pull": {"garments": {"closet_item_id": item_id}}}
        )
        await db.outfits.update_many(
            {"user_id": user["id"], "items.closet_item_id": item_id},
            {"$pull": {"items": {"closet_item_id": item_id}}}
        )
        await db.outfits.delete_many(
            {"user_id": user["id"], "garments": {"$size": 0}}
        )
    except Exception as exc:
        logger.warning("outfit cleanup failed for closet item %s: %s", item_id, exc)

    # Marketplace cleanup — when a user deletes a closet item that
    # is linked to one or more listings, silently retire the open
    # listings so the item doesn't linger on the marketplace with
    # dead images. We only touch ``draft`` and ``active`` listings:
    #
    #   * ``draft``    — never published, safe to mark ``removed``.
    #   * ``active``   — visible to buyers, flip to ``removed`` so
    #                    the browse grid and direct links render a
    #                    graceful "no longer available" state
    #                    instead of 404'ing on the missing item.
    #   * ``reserved`` — a buyer is mid-transaction; DO NOT touch.
    #                    The seller can still delete their closet
    #                    row (their records are theirs) but the
    #                    listing stays alive until the reservation
    #                    resolves, which is the buyer-protective
    #                    behaviour we want.
    #   * ``sold``     — already exchanged hands; leave as history.
    #   * ``removed``  — already gone; nothing to do.
    from app.services import marketplace_sync

    await marketplace_sync.retire_listings_for_deleted_item(db, item_id, user["id"])

    # Phase Z2 — star auto-demotion when deleting the unstarred copy of a duplicate pair
    try:
        sha = item.get("source_sha256")
        ph = item.get("source_phash")
        if sha or ph:
            from app.services.image_hash import (
                DEFAULT_HAMMING_THRESHOLD,
                hamming_distance,
            )

            or_clauses: list[dict[str, Any]] = []
            if sha:
                or_clauses.append({"source_sha256": sha})
            if ph:
                or_clauses.append({"source_phash": {"$type": "string"}})
            cursor = db.closet_items.find(
                {"user_id": user["id"], "$or": or_clauses},
                {
                    "_id": 0,
                    "id": 1,
                    "source_sha256": 1,
                    "source_phash": 1,
                    "is_duplicate": 1,
                    "created_at": 1,
                },
            )
            siblings: list[dict[str, Any]] = []
            async for row in cursor:
                same_sha = sha and row.get("source_sha256") == sha
                close_ph = (
                    ph
                    and row.get("source_phash")
                    and hamming_distance(ph, row.get("source_phash"))
                    <= DEFAULT_HAMMING_THRESHOLD
                )
                if same_sha or close_ph:
                    siblings.append(row)

            if siblings and not any(not s.get("is_duplicate") for s in siblings):
                promote = min(siblings, key=lambda s: s.get("created_at") or "")
                await db.closet_items.update_one(
                    {"id": promote["id"], "user_id": user["id"]},
                    {
                        "$set": {
                            "is_duplicate": False,
                            "updated_at": datetime.now(timezone.utc).isoformat(),
                        }
                    },
                )
                logger.info(
                    "closet delete: promoted %s (group size=%d) after deleting %s",
                    promote["id"],
                    len(siblings),
                    item_id,
                )
    except Exception as exc:  # noqa: BLE001
        logger.warning("star auto-demotion failed for %s: %s", item_id, exc)

    from app.services.sync_service import broadcast_sync_event
    await broadcast_sync_event(user["id"], "closet_updated", {"action": "delete", "item_id": item_id})

    return Response(status_code=204)


