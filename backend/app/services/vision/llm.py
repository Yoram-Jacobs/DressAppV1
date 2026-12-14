from __future__ import annotations
import logging
logger = logging.getLogger(__name__)

import json
import re
from typing import Any
from app.config import settings
from app.services.keyed_prompts import PROMPT_GARMENT_VISION, KEY_GARMENT_VISION
from .validation import _coerce_single_garment, _coerce_enums



async def _call_gemma_space(
    *,
    system_prompt: str,
    user_text: str,
    image_b64_jpeg: str | None = None,
    max_tokens: int = 512,
    temperature: float = 0.1,
    timeout: float | None = None,
    json_schema: dict[str, Any] | None = None,
    think: bool = False,
    id_slot: int | None = None,
    model: str = "garment_vision",
    adapter: str | None = None,
) -> str:
    """Phase O.3 — call the self-hosted Gemma-4 E2B/E4B HF Space.

    The Space exposes a FastAPI ``/predict`` endpoint that wraps
    llama-cpp-python / llama-server. Supports both multimodal vision
    and pure text completions (outfit stylist, recommendations).
    """
    space_url = (settings.EYES_GEMMA_SPACE_URL or "").rstrip("/")
    if not space_url:
        raise RuntimeError("EYES_GEMMA_SPACE_URL not configured.")

    # Build OpenAI-compatible messages with multimodal format
    messages = []
    
    # System message
    messages.append({"role": "system", "content": system_prompt})
    
    # User message with optional image and text
    user_content = []
    if image_b64_jpeg:
        user_content.append({"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{image_b64_jpeg}"}})
    user_content.append({"type": "text", "text": user_text})
    messages.append({"role": "user", "content": user_content})
    
    # Build the payload in OpenAI-compatible format for the eyes proxy
    payload: dict[str, Any] = {
        "model": model,
        "adapter": adapter or model,
        "messages": messages,
        "max_tokens": min(int(max_tokens), 4096),
        "temperature": float(temperature),
        "json_mode": True,
        "repeat_penalty": 1.1,
        "enable_thinking": bool(think),
        "think": bool(think),
        "reasoning_budget": 0 if not think else 500,
        "chat_template_kwargs": {"enable_thinking": bool(think)},
        "reasoning_format": "none" if not think else "deepseek",
    }
    if id_slot is not None:
        payload["id_slot"] = id_slot
    if json_schema is not None:
        # The dressapp-eyes proxy should forward this to llama-server's
        # OpenAI-compatible response_format. Unknown to older proxies
        # → ignored harmlessly.
        payload["json_schema"] = json_schema
        payload["response_format"] = {
            "type": "json_schema",
            "json_schema": {
                "name": "eyes_garment_response",
                "strict": True,
                "schema": json_schema,
            },
        }
    headers: dict[str, str] = {"Content-Type": "application/json"}
    # Bearer auth between backend and the Eyes service. Uses the
    # dedicated ``EYES_API_TOKEN`` only (a random 32-byte secret
    # generated with ``openssl rand -hex 32``). The legacy
    # ``EYES_HF_TOKEN`` fallback was removed in May 2026 — Eyes
    # never authenticates against HuggingFace at runtime. See
    # ``quarantine/2026-05-sabotage/READ_THIS_FIRST.md``.
    bearer = settings.EYES_API_TOKEN
    if bearer:
        headers["Authorization"] = f"Bearer {bearer}"

    timeout_s = float(
        timeout if timeout is not None else settings.EYES_GEMMA_TIMEOUT_S
    )

    try:
        import httpx
        async with httpx.AsyncClient(timeout=timeout_s) as cli:
            resp = await cli.post(
                f"{space_url}/predict", json=payload, headers=headers,
            )
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(f"Gemma Space network error: {exc}") from exc

    if resp.status_code != 200:
        raise RuntimeError(
            f"Gemma Space {resp.status_code}: {resp.text[:300]}"
        )
    try:
        body = resp.json()
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(f"Gemma Space non-JSON response: {exc}") from exc

    output = (body or {}).get("output")
    if not output or not isinstance(output, str):
        # Surface the empty-output condition together with the
        # adjacent metadata so logs immediately reveal whether the
        # Space ran in vision_disabled mode or just generated zero
        # tokens. Common Phase-1 case: vision_disabled=true while
        # the caller passed only an image (no text grounding).
        meta = {
            "output_type": type(output).__name__,
            "output_preview": (str(output)[:120] if output is not None else None),
            "vision_disabled": (body or {}).get("vision_disabled"),
            "vision_used": (body or {}).get("vision_used"),
            "tokens_completion": (body or {}).get("tokens_completion"),
            "finish_reason": (body or {}).get("finish_reason"),
        }
        raise RuntimeError(
            f"Gemma Space empty/invalid output ({meta})"
        )
    if body.get("vision_disabled"):
        # Phase-1 expected state — log once per call so we can spot
        # how often we're degrading. Not an error.
        logger.info(
            "Gemma Space replied with vision_disabled=true (Phase 1 text-only)."
        )
    logger.info(
        "Gemma Space OK tokens=%s+%s elapsed_ms=%s",
        body.get("tokens_prompt"),
        body.get("tokens_completion"),
        body.get("elapsed_ms"),
    )
    return output



