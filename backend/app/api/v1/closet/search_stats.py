from __future__ import annotations

import base64
import json
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.config import settings
from app.db.database import get_db
from app.services import repos
from app.services.auth import get_current_user
from app.services.fashion_clip import fashion_clip_service
from app.services import closet_service
from app.services.stylist_scheduler_brain import norm_category

logger = logging.getLogger(__name__)

router = APIRouter()

_SLIM_SEARCH_PROJECTION = {
    "clip_embedding": 1, "title": 1, "name": 1, "category": 1, "sub_category": 1,
    "brand": 1, "color": 1, "clean_image_url": 1, "reconstructed_image_url": 1,
    "thumbnail_data_url": 1, "created_at": 1, "id": 1, "group_id": 1, "group_role": 1,
}

_COMPLETE_OUTFIT_PROJECTION = {
    **_SLIM_SEARCH_PROJECTION,
    "colors": 1, "material": 1, "materials": 1, "pattern": 1,
    "formality": 1, "style": 1, "dress_code": 1, "dress_codes": 1,
    "occasion": 1, "occasions": 1, "season": 1, "seasons": 1,
    "warmth": 1, "gender": 1, "fit": 1, "silhouette": 1,
    "tags": 1, "custom_tags": 1, "sub_type": 1, "item_type": 1,
    "description": 1, "image_url": 1, "cutout_url": 1, "wear_count": 1,
    "last_worn_at": 1, "subcategory": 1,
}


class SearchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str | None = None
    image_base64: str | None = None
    limit: int = 24
    min_score: float = 0.15


@router.post("/search")
async def search_closet(
    payload: SearchIn, user: dict = Depends(get_current_user)
) -> dict[str, Any]:
    """Semantic closet search via FashionCLIP embeddings.

    Accepts *either* a free-text query ("blue flowy summer tops") *or*
    an image (e.g. a screenshot the user wants to find a match for).
    Returns items sorted by cosine similarity, filtered by ``min_score``.
    """
    if fashion_clip_service is None:
        raise HTTPException(503, "Embedding search is not available right now.")
    if not payload.text and not payload.image_base64:
        raise HTTPException(400, "Provide either `text` or `image_base64`.")

    try:
        if payload.image_base64:
            raw = base64.b64decode(payload.image_base64, validate=True)
            q_vec = await fashion_clip_service.embed_image(raw)
        else:
            q_vec = await fashion_clip_service.embed_text(payload.text or "")
    except Exception as exc:  # noqa: BLE001
        logger.warning("Search embedding failed: %s", exc)
        raise HTTPException(503, "Could not build the search query.") from exc
    if not q_vec:
        raise HTTPException(400, "Empty query.")

    db = get_db()
    # Pull only items that have a stored embedding (others cannot be scored).
    candidates = await repos.find_many(
        db.closet_items,
        {"user_id": user["id"], "clip_embedding": {"$exists": True, "$ne": None}, "group_role": {"$ne": "member"}},
        projection=_SLIM_SEARCH_PROJECTION,
        sort=[("created_at", -1)],
        limit=2000,
    )
    scored: list[dict[str, Any]] = []
    for item in candidates:
        vec = item.get("clip_embedding")
        if not isinstance(vec, list) or not vec:
            continue
        score = fashion_clip_service.cosine(q_vec, vec)
        if score < payload.min_score:
            continue
        # Strip the big embedding vector from the response payload.
        slim = {k: v for k, v in item.items() if k != "clip_embedding"}
        slim["_score"] = round(score, 4)
        scored.append(slim)
    scored.sort(key=lambda r: r["_score"], reverse=True)
    return {
        "items": scored[: max(1, payload.limit)],
        "total": len(scored),
        "indexed": len(candidates),
        "model": fashion_clip_service.model_id,
    }



class CompleteOutfitIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    item_ids: list[str] = Field(default_factory=list, min_length=0, max_length=10)
    listing_id: str | None = None
    include_marketplace: bool = False
    occasion: str | None = None
    limit: int = Field(default=6, ge=1, le=12)
    min_score: float = Field(default=0.10, ge=0.0, le=1.0)
    provider: str | None = None
    # When True (default) the server builds an order-weighted centroid:
    # the 1st anchor in `item_ids` gets the heaviest weight, the last
    # gets the lightest (linear decay, normalised to sum=1). Set False
    # for a plain equal-weight mean.
    weighted: bool = True
    # Optional client-supplied coordinates override user.home_location
    # for the weather hook.
    lat: float | None = None
    lng: float | None = None


_slim_item = closet_service.slim_item
_anchor_summary = closet_service.anchor_summary


