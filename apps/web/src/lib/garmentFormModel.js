/**
 * Thin Web re-export shim for @dressapp/api-client garmentFormModel.
 * Injects Web's formatCurrency, localizeStarterItem, and window language fallback.
 */
import { formatCurrency } from '@/lib/currency';
import { localizeStarterItem } from '@/lib/onboardingStore';
import {
  fmtCents as _sharedFmtCents,
  hydrateGarmentFromAnalysis as _sharedHydrate,
  toGarmentFormState as _sharedToFormState,
  buildGarmentPatch as _sharedBuildPatch,
} from '@dressapp/api-client/src/garmentFormModel.js';

export {
  ALL_CURRENCY_OPTIONS,
  CATEGORY_OPTIONS,
  CONDITION_OPTIONS,
  DRESS_CODE_OPTIONS,
  FIT_OPTIONS,
  GENDER_OPTIONS,
  INTENT_VALUES,
  PATTERN_OPTIONS,
  QUALITY_OPTIONS,
  SEASON_OPTIONS,
  STATE_OPTIONS,
  EDITABLE_FIELDS,
  resolveDefaultGarmentSource,
  getDefaultCurrency,
  priceCentsToMajorUnits,
  majorUnitsToPriceCents,
  toggleSeasonSelection,
  normalizeWeightedTags,
  sanitizeArabicBleedInHebrew,
  formatDetectedGarmentLabel,
  createBlankGarmentForm,
  buildReceiptLockedFields,
  applyFormToOptimisticItem,
  buildGarmentCreatePayload,
} from '@dressapp/api-client/src/garmentFormModel.js';

export const fmtCents = (cents, currency = 'USD') =>
  _sharedFmtCents(cents, currency, formatCurrency);

export function hydrateGarmentFromAnalysis(analysis, user = null, t = null, i18n = null) {
  const resolvedI18n = i18n?.language
    ? i18n
    : (typeof window !== 'undefined'
      ? { language: window.__currentLang || window.localStorage?.getItem('i18nextLng') || user?.preferred_language || 'en' }
      : i18n);
  return _sharedHydrate(analysis, user, t, resolvedI18n);
}

export function toGarmentFormState(rawItem, user = null, t = null) {
  return _sharedToFormState(rawItem, user, t, { localizeItem: localizeStarterItem });
}

export function buildGarmentPatch(loadedItem, form, user = null, t = null) {
  return _sharedBuildPatch(loadedItem, form, user, t, { localizeItem: localizeStarterItem });
}