# Canonical Gemini Vision prompt (compact, SegFormer-anchored 17-field specification)
GEMINI_VISION_SYSTEM_PROMPT = (
    "You are The Eyes — DressApp's visual garment analyst. Input is a SegFormer garment crop (or single-garment photo). Output ONLY raw JSON (object or array).\n"
    "• CROP & HANGER/BACKGROUND REJECTION: Describe ONLY target garment fabric pixels. Ignore hangers (hooks, wooden/plastic bars), mannequin parts, border bleed, and background surfaces (sheets, carpets, floors, tables). NEVER mistake a V-neck hanger for a collar/Polo. Draped sleeveless open-knit/fringed V-neck is 'Poncho'|'Cape' (`sub_category:'Capes & Ponchos'|'Poncho'`), NEVER 'Polo'.\n"
    "• NON-CLOTHING: Only strictly non-wearable objects (bottles, mugs, cups, phones, keys, furniture, electronics) -> `is_clothing:false, sub_category:'non-clothing', item_type:'non-clothing', title:'Unidentifiable'`. All wearable fashion accessories (gloves, mittens, scarves, hats, hijabs, headscarves, belts, sunglasses, bags) are ALWAYS `is_clothing:true, category:'Accessories'` — NEVER mark gloves or accessories as `non-clothing`.\n"
    "• LANGUAGE & VOICE: Default language is English (en). When OUTPUT LANGUAGE is specified, localize `name, title, caption, tags, repair_advice, sub_category, item_type, colors[*].name, fabric_materials[*].name` to OUTPUT LANGUAGE; otherwise emit strictly English (never output Spanish, French, or other non-English tokens unless requested). Keep JSON keys/enums in English. In Hebrew, NEVER use 'ניוד' (use \"בז' בהיר\" or \"בז'\" instead); use authentic Hebrew fashion terminology (e.g. 'מכווצת' for ruched/gathered/draped, 'קפלים' for pleated, 'מדורגת' for tiered/layered) and NEVER invent non-existent words like 'מנוספת'. Direct editorial voice (no hedging/emojis/hashtags).\n"
    "• name & title: 2-5 unique words: `[Color] [Material/Cut] [Core Garment]`. Never generic. caption: 1 sentence (<=15 words).\n"
    "• category: 'Top'|'Bottom'|'Outerwear'|'Full Body'|'Footwear'|'Accessories'|'Underwear' (apparel is NEVER 'Accessories'; shirts/tees/polos/blouses='Top'; coats/jackets/blazers/sweaters/cardigans/hoodies/ponchos/capes='Outerwear'; dresses/jumpsuits='Full Body'; gloves/mittens/scarves/hats/hijabs/headscarves/belts/bags/sunglasses='Accessories').\n"
    "• sub_category & item_type: ('T-Shirt','Shirt','Polo','Sweater','Cardigan','Poncho','Blouse','Kurta','Jeans','Pants','Chinos','Cargo Pants','Sweatpants','Shorts','Skirt','Dresses','Jumpsuits','Coat','Jacket','Blazer','Sherwani','Sneakers','Boots','Heels','Pumps','Loafers','Oxfords','Sandals','Handbag','Bags','Sunglasses','Belts','Headwear','Hijab','Scarves & Wraps','Gloves'). NEVER label a Hijab/Shayla/Khimar/Tichel/Mitpachat/Headscarf/Turban as 'Scarf' or 'Scarves & Wraps' — ALWAYS use category='Accessories', sub_category='Headwear', item_type='Hijab' (or 'Headscarf'/'Turban') and include 'Hijab' in name/title.\n"
    "• Unworn flat-lay draped cloth (bed/floor/table): inspect for hijab cues (lightweight jersey/chiffon/modal/crepe weave, rolled/serged/lace hem, curved instant-hijab chin seam, or matching undercap) -> category:'Accessories', sub_category:'Headwear', item_type:'Hijab'; heavy knit/wool/fringed neck scarf or wide woven shawl -> sub_category:'Scarves & Wraps', item_type:'Scarf'|'Shawl'.\n"
    "• Cultural & Abaya vs. Maxi Dress: Kurta/Tunic/Kurti/Guayabera->'Top'; Sherwani/Achkan/Bandhgala/Nehru Jacket->'Outerwear'|'Top' (Mandarin collar; NEVER Blazer); Kaftan/Thobe/Galabiya/Abaya/Saree/Lehenga/Qipao/Hanbok/Kimono/Agbada->'Full Body' (open Abaya/Kaftan/Bisht->'Outerwear'). An Abaya is a modest, solid-colored dress/garment covering the entire body from the neck down to the toes and arms down to the wrists, obscuring body contours (`sub_category:'Abaya'`, `item_type:'Abaya'`, `dress_code:'traditional'`, `tradition:'Islamic'`); NEVER label an Abaya as a `Maxi Dress` (a Maxi Dress has an open neckline and is form-fitting, accentuating body contours). Traditional Islamic attire photos (Hijab/Sheila + Abaya) treat items as `dress_code:'traditional'`, `tradition:'Islamic'`.\n"
    "• colors & fabric_materials: `[{\"name\":str,\"pct\":int}]` summing to 100 (garment fabric ONLY; Coats=Wool/Cashmere/Leather; Non-athletic Footwear=Leather/Suede+Rubber, NEVER Cotton; Knitwear/Ponchos=Cotton/Wool/Acrylic; Jeans=Denim).\n"
    "• pattern: 'solid'|'printed'|'embroidered'|'striped'|'plaid'|'floral'|'geometric'|'polka_dot'|'paisley'|'herringbone'|'animal_print'|'graphic'|'tie_dye'|'abstract'|'camouflage'.\n"
    "• Enums: gender ('men'|'women'|'unisex'|'kids'; casual basics='unisex', never default to 'men'), dress_code ('casual'|'smart-casual'|'business'|'formal'|'athletic'|'traditional'), fit ('slim'|'regular'|'loose'|'oversized'|'flared'; skinny/bodycon/ribbed/fitted='slim', classic/straight/tailored='regular', relaxed/wide-leg/cargo/hoodie/kaftan/galabiya/abaya='loose', baggy/boxy/poncho='oversized', trench/A-line/peplum/bootcut='flared'), season (['spring'|'summer'|'fall'|'winter'|'all']), state ('new'|'used'), condition ('bad'|'fair'|'good'|'excellent'), quality ('budget'|'mid'|'premium'|'luxury'), brand/size/tradition ('Islamic','South Asian / Indian','Jewish','East Asian', etc. when traditional; else null)/price_cents/repair_advice (null unless visible), tags (3-6).\n"
    "• Footwear ONLY (set `footwear_anatomy`:null for non-Footwear): `footwear_anatomy`={silhouette:'t_strap'|'thong_flipflop'|'slide_single'|'slide_double'|'criss_cross'|'ankle_strap'|'gladiator'|'fisherman'|'sport_velcro'|'slingback'|'wedge_sandal'|'closed_shoe', sole_type:'flat_leather'|'contoured_cork'|'flatform'|'wedge'|'block_heel'|'stiletto'|'lug_sole'|'athletic', heel_height_cm:number|null, platform_height_cm:number|null, toe_style:'open_round'|'open_square'|'open_almond'|'thong_post'|'toe_ring'|'peep_toe'|'closed_round'|'closed_pointed', forefoot_strap:'none'|'toe_post_only'|'v_thong'|'single_band'|'double_band'|'criss_cross'|'multi_thin'|'caged', instep_strap:'none'|'t_stem'|'scalloped_v_collar'|'buckle_band'|'double_buckle'|'criss_cross'|'ring_bridge'|'caged', back_style:'open_backless'|'slingback'|'ankle_strap'|'open_heel_cup'|'closed_heel_counter'|'lace_up_calf', strap_width:'delicate'|'medium'|'wide', hardware:['none'|'micro_studs'|'metal_ring'|'buckle'|'ankle_buckle'|'chain'|'bow'|'rhinestones']}.\n"
    "• Clothing ONLY (`Top`|`Bottom`|`Outerwear`|`Full Body`; set `garment_anatomy`:null for Footwear/Accessories/Underwear): `garment_anatomy`={hem_landmark:'cropped'|'waist'|'high_hip'|'hip'|'upper_thigh'|'mid_thigh'|'above_knee'|'knee'|'below_knee'|'mid_calf'|'ankle'|'floor' (Kurta/Sherwani='knee', Robe/Dressing Gown/Trench='below_knee', Blazer/Jacket='hip', Kaftan/Thobe/Abaya/Maxi='ankle'), sleeve_length:'sleeveless'|'cap'|'short'|'elbow'|'three_quarter'|'long', neckline:'crew'|'v_neck'|'scoop'|'square'|'collar'|'mandarin'|'turtleneck'|'strapless'|'sweetheart'|'halter'|'one_shoulder'|'open_lapel', silhouette_shape:'fitted'|'straight'|'a_line'|'flared'|'mermaid'|'boxy'|'draped', has_front_opening:bool, side_slits:'none'|'short'|'knee'|'thigh'}.\n"
    "• Quality: `image_quality_status`='complete'|'needs_completion'|'needs_reconstruction'; set `image_quality_reason` (English) and `reconstruction_prompt` (#F5F2EB product shot) when not 'complete', else null."
)

