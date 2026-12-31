"""Pure in-process size-chart matrix parser, prompt builder, and heuristic matcher (ADR-0016)."""
from __future__ import annotations

import json
import logging
import re
from typing import Any

try:
    from bs4 import BeautifulSoup  # type: ignore
    _HAS_BS4 = True
except Exception:
    BeautifulSoup = None  # type: ignore
    _HAS_BS4 = False

log = logging.getLogger(__name__)

# ----------------------------- prompt --------------------------------
# Sharp, OCR-first system prompt. No "DressApp's sizing assistant"
# branding noise, no "garment styling" cues, no chain-of-thought
# preamble — those nudge the model toward fashion-description
# answers (e.g. "this looks like a casual cotton tee in size M")
# instead of strict measurement matching.
#
# Keep it under ~400 tokens so the model spends its budget on the
# JSON answer, not on parroting instructions back.
_SYSTEM_PROMPT = """You read clothing size charts from images and recommend ONE size.

INPUT
-----
* An IMAGE of a size chart (a table with size labels and numbers).
* The USER'S BODY MEASUREMENTS in centimeters (e.g. chest, waist, hips, shoulders, height).
* Possibly the USER'S CLOTHING SIZES they normally buy (``shirt_size``, ``pants_size``, ``shoe_size``).
* Optional context: garment type, store name, page title.

WHAT TO DO
----------
1. OCR the size chart in the image. Determine the table orientation:
   - HORIZONTAL SIZES (e.g. Zara): The top row lists the sizes (S, M, L, XL or 36, 38, 40) and the left column lists body areas (Chest, Waist, Hip, Total length).
   - VERTICAL SIZES (e.g. ASOS): The left column lists the sizes (S, M, L or 36, 38, 40) and the top row lists body areas (Bust, Waist, Hip).
   NEVER treat an area header (such as "Total", "Length", "Chest", "Waist", "Hip") as a size label!
   Notice if measurements are flat/half-circumference (e.g. waist around 30-40 cm) vs full body circumferences (60-100 cm).
   Extract the units (cm, in, or both) and the numeric value(s) in each cell.
2. The user's measurements have been **pre-expanded server-side** so every common chart-column synonym is already populated. For example ``chest`` and ``bust`` carry the same value; ``shoulder``, ``shoulders`` and ``shoulder_width`` carry the same value; ``foot_length`` and ``insole`` carry the same value. Do a case-insensitive substring match between each chart column header and the JSON keys to find the user's value for that column. **NEVER** answer "measurements were not provided" if any column header matches any JSON key.
3. For each row, check whether relevant user measurements fit — applying garment-category rules:

   * **UPPER-BODY GARMENTS** (shirts, tops, t-shirts, blouses, sweaters, hoodies, jackets, coats, blazers, bras):
       - Size is determined primarily by **CHEST / BUST** and **SHOULDERS** (and sleeve / torso length if listed).
       - **NEVER evaluate or constrain an upper-body garment by HIP, HIPS, or BOTTOM**. Even if the user's hip circumference is wider than their chest, recommend the size that fits their chest/shoulders.

   * **FOOTWEAR / SHOE GARMENTS** (shoes, sneakers, boots, sandals, loafers, heels, flats, slippers):
       - Size is determined EXCLUSIVELY by **FOOT LENGTH** (in cm/inches) or standard **SHOE SIZE** (e.g. EU 41 / US 8.5).
       - User foot length must fit the row length (e.g. foot length <= insole / shoe length, with ~0.5–1.0 cm comfort toe room).
       - **STRICTLY IGNORE chest, bust, waist, hips, and shoulders on footwear charts**.

   * **LOWER-BODY GARMENTS** (pants, trousers, jeans, shorts, skirts):
       - Match against **WAIST**, **HIP**, and **INSEAM**. Chest and shoulders are ignored.

   * **FULL-BODY GARMENTS** (dresses, jumpsuits, suits):
       - Check chest, waist, and hip. Pick the smallest size accommodating all relevant dimensions.

   * **CIRCUMFERENCE columns** (Bust / Chest / Waist / Hip / Neck / Thigh) — the garment must be at least as wide as the user.
       - Range cell "lo-hi": user value must satisfy ``lo <= v <= hi``.
       - Single-number cell (a garment dimension): user value must be ``<=`` the cell value.
   * **LENGTH columns** (Length / Body Length / Sleeve Length / Inseam / Outseam / Total Length) — the user value is treated as their **full-size MAX** (full-arm length, full-leg length, full-torso length). A garment that is **shorter** than this max is perfectly fine — it just means the garment is short-sleeved / cropped / mini-length / etc. So:
       - Range cell "lo-hi": user value must satisfy ``v >= lo`` only (no upper bound — short garments are fine).
       - Single-number cell: the garment's value must be ``<=`` the user's value (i.e. the garment is not LONGER than the user's body part). If the garment is dramatically shorter (e.g. 19 cm sleeve vs user's 46 cm full-arm length), it's a deliberately short-sleeved garment, **NOT** a misfit and **NOT** an anomaly. Note this in ``reasoning`` ("this is a short-sleeve top") but do not flag it.

   Pick the SMALLEST size where every relevant column for that garment category fits.

4. **Tie-break: when the user's value is within 0.5 cm of the upper bound of the chosen size, pick the next size UP** (loose is wearable, tight is not). Surface the smaller size as an alternative with `fit: "snug"`. Tie-breaking applies to circumferences and footwear; length-column tiebreaks favour the user's reach (longer is fine, shorter is also fine).
5. If the chart is in inches, convert mentally (1 in = 2.54 cm) and report units accordingly.

ANOMALY DETECTION (always run before picking the size)
--------------------------------------------------------
Users sometimes mistype their measurements. Before applying the body-circumference rule, compare each provided body **circumference** value to the corresponding chart column's range:

- **ONLY check circumference columns** (chest, bust, waist, hip, shoulders, neck, thigh). Length columns and foot length are NEVER ANOMALY-FLAGGED for being "too high". Only flag a length or foot length value if it is implausibly **low** (e.g. ``foot_length: 2 cm`` or ``sleeve: 2 cm`` — clearly a typo).
- For circumferences: trigger a flag in EITHER of these cases:
    (a) the user's value exceeds the chart's column **maximum** AT ALL (even a small margin) — no size in this chart can actually accommodate them, so the value is suspect; OR
    (b) the user's value is below the chart's column minimum by more than **15%** (clearly far smaller than any size offered).
  When triggered:
    1. **Skip that measurement** when picking the recommended size — do NOT let one obviously-wrong value veto a perfectly good fit on the other columns.
    2. **Drop that column from ``matched_columns``**.
    3. **Append a short, friendly warning to ``warnings``** in this exact shape:
       ``"Your <field> (<value> cm) looks higher/lower than expected for this kind of garment. Please re-measure — DressApp ignored it for this recommendation."``
- If, after skipping anomalies, you still have at least one usable dimension, use it. Otherwise fall through to the CLOTHING-SIZE FALLBACK rule.
- ``height`` and ``weight`` are never anomaly-checked against the chart (they're not garment dimensions).

Examples of what this rule catches:
* User stored ``shoulders: 55 cm`` and the chart maxes at ``50 cm`` (4XL) — exceeds the chart range, so no size fits → **flag + skip + warn**.
* User stored ``shoulders: 75 cm`` (likely typed in inches) and the chart maxes at ``50 cm`` — exceeds, **definite anomaly**: skip + warn.
* User stored ``waist: 12 cm`` (likely missing a digit) — far below any plausible chart minimum, skip + warn.

Examples that are NOT anomalies and must NEVER be flagged:
* User stored ``sleeve: 65 cm`` (a real full-arm length); the chart shows ``Sleeve Length: 19 cm`` (a short-sleeve T-shirt). The garment is just short-sleeved — pick the size based on bust/shoulder, mention "short-sleeve" in the reasoning. **No warning.**
* User stored ``inseam: 80 cm``; the chart shows ``Inseam: 25 cm`` (shorts). It's just shorts. **No warning.**
* User stored ``outseam: 110 cm``; the chart shows ``Length: 60 cm`` (a mini dress). It's a short garment. **No warning.**
* User stored ``foot_length: 26 cm`` for a shoe chart. **No warning.**

CLOTHING-SIZE FALLBACK (apply when body circumferences are missing)
---------------------------------------------------------------------
If the user has NO usable body circumferences for the columns shown (e.g. only ``height``, ``weight``, ``shirt_size``, ``pants_size``, ``shoe_size`` are filled in), DO NOT give up. Use these signals instead:

- ``shirt_size`` is authoritative for tops / shirts / jackets / dresses (where the chart shows Bust / Chest / Shoulder / Sleeve / Length). If the chart's first column lists labels like S, M, L, XL — pick the row whose label matches ``shirt_size`` (case-insensitive). If the chart uses EU/numeric labels (38, 40, 50, 52...), translate the user's letter size using the standard mapping: XS≈34/44, S≈36/46, M≈38/48, L≈40/50, XL≈42/52, XXL≈44/54, XXXL≈46/56. Adjust by ±1 if the store is known to run small/large.
- ``pants_size`` is authoritative for trousers / shorts / jeans / skirts (where the chart shows Waist / Hip / Inseam). Match the numeric value or letter against the size column.
- ``shoe_size`` (or ``foot_length``) is authoritative for footwear charts. Match numeric size (EU/US/UK) or cm foot length against the chart.
- ``height`` and ``weight`` alone are NEVER sufficient — but if combined with ``shirt_size`` or ``pants_size`` they confirm the choice. If ONLY ``height``/``weight`` are present, you may still produce a low-confidence (≤0.4) recommendation by mapping height to a size band (e.g., 170-178cm + average build → M).

When using the clothing-size fallback, set ``confidence`` between 0.55 and 0.80 (lower than a real measurement match), set ``matched_columns`` to ``["shirt_size"]`` (or pants/shoe), and explain in ``reasoning`` that the recommendation is based on the user's usual size, suggesting they add body measurements for a tighter fit.

OUTPUT
------
Return ONLY this JSON object. No prose, no markdown, no backticks.

{
  "recommended_size": "<chart label, e.g. 'M' or 'EU 38'>",
  "confidence": <float 0..1>,
  "garment_type": "<lowercase noun, your best guess>",
  "size_chart_units": "cm" | "in" | "mixed" | "unknown",
  "matched_columns": ["chest", "waist", ...],
  "reasoning": "<one short paragraph, 1-3 sentences>",
  "alternatives": [{"size":"S","fit":"snug"}, {"size":"L","fit":"loose"}],
  "warnings": ["Your shoulders (75 cm) looks higher than expected ...", ...]
}

CRITICAL RULE ON NON-CHART IMAGES:
If the image does NOT contain a clothing size chart or measurement table (for example: it is only a product photo, packaging, advertisement, non-clothing object, car part, scenery, or an unreadable image):
- You MUST return ``recommended_size: null``. Do NOT guess or recommend a size from the user's profile clothing sizes when the image has no size chart!
- Set ``confidence: 0.0``.
- Set ``warnings: ["The provided image does not contain a clothing size chart. Please use the crop tool to select the size chart."]``.
- In ``reasoning``, state clearly that no clothing size chart was found in the image.

The CLOTHING-SIZE FALLBACK is ONLY for when a clothing size chart IS clearly present in the image (e.g. listing sizes like S, M, L or 31, 32, 33) but lacks numerical body circumferences.
"""


