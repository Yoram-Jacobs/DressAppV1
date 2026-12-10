"""Tests for specific attribute-rich garment naming and elimination of generic 'בגד'/'Garment' titles."""
import pytest
from app.services.vision.validation import _coerce_single_garment


def test_oxford_shoe_naming_hebrew():
    raw_shoe = {
        "is_clothing": True,
        "category": "Footwear",
        "sub_category": "Shoes",
        "item_type": "Solid Shoes",
        "caption": "נעלי אוקספורד אלגנטיות לגברים בצבע חום מעור.",
        "colors": [{"name": "חום", "pct": 100}],
        "fabric_materials": [{"name": "עור", "pct": 100}],
        "name": "בגד חום",
        "title": "בגד חום",
    }
    coerced = _coerce_single_garment(raw_shoe, language="he")
    name = coerced["name"]
    title = coerced["title"]
    assert "בגד" not in name, f"Expected no generic 'בגד' in name, got: {name}"
    assert "אוקספורד" in name, f"Expected 'אוקספורד' in name, got: {name}"
    assert "חומות" in name or "חום" in name, f"Expected brown in name, got: {name}"
    assert name == title


def test_green_loafers_naming_hebrew():
    raw_loafers = {
        "is_clothing": True,
        "category": "Footwear",
        "sub_category": "Shoes",
        "item_type": "Loafers",
        "caption": "מוקסינים ירוקים מעוצבים מעור.",
        "colors": [{"name": "ירוק", "pct": 100}],
        "fabric_materials": [{"name": "עור", "pct": 100}],
        "name": "בגד ירוק",
        "title": "בגד ירוק",
    }
    coerced = _coerce_single_garment(raw_loafers, language="he")
    name = coerced["name"]
    assert "בגד" not in name, f"Expected no generic 'בגד' in name, got: {name}"
    assert any(term in name for term in ("לופר", "מוקסין")), f"Expected loafer/moccasin in name, got: {name}"
    assert any(term in name for term in ("ירוקות", "ירוקים")), f"Expected green agreement in name, got: {name}"


def test_green_pleated_skirt_naming_hebrew():
    raw_skirt = {
        "is_clothing": True,
        "category": "Bottom",
        "sub_category": "Skirt",
        "item_type": "Pleated Skirt",
        "caption": "חצאית פליסה ירוקה ואלגנטית.",
        "colors": [{"name": "ירוק", "pct": 100}],
        "fabric_materials": [{"name": "פוליאסטר", "pct": 100}],
        "name": "בגד ירוק",
        "title": "בגד ירוק",
    }
    coerced = _coerce_single_garment(raw_skirt, language="he")
    name = coerced["name"]
    assert "בגד" not in name, f"Expected no generic 'בגד' in name, got: {name}"
    assert "חצאית" in name, f"Expected skirt in name, got: {name}"
    assert "ירוקה" in name, f"Expected feminine green agreement 'ירוקה', got: {name}"


def test_english_attribute_rich_naming():
    raw_loafers_en = {
        "is_clothing": True,
        "category": "Footwear",
        "sub_category": "Shoes",
        "item_type": "Loafers",
        "caption": "Green round-toe loafers in polished leather.",
        "colors": [{"name": "Green", "pct": 100}],
        "fabric_materials": [{"name": "Leather", "pct": 100}],
        "name": "Green Garment",
        "title": "Green Garment",
    }
    coerced = _coerce_single_garment(raw_loafers_en, language="en")
    name = coerced["name"]
    assert "Garment" not in name, f"Expected no generic 'Garment', got: {name}"
    assert "Green" in name, f"Expected color in name, got: {name}"
    assert "Loafers" in name or "Shoes" in name, f"Expected shoe noun, got: {name}"


def test_camo_cargo_pants_hebrew():
    raw_cargo = {
        "is_clothing": True,
        "category": "Bottom",
        "sub_category": "Pants",
        "item_type": "Cargo",
        "caption": "מכנסי דגמ\"ח בצבע חום עם הדפס הסוואה.",
        "pattern": "camo",
        "colors": [{"name": "חום", "pct": 100}],
        "name": "מכנסיים חום",
        "title": "מכנסיים חום",
    }
    coerced = _coerce_single_garment(raw_cargo, language="he")
    name = coerced["name"]
    title = coerced["title"]
    assert "דגמ\"ח" in name, f"Expected 'דגמ\"ח' in name, got: {name}"
    assert "הסוואה" in name, f"Expected 'הסוואה' in name, got: {name}"
    assert "חומים" in name, f"Expected masculine plural 'חומים' in name, got: {name}"
    assert coerced["pattern"] == "camouflage"
    assert name == title


def test_camo_cargo_pants_english():
    raw_cargo_en = {
        "is_clothing": True,
        "category": "Bottom",
        "sub_category": "Pants",
        "item_type": "Cargo",
        "caption": "Men's brown camouflage cargo pants with utility pockets.",
        "pattern": "camouflage",
        "colors": [{"name": "Brown", "pct": 100}],
        "name": "Brown Pants",
        "title": "Brown Pants",
    }
    coerced = _coerce_single_garment(raw_cargo_en, language="en")
    name = coerced["name"]
    assert name == "Brown Camouflage Cargo Pants", f"Expected 'Brown Camouflage Cargo Pants', got: {name}"
    assert coerced["pattern"] == "camouflage"


def test_chinos_hebrew():
    raw_chinos = {
        "is_clothing": True,
        "category": "Bottom",
        "sub_category": "Pants",
        "item_type": "Chinos",
        "caption": "מכנסי צ'ינו אלגנטיים בצבע נייבי.",
        "colors": [{"name": "navy", "pct": 100}],
        "name": "מכנסיים כחול",
        "title": "מכנסיים כחול",
    }
    coerced = _coerce_single_garment(raw_chinos, language="he")
    name = coerced["name"]
    assert "צ'ינו" in name, f"Expected 'צ'ינו' in name, got: {name}"
    assert "כחול נייבי" in name, f"Expected 'כחול נייבי' in name, got: {name}"


