"""Canonical garment taxonomy, enum allowlists, wearable rescue, and category normalization.

Pure leaf module with ZERO ``app.*`` imports so both low-level schemas/canonicalizers
and high-level vision, closet, and stylist services can depend on one source of truth
without upward dependency cycles.
"""
from __future__ import annotations

import re
from typing import Any

CANONICAL_CATEGORIES: tuple[str, ...] = (
    "Base Layer",
    "Mid Layer",
    "Outer Layer / Shell",
    "Bottom",
    "Full Body",
    "Footwear",
    "Accessories",
    "Underwear",
)

CANONICAL_CATEGORY_BY_SLOT: dict[str, str] = {
    "top": "Top",
    "bottom": "Bottom",
    "outerwear": "Outerwear",
    "dress": "Full Body",
    "shoes": "Footwear",
    "accessory": "Accessories",
    "underwear": "Underwear",
}

CATEGORY_FILTER_SYNONYMS: dict[str, list[str]] = {
    "top": ["top", "tops", "base layer", "base_layer"],
    "base_layer": ["base layer", "base_layer", "top", "tops"],
    "base layer": ["base layer", "base_layer", "top", "tops"],
    "mid_layer": ["mid layer", "mid_layer", "outerwear", "top", "tops"],
    "mid layer": ["mid layer", "mid_layer", "outerwear", "top", "tops"],
    "outer_layer": ["outer layer / shell", "outer layer", "outer_layer", "shell", "outerwear"],
    "outer layer": ["outer layer / shell", "outer layer", "outer_layer", "shell", "outerwear"],
    "outer layer / shell": ["outer layer / shell", "outer layer", "outer_layer", "shell", "outerwear"],
    "outerwear": ["outerwear", "mid layer", "mid_layer", "outer layer / shell", "outer layer", "outer_layer", "shell"],
    "bottom": ["bottom", "bottoms"],
    "shoes": ["shoes", "footwear"],
    "footwear": ["shoes", "footwear"],
    "accessory": ["accessory", "accessories"],
    "accessories": ["accessory", "accessories"],
    "dress": ["dress", "dresses", "full body"],
    "full body": ["dress", "dresses", "full body"],
    "full_body": ["dress", "dresses", "full body"],
    "underwear": ["underwear", "lingerie"],
}

VALID_STATE: set[str] = {"new", "used"}
VALID_CONDITION: set[str] = {"bad", "fair", "good", "excellent"}
VALID_QUALITY: set[str] = {"budget", "mid", "premium", "luxury"}
VALID_GENDER: set[str] = {"men", "women", "unisex", "kids"}
VALID_DRESS_CODE: set[str] = {
    "casual",
    "smart-casual",
    "business",
    "formal",
    "athletic",
    "traditional",
}
VALID_FIT: set[str] = {"slim", "regular", "loose", "oversized", "flared"}
VALID_SEASONS: set[str] = {"spring", "summer", "fall", "winter", "all"}
VALID_PATTERN: set[str] = {
    "solid",
    "striped",
    "plaid",
    "floral",
    "herringbone",
    "polka",
    "polka-dot",
    "polka_dot",
    "paisley",
    "geometric",
    "animal_print",
    "animal-print",
    "graphic",
    "tie_dye",
    "tie-dye",
    "abstract",
    "printed",
    "print",
    "camouflage",
    "embroidered",
}

FOOTWEAR_ANATOMY_ENUMS: dict[str, set[str]] = {
    "silhouette": {
        "t_strap",
        "thong_flipflop",
        "slide_single",
        "slide_double",
        "criss_cross",
        "ankle_strap",
        "gladiator",
        "fisherman",
        "sport_velcro",
        "slingback",
        "wedge_sandal",
        "closed_shoe",
    },
    "sole_type": {
        "flat_leather",
        "contoured_cork",
        "flatform",
        "wedge",
        "block_heel",
        "stiletto",
        "lug_sole",
        "athletic",
    },
    "toe_style": {
        "open_round",
        "open_square",
        "open_almond",
        "thong_post",
        "toe_ring",
        "peep_toe",
        "closed_round",
        "closed_pointed",
    },
    "forefoot_strap": {
        "none",
        "toe_post_only",
        "v_thong",
        "single_band",
        "double_band",
        "criss_cross",
        "multi_thin",
        "caged",
    },
    "instep_strap": {
        "none",
        "t_stem",
        "scalloped_v_collar",
        "buckle_band",
        "double_buckle",
        "criss_cross",
        "ring_bridge",
        "caged",
    },
    "back_style": {
        "open_backless",
        "slingback",
        "ankle_strap",
        "open_heel_cup",
        "closed_heel_counter",
        "lace_up_calf",
    },
    "strap_width": {"delicate", "medium", "wide"},
}
FOOTWEAR_HARDWARE_ENUM: set[str] = {
    "none",
    "micro_studs",
    "metal_ring",
    "buckle",
    "ankle_buckle",
    "chain",
    "bow",
    "rhinestones",
}

