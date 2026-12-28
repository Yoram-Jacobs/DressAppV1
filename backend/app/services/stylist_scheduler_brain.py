"""AI Stylist Scheduler Brain Service (Phase Scheduler)."""
from __future__ import annotations

import logging
import re
import uuid
from datetime import datetime, timezone, timedelta
from typing import Any

from app.db.database import get_db
from app.services.gemini_stylist import gemini_stylist_service
from app.services.marketplace_search import suggest_for_query
from app.services import repos
from app.services.keyed_prompts import PROMPT_SCHEDULED_OUTFIT, KEY_SCHEDULED_OUTFIT

logger = logging.getLogger(__name__)


from app.services.garment_scoring import (
    SYNONYMS,
    _PROMPT_CLEAN_PREFIX_RE,
    _STOPWORDS_PROMPT,
    _stem_kw,
    norm_category,
    _GARMENT_CONCEPT_PATTERNS,
    _extract_item_text,
    _item_matches_concepts,
    _extract_clause_concepts,
    _NEG_PREFIX_RE,
    _PAIR_CONN_RE,
    _MANDATE_RE,
    _NO_MIX_DRESS_CODE_RE,
    _canonical_dress_code,
    _description_forbids_dress_code_mixing,
    resolve_scheduler_preferences,
    _extract_pairing_prohibitions,
    violates_description_pairing,
    _score_description_preferences,
    calculate_garment_style_score,
    matches_style_func,
    _effective_garment_role,
    matches_season_func,
    _norm_tag_token,
    _item_has_any_tag,
    item_has_any_tag,
    rotation_priority_label,
    compute_item_rotation_penalties,
    _description_mandates_short_sleeve,
    _build_hydrated_item,
)


async def get_recent_wardrobe_history(
    user_id: str,
    target_date_str: str | None = None,
    lookback_days: int = 14,
) -> tuple[dict[str, int], list[dict[str, Any]]]:
    """Retrieve items worn or scheduled in recent days to enforce genuine wardrobe rotation across multiple weeks.
    
    Returns:
        recency_map: dict of garment_id -> days_ago (0 = today/target date, 1 = yesterday, etc.)
        summary: list of recent item descriptors for LLM prompt context
    """
    db = get_db()
    if not target_date_str:
        target_date_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    try:
        ref_dt = datetime.strptime(str(target_date_str)[:10], "%Y-%m-%d").date()
    except Exception:
        ref_dt = datetime.now(timezone.utc).date()

    start_dt = ref_dt - timedelta(days=lookback_days)
    start_str = start_dt.strftime("%Y-%m-%d")

    recency_map: dict[str, int] = {}
    summary: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    # 1. Query daily proposals in the lookback window
    try:
        cursor = db.daily_proposals.find({
            "user_id": user_id,
            "date": {"$gte": start_str, "$lte": target_date_str},
        })
        if hasattr(cursor, "sort"):
            cursor = cursor.sort("date", -1)

        if hasattr(cursor, "__aiter__"):
            async for prop in cursor:
                p_date_str = prop.get("date") or ""
                try:
                    p_dt = datetime.strptime(str(p_date_str)[:10], "%Y-%m-%d").date()
                    days_ago = (ref_dt - p_dt).days
                except Exception:
                    days_ago = 1

                for it in (prop.get("items") or []):
                    cid = str(it.get("closet_item_id") or it.get("id") or "")
                    if not cid:
                        continue
                    if cid not in recency_map or days_ago < recency_map[cid]:
                        recency_map[cid] = days_ago
                    if cid not in seen_ids:
                        seen_ids.add(cid)
                        summary.append({
                            "id": cid,
                            "name": it.get("name") or it.get("title") or "Garment",
                            "role": it.get("role") or it.get("category") or "garment",
                            "days_ago": days_ago,
                            "date": p_date_str,
                        })
    except Exception as exc:
        logger.warning("Error fetching recent daily proposals history: %s", exc)

    # 2. Query logged outfits in recent days
    try:
        outfits_cursor = db.outfits.find({
            "user_id": user_id,
            "created_at": {"$gte": (datetime.now(timezone.utc) - timedelta(days=lookback_days)).isoformat()},
        })
        if hasattr(outfits_cursor, "sort"):
            outfits_cursor = outfits_cursor.sort("created_at", -1)

        if hasattr(outfits_cursor, "__aiter__"):
            async for outfit in outfits_cursor:
                o_date_str = (outfit.get("usage") or {}).get("date") or outfit.get("date_worn") or (outfit.get("created_at") or "")[:10]
                try:
                    o_dt = datetime.strptime(str(o_date_str)[:10], "%Y-%m-%d").date()
                    days_ago = (ref_dt - o_dt).days
                except Exception:
                    days_ago = 1

                for it in (outfit.get("garments") or outfit.get("items") or []):
                    cid = str(it.get("closet_item_id") or it.get("id") or "")
                    if not cid:
                        continue
                    if cid not in recency_map or days_ago < recency_map[cid]:
                        recency_map[cid] = days_ago
                    if cid not in seen_ids:
                        seen_ids.add(cid)
                        summary.append({
                            "id": cid,
                            "name": it.get("name") or it.get("title") or "Garment",
                            "role": it.get("role") or it.get("category") or "garment",
                            "days_ago": days_ago,
                            "date": o_date_str,
                        })
    except Exception as exc:
        logger.warning("Error fetching recent logged outfits history: %s", exc)

    # 3. Query closet items with last_worn_at or last_suggested_at in the lookback window
    try:
        items_cursor = db.closet_items.find({
            "user_id": user_id,
            "$or": [
                {"last_worn_at": {"$gte": start_str}},
                {"last_suggested_at": {"$gte": start_str}},
            ]
        }, {"id": 1, "title": 1, "name": 1, "category": 1, "last_worn_at": 1, "last_suggested_at": 1})
        if hasattr(items_cursor, "__aiter__"):
            async for c_item in items_cursor:
                cid = str(c_item.get("id") or "")
                if not cid:
                    continue
                latest_ts = c_item.get("last_worn_at") or c_item.get("last_suggested_at") or ""
                try:
                    c_dt = datetime.strptime(str(latest_ts)[:10], "%Y-%m-%d").date()
                    days_ago = (ref_dt - c_dt).days
                    if days_ago >= 0:
                        if cid not in recency_map or days_ago < recency_map[cid]:
                            recency_map[cid] = days_ago
                        if cid not in seen_ids:
                            seen_ids.add(cid)
                            summary.append({
                                "id": cid,
                                "name": c_item.get("title") or c_item.get("name") or "Garment",
                                "role": c_item.get("category") or "garment",
                                "days_ago": days_ago,
                                "date": str(latest_ts)[:10],
                            })
                except Exception:
                    pass
    except Exception as exc:
        logger.warning("Error checking closet item timestamps: %s", exc)

    return recency_map, summary