def test_bottom_hole_prevention_flag():
    import inspect
    from app.services import clothing_parser
    src = inspect.getsource(clothing_parser.apply_alpha_intersection)
    assert "is_multi_segment = is_footwear or is_eyewear" in src, "Bottoms must NOT be multi-segment to allow hole filling"


def test_cross_category_jacket_with_pants_caption():
    raw_jacket = {
        "is_clothing": True,
        "category": "Outerwear",
        "sub_category": "Jacket",
        "item_type": "מכנסיים ארוכים",
        "caption": "מכנסיים אדומים בגזרה ספורטיבית ונוחה.",
        "colors": [{"name": "red", "pct": 100}],
        "name": "ז'קט אדום",
        "title": "ז'קט אדום",
    }
    coerced = _coerce_single_garment(raw_jacket, language="he")
    assert "מכנסיים" not in coerced["caption"], f"Expected pants purged from caption, got: {coerced['caption']}"
    assert "מכנסי" not in coerced["caption"]
    assert "מכנסי" not in coerced["item_type"]
    assert "ז'קט" in coerced["item_type"] or "מעיל" in coerced["item_type"]


def test_cross_category_skirt_with_pants_caption():
    raw_skirt = {
        "is_clothing": True,
        "category": "Bottom",
        "sub_category": "Skirt",
        "item_type": "מכנסיים",
        "caption": "מכנסיים גבריים בגזרה מחויטת.",
        "colors": [{"name": "black", "pct": 100}],
        "name": "חצאית שחורה",
        "title": "חצאית שחורה",
    }
    coerced = _coerce_single_garment(raw_skirt, language="he")
    assert "מכנסיים" not in coerced["caption"], f"Expected pants purged from caption, got: {coerced['caption']}"
    assert "חצאית" in coerced["item_type"]


def test_cross_category_footwear_and_bag_sanitization():
    raw_shoe = {
        "is_clothing": True,
        "category": "Footwear",
        "sub_category": "פיקוס",
        "item_type": "נעליים",
        "caption": "נעליים אלגנטיות לגברים.",
        "tags": ["# אופנה", "# פקקים", "# שקר"],
        "name": "נעליים שחורות",
    }
    coerced = _coerce_single_garment(raw_shoe, language="he")
    assert coerced["sub_category"] in ("Shoes", "נעליים")
    assert coerced["sub_category"] != "פיקוס"
    assert "# פקקים" not in coerced["tags"]
    assert "# שקר" not in coerced["tags"]

    raw_bag = {
        "is_clothing": True,
        "category": "Accessories",
        "sub_category": "Handbag",
        "item_type": "נימוציד",
        "caption": "כיסוי קיר שחור ואיכותי.",
        "name": "כיסוי קיר",
        "tags": ["# שקר", "# תיק"],
    }
    coerced_bag = _coerce_single_garment(raw_bag, language="he")
    assert coerced_bag["item_type"] == "תיק יד"
    assert "כיסוי קיר" not in coerced_bag["name"]
    assert "# שקר" not in coerced_bag["tags"]


def test_cross_category_arabic_jacket_sanitization():
    raw = {
        "is_clothing": True,
        "category": "Outerwear",
        "sub_category": "Jacket",
        "item_type": "بنطال",
        "caption": "بنطال أنيق ومريح للاستخدام اليومي.",
        "name": "جاكيت شتوي أسود",
        "title": "جاكيت شتوي أسود",
    }
    res = _coerce_single_garment(raw, language="ar")
    assert "بنطال" not in res["caption"]
    assert "بنطال" not in res["item_type"]
    assert res["item_type"] == "سترة واقية"


def test_cross_category_french_skirt_sanitization():
    raw = {
        "is_clothing": True,
        "category": "Bottom",
        "sub_category": "Skirt",
        "item_type": "pantalon",
        "caption": "Un pantalon élégant pour homme.",
        "name": "Jupe noire",
        "title": "Jupe noire",
    }
    res = _coerce_single_garment(raw, language="fr")
    assert "pantalon" not in res["caption"].lower()
    assert res["item_type"] == "Jupe trapèze"


def test_cross_category_german_jacket_sanitization():
    raw = {
        "is_clothing": True,
        "category": "Outerwear",
        "sub_category": "Jacket",
        "item_type": "Hose",
        "caption": "Eine klassische Hose aus Baumwolle.",
        "name": "Schwarze Jacke",
        "title": "Schwarze Jacke",
    }
    res = _coerce_single_garment(raw, language="de")
    assert "hose" not in res["caption"].lower()
    assert res["item_type"] == "Windjacke"


def test_chinese_material_normalization():
    raw = {
        "is_clothing": True,
        "category": "Footwear",
        "sub_category": "Oxfords",
        "item_type": "Oxford Shoes",
        "caption": "Brown leather shoes.",
        "colors": [{"name": "brown", "pct": 100}],
        "fabric_materials": [{"name": "革", "pct": 100}],
        "name": "Brown Oxford Shoes",
    }
    res = _coerce_single_garment(raw, language="en")
    mats = res.get("fabric_materials")
    assert mats and mats[0]["name"] == "Leather", f"Expected '革' -> 'Leather', got: {mats}"


def test_english_model_output_hebrew_synthesis():
    raw = {
        "is_clothing": True,
        "category": "Footwear",
        "sub_category": "Oxfords",
        "item_type": "Oxford Shoes",
        "caption": "Brown leather oxford shoes for formal or business wear.",
        "colors": [{"name": "brown", "pct": 100}],
        "fabric_materials": [{"name": "leather", "pct": 100}],
        "name": "Brown Leather Oxford Shoes",
        "title": "Brown Leather Oxford Shoes",
    }
    res = _coerce_single_garment(raw, language="he")
    name = res["name"]
    title = res["title"]
    assert "אוקספורד" in name, f"Expected 'אוקספורד' in name, got: {name}"
    assert "חומות" in name or "חום" in name, f"Expected brown in name, got: {name}"
    assert "מעור" in name or "עור" in name, f"Expected leather in name, got: {name}"
    assert not any(ord(ch) < 128 and ch.isalpha() for ch in name), f"Expected no Latin chars in name, got: {name}"
    assert name == title


