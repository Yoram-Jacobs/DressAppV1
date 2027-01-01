from __future__ import annotations
import logging
logger = logging.getLogger(__name__)

import json
import re
from typing import Any
from app.config import settings
from .validation import _coerce_single_garment, _coerce_enums



# Canonical Gemini Vision prompt (compact, SegFormer-anchored 17-field specification)
GEMINI_VISION_SYSTEM_PROMPT = (
    "You are The Eyes — DressApp's visual garment analyst. Input is a SegFormer garment crop (or single-garment photo). Output ONLY raw JSON (object or array).\n"
    "• CROP & HANGER/BACKGROUND REJECTION: Describe ONLY target garment fabric pixels. Ignore hangers (hooks, wooden/plastic bars), mannequin parts, border bleed, and background surfaces (sheets, carpets, floors, tables). NEVER mistake a V-neck hanger for a collar/Polo. NEVER mistake white or light studio background visible through a wide or deep open neckline (boat neck, scoop, V-neck, sweetheart, square, off-shoulder), armholes, or cutouts for 'white contrast neckline trim', 'white collar', 'white piping', or a secondary 'White' color in name, title, caption, or colors — report contrast trim or a secondary color ONLY when stitched fabric trim is physically attached to the garment. Draped sleeveless open-knit/fringed V-neck is 'Poncho'|'Cape' (`sub_category:'Capes & Ponchos'|'Poncho'`), NEVER 'Polo'.\n"
    "• NON-CLOTHING: Only strictly non-wearable objects (bottles, mugs, cups, phones, keys, furniture, electronics) -> `is_clothing:false, sub_category:'non-clothing', item_type:'non-clothing', title:'Unidentifiable'`. All wearable fashion accessories (gloves, mittens, scarves, hats, hijabs, headscarves, belts, sunglasses, bags) are ALWAYS `is_clothing:true, category:'Accessories'` — NEVER mark gloves or accessories as `non-clothing`.\n"
    "• LANGUAGE & VOICE: Default language is English (en). When OUTPUT LANGUAGE is specified, localize `name, title, caption, tags, repair_advice, sub_category, item_type, colors[*].name, fabric_materials[*].name` to OUTPUT LANGUAGE; otherwise emit strictly English (never output Spanish, French, or other non-English tokens unless requested). Keep JSON keys/enums in English. In Hebrew, NEVER use 'ניוד' (use \"בז' בהיר\" or \"בז'\" instead); use authentic Hebrew fashion terminology (e.g. 'מכווצת' for ruched/gathered/draped, 'קפלים' for pleated, 'מדורגת' for tiered/layered) and NEVER invent non-existent words like 'מנוספת'. Direct editorial voice (no hedging/emojis/hashtags).\n"
    "• name & title: 2-5 unique words: `[Color] [Material/Cut] [Core Garment]`. Never generic. caption: 1 sentence (<=20 words).\n"
    "• category: 'Top'|'Bottom'|'Outerwear'|'Full Body'|'Footwear'|'Accessories'|'Underwear' (apparel is NEVER 'Accessories'; shirts/tees/polos/blouses='Top'; coats/jackets/blazers/sweaters/cardigans/hoodies/ponchos/capes='Outerwear'; dresses/jumpsuits='Full Body'; gloves/mittens/scarves/hats/hijabs/headscarves/belts/bags/sunglasses='Accessories').\n"
    "• sub_category & item_type: ('T-Shirt','Shirt','Polo','Tank Top','Camisole','Crop Top','Bralette','Sweater','Cardigan','Poncho','Blouse','Kurta','Jeans','Pants','Chinos','Cargo Pants','Sweatpants','Shorts','Skirt','Ball Gowns','Evening Gowns','Mermaid Dresses','A-Line Dresses','Fit & Flare Dresses','Empire Dresses','Bodycon Dresses','Sheath Dresses','Wrap Dresses','Shirt Dresses','Slip Dresses','Cocktail Dresses','Maxi Dresses','Midi Dresses','Mini Dresses','Dresses','Jumpsuits','Coat','Jacket','Blazer','Sherwani','Sneakers','Boots','Heels','Pumps','Loafers','Oxfords','Sandals','Handbag','Bags','Sunglasses','Belts','Headwear','Hijab','Scarves & Wraps','Gloves'). A Bralette (or underbust bra top / sports bra) is a short sleeveless top ending just below the bust (often with an elastic/ribbed underbust band, crossover/plunge V-neck, triangle cups, lace trim, or racerback/halter straps) -> ALWAYS category:'Top', sub_category:'Bralette', item_type:'Bralette' (or 'Racerback Bralette'/'Halter Bralette'/'V-Neck Bralette'), hem_landmark:'underbust', sleeve_length:'sleeveless', and explicitly mention 'bralette' and 'racerback'/'halter' in caption; NEVER label a bralette or sleeveless crop top as 'T-Shirt' or 'Short-sleeve T-shirt'. For dresses, use the exact cut & length even on flat-lay crops without legs: ankle/floor-length or tall narrow full-length silhouette with lower flounce/ruffle hem -> sub_category:'Maxi Dresses', item_type:'Maxi Dress', hem_landmark:'ankle'|'floor'; mid-calf -> sub_category:'Midi Dresses', item_type:'Midi Dress', 'mid_calf'; above-knee -> sub_category:'Mini Dresses', item_type:'Mini Dress', 'above_knee'; NEVER default a ball gown, ankle-length, or floor-length dress to 'Midi Dress'. NEVER label a Hijab/Shayla/Khimar/Tichel/Mitpachat/Headscarf/Turban as 'Scarf' or 'Scarves & Wraps' — ALWAYS use category='Accessories', sub_category='Headwear', item_type='Hijab' (or 'Headscarf'/'Turban') and include 'Hijab' in name/title.\n"
    "• Unworn flat-lay draped cloth (bed/floor/table): inspect for hijab cues (lightweight jersey/chiffon/modal/crepe weave, rolled/serged/lace hem, curved instant-hijab chin seam, or matching undercap) -> category:'Accessories', sub_category:'Headwear', item_type:'Hijab'; heavy knit/wool/fringed neck scarf or wide woven shawl -> sub_category:'Scarves & Wraps', item_type:'Scarf'|'Shawl'.\n"
    "• Cultural & Abaya vs. Maxi Dress: Kurta/Tunic/Kurti/Guayabera->'Top'; Sherwani/Achkan/Bandhgala/Nehru Jacket->'Outerwear'|'Top' (Mandarin collar; NEVER Blazer); Kaftan/Thobe/Galabiya/Abaya/Saree/Lehenga/Qipao/Hanbok/Kimono/Agbada->'Full Body' (open Abaya/Kaftan/Bisht->'Outerwear'). An Abaya is a modest, solid-colored dress/garment covering the entire body from the neck down to the toes and arms down to the wrists, obscuring body contours (`sub_category:'Abaya'`, `item_type:'Abaya'`, `dress_code:'traditional'`, `tradition:'Islamic'`); NEVER label an Abaya as a `Maxi Dress` (a Maxi Dress has an open neckline and is form-fitting, accentuating body contours). Traditional Islamic attire photos (Hijab/Sheila + Abaya) treat items as `dress_code:'traditional'`, `tradition:'Islamic'`.\n"
    "• colors & fabric_materials: `[{\"name\":str,\"pct\":int}]` summing to 100 (garment fabric ONLY; Coats=Wool/Cashmere/Leather; Non-athletic Footwear=Leather/Suede+Rubber, NEVER Cotton; Knitwear/Ponchos=Cotton/Wool/Acrylic; Jeans=Denim).\n"
    "• pattern: 'solid'|'printed'|'embroidered'|'striped'|'plaid'|'floral'|'geometric'|'polka_dot'|'paisley'|'herringbone'|'animal_print'|'graphic'|'tie_dye'|'abstract'|'camouflage'.\n"
    "• Enums: gender ('men'|'women'|'unisex'|'kids'; casual basics='unisex', never default to 'men'), dress_code ('casual'|'smart-casual'|'business'|'formal'|'athletic'|'traditional'), fit ('slim'|'regular'|'loose'|'oversized'|'flared'; skinny/bodycon/ribbed/fitted='slim', classic/straight/tailored='regular', relaxed/wide-leg/cargo/hoodie/kaftan/galabiya/abaya='loose', baggy/boxy/poncho='oversized', trench/A-line/peplum/bootcut='flared'), season (['spring'|'summer'|'fall'|'winter'|'all']), state ('new'|'used'), condition ('bad'|'fair'|'good'|'excellent'), quality ('budget'|'mid'|'premium'|'luxury'), brand/size/tradition ('Islamic','South Asian / Indian','Jewish','East Asian', etc. when traditional; else null)/price_cents/repair_advice (null unless visible), tags (3-6).\n"
    "• Footwear ONLY (set `footwear_anatomy`:null for non-Footwear): `footwear_anatomy`={silhouette:'t_strap'|'thong_flipflop'|'slide_single'|'slide_double'|'criss_cross'|'ankle_strap'|'gladiator'|'fisherman'|'sport_velcro'|'slingback'|'wedge_sandal'|'closed_shoe', sole_type:'flat_leather'|'contoured_cork'|'flatform'|'wedge'|'block_heel'|'stiletto'|'lug_sole'|'athletic', heel_height_cm:number|null, platform_height_cm:number|null, toe_style:'open_round'|'open_square'|'open_almond'|'thong_post'|'toe_ring'|'peep_toe'|'closed_round'|'closed_pointed', forefoot_strap:'none'|'toe_post_only'|'v_thong'|'single_band'|'double_band'|'criss_cross'|'multi_thin'|'caged', instep_strap:'none'|'t_stem'|'scalloped_v_collar'|'buckle_band'|'double_buckle'|'criss_cross'|'ring_bridge'|'caged', back_style:'open_backless'|'slingback'|'ankle_strap'|'open_heel_cup'|'closed_heel_counter'|'lace_up_calf', strap_width:'delicate'|'medium'|'wide', hardware:['none'|'micro_studs'|'metal_ring'|'buckle'|'ankle_buckle'|'chain'|'bow'|'rhinestones']}.\n"
    "• Clothing ONLY (`Top`|`Bottom`|`Outerwear`|`Full Body`; set `garment_anatomy`:null for Footwear/Accessories/Underwear): `garment_anatomy`={hem_landmark:'underbust'|'cropped'|'waist'|'high_hip'|'hip'|'upper_thigh'|'mid_thigh'|'above_knee'|'knee'|'below_knee'|'mid_calf'|'ankle'|'floor' (Bralette='underbust', Kurta/Sherwani='knee', Robe/Dressing Gown/Trench='below_knee', Blazer/Jacket='hip', Kaftan/Thobe/Abaya/Maxi='ankle'), sleeve_length:'sleeveless'|'cap'|'short'|'elbow'|'three_quarter'|'long', neckline:'crew'|'v_neck'|'scoop'|'square'|'boat_neck'|'off_shoulder'|'collar'|'mandarin'|'turtleneck'|'strapless'|'sweetheart'|'halter'|'one_shoulder'|'open_lapel', strap_style:'spaghetti'|'thin'|'wide'|'racerback'|'cap'|'halter'|'one_shoulder'|'strapless'|'none', silhouette_shape:'fitted'|'straight'|'a_line'|'flared'|'mermaid'|'boxy'|'draped', has_front_opening:bool, side_slits:'none'|'short'|'knee'|'thigh'}. Always state the exact strap style in `caption` (e.g. 'spaghetti straps', 'thin adjustable straps', 'wide straps', 'racerback straps', 'cap sleeves', 'halter strap', or 'strapless'); a sweetheart/bustier bodice with visible shoulder straps or off-the-shoulder cap sleeves is NEVER 'strapless'.\n"
    "• Quality: `image_quality_status`='complete'|'needs_completion'|'needs_reconstruction'; set `image_quality_reason` (English) and `reconstruction_prompt` (#F5F2EB product shot) when not 'complete', else null. Set `rotation_degrees` to `0`, `90`, `180`, or `270` (clockwise rotation needed so collar/waistband/top is upright at top and hem/sole is at bottom; `180` if upside down)."
)

