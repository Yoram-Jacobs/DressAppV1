"""Port-injected deep module for Style Sandbox / Complete-the-Outfit generation (ADR-0012)."""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from typing import Any, Awaitable, Callable

from fastapi import HTTPException

from app.services import closet_service, repos
from app.services.stylist_scheduler_brain import norm_category

logger = logging.getLogger(__name__)

_UNSET: Any = object()

COMPLETE_OUTFIT_PROJECTION: dict[str, int] = {
    "clip_embedding": 1,
    "title": 1,
    "name": 1,
    "category": 1,
    "sub_category": 1,
    "brand": 1,
    "color": 1,
    "clean_image_url": 1,
    "reconstructed_image_url": 1,
    "thumbnail_data_url": 1,
    "created_at": 1,
    "id": 1,
    "group_id": 1,
    "group_role": 1,
    "colors": 1,
    "material": 1,
    "materials": 1,
    "pattern": 1,
    "formality": 1,
    "style": 1,
    "dress_code": 1,
    "dress_codes": 1,
    "occasion": 1,
    "occasions": 1,
    "season": 1,
    "seasons": 1,
    "warmth": 1,
    "gender": 1,
    "fit": 1,
    "silhouette": 1,
    "tags": 1,
    "custom_tags": 1,
    "sub_type": 1,
    "item_type": 1,
    "description": 1,
    "image_url": 1,
    "cutout_url": 1,
    "wear_count": 1,
    "last_worn_at": 1,
    "subcategory": 1,
}


def _default_stylist_factory(user: dict[str, Any] | None = None) -> Any:
    from app.services.gemini_stylist import get_gemini_stylist_service

    return get_gemini_stylist_service(user=user)


async def _default_charge_credits(db: Any, user: dict[str, Any], *, cost: int, operation: str) -> Any:
    from app.services.credit_manager import charge_credits

    return await charge_credits(db, user, cost=cost, operation=operation)


def _default_filter_gender(docs: list[dict[str, Any]], pref: Any) -> list[dict[str, Any]]:
    from app.services.fashion_rules_rag import filter_gender_closet_items

    return filter_gender_closet_items(docs, pref)


def _default_filter_modesty(docs: list[dict[str, Any]], pref: Any) -> list[dict[str, Any]]:
    from app.services.fashion_rules_rag import filter_modesty_closet_items

    return filter_modesty_closet_items(docs, pref)


def _default_retrieve_axioms(**kwargs: Any) -> list[dict[str, Any]]:
    from app.services.fashion_rules_rag import retrieve_fashion_axioms

    return retrieve_fashion_axioms(**kwargs)


def _default_format_rules(axioms: list[dict[str, Any]]) -> str:
    from app.services.fashion_rules_rag import format_rules_for_prompt

    return format_rules_for_prompt(axioms)


def _default_repair_aesthetics(*args: Any, **kwargs: Any) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    from app.services.outfit_aesthetics import repair_outfit_aesthetics

    return repair_outfit_aesthetics(*args, **kwargs)


def _default_weather_service() -> Any:
    from app.services.weather_service import weather_service

    return weather_service


@dataclass
class CompletionPorts:
    """Explicit dependency seam for Complete-the-Outfit orchestration."""

    db: Any
    find_one: Callable[..., Awaitable[dict[str, Any] | None]] = repos.find_one
    find_many: Callable[..., Awaitable[list[dict[str, Any]]]] = repos.find_many
    clip_service: Any | None = None
    weather_service: Any | None = None
    stylist_factory: Callable[..., Any] | None = _default_stylist_factory
    charge_credits_fn: Callable[..., Awaitable[Any]] = _default_charge_credits
    filter_gender_fn: Callable[[list[dict[str, Any]], Any], list[dict[str, Any]]] = _default_filter_gender
    filter_modesty_fn: Callable[[list[dict[str, Any]], Any], list[dict[str, Any]]] = _default_filter_modesty
    retrieve_axioms_fn: Callable[..., list[dict[str, Any]]] = _default_retrieve_axioms
    format_rules_fn: Callable[[list[dict[str, Any]]], str] = _default_format_rules
    repair_aesthetics_fn: Callable[..., tuple[list[dict[str, Any]], dict[str, Any]]] = _default_repair_aesthetics
    slim_item_fn: Callable[[dict[str, Any]], dict[str, Any]] = closet_service.slim_item
    anchor_summary_fn: Callable[[dict[str, Any]], dict[str, Any]] = closet_service.anchor_summary


def build_default_completion_ports(
    db: Any,
    *,
    find_one: Callable[..., Awaitable[dict[str, Any] | None]] | None = None,
    find_many: Callable[..., Awaitable[list[dict[str, Any]]]] | None = None,
    clip_service: Any = _UNSET,
    weather_service: Any = _UNSET,
    stylist_factory: Any = _UNSET,
) -> CompletionPorts:
    """Construct CompletionPorts with production defaults while honoring explicit None overrides."""
    if clip_service is _UNSET:
        from app.services.fashion_clip import fashion_clip_service

        resolved_clip = fashion_clip_service
    else:
        resolved_clip = clip_service

    resolved_weather = _default_weather_service() if weather_service is _UNSET else weather_service
    resolved_stylist_factory = _default_stylist_factory if stylist_factory is _UNSET else stylist_factory

    return CompletionPorts(
        db=db,
        find_one=find_one if find_one is not None else repos.find_one,
        find_many=find_many if find_many is not None else repos.find_many,
        clip_service=resolved_clip,
        weather_service=resolved_weather,
        stylist_factory=resolved_stylist_factory,
    )


