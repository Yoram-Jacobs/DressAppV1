"""User profile routes."""
from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.config import settings
from app.db.database import get_db
from app.models.schemas import CulturalContext, StyleProfile
from app.services.auth import (
    CSRF_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    create_scoped_token,
    encrypt_api_key,
    ensure_csrf_cookie,
    get_current_user,
    get_current_user_optional,
    revoke_token,
    sanitize_user_doc,
    verify_password,
)
from app.services.avatar_service import calculate_shape_parameters

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/users", tags=["users"])


class UpdateUserIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    display_name: str | None = None
    avatar_url: str | None = None
    locale: str | None = None
    preferred_language: str | None = None
    preferred_voice_id: str | None = None
    home_location: dict[str, Any] | None = None
    style_profile: StyleProfile | None = None
    cultural_context: CulturalContext | None = None

    # --- Extended profile (Phase T) ---
    first_name: str | None = None
    last_name: str | None = None
    company_name: str | None = None
    phone: str | None = None
    date_of_birth: str | None = None
    birthday: str | None = None
    sex: str | None = None
    gender: str | None = None
    personal_status: str | None = None
    marital_status: str | None = None
    address: dict[str, Any] | None = None
    city: str | None = None
    country: str | None = None
    units: dict[str, Any] | None = None
    face_photo_url: str | None = None
    body_photo_url: str | None = None
    skin_tone: str | None = None
    body_measurements: dict[str, Any] | None = None
    measurements: dict[str, Any] | None = None
    hair: dict[str, Any] | None = None

    # --- Phase U: Professional ---
    professional: dict[str, Any] | None = None
    is_stylist: bool | None = None
    stylist_bio: str | None = None
    hourly_rate: float | None = None
    booking_url: str | None = None
    specialties: list[str] | None = None

    # --- Shopping Assistant ---
    shopping_assistant: dict[str, Any] | None = None

    # --- Phase 4P: PayPal payouts ---
    paypal_receiver_email: str | None = None

    # --- Phase TS-2 (Trend-Scout personalization) ---
    occupation: str | None = None

    # --- Migration & Competitor Onboarding ---
    migration_flag: str | None = None
    migration_details: dict[str, Any] | None = None

    # --- AI Stylist Scheduler Settings (Phase Scheduler) ---
    scheduler_settings: dict[str, Any] | None = None
    scheduler_enabled: bool | None = None
    morning_notification_time: str | None = None

    # --- AI Settings (F3 pay-as-you-go) ---
    ai_configuration: dict[str, Any] | None = None


class MigrationFlagIn(BaseModel):
    migration_flag: str  # "New" | "Migrate"
    app_name: str | None = None
    app_url: str | None = None
    credentials: str | None = None
    notes: str | None = None


