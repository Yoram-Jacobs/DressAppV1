/**
 * apps/mobile/src/components/shopping/SizeResultCard.tsx
 *
 * Shared size recommendation result card used by both SizeAssistantSheet
 * and ShoppingAssistantScreen. Displays product preview, recommended size,
 * fit confidence, reasoning, warnings, Add to My Closet, and Buy on Store.
 */

import React from 'react';
import {
  ActivityIndicator,
  I18nManager,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import * as Lucide from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, radii, spacing } from '@mobile/theme/tokens';

export interface SizeAnalysisResult {
  product?: {
    url?: string;
    title?: string;
    brand?: string | null;
    image_url?: string | null;
    price?: string | null;
    currency?: string | null;
    garment_type?: string | null;
    store?: string | null;
  };
  recommendation?: {
    recommended_size?: string | null;
    confidence?: number;
    garment_type?: string | null;
    size_chart_units?: string | null;
    matched_columns?: string[];
    reasoning?: string;
    alternatives?: Array<{ size: string; fit?: string }>;
    warnings?: string[];
    source?: string;
    elapsed_ms?: number;
    has_measurements?: boolean;
  };
  recommended_size?: string | null;
}

interface SizeResultCardProps {
  result: SizeAnalysisResult;
  fallbackStoreName?: string;
  addingToCloset?: boolean;
  addedItem?: any;
  uploadingScreenshot?: boolean;
  onAddToCloset?: () => void;
  onUploadScreenshot?: () => void;
  onViewInCloset?: (itemId: string) => void;
  compact?: boolean;
}

