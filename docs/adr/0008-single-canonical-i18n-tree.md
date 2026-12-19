# ADR-0008: Single Canonical i18n Store (`packages/i18n`)

* **Status:** Accepted
* **Date:** 2026-12-19
* **Context:** [CONTEXT.md](../../CONTEXT.md), [ADR-0001](0001-domain-driven-restructuring.md)

## Context

Web (`apps/web`) and Mobile (`apps/mobile`) already imported translations from `packages/i18n/locales/`, while the FastAPI backend (`backend/app/services/i18n.py`) and Docker build (`deploy/Dockerfile.backend`) continued reading a ~85k-line shadow copy in `apps/web/src/locales/`. Every translation update required editing 26 files instead of 13, language metadata (`SUPPORTED_LANGUAGES`) was duplicated between JS and Python, and `daily_proposals.py` maintained a separate 119-line hardcoded 13-language fallback dictionary. The two trees drifted in production (7 missing keys and 1 diverged `help.market_step2` string in `apps/web/src/locales/`), breaking `p2Remediations.test.js`.

## Decision

1. **One Canonical Store (`packages/i18n/`):**
   - `packages/i18n/locales/*.json` (13 languages) is the sole source of truth for Web, Mobile, and Backend.
   - `packages/i18n/languages.json` holds the shared language metadata (`code`, `nativeName`, `englishName`, `dir`), imported directly by `@dressapp/i18n` (`packages/i18n/src/index.js`) and loaded at startup by `backend/app/services/i18n.py`.

2. **Delete the Shadow Tree:**
   - Removed `apps/web/src/locales/` (all 13 duplicate JSON files plus `update_locales.py`) and the empty `apps/web/public/locales/` directory.
   - Updated `deploy/Dockerfile.backend` to copy `packages/i18n/languages.json` and `packages/i18n/locales/` directly into `/app/packages/i18n/`.
   - Repointed active skills, READMEs, legacy backfill scripts, and 7 web Jest test suites to `packages/i18n/locales/`.

3. **Absorb Backend Hardcoded Fallbacks:**
   - Moved `daily_proposals.py`'s 119-line `LOCALIZED_FALLBACKS` dict into all 13 `packages/i18n/locales/*.json` files under `dailyProposal.fallback.*`.
   - Added `i18n.t_list(key, lang="en")` to `backend/app/services/i18n.py` for localized list lookups with English fallback.

4. **Single Canonical Drift Guard:**
   - Replaced the dual-tree parity test in `apps/web/src/lib/__tests__/p2Remediations.test.js` with a canonical guard asserting `apps/web/src/locales/` does not exist, `languages.json` lists all 13 languages, and every locale JSON has 100% English key parity, zero empty strings, exact `{{var}}` placeholder parity, and valid `dailyProposal.fallback.*` entries.
   - Added `backend/tests/test_i18n.py` to test the Python adapter directly against `packages/i18n/`.

## Consequences

- **Positive:** Eliminates ~86k duplicate JSON/script lines and cuts translation edits from 26 files to 13.
- **Positive:** Cross-tier locale and language-metadata drift between Web, Mobile, and Backend becomes structurally impossible.
- **Positive:** Backend proposal fallbacks are translated and maintained through the same localization pipeline as UI strings.
- **Trade-off:** Historical session logs (`wiki/*/languages_chat.md` and `docs/ai/flux2_staging_validation_report.md`) keep their original historical path references unchanged.