def test_pumps_heels_not_sneakers():
    raw = {
        "is_clothing": True,
        "category": "Footwear",
        "sub_category": "Heels",
        "item_type": "High Heel Pumps",
        "caption": "Black high heel pumps for evening wear.",
        "colors": [{"name": "black", "pct": 100}],
        "fabric_materials": [{"name": "leather", "pct": 100}],
        "name": "Black High Heel Pumps",
    }
    res = _coerce_single_garment(raw, language="en")
    assert res["sub_category"].lower() in ("heels", "pumps", "shoes")
    assert "sneaker" not in res["sub_category"].lower()
    assert "sneaker" not in res["item_type"].lower()


def test_red_hooded_jacket_hebrew_caption_and_season():
    raw_jacket = {
        "is_clothing": True,
        "category": "Outerwear",
        "sub_category": "Jacket",
        "item_type": "Casual Jacket",
        "caption": "Red casual hooded jacket with front zipper and side pockets.",
        "colors": [{"name": "red", "pct": 100}],
        "fabric_materials": [{"name": "polyester", "pct": 100}],
        "season": ["spring", "summer", "fall", "winter"],
        "tags": ["casual", "hooded", "zipper", "outerwear"],
        "name": "Red Jacket",
    }
    res = _coerce_single_garment(raw_jacket, language="he")
    # 1. Season must not contain summer
    assert "summer" not in res["season"], f"Summer must be excluded from heavy jacket, got: {res['season']}"
    assert "winter" in res["season"] and "fall" in res["season"]
    # 2. Caption must not be generic fallback
    cap = res["caption"]
    assert cap != "פריט אופנה איכותי ונוח להשלמת המראה.", f"Generic fallback caption returned: {cap}"
    assert any(term in cap for term in ("ז'קט", "מעיל", "קפוצ'ון")), f"Expected descriptive caption, got: {cap}"
    # 3. Tags must be localized and not contain English
    for t in res["tags"]:
        assert not any(ord(ch) < 128 and ch.isalpha() for ch in str(t)), f"Tag contains English: {t}"


def test_camo_cargo_shorts_hebrew_and_season():
    raw_shorts = {
        "is_clothing": True,
        "category": "Bottom",
        "sub_category": "Shorts",
        "item_type": "Cargo Shorts",
        "pattern": "printed",
        "caption": "Men's camouflage cargo shorts with multi-pocket utility styling.",
        "colors": [{"name": "green", "pct": 100}],
        "fabric_materials": [{"name": "cotton", "pct": 100}],
        "season": ["spring", "summer", "fall", "winter"],
        "tags": ["cargo", "utility", "multi-pocket", "casual"],
        "name": "Cargo Shorts",
    }
    res = _coerce_single_garment(raw_shorts, language="he")
    # 1. Pattern upgraded to camouflage
    assert res["pattern"] == "camouflage", f"Expected camouflage pattern, got: {res['pattern']}"
    # 2. Item type localized in Hebrew
    assert "קצרים" in res["item_type"] or "דגמ\"ח" in res["item_type"]
    assert not any(ord(ch) < 128 and ch.isalpha() for ch in res["item_type"]), f"item_type has English: {res['item_type']}"
    # 3. Season must not contain winter
    assert "winter" not in res["season"], f"Winter must be excluded from shorts, got: {res['season']}"
    assert "summer" in res["season"]
    # 4. Tags translated, no raw English
    for t in res["tags"]:
        assert not any(ord(ch) < 128 and ch.isalpha() for ch in str(t)), f"Tag contains English: {t}"


def test_high_heel_pump_no_stripes_or_category_echoes():
    raw_heels = {
        "is_clothing": True,
        "category": "Footwear",
        "sub_category": "Heels",
        "item_type": "High Heel Pump",
        "caption": "Black high heel pump with glossy stripe accent on stiletto heel.",
        "colors": [{"name": "black", "pct": 100}],
        "fabric_materials": [{"name": "synthetic", "pct": 100}],
        "season": ["spring", "summer", "fall", "winter"],
        "tags": ["high heel", "Women's Footwear", "striped", "formal"],
        "name": "High Heel Pump",
    }
    res = _coerce_single_garment(raw_heels, language="he")
    # 1. No false positive striped pattern on footwear
    assert res.get("pattern") != "striped"
    # 2. Item type localized
    assert res["item_type"] == "נעלי עקב"
    # 3. No category echoes or English tags
    for t in res["tags"]:
        assert str(t).lower() not in ("women's footwear", "footwear", "striped", "stripe", "פסים")
        assert not any(ord(ch) < 128 and ch.isalpha() for ch in str(t)), f"Tag contains English: {t}"


def test_knit_sweater_hebrew_and_season():
    raw_sweater = {
        "is_clothing": True,
        "category": "Top",
        "sub_category": "Sweater",
        "item_type": "Long Sleeve Sv",
        "caption": "Cream long sleeve knit sweater with textured soft weave.",
        "colors": [{"name": "cream", "pct": 100}],
        "fabric_materials": [{"name": "wool", "pct": 70}, {"name": "synthetic", "pct": 30}],
        "season": ["spring", "summer", "fall", "winter"],
        "tags": ["knitwear", "sweater", "casual wear"],
        "name": "Long Sleeve Sv",
    }
    res = _coerce_single_garment(raw_sweater, language="he")
    # 1. Item type localized in Hebrew
    assert "סוודר" in res["item_type"] or "סריג" in res["item_type"]
    assert not any(ord(ch) < 128 and ch.isalpha() for ch in res["item_type"]), f"item_type has English: {res['item_type']}"
    # 2. Season must not contain summer
    assert "summer" not in res["season"], f"Summer must be excluded from knit sweater, got: {res['season']}"
    # 3. Synthetic material normalized
    mat_names = [m["name"] for m in res["fabric_materials"]]
    assert "Synthetic" in mat_names