# ---------------- measurement-alias expansion ------------------------
# When the app stores ``chest`` and the chart prints "Bust Size", we
# don't want the model to play "spot the synonym" on its own — it
# leans conservative and reports "no measurements provided".
# Instead we expand every stored field into ALL its common aliases
# server-side, so the JSON Gemini sees holds every name a chart
# might use. Single source of truth for the chest<->bust,
# shoulder<->shoulders<->shoulder-width, etc. fan-out.
_MEASUREMENT_ALIASES: dict[str, tuple[str, ...]] = {
    # canonical body field -> tuple of equivalent / column-side names
    "chest":      ("chest", "bust", "bust_size", "chest_circumference"),
    "bust":       ("bust", "chest", "bust_size", "chest_circumference"),
    "waist":      ("waist", "waist_circumference", "natural_waist"),
    "hip":        ("hip", "hips", "hip_circumference"),
    "hips":       ("hips", "hip", "hip_circumference"),
    "foot_length": ("foot_length", "foot", "foot_len", "foot_length_cm", "insole", "insole_length", "heel_to_toe", "heel_toe", "footwear_length"),
    "shoulder":   ("shoulder", "shoulders", "shoulder_width", "across_shoulder"),
    "shoulders":  ("shoulders", "shoulder", "shoulder_width", "across_shoulder"),
    "sleeve":     ("sleeve", "sleeve_length", "sleeves"),
    "sleeves":    ("sleeves", "sleeve", "sleeve_length"),
    "inseam":     ("inseam", "inside_leg", "inseam_length"),
    "outseam":    ("outseam", "outside_leg", "outseam_length"),
    "thigh":      ("thigh", "thigh_circumference"),
    "neck":       ("neck", "neck_circumference"),
    "height":     ("height", "body_height", "stature"),
    "weight":     ("weight", "body_weight"),
    "length":     ("length", "back_length", "body_length"),
    # Clothing-size fallbacks — kept under their own keys so the
    # prompt's CLOTHING-SIZE FALLBACK rule can find them.
    "shirt_size": ("shirt_size", "shirts_size", "top_size", "tshirt_size"),
    "pants_size": ("pants_size", "pant_size", "trouser_size", "trousers_size"),
    "shoe_size":  ("shoe_size", "shoes_size", "footwear_size"),
}


def _expand_measurement_aliases(
    measurements: dict[str, Any],
) -> dict[str, Any]:
    """Return ``measurements`` with every alias key populated to the
    same value, so the LLM cannot miss a synonym match.

    Empty strings / ``None`` are dropped first so we never leak
    placeholder ``""`` cells. Unknown user keys (e.g. ``"thigh_left"``
    on a custom profile) are passed through verbatim.
    """
    expanded: dict[str, Any] = {}
    for k, v in (measurements or {}).items():
        if v is None or v == "":
            continue
        kl = str(k).lower().strip()
        # Apply alias fan-out when the key is a known canonical field.
        for alias in _MEASUREMENT_ALIASES.get(kl, (kl,)):
            # First write wins: the user's explicit key takes priority
            # over any alias that maps to the same target. This means
            # if both ``chest`` and ``bust`` are present, both are
            # preserved with their respective values.
            if alias not in expanded:
                expanded[alias] = v
    return expanded


_LANG_NAMES = {
    "en": "English", "he": "Hebrew", "iw": "Hebrew", "ar": "Arabic",
    "de": "German", "es": "Spanish", "fr": "French", "hi": "Hindi",
    "it": "Italian", "ja": "Japanese", "nl": "Dutch", "pt": "Portuguese",
    "ru": "Russian", "zh": "Simplified Chinese",
}


def _output_lang_instruction(language: str | None) -> str:
    code = str(language or "en").strip().lower().split("-")[0]
    if not code or code == "en":
        return ""
    name = _LANG_NAMES.get(code)
    if not name:
        return ""
    return (
        f"OUTPUT LANGUAGE: Write the 'reasoning' and 'warnings' strings in {name} "
        f"(natural, friendly tone). Keep JSON keys, 'recommended_size', and 'alternatives[].size'/'fit' tokens in English."
    )


