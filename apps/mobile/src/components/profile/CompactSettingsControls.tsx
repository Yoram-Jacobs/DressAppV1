/**
 * apps/mobile/src/components/profile/CompactSettingsControls.tsx
 *
 * Reusable space-saving controls for mobile Profile & Settings sections:
 * - SegmentedControl: single-row equal-width toggle for 2-4 options (no wrap, no layout jump)
 * - CompactSelectField: 40px dropdown trigger matching web <SelectTrigger>
 * - MultiSelectSummaryRow: 1-row summary displaying up to 2 compact pills + "+N" / Edit chevron
 */

import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, radii, spacing } from '@mobile/theme/tokens';
import { isRtl as isRtlLang } from '@mobile/lib/i18n';

export interface SegmentedOption {
  value: string;
  label: string;
}

export function SegmentedControl({
  options,
  value,
  onChange,
}: {
  options: SegmentedOption[];
  value: string;
  onChange: (val: string) => void;
}) {
  const { i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());
  const normalized = String(value || '').toLowerCase();

  return (
    <View
      style={[
        styles.segTrack,
        {
          flexDirection: isRtl ? 'row-reverse' : 'row',
          backgroundColor: colors.secondary,
          borderColor: colors.border,
        },
      ]}
    >
      {options.map((opt) => {
        const isSelected = normalized === String(opt.value || '').toLowerCase();
        return (
          <TouchableOpacity
            key={opt.value}
            accessibilityRole="tab"
            accessibilityLabel={opt.label}
            accessibilityState={{ selected: isSelected }}
            style={[
              styles.segItem,
              isSelected && {
                backgroundColor: isDark ? colors.card : '#FFFFFF',
                borderColor: colors.accent,
                borderWidth: 1,
              },
            ]}
            onPress={() => onChange(opt.value)}
            activeOpacity={0.8}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.segLabel,
                {
                  color: isSelected ? colors.foreground : colors.mutedFg,
                  fontFamily: isSelected ? fonts.bodyBold : fonts.bodyMedium,
                },
              ]}
            >
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function CompactSelectField({
  label,
  valueLabel,
  placeholder,
  onPress,
}: {
  label?: string;
  valueLabel?: string;
  placeholder?: string;
  onPress: () => void;
}) {
  const { i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());
  const hasValue = Boolean(valueLabel && valueLabel.trim());

  return (
    <View style={styles.fieldWrap}>
      {label ? (
        <Text
          style={[
            styles.fieldLabel,
            { color: colors.foreground, textAlign: isRtl ? 'right' : 'left' },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
      ) : null}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={hasValue ? `${label || placeholder || ''}: ${valueLabel}` : (label || placeholder || '')}
        style={[
          styles.selectTrigger,
          {
            flexDirection: isRtl ? 'row-reverse' : 'row',
            backgroundColor: colors.secondary,
            borderColor: colors.border,
          },
        ]}
        onPress={onPress}
        activeOpacity={0.75}
      >
        <Text
          numberOfLines={1}
          style={[
            styles.selectValue,
            {
              color: hasValue ? colors.foreground : colors.mutedFg,
              textAlign: isRtl ? 'right' : 'left',
            },
          ]}
        >
          {hasValue ? valueLabel : placeholder || '—'}
        </Text>
        <Lucide.ChevronDown size={16} color={colors.mutedFg} />
      </TouchableOpacity>
    </View>
  );
}

export function MultiSelectSummaryRow({
  selectedItems,
  placeholder,
  onPress,
  maxPreview = 2,
}: {
  selectedItems: string[];
  placeholder: string;
  onPress: () => void;
  maxPreview?: number;
}) {
  const { i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());

  const preview = selectedItems.slice(0, maxPreview);
  const overflow = Math.max(0, selectedItems.length - maxPreview);

  return (
    <TouchableOpacity
      style={[
        styles.summaryRow,
        {
          flexDirection: isRtl ? 'row-reverse' : 'row',
          backgroundColor: colors.secondary,
          borderColor: selectedItems.length > 0 ? colors.accent : colors.border,
        },
      ]}
      onPress={onPress}
      activeOpacity={0.75}
    accessibilityRole="button" >
      <View
        style={[
          styles.summaryPills,
          { flexDirection: isRtl ? 'row-reverse' : 'row' },
        ]}
      >
        {selectedItems.length === 0 ? (
          <Text
            style={[
              styles.summaryPlaceholder,
              { color: colors.mutedFg, textAlign: isRtl ? 'right' : 'left' },
            ]}
            numberOfLines={1}
          >
            {placeholder}
          </Text>
        ) : (
          <>
            {preview.map((item) => (
              <View
                key={item}
                style={[
                  styles.summaryPill,
                  {
                    backgroundColor: isDark
                      ? 'rgba(35, 139, 130, 0.24)'
                      : 'rgba(31, 92, 69, 0.12)',
                    borderColor: colors.accent,
                  },
                ]}
              >
                <Text
                  style={[styles.summaryPillText, { color: colors.foreground }]}
                  numberOfLines={1}
                >
                  {item}
                </Text>
              </View>
            ))}
            {overflow > 0 && (
              <View
                style={[
                  styles.overflowPill,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.overflowPillText, { color: colors.mutedFg }]}>
                  +{overflow}
                </Text>
              </View>
            )}
          </>
        )}
      </View>
      <Lucide.ChevronDown size={16} color={colors.mutedFg} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  segTrack: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: 3,
    gap: 3,
    height: 36,
    alignItems: 'center',
  },
  segItem: {
    flex: 1,
    height: 28,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segLabel: {
    fontSize: 11.5,
  },
  fieldWrap: {
    gap: 4,
  },
  fieldLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  selectTrigger: {
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing[3],
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  selectValue: {
    flex: 1,
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs + 1,
  },
  summaryRow: {
    minHeight: 42,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing[2.5],
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  summaryPills: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
    overflow: 'hidden',
  },
  summaryPlaceholder: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: fontSizes.xs + 1,
  },
  summaryPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.full,
    borderWidth: 1,
    maxWidth: '46%',
  },
  summaryPillText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 11,
  },
  overflowPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  overflowPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
  },
});
