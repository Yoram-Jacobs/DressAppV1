from __future__ import annotations

import asyncio
import base64
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, ConfigDict

from app.db.database import get_db
from app.models.schemas import ClosetItem
from app.services import repos
from app.services.auth import get_current_user
from app.services.fashion_clip import fashion_clip_service
from app.services.vision import get_garment_vision_service
from app.services import closet_service
from app.api.v1.closet.common import logger

router = APIRouter()

# --- Card Grouping endpoints & helper ---
class GroupItemsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    host_id: str
    member_id: str


class UploadMemberIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    image_base64: str
    image_mime: str = "image/jpeg"


class GroupEditIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    new_host_id: str | None = None
    ungroup_member_ids: list[str] = []
    add_member_ids: list[str] = []
    new_uploads: list[UploadMemberIn] = []


reanalyze_group_helper = closet_service.reanalyze_group_helper
@router.post("/group")
async def group_items(
    payload: GroupItemsIn,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    host_id = payload.host_id
    member_id = payload.member_id

    host = await db.closet_items.find_one({"id": host_id, "user_id": user["id"]})
    member = await db.closet_items.find_one({"id": member_id, "user_id": user["id"]})
    if not host or not member:
        raise HTTPException(404, "Host or member item not found")

    # If the member was already the host of another group, we will merge the groups!
    group_id = host.get("group_id") or host_id
    member_group_id = member.get("group_id")

    if member_group_id:
        # Move all members of the member's group to the new group
        await db.closet_items.update_many(
            {"group_id": member_group_id, "user_id": user["id"]},
            {"$set": {"group_id": group_id, "group_role": "member", "group_analysis_status": "pending", "updated_at": datetime.now(timezone.utc).isoformat()}}
        )

    # Set host role on B
    await db.closet_items.update_one(
        {"id": host_id},
        {"$set": {"group_id": group_id, "group_role": "host", "group_analysis_status": "pending", "updated_at": datetime.now(timezone.utc).isoformat()}}
    )

    # Set member role on A (and update group_id)
    await db.closet_items.update_one(
        {"id": member_id},
        {"$set": {"group_id": group_id, "group_role": "member", "group_analysis_status": "pending", "updated_at": datetime.now(timezone.utc).isoformat()}}
    )

    # Eagerly compute semantic set name for multi-piece sets (e.g. 3-piece suit, tracksuit)
    from app.services.group_set_naming import derive_group_set_name, is_multi_piece_group

    group_docs = await db.closet_items.find({"group_id": group_id, "user_id": user["id"]}, {"_id": 0}).to_list(None)
    if is_multi_piece_group(group_docs):
        derived_name = derive_group_set_name(group_docs)
        await db.closet_items.update_many(
            {"group_id": group_id, "user_id": user["id"]},
            {
                "$set": {
                    "group_name": derived_name,
                    "is_group_set": True,
                    "group_analysis_status": "ready",
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            },
        )
    else:
        await db.closet_items.update_many(
            {"group_id": group_id, "user_id": user["id"]},
            {"$set": {"group_name": None, "is_group_set": False}},
        )
        # Run group reanalysis in the background for homogeneous camera-angle groups
        background_tasks.add_task(reanalyze_group_helper, group_id, user["id"])

    updated_host = await db.closet_items.find_one({"id": host_id})
    updated_member = await db.closet_items.find_one({"id": member_id})

    # Strip pymongo ObjectId
    if updated_host and "_id" in updated_host:
        updated_host.pop("_id")
    if updated_member and "_id" in updated_member:
        updated_member.pop("_id")

    return {
        "status": "success",
        "host": updated_host,
        "member": updated_member
    }



@router.post("/{host_id}/upload-member")
async def upload_group_member(
    host_id: str,
    payload: UploadMemberIn,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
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

    host = await db.closet_items.find_one({"id": host_id, "user_id": user["id"]})
    if not host:
        raise HTTPException(404, "Host item not found")

    group_id = host.get("group_id") or host_id
    if not host.get("group_id") or host.get("group_role") != "host":
        await db.closet_items.update_one(
            {"id": host_id},
            {"$set": {"group_id": group_id, "group_role": "host", "group_analysis_status": "pending", "updated_at": datetime.now(timezone.utc).isoformat()}}
        )
    else:
        await db.closet_items.update_one(
            {"id": host_id},
            {"$set": {"group_analysis_status": "pending", "updated_at": datetime.now(timezone.utc).isoformat()}}
        )

    try:
        raw = base64.b64decode(payload.image_base64, validate=True)
    except Exception as exc:
        raise HTTPException(400, f"Invalid image_base64: {exc}")

    original_data_url = f"data:{payload.image_mime};base64,{payload.image_base64}"
    
    # Create the member closet item document
    from app.models.schemas import ClosetItem
    
    from app.services.garment_visuals import GarmentVisuals

    vision_service = get_garment_vision_service(user=user)
    seg = await GarmentVisuals.extract_segment_and_matte(
        raw,
        vision_service=vision_service,
        upload=True,
    )

    member_item = ClosetItem(
        user_id=user["id"],
        title=f"{host.get('title', 'Garment')} (Back View)",
        category=host.get("category", "Top"),
        sub_category=host.get("sub_category"),
        item_type=host.get("item_type"),
        brand=host.get("brand"),
        gender=host.get("gender"),
        dress_code=host.get("dress_code"),
        colors=host.get("colors") or [],
        color=host.get("color"),
        group_id=group_id,
        group_role="member",
        group_analysis_status="pending",
        original_image_url=seg.original_image_url,
    ).model_dump()
    member_item["clean_image_status"] = seg.clean_image_status
    if seg.segmented_image_url:
        member_item["segmented_image_url"] = seg.segmented_image_url
    if seg.clean_image_url:
        member_item["clean_image_url"] = seg.clean_image_url
    if seg.segmentation_model:
        member_item["segmentation_model"] = seg.segmentation_model
    if seg.fingerprints.source_sha256:
        member_item["source_sha256"] = seg.fingerprints.source_sha256
    if seg.fingerprints.source_phash:
        member_item["source_phash"] = seg.fingerprints.source_phash
    if seg.fingerprints.source_color_sig:
        member_item["source_color_sig"] = seg.fingerprints.source_color_sig

    # Get FashionCLIP embedding for member item
    if fashion_clip_service is not None:
        try:
            vec = await fashion_clip_service.embed_image(seg.embed_bytes)
            if vec:
                member_item["clip_embedding"] = vec
                member_item["clip_model"] = fashion_clip_service.model_id
        except Exception as exc:
            logger.warning("upload_group_member CLIP embed failed: %r", exc)

    # Save to DB
    await repos.insert(db.closet_items, member_item)

    # Re-run group analysis in the background
    background_tasks.add_task(reanalyze_group_helper, group_id, user["id"])

    updated_host = await db.closet_items.find_one({"id": host_id})
    updated_member = await db.closet_items.find_one({"id": member_item["id"]})

    # Strip ObjectId
    if updated_host and "_id" in updated_host:
        updated_host.pop("_id")
    if updated_member and "_id" in updated_member:
        updated_member.pop("_id")

    return {
        "status": "success",
        "member": updated_member,
        "host": updated_host
    }



@router.post("/{host_id}/set-host/{member_id}")
async def set_group_host(
    host_id: str,
    member_id: str,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    host = await db.closet_items.find_one({"id": host_id, "user_id": user["id"]})
    member = await db.closet_items.find_one({"id": member_id, "user_id": user["id"]})
    if not host or not member:
        raise HTTPException(404, "Host or member item not found")

    # Verify they belong to the same group
    group_id = host.get("group_id")
    if not group_id or member.get("group_id") != group_id:
        raise HTTPException(400, "Items do not belong to the same group")

    # Update all items in this group to have the new group_id (the new host's ID)
    new_group_id = member_id
    await db.closet_items.update_many(
        {"group_id": group_id, "user_id": user["id"]},
        {"$set": {"group_id": new_group_id}}
    )

    # Update old host to be a member
    await db.closet_items.update_one(
        {"id": host_id},
        {"$set": {"group_role": "member", "updated_at": datetime.now(timezone.utc).isoformat()}}
    )

    # Update new host to be the host
    await db.closet_items.update_one(
        {"id": member_id},
        {"$set": {"group_role": "host", "updated_at": datetime.now(timezone.utc).isoformat()}}
    )

    # Fetch updated new host
    updated_new_host = await db.closet_items.find_one({"id": member_id})
    if updated_new_host and "_id" in updated_new_host:
        updated_new_host.pop("_id")

    return {
        "status": "success",
        "host": updated_new_host
    }



@router.post("/{item_id}/ungroup")
async def ungroup_item(
    item_id: str,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    item = await db.closet_items.find_one({"id": item_id, "user_id": user["id"]})
    if not item:
        raise HTTPException(404, "Item not found")

    group_id = item.get("group_id")
    if not group_id:
        return {"status": "success"}

    # Ungroup this item (set group fields to None)
    await db.closet_items.update_one(
        {"id": item_id, "user_id": user["id"]},
        {"$set": {"group_id": None, "group_role": None, "group_name": None, "is_group_set": False, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )

    # Check remaining items in the group
    remaining = await db.closet_items.find(
        {"group_id": group_id, "user_id": user["id"]}
    ).to_list(None)

    if len(remaining) <= 1:
        # Only 1 item left -> dissolve group entirely
        await db.closet_items.update_many(
            {"group_id": group_id, "user_id": user["id"]},
            {"$set": {"group_id": None, "group_role": None, "group_name": None, "is_group_set": False, "group_analysis_status": None, "updated_at": datetime.now(timezone.utc).isoformat()}}
        )
    else:
        # If multiple remain, and the ungrouped item was the host, pick a new host
        if item.get("group_role") == "host":
            new_host = remaining[0]
            await db.closet_items.update_many(
                {"group_id": group_id, "user_id": user["id"]},
                {"$set": {"group_id": new_host["id"], "group_analysis_status": "pending"}}
            )
            await db.closet_items.update_one(
                {"id": new_host["id"]},
                {"$set": {"group_role": "host", "group_analysis_status": "pending", "updated_at": datetime.now(timezone.utc).isoformat()}}
            )
            background_tasks.add_task(reanalyze_group_helper, new_host["id"], user["id"])
        else:
            # Host is still there. Run background re-analysis on remaining group
            remaining_ids = [r["id"] for r in remaining]
            await db.closet_items.update_many(
                {"id": {"$in": remaining_ids}},
                {"$set": {"group_analysis_status": "pending", "updated_at": datetime.now(timezone.utc).isoformat()}}
            )
            background_tasks.add_task(reanalyze_group_helper, group_id, user["id"])

    return {"status": "success"}



@router.post("/{host_id}/group-edit")
async def group_edit(
    host_id: str,
    payload: GroupEditIn,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    db = get_db()
    # 1. Fetch current host item
    host = await db.closet_items.find_one({"id": host_id, "user_id": user["id"]})
    if not host:
        raise HTTPException(404, "Host item not found")

    group_id = host.get("group_id") or host_id

    # Make sure host is marked as host (if not already set)
    if not host.get("group_id") or host.get("group_role") != "host":
        await db.closet_items.update_one(
            {"id": host_id},
            {"$set": {"group_id": group_id, "group_role": "host", "updated_at": datetime.now(timezone.utc).isoformat()}}
        )

    # 2. Process new uploads
    for upload in payload.new_uploads:
        try:
            raw = base64.b64decode(upload.image_base64, validate=True)
        except Exception as exc:
            raise HTTPException(400, f"Invalid image_base64: {exc}")

        original_data_url = f"data:{upload.image_mime};base64,{upload.image_base64}"
        
        from app.models.schemas import ClosetItem
        from app.services.garment_visuals import GarmentVisuals

        vision_service = get_garment_vision_service(user=user)
        seg = await GarmentVisuals.extract_segment_and_matte(
            raw,
            vision_service=vision_service,
            upload=True,
        )

        member_item = ClosetItem(
            user_id=user["id"],
            title=f"{host.get('title', 'Garment')} (View)",
            category=host.get("category", "Top"),
            sub_category=host.get("sub_category"),
            item_type=host.get("item_type"),
            brand=host.get("brand"),
            gender=host.get("gender"),
            dress_code=host.get("dress_code"),
            colors=host.get("colors") or [],
            color=host.get("color"),
            group_id=group_id,
            group_role="member",
            group_analysis_status="pending",
            original_image_url=seg.original_image_url,
        ).model_dump()
        member_item["clean_image_status"] = seg.clean_image_status
        if seg.segmented_image_url:
            member_item["segmented_image_url"] = seg.segmented_image_url
        if seg.clean_image_url:
            member_item["clean_image_url"] = seg.clean_image_url
        if seg.segmentation_model:
            member_item["segmentation_model"] = seg.segmentation_model
        if seg.fingerprints.source_sha256:
            member_item["source_sha256"] = seg.fingerprints.source_sha256
        if seg.fingerprints.source_phash:
            member_item["source_phash"] = seg.fingerprints.source_phash
        if seg.fingerprints.source_color_sig:
            member_item["source_color_sig"] = seg.fingerprints.source_color_sig

        # Get FashionCLIP embedding
        if fashion_clip_service is not None:
            try:
                vec = await fashion_clip_service.embed_image(seg.embed_bytes)
                if vec:
                    member_item["clip_embedding"] = vec
                    member_item["clip_model"] = fashion_clip_service.model_id
            except Exception as exc:
                logger.warning("group_edit CLIP embed failed: %r", exc)

        # Save to DB
        await repos.insert(db.closet_items, member_item)

    # 3. Process adding existing closet items
    for add_id in payload.add_member_ids:
        member = await db.closet_items.find_one({"id": add_id, "user_id": user["id"]})
        if not member:
            continue
        member_group_id = member.get("group_id")
        if member_group_id:
            # Move all members of the member's group to the current group
            await db.closet_items.update_many(
                {"group_id": member_group_id, "user_id": user["id"]},
                {"$set": {"group_id": group_id, "group_role": "member", "updated_at": datetime.now(timezone.utc).isoformat()}}
            )
        else:
            await db.closet_items.update_one(
                {"id": add_id},
                {"$set": {"group_id": group_id, "group_role": "member", "updated_at": datetime.now(timezone.utc).isoformat()}}
            )

    # 4. Process ungrouping members
    for remove_id in payload.ungroup_member_ids:
        await db.closet_items.update_one(
            {"id": remove_id, "user_id": user["id"]},
            {"$set": {"group_id": None, "group_role": None, "group_name": None, "is_group_set": False, "updated_at": datetime.now(timezone.utc).isoformat()}}
        )

    # 5. Process swapping host role
    active_host_id = host_id
    if payload.new_host_id and payload.new_host_id != host_id:
        new_host = await db.closet_items.find_one({"id": payload.new_host_id, "user_id": user["id"]})
        if new_host:
            active_host_id = payload.new_host_id
            # Update all items in this group to have the new group_id (the new host's ID)
            await db.closet_items.update_many(
                {"group_id": group_id, "user_id": user["id"]},
                {"$set": {"group_id": active_host_id}}
            )
            # Update old host to be a member
            await db.closet_items.update_one(
                {"id": host_id},
                {"$set": {"group_role": "member", "updated_at": datetime.now(timezone.utc).isoformat()}}
            )
            # Update new host to be the host
            await db.closet_items.update_one(
                {"id": active_host_id},
                {"$set": {"group_role": "host", "updated_at": datetime.now(timezone.utc).isoformat()}}
            )
            # Also update group_id to active_host_id for the rest of processing
            group_id = active_host_id

    # 6. Dissolution check
    remaining = await db.closet_items.find(
        {"group_id": group_id, "user_id": user["id"]}
    ).to_list(None)

    if len(remaining) <= 1:
        # Only 1 item left -> dissolve group entirely
        await db.closet_items.update_many(
            {"group_id": group_id, "user_id": user["id"]},
            {"$set": {"group_id": None, "group_role": None, "group_name": None, "is_group_set": False, "group_analysis_status": None, "updated_at": datetime.now(timezone.utc).isoformat()}}
        )
    else:
        from app.services.group_set_naming import derive_group_set_name, is_multi_piece_group

        if is_multi_piece_group(remaining):
            derived_name = derive_group_set_name(remaining)
            await db.closet_items.update_many(
                {"group_id": group_id, "user_id": user["id"]},
                {
                    "$set": {
                        "group_name": derived_name,
                        "is_group_set": True,
                        "group_analysis_status": "ready",
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                },
            )
        else:
            # Mark all remaining items in the group as pending!
            remaining_ids = [r["id"] for r in remaining]
            await db.closet_items.update_many(
                {"id": {"$in": remaining_ids}},
                {"$set": {"group_name": None, "is_group_set": False, "group_analysis_status": "pending", "updated_at": datetime.now(timezone.utc).isoformat()}}
            )
            # Re-run group analysis in the background
            background_tasks.add_task(reanalyze_group_helper, group_id, user["id"])

    # Fetch and return the updated host
    updated_host = await db.closet_items.find_one({"id": active_host_id})
    if updated_host and "_id" in updated_host:
        updated_host.pop("_id")

    return {
        "status": "success",
        "host": updated_host
    }



