# ADR-0006: Standardize Runtime AI on Google Gemini and Retire Self-Hosted Gemma/Eyes Routing

* **Status:** Accepted
* **Date:** 2026-12-17
* **Supersedes:** Live runtime routing in [ADR-0005](0005-eyes-vision-model-migration-qwen2-5-vl.md)

## Context

DressApp previously maintained dual-provider runtime routing across Google Gemini and a self-hosted `dressapp-eyes` Gemma/Qwen sidecar (`eyes_override`, `_call_gemma_space`, `GemmaStylistBrain`, `FallbackBrain`, `EyesSTTService`, and Gemma branches across `vision/`, `suitcase.py`, `search_stats.py`, `wardrobe_migration_agent.py`, `session_titles.py`, and `/admin/eyes`). In production on the Hetzner CPX32 host (`8 GB RAM`, CPU-only), `dressapp-eyes` was disabled to eliminate memory contention while production ran Gemini (`gemini-3.5-flash-lite`) for all tiers. Keeping the dormant Gemma routing paths left dual-provider seams, `GemmaStylistBrain`'s divergent English-translation QA loop, and hardcoded `force_provider="gemma"` calls in active services.

## Decision

1. **Single Live Runtime Provider (Google Gemini):** All live backend AI workflows (Stylist Chat, Garment Vision, Suitcase Planner, Wardrobe Migration, Trend Scout, Session Titles, Complete-Outfit Rationale, and STT/TTS) route exclusively to Google Gemini (`gemini-3.5-flash-lite` default).
2. **Retire Runtime Gemma Dispatch & Fallback Layers:** Delete `eyes_override.py`, `_call_gemma_space`, `call_gemma_space_stream_attributes`, `GemmaStylistBrain`, `FallbackBrain`, `EyesSTTService`, `_complete_outfit_with_gemma`, `/admin/eyes*`, and `EYES_GEMMA_*` runtime configuration. Retain `StylistBrain` Protocol strictly as the seam between the production `GeminiStylistBrain` adapter and in-memory test adapters, and keep `EYES_API_TOKEN` for `/api/v1/internal/*` service auth.
3. **Archive Sidecar Definition in Git:** Keep `inference-server/eyes/`, the optional `eyes` Compose profile, and offline fine-tuning scripts archived in Git with zero live runtime wiring so future re-introduction requires an explicit architecture decision rather than leaving dormant dual-provider complexity in application code.

## Consequences

- **Positive:** Eliminates multi-provider branching, inbound/outbound translation drift, and dual QA paths across stylist and vision pipelines.
- **Positive:** Removes ~1,200+ lines of dead fallback orchestration and dead admin override routes while preserving clean test seams.
- **Trade-off:** Runtime provider toggling via `/admin/eyes` is removed; any future self-hosted VLM rollout must wire cleanly behind a single gateway seam rather than duplicating branches per endpoint.
