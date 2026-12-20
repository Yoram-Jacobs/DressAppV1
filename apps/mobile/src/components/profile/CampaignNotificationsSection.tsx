/**
 * apps/mobile/src/components/profile/CampaignNotificationsSection.tsx
 *
 * Campaign Notifications accordion section for DressApp mobile.
 * Features:
 *   - Notification Frequency: Instant, Daily, Weekly (framed chips)
 *   - Max Distance Radius: 5km, 10km, 25km, 50km (framed chips)
 *   - Notification toggle channels (Local Fashion, Sale Alerts, New Expert Near Me, Sustainable Fashion, Luxury Promos)
 *   - Framed borders selection feedback throughout
 */

import React from 'react';
import {
  View,
  Text,
  Switch,
  StyleSheet,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import { SegmentedControl } from './CompactSettingsControls';

const FREQUENCIES = [
  { id: 'instant', label: 'Instant' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
];

const DISTANCES = [
  { id: '5', label: '5 km' },
  { id: '10', label: '10 km' },
  { id: '25', label: '25 km' },
  { id: '50', label: '50 km' },
];

const CHANNELS = [
  { key: 'local_fashion_push', labelKey: 'localFashionPush', defaultLabel: 'Local Fashion Alerts' },
  { key: 'sale_alerts', labelKey: 'saleAlerts', defaultLabel: 'Brand Sale & Discount Alerts' },
  { key: 'new_expert_near_me', labelKey: 'newExpertNearMe', defaultLabel: 'New Stylists & Experts Nearby' },
  { key: 'sustainable_fashion', labelKey: 'sustainableFashion', defaultLabel: 'Sustainable & Vintage Drops' },
  { key: 'luxury_promos', labelKey: 'luxuryPromos', defaultLabel: 'Luxury Fashion Promotions' },
];

interface CampaignProps {
  frequency: string;
  setFrequency: (val: string) => void;
  maxDistance: string;
  setMaxDistance: (val: string) => void;
  channels: Record<string, boolean>;
  toggleChannel: (key: string) => void;
}

export function CampaignNotificationsSection({
  frequency = 'daily',
  setFrequency,
  maxDistance = '25',
  setMaxDistance,
  channels = {},
  toggleChannel,
}: CampaignProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  return (
    <View style={styles.container}>
      {/* Frequency (single-row segmented control) */}
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.foreground }]}>
          {t('campaigns.notifications.frequencyLabel', { defaultValue: 'Alert Frequency' })}
        </Text>
        <SegmentedControl
          value={frequency}
          onChange={setFrequency}
          options={FREQUENCIES.map((f) => ({
            value: f.id,
            label: t(`campaigns.notifications.freq_${f.id}`, { defaultValue: f.label }),
          }))}
        />
      </View>

      {/* Max Distance Radius (single-row segmented control) */}
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.foreground }]}>
          {t('campaigns.notifications.distanceLabel', { defaultValue: 'Maximum Discovery Radius' })}
        </Text>
        <SegmentedControl
          value={String(maxDistance)}
          onChange={setMaxDistance}
          options={DISTANCES.map((d) => ({
            value: d.id,
            label: t(`campaigns.notifications.dist_${d.id}`, { defaultValue: d.label }),
          }))}
        />
      </View>

      {/* Notification Channel Switches (compact 2-col grid matching web) */}
      <View style={styles.channelsGrid}>
        {CHANNELS.map((ch) => {
          const isEnabled = channels[ch.key] ?? true;
          return (
            <View
              key={ch.key}
              style={[styles.channelTile, { backgroundColor: colors.secondary, borderColor: colors.border }]}
            >
              <Switch
                value={isEnabled}
                onValueChange={() => toggleChannel(ch.key)}
                trackColor={{ false: colors.border, true: colors.accent }}
                style={styles.compactSwitch}
              />
              <Text style={[styles.channelLabel, { color: colors.foreground }]} numberOfLines={2}>
                {t(`campaigns.notifications.${ch.labelKey}`, { defaultValue: ch.defaultLabel })}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs + 2,
  },
  field: {
    gap: 4,
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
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
  channelsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 2,
  },
  channelTile: {
    width: '48%',
    flexGrow: 1,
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
  channelLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    lineHeight: 14,
    flex: 1,
  },
});
