/**
 * apps/mobile/src/lib/fitCompatibility.ts
 *
 * Thin mobile TypeScript wrapper around `@dressapp/api-client` fit presenter.
 * Fit evaluation & privacy masking live exclusively in backend `fit_matching.py`.
 */
import type { TFunction } from 'i18next';
import {
  presentListingFit as _presentListingFit,
  checkListingFit as _checkListingFit,
  getCardFitBadge as _getCardFitBadge,
} from '@dressapp/api-client';

export type NormalizedGender = 'men' | 'women' | 'unisex' | 'kids' | null;

export type SizeDifference =
  | 'exact'
  | 'one_size'
  | 'too_large'
  | 'too_small'
  | 'different'
  | 'missing_listing'
  | 'missing_user'
  | null;

export interface FitReasoningPoint {
  type: 'gender' | 'size' | 'info';
  title: string;
  text: string;
}

export interface ServerFitDimension {
  key: 'height' | 'weight' | 'chest' | 'waist' | 'hip' | 'foot_length' | string;
  role: 'primary' | 'secondary';
  status: 'match' | 'close' | 'mismatch';
  direction: 'similar' | 'smaller' | 'larger';
  delta_band:
    | 'within_tolerance'
    | 'slightly_smaller'
    | 'slightly_larger'
    | 'much_smaller'
    | 'much_larger'
    | string;
  label?: string;
  deltaLabel?: string;
}

export interface FitBadge {
  tone: 'match' | 'close' | 'mismatch';
  method: string;
  label: string;
}

export interface FitCheckResult {
  isCompatible: boolean;
  hasMismatch: boolean;
  hasGenderMismatch: boolean;
  hasSizeMismatch: boolean;
  hasMissingData: boolean;
  isMeasurementMatch: boolean;
  isCloseFit: boolean;
  fitMethod: 'body_measurements' | 'label_fallback' | 'accessory_exempt' | null;
  fitStatus: 'match' | 'close' | 'mismatch' | 'fallback' | null;
  fitScore: number | null;
  fitDirection?: string | null;
  dimensions: ServerFitDimension[];
  fallbackReason?: string | null;
  missingBuyerFields: string[];
  listingGender?: NormalizedGender;
  userGender?: NormalizedGender;
  listingGenderText?: string;
  userGenderText?: string;
  listingSize?: string;
  userSize?: string;
  category?: string;
  reasoning: string;
  reasoningPoints: FitReasoningPoint[];
  title?: string;
  badgeVariant?: string;
  badgeLabel?: string;
}

export type TranslateFn = TFunction | ((key: string, opts?: Record<string, any>) => string);

export const presentListingFit = _presentListingFit as unknown as (
  listing: any,
  user: any,
  t?: TranslateFn
) => FitCheckResult;

export const checkListingFit = _checkListingFit as unknown as (
  listing: any,
  user: any,
  t?: TranslateFn
) => FitCheckResult;

export const getCardFitBadge = _getCardFitBadge as unknown as (
  listing: any,
  t?: TranslateFn
) => FitBadge | null;
