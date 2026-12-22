"""Deep module owning daily outfit proposal lookup, language validation, persistence, and generation."""
from __future__ import annotations

import inspect
import logging
import random
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException

from app.db.database import get_db
from app.services import i18n
from app.services.styling_context import StylingContext, resolve_best_item_image
from app.services.stylist_scheduler_brain import (
    generate_scheduled_proposals,
    norm_category,
    resolve_scheduler_preferences,
)

logger = logging.getLogger("dressapp.daily_proposal_service")


async def _maybe_await(value: Any) -> Any:
    if inspect.isawaitable(value):
        return await value
    return value


def resolve_user_dates(user: dict[str, Any] | None) -> tuple[str, str]:
    """Return (today_str, tomorrow_str) in the user's configured timezone (UTC fallback)."""
    sched = (user or {}).get("scheduler_settings") or {}
    user_tz = sched.get("timezone") or "UTC"
    try:
        from zoneinfo import ZoneInfo

        local_now = datetime.now(timezone.utc).astimezone(ZoneInfo(user_tz))
    except Exception:
        local_now = datetime.now(timezone.utc)
    today_str = local_now.strftime("%Y-%m-%d")
    tomorrow_str = (local_now + timedelta(days=1)).strftime("%Y-%m-%d")
    return today_str, tomorrow_str


def _resolve_effective_style(user: dict[str, Any], occasion: str | None = None) -> str:
    return resolve_scheduler_preferences(user, occasion=occasion)["effective_style"]


def has_proposal_language_mismatch(doc: dict[str, Any] | None, user_lang: str | None) -> bool:
    """Return True when a proposal's explicit language or title script does not match user_lang."""
    if not doc or not isinstance(doc, dict):
        return False
    norm_lang = (user_lang or "en").lower().split("-")[0]
    prop_lang = doc.get("language")
    if prop_lang and str(prop_lang).lower().split("-")[0] != norm_lang:
        return True

    title = str(doc.get("title") or "")
    has_he = any("\u0590" <= ch <= "\u05ea" for ch in title)
    has_ar = any("\u0600" <= ch <= "\u06ff" for ch in title)
    has_ru = any("\u0400" <= ch <= "\u04ff" for ch in title)
    has_zh = any("\u4e00" <= ch <= "\u9fff" for ch in title)
    has_ja = any(("\u3040" <= ch <= "\u30ff") or ("\u4e00" <= ch <= "\u9fff") for ch in title)

    if norm_lang == "he" and not has_he:
        return True
    if norm_lang == "ar" and not has_ar:
        return True
    if norm_lang == "ru" and not has_ru:
        return True
    if norm_lang in ("zh", "ja") and not (has_zh or has_ja):
        return True
    if norm_lang not in ("he", "ar") and (has_he or has_ar):
        return True
    return False


async def maybe_upgrade_bare_proposal_description(
    db: Any, doc: dict[str, Any] | None, user: dict[str, Any]
) -> dict[str, Any] | None:
    """Replace legacy bare item-list descriptions (e.g. 'Curated outfit, including ...') with rich curated rationale."""
    if not doc or not isinstance(doc, dict) or not doc.get("items"):
        return doc
    desc = str(doc.get("description") or "").strip()
    try:
        from app.services.stylist_qa_engine import _BARE_LIST_PREFIX_RE, _build_curated_rationale

        if desc and not _BARE_LIST_PREFIX_RE.match(desc):
            return doc
        user_lang = ((user or {}).get("preferred_language") or "en").lower().split("-")[0]
        sched_ctx = (user or {}).get("scheduler_settings") or {}
        home_loc = (user or {}).get("home_location") or {}
        loc_str = home_loc.get("city") or home_loc.get("address") if isinstance(home_loc, dict) else None
        weather_ctx = (
            {
                "temp_c": doc.get("temperature"),
                "condition": doc.get("weather_summary") or "",
                "description": doc.get("weather_summary") or "",
            }
            if (doc.get("temperature") is not None or doc.get("weather_summary"))
            else None
        )
        built = _build_curated_rationale(
            doc.get("items") or [],
            doc.get("occasion") or doc.get("title") or "",
            lang=user_lang,
            weather=weather_ctx,
            location=loc_str,
            occupation=user.get("occupation") if sched_ctx.get("respect_occupation", True) else None,
            filter_tags=sched_ctx.get("filter_tags") if sched_ctx.get("tags_mode") else None,
        )
        if built and built != desc:
            doc["description"] = built
            if doc.get("id"):
                await _maybe_await(
                    db.daily_proposals.update_one(
                        {"id": doc["id"], "user_id": user["id"]},
                        {"$set": {"description": built}},
                    )
                )
    except Exception as exc:  # noqa: BLE001
        logger.debug("Upgrade bare proposal description skipped: %s", exc)
    return doc