def test_heeled_boot_naming_and_material_hebrew():
    """Verify ankle boots with heels are named מגפוני עקב שחורים (not נעלי עקב) and materials default to Leather/Rubber."""
    raw_boot = {
        "is_clothing": True,
        "category": "Footwear",
        "sub_category": "Boots",
        "item_type": "High Heel Ankle Boots",
        "caption": "Black leather ankle boots with high chunky heel and zipper.",
        "colors": [{"name": "שחור", "pct": 100}],
        "fabric_materials": [{"name": "סינתטי", "pct": 100}],
        "name": "נעלי עקב",
        "title": "נעלי עקב",
    }
    res = _coerce_single_garment(raw_boot, language="he")
    name = res["name"]
    # 1. Name must be boots / heeled boots in masculine plural, NOT נעלי עקב שחורות
    assert "נעלי עקב" not in name, f"Boot should not be called 'נעלי עקב', got: {name}"
    assert "מגפונ" in name or "מגפ" in name, f"Expected boot noun in name, got: {name}"
    assert "שחורים" in name, f"Expected masculine plural 'שחורים', got: {name}"
    # 2. Caption must not start with נעלי עקב
    assert not res["caption"].startswith("נעלי עקב"), f"Caption should not start with 'נעלי עקב', got: {res['caption']}"
    # 3. Material must not remain 100% synthetic for formal heeled boots
    mat_names = [m["name"] for m in res["fabric_materials"]]
    assert "Leather" in mat_names or "Suede" in mat_names, f"Expected Leather in materials, got: {res['fabric_materials']}"


def test_hooded_jacket_caption_no_stutter_hebrew():
    """Verify Hebrew caption synthesis does not repeat 'עם קפוצ'ון' when title already has it."""
    raw_jacket = {
        "is_clothing": True,
        "category": "Outerwear",
        "sub_category": "Jackets",
        "item_type": "Hooded Jacket",
        "title": "ז'קט עם קפוצ'ון אפור",
        "name": "ז'קט עם קפוצ'ון אפור",
        "caption": "ז'קט קז'ואלי עם רוכסן קדמי וקפוצ'ון.",
        "tags": ["hooded", "zipper", "jacket"],
        "colors": [{"name": "אפור", "pct": 100}],
        "fabric_materials": [{"name": "כותנה", "pct": 70}, {"name": "פוליאסטר", "pct": 30}],
    }
    res = _coerce_single_garment(raw_jacket, language="he")
    caption = res["caption"]
    # Ensure "קפוצ'ון" appears only once in the caption
    count_hood = caption.count("קפוצ'ון")
    assert count_hood <= 1, f"Expected at most 1 mention of 'קפוצ'ון' in caption, got {count_hood}: {caption}"
    assert not "עם קפוצ'ון אפור עם קפוצ'ון" in caption, f"Found stutter in caption: {caption}"


def test_peplum_dress_not_misclassified_as_coat():
    """Verify peplum dress or skirt suit is NOT converted to Outerwear/Coat even if caption mentions jacket/blazer silhouette."""
    raw_dress = {
        "is_clothing": True,
        "category": "Full Body",
        "sub_category": "Dresses",
        "item_type": "Peplum Dress",
        "name": "Burgundy Peplum Dress",
        "title": "Burgundy Peplum Dress",
        "caption": "Burgundy tailored peplum dress with a blazer-style jacket collar and pencil skirt.",
        "colors": [{"name": "בורדו", "pct": 100}],
        "fabric_materials": [{"name": "פוליאסטר", "pct": 95}, {"name": "אלסטן", "pct": 5}],
    }
    res = _coerce_single_garment(raw_dress, language="he")
    # 1. Category must remain Full Body (never Outerwear)
    assert res["category"].lower() in ("full body", "dress"), f"Expected Full Body, got: {res['category']}"
    # 2. Subcategory must remain Dresses / Suits (never Coats)
    assert res["sub_category"].lower() not in ("coats", "מעילים"), f"Subcategory should not be Coats, got: {res['sub_category']}"
    # 3. Name must be dress, never 'מעיל בורדו'
    assert "מעיל" not in res["name"], f"Name should be a dress, not a coat, got: {res['name']}"
    assert "שמל" in res["name"] or "חליפ" in res["name"], f"Expected dress/suit in name, got: {res['name']}"


def test_peplum_coat_reclassified_to_peplum_dress_english():
    """Verify when Gemini misclassifies a peplum dress as 'Red Wool Coat' under Outerwear, it is auto-corrected to Full Body Peplum Dress."""
    raw_coat = {
        "is_clothing": True,
        "category": "Outerwear",
        "sub_category": "Coats",
        "item_type": "Long Wool Coat",
        "name": "Red Wool Coat",
        "title": "Red Wool Coat",
        "caption": "A women's red wool coat with a peplum waist and long sleeves.",
        "colors": [{"name": "Red", "pct": 100}],
        "fabric_materials": [{"name": "Wool", "pct": 100}],
    }
    res = _coerce_single_garment(raw_coat, language="en")
    assert res["category"] == "Full Body", f"Expected Full Body, got: {res['category']}"
    assert res["sub_category"] == "Dresses", f"Expected Dresses, got: {res['sub_category']}"
    assert res["item_type"] == "Peplum Dress", f"Expected Peplum Dress, got: {res['item_type']}"
    assert "Coat" not in res["name"], f"Expected no Coat in name, got: {res['name']}"
    assert "Peplum Dress" in res["name"], f"Expected Peplum Dress in name, got: {res['name']}"


def test_segformer_dress_overrides_gemini_coat():
    """Verify _enforce_segformer_category overrides Gemini Outerwear/Coats to Full Body/Dresses when mask is dress with peplum."""
    from app.services.vision.validation import _enforce_segformer_category
    raw_analysis = {
        "is_clothing": True,
        "category": "Outerwear",
        "sub_category": "Coats",
        "item_type": "Long Wool Coat",
        "name": "Red Wool Coat",
        "title": "Red Wool Coat",
        "caption": "A women's red wool coat with a peplum waist and long sleeves.",
        "colors": [{"name": "Red", "pct": 100}],
    }
    res = _enforce_segformer_category(raw_analysis, segformer_kind="dress", language="en")
    assert res["category"] == "Full Body", f"Expected Full Body, got: {res['category']}"
    assert res["sub_category"] == "Dresses", f"Expected Dresses, got: {res['sub_category']}"
    assert res["item_type"] == "Peplum Dress", f"Expected Peplum Dress, got: {res['item_type']}"
    assert "Coat" not in res["name"]


