"""Unified Outfit Aesthetic, Fit-Layering & Contextual Rule Evaluator.

Deterministically evaluates complete or partial outfits against DressApp's
168 ground-truth fashion axioms across:
1. Layering & fit physics (e.g. tight outer layer over loose/bulky inner layer).
2. Color harmony, 60-30-10 / Rule of Three, warm/cool clashes & suit-to-shoe rules.
3. Pattern-scale clashes on adjacent garments.
4. Silhouette volume balance & user body-shape / height / undertone suitability.
5. Footwear & accessory formality alignment.
6. Weather & thermodynamic comfort (`assess_thermal_comfort`).
7. Location / geopolitical & sacred-venue rules.
8. Event dress-code & modesty constraints.

Used by:
- `POST /api/v1/outfits/evaluate` (2D/3D displays & manual outfit builder)
- `stylist_scheduler_brain.py` & `daily_proposals.py` (Daily Auto-Creator gate & repair)
"""
from __future__ import annotations

import logging
import re
from typing import Any

from app.services.fashion_rules_rag import (
    _extract_user_profile_signals,
    filter_gender_closet_items,
    filter_modesty_closet_items,
    retrieve_fashion_axioms,
)
from app.services.garment_scoring import is_shorts_garment
from app.services.thermal_comfort import (
    assess_thermal_comfort,
    fullbody_requires_base_layer,
    is_heavy_coat_garment,
    is_item_seasonally_allowed,
    is_non_warm_headwear,
    is_open_overshirt_midlayer_candidate,
    is_outer_or_midlayer_garment,
    is_rainy_weather,
    is_sleeveless_garment,
    is_sleeveless_or_short_tee,
    is_true_base_top,
    is_warm_or_long_sleeve_top,
    needs_warm_headwear,
    requires_thermal_layering,
)

logger = logging.getLogger(__name__)

# ─── Fit & Bulk Classification ─────────────────────────────────────────────────

_TIGHT_KEYWORDS = (
    "tight", "skinny", "bodycon", "compression", "fitted", "slim fit", "slim-fit",
    "slim", "tailored", "cropped", "corset", "bustier", "pencil", "sheath",
    "second skin", "second-skin", "form fitting", "form-fitting", "ribbed", "stretch",
    "צמוד", "צמודה", "סקיני", "מחויט", "מחויטת", "קרופ", "גזרה צרה",
    "ضيق", "مفصل", "slim", "ajustado", "cintré", "eng", "attillato",
)
_FITTED_KEYWORDS = (
    "fitted", "slim", "tailored", "structured", "trim", "athletic fit",
    "מחויט", "מחויטת", "גזרה צמודה", "מוצמד",
)
_LOOSE_KEYWORDS = (
    "loose", "relaxed", "baggy", "wide", "wide-leg", "wide leg", "boyfriend",
    "slouchy", "flowy", "draped", "boxy", "flare", "flared", "palazzo", "kaftan",
    "caftan", "tunic", "batwing", "dolman", "balloon", "peplum", "a-line",
    "רפוי", "רפויה", "רחב", "רחבה", "באגי", "נפוח", "נפוחה", "משוחרר",
    "فضفاض", "واسع", "holgado", "ample", "locker", "largo",
)
_OVERSIZED_BULKY_KEYWORDS = (
    "oversized", "over-sized", "over sized", "chunky", "cable knit", "cable-knit",
    "puffer", "quilted", "shearling", "heavy knit", "hoodie", "sweatshirt",
    "fleece", "parka", "blanket", "poncho", "extra loose",
    "אוברסייז", "אובר סייז", "קפוצ'ון", "סווטשירט", "סוודר עבה", "פליז",
    "ضخم", "كبير جدا", "سويت شيرت",
)

_TIGHT_OUTER_GARMENTS = (
    "corset", "bustier", "waistcoat", "vest", "cropped jacket", "slim blazer",
    "fitted blazer", "moto jacket", "biker jacket", "denim jacket", "bolero",
    "shrug", "fitted cardigan", "מחוך", "בוסטייה", "ווסט", "וסט", "בולרו",
    "ז'קט צמוד", "ג'קט צמוד", "בלייזר צמוד",
)

# ─── Color & Pattern Vocabularies ──────────────────────────────────────────────

_NEUTRAL_COLORS = frozenset({
    "black", "white", "ivory", "cream", "ecru", "beige", "tan", "khaki", "camel",
    "sand", "taupe", "oatmeal", "grey", "gray", "charcoal", "silver", "navy",
    "midnight", "dark blue", "indigo", "denim", "brown", "espresso", "chocolate",
    "cognac", "chestnut", "olive", "stone", "bone",
    "שחור", "לבן", "שמנת", "אפור", "בז'", "כחול כהה", "חום", "זית", "ג'ינס",
    "أسود", "أبيض", "رمادي", "بيج", "بني", "كحلي",
})
_WARM_NEUTRALS = frozenset({
    "beige", "cream", "ivory", "ecru", "camel", "tan", "khaki", "sand",
    "oatmeal", "brown", "espresso", "chocolate", "cognac", "chestnut", "olive", "stone",
    "שמנת", "בז'", "חום", "זית", "כאמל",
})
_COOL_NEUTRALS = frozenset({
    "cool grey", "cool gray", "silver", "charcoal", "ice grey", "slate", "optic white",
    "אפור קר", "כסף", "פחם",
})
_SATURATED_COLORS = (
    "red", "crimson", "burgundy", "maroon", "wine", "oxblood", "coral", "orange",
    "rust", "terracotta", "yellow", "mustard", "gold", "green", "emerald", "sage",
    "teal", "turquoise", "cyan", "blue", "cobalt", "royal blue", "sky blue",
    "purple", "violet", "lavender", "plum", "magenta", "pink", "fuchsia", "neon",
    "אדום", "כתום", "צהוב", "ירוק", "תכלת", "כחול", "סגול", "ורוד", "בורדו", "טורקיז",
    "أحمر", "أخضر", "أزرق", "أصفر", "برتقالي", "بنفسجي", "وردي",
)
_SOLID_PATTERNS = frozenset({
    "", "solid", "plain", "none", "monochrome", "solid color",
    "textured", "ribbed", "rib knit", "rib-knit", "knit", "cable", "cable knit", "cable-knit",
    "waffle", "quilted", "corduroy", "heathered", "marled", "melange", "fleece",
    "חלק", "אחיד", "ריב", "סריג", "קורדרוי", "פליז", "מתופר", "سادة",
})
_PATTERN_SCALE_MAP: tuple[tuple[tuple[str, ...], str], ...] = (
    (("pinstripe", "micro", "thin stripe", "pin dot", "herringbone", "houndstooth", "subtle"), "small"),
    (("stripe", "striped", "check", "checked", "gingham", "polka", "dot", "geometric", "argyle", "chevron", "פסים", "משבצות", "נקודות", "גיאומטרי"), "medium"),
    (("plaid", "tartan", "floral", "leopard", "animal", "camo", "camouflage", "graphic", "printed", "tie-dye", "paisley", "abstract", "optical", "פרחוני", "מנומר", "הסוואה", "גרפי", "הדפס"), "bold"),
)
_REFLECTIVE_OR_TRIM_TERMS = (
    "reflective", "hi-vis", "high-vis", "high visibility", "piping", "side stripe", "side-stripe",
    "פסים זוהרים", "פס זוהר", "מחזיר אור", "מחזירי אור", "פס צד", "פסי צד",
)
_LOGO_OR_WORDMARK_TERMS = (
    "logo", "wordmark", "embroidered", "embroidery", "כיתוב", "רקמה", "לוגו",
)
_NEGATED_PATTERN_TERMS = (
    "no stripes", "without stripes", "unstriped", "non-striped", "ללא פסים", "בלי פסים", "ללא הדפס", "בלי הדפס",
)
_KNIT_SURFACE_TERMS = (
    "ribbed", "rib knit", "rib-knit", "cable", "waffle", "quilted", "corduroy", "ריב", "סריג",
)
_GEOMETRIC_PRINT_TERMS = (
    "geometric", "argyle", "chevron", "aztec", "optical", "houndstooth", "herringbone", "גיאומטרי", "אופטי", "מעוינים",
)
_OPEN_FRONT_OUTERWEAR_TERMS = (
    "blazer", "sport coat", "sportcoat", "suit jacket", "cardigan", "vest", "waistcoat",
    "gilet", "bolero", "shrug", "overshirt", "shacket", "open", "kimono",
    "בלייזר", "קרדיגן", "ווסט", "וסט", "עליונית פתוחה", "פתוח",
)

# Fabric weights 1 (lightest/smoothest next to skin) -> 4 (heaviest/stiffest outer)
_ULTRA_LIGHT_FABRIC_KEYWORDS = (
    "silk", "satin", "chiffon", "sheer", "poplin", "linen", "modal", "viscose", "rayon",
    "lightweight tee", "lightweight t-shirt", "lightweight long-sleeve", "lightweight shirt",
    "fine-gauge", "fine gauge",
    "משי", "סאטן", "שיפון", "פופלין", "פשתן",
)
_SMOOTH_BASE_FABRIC_KEYWORDS = (
    "t-shirt", "tshirt", "tee", "oxford", "ocbd", "chambray", "turtleneck", "turtle neck",
    "mock neck", "mock-neck", "roll neck", "merino", "cotton shirt", "dress shirt", "jersey",
    "חולצת טי", "טי-שירט", "אוקספורד", "גולף", "מרינו", "כותנה",
)
_MID_INSULATING_FABRIC_KEYWORDS = (
    "flannel", "corduroy", "denim shirt", "overshirt", "shacket", "shirt jacket",
    "cardigan", "sweater", "knitwear", "knit", "fleece", "hoodie", "sweatshirt",
    "quilted vest", "puffer vest", "chunky", "cable knit", "cable-knit", "heavy knit",
    "פלנל", "קורדרוי", "חולצת ג'ינס", "שאקט", "קרדיגן", "סוודר", "סריג", "פליז", "קפוצ'ון", "סווטשירט",
)
_HEAVY_OUTER_FABRIC_KEYWORDS = (
    "overcoat", "trench", "parka", "leather jacket", "moto jacket", "biker jacket",
    "suede jacket", "leather", "suede", "tweed", "canvas", "duck", "bomber",
    "field jacket", "utility coat", "utility jacket", "chore coat", "blazer", "sport coat",
    "suit jacket", "hardshell", "hard shell", "gore-tex", "heavy wool", "wool coat",
    "peacoat", "shearling", "puffer coat", "puffer jacket", "down jacket", "raincoat", "rain jacket",
    "מעיל צמר", "מעיל עור", "מעיל גשם", "זמש", "טוויד", "קנבס", "פארקה", "בלייזר", "טרנץ'",
)
_CROPPED_OUTER_TERMS = (
    "cropped", "crop jacket", "cropped jacket", "cropped blazer", "cropped bomber",
    "short bomber", "bolero", "shrug", "waist-length", "waist length",
    "קרופ", "ז'קט קצר", "ג'קט קצר", "בלייזר קצר",
)
_LONGLINE_UNTUCKED_INNER_TERMS = (
    "longline", "long-line", "tunic", "elongated", "extra-long", "extra long",
    "oversized long", "untucked long", "hip-length tunic", "kurta",
    "טוניקה", "ארוכה מאוד", "קורטה",
)
_TUCKED_TERMS = ("tucked", "french tuck", "bodysuit", "מוכנס", "בגד גוף", "בגדי גוף")

_ACCENT_HUE_FAMILIES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("red_burgundy", ("red", "crimson", "burgundy", "maroon", "wine", "oxblood", "אדום", "בורדו", "أحمر")),
    ("orange_rust", ("coral", "orange", "rust", "terracotta", "כתום", "برتقالي")),
    ("yellow_gold", ("yellow", "mustard", "gold", "צהוב", "أصفر")),
    ("green_emerald", ("green", "emerald", "sage", "mint", "forest", "lime", "ירוק", "أخضر")),
    ("teal_cyan", ("teal", "turquoise", "cyan", "aqua", "טורקיז")),
    ("blue_cobalt", ("blue", "cobalt", "royal blue", "sky blue", "azure", "תכלת", "כחול", "أزرق")),
    ("purple_violet", ("purple", "violet", "lavender", "plum", "lilac", "סגול", "بنفسجي")),
    ("pink_rose", ("pink", "fuchsia", "magenta", "rose", "ורוד", "وردي")),
)


def classify_fabric_weight(item: dict[str, Any]) -> int | None:
    """Classify garment fabric stiffness/weight from 1 (ultra-light smooth) to 4 (heavy/structured outer), or None if unknown."""
    if not isinstance(item, dict):
        return None
    text = _item_text(item)
    if not text:
        return None
    role = _norm_role(item)
    # Unstructured/structured outer shells & heavy stiff fabrics sit on the outside (4)
    if _has_any(text, _HEAVY_OUTER_FABRIC_KEYWORDS):
        return 4
    if role == "outerwear" and any(w in text for w in ("jacket", "coat", "blazer", "parka", "trench", "overcoat")) and not any(
        w in text for w in ("poplin", "shirt jacket", "overshirt", "shacket", "linen", "silk")
    ):
        return 4
    # Fine-gauge knits worn as mid-layer sit smoothly over silk/poplin/OCBD and beneath blazers
    if ("fine-gauge" in text or "fine gauge" in text) and role == "outerwear":
        return 2
    if _has_any(text, _ULTRA_LIGHT_FABRIC_KEYWORDS):
        return 1
    if _has_any(text, _MID_INSULATING_FABRIC_KEYWORDS):
        return 3
    if _has_any(text, _SMOOTH_BASE_FABRIC_KEYWORDS):
        return 2
    return None


def _accent_hue_family(color_str: str) -> str:
    col = str(color_str or "").strip().lower()
    for fam, kws in _ACCENT_HUE_FAMILIES:
        if any(k in col for k in kws):
            return fam
    return col


def _is_neutral_color_val(color_str: str) -> bool:
    col = str(color_str or "").strip().lower()
    if not col:
        return False
    return col in _NEUTRAL_COLORS or any(n in col for n in _NEUTRAL_COLORS)

_ANALOGOUS_HUE_FAMILIES: frozenset[frozenset[str]] = frozenset({
    frozenset({"blue_cobalt", "teal_cyan"}),
    frozenset({"blue_cobalt", "purple_violet"}),
    frozenset({"green_emerald", "teal_cyan"}),
    frozenset({"red_burgundy", "pink_rose"}),
    frozenset({"red_burgundy", "orange_rust"}),
    frozenset({"orange_rust", "yellow_gold"}),
    frozenset({"purple_violet", "pink_rose"}),
})

_FORMAL_EVENING_PATENT_TERMS = (
    "patent", "patent leather", "stiletto", "stilettos", "evening", "gala",
    "black tie", "black-tie", "white tie", "white-tie", "tuxedo", "tailcoat",
    "ballgown", "ball gown", "evening gown", "evening dress", "balmoral",
    "wholecut", "opera pump", "opera gloves", "sequin", "sequins", "sequined",
    "beaded", "rhinestone", "crystal", "minaudiere", "evening clutch",
    "satin clutch", "beaded clutch", "velvet clutch", "fascinator",
    "cummerbund", "bow tie", "bowtie",
    "לכה", "ערב", "שמלת ערב", "חליפת ערב", "סטילטו", "טוקסידו",
    "פאייטים", "נצנצים", "קלאץ'", "פפיון",
    "سهرة", "لامع", "توكسيدو", "كعب عالي", "كلاتش",
)