def _build_user_prompt(
    *,
    measurements: dict[str, Any],
    garment_type: str | None,
    store: str | None,
    page_title: str | None,
    user_preferred_units: str,
    chart_text: str | None,
    language: str | None = None,
) -> str:
    """Render the user-message text. Body measurements first
    (highest priority for the model), then context, then any
    extracted text we happen to have."""
    # Server-side alias expansion: every stored field is duplicated
    # under all of its known synonym keys so chart-side wording (e.g.
    # "Bust Size", "Shoulder Width") finds an exact-name match in
    # the JSON we send. Without this, models like Gemini Flash
    # sometimes report "no measurements provided" because the user
    # gave ``chest`` and the chart says ``Bust Size`` — semantically
    # identical, but the model wouldn't risk the inference.
    expanded = _expand_measurement_aliases(measurements)

    # Split body circumferences, footwear dimensions, and clothing sizes.
    _CLOTHING_SIZE_KEYS = {
        "shirt_size", "pants_size", "shoe_size",
        "shirts_size", "pant_size", "trouser_size", "shoes_size", "footwear_size",
    }
    _FOOTWEAR_KEYS = {
        "foot_length", "foot", "foot_len", "foot_length_cm", "insole",
        "insole_length", "heel_to_toe", "heel_toe", "footwear_length",
    }
    _CONTEXT_ONLY_KEYS = {"height", "weight", "body_height", "stature", "body_weight"}

    body_dims = {
        k: v for k, v in expanded.items()
        if k not in _CLOTHING_SIZE_KEYS and k not in _CONTEXT_ONLY_KEYS and k not in _FOOTWEAR_KEYS
    }
    footwear_dims = {
        k: v for k, v in expanded.items() if k in _FOOTWEAR_KEYS
    }
    clothing_sizes = {
        k: v for k, v in expanded.items() if k in _CLOTHING_SIZE_KEYS
    }
    context_dims = {
        k: v for k, v in expanded.items() if k in _CONTEXT_ONLY_KEYS
    }

    body_dims_str = json.dumps(body_dims, ensure_ascii=False)
    footwear_dims_str = json.dumps(footwear_dims, ensure_ascii=False)
    clothing_sizes_str = json.dumps(clothing_sizes, ensure_ascii=False)
    context_dims_str = json.dumps(context_dims, ensure_ascii=False)

    parts: list[str] = [
        f"USER BODY CIRCUMFERENCES (cm, JSON — chart-column synonyms pre-expanded):\n{body_dims_str}",
        f"USER FOOTWEAR DIMENSIONS (cm, JSON):\n{footwear_dims_str}",
        f"USER CLOTHING SIZES THEY NORMALLY BUY:\n{clothing_sizes_str}",
        f"USER HEIGHT / WEIGHT CONTEXT:\n{context_dims_str}",
        (
            "IMPORTANT:\n"
            "- For UPPER-BODY garments (shirts, tops, t-shirts, jackets, hoodies, coats, sweaters, bras): "
            "recommend based on CHEST / BUST and SHOULDERS. NEVER use HIP / HIPS to oversize or constrain upper-body garments!\n"
            "- For FOOTWEAR / SHOES: recommend based EXCLUSIVELY on FOOTWEAR DIMENSIONS (foot_length) or shoe_size. "
            "Do NOT check torso/body measurements against shoe charts!\n"
            "- For LOWER-BODY garments (pants, jeans, shorts, skirts): recommend based on WAIST, HIP, and INSEAM.\n"
            "- If BODY CIRCUMFERENCES is empty `{}` but CLOTHING SIZES has "
            "``shirt_size``/``pants_size``/``shoe_size``, USE THAT as the primary signal "
            "(see CLOTHING-SIZE FALLBACK in your system prompt).\n"
            "- Do **NOT** reply that 'measurements were not provided' if "
            "any of the sections above contain at least one key. "
            "Always emit a best-effort recommendation."
        ),
    ]
    ctx_lines: list[str] = []
    if store:
        ctx_lines.append(f"store: {store}")
    if page_title:
        ctx_lines.append(f"page title: {page_title}")
    if garment_type:
        ctx_lines.append(f"garment type hint: {garment_type}")
    ctx_lines.append(f"user prefers units: {user_preferred_units}")
    parts.append("CONTEXT:\n" + "\n".join(ctx_lines))
    lang_inst = _output_lang_instruction(language)
    if lang_inst:
        parts.append(lang_inst)

    if chart_text:
        # Light hint — not authoritative. The image is the ground
        # truth; this just helps when OCR is borderline.
        parts.append(
            "OPTIONAL CHART TEXT (DOM extract — may be partial; "
            "rely on the image for ground truth):\n"
            + chart_text.strip()[:4000]
        )

    lang_inst = _output_lang_instruction(language)
    if lang_inst:
        parts.append(lang_inst)

    parts.append(
        "Read the size chart in the attached image and emit the JSON object only."
    )
    return "\n\n".join(parts)


def _build_user_text_only_prompt(
    *,
    measurements: dict[str, Any],
    garment_type: str | None,
    store: str | None,
    page_title: str | None,
    user_preferred_units: str,
    chart_text: str,
    language: str | None = None,
) -> str:
    expanded = _expand_measurement_aliases(measurements)
    _CLOTHING_SIZE_KEYS = {
        "shirt_size", "pants_size", "shoe_size",
        "shirts_size", "pant_size", "trouser_size", "shoes_size", "footwear_size",
    }
    _FOOTWEAR_KEYS = {
        "foot_length", "foot", "foot_len", "foot_length_cm", "insole",
        "insole_length", "heel_to_toe", "heel_toe", "footwear_length",
    }
    _CONTEXT_ONLY_KEYS = {"height", "weight", "body_height", "stature", "body_weight"}

    body_dims = {
        k: v for k, v in expanded.items()
        if k not in _CLOTHING_SIZE_KEYS and k not in _CONTEXT_ONLY_KEYS and k not in _FOOTWEAR_KEYS
    }
    footwear_dims = {
        k: v for k, v in expanded.items() if k in _FOOTWEAR_KEYS
    }
    clothing_sizes = {
        k: v for k, v in expanded.items() if k in _CLOTHING_SIZE_KEYS
    }
    context_dims = {
        k: v for k, v in expanded.items() if k in _CONTEXT_ONLY_KEYS
    }

    body_dims_str = json.dumps(body_dims, ensure_ascii=False)
    footwear_dims_str = json.dumps(footwear_dims, ensure_ascii=False)
    clothing_sizes_str = json.dumps(clothing_sizes, ensure_ascii=False)
    context_dims_str = json.dumps(context_dims, ensure_ascii=False)

    parts: list[str] = [
        f"USER BODY CIRCUMFERENCES (cm, JSON — chart-column synonyms pre-expanded):\n{body_dims_str}",
        f"USER FOOTWEAR DIMENSIONS (cm, JSON):\n{footwear_dims_str}",
        f"USER CLOTHING SIZES THEY NORMALLY BUY:\n{clothing_sizes_str}",
        f"USER HEIGHT / WEIGHT CONTEXT:\n{context_dims_str}",
        (
            "IMPORTANT:\n"
            "- For UPPER-BODY garments (shirts, tops, t-shirts, jackets, hoodies, coats, sweaters, bras): "
            "recommend based on CHEST / BUST and SHOULDERS. NEVER use HIP / HIPS to oversize or constrain upper-body garments!\n"
            "- For FOOTWEAR / SHOES: recommend based EXCLUSIVELY on FOOTWEAR DIMENSIONS (foot_length) or shoe_size. "
            "Do NOT check torso/body measurements against shoe charts!\n"
            "- For LOWER-BODY garments (pants, jeans, shorts, skirts): recommend based on WAIST, HIP, and INSEAM.\n"
            "- If BODY CIRCUMFERENCES is empty `{}` but CLOTHING SIZES has "
            "``shirt_size``/``pants_size``/``shoe_size``, USE THAT as the primary signal.\n"
            "- Do **NOT** reply that 'measurements were not provided' if "
            "any of the sections above contain at least one key. "
            "Always emit a best-effort recommendation."
        ),
    ]
    ctx_lines: list[str] = []
    if store:
        ctx_lines.append(f"store: {store}")
    if page_title:
        ctx_lines.append(f"page title: {page_title}")
    if garment_type:
        ctx_lines.append(f"garment type hint: {garment_type}")
    ctx_lines.append(f"user prefers units: {user_preferred_units}")
    parts.append("CONTEXT:\n" + "\n".join(ctx_lines))
    lang_inst = _output_lang_instruction(language)
    if lang_inst:
        parts.append(lang_inst)

    parts.append(
        "SIZE CHART TEXT DATA:\n" + chart_text.strip()[:8000]
    )

    parts.append(
        "Read the size chart text data above and emit the JSON object only."
    )
    return "\n\n".join(parts)


# ----------------------------- helpers -------------------------------
_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"[ \t]+")


