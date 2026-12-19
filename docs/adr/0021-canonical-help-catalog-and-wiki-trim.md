# ADR-0021: Canonical Help Catalog & Trim 10.22 MB Mobile Wiki Bundle

## Status
Accepted (Candidate 8 of `architecture-review-20261219-172221.html`)

## Context
- `apps/mobile/src/components/HelpMenu.tsx` (1,169 lines) was completely dead (0 importers).
- `apps/mobile/src/lib/bundledWiki.ts` embedded **10.22 MB** of duplicated markdown directly into the Mobile JS bundle, even though `apps/mobile/src/lib/stores/helpStore.ts` already wired `api.getWiki(language, topic.wiki)` to `backend/app/api/v1/wiki.py`.
- Help group/topic metadata and route mapping lived inside `apps/mobile/src/lib/helpTopics.ts` instead of the shared `@dressapp/api-client` package.

## Decision
1. **New shared module `packages/api-client/src/helpCatalog.js`**:
   - Exports `HELP_TOPIC_GROUPS` (6 groups), `HELP_TOPICS` (21 topics), `mapRouteToTopic`, and `createWikiLoader({ fetchDoc, fallbackLang })` (in-memory cache, `iw → he` normalization, automatic `fallbackLang` retry).
   - Exported from `packages/api-client/src/index.js`.
2. **Rewire Mobile**:
   - `apps/mobile/src/lib/helpTopics.ts` becomes a thin typed re-export shim.
   - `apps/mobile/src/lib/stores/helpStore.ts` loads wiki docs exclusively through `createWikiLoader` backed by `api.getWiki(lang, slug)`.
3. **Remove dead code & 10.22 MB duplicate markdown**:
   - Deleted `apps/mobile/src/components/HelpMenu.tsx` (-1,169 lines).
   - Deleted `apps/mobile/src/lib/bundledWiki.ts` (-10.22 MB).

## Verification
- `node --test packages/api-client/src/__tests__/helpCatalog.test.mjs`
- Mobile TypeScript: `npx --prefix apps/mobile tsc --noEmit -p apps/mobile/tsconfig.json`