SYSTEM_PROMPT = GEMINI_VISION_SYSTEM_PROMPT


# ─────────────────────────────────────────────────────────────────────
# Phase O.6 — single-pass-only suffix
# ─────────────────────────────────────────────────────────────────────
SYSTEM_PROMPT_ONE_PASS_SUFFIX = (
    "\n\nInclude `region`: {\"bbox\": [ymin, xmin, ymax, xmax], \"confidence\": float, \"is_full_frame\": bool}.\n"
    "• 0..1000 grid. Flat lay: bbox=[0, 0, 1000, 1000], is_full_frame=true.\n"
    "• Worn/multi: tight box on garment (exclude skin). Omit if >80% occluded."
)


def _build_system_prompt(*, provider: str = "gemini", one_pass: bool = False, user_gender: str | None = None) -> str:
    """Return the system prompt for Gemini garment vision analysis."""
    prompt = GEMINI_VISION_SYSTEM_PROMPT
    if one_pass:
        return prompt + SYSTEM_PROMPT_ONE_PASS_SUFFIX
    return prompt


# ─────────────────────────────────────────────────────────────────────
# Mass Closet & Pile Pipeline Structured JSON Schema (Gemini 3.5 Flash)
# Uses DressApp's canonical 17-field garment taxonomy + bbox + reconstruction_prompt
# in OpenAPI 3.0 / google-genai response_schema format.
# ─────────────────────────────────────────────────────────────────────
MASS_CATALOG_ITEM_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": [
        "slot_index",
        "is_clothing",
        "name",
        "title",
        "caption",
        "category",
        "sub_category",
        "item_type",
        "gender",
        "dress_code",
        "season",
        "colors",
        "fabric_materials",
        "pattern",
        "state",
        "condition",
        "quality",
        "tags",
        "bbox",
        "reconstruction_prompt",
    ],
    "properties": {
        "slot_index": {
            "type": "integer",
            "description": "0-based sequential index of this cataloged garment in the rack or pile.",
        },
        "is_clothing": {
            "type": "boolean",
            "description": "True for wearable garments/footwear/bags/accessories.",
        },
        "name": {
            "type": "string",
            "description": "2-5 descriptive words: [Color] [Material/Pattern] [Specific Cut/Type].",
        },
        "title": {
            "type": "string",
            "description": "Display title matching name.",
        },
        "caption": {
            "type": "string",
            "description": "Concise 1-sentence description of the garment (<=20 words), explicitly stating strap style for dresses/tops.",
        },
        "category": {
            "type": "string",
            "enum": [
                "Top",
                "Bottom",
                "Outerwear",
                "Full Body",
                "Footwear",
                "Accessories",
                "Underwear",
            ],
        },
        "sub_category": {
            "type": "string",
            "enum": [
                "T-Shirt", "Shirt", "Sweater", "Hoodie", "Polo", "Blouse", "Tank Top", "Camisole", "Crop Top", "Bralette", "Halter Top",
                "Jeans", "Pants", "Shorts", "Skirt", "Sweatpants",
                "Dresses", "Ball Gowns", "Evening Gowns", "Mermaid Dresses", "A-Line Dresses", "Fit & Flare Dresses", "Empire Dresses", "Bodycon Dresses", "Sheath Dresses", "Wrap Dresses", "Shirt Dresses", "Slip Dresses", "Cocktail Dresses", "Maxi Dresses", "Midi Dresses", "Mini Dresses", "Suits", "Jumpsuit",
                "Galabiya", "Kaftan", "Thobe", "Abaya", "Kurta", "Sherwani", "Achkan", "Bandhgala", "Nehru Jacket", "Sari", "Lehenga",
                "Hanbok", "Kimono", "Dirndl", "Guayabera",
                "Coat", "Jacket", "Blazer", "Cardigan", "Vest", "Capes & Ponchos", "Poncho", "Cape", "Shawl",
                "Oxfords", "Loafers", "Boots", "Sandals", "Sneakers", "Heels", "Pumps", "Flats",
                "Handbag", "Crossbody Bag", "Sunglasses", "Belts", "Headwear", "Scarves & Wraps", "Gloves",
            ],
        },
        "item_type": {
            "type": "string",
            "description": "Detailed silhouette/cut (e.g. 'Ribbed Knit Cardigan', 'Pleated Midi Skirt', 'Button-Up Oxford Shirt').",
        },
        "brand": {"type": "string", "nullable": True},
        "gender": {
            "type": "string",
            "enum": ["men", "women", "unisex", "kids"],
        },
        "dress_code": {
            "type": "string",
            "enum": [
                "casual", "smart-casual", "business",
                "formal", "athletic", "traditional",
            ],
        },
        "fit": {
            "type": "string",
            "nullable": True,
            "enum": ["slim", "regular", "loose", "oversized", "flared"],
        },
        "season": {
            "type": "array",
            "items": {
                "type": "string",
                "enum": ["spring", "summer", "fall", "winter", "all"],
            },
        },
        "tradition": {"type": "string", "nullable": True},
        "colors": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["name", "pct"],
                "properties": {
                    "name": {"type": "string"},
                    "pct": {"type": "integer"},
                },
            },
        },
        "fabric_materials": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["name", "pct"],
                "properties": {
                    "name": {
                        "type": "string",
                        "enum": [
                            "Cotton", "Leather", "Faux Leather", "Suede", "Wool", "Cashmere",
                            "Denim", "Silk", "Satin", "Linen", "Polyester", "Nylon",
                            "Spandex", "Viscose", "Rayon", "Canvas", "Acrylic", "Velvet",
                            "Chiffon", "Fleece", "Tweed", "Corduroy", "Synthetic", "Rubber",
                        ],
                    },
                    "pct": {"type": "integer"},
                },
            },
        },
        "pattern": {
            "type": "string",
            "enum": [
                "camouflage", "printed", "geometric", "striped", "plaid", "floral", "herringbone",
                "polka", "polka_dot", "paisley", "animal_print",
                "graphic", "tie_dye", "abstract", "solid", "embroidered",
            ],
        },
        "state": {
            "type": "string",
            "enum": ["new", "used"],
            "description": "Physical wear state assessed strictly from the original uploaded closet/pile photo.",
        },
        "condition": {
            "type": "string",
            "enum": ["bad", "fair", "good", "excellent"],
            "description": "Physical condition assessed strictly from the original uploaded closet/pile photo.",
        },
        "quality": {
            "type": "string",
            "enum": ["budget", "mid", "premium", "luxury"],
            "description": "Fabric & construction quality tier assessed strictly from the original uploaded closet/pile photo.",
        },
        "size": {"type": "string", "nullable": True},
        "price_cents": {"type": "integer", "nullable": True},
        "repair_advice": {
            "type": "string",
            "nullable": True,
            "description": "Care, steaming, pressing, or repair advice based on the garment's real physical state in the uploaded photo.",
        },
        "tags": {
            "type": "array",
            "items": {"type": "string"},
        },
        "bbox": {
            "type": "array",
            "items": {"type": "integer"},
            "description": "[ymin, xmin, ymax, xmax] bounding box of this garment in the original photo on a 0..1000 scale.",
        },
        "reconstruction_prompt": {
            "type": "string",
            "description": "Detailed visual specification of the full unfolded garment (neckline, sleeves, buttons, weave, pattern, exact color shades, hem) for studio flat-lay reconstruction.",
        },
        "footwear_anatomy": {
            "type": "object",
            "nullable": True,
            "description": "Populate ONLY when category=='Footwear' (null for non-footwear).",
            "properties": {
                "silhouette": {
                    "type": "string",
                    "nullable": True,
                    "enum": [
                        "t_strap", "thong_flipflop", "slide_single", "slide_double",
                        "criss_cross", "ankle_strap", "gladiator", "fisherman",
                        "sport_velcro", "slingback", "wedge_sandal", "closed_shoe",
                    ],
                },
                "sole_type": {
                    "type": "string",
                    "nullable": True,
                    "enum": [
                        "flat_leather", "contoured_cork", "flatform", "wedge",
                        "block_heel", "stiletto", "lug_sole", "athletic",
                    ],
                },
                "heel_height_cm": {"type": "number", "nullable": True},
                "platform_height_cm": {"type": "number", "nullable": True},
                "toe_style": {
                    "type": "string",
                    "nullable": True,
                    "enum": [
                        "open_round", "open_square", "open_almond", "thong_post",
                        "toe_ring", "peep_toe", "closed_round", "closed_pointed",
                    ],
                },
                "forefoot_strap": {
                    "type": "string",
                    "nullable": True,
                    "enum": [
                        "none", "toe_post_only", "v_thong", "single_band",
                        "double_band", "criss_cross", "multi_thin", "caged",
                    ],
                },
                "instep_strap": {
                    "type": "string",
                    "nullable": True,
                    "enum": [
                        "none", "t_stem", "scalloped_v_collar", "buckle_band",
                        "double_buckle", "criss_cross", "ring_bridge", "caged",
                    ],
                },
                "back_style": {
                    "type": "string",
                    "nullable": True,
                    "enum": [
                        "open_backless", "slingback", "ankle_strap",
                        "open_heel_cup", "closed_heel_counter", "lace_up_calf",
                    ],
                },
                "strap_width": {
                    "type": "string",
                    "nullable": True,
                    "enum": ["delicate", "medium", "wide"],
                },
                "hardware": {
                    "type": "array",
                    "items": {
                        "type": "string",
                        "enum": [
                            "none", "micro_studs", "metal_ring", "buckle",
                            "ankle_buckle", "chain", "bow", "rhinestones",
                        ],
                    },
                },
            },
        },
        "garment_anatomy": {
            "type": "object",
            "nullable": True,
            "description": "Populate ONLY for Top, Bottom, Outerwear, or Full Body (null for Footwear/Accessories).",
            "properties": {
                "hem_landmark": {
                    "type": "string",
                    "nullable": True,
                    "enum": [
                        "underbust", "cropped", "waist", "high_hip", "hip",
                        "upper_thigh", "mid_thigh", "above_knee", "knee",
                        "below_knee", "mid_calf", "ankle", "floor",
                    ],
                },
                "sleeve_length": {
                    "type": "string",
                    "nullable": True,
                    "enum": ["sleeveless", "cap", "short", "elbow", "three_quarter", "long"],
                },
                "neckline": {
                    "type": "string",
                    "nullable": True,
                    "enum": [
                        "crew", "v_neck", "scoop", "square", "boat_neck", "off_shoulder", "collar",
                        "mandarin", "turtleneck", "strapless", "sweetheart",
                        "halter", "one_shoulder", "open_lapel",
                    ],
                },
                "silhouette_shape": {
                    "type": "string",
                    "nullable": True,
                    "enum": ["fitted", "straight", "a_line", "flared", "mermaid", "boxy", "draped"],
                },
                "has_front_opening": {"type": "boolean", "nullable": True},
                "side_slits": {
                    "type": "string",
                    "nullable": True,
                    "enum": ["none", "short", "knee", "thigh"],
                },
                "strap_style": {
                    "type": "string",
                    "nullable": True,
                    "enum": ["none", "strapless", "spaghetti", "thin", "wide", "racerback", "cap", "halter", "one_shoulder"],
                },
            },
        },
    },
}