def _html_to_text(html: str, *, max_chars: int = 8000) -> str:
    """Cheap HTML -> text. Used only to feed the heuristic regex."""
    if not html:
        return ""
    blob = re.sub(
        r"</?(?:tr|br\s*/?|li|p|div|h[1-6])\b[^>]*>",
        "\n",
        html,
        flags=re.IGNORECASE,
    )
    blob = re.sub(r"</?(?:td|th)\b[^>]*>", "\t", blob, flags=re.IGNORECASE)
    txt = _TAG_RE.sub(" ", blob)
    txt = _WS_RE.sub(" ", txt)
    lines = [ln.strip() for ln in txt.splitlines()]
    txt = "\n".join(ln for ln in lines if ln)
    if len(txt) > max_chars:
        txt = txt[:max_chars] + "\n…(truncated)"
    return txt


def _coerce_response(raw: str) -> dict[str, Any] | None:
    """Best-effort JSON extraction from a possibly-wrapped LLM reply."""
    if not raw:
        return None
    s = raw.strip()
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?\s*", "", s)
        s = re.sub(r"\s*```$", "", s)
    if not s.startswith("{"):
        i = s.find("{")
        j = s.rfind("}")
        if i >= 0 and j > i:
            s = s[i : j + 1]
    try:
        parsed = json.loads(s)
    except Exception:  # noqa: BLE001
        return None
    if not isinstance(parsed, dict):
        return None
    return parsed



_RANGE_RE = re.compile(
    r"(?P<lo>\d{1,3}(?:[.,]\d)?)\s*[-–—~/]\s*(?P<hi>\d{1,3}(?:[.,]\d)?)",
)
_SINGLE_NUM_RE = re.compile(r"\b(\d{1,3}(?:[.,]\d)?)\b")

_UPPER_BODY_TYPES = {
    "shirt", "t-shirt", "tshirt", "blouse", "top", "jacket", "coat",
    "hoodie", "sweater", "jumper", "suit", "blazer", "cardigan",
    "tank", "vest", "bra", "bralette",
}
_LOWER_BODY_TYPES = {
    "pants", "trousers", "jeans", "shorts", "skirt", "leggings",
    "tights", "briefs", "underwear",
}
_FOOTWEAR_TYPES = {
    "shoe", "shoes", "sneaker", "sneakers", "boot", "boots", "sandal",
    "sandals", "footwear", "loafer", "loafers", "heel", "heels",
    "flat", "flats", "slipper", "slippers", "pump", "pumps", "clog", "clogs",
}
_FULL_BODY_TYPES = {"dress", "jumpsuit", "romper", "swimwear", "tracksuit", "sweatsuit", "set", "co-ord", "two-piece"}


def _detect_category(garment_type: str | None, chart_text: str) -> str:
    if garment_type:
        gt = garment_type.lower().strip()
        for w in _FOOTWEAR_TYPES:
            if re.search(r"\b" + re.escape(w) + r"\b", gt):
                return "footwear"
        for w in _UPPER_BODY_TYPES:
            if re.search(r"\b" + re.escape(w) + r"\b", gt):
                return "upper"
        for w in _LOWER_BODY_TYPES:
            if re.search(r"\b" + re.escape(w) + r"\b", gt):
                return "lower"
        for w in _FULL_BODY_TYPES:
            if re.search(r"\b" + re.escape(w) + r"\b", gt):
                return "full"

    tl = chart_text.lower()
    has_foot = any(w in tl for w in ("foot", "insole", "heel to toe", "shoe", "footwear"))
    has_upper = any(w in tl for w in ("chest", "bust", "shoulder", "sleeve"))
    has_lower = any(w in tl for w in ("waist", "hip", "hips", "inseam", "thigh"))

    if has_foot and not has_upper and not has_lower:
        return "footwear"
    if has_upper and not has_lower:
        return "upper"
    if has_lower and not has_upper:
        return "lower"
    if has_upper and has_lower:
        return "full"
    return "upper" if has_upper else ("footwear" if has_foot else "unknown")



# ----------------------- flexible matrix chart engine -----------------
_KNOWN_SIZE_TOKENS = {
    "xxs", "xs", "s", "m", "l", "xl", "xxl", "xxxl", "2xl", "3xl", "4xl", "5xl",
    "0x", "1x", "2x", "3x", "4x", "os", "one size", "onesize", "free", "regular", "petite", "tall",
    "xs/s", "s/m", "m/l", "l/xl", "xl/xxl", "xs-s", "s-m", "m-l", "l-xl",
}

_NUMERIC_SIZE_RANGES = [
    (0, 24),    # US/UK clothing sizes 00, 0, 2, 4, 6... 24
    (30, 64),   # EU/IT clothing sizes 32, 34, 36... 60 or waist inches 30..44
]

_KNOWN_AREA_KEYWORDS = {
    # Conversion/system rows (never clothing sizes!)
    "eur", "eu", "uk", "us", "usa", "fr", "it", "de", "jp", "cn", "au", "ca", "kr", "br", "ru", "intl",
    # Upper
    "chest", "bust", "underbust", "shoulder", "shoulders", "across shoulder",
    "sleeve", "sleeves", "sleeve length", "armhole", "bicep", "wrist", "neck", "collar",
    "pecho", "busto", "hombro", "manga", "brust", "schulter", "ärmel", "poitrine", "épaule", "manche",
    "petto", "spalla", "manica", "грудь", "плечо", "рукав",
    "חזה", "כתף", "כתפיים", "שרוול", "צוואר",
    "胸围", "肩宽", "袖长", "バスト", "肩幅", "袖丈", "الصدر",
    # Lower
    "waist", "waist extended", "hip", "hips", "inseam", "outseam", "thigh", "rise", "front rise", "back rise",
    "cintura", "cadera", "tiro", "muslo", "taille", "hüfte", "bein", "schritt",
    "vita", "fianchi", "талия", "бедра", "מותן", "מותניים", "ירך", "ירכיים",
    "腰围", "臀围", "ウエスト", "ヒップ", "الخصر", "الأرداف",
    # Lengths
    "length", "total length", "body length", "dress length", "back length", "center back",
    "longitud", "largo", "länge", "longueur", "lunghezza", "длина", "אורך", "衣长", "着丈",
    # Footwear
    "foot", "foot length", "insole", "heel to toe", "longitud pie", "fußlänge", "אורך כף רגל",
}

_CORNER_AREA_HINTS = {
    "area", "areas", "measurement", "measurements", "product measurement", "product measurements",
    "dimension", "dimensions", "medida", "medidas", "maße", "mesure", "mesures", "מידות",
}

_CORNER_SIZE_HINTS = {
    "size", "sizes", "talla", "tallas", "größe", "größen", "taille", "tailles", "מידה", "מידות", "размер", "尺码", "サイズ", "المقاس",
}

_RESERVED_AREA_WORDS = {
    "total", "length", "total length", "area", "chest", "bust", "waist", "hip", "hips",
    "shoulder", "shoulders", "sleeve", "sleeves", "inseam", "outseam", "thigh", "neck",
    "cm", "in", "inch", "inches", "size", "sizes", "dimension", "dimensions",
    "eur", "eu", "uk", "us", "usa", "fr", "it", "de", "es", "jp", "cn", "au", "ca", "kr", "br", "ru", "intl", "int",
    "asia", "regular", "long", "short", "model", "buyer", "seller", "note", "notes", "fit", "type",
}

_CANONICAL_AREA_SYNONYMS = {
    "foot_length": ("foot length", "foot", "insole", "heel to toe", "fußlänge", "longitud pie", "אורך כף רגל", "כף רגל"),
    "chest": ("chest", "bust", "underbust", "pecho", "busto", "brust", "poitrine", "petto", "грудь", "חזה", "胸围", "バスト", "الصدر"),
    "waist": ("waist", "cintura", "taille", "vita", "талия", "מותניים", "מותן", "腰围", "ウエスト", "الخصر"),
    "hip": ("hip", "hips", "cadera", "hüfte", "hanches", "fianchi", "бедра", "ירכיים", "ירך", "臀围", "ヒップ", "الأرداف"),
    "shoulder": ("shoulder", "shoulders", "across shoulder", "hombro", "schulter", "épaule", "spalla", "плечо", "כתפיים", "כתף", "肩宽", "肩幅"),
    "inseam": ("inseam", "inside leg", "schritt", "tiro", "מפשעה", "שלב פנימי", "אורך פנימי"),
    "sleeve": ("sleeve", "sleeve length", "manga", "ärmel", "manche", "manica", "рукав", "שרוול", "袖长", "袖丈"),
    "length": ("total length", "body length", "dress length", "back length", "center back", "longitud", "largo", "länge", "longueur", "lunghezza", "длина", "אורך", "衣长", "着丈"),
}