# Canonical keyed prompt for garment vision workflow on on-prem Eyes / Qwen
SYSTEM_PROMPT = PROMPT_GARMENT_VISION


# ─────────────────────────────────────────────────────────────────────
# Phase O.6 — single-pass-only suffix
# ─────────────────────────────────────────────────────────────────────
SYSTEM_PROMPT_ONE_PASS_SUFFIX = (
    "\n\nInclude `region`: {\"bbox\": [ymin, xmin, ymax, xmax], \"confidence\": float, \"is_full_frame\": bool}.\n"
    "• 0..1000 grid. Flat lay: bbox=[0, 0, 1000, 1000], is_full_frame=true.\n"
    "• Worn/multi: tight box on garment (exclude skin). Omit if >80% occluded."
)


def _build_system_prompt(*, provider: str = "gemini", one_pass: bool = False, user_gender: str | None = None) -> str:
    """Return the system prompt for vision analysis.

    provider in ('gemma', 'eyes', 'dressapp') returns the on-prem model prompt.
    provider == 'gemini' returns the compact SegFormer-anchored Gemini garment analyst prompt.
    """
    if provider in ("gemma", "eyes", "dressapp"):
        prompt = PROMPT_GARMENT_VISION
        if "{DEFAULT_GENDER_HINT}" in prompt:
            from .validation import resolve_garment_gender
            norm_gender = resolve_garment_gender(user_gender) or "unisex"
            prompt = prompt.replace("{DEFAULT_GENDER_HINT}", f"'{norm_gender}'")
        if "Sherwani" not in prompt:
            from app.services.fashion_rules_rag import retrieve_garment_vision_axioms
            rag_axioms = retrieve_garment_vision_axioms()
            if rag_axioms:
                prompt = f"{prompt}\n\n{rag_axioms}"
        if one_pass:
            return prompt + SYSTEM_PROMPT_ONE_PASS_SUFFIX
        return prompt

    prompt = GEMINI_VISION_SYSTEM_PROMPT
    if one_pass:
        return prompt + SYSTEM_PROMPT_ONE_PASS_SUFFIX
    return prompt


