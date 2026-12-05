"""Tests for structured Gemini Vision ``garment_anatomy`` schema and validation."""

from __future__ import annotations

from app.api.v1.closet.common import CreateItemIn, UpdateItemIn
from app.models.schemas import ClosetItem, GarmentAnalysis, GarmentAnatomy
from app.services.vision.llm import MASS_CATALOG_JSON_SCHEMA, _GARMENT_OBJECT_SCHEMA
from app.services.vision.validation import _coerce_enums, _coerce_single_garment, _sanitize_garment_anatomy


def test_garment_anatomy_schemas_optional_and_valid():
    assert "garment_anatomy" in _GARMENT_OBJECT_SCHEMA["properties"]
    assert "garment_anatomy" not in _GARMENT_OBJECT_SCHEMA["required"]

    mass_props = MASS_CATALOG_JSON_SCHEMA["properties"]["items"]["items"]["properties"]
    mass_req = MASS_CATALOG_JSON_SCHEMA["properties"]["items"]["items"]["required"]
    assert "garment_anatomy" in mass_props
    assert "garment_anatomy" not in mass_req

    # Validate OpenAPI 3.0 Schema compatibility with google-genai if available
    try:
        from google.genai import types
        types.Schema.model_validate(MASS_CATALOG_JSON_SCHEMA)
    except ImportError:
        pass


def test_sanitize_garment_anatomy_strips_non_clothing_and_normalizes_clothing():
    shoes = {
        "name": "Black Running Sneakers",
        "title": "Black Running Sneakers",
        "category": "Footwear",
        "sub_category": "Sneakers",
        "item_type": "Running Sneakers",
        "garment_anatomy": {"hem_landmark": "knee", "sleeve_length": "long"},
    }
    _sanitize_garment_anatomy(shoes)
    assert shoes["garment_anatomy"] is None

    kurta = {
        "name": "Navy Blue Embroidered Kurta",
        "title": "Navy Blue Embroidered Kurta",
        "category": "Top",
        "sub_category": "Kurta",
        "item_type": "Embroidered Kurta",
        "garment_anatomy": {
            "hem_landmark": "Knee",
            "sleeve_length": "LONG",
            "neckline": "Mandarin",
            "silhouette_shape": "A-Line",
            "has_front_opening": "false",
            "side_slits": "high",
        },
    }
    _sanitize_garment_anatomy(kurta)
    ga = kurta["garment_anatomy"]
    assert ga is not None
    assert ga["hem_landmark"] == "knee"
    assert ga["sleeve_length"] == "long"
    assert ga["neckline"] == "mandarin"
    assert ga["silhouette_shape"] == "a_line"
    assert ga["has_front_opening"] is False
    assert ga["side_slits"] is None  # 'high' not in {'none','short','knee','thigh'}

    robe = {
        "name": "Waffle Cotton Bath Robe",
        "title": "Waffle Cotton Bath Robe",
        "category": "Outerwear",
        "sub_category": "Coat",
        "item_type": "Robe",
        "garment_anatomy": {
            "hem_landmark": "below-knee",
            "sleeve_length": "long",
            "neckline": "open lapel",
            "silhouette_shape": "draped",
            "has_front_opening": True,
            "side_slits": "none",
        },
    }
    coerced = _coerce_single_garment(dict(robe), language="en")
    assert coerced["garment_anatomy"]["hem_landmark"] == "below_knee"
    assert coerced["garment_anatomy"]["neckline"] == "open_lapel"
    assert coerced["garment_anatomy"]["has_front_opening"] is True

    coerced_enum = _coerce_enums(dict(robe), language="en")
    assert coerced_enum["garment_anatomy"]["hem_landmark"] == "below_knee"


def test_pydantic_models_persist_garment_anatomy():
    ga_payload = {
        "hem_landmark": "below_knee",
        "sleeve_length": "long",
        "neckline": "v_neck",
        "silhouette_shape": "a_line",
        "has_front_opening": True,
        "side_slits": "knee",
    }
    ga = GarmentAnatomy(**ga_payload)
    assert ga.hem_landmark == "below_knee"

    analysis = GarmentAnalysis(title="Silk Tea Dress", category="Full Body", garment_anatomy=ga_payload)
    assert analysis.garment_anatomy.hem_landmark == "below_knee"

    ci = CreateItemIn(title="Silk Tea Dress", category="Full Body", garment_anatomy=ga_payload)
    assert ci.garment_anatomy["sleeve_length"] == "long"

    ui = UpdateItemIn(garment_anatomy=ga_payload)
    assert ui.garment_anatomy["side_slits"] == "knee"

    item = ClosetItem(user_id="u1", title="Silk Tea Dress", category="Full Body", garment_anatomy=ga_payload)
    dumped = item.model_dump()
    assert dumped["garment_anatomy"]["has_front_opening"] is True