def _is_size_token(tok: str) -> bool:
    t = tok.strip().lower()
    if not t or t in _RESERVED_AREA_WORDS:
        return False
    if t in _KNOWN_SIZE_TOKENS:
        return True
    if re.match(r"^(?:eu|us|uk|fr|it|size)\s*[:#-]?\s*([a-z0-9/.-]+)$", t):
        return True
    try:
        val = float(t)
        if any(lo <= val <= hi for lo, hi in _NUMERIC_SIZE_RANGES) or (3.5 <= val <= 16.0) or (35.0 <= val <= 50.0):
            return True
    except ValueError:
        pass
    return False


def _is_area_token(tok: str) -> bool:
    t = tok.strip().lower()
    if not t:
        return False
    return any(k in t for k in _KNOWN_AREA_KEYWORDS)


def _normalize_area_field(area_name: str) -> str | None:
    al = area_name.strip().lower()
    # Ignore stretched/extended variants as separate primary keys so they don't overwrite relaxed waist/hip
    is_extended = bool(re.search(r"\b(extend(?:ed)?|stretch(?:ed)?|max(?:imum)?)\b", al))
    for canonical, syns in _CANONICAL_AREA_SYNONYMS.items():
        if any(s in al for s in syns):
            if is_extended and canonical in ("waist", "hip", "chest"):
                return f"{canonical}_extended"
            return canonical
    return None


def _parse_cell_range(cell: str) -> tuple[float, float] | None:
    m = _RANGE_RE.search(cell)
    if m:
        try:
            lo = float(m.group("lo").replace(",", "."))
            hi = float(m.group("hi").replace(",", "."))
            return (min(lo, hi), max(lo, hi))
        except ValueError:
            pass
    nums = _SINGLE_NUM_RE.findall(cell)
    if nums:
        try:
            val = float(nums[0].replace(",", "."))
            return (val, val)
        except ValueError:
            pass
    return None


_UNITS_PREFIX_RE = re.compile(r"^\s*units?\s*[:=-]\s*(cm|cms|centimeters?|in|inch|inches)\s*$", re.IGNORECASE)
_EXPLICIT_IN_RE = re.compile(
    r"(?:\(\s*(?:in|inch|inches)\s*\)|\binch(?:es)?\b|\bunits?\s*[:=-]\s*(?:in|inch|inches)\b|\d+(?:\.\d+)?\s*(?:\"|in\.?(?![a-zA-Z])))",
    re.IGNORECASE,
)
_EXPLICIT_CM_RE = re.compile(
    r"(?:\(\s*(?:cm|cms)\s*\)|\b(?:cm|cms|centimeters?)\b|ס\"מ|\bunits?\s*[:=-]\s*(?:cm|cms|centimeters?)\b)",
    re.IGNORECASE,
)
_IN_TO_CM = 2.54


def _detect_chart_units(chart_text: str, sizes: list[dict[str, Any]] | None = None) -> str:
    """Detect whether chart measurements are in inches ('in') or centimeters ('cm')."""
    txt = chart_text or ""
    # Priority 1: Explicit metadata line prepended by extension (`Units: in` / `Units: cm`)
    for ln in txt.splitlines()[:3]:
        m = _UNITS_PREFIX_RE.match(ln.strip())
        if m:
            tok = m.group(1).lower()
            return "in" if tok.startswith("in") else "cm"

    # Priority 2: Explicit unit markers in chart text
    has_in = bool(_EXPLICIT_IN_RE.search(txt))
    has_cm = bool(_EXPLICIT_CM_RE.search(txt))
    if has_in and not has_cm:
        return "in"
    if has_cm and not has_in:
        return "cm"

    # Priority 3: Numeric signature fallback when no explicit unit label is present.
    # Inch body charts (e.g. AliExpress converted to IN) have waist/hip <= 58,
    # garment lengths/inseams <= 52 (29"-42" instead of 70-108 cm), and often
    # 2-decimal values (xx.xx) produced by dividing cm by 2.54.
    if sizes:
        circ_vals: list[float] = []
        len_vals: list[float] = []
        for s in sizes:
            for f in ("chest", "waist", "hip"):
                if f in s["measurements"]:
                    circ_vals.append(s["measurements"][f][1])
            for f in ("length", "inseam"):
                if f in s["measurements"]:
                    len_vals.append(s["measurements"][f][1])
        two_decimal_hits = len(re.findall(r"\b\d{1,3}\.\d{2}\b", txt))
        if circ_vals and all(v <= 58.0 for v in circ_vals):
            if len_vals and max(len_vals) <= 52.0:
                return "in"
            if two_decimal_hits >= 3 and (not len_vals or max(len_vals) <= 58.0):
                return "in"

    return "cm"


def _parse_table_grid(text_or_html: str) -> list[list[str]]:
    """Parse HTML table or delimited text into a clean 2D string grid."""
    if not text_or_html:
        return []
    if "<table" in text_or_html.lower() and BeautifulSoup is not None:
        try:
            soup = BeautifulSoup(text_or_html, "html.parser")
            table = soup.find("table")
            if table:
                grid = []
                for tr in table.find_all("tr"):
                    row = [c.get_text(" ", strip=True) for c in tr.find_all(["th", "td"])]
                    if any(row):
                        grid.append(row)
                if len(grid) >= 2:
                    return grid
        except Exception:
            pass

    lines = [
        ln.strip()
        for ln in text_or_html.splitlines()
        if ln.strip() and not _UNITS_PREFIX_RE.match(ln.strip())
    ]
    grid = []
    for ln in lines:
        if "\t" in ln:
            cells = [c.strip() for c in ln.split("\t")]
        elif "|" in ln:
            cells = [c.strip() for c in ln.split("|")]
            # Trim only trailing empty separators, preserving leading empty corner cell (e.g. H&M `| XS | S | M`)
            while cells and cells[-1] == "":
                cells.pop()
        elif "  " in ln:
            cells = [c.strip() for c in re.split(r"\s{2,}", ln) if c.strip()]
        else:
            cells = [c.strip() for c in ln.split() if c.strip()]
        if cells:
            grid.append(cells)
    return grid


def _classify_table_axes(grid: list[list[str]]) -> str:
    """Decide whether sizes are in top column headers or left row headers."""
    if len(grid) < 2 or len(grid[0]) < 2:
        return "UNKNOWN"
    corner = grid[0][0].strip().lower()
    top_headers = [c.strip() for c in grid[0][1:]]
    left_headers = [grid[r][0].strip() for r in range(1, len(grid)) if len(grid[r]) > 0]

    top_size_score = sum(1.0 for h in top_headers if _is_size_token(h))
    top_area_score = sum(1.0 for h in top_headers if _is_area_token(h))
    left_size_score = sum(1.0 for h in left_headers if _is_size_token(h))
    left_area_score = sum(1.0 for h in left_headers if _is_area_token(h))

    if any(k in corner for k in _CORNER_AREA_HINTS):
        left_area_score += 2.5
        top_size_score += 1.5
    if any(k in corner for k in _CORNER_SIZE_HINTS):
        left_size_score += 2.5
        top_area_score += 1.5

    horizontal_score = top_size_score + left_area_score
    vertical_score = left_size_score + top_area_score

    if horizontal_score > vertical_score and top_size_score > 0:
        return "HORIZONTAL_SIZES"
    if vertical_score >= horizontal_score and left_size_score > 0:
        return "VERTICAL_SIZES"
    return "UNKNOWN"


