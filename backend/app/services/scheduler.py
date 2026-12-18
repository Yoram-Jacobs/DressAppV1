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
    """Generate aesthetically evaluated deterministic outfit recommendations via Outfit Assembler."""
    if not closet_items:
        return {
            "reasoning_summary": "No clothing items available in closet.",
            "outfit_recommendations": [],
        }

    from app.services.outfit_assembler import assemble_deterministic_outfit

    assembled = assemble_deterministic_outfit(
        closet_items,
        user_profile={
            "occupation": occupation,
            "scheduler_settings": {"respect_occupation": respect_occupation},
        },
        weather=weather_ctx,
        occasion=style_dress_for or "daily",
        date_str=target_date_str,
        filter_tags=filter_tags,
        is_tags_filter=is_tags_filter,
        occupation=occupation,
        respect_occupation=respect_occupation,
        user_description=description,
        recent_item_weights=recent_item_weights,
        exclude_item_ids=exclude_item_ids,
        accessory_probability=1.0,
    )
    items = assembled["hydrated_items"]
    recs: list[dict[str, Any]] = []
    if items:
        vibe_label = style_dress_for.strip() if style_dress_for else ("יומיומי" if lang == "he" else "Daily Casual")
        primary = next((it for it in items if it.get("role") in ("top", "dress")), items[0])
        bottom = next((it for it in items if it.get("role") == "bottom"), None)
        primary_title = primary.get("title") or primary.get("name") or "Outfit"
        if bottom:
            bottom_title = bottom.get("title") or bottom.get("name") or "Bottom"
            if lang == "he":
                outfit_name = f"מראה {vibe_label}: {primary_title} ו-{bottom_title}"
                outfit_why = f"המלצה המבוססת על העדפת הסגנון {vibe_label}"
            else:
                outfit_name = f"{vibe_label} Outfit: {primary_title} & {bottom_title}"
                outfit_why = f"Recommended based on {vibe_label} style preference"
        elif lang == "he":
            outfit_name = f"מראה {vibe_label}: {primary_title}"
            outfit_why = f"המלצה המבוססת על העדפת הסגנון {vibe_label}"
        else:
            outfit_name = f"{vibe_label} Look: {primary_title}"
            outfit_why = f"Recommended based on {vibe_label} style preference"

        harmony = int(assembled.get("harmony_score", 85))
        confidence = round(min(0.96, max(0.7, harmony / 100.0)), 2)
        recs.append({
            "name": outfit_name,
            "items": items,
            "why": outfit_why,
            "confidence": confidence,
            "aesthetic_evaluation": assembled["evaluation"],
        })

    reasoning = (
        f"הנה הצעות לבוש שנבחרו מהארון שלך עבור: {style_dress_for or 'יומיומי'}."
        if lang == "he"
        else f"Here are outfit recommendations curated from your closet for: {style_dress_for or 'casual'}."
    )
    return {
        "reasoning_summary": reasoning,
        "outfit_recommendations": recs,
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

                from app.services.styling_context import StylingContext
                from app.services.stylist_scheduler_brain import (
                    generate_scheduled_proposals,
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

                ctx = await StylingContext.build(
                    user_clean,
                    intent="scheduled_proposal",
                    occasion=style_option,
                    target_date=target_date_str,
                    include_weather=True,
                    include_calendar=True,
                    include_rotation=True,
                    lookback_days=14,
                    filter_tags=filter_tags,
                    is_tags_filter=is_tags_filter,
                    description=user_description,
                )
                target_weather = ctx.weather
                calendar_events = ctx.calendar_events
                recent_weights = dict(ctx.recent_item_weights)

                try:
                    try:
                        proposals_result = await generate_scheduled_proposals(
                            user_clean,
                            style_option,
                            weather=target_weather,
                            calendar_events=calendar_events,
                            target_date=target_date,
                            filter_tags=filter_tags,
                            is_tags_filter=is_tags_filter,
                            description=user_description,
                            styling_context=ctx,
                        )
                        proposals = proposals_result.get("outfit_recommendations") or []
                        if not proposals:
                            raise ValueError("No proposals returned from LLM brain")
                    except Exception as prop_exc:
                        logger.warning("Failed to generate scheduled proposals from LLM brain, falling back to rule-based: %s", prop_exc)
                        respect_occ = sched.get("respect_occupation", True)
                        user_occ = (user.get("occupation") or "").strip()
                        fallback_result = _generate_fallback_advice(
                            ctx.eligible_garments,
                            style_option,
                            weather_ctx=target_weather,
                            filter_tags=filter_tags,
                            is_tags_filter=is_tags_filter,
                            occupation=user_occ if respect_occ else None,
                            respect_occupation=respect_occ,
                            lang=ctx.language,
                            recent_item_weights=recent_weights,
                            target_date_str=target_date_str,
                            description=user_description,
                        )
                        proposals = fallback_result.get("outfit_recommendations") or []

                    if not proposals:
                        logger.info("No proposals generated for user %s, skipping", user_id)
                        if user_tier == "free":
                            try:
                                from app.services.billing_service import refund_user_credits
                                await refund_user_credits(db, user_id, 1, credit_type="free_daily_quota")
                            except Exception as ref_exc:
                                logger.warning("Failed to refund daily_proposal credit for free user %s: %s", user_id, ref_exc)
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