async def _prune_deleted_proposal_items(
    db: Any, doc: dict[str, Any] | None, user_id: str
) -> dict[str, Any] | None:
    """Drop items whose backing closet document was deleted and backfill image_url when missing."""
    if not doc or not isinstance(doc, dict):
        return doc
    raw_items = doc.get("items") or []
    if not raw_items or not hasattr(db, "closet_items"):
        return doc
    item_ids = [
        str(it.get("closet_item_id") or it.get("id"))
        for it in raw_items
        if isinstance(it, dict) and (it.get("closet_item_id") or it.get("id"))
    ]
    if not item_ids:
        return doc
    try:
        cursor = db.closet_items.find(
            {"id": {"$in": item_ids}, "user_id": user_id},
            {
                "_id": 0,
                "id": 1,
                "clean_image_url": 1,
                "reconstructed_image_url": 1,
                "thumbnail_data_url": 1,
                "image_url": 1,
            },
        )
        if hasattr(cursor, "to_list"):
            found_docs = await _maybe_await(cursor.to_list(length=len(item_ids) + 5))
        else:
            found_docs = await _maybe_await(cursor)
        if not isinstance(found_docs, list):
            return doc
        by_id = {str(d["id"]): d for d in found_docs if isinstance(d, dict) and d.get("id")}
    except Exception as exc:  # noqa: BLE001
        logger.debug("Prune deleted proposal items skipped: %s", exc)
        return doc

    kept: list[dict[str, Any]] = []
    dropped_any = False
    for it in raw_items:
        if not isinstance(it, dict):
            continue
        cid = it.get("closet_item_id") or it.get("id")
        if not cid:
            kept.append(it)
            continue
        live = by_id.get(str(cid))
        if not live:
            # Skip deleted closet items so proposals never render blank ghost cards.
            dropped_any = True
            continue
        if not it.get("image_url"):
            best = resolve_best_item_image(live)
            if best:
                it = {**it, "image_url": best}
        kept.append(it)
    out = {**doc, "items": kept}
    if dropped_any:
        # Clear stale description so maybe_upgrade_bare_proposal_description regenerates
        # an accurate rationale matching only the live garments.
        out["description"] = ""
    return out