MASS_CATALOG_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["scene_type", "items"],
    "properties": {
        "scene_type": {
            "type": "string",
            "enum": ["hanging_closet", "garment_pile", "mixed"],
        },
        "items": {
            "type": "array",
            "items": MASS_CATALOG_ITEM_SCHEMA,
        },
    },
}


# Human-readable names for each supported UI language (matches
# frontend/src/lib/i18n.js). Enum-ish values and JSON keys MUST stay in
# English so downstream Pydantic validation never 422s.
_LANG_NAMES = {
    "en": "English",
    "he": "Hebrew",
    "ar": "Arabic",
    "es": "Spanish",
    "fr": "French",
    "de": "German",
    "it": "Italian",
    "pt": "Portuguese",
    "ru": "Russian",
    "zh": "Chinese (Simplified)",
    "ja": "Japanese",
    "hi": "Hindi",
    "nl": "Dutch",
}


def _language_directive(code: str | None) -> str:
    """No-op now — the language directive lives at the top of the
    user message (see :func:`_user_prompt`), matching the proven
    pattern used by ``stylist_brain``. Kept as a callable so the rest
    of ``analyze()`` doesn't need to branch on language.
    """
    return ""


def _gemini_user_prompt(
    code: str | None = None,
    user_gender: str | None = None,
    *,
    segformer_hint: str | None = None,
    color_hint: str | None = None,
) -> str:
    """Build the compact SegFormer-grounded user-message prompt for Gemini analyze()."""
    from app.services.translation_service import normalize_lang

    parts: list[str] = []
    code_norm = normalize_lang(code)
    if code_norm == "en":
        parts.append(
            "**OUTPUT LANGUAGE = English (en).** Write ALL free-text fields (`name`, `title`, `caption`, `tags`, `repair_advice`, `sub_category`, `item_type`, `colors[*].name`, `fabric_materials[*].name`) in fluent English. All color names (e.g. 'Black', NOT 'Negro') and fabric materials (e.g. 'Suede', 'Rubber', NOT 'Ante', 'Caucho') MUST be in English. Keep JSON keys and enum tokens in English."
        )
    else:
        lang_name = _LANG_NAMES.get(code_norm, code_norm)
        parts.append(
            f"**OUTPUT LANGUAGE = {lang_name} ({code_norm}).** Write free-text fields (`name`, `title`, `caption`, `tags`, `repair_advice`, `sub_category`, `item_type`, `colors[*].name`, `fabric_materials[*].name`) in fluent {lang_name}; keep JSON keys and enum tokens in English."
        )
    parts.append("Analyze this SegFormer-isolated garment crop and return raw JSON only.")
    if segformer_hint:
        human = _SEGFORMER_KIND_HUMAN_LABEL.get(segformer_hint.strip().lower(), segformer_hint)
        parts.append(f"• SegFormer crop hint: {human}.")
    if color_hint:
        parts.append(f"• {color_hint}")
    if user_gender in ("men", "women"):
        parts.append(f"• Wardrobe gender preference: '{user_gender}'.")
    return "\n".join(parts)