_ATHLETIC_LOUNGE_TERMS = (
    "hoodie", "sweatshirt", "sweatpant", "sweatpants", "joggers", "tracksuit",
    "track pant", "track pants", "gym", "workout", "activewear", "sporty",
    "running shoe", "running shoes", "flip-flop", "flip-flops", "slides",
    "gym bag", "duffel", "duffel bag", "fanny pack", "waist pack",
    "baseball cap", "snapback", "sports visor", "sweatband", "mesh cap",
    "sports bra", "yoga pant", "yoga pants", "bike short", "bike shorts",
    "קפוצ'ון", "סווטשירט", "טרנינג", "ספורט", "אימון", "כפכפים",
    "כובע מצחייה", "תיק ספורט", "תיק ג'ים", "פאוץ'",
    "هودي", "سويت شيرت", "رياضي",
)

_ACCESSORY_ROLES = frozenset({
    "bag", "headwear", "hat", "belt", "scarf", "necktie", "tie",
    "watch", "glasses", "gloves", "earrings", "accessory",
})

_ROLE_DISPLAY_LABELS: dict[str, str] = {
    "shoes": "Footwear",
    "bag": "Bag",
    "headwear": "Headwear",
    "hat": "Headwear",
    "belt": "Belt",
    "scarf": "Scarf",
    "necktie": "Necktie",
    "tie": "Necktie",
    "watch": "Watch",
    "glasses": "Eyewear",
    "gloves": "Gloves",
    "earrings": "Jewelry",
    "accessory": "Accessory",
    "outerwear": "Outerwear",
    "top": "Top",
    "bottom": "Bottom",
    "dress": "Dress",
}

_ACCENT_OUTLIER_PRIORITY: dict[str, int] = {
    "shoes": 0,
    "bag": 1,
    "headwear": 2,
    "hat": 2,
    "belt": 3,
    "scarf": 4,
    "necktie": 4,
    "tie": 4,
    "watch": 5,
    "glasses": 5,
    "gloves": 5,
    "earrings": 5,
    "accessory": 6,
    "outerwear": 7,
    "top": 8,
    "bottom": 9,
    "dress": 10,
}


def classify_garment_formality_tier(item: dict[str, Any]) -> int:
    """Classify any garment or accessory formality tier from 1 (athletic/lounge) to 5 (formal/evening/patent)."""
    if not isinstance(item, dict):
        return 2
    dc = str(item.get("dress_code") or item.get("formality") or "").strip().lower().replace("-", "_").replace(" ", "_")
    text = _item_text(item)
    role = _norm_role(item)

    if dc in ("athletic", "sport", "sporty", "activewear", "loungewear", "lounge", "gym", "workout"):
        return 1
    if dc in ("formal", "black_tie", "white_tie", "evening", "gala"):
        return 5
    if _has_any(text, _ATHLETIC_LOUNGE_TERMS):
        return 1
    if _has_any(text, _FORMAL_EVENING_PATENT_TERMS):
        if role in ("shoes", "bag", "headwear", "hat", "belt", "scarf", "necktie", "tie", "gloves", "accessory"):
            return 5
        if any(w in text for w in (
            "tuxedo", "tailcoat", "gown", "evening dress", "black tie", "white tie",
            "sequin", "sequins", "sequined", "ballgown", "ball gown", "patent", "velvet blazer",
            "טוקסידו", "שמלת ערב", "פאייטים", "לכה",
        )):
            return 5
    if dc in ("business", "business_formal", "office", "professional"):
        return 4
    if dc in ("smart_casual", "business_casual", "semi_formal", "classic", "date_night", "cocktail", "brunch"):
        return 3
    if any(w in text for w in (
        "suit", "blazer", "dress shirt", "trouser", "slacks", "pump", "pumps", "heels",
        "briefcase", "oxford", "oxfords", "derby", "derbies", "silk tie", "necktie", "dress belt",
        "wool overcoat", "overcoat", "trench", "structured tote", "satchel",
        "formal vest", "suit vest", "dress vest", "waistcoat",
        "חליפה", "בלייזר", "עקב", "עקבים", "תיק עבודה", "עניבה", "מעיל צמר", "טרנץ'",
        "וסט מחויט", "אפודת חליפה",
    )) and not any(w in text for w in ("hoodie", "sweatpant", "joggers", "sneaker", "קפוצ'ון", "סניקרס")):
        return 4
    if any(w in text for w in (
        "chino", "chinos", "loafer", "loafers", "chelsea boot", "cardigan", "sweater",
        "polo", "blouse", "midi skirt", "suede jacket", "leather crossbody", "silk scarf",
        "צ'ינו", "מוקסינים", "קרדיגן", "סוודר", "חולצה מכופתרת", "זמש",
    )):
        return 3
    return 2


_HIGH_FORMALITY_SLOTS = ("oxford", "balmoral", "wholecut", "pump", "heels", "stiletto", "tuxedo", "tailcoat", "gown", "suit", "blazer", "pantsuit", "skirt suit", "חליפה", "עקבים", "שמלת ערב")
_CASUAL_ATHLETIC_ITEMS = ("sneaker", "sneakers", "trainer", "gym", "sweatpant", "sweatpants", "joggers", "tracksuit", "hoodie", "flip-flop", "flip-flops", "flip flop", "flip flops", "slides", "graphic tee", "backpack", "סניקרס", "קפוצ'ון", "טרנינג", "כפכפים", "תרמיל")
_CAMO_KEYWORDS = ("camo", "camouflage", "הסוואה", "צבאי", "مموّه", "تمويه")
_SHORTS_KEYWORDS = (
    "short", "shorts", "bermuda", "capri", "capris", "3/4", "pedal pusher",
    "pantacourt", "caprihose", "pinocchietti", "pinocchietto", "capribroek", "driekwartsbroek",
    "капри", "бриджи", "七分裤", "カプリ", "कैपरी",
    "שורט", "שורטס", "קצרים", "ברמודה", "קפרי", "שלושת רבעי", "شورت", "كابري",
)
_JEANS_CHINOS_KEYWORDS = ("jean", "jeans", "denim", "chino", "chinos", "ג'ינס", "צ'ינו", "جينز")


def _norm_role(item: dict[str, Any]) -> str:
    """Normalize raw category/role strings to canonical DressApp outfit roles."""
    explicit_role = str(item.get("role") or "").strip().lower().replace(" ", "_").replace("-", "_")
    if not explicit_role and is_outer_or_midlayer_garment(item):
        return "outerwear"
    raw = explicit_role or str(item.get("category") or "").strip().lower().replace(" ", "_").replace("-", "_")
    title = str(item.get("title") or item.get("name") or item.get("sub_category") or "").lower()

    if raw in ("outerwear", "outer_layer", "outer_layer_/_shell", "outer_layer_shell", "outer_shell", "shell", "shell_layer", "mid_layer", "midlayer", "jacket", "jackets", "coat", "coats", "blazer", "blazers", "trench", "parka", "overcoat"):
        return "outerwear"
    if raw in ("dress", "dresses", "gown", "jumpsuit", "romper", "one_piece", "full_body"):
        return "dress"
    if raw in ("top", "tops", "base_layer", "baselayer", "first_layer", "shirt", "shirts", "t_shirt", "tshirt", "blouse", "sweater", "hoodie", "polo", "knitwear", "tank", "camisole"):
        return "top"
    if raw in ("bottom", "bottoms", "pants", "trousers", "jeans", "shorts", "skirt", "skirts", "chinos", "leggings", "joggers"):
        return "bottom"
    if raw in ("shoes", "footwear", "shoe", "boots", "sneakers", "sandals", "loafers", "heels"):
        return "shoes"
    if raw in ("belt", "watch", "bag", "headwear", "hat", "glasses", "scarf", "necktie", "tie", "gloves", "earrings"):
        return raw
    if raw in ("accessory", "accessories"):
        if any(w in title for w in ("belt", "חגורה")):
            return "belt"
        if any(w in title for w in ("bag", "purse", "tote", "clutch", "backpack", "satchel", "crossbody", "briefcase", "duffel", "pouch", "minaudiere", "תיק", "תרמיל", "ילקוט", "קלאץ'", "פאוץ'")):
            return "bag"
        if any(w in title for w in ("hat", "cap", "fedora", "beanie", "beret", "trapper", "visor", "bucket", "panama", "balaclava", "כובע", "ברט", "מגבעת")):
            return "headwear"
        if any(w in title for w in ("scarf", "shawl", "wrap", "צעיף", "מטפחת")):
            return "scarf"
        if any(w in title for w in ("tie", "bowtie", "bow tie", "necktie", "עניבה", "פפיון")):
            return "necktie"
        return "accessory"

    # Infer from title when role/category missing
    if any(w in title for w in ("coat", "jacket", "blazer", "cardigan", "vest", "waistcoat", "corset", "מעיל", "בלייזר", "ז'קט", "ג'קט")):
        return "outerwear"
    if any(w in title for w in ("dress", "gown", "jumpsuit", "שמלה", "אוברול")) and "dress shirt" not in title:
        return "dress"
    if any(w in title for w in ("pants", "jeans", "trousers", "shorts", "skirt", "chinos", "leggings", "מכנסיים", "חצאית", "ג'ינס", "שורטס")):
        return "bottom"
    if any(w in title for w in ("shoe", "sneaker", "boot", "loafer", "heel", "sandal", "oxford", "derby", "נעל", "מגף", "סניקרס")):
        return "shoes"
    if any(w in title for w in ("shirt", "tee", "t-shirt", "blouse", "sweater", "hoodie", "top", "polo", "חולצה", "סוודר", "קפוצ'ון", "גופייה")):
        return "top"
    return "accessory"


def _item_text(item: dict[str, Any]) -> str:
    parts = [
        item.get("title"),
        item.get("name"),
        item.get("description"),
        item.get("category"),
        item.get("sub_category"),
        item.get("item_type"),
        item.get("fit"),
        item.get("cut"),
        item.get("silhouette"),
        item.get("material"),
        item.get("pattern"),
        item.get("dress_code"),
        item.get("sleeve_length"),
        item.get("toe_style"),
        item.get("color"),
    ]
    colors = item.get("colors")
    if isinstance(colors, list):
        for c in colors:
            parts.append(c.get("name") if isinstance(c, dict) else c)
    for k in ("tags", "custom_tags"):
        vals = item.get(k)
        if isinstance(vals, list):
            parts.extend(str(v) for v in vals if v)
    fabrics = item.get("fabric_materials")
    if isinstance(fabrics, list):
        for fm in fabrics:
            parts.append(fm.get("name") if isinstance(fm, dict) else fm)
    return " ".join(str(p).lower().strip() for p in parts if p)


_SWEATER_GARMENT_TERMS = (
    "sweater", "pullover", "jumper", "cardigan", "knitwear", "knit sweater",
    "fair isle", "cable knit", "cable-knit", "aran", "fisherman knit",
    "סוודר", "סריג", "קרדיגן", "كنزة", "سترة صوف", "pull", "maglione", "trui", "свитер", "毛衣", "セーター",
)

_WOOL_MATERIAL_TERMS = (
    "wool", "lambswool", "merino", "cashmere", "mohair", "alpaca", "angora",
    "shetland", "tweed", "fair isle", "aran", "worsted",
    "צמר", "קשמיר", "מרינו", "صوف", "كشمير", "wolle", "lana", "laine", "шерсть", "羊毛", "ウール",
)


def is_wool_sweater_garment(item: dict[str, Any]) -> bool:
    """Return True when the garment is a wool/knit sweater that may irritate bare skin without a base layer."""
    if not isinstance(item, dict):
        return False
    text = _item_text(item)
    if not text:
        return False
    return _has_any(text, _SWEATER_GARMENT_TERMS) and _has_any(text, _WOOL_MATERIAL_TERMS)


def _has_any(text: str, terms: tuple[str, ...] | frozenset[str]) -> bool:
    for term in terms:
        if term.isascii():
            if re.search(rf"(?<![a-z0-9]){re.escape(term)}(?![a-z0-9])", text):
                return True
        elif term in text:
            return True
    return False


def classify_garment_fit(item: dict[str, Any]) -> dict[str, Any]:
    """Classify a garment's fit tightness/bulk into rank 0..4 (tight -> oversized/chunky)."""
    if not isinstance(item, dict):
        return {"fit_level": "regular", "fit_rank": 2, "is_bulky": False}

    explicit_fit = str(item.get("fit") or item.get("cut") or item.get("silhouette") or "").lower().strip()
    text = _item_text(item)
    role = _norm_role(item)

    if explicit_fit in ("tight", "skinny", "bodycon", "compression", "corset"):
        return {"fit_level": "tight", "fit_rank": 0, "is_bulky": False}
    if explicit_fit in ("fitted", "slim", "slim-fit", "slim fit", "tailored"):
        return {"fit_level": "fitted", "fit_rank": 1, "is_bulky": False}
    if explicit_fit in ("oversized", "chunky", "baggy", "boxy"):
        return {"fit_level": "oversized", "fit_rank": 4, "is_bulky": True}
    if explicit_fit in ("loose", "relaxed", "wide", "wide-leg", "flowy"):
        return {"fit_level": "loose", "fit_rank": 3, "is_bulky": True}

    is_oversized = _has_any(text, _OVERSIZED_BULKY_KEYWORDS)
    is_loose = _has_any(text, _LOOSE_KEYWORDS)
    is_tight_explicit = _has_any(text, ("tight", "bodycon", "skinny", "corset", "bustier", "compression", "second skin", "second-skin", "צמוד", "צמודה", "סקיני", "מחוך"))
    is_fitted = _has_any(text, _FITTED_KEYWORDS) or _has_any(text, _TIGHT_KEYWORDS)

    # Disambiguate "fitted hoodie" vs generic "oversized hoodie": explicit oversized/loose wins over regular,
    # while explicit tight/fitted on non-bulky items sets rank 0/1.
    if is_oversized and not is_tight_explicit:
        return {"fit_level": "chunky" if any(w in text for w in ("chunky", "cable", "hoodie", "puffer", "shearling", "קפוצ'ון")) else "oversized", "fit_rank": 4, "is_bulky": True}
    if is_loose and not is_tight_explicit:
        return {"fit_level": "loose", "fit_rank": 3, "is_bulky": True}
    if is_tight_explicit:
        return {"fit_level": "tight", "fit_rank": 0, "is_bulky": False}
    if is_fitted or (role == "outerwear" and _has_any(text, _TIGHT_OUTER_GARMENTS)):
        return {"fit_level": "fitted", "fit_rank": 1, "is_bulky": False}

    # Inherent silhouettes when no fit keyword is given
    if role == "outerwear" and any(w in text for w in ("blazer", "suit jacket", "biker", "moto", "cropped", "בלייזר")):
        return {"fit_level": "fitted", "fit_rank": 1, "is_bulky": False}
    if role == "top" and any(w in text for w in ("camisole", "tank", "turtleneck", "bodysuit", "גופייה", "גולף")):
        return {"fit_level": "fitted", "fit_rank": 1, "is_bulky": False}

    return {"fit_level": "regular", "fit_rank": 2, "is_bulky": False}


def _extract_primary_color(item: dict[str, Any]) -> str:
    c = str(item.get("color") or "").strip().lower()
    if not c and isinstance(item.get("colors"), list) and item["colors"]:
        c0 = item["colors"][0]
        c = str(c0.get("name") if isinstance(c0, dict) else c0).strip().lower()
    if c:
        return c
    text = _item_text(item)
    for token in tuple(_NEUTRAL_COLORS) + _SATURATED_COLORS:
        if _has_any(text, (token,)):
            return token
    return ""


def _is_closed_upper_outerwear(item: dict[str, Any]) -> bool:
    if not isinstance(item, dict):
        return False
    text = _item_text(item)
    if _has_any(text, _OPEN_FRONT_OUTERWEAR_TERMS):
        return False
    return any(
        w in text
        for w in (
            "hoodie", "sweatshirt", "sweater", "pullover", "jumper", "raincoat", "rain jacket",
            "parka", "anorak", "windbreaker", "windcoat", "puffer", "coat", "jacket",
            "קפוצ'ון", "סווטשירט", "סוודר", "מעיל גשם", "מעיל רוח", "פארקה", "מעיל",
        )
    )