async def find_active_daily_proposal(
    db: Any,
    user: dict[str, Any],
    *,
    date: str | None = None,
    upgrade_bare_description: bool = True,
) -> dict[str, Any]:
    """Find the active non-dismissed daily proposal (explicit date, else tomorrow-then-today)."""
    today_str, tomorrow_str = resolve_user_dates(user)
    user_id = user["id"]

    if date:
        doc = await _maybe_await(
            db.daily_proposals.find_one(
                {"user_id": user_id, "date": date, "dismissed": {"$ne": True}},
                {"_id": 0},
                sort=[("worn", -1), ("created_at", -1)],
            )
        )
        doc = await _prune_deleted_proposal_items(db, doc, user_id)
        has_items = bool(doc and len(doc.get("items") or []) > 0)
        if has_items and upgrade_bare_description:
            doc = await maybe_upgrade_bare_proposal_description(db, doc, user)
        return {
            "proposal": doc if has_items else None,
            "target_date": date,
            "is_next_day": False,
            "all_proposals": [doc] if has_items else [],
            "today_str": today_str,
            "tomorrow_str": tomorrow_str,
        }

    tom_doc = await _maybe_await(
        db.daily_proposals.find_one(
            {"user_id": user_id, "date": tomorrow_str, "dismissed": {"$ne": True}},
            {"_id": 0},
            sort=[("worn", -1), ("created_at", -1)],
        )
    )
    tom_doc = await _prune_deleted_proposal_items(db, tom_doc, user_id)
    if tom_doc and len(tom_doc.get("items") or []) > 0 and upgrade_bare_description:
        tom_doc = await maybe_upgrade_bare_proposal_description(db, tom_doc, user)

    today_doc = await _maybe_await(
        db.daily_proposals.find_one(
            {"user_id": user_id, "date": today_str, "dismissed": {"$ne": True}},
            {"_id": 0},
            sort=[("worn", -1), ("created_at", -1)],
        )
    )
    today_doc = await _prune_deleted_proposal_items(db, today_doc, user_id)
    if today_doc and len(today_doc.get("items") or []) > 0 and upgrade_bare_description:
        today_doc = await maybe_upgrade_bare_proposal_description(db, today_doc, user)

    tom_valid = bool(tom_doc and len(tom_doc.get("items") or []) > 0)
    today_valid = bool(today_doc and len(today_doc.get("items") or []) > 0)
    all_proposals = [p for p in [today_doc, tom_doc] if p and len(p.get("items") or []) > 0]

    if tom_valid:
        return {
            "proposal": tom_doc,
            "target_date": tomorrow_str,
            "is_next_day": True,
            "all_proposals": all_proposals,
            "today_str": today_str,
            "tomorrow_str": tomorrow_str,
        }

    if today_valid:
        return {
            "proposal": today_doc,
            "target_date": today_str,
            "is_next_day": False,
            "all_proposals": all_proposals,
            "today_str": today_str,
            "tomorrow_str": tomorrow_str,
        }

    return {
        "proposal": None,
        "target_date": tomorrow_str,
        "is_next_day": True,
        "all_proposals": [],
        "today_str": today_str,
        "tomorrow_str": tomorrow_str,
    }


def _normalize_persisted_item(it: dict[str, Any]) -> dict[str, Any]:
    cid = it.get("id") or it.get("closet_item_id")
    return {
        "id": cid,
        "closet_item_id": it.get("closet_item_id") or cid,
        "role": it.get("role") or norm_category(it.get("category")) or "item",
        "name": it.get("title") or it.get("name") or it.get("description") or "Garment",
        "category": it.get("category") or it.get("role"),
        "image_url": (
            it.get("image_url")
            or it.get("clean_image_url")
            or it.get("thumbnail_data_url")
            or resolve_best_item_image(it)
        ),
    }


