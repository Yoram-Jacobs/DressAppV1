from __future__ import annotations

import pytest

from app.services.closet_service import safe_analysis
from app.services.garment_taxonomy import GARMENT_ANATOMY_ENUMS
from app.services.vision.validation import normalize_dress_taxonomy


def test_burgundy_ball_gown_overrides_stale_midi_dress():
    doc = {
        "title": "Burgundy Embellished Satin Gown",
        "name": "Burgundy Embellished Satin Gown",
        "caption": "A stunning burgundy ball gown featuring an embellished sweetheart bodice and flowing satin skirt.",
        "category": "Full Body",
        "sub_category": "Midi Dresses",
        "item_type": "Midi dress",
        "gender": "Women",
        "dress_code": "Formal",
    }
    normalize_dress_taxonomy(doc)
    assert doc["sub_category"] == "Ball Gowns"
    assert doc["item_type"] == "Ball Gown"


@pytest.mark.parametrize(
    "title,caption,expected_sub,expected_type",
    [
        ("Emerald Mermaid Gown", "A dramatic mermaid dress with lace train.", "Mermaid Dresses", "Mermaid Dress"),
        ("Black Evening Gown", "Floor-length evening gown in silk.", "Evening Gowns", "Evening Gown"),
        ("Floral Fit & Flare Dress", "Playful fit and flare skater dress.", "Fit & Flare Dresses", "Fit & Flare Dress"),
        ("Navy A-Line Dress", "Classic a-line dress for daytime.", "A-Line Dresses", "A-Line Dress"),
        ("Sage Empire Dress", "Soft empire waist dress in chiffon.", "Empire Dresses", "Empire Dress"),
        ("Red Bodycon Dress", "Fitted bodycon dress.", "Bodycon Dresses", "Bodycon Dress"),
        ("Ivory Sheath Dress", "Tailored column dress for office.", "Sheath Dresses", "Sheath Dress"),
        ("Printed Wrap Dress", "Silk wrap dress with waist tie.", "Wrap Dresses", "Wrap Dress"),
        ("White Shirt Dress", "Crisp cotton shirt dress.", "Shirt Dresses", "Shirt Dress"),
        ("Champagne Slip Dress", "Bias-cut satin slip dress.", "Slip Dresses", "Slip Dress"),
        ("Velvet Cocktail Dress", "Party cocktail dress.", "Cocktail Dresses", "Cocktail Dress"),
        ("Boho Maxi Dress", "Flowy floor-length maxi dress.", "Maxi Dresses", "Maxi Dress"),
        ("Sequin Mini Dress", "Short mini dress for nights out.", "Mini Dresses", "Mini Dress"),
        ("Yellow Sundress", "Breezy summer sundress.", "Sundresses", "Sundress"),
    ],
)
def test_dress_cut_matrix_english(title, caption, expected_sub, expected_type):
    doc = {
        "title": title,
        "caption": caption,
        "category": "Full Body",
        "sub_category": "Midi Dresses",
        "item_type": "Midi dress",
    }
    normalize_dress_taxonomy(doc)
    assert doc["sub_category"] == expected_sub
    assert doc["item_type"] == expected_type


def test_dress_cut_hebrew():
    doc = {
        "title": "שמלת נשף בורדו",
        "caption": "שמלת נשף סאטן ארוכה עם מחשוף לב.",
        "category": "Full Body",
        "sub_category": "שמלת מידי",
        "item_type": "שמלת מידי",
    }
    normalize_dress_taxonomy(doc, is_he=True)
    assert doc["sub_category"] == "שמלות נשף"
    assert doc["item_type"] == "שמלת נשף"


def test_non_generic_user_choice_preserved():
    doc = {
        "title": "Burgundy Embellished Satin Gown",
        "caption": "A stunning burgundy ball gown featuring an embellished sweetheart bodice.",
        "category": "Full Body",
        "sub_category": "Evening Gowns",
        "item_type": "Evening Gown",
    }
    normalize_dress_taxonomy(doc)
    assert doc["sub_category"] == "Evening Gowns"
    assert doc["item_type"] == "Evening Gown"


def test_abaya_and_non_dress_items_untouched():
    abaya = {
        "title": "Black Modest Abaya",
        "caption": "Full-length black abaya gown.",
        "category": "Full Body",
        "sub_category": "Abaya",
        "item_type": "Abaya",
    }
    normalize_dress_taxonomy(abaya)
    assert abaya["sub_category"] == "Abaya"
    assert abaya["item_type"] == "Abaya"

    robe = {
        "title": "Plush Cotton Bathrobe",
        "caption": "Warm dressing gown for home.",
        "category": "Full Body",
        "sub_category": "Robes",
        "item_type": "Bathrobe",
    }
    normalize_dress_taxonomy(robe)
    assert robe["sub_category"] == "Robes"


def test_garment_anatomy_enums_include_new_necklines_and_silhouettes():
    assert "sweetheart" in GARMENT_ANATOMY_ENUMS["neckline"]
    assert "off_shoulder" in GARMENT_ANATOMY_ENUMS["neckline"]
    for sil in ("ballgown", "fit_and_flare", "empire", "bodycon", "mermaid", "a_line"):
        assert sil in GARMENT_ANATOMY_ENUMS["silhouette_shape"]


def test_safe_analysis_ball_gown_defaults_correctly():
    parsed = {
        "title": "Burgundy Embellished Satin Gown",
        "name": "Burgundy Embellished Satin Gown",
        "caption": "A stunning burgundy ball gown featuring an embellished sweetheart bodice and flowing satin skirt.",
        "category": "Full Body",
        "sub_category": "Dresses",
        "item_type": "",
        "gender": "women",
        "dress_code": "formal",
        "season": ["spring", "summer", "fall"],
        "garment_anatomy": {
            "neckline": "sweetheart",
            "silhouette_shape": "ballgown",
            "hem_landmark": "floor",
        },
    }
    out = safe_analysis(parsed, language="en")
    assert out["sub_category"] == "Ball Gowns"
    assert out["item_type"] == "Ball Gown"
    assert out["garment_anatomy"]["neckline"] == "sweetheart"
    assert out["garment_anatomy"]["silhouette_shape"] == "ballgown"
