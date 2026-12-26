/**
 * apps/mobile/src/components/common/CalendarDatePickerModal.tsx
 *
 * Lightweight, zero-dependency, RTL-aware calendar date picker modal
 * returning ISO `YYYY-MM-DD` strings. Includes quick month & year pickers
 * so selecting birth dates (e.g. 1988) takes just two taps.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Pressable,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii, shadows } from '@mobile/theme/tokens';

export interface CalendarDatePickerModalProps {
  visible: boolean;
  value?: string; // YYYY-MM-DD
  title?: string;
  minYear?: number;
  maxDate?: Date;
  onSelect: (isoDate: string) => void;
  onClear?: () => void;
  onClose: () => void;
}

function parseIsoDate(raw?: string): Date | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return null;
  const [y, m, d] = raw.trim().split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

function toIsoDate(year: number, monthIdx: number, day: number): string {
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function CalendarDatePickerModal({
  visible,
  value,
  title,
  minYear = 1920,
  maxDate,
  onSelect,
  onClear,
  onClose,
}: CalendarDatePickerModalProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = i18n.dir() === 'rtl';
  const locale = i18n.language || 'en';

  const effectiveMax = useMemo(() => {
    const d = maxDate ? new Date(maxDate) : new Date();
    d.setHours(23, 59, 59, 999);
    return d;
  }, [maxDate]);

  const maxYear = effectiveMax.getFullYear();

  const parsedSelected = useMemo(() => parseIsoDate(value), [value]);

  const [viewYear, setViewYear] = useState<number>(parsedSelected?.getFullYear() ?? Math.min(1995, maxYear));
  const [viewMonth, setViewMonth] = useState<number>(parsedSelected?.getMonth() ?? 0);
  const [mode, setMode] = useState<'days' | 'years' | 'months'>('days');

  useEffect(() => {
    if (!visible) return;
    const base = parseIsoDate(value);
    setViewYear(base ? base.getFullYear() : Math.min(1995, maxYear));
    setViewMonth(base ? base.getMonth() : 0);
    setMode('days');
  }, [visible, value, maxYear]);

  const monthNames = useMemo(() => {
    const out: string[] = [];
    for (let m = 0; m < 12; m++) {
      try {
        out.push(new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(2024, m, 1)));
      } catch {
        out.push(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m]);
      }
    }
    return out;
  }, [locale]);

  const fullMonthLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(locale, { month: 'long' }).format(new Date(viewYear, viewMonth, 1));
    } catch {
      return monthNames[viewMonth];
    }
  }, [locale, viewYear, viewMonth, monthNames]);

  const weekdayLabels = useMemo(() => {
    const out: string[] = [];
    // Jan 7, 2024 is Sunday
    for (let d = 0; d < 7; d++) {
      try {
        out.push(new Intl.DateTimeFormat(locale, { weekday: 'narrow' }).format(new Date(2024, 0, 7 + d)));
      } catch {
        out.push(['S', 'M', 'T', 'W', 'T', 'F', 'S'][d]);
      }
    }
    return out;
  }, [locale]);

  const dayCells = useMemo(() => {
    const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
    const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [viewYear, viewMonth]);

  const yearsList = useMemo(() => {
    const list: number[] = [];
    for (let y = maxYear; y >= minYear; y--) list.push(y);
    return list;
  }, [minYear, maxYear]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      if (viewYear > minYear) {
        setViewYear((y) => y - 1);
        setViewMonth(11);
      }
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    const nextY = viewMonth === 11 ? viewYear + 1 : viewYear;
    const nextM = viewMonth === 11 ? 0 : viewMonth + 1;
    if (new Date(nextY, nextM, 1) > effectiveMax) return;
    setViewYear(nextY);
    setViewMonth(nextM);
  };

  const isDisabledDay = (day: number) => new Date(viewYear, viewMonth, day) > effectiveMax;
  const isSelectedDay = (day: number) =>
    parsedSelected &&
    parsedSelected.getFullYear() === viewYear &&
    parsedSelected.getMonth() === viewMonth &&
    parsedSelected.getDate() === day;

  const PrevIcon = isRtl ? Lucide.ChevronRight : Lucide.ChevronLeft;
  const NextIcon = isRtl ? Lucide.ChevronLeft : Lucide.ChevronRight;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.foreground }]}>
              {title || t('profile.birthday', { defaultValue: 'Select Date' })}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={t('common.close', { defaultValue: 'Close' })}
            >
              <Lucide.X size={18} color={colors.foreground} />
            </TouchableOpacity>
          </View>

          {/* Month / Year Switcher */}
          <View style={styles.navRow}>
            <TouchableOpacity
              onPress={goPrevMonth}
              style={[styles.navArrow, { borderColor: colors.border }]}
              accessibilityRole="button"
              accessibilityLabel={t('common.previous', { defaultValue: 'Previous month' })}
            >
              <PrevIcon size={18} color={colors.foreground} />
            </TouchableOpacity>

            <View style={styles.navCenter}>
              <TouchableOpacity
                onPress={() => setMode(mode === 'months' ? 'days' : 'months')}
                style={[styles.selectorPill, { backgroundColor: colors.secondary, borderColor: mode === 'months' ? colors.primary : colors.border }]}
              >
                <Text style={[styles.selectorText, { color: colors.foreground }]}>{fullMonthLabel}</Text>
                <Lucide.ChevronDown size={14} color={colors.mutedFg} />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setMode(mode === 'years' ? 'days' : 'years')}
                style={[styles.selectorPill, { backgroundColor: colors.secondary, borderColor: mode === 'years' ? colors.primary : colors.border }]}
              >
                <Text style={[styles.selectorText, { color: colors.foreground }]}>{viewYear}</Text>
                <Lucide.ChevronDown size={14} color={colors.mutedFg} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={goNextMonth}
              style={[styles.navArrow, { borderColor: colors.border }]}
              accessibilityRole="button"
              accessibilityLabel={t('common.next', { defaultValue: 'Next month' })}
            >
              <NextIcon size={18} color={colors.foreground} />
            </TouchableOpacity>
          </View>

          {/* Body: Days Grid / Months Grid / Years List */}
          {mode === 'days' && (
            <View>
              <View style={styles.weekRow}>
                {weekdayLabels.map((lbl, idx) => (
                  <Text key={idx} style={[styles.weekLabel, { color: colors.mutedFg }]}>
                    {lbl}
                  </Text>
                ))}
              </View>

              <View style={styles.daysGrid}>
                {dayCells.map((day, idx) => {
                  if (day === null) {
                    return <View key={`empty-${idx}`} style={styles.dayCell} />;
                  }
                  const disabled = isDisabledDay(day);
                  const selected = isSelectedDay(day);
                  return (
                    <TouchableOpacity
                      key={`d-${day}`}
                      disabled={disabled}
                      onPress={() => {
                        onSelect(toIsoDate(viewYear, viewMonth, day));
                        onClose();
                      }}
                      style={[
                        styles.dayCell,
                        selected && { backgroundColor: colors.primary, borderRadius: 99 },
                        disabled && { opacity: 0.3 },
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: Boolean(selected), disabled }}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          { color: selected ? '#FFFFFF' : colors.foreground },
                          selected && { fontFamily: fonts.bodyBold },
                        ]}
                      >
                        {day}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {mode === 'months' && (
            <View style={styles.monthGrid}>
              {monthNames.map((mName, idx) => {
                const disabled = new Date(viewYear, idx, 1) > effectiveMax;
                const active = idx === viewMonth;
                return (
                  <TouchableOpacity
                    key={mName}
                    disabled={disabled}
                    onPress={() => {
                      setViewMonth(idx);
                      setMode('days');
                    }}
                    style={[
                      styles.monthCell,
                      { backgroundColor: active ? colors.primary : colors.secondary, borderColor: active ? colors.primary : colors.border },
                      disabled && { opacity: 0.35 },
                    ]}
                  >
                    <Text style={[styles.monthText, { color: active ? '#FFFFFF' : colors.foreground }]}>
                      {mName}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {mode === 'years' && (
            <ScrollView style={styles.yearsScroll} contentContainerStyle={styles.yearsGrid} showsVerticalScrollIndicator>
              {yearsList.map((yr) => {
                const active = yr === viewYear;
                return (
                  <TouchableOpacity
                    key={yr}
                    onPress={() => {
                      setViewYear(yr);
                      setMode('months');
                    }}
                    style={[
                      styles.yearCell,
                      { backgroundColor: active ? colors.primary : colors.secondary, borderColor: active ? colors.primary : colors.border },
                    ]}
                  >
                    <Text style={[styles.yearText, { color: active ? '#FFFFFF' : colors.foreground }]}>
                      {yr}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          {/* Footer Actions */}
          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            {onClear && value ? (
              <TouchableOpacity
                onPress={() => {
                  onClear();
                  onClose();
                }}
                style={styles.footerBtn}
                accessibilityRole="button"
              >
                <Text style={[styles.footerBtnText, { color: '#DC2626' }]}>
                  {t('common.clear', { defaultValue: 'Clear' })}
                </Text>
              </TouchableOpacity>
            ) : (
              <View />
            )}
            <TouchableOpacity onPress={onClose} style={styles.footerBtn} accessibilityRole="button">
              <Text style={[styles.footerBtnText, { color: colors.mutedFg }]}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing[4],
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing[4],
    gap: spacing[3],
    ...shadows.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.base,
  },
  closeBtn: {
    padding: 4,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  navArrow: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  selectorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  selectorText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.sm,
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  weekLabel: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fonts.bodySemiBold,
    fontSize: 11,
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.285%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.sm,
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 6,
  },
  monthCell: {
    width: '31%',
    paddingVertical: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
  },
  monthText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.sm,
  },
  yearsScroll: {
    maxHeight: 240,
  },
  yearsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 4,
  },
  yearCell: {
    width: '22.5%',
    paddingVertical: 9,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
  },
  yearText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.sm,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing[2],
  },
  footerBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  footerBtnText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.sm,
  },
});
