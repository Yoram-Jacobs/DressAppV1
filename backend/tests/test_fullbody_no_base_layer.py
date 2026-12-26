import pytest

from app.services.fashion_rules_rag import retrieve_fashion_axioms
from app.services.outfit_aesthetics import evaluate_outfit_aesthetics
from app.services.thermal_comfort import (
    fullbody_requires_base_layer,
    requires_thermal_layering,
)


@pytest.mark.parametrize(
    "item",
    [
        {"id": "s1", "title": "Maroon Banarasi Silk Saree", "category": "Full Body", "sub_category": "Sari", "material": "Silk"},
        {"id": "k1", "title": "Embroidered Linen Kaftan", "category": "Full Body", "sub_category": "Kaftan", "material": "Linen"},
        {"id": "g1", "title": "Ladies Evening Gown", "category": "Full Body", "sub_category": "Gown", "material": "Polyester"},
        {"id": "gl1", "title": "Egyptian Cotton Galabia", "category": "Full Body", "sub_category": "Galabiya", "material": "Cotton"},
        {"id": "d1", "title": "Navy Midi Wrap Dress", "category": "Dress", "sub_category": "Dress", "material": "Viscose"},
    ],
)
def test_standalone_fullbody_garments_never_require_base_layer(item):
    _, cool_assessment = requires_thermal_layering({"temperature_c": 15, "condition": "clear sky"})
    assert fullbody_requires_base_layer(item, cool_assessment, is_rain=False) is False
    assert fullbody_requires_base_layer(item, cool_assessment, is_rain=True) is False


def test_abaya_still_requires_base_layer():
    item = {"id": "a1", "title": "Black Crepe Abaya", "category": "Full Body", "sub_category": "Abaya", "material": "Crepe"}
    _, cool_assessment = requires_thermal_layering({"temperature_c": 15, "condition": "clear sky"})
    assert fullbody_requires_base_layer(item, cool_assessment, is_rain=False) is True


def test_saree_and_heels_no_missing_base_layer_warning():
    outfit = [
        {
            "id": "5e312c9c-4703-4d62-86a9-2414ac43cd97",
            "title": "Maroon Banarasi Silk Saree",
            "category": "Full Body",
            "sub_category": "Sari",
            "item_type": "Traditional Silk Saree",
            "dress_code": "formal",
            "season": ["spring", "summer", "fall", "winter"],
            "material": "Silk",
            "tags": ["traditional", "saree", "indian", "festive"],
        },
        {
            "id": "sh1",
            "title": "Classic Black Closed-Toe Court Heels",
            "category": "Shoes",
            "sub_category": "Heels",
            "dress_code": "formal",
            "color": "black",
        },
    ]
    ev = evaluate_outfit_aesthetics(
        outfit,
        user_profile={"sex": "female"},
        weather={"temperature_c": 15, "condition": "clear sky"},
        location="Beersheba",
        occasion="daily",
    )
    codes = {i["code"] for i in ev["issues"]}
    assert "missing_base_layer" not in codes
    assert "wool_without_base_layer" not in codes


def test_rag_retrieves_no_base_layer_rule_for_standalone_fullbody():
    axioms = retrieve_fashion_axioms(
        user_profile={"sex": "female"},
        weather={"temperature_c": 15, "condition": "clear sky"},
        user_text="What should I wear?",
        closet_summary=[
            {"id": "s1", "title": "Maroon Banarasi Silk Saree", "category": "Full Body", "sub_category": "Sari"}
        ],
        top_k=10,
    )
    assert "rule_layering_standalone_fullbody_no_base_layer" in {ax.id for ax in axioms}
