"""Pure multilingual keyword matchers and profile signal extraction (ADR-0035).

Zero I/O, zero Mongo/LLM imports — testable directly with zero mocks.
"""

from __future__ import annotations

import re
from typing import Any

_FEMALE_GENDERS = frozenset({"female", "woman", "women", "f", "אישה", "נשים"})


_MALE_GENDERS = frozenset({"male", "man", "men", "m", "גבר", "גברים"})


_FEMALE_BODY_SHAPE_RULES: dict[str, str] = {
    "hourglass": "rule_women_shape_hourglass_waist",
    "pear": "rule_women_shape_pear_triangle_balance",
    "inverted_triangle": "rule_women_shape_inverted_triangle_balance",
    "apple": "rule_women_shape_apple_vertical_elongation",
    "rectangle": "rule_women_shape_rectangle_dimension",
}


_MALE_BODY_SHAPE_RULES: dict[str, str] = {
    "trapezoid": "rule_men_shape_trapezoid_athletic",
    "inverted_triangle": "rule_men_shape_inverted_triangle_muscular",
    "rectangle": "rule_men_shape_rectangle_slim",
    "triangle": "rule_men_shape_triangle_wider_hips",
    "oval": "rule_men_shape_oval_stocky",
}


_WOMEN_TOPIC_RULES: tuple[tuple[tuple[str, ...], str], ...] = (
    (("undergarment", "undergarments", "lingerie", "bra", "vpl", "panty", "sheer", "see-through", "see through", "white blouse", "white shirt", "white dress", "bodycon"), "rule_women_fit_undergarment_foundation"),
    (("tailor", "tailoring", "alteration", "alterations", "widest point", "does not fit", "doesn't fit", "bust", "hips"), "rule_women_fit_widest_point_tailoring"),
    (("shoulder seam", "bust gap", "gapping", "trouser rise", "inseam", "sleeve length", "fit check"), "rule_women_fit_structural_checkpoints"),
    (("comfort", "comfortable", "mobility", "all day", "all-day", "walking", "standing"), "rule_women_fit_mobility_comfort_check"),
    (("petite", "tall", "hemline", "hem length", "calf", "midi length", "proportions"), "rule_women_proportion_petite_tall_hemlines"),
    (("neckline", "v-neck", "v neck", "boat neck", "scoop neck", "turtleneck", "cowl", "sweetheart"), "rule_women_proportion_neckline_shoulder_geometry"),
    (("third piece", "3rd piece", "layering", "blazer", "cardigan", "vest"), "rule_women_style_third_piece_rule"),
    (("sandwich", "bookend", "bookending", "visual weight"), "rule_women_style_sandwich_bookending"),
    (("bold", "statement piece", "focal point", "focal piece", "one bold"), "rule_women_style_one_bold_focal"),
    (("three word", "three-word", "3 word", "3-word", "allison bornstein", "personal style"), "rule_women_style_three_word_method"),
    (("wrong shoe", "high-low", "high low", "sneakers with dress", "loafers with skirt"), "rule_women_style_wrong_shoe_theory"),
    (("french tuck", "half tuck", "tuck in", "sleeve push", "cuff", "untucked", "50/50"), "rule_women_style_micro_adjustments"),
    (("signature look", "signature uniform", "uniform", "repeat outfit", "repeating", "decision fatigue"), "rule_women_style_signature_uniform"),
    (("undertone", "skin tone", "warm tone", "cool tone", "olive skin", "near face", "near the face"), "rule_women_color_undertone_near_face"),
    (("contrast level", "high contrast", "low contrast", "hair color"), "rule_women_color_personal_contrast"),
    (("rule of three", "two neutrals", "2 neutrals", "accent color", "color palette"), "rule_women_color_rule_of_three"),
    (("print", "prints", "pattern", "patterns", "stripes", "floral", "polka"), "rule_women_pattern_strategic_placement"),
    (("hem to shoe", "hem-to-shoe", "wide-leg", "wide leg", "palazzo", "midi skirt", "knee-high boots", "ankle boots"), "rule_women_footwear_hem_pairing"),
    (("elongate legs", "longer legs", "pointed toe", "low vamp", "nude shoe", "nude heels", "ankle strap"), "rule_women_footwear_leg_elongation"),
    (("jewelry", "necklace", "earrings", "gold or silver", "metals", "hardware", "invisible thread", "scale"), "rule_women_accessories_scale_and_cohesion"),
    (("handbag", "bag", "purse", "clutch", "tote", "satchel", "crossbody", "strap"), "rule_women_accessories_structured_bag"),
    (("fabric", "fabrics", "silk", "cashmere", "wool", "linen", "polyester", "drape", "quality", "cost per wear"), "rule_women_fabric_natural_drape_quality"),
    (("steam", "steaming", "iron", "wrinkle", "pilling", "lint", "grooming", "shoe care", "polish"), "rule_women_grooming_garment_condition"),
    (("slip dress", "tights", "layer a dress", "skirt in winter", "skirt in fall", "autumn"), "rule_women_layering_transitional_dresses"),
)


