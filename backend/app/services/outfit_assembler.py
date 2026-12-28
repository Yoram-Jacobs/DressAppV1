"""Pure, I/O-free Deterministic Outfit Assembler & Anatomical Sorter.

Unifies the deterministic outfit assembly logic shared across:
- `daily_proposals.py` combinatorial fallback & proposal editing
- `scheduler.py` fallback outfit recommendations
- `stylist_scheduler_brain.py` & `stylist_qa_engine.py` anatomical layer ordering

Imports zero database (`motor`/`pymongo`/`app.db`), HTTP (`fastapi`), or LLM
modules so all tests and evaluators run cleanly in isolation.
"""
from __future__ import annotations

import random
from typing import Any

from app.services.garment_scoring import (
    _build_hydrated_item,
    _canonical_dress_code,
    _description_forbids_dress_code_mixing,
    _description_mandates_short_sleeve,
    _effective_garment_role,
    _item_has_any_tag,
    calculate_garment_style_score,
    compute_item_rotation_penalties,
    is_shorts_garment,
    matches_season_func,
    norm_category,
    resolve_best_item_image,
    violates_description_pairing,
)
from app.services.outfit_aesthetics import (
    evaluate_outfit_aesthetics,
    repair_outfit_aesthetics,
)
from app.services.thermal_comfort import (
    augment_accessories_for_weather,
    augment_tagged_outerwear_for_weather,
    augment_tagged_tops_for_layering,
    collect_suit_group_ids,
    is_explicit_rainwear,
    is_heavy_coat_garment,
    is_item_seasonally_allowed,
    is_midlayer_outerwear,
    is_non_warm_headwear,
    is_open_overshirt_midlayer_candidate,
    is_open_summer_footwear,
    is_protective_sleeved_outerwear,
    is_rainy_weather,
    is_sleeveless_garment,
    is_sleeveless_or_short_tee,
    is_suit_waistcoat,
    is_winter_eligible_headwear,
    needs_warm_headwear,
    pick_complementary_layer,
    rainwear_priority_tier,
    requires_thermal_layering,
    score_item_thermal_preference,
)

ROLE_SORT_ORDER: dict[str, int] = {
    "top": 1,
    "dress": 2,
    "full_body": 2,
    "outerwear": 3,
    "jacket": 3,
    "bottom": 4,
    "shoes": 5,
    "footwear": 5,
    "belt": 6,
    "headwear": 7,
    "glasses": 8,
    "bag": 9,
    "accessory": 10,
}