# ─────────────────────────────────────────────────────────────────────
# Canonical JSON schema for Eyes responses. Sent to llama-server via
# ``response_format={"type":"json_schema","json_schema":{...}}`` so the
# decoder is grammar-constrained to a valid garment object (or array
# of garment objects). Kept in lockstep with ``SYSTEM_PROMPT``.
#
# The wrapper uses ``oneOf`` so the model can return either a single
# garment object or a JSON array of garment objects, matching the
# user-message instruction. Empty array `[]` is allowed (no garment).
# ─────────────────────────────────────────────────────────────────────
_GARMENT_OBJECT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["is_clothing", "title", "name", "category", "sub_category", "item_type", "caption", "colors", "tags"],
    "additionalProperties": False,
    "properties": {
        "is_clothing": {
            "type": "boolean",
            "description": "True for wearable clothing/footwear/bags/accessories. False for non-clothing objects like water bottles, cups, phones, furniture.",
        },
        "name": {"type": "string"},
        "title": {"type": "string"},
        "caption": {"type": "string", "maxLength": 160},
        "slot_index": {"type": "integer", "description": "0-based index of this crop (0..n-1)"},
        "category": {
            "type": ["string", "null"],
            "enum": [
                "Top", "Bottom", "Outerwear", "Full Body",
                "Footwear", "Accessories", "Underwear", None,
            ],
        },
        "sub_category": {
            "type": "string",
            "enum": [
                "T-Shirt", "Shirt", "Sweater", "Hoodie", "Polo", "Blouse", "Tank Top",
                "Jeans", "Pants", "Shorts", "Skirt", "Sweatpants",
                "Dresses", "Suits", "Jumpsuit",
                "Galabiya", "Kaftan", "Thobe", "Abaya", "Kurta", "Sherwani", "Achkan", "Bandhgala", "Nehru Jacket", "Sari", "Lehenga",
                "Hanbok", "Kimono", "Dirndl", "Guayabera",
                "Coat", "Jacket", "Blazer", "Cardigan", "Vest", "Capes & Ponchos", "Poncho", "Cape", "Shawl",
                "Oxfords", "Loafers", "Boots", "Sandals", "Sneakers", "Heels", "Pumps", "Flats",
                "Handbag", "Crossbody Bag", "Sunglasses", "Belts", "Headwear", "Scarves & Wraps", "Gloves",
            ],
        },
        "item_type": {"type": "string"},
        "brand": {"type": ["string", "null"]},
        "model_gender": {
            "type": ["string", "null"],
            "enum": ["men", "women", None],
        },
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
            "type": ["string", "null"],
            "enum": ["slim", "regular", "loose", "oversized", "flared", None],
        },
        "season": {
            "type": "array",
            "items": {
                "type": "string",
                "enum": ["spring", "summer", "fall", "winter", "all"],
            },
        },
        "tradition": {"type": ["string", "null"]},
        "colors": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["name", "pct"],
                "additionalProperties": False,
                "properties": {
                    "name": {"type": "string"},
                    "pct": {"type": "integer", "minimum": 0, "maximum": 100},
                },
            },
        },
        "fabric_materials": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["name", "pct"],
                "additionalProperties": False,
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
                    "pct": {"type": "integer", "minimum": 1, "maximum": 100},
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
        "state": {"type": "string", "enum": ["new", "used"]},
        "condition": {
            "type": "string",
            "enum": ["bad", "fair", "good", "excellent"],
        },
        "quality": {
            "type": "string",
            "enum": ["budget", "mid", "premium", "luxury"],
        },
        "size": {"type": ["string", "null"]},
        "price_cents": {"type": ["integer", "null"], "minimum": 0},
        "repair_advice": {"type": ["string", "null"]},
        "tags": {
            "type": "array",
            "items": {"type": "string"},
            "minItems": 0,
            "maxItems": 16,
        },
        "image_quality_status": {
            "type": ["string", "null"],
            "enum": ["complete", "needs_completion", "needs_reconstruction", None],
        },
        "image_quality_reason": {"type": ["string", "null"], "description": "Reason if needs completion or reconstruction; null if complete."},
        "reconstruction_prompt": {"type": ["string", "null"], "description": "Prompt for Wardrobe Reconstructor. Must be null if image_quality_status is complete."},
        "footwear_anatomy": {
            "type": ["object", "null"],
            "additionalProperties": False,
            "description": "Structured 3D footwear geometry tags. Populate ONLY when category=='Footwear'; otherwise set to null.",
            "properties": {
                "silhouette": {
                    "type": ["string", "null"],
                    "enum": [
                        "t_strap", "thong_flipflop", "slide_single", "slide_double",
                        "criss_cross", "ankle_strap", "gladiator", "fisherman",
                        "sport_velcro", "slingback", "wedge_sandal", "closed_shoe", None,
                    ],
                },
                "sole_type": {
                    "type": ["string", "null"],
                    "enum": [
                        "flat_leather", "contoured_cork", "flatform", "wedge",
                        "block_heel", "stiletto", "lug_sole", "athletic", None,
                    ],
                },
                "heel_height_cm": {"type": ["number", "null"], "minimum": 0, "maximum": 15},
                "platform_height_cm": {"type": ["number", "null"], "minimum": 0, "maximum": 8},
                "toe_style": {
                    "type": ["string", "null"],
                    "enum": [
                        "open_round", "open_square", "open_almond", "thong_post",
                        "toe_ring", "peep_toe", "closed_round", "closed_pointed", None,
                    ],
                },
                "forefoot_strap": {
                    "type": ["string", "null"],
                    "enum": [
                        "none", "toe_post_only", "v_thong", "single_band",
                        "double_band", "criss_cross", "multi_thin", "caged", None,
                    ],
                },
                "instep_strap": {
                    "type": ["string", "null"],
                    "enum": [
                        "none", "t_stem", "scalloped_v_collar", "buckle_band",
                        "double_buckle", "criss_cross", "ring_bridge", "caged", None,
                    ],
                },
                "back_style": {
                    "type": ["string", "null"],
                    "enum": [
                        "open_backless", "slingback", "ankle_strap",
                        "open_heel_cup", "closed_heel_counter", "lace_up_calf", None,
                    ],
                },
                "strap_width": {
                    "type": ["string", "null"],
                    "enum": ["delicate", "medium", "wide", None],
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
            "type": ["object", "null"],
            "additionalProperties": False,
            "description": "Structured 3D clothing geometry & anatomical hem landmark tags. Populate ONLY for Top, Bottom, Outerwear, or Full Body; otherwise set to null.",
            "properties": {
                "hem_landmark": {
                    "type": ["string", "null"],
                    "enum": [
                        "cropped", "waist", "high_hip", "hip",
                        "upper_thigh", "mid_thigh", "above_knee", "knee",
                        "below_knee", "mid_calf", "ankle", "floor", None,
                    ],
                },
                "sleeve_length": {
                    "type": ["string", "null"],
                    "enum": ["sleeveless", "cap", "short", "elbow", "three_quarter", "long", None],
                },
                "neckline": {
                    "type": ["string", "null"],
                    "enum": [
                        "crew", "v_neck", "scoop", "square", "collar",
                        "mandarin", "turtleneck", "strapless", "sweetheart",
                        "halter", "one_shoulder", "open_lapel", None,
                    ],
                },
                "silhouette_shape": {
                    "type": ["string", "null"],
                    "enum": ["fitted", "straight", "a_line", "flared", "mermaid", "boxy", "draped", None],
                },
                "has_front_opening": {"type": ["boolean", "null"]},
                "side_slits": {
                    "type": ["string", "null"],
                    "enum": ["none", "short", "knee", "thigh", None],
                },
            },
        },
        # ── Phase O.6 — single-pass region info ───────────────────────
        # Optional spatial metadata. Only populated when the caller is
        # the single-pass pipeline (``EYES_ONE_PASS=true``). Legacy
        # multi-call pipelines never request this field, so the schema
        # leaves it out of ``required`` and the existing crops/Gemini
        # paths continue to validate without changes.
        #
        # The bbox is on a normalised 0..1000 grid so the model can
        # answer in pure integers regardless of the source image's
        # resolution; the backend rescales to pixels using the
        # ``size`` it sent in the user message.
        "region": {
            "type": ["object", "null"],
            "additionalProperties": False,
            "required": ["bbox"],
            "properties": {
                "bbox": {
                    "type": "array",
                    "items": {"type": "integer", "minimum": 0, "maximum": 1000},
                    "minItems": 4,
                    "maxItems": 4,
                    "description": (
                        "[ymin, xmin, ymax, xmax] on the 0..1000 normalised "
                        "grid. Origin top-left; ymax > ymin; xmax > xmin."
                    ),
                },
                "confidence": {
                    "type": ["number", "null"],
                    "minimum": 0,
                    "maximum": 1,
                    "description": "Self-reported confidence in the bbox (optional).",
                },
                "is_full_frame": {
                    "type": ["boolean", "null"],
                    "description": (
                        "True when the photo is already a clean, single-garment "
                        "shot and the bbox is [0, 0, 1000, 1000]."
                    ),
                },
            },
        },
    },
}