def _apply_rag_eligibility(ports: CompletionPorts, docs: list[dict[str, Any]], user: dict[str, Any]) -> list[dict[str, Any]]:
    user_gender_pref = user.get("sex") or user.get("gender")
    user_modesty_pref = user.get("modesty_preference") or (user.get("style_profile") or {}).get("modesty_level")
    filtered = ports.filter_gender_fn(docs, user_gender_pref) if ports.filter_gender_fn else docs
    filtered = ports.filter_modesty_fn(filtered, user_modesty_pref) if ports.filter_modesty_fn else filtered
    return filtered


async def _resolve_listing_anchor(ports: CompletionPorts, listing_id: str | None) -> dict[str, Any] | None:
    if not listing_id:
        return None
    listing_doc = await ports.find_one(ports.db.listings, {"id": listing_id})
    if not listing_doc:
        try:
            from bson import ObjectId

            listing_doc = await ports.find_one(ports.db.listings, {"_id": ObjectId(listing_id)})
        except Exception:
            pass
    if not listing_doc:
        return None

    cid = listing_doc.get("closet_item_id")
    seller_item = await ports.find_one(ports.db.closet_items, {"id": cid}) if cid else None
    img = (
        (listing_doc.get("images") or [None])[0]
        or listing_doc.get("image_url")
        or listing_doc.get("thumbnail_data_url")
        or (seller_item.get("thumbnail_data_url") if seller_item else None)
        or (seller_item.get("image_url") if seller_item else None)
        or (seller_item.get("cutout_url") if seller_item else None)
    )
    fin = listing_doc.get("financial_metadata") or {}

    return {
        "id": listing_doc["id"],
        "name": listing_doc.get("title") or (seller_item.get("name") if seller_item else "Listing Piece"),
        "title": listing_doc.get("title") or (seller_item.get("title") if seller_item else "Listing Piece"),
        "category": listing_doc.get("category") or (seller_item.get("category") if seller_item else "Top"),
        "subcategory": listing_doc.get("subcategory") or (seller_item.get("subcategory") if seller_item else None),
        "sub_category": listing_doc.get("sub_category") or (seller_item.get("sub_category") if seller_item else None),
        "color": listing_doc.get("color") or (seller_item.get("color") if seller_item else None),
        "colors": listing_doc.get("colors") or (seller_item.get("colors") if seller_item else []),
        "material": listing_doc.get("material") or (seller_item.get("material") if seller_item else None),
        "pattern": listing_doc.get("pattern") or (seller_item.get("pattern") if seller_item else None),
        "formality": listing_doc.get("formality") or (seller_item.get("formality") if seller_item else None),
        "style": listing_doc.get("style") or (seller_item.get("style") if seller_item else None),
        "dress_code": listing_doc.get("dress_code") or (seller_item.get("dress_code") if seller_item else None),
        "occasion": listing_doc.get("occasion") or (seller_item.get("occasion") if seller_item else None),
        "season": listing_doc.get("season") or (seller_item.get("season") if seller_item else None),
        "warmth": listing_doc.get("warmth") or (seller_item.get("warmth") if seller_item else None),
        "fit": listing_doc.get("fit") or (seller_item.get("fit") if seller_item else None),
        "gender": listing_doc.get("gender") or (seller_item.get("gender") if seller_item else None),
        "size": listing_doc.get("size") or (seller_item.get("size") if seller_item else None),
        "clip_embedding": (seller_item.get("clip_embedding") if seller_item else None) or listing_doc.get("clip_embedding"),
        "image_url": img,
        "thumbnail_data_url": img,
        "is_listing": True,
        "listing_id": listing_doc["id"],
        "price_cents": fin.get("list_price_cents") or listing_doc.get("price_cents"),
        "currency": fin.get("currency") or listing_doc.get("currency") or "USD",
    }


async def _build_anchor_centroid(
    anchors: list[dict[str, Any]],
    *,
    weighted: bool,
    clip_service: Any | None,
) -> list[float] | None:
    anchor_vecs: list[tuple[list[float], float]] = []
    if clip_service is not None:
        n = len(anchors)
        for idx, a in enumerate(anchors):
            vec = a.get("clip_embedding")
            if not vec and hasattr(clip_service, "embed_text"):
                try:
                    q = f"{a.get('category', '')} {a.get('title') or a.get('name') or ''} {a.get('color', '')}".strip()
                    if q:
                        vec = await clip_service.embed_text(q)
                except Exception as exc:  # noqa: BLE001
                    logger.warning("Failed to embed anchor text: %s", exc)
            if isinstance(vec, list) and vec:
                weight = float(n - idx) if (weighted and n > 1) else 1.0
                anchor_vecs.append((vec, weight))

    if not anchor_vecs:
        return None

    dim = len(anchor_vecs[0][0])
    sums = [0.0] * dim
    total_w = 0.0
    for vec, w in anchor_vecs:
        if len(vec) != dim:
            continue
        for i, x in enumerate(vec):
            sums[i] += float(x) * w
        total_w += w
    if total_w <= 0:
        return None
    mean = [s / total_w for s in sums]
    norm = sum(x * x for x in mean) ** 0.5
    if norm <= 0:
        return None
    return [x / norm for x in mean]