export function SizeResultCard({
  result,
  fallbackStoreName,
  addingToCloset = false,
  addedItem = null,
  uploadingScreenshot = false,
  onAddToCloset,
  onUploadScreenshot,
  onViewInCloset,
  compact = false,
}: SizeResultCardProps) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const isRtl = I18nManager.isRTL;

  const product = result.product;
  const rec = result.recommendation;
  const recommendedSize = rec?.recommended_size || result.recommended_size || null;
  const storeName = product?.brand || product?.store || fallbackStoreName || t('shareTarget.defaultStore', { defaultValue: 'Store' });
  const productUrl = product?.url || '';
  const confidencePct = rec?.confidence && rec.confidence > 0 ? Math.round(rec.confidence * 100) : 0;
  // Only allow saving to Closet when we actually have a garment image (prevents blank "Shared Size Chart" stubs).
  const canAddToCloset = Boolean(onAddToCloset && product?.image_url);

  const translateCol = (col?: string) => {
    const k = String(col || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    const map: Record<string, [string, string]> = {
      chest: ['profile.chest', 'Chest'],
      bust: ['shoppingHub.colBust', 'Bust'],
      waist: ['profile.waist', 'Waist'],
      hip: ['profile.hips', 'Hips'],
      hips: ['profile.hips', 'Hips'],
      shoulder: ['shoppingHub.colShoulder', 'Shoulder'],
      shoulders: ['shoppingHub.colShoulder', 'Shoulder'],
      sleeve: ['shoppingHub.colSleeve', 'Sleeve'],
      inseam: ['shoppingHub.colInseam', 'Inseam'],
      length: ['shoppingHub.colLength', 'Length'],
      thigh: ['shoppingHub.colThigh', 'Thigh'],
      foot_length: ['shoppingHub.colFootLength', 'Foot Length'],
      foot: ['shoppingHub.colFootLength', 'Foot Length'],
      shoe_size: ['shoppingHub.colShoeSize', 'Shoe Size'],
      usual_size: ['shoppingHub.colUsualSize', 'Usual Size'],
      waist_extended: ['shoppingHub.colWaistExtended', 'Waist (extended)'],
      hip_extended: ['shoppingHub.colHipExtended', 'Hip (extended)'],
      neck: ['shoppingHub.colNeck', 'Neck'],
    };
    const entry = map[k];
    return entry ? t(entry[0], { defaultValue: entry[1] }) : (col || '');
  };

  const translateFit = (fit?: string) => {
    const k = String(fit || 'alt').trim().toLowerCase();
    const map: Record<string, [string, string]> = {
      snug: ['shoppingHub.fitSnug', 'snug'],
      loose: ['shoppingHub.fitLoose', 'loose'],
      relaxed: ['shoppingHub.fitRelaxed', 'relaxed'],
      tight: ['shoppingHub.fitTight', 'tight'],
      alt: ['shoppingHub.fitAlt', 'alt'],
    };
    const entry = map[k];
    return entry ? t(entry[0], { defaultValue: entry[1] }) : (fit || '');
  };

  const translateReasoning = (raw?: string) => {
    if (!raw) return '';
    let m = raw.match(/^Heuristic match: size (\S+) comfortably accommodates both your ([a-z_ ]+?) \(([0-9.]+) cm\) and ([a-z_ ]+?) \(([0-9.]+) cm\)\.?$/i);
    if (m) {
      return t('shoppingHub.heuristicBoth', {
        size: m[1],
        col1: translateCol(m[2]),
        val1: m[3],
        col2: translateCol(m[4]),
        val2: m[5],
        defaultValue: raw,
      });
    }
    m = raw.match(/^Heuristic match: size (\S+) comfortably accommodates both your top \(([a-z_ ]+?) ([0-9.]+) cm\) and bottom \(([a-z_ ]+?) ([0-9.]+) cm\)\.?$/i);
    if (m) {
      return t('shoppingHub.heuristicBoth', {
        size: m[1],
        col1: translateCol(m[2]),
        val1: m[3],
        col2: translateCol(m[4]),
        val2: m[5],
        defaultValue: raw,
      });
    }
    m = raw.match(/^Heuristic match: size (\S+) fits your ([a-z_ ]+?) \(([0-9.]+) cm\)\.?$/i);
    if (m) {
      return t('shoppingHub.heuristicSingle', { size: m[1], col: translateCol(m[2]), val: m[3], defaultValue: raw });
    }
    m = raw.match(/^Heuristic match: your ([a-z_ ]+?) \(([0-9.]+) cm\) fits the (\S+) row\.?$/i);
    if (m) {
      return t('shoppingHub.heuristicRow', { size: m[3], col: translateCol(m[1]), val: m[2], defaultValue: raw });
    }
    m = raw.match(/^Heuristic match: your ([a-z_ ]+?) \(([0-9.]+) cm\) is right at the upper edge of the smaller size, so DressApp recommends the slightly bigger size (\S+)\.?$/i);
    if (m) {
      return t('shoppingHub.heuristicEdge', { size: m[3], col: translateCol(m[1]), val: m[2], defaultValue: raw });
    }
    m = raw.match(/^Heuristic match: your foot length \(([0-9.]+) cm\) fits size (\S+)\.?$/i);
    if (m) {
      return t('shoppingHub.heuristicFoot', { val: m[1], size: m[2], defaultValue: raw });
    }
    m = raw.match(/^Heuristic match: size (\S+) matches your standard shoe size \(([^)]+)\)\.?$/i);
    if (m) {
      return t('shoppingHub.heuristicShoe', { size: m[1], usual: m[2], defaultValue: raw });
    }
    m = raw.match(/^Heuristic match: size (\S+) matches your (?:standard|usual) size \(([^)]+)\)\.?$/i);
    if (m) {
      return t('shoppingHub.heuristicUsual', { size: m[1], usual: m[2], defaultValue: raw });
    }
    m = raw.match(/^Heuristic match: your measurements fit the (\S+) row\.?$/i);
    if (m) {
      return t('shoppingHub.heuristicAllFit', { size: m[1], defaultValue: raw });
    }
    return raw;
  };

  const openStoreUrl = () => {
    if (productUrl && /^https?:\/\//i.test(productUrl)) {
      Linking.openURL(productUrl).catch(() => {});
    }
  };

  return (
    <View style={styles.wrapper}>
      {/* Product Preview Header */}
      {product && (product.title || product.image_url || product.price) ? (
        <View
          style={[
            styles.productCard,
            {
              backgroundColor: colors.secondary,
              borderColor: colors.border,
              flexDirection: isRtl ? 'row-reverse' : 'row',
            },
          ]}
        >
          {product.image_url ? (
            <Image
              source={{ uri: product.image_url }}
              style={[styles.productImage, { borderColor: colors.border }]}
              contentFit="cover"
            />
          ) : (
            <View
              style={[
                styles.productPlaceholder,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Lucide.Shirt size={28} color={colors.mutedFg} />
            </View>
          )}
          <View style={styles.productInfo}>
            <View style={[styles.productMetaRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <View style={[styles.brandPill, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.brandPillText, { color: colors.foreground }]} numberOfLines={1}>
                  {storeName.toUpperCase()}
                </Text>
              </View>
              {product.garment_type ? (
                <Text style={[styles.garmentType, { color: colors.mutedFg }]} numberOfLines={1}>
                  {product.garment_type}
                </Text>
              ) : null}
            </View>
            <Text style={[styles.productTitle, { color: colors.foreground }]} numberOfLines={2}>
              {product.title || t('shareTarget.defaultRetailGarment', { defaultValue: 'Retail Garment' })}
            </Text>
            <View style={[styles.productFooter, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              {product.price ? (
                <Text style={[styles.productPrice, { color: colors.primary }]}>
                  {product.currency === 'USD' ? '$' : `${product.currency || ''} `}
                  {product.price}
                </Text>
              ) : (
                <View />
              )}
              {productUrl ? (
                <TouchableOpacity onPress={openStoreUrl} style={styles.storeLinkBtn} accessibilityRole="link">
                  <Text style={[styles.storeLinkText, { color: colors.mutedFg }]}>
                    {t('shareTarget.openStore', { defaultValue: 'Store Link' })}
                  </Text>
                  <Lucide.ExternalLink size={12} color={colors.mutedFg} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </View>
      ) : null}

      {/* Recommendation or Manual Fallback */}
      {recommendedSize ? (
        <View
          style={[
            styles.recCard,
            {
              backgroundColor: isDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5',
              borderColor: isDark ? 'rgba(16, 185, 129, 0.45)' : 'rgba(16, 185, 129, 0.4)',
            },
          ]}
        >
          <View style={[styles.recTopRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <View style={[styles.recLeft, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <View style={styles.checkCircle}>
                <Lucide.Check size={18} color="#FFFFFF" />
              </View>
              <View style={styles.recTitles}>
                <Text style={[styles.recEyebrow, { color: isDark ? '#6EE7B7' : '#065F46' }]}>
                  {t('shareTarget.recommendationTitle', { defaultValue: 'Best Fit for You' })}
                </Text>
                <Text style={[styles.recSize, { color: colors.foreground }]}>
                  {t('shareTarget.sizePrefix', { defaultValue: 'Size' })} {recommendedSize}
                </Text>
              </View>
            </View>

            {confidencePct > 0 ? (
              <View style={styles.confidenceBadge}>
                <Text style={styles.confidenceText}>
                  {confidencePct}% {t('shareTarget.fitConfidence', { defaultValue: 'Match' })}
                </Text>
              </View>
            ) : null}
          </View>

          {rec?.reasoning ? (
            <View
              style={[
                styles.reasoningBox,
                {
                  backgroundColor: isDark ? 'rgba(15, 23, 42, 0.5)' : 'rgba(255, 255, 255, 0.85)',
                  borderColor: 'rgba(16, 185, 129, 0.25)',
                },
              ]}
            >
              <Text style={[styles.reasoningText, { color: colors.foreground }]}>
                {translateReasoning(rec.reasoning)}
              </Text>
            </View>
          ) : null}

          {/* Warnings */}
          {Array.isArray(rec?.warnings) && rec.warnings.length > 0 ? (
            <View style={styles.warningsList}>
              {rec.warnings.map((w, idx) => (
                <View key={idx} style={[styles.warningRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Lucide.AlertTriangle size={13} color="#D97706" />
                  <Text style={[styles.warningText, { color: isDark ? '#FCD34D' : '#92400E' }]}>
                    {w}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {/* Matched columns & alternatives */}
          {(rec?.matched_columns?.length || rec?.alternatives?.length) ? (
            <View style={styles.chipsWrap}>
              {rec.matched_columns?.map((col) => (
                <View key={col} style={styles.matchedChip}>
                  <Lucide.CheckCircle2 size={11} color="#059669" />
                  <Text style={styles.matchedChipText}>{translateCol(col)}</Text>
                </View>
              ))}
              {rec.alternatives?.map((alt, i) => (
                <View
                  key={`${alt.size}-${i}`}
                  style={[styles.altChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <Text style={[styles.altChipText, { color: colors.mutedFg }]}>
                    {alt.size} ({translateFit(alt.fit)})
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {/* Action Buttons */}
          {!compact && (canAddToCloset || productUrl) ? (
            <View style={styles.actionsRow}>
              {canAddToCloset ? (
                <TouchableOpacity
                  style={[
                    styles.actionBtn,
                    { backgroundColor: addedItem ? '#059669' : colors.primary },
                  ]}
                  onPress={
                    addedItem?.id && onViewInCloset
                      ? () => onViewInCloset(addedItem.id)
                      : onAddToCloset
                  }
                  disabled={addingToCloset}
                  accessibilityRole="button"
                >
                  {addingToCloset ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : addedItem ? (
                    <>
                      <Lucide.Check size={15} color="#FFFFFF" />
                      <Text style={styles.actionBtnText}>
                        {t('shareTarget.viewInCloset', { defaultValue: 'View in Closet' })}
                      </Text>
                    </>
                  ) : (
                    <>
                      <Lucide.Shirt size={15} color="#FFFFFF" />
                      <Text style={styles.actionBtnText}>
                        {t('shareTarget.addToCloset', { defaultValue: 'Add to My Closet' })}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              ) : null}

              {productUrl ? (
                <TouchableOpacity
                  style={[
                    styles.actionBtnOutline,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                  onPress={openStoreUrl}
                  accessibilityRole="link"
                >
                  <Lucide.ExternalLink size={14} color={colors.foreground} />
                  <Text style={[styles.actionBtnOutlineText, { color: colors.foreground }]} numberOfLines={1}>
                    {t('shareTarget.buyOnStore', {
                      store: storeName,
                      defaultValue: `Buy on ${storeName}`,
                    })}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : (
        <View
          style={[
            styles.fallbackCard,
            {
              backgroundColor: isDark ? 'rgba(245, 158, 11, 0.14)' : '#FFFBEB',
              borderColor: isDark ? 'rgba(245, 158, 11, 0.4)' : '#FCD34D',
            },
          ]}
        >
          <View style={[styles.fallbackHeader, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <View style={styles.fallbackIcon}>
              <Lucide.Camera size={16} color="#B45309" />
            </View>
            <View style={styles.fallbackTexts}>
              <Text style={[styles.fallbackTitle, { color: isDark ? '#FCD34D' : '#78350F' }]}>
                {t('shareTarget.manualNeededTitle', { defaultValue: 'Size Chart Protected by Retailer' })}
              </Text>
              <Text style={[styles.fallbackDesc, { color: isDark ? '#FDE68A' : '#92400E' }]}>
                {rec?.reasoning ||
                  t('shareTarget.manualNeededDesc', {
                    defaultValue:
                      'This store uses anti-bot shields or dynamic popups. Simply take a screenshot of the size chart on their site and upload it below!',
                  })}
              </Text>
            </View>
          </View>

          {onUploadScreenshot ? (
            <TouchableOpacity
              style={styles.fallbackBtn}
              onPress={onUploadScreenshot}
              disabled={uploadingScreenshot}
              accessibilityRole="button"
            >
              {uploadingScreenshot ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Lucide.Upload size={15} color="#FFFFFF" />
                  <Text style={styles.fallbackBtnText}>
                    {t('shareTarget.uploadScreenshot', { defaultValue: 'Upload Size Chart Screenshot' })}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.sm + 2,
  },
  productCard: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
    padding: spacing.sm + 2,
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  productImage: {
    width: 72,
    height: 88,
    borderRadius: radii.md,
    borderWidth: 1,
    backgroundColor: '#FFFFFF',
  },
  productPlaceholder: {
    width: 72,
    height: 88,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productInfo: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 4,
  },
  productMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  brandPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.sm,
    borderWidth: 1,
  },
  brandPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 9,
    letterSpacing: 0.6,
  },
  garmentType: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    textTransform: 'capitalize',
  },
  productTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
    lineHeight: 18,
  },
  productFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  productPrice: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  storeLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  storeLinkText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
  },
  recCard: {
    borderRadius: radii.xl,
    borderWidth: 1.5,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  recTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  recLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  checkCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recTitles: {
    flex: 1,
  },
  recEyebrow: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  recSize: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.xl,
    marginTop: 1,
  },
  confidenceBadge: {
    backgroundColor: '#059669',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.full,
  },
  confidenceText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 11,
  },
  reasoningBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.sm,
  },
  reasoningText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    lineHeight: 18,
  },
  warningsList: {
    gap: 4,
  },
  warningRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  warningText: {
    flex: 1,
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    lineHeight: 15,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  matchedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#D1FAE5',
    borderColor: '#6EE7B7',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.full,
  },
  matchedChipText: {
    color: '#065F46',
    fontFamily: fonts.bodySemiBold,
    fontSize: 10,
    textTransform: 'capitalize',
  },
  altChip: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.full,
  },
  altChipText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 10,
  },
  actionsRow: {
    gap: spacing.xs + 2,
    marginTop: 2,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 42,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
  },
  actionBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: radii.lg,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
  },
  actionBtnOutlineText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs + 1,
  },
  fallbackCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  fallbackHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  fallbackIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackTexts: {
    flex: 1,
    gap: 3,
  },
  fallbackTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  fallbackDesc: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    lineHeight: 17,
  },
  fallbackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: radii.lg,
    backgroundColor: '#D97706',
    paddingHorizontal: spacing.md,
  },
  fallbackBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
  },
});
