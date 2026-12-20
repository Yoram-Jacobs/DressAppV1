"""Unit tests for preserving ``garment_anatomy`` and ``footwear_anatomy`` on Listings."""

from __future__ import annotations

from unittest.mock import AsyncMock

import pytest

from app.api.v1 import listings as listings_api
from app.db.database import get_db
from app.models.schemas import (
    FinancialMetadata,
    FootwearAnatomy,
    GarmentAnatomy,
    Listing,
)
from app.services.marketplace_sync import (
    backfill_user_listings,
    build_listing_projection,
    sync_item_created,
    sync_item_updated,
)

SAMPLE_GARMENT_ANATOMY = {
    "hem_landmark": "below_knee",
    "sleeve_length": "long",
    "neckline": "v_neck",
    "silhouette_shape": "a_line",
    "has_front_opening": True,
    "side_slits": "knee",
}

SAMPLE_FOOTWEAR_ANATOMY = {
    "silhouette": "slide_double",
    "sole_type": "contoured_cork",
    "heel_height_cm": 0.0,
    "platform_height_cm": 2.0,
    "toe_style": "open_round",
    "forefoot_strap": "double_band",
    "instep_strap": "buckle_band",
    "back_style": "open_backless",
    "strap_width": "wide",
    "hardware": ["buckle"],
}


def _financial(price_cents: int = 2500) -> FinancialMetadata:
    return FinancialMetadata(
        list_price_cents=price_cents,
        currency="USD",
        platform_fee_percent=7.0,
        estimated_seller_net_cents=2200,
    )


def _seller(user_id: str = "seller-1", tier: str = "pro") -> dict:
    return {
        "id": user_id,
        "display_name": "Seller One",
        "subscription": {
            "is_active": True,
            "plan_type": "monthly",
            "tier": tier,
        },
        "home_location": {"city": "Tel Aviv", "country": "IL", "lat": 32.08, "lng": 34.78},
    }


def test_listing_schema_supports_anatomy_defaults_and_models():
    minimal = Listing(
        seller_id="seller-1",
        source="Shared",
        title="Plain Tee",
        category="Top",
        financial_metadata=_financial(),
    )
    assert minimal.garment_anatomy is None
    assert minimal.footwear_anatomy is None

    with_dicts = Listing(
        seller_id="seller-1",
        source="Shared",
        title="Wrap Dress",
        category="Full Body",
        garment_anatomy=SAMPLE_GARMENT_ANATOMY,
        footwear_anatomy=None,
        financial_metadata=_financial(),
    )
    dumped = with_dicts.model_dump()
    assert dumped["garment_anatomy"] == SAMPLE_GARMENT_ANATOMY
    assert dumped["footwear_anatomy"] is None

    with_models = Listing(
        seller_id="seller-1",
        source="Shared",
        title="Cork Slides",
        category="Footwear",
        garment_anatomy=GarmentAnatomy(**SAMPLE_GARMENT_ANATOMY),
        footwear_anatomy=FootwearAnatomy(**SAMPLE_FOOTWEAR_ANATOMY),
        financial_metadata=_financial(),
    )
    dumped_models = with_models.model_dump()
    assert dumped_models["garment_anatomy"]["silhouette_shape"] == "a_line"
    assert dumped_models["footwear_anatomy"]["silhouette"] == "slide_double"
    assert dumped_models["footwear_anatomy"]["hardware"] == ["buckle"]