def test_segformer_kurta_overrides_qwen_coat_hebrew():
    """Verify SegFormer kurta detection overrides Qwen's hallucinated Coat/מעיל to Top/Kurta/קורטה."""
    from app.services.vision.validation import _enforce_segformer_category
    raw_analysis = {
        "is_clothing": True,
        "category": "Outerwear",
        "sub_category": "Coat",
        "item_type": "מעיל",
        "name": "מעיל לבן",
        "title": "מעיל לבן",
        "caption": "מעיל לבן מושלם לעונות הקרירות בעיצוב נקי.",
        "colors": [{"name": "לבן", "pct": 100}],
    }
    res = _enforce_segformer_category(raw_analysis, segformer_kind="top", label="kurta", language="he")
    assert res["category"] == "Top", f"Expected Top, got: {res['category']}"
    assert res["sub_category"] == "קורטה", f"Expected קורטה, got: {res['sub_category']}"
    assert res["item_type"] == "קורטה", f"Expected קורטה, got: {res['item_type']}"
    assert "מעיל" not in res["name"], f"Expected no מעיל in name, got: {res['name']}"
    assert "מעיל" not in res["caption"], f"Expected no מעיל in caption, got: {res['caption']}"
    assert "קורטה" in res["name"]
    assert "לבנה" in res["name"]


def test_segformer_bottom_overrides_qwen_shirt_hebrew():
    """Verify SegFormer bottom detection overrides Qwen's hallucinated button-up shirt to Bottom/Pants/מכנסיים."""
    from app.services.vision.validation import _enforce_segformer_category
    raw_analysis = {
        "is_clothing": True,
        "category": "Bottom",
        "sub_category": "מכנסיים",
        "item_type": "חולצה מכופתרת",
        "name": "חולצה מכופתרת לבנה",
        "title": "חולצה מכופתרת לבנה",
        "caption": "חולצה מכופתרת לבנה בעיצוב איכותי וקלאסי.",
        "colors": [{"name": "לבן", "pct": 100}],
    }
    res = _enforce_segformer_category(raw_analysis, segformer_kind="bottom", label="pants", language="he")
    assert res["category"] == "Bottom", f"Expected Bottom, got: {res['category']}"
    assert res["sub_category"] == "מכנסיים", f"Expected מכנסיים, got: {res['sub_category']}"
    assert "חולצה" not in res["item_type"], f"Expected no חולצה in item_type, got: {res['item_type']}"
    assert "חולצה" not in res["name"], f"Expected no חולצה in name, got: {res['name']}"
    assert "חולצה" not in res["caption"], f"Expected no חולצה in caption, got: {res['caption']}"
    assert "מכנסי" in res["name"]
    assert "לבנים" in res["name"]


def test_sanitize_cross_category_bottoms_cleans_shirt_terms():
    """Verify _sanitize_cross_category_contamination purges shirt terms from bottom garments."""
    from app.services.vision.validation import _sanitize_cross_category_contamination
    raw_pants = {
        "is_clothing": True,
        "category": "Bottom",
        "sub_category": "Pants",
        "item_type": "Button-Up Shirt",
        "name": "White Button-Up Shirt",
        "title": "White Button-Up Shirt",
        "caption": "White button-up shirt in crisp cotton.",
    }
    _sanitize_cross_category_contamination(raw_pants, language="en")
    assert raw_pants["item_type"] == "Casual Pants"
    assert "Shirt" not in raw_pants["name"]
    assert "shirt" not in raw_pants["caption"].lower()


def test_sherwani_detection_overrides_blazer_hebrew():
    """Verify Sherwani cues override Qwen's hallucinated blazer to Outerwear/Sherwani/שרוואני."""
    from app.services.vision.validation import _enforce_segformer_category
    raw_analysis = {
        "is_clothing": True,
        "category": "Outerwear",
        "sub_category": "Blazer",
        "item_type": "Blazer",
        "name": "בלייזר כחול",
        "title": "בלייזר כחול",
        "caption": "בלייזר כחול מחויט ואלגנטי בעיצוב שרוואני עם צווארון סיני.",
        "colors": [{"name": "כחול", "pct": 100}],
    }
    res = _enforce_segformer_category(raw_analysis, segformer_kind="outerwear", label="sherwani", language="he")
    assert res["category"] == "Outerwear", f"Expected Outerwear, got: {res['category']}"
    assert res["sub_category"] == "שרוואני", f"Expected שרוואני, got: {res['sub_category']}"
    assert res["item_type"] == "שרוואני", f"Expected שרוואני, got: {res['item_type']}"
    assert "בלייזר" not in res["name"], f"Expected no בלייזר in name, got: {res['name']}"
    assert "בלייזר" not in res["caption"], f"Expected no בלייזר in caption, got: {res['caption']}"
    assert "שרוואני" in res["name"]
    assert "כחול" in res["name"]


def test_achkan_detection_overrides_blazer_english():
    """Verify Achkan cues override Qwen's hallucinated blazer to Outerwear/Achkan in English."""
    from app.services.vision.validation import _enforce_segformer_category
    raw_analysis = {
        "is_clothing": True,
        "category": "Outerwear",
        "sub_category": "Blazer",
        "item_type": "Blazer",
        "name": "Blue Blazer",
        "title": "Blue Blazer",
        "caption": "Traditional blue silk achkan with standing mandarin collar.",
        "colors": [{"name": "Blue", "pct": 100}],
    }
    res = _enforce_segformer_category(raw_analysis, segformer_kind="top", label="upper-clothes", language="en")
    assert res["category"] == "Outerwear", f"Expected Outerwear, got: {res['category']}"
    assert res["sub_category"] == "Achkan", f"Expected Achkan, got: {res['sub_category']}"
    assert "Blazer" not in res["name"], f"Expected no Blazer in name, got: {res['name']}"
    assert "Achkan" in res["name"]