def sort_outfit_items_anatomically(
    items: list[dict[str, Any]],
    raw_by_id: dict[str, dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Sort outfit items in canonical anatomical layer order (midlayers before outer shells)."""
    lookup = raw_by_id or {}

    def _sort_key(it: dict[str, Any]) -> tuple[int, int]:
        role = str(it.get("role") or "").lower().strip()
        base_ord = ROLE_SORT_ORDER.get(role, 99)
        if role in ("outerwear", "jacket"):
            cid = str(it.get("closet_item_id") or it.get("id") or "")
            doc = lookup.get(cid, it)
            is_mid = is_midlayer_outerwear(doc) or is_open_overshirt_midlayer_candidate(doc)
            return (base_ord, 0 if is_mid else 1)
        return (base_ord, 0)

    items.sort(key=_sort_key)
    return items


def is_formal_tie(acc: dict[str, Any]) -> bool:
    sub_cat = str(acc.get("sub_category") or "").lower()
    title = str(acc.get("title") or acc.get("name") or "").lower()
    return (
        any(w in title for w in ("necktie", "silk tie", "polka dot", "עניבה", "עניבת"))
        or "tie" in sub_cat
        or title.strip() == "tie"
    )


def is_formal_shirt_or_blazer(garment: dict[str, Any]) -> bool:
    title = str(garment.get("title") or garment.get("name") or "").lower()
    dc = str(garment.get("dress_code") or "").lower()
    return (
        any(
            w in title
            for w in ("button", "dress shirt", "collared", "blazer", "suit", "חולצה מכופתרת", "בלייזר", "חליפה")
        )
        or dc in ("business", "formal")
    )


def _hydrate_entry(doc: dict[str, Any], role: str) -> dict[str, Any]:
    hydrated = _build_hydrated_item(doc, role)
    best_img = resolve_best_item_image(doc)
    if best_img:
        hydrated["image_url"] = best_img
    return hydrated


def assemble_deterministic_outfit(
    closet_items: list[dict[str, Any]],
    *,
    user_profile: dict[str, Any] | None = None,
    weather: dict[str, Any] | None = None,
    occasion: str | None = "daily",
    location: str | None = None,
    date_str: str | None = None,
    filter_tags: list[str] | None = None,
    is_tags_filter: bool = False,
    occupation: str | None = None,
    respect_occupation: bool = True,
    user_gender: str | None = None,
    user_description: str | None = None,
    recent_item_weights: dict[str, int] | None = None,
    past_item_ids: set[str] | None = None,
    exclude_item_ids: set[str] | list[str] | None = None,
    month: int | None = None,
    rng: random.Random | None = None,
    top_pool_limit: int = 8,
    bottom_pool_limit: int = 8,
    shoe_pool_limit: int = 6,
    outerwear_pool_limit: int = 6,
    dress_pool_limit: int = 5,
    accessory_probability: float = 1.0,
) -> dict[str, Any]:
    """Assemble, aesthetically score, repair, and sort a complete deterministic outfit."""
    if not closet_items:
        empty_eval = evaluate_outfit_aesthetics([], user_profile=user_profile, weather=weather, location=location, occasion=occasion or "daily")
        return {
            "items": [],
            "hydrated_items": [],
            "evaluation": empty_eval,
            "harmony_score": empty_eval["harmony_score"],
            "is_aesthetic_pass": False,
        }

    profile = user_profile or {}
    sched_ctx = profile.get("scheduler_settings") or {}
    eff_occasion = occasion or "daily"
    eff_occupation = occupation if occupation is not None else profile.get("occupation")
    eff_respect_occ = respect_occupation if occupation is not None or "respect_occupation" not in sched_ctx else sched_ctx.get("respect_occupation", True)
    eff_gender = user_gender or profile.get("gender") or profile.get("sex")
    eff_location = location or profile.get("location") or profile.get("city") or None
    eff_past_ids = set(past_item_ids or set()) | {str(eid) for eid in (exclude_item_ids or []) if eid}
    eff_recent = recent_item_weights or {}
    rand_src = rng or random

    clean_items: list[dict[str, Any]] = []
    for it in closet_items:
        if not isinstance(it, dict):
            continue
        doc = dict(it)
        doc.pop("_id", None)
        clean_items.append(doc)

    suit_gids = collect_suit_group_ids(clean_items)

    needs_layering, thermal_assessment = requires_thermal_layering(
        weather, occasion=eff_occasion, month=month
    )
    is_rain = is_rainy_weather(weather)
    target_season = thermal_assessment.target_season if thermal_assessment else None
    if not target_season and isinstance(weather, dict):
        temp = weather.get("temp_c")
        if temp is not None:
            if temp >= 23:
                target_season = "summer"
            elif temp <= 15:
                target_season = "winter"
            else:
                target_season = "spring"
    is_winter_or_cold = (
        str(target_season or "").lower() == "winter"
        or (thermal_assessment is not None and not thermal_assessment.shorts_allowed)
    )

    def _role_of(it: dict[str, Any]) -> str:
        return _effective_garment_role(it) or norm_category(it.get("category"))

    tops = [i for i in clean_items if _role_of(i) == "top"]
    bottoms = [i for i in clean_items if _role_of(i) == "bottom"]
    shoes = [i for i in clean_items if _role_of(i) == "shoes"]
    dresses = [i for i in clean_items if _role_of(i) == "dress"]
    outerwear = [i for i in clean_items if _role_of(i) == "outerwear"]
    accessories = [i for i in clean_items if _role_of(i) == "accessory"]

    def _filter_season(pool: list[dict[str, Any]], role_name: str, *, essential: bool) -> list[dict[str, Any]]:
        if thermal_assessment is None:
            return pool
        clean = [
            it for it in pool
            if is_item_seasonally_allowed(
                it,
                target_season,
                thermal_assessment,
                is_rain=is_rain,
                is_shorts=is_shorts_garment(it, role=role_name),
            )
        ]
        if not essential or clean:
            return clean
        return [
            it for it in pool
            if not (is_winter_or_cold and is_shorts_garment(it, role=role_name))
            and not ((is_winter_or_cold or is_rain) and is_open_summer_footwear(it))
        ]

    tops = _filter_season(tops, "top", essential=True)
    bottoms = _filter_season(bottoms, "bottom", essential=True)
    shoes = _filter_season(shoes, "shoes", essential=True)
    dresses = _filter_season(dresses, "dress", essential=False)
    outerwear = _filter_season(outerwear, "outerwear", essential=False)
    accessories = _filter_season(accessories, "accessory", essential=False)

    all_outerwear = list(outerwear)
    all_accessories = list(accessories)

    if is_tags_filter and filter_tags:
        tagged_tops = [i for i in tops if _item_has_any_tag(i, filter_tags)]
        if tagged_tops:
            tops = augment_tagged_tops_for_layering(
                tagged_tops, tops, has_outerwear=bool(outerwear), needs_layering=needs_layering
            )
        tagged_bottoms = [i for i in bottoms if _item_has_any_tag(i, filter_tags)]
        if tagged_bottoms:
            bottoms = tagged_bottoms
        tagged_shoes = [i for i in shoes if _item_has_any_tag(i, filter_tags)]
        if tagged_shoes:
            shoes = tagged_shoes
        tagged_dresses = [i for i in dresses if _item_has_any_tag(i, filter_tags)]
        dresses = tagged_dresses
        tagged_outerwear = [i for i in outerwear if _item_has_any_tag(i, filter_tags)]
        if tagged_outerwear or not needs_layering:
            outerwear = augment_tagged_outerwear_for_weather(
                tagged_outerwear,
                all_outerwear,
                thermal_assessment,
                is_rain=is_rain,
                recent_item_weights=eff_recent,
                ref_date=date_str,
                past_item_ids=eff_past_ids,
            )
        tagged_accessories = [i for i in accessories if _item_has_any_tag(i, filter_tags)]
        accessories = augment_accessories_for_weather(
            tagged_accessories, all_accessories, thermal_assessment, is_rain=is_rain
        )

    is_general_casual = (
        not is_tags_filter
        and not user_description
        and eff_occasion.lower() in ("casual", "daily", "everyday", "יומיומי")
    )
    score_cache: dict[str, int] = {}

    def _style_score(item: dict[str, Any]) -> int:
        iid = str(item.get("id") or "")
        if iid and iid in score_cache:
            return score_cache[iid]
        raw_s = calculate_garment_style_score(
            item,
            eff_occasion,
            is_tags_mode=is_tags_filter,
            occupation=eff_occupation,
            respect_occupation=eff_respect_occ,
            user_gender=eff_gender,
            description=user_description,
            suit_group_ids=suit_gids,
        )
        if matches_season_func(item, target_season):
            raw_s += 10
        if iid:
            score_cache[iid] = raw_s
        return raw_s

    def _sort_key(item: dict[str, Any]) -> tuple:
        iid = str(item.get("id") or "")
        recent_pen, net_wear_pen = compute_item_rotation_penalties(
            item,
            eff_recent,
            date_str,
            past_item_ids=eff_past_ids,
        )
        raw_style = _style_score(item)
        norm_style = min(raw_style, 20) if is_general_casual else raw_style
        thermal_pen, thermal_bonus = score_item_thermal_preference(
            item,
            norm_category(item.get("category")),
            thermal_assessment,
            needs_layering=needs_layering,
            is_rain=is_rain,
            is_shorts=is_shorts_garment(item),
        )
        jitter = (abs(hash(f"{date_str or ''}_{iid}")) % 1000) / 1000.0
        return (thermal_pen, recent_pen, net_wear_pen, -thermal_bonus, -norm_style, jitter)

    for bucket in (tops, bottoms, shoes, dresses, outerwear, accessories):
        bucket.sort(key=_sort_key)

    if is_rain and outerwear:
        def _rain_ow_key(c: dict[str, Any]) -> tuple:
            r_pen, _ = compute_item_rotation_penalties(c, eff_recent, date_str, past_item_ids=eff_past_ids)
            return (1 if r_pen >= 250 else 0, rainwear_priority_tier(c), _sort_key(c))
        outerwear.sort(key=_rain_ow_key)
        explicit_rains = [o for o in outerwear if is_explicit_rainwear(o)]
    else:
        explicit_rains = []

    ow_pool = list(outerwear)
    if thermal_assessment is not None and not thermal_assessment.heavy_coat_allowed:
        light_ow = [o for o in ow_pool if not is_heavy_coat_garment(o)]
        chilly_morning_coat_ok = bool(
            thermal_assessment.commute_temp_c is not None
            and thermal_assessment.commute_temp_c <= 13.0
        )
        if user_description and chilly_morning_coat_ok:
            heavy_ow = [o for o in ow_pool if is_heavy_coat_garment(o)]
            ow_pool = light_ow + heavy_ow
        elif light_ow or (not is_rain and not chilly_morning_coat_ok):
            ow_pool = light_ow
    if explicit_rains:
        exp_ids = {o.get("id") for o in explicit_rains}
        ow_pool = [*explicit_rains, *[o for o in ow_pool if o.get("id") not in exp_ids]]

    short_mandated = _description_mandates_short_sleeve(user_description)
    top_cands = tops[:top_pool_limit]
    bot_cands = bottoms[:bottom_pool_limit]
    shoe_cands = shoes[:shoe_pool_limit] if shoes else [None]
    ow_cands: list[dict[str, Any] | None] = (
        ow_pool[:outerwear_pool_limit]
        if (needs_layering and ow_pool)
        else ([None] + ow_pool[: max(0, outerwear_pool_limit - 2)])
    )
    dress_cands = dresses[:dress_pool_limit]

    candidate_combos: list[list[dict[str, Any]]] = []
    seen_combo_keys: set[tuple[str, ...]] = set()

    def _add_combo(combo: list[dict[str, Any]]) -> None:
        key = tuple(sorted(str(it.get("id") or "") for it in combo))
        if key in seen_combo_keys:
            return
        seen_combo_keys.add(key)
        candidate_combos.append(combo)

    for t in top_cands:
        for b in bot_cands:
            if t.get("id") and t.get("id") == b.get("id"):
                continue
            if user_description and violates_description_pairing([t, b], user_description):
                continue
            for s in shoe_cands:
                if s and s.get("id") in {t.get("id"), b.get("id")}:
                    continue
                for ow in ow_cands:
                    if ow and ow.get("id") in {t.get("id"), b.get("id"), s.get("id") if s else None}:
                        continue
                    combo = [t, b]
                    if s is not None:
                        combo.append(s)
                    if ow is not None:
                        combo.append(ow)
                    _add_combo(combo)
    for d in dress_cands:
        for s in shoe_cands:
            if s and s.get("id") and s.get("id") == d.get("id"):
                continue
            for ow in ow_cands:
                if ow and ow.get("id") in {d.get("id"), s.get("id") if s else None}:
                    continue
                combo = [d]
                if s is not None:
                    combo.append(s)
                if ow is not None:
                    combo.append(ow)
                _add_combo(combo)

    # When user forbids mixing dress codes (e.g. "don't mix different dress codes") and the
    # dominant dress code's shoe pool is exhausted/recently worn (e.g. only 1 casual boot),
    # add cohesive per-dress-code candidate combos so fresh shoes in other valid dress codes
    # (e.g. athletic joggers + athletic top + fresh athletic sneakers) can rotate freely.
    if user_description and _description_forbids_dress_code_mixing(user_description) and shoes:
        fresh_shoe_dcs: list[str] = []
        for s in shoes:
            s_dc = _canonical_dress_code(s)
            if not s_dc or s_dc in fresh_shoe_dcs:
                continue
            s_rpen, _ = compute_item_rotation_penalties(s, eff_recent, date_str, past_item_ids=eff_past_ids)
            if s_rpen < 250 and _style_score(s) > -50:
                fresh_shoe_dcs.append(s_dc)
        for dc in fresh_shoe_dcs:
            dc_tops = [t for t in tops if _canonical_dress_code(t) == dc and _style_score(t) > -50][:3]
            dc_bots = [b for b in bottoms if _canonical_dress_code(b) == dc and _style_score(b) > -50][:3]
            dc_shoes = [s for s in shoes if _canonical_dress_code(s) == dc and _style_score(s) > -50][:3]
            if not dc_tops or not dc_bots or not dc_shoes:
                continue
            dc_ows: list[dict[str, Any] | None] = [
                o for o in ow_pool if _canonical_dress_code(o) == dc and _style_score(o) > -50
            ][:2]
            if not dc_ows:
                dc_ows = [None]
            for t in dc_tops:
                for b in dc_bots:
                    if t.get("id") and t.get("id") == b.get("id"):
                        continue
                    for s in dc_shoes:
                        if s.get("id") in {t.get("id"), b.get("id")}:
                            continue
                        for ow in dc_ows:
                            if ow and ow.get("id") in {t.get("id"), b.get("id"), s.get("id")}:
                                continue
                            combo = [t, b, s]
                            if ow is not None:
                                combo.append(ow)
                            _add_combo(combo)

    best_combo: list[dict[str, Any]] | None = None
    best_eval: dict[str, Any] | None = None
    best_rank: tuple = (-1,)

    for combo in candidate_combos:
        if user_description and violates_description_pairing(combo, user_description):
            continue
        c_eval = evaluate_outfit_aesthetics(
            combo,
            user_profile=profile,
            weather=weather,
            location=eff_location,
            occasion=eff_occasion,
        )
        style_vals = [_style_score(it) for it in combo]
        min_style = min(style_vals) if style_vals else 0
        has_bare_top_risk = bool(
            needs_layering
            and not any(_role_of(it) == "outerwear" for it in combo)
            and any(
                is_sleeveless_or_short_tee(it) and not (short_mandated and not is_sleeveless_garment(it))
                for it in combo
            )
        )
        intent_ok = 1 if (min_style > -50 and not has_bare_top_risk) else 0
        rec_hits = sum(1 for it in combo if str(it.get("id") or "") in eff_past_ids)
        total_wears = sum(max(0, int(it.get("wear_count") or 0)) for it in combo)
        unworn_count = sum(
            1 for it in combo
            if max(0, int(it.get("wear_count") or 0)) == 0 and not it.get("last_worn_at")
        )
        is_pass = 1 if c_eval["is_aesthetic_pass"] else 0
        total_style = sum(style_vals)
        composite_quality = c_eval["harmony_score"] + total_style

        if is_pass:
            combo_rank = (
                intent_ok,
                1,
                -rec_hits,
                unworn_count,
                -total_wears,
                composite_quality,
                -len(c_eval["issues"]),
                1 if len(combo) >= 3 else 0,
            )
        else:
            combo_rank = (
                intent_ok,
                0,
                composite_quality - rec_hits * 15 - min(total_wears * 4, 80),
                unworn_count,
                -total_wears,
                -len(c_eval["issues"]),
                1 if len(combo) >= 3 else 0,
            )
        if combo_rank > best_rank:
            best_rank = combo_rank
            best_combo = combo
            best_eval = c_eval

    selected_raw: list[dict[str, Any]] = list(best_combo or [])
    final_eval = best_eval

    if selected_raw and final_eval and not final_eval.get("is_aesthetic_pass"):
        repaired, repaired_eval = repair_outfit_aesthetics(
            [{**it, "role": _role_of(it) or "item", "closet_item_id": it.get("id")} for it in selected_raw],
            clean_items,
            user_profile=profile,
            weather=weather,
            location=eff_location,
            occasion=eff_occasion,
            recent_item_weights=eff_recent,
            filter_tags=filter_tags,
            is_tags_filter=is_tags_filter,
            user_description=user_description,
        )
        raw_lookup = {str(it.get("id")): it for it in clean_items if it.get("id")}
        repaired_raw = [raw_lookup.get(str(it.get("closet_item_id") or it.get("id")), it) for it in repaired]
        if repaired_eval.get("harmony_score", 0) >= final_eval.get("harmony_score", 0):
            selected_raw = repaired_raw
            final_eval = repaired_eval

    if selected_raw:
        combo_ids = {it.get("id") for it in selected_raw if it.get("id")}
        combo_ow = [it for it in selected_raw if _role_of(it) == "outerwear"]
        combo_top = next((it for it in selected_raw if _role_of(it) == "top"), None)
        comp_cands = [
            o for o in outerwear
            if o.get("id") and o.get("id") not in combo_ids
            and not is_suit_waistcoat(o, clean_items, suit_group_ids=suit_gids)
            and _style_score(o) > -50
            and not (user_description and violates_description_pairing(selected_raw + [o], user_description))
        ]
        extra_ow = pick_complementary_layer(
            combo_ow,
            combo_top,
            comp_cands,
            thermal_assessment,
            is_rain=is_rain,
            recent_item_weights=eff_recent,
            ref_date=date_str,
            past_item_ids=eff_past_ids,
        )
        if extra_ow:
            selected_raw.append(extra_ow)

    if accessories:
        used_ids = {it.get("id") for it in selected_raw if it.get("id")}
        has_formal_base = any(_role_of(it) in ("top", "dress", "outerwear") and is_formal_shirt_or_blazer(it) for it in selected_raw)
        warm_hat = needs_warm_headwear(thermal_assessment, is_rain=is_rain)
        acc_candidates = [
            a for a in accessories
            if a.get("id") not in used_ids
            and (not is_formal_tie(a) or has_formal_base)
            and not (warm_hat and is_non_warm_headwear(a))
        ]
        if warm_hat:
            acc_candidates.sort(key=lambda a: 0 if is_winter_eligible_headwear(a) else 1)
        for cand in acc_candidates:
            if user_description and violates_description_pairing(selected_raw + [cand], user_description):
                continue
            force_hat = warm_hat and is_winter_eligible_headwear(cand)
            if not selected_raw or force_hat or rand_src.random() < accessory_probability:
                acc_trial = [*selected_raw, cand]
                acc_eval = evaluate_outfit_aesthetics(
                    acc_trial,
                    user_profile=profile,
                    weather=weather,
                    location=eff_location,
                    occasion=eff_occasion,
                )
                if not final_eval or acc_eval["harmony_score"] >= final_eval["harmony_score"]:
                    selected_raw.append(cand)
                    final_eval = acc_eval
                    break

    if len(selected_raw) < 2 and len(clean_items) >= 2:
        chosen_ids = {str(it.get("id")) for it in selected_raw if it.get("id")}
        for extra in sorted((i for i in clean_items if str(i.get("id")) not in chosen_ids), key=_sort_key):
            if len(selected_raw) >= 2:
                break
            selected_raw.append(extra)

    if selected_raw:
        final_eval = evaluate_outfit_aesthetics(
            selected_raw,
            user_profile=profile,
            weather=weather,
            location=eff_location,
            occasion=eff_occasion,
        )
        if not final_eval["is_aesthetic_pass"] and final_eval["issues"] and not final_eval.get("wardrobe_gap_note"):
            top_iss = final_eval["issues"][0]
            final_eval["wardrobe_gap_note"] = f"Limited closet match ({top_iss['title']}): {top_iss['action']}"
    else:
        final_eval = evaluate_outfit_aesthetics(
            [], user_profile=profile, weather=weather, location=eff_location, occasion=eff_occasion
        )

    raw_by_id = {str(it.get("id")): it for it in clean_items if it.get("id")}
    hydrated_items = [_hydrate_entry(it, _role_of(it) or "item") for it in selected_raw]
    sort_outfit_items_anatomically(hydrated_items, raw_by_id=raw_by_id)
    ordered_raw = [raw_by_id.get(str(h.get("closet_item_id") or h.get("id") or ""), h) for h in hydrated_items]

    return {
        "items": ordered_raw,
        "hydrated_items": hydrated_items,
        "evaluation": final_eval,
        "harmony_score": int(final_eval.get("harmony_score", 85)),
        "is_aesthetic_pass": bool(final_eval.get("is_aesthetic_pass", False)),
    }
