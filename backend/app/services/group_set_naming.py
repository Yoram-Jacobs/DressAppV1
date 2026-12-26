"""Deterministic semantic naming for multi-piece closet item groups/sets.

When a user groups multiple distinct garment pieces together (e.g., dragging a
vest and dress pants onto a blazer -> 3-piece suit, or sweatpants onto a
sweatshirt -> tracksuit), we derive a meaningful set name (`group_name`) and
flag `is_group_set = True` WITHOUT overwriting any individual piece's own
`title`, `sub_category`, or `category`.
"""

from __future__ import annotations

import re
from typing import Any

_RE_VEST = re.compile(
    r"(?:^|[^\w])(?:vests?|waistcoats?|gilets?|suit\s*vests?|dress\s*vests?|sweater\s*vests?"
    r"|ווסט(?:ים)?|וסט(?:ים)?|אפוד(?:ה|ות)|صديري|جيليه|chaleco|weste|colete|жилет)(?=$|[^\w])|马甲|背心|ベスト|조끼",
    re.IGNORECASE | re.UNICODE,
)
_RE_JACKET_BLAZER = re.compile(
    r"(?:^|[^\w])(?:blazers?|suit\s*jackets?|sport\s*coats?|tuxedos?|dinner\s*jackets?"
    r"|jackets?|coats?|sakko|giacca|veste|chaqueta|americana|בלייזר|מקטורן|ז['’׳]?קט|ג['’׳]?קט|מעיל"
    r"|بليزر|جاكيت|سترة|пиджак|жакет|куртка)(?=$|[^\w])|西装|夹克|ジャケット|ブレザー|재킷|블레이저",
    re.IGNORECASE | re.UNICODE,
)
_RE_PANTS = re.compile(
    r"(?:^|[^\w])(?:pants?|trousers?|slacks?|chinos?|dress\s*pants?|suit\s*pants?"
    r"|מכנסיים|מכנסי|מכנס|بنطال|سروال|pantal[oó]n|hose|pantaloni|calça|брюки|штаны)(?=$|[^\w])|裤|パンツ|바지",
    re.IGNORECASE | re.UNICODE,
)
_RE_SKIRT = re.compile(
    r"(?:^|[^\w])(?:skirts?|חצאית|חצאיות|تنورة|falda|jupe|rock|gonna|saia|юбка)(?=$|[^\w])|裙|スカート|치마",
    re.IGNORECASE | re.UNICODE,
)
_RE_SWEAT_TOP = re.compile(
    r"(?:^|[^\w])(?:sweatshirts?|hoodies?|track\s*jackets?|track\s*tops?|zip[-_\s]*ups?|pullovers?"
    r"|סווטשירט|סווטשרט|קפוצ['’׳]?ון|טראק\s*ז['’׳]?קט|טרנינג|سويت\s*شيرت|هودي"
    r"|sudadera|kapuzenpullover|felpa|moletom|толстовка|худи)(?=$|[^\w])|卫衣|パーカー|후드|맨투맨",
    re.IGNORECASE | re.UNICODE,
)
_RE_SWEAT_BOTTOM = re.compile(
    r"(?:^|[^\w])(?:sweatpants?|joggers?|track\s*pants?|jogging\s*pants?"
    r"|מכנסי\s*טרנינג|טרנינג|ג['’׳]?וגר|גוגר|שרוולון|بنطال\s*رياضي|سروال\s*رياضي"
    r"|pantal[oó]n\s*deportivo|jogginghose|спортивные\s*штаны|джоггеры)(?=$|[^\w])|运动裤|スウェットパンツ|조거|트레이닝",
    re.IGNORECASE | re.UNICODE,
)
_RE_TRACK_WORD = re.compile(
    r"(?:^|[^\w])(?:tracksuits?|sweatsuits?|jogging\s*suits?|טרנינג)(?=$|[^\w])",
    re.IGNORECASE | re.UNICODE,
)
_RE_SHIRT_TOP = re.compile(
    r"(?:^|[^\w])(?:shirts?|t[-_\s]*shirts?|tees?|blouses?|polos?|tops?|חולצ[הת]|טי[-_\s]*שירט|פולו|قميص|بلوزة)(?=$|[^\w])",
    re.IGNORECASE | re.UNICODE,
)
_RE_SHORTS = re.compile(
    r"(?:^|[^\w])(?:shorts?|שורטס|מכנסיים\s*קצרים|מכנס\s*קצר|شورت|bermuda|шорты)(?=$|[^\w])",
    re.IGNORECASE | re.UNICODE,
)
_RE_SHOES = re.compile(
    r"(?:^|[^\w])(?:shoes?|sneakers?|boots?|loafers?|oxfords?|heels?|sandals?|footwear"
    r"|נעליים|נעלי|סניקרס|מגפיים|מגפונים|אוקספורד|סנדלים|حذاء|أحذية)(?=$|[^\w])",
    re.IGNORECASE | re.UNICODE,
)
_RE_STYLE_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("business", re.compile(r"(?:^|[^\w])(?:business|office|corporate|workwear|עסקים|עסקי|משרד|מחויט)(?=$|[^\w])", re.I | re.U)),
    ("formal", re.compile(r"(?:^|[^\w])(?:formal|tuxedo|black[-_\s]*tie|evening|ceremony|wedding|רשמי|אלגנט|טוקסידו|ערב|חתונה)(?=$|[^\w])", re.I | re.U)),
    ("sport", re.compile(r"(?:^|[^\w])(?:sport|athletic|gym|workout|activewear|fitness|ספורט|אימון|חדר\s*כושר)(?=$|[^\w])", re.I | re.U)),
]
_COLOR_MAP: dict[str, str] = {
    "black": "Black",
    "charcoal": "Charcoal",
    "charcoal gray": "Charcoal Gray",
    "charcoal grey": "Charcoal Gray",
    "gray": "Gray",
    "grey": "Gray",
    "white": "White",
    "ivory": "Ivory",
    "cream": "Cream",
    "beige": "Beige",
    "tan": "Tan",
    "camel": "Camel",
    "brown": "Brown",
    "navy": "Navy",
    "navy blue": "Navy",
    "blue": "Blue",
    "light blue": "Light Blue",
    "red": "Red",
    "burgundy": "Burgundy",
    "maroon": "Maroon",
    "green": "Green",
    "olive": "Olive",
    "pink": "Pink",
    "purple": "Purple",
    "yellow": "Yellow",
    "orange": "Orange",
    "khaki": "Khaki",
    "silver": "Silver",
    "gold": "Gold",
    "שחור": "Black",
    "אפור": "Gray",
    "לבן": "White",
    "בז": "Beige",
    "כחול": "Blue",
    "נייבי": "Navy",
    "חום": "Brown",
    "אדום": "Red",
    "בורדו": "Burgundy",
    "ירוק": "Green",
    "זית": "Olive",
}
_RE_TITLE_COLOR = re.compile(
    r"\b(black|white|navy|charcoal|gray|grey|beige|cream|ivory|brown|tan|camel|burgundy|olive|green|blue|red|pink|khaki)\b",
    re.IGNORECASE,
)


