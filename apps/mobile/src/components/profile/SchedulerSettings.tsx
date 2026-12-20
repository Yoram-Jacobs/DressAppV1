/**
 * apps/mobile/src/components/profile/SchedulerSettings.tsx
 *
 * Outfit Scheduler accordion section for DressApp mobile.
 * Features:
 *   - "Daily Outfit Alert" toggle switch
 *   - "Delivery Time" customizable time input (HH:mm)
 *   - "Frequency" chips (Everyday, Workdays, Weekly)
 *   - "Style" chips (Casual, Smart Casual, Formal, Business, Sporty, Night Out, Custom)
 *   - "Dress For Demands (Costume)" text input field
 *   - Weekend sync, Weather sync, and Calendar sync toggles
 *   - Framed borders selection feedback throughout
 */

import React, { useState, useMemo } from 'react';
import {
  ScrollView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Switch,
  StyleSheet,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import { useClosetStore } from '@mobile/lib/stores';
import { TaxonomySelectModal } from '@mobile/components/TaxonomySelectModal';
import { CompactSelectField, SegmentedControl } from './CompactSettingsControls';

const FREQUENCIES = [
  { id: 'everyday', labelKey: 'profile.everyday', defaultLabel: 'Everyday' },
  { id: 'every_other_day', labelKey: 'profile.everyOtherDay', defaultLabel: 'Every Other Day' },
  { id: 'three_times_a_week', labelKey: 'profile.threeTimesAWeek', defaultLabel: 'Three Times a Week' },
  { id: 'twice_a_week', labelKey: 'profile.twiceAWeek', defaultLabel: 'Twice a Week' },
  { id: 'on_weekday', labelKey: 'profile.onWeekday', defaultLabel: 'On Weekday' },
];

const STYLES = [
  { id: 'casual', label: 'Casual' },
  { id: 'smart_casual', label: 'Smart Casual' },
  { id: 'formal', label: 'Formal' },
  { id: 'business', label: 'Business' },
  { id: 'sporty', label: 'Sporty' },
  { id: 'tags', label: 'Tags' },
  { id: 'night_out', label: 'Night Out' },
  { id: 'custom', label: 'Custom' },
];

interface SchedulerProps {
  enabled: boolean;
  setEnabled: (val: boolean) => void;
  time: string;
  setTime: (val: string) => void;
  frequency: string;
  setFrequency: (val: string) => void;
  styleOption: string;
  setStyleOption: (val: string) => void;
  customStyle: string;
  setCustomStyle: (val: string) => void;
  description?: string;
  setDescription?: (val: string) => void;
  selectedTags?: string[];
  setSelectedTags?: (val: string[]) => void;
  weatherSync: boolean;
  setWeatherSync: (val: boolean) => void;
  calendarSync: boolean;
  setCalendarSync: (val: boolean) => void;
  respectOccupation?: boolean;
  setRespectOccupation?: (val: boolean) => void;
  occupation?: string;
}

export function SchedulerSettings({
  enabled,
  setEnabled,
  time = '07:30',
  setTime,
  frequency = 'everyday',
  setFrequency,
  styleOption = 'casual',
  setStyleOption,
  customStyle,
  setCustomStyle,
  description,
  setDescription,
  selectedTags: selectedTagsProp,
  setSelectedTags: setSelectedTagsProp,
  weatherSync,
  setWeatherSync,
  calendarSync,
  setCalendarSync,
  respectOccupation = true,
  setRespectOccupation,
  occupation,
}: SchedulerProps) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();

  const { items: closetItems } = useClosetStore({ prewarm: true });
  const [tagDraft, setTagDraft] = useState('');
  const [styleModalOpen, setStyleModalOpen] = useState(false);
  const [freqModalOpen, setFreqModalOpen] = useState(false);
  const [showClosetTags, setShowClosetTags] = useState(false);

  const activeDescription = description !== undefined ? description : customStyle;
  const handleDescriptionChange = setDescription || setCustomStyle;

  const selectedTags = useMemo(() => {
    if (Array.isArray(selectedTagsProp)) return selectedTagsProp;
    if (styleOption !== 'tags') return [];
    return (customStyle || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }, [selectedTagsProp, styleOption, customStyle]);

  const availableClosetTags = useMemo(() => {
    const tagsSet = new Set<string>();
    (closetItems || []).forEach((it: any) => {
      (it?.tags || []).forEach((t: any) => {
        const tr = String(t || '').trim();
        if (tr) tagsSet.add(tr);
      });
      (it?.custom_tags || []).forEach((t: any) => {
        const tr = String(t || '').trim();
        if (tr) tagsSet.add(tr);
      });
    });
    return Array.from(tagsSet).sort((a, b) => a.localeCompare(b));
  }, [closetItems]);

  const addTag = (tagToAdd?: string) => {
    const raw = String(tagToAdd || tagDraft).trim();
    if (!raw) return;
    const pieces = raw.split(',').map((s) => s.trim()).filter(Boolean);
    const next = [...selectedTags];
    pieces.forEach((p) => {
      if (!next.some((t) => t.toLowerCase() === p.toLowerCase())) {
        next.push(p);
      }
    });
    if (setSelectedTagsProp) {
      setSelectedTagsProp(next);
    } else {
      setCustomStyle(next.join(', '));
    }
    setTagDraft('');
  };

  const removeTag = (tagToRemove: string) => {
    const updated = selectedTags.filter((t) => t.toLowerCase() !== tagToRemove.toLowerCase());
    if (setSelectedTagsProp) {
      setSelectedTagsProp(updated);
    } else {
      setCustomStyle(updated.join(', '));
    }
  };

  return (
    <View style={styles.container}>
      {/* Daily Outfit Alert Master Switch */}
      <View style={[styles.switchRow, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
        <View style={styles.switchTextCol}>
          <Text style={[styles.switchTitle, { color: colors.foreground }]}>
            {t('profile.dailyOutfitAlert', { defaultValue: 'Daily Outfit Alert' })}
          </Text>
          <Text style={[styles.switchSub, { color: colors.mutedFg }]}>
            {t('profile.dailyOutfitAlertDesc', { defaultValue: 'Receive personalized outfit proposals every morning.' })}
          </Text>
        </View>
        <Switch
          value={enabled}
          onValueChange={(val) => {
            setEnabled(val);
          }}
          trackColor={{ false: colors.border, true: colors.accent }}
        />
      </View>

      {/* Delivery Time & Outfit Style Preference (compact 2-col row matching web) */}
      <View style={styles.row}>
        <View style={styles.halfField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.deliveryTime', { defaultValue: 'Delivery Time' })}
          </Text>
          <View style={styles.timeInputRow}>
            <Lucide.Clock size={14} color={colors.mutedFg} />
            <TextInput
              style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border, flex: 1 }]}
              value={time}
              onChangeText={setTime}
              placeholder="07:30"
              placeholderTextColor={colors.mutedFg}
            accessibilityLabel="07:30" />
          </View>
        </View>
        <View style={styles.halfField}>
          <CompactSelectField
            label={t('profile.defaultStyle', { defaultValue: 'Style / Dress For' })}
            valueLabel={(() => {
              const hit = STYLES.find(
                (st) => st.id.toLowerCase() === (styleOption || '').toLowerCase()
              );
              return hit
                ? t(`profile.scheduler.${hit.id}`, { defaultValue: hit.label })
                : styleOption || '';
            })()}
            placeholder={t('profile.defaultStyle', { defaultValue: 'Select style' })}
            onPress={() => setStyleModalOpen(true)}
          />
        </View>
      </View>

      {/* Frequency selector */}
      <View style={styles.field}>
        <CompactSelectField
          label={t('profile.frequency', { defaultValue: 'Frequency' })}
          valueLabel={(() => {
            const hit = FREQUENCIES.find((f) => f.id === (frequency || 'everyday'));
            return hit ? t(hit.labelKey, { defaultValue: hit.defaultLabel }) : frequency || '';
          })()}
          placeholder={t('profile.frequency', { defaultValue: 'Frequency' })}
          onPress={() => setFreqModalOpen(true)}
        />
      </View>

      <TaxonomySelectModal
        visible={freqModalOpen}
        title={t('profile.frequency', { defaultValue: 'Frequency' })}
        selectedValue={frequency || 'everyday'}
        options={FREQUENCIES.map((f) => ({
          value: f.id,
          label: t(f.labelKey, { defaultValue: f.defaultLabel }),
        }))}
        onSelect={setFrequency}
        onClose={() => setFreqModalOpen(false)}
      />

      <TaxonomySelectModal
        visible={styleModalOpen}
        title={t('profile.defaultStyle', { defaultValue: 'Outfit Style Preference' })}
        selectedValue={styleOption}
        options={STYLES.map((st) => ({
          value: st.id,
          label: t(`profile.scheduler.${st.id}`, { defaultValue: st.label }),
        }))}
        onSelect={setStyleOption}
        onClose={() => setStyleModalOpen(false)}
      />

      {/* Description Free-Text Field (Always Visible) */}
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.foreground }]}>
          {t('profile.schedulerDescription', { defaultValue: 'Description' })}
        </Text>
        <TextInput
          style={[
            styles.input,
            {
              backgroundColor: colors.secondary,
              color: colors.foreground,
              borderColor: colors.border,
              minHeight: 56,
              textAlignVertical: 'top',
            },
          ]}
          multiline
          value={activeDescription}
          onChangeText={handleDescriptionChange}
          placeholder={t('profile.schedulerDescriptionPlaceholder', {
            defaultValue: 'e.g. Always use short-sleeve T-shirts. Never use shorts with long-sleeve shirts.',
          })}
          placeholderTextColor={colors.mutedFg}
        accessibilityLabel={t('profile.schedulerDescriptionPlaceholder', {
            defaultValue: 'e.g. Always use short-sleeve T-shirts. Never use shorts with long-sleeve shirts.',
          })} />
        <Text style={[styles.toggleSub, { color: colors.mutedFg }]}>
          {t('profile.schedulerDescriptionDesc', {
            defaultValue: 'Describe desired outfit combinations, sleeve lengths, or items to include or avoid.',
          })}
        </Text>
      </View>

      {/* Tags Selector UI (Always Visible) */}
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.foreground }]}>
          {t('profile.tags', { defaultValue: 'Tags' })}
        </Text>
        <View style={{ flexDirection: 'row', gap: spacing.xs, alignItems: 'center' }}>
          <TextInput
            style={[
              styles.input,
              { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border, flex: 1 },
            ]}
            value={tagDraft}
            onChangeText={(val) => {
              if (val.includes(',')) {
                addTag(val);
              } else {
                setTagDraft(val);
              }
            }}
            onBlur={() => {
              if (tagDraft.trim().length > 0) {
                addTag();
              }
            }}
            onSubmitEditing={() => addTag()}
            placeholder={t('profile.tagsPlaceholder', { defaultValue: 'Type a tag and press Enter (e.g. Work, Summer, Solid)' })}
            placeholderTextColor={colors.mutedFg}
            returnKeyType="done"
          accessibilityLabel={t('profile.tagsPlaceholder', { defaultValue: 'Type a tag and press Enter (e.g. Work, Summer, Solid)' })} />
          {tagDraft.trim().length > 0 && (
            <TouchableOpacity
              onPress={() => addTag()}
              style={{
                backgroundColor: colors.accent,
                paddingHorizontal: spacing.sm,
                paddingVertical: spacing.xs + 3,
                borderRadius: radii.md,
              }}
            accessibilityRole="button" accessibilityLabel="Add" >
              <Lucide.Plus size={16} color="#FFFFFF" />
            </TouchableOpacity>
          )}
        </View>
        <Text style={[styles.toggleSub, { color: colors.mutedFg }]}>
          {t('profile.tagsFilterDesc', {
            defaultValue: 'Filter closet items with the selected tag(s) to combine and curate your daily suggested outfit.',
          })}
        </Text>

        {/* Selected Tags (compact single-line horizontal scroll) */}
        {selectedTags.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tagsScrollContent}
            style={{ marginTop: 4 }}
          >
            {selectedTags.map((tag) => (
              <View
                key={tag}
                style={[
                  styles.chip,
                  {
                    backgroundColor: isDark
                      ? 'rgba(35, 139, 130, 0.22)'
                      : 'rgba(31, 111, 107, 0.12)',
                    borderColor: colors.accent,
                    borderWidth: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                  },
                ]}
              >
                <Text style={[styles.chipText, { color: colors.foreground, fontFamily: fonts.bodyBold }]}>
                  {tag}
                </Text>
                <TouchableOpacity
                  onPress={() => removeTag(tag)}
                  hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                accessibilityRole="button" accessibilityLabel="Remove" >
                  <Lucide.X size={11} color={colors.mutedFg} />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>
        )}

        {/* Available Closet Tags (collapsed by default; auto-filters while typing) */}
        {(() => {
          const unselected = availableClosetTags.filter(
            (tg) => !selectedTags.some((st) => st.toLowerCase() === tg.toLowerCase())
          );
          if (unselected.length === 0) return null;
          const query = tagDraft.trim().toLowerCase();
          const filtered = query
            ? unselected.filter((tg) => tg.toLowerCase().includes(query))
            : unselected;
          const isOpen = showClosetTags || Boolean(query);

          return (
            <View style={{ marginTop: 6 }}>
              {!query && (
                <TouchableOpacity
                  onPress={() => setShowClosetTags((prev) => !prev)}
                  hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                accessibilityRole="button" >
                  <Text style={{ fontSize: 11, color: colors.mutedFg, fontFamily: fonts.bodyMedium }}>
                    {t('profile.availableTags', { defaultValue: 'From your closet:' })} ({unselected.length})
                  </Text>
                  {isOpen ? (
                    <Lucide.ChevronUp size={13} color={colors.mutedFg} />
                  ) : (
                    <Lucide.ChevronDown size={13} color={colors.mutedFg} />
                  )}
                </TouchableOpacity>
              )}
              {isOpen && filtered.length > 0 && (
                <View style={[styles.chipsContainer, { marginTop: 6 }]}>
                  {filtered.map((tag) => (
                    <TouchableOpacity
                      key={tag}
                      accessibilityRole="button"
                      accessibilityLabel={`${t('common.add', { defaultValue: 'Add' })} ${tag}`}
                      onPress={() => addTag(tag)}
                      hitSlop={{ top: 5, bottom: 5, left: 3, right: 3 }}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: colors.secondary,
                          borderColor: colors.border,
                          borderWidth: 1,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 3,
                        },
                      ]}
                    >
                      <Lucide.Plus size={10} color={colors.mutedFg} />
                      <Text style={[styles.chipText, { color: colors.mutedFg }]}>{tag}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          );
        })()}
      </View>

      {/* Environment & Sync Toggles */}
      <View style={styles.togglesList}>
        <View style={[styles.toggleItem, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <View style={styles.toggleTextCol}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Text style={[styles.toggleLabel, { color: colors.foreground }]}>
                {t('profile.enableOccupation', { defaultValue: 'Match to Occupation' })}
              </Text>
              {occupation ? (
                <View style={{ backgroundColor: 'rgba(31, 111, 107, 0.15)', borderColor: colors.accent, borderWidth: 1, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 10 }}>
                  <Text style={{ fontSize: 10, color: colors.foreground, fontFamily: fonts.bodyBold }}>
                    {occupation}
                  </Text>
                </View>
              ) : (
                <Text style={{ fontSize: 10, color: colors.mutedFg, fontStyle: 'italic' }}>
                  ({t('profile.noOccupationSet', { defaultValue: 'No occupation set in profile' })})
                </Text>
              )}
            </View>
            <Text style={[styles.toggleSub, { color: colors.mutedFg }]}>
              {t('profile.enableOccupationDesc', { defaultValue: "Tailor outfit recommendations to your job's demands (e.g., tailored suits for lawyers, rugged workwear for construction builders)." })}
            </Text>
          </View>
          <Switch
            value={respectOccupation}
            onValueChange={setRespectOccupation}
            trackColor={{ false: colors.border, true: colors.accent }}
          />
        </View>

        <View style={styles.row}>
          <View style={[styles.toggleTile, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
            <Switch
              value={weatherSync}
              onValueChange={setWeatherSync}
              trackColor={{ false: colors.border, true: colors.accent }}
              style={styles.compactSwitch}
            />
            <Text style={[styles.toggleLabel, { color: colors.foreground, flex: 1 }]} numberOfLines={2}>
              {t('profile.weatherSync', { defaultValue: 'Weather Sync' })}
            </Text>
          </View>

          <View style={[styles.toggleTile, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
            <Switch
              value={calendarSync}
              onValueChange={setCalendarSync}
              trackColor={{ false: colors.border, true: colors.accent }}
              style={styles.compactSwitch}
            />
            <Text style={[styles.toggleLabel, { color: colors.foreground, flex: 1 }]} numberOfLines={2}>
              {t('profile.calendarSync', { defaultValue: 'Calendar Sync' })}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
    alignItems: 'flex-end',
  },
  halfField: {
    flex: 1,
    gap: 4,
  },
  toggleTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 6,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  compactSwitch: {
    transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }],
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing.sm,
  },
  switchTextCol: {
    flex: 1,
    gap: 2,
  },
  switchTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  switchSub: {
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  field: {
    gap: spacing.xs,
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  timeInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  input: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    fontSize: fontSizes.sm,
    fontFamily: fonts.body,
  },
  tagsScrollContent: {
    flexDirection: 'row',
    gap: 5,
    paddingVertical: 1,
  },
  chipsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.full,
  },
  chipText: {
    fontSize: 11,
  },
  togglesList: {
    gap: spacing.xs,
  },
  toggleItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
    borderRadius: radii.md,
    borderWidth: 1,
    gap: spacing.sm,
  },
  toggleTextCol: {
    flex: 1,
    gap: 2,
  },
  toggleLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  toggleSub: {
    fontFamily: fonts.body,
    fontSize: 10,
  },
  upgradeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  upgradeBannerTextCol: {
    flex: 1,
    gap: 2,
  },
  upgradeBannerTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  upgradeBannerDesc: {
    fontFamily: fonts.body,
    fontSize: 11,
    lineHeight: 14,
  },
  upgradeBannerBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radii.full,
  },
  upgradeBannerBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
  },
});
