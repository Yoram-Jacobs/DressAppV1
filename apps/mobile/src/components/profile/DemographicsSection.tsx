/**
 * apps/mobile/src/components/profile/DemographicsSection.tsx
 *
 * Identity & Demographics accordion section for DressApp mobile.
 * Features:
 *   - First Name, Last Name, Display Name (@handle)
 *   - Email (read-only), Phone Number
 *   - Birthday (YYYY-MM-DD)
 *   - Gender Identity (Female, Male) with framed selection
 *   - Marital Status (Single, Married, Divorced, Widowed) dropdown / chips with framed selection
 *   - Occupation field
 *   - Framed borders selection feedback throughout
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import { TaxonomySelectModal } from '@mobile/components/TaxonomySelectModal';
import { CalendarDatePickerModal } from '@mobile/components/common/CalendarDatePickerModal';
import { CompactSelectField } from './CompactSettingsControls';

const GENDER_OPTIONS = ['female', 'male'];
const MARITAL_STATUS_OPTIONS = ['single', 'married', 'divorced', 'widowed'];

interface DemographicsProps {
  firstName: string;
  setFirstName: (val: string) => void;
  lastName: string;
  setLastName: (val: string) => void;
  displayName: string;
  setDisplayName: (val: string) => void;
  email: string;
  phone: string;
  setPhone: (val: string) => void;
  birthday: string;
  setBirthday: (val: string) => void;
  gender: string;
  setGender: (val: string) => void;
  maritalStatus: string;
  setMaritalStatus: (val: string) => void;
  occupation: string;
  setOccupation: (val: string) => void;
  city: string;
  setCity: (val: string) => void;
  country: string;
  setCountry: (val: string) => void;
  googleConnected?: boolean;
  onSyncGoogle?: () => void;
  syncingGoogle?: boolean;
}

export function DemographicsSection({
  firstName,
  setFirstName,
  lastName,
  setLastName,
  displayName,
  setDisplayName,
  email,
  phone,
  setPhone,
  birthday,
  setBirthday,
  gender,
  setGender,
  maritalStatus,
  setMaritalStatus,
  occupation,
  setOccupation,
  city,
  setCity,
  country,
  setCountry,
  googleConnected,
  onSyncGoogle,
  syncingGoogle,
}: DemographicsProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [pickerOpen, setPickerOpen] = useState<'gender' | 'marital' | null>(null);
  const [birthdayPickerOpen, setBirthdayPickerOpen] = useState(false);

  return (
    <View style={styles.container}>
      {/* Google Profile Autofill Button */}
      {onSyncGoogle && (
        <TouchableOpacity
          style={[styles.googleSyncBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
          onPress={onSyncGoogle}
          disabled={syncingGoogle}
        accessibilityRole="button" >
          <Text style={[styles.googleSyncText, { color: colors.accent }]}>
            {syncingGoogle
              ? t('common.loading', { defaultValue: 'Syncing...' })
              : `✨ ${t('profile.syncGoogle', { defaultValue: 'Auto-fill from Google Profile' })}`}
          </Text>
        </TouchableOpacity>
      )}

      {/* Name row */}
      <View style={styles.row}>
        <View style={styles.halfField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.firstName', { defaultValue: 'First Name' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={firstName}
            onChangeText={setFirstName}
            placeholder={t('profile.firstNamePlaceholder', { defaultValue: 'First name' })}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={t('profile.firstNamePlaceholder', { defaultValue: 'First name' })} />
        </View>
        <View style={styles.halfField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.lastName', { defaultValue: 'Last Name' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={lastName}
            onChangeText={setLastName}
            placeholder={t('profile.lastNamePlaceholder', { defaultValue: 'Last name' })}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={t('profile.lastNamePlaceholder', { defaultValue: 'Last name' })} />
        </View>
      </View>

      {/* Display Name & Phone (compact 2-col row) */}
      <View style={styles.row}>
        <View style={styles.halfField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.displayName', { defaultValue: 'Display Name' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={displayName}
            onChangeText={setDisplayName}
            placeholder={t('profile.handlePlaceholder', { defaultValue: '@yourhandle' })}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={t('profile.handlePlaceholder', { defaultValue: '@yourhandle' })} />
        </View>
        <View style={styles.halfField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.phone', { defaultValue: 'Phone Number' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            placeholder={t('profile.phonePlaceholder', { defaultValue: '+1 555-0199' })}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={t('profile.phonePlaceholder', { defaultValue: '+1 555-0199' })} />
        </View>
      </View>

      {/* Email (read-only) */}
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.foreground }]}>
          {t('profile.email', { defaultValue: 'Email Address' })}
        </Text>
        <TextInput
          accessibilityLabel={t('profile.email', { defaultValue: 'Email Address' })}
          style={[styles.input, { backgroundColor: colors.muted, color: colors.mutedFg, borderColor: colors.border }]}
          value={email}
          editable={false}
        />
      </View>

      {/* Birthday & Occupation */}
      <View style={styles.row}>
        <View style={styles.halfField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.birthday', { defaultValue: 'Birthday' })}
          </Text>
          <TouchableOpacity
            onPress={() => setBirthdayPickerOpen(true)}
            style={[
              styles.input,
              styles.dateField,
              { backgroundColor: colors.secondary, borderColor: colors.border },
            ]}
            accessibilityRole="button"
            accessibilityLabel={t('profile.birthday', { defaultValue: 'Select birthday' })}
            testID="profile-birthday-picker-btn"
          >
            <Text
              style={[
                styles.dateFieldText,
                { color: birthday ? colors.foreground : colors.mutedFg },
              ]}
              numberOfLines={1}
            >
              {birthday || t('profile.birthdayPlaceholder', { defaultValue: 'YYYY-MM-DD' })}
            </Text>
            <Lucide.Calendar size={16} color={colors.mutedFg} />
          </TouchableOpacity>
        </View>
        <View style={styles.halfField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.occupation', { defaultValue: 'Occupation' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={occupation}
            onChangeText={setOccupation}
            placeholder={t('profile.occupationPlaceholder', { defaultValue: 'Designer, Engineer, etc.' })}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={t('profile.occupationPlaceholder', { defaultValue: 'Designer, Engineer, etc.' })} />
        </View>
      </View>

      {/* Gender Identity & Marital Status (compact 2-col dropdowns) */}
      <View style={styles.row}>
        <View style={styles.halfField}>
          <CompactSelectField
            label={t('profile.gender', { defaultValue: 'Gender Identity' })}
            valueLabel={
              gender
                ? gender.toLowerCase() === 'female'
                  ? t('taxonomy.gender.female', { defaultValue: 'Female' })
                  : t('taxonomy.gender.male', { defaultValue: 'Male' })
                : ''
            }
            placeholder={t('profile.gender', { defaultValue: 'Gender' })}
            onPress={() => setPickerOpen('gender')}
          />
        </View>
        <View style={styles.halfField}>
          <CompactSelectField
            label={t('profile.maritalStatus', { defaultValue: 'Marital Status' })}
            valueLabel={
              maritalStatus
                ? t(`profile.status_${maritalStatus.toLowerCase()}`, {
                    defaultValue: maritalStatus.charAt(0).toUpperCase() + maritalStatus.slice(1),
                  })
                : ''
            }
            placeholder={t('profile.maritalStatus', { defaultValue: 'Status' })}
            onPress={() => setPickerOpen('marital')}
          />
        </View>
      </View>

      <CalendarDatePickerModal
        visible={birthdayPickerOpen}
        value={birthday}
        title={t('profile.birthday', { defaultValue: 'Birthday' })}
        onSelect={setBirthday}
        onClear={() => setBirthday('')}
        onClose={() => setBirthdayPickerOpen(false)}
      />

      <TaxonomySelectModal
        visible={pickerOpen === 'gender'}
        title={t('profile.gender', { defaultValue: 'Gender Identity' })}
        selectedValue={(gender || '').toLowerCase()}
        options={GENDER_OPTIONS.map((g) => ({
          value: g,
          label:
            g === 'female'
              ? t('taxonomy.gender.female', { defaultValue: 'Female' })
              : t('taxonomy.gender.male', { defaultValue: 'Male' }),
        }))}
        onSelect={setGender}
        onClose={() => setPickerOpen(null)}
      />

      <TaxonomySelectModal
        visible={pickerOpen === 'marital'}
        title={t('profile.maritalStatus', { defaultValue: 'Marital Status' })}
        selectedValue={(maritalStatus || '').toLowerCase()}
        options={MARITAL_STATUS_OPTIONS.map((s) => ({
          value: s,
          label: t(`profile.status_${s}`, { defaultValue: s.charAt(0).toUpperCase() + s.slice(1) }),
        }))}
        onSelect={setMaritalStatus}
        onClose={() => setPickerOpen(null)}
      />

      {/* City & Country */}
      <View style={styles.row}>
        <View style={styles.halfField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.city', { defaultValue: 'City' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={city}
            onChangeText={setCity}
            placeholder={t('profile.cityPlaceholder', { defaultValue: 'Tel Aviv, New York...' })}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={t('profile.cityPlaceholder', { defaultValue: 'Tel Aviv, New York...' })} />
        </View>
        <View style={styles.halfField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.country', { defaultValue: 'Country' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={country}
            onChangeText={setCountry}
            placeholder={t('profile.countryPlaceholder', { defaultValue: 'Israel, USA...' })}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={t('profile.countryPlaceholder', { defaultValue: 'Israel, USA...' })} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs + 2,
  },
  googleSyncBtn: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  googleSyncText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfField: {
    flex: 1,
    gap: 4,
  },
  field: {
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
  dateField: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 38,
  },
  dateFieldText: {
    fontSize: fontSizes.sm,
    fontFamily: fonts.body,
    flex: 1,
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