GARMENT_ANATOMY_ENUMS: dict[str, set[str]] = {
    "hem_landmark": {
        "underbust",
        "cropped",
        "waist",
        "high_hip",
        "hip",
        "upper_thigh",
        "mid_thigh",
        "above_knee",
        "knee",
        "below_knee",
        "mid_calf",
        "ankle",
        "floor",
    },
    "sleeve_length": {
        "sleeveless",
        "cap",
        "short",
        "elbow",
        "three_quarter",
        "long",
    },
    "neckline": {
        "crew",
        "v_neck",
        "scoop",
        "square",
        "boat_neck",
        "off_shoulder",
        "collar",
        "mandarin",
        "turtleneck",
        "strapless",
        "sweetheart",
        "halter",
        "one_shoulder",
        "open_lapel",
    },
    "silhouette_shape": {
        "fitted",
        "bodycon",
        "pencil",
        "straight",
        "sheath",
        "a_line",
        "fit_and_flare",
        "empire",
        "flared",
        "ballgown",
        "mermaid",
        "wrap",
        "shift",
        "boxy",
        "draped",
    },
    "side_slits": {"none", "short", "knee", "thigh"},
    "strap_style": {
        "none",
        "strapless",
        "spaghetti",
        "thin",
        "wide",
        "racerback",
        "cap",
        "halter",
        "one_shoulder",
    },
}

CLOTHING_CATEGORIES_WITH_ANATOMY: set[str] = {
    "top",
    "base layer",
    "mid layer",
    "outer layer / shell",
    "outer layer",
    "bottom",
    "outerwear",
    "full body",
    "dress",
    "underwear",
}


def clean_opt_enum(
    val: Any, allowed: set[str], default: str | None = None
) -> str | None:
    """Normalize an optional enum string against ``allowed`` case-insensitively."""
    if isinstance(val, str):
        norm = val.strip().lower()
        if norm in allowed:
            return norm
    return default


