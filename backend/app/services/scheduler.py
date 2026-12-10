"""APScheduler boot — schedules the Trend-Scout agent, user styling notifications, and credit cleanup.

This module manages all scheduled background tasks for the DressApp backend.
"""
from __future__ import annotations

import asyncio
import inspect
import logging
from datetime import datetime, timezone, timedelta

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger

from app.config import settings
from app.db.database import get_db
from app.services.trend_scout import run_trend_scout, weekly_trend_scout_refresh, monthly_trend_scout_refresh
from app.services.push_service import send_push_notification
from app.services.stylist_scheduler_brain import generate_scheduled_proposals
from app.services.i18n import t
from app.services.campaign_service import activate_scheduled_campaigns, expire_overdue_campaigns
from app.services.pricing import expire_old_free_credits, check_trial_expiration, cleanup_expired_trials  # Import our new credit and trial cleanup functions
from app.services.credit_manager import get_user_tier

logger = logging.getLogger(__name__)

_scheduler: AsyncIOScheduler | None = None


def _parse_hhmm(hhmm: str) -> tuple[int, int]:
    try:
        h_s, m_s = hhmm.split(":", 1)
        h, m = int(h_s), int(m_s)
        if 0 <= h < 24 and 0 <= m < 60:
            return h, m
    except Exception:  # noqa: BLE001
        pass
    logger.warning("Bad TREND_SCOUT_SCHEDULE_UTC=%s; defaulting to 07:00", hhmm)
    return 7, 0


async def _safe_run() -> None:
    """Daily scheduled refresh executed for key user locations across men's and women's fashion."""
    try:
        logger.info("Starting Trend-Scout daily scheduled refresh across target countries...")
        for c_code in ["IL", "US", "GB", "FR", "DE"]:
            for g in ["female", "male"]:
                try:
                    result = await run_trend_scout(country_code=c_code, gender=g)
                    logger.info(
                        "Trend-Scout daily run (%s, %s): generated=%d skipped=%d date=%s",
                        c_code,
                        g,
                        len(result.get("generated") or []),
                        len(result.get("skipped") or []),
                        result.get("date"),
                    )
                except Exception as e:
                    logger.warning("Trend-Scout daily run failed for %s (%s): %s", c_code, g, e)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Trend-Scout daily scheduled run failed: %s", exc)


async def _safe_weekly_run() -> None:
    """Weekly scheduled Trend-Scout refresh executed on Sunday at 10:00 AM local time."""
    try:
        result = await weekly_trend_scout_refresh()
        logger.info("Trend-Scout weekly Sunday 10am refresh complete: %s", result)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Trend-Scout weekly refresh failed: %s", exc)


async def _safe_monthly_run() -> None:
    """Legacy monthly runner kept for backward compatibility."""
    await _safe_weekly_run()


async def _expire_old_free_credits_job() -> None:
    """Background task to expire old free credits for all users.
    
    This scans all users and removes free credits that have passed their
    30-day expiry window. Runs daily at 02:00 UTC.
    """
    try:
        db = get_db()
        # Get all user IDs (cursor-based to avoid loading all users at once)
        cursor = db.users.find({}, {"id": 1})
        
        total_expired = 0
        users_processed = 0
        
        async for user in cursor:
            try:
                result = await expire_old_free_credits({"id": user["id"]})
                if result.get("success", False) and result.get("expired_removed", 0) > 0:
                    total_expired += result["expired_removed"]
                    logger.info(f"User {user['id']}: expired {result['expired_removed']} free credits")
            except Exception as e:
                logger.error(f"Error processing user {user.get('id', 'unknown')} for credit cleanup: {e}")
            
            users_processed += 1
            # Log progress every 100 users
            if users_processed % 100 == 0:
                logger.info(f"Credit cleanup progress: {users_processed} users processed")
        
        logger.info(f"Credit cleanup completed: {users_processed} users scanned, {total_expired} total free credits expired removed")
        
    except Exception as e:
        logger.error(f"Error in expire_old_free_crons job: {e}")


async def _cleanup_expired_trials_job() -> None:
    """Background task to clean up expired trials for all users.
    
    Scans all users with active trials and reverts those past their expiration
    date back to the free plan. Runs daily shortly after credit cleanup.
    """
    try:
        from datetime import datetime, timezone
        now = datetime.now(timezone.utc)
        
        # Find all users with trial_info where expires_at is in the past
        db = get_db()
        cursor = db.users.find(
            {
                "trial_info.expires_at": {"$lte": now.isoformat()},
                "trial_info": {"$exists": True},
                "trial_info.expired": {"$ne": True},
            },
            {"id": 1}
        )
        
        cleaned_count = 0
        async for user in cursor:
            try:
                result = await check_trial_expiration(user["id"])
                if result.get("trial_expired"):
                    cleaned_count += 1
                    logger.info(f"User {user['id']} trial expired and reverted to free")
            except Exception as e:
                logger.error(f"Error cleaning up trial for user {user.get('id', 'unknown')}: {e}")
        
        logger.info(f"Trial cleanup completed: {cleaned_count} expired trial accounts processed")
        
    except Exception as e:
        logger.error(f"Error in cleanup_expired_trials job: {str(e)}")


async def _subscription_pre_expiry_notifications_job() -> None:
    """Daily task sending localized pre-expiry reminders for trial, monthly, and yearly plans."""
    try:
        from app.services.subscription_notifications import run_subscription_expiry_notifications

        stats = await run_subscription_expiry_notifications()
        logger.info("Pre-expiry notification job finished: %s", stats)
    except Exception as exc:  # noqa: BLE001
        logger.error("Error in subscription_pre_expiry_notifications job: %s", exc)