def test_hand_masking_skin_chrominance_non_nude_coat():
    """Verify apply_alpha_intersection excises human hand skin at cuffs on non-nude garments even when is_single_item=True."""
    import numpy as np
    from PIL import Image
    import io
    from app.services.clothing_parser import apply_alpha_intersection

    # 100x100 RGBA image
    # Background: transparent (0, 0, 0, 0)
    # Garment body: deep blue (20, 40, 150, 255) in center (y=10..90, x=30..70)
    # Model hands at lateral cuffs: skin-tone (200, 140, 110, 255) at (y=60..85, x=15..28 and x=72..85)
    img_arr = np.zeros((100, 100, 4), dtype=np.uint8)
    img_arr[10:90, 30:70] = [20, 40, 150, 255]  # Deep blue garment

    # Skin color: R=200, G=140, B=110 (cr ~ 152, cb ~ 103, r > g > b, r-g = 60)
    img_arr[60:85, 15:28] = [200, 140, 110, 255]  # Left hand protruding from cuff
    img_arr[60:85, 72:85] = [200, 140, 110, 255]  # Right hand protruding from cuff

    buf = io.BytesIO()
    Image.fromarray(img_arr, mode="RGBA").save(buf, format="PNG")
    png_bytes = buf.getvalue()

    # SegFormer coarse mask covers the garment AND erroneously leaks slightly over the hands
    seg_mask = np.zeros((100, 100), dtype=np.uint8)
    seg_mask[10:90, 30:70] = 255
    seg_mask[60:85, 15:28] = 120  # SegFormer leaked over hands
    seg_mask[60:85, 72:85] = 120

    out_png = apply_alpha_intersection(
        png_bytes,
        seg_mask_bbox=seg_mask,
        category="outerwear",
        label="sherwani",
        is_single_item=True,
    )
    assert out_png is not None, "Expected output PNG bytes"
    out_arr = np.array(Image.open(io.BytesIO(out_png)))

    # Verify blue garment body is preserved (alpha == 255)
    assert np.all(out_arr[20:80, 35:65, 3] > 200), "Garment body fabric must be preserved"

    # Verify hands are excised (alpha ~ 0)
    left_hand_alpha = out_arr[65:80, 18:25, 3]
    right_hand_alpha = out_arr[65:80, 75:82, 3]
    assert np.mean(left_hand_alpha) < 40, f"Left hand must be excised, got mean alpha: {np.mean(left_hand_alpha)}"
    assert np.mean(right_hand_alpha) < 40, f"Right hand must be excised, got mean alpha: {np.mean(right_hand_alpha)}"


def test_kurta_female_model_traditional_no_rings_hebrew():
    """Verify Kurta with female model assigns women gender, traditional dress code, Indian tradition, and purges rings/spring tag collision."""
    raw_kurta = {
        "is_clothing": True,
        "category": "Top",
        "sub_category": "kurta",
        "item_type": "קורטה",
        "model_gender": "women",
        "caption": "קורטה צהובה אלגנטית בעיצוב מסורתי ונוח עם רקמה מעודנת.",
        "colors": [{"name": "צהוב", "pct": 100}],
        "fabric_materials": [{"name": "כותנה", "pct": 100}],
        "season": ["spring", "summer"],
        "tags": ["kurta", "traditional", "spring", "embroidered"],
        "name": "קורטה צהובה",
        "title": "קורטה צהובה",
    }
    res = _coerce_single_garment(raw_kurta, language="he")
    # 1. Name must be Kurta (never חולצת טי) and with feminine agreement
    assert "קורטה" in res["name"]
    assert "חולצת טי" not in res["name"]
    assert "צהובה" in res["name"]
    # 2. Gender must be women (model in photo is female)
    assert res.get("gender") == "women"
    # 3. Dress code must be traditional
    assert res.get("dress_code") == "traditional"
    # 4. Tradition must be Indian / South Asian
    assert res.get("tradition") in ("הודית", "South Asian / Indian")
    # 5. Tags must NOT contain rings (טבעות) or category leaks
    for t in res["tags"]:
        assert t not in ("טבעות", "rings", "ring")


def test_postprocess_mask_preserves_excluded_face_hole():
    """Verify _postprocess_mask keeps excluded face-hole pixels clear instead of filling enclosed holes."""
    import numpy as np
    from app.services.clothing_parser import _postprocess_mask

    ring = np.zeros((120, 120), dtype=np.uint8)
    ring[15:95, 20:100] = 1
    face = np.zeros((120, 120), dtype=bool)
    face[28:55, 45:75] = True
    ring[face] = 0

    cleaned = _postprocess_mask(ring, keep_top_k=1, exclude_mask=face)
    # Outer ring remains solid while face interior remains empty
    assert cleaned[18:24, 50:70].mean() > 0.8
    assert cleaned[34:49, 50:70].sum() == 0


def test_apply_alpha_intersection_excises_face_and_abaya_from_worn_hijab():
    """Verify worn headwear/hijab cutout removes both the enclosed model face and underlying dress."""
    import io
    import numpy as np
    from PIL import Image
    from app.services.clothing_parser import apply_alpha_intersection

    img_arr = np.zeros((120, 120, 4), dtype=np.uint8)
    # Burgundy hijab crown & shoulder drape
    img_arr[10:95, 20:95] = [125, 30, 45, 255]
    # Model's face oval in the upper center opening
    img_arr[22:50, 42:72] = [215, 165, 130, 255]
    # Underlying black abaya/dress visible at lower right
    img_arr[70:115, 55:100] = [18, 18, 20, 255]

    buf = io.BytesIO()
    Image.fromarray(img_arr, mode="RGBA").save(buf, format="PNG")
    png_bytes = buf.getvalue()

    seg_mask = np.zeros((120, 120), dtype=np.uint8)
    seg_mask[10:90, 20:95] = 255
    seg_mask[22:50, 42:72] = 0
    seg_mask[70:115, 55:100] = 0

    human_mask = np.zeros((120, 120), dtype=np.uint8)
    human_mask[22:50, 42:72] = 255

    other_mask = np.zeros((120, 120), dtype=np.uint8)
    other_mask[70:115, 55:100] = 255

    out_png = apply_alpha_intersection(
        png_bytes,
        seg_mask_bbox=seg_mask,
        category="headwear",
        label="hijab",
        human_mask=human_mask,
        other_mask=other_mask,
        is_single_item=False,
    )
    assert out_png is not None
    out_arr = np.array(Image.open(io.BytesIO(out_png)))

    assert np.mean(out_arr[55:80, 25:45, 3]) > 200, "Hijab drape fabric must stay opaque"
    assert np.mean(out_arr[27:45, 47:67, 3]) < 40, "Model face inside hijab must be excised"
    assert np.mean(out_arr[78:105, 65:92, 3]) < 40, "Underlying abaya/dress must be excised"


