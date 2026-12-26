"""Deep Closet Item Lifecycle module extracted from closet/items.py (ADR-0017).

Breaks the router-to-router import (``closet/ingestion.py -> closet/items.py``) so both
HTTP routers delegate garment creation/persistence/sync to one cohesive service module.
"""
from __future__ import annotations

import asyncio
import base64
from datetime import datetime, timezone
from typing import Any

from fastapi import BackgroundTasks, HTTPException

from app.db.database import get_db
from app.models.schemas import (
    ClosetItem,
    FinancialMetadata,
    Listing,
    MarketplaceIntent,
    Source,
)
from app.services import repos
from app.services.fees import compute_fees
from app.services.fashion_clip import fashion_clip_service
from app.services.image_compression import (
    compress_b64_image,
    compress_image_url_or_b64,
)
from app.api.v1.closet.common import (
    _track_task,
    _bytes_from_data_url,
    _maybe_retry_stale_matte,
    _run_background_matte,
    _run_background_matte_and_analyze,
    _run_background_reconstruction,
    CreateItemIn,
    logger,
)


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

        _raw_tags = getattr(payload, "tags", None) or []
        is_starter_item = bool(
            getattr(payload, "is_starter_capsule", False)
            or ("starter_capsule" in [str(t).strip().lower() for t in _raw_tags])
        )

        # Onboarding starter capsule items are excluded from Free-tier capacity & AI credits
        if not is_starter_item:
            current_count = await db.closet_items.count_documents({
                "user_id": user["id"],
                "archived": {"$ne": True},
                "is_starter_capsule": {"$ne": True},
                "tags": {"$nin": ["starter_capsule"]},
            })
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
                from app.services.credit_manager import charge_credits
                if not await charge_credits(db, user, cost=1, operation="add_item", raise_on_insufficient=False):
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
    from app.services.garment_taxonomy import has_specific_hijab_keyword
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
        original_image_url=payload.original_image_url or payload.image_url,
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
    elif payload.source == "Retail" and not doc.get("clean_image_url") and not raw_for_bg:
        retail_img_url = str(doc.get("original_image_url") or "").strip()
        if retail_img_url.startswith(("http://", "https://")):
            from app.services.closet_service import run_background_retail_matte_and_analyze
            from app.services.translation_service import normalize_lang
            from app.services.vision import resolve_garment_gender

            user_lang = normalize_lang(
                (payload.language or "").strip() or (user or {}).get("preferred_language") or "en"
            )
            user_gender = resolve_garment_gender(user)
            retail_locked = ["brand", "size", "price_cents", "currency", "category"]
            if not doc.get("state"):
                doc["state"] = "new"
            if not doc.get("condition"):
                doc["condition"] = "excellent"
            if "state" not in retail_locked:
                retail_locked.append("state")
            if "condition" not in retail_locked:
                retail_locked.append("condition")
            title_low = str(payload.title or "").strip().lower()
            is_junk_title = (
                not title_low
                or "product summary" in title_low
                or "סיכום המוצר" in title_low
                or "shared size chart" in title_low
                or title_low in ("store item", "retail garment", "unknown")
            )
            if not is_junk_title:
                retail_locked.append("title")
            doc["clean_image_status"] = "pending"
            _schedule_bg(
                run_background_retail_matte_and_analyze,
                item_id_for_bg,
                retail_img_url,
                payload.category,
                retail_locked,
                user_lang,
                user_gender,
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