def norm_category(cat: Any) -> str:
    """Normalize raw clothing categories into standard taxonomy slot tokens."""
    s = str(cat or "").strip().lower().replace(" ", "_").replace("-", "_")
    if s in (
        "top", "tops", "base_layer", "baselayer", "first_layer", "inner_layer",
        "shirt", "shirts", "t_shirt", "tshirt", "tshirts",
        "polo", "sweater", "sweaters", "blouse", "blouses", "hoodie",
        "hoodies", "tank", "tank_top", "tanktop", "crop_top", "sweatshirt",
        "cardigan", "knitwear", "topwear", "חלק_עליון", "שכבת_בסיס", "חולצה", "חולצות",
        "גופייה", "גופיה", "סוודר", "קפוצ'ון", "עליון", "قميص", "بلوزة", "طبقة_أساسية",
        "basisschicht", "capa_base", "couche_de_base", "आधार_परत", "strato_base",
        "ベースレイヤー", "basislaag", "camada_base", "базовый_слой", "基础层",
    ):
        return "top"
    if s in (
        "bottom", "bottoms", "pants", "shorts", "jeans", "skirt", "skirts",
        "trousers", "joggers", "leggings", "sweatpants", "chinos", "slacks",
        "bottomwear", "חלק_תחתון", "מכנסיים", "מכנס", "ג'ינס", "שורטס",
        "חצאית", "תחתון", "טייץ", "טייטס", "ברמודה",
        "بنطلون", "سروال", "تنورة", "قطعة_سفلية",
        "inferior", "bas", "unterteil", "pantaloni_e_gonne", "partes_de_baixo",
        "onderkleding", "низ", "下装", "ボトムス", "बॉटम्स",
    ):
        return "bottom"
    if s in (
        "footwear", "shoes", "shoe", "sneakers", "sneaker", "boots", "boot",
        "sandals", "sandal", "heels", "heel", "loafers", "loafer", "slides",
        "slippers", "flats", "נעליים", "נעל", "מגפיים", "סנדלים", "כפכפים",
        "הנעלה", "מוקסינים", "حذاء", "أحذية", "صندل",
        "calzado", "zapatos", "chaussure", "chaussures", "schuhwerk", "schuhe",
        "scarpe", "calçados", "calcados", "sapatos", "schoenen", "обувь", "туфли",
        "鞋履", "鞋子", "シューズ", "靴", "जूते",
    ):
        return "shoes"
    if s in (
        "dress", "dresses", "jumpsuit", "jumpsuits", "suit", "suits", "overall",
        "overalls", "dungaree", "dungarees", "full_body", "full_body_suit",
        "romper", "gown", "tracksuit", "bodysuit", "unitard",
        "set", "sets", "two_piece", "two_pieces", "2_piece", "2_pieces",
        "co_ord", "coords", "matching_set", "outfit", "outfit_set", "playsuit",
        "שמלה", "שמלות", "חלק_שלם", "אוברול", "סרבל", "חליפה", "חליפות", "סט",
        "فستان", "قطعة_كاملة",
        "vestido", "cuerpo_entero", "robe", "corps_entier", "kleid", "ganzkörper",
        "abito", "completi_e_abiti", "corpo_inteiro", "jurk", "volledig_lichaam",
        "платье", "полный_образ_/_платья", "连衣裙", "连体/套装", "ドレス",
        "ワンピース/セットアップ", "ड्रेस", "फुल_बॉडी_/_ड्रेस",
    ):
        return "dress"
    if s in (
        "outerwear", "mid_layer", "midlayer", "middle_layer", "insulating_layer",
        "outer_layer", "outer_layer_/_shell", "outer_layer_shell", "outer_shell", "shell", "shell_layer",
        "jacket", "jackets", "coat", "coats", "blazer",
        "blazers", "parka", "trench", "vest", "overcoat",
        "עליונית", "שכבת_ביניים", "שכבה_חיצונית_/_מעטפת", "שכבה_חיצונית", "מעטפת",
        "ז'קט", "ג'קט", "מעיל", "בלייזר", "וסט", "מקטורן",
        "جاكيت", "معطف", "سترة", "ستره", "جيليه", "جليكت", "فست", "طبقة_متوسطة", "طبقة_خارجية_/_واقية", "طبقة_خارجية",
        "zwischenschicht", "capa_intermedia", "couche_intermédiaire", "couche_intermediaire",
        "strato_intermedio", "tussenlaag", "camada_intermediária", "camada_intermediaria",
        "средний_слой", "中间层", "ミドルレイヤー", "मध्य_परत",
        "außenschicht_/_shell", "außenschicht", "capa_exterior_/_shell", "capa_exterior",
        "couche_externe_/_shell", "couche_externe", "strato_esterno_/_guscio", "strato_esterno",
        "buitenlaag_/_shell", "buitenlaag", "camada_externa_/_shell", "camada_externa",
        "внешний_слой_/_защитная_оболочка", "внешний_слой", "外层_/_防护壳", "外层",
        "アウターレイヤー／シェル", "アウターレイヤー", "बाहरी_परत_/_शेल", "बाहरी_परत",
    ):
        return "outerwear"
    return "accessory"