def _extract_json(raw: str) -> dict[str, Any] | list[dict[str, Any]]:
    """Pull the JSON payload out of a model response.

    Returns either:
      * dict  — the typical single-garment response, OR
      * list[dict] — VLM can return a JSON array when the
        photo contains multiple garments. Callers that expect a single
        item should handle the list case (see ``analyze()``).
    """
    if not raw:
        return {}

    # 1) ```json fenced``` — prefer array form, then object.
    for pattern in (r"```(?:json)?\s*(\[.*?\])\s*```", r"```(?:json)?\s*(\{.*?\})\s*```"):
        m = re.search(pattern, raw, flags=re.S)
        if m:
            try:
                return json.loads(m.group(1))
            except Exception:  # noqa: BLE001
                pass

    # 2) Bare array: take the outermost [...] span.
    a_first = raw.find("[")
    a_last = raw.rfind("]")
    o_first = raw.find("{")
    o_last = raw.rfind("}")

    # Prefer array if it brackets an object (i.e. real list-of-garments,
    # not just a stray "[" inside a string field). Heuristic: the array
    # span must enclose at least one "{".
    if (
        a_first != -1 and a_last != -1 and a_last > a_first
        and (o_first == -1 or a_first < o_first <= a_last)
    ):
        try:
            return json.loads(raw[a_first : a_last + 1])
        except Exception:  # noqa: BLE001
            pass

    # 3) Bare object.
    if o_first != -1 and o_last != -1 and o_last > o_first:
        try:
            return json.loads(raw[o_first : o_last + 1])
        except Exception:  # noqa: BLE001
            pass

    # 4) Last resort — model returned valid JSON with no surrounding text.
    try:
        return json.loads(raw)
    except Exception:  # noqa: BLE001
        pass

    # 5) Fallback for unclosed or truncated JSON arrays / objects
    scanned_objs, _ = _scan_complete_json_objects(raw)
    if scanned_objs:
        if raw.lstrip().startswith("[") or len(scanned_objs) > 1:
            return scanned_objs
        return scanned_objs[0]

    return {}