# Top-level wrapper: single garment object OR list of garment objects.
EYES_JSON_SCHEMA: dict[str, Any] = {
    "oneOf": [
        _GARMENT_OBJECT_SCHEMA,
        {
            "type": "array",
            "items": _GARMENT_OBJECT_SCHEMA,
        },
    ],
}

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
            "description": "Concise 1-sentence description of the garment (<=18 words).",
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
                "T-Shirt", "Shirt", "Sweater", "Hoodie", "Polo", "Blouse", "Tank Top",
                "Jeans", "Pants", "Shorts", "Skirt", "Sweatpants",
                "Dresses", "Suits", "Jumpsuit",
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
                        "cropped", "waist", "high_hip", "hip",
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
                        "crew", "v_neck", "scoop", "square", "collar",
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


def _user_prompt(
    code: str | None = None,
    user_gender: str | None = None,
    *,
    segformer_hint: str | None = None,
    color_hint: str | None = None,
) -> str:
    """Build the compact SegFormer-grounded user-message prompt for ``analyze()`` (on-prem Eyes).

    All static taxonomy and schema rules reside in ``PROMPT_GARMENT_VISION`` (the KV-cached
    system prompt) so ``llama-server`` does not re-evaluate redundant user tokens per crop.
    """
    from .validation import resolve_garment_gender
    norm_gender = resolve_garment_gender(user_gender) or "unisex"
    fallback_gender_hint = f"'{norm_gender}'" if norm_gender != "unisex" else "'unisex'"

    parts = [
        "Analyze the isolated garment in this SegFormer crop. Return raw JSON only.",
    ]
    if code:
        from app.services.translation_service import normalize_lang

        norm_code = normalize_lang(code)
        _lang_names = {
            "he": "Hebrew (עברית)",
            "ar": "Arabic (العربية)",
            "es": "Spanish (Español)",
            "fr": "French (Français)",
            "de": "German (Deutsch)",
            "it": "Italian (Italiano)",
            "ru": "Russian (Русский)",
            "ja": "Japanese (日本語)",
            "zh": "Chinese (中文)",
            "hi": "Hindi (हिन्दी)",
            "nl": "Dutch (Nederlands)",
            "en": "English",
        }
        name_l = _lang_names.get(norm_code, norm_code)
        parts.append(f"• UI locale: {name_l}. Emit all JSON keys/values in canonical English.")
    else:
        parts.append("• Language: Canonical English for all keys, values, titles, colors, and captions.")
    parts.append("• Focus strictly on garment fabric pixels; ignore hangers, mannequin parts, crop-edge bleed, and background surfaces.")
    parts.append("• Materials rule: Knitwear/Sweaters default to Wool/Cashmere/Acrylic/Polyester/Cotton blends; Footwear uppers use Leather/Suede/Canvas/Rubber (NEVER Cotton).")
    parts.append(f"• Gender fallback for neutral basics: {fallback_gender_hint} (never default to 'men').")
    if segformer_hint:
        human = _SEGFORMER_KIND_HUMAN_LABEL.get(segformer_hint.strip().lower(), segformer_hint)
        parts.append(f"• SegFormer class hint: {human}.")
    if color_hint:
        parts.append(f"• {color_hint}")
    return "\n".join(parts)


