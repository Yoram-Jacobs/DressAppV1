/**
 * Thin Web re-export shim for @dressapp/api-client taxonomy.
 * Preserves automatic document.documentElement.dir === 'rtl' fallback for labelForFit.
 */
import { labelForFit as _sharedLabelForFit } from '@dressapp/api-client';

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
  isMidLayerGarment,
  isOuterShellGarment,
  isHijabGarment,
  resolveEffectiveCategoryKey,
  resolveCanonicalCategoryValue,
  canonicalCategoryKey,
  canonicalColorKey,
  CANONICAL_COLOR_HEX,
  getColorHex,
  canonicalSubCategoryKey,
  canonicalCategoryForSubCategory,
  canonicalMaterialKey,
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
} from '@dressapp/api-client';

export const labelForFit = (value, t, isRtl) => {
  const rtl = isRtl !== undefined
    ? isRtl
    : (typeof document !== 'undefined' && document.documentElement?.dir === 'rtl');
  return _sharedLabelForFit(value, t, rtl);
};