def test_build_listing_projection_copies_anatomy():
    user = _seller()
    dress_item = {
        "id": "item-dress",
        "user_id": user["id"],
        "title": "Silk Wrap Dress",
        "category": "Full Body",
        "marketplace_intent": "for_sale",
        "price_cents": 5000,
        "currency": "USD",
        "garment_anatomy": SAMPLE_GARMENT_ANATOMY,
    }
    projected_dress = build_listing_projection(dress_item, user)
    assert projected_dress["garment_anatomy"] == SAMPLE_GARMENT_ANATOMY
    assert projected_dress["footwear_anatomy"] is None

    shoe_item = {
        "id": "item-shoe",
        "user_id": user["id"],
        "title": "Double Buckle Slides",
        "category": "Footwear",
        "marketplace_intent": "swap",
        "footwear_anatomy": SAMPLE_FOOTWEAR_ANATOMY,
    }
    projected_shoe = build_listing_projection(shoe_item, user)
    assert projected_shoe["footwear_anatomy"] == SAMPLE_FOOTWEAR_ANATOMY
    assert projected_shoe["garment_anatomy"] is None

    legacy_item = {
        "id": "item-legacy",
        "user_id": user["id"],
        "title": "Vintage Jacket",
        "category": "Outerwear",
        "marketplace_intent": "donate",
    }
    projected_legacy = build_listing_projection(legacy_item, user)
    assert projected_legacy["garment_anatomy"] is None
    assert projected_legacy["footwear_anatomy"] is None