def test_framed_face_detection_and_hijab_abaya_nms_separation():
    """Framed face blob inside crown+drape overrides warm wall noise and prevents headwear/dress merging."""
    import numpy as np
    from app.services.clothing_parser import (
        _detect_framed_face_skin_mask,
        _suppress_overlapping_garments,
    )

    H, W = 120, 100
    class_mask = np.zeros((H, W), dtype=np.uint8)
    hijab_mask = np.zeros((H, W), dtype=np.uint8)
    dress_mask = np.zeros((H, W), dtype=np.uint8)
    hijab_mask[10:95, 15:85] = 1
    hijab_mask[20:46, 36:64] = 0
    dress_mask[75:115, 40:82] = 1
    dress_mask[75:95, 40:82] = 1
    class_mask[hijab_mask > 0] = 13
    class_mask[dress_mask > 0] = 11

    skin_outside = np.zeros((H, W), dtype=bool)
    skin_outside[22:44, 38:62] = True  # Interior framed face
    skin_outside[:, :3] = True  # Simulated warm wall strip on left border

    face_mask = _detect_framed_face_skin_mask(skin_outside, class_mask, (H, W))
    assert face_mask[30, 50]
    assert not face_mask[30, 1], "Border wall skin strip must not be classified as face"

    by_label = {
        "hijab": {"label": "hijab", "category": "headwear", "score": 0.95, "mask": hijab_mask},
        "dress": {"label": "dress", "category": "dress", "score": 0.95, "mask": dress_mask},
    }
    kept = _suppress_overlapping_garments(by_label, has_human=True, count_hint=None)
    assert "hijab" in kept
    assert "dress" in kept


def test_suppress_overlapping_garments_keeps_worn_hijab_separate_from_coat():
    """Worn hijab and outer coat stay separate when has_human=True, while flat-lay hood still merges into coat."""
    import numpy as np
    from app.services.clothing_parser import _suppress_overlapping_garments

    H, W = 120, 100
    coat_mask = np.zeros((H, W), dtype=np.uint8)
    coat_mask[50:115, 15:85] = 1

    hijab_mask = np.zeros((H, W), dtype=np.uint8)
    hijab_mask[8:72, 32:68] = 1  # touches/overlaps coat neckline

    by_label_worn = {
        "hijab": {"label": "hijab", "category": "headwear", "score": 0.95, "mask": hijab_mask.copy()},
        "coat": {"label": "coat", "category": "outerwear", "score": 0.95, "mask": coat_mask.copy()},
    }
    kept_worn = _suppress_overlapping_garments(by_label_worn, has_human=True, count_hint=None)
    assert "hijab" in kept_worn
    assert "coat" in kept_worn

    hood_mask = np.zeros((H, W), dtype=np.uint8)
    hood_mask[35:54, 38:62] = 1
    by_label_flatlay = {
        "coat": {"label": "coat", "category": "outerwear", "score": 0.95, "mask": coat_mask.copy()},
        "Hat": {"label": "Hat", "category": "headwear", "score": 0.95, "mask": hood_mask},
    }
    kept_flatlay = _suppress_overlapping_garments(by_label_flatlay, has_human=False, count_hint=1)
    assert "coat" in kept_flatlay
    assert "Hat" not in kept_flatlay


def test_recover_hijab_crown_mask_reclaims_unlabelled_crown_without_stealing_coat_or_face():
    """Missing right-side hijab crown labelled unlabelled (cid=0) is recovered by color connectivity without stealing coat or face."""
    import numpy as np
    from app.services.clothing_parser import _recover_hijab_crown_mask

    H, W = 120, 100
    img_arr = np.full((H, W, 3), 215, dtype=np.uint8)  # Bright studio backdrop
    # Dark charcoal jersey hijab crown & neck wrap (12..65, 30..70) excluding face (22..48, 38..62)
    img_arr[12:66, 30:71] = [40, 39, 41]
    img_arr[22:48, 38:63] = [195, 130, 95]  # Face skin (r > g > b)
    # Coat below y=66
    img_arr[66:115, 15:85] = [30, 30, 32]

    face_mask = np.zeros((H, W), dtype=bool)
    face_mask[22:48, 38:63] = True

    class_mask = np.zeros((H, W), dtype=np.uint8)
    # Only left/bottom of hijab segmented (right crown x=52..70 left as cid=0)
    hijab_seg = np.zeros((H, W), dtype=np.uint8)
    hijab_seg[12:66, 30:52] = 1
    hijab_seg[48:66, 52:71] = 1
    hijab_seg[22:48, 38:52] = 0
    class_mask[hijab_seg > 0] = 16
    class_mask[66:115, 15:85] = 10  # Coat class id

    recovered = _recover_hijab_crown_mask(hijab_seg, face_mask, img_arr, class_mask)
    assert recovered[16, 62] == 1, "Top-right unlabelled crown connected to hijab must be recovered"
    assert recovered[35, 50] == 0, "Framed face pixels must stay excluded"
    assert recovered[80, 50] == 0, "Coat pixels below must not be absorbed"
    assert recovered[15, 10] == 0, "Bright background border must stay excluded"


