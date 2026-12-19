# ADR-0016: Extract Size Chart Analysis & Body Sizing from `sizes.py`

## Status
Accepted (Candidate 3 of `architecture-review-20261219-172221.html`)

## Context
- `backend/app/api/v1/sizes.py` (2,370 lines) bundled five unrelated responsibilities inside a single FastAPI router:
  1. Pure 2D matrix/table chart parser, alias expansion, and heuristic matcher (~1,250 lines).
  2. Gemini Vision/Text OCR orchestration and retail URL scraping (~500 lines).
  3. Anthropometric body-sizing calculators (~115 lines), imported directly from the FastAPI router by tests.
  4. Store-request persistence & email (~65 lines).
- Two live bugs resulted from route-embedded orchestration:
  - **Inverted credit charging**: `analyze_chart` set `source = "gemini"` on Vision success while checking `source in ("gemini-text", "gemini-vision") or (parsed is None and source != "heuristic")`, so successful Vision calls were **never** charged while failed calls **were** charged. `analyze_url` ran Gemini Text with zero credit charging and zero `provider_activity` recording.
  - **Duplicate heuristic loop & violated Vision-first priority**: `analyze_chart` ran `_heuristic_match` *before* Vision even when a screenshot was supplied (contradicting its own docstring/comment), and ran the exact same loop a second time on failure.

## Decision
1. **Pure Matcher Module — `size_chart_matcher.py` (`backend/app/services/size_chart_matcher.py`)**
   - Extracts `_SYSTEM_PROMPT`, `_MEASUREMENT_ALIASES`, prompt builders, `_html_to_text`, `_coerce_response`, `_detect_category`, matrix parser, and `_heuristic_match` as a pure `in-process` module with zero I/O.

2. **Pure Anthropometric Sizing Module — `body_sizing.py` (`backend/app/services/body_sizing.py`)**
   - Extracts `get_womens_shirt_size`, `get_mens_shirt_size`, `get_pants_size`, `get_shoe_size_us_mens`, `get_shoe_size_us_womens`, `get_shoe_size_eu`, `get_womens_dress_size_us`, `get_bra_size`, `compute_recommended_sizes`, and `predict_body_measurements`.

3. **Deep Service & Ports Seam — `SizeChartService` (`backend/app/services/size_chart_service.py`)**
   - Encapsulates `analyze_chart` and `analyze_url` behind `SizeChartPorts` (`vision_fn`, `text_fn`, `fetch_product_fn`, `credit_charger`, `activity_recorder`, `api_key_resolver`, `model`) using the `_UNSET` sentinel pattern from ADR-0012/0014.
   - **Developer-fixed model policy**: `DEFAULT_SIZE_CHART_MODEL = "gemini-3.5-flash"` (users cannot switch models; updated by the developer when a better cost-competitive model ships).
   - **Vision-first priority & single heuristic pass**: screenshots run Vision first, falling back once to heuristic, then text LLM; text-only calls run heuristic once, then text LLM.
   - **Accurate credit charging**: charges 1 credit (`operation="size_parse"`) **only** when a Gemini Vision or Gemini Text call succeeds (`parsed is not None and source in ("gemini", "gemini-text")`), and records `provider_activity` on `analyze_url` too.

4. **Thin HTTP Adapter — `backend/app/api/v1/sizes.py`**
   - Shrinks from **2,370 lines → 226 lines** (-90.5%), preserving all route URLs and Pydantic schemas.

## Verification
- Backend WSL `pytest`: `tests/test_sizes_chart.py`, `tests/test_size_chart_service.py`, `tests/test_p1_model_and_feature_qa.py`.
