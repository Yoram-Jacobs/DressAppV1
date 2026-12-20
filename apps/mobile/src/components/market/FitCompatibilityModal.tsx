/**
 * apps/mobile/src/components/market/FitCompatibilityModal.tsx
 *
 * Modal explaining size/gender fit mismatches before opening Style Sandbox.
 * Mirrors apps/web/src/components/market/FitCompatibilityDialog.jsx.
 */

import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  I18nManager,
  Pressable,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, Info, Ruler, Sparkles, Tag, User } from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii, shadows } from '@mobile/theme/tokens';
import type { FitCheckResult } from '@mobile/lib/fitCompatibility';

export interface FitCompatibilityModalProps {
  open: boolean;
  onClose: () => void;
  onProceed: () => void;
  onUpdateProfile?: () => void;
  fitCheck: FitCheckResult | null;
  listingTitle?: string;
}

export function FitCompatibilityModal({
  open,
  onClose,
  onProceed,
  onUpdateProfile,
  fitCheck,
  listingTitle,
}: FitCompatibilityModalProps): React.JSX.Element | null {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const isRTL = I18nManager.isRTL || i18n.dir() === 'rtl';

  if (!fitCheck) return null;

  const isMatch = fitCheck.fitStatus === 'match' && !fitCheck.hasMismatch;
  const isClose = Boolean(fitCheck.isCloseFit && !fitCheck.hasMismatch);

  const amberBg = isDark ? 'rgba(120, 53, 15, 0.35)' : '#fffbeb';
  const amberBorder = isDark ? 'rgba(217, 119, 6, 0.5)' : '#fcd34d';
  const amberText = isDark ? '#fde68a' : '#78350f';
  const amberSubText = isDark ? '#fcd34d' : '#92400e';
  const amberIcon = isDark ? '#fbbf24' : '#d97706';
  const amberIconBg = isDark ? 'rgba(146, 64, 14, 0.5)' : '#fef3c7';

  const emeraldBg = isDark ? 'rgba(6, 78, 59, 0.3)' : '#ecfdf5';
  const emeraldBorder = isDark ? 'rgba(16, 185, 129, 0.45)' : '#6ee7b7';
  const emeraldText = isDark ? '#a7f3d0' : '#065f46';
  const emeraldIcon = isDark ? '#34d399' : '#059669';
  const emeraldIconBg = isDark ? 'rgba(6, 78, 59, 0.5)' : '#d1fae5';

  const roseBg = isDark ? 'rgba(136, 19, 55, 0.32)' : '#fff1f2';
  const roseBorder = isDark ? 'rgba(244, 63, 94, 0.45)' : '#fda4af';
  const roseText = isDark ? '#fecdd3' : '#9f1239';

  const headerIconBg = isMatch ? emeraldIconBg : amberIconBg;
  const headerIconColor = isMatch ? emeraldIcon : amberIcon;
  const cardBg = isMatch ? emeraldBg : amberBg;
  const cardBorder = isMatch ? emeraldBorder : amberBorder;
  const cardText = isMatch ? emeraldText : amberText;
  const cardSubText = isMatch ? emeraldText : amberSubText;

  const hasMissingBuyerFields =
    Array.isArray(fitCheck.missingBuyerFields) && fitCheck.missingBuyerFields.length > 0;

  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View
          style={[
            s.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
          ]}
        >
          {/* Header */}
          <View style={[s.headerRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <View style={[s.iconCircle, { backgroundColor: headerIconBg }]}>
              {isMatch ? (
                <CheckCircle2 size={20} color={headerIconColor} />
              ) : isClose ? (
                <Info size={20} color={headerIconColor} />
              ) : (
                <AlertTriangle size={20} color={headerIconColor} />
              )}
            </View>
            <View style={s.headerTextWrap}>
              <Text
                style={[
                  s.title,
                  { color: colors.foreground, textAlign: isRTL ? 'right' : 'left' },
                ]}
              >
                {fitCheck.title ||
                  t('market.fitCheck.dialogTitle', {
                    defaultValue: 'Fit & Size Compatibility Notice',
                  })}
                {fitCheck.isMeasurementMatch && typeof fitCheck.fitScore === 'number'
                  ? ` · ${fitCheck.fitScore}%`
                  : ''}
              </Text>
              <Text
                style={[
                  s.subtitle,
                  { color: colors.mutedFg, textAlign: isRTL ? 'right' : 'left' },
                ]}
              >
                {fitCheck.isMeasurementMatch
                  ? t('market.fitCheck.measurementPrivacyNote', {
                      defaultValue:
                        'Compared using body measurements (not regional CN/EU/US tags). Exact seller numbers stay private.',
                    })
                  : t('market.fitCheck.subtitle', {
                      defaultValue:
                        'This item may not fit your wardrobe measurements or gender profile.',
                    })}
              </Text>
              {listingTitle ? (
                <Text
                  numberOfLines={1}
                  style={[
                    s.listingName,
                    { color: colors.foreground, textAlign: isRTL ? 'right' : 'left' },
                  ]}
                >
                  {listingTitle}
                </Text>
              ) : null}
            </View>
          </View>

          <ScrollView
            style={s.scrollBody}
            contentContainerStyle={s.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Body Measurement Comparison Breakdown (privacy-safe) */}
            {fitCheck.isMeasurementMatch &&
            Array.isArray(fitCheck.dimensions) &&
            fitCheck.dimensions.length > 0 ? (
              <View style={{ gap: 6, marginBottom: spacing[3] }}>
                <View
                  style={{
                    flexDirection: isRTL ? 'row-reverse' : 'row',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Ruler size={14} color={colors.primary} />
                  <Text
                    style={{
                      fontFamily: fonts.bodyBold,
                      fontSize: 11,
                      textTransform: 'uppercase',
                      letterSpacing: 0.5,
                      color: colors.mutedFg,
                    }}
                  >
                    {t('market.fitCheck.measurementBreakdown', {
                      defaultValue: 'Body Measurement Comparison',
                    })}
                  </Text>
                </View>
                {fitCheck.dimensions.map((dim) => {
                  const pillBg =
                    dim.status === 'match'
                      ? emeraldBg
                      : dim.status === 'close'
                      ? amberBg
                      : roseBg;
                  const pillBorder =
                    dim.status === 'match'
                      ? emeraldBorder
                      : dim.status === 'close'
                      ? amberBorder
                      : roseBorder;
                  const pillText =
                    dim.status === 'match'
                      ? emeraldText
                      : dim.status === 'close'
                      ? amberText
                      : roseText;
                  return (
                    <View
                      key={dim.key}
                      style={{
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: spacing[3],
                        paddingVertical: spacing[2],
                        borderRadius: radii.lg,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : colors.secondary,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: isRTL ? 'row-reverse' : 'row',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: fonts.bodySemiBold,
                            fontSize: 12,
                            color: colors.foreground,
                          }}
                        >
                          {dim.label || dim.key}
                        </Text>
                        {dim.role === 'primary' ? (
                          <View
                            style={{
                              paddingHorizontal: 5,
                              paddingVertical: 1,
                              borderRadius: 4,
                              backgroundColor: isDark
                                ? 'rgba(35, 139, 130, 0.25)'
                                : 'rgba(20, 83, 45, 0.1)',
                            }}
                          >
                            <Text
                              style={{
                                fontFamily: fonts.bodyBold,
                                fontSize: 9,
                                color: colors.primary,
                              }}
                            >
                              {t('market.fitCheck.keyFit', { defaultValue: 'Key' })}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: radii.full,
                          borderWidth: 1,
                          backgroundColor: pillBg,
                          borderColor: pillBorder,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: fonts.bodyBold,
                            fontSize: 10.5,
                            color: pillText,
                          }}
                        >
                          {dim.deltaLabel || dim.delta_band}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* Side-by-side comparison */}
            <View style={[s.compareRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <View
                style={[
                  s.compareCard,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : colors.secondary,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    s.compareHeading,
                    { color: colors.mutedFg, textAlign: isRTL ? 'right' : 'left' },
                  ]}
                >
                  {t('market.fitCheck.itemListing', { defaultValue: 'Marketplace Item' })}
                </Text>
                <View style={s.compareValues}>
                  <View style={[s.compareValueRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                    <Tag
                      size={13}
                      color={fitCheck.hasSizeMismatch ? amberIcon : colors.primary}
                    />
                    <Text
                      style={[
                        s.compareLabel,
                        { color: colors.foreground, textAlign: isRTL ? 'right' : 'left' },
                      ]}
                      numberOfLines={2}
                    >
                      {t('addItem.size', { defaultValue: 'Size' })}:{' '}
                      <Text
                        style={[
                          s.compareBold,
                          fitCheck.hasSizeMismatch ? { color: amberIcon } : null,
                        ]}
                      >
                        {fitCheck.listingSize}
                      </Text>
                    </Text>
                  </View>
                  <View style={[s.compareValueRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                    <User
                      size={13}
                      color={fitCheck.hasGenderMismatch ? amberIcon : colors.primary}
                    />
                    <Text
                      style={[
                        s.compareLabel,
                        { color: colors.foreground, textAlign: isRTL ? 'right' : 'left' },
                      ]}
                      numberOfLines={2}
                    >
                      {t('addItem.gender', { defaultValue: 'Gender' })}:{' '}
                      <Text
                        style={[
                          s.compareBold,
                          fitCheck.hasGenderMismatch ? { color: amberIcon } : null,
                        ]}
                      >
                        {fitCheck.listingGenderText}
                      </Text>
                    </Text>
                  </View>
                </View>
              </View>

              <View
                style={[
                  s.compareCard,
                  {
                    backgroundColor: isDark
                      ? 'rgba(20, 83, 45, 0.25)'
                      : 'rgba(20, 83, 45, 0.06)',
                    borderColor: isDark
                      ? 'rgba(34, 197, 94, 0.35)'
                      : 'rgba(20, 83, 45, 0.25)',
                  },
                ]}
              >
                <Text
                  style={[
                    s.compareHeading,
                    { color: colors.primary, textAlign: isRTL ? 'right' : 'left' },
                  ]}
                >
                  {t('market.fitCheck.yourProfile', { defaultValue: 'Your Profile' })}
                </Text>
                <View style={s.compareValues}>
                  <View style={[s.compareValueRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                    <Tag size={13} color={colors.primary} />
                    <Text
                      style={[
                        s.compareLabel,
                        { color: colors.foreground, textAlign: isRTL ? 'right' : 'left' },
                      ]}
                      numberOfLines={2}
                    >
                      {t('addItem.size', { defaultValue: 'Size' })}:{' '}
                      <Text style={[s.compareBold, { color: colors.primary }]}>
                        {fitCheck.userSize}
                      </Text>
                    </Text>
                  </View>
                  <View style={[s.compareValueRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                    <User size={13} color={colors.primary} />
                    <Text
                      style={[
                        s.compareLabel,
                        { color: colors.foreground, textAlign: isRTL ? 'right' : 'left' },
                      ]}
                      numberOfLines={2}
                    >
                      {t('addItem.gender', { defaultValue: 'Gender' })}:{' '}
                      <Text style={[s.compareBold, { color: colors.primary }]}>
                        {fitCheck.userGenderText}
                      </Text>
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            {/* Detailed reasoning */}
            <View style={s.reasoningWrap}>
              <Text
                style={[
                  s.reasoningHeader,
                  { color: colors.mutedFg, textAlign: isRTL ? 'right' : 'left' },
                ]}
              >
                {isMatch
                  ? t('market.fitCheck.fitDetailsTitle', { defaultValue: 'Fit summary' })
                  : t('market.fitCheck.reasoningTitle', { defaultValue: 'Why we flagged this' })}
              </Text>
              {fitCheck.reasoningPoints && fitCheck.reasoningPoints.length > 0 ? (
                fitCheck.reasoningPoints.map((pt, idx) => (
                  <View
                    key={idx}
                    style={[
                      s.reasonCard,
                      { backgroundColor: cardBg, borderColor: cardBorder },
                    ]}
                  >
                    <View
                      style={[
                        s.reasonTitleRow,
                        { flexDirection: isRTL ? 'row-reverse' : 'row' },
                      ]}
                    >
                      {isMatch ? (
                        <CheckCircle2 size={14} color={headerIconColor} />
                      ) : (
                        <Info size={14} color={headerIconColor} />
                      )}
                      <Text
                        style={[
                          s.reasonTitle,
                          { color: cardText, textAlign: isRTL ? 'right' : 'left' },
                        ]}
                      >
                        {pt.title}
                      </Text>
                    </View>
                    <Text
                      style={[
                        s.reasonText,
                        { color: cardSubText, textAlign: isRTL ? 'right' : 'left' },
                      ]}
                    >
                      {pt.text}
                    </Text>
                  </View>
                ))
              ) : fitCheck.reasoning ? (
                <View
                  style={[
                    s.reasonCard,
                    { backgroundColor: cardBg, borderColor: cardBorder },
                  ]}
                >
                  <Text
                    style={[
                      s.reasonText,
                      { color: cardSubText, textAlign: isRTL ? 'right' : 'left' },
                    ]}
                  >
                    {fitCheck.reasoning}
                  </Text>
                </View>
              ) : null}
              {!fitCheck.isMeasurementMatch && hasMissingBuyerFields ? (
                <View
                  style={[
                    s.reasonCard,
                    {
                      backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : colors.secondary,
                      borderColor: colors.border,
                      flexDirection: isRTL ? 'row-reverse' : 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    },
                  ]}
                >
                  <Text
                    style={[
                      s.reasonText,
                      { color: colors.mutedFg, flex: 1, textAlign: isRTL ? 'right' : 'left' },
                    ]}
                  >
                    {t('market.fitCheck.addMeasurementsPrompt', {
                      defaultValue:
                        'Add your body measurements in Profile for accurate cross-brand matching.',
                    })}
                  </Text>
                  {onUpdateProfile ? (
                    <TouchableOpacity
                      onPress={() => {
                        onClose();
                        onUpdateProfile();
                      }}
                    accessibilityRole="button" >
                      <Text
                        style={{
                          fontFamily: fonts.bodyBold,
                          fontSize: 11,
                          color: colors.primary,
                          textDecorationLine: 'underline',
                        }}
                      >
                        {t('market.fitCheck.updateProfile', { defaultValue: 'Update Profile' })}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}
            </View>
          </ScrollView>

          {/* Footer */}
          <View style={[s.footer, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity
              style={[s.cancelBtn, { borderColor: colors.border }]}
              onPress={onClose}
              activeOpacity={0.8}
            accessibilityRole="button" >
              <Text style={[s.cancelBtnText, { color: colors.foreground }]}>
                {isMatch
                  ? t('common.close', { defaultValue: 'Close' })
                  : t('common.cancel', { defaultValue: 'Cancel' })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.proceedBtn, { backgroundColor: colors.primary }]}
              onPress={() => {
                onClose();
                onProceed();
              }}
              activeOpacity={0.85}
            accessibilityRole="button" >
              <Sparkles size={15} color="#FFF" />
              <Text style={s.proceedBtnText}>
                {isMatch
                  ? t('market.styleSandboxBtn', { defaultValue: 'Style with my Wardrobe' })
                  : t('market.fitCheck.styleAnyway', { defaultValue: 'Style Anyway' })}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing[4],
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '85%',
    borderRadius: radii['2xl'],
    borderWidth: 1,
    padding: spacing[5],
    ...shadows.lg,
  },
  headerRow: {
    alignItems: 'flex-start',
    gap: spacing[3],
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.base,
  },
  subtitle: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    lineHeight: 17,
  },
  listingName: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
    marginTop: 2,
  },
  scrollBody: {
    marginTop: spacing[4],
    flexGrow: 0,
  },
  scrollContent: {
    gap: spacing[4],
    paddingBottom: spacing[1],
  },
  compareRow: {
    gap: spacing[2.5],
  },
  compareCard: {
    flex: 1,
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing[3],
    gap: spacing[2],
  },
  compareHeading: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  compareValues: {
    gap: spacing[1.5],
  },
  compareValueRow: {
    alignItems: 'center',
    gap: 6,
  },
  compareLabel: {
    flex: 1,
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
  },
  compareBold: {
    fontFamily: fonts.bodyBold,
  },
  reasoningWrap: {
    gap: spacing[2],
  },
  reasoningHeader: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  reasonCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing[3],
    gap: 4,
  },
  reasonTitleRow: {
    alignItems: 'center',
    gap: 6,
  },
  reasonTitle: {
    flex: 1,
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  reasonText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    lineHeight: 18,
  },
  footer: {
    marginTop: spacing[4],
    gap: spacing[2.5],
  },
  cancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: radii.xl,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.sm,
  },
  proceedBtn: {
    flex: 1.3,
    height: 44,
    borderRadius: radii.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  proceedBtnText: {
    color: '#FFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
});
