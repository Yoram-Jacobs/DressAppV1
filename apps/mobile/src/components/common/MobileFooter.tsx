/**
 * apps/mobile/src/components/common/MobileFooter.tsx
 *
 * Compact, RTL-safe mobile footer menu (parity with web Footer.jsx):
 *   - About Us, Contact Us (dev@dressapp.co), Privacy Policy, Terms of Service
 *   - Experts & Stylists, Pricing & Plans
 *   - Backend-driven social media icons (Instagram, TikTok, YouTube, Facebook)
 *     read live from GET /api/v1/social-links (muted "Coming soon" until live).
 */

import React, { useEffect, useState } from 'react';
import {
  Alert,
  I18nManager,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { misc } from '@mobile/lib/api';
import { useHelpStore } from '@mobile/lib/stores/helpStore';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, radii, spacing } from '@mobile/theme/tokens';

type SocialKey = 'instagram' | 'tiktok' | 'youtube' | 'facebook';

const SOCIAL_ITEMS: Array<{
  key: SocialKey;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  { key: 'instagram', label: 'Instagram', icon: 'logo-instagram' },
  { key: 'tiktok', label: 'TikTok', icon: 'logo-tiktok' },
  { key: 'youtube', label: 'YouTube', icon: 'logo-youtube' },
  { key: 'facebook', label: 'Facebook', icon: 'logo-facebook' },
];

export function MobileFooter() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const navigation = useNavigation<any>();
  const { openHelp } = useHelpStore();
  const isRtl = I18nManager.isRTL;
  const currentYear = new Date().getFullYear();

  const [socialLinks, setSocialLinks] = useState<Record<SocialKey, string | null>>({
    instagram: null,
    tiktok: null,
    youtube: null,
    facebook: null,
  });

  useEffect(() => {
    let active = true;
    misc
      .getSocialLinks?.()
      .then((data: any) => {
        if (active && data && typeof data === 'object') {
          setSocialLinks({
            instagram: data.instagram || null,
            tiktok: data.tiktok || null,
            youtube: data.youtube || null,
            facebook: data.facebook || null,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSocialPress = (label: string, url: string | null) => {
    if (url && /^https?:\/\//i.test(url)) {
      Linking.openURL(url).catch(() => {});
      return;
    }
    Alert.alert(
      label,
      t('common.comingSoon', { defaultValue: 'Coming soon' }),
    );
  };

  const handleContactPress = () => {
    Linking.openURL('mailto:dev@dressapp.co').catch(() => {
      Alert.alert(
        t('footer.contactUs', { defaultValue: 'Contact Us' }),
        'dev@dressapp.co',
      );
    });
  };

  const navLinks: Array<{ label: string; onPress: () => void }> = [
    {
      label: t('nav.home', { defaultValue: 'Home' }),
      onPress: () => navigation.navigate('Home'),
    },
    {
      label: t('footer.aboutUs', { defaultValue: 'About Us' }),
      onPress: () => navigation.navigate('AboutUs'),
    },
    {
      label: t('footer.contactUs', { defaultValue: 'Contact Us' }),
      onPress: handleContactPress,
    },
    {
      label: t('nav.experts', { defaultValue: 'Experts & Stylists' }),
      onPress: () => navigation.navigate('ExpertsDirectory'),
    },
    {
      label: t('nav.pricing', { defaultValue: 'Pricing & Plans' }),
      onPress: () => navigation.navigate('Pricing'),
    },
    {
      label: t('footer.bestPractices', { defaultValue: 'Best Practices' }),
      onPress: () => openHelp('best-practice'),
    },
    {
      label: t('footer.qaFaq', { defaultValue: 'Q&A & FAQ' }),
      onPress: () => openHelp('qa'),
    },
    {
      label: t('footer.privacyPolicy', { defaultValue: 'Privacy Policy' }),
      onPress: () => navigation.navigate('Privacy'),
    },
    {
      label: t('footer.termsOfUse', { defaultValue: 'Terms of Service' }),
      onPress: () => navigation.navigate('Terms'),
    },
  ];

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
        },
      ]}
    >
      {/* Brand Row */}
      <View style={[styles.brandRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
        <TouchableOpacity
          onPress={() => navigation.navigate('Home')}
          accessibilityRole="button"
          accessibilityLabel={t('nav.home', { defaultValue: 'Home' })}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={[styles.wordmark, { color: colors.foreground }]}>
            Dress<Text style={{ color: colors.primary }}>App</Text>
          </Text>
        </TouchableOpacity>
        <View style={[styles.socialRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          {SOCIAL_ITEMS.map(({ key, label, icon }) => {
            const url = socialLinks[key];
            const isLive = Boolean(url && /^https?:\/\//i.test(url));
            return (
              <TouchableOpacity
                key={key}
                style={[
                  styles.socialBtn,
                  {
                    backgroundColor: colors.secondary,
                    borderColor: isLive ? colors.primary : colors.border,
                    opacity: isLive ? 1 : 0.5,
                  },
                ]}
                onPress={() => handleSocialPress(label, url)}
                accessibilityRole={isLive ? 'link' : 'button'}
                accessibilityLabel={
                  isLive
                    ? label
                    : `${label} (${t('common.comingSoon', { defaultValue: 'Coming soon' })})`
                }
              >
                <Ionicons
                  name={icon}
                  size={17}
                  color={isLive ? colors.primary : colors.mutedFg}
                />
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Links Grid */}
      <View style={[styles.linksGrid, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
        {navLinks.map((item) => (
          <TouchableOpacity
            key={item.label}
            style={styles.linkCell}
            onPress={item.onPress}
            accessibilityRole="button"
          >
            <Text
              style={[
                styles.linkText,
                { color: colors.mutedFg, textAlign: isRtl ? 'right' : 'left' },
              ]}
              numberOfLines={1}
            >
              {item.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Copyright */}
      <View style={[styles.bottomRow, { borderTopColor: colors.border }]}>
        <Text style={[styles.copyright, { color: colors.mutedFg }]}>
          © {currentYear} DressApp Ltd.
        </Text>
        <TouchableOpacity onPress={handleContactPress} accessibilityRole="link">
          <Text style={[styles.emailText, { color: colors.primary }]}>
            dev@dressapp.co
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.md,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    gap: spacing.sm + 2,
  },
  brandRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  wordmark: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.lg,
    letterSpacing: -0.3,
  },
  socialRow: {
    alignItems: 'center',
    gap: 8,
  },
  socialBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linksGrid: {
    flexWrap: 'wrap',
    rowGap: 10,
    columnGap: 8,
  },
  linkCell: {
    width: '47%',
    paddingVertical: 2,
  },
  linkText: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs + 1,
  },
  bottomRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  copyright: {
    fontFamily: fonts.body,
    fontSize: 11,
  },
  emailText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 11,
  },
});
