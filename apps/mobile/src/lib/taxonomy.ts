/**
 * apps/mobile/src/lib/taxonomy.ts
 *
 * Thin typed Mobile re-export shim for @dressapp/api-client taxonomy.
 */
import type { TFunction } from 'i18next';
import * as shared from '@dressapp/api-client';

export const CATEGORY_OPTIONS = shared.CATEGORY_OPTIONS as readonly string[];
export const SUBCATEGORY_OPTIONS = shared.SUBCATEGORY_OPTIONS as Record<string, string[]>;
export const COLOR_OPTIONS = shared.COLOR_OPTIONS as Array<{ name: string; hex: string }>;
export const SEASON_OPTIONS = shared.SEASON_OPTIONS as readonly string[];
export const FORMALITY_OPTIONS = shared.FORMALITY_OPTIONS as readonly string[];
export const GENDER_OPTIONS = shared.GENDER_OPTIONS as readonly string[];
export const DRESS_CODE_OPTIONS = shared.DRESS_CODE_OPTIONS as readonly string[];
export const CONDITION_OPTIONS = shared.CONDITION_OPTIONS as readonly string[];
export const QUALITY_OPTIONS = shared.QUALITY_OPTIONS as readonly string[];
export const INTENT_OPTIONS = shared.INTENT_OPTIONS as readonly string[];
export const INTENT_VALUES = shared.INTENT_VALUES as readonly string[];
export const PATTERN_OPTIONS = shared.PATTERN_OPTIONS as readonly string[];
export const ALL_CURRENCY_OPTIONS = shared.ALL_CURRENCY_OPTIONS as readonly string[];
export const FIT_OPTIONS = shared.FIT_OPTIONS as readonly string[];
export const STATE_OPTIONS = shared.STATE_OPTIONS as readonly string[];

export const normalizePatternCode = (value?: string): string => shared.normalizePatternCode(value);
export const canonicalMobileCategoryKey = (code?: string): string => shared.canonicalMobileCategoryKey(code);
export const canonicalCategoryKey = (code?: string): string => shared.canonicalCategoryKey(code);
export const isMobileMidLayerGarment = (item?: any): boolean => shared.isMobileMidLayerGarment(item);
export const isMidLayerGarment = (item?: any): boolean => shared.isMidLayerGarment(item);
export const resolveEffectiveCategoryKey = (item?: any): string => shared.resolveEffectiveCategoryKey(item);
export const resolveCanonicalCategoryValue = (item?: any): string => shared.resolveCanonicalCategoryValue(item);

export const labelForCategory = (code?: string, t?: TFunction): string => shared.labelForCategory(code, t);
export const labelForItemCategory = (item?: any, t?: TFunction): string => shared.labelForItemCategory(item, t);
export const labelForSubCategory = (code?: string, t?: TFunction): string => shared.labelForSubCategory(code, t);
export const labelForSeason = (code?: string, t?: TFunction): string => shared.labelForSeason(code, t);
export const labelForFormality = (code?: string, t?: TFunction): string => shared.labelForFormality(code, t);
export const labelForDressCode = (code?: string, t?: TFunction): string => shared.labelForDressCode(code, t);
export const labelForCondition = (code?: string, t?: TFunction): string => shared.labelForCondition(code, t);
export const labelForQuality = (code?: string, t?: TFunction): string => shared.labelForQuality(code, t);
export const labelForIntent = (code?: string, t?: TFunction): string => shared.labelForIntent(code, t);
export const canonicalColorKey = (code?: string): string => shared.canonicalColorKey(code);
export const CANONICAL_COLOR_HEX = shared.CANONICAL_COLOR_HEX as Record<string, string>;
export const getColorHex = (code?: string): string => shared.getColorHex(code);
export const labelForColor = (code?: string, t?: TFunction): string => shared.labelForColor(code, t);
export const labelForGender = (code?: string, t?: TFunction): string => shared.labelForGender(code, t);
export const labelForState = (code?: string, t?: TFunction): string => shared.labelForState(code, t);
export const labelForSource = (code?: string, t?: TFunction): string => shared.labelForSource(code, t);
export const labelForRole = (code?: string, t?: TFunction, item?: any): string => shared.labelForRole(code, t, item);
export const labelForItemType = (code?: string, t?: TFunction): string => shared.labelForItemType(code, t);
export const labelForPattern = (code?: string, t?: TFunction): string => shared.labelForPattern(code, t);
export const labelForFit = (code?: string, t?: TFunction, isRtl?: boolean): string => shared.labelForFit(code, t, isRtl);
export const labelForProfession = (code?: string, t?: TFunction): string => shared.labelForProfession(code, t) || '';
export const canonicalSubCategoryKey = (raw?: string): string => shared.canonicalSubCategoryKey(raw);
export const canonicalCategoryForSubCategory = (raw?: string): string | null => shared.canonicalCategoryForSubCategory(raw);
export const canonicalMaterialKey = (raw?: string): string => shared.canonicalMaterialKey(raw);
export const labelForMaterial = (raw?: string, t?: TFunction): string => shared.labelForMaterial(raw, t);
export const labelForTag = (raw?: string, t?: TFunction): string => shared.labelForTag(raw, t);
export const getTaxonomyMismatches = (itemA: any, itemB: any): string[] => shared.getTaxonomyMismatches(itemA, itemB);
export const isHijabGarment = (item?: any): boolean => shared.isHijabGarment(item);
