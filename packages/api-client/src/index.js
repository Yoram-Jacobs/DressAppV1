/**
 * packages/api-client/src/index.js
 *
 * Public API for @dressapp/api-client.
 *
 * USAGE:
 *   import { createApiClient, buildApi } from '@dressapp/api-client';
 *
 *   const { client, API_BASE, tokenStore, userStore } = createApiClient({ ...adapters });
 *   export const api = buildApi(client);
 */

// ============================================================
// Client factory (platform-adaptive)
// ============================================================
export { createApiClient } from './client.js';

// ============================================================
// Domain adapters builder
// ============================================================
import { auth } from './auth.js';
import { users } from './users.js';
import { closet } from './closet.js';
import { listings } from './listings.js';
import { transactions } from './transactions.js';
import { stylist } from './stylist.js';
import { outfits } from './outfits.js';
import { suitcase } from './suitcase.js';
import { admin } from './admin.js';
import { trends } from './trends.js';
import { professionals } from './professionals.js';
import { promotions } from './promotions.js';
import { pricing } from './pricing.js';
import { share } from './share.js';
import { calendar, misc } from './misc.js';
import { campaignApi } from './campaigns.js';
import { avatar } from './avatar.js';

import { sync, syncManager } from './sync.js';

/**
 * Build the merged `api` object from domain modules.
 * Each domain module is a plain object of functions that already
 * close over the `client` import from ./client.js.
 *
 * NOTE: The domain modules (auth.js, closet.js, etc.) import `client`
 * from './client.js'. Because createApiClient() mutates the module-level
 * `client` export via axios.create(), the domain modules see the
 * configured instance after createApiClient() has been called once.
 *
 * This function simply assembles the spread for backward compatibility.
 */
export function buildApi() {
  const merged = {
    ...auth,
    ...users,
    ...closet,
    ...listings,
    ...transactions,
    ...stylist,
    ...outfits,
    ...suitcase,
    ...admin,
    ...trends,
    ...professionals,
    ...promotions,
    ...pricing,
    ...share,
    ...avatar,
    ...calendar,
    ...misc,
    ...campaignApi,
    ...sync,
  };
  merged.outfits = outfits;
  merged.closet = closet;
  merged.misc = misc;

  // Make merged.stylist both callable as a function (api.stylist(formData))
  // and accessible as a namespace (api.stylist.transcribeAudio(...)).
  const callableStylist = (formData) => stylist.stylist(formData);
  Object.assign(callableStylist, stylist);
  merged.stylist = callableStylist;
  return merged;
}

const callableStylist = (formData) => stylist.stylist(formData);
Object.assign(callableStylist, stylist);

// ============================================================
// Individual adapters (for focused imports in mobile screens)
// ============================================================
export { auth, users, closet, listings, transactions, callableStylist as stylist, outfits };
export { suitcase, admin, trends, professionals, promotions, pricing, share, avatar };
export { calendar, misc, campaignApi, sync, syncManager };