async def get_rotation_prioritized_closet(
    user_id: str,
    limit: int = 40,
    style_dress_for: str | None = None,
    weather: dict[str, Any] | None = None,
    filter_tags: list[str] | None = None,
    is_tags_filter: bool = False,
    occupation: str | None = None,
    respect_occupation: bool = False,
    user_gender: str | None = None,
    recent_item_ids: list[str] | set[str] | None = None,
    recent_item_weights: dict[str, int] | None = None,
    target_date: str | None = None,
    description: str | None = None,
    preloaded_items: list[dict[str, Any]] | None = None,
    calendar_events: list[dict[str, Any]] | None = None,
    user_profile: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Fetch closet items prioritized for rotation, matching tag restrictions and weather/season.

    Filters out duplicates (`is_duplicate=True`) and partitions items into category buckets.
    When `preloaded_items` is supplied (e.g. from ``StylingContext``), skips redundant DB reads.
    """
    if preloaded_items is not None:
        items = [
            {k: v for k, v in item.items() if k != "_id"}
            for item in preloaded_items
            if item.get("is_duplicate") is not True
        ]
    else:
        db = get_db()
        cursor = db.closet_items.find(
            {
                "user_id": user_id,
                "is_duplicate": {"$ne": True},
                "group_role": {"$ne": "member"},
            }
        )
        items = [doc async for doc in cursor]

        # Clean Mongo ObjectId
        for item in items:
            if "_id" in item:
                item.pop("_id")

        # Hydrate group members if they are part of a set
        from app.services.styling_context import hydrate_wardrobe_sets

        group_ids = [r["group_id"] for r in items if r.get("group_id")]
        members: list[dict[str, Any]] = []
        if group_ids:
            members_cursor = db.closet_items.find({
                "group_id": {"$in": group_ids},
                "group_role": "member",
                "is_duplicate": {"$ne": True},
            })
            members = [doc async for doc in members_cursor]
        items = hydrate_wardrobe_sets(items, members)

    # Auto-fetch recent wardrobe history if not explicitly provided
    if recent_item_weights is None and recent_item_ids is None:
        try:
            recent_item_weights, _ = await get_recent_wardrobe_history(
                user_id, target_date_str=target_date, lookback_days=5
            )
        except Exception as rh_err:
            logger.warning("Failed to auto-fetch recent wardrobe history: %s", rh_err)
            recent_item_weights = {}

    item_recency_map: dict[str, int] = dict(recent_item_weights or {})
    if recent_item_ids:
        for rid in recent_item_ids:
            s_rid = str(rid)
            if s_rid not in item_recency_map:
                item_recency_map[s_rid] = 0

    try:
        ref_date = datetime.strptime(str(target_date)[:10], "%Y-%m-%d").date() if target_date else datetime.now(timezone.utc).date()
    except Exception:
        ref_date = datetime.now(timezone.utc).date()

    # If is_tags_filter and filter_tags not passed, derive from style_dress_for
    if is_tags_filter and not filter_tags and style_dress_for:
        filter_tags = [t.strip() for t in style_dress_for.replace(";", ",").split(",") if t.strip()]

    # Check if there is at least one exact case-insensitive tag or synonym match in the user's closet
    has_exact_tag_match = False
    if style_dress_for:
        tokens = [t.strip().lower() for t in style_dress_for.replace(";", ",").split(",") if t.strip()]
        if not tokens:
            tokens = [style_dress_for.strip().lower()]
        syns = set()
        for tok in tokens:
            syns.add(tok)
            syns.update(SYNONYMS.get(tok, []))
        syns.add(style_dress_for.strip().lower())
        syns.update(SYNONYMS.get(style_dress_for.strip().lower(), []))
        for it in items:
            it_tags = [str(t).lower().strip() for t in (it.get("tags") or []) if t]
            it_custom = [str(t).lower().strip() for t in (it.get("custom_tags") or []) if t]
            if any(s in it_tags or s in it_custom or any(s in t for t in it_tags + it_custom) for s in syns):
                has_exact_tag_match = True
                break

    # Determine target season & thermal comfort assessment
    from app.services.thermal_comfort import (
        augment_accessories_for_weather,
        augment_tagged_outerwear_for_weather,
        augment_tagged_tops_for_layering,
        collect_suit_group_ids,
        is_explicit_rainwear,
        is_item_seasonally_allowed,
        is_open_summer_footwear,
        is_rainy_weather,
        is_weather_shell_outerwear,
        needs_warm_headwear,
        rainwear_priority_tier,
        requires_thermal_layering,
        score_item_thermal_preference,
    )
    from app.services.stylist_qa_engine import is_shorts_garment

    suit_group_ids = collect_suit_group_ids(items)

    ref_month = ref_date.month if "ref_date" in locals() and ref_date else datetime.now().month
    needs_layering, thermal_assessment = requires_thermal_layering(
        weather,
        occasion=style_dress_for or "",
        month=ref_month,
    )
    is_rain = is_rainy_weather(weather)
    target_season = thermal_assessment.target_season if thermal_assessment else None

    if not target_season:
        # Fallback to current calendar month
        now_month = ref_month
        if now_month in [6, 7, 8]:
            target_season = "summer"
        elif now_month in [9, 10, 11]:
            target_season = "autumn"
        elif now_month in [12, 1, 2]:
            target_season = "winter"
        else:
            target_season = "spring"

    from app.services.fashion_rules_rag import filter_gender_closet_items
    items = filter_gender_closet_items(items, user_gender)

    is_male = str(user_gender or "").lower().strip() in ("male", "man", "men", "גבר")

    # Rotation sort key: heavily penalize recent items, prioritize unworn/fewer wears, highest style & season score, date-salted rotation
    def sort_key(item: dict[str, Any]) -> tuple:
        cid = str(item.get("id") or item.get("_id") or "")

        recent_penalty, net_wear_penalty = compute_item_rotation_penalties(
            item,
            item_recency_map,
            ref_date,
        )

        style_score = calculate_garment_style_score(
            item, 
            style_dress_for, 
            is_tags_mode=is_tags_filter,
            occupation=occupation,
            respect_occupation=respect_occupation,
            user_gender=user_gender,
            description=description,
            suit_group_ids=suit_group_ids,
        )
        matches_season = matches_season_func(item, target_season)
        season_score = 15 if matches_season else 0

        thermal_penalty, thermal_fit_bonus = score_item_thermal_preference(
            item,
            _effective_garment_role(item),
            thermal_assessment,
            needs_layering=needs_layering,
            is_rain=is_rain,
            is_shorts=is_shorts_garment(item),
        )

        # Tiered style score for casual / everyday outfits:
        # In casual/daily mode without custom description rules, compress style score so rotation runs freely.
        is_general_casual = (
            not is_tags_filter
            and not (description and description.strip())
            and (not style_dress_for or style_dress_for.lower() in ("casual", "daily", "casual/daily dress", "everyday", "יומיומי"))
        )
        normalized_style = min(style_score, 20) if is_general_casual else style_score

        # Dynamic daily rotation hash (changes every single day to rotate ties across days)
        date_seed = str(target_date or ref_date.strftime("%Y-%m-%d"))
        rot_hash = abs(hash(f"{user_id}_{cid}_{style_dress_for or ''}_{date_seed}")) % 1000

        # Sort order:
        # 1. thermal_penalty: push thermally inappropriate garments (shorts in cool/cold, heavy coats in warm, sleeveless in cold) last
        # 2. recent_penalty: 0 for fresh items (FIRST!), 35-1000 for recent items (LAST!)
        # 3. net_wear_penalty: items with fewer/zero wears come first (scales past 10 wears)
        # 4. -(season_score + thermal_fit_bonus): season & thermal layering suitability bonus
        # 5. -normalized_style: style suitability
        # 6. rot_hash: deterministic daily pseudo-random rotation to rotate different items each day
        return (thermal_penalty, recent_penalty, net_wear_penalty, -season_score - thermal_fit_bonus, -normalized_style, rot_hash)

    # Partition items into anatomical role buckets using _effective_garment_role
    # so all coats, sweaters, hoodies, jackets, blazers, raincoats, windcoats go into 'outerwear'
    # and 'top' holds strictly true base shirts.
    buckets: dict[str, list[dict[str, Any]]] = {
        "top": [],
        "bottom": [],
        "shoes": [],
        "dress": [],
        "outerwear": [],
        "accessory": [],
    }

    for item in items:
        cat_key = _effective_garment_role(item)
        if cat_key not in buckets:
            cat_key = "accessory"
        buckets[cat_key].append(item)

    if is_male:
        buckets["dress"] = []

    # Zero-Exception Seasonal & Thermal Pre-Filtering (applied BEFORE tag filtering so out-of-season
    # tagged items like spring/summer capris or summer baseball caps never crowd out valid winter items!)
    is_winter_or_cold = (
        str(target_season or "").lower() == "winter"
        or (thermal_assessment is not None and not thermal_assessment.shorts_allowed)
    )
    for cat_key in list(buckets.keys()):
        season_clean = [
            it for it in buckets[cat_key]
            if is_item_seasonally_allowed(
                it,
                target_season,
                thermal_assessment,
                is_rain=is_rain,
                is_shorts=is_shorts_garment(it),
            )
        ]
        if cat_key in ("outerwear", "accessory", "dress") or season_clean:
            buckets[cat_key] = season_clean
        else:
            # Essential slot fallback ONLY if closet has zero season-matching items,
            # while STILL strictly forbidding shorts/capris or open sandals in winter/cold/rain.
            buckets[cat_key] = [
                it for it in buckets[cat_key]
                if not (is_winter_or_cold and is_shorts_garment(it))
                and not ((is_winter_or_cold or is_rain) and is_open_summer_footwear(it))
            ]

    seasonally_valid_tops = list(buckets["top"])

    # When in strict tag filtering mode:
    # 1. For categories where the user HAS tagged items, restrict strictly to tagged items!
    # 2. For outerwear with NO tagged items, preserve compatible outerwear when weather demands
    #    thermal layering or rain protection so users are never left in a bare T-shirt in cold/rain.
    # 3. For other non-essential categories (dress, accessory, or outerwear in warm dry weather) with NO
    #    tagged items, clear the bucket so unrequested pieces are NOT injected.
    # 4. For essential categories (top, bottom, shoes) with NO tagged items, allow untagged items as
    #    neutral full-body outfit complements.
    if is_tags_filter and filter_tags:
        for cat_key in list(buckets.keys()):
            cat_items = buckets[cat_key]
            tagged_items = [it for it in cat_items if _item_has_any_tag(it, filter_tags)]
            if tagged_items:
                if cat_key == "outerwear":
                    tagged_items = augment_tagged_outerwear_for_weather(
                        tagged_items,
                        cat_items,
                        thermal_assessment,
                        is_rain=is_rain,
                        recent_item_weights=item_recency_map,
                        ref_date=ref_date,
                    )
                elif cat_key == "accessory":
                    tagged_items = augment_accessories_for_weather(
                        tagged_items, cat_items, thermal_assessment, is_rain=is_rain
                    )
                buckets[cat_key] = tagged_items
            else:
                if cat_key == "outerwear" and needs_layering:
                    buckets[cat_key] = cat_items
                elif cat_key == "accessory":
                    buckets[cat_key] = augment_accessories_for_weather(
                        [], cat_items, thermal_assessment, is_rain=is_rain
                    )
                elif cat_key in ("outerwear", "dress"):
                    buckets[cat_key] = []
                else:
                    buckets[cat_key] = cat_items
        if seasonally_valid_tops:
            buckets["top"] = augment_tagged_tops_for_layering(
                buckets["top"],
                seasonally_valid_tops,
                has_outerwear=bool(buckets["outerwear"]),
                needs_layering=needs_layering,
            )

    # Zero-exception 13-language ritual & cultural axiom filtering (without location strings!)
    from app.services.fashion_rules_rag import is_mourning_or_funeral_context, retrieve_fashion_axioms
    from app.services.stylist_qa_engine import filter_candidate_closet_by_axioms

    event_context_str = " ".join(
        str(ev.get("summary") or ev.get("title") or "") + " " + str(ev.get("description") or "")
        for ev in (calendar_events or [])
        if isinstance(ev, dict)
    ).strip()
    ritual_context_text = " ".join(
        p for p in [style_dress_for or "", event_context_str, description or ""] if p
    ).strip()
    is_mourning_prompt = is_mourning_or_funeral_context(ritual_context_text)
    if ritual_context_text or weather or user_profile:
        cand_axioms = retrieve_fashion_axioms(
            user_profile=user_profile,
            weather=weather,
            occasion=f"{style_dress_for or ''} {event_context_str}".strip(),
            user_text=description,
            top_k=8,
        )
        neg_axioms = [ax for ax in cand_axioms if getattr(ax, "negative_constraint", None)]
        if neg_axioms:
            for cat_key in list(buckets.keys()):
                if buckets[cat_key]:
                    compliant_bucket, _purged = filter_candidate_closet_by_axioms(
                        buckets[cat_key],
                        neg_axioms,
                        user_profile=user_profile,
                        user_gender=user_gender,
                    )
                    if compliant_bucket or is_mourning_prompt or cat_key in ("outerwear", "accessory", "dress"):
                        buckets[cat_key] = compliant_bucket

    # Disqualify incompatible garments (style_score <= -50) when context/gender/occasion is specified
    for cat_key in list(buckets.keys()):
        valid_items = [
            it for it in buckets[cat_key]
            if calculate_garment_style_score(
                it,
                style_dress_for,
                is_tags_mode=is_tags_filter,
                occupation=occupation,
                respect_occupation=respect_occupation,
                user_gender=user_gender,
                description=description,
                suit_group_ids=suit_group_ids,
            ) > -50
        ]
        if valid_items:
            buckets[cat_key] = valid_items
        elif is_mourning_prompt or is_male:
            # Strictly do not pass forbidden garments (e.g. shorts/graphic tees to Shiva, dresses to men)
            buckets[cat_key] = []

    # Sort each bucket by rotation key
    rainwear_pool_count = sum(1 for it in buckets.get("outerwear", []) if is_explicit_rainwear(it))
    has_fresh_rainwear = any(
        is_explicit_rainwear(it) and sort_key(it)[1] < 250
        for it in buckets.get("outerwear", [])
    )

    def sort_key_bucket(item: dict[str, Any]) -> tuple:
        k = sort_key(item)
        if (
            is_rain
            and not has_fresh_rainwear
            and rainwear_pool_count <= 2
            and is_explicit_rainwear(item)
            and _effective_garment_role(item) == "outerwear"
        ):
            # Only when there is NO fresh raincoat in the pool and 1-2 explicit raincoats exist,
            # avoid burying them behind hoodies just because they were worn/suggested recently.
            capped_recent = 0 if k[1] <= 600 else min(k[1], 400)
            return (k[0], capped_recent, min(k[2], 160), k[3], k[4], k[5])
        return k

    for cat_key in buckets:
        buckets[cat_key].sort(key=sort_key_bucket)

    # When user forbids mixing dress codes (e.g. "never mix items with different dress codes")
    # and the top-ranked dress code's shoes are all recently worn while another dress code has
    # fresh shoes PLUS matching tops & bottoms, promote a cohesive cohort (tops, bottoms, shoes,
    # outerwear) from that fresh-shoe dress code so shoe rotation isn't trapped on a single pair.
    if (
        description
        and _description_forbids_dress_code_mixing(description)
        and buckets["shoes"]
        and buckets["top"]
        and buckets["bottom"]
    ):
        fresh_dcs: list[str] = []
        recent_only_dcs: set[str] = set()
        shoe_dcs_fresh: dict[str, bool] = {}
        for sh_it in buckets["shoes"]:
            sh_dc = _canonical_dress_code(sh_it)
            if not sh_dc:
                continue
            sh_rpen, _ = compute_item_rotation_penalties(sh_it, item_recency_map, ref_date)
            if sh_rpen < 250:
                shoe_dcs_fresh[sh_dc] = True
                if sh_dc not in fresh_dcs:
                    fresh_dcs.append(sh_dc)
            else:
                shoe_dcs_fresh.setdefault(sh_dc, False)
        for dc, is_fresh in shoe_dcs_fresh.items():
            if not is_fresh:
                recent_only_dcs.add(dc)
        dom_top_dc = _canonical_dress_code(buckets["top"][0])
        if dom_top_dc in recent_only_dcs:
            for dc in fresh_dcs:
                dc_tops = [it for it in buckets["top"] if _canonical_dress_code(it) == dc]
                dc_bots = [it for it in buckets["bottom"] if _canonical_dress_code(it) == dc]
                if not dc_tops or not dc_bots:
                    continue
                for cat_key, promote_n in (("top", 4), ("bottom", 4), ("shoes", 3), ("outerwear", 2)):
                    promoted = [it for it in buckets[cat_key] if _canonical_dress_code(it) == dc][:promote_n]
                    if promoted:
                        p_ids = {it["id"] for it in promoted if it.get("id")}
                        buckets[cat_key] = promoted + [it for it in buckets[cat_key] if it.get("id") not in p_ids]
                break

    # Ensure weather shells / explicit raincoats are NEVER crowded out of the outerwear bucket by 9+ hoodies
    if buckets["outerwear"] and (needs_layering or is_rain):
        shell_items = [it for it in buckets["outerwear"] if is_weather_shell_outerwear(it)]
        if is_rain:
            shell_items.sort(key=lambda it: (rainwear_priority_tier(it), sort_key_bucket(it)))
        reserved_shells = shell_items[:3]
        reserved_ids = {it["id"] for it in reserved_shells if it.get("id")}
        other_ow = [it for it in buckets["outerwear"] if it.get("id") not in reserved_ids]
        # Interleave reserved shells at front of outerwear bucket after top unworn mid-layers (or right at front in rain)
        if is_rain:
            buckets["outerwear"] = reserved_shells + other_ow
        else:
            buckets["outerwear"] = other_ow[:4] + reserved_shells + other_ow[4:]

    # Target distribution ratios (summing <= 1.0) & guaranteed minimum quotas
    need_outer_quota = bool(needs_layering and buckets["outerwear"])
    need_acc_quota = bool(buckets["accessory"])
    if is_tags_filter:
        acc_r = 0.08 if need_acc_quota else 0.0
        ow_r = 0.18 if need_outer_quota else (0.0 if not buckets["outerwear"] else 0.08)
        top_r = round(max(0.25, (1.0 - acc_r - ow_r - 0.18) * 0.5), 2)
        bot_r = round(max(0.25, 1.0 - acc_r - ow_r - 0.18 - top_r), 2)
        target_ratios = {
            "top": top_r,
            "bottom": bot_r,
            "shoes": 0.18,
            "dress": 0.0,
            "outerwear": ow_r,
            "accessory": acc_r,
        }
        min_quotas = {
            "top": 6 if buckets["top"] else 0,
            "bottom": 6 if buckets["bottom"] else 0,
            "shoes": 3 if buckets["shoes"] else 0,
            "dress": 0 if is_male else (1 if buckets["dress"] else 0),
            "outerwear": (min(len(buckets["outerwear"]), 5) if need_outer_quota else (1 if buckets["outerwear"] else 0)),
            "accessory": (
                (min(len(buckets["accessory"]), 4) if needs_warm_headwear(thermal_assessment, is_rain=is_rain) else 1)
                if buckets["accessory"] else 0
            ),
        }
    else:
        target_ratios = {
            "top": (0.28 if need_outer_quota else 0.36) if is_male else (0.26 if need_outer_quota else 0.32),
            "bottom": (0.28 if need_outer_quota else 0.36) if is_male else (0.26 if need_outer_quota else 0.32),
            "shoes": 0.18,
            "dress": 0.0 if is_male else 0.04,
            "outerwear": 0.18 if need_outer_quota else 0.04,
            "accessory": 0.08,
        }
        min_quotas = {
            "top": 4,
            "bottom": 4,
            "shoes": 4,
            "dress": 0 if is_male else 1,
            "outerwear": min(len(buckets["outerwear"]), 5) if need_outer_quota else 1,
            "accessory": (min(len(buckets["accessory"]), 4) if needs_warm_headwear(thermal_assessment, is_rain=is_rain) else 1) if buckets["accessory"] else 0,
        }

    # Selected items list
    selected_ids = set()
    result_items = []

    if limit is None:
        for cat_key in ["top", "bottom", "shoes", "outerwear", "accessory", "dress"]:
            for item in buckets[cat_key]:
                if item["id"] not in selected_ids:
                    selected_ids.add(item["id"])
                    result_items.append(item)
        return result_items

    quotas = {cat: max(min_quotas.get(cat, 0), int(limit * ratio)) for cat, ratio in target_ratios.items()}

    # First pass: guarantee essential minimum quotas across EVERY category (including outerwear & warm accessories)
    # before expanding flexible top/bottom counts so [:limit] never truncates accessories or outerwear!
    for cat_key in ["accessory", "outerwear", "shoes", "dress", "top", "bottom"]:
        mq = min(min_quotas.get(cat_key, 0), len(buckets[cat_key]))
        for item in buckets[cat_key][:mq]:
            if len(result_items) >= limit:
                break
            if item["id"] not in selected_ids:
                selected_ids.add(item["id"])
                result_items.append(item)

    # Second pass: fill up to full category quotas
    for cat_key, bucket in buckets.items():
        q = quotas[cat_key]
        for item in bucket[:q]:
            if len(result_items) >= limit:
                break
            if item["id"] not in selected_ids:
                selected_ids.add(item["id"])
                result_items.append(item)

    # Third pass: redistribute any remaining budget up to limit
    if len(result_items) < limit:
        for cat_key in ["top", "bottom", "shoes", "dress", "outerwear", "accessory"]:
            for item in buckets[cat_key]:
                if len(result_items) >= limit:
                    break
                if item["id"] not in selected_ids:
                    selected_ids.add(item["id"])
                    result_items.append(item)

    return result_items[:limit]



async def update_suggested_timestamps(closet_item_ids: list[str]) -> None:
    """Update last_suggested_at timestamp for list of closet item IDs."""
    if not closet_item_ids:
        return
    try:
        import inspect
        db = get_db()
        now = datetime.now(timezone.utc).isoformat()
        res = db.closet_items.update_many(
            {"id": {"$in": closet_item_ids}},
            {"$set": {"last_suggested_at": now}}
        )
        if inspect.isawaitable(res):
            await res
    except Exception as exc:
        logger.warning("Failed to update last_suggested_at timestamps: %s", exc)


async def check_event_similarities(
    user_id: str,
    proposals: list[dict[str, Any]],
    current_location: str | None,
    current_event: str | None
) -> None:
    """Check for similar outfits worn in previous event/location.

    If an outfit uses the same items as a previous outfit for a similar event type or location,
    appends the warning note:
    'This outfit was in use on @date and place @place for @Event'.
    """
    if not proposals:
        return
    db = get_db()
    cursor = db.outfits.find({"user_id": user_id})
    past_outfits = [doc async for doc in cursor]
    if not past_outfits:
        return

    # Normalize inputs for keyword matching
    loc_norm = (current_location or "").lower().strip()
    evt_norm = (current_event or "").lower().strip()

    for prop in proposals:
        prop_item_ids = {
            str(item["closet_item_id"]).strip()
            for item in prop.get("items", [])
            if item.get("closet_item_id") and isinstance(item.get("closet_item_id"), (str, int))
        }
        if not prop_item_ids:
            continue

        for past in past_outfits:
            past_item_ids = {
                str(item["closet_item_id"]).strip()
                for item in past.get("garments", [])
                if item.get("closet_item_id") and isinstance(item.get("closet_item_id"), (str, int))
            }
            # Overlap threshold: if they share 80%+ of their garments
            shared = prop_item_ids & past_item_ids
            total_unique = prop_item_ids | past_item_ids
            if not total_unique:
                continue

            similarity = len(shared) / len(total_unique)
            if similarity >= 0.8:
                # Check if it was for a similar location or event type
                past_usage = past.get("usage") or {}
                past_loc = (past_usage.get("location") or "").lower().strip()
                past_evt = (past.get("prompt") or past_usage.get("event_name") or "").lower().strip()

                is_similar = False
                if loc_norm and past_loc and (loc_norm in past_loc or past_loc in loc_norm):
                    is_similar = True
                if evt_norm and past_evt and (evt_norm in past_evt or past_evt in evt_norm):
                    is_similar = True

                if is_similar:
                    p_date = past_usage.get("date") or "unknown date"
                    p_place = past_usage.get("location") or "unknown place"
                    p_evt = past_usage.get("event_name") or past.get("prompt") or "Event"
                    note = f"This outfit was in use on {p_date} and place {p_place} for {p_evt}."
                    # Append note to the proposal why / rationale
                    why = prop.get("why") or ""
                    if note not in why:
                        prop["why"] = (why + f" Note: {note}").strip()



def _ensure_complete_outfit(
    prop: dict[str, Any],
    raw_closet: list[dict[str, Any]],
    *,
    weather: dict[str, Any] | None = None,
    style_dress_for: str | None = None,
    user_description: str | None = None,
    lang: str = "en",
    occupation: str | None = None,
    respect_occupation: bool = False,
    month: int | None = None,
    location: str | None = None,
    filter_tags: list[str] | None = None,
    recent_item_weights: dict[str, int] | None = None,
    target_date: str | None = None,
    past_item_ids: set[str] | None = None,
) -> None:
    """Ensure proposal contains valid, non-duplicated items with correct roles, thermal protection, and anatomical order."""
    raw_by_id = {c["id"]: c for c in raw_closet if c.get("id")}
    items = prop.get("items") or []
    original_items_by_id: dict[str, dict[str, Any]] = {
        str(it.get("closet_item_id") or "").strip(): dict(it)
        for it in items
        if isinstance(it, dict) and str(it.get("closet_item_id") or "").strip()
    }

    # 1. Sanitize and correct roles of LLM-returned items based on actual closet category.
    #    Enforce BOTH ID-level deduplication AND role-level deduplication (max one item per
    #    anatomical role). This prevents the LLM from slipping two footwear items into the
    #    proposal instead of a shoe + a bottom.
    from app.services.stylist_qa_engine import is_shorts_garment
    from app.services.thermal_comfort import (
        fullbody_requires_base_layer as _early_fb_needs_base,
        is_item_seasonally_allowed as _early_seasonally_ok,
        is_midlayer_outerwear as _early_is_midlayer,
        is_rainy_weather as _early_is_rainy,
        needs_outer_shell as _early_needs_shell,
        requires_thermal_layering as _early_req_layering,
    )

    _early_needs, _early_assess = _early_req_layering(weather, occasion=style_dress_for or "", month=month)
    _early_rain = _early_is_rainy(weather)
    _early_target_season = _early_assess.target_season if _early_assess else None
    max_outerwear = 2 if (_early_needs and _early_needs_shell(_early_assess, is_rain=_early_rain)) else 1
    accepted_ow: list[dict[str, Any]] = []
    early_dropped_seasonal = False

    sanitized_items = []
    seen_ids: set[str] = set()
    seen_roles: set[str] = set()  # Enforce one item per anatomical role
    SINGLETON_ROLES = {"top", "bottom", "shoes", "dress"}  # roles limited to 1

    for it in items:
        cid = it.get("closet_item_id")
        if isinstance(cid, list):
            cid = cid[0] if cid else None
        if isinstance(cid, dict):
            cid = cid.get("id") or cid.get("closet_item_id")
        if not isinstance(cid, str):
            continue
        cid = cid.strip()
        if not cid:
            continue
        if cid not in raw_by_id and len(cid) >= 4:
            prefix_match = next((k for k in raw_by_id if k.startswith(cid)), None)
            if prefix_match:
                cid = prefix_match
        it["closet_item_id"] = cid
        if cid not in raw_by_id:
            continue
        if cid in seen_ids:
            continue

        c_item = raw_by_id[cid]
        true_role = _effective_garment_role(c_item)

        if _early_assess is not None and not _early_seasonally_ok(
            c_item,
            _early_target_season,
            _early_assess,
            is_rain=_early_rain,
            is_shorts=is_shorts_garment(c_item, role=true_role),
        ):
            logger.info(
                "Dropping seasonally/thermally disallowed item %s (%s) from role '%s' (target_season=%s)",
                cid,
                c_item.get("title"),
                true_role,
                _early_target_season,
            )
            early_dropped_seasonal = True
            continue

        if true_role == "outerwear":
            if len(accepted_ow) >= max_outerwear or (
                accepted_ow and _early_is_midlayer(accepted_ow[0]) == _early_is_midlayer(c_item)
            ):
                logger.info(
                    "Dropping redundant outerwear (item %s) — max_outerwear=%d or duplicate layer kind",
                    cid,
                    max_outerwear,
                )
                continue
            accepted_ow.append(c_item)

        # Drop duplicate role for singleton roles (e.g. second pair of shoes when
        # a shoe is already present — the hydration step will supply the missing bottom)
        if true_role in SINGLETON_ROLES and true_role in seen_roles:
            logger.info(
                "Dropping duplicate role '%s' (item %s) from outfit — role already filled",
                true_role, cid
            )
            continue
        seen_ids.add(cid)
        seen_roles.add(true_role)

        # Background-free image selection: clean_image_url > reconstructed > cutout > thumbnail > image_url
        clean_img = (
            c_item.get("clean_image_url")
            or c_item.get("reconstructed_image_url")
            or c_item.get("cutout_url")
            or c_item.get("segmented_image_url")
            or c_item.get("image_url")
            or c_item.get("thumbnail_data_url")
        )

        sanitized_items.append({
            "id": cid,
            "closet_item_id": cid,
            "role": true_role,
            "category": c_item.get("category") or true_role.title(),
            "sub_category": c_item.get("sub_category") or c_item.get("item_type") or "",
            "description": it.get("description") or c_item.get("title") or c_item.get("name") or true_role.title(),
            "title": c_item.get("title") or c_item.get("name") or it.get("description") or true_role.title(),
            "name": c_item.get("name") or c_item.get("title") or it.get("description") or true_role.title(),
            "color": c_item.get("color") or (c_item.get("colors") and c_item.get("colors")[0] and (c_item["colors"][0].get("name") if isinstance(c_item["colors"][0], dict) else c_item["colors"][0])) or "",
            "clean_image_url": clean_img,
            "image_url": clean_img,
            "thumbnail_data_url": c_item.get("thumbnail_data_url") or clean_img,
        })

    # 1b. Check for clashing accessories (e.g. formal necktie / bowtie on casual T-shirt, tank top, shorts, etc.)
    final_sanitized = []
    outfit_has_formal_shirt = any(
        it["role"] in ("top", "outerwear", "dress") and (
            any(w in str(it.get("title", "")).lower() for w in ("button", "dress shirt", "collared", "blazer", "suit", "חולצה מכופתרת", "בלייזר", "חליפה"))
            or str(raw_by_id.get(it.get("closet_item_id", ""), {}).get("dress_code", "")).lower() in ("business", "formal")
        )
        for it in sanitized_items
    )
    for it in sanitized_items:
        if it["role"] == "accessory":
            desc = (str(it.get("title", "")) + " " + str(it.get("description", "")) + " " + str(it.get("sub_category", ""))).lower()
            is_formal_neckwear = any(w in desc for w in ("necktie", "silk tie", "polka dot", "עניבה", "עניבת")) or desc.strip() == "tie"
            if is_formal_neckwear and not outfit_has_formal_shirt:
                logger.info("Dropping formal neckwear %s from casual outfit lacking formal collared shirt / blazer", it.get("closet_item_id"))
                continue
        final_sanitized.append(it)
    sanitized_items = final_sanitized

    # 2. Check roles present:
    # - ALL outerwear (coats, sweaters, hoodies, raincoats, windcoats, jackets, blazers, leather/moto jackets)
    #   has role='outerwear' and strictly requires a true base shirt (role='top') underneath.
    # - Full-body garments (abaya, galabiya, kurta dress, kaftan, thobe, or winter/cool non-wool dresses)
    #   also require a base shirt / thermal layer (role='top') underneath unless made from wool/insulating fabric.
    roles_present = {it["role"] for it in sanitized_items}
    has_dress = "dress" in roles_present
    dress_docs = [
        raw_by_id[it["closet_item_id"]]
        for it in sanitized_items
        if it["role"] == "dress" and it.get("closet_item_id") in raw_by_id
    ]
    dress_needs_base = any(
        _early_fb_needs_base(d_doc, _early_assess, is_rain=_early_rain)
        for d_doc in dress_docs
    )
    needs_base_top = (not has_dress) or ("outerwear" in roles_present) or dress_needs_base
    has_top = ("top" in roles_present) or (not needs_base_top)
    has_bottom = "bottom" in roles_present or has_dress
    has_shoes = "shoes" in roles_present

    # Group available closet items by effective anatomical role (routing sweaters/hoodies to 'outerwear')
    closet_by_role: dict[str, list[dict[str, Any]]] = {}
    for c_item in raw_closet:
        role = _effective_garment_role(c_item)
        closet_by_role.setdefault(role, []).append(c_item)

    def _filter_hydration_pool(pool: list[dict[str, Any]], role_name: str) -> list[dict[str, Any]]:
        avail = [c for c in pool if c.get("id") and c["id"] not in seen_ids]
        if _early_assess is not None:
            avail = [
                c for c in avail
                if _early_seasonally_ok(
                    c,
                    _early_target_season,
                    _early_assess,
                    is_rain=_early_rain,
                    is_shorts=is_shorts_garment(c, role=role_name),
                )
            ]
        scored = [
            c for c in avail
            if calculate_garment_style_score(
                c,
                style_dress_for,
                occupation=occupation,
                respect_occupation=respect_occupation,
                description=user_description,
            ) > -50
        ]
        if scored:
            avail = scored
        if user_description and avail:
            compat = [
                c for c in avail
                if not violates_description_pairing(sanitized_items + [c], user_description, raw_by_id)
            ]
            if compat:
                avail = compat
        return avail

    missing_notes = []

    # Hydrate Base Top ('top') whenever required (separates, any outerwear, or non-wool abaya/galabiya/kurta/winter dress)
    if not has_top:
        available_tops = _filter_hydration_pool(closet_by_role.get("top", []), "top")
        if available_tops:
            t_item = available_tops[0]
            seen_ids.add(t_item["id"])
            sanitized_items.append(_build_hydrated_item(t_item, "top"))
            roles_present.add("top")
            logger.info("Hydrated missing base top %s (%s) into proposal", t_item["id"], t_item.get("title"))
            has_top = True
            early_dropped_seasonal = True
        else:
            missing_notes.append("top/shirt")

    # Hydrate Bottom if missing (and no dress)
    if not has_bottom:
        available_bottoms = _filter_hydration_pool(closet_by_role.get("bottom", []), "bottom")
        if available_bottoms:
            b_item = available_bottoms[0]
            seen_ids.add(b_item["id"])
            sanitized_items.append(_build_hydrated_item(b_item, "bottom"))
            roles_present.add("bottom")
            logger.info("Hydrated missing bottom %s (%s) into proposal", b_item["id"], b_item.get("title"))
            has_bottom = True
            early_dropped_seasonal = True
        else:
            missing_notes.append("pants/shorts")

    # Hydrate Shoes if missing
    if not has_shoes:
        available_shoes = _filter_hydration_pool(closet_by_role.get("shoes", []), "shoes")
        if available_shoes:
            sh_item = available_shoes[0]
            seen_ids.add(sh_item["id"])
            sanitized_items.append(_build_hydrated_item(sh_item, "shoes"))
            roles_present.add("shoes")
            logger.info("Hydrated missing shoes %s (%s) into proposal", sh_item["id"], sh_item.get("title"))
            has_shoes = True
            early_dropped_seasonal = True
        else:
            missing_notes.append("shoes")

    # 2b. Formality, Occupation & Thermal Layering / Rain Protection Guardrail:
    # - In casual / physical / active_onthego modes, strip formal 3-piece suit waistcoats or tailored suit items
    #   mistakenly picked as casual outerwear.
    # - In cool/cold (effective <= 17.9°C) or rainy weather, never accept a sleeveless vest/waistcoat as
    #   warm or rain-protective outerwear, and never leave a bare short-sleeve T-shirt without sleeved outerwear
    #   or a warm sweater/sweatshirt layer.
    from app.services.thermal_comfort import (
        collect_suit_group_ids,
        is_explicit_rainwear,
        is_headwear,
        is_heavy_coat_garment,
        is_midlayer_outerwear,
        is_non_warm_headwear,
        is_protective_sleeved_outerwear,
        is_rain_appropriate_outerwear,
        is_rainy_weather,
        is_sleeveless_garment,
        is_sleeveless_or_short_tee,
        is_suit_waistcoat,
        is_summer_headwear,
        is_sweat_or_knit_layer,
        is_vest_or_waistcoat,
        is_warm_headwear,
        is_warm_or_long_sleeve_top,
        is_weather_shell_outerwear,
        is_winter_eligible_headwear,
        needs_outer_shell,
        needs_warm_headwear,
        pick_complementary_layer,
        rainwear_priority_tier,
        requires_thermal_layering,
    )

    suit_group_ids = collect_suit_group_ids(raw_closet)
    occ_low = str(occupation or "").strip().lower()
    is_physical_occ = bool(
        respect_occupation
        and occ_low
        and any(
            w in occ_low
            for w in (
                "active_onthego", "onthego", "on-the-go", "active_work", "physical", "manual",
                "electrician", "construction", "builder", "plumber", "contractor",
                "carpenter", "technician", "mechanic", "welder", "handyman",
                "חשמלאי", "בנאי", "טכנאי", "קבלן", "נגר", "עבודה פיזית",
            )
        )
    )
    style_low = (style_dress_for or "").strip().lower()
    is_formal_style = any(
        w in style_low
        for w in (
            "business", "formal", "suit", "wedding", "cocktail", "black tie",
            "executive", "corporate", "lawyer", "אלגנט", "חליפה", "עסקי", "חתונה",
        )
    )

    needs_layering, thermal_assessment = requires_thermal_layering(
        weather, occasion=style_dress_for or "", month=month
    )
    is_rain = is_rainy_weather(weather)
    items_mutated = early_dropped_seasonal

    # Validate any existing outerwear item(s) first
    top_idx = next((idx for idx, it in enumerate(sanitized_items) if it.get("role") == "top"), None)
    top_doc = raw_by_id.get(sanitized_items[top_idx].get("closet_item_id")) if top_idx is not None else None
    top_is_bare_short = bool(top_doc and is_sleeveless_or_short_tee(top_doc))

    filtered_sanitized: list[dict[str, Any]] = []
    for it in sanitized_items:
        if it.get("role") == "outerwear":
            ow_doc = raw_by_id.get(it.get("closet_item_id"))
            if ow_doc:
                score_ok = calculate_garment_style_score(
                    ow_doc,
                    style_dress_for,
                    occupation=occupation,
                    respect_occupation=respect_occupation,
                    suit_group_ids=suit_group_ids,
                )
                is_suit_v = is_suit_waistcoat(ow_doc, raw_closet, suit_group_ids=suit_group_ids)
                is_vest = is_vest_or_waistcoat(ow_doc)
                if score_ok <= -50 or (is_suit_v and (not is_formal_style or is_physical_occ)):
                    logger.info("Stripping inappropriate formal/suit outerwear %s (%s)", ow_doc.get("id"), ow_doc.get("title"))
                    seen_ids.discard(ow_doc["id"])
                    roles_present.discard("outerwear")
                    items_mutated = True
                    continue
                if needs_layering and (is_rain or top_is_bare_short or is_suit_v) and is_vest:
                    logger.info("Stripping non-warming/sleeveless vest %s (%s) in cool/rainy outfit", ow_doc.get("id"), ow_doc.get("title"))
                    seen_ids.discard(ow_doc["id"])
                    roles_present.discard("outerwear")
                    items_mutated = True
                    continue
        filtered_sanitized.append(it)
    sanitized_items = filtered_sanitized
    roles_present = {it["role"] for it in sanitized_items}
    top_idx = next((idx for idx, it in enumerate(sanitized_items) if it.get("role") == "top"), None)
    top_doc = raw_by_id.get(sanitized_items[top_idx].get("closet_item_id")) if top_idx is not None else None
    top_is_bare_short = bool(top_doc and is_sleeveless_or_short_tee(top_doc))

    if needs_layering and thermal_assessment is not None:
        has_outerwear = "outerwear" in roles_present
        top_is_sweater_or_knit = bool(top_doc and is_sweat_or_knit_layer(top_doc))

        need_outerwear_slot = not has_outerwear and (
            is_rain
            or thermal_assessment.band == "cold_full"
            or has_dress
            or top_is_bare_short
            or not top_is_sweater_or_knit
        )
        if need_outerwear_slot:
            ow_candidates = [
                c for c in closet_by_role.get("outerwear", [])
                if c.get("id") and c["id"] not in seen_ids
                and _early_seasonally_ok(
                    c,
                    _early_target_season,
                    thermal_assessment,
                    is_rain=is_rain,
                    is_shorts=False,
                )
                and calculate_garment_style_score(
                    c,
                    style_dress_for,
                    occupation=occupation,
                    respect_occupation=respect_occupation,
                    suit_group_ids=suit_group_ids,
                ) > -50
                and not is_suit_waistcoat(c, raw_closet, suit_group_ids=suit_group_ids)
                and (not (is_rain or top_is_bare_short) or is_protective_sleeved_outerwear(c))
            ]
            if user_description:
                compat_ow = [
                    c for c in ow_candidates
                    if not violates_description_pairing(sanitized_items + [c], user_description, raw_by_id)
                ]
                if compat_ow:
                    ow_candidates = compat_ow
                elif _description_forbids_dress_code_mixing(user_description):
                    from collections import Counter

                    existing_dcs = [
                        _canonical_dress_code({**raw_by_id.get(str(it.get("closet_item_id") or ""), {}), **it})
                        for it in sanitized_items
                    ]
                    dc_counts = Counter(dc for dc in existing_dcs if dc)
                    dom_dc = dc_counts.most_common(1)[0][0] if dc_counts else ""
                    if dom_dc:
                        dom_ow = [c for c in ow_candidates if _canonical_dress_code(c) == dom_dc]
                        if dom_ow:
                            ow_candidates = dom_ow
            if not thermal_assessment.heavy_coat_allowed:
                light_ow = [c for c in ow_candidates if not is_heavy_coat_garment(c)]
                chilly_morning_coat_ok = bool(
                    thermal_assessment.commute_temp_c is not None
                    and thermal_assessment.commute_temp_c <= 13.0
                )
                if light_ow or (not is_rain and not chilly_morning_coat_ok):
                    ow_candidates = light_ow
            if ow_candidates:
                def _ow_sort_key(c: dict[str, Any]) -> tuple:
                    r_pen, w_pen = compute_item_rotation_penalties(
                        c, recent_item_weights, target_date, past_item_ids=past_item_ids
                    )
                    # Do not pin a recently-worn raincoat over fresh unworn rain/wind shells
                    recent_block = 1 if r_pen >= 250 else 0
                    r_tier = rainwear_priority_tier(c) if is_rain else 0
                    return (
                        recent_block,
                        r_tier,
                        0 if is_protective_sleeved_outerwear(c) else 1,
                        r_pen,
                        w_pen,
                        -calculate_garment_style_score(
                            c,
                            style_dress_for,
                            occupation=occupation,
                            respect_occupation=respect_occupation,
                            description=user_description,
                            suit_group_ids=suit_group_ids,
                        ),
                    )
                ow_candidates.sort(key=_ow_sort_key)

            if ow_candidates:
                ow_item = ow_candidates[0]
                seen_ids.add(ow_item["id"])
                sanitized_items.append(_build_hydrated_item(ow_item, "outerwear"))
                roles_present.add("outerwear")
                has_outerwear = True
                items_mutated = True
                logger.info("Hydrated weather-required outerwear %s (%s) into proposal", ow_item["id"], ow_item.get("title"))

        # If no outerwear exists in closet and chosen top is still a bare short-sleeve/sleeveless tee,
        # upgrade to a warm sweater/sweatshirt/hoodie/long-sleeve top (unless short sleeves are explicitly mandated).
        if not has_outerwear and top_idx is not None and top_doc is not None and top_is_bare_short:
            short_mandated = _description_mandates_short_sleeve(user_description) and not is_sleeveless_garment(top_doc)
            if not short_mandated:
                warm_tops = [
                    c for c in closet_by_role.get("top", [])
                    if c.get("id") and c["id"] not in seen_ids and is_warm_or_long_sleeve_top(c)
                    and calculate_garment_style_score(
                        c,
                        style_dress_for,
                        occupation=occupation,
                        respect_occupation=respect_occupation,
                        suit_group_ids=suit_group_ids,
                    ) > -50
                ]
                if user_description:
                    compat_warm = []
                    for wt in warm_tops:
                        trial = list(sanitized_items)
                        trial[top_idx] = wt
                        if not violates_description_pairing(trial, user_description, raw_by_id):
                            compat_warm.append(wt)
                    if compat_warm:
                        warm_tops = compat_warm
                warm_tops.sort(
                    key=lambda c: (
                        0 if is_sweat_or_knit_layer(c) else 1,
                        *compute_item_rotation_penalties(
                            c, recent_item_weights, target_date, past_item_ids=past_item_ids
                        ),
                    )
                )
                if warm_tops:
                    warm_item = warm_tops[0]
                    seen_ids.add(warm_item["id"])
                    sanitized_items[top_idx] = _build_hydrated_item(warm_item, "top")
                    items_mutated = True
                    logger.info(
                        "Upgraded bare short-sleeve top %s to warm top %s (%s) for cool/rainy weather",
                        top_doc.get("id"), warm_item["id"], warm_item.get("title"),
                    )

        # Second outerwear layer hydration (mid-layer + outer shell in rain / cold)
        cur_top_idx = next((idx for idx, it in enumerate(sanitized_items) if it.get("role") == "top"), None)
        cur_top_doc = raw_by_id.get(sanitized_items[cur_top_idx].get("closet_item_id")) if cur_top_idx is not None else None
        ow_docs = [
            raw_by_id[it["closet_item_id"]]
            for it in sanitized_items
            if it.get("role") == "outerwear" and it.get("closet_item_id") in raw_by_id
        ]
        layer_cands = [
            c for c in closet_by_role.get("outerwear", [])
            if c.get("id") and c["id"] not in seen_ids
            and _early_seasonally_ok(
                c,
                _early_target_season,
                thermal_assessment,
                is_rain=is_rain,
                is_shorts=False,
            )
            and calculate_garment_style_score(
                c,
                style_dress_for,
                occupation=occupation,
                respect_occupation=respect_occupation,
                suit_group_ids=suit_group_ids,
            ) > -50
            and not is_suit_waistcoat(c, raw_closet, suit_group_ids=suit_group_ids)
        ]
        if user_description:
            layer_cands = [
                c for c in layer_cands
                if not violates_description_pairing(sanitized_items + [c], user_description, raw_by_id)
            ]

        # On a rainy day, if the sole selected outerwear is a generic non-rain outer shell (not a mid-layer
        # and not an explicit raincoat), upgrade it to an explicit raincoat when one is eligible.
        if is_rain and len(ow_docs) == 1 and not is_midlayer_outerwear(ow_docs[0]) and not is_explicit_rainwear(ow_docs[0]):
            ow_item_idx = next((idx for idx, it in enumerate(sanitized_items) if it.get("role") == "outerwear"), None)
            base_sans_ow = [it for idx, it in enumerate(sanitized_items) if idx != ow_item_idx]
            explicit_rains = [
                c for c in closet_by_role.get("outerwear", [])
                if c.get("id") and c["id"] not in seen_ids
                and is_explicit_rainwear(c)
                and _early_seasonally_ok(c, _early_target_season, thermal_assessment, is_rain=True, is_shorts=False)
                and calculate_garment_style_score(
                    c, style_dress_for, occupation=occupation, respect_occupation=respect_occupation, suit_group_ids=suit_group_ids
                ) > -50
                and (not user_description or not violates_description_pairing(base_sans_ow + [c], user_description, raw_by_id))
            ]
            if explicit_rains and ow_item_idx is not None:
                def _rain_upgrade_key(c: dict[str, Any]) -> tuple:
                    r_pen, w_pen = compute_item_rotation_penalties(
                        c, recent_item_weights, target_date, past_item_ids=past_item_ids
                    )
                    return (1 if r_pen >= 250 else 0, r_pen, w_pen)
                explicit_rains.sort(key=_rain_upgrade_key)
                # Only force-upgrade to a raincoat if at least one raincoat wasn't worn in the last 3 days
                # (prevents repeating the exact same raincoat 6 days in a row!)
                chosen_rain = explicit_rains[0]
                chosen_r_pen, _ = compute_item_rotation_penalties(
                    chosen_rain, recent_item_weights, target_date, past_item_ids=past_item_ids
                )
                cur_ow_doc = raw_by_id.get(sanitized_items[ow_item_idx].get("closet_item_id"))
                cur_is_weather_shell = bool(cur_ow_doc and is_weather_shell_outerwear(cur_ow_doc))
                if not (chosen_r_pen >= 250 and cur_is_weather_shell):
                    old_ow_id = sanitized_items[ow_item_idx].get("closet_item_id")
                    if old_ow_id:
                        seen_ids.discard(old_ow_id)
                    seen_ids.add(chosen_rain["id"])
                    sanitized_items[ow_item_idx] = _build_hydrated_item(chosen_rain, "outerwear")
                    ow_docs = [chosen_rain]
                    layer_cands = [c for c in layer_cands if c.get("id") != chosen_rain["id"]]
                    items_mutated = True
                    logger.info("Upgraded non-rain shell %s to explicit raincoat %s (%s)", old_ow_id, chosen_rain["id"], chosen_rain.get("title"))

        extra = pick_complementary_layer(
            ow_docs,
            cur_top_doc,
            layer_cands,
            thermal_assessment,
            is_rain=is_rain,
            recent_item_weights=recent_item_weights,
            ref_date=target_date,
            past_item_ids=past_item_ids,
        )
        if extra:
            seen_ids.add(extra["id"])
            sanitized_items.append(_build_hydrated_item(extra, "outerwear"))
            items_mutated = True
            logger.info("Hydrated complementary outerwear layer %s (%s)", extra["id"], extra.get("title"))

    # Seasonal headwear guardrail: prefer warm hats in cold/rain, drop warm hats on hot summer days
    if thermal_assessment is not None:
        if needs_warm_headwear(thermal_assessment, is_rain=is_rain):
            base_for_hat = [
                it for it in sanitized_items
                if not (
                    it.get("role") in ("accessory", "headwear")
                    and raw_by_id.get(it.get("closet_item_id"))
                    and is_non_warm_headwear(raw_by_id[it["closet_item_id"]])
                )
            ]
            warm_cands = [
                c for c in closet_by_role.get("accessory", [])
                if c.get("id") and c["id"] not in seen_ids
                and is_winter_eligible_headwear(c)
                and calculate_garment_style_score(
                    c,
                    style_dress_for,
                    occupation=occupation,
                    respect_occupation=respect_occupation,
                    suit_group_ids=suit_group_ids,
                ) > -50
                and not (user_description and violates_description_pairing(base_for_hat + [c], user_description, raw_by_id))
            ]
            has_patterned_piece = any(
                str((raw_by_id.get(it.get("closet_item_id")) or {}).get("pattern") or it.get("pattern") or "").lower().strip()
                not in ("", "solid", "none")
                for it in base_for_hat
            )
            if warm_cands:
                warm_cands.sort(
                    key=lambda c: (
                        0 if (not has_patterned_piece or str(c.get("pattern") or "").lower().strip() in ("", "solid", "none")) else 1,
                        *compute_item_rotation_penalties(
                            c, recent_item_weights, target_date, past_item_ids=past_item_ids
                        ),
                    )
                )
            replaced_cap = False
            rebuilt_items: list[dict[str, Any]] = []
            for it in sanitized_items:
                if not replaced_cap and it.get("role") in ("accessory", "headwear") and warm_cands:
                    acc_doc = raw_by_id.get(it.get("closet_item_id"))
                    if acc_doc and is_non_warm_headwear(acc_doc):
                        seen_ids.discard(acc_doc["id"])
                        chosen_warm = warm_cands[0]
                        seen_ids.add(chosen_warm["id"])
                        rebuilt_items.append(_build_hydrated_item(chosen_warm, "accessory"))
                        replaced_cap = True
                        items_mutated = True
                        continue
                rebuilt_items.append(it)
            sanitized_items = rebuilt_items

            # Strict cold-weather rule: NEVER leave any non-warm summer hat/baseball cap/bandana in the outfit,
            # even if the user has zero warm hats in their closet.
            kept_items: list[dict[str, Any]] = []
            for it in sanitized_items:
                acc_doc = raw_by_id.get(it.get("closet_item_id"))
                if it.get("role") in ("accessory", "headwear") and acc_doc and is_non_warm_headwear(acc_doc):
                    seen_ids.discard(acc_doc["id"])
                    items_mutated = True
                    continue
                kept_items.append(it)
            sanitized_items = kept_items

            has_warm_hw = any(
                it.get("role") in ("accessory", "headwear")
                and raw_by_id.get(it.get("closet_item_id"))
                and is_winter_eligible_headwear(raw_by_id[it["closet_item_id"]])
                for it in sanitized_items
            )
            if not has_warm_hw and warm_cands:
                chosen_warm = warm_cands[0]
                seen_ids.add(chosen_warm["id"])
                sanitized_items.append(_build_hydrated_item(chosen_warm, "accessory"))
                items_mutated = True
        elif thermal_assessment.band == "warm_shorts":
            cool_items: list[dict[str, Any]] = []
            for it in sanitized_items:
                acc_doc = raw_by_id.get(it.get("closet_item_id"))
                if it.get("role") in ("accessory", "headwear") and acc_doc and is_warm_headwear(acc_doc):
                    seen_ids.discard(acc_doc["id"])
                    items_mutated = True
                    continue
                cool_items.append(it)
            sanitized_items = cool_items

    # 3. CRITICAL: Strict Anatomical Layer Sort Order
    # Base Top (1) -> Dress (2) -> Outerwear (3: mid-layer before shell) -> Bottom (4) -> Shoes/Footwear (5) -> Accessories (6+)
    from app.services.outfit_assembler import sort_outfit_items_anatomically

    sort_outfit_items_anatomically(sanitized_items, raw_by_id=raw_by_id)

    prop["items"] = sanitized_items

    if missing_notes:
        note_str = f"Note: Please add {' and '.join(missing_notes)} to your closet for a complete outfit suggestion."
        why = prop.get("why") or ""
        if note_str not in why:
            prop["why"] = (why + f" {note_str}").strip()

    # Deferred to single-pass reconcile_outfit_narrative at end of proposal assembly.


def _get_scheduler_stylist_service(user: dict[str, Any]):
    from app.services.auth import resolve_user_custom_gemini_api_key
    from app.services.stylist_brain import stylist_brain_service

    api_key_resolved = resolve_user_custom_gemini_api_key(user)
    return stylist_brain_service(api_key=api_key_resolved, user=user)

def _enforce_description_pairing_guardrail(
    prop: dict[str, Any],
    raw_closet: list[dict[str, Any]],
    description: str | None,
    *,
    style_dress_for: str | None = None,
    is_tags_mode: bool = False,
    occupation: str | None = None,
    respect_occupation: bool = False,
    weather: dict[str, Any] | None = None,
    month: int | None = None,
) -> bool:
    """Replace conflicting garments if an outfit violates pairing or uniform dress-code rules, strictly respecting seasonal/thermal rules."""
    if not description or not description.strip():
        return False
    raw_by_id = {c["id"]: c for c in raw_closet if c.get("id")}
    items = prop.get("items") or []
    original_items_by_id: dict[str, dict[str, Any]] = {
        str(it.get("closet_item_id") or "").strip(): dict(it)
        for it in items
        if isinstance(it, dict) and str(it.get("closet_item_id") or "").strip()
    }
    if not violates_description_pairing(items, description, raw_by_id):
        return False

    from collections import Counter
    from app.services.stylist_qa_engine import is_shorts_garment
    from app.services.thermal_comfort import (
        collect_suit_group_ids,
        is_item_seasonally_allowed,
        is_rainy_weather,
        requires_thermal_layering,
    )

    _, assessment = requires_thermal_layering(weather, occasion=style_dress_for or "", month=month)
    target_season = assessment.target_season if assessment else None
    is_rain = is_rainy_weather(weather)
    suit_group_ids = collect_suit_group_ids(raw_closet)

    item_dcs = [
        _canonical_dress_code({**raw_by_id.get(str(it.get("closet_item_id") or it.get("id") or ""), {}), **it})
        for it in items
    ]
    dc_counts = Counter(dc for dc in item_dcs if dc)
    dominant_dc = dc_counts.most_common(1)[0][0] if dc_counts else ""
    indices_ordered = sorted(
        range(len(items)),
        key=lambda i: (0 if (item_dcs[i] and dominant_dc and item_dcs[i] != dominant_dc) else 1, i),
    )
    working_items = list(items)
    mutated = False
    used_ids = {str(it.get("closet_item_id") or it.get("id") or "") for it in working_items}

    def _build_candidates_for_idx(idx_val: int, item_obj: dict[str, Any], cid_val: Any, c_item_obj: dict[str, Any]) -> list[dict[str, Any]]:
        c_role = _effective_garment_role(c_item_obj)
        cands = [
            x for x in raw_closet
            if x.get("id") != cid_val
            and str(x.get("id") or "") not in used_ids
            and _effective_garment_role(x) == c_role
            and (
                assessment is None
                or is_item_seasonally_allowed(
                    x,
                    target_season,
                    assessment,
                    is_rain=is_rain,
                    is_shorts=is_shorts_garment(x, role=c_role),
                )
            )
            and calculate_garment_style_score(
                x,
                style_dress_for,
                is_tags_mode=is_tags_mode,
                occupation=occupation,
                respect_occupation=respect_occupation,
                description=description,
                suit_group_ids=suit_group_ids,
            ) > -50
        ]
        cands.sort(
            key=lambda cand: (
                *compute_item_rotation_penalties(cand),
                -calculate_garment_style_score(
                    cand,
                    style_dress_for,
                    is_tags_mode=is_tags_mode,
                    occupation=occupation,
                    respect_occupation=respect_occupation,
                    description=description,
                    suit_group_ids=suit_group_ids,
                ),
            ),
        )
        return cands

    def _make_replacement_entry(orig_it: dict[str, Any], cand: dict[str, Any]) -> dict[str, Any]:
        cand_img = (
            cand.get("clean_image_url")
            or cand.get("reconstructed_image_url")
            or cand.get("cutout_url")
            or cand.get("image_url")
            or orig_it.get("image_url")
        )
        return {
            **orig_it,
            "id": cand["id"],
            "closet_item_id": cand["id"],
            "dress_code": cand.get("dress_code"),
            "title": cand.get("title") or cand.get("name") or orig_it.get("title"),
            "name": cand.get("name") or cand.get("title") or orig_it.get("name"),
            "description": cand.get("title") or cand.get("name") or orig_it.get("description"),
            "clean_image_url": cand_img,
            "image_url": cand_img,
            "thumbnail_data_url": cand.get("thumbnail_data_url") or cand_img,
        }

    # Pass 1: Multi-item uniform dress-code unification (handles 2+ non-dominant items without deadlocking)
    if _description_forbids_dress_code_mixing(description) and dominant_dc:
        for idx in indices_ordered:
            if not violates_description_pairing(working_items, description, raw_by_id):
                break
            it = working_items[idx]
            cid = it.get("closet_item_id") or it.get("id")
            c_item = raw_by_id.get(cid)
            if not c_item:
                continue
            cur_dc = _canonical_dress_code({**c_item, **it})
            if not cur_dc or cur_dc == dominant_dc:
                continue
            cur_non_dom = sum(
                1 for x in working_items
                if (
                    dc := _canonical_dress_code({**raw_by_id.get(str(x.get("closet_item_id") or x.get("id") or ""), {}), **x})
                ) and dc != dominant_dc
            )
            candidates = [
                cand for cand in _build_candidates_for_idx(idx, it, cid, c_item)
                if _canonical_dress_code(cand) == dominant_dc
            ]
            for cand in candidates:
                trial = list(working_items)
                trial[idx] = _make_replacement_entry(it, cand)
                trial_non_dom = sum(
                    1 for x in trial
                    if (
                        dc := _canonical_dress_code({**raw_by_id.get(str(x.get("closet_item_id") or x.get("id") or ""), {}), **x})
                    ) and dc != dominant_dc
                )
                if not violates_description_pairing(trial, description, raw_by_id) or trial_non_dom < cur_non_dom:
                    used_ids.discard(str(cid or ""))
                    used_ids.add(str(cand["id"]))
                    working_items = trial
                    mutated = True
                    logger.info(
                        "Enforced uniform dress-code guardrail: replaced %s (%s, %s) with %s (%s, %s)",
                        cid,
                        c_item.get("title"),
                        cur_dc,
                        cand["id"],
                        cand.get("title"),
                        dominant_dc,
                    )
                    break

    # Pass 2: Single-item replacement for any remaining pairing prohibition
    if violates_description_pairing(working_items, description, raw_by_id):
        for idx in indices_ordered:
            it = working_items[idx]
            cid = it.get("closet_item_id") or it.get("id")
            c_item = raw_by_id.get(cid)
            if not c_item:
                continue
            candidates = _build_candidates_for_idx(idx, it, cid, c_item)
            for cand in candidates:
                trial = list(working_items)
                trial[idx] = _make_replacement_entry(it, cand)
                if not violates_description_pairing(trial, description, raw_by_id):
                    prop["items"] = trial
                    logger.info(
                        "Enforced description pairing guardrail: replaced %s (%s) with %s (%s)",
                        cid,
                        c_item.get("title"),
                        cand["id"],
                        cand.get("title"),
                    )
                    return True

    if mutated:
        prop["items"] = working_items
        return True
    return False


async def generate_scheduled_proposals(
    user: dict[str, Any],
    style_dress_for: str | None = None,
    weather: dict[str, Any] | None = None,
    calendar_events: list[dict[str, Any]] | None = None,
    exclude_item_ids: set[str] | list[str] | None = None,
    target_date: datetime | str | None = None,
    filter_tags: list[str] | None = None,
    is_tags_filter: bool = False,
    description: str | None = None,
    styling_context: Any | None = None,
) -> dict[str, Any]:
    """Generate 1 scheduled outfit proposal using the rotation prioritized items."""
    user = dict(user)
    user.pop("_id", None)
    user_id = user["id"]

    # Determine unified preferences (base style, description, tags) from user scheduler settings
    sched_settings = user.get("scheduler_settings") or {}
    respect_occupation = sched_settings.get("respect_occupation", True)
    user_occupation = (user.get("occupation") or "").strip()

    prefs = resolve_scheduler_preferences(user)
    if not is_tags_filter and prefs["is_tags_filter"]:
        is_tags_filter = True
    if is_tags_filter and not filter_tags:
        if prefs["filter_tags"]:
            filter_tags = list(prefs["filter_tags"])
        elif style_dress_for and sched_settings.get("style_option") == "tags":
            filter_tags = [t.strip() for t in style_dress_for.replace(";", ",").split(",") if t.strip()]

    user_description = (description if description is not None else prefs["description"]).strip()
    if style_dress_for is None:
        style_dress_for = prefs["effective_style"]

    # Determine target day and date for the outfit selection
    user_timezone = sched_settings.get("timezone") or "UTC"
    try:
        from zoneinfo import ZoneInfo
        local_now = datetime.now(timezone.utc).astimezone(ZoneInfo(user_timezone))
    except Exception:
        local_now = datetime.now(timezone.utc)

    # By default, scheduled daily outfit suggestions are ALWAYS for tomorrow, giving users time
    # to prepare, change, iron, or mend their garments in advance.
    if isinstance(target_date, str):
        try:
            target_date_obj = datetime.strptime(target_date, "%Y-%m-%d")
        except Exception:
            target_date_obj = local_now + timedelta(days=1)
    elif isinstance(target_date, datetime):
        target_date_obj = target_date
    else:
        target_date_obj = local_now + timedelta(days=1)

    target_day_name = target_date_obj.strftime("%A")
    target_date_str = target_date_obj.strftime("%Y-%m-%d")
    is_tomorrow = target_date_str > local_now.strftime("%Y-%m-%d")

    from app.services.styling_context import LiveCalendarAdapter, LiveWeatherAdapter

    if styling_context is not None:
        if not weather:
            weather = styling_context.weather
        if calendar_events is None:
            calendar_events = list(styling_context.calendar_events)
    else:
        if not weather:
            weather = await LiveWeatherAdapter().resolve_weather(
                user,
                target_date=target_date_str,
                language=str(user.get("preferred_language") or "en"),
            )
        if calendar_events is None:
            calendar_events = await LiveCalendarAdapter().fetch_events(
                user,
                target_date=target_date_str,
            )

    if styling_context is not None and (styling_context.recent_item_weights or styling_context.recent_items_summary):
        recent_item_weights = dict(styling_context.recent_item_weights)
        recent_items_summary = list(styling_context.recent_items_summary)
    else:
        recent_item_weights, recent_items_summary = await get_recent_wardrobe_history(
            user_id,
            target_date_str=target_date_str,
            lookback_days=14,
        )
    if exclude_item_ids:
        for eid in exclude_item_ids:
            recent_item_weights[str(eid)] = 0

    user_gender = user.get("sex") or user.get("gender")
    # Fetch/rank closet items prioritized by tag restriction, description rules, rotation, and weather/season
    prioritize_kwargs: dict[str, Any] = {
        "limit": 50,
        "style_dress_for": style_dress_for,
        "weather": weather,
        "filter_tags": filter_tags,
        "is_tags_filter": is_tags_filter,
        "occupation": user_occupation if respect_occupation else None,
        "respect_occupation": respect_occupation,
        "user_gender": user_gender,
        "recent_item_weights": recent_item_weights,
        "target_date": target_date_str,
        "description": user_description,
        "calendar_events": calendar_events,
        "user_profile": user,
    }
    if styling_context is not None:
        prioritize_kwargs["preloaded_items"] = styling_context.eligible_garments
    raw_closet = await get_rotation_prioritized_closet(
        user_id,
        **prioritize_kwargs,
    )
    from app.services.fashion_rules_rag import (
        filter_gender_closet_items,
        filter_modesty_closet_items,
        format_rules_for_prompt,
        retrieve_fashion_axioms,
    )
    raw_closet = filter_modesty_closet_items(
        filter_gender_closet_items(raw_closet, user_gender),
        user.get("modesty_level"),
    )

    # If exclude_item_ids passed (e.g. from previous daily proposals today), prioritize fresh items
    if exclude_item_ids:
        exclude_set = set(exclude_item_ids)
        fresh_closet = [x for x in raw_closet if x["id"] not in exclude_set]
        used_closet = [x for x in raw_closet if x["id"] in exclude_set]
        raw_closet = fresh_closet + used_closet

    # Slim down closet items to prevent sending massive base64 image strings and embeddings to the LLM,
    # but include fit/cut/color/rotation metadata so LLM enforces aesthetic & layering harmony
    prioritized_closet = [
        {
            "id": item["id"],
            "title": item.get("title") or item.get("name") or "Garment",
            "category": item.get("category"),
            "sub_category": item.get("sub_category"),
            "item_type": item.get("item_type"),
            "fabric_materials": item.get("fabric_materials"),
            "color": item.get("color"),
            "colors": item.get("colors"),
            "brand": item.get("brand"),
            "pattern": item.get("pattern"),
            "material": item.get("material"),
            "fit": item.get("fit"),
            "cut": item.get("cut"),
            "silhouette": item.get("silhouette"),
            "sleeve_length": item.get("sleeve_length"),
            "dress_code": item.get("dress_code"),
            "season": item.get("season"),
            "tags": item.get("tags") or [],
            "wear_count": max(0, int(item.get("wear_count") or 0)),
            "last_worn": item.get("last_worn_at") or "never",
            "rotation_priority": rotation_priority_label(item),
        }
        for item in raw_closet
    ]

    style_prompt = style_dress_for or "casual/daily dress"
    tokens = [t.strip() for t in style_prompt.replace(";", ",").split(",") if t.strip()]
    if not tokens:
        tokens = [style_prompt.strip()]

    all_syns = set()
    for tok in tokens:
        all_syns.add(tok)
        all_syns.update(SYNONYMS.get(tok.lower(), []))
    all_syns.update(SYNONYMS.get(style_prompt.strip().lower(), []))
    syns_list = sorted([s for s in all_syns if s.lower() not in [t.lower() for t in tokens]])
    if syns_list:
        syns_hint = f" (Keywords/Tags/Synonyms: {', '.join(syns_list[:10])})"
    else:
        syns_hint = ""
    style_display = f"{style_prompt}{syns_hint}"

    active_tag_tokens = filter_tags if (is_tags_filter and filter_tags) else tokens
    is_multi_tag = len(active_tag_tokens) > 1
    tag_list_str = ", ".join(f"'{t}'" for t in active_tag_tokens)
    syns_hint_str = f" or matching synonyms ({', '.join(syns_list[:8])})" if syns_list else ""

    if is_tags_filter:
        tag_vibe_rule = (
            f"   - STRICT TAG FILTER MODE ({tag_list_str}):\n"
            f"     • The user has chosen the 'Tags' style option and strictly filtered their wardrobe by tag(s): {tag_list_str}.\n"
            f"     • CURATE EXCLUSIVELY FROM THE USER'S TAGGED GARMENTS: Select the outfit strictly from the items listed below that possess the tag(s) {tag_list_str}.\n"
            f"     • DO NOT assume or project office, corporate meeting, or formal workwear requirements onto the user just because a tag is named 'work' or 'עבודה'. The user's work garments reflect their actual profession (e.g. electrician, technician, tradesperson, active work, or everyday functional wear).\n"
            f"     • Respect the real nature and functional cut of the tagged pieces (e.g., utility trousers, cargo pants, work t-shirts, practical workwear).\n"
            f"     • Do NOT inject formal dress shirts, blazers, or suits unless such garments are explicitly among the user's tagged items for this tag.\n"
            f"     • In the outfit 'name' and 'why' explanation, describe the authentic look and practical utility of these tagged items rather than inventing office/corporate scenarios.\n"
        )
    elif is_multi_tag:
        tag_vibe_rule = (
            f"   - MULTI-TAG VIBE SYNTHESIS & HARMONY:\n"
            f"     • The user explicitly specified multiple style tags: {tag_list_str}.\n"
            f"     • Your recommendation's overall aesthetic vibe, harmony, and title MUST synthesize ALL requested tags together (e.g., if tags are 'Work', 'Summer', 'Solid', the style vibe is 'Solid summer work outfit').\n"
            f"     • Strongly prioritize closet items matching {tag_list_str}{syns_hint_str}. An item matching multiple requested tags has the highest priority.\n"
            f"     • Directly reflect this combined vibe in the outfit 'name' and explain how each selected garment embodies this combined aesthetic in the 'why' rationale.\n"
        )
    else:
        tag_vibe_rule = (
            f"   - STYLE VIBE & TAG PRIORITY:\n"
            f"     • Target style tag/preference: '{style_prompt}'.\n"
            f"     • If the closet items list below contains garments with the tag '{style_prompt}'{syns_hint_str}, strongly prioritize selecting those items.\n"
            f"     • Ensure the outfit's aesthetic vibe, title ('name'), and 'why' rationale directly embody and reflect this style preference.\n"
        )
    
    day_prefix = "tomorrow, " if is_tomorrow else ""
    day_label = f"tomorrow ({target_day_name})" if is_tomorrow else target_day_name
    weather_info = ""
    if weather:
        temp = weather.get("temp_c")
        feels = weather.get("feels_like_c")
        wind = weather.get("wind_speed")
        morning_temp = weather.get("morning_temp_c")
        t_min = weather.get("temp_min_c")
        t_max = weather.get("temp_max_c")
        cond = weather.get("condition") or weather.get("description")
        extra_bits = []
        if feels is not None and temp is not None and feels != temp:
            extra_bits.append(f"feels like {feels}°C")
        if morning_temp is not None:
            extra_bits.append(f"morning commute ~{morning_temp}°C")
        if t_min is not None and t_max is not None:
            extra_bits.append(f"daily range {t_min}°C–{t_max}°C")
        elif t_min is not None:
            extra_bits.append(f"low {t_min}°C")
        if wind is not None:
            extra_bits.append(f"wind {wind} m/s")
        extra_str = f" ({', '.join(extra_bits)})" if extra_bits else ""
        weather_info = f"Weather forecast for {day_label}: {temp}°C{extra_str}, {cond}." if temp is not None else f"Weather condition for {day_label}: {cond}."

    calendar_info = ""
    if calendar_events:
        event_titles = [f"'{e.get('summary') or e.get('title') or 'Event'}'" for e in calendar_events if (e.get('summary') or e.get('title'))]
        if event_titles:
            calendar_info = f"Scheduled calendar events for {day_label}: {', '.join(event_titles)}."

    from app.services.thermal_comfort import format_thermal_guidance
    thermal_directive = format_thermal_guidance(
        weather,
        occasion=f"{style_display} {calendar_info}",
        month=target_date_obj.month,
    )
    thermal_line = f"- {thermal_directive}\n" if thermal_directive else ""

    weather_line = f"- {weather_info}\n" if weather_info else ""
    calendar_line = f"- {calendar_info}\n" if calendar_info else ""

    loc_parts = []
    for loc_obj in (user.get("address"), user.get("home_location"), user.get("location")):
        if isinstance(loc_obj, dict):
            for lk in ("city", "region", "country", "name"):
                if loc_obj.get(lk) and str(loc_obj[lk]) not in loc_parts:
                    loc_parts.append(str(loc_obj[lk]))
    cc = user.get("cultural_context")
    if isinstance(cc, dict) and cc.get("region") and str(cc["region"]) not in loc_parts:
        loc_parts.append(str(cc["region"]))
    location_info = ", ".join(loc_parts)
    location_line = f"- User Location / Cultural Region: {location_info}\n" if location_info else ""

    active_axioms = retrieve_fashion_axioms(
        user_profile=user,
        weather=weather,
        occasion=f"{style_display} {calendar_info}".strip(),
        user_text=user_description,
        closet_summary=raw_closet,
        top_k=6,
    )
    axioms_block = format_rules_for_prompt(active_axioms)
    axioms_section = f"{axioms_block}\n\n" if axioms_block else ""
    occupation_line = f"- User Occupation: '{user_occupation}' (Match to Occupation: ACTIVE)\n" if (respect_occupation and user_occupation) else ""
    description_line = f"- User Outfit Combination Description & Rules: \"{user_description}\" (STRICT MANDATE)\n" if user_description else ""
    if is_tags_filter and filter_tags:
        tag_filter_display = ", ".join(filter_tags)
        base_style_part = (
            f"- Target Style Preference: '{style_display}'\n"
            if style_dress_for and style_dress_for.strip().lower() not in ("tags", tag_filter_display.lower())
            else ""
        )
        context_style_line = (
            f"{base_style_part}"
            f"- Target Wardrobe Tag Filter: '{tag_filter_display}' (Strict Tag Mode: curate outfit from garments tagged {tag_list_str})\n"
        )
    else:
        context_style_line = f"- Target Occasion / Style Preference: '{style_display}'\n"

    description_rule = ""
    if user_description:
        no_mix_line = (
            "   - CRITICAL UNIFORM DRESS-CODE MANDATE: The user forbade mixing dress codes. ALL items in the outfit (top, outerwear, bottom, shoes) MUST share the SAME 'dress_code' (for example, all 'casual' — NEVER combine 'smart-casual' or 'business' with 'casual' or 'athletic').\n"
            if _description_forbids_dress_code_mixing(user_description)
            else ""
        )
        short_sleeve_outerwear_line = (
            "   - INDOOR SHORT-SLEEVE BASE + COMMUTE OUTERWEAR: Even though the user prefers short-sleeve shirts (worn indoors in heated/AC spaces), NEVER send them out in cool/cold morning commutes or outdoor weather without removable sleeved outerwear (jacket, blazer, cardigan, hoodie, or coat) on top.\n"
            if _description_mandates_short_sleeve(user_description)
            else ""
        )
        description_rule = (
            f"2b. USER OUTFIT COMBINATION DESCRIPTION & CUSTOM CONSTRAINTS (HIGHEST PRIORITY):\n"
            f"   - The user explicitly wrote this custom rule/description: \"{user_description}\".\n"
            f"   - Strictly obey EVERY positive instruction (e.g. 'Always use short-sleeve T-shirts') AND EVERY negative or pairing prohibition (e.g. 'Never use shorts with long-sleeve shirts').\n"
            f"{no_mix_line}"
            f"{short_sleeve_outerwear_line}"
            f"   - Double-check your complete outfit combination against \"{user_description}\" before finalizing to ensure zero rule violations.\n"
        )

    occupation_rule = ""
    if respect_occupation and user_occupation:
        occupation_rule = (
            f"3. USER OCCUPATION & PROFESSIONAL DRESS CODE DEMANDS:\n"
            f"   - Stated Occupation: '{user_occupation}'. The outfit recommendation MUST authentically suit the physical, social, and functional demands of this profession:\n"
            f"     • Legal, Corporate, Finance & Executive (e.g. lawyer, attorney, judge, banker, corporate executive, accountant): "
            f"Prefer formal or sharp business/smart-casual dress codes. Prioritize tailored suits, blazers, dress shirts, dress trousers, and polished dress shoes / oxfords / heels.\n"
            f"     • Skilled Trades, Construction, Active / On-the-Go & Physical Work (e.g. active_onthego, electrician, construction builder, plumber, contractor, technician, mechanic, carpenter, field technician): "
            f"Prefer casual, durable, and practical workwear. Curate outfits comfortable for physical labor and movement, including rugged utility/cargo pants, durable work t-shirts/hoodies, weather-protective jackets/coats, and safety shoes / work boots. Strictly NEVER curate 3-piece suit waistcoats/vests, blazers, suits, or dress shoes.\n"
            f"     • Medical & Healthcare (e.g. doctor, nurse): Prioritize clean, functional, comfortable attire with supportive footwear and ease of movement.\n"
            f"     • Tech, Creative & Startup: Prioritize relaxed smart-casual, modern clean staples, and comfortable sneakers.\n"
            f"     • Other Occupations: Adapt functionally and stylistically to the day-to-day work environment of '{user_occupation}'.\n"
            f"   - Highlight this occupational context in the outfit title ('name') and 'why' explanation.\n"
        )

    user_lang = ((user or {}).get("preferred_language") or "en").lower().split("-")[0]
    from app.services.i18n import LANG_NAMES
    lang_name = LANG_NAMES.get(user_lang, "English")
    lang_rule = (
        f"MANDATORY OUTPUT LANGUAGE ({lang_name}):\n"
        f"- The user's preferred language is {lang_name} (code: '{user_lang}').\n"
        f"- ALL free-text fields in your JSON response ('reasoning_summary', outfit 'name', and 'why') MUST be written entirely in fluent, natural {lang_name}.\n"
        f"- NEVER use a different language when the user language is {lang_name}!\n"
        f"- Give the outfit an authentic, stylish {lang_name} name suited to the occasion, style, and context.\n\n"
    )

    recent_items_prompt_section = ""
    # Combine recent_items_summary with exclude_item_ids if provided
    combined_recent_summary = list(recent_items_summary or [])
    if exclude_item_ids:
        raw_by_id = {x["id"]: x for x in raw_closet if x.get("id")}
        existing_cids = {str(ri.get("id")) for ri in combined_recent_summary}
        for eid in exclude_item_ids:
            s_eid = str(eid)
            if s_eid not in existing_cids:
                matching_item = raw_by_id.get(s_eid)
                combined_recent_summary.append({
                    "id": s_eid,
                    "name": (matching_item.get("title") or matching_item.get("name") or "Recently suggested item") if matching_item else "Recently suggested item",
                    "role": matching_item.get("category") or "garment" if matching_item else "garment",
                    "days_ago": 0,
                })
                existing_cids.add(s_eid)

    if combined_recent_summary:
        lines = []
        for ri in combined_recent_summary[:25]:
            role = ri.get("role", "garment")
            name = ri.get("name", "Item")
            days_ago = ri.get("days_ago", 1)
            day_str = "today" if days_ago == 0 else ("yesterday" if days_ago == 1 else f"{days_ago} days ago")
            lines.append(f"     • {name} ({role}) - worn/scheduled {day_str}")
        recent_items_prompt_section = (
            f"   - RECENTLY WORN / SCHEDULED ITEMS (STRICTLY DO NOT REPEAT):\n"
            + "\n".join(lines) + "\n"
            f"     • ROTATION MANDATE: The user explicitly requires diverse daily wardrobe rotation to fully utilize all closet assets.\n"
            f"     • You MUST NOT select any garment listed above unless there are literally no other garments available in that category in the closet inventory below.\n"
            f"     • Prioritize garments marked with rotation_priority: 'high (unworn)' and low wear_count to ensure the entire closet is rotated through across days.\n"
            f"     • Pick fresh, unworn pieces from the closet items below to create an exciting, new combination!\n"
        )

    prompt = (
        f"PERSONA & EXPERTISE:\n"
        f"You are a senior fashion stylist and dresser with 30 years of experience in multi-nationality and cultural fashion and trends. "
        f"You have deep fashion knowledge, and rules like color matching, material matching, body fitting, pattern matching, and cultural and religious restrictions are natural to you; "
        f"you constantly keep up with current local fashion and social trends. Your ability to tailor a perfect outfit for an event and weather from the customer's own garments, "
        f"following the customer's restrictions and orders, is well known and admired.\n\n"
        f"{lang_rule}"
        f"GOAL:\n"
        f"Generate EXACTLY 1 complete, distinct, and coordinated full-body outfit recommendation for {day_prefix}{target_day_name} ({target_date_str}) from the user's Closet items below, "
        f"following Fashion and Social Rules and Restrictions.\n\n"
        f"CONTEXT & APPLIED FILTERS:\n"
        f"{context_style_line}"
        f"{description_line}"
        f"{occupation_line}"
        f"{weather_line}"
        f"{calendar_line}"
        f"{location_line}\n"
        f"{axioms_section}"
        f"STRICT STYLING RULES & RESTRICTIONS:\n"
        f"1. FASHION, AESTHETIC & SOCIAL/RELIGIOUS RESTRICTIONS (MANDATORY):\n"
        f"   - Always obey the Ground-Truth Fashion Design Axioms above: color harmony (60-30-10, suit-to-shoe darkness, no competing bright colors), pattern scale separation (never stack competing bold patterns), body-shape & height cut suitability, and local social/modest/geopolitical rules.\n"
        f"   - STRICT FIT & LAYERING ORDER: NEVER layer a tight/fitted outer garment (slim blazer, vest, corset, cropped jacket) over a loose/oversized/chunky inner garment (oversized hoodie, baggy tunic, chunky sweater), and NEVER pair loose/baggy tops with wide/baggy bottoms without waist definition.\n"
        f"   - UNIVERSAL 3-LAYER DISCIPLINE (FOR EVERY LAYERED OUTFIT):\n"
        f"     • Core Formula: Combine a fitted Base Layer (`top`), a textured or insulating Mid Layer (`outerwear`), and a structured Outer Layer / Shell (`outerwear`) so the outfit adapts to changing temperatures without losing shape.\n"
        f"     • Thin to thick: Keep the lightest, smoothest fabrics closest to your skin and heavier, stiffer fabrics on the outside.\n"
        f"     • Hemline discipline: Either tuck in your base layer or ensure your outer layer is slightly longer so the inner hem doesn't poke out awkwardly.\n"
        f"     • Color anchoring: Stick to two neutral tones and one accent color (or tonal shades of the same color) so multiple layers look cohesive rather than busy.\n"
        f"   - PROVEN LAYERED OUTFIT FORMULAS (PREFER MATCHING CLOSET ITEMS WHEN AVAILABLE):\n"
        f"     1) Everyday Casual: Crewneck tee or lightweight long-sleeve shirt (`top`) + unbuttoned flannel, denim shirt, or corduroy overshirt (`outerwear` Mid Layer) + bomber jacket, field jacket, or utility coat (`outerwear` Outer Layer; skip outer jacket in mild weather). Smooth cotton under textured flannel/canvas adds visual interest while staying relaxed.\n"
        f"     2) Smart Casual: Oxford cloth button-down (OCBD) or crisp poplin shirt (`top`) + fine-gauge crewneck sweater, V-neck knit, or cardigan (`outerwear` Mid Layer) + unstructured blazer, chore coat, or suede jacket (`outerwear` Outer Layer) to elevate casual trousers or dark denim cleanly without sleeve bunching.\n"
        f"     3) Cold Weather: Fitted merino wool or cotton-blend turtleneck / mock neck (`top`) + chunky cardigan, quilted vest, or relaxed wool sweater (`outerwear` Mid Layer, optional depending on chill) + tailored wool overcoat, trench coat, or parka (`outerwear` Outer Layer) for a face-framing clean vertical line.\n"
        f"2. APPLIED TAG FILTERS & STYLE VIBE:\n"
        f"{tag_vibe_rule}"
        f"   - Only when no matching tags are found for an essential category or to complete the full-body outfit (e.g. if there are no shoes with the tag), select neutral complementary items from the closet inventory below to complete the full-body outfit.\n"
        f"{description_rule}"
        f"{occupation_rule}"
        f"4. STRICT WARDROBE ROTATION & DIVERSITY (MANDATORY):\n"
        f"{recent_items_prompt_section}"
        f"   - Rotate items within categories: make every item in the closet count and get used. Strongly favor unworn garments (rotation_priority: 'high (unworn)') and items with wear_count: 0.\n"
        f"   - NEVER repeatedly select the same tops, bottoms, or shoes day after day.\n"
        f"   - Select a fresh, cohesive combination suited for {day_label}.\n"
        f"5. NEVER MIX CATEGORIES (STRICT ANATOMICAL & 3-LAYER ROLES):\n"
        f"   - A garment's JSON 'role' MUST strictly match its layer and anatomical role (3-Layer System: Base Layer -> Mid Layer -> Outer Layer / Shell):\n"
        f"     • Base Layer (shirts, T-shirts, polos, blouses, tank tops, thermal undershirts, fitted turtlenecks/mock necks) MUST use role: 'top'.\n"
        f"     • Category 'Bottom' / 'Bottoms' / 'Pants' / 'Jeans' / 'Shorts' / 'Skirts' MUST use role: 'bottom'.\n"
        f"     • Category 'Footwear' / 'Shoes' / 'Sneakers' / 'Boots' / 'Sandals' MUST use role: 'shoes'. NEVER label shoes or footwear as a 'top' or 'bottom'!\n"
        f"     • Mid Layers (sweaters, fine-gauge knits, cardigans, hoodies, sweatshirts, fleeces, quilted vests, and unbuttoned flannel/denim/corduroy overshirts or shackets worn over a tee) AND Outer Layers / Shells (coats, overcoats, trench coats, parkas, raincoats, windbreakers, bomber/field/utility/chore/suede jackets, unstructured or tailored blazers, leather jackets) MUST BOTH use JSON role: 'outerwear', and MUST ALWAYS be paired with a true Base Layer ('top') underneath!\n"
        f"     • Category 'Dress' / 'Full Body' (including abaya, galabiya, kurta dress, kaftan, thobe) MUST use role: 'dress'. Non-wool full-body garments (abaya, galabiya, kurta dress, or winter/cool dresses) MUST also include a Base Layer shirt or warm thermal layer (role: 'top') underneath.\n"
        f"     • Category 'Accessories' / 'Bags' / 'Belts' / 'Hats' MUST use role: 'accessory'.\n"
        f"   - Never duplicate top, bottom, shoes, or dress. EXCEPTION — MULTI-LAYER OUTERWEAR: in rain or below 14°C effective/morning-commute temperature, include TWO 'outerwear' items when the closet allows: an insulating Mid Layer (hoodie, fleece, sweater, cardigan, insulated vest) worn OVER a Base Layer ('top') and UNDER a protective Outer Layer / Shell (rain jacket, waterproof or insulated jacket, coat). A Mid Layer hoodie or sweatshirt is NOT rain protection!\n"
        f"6. WEATHER AWARE & THERMAL LAYERING:\n"
        f"   - Above 22°C: Shorts & short-sleeve Base Layer (~0.36 clo minimal insulation).\n"
        f"   - 18°C–20°C (Crossover Zone): Light trousers or jeans replace shorts/capris for casual wear, paired with a Base Layer T-shirt and a carryable light Mid Layer. Direct sun can keep shorts viable, while wind/shade (-3°C to -4°C) or autumn/winter acclimatization triggers an immediate switch to full-length long pants.\n"
        f"   - 14°C–17°C: Full-length long pants (NEVER shorts or capris/3/4 pants) + Base Layer ('top') + light Mid Layer or light Outer Layer (hoodies, sweaters, cardigans, light jackets; ~0.61 clo).\n"
        f"   - Below 14°C effective or morning-commute temperature: Full winter outfits — Base Layer ('top'), full-length long trousers (NEVER capris or shorts), warm Mid Layer / Outer Layer / Shell, closed shoes/boots, and winter-appropriate headwear (beanie/wool hat, or baseball/flat/newsboy cap ONLY if 'winter' is in its seasons list — NEVER non-winter caps or summer sun hats).\n"
        f"{thermal_line}"
        f"7. CALENDAR AWARE:\n"
        f"   - When calendar events are scheduled for the day, tailor the outfits to appropriately suit those event descriptions (e.g., formal/business for meetings, smart-casual for lunches, functional for active/outdoor events).\n"
        f"8. COMPLETE FULL-BODY OUTFIT (MANDATORY BASE LAYER + BOTTOM + SHOES + WEATHER LAYERS):\n"
        f"   - Every outfit recommendation MUST be a COMPLETE full-body outfit consisting of: 1) Either (a Base Layer 'top' AND a 'bottom') OR a 'dress' (with a Base Layer/thermal 'top' underneath unless the dress is wool/thermal), and 2) 'shoes' (footwear). Whenever ANY Mid Layer or Outer Layer / Shell (role: 'outerwear', including sweaters, hoodies, jackets, coats) is worn, a true Base Layer ('top') MUST be worn underneath! If an outfit cannot include a base layer (especially with a wool sweater), explicitly note in the rationale that the outfit does not contain a base layer and that wearing a wool sweater directly against the body might cause discomfort.\n"
        f"   - MANDATORY THERMAL & RAIN RULE: When temperature is <= 17.5°C, morning commute temperature is chilly (< 14°C), effective temp <= 17.5°C, or conditions are rainy, you MUST include a Base Layer ('top') PLUS sleeved Mid Layer / Outer Layer / Shell ('outerwear': jacket, blazer, coat, raincoat, sweater, cardigan, hoodie). NEVER recommend a bare short-sleeve T-shirt alone, NEVER wear Mid Layer hoodies or Outer Layers without a Base Layer underneath, and NEVER count a sleeveless suit vest / waistcoat (ווסט) as warm Mid/Outer protection or rain protection!\n"
        f"   - Shoes/footwear are MANDATORY for every single outfit recommendation.\n"
        f"   - List items inside the 'items' array strictly in inside-out, top-to-bottom anatomical order:\n"
        f"     1st: 'top' (Base Layer shirt / thermal undershirt)\n"
        f"     2nd: 'dress' (if wearing a full-body garment)\n"
        f"     3rd: 'outerwear' (Mid Layer first, then Outer Layer / Shell)\n"
        f"     4th: 'bottom' (if not wearing a dress)\n"
        f"     5th: 'shoes' (footwear)\n"
        f"     6th: 'accessory' (if any)\n"
        f"9. APPROPRIATE ACCESSORIES (NO FASHION CLASH):\n"
        f"   - ONLY add an accessory if it harmonizes with the dress code, season, and clothing items.\n"
        f"   - SEASONAL HEADWEAR: In winter, below 14°C effective/morning-commute temperature, or in rain <= 16°C, choose a warm hat (beanie, knit/wool hat, trapper hat) or a baseball cap / flat cap / newsboy cap ONLY when 'winter' appears in its `season` metadata — NEVER suggest a non-winter cap, trucker cap, bandana, visor, or sun hat! Above 22°C, NEVER choose a beanie or wool hat.\n"
        f"   - NEVER pair a formal necktie or bowtie with a casual graphic T-shirt, tank top, sportswear, shorts, or swim trunks! Formal ties belong ONLY with formal collared dress shirts, blazers, and suits.\n"
        f"10. STRICT CLOSET INVENTORY CONSTRAINT:\n"
        f"   - You MUST select items ONLY from the user's closet_summary provided in the context. Under no circumstances should you recommend items that the user does not own or that have a null closet_item_id. Every recommended item must map to a valid closet item ID from the context.\n\n"
        f"Output MUST be in JSON matching this TypeScript type:\n"
        f"{{\n"
        f"  \"reasoning_summary\": string,\n"
        f"  \"outfit_recommendations\": Array<{{\n"
        f"    \"name\": string, // 3-6 words. A short descriptive title capturing the outfit's essence and vibe (e.g., 'Casual Blue & White Summer Hangout', 'Classic Charcoal Sophistication', 'Refined Warm Elegance', 'אלגנטיות חגיגית לחתונה'). NEVER use a single garment name or the bottom item name as the outfit title! Avoid generic titles like 'The Look' or 'Outfit 1'.\n"
        f"    \"items\": Array<{{\n"
        f"      \"role\": \"top\"|\"bottom\"|\"outerwear\"|\"shoes\"|\"accessory\"|\"dress\",\n"
        f"      \"description\": string, // Use the item's title/description from the list.\n"
        f"      \"closet_item_id\": string // MUST be a valid ID from the closet list above. Cannot be null.\n"
        f"    }}>,\n"
        f"    \"why\": string, // Rich 2-3 sentence explanation of WHY this outfit was curated: specifically explain how the weather/rain/morning temperature, requested {('tag(s) ' + tag_list_str) if is_tags_filter else ('tags/style (' + style_prompt + ')')}, dress code, occupation/calendar fit, layering function, and color harmony work together. Explain the reasoning — NEVER merely list garment names like 'Curated outfit, including ...'.\n"
        f"    \"confidence\": number\n"
        f"  }}> // Curate exactly 1 outfit recommendation\n"
        f"}}"
    )

    from app.services.user_preferences import render_user_preferences
    prefs_block, _ = render_user_preferences(user)

    # Trigger Gemini Stylist with resolved API key
    svc = _get_scheduler_stylist_service(user)
    res_json = await svc.advise(
        session_id=f"scheduled-scheduler-{uuid.uuid4().hex[:8]}",
        user_text=prompt,
        image_base64=None,
        weather=weather,
        calendar_events=calendar_events,
        user_profile=user,
        closet_summary=prioritized_closet,
        user_preferences_block=prefs_block,
    )

    # Extract proposals and limit to 1 daily outfit
    proposals = (res_json.get("outfit_recommendations") or [])[:1]
    
    valid_ids = {x["id"] for x in raw_closet if x.get("id")}
    for prop in proposals:
        for item in prop.get("items", []):
            cid = item.get("closet_item_id")
            if isinstance(cid, list):
                cid = cid[0] if cid else None
            if isinstance(cid, dict):
                cid = cid.get("id") or cid.get("closet_item_id")
            if isinstance(cid, str):
                cid = cid.strip()
                item["closet_item_id"] = cid
            else:
                item["closet_item_id"] = None
                cid = None

            if cid and len(cid) < 36:
                match = next((x["id"] for x in raw_closet if x.get("id", "").startswith(cid)), None)
                if match:
                    item["closet_item_id"] = match
                    logger.info("Resolved truncated ID %s to full UUID %s", cid, match)
            
            # Validate that the item matches an actual item in the closet list
            if not item.get("closet_item_id") or item["closet_item_id"] not in valid_ids:
                desc = (item.get("description") or item.get("title") or "").lower().strip()
                role = norm_category(item.get("role") or item.get("category"))
                if role in ("footwear", "shoes"):
                    role = "shoes"
                found_match = None
                if desc:
                    found_match = next((x for x in raw_closet if x.get("title", "").lower() in desc or desc in x.get("title", "").lower()), None)
                if not found_match and role:
                    found_match = next((x for x in raw_closet if norm_category(x.get("category")) == role), None)
                if found_match:
                    item["closet_item_id"] = found_match["id"]
                    logger.info("Recovered unmapped LLM item '%s' to closet item %s (%s)", desc, found_match["id"], found_match.get("title"))
                else:
                    logger.warning("Dropping unmapped LLM item not in closet list: %s", item)
                    item["closet_item_id"] = None
        
        # Strict Tag Guardrail: Ensure every category with seasonally-valid tagged items uses ONLY tagged items
        # (preserving thermally required outerwear/warm hats/base shirts when no tagged equivalent exists)
        if is_tags_filter and filter_tags:
            from app.services.stylist_qa_engine import is_shorts_garment
            from app.services.thermal_comfort import (
                is_explicit_rainwear,
                is_item_seasonally_allowed,
                is_rainy_weather,
                is_warm_headwear,
                is_warm_or_long_sleeve_top,
                is_weather_shell_outerwear,
                is_winter_eligible_headwear,
                needs_outer_shell,
                needs_warm_headwear,
                requires_thermal_layering,
            )
            needs_layering_guard, guard_assess = requires_thermal_layering(weather, occasion=style_dress_for or "", month=target_date_obj.month)
            guard_target_season = guard_assess.target_season if guard_assess else None
            guard_rain = is_rainy_weather(weather)
            has_any_outerwear = any(_effective_garment_role(x) == "outerwear" for x in raw_closet)
            raw_by_id = {c["id"]: c for c in raw_closet if c.get("id")}
            used_ids = {item.get("closet_item_id") for item in prop.get("items", []) if item.get("closet_item_id")}
            tag_removed_items: list[dict[str, Any]] = []
            tag_added_items: list[dict[str, Any]] = []
            for item in prop.get("items", []):
                cid = item.get("closet_item_id")
                c_item = raw_by_id.get(cid)
                if c_item:
                    c_role = _effective_garment_role(c_item)
                    cat_tagged = [
                        x for x in raw_closet
                        if _effective_garment_role(x) == c_role
                        and _item_has_any_tag(x, filter_tags)
                        and (
                            guard_assess is None
                            or is_item_seasonally_allowed(
                                x,
                                guard_target_season,
                                guard_assess,
                                is_rain=guard_rain,
                                is_shorts=is_shorts_garment(x, role=c_role),
                            )
                        )
                    ]
                    if cat_tagged and not _item_has_any_tag(c_item, filter_tags):
                        if (
                            c_role == "outerwear"
                            and needs_outer_shell(guard_assess, is_rain=guard_rain)
                            and is_weather_shell_outerwear(c_item)
                        ):
                            shell_fn = is_explicit_rainwear if (guard_rain and is_explicit_rainwear(c_item)) else is_weather_shell_outerwear
                            if _description_forbids_dress_code_mixing(user_description):
                                c_dc = _canonical_dress_code(c_item)
                                matching_tagged_shells = [
                                    x for x in cat_tagged
                                    if shell_fn(x) and (not c_dc or _canonical_dress_code(x) == c_dc)
                                ]
                            else:
                                matching_tagged_shells = [x for x in cat_tagged if shell_fn(x)]
                            has_fresh_matching_tagged_shell = any(
                                compute_item_rotation_penalties(x, recent_item_weights, target_date_str)[0] < 250
                                for x in matching_tagged_shells
                            )
                            if not matching_tagged_shells or not has_fresh_matching_tagged_shell:
                                continue
                        if (
                            c_role == "accessory"
                            and is_winter_eligible_headwear(c_item)
                            and needs_warm_headwear(guard_assess, is_rain=guard_rain)
                            and not any(is_winter_eligible_headwear(x) for x in cat_tagged)
                        ):
                            continue
                        if c_role == "top" and needs_layering_guard and not has_any_outerwear and is_warm_or_long_sleeve_top(c_item):
                            warm_tagged = [x for x in cat_tagged if is_warm_or_long_sleeve_top(x)]
                            if not warm_tagged:
                                continue
                            cat_tagged = warm_tagged
                        replacement = next((x for x in cat_tagged if x["id"] not in used_ids), None)
                        if not replacement:
                            continue
                        tag_removed_items.append(dict(item))
                        used_ids.discard(cid)
                        used_ids.add(replacement["id"])
                        logger.info("Enforcing strict tag filter: replacing non-tagged %s (%s) with tagged item %s (%s)", cid, c_item.get("title"), replacement["id"], replacement.get("title"))
                        item["closet_item_id"] = replacement["id"]
                        item["id"] = replacement["id"]
                        item["description"] = replacement.get("title") or replacement.get("name")
                        item["title"] = replacement.get("title") or replacement.get("name")
                        item["name"] = replacement.get("name") or replacement.get("title")
                        tag_added_items.append(dict(item))
            # Narrative reconciliation deferred to single-pass reconcile_outfit_narrative below.

        # Enforce free-text Description pairing & uniform dress-code prohibitions
        desc_mutated = False
        if user_description:
            desc_mutated = _enforce_description_pairing_guardrail(
                prop,
                raw_closet,
                user_description,
                style_dress_for=style_dress_for,
                is_tags_mode=is_tags_filter,
                occupation=user_occupation,
                respect_occupation=respect_occupation,
                weather=weather,
                month=target_date_obj.month,
            )

        # Guarantee complete outfit (Top + Bottom + Shoes or Dress + Shoes, plus outerwear/warm layer in cool/rainy weather)
        _ensure_complete_outfit(
            prop,
            raw_closet,
            weather=weather,
            style_dress_for=style_dress_for,
            user_description=user_description,
            lang=user_lang,
            occupation=user_occupation,
            respect_occupation=respect_occupation,
            month=target_date_obj.month,
            location=location_info or None,
            filter_tags=filter_tags,
            recent_item_weights=recent_item_weights,
            target_date=target_date_str,
            past_item_ids=set(exclude_item_ids or ()),
        )

        # Re-verify pairing / uniform dress code after hydration in case thermal outerwear introduced a clash
        before_desc_items_by_id: dict[str, dict[str, Any]] = {
            str(it.get("closet_item_id") or "").strip(): dict(it)
            for it in (prop.get("items") or [])
            if isinstance(it, dict) and str(it.get("closet_item_id") or "").strip()
        }
        if user_description:
            if _enforce_description_pairing_guardrail(
                prop,
                raw_closet,
                user_description,
                style_dress_for=style_dress_for,
                is_tags_mode=is_tags_filter,
                occupation=user_occupation,
                respect_occupation=respect_occupation,
                weather=weather,
                month=target_date_obj.month,
            ):
                desc_mutated = True
        # Description guardrail narrative reconciliation deferred to single-pass call below.

        # Deterministic Aesthetic & Contextual Gate + Auto-Repair
        from app.services.outfit_aesthetics import repair_outfit_aesthetics

        raw_by_id = {c["id"]: c for c in raw_closet if c.get("id")}
        hydrated_prop_items = [
            {**raw_by_id.get(str(it.get("closet_item_id") or it.get("id") or ""), {}), **it}
            for it in (prop.get("items") or [])
        ]
        before_rep_by_id = {
            str(it.get("closet_item_id") or it.get("id") or "").strip(): dict(it)
            for it in hydrated_prop_items
            if str(it.get("closet_item_id") or it.get("id") or "").strip()
        }
        repaired_items, eval_res = repair_outfit_aesthetics(
            hydrated_prop_items,
            raw_closet,
            user_profile=user,
            weather=weather,
            location=location_info or None,
            occasion=style_dress_for or "daily",
            calendar_events=calendar_events,
            recent_item_weights=recent_item_weights,
            filter_tags=filter_tags,
            is_tags_filter=is_tags_filter,
            user_description=user_description,
            month=target_date_obj.month,
        )
        prop["items"] = [
            {
                "role": it.get("role") or norm_category(it.get("category")),
                "description": it.get("description") or it.get("title") or it.get("name") or "Garment",
                "title": it.get("title") or it.get("name") or it.get("description") or "Garment",
                "name": it.get("name") or it.get("title") or it.get("description") or "Garment",
                "closet_item_id": it.get("closet_item_id") or it.get("id"),
            }
            for it in repaired_items
        ]
        from app.services.outfit_guardrails import reconcile_outfit_narrative

        after_rep_ids = {
            str(it.get("closet_item_id") or "").strip()
            for it in prop["items"]
            if str(it.get("closet_item_id") or "").strip()
        }
        rep_removed = [it for cid, it in before_rep_by_id.items() if cid not in after_rep_ids]
        rep_added = [
            it for it in prop["items"]
            if str(it.get("closet_item_id") or "").strip()
            and str(it.get("closet_item_id") or "").strip() not in before_rep_by_id
        ]
        # Single-pass narrative reconciliation on final items (replaces 4x intermediate syncs).
        reconcile_outfit_narrative(
            prop,
            prop["items"],
            ["Adjusted items during aesthetic repair"] if rep_removed else [],
            style_dress_for or "",
            lang=user_lang,
            removed_items=rep_removed,
            added_items=rep_added,
            weather=weather,
            location=location_info or None,
            occupation=user_occupation if respect_occupation else None,
            filter_tags=filter_tags,
        )
        prop["aesthetic_evaluation"] = eval_res
        prop["confidence"] = round(max(0.55, min(0.99, eval_res["harmony_score"] / 100.0)), 2)
    
    # Enforce exactly 1 curated proposal in return payload
    res_json["outfit_recommendations"] = proposals[:1]

    # Track suggested items to update last_suggested_at
    suggested_ids = []
    for prop in proposals[:1]:
        for item in prop.get("items", []):
            cid = item.get("closet_item_id")
            if cid:
                suggested_ids.append(cid)
    await update_suggested_timestamps(suggested_ids)

    return res_json


async def generate_event_proposals(
    user: dict[str, Any],
    event_prompt: str,
    location: str | None = None,
    event_name: str | None = None,
    styling_context: Any | None = None,
) -> dict[str, Any]:
    """Generate 3 outfit proposals for a special event, incorporating marketplace search if closet matches are poor."""
    user = dict(user)
    user.pop("_id", None)
    user_id = user["id"]
    user_gender = user.get("sex") or user.get("gender")

    from app.services.fashion_rules_rag import (
        filter_gender_closet_items,
        retrieve_fashion_axioms,
    )
    from app.services.stylist_qa_engine import (
        evaluate_and_authorize_outfit,
        filter_candidate_closet_by_axioms,
    )
    from app.services.gemini_stylist import sanitize_stylist_payload

    event_context_parts = []
    if event_name and event_name.strip():
        event_context_parts.append(event_name.strip())
    if location and location.strip():
        event_context_parts.append(f"at {location.strip()}")
    if event_prompt and event_prompt.strip():
        clean_prompt = event_prompt.strip()
        if event_name and clean_prompt.startswith(f"{event_name}:"):
            clean_prompt = clean_prompt[len(event_name) + 1:].strip()
        if clean_prompt and clean_prompt != event_name:
            event_context_parts.append(f"Details: \"{clean_prompt}\"")
    full_event_context = " - ".join(event_context_parts) if event_context_parts else (event_prompt or "Special Event")

    # Fetch full candidate closet (up to 100 items), prioritizing by style and gender
    event_closet_kwargs: dict[str, Any] = {
        "limit": 100,
        "style_dress_for": full_event_context,
        "user_gender": user_gender,
    }
    if styling_context is not None:
        event_closet_kwargs["preloaded_items"] = styling_context.eligible_garments
    raw_closet = await get_rotation_prioritized_closet(
        user_id,
        **event_closet_kwargs,
    )
    all_user_closet = filter_gender_closet_items(raw_closet, user_gender)

    # Retrieve fashion axioms for this event
    axioms = []
    try:
        axioms = retrieve_fashion_axioms(
            user_profile=user,
            user_text=full_event_context,
            closet_summary=all_user_closet,
            top_k=4,
        )
    except Exception as exc:
        logger.warning("Could not retrieve fashion axioms for event proposal: %s", exc)

    # Pre-filter candidate closet by active axiom negative constraints
    prioritized_closet, _ = filter_candidate_closet_by_axioms(
        all_user_closet,
        axioms,
        user_gender=user_gender,
    )
    if not prioritized_closet:
        prioritized_closet = all_user_closet

    # Slim down closet items for Gemini prompt
    slim_closet = [
        {
            "id": item["id"],
            "title": item.get("title") or item.get("name") or "Garment",
            "category": item.get("category"),
            "sub_category": item.get("sub_category"),
            "color": item.get("color") or item.get("colors"),
            "brand": item.get("brand"),
            "pattern": item.get("pattern"),
            "material": item.get("material"),
            "dress_code": item.get("dress_code"),
            "tags": item.get("tags") or [],
            "wear_count": max(0, int(item.get("wear_count") or 0)),
            "last_worn": item.get("last_worn_at") or "never",
            "rotation_priority": rotation_priority_label(item),
        }
        for item in prioritized_closet
    ]

    # 1. Search marketplace listings in parallel to broaden results
    mkt_suggestions = []
    try:
        mkt_suggestions = await suggest_for_query(
            user=user,
            query=full_event_context,
            categories=["top", "bottom", "dress", "outerwear", "shoes"],
            per_category=2
        )
    except Exception as exc:
        logger.warning("Event marketplace pre-search failed: %s", exc)

    mkt_summary_str = ""
    if mkt_suggestions:
        mkt_summary_str = "\n".join(
            f"- Marketplace Item ID: {m['listing_id']} | Title: {m.get('title')} | Price: {m.get('price_cents')} cents | Fits: {m.get('fills_slot')}"
            for m in mkt_suggestions
        )

    gender_label = f"User Gender: {user_gender} (STRICT: recommend ONLY garments appropriate for this gender).\n" if user_gender else ""

    prompt = (
        f"Generate EXACTLY 3 distinct, complete, and coordinated outfit recommendations for this special event: \"{full_event_context}\".\n"
        f"Key Requirements:\n"
        f"- {gender_label}"
        f"- Curate 3 DISTINCT looks with different tops, bottoms, and footwear across Outfit 1, 2, and 3. DO NOT repeat the same pieces across outfits unless the closet has no alternatives.\n"
        f"- Every outfit MUST be complete: either (top + bottom) or a dress, plus mandatory footwear (shoes).\n"
        f"- Strictly respect the dress code, cultural solemnity, and etiquette of \"{full_event_context}\". For weddings and formal events, NEVER recommend casual loungewear, sweatpants, beach slides, flip-flops, shorts, or distressed graphics. Prioritize dress trousers, chinos, button-down shirts, blazers, and dress shoes/loafers.\n"
        f"- Select garments EXCLUSIVELY from the provided closet_summary in context. You MUST NOT invent or select garments that do not exist in closet_summary.\n"
        f"- The outfit 'name' and 'why' MUST accurately describe ONLY the garments selected from closet_summary. NEVER include garments, colors, or materials in 'name' or 'why' that are not in 'items'.\n"
        f"- GRACEFUL DEGRADATION & SHOPPING SUGGESTIONS:\n"
        f"  If the user's closet lacks traditional, ceremonial, or formal garments required for this event (e.g., Kurta, Churidar, Sherwani for Hindu weddings; Hanbok for Korean events; Kimono for Japanese events; Tuxedo for Black Tie; Galabiya/Abaya for regional events):\n"
        f"  1. Curate the most formal, respectful combination possible from their available closet (degrading gracefully: formal -> semi-formal -> smart-casual).\n"
        f"  2. Add the ideal missing traditional and ceremonial pieces to 'shopping_suggestions' (e.g., 'Festive Silk Kurta', 'Churidar Trousers').\n"
        f"  3. In 'reasoning_summary' and 'spoken_reply', explain that you curated the best available formal look from their current wardrobe and suggested the authentic traditional garments in their shopping recommendations to complete the look. DO NOT claim the curated outfit contains or features garments that are not in 'items'.\n"
    )
    if mkt_summary_str:
        prompt += (
            f"\nAvailable Marketplace Items to purchase (use if closet matches are missing):\n"
            f"{mkt_summary_str}\n"
            f"If utilizing a marketplace item, set closet_item_id = null and describe the garment in description.\n"
        )

    from app.services.user_preferences import render_user_preferences
    prefs_block, _ = render_user_preferences(user)

    try:
        svc = _get_scheduler_stylist_service(user)
        res_json = await svc.advise(
            session_id=f"event-scheduler-{uuid.uuid4().hex[:8]}",
            user_text=prompt,
            image_base64=None,
            user_profile=user,
            closet_summary=slim_closet,
            user_preferences_block=prefs_block,
        )
    except Exception as exc:
        logger.warning("Event proposals AI generation failed (%s), using deterministic fallback", exc)
        from app.services.scheduler import _generate_fallback_advice
        res_json = _generate_fallback_advice(prioritized_closet, style_dress_for=full_event_context)

    # Run through Stylist QA Engine to validate completeness, enforce role assignments,
    # prevent gender conflicts, enforce negative constraints, and synchronize 'why' narratives.
    try:
        res_json = await evaluate_and_authorize_outfit(
            user_text=full_event_context,
            advice_payload=res_json,
            all_closet_items=all_user_closet,
            user_profile=user,
            axioms=axioms,
        )
    except Exception as qa_exc:
        logger.warning("Stylist QA Engine failed in generate_event_proposals: %s", qa_exc)

    # Sanitize payload
    lang = user.get("preferred_language") or "en"
    res_json = sanitize_stylist_payload(res_json, lang=lang)

    # Hydrate image_url and metadata for each item in each proposal
    closet_by_id = {str(x["id"]): x for x in all_user_closet if x.get("id")}
    proposals = res_json.get("outfit_recommendations") or []
    for prop in proposals:
        for item in prop.get("items", []):
            cid = str(item.get("closet_item_id") or "")
            c_item = closet_by_id.get(cid)
            if c_item:
                clean_img = c_item.get("clean_image_url") or c_item.get("image_url") or ""
                item["clean_image_url"] = clean_img
                item["image_url"] = clean_img
                item["thumbnail_data_url"] = c_item.get("thumbnail_data_url") or clean_img
                if not item.get("name"):
                    item["name"] = c_item.get("title") or c_item.get("name")
                if not item.get("description"):
                    item["description"] = c_item.get("title") or c_item.get("name")

    # 2. Check similar event similarities and location warnings
    try:
        await check_event_similarities(user_id, proposals, location, event_name or event_prompt)
    except Exception as sim_exc:
        logger.warning("Check event similarities failed: %s", sim_exc)

    # 3. Update suggested timestamps
    suggested_ids = []
    for prop in proposals:
        for item in prop.get("items", []):
            cid = item.get("closet_item_id")
            if cid and isinstance(cid, str):
                suggested_ids.append(cid)
    await update_suggested_timestamps(suggested_ids)

    # Map marketplace items if any matched
    res_json["marketplace_matches"] = mkt_suggestions
    return res_json


async def reject_garment(user_id: str, garment_id: str) -> dict[str, Any]:
    """Record a rejection for a garment.

    Increments the rejection count of a closet item. If it reaches 3,
    toggles the offer to list it on the marketplace.
    """
    db = get_db()
    item = await db.closet_items.find_one({"id": garment_id, "user_id": user_id})
    if not item:
        raise ValueError("Garment not found")

    new_count = (item.get("rejection_count") or 0) + 1
    await db.closet_items.update_one(
        {"id": garment_id, "user_id": user_id},
        {"$set": {"rejection_count": new_count}}
    )

    return {
        "item_id": garment_id,
        "title": item.get("title") or "Garment",
        "rejection_count": new_count,
        "offer_marketplace": new_count >= 3
    }


_NEUTRAL_COLOR_WORDS = frozenset({
    "black", "white", "grey", "gray", "navy", "beige", "cream", "ivory",
    "tan", "brown", "camel", "khaki", "denim", "charcoal", "taupe", "olive",
    "שחור", "לבן", "אפור", "כחול כהה", "בז'", "שמנת", "חום", "זית",
})


async def resolve_user_target_weather(
    user: dict[str, Any] | None,
    target_date_str: str,
) -> dict[str, Any] | None:
    """Fetch normalized target-date weather for a user's saved coordinates, or None."""
    if not isinstance(user, dict):
        return None
    loc = user.get("home_location") or user.get("location") or {}
    if not isinstance(loc, dict):
        return None
    lat = loc.get("lat") if loc.get("lat") is not None else loc.get("latitude")
    lng = (
        loc.get("lng")
        if loc.get("lng") is not None
        else (loc.get("lon") if loc.get("lon") is not None else loc.get("longitude"))
    )
    if lat is None or lng is None:
        return None
    try:
        from app.services.weather_service import get_target_weather, weather_service

        if weather_service is None:
            return None
        lang = (user.get("preferred_language") or "en").lower().split("-")[0]
        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        is_next_day = bool(target_date_str and str(target_date_str)[:10] > today_str)
        raw_weather = await weather_service.fetch(float(lat), float(lng), lang=lang)
        return get_target_weather(raw_weather, is_next_day=is_next_day)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Weather lookup failed for user %s: %s", user.get("id"), exc)
        return None


def compute_outfit_harmony_score(
    items: list[dict[str, Any]],
    *,
    weather: dict[str, Any] | None = None,
    occasion: str = "daily",
    user_profile: dict[str, Any] | None = None,
    location: str | None = None,
    calendar_events: list[dict[str, Any]] | None = None,
) -> int:
    """Deterministically score outfit coherence (0-100) using the unified RAG aesthetic evaluator."""
    if not items:
        return 55

    from app.services.outfit_aesthetics import evaluate_outfit_aesthetics

    res = evaluate_outfit_aesthetics(
        items,
        user_profile=user_profile,
        weather=weather,
        location=location,
        occasion=occasion,
        calendar_events=calendar_events,
    )
    return int(res.get("harmony_score", 55))
