from __future__ import annotations

import pytest

from app.services.garment_taxonomy import CLOTHING_CATEGORIES_WITH_ANATOMY
from app.services.vision.validation import _coerce_single_garment


def test_underwear_allows_garment_anatomy():
    assert "underwear" in CLOTHING_CATEGORIES_WITH_ANATOMY


@pytest.mark.parametrize(
    "category,title,caption,expected_sub_contains,expected_type_contains",
    [
        ("Accessories", "Black Lace Garter Belt", "Delicate lace garter belt with 4 suspender straps", "Garter", "Garter Belt"),
        ("Accessories", "Bridal Lace Thigh Garter", "White lace thigh garter with satin bow", "Garter", "Thigh Garter"),
        ("Accessories", "Sheer Thigh-High Stockings", "Black stay-up lace top stockings", "Stockings", "Stockings"),
        ("Accessories", "Fishnet Tights", "Black fishnet tights", "Tights", "Fishnet Tights"),
        ("Accessories", "Knit Leg Warmers", "Ribbed wool leg warmers", "Leg Warmers", "Leg Warmers"),
        ("Accessories", "Feather Fascinator", "Burgundy wedding fascinator", "Headwear", "Fascinator"),
        ("Accessories", "Wool Pillbox Hat", "Structured pillbox hat", "Headwear", "Pillbox Hat"),
        ("Accessories", "1920s Cloche Hat", "Felt cloche hat", "Headwear", "Cloche Hat"),
        ("Accessories", "Straw Boater Hat", "Flat-top boater hat with ribbon", "Headwear", "Boater Hat"),
        ("Accessories", "Floppy Sun Hat", "Wide-brim straw sun hat", "Headwear", "Sun Hat"),
        ("Accessories", "Tennis Sun Visor", "Open-top sun visor", "Headwear", "Sun Visor"),
        ("Accessories", "Denim Bucket Hat", "Casual bucket hat", "Headwear", "Bucket Hat"),
    ],
)
def test_womens_accessories_and_hats_taxonomy(
    category, title, caption, expected_sub_contains, expected_type_contains
):
    out = _coerce_single_garment(
        {
            "title": title,
            "name": title,
            "caption": caption,
            "category": category,
            "sub_category": "",
            "item_type": "",
            "gender": "women",
        },
        language="en",
    )
    assert expected_sub_contains.lower() in (out.get("sub_category") or "").lower()
    assert expected_type_contains.lower() in (out.get("item_type") or "").lower()


def test_garter_belt_never_misclassified_as_leather_belt():
    out = _coerce_single_garment(
        {
            "title": "Black Satin Garter Belt",
            "name": "Black Satin Garter Belt",
            "caption": "Lingerie garter belt with four straps",
            "category": "Accessories",
            "sub_category": "",
            "item_type": "",
            "gender": "women",
        },
        language="en",
    )
    assert "garter" in (out.get("sub_category") or "").lower()
    assert out.get("item_type") != "Leather Belt"


def test_bralette_never_misclassified_as_short_sleeve_tshirt():
    out = _coerce_single_garment(
        {
            "title": "White Ribbed V-Neck Crop Top",
            "name": "White Ribbed V-Neck Crop Top",
            "caption": "A white ribbed crop top featuring a V-neckline and wide racerback straps.",
            "category": "Top",
            "sub_category": "T-Shirts",
            "item_type": "Short-sleeve T-shirt",
            "gender": "women",
            "garment_anatomy": {
                "hem_landmark": "cropped",
                "sleeve_length": "short",
                "neckline": "v_neck",
                "strap_style": "wide",
            },
        },
        language="en",
    )
    assert out.get("sub_category") == "Bralette"
    assert out.get("item_type") == "Racerback Bralette"
    assert out.get("garment_anatomy", {}).get("hem_landmark") == "underbust"
    assert out.get("garment_anatomy", {}).get("sleeve_length") == "sleeveless"

