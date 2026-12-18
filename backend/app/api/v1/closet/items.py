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
from app.services.canonical import canonicalize_currency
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

from .common import _track_task

async def save_closet_item_document(
    user: dict[str, Any],
    payload: CreateItemIn,
    background_tasks: BackgroundTasks | None = None,
) -> dict[str, Any]:
    def _schedule_bg(func, *args):
        if background_tasks is not None:
            background_tasks.add_task(func, *args)
        else:
            _track_task(asyncio.create_task(func(*args)))

    db = get_db()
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
            
    if user_tier == "free":
        from app.services.credit_manager import (
            MIN_CLUSTER_RECONSTRUCTION_CREDITS,
            can_use_cluster_pipeline,
            get_available_reconstruction_credits,
        )
        from app.services.vision.geometry import is_cluster_or_rack_analysis
        payload_dict = payload.model_dump() if hasattr(payload, "model_dump") else payload.dict()
        if not can_use_cluster_pipeline(user) and is_cluster_or_rack_analysis(payload_dict):
            raise HTTPException(
                status_code=403,
                detail={
                    "code": "mass_pipeline_tier_restricted",
                    "i18n_key": "addItem.pipeline.massClusterFreeBlocked",
                    "required_credits": MIN_CLUSTER_RECONSTRUCTION_CREDITS,
                    "available_credits": get_available_reconstruction_credits(user),
                    "message": (
                        f"Cluster garment uploading (garments hanging in a closet, on hangers, on a shoe rack, or in a pile) "
                        f"uses Nano Banana AI studio reconstruction and requires a Manager or Professional plan, or at least "
                        f"{MIN_CLUSTER_RECONSTRUCTION_CREDITS} AI reconstruction credits on the Free plan."
                    ),
                },
            )

        current_count = await db.closet_items.count_documents({"user_id": user["id"], "archived": {"$ne": True}})
        capacity_limit = min(150, 100 + user.get("closet_capacity_bonus", 0))
        if current_count >= capacity_limit:
            raise HTTPException(
                status_code=402,
                detail={
                    "code": "closet_capacity_exceeded",
                    "message": f"You have reached your free closet capacity of {capacity_limit} items. Upgrade to Manager or Professional to add more items.",
                    "capacity": capacity_limit,
                    "current_count": current_count
                }
            )

        if (payload.image_base64 or payload.crop_base64) and not getattr(payload, "from_one_pass", False):
            from app.services.billing_service import deduct_user_credits
            if not await deduct_user_credits(db, user, cost=1, operation="add_item"):
                raise HTTPException(
                    status_code=402,
                    detail={
                        "code": "daily_ai_limit_reached",
                        "message": "Daily AI operation limit of 10 requests reached. Upgrade your plan to use more AI actions.",
                        "feature": "moreAiActions",
                    }
                )

    # Compress input base64 images to avoid bloating MongoDB
    if payload.image_base64:
        payload.image_base64 = compress_b64_image(payload.image_base64, max_dim=1024, quality=75)
        try:
            import io
            from PIL import Image
            temp_raw = base64.b64decode(payload.image_base64)
            temp_img = Image.open(io.BytesIO(temp_raw))
            payload.image_mime = "image/png" if temp_img.mode in ("RGBA", "LA") else "image/jpeg"
        except Exception:
            pass

    if payload.crop_base64:
        payload.crop_base64 = compress_b64_image(payload.crop_base64, max_dim=1024, quality=75)

    if payload.reconstructed_image_b64:
        payload.reconstructed_image_b64 = compress_b64_image(payload.reconstructed_image_b64, max_dim=1024, quality=75)

    raw_bytes: bytes | None = None
    parent_raw_bytes: bytes | None = None
    if payload.crop_base64:
        try:
            crop_clean = payload.crop_base64
            if "," in crop_clean:
                crop_clean = crop_clean.split(",", 1)[1]
            raw_bytes = base64.b64decode(crop_clean, validate=False)
        except Exception:
            pass
    if payload.image_base64:
        try:
            img_clean = payload.image_base64
            if "," in img_clean:
                img_clean = img_clean.split(",", 1)[1]
            parent_raw_bytes = base64.b64decode(img_clean, validate=False)
            if not raw_bytes:
                raw_bytes = parent_raw_bytes
        except Exception as exc:  # noqa: BLE001
            if not raw_bytes:
                raise HTTPException(400, f"Invalid image_base64: {exc}") from exc

    tags_list = list(payload.tags) if payload.tags else []
    if not tags_list:
        auto_tags = set()
        if payload.sub_category:
            auto_tags.add(payload.sub_category.strip().lower())
        elif payload.category:
            auto_tags.add(payload.category.strip().lower())
        if payload.dress_code:
            auto_tags.add(payload.dress_code.strip().lower())
        if payload.color:
            auto_tags.add(payload.color.strip().lower())
        if payload.brand:
            auto_tags.add(payload.brand.strip().lower())
        if payload.pattern and payload.pattern != "solid":
            auto_tags.add(payload.pattern.strip().lower())
        if payload.season and "all" not in payload.season:
            for s in payload.season:
                auto_tags.add(s.strip().lower())
        tags_list = [t for t in auto_tags if t]

    eff_tradition = payload.tradition
    eff_gender = payload.gender
    eff_season = payload.season
    from app.services.vision.wearable_taxonomy import has_specific_hijab_keyword
    hijab_blob = f"{payload.sub_category or ''} {payload.item_type or ''} {payload.name or ''} {payload.title or ''} {payload.caption or ''}"
    is_specific_hijab = has_specific_hijab_keyword(hijab_blob)
    if is_specific_hijab:
        eff_gender = "women"
        if not eff_season or (
            isinstance(eff_season, list)
            and "all" not in eff_season
            and "winter" not in eff_season
        ):
            eff_season = ["all"]
    if not (eff_tradition and str(eff_tradition).strip()):
        from app.services.vision.validation import _infer_cultural_tradition
        inferred_trad = _infer_cultural_tradition({
            "name": payload.name,
            "title": payload.title,
            "caption": payload.caption,
            "sub_category": payload.sub_category,
            "item_type": payload.item_type,
        })
        if inferred_trad:
            eff_tradition = inferred_trad

    item = ClosetItem(
        user_id=user["id"],
        source=payload.source,
        name=payload.name,
        title=payload.title,
        caption=payload.caption,
        category=payload.category,
        sub_category=payload.sub_category,
        item_type=payload.item_type,
        brand=payload.brand,
        gender=eff_gender,
        dress_code=payload.dress_code,
        fit=payload.fit,
        season=eff_season,
        tradition=eff_tradition,
        size=payload.size,
        color=payload.color,
        colors=payload.colors,
        material=payload.material,
        fabric_materials=payload.fabric_materials,
        pattern=payload.pattern,
        state=payload.state,
        condition=payload.condition,
        quality=payload.quality,
        repair_advice=payload.repair_advice,
        price_cents=payload.price_cents,
        currency=payload.currency,
        marketplace_intent=payload.marketplace_intent,
        formality=payload.formality,
        cultural_tags=payload.cultural_tags,
        tags=tags_list,
        original_image_url=payload.original_image_url,
        clean_image_url=payload.clean_image_url,
        clean_image_status=payload.clean_image_status,
        purchase_price_cents=payload.purchase_price_cents,
        purchase_currency=payload.purchase_currency,
        purchase_date=payload.purchase_date,
        notes=payload.notes,
        retail_metadata=payload.retail_metadata,
        reconstruction_metadata=payload.reconstruction_metadata,
        image_quality_status=payload.image_quality_status,
        image_quality_reason=payload.image_quality_reason,
        reconstruction_prompt=payload.reconstruction_prompt,
        footwear_anatomy=payload.footwear_anatomy,
        garment_anatomy=payload.garment_anatomy,
        dpp_data=payload.dpp_data,
        # Phase Z2 — photo fingerprint passthrough (used by the
        # pre-flight duplicate check). All optional; legacy clients
        # that don't send them simply produce items with these fields
        # left as ``None`` / ``False``.
        source_sha256=payload.source_sha256,
        source_filename=payload.source_filename,
        source_size_bytes=payload.source_size_bytes,
        source_phash=payload.source_phash,
        source_color_sig=payload.source_color_sig,
        is_duplicate=payload.is_duplicate,
        in_suitcase=payload.in_suitcase or False,
        is_starter_capsule=bool(
            getattr(payload, "is_starter_capsule", False)
            or ("starter_capsule" in [str(t).strip().lower() for t in (tags_list or [])])
        ),
    )
    doc = item.model_dump()

    # For a cropped garment item, its original source image IS the crop.
    # If no crop is provided, fall back to the uploaded parent image.
    crop_data_url = None
    if payload.crop_base64:
        if payload.crop_base64.startswith("data:"):
            crop_data_url = payload.crop_base64
        else:
            _mime = payload.image_mime or "image/jpeg"
            if not _mime.startswith("image/"):
                _mime = "image/jpeg"
            crop_data_url = f"data:{_mime};base64,{payload.crop_base64}"
        doc["segmented_image_url"] = crop_data_url
        doc["original_image_url"] = crop_data_url

    if payload.image_base64 and not doc.get("original_image_url"):
        if payload.image_base64.startswith("data:"):
            doc["original_image_url"] = payload.image_base64
        else:
            _mime = payload.image_mime or "image/jpeg"
            if not _mime.startswith("image/"):
                _mime = "image/jpeg"
            doc["original_image_url"] = f"data:{_mime};base64,{payload.image_base64}"

    from app.services.garment_visuals import GarmentVisuals

    if payload.clean_image_url:
        is_valid_clean = (
            payload.clean_image_url.startswith(("http://", "https://", "/"))
            or GarmentVisuals.is_transparent_png(payload.clean_image_url)
        )
        if is_valid_clean:
            doc["clean_image_url"] = payload.clean_image_url
            doc["clean_image_status"] = "ready"
    elif not payload.defer_matte:
        # If the crop or image is a genuinely matted PNG with meaningful alpha
        # (and matting wasn't deferred), promote it to clean_image_url immediately.
        primary_url = doc.get("segmented_image_url") or doc.get("original_image_url")
        if primary_url and GarmentVisuals.is_transparent_png(primary_url):
            doc["clean_image_url"] = primary_url
            doc["clean_image_status"] = "ready"

    # Phase Z2.1 — compute canonical fingerprints server-side if omitted by client.
    if raw_bytes:
        fp = GarmentVisuals.compute_visual_fingerprints(raw_bytes)
        if not doc.get("source_phash") and fp.source_phash:
            doc["source_phash"] = fp.source_phash
        if not doc.get("source_sha256") and fp.source_sha256:
            doc["source_sha256"] = fp.source_sha256
        if not doc.get("source_color_sig") and fp.source_color_sig:
            doc["source_color_sig"] = fp.source_color_sig

    if parent_raw_bytes and not doc.get("parent_image_sha256"):
        parent_fp = GarmentVisuals.compute_visual_fingerprints(parent_raw_bytes)
        if parent_fp.source_sha256:
            doc["parent_image_sha256"] = parent_fp.source_sha256

    # Phase Q — persist the reconstructed image (data URL or uploaded file) when supplied.
    if payload.reconstructed_image_b64:
        if payload.reconstructed_image_b64.startswith("data:"):
            doc["reconstructed_image_url"] = payload.reconstructed_image_b64
        else:
            mime = (payload.reconstruction_metadata or {}).get("mime_type", "image/png")
            doc["reconstructed_image_url"] = f"data:{mime};base64,{payload.reconstructed_image_b64}"

    # Normalize all image data URLs (deskew upright + 0.90 safety margin on 900x1200 canvas)
    # and upload to static storage via UploadManager to prevent response bloat and popping.
    from app.services.vision.image import fit_image_data_url_to_card
    from app.services.upload_manager import UploadManager
    for img_key in ("clean_image_url", "reconstructed_image_url", "segmented_image_url", "cutout_url"):
        if doc.get(img_key) and isinstance(doc[img_key], str) and doc[img_key].startswith("data:image/"):
            fitted = fit_image_data_url_to_card(doc[img_key]) or doc[img_key]
            doc[img_key] = await UploadManager.upload_data_url(fitted)

    pref_view = getattr(payload, "preferred_image_view", None)
    if pref_view:
        doc["preferred_image_view"] = pref_view
    elif doc.get("reconstructed_image_url"):
        doc["preferred_image_view"] = "reconstructed"
    elif doc.get("clean_image_url"):
        doc["preferred_image_view"] = "clean"


    # Phase R (July 2026) — receipt-import provenance persistence.
    # Store receipt flags before any background task is queued so the
    # document is complete even if the task fires before the insert
    # completes (unlikely with MongoDB's durability guarantees, but
    # belt-and-braces).
    if payload.from_receipt:
        doc["from_receipt"] = True
        doc["receipt_locked_fields"] = list(payload.receipt_locked_fields or [])
        # Default state to "new" for new receipt purchases
        doc["state"] = "new"

    # Best-effort segmentation (non-blocking for POC latency): try once, soft-fail.
    # Phase O.6 — when the item came from the single-pass /analyze path,
    # the photo is already bbox-cropped to a single garment. Skip the
    # synchronous SegFormer call (~2-4s on the hot path) and instead
    # queue rembg as a fire-and-forget BackgroundTask that populates
    # ``clean_image_url`` a few seconds later. Legacy clients (no
    # ``from_one_pass`` flag) keep the existing synchronous SegFormer
    # path bit-for-bit.
    #
    # Patch 8 (May 2026) — the legacy multi-crop ``/analyze`` path now
    # *also* defers rembg (``settings.DEFER_REMBG_ON_ANALYZE``). The
    # analyzer marks each item with ``defer_matte=true`` and the
    # frontend echoes it here so we queue the same background task as
    # the one-pass path. Either flag triggers the same code.
    #
    # Standard closet uploads already receive their clean crop from
    # the analyzer. We do not run post-save background rembg matting on
    # standard items to prevent unwanted image artifacts/over-cropping.
    needs_bg_matte = bool(
        not doc.get("clean_image_url")
        and (payload.defer_matte or payload.from_one_pass)
    )

    # Resolve the raw bytes for the background task once, shared by all branches.
    raw_for_bg: bytes | None = None
    if payload.crop_base64:
        if payload.crop_base64.startswith("data:"):
            raw_for_bg = _bytes_from_data_url(payload.crop_base64)
        else:
            try:
                raw_for_bg = base64.b64decode(payload.crop_base64, validate=True)
            except Exception:
                pass
    if not raw_for_bg:
        raw_for_bg = raw_bytes

    item_id_for_bg = doc["id"]

    if payload.from_receipt and raw_for_bg:
        # Receipt item WITH image → full pipeline: rembg + SegFormer +
        # Gemini analysis. The task chains the matte step first, then
        # merges the VLM result while honouring receipt_locked_fields.
        from app.services.translation_service import normalize_lang
        from app.services.vision import resolve_garment_gender

        user_lang = normalize_lang(
            (payload.language or "").strip() or (user or {}).get("preferred_language") or "en"
        )
        user_gender = resolve_garment_gender(user)
        doc["clean_image_status"] = "pending"
        _schedule_bg(
            _run_background_matte_and_analyze,
            item_id_for_bg,
            raw_for_bg,
            payload.category,
            list(payload.receipt_locked_fields or []),
            user_lang,
            user_gender,
        )
    elif needs_bg_matte and raw_for_bg:
        # Standard single-pass or deferred-matte path (no Gemini analysis).
        doc["clean_image_status"] = "pending"
        _schedule_bg(
            _run_background_matte,
            item_id_for_bg,
            raw_for_bg,
            payload.category,
        )
    elif payload.from_receipt and not raw_for_bg:
        # Receipt item WITHOUT image → no pipeline at all. The receipt
        # fields are the complete data; nothing to matte or analyse.
        logger.info(
            "Receipt import: no image for item %s — skipping pipeline",
            item_id_for_bg,
        )
    elif raw_bytes:
        # Legacy HF Inference API segmentation fallback was removed in May
        # 2026 — the in-pod SegFormer path (``clothing_parser``) above and
        # the deferred rembg matte task cover this case, so a missing
        # ``segmented_image_url`` here is expected when neither was wired.
        pass

    # NEW: Trigger the Dynamic Transcoding Pipeline for BlurHash, WebP, AVIF
    if raw_bytes:
        from app.services.encoder_pipeline import process_image_pipeline
        _schedule_bg(
            process_image_pipeline,
            item_id_for_bg,
            user["id"],
            raw_bytes,
            payload.image_mime or "image/jpeg",
            raw_for_bg,
        )

    # Patch M14 (May 2026) — Post-save Nano Banana reconstruction. The
    # analyzer marked this item with ``needs_reconstruction=true`` so
    # the /analyze response could leave inside the ingress 60 s ceiling
    # without paying the ~20-40 s Gemini image-gen cost per crop. Queue
    # the actual generation as a fire-and-forget BackgroundTask now —
    # the saved item gets its ``reconstructed_image_url`` patched in
    # seconds-to-minutes later. Nano Banana is restricted to users with their own Gemini key.
    from app.services.auth import resolve_user_custom_gemini_api_key
    from app.services.credit_manager import get_available_reconstruction_credits, get_user_tier
    custom_gemini_key = resolve_user_custom_gemini_api_key(user)
    user_tier = get_user_tier(user)
    can_reconstruct = bool(custom_gemini_key or user_tier in ("manager", "professional") or get_available_reconstruction_credits(user) > 0)
    if payload.needs_reconstruction and raw_bytes and can_reconstruct:
        if not doc.get("reconstruction_metadata") or not isinstance(doc.get("reconstruction_metadata"), dict):
            doc["reconstruction_metadata"] = {"deferred": True, "status": "pending"}
        else:
            doc["reconstruction_metadata"]["deferred"] = True
        # We use the item's existing analysis fields as the prompt
        # source. Build the same shape ``reconstruct()`` expects.
        recon_analysis: dict[str, Any] = {
            "category": payload.category,
            "sub_category": payload.sub_category,
            "item_type": payload.item_type,
            "color": payload.color,
            "material": payload.material,
            "pattern": payload.pattern,
            "brand": payload.brand,
            "dress_code": (
                payload.dress_code.value
                if hasattr(payload.dress_code, "value")
                else payload.dress_code
            ),
            "title": payload.title,
            "name": payload.name,
            "image_quality_status": payload.image_quality_status,
            "image_quality_reason": payload.image_quality_reason,
            "reconstruction_prompt": payload.reconstruction_prompt,
        }
        _schedule_bg(
            _run_background_reconstruction,
            doc["id"],
            raw_for_bg or raw_bytes,
            recon_analysis,
            payload.reconstruction_reasons,
        )
    else:
        if isinstance(doc.get("reconstruction_metadata"), dict):
            doc["reconstruction_metadata"]["deferred"] = False
            if doc["reconstruction_metadata"].get("status") == "pending":
                doc["reconstruction_metadata"]["status"] = "skipped"

    # Best-effort FashionCLIP embedding: persist a 512-d L2-normalised
    # vector so the closet can later be searched by similarity
    # ("/closet/search") and listings can be matched against each other.
    # Failure is soft \u2014 the item still saves without an embedding.
    if raw_bytes and fashion_clip_service is not None:
        try:
            vec = await fashion_clip_service.embed_image(raw_bytes)
            if vec:
                doc["clip_embedding"] = vec
                doc["clip_model"] = fashion_clip_service.model_id
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "FashionCLIP embedding skipped for item %s: %s", item.id, exc
            )

    # If the user tagged this item for the marketplace, auto-create a listing.
    # Modes: for_sale -> sell, donate -> donate, swap -> swap. 'own' stays private.
    from app.services import marketplace_sync

    listing_id: str | None = await marketplace_sync.sync_item_created(
        db, doc, user, notes_override=payload.notes or payload.caption
    )

    # Pre-generate thumbnail and placeholder to avoid client-side empty card/grey flashes.
    try:
        from app.services.thumbnails import ensure_thumbnail_and_placeholder
        thumb, place = await ensure_thumbnail_and_placeholder(doc)
        if thumb:
            doc["thumbnail_data_url"] = thumb
        if place:
            doc["placeholder_data_url"] = place
    except Exception as exc:
        logger.warning("Pre-generating thumbnail in create_item failed: %s", exc)

    await repos.insert(db.closet_items, doc)
    # Drop analysis-phase temporaries immediately after save ONLY IF clean_image_url is present.
    # If clean_image_url is not ready yet, keep original_image_url so the item is never left without an image.
    if doc.get("clean_image_url"):
        await db.closet_items.update_one(
            {"id": doc["id"]},
            {"$unset": {"original_image_url": "", "segmented_image_url": ""}},
        )
    else:
        await db.closet_items.update_one(
            {"id": doc["id"]},
            {"$unset": {"segmented_image_url": ""}},
        )

    if payload.in_suitcase:
        active_s = await db.suitcases.find_one({"user_id": user["id"], "status": {"$ne": "completed"}})
        if active_s:
            p_list = active_s.get("packing_list") or []
            p_list.append({
                "id": doc["id"],
                "title": doc.get("title") or doc.get("name") or payload.title,
                "category": (payload.category or "Accessories").lower(),
                "checked": True,
                "is_missing": False,
                "recommendation_source": None,
                "recommendation_url": None,
            })
            await db.suitcases.update_one(
                {"id": active_s["id"]},
                {"$set": {"packing_list": p_list, "updated_at": datetime.now(timezone.utc).isoformat()}}
            )

    from app.services.sync_service import broadcast_sync_event
    await broadcast_sync_event(user["id"], "closet_updated", {"action": "create", "item_id": doc.get("id")})

    return doc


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
        _CATEGORY_SYNONYMS: dict[str, list[str]] = {
            "top":                ["top", "tops", "base layer", "base_layer"],
            "base_layer":         ["base layer", "base_layer", "top", "tops"],
            "base layer":         ["base layer", "base_layer", "top", "tops"],
            "mid_layer":          ["mid layer", "mid_layer", "outerwear", "top", "tops"],
            "mid layer":          ["mid layer", "mid_layer", "outerwear", "top", "tops"],
            "outer_layer":        ["outer layer / shell", "outer layer", "outer_layer", "shell", "outerwear"],
            "outer layer":        ["outer layer / shell", "outer layer", "outer_layer", "shell", "outerwear"],
            "outer layer / shell":["outer layer / shell", "outer layer", "outer_layer", "shell", "outerwear"],
            "outerwear":          ["outerwear", "mid layer", "mid_layer", "outer layer / shell", "outer layer", "outer_layer", "shell"],
            "bottom":             ["bottom", "bottoms"],
            "shoes":              ["shoes", "footwear"],
            "accessory":          ["accessory", "accessories"],
            "dress":              ["dress", "dresses", "full body"],
        }
        requested = (category or "").strip().lower()
        layer_filter_key: str | None = None
        if requested in ("base_layer", "base layer"):
            layer_filter_key = "base_layer"
        elif requested in ("mid_layer", "mid layer"):
            layer_filter_key = "mid_layer"
        elif requested in ("outer_layer", "outer layer", "outer layer / shell"):
            layer_filter_key = "outer_layer"
        synonyms = _CATEGORY_SYNONYMS.get(requested, [requested])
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
    for it in items:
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