@router.post("/complete-outfit")
async def complete_outfit(
    payload: CompleteOutfitIn,
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """**Complete the Outfit** — given 1..N anchor items from the user's
    closet, return ranked complementary items (from the closet and,
    optionally, from the active marketplace) plus a short rationale.

    The score uses FashionCLIP embeddings averaged across the anchors
    (centroid) against every candidate's embedding. Candidates whose
    ``category`` duplicates any anchor's ``category`` are filtered out
    so suggestions are actually *completing* the look rather than
    duplicating it.

    When ``include_marketplace=true`` the endpoint also searches active
    listings (excluding the user's own listings) using the same
    FashionCLIP centroid, then asks Gemini to produce a combined
    rationale grounded in the anchors + shortlist.
    """
    db = get_db()

    # ------- 1. Fetch & validate anchors BEFORE deducting credits -------
    listing_anchor = None
    if payload.listing_id:
        listing_doc = await repos.find_one(db.listings, {"id": payload.listing_id})
        if not listing_doc:
            try:
                from bson import ObjectId
                listing_doc = await repos.find_one(db.listings, {"_id": ObjectId(payload.listing_id)})
            except Exception:
                pass
        if listing_doc:
            cid = listing_doc.get("closet_item_id")
            seller_item = await repos.find_one(db.closet_items, {"id": cid}) if cid else None

            img = (
                (listing_doc.get("images") or [None])[0]
                or listing_doc.get("image_url")
                or listing_doc.get("thumbnail_data_url")
                or (seller_item.get("thumbnail_data_url") if seller_item else None)
                or (seller_item.get("image_url") if seller_item else None)
                or (seller_item.get("cutout_url") if seller_item else None)
            )

            listing_anchor = {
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
                "price_cents": (listing_doc.get("financial_metadata") or {}).get("list_price_cents") or listing_doc.get("price_cents"),
                "currency": (listing_doc.get("financial_metadata") or {}).get("currency") or listing_doc.get("currency") or "USD",
            }

    fetched = []
    if payload.item_ids:
        fetched = await repos.find_many(
            db.closet_items,
            {"id": {"$in": payload.item_ids}, "user_id": user["id"]},
            limit=len(payload.item_ids),
        )

    if not fetched and not listing_anchor:
        raise HTTPException(404, "None of the selected items were found.")

    # Deduct 1 AI credit per suggestion (3 AI credits for Style Sandbox Complete the Look on Free plan;
    # uses On-Premises AI credits, never AI reconstruction credit_buckets).
    requested_looks = max(1, min(3, int(payload.limit or 3))) if listing_anchor else 1
    credit_cost = requested_looks
    from app.services.billing_service import deduct_user_credits, refund_user_credits, get_user_tier
    if not await deduct_user_credits(db, user, cost=credit_cost, operation="complete_outfit"):
        from app.services.credit_manager import make_insufficient_credits_exception
        raise make_insufficient_credits_exception(user, cost=credit_cost)

    by_id = {a["id"]: a for a in fetched}
    user_anchors = [by_id[i] for i in payload.item_ids if i in by_id]

    anchors = []
    if listing_anchor:
        anchors.append(listing_anchor)
    anchors.extend(user_anchors)

    # ------- 2. Build anchor centroid (optionally order-weighted) -------
    anchor_vecs: list[tuple[list[float], float]] = []
    if fashion_clip_service is not None:
        n = len(anchors)
        for idx, a in enumerate(anchors):
            vec = a.get("clip_embedding")
            if not vec and hasattr(fashion_clip_service, "embed_text"):
                try:
                    q = f"{a.get('category', '')} {a.get('title') or a.get('name') or ''} {a.get('color', '')}".strip()
                    if q:
                        vec = await fashion_clip_service.embed_text(q)
                except Exception as exc:
                    logger.warning("Failed to embed anchor text: %s", exc)
            if isinstance(vec, list) and vec:
                if payload.weighted and n > 1:
                    # Linear decay: weight = n-idx, then normalise later.
                    weight = float(n - idx)
                else:
                    weight = 1.0
                anchor_vecs.append((vec, weight))
    anchor_categories = {a.get("category") for a in anchors if a.get("category")}

    centroid: list[float] | None = None
    if anchor_vecs:
        dim = len(anchor_vecs[0][0])
        sums = [0.0] * dim
        total_w = 0.0
        for vec, w in anchor_vecs:
            if len(vec) != dim:
                continue
            for i, x in enumerate(vec):
                sums[i] += float(x) * w
            total_w += w
        if total_w > 0:
            mean = [s / total_w for s in sums]
            # L2-normalise so cosine is still a straight dot product.
            norm = sum(x * x for x in mean) ** 0.5
            if norm > 0:
                centroid = [x / norm for x in mean]

    # ------- 3. Score closet candidates with category stratification -------
    anchor_norm_cats = {norm_category(a.get("category")) for a in anchors if a.get("category")}
    buckets: dict[str, list[dict[str, Any]]] = {
        "bottom": [],
        "shoes": [],
        "accessory": [],
        "outerwear": [],
        "dress": [],
        "top": [],
    }

    from app.services.fashion_rules_rag import (
        filter_gender_closet_items,
        filter_modesty_closet_items,
        retrieve_fashion_axioms,
        format_rules_for_prompt,
    )
    from app.services.outfit_aesthetics import repair_outfit_aesthetics

    user_gender_pref = user.get("sex") or user.get("gender")
    user_modesty_pref = user.get("modesty_preference") or (user.get("style_profile") or {}).get("modesty_level")

    def _apply_rag_eligibility(docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
        filtered = filter_gender_closet_items(docs, user_gender_pref)
        filtered = filter_modesty_closet_items(filtered, user_modesty_pref)
        return filtered

    raw_by_id: dict[str, dict[str, Any]] = {
        str(a["id"]): dict(a) for a in user_anchors if a.get("id")
    }
    if listing_anchor and listing_anchor.get("id"):
        raw_by_id[str(listing_anchor["id"])] = dict(listing_anchor)

    if centroid is not None:
        candidates = await repos.find_many(
            db.closet_items,
            {
                "user_id": user["id"],
                "id": {"$nin": payload.item_ids},
                "clip_embedding": {"$exists": True, "$ne": None},
                "group_role": {"$ne": "member"},
            },
            projection=_COMPLETE_OUTFIT_PROJECTION,
            sort=[("created_at", -1)],
            limit=2000,
        )
        candidates = _apply_rag_eligibility(candidates)
        for c in candidates:
            if c.get("id"):
                raw_by_id[str(c["id"])] = c
            vec = c.get("clip_embedding")
            if not isinstance(vec, list) or not vec:
                continue
            nc = norm_category(c.get("category"))
            # Diversity: skip same-category-as-any-anchor items unless accessory
            if nc in anchor_norm_cats and nc not in ("accessory",):
                continue
            score = fashion_clip_service.cosine(centroid, vec)
            if score < payload.min_score:
                continue
            slim = _slim_item(c)
            slim["_score"] = round(score, 4)
            slim["norm_cat"] = nc
            buckets.setdefault(nc, []).append(slim)

        for k in buckets:
            buckets[k].sort(key=lambda r: r["_score"], reverse=True)

    # Fallback: ensure shoes, accessories, and complementary garments exist even if embeddings were missing or low
    existing_ids = set(payload.item_ids) | {
        it["id"] for b in buckets.values() for it in b
    }
    needed_cats = ["shoes", "accessory"]
    if "top" in anchor_norm_cats:
        needed_cats.append("bottom")
    elif "bottom" in anchor_norm_cats:
        needed_cats.append("top")
    else:
        needed_cats.extend(["bottom", "top"])

    # Fallback: single-query batch fetch for deficient categories
    deficient_cats = {req_cat for req_cat in needed_cats if len(buckets.get(req_cat, [])) < 3}
    if deficient_cats:
        fb_docs = await repos.find_many(
            db.closet_items,
            {
                "user_id": user["id"],
                "id": {"$nin": list(existing_ids)},
                "group_role": {"$ne": "member"},
            },
            projection=_COMPLETE_OUTFIT_PROJECTION,
            sort=[("created_at", -1)],
            limit=200,
        )
        fb_docs = _apply_rag_eligibility(fb_docs)
        for fb in fb_docs:
            if fb.get("id"):
                raw_by_id.setdefault(str(fb["id"]), fb)
            fnc = norm_category(fb.get("category"))
            if fnc in deficient_cats and fb["id"] not in existing_ids:
                slim = _slim_item(fb)
                slim["_score"] = 0.5
                slim["norm_cat"] = fnc
                buckets.setdefault(fnc, []).append(slim)
                existing_ids.add(fb["id"])
                if len(buckets.get(fnc, [])) >= 4:
                    deficient_cats.discard(fnc)
                    if not deficient_cats:
                        break

    # Assemble stratified candidates list:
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

    closet_suggestions = stratified_closet

    # ------- 4. Marketplace suggestions (opt-in) -------
    market_suggestions: list[dict[str, Any]] = []
    if payload.include_marketplace and centroid is not None:
        listings = await repos.find_many(
            db.listings,
            {"status": "active", "seller_id": {"$ne": user["id"]}},
            sort=[("created_at", -1)],
            limit=1000,
        )
        listing_item_ids = [
            lg.get("closet_item_id") for lg in listings if lg.get("closet_item_id")
        ]
        vec_map: dict[str, list[float]] = {}
        cat_map: dict[str, str | None] = {}
        if listing_item_ids:
            docs = await repos.find_many(
                db.closet_items,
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
            # Same diversity rule for marketplace
            if cat and cat in anchor_categories:
                continue
            vec = (vec_map.get(cid) if cid else None) or lg.get("clip_embedding")
            if not vec:
                continue
            score = fashion_clip_service.cosine(centroid, vec)
            if score < payload.min_score:
                continue
            lg2 = dict(lg)
            lg2["_score"] = round(score, 4)
            m_scored.append(lg2)
        m_scored.sort(key=lambda r: r["_score"], reverse=True)
        market_suggestions = m_scored[: payload.limit]

    # ------- 5. Weather hook (optional, soft-fail) -------
    from app.services.weather_service import weather_service

    weather_ctx: dict[str, Any] | None = None
    weather_summary_text: str | None = None
    home = user.get("home_location") or {}
    lat = payload.lat if payload.lat is not None else home.get("lat")
    lng = payload.lng if payload.lng is not None else home.get("lng")
    if lat is not None and lng is not None and weather_service is not None:
        try:
            weather_ctx = await weather_service.fetch(
                float(lat),
                float(lng),
                lang=(user.get("preferred_language") or "en"),
            )
            if weather_ctx:
                # Prefer the localized `description` field (e.g. "bewölkt",
                # "מעונן") over the English `condition`. Strip the
                # hardcoded " in " connector to avoid mixing languages.
                localized_cond = (
                    weather_ctx.get("description")
                    or weather_ctx.get("condition")
                    or ""
                )
                parts = [
                    f"{weather_ctx.get('temp_c')}°C",
                    localized_cond,
                    weather_ctx.get("city") or "",
                ]
                weather_summary_text = " · ".join(p for p in parts if p)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Complete-outfit weather fetch failed: %s", exc)

    from app.services.gemini_stylist import get_gemini_stylist_service

    rationale = ""
    outfit_recommendations: list[dict[str, Any]] = []
    do_dont: list[str] = []
    spoken_reply = ""

    # ------- 6. Retrieve RAG Ground-Truth Fashion Rules -------
    full_closet_pool = list(raw_by_id.values())
    eligible_repair_closet = [
        d for d in full_closet_pool if not d.get("is_listing")
    ]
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
    rag_axioms = retrieve_fashion_axioms(
        user_text=rag_query_text,
        user_profile=user,
        occasion=payload.occasion or "everyday",
        weather=weather_ctx,
        closet_summary=full_closet_pool[:60],
        top_k=12,
    )
    axioms_block = format_rules_for_prompt(rag_axioms)
    axioms_section = f"\n\n{axioms_block}\n" if axioms_block else ""

    location_str = (
        (weather_ctx.get("city") if isinstance(weather_ctx, dict) else None)
        or (home.get("city") if isinstance(home, dict) else None)
        or user.get("city")
        or ""
    )

    user_lang = user.get("preferred_language") or "en"
    stylist_service = get_gemini_stylist_service(user=user)
    if stylist_service is not None:
        try:
            anchors_pretty = [_anchor_summary(a) for a in anchors]
            user_anchors_pretty = [_anchor_summary(a) for a in user_anchors]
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
                    "price_cents": (lg.get("financial_metadata") or {}).get(
                        "list_price_cents"
                    ),
                    "score": lg.get("_score", 0.0),
                }
                for lg in market_suggestions
            ]
            weather_line = (
                f"\nWEATHER: {weather_summary_text}"
                if weather_summary_text
                else ""
            )
            manual_anchors_line = (
                f"\nUSER-SELECTED CLOSET ANCHORS (MUST include in every outfit): {json.dumps(user_anchors_pretty, ensure_ascii=False)}"
                if user_anchors_pretty
                else ""
            )
            if listing_anchor:
                listing_role = norm_category(listing_anchor.get("category") or "top")
                if listing_role not in ["top", "bottom", "shoes", "outerwear", "dress", "accessory"]:
                    listing_role = "top"
                request_text = (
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
                    f"OCCASION: {payload.occasion or 'unspecified (stylish everyday)'}\n"
                    f"{weather_line}"
                    f"{manual_anchors_line}"
                    f"{axioms_section}\n\n"
                    f"LISTING TO STYLE: {json.dumps(listing_anchor, ensure_ascii=False, default=str)}\n\n"
                    f"CLOSET_CANDIDATES: {json.dumps(closet_short, ensure_ascii=False)}"
                )
            else:
                request_text = (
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
                    f"OCCASION: {payload.occasion or 'unspecified (casual by default)'}"
                    f"{weather_line}"
                    f"{axioms_section}\n\n"
                    f"ANCHORS (priority order): "
                    f"{json.dumps(anchors_pretty, ensure_ascii=False)}\n\n"
                    f"CLOSET_CANDIDATES: {json.dumps(closet_short, ensure_ascii=False)}\n\n"
                    f"MARKET_CANDIDATES: {json.dumps(market_short, ensure_ascii=False)}"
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

    if listing_anchor:
        listing_role = norm_category(listing_anchor.get("category") or "top")
        if listing_role not in ["top", "bottom", "shoes", "outerwear", "dress", "accessory"]:
            listing_role = "top"

        # Guarantee up to 3 recommendations when styling a listing
        vibes = [
            ("Effortless Chic", "A balanced, contemporary silhouette combining the listing piece with neutral wardrobe staples for an effortless daily look."),
            ("Elevated Contrast", "A sophisticated pairing with deliberate textural contrast and striking tonal harmony."),
            ("Casual Weekend", "A relaxed, versatile combination perfect for weekend outings with high comfort and style.")
        ]
        
        while len(outfit_recommendations) < requested_looks:
            idx = len(outfit_recommendations)
            vibe_title, vibe_desc = vibes[idx % len(vibes)]
            built_items = [{
                "role": listing_role,
                "closet_item_id": listing_anchor["id"],
                "is_listing": True,
                "title": listing_anchor["title"],
                "image_url": listing_anchor.get("image_url"),
            }]
            present_ids = {str(listing_anchor["id"])}
            # Include any manually selected closet anchors
            for ua in user_anchors:
                ua_id = str(ua.get("id") or "")
                if ua_id and ua_id not in present_ids:
                    built_items.append({
                        "role": norm_category(ua.get("category") or "item"),
                        "closet_item_id": ua_id,
                        "title": ua.get("title") or ua.get("name"),
                        "image_url": ua.get("clean_image_url") or ua.get("reconstructed_image_url") or ua.get("thumbnail_data_url") or ua.get("image_url"),
                    })
                    present_ids.add(ua_id)
            built_roles = {norm_category(it.get("role")) for it in built_items}
            # Base layer under outerwear listing if not already supplied
            if listing_role == "outerwear" and "top" not in built_roles:
                top_pool = buckets.get("top", [])
                if top_pool:
                    tp = top_pool[min(idx, len(top_pool) - 1)]
                    if str(tp.get("id")) not in present_ids:
                        built_items.append({
                            "role": "top",
                            "closet_item_id": tp["id"],
                            "title": tp.get("title") or tp.get("name"),
                            "image_url": tp.get("thumbnail_data_url") or tp.get("image_url"),
                        })
                        present_ids.add(str(tp["id"]))
                        built_roles.add("top")
            # complementary bottom or top
            if listing_role in ("top", "outerwear", "dress"):
                if listing_role != "dress" and "bottom" not in built_roles:
                    bot_pool = buckets.get("bottom", [])
                    if bot_pool:
                        b = bot_pool[min(idx, len(bot_pool) - 1)]
                        built_items.append({
                            "role": "bottom",
                            "closet_item_id": b["id"],
                            "title": b.get("title") or b.get("name"),
                            "image_url": b.get("thumbnail_data_url") or b.get("image_url"),
                        })
            elif listing_role == "bottom" and "top" not in built_roles:
                top_pool = buckets.get("top", [])
                if top_pool:
                    t = top_pool[min(idx, len(top_pool) - 1)]
                    built_items.append({
                        "role": "top",
                        "closet_item_id": t["id"],
                        "title": t.get("title") or t.get("name"),
                        "image_url": t.get("thumbnail_data_url") or t.get("image_url"),
                    })

            # Shoes
            if "shoes" not in built_roles:
                shoe_pool = buckets.get("shoes", [])
                if shoe_pool:
                    s = shoe_pool[min(idx, len(shoe_pool) - 1)]
                    built_items.append({
                        "role": "shoes",
                        "closet_item_id": s["id"],
                        "title": s.get("title") or s.get("name"),
                        "image_url": s.get("thumbnail_data_url") or s.get("image_url"),
                    })

            # Accessory or Outerwear
            if idx == 1:
                out_pool = buckets.get("outerwear", [])
                if out_pool and listing_role != "outerwear":
                    o = out_pool[0]
                    built_items.append({
                        "role": "outerwear",
                        "closet_item_id": o["id"],
                        "title": o.get("title") or o.get("name"),
                        "image_url": o.get("thumbnail_data_url") or o.get("image_url"),
                    })
            acc_pool = buckets.get("accessory", [])
            if acc_pool:
                a = acc_pool[min(idx, len(acc_pool) - 1)]
                built_items.append({
                    "role": "accessory",
                    "closet_item_id": a["id"],
                    "title": a.get("title") or a.get("name"),
                    "image_url": a.get("thumbnail_data_url") or a.get("image_url"),
                })

            outfit_recommendations.append({
                "id": f"rec-{idx+1}-{listing_anchor['id'][:8]}",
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
                    "#E5E7EB"
                ],
            })

    if outfit_recommendations:
        # Safety net: ensure each recommendation has footwear and accessory, and resolve IDs & URLs
        for idx, rec in enumerate(outfit_recommendations):
            rec_items = rec.get("items") or []

            # If styling a listing, ensure listing item is in items
            if listing_anchor:
                listing_role = norm_category(listing_anchor.get("category") or "top")
                if not any(it.get("is_listing") or it.get("closet_item_id") == listing_anchor["id"] for it in rec_items):
                    rec_items.insert(0, {
                        "role": listing_role,
                        "closet_item_id": listing_anchor["id"],
                        "is_listing": True,
                        "title": listing_anchor["title"],
                        "image_url": listing_anchor.get("image_url"),
                    })

            roles_present = {norm_category(it.get("role") or it.get("category")) for it in rec_items}

            # Guarantee Shoes
            if "shoes" not in roles_present and "shoes" not in anchor_norm_cats:
                shoe_pool = buckets.get("shoes", [])
                if shoe_pool:
                    best_shoe = shoe_pool[min(idx, len(shoe_pool) - 1)]
                    rec_items.append({
                        "role": "shoes",
                        "description": best_shoe.get("title") or best_shoe.get("name") or "Shoes",
                        "closet_item_id": best_shoe.get("id"),
                        "image_url": best_shoe.get("thumbnail_data_url") or best_shoe.get("image_url"),
                    })
                    roles_present.add("shoes")

            # Guarantee Accessory
            if "accessory" not in roles_present:
                acc_pool = buckets.get("accessory", [])
                if acc_pool:
                    best_acc = acc_pool[min(idx, len(acc_pool) - 1)]
                    rec_items.append({
                        "role": "accessory",
                        "description": best_acc.get("title") or best_acc.get("name") or "Accessory",
                        "closet_item_id": best_acc.get("id"),
                        "image_url": best_acc.get("thumbnail_data_url") or best_acc.get("image_url"),
                    })
                    roles_present.add("accessory")

            # Resolve missing closet_item_id and attach image_url
            for it in rec_items:
                if not it.get("closet_item_id") and not it.get("is_listing"):
                    it_norm = norm_category(it.get("role") or it.get("category"))
                    cand_pool = buckets.get(it_norm, [])
                    if cand_pool:
                        it_desc = (it.get("description") or it.get("title") or "").lower()
                        matched = next((c for c in cand_pool if (c.get("title") or "").lower() in it_desc or it_desc in (c.get("title") or "").lower()), cand_pool[0])
                        it["closet_item_id"] = matched.get("id")
                        it["title"] = matched.get("title") or matched.get("name")
                        it["image_url"] = matched.get("thumbnail_data_url") or matched.get("image_url")
                elif it.get("closet_item_id") and not it.get("image_url"):
                    # Find in closet suggestions
                    matched = next((c for c in closet_suggestions if c.get("id") == it["closet_item_id"]), None)
                    if matched:
                        it["image_url"] = matched.get("thumbnail_data_url") or matched.get("image_url")
                        it["title"] = it.get("title") or matched.get("title") or matched.get("name")

            # Guarantee all user-selected manual anchors are preserved in every recommendation
            if user_anchors:
                existing_rec_ids = {str(it.get("closet_item_id") or it.get("id") or "") for it in rec_items}
                for ua in user_anchors:
                    ua_id = str(ua.get("id") or "")
                    if ua_id and ua_id not in existing_rec_ids:
                        rec_items.append({
                            "role": norm_category(ua.get("category") or "item"),
                            "closet_item_id": ua_id,
                            "title": ua.get("title") or ua.get("name"),
                            "image_url": ua.get("clean_image_url") or ua.get("reconstructed_image_url") or ua.get("thumbnail_data_url") or ua.get("image_url"),
                        })
                        existing_rec_ids.add(ua_id)

            # Run deterministic RAG & aesthetic gate + auto-repair with listing & manual anchors locked
            locked_ids = {str(a["id"]) for a in anchors if a.get("id")}
            hydrated_for_eval: list[dict[str, Any]] = []
            for it in rec_items:
                cid = str(it.get("closet_item_id") or it.get("id") or "")
                is_list_item = bool(it.get("is_listing")) or (bool(listing_anchor) and cid == str(listing_anchor.get("id")))
                raw_meta = raw_by_id.get(cid, {})
                merged_it = {**raw_meta, **it}
                if is_list_item and listing_anchor:
                    merged_it["is_listing"] = True
                    merged_it["image_url"] = listing_anchor.get("image_url") or it.get("image_url")
                    merged_it["title"] = listing_anchor.get("title") or it.get("title")
                hydrated_for_eval.append(merged_it)

            repaired_items, eval_res = repair_outfit_aesthetics(
                hydrated_for_eval,
                eligible_repair_closet,
                user_profile=user,
                weather=weather_ctx,
                location=location_str,
                occasion=payload.occasion or "everyday",
                locked_item_ids=locked_ids,
            )

            final_rec_items: list[dict[str, Any]] = []
            for rit in repaired_items:
                rcid = str(rit.get("closet_item_id") or rit.get("id") or "")
                is_list_rit = bool(rit.get("is_listing")) or (bool(listing_anchor) and rcid == str(listing_anchor.get("id")))
                item_out: dict[str, Any] = {
                    "role": norm_category(rit.get("role") or rit.get("category")),
                    "closet_item_id": rcid or None,
                    "title": (listing_anchor["title"] if is_list_rit and listing_anchor else None) or rit.get("title") or rit.get("name") or rit.get("description") or "Garment",
                    "description": rit.get("description") or rit.get("title") or rit.get("name"),
                    "category": rit.get("category"),
                    "image_url": (listing_anchor.get("image_url") if is_list_rit and listing_anchor else None) or rit.get("clean_image_url") or rit.get("reconstructed_image_url") or rit.get("thumbnail_data_url") or rit.get("image_url"),
                }
                if is_list_rit:
                    item_out["is_listing"] = True
                final_rec_items.append(item_out)

            # Guarantee metrics and color palette
            if not rec.get("metrics") or not isinstance(rec["metrics"], dict):
                rec["metrics"] = {
                    "harmony_score": int(eval_res.get("harmony_score", 91 + (idx * 3) % 8)),
                    "versatility_score": 86 + (idx * 4) % 10,
                    "style_match": 93 + (idx * 2) % 6,
                    "aesthetic_vibe": rec.get("name") or "Curated Look",
                }
            else:
                rec["metrics"]["harmony_score"] = int(eval_res.get("harmony_score", rec["metrics"].get("harmony_score", 88)))
            if not rec.get("color_palette") or not isinstance(rec["color_palette"], list):
                rec["color_palette"] = [
                    listing_anchor.get("color") or "#222222",
                    "#4B5563",
                    "#D1D5DB"
                ] if listing_anchor else ["#1F2937", "#6B7280"]

            rec["aesthetic_evaluation"] = eval_res
            rec["active_rule_ids"] = list(eval_res.get("active_rule_ids") or [])
            rec["items"] = final_rec_items

        outfit_recommendations = outfit_recommendations[:requested_looks]

        used_closet_ids = set()
        used_descriptions = set()
        for rec in outfit_recommendations:
            for it in rec.get("items", []):
                if it.get("closet_item_id"):
                    used_closet_ids.add(it["closet_item_id"])
                if it.get("description"):
                    used_descriptions.add(it["description"].strip().lower())
                if it.get("title"):
                    used_descriptions.add(it["title"].strip().lower())
        filtered_suggestions = [
            s for s in closet_suggestions
            if s.get("id") in used_closet_ids
            or any(d in (s.get("title") or s.get("name") or "").lower() or (s.get("title") or s.get("name") or "").lower() in d for d in used_descriptions)
        ]
        found_ids = {s.get("id") for s in filtered_suggestions}
        for uid in used_closet_ids:
            if uid not in found_ids:
                extra = await repos.find_one(db.closet_items, {"id": uid, "user_id": user["id"]})
                if extra:
                    filtered_suggestions.append(_slim_item(extra))
                    found_ids.add(uid)
        if filtered_suggestions:
            closet_suggestions = filtered_suggestions

        if market_suggestions:
            filtered_market = [
                m for m in market_suggestions
                if any(d in (m.get("title") or m.get("name") or "").lower() or (m.get("title") or m.get("name") or "").lower() in d for d in used_descriptions)
            ]
            if filtered_market:
                market_suggestions = filtered_market

    # Synthesized fallback rationale if neither model succeeded
    if not rationale and (closet_suggestions or market_suggestions):
        anchor_names = ", ".join(a.get("title") or a.get("name") or "piece" for a in anchors)
        rationale = f"Curated outfit suggestions based on your {anchor_names} for {payload.occasion or 'everyday wear'}."

    def _sanitize(obj: Any) -> Any:
        try:
            from bson import ObjectId
            if isinstance(obj, ObjectId):
                return str(obj)
        except ImportError:
            pass
        if isinstance(obj, dict):
            return {k: _sanitize(v) for k, v in obj.items() if k != "_id"}
        if isinstance(obj, list):
            return [_sanitize(x) for x in obj]
        return obj

    # Proportional refund for Free users if fewer suggestions than charged were returned
    actual_looks = len(outfit_recommendations)
    if get_user_tier(user) == "free" and actual_looks < credit_cost:
        try:
            await refund_user_credits(
                db,
                user["id"],
                credit_cost - actual_looks,
                credit_type="free_daily_quota",
            )
        except Exception as ref_exc:  # noqa: BLE001
            logger.warning("Failed to refund shortfall credits for complete_outfit: %s", ref_exc)

    return _sanitize({
        "anchors": [_slim_item(a) for a in anchors],
        "closet_suggestions": closet_suggestions,
        "market_suggestions": market_suggestions,
        "rationale": rationale,
        "outfit_recommendations": outfit_recommendations,
        "do_dont": do_dont,
        "spoken_reply": spoken_reply,
        "has_embeddings": centroid is not None,
        "weather_summary": weather_summary_text,
        "credits_consumed": min(credit_cost, actual_looks),
    })


# ------------------------- Phase Q: Wardrobe Reconstructor -------------------------

_CATEGORY_WEIGHT_KG: dict[str, float] = {
    "outerwear": 0.9,
    "coat": 1.0,
    "jacket": 0.85,
    "suit": 0.8,
    "suits": 0.8,
    "full body": 0.65,
    "fullbody": 0.65,
    "dress": 0.55,
    "dresses": 0.55,
    "bottom": 0.55,
    "jeans": 0.65,
    "pants": 0.5,
    "skirt": 0.4,
    "shorts": 0.35,
    "footwear": 0.75,
    "shoes": 0.75,
    "top": 0.3,
    "accessories": 0.2,
    "accessory": 0.2,
    "underwear": 0.15,
}

_MATERIAL_CO2_PER_KG: dict[str, float] = {
    "cashmere": 24.0,
    "leather": 22.0,
    "suede": 20.0,
    "wool": 19.0,
    "silk": 15.0,
    "tweed": 14.0,
    "nylon": 12.5,
    "acrylic": 11.5,
    "spandex": 11.0,
    "faux leather": 10.5,
    "polyester": 9.5,
    "synthetic": 9.5,
    "fleece": 9.5,
    "rubber": 9.0,
    "velvet": 9.0,
    "chiffon": 8.5,
    "corduroy": 8.0,
    "denim": 7.5,
    "cotton": 7.0,
    "canvas": 6.5,
    "viscose": 6.0,
    "rayon": 6.0,
    "linen": 4.0,
}


def _parse_iso_utc(raw: Any) -> "datetime.datetime | None":
    import datetime

    if isinstance(raw, datetime.datetime):
        return raw if raw.tzinfo is not None else raw.replace(tzinfo=datetime.timezone.utc)
    if not isinstance(raw, str) or not raw.strip():
        return None
    try:
        dt = datetime.datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=datetime.timezone.utc)
    except ValueError:
        return None