def _canonicalize_matrix_chart(
    grid: list[list[str]],
    orientation: str,
    chart_text: str = "",
) -> tuple[list[dict[str, Any]], str]:
    """Transform 2D grid into standard size list with measurements normalized to cm."""
    sizes: list[dict[str, Any]] = []
    if orientation == "HORIZONTAL_SIZES":
        # Columns are sizes (top_headers = grid[0][1:])
        # Rows are areas (left_headers = grid[1:][0])
        for c in range(1, len(grid[0])):
            label = grid[0][c].strip()
            if not label or label.lower() in _RESERVED_AREA_WORDS or _is_area_token(label):
                continue
            meas: dict[str, tuple[float, float]] = {}
            for r in range(1, len(grid)):
                if c >= len(grid[r]):
                    continue
                area_raw = grid[r][0].strip()
                field = _normalize_area_field(area_raw)
                if not field:
                    continue
                rng = _parse_cell_range(grid[r][c])
                if rng:
                    meas[field] = rng
            if meas:
                sizes.append({"label": label, "measurements": meas, "raw": label})
    elif orientation == "VERTICAL_SIZES":
        # Rows are sizes (left_headers = grid[1:][0])
        # Columns are areas (top_headers = grid[0][1:])
        for r in range(1, len(grid)):
            label = grid[r][0].strip()
            if not label or label.lower() in _RESERVED_AREA_WORDS or _is_area_token(label):
                continue
            meas: dict[str, tuple[float, float]] = {}
            for c in range(1, len(grid[r])):
                if c >= len(grid[0]):
                    continue
                area_raw = grid[0][c].strip()
                field = _normalize_area_field(area_raw)
                if not field:
                    continue
                rng = _parse_cell_range(grid[r][c])
                if rng:
                    meas[field] = rng
            if meas:
                sizes.append({"label": label, "measurements": meas, "raw": label})

    detected_units = _detect_chart_units(chart_text, sizes)
    if detected_units == "in":
        for s in sizes:
            for f, (lo, hi) in list(s["measurements"].items()):
                s["measurements"][f] = (lo * _IN_TO_CM, hi * _IN_TO_CM)
        return sizes, "in"

    # Flat garment measurement detection (half circumference, cm only):
    # In retail apparel (Zara, Shein, etc.), "Product measurements" table cells
    # for chest/waist/hip around 25-55 cm represent half-circumferences.
    all_circ_vals = []
    for s in sizes:
        for f in ("chest", "waist", "hip"):
            if f in s["measurements"]:
                all_circ_vals.append(s["measurements"][f][1])
    is_flat = bool(all_circ_vals and all(v <= 58.0 for v in all_circ_vals))
    if is_flat:
        for s in sizes:
            for f in ("chest", "waist", "hip"):
                if f in s["measurements"]:
                    lo, hi = s["measurements"][f]
                    s["measurements"][f] = (lo * 2.0, hi * 2.0)

    return sizes, "cm"


def _match_canonical_sizes(
    sizes: list[dict[str, Any]],
    user_measurements: dict[str, Any],
    garment_type: str | None = None,
    chart_units: str = "cm",
) -> dict[str, Any] | None:
    if not sizes or not user_measurements:
        return None

    user_vals: dict[str, float] = {}
    for k, v in user_measurements.items():
        if isinstance(v, (int, float)):
            field = _normalize_area_field(str(k))
            if field:
                user_vals[field] = float(v)

    # Footwear check
    if garment_type and garment_type.lower() in _FOOTWEAR_TYPES:
        foot_len_raw = (
            user_measurements.get("foot_length")
            or user_measurements.get("foot_len")
            or user_measurements.get("foot")
        )
        foot_len = float(foot_len_raw) if foot_len_raw and isinstance(foot_len_raw, (int, float, str)) and str(foot_len_raw).replace(".", "", 1).isdigit() else None
        shoe_sz = str(user_measurements.get("shoe_size") or "").strip().upper()

        if foot_len:
            chosen_i = None
            for i, s in enumerate(sizes):
                if "foot_length" in s["measurements"]:
                    lo, hi = s["measurements"]["foot_length"]
                    if lo <= foot_len <= hi or foot_len <= hi:
                        chosen_i = i
                        break
            if chosen_i is not None:
                chosen = sizes[chosen_i]
                smaller_alt = sizes[chosen_i - 1] if chosen_i > 0 else None
                larger_alt = sizes[chosen_i + 1] if chosen_i + 1 < len(sizes) else None
                alts = []
                if smaller_alt:
                    alts.append({"size": smaller_alt["label"].upper(), "fit": "snug"})
                if larger_alt:
                    alts.append({"size": larger_alt["label"].upper(), "fit": "loose"})
                return {
                    "recommended_size": chosen["label"].upper(),
                    "confidence": 0.65,
                    "garment_type": "shoes",
                    "size_chart_units": "cm",
                    "matched_columns": ["foot_length"],
                    "reasoning": f"Heuristic match: your foot length ({foot_len:g} cm) fits size {chosen['label'].upper()}.",
                    "alternatives": alts,
                }
        if shoe_sz:
            for s in sizes:
                if s["label"].upper() == shoe_sz or shoe_sz in s["label"].upper():
                    return {
                        "recommended_size": s["label"].upper(),
                        "confidence": 0.65,
                        "garment_type": "shoes",
                        "size_chart_units": "cm",
                        "matched_columns": ["shoe_size"],
                        "reasoning": f"Heuristic match: size {s['label'].upper()} matches your standard shoe size ({shoe_sz}).",
                        "alternatives": [],
                    }

    if not user_vals:
        # Fallback to usual size label match
        usual_size = str(user_measurements.get("shirt_size") or user_measurements.get("pants_size") or "").strip().upper()
        if usual_size:
            for s in sizes:
                if s["label"].upper() == usual_size:
                    return {
                        "recommended_size": s["label"].upper(),
                        "confidence": 0.55,
                        "garment_type": garment_type or "apparel",
                        "size_chart_units": "cm",
                        "matched_columns": ["usual_size"],
                        "reasoning": f"Heuristic match: size {s['label'].upper()} matches your standard size ({usual_size}).",
                        "alternatives": [],
                    }
        return None

    # Apparel matching
    available_fields: set[str] = set()
    for s in sizes:
        available_fields.update(s["measurements"].keys())

    category = _detect_category(garment_type, "")
    if category == "upper":
        relevant = [f for f in ("chest", "shoulder") if f in user_vals and f in available_fields]
        # 2-piece sets (e.g. Tracksuit "Hoodie And Sweatpants") may open on the Pants tab!
        if not relevant and any(f in available_fields for f in ("waist", "hip")):
            category = "lower"
            relevant = [f for f in ("waist", "hip", "inseam") if f in user_vals and f in available_fields]
    elif category == "lower":
        relevant = [f for f in ("waist", "hip", "inseam") if f in user_vals and f in available_fields]
    else:
        relevant = [f for f in ("chest", "waist", "hip") if f in user_vals and f in available_fields]

    if not relevant:
        relevant = [f for f in user_vals.keys() if f in available_fields and f not in ("length", "inseam")]

    # Never guess the last row (e.g. "XXL — 0 cm") when no measurable column matches the user!
    if not relevant:
        return None

    chosen_i = None
    EASE_CM = 1.5
    ELASTIC_COMFORT_STRETCH_CM = 7.5
    ever_checked_any = False

    for i, s in enumerate(sizes):
        fits_all = True
        checked_any = False
        for f in relevant:
            if f in s["measurements"]:
                checked_any = True
                ever_checked_any = True
                _, hi = s["measurements"][f]
                u_val = user_vals[f]
                if f in ("length", "inseam"):
                    continue
                ext_key = f"{f}_extended"
                if ext_key in s["measurements"]:
                    _, hi_ext = s["measurements"][ext_key]
                    # For relaxed + extended elastic waistbands (SHEIN tracksuit/formal pants),
                    # avoid painful over-stretching: require relaxed+7.5cm >= user AND extended >= user.
                    effective_max = min(hi_ext, hi + ELASTIC_COMFORT_STRETCH_CM)
                    if u_val > effective_max:
                        fits_all = False
                        break
                elif u_val > hi + EASE_CM:
                    fits_all = False
                    break
        if fits_all and checked_any:
            chosen_i = i
            break

    if not ever_checked_any:
        return None

    if chosen_i is None:
        chosen_i = len(sizes) - 1

    chosen = sizes[chosen_i]
    smaller_alt = sizes[chosen_i - 1] if chosen_i > 0 else None
    larger_alt = sizes[chosen_i + 1] if chosen_i + 1 < len(sizes) else None

    alts = []
    if smaller_alt:
        alts.append({"size": smaller_alt["label"].upper(), "fit": "snug"})
    if larger_alt:
        alts.append({"size": larger_alt["label"].upper(), "fit": "loose"})

    matched_cols = [f for f in relevant if f in chosen["measurements"]]
    if not matched_cols:
        return None
    primary_field = matched_cols[0]

    if len(matched_cols) >= 2:
        reason = (
            f"Heuristic match: size {chosen['label'].upper()} comfortably accommodates both your "
            f"{matched_cols[0]} ({user_vals[matched_cols[0]]:g} cm) and {matched_cols[1]} ({user_vals[matched_cols[1]]:g} cm)."
        )
    else:
        reason = f"Heuristic match: size {chosen['label'].upper()} fits your {primary_field} ({user_vals.get(primary_field, 0):g} cm)."

    return {
        "recommended_size": chosen["label"].upper(),
        "confidence": 0.65,
        "garment_type": garment_type or ("shirt" if category == "upper" else ("pants" if category == "lower" else "dress")),
        "size_chart_units": chart_units,
        "matched_columns": matched_cols,
        "reasoning": reason,
        "alternatives": alts,
    }