def canonicalize_category(raw: Any, default: str | None = None) -> str | None:
    """Normalize any category string or localized alias into DressApp's canonical Title Case taxonomy."""
    if raw is None:
        return default
    text = str(raw).strip()
    if not text:
        return default

    low = text.lower().replace("-", "_").replace(" ", "_")
    if low in ("unknown", "other", "none", "n/a", "na", "item", "garment"):
        return default
    if low in (
        "base_layer", "baselayer", "first_layer",
        "שכבת_בסיס", "طبقة_أساسية", "basisschicht", "capa_base", "couche_de_base",
        "आधार_परत", "strato_base", "ベースレイヤー", "basislaag", "camada_base",
        "базовый_слой", "基础层",
    ):
        return "Base Layer"
    if low in (
        "mid_layer", "midlayer", "middle_layer", "insulating_layer",
        "שכבת_ביניים", "طبقة_متوسطة", "zwischenschicht", "capa_intermedia",
        "couche_intermédiaire", "couche_intermediaire", "मध्य_परत", "strato_intermedio",
        "ミドルレイヤー", "tussenlaag", "camada_intermediária", "camada_intermediaria",
        "средний_слой", "中间层",
    ):
        return "Mid Layer"
    if low in (
        "outer_layer", "outer_layer_/_shell", "outer_layer_shell", "outer_shell", "shell", "shell_layer",
        "שכבה_חיצונית_/_מעטפת", "שכבה_חיצונית", "מעטפת",
        "طبقة_خارجية_/_واقية", "طبقة_خارجية",
        "außenschicht_/_shell", "aussenschicht_/_shell", "außenschicht",
        "capa_exterior_/_shell", "capa_exterior",
        "couche_externe_/_shell", "couche_externe",
        "बाहरी_परत_/_शेल", "बाहरी_परत",
        "strato_esterno_/_guscio", "strato_esterno",
        "アウターレイヤー／シェル", "アウターレイヤー",
        "buitenlaag_/_shell", "buitenlaag",
        "camada_externa_/_shell", "camada_externa",
        "внешний_слой_/_защитная_оболочка", "внешний_слой",
        "外层_/_防护壳", "外层",
    ):
        return "Outer Layer / Shell"
    if low in (
        "underwear", "bra", "bras", "bralette", "lingerie", "boxer", "boxers",
        "הלבשה_תחתונה", "חזייה", "חזיה",
        "ملابس_داخلية", "ropa_interior", "sous_vêtement", "sous_vetement",
        "unterwäsche", "unterwaesche", "intimo", "roupa_íntima", "roupa_intima",
        "ondergoed", "нижнее_бельё", "нижнее_белье", "内衣", "アンダーウェア", "अंडरवियर",
    ):
        return "Underwear"
    if low in (
        "accessories", "accessory", "bag", "bags", "hat", "hats", "headwear", "belt", "belts",
        "scarf", "sunglasses", "jewelry", "watch", "אקססוריז", "אביזר", "אביזרים", "תיק", "תיקים", "כובע", "חגורה",
        "إكسسوارات", "إكسسوار", "accesorios", "accesorio", "accessoires", "accessoire",
        "accessori", "accessorio", "acessórios", "acessório", "acessorios", "acessorio",
        "аксессуары", "аксессуар", "配饰", "アクセサリー", "小物", "एक्सेसरीज़", "एक्सेसरी",
    ):
        return "Accessories"
    if low in (
        "full_body", "fullbody", "one_piece", "dress", "dresses", "jumpsuit", "jumpsuits",
        "suit", "suits", "overall", "overalls", "dungaree", "dungarees", "romper", "gown",
        "שמלה", "שמלות", "גוף_מלא", "חלק_שלם", "אוברול",
        "فستان", "قطعة_كاملة", "vestido", "cuerpo_entero", "robe", "corps_entier",
        "kleid", "ganzkörper", "abito", "completi_e_abiti", "corpo_inteiro",
        "jurk", "volledig_lichaam", "платье", "полный_образ_/_платья",
        "连衣裙", "连体/套装", "ドレス", "ワンピース/セットアップ", "ड्रेस", "फुल_बॉडी_/_ड्रेस",
    ):
        return "Full Body"
    if low in (
        "footwear", "shoes", "shoe", "sneaker", "sneakers", "boot", "boots",
        "sandal", "sandals", "heel", "heels", "loafer", "loafers", "flats", "slippers", "slides",
        "נעליים", "נעל", "הנעלה", "מגפיים", "סנדלים",
        "حذاء", "أحذية", "calzado", "zapatos", "chaussure", "chaussures",
        "schuhwerk", "schuhe", "scarpe", "calçados", "calcados", "sapatos",
        "schoenen", "обувь", "туфли", "鞋履", "鞋子", "シューズ", "靴", "जूते",
    ):
        return "Footwear"

    slot = norm_category(text)
    if slot == "accessory" and low not in ("accessory", "accessories"):
        return "Accessories"
    return CANONICAL_CATEGORY_BY_SLOT.get(slot, text.title())