async def persist_daily_proposal(
    db: Any,
    *,
    user: dict[str, Any],
    date_str: str,
    items: list[dict[str, Any]],
    title: str,
    description: str,
    weather: dict[str, Any] | None = None,
    occasion: str = "daily",
    location: str | None = None,
    closet_items: list[dict[str, Any]] | None = None,
    recent_item_weights: dict[str, Any] | None = None,
    filter_tags: list[str] | None = None,
    is_tags_filter: bool = False,
    user_description: str | None = None,
    precomputed_eval: dict[str, Any] | None = None,
    already_repaired: bool = False,
    ai_generated: bool = False,
    replace_existing: bool = False,
    unwear_existing: bool = False,
    proposal_id: str | None = None,
) -> dict[str, Any]:
    """Persist a daily proposal with canonical schema, single aesthetic repair/eval pass, and rotation tracking."""
    from app.services.outfit_aesthetics import evaluate_outfit_aesthetics, repair_outfit_aesthetics
    from app.services.outfit_assembler import sort_outfit_items_anatomically
    from app.services.stylist_qa_engine import _BARE_LIST_PREFIX_RE, _build_curated_rationale

    user_id = user["id"]
    user_lang = ((user or {}).get("preferred_language") or "en").lower().split("-")[0]
    sched_ctx = (user or {}).get("scheduler_settings") or {}
    docs_by_id = {
        str(it.get("id")): it for it in (closet_items or []) if isinstance(it, dict) and it.get("id")
    }

    has_precomputed = isinstance(precomputed_eval, dict) and "harmony_score" in precomputed_eval
    if already_repaired and has_precomputed:
        proposal_eval: dict[str, Any] = dict(precomputed_eval)  # type: ignore[arg-type]
        selected_items = [_normalize_persisted_item(it) for it in items]
    elif closet_items:
        score_inputs = [
            {**docs_by_id.get(str(sel.get("id") or sel.get("closet_item_id") or ""), {}), **sel}
            for sel in items
        ]
        repaired_inputs, proposal_eval = repair_outfit_aesthetics(
            score_inputs,
            closet_items,
            user_profile=user,
            weather=weather,
            location=location,
            occasion=occasion,
            recent_item_weights=recent_item_weights,
            filter_tags=filter_tags,
            is_tags_filter=is_tags_filter,
            user_description=user_description,
        )
        selected_items = [_normalize_persisted_item(it) for it in repaired_inputs]
    elif has_precomputed:
        proposal_eval = dict(precomputed_eval)  # type: ignore[arg-type]
        selected_items = [_normalize_persisted_item(it) for it in items]
    else:
        eval_inputs = [
            {**docs_by_id.get(str(sel.get("id") or sel.get("closet_item_id") or ""), {}), **sel}
            for sel in items
        ]
        proposal_eval = evaluate_outfit_aesthetics(
            eval_inputs,
            user_profile=user,
            weather=weather,
            location=location,
            occasion=occasion,
        )
        selected_items = [_normalize_persisted_item(it) for it in items]

    sort_outfit_items_anatomically(selected_items, raw_by_id=docs_by_id)
    proposal_harmony = int(proposal_eval.get("harmony_score", 85))

    proposal_desc = str(description or "").strip()
    if not ai_generated or not proposal_desc or _BARE_LIST_PREFIX_RE.match(proposal_desc):
        try:
            built_desc = _build_curated_rationale(
                selected_items,
                occasion or "",
                lang=user_lang,
                weather=weather,
                location=location,
                occupation=user.get("occupation") if sched_ctx.get("respect_occupation", True) else None,
                filter_tags=filter_tags if is_tags_filter else None,
            )
            if built_desc:
                proposal_desc = built_desc
        except Exception as desc_exc:  # noqa: BLE001
            logger.debug("Fallback curated rationale build skipped: %s", desc_exc)

    gap_note = proposal_eval.get("wardrobe_gap_note")
    if gap_note and str(gap_note) not in proposal_desc:
        proposal_desc = f"{proposal_desc} {gap_note}".strip()

    weather_summary_val: str | None = None
    temp_val: int | None = None
    if isinstance(weather, dict):
        raw_desc = weather.get("description") or weather.get("condition")
        if raw_desc:
            weather_summary_val = str(raw_desc).strip()
        if weather.get("temp_c") is not None:
            try:
                temp_val = round(float(weather["temp_c"]))
            except (TypeError, ValueError):
                temp_val = None

    if replace_existing:
        replace_fields: dict[str, Any] = {"replaced": True, "dismissed": True}
        if unwear_existing:
            replace_fields["worn"] = False
        await _maybe_await(
            db.daily_proposals.update_many(
                {"user_id": user_id, "date": date_str},
                {"$set": replace_fields},
            )
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    proposal = {
        "id": proposal_id or f"prop_{uuid.uuid4().hex[:12]}",
        "user_id": user_id,
        "date": date_str,
        "language": user_lang,
        "title": title,
        "description": proposal_desc,
        "weather_summary": weather_summary_val,
        "temperature": temp_val,
        "items": selected_items,
        "harmony_score": proposal_harmony,
        "aesthetic_evaluation": proposal_eval,
        "worn": False,
        "liked": False,
        "dismissed": False,
        "created_at": now_iso,
        "updated_at": now_iso,
    }

    await _maybe_await(db.daily_proposals.insert_one(proposal))

    suggested_cids = [
        it.get("id") or it.get("closet_item_id")
        for it in selected_items
        if it.get("id") or it.get("closet_item_id")
    ]
    if suggested_cids:
        try:
            await _maybe_await(
                db.closet_items.update_many(
                    {"id": {"$in": suggested_cids}, "user_id": user_id},
                    {"$set": {"last_suggested_at": date_str, "updated_at": now_iso}},
                )
            )
        except Exception as sug_err:  # noqa: BLE001
            logger.warning("Failed to update last_suggested_at on closet items: %s", sug_err)

    return {k: v for k, v in proposal.items() if k != "_id"}


async def generate_and_save_daily_proposal(
    user: dict[str, Any],
    date_str: str,
    *,
    force: bool = False,
    occasion: str = "daily",
    db: Any | None = None,
    generator: Any | None = None,
) -> dict[str, Any]:
    """Pick or generate a diverse daily outfit from the user's closet and persist it canonically."""
    resolved_db = db if db is not None else get_db()
    resolved_generator = generator if generator is not None else generate_scheduled_proposals
    effective_occasion = _resolve_effective_style(user, occasion)

    if not force:
        existing = await _maybe_await(
            resolved_db.daily_proposals.find_one(
                {"user_id": user["id"], "date": date_str, "dismissed": {"$ne": True}},
                {"_id": 0},
                sort=[("created_at", -1)],
            )
        )
        if existing and len(existing.get("items") or []) > 0:
            return existing

    prefs = resolve_scheduler_preferences(user, occasion=occasion)
    is_tags_mode = prefs["is_tags_filter"]
    filter_tags = prefs["filter_tags"]
    user_description = prefs["description"]

    past_item_ids: set[str] = set()
    past_proposals_cursor = resolved_db.daily_proposals.find({"user_id": user["id"], "date": date_str})
    past_proposals = [doc async for doc in past_proposals_cursor]
    for pdp in past_proposals:
        for it in pdp.get("items") or []:
            if it.get("id"):
                past_item_ids.add(str(it["id"]))
            if it.get("closet_item_id"):
                past_item_ids.add(str(it["closet_item_id"]))

    ctx = await StylingContext.build(
        user,
        intent="daily_proposal",
        occasion=effective_occasion,
        target_date=date_str,
        include_weather=True,
        include_calendar=True,
        include_rotation=True,
        lookback_days=14,
        exclude_item_ids=past_item_ids,
        filter_tags=filter_tags,
        is_tags_filter=is_tags_mode,
        description=user_description,
    )
    if len(ctx.all_garments) < 2:
        raise HTTPException(
            status_code=400,
            detail="closet_empty: At least 2 closet items are required to generate a daily proposal.",
        )

    from app.services.credit_manager import charge_credits

    charge_receipt = await charge_credits(resolved_db, user, cost=1, operation="daily_proposal")

    target_weather = ctx.weather
    recent_item_weights = dict(ctx.recent_item_weights)
    past_item_ids.update(recent_item_weights.keys())
    items = list(ctx.eligible_garments)

    user_lang = ctx.language
    user_gender = ctx.user_gender
    location_str = ctx.location
    sched_ctx = user.get("scheduler_settings") or {}

    selected_items: list[dict[str, Any]] = []
    proposal_title = "Look of the Day"
    proposal_desc = "Curated based on your style profile, weather conditions, and closet harmony."
    proposal_eval: dict[str, Any] | None = None
    ai_generated = False
    already_repaired = False

    try:
        scheduler_res = await resolved_generator(
            user,
            style_dress_for=effective_occasion,
            weather=target_weather,
            calendar_events=ctx.calendar_events,
            exclude_item_ids=past_item_ids,
            target_date=date_str,
            filter_tags=filter_tags,
            is_tags_filter=is_tags_mode,
            description=user_description,
            styling_context=ctx,
        )
        recs = (scheduler_res or {}).get("outfit_recommendations") or []
        if recs:
            chosen_rec = recs[0]
            proposal_title = chosen_rec.get("name") or proposal_title
            proposal_desc = chosen_rec.get("why") or proposal_desc
            proposal_eval = chosen_rec.get("aesthetic_evaluation")

            item_map = {item["id"]: item for item in items if item.get("id")}
            cids = [it.get("closet_item_id") for it in chosen_rec.get("items", []) if it.get("closet_item_id")]
            missing_cids = [c for c in cids if c not in item_map]
            if missing_cids:
                missing_docs = [d async for d in resolved_db.closet_items.find({"id": {"$in": missing_cids}})]
                for d in missing_docs:
                    if d.get("id"):
                        item_map[d["id"]] = d

            for it in chosen_rec.get("items", []):
                cid = it.get("closet_item_id") or it.get("id")
                closet_doc = item_map.get(cid)
                if closet_doc:
                    selected_items.append(
                        {
                            "id": closet_doc.get("id"),
                            "closet_item_id": closet_doc.get("id"),
                            "role": it.get("role") or norm_category(closet_doc.get("category")) or "item",
                            "name": closet_doc.get("title") or closet_doc.get("name") or it.get("description") or "Garment",
                            "category": closet_doc.get("category"),
                            "image_url": resolve_best_item_image(closet_doc),
                        }
                    )
                elif it.get("image_url") or it.get("clean_image_url"):
                    selected_items.append(
                        {
                            "id": cid,
                            "closet_item_id": cid,
                            "role": it.get("role") or "item",
                            "name": it.get("title") or it.get("name") or it.get("description") or "Garment",
                            "category": it.get("category") or "Item",
                            "image_url": it.get("clean_image_url") or it.get("image_url"),
                        }
                    )
            if len(selected_items) >= 2:
                ai_generated = True
                # generate_scheduled_proposals already runs aesthetic repair/evaluation inside stylist_scheduler_brain
                already_repaired = isinstance(proposal_eval, dict) and "harmony_score" in proposal_eval
    except Exception as ai_exc:  # noqa: BLE001
        logger.warning("AI scheduled proposals generation fallback: %s", ai_exc)

    if not ai_generated or len(selected_items) < 2:
        from app.services.outfit_assembler import assemble_deterministic_outfit

        try:
            target_month = datetime.strptime(str(date_str)[:10], "%Y-%m-%d").month
        except Exception:
            target_month = None

        assembled = assemble_deterministic_outfit(
            items,
            user_profile=user,
            weather=target_weather,
            occasion=effective_occasion,
            location=location_str,
            date_str=date_str,
            filter_tags=filter_tags,
            is_tags_filter=is_tags_mode,
            occupation=user.get("occupation"),
            respect_occupation=sched_ctx.get("respect_occupation", True),
            user_gender=user_gender,
            user_description=user_description,
            recent_item_weights=recent_item_weights,
            past_item_ids=past_item_ids,
            month=target_month,
            accessory_probability=0.35,
        )
        selected_items = assembled["hydrated_items"]
        proposal_eval = assembled["evaluation"]
        already_repaired = False

        user_lang = ((user or {}).get("preferred_language") or "en").lower().split("-")[0]
        adjs = i18n.t_list("dailyProposal.fallback.adjs", user_lang) or ["Effortless"]
        adj = random.choice(adjs)
        if is_tags_mode and filter_tags:
            tag_label = ", ".join(filter_tags)
            proposal_title = i18n.t("dailyProposal.fallback.tag", user_lang, adj=adj, tags=tag_label)
            proposal_desc = i18n.t("dailyProposal.fallback.tag_desc", user_lang, tags=tag_label)
        elif effective_occasion and effective_occasion not in ("casual", "daily", "default"):
            proposal_title = i18n.t(
                "dailyProposal.fallback.occasion",
                user_lang,
                adj=adj,
                occasion=effective_occasion.title(),
            )
            proposal_desc = i18n.t(
                "dailyProposal.fallback.occasion_desc",
                user_lang,
                occasion=effective_occasion,
            )
        else:
            proposal_title = i18n.t("dailyProposal.fallback.default", user_lang, adj=adj)
            proposal_desc = i18n.t("dailyProposal.fallback.default_desc", user_lang)

    if len(selected_items) < 2:
        try:
            await charge_receipt.refund()
        except Exception as ref_err:  # noqa: BLE001
            logger.warning("Failed to refund credit after empty proposal selection: %s", ref_err)
        raise HTTPException(
            status_code=400,
            detail="closet_empty: Not enough compatible closet items to assemble an outfit.",
        )

    return await persist_daily_proposal(
        resolved_db,
        user=user,
        date_str=date_str,
        items=selected_items,
        title=proposal_title,
        description=proposal_desc,
        weather=target_weather,
        occasion=effective_occasion,
        location=location_str,
        closet_items=items,
        recent_item_weights=recent_item_weights,
        filter_tags=filter_tags,
        is_tags_filter=is_tags_mode,
        user_description=user_description,
        precomputed_eval=proposal_eval,
        already_repaired=already_repaired,
        ai_generated=ai_generated,
        replace_existing=force,
        unwear_existing=True,
    )


async def update_daily_proposal_doc(
    proposal_id: str,
    user: dict[str, Any],
    items: list[dict[str, Any]],
    *,
    title: str | None = None,
    description: str | None = None,
    db: Any = None,
    weather_resolver: Any = None,
    location_resolver: Any = None,
    sync_broadcaster: Any = None,
) -> dict[str, Any]:
    """Update an existing daily proposal in place using OutfitGuardrails & single-pass narrative sync."""
    from app.services.outfit_aesthetics import evaluate_outfit_aesthetics
    from app.services.outfit_assembler import sort_outfit_items_anatomically
    from app.services.outfit_guardrails import (
        normalize_slot_role,
        pick_garment_image,
        reconcile_outfit_narrative,
    )
    from app.services.stylist_scheduler_brain import _effective_garment_role

    resolved_db = db if db is not None else get_db()
    existing = await resolved_db.daily_proposals.find_one(
        {"id": proposal_id, "user_id": user["id"]},
        {"_id": 0},
    )
    if not existing:
        raise HTTPException(status_code=404, detail="Proposal not found")

    requested_refs: list[tuple[str, str | None]] = []
    seen_cids: set[str] = set()
    for entry in items or []:
        if isinstance(entry, dict):
            cid = str(entry.get("closet_item_id") or entry.get("id") or "").strip()
            role = entry.get("role")
        else:
            cid = str(getattr(entry, "closet_item_id", None) or getattr(entry, "id", None) or "").strip()
            role = getattr(entry, "role", None)
        if not cid or cid in seen_cids:
            continue
        seen_cids.add(cid)
        requested_refs.append((cid, role))

    if not requested_refs:
        raise HTTPException(
            status_code=400,
            detail="At least one closet item is required to update a proposal.",
        )

    cids_to_fetch = [cid for cid, _ in requested_refs]
    cursor = resolved_db.closet_items.find(
        {"user_id": user["id"], "id": {"$in": cids_to_fetch}},
        {"_id": 0},
    )
    closet_docs = [doc async for doc in cursor]
    docs_by_id = {str(d.get("id")): d for d in closet_docs if d.get("id")}

    updated_items: list[dict[str, Any]] = []
    eval_inputs: list[dict[str, Any]] = []
    for cid, raw_role in requested_refs:
        doc = docs_by_id.get(cid)
        if not doc:
            continue
        role = normalize_slot_role(raw_role, doc, fallback_role_fn=_effective_garment_role)
        updated_items.append({
            "id": doc["id"],
            "closet_item_id": doc["id"],
            "role": role,
            "name": doc.get("title") or doc.get("name") or "Garment",
            "category": doc.get("category"),
            "image_url": pick_garment_image(doc),
        })
        eval_inputs.append({**doc, "role": role, "closet_item_id": doc["id"]})

    if not updated_items:
        raise HTTPException(status_code=400, detail="No valid closet items found for update.")

    sort_outfit_items_anatomically(updated_items, raw_by_id=docs_by_id)

    date_str = str(existing.get("date") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    target_weather: dict[str, Any] | None = None
    if weather_resolver is not None:
        try:
            target_weather = await _maybe_await(weather_resolver(user, date_str))
        except Exception:  # noqa: BLE001
            target_weather = None
    if not target_weather and (existing.get("weather_summary") or existing.get("temperature") is not None):
        target_weather = {
            "condition": existing.get("weather_summary"),
            "description": existing.get("weather_summary"),
            "temp_c": existing.get("temperature"),
        }

    location_str = (
        location_resolver(user)
        if location_resolver is not None
        else str(user.get("location") or "").strip()
    )

    prefs = resolve_scheduler_preferences(user, occasion="daily")
    user_lang = str(existing.get("language") or user.get("preferred_language") or "en").lower().split("-")[0]
    sched_ctx = user.get("scheduler_settings") or {}

    all_closet_cursor = resolved_db.closet_items.find({"user_id": user["id"]}, {"_id": 0})
    all_user_closet = [doc async for doc in all_closet_cursor][:500]

    eval_res = evaluate_outfit_aesthetics(
        eval_inputs,
        user_profile=user,
        weather=target_weather,
        location=location_str,
        occasion=prefs["effective_style"] or "daily",
        closet_items=all_user_closet,
    )

    old_items = existing.get("items") or []
    old_by_id = {
        str(it.get("closet_item_id") or it.get("id") or ""): dict(it)
        for it in old_items
        if isinstance(it, dict) and (it.get("closet_item_id") or it.get("id"))
    }
    new_ids = {str(it["closet_item_id"]) for it in updated_items}
    removed_items = [it for cid, it in old_by_id.items() if cid not in new_ids]
    added_items = [it for it in updated_items if str(it["closet_item_id"]) not in old_by_id]

    if description is not None and not removed_items and not added_items:
        sync_rec = {"why": str(description).strip()}
    else:
        sync_rec = {"why": (description if description is not None else existing.get("description")) or ""}
        reconcile_outfit_narrative(
            sync_rec,
            updated_items,
            ["User replaced items in Outfit Planner"] if removed_items else [],
            prefs["effective_style"] or "",
            lang=user_lang,
            removed_items=removed_items,
            added_items=added_items,
            weather=target_weather,
            location=location_str,
            occupation=user.get("occupation") if sched_ctx.get("respect_occupation", True) else None,
            filter_tags=prefs["filter_tags"] if prefs["is_tags_filter"] else None,
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    update_fields: dict[str, Any] = {
        "items": updated_items,
        "description": sync_rec["why"],
        "harmony_score": int(eval_res.get("harmony_score", 85)),
        "aesthetic_evaluation": eval_res,
        "updated_at": now_iso,
    }
    if title and title.strip():
        update_fields["title"] = title.strip()

    updated_doc = await resolved_db.daily_proposals.find_one_and_update(
        {"id": proposal_id, "user_id": user["id"]},
        {"$set": update_fields},
        return_document=True,
        projection={"_id": 0},
    )
    if not updated_doc:
        raise HTTPException(status_code=404, detail="Proposal not found")

    added_cids = [str(it["closet_item_id"]) for it in added_items if it.get("closet_item_id")]
    if added_cids:
        try:
            await resolved_db.closet_items.update_many(
                {"id": {"$in": added_cids}, "user_id": user["id"]},
                {"$set": {"last_suggested_at": date_str, "updated_at": now_iso}},
            )
        except Exception as sug_err:  # noqa: BLE001
            logger.debug("Failed to update last_suggested_at on proposal update: %s", sug_err)

    if sync_broadcaster is not None:
        await _maybe_await(
            sync_broadcaster(
                user["id"],
                "daily_suggestions_updated",
                {"proposal_id": proposal_id, "action": "update"},
            )
        )
    return updated_doc