def _extract_json(raw: str) -> dict[str, Any] | list[dict[str, Any]]:
    """Pull the JSON payload out of a model response.

    Returns either:
      * dict  — the typical single-garment response, OR
      * list[dict] — Eyes v3 (Gemma 4) can return a JSON array when the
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



# ─────────────────────────────────────────────────────────────────────
# Patch M23 (Aug 2026) — Gemma per-attribute streaming
#
# Problem: one 2400-token Gemma call takes 82-111 s on the CPU-only VPS.
# After 111 s the stream silently dies (Caddy idle timeout).
#
# Solution: split the 17 fields into 5 focused attribute groups and send
# one /predict request per group.  Each group outputs 50-250 tokens
# (~8-22 s on CPU) and the result is immediately yielded to the NDJSON
# stream so the frontend can update form fields progressively.
#
# Total wall time: ~60-75 s (sequential, 5 calls) vs 82-111 s (single).
# Time to first field: ~8-14 s vs 82-111 s.
# No silent kill: each call finishes well within any proxy idle timeout.
# ─────────────────────────────────────────────────────────────────────

# Each entry: (group_name, field_names, max_output_tokens, system_snippet)
# Groups are ordered so fast enum-heavy groups fire first.
ATTRIBUTE_GROUPS: list[tuple[str, list[str], int, str]] = [
    (
        "identity",
        ["name", "title", "category", "sub_category", "item_type"],
        280,
        (
            'Garment identity:\n'
            '- name: 2-5 unique descriptive words with cut and key attributes: [Color] [Material/Cut] [Type]. Strictly reflect visible garment pixels only (never background surface). Never generic like "Garment".\n'
            '- title: short title matching name\n'
            '- category: Top|Bottom|Outerwear|Full Body|Footwear|Accessories|Underwear\n'
            '- sub_category: cut (Shirt, Pants, Jacket, Dress, Sneakers)\n'
            '- item_type: specific cut (Oxford shirt, Bomber jacket)'
        )
    ),
    (
        "visual",
        ["colors", "pattern", "fabric_materials"],
        320,
        (
            'Visual properties:\n'
            '- colors: [{"name": str, "pct": int}] summing to 100. Garment fabric colors ONLY. Discard any background bedsheet, blanket, carpet, floor, or table surface colors!\n'
            '- pattern: camouflage|printed|embroidered|solid|striped|plaid|floral|herringbone|polka_dot|paisley|geometric|animal_print|graphic|tie_dye|abstract\n'
            '- fabric_materials: [{"name": str, "pct": int}] summing to 100. Match category & texture:\n'
            '  * Coats/Outerwear/Blazers: Wool|Cashmere|Leather|Faux Leather|Suede|Cotton|Down. Tailored coats & fur-collar coats can be either Wool (woven/felted cloth) or Leather/Suede (grain/sheen/suede nap).\n'
            '  * Footwear (shoes/heels/pumps/boots): Leather|Suede|Faux Leather|Canvas|Synthetic|Rubber. NEVER Cotton.\n'
            '  * Bags/Purses: Leather|Faux Leather|Suede|Canvas|Nylon. NEVER generic Polyester/Cotton.\n'
            '  * Knitwear/Sweaters: Wool|Cashmere|Acrylic|Cotton|Viscose knit.\n'
            '  * Jeans: Denim.\n'
            '  * Other: Cotton|Linen|Polyester|Silk|Satin|Rayon|Spandex.'
        )
    ),
    (
        "context",
        ["gender", "dress_code", "fit", "season", "tradition"],
        120,
        (
            'Context of use:\n'
            '- gender: men|women|unisex|kids\n'
            '- dress_code: casual|smart-casual|business|formal|athletic|traditional\n'
            '- fit: slim|regular|loose|oversized|flared\n'
            '- season: [spring|summer|fall|winter|all]\n'
            '- tradition: cultural style if visible, else null'
        )
    ),
    (
        "condition",
        ["state", "condition", "quality", "size", "brand"],
        160,
        (
            'Physical condition:\n'
            '- state: new|used\n'
            '- condition: bad|fair|good|excellent\n'
            '- quality: budget|mid|premium|luxury\n'
            '- size: visible size tag, else null\n'
            '- brand: visible brand, else null'
        )
    ),
    (
        "narrative",
        ["caption", "price_cents", "repair_advice", "tags"],
        520,
        (
            'Narrative fields:\n'
            '- caption: ONE confident vivid sentence (max 240 chars)\n'
            '- price_cents: estimated resale in USD cents (integer) or null\n'
            '- repair_advice: restoration tip if worn/damaged, else null\n'
            '- tags: 3 to 8 searchable keywords'
        )
    ),
]

# Text-heavy groups that need language localisation for free-text fields.
_TEXT_GROUPS = {"identity", "narrative"}


async def call_gemma_space_stream_attributes(
    *,
    image_b64_jpeg: str,
    language: str | None = None,
    timeout_per_group: float | None = None,
    segformer_label: str | None = None,
    segformer_category: str | None = None,
    request_id: str | None = None,
    id_slot: int | None = None,
    is_single_item: bool = False,
    user_gender: str | None = None,
    model_gender: str | None = None,
    system_prompt: str | None = None,
    dominant_color_hint: str | None = None,
) -> "AsyncIterator[tuple[str, list[str], dict[str, Any]]]":
    """Patch M23 — per-attribute streaming for Gemma on CPU.

    Sends one focused /predict request per attribute group and yields
    ``(group_name, field_names, partial_dict)`` as each call resolves.

    Callers ``async for`` over this generator and emit an NDJSON
    ``{"type": "field", ...}`` frame for each yielded tuple, so the
    frontend can progressively fill the Add-Item form while the next
    group is still being processed by the model.

    The 5-group split reduces the single 2400-token call (82-111 s) to
    5 calls of 50-280 tokens each (~8-22 s per group), cutting the
    total wall time to ~60-75 s while giving the user visible results
    within ~10 s.

    On any individual group failure the generator yields an empty dict
    for that group and continues — the final assembled analysis will
    simply be missing those fields, which is better than failing the
    entire analysis.
    """
    # Per-group timeout: default to max(45s, EYES_GEMMA_TIMEOUT_S/3).
    # 45 s is generous for 280 tokens at 35 ms/token (~10 s generation
    # + ~30 s image prefill overhead worst-case on a cold CPU).
    tpg: float = timeout_per_group or max(
        60.0, float(settings.EYES_GEMMA_TIMEOUT_S) / 2.0
    )

    lang_code = (language or "en").lower()
    lang_name = _LANG_NAMES.get(lang_code, lang_code) if lang_code != "en" else None

    # ── Fast path: Unified single pass (~24s vs 102s sequential) ──
    # When enabled, avoids re-encoding the multimodal image 5 times on CPU.
    single_pass = getattr(settings, "EYES_GEMMA_SINGLE_PASS", True)
    if single_pass:
        all_field_names: list[str] = []
        for _, fnames, _, _ in ATTRIBUTE_GROUPS:
            all_field_names.extend(fnames)
        lbl_low = (segformer_label or "").lower()
        if segformer_category == "footwear" or any(w in lbl_low for w in ("shoe", "sandal", "boot", "heel")):
            all_field_names.append("footwear_anatomy")
        elif segformer_category in ("top", "bottom", "dress") or not segformer_category:
            all_field_names.append("garment_anatomy")

        # Use authoritative Gemini SYSTEM_PROMPT (exact prompt used by Gemini Flash)
        # Keep system_prompt STATIC so llama-server can cache KV prefix across all batch items!
        if not system_prompt:
            system_prompt = _build_system_prompt(provider="gemma", one_pass=False, user_gender=user_gender)

        user_hints = []
        is_traditional_top = any(w in lbl_low for w in ("kurta", "thobe", "galabiya", "jalabiya", "kaftan", "caftan", "tunic"))
        is_traditional_coat = any(w in lbl_low for w in ("sherwani", "achkan", "bandhgala", "nehru"))
        if segformer_category and (not is_single_item or segformer_category in ("footwear", "bottom", "accessory", "headwear", "bag")):
            mapped_cat = None
            if is_traditional_top:
                mapped_cat = "Top (Traditional Kurta / Tunic)"
            elif is_traditional_coat:
                mapped_cat = "Outerwear (Traditional Sherwani / Achkan)"
            elif segformer_category == "top":
                mapped_cat = "Top or Outerwear"
            elif segformer_category == "bottom":
                mapped_cat = "Bottom"
            elif segformer_category == "dress":
                mapped_cat = "Outerwear (Coat / Trench) or Full Body (Dress)"
            elif segformer_category == "footwear":
                mapped_cat = "Footwear"
            elif segformer_category in ("headwear", "accessory", "bag"):
                mapped_cat = "Accessories"

            if mapped_cat:
                user_hints.append(f"Crop: '{mapped_cat}'. Describe this item only.")

        if is_traditional_top:
            user_hints.append("RULE: Traditional Top/Kurta -> category='Top', sub_category='Kurta'|'Tunic' (NEVER Coat/Jacket/Suit).")
        elif is_traditional_coat:
            user_hints.append("RULE: Traditional Coat -> category='Outerwear'|'Top', sub_category='Sherwani'|'Achkan' (NEVER Blazer/Suit).")
        elif "cape" in lbl_low or "poncho" in lbl_low:
            user_hints.append("RULE: Cape/Poncho -> category='Outerwear'|'Top', sub_category='Capes & Ponchos'|'Poncho' (NEVER Polo).")
        elif "skirt" in lbl_low:
            user_hints.append("RULE: Skirt (continuous hem, no leg division) -> sub_category='Skirt' (NEVER Pants). Report main body color (>80% area), ignore top-edge bleed.")
        elif "bag" in lbl_low or segformer_category == "bag":
            user_hints.append("RULE: Bags/purses only; non-wearable handheld objects -> is_clothing:false, sub_category='non-clothing'.")
        elif ("shoe" in lbl_low or segformer_category == "footwear") and "boot" not in lbl_low:
            user_hints.append("RULE: Low-cut footwear -> sub_category='Sneakers'|'Shoes'|'Loafers'|'Oxfords'|'Heels'|'Sandals'.")
        elif "pants" in lbl_low or (segformer_category == "bottom" and "skirt" not in lbl_low):
            user_hints.append("RULE: Lower body garment -> category='Bottom', sub_category='Pants'|'Jeans'|'Shorts'|'Sweatpants' (NEVER Shirt/Jacket/Coat).")

        if dominant_color_hint:
            user_hints.append(dominant_color_hint)

        if model_gender in ("women", "men"):
            user_hints.append(f"MODEL GENDER: Worn by {model_gender} model -> set gender='{model_gender}', model_gender='{model_gender}'.")

        user_text = _user_prompt(language, user_gender=user_gender)
        if user_hints:
            user_text = "\n".join(user_hints) + "\n" + user_text

        import copy
        properties = {}
        is_coarse_seg = (segformer_label or "").lower().strip() in ("upper-clothes", "upper_clothes", "lower-clothes", "lower_clothes", "garment", "clothing", "item")
        for name in all_field_names:
            if name in _GARMENT_OBJECT_SCHEMA["properties"]:
                prop = copy.deepcopy(_GARMENT_OBJECT_SCHEMA["properties"][name])
                if name == "category" and segformer_category and (not is_single_item or segformer_category in ("footwear", "bottom", "accessory", "headwear", "bag")) and not is_coarse_seg:
                    if is_traditional_top:
                        prop["enum"] = ["Top"]
                    elif is_traditional_coat:
                        prop["enum"] = ["Outerwear", "Top"]
                    elif segformer_category == "top":
                        prop["enum"] = ["Top", "Outerwear"]
                    elif segformer_category == "bottom":
                        prop["enum"] = ["Bottom"]
                    elif segformer_category == "dress":
                        prop["enum"] = ["Outerwear", "Full Body"]
                    elif segformer_category == "footwear":
                        prop["enum"] = ["Footwear", "Accessories"]
                    elif segformer_category in ("headwear", "accessory", "bag"):
                        prop["enum"] = ["Accessories"]

                if name == "sub_category":
                    if is_traditional_top:
                        prop["enum"] = ["Kurta", "Tunic", "Shirt", "Top", "Long Shirt"]
                    elif is_traditional_coat:
                        prop["enum"] = ["Sherwani", "Achkan", "Bandhgala", "Nehru Jacket", "Coat", "Outerwear"]
                    elif "sunglass" in lbl_low or "glass" in lbl_low:
                        prop["enum"] = [
                            "Sunglasses", "Glasses", "Eyewear", "Classic Sunglasses",
                            "Bag", "Handbag", "Crossbody Bag", "Tote Bag", "Belts", "Headwear", "non-clothing",
                        ]
                    elif "skirt" in lbl_low:
                        prop["enum"] = [
                            "Skirt", "Midi Skirt", "Pleated Skirt", "A-Line Skirt", "Mini Skirt", "Maxi Skirt", "Pencil Skirt",
                        ]
                    elif "bag" in lbl_low or segformer_category == "bag":
                        prop["enum"] = [
                            "Bag", "Handbag", "Tote Bag", "Crossbody Bag", "Shoulder Bag",
                            "Backpack", "Clutch", "Wicker Bag", "Basket Bag",
                            "Sunglasses", "Glasses", "Belts", "Headwear", "non-clothing",
                        ]
                    elif ("shoe" in lbl_low or segformer_category == "footwear") and "boot" not in lbl_low:
                        prop["enum"] = [
                            "Sneakers", "Shoes", "Loafers", "Flats", "Heels", "Sandals", "Boots", "Oxfords", "Derbies", "Headwear", "Beanie", "Hat", "non-clothing",
                        ]
                    elif segformer_category == "bottom" or any(w in lbl_low for w in ("pants", "trousers", "jeans", "shorts", "sweatpants", "churidar", "salwar", "shalwar")):
                        prop["enum"] = [
                            "Pants", "Jeans", "Trousers", "Shorts", "Sweatpants", "Leggings", "Cargo Pants", "Chinos", "Casual Pants"
                        ]

                if name == "price_cents":
                    prop["type"] = "integer"
                    prop["minimum"] = 100
                    prop["maximum"] = 500000

                if isinstance(prop, dict):
                    p_type = prop.get("type")
                    if p_type == "string" and "maxLength" not in prop and "enum" not in prop:
                        prop["maxLength"] = 16 if name == "size" else (120 if name in ("name", "title", "brand") else 300)
                    elif isinstance(p_type, list) and "string" in p_type and "maxLength" not in prop:
                        prop["maxLength"] = 16 if name == "size" else (120 if name in ("name", "title", "brand") else 300)

                    if name == "caption":
                        prop["minLength"] = 10
                        prop["maxLength"] = 300

                    if p_type == "array" and "items" in prop:
                        if name == "season":
                            prop["minItems"] = 1
                            prop["maxItems"] = 4
                        elif name == "colors":
                            prop["maxItems"] = 3
                        elif name == "fabric_materials":
                            prop["maxItems"] = 2
                            if isinstance(prop.get("items"), dict) and "properties" in prop["items"] and "name" in prop["items"]["properties"]:
                                if segformer_category == "footwear" or "shoe" in lbl_low or "boot" in lbl_low:
                                    prop["items"]["properties"]["name"]["enum"] = [
                                        "Leather", "Faux Leather", "Suede", "Canvas", "Rubber", "Synthetic", "Velvet", "Mesh",
                                    ]
                                elif segformer_category == "bag" or "bag" in lbl_low:
                                    prop["items"]["properties"]["name"]["enum"] = [
                                        "Leather", "Faux Leather", "Suede", "Canvas", "Nylon", "Synthetic", "Polyester",
                                    ]
                                elif "sweater" in lbl_low or "knit" in lbl_low:
                                    prop["items"]["properties"]["name"]["enum"] = [
                                        "Wool", "Cashmere", "Acrylic", "Cotton", "Viscose", "Polyester", "Spandex",
                                    ]
                                elif "jean" in lbl_low or "denim" in lbl_low:
                                    prop["items"]["properties"]["name"]["enum"] = [
                                        "Denim", "Cotton", "Spandex", "Polyester",
                                    ]
                        elif name == "tags":
                            prop["maxItems"] = 4

                        items_schema = prop["items"]
                        if isinstance(items_schema, dict):
                            i_type = items_schema.get("type")
                            if i_type == "string" and "maxLength" not in items_schema:
                                items_schema["maxLength"] = 24
                            elif i_type == "object" and "properties" in items_schema:
                                for sub_p_name, sub_p in items_schema["properties"].items():
                                    if isinstance(sub_p, dict) and sub_p.get("type") == "string":
                                        sub_p["maxLength"] = 24

                properties[name] = prop

        # Omit 'title' from prompt schema to save ~25 tokens; title is populated from 'name'
        schema_props = {k: v for k, v in properties.items() if k != "title"}
        full_schema = {
            "type": "object",
            "properties": schema_props,
            "required": [
                "is_clothing", "name", "category", "sub_category", "item_type",
                "colors", "pattern", "gender", "dress_code", "season",
                "fabric_materials", "tags", "caption",
            ],
            "additionalProperties": False,
        }

        try:
            timeout_single = max(180.0, float(settings.EYES_GEMMA_TIMEOUT_S))
            raw = await _call_gemma_space(
                system_prompt=system_prompt,
                user_text=user_text,
                image_b64_jpeg=image_b64_jpeg,
                max_tokens=320,
                temperature=0.0,
                timeout=timeout_single,
                json_schema=full_schema,
                id_slot=id_slot,
            )
            parsed = _extract_json(raw)
            if isinstance(parsed, list) and parsed:
                parsed = parsed[0]
            if isinstance(parsed, dict) and len(parsed) >= 3:
                if not parsed.get("title") and parsed.get("name"):
                    parsed["title"] = parsed["name"]
                elif not parsed.get("name") and parsed.get("title"):
                    parsed["name"] = parsed["title"]
                parsed = _coerce_single_garment(parsed, user_gender=user_gender, model_gender=model_gender, language=language)
                parsed = _coerce_enums(parsed, user_gender=user_gender, model_gender=model_gender)
                for group_name, field_names, _, _ in ATTRIBUTE_GROUPS:
                    filtered = {k: v for k, v in parsed.items() if k in field_names}
                    yield group_name, field_names, filtered
                return
            raise ValueError(f"Incomplete garment JSON (keys={list(parsed.keys()) if isinstance(parsed, dict) else type(parsed)})")
        except Exception as exc:  # noqa: BLE001
            logger.warning("Gemma single-pass failed (%s); bubbling up to Gemini fallback", exc)
            raise RuntimeError(f"Gemma single-pass analysis failed: {exc}") from exc

