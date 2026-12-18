"""Fashion Rules Knowledge Base & Lightweight RAG Retrieval Engine.

Loads canonical styling axioms into memory and dynamically retrieves the
top 3-5 relevant ground-truth rules for any styling turn based on:
1. Hard environmental/climate constraints (temperature, rain, snow).
2. Hard cultural/modesty constraints (conservative, orthodox, modest).
3. Event dress code & occasion formality.
4. Closet color palette & texture harmony matching.

Keeps total injected prompt tokens under 150 tokens so on-premises
CPU models (Qwen2.5-VL-3B-Instruct) remain sub-20s in inference latency.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path
import re
from typing import Any


from app.models.fashion_rule import FashionRule

logger = logging.getLogger(__name__)

_RULES_CACHE: list[FashionRule] = []
_RULES_BY_ID: dict[str, FashionRule] = {}


def _load_rules_from_seed() -> list[FashionRule]:
    """Load canonical rules from the seed JSON file."""
    seed_path = Path(__file__).resolve().parent.parent / "data" / "fashion_rules_seed.json"
    if not seed_path.exists():
        logger.warning("Fashion rules seed file not found at %s", seed_path)
        return []

    try:
        with open(seed_path, "r", encoding="utf-8") as f:
            raw_data = json.load(f)
        rules = [FashionRule.model_validate(r) for r in raw_data]
        logger.info("Loaded %d canonical fashion rules from seed", len(rules))
        return rules
    except Exception as exc:
        logger.error("Failed to parse fashion rules seed: %s", exc)
        return []


def initialize_rules_cache() -> None:
    """Initialize in-memory cache of fashion rules."""
    global _RULES_CACHE, _RULES_BY_ID
    if _RULES_CACHE:
        return
    _RULES_CACHE = _load_rules_from_seed()
    _RULES_BY_ID = {r.id: r for r in _RULES_CACHE}


async def sync_rules_to_db(db: Any) -> None:
    """Ensure fashion rules collection in MongoDB is seeded and indexed."""
    global _RULES_CACHE, _RULES_BY_ID
    initialize_rules_cache()
    if db is None or not _RULES_CACHE:
        return

    try:
        # Upsert seed rules so new canonical rules are always seeded into MongoDB
        for r in _RULES_CACHE:
            await db.fashion_rules.update_one(
                {"id": r.id},
                {"$set": r.model_dump()},
                upsert=True,
            )

        # Refresh local cache with all rules in the database (seed + admin updates)
        cursor = db.fashion_rules.find({})
        db_rules = []
        async for doc in cursor:
            doc.pop("_id", None)
            db_rules.append(FashionRule.model_validate(doc))
        if db_rules:
            _RULES_CACHE = db_rules
            _RULES_BY_ID = {r.id: r for r in _RULES_CACHE}
    except Exception as exc:
        logger.warning("Could not sync fashion rules with MongoDB: %s", exc)


def get_all_rules() -> list[FashionRule]:
    """Return all cached rules."""
    if not _RULES_CACHE:
        initialize_rules_cache()
    return list(_RULES_CACHE)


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

# Multilingual mourning / funeral / condolence lexicon across all 13 DressApp languages
# (EN, HE, AR, ES, FR, DE, IT, PT, NL, RU, ZH, JA, HI).
# Avoids ambiguous everyday Hebrew words like bare 'אבל' ('but') or 'משמר השבעה' (town name).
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


def retrieve_fashion_axioms(
    *,
    user_profile: dict[str, Any] | None = None,
    weather: dict[str, Any] | None = None,
    occasion: str | None = None,
    user_text: str | None = None,
    closet_summary: list[dict[str, Any]] | None = None,
    top_k: int = 4,
) -> list[FashionRule]:
    """Dynamically retrieve top-k most relevant fashion rules for this turn."""
    if not _RULES_CACHE:
        initialize_rules_cache()

    user_profile = user_profile or {}
    weather = weather or {}
    text_corpus = f"{occasion or ''} {user_text or ''}".lower()
    signals = _extract_user_profile_signals(user_profile, text_corpus)
    is_female = signals["is_female"]
    is_male = signals["is_male"]

    selected: list[FashionRule] = []
    selected_ids: set[str] = set()

    def add_rule(r_id: str) -> None:
        if is_female and r_id.startswith("rule_men_"):
            return
        if is_male and r_id.startswith("rule_women_"):
            return
        if r_id in _RULES_BY_ID and r_id not in selected_ids and len(selected) < top_k:
            selected.append(_RULES_BY_ID[r_id])
            selected_ids.add(r_id)

    # -------------------------------------------------------------
    # 1. Hard Cultural & Modesty Constraints (Highest Priority = 10)
    # -------------------------------------------------------------
    modesty_level = str(user_profile.get("modesty_level") or "").lower().strip()
    if modesty_level in ("conservative", "orthodox", "high", "modest") or _has_keyword(
        text_corpus,
        (
            "tzniut", "modest", "modesty", "צניעות", "לבוש צנוע", "חרדי", "חרדית", "דתי", "דתייה",
            "محجبة", "محتشم", "لباس محتشم", "recatado", "modesto", "tenue modeste", "bescheiden",
            "abbigliamento sobrio", "скромная одежда", "保守穿搭", "控えめな服装", "शालीन पहनावा",
        ),
    ):
        add_rule("rule_cultural_modesty_conservative")
        add_rule("rule_cultural_jewish_tzniut")

    # Mourning, Shiva & Funerals (All 13 DressApp languages)
    if is_mourning_or_funeral_context(text_corpus):
        if _has_keyword(text_corpus, ("chinese funeral", "japanese funeral", "korean funeral", "葬礼", "丧礼", "お葬式", "葬儀", "告別式", "お通夜", "장례식")):
            add_rule("rule_cultural_east_asian_funeral")
        elif _has_keyword(text_corpus, ("hindu funeral", "antyeshti", "cremation", "अंतिम_संस्कार", "अंतिम संस्कार", "अंत्येष्टि", "shraddh")):
            add_rule("rule_cultural_hindu_antyeshti")
        else:
            add_rule("rule_cultural_mourning_shiva")

    # Hindu Funerals (Antyeshti)
    if _has_keyword(text_corpus, ("antyeshti", "अंतिम_संस्कार", "अंतिम संस्कार", "अंत्येष्टि", "hindu funeral", "cremation")):
        add_rule("rule_cultural_hindu_antyeshti")

    # Hindu Weddings & Diwali
    if _has_keyword(text_corpus, ("hindu wedding", "vivaha", "विवाह", "sangeet", "baraat", "diwali", "दिवाली", "shaadi", "शादी")):
        add_rule("rule_cultural_hindu_vivaha")

    # Islamic Friday Prayer & Mosque (All 13 languages)
    if _has_keyword(text_corpus, (
        "jumuah", "mosque", "masjid", "friday prayer", "islamic prayer", "salah", "salat", "namaz", "ramadan",
        "جمعة", "مسجد", "صلاة الجمعة", "صلاة", "رمضان",
        "מסגד", "תפילת יום שישי", "תפילה במסגד", "רמדאן", "ג'ומעה",
        "mezquita", "mosquée", "moschee", "moschea", "mesquita", "moskee",
        "мечеть", "пятничная молитва", "рамадан", "清真寺", "主麻", "斋月", "モスク", "金曜礼拝", "ラマダン", "मस्जिद", "नमाज़", "रमज़ान"
    )):
        add_rule("rule_cultural_islamic_jumuah")

    # Jewish Shabbat & Holidays (word-boundary safe: never matches 'חג' inside 'חגורה' belt!)
    if _has_keyword(text_corpus, (
        "shabbat", "shabbos", "שבת", "ערב שבת", "yom tov", "יום טוב", "ערב חג", "ארוחת חג",
        "קידוש", "פסח", "ראש השנה", "סוכות", "שבועות",
        "sabbat", "chabbat", "שבת שלום", "шаббат", "安息日", "シャバット", "शब्बात"
    )):
        add_rule("rule_cultural_jewish_shabbat")

    # East Asian Funerals
    if _has_keyword(text_corpus, ("chinese funeral", "japanese funeral", "korean funeral", "葬礼", "丧礼", "お葬式", "葬儀", "告別式", "お通夜", "장례식")):
        add_rule("rule_cultural_east_asian_funeral")

    # East Asian Weddings
    if _has_keyword(text_corpus, ("chinese wedding", "japanese wedding", "korean wedding", "婚礼", "喜酒", "結婚式", "披露宴", "결혼식")):
        add_rule("rule_cultural_east_asian_wedding")

    # Western Ceremonies & Weddings (All 13 languages)
    if _has_keyword(text_corpus, (
        "wedding", "חתונה", "חופה", "זفاف", "عرس", "boda", "mariage", "hochzeit", "matrimonio",
        "casamento", "bruiloft", "huwelijk", "свадьба", "ceremony", "sacred",
    )) and not _has_keyword(text_corpus, ("hindu wedding", "chinese wedding", "japanese wedding", "korean wedding", "vivaha", "婚礼", "結婚式", "결혼식")):
        add_rule("rule_cultural_ceremony_etiquette")

    # Black Tie & Formal Galas (All 13 languages)
    if _has_keyword(text_corpus, (
        "black tie", "black-tie", "gala", "opera", "tuxedo", "טוקסידו", "ערב חגיגי", "גאלה",
        "charity ball", "white tie", "חליפת ערב", "بدلة سهرة", "حفل غالا", "etiqueta", "esmoquin",
        "tenue de gala", "abendgala", "serata di gala", "гала", "смокинг", "晚宴", "黑领结", "ガラ", "タキシード", "गाला"
    )) and not _has_keyword(
        text_corpus, ("black tie optional", "creative black tie")
    ):
        add_rule("rule_cultural_western_black_tie")

    # Christian Church, Mass & Holy Land Sanctuaries (All 13 languages; word-boundary safe against 'massage'/'massive')
    if _has_keyword(text_corpus, (
        "church", "mass", "bethlehem", "cathedral", "vatican", "basilica",
        "sunday mass", "midnight mass", "holy sepulchre", "nativity",
        "כנסייה", "כנסיית", "מיסה", "בית לחם", "כנסיית המולד", "כנסיית הקבר",
        "كنيسة", "قداس", "بيت لحم",
        "iglesia", "misa", "catedral", "église", "messe", "cathédrale",
        "kirche", "gottesdienst", "kathedrale", "chiesa", "messa", "cattedrale",
        "igreja", "missa", "kerk", "kerkbezoek", "церковь", "собор", "богослужение",
        "教堂", "弥撒", "教会", "ミサ", "चर्च", "गिरजाघर"
    )):
        add_rule("rule_cultural_christian_church_mass")

    # Vatican & Papal Audience Protocol
    if _has_keyword(text_corpus, (
        "vatican", "papal", "pope", "holy see", "mantilla", "privilege du blanc", "apostolic palace",
        "וותיקן", "פגישה עם האפיפיור", "האפיפיור", "الفاتيكان", "لقاء البابا", "vaticano", "audiencia papal",
        "vatikan", "ватикан", "梵蒂冈", "バチカン", "वेटिकन"
    )):
        add_rule("rule_cultural_vatican_papal_audience")

    # Eastern Orthodox & Coptic Sanctuary
    if _has_keyword(text_corpus, (
        "eastern orthodox", "orthodox church", "coptic", "greek orthodox", "russian orthodox", "monastery", "mount athos",
        "קופטית", "כנסייה אורתודוקסית", "מנזר", "كنيسة أرثوذكسية", "قبطية", "دير",
        "православный храм", "монастырь"
    )):
        add_rule("rule_cultural_christian_eastern_orthodox")

    # Western White Tie Protocol (word-boundary safe against 'fraction')
    if _has_keyword(text_corpus, (
        "white tie", "white-tie", "cravate blanche", "tailcoat", "state banquet", "nobel prize",
        "וויט טאי", "עניבה לבנה", "סעודת מדינה", "ربطة عنق بيضاء", "frac", "frack", "фрак"
    )):
        add_rule("rule_cultural_western_white_tie")

    # Synagogue & Kotel Prayer Etiquette (All 13 languages)
    if _has_keyword(text_corpus, (
        "synagogue", "beit knesset", "shul", "kotel", "western wall", "tallit", "kippah",
        "בית כנסת", "כותל", "תפילה בבית כנסת", "שחרית", "מנחה", "ערבית", "כיפה", "טלית", "كنيس",
        "sinagoga", "synagoge", "синагога", "犹太教堂", "シナゴーグ", "सिनागॉग"
    )):
        add_rule("rule_cultural_jewish_synagogue_prayer")

    # Brit Milah & Jewish Simchas
    if _has_keyword(text_corpus, (
        "brit milah", "bris", "simchat bat", "pidyon haben", "baby naming", "bar mitzvah", "bat mitzvah",
        "ברית מילה", "לברית", "שמחת בת", "פדיון הבן", "בר מצווה", "בת מצווה", "שמחה משפחתית"
    )):
        add_rule("rule_cultural_jewish_brit_milah_simcha")

    # Tisha B'Av & Yom Kippur Non-Leather Fast
    if _has_keyword(text_corpus, (
        "tisha b'av", "tisha bav", "yom kippur", "neilat hasandal",
        "תשעה באב", "יום כיפור", "יום הכיפורים", "איסור נעילת הסנדל", "נעלי בד",
        "йом кипур", "赎罪日", "ヨム・キプール", "योम किप्पुर"
    )):
        add_rule("rule_cultural_jewish_tisha_bav_fast")

    # Islamic Hajj & Umrah Pilgrimage (Ihram)
    if _has_keyword(text_corpus, (
        "ihram", "hajj", "umrah", "makkah", "pilgrimage", "tawaf",
        "حج", "عمرة", "إحرام", "مكة المكرمة", "المسجد الحرام", "איחראם", "חאג'", "עומרה",
        "хадж", "умра", "朝觐", "ハッジ", "हज", "उमराह"
    )):
        add_rule("rule_cultural_islamic_hajj_umrah_ihram")

    # Islamic Eid al-Fitr & Eid al-Adha (word-boundary safe: never matches German 'Kleid'!)
    if _has_keyword(text_corpus, (
        "eid", "eid al-fitr", "eid al-adha", "eid mubarak",
        "عيد الفطر", "عيد الأضحى", "ملابس العيد", "עיד אל פיטר", "עיד אל אדחא",
        "ураза-байрам", "курбан-байрам", "开斋节", "古尔邦节", "イード", "ईद"
    )):
        add_rule("rule_cultural_islamic_eid_festive")

    # Arabian Gulf Bisht & Formal Protocol
    if any(w in text_corpus for w in (
        "bisht", "kandura", "dishdasha", "shemagh", "ghutra", "agal",
        "بشت", "كندورة", "شماغ", "عقال", "دשדאשה", "خليجي", "בישט", "ת'וב"
    )):
        add_rule("rule_cultural_islamic_regional_gulf_bisht")

    # Arabian Thobe, Kandura & Dishdasha
    if any(w in text_corpus for w in (
        "thobe", "thawb", "kandura", "dishdasha", "ثوب", "كندورة", "דשדאשה", "ת'וב", "קנדורה"
    )):
        add_rule("rule_cultural_thobe_kandura_etiquette")

    # Abaya, Sheila Layering & Abaya vs. Maxi Dress Distinction
    if any(w in text_corpus for w in (
        "abaya", "sheila", "hijab", "maxi dress", "abaya vs maxi", "islamic",
        "عباية", "عبايه", "حجاب", "עבאיה", "שילה", "חיג'אב", "חג'אב", "שמלת מקסי"
    )):
        add_rule("rule_cultural_abaya_modest_layering")
        add_rule("rule_cultural_abaya_vs_maxi_dress_distinction")

    # Egyptian & Levantine Galabiya Protocol
    if any(w in text_corpus for w in (
        "galabiya", "jalabiya", "galabeya", "جلابية", "جلابيه", "ג'לביה", "גלבייה"
    )):
        add_rule("rule_cultural_galabiya_etiquette")

    # South Asian Kurta & Sherwani Formal Pairing
    if any(w in text_corpus for w in (
        "kurta", "sherwani", "churidar", "nehru jacket", "bandhgala", "achkan",
        "कुर्ता", "शेरवानी", "קורטה", "שרוואני", "mojari", "jutti"
    )):
        add_rule("rule_cultural_kurta_sherwani_pairing")

    # Kaftan vs. Kurta, Hybrid Kaftan Kurta & Kurti Styling Distinctions
    if any(w in text_corpus for w in (
        "kaftan", "caftan", "kaftan vs kurta", "kurta vs kaftan", "batwing",
        "قفطان", "כפתן", "काफ्तान", "kaftan kurta", "suit kaftan", "kaftan set"
    )):
        add_rule("rule_cultural_kaftan_vs_kurta_distinction")
        add_rule("rule_cultural_kaftan_kurta_hybrid")

    if any(w in text_corpus for w in (
        "kurti", "kurta vs kurti", "kurti vs kurta", "nehru collar", "mandarin collar",
        "anarkali", "angrakha", "कुर्ती", "קורטי", "كورتي"
    )):
        add_rule("rule_cultural_kurta_vs_kurti_styling")

    # Traditional Saree & Lehenga Choli Ensemble
    if any(w in text_corpus for w in (
        "sari", "saree", "lehenga", "lehenga choli", "choli", "dupatta",
        "साड़ी", "लहंगा", "סארי", "להנגה", "kanjeevaram", "banarasi"
    )):
        add_rule("rule_cultural_sari_lehenga_ensemble")

    # North African Djellaba & Babouche
    if any(w in text_corpus for w in (
        "djellaba", "takchita", "babouche", "belgha", "moroccan kaftan", "morocco", "maghreb",
        "جلابة", "قفطان مغربي", "تكشيطة", "بلغة", "ג'לאביה", "כפתן מרוקאי"
    )):
        add_rule("rule_cultural_islamic_regional_maghreb_djellaba")

    # Southeast Asian Batik & Baju Melayu
    if any(w in text_corpus for w in (
        "batik", "baju melayu", "baju kurung", "songkok", "kain samping", "kebaya", "indonesia", "malaysia",
        "باتيك", "باجو ملايو", "באטיק", "אינדונזיה"
    )):
        add_rule("rule_cultural_islamic_regional_se_asia_batik")

    # Hindu Temple Darshan & Non-Leather Sanctum (All 13 languages)
    if _has_keyword(text_corpus, (
        "temple darshan", "darshan", "puja", "mandir", "hindu temple", "no leather",
        "मंदिर", "दर्शन", "पूजा", "מקדש הינדי", "פוג'ה", "דארשאן",
        "معبد هندوسي", "templo hindú", "temple hindou", "hindu-tempel", "tempio indù", "индуистский храм", "印度教寺庙", "ヒンドゥー教寺院"
    )):
        add_rule("rule_cultural_hindu_temple_darshan")

    # South Indian Kerala Temple (Mundu)
    if _has_keyword(text_corpus, (
        "kerala temple", "mundu", "veshti", "kasavu", "set mundu", "guruvayur", "padmanabhaswamy",
        "കേരളം", "മുണ്ട്", "ക്ഷേത്രം", "मुंडू", "מונדו", "דרום הודו"
    )):
        add_rule("rule_cultural_hindu_kerala_mundu")

    # Buddhist Temple Etiquette & Saffron Taboo (word-boundary safe against 'water'/'watch')
    if _has_keyword(text_corpus, (
        "buddhist temple", "wat", "theravada", "mahayana", "saffron taboo", "monk robe",
        "wat phra kaew", "temple of the tooth", "pagoda", "buddha",
        "วัด", "ทำบุญ", "佛寺", "寺庙礼仪", "מקדש בודהיסטי", "בודהיזם",
        "templo budista", "temple bouddhiste", "buddhistischer tempel", "tempio buddista", "буддийский храм", "仏教寺院", "बौद्ध मंदिर"
    )):
        add_rule("rule_cultural_buddhist_temple_etiquette")

    # Buddhist Lay Meditation (White)
    if any(w in text_corpus for w in (
        "buddhist meditation", "vipassana", "uposatha", "chut khao", "upasaka white",
        "ชุดขาว", "白衣居士", "禅修", "מדיטציה בודהיסטית", "לבוש לבן בודהיסטי"
    )):
        add_rule("rule_cultural_buddhist_lay_meditation_white")

    # Sikh Gurdwara Protocol (Rumal & Head Covering)
    if any(w in text_corpus for w in (
        "gurdwara", "sikh", "golden temple", "darbar sahib", "rumal", "dastar", "turban", "amritsar",
        "ਗੁਰਦੁਆਰਾ", "ਰੁਮਾਲ", "ਦਸਤਾਰ", "ਸਿੱਖ", "גורדווארה", "סיקים", "טורבן", "מקדש הזהב"
    )):
        add_rule("rule_cultural_sikh_gurdwara_protocol")

    # Japanese Kimono Collar Rule
    if any(w in text_corpus for w in (
        "kimono", "yukata", "houmongi", "tomesode", "obi", "tabi", "zori", "hidari-mae",
        "着物", "浴衣", "左前", "קימונו", "יוקטה", "כימונו"
    )):
        add_rule("rule_cultural_japanese_kimono_collar_rule")

    # Korean Hanbok Maternal Colors
    if any(w in text_corpus for w in (
        "hanbok", "korean wedding", "jeogori", "chima", "paebaek", "seollal",
        "한복", "혼주한복", "הנבוק", "חתונה קוריאנית"
    )):
        add_rule("rule_cultural_korean_hanbok_wedding_palette")

    # Chinese Green Hat Taboo
    if any(w in text_corpus for w in (
        "green hat", "green cap", "dai lu maozi", "dài lǜ màozi",
        "戴绿帽子", "绿帽子", "כובע ירוק סין", "טאבו סיני"
    )):
        add_rule("rule_cultural_chinese_green_hat_taboo")

    # Yoruba Agbada, Gele & Aso Ebi
    if any(w in text_corpus for w in (
        "agbada", "gele", "aso ebi", "aso-ebi", "aso oke", "yoruba", "fila",
        "أغبادہ", "يوروبا", "אגבאדה", "גלה", "אסו אבי"
    )):
        add_rule("rule_cultural_yoruba_agbada_aso_ebi")

    # Igbo Isiagu & Coral Beads
    if any(w in text_corpus for w in (
        "isiagu", "igbo", "okpu agu", "coral beads", "igba nkwu", "iri ji",
        "איגבו", "איסיאגו", "חרוזי אלמוגים"
    )):
        add_rule("rule_cultural_igbo_isiagu_coral_beads")

    # Ghanaian Ashanti / Akan Kente & Mourning Kobene
    if any(w in text_corpus for w in (
        "kente", "ghana", "ashanti", "akan", "kobene", "kuntunkuni", "adinkra", "durbar",
        "كينتي", "קנטה", "גאנה", "אקאן"
    )):
        add_rule("rule_cultural_ghanaian_kente_protocol")

    # Zulu Shweshwe & Isicholo
    if any(w in text_corpus for w in (
        "zulu", "isicholo", "shweshwe", "south africa", "umabo", "lobola",
        "זולו", "איסיצ'ולו", "דרום אפריקה"
    )):
        add_rule("rule_cultural_zulu_shweshwe_isicholo")

    # Latin American Guayabera de Gala
    if any(w in text_corpus for w in (
        "guayabera", "guayabera de gala", "chacabana", "camisa de yucatan", "tropical formal",
        "cuba", "yucatan", "cartagena", "גואיברה", "חולצה מקסיקנית", "חתונה טרופית", "غوايابيرا"
    )):
        add_rule("rule_cultural_guayabera_formal_protocol")

    # Latin American Quinceañera
    if any(w in text_corpus for w in (
        "quinceanera", "quinceañera", "quince anos", "quince años", "misa quinceanera",
        "קוינסאניירה", "בת מצווה לטינית", "كينسينييرا"
    )):
        add_rule("rule_cultural_latin_quinceanera_guest")

    # Sigd Holiday (Beta Israel Ethiopian Jewish Tradition)
    if any(w in text_corpus for w in (
        "sigd", "חג הסיגד", "חג סיגד", "סיגד", "ביתא ישראל", "beta israel", "habesha kemis", "netela", "kessim"
    )):
        add_rule("rule_cultural_jewish_sigd")

    # Inuit Sinck Tuck & Winter Drum Dancing
    if any(w in text_corpus for w in (
        "sinck tuck", "sink tuck", "sinck-tuck", "sink-tuck", "sincktuck", "sinktuck",
        "inuit", "drum dance", "kamik", "amauti", "atigi", "qaggiq", "אינואיט", "סינק טאק", "סינק טוק"
    )):
        add_rule("rule_cultural_inuit_sinck_tuck")

    # Mimouna (North African Sephardic Celebration)
    if any(w in text_corpus for w in (
        "mimouna", "מימונה", "תרבחו ותסעדו", "מופלטה", "moroccan kaftan", "jellaba"
    )):
        add_rule("rule_cultural_jewish_mimouna")

    # Lag BaOmer & Hillula of Rashbi
    if any(w in text_corpus for w in (
        "lag baomer", "lag b'omer", "ל\"ג בעומר", "לג בעומר", "מירון", "רשב\"י", "מדורה", "upsherin", "אופשערן"
    )):
        add_rule("rule_cultural_jewish_lag_baomer")

    # Tu B'Av White Vineyard Attire
    if any(w in text_corpus for w in (
        "tu b'av", "tu bav", "ט\"ו באב", "טו באב", "חג האהבה", "כרמים"
    )):
        add_rule("rule_cultural_jewish_tu_bav")

    # Songkran Thai Water Festival
    if any(w in text_corpus for w in (
        "songkran", "สงกรานต์", "thai new year", "sua songkran", "water festival", "סונגקראן"
    )):
        add_rule("rule_cultural_thai_songkran")

    # Persian Nowruz Spring Equinox (Nou-Poosh)
    if any(w in text_corpus for w in (
        "nowruz", "norooz", "نوروز", "haft-seen", "nou-poosh", "persian new year", "נוירוז", "ראש השנה הפרסי"
    )):
        add_rule("rule_cultural_persian_nowruz")

    # Korean Chuseok & Seollal
    if any(w in text_corpus for w in (
        "chuseok", "seollal", "추석", "설날", "charye", "sebae", "chuseok-bim", "seol-bim", "צ'וסוק", "סולאל"
    )):
        add_rule("rule_cultural_korean_chuseok_seollal")

    # Hindu Holi Festival of Colors
    if any(w in text_corpus for w in (
        "holi", "होली", "gulal", "festival of colors", "rangwali", "הולי", "פסטיבל הצבעים"
    )):
        add_rule("rule_cultural_hindu_holi")

    # Bavarian & Austrian Oktoberfest / Kirchtag (Trachten & Dirndl)
    if any(w in text_corpus for w in (
        "oktoberfest", "dirndl", "lederhosen", "trachten", "haferlschuhe", "schleife", "אוקטוברפסט", "דירנדל", "לדרהוזן"
    )):
        add_rule("rule_cultural_bavarian_oktoberfest_dirndl")

    # Native American & First Nations Intertribal Powwow
    if any(w in text_corpus for w in (
        "powwow", "pow-wow", "ribbon skirt", "ribbon shirt", "native american regalia", "first nations", "פאו וואו", "חצאית סרטים"
    )):
        add_rule("rule_cultural_native_powwow_ribbonwork")

    # Mexican Día de los Muertos
    if any(w in text_corpus for w in (
        "dia de los muertos", "dia de muertos", "day of the dead", "catrina", "cempasuchil", "calavera", "יום המתים"
    )):
        add_rule("rule_cultural_mexican_dia_de_muertos")

    # Ethiopian Orthodox Timkat & Meskel
    if any(w in text_corpus for w in (
        "timkat", "meskel", "ጥምቀት", "መስቀል", "epiphany ethiopia", "טיםקאת", "טימקאט", "מסקל"
    )):
        add_rule("rule_cultural_ethiopian_timkat_meskel")

    # Scottish Burns Night & Highland Dress
    if any(w in text_corpus for w in (
        "burns night", "burns supper", "highland dress", "prince charlie", "sporran", "sgian-dubh", "ghillie brogues", "סקוטלנד", "קילט", "בירנס נייט"
    )):
        add_rule("rule_cultural_scottish_burns_night")

    # Geopolitical Statutory Camouflage & Military Apparel Bans
    if any(w in text_corpus for w in (
        "barbados", "jamaica", "trinidad", "tobago", "saint lucia", "st lucia", "antigua", "grenada",
        "dominica", "bahamas", "guyana", "nigeria", "uganda", "zimbabwe", "zambia", "ghana", "kenya",
        "philippines", "camouflage", "camo", "ברבדוס", "ג'מייקה", "טרינידד", "ניגריה", "אוגנדה", "זימבבואה", "הסוואה", "מנומר צבאי"
    )):
        add_rule("rule_geopolitical_camouflage_military_ban")

    # Geopolitical State-Mandated Modesty Regimes
    if any(w in text_corpus for w in (
        "iran", "tehran", "isfahan", "shiraz", "mashhad", "qom", "afghanistan", "kabul", "saudi arabia",
        "riyadh", "jeddah", "brunei", "aceh", "maldives", "maafushi", "sharjah", "qatar", "doha", "kuwait",
        "oman", "muscat", "kelantan", "terengganu", "karbala", "najaf", "yemen", "sanaa", "somalia",
        "איראן", "טהרן", "אפגניסטן", "ערב הסעודית", "סעודיה", "ברוניי", "מלדיביים", "קטאר", "דוחא", "עומאן", "כווית", "כארבלא"
    )):
        add_rule("rule_geopolitical_state_modesty_regimes")

    # Geopolitical Secular Face-Covering & Public Laïcité Bans
    if any(w in text_corpus for w in (
        "france", "paris", "switzerland", "zurich", "geneva", "interlaken", "austria", "vienna",
        "belgium", "brussels", "denmark", "copenhagen", "netherlands", "amsterdam", "bulgaria",
        "quebec", "montreal", "niqab", "burqa", "burkini", "צרפת", "פריז", "שווייץ", "אוסטריה", "וינה", "בלגיה", "דנמרק", "קוויבק"
    )):
        add_rule("rule_geopolitical_secular_face_cover_bans")

    # Geopolitical Authoritarian Dress Codes, Lèse-Majesté & Symbol Bans
    if any(w in text_corpus for w in (
        "north korea", "pyongyang", "dprk", "turkmenistan", "ashgabat", "bhutan", "thimphu", "paro",
        "thailand", "bangkok", "grand palace", "wat phra kaew", "ukraine", "kyiv", "poland", "lithuania",
        "latvia", "estonia", "hong kong", "xinjiang", "chechnya", "grozny",
        "צפון קוריאה", "טורקמניסטן", "בהוטן", "תאילנד", "בנגקוק", "אוקראינה", "הונג קונג", "צ'צ'ניה"
    )):
        add_rule("rule_geopolitical_authoritarian_symbol_bans")

    # Geopolitical Gang, Cartel & Territorial Faction Safety
    if any(w in text_corpus for w in (
        "brazil", "rio de janeiro", "salvador", "bahia", "fortaleza", "favela", "el salvador",
        "honduras", "guatemala", "colombia", "medellin", "cali", "mexico", "sinaloa", "culiacan",
        "jalisco", "tamaulipas", "kingston", "haiti", "port-au-prince", "cape flats", "belfast",
        "ברזיל", "ריו דה ז'ניירו", "סלבדור", "פאבלה", "אל סלבדור", "הונדורס", "גואטמלה", "קולומביה", "מדיין", "מקסיקו"
    )):
        add_rule("rule_geopolitical_territorial_gang_cartel_safety")

    # -------------------------------------------------------------
    # 2. Hard Weather & Thermodynamic Constraints
    # -------------------------------------------------------------
    temp = weather.get("temp_c")
    if temp is None:
        temp = weather.get("temperature")
    if temp is None and isinstance(weather.get("main"), dict):
        temp = weather["main"].get("temp")

    is_rain = False
    weather_desc = str(weather.get("condition") or weather.get("description") or "").lower()
    if any(w in weather_desc or w in text_corpus for w in ("rain", "drizzle", "shower", "wet", "גשם")):
        is_rain = True

    if is_rain:
        add_rule("rule_weather_precipitation_protection")

    eff_temp: float | None = None
    if temp is not None:
        try:
            from app.services.thermal_comfort import assess_thermal_comfort
            assessment = assess_thermal_comfort(
                weather,
                occasion=occasion or "",
                user_text=user_text or "",
            )
            eff_temp = assessment.effective_temp_c if assessment else float(temp)
            if eff_temp <= 5.0:
                add_rule("rule_weather_subzero_layering")
            elif eff_temp <= 13.5:
                add_rule("rule_weather_cold_full_coats")
            elif eff_temp < 18.0:
                add_rule("rule_weather_transitional_layering")
            elif eff_temp <= 22.0:
                add_rule("rule_weather_crossover_transition")
            else:
                add_rule("rule_weather_summer_breathability")
                if eff_temp > 25.0 and is_male:
                    add_rule("rule_men_weather_hot_breathable_tailoring")
        except (ValueError, TypeError):
            pass

    if eff_temp is not None and 5.0 <= eff_temp <= 19.0 and is_female:
        closet_garment_blob = ""
        if isinstance(closet_summary, list):
            closet_garment_blob = " ".join(
                f"{it.get('category') or ''} {it.get('sub_category') or ''} {it.get('title') or it.get('name') or ''}"
                for it in closet_summary
                if isinstance(it, dict)
            ).lower()
        if any(w in text_corpus or w in closet_garment_blob for w in ("dress", "skirt", "slip dress", "midi", "שמלה", "חצאית")):
            add_rule("rule_women_layering_transitional_dresses")

    # -------------------------------------------------------------
    # 3. Occasion & Dress Code (Gender-Aware)
    # -------------------------------------------------------------
    deferred_occasion_rules: list[str] = []
    if any(w in text_corpus for w in ("black tie optional", "creative black tie", "semi-formal", "semi formal", "cocktail", "קוקטייל")) and (is_female or is_male):
        if is_female:
            add_rule("rule_women_dresscode_cocktail_black_tie_opt")
        elif is_male:
            add_rule("rule_men_dresscode_cocktail_black_tie_opt")
    elif any(w in text_corpus for w in ("black tie", "black-tie", "white tie", "white-tie", "tuxedo", "gala", "טוקסידו")):
        if is_female:
            add_rule("rule_women_dresscode_gala_and_etiquette")
        elif is_male:
            add_rule("rule_men_dresscode_black_white_tie")
            add_rule("rule_men_accessories_belt_leather_metal_sync")
        else:
            add_rule("rule_formal_black_tie_waistband")
            add_rule("rule_accessories_leather_hardware_sync")
    elif any(w in text_corpus for w in ("interview", "business formal", "business", "formal", "suit", "ראיון", "עבודה", "law", "finance", "office", "workwear")) and not any(
        w in text_corpus for w in ("business casual", "smart casual", "smart-casual")
    ):
        if is_female:
            add_rule("rule_women_dresscode_business_tiers")
            deferred_occasion_rules.extend(["rule_women_fit_structural_checkpoints", "rule_women_accessories_structured_bag"])
        elif is_male:
            add_rule("rule_men_dresscode_business_formal_interview")
            add_rule("rule_men_color_suit_to_shoe_darkness")
            deferred_occasion_rules.extend(["rule_men_color_first_suit_hierarchy", "rule_men_fit_jacket_buttoning_checkpoints"])
        else:
            add_rule("rule_occasion_business_formal")
            add_rule("rule_psychology_warmth_competence_navy")
            add_rule("rule_tailoring_proportions_collar_button")
            add_rule("rule_accessories_leather_hardware_sync")
    elif any(w in text_corpus for w in ("date night", "date-night", "date", "romantic", "sexy", "יציאה", "דייט", "alluring")):
        add_rule("rule_occasion_date_night")
        if is_female:
            add_rule("rule_psychology_singular_reveal")
            add_rule("rule_women_style_one_bold_focal")
        elif is_male:
            add_rule("rule_men_dresscode_casual_weekend")
            add_rule("rule_men_style_casual_elevation_ladder")
        else:
            add_rule("rule_psychology_singular_reveal")
            add_rule("rule_occasion_smart_casual")
    elif any(w in text_corpus for w in ("cocktail", "קוקטייל")):
        add_rule("rule_occasion_formality_ladder_1_to_5")
        add_rule("rule_texture_material_formality_all_categories")
        add_rule("rule_accessories_universal_cohesion")
    elif any(w in text_corpus for w in ("brunch", "בראנץ'", "בראנץ")):
        if is_female and any(w in text_corpus for w in ("smart-casual", "smart casual", "business casual")):
            add_rule("rule_women_dresscode_casual_smart_casual")
            add_rule("rule_women_style_third_piece_rule")
        elif is_male and any(w in text_corpus for w in ("smart-casual", "smart casual", "business casual")):
            add_rule("rule_men_dresscode_smart_business_casual")
            add_rule("rule_men_style_odd_jacket_separates_contrast")
        add_rule("rule_occasion_brunch_daytime")
        add_rule("rule_style_universal_third_piece")
    elif any(w in text_corpus for w in ("athleisure", "off-duty", "off duty", "אתלטי קז'ואל")):
        add_rule("rule_occasion_athleisure_street")
        add_rule("rule_occasion_formality_ladder_1_to_5")
    elif any(w in text_corpus for w in ("activewear", "gym", "workout", "training", "fitness", "חדר כושר", "אימון", "כושר")):
        add_rule("rule_occasion_activewear_gym")
        add_rule("rule_occasion_formality_ladder_1_to_5")
    elif any(w in text_corpus for w in ("streetwear", "street style", "urban", "סטריט", "סטריטוור")):
        add_rule("rule_occasion_streetwear_urban")
        add_rule("rule_color_three_color_cap")
    elif any(w in text_corpus for w in ("resort", "vacation", "cruise", "tropical", "beach", "חופשה", "ריזורט", "חוף")):
        add_rule("rule_occasion_resort_vacation")
    elif any(w in text_corpus for w in ("airport", "flight", "long-haul", "travel outfit", "שדה תעופה", "טיסה", "נסיעה")):
        add_rule("rule_occasion_airport_travel")
    elif any(w in text_corpus for w in ("loungewear", "lounge", "wfh", "work from home", "עבודה מהבית", "בבית")):
        add_rule("rule_occasion_lounge_wfh")
    elif any(w in text_corpus for w in ("kid", "child", "children", "baby", "infant", "toddler", "ילד", "ילדה", "תינוק", "ילדים")):
        add_rule("rule_pediatric_textile_sensory_safety")
    elif any(w in text_corpus for w in ("creative", "gallery", "studio", "tech", "startup", "agency", "nonconformity", "sneaker", "גלריה", "יצירתי")):
        add_rule("rule_occasion_creative_gallery")
        add_rule("rule_style_creative_nonconformity")
        if is_female:
            add_rule("rule_women_style_wrong_shoe_theory")
    elif any(w in text_corpus for w in ("smart-casual", "smart casual", "business casual", "dinner", "מסעדה")):
        if is_female:
            add_rule("rule_women_dresscode_casual_smart_casual")
            add_rule("rule_women_style_third_piece_rule")
        elif is_male:
            add_rule("rule_men_dresscode_smart_business_casual")
            add_rule("rule_men_style_odd_jacket_separates_contrast")
        else:
            add_rule("rule_occasion_smart_casual")
        add_rule("rule_style_universal_third_piece")
    elif any(w in text_corpus for w in ("casual", "weekend", "everyday", "קז'ואל", "יומיום")):
        if is_female:
            add_rule("rule_women_dresscode_casual_smart_casual")
        elif is_male:
            add_rule("rule_men_dresscode_casual_weekend")
        add_rule("rule_occasion_formality_ladder_1_to_5")

    # -------------------------------------------------------------
    # 3a. User Profile Personalization (Gender-Gated)
    # -------------------------------------------------------------
    if is_female:
        shape_rule = _FEMALE_BODY_SHAPE_RULES.get(signals["body_shape"] or "")
        if shape_rule:
            add_rule(shape_rule)
        if signals["height_tier"] in ("petite", "tall"):
            add_rule("rule_women_proportion_petite_tall_hemlines")
            if signals["height_tier"] == "petite":
                add_rule("rule_women_footwear_leg_elongation")
        if signals["undertone"]:
            add_rule("rule_women_color_undertone_near_face")
        if signals["contrast_level"]:
            add_rule("rule_women_color_personal_contrast")
        if signals["has_style_words"]:
            add_rule("rule_women_style_three_word_method")
    elif is_male:
        shape_rule = _MALE_BODY_SHAPE_RULES.get(signals["body_shape"] or "")
        if shape_rule:
            add_rule(shape_rule)
        if signals["height_tier"] in ("short", "tall"):
            add_rule("rule_men_proportion_short_tall_verticality")
        if signals["contrast_level"]:
            add_rule("rule_men_color_complexion_contrast")
        if signals["face_shape"]:
            add_rule("rule_men_proportion_face_collar_eyewear_hats")

    # -------------------------------------------------------------
    # 3b. Gender-Aware Topic Cues & Deferred Occasion Rules
    # -------------------------------------------------------------
    if is_female:
        for kws, r_id in _WOMEN_TOPIC_RULES:
            if _has_keyword(text_corpus, kws):
                add_rule(r_id)
    elif is_male:
        for kws, r_id in _MEN_TOPIC_RULES:
            if _has_keyword(text_corpus, kws):
                add_rule(r_id)

    for r_id in deferred_occasion_rules:
        add_rule(r_id)

    # Explicit 3-Layer Formula & Layering Discipline Topic Cues
    if _has_keyword(text_corpus, ("overshirt", "shacket", "flannel", "corduroy overshirt", "denim shirt", "field jacket", "utility coat", "everyday casual")):
        add_rule("rule_layering_formula_everyday_casual")
        add_rule("rule_layering_universal_quick_rules")
    if _has_keyword(text_corpus, ("ocbd", "oxford button-down", "fine-gauge", "fine gauge", "unstructured blazer", "chore coat", "suede jacket", "button-down + knit")):
        add_rule("rule_layering_formula_smart_casual")
        add_rule("rule_layering_universal_quick_rules")
    if _has_keyword(text_corpus, ("turtleneck", "mock neck", "mock-neck", "overcoat", "quilted vest", "גולף")):
        add_rule("rule_layering_formula_cold_weather")
        add_rule("rule_layering_universal_quick_rules")
    if _has_keyword(text_corpus, ("thin to thick", "thin-to-thick", "hemline", "hemline discipline", "color anchor", "color anchoring", "two neutrals", "layered formula", "layering formula")):
        add_rule("rule_layering_universal_quick_rules")

    # Pattern, brand motif, and season cues
    closet_brand_corpus = ""
    if isinstance(closet_summary, list):
        closet_brand_corpus = " ".join(
            f"{it.get('brand') or ''} {it.get('title') or it.get('name') or ''} {' '.join(str(t) for t in (it.get('tags') or []))}"
            for it in closet_summary
            if isinstance(it, dict)
        ).lower()
    if any(
        w in text_corpus or w in closet_brand_corpus
        for w in ("adidas", "three stripes", "three-stripes", "3 stripes", "3-stripes", "אדידס", "שלושה פסים")
    ):
        add_rule("rule_brand_adidas_three_stripes")

    if any(w in text_corpus for w in ("pattern", "stripes", "checks", "plaid", "דוגמה", "פסים", "משבצות", "print")):
        add_rule("rule_pattern_scale_contrast")
        add_rule("rule_pattern_geometric_contrast")

    if any(w in text_corpus for w in ("season", "palette", "undertone", "12-season", "seasonal color", "monk", "עונה", "גוון עור", "winter", "autumn", "spring", "summer")):
        add_rule("rule_color_12_season_flow")
        add_rule("rule_color_inclusive_undertone_monk_scale")
        if any(w in text_corpus for w in ("spring", "autumn", "warm undertone", "warm tone", "אביב", "סתיו")):
            add_rule("rule_color_seasonal_spring_autumn_warm")
        if any(w in text_corpus for w in ("summer", "winter", "cool undertone", "cool tone", "קיץ", "חורף")):
            add_rule("rule_color_seasonal_summer_winter_cool")

    # Universal cross-category styling & formality framework cues
    if _has_keyword(text_corpus, ("3-color", "three color", "three-color", "color cap", "שלושה צבעים")):
        add_rule("rule_color_three_color_cap")
    if _has_keyword(text_corpus, ("60-30-10", "color ratio", "accent balance")):
        add_rule("rule_color_60_30_10_all_categories")
    if _has_keyword(text_corpus, ("sandwich", "bookend", "bookending", "color echo")):
        add_rule("rule_color_sandwich_bookending_universal")
    if _has_keyword(text_corpus, ("third piece", "3rd piece", "third-piece", "שלישי")):
        add_rule("rule_style_universal_third_piece")
    if _has_keyword(text_corpus, ("kibbe", "body line", "body-line", "yin", "yang")):
        add_rule("rule_silhouette_kibbe_line_harmony")
    if _has_keyword(text_corpus, ("formality", "dress code", "patent", "satin", "sequin", "accessory", "accessories", "bag", "clutch", "hat", "cap", "לכה", "תיק", "כובע")):
        add_rule("rule_occasion_formality_ladder_1_to_5")
        add_rule("rule_texture_material_formality_all_categories")
        add_rule("rule_accessories_universal_cohesion")

    # 3b. Wardrobe Essentials / Missing Basic Items / Closet Audit RAG Rules
    conv_hist = user_profile.get("conversation_history") if isinstance(user_profile, dict) else None
    hist_corpus = ""
    if isinstance(conv_hist, list):
        hist_corpus = " ".join(
            str(m.get("transcript") or "")
            for m in conv_hist[-4:]
            if isinstance(m, dict) and m.get("role") == "user"
        ).lower()
    combined_audit_corpus = f"{text_corpus} {hist_corpus}"
    is_wardrobe_essentials_query = any(
        w in combined_audit_corpus
        for w in (
            "capsule", "basic", "basics", "wardrobe essential", "wardrobe essentials",
            "essential item", "essential items", "missing item", "missing items",
            "what is missing", "what's missing", "complete my wardrobe", "complete the wardrobe",
            "explore my closet", "explore the closet", "audit my closet", "staple", "staples",
            "בסיס", "בסיסי", "בסיסיים", "פריטי בסיס", "פריטים בסיסיים",
            "חיוני", "חיוניים", "פריטים חיוניים", "חסר", "חסרים", "מה חסר",
            "להשלים את המלתחה", "להשלים במלתחה", "לסקור את הארון", "סקירת ארון",
            "מומלץ להוסיף", "מה כדאי לקנות", "أساسيات", "ناقص", "خزانة",
        )
    )
    if is_wardrobe_essentials_query:
        for ess_rule_id in (
            "rule_wardrobe_essentials_formal_tailoring",
            "rule_wardrobe_essentials_smart_casual_core",
            "rule_wardrobe_essentials_outerwear_weather",
            "rule_wardrobe_essentials_footwear_accessories",
        ):
            if ess_rule_id in _RULES_BY_ID and ess_rule_id not in selected_ids:
                selected.append(_RULES_BY_ID[ess_rule_id])
                selected_ids.add(ess_rule_id)
        add_rule("rule_capsule_versatility_density")

    # -------------------------------------------------------------
    # 4. Color Wheel, Layering Formulas & Texture Harmonies (Foundational Design Axioms)
    # -------------------------------------------------------------
    layering_active = (
        is_rain
        or (eff_temp is not None and eff_temp <= 20.5)
        or _has_keyword(text_corpus, ("layer", "layered", "layering", "שכבות"))
    )
    if layering_active:
        if eff_temp is not None and eff_temp < 14.0:
            add_rule("rule_layering_formula_cold_weather")
        elif any(w in text_corpus for w in ("smart-casual", "smart casual", "business casual", "office", "dinner", "brunch", "work")):
            add_rule("rule_layering_formula_smart_casual")
        else:
            add_rule("rule_layering_formula_everyday_casual")
        add_rule("rule_layering_universal_quick_rules")

    # Default to 60-30-10 composition anchor if we have space
    add_rule("rule_color_60_30_10")

    # Proportions & Golden Ratio (Rule of Thirds)
    add_rule("rule_proportion_rule_of_thirds")

    # Tactile Texture Contrast
    add_rule("rule_texture_tactile_contrast")

    # Fill remaining slots with visual weight matching or analogous rules
    add_rule("rule_texture_weight_matching")
    add_rule("rule_color_neutral_anchor")

    return selected[: max(top_k, 4 if is_wardrobe_essentials_query else top_k)]


WARDROBE_ESSENTIALS_RULE_IDS: tuple[str, ...] = (
    "rule_wardrobe_essentials_formal_tailoring",
    "rule_wardrobe_essentials_smart_casual_core",
    "rule_wardrobe_essentials_outerwear_weather",
    "rule_wardrobe_essentials_footwear_accessories",
)


def audit_closet_against_rag_essentials(
    closet_items: list[dict[str, Any]] | None,
    user_gender: str | None = None,
    lang: str = "en",
) -> dict[str, Any]:
    """Audit the user's closet inventory against canonical Wardrobe Essentials rules in the RAG knowledge base.

    Reads ``criteria.essential_staples`` from the 4 ``rule_wardrobe_essentials_*`` rules in the RAG
    knowledge base and determines which foundational wardrobe staples are present vs. missing.
    """
    if not _RULES_CACHE:
        initialize_rules_cache()

    base_lang = (lang or "en").lower().strip().split("-")[0].split("_")[0]
    gen_norm = str(user_gender or "").lower().strip()
    is_female = gen_norm in ("female", "woman", "women", "אישה", "נשים")
    is_male = gen_norm in ("male", "man", "men", "גבר", "גברים")

    item_blobs: list[str] = []
    for it in closet_items or []:
        if not isinstance(it, dict):
            continue
        title = str(it.get("title") or it.get("name") or "")
        cat = str(it.get("category") or "")
        sub_cat = str(it.get("sub_category") or "")
        dc = str(it.get("dress_code") or "")
        mat = str(it.get("material") or "")
        pat = str(it.get("pattern") or "")
        tags_str = " ".join(str(t) for t in (it.get("tags") or []))
        colors = it.get("colors") or it.get("color") or []
        c_list: list[str] = []
        if isinstance(colors, list):
            for c in colors:
                c_list.append(str(c.get("name") if isinstance(c, dict) else c))
        elif isinstance(colors, str):
            c_list.append(colors)
        item_blobs.append(f"{title} {cat} {sub_cat} {dc} {mat} {pat} {' '.join(c_list)} {tags_str}".lower())

    missing_by_pillar: list[list[str]] = []
    present_staples: list[str] = []
    active_rule_ids: list[str] = []

    for r_id in WARDROBE_ESSENTIALS_RULE_IDS:
        rule = _RULES_BY_ID.get(r_id)
        if not rule:
            continue
        active_rule_ids.append(r_id)
        pillar_missing: list[str] = []
        staples = getattr(rule.criteria, "essential_staples", None) or []
        for staple in staples:
            if not isinstance(staple, dict):
                continue
            target_gender = str(staple.get("gender") or "all").lower()
            if target_gender == "female" and not is_female:
                continue
            if target_gender == "male" and is_female and not is_male:
                continue

            exclude_kws = [str(x).lower() for x in (staple.get("exclude") or [])]
            match_any = [str(x).lower() for x in (staple.get("match_any") or [])]
            match_all_groups = staple.get("match_all_groups") or []

            is_present = False
            for blob in item_blobs:
                if exclude_kws and any(ex in blob for ex in exclude_kws):
                    continue
                if match_all_groups:
                    if all(
                        any(str(kw).lower() in blob for kw in grp)
                        for grp in match_all_groups
                        if isinstance(grp, list) and grp
                    ):
                        is_present = True
                        break
                elif match_any:
                    if any(kw in blob for kw in match_any):
                        is_present = True
                        break

            spec = str(staple.get("spec_he") if base_lang == "he" else staple.get("spec_en") or "").strip()
            if not spec:
                continue
            if is_present:
                present_staples.append(spec)
            else:
                pillar_missing.append(spec)
        if pillar_missing:
            missing_by_pillar.append(pillar_missing)

    # Interleave round-robin across the 4 RAG Wardrobe Essentials pillars so top results
    # always cover Formal Tailoring, Smart-Casual Core, Outerwear/Weather, and Footwear/Accessories
    missing_staples: list[str] = []
    max_len = max((len(p) for p in missing_by_pillar), default=0)
    for idx in range(max_len):
        for pillar in missing_by_pillar:
            if idx < len(pillar):
                missing_staples.append(pillar[idx])

    return {
        "missing_staples": missing_staples,
        "present_staples": present_staples,
        "active_rag_rule_ids": active_rule_ids,
    }


def format_rules_for_prompt(rules: list[FashionRule], max_chars_per_rule: int = 240) -> str:
    """Format the retrieved rules into a compact prompt string."""
    if not rules:
        return ""

    lines = ["GROUND-TRUTH FASHION DESIGN AXIOMS:"]
    for r in rules:
        stmt = r.rule_statement.strip()
        limit = 450 if r.id in WARDROBE_ESSENTIALS_RULE_IDS else max_chars_per_rule
        if r.negative_constraint and len(stmt) + len(r.negative_constraint) + 12 <= limit:
            line = f"• [{r.title}]: {stmt} (Avoid: {r.negative_constraint})"
        elif len(stmt) > limit:
            line = f"• [{r.title}]: {stmt[:limit - 3].rstrip()}..."
        else:
            line = f"• [{r.title}]: {stmt}"
        lines.append(line)

    return "\n".join(lines)


def filter_modesty_closet_items(
    closet_items: list[dict[str, Any]] | None,
    modesty_level: str | None,
) -> list[dict[str, Any]]:
    """Hybrid modesty filter: Prune unlayerable revealing items while retaining layerable garments."""
    if not closet_items:
        return []
    mod_norm = str(modesty_level or "").lower().strip()
    if mod_norm not in ("conservative", "orthodox", "high", "modest"):
        return closet_items

    # Only prune items that cannot be reasonably layered for everyday modest wear
    EXCLUDED_UNLAYERABLE = {
        "bikini", "swimwear", "cutoffs", "crop top", "bralette", "tube top"
    }

    filtered = []
    for it in closet_items:
        sub = str(it.get("sub_category") or it.get("item_type") or "").lower()
        title = str(it.get("title") or it.get("name") or "").lower()
        tags = [str(t).lower() for t in (it.get("tags") or [])]

        is_unlayerable = any(cut in sub or cut in title for cut in EXCLUDED_UNLAYERABLE)
        is_unlayerable = is_unlayerable or any(t in ("revealing", "sheer", "crop") for t in tags)

        if not is_unlayerable:
            filtered.append(it)
        else:
            logger.info("Hybrid modesty filter pruned unlayerable item: %s (%s)", it.get("id"), title)

    return filtered if filtered else closet_items


FEMALE_GARMENT_RE = re.compile(
    r"\b(skirt|חצאית|בולרו|bolero|heels|עקבים|stiletto|טייץ|טייטס|leggings|tights|jeggings|bikini|ביקיני|גופיית כתפיות)\b"
    r"|\b(?<!dress\s)(?:dress|שמלה)(?!\s*(?:pants|shirt|trousers|shoes|shoe|loafers|loafer|socks|boot|boots|code|vest|watch|חולצה|מכנסיים|נעליים))\b",
    re.IGNORECASE,
)


def filter_gender_closet_items(
    closet_items: list[dict[str, Any]] | None,
    user_gender: str | None,
) -> list[dict[str, Any]]:
    """Prune opposite-gender garments so users are not assigned garments from the opposite gender."""
    if not closet_items:
        return []
    gen_norm = str(user_gender or "").lower().strip()
    is_male = gen_norm in ("male", "man", "men", "גבר")
    is_female = gen_norm in ("female", "woman", "women", "אישה")

    if not is_male and not is_female:
        return closet_items

    filtered = []
    for it in closet_items:
        cat = str(it.get("category") or "").lower()
        sub = str(it.get("sub_category") or it.get("item_type") or "").lower()
        title = str(it.get("title") or it.get("name") or "").lower()
        tags = [str(t).lower() for t in (it.get("tags") or [])]
        all_text = f"{title} {sub} {cat} {' '.join(tags)}"
        g = str(it.get("gender") or it.get("target_gender") or "").lower()

        if is_male:
            if g in ("female", "women", "אישה", "נשים"):
                continue
            if cat in ("dress", "skirt") or sub in ("dress", "skirt", "שמלה", "חצאית", "טייץ", "טייטס", "leggings", "tights"):
                continue
            if FEMALE_GARMENT_RE.search(all_text):
                if not ("men" in title or "גברים" in title or g in ("male", "men")):
                    continue
            if any(w in all_text for w in (
                "ladies", "נשים", "גופיית כתפיות", "בולרו", "bolero", "heels", "עקבים", "stiletto",
                "tube top", "bodycon", "corset", "bra", "חזייה", "חצאית מיני", "mini skirt"
            )):
                if not ("men" in title or "גברים" in title or g in ("male", "men")):
                    continue

        elif is_female:
            if g in ("male", "men", "גבר", "גברים"):
                # Men's-specific garments should not be assigned to female users
                if any(w in all_text for w in ("men's", "mens", "גברים", "גבר", "boxers", "בוקסר", "תחתונים לגבר", "trunks")):
                    continue
                # If explicitly tagged male and not unisex
                if cat in ("bottom", "top", "outerwear", "shoes"):
                    continue

        filtered.append(it)

    return filtered


def retrieve_garment_vision_axioms() -> str:
    """Retrieve canonical cultural & traditional garment taxonomy & brand signature axioms for GarmentVision."""
    return (
        "CULTURAL & BRAND TAXONOMY AXIOMS:\n"
        "• Full Body: Galabiya, Kaftan (wide kimono/batwing sleeves, no shoulder seam), Thobe, Abaya, Sari, Lehenga, Hanbok, Kimono, Dirndl (open Abaya/Kaftan/Bisht -> 'Outerwear').\n"
        "• Abaya vs. Maxi Dress (Tradition: Islamic): An Abaya is a modest, solid-colored full-length garment/dress covering the entire body from neck (high closed neckline) down to toes and arms down to wrists, obscuring body contours (loose/straight/draped silhouette; category='Full Body' closed or 'Outerwear' open, sub_category='Abaya', dress_code='traditional', tradition='Islamic'). A Maxi Dress has a visible neckline (V-neck, scoop, square, sweetheart, halter) and is form-fitting or contoured, accentuating body contours. When a photo shows traditional Islamic attire (Hijab/Sheila + Abaya), treat it as a traditional Islamic image and tag items dress_code='traditional', tradition='Islamic'.\n"
        "• Top: Kurta/Kurti (defined shoulder seams, set-in sleeves, Mandarin collar, side slits), Kaftan Kurta, Guayabera.\n"
        "• Outerwear/Top: Sherwani, Achkan, Bandhgala, Nehru Jacket (standing Mandarin collar, center button placket; NEVER western Blazer/Suit).\n"
        "• Accessories/Headwear: Kippah, Keffiyeh, Turban/Pagri, Hijab, Mitpachat, Shtreimel, Fez.\n"
        "• Brand Signatures: Adidas garments canonically carry three narrow evenly spaced parallel contrast stripes symmetrically along both sleeves/shoulders or outer seams plus the Adidas chest/hip emblem (never 1 merged wide stripe or asymmetric single-sleeve)."
    )


def get_brand_reconstruction_axioms(analysis: dict[str, Any] | None = None) -> str:
    """Return compact RAG brand-signature reconstruction guidance when applicable (e.g. Adidas 3-Stripes)."""
    if not isinstance(analysis, dict):
        return ""
    blob = " ".join(
        str(analysis.get(k) or "")
        for k in ("brand", "title", "name", "caption", "reconstruction_prompt", "item_type", "sub_category")
    ).lower()
    tags = analysis.get("tags") or []
    if isinstance(tags, list):
        blob = f"{blob} {' '.join(str(t) for t in tags)}".lower()
    if any(kw in blob for kw in ("adidas", "three stripes", "three-stripes", "3 stripes", "3-stripes", "אדידס", "שלושה פסים")):
        if not _RULES_CACHE:
            initialize_rules_cache()
        rule = _RULES_BY_ID.get("rule_brand_adidas_three_stripes")
        if rule:
            return (
                " Preserve Adidas signature 3-Stripes motif: three distinct narrow evenly spaced parallel white/contrast "
                "stripes running symmetrically along both left and right shoulders/sleeves (or outer seams), never collapsed into one wide band."
            )
    return ""