def _item_text(it: dict[str, Any]) -> str:
    return " ".join(
        str(it.get(k) or "")
        for k in ("title", "name", "sub_category", "item_type", "category", "caption", "description")
        if it.get(k)
    )


def _norm_cat(it: dict[str, Any]) -> str:
    return str(it.get("category") or "").strip().lower().replace(" ", "_")


def _is_vest(it: dict[str, Any]) -> bool:
    txt = _item_text(it)
    return bool(_RE_VEST.search(txt)) and "sweater vest dress" not in txt.lower()


def _is_jacket_or_blazer(it: dict[str, Any]) -> bool:
    if _is_vest(it):
        return False
    txt = _item_text(it)
    return bool(_RE_JACKET_BLAZER.search(txt)) and not bool(_RE_SWEAT_TOP.search(txt))


def _is_pants(it: dict[str, Any]) -> bool:
    txt = _item_text(it)
    cat = _norm_cat(it)
    if cat in ("bottom", "bottoms"):
        return not bool(_RE_SKIRT.search(txt))
    return (bool(_RE_PANTS.search(txt)) or bool(_RE_SWEAT_BOTTOM.search(txt))) and not _is_jacket_or_blazer(it)


def _is_skirt(it: dict[str, Any]) -> bool:
    return bool(_RE_SKIRT.search(_item_text(it)))


def _is_sweat_top(it: dict[str, Any]) -> bool:
    txt = _item_text(it)
    return bool(_RE_SWEAT_TOP.search(txt)) and not bool(_RE_SWEAT_BOTTOM.search(txt))


def _is_sweat_bottom(it: dict[str, Any]) -> bool:
    return bool(_RE_SWEAT_BOTTOM.search(_item_text(it)))


