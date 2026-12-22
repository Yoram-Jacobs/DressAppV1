# ADR-0043: Extract 3D Headwear Builder (`HeadwearBuilder3D`)

- **Status**: Accepted
- **Date**: 2026-12-22
- **Scope**: `apps/web/src/lib/garmentBuilder3D.js`, `apps/web/src/lib/headwearBuilder3D.js`

## Context
`apps/web/src/lib/garmentBuilder3D.js` had grown past 8,100 lines, mixing torso/dress/bottom geometry builders with a self-contained ~2,105-line `createRealisticHeadwearGeometry` routine. Navigating, reviewing, and testing headwear changes required loading the entire garment builder monolith.

## Decision
Extract `createRealisticHeadwearGeometry` verbatim into an acyclic leaf module `apps/web/src/lib/headwearBuilder3D.js` exposing `buildRealisticHeadwearGeometry(options, deps)`:
- Imports `RE_HAT_*` classification regexes directly from `./garmentLengthProfile.js` and `hasUnicodeTerm` from `./unicodeMatch.js` (zero circular imports, zero duplicated regexes).
- Receives shared anatomical/math helpers (`defaultGetTorsoSlice`, `sampleAnatomicalNeckRing`, `clamp`, `smoothstep`, `sampleOpaqueUSpan`, `clampHeadwearVerticesToRaisedHood`) via `deps` injection from `garmentBuilder3D.js`.
- `garmentBuilder3D.js` retains the exported `createRealisticHeadwearGeometry(options = {})` facade so all existing callers and tests keep identical signatures and behavior.

## Consequences
- `garmentBuilder3D.js` shrinks from ~8,145 lines to ~6,040 lines.
- `headwearBuilder3D.js` is independently readable and testable as a focused ~2,146-line module.
- No runtime or API changes for callers of `createRealisticHeadwearGeometry`.
