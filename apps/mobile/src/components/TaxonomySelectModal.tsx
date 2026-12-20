/**
 * apps/mobile/src/components/TaxonomySelectModal.tsx
 *
 * Bottom-sheet / modal picker for taxonomy and settings fields.
 * Supports both single-select (default, auto-closes on pick) and multi-select
 * (`multiSelect={true}` with checkboxes and Done button).
 */

import React from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import { isRtl as isRtlLang } from '@mobile/lib/i18n';

export interface Option {
  label: string;
  value?: string;
  id?: string;
}

export interface TaxonomySelectModalProps {
  visible: boolean;
  title: string;
  options: Option[];
  selectedValue?: string;
  selectedId?: string;
  onSelect?: (value: string) => void;
  multiSelect?: boolean;
  selectedValues?: string[];
  onToggleValue?: (value: string) => void;
  onClose: () => void;
}

export function TaxonomySelectModal({
  visible,
  title,
  options,
  selectedValue,
  selectedId,
  onSelect,
  multiSelect = false,
  selectedValues = [],
  onToggleValue,
  onClose,
}: TaxonomySelectModalProps) {
  const currentVal = selectedValue ?? selectedId;
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());
  const s = makeStyles(colors);

  const selectedSet = React.useMemo(
    () => new Set((selectedValues || []).map((v) => String(v))),
    [selectedValues]
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.overlay}>
        <TouchableOpacity style={s.backdrop} activeOpacity={1} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <SafeAreaView style={s.sheetContainer} edges={['bottom']}>
          <View style={s.sheet}>
            <View style={[s.header, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <Text style={s.title}>
                {title}
                {multiSelect && selectedSet.size > 0 ? ` (${selectedSet.size})` : ''}
              </Text>
              <TouchableOpacity onPress={onClose} style={s.closeBtn} accessibilityRole="button" accessibilityLabel="Close" >
                <Lucide.X size={20} color={colors.mutedFg} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={s.list} showsVerticalScrollIndicator={false}>
              {options.map((opt) => {
                const optVal = opt.value ?? opt.id ?? '';
                const isSelected = multiSelect
                  ? selectedSet.has(optVal)
                  : currentVal === optVal;
                return (
                  <TouchableOpacity
                    key={optVal}
                    style={[
                      s.optionRow,
                      isSelected && s.selectedOptionRow,
                      { flexDirection: isRtl ? 'row-reverse' : 'row' },
                    ]}
                    onPress={() => {
                      if (multiSelect) {
                        onToggleValue?.(optVal);
                      } else {
                        onSelect?.(optVal);
                        onClose();
                      }
                    }}
                    activeOpacity={0.7}
                  accessibilityRole="button" >
                    <Text
                      style={[
                        s.optionText,
                        isSelected && s.selectedOptionText,
                        { textAlign: isRtl ? 'right' : 'left' },
                      ]}
                    >
                      {opt.label}
                    </Text>
                    {isSelected ? (
                      <View style={s.checkBadge}>
                        <Lucide.Check size={14} color="#FFF" />
                      </View>
                    ) : multiSelect ? (
                      <View style={s.emptyCheckBadge} />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {multiSelect && (
              <TouchableOpacity
                style={[s.doneBtn, { backgroundColor: colors.primary }]}
                onPress={onClose}
                activeOpacity={0.85}
              accessibilityRole="button" >
                <Text style={s.doneBtnText}>
                  {t('common.done', { defaultValue: 'Done' })}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0,0,0,0.5)',
    },
    backdrop: {
      flex: 1,
    },
    sheetContainer: {
      backgroundColor: c.card,
      borderTopLeftRadius: radii['2xl'],
      borderTopRightRadius: radii['2xl'],
      maxHeight: '72%',
    },
    sheet: {
      padding: spacing[5],
      gap: spacing[3],
    },
    header: {
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingBottom: spacing[3],
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    title: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.lg,
      color: c.foreground,
    },
    closeBtn: {
      padding: spacing[1],
    },
    list: {
      paddingVertical: spacing[2],
      gap: spacing[2],
    },
    optionRow: {
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: spacing[2.5],
      paddingHorizontal: spacing[3.5],
      borderRadius: radii.xl,
      borderWidth: 1,
      borderColor: 'transparent',
      backgroundColor: c.secondary + '60',
    },
    selectedOptionRow: {
      backgroundColor: c.secondary,
      borderColor: c.accent,
    },
    optionText: {
      fontFamily: fonts.bodyMedium,
      fontSize: fontSizes.sm,
      color: c.foreground,
      flex: 1,
    },
    selectedOptionText: {
      fontFamily: fonts.bodyBold,
      color: c.foreground,
    },
    checkBadge: {
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: c.accent,
      alignItems: 'center',
      justifyContent: 'center',
      marginHorizontal: 6,
    },
    emptyCheckBadge: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1.5,
      borderColor: c.border,
      marginHorizontal: 6,
    },
    doneBtn: {
      borderRadius: radii.full,
      paddingVertical: spacing[3],
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: spacing[1],
    },
    doneBtnText: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.sm,
      color: '#FFFFFF',
    },
  });