def _generate_fallback_advice(
    closet_items: list[dict[str, Any]], 
    style_dress_for: str | None = None,
    weather_ctx: dict[str, Any] | None = None,
    filter_tags: list[str] | None = None,
    is_tags_filter: bool = False,
    occupation: str | None = None,
    respect_occupation: bool = False,
    lang: str = "en",
    recent_item_weights: dict[str, int] | None = None,
    exclude_item_ids: set[str] | list[str] | None = None,
    target_date_str: str | None = None,
    description: str | None = None,
) -> dict[str, Any]:
    """Generate outfit recommendations based on closet items and user preferences, with strict category validation and rotation."""
    if not closet_items:
        return {
            "reasoning_summary": "No clothing items available in closet.",
            "outfit_recommendations": []
        }

    from app.services.stylist_scheduler_brain import (
        norm_category,
        matches_style_func,
        matches_season_func,
        item_has_any_tag,
        calculate_garment_style_score,
        violates_description_pairing,
        _description_mandates_short_sleeve,
        _build_hydrated_item,
    )
    from app.services.thermal_comfort import (
        augment_accessories_for_weather,
        augment_tagged_outerwear_for_weather,
        augment_tagged_tops_for_layering,
        is_heavy_coat_garment,
        is_non_warm_headwear,
        is_rainy_weather,
        is_sleeveless_garment,
        is_sleeveless_or_short_tee,
        is_summer_headwear,
        needs_warm_headwear,
        pick_complementary_layer,
        requires_thermal_layering,
        score_item_thermal_preference,
    )
    from app.services.stylist_qa_engine import is_shorts_garment

    clean_items = []
    for it in closet_items:
        c = dict(it)
        if "_id" in c:
            c.pop("_id")
        clean_items.append(c)

    # Determine target season and thermal comfort assessment
    needs_layering, thermal_assessment = requires_thermal_layering(
        weather_ctx, occasion=style_dress_for or ""
    )
    is_rain = is_rainy_weather(weather_ctx)
    target_season = thermal_assessment.target_season if thermal_assessment else None
    if not target_season and weather_ctx:
        temp = weather_ctx.get("temp_c")
        if temp is not None:
            if temp >= 23:
                target_season = "summer"
            elif temp <= 15:
                target_season = "winter"
            else:
                target_season = "spring"

    # Bucket items strictly by normalized category
    tops = [it for it in clean_items if norm_category(it.get("category")) == "top"]
    bottoms = [it for it in clean_items if norm_category(it.get("category")) == "bottom"]
    shoes = [it for it in clean_items if norm_category(it.get("category")) == "shoes"]
    dresses = [it for it in clean_items if norm_category(it.get("category")) == "dress"]
    outerwear = [it for it in clean_items if norm_category(it.get("category")) == "outerwear"]
    accessories = [it for it in clean_items if norm_category(it.get("category")) == "accessory"]
    all_outerwear = list(outerwear)
    all_accessories = list(accessories)

    # When in strict tag filtering mode:
    if is_tags_filter and filter_tags:
        tagged_tops = [it for it in tops if item_has_any_tag(it, filter_tags)]
        if tagged_tops:
            tops = augment_tagged_tops_for_layering(
                tagged_tops, tops, has_outerwear=bool(outerwear), needs_layering=needs_layering
            )
        tagged_bottoms = [it for it in bottoms if item_has_any_tag(it, filter_tags)]
        if tagged_bottoms:
            bottoms = tagged_bottoms
        tagged_shoes = [it for it in shoes if item_has_any_tag(it, filter_tags)]
        if tagged_shoes:
            shoes = tagged_shoes
        # Non-essential categories cleared if no tagged items exist (preserving outerwear in cool/rainy weather)
        tagged_dresses = [it for it in dresses if item_has_any_tag(it, filter_tags)]
        dresses = tagged_dresses
        tagged_outerwear = [it for it in outerwear if item_has_any_tag(it, filter_tags)]
        if tagged_outerwear or not needs_layering:
            outerwear = augment_tagged_outerwear_for_weather(
                tagged_outerwear, all_outerwear, thermal_assessment, is_rain=is_rain
            )
        tagged_accessories = [it for it in accessories if item_has_any_tag(it, filter_tags)]
        accessories = augment_accessories_for_weather(
            tagged_accessories, all_accessories, thermal_assessment, is_rain=is_rain
        )

    # Check if there is at least one exact case-insensitive tag match in the user's closet
    has_exact_tag_match = False
    if style_dress_for:
        tokens = [t.strip().lower() for t in style_dress_for.replace(";", ",").split(",") if t.strip()]
        if not tokens:
            tokens = [style_dress_for.strip().lower()]
        for it in clean_items:
            it_tags = [str(t).lower() for t in (it.get("tags") or [])]
            it_custom = [str(t).lower() for t in (it.get("custom_tags") or [])]
            it_cultural = [str(t).lower() for t in (it.get("cultural_tags") or [])]
            combined = it_tags + it_custom + it_cultural
            if any(tok in combined or any(tok in t for t in combined) for tok in tokens):
                has_exact_tag_match = True
                break

    # Score item helper with recency and wear penalties
    def score_item(it: dict) -> int:
        score = calculate_garment_style_score(
            it, 
            style_dress_for, 
            is_tags_mode=is_tags_filter,
            occupation=occupation,
            respect_occupation=respect_occupation,
            description=description,
        )
        if matches_season_func(it, target_season):
            score += 10
        if thermal_assessment is not None:
            t_pen, t_bonus = score_item_thermal_preference(
                it,
                norm_category(it.get("category")),
                thermal_assessment,
                needs_layering=needs_layering,
                is_rain=is_rain,
                is_shorts=is_shorts_garment(it),
            )
            score += t_bonus - t_pen

        cid = str(it.get("id") or "")
        days_ago = (recent_item_weights or {}).get(cid)
        if days_ago is not None:
            if days_ago <= 0:
                score -= 1000
            elif days_ago == 1:
                score -= 600
            elif days_ago == 2:
                score -= 400
            elif days_ago == 3:
                score -= 250
            elif days_ago <= 7:
                score -= max(80, 180 - days_ago * 15)
            elif days_ago <= 14:
                score -= 50
            else:
                score -= 20
        elif exclude_item_ids and cid in exclude_item_ids:
            score -= 600

        last_worn = str(it.get("last_worn_at") or "")
        if last_worn and target_date_str:
            try:
                lw_date = datetime.strptime(last_worn[:10], "%Y-%m-%d").date()
                tgt_date = datetime.strptime(str(target_date_str)[:10], "%Y-%m-%d").date()
                diff_days = (tgt_date - lw_date).days
                if diff_days <= 0:
                    score -= 1000
                elif diff_days == 1:
                    score -= 600
                elif diff_days == 2:
                    score -= 400
                elif diff_days <= 7:
                    score -= 100
                elif diff_days <= 14:
                    score -= 40
            except Exception:
                pass

        last_suggested = str(it.get("last_suggested_at") or "")
        if last_suggested and target_date_str:
            try:
                ls_date = datetime.strptime(last_suggested[:10], "%Y-%m-%d").date()
                tgt_date = datetime.strptime(str(target_date_str)[:10], "%Y-%m-%d").date()
                diff_days = (tgt_date - ls_date).days
                if diff_days <= 0:
                    score -= 800
                elif diff_days == 1:
                    score -= 450
                elif diff_days == 2:
                    score -= 250
                elif diff_days <= 7:
                    score -= 80
            except Exception:
                pass

        wear_count = it.get("wear_count") or 0
        score -= min(wear_count * 20, 200)
        if wear_count == 0 and not it.get("last_worn_at"):
            score += 50  # Unworn bonus: pulls fresh items to the front
        return score

    # Sort each bucket: primary by score descending, tie-broken by date-salted rotation hash
    def bucket_sort_key(it: dict) -> tuple:
        s = score_item(it)
        cid = str(it.get("id") or "")
        date_seed = f"{target_date_str or ''}_{cid}"
        rot = (abs(hash(date_seed)) % 1000)
        return (-s, rot)

    tops.sort(key=bucket_sort_key)
    bottoms.sort(key=bucket_sort_key)
    shoes.sort(key=bucket_sort_key)
    dresses.sort(key=bucket_sort_key)
    outerwear.sort(key=bucket_sort_key)
    accessories.sort(key=bucket_sort_key)

    all_outfits = []

    def is_formal_tie(acc: dict) -> bool:
        sub_cat = str(acc.get("sub_category") or "").lower()
        title = str(acc.get("title") or acc.get("name") or "").lower()
        tags = [str(t).lower() for t in (acc.get("tags") or [])]
        return any(w in title for w in ("necktie", "silk tie", "polka dot", "עניבה", "עניבת")) or "tie" in sub_cat or title.strip() == "tie"

    def is_formal_shirt_or_blazer(top: dict) -> bool:
        title = str(top.get("title") or top.get("name") or "").lower()
        dc = str(top.get("dress_code") or "").lower()
        return any(w in title for w in ("button", "dress shirt", "collared", "blazer", "suit", "חולצה מכופתרת", "בלייזר", "חליפה")) or dc in ("business", "formal")

    def _pick_outerwear_for(base_items: list[dict[str, Any]], used_ids: set[str]) -> dict[str, Any] | None:
        if not needs_layering or not outerwear:
            return None
        from app.services.thermal_comfort import (
            collect_suit_group_ids,
            is_protective_sleeved_outerwear,
            is_rain_appropriate_outerwear,
            is_suit_waistcoat,
        )

        suit_gids = collect_suit_group_ids(clean_items)
        has_bare_top = any(is_sleeveless_or_short_tee(it) for it in base_items)
        cands = [
            o for o in outerwear
            if o.get("id") not in used_ids
            and not is_suit_waistcoat(o, clean_items, suit_group_ids=suit_gids)
            and (not (is_rain or has_bare_top) or is_protective_sleeved_outerwear(o))
        ]
        if description:
            compat = [o for o in cands if not violates_description_pairing(base_items + [o], description)]
            if compat:
                cands = compat
        if thermal_assessment is not None and not thermal_assessment.heavy_coat_allowed:
            light = [o for o in cands if not is_heavy_coat_garment(o)]
            chilly_morning_coat_ok = bool(
                thermal_assessment.commute_temp_c is not None
                and thermal_assessment.commute_temp_c <= 13.0
            )
            if light or (not is_rain and not chilly_morning_coat_ok):
                cands = light
        if is_rain and cands:
            cands.sort(
                key=lambda o: (
                    0 if is_rain_appropriate_outerwear(o) else 1,
                    -score_item(o),
                )
            )
        return cands[0] if cands else None

    short_mandated = _description_mandates_short_sleeve(description)

    # 1. Two-Piece outfits (Top + Bottom + Shoes, with optional Outerwear/Accessory)
    for top in tops:
        top_is_formal = is_formal_shirt_or_blazer(top)
        for bottom in bottoms:
            if top.get("id") == bottom.get("id"):
                continue
            if description and violates_description_pairing([top, bottom], description):
                continue
            for chosen_shoe in (shoes if shoes else [None]):
                if chosen_shoe and chosen_shoe.get("id") in {top.get("id"), bottom.get("id")}:
                    continue
                used_ids = {top.get("id"), bottom.get("id")}
                if chosen_shoe:
                    used_ids.add(chosen_shoe.get("id"))

                base_combo = [x for x in (top, bottom, chosen_shoe) if x]
                if description and violates_description_pairing(base_combo, description):
                    continue
                chosen_ow = _pick_outerwear_for(base_combo, used_ids)
                if chosen_ow:
                    used_ids.add(chosen_ow.get("id"))
                full_combo = base_combo + ([chosen_ow] if chosen_ow else [])
                if description and violates_description_pairing(full_combo, description):
                    continue

                chosen_ow2 = (
                    pick_complementary_layer(
                        [chosen_ow],
                        top,
                        [o for o in outerwear if o.get("id") not in used_ids],
                        thermal_assessment,
                        is_rain=is_rain,
                    )
                    if chosen_ow
                    else None
                )
                if chosen_ow2 and description and violates_description_pairing(full_combo + [chosen_ow2], description):
                    chosen_ow2 = None
                if chosen_ow2:
                    used_ids.add(chosen_ow2.get("id"))
                    full_combo = [*full_combo, chosen_ow2]

                # Only pick accessories that don't clash (e.g. no neckties on casual T-shirts/shorts)
                want_warm_hat = needs_warm_headwear(thermal_assessment, is_rain=is_rain)
                outfit_accs = [
                    a for a in accessories
                    if a.get("id") not in used_ids
                    and (not is_formal_tie(a) or top_is_formal)
                    and not (want_warm_hat and is_non_warm_headwear(a))
                ]
                chosen_acc = outfit_accs[0] if outfit_accs else None

                # Thermal guard: heavily penalize bare short-sleeve/sleeveless top without outerwear or warm top in cool/rainy weather
                bare_top_penalty = 0
                if needs_layering and not chosen_ow and is_sleeveless_or_short_tee(top):
                    if not (short_mandated and not is_sleeveless_garment(top)):
                        bare_top_penalty = 500

                score = (
                    score_item(top)
                    + score_item(bottom)
                    + (score_item(chosen_shoe) if chosen_shoe else 0)
                    + (score_item(chosen_ow) if chosen_ow else 0)
                    + (score_item(chosen_ow2) if chosen_ow2 else 0)
                    + (score_item(chosen_acc) if chosen_acc else 0)
                    - bare_top_penalty
                )
                top_clean = top.get("clean_image_url") or top.get("reconstructed_image_url") or top.get("cutout_url") or top.get("thumbnail_data_url") or top.get("image_url")
                bottom_clean = bottom.get("clean_image_url") or bottom.get("reconstructed_image_url") or bottom.get("cutout_url") or bottom.get("thumbnail_data_url") or bottom.get("image_url")
                
                items = [
                    {
                        "role": "top",
                        "category": top.get("category") or "Top",
                        "sub_category": top.get("sub_category") or top.get("item_type") or "",
                        "title": top.get("title") or top.get("name") or "Top",
                        "name": top.get("name") or top.get("title") or "Top",
                        "description": top.get("title") or top.get("name") or "Top",
                        "color": top.get("color") or "",
                        "clean_image_url": top_clean,
                        "image_url": top_clean,
                        "thumbnail_data_url": top.get("thumbnail_data_url") or top_clean,
                        "id": top.get("id"),
                        "closet_item_id": top.get("id")
                    },
                ]
                if chosen_ow:
                    items.append(_build_hydrated_item(chosen_ow, "outerwear"))
                if chosen_ow2:
                    items.append(_build_hydrated_item(chosen_ow2, "outerwear"))
                items.append({
                        "role": "bottom",
                        "category": bottom.get("category") or "Bottom",
                        "sub_category": bottom.get("sub_category") or bottom.get("item_type") or "",
                        "title": bottom.get("title") or bottom.get("name") or "Bottom",
                        "name": bottom.get("name") or bottom.get("title") or "Bottom",
                        "description": bottom.get("title") or bottom.get("name") or "Bottom",
                        "color": bottom.get("color") or "",
                        "clean_image_url": bottom_clean,
                        "image_url": bottom_clean,
                        "thumbnail_data_url": bottom.get("thumbnail_data_url") or bottom_clean,
                        "id": bottom.get("id"),
                        "closet_item_id": bottom.get("id")
                    })
                if chosen_shoe:
                    shoe_clean = chosen_shoe.get("clean_image_url") or chosen_shoe.get("reconstructed_image_url") or chosen_shoe.get("cutout_url") or chosen_shoe.get("thumbnail_data_url") or chosen_shoe.get("image_url")
                    items.append({
                        "role": "shoes",
                        "category": chosen_shoe.get("category") or "Footwear",
                        "sub_category": chosen_shoe.get("sub_category") or chosen_shoe.get("item_type") or "",
                        "title": chosen_shoe.get("title") or chosen_shoe.get("name") or "Shoes",
                        "name": chosen_shoe.get("name") or chosen_shoe.get("title") or "Shoes",
                        "description": chosen_shoe.get("title") or chosen_shoe.get("name") or "Shoes",
                        "color": chosen_shoe.get("color") or "",
                        "clean_image_url": shoe_clean,
                        "image_url": shoe_clean,
                        "thumbnail_data_url": chosen_shoe.get("thumbnail_data_url") or shoe_clean,
                        "id": chosen_shoe.get("id"),
                        "closet_item_id": chosen_shoe.get("id")
                    })
                if chosen_acc:
                    acc_clean = chosen_acc.get("clean_image_url") or chosen_acc.get("reconstructed_image_url") or chosen_acc.get("cutout_url") or chosen_acc.get("thumbnail_data_url") or chosen_acc.get("image_url")
                    items.append({
                        "role": "accessory",
                        "category": chosen_acc.get("category") or "Accessory",
                        "sub_category": chosen_acc.get("sub_category") or chosen_acc.get("item_type") or "",
                        "title": chosen_acc.get("title") or chosen_acc.get("name") or "Accessory",
                        "name": chosen_acc.get("name") or chosen_acc.get("title") or "Accessory",
                        "description": chosen_acc.get("title") or chosen_acc.get("name") or "Accessory",
                        "color": chosen_acc.get("color") or "",
                        "clean_image_url": acc_clean,
                        "image_url": acc_clean,
                        "thumbnail_data_url": chosen_acc.get("thumbnail_data_url") or acc_clean,
                        "id": chosen_acc.get("id"),
                        "closet_item_id": chosen_acc.get("id")
                    })

                top_title = top.get("title") or top.get("name") or "Top"
                bottom_title = bottom.get("title") or bottom.get("name") or "Bottom"
                vibe_label = style_dress_for.strip() if style_dress_for else ("יומיומי" if lang == "he" else "Daily Casual")
                if lang == "he":
                    outfit_name = f"מראה {vibe_label}: {top_title} ו-{bottom_title}"
                    outfit_why = f"המלצה המבוססת על העדפת הסגנון {vibe_label}"
                else:
                    outfit_name = f"{vibe_label} Outfit: {top_title} & {bottom_title}"
                    outfit_why = f"Recommended based on {vibe_label} style preference"
                all_outfits.append({
                    "name": outfit_name,
                    "items": items,
                    "why": outfit_why,
                    "confidence": min(0.95, 0.7 + score / 100),
                    "_score": score,
                    "_top_id": top.get("id"),
                    "_bottom_id": bottom.get("id"),
                    "_shoe_id": chosen_shoe.get("id") if chosen_shoe else None,
                })

    # 2. One-Piece outfits (Dress / Overall / Suit / Jumpsuit + Shoes, with optional Accessory)
    for dress in dresses:
        dress_is_formal = is_formal_shirt_or_blazer(dress)
        for chosen_shoe in (shoes if shoes else [None]):
            if chosen_shoe and chosen_shoe.get("id") == dress.get("id"):
                continue
            used_ids = {dress.get("id")}
            if chosen_shoe:
                used_ids.add(chosen_shoe.get("id"))

            base_combo = [x for x in (dress, chosen_shoe) if x]
            chosen_ow = _pick_outerwear_for(base_combo, used_ids)
            if chosen_ow:
                used_ids.add(chosen_ow.get("id"))

            want_warm_hat = needs_warm_headwear(thermal_assessment, is_rain=is_rain)
            outfit_accs = [
                a for a in accessories
                if a.get("id") not in used_ids
                and (not is_formal_tie(a) or dress_is_formal)
                and not (want_warm_hat and is_non_warm_headwear(a))
            ]
            chosen_acc = outfit_accs[0] if outfit_accs else None

            score = (
                score_item(dress) * 2
                + (score_item(chosen_shoe) if chosen_shoe else 0)
                + (score_item(chosen_ow) if chosen_ow else 0)
                + (score_item(chosen_acc) if chosen_acc else 0)
            )
            dress_clean = dress.get("clean_image_url") or dress.get("reconstructed_image_url") or dress.get("cutout_url") or dress.get("thumbnail_data_url") or dress.get("image_url")
            items = [
                {
                    "role": "dress",
                    "category": dress.get("category") or "Dress",
                    "sub_category": dress.get("sub_category") or dress.get("item_type") or "",
                    "title": dress.get("title") or dress.get("name") or "One-Piece",
                    "name": dress.get("name") or dress.get("title") or "One-Piece",
                    "description": dress.get("title") or dress.get("name") or "One-Piece",
                    "color": dress.get("color") or "",
                    "clean_image_url": dress_clean,
                    "image_url": dress_clean,
                    "thumbnail_data_url": dress.get("thumbnail_data_url") or dress_clean,
                    "id": dress.get("id"),
                    "closet_item_id": dress.get("id")
                },
            ]
            if chosen_ow:
                items.append(_build_hydrated_item(chosen_ow, "outerwear"))
            if chosen_shoe:
                shoe_clean = chosen_shoe.get("clean_image_url") or chosen_shoe.get("reconstructed_image_url") or chosen_shoe.get("cutout_url") or chosen_shoe.get("thumbnail_data_url") or chosen_shoe.get("image_url")
                items.append({
                    "role": "shoes",
                    "category": chosen_shoe.get("category") or "Footwear",
                    "sub_category": chosen_shoe.get("sub_category") or chosen_shoe.get("item_type") or "",
                    "title": chosen_shoe.get("title") or chosen_shoe.get("name") or "Shoes",
                    "name": chosen_shoe.get("name") or chosen_shoe.get("title") or "Shoes",
                    "description": chosen_shoe.get("title") or chosen_shoe.get("name") or "Shoes",
                    "color": chosen_shoe.get("color") or "",
                    "clean_image_url": shoe_clean,
                    "image_url": shoe_clean,
                    "thumbnail_data_url": chosen_shoe.get("thumbnail_data_url") or shoe_clean,
                    "id": chosen_shoe.get("id"),
                    "closet_item_id": chosen_shoe.get("id")
                })
            if chosen_acc:
                acc_clean = chosen_acc.get("clean_image_url") or chosen_acc.get("reconstructed_image_url") or chosen_acc.get("cutout_url") or chosen_acc.get("thumbnail_data_url") or chosen_acc.get("image_url")
                items.append({
                    "role": "accessory",
                    "category": chosen_acc.get("category") or "Accessory",
                    "sub_category": chosen_acc.get("sub_category") or chosen_acc.get("item_type") or "",
                    "title": chosen_acc.get("title") or chosen_acc.get("name") or "Accessory",
                    "name": chosen_acc.get("name") or chosen_acc.get("title") or "Accessory",
                    "description": chosen_acc.get("title") or chosen_acc.get("name") or "Accessory",
                    "color": chosen_acc.get("color") or "",
                    "clean_image_url": acc_clean,
                    "image_url": acc_clean,
                    "thumbnail_data_url": chosen_acc.get("thumbnail_data_url") or acc_clean,
                    "id": chosen_acc.get("id"),
                    "closet_item_id": chosen_acc.get("id")
                })

            dress_title = dress.get("title") or dress.get("name") or "Outfit"
            vibe_label = style_dress_for.strip() if style_dress_for else ("יומיומי" if lang == "he" else "Daily Casual")
            if lang == "he":
                dress_name = f"מראה {vibe_label}: {dress_title}"
                dress_why = f"המלצה המבוססת על העדפת הסגנון {vibe_label}"
            else:
                dress_name = f"{vibe_label} Look: {dress_title}"
                dress_why = f"Recommended based on {vibe_label} style preference"
            all_outfits.append({
                "name": dress_name,
                "items": items,
                "why": dress_why,
                "confidence": min(0.95, 0.7 + score / 100),
                "_score": score,
                "_top_id": dress.get("id"),
                "_bottom_id": dress.get("id"),
                "_shoe_id": chosen_shoe.get("id") if chosen_shoe else None,
            })

    all_outfits.sort(key=lambda x: x["_score"], reverse=True)

    # Pass 1: Select distinct outfits prioritizing unique tops, unique bottoms, AND unique shoes
    seen_combos = set()
    used_top_ids = set()
    used_bottom_ids = set()
    used_shoe_ids = set()
    recs = []
    
    for o in all_outfits:
        item_ids = tuple(sorted([item["closet_item_id"] for item in o["items"] if item.get("closet_item_id")]))
        top_id = o.get("_top_id")
        bottom_id = o.get("_bottom_id")
        shoe_id = o.get("_shoe_id")
        
        if item_ids and item_ids not in seen_combos:
            top_ok = (top_id not in used_top_ids) or (len(used_top_ids) >= len(tops))
            bottom_ok = (bottom_id not in used_bottom_ids) or (len(used_bottom_ids) >= len(bottoms))
            shoe_ok = (shoe_id not in used_shoe_ids) or (len(used_shoe_ids) >= len(shoes)) or (shoe_id is None)
            
            if top_ok and bottom_ok and shoe_ok:
                seen_combos.add(item_ids)
                if top_id:
                    used_top_ids.add(top_id)
                if bottom_id:
                    used_bottom_ids.add(bottom_id)
                if shoe_id:
                    used_shoe_ids.add(shoe_id)
                recs.append(o)
                if len(recs) >= 1:
                    break

    # Pass 2: If no distinct outfit found, take first available combo
    if len(recs) < 1:
        for o in all_outfits:
            item_ids = tuple(sorted([item["closet_item_id"] for item in o["items"] if item.get("closet_item_id")]))
            if item_ids and item_ids not in seen_combos:
                seen_combos.add(item_ids)
                recs.append(o)
                if len(recs) >= 1:
                    break

    for r in recs:
        r.pop("_score", None)
        r.pop("_top_id", None)
        r.pop("_bottom_id", None)
        r.pop("_shoe_id", None)

    # Fallback if no full combination found, build the best possible complete outfit
    if not recs:
        items = []
        if tops:
            t = tops[0]
            items.append({"role": "top", "title": t.get("title") or "Top", "description": t.get("title") or "Top", "closet_item_id": t["id"]})
        elif dresses:
            d = dresses[0]
            items.append({"role": "dress", "title": d.get("title") or "Dress", "description": d.get("title") or "Dress", "closet_item_id": d["id"]})
        
        if bottoms and not dresses:
            b = bottoms[0]
            items.append({"role": "bottom", "title": b.get("title") or "Bottom", "description": b.get("title") or "Bottom", "closet_item_id": b["id"]})

        if shoes:
            sh = shoes[0]
            items.append({"role": "shoes", "title": sh.get("title") or "Shoes", "description": sh.get("title") or "Shoes", "closet_item_id": sh["id"]})

        if items:
            recs.append({
                "name": "מראה יומיומי מומלץ" if lang == "he" else "Daily outfit suggestion",
                "items": items,
                "why": "הצעה מותאמת אישית מתוך הפריטים הזמינים בארון שלך" if lang == "he" else "Curated suggestion based on available items in your closet",
                "confidence": 0.7,
            })

    reasoning = (
        f"הנה הצעות לבוש שנבחרו מהארון שלך עבור: {style_dress_for or 'יומיומי'}."
        if lang == "he"
        else f"Here are outfit recommendations curated from your closet for: {style_dress_for or 'casual'}."
    )
    return {
        "reasoning_summary": reasoning,
        "outfit_recommendations": recs
    }