def test_apply_alpha_intersection_preserves_full_hijab_crown_while_excising_face_and_coat():
    """When SegFormer misses the top-right hijab crown, apply_alpha_intersection keeps rembg's full crown while removing face & coat."""
    import io
    import numpy as np
    from PIL import Image
    from app.services.clothing_parser import apply_alpha_intersection

    H, W = 120, 100
    img_arr = np.zeros((H, W, 4), dtype=np.uint8)
    # Full rembg hijab crown & drape (solid alpha)
    img_arr[10:78, 28:74] = [38, 38, 40, 255]
    # Coat underneath (y=68..115)
    img_arr[68:115, 15:85] = [25, 25, 28, 255]
    # Re-paint overlapping hijab right drape on y=68..78, x=52..72
    img_arr[68:78, 52:72] = [38, 38, 40, 255]

    buf = io.BytesIO()
    Image.fromarray(img_arr, mode="RGBA").save(buf, format="PNG")

    seg_mask = np.zeros((H, W), dtype=np.uint8)
    seg_mask[10:68, 28:50] = 255  # Top-right crown (y=10..42, x=52..74) missing!
    seg_mask[44:78, 52:72] = 255

    human_mask = np.zeros((H, W), dtype=np.uint8)
    human_mask[20:46, 38:62] = 255

    other_mask = np.zeros((H, W), dtype=np.uint8)
    other_mask[68:115, 15:50] = 255

    out_png = apply_alpha_intersection(
        buf.getvalue(),
        seg_mask_bbox=seg_mask,
        category="headwear",
        label="hijab",
        human_mask=human_mask,
        other_mask=other_mask,
        is_single_item=False,
    )
    assert out_png is not None
    out_arr = np.array(Image.open(io.BytesIO(out_png)))

    assert np.mean(out_arr[11:18, 55:72, 3]) > 200, "Missing top-right rembg crown above face must be preserved"
    assert np.mean(out_arr[18:40, 65:72, 3]) > 200, "Missing right-side rembg crown drape must be preserved"
    assert np.mean(out_arr[24:42, 42:58, 3]) < 40, "Model face inside hijab must be excised"
    excised_face = out_arr[24:42, 42:58]
    zero_alpha = excised_face[:, :, 3] == 0
    assert zero_alpha.any(), "Expected fully transparent face pixels in excised region"
    assert np.all(excised_face[zero_alpha, :3] == 0), "Transparent excised face pixels must have RGB purged to (0,0,0)"
    assert np.mean(out_arr[85:110, 20:45, 3]) < 40, "Underlying coat must be excised"


def test_pick_segformer_mask_returns_worn_hijab_and_builds_other_mask():
    """pick_segformer_mask_for_category returns worn hijab mask while still skipping standalone hats/bags."""
    import numpy as np
    from app.services.closet_service import build_other_garments_mask, pick_segformer_mask_for_category

    hijab_m = np.ones((10, 10), dtype=np.uint8)
    coat_m = np.ones((10, 10), dtype=np.uint8)
    human_m = np.ones((10, 10), dtype=np.uint8)

    garments_with_hijab = [
        {"label": "hijab", "category": "headwear", "mask": hijab_m, "_human_mask_full": human_m},
        {"label": "coat", "category": "outerwear", "mask": coat_m, "_human_mask_full": None},
    ]
    picked, picked_hm = pick_segformer_mask_for_category(garments_with_hijab, "Accessories")
    assert picked is hijab_m
    assert picked_hm is human_m
    other = build_other_garments_mask(garments_with_hijab, picked)
    assert other is not None and np.array_equal(other, coat_m)

    garments_standalone_hat = [
        {"label": "hat", "category": "headwear", "mask": hijab_m, "_human_mask_full": None},
    ]
    p2, hm2 = pick_segformer_mask_for_category(garments_standalone_hat, "Headwear")
    assert p2 is None and hm2 is None


def test_promote_headwear_hood_in_mask_separates_hijab_from_hoodie():
    """Verify hood co-occurring with headwear or framing a distant face hole promotes to headwear while hoodie hoods stay attached."""
    import numpy as np
    from app.services.clothing_parser import _promote_headwear_hood_in_mask

    id2label = {
        0: "unlabelled",
        2: "top, t-shirt, sweatshirt",
        16: "headband, head covering, hair accessory",
        28: "hood",
    }

    sp = np.zeros((100, 100), dtype=np.uint8)
    sp[5:55, 25:75] = 28
    sp[20:45, 38:62] = 0
    sp[55:70, 42:58] = 16
    sp[55:98, 5:95] = 2
    promoted = _promote_headwear_hood_in_mask(sp, id2label)
    assert np.all(promoted[sp == 28] == 16), "Hijab hood + headwear must promote to headwear (16)"

    hoodie = np.zeros((100, 100), dtype=np.uint8)
    hoodie[22:36, 38:62] = 28
    hoodie[34:90, 20:80] = 2
    kept_hoodie = _promote_headwear_hood_in_mask(hoodie, id2label)
    assert np.all(kept_hoodie[hoodie == 28] == 28), "Attached hoodie hood must remain hood for top absorption"


def test_framed_face_detection_includes_enclosed_eyes_and_undercap():
    """Verify enclosed face opening removes dark non-skin details (eyes/undercap) even on camel backdrop."""
    import numpy as np
    from app.services.clothing_parser import _detect_framed_face_skin_mask

    H, W = 120, 100
    class_mask = np.zeros((H, W), dtype=np.uint8)
    class_mask[10:95, 15:85] = 16
    class_mask[20:54, 34:66] = 0

    skin_outside = np.zeros((H, W), dtype=bool)
    skin_outside[25:54, 34:66] = True
    skin_outside[:40, :6] = True
    skin_outside[:40, 94:] = True
    skin_outside[32:35, 42:47] = False
    skin_outside[32:35, 53:58] = False

    face_mask = _detect_framed_face_skin_mask(skin_outside, class_mask, (H, W))
    assert face_mask[33, 44], "Dark eyes inside face hole must be covered by face_mask"
    assert face_mask[22, 50], "Enclosed hairline/undercap inside face hole must be covered by face_mask"
    assert not face_mask[15, 2], "Warm camel wall border must never be marked as face"