def _extract_pattern_info(item: dict[str, Any]) -> tuple[str, str | None]:
    role = _norm_role(item)
    if role not in ("top", "outerwear", "bottom", "dress", "scarf", "necktie", "tie", "bag", "headwear", "hat", "shoes"):
        return "solid", None

    pat = str(item.get("pattern") or "").strip().lower()
    full_text = _item_text(item)
    title_text = " ".join(
        str(item.get(k) or "").lower().strip()
        for k in ("title", "name", "sub_category", "item_type")
        if item.get(k)
    )

    if pat and pat in _SOLID_PATTERNS:
        return "solid", None

    if any(w in full_text for w in _REFLECTIVE_OR_TRIM_TERMS) and (not pat or "strip" in pat or "פסים" in pat):
        return "solid", None

    if pat == "geometric" and any(w in title_text for w in _KNIT_SURFACE_TERMS) and not any(w in title_text for w in _GEOMETRIC_PRINT_TERMS):
        return "solid", None

    # Woven/knit/mesh footwear is routinely labeled "printed" by vision due to fabric texture;
    # treat textured sneakers/shoes as solid unless they explicitly name a true print motif.
    if pat in ("printed", "print", "geometric") and _norm_role(item) == "shoes":
        shoe_tex_terms = ("knit", "mesh", "woven", "ribbed", "suede", "leather", "סרוג", "סרוגים", "רשת", "קלוע")
        if any(w in full_text for w in shoe_tex_terms) and not any(
            _has_any(title_text, (kw,))
            for kws, _sc in _PATTERN_SCALE_MAP
            for kw in kws
            if kw not in ("printed", "print", "geometric", "הדפס")
        ):
            return "solid", None

    probe = pat
    if not probe:
        if any(w in title_text or w in full_text for w in _NEGATED_PATTERN_TERMS):
            return "solid", None
        if any(w in title_text for w in _LOGO_OR_WORDMARK_TERMS):
            has_true_all_over = any(
                _has_any(title_text, (kw,))
                for kws, _sc in _PATTERN_SCALE_MAP
                for kw in kws
                if kw not in ("graphic", "printed", "גרפי", "הדפס")
            )
            if not has_true_all_over:
                return "solid", None
        for kws, _scale in _PATTERN_SCALE_MAP:
            for kw in kws:
                if _has_any(title_text, (kw,)):
                    probe = kw
                    break
            if probe:
                break
    if not probe or probe in _SOLID_PATTERNS:
        return "solid", None
    if probe in ("printed", "print", "הדפס") and any(w in title_text for w in _LOGO_OR_WORDMARK_TERMS):
        return "solid", None
    for kws, scale in _PATTERN_SCALE_MAP:
        if any(kw in probe for kw in kws):
            return probe, scale
    return "solid", None


def _resolve_location_text(user_profile: dict[str, Any], location: str | None) -> str:
    parts: list[str] = []
    if location:
        parts.append(str(location))
    addr = user_profile.get("address")
    if isinstance(addr, dict):
        for k in ("city", "region", "country"):
            if addr.get(k):
                parts.append(str(addr[k]))
    home = user_profile.get("home_location") or user_profile.get("location")
    if isinstance(home, dict):
        for k in ("city", "region", "country", "name"):
            if home.get(k):
                parts.append(str(home[k]))
    cc = user_profile.get("cultural_context")
    if isinstance(cc, dict) and cc.get("region"):
        parts.append(str(cc["region"]))
    return " ".join(parts).strip()


def _build_issue(
    *,
    code: str,
    severity: str,
    rule_id: str,
    title: str,
    message: str,
    action: str,
    affected_roles: list[str],
    affected_item_ids: list[str],
    visual_effect: dict[str, Any] | None = None,
    replacement_role: str | None = None,
    max_target_fit_rank: int | None = None,
) -> dict[str, Any]:
    issue: dict[str, Any] = {
        "code": code,
        "severity": severity,
        "rule_id": rule_id,
        "title": title,
        "message": message,
        "action": action,
        "affected_roles": affected_roles,
        "affected_item_ids": [str(i) for i in affected_item_ids if i],
    }
    if visual_effect:
        issue["visual_effect"] = visual_effect
    if replacement_role:
        issue["suggested_replacement_criteria"] = {
            "role": replacement_role,
            **({"max_fit_rank": max_target_fit_rank} if max_target_fit_rank is not None else {}),
        }
    return issue


def suggest_closet_replacements(
    issue: dict[str, Any],
    outfit_items: list[dict[str, Any]],
    closet_items: list[dict[str, Any]] | None,
    *,
    user_profile: dict[str, Any] | None = None,
    weather: dict[str, Any] | None = None,
    location: str | None = None,
    occasion: str = "daily",
    calendar_events: list[dict[str, Any]] | None = None,
    current_issues: list[dict[str, Any]] | None = None,
    limit: int = 3,
) -> list[dict[str, Any]]:
    """Find top 1-3 closet candidates for the offending slot that resolve or reduce the aesthetic issue."""
    if not closet_items:
        return []

    criteria = issue.get("suggested_replacement_criteria") or {}
    target_role = criteria.get("role") or (issue.get("affected_roles") or [None])[0]
    if not target_role:
        return []
    max_fit_rank = criteria.get("max_fit_rank")
    issue_code = str(issue.get("code") or "")
    affected_ids = {str(aid) for aid in (issue.get("affected_item_ids") or []) if aid}

    # Count baseline occurrences of this issue code so multi-item same-code outfits (e.g. capris + cap)
    # still surface replacements when swapping one item resolves its own warning.
    if current_issues is not None:
        baseline_same_code_count = sum(1 for ci in current_issues if str(ci.get("code") or "") == issue_code)
    else:
        baseline_same_code_count = 1
    baseline_same_code_count = max(1, baseline_same_code_count)

    # Track baseline critical/high issue IDs per item so we avoid candidates that introduce new severe problems
    current_ids = {str(it.get("id") or it.get("closet_item_id") or "") for it in outfit_items}
    eligible_closet = filter_modesty_closet_items(
        filter_gender_closet_items(closet_items, (user_profile or {}).get("sex") or (user_profile or {}).get("gender")),
        (user_profile or {}).get("modesty_level"),
    )

    _, rep_thermal = requires_thermal_layering(weather, occasion=occasion)
    rep_is_rain = is_rainy_weather(weather)
    rep_season = rep_thermal.target_season if rep_thermal else None

    is_base_layer_addition = issue_code in ("missing_base_layer", "wool_without_base_layer") and target_role == "top"
    has_existing_outerwear = any(_norm_role(it) == "outerwear" for it in outfit_items)
    is_missing_outerwear_add = (
        issue_code == "weather_thermal_mismatch"
        and target_role == "outerwear"
        and not has_existing_outerwear
    )

    # Identify which existing item (if any) would be replaced
    replaces_item: dict[str, Any] | None = None
    if not is_base_layer_addition and not is_missing_outerwear_add:
        if affected_ids:
            replaces_item = next(
                (
                    it for it in outfit_items
                    if str(it.get("id") or it.get("closet_item_id") or "") in affected_ids
                    and (
                        _norm_role(it) == target_role
                        or (target_role in _ACCESSORY_ROLES and _norm_role(it) in _ACCESSORY_ROLES)
                    )
                ),
                None,
            )
            if replaces_item is None:
                replaces_item = next(
                    (it for it in outfit_items if str(it.get("id") or it.get("closet_item_id") or "") in affected_ids),
                    None,
                )
        if replaces_item is None:
            replaces_item = next((it for it in outfit_items if _norm_role(it) == target_role), None)

    action_type = "add" if (is_base_layer_addition or is_missing_outerwear_add or replaces_item is None) else "swap"
    replaces_id = str(replaces_item.get("id") or replaces_item.get("closet_item_id") or "") if (replaces_item and action_type == "swap") else None
    replaces_name = (replaces_item.get("title") or replaces_item.get("name") or "") if (replaces_item and action_type == "swap") else None

    candidates: list[tuple[int, int, dict[str, Any]]] = []
    for cand in eligible_closet:
        cid = str(cand.get("id") or cand.get("closet_item_id") or "")
        if not cid or cid in current_ids:
            continue
        raw_norm = _norm_role(cand)
        cand_role = "outerwear" if is_outer_or_midlayer_garment(cand) else ("top" if is_true_base_top(cand) else raw_norm)
        if target_role in _ACCESSORY_ROLES:
            if target_role == "accessory":
                if raw_norm not in _ACCESSORY_ROLES:
                    continue
            elif raw_norm != target_role:
                continue
        else:
            if cand_role != target_role and not (target_role == "top" and is_true_base_top(cand)):
                continue
            if target_role == "top" and not is_true_base_top(cand):
                continue
            if target_role == "outerwear" and not is_outer_or_midlayer_garment(cand) and not is_open_overshirt_midlayer_candidate(cand):
                continue
        if rep_thermal is not None and not is_item_seasonally_allowed(
            cand,
            rep_season,
            rep_thermal,
            is_rain=rep_is_rain,
            is_shorts=is_shorts_garment(cand, role=cand_role),
        ):
            continue
        if max_fit_rank is not None and classify_garment_fit(cand)["fit_rank"] > int(max_fit_rank):
            continue

        if is_base_layer_addition:
            # Keep mid-layer hoodies/sweaters intact as outerwear instead of deleting them!
            trial = [
                ({**it, "role": "outerwear"} if (_norm_role(it) == "top" and not is_true_base_top(it)) else it)
                for it in outfit_items
                if not (_norm_role(it) == "top" and is_true_base_top(it))
            ] + [{**cand, "role": "top"}]
        elif is_missing_outerwear_add:
            trial = list(outfit_items) + [{**cand, "role": "outerwear"}]
        elif replaces_item is not None:
            trial = [
                ({**cand, "role": target_role} if it is replaces_item else it)
                for it in outfit_items
            ]
        else:
            trial = [it for it in outfit_items if _norm_role(it) != target_role] + [{**cand, "role": target_role}]

        trial_eval = evaluate_outfit_aesthetics(
            trial,
            user_profile=user_profile,
            weather=weather,
            location=location,
            occasion=occasion,
            calendar_events=calendar_events,
            closet_items=None,
        )
        trial_same_code = [i for i in trial_eval["issues"] if str(i.get("code") or "") == issue_code]
        # Reject if the replacement itself triggers the same issue code
        if any(cid in {str(aid) for aid in (i.get("affected_item_ids") or [])} for i in trial_same_code):
            continue
        # Reject if the same issue code did not actually decrease
        if len(trial_same_code) >= baseline_same_code_count:
            continue
        # Reject if candidate triggers a brand-new critical/high issue involving itself (e.g. modesty or location ban)
        if any(
            i.get("severity") in ("critical", "high")
            and str(i.get("code") or "") != issue_code
            and cid in {str(aid) for aid in (i.get("affected_item_ids") or [])}
            and str(i.get("code") or "") in ("location_safety_violation", "modesty_violation", "weather_thermal_mismatch")
            for i in trial_eval["issues"]
        ):
            continue
        # For same-role checks without explicit item IDs, verify target role is no longer affected by this code
        if any(
            target_role in (i.get("affected_roles") or [])
            and not (i.get("affected_item_ids") or [])
            for i in trial_same_code
        ):
            continue

        new_severe_on_cand = sum(
            1 for i in trial_eval["issues"]
            if i.get("severity") in ("critical", "high")
            and cid in {str(aid) for aid in (i.get("affected_item_ids") or [])}
        )
        candidates.append((1 if new_severe_on_cand == 0 else 0, trial_eval["harmony_score"], cand))

    candidates.sort(key=lambda trio: (trio[0], trio[1]), reverse=True)
    return [
        {
            "id": str(c.get("id") or c.get("closet_item_id")),
            "closet_item_id": str(c.get("id") or c.get("closet_item_id")),
            "role": target_role,
            "name": c.get("title") or c.get("name") or target_role.title(),
            "fit": classify_garment_fit(c)["fit_level"],
            "image_url": c.get("reconstructed_image_url") or c.get("clean_image_url") or c.get("image_url") or c.get("thumbnail_url"),
            "projected_harmony_score": score,
            "action_type": action_type,
            **({"replaces_item_id": replaces_id} if replaces_id else {}),
            **({"replaces_item_name": replaces_name} if replaces_name else {}),
        }
        for _clean, score, c in candidates[:limit]
    ]


_ISSUE_DIMENSION_MAP: dict[str, str] = {
    "color_clash": "color",
    "color_undertone_clash": "color",
    "suit_shoe_color_clash": "color",
    "near_miss_separates": "color",
    "pattern_clash": "pattern",
    "tight_over_loose_layering": "fit",
    "fabric_weight_clash": "fit",
    "hemline_discipline_clash": "fit",
    "double_volume_clash": "fit",
    "body_cut_mismatch": "fit",
    "missing_base_layer": "fit",
    "wool_without_base_layer": "fit",
    "weather_thermal_mismatch": "weather",
    "event_dresscode_mismatch": "event",
    "footwear_formality_clash": "event",
    "accessory_formality_clash": "event",
    "modesty_violation": "event",
    "location_safety_violation": "location",
}
_SEVERITY_PENALTY: dict[str, int] = {"critical": 45, "high": 30, "medium": 18, "low": 10}
_COLOR_CLASH_CODES = frozenset({"color_clash", "color_undertone_clash", "suit_shoe_color_clash"})


def _compute_evaluation_metrics(
    issues: list[dict[str, Any]],
    harmony_score: int,
    *,
    has_weather: bool,
    has_event: bool,
    has_location: bool,
) -> dict[str, int]:
    """Derive 6-dimension grading breakdown directly from authoritative evaluation issues."""
    scores: dict[str, int] = {
        "color": 100,
        "pattern": 100,
        "fit": 100,
        "weather": 100 if has_weather else 90,
        "event": 100 if has_event else 85,
        "location": 100 if has_location else 88,
    }
    for iss in issues:
        dim = _ISSUE_DIMENSION_MAP.get(str(iss.get("code") or ""))
        if dim:
            penalty = _SEVERITY_PENALTY.get(str(iss.get("severity") or "medium"), 18)
            scores[dim] = max(15, scores[dim] - penalty)
    scores["overall"] = max(0, min(100, int(harmony_score)))
    return scores


def _compute_color_harmony_summary(
    items: list[dict[str, Any]],
    issues: list[dict[str, Any]],
) -> dict[str, Any]:
    """Summarize palette harmony using the same neutral/chromatic vocabulary as color rules."""
    unique_colors: list[str] = []
    seen: set[str] = set()
    for it in items:
        col = _extract_primary_color(it)
        if col and col not in seen:
            seen.add(col)
            unique_colors.append(col)

    chromatic_colors = [c for c in unique_colors if not _is_neutral_color_val(c)]
    issue_codes = {str(iss.get("code") or "") for iss in issues}

    if issue_codes & _COLOR_CLASH_CODES:
        verdict = "clashing"
        reason = "Competing undertones or colors create visual tension in this pairing."
    elif "near_miss_separates" in issue_codes or len(chromatic_colors) >= 2:
        verdict = "neutral"
        reason = "Balanced contrast across distinct tones."
    else:
        verdict = "harmonious"
        reason = (
            "Cohesive neutral anchors pair cleanly together."
            if not chromatic_colors
            else "Single accent anchored by neutral tones."
        )

    return {
        "verdict": verdict,
        "reason": reason,
        "palette": [{"name": c} for c in unique_colors],
    }