@router.get("/me")
async def get_me(
    request: Request,
    response: Response,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    ensure_csrf_cookie(request, response)
    safe = sanitize_user_doc(user)
    safe["google_connected"] = bool(user.get("google_oauth"))
    safe["has_password"] = bool(user.get("password_hash"))
    
    # Normalize aliases so all frontends receive expected keys
    if "date_of_birth" in safe and "birthday" not in safe:
        safe["birthday"] = safe["date_of_birth"]
    if "birthday" in safe and "date_of_birth" not in safe:
        safe["date_of_birth"] = safe["birthday"]
    if "sex" in safe and "gender" not in safe:
        safe["gender"] = safe["sex"]
    if "gender" in safe and "sex" not in safe:
        safe["sex"] = safe["gender"]
    if "personal_status" in safe and "marital_status" not in safe:
        safe["marital_status"] = safe["personal_status"]
    if "marital_status" in safe and "personal_status" not in safe:
        safe["personal_status"] = safe["marital_status"]
        
    addr = safe.get("address") or safe.get("home_location") or {}
    if isinstance(addr, dict):
        if "city" not in safe and addr.get("city"):
            safe["city"] = addr.get("city")
        if "country" not in safe and addr.get("country"):
            safe["country"] = addr.get("country")
            
    if "body_measurements" in safe and "measurements" not in safe:
        safe["measurements"] = safe["body_measurements"]
    if "measurements" in safe and "body_measurements" not in safe:
        safe["body_measurements"] = safe["measurements"]

    # Normalize subscription & tier
    sub = safe.get("subscription") or {}
    if isinstance(sub, dict):
        if sub.get("is_active") and sub.get("tier"):
            safe["subscription_tier"] = sub.get("tier")
        else:
            safe["subscription_tier"] = "free"
    else:
        safe["subscription_tier"] = "free"

    # Compute real AI credit balance from credit_buckets (Nano Banana Reconstructions)
    from app.models.credit import CreditBucket, get_total_credits
    from app.services.credit_manager import (
        compute_nano_banana_monthly_state,
        compute_onprem_credit_state,
    )
    raw_buckets = safe.get("credit_buckets") or []
    try:
        parsed_buckets = [CreditBucket(**b) if isinstance(b, dict) else b for b in raw_buckets]
        computed_credits = get_total_credits(parsed_buckets)
    except Exception:
        computed_credits = 0
    safe["total_credits"] = computed_credits
    safe["ai_credits"] = computed_credits

    onprem_state = compute_onprem_credit_state(safe)
    safe["onprem_credits_balance"] = onprem_state["onprem_credits_balance"]
    safe["onprem_credits"] = onprem_state

    nb_state = compute_nano_banana_monthly_state(safe)
    safe["nano_banana_monthly"] = nb_state

    # Mask API keys to keep them secured and normalize retired Eyes defaults to Gemini 3.5 Flash-Lite
    from app.services.auth import resolve_user_ai_model

    resolved_model = resolve_user_ai_model(safe)
    if "ai_configuration" in safe and isinstance(safe["ai_configuration"], dict):
        ai_config = dict(safe["ai_configuration"])
        raw_prov = str(ai_config.get("selected_provider") or "").strip().lower()
        if not raw_prov or raw_prov in ("dressapp", "eyes"):
            ai_config["selected_provider"] = "gemini"
        raw_mode = str(ai_config.get("provider_mode") or "").strip().lower()
        if not raw_mode or raw_mode in ("dressapp", "eyes"):
            ai_config["provider_mode"] = "gemini"
        ai_config["selected_model"] = resolved_model
        ai_config["current_credits"] = computed_credits
        ai_config["onprem_credits_balance"] = onprem_state["onprem_credits_balance"]
        ai_config["onprem_credits_accrued"] = onprem_state["onprem_credits_accrued"]
        ai_config["onprem_credits_used"] = onprem_state["onprem_credits_used"]
        ai_config["onprem_max_credits"] = onprem_state["onprem_max_credits"]
        ai_config["nano_banana_monthly_limit"] = nb_state["nano_banana_monthly_limit"]
        ai_config["nano_banana_monthly_used"] = nb_state["nano_banana_monthly_used"]
        ai_config["nano_banana_monthly_remaining"] = nb_state["nano_banana_monthly_remaining"]
        if "custom_keys" in ai_config:
            custom_keys = dict(ai_config["custom_keys"])
            for key_name in list(custom_keys.keys()):
                if custom_keys[key_name]:
                    custom_keys[key_name] = True
                else:
                    custom_keys[key_name] = False
            ai_config["custom_keys"] = custom_keys
        safe["ai_configuration"] = ai_config
    elif "ai_configuration" not in safe or not safe["ai_configuration"]:
        safe["ai_configuration"] = {
            "provider_mode": "gemini",
            "selected_provider": "gemini",
            "selected_model": resolved_model,
            "custom_keys": {},
            "current_credits": computed_credits,
            "onprem_credits_balance": onprem_state["onprem_credits_balance"],
            "onprem_credits_accrued": onprem_state["onprem_credits_accrued"],
            "onprem_credits_used": onprem_state["onprem_credits_used"],
            "onprem_max_credits": onprem_state["onprem_max_credits"],
            "nano_banana_monthly_limit": nb_state["nano_banana_monthly_limit"],
            "nano_banana_monthly_used": nb_state["nano_banana_monthly_used"],
            "nano_banana_monthly_remaining": nb_state["nano_banana_monthly_remaining"],
            "credits_used_this_month": 0,
        }
        
    return safe


@router.patch("/migration-flag")
async def update_migration_flag(
    payload: MigrationFlagIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    """Set migration_flag ('New' or 'Migrate') and store competitor details."""
    db = get_db()
    flag = "Migrate" if payload.migration_flag.lower() == "migrate" else "New"
    update_data: dict[str, Any] = {
        "migration_flag": flag,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    if flag == "Migrate":
        encrypted_creds = encrypt_api_key(payload.credentials) if payload.credentials else None
        update_data["migration_details"] = {
            "app_name": payload.app_name or "Competitor App",
            "app_url": payload.app_url,
            "credentials": encrypted_creds,
            "notes": payload.notes,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    await db.users.update_one({"id": user["id"]}, {"$set": update_data})
    from app.services.sync_service import broadcast_sync_event
    await broadcast_sync_event(user["id"], "profile_updated")
    return {"status": "ok", "migration_flag": flag}


@router.post("/migration-token")
async def issue_migration_token(user: dict = Depends(get_current_user)) -> dict[str, Any]:
    """Mint a short-lived (15 min), scope-restricted token solely for /closet/migration/* uploads."""
    token = create_scoped_token(user["id"], scope="migration_upload", expires_minutes=15)
    return {"token": token, "expires_in": 900, "scope": "migration_upload"}


@router.patch("/me")
async def update_me(
    payload: UpdateUserIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    """Partial profile update."""
    patch = payload.model_dump(exclude_none=True)
    if "style_profile" in patch and patch["style_profile"] is not None:
        patch["style_profile"] = patch["style_profile"] if isinstance(
            patch["style_profile"], dict
        ) else patch["style_profile"].model_dump()
    if "cultural_context" in patch and patch["cultural_context"] is not None:
        patch["cultural_context"] = patch["cultural_context"] if isinstance(
            patch["cultural_context"], dict
        ) else patch["cultural_context"].model_dump()

    # Embedded-document fields that must MERGE (not replace) so a
    # partial PATCH cannot wipe values the frontend wasn't aware of.
    _MERGEABLE_DICT_FIELDS = (
        "body_measurements",
        "measurements",
        "address",
        "units",
        "hair",
        "home_location",
        "professional",
        "style_profile",
        "cultural_context",
        "scheduler_settings",
        "shopping_assistant",
    )

    db = get_db()
    set_ops: dict[str, Any] = {}

    # Normalize aliases in incoming patch
    if "birthday" in patch:
        set_ops["date_of_birth"] = patch["birthday"]
        set_ops["birthday"] = patch["birthday"]
    if "date_of_birth" in patch:
        set_ops["date_of_birth"] = patch["date_of_birth"]
        set_ops["birthday"] = patch["date_of_birth"]
    if "gender" in patch:
        set_ops["sex"] = patch["gender"]
        set_ops["gender"] = patch["gender"]
    if "sex" in patch:
        set_ops["sex"] = patch["sex"]
        set_ops["gender"] = patch["sex"]
    if "marital_status" in patch:
        set_ops["personal_status"] = patch["marital_status"]
        set_ops["marital_status"] = patch["marital_status"]
    if "personal_status" in patch:
        set_ops["personal_status"] = patch["personal_status"]
        set_ops["marital_status"] = patch["personal_status"]
    if "city" in patch:
        set_ops["city"] = patch["city"]
        set_ops["address.city"] = patch["city"]
        set_ops["home_location.city"] = patch["city"]
    if "country" in patch:
        set_ops["country"] = patch["country"]
        set_ops["address.country"] = patch["country"]
        set_ops["home_location.country"] = patch["country"]

    from app.services.auth import is_tester_user
    if "ai_configuration" in patch and patch["ai_configuration"] is not None and is_tester_user(user):
        ai_config = patch["ai_configuration"]
        existing_config = user.get("ai_configuration") or {}
        provider_mode = ai_config.get("provider_mode") or existing_config.get("provider_mode") or "custom_keys"
        
        # Merge custom keys
        existing_keys = existing_config.get("custom_keys") or {}
        new_keys = ai_config.get("custom_keys") or {}
        
        merged_keys = dict(existing_keys)
        for key_name, key_val in new_keys.items():
            if key_val is True:
                # Keep existing key
                continue
            elif key_val == "" or key_val is None:
                # Remove key
                merged_keys.pop(key_name, None)
            else:
                key_str = str(key_val).strip()
                from app.services.auth import decrypt_api_key, encrypt_api_key
                if key_str.startswith("gAAAAA"):
                    unwrapped = decrypt_api_key(key_str)
                    if unwrapped:
                        key_str = unwrapped

                if key_name == "google_ai" and key_str:
                    from app.services.gemini_client import GeminiClient
                    client = GeminiClient(api_key=key_str)
                    try:
                        resp = await client.text(user_text="Test connection.", model="gemini-3.5-flash")
                        if not resp:
                            raise ValueError("No response from Google Gemini")
                    except Exception as exc:
                        logger.warning("Gemini key validation failed during patch: %s", exc)
                        err_text = str(exc)
                        if "RESOURCE_EXHAUSTED" in err_text or "spending cap" in err_text.lower():
                            # The key is authentic and recognized by Google, but currently at its project spend cap.
                            # Save the key so the user does not have to re-enter it once they adjust the cap in AI Studio.
                            logger.info("Saving verified Google Gemini key (current status: spend cap reached).")
                        elif "API_KEY_SERVICE_BLOCKED" in err_text or "blocked" in err_text.lower():
                            msg = (
                                "This Google API key is blocked from accessing Gemini (API_KEY_SERVICE_BLOCKED). "
                                "Please ensure 'Generative Language API' is enabled in your Google Cloud Console, "
                                "or generate a dedicated key at Google AI Studio (https://aistudio.google.com/app/apikey)."
                            )
                            raise HTTPException(
                                status_code=400,
                                detail=msg,
                            ) from exc
                        else:
                            msg = f"Google Gemini API key validation failed: {exc}"
                            raise HTTPException(
                                status_code=400,
                                detail=msg,
                            ) from exc

                # Encrypt new key
                merged_keys[key_name] = encrypt_api_key(key_str)
                
        from app.services.auth import resolve_user_ai_model

        raw_prov = str(ai_config.get("selected_provider") or existing_config.get("selected_provider") or "gemini").strip().lower()
        normalized_prov = "gemini" if raw_prov in ("", "dressapp", "eyes") else raw_prov
        raw_model = ai_config.get("selected_model") or existing_config.get("selected_model") or "gemini-3.5-flash-lite"
        normalized_model = resolve_user_ai_model(
            {**user, "ai_configuration": {**existing_config, "selected_model": raw_model}}
        )
        normalized_mode = "gemini" if str(provider_mode or "").strip().lower() in ("", "dressapp", "eyes") else provider_mode
        set_ops["ai_configuration"] = {
            "provider_mode": normalized_mode,
            "custom_keys": merged_keys,
            "selected_provider": normalized_prov,
            "selected_model": normalized_model,
            "current_credits": existing_config.get("current_credits", 1000),
            "credits_used_this_month": existing_config.get("credits_used_this_month", 0),
        }

    from app.services.canonical import canonicalize_measurements

    _PRIVILEGED_PROF_KEYS = {"approval_status", "verified", "is_verified", "approved_by", "approved_at"}
    if "professional" in patch and isinstance(patch["professional"], dict):
        prof_patch = {k: v for k, v in patch["professional"].items() if k not in _PRIVILEGED_PROF_KEYS}
        existing_prof = user.get("professional") if isinstance(user.get("professional"), dict) else {}
        current_status = existing_prof.get("approval_status")
        if current_status == "hidden":
            # Prevent hidden professionals from self-reinstating.
            prof_patch["approval_status"] = "hidden"
        elif current_status != "approved" and (prof_patch.get("is_professional") or existing_prof.get("is_professional")):
            prof_patch["approval_status"] = "pending"
        patch["professional"] = prof_patch

    for k, v in patch.items():
        if k == "ai_configuration":
            continue
        if k in ("body_measurements", "measurements") and isinstance(v, dict):
            v = canonicalize_measurements(v) or {}
        if k in _MERGEABLE_DICT_FIELDS and isinstance(v, dict):
            # Check if parent is not a dictionary in database (e.g. null or missing)
            db_val = user.get(k)
            if not isinstance(db_val, dict):
                # Write direct subfield values without dot notation to prevent WriteError 28
                set_ops[k] = {sub_k: sub_v for sub_k, sub_v in v.items() if sub_v is not None}
            else:
                # Mongo dot-notation: ``$set: {"body_measurements.chest": 92}``
                # leaves every other ``body_measurements.*`` field untouched.
                for sub_k, sub_v in v.items():
                    if sub_v is None:
                        continue
                    set_ops[f"{k}.{sub_k}"] = sub_v
        else:
            set_ops[k] = v

    # Explicitly handle cleared photo & text fields (Remove button sets field = None / "")
    for clearable in ("body_photo_url", "face_photo_url", "avatar_url", "skin_tone"):
        if clearable in payload.model_fields_set:
            val = getattr(payload, clearable, None)
            if val is None or val == "":
                set_ops[clearable] = None

    # Automatic storage upload, background removal & tight normalization for avatar, face & body photos
    from app.services.upload_manager import UploadManager
    from app.services.image_compression import compress_image_bytes
    import base64
    import io
    from PIL import Image, ImageOps

    async def _segment_and_crop_profile_photo(raw_bytes: bytes, mode: str = "face") -> tuple[bytes, str, str]:
        """
        Remove background and crop to subject bounding box for profile face and full-body photos.
        Returns (image_bytes, mime_type, extension).
        """
        try:
            from app.services.background_matting import remove_background

            orig = Image.open(io.BytesIO(raw_bytes))
            orig = ImageOps.exif_transpose(orig).convert("RGB")

            # Downscale input to 768px for fast inference (<1.5s on CPU)
            max_dim = 768
            w, h = orig.size
            if max(w, h) > max_dim:
                scale = max_dim / float(max(w, h))
                orig = orig.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.LANCZOS)

            buf = io.BytesIO()
            orig.save(buf, format="JPEG", quality=88)

            matted = await remove_background(buf.getvalue())
            if matted and matted.get("image_png"):
                cutout = Image.open(io.BytesIO(matted["image_png"])).convert("RGBA")
                bbox = cutout.getbbox()
                if bbox:
                    bw, bh = bbox[2] - bbox[0], bbox[3] - bbox[1]
                    pad_x = int(bw * 0.03)
                    pad_y = int(bh * 0.03)
                    cw, ch = cutout.size
                    crop_box = (
                        max(0, bbox[0] - pad_x),
                        max(0, bbox[1] - pad_y),
                        min(cw, bbox[2] + pad_x),
                        min(ch, bbox[3] + pad_y),
                    )
                    cutout = cutout.crop(crop_box)

                out_buf = io.BytesIO()
                cutout.save(out_buf, format="PNG", optimize=True)
                return out_buf.getvalue(), "image/png", "png"
        except Exception as exc:
            logger.warning("Profile photo segmentation fallback for %s: %s", mode, exc)

        compressed = compress_image_bytes(raw_bytes, max_dim=1024, quality=80)
        return compressed, "image/jpeg", "jpg"

    for photo_field in ("avatar_url", "face_photo_url", "body_photo_url"):
        val = patch.get(photo_field)
        if val and isinstance(val, str) and val.startswith("data:image"):
            # Avoid charging twice if avatar_url and face_photo_url have the exact same payload
            if photo_field == "face_photo_url" and patch.get("avatar_url") == val and "avatar_url" in set_ops:
                set_ops["face_photo_url"] = set_ops["avatar_url"]
                continue
            if photo_field == "avatar_url" and patch.get("face_photo_url") == val and "face_photo_url" in set_ops:
                set_ops["avatar_url"] = set_ops["face_photo_url"]
                continue

            from app.services.credit_manager import charge_credits
            if not await charge_credits(db, user, cost=1, operation="user_ai", raise_on_insufficient=False):
                raise HTTPException(
                    status_code=402,
                    detail="Daily AI operation limit of 10 requests reached. Please upgrade to continue."
                )

            try:
                header, b64_str = val.split(",", 1)
                img_bytes = base64.b64decode(b64_str)
                mode = "face" if photo_field in ("face_photo_url", "avatar_url") else "body"

                processed_bytes, mime, ext = await _segment_and_crop_profile_photo(img_bytes, mode=mode)
                uploaded_url = await UploadManager.upload_bytes(processed_bytes, mime, ext)
                set_ops[photo_field] = uploaded_url
                if photo_field == "face_photo_url" and "avatar_url" not in patch:
                    set_ops["avatar_url"] = uploaded_url
                elif photo_field == "avatar_url" and "face_photo_url" not in patch:
                    set_ops["face_photo_url"] = uploaded_url
            except HTTPException:
                raise
            except Exception as photo_exc:
                logger.warning("Failed to process/upload %s for user %s: %s", photo_field, user["id"], photo_exc)


    def _is_field_changed(doc: dict, key: str, val: Any) -> bool:
        if "." in key:
            parts = key.split(".")
            curr = doc
            for p in parts[:-1]:
                if not isinstance(curr, dict):
                    return True
                curr = curr.get(p)
            if not isinstance(curr, dict):
                return True
            return curr.get(parts[-1]) != val
        return doc.get(key) != val

    has_substantive_change = any(_is_field_changed(user, k, v) for k, v in set_ops.items())

    if has_substantive_change:
        set_ops["updated_at"] = datetime.now(timezone.utc).isoformat()
        if "body_measurements" in set_ops or any(k.startswith("body_measurements.") for k in set_ops):
            raw_bm = set_ops.get("body_measurements") or user.get("body_measurements")
            current_measurements = dict(raw_bm) if isinstance(raw_bm, dict) else {}
            for k, v in set_ops.items():
                if k.startswith("body_measurements."):
                    sub_k = k.split(".", 1)[1]
                    current_measurements[sub_k] = v
            effective_sex = set_ops.get("sex") or user.get("sex") or "female"
            try:
                set_ops["avatar_shape_params"] = calculate_shape_parameters(current_measurements, sex=effective_sex)
            except Exception:
                pass
            
        await db.users.update_one({"id": user["id"]}, {"$set": set_ops})
        from app.services.sync_service import broadcast_sync_event
        await broadcast_sync_event(user["id"], "profile_updated")

    updated = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    return sanitize_user_doc(updated) if updated is not None else {}


class DeleteAccountIn(BaseModel):
    password: str | None = None
    oauth_provider: str | None = None


@router.post("/me/delete")
async def delete_me(
    payload: DeleteAccountIn,
    request: Request,
    response: Response,
    authorization: str | None = Header(default=None),
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    
    # 1. Verify user identity
    if user.get("password_hash"):
        if not payload.password or not verify_password(payload.password, user["password_hash"]):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid password verification"
            )
    else:
        # OAuth user verification
        if payload.oauth_provider != "google":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="OAuth verification required"
            )

    user_id = user["id"]

    # 1b. Revoke Google OAuth tokens upstream before purging the user record
    try:
        from app.services.calendar_service import calendar_service
        await calendar_service.disconnect_user(user_id)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Google OAuth disconnect during account deletion failed for %s: %s", user_id, exc)
    
    # 2. Collect IDs to delete embeddings
    closet_items = await db.closet_items.find({"user_id": user_id}, {"id": 1}).to_list(length=None)
    closet_item_ids = [item["id"] for item in closet_items]
    
    outfits = await db.outfits.find({"user_id": user_id}, {"id": 1}).to_list(length=None)
    outfit_ids = [o["id"] for o in outfits]
    
    # 3. Perform cascade deletions across all collections
    await db.users.delete_one({"id": user_id})
    await db.closet_items.delete_many({"user_id": user_id})
    await db.outfits.delete_many({"user_id": user_id})
    await db.listings.delete_many({"seller_id": user_id})
    await db.suitcases.delete_many({"user_id": user_id})
    await db.suitcase_archives.delete_many({"user_id": user_id})
    await db.simulated_notifications.delete_many({"user_id": user_id})
    await db.user_credits.delete_many({"user_id": user_id})
    await db.credit_topups.delete_many({"user_id": user_id})
    if getattr(db, "shared_outfits", None) is not None:
        await db.shared_outfits.delete_many({"$or": [{"owner_id": user_id}, {"user_id": user_id}]})
    if getattr(db, "funnel_events", None) is not None:
        await db.funnel_events.delete_many({"user_id": user_id})
    if getattr(db, "atzmai_topups", None) is not None:
        await db.atzmai_topups.delete_many({"user_id": user_id})
    if getattr(db, "ai_credit_purchases", None) is not None:
        await db.ai_credit_purchases.delete_many({"user_id": user_id})
    
    # Cascade Stylist sessions and messages
    sessions = await db.stylist_sessions.find({"user_id": user_id}, {"id": 1}).to_list(length=None)
    session_ids = [s["id"] for s in sessions]
    if session_ids:
        await db.stylist_messages.delete_many({"session_id": {"$in": session_ids}})
    await db.stylist_sessions.delete_many({"user_id": user_id})
    
    # Delete embeddings
    entity_ids = [user_id] + closet_item_ids + outfit_ids
    await db.embeddings.delete_many({"entity_id": {"$in": entity_ids}})

    # Revoke caller JWT & clear browser cookies
    token: str | None = None
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
    elif request is not None:
        token = request.cookies.get(SESSION_COOKIE_NAME)
    if token:
        await revoke_token(token)

    secure_cookie = not settings.is_dev_or_test
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=secure_cookie,
        samesite="lax",
    )
    response.delete_cookie(
        key=CSRF_COOKIE_NAME,
        path="/",
        httponly=False,
        secure=secure_cookie,
        samesite="lax",
    )
    
    # 4. Dispatch deletion notification email
    from app.services import email_service
    try:
        await email_service.send_deletion_email(
            to=user["email"],
            display_name=user.get("display_name") or user.get("email").split("@")[0]
        )
    except Exception as exc:
        logger.error("Failed to send deletion email: %s", exc)

    return {"deleted": True}


class ValidateApiKeyRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    provider: str = "google_ai"
    api_key: str


@router.post("/validate-api-key")
async def validate_api_key(
    payload: ValidateApiKeyRequest,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Test user's API key against the provider before saving."""
    key = (payload.api_key or "").strip()
    if not key:
        raise HTTPException(status_code=400, detail="API key cannot be empty.")

    provider = payload.provider.lower()
    if provider == "google_ai":
        from app.services.gemini_client import GeminiClient
        client = GeminiClient(api_key=key)
        try:
            resp = await client.text(user_text="Test connection.", model="gemini-3.5-flash")
            if resp:
                return {
                    "valid": True,
                    "provider": "google_ai",
                    "message": "Google Gemini API key is valid and connected successfully.",
                }
            raise ValueError("Empty response received from Gemini.")
        except Exception as exc:
            logger.warning("Google AI key validation failed: %s", exc)
            err_text = str(exc)
            if "RESOURCE_EXHAUSTED" in err_text or "spending cap" in err_text.lower():
                return {
                    "valid": True,
                    "warning": True,
                    "provider": "google_ai",
                    "message": "Google Gemini key is valid, but your project monthly spend cap is reached. Adjust it at https://aistudio.google.com/spend.",
                }
            raise HTTPException(
                status_code=400,
                detail=f"Invalid Google Gemini API key: {exc}",
            ) from exc

    return {
        "valid": True,
        "provider": provider,
        "message": f"{provider} API key format accepted.",
    }


class FunnelEventIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    event: str = Field(..., min_length=1, max_length=64)
    metadata: dict[str, Any] | None = None

    @field_validator("event")
    @classmethod
    def _validate_event_name(cls, v: str) -> str:
        cleaned = (v or "").strip()
        if not re.fullmatch(r"[a-z0-9_.-]{1,64}", cleaned):
            raise ValueError("Invalid funnel event name")
        return cleaned

    @field_validator("metadata")
    @classmethod
    def _validate_metadata_size(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        if v is None:
            return None
        try:
            encoded = json.dumps(v, ensure_ascii=False)
        except (TypeError, ValueError) as exc:
            raise ValueError("Metadata must be JSON-serializable") from exc
        if len(encoded.encode("utf-8")) > 4096:
            raise ValueError("Metadata payload exceeds 4096 byte limit")
        return v


@router.post("/funnel-event")
async def record_funnel_event(
    payload: FunnelEventIn,
    current_user: dict[str, Any] | None = Depends(get_current_user_optional),
) -> dict[str, Any]:
    """Record conversion and funnel progression events (uploads, trials, CTA interactions)."""
    db = get_db()
    event_doc = {
        "event": payload.event,
        "metadata": payload.metadata or {},
        "user_id": current_user.get("id") if current_user else None,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.funnel_events.insert_one(event_doc)
    return {"status": "ok"}