_MEN_TOPIC_RULES: tuple[tuple[tuple[str, ...], str], ...] = (
    (("fit", "tailor", "tailoring", "alteration", "mtm", "bespoke", "custom suit"), "rule_men_fit_over_brand_golden_rule"),
    (("dress shirt", "shirt fit", "collar", "cuff", "cuffs", "untucked", "shirt tail", "armhole"), "rule_men_fit_dress_shirt_checklist"),
    (("jacket", "blazer", "suit jacket", "button", "double-breasted", "double breasted", "collar gap", "lapel", "vents"), "rule_men_fit_jacket_buttoning_checkpoints"),
    (("trouser", "trousers", "pants", "chinos", "jeans", "rise", "break", "no break", "taper", "pinch test", "hem"), "rule_men_fit_trouser_rise_taper_break"),
    (("t-shirt", "tshirt", "tee", "polo", "stretch", "elastane", "bicep"), "rule_men_fit_casual_tees_knits_stretch"),
    (("capsule", "neutral", "neutrals", "3:1", "interchangeable", "basics", "staples"), "rule_men_style_neutral_capsule_3_to_1"),
    (("casual upgrade", "dark denim", "minimalist sneakers", "ocbd", "graphic tee", "hoodie"), "rule_men_style_casual_elevation_ladder"),
    (("odd jacket", "separates", "sport coat", "sportcoat", "blazer with chinos", "orphaned suit"), "rule_men_style_odd_jacket_separates_contrast"),
    (("layering", "layer", "cardigan", "overshirt", "overcoat", "canadian tuxedo", "puffer"), "rule_men_style_layering_hierarchy"),
    (("uniform", "rule of seven", "investment", "fake sale", "budget", "cost per wear"), "rule_men_style_signature_uniform_investment"),
    (("first suit", "navy suit", "charcoal suit", "black suit", "fluorescent"), "rule_men_color_first_suit_hierarchy"),
    (("complexion", "contrast level", "flusser", "high contrast", "low contrast", "blond", "bald"), "rule_men_color_complexion_contrast"),
    (("shoe color", "shoes with", "charcoal", "navy", "brown suit", "oxblood", "burgundy", "near-miss"), "rule_men_color_suit_to_shoe_darkness"),
    (("necktie", "neckties", "silk tie", "tie knot", "pocket square", "socks", "otc", "over-the-calf"), "rule_men_color_tie_pocket_square_socks"),
    (("tie width", "lapel width", "pattern", "stripes", "plaid", "check", "dimple", "tie length"), "rule_men_proportion_tie_lapel_pattern_scale"),
    (("halo effect", "seven deadly", "deadly sins", "respect", "authority", "overdress"), "rule_men_psychology_halo_seven_sins"),
    (("oxford", "oxfords", "derby", "derbies", "blucher", "loafer", "loafers", "chelsea", "brogue", "wingtip", "monk", "chukka", "dress shoes", "shoe ladder"), "rule_men_footwear_formality_ladder"),
    (("belt", "belts", "braces", "suspenders", "watch strap", "metal", "buckle"), "rule_men_accessories_belt_leather_metal_sync"),
    (("watch", "watches", "timepiece", "wrist", "mm", "diver", "chronograph"), "rule_men_accessories_watch_scale_formality"),
    (("jewelry", "ring", "rings", "bracelet", "cufflinks", "tie clip", "tie bar", "necklace", "chain"), "rule_men_accessories_jewelry_restraint"),
    (("hat", "hats", "fedora", "homburg", "porkpie", "panama", "sunglasses", "briefcase", "backpack"), "rule_men_accessories_hats_sunglasses_bags"),
    (("hot weather", "summer", "linen", "fresco", "seersucker", "guayabera", "shorts", "undershirt", "sweat"), "rule_men_weather_hot_breathable_tailoring"),
    (("maintenance", "shoe tree", "shoe trees", "polish", "spit shine", "road salt", "hanger", "dry clean", "iron", "steam"), "rule_men_maintenance_garment_shoe_care"),
    (("hair", "haircut", "beard", "stubble", "shave", "shaving", "grooming", "skincare", "cologne", "fragrance"), "rule_men_grooming_hair_beard_skin_finish"),
)


_CJK_NO_SPACE_RE = re.compile(r"[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f\uac00-\ud7af]")


_HEBREW_RE = re.compile(r"[\u0590-\u05ff]")


