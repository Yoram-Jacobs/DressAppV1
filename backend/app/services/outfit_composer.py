"""Outfit Composer (Phase R) — the brain behind the Stylist Power-Up.

Pipeline (per ``compose_outfit`` call):

    1. Analyse each uploaded image in parallel with the existing
       ``garment_vision`` pipeline → list of ``CandidateGarment``.
    2. Deduplicate near-twins (same shirt photographed three ways, or two
       very similar T-shirts) using cheap signature hashing then a
       perceptual fallback. Keeps the highest-quality survivor per group.
    3. Score each survivor against the user's brief: occasion,
       formality, palette match, season/weather, modesty notes.
    4. Compose: assign survivors to head-to-toe slots
       (top/bottom/dress/outerwear/shoes/accessory), filling from the
       user's closet for any remaining gaps.
    5. Detect *true* gaps (no candidate, no closet match) and call
       ``marketplace_search`` to suggest 1-3 listings per gap.
    6. Run the heuristic ``professional_matcher`` over the brief +
       results to optionally surface a single pro card.
    7. Build & return the structured ``OutfitCanvas``.

The composer is **model-agnostic** — every LLM call goes through
``app.services.gemini_stylist`` / ``garment_vision`` which already obey
``settings.gemini_chat_key``.
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
import re
import time
import uuid
from typing import Any

from app.config import settings
from app.db.database import get_db
from app.services import (
    marketplace_search,
    professional_matcher,
    repos,
)
from app.services.vision import garment_vision_service
from app.services.gemini_stylist import gemini_stylist_service
from app.services.thumbnails import make_thumb_from_data_url

logger = logging.getLogger(__name__)


# ─── tunables ────────────────────────────────────────────────
MAX_CANDIDATES = 8           # hard cap to keep latency + token cost bounded
DEDUP_HASH_PREFIX_BITS = 64  # block-hash precision for cheap dedup
SLOT_PRIORITY: list[str] = [
    "top", "bottom", "dress", "outerwear", "shoes", "accessory", "bag", "headwear"
]


# ─── public entry point ─────────────────────────────────────
async def compose_outfit(
    *,
    user: dict[str, Any],
    brief: str,
    image_bytes_list: list[bytes],
    language: str = "en",
    constraints: dict[str, Any] | None = None,
    user_preferences_block: str | None = None,
    api_key: str | None = None,
    weather: dict[str, Any] | None = None,
    calendar_events: list[dict[str, Any]] | None = None,
    weather_summary: str | None = None,
    calendar_summary: str | None = None,
) -> dict[str, Any]:
    """Run the full composer pipeline and return a serialised
    ``OutfitCanvas`` dict ready to ship to the frontend / persist.
    """
    constraints = constraints or {}
    t0 = time.perf_counter()
    canvas_id = str(uuid.uuid4())
    candidates: list[dict[str, Any]] = []
    rejected: list[dict[str, Any]] = []
    timings: dict[str, int] = {}

    # 1) Per-image analysis ----------------------------------------
    if image_bytes_list:
        candidates = await _analyze_uploads(image_bytes_list[:MAX_CANDIDATES], api_key=api_key)
    timings["analyze_ms"] = int((time.perf_counter() - t0) * 1000)

    # 2) Dedup -----------------------------------------------------
    t1 = time.perf_counter()
    candidates, dedup_rejects = _dedup_candidates(candidates)
    rejected.extend(dedup_rejects)
    timings["dedup_ms"] = int((time.perf_counter() - t1) * 1000)

    user_profile = {
        "preferred_language": (language or user.get("preferred_language") or "en").lower(),
        "preferred_voice_id": user.get("preferred_voice_id") or "en_US-ryan-medium",
        "style_profile": user.get("style_profile"),
        "cultural_context": user.get("cultural_context"),
    }

    # 3) Brief scoring + outfit composition ------------------------
    t2 = time.perf_counter()
    composition = await _compose_with_llm(
        brief=brief,
        candidates=candidates,
        constraints=constraints,
        language=language,
        user_preferences_block=user_preferences_block,
        user_profile=user_profile,
        api_key=api_key,
        weather_summary=weather_summary,
        calendar_summary=calendar_summary,
    )
    timings["compose_ms"] = int((time.perf_counter() - t2) * 1000)

    # Merge LLM-rejected with previous rejects.
    rejected.extend(composition.get("rejected", []))
    slots: list[dict[str, Any]] = composition.get("slots", [])
    used_fallback_summary = not bool(composition.get("summary")) or (
        composition.get("model_used") == "deterministic-fallback"
    )
    detailed: str | None = composition.get("detailed_rationale")

    # Update brief_match_score / quality_score on candidates from LLM signal.
    score_map = composition.get("scores", {}) or {}
    for c in candidates:
        if c["candidate_id"] in score_map:
            c["brief_match_score"] = float(score_map[c["candidate_id"]])

    # 4) Closet fallback for empty slots ---------------------------
    t3 = time.perf_counter()
    had_gaps_before_fill = any(s.get("is_gap") for s in slots)
    if had_gaps_before_fill:
        await _fill_gaps_from_closet(
            user_id=user.get("id"),
            slots=slots,
            candidates=candidates,
            brief=brief,
            language=language,
            user_gender=user.get("sex") or user.get("gender"),
            modesty_level=user.get("modesty_level"),
        )
    timings["closet_fill_ms"] = int((time.perf_counter() - t3) * 1000)

    # Recompute headline summary & fallback rationale AFTER closet gap-fill so
    # filled closet pieces are never miscounted as missing ("1 חסרים" bug).
    remaining_gaps = sum(1 for s in slots if s.get("is_gap"))
    if used_fallback_summary or (had_gaps_before_fill and remaining_gaps == 0):
        summary = _fallback_summary(brief, slots, language)
    else:
        summary = composition.get("summary") or _fallback_summary(brief, slots, language)

    if not detailed:
        detailed = _build_fallback_rationale(brief, slots, candidates, language)

    # Evaluate aesthetic harmony on the final assembled look for HarmonyBadge.
    aesthetic_evaluation: dict[str, Any] | None = None
    try:
        from app.services.outfit_aesthetics import evaluate_outfit_aesthetics

        cand_by_id = {c["candidate_id"]: c for c in candidates}
        eval_items = []
        for s in slots:
            if s.get("is_gap") or not s.get("candidate_id"):
                continue
            cand = cand_by_id.get(s["candidate_id"])
            if cand:
                eval_items.append({**cand, "role": s["role"], "id": cand.get("closet_item_id") or cand["candidate_id"]})
        if len(eval_items) >= 2:
            aesthetic_evaluation = evaluate_outfit_aesthetics(
                eval_items,
                user_profile=user,
                weather=weather,
                calendar_events=calendar_events,
                occasion=brief or "daily",
            )
    except Exception as aes_exc:  # noqa: BLE001
        logger.debug("Composer aesthetic evaluation skipped: %s", aes_exc)

    # 5) Marketplace fill for still-empty slots --------------------
    t4 = time.perf_counter()
    market_suggestions: list[dict[str, Any]] = []
    open_gaps = [s for s in slots if s.get("is_gap")]
    if open_gaps:
        market_suggestions = await marketplace_search.suggest_for_gaps(
            user=user,
            gaps=open_gaps,
            brief=brief,
            constraints=constraints,
        )
    timings["marketplace_ms"] = int((time.perf_counter() - t4) * 1000)

    # 6) Professional referral (heuristic) -------------------------
    t5 = time.perf_counter()
    pro_suggestion = await professional_matcher.maybe_suggest(
        brief=brief,
        constraints=constraints,
        slots=slots,
        candidates=candidates,
        user=user,
    )
    timings["pro_ms"] = int((time.perf_counter() - t5) * 1000)

    timings["total_ms"] = int((time.perf_counter() - t0) * 1000)

    return {
        "canvas_id": canvas_id,
        "schema_version": 1,
        "brief": brief,
        "language": language,
        "summary": summary,
        "detailed_rationale": detailed,
        "weather_summary": weather_summary,
        "calendar_summary": calendar_summary,
        "aesthetic_evaluation": aesthetic_evaluation,
        "slots": slots,
        "candidates": candidates,
        "rejected": rejected,
        "marketplace_suggestions": market_suggestions,
        "professional_suggestion": pro_suggestion,
        "model_used": composition.get("model_used"),
        "latency_ms": timings,
    }


# ─── 1) per-image analysis ──────────────────────────────────
async def _analyze_uploads(image_bytes_list: list[bytes], api_key: str | None = None) -> list[dict[str, Any]]:
    """Run garment_vision on every upload concurrently."""
    from app.services.vision import get_garment_vision_service
    gv_svc = get_garment_vision_service(api_key=api_key)
    if gv_svc is None:
        logger.warning("garment_vision_service is None — composer running blind")
        return []
    sem = asyncio.Semaphore(3)  # bounded so we don't blow Atlas / model RAM

    async def _one(idx: int, raw: bytes) -> dict[str, Any] | None:
        async with sem:
            try:
                analysis = await gv_svc.analyze(raw)
            except Exception as exc:  # noqa: BLE001
                logger.warning("Composer analyze[%d] failed: %s", idx, repr(exc)[:160])
                return None
        thumb = _data_url_for(raw)
        cid = str(uuid.uuid4())
        title = analysis.get("title") or "Garment"
        category = (analysis.get("category") or "").lower() or None
        sub_category = analysis.get("sub_category")
        material = analysis.get("material")
        fit = analysis.get("fit")
        img_fp = _image_perceptual_fingerprint(raw)
        return {
            "candidate_id": cid,
            "source": "upload",
            "image_data_url": thumb,
            "closet_item_id": None,
            "title": title,
            "category": category,
            "sub_category": sub_category,
            "color": analysis.get("color"),
            "pattern": analysis.get("pattern"),
            "material": material,
            "fit": fit,
            "brand": analysis.get("brand"),
            "formality": analysis.get("formality"),
            "season": analysis.get("season"),
            "tags": analysis.get("tags") or [],
            "quality_score": float(analysis.get("confidence", 0.7) or 0.7),
            "brief_match_score": 0.0,
            "dedup_group_id": None,
            # Internal-only signature for cheap dedup; not part of the
            # public schema, popped before serialisation.
            "_signature": _signature_for(
                category,
                analysis.get("color"),
                analysis.get("pattern"),
                sub_category=sub_category,
                material=material,
                fit=fit,
                image_fingerprint=img_fp,
            ),
        }

    results = await asyncio.gather(
        *[_one(i, raw) for i, raw in enumerate(image_bytes_list)],
        return_exceptions=False,
    )
    return [r for r in results if r]


def _data_url_for(raw: bytes) -> str | None:
    """Generate a small JPEG data URL for the candidate preview."""
    import base64
    try:
        # Already a data URL? unlikely here but harmless.
        b64 = base64.b64encode(raw).decode("ascii")
        full = f"data:image/jpeg;base64,{b64}"
        return make_thumb_from_data_url(full)
    except Exception as exc:  # noqa: BLE001
        logger.info("Composer thumb build failed: %s", repr(exc)[:160])
        return None


def _image_perceptual_fingerprint(raw: bytes | None) -> str:
    """Return a compact 64-bit dHash hex digest (or blake2b fallback) so two
    genuinely different garment photos never collapse into one bucket while
    duplicate/re-encoded uploads match.
    """
    if not raw:
        return "?"
    try:
        import io
        from PIL import Image

        with Image.open(io.BytesIO(raw)) as im:
            gray = im.convert("L").resize((9, 8), Image.Resampling.BILINEAR)
            pixels = gray.tobytes()
        bits = 0
        for row in range(8):
            row_start = row * 9
            for col in range(8):
                bits = (bits << 1) | (1 if pixels[row_start + col] > pixels[row_start + col + 1] else 0)
        return f"{bits:016x}"
    except Exception:  # noqa: BLE001
        return hashlib.blake2b(raw, digest_size=8).hexdigest()


def _signature_for(
    category: str | None,
    color: str | None,
    pattern: str | None,
    sub_category: str | None = None,
    material: str | None = None,
    fit: str | None = None,
    image_fingerprint: str | None = None,
) -> str:
    """Cheap hash for first-pass dedup incorporating silhouette, fabric, fit,
    and visual fingerprint so distinct black/solid garments stay separate.
    """
    payload = "|".join([
        (category or "?").strip().lower(),
        (sub_category or "?").strip().lower(),
        (color or "?").strip().lower(),
        (pattern or "?").strip().lower(),
        (material or "?").strip().lower(),
        (fit or "?").strip().lower(),
        (image_fingerprint or "?").strip().lower(),
    ])
    return hashlib.blake2b(payload.encode("utf-8"), digest_size=8).hexdigest()


# ─── 2) dedup ───────────────────────────────────────────────
def _dedup_candidates(
    candidates: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Group candidates by signature; keep the highest quality survivor.

    Anything dropped goes into the ``rejected`` list with reason='duplicate'
    and a ``kept_candidate_id`` pointer so the UI can draw the visual line.
    """
    by_sig: dict[str, list[dict[str, Any]]] = {}
    for c in candidates:
        by_sig.setdefault(c["_signature"], []).append(c)

    survivors: list[dict[str, Any]] = []
    rejects: list[dict[str, Any]] = []
    for sig, group in by_sig.items():
        # Sort by quality score desc; first one wins.
        group.sort(key=lambda x: x.get("quality_score", 0.0), reverse=True)
        winner = group[0]
        survivors.append(winner)
        if len(group) > 1:
            for loser in group[1:]:
                loser["dedup_group_id"] = sig
                rejects.append(
                    {
                        "candidate_id": loser["candidate_id"],
                        "reason": "duplicate",
                        "detail": f"Looks like a near-duplicate of {winner.get('title') or 'another upload'}.",
                        "kept_candidate_id": winner["candidate_id"],
                    }
                )
            winner["dedup_group_id"] = sig
    return survivors, rejects


