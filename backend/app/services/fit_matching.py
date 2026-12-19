"""Server-side privacy-preserving body-measurement fit matching for Marketplace.

Compares a seller's and buyer's body measurements in canonical metric units (cm/kg)
to overcome regional/brand size tag discrepancies (e.g. CN M vs EU S vs US XS).

PRIVACY INVARIANT:
Raw seller measurement values (height, weight, chest, waist, hip, foot_length, etc.)
are NEVER returned by any function in this module. Output contains only relative
statuses, directional hints, coarse delta bands, and missing field keys.
"""
from __future__ import annotations

import re
from typing import Any, Literal

FitMethod = Literal["body_measurements", "label_fallback", "accessory_exempt"]
FitStatus = Literal["match", "close", "mismatch", "fallback"]
FitDirection = Literal["similar", "likely_too_small", "likely_too_large", "mixed"]
DimDirection = Literal["similar", "smaller", "larger"]
DeltaBand = Literal[
    "within_tolerance",
    "slightly_smaller",
    "slightly_larger",
    "much_smaller",
    "much_larger",
]

LENGTH_FIELDS: tuple[str, ...] = (
    "height",
    "waist",
    "chest",
    "hip",
    "shoulders",
    "sleeve",
    "inseam",
    "outseam",
    "foot_length",
)
WEIGHT_FIELDS: tuple[str, ...] = ("weight",)

IN_TO_CM = 2.54
LB_TO_KG = 0.45359237

# Category tolerance matrix (canonical metric cm / kg):
# category_group -> {
#   "primary": tuple[dim_key, ...],
#   "secondary": tuple[dim_key, ...],
#   "tolerances": { dim_key: (match_tol, close_tol) },
#   "ease_dims": tuple[dim_key, ...],  # dims getting +2 cm when seller > buyer for outerwear/oversized
# }
CATEGORY_SPECS: dict[str, dict[str, Any]] = {
    "footwear": {
        "primary": ("foot_length",),
        "secondary": (),
        "tolerances": {
            "foot_length": (0.7, 1.2),
        },
        "ease_dims": (),
    },
    "top": {
        "primary": ("chest", "waist"),
        "secondary": ("height", "weight"),
        "tolerances": {
            "chest": (5.0, 8.0),
            "waist": (5.0, 8.0),
            "height": (7.0, 11.0),
            "weight": (7.0, 11.0),
        },
        "ease_dims": ("chest", "waist"),
    },
    "outer_layer": {
        "primary": ("chest", "waist"),
        "secondary": ("height", "weight"),
        "tolerances": {
            "chest": (5.0, 8.0),
            "waist": (5.0, 8.0),
            "height": (7.0, 11.0),
            "weight": (7.0, 11.0),
        },
        "ease_dims": ("chest", "waist"),
    },
    "bottom": {
        "primary": ("waist", "height"),
        "secondary": ("hip", "weight"),
        "tolerances": {
            "waist": (4.0, 7.0),
            "height": (7.0, 11.0),
            "hip": (5.0, 8.0),
            "weight": (7.0, 11.0),
        },
        "ease_dims": (),
    },
    "full_body": {
        "primary": ("chest", "waist", "height"),
        "secondary": ("hip", "weight"),
        "tolerances": {
            "chest": (5.0, 8.0),
            "waist": (4.0, 7.0),
            "height": (6.0, 10.0),
            "hip": (5.0, 8.0),
            "weight": (7.0, 11.0),
        },
        "ease_dims": ("chest", "waist"),
    },
    "underwear": {
        "primary": ("chest", "waist"),
        "secondary": (),
        "tolerances": {
            "chest": (4.0, 6.0),
            "waist": (4.0, 6.0),
        },
        "ease_dims": (),
    },
}

_LETTER_SIZE_MAP: dict[str, int] = {
    "XXS": 0,
    "XS": 1,
    "EXTRA SMALL": 1,
    "S": 2,
    "SMALL": 2,
    "M": 3,
    "MEDIUM": 3,
    "L": 4,
    "LARGE": 4,
    "XL": 5,
    "EXTRA LARGE": 5,
    "1X": 5,
    "1XL": 5,
    "XXL": 6,
    "2XL": 6,
    "2X": 6,
    "XXXL": 7,
    "3XL": 7,
    "3X": 7,
    "4XL": 8,
    "4X": 8,
}