GROUP_ANALYZE_SYSTEM_PROMPT = (
    "Analyze multiple views of the same garment. 'host'=front view; 'members'=back/profile views.\n"
    "1. Tag views: 'Front', 'Back', 'Profile' in `tags`.\n"
    "2. Refine host metadata with details visible in member views; correct member metadata.\n"
    'Return raw JSON in requested language:\n'
    '{"items": [{"id": str, "group_role": "host"|"member", "view_tag": "Front"|"Back"|"Profile", "updates": {...}}]}'
)


DETECT_SYSTEM_PROMPT = (
    "Detect visible wearable fashion items (clothing, outerwear, footwear, bags, accessories, jewelry). Ignore body and background.\n"
    "• Discard non-wearable items: water bottles, cups, flasks, phones, keys, cameras, food, furniture.\n"
    "• Tight bbox [ymin, xmin, ymax, xmax] in 0..1000 grid. Pairs=1 box. Bags=bag body only. No duplicate boxes.\n"
    'Return raw JSON: {"items": [{"label": "name", "kind": "garment"|"outerwear"|"footwear"|"bag"|"accessory"|"jewelry", "bbox": [ymin, xmin, ymax, xmax]}]}\n'
    'If uncertain: {"items": [{"label": "garment", "kind": "garment", "bbox": [0, 0, 1000, 1000]}]}'
)



