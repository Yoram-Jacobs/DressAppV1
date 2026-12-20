/**
 * apps/mobile/src/components/profile/ProfessionalSection.tsx
 *
 * Professional Directory (Fashion Expert) accordion section for DressApp mobile.
 * Features:
 *   - "Are you a Fashion Expert / Stylist?" switch
 *   - Profession title
 *   - Business Name, Business Address
 *   - Business Phone, Business Email, Business Website URL
 *   - Short description / bio
 *   - Hourly rate & Booking URL
 *   - Specialties selector with framed selection
 *   - Framed borders selection feedback throughout
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Switch,
  StyleSheet,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import { TaxonomySelectModal } from '@mobile/components/TaxonomySelectModal';
import { MultiSelectSummaryRow } from './CompactSettingsControls';

const SPECIALTIES_LIST = [
  { value: 'Personal Shopping', key: 'profile.specialtiesList.personal_shopping' },
  { value: 'Wardrobe Audit', key: 'profile.specialtiesList.wardrobe_audit' },
  { value: 'Color Analysis', key: 'profile.specialtiesList.color_analysis' },
  { value: 'Event Styling', key: 'profile.specialtiesList.event_styling' },
  { value: 'Bridal Styling', key: 'profile.specialtiesList.bridal_styling' },
  { value: 'Editorial & Commercial', key: 'profile.specialtiesList.editorial_commercial' },
  { value: 'Sustainable & Vintage', key: 'profile.specialtiesList.sustainable_vintage' },
];

interface ProfessionalProps {
  isStylist: boolean;
  setIsStylist: (val: boolean) => void;
  profession: string;
  setProfession: (val: string) => void;
  businessName: string;
  setBusinessName: (val: string) => void;
  businessAddress: string;
  setBusinessAddress: (val: string) => void;
  businessPhone: string;
  setBusinessPhone: (val: string) => void;
  businessEmail: string;
  setBusinessEmail: (val: string) => void;
  businessWebsite: string;
  setBusinessWebsite: (val: string) => void;
  stylistBio: string;
  setStylistBio: (val: string) => void;
  hourlyRate: string;
  setHourlyRate: (val: string) => void;
  bookingUrl: string;
  setBookingUrl: (val: string) => void;
  specialties: string[];
  toggleSpecialty: (val: string) => void;
}

export function ProfessionalSection({
  isStylist,
  setIsStylist,
  profession,
  setProfession,
  businessName,
  setBusinessName,
  businessAddress,
  setBusinessAddress,
  businessPhone,
  setBusinessPhone,
  businessEmail,
  setBusinessEmail,
  businessWebsite,
  setBusinessWebsite,
  stylistBio,
  setStylistBio,
  hourlyRate,
  setHourlyRate,
  bookingUrl,
  setBookingUrl,
  specialties,
  toggleSpecialty,
}: ProfessionalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [specialtiesModalOpen, setSpecialtiesModalOpen] = useState(false);

  return (
    <View style={styles.container}>
      {/* Enable Professional Listing Switch */}
      <View style={[styles.switchRow, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
        <View style={styles.switchTextCol}>
          <Text style={[styles.switchTitle, { color: colors.foreground }]}>
            {t('profile.professional.checkboxLabel', { defaultValue: 'Listed in Professional Directory' })}
          </Text>
          <Text style={[styles.switchSub, { color: colors.mutedFg }]}>
            {t('profile.professional.checkboxHint', { defaultValue: 'Publish your styling portfolio to the global directory.' })}
          </Text>
        </View>
        <Switch
          value={isStylist}
          onValueChange={setIsStylist}
          trackColor={{ false: colors.border, true: colors.accent }}
        />
      </View>

      {isStylist && (
        <View style={styles.formFields}>
          {/* Profession Title & Business Name (compact 2-col row) */}
          <View style={styles.row}>
            <View style={styles.halfField}>
              <Text style={[styles.label, { color: colors.foreground }]}>
                {t('profile.professional.profession', { defaultValue: 'Profession' })}
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
                value={profession}
                onChangeText={setProfession}
                placeholder={t('profile.professional.professionPlaceholder', { defaultValue: 'e.g. Wardrobe Stylist' })}
                placeholderTextColor={colors.mutedFg}
              accessibilityLabel={t('profile.professional.professionPlaceholder', { defaultValue: 'e.g. Wardrobe Stylist' })} />
            </View>
            <View style={styles.halfField}>
              <Text style={[styles.label, { color: colors.foreground }]}>
                {t('profile.professional.businessName', { defaultValue: 'Business Name' })}
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
                value={businessName}
                onChangeText={setBusinessName}
                placeholder={t('profile.professional.businessNamePlaceholder', { defaultValue: 'e.g. Studio Atelier' })}
                placeholderTextColor={colors.mutedFg}
              accessibilityLabel={t('profile.professional.businessNamePlaceholder', { defaultValue: 'e.g. Studio Atelier' })} />
            </View>
          </View>

          {/* Business Address & Website (compact 2-col row) */}
          <View style={styles.row}>
            <View style={styles.halfField}>
              <Text style={[styles.label, { color: colors.foreground }]}>
                {t('profile.professional.businessAddress', { defaultValue: 'Business Address' })}
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
                value={businessAddress}
                onChangeText={setBusinessAddress}
                placeholder={t('profile.professional.businessAddressPlaceholder', { defaultValue: '123 Fashion Blvd' })}
                placeholderTextColor={colors.mutedFg}
              accessibilityLabel={t('profile.professional.businessAddressPlaceholder', { defaultValue: '123 Fashion Blvd' })} />
            </View>
            <View style={styles.halfField}>
              <Text style={[styles.label, { color: colors.foreground }]}>
                {t('profile.professional.businessWebsite', { defaultValue: 'Website URL' })}
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
                value={businessWebsite}
                onChangeText={setBusinessWebsite}
                placeholder="https://myatelier.com"
                autoCapitalize="none"
                placeholderTextColor={colors.mutedFg}
              accessibilityLabel="https://myatelier.com" />
            </View>
          </View>

          {/* Business Phone & Email */}
          <View style={styles.row}>
            <View style={styles.halfField}>
              <Text style={[styles.label, { color: colors.foreground }]}>
                {t('profile.professional.businessPhone', { defaultValue: 'Business Phone' })}
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
                value={businessPhone}
                onChangeText={setBusinessPhone}
                keyboardType="phone-pad"
                placeholder="+1 555 019 283"
                placeholderTextColor={colors.mutedFg}
              accessibilityLabel="+1 555 019 283" />
            </View>
            <View style={styles.halfField}>
              <Text style={[styles.label, { color: colors.foreground }]}>
                {t('profile.professional.businessEmail', { defaultValue: 'Business Email' })}
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
                value={businessEmail}
                onChangeText={setBusinessEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                placeholder="contact@studio.com"
                placeholderTextColor={colors.mutedFg}
              accessibilityLabel="contact@studio.com" />
            </View>
          </View>

          {/* Short description */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t('profile.professional.businessDescription', { defaultValue: 'Short Description' })}
            </Text>
            <TextInput
              style={[styles.textArea, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
              value={stylistBio}
              onChangeText={setStylistBio}
              placeholder={t('profile.professional.bioPlaceholder', { defaultValue: 'Describe your styling approach, certifications, and experience...' })}
              placeholderTextColor={colors.mutedFg}
              multiline
              numberOfLines={3}
            accessibilityLabel={t('profile.professional.bioPlaceholder', { defaultValue: 'Describe your styling approach, certifications, and experience...' })} />
          </View>

          {/* Hourly Rate & Booking URL */}
          <View style={styles.row}>
            <View style={styles.halfField}>
              <Text style={[styles.label, { color: colors.foreground }]}>
                {t('profile.hourlyRate', { defaultValue: 'Hourly Rate ($)' })}
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
                value={hourlyRate}
                onChangeText={setHourlyRate}
                placeholder="120"
                keyboardType="numeric"
                placeholderTextColor={colors.mutedFg}
              accessibilityLabel="120" />
            </View>
            <View style={styles.halfField}>
              <Text style={[styles.label, { color: colors.foreground }]}>
                {t('profile.bookingUrl', { defaultValue: 'Booking / Cal Link' })}
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
                value={bookingUrl}
                onChangeText={setBookingUrl}
                placeholder={t('profile.professional.calendlyPlaceholder', { defaultValue: 'calendly.com/your-name' })}
                autoCapitalize="none"
                placeholderTextColor={colors.mutedFg}
              accessibilityLabel={t('profile.professional.calendlyPlaceholder', { defaultValue: 'calendly.com/your-name' })} />
            </View>
          </View>

          {/* Styling Specialties (1-row multi-select summary + modal) */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t('profile.specialties', { defaultValue: 'Styling Specialties' })}
            </Text>
            <MultiSelectSummaryRow
              selectedItems={specialties.map((spec) => {
                const hit = SPECIALTIES_LIST.find((s) => s.value === spec);
                return hit ? t(hit.key, { defaultValue: hit.value }) : spec;
              })}
              placeholder={t('profile.specialties', { defaultValue: 'Select styling specialties' })}
              onPress={() => setSpecialtiesModalOpen(true)}
              maxPreview={2}
            />
          </View>

          <TaxonomySelectModal
            visible={specialtiesModalOpen}
            title={t('profile.specialties', { defaultValue: 'Styling Specialties' })}
            multiSelect
            selectedValues={specialties}
            options={SPECIALTIES_LIST.map((spec) => ({
              value: spec.value,
              label: t(spec.key, { defaultValue: spec.value }),
            }))}
            onToggleValue={toggleSpecialty}
            onClose={() => setSpecialtiesModalOpen(false)}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs + 2,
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
  formFields: {
    gap: spacing.xs + 2,
    marginTop: 2,
  },
  field: {
    gap: 4,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfField: {
    flex: 1,
    gap: 4,
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  input: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    fontSize: fontSizes.sm,
    fontFamily: fonts.body,
  },
  textArea: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    fontSize: fontSizes.sm,
    fontFamily: fonts.body,
    minHeight: 52,
    textAlignVertical: 'top',
  },
  chipsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radii.full,
  },
  chipText: {
    fontSize: fontSizes.xs,
  },
});
