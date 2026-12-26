/**
 * apps/mobile/src/components/profile/MeasurementsSection.tsx
 *
 * Sizing & Body Measurements with Metric / Imperial toggling,
 * complete field coverage, smart AI measurement predictor,
 * and high-contrast frame selection feedback.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import { api } from '@mobile/lib/api';
import { propagateLinkedMeasurements } from '@dressapp/api-client';
import { TaxonomySelectModal } from '@mobile/components/TaxonomySelectModal';
import { CompactSelectField } from './CompactSettingsControls';

export interface MeasurementsProps {
  height: string;
  setHeight: (val: string) => void;
  weight: string;
  setWeight: (val: string) => void;
  waist: string;
  setWaist: (val: string) => void;
  footLength: string;
  setFootLength: (val: string) => void;
  chest: string;
  setChest: (val: string) => void;
  hips: string;
  setHips: (val: string) => void;
  shoulders: string;
  setShoulders: (val: string) => void;
  sleeve: string;
  setSleeve: (val: string) => void;
  inseam: string;
  setInseam: (val: string) => void;
  outseam: string;
  setOutseam: (val: string) => void;
  shoeSize: string;
  setShoeSize: (val: string) => void;
  topSize: string;
  setTopSize: (val: string) => void;
  bottomSize: string;
  setBottomSize: (val: string) => void;
  dressSize?: string;
  setDressSize?: (val: string) => void;
  braSize?: string;
  setBraSize?: (val: string) => void;
  gender?: string;
}

const TOP_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
const BOTTOM_SIZES = ['26', '28', '30', '32', '34', '36', '38', '40', '42'];

export function MeasurementsSection({
  height,
  setHeight,
  weight,
  setWeight,
  waist,
  setWaist,
  footLength,
  setFootLength,
  chest,
  setChest,
  hips,
  setHips,
  shoulders,
  setShoulders,
  sleeve,
  setSleeve,
  inseam,
  setInseam,
  outseam,
  setOutseam,
  shoeSize,
  setShoeSize,
  topSize,
  setTopSize,
  bottomSize,
  setBottomSize,
  dressSize,
  setDressSize,
  braSize,
  setBraSize,
  gender = 'female',
}: MeasurementsProps) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const [unitSystem, setUnitSystem] = useState<'metric' | 'imperial'>('metric');
  const [predicting, setPredicting] = useState(false);
  const [sizePicker, setSizePicker] = useState<'top' | 'bottom' | null>(null);
  const [predictedSuccess, setPredictedSuccess] = useState(false);
  const [linkProportions, setLinkProportions] = useState(true);
  const [linkedNotice, setLinkedNotice] = useState<string | null>(null);
  const focusValuesRef = useRef<Record<string, string>>({});
  const linkedNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCallRef = useRef('');

  useEffect(() => {
    return () => {
      if (linkedNoticeTimerRef.current) clearTimeout(linkedNoticeTimerRef.current);
    };
  }, []);

  const fieldDisplayLabel = useCallback(
    (key: string) => {
      switch (key) {
        case 'shoulders': return t('profile.shoulders', { defaultValue: 'Shoulders' });
        case 'chest': return t('profile.chest', { defaultValue: 'Chest/Bust' });
        case 'hip': return t('profile.hips', { defaultValue: 'Hips' });
        case 'waist': return t('profile.waist', { defaultValue: 'Waist' });
        case 'sleeve': return t('profile.sleeve', { defaultValue: 'Sleeve' });
        case 'inseam': return t('profile.inseam', { defaultValue: 'Inseam' });
        case 'outseam': return t('profile.outseam', { defaultValue: 'Outseam' });
        case 'shirt_size': return t('profile.standardTopSize', { defaultValue: 'Top Size' });
        case 'pants_size': return t('profile.standardBottomSize', { defaultValue: 'Bottom Size' });
        case 'dress_size': return t('profile.dressSize', { defaultValue: 'Dress Size' });
        case 'shoe_size': return t('profile.shoeSize', { defaultValue: 'Shoe Size' });
        default: return key;
      }
    },
    [t]
  );

  const handleFieldFocus = (field: string, val: string) => {
    focusValuesRef.current[field] = val;
  };

  const handleFieldCommit = (field: string, newVal: string) => {
    if (!linkProportions) return;
    const prevVal = focusValuesRef.current[field];
    if (prevVal === undefined || prevVal === newVal) return;
    const { patch, updatedFields } = propagateLinkedMeasurements({
      field,
      prevValue: prevVal,
      newValue: newVal,
      current: {
        height,
        waist,
        foot_length: footLength,
        chest,
        hip: hips,
        shoulders,
        sleeve,
        inseam,
        outseam,
        shirt_size: topSize,
        pants_size: bottomSize,
        dress_size: dressSize || '',
        shoe_size: shoeSize,
      },
      sex: gender,
      unit: unitSystem === 'imperial' ? 'in' : 'cm',
    });
    focusValuesRef.current[field] = newVal;
    if (updatedFields.length === 0) return;

    if (patch.shoulders !== undefined) setShoulders(String(patch.shoulders));
    if (patch.chest !== undefined) setChest(String(patch.chest));
    if (patch.hip !== undefined) setHips(String(patch.hip));
    if (patch.waist !== undefined) setWaist(String(patch.waist));
    if (patch.sleeve !== undefined) setSleeve(String(patch.sleeve));
    if (patch.inseam !== undefined) setInseam(String(patch.inseam));
    if (patch.outseam !== undefined) setOutseam(String(patch.outseam));
    if (patch.shirt_size !== undefined) setTopSize(String(patch.shirt_size));
    if (patch.pants_size !== undefined) setBottomSize(String(patch.pants_size));
    if (patch.dress_size !== undefined && setDressSize) setDressSize(String(patch.dress_size));
    if (patch.shoe_size !== undefined) setShoeSize(String(patch.shoe_size));

    const names = updatedFields.map(fieldDisplayLabel).join(', ');
    setLinkedNotice(
      t('profile.measurements.linkedUpdated', {
        fields: names,
        defaultValue: `Also updated: ${names}`,
      })
    );
    if (linkedNoticeTimerRef.current) clearTimeout(linkedNoticeTimerRef.current);
    linkedNoticeTimerRef.current = setTimeout(() => setLinkedNotice(null), 3000);
  };

  const lengthUnit = unitSystem === 'metric' ? 'cm' : 'in';
  const weightUnit = unitSystem === 'metric' ? 'kg' : 'lbs';

  const hasCoreBiometrics = !!(height && weight && waist && footLength);

  const runPredictMeasurements = useCallback(async (manual = false) => {
    let h_cm = parseFloat(height);
    let w_kg = parseFloat(weight);
    let wa_cm = parseFloat(waist);
    let fl_cm = parseFloat(footLength);

    if (isNaN(h_cm) || isNaN(w_kg) || isNaN(wa_cm) || isNaN(fl_cm)) {
      if (manual) {
        Alert.alert(
          t('profile.missingCore', { defaultValue: 'Missing Core Measurements' }),
          t('profile.missingCoreDesc', { defaultValue: 'Please fill Height, Weight, Waist, and Foot Length to run smart AI prediction.' })
        );
      }
      return;
    }

    if (unitSystem === 'imperial') {
      h_cm *= 2.54;
      wa_cm *= 2.54;
      fl_cm *= 2.54;
      w_kg *= 0.45359237;
    }

    setPredicting(true);
    try {
      const res = await api.predictMeasurements({
        height: h_cm,
        weight: w_kg,
        waist: wa_cm,
        foot_length: fl_cm,
        gender: gender === 'male' ? 'male' : 'female',
      });

      const convertVal = (val: number | undefined) => {
        if (val === undefined || isNaN(val)) return '';
        if (unitSystem === 'imperial') {
          return String(Math.round((val / 2.54) * 10) / 10);
        }
        return String(Math.round(val * 10) / 10);
      };

      if (res.chest) setChest(convertVal(res.chest));
      if (res.hip) setHips(convertVal(res.hip));
      if (res.shoulders) setShoulders(convertVal(res.shoulders));
      if (res.sleeve) setSleeve(convertVal(res.sleeve));
      if (res.inseam) setInseam(convertVal(res.inseam));
      if (res.outseam) setOutseam(convertVal(res.outseam));

      if (res.recommended_sizes) {
        if (res.recommended_sizes.shirt_size) setTopSize(res.recommended_sizes.shirt_size);
        if (res.recommended_sizes.pants_size) setBottomSize(String(res.recommended_sizes.pants_size));
        if (res.recommended_sizes.shoe_size_us) setShoeSize(`US ${res.recommended_sizes.shoe_size_us}`);
        if (res.recommended_sizes.dress_size && res.recommended_sizes.dress_size !== 'N/A' && setDressSize) {
          setDressSize(res.recommended_sizes.dress_size);
        }
        if (res.recommended_sizes.bra_size && res.recommended_sizes.bra_size !== 'N/A' && setBraSize) {
          setBraSize(res.recommended_sizes.bra_size);
        }
      }
      setPredictedSuccess(true);
    } catch (err) {
      console.warn('Prediction error:', err);
    } finally {
      setPredicting(false);
    }
  }, [height, weight, waist, footLength, gender, unitSystem, setChest, setHips, setShoulders, setSleeve, setInseam, setOutseam, setTopSize, setBottomSize, setShoeSize, setDressSize, setBraSize, t]);

  // Auto trigger prediction with debounce when all 4 core values are present
  useEffect(() => {
    if (!height || !weight || !waist || !footLength) return;
    const sig = `${height}_${weight}_${waist}_${footLength}_${gender}_${unitSystem}`;
    if (sig === lastCallRef.current) return;

    const timer = setTimeout(() => {
      lastCallRef.current = sig;
      runPredictMeasurements(false);
    }, 600);

    return () => clearTimeout(timer);
  }, [height, weight, waist, footLength, gender, unitSystem, runPredictMeasurements]);

  return (
    <View style={styles.container}>
      {/* Unit switch & Description */}
      <View style={styles.unitHeader}>
        <Text style={[styles.sectionSubtitle, { color: colors.mutedFg }]}>
          {t('profile.measurementsDesc', {
            defaultValue: 'Enter 4 core biometrics to automatically calculate full body proportions and sizing.',
          })}
        </Text>

        <View style={[styles.unitToggle, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <TouchableOpacity
            style={[
              styles.unitBtn,
              unitSystem === 'metric' && [
                styles.unitBtnActive,
                {
                  backgroundColor: isDark ? 'rgba(35, 139, 130, 0.22)' : 'rgba(31, 111, 107, 0.12)',
                  borderColor: colors.accent,
                },
              ],
            ]}
            onPress={() => setUnitSystem('metric')}
          accessibilityRole="button" >
            <Text
              style={[
                styles.unitBtnText,
                { color: unitSystem === 'metric' ? colors.foreground : colors.mutedFg },
                unitSystem === 'metric' && styles.unitBtnTextActive,
              ]}
            >
              Metric (cm/kg)
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.unitBtn,
              unitSystem === 'imperial' && [
                styles.unitBtnActive,
                {
                  backgroundColor: isDark ? 'rgba(35, 139, 130, 0.22)' : 'rgba(31, 111, 107, 0.12)',
                  borderColor: colors.accent,
                },
              ],
            ]}
            onPress={() => setUnitSystem('imperial')}
          accessibilityRole="button" >
            <Text
              style={[
                styles.unitBtnText,
                { color: unitSystem === 'imperial' ? colors.foreground : colors.mutedFg },
                unitSystem === 'imperial' && styles.unitBtnTextActive,
              ]}
            >
              Imperial (in/lbs)
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Core 4 Biometrics Card */}
      <View style={[styles.coreCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
        <View style={styles.coreCardHeader}>
          <View style={styles.coreTagRow}>
            <Lucide.Sparkles size={14} color={colors.accent} />
            <Text style={[styles.coreCardTitle, { color: colors.foreground }]}>
              {t('profile.coreSizingBiometrics', { defaultValue: 'Core Sizing Biometrics' })}
            </Text>
          </View>
          {predictedSuccess && (
            <View style={[styles.predictedBadge, { backgroundColor: 'rgba(16, 185, 129, 0.15)' }]}>
              <Lucide.Check size={11} color="#10B981" />
              <Text style={styles.predictedBadgeText}>
                {t('profile.aiCalculated', { defaultValue: 'AI Calculated' })}
              </Text>
            </View>
          )}
        </View>

        {/* 1. Height & Weight */}
        <View style={styles.row}>
          <View style={styles.halfField}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t('profile.height', { defaultValue: 'Height' })} ({lengthUnit}) *
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={height}
              onChangeText={setHeight}
              onFocus={() => handleFieldFocus('height', height)}
              onEndEditing={(e) => handleFieldCommit('height', e.nativeEvent.text)}
              keyboardType="numeric"
              placeholder={unitSystem === 'metric' ? '170' : '67'}
              placeholderTextColor={colors.mutedFg}
            accessibilityLabel={unitSystem === 'metric' ? '170' : '67'} />
          </View>
          <View style={styles.halfField}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t('profile.weight', { defaultValue: 'Weight' })} ({weightUnit}) *
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={weight}
              onChangeText={setWeight}
              keyboardType="numeric"
              placeholder={unitSystem === 'metric' ? '65' : '143'}
              placeholderTextColor={colors.mutedFg}
            accessibilityLabel={unitSystem === 'metric' ? '65' : '143'} />
          </View>
        </View>

        {/* 2. Waist & Foot Length */}
        <View style={styles.row}>
          <View style={styles.halfField}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t('profile.waist', { defaultValue: 'Waist' })} ({lengthUnit}) *
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={waist}
              onChangeText={setWaist}
              onFocus={() => handleFieldFocus('waist', waist)}
              onEndEditing={(e) => handleFieldCommit('waist', e.nativeEvent.text)}
              keyboardType="numeric"
              placeholder={unitSystem === 'metric' ? '74' : '29'}
              placeholderTextColor={colors.mutedFg}
            accessibilityLabel={unitSystem === 'metric' ? '74' : '29'} />
          </View>
          <View style={styles.halfField}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t('profile.footLength', { defaultValue: 'Foot Length' })} ({lengthUnit}) *
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={footLength}
              onChangeText={setFootLength}
              onFocus={() => handleFieldFocus('foot_length', footLength)}
              onEndEditing={(e) => handleFieldCommit('foot_length', e.nativeEvent.text)}
              keyboardType="numeric"
              placeholder={unitSystem === 'metric' ? '25.5' : '10'}
              placeholderTextColor={colors.mutedFg}
            accessibilityLabel={unitSystem === 'metric' ? '25.5' : '10'} />
          </View>
        </View>

        {/* Predict Action Button */}
        <TouchableOpacity
          style={[
            styles.calcBtn,
            {
              backgroundColor: colors.accent,
            },
          ]}
          onPress={() => runPredictMeasurements(true)}
          disabled={predicting}
        accessibilityRole="button" >
          {predicting ? (
            <ActivityIndicator size="small" color="#FFF" />
          ) : (
            <>
              <Lucide.Wand2 size={15} color="#FFF" />
              <Text style={styles.calcBtnText}>
                {predictedSuccess
                  ? '✨ Recalculate Body Measurements'
                  : '✨ Smart Calculate Sizing with AI'}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* Standard Top & Bottom Sizes (compact 2-col dropdowns) */}
      <View style={styles.row}>
        <View style={styles.halfField}>
          <CompactSelectField
            label={t('profile.standardTopSize', { defaultValue: 'Standard Top / Shirt Size' })}
            valueLabel={topSize}
            placeholder={t('profile.selectSize', { defaultValue: 'Select size' })}
            onPress={() => setSizePicker('top')}
          />
        </View>
        <View style={styles.halfField}>
          <CompactSelectField
            label={t('profile.standardBottomSize', { defaultValue: 'Standard Bottom / Waist Size' })}
            valueLabel={bottomSize}
            placeholder={t('profile.selectSize', { defaultValue: 'Select size' })}
            onPress={() => setSizePicker('bottom')}
          />
        </View>
      </View>

      <TaxonomySelectModal
        visible={sizePicker === 'top'}
        title={t('profile.standardTopSize', { defaultValue: 'Standard Top / Shirt Size' })}
        selectedValue={topSize}
        options={TOP_SIZES.map((sz) => ({ value: sz, label: sz }))}
        onSelect={setTopSize}
        onClose={() => setSizePicker(null)}
      />

      <TaxonomySelectModal
        visible={sizePicker === 'bottom'}
        title={t('profile.standardBottomSize', { defaultValue: 'Standard Bottom / Waist Size' })}
        selectedValue={bottomSize}
        options={BOTTOM_SIZES.map((sz) => ({ value: sz, label: sz }))}
        onSelect={setBottomSize}
        onClose={() => setSizePicker(null)}
      />

      {/* Detailed Body Measurements + Link Proportions Toggle */}
      <View style={styles.subSectionHeader}>
        <Text style={[styles.subSectionTitle, { color: colors.foreground }]}>
          Detailed Body Proportions ({lengthUnit})
        </Text>
        <TouchableOpacity
          onPress={() => setLinkProportions((v) => !v)}
          style={[
            styles.linkToggle,
            {
              backgroundColor: linkProportions ? 'rgba(31, 92, 69, 0.12)' : colors.secondary,
              borderColor: linkProportions ? colors.accent : colors.border,
            },
          ]}
          accessibilityRole="switch"
          accessibilityState={{ checked: linkProportions }}
          accessibilityLabel={t('profile.measurements.linkProportions', { defaultValue: 'Link proportions' })}
          testID="profile-link-proportions-toggle"
        >
          {linkProportions ? (
            <Lucide.Link2 size={13} color={colors.accent} />
          ) : (
            <Lucide.Unlink2 size={13} color={colors.mutedFg} />
          )}
          <Text style={[styles.linkToggleText, { color: linkProportions ? colors.accent : colors.mutedFg }]}>
            {t('profile.measurements.linkProportions', { defaultValue: 'Link' })}
          </Text>
        </TouchableOpacity>
      </View>
      {linkedNotice && (
        <Text style={[styles.linkedNoticeText, { color: colors.accent }]}>{linkedNotice}</Text>
      )}

      {/* Chest, Hips, Shoulders */}
      <View style={styles.threeColRow}>
        <View style={styles.thirdField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.chest', { defaultValue: 'Chest/Bust' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={chest}
            onChangeText={setChest}
            onFocus={() => handleFieldFocus('chest', chest)}
            onEndEditing={(e) => handleFieldCommit('chest', e.nativeEvent.text)}
            keyboardType="numeric"
            placeholder={unitSystem === 'metric' ? '92' : '36'}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={unitSystem === 'metric' ? '92' : '36'} />
        </View>
        <View style={styles.thirdField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.hips', { defaultValue: 'Hips' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={hips}
            onChangeText={setHips}
            onFocus={() => handleFieldFocus('hip', hips)}
            onEndEditing={(e) => handleFieldCommit('hip', e.nativeEvent.text)}
            keyboardType="numeric"
            placeholder={unitSystem === 'metric' ? '98' : '38'}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={unitSystem === 'metric' ? '98' : '38'} />
        </View>
        <View style={styles.thirdField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.shoulders', { defaultValue: 'Shoulders' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={shoulders}
            onChangeText={setShoulders}
            onFocus={() => handleFieldFocus('shoulders', shoulders)}
            onEndEditing={(e) => handleFieldCommit('shoulders', e.nativeEvent.text)}
            keyboardType="numeric"
            placeholder={unitSystem === 'metric' ? '40' : '16'}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={unitSystem === 'metric' ? '40' : '16'} />
        </View>
      </View>

      {/* Sleeve, Inseam, Outseam */}
      <View style={styles.threeColRow}>
        <View style={styles.thirdField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.sleeve', { defaultValue: 'Sleeve' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={sleeve}
            onChangeText={setSleeve}
            keyboardType="numeric"
            placeholder={unitSystem === 'metric' ? '60' : '24'}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={unitSystem === 'metric' ? '60' : '24'} />
        </View>
        <View style={styles.thirdField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.inseam', { defaultValue: 'Inseam' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={inseam}
            onChangeText={setInseam}
            onFocus={() => handleFieldFocus('inseam', inseam)}
            onEndEditing={(e) => handleFieldCommit('inseam', e.nativeEvent.text)}
            keyboardType="numeric"
            placeholder={unitSystem === 'metric' ? '78' : '31'}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={unitSystem === 'metric' ? '78' : '31'} />
        </View>
        <View style={styles.thirdField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.outseam', { defaultValue: 'Outseam' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={outseam}
            onChangeText={setOutseam}
            onFocus={() => handleFieldFocus('outseam', outseam)}
            onEndEditing={(e) => handleFieldCommit('outseam', e.nativeEvent.text)}
            keyboardType="numeric"
            placeholder={unitSystem === 'metric' ? '102' : '40'}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={unitSystem === 'metric' ? '102' : '40'} />
        </View>
      </View>

      {/* Shoe Size & Optional Sizes */}
      <View style={styles.row}>
        <View style={styles.halfField}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            {t('profile.shoeSize', { defaultValue: 'Shoe Size (EU/US)' })}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
            value={shoeSize}
            onChangeText={setShoeSize}
            placeholder={t('profile.shoeSizePlaceholder', { defaultValue: 'EU 42 / US 9' })}
            placeholderTextColor={colors.mutedFg}
          accessibilityLabel={t('profile.shoeSizePlaceholder', { defaultValue: 'EU 42 / US 9' })} />
        </View>

        {gender === 'female' && setDressSize && (
          <View style={styles.halfField}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t('profile.dressSize', { defaultValue: 'Dress Size' })}
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
              value={dressSize || ''}
              onChangeText={setDressSize}
              placeholder={t('profile.dressSizePlaceholder', { defaultValue: 'US 6 / EU 38' })}
              placeholderTextColor={colors.mutedFg}
            accessibilityLabel={t('profile.dressSizePlaceholder', { defaultValue: 'US 6 / EU 38' })} />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  unitHeader: {
    gap: spacing.xs,
  },
  sectionSubtitle: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    lineHeight: 18,
  },
  unitToggle: {
    flexDirection: 'row',
    borderRadius: radii.full,
    padding: 3,
    borderWidth: 1,
    marginTop: spacing.xs,
  },
  unitBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: radii.full,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  unitBtnActive: {},
  unitBtnText: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
  },
  unitBtnTextActive: {
    fontFamily: fonts.bodyBold,
  },
  coreCard: {
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    gap: spacing.sm,
  },
  coreCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  coreTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  coreCardTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
  },
  predictedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.full,
  },
  predictedBadgeText: {
    color: '#10B981',
    fontFamily: fonts.bodyBold,
    fontSize: 9.5,
  },
  calcBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: radii.full,
    marginTop: 4,
  },
  calcBtnText: {
    color: '#FFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  subSectionTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.sm,
    marginTop: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  threeColRow: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  halfField: {
    flex: 1,
    gap: 4,
  },
  thirdField: {
    flex: 1,
    gap: 4,
  },
  field: {
    gap: 6,
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  input: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 8,
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
  },
  sizeChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  sizeChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 42,
  },
  sizeChipText: {
    fontSize: fontSizes.xs,
  },
  subSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  linkToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  linkToggleText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
  },
  linkedNoticeText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 11,
    marginTop: -4,
  },
});