def category_filter_synonyms(category: str | None) -> tuple[list[str], str | None]:
    """Return ``(accepted_synonyms, layer_filter_key)`` for closet item list filtering."""
    requested = (category or "").strip().lower()
    if not requested:
        return [], None
    layer_filter_key: str | None = None
    if requested in ("base_layer", "base layer"):
        layer_filter_key = "base_layer"
    elif requested in ("mid_layer", "mid layer"):
        layer_filter_key = "mid_layer"
    elif requested in ("outer_layer", "outer layer", "outer layer / shell"):
        layer_filter_key = "outer_layer"
    synonyms = list(CATEGORY_FILTER_SYNONYMS.get(requested, [requested]))
    return synonyms, layer_filter_key


_DRESS_CODE_SLUG_ALIASES: dict[str, str] = {
    "smart": "smart_casual",
    "business_casual": "smart_casual",
    "casual_wear": "casual",
    "casualwear": "casual",
    "loungewear": "casual",
    "lounge": "casual",
    "sleepwear": "casual",
    "homewear": "casual",
    "sport": "sporty",
    "athletic": "sporty",
    "active": "sporty",
    "יומיומי": "casual",
    "יומיום": "casual",
    "קזואל": "casual",
    "בגדי_בית": "casual",
    "בגדי_פנאי": "casual",
    "סמארט_קזואל": "smart_casual",
    "אלגנטי_יומיומי": "smart_casual",
    "עסקי": "business",
    "רשמי": "formal",
}


def canonical_dress_code_slug(item_or_raw: dict[str, Any] | str | None) -> str:
    """Normalize an item's explicit ``dress_code`` slug (e.g., ``'Smart-casual'`` -> ``'smart_casual'``)."""
    raw_val = item_or_raw.get("dress_code") if isinstance(item_or_raw, dict) else item_or_raw
    raw = str(raw_val or "").strip().lower()
    if not raw:
        return ""
    norm = raw.replace("-", "_").replace(" ", "_")
    return _DRESS_CODE_SLUG_ALIASES.get(norm, norm)


_GLOVE_KEYWORDS: tuple[str, ...] = (
    "glove", "gloves", "mitten", "mittens", "gauntlet", "gauntlets",
    "כפפה", "כפפות",
    "قفاز", "قفازات",
    "handschuh", "handschuhe", "fäustling",
    "guante", "guantes", "manopla",
    "gant", "gants", "moufle",
    "guanto", "guanti", "manopola",
    "luva", "luvas",
    "handschoen", "handschoenen", "wanten",
    "перчатк", "варежк", "рукавиц",
    "दस्ताने", "दस्ताना",
    "手袋", "ミトン",
    "手套", "连指手套",
)

_SCARF_KEYWORDS: tuple[str, ...] = (
    "scarf", "scarves", "shawl", "wraps",
    "צעיף", "צעיפים", "שאל",
    "وشاح", "شال",
    "schal", "halstuch",
    "bufanda", "chal",
    "écharpe", "echarpe", "foulard",
    "sciarpa", "scialle",
    "cachecol", "lenço",
    "sjaal",
    "шарф", "платок",
    "स्कार्फ", "शॉल", "दुपट्टा",
    "スカーフ", "マフラー", "ストール",
    "围巾", "披肩",
)

_LATIN_GLOVE_RE = re.compile(
    r"(?<![a-zA-Z\u00C0-\u024F])(?:"
    r"gloves?|mittens?|gauntlets?|handschuhe?|fäustling|"
    r"guant[ei]s?|guanto|manopla|manopola|gants?|moufle|luvas?|handschoen(?:en)?|wanten"
    r")(?![a-zA-Z\u00C0-\u024F])",
    re.IGNORECASE,
)

_NON_LATIN_GLOVE_KEYWORDS: tuple[str, ...] = (
    "כפפה", "כפפות",
    "قفاز", "قفازات",
    "перчатк", "варежк", "рукавиц",
    "दस्ताने", "दस्ताना",
    "手袋", "ミトン",
    "手套", "连指手套",
)

