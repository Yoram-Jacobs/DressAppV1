/**
 * Thin compatibility re-export shim — canonical implementation lives in
 * `@dressapp/api-client` (`packages/api-client/src/outfitComposition.js`, ADR-0015).
 */
export {
  ACCESSORY_ROLES,
  normalizeOutfitSlotRole,
  resolveGarmentSlot,
  findClosetItem,
  isMidLayerGarment,
  hydrateOutfitPieces,
  buildOutfitItemsMap,
  extractOutfitDetailColors,
  proposalToOutfit,
  resolveOutfitPieceIndex,
  replaceOutfitPiece,
  addGarmentToDraft,
  removeGarmentsFromDraft,
  filterCompatibleClosetCandidates,
  buildOutfitSavePayload,
  buildDailyProposalUpdatePayload,
} from '@dressapp/api-client';