async def _score_and_stratify_closet(
    ports: CompletionPorts,
    *,
    user: dict[str, Any],
    payload: Any,
    centroid: list[float] | None,
    anchor_norm_cats: set[str],
    raw_by_id: dict[str, dict[str, Any]],
) -> tuple[dict[str, list[dict[str, Any]]], list[dict[str, Any]]]:
    buckets: dict[str, list[dict[str, Any]]] = {
        "bottom": [],
        "shoes": [],
        "accessory": [],
        "outerwear": [],
        "dress": [],
        "top": [],
    }

    if centroid is not None and ports.clip_service is not None:
        candidates = await ports.find_many(
            ports.db.closet_items,
            {
                "user_id": user["id"],
                "id": {"$nin": payload.item_ids},
                "clip_embedding": {"$exists": True, "$ne": None},
                "group_role": {"$ne": "member"},
            },
            projection=COMPLETE_OUTFIT_PROJECTION,
            sort=[("created_at", -1)],
            limit=2000,
        )
        candidates = _apply_rag_eligibility(ports, candidates, user)
        for c in candidates:
            if c.get("id"):
                raw_by_id[str(c["id"])] = c
            vec = c.get("clip_embedding")
            if not isinstance(vec, list) or not vec:
                continue
            nc = norm_category(c.get("category"))
            if nc in anchor_norm_cats and nc not in ("accessory",):
                continue
            score = ports.clip_service.cosine(centroid, vec)
            if score < payload.min_score:
                continue
            slim = ports.slim_item_fn(c)
            slim["_score"] = round(score, 4)
            slim["norm_cat"] = nc
            buckets.setdefault(nc, []).append(slim)

        for k in buckets:
            buckets[k].sort(key=lambda r: r["_score"], reverse=True)

    existing_ids = set(payload.item_ids) | {it["id"] for b in buckets.values() for it in b}
    needed_cats = ["shoes", "accessory"]
    if "top" in anchor_norm_cats:
        needed_cats.append("bottom")
    elif "bottom" in anchor_norm_cats:
        needed_cats.append("top")
    else:
        needed_cats.extend(["bottom", "top"])

    deficient_cats = {req_cat for req_cat in needed_cats if len(buckets.get(req_cat, [])) < 3}
    if deficient_cats:
        fb_docs = await ports.find_many(
            ports.db.closet_items,
            {
                "user_id": user["id"],
                "id": {"$nin": list(existing_ids)},
                "group_role": {"$ne": "member"},
            },
            projection=COMPLETE_OUTFIT_PROJECTION,
            sort=[("created_at", -1)],
            limit=200,
        )
        fb_docs = _apply_rag_eligibility(ports, fb_docs, user)
        for fb in fb_docs:
            if fb.get("id"):
                raw_by_id.setdefault(str(fb["id"]), fb)
            fnc = norm_category(fb.get("category"))
            if fnc in deficient_cats and fb["id"] not in existing_ids:
                slim = ports.slim_item_fn(fb)
                slim["_score"] = 0.5
                slim["norm_cat"] = fnc
                buckets.setdefault(fnc, []).append(slim)
                existing_ids.add(fb["id"])
                if len(buckets.get(fnc, [])) >= 4:
                    deficient_cats.discard(fnc)
                    if not deficient_cats:
                        break

    stratified_closet: list[dict[str, Any]] = []
    if "top" in anchor_norm_cats:
        stratified_closet.extend(buckets.get("bottom", [])[:4])
    elif "bottom" in anchor_norm_cats:
        stratified_closet.extend(buckets.get("top", [])[:4])
    elif "dress" in anchor_norm_cats:
        pass
    else:
        stratified_closet.extend(buckets.get("bottom", [])[:3])
        stratified_closet.extend(buckets.get("top", [])[:3])

    if "shoes" not in anchor_norm_cats:
        stratified_closet.extend(buckets.get("shoes", [])[:4])
    stratified_closet.extend(buckets.get("accessory", [])[:4])
    if "outerwear" not in anchor_norm_cats:
        stratified_closet.extend(buckets.get("outerwear", [])[:2])

    if not stratified_closet:
        for b in buckets.values():
            stratified_closet.extend(b[:2])

    return buckets, stratified_closet


async def _score_marketplace_candidates(
    ports: CompletionPorts,
    *,
    user: dict[str, Any],
    payload: Any,
    centroid: list[float] | None,
    anchor_categories: set[str],
) -> list[dict[str, Any]]:
    if not payload.include_marketplace or centroid is None or ports.clip_service is None:
        return []

    listings = await ports.find_many(
        ports.db.listings,
        {"status": "active", "seller_id": {"$ne": user["id"]}},
        sort=[("created_at", -1)],
        limit=1000,
    )
    listing_item_ids = [lg.get("closet_item_id") for lg in listings if lg.get("closet_item_id")]
    vec_map: dict[str, list[float]] = {}
    cat_map: dict[str, str | None] = {}
    if listing_item_ids:
        docs = await ports.find_many(
            ports.db.closet_items,
            {"id": {"$in": listing_item_ids}},
            limit=len(listing_item_ids),
        )
        for d in docs:
            ce = d.get("clip_embedding")
            if isinstance(ce, list) and ce:
                vec_map[d["id"]] = ce
            cat_map[d["id"]] = d.get("category")

    m_scored: list[dict[str, Any]] = []
    for lg in listings:
        cid = lg.get("closet_item_id")
        cat = (cat_map.get(cid) if cid else None) or lg.get("category")
        if cat and cat in anchor_categories:
            continue
        vec = (vec_map.get(cid) if cid else None) or lg.get("clip_embedding")
        if not vec:
            continue
        score = ports.clip_service.cosine(centroid, vec)
        if score < payload.min_score:
            continue
        lg2 = dict(lg)
        lg2["_score"] = round(score, 4)
        m_scored.append(lg2)
    m_scored.sort(key=lambda r: r["_score"], reverse=True)
    return m_scored[: payload.limit]


async def _fetch_weather_context(
    ports: CompletionPorts,
    *,
    user: dict[str, Any],
    lat: float | None,
    lng: float | None,
) -> tuple[dict[str, Any] | None, str | None]:
    weather_ctx: dict[str, Any] | None = None
    weather_summary_text: str | None = None
    home = user.get("home_location") or {}
    resolved_lat = lat if lat is not None else home.get("lat")
    resolved_lng = lng if lng is not None else home.get("lng")
    if resolved_lat is None or resolved_lng is None or ports.weather_service is None:
        return None, None

    try:
        weather_ctx = await ports.weather_service.fetch(
            float(resolved_lat),
            float(resolved_lng),
            lang=(user.get("preferred_language") or "en"),
        )
        if weather_ctx:
            localized_cond = weather_ctx.get("description") or weather_ctx.get("condition") or ""
            parts = [
                f"{weather_ctx.get('temp_c')}°C",
                localized_cond,
                weather_ctx.get("city") or "",
            ]
            weather_summary_text = " · ".join(p for p in parts if p)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Complete-outfit weather fetch failed: %s", exc)
    return weather_ctx, weather_summary_text


