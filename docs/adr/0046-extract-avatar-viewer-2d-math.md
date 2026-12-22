# ADR-0046: Extract 2D Topography & Shoulder-Line Math (`AvatarViewer2DMath`)

- **Status**: Accepted
- **Date**: 2026-12-22
- **Scope**: `apps/web/src/components/AvatarViewer2D.jsx`, `apps/web/src/lib/avatarViewer2DMath.js`

## Context
`apps/web/src/components/AvatarViewer2D.jsx` mixed ~490 lines of pure, React-free, DOM-free 2D garment topography and alpha-contour shoulder-line math (`FITTED_AVATAR_SLOTS`, `isSleevelessVestGarment`, `getBottomTopography`, `isStraplessGarment`, `getDressTopography`, `getTopTopography`, `getOuterwearTopography`, `calculateGarmentShoulderLine`) with React rendering, caching, and WebGL bridge logic.

## Decision
Extract those functions verbatim into an acyclic leaf module `apps/web/src/lib/avatarViewer2DMath.js`:
- Imports only `isSleevelessVestText` from `./garmentClassifier` (zero React/DOM/Three.js dependencies).
- `AvatarViewer2D.jsx` imports `isSleevelessVestGarment` and re-exports all seven public symbols so existing callers and tests keep identical imports.

## Consequences
- `AvatarViewer2D.jsx` shrinks from 2,168 lines to ~1,698 lines.
- Pure 2D topography and shoulder-line math lives cleanly under `apps/web/src/lib/` and can be imported without pulling in React components.
- Zero runtime or API changes.