def _estimate_item_co2_kg(item: dict[str, Any]) -> tuple[float, bool]:
    """Return (kg CO2e, is_explicit_dpp) using DPP first, then textile/category baselines."""
    import re

    dpp = item.get("dpp_data") or {}
    cfp = dpp.get("carbon_footprint")
    if isinstance(cfp, (int, float)):
        return max(0.0, float(cfp)), True
    if isinstance(cfp, str):
        match = re.search(r"([\d\.]+)", cfp)
        if match:
            return max(0.0, float(match.group(1))), True

    sub_cat = str(item.get("sub_category") or "").strip().lower()
    cat = str(item.get("category") or "").strip().lower()
    weight_kg = _CATEGORY_WEIGHT_KG.get(sub_cat) or _CATEGORY_WEIGHT_KG.get(cat) or 0.45

    fabric_list = item.get("fabric_materials")
    factor_sum = 0.0
    pct_sum = 0.0
    if isinstance(fabric_list, list):
        for entry in fabric_list:
            if not isinstance(entry, dict):
                continue
            mat_name = str(entry.get("name") or "").strip().lower()
            pct = float(entry.get("pct") or 0)
            if mat_name and pct > 0:
                factor = _MATERIAL_CO2_PER_KG.get(mat_name)
                if factor is None:
                    factor = next((v for k, v in _MATERIAL_CO2_PER_KG.items() if k in mat_name), 8.0)
                factor_sum += factor * pct
                pct_sum += pct

    if pct_sum > 0:
        avg_factor = factor_sum / pct_sum
    else:
        mat_raw = str(item.get("material") or "").strip().lower()
        avg_factor = next((v for k, v in _MATERIAL_CO2_PER_KG.items() if k in mat_raw), 8.0)

    return weight_kg * avg_factor, False