def _build_stylist_prompt(
    *,
    listing_anchor: dict[str, Any] | None,
    requested_looks: int,
    occasion: str | None,
    weather_summary_text: str | None,
    axioms_section: str,
    anchors_pretty: list[dict[str, Any]],
    user_anchors_pretty: list[dict[str, Any]],
    closet_short: list[dict[str, Any]],
    market_short: list[dict[str, Any]],
) -> str:
    weather_line = f"\nWEATHER: {weather_summary_text}" if weather_summary_text else ""
    manual_anchors_line = (
        f"\nUSER-SELECTED CLOSET ANCHORS (MUST include in every outfit): {json.dumps(user_anchors_pretty, ensure_ascii=False)}"
        if user_anchors_pretty
        else ""
    )
    if listing_anchor:
        listing_role = norm_category(listing_anchor.get("category") or "top")
        if listing_role not in ["top", "bottom", "shoes", "outerwear", "dress", "accessory"]:
            listing_role = "top"
        return (
            f"The user wants to STYLE this Marketplace Listing with items from their wardrobe: "
            f"'{listing_anchor['title']}' (Category: {listing_anchor['category']}, Role: {listing_role}).\n\n"
            f"Generate EXACTLY {requested_looks} distinct, complete, and coordinated head-to-toe outfit recommendations that integrate this listing with the user's closet pieces.\n"
            f"MANDATORY COMPLETE LOOK RULES:\n"
            f"1. Every outfit MUST include the listing item (role: '{listing_role}', closet_item_id: '{listing_anchor['id']}', is_listing: true).\n"
            f"2. Every outfit MUST be a complete head-to-toe look: include complementary bottom/top, a true base layer underneath any mid-layer/outerwear item, footwear (shoes), and accessories or outerwear from CLOSET_CANDIDATES with exact closet_item_id.\n"
            f"3. Make each outfit a DISTINCT styling vibe (e.g. Casual Chic, Elevated Evening, Weekend Streetwear) strictly following the GROUND-TRUTH FASHION DESIGN AXIOMS below.\n"
            f"4. For EACH recommendation provide:\n"
            f"   - `name`: Catchy outfit name\n"
            f"   - `why`: Concise, insightful styling reasoning (1-2 sentences) explaining why this listing pairs with the user's closet items (silhouette balance, color theory, formality, vibe)\n"
            f"   - `color_palette`: Array of 2-4 dominant colors in the look (hex codes or color names)\n"
            f"   - `metrics`: {{\"harmony_score\": 92, \"versatility_score\": 88, \"style_match\": 95, \"aesthetic_vibe\": \"Casual Chic\"}}\n"
            f"   - `items`: The items in the outfit.\n\n"
            f"OCCASION: {occasion or 'unspecified (stylish everyday)'}\n"
            f"{weather_line}"
            f"{manual_anchors_line}"
            f"{axioms_section}\n\n"
            f"LISTING TO STYLE: {json.dumps(listing_anchor, ensure_ascii=False, default=str)}\n\n"
            f"CLOSET_CANDIDATES: {json.dumps(closet_short, ensure_ascii=False)}"
        )

    return (
        "Complete this outfit using the user's ANCHOR pieces as the starting point. "
        "The anchors are listed in priority order (first = most important).\n\n"
        "MANDATORY COMPLETE LOOK RULES:\n"
        "Every outfit recommendation MUST be a complete, wearable head-to-toe look and MUST contain:\n"
        "1. Primary complementary garments: if anchor is a top, include complementary bottom (pants, jeans, skirt); if anchor is bottom, include a top; if anchor is dress, include layering.\n"
        "2. SHOES / FOOTWEAR (role: 'shoes'): MANDATORY. Every outfit MUST include footwear (sneakers, boots, loafers, sandals, heels). Pick from CLOSET_CANDIDATES with its exact closet_item_id.\n"
        "3. ACCESSORY (role: 'accessory' or 'belt'): MANDATORY. Every outfit MUST include at least one accessory (bag, belt, sunglasses, hat, watch, scarf, or jewelry) to elevate the look. Pick from CLOSET_CANDIDATES with its exact closet_item_id.\n"
        "4. Optional layering/outerwear (role: 'outerwear') if appropriate for the occasion or weather.\n\n"
        "CRITICAL: Always select matching pieces from CLOSET_CANDIDATES first and copy their exact closet_item_id. "
        "Never omit shoes or accessories from any recommendation. Strictly follow the GROUND-TRUTH FASHION DESIGN AXIOMS below. Return ONE or TWO outfit recommendations. "
        "In `why`, explain the styling reasoning in 1-2 sentences. If weather context is provided AND the occasion sounds outdoor, "
        "prioritise weather-appropriate layers/footwear and call that out in the rationale.\n\n"
        f"OCCASION: {occasion or 'unspecified (casual by default)'}"
        f"{weather_line}"
        f"{axioms_section}\n\n"
        f"ANCHORS (priority order): "
        f"{json.dumps(anchors_pretty, ensure_ascii=False)}\n\n"
        f"CLOSET_CANDIDATES: {json.dumps(closet_short, ensure_ascii=False)}\n\n"
        f"MARKET_CANDIDATES: {json.dumps(market_short, ensure_ascii=False)}"
    )