_LATIN_HEADSCARF_HIJAB_RE = re.compile(
    r"(?<![a-zA-Z\u00C0-\u024F])(?:"
    r"hijabs?|shaylas?|khimars?|niqabs?|hiyabs?|burqas?|burkas?|"
    r"headscar(?:f|ves)|head\s*wraps?|headwrap|head\s*covering|"
    r"tichels?|mitpach[ao]t|turbans?|keffiyehs?|kuffiyehs?|shemaghs?|ghutras?|"
    r"kopftuch|hoofddoek(?:en)?"
    r")(?![a-zA-Z\u00C0-\u024F])",
    re.IGNORECASE,
)

_NON_LATIN_HEADSCARF_HIJAB_KEYWORDS: tuple[str, ...] = (
    "חיג'אב", "חיגאב", "חג'אב", "חגאב", "טיכל", "מטפחת ראש", "כאפייה", "שמאג", "טורבן",
    "حجاب", "شيلة", "خمار", "طرحة", "نقاب", "كوفية", "عمامة",
    "хиджаб", "тюрбан",
    "ヒジャブ", "ターバン",
    "हिजाब",
    "头巾", "包头巾",
)


def has_headscarf_hijab_keyword(text: str | None) -> bool:
    """Return True when ``text`` clearly identifies a hijab, headscarf, or wrapped headwear."""
    if not text:
        return False
    low = str(text).lower()
    if _LATIN_HEADSCARF_HIJAB_RE.search(low):
        return True
    return any(kw in low for kw in _NON_LATIN_HEADSCARF_HIJAB_KEYWORDS)


def has_specific_hijab_keyword(text: str | None) -> bool:
    """Return True when ``text`` specifically names a hijab / shayla / sheila / khimar."""
    if not text:
        return False
    low = str(text).lower()
    if re.search(
        r"\b(hijabs?|shaylas?|sheilas?|khimars?|niqabs?|hiyabs?|al-?amiras?|jilbabs?|chadors?|burqas?|burkas?)\b",
        low,
        re.IGNORECASE,
    ):
        return True
    return any(
        kw in low
        for kw in (
            "חיג'אב", "חיגאב", "חג'אב", "חגאב", "ניקאב", "ג'ילבאב", "שילה",
            "حجاب", "شيلة", "خمار", "طرحة", "نقاب", "جلباب",
            "хиджаб", "ヒジャブ", "हिजाब",
        )
    )


def has_glove_keyword(text: str | None) -> bool:
    """Return True when ``text`` contains a genuine glove/mitten keyword (avoiding substring hits like 'gant' in 'élégant')."""
    if not text:
        return False
    low = str(text).lower()
    if _LATIN_GLOVE_RE.search(low):
        return True
    return any(kw in low for kw in _NON_LATIN_GLOVE_KEYWORDS)


_WEARABLE_NON_GLOVE_RESCUE_KEYWORDS: tuple[str, ...] = _SCARF_KEYWORDS + (
    "belt", "sunglasses", "glasses", "eyewear", "hat", "cap", "beanie", "beret",
    "bag", "handbag", "tote", "purse", "backpack", "shoe", "shoes", "sneaker",
    "sneakers", "boot", "boots", "sandal", "sandals", "jewelry", "watch",
    "necklace", "bracelet",
    "חגורה", "משקפיים", "משקפי", "כובע", "תיק", "נעל", "נעליים", "סנדל",
    "סנדלים", "מגף", "מגפיים", "סניקרס", "שעון", "שרשרת", "צמיד",
)
_WEARABLE_RESCUE_KEYWORDS: tuple[str, ...] = _GLOVE_KEYWORDS + _WEARABLE_NON_GLOVE_RESCUE_KEYWORDS

_NON_CLOTHING_OBJECT_PHRASES: tuple[str, ...] = (
    "water bottle", "plastic bottle", "disposable bottle", "water flask",
    "tumbler", "drink cup", "beverage", "thermos", "drinking glass",
    "coffee mug", "coffee cup", "tea cup", "soda can", "aluminum can",
    "smartphone", "cell phone", "mobile phone", "telephone", "iphone", "android phone",
    "laptop", "tablet", "electronics", "keychain", "car keys",
    "handheld object", "bare skin", "furniture", "umbrella stand",
)

_NON_CLOTHING_OBJECT_WORDS: tuple[str, ...] = (
    "bottle", "flask", "phone", "keys", "book", "mug", "cup",
)


def _has_non_clothing_object(combined_text: str) -> bool:
    """Return True when text clearly names a non-wearable physical object."""
    if any(p in combined_text for p in _NON_CLOTHING_OBJECT_PHRASES):
        return True
    return any(re.search(rf"\b{re.escape(w)}\b", combined_text) for w in _NON_CLOTHING_OBJECT_WORDS)