def _build_historical_cpw_trend(
    items: list[dict[str, Any]],
    now: "datetime.datetime",
) -> list[dict[str, Any]]:
    """Compute historical 6-month CPW trajectory strictly from stored timestamps & wear counts."""
    import datetime
    from dateutil.relativedelta import relativedelta

    default_start = now - relativedelta(months=6)
    parsed_items: list[dict[str, Any]] = []
    for item in items:
        created_dt = _parse_iso_utc(item.get("created_at")) or default_start
        last_worn_dt = _parse_iso_utc(item.get("last_worn_at"))
        history_dates: list[datetime.datetime] = []
        raw_hist = item.get("wear_history")
        if isinstance(raw_hist, list):
            for entry in raw_hist:
                ts_val = entry.get("worn_at") or entry.get("date") if isinstance(entry, dict) else entry
                dt = _parse_iso_utc(ts_val)
                if dt is not None:
                    history_dates.append(dt)
        parsed_items.append({
            "price": (item.get("price_cents") or 0) / 100.0,
            "wear_count": max(0, int(item.get("wear_count") or 0)),
            "created_dt": created_dt,
            "last_worn_dt": last_worn_dt,
            "history_dates": history_dates,
        })

    trend: list[dict[str, Any]] = []
    for i in range(5, -1, -1):
        target_month = now - relativedelta(months=i)
        month_label = target_month.strftime("%b")
        if i == 0:
            bucket_end = now
        else:
            next_month_start = (target_month.replace(day=1, hour=0, minute=0, second=0, microsecond=0) + relativedelta(months=1))
            bucket_end = next_month_start - datetime.timedelta(microseconds=1)

        cohort_price = 0.0
        cohort_wears = 0.0
        cohort_count = 0
        for p in parsed_items:
            if p["created_dt"] > bucket_end:
                continue
            cohort_count += 1
            cohort_price += p["price"]
            if p["history_dates"]:
                cohort_wears += sum(1 for dt in p["history_dates"] if dt <= bucket_end)
            elif i == 0:
                cohort_wears += p["wear_count"]
            elif p["wear_count"] > 0:
                end_dt = p["last_worn_dt"] or now
                if end_dt <= p["created_dt"]:
                    cohort_wears += p["wear_count"]
                elif bucket_end >= end_dt:
                    cohort_wears += p["wear_count"]
                else:
                    span_s = max(1.0, (end_dt - p["created_dt"]).total_seconds())
                    elapsed_s = max(0.0, (bucket_end - p["created_dt"]).total_seconds())
                    cohort_wears += p["wear_count"] * min(1.0, elapsed_s / span_s)

        cpw_val = (cohort_price / cohort_wears) if cohort_wears > 0 else cohort_price
        trend.append({
            "month": month_label,
            "cpw": round(cpw_val, 2),
            "item_count": cohort_count,
        })
    return trend