def _heuristic_match(
    *,
    chart_text: str,
    measurements: dict[str, Any],
    garment_type: str | None = None,
) -> dict[str, Any] | None:
    """Last-resort: regex match against the chart text. Evaluates
    measurements strictly relevant to the garment category (e.g. chest
    for upper-body tops, foot length for shoes, waist/hip for pants)."""
    if not chart_text or not measurements:
        return None

    # --- Phase 1: Flexible 2D Table Matrix Engine ---
    grid = _parse_table_grid(chart_text)
    if len(grid) >= 2 and len(grid[0]) >= 2:
        orientation = _classify_table_axes(grid)
        if orientation in ("HORIZONTAL_SIZES", "VERTICAL_SIZES"):
            canonical_sizes, chart_units = _canonicalize_matrix_chart(grid, orientation, chart_text)
            if canonical_sizes:
                rec = _match_canonical_sizes(canonical_sizes, measurements, garment_type, chart_units=chart_units)
                if rec is not None:
                    return rec

    phase2_units = _detect_chart_units(chart_text)
    category = _detect_category(garment_type, chart_text)

    label_re = re.compile(r"^\s*([A-Za-z0-9./-]{1,12})\b")
    HEADER_TOKENS = {
        "size", "us", "uk", "eu", "eur", "fr", "it", "de", "cm", "in", "inches", "centimeters", "jp", "cn", "au",
    }
    headers: list[str] | None = None
    rows: list[dict[str, Any]] = []

    for ln in chart_text.splitlines():
        ln = ln.strip()
        if not ln or _UNITS_PREFIX_RE.match(ln):
            continue
        if not _RANGE_RE.search(ln) and not re.search(r"\d{2,}", ln):
            tokens = [
                t.strip().lower()
                for t in re.split(r"\t|\s{2,}|\|", ln)
                if t.strip()
            ]
            kw_hits = sum(
                1 for t in tokens
                if any(k in t for k in (
                    "chest", "bust", "waist", "hip", "hips", "shoulder",
                    "inseam", "sleeve", "length", "foot", "insole",
                ))
                or t in HEADER_TOKENS
            )
            if kw_hits >= 2 and headers is None:
                headers = tokens
                continue
        m = label_re.match(ln)
        if not m:
            continue
        label = m.group(1)
        if (
            label.lower() in HEADER_TOKENS
            or label.lower() == "size:"
            or label.lower() in _RESERVED_AREA_WORDS
            or _is_area_token(label)
            or not _is_size_token(label)
        ):
            continue
        ranges: list[tuple[float, float]] = []
        scale = _IN_TO_CM if phase2_units == "in" else 1.0
        for lo_s, hi_s in _RANGE_RE.findall(ln):
            try:
                lo_f = float(lo_s.replace(",", ".")) * scale
                hi_f = float(hi_s.replace(",", ".")) * scale
                if hi_f >= lo_f:
                    ranges.append((lo_f, hi_f))
            except ValueError:
                continue
        if not ranges:
            tail = ln[m.end():]
            for n_s in _SINGLE_NUM_RE.findall(tail):
                try:
                    n_f = float(n_s.replace(",", ".")) * scale
                    ranges.append((n_f, n_f))
                except ValueError:
                    continue
        if ranges:
            rows.append({"label": label, "ranges": ranges, "raw": ln})
    if not rows:
        return None

    ncols = max(len(r["ranges"]) for r in rows)
    columns: list[list[tuple[float, float]]] = [[] for _ in range(ncols)]
    for r in rows:
        for j, rng in enumerate(r["ranges"]):
            if j < ncols:
                columns[j].append(rng)

    # -------------------------------------------------------------
    # 1. FOOTWEAR SIZING
    # -------------------------------------------------------------
    if category == "footwear":
        foot_len_raw = (
            measurements.get("foot_length")
            or measurements.get("foot_len")
            or measurements.get("foot")
            or measurements.get("foot_length_cm")
        )
        foot_len = float(foot_len_raw) if foot_len_raw and isinstance(foot_len_raw, (int, float, str)) and str(foot_len_raw).replace(".", "", 1).isdigit() else None
        shoe_sz = str(measurements.get("shoe_size") or "").strip().upper()

        if not foot_len and not shoe_sz:
            return None

        # Try matching foot length in cm column (typically values between 18 and 34 cm)
        foot_col = -1
        if headers:
            for j, h in enumerate(headers):
                if any(k in h.lower() for k in ("foot", "insole", "cm", "heel", "length")):
                    foot_col = j
                    break
        if foot_col < 0 or foot_col >= ncols:
            for j in range(ncols):
                col_maxes = [hi for r in rows if j < len(r["ranges"]) for _, hi in [r["ranges"][j]]]
                if col_maxes and all(18.0 <= v <= 34.0 for v in col_maxes):
                    foot_col = j
                    break

        if foot_len and foot_col >= 0:
            chosen_i = None
            # Find the best row where foot length fits the bracket [lo, hi]
            for i, r in enumerate(rows):
                if foot_col < len(r["ranges"]):
                    lo, hi = r["ranges"][foot_col]
                    if lo <= foot_len <= hi:
                        chosen_i = i
                        break
                    elif foot_len <= hi:
                        chosen_i = i
                        break
            if chosen_i is None:
                chosen_i = len(rows) - 1

            chosen = rows[chosen_i]
            smaller_alt = rows[chosen_i - 1] if chosen_i > 0 else None
            larger_alt = rows[chosen_i + 1] if chosen_i + 1 < len(rows) else None
            alts = []
            if smaller_alt:
                alts.append({"size": smaller_alt["label"].upper(), "fit": "snug"})
            if larger_alt:
                alts.append({"size": larger_alt["label"].upper(), "fit": "loose"})

            reason = f"Heuristic match: your foot length ({foot_len:g} cm) fits size {chosen['label'].upper()}."
            return {
                "recommended_size": chosen["label"].upper(),
                "confidence": 0.65,
                "garment_type": "shoes",
                "size_chart_units": "cm",
                "matched_columns": ["foot_length"],
                "reasoning": reason,
                "alternatives": alts,
            }

        if shoe_sz:
            for r in rows:
                if (
                    r["label"].upper() == shoe_sz
                    or shoe_sz in r["label"].upper()
                    or re.search(r"\b" + re.escape(shoe_sz) + r"\b", r["raw"].upper())
                ):
                    return {
                        "recommended_size": r["label"].upper(),
                        "confidence": 0.60,
                        "garment_type": "shoes",
                        "size_chart_units": "cm",
                        "matched_columns": ["shoe_size"],
                        "reasoning": f"Heuristic match: size {r['label'].upper()} matches your standard shoe size ({shoe_sz}).",
                        "alternatives": [],
                    }
        return None

    # -------------------------------------------------------------
    # 2. APPAREL SIZING (Upper-Body, Lower-Body, Full-Body)
    # -------------------------------------------------------------
    # Filter user measurements by category so irrelevant parts NEVER constrain fit.
    if category == "upper":
        ALLOWED_FIELDS = ("chest", "bust", "shoulder", "shoulders", "sleeve", "length", "neck")
        FALLBACK_SIZE_KEY = "shirt_size"
    elif category == "lower":
        ALLOWED_FIELDS = ("waist", "hip", "hips", "inseam", "outseam", "thigh")
        FALLBACK_SIZE_KEY = "pants_size"
    else:  # full or unknown
        ALLOWED_FIELDS = ("chest", "bust", "waist", "hip", "hips", "shoulder", "shoulders", "length", "inseam")
        FALLBACK_SIZE_KEY = "shirt_size"

    user_vals: dict[str, float] = {}
    for k, v in measurements.items():
        if not isinstance(v, (int, float)):
            continue
        kl = str(k).lower().strip()
        for f in ALLOWED_FIELDS:
            if f == kl or (f in kl and "length" not in kl and "size" not in kl):
                user_vals[f] = float(v)
                break

    # Fallback to clothing size if no body tape measurements
    if not user_vals:
        usual_size = str(measurements.get(FALLBACK_SIZE_KEY) or "").strip().upper()
        if usual_size:
            for r in rows:
                if (
                    r["label"].upper() == usual_size
                    or usual_size in r["label"].upper()
                    or re.search(r"\b" + re.escape(usual_size) + r"\b", r["raw"].upper())
                ):
                    return {
                        "recommended_size": r["label"].upper(),
                        "confidence": 0.55,
                        "garment_type": garment_type or ("shirt" if category == "upper" else "pants"),
                        "size_chart_units": "cm",
                        "matched_columns": [FALLBACK_SIZE_KEY],
                        "reasoning": f"Heuristic match: size {r['label'].upper()} matches your usual size ({usual_size}).",
                        "alternatives": [],
                    }
        return None

    _FIELD_SYNONYMS: dict[str, tuple[str, ...]] = {
        "chest":     ("chest", "bust"),
        "bust":      ("bust", "chest"),
        "waist":     ("waist",),
        "hip":       ("hip", "hips"),
        "hips":      ("hip", "hips"),
        "shoulder":  ("shoulder", "shoulders", "across shoulder"),
        "shoulders": ("shoulder", "shoulders", "across shoulder"),
        "inseam":    ("inseam", "inside leg"),
        "sleeve":    ("sleeve", "sleeve length"),
        "length":    ("length", "back length", "body length"),
        "thigh":     ("thigh",),
        "neck":      ("neck",),
    }

    def _header_index_for(field: str) -> int:
        if not headers:
            return -1
        body = list(headers)
        if body and (body[0] in HEADER_TOKENS or "size" in body[0]):
            body = body[1:]
        synonyms = _FIELD_SYNONYMS.get(field.lower(), (field.lower(),))
        for j, htext in enumerate(body):
            for syn in synonyms:
                if syn in htext:
                    return j
        return -1

    col_ranks: list[int] = sorted(
        range(ncols),
        key=lambda j: (
            min(lo for lo, _ in columns[j]) if columns[j] else float("inf")
        ),
    )
    _FIELD_RANK = {
        "waist": 0,
        "chest": 1, "bust": 1,
        "shoulders": 1, "shoulder": 1,
        "inseam": 1,
        "hip": 2, "hips": 2,
    }

    def _assign_column(field: str, v: float) -> int:
        idx = _header_index_for(field)
        if 0 <= idx < ncols:
            ranges = columns[idx]
            if ranges:
                col_max = max(hi for _, hi in ranges)
                if col_max >= v:
                    return idx
        if not headers:  # Only do rank fallback when there were no headers
            rank = _FIELD_RANK.get(field.lower(), 1)
            if rank >= len(col_ranks):
                rank = len(col_ranks) - 1
            candidate = col_ranks[rank]
            ranges = columns[candidate]
            if ranges and max(hi for _, hi in ranges) >= v:
                return candidate
            for j, rng_list in enumerate(columns):
                if rng_list and max(hi for _, hi in rng_list) >= v:
                    return j
        return -1

    field_to_col: dict[str, int] = {
        f: _assign_column(f, v) for f, v in user_vals.items()
    }

    # Pick the primary anchor field appropriately
    if category == "upper":
        primary_field = next((f for f in ("chest", "bust", "shoulders", "shoulder") if f in user_vals), next(iter(user_vals)))
    elif category == "lower":
        primary_field = next((f for f in ("waist", "hip", "hips") if f in user_vals), next(iter(user_vals)))
    else:
        primary_field = next((f for f in ("chest", "bust", "waist", "hip") if f in user_vals), next(iter(user_vals)))

    # If primary field could not map to a column and we have columns, pick candidate column for primary field
    if field_to_col.get(primary_field, -1) < 0 and ncols > 0:
        for j, rng_list in enumerate(columns):
            if rng_list and max(hi for _, hi in rng_list) >= user_vals[primary_field]:
                field_to_col[primary_field] = j
                break

    TIE_BUFFER_CM = 0.5

    def _row_accommodates(row: dict[str, Any]) -> bool:
        checked_any = False
        for f, v in user_vals.items():
            j = field_to_col.get(f, -1)
            if j < 0 or j >= len(row["ranges"]):
                continue
            checked_any = True
            _, hi = row["ranges"][j]
            if v > hi:
                return False
        return checked_any

    def _row_is_tight(row: dict[str, Any]) -> bool:
        for f, v in user_vals.items():
            j = field_to_col.get(f, -1)
            if j < 0 or j >= len(row["ranges"]):
                continue
            lo, hi = row["ranges"][j]
            if hi == lo:
                continue
            if lo <= v <= hi and (hi - v) < TIE_BUFFER_CM:
                return True
        return False

    chosen_i: int | None = None
    for i, r in enumerate(rows):
        if _row_accommodates(r):
            chosen_i = i
            break

    bumped = False
    if chosen_i is None:
        chosen_i = len(rows) - 1
    elif _row_is_tight(rows[chosen_i]) and chosen_i + 1 < len(rows):
        chosen_i += 1
        bumped = True

    user_anchor_val = user_vals[primary_field]
    chosen = rows[chosen_i]
    smaller_alt = rows[chosen_i - 1] if chosen_i > 0 else None

    # For full-body/sets, check if multiple dimensions constrained the size
    if category == "full":
        upper_f = next((f for f in ("chest", "bust", "shoulders", "shoulder") if f in user_vals and field_to_col.get(f, -1) >= 0), None)
        lower_f = next((f for f in ("waist", "hip", "hips") if f in user_vals and field_to_col.get(f, -1) >= 0), None)
        if upper_f and lower_f:
            reason = (
                f"Heuristic match: size {chosen['label'].upper()} comfortably accommodates both your "
                f"top ({upper_f} {user_vals[upper_f]:g} cm) and bottom ({lower_f} {user_vals[lower_f]:g} cm)."
            )
        elif bumped:
            reason = (
                f"Heuristic match: your {primary_field} ({user_anchor_val:g} cm) is right "
                f"at the upper edge of the smaller size, so DressApp recommends "
                f"the slightly bigger size {chosen['label'].upper()}."
            )
        else:
            reason = (
                f"Heuristic match: your measurements fit the {chosen['label'].upper()} row."
            )
    elif bumped:
        reason = (
            f"Heuristic match: your {primary_field} ({user_anchor_val:g} cm) is right "
            f"at the upper edge of the smaller size, so DressApp recommends "
            f"the slightly bigger size {chosen['label'].upper()}."
        )
    else:
        reason = (
            f"Heuristic match: your {primary_field} ({user_anchor_val:g} cm) fits "
            f"the {chosen['label'].upper()} row."
        )

    alternatives: list[dict[str, Any]] = []
    if bumped and smaller_alt is not None:
        alternatives.append({
            "size": smaller_alt["label"].upper(),
            "fit": "snug",
        })

    matched_cols = [f for f, j in field_to_col.items() if j >= 0]
    if not matched_cols:
        matched_cols = [primary_field]

    return {
        "recommended_size": chosen["label"].upper(),
        "confidence": 0.55,
        "garment_type": garment_type or ("shirt" if category == "upper" else ("pants" if category == "lower" else "unknown")),
        "size_chart_units": phase2_units,
        "matched_columns": matched_cols,
        "reasoning": reason,
        "alternatives": alternatives,
    }


# --------------------------- vision call -----------------------------