_ARABIC_RE = re.compile(r"[\u0600-\u06ff]")


MOURNING_FUNERAL_TERMS_13L: tuple[str, ...] = (
    # EN
    "shiva", "sitting shiva", "mourning", "funeral", "condolence", "condolences", "bereavement", "memorial service", "eulogy",
    # HE (explicit mourning phrases; never bare 'אבל' or place name 'משמר השבעה')
    "ניחום אבלים", "בית אבלים", "אבלים", "יושב שבעה", "יושבת שבעה", "יושבים שבעה",
    "ביקור שבעה", "לביקור שבעה", "לשבעה", "בשבעה", "לבוש שבעה", "בגדי שבעה",
    "לוויה", "הלוויה", "אזכרה", "יום אבל", "ימי אבל", "טקס אבל", "בגדי אבל", "לבוש אבל",
    # AR
    "عزاء", "جنازة", "مأتم", "تشييع", "حداد", "واجب العزاء", "بيت عزاء", "تعزية",
    # ES
    "entierro", "sepelio", "velorio", "velatorio", "duelo", "luto", "pésame", "condolencias",
    # FR
    "funérailles", "obsèques", "enterrement", "deuil", "condoléances", "veillée funèbre",
    # DE
    "beerdigung", "begräbnis", "trauerfeier", "trauer", "trauerkleidung", "beileid", "kondolenz",
    # IT
    "funerale", "esequie", "lutto", "cordoglio", "condoglianze", "camera ardente",
    # PT
    "velório", "enterro", "sepultamento", "pêsames", "condolências",
    # NL
    "begrafenis", "uitvaart", "crematie", "rouw", "rouwkleding", "condoleance", "gecondoleerd",
    # RU
    "похороны", "траур", "панихида", "прощание", "соболезнования", "поминки",
    # ZH
    "葬礼", "丧礼", "追悼会", "吊唁", "守丧", "丧服", "殡仪馆",
    # JA
    "お葬式", "葬儀", "告別式", "お通夜", "通夜", "法事", "喪服", "弔問",
    # HI
    "अंतिम संस्कार", "अंत्येष्टि", "शोक सभा", "श्रद्धांजलि", "मातम", "जनाज़ा",
)


def _has_keyword(text: str, keywords: tuple[str, ...]) -> bool:
    """Match keywords with Unicode word-boundary safety across all 13 DressApp languages."""
    if not text:
        return False
    t = text.lower()
    for kw in keywords:
        k = kw.lower().strip()
        if not k:
            continue
        if _CJK_NO_SPACE_RE.search(k):
            if k in t:
                return True
            continue
        esc = re.escape(k)
        # Allow standard single-letter Hebrew/Arabic proclitic prepositions on unambiguous >=4-char nouns
        if _HEBREW_RE.search(k) and " " not in k and len(k) >= 4:
            pat = rf"(?<!\w)(?:[בלהמכ]|ו[בלהמכ])?{esc}(?!\w)"
        elif _ARABIC_RE.search(k) and " " not in k and len(k) >= 3:
            pat = rf"(?<!\w)(?:ال|بال|لل|وال|فال)?{esc}(?!\w)"
        else:
            pat = rf"(?<!\w){esc}(?!\w)"
        if re.search(pat, t, flags=re.UNICODE):
            return True
    return False


def is_mourning_or_funeral_context(text: str | None) -> bool:
    """Return True when text indicates mourning, Shiva, funeral, or condolence across all 13 languages."""
    if not text:
        return False
    t = text.lower().strip()
    if t == "שבעה":
        return True
    # Scrub Israeli town name 'משמר השבעה' (Mishmar HaShiva) so it never false-triggers mourning rules
    t_clean = t.replace("משמר השבעה", " ").replace("באר שבע", " ")
    return _has_keyword(t_clean, MOURNING_FUNERAL_TERMS_13L)