@router.get("/stats/sustainability")
async def get_sustainability_stats(
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    """Calculate sustainability metrics (F5) from real closet item data."""
    import datetime

    db = get_db()
    items_cursor = db.closet_items.find(
        {"user_id": user["id"], "archived": {"$ne": True}},
        {
            "_id": 0,
            "wear_count": 1,
            "from_receipt": 1,
            "dpp_data": 1,
            "price_cents": 1,
            "created_at": 1,
            "last_worn_at": 1,
            "wear_history": 1,
            "fabric_materials": 1,
            "material": 1,
            "category": 1,
            "sub_category": 1,
        },
    )
    items = [item async for item in items_cursor]

    total_items = len(items)
    worn_items = sum(1 for item in items if (item.get("wear_count") or 0) > 0)
    utilisation_pct = round((worn_items / total_items) * 100) if total_items > 0 else 0

    receipt_items = sum(1 for item in items if item.get("from_receipt", False))
    manual_items = total_items - receipt_items

    carbon_sum = 0.0
    dpp_carbon_sum = 0.0
    dpp_items_count = 0
    total_price = 0.0
    total_wears = 0
    for item in items:
        item_co2, is_dpp = _estimate_item_co2_kg(item)
        carbon_sum += item_co2
        if is_dpp:
            dpp_carbon_sum += item_co2
            dpp_items_count += 1

        price = item.get("price_cents")
        if price is not None:
            total_price += price / 100.0
        total_wears += (item.get("wear_count") or 0)

    current_cpw = (total_price / total_wears) if total_wears > 0 else total_price
    now = datetime.datetime.now(datetime.timezone.utc)
    cpw_trend = _build_historical_cpw_trend(items, now)

    return {
        "utilisation_pct": utilisation_pct,
        "cpw_trend": cpw_trend,
        "current_cpw": round(current_cpw, 2),
        "cpw_is_simulated": False,
        "intake_breakdown": {
            "receipt": receipt_items,
            "manual": manual_items,
        },
        "carbon_sum": round(carbon_sum, 1),
        "dpp_carbon_sum": round(dpp_carbon_sum, 1),
        "dpp_items_count": dpp_items_count,
        "carbon_is_estimated": total_items > dpp_items_count,
    }


