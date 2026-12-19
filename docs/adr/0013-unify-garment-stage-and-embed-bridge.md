# ADR-0013: Unify 2D/3D Garment Stage Normalization & Web↔Mobile Embed Bridge

## Status
Accepted (Candidate 7 of `architecture-review-20261219-035141.html`)

## Context
- **Circular Import & Duplicated Stage Normalizers**: `garmentSilhouette.js` imported `resolveGarmentLength` from the 7,378-line `garmentBuilder3D.js`, creating a live circular import. Meanwhile, slot/headwear/image normalization was duplicated inline across `AvatarViewer2D.jsx` (~288 lines), `OutfitPiecePreview.jsx` (~140 lines), and a shallow 49-line `AvatarViewer.jsx` wrapper that manually enumerated forwarded props (silently dropping `initialEvaluation`).
- **Drifting Web↔Mobile Embed Protocols**: Both embed pairs (`DressingRoom3DEmbed.jsx ↔ DressingRoom3DModal.tsx` and `AvatarStageEmbed.jsx ↔ FittedAvatarStage.tsx`) copy-pasted URL stripping, JSON escaping, payload injection, deduplication, and crash-retry logic with zero unit tests. `DressingRoom3DModal.tsx` also skipped base64 stripping on `outfitItems` and injected a `<style>` CSS-hiding hack (`standaloneNoticeGuardScript`) despite `DressingRoom3D` already honoring `standaloneMode`.

## Decision
1. **Pure Length / Headwear / Silhouette Leaf Module (`apps/web/src/lib/garmentLengthProfile.js`)**
   - Extracts all pure length/cut/headwear Unicode regexes (`RE_*_LENGTH`, `RE_HAT_*`, `RE_DRESS_*`, `RE_CROP_TOP_CUT`, `RE_COAT_OUTER_CUT`, `RE_HOODIE_SWEATSHIRT_CUT`), `HEM_LANDMARKS`, `resolveHemLandmarkY`, `resolveGarmentLength`, and `extractApparelSilhouetteProfile` verbatim with zero `three` imports.
   - `garmentSilhouette.js` imports `resolveGarmentLength` from `garmentLengthProfile.js`, eliminating the cycle.
   - `garmentBuilder3D.js` shrinks by ~970 lines and re-exports every moved symbol for full backward compatibility (zero 3D mesh/hat geometry changes).

2. **Pure Garment Stage Normalizer (`apps/web/src/lib/garmentStageNormalizer.js`)**
   - Centralizes `isOuterMidLayerDoc`, `resolvePieceImageUrl`, `resolveStageGarmentSlot` (with all 6 anatomical safety guards), `normalizeAvatarViewerGarments`, and `normalizeOutfitPiecePreviewSlots`.
   - Removes inline duplicates from `AvatarViewer2D.jsx` and `OutfitPiecePreview.jsx`.

3. **Delete Shallow `AvatarViewer.jsx`**
   - Moves `effectiveSex = isMaleGender(sex) ? 'male' : 'female'` directly into `AvatarViewer2D.jsx`, re-points all 12 importers to `AvatarViewer2D`, and deletes `apps/web/src/components/AvatarViewer.jsx`.

4. **Unified Isomorphic Web↔Mobile Embed Bridge (`packages/api-client/src/embedBridge.js`)**
   - Single source of truth for `EMBED_CHANNELS`, `resolveEmbedBaseUrl`, `resolveEmbedUrl`, `hasRemoteImageUrl`, `compactEmbedGarment`, `compactEmbedOutfitItems`, `compactEmbedClosetItems`, `serializeEmbedPayload`, `buildEmbedBootstrapScript`, `buildEmbedUpdateScript`, `parseEmbedInboundMessage`, `formatEmbedOutboundMessage`, and `createInMemoryEmbedTransport` (deterministic in-memory test adapter).
   - Consumed via thin platform hooks: `apps/web/src/lib/useEmbedBridgeReceiver.js` (`DressingRoom3DEmbed.jsx`, `AvatarStageEmbed.jsx`) and `apps/mobile/src/hooks/useEmbedBridgeWebView.ts` (`FittedAvatarStage.tsx`, `DressingRoom3DModal.tsx`).
   - `DressingRoom3DModal.tsx` now compacts `outfitItems` and drops the `standaloneNoticeGuardScript` CSS injection hack (Option A), relying on `DressingRoom3D`'s `standaloneMode` prop.

## Verification
- New unit tests: `apps/web/src/lib/__tests__/garmentStageNormalizer.test.js` (including cycle-break regression guard) and `apps/web/src/lib/__tests__/embedBridge.test.js` (using `createInMemoryEmbedTransport`).
- Existing regression suites: `dynamicAvatar.test.jsx`, `outfitAesthetics.test.jsx`, `dressingRoom3D.test.jsx`, `coatLayer3D.test.jsx`, `hoodedTemplates3D.test.jsx`, `OutfitPlannerPane.test.jsx`, and `DressMeShuffler.test.jsx`.
- Full production web build (`yarn --cwd apps/web build`) and mobile TypeScript check (`npx --prefix apps/mobile tsc --noEmit`).
