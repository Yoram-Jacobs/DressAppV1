# ADR-0044: Extract 2D Headwear Fitter (`HeadwearFitter2D`)

- **Status**: Accepted
- **Date**: 2026-12-22
- **Scope**: `apps/web/src/lib/closetGarmentFitter.js`, `apps/web/src/lib/headwearFitter2D.js`

## Context
`apps/web/src/lib/closetGarmentFitter.js` had grown to 4,525 lines, with the last ~805 lines forming a completely self-contained 2D headwear classification, contour analysis, and skull-fitting subsystem (`classifyHeadwear2D`, `analyzeHeadwearContour`, `fitHeadwearForAvatar2D`) sharing zero runtime dependencies with the rest of the file.

## Decision
Extract the 2D headwear section verbatim into a zero-dependency acyclic leaf module `apps/web/src/lib/headwearFitter2D.js`:
- Keeps `RE_HW_*`, `HEADWEAR_SPEC`, `fittedHeadwear2DCache`, and all canvas/contour helpers private inside the leaf module.
- Re-exports `classifyHeadwear2D`, `analyzeHeadwearContour`, and `fitHeadwearForAvatar2D` from `closetGarmentFitter.js` so all existing callers keep identical imports and behavior.

## Consequences
- `closetGarmentFitter.js` shrinks from 4,525 lines to 3,724 lines.
- `headwearFitter2D.js` is independently readable and testable as an 813-line leaf module with zero internal dependencies.
- Zero API or runtime changes for callers.