def _rescue_misflagged_wearable(
    analysis: dict[str, Any] | None,
    *,
    language: str | None = None,
) -> bool:
    """Rescue genuine wearable items/accessories (especially gloves/scarves) that
    an LLM mistakenly flagged ``is_clothing: false`` or ``non-clothing`` because
    accessories are colloquially contrasted with core garments.

    Mutates ``analysis`` in place and returns True if rescued.
    """
    if not isinstance(analysis, dict):
        return False

    title = str(analysis.get("title") or "").strip()
    name = str(analysis.get("name") or "").strip()
    sub_category = str(analysis.get("sub_category") or "").strip()
    item_type = str(analysis.get("item_type") or "").strip()
    caption = str(analysis.get("caption") or "").strip()
    tags = analysis.get("tags") if isinstance(analysis.get("tags"), list) else []
    tags_text = " ".join(str(t) for t in tags if t)

    rescue_blob = f"{title} {name} {caption} {tags_text}".lower()
    full_blob = f"{rescue_blob} {sub_category.lower()} {item_type.lower()}"
    if _has_non_clothing_object(full_blob):
        return False

    if not (has_glove_keyword(rescue_blob) or any(kw in rescue_blob for kw in _WEARABLE_NON_GLOVE_RESCUE_KEYWORDS)):
        return False

    is_flagged = (
        analysis.get("is_clothing") is False
        or sub_category.lower().startswith(("non-clothing", "non_clothing"))
        or item_type.lower().startswith(("non-clothing", "non_clothing"))
        or title.lower() in ("unidentifiable", "לא מזוהה", "non-clothing", "non clothing", "non-clothing item")
    )
    if not is_flagged:
        return False

    analysis["is_clothing"] = True
    is_he = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in full_blob)
    is_glove = has_glove_keyword(full_blob)
    is_headscarf = has_headscarf_hijab_keyword(full_blob)
    is_scarf = (not is_headscarf) and any(kw in full_blob for kw in _SCARF_KEYWORDS)

    if is_glove:
        analysis["category"] = "Accessories"
        analysis["sub_category"] = "כפפות" if is_he else "Gloves"
        if not item_type or item_type.lower().startswith(("non-clothing", "non_clothing")) or item_type.lower() in ("headwear", "bags", "belts", "unknown"):
            analysis["item_type"] = "כפפות" if is_he else "Gloves"
    elif is_headscarf:
        analysis["category"] = "Accessories"
        analysis["sub_category"] = "כובעים" if is_he else "Headwear"
        if not item_type or item_type.lower().startswith(("non-clothing", "non_clothing")) or "scarf" in item_type.lower():
            if has_specific_hijab_keyword(full_blob):
                analysis["item_type"] = "חיג'אב" if is_he else "Hijab"
            else:
                analysis["item_type"] = "כיסוי ראש" if is_he else "Headscarf"
    elif is_scarf:
        analysis["category"] = "Accessories"
        analysis["sub_category"] = "צעיפים" if is_he else "Scarves & Wraps"
        if not item_type or item_type.lower().startswith(("non-clothing", "non_clothing")):
            analysis["item_type"] = "צעיף" if is_he else "Scarf"
    else:
        if sub_category.lower().startswith(("non-clothing", "non_clothing")):
            analysis["sub_category"] = ""
        if item_type.lower().startswith(("non-clothing", "non_clothing")):
            analysis["item_type"] = ""
        if not analysis.get("category"):
            analysis["category"] = "Accessories"

    bad_titles = ("unidentifiable", "לא מזוהה", "non-clothing", "non clothing", "non-clothing item")
    if (not title or title.lower() in bad_titles) and name and name.lower() not in bad_titles:
        analysis["title"] = name
    elif not name and title and title.lower() not in bad_titles:
        analysis["name"] = title
    elif not title or title.lower() in bad_titles:
        analysis["title"] = ("כפפות" if is_he else "Gloves") if is_glove else "Accessory"

    if any(p in caption.lower() for p in ("לא לביש", "אינו בגד", "non-wearable", "not wearable", "non-clothing")):
        analysis["caption"] = analysis["title"]

    return True