_ONE_SIZE_STRINGS = frozenset({
    "one size",
    "one size fits all",
    "one-size",
    "os",
    "osfa",
    "freesize",
    "free size",
    "free",
    "all",
    "uni",
    "unique",
})

_RE_MEN = re.compile(
    r"(?:^|[^\w])(?:men['’]?s|mens|for men|herren|homme|uomo|hombre|גברים|للرجال|мужской|мужские)(?=$|[^\w])|男装|メンズ|남성",
    re.IGNORECASE | re.UNICODE,
)
_RE_WOMEN = re.compile(
    r"(?:^|[^\w])(?:women['’]?s|womens|for women|damen|femme|donna|mujer|נשים|للنساء|женский|женские)(?=$|[^\w])|女装|レディース|여성",
    re.IGNORECASE | re.UNICODE,
)
_RE_KIDS = re.compile(
    r"(?:^|[^\w])(?:kids?|children|boys?|girls?|toddler|ילדים|أطفال|дети)(?=$|[^\w])|童装|キッズ|아동",
    re.IGNORECASE | re.UNICODE,
)
_RE_UNISEX = re.compile(
    r"(?:^|[^\w])(?:unisex|יוניסקס|унисекс)(?=$|[^\w])|均码男女同款|ユニセックス|유니섹스",
    re.IGNORECASE | re.UNICODE,
)
_RE_NUM = re.compile(r"(\d+(?:\.\d+)?)")
_RE_SYS = re.compile(r"(?:^|[^\w])(EU|EUR|IT|FR|US|UK|CM)(?=$|[^\w])", re.IGNORECASE | re.UNICODE)
_RE_LETTER_RANGE = re.compile(
    r"^(XXXL|XXL|XXS|XS|XL|4XL|3XL|2XL|3X|2X|1XL|1X|S|M|L)\s*[/\-]\s*(XXXL|XXL|XXS|XS|XL|4XL|3XL|2XL|3X|2X|1XL|1X|S|M|L)$"
)
_RE_COMP_LETTER = re.compile(
    r"/\s*(XXXL|XXL|XXS|XS|XL|4XL|3XL|2XL|3X|2X|1XL|1X|S|M|L)(?=$|[^\w])",
    re.UNICODE,
)


def _to_positive_float(val: Any) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        f = float(val)
        return f if f > 0 else None
    if isinstance(val, str):
        s = val.strip().replace(",", ".")
        if not s:
            return None
        m = _RE_NUM.search(s)
        if not m:
            return None
        try:
            f = float(m.group(1))
            return f if f > 0 else None
        except ValueError:
            return None
    return None


def normalize_measurements_to_metric(
    body_measurements: dict[str, Any] | None,
    units: dict[str, Any] | None = None,
) -> dict[str, float]:
    """Convert a user's stored display-unit body measurements into canonical cm / kg.

    Includes legacy sanity guards for rows missing explicit unit metadata
    (e.g. ``height`` between 40..99 is treated as inches; ``foot_length`` 6..15.9 as inches).
    """
    if not isinstance(body_measurements, dict):
        return {}

    length_unit = str((units or {}).get("length") or "cm").strip().lower()
    weight_unit = str((units or {}).get("weight") or "kg").strip().lower()
    is_in = length_unit in ("in", "inch", "inches", "imperial")
    is_lb = weight_unit in ("lb", "lbs", "pound", "pounds", "imperial")

    out: dict[str, float] = {}
    for field in LENGTH_FIELDS:
        raw = _to_positive_float(body_measurements.get(field))
        if raw is None:
            continue
        if is_in:
            # Guard against already-metric rows saved under imperial preference
            if field == "height" and raw >= 120:
                val_cm = raw
            elif field == "foot_length" and raw >= 18:
                val_cm = raw
            else:
                val_cm = raw * IN_TO_CM
        else:
            # Legacy sanity guards when unit is missing/metric
            if field == "height" and 40.0 <= raw < 100.0:
                val_cm = raw * IN_TO_CM
            elif field == "foot_length" and 6.0 <= raw < 16.0:
                val_cm = raw * IN_TO_CM
            else:
                val_cm = raw
        out[field] = round(val_cm, 2)

    for field in WEIGHT_FIELDS:
        raw = _to_positive_float(body_measurements.get(field))
        if raw is None:
            continue
        val_kg = raw * LB_TO_KG if is_lb else raw
        out[field] = round(val_kg, 2)

    return out