def _piece_role(it: dict[str, Any]) -> str:
    txt = _item_text(it)
    cat = _norm_cat(it)
    if cat in ("footwear", "shoes") or _RE_SHOES.search(txt):
        return "shoes"
    if _is_vest(it):
        return "mid_layer"
    if cat in ("bottom", "bottoms") or _is_pants(it) or _is_skirt(it) or _RE_SHORTS.search(txt):
        return "bottom"
    if _is_jacket_or_blazer(it):
        return "outerwear"
    if cat in ("outerwear", "outer_layer", "outer_layer_/_shell"):
        return "mid_layer" if _is_vest(it) else "outerwear"
    if cat == "mid_layer":
        return "mid_layer"
    if cat in ("top", "tops", "base_layer") or _RE_SHIRT_TOP.search(txt) or _is_sweat_top(it):
        return "top"
    return cat or "other"


def _extract_color(it: dict[str, Any]) -> str:
    candidates: list[str] = []
    raw_color = it.get("color")
    if isinstance(raw_color, str) and raw_color.strip():
        candidates.append(raw_color.strip())
    raw_colors = it.get("colors")
    if isinstance(raw_colors, list) and raw_colors:
        first = raw_colors[0]
        if isinstance(first, str) and first.strip():
            candidates.append(first.strip())
        elif isinstance(first, dict) and isinstance(first.get("name"), str) and first["name"].strip():
            candidates.append(first["name"].strip())
    for raw in candidates:
        mapped = _COLOR_MAP.get(raw.lower().strip())
        if mapped:
            return mapped
        if re.match(r"^[a-z][a-z\s-]{1,22}$", raw, re.I):
            return " ".join(w.capitalize() for w in raw.split())
    title = str(it.get("title") or it.get("name") or "")
    m = _RE_TITLE_COLOR.search(title)
    if m:
        k = m.group(1).lower()
        return _COLOR_MAP.get(k, k.capitalize())
    return ""


def _pick_dominant_color(items: list[dict[str, Any]]) -> str:
    ranked = sorted(
        items,
        key=lambda x: (
            (4 if _is_jacket_or_blazer(x) else 0)
            + (2 if x.get("group_role") == "host" else 0)
            + (1 if (_is_vest(x) or _is_sweat_top(x)) else 0)
        ),
        reverse=True,
    )
    for it in ranked:
        c = _extract_color(it)
        if c:
            return c
    return ""


def _pick_style(items: list[dict[str, Any]]) -> str:
    counts: dict[str, int] = {}
    for it in items:
        hay = f"{it.get('dress_code') or ''} {_item_text(it)}".lower()
        for label, pat in _RE_STYLE_RULES:
            if pat.search(hay):
                counts[label] = counts.get(label, 0) + 1
    if counts.get("business"):
        return "Business"
    if counts.get("formal"):
        return "Formal"
    if counts.get("sport"):
        return "Sport"
    return ""


def is_multi_piece_group(items: list[dict[str, Any]]) -> bool:
    """True when group items represent distinct garments rather than POV angles."""
    valid = [it for it in items if isinstance(it, dict)]
    if len(valid) <= 1:
        return False
    cats = {_norm_cat(it) for it in valid if _norm_cat(it)}
    if len(cats) > 1:
        return True
    roles = {_piece_role(it) for it in valid if _piece_role(it)}
    return len(roles) > 1


def derive_group_set_name(items: list[dict[str, Any]]) -> str | None:
    """Return a meaningful set name for a multi-piece group, or None for single-garment POV groups."""
    valid = [it for it in items if isinstance(it, dict)]
    if not is_multi_piece_group(valid):
        return None

    has_jacket = any(_is_jacket_or_blazer(it) for it in valid)
    has_vest = any(_is_vest(it) for it in valid)
    has_pants = any(_is_pants(it) for it in valid)
    has_skirt = any(_is_skirt(it) for it in valid)
    has_sweat_top = any(_is_sweat_top(it) for it in valid)
    has_sweat_bottom = any(_is_sweat_bottom(it) for it in valid)
    has_track_word = any(bool(_RE_TRACK_WORD.search(_item_text(it))) for it in valid)
    color = _pick_dominant_color(valid)
    style = _pick_style(valid)

    if (has_sweat_top and has_sweat_bottom) or (has_track_word and has_pants):
        return " ".join(p for p in (color, "Tracksuit") if p)

    suit_style = "" if style == "Sport" else style
    if has_jacket and has_vest and has_pants:
        return " ".join(p for p in (color, suit_style, "Three-Piece Suit") if p)

    if has_jacket and has_pants:
        return " ".join(p for p in (color, suit_style, "Two-Piece Suit") if p)

    if has_jacket and has_skirt:
        return " ".join(p for p in (color, suit_style, "Skirt Suit") if p)

    if has_jacket and has_vest:
        return " ".join(p for p in (color, style, "Jacket & Vest Set") if p)

    return " ".join(p for p in (color, style, f"{len(valid)}-Piece Set") if p)