def _get_target_weather(weather_ctx: dict[str, Any] | None, is_next_day: bool = True) -> dict[str, Any] | None:
    from app.services.weather_service import get_target_weather
    return get_target_weather(weather_ctx, is_next_day=is_next_day)



LOCALIZED_NOTIFICATIONS: dict[str, dict[str, Any]] = {
    "en": {
        "title": "Your {style} Outfit Proposal",
        "body": "Here is your {style} outfit curated for you {day}:\n{name} — {items}",
        "today": "today",
        "tomorrow": "tomorrow",
        "styles": {
            "casual": "Casual",
            "formal": "Formal",
            "sport": "Sport",
            "smart_casual": "Smart Casual",
            "business": "Business",
            "bohemian": "Bohemian",
            "minimalist": "Minimalist",
            "streetwear": "Streetwear",
            "vintage": "Vintage",
            "default": "Daily",
        },
    },
    "he": {
        "title": "הצעת הלבוש שלך: {style}",
        "body": "הנה הצעת הלבוש שנבחרה עבורך {day} בסגנון {style}:\n{name} — {items}",
        "today": "להיום",
        "tomorrow": "למחר",
        "styles": {
            "casual": "יומיומי",
            "formal": "רשמי",
            "sport": "ספורטיבי",
            "smart_casual": "סמארט קז'ואל",
            "business": "עסקי",
            "bohemian": "בוהמייני",
            "minimalist": "מינימליסטי",
            "streetwear": "אופנת רחוב",
            "vintage": "וינטג'",
            "default": "יומי",
        },
    },
    "ar": {
        "title": "مقترح إطلالتك: {style}",
        "body": "إليك مقترح إطلالتك {day} بأسلوب {style}:\n{name} — {items}",
        "today": "اليوم",
        "tomorrow": "للغد",
        "styles": {
            "casual": "كاجوال",
            "formal": "رسمي",
            "sport": "رياضي",
            "smart_casual": "سمارت كاجوال",
            "business": "عملي",
            "bohemian": "بوهيمي",
            "minimalist": "بسيط",
            "streetwear": "ستريت وير",
            "vintage": "فينتاج",
            "default": "اليومي",
        },
    },
    "es": {
        "title": "Tu propuesta de outfit: {style}",
        "body": "Aquí tienes tu outfit {style} seleccionado {day}:\n{name} — {items}",
        "today": "para hoy",
        "tomorrow": "para mañana",
        "styles": {
            "casual": "Casual",
            "formal": "Formal",
            "sport": "Deportivo",
            "smart_casual": "Smart Casual",
            "business": "Negocios",
            "bohemian": "Bohemio",
            "minimalist": "Minimalista",
            "streetwear": "Streetwear",
            "vintage": "Vintage",
            "default": "Diario",
        },
    },
    "fr": {
        "title": "Votre proposition de tenue : {style}",
        "body": "Voici votre tenue {style} sélectionnée {day} :\n{name} — {items}",
        "today": "pour aujourd'hui",
        "tomorrow": "pour demain",
        "styles": {
            "casual": "Décontracté",
            "formal": "Formel",
            "sport": "Sport",
            "smart_casual": "Smart Casual",
            "business": "Affaires",
            "bohemian": "Bohème",
            "minimalist": "Minimaliste",
            "streetwear": "Streetwear",
            "vintage": "Vintage",
            "default": "Quotidien",
        },
    },
    "de": {
        "title": "Dein Outfit-Vorschlag: {style}",
        "body": "Hier ist dein {style}-Outfit {day}:\n{name} — {items}",
        "today": "für heute",
        "tomorrow": "für morgen",
        "styles": {
            "casual": "Lässig",
            "formal": "Formal",
            "sport": "Sportlich",
            "smart_casual": "Smart Casual",
            "business": "Business",
            "bohemian": "Boho",
            "minimalist": "Minimalistisch",
            "streetwear": "Streetwear",
            "vintage": "Vintage",
            "default": "Täglich",
        },
    },
    "it": {
        "title": "La tua proposta di outfit: {style}",
        "body": "Ecco il tuo outfit {style} selezionato {day}:\n{name} — {items}",
        "today": "per oggi",
        "tomorrow": "per domani",
        "styles": {
            "casual": "Casual",
            "formal": "Formale",
            "sport": "Sportivo",
            "smart_casual": "Smart Casual",
            "business": "Business",
            "bohemian": "Boho",
            "minimalist": "Minimalista",
            "streetwear": "Streetwear",
            "vintage": "Vintage",
            "default": "Giornaliero",
        },
    },
    "pt": {
        "title": "A sua proposta de look: {style}",
        "body": "Aqui está o seu look {style} selecionado {day}:\n{name} — {items}",
        "today": "para hoje",
        "tomorrow": "para amanhã",
        "styles": {
            "casual": "Casual",
            "formal": "Formal",
            "sport": "Esportivo",
            "smart_casual": "Smart Casual",
            "business": "Negócios",
            "bohemian": "Boêmio",
            "minimalist": "Minimalista",
            "streetwear": "Streetwear",
            "vintage": "Vintage",
            "default": "Diário",
        },
    },
    "ru": {
        "title": "Ваш образ на выбор: {style}",
        "body": "Ваш {style} образ {day}:\n{name} — {items}",
        "today": "на сегодня",
        "tomorrow": "на завтра",
        "styles": {
            "casual": "повседневный",
            "formal": "формальный",
            "sport": "спортивный",
            "smart_casual": "смарт-кэжуал",
            "business": "деловой",
            "bohemian": "бохо",
            "minimalist": "минималистичный",
            "streetwear": "уличный",
            "vintage": "винтажный",
            "default": "ежедневный",
        },
    },
    "zh": {
        "title": "您的穿搭建议：{style}",
        "body": "为您定制的{day}{style}穿搭已准备就绪：\n{name} — {items}",
        "today": "今天",
        "tomorrow": "明天",
        "styles": {
            "casual": "休闲",
            "formal": "正装",
            "sport": "运动",
            "smart_casual": "商务休闲",
            "business": "商务",
            "bohemian": "波西米亚",
            "minimalist": "极简",
            "streetwear": "街头",
            "vintage": "复古",
            "default": "日常",
        },
    },
    "ja": {
        "title": "コーディネートのご提案：{style}",
        "body": "{day}の{style}コーディネートをご提案します：\n{name} — {items}",
        "today": "今日",
        "tomorrow": "明日",
        "styles": {
            "casual": "カジュアル",
            "formal": "フォーマル",
            "sport": "スポーツ",
            "smart_casual": "スマートカジュアル",
            "business": "ビジネス",
            "bohemian": "ボヘミアン",
            "minimalist": "ミニマル",
            "streetwear": "ストリートウェア",
            "vintage": "ヴィンテージ",
            "default": "デイリー",
        },
    },
    "hi": {
        "title": "आपका आउटफिट सुझाव: {style}",
        "body": "आपके लिए {day} का {style} आउटफिट:\n{name} — {items}",
        "today": "आज",
        "tomorrow": "कल",
        "styles": {
            "casual": "कैज़ुअल",
            "formal": "औपचारिक",
            "sport": "स्पोर्ट",
            "smart_casual": "स्मार्ट कैज़ुअल",
            "business": "बिजनेस",
            "bohemian": "बोहेमियन",
            "minimalist": "मिनिमलिस्ट",
            "streetwear": "स्ट्रीटवियर",
            "vintage": "विंटेज",
            "default": "दैनिक",
        },
    },
    "nl": {
        "title": "Jouw outfitvoorstel: {style}",
        "body": "Hier is jouw {style} outfit {day}:\n{name} — {items}",
        "today": "voor vandaag",
        "tomorrow": "voor morgen",
        "styles": {
            "casual": "Casual",
            "formal": "Formeel",
            "sport": "Sportief",
            "smart_casual": "Smart Casual",
            "business": "Zakelijk",
            "bohemian": "Boheems",
            "minimalist": "Minimalistisch",
            "streetwear": "Streetwear",
            "vintage": "Vintage",
            "default": "Dagelijks",
        },
    },
}


