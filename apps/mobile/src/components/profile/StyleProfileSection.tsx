/**
 * apps/mobile/src/components/profile/StyleProfileSection.tsx
 *
 * Fashion Aesthetics, Fit preferences, and Style Archetype profile section.
 */

import React, { useState } from 'react';
import { ScrollView, View, Text, StyleSheet, TextInput, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import { TaxonomySelectModal } from '@mobile/components/TaxonomySelectModal';
import { CompactSelectField, MultiSelectSummaryRow } from './CompactSettingsControls';

interface StyleProfileProps {
  selectedAesthetics: string[];
  toggleAesthetic: (val: string) => void;
  fitPreference: string;
  setFitPreference: (val: string) => void;
  colorsToAvoid: string[];
  setColorsToAvoid: (val: string[]) => void;
  avoidInput: string;
  setAvoidInput: (val: string) => void;
  preferredDressCode: string;
  setPreferredDressCode: (val: string) => void;
}

const AESTHETIC_OPTIONS = [
  'Minimalist',
  'Streetwear',
  'Old Money',
  'Classic Chic',
  'Bohemian',
  'Casual Smart',
  'Parisian',
  'Scandinavian',
  'Y2K & Retro',
  'Avant-Garde',
  'Athleisure',
  'Quiet Luxury',
];

const FIT_OPTIONS = ['Oversized', 'Relaxed', 'Regular', 'Slim / Tailored', 'Skinny'];

const DRESS_CODES = ['Casual', 'Smart Casual', 'Business Casual', 'Cocktail', 'Formal', 'Street'];

export function StyleProfileSection({
  selectedAesthetics,
  toggleAesthetic,
  fitPreference,
  setFitPreference,
  colorsToAvoid,
  setColorsToAvoid,
  avoidInput,
  setAvoidInput,
  preferredDressCode,
  setPreferredDressCode,
}: StyleProfileProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [pickerOpen, setPickerOpen] = useState<'aesthetics' | 'fit' | 'dressCode' | null>(null);

  const handleAddAvoidColor = () => {
    const trimmed = avoidInput.trim();
    if (trimmed && !colorsToAvoid.includes(trimmed)) {
      setColorsToAvoid([...colorsToAvoid, trimmed]);
      setAvoidInput('');
    }
  };

  const handleRemoveAvoidColor = (colorName: string) => {
    setColorsToAvoid(colorsToAvoid.filter((c) => c !== colorName));
  };

  return (
    <View style={styles.container}>
      {/* Aesthetics (1-row multi-select summary + sheet) */}
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.foreground }]}>
          {t('profile.styleAesthetics', { defaultValue: 'Your Favorite Fashion Aesthetics & Vibes' })}
        </Text>
        <MultiSelectSummaryRow
          selectedItems={selectedAesthetics}
          placeholder={t('profile.aestheticsHint', {
            defaultValue: 'Select styles that resonate with you to guide the AI Stylist.',
          })}
          onPress={() => setPickerOpen('aesthetics')}
          maxPreview={2}
        />
      </View>

      {/* Fit Preference & Default Dress Code (compact 2-col dropdowns) */}
      <View style={styles.row}>
        <View style={styles.halfField}>
          <CompactSelectField
            label={t('profile.fitPreference', { defaultValue: 'Fit Preference' })}
            valueLabel={fitPreference}
            placeholder={t('profile.fitPreference', { defaultValue: 'Select fit' })}
            onPress={() => setPickerOpen('fit')}
          />
        </View>
        <View style={styles.halfField}>
          <CompactSelectField
            label={t('profile.defaultDressCode', { defaultValue: 'Dress Code' })}
            valueLabel={preferredDressCode}
            placeholder={t('profile.defaultDressCode', { defaultValue: 'Select dress code' })}
            onPress={() => setPickerOpen('dressCode')}
          />
        </View>
      </View>

      <TaxonomySelectModal
        visible={pickerOpen === 'aesthetics'}
        title={t('profile.styleAesthetics', { defaultValue: 'Fashion Aesthetics' })}
        multiSelect
        selectedValues={selectedAesthetics}
        options={AESTHETIC_OPTIONS.map((style) => ({ value: style, label: style }))}
        onToggleValue={toggleAesthetic}
        onClose={() => setPickerOpen(null)}
      />

      <TaxonomySelectModal
        visible={pickerOpen === 'fit'}
        title={t('profile.fitPreference', { defaultValue: 'Preferred Clothing Silhouette / Fit' })}
        selectedValue={fitPreference}
        options={FIT_OPTIONS.map((fit) => ({ value: fit, label: fit }))}
        onSelect={setFitPreference}
        onClose={() => setPickerOpen(null)}
      />

      <TaxonomySelectModal
        visible={pickerOpen === 'dressCode'}
        title={t('profile.defaultDressCode', { defaultValue: 'Default Daily Dress Code' })}
        selectedValue={preferredDressCode}
        options={DRESS_CODES.map((dc) => ({ value: dc, label: dc }))}
        onSelect={setPreferredDressCode}
        onClose={() => setPickerOpen(null)}
      />

      {/* Colors to Avoid */}
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.foreground }]}>
          {t('profile.colorsToAvoid', { defaultValue: 'Colors to Avoid' })}
        </Text>
        <View style={styles.avoidInputRow}>
          <TextInput
            style={[
              styles.avoidInput,
              { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border },
            ]}
            value={avoidInput}
            onChangeText={setAvoidInput}
            placeholder={t('profile.addColorPlaceholder', { defaultValue: 'e.g. Neon Yellow, Orange' })}
            placeholderTextColor={colors.mutedFg}
            onSubmitEditing={handleAddAvoidColor}
          />
          <TouchableOpacity
            style={[styles.addAvoidBtn, { backgroundColor: colors.primary }]}
            onPress={handleAddAvoidColor}
          >
            <Lucide.Plus size={16} color="#FFF" />
          </TouchableOpacity>
        </View>

        {colorsToAvoid.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.avoidScrollContent}
          >
            {colorsToAvoid.map((col) => (
              <View
                key={col}
                style={[styles.avoidChip, { backgroundColor: 'rgba(239, 68, 68, 0.12)', borderColor: 'rgba(239, 68, 68, 0.3)' }]}
              >
                <Text style={[styles.avoidChipText, { color: '#EF4444' }]}>{col}</Text>
                <TouchableOpacity
                  onPress={() => handleRemoveAvoidColor(col)}
                  hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                >
                  <Lucide.X size={11} color="#EF4444" />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfField: {
    flex: 1,
  },
  avoidScrollContent: {
    flexDirection: 'row',
    gap: 5,
    paddingTop: 4,
  },
  field: {
    gap: 4,
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  hint: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs - 1,
    lineHeight: 16,
    marginBottom: 4,
  },
  chipsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  chipText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  avoidInputRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: 2,
  },
  avoidInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
  },
  addAvoidBtn: {
    width: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
  },
  avoidChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  avoidChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  avoidChipText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 11,
  },
});
