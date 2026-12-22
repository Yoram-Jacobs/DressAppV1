# ADR-0045: Consolidate Vest & Mid-Layer Predicates in `garmentClassifier.js`

- **Status**: Accepted
- **Date**: 2026-12-22
- **Scope**: `apps/web/src/lib/garmentClassifier.js`, `apps/web/src/lib/garmentStageNormalizer.js`, `apps/web/src/components/AvatarViewer2D.jsx`

## Context
Multilingual vest/waistcoat/gilet and outerwear mid-layer checks were copy-pasted across multiple files:
- `garmentStageNormalizer.js` maintained its own `RE_OUTER_MID_LAYER` regex instead of reusing `isOuterwearMidLayer` from `garmentClassifier.js`.
- `AvatarViewer2D.jsx` already imported `isSleevelessVestText` from `garmentClassifier.js` yet still had three 17–24-line hand-rolled `.includes('vest') || .includes('waistcoat') || ...` chains.

## Decision
Make `apps/web/src/lib/garmentClassifier.js` the single source of truth for both predicates:
- Replace `RE_OUTER_MID_LAYER` in `garmentStageNormalizer.js` with `isOuterwearMidLayer` from `./garmentClassifier`.
- Replace all three manual vest/waistcoat/gilet `.includes(...)` blocks in `AvatarViewer2D.jsx` with the already-imported `isSleevelessVestText(...)`.

## Consequences
- Removes ~70 lines of duplicated multilingual keyword lists with zero behavioral drift on vest/mid-layer classification.
- Future language additions to `RE_SLEEVELESS_VEST_TERMS` or `RE_OUTERWEAR_MIDLAYER_WORDS` propagate automatically across 2D, 3D, and stage normalization.