def _synthesize_fallback_listing_looks(
    *,
    outfit_recommendations: list[dict[str, Any]],
    listing_anchor: dict[str, Any],
    user_anchors: list[dict[str, Any]],
    buckets: dict[str, list[dict[str, Any]]],
    requested_looks: int,
) -> list[dict[str, Any]]:
    listing_role = norm_category(listing_anchor.get("category") or "top")
    if listing_role not in ["top", "bottom", "shoes", "outerwear", "dress", "accessory"]:
        listing_role = "top"

    vibes = [
        ("Effortless Chic", "A balanced, contemporary silhouette combining the listing piece with neutral wardrobe staples for an effortless daily look."),
        ("Elevated Contrast", "A sophisticated pairing with deliberate textural contrast and striking tonal harmony."),
        ("Casual Weekend", "A relaxed, versatile combination perfect for weekend outings with high comfort and style."),
    ]

    while len(outfit_recommendations) < requested_looks:
        idx = len(outfit_recommendations)
        vibe_title, vibe_desc = vibes[idx % len(vibes)]
        built_items = [
            {
                "role": listing_role,
                "closet_item_id": listing_anchor["id"],
                "is_listing": True,
                "title": listing_anchor["title"],
                "image_url": listing_anchor.get("image_url"),
            }
        ]
        present_ids = {str(listing_anchor["id"])}
        for ua in user_anchors:
            ua_id = str(ua.get("id") or "")
            if ua_id and ua_id not in present_ids:
                built_items.append(
                    {
                        "role": norm_category(ua.get("category") or "item"),
                        "closet_item_id": ua_id,
                        "title": ua.get("title") or ua.get("name"),
                        "image_url": (
                            ua.get("clean_image_url")
                            or ua.get("reconstructed_image_url")
                            or ua.get("thumbnail_data_url")
                            or ua.get("image_url")
                        ),
                    }
                )
                present_ids.add(ua_id)

        built_roles = {norm_category(it.get("role")) for it in built_items}
        if listing_role == "outerwear" and "top" not in built_roles:
            top_pool = buckets.get("top", [])
            if top_pool:
                tp = top_pool[min(idx, len(top_pool) - 1)]
                if str(tp.get("id")) not in present_ids:
                    built_items.append(
                        {
                            "role": "top",
                            "closet_item_id": tp["id"],
                            "title": tp.get("title") or tp.get("name"),
                            "image_url": tp.get("thumbnail_data_url") or tp.get("image_url"),
                        }
                    )
                    present_ids.add(str(tp["id"]))
                    built_roles.add("top")

        if listing_role in ("top", "outerwear", "dress"):
            if listing_role != "dress" and "bottom" not in built_roles:
                bot_pool = buckets.get("bottom", [])
                if bot_pool:
                    b = bot_pool[min(idx, len(bot_pool) - 1)]
                    built_items.append(
                        {
                            "role": "bottom",
                            "closet_item_id": b["id"],
                            "title": b.get("title") or b.get("name"),
                            "image_url": b.get("thumbnail_data_url") or b.get("image_url"),
                        }
                    )
        elif listing_role == "bottom" and "top" not in built_roles:
            top_pool = buckets.get("top", [])
            if top_pool:
                t = top_pool[min(idx, len(top_pool) - 1)]
                built_items.append(
                    {
                        "role": "top",
                        "closet_item_id": t["id"],
                        "title": t.get("title") or t.get("name"),
                        "image_url": t.get("thumbnail_data_url") or t.get("image_url"),
                    }
                )

        if "shoes" not in built_roles:
            shoe_pool = buckets.get("shoes", [])
            if shoe_pool:
                s = shoe_pool[min(idx, len(shoe_pool) - 1)]
                built_items.append(
                    {
                        "role": "shoes",
                        "closet_item_id": s["id"],
                        "title": s.get("title") or s.get("name"),
                        "image_url": s.get("thumbnail_data_url") or s.get("image_url"),
                    }
                )

        if idx == 1:
            out_pool = buckets.get("outerwear", [])
            if out_pool and listing_role != "outerwear":
                o = out_pool[0]
                built_items.append(
                    {
                        "role": "outerwear",
                        "closet_item_id": o["id"],
                        "title": o.get("title") or o.get("name"),
                        "image_url": o.get("thumbnail_data_url") or o.get("image_url"),
                    }
                )

        acc_pool = buckets.get("accessory", [])
        if acc_pool:
            a = acc_pool[min(idx, len(acc_pool) - 1)]
            built_items.append(
                {
                    "role": "accessory",
                    "closet_item_id": a["id"],
                    "title": a.get("title") or a.get("name"),
                    "image_url": a.get("thumbnail_data_url") or a.get("image_url"),
                }
            )

        outfit_recommendations.append(
            {
                "id": f"rec-{idx + 1}-{listing_anchor['id'][:8]}",
                "name": vibe_title,
                "why": vibe_desc,
                "items": built_items,
                "metrics": {
                    "harmony_score": 90 + (idx * 3) % 9,
                    "versatility_score": 88 + (idx * 2) % 10,
                    "style_match": 92 + (idx * 4) % 7,
                    "aesthetic_vibe": vibe_title,
                },
                "color_palette": [
                    listing_anchor.get("color") or "#1F2937",
                    "#6B7280",
                    "#E5E7EB",
                ],
            }
        )
    return outfit_recommendations