def get_localized_scheduler_notification(
    lang: str | None,
    style_option: str | None,
    is_next_day: bool,
    outfit_name: str,
    item_names: list[str],
) -> tuple[str, str]:
    normalized_lang = (lang or "en").lower().split("-")[0]
    loc = LOCALIZED_NOTIFICATIONS.get(normalized_lang) or LOCALIZED_NOTIFICATIONS["en"]

    style_key = (style_option or "default").lower().strip().replace(" ", "_")
    style_label = loc["styles"].get(style_key)
    if not style_label:
        style_label = style_option.title() if style_option else loc["styles"]["default"]

    day_label = loc["tomorrow"] if is_next_day else loc["today"]
    items_str = ", ".join(filter(None, item_names))

    title = loc["title"].format(style=style_label)
    body = loc["body"].format(
        style=style_label,
        day=day_label,
        name=outfit_name,
        items=items_str,
    )
    return title, body


async def check_scheduler_triggers() -> None:
    """Scan user scheduler preferences and trigger push notifications with outfit proposals."""
    try:
        db = get_db()

        # Query users with scheduler enabled
        cursor = db.users.find(
            {
                "scheduler_settings.enabled": True,
            }
        )

        async for user in cursor:
            try:
                user_id = user.get("id")
                if not user_id:
                    continue

                user_tier = get_user_tier(user)
                sched = user.get("scheduler_settings") or {}
                now = datetime.now(timezone.utc)

                # Convert current UTC time to user's local time based on their timezone
                user_timezone = sched.get("timezone") or "UTC"
                try:
                    from zoneinfo import ZoneInfo
                    user_tz_obj = ZoneInfo(user_timezone)
                    local_now = now.astimezone(user_tz_obj)
                except Exception:
                    user_tz_obj = timezone.utc
                    local_now = now

                current_day_str = local_now.strftime("%A").lower()
                today_local_str = local_now.strftime("%Y-%m-%d")

                # Parse notification time (supports "8:00" or "08:00")
                raw_notif_time = str(sched.get("time") or sched.get("notification_time") or "08:00").strip()
                try:
                    nh_s, nm_s = raw_notif_time.split(":", 1)
                    notif_h, notif_m = int(nh_s), int(nm_s)
                    if not (0 <= notif_h < 24 and 0 <= notif_m < 60):
                        notif_h, notif_m = 8, 0
                except Exception:
                    notif_h, notif_m = 8, 0
                norm_notif_time = f"{notif_h:02d}:{notif_m:02d}"

                notif_mins = notif_h * 60 + notif_m
                current_mins = local_now.hour * 60 + local_now.minute

                # Resilient 3-hour catch-up window: fire when current local time is at or up to 180 minutes
                # past the scheduled notification time, ensuring slow LLM calls for earlier users or container
                # restarts never cause a user's daily notification to be skipped for the day.
                diff_mins = current_mins - notif_mins
                if diff_mins < 0 or diff_mins > 180:
                    continue

                # Target date is ALWAYS tomorrow for scheduled daily outfit proposals
                is_next_day = True
                target_date = local_now + timedelta(days=1)
                target_date_str = target_date.strftime("%Y-%m-%d")

                # Idempotency check: ensure we only fire once per (today_local_str, norm_notif_time)
                trigger_key = f"{today_local_str}_{norm_notif_time}"
                if sched.get("last_trigger_key") == trigger_key:
                    continue

                # If last_trigger_key was not set yet (e.g. legacy user record), check if we already sent
                # a scheduled notification after today's scheduled time (unless the user changed their time).
                last_trig_time = sched.get("last_triggered_time")
                if last_trig_time in (None, norm_notif_time):
                    scheduled_local_dt = datetime(
                        local_now.year, local_now.month, local_now.day, notif_h, notif_m, 0, tzinfo=user_tz_obj
                    )
                    scheduled_utc_iso = (scheduled_local_dt.astimezone(timezone.utc) - timedelta(minutes=2)).isoformat()
                    existing_notif = None
                    try:
                        notif_op = db.simulated_notifications.find_one(
                            {
                                "user_id": user_id,
                                "payload.target_date": target_date_str,
                                "created_at": {"$gte": scheduled_utc_iso},
                            },
                            {"_id": 1},
                        )
                        if inspect.isawaitable(notif_op):
                            existing_notif = await notif_op
                    except Exception:
                        pass
                    if existing_notif:
                        try:
                            up_op = db.users.update_one(
                                {"id": user_id},
                                {
                                    "$set": {
                                        "scheduler_settings.last_trigger_key": trigger_key,
                                        "scheduler_settings.last_triggered_local_date": today_local_str,
                                        "scheduler_settings.last_triggered_time": norm_notif_time,
                                    }
                                },
                            )
                            if inspect.isawaitable(up_op):
                                await up_op
                        except Exception:
                            pass
                        continue

                # Check frequency
                frequency = (sched.get("frequency") or "everyday").strip().lower()
                chosen_weekday = (sched.get("weekday") or "monday").strip().lower()
                weekdays_order = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
                if frequency == "weekdays" and current_day_str in ("saturday", "sunday"):
                    continue
                if frequency == "weekends" and current_day_str not in ("saturday", "sunday"):
                    continue
                if frequency == "on_weekday" and current_day_str != chosen_weekday:
                    continue
                if frequency == "twice_a_week":
                    base_idx = weekdays_order.index(chosen_weekday) if chosen_weekday in weekdays_order else 0
                    second_day = weekdays_order[(base_idx + 3) % 7]
                    if current_day_str not in (chosen_weekday, second_day):
                        continue
                if frequency == "every_other_day":
                    yesterday_local_str = (local_now - timedelta(days=1)).strftime("%Y-%m-%d")
                    if (
                        sched.get("last_triggered_local_date") == yesterday_local_str
                        and last_trig_time == norm_notif_time
                    ):
                        continue

                # Free tier users consume 1 AI credit ONLY when eligible to fire now and closet has items
                if user_tier == "free":
                    try:
                        cnt_op = db.closet_items.count_documents({"user_id": user_id, "is_duplicate": {"$ne": True}})
                        if inspect.isawaitable(cnt_op):
                            cnt_val = await cnt_op
                            if isinstance(cnt_val, int) and cnt_val < 2:
                                logger.info("Skipping daily scheduled proposal for user %s: insufficient closet items (%d).", user_id, cnt_val)
                                continue
                    except Exception:
                        pass
                    from app.services.billing_service import deduct_user_credits
                    if not await deduct_user_credits(db, user, cost=1, operation="daily_proposal"):
                        logger.info("Skipping daily scheduled proposal for free user %s due to insufficient credits.", user_id)
                        continue

                # Claim trigger key immediately before slow LLM generation so overlapping/subsequent checks never double-fire
                claim_op = db.users.update_one(
                    {"id": user_id},
                    {
                        "$set": {
                            "scheduler_settings.last_trigger_key": trigger_key,
                            "scheduler_settings.last_triggered_local_date": today_local_str,
                            "scheduler_settings.last_triggered_time": norm_notif_time,
                            "scheduler_settings.last_triggered_at": now.isoformat(),
                        }
                    },
                )
                if inspect.isawaitable(claim_op):
                    await claim_op

                # Fetch weather (soft-fail)
                weather_ctx = None
                try:
                    from app.services.weather_service import weather_service
                    home = user.get("home_location") or {}
                    lat = home.get("lat")
                    lng = home.get("lng")
                    lang = user.get("preferred_language") or "en"
                    if lat is not None and lng is not None and weather_service is not None:
                        weather_ctx = await weather_service.fetch(float(lat), float(lng), lang=lang)
                except Exception as w_exc:
                    logger.warning("Failed to fetch weather for user %s: %s", user_id, w_exc)

                # Get weather for the target date (tomorrow)
                target_weather = _get_target_weather(weather_ctx, is_next_day=True)

                # Fetch calendar events for the target date (tomorrow)
                calendar_events = []
                try:
                    from app.services.calendar_service import calendar_service
                    local_start = datetime(target_date.year, target_date.month, target_date.day, 0, 0, 0, tzinfo=user_tz_obj)
                    local_end = datetime(target_date.year, target_date.month, target_date.day, 23, 59, 59, tzinfo=user_tz_obj)
                    time_min = local_start.astimezone(timezone.utc)
                    time_max = local_end.astimezone(timezone.utc)
                    
                    calendar_events = await calendar_service.get_events_for_user(
                        user,
                        time_min=time_min,
                        time_max=time_max
                    )
                except Exception as cal_exc:
                    logger.warning("Failed to fetch calendar events for user %s on %s: %s", user_id, target_date_str, cal_exc)

                from app.services.stylist_scheduler_brain import (
                    generate_scheduled_proposals,
                    get_recent_wardrobe_history,
                    resolve_scheduler_preferences,
                )
                prefs = resolve_scheduler_preferences(user)
                sched_style_option = prefs["style_option"]
                is_tags_filter = prefs["is_tags_filter"]
                filter_tags = prefs["filter_tags"] or None
                user_description = prefs["description"]
                style_option = prefs["effective_style"]
                
                # Sanitize user dict to prevent ObjectId JSON serialization errors
                user_clean = dict(user)
                user_clean.pop("_id", None)

                try:
                    try:
                        recent_weights, _ = await get_recent_wardrobe_history(user_id, target_date_str=target_date_str, lookback_days=14)
                        proposals_result = await generate_scheduled_proposals(
                            user_clean, 
                            style_option, 
                            weather=target_weather,
                            calendar_events=calendar_events,
                            target_date=target_date,
                            filter_tags=filter_tags,
                            is_tags_filter=is_tags_filter,
                            description=user_description,
                        )
                        proposals = proposals_result.get("outfit_recommendations") or []
                        if not proposals:
                            raise ValueError("No proposals returned from LLM brain")
                    except Exception as prop_exc:
                        logger.warning("Failed to generate scheduled proposals from LLM brain, falling back to rule-based: %s", prop_exc)
                        # Fallback to local rule-based scheduler
                        cursor_items = db.closet_items.find({"user_id": user_id})
                        closet_items = [d async for d in cursor_items]
                        respect_occ = sched.get("respect_occupation", True)
                        user_occ = (user.get("occupation") or "").strip()
                        fallback_result = _generate_fallback_advice(
                            closet_items,
                            style_option,
                            weather_ctx=target_weather,
                            filter_tags=filter_tags,
                            is_tags_filter=is_tags_filter,
                            occupation=user_occ if respect_occ else None,
                            respect_occupation=respect_occ,
                            lang=(user.get("preferred_language") or "en").lower().split("-")[0],
                            recent_item_weights=recent_weights if "recent_weights" in locals() else None,
                            target_date_str=target_date_str,
                            description=user_description,
                        )
                        proposals = fallback_result.get("outfit_recommendations") or []

                    if not proposals:
                        logger.info("No proposals generated for user %s, skipping", user_id)
                        continue

                    # Build localized notification title and body for single curated outfit (always for tomorrow)
                    user_lang = user.get("preferred_language") or "en"
                    prop = proposals[0]
                    outfit_name = prop.get("name") or "Daily Look"
                    items = prop.get("items", [])
                    item_names = [it.get("title") or it.get("name") or it.get("role", "") for it in items[:3]]

                    title, body = get_localized_scheduler_notification(
                        lang=user_lang,
                        style_option=style_option,
                        is_next_day=True,
                        outfit_name=outfit_name,
                        item_names=item_names,
                    )

                    # Persist curated proposal to daily_proposals collection for tomorrow (target_date_str)
                    prop_id = None
                    try:
                        if not items:
                            raise ValueError("Skipping persistence of empty daily proposal")
                        import uuid
                        from app.services.stylist_scheduler_brain import compute_outfit_harmony_score

                        prop_id = f"prop_{uuid.uuid4().hex[:12]}"
                        up_many_op = db.daily_proposals.update_many(
                            {"user_id": user_id, "date": target_date_str},
                            {"$set": {"replaced": True, "dismissed": True}},
                        )
                        if inspect.isawaitable(up_many_op):
                            await up_many_op
                        sched_weather_desc = (
                            (target_weather.get("description") or target_weather.get("condition"))
                            if isinstance(target_weather, dict)
                            else None
                        )
                        sched_temp = None
                        if isinstance(target_weather, dict) and target_weather.get("temp_c") is not None:
                            try:
                                sched_temp = round(float(target_weather["temp_c"]))
                            except (TypeError, ValueError):
                                sched_temp = None
                        prop_doc = {
                            "id": prop_id,
                            "user_id": user_id,
                            "date": target_date_str,
                            "language": (user_lang or "en").lower().split("-")[0],
                            "title": outfit_name,
                            "description": prop.get("why") or "Curated based on your style profile, tomorrow's weather conditions, and closet harmony.",
                            "weather_summary": sched_weather_desc,
                            "temperature": sched_temp,
                            "items": [
                                {
                                    "id": it.get("closet_item_id") or it.get("id"),
                                    "closet_item_id": it.get("closet_item_id") or it.get("id"),
                                    "role": it.get("role") or it.get("category") or "item",
                                    "name": it.get("title") or it.get("name") or it.get("description") or "Garment",
                                    "category": it.get("category") or it.get("role"),
                                    "image_url": it.get("clean_image_url") or it.get("image_url") or it.get("thumbnail_data_url"),
                                }
                                for it in items
                            ],
                            "harmony_score": compute_outfit_harmony_score(items, weather=target_weather, occasion=style_option),
                            "worn": False,
                            "liked": False,
                            "dismissed": False,
                            "created_at": datetime.now(timezone.utc).isoformat(),
                            "updated_at": datetime.now(timezone.utc).isoformat(),
                        }
                        ins_op = db.daily_proposals.insert_one(prop_doc)
                        if inspect.isawaitable(ins_op):
                            await ins_op

                        suggested_cids = [it.get("id") or it.get("closet_item_id") for it in prop_doc.get("items", []) if it.get("id") or it.get("closet_item_id")]
                        if suggested_cids:
                            try:
                                cl_op = db.closet_items.update_many(
                                    {"id": {"$in": suggested_cids}, "user_id": user_id},
                                    {"$set": {"last_suggested_at": target_date_str, "updated_at": datetime.now(timezone.utc).isoformat()}}
                                )
                                if inspect.isawaitable(cl_op):
                                    await cl_op
                            except Exception as sug_err:
                                logger.warning("Failed to update last_suggested_at in scheduler: %s", sug_err)
                    except Exception as p_save_err:
                        logger.warning("Failed to save scheduled daily proposal to db: %s", p_save_err)

                    # Serialize lightweight proposal objects (no heavy image base64 strings)
                    lightweight_proposals = []
                    for prop in proposals[:1]:
                        p_copy = {
                            "id": prop_id,
                            "name": prop.get("name"),
                            "title": prop.get("name"),
                            "reasoning": prop.get("reasoning"),
                            "why": prop.get("why"),
                            "items": [
                                {
                                    "id": it.get("closet_item_id") or it.get("id"),
                                    "closet_item_id": it.get("closet_item_id") or it.get("id"),
                                    "title": it.get("title") or it.get("name") or it.get("description"),
                                    "name": it.get("name") or it.get("title") or it.get("description"),
                                    "description": it.get("description") or it.get("title") or it.get("name"),
                                    "role": it.get("role") or it.get("category"),
                                    "category": it.get("category") or it.get("role"),
                                    "clean_image_url": it.get("clean_image_url") if (isinstance(it.get("clean_image_url"), str) and not it.get("clean_image_url", "").startswith("data:")) else None,
                                    "image_url": it.get("image_url") if (isinstance(it.get("image_url"), str) and not it.get("image_url", "").startswith("data:")) else None,
                                    "thumbnail_data_url": it.get("thumbnail_data_url") if (isinstance(it.get("thumbnail_data_url"), str) and not it.get("thumbnail_data_url", "").startswith("data:")) else None,
                                    "color": it.get("color"),
                                }
                                for it in prop.get("items", [])
                            ]
                        }
                        lightweight_proposals.append(p_copy)

                    payload = {
                        "url": f"/stylist?tab=match&date={target_date_str}&view=proposal", 
                        "target_date": target_date_str,
                        "tag": f"daily-suggestions-{target_date_str}",
                        "source": "scheduler",
                        "proposals": lightweight_proposals
                    }
                    await send_push_notification(user_id, title, body, payload)
                    try:
                        from app.services.sync_service import broadcast_sync_event
                        await broadcast_sync_event(
                            user_id,
                            "daily_suggestions_updated",
                            {"proposal_id": prop_id, "date": target_date_str},
                        )
                    except Exception:
                        pass
                    logger.info("Sent scheduled notification to user %s for %s", user_id, target_date_str)

                except Exception as trigger_exc:
                    logger.warning("Failed to process notification generation/sending for user %s: %s", user_id, trigger_exc)

            except Exception as user_exc:
                logger.warning("Error processing scheduler for user %s: %s", user.get("id"), user_exc)

    except Exception as exc:
        logger.warning("Error checking scheduler triggers: %s", exc)