def classify_category_group(category: str | None) -> str:
    """Map canonical or synonym category labels into a fit-matching tolerance group."""
    c = str(category or "").strip().lower().replace("_", " ").replace("-", " ")
    if not c:
        return "top"
    if any(k in c for k in ("accessory", "accessories", "headwear", "hat", "cap", "bag", "scarf", "belt", "jewel", "sunglass", "watch", "glove", "beanie")):
        return "accessory"
    if any(k in c for k in ("footwear", "shoe", "sneaker", "boot", "sandal", "heel", "loafer", "flat", "slipper", "trainer")):
        return "footwear"
    if any(k in c for k in ("underwear", "bra", "brief", "boxer", "lingerie", "sock", "intimate")):
        return "underwear"
    if any(k in c for k in ("full body", "fullbody", "dress", "jumpsuit", "romper", "one piece", "suit", "overall", "gown")):
        return "full_body"
    if any(k in c for k in ("bottom", "pant", "jean", "trouser", "short", "skirt", "legging", "chino", "jogger")):
        return "bottom"
    if any(k in c for k in ("outer layer", "outerwear", "shell", "coat", "jacket", "parka", "blazer", "trench", "puffer", "windbreaker")):
        return "outer_layer"
    return "top"


def normalize_gender(val: Any) -> str | None:
    if not val:
        return None
    s = str(val).strip().lower()
    if s in ("men", "mens", "men's", "male", "man", "homme", "herren", "hombre", "uomo", "m"):
        return "men"
    if s in ("women", "womens", "women's", "female", "woman", "femme", "damen", "mujer", "donna", "f"):
        return "women"
    if s in ("unisex", "genderless", "all"):
        return "unisex"
    if s in ("kids", "children", "child", "boy", "boys", "girl", "girls", "toddler", "infant"):
        return "kids"
    return None


def infer_listing_gender(listing: dict[str, Any] | None) -> str | None:
    if not isinstance(listing, dict):
        return None
    explicit = normalize_gender(listing.get("gender"))
    if explicit:
        return explicit
    tags = listing.get("tags") or []
    tags_str = " ".join(str(t) for t in tags) if isinstance(tags, list) else str(tags)
    text = f"{listing.get('title') or ''} {listing.get('description') or ''} {tags_str}".lower()
    if _RE_MEN.search(text):
        return "men"
    if _RE_WOMEN.search(text):
        return "women"
    if _RE_KIDS.search(text):
        return "kids"
    if _RE_UNISEX.search(text):
        return "unisex"
    return None


def _is_relaxed_or_oversized(listing: dict[str, Any]) -> bool:
    tags = listing.get("tags") or []
    parts = [
        str(listing.get("fit") or ""),
        str(listing.get("title") or ""),
        str(listing.get("description") or ""),
        " ".join(str(t) for t in tags) if isinstance(tags, list) else str(tags),
    ]
    blob = " ".join(parts).lower()
    return any(tok in blob for tok in ("oversized", "loose", "relaxed fit", "baggy", "boxy", "wide fit"))


def _parse_letter_range(raw: str | None) -> tuple[int, int] | None:
    if not raw:
        return None
    cleaned = str(raw).strip().upper()
    if cleaned in _LETTER_SIZE_MAP:
        idx = _LETTER_SIZE_MAP[cleaned]
        return (idx, idx)
    rm = _RE_LETTER_RANGE.match(cleaned)
    if rm:
        a = _LETTER_SIZE_MAP.get(rm.group(1))
        b = _LETTER_SIZE_MAP.get(rm.group(2))
        if a is not None and b is not None:
            return (min(a, b), max(a, b))
    cm = _RE_COMP_LETTER.search(cleaned)
    if cm and cm.group(1) in _LETTER_SIZE_MAP:
        idx = _LETTER_SIZE_MAP[cm.group(1)]
        return (idx, idx)
    return None


