/**
 * apps/mobile/src/components/profile/ShoppingAssistant.tsx
 *
 * Shopping Assistant section inside Profile:
 *   1. Web-parity Mobile Size Checker & Shopping Hub launcher card (always visible)
 *   2. Desktop Chrome Extension reference link (never links to mock PIN screen)
 *   3. Existing AI Gap Finder, Budget & Preferred Retail Brands preferences
 */

import React from 'react';
import {
  Linking,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';
import { CHROME_EXTENSION_STORE_URL } from '@dressapp/api-client';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, radii, spacing } from '@mobile/theme/tokens';

interface ShoppingAssistantProps {
  shoppingAssistantEnabled: boolean;
  setShoppingAssistantEnabled: (val: boolean) => void;
  monthlyBudget: string;
  setMonthlyBudget: (val: string) => void;
  preferredStores: string[];
  setPreferredStores: (val: string[]) => void;
  storeInput: string;
  setStoreInput: (val: string) => void;
  sustainableOnly: boolean;
  setSustainableOnly: (val: boolean) => void;
  onOpenShoppingHub?: () => void;
  onOpenSizeChecker?: () => void;
}

export function ShoppingAssistant({
  shoppingAssistantEnabled,
  setShoppingAssistantEnabled,
  monthlyBudget,
  setMonthlyBudget,
  preferredStores,
  setPreferredStores,
  storeInput,
  setStoreInput,
  sustainableOnly,
  setSustainableOnly,
  onOpenShoppingHub,
  onOpenSizeChecker,
}: ShoppingAssistantProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const handleAddStore = () => {
    const trimmed = storeInput.trim();
    if (trimmed && !preferredStores.includes(trimmed)) {
      setPreferredStores([...preferredStores, trimmed]);
      setStoreInput('');
    }
  };

  const handleRemoveStore = (name: string) => {
    setPreferredStores(preferredStores.filter((s) => s !== name));
  };

  return (
    <View style={styles.container}>
      {/* Mobile Size Checker & Shopping Hub Launcher Card (Web Parity) */}
      <View
        style={[
          styles.launcherCard,
          { backgroundColor: colors.secondary, borderColor: colors.primary + '55' },
        ]}
      >
        <View style={styles.launcherHeader}>
          <View style={[styles.launcherIcon, { backgroundColor: colors.primary }]}>
            <Lucide.Smartphone size={16} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.launcherTitle, { color: colors.foreground }]}>
              {t('profile.mobileShareTitle', {
                defaultValue: 'Mobile Share Sheet & Link Checker',
              })}
            </Text>
          </View>
          <View style={[styles.readyBadge, { backgroundColor: colors.primary + '1A' }]}>
            <Text style={[styles.readyBadgeText, { color: colors.primary }]}>
              {t('profile.mobileReady', { defaultValue: 'Mobile Ready' })}
            </Text>
          </View>
        </View>

        <Text style={[styles.launcherDesc, { color: colors.mutedFg }]}>
          {t('profile.mobileShareDesc', {
            defaultValue:
              'Browse stores in-app with real-time size matching, paste any product link, or scan a size chart screenshot.',
          })}
        </Text>

        <View style={styles.launcherButtons}>
          <TouchableOpacity
            style={[styles.primaryLaunchBtn, { backgroundColor: colors.primary }]}
            onPress={onOpenSizeChecker}
            accessibilityRole="button"
          >
            <Lucide.Sparkles size={14} color="#FFFFFF" />
            <Text style={styles.primaryLaunchText}>
              {t('profile.openMobileAssistant', { defaultValue: 'Launch Size Checker' })}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.secondaryLaunchBtn,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
            onPress={onOpenShoppingHub}
            accessibilityRole="button"
          >
            <Lucide.Globe size={14} color={colors.primary} />
            <Text style={[styles.secondaryLaunchText, { color: colors.foreground }]}>
              {t('shoppingHub.openHub', { defaultValue: 'Shopping Hub' })}
            </Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.desktopExtLink}
          onPress={() => Linking.openURL(CHROME_EXTENSION_STORE_URL).catch(() => {})}
          accessibilityRole="link"
        >
          <Lucide.ExternalLink size={12} color={colors.mutedFg} />
          <Text style={[styles.desktopExtText, { color: colors.mutedFg }]}>
            {t('profile.chromeStoreTitle', { defaultValue: 'Chrome Web Store Extension' })} ·{' '}
            {t('profile.addToChrome', { defaultValue: 'Add to Chrome' })}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Enable AI Gap Finder Assistant switch */}
      <View
        style={[
          styles.switchRow,
          { backgroundColor: colors.secondary, borderColor: colors.border },
        ]}
      >
        <View style={styles.switchLabelContainer}>
          <Lucide.ShoppingBag
            size={20}
            color={shoppingAssistantEnabled ? colors.accent : colors.mutedFg}
          />
          <View style={styles.switchTexts}>
            <Text style={[styles.switchTitle, { color: colors.foreground }]}>
              {t('profile.shoppingAssistant', { defaultValue: 'AI Shopping & Gap Finder' })}
            </Text>
            <Text style={[styles.switchSubtitle, { color: colors.mutedFg }]}>
              {t('profile.shoppingAssistantDesc', {
                defaultValue: 'Analyzes gaps in your wardrobe and recommends high-ROI pieces.',
              })}
            </Text>
          </View>
        </View>
        <Switch
          value={shoppingAssistantEnabled}
          onValueChange={setShoppingAssistantEnabled}
          trackColor={{ false: colors.muted, true: colors.accent }}
        />
      </View>

      {shoppingAssistantEnabled && (
        <>
          {/* Monthly Budget */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t('profile.monthlyBudget', {
                defaultValue: 'Target Monthly Clothing Budget ($ USD)',
              })}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.secondary,
                  color: colors.foreground,
                  borderColor: colors.border,
                },
              ]}
              value={monthlyBudget}
              onChangeText={setMonthlyBudget}
              keyboardType="numeric"
              placeholder="250"
              placeholderTextColor={colors.mutedFg}
              accessibilityLabel="250"
            />
          </View>

          {/* Sustainable filter */}
          <View style={styles.toggleRow}>
            <View style={styles.toggleTextCol}>
              <Text style={[styles.toggleTitle, { color: colors.foreground }]}>
                {t('profile.sustainableFocus', { defaultValue: 'Prioritize Sustainable Brands' })}
              </Text>
              <Text style={[styles.toggleSubtitle, { color: colors.mutedFg }]}>
                {t('profile.sustainableFocusDesc', {
                  defaultValue:
                    'Filter suggestions for verified eco-friendly, circular, and fair-trade fashion.',
                })}
              </Text>
            </View>
            <Switch
              value={sustainableOnly}
              onValueChange={setSustainableOnly}
              trackColor={{ false: colors.muted, true: colors.accent }}
            />
          </View>

          {/* Preferred Stores */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t('profile.favoriteStores', { defaultValue: 'Favorite Stores & Brands' })}
            </Text>
            <View style={styles.storeInputRow}>
              <TextInput
                style={[
                  styles.storeInput,
                  {
                    backgroundColor: colors.secondary,
                    color: colors.foreground,
                    borderColor: colors.border,
                  },
                ]}
                value={storeInput}
                onChangeText={setStoreInput}
                placeholder={t('profile.favoriteStoresPlaceholder', {
                  defaultValue: 'e.g. Zara, COS, Arket, Acne Studios',
                })}
                placeholderTextColor={colors.mutedFg}
                onSubmitEditing={handleAddStore}
                accessibilityLabel={t('profile.favoriteStoresPlaceholder', {
                  defaultValue: 'e.g. Zara, COS, Arket, Acne Studios',
                })}
              />
              <TouchableOpacity
                style={[styles.addStoreBtn, { backgroundColor: colors.primary }]}
                onPress={handleAddStore}
                accessibilityRole="button"
                accessibilityLabel="Add"
              >
                <Lucide.Plus size={16} color="#FFF" />
              </TouchableOpacity>
            </View>

            {preferredStores.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.storeChipsRow}
              >
                {preferredStores.map((store) => (
                  <View
                    key={store}
                    style={[
                      styles.storeChip,
                      { backgroundColor: colors.secondary, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.storeChipText, { color: colors.foreground }]}>{store}</Text>
                    <TouchableOpacity
                      onPress={() => handleRemoveStore(store)}
                      hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                      accessibilityRole="button"
                      accessibilityLabel="Remove"
                    >
                      <Lucide.X size={11} color={colors.mutedFg} />
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  launcherCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.sm + 2,
    gap: spacing.xs + 2,
  },
  launcherHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  launcherIcon: {
    width: 28,
    height: 28,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  launcherTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
  },
  readyBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.full,
  },
  readyBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 9.5,
  },
  launcherDesc: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs - 0.5,
    lineHeight: 16,
  },
  launcherButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs + 2,
    marginTop: 2,
  },
  primaryLaunchBtn: {
    flex: 1,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: radii.md,
  },
  primaryLaunchText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 11.5,
  },
  secondaryLaunchBtn: {
    flex: 1,
    minWidth: 120,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  secondaryLaunchText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 11.5,
  },
  desktopExtLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingTop: 2,
  },
  desktopExtText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 10.5,
    textDecorationLine: 'underline',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  switchLabelContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    flex: 1,
    paddingRight: spacing.sm,
  },
  switchTexts: {
    flex: 1,
  },
  switchTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
    marginBottom: 2,
  },
  switchSubtitle: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    lineHeight: 16,
  },
  field: {
    gap: 4,
  },
  label: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
  },
  input: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  toggleTextCol: {
    flex: 1,
    paddingRight: spacing.md,
  },
  toggleTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs + 1,
    marginBottom: 2,
  },
  toggleSubtitle: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs - 1,
    lineHeight: 16,
  },
  storeInputRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: 2,
  },
  storeInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
  },
  addStoreBtn: {
    width: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
  },
  storeChipsRow: {
    flexDirection: 'row',
    gap: 5,
    marginTop: 4,
  },
  storeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  storeChipText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
  },
});