# ─── 3) LLM composition ────────────────────────────────────
async def _compose_with_llm(
    *,
    brief: str,
    candidates: list[dict[str, Any]],
    constraints: dict[str, Any],
    language: str,
    user_preferences_block: str | None = None,
    user_profile: dict[str, Any] | None = None,
    api_key: str | None = None,
    weather_summary: str | None = None,
    calendar_summary: str | None = None,
) -> dict[str, Any]:
    """Ask the Stylist LLM to assign candidates to outfit slots.

    Returns a dict with ``slots`` (list[OutfitSlot dict]), ``rejected``
    (list[RejectedCandidate dict]), ``summary``, ``detailed_rationale``,
    ``scores`` (candidate_id -> 0..1), and ``model_used``.
    """
    if not candidates:
        # Nothing to compose — still return an empty canvas with all slots
        # marked as gaps so the marketplace strip can fill them in.
        return {
            "slots": [
                {"role": role, "candidate_id": None, "rationale": None, "is_gap": True}
                for role in ("top", "bottom", "shoes")
            ],
            "rejected": [],
            "summary": _fallback_summary(brief, [], language),
            "detailed_rationale": None,
            "scores": {},
            "model_used": None,
        }

    if gemini_stylist_service is None:
        logger.warning("gemini_stylist_service is None — using deterministic fallback compose")
        return _deterministic_compose(brief, candidates, language)

    # Build a compact JSON description of each candidate for the prompt.
    cand_lines = []
    for c in candidates:
        cand_lines.append(
            "  - " + ", ".join(
                f"{k}={v}" for k, v in {
                    "id": c["candidate_id"],
                    "title": c.get("title"),
                    "category": c.get("category"),
                    "color": c.get("color"),
                    "pattern": c.get("pattern"),
                    "formality": c.get("formality"),
                    "season": c.get("season"),
                }.items() if v
            )
        )
    cand_block = "\n".join(cand_lines)
    constraint_block = _render_constraints(constraints)
    context_lines = []
    if weather_summary:
        context_lines.append(f"Today's weather: {weather_summary}")
    if calendar_summary:
        context_lines.append(f"Today's calendar events: {calendar_summary}")
    live_context_block = ("\n".join(context_lines) + "\n\n") if context_lines else ""

    instruction = (
        f"You are a fashion stylist. The user said:\n\"{brief}\"\n\n"
        f"{live_context_block}"
        f"They uploaded {len(candidates)} garment candidates:\n{cand_block}\n\n"
        f"{constraint_block}\n"
        "Choose the BEST single candidate per outfit slot (top, bottom OR dress, "
        "outerwear if needed, shoes, optional accessory). "
        "If two candidates fit the same slot, pick one and mark the other rejected "
        "with reason ('off_brief', 'wrong_category', 'wrong_formality', "
        "'wrong_season', 'color_clash'). "
        "If no candidate fits a slot the brief truly needs, set is_gap=true. "
        f"Reply ONLY with strict JSON in {language} where text fields are appropriate, "
        "schema:\n"
        "{\n"
        '  "slots": [{"role": "top|bottom|dress|outerwear|shoes|accessory", '
        '"candidate_id": "...|null", "rationale": "...", "is_gap": false}],\n'
        '  "rejected": [{"candidate_id": "...", "reason": "off_brief|wrong_category|wrong_formality|wrong_season|color_clash|low_quality", "detail": "..."}],\n'
        '  "scores": {"<candidate_id>": 0.0_to_1.0},\n'
        '  "summary": "one-sentence headline shown in chat",\n'
        '  "detailed_rationale": "2-4 sentences explaining the look"\n'
        "}\n"
    )

    # Call GeminiClient directly in strict JSON mode using the composer schema
    # (never route through StylistAdvice brain, whose incompatible system prompt
    # wraps prose instead of returning {"slots": ..., "detailed_rationale": ...}).
    system_msg = (
        "You are DressApp's Senior Fashion Stylist composing a single outfit from "
        "uploaded garment candidates. Return ONLY a raw JSON object matching the "
        "requested schema (no markdown fences, no extra prose). "
        f"Write `summary`, `detailed_rationale`, `rationale`, and `detail` in language code '{language}'."
    )
    if user_preferences_block:
        system_msg = f"{system_msg}\n\n{user_preferences_block}"

    raw_text: str | None = None
    target_model = settings.DEFAULT_STYLIST_MODEL or "gemini-3.5-flash-lite"
    try:
        from app.services.gemini_client import GeminiClient

        client = GeminiClient(api_key=api_key or settings.GEMINI_API_KEY)
        raw_text = await client.text(
            system=system_msg,
            user_text=instruction,
            model=target_model,
            temperature=0.4,
            response_mime_type="application/json",
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Composer LLM call failed: %s — falling back", repr(exc)[:160])
        return _deterministic_compose(brief, candidates, language)

    parsed = _extract_json(raw_text) if raw_text else None
    if not parsed:
        logger.warning("Composer LLM returned non-JSON payload — falling back")
        return _deterministic_compose(brief, candidates, language)

    # Sanitize: drop rejected entries whose candidate_id we don't know
    valid_ids = {c["candidate_id"] for c in candidates}
    parsed["rejected"] = [
        r for r in parsed.get("rejected", [])
        if isinstance(r, dict) and r.get("candidate_id") in valid_ids
    ]
    # Sanitize slots
    cleaned_slots: list[dict[str, Any]] = []
    seen_roles: set[str] = set()
    for s in parsed.get("slots", []):
        if not isinstance(s, dict):
            continue
        role = (s.get("role") or "").lower()
        if role not in {"top", "bottom", "dress", "outerwear", "shoes", "accessory", "bag", "headwear"}:
            continue
        if role in seen_roles:
            continue
        seen_roles.add(role)
        cid = s.get("candidate_id")
        if cid not in valid_ids:
            cid = None
        cleaned_slots.append(
            {
                "role": role,
                "candidate_id": cid,
                "rationale": s.get("rationale") or None,
                "is_gap": bool(s.get("is_gap")) or cid is None,
            }
        )
    parsed["slots"] = cleaned_slots or _deterministic_compose(brief, candidates, language)["slots"]
    # Ensure core head-to-toe gap slots exist so closet fallback can complete them.
    has_dress = any(s["role"] == "dress" for s in parsed["slots"])
    if not has_dress:
        if not any(s["role"] == "top" for s in parsed["slots"]):
            parsed["slots"].append({"role": "top", "candidate_id": None, "rationale": None, "is_gap": True})
        if not any(s["role"] == "bottom" for s in parsed["slots"]):
            parsed["slots"].append({"role": "bottom", "candidate_id": None, "rationale": None, "is_gap": True})
    if not any(s["role"] == "shoes" for s in parsed["slots"]):
        parsed["slots"].append({"role": "shoes", "candidate_id": None, "rationale": None, "is_gap": True})
    parsed["model_used"] = target_model
    return parsed


def _deterministic_compose(
    brief: str, candidates: list[dict[str, Any]], language: str
) -> dict[str, Any]:
    """LLM-free fallback: bucket by category, pick the first per slot."""
    buckets: dict[str, dict[str, Any]] = {}
    for c in candidates:
        cat = (c.get("category") or "").lower()
        slot = _category_to_slot(cat)
        if slot and slot not in buckets:
            buckets[slot] = c

    slots: list[dict[str, Any]] = []
    for role in SLOT_PRIORITY:
        if role in buckets:
            slots.append({
                "role": role,
                "candidate_id": buckets[role]["candidate_id"],
                "rationale": f"Selected {buckets[role].get('title') or role}.",
                "is_gap": False,
            })
    # Always make sure top + bottom (or a dress) is present, even if as a gap.
    has_dress = any(s["role"] == "dress" for s in slots)
    if not has_dress:
        if not any(s["role"] == "top" for s in slots):
            slots.append({"role": "top", "candidate_id": None, "rationale": None, "is_gap": True})
        if not any(s["role"] == "bottom" for s in slots):
            slots.append({"role": "bottom", "candidate_id": None, "rationale": None, "is_gap": True})
    if not any(s["role"] == "shoes" for s in slots):
        slots.append({"role": "shoes", "candidate_id": None, "rationale": None, "is_gap": True})
    return {
        "slots": slots,
        "rejected": [],
        "summary": _fallback_summary(brief, slots, language),
        "detailed_rationale": None,
        "scores": {c["candidate_id"]: 0.6 for c in candidates},
        "model_used": "deterministic-fallback",
    }


def _category_to_slot(cat: str) -> str | None:
    if not cat:
        return None
    cat = cat.strip().lower()
    if "dress" in cat:
        return "dress"
    for slot, synonyms in marketplace_search.SLOT_CATEGORY_SYNONYMS.items():
        if cat in synonyms:
            return slot
    return None


# ─── 4) closet gap fill ─────────────────────────────────────
async def _fill_gaps_from_closet(
    *,
    user_id: str | None,
    slots: list[dict[str, Any]],
    candidates: list[dict[str, Any]],
    brief: str,
    language: str = "en",
    user_gender: str | None = None,
    modesty_level: str | None = None,
) -> None:
    """For every is_gap slot, pick the best brief-matching item from the user's closet."""
    if not user_id:
        return
    from app.services.fashion_rules_rag import filter_gender_closet_items, filter_modesty_closet_items
    from app.services.garment_scoring import calculate_garment_style_score

    is_he = (language or "").lower().startswith("he")
    db = get_db()
    for slot in slots:
        if not slot.get("is_gap"):
            continue
        role = slot["role"]
        cat_filter = _slot_to_category_query(role)
        if not cat_filter:
            continue
        pool = await repos.find_many(
            db.closet_items,
            {
                "user_id": user_id,
                "is_duplicate": {"$ne": True},
                **cat_filter,
            },
            sort=[("wear_count", 1), ("created_at", -1)],
            limit=30,
        )
        if not pool:
            continue
        pool = filter_modesty_closet_items(
            filter_gender_closet_items(pool, user_gender),
            modesty_level,
        )
        if not pool:
            continue
        scored = sorted(
            pool,
            key=lambda it: (
                calculate_garment_style_score(
                    it,
                    brief or "daily",
                    user_gender=user_gender,
                    description=brief or None,
                ),
                -int(it.get("wear_count") or 0),
            ),
            reverse=True,
        )
        item = scored[0]
        cid = str(uuid.uuid4())
        item_title = item.get("title") or item.get("name") or ("פריט תואם" if is_he else "an item that matches")
        candidates.append(
            {
                "candidate_id": cid,
                "source": "closet",
                "image_data_url": item.get("reconstructed_image_url")
                or item.get("clean_image_url")
                or item.get("segmented_image_url")
                or item.get("thumbnail_data_url")
                or item.get("original_image_url"),
                "closet_item_id": item.get("id"),
                "title": item_title,
                "category": item.get("category"),
                "sub_category": item.get("sub_category"),
                "item_type": item.get("item_type"),
                "color": item.get("color"),
                "pattern": item.get("pattern"),
                "material": item.get("material"),
                "brand": item.get("brand"),
                "formality": item.get("formality") or item.get("dress_code"),
                "season": item.get("season"),
                "tags": item.get("tags") or [],
                "quality_score": 0.85,
                "brief_match_score": 0.7,
                "dedup_group_id": None,
            }
        )
        slot["candidate_id"] = cid
        slot["rationale"] = (
            f"מהארון שלך: {item_title}."
            if is_he
            else f"From your closet: {item_title}."
        )
        slot["is_gap"] = False


def _slot_to_category_query(role: str) -> dict[str, Any] | None:
    return marketplace_search.role_to_category_query(role) or None


# ─── helpers ─────────────────────────────────────────────────
_JSON_RE = re.compile(r"\{[\s\S]*\}", re.MULTILINE)


def _extract_json(payload: dict[str, Any] | str | None) -> dict[str, Any] | None:
    """The Stylist returns a StylistAdvice dict; we asked it for raw JSON in
    ``transcript`` / ``reasoning_summary``. Try to recover."""
    if not payload:
        return None
    text: str | None = None
    if isinstance(payload, dict):
        for key in ("transcript", "reasoning_summary", "spoken_reply", "summary"):
            v = payload.get(key)
            if v and isinstance(v, str):
                text = v
                break
    elif isinstance(payload, str):
        text = payload
    if not text:
        return None
    m = _JSON_RE.search(text)
    if not m:
        return None
    import json
    try:
        return json.loads(m.group(0))
    except Exception:  # noqa: BLE001
        return None


def _render_constraints(constraints: dict[str, Any]) -> str:
    parts = []
    if constraints.get("budget_cents"):
        parts.append(f"Budget: ≤{constraints['budget_cents'] / 100:.0f} {constraints.get('currency', 'USD')}")
    if constraints.get("dress_code"):
        parts.append(f"Dress code: {constraints['dress_code']}")
    if constraints.get("season"):
        parts.append(f"Season: {constraints['season']}")
    if constraints.get("must_include"):
        parts.append(f"Must include: {', '.join(constraints['must_include'])}")
    if constraints.get("avoid"):
        parts.append(f"Avoid: {', '.join(constraints['avoid'])}")
    return ("Constraints: " + "; ".join(parts)) if parts else ""


def _fallback_summary(brief: str, slots: list[dict[str, Any]], language: str) -> str:
    used = sum(1 for s in slots if not s.get("is_gap"))
    gaps = sum(1 for s in slots if s.get("is_gap"))
    if language.lower().startswith("he"):
        if gaps == 0:
            return f"הרכבתי שילוב מלא ({used} פריטים) על בסיס: \"{brief[:80]}\"."
        return f"הרכבתי שילוב ({used} פריטים, {gaps} חסרים) על בסיס: \"{brief[:80]}\"."
    if gaps == 0:
        return f"Composed a complete outfit with {used} pieces."
    return f"Composed an outfit with {used} pieces, {gaps} open slot(s)."


def _build_fallback_rationale(
    brief: str,
    slots: list[dict[str, Any]],
    candidates: list[dict[str, Any]],
    language: str,
) -> str | None:
    cand_by_id = {c["candidate_id"]: c for c in candidates}
    uploaded: list[str] = []
    from_closet: list[str] = []
    for s in slots:
        if s.get("is_gap") or not s.get("candidate_id"):
            continue
        c = cand_by_id.get(s["candidate_id"])
        if not c:
            continue
        label = c.get("title") or s.get("role") or ""
        if not label:
            continue
        if c.get("source") == "closet":
            from_closet.append(label)
        else:
            uploaded.append(label)
    if not uploaded and not from_closet:
        return None
    if (language or "").lower().startswith("he"):
        parts = []
        if uploaded:
            parts.append(f"שילבתי את הפריטים שהעלית ({', '.join(uploaded)})")
        if from_closet:
            parts.append(f"והשלמתי מהארון שלך עם {', '.join(from_closet)}")
        sentence = " ".join(parts) + "."
        if brief:
            sentence += f" ההרכב נבחר בהתאם לבקשה שלך: \"{brief[:80]}\"."
        return sentence
    parts = []
    if uploaded:
        parts.append(f"Paired your uploaded pieces ({', '.join(uploaded)})")
    if from_closet:
        parts.append(f"and completed the look from your closet with {', '.join(from_closet)}")
    sentence = " ".join(parts) + "."
    if brief:
        sentence += f" Selected to match your brief: \"{brief[:80]}\"."
    return sentence