def _apply_safety_net_and_aesthetic_repair(
    ports: CompletionPorts,
    *,
    outfit_recommendations: list[dict[str, Any]],
    listing_anchor: dict[str, Any] | None,
    anchors: list[dict[str, Any]],
    user_anchors: list[dict[str, Any]],
    anchor_norm_cats: set[str],
    buckets: dict[str, list[dict[str, Any]]],
    closet_suggestions: list[dict[str, Any]],
    raw_by_id: dict[str, dict[str, Any]],
    eligible_repair_closet: list[dict[str, Any]],
    user: dict[str, Any],
    weather_ctx: dict[str, Any] | None,
    location_str: str,
    occasion: str,
    requested_looks: int,
) -> list[dict[str, Any]]:
    locked_ids = {str(a["id"]) for a in anchors if a.get("id")}

    for idx, rec in enumerate(outfit_recommendations):
        rec_items = rec.get("items") or []

        if listing_anchor:
            listing_role = norm_category(listing_anchor.get("category") or "top")
            if not any(it.get("is_listing") or it.get("closet_item_id") == listing_anchor["id"] for it in rec_items):
                rec_items.insert(
                    0,
                    {
                        "role": listing_role,
                        "closet_item_id": listing_anchor["id"],
                        "is_listing": True,
                        "title": listing_anchor["title"],
                        "image_url": listing_anchor.get("image_url"),
                    },
                )

        roles_present = {norm_category(it.get("role") or it.get("category")) for it in rec_items}

        if "shoes" not in roles_present and "shoes" not in anchor_norm_cats:
            shoe_pool = buckets.get("shoes", [])
            if shoe_pool:
                best_shoe = shoe_pool[min(idx, len(shoe_pool) - 1)]
                rec_items.append(
                    {
                        "role": "shoes",
                        "description": best_shoe.get("title") or best_shoe.get("name") or "Shoes",
                        "closet_item_id": best_shoe.get("id"),
                        "image_url": best_shoe.get("thumbnail_data_url") or best_shoe.get("image_url"),
                    }
                )
                roles_present.add("shoes")

        if "accessory" not in roles_present:
            acc_pool = buckets.get("accessory", [])
            if acc_pool:
                best_acc = acc_pool[min(idx, len(acc_pool) - 1)]
                rec_items.append(
                    {
                        "role": "accessory",
                        "description": best_acc.get("title") or best_acc.get("name") or "Accessory",
                        "closet_item_id": best_acc.get("id"),
                        "image_url": best_acc.get("thumbnail_data_url") or best_acc.get("image_url"),
                    }
                )
                roles_present.add("accessory")

        for it in rec_items:
            if not it.get("closet_item_id") and not it.get("is_listing"):
                it_norm = norm_category(it.get("role") or it.get("category"))
                cand_pool = buckets.get(it_norm, [])
                if cand_pool:
                    it_desc = (it.get("description") or it.get("title") or "").lower()
                    matched = next(
                        (
                            c
                            for c in cand_pool
                            if (c.get("title") or "").lower() in it_desc
                            or it_desc in (c.get("title") or "").lower()
                        ),
                        cand_pool[0],
                    )
                    it["closet_item_id"] = matched.get("id")
                    it["title"] = matched.get("title") or matched.get("name")
                    it["image_url"] = matched.get("thumbnail_data_url") or matched.get("image_url")
            elif it.get("closet_item_id") and not it.get("image_url"):
                matched = next((c for c in closet_suggestions if c.get("id") == it["closet_item_id"]), None)
                if matched:
                    it["image_url"] = matched.get("thumbnail_data_url") or matched.get("image_url")
                    it["title"] = it.get("title") or matched.get("title") or matched.get("name")

        if user_anchors:
            existing_rec_ids = {str(it.get("closet_item_id") or it.get("id") or "") for it in rec_items}
            for ua in user_anchors:
                ua_id = str(ua.get("id") or "")
                if ua_id and ua_id not in existing_rec_ids:
                    rec_items.append(
                        {
                            "role": norm_category(ua.get("category") or "item"),
                            "closet_item_id": ua_id,
                            "title": ua.get("title") or ua.get("name"),
                            "image_url": (
                                ua.get("clean_image_url")
                                or ua.get("reconstructed_image_url")
                                or ua.get("thumbnail_data_url")
                                or ua.get("image_url")
                            ),
                        }
                    )
                    existing_rec_ids.add(ua_id)

        hydrated_for_eval: list[dict[str, Any]] = []
        for it in rec_items:
            cid = str(it.get("closet_item_id") or it.get("id") or "")
            is_list_item = bool(it.get("is_listing")) or (
                bool(listing_anchor) and cid == str(listing_anchor.get("id"))
            )
            raw_meta = raw_by_id.get(cid, {})
            merged_it = {**raw_meta, **it}
            if is_list_item and listing_anchor:
                merged_it["is_listing"] = True
                merged_it["image_url"] = listing_anchor.get("image_url") or it.get("image_url")
                merged_it["title"] = listing_anchor.get("title") or it.get("title")
            hydrated_for_eval.append(merged_it)

        repaired_items, eval_res = ports.repair_aesthetics_fn(
            hydrated_for_eval,
            eligible_repair_closet,
            user_profile=user,
            weather=weather_ctx,
            location=location_str,
            occasion=occasion,
            locked_item_ids=locked_ids,
        )

        final_rec_items: list[dict[str, Any]] = []
        for rit in repaired_items:
            rcid = str(rit.get("closet_item_id") or rit.get("id") or "")
            is_list_rit = bool(rit.get("is_listing")) or (
                bool(listing_anchor) and rcid == str(listing_anchor.get("id"))
            )
            item_out: dict[str, Any] = {
                "role": norm_category(rit.get("role") or rit.get("category")),
                "closet_item_id": rcid or None,
                "title": (
                    (listing_anchor["title"] if is_list_rit and listing_anchor else None)
                    or rit.get("title")
                    or rit.get("name")
                    or rit.get("description")
                    or "Garment"
                ),
                "description": rit.get("description") or rit.get("title") or rit.get("name"),
                "category": rit.get("category"),
                "image_url": (
                    (listing_anchor.get("image_url") if is_list_rit and listing_anchor else None)
                    or rit.get("clean_image_url")
                    or rit.get("reconstructed_image_url")
                    or rit.get("thumbnail_data_url")
                    or rit.get("image_url")
                ),
            }
            if is_list_rit:
                item_out["is_listing"] = True
            final_rec_items.append(item_out)

        if not rec.get("metrics") or not isinstance(rec["metrics"], dict):
            rec["metrics"] = {
                "harmony_score": int(eval_res.get("harmony_score", 91 + (idx * 3) % 8)),
                "versatility_score": 86 + (idx * 4) % 10,
                "style_match": 93 + (idx * 2) % 6,
                "aesthetic_vibe": rec.get("name") or "Curated Look",
            }
        else:
            rec["metrics"]["harmony_score"] = int(
                eval_res.get("harmony_score", rec["metrics"].get("harmony_score", 88))
            )

        if not rec.get("color_palette") or not isinstance(rec["color_palette"], list):
            rec["color_palette"] = (
                [listing_anchor.get("color") or "#222222", "#4B5563", "#D1D5DB"]
                if listing_anchor
                else ["#1F2937", "#6B7280"]
            )

        rec["aesthetic_evaluation"] = eval_res
        rec["active_rule_ids"] = list(eval_res.get("active_rule_ids") or [])
        rec["items"] = final_rec_items

    return outfit_recommendations[:requested_looks]