// ============================================================
// Streaming utilities
// ============================================================
export { streamNdjson } from './streamNdjson.js';
export { presentListingFit, checkListingFit, getCardFitBadge } from './fitPresenter.js';
export { deriveSizeFromPreferences } from './sizePreferences.js';
export {
  SAVED_SHOPPING_STORES_KEY,
  SHOPPING_FAB_POS_KEY,
  CHROME_EXTENSION_STORE_URL,
  STORE_CATEGORIES,
  CURATED_PLATFORMS,
  DEFAULT_SAVED_STORE_IDS,
  getBrandFitTipKey,
  isUrlString,
  normalizeShoppingUrl,
  extractUrlFromText,
  isProductUrl,
  extractHostname,
  matchCuratedPlatform,
  buildCustomStoreFromUrl,
  calculateBrandSizes,
} from './shoppingCatalog.js';
export {
  normalizeSandboxCategory,
  resolveSandboxSlot,
  getListingSlotFlags,
  getDefaultSandboxTab,
  categorizeClosetForSandbox,
  buildManualPiecesMap,
  buildManualSelectedPieces,
  extractSandboxColors,
  resolveCompletedLookPieces,
  buildCompletedLookPiecesMap,
  extractCompletedLookColors,
  buildCompleteOutfitRequest,
  buildManualLookSavePayload,
  buildCompletedLookSavePayload,
  buildSandbox3DOutfit,
} from './sandboxModel.js';
export {
  CATEGORY_ORDER,
  PURPOSE_OPTIONS,
  KNOWN_WELCOME_MESSAGES,
  cleanPrefix,
  deduplicateSentences,
  separateModestyAndSafety,
  normalizeDateString,
  isValidIsoDate,
  todayIsoDate,
  addDaysIso,
  computeTripDays,
  getGroupedCategory,
  groupPackingListByCategory,
  findClosetMatch,
  extractMissingItems,
  buildSuitcaseOutfitItemsMap,
  buildSuitcase3DOutfit,
  formatRecommendationSource,
  formatTimeToWear,
  normalizePackingChecklistItem,
  buildSuitcaseChatPayload,
  buildSuitcasePackPayload,
  matchesSuitcaseItem,
  buildChecklistEntryFromClosetItem,
  buildOutfitPieceFromClosetItem,
  isItemStillUsedInOutfits,
  applySuitcaseChecklistSwap,
  applySuitcaseOutfitPieceSwap,
} from './suitcaseModel.js';
export {
  EMBED_CHANNELS,
  resolveEmbedBaseUrl,
  resolveEmbedUrl,
  hasRemoteImageUrl,
  compactEmbedGarment,
  compactEmbedOutfitItems,
  compactEmbedClosetItems,
  serializeEmbedPayload,
  buildEmbedBootstrapScript,
  buildEmbedUpdateScript,
  parseEmbedInboundMessage,
  formatEmbedOutboundMessage,
  createInMemoryEmbedTransport,
} from './embedBridge.js';
export {
  isMultiPieceGroup,
  deriveGroupSetName,
  collectGroupItemsForGarment,
  classifyGroupPieceForSet,
  expandGroupSetPieces,
} from './groupSets.js';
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
} from './outfitComposition.js';
export {
  AESTHETIC_ISSUE_TITLE_KEYS,
  AESTHETIC_ISSUE_MESSAGE_KEYS,
  AESTHETIC_ISSUE_ACTION_KEYS,
  normalizeEvaluationPayloadItems,
  extractTightOverLooseConflict,
  enrichOutfitEvaluation,
  buildEvaluationItemSignature,
  buildEvaluationCacheKey,
  hasReplacementSuggestions,
  createOutfitEvaluationClient,
  presentOutfitAestheticNotice,
} from './outfitAesthetics.js';
export {
  escapeRegexFragment,
  buildUnicodeTermRegex,
  hasUnicodeTerm,
  unicodeBoundaryRegex,
} from './unicodeMatch.js';
export {
  slug,
  CATEGORY_OPTIONS,
  SUBCATEGORY_OPTIONS,
  COLOR_OPTIONS,
  DRESS_CODE_OPTIONS,
  FORMALITY_OPTIONS,
  GENDER_OPTIONS,
  SEASON_OPTIONS,
  STATE_OPTIONS,
  CONDITION_OPTIONS,
  QUALITY_OPTIONS,
  PATTERN_OPTIONS,
  normalizePatternCode,
  INTENT_VALUES,
  INTENT_OPTIONS,
  ALL_CURRENCY_OPTIONS,
  FIT_OPTIONS,
  CANONICAL_CATEGORY_KEYS,
  TAG_REVERSE_MAP,
  isMobileMidLayerGarment,
  isOuterShellGarment,
  isHijabGarment,
  resolveEffectiveCategoryKey,
  resolveCanonicalCategoryValue,
  canonicalCategoryKey,
  canonicalMobileCategoryKey,
  canonicalColorKey,
  CANONICAL_COLOR_HEX,
  getColorHex,
  canonicalSubCategoryKey,
  canonicalCategoryForSubCategory,
  canonicalMaterialKey,
  labelForFit,
  labelForItemCategory,
  labelForCategory,
  labelForDressCode,
  labelForGender,
  labelForSeason,
  labelForState,
  labelForCondition,
  labelForQuality,
  labelForPattern,
  labelForFormality,
  labelForIntent,
  labelForSource,
  labelForRole,
  labelForColor,
  labelForSubCategory,
  labelForItemType,
  labelForMaterial,
  labelForTag,
  labelForProfession,
  makeLabeledOptions,
  getTaxonomyMismatches,
} from './taxonomy.js';
export {
  EDITABLE_FIELDS,
  resolveDefaultGarmentSource,
  getDefaultCurrency,
  fmtCents,
  priceCentsToMajorUnits,
  majorUnitsToPriceCents,
  toggleSeasonSelection,
  normalizeWeightedTags,
  sanitizeArabicBleedInHebrew,
  formatDetectedGarmentLabel,
  createBlankGarmentForm,
  buildReceiptLockedFields,
  hydrateGarmentFromAnalysis,
  toGarmentFormState,
  buildGarmentPatch,
  applyFormToOptimisticItem,
  buildGarmentCreatePayload,
} from './garmentFormModel.js';
export {
  HELP_TOPIC_GROUPS,
  HELP_TOPICS,
  mapRouteToTopic,
  createWikiLoader,
} from './helpCatalog.js';
export {
  DEFAULT_FRESH_MS,
  isFallbackStylistReply,
  classifyStylistError,
  hydrateStylistHistoryMessages,
  createStylistSessionStore,
} from './stylistSession.js';
export {
  HAMMING_THRESHOLD,
  HAMMING_THRESHOLD_STRICT,
  COLOR_THRESHOLD,
  HAMMING_SENTINEL,
  COLOR_SENTINEL,
  hammingDistance,
  colorDistance,
  isDuplicateMatch,
  findDuplicatesInCloset,
} from './duplicateDetection.js';
export {
  CLOSET_FRESH_MS,
  CLOSET_MIN_INC_SYNC_MS,
  isClosetStoreFresh,
  sortClosetItemsDesc,
  upsertClosetItem,
  removeClosetItem,
  removeClosetItems,
  mergeIncrementalClosetItems,
  isStarterCapsuleItem,
  countBillableClosetItems,
  computeClosetSlotSummary,
} from './closetStoreCore.js';
export {
  flagEmoji,
  localisedCountryName,
  COUNTRIES,
  resolveCountry,
  toCountryCode,
} from './countries.js';
export {
  normalizeCurrency,
  formatCurrency,
} from './currency.js';
export {
  MARKETPLACE_BROWSE_STALE_MS,
  MARKETPLACE_MINE_STALE_MS,
  MARKETPLACE_TX_STALE_MS,
  DEFAULT_BROWSE_FILTERS,
  normalizeBrowseFilterKey,
  isMarketplaceSlotFresh,
  upsertListingItem,
  removeListingItem,
  filterActiveListings,
} from './marketplaceStoreCore.js';
export {
  OUTFIT_FRESH_MS,
  OUTFIT_MIN_INC_SYNC_MS,
  isOutfitStoreFresh,
  sortOutfitsDesc,
  upsertOutfitItem,
  removeOutfitItem,
  mergeIncrementalOutfits,
} from './outfitStoreCore.js';
export {
  WORK_POLL_INTERVAL_MS,
  WORK_MIN_POLL_GAP_MS,
  WORK_ITEM_POLL_TIMEOUT_MS,
  isItemWorkPending,
  summarizeWorkJobs,
  pruneCompletedWorkJobs,
} from './workStoreCore.js';
export {
  FASHION_SYNONYMS,
  getSearchNeedles,
} from './fashionSynonyms.js';
export {
  TREND_SCOUT_FRESH_MS,
  TREND_SCOUT_ERROR_COOLDOWN_MS,
  buildTrendCacheKey,
  isTrendCacheFresh,
  collectTrendCardsForContext,
} from './trendScoutStoreCore.js';
export {
  DAILY_SUGGESTIONS_FRESH_MS,
  hasDailyProposalAccess,
  isDailySuggestionsFresh,
  extractProposalList,
} from './dailySuggestionsStoreCore.js';
export {
  ADMIN_CACHE_LIFETIME_MS,
  createInitialAdminState,
  isAdminSliceFresh,
} from './adminStoreCore.js';
export {
  ATZMAI_FEE_PERCENT,
  PLAN_CONFIG,
  CREDIT_PACK_CONFIG,
  DEFAULT_PRICING_TIERS,
  getPlanConfig,
  formatPlanPrice,
  getTierDisplayPrice,
  computeAtzmaiFeeCents,
} from './pricingPlan.js';
export {
  propagateLinkedMeasurements,
  deriveStandardSizes,
} from './linkedMeasurements.js';

