/**
 * apps/mobile/src/lib/suitcaseHelpers.ts
 *
 * Formatting, categorization, closet matching, and missing-item gap extraction helpers
 * shared across SuitcaseScreen and Suitcase UI subcomponents. Mirrors apps/web/src/pages/Suitcase.jsx.
 */

import type { TFunction } from 'i18next';
import { getItemImageUrl, resolveImageUrl } from '@mobile/lib/imageUtils';
import { labelForCategory, labelForRole } from '@mobile/lib/taxonomy';
import type {
  MissingSuitcaseItem,
  PackingData,
  SuitcaseItem,
  SuitcaseOutfit,
} from '@mobile/lib/stores/suitcaseStore';
import {
  CATEGORY_ORDER,
  PURPOSE_OPTIONS,
  addDaysIso,
  computeTripDays,
  extractMissingItemsPure,
  findClosetMatch,
  getGroupedCategory,
  isValidIsoDate,
  normalizeDateString,
  todayIsoDate,
} from '@mobile/lib/suitcasePure';

export {
  CATEGORY_ORDER,
  PURPOSE_OPTIONS,
  addDaysIso,
  computeTripDays,
  findClosetMatch,
  getGroupedCategory,
  isValidIsoDate,
  normalizeDateString,
  todayIsoDate,
};

export function resolveSuitcaseItemImage(item: any): string | undefined {
  if (!item) return undefined;
  return (
    getItemImageUrl(item, { viewMode: 'repaired' }) ||
    resolveImageUrl(
      item.reconstructed_image_url ||
        item.clean_image_url ||
        item.segmented_image_url ||
        item.original_image_url ||
        item.image_url ||
        item.thumbnail_data_url
    )
  );
}

export function formatTimeToWear(time: string | undefined | null, t: TFunction): string {
  if (!time || typeof time !== 'string') return '';
  const norm = time.toLowerCase().trim().replace(/\s+/g, '_');
  const translated = t(`suitcase.time_${norm}`, { defaultValue: '' });
  return translated || time;
}

export function formatRecommendationSource(source: string | undefined | null, t: TFunction): string {
  if (!source || typeof source !== 'string') return '';
  const trimmed = source.trim();
  if (trimmed.startsWith('Marketplace Suggestion:')) {
    const rest = trimmed.replace('Marketplace Suggestion:', '').trim();
    return `${t('suitcase.marketplaceSuggestion', { defaultValue: 'Marketplace Suggestion' })}: ${rest}`;
  }
  if (trimmed.startsWith('Local Store:')) {
    const rest = trimmed.replace('Local Store:', '').trim();
    return `${t('suitcase.localStore', { defaultValue: 'Local Store' })}: ${rest}`;
  }
  if (trimmed === 'Local Shopping Advice') {
    return t('suitcase.localShoppingAdvice', { defaultValue: 'Local Shopping Advice' });
  }
  return trimmed;
}

export function formatReasonNeeded(reason: string | undefined | null, t: TFunction): string {
  if (!reason || typeof reason !== 'string') return '';
  const trimmed = reason.trim();
  if (trimmed.startsWith('Required for ')) {
    const rawOutfit = trimmed.replace('Required for ', '').replace(/\s*outfit$/i, '').trim();
    const outMatch = rawOutfit.match(/^Outfit\s*(\d+)$/i);
    const outTranslated = outMatch
      ? `${t('suitcase.defaultOutfitName', { defaultValue: 'Outfit' })} ${outMatch[1]}`
      : rawOutfit;
    return `${t('suitcase.requiredForLabel', { defaultValue: 'Required for' })} ${outTranslated}`;
  }
  return trimmed;
}