def _sanitize_response(obj: Any) -> Any:
    try:
        from bson import ObjectId

        if isinstance(obj, ObjectId):
            return str(obj)
    except ImportError:
        pass
    if isinstance(obj, dict):
        return {k: _sanitize_response(v) for k, v in obj.items() if k != "_id"}
    if isinstance(obj, list):
        return [_sanitize_response(x) for x in obj]
    return obj


async def complete_outfit_pipeline(
    payload: Any,
    user: dict[str, Any],
    *,
    ports: CompletionPorts,
) -> dict[str, Any]:
    """Execute the full Style Sandbox / Complete-the-Outfit pipeline through CompletionPorts."""
    # 1. Fetch & validate anchors BEFORE deducting credits
    listing_anchor = await _resolve_listing_anchor(ports, payload.listing_id)

    fetched: list[dict[str, Any]] = []
    if payload.item_ids:
        fetched = await ports.find_many(
            ports.db.closet_items,
            {"id": {"$in": payload.item_ids}, "user_id": user["id"]},
            limit=len(payload.item_ids),
        )

    if not fetched and not listing_anchor:
        raise HTTPException(404, "None of the selected items were found.")

    requested_looks = max(1, min(3, int(payload.limit or 3))) if listing_anchor else 1
    credit_cost = requested_looks
    charge_receipt = await ports.charge_credits_fn(
        ports.db, user, cost=credit_cost, operation="complete_outfit"
    )

    by_id = {a["id"]: a for a in fetched}
    user_anchors = [by_id[i] for i in payload.item_ids if i in by_id]

    anchors: list[dict[str, Any]] = []
    if listing_anchor:
        anchors.append(listing_anchor)
    anchors.extend(user_anchors)

    # 2. Build anchor centroid (optionally order-weighted)
    centroid = await _build_anchor_centroid(
        anchors, weighted=bool(payload.weighted), clip_service=ports.clip_service
    )
    anchor_categories = {a.get("category") for a in anchors if a.get("category")}
    anchor_norm_cats = {norm_category(a.get("category")) for a in anchors if a.get("category")}

    # 3. Score closet candidates with category stratification
    raw_by_id: dict[str, dict[str, Any]] = {str(a["id"]): dict(a) for a in user_anchors if a.get("id")}
    if listing_anchor and listing_anchor.get("id"):
        raw_by_id[str(listing_anchor["id"])] = dict(listing_anchor)

    buckets, closet_suggestions = await _score_and_stratify_closet(
        ports,
        user=user,
        payload=payload,
        centroid=centroid,
        anchor_norm_cats=anchor_norm_cats,
        raw_by_id=raw_by_id,
    )

    # 4. Marketplace suggestions (opt-in)
    market_suggestions = await _score_marketplace_candidates(
        ports,
        user=user,
        payload=payload,
        centroid=centroid,
        anchor_categories=anchor_categories,
    )

    # 5. Weather hook (optional, soft-fail)
    weather_ctx, weather_summary_text = await _fetch_weather_context(
        ports, user=user, lat=payload.lat, lng=payload.lng
    )

    # 6. Retrieve RAG Ground-Truth Fashion Rules
    full_closet_pool = list(raw_by_id.values())
    eligible_repair_closet = [d for d in full_closet_pool if not d.get("is_listing")]
    rag_anchor_desc = " ".join(
        " ".join(
            str(v)
            for v in (
                a.get("title") or a.get("name"),
                a.get("category"),
                a.get("color"),
                a.get("material"),
                a.get("formality"),
                a.get("style"),
                a.get("dress_code"),
            )
            if v
        )
        for a in anchors
    )
    rag_query_text = " ".join(
        p for p in (rag_anchor_desc, payload.occasion or "everyday", weather_summary_text or "") if p
    ).strip()
    rag_axioms = ports.retrieve_axioms_fn(
        user_text=rag_query_text,
        user_profile=user,
        occasion=payload.occasion or "everyday",
        weather=weather_ctx,
        closet_summary=full_closet_pool[:60],
        top_k=12,
    )
    axioms_block = ports.format_rules_fn(rag_axioms)
    axioms_section = f"\n\n{axioms_block}\n" if axioms_block else ""

    home = user.get("home_location") or {}
    location_str = (
        (weather_ctx.get("city") if isinstance(weather_ctx, dict) else None)
        or (home.get("city") if isinstance(home, dict) else None)
        or user.get("city")
        or ""
    )

    rationale = ""
    outfit_recommendations: list[dict[str, Any]] = []
    do_dont: list[str] = []
    spoken_reply = ""

    # 7. Call Gemini stylist service if available
    user_lang = user.get("preferred_language") or "en"
    user_modesty_pref = user.get("modesty_preference") or (user.get("style_profile") or {}).get("modesty_level")
    stylist_service = ports.stylist_factory(user=user) if ports.stylist_factory is not None else None
    if stylist_service is not None:
        try:
            anchors_pretty = [ports.anchor_summary_fn(a) for a in anchors]
            user_anchors_pretty = [ports.anchor_summary_fn(a) for a in user_anchors]
            closet_short = [
                {
                    "closet_item_id": s["id"],
                    "title": s.get("title") or s.get("name"),
                    "category": s.get("category"),
                    "color": s.get("color"),
                    "material": s.get("material"),
                    "score": s.get("_score", 0.0),
                }
                for s in closet_suggestions
            ]
            market_short = [
                {
                    "listing_id": lg["id"],
                    "title": lg.get("title"),
                    "category": lg.get("category"),
                    "price_cents": (lg.get("financial_metadata") or {}).get("list_price_cents"),
                    "score": lg.get("_score", 0.0),
                }
                for lg in market_suggestions
            ]
            request_text = _build_stylist_prompt(
                listing_anchor=listing_anchor,
                requested_looks=requested_looks,
                occasion=payload.occasion,
                weather_summary_text=weather_summary_text,
                axioms_section=axioms_section,
                anchors_pretty=anchors_pretty,
                user_anchors_pretty=user_anchors_pretty,
                closet_short=closet_short,
                market_short=market_short,
            )
            user_profile = {
                "preferred_language": user_lang,
                "style_profile": user.get("style_profile"),
                "sex": user.get("sex"),
                "gender": user.get("gender"),
                "body_measurements": user.get("body_measurements"),
                "modesty_preference": user_modesty_pref,
                "cultural_context": user.get("cultural_context"),
                "skin_tone": user.get("skin_tone"),
                "occupation": user.get("occupation"),
            }
            advice = await stylist_service.advise(
                session_id=f"complete-outfit:{user['id']}",
                user_text=request_text,
                image_base64=None,
                weather=weather_ctx,
                user_profile=user_profile,
                closet_summary=closet_short + [{"is_anchor": True, **a} for a in anchors_pretty],
            )
            rationale = advice.get("reasoning_summary", "") or ""
            outfit_recommendations = advice.get("outfit_recommendations", []) or []
            do_dont = advice.get("do_dont", []) or []
            spoken_reply = advice.get("spoken_reply", "") or ""
        except Exception as exc:  # noqa: BLE001
            logger.warning("Complete-outfit Gemini stylist call failed: %s", exc)

    # 8. Guarantee up to requested_looks recommendations for listing styling
    if listing_anchor:
        outfit_recommendations = _synthesize_fallback_listing_looks(
            outfit_recommendations=outfit_recommendations,
            listing_anchor=listing_anchor,
            user_anchors=user_anchors,
            buckets=buckets,
            requested_looks=requested_looks,
        )

    # 9. Safety net, aesthetic repair, and suggestion filtering
    if outfit_recommendations:
        outfit_recommendations = _apply_safety_net_and_aesthetic_repair(
            ports,
            outfit_recommendations=outfit_recommendations,
            listing_anchor=listing_anchor,
            anchors=anchors,
            user_anchors=user_anchors,
            anchor_norm_cats=anchor_norm_cats,
            buckets=buckets,
            closet_suggestions=closet_suggestions,
            raw_by_id=raw_by_id,
            eligible_repair_closet=eligible_repair_closet,
            user=user,
            weather_ctx=weather_ctx,
            location_str=location_str,
            occasion=payload.occasion or "everyday",
            requested_looks=requested_looks,
        )

        used_closet_ids: set[str] = set()
        used_descriptions: set[str] = set()
        for rec in outfit_recommendations:
            for it in rec.get("items", []):
                if it.get("closet_item_id"):
                    used_closet_ids.add(it["closet_item_id"])
                if it.get("description"):
                    used_descriptions.add(it["description"].strip().lower())
                if it.get("title"):
                    used_descriptions.add(it["title"].strip().lower())

        filtered_suggestions = [
            s
            for s in closet_suggestions
            if s.get("id") in used_closet_ids
            or any(
                d in (s.get("title") or s.get("name") or "").lower()
                or (s.get("title") or s.get("name") or "").lower() in d
                for d in used_descriptions
            )
        ]
        found_ids = {s.get("id") for s in filtered_suggestions}
        for uid in used_closet_ids:
            if uid not in found_ids:
                extra = await ports.find_one(ports.db.closet_items, {"id": uid, "user_id": user["id"]})
                if extra:
                    filtered_suggestions.append(ports.slim_item_fn(extra))
                    found_ids.add(uid)
        if filtered_suggestions:
            closet_suggestions = filtered_suggestions

        if market_suggestions:
            filtered_market = [
                m
                for m in market_suggestions
                if any(
                    d in (m.get("title") or m.get("name") or "").lower()
                    or (m.get("title") or m.get("name") or "").lower() in d
                    for d in used_descriptions
                )
            ]
            if filtered_market:
                market_suggestions = filtered_market

    if not rationale and (closet_suggestions or market_suggestions):
        anchor_names = ", ".join(a.get("title") or a.get("name") or "piece" for a in anchors)
        rationale = f"Curated outfit suggestions based on your {anchor_names} for {payload.occasion or 'everyday wear'}."

    # 10. Proportional refund if fewer suggestions than charged were returned
    actual_looks = len(outfit_recommendations)
    if actual_looks < credit_cost:
        try:
            await charge_receipt.refund(credit_cost - actual_looks)
        except Exception as ref_exc:  # noqa: BLE001
            logger.warning("Failed to refund shortfall credits for complete_outfit: %s", ref_exc)

    return _sanitize_response(
        {
            "anchors": [ports.slim_item_fn(a) for a in anchors],
            "closet_suggestions": closet_suggestions,
            "market_suggestions": market_suggestions,
            "rationale": rationale,
            "outfit_recommendations": outfit_recommendations,
            "do_dont": do_dont,
            "spoken_reply": spoken_reply,
            "has_embeddings": centroid is not None,
            "weather_summary": weather_summary_text,
            "credits_consumed": min(credit_cost, actual_looks),
        }
    )