def _parse_system_num(raw: str | None) -> tuple[str | None, float | None]:
    if not raw:
        return (None, None)
    s = str(raw).strip()
    sm = _RE_SYS.search(s)
    sys_code: str | None = None
    if sm:
        tok = sm.group(1).upper()
        sys_code = "EU" if tok == "EUR" else tok
    nm = _RE_NUM.search(s)
    if not nm:
        return (sys_code, None)
    try:
        return (sys_code, float(nm.group(1)))
    except ValueError:
        return (sys_code, None)


def _derive_buyer_label_size(buyer: dict[str, Any], group: str) -> str | None:
    bm = buyer.get("body_measurements")
    if not isinstance(bm, dict):
        return None
    if group == "footwear":
        return str(bm.get("shoe_size") or "").strip() or None
    if group == "bottom":
        return str(bm.get("pants_size") or bm.get("shirt_size") or "").strip() or None
    if group == "full_body":
        return str(bm.get("dress_size") or bm.get("shirt_size") or bm.get("pants_size") or "").strip() or None
    if group == "underwear":
        return str(bm.get("bra_size") or bm.get("shirt_size") or bm.get("pants_size") or "").strip() or None
    return str(bm.get("shirt_size") or "").strip() or None


def _compare_labels_eligible(listing_size: str | None, buyer_size: str | None, group: str) -> bool:
    """Lightweight server-side label comparison used ONLY for fits_me filtering on fallback items."""
    ls = str(listing_size or "").strip()
    bs = str(buyer_size or "").strip()
    if not ls or not bs:
        return False
    if ls.lower() in _ONE_SIZE_STRINGS or bs.lower() in _ONE_SIZE_STRINGS:
        return True
    if ls.upper() == bs.upper():
        return True

    lr = _parse_letter_range(ls)
    br = _parse_letter_range(bs)
    if lr is not None and br is not None:
        return not (lr[1] < br[0] or lr[0] > br[1])

    lsys, lnum = _parse_system_num(ls)
    bsys, bnum = _parse_system_num(bs)
    if lnum is not None and bnum is not None:
        if group == "footwear":
            def _shoe_us(sys_c: str | None, val: float) -> float:
                if sys_c == "EU" or (sys_c is None and 32.0 <= val <= 50.0):
                    return val - 33.0
                if sys_c == "UK":
                    return val + 1.0
                return val
            return abs(_shoe_us(lsys, lnum) - _shoe_us(bsys, bnum)) <= 0.5
        if lsys in ("EU", "IT", "FR"):
            lnum = lnum - 32.0
        elif lsys == "UK":
            lnum = lnum - 4.0
        if bsys in ("EU", "IT", "FR"):
            bnum = bnum - 32.0
        elif bsys == "UK":
            bnum = bnum - 4.0
        return abs(lnum - bnum) <= 1.0

    return False


def _evaluate_dimension(
    key: str,
    role: Literal["primary", "secondary"],
    seller_val: float,
    buyer_val: float,
    match_tol: float,
    close_tol: float,
    ease_bonus: bool,
) -> dict[str, Any]:
    delta = seller_val - buyer_val
    abs_delta = abs(delta)

    # Extra +2 cm upper allowance for outerwear / oversized garments when seller > buyer
    bonus = 2.0 if (ease_bonus and delta > 0) else 0.0
    eff_match = match_tol + bonus
    eff_close = close_tol + bonus

    if abs_delta <= eff_match:
        status: Literal["match", "close", "mismatch"] = "match"
        direction: DimDirection = "similar"
        delta_band: DeltaBand = "within_tolerance"
    elif abs_delta <= eff_close:
        status = "close"
        direction = "larger" if delta > 0 else "smaller"
        delta_band = "slightly_larger" if delta > 0 else "slightly_smaller"
    else:
        status = "mismatch"
        direction = "larger" if delta > 0 else "smaller"
        delta_band = "much_larger" if delta > 0 else "much_smaller"

    return {
        "key": key,
        "role": role,
        "status": status,
        "direction": direction,
        "delta_band": delta_band,
    }