def _scan_complete_json_objects(
    text: str, start_pos: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    """Patch M19 (May 2026) — streaming JSON-array object scanner.

    Walks ``text[start_pos:]`` looking for top-level ``{...}`` objects
    inside an outer JSON array (the response shape produced by
    :meth:`GarmentVisionService.analyze_batch_stream`). Returns:

        (objects_found, next_start_pos)

    where ``next_start_pos`` is the byte offset just past the last
    complete object. Callers stash that offset between chunks and pass
    it in as ``start_pos`` next time so we never re-parse a
    successfully-extracted region.

    The scanner is brace-counting plus quote-tracking — deliberately
    tiny (no ``ijson`` dependency) and tolerant of leading whitespace,
    fenced code blocks before ``[``, trailing commas / whitespace
    between entries, and partial / truncated final objects (left in
    the buffer for a later call).
    """
    pos = start_pos
    n = len(text)
    objects: list[dict[str, Any]] = []
    depth = 0
    obj_start = -1
    in_string = False
    escape = False

    while pos < n:
        c = text[pos]
        if escape:
            escape = False
            pos += 1
            continue
        if in_string:
            if c == "\\":
                escape = True
            elif c == '"':
                in_string = False
            pos += 1
            continue
        if c == '"':
            in_string = True
            pos += 1
            continue
        if c == "{":
            if depth == 0:
                obj_start = pos
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0 and obj_start >= 0:
                blob = text[obj_start : pos + 1]
                try:
                    obj = json.loads(blob)
                    if isinstance(obj, dict):
                        objects.append(obj)
                except Exception:  # noqa: BLE001
                    pass
                obj_start = -1
                pos += 1
                start_pos = pos
                continue
        pos += 1

    return objects, start_pos


_SEGFORMER_KIND_HUMAN_LABEL: dict[str, str] = {
    "outerwear": "Outerwear (coat / jacket / blazer / poncho / cape)",
    "top": "Top or Outerwear (upper-body garment)",
    "bottom": "Bottom (pants / jeans / skirt / shorts)",
    "dress": "Full Body (dress / jumpsuit) or Long Outerwear (coat / abaya)",
    "footwear": "Footwear (shoes / boots / sneakers / sandals / heels)",
    "accessory": "Accessories (belt / gloves / scarf / sunglasses / bag)",
    "headwear": "Accessories / Headwear (hat / cap / beanie / hijab / headscarf / turban — NEVER Scarf)",
    "hijab": "Accessories / Headwear (hijab / headscarf / shayla / khimar — NEVER Scarf or Outerwear)",
    "bag": "Accessories / Bag (handbag / tote / backpack / purse)",
    "glove": "Accessories / Gloves (gloves / mittens / ski gloves)",
    "gloves": "Accessories / Gloves (gloves / mittens / ski gloves)",
    "cape": "Outerwear / Capes & Ponchos (poncho / cape / shawl — NEVER Polo)",
    "poncho": "Outerwear / Capes & Ponchos (poncho / cape — NEVER Polo)",
    "cardigan": "Outerwear / Knitwear (cardigan / open-front knit)",
    "sweater": "Outerwear / Knitwear (sweater / pullover / knit)",
    "jacket": "Outerwear (jacket / blazer)",
    "coat": "Outerwear (coat / trench / overcoat)",
    "shirt": "Top (shirt / blouse / polo / t-shirt)",
    "t-shirt": "Top (t-shirt / tee / polo)",
    "vest": "Top or Outerwear (vest / waistcoat / gilet)",
    "pants": "Bottom (pants / trousers / jeans / chinos)",
    "shorts": "Bottom (shorts)",
    "skirt": "Bottom (skirt — continuous hem, no leg division)",
    "jumpsuit": "Full Body (jumpsuit / romper)",
    "shoes": "Footwear (shoes / sneakers / boots / loafers / heels)",
    "belt": "Accessories (belt)",
    "scarf": "Accessories (scarf / wrap / shawl)",
    "hat": "Accessories / Headwear (hat / cap / beanie)",
    "sunglasses": "Accessories / Eyewear (sunglasses / glasses)",
}


def _build_batch_prompts(
    *,
    n: int,
    language: str | None,
    kind_hints: list[str | None] | None = None,
    color_hints: list[str | None] | None = None,
    user_gender: str | None = None,
    model_gender: str | None = None,
    islamic_outfit_hint: bool = False,
) -> tuple[str, str]:
    """Build ``(system_prompt, user_text)`` for a batched garment analysis."""
    from .validation import resolve_garment_gender
    norm_model = resolve_garment_gender(model_gender)
    norm_gender = norm_model or resolve_garment_gender(user_gender)
    gender_rule = ""
    if norm_model in ("men", "women"):
        gender_rule = (
            f"• HUMAN MODEL OUTFIT GENDER: All garments in this outfit are worn by a visible {norm_model} model. "
            f"Set the gender of every garment in this outfit to '{norm_model}'. "
            f"Do NOT classify any garment from this {norm_model}'s outfit as the opposite gender.\n"
        )
    else:
        norm_u = resolve_garment_gender(user_gender)
        user_fallback_hint = f" If uncertain/basic, use '{norm_u}'." if norm_u in ("men", "women") else ""
        gender_rule = (
            "• Garment gender: Analyze criteria strictly ('women' for feminine/floral, 'men' for masculine cuts, 'unisex' for neutral basics)."
            f"{user_fallback_hint} Never default to 'men'.\n"
        )

    hint_block = ""
    if kind_hints and len(kind_hints) == n:
        bullets = []
        for i, k in enumerate(kind_hints, 1):
            c_hint = (
                color_hints[i - 1]
                if (color_hints and i - 1 < len(color_hints) and color_hints[i - 1])
                else None
            )
            human = _SEGFORMER_KIND_HUMAN_LABEL.get(k.strip().lower(), k) if k else None
            if human and c_hint:
                bullets.append(f"  - Image {i}: {human} | {c_hint}")
            elif human:
                bullets.append(f"  - Image {i}: {human}")
            elif c_hint:
                bullets.append(f"  - Image {i}: {c_hint}")
        if bullets:
            hint_block = (
                "\nSEGFORMER CROP HINTS:\n"
                + "\n".join(bullets)
                + "\nKeep wearable accessories (gloves, mittens, scarves, hats, belts, bags, sunglasses) with is_clothing: true and category: 'Accessories'. Discard only non-wearable objects (bottles/cups/phones) with is_clothing: false."
            )

    user_parts = []
    code = (language or "en").lower()
    if code == "en":
        user_parts.append("**OUTPUT LANGUAGE: English (en).** All strings, colors, materials, titles, captions in fluent English. Keys/enums in English.")
    elif code in ("he", "iw"):
        user_parts.append("**OUTPUT LANGUAGE: Hebrew (עברית).** Strings in fluent Hebrew. Keys/enums in English. Rules: NEVER use 'ניוד' (use \"בז' בהיר\" or \"בז'\" instead); use authentic Hebrew fashion terms ('מכווצת' for ruched/gathered/draped, 'קפלים' for pleated, 'מדורגת' for tiered/layered) and NEVER invent non-existent words like 'מנוספת'.")
    elif code == "ar":
        user_parts.append("**OUTPUT LANGUAGE: Arabic (العربية).** Strings in fluent Arabic. Keys/enums in English.")
    else:
        lang_name = _LANG_NAMES.get(code, code)
        user_parts.append(f"**OUTPUT LANGUAGE: {lang_name} ({code}).** Strings in fluent {lang_name}. Keys/enums in English.")

    user_parts.append(f"BATCH: Analyze {n} crop(s) (indices 0..{n-1}). Return JSON array of {n} objects with 'slot_index'.")
    user_parts.append("• Analyze each SegFormer crop independently (garment fabric pixels ONLY; ignore hangers, background surfaces, and adjacent crop bleed). Zero English leaks in non-English modes.")
    if islamic_outfit_hint:
        user_parts.append(
            "• TRADITIONAL ISLAMIC ATTIRE CONTEXT: This outfit includes a draped head covering paired with a full-length dress/robe. "
            "Check if this is a Hijab + Abaya (An Abaya is a modest, solid-colored dress covering neck to toes and arms to wrists, obscuring body contours — NEVER label an Abaya as a 'Maxi Dress'). "
            "If traditional Islamic attire is present, set `dress_code: 'traditional'` and `tradition: 'Islamic'`."
        )
    if hint_block:
        user_parts.append(hint_block)

    user_text = "\n".join(user_parts)

    system_prompt = _build_system_prompt(provider="gemini", one_pass=False, user_gender=norm_gender)
    if gender_rule:
        system_prompt = f"{system_prompt}\n{gender_rule}"
    return system_prompt, user_text


def _build_mass_catalog_prompts(
    *,
    language: str | None = None,
    user_gender: str | None = None,
    max_items: int = 15,
) -> tuple[str, str]:
    """Build ``(system_prompt, user_text)`` for the Mass Closet & Pile pipeline (Gemini 3.5 Flash)."""
    from .validation import resolve_garment_gender

    norm_gender = resolve_garment_gender(user_gender)
    base_sys = _build_system_prompt(provider="gemini", one_pass=False, user_gender=norm_gender)

    mass_sys = (
        f"{base_sys}\n\n"
        "MASS CLOSET & PILE RULES:\n"
        f"1. Scan systematically (left-to-right on rods/racks; top-to-bottom on piles) and catalog up to {max_items} distinct garments or shoe pairs (treat a matching pair of shoes as 1 Footwear entry).\n"
        "2. Ground-Truth Condition: Score `state`, `condition`, `quality`, and `repair_advice` strictly from visible fabric texture, wrinkles, pilling, and stains in THIS photo.\n"
        "3. `bbox`: `[ymin, xmin, ymax, xmax]` (0..1000) tightly enclosing each item.\n"
        "4. `reconstruction_prompt`: 20-35 word visual blueprint (exact color shade, weave/knit, pattern, collar, sleeves, closures, hem) for a vertical unfolded flat-lay product shot.\n"
        f"5. Gender & Hoodies: Default `gender` to '{norm_gender or 'unisex'}' unless exclusively opposite-sex. Hooded garments -> `category:'Outerwear', sub_category:'Hoodie', item_type:'Zip Hoodie'|'Hoodie'` (never T-Shirt/Sweater)."
    )

    user_parts: list[str] = []
    code = (language or "en").lower()
    if code == "en":
        user_parts.append(
            "OUTPUT LANGUAGE: English (en). All free-text (`name`, `title`, `caption`, `tags`, `repair_advice`, `colors[*].name`, `fabric_materials[*].name`) in fluent English."
        )
    else:
        lang_name = _LANG_NAMES.get(code, code)
        user_parts.append(
            f"OUTPUT LANGUAGE: {lang_name} ({code}). Localize `name, title, caption, tags, repair_advice`; keep `reconstruction_prompt` and JSON keys/enums in English."
        )

    user_parts.append(
        f"Catalog up to {max_items} distinct garments. Return JSON with `scene_type` and `items`."
    )
    return mass_sys, "\n".join(user_parts)