@pytest.mark.anyio
async def test_sync_item_created_and_backfill_preserve_anatomy(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(
        "app.services.fashion_clip.attach_listing_clip_embedding",
        AsyncMock(return_value=None),
    )
    db = get_db()
    user = _seller()

    created_item = {
        "id": "item-created",
        "user_id": user["id"],
        "title": "Navy Kurta",
        "category": "Top",
        "marketplace_intent": "for_sale",
        "price_cents": 3200,
        "currency": "USD",
        "garment_anatomy": SAMPLE_GARMENT_ANATOMY,
    }
    listing_id = await sync_item_created(db, created_item, user)
    assert listing_id is not None
    stored = await db.listings.find_one({"id": listing_id}, {"_id": 0})
    assert stored["garment_anatomy"] == SAMPLE_GARMENT_ANATOMY
    assert stored["footwear_anatomy"] is None

    # Seed a closet item for backfill (no existing listing)
    backfill_item = {
        "id": "item-backfill-shoe",
        "user_id": user["id"],
        "title": "Leather Sandals",
        "category": "Footwear",
        "marketplace_intent": "swap",
        "footwear_anatomy": SAMPLE_FOOTWEAR_ANATOMY,
    }
    await db.closet_items.insert_one(dict(backfill_item))

    summary = await backfill_user_listings(db, user)
    assert summary["created"] == 1
    bf_listing = await db.listings.find_one({"closet_item_id": "item-backfill-shoe"}, {"_id": 0})
    assert bf_listing is not None
    assert bf_listing["footwear_anatomy"] == SAMPLE_FOOTWEAR_ANATOMY
    assert bf_listing["garment_anatomy"] is None


@pytest.mark.anyio
async def test_sync_item_updated_propagates_anatomy_without_clobbering(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(
        "app.services.fashion_clip.attach_listing_clip_embedding",
        AsyncMock(return_value=None),
    )
    db = get_db()
    user = _seller()

    existing_listing = Listing(
        id="lst-sync-1",
        closet_item_id="item-sync-1",
        seller_id=user["id"],
        source="Shared",
        mode="sell",
        title="Existing Dress",
        category="Full Body",
        financial_metadata=_financial(4000),
        auto_created=True,
    ).model_dump()
    await db.listings.insert_one(dict(existing_listing))

    # Populate missing anatomy on existing listing during sync
    updated_doc = {
        "id": "item-sync-1",
        "user_id": user["id"],
        "source": "Shared",
        "marketplace_intent": "for_sale",
        "price_cents": 4000,
        "currency": "USD",
        "garment_anatomy": SAMPLE_GARMENT_ANATOMY,
    }
    await sync_item_updated(
        db,
        "item-sync-1",
        prior={"source": "Shared", "marketplace_intent": "for_sale", "price_cents": 4000},
        updated=updated_doc,
        user=user,
        patch={"garment_anatomy": SAMPLE_GARMENT_ANATOMY},
    )
    refreshed = await db.listings.find_one({"id": "lst-sync-1"}, {"_id": 0})
    assert refreshed["garment_anatomy"] == SAMPLE_GARMENT_ANATOMY

    # Unrelated price patch with updated missing anatomy must NOT overwrite existing anatomy
    await sync_item_updated(
        db,
        "item-sync-1",
        prior=updated_doc,
        updated={
            "id": "item-sync-1",
            "user_id": user["id"],
            "source": "Shared",
            "marketplace_intent": "for_sale",
            "price_cents": 4500,
            "currency": "USD",
            "garment_anatomy": None,
        },
        user=user,
        patch={"price_cents": 4500},
    )
    refreshed_after_price = await db.listings.find_one({"id": "lst-sync-1"}, {"_id": 0})
    assert refreshed_after_price["garment_anatomy"] == SAMPLE_GARMENT_ANATOMY


@pytest.mark.anyio
async def test_create_listing_copies_anatomy_from_closet_item(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(
        "app.services.fashion_clip.attach_listing_clip_embedding",
        AsyncMock(return_value=None),
    )
    db = get_db()
    user = _seller()
    await db.closet_items.insert_one(
        {
            "id": "ci-dress",
            "user_id": user["id"],
            "source": "Private",
            "title": "A-Line Midi Dress",
            "category": "Full Body",
            "sub_category": "Dress",
            "item_type": "Midi Dress",
            "sleeve_length": "long",
            "garment_anatomy": SAMPLE_GARMENT_ANATOMY,
            "tags": [],
        }
    )

    payload = listings_api.CreateListingIn(
        closet_item_id="ci-dress",
        source="Shared",
        mode="sell",
        title="A-Line Midi Dress",
        category="Full Body",
        list_price_cents=6500,
        currency="USD",
        images=["https://cdn.example/dress.png"],
    )
    created = await listings_api.create_listing(payload, user=user)
    assert created["garment_anatomy"] == SAMPLE_GARMENT_ANATOMY
    assert created["footwear_anatomy"] is None

    persisted = await db.listings.find_one({"id": created["id"]}, {"_id": 0})
    assert persisted["garment_anatomy"] == SAMPLE_GARMENT_ANATOMY

    # Footwear item
    await db.closet_items.insert_one(
        {
            "id": "ci-shoe",
            "user_id": user["id"],
            "source": "Private",
            "title": "Cork Double Slides",
            "category": "Footwear",
            "sub_category": "Sandals",
            "item_type": "Slides",
            "footwear_anatomy": SAMPLE_FOOTWEAR_ANATOMY,
            "tags": [],
        }
    )
    shoe_payload = listings_api.CreateListingIn(
        closet_item_id="ci-shoe",
        source="Shared",
        mode="sell",
        title="Cork Double Slides",
        category="Footwear",
        list_price_cents=4800,
        currency="USD",
        images=["https://cdn.example/shoe.png"],
    )
    shoe_created = await listings_api.create_listing(shoe_payload, user=user)
    assert shoe_created["footwear_anatomy"] == SAMPLE_FOOTWEAR_ANATOMY
    assert shoe_created["garment_anatomy"] is None

    # Unlinked listing leaves anatomy None
    unlinked_payload = listings_api.CreateListingIn(
        closet_item_id=None,
        source="Shared",
        mode="swap",
        title="Mystery Scarf",
        category="Accessory",
        list_price_cents=0,
        currency="USD",
        images=["https://cdn.example/scarf.png"],
    )
    unlinked = await listings_api.create_listing(unlinked_payload, user=user)
    assert unlinked["garment_anatomy"] is None
    assert unlinked["footwear_anatomy"] is None


@pytest.mark.anyio
async def test_get_listing_hydrates_missing_anatomy_for_legacy_listings():
    db = get_db()
    seller = _seller()
    await db.users.insert_one(dict(seller))

    # Case 1: Legacy clothing listing already has gender/size/sub_category/item_type/group_id/group_items
    # but lacks garment_anatomy -> must still hydrate from linked closet_item.
    await db.closet_items.insert_one(
        {
            "id": "ci-legacy-dress",
            "user_id": seller["id"],
            "title": "Legacy Midi Dress",
            "category": "Full Body",
            "garment_anatomy": SAMPLE_GARMENT_ANATOMY,
        }
    )
    await db.listings.insert_one(
        {
            "id": "lst-legacy-dress",
            "closet_item_id": "ci-legacy-dress",
            "seller_id": seller["id"],
            "source": "Shared",
            "mode": "sell",
            "title": "Legacy Midi Dress",
            "category": "Full Body",
            "sub_category": "Dress",
            "item_type": "Midi Dress",
            "gender": "women",
            "size": "M",
            "group_id": "grp-1",
            "group_items": [{"id": "ci-legacy-dress"}],
            "images": ["https://cdn.example/legacy.png"],
            "financial_metadata": _financial(5500).model_dump(),
            "status": "active",
        }
    )
    res_dress = await listings_api.get_listing("lst-legacy-dress", user=None)
    assert res_dress["garment_anatomy"] == SAMPLE_GARMENT_ANATOMY
    assert res_dress.get("footwear_anatomy") is None

    # Case 2: Legacy footwear listing lacks footwear_anatomy -> hydrates it.
    await db.closet_items.insert_one(
        {
            "id": "ci-legacy-shoe",
            "user_id": seller["id"],
            "title": "Legacy Cork Slides",
            "category": "Footwear",
            "footwear_anatomy": SAMPLE_FOOTWEAR_ANATOMY,
        }
    )
    await db.listings.insert_one(
        {
            "id": "lst-legacy-shoe",
            "closet_item_id": "ci-legacy-shoe",
            "seller_id": seller["id"],
            "source": "Shared",
            "mode": "swap",
            "title": "Legacy Cork Slides",
            "category": "Footwear",
            "sub_category": "Sandals",
            "item_type": "Slides",
            "gender": "unisex",
            "size": "40",
            "group_id": "grp-2",
            "group_items": [{"id": "ci-legacy-shoe"}],
            "images": ["https://cdn.example/shoe.png"],
            "financial_metadata": _financial(0).model_dump(),
            "status": "active",
        }
    )
    res_shoe = await listings_api.get_listing("lst-legacy-shoe", user=None)
    assert res_shoe["footwear_anatomy"] == SAMPLE_FOOTWEAR_ANATOMY
    assert res_shoe.get("garment_anatomy") is None

    # Case 3: Listing already has garment_anatomy -> must NOT be overwritten by closet_item.
    existing_anatomy = dict(SAMPLE_GARMENT_ANATOMY, neckline="crew")
    await db.listings.insert_one(
        {
            "id": "lst-existing-dress",
            "closet_item_id": "ci-legacy-dress",
            "seller_id": seller["id"],
            "source": "Shared",
            "mode": "sell",
            "title": "Updated Midi Dress",
            "category": "Full Body",
            "sub_category": "Dress",
            "item_type": "Midi Dress",
            "gender": "women",
            "size": "M",
            "group_id": "grp-1",
            "group_items": [{"id": "ci-legacy-dress"}],
            "garment_anatomy": existing_anatomy,
            "images": ["https://cdn.example/existing.png"],
            "financial_metadata": _financial(5500).model_dump(),
            "status": "active",
        }
    )
    res_existing = await listings_api.get_listing("lst-existing-dress", user=None)
    assert res_existing["garment_anatomy"]["neckline"] == "crew"

    # Case 4: Unlinked listing without closet_item_id stays clean.
    await db.listings.insert_one(
        {
            "id": "lst-unlinked",
            "closet_item_id": None,
            "seller_id": seller["id"],
            "source": "Shared",
            "mode": "sell",
            "title": "Standalone Item",
            "category": "Top",
            "images": ["https://cdn.example/top.png"],
            "financial_metadata": _financial(2000).model_dump(),
            "status": "active",
        }
    )
    res_unlinked = await listings_api.get_listing("lst-unlinked", user=None)
    assert res_unlinked.get("garment_anatomy") is None
    assert res_unlinked.get("footwear_anatomy") is None