def evaluate_outfit_aesthetics(
    items: list[dict[str, Any]] | None,
    *,
    user_profile: dict[str, Any] | None = None,
    weather: dict[str, Any] | None = None,
    location: str | None = None,
    occasion: str = "daily",
    calendar_events: list[dict[str, Any]] | None = None,
    closet_items: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Deterministically audit an outfit across layering, color, pattern, body cut, footwear, weather, location, and event."""
    items = [it for it in (items or []) if isinstance(it, dict)]
    user_profile = user_profile or {}
    if not items:
        empty_metrics = _compute_evaluation_metrics(
            [], 50, has_weather=False, has_event=False, has_location=False
        )
        return {
            "harmony_score": 50,
            "is_aesthetic_pass": False,
            "issues": [],
            "visual_conflicts": [],
            "active_rule_ids": [],
            "suggested_replacements": {},
            "wardrobe_gap_note": None,
            "metrics": empty_metrics,
            "color_harmony": {"verdict": "harmonious", "reason": "", "palette": []},
        }

    event_str = " ".join(
        str(e.get("summary") or e.get("title") or "")
        for e in (calendar_events or [])
        if isinstance(e, dict)
    ).strip()
    location_str = _resolve_location_text(user_profile, location)
    full_context = f"{occasion or ''} {event_str} {location_str}".strip()
    signals = _extract_user_profile_signals(user_profile, full_context.lower())
    is_female = signals["is_female"]
    is_male = signals["is_male"]

    active_axioms = retrieve_fashion_axioms(
        user_profile=user_profile,
        weather=weather,
        occasion=occasion,
        user_text=f"{event_str} {location_str}".strip(),
        closet_summary=items,
        top_k=6,
    )
    active_rule_ids = [r.id for r in active_axioms]

    by_role: dict[str, list[dict[str, Any]]] = {}
    for it in items:
        by_role.setdefault(_norm_role(it), []).append(it)

    issues: list[dict[str, Any]] = []
    visual_conflicts: list[dict[str, Any]] = []
    score = 88

    # Structural completeness baseline
    roles_present = set(by_role.keys())
    has_core_body = ("top" in roles_present and "bottom" in roles_present) or ("dress" in roles_present)
    if has_core_body:
        score += 5
    else:
        score -= 10
    if "shoes" in roles_present:
        score += 4
    else:
        score -= 6

    # ------------------------------------------------------------------
    # 1. Layering & Fit Physics (Tight Outer over Loose Inner)
    # ------------------------------------------------------------------
    outer_candidates = list(by_role.get("outerwear", []))
    # Also check tight vest/corset mistakenly placed in "top" alongside another inner top
    tops = by_role.get("top", [])
    dresses = by_role.get("dress", [])

    inner_upper: dict[str, Any] | None = tops[0] if tops else (dresses[0] if dresses else None)
    inner_role = "top" if tops else ("dress" if dresses else None)

    if len(tops) >= 2:
        ranked_tops = sorted(tops, key=lambda t: classify_garment_fit(t)["fit_rank"])
        if classify_garment_fit(ranked_tops[0])["fit_rank"] <= 1 and classify_garment_fit(ranked_tops[-1])["fit_rank"] >= 3:
            if any(w in _item_text(ranked_tops[0]) for w in _TIGHT_OUTER_GARMENTS):
                outer_candidates.append(ranked_tops[0])
                inner_upper = ranked_tops[-1]
                inner_role = "top"

    if outer_candidates and inner_upper and inner_role:
        outer = outer_candidates[0]
        outer_fit = classify_garment_fit(outer)
        inner_fit = classify_garment_fit(inner_upper)
        outer_text = _item_text(outer)
        outer_is_tight_cut = outer_fit["fit_rank"] <= 1 or _has_any(outer_text, _TIGHT_OUTER_GARMENTS)
        is_inner_bulky_or_loose = inner_fit["fit_rank"] >= 3 or (inner_fit["is_bulky"] and outer_fit["fit_rank"] <= 1)

        if outer_is_tight_cut and is_inner_bulky_or_loose and outer is not inner_upper:
            inner_id = str(inner_upper.get("id") or inner_upper.get("closet_item_id") or "")
            outer_id = str(outer.get("id") or outer.get("closet_item_id") or "")
            inner_name = inner_upper.get("title") or inner_upper.get("name") or inner_role
            outer_name = outer.get("title") or outer.get("name") or "outerwear"
            v_effect = {
                "type": "layering_bunching",
                "inner_item_id": inner_id,
                "outer_item_id": outer_id,
                "inner_role": inner_role,
                "outer_role": _norm_role(outer),
                "inner_fit": inner_fit["fit_level"],
                "outer_fit": outer_fit["fit_level"],
                "zones": ["torso", "sleeves", "hem"],
            }
            visual_conflicts.append(v_effect)
            issues.append(
                _build_issue(
                    code="tight_over_loose_layering",
                    severity="high",
                    rule_id="rule_men_style_layering_hierarchy" if is_male else "rule_women_fit_structural_checkpoints",
                    title="Tight Layer Over Loose Garment",
                    message=(
                        f"'{outer_name}' ({outer_fit['fit_level']}) is worn over loose/bulky '{inner_name}' "
                        f"({inner_fit['fit_level']}), causing visible fabric bunching and pulling."
                    ),
                    action="Replace the loose inner garment with a tighter/fitted one that will not interfere with the garment above it.",
                    affected_roles=[inner_role, _norm_role(outer)],
                    affected_item_ids=[inner_id, outer_id],
                    visual_effect=v_effect,
                    replacement_role=inner_role,
                    max_target_fit_rank=1,
                )
            )
            score -= 22

    # 1b. Thin-to-Thick Fabric Progression & Hemline Discipline (Universal Quick Rules)
    if inner_upper and outer_candidates:
        upper_stack = [inner_upper] + [ow for ow in outer_candidates if ow is not inner_upper]
        for idx_layer in range(len(upper_stack) - 1):
            in_layer = upper_stack[idx_layer]
            out_layer = upper_stack[idx_layer + 1]
            w_in = classify_fabric_weight(in_layer)
            w_out = classify_fabric_weight(out_layer)
            if w_in is not None and w_out is not None and w_in >= 3 and w_in > w_out:
                in_id = str(in_layer.get("id") or in_layer.get("closet_item_id") or "")
                out_id = str(out_layer.get("id") or out_layer.get("closet_item_id") or "")
                in_name = in_layer.get("title") or in_layer.get("name") or _norm_role(in_layer)
                out_name = out_layer.get("title") or out_layer.get("name") or _norm_role(out_layer)
                issues.append(
                    _build_issue(
                        code="fabric_weight_clash",
                        severity="high",
                        rule_id="rule_layering_universal_quick_rules",
                        title="Thin-to-Thick Fabric Order Reversed",
                        message=f"Heavier/stiffer '{in_name}' is layered underneath lighter/smoother '{out_name}'.",
                        action="Keep the lightest, smoothest fabrics closest to your skin and heavier, stiffer fabrics on the outside.",
                        affected_roles=[_norm_role(in_layer), _norm_role(out_layer)],
                        affected_item_ids=[x for x in (in_id, out_id) if x],
                        replacement_role=_norm_role(in_layer),
                    )
                )
                score -= 16
                break

    if tops and outer_candidates and inner_role == "top":
        base_txt = _item_text(tops[0])
        is_tucked_base = _has_any(base_txt, _TUCKED_TERMS)
        if _has_any(base_txt, _LONGLINE_UNTUCKED_INNER_TERMS) and not is_tucked_base:
            cropped_outer = next((ow for ow in outer_candidates if _has_any(_item_text(ow), _CROPPED_OUTER_TERMS)), None)
            if cropped_outer:
                b_id = str(tops[0].get("id") or tops[0].get("closet_item_id") or "")
                o_id = str(cropped_outer.get("id") or cropped_outer.get("closet_item_id") or "")
                b_name = tops[0].get("title") or tops[0].get("name") or "base layer"
                o_name = cropped_outer.get("title") or cropped_outer.get("name") or "outer layer"
                issues.append(
                    _build_issue(
                        code="hemline_discipline_clash",
                        severity="medium",
                        rule_id="rule_layering_universal_quick_rules",
                        title="Inner Hem Pokes Below Shorter Outer Layer",
                        message=f"Long untucked '{b_name}' extends awkwardly below shorter/cropped '{o_name}'.",
                        action="Either tuck in your base layer or choose a slightly longer outer layer so the inner hem doesn't poke out awkwardly.",
                        affected_roles=["top", "outerwear"],
                        affected_item_ids=[x for x in (b_id, o_id) if x],
                        replacement_role="top",
                    )
                )
                score -= 14

    # ------------------------------------------------------------------
    # 2. Color Harmony, Color Anchoring (2 Neutrals + 1 Accent / Tonal) & Suit-to-Shoe Matrix
    # ------------------------------------------------------------------
    colors_by_item: list[tuple[dict[str, Any], str]] = []
    for it in items:
        col = _extract_primary_color(it)
        if col:
            colors_by_item.append((it, col))

    neutral_items = [(it, col) for it, col in colors_by_item if _is_neutral_color_val(col)]
    accent_items = [(it, col) for it, col in colors_by_item if not _is_neutral_color_val(col)]
    accent_families = {_accent_hue_family(col) for _, col in accent_items}
    is_multilayer_look = len(outer_candidates) >= 1 and (len(tops) >= 1 or len(dresses) >= 1)
    is_festive_cultural = any(
        w in f"{occasion or ''} {event_str}".lower()
        for w in ("vivaha", "hindu wedding", "diwali", "sangeet", "baraat", "holi", "mimouna", "aso ebi", "quinceanera")
    )

    shoes_list = by_role.get("shoes", [])
    bottoms_list = by_role.get("bottom", [])

    if not is_festive_cultural and len(accent_families) >= 2 and (
        len(accent_families) >= 3 or (is_multilayer_look and len(neutral_items) < 2)
    ):
        issues.append(
            _build_issue(
                code="color_clash",
                severity="high",
                rule_id="rule_layering_universal_quick_rules" if is_multilayer_look else ("rule_women_color_rule_of_three" if is_female else "rule_color_60_30_10"),
                title="Competing Saturated Colors",
                message=f"Outfit mixes {len(accent_families)} competing non-neutral color families ({', '.join(sorted({c for _, c in accent_items}))}).",
                action="Stick to two neutral tones and one accent color (or tonal shades of the same color) so multiple layers look cohesive rather than busy.",
                affected_roles=[_norm_role(it) for it, _ in accent_items],
                affected_item_ids=[str(it.get("id") or it.get("closet_item_id") or "") for it, _ in accent_items],
                replacement_role="top" if "top" in by_role else "bottom",
            )
        )
        score -= 18
    elif (
        not is_festive_cultural
        and len(accent_families) == 2
        and frozenset(accent_families) not in _ANALOGOUS_HUE_FAMILIES
    ):
        # Universal unanchored competing accent check across EVERY category (shoes, bag, headwear, belt, scarf, outerwear, top, bottom, dress)
        fam_counts: dict[str, list[tuple[dict[str, Any], str]]] = {}
        for it, col in accent_items:
            fam_counts.setdefault(_accent_hue_family(col), []).append((it, col))
        singletons = [entries[0] for entries in fam_counts.values() if len(entries) == 1]
        if singletons:
            # Prefer flagging shoes/accessories before outerwear/top/bottom/dress
            outlier_item, outlier_col = min(
                singletons,
                key=lambda pair: _ACCENT_OUTLIER_PRIORITY.get(_norm_role(pair[0]), 99),
            )
            outlier_role = _norm_role(outlier_item)
            outlier_fam = _accent_hue_family(outlier_col)
            other_fam_items = [it for it, col in accent_items if _accent_hue_family(col) != outlier_fam]
            if other_fam_items:
                other_item = other_fam_items[0]
                outlier_id = str(outlier_item.get("id") or outlier_item.get("closet_item_id") or "")
                other_id = str(other_item.get("id") or other_item.get("closet_item_id") or "")
                role_label = _ROLE_DISPLAY_LABELS.get(outlier_role, outlier_role.title())
                outlier_name = outlier_item.get("title") or outlier_item.get("name") or role_label
                # Only trigger on core-only chromatic pairs when at least one piece is an unanchored shoe/accessory/outerwear,
                # OR when total outfit has 3+ items (so intentional 2-piece complementary blocks aren't over-flagged).
                is_shoe_or_acc = outlier_role == "shoes" or outlier_role in _ACCESSORY_ROLES
                if is_shoe_or_acc or len(items) >= 3:
                    issues.append(
                        _build_issue(
                            code="color_clash",
                            severity="high",
                            rule_id="rule_color_three_color_cap" if not is_female else "rule_women_color_rule_of_three",
                            title=f"Unanchored Competing Accent {role_label}",
                            message=(
                                f"'{outlier_name}' ({outlier_col}) introduces an unanchored competing accent color "
                                "against the outfit's other chromatic pieces."
                            ),
                            action=(
                                f"Swap to a neutral {role_label.lower()} (white, black, grey, navy, or tan) "
                                f"or echo {outlier_col} in another piece to balance the palette."
                            ),
                            affected_roles=[outlier_role, _norm_role(other_item)],
                            affected_item_ids=[x for x in (outlier_id, other_id) if x],
                            replacement_role=outlier_role,
                        )
                    )
                    score -= 16

    has_warm_neutral = any(any(wn in c for wn in _WARM_NEUTRALS) for _, c in colors_by_item)
    has_cool_neutral = any(any(cn in c for cn in _COOL_NEUTRALS) for _, c in colors_by_item)
    has_crisp_bridge = any(c in ("white", "black", "navy", "לבן", "שחור") for _, c in colors_by_item)
    if has_warm_neutral and has_cool_neutral and not has_crisp_bridge and len(colors_by_item) >= 2:
        issues.append(
            _build_issue(
                code="color_undertone_clash",
                severity="medium",
                rule_id="rule_color_neutral_anchor",
                title="Warm/Cool Neutral Undertone Clash",
                message="Warm beige/camel/brown tones clash with cool grey/charcoal without a crisp white or navy bridge.",
                action="Bridge with a crisp white/navy piece or unify around consistent warm or cool neutrals.",
                affected_roles=["top", "bottom"],
                affected_item_ids=[],
            )
        )
        score -= 8

    # Suit-to-shoe & separates rules (particularly critical for tailored looks / men)
    if shoes_list and (bottoms_list or outer_candidates):
        shoe = shoes_list[0]
        shoe_col = _extract_primary_color(shoe)
        shoe_text = _item_text(shoe)
        pant = bottoms_list[0] if bottoms_list else outer_candidates[0]
        pant_col = _extract_primary_color(pant)
        pant_text = _item_text(pant)
        is_tailored_pant = any(w in pant_text for w in ("suit", "trouser", "slacks", "wool", "flannel", "dress pant", "חליפה", "מחויט"))
        is_black_pant = "black" in pant_col or "שחור" in pant_col
        is_charcoal_pant = "charcoal" in pant_col or "פחם" in pant_col
        is_brown_pant = any(w in pant_col for w in ("brown", "espresso", "chocolate", "camel", "tan", "חום"))
        is_navy_pant = "navy" in pant_col or "כחול כהה" in pant_col

        is_brown_shoe = any(w in shoe_col for w in ("brown", "tan", "cognac", "chestnut", "espresso", "חום"))
        is_burgundy_shoe = any(w in shoe_col for w in ("burgundy", "oxblood", "maroon", "בורדו"))
        is_black_shoe = "black" in shoe_col or "שחור" in shoe_col
        is_navy_shoe = "navy" in shoe_col

        shoe_id = str(shoe.get("id") or shoe.get("closet_item_id") or "")
        pant_id = str(pant.get("id") or pant.get("closet_item_id") or "")

        if is_tailored_pant and is_black_pant and (is_brown_shoe or is_burgundy_shoe):
            issues.append(
                _build_issue(
                    code="suit_shoe_color_clash",
                    severity="high",
                    rule_id="rule_men_color_suit_to_shoe_darkness",
                    title="Suit-to-Shoe Color Clash",
                    message="Black tailored trousers/suits strictly require black dress shoes—avoid brown or burgundy footwear.",
                    action="Swap to black leather dress shoes.",
                    affected_roles=["shoes"],
                    affected_item_ids=[shoe_id, pant_id],
                    replacement_role="shoes",
                )
            )
            score -= 20
        elif is_tailored_pant and is_charcoal_pant and is_brown_shoe:
            issues.append(
                _build_issue(
                    code="suit_shoe_color_clash",
                    severity="high",
                    rule_id="rule_men_color_suit_to_shoe_darkness",
                    title="Charcoal Suit with Brown Shoes",
                    message="Brown shoes against charcoal trousers create an unintended near-miss or casual imbalance.",
                    action="Replace brown shoes with black or deep oxblood dress shoes.",
                    affected_roles=["shoes"],
                    affected_item_ids=[shoe_id, pant_id],
                    replacement_role="shoes",
                )
            )
            score -= 18
        elif is_tailored_pant and is_brown_pant and is_black_shoe:
            issues.append(
                _build_issue(
                    code="suit_shoe_color_clash",
                    severity="high",
                    rule_id="rule_men_color_suit_to_shoe_darkness",
                    title="Brown Suit with Black Shoes",
                    message="Black shoes appear overly harsh beneath a brown/earth tailored suit.",
                    action="Pair brown suits with darker brown or burgundy leather shoes.",
                    affected_roles=["shoes"],
                    affected_item_ids=[shoe_id, pant_id],
                    replacement_role="shoes",
                )
            )
            score -= 18
        elif is_tailored_pant and is_navy_pant and is_navy_shoe and "sneaker" not in shoe_text:
            issues.append(
                _build_issue(
                    code="suit_shoe_color_clash",
                    severity="medium",
                    rule_id="rule_men_color_suit_to_shoe_darkness",
                    title="Navy Dress Shoes on Navy Suit",
                    message="Navy dress shoes blend into navy suit trousers with low contrast.",
                    action="Switch to black, rich dark brown, or oxblood shoes.",
                    affected_roles=["shoes"],
                    affected_item_ids=[shoe_id],
                    replacement_role="shoes",
                )
            )
            score -= 10

        # Orphaned suit jacket / near-miss separates check
        if outer_candidates and bottoms_list:
            ow_text = _item_text(outer_candidates[0])
            ow_col = _extract_primary_color(outer_candidates[0])
            if "suit jacket" in ow_text and _has_any(pant_text, _JEANS_CHINOS_KEYWORDS):
                issues.append(
                    _build_issue(
                        code="near_miss_separates",
                        severity="medium",
                        rule_id="rule_men_style_odd_jacket_separates_contrast",
                        title="Orphaned Suit Jacket Over Casual Bottoms",
                        message="A smooth worsted suit jacket looks mismatched over jeans or casual chinos.",
                        action="Swap to a textured odd blazer/sport coat (hopsack, tweed, flannel) or matched suit trousers.",
                        affected_roles=["outerwear"],
                        affected_item_ids=[str(outer_candidates[0].get("id") or "")],
                        replacement_role="outerwear",
                    )
                )
                score -= 12
            elif (
                ow_col and pant_col and ow_col == pant_col
                and "suit" not in ow_text and "suit" not in pant_text
                and "denim" in ow_text and "denim" in pant_text and "blue" in ow_col
            ):
                issues.append(
                    _build_issue(
                        code="near_miss_separates",
                        severity="medium",
                        rule_id="rule_men_style_layering_hierarchy",
                        title="Matched Blue Denim ('Canadian Tuxedo')",
                        message="Identical-wash blue denim jacket and jeans lack textural or value separation.",
                        action="Swap either the jacket or jeans to contrasting tones (chinos, black/charcoal, or olive).",
                        affected_roles=["outerwear", "bottom"],
                        affected_item_ids=[str(outer_candidates[0].get("id") or ""), pant_id],
                        replacement_role="bottom",
                    )
                )
                score -= 10

    # ------------------------------------------------------------------
    # 3. Pattern-Scale Clash (only simultaneously visible core garments)
    # ------------------------------------------------------------------
    any_closed_outer = any(_is_closed_upper_outerwear(ow) for ow in outer_candidates)
    outermost_upper = outer_candidates[-1] if outer_candidates else None
    visible_core_items: list[dict[str, Any]] = []
    if any_closed_outer and outermost_upper is not None:
        visible_core_items.append(outermost_upper)
    else:
        visible_core_items.extend(tops[:1])
        visible_core_items.extend(dresses[:1])
        if outermost_upper is not None:
            visible_core_items.append(outermost_upper)
    visible_core_items.extend(bottoms_list[:1])
    for acc_role in ("scarf", "necktie", "bag", "headwear", "hat", "shoes"):
        for acc_it in by_role.get(acc_role, [])[:1]:
            _ap, _asc = _extract_pattern_info(acc_it)
            if _asc == "bold":
                visible_core_items.append(acc_it)

    patterned_items: list[tuple[dict[str, Any], str, str]] = []
    for it in visible_core_items:
        pat, scale = _extract_pattern_info(it)
        if pat != "solid" and scale:
            patterned_items.append((it, pat, scale))

    if len(patterned_items) >= 2:
        scales = [sc for _, _, sc in patterned_items]
        adjacent_same_scale = len(scales) >= 2 and (len(set(scales)) < len(scales) or any(sc == "bold" for sc in scales))
        if adjacent_same_scale:
            p_ids = [str(it.get("id") or it.get("closet_item_id") or "") for it, _, _ in patterned_items]
            p_roles = [_norm_role(it) for it, _, _ in patterned_items]
            issues.append(
                _build_issue(
                    code="pattern_clash",
                    severity="high",
                    rule_id="rule_pattern_scale_contrast",
                    title="Clashing Pattern Scales",
                    message=f"Competing patterns ({', '.join(p for _, p, _ in patterned_items)}) overwhelm visual balance.",
                    action="Replace one patterned piece with a solid neutral anchor or clearly vary pattern scales.",
                    affected_roles=p_roles,
                    affected_item_ids=p_ids,
                    replacement_role=next((r for r in p_roles if r != "shoes"), p_roles[-1]),
                )
            )
            score -= 18 + 4 * max(0, len(patterned_items) - 2)

    # ------------------------------------------------------------------
    # 4. Silhouette Double-Volume & Body-Shape Cut Suitability
    # ------------------------------------------------------------------
    if tops and bottoms_list:
        top_fit = classify_garment_fit(tops[0])
        bot_fit = classify_garment_fit(bottoms_list[0])
        has_belt = "belt" in roles_present or any("belted" in _item_text(it) for it in items)
        if top_fit["fit_rank"] >= 3 and bot_fit["fit_rank"] >= 3 and not has_belt:
            issues.append(
                _build_issue(
                    code="double_volume_clash",
                    severity="medium",
                    rule_id="rule_proportion_volume_counterbalance",
                    title="Unbalanced Double Volume",
                    message="Pairing a loose/oversized top with wide/baggy bottoms without waist definition foreshortens proportions.",
                    action="Swap one piece for a fitted/structured cut or cinch the waist with a belt/tuck.",
                    affected_roles=["top", "bottom"],
                    affected_item_ids=[str(tops[0].get("id") or ""), str(bottoms_list[0].get("id") or "")],
                    replacement_role="top",
                    max_target_fit_rank=1,
                )
            )
            score -= 12

    b_shape = signals.get("body_shape")
    h_tier = signals.get("height_tier")
    if b_shape or h_tier:
        top_text = _item_text(tops[0]) if tops else (_item_text(dresses[0]) if dresses else "")
        bot_text = _item_text(bottoms_list[0]) if bottoms_list else ""
        ow_text = _item_text(outer_candidates[0]) if outer_candidates else ""

        if is_female:
            if b_shape == "hourglass" and (
                any(w in top_text for w in ("boxy", "sack", "shapeless", "drop waist", "dropped waist"))
                or (tops and classify_garment_fit(tops[0])["fit_rank"] >= 4 and "belt" not in roles_present)
            ):
                issues.append(
                    _build_issue(
                        code="body_cut_mismatch",
                        severity="medium",
                        rule_id="rule_women_shape_hourglass_waist",
                        title="Cut Hides Hourglass Waist",
                        message="Boxy/oversized un-cinched silhouettes erase natural Hourglass symmetry.",
                        action="Choose wrap cuts, fitted knits, or add a belt to define the waist.",
                        affected_roles=["top" if tops else "dress"],
                        affected_item_ids=[str((tops[0] if tops else dresses[0]).get("id") or "")],
                        replacement_role="top" if tops else "dress",
                        max_target_fit_rank=2,
                    )
                )
                score -= 12
            elif b_shape == "pear" and any(w in bot_text for w in ("cargo", "ruffle", "hip pocket", "horizontal stripe")):
                issues.append(
                    _build_issue(
                        code="body_cut_mismatch",
                        severity="medium",
                        rule_id="rule_women_shape_pear_triangle_balance",
                        title="Hip-Expanding Cut on Pear Frame",
                        message="Bulky cargo pockets or horizontal hip volume accentuate wider hips instead of skimming cleanly.",
                        action="Swap to dark A-line skirts or clean straight/wide-leg trousers and highlight the upper frame.",
                        affected_roles=["bottom"],
                        affected_item_ids=[str(bottoms_list[0].get("id") or "")],
                        replacement_role="bottom",
                    )
                )
                score -= 12
            elif b_shape == "inverted_triangle" and (
                any(w in f"{top_text} {ow_text}" for w in ("puff sleeve", "shoulder pad", "boat neck", "bardot"))
                and any(w in bot_text for w in ("skinny", "legging"))
            ):
                issues.append(
                    _build_issue(
                        code="body_cut_mismatch",
                        severity="medium",
                        rule_id="rule_women_shape_inverted_triangle_balance",
                        title="Top-Heavy Cut on Inverted Triangle Frame",
                        message="Shoulder-widening tops paired with skinny bottoms exaggerate upper-to-lower imbalance.",
                        action="Use V-neck/soft-shoulder tops with A-line, pleated, or wide-leg bottoms.",
                        affected_roles=["top", "bottom"],
                        affected_item_ids=[str(bottoms_list[0].get("id") or "")],
                        replacement_role="bottom",
                    )
                )
                score -= 12
            elif b_shape == "apple" and (
                ("belt" in roles_present and any(w in top_text for w in ("tight", "clingy", "crop")))
                or "horizontal stripe" in top_text
            ):
                issues.append(
                    _build_issue(
                        code="body_cut_mismatch",
                        severity="medium",
                        rule_id="rule_women_shape_apple_vertical_elongation",
                        title="Midsection-Clinging Cut on Apple Frame",
                        message="Clingy midriff cuts or horizontal torso stripes compress vertical flow.",
                        action="Prefer fluid V-neck or empire silhouettes paired with an open structured jacket.",
                        affected_roles=["top"],
                        affected_item_ids=[str(tops[0].get("id") or "")],
                        replacement_role="top",
                    )
                )
                score -= 12
            if h_tier == "petite" and any(w in bot_text for w in ("capri", "mid-calf", "culotte")):
                issues.append(
                    _build_issue(
                        code="body_cut_mismatch",
                        severity="medium",
                        rule_id="rule_women_proportion_petite_tall_hemlines",
                        title="Leg-Shortening Hemline on Petite Frame",
                        message="Mid-calf capri/culotte cuts bisect the calf horizontally and shorten petite legs.",
                        action="Choose knee-skimming or full-length ankle/high-rise silhouettes.",
                        affected_roles=["bottom"],
                        affected_item_ids=[str(bottoms_list[0].get("id") or "")],
                        replacement_role="bottom",
                    )
                )
                score -= 10
        elif is_male:
            if b_shape == "inverted_triangle" and (
                any(w in ow_text for w in ("padded", "peak lapel", "structured shoulder")) and "skinny" in bot_text
            ):
                issues.append(
                    _build_issue(
                        code="body_cut_mismatch",
                        severity="medium",
                        rule_id="rule_men_shape_inverted_triangle_muscular",
                        title="Top-Heavy Cut on Broad-Chest Frame",
                        message="Padded shoulders paired with skinny jeans create a disproportionate top-heavy look.",
                        action="Choose unstructured shoulders with straight or athletic-taper trousers.",
                        affected_roles=["bottom"],
                        affected_item_ids=[str(bottoms_list[0].get("id") or "")],
                        replacement_role="bottom",
                    )
                )
                score -= 12
            elif b_shape == "oval" and (
                (tops and classify_garment_fit(tops[0])["fit_rank"] == 0)
                or "horizontal stripe" in top_text
            ):
                issues.append(
                    _build_issue(
                        code="body_cut_mismatch",
                        severity="medium",
                        rule_id="rule_men_shape_oval_stocky",
                        title="Clinging Midsection Cut on Oval Build",
                        message="Skin-tight tops or curving torso stripes emphasize midsection width.",
                        action="Opt for clean tailored regular-fit solids framed by a single-breasted jacket.",
                        affected_roles=["top"],
                        affected_item_ids=[str(tops[0].get("id") or "")],
                        replacement_role="top",
                    )
                )
                score -= 12
            if h_tier == "short" and any(w in bot_text for w in ("long shorts", "below knee", "below-knee", "cargo short")):
                issues.append(
                    _build_issue(
                        code="body_cut_mismatch",
                        severity="medium",
                        rule_id="rule_men_proportion_short_tall_verticality",
                        title="Leg-Shortening Below-Knee Shorts",
                        message="Shorts extending past the knee visually cut shorter legs down.",
                        action="Switch to tailored 5\"–7\" shorts ending 1\"–3\" above the knee.",
                        affected_roles=["bottom"],
                        affected_item_ids=[str(bottoms_list[0].get("id") or "")],
                        replacement_role="bottom",
                    )
                )
                score -= 10

    # ------------------------------------------------------------------
    # 5. Footwear & Accessory Formality Pairing
    # ------------------------------------------------------------------
    if shoes_list and bottoms_list:
        shoe_text = _item_text(shoes_list[0])
        bot_text = _item_text(bottoms_list[0])
        shoe_id = str(shoes_list[0].get("id") or shoes_list[0].get("closet_item_id") or "")
        if ("oxford" in shoe_text or "balmoral" in shoe_text) and (
            _has_any(bot_text, _JEANS_CHINOS_KEYWORDS) or is_shorts_garment(bottoms_list[0], role="bottom")
        ):
            issues.append(
                _build_issue(
                    code="footwear_formality_clash",
                    severity="high",
                    rule_id="rule_men_footwear_formality_ladder",
                    title="Balmoral Oxfords Paired with Casual Bottoms",
                    message="Closed-lacing dress Oxfords clash with casual jeans, chinos, or shorts.",
                    action="Swap to Derbies, loafers, Chelsea boots, or minimalist sneakers.",
                    affected_roles=["shoes"],
                    affected_item_ids=[shoe_id],
                    replacement_role="shoes",
                )
            )
            score -= 16
        elif any(w in shoe_text for w in ("chelsea boot", "dress boot", "loafer", "מגפיים", "מוקסינים")) and is_shorts_garment(bottoms_list[0], role="bottom"):
            issues.append(
                _build_issue(
                    code="footwear_formality_clash",
                    severity="high",
                    rule_id="rule_men_footwear_formality_ladder",
                    title="Boots or Dress Loafers with Shorts",
                    message="Chelsea boots and dress shoes do not harmonize with casual shorts.",
                    action="Pair shorts with clean low-top sneakers, boat shoes, espadrilles, or leather sandals.",
                    affected_roles=["shoes"],
                    affected_item_ids=[shoe_id],
                    replacement_role="shoes",
                )
            )
            score -= 16
        elif _has_any(shoe_text, ("flip-flop", "flip-flops", "flip flop", "flip flops", "slides", "rubber sandal", "rubber sandals", "כפכפים")) and (
            _has_any(bot_text, ("suit", "trouser", "slacks", "blazer", "midi", "skirt", "מחויט"))
            or any(w in (occasion or "").lower() for w in ("business", "work", "office", "meeting", "interview", "formal", "עבודה"))
        ):
            issues.append(
                _build_issue(
                    code="footwear_formality_clash",
                    severity="high",
                    rule_id="rule_men_footwear_formality_ladder" if is_male else "rule_women_footwear_leg_elongation",
                    title="Casual Flip-Flops in Professional Look",
                    message="Rubber flip-flops or slides undercut tailored/work silhouettes.",
                    action="Replace with loafers, clean minimalist sneakers, flats, or block heels.",
                    affected_roles=["shoes"],
                    affected_item_ids=[shoe_id],
                    replacement_role="shoes",
                )
            )
            score -= 18

    # Universal 1-to-5 Formality Ladder check across EVERY category (shoes, bags, headwear, belts, scarves, outerwear, tops, bottoms, dresses)
    if len(items) >= 2 and not any(i["code"] in ("footwear_formality_clash", "accessory_formality_clash", "event_dresscode_mismatch") for i in issues):
        item_tiers = [(it, _norm_role(it), classify_garment_formality_tier(it)) for it in items]
        tier_5_items = [(it, r, t) for it, r, t in item_tiers if t >= 5]
        tier_4plus_items = [(it, r, t) for it, r, t in item_tiers if t >= 4]
        tier_1_items = [(it, r, t) for it, r, t in item_tiers if t <= 1]
        tier_2minus_items = [(it, r, t) for it, r, t in item_tiers if t <= 2]

        flagged_pair: tuple[dict[str, Any], str, str, str, str] | None = None  # (offender, code, rule_id, title, message)
        # Case A: Tier 5 formal/evening/patent piece paired with Tier 1 athletic OR predominantly casual (<=2) outfit
        if tier_5_items and (tier_1_items or (len(tier_2minus_items) >= 2 and len(tier_2minus_items) >= len(tier_4plus_items))):
            off_it, off_role, _ = (
                tier_1_items[0]
                if len(tier_5_items) > len(tier_2minus_items) and tier_1_items
                else min(tier_5_items, key=lambda x: _ACCENT_OUTLIER_PRIORITY.get(x[1], 99))
            )
            lbl = _ROLE_DISPLAY_LABELS.get(off_role, off_role.title())
            off_name = off_it.get("title") or off_it.get("name") or lbl
            if off_role == "shoes":
                flagged_pair = (
                    off_it,
                    "footwear_formality_clash",
                    "rule_occasion_formality_ladder_1_to_5",
                    "Formal Footwear Paired with Casual Outfit",
                    f"Formal/evening footwear ('{off_name}') clashes sharply with casual/athletic garments.",
                )
            elif off_role in _ACCESSORY_ROLES:
                flagged_pair = (
                    off_it,
                    "accessory_formality_clash",
                    "rule_accessories_universal_cohesion",
                    f"Formal {lbl} Paired with Casual Outfit",
                    f"Formal/evening {lbl.lower()} ('{off_name}') clashes sharply with casual/athletic garments.",
                )
            else:
                flagged_pair = (
                    off_it,
                    "event_dresscode_mismatch",
                    "rule_occasion_formality_ladder_1_to_5",
                    "Conflicting Formality Levels Across Outfit",
                    f"'{off_name}' clashes directly with the opposite formality tier of the remaining outfit.",
                )
        # Case B: Tier 4 tailored/business piece paired with Tier 1 athletic/lounge piece (spread >= 3)
        elif tier_4plus_items and tier_1_items:
            if len(tier_4plus_items) >= len(tier_1_items):
                off_it, off_role, _ = min(tier_1_items, key=lambda x: _ACCENT_OUTLIER_PRIORITY.get(x[1], 99))
            else:
                off_it, off_role, _ = min(tier_4plus_items, key=lambda x: _ACCENT_OUTLIER_PRIORITY.get(x[1], 99))
            lbl = _ROLE_DISPLAY_LABELS.get(off_role, off_role.title())
            off_name = off_it.get("title") or off_it.get("name") or lbl
            if off_role == "shoes":
                flagged_pair = (
                    off_it,
                    "footwear_formality_clash",
                    "rule_occasion_formality_ladder_1_to_5",
                    "Footwear Formality Clash",
                    f"'{off_name}' does not match the formality tier of the tailored/athletic pieces in this outfit.",
                )
            elif off_role in _ACCESSORY_ROLES:
                flagged_pair = (
                    off_it,
                    "accessory_formality_clash",
                    "rule_accessories_universal_cohesion",
                    f"{lbl} Formality Clash",
                    f"'{off_name}' clashes with the formality level of the rest of the outfit.",
                )
            else:
                flagged_pair = (
                    off_it,
                    "event_dresscode_mismatch",
                    "rule_occasion_formality_ladder_1_to_5",
                    "Conflicting Formality Levels Across Outfit",
                    f"'{off_name}' clashes directly with athletic/loungewear or formal tailored garments in this outfit.",
                )
        # Case C: Tier 4+ business/tailored core garments paired with explicitly casual/streetwear Tier <= 2 core garments
        elif tier_4plus_items:
            _CORE_ROLES = {"top", "bottom", "outerwear", "dress"}
            _TAILORED_BIZ_DC = {"business", "formal", "business_formal"}
            _CASUAL_STREET_DC = {"casual", "streetwear", "athleisure", "athletic"}
            _TAILORED_TOKENS = ("blazer", "suit", "flat-front trousers", "flat front trousers", "dress trousers", "dress pants", "slacks", "formal vest", "suit vest", "dress vest", "waistcoat", "בלייזר", "חליפה", "מחויט", "וסט מחויט", "אפודת חליפה")
            _CASUAL_STREET_TOKENS = ("graphic tee", "graphic t-shirt", "hoodie", "sweatshirt", "cargo", "ripped", "distressed", "joggers", "sweatpants", "קפוצ'ון", "סווטשירט", "טרנינג", "קרעים", "קרוע")

            tailored_core = [
                (it, r, t) for it, r, t in tier_4plus_items
                if r in _CORE_ROLES and (
                    str(it.get("dress_code") or "").strip().lower().replace("-", "_").replace(" ", "_") in _TAILORED_BIZ_DC
                    or _has_any(_item_text(it), _TAILORED_TOKENS)
                )
            ]
            casual_core = [
                (it, r, t) for it, r, t in item_tiers
                if r in _CORE_ROLES and t <= 2 and (
                    _has_any(_item_text(it), _CASUAL_STREET_TOKENS)
                    or str(it.get("dress_code") or "").strip().lower().replace("-", "_").replace(" ", "_") in _CASUAL_STREET_DC
                )
            ]
            if tailored_core and casual_core:
                occ_probe = re.sub(
                    r"(?:לעולם\s+לא|אף\s+פעם\s+לא|ולא|לא|בלי|ללא|no|not|without|avoid|never)\s+[^,.;:!?\n]*?(?:מחויט(?:ים|ות)?|עסקי(?:ים|ות)?|פורמלי|tailored|formal|business)",
                    " ",
                    f"{occasion or ''} {event_str}".lower(),
                )
                is_casual_ctx = any(w in occ_probe for w in ("casual", "everyday", "יומיומי", "יומיומית", "קז'ואל", "קז׳ואל", "קורקינט", "scooter", "bike", "אופניים")) and not any(
                    w in occ_probe for w in ("smart casual", "smart-casual", "business casual", "business", "formal", "office", "meeting", "interview", "wedding", "cocktail", "סמארט", "עסקי", "מחויט", "פגישה", "ראיון", "חתונה")
                )
                if is_casual_ctx or len(casual_core) > len(tailored_core):
                    off_it, off_role, _ = tailored_core[0]
                else:
                    off_it, off_role, _ = casual_core[0]
                off_name = off_it.get("title") or off_it.get("name") or off_role.title()
                flagged_pair = (
                    off_it,
                    "event_dresscode_mismatch",
                    "rule_occasion_formality_ladder_1_to_5",
                    "Mixed Dress Codes in Outfit",
                    f"'{off_name}' clashes with the dress code of the remaining garments (mixing tailored/business with casual/graphic pieces).",
                )

        if flagged_pair is not None:
            off_it, f_code, f_rule, f_title, f_msg = flagged_pair
            off_role = _norm_role(off_it)
            off_id = str(off_it.get("id") or off_it.get("closet_item_id") or "")
            issues.append(
                _build_issue(
                    code=f_code,
                    severity="high",
                    rule_id=f_rule,
                    title=f_title,
                    message=f_msg,
                    action=f"Replace the {off_role} with a piece that matches the outfit's casual, smart-casual, or formal dress code.",
                    affected_roles=[off_role],
                    affected_item_ids=[off_id] if off_id else [],
                    replacement_role=off_role,
                )
            )
            score -= 20 if f_code == "footwear_formality_clash" else 18

    # Belt vs shoe leather color sync
    if "belt" in by_role and shoes_list:
        belt_col = _extract_primary_color(by_role["belt"][0])
        shoe_col = _extract_primary_color(shoes_list[0])
        if ("black" in belt_col and any(w in shoe_col for w in ("brown", "tan", "cognac"))) or (
            any(w in belt_col for w in ("brown", "tan", "cognac")) and "black" in shoe_col
        ):
            issues.append(
                _build_issue(
                    code="accessory_formality_clash",
                    severity="medium",
                    rule_id="rule_men_accessories_belt_leather_metal_sync" if is_male else "rule_accessories_leather_hardware_sync",
                    title="Belt & Shoe Leather Mismatch",
                    message="Black belt with brown shoes (or vice versa) breaks visual continuity.",
                    action="Match belt leather color and finish to your footwear.",
                    affected_roles=["belt", "shoes"],
                    affected_item_ids=[str(by_role["belt"][0].get("id") or "")],
                    replacement_role="belt",
                )
            )
            score -= 10

    # Formal tie paired with tee/hoodie/shorts
    if "necktie" in by_role and any(_has_any(_item_text(it), ("t-shirt", "tee", "hoodie", "tank", "shorts", "טי שירט", "קפוצ'ון", "שורטס")) for it in items):
        issues.append(
            _build_issue(
                code="accessory_formality_clash",
                severity="high",
                rule_id="rule_men_color_tie_pocket_square_socks",
                title="Formal Necktie with Casual Tee or Shorts",
                message="A formal necktie/bowtie clashes sharply with casual tees, hoodies, or shorts.",
                action="Remove the necktie or switch to a collared dress shirt and tailored trousers.",
                affected_roles=["necktie"],
                affected_item_ids=[str(by_role["necktie"][0].get("id") or "")],
            )
        )
        score -= 18

    # ------------------------------------------------------------------
    # 6. Weather, Base-Layer & Thermal Alignment
    # ------------------------------------------------------------------
    eval_is_rain = is_rainy_weather(weather) if isinstance(weather, dict) else False
    _, eval_thermal = requires_thermal_layering(weather, occasion=occasion, user_text=event_str) if isinstance(weather, dict) else (False, None)
    has_true_base_shirt = any(is_true_base_top(t) for t in tops)
    wool_sweaters = [g for g in (*tops, *outer_candidates) if is_wool_sweater_garment(g)]
    if wool_sweaters and not has_true_base_shirt and not dresses:
        ws = wool_sweaters[0]
        ws_id = str(ws.get("id") or ws.get("closet_item_id") or "")
        issues.append(
            _build_issue(
                code="wool_without_base_layer",
                severity="high",
                rule_id="rule_layering_wool_base_comfort",
                title="No Base Layer Under Wool Sweater",
                message="This outfit does not include a base layer. Wearing a wool sweater directly against the body might cause discomfort.",
                action="Add a light cotton T-shirt, undershirt, or fitted shirt underneath the wool sweater for comfort.",
                affected_roles=["top", "outerwear"] if outer_candidates else ["top"],
                affected_item_ids=[ws_id] if ws_id else [],
                replacement_role="top",
            )
        )
        score -= 20
    elif (outer_candidates or tops) and not has_true_base_shirt and not dresses:
        ref_item = outer_candidates[0] if outer_candidates else tops[0]
        ref_id = str(ref_item.get("id") or ref_item.get("closet_item_id") or "")
        issues.append(
            _build_issue(
                code="missing_base_layer",
                severity="high",
                rule_id="rule_layering_mandatory_base_shirt",
                title="Mid / Outer Layer Requires Base Layer Underneath",
                message="This outfit does not include a base layer. All mid layers (sweaters, hoodies, cardigans, vests) and outer layers / shells (coats, raincoats, windbreakers, jackets) require a base layer underneath.",
                action="Add a fitted T-shirt, shirt, polo, or thermal base layer underneath.",
                affected_roles=["top", "outerwear"] if outer_candidates else ["top"],
                affected_item_ids=[ref_id] if ref_id else [],
                replacement_role="top",
            )
        )
        score -= 20
    elif dresses and not has_true_base_shirt and any(
        fullbody_requires_base_layer(d, eval_thermal, is_rain=eval_is_rain) for d in dresses
    ):
        issues.append(
            _build_issue(
                code="missing_base_layer",
                severity="high",
                rule_id="rule_layering_fullbody_base_shirt",
                title="Full-Body Garment Requires Base / Thermal Layer",
                message="Non-wool full-body garments (such as abaya, galabiya, kurta dress, or winter dresses) require a shirt or warm thermal layer underneath.",
                action="Add a base shirt or warm thermal undershirt beneath the full-body garment.",
                affected_roles=["top", "dress"],
                affected_item_ids=[str(dresses[0].get("id") or "")],
                replacement_role="top",
            )
        )
        score -= 18

    if isinstance(weather, dict):
        needs_layering, thermal = requires_thermal_layering(weather, occasion=occasion, user_text=event_str)
        is_rain = is_rainy_weather(weather)
        has_outer = bool(outer_candidates)
        has_warm_top = any(is_warm_or_long_sleeve_top(t) for t in tops)

        if thermal is not None:
            if not thermal.shorts_allowed and any(is_shorts_garment(b, role="bottom") for b in bottoms_list):
                issues.append(
                    _build_issue(
                        code="weather_thermal_mismatch",
                        severity="high",
                        rule_id="rule_weather_transitional_layering",
                        title="Shorts / Capris Too Cold for Weather",
                        message=f"Shorts or capris are unsuitable at {thermal.effective_temp_c:.0f}°C effective temperature.",
                        action="Replace shorts or capris with full-length trousers or jeans.",
                        affected_roles=["bottom"],
                        affected_item_ids=[str(bottoms_list[0].get("id") or "")],
                        replacement_role="bottom",
                    )
                )
                score -= 22

            non_warm_hats = [it for it in items if is_non_warm_headwear(it)]
            if non_warm_hats and needs_warm_headwear(thermal, is_rain=is_rain):
                hat_role = _norm_role(non_warm_hats[0])
                issues.append(
                    _build_issue(
                        code="weather_thermal_mismatch",
                        severity="high",
                        rule_id="rule_weather_cold_full_coats",
                        title="Summer Hat Unsuitable for Cold Weather",
                        message="Baseball caps and summer sun hats provide no thermal warmth in cold weather.",
                        action="Swap to a warm knit beanie, wool hat, or trapper hat.",
                        affected_roles=[hat_role],
                        affected_item_ids=[str(non_warm_hats[0].get("id") or "")],
                        replacement_role=hat_role,
                    )
                )
                score -= 20

            flagged_seasonal_ids = {
                aid for iss in issues if iss["code"] == "weather_thermal_mismatch" for aid in iss.get("affected_item_ids", [])
            }
            for it in items:
                it_id = str(it.get("id") or it.get("closet_item_id") or "")
                if it_id in flagged_seasonal_ids:
                    continue
                it_role = _norm_role(it)
                if not is_item_seasonally_allowed(
                    it,
                    thermal.target_season,
                    thermal,
                    is_rain=is_rain,
                    is_shorts=is_shorts_garment(it, role=it_role),
                ):
                    issues.append(
                        _build_issue(
                            code="weather_thermal_mismatch",
                            severity="high",
                            rule_id="rule_weather_seasonal_compliance",
                            title="Out-of-Season Garment",
                            message=f"'{it.get('title') or it.get('name') or 'Garment'}' is not suitable for {thermal.target_season} conditions.",
                            action=f"Replace with a {thermal.target_season}-appropriate {it_role}.",
                            affected_roles=[it_role],
                            affected_item_ids=[it_id] if it_id else [],
                            replacement_role=it_role,
                        )
                    )
                    score -= 20

            if needs_layering and not has_outer and not has_warm_top:
                target_slot = "outerwear" if not outer_candidates else "top"
                issues.append(
                    _build_issue(
                        code="weather_thermal_mismatch",
                        severity="high",
                        rule_id="rule_weather_cold_full_coats",
                        title="Insufficient Thermal / Rain Layering",
                        message=f"Conditions ({thermal.effective_temp_c:.0f}°C{' / rain' if is_rain else ''}) require outerwear or a warm long-sleeve layer.",
                        action="Add a jacket/coat or switch to a warm long-sleeve sweater/top.",
                        affected_roles=["top" if tops else "dress"],
                        affected_item_ids=[str(inner_upper.get("id") or "")] if inner_upper else [],
                        replacement_role=target_slot,
                    )
                )
                score -= 22

            if not thermal.heavy_coat_allowed and any(is_heavy_coat_garment(o) for o in outer_candidates):
                issues.append(
                    _build_issue(
                        code="weather_thermal_mismatch",
                        severity="high",
                        rule_id="rule_weather_summer_breathability",
                        title="Heavy Coat Too Warm for Weather",
                        message=f"Heavy winter outerwear is excessive at {thermal.effective_temp_c:.0f}°C.",
                        action="Remove the heavy coat or replace with a breathable lightweight layer.",
                        affected_roles=["outerwear"],
                        affected_item_ids=[str(outer_candidates[0].get("id") or "")],
                        replacement_role="outerwear",
                    )
                )
                score -= 20

            if is_rain and shoes_list and any(w in _item_text(shoes_list[0]) for w in ("suede", "sandal", "flip-flop", "canvas", "זמש", "סנדלים")):
                issues.append(
                    _build_issue(
                        code="weather_thermal_mismatch",
                        severity="high",
                        rule_id="rule_weather_precipitation_protection",
                        title="Non-Waterproof Footwear in Rain",
                        message="Raw suede, canvas, or open sandals are damaged and unsafe in rainy weather.",
                        action="Swap to closed weather-resistant leather shoes or boots.",
                        affected_roles=["shoes"],
                        affected_item_ids=[str(shoes_list[0].get("id") or "")],
                        replacement_role="shoes",
                    )
                )
                score -= 16

    # ------------------------------------------------------------------
    # 7. Location & Geopolitical Safety
    # ------------------------------------------------------------------
    geo_rule_ids = {r.id for r in active_axioms if r.id.startswith("rule_geopolitical_")}
    if "rule_geopolitical_camouflage_military_ban" in geo_rule_ids:
        camo_hits = [it for it in items if _has_any(_item_text(it), _CAMO_KEYWORDS)]
        if camo_hits:
            issues.append(
                _build_issue(
                    code="location_safety_violation",
                    severity="critical",
                    rule_id="rule_geopolitical_camouflage_military_ban",
                    title="Prohibited Camouflage for Location",
                    message=f"Civilian camouflage apparel is legally prohibited in '{location_str}'.",
                    action="Immediately replace camouflage items with solid, non-military garments.",
                    affected_roles=[_norm_role(c) for c in camo_hits],
                    affected_item_ids=[str(c.get("id") or "") for c in camo_hits],
                    replacement_role=_norm_role(camo_hits[0]),
                )
            )
            score -= 40

    if "rule_geopolitical_state_modesty_regimes" in geo_rule_ids:
        revealing_hits = [
            it for it in items
            if is_sleeveless_garment(it)
            or is_shorts_garment(it, role=_norm_role(it))
            or _has_any(_item_text(it), ("mini skirt", "crop top", "bikini", "מיני", "חולצת בטן"))
        ]
        if revealing_hits:
            issues.append(
                _build_issue(
                    code="location_safety_violation",
                    severity="critical",
                    rule_id="rule_geopolitical_state_modesty_regimes",
                    title="Location Modesty Law Violation",
                    message=f"Shorts, mini cuts, or bare shoulders violate public decency statutes in '{location_str}'.",
                    action="Cover shoulders and knees with loose, opaque full-length garments.",
                    affected_roles=[_norm_role(r) for r in revealing_hits],
                    affected_item_ids=[str(r.get("id") or "") for r in revealing_hits],
                    replacement_role=_norm_role(revealing_hits[0]),
                )
            )
            score -= 40

    # ------------------------------------------------------------------
    # 8. Event Dress Code & Modesty Compliance
    # ------------------------------------------------------------------
    occ_low = f"{occasion or ''} {event_str}".lower()
    is_formal_event = any(w in occ_low for w in ("black tie", "black-tie", "white tie", "white-tie", "business formal", "interview", "gala", "ראיון", "גאלה"))
    is_cocktail_event = any(w in occ_low for w in ("cocktail", "semi-formal", "semi formal", "wedding", "חתונה", "קוקטייל"))
    if is_formal_event or is_cocktail_event:
        casual_offenders = [
            it for it in items
            if _has_any(_item_text(it), ("hoodie", "sweatpant", "sweatpants", "joggers", "flip-flop", "flip-flops", "flip flop", "flip flops", "graphic tee", "ripped", "distressed", "קפוצ'ון", "טרנינג", "כפכפים", "קרוע"))
            or (is_formal_event and _has_any(_item_text(it), ("sneaker", "jeans", "denim", "shorts", "סניקרס", "ג'ינס", "שורטס")))
        ]
        if casual_offenders:
            issues.append(
                _build_issue(
                    code="event_dresscode_mismatch",
                    severity="high",
                    rule_id="rule_men_dresscode_business_formal_interview" if is_male else "rule_women_dresscode_business_tiers",
                    title="Too Casual for Scheduled Event",
                    message=f"Casual items conflict with '{occasion or event_str}' dress-code expectations.",
                    action="Upgrade casual garments to tailored formalwear and dress shoes.",
                    affected_roles=[_norm_role(c) for c in casual_offenders],
                    affected_item_ids=[str(c.get("id") or "") for c in casual_offenders],
                    replacement_role=_norm_role(casual_offenders[0]),
                )
            )
            score -= 22

    # Wedding guest white dress guard (for women)
    if is_female and any(w in occ_low for w in ("wedding", "חתונה", "חופה")):
        white_dresses = [d for d in dresses if any(w in _extract_primary_color(d) for w in ("white", "ivory", "cream", "לבן", "שמנת"))]
        if white_dresses:
            issues.append(
                _build_issue(
                    code="event_dresscode_mismatch",
                    severity="critical",
                    rule_id="rule_women_dresscode_gala_and_etiquette",
                    title="White/Ivory Dress at Wedding",
                    message="Wearing white or ivory dresses as a wedding guest conflicts with bridal etiquette.",
                    action="Swap to a jewel-tone, pastel, navy, or floral dress.",
                    affected_roles=["dress"],
                    affected_item_ids=[str(white_dresses[0].get("id") or "")],
                    replacement_role="dress",
                )
            )
            score -= 30

    # Modern occasion dress-code guards across all categories (date night, brunch, athleisure/activewear, resort)
    if not any(i["code"] == "event_dresscode_mismatch" for i in issues):
        is_date_night = any(w in occ_low for w in ("date night", "date-night", "romantic dinner", "דייט"))
        is_brunch = any(w in occ_low for w in ("brunch", "בראנץ'", "בראנץ"))
        is_activewear = any(w in occ_low for w in ("activewear", "gym", "workout", "training", "אימון", "חדר כושר"))
        is_resort = any(w in occ_low for w in ("resort", "vacation", "cruise", "tropical", "ריזורט"))

        if is_date_night:
            dn_offenders = [it for it in items if classify_garment_formality_tier(it) <= 1]
            if dn_offenders:
                issues.append(
                    _build_issue(
                        code="event_dresscode_mismatch",
                        severity="high",
                        rule_id="rule_occasion_date_night",
                        title="Too Casual/Athletic for Date Night",
                        message="Athletic or loungewear items undercut an elevated date-night silhouette.",
                        action="Swap to refined smart-casual or evening pieces across all categories.",
                        affected_roles=[_norm_role(x) for x in dn_offenders],
                        affected_item_ids=[str(x.get("id") or "") for x in dn_offenders],
                        replacement_role=_norm_role(dn_offenders[0]),
                    )
                )
                score -= 18
        elif is_brunch:
            br_offenders = [
                it for it in items
                if _has_any(_item_text(it), ("gym", "workout", "tracksuit", "sweatpant", "sweatpants", "flip-flop", "flip-flops", "slides", "tuxedo", "tailcoat", "ballgown", "ball gown", "evening gown", "sequin gown", "טרנינג", "כפכפים", "טוקסידו"))
            ]
            if br_offenders:
                issues.append(
                    _build_issue(
                        code="event_dresscode_mismatch",
                        severity="high",
                        rule_id="rule_occasion_brunch_daytime",
                        title="Dress-Code Mismatch for Brunch",
                        message="Gymwear or black-tie evening pieces clash with a relaxed, polished daytime brunch.",
                        action="Swap to effortless daytime pieces (cotton/linen, neat denim, flats, loafers, or clean sneakers).",
                        affected_roles=[_norm_role(x) for x in br_offenders],
                        affected_item_ids=[str(x.get("id") or "") for x in br_offenders],
                        replacement_role=_norm_role(br_offenders[0]),
                    )
                )
                score -= 18
        elif is_activewear:
            act_offenders = [it for it in items if classify_garment_formality_tier(it) >= 4]
            if act_offenders:
                issues.append(
                    _build_issue(
                        code="event_dresscode_mismatch",
                        severity="high",
                        rule_id="rule_occasion_activewear_gym",
                        title="Formal Piece Unsuitable for Activewear/Gym",
                        message="Tailored or evening garments/accessories are unsuitable for workout performance.",
                        action="Swap to breathable, flexible activewear and supportive athletic footwear.",
                        affected_roles=[_norm_role(x) for x in act_offenders],
                        affected_item_ids=[str(x.get("id") or "") for x in act_offenders],
                        replacement_role=_norm_role(act_offenders[0]),
                    )
                )
                score -= 22
        elif is_resort:
            res_offenders = [
                it for it in items
                if _has_any(_item_text(it), ("tuxedo", "tailcoat", "wool overcoat", "overcoat", "parka", "heavy wool", "necktie", "stiletto", "מעיל צמר", "פארקה", "טוקסידו", "עניבה"))
            ]
            if res_offenders:
                issues.append(
                    _build_issue(
                        code="event_dresscode_mismatch",
                        severity="high",
                        rule_id="rule_occasion_resort_vacation",
                        title="Too Heavy/Formal for Resort Wear",
                        message="Heavy winter outerwear or rigid formal pieces conflict with airy resort attire.",
                        action="Swap to breathable linen, cotton gauze, relaxed tailoring, or woven resort accessories.",
                        affected_roles=[_norm_role(x) for x in res_offenders],
                        affected_item_ids=[str(x.get("id") or "") for x in res_offenders],
                        replacement_role=_norm_role(res_offenders[0]),
                    )
                )
                score -= 18
        else:
            occ_pos = re.sub(
                r"(?:לעולם\s+לא|אף\s+פעם\s+לא|ולא|לא|בלי|ללא|no|not|without|avoid|never)\s+[^,.;:!?\n]*?(?:מחויט(?:ים|ות)?|עסקי(?:ים|ות)?|פורמלי|tailored|formal|business)",
                " ",
                occ_low,
            )
            is_casual_everyday = any(
                w in occ_pos
                for w in ("casual", "everyday", "daily casual", "יומיומי", "יומיומית", "קז'ואל", "קז׳ואל", "קורקינט", "scooter", "bike", "אופניים")
            ) and not any(
                w in occ_pos
                for w in ("smart casual", "smart-casual", "business casual", "business", "formal", "office", "meeting", "interview", "wedding", "cocktail", "סמארט", "עסקי", "מחויט", "פגישה", "ראיון", "חתונה")
            )
            if is_casual_everyday:
                formal_offenders = [
                    it for it in items
                    if classify_garment_formality_tier(it) >= 4
                ]
                if formal_offenders:
                    issues.append(
                        _build_issue(
                            code="event_dresscode_mismatch",
                            severity="high",
                            rule_id="rule_men_dresscode_casual_weekend" if is_male else "rule_women_dresscode_casual_smart_casual",
                            title="Too Formal for Everyday Casual",
                            message="Tailored or business garments conflict with an everyday casual/commute request.",
                            action="Swap formal/business pieces for relaxed casual garments (jeans, chinos, tee, hoodie, windbreaker, or sneakers/boots).",
                            affected_roles=[_norm_role(x) for x in formal_offenders],
                            affected_item_ids=[str(x.get("id") or x.get("closet_item_id") or "") for x in formal_offenders],
                            replacement_role=_norm_role(formal_offenders[0]),
                        )
                    )
                    score -= 18

    # Personal modesty guard
    mod_level = str(user_profile.get("modesty_level") or "").lower().strip()
    if mod_level in ("conservative", "orthodox", "high", "modest"):
        mod_offenders = [
            it for it in items
            if _has_any(_item_text(it), ("bikini", "crop top", "tube top", "strapless", "mini skirt", "cutoffs", "sheer", "סטרפלס", "מיני", "חולצת בטן"))
            or (is_sleeveless_garment(it) and not outer_candidates)
        ]
        if mod_offenders:
            issues.append(
                _build_issue(
                    code="modesty_violation",
                    severity="critical",
                    rule_id="rule_cultural_modesty_conservative",
                    title="Modesty Profile Violation",
                    message="Outfit includes uncovered/revealing pieces conflicting with your modesty preference.",
                    action="Swap for modest covered cuts or layer with opaque outerwear.",
                    affected_roles=[_norm_role(m) for m in mod_offenders],
                    affected_item_ids=[str(m.get("id") or "") for m in mod_offenders],
                    replacement_role=_norm_role(mod_offenders[0]),
                )
            )
            score -= 35

    clamped_score = max(0, min(100, int(round(score))))
    has_blocking_issue = any(i["severity"] in ("critical", "high") for i in issues)
    is_pass = not has_blocking_issue and clamped_score >= 70

    suggested_replacements: dict[str, list[dict[str, Any]]] = {}
    if closet_items and issues:
        for iss in issues:
            reps = suggest_closet_replacements(
                iss,
                items,
                closet_items,
                user_profile=user_profile,
                weather=weather,
                location=location_str,
                occasion=occasion,
                calendar_events=calendar_events,
                current_issues=issues,
            )
            if reps:
                iss["suggested_replacements"] = reps
                bucket = suggested_replacements.setdefault(iss["code"], [])
                seen_rep_ids = {str(r.get("id") or r.get("closet_item_id") or "") for r in bucket}
                for r in reps:
                    rid = str(r.get("id") or r.get("closet_item_id") or "")
                    if rid and rid not in seen_rep_ids:
                        bucket.append(r)
                        seen_rep_ids.add(rid)

    has_weather = isinstance(weather, dict) and weather.get("temp_c") is not None
    has_event = bool(event_str) or (bool(occasion) and str(occasion).lower().strip() not in ("daily", "casual", "everyday", ""))
    has_location = bool(location_str)

    return {
        "harmony_score": clamped_score,
        "is_aesthetic_pass": is_pass,
        "issues": issues,
        "visual_conflicts": visual_conflicts,
        "active_rule_ids": active_rule_ids,
        "suggested_replacements": suggested_replacements,
        "wardrobe_gap_note": None,
        "metrics": _compute_evaluation_metrics(
            issues,
            clamped_score,
            has_weather=has_weather,
            has_event=has_event,
            has_location=has_location,
        ),
        "color_harmony": _compute_color_harmony_summary(items, issues),
    }


def _build_wardrobe_gap_note(issues: list[dict[str, Any]]) -> str | None:
    if not issues:
        return None
    top_issue = sorted(issues, key=lambda i: 0 if i["severity"] == "critical" else (1 if i["severity"] == "high" else 2))[0]
    return f"Limited closet match ({top_issue['title']}): {top_issue['action']}"


def repair_outfit_aesthetics(
    outfit_items: list[dict[str, Any]],
    candidate_closet: list[dict[str, Any]],
    *,
    user_profile: dict[str, Any] | None = None,
    weather: dict[str, Any] | None = None,
    location: str | None = None,
    occasion: str = "daily",
    calendar_events: list[dict[str, Any]] | None = None,
    recent_item_weights: dict[str, int] | None = None,
    filter_tags: list[str] | None = None,
    is_tags_filter: bool = False,
    user_description: str | None = None,
    locked_item_ids: set[str] | list[str] | None = None,
    max_passes: int = 4,
    require_zero_issues: bool = False,
    month: int | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Iteratively repair aesthetic/contextual violations using eligible closet garments."""
    _OPTIONAL_DROP_ROLES = {"accessory", "headwear", "glasses", "belt", "bag", "scarf", "necktie", "tie"}
    locked_set = {str(x) for x in (locked_item_ids or []) if x}
    _item_has_any_tag = None
    _canonical_dress_code = None
    violates_description_pairing = None
    if (is_tags_filter and filter_tags) or user_description:
        from app.services.garment_scoring import (
            _canonical_dress_code,
            _item_has_any_tag,
            violates_description_pairing,
        )

    user_profile = user_profile or {}
    recent_item_weights = recent_item_weights or {}
    event_str = " ".join(
        str(e.get("summary") or e.get("title") or "") + " " + str(e.get("description") or "")
        for e in (calendar_events or [])
        if isinstance(e, dict)
    ).strip()
    eligible_closet = filter_modesty_closet_items(
        filter_gender_closet_items(candidate_closet, user_profile.get("sex") or user_profile.get("gender")),
        user_profile.get("modesty_level"),
    )

    # Filter repair candidate pool by retrieved RAG negative-constraint axioms
    if event_str or occasion or user_description or weather or user_profile:
        try:
            from app.services.fashion_rules_rag import is_mourning_or_funeral_context
            from app.services.stylist_qa_engine import filter_candidate_closet_by_axioms

            repair_axioms = retrieve_fashion_axioms(
                user_profile=user_profile,
                weather=weather,
                occasion=f"{occasion or ''} {event_str}".strip(),
                user_text=user_description,
                top_k=8,
            )
            neg_axioms = [ax for ax in repair_axioms if getattr(ax, "negative_constraint", None)]
            if neg_axioms and eligible_closet:
                is_mourning_ctx = is_mourning_or_funeral_context(
                    f"{occasion or ''} {event_str} {user_description or ''}".strip()
                )
                compliant_closet, _purged = filter_candidate_closet_by_axioms(
                    eligible_closet,
                    neg_axioms,
                    user_profile=user_profile,
                )
                if compliant_closet or is_mourning_ctx:
                    eligible_closet = compliant_closet
        except Exception as rag_exc:  # noqa: BLE001
            logger.debug("Repair RAG pre-filter skipped: %s", rag_exc)

    if user_description and eligible_closet:
        try:
            from app.services.garment_scoring import filter_items_by_user_exclusions

            eligible_closet, _excl = filter_items_by_user_exclusions(eligible_closet, user_description)
        except Exception as exc:  # noqa: BLE001
            logger.debug("Repair user-exclusion pre-filter skipped: %s", exc)

    eligible_ids = {str(it.get("id") or "") for it in eligible_closet if it.get("id")}

    # Prune any ineligible items first if eligible replacements exist
    current: list[dict[str, Any]] = []
    for it in outfit_items:
        cid = str(it.get("closet_item_id") or it.get("id") or "")
        is_locked = bool(it.get("is_listing")) or (bool(cid) and cid in locked_set)
        if not is_locked and eligible_ids and cid and cid not in eligible_ids:
            role = _norm_role(it)
            rep = next((c for c in eligible_closet if _norm_role(c) == role), None)
            if rep:
                current.append({**rep, "role": role, "closet_item_id": rep["id"]})
                continue
        current.append(dict(it))

    needs_layering, repair_thermal = requires_thermal_layering(
        weather,
        occasion=occasion,
        user_text=event_str,
        month=month,
    )
    repair_is_rain = is_rainy_weather(weather)
    repair_season = repair_thermal.target_season if repair_thermal else None

    evaluation = evaluate_outfit_aesthetics(
        current,
        user_profile=user_profile,
        weather=weather,
        location=location,
        occasion=occasion,
        calendar_events=calendar_events,
    )

    def _rank_eval(trial_eval: dict[str, Any], rec_tier: int, unworn_pref: int, cand_wears: int) -> tuple:
        num_issues = len(trial_eval["issues"])
        if require_zero_issues:
            return (
                1 if num_issues == 0 else 0,
                1 if trial_eval["is_aesthetic_pass"] else 0,
                -num_issues,
                trial_eval["harmony_score"],
                rec_tier,
                unworn_pref,
                -cand_wears,
            )
        if trial_eval["is_aesthetic_pass"]:
            return (
                1,
                rec_tier,
                unworn_pref,
                -cand_wears,
                trial_eval["harmony_score"],
                -num_issues,
            )
        return (
            0,
            trial_eval["harmony_score"],
            rec_tier,
            unworn_pref,
            -cand_wears,
            -num_issues,
        )

    def _improves_eval(trial_eval: dict[str, Any]) -> bool:
        trial_issues = len(trial_eval["issues"])
        cur_issues = len(evaluation["issues"])
        if require_zero_issues:
            return (
                trial_issues < cur_issues
                or (trial_issues == cur_issues and trial_eval["harmony_score"] > evaluation["harmony_score"])
                or (not evaluation["is_aesthetic_pass"] and trial_eval["is_aesthetic_pass"])
            )
        return (
            trial_eval["is_aesthetic_pass"]
            or trial_eval["harmony_score"] > evaluation["harmony_score"]
            or trial_issues < cur_issues
        )

    for _ in range(max_passes):
        if (not evaluation["issues"]) if require_zero_issues else (evaluation["is_aesthetic_pass"] or not evaluation["issues"]):
            break

        improved = False
        sorted_issues = sorted(
            evaluation["issues"],
            key=lambda i: 0 if i["severity"] == "critical" else (1 if i["severity"] == "high" else 2),
        )

        for iss in sorted_issues:
            criteria = iss.get("suggested_replacement_criteria") or {}
            target_roles = [criteria["role"]] if criteria.get("role") else list(iss.get("affected_roles") or [])
            max_fit_rank = criteria.get("max_fit_rank")
            current_ids = {str(x.get("closet_item_id") or x.get("id") or "") for x in current}

            best_trial: list[dict[str, Any]] | None = None
            best_eval: dict[str, Any] | None = None
            best_rank_key: tuple = (-1,)

            affected_ids = {str(aid) for aid in (iss.get("affected_item_ids") or []) if aid}
            for role in target_roles:
                # Handle additive missing_base_layer even when no 'top' slot exists yet (e.g. locked outerwear blazer)
                if iss.get("code") == "missing_base_layer" and role == "top":
                    has_base = any(is_true_base_top(x) for x in current)
                    if not has_base:
                        base_cands = [
                            c for c in eligible_closet
                            if str(c.get("id") or "") and str(c.get("id") or "") not in current_ids and is_true_base_top(c)
                        ]
                        if base_cands:
                            for bc in base_cands[:12]:
                                bc_id = str(bc.get("id") or "")
                                added = list(current) + [{**bc, "role": "top", "closet_item_id": bc_id}]
                                if user_description and violates_description_pairing(added, user_description):
                                    continue
                                trial_eval = evaluate_outfit_aesthetics(
                                    added,
                                    user_profile=user_profile,
                                    weather=weather,
                                    location=location,
                                    occasion=occasion,
                                    calendar_events=calendar_events,
                                    closet_items=eligible_closet,
                                )
                                cand_wears = max(0, int(bc.get("wear_count") or 0))
                                rank_key = _rank_eval(trial_eval, 0, 0, cand_wears)
                                if _improves_eval(trial_eval) and rank_key > best_rank_key:
                                    best_rank_key = rank_key
                                    best_trial = added
                                    best_eval = trial_eval
                        if best_trial is not None:
                            continue

                target_idx = next(
                    (
                        idx for idx, x in enumerate(current)
                        if _norm_role(x) == role
                        and str(x.get("closet_item_id") or x.get("id") or "") in affected_ids
                    ),
                    None,
                )
                if target_idx is None:
                    target_idx = next((idx for idx, x in enumerate(current) if _norm_role(x) == role), None)
                if target_idx is None:
                    continue
                target_item = current[target_idx]
                target_cid = str(target_item.get("closet_item_id") or target_item.get("id") or "")
                is_target_locked = bool(target_item.get("is_listing")) or (bool(target_cid) and target_cid in locked_set)
                # Never replace a locked/listing garment in-place.
                if is_target_locked:
                    continue

                cur_violates_desc = bool(user_description and violates_description_pairing(current, user_description))
                cur_distinct_dcs = (
                    len({_canonical_dress_code(x) for x in current if _canonical_dress_code(x)})
                    if (_canonical_dress_code is not None and user_description)
                    else 0
                )
                for cand in eligible_closet:
                    cid = str(cand.get("id") or "")
                    if not cid or cid in current_ids:
                        continue
                    cand_eff_role = "outerwear" if is_outer_or_midlayer_garment(cand) else ("top" if is_true_base_top(cand) else _norm_role(cand))
                    if cand_eff_role != role and not (role == "top" and is_true_base_top(cand)):
                        continue
                    if role == "top" and not is_true_base_top(cand):
                        continue
                    if role == "outerwear" and not is_outer_or_midlayer_garment(cand) and not is_open_overshirt_midlayer_candidate(cand):
                        continue
                    if repair_thermal is not None and not is_item_seasonally_allowed(
                        cand,
                        repair_season,
                        repair_thermal,
                        is_rain=repair_is_rain,
                        is_shorts=is_shorts_garment(cand, role=cand_eff_role),
                    ):
                        continue
                    if is_tags_filter and filter_tags and not _item_has_any_tag(cand, filter_tags):
                        continue
                    if max_fit_rank is not None and classify_garment_fit(cand)["fit_rank"] > int(max_fit_rank):
                        continue

                    replaced = [
                        {**cand, "role": role, "closet_item_id": cid} if idx == target_idx else x
                        for idx, x in enumerate(current)
                    ]
                    if user_description and violates_description_pairing(replaced, user_description):
                        if not cur_violates_desc:
                            continue
                        if _canonical_dress_code is not None:
                            rep_distinct_dcs = len({_canonical_dress_code(x) for x in replaced if _canonical_dress_code(x)})
                            if rep_distinct_dcs > cur_distinct_dcs:
                                continue

                    trial_eval = evaluate_outfit_aesthetics(
                        replaced,
                        user_profile=user_profile,
                        weather=weather,
                        location=location,
                        occasion=occasion,
                        calendar_events=calendar_events,
                    )
                    days_ago = recent_item_weights.get(cid)
                    rec_tier = (
                        -2 if (days_ago is not None and days_ago <= 1)
                        else (-1 if days_ago is not None else 0)
                    )
                    cand_wears = max(0, int(cand.get("wear_count") or 0))
                    unworn_pref = 1 if (cand_wears == 0 and not cand.get("last_worn_at")) else 0
                    rank_key = _rank_eval(trial_eval, rec_tier, unworn_pref, cand_wears)
                    if _improves_eval(trial_eval) and rank_key > best_rank_key:
                        best_rank_key = rank_key
                        best_trial = replaced
                        best_eval = trial_eval

                # Evaluate dropping optional conflicting accessories (headwear/scarf/belt/glasses/bag/accessory)
                allow_drop_eval = (not best_trial) or (require_zero_issues and best_eval is not None and len(best_eval["issues"]) > 0)
                if allow_drop_eval and role in _OPTIONAL_DROP_ROLES and not is_target_locked:
                    dropped = [x for idx, x in enumerate(current) if idx != target_idx]
                    if len(dropped) >= 2:
                        drop_eval = evaluate_outfit_aesthetics(
                            dropped,
                            user_profile=user_profile,
                            weather=weather,
                            location=location,
                            occasion=occasion,
                            calendar_events=calendar_events,
                        )
                        drop_issues = len(drop_eval["issues"])
                        cur_issues = len(evaluation["issues"])
                        drop_improves = (
                            drop_issues < cur_issues
                            or (
                                drop_eval["harmony_score"] > evaluation["harmony_score"]
                                and drop_issues <= cur_issues
                                and (drop_eval["is_aesthetic_pass"] or not evaluation["is_aesthetic_pass"])
                            )
                        )
                        if drop_improves:
                            drop_rank = _rank_eval(drop_eval, 0, 0, 0)
                            if best_trial is None or drop_rank > best_rank_key:
                                best_rank_key = drop_rank
                                best_trial = dropped
                                best_eval = drop_eval

                # If optional outerwear itself causes the conflict (or redundant multi-layer outerwear), try dropping it
                outerwear_count = sum(1 for x in current if _norm_role(x) == "outerwear")
                can_drop_outerwear = (not needs_layering and iss["code"] in ("tight_over_loose_layering", "weather_thermal_mismatch", "near_miss_separates")) or (outerwear_count > 1)
                if (
                    allow_drop_eval
                    and role == "outerwear"
                    and not is_target_locked
                    and can_drop_outerwear
                ):
                    dropped = (
                        [x for idx, x in enumerate(current) if idx != target_idx]
                        if outerwear_count > 1
                        else [
                            x for x in current
                            if _norm_role(x) != "outerwear"
                            or bool(x.get("is_listing"))
                            or (str(x.get("closet_item_id") or x.get("id") or "") in locked_set)
                        ]
                    )
                    if len(dropped) < len(current) and len(dropped) >= 2:
                        drop_eval = evaluate_outfit_aesthetics(
                            dropped,
                            user_profile=user_profile,
                            weather=weather,
                            location=location,
                            occasion=occasion,
                            calendar_events=calendar_events,
                        )
                        drop_issues = len(drop_eval["issues"])
                        cur_issues = len(evaluation["issues"])
                        drop_improves = (
                            (outerwear_count > 1 and (
                                drop_issues < cur_issues
                                or (drop_eval["harmony_score"] > evaluation["harmony_score"] and drop_issues <= cur_issues and (drop_eval["is_aesthetic_pass"] or not evaluation["is_aesthetic_pass"]))
                            ))
                            or (outerwear_count <= 1 and drop_eval["harmony_score"] > evaluation["harmony_score"] and drop_issues <= cur_issues)
                        )
                        if drop_improves:
                            drop_rank = _rank_eval(drop_eval, 0, 0, 0)
                            if best_trial is None or drop_rank > best_rank_key:
                                best_rank_key = drop_rank
                                best_trial = dropped
                                best_eval = drop_eval

            if best_trial is not None and best_eval is not None:
                current = best_trial
                evaluation = best_eval
                improved = True
                break

        if not improved:
            break

    evaluation = evaluate_outfit_aesthetics(
        current,
        user_profile=user_profile,
        weather=weather,
        location=location,
        occasion=occasion,
        calendar_events=calendar_events,
        closet_items=eligible_closet,
    )
    if not evaluation["is_aesthetic_pass"] and evaluation["issues"]:
        evaluation["wardrobe_gap_note"] = _build_wardrobe_gap_note(evaluation["issues"])

    return current, evaluation