def _extract_user_profile_signals(
    user_profile: dict[str, Any],
    text_corpus: str,
) -> dict[str, Any]:
    """Extract normalized gender, body shape, height tier, undertone, contrast, and face shape."""
    gen_norm = str(user_profile.get("sex") or user_profile.get("gender") or "").lower().strip()
    is_female = gen_norm in _FEMALE_GENDERS
    is_male = gen_norm in _MALE_GENDERS

    bm = user_profile.get("body_measurements")
    bm_dict = bm if isinstance(bm, dict) else {}
    sp = user_profile.get("style_profile")
    sp_dict = sp if isinstance(sp, dict) else {}

    body_notes = str(sp_dict.get("body_notes") or user_profile.get("body_notes") or "").lower()
    shape_blob = " ".join(
        str(v)
        for v in (
            user_profile.get("body_shape"),
            user_profile.get("body_type"),
            bm_dict.get("body_shape"),
            bm_dict.get("body_type"),
            body_notes,
            text_corpus,
        )
        if v
    ).lower()

    body_shape: str | None = None
    if is_female:
        if _has_keyword(shape_blob, ("inverted_triangle", "inverted triangle", "broad shoulders", "משולש הפוך")):
            body_shape = "inverted_triangle"
        elif _has_keyword(shape_blob, ("hourglass", "שעון חול")):
            body_shape = "hourglass"
        elif _has_keyword(shape_blob, ("pear", "triangle", "אגס")):
            body_shape = "pear"
        elif _has_keyword(shape_blob, ("apple", "round", "oval", "תפוח")):
            body_shape = "apple"
        elif _has_keyword(shape_blob, ("rectangle", "straight", "athletic", "מלבן")):
            body_shape = "rectangle"
    elif is_male:
        if _has_keyword(shape_blob, ("inverted_triangle", "inverted triangle", "broad shoulders", "broad chest", "muscular", "משולש הפוך")):
            body_shape = "inverted_triangle"
        elif _has_keyword(shape_blob, ("trapezoid", "athletic", "טרפז")):
            body_shape = "trapezoid"
        elif _has_keyword(shape_blob, ("rectangle", "slim", "thin", "skinny", "מלבן")):
            body_shape = "rectangle"
        elif _has_keyword(shape_blob, ("triangle", "pear", "wider hips", "משולש")):
            body_shape = "triangle"
        elif _has_keyword(shape_blob, ("oval", "stocky", "big and tall", "big & tall", "large build", "round")):
            body_shape = "oval"

    height_tier: str | None = str(
        user_profile.get("height_tier") or bm_dict.get("height_tier") or ""
    ).lower().strip() or None
    if not height_tier:
        raw_h_cm = user_profile.get("height_cm") or bm_dict.get("height_cm")
        if raw_h_cm is None:
            raw_h_in = user_profile.get("height_in") or bm_dict.get("height_in")
            if raw_h_in is not None:
                try:
                    raw_h_cm = float(raw_h_in) * 2.54
                except (TypeError, ValueError):
                    raw_h_cm = None
        if raw_h_cm is not None:
            try:
                h_cm = float(raw_h_cm)
                if is_female:
                    if h_cm <= 162.5:
                        height_tier = "petite"
                    elif h_cm >= 173.0:
                        height_tier = "tall"
                elif is_male:
                    if h_cm <= 173.0:
                        height_tier = "short"
                    elif h_cm >= 190.5:
                        height_tier = "tall"
            except (TypeError, ValueError):
                pass

    if not height_tier:
        height_blob = f"{body_notes} {text_corpus}"
        if is_female:
            if _has_keyword(height_blob, ("petite", "פטיט", "נמוכה")):
                height_tier = "petite"
            elif _has_keyword(height_blob, ("tall", "גבוהה")):
                height_tier = "tall"
        elif is_male:
            if _has_keyword(height_blob, ("short man", "short men", "short guy", "short frame", "petite", "נמוך")) or (
                body_notes and _has_keyword(body_notes, ("short",))
            ):
                height_tier = "short"
            elif _has_keyword(height_blob, ("tall", "גבוה")):
                height_tier = "tall"

    undertone = str(
        user_profile.get("undertone") or bm_dict.get("undertone") or user_profile.get("skin_undertone") or ""
    ).lower().strip() or None
    if not undertone and _has_keyword(f"{body_notes} {text_corpus}", ("warm undertone", "cool undertone", "olive undertone", "neutral undertone", "skin undertone")):
        undertone = "detected"

    contrast_level = str(
        user_profile.get("contrast_level") or bm_dict.get("contrast_level") or ""
    ).lower().strip() or None
    if not contrast_level and _has_keyword(f"{body_notes} {text_corpus}", ("high contrast", "low contrast", "medium contrast", "contrast level")):
        contrast_level = "detected"

    face_shape = str(
        user_profile.get("face_shape") or bm_dict.get("face_shape") or ""
    ).lower().strip() or None
    if not face_shape and _has_keyword(
        f"{body_notes} {text_corpus}",
        ("round face", "square face", "oval face", "long face", "oblong face", "heart face", "diamond face", "face shape"),
    ):
        face_shape = "detected"

    has_style_words = bool(
        user_profile.get("style_words")
        or sp_dict.get("style_words")
        or _has_keyword(text_corpus, ("three word", "three-word", "3 word", "3-word"))
    )

    return {
        "is_female": is_female,
        "is_male": is_male,
        "body_shape": body_shape,
        "height_tier": height_tier,
        "undertone": undertone,
        "contrast_level": contrast_level,
        "face_shape": face_shape,
        "has_style_words": has_style_words,
    }