def compute_listing_fit_match(
    listing: dict[str, Any],
    seller: dict[str, Any] | None,
    buyer: dict[str, Any] | None,
) -> dict[str, Any] | None:
    """Compute a privacy-safe fit_match verdict for an authenticated buyer viewing a listing.

    Returns ``None`` if ``buyer`` is unauthenticated or is the listing's own seller.
    Never exposes raw seller measurement numbers.
    """
    if not isinstance(buyer, dict) or not buyer.get("id"):
        return None
    if buyer.get("id") == listing.get("seller_id"):
        return None

    group = classify_category_group(listing.get("category"))
    listing_gender = infer_listing_gender(listing)
    buyer_sex = normalize_gender(buyer.get("sex") or buyer.get("gender"))
    seller_sex = normalize_gender((seller or {}).get("sex") or (seller or {}).get("gender"))

    gender_match: bool | None = None
    gender_reason: str | None = None
    if listing_gender == "kids":
        gender_match = False
        gender_reason = "kids"
    elif listing_gender in ("men", "women") and buyer_sex in ("men", "women"):
        if listing_gender != buyer_sex:
            gender_match = False
            gender_reason = "men_on_women" if listing_gender == "men" else "women_on_men"
        else:
            gender_match = True
    elif listing_gender == "unisex":
        gender_match = True

    def _fallback(
        reason: str,
        missing_buyer: list[str] | None = None,
        missing_seller: list[str] | None = None,
    ) -> dict[str, Any]:
        buyer_label = _derive_buyer_label_size(buyer, group)
        label_ok = _compare_labels_eligible(listing.get("size"), buyer_label, group)
        fits_me_eligible = (gender_match is not False) and label_ok
        status: FitStatus = "mismatch" if gender_match is False else "fallback"
        return {
            "method": "label_fallback",
            "status": status,
            "score": None,
            "direction": None,
            "gender_match": gender_match,
            "gender_reason": gender_reason,
            "category_group": group,
            "fits_me_eligible": fits_me_eligible,
            "fallback_reason": reason,
            "missing_buyer_fields": missing_buyer or [],
            "missing_seller_fields": missing_seller or [],
            "dimensions": [],
        }

    # 1. Accessories / headwear are size-exempt
    if group == "accessory":
        return {
            "method": "accessory_exempt",
            "status": "mismatch" if gender_match is False else "match",
            "score": 0 if gender_match is False else 100,
            "direction": "similar",
            "gender_match": gender_match,
            "gender_reason": gender_reason,
            "category_group": group,
            "fits_me_eligible": gender_match is not False,
            "fallback_reason": None,
            "missing_buyer_fields": [],
            "missing_seller_fields": [],
            "dimensions": [],
        }

    # 2. Auto-guards: skip seller measurements when they don't represent the garment
    source = str(listing.get("source") or "").strip()
    if source in ("Brand", "Retail"):
        return _fallback("brand_listing")
    if listing.get("fits_seller_body") is False:
        return _fallback("seller_opted_out")
    if not isinstance(seller, dict):
        return _fallback("missing_seller_measurements")
    if listing_gender == "kids" or (
        listing_gender in ("men", "women")
        and seller_sex in ("men", "women")
        and listing_gender != seller_sex
    ):
        return _fallback("seller_gender_mismatch")

    # 3. Normalize both users' measurements to canonical metric (cm / kg)
    seller_m = normalize_measurements_to_metric(
        seller.get("body_measurements"), seller.get("units")
    )
    buyer_m = normalize_measurements_to_metric(
        buyer.get("body_measurements"), buyer.get("units")
    )

    spec = CATEGORY_SPECS.get(group, CATEGORY_SPECS["top"])
    primary_fields: tuple[str, ...] = spec["primary"]
    secondary_fields: tuple[str, ...] = spec["secondary"]
    all_fields = primary_fields + secondary_fields
    tolerances: dict[str, tuple[float, float]] = spec["tolerances"]
    ease_dims: tuple[str, ...] = spec["ease_dims"]
    is_relaxed = (group == "outer_layer") or _is_relaxed_or_oversized(listing)

    missing_buyer = [f for f in all_fields if f not in buyer_m]
    missing_seller = [f for f in all_fields if f not in seller_m]

    shared_primary = [f for f in primary_fields if f in seller_m and f in buyer_m]
    shared_all = [f for f in all_fields if f in seller_m and f in buyer_m]

    # 4. Coverage requirements
    if group == "footwear":
        if "foot_length" not in shared_primary:
            reason = (
                "missing_buyer_measurements"
                if "foot_length" not in buyer_m
                else "missing_seller_measurements"
            )
            return _fallback(
                reason,
                missing_buyer=["foot_length"] if "foot_length" not in buyer_m else [],
                missing_seller=["foot_length"] if "foot_length" not in seller_m else [],
            )
    else:
        has_core_primary = (
            ("waist" in shared_primary)
            if group == "bottom"
            else ("chest" in shared_primary or "waist" in shared_primary)
        )
        if len(shared_all) < 2 or not has_core_primary:
            buyer_has_core = (
                ("waist" in buyer_m)
                if group == "bottom"
                else ("chest" in buyer_m or "waist" in buyer_m)
            )
            buyer_enough = buyer_has_core and sum(1 for f in all_fields if f in buyer_m) >= 2
            reason = (
                "missing_seller_measurements"
                if buyer_enough
                else "missing_buyer_measurements"
            )
            return _fallback(
                reason,
                missing_buyer=missing_buyer,
                missing_seller=missing_seller,
            )

    # 5. Evaluate each shared dimension (privacy-safe: no raw numbers!)
    dimensions: list[dict[str, Any]] = []
    weighted_sum = 0.0
    total_weight = 0.0

    for key in all_fields:
        if key not in seller_m or key not in buyer_m:
            continue
        role: Literal["primary", "secondary"] = "primary" if key in primary_fields else "secondary"
        match_tol, close_tol = tolerances[key]
        ease_bonus = is_relaxed and (key in ease_dims)
        dim = _evaluate_dimension(
            key=key,
            role=role,
            seller_val=seller_m[key],
            buyer_val=buyer_m[key],
            match_tol=match_tol,
            close_tol=close_tol,
            ease_bonus=ease_bonus,
        )
        dimensions.append(dim)

        w = 2.0 if role == "primary" else 1.0
        pts = 100.0 if dim["status"] == "match" else (72.0 if dim["status"] == "close" else 25.0)
        weighted_sum += pts * w
        total_weight += w

    score = int(round(weighted_sum / total_weight)) if total_weight > 0 else 0

    # 6. Aggregate overall status & direction
    primary_dims = [d for d in dimensions if d["role"] == "primary"]
    secondary_dims = [d for d in dimensions if d["role"] == "secondary"]

    if gender_match is False:
        status: FitStatus = "mismatch"
        fits_me_eligible = False
    elif any(d["status"] == "mismatch" for d in primary_dims):
        status = "mismatch"
        fits_me_eligible = False
    elif all(d["status"] == "match" for d in primary_dims) and not any(
        d["status"] == "mismatch" for d in secondary_dims
    ):
        status = "match"
        fits_me_eligible = True
    else:
        status = "close"
        fits_me_eligible = True

    if status == "match":
        direction: FitDirection = "similar"
    else:
        non_sim = [d["direction"] for d in primary_dims if d["direction"] != "similar"]
        if not non_sim:
            non_sim = [d["direction"] for d in secondary_dims if d["direction"] != "similar"]
        larger_n = sum(1 for d in non_sim if d == "larger")
        smaller_n = sum(1 for d in non_sim if d == "smaller")
        if larger_n > 0 and smaller_n == 0:
            direction = "likely_too_large"
        elif smaller_n > 0 and larger_n == 0:
            direction = "likely_too_small"
        elif larger_n > smaller_n:
            direction = "likely_too_large"
        elif smaller_n > larger_n:
            direction = "likely_too_small"
        elif larger_n > 0 and smaller_n > 0:
            direction = "mixed"
        else:
            direction = "similar"

    return {
        "method": "body_measurements",
        "status": status,
        "score": score,
        "direction": direction,
        "gender_match": gender_match,
        "gender_reason": gender_reason,
        "category_group": group,
        "fits_me_eligible": fits_me_eligible,
        "fallback_reason": None,
        "missing_buyer_fields": missing_buyer,
        "missing_seller_fields": [],  # never leak which specific fields seller left blank on a match
        "dimensions": dimensions,
    }
