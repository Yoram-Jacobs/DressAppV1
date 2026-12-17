# ADR-0003: AI Stylist Context Synthesis Engine

* **Status:** Accepted (Amended 2026-12-17)

## Context

Conversational Stylist chat (`POST /api/v1/stylist`), Planner Scout (`POST /api/v1/stylist/planner-scout`), Daily Outfit Suggestions (`daily_proposals.py`), Scheduled & Event Planning (`outfits.py` / `stylist_scheduler_brain.py`), the Cron Scheduler (`scheduler.py`), and Outfit Evaluation (`POST /api/v1/outfits/evaluate`) previously gathered user profiles, wardrobe inventories, group-set memberships, gender/modesty filtering, weather conditions, and calendar events independently across six code paths.

An earlier revision of `StylingContext` tried to render one universal `system_prompt`, which caused every caller to bypass it because chat, daily proposals, scout, and evaluation each own distinct prompt contracts (or no prompt at all).

## Decision

We establish a deepened data-synthesis module at `backend/app/services/styling_context.py` (`StylingContext`) behind explicit ports (`ClosetPort`, `RotationPort`, `WeatherPort`, `CalendarPort` via `StylingContextPorts`):

```python
StylingContext.build(
    user: dict[str, Any],
    *,
    intent: str = "chat",
    user_text: str | None = None,
    occasion: str | None = None,
    target_date: str | None = None,
    lat: float | None = None,
    lng: float | None = None,
    language: str | None = None,
    include_weather: bool = True,
    include_calendar: bool = False,
    include_rotation: bool = False,
    prioritize: bool = False,
    ports: StylingContextPorts | None = None,
) -> GroundedStylingContext
```

And pair it with `backend/app/services/logic.py:run_stylist_session_turn(...)` as the single HTTP-free Stylist Session turn orchestrator that invokes QA **once** (before TTS, with complete weather and rotation metadata).

### Invariants

1. **Data Synthesis Only (No Prompt Ownership):**
   - `StylingContext` owns grounded domain data, normalized location strings, preferences, weather, calendar events, and wardrobe views; each caller retains its own workflow-specific prompt construction.
2. **One Canonical Lean Projection & Set Hydration:**
   - `STYLING_CLOSET_PROJECTION` excludes raw base64 image blobs while retaining every attribute required for prompts, thermal comfort, aesthetic evaluation, and QA (`colors`, `fit`, `cut`, `silhouette`, `sleeve_length`, `fabric_materials`, `toe_style`, `wear_count`, `cultural_tags`, `custom_tags`).
   - Multi-category outfit sets (`group_role == "member"`) expand via `hydrate_wardrobe_sets` only when a group spans more than one canonical category.
3. **Three Wardrobe Views From One Read:**
   - Returns `all_garments`, `eligible_garments` (gender + modesty filtered), and `prioritized_garments` (rotation-ranked without issuing a second DB read via `preloaded_items`).
4. **Ports & Adapters Test Seam:**
   - Production uses Mongo/OpenWeather/Calendar adapters by default; unit tests inject `InMemoryClosetAdapter`, `InMemoryRotationAdapter`, `InMemoryWeatherAdapter`, and `InMemoryCalendarAdapter`.

## Consequences

- **Positive:** All six stylist workflows share identical projection, set-hydration, gender/modesty filtering, location formatting, and weather/calendar resolution without duplicate MongoDB queries.
- **Positive:** Conversational chat runs QA once per turn before TTS synthesis instead of up to three passes with inconsistent context.
- **Positive:** Tests exercise context synthesis and turn orchestration directly through in-memory adapters without `AsyncIter` Mongo cursor stubs.
