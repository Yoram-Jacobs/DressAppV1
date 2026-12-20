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
  { value: 'Minimalist', key: 'onboarding.aesthetics.minimalist', def: 'Minimalist' },
  { value: 'Streetwear', key: 'onboarding.aesthetics.streetwear', def: 'Streetwear' },
  { value: 'Old Money', key: 'profile.styleOptions.old_money', def: 'Old Money' },
  { value: 'Classic Chic', key: 'profile.styleOptions.classic_chic', def: 'Classic Chic' },
  { value: 'Bohemian', key: 'profile.styleOptions.bohemian', def: 'Bohemian' },
  { value: 'Casual Smart', key: 'onboarding.aesthetics.smartCasual', def: 'Casual Smart' },
  { value: 'Parisian', key: 'profile.styleOptions.parisian', def: 'Parisian' },
  { value: 'Scandinavian', key: 'profile.styleOptions.scandinavian', def: 'Scandinavian' },
  { value: 'Y2K & Retro', key: 'profile.styleOptions.y2k_retro', def: 'Y2K & Retro' },
  { value: 'Avant-Garde', key: 'profile.styleOptions.avant_garde', def: 'Avant-Garde' },
  { value: 'Athleisure', key: 'profile.styleOptions.athleisure', def: 'Athleisure' },
  { value: 'Quiet Luxury', key: 'profile.styleOptions.quiet_luxury', def: 'Quiet Luxury' },
];

const EXTRA_AESTHETIC_KEY_MAP: Record<string, [string, string]> = {
  minimalist: ['onboarding.aesthetics.minimalist', 'Minimalist'],
  smart_casual: ['onboarding.aesthetics.smartCasual', 'Smart-Casual'],
  casual_smart: ['onboarding.aesthetics.smartCasual', 'Smart-Casual'],
  business: ['onboarding.aesthetics.business', 'Business & Tailored Suits'],
  traditional: ['onboarding.aesthetics.traditional', 'Cultural & Traditional'],
  modest: ['onboarding.aesthetics.modest', 'Modest & Flowing'],
  dresses_skirts: ['onboarding.aesthetics.dressesSkirts', 'Dresses & Midi/Maxi Skirts'],
  relaxed: ['onboarding.aesthetics.relaxed', 'Loose & Relaxed Comfort'],
  classic: ['onboarding.aesthetics.classic', 'Timeless Classic'],
  streetwear: ['onboarding.aesthetics.streetwear', 'Urban & Streetwear'],
  old_money: ['profile.styleOptions.old_money', 'Old Money'],
  classic_chic: ['profile.styleOptions.classic_chic', 'Classic Chic'],
  bohemian: ['profile.styleOptions.bohemian', 'Bohemian'],
  parisian: ['profile.styleOptions.parisian', 'Parisian'],
  scandinavian: ['profile.styleOptions.scandinavian', 'Scandinavian'],
  y2k_retro: ['profile.styleOptions.y2k_retro', 'Y2K & Retro'],
  avant_garde: ['profile.styleOptions.avant_garde', 'Avant-Garde'],
  athleisure: ['profile.styleOptions.athleisure', 'Athleisure'],
  quiet_luxury: ['profile.styleOptions.quiet_luxury', 'Quiet Luxury'],
};

const FIT_OPTIONS = [
  { value: 'Oversized', key: 'profile.fitOptions.oversized', def: 'Oversized' },
  { value: 'Relaxed', key: 'profile.fitOptions.relaxed', def: 'Relaxed' },
  { value: 'Regular', key: 'profile.fitOptions.regular', def: 'Regular' },
  { value: 'Slim / Tailored', key: 'profile.fitOptions.slim_tailored', def: 'Slim / Tailored' },
  { value: 'Skinny', key: 'profile.fitOptions.skinny', def: 'Skinny' },
];

const DRESS_CODES = [
  { value: 'Casual', key: 'profile.dressCodes.casual', def: 'Casual' },
  { value: 'Smart Casual', key: 'profile.dressCodes.smart_casual', def: 'Smart Casual' },
  { value: 'Business Casual', key: 'profile.dressCodes.business_casual', def: 'Business Casual' },
  { value: 'Cocktail', key: 'profile.dressCodes.cocktail', def: 'Cocktail' },
  { value: 'Formal', key: 'profile.dressCodes.formal', def: 'Formal' },
  { value: 'Street', key: 'profile.dressCodes.street', def: 'Street' },
];

function normToken(s: string): string {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, '')
    .replace(/[\s\-/]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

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

  const labelForAesthetic = (raw: string) => {
    const n = normToken(raw);
    const hit = EXTRA_AESTHETIC_KEY_MAP[n];
    return hit ? t(hit[0], { defaultValue: hit[1] }) : raw;
  };

  const labelForFit = (raw: string) => {
    const n = normToken(raw);
    const hit = FIT_OPTIONS.find((opt) => normToken(opt.value) === n);
    return hit ? t(hit.key, { defaultValue: hit.def }) : raw;
  };

  const labelForDressCode = (raw: string) => {
    const n = normToken(raw);
    const hit = DRESS_CODES.find((opt) => normToken(opt.value) === n);
    return hit ? t(hit.key, { defaultValue: hit.def }) : raw;
  };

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
          selectedItems={selectedAesthetics.map(labelForAesthetic)}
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
            valueLabel={fitPreference ? labelForFit(fitPreference) : ''}
            placeholder={t('profile.fitPreference', { defaultValue: 'Select fit' })}
            onPress={() => setPickerOpen('fit')}
          />
        </View>
        <View style={styles.halfField}>
          <CompactSelectField
            label={t('profile.defaultDressCode', { defaultValue: 'Dress Code' })}
            valueLabel={preferredDressCode ? labelForDressCode(preferredDressCode) : ''}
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
        options={AESTHETIC_OPTIONS.map((style) => ({
          value: style.value,
          label: t(style.key, { defaultValue: style.def }),
        }))}
        onToggleValue={toggleAesthetic}
        onClose={() => setPickerOpen(null)}
      />

      <TaxonomySelectModal
        visible={pickerOpen === 'fit'}
        title={t('profile.fitPreference', { defaultValue: 'Preferred Clothing Silhouette / Fit' })}
        selectedValue={fitPreference}
        options={FIT_OPTIONS.map((fit) => ({
          value: fit.value,
          label: t(fit.key, { defaultValue: fit.def }),
        }))}
        onSelect={setFitPreference}
        onClose={() => setPickerOpen(null)}
      />

      <TaxonomySelectModal
        visible={pickerOpen === 'dressCode'}
        title={t('profile.defaultDressCode', { defaultValue: 'Default Daily Dress Code' })}
        selectedValue={preferredDressCode}
        options={DRESS_CODES.map((dc) => ({
          value: dc.value,
          label: t(dc.key, { defaultValue: dc.def }),
        }))}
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
          accessibilityLabel={t('profile.addColorPlaceholder', { defaultValue: 'e.g. Neon Yellow, Orange' })} />
          <TouchableOpacity
            style={[styles.addAvoidBtn, { backgroundColor: colors.primary }]}
            onPress={handleAddAvoidColor}
          accessibilityRole="button" accessibilityLabel="Add" >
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
                accessibilityRole="button" accessibilityLabel="Remove" >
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
    gap: spacing.sm,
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