def start_scheduler() -> None:
    """Start the APScheduler singleton. Safe to call multiple times."""
    global _scheduler
    if _scheduler and _scheduler.running:
        return

    _scheduler = AsyncIOScheduler(timezone="UTC")

    # User scheduling check (runs every minute)
    _scheduler.add_job(
        check_scheduler_triggers,
        IntervalTrigger(minutes=1),
        id="scheduler_triggers_check",
        replace_existing=True,
        misfire_grace_time=300,
        coalesce=True,
    )

    # Trend-Scout daily run
    if settings.TREND_SCOUT_ENABLED:
        hour, minute = _parse_hhmm(settings.TREND_SCOUT_SCHEDULE_UTC)
        _scheduler.add_job(
            _safe_run,
            CronTrigger(hour=hour, minute=minute, timezone="UTC"),
            id="trend_scout_daily",
            replace_existing=True,
            misfire_grace_time=3600,
        )
        logger.info(
            "Trend-Scout daily scheduled (at %02d:%02d UTC)", hour, minute
        )

        # If enabled via TREND_SCOUT_RUN_ON_STARTUP, run one safe verification on boot
        if settings.TREND_SCOUT_RUN_ON_STARTUP:
            asyncio.create_task(_safe_run())
            logger.info("Trend-Scout startup run triggered in background")

        # Trend-Scout weekly refresh: fires once a week on Sunday at 10:00 AM local time (defaulting to 07:00 UTC)
        _scheduler.add_job(
            _safe_weekly_run,
            CronTrigger(day_of_week="sun", hour=hour, minute=minute, timezone="UTC"),
            id="trend_scout_weekly_refresh",
            replace_existing=True,
            misfire_grace_time=3600,
        )
        logger.info("Trend-Scout weekly refresh scheduled: every Sunday at %02d:%02d UTC (10:00 AM local time)", hour, minute)

    # Credit cleanup: expire old free credits (daily at 02:00 UTC)
    # Free credits expire after 30 days per Pricing-Plane.md requirement
    _scheduler.add_job(
        _expire_old_free_credits_job,
        CronTrigger(hour=2, minute=0, timezone="UTC"),
        id="expire_old_free_credits_daily",
        replace_existing=True,
        misfire_grace_time=300,  # 5 minute grace period
    )
    logger.info("Credit cleanup job scheduled: daily at 02:00 UTC to expire free credits over 30 days old")
    
    # Trial cleanup: remove expired trial accounts (runs shortly after credit cleanup)
    _scheduler.add_job(
        _cleanup_expired_trials_job,
        CronTrigger(hour=2, minute=15, timezone="UTC"),  # 15 minutes after credit cleanup
        id="cleanup_expired_trials_daily",
        replace_existing=True,
        misfire_grace_time=300,
    )
    logger.info("Trial cleanup job scheduled: daily at 02:15 UTC to expire and revert trial accounts")

    # Pre-expiry reminders for trial, monthly, and yearly subscriptions (daily at 08:00 UTC)
    _scheduler.add_job(
        _subscription_pre_expiry_notifications_job,
        CronTrigger(hour=8, minute=0, timezone="UTC"),
        id="subscription_pre_expiry_notifications_daily",
        replace_existing=True,
        misfire_grace_time=3600,
    )
    logger.info("Subscription pre-expiry reminders scheduled: daily at 08:00 UTC")



    # Experts Campaign Platform
    _scheduler.add_job(
        activate_scheduled_campaigns,
        IntervalTrigger(minutes=5),
        id="campaign_activate",
        replace_existing=True,
        max_instances=1,
    )
    _scheduler.add_job(
        expire_overdue_campaigns,
        IntervalTrigger(minutes=15),
        id="campaign_expire",
        replace_existing=True,
        max_instances=1,
    )

    _scheduler.start()
    logger.info("DressApp Scheduler singleton started")


def shutdown_scheduler() -> None:
    global _scheduler
    if _scheduler and _scheduler.running:
        try:
            _scheduler.shutdown(wait=False)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Scheduler shutdown error: %s", exc)
    _scheduler = None