export function formatChecklistItemTitle(
  title: string | undefined | null,
  isMissing: boolean | undefined,
  t: TFunction,
  category?: string
): string {
  const safeTitle = (title || '').trim();
  if (!isMissing && !safeTitle.startsWith('Missing')) {
    return safeTitle || labelForCategory(category || 'other', t);
  }

  let base = safeTitle;
  const prefixMatch = safeTitle.match(/^Missing\s+(?:item|garment):\s*(.*)$/i);
  if (prefixMatch) {
    base = (prefixMatch[1] || '').trim();
  }

  const normalized = base.toLowerCase();
  if (!base || normalized === 'missing item' || normalized === 'missing garment') {
    const catName = labelForCategory(category || 'other', t);
    return `${t('suitcase.missingItemPrefix', { defaultValue: 'Missing item:' })} ${catName}`;
  }

  if (isMissing || prefixMatch) {
    return `${t('suitcase.missingItemPrefix', { defaultValue: 'Missing item:' })} ${base}`;
  }
  return safeTitle;
}

export function formatMissingItemDescription(
  description: string | undefined | null,
  t: TFunction,
  role?: string
): string {
  const safeDesc = (description || '').trim();
  const normalized = safeDesc.toLowerCase();
  if (!safeDesc || normalized === 'missing item' || normalized === 'missing garment') {
    const roleLabel = labelForRole(role || 'other', t);
    return `${t('suitcase.missingItemPrefix', { defaultValue: 'Missing item:' })} ${roleLabel}`;
  }
  return safeDesc;
}

export function extractMissingItems(data?: PackingData | null): MissingSuitcaseItem[] {
  return extractMissingItemsPure(data);
}

export function computeCountdownText(
  departureTime: string | undefined | null,
  returnTime: string | undefined | null,
  t: TFunction
): string {
  if (!departureTime || !returnTime) return '';
  const now = new Date();
  const dep = new Date(departureTime);
  const ret = new Date(returnTime);
  if (Number.isNaN(dep.getTime()) || Number.isNaN(ret.getTime())) return '';

  const diffDays = Math.ceil((dep.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays > 0) {
    return t('suitcase.departsIn', {
      count: diffDays,
      defaultValue: `Departs in ${diffDays} days`,
    });
  }
  if (now <= ret) {
    const left = Math.max(0, Math.ceil((ret.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
    return t('suitcase.travelingDays', {
      count: left,
      defaultValue: `Traveling: ${left} days remaining`,
    });
  }
  return t('suitcase.tripCompleted', {
    defaultValue: 'Trip completed. Unpacking ready.',
  });
}

export function buildOutfitDisplayTitle(outfit: SuitcaseOutfit, idx: number, t: TFunction): string {
  const rawName = outfit?.outfit_name;
  if (rawName && typeof rawName === 'string' && rawName.trim()) {
    const m = rawName.trim().match(/^Outfit\s*(\d+)$/i);
    if (m) {
      return `${t('suitcase.defaultOutfitName', { defaultValue: 'Outfit' })} ${m[1]}`;
    }
    return rawName.trim();
  }
  return `${t('suitcase.defaultOutfitName', { defaultValue: 'Outfit' })} ${idx + 1}`;
}

export function normalizePackingChecklistItem(rawItem: any): SuitcaseItem {
  const isMissing = Boolean(rawItem?.is_missing || rawItem?.status === 'missing');
  return {
    ...rawItem,
    id: String(rawItem?.id || rawItem?.closet_item_id || rawItem?.title || Math.random()),
    title: rawItem?.title || rawItem?.name || '',
    category: rawItem?.category || rawItem?.role || 'other',
    checked: Boolean(rawItem?.checked ?? rawItem?.is_packed ?? rawItem?.packed),
    is_missing: isMissing,
    recommendation_source: rawItem?.recommendation_source || null,
    recommendation_url: rawItem?.recommendation_url || null,
    thumbnail_data_url: rawItem?.thumbnail_data_url || null,
    reconstructed_image_url: rawItem?.reconstructed_image_url || null,
    clean_image_url: rawItem?.clean_image_url || null,
    segmented_image_url: rawItem?.segmented_image_url || null,
    original_image_url: rawItem?.original_image_url || null,
  };
}
